/**
 * The chat side of a 疑问 announcement: which pane takes it, how the older text
 * form joins the unsent draft, and how one mark becomes the generic
 * `{ kind, id, label, payload }` composer attachment.
 *
 * A question mark lives on the PDF, not in a conversation. The reader's preview
 * composes one block of text for a created mark (`features/questions/inject.js`)
 * and announces it as a window event — `QUESTION_INJECT_EVENT`, registered in
 * `shared/events.js`. A chat pane takes it only when the conversation is
 * **already open on that same chapter** and is on the 答疑 slot: a question
 * must never be written into a conversation it does not belong to, and taking
 * one must never create a session, switch a slot, open a chat or send anything.
 * With no pane listening the mark is simply not announced.
 *
 * These helpers are the pure half (React-free, no `window`), pinned by
 * `test/chat-question-inject.test.mjs`; the pane owns the listener and the
 * draft write.
 * @module dsh-pdf-workbench/client/features/chat/questions-inbox
 */

    /** The one slot a question lands in: 答疑 (Q&A). */
    const QA_SLOT = 'qa'

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** A plain object, or {} for anything else. */
    function recordOf(value) {
      return value !== null && typeof value === 'object' ? value : {}
    }

    /**
     * Whether this chat pane takes one announced question, and how.
     *
     * The chapter decides first: the mark belongs to the chapter it was drawn
     * in, so a pane showing another one drops it (no warning, no UI — the
     * recipient is simply the wrong conversation). The slot decides second: only
     * 答疑 takes question text; 习题 is solving a chapter and any other value is
     * not a chat slot at all. Chapter ids compare case-insensitively (chapter
     * codes are written both ways across the catalog's records), everything else
     * is exact.
     * @param {{ bookId?: unknown, code?: unknown, chapter?: { bookId?: unknown, code?: unknown } | null, activeSlot?: unknown }} input - the announced mark's chapter, the pane's chapter and its active slot.
     * @returns {string} `'append'` when the draft takes the text, `''` otherwise.
     */
    function questionInboxTarget(input) {
      const state = recordOf(input)
      const chapter = recordOf(state.chapter)
      const bookId = textOf(state.bookId)
      const code = textOf(state.code)
      // A mark without a chapter can never be matched: guessing one would put
      // it into whichever conversation happens to be open.
      if (bookId === '' || code === '') return ''
      if (bookId.toLowerCase() !== textOf(chapter.bookId).toLowerCase()) return ''
      if (code.toLowerCase() !== textOf(chapter.code).toLowerCase()) return ''
      if (textOf(state.activeSlot) !== QA_SLOT) return ''
      return 'append'
    }

    /**
     * One draft text plus one announced block, as the composer holds them.
     *
     * The injected block is a paragraph of its own, so it starts two newlines
     * after what the reader already typed and both sides are trimmed (a draft
     * never keeps leading or trailing whitespace). An empty announcement never
     * eats the draft, and an empty draft is just the block.
     * @param {unknown} previous - the slot's current draft.
     * @param {unknown} text - the announced block.
     * @returns {string} the draft after the append.
     */
    function appendQuestionText(previous, text) {
      const before = textOf(previous)
      const incoming = textOf(text)
      if (incoming === '') return before
      return before === '' ? incoming : `${before}\n\n${incoming}`
    }

    /**
     * One mark as a generic composer attachment. The composer only knows
     * `{ kind, id, label, payload }`; this builder is the question producer,
     * and a future quote/artifact producer writes the same shape elsewhere.
     * @param {unknown} question - the mark.
     * @param {unknown} [address] - the page's P4 address, or ''.
     * @param {unknown} [preview] - the crop's absolute path; the chip shows it
     *   and the sent prompt promotes it to `payload.image`.
     * @returns {{ kind: 'question', id: string, label: string, payload: { page: number, address: string }, preview: string } | null} the attachment, or null without an id.
     */
    function questionAttachmentOf(question, address, preview) {
      const record = recordOf(question)
      const id = textOf(record.id)
      if (id === '') return null
      const page = Math.round(Number(record.page))
      const name = textOf(record.name) || '疑问'
      return {
        kind: 'question',
        id,
        label: name,
        payload: {
          page: Number.isFinite(page) && page > 0 ? page : 0,
          address: textOf(address),
        },
        preview: textOf(preview),
      }
    }

export {
  QA_SLOT,
  appendQuestionText,
  questionAttachmentOf,
  questionInboxTarget,
}
