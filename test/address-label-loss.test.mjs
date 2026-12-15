/**
 * Label-loss repair for the reader's address chip.
 *
 * A PDF whose embedded fonts map glyphs to garbage (the probability book's
 * c06 before OCR: 「随机变量的收敛」 came out as 「ëC˛¬Ò」) still parses into
 * useful section/theorem numbers and pages. Those numbers stay usable, but
 * the garbled titles must not be painted as if they were prose. The chip drops
 * them for display and lets the Host's existing OCR flow supply a readable
 * source; after OCR settles it re-reads once. This test pins both halves:
 * sanitize/keep the record, and the pure status→start→wait orchestration.
 *
 *   node test/address-label-loss.test.mjs
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/address-label-loss
 */
import { readFileSync } from 'node:fs'

import {
  addressLabel,
  clearChapterSourceCache,
  readChapterSource,
  repairLostLabels,
  sanitizeLostLabels,
  sourceLostLabels,
  sourceMenuRows,
} from '../src/client/features/reader/address.js'
import { bindLocale } from '../src/client/shared/locale.js'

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

bindLocale({ bind: () => key => key }, 'test')

/* ---------------------------------------------------------- fixtures -- */

/** The real c06 shape before OCR: numbers/pages are good, titles are lost. */
const LOST = {
  book: '概率论',
  code: 'c06',
  provider: 'text',
  quality: {
    chars: 12918,
    pageCount: 18,
    provider: 'text',
    labelLoss: true,
    warnings: ['quality-low', 'label-loss'],
  },
  sections: [
    { id: 's-6.1', number: '6.1', title: 'ëC˛¬Ò', page: 3, order: 0 },
    { id: 's-6.2', number: '6.2', title: '©ŸºÍf¬Ò', page: 9, order: 1 },
  ],
  theorems: [
    { id: 'thm-thm-6.1.1', kind: 'thm', number: '6.1.1', title: 'ëC˛¬Ò', page: 1, pageEnd: 2 },
  ],
  proofs: [],
}

/** The same chapter after OCR: readable titles, no label loss. */
const HEALTHY = {
  ...LOST,
  provider: 'ocr',
  quality: { chars: 17000, pageCount: 18, provider: 'ocr', labelLoss: false, warnings: [] },
  sections: [
    { id: 's-6.1', number: '6.1', title: '随机变量的收敛', page: 3, order: 0 },
    { id: 's-6.2', number: '6.2', title: '分布函数的弱收敛', page: 9, order: 1 },
  ],
  theorems: [
    { id: 'thm-thm-6.1.1', kind: 'thm', number: '6.1.1', title: '', page: 1, pageEnd: 2 },
  ],
}

/* ------------------------------------------------ 1. detection & sanitize -- */

ok('a label-loss quality flag is recognised', sourceLostLabels(LOST))
ok('the warning alone also counts (older/other Host records)',
  sourceLostLabels({ quality: { warnings: ['quality-low', 'label-loss'] } }))
ok('a healthy source is not label-loss', !sourceLostLabels(HEALTHY))
ok('quality-low without label-loss is not treated as garbled labels',
  !sourceLostLabels({ quality: { warnings: ['quality-low'] } }))
ok('null / missing quality is not label-loss',
  !sourceLostLabels(null) && !sourceLostLabels(undefined) && !sourceLostLabels({}))

ok('a healthy source is returned by identity',
  sanitizeLostLabels(HEALTHY) === HEALTHY)
const safe = sanitizeLostLabels(LOST)
ok('a label-loss source becomes a title-free copy (numbers/pages intact)',
  safe !== LOST
  && safe.sections.length === 2 && safe.theorems.length === 1
  && safe.sections.every(section => section.title === '' && section.id !== '' && section.page > 0)
  && safe.theorems.every(theorem => theorem.title === '')
  && safe.sections[0].number === '6.1' && safe.theorems[0].pageEnd === 2, safe)
ok('the original source record is not mutated',
  LOST.sections[0].title === 'ëC˛¬Ò' && LOST.theorems[0].title === 'ëC˛¬Ò')
ok('the quality flag survives so a later read can still see the loss',
  safe.quality.labelLoss === true && safe.provider === 'text')

const safeRows = sourceMenuRows(safe)
ok('the menu still lists every section and theorem with its page',
  safeRows.length === 3 && safeRows.map(row => row.page).join(',') === '1,3,9',
  safeRows.map(row => `${row.id}:${row.page}`))
ok('no row carries a garbled title',
  safeRows.every(row => row.title === ''))
ok('labels keep numbers without printing lost titles',
  addressLabel(safe, safeRows.find(row => row.type === 'section'), 'zh') === '§6.1'
  && addressLabel(safe, safeRows.find(row => row.type === 'theorem'), 'zh') === '定理 6.1.1'
  && !addressLabel(safe, safeRows[1], 'zh').includes('ë'))

/* ---------------------------------------------------- 2. cached read path -- */

clearChapterSourceCache()
const lostRequest = async () => ({ ok: true, source: LOST })
const readLost = await readChapterSource('book-prob', 'c06', { request: lostRequest })
ok('readChapterSource sanitizes a label-loss record before caching',
  readLost !== null && readLost.sections.every(section => section.title === '')
  && readLost.theorems.every(theorem => theorem.title === ''))
const readAgain = await readChapterSource('book-prob', 'c06', { request: lostRequest })
ok('the cached copy is the sanitized copy', readAgain === readLost)

clearChapterSourceCache()
const healthyRequest = async () => ({ ok: true, source: HEALTHY })
const readHealthy = await readChapterSource('book-prob', 'c06', { request: healthyRequest })
ok('a healthy source keeps its titles and identity', readHealthy === HEALTHY
  && readHealthy.sections[0].title === '随机变量的收敛')

/* ----------------------------------------------- 3. pure OCR orchestration -- */

/** Run repairLostLabels with a tiny scripted OCR client. */
async function scenario(status, { waitState = 'done', startThrows = false, statusThrows = false } = {}) {
  const calls = []
  const deps = {
    ocrStatus: async () => {
      calls.push('status')
      if (statusThrows) throw new Error('status failed')
      return status
    },
    ocrStart: async () => {
      calls.push('start')
      if (startThrows) throw new Error('start failed')
      return { state: 'running' }
    },
    waitOcrSettled: async target => {
      calls.push(`wait:${target.book}/${target.code}`)
      return { state: waitState, error: '', pages: 18 }
    },
  }
  return { result: await repairLostLabels('概率论', 'c06', deps), calls }
}

const running = await scenario({ state: 'running', native: 'low' })
ok('a running OCR job is joined, not started again',
  running.result === true && running.calls.join(',') === 'status,wait:概率论/c06', running)

const low = await scenario({ state: 'idle', native: 'low' })
ok('a low-quality text layer with no job starts OCR once and waits',
  low.result === true && low.calls.join(',') === 'status,start,wait:概率论/c06', low)

const done = await scenario({ state: 'done', native: 'low', cached: true })
ok('an already-finished OCR sidecar needs only a source re-read',
  done.result === true && done.calls.join(',') === 'status', done)

const nativeOk = await scenario({ state: 'idle', native: 'ok' })
ok('a native text layer never triggers OCR', nativeOk.result === false && nativeOk.calls.join(',') === 'status', nativeOk)

const startFailed = await scenario({ state: 'idle', native: 'low' }, { startThrows: true })
ok('a refused OCR start settles false (the sanitized source stays usable)',
  startFailed.result === false && startFailed.calls.join(',') === 'status,start', startFailed)

const waitFailed = await scenario({ state: 'running', native: 'low' }, { waitState: 'error' })
ok('a failed OCR job settles false and does not promise a re-read',
  waitFailed.result === false && waitFailed.calls.join(',') === 'status,wait:概率论/c06', waitFailed)

const statusFailed = await scenario({ state: 'idle', native: 'low' }, { statusThrows: true })
ok('a failed status probe is quiet and starts nothing',
  statusFailed.result === false && statusFailed.calls.join(',') === 'status', statusFailed)

/* ---------------------------------------------------------- 4. seam -- */

const address = readFileSync(new URL('../src/client/features/reader/address.js', import.meta.url), 'utf8')
ok('the chip reads OCR status/start/wait from the shared OCR client',
  address.includes("from '../ocr/client.js'")
  && address.includes('ocrStatus') && address.includes('ocrStart') && address.includes('waitOcrSettled'))
ok('a label-loss source triggers background repair then a fresh read',
  /sourceLostLabels\(source\)[\s\S]{0,400}repairLostLabels\(bookId, code\)[\s\S]{0,400}forgetChapterSource\(bookId, code\)[\s\S]{0,200}readChapterSource\(bookId, code\)/u.test(address))
ok('the existing no-localStorage / no-new-storage-key promise still holds',
  !address.includes('localStorage') && !address.includes('pdfdesk:'))

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
