/**
 * The N6b-3 client half: the address bridge between a note/exercise page and
 * the pane that shows it.
 *
 * The Host pages carry one fixed script (`src/host/html-render.js`, committed
 * with the Host half): a click on a card title, an exercise section or an
 * `#addr-…` link posts `{ type: 'pdfdesk:open-address', address }` to the
 * parent, and the parent may post `{ type: 'pdfdesk:focus-address', address }`
 * back to scroll that anchor into view.
 *
 * This module is the parent's side of that protocol, and the only place the
 * two frames are named:
 *
 *   - `registerAddressFrame(win, meta)` keeps a loaded iframe (a `note` page or
 *     a produced `html` page) under its chapter until it unloads. A focus
 *     request that arrives while the frame is not registered is remembered and
 *     delivered when it registers, because a message posted before the page's
 *     own script exists is simply lost (the Host bridge sends no "ready").
 *   - `readOpenAddress(event, win)` is the one message gate: the event must come
 *     from *this* frame, carry the open type and a P4-shaped address. The
 *     address, never a path or product name, is the only thing it yields.
 *   - `readActMessage(event, win)` is the same gate for the page's action button:
 *     a registered note/html frame, the act type, one action from the whitelist,
 *     a P4 address and 1–4000 characters of 题干 text (a longer one is cut, not
 *     refused). It never carries the chapter — the address is chapter-local, so
 *     the caller adds the chapter its frame was registered with.
 *   - The act gate also carries two optional fields (N2b/N3, 2026-12-13): a
 *     `block` (`blk-…`, one note block) and a `link` (a bare product stem, the
 *     page the card belongs to). A malformed value drops that field only, never
 *     the whole act. A third optional field (2026-12-14) is `answer`
 *     (`walk` / `check`): `answer-again` names with it which answer block the
 *     press rewrites; it is dropped when it names anything else, and an
 *     `answer-again` without one is still accepted (the pane warns, not this
 *     gate).
 *   - 2026-12-15: an optional `figure` is the companion illustration a figure
 *     card opens (`ext-math-figure-open`). It is read only when it has the
 *     illustration id shape; a malformed value drops that field alone, never the
 *     act, and every act without one keeps exactly the old key list.
 *   - The page also reports where the reader is: `{ type: 'pdfdesk:scroll',
 *     top }`. The position is remembered per page (see
 *     {@link scrollMemoryKey}) because the number lives only inside the
 *     sandboxed document and a rebuilt frame would otherwise start at its top.
 *     When a frame is registered again the caller posts the remembered top back
 *     (`pdfdesk:restore-scroll`) — before the registration, so a pending
 *     `focus-address` still lands after it and wins.
 *   - A finished text selection reports `{ type: 'pdfdesk:selection', text,
 *     address }` (throttled to one report per 200 ms inside the page, additive
 *     to the protocol above). The address is the nearest `data-pdfdesk-address`
 *     ancestor of the selection, or '' — a passage mid-paragraph has none. This
 *     parent never turns a report into a chip by itself: the pane that shows the
 *     frame offers one「引用」button, and only its click calls
 *     {@link addQuoteToChat}. That keeps selection and attachment apart, and it
 *     is why the report carries no id: the same passage selected twice is still
 *     one chip.
 *
 * The registry is memory-only: no storage key, no workspace schema change, no
 * locale key. Everything here is plain data, so the plain-Node test can drive
 * it with fake windows — {@link addQuoteToChat} only touches the page's
 * `window` and localStorage, both through the same guards the 疑问 inserter
 * uses.
 * @module dsh-pdf-workbench/client/features/workspace/address-bridge
 */

import { addAttachment, attachmentsOf, quoteAttachmentOf } from '../chat/attachment-model.js'
import { attachmentDraftKey, readDrafts, writeDrafts } from '../chat/draft-store.js'
import { QA_SLOT } from '../chat/questions-inbox.js'
import { QUESTION_INJECT_EVENT } from '../../shared/events.js'
import { isTextbookExerciseLink, TEXTBOOK_EXERCISES_TAB } from '../../shared/textbook.js'

    /** The message the Host page sends when a card/section/link is clicked. */
    const BRIDGE_OPEN_TYPE = 'pdfdesk:open-address'

    /** The message the parent sends to scroll one anchor into view. */
    const BRIDGE_FOCUS_TYPE = 'pdfdesk:focus-address'

    /** The message a note/exercise page sends when its action button is pressed. */
    const BRIDGE_ACT_TYPE = 'pdfdesk:act'

    /** The message a note/exercise page sends when the reader scrolled it. */
    const BRIDGE_SCROLL_TYPE = 'pdfdesk:scroll'

    /** The message the parent sends to put one page back where it was left. */
    const BRIDGE_RESTORE_TYPE = 'pdfdesk:restore-scroll'

    /** The message a note/artifact page sends when a text selection ends. */
    const BRIDGE_SELECTION_TYPE = 'pdfdesk:selection'

    /**
     * The message a note page sends when the reader submits a quiz block's
     * answers (2026-12-14, 片 E). It is its own message, not an act: it carries
     * a block id, an answer sheet and the address of the card that block sits
     * on, and the pane writes it back through the notebook route's
     * `answer-quiz` verb.
     */
    const BRIDGE_QUIZ_TYPE = 'pdfdesk:quiz'

    /**
     * The most answers one quiz sheet may carry. The Host's `answer-quiz` route
     * refuses more; the parent repeats the rule so an unbounded message cannot
     * make the pane post a sheet the Host would refuse.
     */
    const BRIDGE_QUIZ_ANSWERS_MAX = 20

    /**
     * The message a note page sends when the reader saves, tombstones or
     * restores one of their own reflections (T-20261218-37). A reflection is
     * not a model block: it has an id, an anchor card address, a before/after
     * position and Markdown of its own. This is its own gate, like the quiz
     * sheet, because the Markdown is far longer than an act's 题干 text.
     */
    const BRIDGE_REFLECTION_TYPE = 'pdfdesk:reflection'

    /** The Host notebook store's own ceiling for one reflection's Markdown. */
    const BRIDGE_REFLECTION_MARKDOWN_MAX = 20000

    /** The reflection id shape the notebook store accepts. */
    const BRIDGE_REFLECTION_ID_PATTERN = /^ref-[A-Za-z0-9_-]{1,64}$/

    /**
     * The most characters one selection report carries. The Host page cuts to
     * the same number; the parent repeats the rule so a stale or foreign
     * message cannot put an unbounded label on a chip.
     */
    const BRIDGE_SELECTION_TEXT_MAX = 4000

    /**
     * The act actions that become a chat turn: the actions the parent hands to
     * the chat queue. The actions the pane handles itself are listed
     * separately in {@link BRIDGE_ACT_PANE_ACTIONS}.
     *
     * `scaffold-same` / `scaffold-steps` / `scaffold-auto` are the three ways an
     * asked-for break-down of an addressed exercise section can run (same
     * solution logic / step by step / let the model pick); the renderer decides
     * which family by the address alone. Two older values stay accepted because
     * a cached page may still send them: `scaffold` is the one value the
     * previous single 拆解 button shipped, and `simple-exercise` is the first
     * value of all. Neither names a mode, so the chat reads that act's kind off
     * its address and takes the mode as `auto`.
     *
     * 2026-12-14 (片 B): the note page's 按例子的证明 (`walk`) and 检验理解
     * (`check`) buttons left this list. The pane answers those two itself — one
     * Host job writing one answer block — so they no longer produce a chat turn;
     * they are pane actions now ({@link BRIDGE_ACT_PANE_ACTIONS}).
     *
     * 2026-12-14 (片 D): the note page's exercise card (`pdfdesk-co--exercise`,
     * with a `link`) gains one more button, `exercise-ask` (「去习题会话生成」).
     * The press asks the model for the chapter's exercise HTML product, so it
     * produces a chat turn and belongs in this list, never in the pane list.
     *
     * 2026-12-14 (T-111): the same circle now carries `exercise-solve` (it opens
     * the 习题 picker, a pane action in {@link BRIDGE_ACT_PANE_ACTIONS}).
     * `exercise-ask` stays here only for a page cached before the change: the
     * page layer opens the same picker for it, so no old page is dead, and the
     * billable 习题-product request is never built from that press any more.
     */
    const BRIDGE_ACT_ACTIONS = Object.freeze([
      'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'simple-exercise',
      'exercise-ask',
    ])

    /** The chat whitelist as a set, so one lookup cannot forget `hasOwn`. */
    const BRIDGE_ACT_ACTION_SET = new Set(BRIDGE_ACT_ACTIONS)

    /**
     * The act actions the pane owns instead of the chat (N2b/N3, 2026-12-13).
     *
     * `hide-block` / `restore-block` prune one note block and then re-read the
     * note page; `open-note` / `open-exercise` light the counterpart document
     * (the chapter's notes page, or the produced page of one product) and let
     * the bridge scroll it to the address; `generate-section` starts the
     * chapter's notes job scoped to one section (`s-4.1`) and lights the notes
     * page so the stage shows the run.
     *
     * 2026-12-14 (片 I): `hide-example-group` / `restore-example-group` are the
     * group title line of an example's card. One press prunes every 条目 of that
     * example, so the message names the whole list in `blocks` (comma-separated
     * `blk-…`, at most {@link BRIDGE_ACT_BLOCKS_MAX}) instead of one `block`, and
     * the pane writes it in one notebook request. Both are pane actions for the
     * same reason as the single block verbs: they are a view decision about the
     * card's blocks, never a question for the model.
     *
     * 2026-12-14 (片 B): `walk` (按例子的证明) and `check` (检验理解) are the
     * two answer buttons on a note card; `answer-again` is the same press on an
     * answer block that already holds one (it names the family in `answer` and
     * the block in `block`). All three start or repeat one short Host job that
     * writes one answer block at the address and then re-read the note page.
     * None of them is a question, so none of them ever enters the chat queue:
     * the list is separate from {@link BRIDGE_ACT_ACTIONS} on purpose.
     *
     * 2026-12-14 (片 E): `quiz-answer` is the same side of the line — a quiz
     * block's 提交 is a write to the notebook, never a chat turn. It travels in
     * its own message ({@link BRIDGE_QUIZ_TYPE}, read by
     * {@link readQuizMessage}) rather than as an act, because a sheet of answers
     * does not fit the act's one-text shape; listing it here keeps one action
     * family and stops a page that still sends it as an act from reaching the
     * chat.
     *
     * 2026-12-14 (T-111): `exercise-solve` is the note page's exercise circle
     * (「生成解答」). It replaced {@link BRIDGE_ACT_ACTIONS}'s `exercise-ask` on
     * the card: the press opens the plugin-side 习题 picker first, and only the
     * picker's submit starts a chat turn — the act itself never enters the chat.
     * `exercise-ask` stays in the chat list for a page cached before this change
     * (the page layer opens the same picker for that value; see
     * `app/panes/reader.js`), so an old page is compatible rather than dead.
     */
    const BRIDGE_ACT_PANE_ACTIONS = Object.freeze([
      'hide-block', 'restore-block', 'hide-example-group', 'restore-example-group',
      'open-note', 'open-exercise', 'generate-section',
      'walk', 'check', 'answer-again', 're-ocr', 'quiz-answer',
      // 2026-12-15: the blocked note page's explicit override — the reader
      // allows the current OCR despite its quality gate. It names the chapter,
      // not a page list, so it carries neither an address nor `pages`.
      'allow-ocr',
      // 2026-12-20: the empty chapter-exercise page's preparation entry. Like
      // allow-ocr it is chapter-level; it opens the notebook preparation sheet
      // and never starts a model turn by itself.
      'open-note-prep',
      // 2026-12-14 (T-105): a Q&A card's 「在答疑里看」 link asks the chapter's
      // chat to show the answer that card was taken from. It is not a question:
      // no turn is started and no model is called.
      'open-chat',
      // 2026-12-14 (T-111): the exercise circle opens the 习题 picker; the
      // legacy `exercise-ask` value (kept in the chat list for cached pages)
      // opens the same panel in the page layer.
      'exercise-solve',
      // 2026-12-15: the note card's 重载 button. One press is one short direct
      // Host call that rewrites only that card's guide content, never a chat
      // turn and never a chapter-wide note task; it names the card by its P4
      // address and may carry the page's KaTeX error report as `katex`.
      'reload-card',
    ])

    /** The pane-action whitelist as a set. */
    const BRIDGE_ACT_PANE_ACTION_SET = new Set(BRIDGE_ACT_PANE_ACTIONS)

    /**
     * The answer family an `answer-again` act may name: which existing answer
     * block the press wants rewritten. `walk` is 按例子的证明 and `check` is
     * 检验理解 — the same two values that name the buttons on a note card.
     */
    const BRIDGE_ACT_ANSWER_VALUES = Object.freeze(['walk', 'check'])

    /** The answer-family whitelist as a set. */
    const BRIDGE_ACT_ANSWER_SET = new Set(BRIDGE_ACT_ANSWER_VALUES)

    /**
     * The block id an act may name: `blk-` plus at most 40 safe characters. It
     * is the Host notebook route's own rule, restated here so a page cannot make
     * the pane post an id the Host would refuse.
     */
    const BRIDGE_ACT_BLOCK_PATTERN = /^blk-[A-Za-z0-9-]{1,40}$/

    /**
     * The stem an act may name: a bare file name, no directory part, no
     * extension and none of the characters Windows forbids in a name.
     */
    const BRIDGE_ACT_LINK_PATTERN = /^[^\\/:*?"<>|]{1,160}$/

    /** The canonical section id a generated exercise page names for a scaffold write. */
    const BRIDGE_ACT_SECTION_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/

    /**
     * The page list an act may name: comma-separated 1-based page numbers, the
     * same shape the renderer emits for a page action. `re-ocr` is the one pane
     * act that names pages instead of an address — the page it was pressed on
     * explains a chapter whose OCR is not usable, so it has no address at all.
     */
    const BRIDGE_ACT_PAGES_PATTERN = /^[0-9]{1,4}(,[0-9]{1,4}){0,19}$/

    /**
     * The block list one group act may name (2026-12-14, 片 I): comma-separated
     * `blk-…` ids, at most {@link BRIDGE_ACT_BLOCKS_MAX} of them. It is the
     * example card's group title line that carries it, and the Host notebook
     * route's `hide-blocks` / `restore-blocks` verbs refuse a longer list, so the
     * parent repeats the rule instead of posting one the Host would refuse.
     */
    const BRIDGE_ACT_BLOCKS_PATTERN = /^blk-[A-Za-z0-9-]{1,40}(,blk-[A-Za-z0-9-]{1,40}){0,49}$/

    /** The most block ids one group act may carry; mirrors the Host's ceiling. */
    const BRIDGE_ACT_BLOCKS_MAX = 50

    /**
     * The illustration id an act may name (2026-12-15): the same short id shape
     * the math-figure schema, the Host renderer and its bridge accept. A figure
     * card's whole surface and its open button carry it as `data-pdfdesk-figure`
     * and the Host bridge forwards it as `figure`; anything outside this shape is
     * dropped here so a stale or foreign message cannot name a file the
     * illustration workbench would refuse.
     */
    const BRIDGE_ACT_FIGURE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/

    /** The most 题干 text one act may carry; a longer one is cut, never refused. */
    const BRIDGE_ACT_TEXT_MAX = 4000

    /**
     * The most characters of KaTeX errors one act may carry (2026-12-15,
     * `reload-card`). The Host page already joins a handful of `.katex-error`
     * lines and cuts them; the parent repeats the bound so a stale or foreign
     * message cannot make the reload request arbitrarily large.
     */
    const BRIDGE_ACT_KATEX_MAX = 2000

    /**
     * The one read-only ask action the textbook question page sends
     * (2026-12-19, 片 F2): 「问 AI 这道题」.
     *
     * It is a chat turn but not one of {@link BRIDGE_ACT_ACTIONS}: it asks
     * nothing about a 拆解 or a 习题 product and carries no 题干 `text`. Its own
     * shape is `{source, label, prompt, ref}` and the gate below checks it on a
     * separate branch; every other unlisted action is still refused.
     */
    const BRIDGE_ACT_ASK_ACTION = 'ask-ai'

    /**
     * The most characters of prompt an `ask-ai` act may carry. The textbook
     * page cuts its own prompt to 3000 characters plus a short lead; a longer
     * message is cut here to the same ceiling as a chat act's 题干 text.
     */
    const BRIDGE_ACT_ASK_PROMPT_MAX = 4000

    /** The most characters of visible label an `ask-ai` act may carry. */
    const BRIDGE_ACT_ASK_LABEL_MAX = 40

    /**
     * The pages that may send an `ask-ai` act. The field is a closed list, not
     * free text, so an unknown source is dropped while the act is kept.
     */
    const BRIDGE_ACT_ASK_SOURCES = Object.freeze(['textbook-exercise'])

    /**
     * The id ceiling for the chapter an `ask-ai` act names (`bookId` / `code`).
     * These are catalog ids (a book title can be Chinese and hold spaces), not
     * P4 addresses, so only emptiness and an upper bound are enforced.
     */
    const BRIDGE_ACT_ASK_ID_MAX = 200

    /**
     * The addresses the bridge may carry: the P4 shape the Host renders
     * (`isNoteAddress`) and the Host bridge script enforces on both ends.
     */
    const BRIDGE_ADDRESS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/

    /**
     * The exercise addresses a 习题 circle may name (2026-12-14): comma-separated
     * P4 addresses, at most sixty, in book order. The page posts the row's run so
     * the chat round asks for that section's problems instead of 「本章习题」; the
     * list is only a scope, never a write.
     */
    const BRIDGE_ACT_EXERCISES_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}(,[A-Za-z0-9][A-Za-z0-9._:-]{0,199}){0,59}$/

    /** The two kinds of page that carry the bridge. */
    const BRIDGE_FRAME_KINDS = Object.freeze(['note', 'html'])
    const BRIDGE_FRAME_KIND_SET = new Set(BRIDGE_FRAME_KINDS)

    /**
     * Whether one value is a P4 address.
     * @param {*} value - the candidate.
     * @returns {boolean} true for a non-empty, bounded P4 address.
     */
    function isBridgeAddress(value) {
      return typeof value === 'string' && BRIDGE_ADDRESS_PATTERN.test(value)
    }

    /**
     * Whether one value names a bridge frame kind.
     * @param {*} value - the candidate.
     * @returns {boolean} true for `note` or `html`.
     */
    function isBridgeFrameKind(value) {
      return typeof value === 'string' && BRIDGE_FRAME_KIND_SET.has(value)
    }

    /**
     * The focus message the page half expects. Built in one place so the shape
     * (and the address it carries) is pinned by the test.
     * @param {string} address - a P4 address.
     * @returns {{ type: string, address: string }} the message.
     */
    function bridgeFocusMessage(address) {
      return { type: BRIDGE_FOCUS_TYPE, address }
    }

    /**
     * The restore message the page half expects. The number is the page's own
     * `scrollTop`; the page clamps it to its height, so a shorter page lands at
     * its end instead of out of range.
     * @param {number} top - the remembered scroll position.
     * @returns {{ type: string, top: number }} the message.
     */
    function bridgeRestoreMessage(top) {
      return { type: BRIDGE_RESTORE_TYPE, top }
    }

    /**
     * The one identity of a bridge frame: its kind plus the chapter it belongs
     * to. Two panes never show the same note page, but the chapter is part of
     * the key so a message cannot cross chapters.
     * @param {*} kind - `note` or `html`.
     * @param {*} bookId - the chapter's book id.
     * @param {*} code - the chapter code.
     * @returns {string} the key, or '' when the parts are unusable.
     */
    function bridgeFrameKey(kind, bookId, code) {
      if (!isBridgeFrameKind(kind)) return ''
      if (typeof bookId !== 'string' || bookId === '') return ''
      if (typeof code !== 'string' || code === '') return ''
      return `${kind}|${bookId}|${code}`
    }

    /**
     * The address a `message` event from one known frame reports, or ''.
     *
     * The browser's own gate is `event.source`: anything can post to this
     * window, so only the frame this component registered is heard. The origin
     * is deliberately not compared — the Host pages are sandboxed without
     * `allow-same-origin`, so their origin is opaque (`null`) and says nothing.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} win - the frame's `contentWindow`.
     * @returns {string} the P4 address, or '' when the event is not this frame's open message.
     */
    function readOpenAddress(event, win) {
      if (event === null || typeof event !== 'object') return ''
      if (win === null || win === undefined) return ''
      if (event.source !== win) return ''
      const data = event.data
      if (data === null || typeof data !== 'object') return ''
      if (data.type !== BRIDGE_OPEN_TYPE) return ''
      return isBridgeAddress(data.address) ? data.address : ''
    }

    /** Loaded frames, one record per registered iframe. */
    const addressFrames = new Set()

    /** One pending address per frame key; a newer request replaces an older one. */
    const pendingFocus = new Map()

    /**
     * The reader's last scroll position per page, keyed by
     * {@link scrollMemoryKey}: `html|book|code|tabName` for a produced page and
     * `note|book|code|view` for the 全程 / 精品 note page. Memory-only — the page
     * itself is rebuilt from the Host, so the number only has to outlive the
     * frame, never the session, and nothing is written to storage.
     */
    const scrollPositions = new Map()

    /**
     * The registered bridge frame a `message` event came from, or null.
     *
     * This is the fallback source gate for callers that do not hold a frame's
     * `contentWindow` (the single 100% column hears its note stage from the
     * page, not from the component that mounted it). The registry only ever
     * holds frames the app registered, and a frame drops out on unmount.
     * @param {*} source - `event.source`.
     * @returns {{ win: *, kind: string, bookId: string, code: string } | null} the frame, or null.
     */
    function bridgeFrameOfSource(source) {
      if (source === null || source === undefined) return null
      for (const frame of addressFrames) {
        if (frame.win === source) return frame
      }
      return null
    }

    /**
     * One act's text: trimmed, and cut to {@link BRIDGE_ACT_TEXT_MAX} characters.
     * @param {*} value - the message's `text`.
     * @returns {string} the text to carry, or '' when there is none.
     */
    function bridgeActText(value) {
      if (typeof value !== 'string') return ''
      const trimmed = value.trim()
      if (trimmed === '') return ''
      // Count characters, not UTF-16 units: a 4000-character limit must not cut
      // an astral character in half.
      const chars = Array.from(trimmed)
      return chars.length > BRIDGE_ACT_TEXT_MAX
        ? chars.slice(0, BRIDGE_ACT_TEXT_MAX).join('')
        : trimmed
    }

    /**
     * One act's block id, or '' when the field is absent or malformed.
     * @param {*} value - the message's `block`.
     * @returns {string} the block id to carry, or ''.
     */
    function bridgeActBlock(value) {
      return typeof value === 'string' && BRIDGE_ACT_BLOCK_PATTERN.test(value) ? value : ''
    }

    /**
     * One act's product stem, or '' when the field is absent or malformed.
     * @param {*} value - the message's `link`.
     * @returns {string} the stem to carry, or ''.
     */
    function bridgeActLink(value) {
      return typeof value === 'string' && BRIDGE_ACT_LINK_PATTERN.test(value) ? value : ''
    }

    /**
     * The canonical section a scaffold act belongs to, or '' when absent or malformed.
     * @param {*} value - the message's `section`.
     * @returns {string} the section id to carry, or ''.
     */
    function bridgeActSection(value) {
      return typeof value === 'string' && BRIDGE_ACT_SECTION_PATTERN.test(value) ? value : ''
    }

    /**
     * One act's page list, or '' when the field is absent or malformed.
     * @param {*} value - the message's `pages`.
     * @returns {string} the list to carry, or ''.
     */
    function bridgeActPages(value) {
      return typeof value === 'string' && BRIDGE_ACT_PAGES_PATTERN.test(value) ? value : ''
    }

    /**
     * One act's block-id list, or '' when the field is absent or malformed
     * (2026-12-14, 片 I). The list travels as the page wrote it — a comma string
     * — and the pane splits it when it posts the group write.
     * @param {*} value - the message's `blocks`.
     * @returns {string} the list to carry, or ''.
     */
    function bridgeActBlocks(value) {
      return typeof value === 'string' && BRIDGE_ACT_BLOCKS_PATTERN.test(value) ? value : ''
    }

    /**
     * One act's exercise scope, or '' when the field is absent or malformed
     * (2026-12-14). It is the 习题 circle's own row list — comma-separated P4
     * addresses — and the pane only quotes it into the request; a malformed list
     * is dropped whole rather than half-quoted into a request that names a
     * problem the reader never asked for.
     * @param {*} value - the message's `exercises`.
     * @returns {string} the list to carry, or ''.
     */
    function bridgeActExercises(value) {
      return typeof value === 'string' && BRIDGE_ACT_EXERCISES_PATTERN.test(value) ? value : ''
    }

    /**
     * One act's page-collected KaTeX error report, or '' when absent. The
     * report is plain text (the page joins each `.katex-error`'s title and
     * source), trimmed and cut to {@link BRIDGE_ACT_KATEX_MAX} characters —
     * a longer report is cut, never a reason to refuse the act.
     * @param {*} value - the message's `katex`.
     * @returns {string} the bounded report, or ''.
     */
    function bridgeActKatex(value) {
      if (typeof value !== 'string') return ''
      const trimmed = value.trim()
      if (trimmed === '') return ''
      const chars = Array.from(trimmed)
      return chars.length > BRIDGE_ACT_KATEX_MAX ? chars.slice(0, BRIDGE_ACT_KATEX_MAX).join('') : trimmed
    }

    /**
     * One act's answer family, or '' when the field is absent or malformed.
     * @param {*} value - the message's `answer`.
     * @returns {string} `walk` or `check`, or ''.
     */
    function bridgeActAnswer(value) {
      return typeof value === 'string' && BRIDGE_ACT_ANSWER_SET.has(value) ? value : ''
    }

    /**
     * One act's illustration id, or '' when the field is absent or malformed
     * (2026-12-15). Only the short schema shape travels; a figure card's
     * `ext-math-figure-open` press names the illustration it opens with it.
     * @param {*} value - the message's `figure`.
     * @returns {string} the illustration id to carry, or ''.
     */
    function bridgeActFigure(value) {
      return typeof value === 'string' && BRIDGE_ACT_FIGURE_PATTERN.test(value) ? value : ''
    }

    /**
     * One `ask-ai` act's prompt: trimmed and cut to
     * {@link BRIDGE_ACT_ASK_PROMPT_MAX} characters. Character count is the
     * same code-point count {@link bridgeActText} uses, so an astral character
     * is never cut in half. An absent, non-string or blank prompt yields ''.
     * @param {*} value - the message's `prompt`.
     * @returns {string} the bounded prompt, or ''.
     */
    function bridgeActAskPrompt(value) {
      if (typeof value !== 'string') return ''
      const trimmed = value.trim()
      if (trimmed === '') return ''
      const chars = Array.from(trimmed)
      return chars.length > BRIDGE_ACT_ASK_PROMPT_MAX
        ? chars.slice(0, BRIDGE_ACT_ASK_PROMPT_MAX).join('')
        : trimmed
    }

    /**
     * One `ask-ai` act's visible label: whitespace collapsed to one space,
     * trimmed and cut to {@link BRIDGE_ACT_ASK_LABEL_MAX} characters. An
     * absent or blank label yields '' so the chat falls back to its own opener.
     * @param {*} value - the message's `label`.
     * @returns {string} the bounded label, or ''.
     */
    function bridgeActAskLabel(value) {
      if (typeof value !== 'string') return ''
      const cleaned = value.replace(/\s+/gu, ' ').trim()
      if (cleaned === '') return ''
      const chars = Array.from(cleaned)
      return chars.length > BRIDGE_ACT_ASK_LABEL_MAX
        ? chars.slice(0, BRIDGE_ACT_ASK_LABEL_MAX).join('')
        : cleaned
    }

    /**
     * One `ask-ai` act's source, kept only when it is on
     * {@link BRIDGE_ACT_ASK_SOURCES}.
     * @param {*} value - the message's `source`.
     * @returns {string} the known source, or ''.
     */
    function bridgeActAskSource(value) {
      return typeof value === 'string' && BRIDGE_ACT_ASK_SOURCES.includes(value) ? value : ''
    }

    /**
     * One chapter id an `ask-ai` act names: a non-empty, trimmed, bounded
     * string; '' when unusable.
     * @param {*} value - the message's `bookId` or `code`.
     * @returns {string} the id, or ''.
     */
    function bridgeActAskId(value) {
      if (typeof value !== 'string') return ''
      const trimmed = value.trim()
      if (trimmed === '') return ''
      return Array.from(trimmed).length > BRIDGE_ACT_ASK_ID_MAX ? '' : trimmed
    }

    /**
     * One `ask-ai` act's reference: a fresh `{bookId, code, address}` object
     * built only from the three whitelisted fields, or null. This is never the
     * message's own object (so extra keys cannot ride through) and every field
     * is re-checked here: the reference is only a copy of the question's
     * identity, never a routing source.
     * @param {*} value - the message's `ref`.
     * @returns {{ bookId: string, code: string, address: string } | null} the safe ref, or null.
     */
    function bridgeActAskRef(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const bookId = bridgeActAskId(value.bookId)
      const code = bridgeActAskId(value.code)
      const address = isBridgeAddress(value.address) ? value.address : ''
      if (bookId === '' || code === '' || address === '') return null
      return { bookId, code, address }
    }

    /**
     * Whether one action belongs to the pane rather than to the chat.
     * @param {*} action - the act's action.
     * @returns {boolean} true for the pane actions.
     */
    function isBridgePaneAct(action) {
      return typeof action === 'string' && BRIDGE_ACT_PANE_ACTION_SET.has(action)
    }

    /**
     * Whether one action belongs to an optional companion bundle rather than
     * to the workbench itself. Companion ids use the reserved `ext-` prefix.
     * @param {*} action - the act's action.
     * @returns {boolean} true for a companion action.
     */
    function isBridgeExtensionAct(action) {
      return typeof action === 'string' && /^ext-[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(action) && action.length <= 64
    }

    /**
     * The act a `message` event from one bridge frame reports, or null.
     *
     * The gate is the same one {@link readOpenAddress} applies, plus the act's
     * own shape: the type must be `pdfdesk:act`, the action must be listed in
     * {@link BRIDGE_ACT_ACTIONS} or {@link BRIDGE_ACT_PANE_ACTIONS}, the address
     * must be P4-shaped and the text must be a string of at most
     * {@link BRIDGE_ACT_TEXT_MAX} characters (a longer text is cut, because the
     * page already sent it). A chat act needs that text — it is the 题干 the
     * model answers; a pane act may carry none, because it only names a block or
     * a page. `block`, `blocks`, `link` and `answer` are optional: a malformed
     * one is dropped and the rest of the act is kept.
     * `katex` (2026-12-15) is the optional report the note page collects from
     * the clicked card's `.katex-error` elements for a `reload-card` press; it
     * is present only when non-empty and cut to {@link BRIDGE_ACT_KATEX_MAX}.
     * `figure` (2026-12-15) is the optional illustration id a figure card names
     * on `ext-math-figure-open`; it is present only when it passes
     * {@link BRIDGE_ACT_FIGURE_PATTERN}, so an invalid one is dropped without
     * losing the act and every act without one keeps its old key list.
     *
     * 2026-12-19 (片 F2): `ask-ai` is the textbook question page's read-only
     * 「问 AI 这道题」. It is accepted on its own branch (not in
     * {@link BRIDGE_ACT_ACTIONS}, so that list keeps its frozen meaning): it
     * needs no `text`, must name a P4 address and a non-empty `bookId`/`code`,
     * and must carry a non-blank `prompt` (cut to
     * {@link BRIDGE_ACT_ASK_PROMPT_MAX}). When — and only when — the action is
     * `ask-ai` the returned act gains `source` (whitelisted, else ''), `label`
     * (whitespace-collapsed, cut to {@link BRIDGE_ACT_ASK_LABEL_MAX}), `prompt`
     * and `ref` (a fresh `{bookId, code, address}` or null). Every other act
     * keeps exactly the key list and values it had.
     *
     * The source is checked against `win` when the caller holds the frame. When
     * `win` is omitted the registered-frame registry answers instead, which is
     * how the single column hears its note stage; an explicit `null` matches
     * nothing, like `readOpenAddress`.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} [win] - the frame's `contentWindow`; omit to accept any registered frame.
     * @returns {{ action: string, address: string, text: string, block: string, blocks: string, link: string, pages: string, answer: string, katex?: string, exercises?: string, group?: string, figure?: string, source?: string, label?: string, prompt?: string, ref?: { bookId: string, code: string, address: string } | null, section?: string, regenerate?: boolean, homework?: boolean } | null} the act, or null.
     */
    function readActMessage(event, win) {
      if (event === null || typeof event !== 'object') return null
      const source = event.source
      if (source === null || source === undefined) return null
      const sourceFrame = bridgeFrameOfSource(source)
      if (win === undefined) {
        if (sourceFrame === null) return null
      } else if (win === null || source !== win) {
        return null
      }
      const data = event.data
      if (data === null || typeof data !== 'object') return null
      if (data.type !== BRIDGE_ACT_TYPE) return null
      const action = typeof data.action === 'string' ? data.action : ''
      const paneAct = isBridgePaneAct(action)
      const extensionAct = isBridgeExtensionAct(action)
      // The read-only ask family is not a chat-list action: it has its own
      // shape and its own branch below, so the frozen chat whitelist is unchanged.
      const askAct = action === BRIDGE_ACT_ASK_ACTION
      if (!BRIDGE_ACT_ACTION_SET.has(action) && !paneAct && !extensionAct && !askAct) return null
      // A page action names pages instead of an address: the page it sits on
      // exists because the chapter has no address space yet (2026-12-13).
      const pages = bridgeActPages(data.pages)
      // `allow-ocr` is a chapter-level decision; `open-note-prep` is the empty
      // textbook page's chapter-level preparation entry. These pane actions
      // legitimately carry neither an address nor a page list.
      if (!isBridgeAddress(data.address) && pages === ''
        && action !== 'allow-ocr' && action !== 'open-note-prep' && !extensionAct) return null
      const text = bridgeActText(data.text)
      // The ask family carries its question in `prompt`; `text` is not its shape.
      if (text === '' && !paneAct && !askAct) return null
      // 2026-12-19 (片 F2): the textbook page's read-only ask. It needs its own
      // address, the chapter it belongs to and a non-blank prompt; a message
      // missing any of them is refused whole rather than half-quoted.
      const askPrompt = askAct ? bridgeActAskPrompt(data.prompt) : ''
      // The old exercise bank predates ask-ai's explicit chapter fields. Its
      // frame was registered by ArtifactHtmlStage with the book/code it is
      // already showing, so a missing (not an invalid explicit) id inherits
      // that trusted frame identity. This keeps the legacy raw message usable
      // without weakening explicit validation or accepting an unregistered window.
      const missingAskBookId = data.bookId === undefined || data.bookId === null || data.bookId === ''
      const missingAskCode = data.code === undefined || data.code === null || data.code === ''
      const askBookId = askAct
        ? (missingAskBookId ? bridgeActAskId(sourceFrame?.bookId) : bridgeActAskId(data.bookId))
        : ''
      const askCode = askAct
        ? (missingAskCode ? bridgeActAskId(sourceFrame?.code) : bridgeActAskId(data.code))
        : ''
      if (askAct && (askPrompt === '' || askBookId === '' || askCode === ''
        || !isBridgeAddress(data.address))) return null
      const exercises = bridgeActExercises(data.exercises)
      // 2026-12-19 (片 B): the new question page may name the whole section a
      // single question belongs to, so the solving request can ask the model
      // for metadata for every problem while solving only the pressed one.
      // This is the picker's own `group` string; a malformed value is dropped
      // and every act without it keeps exactly the old key list.
      const group = bridgeActExercises(data.group)
      // Only scaffold acts on a generated chapter sheet carry the canonical
      // section and the explicit "start a new run" flag; old acts keep their
      // exact key shape.
      const scaffoldAct = action.indexOf('scaffold') === 0
      const section = scaffoldAct ? bridgeActSection(data.section) : ''
      const regenerate = scaffoldAct && data.regenerate === true
      // H52: an address-less homework page marks its scaffold acts so the Host
      // writes the local `<stem>.homework.json` sidecar instead of the
      // canonical chapter index.  Only the literal true survives; every other
      // scaffold act keeps exactly its previous key list.
      const homework = scaffoldAct && data.homework === true
      // 2026-12-15: the illustration a figure card opens. The field is optional
      // and validated by itself; a bad id never refuses the act.
      const figure = bridgeActFigure(data.figure)
      // Only the 重载 action carries the card's KaTeX report; every other act
      // keeps exactly the key list it had.
      const katex = action === 'reload-card' ? bridgeActKatex(data.katex) : ''
      // Only the textbook question page's read-only ask carries these; every
      // other act keeps exactly the key list it always had.
      const askSource = askAct ? bridgeActAskSource(data.source) : ''
      const askLabel = askAct ? bridgeActAskLabel(data.label) : ''
      const askRef = askAct ? bridgeActAskRef(data.ref) : null
      return {
        action,
        address: isBridgeAddress(data.address) ? data.address : '',
        text,
        block: bridgeActBlock(data.block),
        blocks: bridgeActBlocks(data.blocks),
        link: bridgeActLink(data.link),
        pages,
        answer: bridgeActAnswer(data.answer),
        // Only a 习题 circle names a run; every other act keeps the shape it had.
        ...(exercises === '' ? {} : { exercises }),
        // Only the new textbook question page names the whole section; older
        // acts keep exactly the key list they always had.
        ...(group === '' ? {} : { group }),
        ...(section === '' ? {} : { section }),
        ...(regenerate ? { regenerate: true } : {}),
        ...(homework ? { homework: true } : {}),
        // Only a 重载 press may carry the page's KaTeX report; every other act
        // keeps exactly its old key list.
        ...(katex === '' ? {} : { katex }),
        // Only a press inside a figure card names an illustration; every other
        // act keeps exactly the key list it had.
        ...(figure === '' ? {} : { figure }),
        // 2026-12-19 (片 F2): the read-only ask's own fields. They appear only
        // on an ask-ai act; every other act keeps the key list and values above.
        ...(askAct ? { source: askSource, label: askLabel, prompt: askPrompt, ref: askRef } : {}),
      }
    }

    /**
     * One quiz sheet's answers, or null when the field is not a sheet this
     * module may carry: 1–{@link BRIDGE_QUIZ_ANSWERS_MAX} whole numbers from 0
     * to 9. A copy is returned, so the page's own array cannot be mutated
     * through the pane.
     * @param {*} value - the message's `answers`.
     * @returns {number[] | null} the answers, or null.
     */
    function bridgeQuizAnswers(value) {
      if (!Array.isArray(value)) return null
      if (value.length === 0 || value.length > BRIDGE_QUIZ_ANSWERS_MAX) return null
      for (const item of value) {
        if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 9) return null
      }
      return [...value]
    }

    /**
     * The answers a `pdfdesk:quiz` message from one bridge frame reports, or
     * null (2026-12-14, 片 E).
     *
     * The source gate is the same one {@link readActMessage} applies — the event
     * must come from a registered note/html frame (the page is sandboxed, so
     * `event.origin` says nothing) — plus the message's own shape: the quiz
     * type, a `blk-…` block id and a valid answer sheet. The address is read as
     * an optional P4 string: the Host page sends the nearest
     * `[data-pdfdesk-address]` ancestor's address, and '' when the block sits
     * outside any addressed card. The pane needs it to name the card in the
     * notebook write, so it never invents one here.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} [win] - the frame's `contentWindow`; omit to accept any registered frame.
     * @returns {{ block: string, answers: number[], address: string } | null} the sheet, or null.
     */
    function readQuizMessage(event, win) {
      if (event === null || typeof event !== 'object') return null
      const source = event.source
      if (source === null || source === undefined) return null
      if (win === undefined) {
        if (bridgeFrameOfSource(source) === null) return null
      } else if (win === null || source !== win) {
        return null
      }
      const data = event.data
      if (data === null || typeof data !== 'object') return null
      if (data.type !== BRIDGE_QUIZ_TYPE) return null
      const block = bridgeActBlock(data.block)
      if (block === '') return null
      const answers = bridgeQuizAnswers(data.answers)
      if (answers === null) return null
      return { block, answers, address: isBridgeAddress(data.address) ? data.address : '' }
    }

    /**
     * The reflection write a `pdfdesk:reflection` message from one bridge frame
     * reports, or null (T-20261218-37).
     *
     * The source gate is the same one {@link readActMessage} applies — the
     * event must come from a registered note/html frame (the page is sandboxed,
     * so `event.origin` says nothing) — plus the message's own shape: `op` is
     * `save` or `delete`; an existing id must match the store's `ref-…` shape;
     * a save names a non-empty (≤200 chars) anchor, a `before`/`after` position
     * and 1–20000 characters of Markdown. A delete needs only its id. The parent adds the
     * chapter from the frame registration, never from the message.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} [win] - the frame's `contentWindow`; omit to accept any registered frame.
     * @returns {{ op: 'save' | 'delete', id: string, anchor: string, position: 'before' | 'after' | '', markdown: string } | null} the write, or null.
     */
    function readReflectionMessage(event, win) {
      if (event === null || typeof event !== 'object') return null
      const source = event.source
      if (source === null || source === undefined) return null
      if (win === undefined) {
        if (bridgeFrameOfSource(source) === null) return null
      } else if (win === null || source !== win) {
        return null
      }
      const data = event.data
      if (data === null || typeof data !== 'object') return null
      if (data.type !== BRIDGE_REFLECTION_TYPE) return null
      const op = data.op === 'save' || data.op === 'delete' ? data.op : ''
      if (op === '') return null
      const rawId = typeof data.id === 'string' ? data.id : ''
      if (rawId !== '' && !BRIDGE_REFLECTION_ID_PATTERN.test(rawId)) return null
      if (op === 'delete' && rawId === '') return null
      // The notebook store bounds the anchor at 200 characters (it names a card
      // address); the page only carries it through, so the gate mirrors that
      // bound instead of the narrower P4 shape.
      const rawAnchor = typeof data.anchor === 'string' ? data.anchor.trim() : ''
      const anchor = rawAnchor.length <= 200 ? rawAnchor : ''
      const position = data.position === 'before' ? 'before' : data.position === 'after' ? 'after' : ''
      const markdown = typeof data.markdown === 'string' ? data.markdown.trim() : ''
      if (op === 'save') {
        if (anchor === '' || position === '' || markdown === ''
          || markdown.length > BRIDGE_REFLECTION_MARKDOWN_MAX) return null
      }
      return {
        op,
        id: rawId,
        anchor,
        position: op === 'save' ? position : '',
        markdown: op === 'save' ? markdown : '',
      }
    }

    /**
     * Whether one registered frame is the one a `(kind, bookId, code)` names.
     * @param {{ kind: string, bookId: string, code: string }} frame - one record.
     * @param {string} kind - `note` or `html`.
     * @param {string} bookId - the chapter's book id.
     * @param {string} code - the chapter code.
     * @returns {boolean} true when they match.
     */
    function bridgeFrameMatches(frame, kind, bookId, code) {
      return frame.kind === kind && frame.bookId === bookId && frame.code === code
    }

    /**
     * Post one focus message into one frame. A window that has navigated away
     * or was torn down between the registry read and the call must not throw
     * into the render that asked for the focus.
     * @param {{ win: * }} frame - the record.
     * @param {string} address - the P4 address.
     * @returns {boolean} true when the message was handed to the window.
     */
    function postFocusToFrame(frame, address) {
      try {
        frame.win.postMessage(bridgeFocusMessage(address), '*')
        return true
      } catch {
        return false
      }
    }

    /**
     * Consume the address remembered for one frame, if any.
     * @param {*} meta - `{ kind, bookId, code }`.
     * @returns {string} the pending address, or ''.
     */
    function takePendingFocus(meta) {
      if (meta === null || meta === undefined || typeof meta !== 'object') return ''
      const key = bridgeFrameKey(meta.kind, meta.bookId, meta.code)
      if (key === '') return ''
      const address = pendingFocus.get(key)
      if (address === undefined) return ''
      pendingFocus.delete(key)
      return address
    }

    /**
     * Register one loaded frame and deliver the focus request that arrived
     * before it was ready. The caller keeps the returned disposer and calls it
     * when the iframe unmounts (a tab switch, a chapter change, leaving the
     * split), so a stale window is never addressed again.
     * @param {*} win - the iframe's `contentWindow`.
     * @param {{ kind: string, bookId: string, code: string }} meta - what the frame shows.
     * @returns {Function} the unregister function (a no-op for unusable input).
     */
    function registerAddressFrame(win, meta) {
      if (win === null || win === undefined || typeof win.postMessage !== 'function') return () => {}
      if (meta === null || meta === undefined || typeof meta !== 'object') return () => {}
      const key = bridgeFrameKey(meta.kind, meta.bookId, meta.code)
      if (key === '') return () => {}
      const frame = { win, kind: meta.kind, bookId: meta.bookId, code: meta.code }
      addressFrames.add(frame)
      // The page may have been asked for before its iframe existed; onLoad is
      // the first moment its own message listener is guaranteed to be running.
      const pending = takePendingFocus(frame)
      if (pending !== '') postFocusToFrame(frame, pending)
      return () => { addressFrames.delete(frame) }
    }

    /**
     * Send one focus message to every loaded frame of one page kind and chapter.
     * @param {string} kind - `note` or `html`.
     * @param {string} bookId - the chapter's book id.
     * @param {string} code - the chapter code.
     * @param {string} address - the P4 address.
     * @returns {number} how many frames were reached.
     */
    function postFocus(kind, bookId, code, address) {
      if (!isBridgeAddress(address)) return 0
      if (bridgeFrameKey(kind, bookId, code) === '') return 0
      let delivered = 0
      for (const frame of [...addressFrames]) {
        if (!bridgeFrameMatches(frame, kind, bookId, code)) continue
        if (postFocusToFrame(frame, address)) delivered += 1
      }
      return delivered
    }

    /**
     * Ask the counterpart page to scroll to one address, remembering it while
     * no matching frame is loaded yet.
     *
     * The caller cannot know when the iframe finishes loading (the bridge never
     * sends a ready message), so the request is stored per frame key and the
     * registration delivers it. The newest request wins: one click is one
     * target, and a stale address must not overwrite the one the user just
     * picked.
     * @param {string} kind - `note` or `html`.
     * @param {string} bookId - the chapter's book id.
     * @param {string} code - the chapter code.
     * @param {string} address - the P4 address.
     * @returns {boolean} true when a loaded frame took it immediately.
     */
    function requestFrameFocus(kind, bookId, code, address) {
      const key = bridgeFrameKey(kind, bookId, code)
      if (key === '' || !isBridgeAddress(address)) return false
      if (postFocus(kind, bookId, code, address) > 0) return true
      pendingFocus.set(key, address)
      return false
    }

    /**
     * The key one remembered scroll position lives under: the frame kind, the
     * chapter, and the one page that frame shows — an html tab's file name
     * (`html|book|code|tabName`), or a note view (`note|book|code|view`, the
     * 全程 / 精品 page). A chapter can open several products and both note
     * projections are different documents, so each keeps its own place instead
     * of sharing one number with its neighbours.
     * @param {*} kind - `note` or `html`.
     * @param {*} bookId - the chapter's book id.
     * @param {*} code - the chapter code.
     * @param {*} page - the html tab's file name, or the note view.
     * @returns {string} the key, or '' when a part is unusable.
     */
    function scrollMemoryKey(kind, bookId, code, page) {
      if (!isBridgeFrameKind(kind)) return ''
      if (typeof bookId !== 'string' || bookId === '') return ''
      if (typeof code !== 'string' || code === '') return ''
      if (typeof page !== 'string' || page === '') return ''
      return `${kind}|${bookId}|${code}|${page}`
    }

    /**
     * Whether one value is a scroll position this module may store: a whole
     * pixel count, never negative. A page cannot make the parent keep a
     * `NaN`, a string or an offset that could not exist.
     * @param {*} value - the candidate.
     * @returns {boolean} true for a finite, non-negative number.
     */
    function isScrollTop(value) {
      return typeof value === 'number' && Number.isFinite(value) && value >= 0
    }

    /**
     * Remember the scroll position one page reported.
     * @param {string} key - a key from {@link scrollMemoryKey}.
     * @param {*} top - the page's own `scrollTop`.
     * @returns {boolean} true when the position was stored.
     */
    function rememberScrollPosition(key, top) {
      if (typeof key !== 'string' || key === '') return false
      if (!isScrollTop(top)) return false
      scrollPositions.set(key, Math.round(top))
      return true
    }

    /**
     * The remembered scroll position of one page.
     * @param {string} key - a key from {@link scrollMemoryKey}.
     * @returns {number} the position, or 0 when the page never reported one.
     */
    function readScrollPosition(key) {
      const top = scrollPositions.get(key)
      return top === undefined ? 0 : top
    }

    /**
     * The scroll position a `message` event from one known frame reports, or
     * null. The gate is the same one {@link readOpenAddress} applies — the event
     * must come from *this* frame (anything can post to the window) — plus the
     * scroll message's own shape: the type, and a finite non-negative `top`.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} win - the frame's `contentWindow`.
     * @returns {number | null} the position, or null when the event is not this frame's scroll message.
     */
    function readScrollMessage(event, win) {
      if (event === null || typeof event !== 'object') return null
      if (win === null || win === undefined) return null
      if (event.source !== win) return null
      const data = event.data
      if (data === null || typeof data !== 'object') return null
      if (data.type !== BRIDGE_SCROLL_TYPE) return null
      return isScrollTop(data.top) ? data.top : null
    }

    /**
     * One selection report's text: whitespace runs collapsed to one space,
     * trimmed, and cut to {@link BRIDGE_SELECTION_TEXT_MAX} code points. The
     * page sends this shape already; the parent repeats the rule because the
     * string ends up on a chip label and in a dedupe id.
     * @param {*} value - the message's `text`.
     * @returns {string} the text, or '' when there is none.
     */
    function bridgeSelectionText(value) {
      if (typeof value !== 'string') return ''
      const text = value.replace(/\s+/gu, ' ').trim()
      if (text === '') return ''
      const chars = Array.from(text)
      return chars.length > BRIDGE_SELECTION_TEXT_MAX
        ? chars.slice(0, BRIDGE_SELECTION_TEXT_MAX).join('')
        : text
    }

    /**
     * The selection a `message` event from one known frame reports, or null.
     *
     * The gate is the same one {@link readOpenAddress} applies — the event must
     * come from *this* frame (anything can post to the window) — plus the
     * report's own shape: the type and a non-empty text. The address is
     * optional by design: a passage outside any `[data-pdfdesk-address]`
     * element has none, and dropping the whole report for that would lose the
     * passage. A malformed address is dropped to '' instead.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} win - the frame's `contentWindow`.
     * @returns {{ text: string, address: string } | null} the selection, or null when the event is not this frame's selection report.
     */
    function readSelectionMessage(event, win) {
      if (event === null || typeof event !== 'object') return null
      if (win === null || win === undefined) return null
      if (event.source !== win) return null
      const data = event.data
      if (data === null || typeof data !== 'object') return null
      if (data.type !== BRIDGE_SELECTION_TYPE) return null
      const text = bridgeSelectionText(data.text)
      if (text === '') return null
      return { text, address: isBridgeAddress(data.address) ? data.address : '' }
    }

    /**
     * Put one freshly loaded page back where the reader left it.
     *
     * The caller runs this *before* {@link registerAddressFrame}. Registration
     * may post a pending `focus-address` for a card the reader just clicked, and
     * that message has to be the later of the two: messages from one parent to
     * one frame arrive in order, so the explicit jump wins over the remembered
     * place instead of being scrolled over by it.
     * @param {*} win - the iframe's `contentWindow`.
     * @param {string} key - a key from {@link scrollMemoryKey}.
     * @returns {boolean} true when a restore message was handed to the window.
     */
    function restoreScrollPosition(win, key) {
      if (win === null || win === undefined || typeof win.postMessage !== 'function') return false
      if (typeof key !== 'string' || key === '') return false
      const top = readScrollPosition(key)
      if (top <= 0) return false
      try {
        win.postMessage(bridgeRestoreMessage(top), '*')
        return true
      } catch {
        return false
      }
    }

    /**
     * Add one quoted selection to the chapter's unsent 答疑 draft.
     *
     * This is the one place a page selection becomes a chip, and nothing calls
     * it until the reader presses the frame's「引用」button: a selection alone
     * writes nothing. The chip is the same generic attachment the 疑问 mark
     * writes, and it names an address, never the passage — the full text never
     * leaves this function, and only the label's opening characters travel.
     *
     * The announcement is the existing `QUESTION_INJECT_EVENT` with
     * `mode: 'attachment'`, so an open chat pane takes it as it takes a 疑问 and
     * no second channel/event is introduced; with no pane listening the
     * chapter's draft store is written directly and a chat opened later shows
     * the chip. Nothing is sent, no conversation is switched and no session is
     * created. Re-quoting the same passage at the same address is a no-op.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ text?: unknown, address?: unknown, page?: unknown } | null} selection - the reported selection.
     * @returns {boolean} true when the chip is now on the draft (or already was).
     */
    function addQuoteToChat(bookId, code, selection) {
      const book = typeof bookId === 'string' ? bookId.trim() : ''
      const chapter = typeof code === 'string' ? code.trim() : ''
      if (book === '' || chapter === '') return false
      const candidate = selection !== null && typeof selection === 'object' && selection.excerpt === true
        ? { ...selection, bookId: book, code: chapter }
        : selection
      const attachment = quoteAttachmentOf(candidate)
      if (attachment === null) return false
      const detail = { bookId: book, code: chapter, mode: 'attachment', attachment, handled: false }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
        && typeof CustomEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent(QUESTION_INJECT_EVENT, { detail }))
        } catch {
          // A listener's failure must not lose the draft write below.
        }
      }
      if (detail.handled !== true) {
        const drafts = readDrafts(book, chapter)
        const key = attachmentDraftKey(QA_SLOT)
        const current = attachmentsOf(drafts[key])
        const next = addAttachment(current, attachment)
        // The pane reports itself as handled; here a duplicate is still a
        // successful add, because the chip is already on the draft.
        if (next.length !== current.length) writeDrafts(book, chapter, { ...drafts, [key]: next })
      }
      return true
    }

    /**
     * Turn one validated `ask-ai` act into the text the generic quote chip
     * should show. The old bank prefixes its prompt with one instruction line;
     * the remaining title/statement opening is the natural chip label. Only a
     * quote/address is returned — the prompt is never sent as a turn here.
     * @param {*} act - a readActMessage result carrying `prompt`.
     * @returns {{ text: string, address: string } | null} quote input, or null.
     */
    function askQuoteFromAct(act) {
      if (act === null || typeof act !== 'object' || act.action !== BRIDGE_ACT_ASK_ACTION) return null
      const address = typeof act.address === 'string' && isBridgeAddress(act.address) ? act.address : ''
      const prompt = typeof act.prompt === 'string' ? act.prompt.trim() : ''
      if (address === '' || prompt === '') return null
      const lines = prompt.split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
      const text = (lines.length > 1 ? lines.slice(1).join(' ') : prompt).trim()
      return text === '' ? null : { text, address }
    }

    /**
     * The first produced-HTML tab of the pane opposite the one that asked
     * (v1: the exercise page of this chapter). A note card can only be clicked
     * while its stage is the lit tab, so its counterpart cannot be lit in the
     * same pane; a tab parked in that pane's strip is not a counterpart the
     * contract brings forward.
     * @param {*} chapter - the chapter layout record.
     * @param {number} fromPane - the pane whose note stage sent the click.
     * @returns {{ pane: number, index: number, name: string } | null} the tab, or null.
     */
    function counterpartHtmlTab(chapter, fromPane) {
      if (chapter === null || chapter === undefined || typeof chapter !== 'object') return null
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const pane = fromPane === 1 ? 0 : 1
      const target = panes[pane]
      if (target === null || target === undefined || typeof target !== 'object') return null
      const tabs = Array.isArray(target.tabs) ? target.tabs : []
      const index = tabs.findIndex(tab => tab !== null && typeof tab === 'object'
        && tab.kind === 'html' && typeof tab.name === 'string' && tab.name !== '')
      return index < 0 ? null : { pane, index, name: tabs[index].name }
    }

    /**
     * The produced HTML page one `link` act names (N2b/N3, 2026-12-13).
     *
     * The act carries the product's bare stem, and the chapter's folded product
     * list (`chatProducts`: one entry per stem, the screen product first) is what
     * turns that stem back into the file the html tab shows. A PDF-only product
     * has no page to open and yields null: the caller then asks the Host for the
     * listing instead of inventing a file name.
     * @param {Array<{ name?: string, kind?: string }> | null | undefined} products - the chapter's folded products.
     * @param {*} link - the act's stem.
     * @returns {{ kind: string, name: string } | null} the html tab, or null.
     */
    function exerciseTabOf(products, link) {
      // Only note rows whose synthetic link names the unified chapter viewer
      // open the reserved tab. Real legacy/custom product stems (including the
      // user's extra attached or copied problems) still open their own HTML.
      const stem = typeof link === 'string' ? link : ''
      if (stem === TEXTBOOK_EXERCISES_TAB || isTextbookExerciseLink(stem)) {
        return { kind: 'html', name: TEXTBOOK_EXERCISES_TAB }
      }
      if (stem === '' || !Array.isArray(products)) return null
      for (const product of products) {
        if (product === null || product === undefined || typeof product !== 'object') continue
        if (product.kind !== 'html' || typeof product.name !== 'string' || product.name === '') continue
        if (product.name.replace(/\.[^.]+$/u, '') !== stem) continue
        return { kind: 'html', name: product.name }
      }
      return null
    }

    /**
     * Drop every registered frame, pending request and remembered scroll
     * position. Tests call it between sections so one fake window cannot hear
     * another section's message; the app never calls it (the frames unregister
     * themselves).
     * @returns {void}
     */
    function resetAddressFrames() {
      addressFrames.clear()
      pendingFocus.clear()
      scrollPositions.clear()
    }

export {
  BRIDGE_OPEN_TYPE,
  BRIDGE_FOCUS_TYPE,
  BRIDGE_ACT_TYPE,
  BRIDGE_SCROLL_TYPE,
  BRIDGE_RESTORE_TYPE,
  BRIDGE_SELECTION_TYPE,
  BRIDGE_SELECTION_TEXT_MAX,
  BRIDGE_QUIZ_TYPE,
  BRIDGE_QUIZ_ANSWERS_MAX,
  BRIDGE_REFLECTION_TYPE,
  BRIDGE_REFLECTION_MARKDOWN_MAX,
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_PANE_ACTIONS,
  BRIDGE_ACT_ASK_ACTION,
  BRIDGE_ACT_ASK_PROMPT_MAX,
  BRIDGE_ACT_ASK_LABEL_MAX,
  BRIDGE_ACT_ASK_SOURCES,
  BRIDGE_ACT_ASK_ID_MAX,
  BRIDGE_ACT_ANSWER_VALUES,
  BRIDGE_ACT_BLOCK_PATTERN,
  BRIDGE_ACT_LINK_PATTERN,
  BRIDGE_ACT_TEXT_MAX,
  BRIDGE_ADDRESS_PATTERN,
  BRIDGE_FRAME_KINDS,
  isBridgeAddress,
  isBridgeFrameKind,
  isBridgePaneAct,
  isBridgeExtensionAct,
  bridgeFocusMessage,
  bridgeRestoreMessage,
  bridgeFrameKey,
  bridgeFrameMatches,
  bridgeFrameOfSource,
  bridgeActText,
  bridgeActBlock,
  bridgeActLink,
  bridgeActAnswer,
  bridgeActAskPrompt,
  bridgeActAskLabel,
  bridgeActAskSource,
  bridgeActAskId,
  bridgeActAskRef,
  bridgeSelectionText,
  readOpenAddress,
  readActMessage,
  readQuizMessage,
  readReflectionMessage,
  readScrollMessage,
  readSelectionMessage,
  scrollMemoryKey,
  rememberScrollPosition,
  readScrollPosition,
  restoreScrollPosition,
  registerAddressFrame,
  postFocus,
  requestFrameFocus,
  takePendingFocus,
  addQuoteToChat,
  askQuoteFromAct,
  counterpartHtmlTab,
  exerciseTabOf,
  resetAddressFrames,
}
