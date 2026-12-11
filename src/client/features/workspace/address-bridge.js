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
  BRIDGE_ADDRESS_PATTERN,
  BRIDGE_FRAME_KINDS,
  isBridgeAddress,
  isBridgeFrameKind,
  bridgeFocusMessage,
  bridgeFrameKey,
  bridgeFrameMatches,
  readOpenAddress,
  registerAddressFrame,
  postFocus,
  requestFrameFocus,
  takePendingFocus,
  counterpartHtmlTab,
  resetAddressFrames,
}
