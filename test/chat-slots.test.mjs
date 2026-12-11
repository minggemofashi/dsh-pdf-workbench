/**
 * N6a: the chat pane now offers exactly three slots — 会话 / 答疑 / 习题.
 *
 *   node test/chat-slots.test.mjs
 *
 * 提取 was removed from the chat UI and 导读 became the reader's chapter-note
 * task, so neither is a chat slot any more. Their old sessions must stay
 * readable and parseable: `ALL_MODES` / `TITLE_MODE` keep all five modes, and
 * only the chat surface narrows. This file checks the shared slot table, the
 * legacy-mode normaliser, the pane's slot/draft/picker wiring, the filtered
 * session-panel tree (pure + SSR), the reader side 会话 menu, the chapter
 * session panel, and the locale keys that must survive.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-slots
 */
import { readFileSync } from 'node:fs'

import {
  ALL_MODES,
  CHAT_DEFAULT_SLOT,
  CHAT_SLOTS,
  MODES,
  TITLE_MODE,
  chatSlotOf,
} from '../src/client/shared/session-modes.js'
import {
  CHAT_DEFAULT_SLOT as PANE_DEFAULT_SLOT,
  CHAT_SLOTS as PANE_CHAT_SLOTS,
  chapterSessionOptions,
} from '../src/client/features/chat/pane.js'
import { bookSessionGroups } from '../src/client/features/chat/session-groups.js'
import { ChatSessionPanel } from '../src/client/features/chat/session-panel.js'
import { ChapterSessions } from '../src/client/features/sessions/dialogs.js'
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

/* ------------------------------------------------------- shared table -- */
ok('the chat slots are exactly general / qa / exercise',
  Array.isArray(CHAT_SLOTS) && CHAT_SLOTS.join('|') === 'general|qa|exercise', CHAT_SLOTS)
ok('a fresh chat opens on qa', CHAT_DEFAULT_SLOT === 'qa' && CHAT_SLOTS.includes(CHAT_DEFAULT_SLOT), CHAT_DEFAULT_SLOT)
ok('extract and guide are not chat slots',
  !CHAT_SLOTS.includes('extract') && !CHAT_SLOTS.includes('guide'))

/* ------------------------------------------------- legacy-mode mapping -- */
for (const mode of ['general', 'qa', 'exercise']) {
  ok(`chatSlotOf keeps the ${mode} slot`, chatSlotOf(mode) === mode, chatSlotOf(mode))
}
ok('an old extract session falls back to the default slot',
  chatSlotOf('extract') === CHAT_DEFAULT_SLOT, chatSlotOf('extract'))
ok('an old guide session falls back to the default slot',
  chatSlotOf('guide') === CHAT_DEFAULT_SLOT, chatSlotOf('guide'))
ok('an unknown or missing mode falls back to the default slot',
  chatSlotOf('revision') === CHAT_DEFAULT_SLOT
  && chatSlotOf('') === CHAT_DEFAULT_SLOT
  && chatSlotOf() === CHAT_DEFAULT_SLOT
  && chatSlotOf(null) === CHAT_DEFAULT_SLOT
  && chatSlotOf(42) === CHAT_DEFAULT_SLOT,
  [chatSlotOf(''), chatSlotOf(), chatSlotOf(null), chatSlotOf(42)])

// Narrowing the UI must not narrow the data: old titles still parse and old
// records still map to a mode word.
ok('ALL_MODES still carries all five modes for old records',
  ALL_MODES.join('|') === 'general|extract|qa|exercise|guide', ALL_MODES)
ok('the old title words still parse',
  TITLE_MODE.extract === '提取' && TITLE_MODE.guide === '导读'
  && MODES.includes('extract') && MODES.includes('guide'), { extract: TITLE_MODE.extract, guide: TITLE_MODE.guide })

/* --------------------------------------------------------- pane slots -- */
ok('the pane derives its three specs from the shared slot list',
  PANE_CHAT_SLOTS.map(item => item.mode).join('|') === 'general|qa|exercise'
  && PANE_CHAT_SLOTS.length === 3
  && PANE_CHAT_SLOTS.every(item => item.labelKey === `mode.${item.mode}`), PANE_CHAT_SLOTS)
ok('the pane shares the default slot', PANE_DEFAULT_SLOT === CHAT_DEFAULT_SLOT)

const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
ok('the active slot is normalised through chatSlotOf',
  /const activeSlot = chatSlotOf\(slot\)/u.test(paneText))
ok('the picker writes only a chat slot',
  /onChange: value => setSlot\(chatSlotOf\(value\)\)/u.test(paneText))
ok('the draft/pick key set is built from the three chat slots',
  /Object\.fromEntries\(CHAT_SLOTS\.map\(item => \[item\.mode, ''\]\)\)/u.test(paneText)
  && /Object\.fromEntries\(CHAT_SLOTS\.map\(item => \[item\.mode, sessionsForSlot\(sessions, item\.mode\)\]\)\)/u.test(paneText))
ok('the pane no longer keys any slot set from ALL_MODES',
  !paneText.includes('ALL_MODES.map'))
ok('the mode picker offers exactly the three slots',
  /options: CHAT_SLOTS\.map\(item => \(\{ value: item\.mode, label: format\(item\.labelKey\) \}\)\)/u.test(paneText))
ok('the pane no longer renders the extract/guide mode labels',
  !paneText.includes("mode.extract") && !paneText.includes("mode.guide"))
ok('both chat session trees (panel and context lookup) pass only the chat slots',
  (paneText.match(/bookSessionGroups\([^)]*CHAT_SLOT_MODES\)/gu) ?? []).length === 2,
  paneText.match(/bookSessionGroups\([^)]*\)/gu))
ok('a panel pick can only pick a chat slot',
  /!CHAT_SLOT_MODES\.includes\(mode\)\) return/u.test(paneText))

const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
ok('the reader side 会话 menu starts only chat-slot conversations',
  sideText.includes("import { CHAT_SLOTS } from '../../shared/session-modes.js'")
  && sideText.includes('...CHAT_SLOTS.map(mode => ({')
  && sideText.includes('separatorBefore: mode === CHAT_SLOTS[0]')
  && !/\bMODES\b/u.test(sideText),
  sideText.slice(sideText.indexOf("import { CHAT_SLOTS }"), sideText.indexOf("import { CHAT_SLOTS }") + 120))

const dialogsText = readFileSync(new URL('../src/client/features/sessions/dialogs.js', import.meta.url), 'utf8')
ok('the chapter session panel lists only chat-slot groups',
  dialogsText.includes("import { CHAT_SLOTS, SESSION_TIERS } from '../../shared/session-modes.js'")
  && /const requested = Array\.isArray\(props\.modes\) \? props\.modes : CHAT_SLOTS/u.test(dialogsText)
  && /const modes = requested\.filter\(mode => CHAT_SLOTS\.includes\(mode\)\)/u.test(dialogsText)
  && !/\bMODES\b/u.test(dialogsText))

/* ------------------------------------------- chat panel tree filtering -- */
const BOOK = 'book-1'
const chapters = [{ code: 'c01', title: '第一章' }, { code: 'c02', title: '第二章' }]
const rec = (sessionId, code, mode, updatedAt) => ({
  sessionId,
  bookId: BOOK,
  code,
  artifact: '',
  mode,
  listed: true,
  title: `[书 ${code}] ${mode}`,
  displayTitle: '',
  running: false,
  updatedAt,
})
const records = [
  rec('s-general', 'c01', 'general', 10),
  rec('s-extract', 'c01', 'extract', 20),
  rec('s-qa', 'c01', 'qa', 30),
  rec('s-exercise', 'c01', 'exercise', 40),
  rec('s-guide', 'c02', 'guide', 50),
]
const allTree = bookSessionGroups(records, chapters, '', BOOK)
ok('the generic grouping still sees all five modes (old records are not dropped)',
  allTree.total === 5, allTree)
const chatTree = bookSessionGroups(records, chapters, '', BOOK, CHAT_SLOTS)
ok('the chat grouping drops extract and guide',
  chatTree.total === 3
  && chatTree.groups.length === 1
  && chatTree.groups[0].modes.map(group => group.mode).join('|') === 'general|qa|exercise',
  chatTree)
ok('old chapter sessions remain parseable for the session surfaces',
  chapterSessionOptions(records, BOOK, 'c01').some(row => row.mode === 'extract'),
  chapterSessionOptions(records, BOOK, 'c01').map(row => row.mode))

/* ------------------------------------------------------------- locale -- */
ok('the old mode keys survive in both languages',
  zh['mode.extract'] === '提取' && zh['mode.guide'] === '导读'
  && en['mode.extract'] === 'Extract' && en['mode.guide'] === 'Guide',
  [zh['mode.extract'], zh['mode.guide'], en['mode.extract'], en['mode.guide']])
ok('the three chat-slot labels survive in both languages',
  zh['mode.general'] === '会话' && zh['mode.qa'] === '答疑' && zh['mode.exercise'] === '习题'
  && en['mode.general'] === 'Session' && en['mode.qa'] === 'Q&A' && en['mode.exercise'] === 'Exercises',
  [zh['mode.general'], zh['mode.qa'], zh['mode.exercise'], en['mode.general'], en['mode.qa'], en['mode.exercise']])
ok('the prefix hint no longer names the two removed chat slots',
  !zh.chatPrefixMissing.includes('提取') && !zh.chatPrefixMissing.includes('导读')
  && !/extract|guide/iu.test(en.chatPrefixMissing),
  [zh.chatPrefixMissing, en.chatPrefixMissing])
ok('the prefix hint still names the three chat slots',
  zh.chatPrefixMissing.includes('会话') && zh.chatPrefixMissing.includes('答疑')
  && zh.chatPrefixMissing.includes('习题')
  && /session/iu.test(en.chatPrefixMissing) && /Q&A/u.test(en.chatPrefixMissing)
  && /exercise/iu.test(en.chatPrefixMissing),
  [zh.chatPrefixMissing, en.chatPrefixMissing])

/* ----------------------------------------------------------------- SSR -- */
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the chat panel SSR check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const html = renderToStaticMarkup(createElement(ChatSessionPanel, {
    open: true,
    groups: chatTree,
    current: 's-qa',
    labels: {
      title: '选择会话',
      search: '搜索',
      close: '关闭',
      empty: '空',
      modes: { general: '会话', qa: '答疑', exercise: '习题' },
    },
    onClose: () => {},
  }))
  ok('the chat panel renders the three chat-slot rows',
    html.includes('data-session-id="s-general"') && html.includes('data-session-id="s-qa"')
    && html.includes('data-session-id="s-exercise"'), html.slice(0, 600))
  ok('the chat panel never renders an extract/guide row',
    !html.includes('data-session-id="s-extract"') && !html.includes('data-session-id="s-guide"'))
  ok('the chat panel never renders an extract/guide heading',
    html.includes('data-mode="general"') && html.includes('data-mode="qa"')
    && html.includes('data-mode="exercise"')
    && !html.includes('data-mode="extract"') && !html.includes('data-mode="guide"'), html.slice(0, 900))

  // The reader's chapter session panel is handed `ALL_MODES` by its current
  // caller; it must still show only the three chat groups and their new-row
  // menus, never the old extract/guide groups or their sessions.
  const legacyGroups = Object.fromEntries(ALL_MODES.map(mode => [mode, []]))
  legacyGroups.extract = [{ id: 's-old-extract', title: '旧提取', displayTitle: '旧提取会话', updatedAt: 1 }]
  legacyGroups.guide = [{ id: 's-old-guide', title: '旧导读', displayTitle: '旧导读会话', updatedAt: 2 }]
  const chapterHtml = renderToStaticMarkup(createElement(ChapterSessions, {
    chapter: { code: 'c01', title: '第一章' },
    bookId: BOOK,
    groups: legacyGroups,
    modes: ALL_MODES,
    loaded: false,
    available: false,
    open: true,
    creatingMode: '',
    error: '',
    errorSession: null,
    renaming: null,
    onToggle: () => {},
  }))
  ok('the chapter session panel drops the extract/guide groups',
    chapterHtml.includes('mode.general') && chapterHtml.includes('mode.qa')
    && chapterHtml.includes('mode.exercise')
    && !chapterHtml.includes('mode.extract') && !chapterHtml.includes('mode.guide')
    && !chapterHtml.includes('旧提取会话') && !chapterHtml.includes('旧导读会话'), chapterHtml.slice(0, 900))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT SLOTS FAILED (${failures})`)
  process.exit(1)
}
console.log('chat slots ok')
