/**
 * The waiting room between a page's 给简单题 act and the chapter's chat pane.
 *
 * A note/exercise page's button reaches the page layer as one `pdfdesk:act`
 * message and leaves it as one `pdfdesk:html-action` event (`app/panes/
 * reader.js`). That event is only heard while the chat pane of that chapter is
 * **mounted**, and the pane is mounted only while its chat tab is the lit tab of
 * its half: a chapter with no chat open — or with the chat opened but another
 * tab lit — has no listener at all, and the click used to look dead.
 *
 * So the page layer parks the act here first and only then announces it. The
 * chat pane reads this queue when it mounts and whenever the page repeats the
 * click, and it spends the act when it is actually sent: the queue is what
 * survives the gap between the click and a pane that can take it, and it is the
 * reason a second click on the same button cannot become a second turn while
 * the first one is still waiting.
 *
 * One entry per chapter (`book|code`, compared case-insensitively because the
 * catalog writes chapter codes both ways). A newer act for the same chapter
 * replaces the older one — one act is one turn — unless it is the *same* act,
 * in which case the waiting entry is kept as it is.
 *
 * 2026-12-14 (T-111): the 习题 picker's submit parks an `exercise-solve` act
 * carrying the picked problems in `exercises` (comma-separated P4 addresses).
 * The field is optional — every other act keeps the shape it had — and it is
 * part of the signature, so two selections of one group are two requests.
 *
 * These helpers are the pure half (React-free, no `window`), pinned by
 * `test/chat-act-queue.test.mjs`; the reader parks acts and the chat pane
 * spends them.
 * @module dsh-pdf-workbench/client/features/chat/act-queue
 */

    /**
     * The parked act of each chapter, by {@link chatActKey}.
     * @type {Map<string, { id: number, action: string, address: string, text: string, link: string, exercises: string, bookId: string, code: string }>}
     */
    const chatActs = new Map()

    /** The id of the last parked act; one act is one turn, so ids never repeat. */
    let chatActSequence = 0

    /**
     * The chapter's one pending chat focus, by {@link chatActKey}.
     *
     * A Q&A card's 「在答疑里看」 link is not a question: it asks the chapter's
     * chat to bring the answer the card was taken from into view (2026-12-14,
     * T-105). The click arrives in the page layer, which parks the card address
     * here and reveals the chat; the pane consumes it once the 答疑 slot's
     * messages are on screen, so the same request works whether the chat is
     * already mounted or has to be opened first.
     * @type {Map<string, { address: string, at: number }>}
     */
    const chatFoci = new Map()

    /** How long a pending focus waits for the chat to show its messages. */
    const CHAT_FOCUS_TTL_MS = 15000

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /**
     * The queue key of one chapter: `<bookId>|<code>`, both lowercased.
     *
     * The Host's catalog writes a code as `c04` in one record and `C04` in
     * another, so the key is case-folded the way the 疑问 inbox folds its
     * chapter ids; an empty half yields '' and never names a chapter.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @returns {string} the key, or '' when either half is missing.
     */
    function chatActKey(bookId, code) {
      const book = textOf(bookId).toLowerCase()
      const chapter = textOf(code).toLowerCase()
      if (book === '' || chapter === '') return ''
      return `${book}|${chapter}`
    }

    /**
     * What makes two clicks the same act: the action, the address, the text and
     * the product link the page named (N2b/N3), plus the exercise scope a 习题
     * press carries (2026-12-14, T-111). A different address, another 题干,
     * another exercise page or another set of picked problems is another
     * request: two selections of the same group must both be sent.
     * @param {{ action?: unknown, address?: unknown, text?: unknown, link?: unknown, exercises?: unknown }} act - the act.
     * @returns {string} the signature.
     */
    function chatActSignature(act) {
      return `${textOf(act.action)}\n${textOf(act.address)}\n${textOf(act.text)}\n${textOf(act.link)}\n${textOf(act.exercises)}\n${textOf(act.group)}`
    }

    /**
     * Park one act for its chapter, replacing whatever was waiting there.
     *
     * The chapter comes from the frame that sent the act (the page layer tags
     * it), never from the address: an address is chapter-local. An act without
     * a chapter or without an action cannot be routed and is refused here
     * instead of being parked under a key nobody reads.
     *
     * The same act is parked once: a second click while the first one waits
     * returns the waiting entry unchanged, so one click cannot turn into two
     * turns when the pane finally sends it.
     * @param {{ action?: unknown, address?: unknown, text?: unknown, link?: unknown, exercises?: unknown, bookId?: unknown, code?: unknown }} payload - the act and its chapter.
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, bookId: string, code: string } | null} the parked act, or null when it cannot be routed.
     */
    function queueChatAct(payload) {
      if (payload === null || typeof payload !== 'object') return null
      const action = textOf(payload.action)
      const bookId = textOf(payload.bookId)
      const code = textOf(payload.code)
      const key = chatActKey(bookId, code)
      if (key === '' || action === '') return null
      const waiting = chatActs.get(key)
      if (waiting !== undefined && chatActSignature(waiting) === chatActSignature(payload)) return waiting
      chatActSequence += 1
      const act = {
        id: chatActSequence,
        action,
        address: typeof payload.address === 'string' ? payload.address : '',
        text: typeof payload.text === 'string' ? payload.text : '',
        // N2b/N3: the produced page the act came from (a bare stem, already
        // validated by the bridge). The chat needs it for 「加载习题」; the queue
        // is where the click waits before any pane can use it.
        link: typeof payload.link === 'string' ? payload.link : '',
        // 2026-12-14 (T-111): the problems a 习题 picker submit picked
        // (comma-separated P4 addresses, the bridge's own shape). The request
        // quotes exactly this list; an act without one keeps the old shape.
        exercises: typeof payload.exercises === 'string' ? payload.exercises : '',
        // 2026-12-16: the whole group's addresses, so the solving prompt can
        // ask for metadata for every question while still answering only the
        // picked subset. Optional and additive; older acts read '' here.
        group: typeof payload.group === 'string' ? payload.group : '',
        bookId,
        code,
      }
      chatActs.set(key, act)
      return act
    }

    /**
     * The act waiting for one chapter, without spending it.
     *
     * The chat pane polls this: the act stays parked while the pane is not able
     * to send it (no chat yet, the prefix gate, an empty 习题 slot) and is only
     * spent by {@link takeChatAct} or {@link dropChatAct} when it is sent.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, bookId: string, code: string } | null} the act, or null.
     */
    function peekChatAct(bookId, code) {
      const key = chatActKey(bookId, code)
      if (key === '') return null
      return chatActs.get(key) ?? null
    }

    /**
     * Spend one chapter's waiting act and return it.
     *
     * Reading it and clearing it is one step on purpose: the two consumption
     * paths (the page's announcement and the pane's own mount) can both run
     * around one click, and only the first one may get the act.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, bookId: string, code: string } | null} the spent act, or null.
     */
    function takeChatAct(bookId, code) {
      const key = chatActKey(bookId, code)
      if (key === '') return null
      const act = chatActs.get(key) ?? null
      if (act !== null) chatActs.delete(key)
      return act
    }

    /**
     * Spend one chapter's waiting act only when it is still the named act.
     *
     * A turn that finishes late must not drop the click the user made meanwhile:
     * the newer act has its own id and stays parked.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} id - the act the caller believes it spent.
     * @returns {boolean} true when that act was the waiting one and is gone.
     */
    function dropChatAct(bookId, code, id) {
      const key = chatActKey(bookId, code)
      if (key === '') return false
      const act = chatActs.get(key)
      if (act === undefined || act.id !== id) return false
      chatActs.delete(key)
      return true
    }

    /**
     * Forget every parked act and the id counter. Tests and debugging only:
     * the app never clears the queue, because an act belongs to its chapter
     * until it is sent or the user moves the pane off 习题.
     * @returns {void}
     */
    function clearChatActs() {
      chatActs.clear()
      chatActSequence = 0
    }

    /**
     * Park one chat focus for a chapter, replacing whatever was waiting there.
     *
     * The address is the note card's own P4 address, never a chat message id:
     * the chat looks for the last answer that carries that address, so the link
     * survives restarts, re-answers and a reopened conversation. A request older
     * than {@link CHAT_FOCUS_TTL_MS} is ignored, so a chat that can never show
     * that answer does not keep stealing the scroll on a later repaint.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} address - the note card's address.
     * @param {number} [now] - the current time, for tests.
     * @returns {boolean} true when the request was parked.
     */
    function requestChatFocus(bookId, code, address, now) {
      const key = chatActKey(bookId, code)
      const wanted = textOf(address)
      if (key === '' || wanted === '') return false
      chatFoci.set(key, { address: wanted, at: typeof now === 'number' && Number.isFinite(now) ? now : Date.now() })
      return true
    }

    /**
     * The address one chapter's chat should bring into view, or ''.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {number} [now] - the current time, for tests.
     * @returns {string} the address, or '' when none (or an expired one) waits.
     */
    function peekChatFocus(bookId, code, now) {
      const key = chatActKey(bookId, code)
      if (key === '') return ''
      const entry = chatFoci.get(key)
      if (entry === undefined) return ''
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (at - entry.at > CHAT_FOCUS_TTL_MS) {
        chatFoci.delete(key)
        return ''
      }
      return entry.address
    }

    /**
     * Spend one chapter's pending focus, only when it still names this address.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} address - the address the caller has just scrolled to.
     * @returns {boolean} true when it was the pending one and is gone.
     */
    function takeChatFocus(bookId, code, address) {
      const key = chatActKey(bookId, code)
      if (key === '') return false
      const entry = chatFoci.get(key)
      if (entry === undefined || entry.address !== textOf(address)) return false
      chatFoci.delete(key)
      return true
    }

    /**
     * Forget every pending focus. Tests and debugging only.
     * @returns {void}
     */
    function clearChatFoci() {
      chatFoci.clear()
    }

export {
  chatActKey,
  chatActSignature,
  queueChatAct,
  peekChatAct,
  takeChatAct,
  dropChatAct,
  clearChatActs,
  requestChatFocus,
  peekChatFocus,
  takeChatFocus,
  clearChatFoci,
}
