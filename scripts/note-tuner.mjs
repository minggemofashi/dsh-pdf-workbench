/**
 * Offline, read-only tuner for the note-generation task logs and the
 * development feedback written next to them.
 *
 * A note task writes one support log per run (`src/host/note-log.js`):
 * the task identity, the model, the prefix/section facts, usage, the raw prompt
 * and answer, and the failure when there was one. Those logs are the only
 * evidence of what actually happened to a chapter, and they live outside every
 * library and backup. This script reads them and answers three questions
 * without touching the running plugin:
 *
 *   - what failed, and in which sub-shape (`bad-jsonl` vs. `bad-cards`'s
 *     unknown-address / empty-block split, a truncated answer, an empty one)?
 *   - which chapter keeps being retried, and what did the retries cost?
 *   - how do prompt/output sizes and token usage distribute across runs?
 *
 * Privacy is the first contract: the default report prints metadata, error
 * codes, line numbers and counts only. The raw prompt and the raw answer are
 * never printed, with or without `--json`; they are only re-parsed in memory to
 * classify a failure. `--library` is optional and only enables a second check
 * of `bad-cards` against the current `.pdfdesk/source` record; when the library
 * or the source file is absent the classification degrades with a recorded
 * reason instead of failing.
 *
 * Development feedback is a second, independent input:
 * `<dataDir>/tuner-feedback/*.{md,json}` holds the notes a developer writes
 * while using the plugin (a form defect, a syntax that is not discoverable, a
 * retry that costs too much). Those files are not note logs and are not tied to
 * a task; the report prints their bodies on purpose, because the tuner is the
 * intended reader. Note prompts/outputs stay private either way.
 *
 * Read-only by construction: this module opens log/source/feedback files for
 * reading, never writes, never calls a model and never imports the Host runtime.
 * The pure JSONL parser and validator are reused from `src/host/note-cards.js`
 * rather than copied.
 *
 * Usage (repo root):
 *
 *   node scripts/note-tuner.mjs
 *   node scripts/note-tuner.mjs --data-dir ~/.dsh/pdfdesk --library lib-default --limit 20
 *   node scripts/note-tuner.mjs --since 2026-12-01T00:00:00+08:00 --json
 *   node scripts/note-tuner.mjs --feedback-dir ./dev-feedback
 *   node scripts/note-tuner.mjs --no-feedback
 *
 * Exit codes: 0 = analysis completed (zero logs or no feedback is still 0),
 * 2 = bad arguments, 1 = unexpected failure. The report goes to stdout;
 * diagnostics to stderr.
 *
 * @module dsh-pdf-workbench/scripts/note-tuner
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseNoteJsonl, validateNoteCards } from '../src/host/note-cards.js'
import { readSource } from '../src/host/stores/source.js'

/** Report identity and schema version. */
export const TOOL = 'note-tuner'
export const REPORT_FORMAT = 1

/** Longest `error.message` kept and shown (characters). */
export const MESSAGE_LIMIT = 200

/** Longest feedback body kept and shown, per file (characters). */
export const FEEDBACK_TEXT_LIMIT = 2000

/** Directory under the plugin data directory that holds the task logs. */
const NOTE_TASKS_DIR = 'note-tasks'

/** Directory under the plugin data directory that holds development feedback. */
const FEEDBACK_DIR = 'tuner-feedback'

/** Task states the runner writes; anything else reads as `unknown`. */
const STATES = new Set(['waiting', 'running', 'done', 'failed'])

/** Top-level failure codes the runner can log; everything else is `other:…`. */
const KNOWN_CODES = new Set([
  'truncated',
  'bad-jsonl',
  'bad-cards',
  'no-cards',
  'empty-output',
  'timeout',
  'turn-failed',
])

/** Machine tokens in `basis`, translated only by the human renderer. */
const BASIS_TEXT = {
  code: '按 error.code',
  reparse: '按 output 重解析',
  revalidate: '按当前 source 复验',
  message: '按日志消息',
  'no-output': '无 output，未重解析',
  capped: 'output 已截断保存，未重解析',
  degraded: '无 source，未核对',
}

/** Human labels for skipped log files. */
const SKIP_TEXT = {
  'bad-json': 'JSON 损坏',
  'not-object': '不是 JSON 对象',
  unreadable: '读取失败',
}

/** Human labels for skipped feedback files. */
const FEEDBACK_SKIP_TEXT = {
  'bad-json': 'JSON 损坏',
  'not-object': '不是 JSON 对象',
  'no-text': '缺正文',
  unreadable: '读取失败',
}

/** Human labels for an absent or unreadable feedback directory. */
const FEEDBACK_DIR_TEXT = {
  missing: '不存在',
  unreadable: '读取失败',
  'not-dir': '不是目录',
}

/** Human labels for an unresolved `--library`. */
const LIBRARY_TEXT = {
  'no-libraries': '没有 libraries.json',
  'bad-libraries': 'libraries.json 读不了',
  'unknown-id': 'id 不在 libraries.json 里',
  'missing-dir': '书库目录不存在',
  'not-dir': '书库路径不是目录',
}

/** Help text; the privacy and read-only promises are part of the contract. */
export const USAGE = `笔记调音师 · 离线只读分析

用法：
  node scripts/note-tuner.mjs [选项]

选项：
  --data-dir <dir>    插件数据目录（默认 $DSH_HOME/pdfdesk；$DSH_HOME 未设时为 ~/.dsh）
  --library <id|dir>  可选书库：libraries.json 里的 id，或书库根目录；用于按当前
                      .pdfdesk/source 复验 bad-cards。找不到时降级跳过，不报错
  --since <ISO|ms>    只看 startedAt 不早于该时刻的日志（不带时区的 ISO 按本机时区）
  --limit <n>         只看筛选后最近的 n 条（按 startedAt 倒序）
  --feedback-dir <dir>  开发期反馈目录（默认 <data-dir>/tuner-feedback）
  --no-feedback         不读开发期反馈；与 --feedback-dir 互斥
  --json              输出稳定 JSON（固定键序，便于测试断言）
  --help, -h          显示本帮助

分类：
  ok / truncated / bad-jsonl / bad-cards（unknown-address、empty-block、other）/
  no-cards / empty-output / timeout / turn-failed / other:<error.code>

开发期反馈：
  默认读取 <data-dir>/tuner-feedback/*.{md,json}；只读，不改写任何文件。
  .md：整份文本为正文；文件名兜底为标题；首行「# 标题」与紧随其后的
       tags: / at: / taskId: / book: / code: 行可选（这些行不入正文）。
  .json：{title?, at?, tags?, text|content|body, taskId?|book?|code?}；
         坏 JSON、非对象或缺正文会跳过并计数。
  缺 at 或 at 不合法时用文件 mtime；正文最多显示 ${FEEDBACK_TEXT_LIMIT} 字。
  人类报告末尾输出「开发期反馈」；--json 输出 feedback / feedbackFiles /
  feedbackRefs（按 taskId/book/code 命中 note 日志时给「关联日志」提示）。
  正文超出 ${FEEDBACK_TEXT_LIMIT} 字时明确标注截断。

隐私：
  默认只输出元数据、错误码、行号与统计；note prompt/output 正文永不输出。
  error.message 只保留前 ${MESSAGE_LIMIT} 字。
  开发期反馈的正文会输出（它就是要交给调音师的）；note prompt/output 仍不输出。

只读：
  不写盘、不调用模型、不改任务/笔记/备份；日志或反馈目录不存在时按 0 条处理。

退出码：
  0 = 分析完成（没有日志、没有反馈也是 0）；2 = 参数错误；1 = 未预期错误。
`

/* ------------------------------------------------------------------ basics -- */

/**
 * Whether a value is a non-array object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for a record.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the string.
 */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * A positive timestamp in milliseconds, or null.
 * @param {unknown} value - candidate.
 * @returns {number | null} the timestamp.
 */
function timeOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : null
}

/**
 * A non-negative whole count, or 0.
 * @param {unknown} value - candidate.
 * @returns {number} the count.
 */
function countOf(value) {
  const count = Number(value)
  return Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0
}

/**
 * A short message from any thrown value.
 * @param {unknown} error - the thrown value.
 * @returns {string} the message.
 */
function messageOf(error) {
  if (error !== null && error !== undefined && typeof error.message === 'string' && error.message !== '') {
    return error.message.slice(0, 2000)
  }
  return String(error).slice(0, 2000)
}

/**
 * Compare two strings by code unit, for a deterministic order everywhere.
 * @param {string} left - first.
 * @param {string} right - second.
 * @returns {number} negative, zero or positive.
 */
function compareStrings(left, right) {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * An object of counts with sorted keys, so JSON output is stable.
 * @param {Record<string, number>} counts - raw counts.
 * @returns {Record<string, number>} sorted counts.
 */
function sortedCounts(counts) {
  const output = {}
  for (const key of Object.keys(counts).sort(compareStrings)) output[key] = counts[key]
  return output
}

/**
 * Count values by their string form.
 * @param {unknown[]} values - values.
 * @returns {Record<string, number>} sorted counts.
 */
function countsOf(values) {
  const counts = {}
  for (const value of values) {
    const key = String(value)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return sortedCounts(counts)
}

/* -------------------------------------------------------------------- args -- */

/**
 * The default plugin data directory: `$DSH_HOME/pdfdesk`, else `~/.dsh/pdfdesk`.
 * @param {Record<string, string | undefined>} env - environment.
 * @returns {string} the path.
 */
function defaultDataDir(env) {
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  const home = configured === '' ? join(homedir(), '.dsh') : configured
  return join(home, 'pdfdesk')
}

/**
 * Parse `--since`: an integer number of milliseconds or any `Date.parse` input.
 * A bare integer is milliseconds by contract (so `--since 2026` is 1970).
 * @param {string} value - the argument.
 * @returns {number | null} the timestamp, or null when unusable.
 */
function parseSince(value) {
  const raw = String(value).trim()
  if (raw === '') return null
  if (/^-?\d+$/u.test(raw)) {
    const number = Number(raw)
    return Number.isSafeInteger(number) && number >= 0 ? number : null
  }
  // `Date.parse('2026-12-11')` is UTC midnight, while a bare local date is what
  // a person means here; parse a date-only value as local midnight and reject
  // impossible dates instead of letting them roll into the next month.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(raw)
  if (dateOnly !== null) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const date = new Date(year, month - 1, day)
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
    return date.getTime()
  }
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Parse CLI arguments. `--help` anywhere wins over other errors.
 * @param {string[]} argv - arguments after the script name.
 * @param {Record<string, string | undefined>} [env] - environment.
 * @returns {{ help: boolean, error: string | null, options: object | null }} the parse.
 */
export function parseArgs(argv, env = process.env) {
  const args = Array.isArray(argv) ? argv.map(item => String(item)) : []
  if (args.includes('--help') || args.includes('-h')) {
    return { help: true, error: null, options: null }
  }
  const options = {
    dataDir: resolve(defaultDataDir(env)),
    library: null,
    since: null,
    limit: null,
    json: false,
    feedback: true,
    feedbackDir: null,
  }
  let feedbackDirGiven = false
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index]
    if (flag === '--json') {
      options.json = true
      continue
    }
    if (flag === '--no-feedback') {
      options.feedback = false
      continue
    }
    if (flag === '--data-dir' || flag === '--library' || flag === '--since' || flag === '--limit'
      || flag === '--feedback-dir') {
      const value = args[index + 1]
      if (value === undefined || value.startsWith('--')) {
        return { help: false, error: `${flag} 需要一个值`, options: null }
      }
      index += 1
      if (flag === '--data-dir') {
        if (value.trim() === '') return { help: false, error: '--data-dir 不能为空', options: null }
        options.dataDir = resolve(value)
        continue
      }
      if (flag === '--feedback-dir') {
        if (value.trim() === '') return { help: false, error: '--feedback-dir 不能为空', options: null }
        options.feedbackDir = resolve(value)
        feedbackDirGiven = true
        continue
      }
      if (flag === '--library') {
        options.library = value.trim() === '' ? null : value
        continue
      }
      if (flag === '--since') {
        const since = parseSince(value)
        if (since === null) return { help: false, error: '--since 需要 ISO 时间或非负毫秒数', options: null }
        options.since = since
        continue
      }
      if (!/^\d+$/u.test(value)) {
        return { help: false, error: '--limit 需要正整数', options: null }
      }
      const limit = Number(value)
      if (!Number.isSafeInteger(limit) || limit <= 0) {
        return { help: false, error: '--limit 需要正整数', options: null }
      }
      options.limit = limit
      continue
    }
    return { help: false, error: `未知参数：${flag}`, options: null }
  }
  if (!options.feedback && feedbackDirGiven) {
    return { help: false, error: '--no-feedback 与 --feedback-dir 不能同时使用', options: null }
  }
  return { help: false, error: null, options }
}

/* ------------------------------------------------------------------ library -- */

/**
 * Resolve the optional `--library` argument to a library root.
 *
 * A value containing a path separator (or an absolute path) is a directory; a
 * bare value is an id looked up in `<dataDir>/libraries.json`. Any failure is a
 * normal degraded result — null `resolved` plus a machine `reason` — never a
 * thrown error, because address verification is a bonus.
 * @param {string | null} requested - raw argument.
 * @param {string} dataDir - plugin data directory.
 * @returns {Promise<{ requested: string, resolved: boolean, libraryDir: string | null, reason: string | null } | null>} the resolution.
 */
async function resolveLibrary(requested, dataDir) {
  if (requested === null) return null
  const library = { requested, resolved: false, libraryDir: null, reason: null }
  let dir = ''
  const looksLikePath = isAbsolute(requested) || requested.includes('/') || requested.includes('\\')
  if (looksLikePath) {
    if (requested === '~' || requested.startsWith('~/') || requested.startsWith('~\\')) {
      dir = resolve(homedir(), requested.slice(2))
    } else {
      dir = resolve(requested)
    }
  } else {
    let parsed = null
    try {
      parsed = JSON.parse(await readFile(join(dataDir, 'libraries.json'), 'utf8'))
    } catch (error) {
      library.reason = error !== null && typeof error === 'object' && error.code === 'ENOENT'
        ? 'no-libraries'
        : 'bad-libraries'
      return library
    }
    const items = isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : []
    const found = items.find(item => isRecord(item)
      && item.id === requested
      && typeof item.libraryDir === 'string'
      && item.libraryDir !== '')
    if (found === undefined) {
      library.reason = items.length === 0 ? 'no-libraries' : 'unknown-id'
      return library
    }
    dir = resolve(found.libraryDir)
  }
  library.libraryDir = dir
  const info = await stat(dir).catch(() => null)
  if (info === null) {
    library.reason = 'missing-dir'
    return library
  }
  if (!info.isDirectory()) {
    library.reason = 'not-dir'
    return library
  }
  library.resolved = true
  return library
}

/**
 * A cached source loader for `bad-cards` revalidation.
 * @param {object | null} library - resolved library or null.
 * @returns {(book: string, code: string) => Promise<object | null>} the loader.
 */
function sourceLoader(library) {
  const cache = new Map()
  return async function loadSource(book, code) {
    if (library === null || library.resolved !== true) return null
    if (book === '' || code === '') return null
    const key = `${book}\u0000${code}`
    if (!cache.has(key)) {
      cache.set(key, readSource(library.libraryDir, book, code).catch(() => null))
    }
    return cache.get(key)
  }
}

/* --------------------------------------------------------------------- logs -- */

/**
 * Sanitize one error field. A non-object error is accepted defensively.
 * @param {unknown} value - the stored `error`.
 * @returns {{ code: string, message: string, messageTruncated: boolean } | null} the error.
 */
function errorOf(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    return {
      code: '',
      message: value.slice(0, MESSAGE_LIMIT),
      messageTruncated: value.length > MESSAGE_LIMIT,
    }
  }
  if (!isRecord(value)) return null
  const message = textOf(value.message)
  return {
    code: textOf(value.code).trim(),
    message: message.slice(0, MESSAGE_LIMIT),
    messageTruncated: message.length > MESSAGE_LIMIT,
  }
}

/**
 * Normalize one log record. Unknown fields are ignored; the raw prompt and
 * output are deliberately not kept on the public entry (the output text is
 * returned beside it only for in-memory re-parsing).
 * @param {object} raw - parsed JSON.
 * @param {string} file - log file name.
 * @returns {{ entry: object, output: string | null }} the normalized record.
 */
function normalizeEntry(raw, file) {
  const startedAt = timeOf(raw.startedAt)
  const endedAt = timeOf(raw.endedAt)
  const output = typeof raw.output === 'string' ? raw.output : null
  const modelRaw = isRecord(raw.model) ? raw.model : null
  const model = modelRaw === null
    ? null
    : { provider: textOf(modelRaw.provider), model: textOf(modelRaw.model) }
  const prefixRaw = isRecord(raw.prefix) ? raw.prefix : null
  const sectionRaw = isRecord(raw.section) ? raw.section : null
  const usageRaw = isRecord(raw.usage) ? raw.usage : null
  const cardsRaw = isRecord(raw.cards) ? raw.cards : null
  const entry = {
    file,
    taskId: textOf(raw.taskId) || basename(file, '.json'),
    kind: raw.kind === 'absorb' ? 'absorb' : raw.kind === 'generate' ? 'generate' : 'unknown',
    book: textOf(raw.book),
    code: textOf(raw.code),
    state: STATES.has(raw.state) ? raw.state : 'unknown',
    startedAt,
    endedAt,
    durationMs: startedAt !== null && endedAt !== null && endedAt >= startedAt ? endedAt - startedAt : null,
    model: model !== null && (model.provider !== '' || model.model !== '') ? model : null,
    prefix: prefixRaw === null
      ? null
      : {
        provider: textOf(prefixRaw.provider),
        scan: prefixRaw.scan === true,
        quality: textOf(prefixRaw.quality),
      },
    section: sectionRaw === null
      ? null
      : { kind: textOf(sectionRaw.kind), chars: countOf(sectionRaw.chars) },
    usage: usageRaw === null
      ? null
      : {
        input: countOf(usageRaw.input),
        output: countOf(usageRaw.output),
        total: countOf(usageRaw.total),
        cacheRead: countOf(usageRaw.cacheRead),
      },
    promptChars: typeof raw.prompt === 'string' ? raw.prompt.length : null,
    outputChars: output === null ? null : output.length,
    promptTruncated: raw.promptTruncated === true,
    outputTruncated: raw.outputTruncated === true,
    truncated: raw.truncated === true,
    cards: {
      parsed: countOf(cardsRaw === null ? null : cardsRaw.parsed),
      accepted: countOf(cardsRaw === null ? null : cardsRaw.accepted),
      // The runner logs the written-block count as `blocksWritten`; the public
      // entry calls it `writtenBlocks` to say what it is.
      writtenBlocks: countOf(cardsRaw === null ? null : cardsRaw.blocksWritten),
    },
    warnings: Array.isArray(raw.warnings) ? raw.warnings.length : 0,
    error: errorOf(raw.error),
    address: textOf(raw.address) || null,
  }
  return { entry, output }
}

/**
 * Read every `note-tasks/*.json` under a data directory. Damaged or foreign
 * files are skipped and counted; a missing directory is an empty result.
 * @param {string} dataDir - plugin data directory.
 * @returns {Promise<{ files: object, records: object[] }>} the scan.
 */
async function loadLogs(dataDir) {
  const dir = join(dataDir, NOTE_TASKS_DIR)
  const files = { dir: 'ok', seen: 0, parsed: 0, skipped: 0, skippedList: [] }
  const records = []
  let names
  try {
    names = await readdir(dir)
  } catch (error) {
    files.dir = error !== null && typeof error === 'object' && error.code === 'ENOENT'
      ? 'missing'
      : 'unreadable'
    return { files, records }
  }
  names = names.filter(name => /\.json$/iu.test(name)).sort(compareStrings)
  for (const name of names) {
    files.seen += 1
    let text = ''
    try {
      text = await readFile(join(dir, name), 'utf8')
    } catch {
      files.skippedList.push({ file: name, reason: 'unreadable' })
      continue
    }
    let raw
    try {
      raw = JSON.parse(text.replace(/^\uFEFF/u, ''))
    } catch {
      files.skippedList.push({ file: name, reason: 'bad-json' })
      continue
    }
    if (!isRecord(raw)) {
      files.skippedList.push({ file: name, reason: 'not-object' })
      continue
    }
    files.parsed += 1
    const normalized = normalizeEntry(raw, name)
    if (!needsOutputForClassification(normalized.entry)) normalized.output = null
    records.push(normalized)
  }
  files.skipped = files.skippedList.length
  return { files, records }
}

/* ----------------------------------------------------------------- feedback -- */

/**
 * Normalize a body for display: BOM, line endings and outer whitespace.
 * @param {string} value - raw body.
 * @returns {string} normalized body.
 */
function normalizeBody(value) {
  return value.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').trim()
}

/**
 * Parse a feedback `at`: non-negative milliseconds or any `Date.parse` input.
 * An unusable value is treated as absent so the file mtime can stand in.
 * @param {unknown} value - candidate.
 * @returns {number | null} the timestamp.
 */
function parseFeedbackTime(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (raw === '') return null
  if (/^\d+$/u.test(raw)) {
    const number = Number(raw)
    return Number.isSafeInteger(number) && number > 0 ? number : null
  }
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

/**
 * Normalize tags from an array or a comma / 顿号 separated string.
 * @param {unknown} value - candidate.
 * @returns {string[]} unique tags, in first-seen order.
 */
function normalizeTags(value) {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string' ? value.split(/[,，、;；]/u) : []
  const tags = []
  for (const item of items) {
    if (typeof item !== 'string') continue
    const tag = item.replace(/\s+/gu, ' ').trim()
    if (tag !== '' && !tags.includes(tag)) tags.push(tag)
  }
  return tags
}

/**
 * A one-line feedback title; the file name is the fallback.
 * @param {unknown} value - candidate.
 * @param {string} file - feedback file name.
 * @returns {string} the title.
 */
function normalizeTitle(value, file) {
  const title = typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''
  return title === '' ? basename(file).replace(/\.[^.]+$/u, '') : title
}

/**
 * Pick the optional note-task references out of a feedback record.
 * @param {object} raw - JSON record or the markdown header map.
 * @returns {{ taskId: string, book: string, code: string }} refs.
 */
function refsOf(raw) {
  return {
    taskId: textOf(raw.taskId).trim(),
    book: textOf(raw.book).trim(),
    code: textOf(raw.code).trim(),
  }
}

/**
 * Build one public feedback entry and the refs kept beside it. The body is
 * capped at `FEEDBACK_TEXT_LIMIT`; `truncated` is the explicit marker.
 * @param {string} file - feedback file name.
 * @param {string} title - display title.
 * @param {number | null} at - timestamp.
 * @param {string[]} tags - tags.
 * @param {string} body - normalized body.
 * @param {{ taskId: string, book: string, code: string }} refs - note refs.
 * @returns {{ item: object, refs: object }} the parsed feedback.
 */
function feedbackOf(file, title, at, tags, body, refs) {
  return {
    item: {
      file,
      title,
      at,
      tags,
      text: body.slice(0, FEEDBACK_TEXT_LIMIT),
      truncated: body.length > FEEDBACK_TEXT_LIMIT,
    },
    refs,
  }
}

/** Header keys accepted in a markdown feedback file (lower-case). */
const MARKDOWN_META_KEYS = new Set(['tags', 'at', 'taskid', 'book', 'code'])

/**
 * Parse a `.md` feedback file. The whole text is the body; a leading `# title`
 * and the meta lines directly under it are optional metadata, not body.
 * @param {string} source - file text.
 * @param {string} file - file name.
 * @param {number | null} mtime - file mtime, the fallback `at`.
 * @returns {{ item: object, refs: object } | { item: null, reason: string }} the parse.
 */
function parseFeedbackMarkdown(source, file, mtime) {
  const lines = source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split('\n')
  let index = 0
  while (index < lines.length && lines[index].trim() === '') index += 1
  let title = ''
  if (index < lines.length) {
    const heading = /^#\s+(.+)$/u.exec(lines[index].trim())
    if (heading !== null) {
      title = heading[1]
      index += 1
    }
  }
  const meta = {}
  while (index < lines.length) {
    const line = lines[index].trim()
    if (line === '') break
    const match = /^([A-Za-z][A-Za-z0-9_-]*)\s*[:：]\s*(.*)$/u.exec(line)
    if (match === null) break
    const key = match[1].toLowerCase()
    if (!MARKDOWN_META_KEYS.has(key)) break
    meta[key] = match[2]
    index += 1
  }
  const body = normalizeBody(lines.slice(index).join('\n'))
  if (body === '') return { item: null, reason: 'no-text' }
  return feedbackOf(
    file,
    normalizeTitle(title, file),
    parseFeedbackTime(meta.at) ?? mtime,
    normalizeTags(meta.tags),
    body,
    refsOf(meta),
  )
}

/**
 * Parse a `.json` feedback file. `text`, `content` and `body` are aliases; the
 * first non-empty one wins, and a record without any of them is skipped.
 * @param {object} raw - parsed JSON object.
 * @param {string} file - file name.
 * @param {number | null} mtime - file mtime, the fallback `at`.
 * @returns {{ item: object, refs: object } | { item: null, reason: string }} the parse.
 */
function parseFeedbackJson(raw, file, mtime) {
  let body = ''
  for (const candidate of [raw.text, raw.content, raw.body]) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      body = normalizeBody(candidate)
      break
    }
  }
  if (body === '') return { item: null, reason: 'no-text' }
  return feedbackOf(
    file,
    normalizeTitle(raw.title, file),
    parseFeedbackTime(raw.at) ?? mtime,
    normalizeTags(raw.tags),
    body,
    refsOf(raw),
  )
}

/**
 * Newest first; an unknown time goes last, ties by file name.
 * @param {object} left - first entry.
 * @param {object} right - second entry.
 * @returns {number} comparison.
 */
function compareFeedback(left, right) {
  if (left.at !== right.at) {
    if (left.at === null) return 1
    if (right.at === null) return -1
    return right.at - left.at
  }
  return compareStrings(left.file, right.file)
}

/**
 * Read every `tuner-feedback/*.{md,json}` under a directory. Damaged or
 * body-less files are skipped and counted; a missing directory is an empty
 * result, never an error.
 * @param {string} dir - feedback directory.
 * @returns {Promise<{ files: object, items: object[], refs: Map<string, object> }>} the scan.
 */
async function loadFeedback(dir) {
  const files = { dir: 'ok', seen: 0, parsed: 0, skipped: 0, skippedList: [] }
  const items = []
  const refs = new Map()
  let names
  try {
    names = await readdir(dir)
  } catch (error) {
    files.dir = error !== null && typeof error === 'object' && error.code === 'ENOENT'
      ? 'missing'
      : error !== null && typeof error === 'object' && error.code === 'ENOTDIR' ? 'not-dir' : 'unreadable'
    return { files, items, refs }
  }
  names = names.filter(name => /\.(md|json)$/iu.test(name)).sort(compareStrings)
  for (const name of names) {
    files.seen += 1
    let source = ''
    try {
      source = await readFile(join(dir, name), 'utf8')
    } catch {
      files.skippedList.push({ file: name, reason: 'unreadable' })
      continue
    }
    const info = await stat(join(dir, name)).catch(() => null)
    const mtime = info !== null && Number.isFinite(info.mtimeMs) && info.mtimeMs > 0
      ? Math.trunc(info.mtimeMs)
      : null
    let parsed
    if (/\.json$/iu.test(name)) {
      let raw
      try {
        raw = JSON.parse(source.replace(/^\uFEFF/u, ''))
      } catch {
        files.skippedList.push({ file: name, reason: 'bad-json' })
        continue
      }
      if (!isRecord(raw)) {
        files.skippedList.push({ file: name, reason: 'not-object' })
        continue
      }
      parsed = parseFeedbackJson(raw, name, mtime)
    } else {
      parsed = parseFeedbackMarkdown(source, name, mtime)
    }
    if (parsed.item === null) {
      files.skippedList.push({ file: name, reason: parsed.reason })
      continue
    }
    files.parsed += 1
    items.push(parsed.item)
    refs.set(name, parsed.refs)
  }
  files.skipped = files.skippedList.length
  items.sort(compareFeedback)
  return { files, items, refs }
}

/**
 * The optional `taskId` / `book` / `code` links between feedback and note logs.
 * A feedback file with no reference, or a reference that matches no log, adds
 * no row; the hint is a bonus, never a requirement.
 * @param {{ entry: object }[]} records - every scanned log record.
 * @param {Map<string, object>} refs - feedback file name -> refs.
 * @returns {{ file: string, field: string, value: string, matched: number }[]} the links.
 */
function feedbackLinksOf(records, refs) {
  const taskIds = new Set()
  const books = new Map()
  const codes = new Map()
  for (const record of records) {
    const entry = record.entry
    if (entry.taskId !== '') taskIds.add(entry.taskId)
    if (entry.book !== '') books.set(entry.book, (books.get(entry.book) ?? 0) + 1)
    if (entry.code !== '') codes.set(entry.code, (codes.get(entry.code) ?? 0) + 1)
  }
  const links = []
  for (const [file, ref] of [...refs.entries()].sort((left, right) => compareStrings(left[0], right[0]))) {
    const candidates = [
      ['taskId', taskIds.has(ref.taskId) ? 1 : 0],
      ['book', books.get(ref.book) ?? 0],
      ['code', codes.get(ref.code) ?? 0],
    ]
    for (const [field, matched] of candidates) {
      if (ref[field] === '' || matched === 0) continue
      links.push({ file, field, value: ref[field], matched })
    }
  }
  return links
}

/* ------------------------------------------------------------ classification -- */

/**
 * Whether the stored answer is needed for classification. Keeping raw answers
 * for every successful run would hold up to `NOTE_LOG_OUTPUT_CHARS` each; only
 * the two card-contract failures are re-parsed, and a size-capped answer is
 * never re-parsed.
 * @param {object} entry - normalized entry.
 * @returns {boolean} true when `output` should stay in memory.
 */
function needsOutputForClassification(entry) {
  if (entry.error === null || entry.outputTruncated) return false
  return entry.error.code === 'bad-jsonl' || entry.error.code === 'bad-cards'
}

/**
 * Whether the stored answer can be re-parsed without mistaking a saved-size cap
 * for model truncation.
 * @param {string | null} output - stored output text.
 * @param {object} entry - normalized entry.
 * @returns {{ ok: true, parsed: object } | { ok: false, reason: 'no-output' | 'capped' }} the result.
 */
function reparseOf(output, entry) {
  if (entry.outputTruncated) return { ok: false, reason: 'capped' }
  if (output === null) return { ok: false, reason: 'no-output' }
  return { ok: true, parsed: parseNoteJsonl(output) }
}

/**
 * The `bad-cards` subcategory implied by a message's first errors.
 * Messages are `describeNoteCardErrors` output; a 200-char cap may hide mixed
 * errors, so this is a hint, not proof.
 * @param {string} message - the stored error message.
 * @returns {string[]} recognized subcodes (0, 1 or 2).
 */
function messageHints(message) {
  const text = typeof message === 'string' ? message : ''
  const hints = []
  if (text.includes('地址不在本章')) hints.push('unknown-address')
  if (text.includes('块没有任何内容')) hints.push('empty-block')
  return hints
}

/**
 * Pick a `bad-cards` subcategory from message hints.
 * @param {string[]} hints - recognized subcodes.
 * @returns {string} a `bad-cards/...` detail token.
 */
function hintDetail(hints) {
  const unknown = hints.includes('unknown-address')
  const empty = hints.includes('empty-block')
  if (unknown && !empty) return 'bad-cards/unknown-address'
  if (empty && !unknown) return 'bad-cards/empty-block'
  return 'bad-cards/other'
}

/**
 * Pick a `bad-cards` subcategory from revalidation errors.
 * @param {object[]} errors - `validateNoteCards` errors.
 * @returns {string} a `bad-cards/...` detail token.
 */
function subdivideErrors(errors) {
  const codes = new Set()
  for (const error of Array.isArray(errors) ? errors : []) {
    if (isRecord(error) && typeof error.code === 'string') codes.add(error.code)
  }
  if (codes.size === 1 && codes.has('unknown-address')) return 'bad-cards/unknown-address'
  if (codes.size === 1 && codes.has('empty-block')) return 'bad-cards/empty-block'
  return 'bad-cards/other'
}

/**
 * Classify one `bad-jsonl` failure against a fresh parse of the answer.
 * @param {object} entry - normalized entry.
 * @param {string | null} output - stored answer.
 * @param {object} classification - mutable classification.
 * @returns {object} the classification.
 */
function classifyBadJsonl(entry, output, classification) {
  classification.detail = 'bad-jsonl'
  const prepared = reparseOf(output, entry)
  if (!prepared.ok) {
    classification.basis = prepared.reason
    classification.consistent = null
    return classification
  }
  const parsed = prepared.parsed
  classification.basis = 'reparse'
  if (parsed.truncated) {
    classification.derived = 'truncated'
    classification.consistent = false
  } else if (parsed.errors.length > 0) {
    classification.consistent = true
  } else {
    classification.derived = parsed.cards.length === 0 ? 'no-cards' : 'ok'
    classification.consistent = false
  }
  return classification
}

/**
 * Classify one `bad-cards` failure: re-parse, then either revalidate against the
 * current source (preferred), fall back to the message's subcode, or degrade.
 * @param {object} entry - normalized entry.
 * @param {string | null} output - stored answer.
 * @param {(book: string, code: string) => Promise<object | null>} loadSource - source loader.
 * @param {object} classification - mutable classification.
 * @returns {Promise<object>} the classification.
 */
async function classifyBadCards(entry, output, loadSource, classification) {
  classification.detail = 'bad-cards/other'
  const prepared = reparseOf(output, entry)
  if (!prepared.ok) {
    classification.basis = prepared.reason
    classification.consistent = null
    return classification
  }
  const parsed = prepared.parsed
  classification.basis = 'reparse'
  if (parsed.truncated) {
    classification.derived = 'truncated'
    classification.consistent = false
    return classification
  }
  if (parsed.errors.length > 0) {
    classification.derived = 'bad-jsonl'
    classification.consistent = false
    return classification
  }
  if (parsed.cards.length === 0) {
    classification.derived = 'no-cards'
    classification.consistent = false
    return classification
  }
  const message = entry.error === null ? '' : entry.error.message
  const hints = messageHints(message)
  // An absorb run validates with `validateNotePatch` plus the notebook's known
  // addresses (qa blocks allowed); the log does not carry that notebook, so a
  // faithful revalidation is impossible. Keep the message hint and say so.
  if (entry.kind === 'absorb') {
    classification.detail = hintDetail(hints)
    classification.basis = hints.length > 0 ? 'message' : 'degraded'
    classification.consistent = null
    return classification
  }
  const source = await loadSource(entry.book, entry.code)
  if (source === null) {
    classification.detail = hintDetail(hints)
    classification.basis = hints.length > 0 ? 'message' : 'degraded'
    classification.consistent = null
    return classification
  }
  let verdict = null
  try {
    verdict = validateNoteCards(parsed.cards, source, { tolerateUnknown: true })
  } catch {
    verdict = null
  }
  if (verdict === null) {
    classification.detail = hintDetail(hints)
    classification.basis = hints.length > 0 ? 'message' : 'degraded'
    classification.consistent = null
    return classification
  }
  if (verdict.ok !== true) {
    classification.detail = subdivideErrors(verdict.errors)
    classification.basis = 'revalidate'
    classification.consistent = true
    return classification
  }
  // The source on disk now accepts the batch (a re-run may have rebuilt it).
  // Keep the message's finer subcode, but record that revalidation disagrees.
  classification.detail = hintDetail(hints)
  classification.basis = hints.length > 0 ? 'message' : 'revalidate'
  classification.consistent = false
  classification.derived = 'ok'
  return classification
}

/**
 * Build the classification of one entry. The top-level `code` is always the
 * log's `error.code` (or `ok` for a done run), so a detail always reconciles
 * with the recorded failure code; `derived`/`consistent` report whether a fresh
 * parse or source revalidation reproduced it.
 * @param {object} entry - normalized entry.
 * @param {string | null} output - stored answer (not exposed).
 * @param {(book: string, code: string) => Promise<object | null>} loadSource - source loader.
 * @returns {Promise<object>} `{ code, detail, basis, consistent, derived }`.
 */
async function classifyEntry(entry, output, loadSource) {
  const classification = {
    code: 'ok',
    detail: 'ok',
    basis: 'code',
    consistent: true,
    derived: null,
  }
  if (entry.error === null) {
    if (entry.state === 'done') return classification
    classification.code = 'other'
    classification.detail = 'other:no-error'
    return classification
  }
  const code = entry.error.code === '' ? 'task-failed' : entry.error.code
  classification.code = code
  if (code === 'bad-jsonl') return classifyBadJsonl(entry, output, classification)
  if (code === 'bad-cards') return classifyBadCards(entry, output, loadSource, classification)
  if (KNOWN_CODES.has(code)) {
    classification.detail = code
    return classification
  }
  classification.detail = `other:${code}`
  return classification
}

/* ----------------------------------------------------------------- analysis -- */

/**
 * Newest first; records without a start time go last, and ties stay stable by
 * task id then file name.
 * @param {{ entry: object }} left - first record.
 * @param {{ entry: object }} right - second record.
 * @returns {number} comparison.
 */
function compareRecords(left, right) {
  const a = left.entry.startedAt
  const b = right.entry.startedAt
  if (a === null && b === null) {
    return compareStrings(left.entry.taskId, right.entry.taskId)
      || compareStrings(left.entry.file, right.entry.file)
  }
  if (a === null) return 1
  if (b === null) return -1
  if (a !== b) return b - a
  return compareStrings(left.entry.taskId, right.entry.taskId)
    || compareStrings(left.entry.file, right.entry.file)
}

/**
 * One group's time span and totals, keyed by `book + code`.
 * @param {object[]} entries - classified entries.
 * @returns {object[]} groups, reruns first.
 */
function buildGroups(entries) {
  const byKey = new Map()
  for (const entry of entries) {
    const key = `${entry.book}\u0000${entry.code}`
    let group = byKey.get(key)
    if (group === undefined) {
      group = {
        book: entry.book,
        code: entry.code,
        attempts: 0,
        kinds: { generate: 0, absorb: 0, unknown: 0 },
        states: {},
        firstStartedAt: null,
        lastEndedAt: null,
        totalTokens: 0,
        usageLogs: 0,
        totalDurationMs: 0,
        durationEntries: 0,
      }
      byKey.set(key, group)
    }
    group.attempts += 1
    const kind = entry.kind === 'absorb' ? 'absorb' : entry.kind === 'generate' ? 'generate' : 'unknown'
    group.kinds[kind] += 1
    group.states[entry.state] = (group.states[entry.state] ?? 0) + 1
    if (entry.startedAt !== null && (group.firstStartedAt === null || entry.startedAt < group.firstStartedAt)) {
      group.firstStartedAt = entry.startedAt
    }
    const endedAt = entry.endedAt !== null ? entry.endedAt : entry.startedAt
    if (endedAt !== null && (group.lastEndedAt === null || endedAt > group.lastEndedAt)) {
      group.lastEndedAt = endedAt
    }
    if (entry.usage !== null) {
      group.totalTokens += entry.usage.total
      group.usageLogs += 1
    }
    if (entry.durationMs !== null) {
      group.totalDurationMs += entry.durationMs
      group.durationEntries += 1
    }
  }
  const groups = []
  for (const group of byKey.values()) {
    groups.push({
      book: group.book,
      code: group.code,
      attempts: group.attempts,
      rerun: group.attempts > 1,
      kinds: group.kinds,
      states: sortedCounts(group.states),
      firstStartedAt: group.firstStartedAt,
      lastEndedAt: group.lastEndedAt,
      spanMs: group.firstStartedAt !== null && group.lastEndedAt !== null
        ? group.lastEndedAt - group.firstStartedAt
        : null,
      totalTokens: group.totalTokens,
      usageLogs: group.usageLogs,
      totalDurationMs: group.totalDurationMs,
      durationEntries: group.durationEntries,
    })
  }
  groups.sort((left, right) => {
    if (left.rerun !== right.rerun) return left.rerun ? -1 : 1
    if (left.attempts !== right.attempts) return right.attempts - left.attempts
    return compareStrings(left.book, right.book) || compareStrings(left.code, right.code)
  })
  return groups
}

/**
 * A numeric range over the entries that have the value.
 * @param {number[]} values - present values.
 * @param {number} total - total entries.
 * @returns {{ present: number, missing: number, min: number | null, max: number | null, total: number }} the range.
 */
function rangeOf(values, total) {
  if (values.length === 0) {
    return { present: 0, missing: total, min: null, max: null, total: 0 }
  }
  let min = values[0]
  let max = values[0]
  let sum = 0
  for (const value of values) {
    if (value < min) min = value
    if (value > max) max = value
    sum += value
  }
  return { present: values.length, missing: total - values.length, min, max, total: sum }
}

/**
 * Counts and totals for the shown entries.
 * @param {object[]} entries - classified entries.
 * @param {object[]} groups - chapter groups.
 * @returns {object} the summary.
 */
function summarize(entries, groups) {
  const states = countsOf(entries.map(entry => entry.state))
  const errorCodes = countsOf(entries.map(entry => entry.classification.code))
  const classifications = countsOf(entries.map(entry => entry.classification.detail))
  const recheck = { reproduced: 0, contradicted: 0, unchecked: 0 }
  const usage = { logs: 0, missing: 0, total: 0, input: 0, output: 0, cacheRead: 0 }
  const promptChars = []
  const outputChars = []
  const writeback = { doneRuns: 0, runsWithWrites: 0, parsedCards: 0, accepted: 0, blocksWritten: 0 }
  let warnings = 0
  let durationEntries = 0
  let totalDurationMs = 0
  for (const entry of entries) {
    if (entry.classification.consistent === true) recheck.reproduced += 1
    else if (entry.classification.consistent === false) recheck.contradicted += 1
    else recheck.unchecked += 1
    if (entry.usage !== null) {
      usage.logs += 1
      usage.total += entry.usage.total
      usage.input += entry.usage.input
      usage.output += entry.usage.output
      usage.cacheRead += entry.usage.cacheRead
    }
    if (entry.promptChars !== null) promptChars.push(entry.promptChars)
    if (entry.outputChars !== null) outputChars.push(entry.outputChars)
    if (entry.state === 'done') {
      writeback.doneRuns += 1
      if (entry.cards.writtenBlocks > 0) writeback.runsWithWrites += 1
    }
    writeback.parsedCards += entry.cards.parsed
    writeback.accepted += entry.cards.accepted
    writeback.blocksWritten += entry.cards.writtenBlocks
    warnings += entry.warnings
    if (entry.durationMs !== null) {
      durationEntries += 1
      totalDurationMs += entry.durationMs
    }
  }
  usage.missing = entries.length - usage.logs
  return {
    entries: entries.length,
    states,
    errorCodes,
    classifications,
    recheck,
    usage,
    duration: { entries: durationEntries, totalMs: totalDurationMs },
    chars: {
      prompt: rangeOf(promptChars, entries.length),
      output: rangeOf(outputChars, entries.length),
    },
    writeback,
    warnings: { total: warnings },
    groups: {
      total: groups.length,
      rerun: groups.filter(group => group.rerun).length,
    },
  }
}

/**
 * Analyze the note-task logs and the development feedback. Read-only; no clock
 * is read, so the report is deterministic for a given set of files and
 * arguments (a feedback file without `at` uses its mtime, which is a file fact).
 * @param {{ dataDir?: string, library?: string | null, since?: number | null,
 *   limit?: number | null, feedback?: boolean, feedbackDir?: string | null }} [input] - options (normally from `parseArgs`).
 * @returns {Promise<object>} the stable report.
 */
export async function analyze(input = {}) {
  const options = isRecord(input) ? input : {}
  const dataDir = resolve(textOf(options.dataDir) || defaultDataDir(process.env))
  const libraryRequested = typeof options.library === 'string' && options.library !== ''
    ? options.library
    : null
  const since = options.since === null || options.since === undefined ? null : Number(options.since)
  if (since !== null && (!Number.isFinite(since) || since < 0)) throw new Error('since 不合法')
  const limit = options.limit === null || options.limit === undefined ? null : Number(options.limit)
  if (limit !== null && (!Number.isSafeInteger(limit) || limit <= 0)) throw new Error('limit 不合法')
  const feedbackEnabled = options.feedback !== false
  const feedbackRequested = textOf(options.feedbackDir).trim()
  const feedbackDir = feedbackEnabled
    ? resolve(feedbackRequested === '' ? join(dataDir, FEEDBACK_DIR) : feedbackRequested)
    : null

  const library = await resolveLibrary(libraryRequested, dataDir)
  const scan = await loadLogs(dataDir)
  const feedback = feedbackDir === null
    ? { files: { dir: 'off', seen: 0, parsed: 0, skipped: 0, skippedList: [] }, items: [], refs: new Map() }
    : await loadFeedback(feedbackDir)
  const matched = since === null
    ? scan.records.slice()
    : scan.records.filter(record => record.entry.startedAt !== null && record.entry.startedAt >= since)
  const excludedBySince = scan.records.length - matched.length
  matched.sort(compareRecords)
  const shown = limit === null ? matched : matched.slice(0, limit)
  const loadSource = sourceLoader(library)
  const entries = []
  for (const record of shown) {
    const classification = await classifyEntry(record.entry, record.output, loadSource)
    entries.push({ ...record.entry, classification })
  }
  const groups = buildGroups(entries)
  const summary = summarize(entries, groups)
  const timeRange = { startedAtMin: null, startedAtMax: null, endedAtMax: null }
  for (const entry of entries) {
    if (entry.startedAt !== null) {
      if (timeRange.startedAtMin === null || entry.startedAt < timeRange.startedAtMin) {
        timeRange.startedAtMin = entry.startedAt
      }
      if (timeRange.startedAtMax === null || entry.startedAt > timeRange.startedAtMax) {
        timeRange.startedAtMax = entry.startedAt
      }
    }
    if (entry.endedAt !== null && (timeRange.endedAtMax === null || entry.endedAt > timeRange.endedAtMax)) {
      timeRange.endedAtMax = entry.endedAt
    }
  }
  return {
    format: REPORT_FORMAT,
    tool: TOOL,
    readOnly: true,
    dataDir,
    options: { library: libraryRequested, since, limit, feedback: feedbackEnabled, feedbackDir },
    library,
    files: scan.files,
    filters: {
      since,
      limit,
      matched: matched.length,
      shown: entries.length,
      excludedBySince,
      droppedByLimit: matched.length - shown.length,
    },
    timeRange,
    entries,
    groups,
    summary,
    feedback: feedback.items,
    feedbackFiles: feedback.files,
    feedbackRefs: feedbackLinksOf(scan.records, feedback.refs),
  }
}

/* ------------------------------------------------------------------ render -- */

/**
 * Format an integer with thousands separators.
 * @param {number} value - the number.
 * @returns {string} the text.
 */
function formatInteger(value) {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
}

/**
 * Local `YYYY-MM-DD HH:mm:ss`.
 * @param {number} ms - timestamp.
 * @returns {string} the text.
 */
function formatTime(ms) {
  const date = new Date(ms)
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * A compact duration; '-' for an unknown value.
 * @param {number | null} ms - milliseconds.
 * @returns {string} the text.
 */
function formatDuration(ms) {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '-'
  if (ms < 1000) return `${Math.round(ms)} 毫秒`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    const rest = seconds % 60
    return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
  }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`
}

/**
 * A count range like `8,124` or `5,691–8,124`, with the covered count.
 * @param {{ present: number, missing: number, min: number | null, max: number | null }} range - the range.
 * @returns {string} the text.
 */
function formatRange(range) {
  if (range.present === 0 || range.min === null || range.max === null) return '-'
  const span = range.min === range.max
    ? formatInteger(range.min)
    : `${formatInteger(range.min)}–${formatInteger(range.max)}`
  return range.missing > 0
    ? `${span}（${range.present} 条，缺 ${range.missing} 条）`
    : `${span}（${range.present} 条）`
}

/**
 * `key count · key count` with sorted keys.
 * @param {Record<string, number>} counts - counts.
 * @returns {string} the text.
 */
function formatCountsInline(counts) {
  const keys = Object.keys(counts)
  if (keys.length === 0) return '无'
  return keys.map(key => `${key} ${formatInteger(counts[key])}`).join(' · ')
}

/**
 * `provider/model`, or '-'.
 * @param {{ provider: string, model: string } | null} model - the model.
 * @returns {string} the text.
 */
function formatModel(model) {
  if (model === null) return '-'
  const parts = [model.provider, model.model].filter(part => part !== '')
  return parts.length === 0 ? '-' : parts.join('/')
}

/**
 * `provider/quality[/scan]`, or '-'.
 * @param {{ provider: string, scan: boolean, quality: string } | null} prefix - the prefix facts.
 * @returns {string} the text.
 */
function formatPrefix(prefix) {
  if (prefix === null) return '-'
  const parts = []
  if (prefix.provider !== '') parts.push(prefix.provider)
  if (prefix.quality !== '') parts.push(prefix.quality)
  if (prefix.scan) parts.push('scan')
  return parts.length === 0 ? '-' : parts.join('/')
}

/**
 * `kind chars 字`, or '-'.
 * @param {{ kind: string, chars: number } | null} section - the section facts.
 * @returns {string} the text.
 */
function formatSection(section) {
  if (section === null) return '-'
  const kind = section.kind === '' ? '未知' : section.kind
  return `${kind} ${formatInteger(section.chars)} 字`
}

/**
 * `输入 … · 输出 … · 合计 … · cacheRead …`, or '-'.
 * @param {{ input: number, output: number, total: number, cacheRead: number } | null} usage - usage.
 * @returns {string} the text.
 */
function formatUsage(usage) {
  if (usage === null) return '-'
  return `输入 ${formatInteger(usage.input)} · 输出 ${formatInteger(usage.output)}`
    + ` · 合计 ${formatInteger(usage.total)} · cacheRead ${formatInteger(usage.cacheRead)}`
}

/**
 * The card counts line.
 * @param {{ parsed: number, accepted: number, writtenBlocks: number }} cards - counts.
 * @returns {string} the text.
 */
function formatCards(cards) {
  return `解析 ${formatInteger(cards.parsed)} · 通过 ${formatInteger(cards.accepted)}`
    + ` · 写回 ${formatInteger(cards.writtenBlocks)} 块`
}

/**
 * One classification with the evidence that produced it.
 * @param {{ detail: string, basis: string, consistent: boolean | null, derived: string | null }} classification - the classification.
 * @returns {string} the text.
 */
function formatClassification(classification) {
  const parts = [BASIS_TEXT[classification.basis] ?? classification.basis]
  if (classification.consistent === true && classification.basis !== 'code') parts.push('复现')
  if (classification.consistent === false) parts.push('复验不一致')
  if (classification.consistent === null) parts.push('未核对')
  if (classification.derived === 'ok') parts.push('按当前复验已通过')
  if (classification.derived !== null && classification.derived !== 'ok') {
    parts.push(`更接近 ${classification.derived}`)
  }
  return `${classification.detail}（${parts.join('；')}）`
}

/**
 * Whether the report says the feedback scan was switched off.
 * @param {object} report - `analyze` output.
 * @returns {boolean} true when `--no-feedback` was used.
 */
function feedbackDisabled(report) {
  return isRecord(report.options) && report.options.feedback === false
}

/**
 * Append the development-feedback section. Unlike a note log, the feedback body
 * is printed on purpose: the tuner is the reader it is written for.
 * @param {string[]} lines - report lines.
 * @param {object} report - `analyze` output.
 * @returns {void}
 */
function renderFeedback(lines, report) {
  const files = isRecord(report.feedbackFiles)
    ? report.feedbackFiles
    : { dir: 'missing', seen: 0, parsed: 0, skipped: 0, skippedList: [] }
  const items = Array.isArray(report.feedback) ? report.feedback : []
  lines.push('')
  if (feedbackDisabled(report) || files.dir === 'off') {
    lines.push('开发期反馈：已关闭（--no-feedback）')
    return
  }
  lines.push(`开发期反馈（${formatInteger(items.length)} 条）`)
  const dir = isRecord(report.options) && typeof report.options.feedbackDir === 'string'
    ? report.options.feedbackDir
    : ''
  if (dir !== '') {
    const status = FEEDBACK_DIR_TEXT[files.dir]
    lines.push(`  目录：${dir}${status === undefined ? '' : `（${status}，按 0 条处理）`}`)
  }
  if (files.dir === 'ok') {
    lines.push(`  文件：${formatInteger(files.seen)} 个（解析 ${formatInteger(files.parsed)}，跳过 ${formatInteger(files.skipped)}）`)
    if (files.skippedList.length > 0) {
      const skipped = files.skippedList
        .map(item => `${item.file}（${FEEDBACK_SKIP_TEXT[item.reason] ?? item.reason}）`)
        .join('；')
      lines.push(`  跳过：${skipped}`)
    }
  }
  if (items.length === 0) {
    if (files.dir === 'ok') lines.push('  无反馈。')
    return
  }
  const links = Array.isArray(report.feedbackRefs) ? report.feedbackRefs : []
  items.forEach((item, index) => {
    const when = item.at === null ? '时间未知' : formatTime(item.at)
    const tags = item.tags.length === 0 ? 'tags: -' : `tags: ${item.tags.join(', ')}`
    lines.push('')
    lines.push(`  [${index + 1}] ${item.title} · ${when} · ${tags}`)
    const owned = links.filter(link => link.file === item.file)
    if (owned.length > 0) {
      const hint = owned.map(link => `${link.field}=${link.value}（命中 ${formatInteger(link.matched)} 条）`)
      lines.push(`      关联日志：${hint.join('；')}`)
    }
    if (item.truncated) {
      lines.push(`      正文（已截断到前 ${FEEDBACK_TEXT_LIMIT} 字）：`)
    } else {
      lines.push(`      正文（${formatInteger(item.text.length)} 字）：`)
    }
    for (const bodyLine of item.text.split('\n')) {
      lines.push(bodyLine === '' ? '' : `        ${bodyLine}`)
    }
  })
}

/**
 * Render the default human report. It never contains note prompt/output text:
 * the fixture with a sentinel body is the test's guarantee. Feedback bodies are
 * printed on purpose and are a separate file family.
 * @param {object} report - `analyze` output.
 * @returns {string} the text.
 */
export function renderHuman(report) {
  const lines = []
  lines.push('笔记调音师 · 离线只读分析')
  lines.push('只读：不写盘、不调模型；默认只输出元数据、错误码、行号与统计，不输出 prompt/output 正文。')
  lines.push('')
  lines.push(`数据目录：${report.dataDir}`)
  const files = report.files
  if (files.dir === 'missing') {
    lines.push(`日志目录：${join(report.dataDir, NOTE_TASKS_DIR)}（不存在，按 0 条处理）`)
  } else if (files.dir === 'unreadable') {
    lines.push(`日志目录：${join(report.dataDir, NOTE_TASKS_DIR)}（读取失败，按 0 条处理）`)
  } else {
    lines.push(`日志文件：${formatInteger(files.seen)} 个（解析 ${formatInteger(files.parsed)}，跳过 ${formatInteger(files.skipped)}）`)
  }
  if (files.skippedList.length > 0) {
    const skipped = files.skippedList
      .map(item => `${item.file}（${SKIP_TEXT[item.reason] ?? item.reason}）`)
      .join('；')
    lines.push(`  跳过：${skipped}`)
  }
  if (report.timeRange.startedAtMin !== null) {
    const ended = report.timeRange.endedAtMax === null ? '?' : formatTime(report.timeRange.endedAtMax)
    lines.push(`时间范围：${formatTime(report.timeRange.startedAtMin)} → ${ended}`)
  }
  const since = report.filters.since === null ? '--since 未设' : `--since ${formatTime(report.filters.since)}`
  const limit = report.filters.limit === null ? '--limit 未设' : `--limit ${formatInteger(report.filters.limit)}`
  lines.push(`筛选：${since} · ${limit}；显示 ${formatInteger(report.filters.shown)} / ${formatInteger(report.filters.matched)} 条`)
  if (report.library === null) {
    lines.push('书库：未指定（bad-cards 只按日志消息细分）')
  } else if (report.library.resolved) {
    lines.push(`书库：${report.library.requested}（已解析）`)
  } else {
    const reason = LIBRARY_TEXT[report.library.reason] ?? report.library.reason
    lines.push(`书库：${report.library.requested}（未解析：${reason}；地址核对降级）`)
  }
  if (report.entries.length === 0) {
    lines.push('')
    lines.push('没有匹配的任务日志。')
    renderFeedback(lines, report)
    return `${lines.join('\n')}\n`
  }
  lines.push('')
  lines.push(`任务（${formatInteger(report.entries.length)} 条，按开始时间倒序）`)
  report.entries.forEach((entry, index) => {
    lines.push('')
    lines.push(`[${index + 1}] ${entry.taskId} · ${entry.kind} · ${entry.state}`)
    const book = entry.book === '' ? '?' : entry.book
    const code = entry.code === '' ? '?' : entry.code
    const when = entry.startedAt === null
      ? '开始时间未知'
      : `${formatTime(entry.startedAt)} → ${entry.endedAt === null ? '?' : formatTime(entry.endedAt)}`
        + `（${formatDuration(entry.durationMs)}）`
    const address = entry.address === null ? '' : ` · 收入地址 ${entry.address}`
    lines.push(`    ${book} / ${code} · ${when}${address}`)
    lines.push(`    模型 ${formatModel(entry.model)} · prefix ${formatPrefix(entry.prefix)} · section ${formatSection(entry.section)}`)
    lines.push(`    用量 ${formatUsage(entry.usage)}`)
    lines.push(`    字数 prompt ${entry.promptChars === null ? '-' : formatInteger(entry.promptChars)}`
      + ` · output ${entry.outputChars === null ? '-' : formatInteger(entry.outputChars)}`
      + ` · 卡片 ${formatCards(entry.cards)} · warnings ${formatInteger(entry.warnings)}`)
    lines.push(`    分类 ${formatClassification(entry.classification)}`)
    if (entry.error !== null) {
      const errorCode = entry.error.code === '' ? 'task-failed' : entry.error.code
      const message = entry.error.message.replace(/\s+/gu, ' ').trim()
      const suffix = entry.error.messageTruncated ? '…' : ''
      lines.push(`    错误 [${errorCode}]${message === '' ? '' : ` ${message}${suffix}`}`)
    }
    if (entry.truncated) lines.push('    标记：日志记录 truncated=true')
  })
  lines.push('')
  lines.push(`按章聚合（${formatInteger(report.groups.length)} 组，重复重跑 ${formatInteger(report.summary.groups.rerun)} 组）`)
  if (report.groups.length === 0) {
    lines.push('  无')
  }
  for (const group of report.groups) {
    const book = group.book === '' ? '?' : group.book
    const code = group.code === '' ? '?' : group.code
    const tokens = group.usageLogs === 0 ? '-' : formatInteger(group.totalTokens)
    const duration = group.durationEntries === 0 ? '-' : formatDuration(group.totalDurationMs)
    lines.push(`  ${book} / ${code} · ${formatInteger(group.attempts)} 次${group.rerun ? ' · 重跑' : ''}`
      + ` · ${formatCountsInline(group.states)} · tokens ${tokens}`
      + ` · 累计 ${duration} · 跨 ${formatDuration(group.spanMs)}`)
  }
  const reruns = report.groups.filter(group => group.rerun)
  if (reruns.length > 0) {
    const names = reruns.map(group => {
      const book = group.book === '' ? '?' : group.book
      const code = group.code === '' ? '?' : group.code
      return `${book} / ${code}（${formatInteger(group.attempts)} 次）`
    })
    lines.push(`  重复重跑：${names.join('、')}`)
  }
  const summary = report.summary
  lines.push('')
  lines.push('汇总')
  lines.push(`  状态：${formatCountsInline(summary.states)}`)
  lines.push(`  错误码：${formatCountsInline(summary.errorCodes)}`)
  lines.push(`  分类：${formatCountsInline(summary.classifications)}`)
  lines.push(`  复验：复现 ${formatInteger(summary.recheck.reproduced)}`
    + ` · 不一致 ${formatInteger(summary.recheck.contradicted)}`
    + ` · 未核对 ${formatInteger(summary.recheck.unchecked)}`)
  lines.push(`  用量：合计 ${formatInteger(summary.usage.total)}`
    + `（输入 ${formatInteger(summary.usage.input)} · 输出 ${formatInteger(summary.usage.output)}`
    + ` · cacheRead ${formatInteger(summary.usage.cacheRead)}；`
    + `${formatInteger(summary.usage.logs)} 条有 usage，${formatInteger(summary.usage.missing)} 条缺）`)
  lines.push(`  耗时：累计 ${formatDuration(summary.duration.totalMs)}（${formatInteger(summary.duration.entries)} 条有起止时间）`)
  lines.push(`  字数：prompt ${formatRange(summary.chars.prompt)} · output ${formatRange(summary.chars.output)}`)
  lines.push(`  写回：成功任务 ${formatInteger(summary.writeback.doneRuns)} 次`
    + ` · 有写回 ${formatInteger(summary.writeback.runsWithWrites)} 次`
    + ` · 写回 ${formatInteger(summary.writeback.blocksWritten)} 块（日志只记块数）`
    + ` · 解析卡片 ${formatInteger(summary.writeback.parsedCards)} 张`
    + ` · accepted ${formatInteger(summary.writeback.accepted)}`)
  lines.push(`  warnings：${formatInteger(summary.warnings.total)} 条`)
  lines.push(`  文件：解析 ${formatInteger(report.files.parsed)} 个，跳过 ${formatInteger(report.files.skipped)} 个`)
  renderFeedback(lines, report)
  return `${lines.join('\n')}\n`
}

/**
 * Render the stable JSON report.
 * @param {object} report - `analyze` output.
 * @returns {string} the JSON plus a trailing newline.
 */
export function renderJson(report) {
  return `${JSON.stringify(report, null, 2)}\n`
}

/* --------------------------------------------------------------------- cli -- */

/**
 * Run the CLI against an injectable pair of writers (tests use this instead of
 * spawning a child process).
 * @param {string[]} argv - arguments after the script name.
 * @param {{ out?: (chunk: string) => void, err?: (chunk: string) => void }} [io] - writers.
 * @returns {Promise<number>} the exit code.
 */
export async function runCli(argv, io) {
  const out = io !== null && io !== undefined && typeof io.out === 'function'
    ? io.out
    : chunk => { process.stdout.write(chunk) }
  const err = io !== null && io !== undefined && typeof io.err === 'function'
    ? io.err
    : chunk => { process.stderr.write(chunk) }
  const parsed = parseArgs(argv, process.env)
  if (parsed.help) {
    out(USAGE)
    return 0
  }
  if (parsed.error !== null) {
    err(`note-tuner: ${parsed.error}\n\n${USAGE}`)
    return 2
  }
  try {
    const report = await analyze(parsed.options)
    out(parsed.options.json ? renderJson(report) : renderHuman(report))
    return 0
  } catch (error) {
    err(`note-tuner: 分析失败：${messageOf(error)}\n`)
    return 1
  }
}

/**
 * Whether this module is the entry point (not imported by a test).
 * @param {string} entryPath - `process.argv[1]`.
 * @returns {boolean} true when direct.
 */
function isDirectRun(entryPath) {
  try {
    const modulePath = fileURLToPath(import.meta.url)
    const normalize = value => (process.platform === 'win32' ? value.toLowerCase() : value)
    return normalize(resolve(entryPath)) === normalize(modulePath)
  } catch {
    return false
  }
}

const entryPath = process.argv[1]
if (typeof entryPath === 'string' && entryPath !== '' && isDirectRun(entryPath)) {
  runCli(process.argv.slice(2))
    .then(code => {
      process.exitCode = code
    })
    .catch(error => {
      process.stderr.write(`note-tuner: ${messageOf(error)}\n`)
      process.exitCode = 1
    })
}
