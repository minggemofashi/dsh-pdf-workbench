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
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/act-bridge
 */
import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_TEXT_MAX,
  BRIDGE_ACT_TYPE,
  bridgeFrameOfSource,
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
ok('the action whitelist holds the three 拆解 modes, the check, the walk and both legacy values',
  JSON.stringify(BRIDGE_ACT_ACTIONS) === JSON.stringify([
    'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'check', 'walk', 'simple-exercise',
  ])
  && Object.isFrozen(BRIDGE_ACT_ACTIONS),
  BRIDGE_ACT_ACTIONS)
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
ok('a valid act from the frame yields exactly action/address/text',
  act !== null && act.action === 'simple-exercise' && act.address === 'thm-1.2'
  && act.text === '设 f 在 [a,b] 上连续…' && JSON.stringify(Object.keys(act)) === '["action","address","text"]',
  act)
ok('a walk act from the frame is accepted as it was sent',
  readActMessage(actEvent(frame, { type: BRIDGE_ACT_TYPE, action: 'walk', address: 'thm-1.2', text: '定理' }), frame)?.action === 'walk')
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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ACT BRIDGE FAILED (${failures})`)
  process.exit(1)
}
console.log('act bridge ok')
