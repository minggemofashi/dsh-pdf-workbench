/**
 * Chat: the conversation a chapter was last on (片 C, 2026-12-14).
 *
 *   node test/chat-last-session.test.mjs
 *
 * Two halves, both plain Node:
 *   1. `shared/chat-last.js` against a fake `window.localStorage`: the shape it
 *      writes, one entry per `book|code`, the 200-chapter cap, and every way a
 *      broken or unreadable store must read as "no memory" instead of throwing;
 *   2. the wiring in `features/chat/pane.js`: the restore effect seeds the slot
 *      and the pick (without overwriting a pick this mount already made), and
 *      the record effect writes the conversation the pane is showing. These are
 *      static checks on purpose: no browser is available here.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-last-session
 */
import { readFileSync } from 'node:fs'

import { readChatLastSession, rememberChatLastSession } from '../src/client/shared/chat-last.js'
import { CHAT_LAST_KEY } from '../src/client/shared/storage-keys.js'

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

/** A fake `window.localStorage` backed by a Map. */
function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  }
}

const storage = fakeStorage()
globalThis.window = { localStorage: storage }

/** The parsed value the module last wrote. */
function storedValue() {
  const raw = storage.getItem(CHAT_LAST_KEY)
  return raw === null ? null : JSON.parse(raw)
}

/** Put one raw value under the key, as a corrupt or hand-edited store would. */
function storeRaw(value) {
  storage.setItem(CHAT_LAST_KEY, value)
}

const asJson = value => JSON.stringify(value)

/* --------------------------------------------------------------- module -- */
ok('the key is the one this slice owns', CHAT_LAST_KEY === 'pdfdesk:chat-last', CHAT_LAST_KEY)

// 1. nothing written reads as no memory; one write round-trips.
storage.store.clear()
ok('a chapter that was never written has no memory', readChatLastSession('book-1', 'c01') === null, readChatLastSession('book-1', 'c01'))
rememberChatLastSession('book-1', 'c01', { slot: 'exercise', sessionId: 's-ex' })
ok('a write reads back as its slot and session',
  asJson(readChatLastSession('book-1', 'c01')) === asJson({ slot: 'exercise', sessionId: 's-ex' }),
  readChatLastSession('book-1', 'c01'))
ok('the stored value is the versioned chapter map',
  asJson(storedValue()) === asJson({ v: 1, chapters: { 'book-1|c01': { slot: 'exercise', sessionId: 's-ex' } } }),
  storedValue())

// 2. chapters are independent; rewriting one keeps a single, newest entry.
rememberChatLastSession('book-1', 'c02', { slot: 'qa', sessionId: 's-2' })
ok('another chapter does not overwrite the first',
  readChatLastSession('book-1', 'c01')?.sessionId === 's-ex' && readChatLastSession('book-1', 'c02')?.sessionId === 's-2',
  Object.keys(storedValue().chapters))
rememberChatLastSession('book-1', 'c01', { slot: 'qa', sessionId: 's-1b' })
ok('rewriting a chapter keeps one entry with its newest value',
  Object.keys(storedValue().chapters).length === 2
  && readChatLastSession('book-1', 'c01')?.slot === 'qa'
  && readChatLastSession('book-1', 'c01')?.sessionId === 's-1b',
  storedValue())
ok('the rewritten chapter moves to the end of the map',
  Object.keys(storedValue().chapters).join(',') === 'book-1|c02,book-1|c01',
  Object.keys(storedValue().chapters))
ok('book and chapter ids both name the entry',
  readChatLastSession('book-2', 'c01') === null && readChatLastSession('book-1', 'c03') === null)

// 3. more than 200 chapters keeps the 200 newest and drops the oldest.
storage.store.clear()
for (let index = 0; index < 205; index += 1) {
  rememberChatLastSession('book-1', `c${index}`, { slot: 'qa', sessionId: `s${index}` })
}
const capped = Object.keys(storedValue().chapters)
ok('the map is capped at 200 chapters', capped.length === 200, capped.length)
ok('the oldest chapters are the ones dropped',
  readChatLastSession('book-1', 'c0') === null
  && readChatLastSession('book-1', 'c4') === null
  && readChatLastSession('book-1', 'c5') !== null,
  [capped[0], capped[capped.length - 1]])
ok('the newest chapter is still the last entry',
  capped[capped.length - 1] === 'book-1|c204' && readChatLastSession('book-1', 'c204')?.sessionId === 's204',
  capped[capped.length - 1])

// 4. a broken value is no memory, never a throw.
storeRaw('{not json')
ok('unparseable JSON reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 1, chapters: [] }))
ok('a chapters array reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 1 }))
ok('a missing chapters map reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 2, chapters: { 'book-1|c01': { slot: 'qa', sessionId: 's' } } }))
ok('an unknown schema version reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 1, chapters: { 'book-1|c01': 'nope' } }))
ok('a non-object chapter entry reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 1, chapters: { 'book-1|c01': { slot: 'bogus', sessionId: 's' } } }))
ok('an unknown slot reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw(asJson({ v: 1, chapters: { 'book-1|c01': { slot: 7, sessionId: 's' } } }))
ok('a non-string slot reads as no memory', readChatLastSession('book-1', 'c01') === null)
storeRaw('null')
ok('a null value reads as no memory', readChatLastSession('book-1', 'c01') === null)

// 5. a missing book or chapter reads null and writes nothing.
storage.store.clear()
ok('an empty book or code reads as no memory',
  readChatLastSession('', 'c01') === null
  && readChatLastSession('book-1', '') === null
  && readChatLastSession(null, undefined) === null
  && readChatLastSession(42, 42) === null)
rememberChatLastSession('', 'c01', { slot: 'qa', sessionId: 's' })
rememberChatLastSession('book-1', '', { slot: 'qa', sessionId: 's' })
rememberChatLastSession(null, undefined, { slot: 'qa', sessionId: 's' })
ok('an empty book or code writes nothing', storage.getItem(CHAT_LAST_KEY) === null)
rememberChatLastSession('book-1', 'c01', { slot: 'bogus', sessionId: 's' })
rememberChatLastSession('book-1', 'c01', { slot: 'qa', sessionId: '' })
ok('an unknown slot or a blank session writes nothing', storage.getItem(CHAT_LAST_KEY) === null)
rememberChatLastSession('book-1', 'c01', { slot: 'general', sessionId: 's-legacy' })
ok('a legacy mode folds into the slot that owns it',
  readChatLastSession('book-1', 'c01')?.slot === 'qa' && readChatLastSession('book-1', 'c01')?.sessionId === 's-legacy',
  readChatLastSession('book-1', 'c01'))

// 6. a blocked store is silent on both sides.
const goodStorage = globalThis.window.localStorage
globalThis.window = { localStorage: { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } } }
let threw = false
let blockedRead = null
try {
  blockedRead = readChatLastSession('book-1', 'c01')
} catch {
  threw = true
}
ok('a throwing getItem reads as no memory', threw === false && blockedRead === null, blockedRead)
threw = false
try {
  rememberChatLastSession('book-1', 'c01', { slot: 'qa', sessionId: 's' })
} catch {
  threw = true
}
ok('a throwing setItem swallows the write', threw === false)
globalThis.window = {}
ok('a window without localStorage reads as no memory', readChatLastSession('book-1', 'c01') === null)
globalThis.window = { localStorage: goodStorage }

/* --------------------------------------------------------------- wiring -- */
const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const paneText = source('features/chat/pane.js')
const keysText = source('shared/storage-keys.js')

ok('storage-keys declares and exports the new key',
  keysText.includes("const CHAT_LAST_KEY = 'pdfdesk:chat-last'") && /\n {2}CHAT_LAST_KEY,\n/u.test(keysText),
  keysText.slice(keysText.indexOf('CHAT_LAST_KEY') - 40, keysText.indexOf('CHAT_LAST_KEY') + 40))
ok('the pane imports both chat-last helpers',
  /import \{ readChatLastSession, rememberChatLastSession \} from '\.\.\/\.\.\/shared\/chat-last\.js'/u.test(paneText))
ok('the restore effect reads the chapter and seeds the slot',
  /useEffect\(\(\) => \{[\s\S]{0,260}readChatLastSession\(chatChapter\.bookId, chatChapter\.code\)[\s\S]{0,700}setSlot\(target\)[\s\S]{0,800}\}, \[chatKey\]\)/u.test(paneText))
ok('the restore keeps a pick this mount already made',
  /const existing = previous\[key\][\s\S]{0,220}if \(pickedId !== ''\) return previous[\s\S]{0,160}\[remembered\.slot\]: remembered\.sessionId/u.test(paneText))
// 片 C follow-up: the restore has to record the slot it is moving to and the
// auto-create effect has to wait for that move, or the first paint (still on
// the default slot) builds a session for the slot the user was not on.
ok('the restore records the slot it has to settle on',
  /restoreTarget\.current = target[\s\S]{0,120}if \(target === currentSlot\)[\s\S]{0,120}restoredFor\.current = key/u.test(paneText))
ok('the settle effect lets a chapter through once its slot matches',
  /useEffect\(\(\) => \{[\s\S]{0,120}if \(restoredFor\.current === chatKey\) return[\s\S]{0,120}if \(chatSlotOf\(slot\) !== restoreTarget\.current\) return[\s\S]{0,80}restoredFor\.current = chatKey[\s\S]{0,80}\}, \[chatKey, slot\]\)/u.test(paneText))
ok('the auto-create effect waits for the chapter restore',
  /if \(restoredFor\.current !== chatKey\) return[\s\S]{0,240}chatAutoSessionWanted\(/u.test(paneText))
ok('the record effect writes the shown conversation on its three deps',
  /useEffect\(\(\) => \{[\s\S]{0,200}rememberChatLastSession\(chatChapter\.bookId, chatChapter\.code, \{ slot: activeSlot, sessionId \}\)[\s\S]{0,80}\}, \[chatKey, activeSlot, effectiveId\]\)/u.test(paneText))
ok('the record effect never writes an empty slot or session',
  /const sessionId = effectiveId\s*\n\s*if \(activeSlot === '' \|\| sessionId === ''\) return/u.test(paneText))
ok('the pane still writes no storage key itself',
  !/localStorage\s*\./u.test(paneText))
// The pane's existing guard reads `sessionId:` as the one diagnostics-free prop
// (ConceptAction); the record effect passes the id as a shorthand property so
// that invariant stays exactly one.
ok('the one sessionId: prop is still the ConceptAction row',
  (paneText.match(/sessionId:/gu) ?? []).length === 1
  && /h\(ConceptAction, \{[\s\S]{0,160}sessionId: effectiveId/u.test(paneText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT LAST SESSION FAILED (${failures})`)
  process.exit(1)
}
console.log('chat last session ok')
