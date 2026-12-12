/**
 * The chat session panel's grouping model (`session-groups.js`).
 *
 *   node test/chat-session-groups.test.mjs
 *
 * One pure function, seven groups of checks: the Record read filter, the
 * current-book filter, the chapter/mode/updatedAt order, search, empty-group
 * omission and `total`, de-duplication, and the malformed-input / pure-module
 * guards. Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-session-groups
 */
import { readFileSync } from 'node:fs'

import { bookSessionGroups, flattenSessionGroups } from '../src/client/features/chat/session-groups.js'
import { CHAT_SLOTS } from '../src/client/shared/session-modes.js'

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

/* ----------------------------------------------------------- fixtures -- */
const BOOK = 'book-1'
const chapters = [
  { code: 'c01', title: '第一章 集合' },
  { code: 'c02', title: '第二章 函数' },
  { code: 'c03', title: '第三章 极限' },
]

/** One Record with the fields the panel reads; `extra` changes one dimension. */
function rec(sessionId, code, mode, updatedAt, extra = {}) {
  return {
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
    ...extra,
  }
}

const records = [
  rec('s-general', 'c01', 'general', 100, { title: '[书 c01] 会话 A' }),
  rec('s-extract', 'c01', 'extract', 60, { title: '[书 c01] 提取' }),
  rec('s-qa-2', 'c01', 'qa', 300, { title: '答疑 二', running: true }),
  rec('s-qa-1', 'c01', 'qa', 200, { title: '答疑 一', displayTitle: '答疑 一（显示名）' }),
  rec('s-guide', 'c02', 'guide', 50, { title: '[书 c02] 导读' }),
  rec('s-ex', 'c02', 'exercise', 80, { title: '[书 c02] 习题 B' }),
  rec('s-c03', 'c03', 'qa', 120, { title: '[书 c03] 答疑' }),
  // Not part of the panel: a provenance-only row, a product row, a code the
  // chapter list does not know, another book (twice), and an unknown mode.
  rec('s-unlisted', 'c01', 'qa', 400, { listed: false, title: '未列出' }),
  rec('s-product', 'c01', 'qa', 500, { artifact: '笔记', title: '产物会话' }),
  rec('s-unknown-chapter', 'c99', 'qa', 600, { title: '没有章节' }),
  rec('s-other-book-code', 'c09', 'qa', 610, { bookId: 'book-2', title: '另一本' }),
  rec('s-other-book-same-code', 'c01', 'qa', 620, { bookId: 'book-2', title: '另一本同码' }),
  rec('s-weird-mode', 'c01', 'revision', 630, { title: '未知模式' }),
]

const base = bookSessionGroups(records, chapters, '', BOOK)

/* ---------------------------------------------------- read + book filter -- */
ok('the whole tree lives in one object with total and groups',
  Object.keys(base).sort().join('|') === 'groups|total', Object.keys(base))
ok('the read filter drops unlisted, product, unknown-chapter, other-book and unknown-mode rows',
  base.total === 7 && base.groups.length === 3, base)
ok('an unlisted record is not a row', !flattenSessionGroups(base).some(row => row.sessionId === 's-unlisted'))
ok('a product record (artifact) is not a row', !flattenSessionGroups(base).some(row => row.sessionId === 's-product'))
ok('a code outside the chapter list is not a row',
  !flattenSessionGroups(base).some(row => row.sessionId === 's-unknown-chapter'))
ok('another book\'s row with an unknown code is not a row',
  !flattenSessionGroups(base).some(row => row.sessionId === 's-other-book-code'))
ok('another book\'s row with the same code is filtered by bookId',
  !flattenSessionGroups(base).some(row => row.sessionId === 's-other-book-same-code'))
ok('an unknown mode is not placed under a heading',
  !flattenSessionGroups(base).some(row => row.sessionId === 's-weird-mode'))

// A chapter row may carry its own bookId, so the filter works without the
// fourth argument too.
const ownedChapters = chapters.map(chapter => ({ ...chapter, bookId: BOOK }))
const owned = bookSessionGroups(records, ownedChapters, '')
ok('a chapter row carrying bookId also filters the current book',
  owned.total === 7 && !flattenSessionGroups(owned).some(row => row.sessionId === 's-other-book-same-code'), owned)
ok('the fourth argument is authoritative over a chapter row bookId',
  bookSessionGroups(records, chapters.map(chapter => ({ ...chapter, bookId: 'book-2' })), '', BOOK).total === 7)
// Without a book id the code is the only separator: document the contract the
// integration must honour by passing the book id.
const codeOnly = bookSessionGroups(records, chapters, '')
ok('without a book id the chapter code is the only book separator',
  codeOnly.total === 8
  && flattenSessionGroups(codeOnly).some(row => row.sessionId === 's-other-book-same-code'), codeOnly)
ok('a missing bookId on the record does not match a known book',
  bookSessionGroups([rec('s-no-book', 'c01', 'qa', 1, { bookId: undefined })], chapters, '', BOOK).total === 0)

/* -------------------------------------------------------- order -- */
ok('chapters follow the caller\'s chapter list',
  base.groups.map(group => group.code).join('|') === 'c01|c02|c03', base.groups.map(group => group.code))
ok('c01 lists its modes in ALL_MODES order',
  base.groups[0].modes.map(group => group.mode).join('|') === 'general|extract|qa',
  base.groups[0].modes.map(group => group.mode))
ok('c02 lists exercise before guide (ALL_MODES order)',
  base.groups[1].modes.map(group => group.mode).join('|') === 'exercise|guide',
  base.groups[1].modes.map(group => group.mode))
ok('rows inside a mode are newest first',
  base.groups[0].modes.find(group => group.mode === 'qa').rows.map(row => row.sessionId).join('|') === 's-qa-2|s-qa-1',
  base.groups[0].modes.find(group => group.mode === 'qa').rows.map(row => row.sessionId))
ok('the chapter list, not the Record order, decides chapter order',
  bookSessionGroups(records, [chapters[1], chapters[0]], '', BOOK).groups.map(group => group.code).join('|') === 'c02|c01')
ok('a chapter title that is not a string reads as the empty string',
  bookSessionGroups([rec('s-no-title', 'c09', 'general', 1)], [{ code: 'c09' }], '', BOOK).groups[0].title === '',
  bookSessionGroups([rec('s-no-title', 'c09', 'general', 1)], [{ code: 'c09' }], '', BOOK).groups[0].title)
ok('the mode group carries the modeText word',
  base.groups[0].modes.find(group => group.mode === 'qa').modeText === '答疑',
  base.groups[0].modes.find(group => group.mode === 'qa').modeText)

/* ------------------------------------------------- chat slot filter -- */
// The chat panel passes `CHAT_SLOTS` (N7b: 答疑 / 习题). A known mode that list
// omits is folded into its slot — 会话 (general) and the legacy extract/guide
// rows now sit under 答疑 — while an unknown mode has no heading and is skipped.
ok('the caller can limit the tree to the chat slots',
  CHAT_SLOTS.join('|') === 'qa|exercise')
const chatOnly = bookSessionGroups(records, chapters, '', BOOK, CHAT_SLOTS)
ok('the chat slots fold the legacy general/extract/guide rows into 答疑',
  chatOnly.total === 7
  && !chatOnly.groups.some(group => group.modes.some(mode => mode.mode === 'general'
    || mode.mode === 'extract' || mode.mode === 'guide')), chatOnly)
ok('the chat tree keeps the caller\'s slot order',
  chatOnly.groups.map(group => group.code).join('|') === 'c01|c02|c03'
  && chatOnly.groups[0].modes.map(group => group.mode).join('|') === 'qa'
  && chatOnly.groups[1].modes.map(group => group.mode).join('|') === 'qa|exercise', chatOnly.groups)
const foldedGeneral = flattenSessionGroups(chatOnly).find(row => row.sessionId === 's-general')
ok('an old 会话 row is re-keyed to the qa slot and keeps its title',
  foldedGeneral !== undefined && foldedGeneral.mode === 'qa'
  && foldedGeneral.title === '[书 c01] 会话 A' && foldedGeneral.modeText === '答疑', foldedGeneral)
ok('an unknown mode is still not placed under a chat heading',
  !flattenSessionGroups(chatOnly).some(row => row.sessionId === 's-weird-mode'))
ok('a chat tree with no slots is empty',
  bookSessionGroups(records, chapters, '', BOOK, []).total === 0)

/* ------------------------------------------------------- row shape -- */
const row = base.groups[0].modes.find(group => group.mode === 'qa').rows[0]
ok('a row carries exactly the seven documented fields',
  JSON.stringify(Object.keys(row).sort()) === '["displayTitle","mode","modeText","running","sessionId","title","updatedAt"]',
  Object.keys(row))
ok('the row keeps the raw title and the display title apart',
  row.title === '答疑 二' && row.displayTitle === '', row)
const displayRow = base.groups[0].modes.find(group => group.mode === 'qa').rows[1]
ok('displayTitle is preserved when present',
  displayRow.displayTitle === '答疑 一（显示名）' && displayRow.title === '答疑 一', displayRow)
ok('running reaches the row as a boolean',
  row.running === true && displayRow.running === false, [row.running, displayRow.running])
ok('the row carries the title-derived mode word', row.modeText === '答疑', row.modeText)

/* ----------------------------------------------------------- search -- */
const search = query => bookSessionGroups(records, chapters, query, BOOK)
const qaSearch = search('答疑')
ok('a mode word matches its rows across chapters',
  qaSearch.total === 3 && qaSearch.groups.map(group => group.code).join('|') === 'c01|c03', qaSearch)
ok('a chapter title matches every row of that chapter',
  search('第一章').total === 4 && search('第一章').groups.length === 1
  && search('第一章').groups[0].code === 'c01', search('第一章'))
ok('a mode id matches case-insensitively', search('QA').total === 3 && search('qa').total === 3)
ok('a display title matches its row', search('显示名').total === 1
  && flattenSessionGroups(search('显示名'))[0].sessionId === 's-qa-1', search('显示名'))
ok('a chapter title in the query keeps both of its modes',
  search('函数').total === 2 && search('函数').groups[0].modes.map(group => group.mode).join('|') === 'exercise|guide',
  search('函数'))
ok('a Latin mode word is found case-insensitively', search('EXERCISE').total === 1)
ok('a query that matches nothing returns an empty tree',
  search('不存在').total === 0 && search('不存在').groups.length === 0, search('不存在'))
ok('a whitespace-only query reads as empty', search('   ').total === 7)
ok('a non-string query reads as empty', search(42).total === 7)
ok('the original tree is not mutated by a search',
  base.total === 7 && base.groups.length === 3, base)
ok('groups with no matching row are not emitted',
  search('第三章').groups.map(group => group.code).join('|') === 'c03', search('第三章').groups)

/* ------------------------------------------------------- deduplication -- */
const duplicated = bookSessionGroups([
  rec('s-dup', 'c01', 'qa', 10, { title: '旧标题' }),
  rec('s-dup', 'c01', 'qa', 20, { title: '新标题' }),
], chapters, '', BOOK)
ok('a stale duplicate Record is one row', duplicated.total === 1
  && flattenSessionGroups(duplicated).length === 1, duplicated)
ok('the newest duplicate wins', flattenSessionGroups(duplicated)[0].title === '新标题',
  flattenSessionGroups(duplicated)[0])
const crossChapter = bookSessionGroups([
  rec('s-multi', 'c01', 'qa', 1),
  rec('s-multi', 'c02', 'qa', 2),
], chapters, '', BOOK)
ok('the same session placed on two chapters keeps one row per chapter',
  crossChapter.total === 2
  && crossChapter.groups.every(group => group.modes[0].rows[0].sessionId === 's-multi'), crossChapter)
const filteredDuplicate = bookSessionGroups([
  rec('s-dup2', 'c01', 'qa', 10, { title: '旧标题' }),
  rec('s-dup2', 'c01', 'qa', 20, { title: '匹配词' }),
], chapters, '匹配词', BOOK)
ok('a filtered-out duplicate does not hide a matching one',
  filteredDuplicate.total === 1 && flattenSessionGroups(filteredDuplicate)[0].title === '匹配词', filteredDuplicate)

/* ------------------------------------------------------------ flatten -- */
const flat = flattenSessionGroups(base)
ok('flatten returns every row in display order',
  flat.map(item => item.sessionId).join('|') === 's-general|s-extract|s-qa-2|s-qa-1|s-ex|s-guide|s-c03',
  flat.map(item => item.sessionId))
ok('flatten accepts a bare groups array', flattenSessionGroups(base.groups).length === 7)
ok('flatten of nothing is empty',
  flattenSessionGroups(null).length === 0 && flattenSessionGroups({}).length === 0)

/* ---------------------------------------------------- malformed input -- */
for (const [name, value] of [
  ['null', null],
  ['undefined', undefined],
  ['a string', 'nope'],
  ['an object', {}],
]) {
  const result = bookSessionGroups(value, chapters, '', BOOK)
  ok(`bad records (${name}) are an empty tree`,
    result.total === 0 && result.groups.length === 0, result)
}
for (const [name, value] of [
  ['null', null],
  ['undefined', undefined],
  ['a string', 'nope'],
]) {
  const result = bookSessionGroups(records, value, '', BOOK)
  ok(`bad chapters (${name}) are an empty tree`,
    result.total === 0 && result.groups.length === 0, result)
}
const garbage = bookSessionGroups([
  null,
  1,
  'x',
  {},
  { listed: true, artifact: '', code: 'c01', mode: 'qa' },
  { listed: true, artifact: '', code: 'c01', mode: 'qa', sessionId: '' },
  { listed: true, artifact: '', code: '', mode: 'qa', sessionId: 's-empty-code' },
  { listed: true, artifact: '', code: 'c01', mode: 'qa', sessionId: 's-ok', bookId: BOOK, updatedAt: 'now' },
], [null, 1, { code: '' }, { code: 'c01', title: '第一章' }], '', BOOK)
ok('garbage Records and chapter rows never throw',
  garbage.total === 1 && flattenSessionGroups(garbage)[0].sessionId === 's-ok', garbage)
ok('a non-numeric updatedAt reads as 0',
  flattenSessionGroups(garbage)[0].updatedAt === 0, flattenSessionGroups(garbage)[0])
const duplicateChapter = bookSessionGroups(records, [
  { code: 'c01', title: '第一章' },
  { code: 'c01', title: '重复章' },
], '', BOOK)
ok('a duplicated chapter code keeps the first row',
  duplicateChapter.groups.length === 1 && duplicateChapter.groups[0].title === '第一章', duplicateChapter.groups)

/* ----------------------------------------------------------- purity -- */
const source = readFileSync(new URL('../src/client/features/chat/session-groups.js', import.meta.url), 'utf8')
ok('the model imports only the shared mode table',
  /from '\.\.\/\.\.\/shared\/session-modes\.js'/u.test(source)
  && (source.match(/^import /gmu) ?? []).length === 1, source.slice(0, 400))
ok('the model is pure: no window, storage, document, React or fetch',
  !/\bwindow\.|localStorage|\bdocument\.|from 'react'|fetch\s*\(/u.test(source))
ok('the model has no React hooks', !/\buseState\b|\buseEffect\b/u.test(source))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT SESSION GROUPS FAILED (${failures})`)
  process.exit(1)
}
console.log('chat session groups ok')
