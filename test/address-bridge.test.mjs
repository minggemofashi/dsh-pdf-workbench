/**
 * N6b-3 client half: the iframe address bridge.
 *
 *   node test/address-bridge.test.mjs
 *
 * Plain Node. The Host pages carry one fixed script (committed with the Host
 * half); this test pins the parent's side of that protocol without a browser:
 * the P4 address gate, the exact focus message, the source/type gate on
 * incoming clicks, the loaded-frame registry, and the pending request that a
 * frame consumes when it finally loads. Fake windows stand in for iframes.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/address-bridge
 */
import {
  BRIDGE_ACT_TYPE,
  BRIDGE_ACT_PANE_ACTIONS,
  BRIDGE_ADDRESS_PATTERN,
  BRIDGE_FOCUS_TYPE,
  BRIDGE_FRAME_KINDS,
  BRIDGE_OPEN_TYPE,
  BRIDGE_RESTORE_TYPE,
  BRIDGE_SCROLL_TYPE,
  BRIDGE_SELECTION_TEXT_MAX,
  BRIDGE_SELECTION_TYPE,
  addQuoteToChat,
  bridgeFocusMessage,
  bridgeFrameKey,
  bridgeFrameMatches,
  bridgeRestoreMessage,
  bridgeSelectionText,
  counterpartHtmlTab,
  isBridgeAddress,
  isBridgeFrameKind,
  postFocus,
  readActMessage,
  readOpenAddress,
  readScrollMessage,
  readSelectionMessage,
  readScrollPosition,
  registerAddressFrame,
  rememberScrollPosition,
  requestFrameFocus,
  resetAddressFrames,
  restoreScrollPosition,
  scrollMemoryKey,
  takePendingFocus,
} from '../src/client/features/workspace/address-bridge.js'
import { addAttachment, attachmentsOf } from '../src/client/features/chat/attachment-model.js'
import { attachmentDraftKey, readDrafts } from '../src/client/features/chat/draft-store.js'
import { QA_SLOT } from '../src/client/features/chat/questions-inbox.js'
import { QUESTION_INJECT_EVENT } from '../src/client/shared/events.js'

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

/** A fake iframe window that records every focus message. */
function fakeFrame() {
  const sent = []
  return {
    sent,
    win: {
      postMessage(message, origin) { sent.push({ message, origin }) },
    },
  }
}

/** A chapter record with two panes of tabs. */
function chapterOf(left, right) {
  return {
    panes: [
      { tabs: left, active: 0 },
      { tabs: right, active: 0 },
    ],
  }
}

/* ------------------------------------------------------- address grammar -- */
const VALID = ['a', 'A1', 'def:4.1.2', 'thm-4.1.1', 'lem.3:2-1', 'A_b:c-d.e', 'x'.repeat(200)]
ok('every P4-shaped address is accepted', VALID.every(address => isBridgeAddress(address)),
  VALID.filter(address => !isBridgeAddress(address)))
const INVALID = ['', ' a', 'a ', '.a', '-a', 'a/b', 'a#b', 'a b', '中文', 'a'.repeat(201), 123, null, undefined, {}, []]
ok('everything outside the P4 shape is refused', INVALID.every(value => !isBridgeAddress(value)),
  INVALID.filter(value => isBridgeAddress(value)))
ok('the pattern is the Host bridge pattern',
  BRIDGE_ADDRESS_PATTERN.source === '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$', BRIDGE_ADDRESS_PATTERN.source)

/* ------------------------------------------------------------ protocol -- */
ok('the open type is the fixed Host string', BRIDGE_OPEN_TYPE === 'pdfdesk:open-address', BRIDGE_OPEN_TYPE)
ok('the focus type is the fixed Host string', BRIDGE_FOCUS_TYPE === 'pdfdesk:focus-address', BRIDGE_FOCUS_TYPE)
const focus = bridgeFocusMessage('def:4.1')
ok('the focus message is exactly { type, address }',
  JSON.stringify(focus) === JSON.stringify({ type: 'pdfdesk:focus-address', address: 'def:4.1' }), focus)
ok('the bridge has exactly the two page kinds',
  JSON.stringify(BRIDGE_FRAME_KINDS) === JSON.stringify(['note', 'html']), BRIDGE_FRAME_KINDS)
ok('only note and html are frame kinds',
  isBridgeFrameKind('note') && isBridgeFrameKind('html') && !isBridgeFrameKind('pdf') && !isBridgeFrameKind(''), true)

/* --------------------------------------------------------------- frame key -- */
ok('the key carries kind and chapter', bridgeFrameKey('note', 'book', 'c04') === 'note|book|c04',
  bridgeFrameKey('note', 'book', 'c04'))
ok('an incomplete key is empty',
  bridgeFrameKey('video', 'book', 'c04') === '' && bridgeFrameKey('note', '', 'c04') === ''
  && bridgeFrameKey('note', 'book', '') === '' && bridgeFrameKey(null, 'book', 'c04') === '',
  [bridgeFrameKey('video', 'book', 'c04'), bridgeFrameKey('note', '', 'c04')])
const noteFrame = { kind: 'note', bookId: 'book', code: 'c04' }
ok('frame matching compares all three parts',
  bridgeFrameMatches(noteFrame, 'note', 'book', 'c04')
  && !bridgeFrameMatches(noteFrame, 'html', 'book', 'c04')
  && !bridgeFrameMatches(noteFrame, 'note', 'other', 'c04')
  && !bridgeFrameMatches(noteFrame, 'note', 'book', 'c05'), true)

/* --------------------------------------------------- incoming open gate -- */
const frameA = fakeFrame()
const openEvent = { source: frameA.win, data: { type: BRIDGE_OPEN_TYPE, address: 'def:4.1.2' } }
ok('a click from the registered frame yields its address', readOpenAddress(openEvent, frameA.win) === 'def:4.1.2')
ok('another frame is ignored',
  readOpenAddress({ ...openEvent, source: fakeFrame().win }, frameA.win) === '')
ok('a missing window is ignored',
  readOpenAddress(openEvent, null) === '' && readOpenAddress(openEvent, undefined) === '')
ok('a null event is ignored', readOpenAddress(null, frameA.win) === '')
ok('another message type is ignored',
  readOpenAddress({ source: frameA.win, data: { type: 'pdfdesk:focus-address', address: 'a1' } }, frameA.win) === '')
ok('a malformed address is ignored',
  readOpenAddress({ source: frameA.win, data: { type: BRIDGE_OPEN_TYPE, address: 'bad address' } }, frameA.win) === '')
ok('a non-object payload is ignored',
  readOpenAddress({ source: frameA.win, data: null }, frameA.win) === ''
  && readOpenAddress({ source: frameA.win, data: 'x' }, frameA.win) === '')
ok('a string source never matches',
  readOpenAddress({ source: 'frame', data: { type: BRIDGE_OPEN_TYPE, address: 'a1' } }, frameA.win) === '')

/* --------------------------------------------------------- frame registry -- */
resetAddressFrames()
const frameB = fakeFrame()
const offB = registerAddressFrame(frameB.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('a registered frame receives the focus message', postFocus('note', 'book', 'c04', 'a1') === 1,
  frameB.sent)
ok('the message is the protocol shape posted with *',
  JSON.stringify(frameB.sent[0]) === JSON.stringify({
    message: { type: 'pdfdesk:focus-address', address: 'a1' }, origin: '*',
  }), frameB.sent[0])
ok('a different kind never reaches the frame', postFocus('html', 'book', 'c04', 'a1') === 0 && frameB.sent.length === 1)
ok('a different chapter never reaches the frame', postFocus('note', 'book2', 'c04', 'a1') === 0 && frameB.sent.length === 1)
ok('a malformed address is never posted', postFocus('note', 'book', 'c04', 'bad address') === 0 && frameB.sent.length === 1)
offB()
ok('unregister stops delivery', postFocus('note', 'book', 'c04', 'a2') === 0 && frameB.sent.length === 1)
ok('unregister is idempotent', (() => {
  try { offB(); return true } catch { return false }
})())

resetAddressFrames()
const pairOne = fakeFrame()
const pairTwo = fakeFrame()
registerAddressFrame(pairOne.win, { kind: 'note', bookId: 'book', code: 'c04' })
registerAddressFrame(pairTwo.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('every loaded frame of the key is reached', postFocus('note', 'book', 'c04', 'a3') === 2
  && pairOne.sent.length === 1 && pairTwo.sent.length === 1, [pairOne.sent, pairTwo.sent])

resetAddressFrames()
const badWindow = registerAddressFrame(null, { kind: 'note', bookId: 'book', code: 'c04' })
const noPostWindow = registerAddressFrame({}, { kind: 'note', bookId: 'book', code: 'c04' })
const unknownKind = registerAddressFrame(fakeFrame().win, { kind: 'video', bookId: 'book', code: 'c04' })
ok('unusable windows and meta register nothing',
  postFocus('note', 'book', 'c04', 'a1') === 0
  && typeof badWindow === 'function' && typeof noPostWindow === 'function' && typeof unknownKind === 'function',
  [postFocus('note', 'book', 'c04', 'a1')])

const throwing = {
  postMessage() { throw new Error('frame is gone') },
}
registerAddressFrame(throwing, { kind: 'note', bookId: 'book', code: 'c04' })
ok('a dead frame does not throw into the caller', (() => {
  try { return postFocus('note', 'book', 'c04', 'a1') === 0 } catch { return false }
})())

/* ------------------------------------------------------- pending focus -- */
resetAddressFrames()
const late = fakeFrame()
ok('a request with no frame is remembered',
  requestFrameFocus('note', 'book', 'c04', 'a1') === false
  && takePendingFocus({ kind: 'note', bookId: 'book', code: 'c04' }) === 'a1')

resetAddressFrames()
const lateFrame = fakeFrame()
ok('a request with no frame stores pending', requestFrameFocus('note', 'book', 'c04', 'a1') === false)
const offLate = registerAddressFrame(lateFrame.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('registration delivers the pending request once',
  lateFrame.sent.length === 1 && lateFrame.sent[0].message.address === 'a1', lateFrame.sent)
ok('the pending request is consumed', takePendingFocus({ kind: 'note', bookId: 'book', code: 'c04' }) === '')
offLate()
const offAgain = registerAddressFrame(lateFrame.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('a consumed request is not replayed', lateFrame.sent.length === 1, lateFrame.sent)
offAgain()

resetAddressFrames()
const live = fakeFrame()
registerAddressFrame(live.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('a request with a loaded frame delivers immediately and stores nothing',
  requestFrameFocus('note', 'book', 'c04', 'a7') === true && live.sent.length === 1
  && takePendingFocus({ kind: 'note', bookId: 'book', code: 'c04' }) === '', live.sent)

resetAddressFrames()
const newest = fakeFrame()
requestFrameFocus('note', 'book', 'c04', 'a1')
requestFrameFocus('note', 'book', 'c04', 'a2')
registerAddressFrame(newest.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('the newest request replaces the older one',
  newest.sent.length === 1 && newest.sent[0].message.address === 'a2', newest.sent)

resetAddressFrames()
const htmlLate = fakeFrame()
requestFrameFocus('note', 'book', 'c04', 'a1')
registerAddressFrame(htmlLate.win, { kind: 'html', bookId: 'book', code: 'c04' })
ok('another kind does not consume the request', htmlLate.sent.length === 0)
const noteLate = fakeFrame()
registerAddressFrame(noteLate.win, { kind: 'note', bookId: 'book', code: 'c04' })
ok('the right kind still gets it', noteLate.sent.length === 1 && noteLate.sent[0].message.address === 'a1', noteLate.sent)

ok('a malformed meta consumes nothing',
  takePendingFocus(null) === '' && takePendingFocus({}) === ''
  && takePendingFocus({ kind: 'note', bookId: 'book', code: 'c04' }) === '', true)
ok('an invalid address is never remembered',
  requestFrameFocus('note', 'book', 'c04', 'bad address') === false
  && takePendingFocus({ kind: 'note', bookId: 'book', code: 'c04' }) === '', true)
ok('an incomplete chapter is never remembered',
  requestFrameFocus('note', '', 'c04', 'a1') === false
  && requestFrameFocus('note', 'book', '', 'a1') === false, true)

resetAddressFrames()
const cleared = fakeFrame()
registerAddressFrame(cleared.win, { kind: 'note', bookId: 'book', code: 'c04' })
requestFrameFocus('html', 'book', 'c04', 'a1')
resetAddressFrames()
ok('reset drops frames and pending requests',
  postFocus('note', 'book', 'c04', 'a1') === 0
  && takePendingFocus({ kind: 'html', bookId: 'book', code: 'c04' }) === '', true)

/* --------------------------------------------- remembered scroll place -- */
// The scroll offset lives only inside the sandboxed page, which the parent may
// neither read nor write. The page reports it (`pdfdesk:scroll`), the parent
// keeps it per page and posts `pdfdesk:restore-scroll` back when the frame is
// built again. The key is what keeps two products — or the two note
// projections — from sharing one number.
ok('the scroll type is the fixed Host string', BRIDGE_SCROLL_TYPE === 'pdfdesk:scroll', BRIDGE_SCROLL_TYPE)
ok('the restore type is the fixed Host string', BRIDGE_RESTORE_TYPE === 'pdfdesk:restore-scroll', BRIDGE_RESTORE_TYPE)
ok('the produced page key names kind, chapter and file name',
  scrollMemoryKey('html', 'book', 'c04', '4.1 笔记.html') === 'html|book|c04|4.1 笔记.html',
  scrollMemoryKey('html', 'book', 'c04', '4.1 笔记.html'))
ok('the note page key names kind, chapter and view',
  scrollMemoryKey('note', 'book', 'c04', 'full') === 'note|book|c04|full'
  && scrollMemoryKey('note', 'book', 'c04', 'polished') === 'note|book|c04|polished',
  [scrollMemoryKey('note', 'book', 'c04', 'full'), scrollMemoryKey('note', 'book', 'c04', 'polished')])
ok('two products of one chapter keep two places',
  scrollMemoryKey('html', 'book', 'c04', 'a.html') !== scrollMemoryKey('html', 'book', 'c04', 'b.html'), true)
ok('an incomplete scroll key is empty',
  scrollMemoryKey('pdf', 'book', 'c04', 'a.html') === ''
  && scrollMemoryKey('html', '', 'c04', 'a.html') === ''
  && scrollMemoryKey('html', 'book', '', 'a.html') === ''
  && scrollMemoryKey('html', 'book', 'c04', '') === ''
  && scrollMemoryKey('html', 'book', 'c04', 42) === '', true)
ok('the restore message is exactly { type, top }',
  JSON.stringify(bridgeRestoreMessage(720)) === JSON.stringify({ type: 'pdfdesk:restore-scroll', top: 720 }),
  bridgeRestoreMessage(720))

resetAddressFrames()
const scrolledFrame = fakeFrame()
ok('nothing is restored for a page that never reported a position',
  restoreScrollPosition(scrolledFrame.win, scrollMemoryKey('html', 'book', 'c04', 'a.html')) === false
  && scrolledFrame.sent.length === 0)
ok('a reported position is remembered and rounded',
  rememberScrollPosition('html|book|c04|a.html', 719.6) === true
  && readScrollPosition('html|book|c04|a.html') === 720, readScrollPosition('html|book|c04|a.html'))
ok('an unusable position is never remembered',
  rememberScrollPosition('html|book|c04|a.html', -1) === false
  && rememberScrollPosition('html|book|c04|a.html', 'top') === false
  && rememberScrollPosition('html|book|c04|a.html', Number.NaN) === false
  && rememberScrollPosition('', 10) === false
  && readScrollPosition('html|book|c04|a.html') === 720, readScrollPosition('html|book|c04|a.html'))
ok('a rebuilt frame is put back where it was left',
  restoreScrollPosition(scrolledFrame.win, 'html|book|c04|a.html') === true
  && JSON.stringify(scrolledFrame.sent[0]) === JSON.stringify({
    message: { type: 'pdfdesk:restore-scroll', top: 720 }, origin: '*',
  }), scrolledFrame.sent)
ok('the top of the page needs no restore',
  rememberScrollPosition('note|book|c04|full', 0) === true
  && restoreScrollPosition(scrolledFrame.win, 'note|book|c04|full') === false
  && scrolledFrame.sent.length === 1, scrolledFrame.sent)
ok('the two note views keep two places',
  rememberScrollPosition('note|book|c04|polished', 333) === true
  && readScrollPosition('note|book|c04|full') === 0
  && readScrollPosition('note|book|c04|polished') === 333, true)
const throwingRestore = { postMessage() { throw new Error('frame is gone') } }
ok('a dead frame does not throw into the caller',
  (() => {
    try { return restoreScrollPosition(throwingRestore, 'note|book|c04|polished') === false } catch { return false }
  })())

/* ------------------------------------------------- incoming scroll gate -- */
const scrollFrame = fakeFrame()
const scrollEvent = { source: scrollFrame.win, data: { type: BRIDGE_SCROLL_TYPE, top: 640 } }
ok('a scroll message from the registered frame yields its position',
  readScrollMessage(scrollEvent, scrollFrame.win) === 640)
ok('another frame is ignored',
  readScrollMessage({ ...scrollEvent, source: fakeFrame().win }, scrollFrame.win) === null)
ok('a missing window is ignored',
  readScrollMessage(scrollEvent, null) === null && readScrollMessage(scrollEvent, undefined) === null)
ok('a null event is ignored', readScrollMessage(null, scrollFrame.win) === null)
ok('another message type is ignored',
  readScrollMessage({ source: scrollFrame.win, data: { type: BRIDGE_FOCUS_TYPE, address: 'a1' } }, scrollFrame.win) === null)
ok('a malformed position is ignored',
  readScrollMessage({ source: scrollFrame.win, data: { type: BRIDGE_SCROLL_TYPE, top: -2 } }, scrollFrame.win) === null
  && readScrollMessage({ source: scrollFrame.win, data: { type: BRIDGE_SCROLL_TYPE, top: '640' } }, scrollFrame.win) === null
  && readScrollMessage({ source: scrollFrame.win, data: { type: BRIDGE_SCROLL_TYPE, top: Number.NaN } }, scrollFrame.win) === null
  && readScrollMessage({ source: scrollFrame.win, data: { type: BRIDGE_SCROLL_TYPE } }, scrollFrame.win) === null)
ok('a non-object payload is ignored',
  readScrollMessage({ source: scrollFrame.win, data: null }, scrollFrame.win) === null
  && readScrollMessage({ source: scrollFrame.win, data: 'x' }, scrollFrame.win) === null)
ok('a string source never matches',
  readScrollMessage({ source: 'frame', data: { type: BRIDGE_SCROLL_TYPE, top: 1 } }, scrollFrame.win) === null)

resetAddressFrames()
rememberScrollPosition('html|book|c04|a.html', 100)
resetAddressFrames()
ok('reset drops the remembered positions too', readScrollPosition('html|book|c04|a.html') === 0)

/* ------------------------------------------- the selection report (12-13) -- */
// The page reports a finished selection; the parent only offers a「引用」
// button and writes the chip when it is pressed. The report is additive: it
// carries the passage's opening text and, when the selection sits inside an
// addressed element, that address. It never carries an id — the chip's id is
// derived from text + address on the parent side.
ok('the selection type is the fixed Host string', BRIDGE_SELECTION_TYPE === 'pdfdesk:selection', BRIDGE_SELECTION_TYPE)
const selFrame = fakeFrame()
const selEvent = {
  source: selFrame.win,
  data: { type: BRIDGE_SELECTION_TYPE, text: '  设 f\n 在 [a,b] 上连续  ', address: 's-1.2' },
}
const sel = readSelectionMessage(selEvent, selFrame.win)
ok('a selection report yields its text and address',
  sel !== null && sel.text === '设 f 在 [a,b] 上连续' && sel.address === 's-1.2', sel)
ok('another frame is ignored',
  readSelectionMessage({ ...selEvent, source: fakeFrame().win }, selFrame.win) === null)
ok('a missing window is ignored',
  readSelectionMessage(selEvent, null) === null && readSelectionMessage(selEvent, undefined) === null
  && readSelectionMessage(null, selFrame.win) === null)
ok('another message type is ignored',
  readSelectionMessage({ source: selFrame.win, data: { type: BRIDGE_OPEN_TYPE, text: 'x', address: 'a1' } }, selFrame.win) === null)
ok('an empty selection is never a report',
  readSelectionMessage({ source: selFrame.win, data: { type: BRIDGE_SELECTION_TYPE, text: '   ' } }, selFrame.win) === null
  && readSelectionMessage({ source: selFrame.win, data: { type: BRIDGE_SELECTION_TYPE } }, selFrame.win) === null)
ok('a malformed address is dropped and the passage is kept',
  readSelectionMessage({ source: selFrame.win, data: { type: BRIDGE_SELECTION_TYPE, text: 'x', address: '坏 地址' } }, selFrame.win).address === '')
ok('a selection outside any addressed element has no address',
  readSelectionMessage({ source: selFrame.win, data: { type: BRIDGE_SELECTION_TYPE, text: 'x' } }, selFrame.win).address === '')
ok('the parent collapses whitespace and caps the text like the Host page',
  bridgeSelectionText(' a\n\n b ') === 'a b'
  && bridgeSelectionText(3) === ''
  && Array.from(bridgeSelectionText('x'.repeat(BRIDGE_SELECTION_TEXT_MAX + 10))).length === BRIDGE_SELECTION_TEXT_MAX,
  bridgeSelectionText('x'.repeat(BRIDGE_SELECTION_TEXT_MAX + 10)).length)

// The one place a page selection becomes a chip. It rides the existing
// question-inject announcement (mode `attachment`), so an open chat pane takes
// it exactly as it takes a 疑问; with no pane listening the chapter's draft
// store is written directly. Nothing is sent and no session is opened.
const quoteStore = new Map()
const quoteListeners = new Map()
const originalWindow = globalThis.window
function quoteWindow() {
  return {
    localStorage: {
      getItem: key => (quoteStore.has(key) ? quoteStore.get(key) : null),
      setItem: (key, value) => { quoteStore.set(key, String(value)) },
      removeItem: key => { quoteStore.delete(key) },
    },
    addEventListener(type, handler) {
      if (!quoteListeners.has(type)) quoteListeners.set(type, [])
      quoteListeners.get(type).push(handler)
    },
    removeEventListener(type, handler) {
      quoteListeners.set(type, (quoteListeners.get(type) ?? []).filter(item => item !== handler))
    },
    dispatchEvent(event) {
      for (const handler of quoteListeners.get(event.type) ?? []) handler(event)
      return true
    },
  }
}
const LONG_QUOTE = '设 f 在闭区间 [a,b] 上连续且可导，则存在 ξ 使得 f′(ξ)=0'
try {
  globalThis.window = quoteWindow()
  const added = addQuoteToChat('book-1', 'c04', { text: LONG_QUOTE, address: 's-1.2' })
  const stored = readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)]
  ok('a page selection becomes one quote chip in the 答疑 draft',
    added === true && Array.isArray(stored) && stored.length === 1
    && stored[0].kind === 'quote' && stored[0].payload.address === 's-1.2', stored)
  ok('the chip carries the address and only the passage\'s opening characters',
    JSON.stringify(stored).includes('"address":"s-1.2"') && !JSON.stringify(stored).includes(LONG_QUOTE), stored)
  ok('the composer text is not filled by a quote',
    readDrafts('book-1', 'c04')[QA_SLOT] === undefined, readDrafts('book-1', 'c04'))
  addQuoteToChat('book-1', 'c04', { text: LONG_QUOTE, address: 's-1.2' })
  ok('the same passage at the same address is one chip',
    readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)].length === 1)
  addQuoteToChat('book-1', 'c04', { text: '另一段话', address: 's-1.2' })
  ok('another passage is a second chip',
    readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)].length === 2)
  ok('an empty selection or a missing chapter adds nothing',
    addQuoteToChat('book-1', 'c04', { text: '   ' }) === false
    && addQuoteToChat('', 'c04', { text: 'x', address: 'a1' }) === false
    && addQuoteToChat('book-1', '', { text: 'x', address: 'a1' }) === false)

  // A mounted pane takes the event and writes its own state; the announcer must
  // not also write the store.
  quoteStore.clear()
  let paneList = []
  quoteListeners.set(QUESTION_INJECT_EVENT, [event => {
    const detail = event.detail
    if (detail.mode !== 'attachment' || detail.bookId !== 'book-1' || detail.code !== 'c04') return
    paneList = addAttachment(paneList, detail.attachment)
    detail.handled = true
  }])
  addQuoteToChat('book-1', 'c04', { text: LONG_QUOTE, address: 's-1.2' })
  ok('an open pane receives the quote and the store stays untouched',
    paneList.length === 1 && paneList[0].kind === 'quote'
    && readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)] === undefined,
    { paneList, stored: readDrafts('book-1', 'c04') })
  addQuoteToChat('book-1', 'c04', { text: LONG_QUOTE, address: 's-1.2' })
  ok('the pane dedupes the same passage too', paneList.length === 1)
  quoteListeners.set(QUESTION_INJECT_EVENT, [])
} finally {
  globalThis.window = originalWindow
  quoteStore.clear()
  quoteListeners.clear()
}
ok('a decoded quote is still the generic attachment shape',
  attachmentsOf([{ kind: 'quote', id: 'quote::x', label: '一句话', payload: { address: '' } }]).length === 1)

/* --------------------------------------------------- counterpart target -- */
ok('the counterpart is the other pane\'s first html tab',
  JSON.stringify(counterpartHtmlTab(chapterOf([{ kind: 'notebook' }], [{ kind: 'reader' }, { kind: 'html', name: 'ex.html' }]), 0))
    === JSON.stringify({ pane: 1, index: 1, name: 'ex.html' }),
  counterpartHtmlTab(chapterOf([{ kind: 'notebook' }], [{ kind: 'reader' }, { kind: 'html', name: 'ex.html' }]), 0))
ok('the asking pane flips the target pane',
  JSON.stringify(counterpartHtmlTab(chapterOf([{ kind: 'html', name: 'ex.html' }], [{ kind: 'notebook' }]), 1))
    === JSON.stringify({ pane: 0, index: 0, name: 'ex.html' }), true)
ok('an html tab parked in the asking pane is no counterpart',
  counterpartHtmlTab(chapterOf([{ kind: 'notebook' }, { kind: 'html', name: 'ex.html' }], [{ kind: 'reader' }]), 0) === null)
ok('a nameless html tab is no counterpart',
  counterpartHtmlTab(chapterOf([{ kind: 'notebook' }], [{ kind: 'html' }]), 0) === null)
ok('a pane without an html tab is no counterpart',
  counterpartHtmlTab(chapterOf([{ kind: 'notebook' }], [{ kind: 'reader' }]), 0) === null)
ok('malformed chapters have no counterpart',
  counterpartHtmlTab(null, 0) === null && counterpartHtmlTab({}, 0) === null
  && counterpartHtmlTab({ panes: [null, null] }, 0) === null
  && counterpartHtmlTab({ panes: ['x', 'y'] }, 0) === null, true)
ok('the first html tab wins when the other pane holds two',
  JSON.stringify(counterpartHtmlTab(chapterOf([{ kind: 'notebook' }], [
    { kind: 'html', name: 'a.html' }, { kind: 'html', name: 'b.html' },
  ]), 0)) === JSON.stringify({ pane: 1, index: 0, name: 'a.html' }), true)

/* ------------------- the chapter-level note preparation entry (2026-12-20) -- */
// The empty textbook page has no address. Its button asks the reader to show
// the shared note preparation sheet; it is not a chat act and starts no turn.
ok('the pane action list includes the preparation-page opener',
  BRIDGE_ACT_PANE_ACTIONS.includes('open-note-prep'))
const prepFrame = fakeFrame()
const offPrep = registerAddressFrame(prepFrame.win, { kind: 'html', bookId: 'book', code: 'c04' })
const prepAct = readActMessage({
  source: prepFrame.win,
  data: { type: BRIDGE_ACT_TYPE, action: 'open-note-prep' },
}, prepFrame.win)
ok('a registered empty exercise page opens preparation without an address or chat text',
  prepAct !== null && prepAct.action === 'open-note-prep' && prepAct.address === '' && prepAct.text === '', prepAct)
offPrep()
resetAddressFrames()

/* --------------------------- the figure id an act may carry (2026-12-15) -- */
// A companion illustration's figure card sends one act from the whole card or
// its open button: `ext-math-figure-open` with the illustration id as `figure`.
// The field is optional and validated by itself: a bad id is dropped and the act
// is kept, and an act without one keeps exactly the key list it had.
const figureFrame = fakeFrame()
const offFigure = registerAddressFrame(figureFrame.win, { kind: 'note', bookId: 'book', code: 'c17' })
const figureEvent = data => ({
  source: figureFrame.win,
  data: {
    type: BRIDGE_ACT_TYPE,
    action: 'ext-math-figure-open',
    address: 'thm-thm-1',
    text: '矩形上连续函数的含参积分连续性',
    ...data,
  },
})
const figureAct = readActMessage(figureEvent({ figure: 'fig-6f91ec74a5e346d9' }), figureFrame.win)
ok('an extension act keeps the illustration id it carries',
  figureAct !== null && figureAct.action === 'ext-math-figure-open'
  && figureAct.address === 'thm-thm-1' && figureAct.figure === 'fig-6f91ec74a5e346d9', figureAct)
ok('an act without a figure keeps exactly the old key list',
  (() => {
    const out = readActMessage(figureEvent({}), figureFrame.win)
    return out !== null && out.figure === undefined && !('figure' in out)
      && JSON.stringify(Object.keys(out)) === '["action","address","text","block","blocks","link","pages","answer"]'
  })())
ok('a malformed figure id is dropped, the act itself is kept',
  ['bad id', '../evil', '1fig', '', 'fig-6f91ec74a5e346d9.svg', 'fig-6f91ec74a5e346d9"', 'a'.repeat(33), 7, null, {}, ['fig-a']]
    .every(figure => {
      const out = readActMessage(figureEvent({ figure }), figureFrame.win)
      return out !== null && out.action === 'ext-math-figure-open' && out.address === 'thm-thm-1'
        && out.figure === undefined && !('figure' in out)
    }),
  ['bad id', '../evil', '1fig', '', 'fig-6f91ec74a5e346d9.svg', 'fig-6f91ec74a5e346d9"', 'a'.repeat(33), 7, null, {}, ['fig-a']]
    .map(figure => readActMessage(figureEvent({ figure }), figureFrame.win)))
ok('a 32-character illustration id is accepted',
  readActMessage(figureEvent({ figure: 'a'.repeat(32) }), figureFrame.win)?.figure === 'a'.repeat(32))
ok('a figure act without an address is still an extension act, and keeps its figure',
  (() => {
    const out = readActMessage({
      source: figureFrame.win,
      data: { type: BRIDGE_ACT_TYPE, action: 'ext-math-figure-open', text: '图', figure: 'fig-lone' },
    }, figureFrame.win)
    return out !== null && out.address === '' && out.figure === 'fig-lone'
  })())
offFigure()
resetAddressFrames()

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ADDRESS BRIDGE FAILED (${failures})`)
  process.exit(1)
}
console.log('address bridge ok')
