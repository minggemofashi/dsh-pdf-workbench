/**
 * The conversation one chapter was last on: its chat slot and its session.
 *
 * The chat pane's `slot` and `picked` live only in `useState`, so a reload, a
 * DSH restart or a return to the chapter all start over on the default slot's
 * newest session. This module is the chapter's own storage behind that state:
 * one {@link CHAT_LAST_KEY} value holds `{ v: 1, chapters: { '<book>|<code>':
 * { slot, sessionId } } }`, the chapter written last at the end of `chapters`
 * so the object order is the order of use and only the newest
 * {@link CHAT_LAST_LIMIT} chapters are kept. It is deliberately React-free and
 * takes no dependencies beyond the two tables, so every rule here is testable
 * with a plain object; no caller writes the key by hand.
 * @module dsh-pdf-workbench/client/shared/chat-last
 */
import { ALL_MODES, CHAT_SLOTS, chatSlotOf } from './session-modes.js'
import { CHAT_LAST_KEY } from './storage-keys.js'

    /** The schema version stored beside `chapters`; any other version is not read. */
    const CHAT_LAST_VERSION = 1

    /** How many chapters one value keeps; the oldest are dropped first. */
    const CHAT_LAST_LIMIT = 200

    /** Keys a JSON object may carry without being an own entry of the map. */
    const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

    /**
     * The page's own store, or nothing when there is no page (a server render,
     * a test, a blocked localStorage). The lookup itself may throw, so it is
     * guarded here rather than at every call.
     * @returns {Storage|null} the store or null.
     */
    function chatLastStorage() {
      try {
        if (typeof window === 'undefined' || window === null) return null
        return window.localStorage ?? null
      } catch {
        return null
      }
    }

    /** A string id as stored: no trimming, but nothing that is not a non-empty string. */
    function idOf(value) {
      return typeof value === 'string' && value !== '' ? value : ''
    }

    /**
     * The map key of one chapter, `book|code`.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the key, or '' when either id is missing.
     */
    function chatLastChapterKey(bookId, code) {
      const book = idOf(bookId)
      const chapter = idOf(code)
      if (book === '' || chapter === '') return ''
      return `${book}|${chapter}`
    }

    /**
     * The slot a stored value names, normalised to a chat slot the pane offers.
     *
     * A current slot is kept as it is. A legacy mode the pane no longer offers
     * (`general` / `extract` / `guide`) folds through `chatSlotOf` into the slot
     * that owns it, so an old record still restores somewhere real. Anything
     * else — a number, a blank, a name this build never used — is no memory at
     * all, never a guess at the default slot.
     * @param {unknown} value - the stored `slot`.
     * @returns {string} a `CHAT_SLOTS` member, or ''.
     */
    function chatLastSlotOf(value) {
      if (typeof value !== 'string' || value === '') return ''
      if (CHAT_SLOTS.includes(value)) return value
      return ALL_MODES.includes(value) ? chatSlotOf(value) : ''
    }

    /**
     * One stored chapter entry as it can be trusted, or null.
     * @param {unknown} value - the stored entry.
     * @returns {{ slot: string, sessionId: string } | null} the entry.
     */
    function chatLastEntryOf(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const record = /** @type {Record<string, unknown>} */ (value)
      const slot = chatLastSlotOf(record.slot)
      if (slot === '') return null
      return { slot, sessionId: typeof record.sessionId === 'string' ? record.sessionId : '' }
    }

    /**
     * The whole stored chapter map, as much of it as can be trusted.
     *
     * Missing, unparseable, wrong-version or wrong-shaped values are the empty
     * map: a broken key is "no memory", never an error thrown into the pane.
     * @param {Storage} storage - the store to read.
     * @returns {{[chapter: string]: object}} the raw entries (validated by the caller).
     */
    function chatLastChapters(storage) {
      let raw = null
      try {
        raw = storage.getItem(CHAT_LAST_KEY)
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
      if (parsed.v !== CHAT_LAST_VERSION) return {}
      const chapters = parsed.chapters
      if (chapters === null || typeof chapters !== 'object' || Array.isArray(chapters)) return {}
      return chapters
    }

    /**
     * The conversation one chapter was last on.
     *
     * Only the stored pair is returned: whether that session is still one of
     * the chapter's sessions is the chat pane's own check (it falls back to the
     * slot's newest row). A chapter that was never written, a missing key, a
     * broken value and an unknown slot are all `null`.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ slot: string, sessionId: string } | null} the memory, or null.
     */
    function readChatLastSession(bookId, code) {
      const key = chatLastChapterKey(bookId, code)
      if (key === '') return null
      const storage = chatLastStorage()
      if (storage === null) return null
      const chapters = chatLastChapters(storage)
      if (!Object.prototype.hasOwnProperty.call(chapters, key)) return null
      return chatLastEntryOf(chapters[key])
    }

    /**
     * Remember the conversation one chapter is on.
     *
     * Only a real chat slot and a non-empty session id are stored; an unknown
     * slot writes nothing at all instead of a value the read side would reject.
     * The chapter is removed from the map and inserted again, so the object
     * order stays the order of use, and only the newest {@link CHAT_LAST_LIMIT}
     * chapters survive. An unreadable or full store is silent: the visit still
     * works, it just starts over next time.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ slot?: unknown, sessionId?: unknown } | null | undefined} value - the conversation.
     * @returns {void}
     */
    function rememberChatLastSession(bookId, code, value) {
      const key = chatLastChapterKey(bookId, code)
      if (key === '') return
      const storage = chatLastStorage()
      if (storage === null) return
      const record = value !== null && typeof value === 'object' ? value : {}
      const slot = chatLastSlotOf(record.slot)
      if (slot === '') return
      const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
      if (sessionId === '') return
      const current = chatLastChapters(storage)
      /** @type {{[chapter: string]: { slot: string, sessionId: string }}} */
      const chapters = {}
      for (const id of Object.keys(current)) {
        if (id === key || RESERVED_KEYS.has(id)) continue
        const entry = chatLastEntryOf(current[id])
        if (entry === null) continue
        chapters[id] = entry
      }
      chapters[key] = { slot, sessionId }
      const ids = Object.keys(chapters)
      if (ids.length > CHAT_LAST_LIMIT) {
        for (const id of ids.slice(0, ids.length - CHAT_LAST_LIMIT)) delete chapters[id]
      }
      try {
        storage.setItem(CHAT_LAST_KEY, JSON.stringify({ v: CHAT_LAST_VERSION, chapters }))
      } catch {
        // Storage unavailable or full: this visit simply starts over next time.
      }
    }

export {
  readChatLastSession,
  rememberChatLastSession,
}
