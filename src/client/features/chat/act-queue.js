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
 * 2026-12-19 (片 F2): the textbook question page's read-only 「问 AI 这道题」
 * parks an `ask-ai` act carrying `prompt`/`label`/`source`/`ref`. Those four
 * fields are stored only for `ask-ai` (every other parked act keeps exactly the
 * shape it had), and the prompt and label join the signature so two questions
 * about the same address are two requests instead of one de-duplicated entry.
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
     * press carries (2026-12-14, T-111), plus the prompt and label of an
     * `ask-ai` press (2026-12-19, 片 F2). A different address, another 题干,
     * another exercise page, another set of picked problems or another question
     * on the same address is another request: two selections of the same group
     * and two asks about one exercise must both be sent.
     *
     * A JSON list rather than a newline join: a prompt is multi-line text, so a
     * separator a prompt can itself contain could make two different questions
     * share one signature. Old acts have empty prompt/label and keep the same
     * equality rules they always had.
     * @param {{ action?: unknown, address?: unknown, text?: unknown, link?: unknown, exercises?: unknown, group?: unknown, prompt?: unknown, label?: unknown }} act - the act.
     * @returns {string} the signature.
     */
    function chatActSignature(act) {
      return JSON.stringify([
        textOf(act.action),
        textOf(act.address),
        textOf(act.text),
        textOf(act.link),
        textOf(act.exercises),
        textOf(act.group),
        textOf(act.prompt),
        textOf(act.label),
      ])
    }

    /**
     * The safe `{bookId, code, address}` copy of a queued ask's `ref`, or null.
     * The bridge already checked it; this only keeps a fresh three-key object
     * (never the caller's own) and refuses any half that is not a non-empty
     * string, so the parked shape is always `{bookId, code, address} | null`.
     * @param {unknown} value - the payload's `ref`.
     * @returns {{ bookId: string, code: string, address: string } | null} the copy, or null.
     */
    function askRefOf(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      if (typeof value.bookId !== 'string' || value.bookId === '') return null
      if (typeof value.code !== 'string' || value.code === '') return null
      if (typeof value.address !== 'string' || value.address === '') return null
      return { bookId: value.bookId, code: value.code, address: value.address }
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
     * 2026-12-19 (片 F2): an `ask-ai` act keeps the four fields its request is
     * built from — `prompt`, `label`, `source` and the safe `ref` object — and
     * every other action keeps exactly the old key list. The chapter itself is
     * still named by the caller's `bookId`/`code`; `ref` is only a copy.
     * @param {{ action?: unknown, address?: unknown, text?: unknown, link?: unknown, exercises?: unknown, group?: unknown, prompt?: unknown, label?: unknown, source?: unknown, ref?: unknown, bookId?: unknown, code?: unknown }} payload - the act and its chapter.
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, group: string, bookId: string, code: string, prompt?: string, label?: string, source?: string, ref?: { bookId: string, code: string, address: string } | null } | null} the parked act, or null when it cannot be routed.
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
      const askRef = action === 'ask-ai' ? askRefOf(payload.ref) : null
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
        // 2026-12-19 (片 F2): the read-only ask's own fields. Only an ask-ai
        // act gains them; every other parked act keeps the key list it had.
        ...(action === 'ask-ai' ? {
          prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
          label: typeof payload.label === 'string' ? payload.label.trim() : '',
          source: typeof payload.source === 'string' ? payload.source : '',
          // A fresh three-key copy or null — never the caller's own object
          // (the bridge already checked it, this only keeps the shape stable).
          ref: askRef,
        } : {}),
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
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, group: string, bookId: string, code: string, prompt?: string, label?: string, source?: string, ref?: { bookId: string, code: string, address: string } | null } | null} the act, or null.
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
     * @returns {{ id: number, action: string, address: string, text: string, link: string, exercises: string, group: string, bookId: string, code: string, prompt?: string, label?: string, source?: string, ref?: { bookId: string, code: string, address: string } | null } | null} the spent act, or null.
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
