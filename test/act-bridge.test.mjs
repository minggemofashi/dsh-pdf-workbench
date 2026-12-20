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
 * 2026-12-14 (片 E): a quiz block's 提交 is its own message
 * (`BRIDGE_QUIZ_TYPE`), read by `readQuizMessage` under the same registered-
 * frame gate: a `blk-…` block, 1–20 whole answers 0–9, and the optional P4
 * address of the card the block sits on. `quiz-answer` names the action family
 * in the pane list, never the chat list.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/act-bridge
 */
import { readFileSync } from 'node:fs'

import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_PANE_ACTIONS,
  BRIDGE_ACT_TEXT_MAX,
  BRIDGE_ACT_TYPE,
  BRIDGE_QUIZ_TYPE,
  bridgeFrameOfSource,
  exerciseTabOf,
  isBridgeExtensionAct,
  isBridgePaneAct,
  readActMessage,
  readQuizMessage,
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
    'hide-block', 'restore-block', 'hide-example-group', 'restore-example-group',
    'open-note', 'open-exercise', 'generate-section',
  'walk', 'check', 'answer-again', 're-ocr', 'quiz-answer', 'allow-ocr', 'open-note-prep', 'open-chat',
    // 2026-12-14 (T-111): the exercise circle opens the 习题 picker; the press
    // itself asks nothing of the model.
    'exercise-solve',
    // 2026-12-15: the note card's 重载 button — one direct Host call, never a
    // chat turn.
    'reload-card',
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
ok('a valid act from the frame yields exactly action/address/text/block/blocks/link/pages/answer',
  act !== null && act.action === 'simple-exercise' && act.address === 'thm-1.2'
  && act.text === '设 f 在 [a,b] 上连续…' && JSON.stringify(Object.keys(act)) === '["action","address","text","block","blocks","link","pages","answer"]'
  && act.pages === ''
  && act.block === '' && act.blocks === '' && act.link === '' && act.answer === '',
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
ok('exercise-ask stays off the pane list; the page layer opens the picker for it',
  isBridgePaneAct('exercise-ask') === false && BRIDGE_ACT_ACTIONS.includes('exercise-ask') === true
  && BRIDGE_ACT_PANE_ACTIONS.includes('exercise-ask') === false)
ok('a scoped exercise-ask act carries the run it is about',
  (() => {
    const out = readActMessage(actEvent(frame, {
      type: BRIDGE_ACT_TYPE, action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一',
      exercises: 'thm-exr-1.1,thm-exr-1.2',
    }), frame)
    return out !== null && out.exercises === 'thm-exr-1.1,thm-exr-1.2'
      && out.text === '习题一' && out.action === 'exercise-ask'
  })())
ok('an act without a run keeps exactly the old shape',
  (() => {
    const out = readActMessage(actEvent(frame, {
      type: BRIDGE_ACT_TYPE, action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一',
    }), frame)
    return out !== null && out.exercises === undefined
      && JSON.stringify(Object.keys(out)) === '["action","address","text","block","blocks","link","pages","answer"]'
  })())
ok('a malformed or over-long run is dropped and the act kept',
  ['bad address', 'thm-exr-1.1,,thm-exr-1.2', Array.from({ length: 61 }, (_, index) => `thm-exr-${index}`).join(',')]
    .every(exercises => {
      const out = readActMessage(actEvent(frame, {
        type: BRIDGE_ACT_TYPE, action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一', exercises,
      }), frame)
      return out !== null && out.action === 'exercise-ask' && out.exercises === undefined
    }))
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
// 2026-12-15: 「仍然用当前 OCR 生成笔记」 is the blocked note page's explicit
// override. It names the chapter, not pages, so it is the one pane act that
// needs neither an address nor a page list — and the exemption is its alone.
ok('allow-ocr is a pane act accepted with no address and no page list',
  isBridgePaneAct('allow-ocr') === true && BRIDGE_ACT_ACTIONS.includes('allow-ocr') === false
  && paneAct({ action: 'allow-ocr', address: undefined })?.action === 'allow-ocr')
ok('allow-ocr does not make other address-less, page-less actions valid',
  paneAct({ action: 'generate-section', address: undefined }) === null
  && paneAct({ action: 're-ocr', address: undefined }) === null
  && paneAct({ action: 'open-note', address: undefined }) === null)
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
// 2026-12-14 (片 I): an example's group title line prunes the whole group, so it
// names every block id in one comma-separated `blocks` field instead of a single
// `block`. The list is validated like `pages` — a bad one is dropped to '', never
// the whole act — and both actions stay off the chat list.
const fiftyBlocks = Array.from({ length: 50 }, (_, index) => `blk-${index + 1}`)
ok('the two group actions are pane actions, never chat turns',
  ['hide-example-group', 'restore-example-group'].every(action =>
    BRIDGE_ACT_PANE_ACTIONS.includes(action) === true
    && BRIDGE_ACT_ACTIONS.includes(action) === false
    && isBridgePaneAct(action) === true))
ok('a group act keeps the card address and names no single block',
  paneAct({ action: 'hide-example-group', blocks: 'blk-1,blk-2' })?.address === 's-1.1'
  && paneAct({ action: 'hide-example-group', blocks: 'blk-1,blk-2' })?.block === '')
ok('the block list is kept exactly as the page wrote it',
  paneAct({ action: 'hide-example-group', blocks: 'blk-1,blk-2' })?.blocks === 'blk-1,blk-2'
  && paneAct({ action: 'restore-example-group', blocks: 'blk-10' })?.blocks === 'blk-10'
  && paneAct({ action: 'hide-example-group', blocks: fiftyBlocks.join(',') })?.blocks === fiftyBlocks.join(','))
ok('a malformed block list is dropped to empty, the act itself is kept',
  ['', 'blk-1,', ',blk-1', 'blk-1,,blk-2', 'block-1', 'blk bad!', 'blk-1 blk-2', 7, null].every(blocks => {
    const out = paneAct({ action: 'hide-example-group', blocks })
    return out !== null && out.action === 'hide-example-group' && out.blocks === ''
  }))
ok('a block list over the 50-id ceiling is dropped too',
  paneAct({ action: 'hide-example-group', blocks: fiftyBlocks.concat('blk-51').join(',') })?.blocks === '')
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

/* ------------------------------------- 片 E: the quiz answer sheet (12-14) -- */
// A quiz block's 提交 is not an act: the page sends one `pdfdesk:quiz` message
// carrying the block, the chosen option per question and the address of the
// card the block sits on. The pane writes it onto the block; nothing is asked
// of the model, so it never becomes a chat turn.
ok('the quiz type is the fixed Host string', BRIDGE_QUIZ_TYPE === 'pdfdesk:quiz', BRIDGE_QUIZ_TYPE)
const quizFrame = fakeFrame()
registerAddressFrame(quizFrame, { kind: 'note', bookId: 'book', code: 'c07' })
const quizEvent = data => actEvent(quizFrame, { type: BRIDGE_QUIZ_TYPE, ...data })
const sheet = readQuizMessage(quizEvent({ block: 'blk-quiz-1', answers: [2, 0], address: 'thm-1.1' }), quizFrame)
ok('a valid quiz sheet yields exactly block/answers/address',
  sheet !== null && sheet.block === 'blk-quiz-1'
  && JSON.stringify(sheet.answers) === JSON.stringify([2, 0])
  && sheet.address === 'thm-1.1'
  && JSON.stringify(Object.keys(sheet)) === '["block","answers","address"]', sheet)
ok('the sheet carries a copy of the answers, not the message array',
  (() => {
    const raw = [1, 3]
    const out = readQuizMessage(quizEvent({ block: 'blk-quiz-1', answers: raw, address: 'thm-1.1' }), quizFrame)
    return out !== null && out.answers !== raw && JSON.stringify(out.answers) === JSON.stringify(raw)
  })())
ok('the card address is optional: a block outside an addressed card still submits',
  readQuizMessage(quizEvent({ block: 'blk-quiz-1', answers: [0] }), quizFrame)?.address === ''
  && readQuizMessage(quizEvent({ block: 'blk-quiz-1', answers: [0], address: 'bad address' }), quizFrame)?.address === ''
  && readQuizMessage(quizEvent({ block: 'blk-quiz-1', answers: [0], address: 7 }), quizFrame)?.address === '')
ok('a malformed block id refuses the whole sheet',
  ['blk-', 'block-1', 'blk_1', `blk-${'a'.repeat(41)}`, 'blk-1 2', ''].every(block => {
    return readQuizMessage(quizEvent({ block, answers: [0], address: 'thm-1.1' }), quizFrame) === null
  })
  && readQuizMessage(quizEvent({ answers: [0], address: 'thm-1.1' }), quizFrame) === null
  && readQuizMessage(quizEvent({ block: 7, answers: [0], address: 'thm-1.1' }), quizFrame) === null)
ok('a bad answer sheet refuses the whole sheet',
  [[], [10], [0, 10], [-1], [1.5], ['2'], [null], Array.from({ length: 21 }, () => 0), '20', null]
    .every(answers => readQuizMessage(quizEvent({ block: 'blk-1', answers, address: 'thm-1.1' }), quizFrame) === null)
  && readQuizMessage(quizEvent({ block: 'blk-1', address: 'thm-1.1' }), quizFrame) === null)
ok('the sheet accepts the whole 0–9 range and the 20-answer ceiling',
  readQuizMessage(quizEvent({ block: 'blk-1', answers: [0, 9], address: 'thm-1.1' }), quizFrame) !== null
  && readQuizMessage(quizEvent({ block: 'blk-1', answers: Array.from({ length: 20 }, () => 3), address: 'thm-1.1' }), quizFrame) !== null)
ok('another type, a null event or a null window is refused',
  readQuizMessage(actEvent(quizFrame, { type: BRIDGE_ACT_TYPE, action: 'walk', address: 'thm-1.1', text: 'x' }), quizFrame) === null
  && readQuizMessage(null, quizFrame) === null
  && readQuizMessage(actEvent(quizFrame, null), quizFrame) === null
  && readQuizMessage(quizEvent({ block: 'blk-1', answers: [0] }), null) === null)
ok('a quiz sheet from a source that is not the frame is refused',
  readQuizMessage(actEvent(fakeFrame(), {
    type: BRIDGE_QUIZ_TYPE, block: 'blk-1', answers: [0], address: 'thm-1.1',
  }), quizFrame) === null)
ok('a registered frame is accepted when no window is handed in, an unregistered one is not',
  readQuizMessage(quizEvent({ block: 'blk-1', answers: [0], address: 'thm-1.1' }))?.block === 'blk-1'
  && readQuizMessage(actEvent(fakeFrame(), {
    type: BRIDGE_QUIZ_TYPE, block: 'blk-1', answers: [0], address: 'thm-1.1',
  })) === null)
ok('quiz-answer is a pane action, never a chat turn',
  BRIDGE_ACT_PANE_ACTIONS.includes('quiz-answer') === true
  && BRIDGE_ACT_ACTIONS.includes('quiz-answer') === false
  && isBridgePaneAct('quiz-answer') === true)
resetAddressFrames()

/* ------------------------- the figure card's open act (2026-12-15) -------- */
// A companion illustration's figure card is the `ext-math-figure-open` action;
// the message carries the illustration id as `figure`. The gate keeps a valid
// id, drops an invalid one without losing the act, and the reader pane turns the
// act's `figure` into the extension event's `figureId` for the overlay bundle.
{
  const figureFrame = fakeFrame()
  const offFigure = registerAddressFrame(figureFrame, { kind: 'note', bookId: 'book', code: 'c17' })
  const figureAct = readActMessage(actEvent(figureFrame, {
    type: BRIDGE_ACT_TYPE,
    action: 'ext-math-figure-open',
    address: 'thm-thm-1',
    text: '矩形上连续函数的含参积分连续性',
    figure: 'fig-6f91ec74a5e346d9',
  }), figureFrame)
  ok('the figure-open extension action is accepted and keeps its figure id',
    isBridgeExtensionAct('ext-math-figure-open') === true && figureAct !== null
    && figureAct.action === 'ext-math-figure-open' && figureAct.address === 'thm-thm-1'
    && figureAct.figure === 'fig-6f91ec74a5e346d9' && figureAct.text === '矩形上连续函数的含参积分连续性',
    figureAct)
  ok('an extension act without a figure gains no figure key',
    (() => {
      const out = readActMessage(actEvent(figureFrame, {
        type: BRIDGE_ACT_TYPE, action: 'ext-math-figure-open', address: 'thm-thm-1', text: '图',
      }), figureFrame)
      return out !== null && out.figure === undefined && !('figure' in out)
    })())
  ok('a malformed figure is dropped and the figure-open act is still delivered',
    ['../fig', 'fig-6f91ec74a5e346d9.svg', 'bad id', '', 7].every(figure => {
      const out = readActMessage(actEvent(figureFrame, {
        type: BRIDGE_ACT_TYPE, action: 'ext-math-figure-open', address: 'thm-thm-1', text: '图', figure,
      }), figureFrame)
      return out !== null && out.action === 'ext-math-figure-open' && !('figure' in out)
    }))
  offFigure()
  resetAddressFrames()

  // The pane's own mapping: the extension branch announces the same five fields
  // plus `figureId`, read from the act's optional `figure`. Plain Node cannot run
  // the React effect, so the branch is pinned at the source seam the other
  // dispatch tests use.
  const readerSource = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
  const start = readerSource.indexOf('if (isBridgeExtensionAct(action)) {')
  const end = start < 0 ? -1 : readerSource.indexOf('return true', start)
  const branch = start < 0 || end < 0 ? '' : readerSource.slice(start, end)
  ok('the reader extension branch turns the act figure into the event detail figureId',
    branch.includes('new CustomEvent(EXTENSION_ACTION_EVENT') && branch.includes('detail: {')
    && branch.includes("figureId: typeof payload.figure === 'string' ? payload.figure : ''")
    && branch.includes('action,') && branch.includes('bookId,') && branch.includes('code,')
    && branch.includes('address,') && branch.includes("text: typeof payload.text === 'string' ? payload.text : ''"),
    branch)
  ok('the extension detail still carries the five original fields',
    JSON.stringify([...branch.matchAll(/^\s{16}(\w+)[,:]/gmu)].map(match => match[1])) ===
      JSON.stringify(['action', 'bookId', 'code', 'address', 'text', 'figureId']),
    branch)
}

/* ------------------- canonical scaffold section / regenerate tokens -- */
{
  resetAddressFrames()
  const frameAgain = fakeFrame()
  const offAgain = registerAddressFrame(frameAgain, { kind: 'html', bookId: 'book', code: 'c17' })
  const scaffold = readActMessage(actEvent(frameAgain, {
    type: BRIDGE_ACT_TYPE, action: 'scaffold-steps', address: 'thm-exr-1-s3',
    text: '题干', section: 's-3', regenerate: true,
  }), frameAgain)
  ok('a scaffold act carries its canonical section and regenerate intent',
    scaffold !== null && scaffold.action === 'scaffold-steps' && scaffold.section === 's-3'
    && scaffold.regenerate === true, scaffold)
  const plainScaffold = readActMessage(actEvent(frameAgain, {
    type: BRIDGE_ACT_TYPE, action: 'scaffold-same', address: 'thm-exr-1', text: '题干',
  }), frameAgain)
  ok('a plain scaffold act keeps its old key shape (no section/regenerate keys)',
    plainScaffold !== null && !('section' in plainScaffold) && !('regenerate' in plainScaffold),
    plainScaffold)
  const badSection = readActMessage(actEvent(frameAgain, {
    type: BRIDGE_ACT_TYPE, action: 'scaffold-steps', address: 'thm-exr-1', text: '题干',
    section: '../escape', regenerate: 'yes',
  }), frameAgain)
  ok('a malformed section/regenerate token is dropped without refusing the scaffold act',
    badSection !== null && !('section' in badSection) && !('regenerate' in badSection), badSection)
  offAgain()
  resetAddressFrames()
}

/* ---------------------- homework scaffold marker (H52) --------------- */
{
  resetAddressFrames()
  const frameHomework = fakeFrame()
  const offHomework = registerAddressFrame(frameHomework, { kind: 'html', bookId: 'book', code: 'c19' })
  const hwAddress = 'hw-0123456789abcdef'
  const homeworkAct = readActMessage(actEvent(frameHomework, {
    type: BRIDGE_ACT_TYPE, action: 'scaffold-same', address: hwAddress, text: '题干',
    homework: true, regenerate: true,
  }), frameHomework)
  ok('a homework scaffold act carries homework:true with its hw-… address',
    homeworkAct !== null && homeworkAct.homework === true && homeworkAct.address === hwAddress
    && homeworkAct.regenerate === true, homeworkAct)
  const nonBooleanHomework = readActMessage(actEvent(frameHomework, {
    type: BRIDGE_ACT_TYPE, action: 'scaffold-steps', address: hwAddress, text: '题干', homework: 'yes',
  }), frameHomework)
  ok('only the literal homework:true survives and a plain scaffold act keeps its old key shape',
    nonBooleanHomework !== null && !('homework' in nonBooleanHomework), nonBooleanHomework)
  const askHomework = readActMessage(actEvent(frameHomework, {
    type: BRIDGE_ACT_TYPE, action: 'ask-ai', address: hwAddress, prompt: '请只读这道题。', homework: true,
  }), frameHomework)
  ok('an ask-ai act keeps its existing shape on an hw-… address (no homework key)',
    askHomework !== null && askHomework.action === 'ask-ai' && askHomework.address === hwAddress
    && askHomework.prompt === '请只读这道题。' && !('homework' in askHomework), askHomework)
  offHomework()
  resetAddressFrames()
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ACT BRIDGE FAILED (${failures})`)
  process.exit(1)
}
console.log('act bridge ok')
