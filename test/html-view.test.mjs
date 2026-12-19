/**
 * Parent memory for an exercise-bank iframe's inner view (2026-12-16).
 *
 *   node test/html-view.test.mjs
 *
 * The frame is sandboxed without same-origin, so after a writing round rebuilds
 * it the parent must hand back the question/subpage it was reading. These tests
 * pin the whitelisted message shape, source gate, in-memory copy and the order
 * in split.js (view → scroll → focus, so an address jump still wins).
 */
import { readFileSync } from 'node:fs'

import {
  BANK_RESTORE_TYPE,
  BANK_VIEW_TYPE,
  bankViewKey,
  bankViewOf,
  clearBankViews,
  normalizeBankView,
  readBankViewMessage,
  rememberBankView,
  restoreBankView,
} from '../src/client/features/workspace/html-view.js'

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

ok('a tab key requires book, code and name', bankViewKey('b', 'c01', 'a.html') === 'b|c01|a.html'
  && bankViewKey('', 'c01', 'a.html') === '' && bankViewKey('b', '', 'a.html') === ''
  && bankViewKey('b', 'c01', '') === '')
ok('home views carry a bounded non-negative galaxy page', normalizeBankView({ view: 'home', galaxy: 2 }).galaxy === 2
  && normalizeBankView({ view: 'home', galaxy: -1 }).galaxy === 0
  && normalizeBankView({ view: 'home', galaxy: 'x' }).galaxy === 0)
ok('generated old-section views may also carry their planet-page slot; the original section shape without one is unchanged',
  JSON.stringify(normalizeBankView({ view: 'section', sectionId: 's-2', galaxy: 3 })) === '{"view":"section","sectionId":"s-2","galaxy":3}'
  && JSON.stringify(normalizeBankView({ view: 'section', sectionId: 's-2' })) === '{"view":"section","sectionId":"s-2"}'
  && normalizeBankView({ view: 'section', sectionId: 's-2', galaxy: -1 }).galaxy === undefined
  && normalizeBankView({ view: 'section', sectionId: 's-2', galaxy: 'x' }).galaxy === undefined)
ok('question views whitelist tab, index, waiting and 1–32 hex signatures',
  JSON.stringify(normalizeBankView({
    view: 'question', index: 3, tab: 'steps', waiting: true, beforeSame: 'ABC123', beforeSteps: 'not hex!',
  })) === JSON.stringify({
    view: 'question', index: 3, tab: 'steps', waiting: true, beforeSame: 'abc123', beforeSteps: '',
  }))
ok('bad tab names become the no-subpage view; an invalid/missing index refuses the view',
  normalizeBankView({ view: 'question', index: 0, tab: '<script>' }).tab === ''
  && normalizeBankView({ view: 'question', index: -1 }) === null
  && normalizeBankView({ view: 'question', index: 5001 }) === null
  && normalizeBankView(null) === null && normalizeBankView([]) === null)

ok('the message type strings are stable', BANK_VIEW_TYPE === 'pdfdesk:bank-view'
  && BANK_RESTORE_TYPE === 'pdfdesk:restore-bank-view')
const win = { posted: [], postMessage(message, origin) { this.posted.push({ message, origin }) } }
const foreign = { source: {} }
const view = { view: 'question', index: 4, tab: 'same', waiting: false, beforeSame: '', beforeSteps: '' }
ok('readBankViewMessage accepts only this frame and this message type',
  JSON.stringify(readBankViewMessage({ source: win, data: { type: BANK_VIEW_TYPE, view } }, win)) === JSON.stringify(view)
  && readBankViewMessage({ source: win, data: { type: BANK_VIEW_TYPE, view } }, foreign) === null
  && readBankViewMessage({ source: win, data: { type: 'pdfdesk:act', view } }, win) === null
  && readBankViewMessage(null, win) === null)

clearBankViews()
ok('rememberBankView stores a validated copy per tab key',
  rememberBankView('b|c01|a.html', view) && JSON.stringify(bankViewOf('b|c01|a.html')) === JSON.stringify(view)
  && rememberBankView('', view) === false && rememberBankView('b|c01|a.html', { view: 'nope' }) === false)
const got = bankViewOf('b|c01|a.html')
got.index = 99
ok('the stored view cannot be mutated by the caller and absent keys read null',
  bankViewOf('b|c01|a.html').index === 4 && bankViewOf('other') === null)

ok('restoreBankView posts the exact {type, view} message to the frame origin wildcard',
  restoreBankView(win, view) && win.posted.length === 1
  && JSON.stringify(win.posted[0].message) === JSON.stringify({ type: BANK_RESTORE_TYPE, view })
  && win.posted[0].origin === '*')
ok('no restore message is posted for an invalid or empty view',
  restoreBankView(win, null) === false && restoreBankView({}, view) === false && win.posted.length === 1)

const split = readFileSync(new URL('../src/client/features/workspace/split.js', import.meta.url), 'utf8')
ok('split.js imports the memory and restores view before scroll before focus',
  split.includes("import { bankViewKey, bankViewOf, readBankViewMessage, rememberBankView, restoreBankView } from './html-view.js'")
  && split.indexOf('restoreBankView(win, bankViewOf(htmlViewKey))') > -1
  && split.indexOf('restoreBankView(win, bankViewOf(htmlViewKey))') < split.indexOf('restoreScrollPosition(win, htmlScrollKey)')
  && split.indexOf('restoreScrollPosition(win, htmlScrollKey)') < split.indexOf('registerAddressFrame(win, { kind: \'html\', bookId: props.bookId, code: props.code })'))
ok('the per-tab message listener remembers a reported view before its other gates',
  split.includes('const bankView = readBankViewMessage(event, win)')
  && split.indexOf('const bankView = readBankViewMessage(event, win)') < split.indexOf('const top = readScrollMessage(event, win)')
  && split.includes('rememberBankView(htmlViewKey, bankView)'))
ok('the iframe URL carries the current theme and the frame background follows the shell token',
  split.includes("src: artifactHtmlUrl(props.bookId, props.code, tab.name, themeDark ? 'dark' : 'light')")
  && split.includes("const themeDark = useThemeDark()")
  && split.includes("background: 'var(--dsw-alias-bg-base)'"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HTML VIEW FAILED (${failures})`)
  process.exit(1)
}
console.log('html view ok')
