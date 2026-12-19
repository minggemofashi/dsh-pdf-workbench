/**
 * F2: the textbook question page's read-only 「问 AI 这道题」 (ask-ai act).
 *
 *   node test/textbook-ask.test.mjs
 *
 * The legacy per-section question page posts one `pdfdesk:act` with
 * `action:'ask-ai'` and — unlike every chat act before it — no `text`: the
 * question lives in `prompt` with a visible `label`. ArtifactHtmlStage tags the
 * act with its bookId/code after the bridge accepts it.
 * Pinned here without a browser:
 *
 *   1. the legacy bank page's own literal message shape (source seam),
 *      including the absence of `text`, bookId/code and any answer text;
 *   2. `readActMessage` accepts exactly that shape (P4 address, non-empty
 *      bookId/code, non-blank prompt cut to 4000, label cut to 40, whitelisted
 *      source, a fresh three-key ref or null) and refuses bad variants; every
 *      old act keeps its exact key list and values, and unknown actions stay
 *      refused;
 *   3. low-level legacy queue/request helpers still retain their frozen shape
 *      tests, but the runtime auto-turn gate excludes ask-ai;
 *   4. `askQuoteFromAct` + existing `addQuoteToChat` now produce an unsent
 *      generic quote attachment from the same raw message; the reader dispatch
 *      intercepts ask-ai into that path and never queues or sends a turn.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/textbook-ask
 */
import { readFileSync } from 'node:fs'

import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_ASK_ACTION,
  BRIDGE_ACT_ASK_ID_MAX,
  BRIDGE_ACT_ASK_LABEL_MAX,
  BRIDGE_ACT_ASK_PROMPT_MAX,
  BRIDGE_ACT_ASK_SOURCES,
  BRIDGE_ACT_TYPE,
  askQuoteFromAct,
  bridgeActAskLabel,
  bridgeActAskPrompt,
  bridgeActAskRef,
  bridgeActAskSource,
  isBridgeExtensionAct,
  isBridgePaneAct,
  readActMessage,
  registerAddressFrame,
  resetAddressFrames,
} from '../src/client/features/workspace/address-bridge.js'
import {
  chatActSignature,
  clearChatActs,
  peekChatAct,
  queueChatAct,
  takeChatAct,
} from '../src/client/features/chat/act-queue.js'
import {
  hideInjectedUserMessage,
  htmlActKindOf,
  htmlActionInChapter,
  htmlActRequest,
  injectedRequestLabel,
} from '../src/client/features/chat/pane.js'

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

const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
const queueText = readFileSync(new URL('../src/client/features/chat/act-queue.js', import.meta.url), 'utf8')
const splitText = readFileSync(new URL('../src/client/features/workspace/split.js', import.meta.url), 'utf8')
const paneReaderText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
const bankText = readFileSync(new URL('../src/host/exercise-bank-assets.js', import.meta.url), 'utf8')
const bankPageText = readFileSync(new URL('../src/host/exercise-bank.js', import.meta.url), 'utf8')

/** One fake iframe window. */
function fakeFrame() {
  return { postMessage() {} }
}

/** One act event from a window. */
function actEvent(source, data) {
  return { source, data }
}

/* ------------------------------- 0. the legacy bank's literal message ------- */
const askAt = bankText.indexOf('function askAiAbout(question)')
const askEnd = askAt < 0 ? -1 : bankText.indexOf('function requestScaffold(', askAt)
const askBlock = askAt < 0 || askEnd < 0 ? '' : bankText.slice(askAt, askEnd)
ok('the legacy bank page still has the askAiAbout message block', askBlock !== '')
ok('the legacy bank posts the frozen ask-ai shape (type/action/address/label/prompt)',
  askBlock.includes("type: 'pdfdesk:act', action: 'ask-ai', address: question.address")
  && askBlock.includes("label: '问 AI 这道题'")
  && askBlock.includes('prompt: prompt')
  && askBlock.includes('}, \'*\');'),
  askBlock.slice(0, 500))
ok('the legacy bank ask message has no text/source/bookId/code/ref (the stage adds the chapter, the prompt carries the question)',
  askBlock !== '' && !/\b(?:text|source|bookId|code|ref)\s*:/u.test(askBlock), askBlock)
ok('the legacy bank prompt is built from the current statement and title only, never the answer',
  askBlock.includes("var statement = String(question.actText || '').trim()")
  && askBlock.includes("var title = String(question.title || '').trim()")
  && !askBlock.includes('data-bank-answer') && !askBlock.includes('.answer')
  && !askBlock.includes('solution'),
  askBlock)
ok('the legacy bank ask button is in the single-question action bar and click is wired',
  bankPageText.includes('class="bank-cta bank-askai" data-bank-ask-ai>问 AI 这道题</button>')
  && bankPageText.includes('data-bank-reveal aria-expanded="false">显示解答</button>')
  && bankText.includes("if (target.closest('[data-bank-ask-ai]') !== null) {")
  && bankText.includes('askAiAbout(currentQuestion());'))
ok('the legacy bank label fits the bridge whitelist and bounds; stale source is omitted',
  BRIDGE_ACT_ASK_SOURCES.includes('textbook-exercise')
  && Array.from('问 AI 这道题').length <= BRIDGE_ACT_ASK_LABEL_MAX
  && BRIDGE_ACT_ASK_ACTION === 'ask-ai' && BRIDGE_ACT_ASK_PROMPT_MAX === 4000
  && BRIDGE_ACT_ASK_LABEL_MAX === 40 && BRIDGE_ACT_ASK_ID_MAX === 200
  && Object.isFrozen(BRIDGE_ACT_ASK_SOURCES))

/* ----------------------- 1. readActMessage: tagged legacy ask accepted ------ */
const askPrompt = '请只读下面这道课本习题，帮我理解题意和解题思路；先不要给完整答案，除非我明确要求。\n\n'
  + '习题二 第 3 题：\n设 $f$ 在 $[a,b]$ 上连续，证明 $f$ 有界。'
const rawAsk = {
  type: BRIDGE_ACT_TYPE,
  action: 'ask-ai',
  source: 'textbook-exercise',
  address: 'thm-exr-3-s2',
  bookId: 'book',
  code: 'c02',
  label: '问 AI 这道题',
  prompt: askPrompt,
  ref: { bookId: 'book', code: 'c02', address: 'thm-exr-3-s2' },
}
ok('the stage-tagged legacy fixture names type plus the eight bridge fields',
  JSON.stringify(Object.keys(rawAsk)) === JSON.stringify([
    'type', 'action', 'source', 'address', 'bookId', 'code', 'label', 'prompt', 'ref',
  ]), Object.keys(rawAsk))

const askFrame = fakeFrame()
const offAsk = registerAddressFrame(askFrame, { kind: 'html', bookId: 'book', code: 'c02' })
const ask = readActMessage(actEvent(askFrame, rawAsk), askFrame)
ok('readActMessage accepts the stage-tagged legacy ask-ai shape without any text',
  ask !== null && ask.action === 'ask-ai' && ask.address === 'thm-exr-3-s2' && ask.text === '', ask)
ok('the ask-ai act carries exactly the old core keys plus its four own fields',
  ask !== null && JSON.stringify(Object.keys(ask)) === JSON.stringify([
    'action', 'address', 'text', 'block', 'blocks', 'link', 'pages', 'answer',
    'source', 'label', 'prompt', 'ref',
  ]), ask === null ? null : Object.keys(ask))
ok('prompt, label, source and ref pass through unchanged',
  ask !== null && ask.prompt === askPrompt && ask.label === '问 AI 这道题'
  && ask.source === 'textbook-exercise' && JSON.stringify(ask.ref) === JSON.stringify(rawAsk.ref), ask)
ok('the chapter stays out of the act (it comes from the frame, never the message)',
  ask !== null && ask.bookId === undefined && ask.code === undefined && !('bookId' in ask) && !('code' in ask))
const legacyTagged = readActMessage(actEvent(askFrame, {
  type: BRIDGE_ACT_TYPE, action: 'ask-ai', address: 'thm-exr-1',
  bookId: 'book', code: 'c02', label: '问 AI 这道题', prompt: askPrompt,
}), askFrame)
ok('the legacy bank raw message passes once ArtifactHtmlStage tags its bookId/code',
  legacyTagged !== null && legacyTagged.action === 'ask-ai' && legacyTagged.address === 'thm-exr-1'
  && legacyTagged.prompt === askPrompt && legacyTagged.label === '问 AI 这道题'
  && legacyTagged.text === '' && legacyTagged.source === '' && legacyTagged.ref === null
  && !('bookId' in legacyTagged) && !('code' in legacyTagged), legacyTagged)
const legacyBare = readActMessage(actEvent(askFrame, {
  type: BRIDGE_ACT_TYPE, action: 'ask-ai', address: 'thm-exr-1',
  label: '问 AI 这道题', prompt: askPrompt,
}), askFrame)
ok('the actual legacy bank raw message (no bookId/code at all) is accepted from its registered frame and inherits its chapter identity',
  legacyBare !== null && legacyBare.action === 'ask-ai' && legacyBare.address === 'thm-exr-1'
  && legacyBare.prompt === askPrompt && legacyBare.label === '问 AI 这道题'
  && legacyBare.source === '' && legacyBare.ref === null && !('bookId' in legacyBare) && !('code' in legacyBare),
  legacyBare)
ok('ask-ai is neither a bridge chat-list action nor a pane action',
  isBridgePaneAct('ask-ai') === false && BRIDGE_ACT_ACTIONS.includes('ask-ai') === false
  && isBridgeExtensionAct('ask-ai') === false)
ok('the frozen bridge chat list is unchanged by ask-ai',
  JSON.stringify(BRIDGE_ACT_ACTIONS) === JSON.stringify([
    'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'simple-exercise', 'exercise-ask',
  ]), BRIDGE_ACT_ACTIONS)

/* ----------------------- 2. old acts keep their exact key list and values --- */
const old = readActMessage(actEvent(askFrame, {
  type: BRIDGE_ACT_TYPE, action: 'simple-exercise', address: 'thm-1.2', text: '设 f 连续。',
}), askFrame)
ok('a legacy chat act keeps exactly its old eight keys and values',
  old !== null && JSON.stringify(Object.keys(old)) === JSON.stringify([
    'action', 'address', 'text', 'block', 'blocks', 'link', 'pages', 'answer',
  ]) && old.text === '设 f 连续。' && old.address === 'thm-1.2' && old.pages === '' && old.answer === '',
  old)
ok('no ask-ai key leaks onto a legacy act',
  old !== null && !('source' in old) && !('label' in old) && !('prompt' in old) && !('ref' in old))
const ignoredAskFields = readActMessage(actEvent(askFrame, {
  ...rawAsk, action: 'scaffold-auto', text: '题干', prompt: '不该透传', label: 'x', source: 'textbook-exercise',
}), askFrame)
ok('ask-only fields are never carried by another action (even if a message sends them)',
  ignoredAskFields !== null && !('prompt' in ignoredAskFields) && !('label' in ignoredAskFields)
  && !('source' in ignoredAskFields) && !('ref' in ignoredAskFields)
  && JSON.stringify(Object.keys(ignoredAskFields)) === JSON.stringify([
    'action', 'address', 'text', 'block', 'blocks', 'link', 'pages', 'answer',
  ]), ignoredAskFields === null ? null : Object.keys(ignoredAskFields))

/* ----------------------------------- 3. ask-ai validation / bounds --------- */
const askWith = patch => readActMessage(actEvent(askFrame, { ...rawAsk, ...patch }), askFrame)
ok('an ask-ai act with a malformed or missing address is refused',
  ['', 'bad address', 'thm exr 1', 'x'.repeat(201), 7, null]
    .every(address => askWith({ address }) === null))
ok('a registered frame may omit bookId/code (legacy raw), but an explicit malformed id is still refused',
  [undefined, '', null].every(bookId => askWith({ bookId }) !== null)
  && [undefined, '', null].every(code => askWith({ code }) !== null)
  && ['   ', 7, {}, [], 'x'.repeat(BRIDGE_ACT_ASK_ID_MAX + 1)].every(bookId => askWith({ bookId }) === null)
  && ['   ', 7, {}, [], 'c'.repeat(BRIDGE_ACT_ASK_ID_MAX + 1)].every(code => askWith({ code }) === null))
ok('an unregistered frame can never borrow ask-ai chapter identity when the raw message omits it',
  readActMessage(actEvent(fakeFrame(), {
    type: BRIDGE_ACT_TYPE, action: 'ask-ai', address: 'thm-exr-1', label: '问 AI 这道题', prompt: askPrompt,
  }), undefined) === null)
const quoteFromAsk = askQuoteFromAct(legacyBare)
ok('ask-ai is converted to a generic quote selection: address retained, instruction line removed from the visible label text',
  quoteFromAsk !== null && quoteFromAsk.address === 'thm-exr-1'
  && quoteFromAsk.text.startsWith('习题二 第 3 题：') && quoteFromAsk.text.includes('设 $f$ 在 $[a,b]$ 上连续')
  && !quoteFromAsk.text.includes('请只读下面这道课本习题')
  && askQuoteFromAct({ ...legacyBare, action: 'exercise-solve' }) === null
  && askQuoteFromAct({ ...legacyBare, address: 'bad address' }) === null
  && askQuoteFromAct({ ...legacyBare, prompt: '   ' }) === null, quoteFromAsk)
ok('an ask-ai act with a missing, non-string or blank prompt is refused',
  [undefined, '', '  \n\t ', 7, null, {}, []].every(prompt => askWith({ prompt }) === null))
ok('an ask-ai act with too long a bookId/code is refused',
  askWith({ bookId: 'b'.repeat(BRIDGE_ACT_ASK_ID_MAX + 1) }) === null
  && askWith({ code: 'c'.repeat(BRIDGE_ACT_ASK_ID_MAX + 1) }) === null
  && askWith({ bookId: 'b'.repeat(BRIDGE_ACT_ASK_ID_MAX) }) !== null)
ok('only the ask-ai action is exempted; look-alike and unlisted actions stay refused',
  ['ask', 'ask-ai2', 'ASK-AI', 'ask-ai ', 'ask-AI', 'ask_ai', 'ask-current', 'make-harder']
    .every(action => askWith({ action }) === null))
ok('an ask-ai act with pages only (no address) is refused',
  (() => {
    const out = readActMessage(actEvent(askFrame, {
      type: BRIDGE_ACT_TYPE, action: 'ask-ai', source: 'textbook-exercise', address: '', pages: '39',
      bookId: 'book', code: 'c02', label: '问 AI 这道题', prompt: '题', ref: null,
    }), askFrame)
    return out === null
  })())

const longPrompt = askWith({ prompt: 'x'.repeat(5000) })
ok('an over-long ask-ai prompt is cut to 4000 characters, not refused',
  longPrompt !== null && Array.from(longPrompt.prompt).length === 4000
  && longPrompt.prompt === 'x'.repeat(4000), longPrompt === null ? null : Array.from(longPrompt.prompt).length)
ok('the prompt cut counts code points, never half an astral character',
  (() => {
    const out = askWith({ prompt: '😀'.repeat(4001) })
    return out !== null && Array.from(out.prompt).length === 4000
      && Array.from(out.prompt).every(char => char === '😀')
  })())
ok('the prompt is trimmed at both ends but internal newlines are kept',
  (() => {
    const out = askWith({ prompt: '  第一行\n\n第二行  ' })
    return out !== null && out.prompt === '第一行\n\n第二行'
  })())
ok('a 3000-character B-style statement prompt stays whole (well under 4000)',
  (() => {
    const bPrompt = '请只读下面这道课本习题，帮我理解题意和解题思路；先不要给完整答案，除非我明确要求。\n\n'
      + '习题二 第 3 题：\n' + '题'.repeat(3000) + '…'
    const out = askWith({ prompt: bPrompt })
    return out !== null && out.prompt === bPrompt && Array.from(out.prompt).length <= 4000
  })())
ok('the visible label is cut to 40 characters',
  (() => {
    const out = askWith({ label: '长'.repeat(80) })
    return out !== null && out.label === '长'.repeat(40) && Array.from(out.label).length === 40
  })())
ok('the label collapses whitespace, trims, and keeps a short span whole',
  askWith({ label: '  问   AI\n这道题  ' })?.label === '问 AI 这道题'
  && askWith({ label: '长'.repeat(40) })?.label === '长'.repeat(40))
ok('an absent, non-string or blank label is dropped to empty (the chat falls back)',
  [undefined, '', '   ', 7, null, {}].every(label => askWith({ label })?.label === ''))
ok('only the whitelisted source survives; an unknown or non-string one becomes empty',
  askWith({ source: 'textbook-exercise' })?.source === 'textbook-exercise'
  && ['other-page', '', 7, null, undefined, 'TEXTBOOK-EXERCISE'].every(source => askWith({ source })?.source === ''))
ok('the ref is passed as a fresh object with exactly bookId/code/address',
  (() => {
    const out = askWith({ ref: { bookId: 'book', code: 'c02', address: 'thm-exr-3-s2', extra: 'x' } })
    return out !== null && out.ref !== rawAsk.ref && JSON.stringify(Object.keys(out.ref)) === JSON.stringify(['bookId', 'code', 'address'])
      && JSON.stringify(out.ref) === JSON.stringify({ bookId: 'book', code: 'c02', address: 'thm-exr-3-s2' })
  })())
ok('a bad, missing or non-object ref becomes null while the act is kept',
  [null, undefined, 'book|c02|thm-exr-3-s2', [], 7,
    { bookId: 'book', code: 'c02', address: 'bad address' },
    { bookId: '', code: 'c02', address: 'thm-exr-3-s2' },
    { bookId: 'book', code: '', address: 'thm-exr-3-s2' },
    { bookId: 'book', code: 'c02' },
  ].every(ref => {
    const out = askWith({ ref })
    return out !== null && out.action === 'ask-ai' && out.ref === null && out.prompt === askPrompt
  }))
ok('the eight fields of the B message are all recognised by the gate',
  ['action', 'source', 'address', 'bookId', 'code', 'label', 'prompt', 'ref']
    .every(key => key in rawAsk) && ask !== null)
ok('the exported ask helpers are bounded the same way the gate is',
  bridgeActAskPrompt('  p  ') === 'p' && bridgeActAskPrompt('x'.repeat(5000)).length === 4000
  && bridgeActAskLabel('  a   b  ') === 'a b' && bridgeActAskLabel('长'.repeat(80)) === '长'.repeat(40)
  && bridgeActAskSource('textbook-exercise') === 'textbook-exercise' && bridgeActAskSource('x') === ''
  && bridgeActAskRef({ bookId: 'book', code: 'c02', address: 'thm-exr-3-s2' })?.address === 'thm-exr-3-s2'
  && bridgeActAskRef(null) === null)

/* ------------------------------------------- 4. source gate stays the same --- */
const strangerFrame = fakeFrame()
ok('an ask-ai act from another frame is refused',
  readActMessage(actEvent(strangerFrame, rawAsk), askFrame) === null)
ok('an explicit null window matches nothing, even for an ask-ai act',
  readActMessage(actEvent(askFrame, rawAsk), null) === null)
ok('a registered frame is accepted without a window and an unregistered one is not',
  readActMessage(actEvent(askFrame, rawAsk))?.action === 'ask-ai'
  && readActMessage(actEvent(strangerFrame, rawAsk)) === null)
ok('null events and payloads are refused for ask-ai too',
  readActMessage(null, askFrame) === null && readActMessage(actEvent(askFrame, null), askFrame) === null
  && readActMessage(actEvent(askFrame, 'x'), askFrame) === null)
ok('a non-object or wrong-type message is refused',
  readActMessage(actEvent(askFrame, { ...rawAsk, type: 'pdfdesk:open-address' }), askFrame) === null
  && readActMessage(actEvent(askFrame, { ...rawAsk, type: 7 }), askFrame) === null)
offAsk()

/* ------------------------------------------- 5. queue: park, dedupe, take --- */
clearChatActs()
const baseOld = {
  action: 'scaffold-auto', address: 'thm-exr-2', text: '设 f 连续。', bookId: 'book', code: 'c05',
}
ok('the signature still names the old act family by action/address/text/link/exercises/group',
  chatActSignature(baseOld) === chatActSignature({ ...baseOld, bookId: 'other', code: 'c99' })
  && chatActSignature(baseOld) !== chatActSignature({ ...baseOld, action: 'scaffold-same' })
  && chatActSignature(baseOld) !== chatActSignature({ ...baseOld, address: 'thm-exr-3' })
  && chatActSignature(baseOld) !== chatActSignature({ ...baseOld, text: '别的题干' })
  && chatActSignature(baseOld) !== chatActSignature({ ...baseOld, link: 'stem' })
  && chatActSignature({ ...baseOld, exercises: 'thm-exr-2' }) !== chatActSignature({ ...baseOld, exercises: 'thm-exr-3' })
  && chatActSignature({ ...baseOld, group: 'thm-exr-2,thm-exr-3' }) !== chatActSignature({ ...baseOld, group: 'thm-exr-2' }))
ok('the signature includes prompt and label, so one address can host two different questions',
  chatActSignature({ ...baseOld, prompt: '问题一' }) !== chatActSignature({ ...baseOld, prompt: '问题二' })
  && chatActSignature({ ...baseOld, label: '标签一' }) !== chatActSignature({ ...baseOld, label: '标签二' })
  && chatActSignature({ ...baseOld, prompt: '问题一' }) === chatActSignature({ ...baseOld, prompt: '  问题一  ' }))
const parkedOld = queueChatAct(baseOld)
ok('an old act parked after an ask keeps its old key list (no ask-only fields)',
  parkedOld !== null && !('prompt' in parkedOld) && !('label' in parkedOld)
  && !('source' in parkedOld) && !('ref' in parkedOld)
  && parkedOld.exercises === '' && parkedOld.group === '' && parkedOld.link === '',
  parkedOld)
clearChatActs()

/** One ask-ai act as the page layer hands it to the queue. */
const askPayload = { ...ask, kind: 'html', bookId: 'book', code: 'c02' }
const parkedAsk = queueChatAct(askPayload)
ok('queueChatAct parks prompt/label/source/ref on an ask-ai act and returns them',
  parkedAsk !== null && parkedAsk.action === 'ask-ai' && parkedAsk.address === 'thm-exr-3-s2'
  && parkedAsk.text === '' && parkedAsk.prompt === askPrompt && parkedAsk.label === '问 AI 这道题'
  && parkedAsk.source === 'textbook-exercise'
  && JSON.stringify(parkedAsk.ref) === JSON.stringify(rawAsk.ref)
  && parkedAsk.bookId === 'book' && parkedAsk.code === 'c02',
  parkedAsk)
ok('peek reads the ask back without spending it', peekChatAct('book', 'c02') === parkedAsk)
ok('the same ask clicked twice is one parked entry and one id',
  queueChatAct(askPayload) === parkedAsk && peekChatAct('book', 'c02').id === parkedAsk.id)
const askOtherPrompt = queueChatAct({ ...askPayload, prompt: askPrompt + '\n再问一句。' })
ok('the same address with a different prompt is a new act (not de-duplicated)',
  askOtherPrompt !== parkedAsk && askOtherPrompt.id === parkedAsk.id + 1
  && peekChatAct('book', 'c02') === askOtherPrompt, { first: parkedAsk.id, second: askOtherPrompt.id })
ok('the same prompt with a different label is a new act too',
  (() => {
    const a = queueChatAct({ ...askPayload, label: '问 AI 这道题（重问）' })
    return a !== askOtherPrompt && a.id === askOtherPrompt.id + 1
  })())
ok('the parked ref is a copy: mutating the message object cannot change it',
  (() => {
    const source = { bookId: 'book', code: 'c02', address: 'thm-exr-3-s2' }
    const payload = { ...askPayload, ref: source }
    const parked = queueChatAct(payload)
    source.address = 'thm-exr-9'
    return parked !== null && parked.ref !== source && parked.ref.address === 'thm-exr-3-s2'
  })())
ok('a non-object ref is parked as null while the ask is kept',
  (() => {
    clearChatActs()
    const parked = queueChatAct({ ...askPayload, ref: 'nope' })
    return parked !== null && parked.ref === null && parked.prompt === askPrompt
  })())
ok('a half-formed ref is parked as null while the ask is kept',
  (() => {
    clearChatActs()
    const parked = queueChatAct({ ...askPayload, ref: { bookId: 'book', code: 'c02' } })
    return parked !== null && parked.ref === null && parked.prompt === askPrompt
  })())
ok('an ask-ai act still needs its chapter to be routed',
  queueChatAct({ ...askPayload, bookId: '', code: '' }) === null
  && queueChatAct({ action: 'ask-ai', address: 'thm-exr-3-s2', prompt: 'x' }) === null)
const takenAsk = takeChatAct('book', 'c02')
ok('takeChatAct returns the ask with every field intact and spends the entry',
  takenAsk !== null && takenAsk.prompt === askPrompt && takenAsk.label === '问 AI 这道题'
  && takenAsk.source === 'textbook-exercise' && takenAsk.ref === null
  && peekChatAct('book', 'c02') === null, takenAsk)
clearChatActs()
ok('the queue stays React-free and window-free',
  queueText.indexOf('shared/react.js') < 0 && !/\bwindow\./u.test(queueText) && !/\bdocument\./u.test(queueText))

/* ------------------------------------- 6. pane: kind, request, label -------- */
const askDetail = {
  action: 'ask-ai', address: 'thm-exr-3-s2', label: '问 AI 这道题', prompt: askPrompt,
  source: 'textbook-exercise', ref: rawAsk.ref,
}
ok('ask-ai is its own chat kind, with no 拆解 mode',
  JSON.stringify(htmlActKindOf('ask-ai', 'thm-exr-3-s2')) === '{"kind":"ask-ai","mode":""}'
  && JSON.stringify(htmlActKindOf('ask-ai', 'thm-exr-1')) === '{"kind":"ask-ai","mode":""}'
  && htmlActKindOf('make-harder', 'thm-exr-3-s2').kind === '')
ok('ask-ai does not borrow the scaffold / exercise / legacy kinds',
  ['scaffold', 'exercise-product', 'exercise-solution', 'check'].every(kind => htmlActKindOf('ask-ai', 'thm-exr-3').kind !== kind))

const ASK_RULE = '只读要求：只依据下面这道题回答；不修改题干/答案/任何文件，不调用写工具，不生成解答产物；信息不足请说明。'
const askText = htmlActRequest(askDetail)
ok('the ask request is exactly marker + visible opener + the read-only rule + the page prompt',
  askText === `\u2063问 AI 这道题\n${ASK_RULE}\n${askPrompt}`, askText)
ok('the request starts with the invisible marker and a visible first line before the rule',
  askText.startsWith('\u2063问 AI 这道题\n') && askText.slice(1).split('\n')[0] === '问 AI 这道题'
  && askText.indexOf(ASK_RULE) === askText.indexOf('\n') + 1)
ok('the request carries the read-only constraints: only this question, no edits/writes/products, say when unsure',
  askText.includes('只依据下面这道题回答') && askText.includes('不修改题干/答案/任何文件')
  && askText.includes('不调用写工具') && askText.includes('不生成解答产物') && askText.includes('信息不足请说明'))
ok('the request keeps the page prompt verbatim after the rule (with its newlines)',
  askText.endsWith(`\n${askPrompt}`) && askText.slice(askText.indexOf(`${ASK_RULE}\n`) + ASK_RULE.length + 1) === askPrompt)
ok('the ask request is not a solve / product / scaffold / 检验 request and asks for no fence',
  !askText.includes('帮我解答一下') && !askText.includes('pdfdesk-solutions') && !askText.includes('article_pdf')
  && !askText.includes('拆法：') && !askText.includes('pdfdesk-card') && !askText.includes('判断或选择题'))
ok('the ask request works with no text (the bridge shape has none)',
  htmlActRequest({ action: 'ask-ai', address: 'thm-exr-3', prompt: '只问这一题。' })
    === `\u2063问 AI 这道题\n${ASK_RULE}\n只问这一题。`)
ok('an ask request with a blank or missing prompt builds nothing',
  [undefined, '', '  \n\t ', 7, null].every(prompt =>
    htmlActRequest({ ...askDetail, prompt }) === ''))
ok('an ask request with a bad address builds nothing',
  ['', 'bad address', 'thm exr 1', 7, null].every(address =>
    htmlActRequest({ ...askDetail, address }) === ''))
ok('a missing label falls back to the fixed visible opener',
  htmlActRequest({ ...askDetail, label: '' }).startsWith('\u2063问 AI 这道题\n')
  && htmlActRequest({ action: 'ask-ai', address: 'thm-exr-3', prompt: 'p' }).startsWith('\u2063问 AI 这道题\n'))
ok('a custom label is shown after the opener and stays recognisable as an ask',
  htmlActRequest({ ...askDetail, label: '这道题怎么理解' }).startsWith('\u2063问 AI 这道题 · 这道题怎么理解\n')
  && htmlActRequest({ ...askDetail, label: '问 AI：帮我看看这道题' }).startsWith('\u2063问 AI：帮我看看这道题\n'))
ok('a label already starting with 问 AI is shown verbatim, whitespace collapsed',
  htmlActRequest({ ...askDetail, label: '  问  AI\n这道题  ' }).startsWith('\u2063问 AI 这道题\n'))
ok('the visible label is cut to 40 characters in the request too',
  htmlActRequest({ ...askDetail, label: '长'.repeat(80) })
    .startsWith(`\u2063问 AI 这道题 · ${'长'.repeat(40)}\n`))
ok('the whole ask request stays within 6000 characters',
  Array.from(askText).length <= 6000 && Array.from(askText).length > askPrompt.length,
  Array.from(askText).length)
ok('an over-long prompt is cut to fit exactly 6000 characters, keeping marker/opener/rule intact',
  (() => {
    const head = `\u2063问 AI 这道题\n${ASK_RULE}\n`
    const room = 6000 - Array.from(head).length
    const big = htmlActRequest({ ...askDetail, prompt: 'x'.repeat(9000) })
    return big === head + 'x'.repeat(room) && Array.from(big).length === 6000
  })())
ok('the 3000-character B-style statement still fits without touching the prompt',
  (() => {
    const bPrompt = '请只读下面这道课本习题，帮我理解题意和解题思路；先不要给完整答案，除非我明确要求。\n\n'
      + '习题二 第 3 题：\n' + '题'.repeat(3000) + '…'
    const text = htmlActRequest({ ...askDetail, prompt: bPrompt })
    return text.endsWith(`\n${bPrompt}`) && Array.from(text).length <= 6000
      && text.startsWith(`\u2063问 AI 这道题\n${ASK_RULE}\n请只读`)
  })())

/* --------------------------- 7. visible label / hidden context / reopen ----- */
ok('injectedRequestLabel returns the ask\'s visible first line',
  injectedRequestLabel(askText) === '问 AI 这道题')
ok('injectedRequestLabel recovers a custom ask label from the first line alone',
  injectedRequestLabel(htmlActRequest({ ...askDetail, label: '这道题怎么理解' })) === '问 AI 这道题 · 这道题怎么理解'
  && injectedRequestLabel('\u2063问 AI 这道题\n只读要求：…\n…') === '问 AI 这道题')
ok('an unmarked message is never treated as an injected request',
  injectedRequestLabel('问 AI 这道题') === '' && injectedRequestLabel('普通消息') === ''
  && injectedRequestLabel(null) === '' && injectedRequestLabel(undefined) === '')
ok('existing injected labels are unchanged',
  injectedRequestLabel(htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-1', text: '习题一' }))
    === '帮我解答一下习题一'
  && injectedRequestLabel('\u2063【来自笔记 · 习题】\n地址：thm-exr-8\n需求：请按习题写法…') === '解答本章习题'
  && injectedRequestLabel('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n拆法：自动\n原题：…') === '')

const viewOf = messages => ({ messages, streaming: false, hasMore: false })
const markedAskView = viewOf([
  { key: 'msg:1', role: 'user', text: askText, streaming: false },
  { key: 'msg:2', role: 'assistant', text: '这道题的关键是有界性。', streaming: false },
])
const paintedAsk = hideInjectedUserMessage(markedAskView, null)
ok('on a fresh mount the ask request paints as one visible user line, context hidden',
  paintedAsk.messages.length === 2 && paintedAsk.messages[0].role === 'user'
  && paintedAsk.messages[0].text === '问 AI 这道题' && paintedAsk.messages[1].key === 'msg:2',
  paintedAsk.messages.map(message => ({ key: message.key, text: message.text })))
ok('the painted label never contains the rule or the prompt',
  !paintedAsk.messages[0].text.includes('只读要求') && !paintedAsk.messages[0].text.includes('设 $f$')
  && paintedAsk.messages[0].text === injectedRequestLabel(askText))
const hiddenAsk = { text: askText, droppedKey: '', dropped: false }
const paintedHidden = hideInjectedUserMessage(markedAskView, hiddenAsk)
ok('the same request is also painted when it is the mount\'s own hidden request',
  paintedHidden.messages.length === 2 && paintedHidden.messages[0].text === '问 AI 这道题'
  && paintedHidden.messages[0].key === 'msg:1', hiddenAsk)
ok('a plain user message that happens to read 问 AI 这道题 is left alone (no marker)',
  (() => {
    const plain = viewOf([{ key: 'msg:3', role: 'user', text: '问 AI 这道题', streaming: false }])
    const painted = hideInjectedUserMessage(plain, null)
    return painted === plain && painted.messages.length === 1 && painted.messages[0].text === '问 AI 这道题'
  })())
ok('two asks about the same address with different labels paint differently after reopen',
  (() => {
    const second = htmlActRequest({ ...askDetail, label: '这道题怎么理解' })
    const painted = hideInjectedUserMessage(viewOf([
      { key: 'msg:4', role: 'user', text: askText, streaming: false },
      { key: 'msg:5', role: 'user', text: second, streaming: false },
    ]), null)
    return painted.messages.length === 2 && painted.messages[0].text === '问 AI 这道题'
      && painted.messages[1].text === '问 AI 这道题 · 这道题怎么理解'
  })())

/* ------------------------------------------- 8. chapter gate allows ask-ai --- */
const c02 = { bookId: 'book', code: 'c02' }
ok('the pane auto-turn gate no longer accepts ask-ai, even for its own chapter (it is quote-only now)',
  htmlActionInChapter({ ...ask, kind: 'html', bookId: 'book', code: 'c02' }, c02) === false)
ok('the pane gate still refuses other chapters, invalid actions and empty values',
  htmlActionInChapter({ ...ask, kind: 'html', bookId: 'book', code: 'c03' }, c02) === false
  && htmlActionInChapter({ ...ask, kind: 'html', bookId: 'other', code: 'c02' }, c02) === false
  && htmlActionInChapter({ ...ask, kind: 'html' }, c02) === false
  && htmlActionInChapter({ ...ask, kind: 'html', bookId: 'book', code: 'c02', action: 'ask' }, c02) === false
  && htmlActionInChapter(null, c02) === false)

/* ------------------------------------------- 9. end-to-end pure chain -------- */
clearChatActs()
resetAddressFrames()
const chainFrame = fakeFrame()
registerAddressFrame(chainFrame, { kind: 'html', bookId: 'book', code: 'c02' })
const chainRead = readActMessage(actEvent(chainFrame, rawAsk), chainFrame)
const chainDetail = { ...chainRead, kind: 'html', bookId: 'book', code: 'c02' }
const chainParked = queueChatAct(chainDetail)
const chainText = htmlActRequest(chainParked)
ok('the read → tag result is quote-convertible; the old queue/request builders remain pure helpers but the pane turn gate rejects automatic ask-ai',
  chainDetail.action === 'ask-ai' && htmlActionInChapter(chainDetail, c02) === false
  && askQuoteFromAct(chainDetail)?.address === 'thm-exr-3-s2'
  && chainParked !== null && chainParked.prompt === askPrompt
  && chainText === `\u2063问 AI 这道题\n${ASK_RULE}\n${askPrompt}`
  && injectedRequestLabel(chainText) === '问 AI 这道题'
  && hideInjectedUserMessage(viewOf([
    { key: 'msg:9', role: 'user', text: chainText, streaming: false },
  ]), null).messages[0].text === '问 AI 这道题',
  { action: chainDetail.action, text: chainText.slice(0, 80) })
ok('the chain spends the parked ask unchanged',
  takeChatAct('book', 'c02') === chainParked && peekChatAct('book', 'c02') === null)
resetAddressFrames()

/* ------------------------------------------- 10. wiring seams ---------------- */
ok('the auto-turn whitelist no longer contains ask-ai: queued turns cannot send a question directly',
  paneText.includes("const HTML_ACT_TURN_ACTIONS = new Set([...BRIDGE_ACT_ACTIONS, 'exercise-solve'])")
  && !paneText.includes("new Set([...BRIDGE_ACT_ACTIONS, 'exercise-solve', 'ask-ai'])"))
ok('the pane queue effect builds the request from the whole parked act (fields ride along)',
  paneText.includes('const text = htmlActRequest(act)')
  && paneText.includes('beginExerciseTurn(text, { address, act: armedAct.current, slot, kind, link })')
  && paneText.includes('const act = peekChatAct(chatChapter.bookId, chatChapter.code)'))
ok('the reader intercepts ask-ai as an unsent quote: it adds the chip and reveals chat, never queues or sends a turn',
  (() => {
    const start = paneReaderText.indexOf('const dispatchHtmlAction = useCallback')
    const end = paneReaderText.indexOf('const dispatchPaneAct = useCallback')
    const body = start < 0 || end < 0 ? '' : paneReaderText.slice(start, end)
    const at = body.indexOf("if (payload.action === 'ask-ai')")
    const endBranch = at < 0 ? -1 : body.indexOf('// 2026-12-14 (T-111)', at)
    const branch = at < 0 || endBranch < 0 ? '' : body.slice(at, endBranch)
    return branch.includes('const quote = askQuoteFromAct(payload)')
      && branch.includes('addQuoteToChat(payload.bookId, payload.code, quote)')
      && branch.includes('return') && !branch.includes('queueChatAct') && !branch.includes('HTML_ACTION_EVENT')
      && body.includes('queueChatAct(payload)')
      && body.includes('window.dispatchEvent(new CustomEvent(HTML_ACTION_EVENT, { detail: payload }))')
      && body.indexOf('queueChatAct(payload)') < body.indexOf('window.dispatchEvent')
      && body.includes('if (startScaffoldTask(payload)) return')
      && body.indexOf('if (startScaffoldTask(payload)) return') < body.indexOf('queueChatAct(payload)')
  })(), paneReaderText.slice(paneReaderText.indexOf('const dispatchHtmlAction = useCallback'), paneReaderText.indexOf('const dispatchHtmlAction = useCallback') + 300))
ok('the ask is not caught by the scaffold task (its kind is not scaffold)',
  htmlActKindOf('ask-ai', 'thm-exr-3').kind !== 'scaffold'
  && paneReaderText.includes('if (kind.kind !== \'scaffold\') return false'))
ok('the html stage forwards non-pane acts (ask-ai is one) with every field spread into the event detail',
  splitText.includes("if (isBridgePaneAct(act.action) || isBridgeExtensionAct(act.action)) return")
  && splitText.includes("props.onHtmlAction({ ...act, kind: 'html', bookId: props.bookId, code: props.code })")
  && splitText.indexOf("if (isBridgePaneAct(act.action) || isBridgeExtensionAct(act.action)) return")
    < splitText.indexOf("props.onHtmlAction({ ...act, kind: 'html'")
  && isBridgePaneAct('ask-ai') === false && isBridgeExtensionAct('ask-ai') === false)
ok('the 100% column and the split both use that same stage/handler (onHtmlAction: dispatchHtmlAction)',
  (paneReaderText.match(/onHtmlAction: dispatchHtmlAction/gu) ?? []).length >= 2
  && paneReaderText.includes('h(ArtifactHtmlStage'))
ok('the read-only ask answer returns before the card/solutions writes and turn-address memory',
  (() => {
    const autoAt = paneText.indexOf('const target = autoCard.current')
    const askReturnAt = paneText.indexOf("if (target.kind === 'ask-ai') return", autoAt)
    const solutionAt = paneText.indexOf("if (target.kind === 'exercise-solution')", autoAt)
    const addressAt = paneText.indexOf("if (target.address !== '' && chatSlotOf(target.slot)", autoAt)
    return autoAt >= 0 && solutionAt > autoAt && askReturnAt > solutionAt && addressAt > askReturnAt
  })())
ok('the queue stores the ask-only fields behind an ask-ai branch and puts prompt/label in the signature',
  queueText.includes("...(action === 'ask-ai' ? {")
  && queueText.includes('textOf(act.prompt)') && queueText.includes('textOf(act.label)'))
ok('the chat whitelist and bridge still keep ask-ai out of the bridge chat list',
  paneText.includes("'exercise-solve'])") && BRIDGE_ACT_ACTIONS.includes('ask-ai') === false)

clearChatActs()
console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`TEXTBOOK ASK FAILED (${failures})`)
  process.exit(1)
}
console.log('textbook ask ok')
