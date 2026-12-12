/**
 * One chapter's shared view state: page, mode, scale and the revision ticks
 * the ink, question and annotation layers watch.
 *
 * The reader and the right-column preview are two views of the same chapter,
 * so both go through this link instead of each keeping a page of its own; a
 * jump or a scroll goes through `syncView`, which is the only writer.
 * @module dsh-pdf-workbench/client/shared/viewer-bus
 */

import { trace } from './trace.js'

    /** Repaint token and the listeners waiting on it. @type {{ token: number, listeners: Set<Function> }} */
    const viewerBus = { token: 0, listeners: new Set() }

    /**
     * Ask the page to repaint its single-page canvas after a view swap.
     * @returns {void}
     */
    function bumpViewer() {
      viewerBus.token += 1
      viewerBus.listeners.forEach(listener => listener(viewerBus.token))
    }

    /**
     * What each end may publish. The reader owns the zoom, mode, variant and the
     * file's version counters; the side preview only shares the mode, so its zoom
     * and file revisions never travel back. The page is not published here: it
     * has a cause (a user jump or a scroll report) and goes through
     * setChapterPage / reportChapterPage below, which is the only writer.
     * @type {Record<string, string[]>}
     */
    const VIEW_PUBLISHED = {
      reader: ['scale', 'mode', 'variant', 'docRev', 'annotRev', 'questionRev'],
      side: ['mode', 'annotRev', 'questionRev'],
    }

    /**
     * One chapter's shared view state, keyed `book:code`.
     * @type {Map<string, { state: object, listeners: Set<Function> }>}
     */
    const viewLinks = new Map()

    /**
     * The link record for one chapter, created on first use.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ state: object, listeners: Set<Function> }} the shared record.
     */
    function viewLink(bookId, code) {
      const key = `${bookId}:${code}`
      let link = viewLinks.get(key)
      if (link === undefined) {
        link = { state: {}, listeners: new Set() }
        viewLinks.set(key, link)
      }
      return link
    }

    /**
     * Merge one end's view into the chapter's shared state.
     *
     * Only fields that differ are published, which is what stops an echo: an
     * end that just applied the other's change has nothing left to say.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object} state - the publishing end's current view.
     * @param {'reader'|'side'} origin - which end publishes.
     * @returns {void}
     */
    function syncView(bookId, code, state, origin) {
      const link = viewLink(bookId, code)
      const patch = {}
      const fields = VIEW_PUBLISHED[origin] ?? []
      for (const name of fields) {
        const value = state[name]
        if (value !== undefined && link.state[name] !== value) patch[name] = value
      }
      if (Object.keys(patch).length === 0) return
      Object.assign(link.state, patch, { origin, cause: 'sync' })
      broadcastView(link)
    }

    /**
     * Hand one chapter's merged state to every listener. One broken end must not
     * break the other one.
     * @param {{ state: object, listeners: Set<Function> }} link - the chapter record.
     * @returns {void}
     */
    function broadcastView(link) {
      const snapshot = { ...link.state }
      link.listeners.forEach(listener => {
        try {
          listener(snapshot)
        } catch (error) {
          trace('side', 'listener failed', String(error))
        }
      })
    }

    /**
     * Listen for the other end's view changes.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {Function} listener - receives the merged state.
     * @returns {Function} the disposer.
     */
    function subscribeView(bookId, code, listener) {
      const link = viewLink(bookId, code)
      link.listeners.add(listener)
      return () => { link.listeners.delete(listener) }
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {object} the last published state for the chapter (empty before either end publishes).
     */
    function readView(bookId, code) {
      return viewLink(bookId, code).state
    }

export {
  viewerBus,
  bumpViewer,
  viewLinks,
  viewLink,
  VIEW_PUBLISHED,
  readView,
  subscribeView,
  broadcastView,
  syncView,
}
