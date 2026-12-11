/**
 * The offline note-tuner: fixtures, classification, aggregation, filters, the
 * development-feedback input and the privacy promise that no note prompt/output
 * body ever reaches stdout.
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
 * library id, redaction and bad arguments. Development feedback adds markdown
 * and JSON files, metadata, truncation, skipping, linking, `--feedback-dir` and
 * `--no-feedback`.
 *
 * Exit: 0 = every check passed, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-tuner
 */
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FEEDBACK_TEXT_LIMIT, runCli } from '../scripts/note-tuner.mjs'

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
const FEEDBACK_SENTINEL = 'FEEDBACK_SENTINEL_7a1 这条开发期反馈正文必须能打印给调音师'
const FEEDBACK_AT = Date.parse('2026-12-11T20:50:00+08:00')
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

/**
 * The development-feedback fixture under `<dataDir>/tuner-feedback`: two valid
 * markdown files (one with a header, one bare), one over-long markdown, one
 * linked JSON, a damaged JSON, a body-less JSON and a file with the wrong
 * extension. Timestamps are explicit so the newest-first order is deterministic;
 * `plain.md` deliberately relies on its mtime.
 * @param {string} dataDir - plugin data directory.
 * @returns {Promise<void>}
 */
async function writeFeedbackFixture(dataDir) {
  const dir = join(dataDir, 'tuner-feedback')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'article-pdf.md'), [
    '# article_pdf 习题 PDF 反馈',
    'tags: article_pdf, pdf, ux',
    `at: ${new Date(FEEDBACK_AT).toISOString()}`,
    '',
    '题框 stmt/prf 语法不可发现，失败静默降级。',
    FEEDBACK_SENTINEL,
    '',
  ].join('\n'), 'utf8')
  await writeFile(join(dir, 'reuse-last.json'), JSON.stringify({
    title: 'reuse_last 试错成本高',
    at: FEEDBACK_AT - 10 * 60_000,
    tags: ['reuse_last', 'dry_run'],
    text: `dry_run 不能看版式。\n${FEEDBACK_SENTINEL}`,
    taskId: 'note-ok-01',
    book: '数学分析',
    code: 'c01',
  }, null, 2), 'utf8')
  await writeFile(join(dir, 'long.md'), [
    '# 长反馈',
    `at: ${new Date(FEEDBACK_AT - 20 * 60_000).toISOString()}`,
    '',
    '长'.repeat(2500),
  ].join('\n'), 'utf8')
  await writeFile(join(dir, 'plain.md'), '默认页眉用文件名，lint 太晚。\n', 'utf8')
  const plainAt = new Date(FEEDBACK_AT - 30 * 60_000)
  await utimes(join(dir, 'plain.md'), plainAt, plainAt)
  await writeFile(join(dir, 'broken.json'), '{ "title": "坏 JSON"', 'utf8')
  await writeFile(join(dir, 'no-body.json'), JSON.stringify({ title: '没有正文' }), 'utf8')
  await writeFile(join(dir, 'notes.txt'), '这不是反馈文件', 'utf8')
}

/* -------------------------------------------------------------------- test -- */

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'note-tuner-test-'))
  const dataDir = join(root, 'pdfdesk')
  const libraryDir = join(root, 'library')
  try {
    await writeMainFixture(dataDir, libraryDir)
    await writeFeedbackFixture(dataDir)

    const help = await run(['--help'])
    ok('help exits 0 and documents the contract', help.code === 0
      && help.out.includes('--data-dir')
      && help.out.includes('--library')
      && help.out.includes('--feedback-dir')
      && help.out.includes('--no-feedback')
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
      'feedback', 'feedbackFiles', 'feedbackRefs',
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

    same('stable feedbackFiles key order', Object.keys(report.feedbackFiles), [
      'dir', 'seen', 'parsed', 'skipped', 'skippedList',
    ])
    ok('feedback: markdown and JSON parsed, damage and missing body skipped', report.feedback.length === 4
      && report.feedbackFiles.dir === 'ok'
      && report.feedbackFiles.seen === 6
      && report.feedbackFiles.parsed === 4
      && report.feedbackFiles.skipped === 2
      && report.feedbackFiles.skippedList.some(item => item.file === 'broken.json' && item.reason === 'bad-json')
      && report.feedbackFiles.skippedList.some(item => item.file === 'no-body.json' && item.reason === 'no-text'),
    report.feedbackFiles)
    same('stable feedback key order', Object.keys(report.feedback[0]), [
      'file', 'title', 'at', 'tags', 'text', 'truncated',
    ])
    same('feedback is newest first', report.feedback.map(item => item.file), [
      'article-pdf.md', 'reuse-last.json', 'long.md', 'plain.md',
    ])

    const feedbackByFile = new Map(report.feedback.map(item => [item.file, item]))
    const article = feedbackByFile.get('article-pdf.md')
    ok('markdown heading, tags and at are parsed; header lines leave the body', article !== undefined
      && article.title === 'article_pdf 习题 PDF 反馈'
      && JSON.stringify(article.tags) === JSON.stringify(['article_pdf', 'pdf', 'ux'])
      && article.at === FEEDBACK_AT
      && article.text.includes('stmt/prf 语法不可发现')
      && article.text.includes(FEEDBACK_SENTINEL)
      && !article.text.includes('# article_pdf')
      && !article.text.includes('tags:')
      && article.truncated === false, article)

    const reuse = feedbackByFile.get('reuse-last.json')
    ok('JSON feedback takes text/tags/at and keeps exactly the public fields', reuse !== undefined
      && reuse.title === 'reuse_last 试错成本高'
      && reuse.at === FEEDBACK_AT - 10 * 60_000
      && reuse.tags.length === 2
      && reuse.tags[0] === 'reuse_last'
      && reuse.tags[1] === 'dry_run'
      && reuse.text.includes('dry_run 不能看版式')
      && reuse.text.includes(FEEDBACK_SENTINEL)
      && Object.keys(reuse).length === 6, reuse)

    const plain = feedbackByFile.get('plain.md')
    ok('bare markdown falls back to the file name and the file mtime', plain !== undefined
      && plain.title === 'plain'
      && plain.at !== null
      && Math.abs(plain.at - (FEEDBACK_AT - 30 * 60_000)) < 1000
      && plain.tags.length === 0
      && plain.text.includes('默认页眉用文件名'), plain)

    const long = feedbackByFile.get('long.md')
    ok('an over-long body is capped and clearly marked', long !== undefined
      && long.truncated === true
      && long.text.length === FEEDBACK_TEXT_LIMIT, long === undefined ? null : {
      truncated: long.truncated,
      length: long.text.length,
      limit: FEEDBACK_TEXT_LIMIT,
    })

    const links = report.feedbackRefs
    same('stable feedbackRefs key order', Object.keys(links[0]), ['file', 'field', 'value', 'matched'])
    ok('feedback refs link back to note logs by taskId, book and code', links.length === 3
      && links.some(link => link.file === 'reuse-last.json' && link.field === 'taskId'
        && link.value === 'note-ok-01' && link.matched === 1)
      && links.some(link => link.file === 'reuse-last.json' && link.field === 'book'
        && link.value === '数学分析' && link.matched === 11)
      && links.some(link => link.file === 'reuse-last.json' && link.field === 'code'
        && link.value === 'c01' && link.matched === 1)
      && links.every(link => link.matched > 0), links)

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

    ok('human report ends with the development-feedback section and prints bodies', human.code === 0
      && human.out.includes('开发期反馈（4 条）')
      && human.out.indexOf('开发期反馈') > human.out.indexOf('汇总')
      && human.out.includes('article_pdf 习题 PDF 反馈')
      && human.out.includes('tags: article_pdf, pdf, ux')
      && human.out.includes(FEEDBACK_SENTINEL)
      && human.out.includes('关联日志：taskId=note-ok-01（命中 1 条）')
      && human.out.includes('已截断到前 2000 字')
      && human.out.includes('[4] plain ·')
      && human.out.indexOf('article_pdf 习题 PDF 反馈') < human.out.indexOf('reuse_last 试错成本高'), {
      hasSection: human.out.includes('开发期反馈（4 条）'),
      hasSentinel: human.out.includes(FEEDBACK_SENTINEL),
      hasTruncation: human.out.includes('已截断到前 2000 字'),
    })

    const noFeedback = await runJson(['--data-dir', dataDir, '--no-feedback', '--json'])
    const noFeedbackHuman = await run(['--data-dir', dataDir, '--no-feedback'])
    ok('--no-feedback turns the section off and skips the scan', noFeedback.code === 0
      && noFeedback.report !== null
      && noFeedback.report.options.feedback === false
      && noFeedback.report.options.feedbackDir === null
      && noFeedback.report.feedback.length === 0
      && noFeedback.report.feedbackRefs.length === 0
      && noFeedback.report.feedbackFiles.dir === 'off'
      && noFeedback.report.feedbackFiles.seen === 0
      && noFeedbackHuman.code === 0
      && noFeedbackHuman.out.includes('开发期反馈：已关闭')
      && !noFeedbackHuman.out.includes(FEEDBACK_SENTINEL), noFeedback.report === null ? null : {
      options: noFeedback.report.options,
      files: noFeedback.report.feedbackFiles,
    })

    const altFeedback = join(root, 'alt-feedback')
    await mkdir(altFeedback, { recursive: true })
    await writeFile(join(altFeedback, 'custom.md'), '自定义反馈目录里的正文。\n', 'utf8')
    const override = await runJson([
      '--data-dir', dataDir,
      '--library', libraryDir,
      '--feedback-dir', altFeedback,
      '--json',
    ])
    ok('--feedback-dir replaces the default directory without touching note logs', override.code === 0
      && override.report !== null
      && override.report.options.feedbackDir === altFeedback
      && override.report.feedback.length === 1
      && override.report.feedback[0].file === 'custom.md'
      && override.report.feedbackFiles.dir === 'ok'
      && override.report.feedbackFiles.seen === 1
      && override.report.entries.length === 11, override.report === null ? null : {
      dir: override.report.options.feedbackDir,
      feedback: override.report.feedback.map(item => item.file),
      entries: override.report.entries.length,
    })

    const quietDir = join(root, 'quiet')
    await mkdir(quietDir, { recursive: true })
    const quiet = await runJson(['--data-dir', quietDir, '--json'])
    const quietHuman = await run(['--data-dir', quietDir])
    ok('a missing feedback directory is a 0-file success, never an error', quiet.code === 0
      && quiet.report !== null
      && quiet.report.feedback.length === 0
      && quiet.report.feedbackRefs.length === 0
      && quiet.report.feedbackFiles.dir === 'missing'
      && quiet.report.feedbackFiles.seen === 0
      && quietHuman.code === 0
      && quietHuman.out.includes('开发期反馈（0 条）')
      && quietHuman.out.includes('不存在，按 0 条处理'), quiet.report === null ? null : quiet.report.feedbackFiles)

    const feedbackMissingValue = await run(['--feedback-dir'])
    const feedbackEmptyValue = await run(['--feedback-dir', ''])
    const feedbackConflict = await run(['--no-feedback', '--feedback-dir', altFeedback])
    ok('feedback flags reject empty values and the contradictory pair', feedbackMissingValue.code === 2
      && feedbackMissingValue.err.includes('--feedback-dir')
      && feedbackEmptyValue.code === 2
      && feedbackEmptyValue.err.includes('--feedback-dir')
      && feedbackConflict.code === 2
      && feedbackConflict.err.includes('不能同时使用'), {
      missing: feedbackMissingValue.code,
      empty: feedbackEmptyValue.code,
      conflict: feedbackConflict.code,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

await main()

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
