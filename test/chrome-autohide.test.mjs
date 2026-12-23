/**
 * Auto-hiding top chrome: pure reducer + stylesheet / wiring guards.
 *
 *   node test/chrome-autohide.test.mjs
 *
 * The DOM adapter is exercised in a real browser separately; these checks pin
 * the intent rules that are easy to regress: split `every`, the settle window
 * against layout-clamp scroll events, wheel-up recall at the logical top,
 * programmatic/scrollbar exclusion, menu hover and the fact that only the
 * plugin's own chrome is touched.
 */
import { readFileSync } from 'node:fs'

import {
  CHROME_AUTO_HIDE,
  CHROME_KEEP_SELECTOR,
  CHROME_OVERLAY_SELECTOR,
  CHROME_PART_SELECTOR,
  CHROME_PORTAL_OVERLAY_SELECTOR,
  INNER_FRAME_SELECTOR,
  INNER_SCROLL_SOURCE,
  TRACKED_REGION_SELECTOR,
  chromeStagesAway,
  createChromeAutoHideState,
  reduceChromeAutoHide,
  useChromeAutoHide,
} from '../src/client/app/chrome-autohide.js'
import {
  PROGRAMMATIC_SCROLL_MS,
  clearProgrammaticScroll,
  isProgrammaticScroll,
  markProgrammaticScroll,
} from '../src/client/features/reader/scroll-intent.js'
import {
  isPortableSetting,
  readChromeAutoHideEnabled,
  subscribeChromeAutoHideEnabled,
  writeChromeAutoHideEnabled,
} from '../src/client/features/settings/prefs.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const root = new URL('../', import.meta.url)
const read = name => readFileSync(new URL(`src/client/${name}`, root), 'utf8')
const theme = read('app/theme.js')
const workbench = read('app/workbench.js')
const script = read('app/chrome-autohide.js')
const preferences = read('features/settings/prefs.js')
const settingsDialog = read('features/settings/dialog.js')
const storageKeys = read('shared/storage-keys.js')
const localeSource = read('shared/locale.js')
const htmlRender = readFileSync(new URL('src/host/html-render.js', root), 'utf8')
const artifactsRoute = readFileSync(new URL('src/host/routes/artifacts.js', root), 'utf8')

/* ------------------------------------------------------------ thresholds -- */

ok('the handoff thresholds are the single source of truth',
  CHROME_AUTO_HIDE.DISTANCE === 4
  && CHROME_AUTO_HIDE.SETTLE_MS === 320
  && CHROME_AUTO_HIDE.TOP_ZONE === 26
  && CHROME_AUTO_HIDE.UP_DELTA === -0.5
  && CHROME_AUTO_HIDE.LINGER_MS === 600
  && Object.isFrozen(CHROME_AUTO_HIDE),
  CHROME_AUTO_HIDE)
ok('the hook is a function exported for WorkbenchPage', typeof useChromeAutoHide === 'function')

/* ------------------------------------------------------- pure thing-test -- */

let state = createChromeAutoHideState()
ok('a fresh state is visible and holds no downward intent',
  JSON.stringify(state) === JSON.stringify({
    latched: false, settleUntil: 0, away: false, menuOpen: false,
    pointerInTopZone: false, pointerOnChrome: false, downTravel: 0, lingerUntil: 0, hidden: false,
  }), state)

state = reduceChromeAutoHide(state, { type: 'observe', now: 0, away: true, menuOpen: false })
ok('being away alone never hides before a downward scroll latches',
  state.latched === false && state.hidden === false && state.away === true, state)

state = reduceChromeAutoHide(state, { type: 'scroll', now: 10, delta: 2, top: 2, away: true })
state = reduceChromeAutoHide(state, { type: 'scroll', now: 20, delta: 2, top: 4, away: true })
ok('small trackpad deltas accumulate, but 4px total is still below the threshold',
  state.latched === false && state.hidden === false && state.downTravel === 4, state)

state = reduceChromeAutoHide(state, { type: 'scroll', now: 30, delta: 2, top: 6, away: true })
ok('crossing 4px latches and hides in the same transition',
  state.latched === true && state.hidden === true && state.downTravel === 0, state)
ok('first hide starts the 320ms settle window',
  state.settleUntil === 30 + 320, state.settleUntil)

const clamped = reduceChromeAutoHide(state, { type: 'scroll', now: 100, delta: -30, top: 0, away: true })
ok('a layout-clamp upward scroll is ignored inside the settle window',
  clamped.latched === true && clamped.hidden === true && clamped.settleUntil === state.settleUntil, clamped)

const notYet = reduceChromeAutoHide(state, { type: 'scroll', now: 349.9, delta: -6, top: 0, away: true })
ok('the settle window ends at 320ms, not a frame earlier',
  notYet.latched === true && notYet.hidden === true, notYet)

const realUp = reduceChromeAutoHide(state, { type: 'scroll', now: 350, delta: -6, top: 0, away: true })
ok('a real upward scroll that reaches the logical top clears the latch and expands',
  realUp.latched === false && realUp.hidden === false && realUp.settleUntil === 350 + 320, realUp)

const slightUp = reduceChromeAutoHide(state, { type: 'scroll', now: 400, delta: -30, top: 500, away: true })
ok('a real upward scroll away from the top keeps the chrome folded (main aligns with split)',
  slightUp.latched === true && slightUp.hidden === true && slightUp.downTravel === 0, slightUp)

const tinyUp = reduceChromeAutoHide(state, { type: 'scroll', now: 400, delta: -0.4, top: 20, away: true })
ok('an upward wiggle below 0.5px away from the top does not cancel the latch',
  tinyUp.latched === true && tinyUp.hidden === true && tinyUp.downTravel === 0, tinyUp)

const topUp = reduceChromeAutoHide(state, { type: 'scroll', now: 400, delta: -0.4, top: 4, away: true })
ok('reaching scrollTop <= 4 after settle also clears the latch',
  topUp.latched === false && topUp.hidden === false, topUp)

const topUpAfterLatch = reduceChromeAutoHide(
  reduceChromeAutoHide(state, { type: 'scroll', now: 400, delta: -30, top: 500, away: true }),
  { type: 'scroll', now: 800, delta: -8, top: 2, away: true })
ok('main keeps the latch through a slight up-scroll and clears it only after reaching the top',
  topUpAfterLatch.latched === false && topUpAfterLatch.hidden === false, topUpAfterLatch)

const graceDown = reduceChromeAutoHide(realUp, { type: 'scroll', now: 500, delta: 40, top: 40, away: true })
ok('the grace window ignores scroll churn caused by re-expanding the stage',
  graceDown.latched === false && graceDown.hidden === false && graceDown.downTravel === 0, graceDown)
const afterGrace = reduceChromeAutoHide(graceDown, { type: 'scroll', now: 700, delta: 40, top: 80, away: true })
ok('a later deliberate scroll-down hides again',
  afterGrace.latched === true && afterGrace.hidden === true
  && afterGrace.settleUntil === 700 + 320, afterGrace)

const splitLatched = reduceChromeAutoHide(
  reduceChromeAutoHide(createChromeAutoHideState(), { type: 'observe', now: 0, away: false, menuOpen: false }),
  { type: 'scroll', now: 10, delta: 30, top: 30, away: false },
)
ok('in a split, scrolling one pane latches but stays visible while another pane holds the top',
  splitLatched.latched === true && splitLatched.hidden === false && splitLatched.away === false, splitLatched)
const bothDown = reduceChromeAutoHide(splitLatched, { type: 'observe', now: 20, away: true, menuOpen: false })
ok('the chrome hides when the last pane leaves the top',
  bothDown.hidden === true && bothDown.latched === true && bothDown.settleUntil === 20 + 320, bothDown)
const oneBackTop = reduceChromeAutoHide(bothDown, { type: 'observe', now: 50, away: false, menuOpen: false })
ok('any pane returning to the top re-expands the whole group and keeps the latch for the split',
  oneBackTop.hidden === false && oneBackTop.latched === true, oneBackTop)
const bothDownAgain = reduceChromeAutoHide(oneBackTop, { type: 'observe', now: 60, away: true, menuOpen: false })
ok('re-entering away hides again with a fresh settle window',
  bothDownAgain.hidden === true && bothDownAgain.settleUntil === 60 + 320, bothDownAgain)

/* ------------------------------------------------------------- wheel-up -- */

state = reduceChromeAutoHide(
  reduceChromeAutoHide(createChromeAutoHideState(), { type: 'observe', now: 0, away: true, menuOpen: false }),
  { type: 'scroll', now: 10, delta: 20, top: 20, away: true },
)
const wheelUp = reduceChromeAutoHide(state, { type: 'wheel', now: 50, deltaY: -1 })
ok('an explicit wheel-up intent at the logical top expands immediately and clears the latch',
  wheelUp.latched === false && wheelUp.hidden === false && wheelUp.settleUntil === 50 + 320, wheelUp)
const wheelDown = reduceChromeAutoHide(state, { type: 'wheel', now: 50, deltaY: 2 })
ok('wheel-down is not a second hide trigger', wheelDown === state, wheelDown)
const wheelIdle = reduceChromeAutoHide(createChromeAutoHideState(), { type: 'wheel', now: 50, deltaY: -2 })
ok('wheel-up without a latch is a no-op', wheelIdle.latched === false && wheelIdle.hidden === false, wheelIdle)

/* ------------------------------------------------- programmatic scrolls -- */

{
  const region = {}
  markProgrammaticScroll(region)
  ok('a reader scroll write marks its region as programmatic', isProgrammaticScroll(region))
  clearProgrammaticScroll(region)
  ok('a real wheel clears the programmatic notice for its region', !isProgrammaticScroll(region))
  markProgrammaticScroll(region, 12)
  await new Promise(resolve => setTimeout(resolve, 30))
  ok('a programmatic notice expires so a later real scroll still counts', !isProgrammaticScroll(region))
  ok('the default programmatic notice is short enough to cover one scroll event',
    PROGRAMMATIC_SCROLL_MS > 0 && PROGRAMMATIC_SCROLL_MS <= 300, PROGRAMMATIC_SCROLL_MS)
}

/* ---------------------------------------------------- hover / top / menu -- */

let hovering = reduceChromeAutoHide(state, { type: 'pointer', now: 80, pointerInTopZone: true, pointerOnChrome: false })
ok('the top 26px hot zone temporarily expands the chrome without clearing the latch',
  hovering.hidden === false && hovering.latched === true, hovering)
let leftZone = reduceChromeAutoHide(hovering, { type: 'pointer', now: 200, pointerInTopZone: false, pointerOnChrome: false })
ok('leaving the hot zone starts a 600ms linger instead of retracting under the pointer',
  leftZone.hidden === false && leftZone.latched === true && leftZone.lingerUntil === 800, leftZone)
const stillLingering = reduceChromeAutoHide(leftZone, { type: 'linger', now: 799.9 })
ok('the linger keeps the chrome visible right up to its deadline', stillLingering.hidden === false, stillLingering)
const lingerDone = reduceChromeAutoHide(leftZone, { type: 'linger', now: 800 })
ok('after the 600ms grace the chrome re-hides with a fresh settle window',
  lingerDone.hidden === true && lingerDone.lingerUntil === 0 && lingerDone.settleUntil === 1120, lingerDone)
const backDuringLinger = reduceChromeAutoHide(leftZone, { type: 'pointer', now: 420, pointerInTopZone: true, pointerOnChrome: false })
ok('re-entering the hot zone during linger cancels the pending retract',
  backDuringLinger.hidden === false && backDuringLinger.lingerUntil === 0, backDuringLinger)
const downDuringLinger = reduceChromeAutoHide(leftZone, { type: 'scroll', now: 500, delta: 20, top: 80, away: true })
ok('deliberate downward scrolling during linger hides at once instead of waiting it out',
  downDuringLinger.hidden === true && downDuringLinger.lingerUntil === 0 && downDuringLinger.settleUntil === 820, downDuringLinger)
const upDuringLinger = reduceChromeAutoHide(leftZone, { type: 'wheel', now: 500, deltaY: -1 })
ok('wheel-up during linger clears both the latch and the grace timer',
  upDuringLinger.hidden === false && upDuringLinger.latched === false && upDuringLinger.lingerUntil === 0, upDuringLinger)

let onChrome = reduceChromeAutoHide(state, { type: 'pointer', now: 90, pointerInTopZone: false, pointerOnChrome: true })
ok('hovering a visible chrome row keeps it open',
  onChrome.hidden === false && onChrome.latched === true, onChrome)
let offChrome = reduceChromeAutoHide(onChrome, { type: 'pointer', now: 210, pointerInTopZone: false, pointerOnChrome: false })
ok('moving off the chrome also gets the linger grace because the latch remains',
  offChrome.hidden === false && offChrome.latched === true && offChrome.lingerUntil === 810, offChrome)
const offChromeDone = reduceChromeAutoHide(offChrome, { type: 'linger', now: 810 })
ok('the latch still retracts the chrome once the grace expires', offChromeDone.hidden === true, offChromeDone)

let menuOpened = reduceChromeAutoHide(state, { type: 'menu', now: 70, open: true })
ok('an open menu or popover forces the chrome open', menuOpened.hidden === false && menuOpened.latched === true, menuOpened)
let menuClosed = reduceChromeAutoHide(menuOpened, { type: 'menu', now: 110, open: false })
ok('closing the menu re-evaluates and hides again if the reader is still away',
  menuClosed.hidden === true && menuClosed.settleUntil === 110 + 320, menuClosed)
let menuAtTop = reduceChromeAutoHide(oneBackTop, { type: 'menu', now: 70, open: true })
menuAtTop = reduceChromeAutoHide(menuAtTop, { type: 'menu', now: 110, open: false })
ok('closing a menu after returning to the top never falls back to hidden',
  menuAtTop.hidden === false && menuAtTop.latched === true, menuAtTop)

/* --------------------------------------------------------------- reset -- */

const reset = reduceChromeAutoHide(state, { type: 'reset', now: 400 })
ok('reset clears latch, travel and hidden but keeps pointer flags for the next observation',
  reset.latched === false && reset.hidden === false && reset.downTravel === 0
  && reset.settleUntil === 400 && reset.away === false, reset)
const resetObserved = reduceChromeAutoHide(reset, { type: 'observe', now: 401, away: true, menuOpen: false })
ok('after a stage change a short new stage at the top stays visible',
  resetObserved.hidden === false && resetObserved.latched === false, resetObserved)

/* -------------------------------------------------------- stage-away rule -- */

const longAt = top => ({ clientHeight: 600, scrollHeight: 1400, scrollTop: top })
const short = { clientHeight: 600, scrollHeight: 603, scrollTop: 0 }
ok('no visible stage never auto-hides',
  chromeStagesAway([]) === false && chromeStagesAway(null) === false)
ok('a long single stage counts as away only when scrollTop > 4',
  chromeStagesAway([longAt(0)]) === false && chromeStagesAway([longAt(4)]) === false
  && chromeStagesAway([longAt(4.1)]) === true)
ok('a short stage at the top counts as away (it cannot scroll to the top)',
  chromeStagesAway([short]) === true)
ok('split uses every: one pane still at the top keeps the chrome out of away',
  chromeStagesAway([longAt(80), longAt(0)]) === false
  && chromeStagesAway([longAt(0), longAt(80)]) === false)
ok('split is away only after both panes leave the top, short panes included',
  chromeStagesAway([longAt(80), longAt(120)]) === true
  && chromeStagesAway([short, longAt(80)]) === true)
ok('a short pane does not veto a second pane still held at the top',
  chromeStagesAway([short, longAt(0)]) === false)
ok('an active iframe scrolled down is a scroll region of its own',
  chromeStagesAway([], [{ top: 120, atTop: false }]) === true
  && chromeStagesAway([longAt(80)], [{ top: 120, atTop: false }]) === true)
ok('an iframe back at the top (or still there after being active) expands the whole group',
  chromeStagesAway([], [{ top: 0, atTop: true }]) === false
  && chromeStagesAway([longAt(160)], [{ top: 3, atTop: true }]) === false
  && chromeStagesAway([longAt(160)], [{ top: 20, atTop: true }]) === false)
ok('mixed PDF + active iframe split uses every across both kinds',
  chromeStagesAway([longAt(0)], [{ top: 120, atTop: false }]) === false
  && chromeStagesAway([short], [{ top: 120, atTop: false }]) === true)

/* --------------------------------------------------------- selectors / DOM -- */

for (const part of ['.md-reader-bar', '.md-reader-subbar', '.md-workspace-tabrow', '.md-split-bar', '.md-split-tabs', '.md-side-bar', '.md-blank-rail']) {
  ok(`the fold list includes ${part}`, CHROME_PART_SELECTOR.split(', ').includes(part), CHROME_PART_SELECTOR)
}
ok('the floating annotation rail is not part of the fold list',
  !CHROME_PART_SELECTOR.includes('.md-rail-wrap') && !CHROME_PART_SELECTOR.includes('.md-rail'))
for (const keep of ['.md-view-menu', '.md-pane-menu', '[role="menu"]']) {
  ok(`the pointer keep list includes ${keep}`, CHROME_KEEP_SELECTOR.includes(keep), CHROME_KEEP_SELECTOR)
}
ok('the resize divider is excluded from every auto-hide keep area',
  !CHROME_KEEP_SELECTOR.includes('.md-split-divider')
  && !CHROME_PART_SELECTOR.includes('.md-split-divider')
  && !CHROME_OVERLAY_SELECTOR.includes('.md-split-divider')
  && !CHROME_PORTAL_OVERLAY_SELECTOR.includes('.md-split-divider'))
ok('portal menus on body and sibling read-only popovers count as open overlays',
  CHROME_OVERLAY_SELECTOR.includes('.md-pane-menu')
  && CHROME_OVERLAY_SELECTOR.includes('.md-side-popover')
  && CHROME_OVERLAY_SELECTOR.includes('.md-kit-select-menu')
  && CHROME_OVERLAY_SELECTOR.includes('.md-chat-attachment-menu')
  && ['.md-pane-menu', '.md-kit-select-menu', '.md-side-popover', '.md-session-menu', '.md-blank-export-menu', '.md-chat-attachment-menu']
    .every(selector => CHROME_PORTAL_OVERLAY_SELECTOR.includes(selector)))
ok('document-wide portal detection is limited to plugin classes; generic roles count only inside the root',
  /if \(root\.contains\(node\) && overlayVisible\(node\)\) return true/u.test(script)
  && /for \(const node of doc\.querySelectorAll\(CHROME_PORTAL_OVERLAY_SELECTOR\)\)/u.test(script)
  && !CHROME_PORTAL_OVERLAY_SELECTOR.includes('[role='))

/* ------------------------------------------------------------- DOM adapter -- */

ok('WorkbenchPage mounts the one hook unconditionally on its existing rootRef',
  workbench.includes("import { useChromeAutoHide } from './chrome-autohide.js'")
  && /rootRef,\s*\n\s*\} = useWorkbench\(\)\s*\n\s*useChromeAutoHide\(rootRef\)/u.test(workbench)
  && workbench.includes("h('div', { className: 'md-root'"))
ok('only the root data attribute, temporary inert and tracked scroll offsets are written; no nodes or layout are rebuilt',
  !/appendChild|removeChild|insertBefore|replaceChild|innerHTML|createPortal|\.animate\(|setState|useReducer|scrollTo\(|preventDefault/u.test(script)
  && script.includes("COLLAPSED_ATTR = 'data-chrome-collapsed'")
  && script.includes("root.setAttribute(COLLAPSED_ATTR, 'true')")
  && script.includes('node.setAttribute(\'inert\', \'\')')
  && script.includes('lastTop.set(region, region.scrollTop)')
  && script.includes('reduceChromeAutoHide(')
  && script.includes('new WeakMap()'))
ok('height-transition compensation runs per frame for direct stages and sandboxed iframes, and pauses the fold feedback',
  script.includes('const stepStabilize = () => {') && script.includes('region.scrollTop = Math.max(0, region.scrollTop + shift)')
  && script.includes('INNER_SCROLL_ADJUST_TYPE') && script.includes('delta: shift')
  && script.includes('if (stabilizing) return')
  && script.includes('top <= chromeFoldHeight() + CHROME_AUTO_HIDE.DISTANCE')
  && script.includes('stabilizeUntil = clock() + 380')
  && script.includes('lastWheelAt = now') && script.includes('if (now - lastWheelAt > 300) return')
  && script.includes("if (data.wheel !== true) return")
  && htmlRender.includes('clock() - lastWheelAt <= 300') && htmlRender.includes('wheel: wheel === true'))
ok('the collapse attribute is toggled inside a frame so the first transition step is already compensated',
  script.includes('let visibilityFrame = 0')
  && script.includes('visibilityFrame = requestFrame(commitVisibility)')
  && /const commitVisibility = \(\) => \{[\s\S]{0,400}beginStabilize\(\)[\s\S]{0,200}root\.setAttribute\(COLLAPSED_ATTR, 'true'\)/u.test(script)
  && script.includes('if (visibilityFrame !== 0) cancelFrame(visibilityFrame)'))
ok('the reducer is pure and the hook is the only React/DOM boundary',
  script.indexOf('export function reduceChromeAutoHide') < script.indexOf('export function useChromeAutoHide')
  && !/window\.|document\.|HTMLElement|requestAnimationFrame/u.test(
    script.slice(0, script.indexOf('export function useChromeAutoHide')).replace(/\/\*[\s\S]*?\*\//gu, ''))
  && /useEffect\(\(\) => \{/u.test(script) && /return \(\) => \{/u.test(script))
ok('scroll and wheel listeners are passive, with scroll on the root capture phase',
  script.includes("root.addEventListener('scroll', onScroll, { capture: true, passive: true })")
  && script.includes("root.addEventListener('wheel', onWheel, { capture: true, passive: true })")
  && script.includes('region.matches(TRACKED_REGION_SELECTOR)')
  && script.includes('if (!(deltaY < 0) || (!state.latched && !state.hidden)) return state'))
ok('wheel-up is passive intent only and never calls preventDefault', !script.includes('preventDefault'))
ok('pointer movement is coalesced through one requestAnimationFrame slot',
  script.includes("win.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })")
  && script.includes('if (!live || scheduled) return') && script.includes('win.requestAnimationFrame(callback)')
  && script.includes('win.cancelAnimationFrame(id)'))
ok('crossing into a sandboxed iframe clears a stale parent pointer hold on the next tick',
  script.includes("win.addEventListener('pointerout', onPointerOut, { capture: true, passive: true })")
  && script.includes('if (event.relatedTarget !== null && event.relatedTarget !== undefined) return')
  && script.includes('if (!live || !pointer.inside || pointer.hostTop) return')
  && script.includes("win.removeEventListener('pointerout', onPointerOut, true)"))
ok('a real inner-frame scroll delta drops stale parent coordinates before latching',
  script.includes('pointer.inside = false') && script.includes('pointer.hostTop = false')
  && script.includes('if (state.pointerInTopZone || state.pointerOnChrome) {')
  && script.includes('const away = recallHold ? true : stagesAwayNow(regions)'))
ok('the folded chrome holds through compensation and programmatic scrolls; only a real wheel-up reaching the logical top recalls it',
  script.includes('let recallHold = false')
  && script.includes('const syncRecallHold = () => {')
  && script.includes('const stageTopInset = region => {')
  && script.includes('if (state.latched && delta < 0) {')
  && script.includes('if (delta < 0 && top <= CHROME_AUTO_HIDE.DISTANCE) {')
  && script.includes('if (state.latched) {')
  && !script.includes('isSplitView'))
ok('the main column recalls only at the logical top and ignores zoom, horizontal and non-stage wheels',
  script.includes('const atLogicalTop = region =>')
  && script.includes('const trackedRegionOf = target =>')
  && script.includes("target.closest('.md-reader-stage-host')")
  && script.includes("host.querySelector('.md-reader-stage')")
  && script.includes('const atTop = blank || (region !== null && atLogicalTop(region))')
  && script.includes('if (event.ctrlKey === true || event.metaKey === true || event.shiftKey === true) return')
  && script.includes('if (region === null && !blank) return')
  && script.includes('clearProgrammaticScroll(region)')
  && !script.includes('let reveal = true'))
ok('a scrollbar drag or programmatic write cannot borrow a recent wheel when it moves the other way',
  script.includes('lastWheelDirection = deltaY < 0 ? -1 : 1')
  && script.includes('if (delta !== 0 && lastWheelDirection !== 0 && Math.sign(delta) !== lastWheelDirection) return'))
ok('a reader-initiated scroll is ignored after the baseline moves, so programmatic writes never fold or recall',
  script.includes('if (isProgrammaticScroll(region)) return')
  && script.indexOf('lastTop.set(region, rawTop)') < script.indexOf('if (isProgrammaticScroll(region)) return')
  && script.indexOf('if (isProgrammaticScroll(region)) return') < script.indexOf('if (now - lastWheelAt > 300) return'))
ok('the embedded frame reports a wheel-up at its own top without moving',
  htmlRender.includes("if (event && event.deltaY < 0 && topNow() <= DISTANCE) report(0, -1, true);"))
ok('the standalone blank canvas uses one virtual away region, cleared by wheel-up or layout change',
  script.includes('let blankAway = false')
  && script.includes('if (blankAway) frames.push({ top: CHROME_AUTO_HIDE.DISTANCE + 1, atTop: false })')
  && script.includes('blankAway = false') && script.includes('blankAway = true')
  && script.indexOf('blankAway = false') < script.indexOf('activeRegions = regions'))
ok('leaving through a non-top edge or window blur clears pointer state',
  script.includes("win.addEventListener('blur', clearPointer)")
  && script.includes("win.addEventListener('pointercancel', clearPointer")
  && script.includes("html.addEventListener('mouseleave', onPointerLeaveDocument)")
  && script.includes('if (leftUpward) {') && script.includes('pointer.hostTop = true'))
ok('the native caption band and its DOM menubar are read-only recall areas for our chrome',
  CHROME_KEEP_SELECTOR.includes('[data-windows-menu]')
  && script.includes('const overNativeCaption = rect.top > 0')
  && script.includes('if (overNativeCaption || overRootTop) pointerInTopZone = true')
  && script.includes('if (pointer.inside && pointer.hostTop) pointerInTopZone = true'))
ok('the chat stream is tracked directly and main-column iframes use the source-validated reporter',
  TRACKED_REGION_SELECTOR === '.md-reader-stage, .md-flux-stream'
  && INNER_FRAME_SELECTOR === '.md-note-stage .md-note-view-frame, iframe.md-artifact-html'
  && INNER_SCROLL_SOURCE === 'pdfdesk-inner-scroll'
  && script.includes("win.addEventListener('message', onInnerScroll)")
  && script.includes('data.source !== INNER_SCROLL_SOURCE')
  && script.includes('if (candidate.contentWindow === source && candidate.clientWidth > 0 && candidate.clientHeight > 0)')
  && script.includes('if (candidate.contentWindow === source')
  && script.includes('active = (previous !== undefined && previous.active === true) || top > CHROME_AUTO_HIDE.DISTANCE'))
ok('a blank-sheet wheel pans its custom view; only downward non-zoom vertical wheel latches it',
  script.includes("target.closest('.md-blank-viewport') !== null")
  && script.includes('if (event.ctrlKey === true || event.metaKey === true || event.shiftKey === true) return')
  && script.includes('const blank = target !== null')
  && script.includes('delta: deltaY,') && script.includes('away: true,'))
ok('the post-hover linger uses one trailing timer and clears it on re-entry, scroll or unmount',
  script.includes('const syncLingerTimer = now => {') && script.includes('if (lingerTimer !== 0 && lingerDue === deadline) return')
  && script.includes("state = reduceChromeAutoHide(state, { type: 'linger', now: at })")
  && script.includes("type: 'linger'") && script.includes('lingerUntil: action.now + CHROME_AUTO_HIDE.LINGER_MS')
  && script.includes('if (lingerTimer !== 0) win.clearTimeout(lingerTimer)'))
ok('a MutationObserver watches mounts and inert without observing style/class churn',
  script.includes('observer = new Observer(onMutations)')
  && script.includes('attributeFilter: [\'inert\']')
  && script.includes('observer.observe(doc.body, { childList: true })')
  && !script.includes('attributeFilter: [\'class\']'))
ok('cleanup cancels the frame, disconnects observers, removes every listener and restores DOM',
  /if \(scheduled\) cancelFrame\(scheduleHandle\)/u.test(script)
  && script.includes('if (observer !== null) observer.disconnect()')
  && script.includes("root.removeEventListener('scroll', onScroll, true)")
  && script.includes("root.removeEventListener('wheel', onWheel, true)")
  && script.includes("win.removeEventListener('pointermove', onPointerMove, true)")
  && script.includes("win.removeEventListener('message', onInnerScroll)")
  && script.includes("html.removeEventListener('mouseleave', onPointerLeaveDocument)")
  && script.includes('if (root.hasAttribute(COLLAPSED_ATTR)) root.removeAttribute(COLLAPSED_ATTR)')
  && script.includes("if (node.hasAttribute('inert')) node.removeAttribute('inert')"))
ok('host documents with the fixed bridge also ship the independent inner-scroll reporter',
  htmlRender.includes('const INNER_SCROLL_SCRIPT = `(function () {')
  && htmlRender.includes("var SOURCE = 'pdfdesk-inner-scroll';")
  && htmlRender.includes('Math.max(quietUntil, clock() + 300)')
  && htmlRender.includes("data.type === 'pdfdesk:inner-scroll-by'")
  && htmlRender.includes("${BRIDGE_SCRIPT}</script>\\n<script>\\n${INNER_SCROLL_SCRIPT}</script>")
  && htmlRender.includes('parentWindow === window')
  && !(/const INNER_SCROLL_SCRIPT = `([\s\S]*?)`\n/u.exec(htmlRender)?.[1] ?? '').includes('innerHTML'))
ok('the HTML renderer cache version is bumped so existing produced pages upgrade to the new reporter and quoted math repairs',
  artifactsRoute.includes('const HTML_RENDERER_VERSION = 37'))

/* ------------------------------------------------- setting: divider + switch -- */

ok('the hook follows the persisted auto-hide choice and mounts no listeners while it is off',
  script.includes("import { useChromeAutoHideChoice } from '../features/settings/prefs.js'")
  && script.includes('const preference = useChromeAutoHideChoice()')
  && script.includes('const enabled = preference.enabled !== false')
  && script.includes('if (!enabled) return undefined')
  && script.includes('}, [rootRef, enabled])'))
ok('the reading settings tab owns one auto-hide toggle wired to that shared choice',
  settingsDialog.includes('useChromeAutoHideChoice, usePaperMode')
  && settingsDialog.includes('const chromeAutoHide = useChromeAutoHideChoice()')
  && /format\('autoHideToolbar'\).*'aria-pressed': chromeAutoHide\.enabled.*onClick: \(\) => chromeAutoHide\.setEnabled\(!chromeAutoHide\.enabled\)/su.test(settingsDialog)
  && settingsDialog.includes("chromeAutoHide.enabled ? format('previewOn') : format('previewOff')")
  && settingsDialog.includes("h('p', { className: 'md-shelf-sub' }, format('autoHideToolbarHint'))"))
ok('the switch has Chinese and English labels with a plain explanation of both choices',
  localeSource.split('      autoHideToolbar: ').length - 1 === 2
  && localeSource.split('      autoHideToolbarHint: ').length - 1 === 2
  && localeSource.includes("autoHideToolbar: '顶部工具栏自动收起'")
  && localeSource.includes("autoHideToolbar: 'Auto-hide top toolbar'")
  && localeSource.includes('关闭后顶部工具栏始终展开')
  && localeSource.includes('When off, the toolbar always stays expanded'))
ok('the preference owns one portable, namespaced storage key rather than a hard-coded literal at call sites',
  storageKeys.includes("const CHROME_AUTO_HIDE_KEY = 'pdfdesk:chrome-auto-hide'")
  && storageKeys.split('  CHROME_AUTO_HIDE_KEY,').length - 1 === 1
  && preferences.includes('CHROME_AUTO_HIDE_KEY')
  && script.includes('useChromeAutoHideChoice')
  && !/chrome-auto-hide/u.test(script) && !/chrome-auto-hide/u.test(settingsDialog)
  && isPortableSetting('pdfdesk:chrome-auto-hide') === true)

const previousWindow = globalThis.window
const storedPreference = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => (storedPreference.has(key) ? storedPreference.get(key) : null),
    setItem: (key, value) => { storedPreference.set(key, String(value)) },
  },
}
const boolKey = 'pdfdesk:chrome-auto-hide'
ok('with nothing stored the auto-hide switch defaults on for existing profiles',
  readChromeAutoHideEnabled() === true)
ok('an explicit off choice is remembered as the durable boolean string',
  writeChromeAutoHideEnabled(false) === false && storedPreference.get(boolKey) === '0'
  && readChromeAutoHideEnabled() === false)
const seenChoices = []
const unsubscribePreference = subscribeChromeAutoHideEnabled(value => seenChoices.push(value))
const unsubscribedThrowing = subscribeChromeAutoHideEnabled(() => { throw new Error('stale listener') })
ok('writing from the settings switch updates subscribers synchronously and preserves the boolean',
  writeChromeAutoHideEnabled(true) === true && storedPreference.get(boolKey) === '1'
  && readChromeAutoHideEnabled() === true && JSON.stringify(seenChoices) === '[true]',
  { seenChoices, stored: storedPreference.get(boolKey) })
writeChromeAutoHideEnabled(0)
ok('a non-true value normalizes to off instead of storing an arbitrary string',
  readChromeAutoHideEnabled() === false && storedPreference.get(boolKey) === '0'
  && JSON.stringify(seenChoices) === '[true,false]', seenChoices)
unsubscribePreference()
unsubscribedThrowing()
writeChromeAutoHideEnabled(true)
ok('unsubscribed listeners stop receiving choices while the stored value still updates',
  JSON.stringify(seenChoices) === '[true,false]' && readChromeAutoHideEnabled() === true, seenChoices)
if (previousWindow === undefined) delete globalThis.window
else globalThis.window = previousWindow

/* ------------------------------------------------------------------- CSS -- */

const cssAt = theme.indexOf('/* 2026-12-17: plugin-only top chrome can be auto-hidden')
const cssEnd = cssAt < 0 ? -1 : theme.indexOf('` + FLUX_CHAT_CSS', cssAt)
const autoCss = cssAt < 0 || cssEnd < 0 ? '' : theme.slice(cssAt, cssEnd)
ok('theme.js carries one self-contained auto-hide style block before the FLUX append',
  autoCss.length > 400 && theme.includes('` + FLUX_CHAT_CSS'))
const chromeList = '.md-reader-bar, .md-reader-subbar, .md-workspace-tabrow, .md-split-bar, .md-split-tabs, .md-side-bar, .md-blank-rail'
ok('only the existing chrome rows are selected and the floating rail is left alone',
  autoCss.includes(`.md-root :is(${chromeList})`)
  && autoCss.includes(`.md-root[data-chrome-collapsed="true"] :is(${chromeList})`)
  && !autoCss.includes('.md-rail-wrap') && !autoCss.includes('.md-reader-stage') && !autoCss.includes('.md-reader-canvas'))
ok('the normal state animates height, padding, opacity, transform and border color; only sideways tab rows clip vertically',
  /interpolate-size: allow-keywords;/u.test(autoCss)
  && /height 240ms cubic-bezier\(\.22,\.8,\.24,1\)/u.test(autoCss)
  && /opacity 200ms ease/u.test(autoCss)
  && /transform 240ms cubic-bezier\(\.22,\.8,\.24,1\)/u.test(autoCss)
  && /border-bottom-color 180ms ease/u.test(autoCss)
  && /border-bottom-width 180ms ease/u.test(autoCss)
  && autoCss.includes('.md-root :is(.md-workspace-tabrow, .md-split-tabs) { overflow-y: hidden; }')
  && !/\.md-root :is\(\.md-reader-bar[^}]+\{[^}]*overflow/u.test(autoCss.slice(0, autoCss.indexOf('.md-root[data-chrome-collapsed]'))))
ok('normal chrome rows keep min-height zero so height 0 <-> auto really interpolates',
  /min-height: 0;/u.test(autoCss.slice(0, autoCss.indexOf('.md-root[data-chrome-collapsed]'))))
ok('collapsed rows still measure zero height (no ugly empty band); JS compensates the scroll position during the transition',
  /height: 0 !important;/u.test(autoCss) && /min-height: 0 !important;/u.test(autoCss)
  && /padding-top: 0 !important;[^}]*padding-bottom: 0 !important;/u.test(autoCss)
  && /overflow: hidden !important;/u.test(autoCss)
  && /border-bottom-color: transparent !important;/u.test(autoCss)
  && /border-bottom-width: 0 !important;/u.test(autoCss)
  && /opacity: 0;[^}]*transform: translateY\(-4px\);[^}]*pointer-events: none;/u.test(autoCss)
  && !/display:\s*none/u.test(autoCss))
ok('the whiteboard column gap folds with its rail so the canvas reaches the top, and JS tracks the geometry change',
  autoCss.includes('.md-root .md-blank-body {') && /row-gap 240ms cubic-bezier/u.test(autoCss)
  && autoCss.includes('.md-root[data-chrome-collapsed="true"] .md-blank-body { row-gap: 0 !important; }')
  && autoCss.includes('.md-root .md-blank-body { transition: none !important; }'))
ok('the top-centre hint is a pseudo-element with a token-derived color',
  autoCss.includes('.md-root[data-chrome-collapsed="true"]::after')
  && /content: "";[^}]*position: absolute;[^}]*top: 0;[^}]*left: 50%;/u.test(autoCss)
  && /width: 32px;[^}]*height: 3px;/u.test(autoCss)
  && autoCss.includes('var(--pdf-text-sub, var(--dsw-alias-label-secondary))')
  && /pointer-events: none;/u.test(autoCss))
ok('reduced motion turns the fold transition off without changing state semantics',
  /@media \(prefers-reduced-motion: reduce\) \{\s*\.md-root :is\([^)]+\) \{\s*transition: none !important;/u.test(autoCss))
ok('the style block introduces no colors except transparent and the existing token-derived hint',
  !/#[0-9a-fA-F]{3,8}\b|rgba?\(|\bhsla?\(/u.test(autoCss)
  && !/--dsw-[a-z0-9-]+\s*:/u.test(autoCss)
  && !/--pdf-[a-z0-9-]+\s*:/u.test(autoCss))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHROME AUTOHIDE FAILED (${failures})`)
  process.exit(1)
}
console.log('chrome autohide ok')
