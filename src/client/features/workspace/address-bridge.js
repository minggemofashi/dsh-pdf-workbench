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
 *     the whole act.
 *
 * The registry is memory-only: no storage key, no workspace schema change, no
 * locale key. Everything here is plain data, so the plain-Node test can drive
 * it with fake windows.
 * @module dsh-pdf-workbench/client/features/workspace/address-bridge
 */

    /** The message the Host page sends when a card/section/link is clicked. */
    const BRIDGE_OPEN_TYPE = 'pdfdesk:open-address'

    /** The message the parent sends to scroll one anchor into view. */
    const BRIDGE_FOCUS_TYPE = 'pdfdesk:focus-address'

    /** The message a note/exercise page sends when its action button is pressed. */
    const BRIDGE_ACT_TYPE = 'pdfdesk:act'

    /**
     * The act actions that become a chat turn: the actions the parent hands to
     * the chat queue. The four actions the pane handles itself are listed
     * separately in {@link BRIDGE_ACT_PANE_ACTIONS}.
     *
     * `scaffold-same` / `scaffold-steps` / `scaffold-auto` are the three ways an
     * asked-for break-down of an addressed exercise section can run (same
     * solution logic / step by step / let the model pick), `check` is a
     * theorem/definition card (a true/false or choice question) and `walk` is
     * the note skeleton's 按例子证明 button (walk the proof through one concrete
     * example); the renderer decides which family by the address alone. Two
     * older values stay accepted because a cached page may still send them:
     * `scaffold` is the one value the previous single 拆解 button shipped, and
     * `simple-exercise` is the first value of all. Neither names a mode, so the
     * chat reads that act's kind off its address and takes the mode as `auto`.
     */
    const BRIDGE_ACT_ACTIONS = Object.freeze([
      'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'check', 'walk', 'simple-exercise',
    ])

    /** The chat whitelist as a set, so one lookup cannot forget `hasOwn`. */
    const BRIDGE_ACT_ACTION_SET = new Set(BRIDGE_ACT_ACTIONS)

    /**
     * The act actions the pane owns instead of the chat (N2b/N3, 2026-12-13).
     *
     * `hide-block` / `restore-block` prune one note block and then re-read the
     * note page; `open-note` / `open-exercise` light the counterpart document
     * (the chapter's notes page, or the produced page of one product) and let
     * the bridge scroll it to the address. None of them is a question, so none
     * of them ever enters the chat queue: the list is separate from
     * {@link BRIDGE_ACT_ACTIONS} on purpose.
     */
    const BRIDGE_ACT_PANE_ACTIONS = Object.freeze(['hide-block', 'restore-block', 'open-note', 'open-exercise'])

    /** The pane-action whitelist as a set. */
    const BRIDGE_ACT_PANE_ACTION_SET = new Set(BRIDGE_ACT_PANE_ACTIONS)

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

    /** The most 题干 text one act may carry; a longer one is cut, never refused. */
    const BRIDGE_ACT_TEXT_MAX = 4000

    /**
     * The addresses the bridge may carry: the P4 shape the Host renders
     * (`isNoteAddress`) and the Host bridge script enforces on both ends.
     */
    const BRIDGE_ADDRESS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/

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
     * Whether one action belongs to the pane rather than to the chat.
     * @param {*} action - the act's action.
     * @returns {boolean} true for the four pane actions.
     */
    function isBridgePaneAct(action) {
      return typeof action === 'string' && BRIDGE_ACT_PANE_ACTION_SET.has(action)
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
     * a page. `block` and `link` are optional: a malformed one is dropped and
     * the rest of the act is kept.
     *
     * The source is checked against `win` when the caller holds the frame. When
     * `win` is omitted the registered-frame registry answers instead, which is
     * how the single column hears its note stage; an explicit `null` matches
     * nothing, like `readOpenAddress`.
     * @param {{ source?: *, data?: * } | null} event - the DOM event.
     * @param {*} [win] - the frame's `contentWindow`; omit to accept any registered frame.
     * @returns {{ action: string, address: string, text: string, block: string, link: string } | null} the act, or null.
     */
    function readActMessage(event, win) {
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
      if (data.type !== BRIDGE_ACT_TYPE) return null
      const action = typeof data.action === 'string' ? data.action : ''
      const paneAct = isBridgePaneAct(action)
      if (!BRIDGE_ACT_ACTION_SET.has(action) && !paneAct) return null
      if (!isBridgeAddress(data.address)) return null
      const text = bridgeActText(data.text)
      if (text === '' && !paneAct) return null
      return {
        action,
        address: data.address,
        text,
        block: bridgeActBlock(data.block),
        link: bridgeActLink(data.link),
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
      const stem = typeof link === 'string' ? link : ''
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
     * Drop every registered frame and pending request. Tests call it between
     * sections so one fake window cannot hear another section's message; the
     * app never calls it (the frames unregister themselves).
     * @returns {void}
     */
    function resetAddressFrames() {
      addressFrames.clear()
      pendingFocus.clear()
    }

export {
  BRIDGE_OPEN_TYPE,
  BRIDGE_FOCUS_TYPE,
  BRIDGE_ACT_TYPE,
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_PANE_ACTIONS,
  BRIDGE_ACT_BLOCK_PATTERN,
  BRIDGE_ACT_LINK_PATTERN,
  BRIDGE_ACT_TEXT_MAX,
  BRIDGE_ADDRESS_PATTERN,
  BRIDGE_FRAME_KINDS,
  isBridgeAddress,
  isBridgeFrameKind,
  isBridgePaneAct,
  bridgeFocusMessage,
  bridgeFrameKey,
  bridgeFrameMatches,
  bridgeFrameOfSource,
  bridgeActText,
  bridgeActBlock,
  bridgeActLink,
  readOpenAddress,
  readActMessage,
  registerAddressFrame,
  postFocus,
  requestFrameFocus,
  takePendingFocus,
  counterpartHtmlTab,
  exerciseTabOf,
  resetAddressFrames,
}
