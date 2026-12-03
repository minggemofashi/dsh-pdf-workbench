/**
 * Pomodoro reminder quotes: the shared key, the message model and the import /
 * export forms, plus the wiring the capsule needs to show them.
 *
 *   node test/clock-messages.test.mjs
 *
 * The key and the `{ text, on }` shape are a cross-bundle contract with
 * `packages/study-clock/client.js`; the model lives in the browser half so the
 * 消息编辑 tab can write what the capsule reads.
 */
import { readFileSync } from 'node:fs'

import {
  CLOCK_MESSAGE_DEFAULTS,
  clockMessagesJson,
  mergeClockMessages,
  normalizeClockMessages,
  parseMessageFile,
} from '../src/client/features/insights/messages.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/* ----- the built-in quotes the capsule and the editor share ----- */

ok('four long-session quotes and four rest quotes ship by default',
  CLOCK_MESSAGE_DEFAULTS.long.length === 4 && CLOCK_MESSAGE_DEFAULTS.rest.length === 4)
ok('every default is enabled and carries text',
  [...CLOCK_MESSAGE_DEFAULTS.long, ...CLOCK_MESSAGE_DEFAULTS.rest]
    .every(item => item.on === true && typeof item.text === 'string' && item.text !== ''))
ok('the user-given long quotes kept their wording',
  CLOCK_MESSAGE_DEFAULTS.long.some(item => item.text === '已长考 {分钟} 分钟了，注意时间分配')
  && CLOCK_MESSAGE_DEFAULTS.long.some(item => item.text === '思考 {分钟} 分钟也很棒了，我们看看下一页吧')
  && CLOCK_MESSAGE_DEFAULTS.long.some(item => item.text === '不愧是你，居然已经长考 {分钟} 分钟了吗？')
  && CLOCK_MESSAGE_DEFAULTS.long.some(item => item.text === '我的天哪机器人大人，启动了 {分钟} 分钟'))

/* ----- normalization ----- */

const normalized = normalizeClockMessages({
  long: ['  一行  ', { text: '第二行', on: false }, { text: '' }, 42],
  rest: [{ text: '休息', on: true }],
})
ok('strings become enabled entries and empty or non-string values drop',
  normalized.long.length === 2 && normalized.long[0].text === '一行' && normalized.long[0].on === true
  && normalized.long[1].text === '第二行' && normalized.long[1].on === false
  && normalized.rest.length === 1)
ok('a missing list normalizes to an empty list', normalizeClockMessages({}).long.length === 0
  && normalizeClockMessages(null).rest.length === 0)
ok('one message is capped at 300 characters',
  normalizeClockMessages({ long: ['x'.repeat(500)] }).long[0].text.length === 300)
ok('one list is capped at 80 entries',
  normalizeClockMessages({ long: Array.from({ length: 120 }, (_, index) => `m${index}`) }).long.length === 80)

/* ----- import forms ----- */

const txt = parseMessageFile('# 注释\n\n第一行\n第二行\n', 'quotes.txt')
ok('a .txt file is one message per line, comments and blanks skipped',
  Array.isArray(txt.list) && txt.list.length === 2 && txt.list[0].text === '第一行' && txt.list[1].on === true)
const asArray = parseMessageFile('["甲","乙"]', 'quotes.json')
ok('a .json array is one list', Array.isArray(asArray.list) && asArray.list.length === 2)
const both = parseMessageFile(JSON.stringify({ long: ['长'], rest: [{ text: '短', on: false }] }), 'quotes.json')
ok('a .json object carries both lists',
  both.long.length === 1 && both.rest.length === 1 && both.rest[0].on === false)
let bad = ''
try {
  parseMessageFile('{not json', 'quotes.json')
} catch (error) {
  bad = String(error.message)
}
ok('malformed JSON is rejected', bad !== '')
let empty = ''
try {
  parseMessageFile('# only a comment', 'quotes.txt')
} catch (error) {
  empty = String(error.message)
}
ok('a file with no messages is rejected', empty !== '')

/* ----- merge ----- */

const base = normalizeClockMessages({ rest: ['已有'], long: [] })
const merged = mergeClockMessages(base, { list: ['已有', ' 新的一条 ', '新的一条'] }, 'rest')
ok('an import appends into the active list, skipping duplicates',
  merged.added === 1 && merged.messages.rest.length === 2 && merged.messages.rest[1].text === '新的一条')
const bothMerged = mergeClockMessages(base, both, 'long')
ok('a JSON object lands in both lists', bothMerged.added === 2
  && bothMerged.messages.long.length === 1 && bothMerged.messages.rest.length === 2)
ok('imported disabled entries keep their disabled state', bothMerged.messages.rest[1].on === false)
ok('the cap still holds when importing', mergeClockMessages(base,
  { list: Array.from({ length: 120 }, (_, index) => `n${index}`) }, 'rest').messages.rest.length === 80)

/* ----- export round-trip ----- */

const json = clockMessagesJson({ long: [{ text: '甲', on: true }], rest: [{ text: '乙', on: false }] })
const back = parseMessageFile(json, 'clock-messages.json')
ok('exported JSON parses back with both lists',
  back.long.length === 1 && back.long[0].text === '甲' && back.rest.length === 1 && back.rest[0].on === false)

/* ----- wiring ----- */

const clock = readFileSync(new URL('../packages/study-clock/client.js', import.meta.url), 'utf8')
ok('the capsule reads the same key', clock.includes("const MESSAGES_KEY = 'pdfdesk:clock-messages'"))
ok('the capsule listens for the editor event', clock.includes("const MESSAGES_EVENT = 'study-clock:messages-changed'")
  && clock.includes('window.addEventListener(MESSAGES_EVENT, sync)'))
ok('the capsule fires reminders after 10 / 20 / 30 minutes on one page',
  clock.includes('const MILESTONES = [10, 20, 30]') && clock.includes('stayMsRef.current')
  && clock.includes('stayKeyRef.current') && clock.includes('milestoneRef.current')
  && clock.includes('fillMinutes(text, MILESTONES[crossed])'))
ok('a page turn or leaving the reader resets the stay clock',
  clock.includes('key !== stayKeyRef.current') && clock.includes('stayMsRef.current = 0'))
ok('the reminder chime reuses the alert switch', clock.includes('if (settingsRef.current.alert) chime(settingsRef.current.sound, \'focus\')'))
ok('a rest end also draws a quote', clock.includes('pickMessage(messagesRef.current.rest, lastRestRef.current)'))
ok('the reminder is one text bubble beside the capsule',
  clock.includes('.sc-toast {') && clock.includes("className: 'sc-toast'")
  && clock.includes('engine.notice.text') && clock.includes('.sc-row {'))
ok('the placeholder is filled without a template literal', clock.includes("text.split('{分钟}').join(String(minutes))"))

const editor = readFileSync(new URL('../src/client/features/settings/messages.js', import.meta.url), 'utf8')
ok('the editor writes through the shared model',
  editor.includes('writeClockMessages') && editor.includes('readClockMessages') && editor.includes('parseMessageFile'))
ok('the editor offers import, export and restore',
  editor.includes("format('insightsImport')") && editor.includes("format('insightsExport')")
  && editor.includes("format('insightsReset')"))
ok('the settings tab renders the message editor',
  readFileSync(new URL('../src/client/features/settings/clock.js', import.meta.url), 'utf8')
    .includes('h(ClockMessagesSection, null)'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CLOCK MESSAGES FAILED (${failures})`)
  process.exit(1)
}
console.log('clock messages ok')
