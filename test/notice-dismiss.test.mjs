/**
 * The reader's note bar: the same text repeated is not a new message.
 *
 *   node test/notice-dismiss.test.mjs
 *
 * The bug this pins: a translation finishes, the bar says "已生成 …pdf（共 N
 * tokens）", the reader presses × — and the bar comes back. The job poll, the
 * storage restore and a second completion event all pass that same text to
 * `updateNote`, which used to clear the dismissal on every call. Whether a text
 * re-arms the line is now a pure function (`noteNeedsRearm`, shared between the
 * bar and this test); the test exercises it, replays close/repeat on a small
 * model of the line, and reads the reader's wiring — the bar lives inside a
 * 4 000-line component the Node test cannot render.
 */
import { readFileSync } from 'node:fs'

import { noteNeedsRearm } from '../src/client/shared/notice-dismiss.js'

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

/* ---------------------------------------------------------------- the rule -- */

const done = '已生成 第1章.pdf（共 1,234 tokens）'
const progress = '翻译中 1/10'

ok('the first text arms the line', noteNeedsRearm('', progress) === true)
ok('progress to done is a new message', noteNeedsRearm(progress, done) === true)
ok('a different count is a new message', noteNeedsRearm(progress, '翻译中 2/10') === true)
ok('the same text is an echo, tokens included', noteNeedsRearm(done, done) === false)
ok('an empty text arms nothing',
  noteNeedsRearm('', '') === false && noteNeedsRearm(done, '') === false, noteNeedsRearm(done, ''))
ok('a missing text compares as empty',
  noteNeedsRearm(undefined, undefined) === false && noteNeedsRearm(undefined, done) === true)

/* ------------------------------------------------------------ the line ----- */

/**
 * A stand-in for the reader's line: the text it carries, the text the reader
 * closed, and the two stored keys. `update` mirrors `updateNote`; `restore`
 * replays the two mount effects (the note text and its dismissal).
 * @returns {object} one line.
 */
function createLine() {
  const line = {
    text: '',
    closed: '',
    stored: { note: null, closed: null },
    update(next) {
      if (noteNeedsRearm(line.text, next)) {
        line.closed = ''
        line.stored.note = next
        line.stored.closed = null
      }
      line.text = next
    },
    dismiss() {
      line.closed = line.text
      line.stored.closed = line.text
    },
    restore() {
      if (line.stored.note !== null) line.text = line.stored.note
      line.closed = line.stored.closed === null ? '' : line.stored.closed
    },
    get visible() {
      return line.text !== '' && line.text !== line.closed
    },
  }
  return line
}

const line = createLine()
line.update(done)
ok('the finished note shows once', line.visible === true)
line.dismiss()
ok('× hides the bar', line.visible === false)
line.update(done)
ok('the poll repeating the finished note does not reopen the bar', line.visible === false)
line.update(done)
ok('a second "done" of the same job does not reopen it either', line.visible === false)
const storedWhileClosed = JSON.stringify(line.stored)
line.update(done)
ok('an echo leaves the stored note and dismissal alone',
  JSON.stringify(line.stored) === storedWhileClosed, line.stored)
line.update('已生成 第1章.pdf（共 1,300 tokens）')
ok('a genuinely different note reopens the bar', line.visible === true)

const reopened = createLine()
reopened.update(done)
reopened.dismiss()
const afterReload = createLine()
afterReload.stored = reopened.stored
afterReload.restore()
ok('reopening restores the text together with its dismissal',
  afterReload.text === done && afterReload.closed === done && afterReload.visible === false,
  afterReload.stored)
afterReload.update(done)
ok('the restored job poll does not reopen the restored bar', afterReload.visible === false)
afterReload.update(progress)
ok('a new message after reopening still shows', afterReload.visible === true)

/* ------------------------------------------------------- the reader wiring -- */

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
ok('the reader imports the shared rule',
  reader.includes("import { noteNeedsRearm } from '../../shared/notice-dismiss.js'"))
ok('the line remembers the text it last settled on', reader.includes("const shownNote = useRef('')"))

const updateAt = reader.indexOf('const updateNote = (value, failed = false) => {')
ok('one note writer', updateAt > 0)
const update = reader.slice(updateAt, updateAt + 900)
ok('re-arming is decided by the rule', update.includes('const rearm = noteNeedsRearm(shownNote.current, value)'))
ok('the remembered text follows every call', update.includes('shownNote.current = value'))
const guardAt = update.indexOf('if (rearm) {')
const clearAt = update.indexOf("setClosedNote('')")
const writeAt = update.indexOf('setItem(noteKey, value)')
const removeAt = update.indexOf('removeItem(noteClosedKey)')
ok('the dismissal is cleared only on a re-arm',
  guardAt > 0 && clearAt > guardAt && writeAt > guardAt && removeAt > guardAt)
ok('a failure is still logged even for an echo',
  /if \(failed === true\) rememberFailure\(value\)/u.test(update))
ok('the bar hides only when the text matches the dismissal',
  reader.includes("translateNote === '' || translateNote === closedNote"))

const dismissAt = reader.indexOf('const dismissNote = () => {')
const dismiss = reader.slice(dismissAt, dismissAt + 300)
ok('closing still persists for this chapter',
  dismissAt > 0 && dismiss.includes('setClosedNote(translateNote)') && dismiss.includes('setItem(noteClosedKey, translateNote)'))

const restoreAt = reader.indexOf('const raw = window.localStorage.getItem(noteKey)')
const restore = reader.slice(restoreAt, reader.indexOf('const cancelTranslate = () => {'))
ok('restoring is not a new note', restoreAt > 0 && restore.includes('setTranslateNote(raw)')
  && restore.includes('shownNote.current = raw') && !restore.includes('updateNote('))

const rule = readFileSync(new URL('../src/client/shared/notice-dismiss.js', import.meta.url), 'utf8')
ok('the rule owns no storage key, no copy and no DOM',
  !/localStorage|window|document|format\(|translate\(/u.test(rule))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTICE DISMISS FAILED (${failures})`)
  process.exit(1)
}
console.log('notice dismiss ok')
