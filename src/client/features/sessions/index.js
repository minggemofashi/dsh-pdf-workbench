/**
 * Session bookkeeping for the workbench: the session tier, the workspace the
 * catalog lives in, archive retention, shared branches, ids, and the catalog
 * index that groups sessions by book and chapter.
 * @module dsh-pdf-workbench/client/features/sessions/index
 */

import { readAiChoice } from '../settings/prefs.js'
import { readSessionTier, sessionService } from './state.js'
import { sameDirectory, sessionRecords } from './record.js'
import { request } from '../../shared/api.js'
import { clientContext } from '../../shared/plugin-context.js'
import { ALL_MODES, SESSION_TIERS } from '../../shared/session-modes.js'
import { HOST_SESSION_KEY, SESSION_TIER_PREFIX, WORKSPACE_STORAGE } from '../../shared/storage-keys.js'

    /**
     * Remember one session's answer tier; an empty tier clears it. Since
     * 2026-12-13 the three tiers became one 答疑 answer: `SESSION_TIERS` is
     * empty, so a new session never writes this key. It stays the one writer,
     * because old sessions keep their stored tier and still read it back.
     * @param {string} sessionId - the session.
     * @param {string} tier - a tier name no creation path offers any more, or ''.
     * @returns {void}
     */
    function writeSessionTier(sessionId, tier) {
      try {
        if (SESSION_TIERS.includes(tier)) window.localStorage.setItem(`${SESSION_TIER_PREFIX}${sessionId}`, tier)
        else window.localStorage.removeItem(`${SESSION_TIER_PREFIX}${sessionId}`)
      } catch {
        // storage unavailable: the badge is cosmetic
      }
    }

    /**
     * Whether reader sessions are created by the Host so they can carry a model.
     * Off by default: a Host-created session has no DSH workspace membership yet,
     * which breaks the workspace picker and the reader's prompt prefill.
     * @returns {boolean} true when the opt-in is set.
     */
    function readHostSessionOptIn() {
      try {
        return window.localStorage.getItem(HOST_SESSION_KEY) === '1'
      } catch {
        return false
      }
    }

    /**
     * The workspace the user explicitly chose for one library, if any.
     * @param {string} libraryId - library id.
     * @returns {{ workspaceId: string, cwd: string } | null} the stored target.
     */
    function readStoredWorkspace(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return null
      try {
        const raw = window.localStorage.getItem(`${WORKSPACE_STORAGE}${libraryId}`)
        if (raw === null || raw === '') return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        if (typeof parsed.workspaceId !== 'string' || parsed.workspaceId === '') return null
        return { workspaceId: parsed.workspaceId, cwd: typeof parsed.cwd === 'string' ? parsed.cwd : '' }
      } catch {
        return null
      }
    }

    /**
     * Remember an explicit workspace choice across reloads.
     * @param {string} libraryId - library id.
     * @param {{ workspaceId: string, cwd: string }} target - chosen workspace.
     * @returns {void}
     */
    function writeStoredWorkspace(libraryId, target) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      try {
        window.localStorage.setItem(`${WORKSPACE_STORAGE}${libraryId}`, JSON.stringify(target))
      } catch {
        // storage unavailable
      }
    }

    /**
     * Forget a workspace choice (library removed or workspace gone).
     * @param {string} libraryId - library id.
     * @returns {void}
     */
    function clearStoredWorkspace(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      try {
        window.localStorage.removeItem(`${WORKSPACE_STORAGE}${libraryId}`)
      } catch {
        // storage unavailable
      }
    }

    /**
     * Whether a session is currently held by a Client reference (the selection
     * or an open conversation).
     * @param {string} id - session id.
     * @returns {boolean} true when something on screen owns it.
     */
    function sessionIsRetained(id) {
      const sessions = sessionService()
      if (sessions === null || typeof sessions.retainInfo !== 'function') return false
      try {
        const source = sessions.retainInfo(id)
        const snapshot = source !== null && typeof source.getSnapshot === 'function' ? source.getSnapshot() : null
        return typeof snapshot?.referenceCount === 'number' && snapshot.referenceCount > 0
      } catch {
        return false
      }
    }

    /** A continuation number inside a workbench title, e.g. `答疑（续 2）`. */
    const CONTINUATION = /（续\s*(\d+)）\s*$/

    /**
     * Which session in the chain a workbench title names.
     * @param {string} title - a session title.
     * @returns {number} 1 for the first one, N for `（续 N）`.
     */
    function continuationOf(title) {
      const match = CONTINUATION.exec(String(title))
      if (match === null) return 1
      return Math.max(2, Number(match[1]) || 2)
    }

    /**
     * Compare two version strings by their numeric parts.
     * @param {string} left - candidate version, `v` prefix tolerated.
     * @param {string} right - current version.
     * @returns {number} positive when left is newer, negative when older, 0 when equal.
     */
    function compareVersions(left, right) {
      const parse = value => String(value).replace(/^v/i, '').split(/[.+-]/).map(part => Number.parseInt(part, 10) || 0)
      const a = parse(left)
      const b = parse(right)
      for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
        const delta = (a[index] ?? 0) - (b[index] ?? 0)
        if (delta !== 0) return delta
      }
      return 0
    }

    /**
     * Flatten the workbench's per-chapter artifact state into the product
     * provenance rows `sessionRecords` takes. The `artifacts` state is keyed
     * `${bookId}|${code}` and holds one entry per chapter read:
     * `{ phase, products: { [stem]: row } }`.
     *
     * A row is either a `ProductRecord`
     * (`{ stem, book, code, title, updatedAt, source: { sessionId, mode } }`)
     * or the flat legacy row the artifacts route still sends
     * (`{ sessionId, title, mode, createdAt, updatedAt }`); both are accepted,
     * with `source` winning when present. Only a `phase === 'ready'` entry knows
     * its products — a loading, failed or missing listing must not claim
     * anything — and a product with no source session (a file found on disk,
     * not published by a conversation) is no provenance and is skipped.
     * @param {Record<string, object>} artifacts - the workbench `artifacts` state.
     * @returns {Array<{ sessionId: string, bookId: string, code: string, artifact: string, title: string, mode: string, updatedAt: number }>} one row per sourced product.
     */
    function productProvenance(artifacts) {
      const rows = []
      if (artifacts === null || typeof artifacts !== 'object') return rows
      for (const [key, entry] of Object.entries(artifacts)) {
        if (entry === null || typeof entry !== 'object') continue
        if (entry.phase !== 'ready') continue
        const products = entry.products
        if (products === null || typeof products !== 'object') continue
        // The key is `${bookId}|${code}` and only the first divider is the one
        // this code wrote; `indexOf` keeps it a plain slice, not a split that
        // would also cut a book id containing the separator.
        const divider = key.indexOf('|')
        const keyBook = divider === -1 ? key : key.slice(0, divider)
        const keyCode = divider === -1 ? '' : key.slice(divider + 1)
        for (const [stem, record] of Object.entries(products)) {
          if (record === null || typeof record !== 'object') continue
          const source = record.source !== null && typeof record.source === 'object' ? record.source : null
          const sessionId = source !== null && typeof source.sessionId === 'string' && source.sessionId !== ''
            ? source.sessionId
            : typeof record.sessionId === 'string' ? record.sessionId : ''
          if (sessionId === '') continue
          const mode = source !== null && typeof source.mode === 'string'
            ? source.mode
            : typeof record.mode === 'string' ? record.mode : ''
          rows.push({
            sessionId,
            bookId: typeof record.book === 'string' && record.book !== '' ? record.book : keyBook,
            code: typeof record.code === 'string' && record.code !== '' ? record.code : keyCode,
            artifact: stem,
            title: typeof record.title === 'string' ? record.title : '',
            mode,
            updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
          })
        }
      }
      return rows
    }

    /**
     * The legacy index, now an adapter over the one read model
     * (`sessionRecords` in `./record.js`): group Records by chapter and by
     * product, keep the legacy row shapes, de-duplication marker and counters.
     *
     * The old index placed rows title first, then links, then pending. A session
     * may now have several Records (one per product), so the adapter keeps the
     * old `book|code|id` marker — without the product — and lets the first
     * legacy source claim it. Without both rules a product session would list
     * twice, and a title row would turn into a "linked" row.
     *
     * The returned `records` is additive: the same array `sessionRecords`
     * produced, in model source order (title, link, pending, product). New UI
     * reads it directly; every other field here is the old shape the current UI
     * still reads, and none of it changes. When the list is not ready there are
     * no Records, so `records` is `[]`.
     *
     * `products` is the provenance rows `productProvenance` flattens out of the
     * artifacts state. It can only fill the product of a Record the title / link
     * / pending sources already placed; a session known only from provenance
     * gets an unlisted Record, so it never reaches these Maps (P3-1c).
     * @param {object | null} list - `SessionListState`.
     * @param {object[]} books - catalog rows.
     * @param {string} targetPath - directory the workbench creates sessions in; empty when unknown.
     * @param {Record<string, object>} pending - created-but-unused intents by session id.
     * @param {Set<string>} archivedIds - archived session ids, hidden like in the sidebar.
     * @param {Set<string>} freshIds - pending ids created during this page visit.
     * @param {Record<string, object[]>} links - extra placements by session id.
     * @param {Array<{ sessionId: string, bookId: string, code: string, artifact: string, title?: string, mode?: string, updatedAt?: number }>} [products] - product provenance rows; omitted means "no provenance known".
     * @returns {{ byChapter: Map<string, Record<string, object[]>>, byArtifact: Map<string, Record<string, object[]>>, knownIds: Set<string>, unresolved: number, loaded: boolean, pendingCount: number, records: object[] }} the index; `records` is the additive Record list.
     */
    function buildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links, products = []) {
      const byChapter = new Map()
      const byArtifact = new Map()
      // Every id the index placed (chapter, product or pending). The product
      // section uses it to tell an openable producer from a session that is no
      // longer on this machine.
      const knownIds = new Set()
      const model = sessionRecords({
        list,
        books,
        targetPath,
        pending,
        archivedIds,
        freshIds,
        links,
        products,
        isRetained: sessionIsRetained,
        tierOf: readSessionTier,
      })
      if (model.loaded !== true) {
        return { byChapter, byArtifact, knownIds, unresolved: 0, loaded: false, pendingCount: 0, records: [] }
      }
      const placed = new Set()
      const marker = (bookId, code, id) => `${bookId}|${code}|${id}`
      // One bucket per mode: the index sorts every bucket below, so a mode
      // added to the mode list must not leave its bucket undefined.
      const emptyGroups = modes => Object.fromEntries(modes.map(mode => [mode, []]))
      // The legacy row shape (and its key presence): a title row has no `link`,
      // a pending row has no `viaLink`.
      const push = (record, row) => {
        if (record.artifact !== '') {
          const artifactKey = `${record.bookId}|${record.code}|${record.artifact}`
          const artifactGroups = byArtifact.get(artifactKey) ?? emptyGroups(ALL_MODES)
          artifactGroups[record.mode].push(row)
          byArtifact.set(artifactKey, artifactGroups)
          return
        }
        const key = `${record.bookId}|${record.code}`
        const groups = byChapter.get(key) ?? emptyGroups(ALL_MODES)
        groups[record.mode].push(row)
        byChapter.set(key, groups)
      }
      // Title records first, then link, then pending — the order the legacy
      // index itself processed the sources in. A provenance-only Record is
      // never listed (P3-1c), so `product` normally never reaches the rows;
      // the entry only keeps the sort total for a caller that passes one.
      const order = { title: 0, link: 1, pending: 2, product: 3 }
      const rows = model.records.filter(record => record.listed === true)
      rows.sort((left, right) => (order[left.placement] ?? 9) - (order[right.placement] ?? 9))
      for (const record of rows) {
        if (placed.has(marker(record.bookId, record.code, record.sessionId))) continue
        placed.add(marker(record.bookId, record.code, record.sessionId))
        knownIds.add(record.sessionId)
        const row = {
          id: record.sessionId,
          title: record.title,
          displayTitle: record.displayTitle,
          bookTitle: record.bookTitle,
          chapterTitle: record.chapterTitle,
          updatedAt: record.updatedAt,
          running: record.running === true,
          pending: record.pending === true,
        }
        if (record.pending === true) {
          // A created-but-unsent row carried no `viaLink` and no `link`.
        } else if (record.viaLink === true) {
          row.viaLink = true
          row.link = { ...record.link }
        } else {
          row.viaLink = false
        }
        push(record, row)
      }
      for (const groups of byChapter.values()) {
        for (const mode of ALL_MODES) groups[mode].sort((left, right) => right.updatedAt - left.updatedAt)
      }
      return {
        byChapter,
        byArtifact,
        knownIds,
        unresolved: model.unresolved,
        loaded: true,
        pendingCount: model.pendingCount,
        records: model.records,
      }
    }

    /**
     * Create one Host Session for the workbench.
     * @param {{ workspaceId?: string, cwd?: string }} payload - attach to a Workspace or a bare directory.
     * @returns {Promise<string>} the new session id.
     */
    async function createSessionId(payload) {
      // The Host can attach a model at creation, but a Host-created session is
      // not registered in a DSH workspace, so the workspace picker reappears and
      // the reader's prefilled prompt has no composer to land in. Keep the
      // browser path (workspace + prefill) as the default and opt into the Host
      // path only when that linkage is fixed (`pdfdesk:ai-session-host=1`).
      if (readHostSessionOptIn()) {
        try {
          const created = await request('POST', 'ai-session', {
            ...(payload === null || payload === undefined ? {} : payload),
            choice: readAiChoice('session'),
          })
          if (created !== null && created !== undefined && typeof created.sessionId === 'string' && created.sessionId !== '') {
            return created.sessionId
          }
        } catch (error) {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn('[pdfdesk] model session failed', error)
        }
      }
      const sessions = sessionService()
      if (sessions !== null && typeof sessions.create === 'function') {
        return await sessions.create(payload)
      }
      const remote = clientContext === null ? null : clientContext.get('remote')
      if (remote === null || remote === undefined || remote.session === undefined) {
        throw new Error('session service unavailable')
      }
      const result = await remote.session.create(payload)
      if (result === null || result.ok !== true) {
        throw new Error(result !== null && result.error !== undefined ? result.error.message : 'create failed')
      }
      return result.value.sessionId
    }

    /**
     * The chapter's branch session for one mode (shared-prefix design): the
     * Host prepares a hidden base session that reads the chapter once, then
     * forks this mode's own session from that boundary. Falls back to an
     * ordinary new session when the Host cannot prepare one (for example a
     * scanned chapter with no extractable text).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} mode - `general` / `extract` / `qa` / `exercise`.
     * @param {string} [brief] - the chapter's operating instructions; the Host
     *   registers them as a session-scoped system section instead of the client
     *   pasting a draft into the composer.
     * @param {boolean} [fresh] - ask for a new conversation even when this mode
     *   already has a healthy branch (the reader's 另起).
     * @returns {Promise<{ id: string, created: boolean, baseCreated: boolean, briefApplied: boolean, usage: object | null }>} the branch session.
     */
    async function ensureSharedBranch(bookId, code, mode, brief, fresh = false) {
      // Building the prefix means the base session reads the whole chapter;
      // the default 12 s budget would abort that and silently fall back to a
      // fresh session. A scanned chapter is read page by page through
      // `pdf_page`, so even 120 s is tight; 300 s leaves room for a 30-page
      // scan. `section` asks the Host for a hidden full-text section on a
      // fresh branch; the Host ignores it for scans and seeds the page images.
      const body = { book: bookId, code, mode, section: true, choice: readAiChoice('session') }
      if (typeof brief === 'string' && brief.trim() !== '') body.brief = brief
      if (fresh === true) body.fresh = true
      const payload = await request('POST', 'base-session', body, 300000)
      const branch = payload !== null && payload !== undefined ? payload.branch : null
      const base = payload !== null && payload !== undefined ? payload.base : null
      const id = branch !== null && branch !== undefined ? branch.id : ''
      if (typeof id !== 'string' || id === '') throw new Error('no branch session')
      markSharedBranch(id)
      return {
        id,
        created: branch.created === true,
        // `created` is this mode's first branch; the prefix cost is paid only
        // when the chapter's base session was created, which is `base.created`.
        baseCreated: base !== null && base !== undefined && base.created === true,
        briefApplied: branch.briefApplied === true,
        usage: base !== null && base !== undefined && base.usage !== null && typeof base.usage === 'object'
          ? {
            input: Number(base.usage.input) || 0,
            output: Number(base.usage.output) || 0,
            total: Number(base.usage.total) || 0,
            cacheRead: Number(base.usage.cacheRead) || 0,
          }
          : null,
      }
    }

    /**
     * The chapter's shared prefix only (P3-2f): the chat's 新建前缀与 OCR must
     * build the hidden base session without forking a slot branch. The Host
     * takes `mode: ''` and answers `branch: null`, so the four slots stay empty
     * until each asks for its own 新建<模式>会话. The base is hidden and
     * archived, never a slot conversation: it is deliberately not marked as a
     * shared branch (`markSharedBranch` is for the branches the chat opens).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ id: string, created: boolean, usage: object | null }>} the base session.
     */
    async function ensureSharedPrefix(bookId, code) {
      // Same 300 s budget as a branch: building the prefix reads the chapter
      // once (page by page for a scan), which the default 12 s would abort.
      const payload = await request('POST', 'base-session',
        { book: bookId, code, mode: '', choice: readAiChoice('session') }, 300000)
      const base = payload !== null && payload !== undefined ? payload.base : null
      const id = base !== null && base !== undefined ? base.id : ''
      if (typeof id !== 'string' || id === '') throw new Error('no base session')
      return {
        id,
        created: base.created === true,
        // Same shape as `ensureSharedBranch`'s base usage; a base this path did
        // not build reports null usage rather than invented zeros.
        usage: base.usage !== null && typeof base.usage === 'object'
          ? {
            input: Number(base.usage.input) || 0,
            output: Number(base.usage.output) || 0,
            total: Number(base.usage.total) || 0,
            cacheRead: Number(base.usage.cacheRead) || 0,
          }
          : null,
      }
    }

    /**
     * Remember that one session is a shared-prefix branch. Its history already
     * starts with the chapter read turn, so the blank-session address seed must
     * not be pasted on top when it is opened again.
     * @param {string} sessionId - branch session id.
     * @returns {void}
     */
    function markSharedBranch(sessionId) {
      try {
        window.localStorage.setItem(`pdfdesk:shared-branch:${sessionId}`, '1')
      } catch {
        // storage unavailable: the seed may be pasted again, which is harmless
      }
    }

    /**
     * @param {string} sessionId - session id.
     * @returns {boolean} whether this session was opened as a shared-prefix branch.
     */
    function isSharedBranch(sessionId) {
      try {
        return window.localStorage.getItem(`pdfdesk:shared-branch:${sessionId}`) === '1'
      } catch {
        return false
      }
    }

    /**
     * Rename a Session and pin the title; the Client projection updates as well.
     * @param {string} sessionId - target Session.
     * @param {string} title - the workbench title.
     * @returns {Promise<void>} completion.
     */
    async function renameSession(sessionId, title) {
      const sessions = sessionService()
      if (sessions !== null && typeof sessions.retain === 'function') {
        try {
          const reference = sessions.retain(sessionId, { source: 'controllerOperation' })
          try {
            const binding = await reference.ready
            const result = await binding.session.rename(title)
            if (result !== null && result.ok === true) return
          } finally {
            reference.release()
          }
        } catch {
          // The object layer could not reach the Session; the wire path below can still rename it.
        }
      }
      const remote = clientContext === null ? null : clientContext.get('remote')
      if (remote === null || remote === undefined || remote.session === undefined) {
        throw new Error('session service unavailable')
      }
      const result = await remote.session.rename({ sessionId, title })
      if (result === null || result.ok !== true) {
        throw new Error(result !== null && result.error !== undefined ? result.error.message : 'rename failed')
      }
    }

export {
  writeSessionTier,
  readStoredWorkspace,
  writeStoredWorkspace,
  clearStoredWorkspace,
  sessionIsRetained,
  sameDirectory,
  CONTINUATION,
  continuationOf,
  compareVersions,
  buildSessionIndex,
  productProvenance,
  createSessionId,
  ensureSharedBranch,
  ensureSharedPrefix,
  markSharedBranch,
  isSharedBranch,
  renameSession,
  readHostSessionOptIn,
}
