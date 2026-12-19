/**
 * B2: the 疑问 mark's inbox contract (`pdfdesk:question-inject`).
 *
 * Runs with plain Node, no browser:
 *
 *   node test/chat-question-inject.test.mjs
 *
 * A created mark reaches the composer only when the reader asks for it
 * (`features/questions/inject.js#addQuestionToChat`, the 「加入聊天」 row):
 * it dispatches one window event, and a chat pane takes it only when the
 * conversation is **already open on that chapter and on the 答疑 slot**,
 * writing the chip into the unsent draft (no send, no create, no slot switch,
 * no chat opened). The automatic one-line text announcement
 * (`injectQuestionLine` / `injectedQuestions`) was retired with T-50 — drawing
 * a mark writes and announces nothing — so this file pins the two pure rules
 * (`questionInboxTarget`, `appendQuestionText`), that the dead injector is
 * really gone, and the wiring: the injector dispatches the registered event
 * with an attachment, and the pane listens, gates and writes through
 * `writeDraft`.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-question-inject
 */
import { readFileSync } from 'node:fs'

import { appendQuestionText, questionInboxTarget } from '../src/client/features/chat/questions-inbox.js'
import { CROSS_BUNDLE_EVENTS, QUESTION_INJECT_EVENT } from '../src/client/shared/events.js'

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

/** One client source, by path under `src/client/`. */
function source(path) {
  return readFileSync(new URL(`../src/client/${path}`, import.meta.url), 'utf8')
}

const inboxText = source('features/chat/questions-inbox.js')
const injectText = source('features/questions/inject.js')
const paneText = source('features/chat/pane.js')

/* ------------------------------------------------------------- the event -- */
ok('the announcement is one registered bundle event',
  QUESTION_INJECT_EVENT === 'pdfdesk:question-inject'
  && CROSS_BUNDLE_EVENTS.includes(QUESTION_INJECT_EVENT), QUESTION_INJECT_EVENT)

/* ------------------------------------------ pure: which pane takes a mark -- */
const chat = { bookId: 'book-1', code: 'c04' }
const ask = fields => questionInboxTarget({ chapter: chat, activeSlot: 'qa', ...fields })

ok('the same chapter on 答疑 appends', ask({ bookId: 'book-1', code: 'c04' }) === 'append',
  ask({ bookId: 'book-1', code: 'c04' }))
ok('another chapter code is refused', ask({ bookId: 'book-1', code: 'c05' }) === '',
  ask({ bookId: 'book-1', code: 'c05' }))
ok('another book is refused', ask({ bookId: 'book-2', code: 'c04' }) === '',
  ask({ bookId: 'book-2', code: 'c04' }))
ok('the 习题 slot is refused', questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: chat, activeSlot: 'exercise' }) === '',
  questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: chat, activeSlot: 'exercise' }))
ok('a legacy session slot is refused', questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: chat, activeSlot: 'session' }) === '')
ok('the legacy general slot is refused', questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: chat, activeSlot: 'general' }) === '')
ok('a missing slot is refused', questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: chat }) === '')
ok('a mark without its own chapter is refused',
  ask({ code: 'c04' }) === '' && ask({ bookId: 'book-1' }) === ''
  && ask({ bookId: '', code: 'c04' }) === '' && ask({ bookId: 'book-1', code: '' }) === '')
ok('a pane without a chapter is refused',
  questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: null, activeSlot: 'qa' }) === ''
  && questionInboxTarget({ bookId: 'book-1', code: 'c04', chapter: {}, activeSlot: 'qa' }) === '')
ok('null and non-object inputs are refused',
  questionInboxTarget(null) === '' && questionInboxTarget(undefined) === ''
  && questionInboxTarget('book-1|c04') === '' && questionInboxTarget(7) === '')
ok('non-string ids are refused', ask({ bookId: 1, code: 'c04' }) === '' && ask({ bookId: 'book-1', code: 4 }) === '')
ok('chapter codes compare case-insensitively',
  ask({ bookId: 'BOOK-1', code: 'C04' }) === 'append' && ask({ bookId: 'Book-1', code: 'c04' }) === 'append')
ok('surrounding whitespace on an id does not change the chapter',
  ask({ bookId: ' book-1 ', code: ' c04 ' }) === 'append')
/* ------------------------------------------------- pure: the draft append -- */
// The old text form still has a pure helper (the pane's `append` branch); the
// block below is a shape, not a prompt that any live path composes.
const BLOCK = '看到疑问：疑问 1（第 12 页）\n〔本章〕数学分析 · c04 连续函数'
ok('an empty draft is the block itself', appendQuestionText('', BLOCK) === BLOCK)
ok('an existing draft keeps the block as its own paragraph',
  appendQuestionText('为什么这页?', BLOCK) === `为什么这页?\n\n${BLOCK}`)
ok('both sides are trimmed before they are joined',
  appendQuestionText('  第一问  \n', `\n ${BLOCK} \n`) === `第一问\n\n${BLOCK}`)
ok('a missing draft takes the block', appendQuestionText(null, BLOCK) === BLOCK
  && appendQuestionText(undefined, BLOCK) === BLOCK && appendQuestionText(3, BLOCK) === BLOCK)
ok('an empty or blank block never eats the draft',
  appendQuestionText('第一问', '') === '第一问' && appendQuestionText('第一问', '   \n') === '第一问')
ok('no draft and no block is the empty draft',
  appendQuestionText('', '') === '' && appendQuestionText('  ', '  ') === '')
ok('the block keeps its own internal newlines',
  appendQuestionText('', BLOCK).split('\n').length === 2)

/* ------------------------------------------------------- the inbox module -- */
ok('the inbox rules are React-free',
  !/from ['"]react['"]/u.test(inboxText) && !/\buse(State|Effect|Ref|Memo)\b/u.test(inboxText))
ok('the inbox module holds no browser state', !/\bwindow\.|localStorage/u.test(inboxText))

/* --------------------------------------- injector: attachment, not prefill -- */
ok('the injector no longer writes a composer',
  !/\bbeginPrefill\b/u.test(injectText) && !/\bcurrentMainSessionId\b/u.test(injectText)
  && !/\bsessionService\b/u.test(injectText) && !/\bsessionId\b/u.test(injectText))
ok('the injector imports the registered event',
  /import \{ QUESTION_INJECT_EVENT \} from '\.\.\/\.\.\/shared\/events\.js'/u.test(injectText))
ok('the injector dispatches one CustomEvent with the detail',
  injectText.includes('window.dispatchEvent(new CustomEvent(QUESTION_INJECT_EVENT, { detail }))'))
ok('the announced thing is one attachment, never composer text',
  injectText.includes("mode: 'attachment'")
  && injectText.includes('const attachment = questionAttachmentOf(question, address, image)')
  && !injectText.includes('看到疑问'))
ok('only a pane that set handled keeps the injector out of the draft store',
  injectText.includes('if (detail.handled !== true) {')
  && injectText.includes('handled: false'))
ok('the retired text announcement is gone, not just unreferenced',
  !/\binjectQuestionLine\b/u.test(injectText) && !/\binjectedQuestions\b/u.test(injectText)
  && !/\bchapterLabel\b/u.test(injectText))

/* ------------------------------------------ pane: listen, gate, write it -- */
ok('the pane imports the event and the pure rules',
  /import \{[\s\S]{0,200}HTML_ACTION_EVENT,[\s\S]{0,160}QUESTION_INJECT_EVENT[\s\S]{0,80}\} from '\.\.\/\.\.\/shared\/events\.js'/u.test(paneText)
  && /import \{[\s\S]{0,120}appendQuestionText,[\s\S]{0,120}questionInboxTarget,[\s\S]{0,40}\} from '\.\/questions-inbox\.js'/u.test(paneText))
ok('the pane registers one listener and removes it on unmount',
  /window\.addEventListener\(QUESTION_INJECT_EVENT, onQuestionInject\)\s*\n\s*return \(\) => window\.removeEventListener\(QUESTION_INJECT_EVENT, onQuestionInject\)/u.test(paneText))
ok('the listener is registered once and reads the live values through a ref',
  /const questionInboxRef = useRef\(\{ chapter: chatChapter, slot: activeSlot, draft: '', drafts: EMPTY_SLOT_VALUES, writeDraft \}\)/u.test(paneText)
  && /questionInboxRef\.current = \{/u.test(paneText)
  && /window\.addEventListener\(QUESTION_INJECT_EVENT, onQuestionInject\)[\s\S]{0,160}\}, \[\]\)/u.test(paneText))
const inboxAt = paneText.indexOf('const onQuestionInject = event => {')
const inboxEnd = paneText.indexOf('window.addEventListener(QUESTION_INJECT_EVENT, onQuestionInject)')
const inboxBlock = inboxAt >= 0 && inboxEnd > inboxAt ? paneText.slice(inboxAt, inboxEnd) : ''
ok('the handler takes an attachment and asks the pure rule before it writes',
  inboxBlock.includes("detail.mode === 'attachment'")
  && inboxBlock.includes('questionInboxTarget({')
  && inboxBlock.indexOf('questionInboxTarget({') < inboxBlock.indexOf('addAttachment('), inboxBlock.slice(0, 400))
ok('the handler appends through the existing draft writer',
  inboxBlock.includes('live.writeDraft(key, next)'))
const appendAt = inboxBlock.indexOf("const text = typeof detail.text")
ok('the handler flags the announcement as handled after the write',
  appendAt >= 0
  && inboxBlock.indexOf('appendQuestionText(', appendAt) > appendAt
  && inboxBlock.indexOf('detail.handled = true', appendAt) > inboxBlock.indexOf('appendQuestionText(', appendAt))
ok('the handler changes no slot, sends nothing and opens nothing',
  !/\bsetSlot\(|beginPrefill|sendDraft|createChatSession|setChatChapter\(|setSessionPanelOpen/u.test(inboxBlock), inboxBlock.slice(0, 400))
ok('a blank announcement is dropped before the gate', inboxBlock.includes("const text = typeof detail.text === 'string' ? detail.text.trim() : ''")
  && inboxBlock.includes("if (text === '') return"))
ok('a listener-less page spells no unregistered event name',
  !/new CustomEvent\('pdfdesk:question-inject'/u.test(paneText) && !/addEventListener\('pdfdesk:question-inject'/u.test(paneText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`CHAT QUESTION INJECT FAILED (${failures})`)
  process.exit(1)
}
console.log('chat question inject ok')
