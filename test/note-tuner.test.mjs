/**
 * The offline note-tuner: fixtures, classification, aggregation, filters and
 * the privacy promise that no prompt/output body ever reaches stdout.
 *
 *   node test/note-tuner.test.mjs
 *
 * Everything happens under a fresh OS temporary directory: the test never
 * reads or writes the real `~/.dsh/pdfdesk`. The CLI is exercised through the
 * exported `runCli(argv, io)` with injected writers, so no child process (and no
 * named pipe) is needed. The fixtures cover a successful generate, a truncated
 * answer, broken JSONL, `bad-cards` unknown-address / empty-block / source drift,
 * a missing answer, no cards, a timeout, an absorb run, repeated book+code,
 * `--since`/`--limit`, a damaged log file, a missing directory, an unknown
 * library id, redaction and bad arguments.
 *
 * Exit: 0 = every check passed, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-tuner
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCli } from '../scripts/note-tuner.mjs'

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

/** Two JSON values are equal (fixtures are small and key order is deliberate). */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** A capture pair for `runCli`, avoiding child_process pipes. */
async function run(args) {
  let out = ''
  let err = ''
  const code = await runCli(args, {
    out: chunk => { out += chunk },
    err: chunk => { err += chunk },
  })
  return { code, out, err }
}

/** The parsed JSON report of one run. */
async function runJson(args) {
  const result = await run(args)
  let report = null
  try {
    report = JSON.parse(result.out)
  } catch {
    report = null
  }
  return { ...result, report }
}

/* ---------------------------------------------------------------- fixtures -- */

const BASE = 1_700_000_000_000
const PROMPT_SENTINEL = 'PROMPT_SENTINEL_9f3 这是绝不能被打印的提示词正文'
const OUTPUT_SENTINEL = 'OUTPUT_SENTINEL_9f3'
const BAD_JSONL_OUTPUT = `${JSON.stringify({ address: 's-1', blocks: [{ type: 'guide-card', text: OUTPUT_SENTINEL }] })}\nnot json`
const NO_CARDS_OUTPUT = '```json\n```\n'
const TRUNCATED_OUTPUT = '{"address":"s-1","blocks":['
const EMPTY_BLOCK_OUTPUT = JSON.stringify({ address: 's-1', blocks: [{ type: 'guide-card', text: '   ' }] })

/**
 * A card JSONL line.
 * @param {string} address - card address.
 * @param {string} [text] - block text.
 * @returns {string} one JSONL line.
 */
function cardLine(address, text = OUTPUT_SENTINEL) {
  return JSON.stringify({ address, blocks: [{ type: 'guide-card', text }] })
}

let sequence = 0

/**
 * One log record, with timestamps derived from its creation order so the
 * newest-first order and `--since` boundary are deterministic.
 * @param {object} [overrides] - fields to override.
 * @returns {object} the record.
 */
function logRecord(overrides = {}) {
  sequence += 1
  const startedAt = overrides.startedAt ?? BASE + sequence * 60_000
  const endedAt = overrides.endedAt ?? startedAt + sequence * 1000
  return {
    format: 1,
    taskId: `note-tuner-${String(sequence).padStart(2, '0')}`,
    kind: 'generate',
    book: '数学分析',
    code: 'c01',
    state: 'failed',
    startedAt,
    endedAt,
    sessionId: 'session-test',
    model: { provider: 'test-provider', model: 'test-model' },
    prefix: { provider: 'text', scan: false, quality: 'ok' },
    section: { kind: 'chapter-text', chars: 1000 },
    usage: null,
    prompt: undefined,
    output: undefined,
    promptTruncated: false,
    outputTruncated: false,
    truncated: false,
    archived: true,
    error: null,
    warnings: [],
    cards: { parsed: 0, accepted: 0, blocksWritten: 0 },
    ...overrides,
  }
}

/**
 * Write a `format: 1` chapter source record for the fixture library.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<void>}
 */
async function writeSource(libraryDir, book, code) {
  const dir = join(libraryDir, '.pdfdesk', 'source', book)
  await mkdir(dir, { recursive: true })
  const record = {
    format: 1,
    version: 1,
    book,
    code,
    provider: 'text',
    pdf: null,
    quality: { chars: 1000, pageCount: 10, provider: 'text', labelLoss: false, warnings: [] },
    sections: [{ id: 's-1', number: '1', title: '集合', page: 1, order: 0 }],
    theorems: [],
    proofs: [],
    figures: [],
    tables: [],
    updatedAt: 1,
  }
  await writeFile(join(dir, `${code}.json`), JSON.stringify(record, null, 2), 'utf8')
}

/**
 * The main fixture: eleven valid logs, one damaged file and the sources needed
 * by the `bad-cards` revalidation paths.
 * @param {string} dataDir - plugin data directory.
 * @param {string} libraryDir - fixture library root.
 * @returns {Promise<void>}
 */
async function writeMainFixture(dataDir, libraryDir) {
  const noteDir = join(dataDir, 'note-tasks')
  await mkdir(noteDir, { recursive: true })
  const logs = [
    ['note-ok-01', logRecord({
      taskId: 'note-ok-01',
      code: 'c01',
      state: 'done',
      prompt: PROMPT_SENTINEL,
      output: cardLine('s-1'),
      usage: { input: 10, output: 20, total: 30, cacheRead: 5 },
      cards: { parsed: 2, accepted: 2, blocksWritten: 3 },
      error: null,
    })],
    ['note-trunc-02', logRecord({
      taskId: 'note-trunc-02',
      code: 'c02',
      output: TRUNCATED_OUTPUT,
      truncated: true,
      usage: { input: 30, output: 25, total: 60, cacheRead: 6 },
      error: { code: 'truncated', message: '模型输出被截断，最后一行 JSON 不完整' },
    })],
    ['note-jsonl-03', logRecord({
      taskId: 'note-jsonl-03',
      code: 'c03',
      output: BAD_JSONL_OUTPUT,
      error: { code: 'bad-jsonl', message: '第 2 行：这一行不是合法 JSON' },
    })],
    ['note-unknown-04', logRecord({
      taskId: 'note-unknown-04',
      code: 'c04',
      output: cardLine('s-9'),
      error: { code: 'bad-cards', message: '第 1 行：地址不在本章 sourceIds（未知或跨章）' },
    })],
    ['note-drift-05', logRecord({
      taskId: 'note-drift-05',
      code: 'c04',
      output: cardLine('s-1'),
      error: { code: 'bad-cards', message: '第 1 行：地址不在本章 sourceIds（未知或跨章）' },
    })],
    ['note-empty-06', logRecord({
      taskId: 'note-empty-06',
      code: 'c05',
      output: EMPTY_BLOCK_OUTPUT,
      error: { code: 'bad-cards', message: '第 1 行：块没有任何内容' },
    })],
    ['note-nocards-07', logRecord({
      taskId: 'note-nocards-07',
      code: 'c06',
      output: NO_CARDS_OUTPUT,
      error: { code: 'no-cards', message: '模型没有输出任何笔记卡片' },
    })],
    ['note-timeout-08', logRecord({
      taskId: 'note-timeout-08',
      code: 'c06',
      output: '',
      error: { code: 'timeout', message: '笔记生成超时（15 分钟），请重试' },
    })],
    ['note-absorb-09', logRecord({
      taskId: 'note-absorb-09',
      code: 'c07',
      kind: 'absorb',
      state: 'done',
      address: 's-1',
      card: { address: 's-1', blocks: 1 },
      output: cardLine('s-1', `${OUTPUT_SENTINEL} qa`),
      usage: { input: 5, output: 8, total: 15, cacheRead: 2 },
      cards: { parsed: 1, accepted: 1, blocksWritten: 1 },
      error: null,
    })],
    ['note-nooutput-10', logRecord({
      taskId: 'note-nooutput-10',
      code: 'c08',
      error: { code: 'bad-cards', message: `${'x'.repeat(240)}地址不在本章 sourceIds（未知或跨章）` },
    })],
    ['note-missing-11', logRecord({
      taskId: 'note-missing-11',
      code: 'c09',
      output: cardLine('s-9'),
      error: { code: 'bad-cards', message: '第 1 行：地址不在本章 sourceIds（未知或跨章）' },
    })],
  ]
  for (const [name, record] of logs) {
    await writeFile(join(noteDir, `${name}.json`), JSON.stringify(record, null, 2), 'utf8')
  }
  await writeFile(join(noteDir, 'note-broken.json'), '{ "format": 1, "taskId": "broken"', 'utf8')
  await writeSource(libraryDir, '数学分析', 'c04')
  await writeSource(libraryDir, '数学分析', 'c05')
  await writeSource(libraryDir, '数学分析', 'c07')
}

/* -------------------------------------------------------------------- test -- */

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'note-tuner-test-'))
  const dataDir = join(root, 'pdfdesk')
  const libraryDir = join(root, 'library')
  try {
    await writeMainFixture(dataDir, libraryDir)

    const help = await run(['--help'])
    ok('help exits 0 and documents the contract', help.code === 0
      && help.out.includes('--data-dir')
      && help.out.includes('--library')
      && help.out.includes('--json')
      && help.out.includes('prompt/output 正文永不输出'), { code: help.code })

    const mainRun = await runJson(['--data-dir', dataDir, '--library', libraryDir, '--json'])
    const report = mainRun.report
    ok('main run exits 0 and emits JSON', mainRun.code === 0 && report !== null && mainRun.err === '', {
      code: mainRun.code,
      err: mainRun.err,
    })
    if (report === null) return

    ok('files: 12 seen, 11 parsed, 1 damaged skipped', report.files.dir === 'ok'
      && report.files.seen === 12
      && report.files.parsed === 11
      && report.files.skipped === 1
      && report.files.skippedList[0].reason === 'bad-json', report.files)

    same('stable top-level key order', Object.keys(report), [
      'format', 'tool', 'readOnly', 'dataDir', 'options', 'library', 'files',
      'filters', 'timeRange', 'entries', 'groups', 'summary',
    ])
    same('stable entry key order', Object.keys(report.entries[0]), [
      'file', 'taskId', 'kind', 'book', 'code', 'state', 'startedAt', 'endedAt',
      'durationMs', 'model', 'prefix', 'section', 'usage', 'promptChars',
      'outputChars', 'promptTruncated', 'outputTruncated', 'truncated', 'cards',
      'warnings', 'error', 'address', 'classification',
    ])
    same('stable classification key order', Object.keys(report.entries[0].classification), [
      'code', 'detail', 'basis', 'consistent', 'derived',
    ])

    const byId = new Map(report.entries.map(entry => [entry.taskId, entry]))
    const success = byId.get('note-ok-01')
    ok('successful generate is ok with sizes, usage and no error', success !== undefined
      && success.state === 'done'
      && success.classification.code === 'ok'
      && success.classification.detail === 'ok'
      && success.promptChars === PROMPT_SENTINEL.length
      && success.outputChars === cardLine('s-1').length
      && success.usage.total === 30
      && success.warnings === 0
      && success.error === null, success)

    const truncated = byId.get('note-trunc-02')
    ok('truncated answer classifies as truncated', truncated !== undefined
      && truncated.classification.code === 'truncated'
      && truncated.classification.detail === 'truncated'
      && truncated.truncated === true, truncated)

    const badJsonl = byId.get('note-jsonl-03')
    ok('bad-jsonl reparse reproduces the failure', badJsonl !== undefined
      && badJsonl.classification.code === 'bad-jsonl'
      && badJsonl.classification.detail === 'bad-jsonl'
      && badJsonl.classification.basis === 'reparse'
      && badJsonl.classification.consistent === true, badJsonl)

    const unknown = byId.get('note-unknown-04')
    const empty = byId.get('note-empty-06')
    ok('bad-cards splits into unknown-address and empty-block', unknown !== undefined
      && empty !== undefined
      && unknown.classification.detail === 'bad-cards/unknown-address'
      && unknown.classification.basis === 'revalidate'
      && unknown.classification.consistent === true
      && empty.classification.detail === 'bad-cards/empty-block'
      && empty.classification.basis === 'revalidate'
      && empty.classification.consistent === true, { unknown, empty })

    const drift = byId.get('note-drift-05')
    const noOutput = byId.get('note-nooutput-10')
    const missingSource = byId.get('note-missing-11')
    ok('degraded paths: message fallback, no-output and 200-char message cap', drift !== undefined
      && drift.classification.basis === 'message'
      && drift.classification.consistent === false
      && drift.classification.derived === 'ok'
      && noOutput !== undefined
      && noOutput.outputChars === null
      && noOutput.classification.basis === 'no-output'
      && noOutput.classification.consistent === null
      && noOutput.error.message.length === 200
      && noOutput.error.messageTruncated === true
      && missingSource !== undefined
      && missingSource.classification.detail === 'bad-cards/unknown-address'
      && missingSource.classification.basis === 'message'
      && missingSource.classification.consistent === null, { drift, noOutput, missingSource })

    const noCards = byId.get('note-nocards-07')
    const timeout = byId.get('note-timeout-08')
    ok('no-cards and timeout keep their codes', noCards !== undefined
      && timeout !== undefined
      && noCards.classification.detail === 'no-cards'
      && timeout.classification.detail === 'timeout', { noCards, timeout })

    const absorb = byId.get('note-absorb-09')
    ok('absorb run is counted and keeps its address', absorb !== undefined
      && absorb.kind === 'absorb'
      && absorb.state === 'done'
      && absorb.address === 's-1'
      && absorb.classification.code === 'ok', absorb)

    same('summary states', report.summary.states, { done: 2, failed: 9 })
    same('summary error codes', report.summary.errorCodes, {
      'bad-cards': 5,
      'bad-jsonl': 1,
      'no-cards': 1,
      ok: 2,
      timeout: 1,
      truncated: 1,
    })
    same('summary classifications', report.summary.classifications, {
      'bad-cards/empty-block': 1,
      'bad-cards/other': 1,
      'bad-cards/unknown-address': 3,
      'bad-jsonl': 1,
      'no-cards': 1,
      ok: 2,
      timeout: 1,
      truncated: 1,
    })
    same('summary recheck', report.summary.recheck, { reproduced: 8, contradicted: 1, unchecked: 2 })
    same('summary usage totals', report.summary.usage, {
      logs: 3,
      missing: 8,
      total: 105,
      input: 45,
      output: 53,
      cacheRead: 13,
    })
    ok('summary writeback, durations and character ranges', report.summary.writeback.doneRuns === 2
      && report.summary.writeback.runsWithWrites === 2
      && report.summary.writeback.parsedCards === 3
      && report.summary.writeback.accepted === 3
      && report.summary.writeback.blocksWritten === 4
      && report.summary.duration.entries === 11
      && report.summary.duration.totalMs === 66_000
      && report.summary.chars.prompt.present === 1
      && report.summary.chars.prompt.min === PROMPT_SENTINEL.length
      && report.summary.chars.output.present === 10
      && report.summary.chars.output.missing === 1
      && report.summary.chars.output.min === 0
      && report.summary.chars.output.max === BAD_JSONL_OUTPUT.length, report.summary)

    const firstGroup = report.groups[0]
    const anotherGroup = report.groups.find(group => group.code === 'c06')
    ok('groups: 9 chapters, reruns first and counted', report.groups.length === 9
      && report.summary.groups.total === 9
      && report.summary.groups.rerun === 2
      && firstGroup !== undefined
      && firstGroup.code === 'c04'
      && firstGroup.attempts === 2
      && firstGroup.rerun === true
      && firstGroup.states.failed === 2
      && anotherGroup !== undefined
      && anotherGroup.attempts === 2, { firstGroup, anotherGroup })

    const since = BASE + 6 * 60_000 + 1
    const filtered = await runJson([
      '--data-dir', dataDir,
      '--library', libraryDir,
      '--since', new Date(since).toISOString(),
      '--limit', '2',
      '--json',
    ])
    ok('--since/--limit filter the newest runs', filtered.code === 0
      && filtered.report !== null
      && filtered.report.entries.length === 2
      && filtered.report.entries[0].taskId === 'note-missing-11'
      && filtered.report.entries[1].taskId === 'note-nooutput-10'
      && filtered.report.filters.matched === 5
      && filtered.report.filters.shown === 2
      && filtered.report.filters.excludedBySince === 6
      && filtered.report.filters.droppedByLimit === 3, filtered.report === null ? null : filtered.report.filters)

    const missingDir = await runJson(['--data-dir', join(root, 'does-not-exist'), '--json'])
    const badLibrary = await runJson(['--data-dir', dataDir, '--library', 'lib-nope', '--json'])
    ok('missing directory and unknown library id degrade without failing', missingDir.code === 0
      && missingDir.report !== null
      && missingDir.report.files.dir === 'missing'
      && missingDir.report.files.seen === 0
      && missingDir.report.entries.length === 0
      && badLibrary.code === 0
      && badLibrary.report !== null
      && badLibrary.report.library.resolved === false
      && badLibrary.report.library.reason === 'no-libraries'
      && badLibrary.report.entries.every(entry => entry.classification.basis !== 'revalidate'), {
      missing: missingDir.report === null ? null : missingDir.report.files,
      library: badLibrary.report === null ? null : badLibrary.report.library,
    })

    const badLimit = await run(['--limit', '0'])
    const badSince = await run(['--since', 'not-a-date'])
    ok('bad arguments exit 2', badLimit.code === 2
      && badLimit.err.includes('--limit')
      && badSince.code === 2
      && badSince.err.includes('--since'), { badLimit, badSince })

    const human = await run(['--data-dir', dataDir, '--library', libraryDir])
    ok('human and JSON reports never print prompt/output bodies', human.code === 0
      && human.out.includes('汇总')
      && !human.out.includes(PROMPT_SENTINEL)
      && !human.out.includes(OUTPUT_SENTINEL)
      && !mainRun.out.includes(PROMPT_SENTINEL)
      && !mainRun.out.includes(OUTPUT_SENTINEL)
      && report.entries.every(entry => !Object.hasOwn(entry, 'prompt') && !Object.hasOwn(entry, 'output')), {
      humanHasSummary: human.out.includes('汇总'),
      humanHasPrompt: human.out.includes(PROMPT_SENTINEL),
      jsonHasPrompt: mainRun.out.includes(PROMPT_SENTINEL),
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

await main()

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
