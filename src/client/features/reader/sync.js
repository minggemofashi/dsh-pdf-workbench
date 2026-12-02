/**
 * Annotation sync between the reader and the right-column preview: both panes
 * show the same chapter's marks, so a change in one has to reach the other
 * without the two fighting over who owns the list.
 *
 * `syncChapterAnnotations` mirrors one chapter's marks into the other view,
 * `bumpAnnotRev` ticks the shared revision so both repaint, and the small
 * guard around `annotationSyncs` keeps a mirror from being echoed back.
 * @module dsh-pdf-workbench/client/features/reader/sync
 */

import { request } from '../../shared/api.js'
import { syncView, viewLink } from '../../shared/viewer-bus.js'

    /**
     * Announce an annotation or box edit: the shared counter goes up and the
     * other end re-reads that page from storage. Both ends edit, so neither can
     * own the counter; the link does.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'reader'|'side'} origin - which end edited.
     * @returns {number} the new counter value, for the editor to remember.
     */
    function bumpAnnotRev(bookId, code, origin) {
      const link = viewLink(bookId, code)
      const next = (Number(link.state.annotRev) || 0) + 1
      syncView(bookId, code, { annotRev: next }, origin)
      return next
    }

    /** Delay before one edited page is mirrored to the library. */
    const MIRROR_DELAY_MS = 800

    /** Pending per-page mirror timers, keyed `book:code:page`. */
    const mirrorTimers = new Map()

    /**
     * Mirror one page's annotations to the library, debounced.
     *
     * localStorage is the live store, but it dies with site data or a new
     * browser; the Host keeps `<库根>\.pdfdesk\annotations\<书>\<章>.json` so the
     * notes travel with the library and survive plugin updates.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} page - 1-based page number.
     * @returns {void}
     */
    function mirrorPageAnnotations(bookId, code, page) {
      if (bookId === '' || code === '' || !Number.isFinite(page) || page < 1) return
      const key = `${bookId}:${code}:${page}`
      const held = mirrorTimers.get(key)
      if (held !== undefined) window.clearTimeout(held)
      mirrorTimers.set(key, window.setTimeout(() => {
        mirrorTimers.delete(key)
        let masks = []
        let annots = []
        try {
          masks = JSON.parse(window.localStorage.getItem(`pdfdesk:masks:${bookId}:${code}:${page}`) ?? '[]')
          annots = JSON.parse(window.localStorage.getItem(`pdfdesk:annots:${bookId}:${code}:${page}`) ?? '[]')
        } catch {
          return
        }
        request('POST', 'annotations', { book: bookId, code, page, masks, annots }).catch(() => {
          // offline or a read-only library: the page stays in localStorage only
        })
      }, MIRROR_DELAY_MS))
    }

    /**
     * Every page of one chapter that this browser holds.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Map<number, { page: number, masks: object[], annots: object[] }>} pages by number.
     */
    function localChapterPages(bookId, code) {
      const pages = new Map()
      const prefixMasks = `pdfdesk:masks:${bookId}:${code}:`
      const prefixAnnots = `pdfdesk:annots:${bookId}:${code}:`
      try {
        for (let index = 0; index < window.localStorage.length; index += 1) {
          const key = window.localStorage.key(index)
          if (key === null) continue
          const kind = key.startsWith(prefixMasks) ? 'masks' : key.startsWith(prefixAnnots) ? 'annots' : ''
          if (kind === '') continue
          const prefix = kind === 'masks' ? prefixMasks : prefixAnnots
          const rest = key.slice(prefix.length)
          // A `:right` suffix belongs to the translated column's own ink, not to
          // this page's shared list; the page's own keys are plain numbers.
          if (!/^\d+$/.test(rest)) continue
          const page = Number(rest)
          if (!Number.isFinite(page) || page < 1) continue
          const entry = pages.get(page) ?? { page, masks: [], annots: [] }
          try {
            const parsed = JSON.parse(window.localStorage.getItem(key) ?? '[]')
            entry[kind] = Array.isArray(parsed) ? parsed : []
          } catch {
            entry[kind] = []
          }
          pages.set(page, entry)
        }
      } catch {
        // storage unavailable
      }
      return pages
    }

    /** Chapter annotation syncs already started, so both panes reuse one scan. */
    const annotationSyncs = new Map()

    /** How long one chapter's annotation sync answer is reused. */
    const ANNOT_SYNC_WINDOW_MS = 10000

    /**
     * Bring this browser and the library mirror together for one chapter:
     * pages only the mirror knows are restored locally (a cleared browser or a
     * new machine), pages only this browser knows are handed to the mirror
     * (first run after the update). A page held locally always wins.
     *
     * The reader and the right preview both ask for the same chapter when a
     * session opens; one scan of the whole chapter's storage is enough, so a
     * repeat within {@link ANNOT_SYNC_WINDOW_MS} shares the first answer.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ restored: number, seeded: number }>} what changed on each side.
     */
    async function syncChapterAnnotations(bookId, code) {
      const key = `${bookId}:${code}`
      const running = annotationSyncs.get(key)
      if (running !== undefined && Date.now() - running.at < ANNOT_SYNC_WINDOW_MS) return running.promise
      const promise = syncChapterAnnotationsOnce(bookId, code)
      annotationSyncs.set(key, { at: Date.now(), promise })
      promise.then(() => {}, () => { annotationSyncs.delete(key) })
      return promise
    }

    /**
     * The one scan behind {@link syncChapterAnnotations}.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ restored: number, seeded: number }>} what changed on each side.
     */
    async function syncChapterAnnotationsOnce(bookId, code) {
      if (bookId === '' || code === '') return { restored: 0, seeded: 0 }
      let payload = null
      try {
        payload = await request('GET', `annotations?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
      } catch {
        return { restored: 0, seeded: 0 }
      }
      const remote = payload !== null && payload.pages !== null && typeof payload.pages === 'object' ? payload.pages : {}
      const local = localChapterPages(bookId, code)
      let restored = 0
      for (const [key, entry] of Object.entries(remote)) {
        const page = Number.parseInt(key, 10)
        if (!Number.isFinite(page) || page < 1 || local.has(page)) continue
        try {
          window.localStorage.setItem(`pdfdesk:masks:${bookId}:${code}:${page}`, JSON.stringify(Array.isArray(entry.masks) ? entry.masks : []))
          window.localStorage.setItem(`pdfdesk:annots:${bookId}:${code}:${page}`, JSON.stringify(Array.isArray(entry.annots) ? entry.annots : []))
          restored += 1
        } catch {
          // storage unavailable
        }
      }
      const missing = []
      for (const [page, entry] of local) {
        if (remote[String(page)] === undefined) missing.push({ page, masks: entry.masks, annots: entry.annots })
      }
      let seeded = 0
      if (missing.length > 0) {
        try {
          const result = await request('POST', 'annotations-bulk', { book: bookId, code, pages: missing })
          seeded = typeof result.added === 'number' ? result.added : 0
        } catch {
          // best effort: the next edit mirrors its own page anyway
        }
      }
      return { restored, seeded }
    }

export {
  bumpAnnotRev,
  mirrorPageAnnotations,
  annotationSyncs,
  ANNOT_SYNC_WINDOW_MS,
  syncChapterAnnotations,
  syncChapterAnnotationsOnce,
  mirrorTimers,
  MIRROR_DELAY_MS,
  localChapterPages,
}
