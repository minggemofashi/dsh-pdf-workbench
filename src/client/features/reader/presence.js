/**
 * Reading presence in the right column.
 *
 * The study clock only asks the Host "is the user reading, and what": the Host
 * answers from the last report it received. The chapter preview reports its own
 * page, but the column can also show a PDF through the host's own file viewer
 * (`dsh-resource://file/session/<sid>/<rel>`), where nothing of this plugin is
 * mounted — and a report is what keeps a reader who never turns a page from
 * looking idle.
 *
 * So this watcher asks the column what it is showing: while it is expanded and
 * the active tab is a chapter PDF of this library, the Host hears a beat. The
 * page comes from the chapter's shared view (or the stored position); the file
 * address is resolved back to a chapter through the catalog's `pdfPath`, so an
 * official preview of the same file counts as the same reading.
 *
 * Nothing here runs when the column is collapsed or shows another tab: the tab
 * the user is looking at is the only thing that counts as reading.
 * @module dsh-pdf-workbench/client/features/reader/presence
 */

import { request } from '../../shared/api.js'
import { clientContext } from '../../shared/plugin-context.js'
import { sideTarget } from '../../shared/side-panel.js'
import { trace } from '../../shared/trace.js'
import { readView } from '../../shared/viewer-bus.js'
import { readStoredPage } from './state.js'

    /** How often the column is asked what it shows. The Host's reading TTL is 2 minutes. */
    const BEAT_MS = 15_000
    /** The host's own file address: one of these shows a real file in the column. */
    const FILE_PREFIX = 'dsh-resource://file/'
    /** How long the chapter index is trusted before a miss refetches it. */
    const INDEX_TTL_MS = 60_000
    /** How long to wait for the right column's service to arrive. */
    const ATTACH_RETRY_MS = 500
    const ATTACH_ATTEMPTS = 20

    /** One beat timer per page, plus the attach retry while the service is late. */
    let stopPresence = null

    /** The chapter index: `{ bookId, code, path }` per chapter that has a PDF. */
    let chapterRows = null
    let chapterRowsAt = 0
    let chapterRowsBusy = null

    /**
     * Compare two paths the way the catalog and an address spell them.
     * @param {string} value - a path from either side.
     * @returns {string} lower-case, forward slashes.
     */
    function normalizePath(value) {
      return String(value).replace(/\\/g, '/').toLowerCase()
    }

    /**
     * The workspace-relative file a `dsh-resource://file/session/<sid>/<rel>`
     * address names. The host's viewer records exactly that shape.
     * @param {string} contentId - the tab's content id.
     * @returns {string} the relative path, or '' when the address is not one.
     */
    function fileRel(contentId) {
      if (typeof contentId !== 'string' || !contentId.startsWith(FILE_PREFIX)) return ''
      let url
      try {
        url = new URL(contentId)
      } catch {
        return ''
      }
      const parts = url.pathname.split('/').filter(part => part !== '').map(part => {
        try {
          return decodeURIComponent(part)
        } catch {
          return part
        }
      })
      // `session/<sid>/<rel…>`: the file travels below the session's id.
      if (parts.length < 3 || parts[0] !== 'session') return ''
      return parts.slice(2).join('/')
    }

    /**
     * Read (and cache) the chapters that have a PDF, so a file address can be
     * mapped back to the chapter it belongs to.
     * @returns {Promise<Array<{ bookId: string, code: string, path: string }>>} the rows.
     */
    async function loadChapterRows() {
      if (chapterRows !== null && Date.now() - chapterRowsAt < INDEX_TTL_MS) return chapterRows
      if (chapterRowsBusy !== null) return chapterRowsBusy
      chapterRowsBusy = request('GET', 'bootstrap')
        .then(payload => {
          const rows = []
          const books = payload !== null && payload !== undefined && Array.isArray(payload.books) ? payload.books : []
          for (const book of books) {
            if (book === null || typeof book !== 'object' || !Array.isArray(book.chapters)) continue
            for (const chapter of book.chapters) {
              if (chapter === null || typeof chapter !== 'object') continue
              if (typeof chapter.pdfPath !== 'string' || chapter.pdfPath === '') continue
              rows.push({ bookId: book.id, code: chapter.code, path: normalizePath(chapter.pdfPath) })
            }
          }
          chapterRows = rows
          chapterRowsAt = Date.now()
          return rows
        })
        .catch(error => {
          trace('side', 'reading presence: catalog failed', String(error))
          // Keep whatever was known; a missing catalog must not throw every beat.
          chapterRows = chapterRows ?? []
          chapterRowsAt = Date.now()
          return chapterRows
        })
        .finally(() => {
          chapterRowsBusy = null
        })
      return chapterRowsBusy
    }

    /**
     * Match one workspace-relative file against the catalog's chapter paths.
     * @param {Array<{ bookId: string, code: string, path: string }>} rows - the chapter index.
     * @param {string} rel - the file's workspace-relative path.
     * @returns {{ bookId: string, code: string } | null} the chapter, or null.
     */
    function matchChapterPath(rows, rel) {
      const suffix = `/${normalizePath(rel)}`
      for (const row of rows) {
        if (row.path.endsWith(suffix)) return { bookId: row.bookId, code: row.code }
      }
      return null
    }

    /**
     * Which chapter one tab address shows.
     * @param {string} contentId - the tab's content id.
     * @returns {Promise<{ bookId: string, code: string } | null>} the chapter, or null for anything else.
     */
    async function chapterOf(contentId) {
      const own = sideTarget(contentId)
      if (own !== null) return own
      const rel = fileRel(contentId)
      // The column can show any file the host can preview; only a PDF of this
      // library is reading. Checking the suffix here also keeps the catalog
      // fetch from running for a text or image tab.
      if (rel === '' || !rel.toLowerCase().endsWith('.pdf')) return null
      return matchChapterPath(await loadChapterRows(), rel)
    }

    /**
     * Report one beat if the column is showing a chapter PDF right now.
     * @param {object} sidebar - the right column's service.
     * @returns {Promise<void>} completion (best effort).
     */
    async function beat(sidebar) {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      let expanded = false
      try {
        expanded = sidebar.isExpanded() === true
      } catch {
        return
      }
      if (!expanded) return
      let tab = null
      try {
        tab = sidebar.active()
      } catch {
        return
      }
      const contentId = tab === null || tab === undefined ? '' : tab.contentId
      if (typeof contentId !== 'string' || contentId === '') return
      const chapter = await chapterOf(contentId)
      if (chapter === null) return
      const shared = Number(readView(chapter.bookId, chapter.code).page)
      const page = Number.isFinite(shared) && shared > 0
        ? Math.round(shared)
        : readStoredPage(chapter.bookId, chapter.code) ?? 1
      void request('POST', 'reader-page', { book: chapter.bookId, code: chapter.code, page }).catch(() => {})
    }

    /**
     * Start watching the right column. Idempotent: a second call is a no-op
     * until the returned disposer runs.
     * @returns {() => void} the disposer.
     */
    function startReadingPresence() {
      if (stopPresence !== null) return stopPresence
      if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
      let beatTimer = null
      let retryTimer = null
      let attempts = 0
      const onTick = () => {
        const sidebar = clientContext === null ? null : clientContext.get('sidebarRight')
        if (sidebar === undefined || sidebar === null) return
        void beat(sidebar)
      }
      const attach = () => {
        const sidebar = clientContext === null ? null : clientContext.get('sidebarRight')
        // The column's service may mount after this plugin: wait for it rather
        // than lose the heartbeat for the whole page's lifetime.
        if (sidebar === undefined || sidebar === null || typeof sidebar.active !== 'function') {
          attempts += 1
          if (attempts <= ATTACH_ATTEMPTS) retryTimer = window.setTimeout(attach, ATTACH_RETRY_MS)
          return
        }
        retryTimer = null
        beatTimer = window.setInterval(onTick, BEAT_MS)
        window.addEventListener('focus', onTick)
        document.addEventListener('visibilitychange', onTick)
        onTick()
      }
      attach()
      const stop = () => {
        if (retryTimer !== null) window.clearTimeout(retryTimer)
        if (beatTimer !== null) window.clearInterval(beatTimer)
        retryTimer = null
        beatTimer = null
        window.removeEventListener('focus', onTick)
        document.removeEventListener('visibilitychange', onTick)
        if (stopPresence === stop) stopPresence = null
      }
      stopPresence = stop
      return stop
    }

export {
  BEAT_MS,
  INDEX_TTL_MS,
  startReadingPresence,
  normalizePath,
  fileRel,
  matchChapterPath,
  chapterOf,
}
