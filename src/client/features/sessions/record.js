/**
 * SessionRecord: the one read model for where a conversation belongs.
 *
 * Contract (P3 spec §2, frozen 2026-12-10): a Record says one session is attached
 * to one chapter — and, when a product owns it, to one product. A conversation
 * imported into several chapters therefore has several Records; the identity is
 * `sessionId|bookId|code|artifact`, never the session id alone.
 *
 * Placement sources, highest first: an explicit `links.json` placement, the
 * created-but-unsent `pending.json` intent, the title (`[book cNN] mode`), and
 * finally the product provenance, which never competes for book/code: it only
 * fills the product of a Record the earlier sources already placed (P3-1c).
 * A session known only from provenance still gets a Record, but that Record is
 * never listed — it is the "the source is gone" evidence, not a placement. A
 * link that repeats what the title already says is not a conflict: the title
 * established that Record and keeps it, which is exactly the row the legacy
 * index shows (`viaLink: false`). `placement` names the source that
 * established the Record; it is a debugging aid and takes no part in record
 * identity.
 *
 * `buildSessionIndex` in `./index.js` is the legacy adapter: it folds these
 * Records back into the old `byChapter` / `byArtifact` shape, keeping the old
 * `book|code|id` de-duplication marker, so the workbench looks unchanged. The
 * model is pure — no React, no storage, no window: the stored tier and the
 * "currently retained" question are injected.
 * @module dsh-pdf-workbench/client/features/sessions/record
 */

import { ALL_MODES, KNOWN_TIERS, TIER_TITLE } from '../../shared/session-modes.js'
import { parseSessionTitle } from './state.js'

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

    /** A bracket-shaped title carrying a chapter code: a near miss when no mode parses. */
    const BRACKET_TITLE = /^[\[【].+?[\s\u3000]+c\d{2,3}[\]】]/i

    /**
     * The identity of one placement. One session on one chapter (and product) is
     * one Record; a session placed on two chapters is two Records.
     * @param {string} sessionId - session id.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} artifact - product stem; '' for a chapter conversation.
     * @returns {string} the identity key.
     */
    function recordKey(sessionId, bookId, code, artifact) {
      return `${sessionId}|${bookId}|${code}|${artifact}`
    }

    /**
     * The answer tier a Q&A Record shows: the stored tier wins, then the tier
     * word written into the title (`答疑·精读（续 2）`), else ''.
     * @param {string} mode - the Record's mode.
     * @param {string} title - the session's title.
     * @param {string} sessionId - the session.
     * @param {(id: string) => string} tierOf - reads the stored tier.
     * @returns {string} one of `KNOWN_TIERS` (old data keeps its tier), or ''.
     */
    function recordTier(mode, title, sessionId, tierOf) {
      if (mode !== 'qa') return ''
      let stored = ''
      try {
        const value = tierOf(sessionId)
        if (typeof value === 'string' && KNOWN_TIERS.includes(value)) stored = value
      } catch {
        // An unreadable tier is the same as no stored tier.
      }
      if (stored !== '') return stored
      // The tier follows the separator the title writer uses; a bare word match
      // could hit a product name that happens to contain it.
      let best = ''
      let at = -1
      for (const tier of KNOWN_TIERS) {
        const word = `·${TIER_TITLE[tier]}`
        const index = typeof title === 'string' ? title.indexOf(word) : -1
        if (index !== -1 && (at === -1 || index < at)) {
          best = tier
          at = index
        }
      }
      return best
    }

    /**
     * Build the Records for one session list.
     *
     * Read priority: an explicit link beats the pending intent, the pending
     * intent beats the title, and the title beats product provenance. Provenance
     * only fills the product of a Record the first three sources placed; a
     * session known only from provenance gets an unlisted Record and never
     * overrides a book/code the first three sources decided.
     * @param {object} [input] - the sources.
     * @param {object | null} [input.list] - `SessionListState`; a non-ready list reads as empty.
     * @param {object[]} [input.books] - catalog rows (`id`, `title`, `chapters`).
     * @param {string} [input.targetPath] - directory the workbench creates sessions in; '' when unknown.
     * @param {Record<string, object>} [input.pending] - created-but-unused intents by session id.
     * @param {Set<string>} [input.archivedIds] - archived session ids, hidden like in the sidebar.
     * @param {Set<string>} [input.freshIds] - pending ids created during the current page visit.
     * @param {Record<string, object[]>} [input.links] - extra placements by session id.
     * @param {Array<{ sessionId: string, bookId: string, code: string, artifact: string, title?: string, mode?: string, updatedAt?: number }>} [input.products] - product provenance rows.
     * @param {(id: string) => boolean} [input.isRetained] - whether a Client reference currently holds the session.
     * @param {(id: string) => string} [input.tierOf] - reads the stored answer tier.
     * @returns {{ records: object[], loaded: boolean, unresolved: number, pendingCount: number }} the Records and the legacy counters.
     */
    function sessionRecords(input = {}) {
      const records = []
      if (input === null || typeof input !== 'object') return { records, loaded: false, unresolved: 0, pendingCount: 0 }
      const {
        list = null,
        books = [],
        targetPath = '',
        pending = {},
        archivedIds = new Set(),
        freshIds = new Set(),
        links = {},
        products = [],
        isRetained = () => false,
        tierOf = () => '',
      } = input
      // A half-loaded session list is "nothing known yet", not "no sessions":
      // the legacy index returned the same empty shape.
      if (list === null || list === undefined || list.phase !== 'ready' || !Array.isArray(list.ids) || list.byId === undefined) {
        return { records, loaded: false, unresolved: 0, pendingCount: 0 }
      }
      const catalog = Array.isArray(books) ? books : []
      const byId = new Map(catalog.map(book => [book.id, book]))
      const titleCounts = new Map()
      for (const book of catalog) titleCounts.set(book.title, (titleCounts.get(book.title) ?? 0) + 1)
      const archived = archivedIds instanceof Set ? archivedIds : new Set()
      const fresh = freshIds instanceof Set ? freshIds : new Set()
      const retainedOf = typeof isRetained === 'function' ? isRetained : () => false
      const tierFor = typeof tierOf === 'function' ? tierOf : () => ''
      const directory = typeof targetPath === 'string' ? targetPath : ''
      const byIdentity = new Map()
      // The title claim of each session, so a link that says the same thing is
      // recognised as a repetition instead of a conflict.
      const titleClaims = new Map()
      // Sessions that already have a listed placement: a pending intent is only
      // for a session the title and links did not place anywhere.
      const seen = new Set()
      let unresolved = 0
      let pendingCount = 0
      const outsideWorkspace = summary => typeof summary.cwd === 'string' && summary.cwd !== '' && directory !== '' && !sameDirectory(summary.cwd, directory)
      const add = record => {
        const key = recordKey(record.sessionId, record.bookId, record.code, record.artifact)
        const existing = byIdentity.get(key)
        if (existing !== undefined) return existing
        byIdentity.set(key, record)
        records.push(record)
        return record
      }
      // A Record that did not list before (for example the title branch was
      // skipped because the session belongs to another workspace) becomes a
      // link placement; keep the array in source order for the legacy adapter.
      const move = record => {
        const index = records.indexOf(record)
        if (index === -1) return
        records.splice(index, 1)
        records.push(record)
      }

      /* 1. The title: the old-session fallback, and the source of the product
       *    segment (`[书 c18] 产物甲 · 答疑`). Existing sessions place here. */
      for (const id of list.ids) {
        const summary = list.byId[id]
        if (summary === undefined) continue
        const excluded = archived.has(id) || summary.origin === 'subagent' || outsideWorkspace(summary)
        // `parseSessionTitle` also returns the product segment; naming it here
        // keeps the chapter Record's `artifact` readable.
        /** @type {{ bookKey: string, code: string, mode: string | null, artifact?: string } | null} */
        const parsed = parseSessionTitle(summary.title)
        if (parsed === null) {
          // A bracket + code with no usable mode is a near miss the user should
          // see counted, exactly as the legacy index counted it.
          if (!excluded && typeof summary.title === 'string' && BRACKET_TITLE.test(summary.title)) unresolved += 1
          continue
        }
        if (parsed.mode === null) {
          if (!excluded) unresolved += 1
          continue
        }
        const titled = titleCounts.get(parsed.bookKey) === 1 ? catalog.find(book => book.title === parsed.bookKey) : undefined
        const book = byId.get(parsed.bookKey) ?? titled
        if (book === undefined || !Array.isArray(book.chapters)) {
          if (!excluded) unresolved += 1
          continue
        }
        const chapter = book.chapters.find(item => item.code === parsed.code)
        if (chapter === undefined) {
          if (!excluded) unresolved += 1
          continue
        }
        const title = typeof summary.title === 'string' ? summary.title : ''
        const record = add({
          sessionId: id,
          bookId: book.id,
          code: parsed.code,
          mode: parsed.mode,
          artifact: parsed.artifact,
          tier: recordTier(parsed.mode, title, id, tierFor),
          title,
          displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
          updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          running: summary.running === true,
          blank: summary.blank === true,
          bookTitle: book.title,
          chapterTitle: chapter.title ?? '',
          placement: 'title',
          listed: !excluded,
          pending: false,
          viaLink: false,
        })
        titleClaims.set(id, { record, bookId: book.id, code: parsed.code, artifact: parsed.artifact, mode: parsed.mode })
        if (record.listed === true) seen.add(id)
      }

      /* 2. Explicit links: an imported or shared conversation, and the durable
       *    placement the create path writes next to the title. */
      const linkEntries = links !== null && typeof links === 'object' ? Object.entries(links) : []
      for (const [id, entries] of linkEntries) {
        if (!Array.isArray(entries)) continue
        const summary = list.byId[id]
        if (summary === undefined) continue
        // The legacy index checks the workspace only on the title branch; a link
        // was written by the workbench itself, so it keeps its chapter here.
        const excluded = archived.has(id) || summary.origin === 'subagent'
        const title = typeof summary.title === 'string' ? summary.title : ''
        for (const entry of entries) {
          if (entry === null || typeof entry !== 'object') continue
          const book = byId.get(entry.bookId)
          if (book === undefined || !Array.isArray(book.chapters)) continue
          const chapter = book.chapters.find(item => item.code === entry.code)
          if (chapter === undefined) continue
          if (!ALL_MODES.includes(entry.mode)) continue
          const artifact = typeof entry.artifact === 'string' ? entry.artifact : ''
          const link = { bookId: book.id, code: chapter.code, mode: entry.mode, artifact }
          const claim = titleClaims.get(id)
          if (claim !== undefined && claim.bookId === book.id && claim.code === chapter.code && claim.artifact === artifact) {
            if (claim.mode === entry.mode) {
              // Both sources say the same thing: no conflict. The title row
              // stands, unless the title branch could not list it (another
              // workspace) — then the link is the placement that lists it.
              if (claim.record.listed !== true && excluded !== true) {
                claim.record.placement = 'link'
                claim.record.listed = true
                claim.record.viaLink = true
                claim.record.link = link
                seen.add(id)
                move(claim.record)
              }
              continue
            }
            // A real conflict (a different mode for the same chapter): the link
            // is the higher-priority source and wins.
            const wasListed = claim.record.listed === true
            claim.record.mode = entry.mode
            claim.record.placement = 'link'
            claim.record.listed = excluded !== true
            claim.record.viaLink = true
            claim.record.link = link
            claim.record.tier = recordTier(entry.mode, title, id, tierFor)
            claim.mode = entry.mode
            if (claim.record.listed === true) {
              seen.add(id)
              if (!wasListed) move(claim.record)
            }
            continue
          }
          const key = recordKey(id, book.id, chapter.code, artifact)
          if (byIdentity.has(key)) continue
          const record = add({
            sessionId: id,
            bookId: book.id,
            code: chapter.code,
            mode: entry.mode,
            artifact,
            tier: recordTier(entry.mode, title, id, tierFor),
            title,
            displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
            updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
            running: summary.running === true,
            blank: summary.blank === true,
            bookTitle: book.title,
            chapterTitle: chapter.title ?? '',
            placement: 'link',
            listed: excluded !== true,
            pending: false,
            viaLink: true,
          })
          record.link = link
          if (record.listed === true) seen.add(id)
        }
      }

      /* 3. Created but never sent: shown under its chapter with the intended
       *    title, which becomes durable only when the first turn starts. */
      const pendingEntries = pending !== null && typeof pending === 'object' ? Object.entries(pending) : []
      for (const [id, entry] of pendingEntries) {
        if (entry === null || typeof entry !== 'object') continue
        if (seen.has(id) || archived.has(id)) continue
        // A pending blank the user already opened is shown by the conversation,
        // not by the workbench; one created in this visit stays visible so New
        // always gives feedback.
        if (!fresh.has(id) && retainedOf(id) === true) continue
        const summary = list.byId[id]
        if (summary === undefined || summary.blank !== true) continue
        if (summary.origin === 'subagent') continue
        if (outsideWorkspace(summary)) continue
        const book = byId.get(entry.bookId)
        if (book === undefined || !Array.isArray(book.chapters)) continue
        const chapter = book.chapters.find(item => item.code === entry.code)
        if (chapter === undefined) continue
        if (!ALL_MODES.includes(entry.mode)) continue
        const title = typeof entry.title === 'string' ? entry.title : ''
        const key = recordKey(id, book.id, chapter.code, '')
        if (byIdentity.has(key)) continue
        add({
          sessionId: id,
          bookId: book.id,
          code: chapter.code,
          mode: entry.mode,
          artifact: '',
          tier: recordTier(entry.mode, title, id, tierFor),
          title,
          displayTitle: title,
          updatedAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
          running: false,
          blank: true,
          bookTitle: book.title,
          chapterTitle: chapter.title ?? '',
          placement: 'pending',
          listed: true,
          pending: true,
          viaLink: false,
        })
        pendingCount += 1
        seen.add(id)
      }

      /* 4. Product provenance: only the product and its chapter. A chapter
       *    conversation also publishes products, so provenance is not evidence
       *    of a product-owned conversation by itself. */
      const provenance = Array.isArray(products) ? products : []
      for (const row of provenance) {
        if (row === null || typeof row !== 'object') continue
        const sessionId = typeof row.sessionId === 'string' ? row.sessionId : ''
        if (sessionId === '') continue
        const book = byId.get(row.bookId)
        if (book === undefined || !Array.isArray(book.chapters)) continue
        const code = typeof row.code === 'string' ? row.code : ''
        const chapter = book.chapters.find(item => item.code === code)
        if (chapter === undefined) continue
        const provenanceTitle = typeof row.title === 'string' ? row.title : ''
        // Same shape as the title branch: the product segment the title carries.
        /** @type {{ bookKey: string, code: string, mode: string | null, artifact?: string } | null} */
        const parsed = parseSessionTitle(provenanceTitle)
        const provenanceArtifact = parsed !== null && typeof parsed.artifact === 'string' ? parsed.artifact : ''
        let existing = null
        let missingProduct = null
        for (const record of records) {
          if (record.sessionId !== sessionId || record.bookId !== book.id || record.code !== chapter.code) continue
          if (existing === null) existing = record
          if (missingProduct === null && record.artifact === '') missingProduct = record
        }
        if (existing !== null) {
          // Provenance may fill the product of a chapter Record, but only when
          // the provenance title itself proves the session was a product
          // conversation. Otherwise the row would move to byArtifact and vanish
          // from the chapter list.
          if (provenanceArtifact === '' || missingProduct === null) continue
          const artifact = typeof row.artifact === 'string' && row.artifact !== '' ? row.artifact : provenanceArtifact
          if (artifact === '') continue
          const nextKey = recordKey(sessionId, book.id, chapter.code, artifact)
          if (byIdentity.has(nextKey)) continue
          byIdentity.delete(recordKey(sessionId, book.id, chapter.code, missingProduct.artifact))
          missingProduct.artifact = artifact
          byIdentity.set(nextKey, missingProduct)
          continue
        }
        const artifact = typeof row.artifact === 'string' ? row.artifact : ''
        const key = recordKey(sessionId, book.id, chapter.code, artifact)
        if (byIdentity.has(key)) continue
        const summary = list.byId[sessionId]
        // P3-1c (boss): a provenance-only Record never lists. It is kept as the
        // "the source is gone" evidence (P3 spec §2.1) — not in a chapter or
        // product list, and not in `knownIds` — whatever its archive / origin /
        // workspace state is. Unlike the link branch, provenance describes
        // history, not a placement the workbench wrote.
        const mode = typeof row.mode === 'string' && ALL_MODES.includes(row.mode)
          ? row.mode
          : parsed !== null && parsed.mode !== null ? parsed.mode : 'general'
        const title = summary !== undefined && typeof summary.title === 'string' && summary.title !== ''
          ? summary.title
          : provenanceTitle
        const displayTitle = summary !== undefined && typeof summary.displayTitle === 'string' && summary.displayTitle !== ''
          ? summary.displayTitle
          : provenanceTitle
        add({
          sessionId,
          bookId: book.id,
          code: chapter.code,
          mode,
          artifact,
          tier: recordTier(mode, title, sessionId, tierFor),
          title,
          displayTitle,
          updatedAt: typeof row.updatedAt === 'number'
            ? row.updatedAt
            : summary !== undefined && typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          running: summary !== undefined && summary.running === true,
          blank: summary !== undefined && summary.blank === true,
          bookTitle: book.title,
          chapterTitle: chapter.title ?? '',
          placement: 'product',
          listed: false,
          pending: false,
          viaLink: false,
        })
      }
      return { records, loaded: true, unresolved, pendingCount }
    }

export {
  sameDirectory,
  sessionRecords,
}
