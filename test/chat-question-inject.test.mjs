/**
 * B2: a 疑问 mark announced to the chat pane (`pdfdesk:question-inject`).
 *
 * Runs with plain Node, no browser:
 *
 *   node test/chat-question-inject.test.mjs
 *
 * The reader's preview composes one block of text for a created mark. It no
 * longer writes the host session's composer: it dispatches one window event, and
 * a chat pane takes it only when the conversation is **already open on that
 * chapter and on the 答疑 slot**, writing it into the unsent draft (no send, no
 * create, no slot switch, no chat opened). This file pins the two pure rules
 * (`questionInboxTarget`, `appendQuestionText`) and then the wiring: the
 * injector dispatches the registered event instead of `beginPrefill`, and the
 * pane listens, gates and writes through `writeDraft`.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-question-inject
 */
import { readFileSync } from 'node:fs'

import { injectQuestionLine } from '../src/client/features/questions/inject.js'
import { appendQuestionText, questionInboxTarget } from '../src/client/features/chat/questions-inbox.js'
import { CROSS_BUNDLE_EVENTS, QUESTION_INJECT_EVENT } from '../src/client/shared/events.js'
import { QUESTION_INJECT_KEY } from '../src/client/shared/storage-keys.js'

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

/* ------------------------------------------- injector: event, not prefill -- */
ok('the injector no longer writes a composer',
  !/\bbeginPrefill\b/u.test(injectText) && !/\bcurrentMainSessionId\b/u.test(injectText)
  && !/\bsessionService\b/u.test(injectText) && !/\bsessionId\b/u.test(injectText))
ok('the injector imports the registered event',
  /import \{ QUESTION_INJECT_EVENT \} from '\.\.\/\.\.\/shared\/events\.js'/u.test(injectText))
ok('the injector dispatches one CustomEvent with the detail',
  injectText.includes('window.dispatchEvent(new CustomEvent(QUESTION_INJECT_EVENT, { detail }))'))
ok('only a pane that set handled makes the announcement count',
  injectText.includes('return detail.handled === true')
  && injectText.includes('handled: false'))
ok('the switch is still the master gate and runs before the dispatch',
  injectText.indexOf('if (!questionInjectEnabled()) return false') >= 0
  && injectText.indexOf('if (!questionInjectEnabled()) return false') < injectText.indexOf('window.dispatchEvent'))
ok('the dedupe key is the chapter and the mark, with no session',
  injectText.includes('const key = `${bookId}|${code}|${question.id}`')
  && injectText.includes('injectedQuestions.add(key)') && injectText.includes('injectedQuestions.has(key)'))
const detailAt = injectText.indexOf('const detail = { bookId, code, text: lines.join(\'\\n\'), handled: false }')
ok('the same block of text is composed as before',
  detailAt >= 0
  && injectText.includes('看到疑问：${question.name}${where}')
  && injectText.includes('〔本章〕${label}')
  && injectText.includes('这是本章 PDF 的物理第 ${page} 页上的框选区域')
  && injectText.includes('框选区域（页宽/页高的归一化坐标 x, y, w, h）：${box}')
  && injectText.includes('先调 pdf_page 看第 ${page} 页')
  && injectText.includes('框选区域图片：${question.image}'),
  detailAt)
ok('a page-less mark still drops the page rows', injectText.includes('const where = Number.isFinite(page) && page > 0'))

/* ------------------------------------------ pane: listen, gate, write it -- */
ok('the pane imports the event and the pure rules',
  /import \{ HTML_ACTION_EVENT, QUESTION_INJECT_EVENT \} from '\.\.\/\.\.\/shared\/events\.js'/u.test(paneText)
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
ok('the handler asks the pure rule before it writes',
  inboxBlock.includes('questionInboxTarget({')
  && inboxBlock.indexOf('questionInboxTarget({') < inboxBlock.indexOf('appendQuestionText('), inboxBlock.slice(0, 400))
ok('the handler appends through the existing draft writer',
  inboxBlock.includes('live.writeDraft(live.slot, appendQuestionText(live.draft, text))'))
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

/* -------------------------------- end to end: injector → a pane-shaped -- */
// The whole path the preview takes, without a browser: one fake window that
// runs its own listeners, one fake bootstrap for the chapter label, and a
// listener shaped like the pane's inbox. It also pins the composed text: the
// block the model reads must stay exactly what it was.
const ANNOUNCED = [
  '看到疑问：疑问 1（第 12 页）',
  '〔本章〕数学分析 · c04 连续函数',
  '这是本章 PDF 的物理第 12 页上的框选区域，不要在工作区里搜索这本书、这一页或这段文字。',
  '框选区域（页宽/页高的归一化坐标 x, y, w, h）：0.1, 0.2, 0.3, 0.15',
  '先调 pdf_page 看第 12 页（不传页码就是读者此刻那一页）；要找原话再用 pdf_text / pdf_find。',
  '框选区域图片：data:image/png;base64,AAA\n用 read_image 打开这张图片，看清框里的内容。',
].join('\n')
const MARK = {
  id: 'q-e2e',
  name: '疑问 1',
  page: 12,
  rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.15 },
  image: 'data:image/png;base64,AAA',
}

const store = new Map()
const listeners = new Map()
let draft = ''
const originalWindow = globalThis.window
const originalFetch = globalThis.fetch

/** A listener with the pane's own rule: gate first, then append. */
function attachPane(chapter, activeSlot) {
  const onInject = event => {
    const detail = event.detail
    if (questionInboxTarget({ bookId: detail.bookId, code: detail.code, chapter, activeSlot }) !== 'append') return
    draft = appendQuestionText(draft, detail.text)
    detail.handled = true
  }
  listeners.get(QUESTION_INJECT_EVENT).push(onInject)
  return () => {
    const list = listeners.get(QUESTION_INJECT_EVENT)
    listeners.set(QUESTION_INJECT_EVENT, list.filter(item => item !== onInject))
  }
}

try {
  listeners.set(QUESTION_INJECT_EVENT, [])
  globalThis.window = {
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)) },
      removeItem: key => { store.delete(key) },
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(handler)
    },
    removeEventListener(type, handler) {
      listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== handler))
    },
    dispatchEvent(event) {
      for (const handler of listeners.get(event.type) ?? []) handler(event)
      return true
    },
  }
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      books: [{ id: 'book-1', title: '数学分析', chapters: [{ code: 'c04', title: '连续函数' }] }],
    }),
  })

  const detach = attachPane({ bookId: 'book-1', code: 'c04' }, 'qa')
  const taken = await injectQuestionLine('book-1', 'c04', MARK)
  ok('a pane on the chapter and on 答疑 takes the mark', taken === true, taken)
  ok('the draft holds exactly the block the preview announces', draft === ANNOUNCED, draft)
  ok('the same mark is announced only once',
    await injectQuestionLine('book-1', 'c04', MARK) === false && draft === ANNOUNCED)
  detach()
  ok('an unmounted pane no longer takes a mark',
    await injectQuestionLine('book-1', 'c04', { ...MARK, id: 'q-gone' }) === false && draft === ANNOUNCED)

  const offExercise = attachPane({ bookId: 'book-1', code: 'c04' }, 'exercise')
  ok('a pane on 习题 takes nothing',
    await injectQuestionLine('book-1', 'c04', { ...MARK, id: 'q-exercise' }) === false && draft === ANNOUNCED)
  offExercise()

  const offOther = attachPane({ bookId: 'book-1', code: 'c05' }, 'qa')
  ok('a pane on another chapter takes nothing',
    await injectQuestionLine('book-1', 'c04', { ...MARK, id: 'q-other' }) === false && draft === ANNOUNCED)
  offOther()

  store.set(QUESTION_INJECT_KEY, '0')
  const offSwitch = attachPane({ bookId: 'book-1', code: 'c04' }, 'qa')
  ok('the settings switch still turns the announcement off',
    await injectQuestionLine('book-1', 'c04', { ...MARK, id: 'q-off' }) === false && draft === ANNOUNCED)
  store.delete(QUESTION_INJECT_KEY)
  offSwitch()
} finally {
  globalThis.window = originalWindow
  globalThis.fetch = originalFetch
  draft = ''
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`CHAT QUESTION INJECT FAILED (${failures})`)
  process.exit(1)
}
console.log('chat question inject ok')
