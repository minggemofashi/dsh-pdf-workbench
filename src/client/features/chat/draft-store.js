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

    /** The suffix that keeps a slot's composer attachments beside its text. */
    const ATTACHMENT_SUFFIX = '.attachments'

    /**
     * The key one slot's attachments live under, `qa.attachments`, in the same
     * chapter map as the text. One store, one write, one clear.
     * @param {string} slot - the chat slot.
     * @returns {string} the key, or '' when the slot is missing.
     */
    function attachmentDraftKey(slot) {
      const mode = idOf(slot)
      return mode === '' ? '' : `${mode}${ATTACHMENT_SUFFIX}`
    }

    /**
     * Whether one key holds an attachment list rather than composer text.
     * @param {string} key - a key in the chapter's draft map.
     * @returns {boolean} true for the attachment keys.
     */
    function isAttachmentDraftKey(key) {
      return typeof key === 'string' && key.endsWith(ATTACHMENT_SUFFIX)
    }

    /**
     * One value as the store keeps it: non-empty text, or a non-empty list of
     * plain objects under an attachment key. Everything else is dropped.
     * @param {string} key - the key the value belongs to.
     * @param {unknown} value - the stored value.
     * @returns {string | object[] | undefined} the kept value.
     */
    function keptValue(key, value) {
      if (typeof value === 'string') {
        return value === '' || isAttachmentDraftKey(key) ? undefined : value
      }
      if (!isAttachmentDraftKey(key) || !Array.isArray(value)) return undefined
      const items = value.filter(item => item !== null && typeof item === 'object' && !Array.isArray(item))
      return items.length === 0 ? undefined : items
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
      for (const [key, value] of Object.entries(drafts)) {
        if (typeof value === 'string' && value !== '') return false
        if (isAttachmentDraftKey(key) && Array.isArray(value) && value.length > 0) return false
      }
      return true
    }

    /**
     * Read one chapter's drafts.
     *
     * Only a JSON object of non-empty strings (and attachment lists under
     * `<slot>.attachments`) survives: a broken value, a stray array, a number or
     * a null is dropped instead of throwing into the pane. A missing chapter or
     * an unreadable store is the empty map.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {Storage|null} [storage] - the store; defaults to localStorage.
     * @returns {{[mode: string]: string | object[]}} the drafts it could trust.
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
      /** @type {{[mode: string]: string | object[]}} */
      const drafts = {}
      for (const mode of Object.keys(parsed)) {
        const value = keptValue(mode, parsed[mode])
        if (value !== undefined) drafts[mode] = value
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
     * @param {object|null|undefined} drafts - `{ [mode]: text | attachments }`.
     * @param {Storage|null} [storage] - the store; defaults to localStorage.
     * @returns {boolean} true when the write landed.
     */
    function writeDrafts(bookId, code, drafts, storage = defaultStorage()) {
      const key = draftKey(bookId, code)
      if (key === '' || storage === null || storage === undefined) return false
      const kept = {}
      if (drafts !== null && drafts !== undefined && typeof drafts === 'object' && !Array.isArray(drafts)) {
        for (const mode of Object.keys(drafts)) {
          const value = keptValue(mode, drafts[mode])
          if (value !== undefined) kept[mode] = value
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
  attachmentDraftKey,
  draftKey,
  isEmptyDrafts,
  readDrafts,
  writeDrafts,
}
