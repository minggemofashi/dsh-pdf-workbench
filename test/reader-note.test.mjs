/**
 * The reader's note bar: closing it must last, a new note must reopen it.
 *
 *   node test/reader-note.test.mjs
 *
 * The bug this pins: the bar text was stored per chapter, the dismissal was
 * only in React state, so reopening (or reloading) restored the text and the
 * dismissal was gone — the same failure popped up again and again. The failure
 * itself is now also sent to the Host log, so closing the bar keeps the evidence.
 *
 * Static on purpose: the bar lives inside a 4 000-line component and the Node
 * test has no DOM. What can regress is the wiring, so the wiring is what is read.
 */
import { readFileSync } from 'node:fs'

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

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')

/** The source from `start` to the matching `}` of the first `{` after it. */
function blockAfter(start, length = 2000) {
  return reader.slice(start, start + length)
}

const updateAt = reader.indexOf('const updateNote = (value, failed = false) => {')
ok('a note update knows whether it was a failure', updateAt > 0)
const updateBlock = blockAfter(updateAt, 600)
ok('a new note clears an older dismissal', updateBlock.includes("setClosedNote('')"))
ok('a failed note reaches the log helper', updateBlock.includes('rememberFailure(value)'))

const rememberAt = reader.indexOf('const rememberFailure = value => {')
ok('the log row carries the book, chapter and page', rememberAt > 0)
const rememberBlock = blockAfter(rememberAt, 300)
ok('the log row is recorded through the shared helper',
  rememberBlock.includes('recordNotice(') && rememberBlock.includes('reader.code') && rememberBlock.includes('reader.page'))

const dismissAt = reader.indexOf('const dismissNote = () => {')
ok('closing the bar has one named handler', dismissAt > 0)
const dismissBlock = blockAfter(dismissAt, 400)
ok('closing persists for this chapter', dismissBlock.includes('setItem(noteClosedKey'))
ok('closing also hides this render', dismissBlock.includes('setClosedNote(translateNote)'))

ok('the chapter-scoped dismissal key is built from the shared prefix',
  reader.includes('const noteClosedKey = `${NOTE_CLOSED_PREFIX}${reader.bookId}:${reader.code}`')
  && reader.includes('NOTE_CLOSED_PREFIX'))

const restoreAt = reader.indexOf('const raw = window.localStorage.getItem(noteKey)')
ok('the stored note text is restored on open', restoreAt > 0)
const restoreBlock = blockAfter(restoreAt, 500)
ok('restoring is not a new note (no updateNote, no log row)', restoreBlock.includes('setTranslateNote(raw)') && !restoreBlock.includes('updateNote('))

ok('the dismissal is restored on open',
  reader.includes('setClosedNote(window.localStorage.getItem(noteClosedKey)'))
ok('the bar hides only when the text matches the dismissal',
  reader.includes('translateNote === \'\' || translateNote === closedNote'))
ok('the close button calls the persisting handler', reader.includes('onClick: dismissNote'))

// Every recorded failure the reader can produce passes `true`; the import of
// annotations one is the one the user hit, so it is named here.
const failureCalls = reader.split('\n').filter(line => line.includes('updateNote(') && line.includes(', true)'))
ok('failures are tagged when recorded', failureCalls.length >= 8, failureCalls.length)
ok('the import-annotations failure is recorded',
  /updateNote\(`\$\{format\('importAnnotsFailed'\)\}：\$\{message\}`, true\)/.test(reader))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
