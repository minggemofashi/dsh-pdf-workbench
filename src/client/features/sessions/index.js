/**
 * Session bookkeeping for the workbench: the session tier, the workspace the
 * catalog lives in, archive retention, shared branches, ids, and the catalog
 * index that groups sessions by book and chapter.
 * @module dsh-pdf-workbench/client/features/sessions/index
 */

import { readAiChoice } from '../settings/prefs.js'
import { parseSessionTitle, sessionService } from './state.js'
import { request } from '../../shared/api.js'
import { clientContext } from '../../shared/plugin-context.js'
import { ALL_MODES, SESSION_TIERS } from '../../shared/session-modes.js'
import { HOST_SESSION_KEY, SESSION_TIER_PREFIX, WORKSPACE_STORAGE } from '../../shared/storage-keys.js'

    /**
     * Remember one session's answer tier; an empty tier clears it.
     * @param {string} sessionId - the session.
     * @param {string} tier - one of `SESSION_TIERS`.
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

    /**
     * Compare two Windows paths loosely, ignoring case and trailing separators.
     * @param {string} left - first path.
     * @param {string} right - second path.
     * @returns {boolean} whether they name the same directory.
     */
    function sameDirectory(left, right) {
      const normalize = value => String(value).replace(/[\\/]+$/g, '').replace(/\//g, '\\').toLowerCase()
      return normalize(left) === normalize(right)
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
     * Group sessions by the chapter their title names, then add the chapters
     * their explicit links name (an imported or shared conversation), and
     * include sessions the workbench created but that have not been sent yet.
     * @param {object | null} list - `SessionListState`.
     * @param {object[]} books - catalog rows.
     * @param {string} targetPath - directory the workbench creates sessions in; empty when unknown.
     * @param {Record<string, object>} pending - created-but-unused intents by session id.
     * @param {Set<string>} archivedIds - archived session ids, hidden like in the sidebar.
     * @param {Set<string>} freshIds - pending ids created during this page visit.
     * @param {Record<string, object[]>} links - extra placements by session id.
     * @returns {{ byChapter: Map<string, Record<string, object[]>>, unresolved: number, loaded: boolean, pendingCount: number }} the index.
     */
    function buildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links) {
      const byChapter = new Map()
      const byArtifact = new Map()
      // Every id the index placed (chapter, product or pending). The product
      // section uses it to tell an openable producer from a session that is no
      // longer on this machine.
      const knownIds = new Set()
      if (list === null || list === undefined || list.phase !== 'ready' || !Array.isArray(list.ids) || list.byId === undefined) {
        return { byChapter, byArtifact, knownIds, unresolved: 0, loaded: false, pendingCount: 0 }
      }
      const byId = new Map(books.map(book => [book.id, book]))
      const titleCounts = new Map()
      for (const book of books) titleCounts.set(book.title, (titleCounts.get(book.title) ?? 0) + 1)
      const seen = new Set()
      const placed = new Set()
      let unresolved = 0
      let pendingCount = 0
      const marker = (bookId, code, id) => `${bookId}|${code}|${id}`
      // One bucket per mode: the index sorts every bucket below, so a mode
      // added to the mode list must not leave its bucket undefined.
      const emptyGroups = modes => Object.fromEntries(modes.map(mode => [mode, []]))
      const push = (book, code, mode, row, artifact = '') => {
        knownIds.add(row.id)
        if (artifact !== '') {
          const artifactKey = `${book.id}|${code}|${artifact}`
          const artifactGroups = byArtifact.get(artifactKey) ?? emptyGroups(ALL_MODES)
          artifactGroups[mode].push(row)
          byArtifact.set(artifactKey, artifactGroups)
          placed.add(marker(book.id, code, row.id))
          return
        }
        const key = `${book.id}|${code}`
        const groups = byChapter.get(key) ?? emptyGroups(ALL_MODES)
        groups[mode].push(row)
        byChapter.set(key, groups)
        placed.add(marker(book.id, code, row.id))
      }
      for (const id of list.ids) {
        const summary = list.byId[id]
        if (summary === undefined) continue
        if (archivedIds.has(id)) continue
        if (summary.origin === 'subagent') continue
        // A session attached to another workspace cannot authorize this library's files.
        if (typeof summary.cwd === 'string' && summary.cwd !== '' && targetPath !== '' && !sameDirectory(summary.cwd, targetPath)) continue
        const parsed = parseSessionTitle(summary.title)
        if (parsed === null) {
          // Bracket + code but no usable mode is still a near miss the user should see counted.
          if (typeof summary.title === 'string' && /^[\[【].+?[\s\u3000]+c\d{2,3}[\]】]/i.test(summary.title)) unresolved += 1
          continue
        }
        if (parsed.mode === null) {
          unresolved += 1
          continue
        }
        const titled = titleCounts.get(parsed.bookKey) === 1 ? books.find(book => book.title === parsed.bookKey) : undefined
        const book = byId.get(parsed.bookKey) ?? titled
        if (book === undefined || !Array.isArray(book.chapters)) {
          unresolved += 1
          continue
        }
        if (!book.chapters.some(chapter => chapter.code === parsed.code)) {
          unresolved += 1
          continue
        }
        push(book, parsed.code, parsed.mode, {
          id,
          title: typeof summary.title === 'string' ? summary.title : '',
          displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
          bookTitle: book.title,
          chapterTitle: (book.chapters.find(chapter => chapter.code === parsed.code) ?? {}).title ?? '',
          updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          running: summary.running === true,
          pending: false,
          viaLink: false,
        }, parsed.artifact)
        seen.add(id)
      }
      // Explicit placements: a conversation imported into a chapter, or one that
      // belongs to several. Its title is left alone, so it may sit under both its
      // title's chapter and any linked ones — each chapter lists it once.
      for (const [id, entries] of Object.entries(links ?? {})) {
        if (!Array.isArray(entries)) continue
        const summary = list.byId[id]
        if (summary === undefined || archivedIds.has(id) || summary.origin === 'subagent') continue
        for (const entry of entries) {
          if (entry === null || typeof entry !== 'object') continue
          const book = byId.get(entry.bookId)
          if (book === undefined || !Array.isArray(book.chapters)) continue
          const chapter = book.chapters.find(item => item.code === entry.code)
          if (chapter === undefined) continue
          if (!ALL_MODES.includes(entry.mode)) continue
          if (placed.has(marker(book.id, chapter.code, id))) continue
          push(book, chapter.code, entry.mode, {
            id,
            title: typeof summary.title === 'string' ? summary.title : '',
            displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
            bookTitle: book.title,
            chapterTitle: chapter.title ?? '',
            updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
            running: summary.running === true,
            pending: false,
            viaLink: true,
            link: { bookId: book.id, code: chapter.code, mode: entry.mode, artifact: typeof entry.artifact === 'string' ? entry.artifact : '' },
          }, typeof entry.artifact === 'string' ? entry.artifact : '')
          seen.add(id)
        }
      }
      // Created but never sent: shown under its chapter with the intended title,
      // which becomes durable only when the first turn starts.
      for (const [id, entry] of Object.entries(pending ?? {})) {
        if (seen.has(id) || archivedIds.has(id)) continue
        // A pending blank the user already opened is shown by the conversation,
        // not by the workbench; hiding it avoids a row that looks kept. One
        // created in this visit stays visible so New always gives feedback.
        if (!freshIds.has(id) && sessionIsRetained(id)) continue
        const summary = list.byId[id]
        if (summary === undefined || summary.blank !== true) continue
        if (summary.origin === 'subagent') continue
        if (typeof summary.cwd === 'string' && summary.cwd !== '' && targetPath !== '' && !sameDirectory(summary.cwd, targetPath)) continue
        const book = byId.get(entry.bookId)
        if (book === undefined || !Array.isArray(book.chapters)) continue
        const chapter = book.chapters.find(item => item.code === entry.code)
        if (chapter === undefined) continue
        if (!ALL_MODES.includes(entry.mode)) continue
        push(book, entry.code, entry.mode, {
          id,
          title: entry.title,
          displayTitle: entry.title,
          bookTitle: book.title,
          chapterTitle: chapter.title ?? '',
          updatedAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
          running: false,
          pending: true,
        })
        pendingCount += 1
        seen.add(id)
      }
      for (const groups of byChapter.values()) {
        for (const mode of ALL_MODES) groups[mode].sort((left, right) => right.updatedAt - left.updatedAt)
      }
      return { byChapter, byArtifact, knownIds, unresolved, loaded: true, pendingCount }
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
      const body = { book: bookId, code, mode, section: true }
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
  createSessionId,
  ensureSharedBranch,
  markSharedBranch,
  isSharedBranch,
  renameSession,
  readHostSessionOptIn,
}
