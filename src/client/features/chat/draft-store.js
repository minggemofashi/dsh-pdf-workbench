/**
 * The chat composer's unsent text, one entry per chapter.
 *
 * A draft that only lives in `useState` dies with the pane: switching to
 * another window, closing the split or restarting DSH throws it away. This
 * module is the chapter's own storage behind that state: `CHAT_DRAFT_STORAGE`
 * plus `book|code` holds `{ [mode]: text }`, so every chapter (and every slot
 * inside it) comes back exactly as it was left. It is deliberately React-free
 * and takes the store as an argument, so the rules below are testable with a
 * plain object; no caller writes a key by hand.
 * @module dsh-pdf-workbench/client/features/chat/draft-store
 */
import { CHAT_DRAFT_STORAGE } from '../../shared/storage-keys.js'

    /**
     * The page's own store, or nothing when there is no page (a server render,
     * a test, a blocked localStorage). Reading it may itself throw, so the
     * lookup is guarded here rather than at every call.
     * @returns {Storage|null} the store or null.
     */
    function defaultStorage() {
      try {
        if (typeof window === 'undefined' || window === null) return null
        return window.localStorage ?? null
      } catch {
        return null
      }
    }

    /** A string id as stored: no trimming, but nothing that is not a string. */
    function idOf(value) {
      return typeof value === 'string' && value !== '' ? value : ''
    }

    /**
     * The key of one chapter's drafts, `pdfdesk:chat:draft:` + `book|code`.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the key, or '' when either id is missing.
     */
    function draftKey(bookId, code) {
      const book = idOf(bookId)
      const chapter = idOf(code)
      if (book === '' || chapter === '') return ''
      return `${CHAT_DRAFT_STORAGE}${book}|${chapter}`
    }

    /**
     * Whether one chapter's draft map holds no text at all.
     * @param {object|null|undefined} drafts - `{ [mode]: text }`.
     * @returns {boolean} true when no mode has a non-empty string.
     */
    function isEmptyDrafts(drafts) {
      if (drafts === null || drafts === undefined || typeof drafts !== 'object') return true
      for (const value of Object.values(drafts)) {
        if (typeof value === 'string' && value !== '') return false
      }
      return true
    }

    /**
     * Read one chapter's drafts.
     *
     * Only a JSON object of non-empty strings survives: a broken value, an
     * array, a number or a null is dropped instead of throwing into the pane.
     * A missing chapter or an unreadable store is the empty map.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {Storage|null} [storage] - the store; defaults to localStorage.
     * @returns {{[mode: string]: string}} the drafts it could trust.
     */
    function readDrafts(bookId, code, storage = defaultStorage()) {
      const key = draftKey(bookId, code)
      if (key === '' || storage === null || storage === undefined) return {}
      let raw = null
      try {
        raw = storage.getItem(key)
      } catch {
        return {}
      }
      if (typeof raw !== 'string' || raw === '') return {}
      let parsed = null
      try {
        parsed = JSON.parse(raw)
      } catch {
        return {}
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      /** @type {{[mode: string]: string}} */
      const drafts = {}
      for (const mode of Object.keys(parsed)) {
        const value = parsed[mode]
        if (typeof value === 'string' && value !== '') drafts[mode] = value
      }
      return drafts
    }

    /**
     * Write one chapter's drafts, dropping the empty ones first.
     *
     * The write is best-effort: a full or blocked localStorage returns false
     * instead of surfacing a quota error. An empty result is stored as `{}`;
     * reading it back is the empty map either way.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object|null|undefined} drafts - `{ [mode]: text }`.
     * @param {Storage|null} [storage] - the store; defaults to localStorage.
     * @returns {boolean} true when the write landed.
     */
    function writeDrafts(bookId, code, drafts, storage = defaultStorage()) {
      const key = draftKey(bookId, code)
      if (key === '' || storage === null || storage === undefined) return false
      const kept = {}
      if (drafts !== null && drafts !== undefined && typeof drafts === 'object' && !Array.isArray(drafts)) {
        for (const mode of Object.keys(drafts)) {
          const value = drafts[mode]
          if (typeof value === 'string' && value !== '') kept[mode] = value
        }
      }
      try {
        storage.setItem(key, JSON.stringify(kept))
      } catch {
        return false
      }
      return true
    }

export {
  draftKey,
  isEmptyDrafts,
  readDrafts,
  writeDrafts,
}
