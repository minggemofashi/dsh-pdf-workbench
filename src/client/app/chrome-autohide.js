/**
 * Auto-hide for the plugin's own top chrome while a PDF stage is scrolled down.
 *
 * The reducer is a small pure state machine so the latch, settle window and
 * overlay rules can be checked without a browser. `useChromeAutoHide` is the
 * only DOM adapter: it observes existing nodes and toggles one attribute on
 * `.md-root` (plus temporary `inert` while hidden). It owns no reader state,
 * moves no React nodes and writes no persistence.
 *
 * @module dsh-pdf-workbench/client/app/chrome-autohide
 */

import { useEffect } from '../shared/react.js'
import { useChromeAutoHideChoice } from '../features/settings/prefs.js'
import { clearProgrammaticScroll, isProgrammaticScroll } from '../features/reader/scroll-intent.js'

    /** Thresholds from the handoff. */
    export const CHROME_AUTO_HIDE = Object.freeze({
      DISTANCE: 4,
      SETTLE_MS: 320,
      TOP_ZONE: 26,
      UP_DELTA: -0.5,
      LINGER_MS: 600,
    })

    /** The chrome that folds away; the floating annotation rail is deliberately absent. */
    export const CHROME_PART_SELECTOR = [
      '.md-reader-bar',
      '.md-reader-subbar',
      '.md-workspace-tabrow',
      '.md-split-bar',
      '.md-split-tabs',
      '.md-side-bar',
      '.md-blank-rail',
    ].join(', ')

    /** Pointer targets that keep the chrome visible while hovered or dragged. */
    export const CHROME_KEEP_SELECTOR = [
      CHROME_PART_SELECTOR,
      '.md-view-menu',
      '.md-pane-menu',
      '.md-kit-select-menu',
      '.md-side-popover',
      '.md-session-menu',
      '.md-blank-export-menu',
      '.md-chat-attachment-menu',
      // The desktop caption menubar is host-owned and read-only to this hook;
      // it is here only so crossing the native bar recalls/retains our chrome.
      '[data-windows-menu]',
      '[role="menu"]',
      '[role="listbox"]',
    ].join(', ')

    /** Open plugin menus / popovers inside the root force the chrome open. */
    export const CHROME_OVERLAY_SELECTOR = [
      '.md-view-menu',
      '.md-pane-menu',
      '.md-kit-select-menu',
      '.md-side-popover',
      '.md-session-menu',
      '.md-blank-export-menu',
      '.md-chat-attachment-menu',
      '[role="menu"]',
      '[role="listbox"]',
    ].join(', ')

    /**
     * Portals can mount on <body> outside `.md-root`. Only the plugin's own
     * classes are searched document-wide, so a persistent host listbox or native
     * app menu can never pin our chrome open.
     */
    export const CHROME_PORTAL_OVERLAY_SELECTOR = [
      '.md-pane-menu',
      '.md-kit-select-menu',
      '.md-side-popover',
      '.md-session-menu',
      '.md-blank-export-menu',
      '.md-chat-attachment-menu',
    ].join(', ')

    /** Direct scroll surfaces inside the root: PDF stages and the chat stream. */
    export const TRACKED_REGION_SELECTOR = '.md-reader-stage, .md-flux-stream'
    /** Main-column iframes whose own script reports inner document scrolling. */
    export const INNER_FRAME_SELECTOR = '.md-note-stage .md-note-view-frame, iframe.md-artifact-html'
    export const INNER_SCROLL_SOURCE = 'pdfdesk-inner-scroll'
    /** Parent → iframe adjustment while the auto-hiding rows change height. */
    export const INNER_SCROLL_ADJUST_TYPE = 'pdfdesk:inner-scroll-by'

    const COLLAPSED_ATTR = 'data-chrome-collapsed'

    /**
     * A fresh, visible state. `downTravel` accumulates small wheel deltas so a
     * trackpad's 1px events still cross the 4px intent threshold.
     * @returns {object} the initial state.
     */
    export function createChromeAutoHideState() {
      return {
        latched: false,
        settleUntil: 0,
        away: false,
        menuOpen: false,
          pointerInTopZone: false,
          pointerOnChrome: false,
          downTravel: 0,
          lingerUntil: 0,
          hidden: false,
        }
      }

    /**
     * Recompute visibility from the current inputs. Entering the hidden state
     * starts a settle window so the stage growing under the pointer is not read
     * back as a user scroll to the top.
     * @param {object} state - current state.
     * @param {number} now - monotonic milliseconds.
     * @returns {object} same or next state.
     */
      function settleVisibility(state, now) {
        const wantHidden = state.latched && state.away && !state.menuOpen
          && !state.pointerInTopZone && !state.pointerOnChrome
        if (!wantHidden) {
          if (!state.hidden && state.lingerUntil === 0) return state
          return { ...state, hidden: false, lingerUntil: 0 }
        }
        if (state.hidden) return state
        // A pointer that just left the recalled chrome gets a short grace
        // period, so crossing the native bar or brushing a control does not
        // retract it under the hand. Deliberate scrolling bypasses this.
        if (state.lingerUntil > now) return state
        return {
          ...state,
          hidden: true,
          lingerUntil: 0,
          settleUntil: Math.max(state.settleUntil, now + CHROME_AUTO_HIDE.SETTLE_MS),
        }
      }

    /**
     * Pure transition function.
     *
     * Actions:
     *   reset   { now }                          forget intent after a stage/layout change
     *   observe { now, away, menuOpen }          browser-derived conditions changed
     *   pointer { now, pointerInTopZone, pointerOnChrome }
     *   menu    { now, open }
     *   scroll  { now, delta, top, away }        delta = this event's scrollTop change
     *   wheel   { now, deltaY }                  negative deltaY means scroll up
     *   linger  { now }                          the post-hover grace timer elapsed
     *
     * @param {object} state - previous state from this module.
     * @param {object} action - one event.
     * @returns {object} next state (identity is preserved when nothing changed).
     */
    export function reduceChromeAutoHide(state, action) {
      if (action === null || action === undefined) return state
      switch (action.type) {
        case 'reset':
          return {
            ...state,
            latched: false,
            settleUntil: action.now,
            away: false,
            downTravel: 0,
            lingerUntil: 0,
            hidden: false,
          }
        case 'observe': {
          const away = action.away === true
          const menuOpen = action.menuOpen === true
          if (away === state.away && menuOpen === state.menuOpen) return state
          return settleVisibility({ ...state, away, menuOpen }, action.now)
        }
        case 'pointer': {
          const pointerInTopZone = action.pointerInTopZone === true
          const pointerOnChrome = action.pointerOnChrome === true
          if (pointerInTopZone === state.pointerInTopZone
            && pointerOnChrome === state.pointerOnChrome) return state
          const wasHolding = state.pointerInTopZone || state.pointerOnChrome
          const holding = pointerInTopZone || pointerOnChrome
          const next = { ...state, pointerInTopZone, pointerOnChrome, lingerUntil: 0 }
          if (!holding && wasHolding && next.latched && next.away && !next.menuOpen && !next.hidden) {
            return { ...next, lingerUntil: action.now + CHROME_AUTO_HIDE.LINGER_MS }
          }
          return settleVisibility(next, action.now)
        }
        case 'menu': {
          const menuOpen = action.open === true
          if (menuOpen === state.menuOpen) return state
          return settleVisibility({ ...state, menuOpen }, action.now)
        }
        case 'wheel': {
          const deltaY = Number(action.deltaY)
          if (!(deltaY < 0) || (!state.latched && !state.hidden)) return state
          // An explicit wheel-up recall at the logical top (or on the whiteboard):
          // the adapter only sends this intent once the scrolled region has
          // actually reached its top, so a slight upward wheel far down never
          // lands here.
          return settleVisibility({
            ...state,
            latched: false,
            downTravel: 0,
            lingerUntil: 0,
            settleUntil: action.now + CHROME_AUTO_HIDE.SETTLE_MS,
          }, action.now)
        }
        case 'linger':
          return settleVisibility(state, action.now)
        case 'scroll': {
          const now = action.now
          const delta = Number(action.delta)
          const top = Number(action.top)
          const away = action.away === true
          let next = away === state.away ? state : { ...state, away }
          if (!(delta > 0) && !(delta < 0)) return next
          if (delta > 0) {
            if (next.latched) {
              // A deliberate scroll-down is fresh hide intent: it need not wait
              // out a hover grace period.
              if (next.lingerUntil !== 0) next = { ...next, lingerUntil: 0 }
              return settleVisibility(next, now)
            }
            if (now < next.settleUntil) return next
            const travel = next.downTravel + delta
            if (travel <= CHROME_AUTO_HIDE.DISTANCE) return { ...next, downTravel: travel }
            next = { ...next, latched: true, downTravel: 0, lingerUntil: 0 }
            return settleVisibility(next, now)
          }
          // Scrolling up: growth of the stage during the settle window may clamp
          // scrollTop downward, so that window ignores it. After the window,
          // only reaching the logical top clears the latch: a slight upward
          // scroll far down keeps the chrome folded in the main column and in a
          // split pane alike.
          if (now < next.settleUntil) return settleVisibility(next, now)
          if (top <= CHROME_AUTO_HIDE.DISTANCE) {
            if (!next.latched) return next.downTravel === 0 ? next : { ...next, downTravel: 0 }
            next = {
              ...next,
              latched: false,
              downTravel: 0,
              lingerUntil: 0,
              settleUntil: now + CHROME_AUTO_HIDE.SETTLE_MS,
            }
            return settleVisibility(next, now)
          }
          return next.downTravel === 0 ? next : { ...next, downTravel: 0 }
        }
        default:
          return state
      }
    }

    /**
     * Whether every visible scroll region is either scrolled away from the top
     * or short enough to have no vertical range. `stages` are direct DOM
     * scrollers (PDF stages and the chat stream); `frames` are already-active
     * iframe documents that reported a real inner scroll state. The `every` is
     * the split rule: one pane still at its top keeps the whole chrome group
     * open. An iframe still at its top and never scrolled is not listed by the
     * adapter, so an inactive note pane cannot veto the PDF's fold.
     * @param {Array<{clientHeight:number, scrollHeight:number, scrollTop:number}>} stages - visible PDF stages.
     * @param {Array<{top:number, atTop?:boolean}>} [frames] - active tracked iframe states.
     * @returns {boolean} true when at least one stage exists and none is holding the top.
     */
    export function chromeStagesAway(stages, frames = []) {
      const direct = Array.isArray(stages) ? stages : []
      const inner = Array.isArray(frames) ? frames : []
      if (direct.length === 0 && inner.length === 0) return false
      return direct.every(stage =>
        stage.scrollHeight <= stage.clientHeight + CHROME_AUTO_HIDE.DISTANCE
        || stage.scrollTop > CHROME_AUTO_HIDE.DISTANCE)
        && inner.every(frame => frame.top > CHROME_AUTO_HIDE.DISTANCE && frame.atTop !== true)
    }

    /**
     * Observe the mounted workbench root. Only `.md-root`'s collapse attribute and
     * temporary `inert` on existing chrome nodes are written.
     * @param {{ current: HTMLElement|null }} rootRef - the workbench root ref.
     * @returns {void}
     */
    export function useChromeAutoHide(rootRef) {
      const preference = useChromeAutoHideChoice()
      const enabled = preference.enabled !== false
      useEffect(() => {
        if (!enabled) return undefined
        const root = rootRef === null || rootRef === undefined ? null : rootRef.current
        if (root === null || root === undefined || typeof window === 'undefined' || typeof document === 'undefined') {
          return undefined
        }
        const win = window
        const doc = root.ownerDocument ?? document
        const html = doc.documentElement
        if (html === null || html === undefined) return undefined
        const clock = () => (win.performance !== undefined && typeof win.performance.now === 'function'
          ? win.performance.now()
          : Date.now())

        let live = true
        let state = createChromeAutoHideState()
        const lastTop = new WeakMap()
        const forcedInert = new Set()
        const pointer = { inside: false, hostTop: false, x: 0, y: 0 }
        let scheduled = false
        let scheduleHandle = 0
        let observer = null
        let activeRegions = []
        const innerFrames = new Map()
        let lingerTimer = 0
        let lingerDue = 0
        let blankAway = false
        let appliedHidden = false
        let stabilizing = false
        let stabilizeUntil = 0
        let stabilizeRaf = 0
        let visibilityFrame = 0
        const stabilizeRegions = new Map()
        const stabilizeFrames = new Map()
        // The hidden state survives layout compensation and other scrolls that
        // were not a real upward gesture: folding the chrome subtracts its height
        // from every scroller, and programmatic jumps or scrollbar drags can move
        // a pane to the top without the reader asking for the chrome. Once
        // folded, only a real wheel/touch upward scroll reaching the logical top
        // clears the latch. This is the same rule for the main column and split.
        let recallHold = false
        // Only a recent wheel/touch scroll may fold the chrome. Scrollbar
        // thumb drags and programmatic scrolls still scroll the region, but
        // compensating them mid-drag would pull the thumb away from the
        // pointer; they keep the current chrome state and the thumb follows
        // the hand normally.
        let lastWheelAt = -1e9
        // The last real wheel's vertical direction. A scrollbar drag or another
        // programmatic write inside the 300ms window moves the opposite way from
        // the wheel that preceded it, so it must not be read as that wheel.
        let lastWheelDirection = 0

        const visibleRegions = () => {
          const regions = []
          const nodes = root.querySelectorAll(TRACKED_REGION_SELECTOR)
          for (const node of nodes) {
            if (node.clientHeight > 0) regions.push(node)
          }
          return regions
        }

        /**
         * The continuous column's top writing margin is a pad inside the same
         * scroller, not page-one's top. Measure from the content top so chrome
         * rules and the wheel boundary agree on where the top is.
         */
        const stageTopInset = region => {
          const column = region.querySelector('.md-reader-continuous')
          const first = column === null || column === undefined ? null : column.firstElementChild
          if (first === null || first === undefined || !first.classList.contains('md-reader-plane-pad')) return 0
          const height = first.getBoundingClientRect().height
          return Number.isFinite(height) && height > 0 ? height : 0
        }

        /** Whether a tracked scroller is at its logical content top (after the top writing pad). */
        const atLogicalTop = region => Math.max(0, region.scrollTop - stageTopInset(region)) <= CHROME_AUTO_HIDE.DISTANCE

        /**
         * The tracked scroll surface a wheel/touch event belongs to. Wheels over
         * the floating rail, a menu, the sidebar or another nested panel are not
         * reading gestures for the PDF/chat stage and never fold or recall it.
         */
        const trackedRegionOf = target => {
          if (target === null || target === undefined || typeof target.closest !== 'function') return null
          if (target.closest('.md-note-editor, .md-rail-panel') !== null) return null
          let region = target.closest(TRACKED_REGION_SELECTOR)
          // While a mark tool is armed the viewport-wide pointer layer is a
          // sibling of the scroller; forwardWheel scrolls that stage, so a wheel
          // over the layer belongs to the stage in the same host.
          if (region === null || region === undefined) {
            const host = target.closest('.md-reader-stage-host')
            region = host === null || host === undefined ? null : host.querySelector('.md-reader-stage')
          }
          if (region === null || region === undefined || !root.contains(region) || region.clientHeight <= 0) return null
          return region
        }

        const stagesAwayNow = regions => chromeStagesAway(regions.map(region => ({
          clientHeight: region.clientHeight,
          scrollHeight: region.scrollHeight,
          scrollTop: Math.max(0, region.scrollTop - stageTopInset(region)),
        })), frameSnapshots())

        const syncRecallHold = () => {
          if (!state.latched) recallHold = false
          else if (state.hidden) recallHold = true
        }

        /** Height the visible chrome rows are about to give back when they fold. */
        const chromeFoldHeight = () => {
          let total = 0
          for (const node of root.querySelectorAll(CHROME_PART_SELECTOR)) {
            const rect = node.getBoundingClientRect()
            if (rect.height > 0) total += rect.height
          }
          return total
        }

        /**
         * The height transition moves every stage under the chrome. Compensate
         * the tracked scroll ports frame by frame so their visible content does
         * NOT move upward with the fold; without this the page looked like it
         * jumped and a near-bottom scrollbar clamped back (the original bug).
         * Sandboxed iframes get the same delta via a tiny geometry message.
         */
        const stepStabilize = () => {
          stabilizeRaf = 0
          if (!live) return
          for (const [region, previousTop] of [...stabilizeRegions.entries()]) {
            if (!region.isConnected) {
              stabilizeRegions.delete(region)
              continue
            }
            const top = region.getBoundingClientRect().top
            const shift = top - previousTop
            if (Math.abs(shift) > 0.01) {
              region.scrollTop = Math.max(0, region.scrollTop + shift)
              stabilizeRegions.set(region, top)
            }
          }
          for (const [iframe, previousTop] of [...stabilizeFrames.entries()]) {
            if (!iframe.isConnected || iframe.clientWidth <= 0 || iframe.clientHeight <= 0) {
              stabilizeFrames.delete(iframe)
              continue
            }
            const top = iframe.getBoundingClientRect().top
            const shift = top - previousTop
            if (Math.abs(shift) > 0.01) {
              try {
                if (iframe.contentWindow !== null && typeof iframe.contentWindow.postMessage === 'function') {
                  iframe.contentWindow.postMessage({ type: INNER_SCROLL_ADJUST_TYPE, delta: shift }, '*')
                }
              } catch {
                // A frame navigating away is no longer ours to adjust.
              }
              stabilizeFrames.set(iframe, top)
            }
          }
          if (clock() < stabilizeUntil) {
            stabilizeRaf = requestFrame(stepStabilize)
          } else {
            stabilizing = false
            for (const region of stabilizeRegions.keys()) {
              if (region.isConnected) lastTop.set(region, region.scrollTop)
            }
            stabilizeRegions.clear()
            stabilizeFrames.clear()
            scheduleEvaluate()
          }
        }

        const beginStabilize = () => {
          for (const region of visibleRegions()) {
            if (!stabilizeRegions.has(region)) stabilizeRegions.set(region, region.getBoundingClientRect().top)
          }
          for (const iframe of root.querySelectorAll(INNER_FRAME_SELECTOR)) {
            if (iframe.clientWidth > 0 && iframe.clientHeight > 0 && !stabilizeFrames.has(iframe)) {
              stabilizeFrames.set(iframe, iframe.getBoundingClientRect().top)
            }
          }
          stabilizing = true
          stabilizeUntil = clock() + 380
          if (stabilizeRaf === 0) stabilizeRaf = requestFrame(stepStabilize)
        }

        /** Reset intent when a tracked iframe leaves the visible main column. */
        const pruneInnerFrames = now => {
          let removed = false
          for (const iframe of [...innerFrames.keys()]) {
            if (!iframe.isConnected || !root.contains(iframe) || iframe.clientWidth <= 0 || iframe.clientHeight <= 0) {
              innerFrames.delete(iframe)
              removed = true
            }
          }
          if (removed) {
            recallHold = false
            state = reduceChromeAutoHide(state, { type: 'reset', now })
          }
          return removed
        }

        /** Only frames that actually left the top contribute to away. */
        const frameSnapshots = () => {
          const frames = []
          for (const entry of innerFrames.values()) {
            if (entry.active) frames.push({ top: entry.top, atTop: entry.atTop })
          }
          // A standalone whiteboard has no DOM scrollTop. Its downward wheel
          // pans a custom view, represented as one away virtual region until
          // wheel-up or a layout change recalls the rail.
          if (blankAway) frames.push({ top: CHROME_AUTO_HIDE.DISTANCE + 1, atTop: false })
          return frames
        }

        /** Hidden templates, display:none menus and detached portals do not count. */
        const overlayVisible = node => {
          if (node === null || node === undefined) return false
          if (node.hidden === true || node.getAttribute('aria-hidden') === 'true') return false
          if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return false
          return true
        }

        /**
         * Generic menu/listbox roles count only inside the plugin root. Portals on
         * <body> count only for the plugin's own menu classes.
         */
        const hasOpenOverlay = () => {
          if (typeof doc.querySelectorAll !== 'function') return false
          for (const node of doc.querySelectorAll(CHROME_OVERLAY_SELECTOR)) {
            if (root.contains(node) && overlayVisible(node)) return true
          }
          for (const node of doc.querySelectorAll(CHROME_PORTAL_OVERLAY_SELECTOR)) {
            if (overlayVisible(node)) return true
          }
          return false
        }

        const refreshPointer = () => {
          let pointerInTopZone = false
          let pointerOnChrome = false
          if (pointer.inside && pointer.hostTop) pointerInTopZone = true
          if (pointer.inside) {
            const rect = root.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0) {
              const viewportWidth = Number(win.innerWidth) || 0
              // The host's native Windows caption sits above the plugin root.
              // Pointer events over its DOM menubar arrive normally; the drag
              // background may emit none, which the upward-leave fallback below
              // covers. Either way that whole top band recalls our chrome.
              const overNativeCaption = rect.top > 0 && pointer.x >= 0 && pointer.x <= viewportWidth
                && pointer.y >= 0 && pointer.y < rect.top
              const overRootTop = pointer.x >= rect.left && pointer.x <= rect.right
                && pointer.y >= Math.min(0, rect.top) && pointer.y < rect.top + CHROME_AUTO_HIDE.TOP_ZONE
              if (overNativeCaption || overRootTop) pointerInTopZone = true
            }
            if (typeof doc.elementFromPoint === 'function') {
              let target = null
              try {
                target = doc.elementFromPoint(pointer.x, pointer.y)
              } catch {
                target = null
              }
              if (target !== null && target !== undefined && typeof target.closest === 'function') {
                pointerOnChrome = target.closest(CHROME_KEEP_SELECTOR) !== null
              }
            }
          }
          return { pointerInTopZone, pointerOnChrome }
        }

        /**
         * One trailing timer only: a hover-revealed chrome row waits out the
         * short linger window before retracting. Re-entering cancels it, and
         * deliberate scrolling or wheel-up clears linger inside the reducer.
         */
        const syncLingerTimer = now => {
          const deadline = !state.hidden && state.lingerUntil > now ? state.lingerUntil : 0
          if (deadline > 0) {
            if (lingerTimer !== 0 && lingerDue === deadline) return
            if (lingerTimer !== 0) win.clearTimeout(lingerTimer)
            lingerDue = deadline
            lingerTimer = win.setTimeout(() => {
              lingerTimer = 0
              lingerDue = 0
              if (!live) return
              const at = clock()
              state = reduceChromeAutoHide(state, { type: 'linger', now: at })
              applyVisibility(at)
            }, Math.max(0, Math.ceil(deadline - now)))
            return
          }
          if (lingerTimer !== 0) {
            win.clearTimeout(lingerTimer)
            lingerTimer = 0
            lingerDue = 0
          }
        }

        // Toggle the height attribute inside the next animation frame so the
        // transition starts at t=0 inside a frame that already has the
        // per-frame scroll compensation queued. Toggling it from a pointer
        // event can paint the first transition step before that compensation
        // runs, which is the one-frame flash the user sees on hover-reveal.
        const commitVisibility = () => {
          visibilityFrame = 0
          if (!live || state.hidden === appliedHidden) return
          appliedHidden = state.hidden
          beginStabilize()
          if (state.hidden) root.setAttribute(COLLAPSED_ATTR, 'true')
          else if (root.hasAttribute(COLLAPSED_ATTR)) root.removeAttribute(COLLAPSED_ATTR)
        }

        /**
         * While hidden, keyboard focus must not land in zero-height controls.
         * React's own `inert` values win: only nodes that were not already inert
         * are marked, and exactly those are restored on expand/unmount.
         */
        const applyVisibility = (now = clock()) => {
          syncRecallHold()
          syncLingerTimer(now)
          if (state.hidden !== appliedHidden && visibilityFrame === 0) {
            visibilityFrame = requestFrame(commitVisibility)
          }
          if (state.hidden) {
            for (const node of root.querySelectorAll(CHROME_PART_SELECTOR)) {
              if (node.hasAttribute('inert')) continue
              node.setAttribute('inert', '')
              forcedInert.add(node)
            }
            return
          }
          if (forcedInert.size === 0) return
          for (const node of forcedInert) {
            if (node.hasAttribute('inert')) node.removeAttribute('inert')
          }
          forcedInert.clear()
        }

        const syncRegions = (now, regions) => {
          const same = regions.length === activeRegions.length && regions.every((region, index) => region === activeRegions[index])
          if (same) return false
          blankAway = false
          recallHold = false
          activeRegions = regions
          for (const region of regions) lastTop.set(region, region.scrollTop)
          state = reduceChromeAutoHide(state, { type: 'reset', now })
          return true
        }

        const evaluate = now => {
          if (!live) return
          if (stabilizing) return
          pruneInnerFrames(now)
          const regions = visibleRegions()
          syncRegions(now, regions)
          syncRecallHold()
          const flags = refreshPointer()
          const away = recallHold ? true : stagesAwayNow(regions)
          let next = reduceChromeAutoHide(state, {
            type: 'observe',
            now,
            away,
            menuOpen: hasOpenOverlay(),
          })
          if (next.pointerInTopZone !== flags.pointerInTopZone || next.pointerOnChrome !== flags.pointerOnChrome) {
            next = reduceChromeAutoHide(next, { type: 'pointer', now, ...flags })
          }
          state = next
          syncRecallHold()
          applyVisibility(now)
        }

        const requestFrame = callback => (typeof win.requestAnimationFrame === 'function'
          ? win.requestAnimationFrame(callback)
          : win.setTimeout(callback, 16))
        const cancelFrame = id => {
          if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id)
          else win.clearTimeout(id)
        }

        const scheduleEvaluate = () => {
          if (!live || scheduled) return
          scheduled = true
          scheduleHandle = requestFrame(() => {
            scheduled = false
            scheduleHandle = 0
            if (live) evaluate(clock())
          })
        }

        const onScroll = event => {
          if (!live) return
          const region = event.target
          if (region === null || region === undefined || typeof region.matches !== 'function'
            || !region.matches(TRACKED_REGION_SELECTOR)) return
          const now = clock()
          pruneInnerFrames(now)
          const regions = visibleRegions()
          syncRegions(now, regions)
          if (!regions.includes(region)) {
            applyVisibility(now)
            return
          }
          if (stabilizing) {
            lastTop.set(region, region.scrollTop)
            return
          }
          const rawTop = region.scrollTop
          const top = Math.max(0, rawTop - stageTopInset(region))
          const previous = lastTop.has(region) ? lastTop.get(region) : rawTop
          lastTop.set(region, rawTop)
          const delta = rawTop - previous
          // Reader-initiated writes (page jumps, mode resets, fit/zoom anchors,
          // the top writing pad) are not user intent. The baseline above still
          // moves so the next real wheel delta is measured from the new place.
          if (isProgrammaticScroll(region)) return
          if (now - lastWheelAt > 300) return
          if (delta !== 0 && lastWheelDirection !== 0 && Math.sign(delta) !== lastWheelDirection) return
          // Folded: only a real upward scroll that reaches the logical top
          // clears the latch. Slight upward scrolling, scrollbar drags,
          // programmatic jumps and layout compensation leave it folded; the top
          // hot zone, native title bar and menus recall through their own paths.
          if (state.latched && delta < 0) {
            if (top <= CHROME_AUTO_HIDE.DISTANCE) {
              recallHold = false
              state = reduceChromeAutoHide(state, { type: 'wheel', now, deltaY: -1 })
            }
            applyVisibility(now)
            return
          }
          if (delta > 0 && !state.latched && top <= chromeFoldHeight() + CHROME_AUTO_HIDE.DISTANCE) {
            state = { ...state, downTravel: 0 }
            applyVisibility(now)
            return
          }
          if (delta !== 0) {
            syncRecallHold()
            const away = recallHold ? true : stagesAwayNow(regions)
            state = reduceChromeAutoHide(state, {
              type: 'scroll',
              now,
              delta,
              top,
              away,
            })
            syncRecallHold()
          }
          applyVisibility(now)
        }

        const onWheel = event => {
          if (!live) return
          // Trackpad pinch (Ctrl/Meta+wheel) and horizontal pan (Shift+wheel) are
          // zoom/pan gestures, not vertical reading intent: they never recall or
          // fold the chrome and must not arm the 300ms user-scroll window that
          // the zoom settle's own scroll write would otherwise land inside.
          if (event.ctrlKey === true || event.metaKey === true || event.shiftKey === true) return
          const deltaY = Number(event.deltaY)
          if (!Number.isFinite(deltaY) || deltaY === 0) return
          const target = event.target
          const region = trackedRegionOf(target)
          const blank = target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-blank-viewport') !== null
          // Wheels over the floating rail, menus, the sidebar, the note editor or
          // any other panel are not the PDF/chat stage scrolling.
          if (region === null && !blank) return
          const now = clock()
          lastWheelAt = now
          lastWheelDirection = deltaY < 0 ? -1 : 1
          if (region !== null) clearProgrammaticScroll(region)
          const before = state
          if (deltaY < 0) {
            // Wheel-up recalls only once the scrolled region is already at its
            // logical top. A slight upward wheel far down is ordinary scrolling:
            // onScroll/onInnerScroll recalls when the real top is reached. The
            // whiteboard has no DOM scrollTop, so its wheel-up recalls directly.
            // The same rule applies to the main column and both split panes.
            const atTop = blank || (region !== null && atLogicalTop(region))
            if (atTop) {
              blankAway = false
              recallHold = false
              state = reduceChromeAutoHide(state, { type: 'wheel', now, deltaY })
            }
          } else if (blank) {
            // A full-column blank sheet pans its own view instead of scrolling
            // a DOM stage. A downward wheel over that canvas is the same
            // reading intent: latch the fold and let the wheel-up branch above
            // recall it.
            blankAway = true
            state = reduceChromeAutoHide(state, {
              type: 'scroll',
              now,
              delta: deltaY,
              top: CHROME_AUTO_HIDE.DISTANCE + 1,
              away: true,
            })
          }
          syncRecallHold()
          if (state !== before) applyVisibility(now)
        }

        /**
         * The sandboxed note/exercise frame cannot be read from here. Its own
         * script posts this small geometry-only message; event.source must be
         * one of the visible main-column iframes currently under the root.
         */
        const onInnerScroll = event => {
          if (!live) return
          const data = event.data
          if (data === null || typeof data !== 'object' || data.source !== INNER_SCROLL_SOURCE) return
          const source = event.source
          if (source === null || source === undefined) return
          let iframe = null
          for (const candidate of root.querySelectorAll(INNER_FRAME_SELECTOR)) {
            if (candidate.contentWindow === source && candidate.clientWidth > 0 && candidate.clientHeight > 0) {
              iframe = candidate
              break
            }
          }
          if (iframe === null) return
          const rawTop = Number(data.top)
          if (!Number.isFinite(rawTop) || rawTop < 0) return
          const now = clock()
          pruneInnerFrames(now)
          const top = Math.min(rawTop, 1e9)
          const rawDelta = Number(data.delta)
          const delta = Number.isFinite(rawDelta) ? Math.max(-1e9, Math.min(1e9, rawDelta)) : 0
          const previous = innerFrames.get(iframe)
          const active = (previous !== undefined && previous.active === true) || top > CHROME_AUTO_HIDE.DISTANCE
          innerFrames.set(iframe, {
            top,
            atTop: data.atTop === true || top <= CHROME_AUTO_HIDE.DISTANCE,
            active,
          })
          if (stabilizing) return
          if (data.wheel !== true) return
          const regions = visibleRegions()
          syncRegions(now, regions)
          syncRecallHold()
          if (delta > 0 && !state.latched && top <= chromeFoldHeight() + CHROME_AUTO_HIDE.DISTANCE) {
            state = { ...state, downTravel: 0 }
            applyVisibility(now)
            return
          }
          if (delta !== 0) {
            // Wheel/scrollbar scrolling inside the frame proves the pointer is
            // over that document, not on our chrome. Chromium sends no parent
            // pointermove/out when the pointer crosses a sandboxed iframe, so
            // clear the stale parent coordinates rather than let them veto
            // the fold or re-trigger the top hot zone on the next mutation.
            pointer.inside = false
            pointer.hostTop = false
            if (state.pointerInTopZone || state.pointerOnChrome) {
              state = reduceChromeAutoHide(state, {
                type: 'pointer',
                now,
                pointerInTopZone: false,
                pointerOnChrome: false,
              })
            }
            if (state.latched) {
              if (delta < 0 && top <= CHROME_AUTO_HIDE.DISTANCE) {
                recallHold = false
                state = reduceChromeAutoHide(state, { type: 'wheel', now, deltaY: -1 })
                applyVisibility(now)
                return
              }
              evaluate(now)
              return
            }
            const away = recallHold ? true : stagesAwayNow(regions)
            state = reduceChromeAutoHide(state, {
              type: 'scroll',
              now,
              delta,
              top,
              away,
            })
            syncRecallHold()
            applyVisibility(now)
            return
          }
          // Baseline or restored scroll position: remember it as state, never
          // as fresh downward intent. The next real delta decides the fold.
          evaluate(now)
        }

        const onPointerMove = event => {
          if (!live) return
          pointer.inside = true
          pointer.hostTop = false
          pointer.x = event.clientX
          pointer.y = event.clientY
          scheduleEvaluate()
        }

        /**
         * Moving from the plugin chrome into a sandboxed iframe delivers no
         * further pointermove to this window. The outgoing event has no
         * relatedTarget; clear one tick later unless the document leave handler
         * already claimed the exit as the native caption drag band.
         */
        const onPointerOut = event => {
          if (event.relatedTarget !== null && event.relatedTarget !== undefined) return
          win.setTimeout(() => {
            if (!live || !pointer.inside || pointer.hostTop) return
            clearPointer()
          }, 0)
        }

        const clearPointer = () => {
          if (!live) return
          pointer.inside = false
          pointer.hostTop = false
          const now = clock()
          const before = state
          state = reduceChromeAutoHide(state, {
            type: 'pointer',
            now,
            pointerInTopZone: false,
            pointerOnChrome: false,
          })
          if (state !== before) applyVisibility(now)
          else syncLingerTimer(now)
        }

        /**
         * Leaving the renderer upward may enter the desktop caption's drag
         * background, where Chromium emits no pointermove to web content. Keep
         * the top-region hold instead of treating that as leaving the window.
         * Exits through any other edge still clear the pointer immediately.
         */
        const onPointerLeaveDocument = event => {
          if (!live) return
          const now = clock()
          const rect = root.getBoundingClientRect()
          const viewportWidth = Number(win.innerWidth) || 0
          const leftUpward = pointer.inside && !pointer.hostTop && rect.top > 0
            && pointer.x >= 0 && pointer.x <= viewportWidth
            && pointer.y >= 0 && pointer.y <= rect.top + CHROME_AUTO_HIDE.TOP_ZONE
          if (leftUpward) {
            pointer.hostTop = true
            evaluate(now)
            return
          }
          clearPointer()
        }

        const onMutations = () => {
          if (live) evaluate(clock())
        }

        const onResize = () => scheduleEvaluate()

        root.addEventListener('scroll', onScroll, { capture: true, passive: true })
        root.addEventListener('wheel', onWheel, { capture: true, passive: true })
        win.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
        win.addEventListener('pointerout', onPointerOut, { capture: true, passive: true })
        win.addEventListener('pointercancel', clearPointer, { capture: true, passive: true })
        win.addEventListener('message', onInnerScroll)
        win.addEventListener('blur', clearPointer)
        win.addEventListener('resize', onResize, { passive: true })
        html.addEventListener('mouseleave', onPointerLeaveDocument)

        const Observer = win.MutationObserver
        if (typeof Observer === 'function') {
          observer = new Observer(onMutations)
          // childList catches stage/tab/menu mounts; inert is only observed so a
          // re-render cannot quietly make a hidden bar focusable again.
          observer.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['inert'],
          })
          // Model, address and add menus portal directly onto <body>.
          if (doc.body !== null && doc.body !== undefined) observer.observe(doc.body, { childList: true })
        }

        evaluate(clock())

        return () => {
          live = false
          if (scheduled) cancelFrame(scheduleHandle)
          if (stabilizeRaf !== 0) cancelFrame(stabilizeRaf)
          stabilizeRaf = 0
          if (visibilityFrame !== 0) cancelFrame(visibilityFrame)
          visibilityFrame = 0
          stabilizing = false
          stabilizeRegions.clear()
          stabilizeFrames.clear()
          if (lingerTimer !== 0) win.clearTimeout(lingerTimer)
          lingerTimer = 0
          lingerDue = 0
          innerFrames.clear()
          if (observer !== null) observer.disconnect()
          root.removeEventListener('scroll', onScroll, true)
          root.removeEventListener('wheel', onWheel, true)
          win.removeEventListener('pointermove', onPointerMove, true)
          win.removeEventListener('pointerout', onPointerOut, true)
          win.removeEventListener('pointercancel', clearPointer, true)
          win.removeEventListener('message', onInnerScroll)
          win.removeEventListener('blur', clearPointer)
          win.removeEventListener('resize', onResize)
          html.removeEventListener('mouseleave', onPointerLeaveDocument)
          for (const node of forcedInert) {
            if (node.hasAttribute('inert')) node.removeAttribute('inert')
          }
          forcedInert.clear()
          if (root.hasAttribute(COLLAPSED_ATTR)) root.removeAttribute(COLLAPSED_ATTR)
        }
      }, [rootRef, enabled])
    }
