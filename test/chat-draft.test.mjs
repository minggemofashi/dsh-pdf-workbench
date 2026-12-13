/**
 * The chat composer's drafts survive a remount.
 *
 *   node test/chat-draft.test.mjs
 *
 * The bug this pins: `drafts` was a plain `useState({})`, so a window switch or
 * a DSH restart emptied every composer. `features/chat/draft-store.js` is the
 * pure rule behind the fix — one key per `book|code`, a JSON object of mode →
 * text, empty values dropped, broken or foreign values ignored. The test drives
 * that rule with a fake storage (no React, no browser) and checks the pane's
 * wiring: an edit writes the chapter's key, a remount reads it back once, and a
 * send clears it.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-draft
 */
import { readFileSync } from 'node:fs'

import { attachmentDraftKey, draftKey, isEmptyDrafts, readDrafts, writeDrafts } from '../src/client/features/chat/draft-store.js'
import { CHAT_DRAFT_STORAGE } from '../src/client/shared/storage-keys.js'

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

/**
 * A localStorage stand-in: a Map with the three methods the store uses, plus
 * the `data` map so a test can inspect the exact bytes written.
 * @param {object} [initial] - starting entries.
 * @returns {object} one fake store.
 */
function createStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null
    },
    setItem(key, value) {
      data.set(key, String(value))
    },
    removeItem(key) {
      data.delete(key)
    },
  }
}

/* ------------------------------------------------------------- the key -- */

ok('the key is the prefix plus book|code',
  draftKey('book-1', 'c01') === 'pdfdesk:chat:draft:book-1|c01', draftKey('book-1', 'c01'))
ok('the key keeps book and code apart',
  draftKey('book-1', 'c02') !== draftKey('book-1', 'c01')
  && draftKey('book-2', 'c01') !== draftKey('book-1', 'c01'))
ok('a missing id has no key', draftKey('', 'c01') === '' && draftKey('book-1', '') === ''
  && draftKey(undefined, 'c01') === '' && draftKey('book-1', null) === '')
ok('the module imports the registered prefix instead of repeating it',
  readFileSync(new URL('../src/client/features/chat/draft-store.js', import.meta.url), 'utf8')
    .includes("from '../../shared/storage-keys.js'"))

/* --------------------------------------------------------- round trip -- */

const store = createStorage()
ok('writing two slots lands one JSON object under the chapter key',
  writeDrafts('book-1', 'c01', { qa: '第一问', exercise: '第一题' }, store) === true
  && store.data.size === 1
  && store.data.has('pdfdesk:chat:draft:book-1|c01'))
const stored = JSON.parse(store.data.get('pdfdesk:chat:draft:book-1|c01'))
ok('the stored shape is mode → text', stored.qa === '第一问' && stored.exercise === '第一题'
  && Object.keys(stored).length === 2, stored)
const reread = readDrafts('book-1', 'c01', store)
ok('reading it back returns the same drafts', reread.qa === '第一问' && reread.exercise === '第一题'
  && Object.keys(reread).length === 2, reread)
ok('an untouched chapter reads empty', isEmptyDrafts(readDrafts('book-1', 'c02', store)) === true)

/* ------------------------------------------------------- attachments -- */

ok('the attachment key is the slot plus .attachments',
  attachmentDraftKey('qa') === 'qa.attachments' && attachmentDraftKey('') === '',
  attachmentDraftKey('qa'))
const attached = createStorage()
const questionAttachment = { kind: 'question', id: 'q-1', label: '疑问 3', payload: { page: 12, address: 's-1.2' }, preview: '/crops/q-1.webp' }
ok('attachments round-trip beside the slot text',
  writeDrafts('book-1', 'c01', { qa: '为什么？', [attachmentDraftKey('qa')]: [questionAttachment] }, attached) === true)
const attachedBack = readDrafts('book-1', 'c01', attached)
ok('the attachment list survives with its generic shape',
  Array.isArray(attachedBack[attachmentDraftKey('qa')])
  && attachedBack[attachmentDraftKey('qa')][0].kind === 'question'
  && attachedBack[attachmentDraftKey('qa')][0].payload.address === 's-1.2'
  && attachedBack.qa === '为什么？', attachedBack)
ok('an attachment list alone is not an empty draft',
  isEmptyDrafts({ [attachmentDraftKey('qa')]: [questionAttachment] }) === false)
const emptiedAttachments = createStorage()
writeDrafts('book-1', 'c01', { [attachmentDraftKey('qa')]: [questionAttachment] }, emptiedAttachments)
writeDrafts('book-1', 'c01', { [attachmentDraftKey('qa')]: [] }, emptiedAttachments)
ok('clearing the last attachment writes an empty draft map',
  emptiedAttachments.data.get('pdfdesk:chat:draft:book-1|c01') === '{}',
  emptiedAttachments.data.get('pdfdesk:chat:draft:book-1|c01'))
const brokenAttachments = createStorage({
  'pdfdesk:chat:draft:book-1|c01': JSON.stringify({ [attachmentDraftKey('qa')]: 'not-a-list', qa: 'ok' }),
})
ok('a non-list attachment value is dropped, the text survives',
  Object.keys(readDrafts('book-1', 'c01', brokenAttachments)).length === 1
  && readDrafts('book-1', 'c01', brokenAttachments).qa === 'ok',
  readDrafts('book-1', 'c01', brokenAttachments))

/* ------------------------------------------------------- empty values -- */

const cleaned = createStorage()
writeDrafts('book-1', 'c01', { qa: '留下', exercise: '' }, cleaned)
ok('an empty slot is not written',
  JSON.parse(cleaned.data.get('pdfdesk:chat:draft:book-1|c01')).exercise === undefined
  && readDrafts('book-1', 'c01', cleaned).qa === '留下',
  cleaned.data.get('pdfdesk:chat:draft:book-1|c01'))
const emptied = createStorage()
writeDrafts('book-1', 'c01', { qa: '旧稿' }, emptied)
writeDrafts('book-1', 'c01', { qa: '' }, emptied)
ok('clearing the only slot leaves an empty draft map',
  isEmptyDrafts(readDrafts('book-1', 'c01', emptied)) === true
  && emptied.data.get('pdfdesk:chat:draft:book-1|c01') === '{}',
  emptied.data.get('pdfdesk:chat:draft:book-1|c01'))
ok('isEmptyDrafts knows empty maps, empty strings and garbage',
  isEmptyDrafts({}) === true && isEmptyDrafts({ qa: '' }) === true
  && isEmptyDrafts(null) === true && isEmptyDrafts(undefined) === true
  && isEmptyDrafts({ qa: 'x' }) === false && isEmptyDrafts({ qa: '', exercise: 'y' }) === false)

/* ------------------------------------------------------ broken values -- */

const broken = createStorage({
  'pdfdesk:chat:draft:book-1|c01': '{not json',
  'pdfdesk:chat:draft:book-1|c02': '[]',
  'pdfdesk:chat:draft:book-1|c03': '42',
  'pdfdesk:chat:draft:book-1|c04': 'null',
  'pdfdesk:chat:draft:book-1|c05': '{"qa":42,"exercise":"ok","guide":null,"bad":{}}',
  'pdfdesk:chat:draft:book-1|c06': '{"qa":""}',
})
ok('broken JSON reads empty, not a throw', isEmptyDrafts(readDrafts('book-1', 'c01', broken)) === true)
ok('an array is not a draft map', isEmptyDrafts(readDrafts('book-1', 'c02', broken)) === true)
ok('a number is not a draft map', isEmptyDrafts(readDrafts('book-1', 'c03', broken)) === true)
ok('null is not a draft map', isEmptyDrafts(readDrafts('book-1', 'c04', broken)) === true)
const mixed = readDrafts('book-1', 'c05', broken)
ok('non-string values are dropped, the string ones survive',
  mixed.exercise === 'ok' && Object.keys(mixed).length === 1, mixed)
ok('a stored empty string is not a draft', isEmptyDrafts(readDrafts('book-1', 'c06', broken)) === true)
ok('a getItem that throws reads empty',
  isEmptyDrafts(readDrafts('book-1', 'c01', {
    getItem() {
      throw new Error('blocked')
    },
  })) === true)

/* --------------------------------------------------------- isolation --- */

const shared = createStorage()
writeDrafts('book-1', 'c01', { qa: '书一第一章' }, shared)
writeDrafts('book-1', 'c02', { qa: '书一第二章' }, shared)
writeDrafts('book-2', 'c01', { qa: '书二第一章' }, shared)
ok('two chapters of one book keep their own drafts',
  readDrafts('book-1', 'c01', shared).qa === '书一第一章'
  && readDrafts('book-1', 'c02', shared).qa === '书一第二章'
  && shared.data.size === 3)
ok('the same chapter code in another book keeps its own draft',
  readDrafts('book-2', 'c01', shared).qa === '书二第一章')

/* --------------------------------------------------------- the guards -- */

const guarded = createStorage()
const getCalls = []
const watched = {
  getItem(key) {
    getCalls.push(key)
    return null
  },
  setItem(key, value) {
    getCalls.push(key)
    guarded.setItem(key, value)
  },
}
ok('a missing book or code reads nothing',
  isEmptyDrafts(readDrafts('', 'c01', watched)) === true
  && isEmptyDrafts(readDrafts('book-1', '', watched)) === true
  && getCalls.length === 0, getCalls)
ok('a missing book or code writes nothing',
  writeDrafts('', 'c01', { qa: 'x' }, watched) === false
  && writeDrafts('book-1', '', { qa: 'x' }, watched) === false
  && getCalls.length === 0 && guarded.data.size === 0, getCalls)
const angry = {
  setItem() {
    throw new Error('quota')
  },
}
let threw = false
let wrote = true
try {
  wrote = writeDrafts('book-1', 'c01', { qa: 'x' }, angry)
} catch {
  threw = true
}
ok('a setItem that throws returns false and does not throw', threw === false && wrote === false)
ok('no storage at all is the empty read and a refused write',
  isEmptyDrafts(readDrafts('book-1', 'c01', null)) === true
  && writeDrafts('book-1', 'c01', { qa: 'x' }, null) === false)

/* --------------------------------------------------- the default store -- */

const originalWindow = globalThis.window
const page = createStorage()
try {
  globalThis.window = { localStorage: page }
  ok('a call without a storage uses window.localStorage',
    writeDrafts('book-1', 'c01', { qa: '默认' }) === true
    && readDrafts('book-1', 'c01').qa === '默认'
    && page.data.has('pdfdesk:chat:draft:book-1|c01'), [...page.data.keys()])
} finally {
  globalThis.window = originalWindow
}

/* ------------------------------------------------------ the pane wiring -- */

const pane = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
ok('the pane imports the store, not the key', pane.includes("from './draft-store.js'"))
ok('an edit writes the same values it puts in state',
  /const next = \{ \.\.\.\(drafts\[key\] \?\? EMPTY_SLOT_VALUES\), \[mode\]: value \}\s*writeDrafts\(chatChapter\.bookId, chatChapter\.code, next\)/u
    .test(pane))
ok('a remount reads the chapter once and never replaces typed text',
  /const draftsRead = useRef\(new Set\(\)\)/u.test(pane)
  && /if \(draftsRead\.current\.has\(key\)\) return/u.test(pane)
  && /previous\[key\] === undefined\s*\? \{ \.\.\.previous, \[key\]: \{ \.\.\.EMPTY_SLOT_VALUES, \.\.\.stored \} \}/u.test(pane))
ok('a send clears storage together with the consumed slot',
  /writeDrafts\(writeBookId, writeCode, cleared\)/u.test(pane)
  && /const writeBookId = chatChapter\.bookId/u.test(pane))
ok('the pane itself writes no storage key literal',
  !/pdfdesk:chat:draft/u.test(pane) && !/localStorage\s*\./u.test(pane))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT DRAFT FAILED (${failures})`)
  process.exit(1)
}
console.log('chat draft ok')
