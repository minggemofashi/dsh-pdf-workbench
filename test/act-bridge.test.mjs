/**
 * N6b-3 follow-up: the 给简单题 act of the iframe address bridge.
 *
 *   node test/act-bridge.test.mjs
 *
 * Plain Node, fake windows. The Host page sends one `pdfdesk:act` message when
 * its 给简单题 button is pressed; this file pins the parent's gate without a
 * browser: the exact type and action whitelist, the source gate (per-frame
 * window or the registered-frame registry), the P4 address rule, and the
 * 1–4000-character text rule where an over-long text is cut instead of
 * refused. The act yields `{ action, address, text }` only — the chapter comes
 * from the frame the caller registered, never from the address.
 *
 * N2b/N3 (2026-12-13) adds two optional fields and a second action family: the
 * pane's own actions (`hide-block` / `restore-block` / `open-note` /
 * `open-exercise` / `generate-section`) carry an optional `block` (`blk-…`) and
 * `link` (a bare product stem), and a malformed one is dropped instead of
 * refusing the act.
 * The act yields `{ action, address, text, block, link, pages, answer }` only —
 * the chapter comes from the frame the caller registered, never from the
 * address.
 *
 * 2026-12-14 (片 B): the note page's 按例子的证明 / 检验理解 buttons are pane
 * actions (`walk` / `check`), and `answer-again` joins them with an optional
 * `answer` (`walk` / `check`) naming the family it rewrites.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/act-bridge
 */
import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_PANE_ACTIONS,
  BRIDGE_ACT_TEXT_MAX,
  BRIDGE_ACT_TYPE,
  bridgeFrameOfSource,
  exerciseTabOf,
  isBridgePaneAct,
  readActMessage,
  registerAddressFrame,
  resetAddressFrames,
} from '../src/client/features/workspace/address-bridge.js'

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

/** A fake iframe window. */
function fakeFrame() {
  return { postMessage() {} }
}

/** One act event from a window. */
function actEvent(source, data) {
  return { source, data }
}

/* ------------------------------------------------------------- protocol -- */
ok('the act type is the fixed Host string', BRIDGE_ACT_TYPE === 'pdfdesk:act', BRIDGE_ACT_TYPE)
ok('the chat whitelist holds the three 拆解 modes, both legacy values and the 习题产物 button, never the two answer buttons',
  JSON.stringify(BRIDGE_ACT_ACTIONS) === JSON.stringify([
    'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'simple-exercise', 'exercise-ask',
  ])
  && Object.isFrozen(BRIDGE_ACT_ACTIONS)
  && !BRIDGE_ACT_ACTIONS.includes('walk') && !BRIDGE_ACT_ACTIONS.includes('check'),
  BRIDGE_ACT_ACTIONS)
ok('the pane actions are their own frozen list, never a chat turn',
  JSON.stringify(BRIDGE_ACT_PANE_ACTIONS) === JSON.stringify([
    'hide-block', 'restore-block', 'open-note', 'open-exercise', 'generate-section',
    'walk', 'check', 'answer-again', 're-ocr',
  ])
  && Object.isFrozen(BRIDGE_ACT_PANE_ACTIONS)
  && BRIDGE_ACT_PANE_ACTIONS.every(action => !BRIDGE_ACT_ACTIONS.includes(action)),
  BRIDGE_ACT_PANE_ACTIONS)
ok('the two lists are told apart by one predicate',
  BRIDGE_ACT_PANE_ACTIONS.every(action => isBridgePaneAct(action))
  && BRIDGE_ACT_ACTIONS.every(action => isBridgePaneAct(action) === false)
  && isBridgePaneAct('') === false && isBridgePaneAct(null) === false && isBridgePaneAct(7) === false)
ok('the text ceiling is 4000 characters', BRIDGE_ACT_TEXT_MAX === 4000, BRIDGE_ACT_TEXT_MAX)

/* --------------------------------------------------------------- the gate -- */
const frame = fakeFrame()
const off = registerAddressFrame(frame, { kind: 'html', bookId: 'book', code: 'c04' })
const valid = actEvent(frame, {
  type: BRIDGE_ACT_TYPE,
  action: 'simple-exercise',
  address: 'thm-1.2',
  text: '设 f 在 [a,b] 上连续…',
})
const act = readActMessage(valid, frame)
ok('a valid act from the frame yields exactly action/address/text/block/link/pages/answer',
  act !== null && act.action === 'simple-exercise' && act.address === 'thm-1.2'
  && act.text === '设 f 在 [a,b] 上连续…' && JSON.stringify(Object.keys(act)) === '["action","address","text","block","link","pages","answer"]'
  && act.pages === ''
  && act.block === '' && act.link === '' && act.answer === '',
  act)
ok('a walk act from the frame is accepted, and it is a pane act now (no chat turn)',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'walk', address: 'thm-1.2', text: '定理' }), frame)?.action === 'walk'
  && isBridgePaneAct('walk') === true && BRIDGE_ACT_ACTIONS.includes('walk') === false)
// 2026-12-14 (片 D): the note page's exercise card asks for the chapter's
// exercise product. It is a chat act, and it carries the exercise group's name.
const ask = readActMessage(actEvent(frame, {
  type: BRIDGE_ACT_TYPE, action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一',
}), frame)
ok('an exercise-ask act with an address and a group name is a chat turn',
  ask !== null && ask.action === 'exercise-ask' && ask.address === 'thm-exr-1.1'
  && ask.text === '习题一' && ask.block === '' && ask.link === '' && ask.answer === '',
  ask)
ok('exercise-ask stays off the pane list, so the chat takes it',
  isBridgePaneAct('exercise-ask') === false && BRIDGE_ACT_ACTIONS.includes('exercise-ask') === true
  && BRIDGE_ACT_PANE_ACTIONS.includes('exercise-ask') === false)
ok('a walk or check act needs no 题干: the pane answers it, not the model',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'walk', address: 'thm-1.2' }), frame)?.action === 'walk'
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'check', address: 'thm-1.2' }), frame)?.action === 'check'
  && isBridgePaneAct('check') === true)
const again = readActMessage(actEvent(frame, {
  type: BRIDGE_ACT_TYPE, action: 'answer-again', address: 'thm-1.2', block: 'blk-2', answer: 'walk',
}), frame)
ok('answer-again keeps the answer family and the block it rewrites',
  again !== null && again.action === 'answer-again' && again.answer === 'walk'
  && again.block === 'blk-2' && again.text === '', again)
ok('an answer value other than walk/check is dropped, the act itself is kept',
  ['bogus', 'Walk', '', 7, null].every(answer => {
    const out = readActMessage(actEvent(frame, {
      type: BRIDGE_ACT_TYPE, action: 'answer-again', address: 'thm-1.2', block: 'blk-2', answer,
    }), frame)
    return out !== null && out.action === 'answer-again' && out.answer === ''
  }))
ok('answer-again without an answer is still accepted (the pane warns, not this gate)',
  readActMessage(actEvent(frame, {
    type: BRIDGE_ACT_TYPE, action: 'answer-again', address: 'thm-1.2', block: 'blk-2',
  }), frame)?.action === 'answer-again')
ok('the chapter never travels in the payload', act !== null && act.bookId === undefined && act.code === undefined, act)

ok('another message type is refused',
  readActMessage(actEvent(frame, { type: 'pdfdesk:open-address', address: 'a1' }), frame) === null)
ok('an unknown action is refused',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'make-harder', address: 'a1', text: 'x' }), frame) === null
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: '', address: 'a1', text: 'x' }), frame) === null)
ok('a missing or non-string action is refused',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, address: 'a1', text: 'x' }), frame) === null
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 7, address: 'a1', text: 'x' }), frame) === null)
ok('a malformed address is refused',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'bad address', text: 'x' }), frame) === null
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: '', text: 'x' }), frame) === null)
ok('a missing or non-string text is refused',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1' }), frame) === null
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: 3 }), frame) === null)
ok('an empty or blank text is refused',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: '' }), frame) === null
  && readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: '   \n' }), frame) === null)
ok('the text is trimmed',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: '  x  ' }), frame)?.text === 'x')

const long = readActMessage(actEvent(frame, {
  type: BRIDGE_ACT_TYPE,
  action: 'simple-exercise',
  address: 'a1',
  text: 'x'.repeat(5000),
}), frame)
ok('an over-long text is cut to the ceiling, not refused',
  long !== null && Array.from(long.text).length === 4000 && long.text.startsWith('xxxx'), long === null ? null : long.text.length)
ok('the cut counts characters, not UTF-16 units',
  (() => {
    const out = readActMessage(actEvent(frame, {
      type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: '😀'.repeat(4001),
    }), frame)
    return out !== null && Array.from(out.text).length === 4000 && Array.from(out.text).every(char => char === '😀')
  })())

ok('a source that is not the frame is refused',
  readActMessage(actEvent(fakeFrame(), { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: 'x' }), frame) === null
  && readActMessage(actEvent(null, { type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: 'x' }), frame) === null)
ok('an explicit null window matches nothing',
  readActMessage(valid, null) === null)
ok('null events and payloads are refused',
  readActMessage(null, frame) === null && readActMessage(actEvent(frame, null), frame) === null
  && readActMessage(actEvent(frame, 'x'), frame) === null)

/* ------------------------------------------------------ registry fallback -- */
const bare = readActMessage(valid)
ok('a registered frame is accepted when no window is handed in', bare !== null && bare.address === 'thm-1.2', bare)
const registered = bridgeFrameOfSource(frame)
ok('the registry names the frame and its chapter',
  registered !== null && registered.kind === 'html' && registered.bookId === 'book' && registered.code === 'c04',
  registered)
ok('an unregistered source is refused when no window is handed in',
  readActMessage(actEvent(fakeFrame(), {
    type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'a1', text: 'x',
  })) === null)
off()
ok('an unregistered (unmounted) frame is refused after its disposer runs',
  readActMessage(valid) === null && bridgeFrameOfSource(frame) === null)
resetAddressFrames()

const note = fakeFrame()
registerAddressFrame(note, { kind: 'note', bookId: 'book', code: 'c05' })
ok('a note frame is accepted too (the single column hears its stage)',
  readActMessage(actEvent(note, {
    type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 's-1.1', text: '定理',
  }))?.address === 's-1.1')
resetAddressFrames()

/* ----------------------------------------- N2b/N3: block, link, pane acts -- */
const paneFrame = fakeFrame()
registerAddressFrame(paneFrame, { kind: 'note', bookId: 'book', code: 'c06' })
const paneAct = data => readActMessage(
  actEvent(paneFrame, { type: BRIDGE_ACT_TYPE, address: 's-1.1', text: '', ...data }),
  paneFrame,
)

ok('the pane actions are taken without 题干 text (they ask nothing of the model)',
  BRIDGE_ACT_PANE_ACTIONS.every(action => paneAct({ action })?.action === action),
  BRIDGE_ACT_PANE_ACTIONS.map(action => paneAct({ action })))
ok('that includes the three answer buttons, which the pane handles itself',
  ['walk', 'check', 'answer-again'].every(action => paneAct({ action })?.action === action
    && isBridgePaneAct(action) === true))
ok('generate-section carries the section address it names',
  paneAct({ action: 'generate-section', address: 's-4.1' })?.address === 's-4.1'
  && paneAct({ action: 'generate-section', address: 's-p3-1' })?.address === 's-p3-1')
ok('generate-section never becomes a chat turn, and a bad address is refused',
  BRIDGE_ACT_ACTIONS.includes('generate-section') === false
  && paneAct({ action: 'generate-section', address: '' }) === null
  && paneAct({ action: 'generate-section', address: '§4.1' }) === null
  && paneAct({ action: 'generate-section', address: 'bad address' }) === null)
ok('a chat action without text is still refused',
  paneAct({ action: 'simple-exercise', text: '  ' }) === null
  && paneAct({ action: 'simple-exercise', text: '' }) === null
  && paneAct({ action: 'scaffold-auto', text: '' }) === null)
// 2026-12-13: the note page that explains an unusable OCR has no address space
// at all, so its one button names pages instead of an address.
ok('re-ocr is taken from a page with no address, carrying its page list',
  paneAct({ action: 're-ocr', address: undefined, pages: '39' })?.pages === '39'
  && paneAct({ action: 're-ocr', address: undefined, pages: '39,40' })?.address === '')
ok('re-ocr without a usable page list is refused',
  paneAct({ action: 're-ocr', address: undefined }) === null
  && paneAct({ action: 're-ocr', address: undefined, pages: '' }) === null
  && paneAct({ action: 're-ocr', address: undefined, pages: 'x' }) === null
  && paneAct({ action: 're-ocr', address: undefined, pages: '39,,40' }) === null
  && paneAct({ action: 're-ocr', address: 's-1.1', pages: '' })?.address === 's-1.1')
ok('re-ocr is never a chat turn', BRIDGE_ACT_ACTIONS.includes('re-ocr') === false)
ok('the two note-page answer buttons are never chat turns either',
  BRIDGE_ACT_ACTIONS.includes('walk') === false && BRIDGE_ACT_ACTIONS.includes('check') === false
  && BRIDGE_ACT_ACTIONS.includes('answer-again') === false)
ok('hide/restore carry the block id they name',
  paneAct({ action: 'hide-block', block: 'blk-1a2b3c' })?.block === 'blk-1a2b3c'
  && paneAct({ action: 'restore-block', block: 'blk-9' })?.block === 'blk-9')
ok('a malformed block id is dropped, the act itself is kept',
  ['blk-', 'blk_1', 'block-1', `blk-${'a'.repeat(41)}`, '', 'blk-1 2'].every(block => {
    const out = paneAct({ action: 'hide-block', block })
    return out !== null && out.action === 'hide-block' && out.block === ''
  })
  && paneAct({ action: 'hide-block', block: 7 })?.block === ''
  && paneAct({ action: 'hide-block', block: { id: 'blk-1' } })?.block === '')
ok('open-exercise carries the product stem it names',
  paneAct({ action: 'open-exercise', link: '第二章习题2' })?.link === '第二章习题2'
  && paneAct({ action: 'open-exercise', link: 'a.md' })?.link === 'a.md')
ok('a malformed stem is dropped, the act itself is kept',
  ['', 'a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a|b', 'x'.repeat(161)].every(link => {
    const out = paneAct({ action: 'open-exercise', link })
    return out !== null && out.action === 'open-exercise' && out.link === ''
  })
  && paneAct({ action: 'open-exercise', link: 7 })?.link === ''
  && paneAct({ action: 'open-exercise', link: null })?.link === '')
ok('a chat action may carry a stem too (an exercise page starts the turn)',
  paneAct({ action: 'scaffold-auto', text: '题干', link: 'ex-1' })?.link === 'ex-1')
ok('the link does not replace the address gate',
  paneAct({ action: 'hide-block', address: '', block: 'blk-1' }) === null
  && paneAct({ action: 'open-exercise', address: 'bad address', link: 'ex-1' }) === null)
resetAddressFrames()

/* ------------------------------------ N2b/N3: the stem back to its page --- */
const products = [
  { name: 'b.html', kind: 'html' },
  { name: 'a.html', kind: 'html' },
  { name: 'c.pdf', kind: 'note' },
]
ok('the stem names the produced page the html tab draws',
  JSON.stringify(exerciseTabOf(products, 'a')) === JSON.stringify({ kind: 'html', name: 'a.html' })
  && JSON.stringify(exerciseTabOf(products, 'b')) === JSON.stringify({ kind: 'html', name: 'b.html' }))
ok('a PDF-only product has no page to open',
  exerciseTabOf(products, 'c') === null)
ok('an unknown stem, an empty link or no listing is null',
  exerciseTabOf(products, 'zzz') === null && exerciseTabOf(products, '') === null
  && exerciseTabOf(products, 7) === null && exerciseTabOf(null, 'a') === null
  && exerciseTabOf(undefined, 'a') === null && exerciseTabOf('a.html', 'a') === null)
ok('the folded product name is what the search compares, not the raw file',
  JSON.stringify(exerciseTabOf([{ name: 'a.html', kind: 'html' }], 'a')) === JSON.stringify({ kind: 'html', name: 'a.html' })
  && exerciseTabOf([{ name: 'a.html', kind: 'html' }], 'a.html') === null)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ACT BRIDGE FAILED (${failures})`)
  process.exit(1)
}
console.log('act bridge ok')
