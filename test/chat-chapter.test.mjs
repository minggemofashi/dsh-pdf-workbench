/**
 * P3 W3: switching the chat's chapter (2026-12-10).
 *
 *   node test/chat-chapter.test.mjs
 *
 * The chat tab may switch to any chapter PDF the two panes have open. The
 * switch changes only the conversation's `bookId`/`code`; sessions, targets,
 * the shared prefix, artifacts and the three chat-slot memories are re-read for the
 * new chapter, and the layout does not move. This file covers:
 *
 *   1. `chatChapterOptions` — normalising, deduping, never dropping the
 *      current chapter, title fallbacks;
 *   2. `chatChapterFallback` — the workspace chapter when open, else the first
 *      open one, else none;
 *   3. the pane's static seams: the dropdown, 开始聊天's request consumption,
 *      the auto-fallback effect, per-chapter picks/drafts/scroll/send, and
 *      `productsFor` / `loadArtifacts` / prefix / sessions / targets all
 *      reading `chatChapter`;
 *   4. a server render proving the select lists the open chapters, starts on
 *      the current one, and follows an initial chat request.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-chapter
 */
import { readFileSync } from 'node:fs'

import {
  ChatPane,
  chatChapterFallback,
  chatChapterOptions,
} from '../src/client/features/chat/pane.js'
import { en, zh } from '../src/client/shared/locale.js'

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

/* ------------------------------------------------------------ fixtures -- */
const base = { bookId: 'book-1', code: 'c04', title: '第4章' }
const fifth = { bookId: 'book-1', code: 'c05', title: '第5章' }
const sixth = { bookId: 'book-1', code: 'c06' }
const ninth = { bookId: 'book-1', code: 'c09', title: '第9章' }

/* ----------------------------------------------------- options (pure) -- */
// The workspace's `openChapterOptions` already knows the layout; this helper
// still normalises because the chat is also handed hand-built arrays by tests
// and by the request path. Garbage rows are skipped, never rendered as ''.
const options = chatChapterOptions([fifth, sixth], ninth, base)
ok('every valid open chapter is listed', options.length === 3, options)
ok('the list keeps the layout order and appends the current chapter last',
  options.map(item => item.code).join('|') === 'c05|c06|c09', options)
ok('a row with no title falls back to its code', options[1].title === 'c06', options[1])
ok('the appended current chapter keeps its own title', options[2].title === '第9章', options[2])
ok('options carry only the three fields the select needs',
  options.every(item => JSON.stringify(Object.keys(item).sort()) === '["bookId","code","title"]'), options)

ok('a duplicated chapter is listed once and keeps its first title',
  JSON.stringify(chatChapterOptions([
    { bookId: 'book-1', code: 'c05', title: '第5章' },
    { bookId: 'book-1', code: 'c05', title: '后来的标题' },
    { bookId: 'book-1', code: 'c04', title: '第4章' },
  ], null, base)) === JSON.stringify([fifth, base]),
  chatChapterOptions([fifth, { ...fifth, title: '后来的标题' }, base], null, base))

const invalidRows = [null, undefined, 'c05', 7, {}, { bookId: 'book-1' }, { code: 'c05' },
  { bookId: '', code: 'c05' }, { bookId: 'book-1', code: '' }, { bookId: 1, code: 'c05' }]
ok('invalid rows are skipped', chatChapterOptions(invalidRows, null, base).length === 0,
  chatChapterOptions(invalidRows, null, base))
ok('a missing/list-only-garbage list with no current chapter is empty',
  chatChapterOptions(null, null, base).length === 0 && chatChapterOptions('nope', null, base).length === 0)

ok('an empty list with a valid current chapter returns exactly that chapter',
  JSON.stringify(chatChapterOptions([], { bookId: 'book-1', code: 'c05', title: '第5章' }, base)) === JSON.stringify([fifth]))
ok('the current chapter is not duplicated when the list already has it',
  chatChapterOptions([fifth, base], base, base).length === 2,
  chatChapterOptions([fifth, base], base, base))
ok('a current chapter without a title falls back to its code',
  chatChapterOptions([], { bookId: 'book-1', code: 'c07' }, base)[0].title === 'c07')
ok('an invalid current chapter adds nothing', chatChapterOptions([fifth], null, base).length === 1
  && chatChapterOptions([], { bookId: '', code: 'c05' }, base).length === 0)

// `base` is only the title fallback: it never injects the workspace chapter,
// and it never overwrites a title the row already carries.
ok('the base chapter is not injected when nobody opened it',
  chatChapterOptions([], null, base).length === 0)
ok('a row for the base chapter without a title borrows the base title',
  chatChapterOptions([{ bookId: 'book-1', code: 'c04' }], null, base)[0].title === '第4章')
ok('a foreign row without a title uses its code, not the base title',
  chatChapterOptions([{ bookId: 'book-1', code: 'c05' }], null, base)[0].title === 'c05')
ok('a title on the row always wins over the base title',
  chatChapterOptions([{ bookId: 'book-1', code: 'c04', title: '自定义标题' }], null, base)[0].title === '自定义标题')
ok('garbage base input does not throw and still falls back to codes',
  chatChapterOptions([{ bookId: 'book-1', code: 'c05' }], null, 'nope')[0].title === 'c05')
ok('a frozen input is not mutated', (() => {
  const rows = Object.freeze([Object.freeze({ bookId: 'book-1', code: 'c05', title: '第5章' })])
  const current = Object.freeze({ bookId: 'book-1', code: 'c04', title: '第4章' })
  const frozen = Object.freeze({ bookId: 'book-1', code: 'c04', title: '第4章' })
  const found = chatChapterOptions(rows, current, frozen)
  return found.length === 2 && found[0] !== rows[0] && found[1] !== current
    && rows[0].title === '第5章' && current.title === '第4章'
})())

/* ---------------------------------------------------- fallback (pure) -- */
const preferBase = chatChapterFallback([fifth, base, sixth], base)
ok('the fallback prefers the workspace chapter when it is open',
  preferBase !== null && preferBase.code === 'c04' && preferBase.title === '第4章', preferBase)
ok('the fallback otherwise takes the first open chapter',
  JSON.stringify(chatChapterFallback([fifth, sixth], base)) === JSON.stringify(fifth),
  chatChapterFallback([fifth, sixth], base))
ok('the first open chapter without a title falls back to its code',
  chatChapterFallback([sixth], base).title === 'c06')
ok('a base row without a title borrows the base title',
  chatChapterFallback([{ bookId: 'book-1', code: 'c04' }], base).title === '第4章')
ok('an empty list has no fallback', chatChapterFallback([], base) === null)
ok('garbage lists have no fallback', chatChapterFallback(null, base) === null
  && chatChapterFallback('x', base) === null && chatChapterFallback(undefined, base) === null)
ok('a list of invalid rows has no fallback',
  chatChapterFallback([null, {}, { bookId: 'book-1' }, { code: 'c05' }], base) === null)
ok('a leading invalid row does not hide the first valid chapter',
  JSON.stringify(chatChapterFallback([null, fifth], base)) === JSON.stringify(fifth),
  chatChapterFallback([null, fifth], base))
ok('the fallback result carries only bookId/code/title',
  JSON.stringify(Object.keys(preferBase).sort()) === '["bookId","code","title"]', preferBase)

/* ------------------------------------------------------------- locale -- */
ok('the chapter switcher label exists in both locale tables',
  zh.chatChapter === '章节' && en.chatChapter === 'Chapter', [zh.chatChapter, en.chatChapter])

/* ------------------------------------------------------- static seams -- */
const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
const prefixText = readFileSync(new URL('../src/client/features/chat/prefix.js', import.meta.url), 'utf8')

ok('the pane exports both chapter helpers',
  /\bchatChapterOptions,\n/u.test(paneText) && /\bchatChapterFallback,\n/u.test(paneText))
ok('the helpers are defined with the documented signatures',
  /function chatChapterOptions\(openChapters, current, base\)/u.test(paneText)
  && /function chatChapterFallback\(openChapters, base\)/u.test(paneText))

// The dropdown: one label + select before the target chip, fed by the
// normaliser, with the current chapter always selectable.
const headBlock = paneText.slice(paneText.indexOf('const chapterOptions ='), paneText.indexOf('const slotSwitch'))
ok('the header computes its options with chatChapterOptions and the current chapter',
  headBlock.includes('chatChapterOptions(props.openChapters, chatChapter, baseChapter)'), headBlock.slice(0, 240))
ok('the dropdown is labelled with the chatChapter key',
  (headBlock.match(/format\(\u0027chatChapter\u0027\)/gu) ?? []).length === 3, headBlock.slice(0, 360))
ok('the dropdown uses the FLUX rail select style',
  /className: \u0027md-flux-select\u0027/u.test(headBlock))
ok('the dropdown value is the chapter key, not an index',
  headBlock.includes('value: `${chatChapter.bookId}|${chatChapter.code}`'))
ok('the chapter label and select sit before the target chip',
  headBlock.indexOf("format('chatChapter')") >= 0
  && headBlock.indexOf("format('chatChapter')") < headBlock.indexOf("format('chatTarget')"), headBlock)
ok('the select renders only when there is at least one option',
  /const chapterPicker = chapterOptions\.length === 0\s*\n\s*\? h\('span', \{ className: 'md-flux-select-wrap' \}/u.test(headBlock)
  && /h\('span', \{ className: 'md-flux-static-value', title: chapterTitle \}, chapterTitle\)\)[\s\S]{0,90}: h\('span', \{ className: 'md-flux-select-wrap' \},\s*\n\s*h\('select'/u.test(headBlock))
ok('a pick is found by its chapter key and becomes the conversation chapter',
  /const chosen = chapterOptions\.find\(/u.test(headBlock)
  && /setChatChapter\(\{ \.\.\.chosen \}\)/u.test(headBlock))
ok('a pick resets the target to the new chapter\'s own PDF',
  /setTargetKey\(chatTargetKey\(chapterTarget\(chosen\.bookId, chosen\.code\)\)\)/u.test(headBlock))
ok('the dropdown does not map the raw list (which could drop the current chapter)',
  !headBlock.includes('props.openChapters.map'))

// 开始聊天: the initial state may start on the requested chapter, and one
// nonce is consumed exactly once.
ok('a fresh body starts on the requested chapter and otherwise on the workspace chapter',
  /useState\(\(\) => \{[\s\S]{0,900}props\.chatRequest[\s\S]{0,900}return baseChapter/u.test(paneText))
ok('the initial request chapter falls back to its code for the title',
  /props\.chatRequest[\s\S]{0,700}request\.title === \u0027string\u0027 && request\.title !== \u0027\u0027 \? request\.title : request\.code/u.test(paneText))
const consumeBlock = paneText.slice(
  paneText.indexOf('// P3 W3: consume 开始聊天'),
  paneText.indexOf('}, [props.chatRequest?.nonce])') + '}, [props.chatRequest?.nonce])'.length,
)
ok('the request effect depends on the nonce, not the object',
  /\}, \[props\.chatRequest\?\.nonce\]\)$/u.test(consumeBlock), consumeBlock.slice(-160))
ok('consuming the request switches the conversation chapter',
  /setChatChapter\(\{[\s\S]{0,180}bookId,[\s\S]{0,60}code,[\s\S]{0,140}title:/u.test(consumeBlock), consumeBlock)
ok('consuming the request clears the parent\'s request once',
  (consumeBlock.match(/props\.onChatRequest\(\)/gu) ?? []).length === 1, consumeBlock)
ok('an invalid request is ignored instead of switching to empty ids',
  /if \(bookId === \u0027\u0027 \|\| code === \u0027\u0027\) return/u.test(consumeBlock), consumeBlock)
ok('the requested chapter is accepted even when the layout does not list it yet',
  !/openChapters[\s\S]{0,120}return/u.test(consumeBlock), consumeBlock)

// Auto-fallback: only a non-empty open list can move the chat, and an
// unconsumed request is waited out.
const fallbackBlock = paneText.slice(
  paneText.indexOf('// P3 W3: the chat follows'),
  paneText.indexOf('}, [props.openChapters, chatChapter'),
)
ok('the fallback effect waits for an outstanding chat request',
  fallbackBlock.includes('if (props.chatRequest !== null && props.chatRequest !== undefined) return'))
ok('an empty open list keeps the current chapter',
  fallbackBlock.includes('if (open.length === 0) return'))
ok('a chapter still listed is left alone',
  /const listed = open\.some\(/u.test(fallbackBlock) && /if \(listed\) \{/u.test(fallbackBlock)
  && /if \(listed\) \{[\s\S]{0,400}return/u.test(fallbackBlock))
ok('a chapter that left the panes uses chatChapterFallback with the workspace chapter',
  fallbackBlock.includes('chatChapterFallback(open, baseChapter)'))
ok('the fallback switches the chapter and resets its target',
  fallbackBlock.includes('setChatChapter(fallback)')
  && fallbackBlock.includes('setTargetKey(chatTargetKey(chapterTarget(fallback.bookId, fallback.code)))'))
ok('the fallback effect listens to openChapters and the conversation chapter',
  /\[props\.openChapters, chatChapter, props\.chatRequest, baseChapter\.bookId, baseChapter\.code, baseChapter\.title\]/u.test(paneText))

// Every chapter-dependent read follows `chatChapter`.
ok('the chapter layout is read for the conversation chapter',
  /useChapterLayout\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('the session list is read for the conversation chapter',
  /chapterSessionOptions\(records, chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('the target list is read for the conversation chapter',
  /chatTargetsOf\(chapter, products, chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('the produced PDFs come from productsFor for the conversation chapter',
  /props\.productsFor\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('without productsFor, only the workspace chapter falls back to props.products',
  /chatKey === `\$\{props\.bookId\}\|\$\{props\.code\}` \? props\.products : \[\]/u.test(paneText))
ok('the shared prefix is read for the conversation chapter',
  /useChatPrefix\(\{[\s\S]{0,80}bookId: chatChapter\.bookId,[\s\S]{0,60}code: chatChapter\.code,/u.test(paneText))
ok('the prefix action gate reads the conversation chapter',
  /prefixAction = typeof chatChapter\.bookId === \u0027string\u0027 && chatChapter\.bookId !== \u0027\u0027/u.test(paneText))
ok('the OCR progress line names the conversation chapter',
  /OcrProgressLine, \{ target: \{ book: chatChapter\.bookId, code: chatChapter\.code \} \}/u.test(paneText))
ok('the target key starts from the conversation chapter',
  paneText.includes('useState(() => chatTargetKey(chapterTarget(chatChapter.bookId, chatChapter.code)))'))
ok('loadArtifacts follows the conversation chapter',
  /if \(typeof props\.loadArtifacts === \u0027function\u0027\) props\.loadArtifacts\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText)
  && /\[chatChapter\.bookId, chatChapter\.code, props\.loadArtifacts\]/u.test(paneText))

// Per-chapter slot memory: `{ [chatKey]: { [mode]: value } }`, and writes made
// after an await still land on the chapter they started from.
ok('picks and drafts are read through the chapter key',
  paneText.includes('const pickedValues = picked[chatKey] ?? EMPTY_SLOT_VALUES')
  && paneText.includes('const draftValues = drafts[chatKey] ?? EMPTY_SLOT_VALUES'))
ok('the panel pick writer nests under the row\'s chapter key',
  /const nextKey = `\$\{props\.bookId\}\|\$\{code\}`/u.test(paneText)
  && /setPicked\(previous => \(\{[\s\S]{0,200}\[nextKey\]: \{[\s\S]{0,120}\[row\.mode\]: row\.sessionId/u.test(paneText))
ok('a created session is written under the captured chapter key',
  /setPicked\(previous => \(\{ \.\.\.previous, \[key\]: \{ \.\.\.\(previous\[key\] \?\? EMPTY_SLOT_VALUES\), \[mode\]: id \} \}\)\)/u.test(paneText))
ok('the draft writer nests under the captured chapter key',
  /const next = \{ \.\.\.\(drafts\[key\] \?\? EMPTY_SLOT_VALUES\), \[mode\]: value \}/u.test(paneText)
  && /setDrafts\(previous => \(\{ \.\.\.previous, \[key\]: next \}\)\)/u.test(paneText)
  && /writeDrafts\(chatChapter\.bookId, chatChapter\.code, next\)/u.test(paneText))
ok('the pane opens the session panel instead of a native session select',
  /const \[sessionPanelOpen, setSessionPanelOpen\] = useState\(false\)/u.test(paneText)
  && !/format\(\u0027chatPickSession\u0027\)/u.test(paneText))
ok('a panel pick switches chapter, target, slot and closes the panel',
  /const pickSessionFromPanel = \(row, chapter\) => \{/u.test(paneText)
  && /setChatChapter\(\{ bookId, code, title \}\)/u.test(paneText)
  && /setTargetKey\(chatTargetKey\(chapterTarget\(bookId, code\)\)\)/u.test(paneText)
  && /setSlot\(row\.mode\)/u.test(paneText)
  && /setSessionPanelOpen\(false\)/u.test(paneText))
ok('the draft textarea writes through the draft helper',
  /writeDraft\(activeSlot, value\)/u.test(paneText))
ok('the scroll key names the chapter too',
  paneText.includes('const scrollKey = `${chatKey}|${activeSlot}|${effectiveId}`'))
const sendBlock = paneText.slice(paneText.indexOf('const sendDraft = async'), paneText.indexOf('const stopRun = async'))
ok('sendDraft captures the chapter and slot before awaiting',
  sendBlock.indexOf('const writeKey = chatKey') >= 0
  && sendBlock.indexOf('const writeSlot = activeSlot') >= 0
  && sendBlock.indexOf('const writeKey = chatKey') < sendBlock.indexOf('await session.prompt'), sendBlock.slice(0, 400))
ok('sendDraft clears the draft it sent, under the chapter it sent from',
  /previous\[writeKey\] \?\? EMPTY_SLOT_VALUES/u.test(sendBlock)
  && /\[writeSlot\]: \u0027\u0027/u.test(sendBlock), sendBlock)
ok('a created session is stored under the chapter that started the create',
  paneText.includes('const createKeyRef = useRef(chatKey)')
  && /createKeyRef\.current = `\$\{bookId\}\|\$\{code\}`/u.test(paneText)
  && /const key = createKeyRef\.current/u.test(paneText))
// The slot changes in exactly two ways: an explicit user action — the mode
// picker, a panel pick, and the act entry (the 答疑 guard's
// 切到习题会话并解答 hand-off, or a page act landing in its own slot)
// (boss 2026-12-12 22:1x, N1b) — or the chapter's own memory restoring the
// slot it was last on (片 C, 2026-12-14: `pdfdesk:chat-last`). Neither chapter
// switching nor the auto-fallback resets it to 答疑.
const setSlotCalls = paneText.match(/setSlot\(/gu) ?? []
ok('the slot changes only through explicit user actions or the chapter memory',
  setSlotCalls.length === 5
  && /onChange: value => setSlot\(chatSlotOf\(value\)\)/u.test(paneText)
  && /setSlot\(row\.mode\)/u.test(paneText)
  && /const exerciseSlot = chatSlotOf\('exercise'\)/u.test(paneText)
  && /setSlot\(actSlot\)/u.test(paneText)
  // 2026-12-14 (T-105): a Q&A card's 「在答疑里看」 link is the fifth one — a
  // click, not a chapter switch.
  && /const address = peekChatFocus\([\s\S]{0,400}setSlot\(chatSlotOf\('qa'\)\)/u.test(paneText)
  && /const target = chatSlotOf\(remembered\.slot\)[\s\S]{0,320}setSlot\(target\)/u.test(paneText),
  setSlotCalls)
ok('switching chapters only moves the slot through the chapter memory',
  setSlotCalls.length === 5
  && !/setSlot\(CHAT_DEFAULT_SLOT\)/u.test(paneText)
  && !/setChatChapter\(\{ \.\.\.chosen \}\)[\s\S]{0,200}setSlot\(/u.test(paneText)
  && !/setChatChapter\(fallback\)[\s\S]{0,200}setSlot\(/u.test(paneText)
  // The one effect-driven write is the remembered slot, never a bare default.
  && /const target = chatSlotOf\(remembered\.slot\)[\s\S]{0,320}setSlot\(target\)/u.test(paneText)
  && !/setSlot\(slot\)/u.test(paneText))

// The outside contract stays: one body per workspace chapter, and the
// conversation chapter must not be part of that key (it would drop the
// per-chapter memory on every switch).
const wrapperBlock = paneText.slice(paneText.indexOf('function ChatPane(props)'), paneText.indexOf('function ChatPaneBody(props)'))
ok('the body still remounts per workspace chapter',
  wrapperBlock.includes('h(ChatPaneBody, { key: `${props.bookId}|${props.code}`, ...props })'))
ok('the chat chapter is not in the outer key',
  wrapperBlock.indexOf('chatChapter') < 0, wrapperBlock)

// B: switching chapters replays the prefix read, and the old chapter's
// status/failure is dropped before the new answer; the quiet poll keeps it.
const quietBranch = prefixText.slice(
  prefixText.indexOf('if (quiet !== true) {'),
  prefixText.indexOf('return readChapterPrefix'),
)
ok('a non-quiet prefix reload drops the previous chapter\'s status and failure',
  quietBranch.indexOf('setStatus(null)') >= 0 && quietBranch.indexOf('setFailure(null)') >= 0
  && quietBranch.indexOf('setStatus(null)') < quietBranch.indexOf('setLoading(true)'), quietBranch)

/* --------------------------------------------------------------- render -- */
/** A fake `window.localStorage` backed by a Map. */
function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  }
}

let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the chapter switcher render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const originalWindow = globalThis.window
  globalThis.window = { localStorage: fakeStorage() }
  try {
    const common = {
      bookId: 'book-1',
      code: 'c04',
      title: '第4章',
      bookTitle: '代数学基础',
      products: [],
      sessionRecords: [],
    }
    const withOptions = renderToStaticMarkup(createElement(ChatPane, {
      ...common,
      openChapters: [base, fifth],
    }))
    ok('the header draws the chapter switcher', withOptions.includes('aria-label="chatChapter"')
      && withOptions.includes('title="chatChapter"'), withOptions.slice(0, 400))
    ok('every open chapter is an option', withOptions.includes('value="book-1|c04"')
      && withOptions.includes('value="book-1|c05"') && withOptions.includes('第5章'), withOptions.slice(0, 600))
    ok('the current chapter is the selected option',
      withOptions.includes('value="book-1|c04" selected=""'), withOptions.slice(0, 600))
    ok('the chapter switcher sits before the target chip',
      withOptions.indexOf('aria-label="chatChapter"') < withOptions.indexOf('aria-label="chatTarget"'), true)
    ok('the target chip starts on the current chapter\'s own PDF',
      withOptions.includes('value="book-1|c04|reader|"'), withOptions.slice(0, 900))

    const requested = renderToStaticMarkup(createElement(ChatPane, {
      ...common,
      openChapters: [base, fifth],
      chatRequest: { nonce: 1, bookId: 'book-1', code: 'c05', title: '第5章' },
    }))
    ok("the requested chapter (开始聊天) is selected before any effect runs",
      requested.includes('value="book-1|c05" selected=""'), requested.slice(0, 700))
    ok('the target chip follows the requested chapter',
      requested.includes('value="book-1|c05|reader|"'), requested.slice(0, 900))

    const noList = renderToStaticMarkup(createElement(ChatPane, common))
    ok('a caller with no open-chapter list still shows the current chapter',
      noList.includes('aria-label="chatChapter"') && noList.includes('value="book-1|c04"'), noList.slice(0, 500))
  } finally {
    globalThis.window = originalWindow
  }
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CHAPTER FAILED (${failures})`)
  process.exit(1)
}
console.log('chat chapter ok')
