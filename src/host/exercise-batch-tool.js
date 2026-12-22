/**
 * `pdfdesk_exercise_batch`: the AI-callable bridge for the reader's existing
 * 「生成解答」 chain.
 *
 * The workbench already knows how to solve one exercise group: the Host opens a
 * fresh chapter branch, the model answers the selected addresses with a
 * `pdfdesk-solutions` fence and the whole group's `pdfdesk-exercise-meta` fence,
 * and the canonical chapter index receives both. This tool exposes that same
 * path to an AI conversation so a whole homework list can be handled group by
 * group. It adds no second answer store, no browser automation, and no HTML
 * flow: `plan` resolves what is prepared, `run` creates one fresh exercise
 * session per group and verifies the canonical write, and `check` reads the
 * canonical index back without calling a model.
 *
 * Safety boundaries:
 *   - only the active library (and never a caller-supplied filesystem path);
 *   - `plan`/`check`/`run` never create a prefix or OCR; `prepare` can start the
 *     existing OCR/new-prefix flow only after the user confirms the whole plan;
 *   - existing answers/metadata are skipped and never overwritten;
 *   - every run group is its own fresh session and is serialized per chapter
 *     for the shared-prefix manifest and the canonical index write;
 *   - the sessions this tool creates are excluded from the tool itself (both
 *     by the per-Agent grant and by a scoped deny) so a solver cannot start a
 *     nested batch.
 *
 * @module dsh-pdf-workbench/exercise-batch-tool
 */
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { resolveChapter } from './artifacts.js'
import { boundarySeq, ensureBaseSession, ensureBranchSession, exerciseAddressIndex, SCAN_OCR_TEXT_LIMIT, turnEndKind, turnEndMessage } from './base-session.js'
import { scanOcrText } from './chapter-ocr-text.js'
import { chapterExercisePaths } from './chapter-exercise-service.js'
import { chapterTextPath, prepareChapterText, readChapterText, textQualityOf } from './chapter-text.js'
import { beginPrefixBuild, chapterSessionsStale, endPrefixBuild, isPrefixBuilding, readChapterSessions } from './chapter-sessions.js'
import { mergeCanonicalAnswerState } from './exercise-answer-merge.js'
import { normalizeCatalogItem } from './exercise-catalog.js'
import { parseSolutionsAnswer } from './exercise-page.js'
import { buildChapterQuizIndex, chapterQuizHash, preservePreviousExerciseAnswers, readChapterQuiz, writeChapterQuiz } from './exercise-quiz.js'
import { loadCatalog } from './index-source.js'
import { readNotePreviewSource } from './note-task.js'
import { isNoteAddress } from './note-cards.js'
import { loadOcr, loadOcrDurable, missingOcrPages, OCR_CNY_PER_PAGE, OCR_MAX_PAGES, OCR_MAX_WHOLE_PAGES, ocrAllowFor, ocrPaths, readOcrAllow, verifiedOcrAnchor } from './ocr.js'
import { ocrQualityFlagsReview, ocrQualityUsable } from './ocr-quality.js'
import { chapterPdfPath } from './pdf-source.js'

/** The registered model-facing tool name. */
export const EXERCISE_BATCH_TOOL_NAME = 'pdfdesk_exercise_batch'

/** The visible first-line opener, mirroring the browser's exercise solve. */
const EXERCISE_SOLVE_ASK = '帮我解答一下'

/** The fallback group name, mirroring the browser's exercise solve. */
const EXERCISE_SOLVE_GROUP = '本章习题'

/** The invisible marker the browser's injected requests carry. */
const HTML_ACT_MARK = '\u2063'

/**
 * The solve-routing paragraph of the client's `exerciseContract`. The Host
 * cannot import the browser locale module (it imports React), so this is the
 * one prompt paragraph the Host needs, kept byte-for-byte with the zh table;
 * `test/exercise-batch.test.mjs` fails when the two drift apart.
 */
export const EXERCISE_SOLVE_CONTRACT = '解题分流（优先）：当用户要求解答/完成书里已有的习题（包括选题面板的“帮我解答一下…”，以及聊天里按节号/题号点名，如“完成5.1节：1,2”）时，不要调用 article_pdf，不要写独立 HTML/文件；把完整解答只放进一个 ```pdfdesk-solutions 围栏，每题前写 <!-- 地址：thm-exr-… -->，围栏内只写该题解答的 Markdown 本体（不要 ## 标题、不要 ::: prf、不要题面）。地址按系统段「习题地址索引」的题号对应逐字复制，找不到地址就不要猜、不要编，说明缺少习题地址索引；不走 HTML 流程时，解答围栏之后再放一个独立的 ```pdfdesk-exercise-meta 围栏（不会显示在对话里）：只写一行 JSON 数组，每个本次实际解答的地址一项 {"address":"thm-exr-…","shortTitle":"短标题","stars":3,"tags":["题型","方法"]}；shortTitle 不超过 20 个汉字，stars 是 1–5 的整数（1 易、5 难），tags 是 1–3 个题型标签（每个不超过 12 字），不要写摘要字段（页面脚本生成），不要漏题或编造列表外的地址。必须覆盖本次实际解答的地址，不要覆盖没解的题，也不要为元数据多解别的题；如果本条消息里另有「这次元数据要覆盖整组的全部地址：…」清单，那份清单优先。对话里只写“第…题已做完：”和每题一句在问什么，不写结论和完整解答。这一分流优先于“默认输出（读者设置）”里的 HTML 交付要求。只有用户明确要求生成 HTML 习题页/讲义，或本消息以「【来自笔记 · 习题】」开头时，才走下面的 article_pdf/HTML 流程。'

const MAX_TARGETS = 50
const MAX_QUESTIONS = 200
const DEFAULT_CONCURRENCY = 2
const MAX_CONCURRENCY = 4
const DEFAULT_TARGET_TIMEOUT_MS = 30 * 60 * 1000
const DEFAULT_POLL_MS = 250

const FENCE_OPEN = /^\s{0,3}(\x60{3,}|~{3,})\s*([A-Za-z][A-Za-z0-9-]*)\s*$/iu

/** A plain object record, never null and never an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string (or a finite number rendered as text), or ''. */
function textOf(value) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/** One readable line for an exception. */
function messageOf(error) {
  if (error === null || error === undefined) return 'unknown error'
  if (isRecord(error) && typeof error.message === 'string') return error.message
  return String(error)
}

/** A positive finite number, or the fallback. */
function positiveNumber(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

/** A finite integer clamped to a range. */
function boundedInteger(value, fallback, min, max) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

/** Whether one canonical answer row holds a body. */
function hasAnswer(entry) {
  return isRecord(entry) && typeof entry.body === 'string' && entry.body.trim() !== ''
}

/** Whether one canonical metadata row exists. */
function hasMeta(entry) {
  return isRecord(entry)
}

/** Lowercase, collapse whitespace. */
function normalizeText(value) {
  return textOf(value).toLowerCase().replace(/\s+/gu, ' ')
}

/** Lowercase and remove all whitespace. */
function compactText(value) {
  return normalizeText(value).replace(/\s+/gu, '')
}

/** Remove a leading 第 and trailing 节/章 punctuation from a section label. */
function sectionInputOf(value) {
  return compactText(value)
    .replace(/^§/u, '')
    .replace(/^第/u, '')
    .replace(/节$/u, '')
}

/** Strip a leading `c` from a chapter code and compare numerically when possible. */
function chapterNumberOfCode(chapter) {
  const match = /^c(\d{1,3})$/iu.exec(textOf(chapter.id ?? chapter.code))
  return match === null ? NaN : Number(match[1])
}

/** Parse an Arabic or simple Chinese numeral (0–999), or NaN. */
export function parseChapterNumber(value) {
  const text = textOf(value)
  if (text === '') return NaN
  if (/^\d{1,4}$/u.test(text)) return Number(text)
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const under100 = part => {
    if (part === '') return 0
    if (part.includes('十')) {
      const [left, right] = part.split('十')
      const tens = left === '' ? 1 : digits[left]
      const ones = right === '' ? 0 : digits[right]
      if (tens === undefined || ones === undefined) return NaN
      return tens * 10 + ones
    }
    return part.length === 1 && digits[part] !== undefined ? digits[part] : NaN
  }
  if (text.includes('百')) {
    const [left, ...rest] = text.split('百')
    const hundreds = left === '' ? 1 : digits[left]
    const tail = rest.join('百').replace(/^零/u, '')
    const value = under100(tail)
    return hundreds === undefined || !Number.isFinite(value) ? NaN : hundreds * 100 + value
  }
  return under100(text)
}

/** The chapter ordinal printed at the start of a title, or NaN. */
function chapterNumberFromTitle(title) {
  const text = textOf(title)
  const match = /^第\s*([0-9零〇一二两三四五六七八九十百]+)\s*章/u.exec(text)
  if (match !== null) return parseChapterNumber(match[1])
  const english = /^chapter\s+(\d{1,3})\b/iu.exec(text)
  return english === null ? NaN : Number(english[1])
}

/** The chapter title without its leading 第N章 marker. */
function chapterTitleWithoutOrdinal(title) {
  return textOf(title).replace(/^第\s*[0-9零〇一二两三四五六七八九十百]+\s*章\s*/u, '').trim()
}

/**
 * Resolve one book by id or exact title inside the active library's catalog.
 * @param {object} catalog - the loaded catalog.
 * @param {unknown} input - the book id or title.
 * @returns {{ ok: true, book: object } | { ok: false, code: string, message: string }} the match or refusal.
 */
export function resolveBookInCatalog(catalog, input) {
  const wanted = textOf(input)
  const books = Array.isArray(catalog?.books) ? catalog.books : []
  if (wanted === '') return { ok: false, code: 'bad-book', message: '缺少 book（书名或 id）' }
  const lower = wanted.toLowerCase()
  const matches = books.filter(book => book.id === wanted || book.title === wanted
    || textOf(book.id).toLowerCase() === lower || textOf(book.title).toLowerCase() === lower)
  if (matches.length === 1) return { ok: true, book: matches[0] }
  if (matches.length > 1) {
    return { ok: false, code: 'ambiguous-book', message: `书库里有 ${matches.length} 本书匹配「${wanted}」，请用 book id` }
  }
  return { ok: false, code: 'unknown-book', message: `当前书库里没有「${wanted}」这本书` }
}

/**
 * Resolve one chapter inside a book by code, ordinal or title.
 * @param {object} book - catalog book row.
 * @param {unknown} input - `c03`, `3`, `第三章` or the chapter title.
 * @returns {{ ok: true, chapter: object } | { ok: false, code: string, message: string }} the match or refusal.
 */
export function resolveChapterInBook(book, input) {
  const wanted = textOf(input)
  const chapters = Array.isArray(book?.chapters) ? book.chapters : []
  if (wanted === '') return { ok: false, code: 'bad-chapter', message: 'target 缺少 chapter' }
  const lower = wanted.toLowerCase()
  const compact = compactText(wanted)
  const ordinal = /^c?\d{1,3}$/u.test(lower) ? parseChapterNumber(lower.replace(/^c/u, '')) : NaN
  const chineseOrdinal = /^第?.+章?$/u.test(wanted) ? parseChapterNumber(wanted.replace(/^第/u, '').replace(/章$/u, '')) : NaN
  const strong = chapters.filter(chapter => {
    if (textOf(chapter.code).toLowerCase() === lower) return true
    if (Number.isFinite(ordinal) && chapterNumberOfCode(chapter) === ordinal) return true
    if (Number.isFinite(chineseOrdinal) && chapterNumberOfCode(chapter) === chineseOrdinal) return true
    const title = compactText(chapter.title)
    const stripped = compactText(chapterTitleWithoutOrdinal(chapter.title))
    return title === compact || stripped === compact
  })
  if (strong.length === 1) return { ok: true, chapter: strong[0] }
  if (strong.length > 1) {
    return { ok: false, code: 'ambiguous-chapter', message: `这一章有多个匹配：${strong.map(chapter => chapter.code).join('、')}` }
  }
  const weak = compact.length >= 2
    ? chapters.filter(chapter => {
      const title = compactText(chapter.title)
      const stripped = compactText(chapterTitleWithoutOrdinal(chapter.title))
      return title.includes(compact) || stripped.includes(compact)
    })
    : []
  if (weak.length === 1) return { ok: true, chapter: weak[0] }
  if (weak.length > 1) {
    return { ok: false, code: 'ambiguous-chapter', message: `章名「${wanted}」匹配多章：${weak.map(chapter => chapter.code).join('、')}` }
  }
  return { ok: false, code: 'unknown-chapter', message: `这一章不在《${book.title}》里：${wanted}` }
}

/** Normalize a printed exercise number for matching. */
export function normalizeQuestionNumber(value) {
  let text = textOf(value)
  if (text === '') return ''
  text = text.replace(/[０-９]/gu, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
  text = text.replace(/^第/u, '').replace(/题$/u, '').replace(/[.．、]$/u, '')
  if (/^\d+$/u.test(text)) text = String(Number(text))
  return text.replace(/\s+/gu, '')
}

/**
 * The printed numbers one target asks for.
 * @param {unknown} value - an array (strings/numbers) or a comma-separated string.
 * @returns {{ ok: true, list: string[] } | { ok: false, message: string }} the normalized keys.
 */
export function normalizeQuestionList(value) {
  if (value === undefined || value === null || value === '') return { ok: true, list: [] }
  const items = Array.isArray(value) ? value : [value]
  const list = []
  for (const item of items) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      const key = normalizeQuestionNumber(item)
      if (key !== '' && !list.includes(key)) list.push(key)
      continue
    }
    if (typeof item !== 'string') return { ok: false, message: 'questions 只能是题号数组或逗号分隔的字符串' }
    for (const part of item.split(/[,，、;；\s]+/u)) {
      const key = normalizeQuestionNumber(part)
      if (key !== '' && !list.includes(key)) list.push(key)
      if (list.length > MAX_QUESTIONS) return { ok: false, message: `一次最多 ${MAX_QUESTIONS} 个题号` }
    }
  }
  return { ok: true, list }
}

/**
 * Resolve one section/题组 inside a chapter index by sectionId, printed number,
 * label or title. Exact matches win; a unique substring is the last resort.
 * @param {object[]} groups - canonical exercise groups.
 * @param {unknown} input - the requested section.
 * @returns {{ ok: true, group: object } | { ok: false, code: string, message: string }} the match or refusal.
 */
export function resolveSectionGroup(groups, input) {
  const list = Array.isArray(groups) ? groups : []
  const wanted = textOf(input)
  if (wanted === '') return { ok: false, code: 'missing-section', message: '缺少 section' }
  const compact = sectionInputOf(wanted)
  const strong = list.filter(group => {
    const sectionId = compactText(group.sectionId)
    const number = compactText(group.number)
    const label = compactText(group.label)
    const title = compactText(group.title)
    return sectionId === compact
      || sectionId.replace(/^s-/u, '') === compact
      || (number !== '' && number === compact)
      || label === compact
      || title === compact
      || `${number}${title}` === compact
  })
  if (strong.length === 1) return { ok: true, group: strong[0] }
  if (strong.length > 1) {
    return { ok: false, code: 'ambiguous-section', message: `节「${wanted}」匹配多个题组：${strong.map(group => group.label).join('、')}` }
  }
  const weak = compact.length >= 2
    ? list.filter(group => {
      const label = compactText(group.label)
      const title = compactText(group.title)
      const number = compactText(group.number)
      return title.includes(compact) || label.includes(compact) || `${number}${title}`.includes(compact)
    })
    : []
  if (weak.length === 1) return { ok: true, group: weak[0] }
  if (weak.length > 1) {
    return { ok: false, code: 'ambiguous-section', message: `节「${wanted}」匹配多个题组：${weak.map(group => group.label).join('、')}` }
  }
  return { ok: false, code: 'unknown-section', message: `这一章没有节/题组「${wanted}」` }
}

/** Whether one line closes a fence opened with `marker` (the client's rule). */
function isClosingFence(line, marker) {
  const text = String(line ?? '').trim()
  if (text === '') return false
  const char = marker[0]
  let run = 0
  while (run < text.length && text[run] === char) run += 1
  return run >= marker.length && text.slice(run).trim() === ''
}

/** The first closing fence of one tag, matching the client's fence scanner. */
function fenceBlockOf(source, tag) {
  const text = String(source === null || source === undefined ? '' : source).replace(/\r\n?/gu, '\n')
  const lines = text.split('\n')
  const wanted = String(tag).toLowerCase()
  for (let index = 0; index < lines.length; index += 1) {
    const open = FENCE_OPEN.exec(lines[index])
    if (open === null || String(open[2]).toLowerCase() !== wanted) continue
    const body = []
    let closed = false
    let cursor = index + 1
    while (cursor < lines.length) {
      if (isClosingFence(lines[cursor], open[1])) {
        closed = true
        break
      }
      body.push(lines[cursor])
      cursor += 1
    }
    return {
      found: true,
      closed,
      body: body.join('\n').trim(),
      raw: lines.slice(index, closed ? cursor + 1 : lines.length).join('\n'),
    }
  }
  return { found: false, closed: false, body: '', raw: '' }
}

/**
 * The first closed `pdfdesk-solutions` fence (raw, fence lines included), or
 * null. Mirrors the browser's `extractSolutionsFence`.
 * @param {unknown} text - one assistant answer.
 * @returns {string | null} the raw fence, or null.
 */
export function extractSolutionsFence(text) {
  const block = fenceBlockOf(text, 'pdfdesk-solutions')
  return block.found && block.closed && block.body !== '' ? block.raw : null
}

/**
 * The structured items of the first closed `pdfdesk-exercise-meta` fence, or
 * null. Mirrors the browser's `extractExerciseMetaFence`.
 * @param {unknown} text - one assistant answer.
 * @returns {object[] | null} the parsed object items, or null.
 */
export function extractExerciseMetaFence(text) {
  const block = fenceBlockOf(text, 'pdfdesk-exercise-meta')
  if (!block.found || !block.closed || block.body === '') return null
  let parsed
  try {
    parsed = JSON.parse(block.body)
  } catch {
    return null
  }
  const items = Array.isArray(parsed)
    ? parsed
    : (isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : null)
  if (items === null) return null
  return items.filter(item => isRecord(item))
}

/** The printed number the browser reads out of one address (`thm-exr-3` → 3). */
function exerciseNumberOf(address) {
  const match = /^thm-exr-(\d+)/u.exec(typeof address === 'string' ? address : '')
  return match === null ? '' : match[1]
}

/**
 * The first line of one exercise solve request, mirroring the browser.
 * @param {unknown} label - the group's printed label.
 * @param {readonly string[]} scope - the picked addresses.
 * @returns {string} the visible first line.
 */
export function exerciseSolveAskLine(label, scope) {
  const name = typeof label === 'string' && label !== '' ? label : EXERCISE_SOLVE_GROUP
  const list = Array.isArray(scope) ? scope : []
  if (list.length === 0) return `${EXERCISE_SOLVE_ASK}${name}`
  const numbers = list.map((address, index) => {
    const number = exerciseNumberOf(address)
    return number === '' ? String(index + 1) : number
  })
  return `${EXERCISE_SOLVE_ASK}${name}的第 ${numbers.join('、')} 题`
}

/**
 * The requirement paragraph every exercise solve request carries, mirroring
 * the browser's `exerciseSolveRequirement` exactly.
 * @param {string} done - the declared first line.
 * @param {readonly string[]} [addresses] - the whole group's addresses.
 * @returns {string} the requirement.
 */
export function exerciseSolveRequirement(done, addresses) {
  const metaAddresses = Array.isArray(addresses)
    ? addresses.filter(address => typeof address === 'string' && isNoteAddress(address))
    : []
  const metaLine = metaAddresses.length === 0
    ? ''
    : '解答围栏之后再放一个独立的 ```pdfdesk-exercise-meta 围栏（也不会显示在对话里）：里面只写一行 JSON 数组，'
      + '为下面这组每一道题生成习题题库星图要用的固定信息——不管这一题这次做没做。'
      + '数组项只能是 {"address":"thm-exr-…","shortTitle":"短标题","stars":3,"tags":["题型","方法"]}；'
      + 'shortTitle 用不超过 20 个汉字、stars 是 1–5 的整数（1 易、5 难）、tags 是 1–3 个题型标签（每个不超过 12 字）。'
      + '不要写摘要字段，摘要由页面脚本生成；不要漏题或编造列表外的地址。'
      + `这次元数据要覆盖整组的全部地址：${metaAddresses.join('、')}。`
      + '这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。\n'
  return '要求：只解上面这些题，其它题不要动。对话里只写短答：'
    + `第一行先写「${done}」；下面每题单独一段、只写一句话，只概括这一题在问什么（不写结论，不写答案要点）；不要写 ## 标题、推导或完整解答。`
    + '完整解答只放在最后一段 ```pdfdesk-solutions 围栏里（围栏不会显示在对话里）：'
    + '围栏里每题只放该题解答的 Markdown 本体，不要 ## 标题、不要 ::: prf、不要题面；每题前只写 <!-- 地址：<地址> --> 一行。'
    + metaLine
}

/**
 * The full UserMessage text the batch tool sends to one fresh exercise
 * session. It is the browser's exercise-solve request without the optional
 * legacy-product line (this Host flow writes the canonical index only).
 * @param {{ label?: unknown, scope?: unknown, groupAddresses?: unknown }} input - the target group.
 * @returns {string} the request, or '' when the scope has no usable address.
 */
export function buildExerciseSolvePrompt(input) {
  const value = isRecord(input) ? input : {}
  const scope = Array.isArray(value.scope) ? value.scope.filter(address => isNoteAddress(address)) : []
  if (scope.length === 0) return ''
  const label = typeof value.label === 'string' ? value.label : ''
  const group = Array.isArray(value.groupAddresses) ? value.groupAddresses : []
  const listed = scope.join(', ')
  const askLine = exerciseSolveAskLine(label, scope)
  const done = `${askLine.replace(/^帮我解答一下/u, '')}已做完：`
  return `${HTML_ACT_MARK}${askLine}\n地址：${listed}\n${exerciseSolveRequirement(done, group)}`
}

/**
 * The hidden chapter brief one fresh exercise branch receives. It mirrors the
 * solve-routing part of the browser seed; the chapter text / map and the
 * exercise address index are appended by `ensureBranchSession`.
 * @param {{ bookTitle?: unknown, chapter?: object }} input - chapter identity.
 * @returns {string} the brief.
 */
export function buildChapterBrief(input) {
  const value = isRecord(input) ? input : {}
  const chapter = isRecord(value.chapter) ? value.chapter : {}
  const title = textOf(value.bookTitle)
  const code = textOf(chapter.code)
  const chapterTitle = textOf(chapter.title)
  const head = [`〔PDF阅读〕本章：${title}`, `${code} ${chapterTitle}`.trim()].join(' · ')
  const parts = [head]
  if (typeof chapter.file === 'string' && chapter.file !== '') parts.push(`PDF：${chapter.file}.pdf`)
  parts.push(EXERCISE_SOLVE_CONTRACT)
  parts.push('本次是阅读器后台批量解题：只按用户消息「地址：」行列出的题作答；不要启动新的批量解答任务，不要写独立 HTML/文件。')
  return parts.join('\n')
}

/** The pending title one batch-created branch gets at its first turn. */
function pendingTitleOf(bookId, code, label) {
  const title = `[${bookId} ${code}] ${label}`.trim()
  return Array.from(title).slice(0, 200).join('')
}

/** The current PDF identity, or null. */
async function pdfIdentityOf(path) {
  if (typeof path !== 'string' || path === '') return null
  const info = await stat(path).catch(() => null)
  return info !== null && info.isFile() ? { size: info.size, mtimeMs: Math.round(info.mtimeMs) } : null
}

/**
 * The chapter's page count from the catalog's range. The splitter writes
 * `from`/`to` for some books and a `pages` string ("5-10") for others; both are
 * read-only, so plan can quote OCR pages/cost without spawning PyMuPDF.
 * @param {object} chapter - the catalog chapter row.
 * @returns {number} the page count, or 0 when the catalog does not say.
 */
function chapterPageCountOf(chapter) {
  if (!isRecord(chapter)) return 0
  const from = Number(chapter.from)
  const to = Number(chapter.to)
  if (Number.isFinite(from) && Number.isFinite(to) && from > 0 && to >= from) return to - from + 1
  const pages = typeof chapter.pages === 'string' ? chapter.pages.trim() : ''
  const range = /^(\d+)\s*[-–—]\s*(\d+)$/u.exec(pages)
  if (range !== null) {
    const first = Number(range[1])
    const last = Number(range[2])
    if (first > 0 && last >= first) return last - first + 1
  }
  const single = /^(\d+)$/u.exec(pages)
  if (single !== null && Number(single[1]) > 0) return 1
  return 0
}

/**
 * The cached native text state for one chapter, read-only. A `text.md` whose
 * meta does not match the current PDF is stale and does not count as usable.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number } | null} pdf - current PDF identity.
 * @returns {Promise<{ state: 'missing' | 'stale' | 'usable' | 'scan', quality: string | null, pageCount: number, chars: number }>} the state.
 */
async function cachedTextState(libraryDir, book, code, pdf) {
  const path = chapterTextPath(libraryDir, book, code)
  const metaRaw = await readFile(`${path}.meta.json`, 'utf8').catch(() => null)
  const text = await readChapterText(libraryDir, book, code)
  let meta = null
  if (metaRaw !== null) {
    try {
      meta = JSON.parse(metaRaw)
    } catch {
      meta = null
    }
  }
  const metaPageCount = meta !== null && Number.isFinite(Number(meta.pageCount)) ? Number(meta.pageCount) : 0
  if (text === null) return { state: 'missing', quality: null, pageCount: metaPageCount, chars: 0 }
  const pageCount = metaPageCount > 0 ? metaPageCount : (text.match(/^## 第 /gm) ?? []).length
  if (pdf === null || meta === null || Number(meta.size) !== pdf.size || Number(meta.mtimeMs) !== pdf.mtimeMs) {
    return { state: 'stale', quality: null, pageCount, chars: text.length }
  }
  const quality = meta.quality === 'ok' || meta.quality === 'low' ? meta.quality : textQualityOf(text, pageCount)
  return { state: quality === 'ok' ? 'usable' : 'scan', quality, pageCount, chars: text.length }
}

/**
 * Build the batch tool.
 * @param {{
 *   libraries: { active: () => Promise<object | null> },
 *   sessionServices: () => object | null,
 *   exerciseQuiz: { ensure: Function },
 *   chapterExerciseService: { ensure: Function },
 *   isGeneralSession?: (sessionId: string) => boolean | Promise<boolean>,
 *   pending?: object,
 *   ocrVault?: object | null,
 *   config?: { toolsDir?: string, dataDir?: string },
 *   toolOutput?: (script: string, args: string[]) => Promise<string>,
 *   ocr?: { start: Function, status: Function, cancel?: Function } | null,
 *   ocrConfigured?: () => Promise<string | null>,
 *   targetTimeoutMs?: number,
 *   pollMs?: number,
 * }} deps - Host services and test seams.
 * @returns {object} the DSH tool definition.
 */
export function createExerciseBatchTool(deps) {
  const options = isRecord(deps) ? deps : {}
  const libraries = options.libraries
  const reservedSessions = new Set()
  const activeGroups = new Set()
  const chapterLocks = new Map()
  const targetTimeoutMs = positiveNumber(options.targetTimeoutMs, DEFAULT_TARGET_TIMEOUT_MS)
  const pollMs = positiveNumber(options.pollMs, DEFAULT_POLL_MS)
  const ocrService = isRecord(options.ocr) ? options.ocr : null

  /** Whether the injected OCR service can start and report a job. */
  function hasOcrService() {
    return ocrService !== null && typeof ocrService.start === 'function' && typeof ocrService.status === 'function'
  }

  /** Whether a DeepSeek OCR credential is configured, without reading it. */
  async function ocrCredentialState() {
    if (typeof options.ocrConfigured !== 'function') return 'unknown'
    try {
      const kind = await options.ocrConfigured()
      return kind === undefined || kind === null || kind === '' ? 'missing' : 'available'
    } catch {
      return 'unknown'
    }
  }

  /** Whether one session must not see/use this tool. */
  async function excluded(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return true
    if (reservedSessions.has(sessionId)) return true
    if (typeof options.isGeneralSession === 'function') {
      try {
        return (await options.isGeneralSession(sessionId)) === true
      } catch {
        // A missing general registry must not hide the tool from normal chats;
        // the chat preset's own allow-list is the second fence.
        return false
      }
    }
    return false
  }

  async function applies(sessionId) {
    return !(await excluded(sessionId))
  }

  /** One per-chapter queue for manifest and canonical-index read-modify-write. */
  async function withChapterLock(key, task) {
    const prior = chapterLocks.get(key) ?? Promise.resolve()
    let release = () => {}
    const gate = new Promise(resolve => { release = resolve })
    const chain = prior.then(() => gate)
    chapterLocks.set(key, chain)
    await prior.catch(() => {})
    try {
      return await task()
    } finally {
      release()
      if (chapterLocks.get(key) === chain) chapterLocks.delete(key)
    }
  }

  function chapterLockKey(library, book, code) {
    return `${library.libraryDir}\u0000${book}\u0000${code}`
  }

  /** Abort-aware sleep. */
  function sleep(ms, signal) {
    return new Promise(resolve => {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        resolve()
        return
      }
      const timer = setTimeout(done, Math.max(1, ms))
      let cleanup = null
      function done() {
        if (cleanup !== null) {
          try { cleanup() } catch { /* already gone */ }
        }
        resolve()
      }
      if (signal !== undefined && signal !== null && typeof signal.addEventListener === 'function') {
        const onAbort = () => {
          clearTimeout(timer)
          done()
        }
        signal.addEventListener('abort', onAbort, { once: true })
        cleanup = () => signal.removeEventListener('abort', onAbort)
      }
    })
  }

  /** A user message in the shape the Agent loop expects. */
  function userMessage(text) {
    return {
      role: 'user',
      id: `pdfdesk-batch-${randomUUID()}`,
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    }
  }

  /** The live agent services for one run, or a refusal. */
  function sessionServices() {
    let services = null
    try {
      services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
    } catch {
      services = null
    }
    if (!isRecord(services)) return { ok: false, code: 'session-unavailable', message: '会话服务尚未就绪' }
    if (!isRecord(services.agents) || typeof services.agents.create !== 'function') {
      return { ok: false, code: 'session-unavailable', message: '宿主没有会话创建服务' }
    }
    if (!isRecord(services.query) || typeof services.query.readSession !== 'function') {
      return { ok: false, code: 'session-unavailable', message: '宿主没有会话日志服务' }
    }
    return { ok: true, services }
  }

  function modelOf(services) {
    try {
      const model = typeof services.agentOptions === 'function' ? services.agentOptions(null) : null
      if (isRecord(model) && typeof model.provider === 'string' && model.provider !== ''
        && typeof model.model === 'string' && model.model !== '') return model
    } catch {
      // fall through
    }
    return null
  }

  /**
   * Load the active library and catalog.
   * @returns {Promise<{ ok: true, library: object, catalog: object } | { ok: false, code: string, message: string }>} the context.
   */
  async function libraryContext() {
    if (!isRecord(libraries) || typeof libraries.active !== 'function') {
      return { ok: false, code: 'no-library-service', message: '宿主没有书库服务' }
    }
    const library = await libraries.active()
    if (!isRecord(library) || typeof library.libraryDir !== 'string' || library.libraryDir === '') {
      return { ok: false, code: 'no-library', message: '还没有选中的书库' }
    }
    const catalog = await loadCatalog({
      fragmentDir: library.fragmentDir,
      indexPath: library.indexPath,
      libraryDir: library.libraryDir,
      artifactDir: library.artifactDir,
      coverDir: library.coverDir,
    })
    return { ok: true, library, catalog }
  }

  /**
   * The chapter's prefix state, computed from the stored manifest and current
   * PDF identity, without creating anything.
   */
  async function prefixStateOf(library, book, code, pdf, pdfPath, manifest) {
    if (isPrefixBuilding(book, code)) return { state: 'building', scan: manifest?.scan === true, scanText: typeof manifest?.scanText === 'string' ? manifest.scanText : '' }
    if (manifest === null) return { state: 'missing', scan: false, scanText: '' }
    if (pdf === null) return { state: 'missing', scan: manifest.scan === true, scanText: typeof manifest.scanText === 'string' ? manifest.scanText : '' }
    const storedBase = isRecord(manifest.base)
      && typeof manifest.base.id === 'string' && manifest.base.id !== ''
      && Number(manifest.base.atSeq) >= 1
      ? manifest.base : null
    let appendAnchor = null
    if (chapterSessionsStale(manifest, pdf)) {
      appendAnchor = await verifiedOcrAnchor(options.ocrVault ?? null, pdfPath, pdf).catch(() => null)
    }
    if (chapterSessionsStale(manifest, pdf, appendAnchor)) {
      return { state: 'stale', scan: manifest.scan === true, scanText: typeof manifest.scanText === 'string' ? manifest.scanText : '' }
    }
    if (storedBase === null) return { state: 'missing', scan: manifest.scan === true, scanText: typeof manifest.scanText === 'string' ? manifest.scanText : '' }
    return {
      state: 'ready',
      scan: manifest.scan === true,
      scanText: typeof manifest.scanText === 'string' ? manifest.scanText : '',
    }
  }

  /** One blocker for a chosen-source refusal. */
  function preparedBlocker(prepared) {
    const code = prepared?.code === 'no-ocr' ? 'missing-ocr'
      : prepared?.code === 'no-source' || prepared?.code === 'no-text' ? 'missing-source'
        : 'prepared-failed'
    return {
      code,
      message: typeof prepared?.message === 'string' && prepared.message !== ''
        ? prepared.message
        : '这一章还没有可用的文本/OCR（未准备）；用户确认整份计划后可用 prepare 准备',
    }
  }

  /** The page list in text form, truncated for error messages. */
  function pageListText(pages) {
    const list = Array.isArray(pages) ? pages : []
    const shown = list.slice(0, 20).join('、')
    return list.length > 20 ? `${shown} 等 ${list.length} 页` : shown
  }

  /** Whether the tool can extract a chapter's native text. */
  function hasTextExtractor() {
    return isRecord(options.config)
      && typeof options.config.toolsDir === 'string'
      && options.config.toolsDir !== ''
      && typeof options.toolOutput === 'function'
  }

  /**
   * Read one chapter's OCR state without writing, hydrating or starting OCR.
   * `loadOcr` is deliberately the non-durable reader; the prepare action may
   * use `loadOcrDurable` later when it is allowed to reuse/extend caches.
   * @param {object} context - the chapter context.
   * @param {number} pageCount - the catalog page count (0 when unknown).
   * @param {{ durable?: boolean }} [readOptions] - `durable` allows the existing
   *   OCR service's free cache/embedded reuse path; plan keeps the raw reader.
   * @returns {Promise<object>} the read-only OCR facts.
   */
  async function readOcrFacts(context, pageCount, readOptions = {}) {
    const { library, book, chapter, pdf } = context
    const paths = ocrPaths(library.libraryDir, book.id, chapter.code)
    let loaded = null
    let readError = null
    if (readOptions.durable === true) {
      try {
        const durable = await loadOcrDurable(
          options.ocrVault ?? null,
          library.libraryDir,
          book.id,
          chapter.code,
          context.pdfPath,
          pdf,
        )
        loaded = durable?.existing ?? null
      } catch (error) {
        readError = messageOf(error)
        loaded = null
      }
    } else {
      loaded = await loadOcr(library.libraryDir, book.id, chapter.code, pdf).catch(() => null)
    }
    const sidecar = loaded?.sidecar ?? null
    const markdown = loaded?.markdown ?? ''
    const sidecarExists = (await stat(paths.json).catch(() => null))?.isFile() === true
    const allow = await readOcrAllow(library.libraryDir, book.id, chapter.code).catch(() => null)
    const allowed = sidecar !== null && allow !== null && ocrAllowFor(allow, sidecar)
    const qualityUsable = sidecar !== null && (ocrQualityUsable(sidecar.quality) || allowed)
    const flagsReview = sidecar !== null && !allowed && ocrQualityFlagsReview(sidecar.quality)
    const missingPages = pageCount > 0
      ? sidecar !== null
        ? missingOcrPages(sidecar, pageCount)
        : Array.from({ length: pageCount }, (_, index) => index + 1)
      : []
    let job = null
    if (hasOcrService()) {
      try {
        job = ocrService.status(book.id, chapter.code)
      } catch {
        job = null
      }
    }
    return {
      job,
      sidecar,
      markdown,
      sidecarExists,
      stale: sidecarExists && sidecar === null,
      allow,
      allowed,
      qualityUsable,
      flagsReview,
      missingPages,
      running: job !== null && job.state === 'running',
      readError,
    }
  }

  /**
   * Plan's read-only preparation assessment. Never starts OCR, creates a base
   * session or writes canonical data; it only reports what prepare would do and
   * what would block it.
   * @param {object} context - the chapter context.
   * @returns {Promise<object>} the public preparation plan.
   */
  async function inspectPreparation(context) {
    const { library, book, chapter, pdf } = context
    const catalogPages = chapterPageCountOf(chapter)
    const textState = await cachedTextState(library.libraryDir, book.id, chapter.code, pdf)
    const pageCount = catalogPages > 0 ? catalogPages : textState.pageCount
    const ocr = await readOcrFacts(context, pageCount)
    const nativeUsable = textState.state === 'usable'
    const nativeScan = textState.state === 'scan'
    const prefixNeeded = context.prefix.state !== 'ready'
    const indexMissing = context.storedIndex === null
    const pageMissing = context.pageExists !== true
    const steps = []
    let ocrNeeded = false
    let ocrState = 'not-needed'
    let quality = ocr.sidecar === null ? (ocr.stale ? 'stale' : 'missing') : 'unknown'
    let missingPages = []
    let estimatedPages = 0
    let assumption = ''

    if (!nativeUsable) {
      if (ocr.sidecar !== null && ocr.qualityUsable) {
        if (ocr.missingPages.length === 0) {
          ocrState = 'ready'
          quality = ocr.allowed ? 'allowed' : 'usable'
        } else {
          ocrNeeded = true
          ocrState = 'partial'
          quality = ocr.allowed ? 'allowed' : 'usable'
          missingPages = [...ocr.missingPages]
          estimatedPages = missingPages.length
        }
      } else if (ocr.sidecar !== null && ocr.flagsReview) {
        ocrNeeded = true
        ocrState = 'blocked'
        quality = 'needs-review'
        missingPages = [...ocr.missingPages]
      } else if (ocr.sidecar !== null && ocr.missingPages.length === 0) {
        ocrNeeded = true
        ocrState = 'blocked'
        quality = 'low-coverage'
      } else if (ocr.sidecar !== null) {
        ocrNeeded = true
        ocrState = 'partial'
        quality = 'incomplete'
        missingPages = [...ocr.missingPages]
        estimatedPages = missingPages.length
      } else {
        ocrNeeded = true
        ocrState = pageCount > 0 ? 'missing' : 'unknown-pages'
        quality = pageCount > 0 ? (ocr.stale ? 'stale' : 'missing') : 'unknown-pages'
        if (pageCount > 0) {
          missingPages = Array.from({ length: pageCount }, (_, index) => index + 1)
          estimatedPages = pageCount
        }
      }
      if (ocr.running) ocrState = 'running'
      if (ocrNeeded && !nativeScan) {
        assumption = '没有已缓存的文本或 OCR；prepare 会先提取原生文本，只有扫描章才需要整章 OCR。'
      }
    }

    if (ocrNeeded) steps.push('ocr')
    if (prefixNeeded) steps.push('prefix')
    if (indexMissing) steps.push('canonical-index')
    if (pageMissing) steps.push('canonical-page')

    const blockers = []
    const addBlocker = (code, message) => {
      if (!blockers.some(item => item.code === code && item.message === message)) blockers.push({ code, message })
    }
    if (pdf === null) addBlocker('missing-pdf', '找不到这一章的 PDF，无法准备共享前缀或 OCR')
    if (context.prefix.state === 'building') addBlocker('prefix-building', '这一章的共享前缀正在建立中，稍后再试')
    if (ocrNeeded && pageCount === 0) addBlocker('unknown-page-count', '目录里没有这一章的页数，无法估算 OCR 页数与费用')
    if (ocrNeeded && !hasOcrService()) addBlocker('ocr-service-unavailable', '宿主没有可用的 OCR 服务，无法准备')
    if (ocrNeeded && pageCount > 0) {
      const cap = chapter.whole === true ? OCR_MAX_WHOLE_PAGES : OCR_MAX_PAGES
      if (pageCount > cap) {
        addBlocker('too-many-pages', `这一章有 ${pageCount} 页，超过单次 OCR 上限 ${cap} 页；请先拆分后再准备`)
      }
    }
    if (ocrNeeded && ocrState === 'blocked') {
      const coverage = Number(ocr.sidecar?.quality?.coverage)
      const detail = ocr.flagsReview
        ? `有页面被标记需复核：${pageListText(ocr.sidecar?.quality?.needsReview)}`
        : `覆盖率 ${Number.isFinite(coverage) ? `${Math.round(coverage * 100)}%` : '未知'} 低于质量门`
      addBlocker('ocr-quality-failed', `现有 OCR 未通过质量门（${detail}）；prepare 不会自动重做或追加付费`)
    }
    if (ocrNeeded && !nativeUsable) {
      const services = sessionServices()
      if (services.ok !== true) addBlocker(services.code, services.message)
      else {
        if (modelOf(services.services) === null) addBlocker('no-model', '没有可用的默认模型，无法新建共享前缀')
        if (!isRecord(services.services.workspace) || typeof services.services.workspace.archiveSession !== 'function') {
          addBlocker('archive-unavailable', '会话归档服务不可用，不能新建隐藏前缀会话')
        }
      }
    } else if (prefixNeeded) {
      const services = sessionServices()
      if (services.ok !== true) addBlocker(services.code, services.message)
      else {
        if (modelOf(services.services) === null) addBlocker('no-model', '没有可用的默认模型，无法新建共享前缀')
        if (!isRecord(services.services.workspace) || typeof services.services.workspace.archiveSession !== 'function') {
          addBlocker('archive-unavailable', '会话归档服务不可用，不能新建隐藏前缀会话')
        }
      }
    }
    if ((ocrNeeded || prefixNeeded) && !hasTextExtractor()) {
      addBlocker('text-extractor-unavailable', '文本提取工具尚未就绪，无法准备这一章')
    }
    if (steps.length > 0
      && (!isRecord(options.exerciseQuiz) || typeof options.exerciseQuiz.ensure !== 'function'
        || !isRecord(options.chapterExerciseService) || typeof options.chapterExerciseService.ensure !== 'function')) {
      addBlocker('exercise-service-unavailable', '章节习题服务尚未就绪')
    }

    let credential = 'unknown'
    if (ocrNeeded && !ocr.running && ocrState !== 'blocked' && hasOcrService()) {
      credential = await ocrCredentialState()
      if (credential === 'missing') {
        addBlocker('ocr-credential-missing', '没有可用的 DeepSeek OCR 凭据；prepare 不会启动 OCR')
      }
    }

    const possible = blockers.length === 0
    const state = !possible
      ? 'blocked'
      : steps.includes('ocr') || steps.includes('prefix')
        ? 'available'
        : steps.length > 0 ? 'canonical-only' : 'noop'
    const estimatedCny = ocrNeeded && estimatedPages > 0
      ? Number((estimatedPages * OCR_CNY_PER_PAGE).toFixed(4))
      : null
    return {
      state,
      possible,
      steps,
      blockers,
      ocr: {
        state: ocrState,
        needed: ocrNeeded,
        pages: pageCount > 0 ? pageCount : null,
        missingPages,
        estimatedPages,
        estimatedCny,
        quality,
        running: ocr.running,
        credential,
        allowed: ocr.allowed,
        sidecar: ocr.sidecarExists ? (ocr.stale ? 'stale' : 'present') : 'missing',
        ...(assumption === '' ? {} : { assumption }),
      },
      prefix: {
        state: context.prefix.state,
        needed: prefixNeeded,
        baseSession: prefixNeeded ? 'needed' : 'reuse',
      },
      canonical: {
        index: indexMissing ? 'missing' : 'present',
        page: pageMissing ? 'missing' : 'present',
        willBuild: possible && (ocrNeeded || prefixNeeded || indexMissing || pageMissing),
      },
    }
  }

  /** Re-stat the chapter PDF after OCR may have embedded its layer. */
  async function refreshPdfIdentity(context) {
    const pdf = await pdfIdentityOf(context.pdfPath)
    context.pdf = pdf
    return pdf
  }

  /** A readable quality-gate failure for one OCR sidecar. */
  function ocrQualityProblem(facts) {
    const coverage = Number(facts.sidecar?.quality?.coverage)
    const detail = facts.flagsReview
      ? `有页面被标记需复核：${pageListText(facts.sidecar?.quality?.needsReview)}`
      : `覆盖率 ${Number.isFinite(coverage) ? `${Math.round(coverage * 100)}%` : '未知'} 低于质量门`
    return `现有 OCR 未通过质量门（${detail}）；prepare 不会自动重做或追加付费`
  }

  /**
   * Decide whether the current OCR facts need a new recognition. `blocked`
   * means a quality gate failure or an unknown page count: prepare must stop
   * instead of spending more.
   * @param {object} facts - from `readOcrFacts`.
   * @param {number} pageCount - chapter pages.
   * @returns {object} the decision.
   */
  function ocrDecision(facts, pageCount) {
    if (pageCount <= 0) {
      return {
        needed: true,
        blocked: { code: 'unknown-page-count', message: '无法确定这一章的页数，不能启动 OCR' },
        missingPages: [],
        quality: 'unknown-pages',
      }
    }
    if (facts.readError !== null) {
      return {
        needed: false,
        blocked: { code: 'ocr-read-failed', message: `读取现有 OCR 结果失败：${facts.readError}` },
        missingPages: facts.missingPages,
        quality: 'read-failed',
      }
    }
    if (facts.sidecar === null) {
      return {
        needed: true,
        missingPages: Array.from({ length: pageCount }, (_, index) => index + 1),
        quality: facts.stale ? 'stale' : 'missing',
      }
    }
    if (facts.flagsReview) {
      return {
        needed: true,
        blocked: { code: 'ocr-quality-failed', message: ocrQualityProblem(facts) },
        missingPages: facts.missingPages,
        quality: 'needs-review',
      }
    }
    if (facts.qualityUsable && facts.missingPages.length === 0) {
      return { needed: false, missingPages: [], quality: facts.allowed ? 'allowed' : 'usable', reason: 'ocr-ready' }
    }
    if (facts.qualityUsable) {
      return { needed: true, missingPages: facts.missingPages, quality: facts.allowed ? 'allowed' : 'usable' }
    }
    if (facts.missingPages.length === 0) {
      return {
        needed: true,
        blocked: { code: 'ocr-quality-failed', message: ocrQualityProblem(facts) },
        missingPages: [],
        quality: 'low-coverage',
      }
    }
    return { needed: true, missingPages: facts.missingPages, quality: 'incomplete' }
  }

  /** Wait for one in-memory OCR job without starting a second one. */
  async function waitForOcrJob(bookId, code, startedHere, signal) {
    const deadline = Date.now() + targetTimeoutMs
    for (;;) {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        if (startedHere) {
          try { ocrService.cancel?.(bookId, code) } catch { /* best effort */ }
        }
        return { ok: false, code: 'cancelled', message: 'OCR 等待已取消' }
      }
      let snapshot = null
      try {
        snapshot = ocrService.status(bookId, code)
      } catch (error) {
        return { ok: false, code: 'ocr-status-failed', message: `查询 OCR 状态失败：${messageOf(error)}` }
      }
      if (!isRecord(snapshot)) {
        return { ok: false, code: 'ocr-status-failed', message: 'OCR 服务没有返回状态' }
      }
      if (snapshot.state !== 'running') return { ok: true, snapshot }
      if (Date.now() > deadline) {
        if (startedHere) {
          try { ocrService.cancel?.(bookId, code) } catch { /* best effort */ }
        }
        return {
          ok: false,
          code: 'ocr-timeout',
          message: `等待 OCR 完成超时（${Math.round(targetTimeoutMs / 1000)} 秒）`,
          snapshot,
        }
      }
      await sleep(pollMs, signal)
    }
  }

  /**
   * Make a scanned chapter's OCR ready for the base prefix. It waits for an
   * already-running job, starts one only when a job is needed and no job is
   * active, and stops on a quality/credential/limit failure without retrying.
   * @param {object} context - the chapter context (may get a new PDF identity).
   * @param {object} text - the result of `prepareChapterText`.
   * @param {AbortSignal | undefined} signal - the tool cancellation signal.
   * @returns {Promise<object>} `{ ok, pageCount, facts, report }` or a failure.
   */
  async function ensureChapterOcr(context, text, signal) {
    const { library, book, chapter } = context
    const pageCount = text.pageCount > 0 ? text.pageCount : chapterPageCountOf(chapter)
    if (pageCount <= 0) {
      return { ok: false, code: 'unknown-page-count', message: '无法确定这一章的页数，不能启动 OCR' }
    }
    let facts = await readOcrFacts(context, pageCount, { durable: true })
    await refreshPdfIdentity(context)
    let decision = ocrDecision(facts, pageCount)
    let report = {
      needed: decision.needed,
      pages: pageCount,
      missingPages: decision.missingPages,
      quality: decision.quality,
    }

    if (facts.running && (decision.needed || decision.blocked !== undefined)) {
      const waited = await waitForOcrJob(book.id, chapter.code, false, signal)
      if (waited.ok !== true) {
        return { ok: false, code: waited.code, message: waited.message, ocr: report }
      }
      await refreshPdfIdentity(context)
      facts = await readOcrFacts(context, pageCount, { durable: true })
      await refreshPdfIdentity(context)
      decision = ocrDecision(facts, pageCount)
      if (decision.blocked !== undefined) {
        return { ok: false, code: decision.blocked.code, message: decision.blocked.message, ocr: report }
      }
      if (decision.needed) {
        return {
          ok: false,
          code: 'ocr-incomplete',
          message: '等待中的 OCR 作业已结束，但仍有页面未完成或质量门未过；prepare 不会自动再启动一轮',
          ocr: report,
        }
      }
    }

    if (decision.blocked !== undefined) {
      return { ok: false, code: decision.blocked.code, message: decision.blocked.message, ocr: report }
    }
    if (!decision.needed) {
      return {
        ok: true,
        pageCount,
        facts,
        report: {
          needed: false,
          performed: false,
          skipped: true,
          reason: decision.reason ?? 'ocr-ready',
          pages: pageCount,
          missingPages: [],
          quality: decision.quality,
          recognizedPages: 0,
          actualCny: 0,
        },
      }
    }

    if (!hasOcrService()) {
      return { ok: false, code: 'ocr-service-unavailable', message: '宿主没有可用的 OCR 服务，无法准备' }
    }
    const cap = chapter.whole === true ? OCR_MAX_WHOLE_PAGES : OCR_MAX_PAGES
    if (pageCount > cap) {
      return {
        ok: false,
        code: 'too-many-pages',
        message: `这一章有 ${pageCount} 页，超过单次 OCR 上限 ${cap} 页；请先拆分后再准备`,
        ocr: report,
      }
    }
    const credential = await ocrCredentialState()
    if (credential === 'missing') {
      return { ok: false, code: 'ocr-credential-missing', message: '没有可用的 DeepSeek OCR 凭据；prepare 不会启动 OCR', ocr: report }
    }
    const identity = { ...context.pdf, pages: pageCount }
    let started = null
    try {
      started = await ocrService.start({
        libraryDir: library.libraryDir,
        book: book.id,
        code: chapter.code,
        source: context.pdfPath,
        pdf: identity,
        pages: pageCount,
        whole: chapter.whole === true,
        force: false,
      })
    } catch (error) {
      const code = isRecord(error) && typeof error.code === 'string' && error.code !== '' ? error.code : 'ocr-start-failed'
      return { ok: false, code, message: messageOf(error), ocr: report }
    }
    if (!isRecord(started)) {
      return { ok: false, code: 'ocr-start-failed', message: 'OCR 服务没有返回任务', ocr: report }
    }
    let final = started
    if (started.state === 'running') {
      const waited = await waitForOcrJob(book.id, chapter.code, true, signal)
      if (waited.ok !== true) {
        return { ok: false, code: waited.code, message: waited.message, ocr: report }
      }
      final = waited.snapshot
    }
    await refreshPdfIdentity(context)
    facts = await readOcrFacts(context, pageCount, { durable: true })
    await refreshPdfIdentity(context)
    const completeUsable = facts.qualityUsable && facts.missingPages.length === 0
    const cached = started.cached === true
    const runReport = {
      ...report,
      needed: true,
      performed: true,
      skipped: false,
      state: final.state,
      pages: pageCount,
      missingPages: decision.missingPages,
      cached,
      credential,
      recognizedPages: cached ? 0 : Math.max(0, Number(final.done) || 0),
      actualCny: cached ? 0 : Math.max(0, Number(final.cny) || 0),
    }
    if (final.state === 'error') {
      if (!(typeof final.embedError === 'string' && final.embedError !== '' && completeUsable)) {
        return {
          ok: false,
          code: 'ocr-failed',
          message: typeof final.error === 'string' && final.error !== '' ? final.error : 'OCR 失败',
          ocr: runReport,
        }
      }
    } else if (final.state !== 'done') {
      return {
        ok: false,
        code: final.state === 'cancelled' ? 'cancelled' : 'ocr-failed',
        message: final.state === 'cancelled' ? 'OCR 已取消' : `OCR 没有完成（${textOf(final.state) || 'unknown'}）`,
        ocr: runReport,
      }
    }
    if (!completeUsable) {
      return {
        ok: false,
        code: facts.missingPages.length > 0 ? 'ocr-incomplete' : 'ocr-quality-failed',
        message: facts.missingPages.length > 0
          ? `OCR 结束后仍有页面缺失：${pageListText(facts.missingPages)}`
          : ocrQualityProblem(facts),
        ocr: runReport,
      }
    }
    report = {
      ...runReport,
      state: 'done',
      quality: facts.allowed ? 'allowed' : 'usable',
      ...(typeof final.embedError === 'string' && final.embedError !== ''
        ? { warnings: ['OCR 文本已识别，但写回 PDF 内嵌失败；已使用缓存 OCR 文本，本次不重复计费。'] }
        : {}),
    }
    return { ok: true, pageCount, facts, report }
  }

  /**
   * Ensure the chapter's hidden shared prefix through the same
   * `ensureBaseSession` flow the reader's 「新建前缀与 OCR」 route uses.
   * @param {object} context - the chapter context.
   * @param {object} text - the result of `prepareChapterText`.
   * @param {boolean} scan - whether the chapter is a scan.
   * @param {string} ocrText - usable OCR Markdown, or ''.
   * @param {object} services - live session services.
   * @param {object} model - default provider/model.
   * @returns {Promise<object>} `{ ok, base, pdf }` or a failure.
   */
  async function ensureChapterPrefix(context, text, scan, ocrText, services, model) {
    const { library, book, chapter } = context
    const pdf = await refreshPdfIdentity(context)
    if (pdf === null) return { ok: false, code: 'missing-pdf', message: '找不到这一章的 PDF，无法准备共享前缀' }
    const useOcrMap = scan && typeof ocrText === 'string' && ocrText.trim() !== '' && ocrText.length <= SCAN_OCR_TEXT_LIMIT
    if (scan && !useOcrMap
      && (!isRecord(options.pending) || typeof options.pending.put !== 'function')) {
      return { ok: false, code: 'pending-unavailable', message: '扫描件前缀需要会话意图服务' }
    }
    const manifest = await readChapterSessions(library.libraryDir, book.id, chapter.code)
    let ocrAppendAnchor = null
    if (manifest !== null && chapterSessionsStale(manifest, pdf)) {
      ocrAppendAnchor = await verifiedOcrAnchor(options.ocrVault ?? null, context.pdfPath, pdf).catch(() => null)
    }
    const cwd = scan
      ? isRecord(options.config) && typeof options.config.dataDir === 'string' && options.config.dataDir !== ''
        ? options.config.dataDir
        : library.libraryDir
      : library.libraryDir
    try {
      const base = await ensureBaseSession({
        agents: services.agents,
        workspace: services.workspace,
        sessionQuery: services.query,
        presets: services.presets,
        libraryDir: library.libraryDir,
        book: book.id,
        code: chapter.code,
        cwd,
        pdf,
        textPath: text.path,
        scan,
        ocrText: useOcrMap ? ocrText : '',
        ocrAppendAnchor,
        pdfPath: context.pdfPath,
        pageCount: text.pageCount,
        pending: options.pending,
        forgetChapter: typeof services.forgetChapter === 'function' ? services.forgetChapter : undefined,
        toolVisibilityChanged: typeof services.toolVisibilityChanged === 'function'
          ? services.toolVisibilityChanged
          : undefined,
        bookTitle: textOf(book.title),
        chapterTitle: textOf(chapter.title),
        agentOptions: model,
        createMessage: value => ({
          role: 'user',
          id: `pdfdesk-${randomUUID()}`,
          content: [{ type: 'text', text: value }],
          source: { kind: 'user' },
        }),
        newId: () => `session-${randomUUID()}`,
        atSeqOf: boundarySeq,
      })
      if (scan && typeof base.mapText === 'string' && base.mapText.trim() === '') {
        return { ok: false, code: 'scan-map-missing', message: '扫描章的前缀没有写回章节地图，已停止' }
      }
      return { ok: true, base, pdf }
    } catch (error) {
      const code = isRecord(error) && typeof error.code === 'string' && error.code !== ''
        ? error.code
        : 'prefix-create-failed'
      return { ok: false, code, message: messageOf(error) }
    }
  }

  /**
   * Prepare one chapter: OCR only missing pages, create/reuse the shared
   * prefix, then build the canonical index/page. It never creates an exercise
   * branch or writes an answer. A failure stops this chapter immediately.
   * @param {{ book: object, chapter: object }} match - the resolved chapter.
   * @param {object} library - active library.
   * @param {AbortSignal | undefined} signal - cancellation signal.
   * @returns {Promise<object>} the per-chapter preparation report.
   */
  async function prepareOneChapter(match, library, signal) {
    const { book, chapter } = match
    return withChapterLock(chapterLockKey(library, book.id, chapter.code), async () => {
      let context = await loadChapterContext(match, library)
      const assessment = await inspectPreparation(context)
      const report = {
        chapter: { code: textOf(chapter.code), title: textOf(chapter.title) },
        ok: false,
        state: assessment.state,
        blockers: [],
        warnings: [],
        ocr: {
          ...assessment.ocr,
          performed: false,
          skipped: true,
          recognizedPages: 0,
          actualCny: 0,
        },
        prefix: {
          state: context.prefix.state,
          needed: assessment.prefix.needed,
          created: false,
          reused: context.prefix.state === 'ready',
          ...(context.manifest?.base?.id ? { sessionId: context.manifest.base.id } : {}),
        },
        canonical: {
          index: context.storedIndex === null ? 'missing' : 'present',
          page: context.pageExists ? 'present' : 'missing',
        },
      }
      let prefixBuildStarted = false
      const fail = (code, message, extra = {}) => {
        report.ok = false
        report.state = 'failed'
        if (!report.blockers.some(item => item.code === code && item.message === message)) {
          report.blockers.push({ code, message })
        }
        if (extra.ocr !== undefined) report.ocr = extra.ocr
        if (extra.prefix !== undefined) report.prefix = extra.prefix
        return report
      }
      try {
        if (context.pdf === null) {
          return fail('missing-pdf', '找不到这一章的 PDF，无法准备共享前缀或 OCR')
        }
        if (assessment.state === 'blocked') {
          report.blockers = assessment.blockers.map(item => ({ code: item.code, message: item.message }))
          return report
        }
        if (assessment.state === 'noop') {
          report.ok = true
          report.ocr = {
            ...assessment.ocr,
            performed: false,
            skipped: true,
            reason: assessment.ocr.state === 'ready' ? 'ocr-ready' : 'native-text',
            recognizedPages: 0,
            actualCny: 0,
          }
          report.prefix = {
            state: context.prefix.state,
            needed: false,
            created: false,
            reused: true,
            ...(context.manifest?.base?.id ? { sessionId: context.manifest.base.id } : {}),
          }
          report.canonical = { index: 'present', page: 'present' }
          return report
        }
        if (assessment.state === 'canonical-only') {
          const materialized = await materializeChapterCore(context)
          if (materialized.ok !== true) return fail(materialized.code, materialized.message)
          const pagePath = chapterExercisePaths(library, book.id, chapter.code)
          const pagePresent = pagePath !== null && (await stat(pagePath.html).catch(() => null))?.isFile() === true
          report.ok = true
          report.ocr = {
            ...assessment.ocr,
            performed: false,
            skipped: true,
            reason: assessment.ocr.state === 'ready' ? 'ocr-ready' : 'native-text',
            recognizedPages: 0,
            actualCny: 0,
          }
          report.prefix = {
            state: context.prefix.state,
            needed: false,
            created: false,
            reused: true,
            ...(context.manifest?.base?.id ? { sessionId: context.manifest.base.id } : {}),
          }
          report.canonical = { index: 'present', page: pagePresent ? 'present' : 'missing' }
          report.state = 'done'
          return report
        }

        const session = sessionServices()
        if (session.ok !== true) return fail(session.code, session.message)
        const services = session.services
        const model = modelOf(services)
        if (model === null) return fail('no-model', '没有可用的默认模型，不能新建共享前缀')
        if (!isRecord(services.workspace) || typeof services.workspace.archiveSession !== 'function') {
          return fail('archive-unavailable', '会话归档服务不可用，不能新建隐藏前缀会话')
        }
        if (!hasTextExtractor()) return fail('text-extractor-unavailable', '文本提取工具尚未就绪，无法准备这一章')
        const payload = options.config
        let text
        try {
          text = await prepareChapterText({
            script: join(payload.toolsDir, 'pdf_text.py'),
            source: context.pdfPath,
            libraryDir: library.libraryDir,
            book: book.id,
            code: chapter.code,
            pdf: context.pdf,
            run: (script, args) => options.toolOutput(script, args),
            allowEmpty: true,
          })
        } catch (error) {
          const code = isRecord(error) && typeof error.code === 'string' && error.code !== ''
            ? error.code
            : 'text-extraction-failed'
          return fail(code, messageOf(error))
        }
        const scan = text.quality === 'low'
        let ocrReport = {
          needed: false,
          performed: false,
          skipped: true,
          reason: 'native-text',
          pages: text.pageCount,
          missingPages: [],
          quality: text.quality,
          recognizedPages: 0,
          actualCny: 0,
        }
        if (scan) {
          const ocrReady = await ensureChapterOcr(context, text, signal)
          if (ocrReady.ok !== true) {
            const failedOcr = ocrReady.ocr !== undefined
              ? { ...ocrReady.ocr, error: { code: ocrReady.code, message: ocrReady.message } }
              : { ...ocrReport, error: { code: ocrReady.code, message: ocrReady.message } }
            return fail(ocrReady.code, ocrReady.message, { ocr: failedOcr })
          }
          ocrReport = ocrReady.report
        }
        report.ocr = ocrReport

        let ocrText = ''
        let pageImageReason = ''
        if (scan) {
          const current = await refreshPdfIdentity(context)
          if (current === null) return fail('missing-pdf', '找不到这一章的 PDF，无法准备共享前缀', { ocr: ocrReport })
          ocrText = await scanOcrText(
            library.libraryDir,
            book.id,
            chapter.code,
            current,
            options.ocrVault ?? null,
            context.pdfPath,
          ).catch(() => '')
          await refreshPdfIdentity(context)
          if (ocrText === '') {
            const pageCount = text.pageCount > 0 ? text.pageCount : chapterPageCountOf(chapter)
            const facts = await readOcrFacts(context, pageCount, { durable: true })
            if (facts.readError !== null) {
              const message = `读取 OCR 结果失败：${facts.readError}`
              return fail('ocr-read-failed', message, {
                ocr: { ...ocrReport, error: { code: 'ocr-read-failed', message } },
              })
            }
            const usable = facts.qualityUsable && facts.missingPages.length === 0
            if (!usable) {
              const message = ocrQualityProblem(facts)
              return fail('ocr-quality-failed', message, {
                ocr: { ...ocrReport, error: { code: 'ocr-quality-failed', message } },
              })
            }
            const long = typeof facts.markdown === 'string' && facts.markdown.trim().length > SCAN_OCR_TEXT_LIMIT
            pageImageReason = long ? 'ocr-too-long' : 'ocr-text-empty'
            report.warnings.push(
              long
                ? 'OCR 文本超过前缀长度上限，共享前缀改用页图路径（基础会话会产生模型费用）。'
                : 'OCR 质量可用但没有可用文本，共享前缀改用页图路径（基础会话会产生模型费用）。',
            )
          }
        }

        const needsBase = assessment.prefix.needed || scan
        if (needsBase) {
          if (isPrefixBuilding(book.id, chapter.code)) {
            return fail('prefix-building', '这一章的共享前缀正在建立中，稍后再试', { ocr: ocrReport })
          }
          beginPrefixBuild(book.id, chapter.code)
          prefixBuildStarted = true
          if (signal !== undefined && signal !== null && signal.aborted === true) {
            return fail('cancelled', '准备已取消', { ocr: ocrReport })
          }
          const prefixed = await ensureChapterPrefix(context, text, scan, ocrText, services, model)
          if (prefixed.ok !== true) {
            return fail(prefixed.code, prefixed.message, { ocr: ocrReport })
          }
          // The manifest is durable now; stop advertising "building" before
          // the canonical index/page are materialized from it.
          if (prefixBuildStarted) {
            endPrefixBuild(book.id, chapter.code)
            prefixBuildStarted = false
          }
          report.prefix = {
            state: 'ready',
            needed: assessment.prefix.needed,
            created: prefixed.base.created === true,
            reused: prefixed.base.created !== true,
            sessionId: prefixed.base.sessionId,
            ...(isRecord(prefixed.base.usage) ? { usage: prefixed.base.usage } : {}),
            mode: scan ? (ocrText === '' ? 'page-image' : 'ocr-map') : 'text',
            ...(pageImageReason === '' ? {} : { pageImageReason }),
            ...(ocrReport.cached === true ? { cachedOcr: true } : {}),
          }
        } else {
          report.prefix = {
            state: context.prefix.state,
            needed: false,
            created: false,
            reused: context.prefix.state === 'ready',
            ...(context.manifest?.base?.id ? { sessionId: context.manifest.base.id } : {}),
          }
        }

        if (signal !== undefined && signal !== null && signal.aborted === true) {
          return fail('cancelled', '准备已取消', { ocr: ocrReport })
        }
        context = await loadChapterContext(match, library)
        if (context.prepared?.ok !== true) {
          return fail('missing-source', '准备后仍没有可用的章节文本/OCR', { ocr: ocrReport, prefix: report.prefix })
        }
        if (context.prefix.state !== 'ready') {
          return fail('missing-prefix', '准备后仍没有可用的共享前缀', { ocr: ocrReport, prefix: report.prefix })
        }
        const materialized = await materializeChapterCore(context)
        if (materialized.ok !== true) {
          return fail(materialized.code, materialized.message, { ocr: ocrReport, prefix: report.prefix })
        }
        const pagePath = chapterExercisePaths(library, book.id, chapter.code)
        const pagePresent = pagePath !== null && (await stat(pagePath.html).catch(() => null))?.isFile() === true
        report.canonical = { index: 'present', page: pagePresent ? 'present' : 'missing' }
        report.ok = true
        report.state = 'done'
        return report
      } catch (error) {
        return fail('prepare-failed', messageOf(error))
      } finally {
        if (prefixBuildStarted) endPrefixBuild(book.id, chapter.code)
      }
    })
  }

  /** The compact preparation summary attached to one target. */
  function targetPrepareSummary(prepare) {
    if (!isRecord(prepare)) return null
    return {
      state: prepare.state,
      possible: prepare.possible,
      steps: prepare.steps,
      ocrState: prepare.ocr.state,
      ocrNeeded: prepare.ocr.needed,
      ocrPages: prepare.ocr.estimatedPages,
      estimatedCny: prepare.ocr.estimatedCny,
      missingPages: prepare.ocr.missingPages,
      quality: prepare.ocr.quality,
      prefix: prepare.prefix,
      canonical: prepare.canonical,
      blockers: prepare.blockers,
    }
  }

  /**
   * Everything the plan/check/run need to know about one chapter.
   * @param {{ book: object, chapter: object }} match - resolved catalog pair.
   * @param {object} library - active library.
   * @returns {Promise<object>} the chapter context.
   */
  async function loadChapterContext(match, library) {
    const book = match.book
    const chapter = match.chapter
    const code = chapter.code
    const pdfPathResult = chapterPdfPath(library, book, chapter)
    const pdfPath = pdfPathResult.ok === true ? pdfPathResult.path : ''
    const pdf = await pdfIdentityOf(pdfPath)
    const manifest = await readChapterSessions(library.libraryDir, book.id, code)
    const prefix = await prefixStateOf(library, book.id, code, pdf, pdfPath, manifest)
    let prepared = null
    try {
      prepared = await readNotePreviewSource({
        library,
        book: book.id,
        code,
        chapterPdf: async () => pdfPath,
        vault: options.ocrVault ?? null,
      })
    } catch (error) {
      prepared = { ok: false, status: 500, code: 'prepared-failed', message: messageOf(error) }
    }
    const storedIndex = await readChapterQuiz({ library, book: book.id, code }).catch(() => null)
    let source = null
    let chosen = null
    let viewIndex = null
    if (prepared?.ok === true) {
      source = prepared.source
      chosen = prepared.chosen
      try {
        viewIndex = buildChapterQuizIndex({
          book: book.id,
          code,
          source,
          chosen,
          // Skip legacy-product adoption here: the bridge's acceptance unit is
          // the canonical index. Old `.md` answers that never reached it must
          // stay missing until an AI answer is written; the browser route
          // keeps its own legacy adoption.
          legacy: { products: [], unmapped: [], warnings: [] },
          previous: storedIndex,
        })
        viewIndex = preservePreviousExerciseAnswers(viewIndex, storedIndex)
      } catch {
        viewIndex = null
      }
    }
    const index = prepared?.ok === true ? viewIndex : storedIndex
    const groups = Array.isArray(index?.groups) ? index.groups : null
    const questions = Array.isArray(index?.questions) ? index.questions : []
    const answers = isRecord(index?.answers) ? index.answers : {}
    const meta = isRecord(index?.meta) ? index.meta : {}
    const page = chapterExercisePaths(library, book.id, code)
    const pageExists = page !== null && (await stat(page.html).catch(() => null))?.isFile() === true
    const blockers = []
    if (pdf === null) {
      blockers.push({ code: 'missing-pdf', message: '找不到这一章的 PDF，无法核对共享前缀' })
    }
    if (prefix.state === 'building') {
      blockers.push({ code: 'prefix-building', message: '这一章的共享前缀正在建立中，稍后再试' })
    } else if (prefix.state === 'missing') {
      blockers.push({ code: 'missing-prefix', message: '这一章还没有共享前缀（未准备）；用户确认整份计划后可用 prepare 准备' })
    } else if (prefix.state === 'stale') {
      blockers.push({ code: 'missing-prefix', message: '这一章的共享前缀已与当前 PDF 不一致（未准备）；用户确认整份计划后可用 prepare 重建' })
    }
    if (prepared?.ok !== true) blockers.push(preparedBlocker(prepared))
    const materials = {
      prefix: prefix.state,
      source: prepared?.ok === true
        ? {
          prepared: true,
          provider: textOf(chosen?.provider ?? prepared.provider),
          quality: textOf(chosen?.quality ?? prepared.quality),
          scan: isRecord(chosen) && chosen.scan === true,
        }
        : {
          prepared: false,
          code: textOf(prepared?.code),
          message: typeof prepared?.message === 'string' ? prepared.message : '这一章还没有可用的文本/OCR（未准备）',
        },
      canonicalIndex: storedIndex !== null ? 'present' : 'missing',
      canonicalPage: pageExists ? 'present' : 'missing',
      willBuild: prepared?.ok === true && prefix.state === 'ready' && (storedIndex === null || !pageExists),
    }
    return {
      library,
      match,
      book,
      chapter,
      pdf,
      pdfPath,
      manifest,
      prefix,
      prepared,
      source,
      chosen,
      storedIndex,
      viewIndex,
      groups,
      questions,
      answers,
      meta,
      pageExists,
      blockers,
      materials,
    }
  }

  /** The chapter summary returned by plan/check/run. */
  function chapterSummary(context) {
    const groups = Array.isArray(context.groups) ? context.groups : []
    const warnings = []
    if (context.prepared?.ok === true && context.prefix.state === 'ready') {
      if (context.storedIndex === null) warnings.push('canonical 习题索引缺失，run 会从已准备数据补建')
      if (!context.pageExists) warnings.push('canonical 习题页缺失，run 会从已准备数据补建')
    }
    const rows = groups.map(group => {
      const addresses = Array.isArray(group.addresses) ? group.addresses : []
      return {
        label: textOf(group.label),
        sectionId: textOf(group.sectionId),
        number: textOf(group.number),
        title: textOf(group.title),
        total: addresses.length,
        answered: addresses.filter(address => hasAnswer(context.answers[address])).length,
        metadata: addresses.filter(address => hasMeta(context.meta[address])).length,
      }
    })
    return {
      chapter: { code: textOf(context.chapter.code), title: textOf(context.chapter.title) },
      prepared: context.prepared?.ok === true,
      prefix: context.prefix.state,
      scan: context.prefix.scan === true,
      groups: rows,
      blockers: context.blockers.map(item => ({ code: item.code, message: item.message })),
      warnings,
      materials: context.materials,
      ...(isRecord(context.prepare) ? { prepare: context.prepare } : {}),
    }
  }

  /**
   * Resolve each request target to a chapter and its exercise group(s).
   * @param {object} request - the loaded request.
   * @returns {Promise<{ ok: true, entries: object[], contexts: Map<string, object> } | { ok: false, code: string, message: string }>} the resolved entries.
   */
  async function resolveRequestTargets(request) {
    const entries = []
    const contexts = new Map()
    for (const target of request.targets) {
      const entry = {
        index: target.index,
        requested: target.requested,
        chapterError: null,
        chapter: null,
        context: null,
      }
      if (target.invalid !== null) {
        entry.chapterError = target.invalid
        entries.push(entry)
        continue
      }
      const picked = resolveChapterInBook(request.book, target.chapter)
      if (picked.ok !== true) {
        entry.chapterError = { code: picked.code, message: picked.message }
        entries.push(entry)
        continue
      }
      const match = resolveChapter(request.catalog, request.book.id, picked.chapter.code)
      if (match.ok !== true) {
        entry.chapterError = { code: match.code, message: match.message }
        entries.push(entry)
        continue
      }
      entry.chapter = picked.chapter
      let context = contexts.get(picked.chapter.code)
      if (context === undefined) {
        context = await loadChapterContext(match, request.library)
        contexts.set(picked.chapter.code, context)
      }
      entry.context = context
      entries.push(entry)
    }
    return { ok: true, entries, contexts }
  }

  /** The question rows of one chapter grouped by section. */
  function questionRowsOf(context) {
    const byGroup = new Map()
    const byAddress = new Map()
    for (const question of Array.isArray(context.questions) ? context.questions : []) {
      if (!isRecord(question) || typeof question.address !== 'string') continue
      const sectionId = textOf(question.sectionId)
      if (!byGroup.has(sectionId)) byGroup.set(sectionId, [])
      byGroup.get(sectionId).push(question)
      byAddress.set(question.address, question)
    }
    return { byGroup, byAddress }
  }

  /**
   * Resolve one target's section and printed question numbers against the
   * chapter's current groups. Never guesses an address.
   */
  function resolveEntrySelection(entry) {
    const context = entry.context
    const result = {
      group: null,
      selected: [],
      missingQuestions: [],
      ambiguousQuestions: [],
      blockers: [],
      toSolve: [],
      alreadyAnswered: [],
      existingMeta: [],
    }
    if (entry.chapterError !== null) {
      result.blockers.push({ ...entry.chapterError })
      return result
    }
    if (context === null || !Array.isArray(context.groups) || context.groups.length === 0) {
      result.blockers.push(...context.blockers.map(item => ({ ...item })))
      if (context.blockers.length === 0) {
        result.blockers.push({ code: 'no-exercises', message: '这一章没有可定位的习题组' })
      }
      return result
    }
    const wantedQuestions = normalizeQuestionList(entry.requested.questionsInput)
    if (wantedQuestions.ok !== true) {
      result.blockers.push({ code: 'bad-questions', message: wantedQuestions.message })
      return result
    }
    const questionKeys = wantedQuestions.list
    const sectionText = textOf(entry.requested.section)
    let group = null
    if (sectionText !== '') {
      const picked = resolveSectionGroup(context.groups, sectionText)
      if (picked.ok !== true) {
        result.blockers.push({ code: picked.code, message: picked.message })
        return result
      }
      group = picked.group
    }
    const rows = questionRowsOf(context)
    const byAddress = rows.byAddress
    if (group === null && questionKeys.length === 0) {
      result.blockers.push({ code: 'missing-section', message: '需要 section（节号或题组名）才能在多个题组中定位；或给出 questions 让本章唯一匹配' })
      return result
    }
    /** @type {Array<{ address: string, number: string }>} */
    let selected = []
    if (questionKeys.length === 0) {
      const groupRows = rows.byGroup.get(textOf(group.sectionId)) ?? []
      const byAddressInGroup = new Map(groupRows.map(row => [row.address, row]))
      selected = (Array.isArray(group.addresses) ? group.addresses : [])
        .map(address => ({ address, number: textOf(byAddressInGroup.get(address)?.number) }))
        .filter(item => isNoteAddress(item.address))
    } else {
      const matches = []
      const groupSet = new Set()
      for (const key of questionKeys) {
        if (group !== null) {
          const sectionId = textOf(group.sectionId)
          const groupRows = rows.byGroup.get(sectionId) ?? []
          const found = groupRows.filter(row => normalizeQuestionNumber(row.number) === key)
          if (found.length === 0) result.missingQuestions.push(key)
          else if (found.length > 1) {
            result.ambiguousQuestions.push({
              question: key,
              groups: [{ label: textOf(group.label), sectionId, addresses: found.map(row => row.address) }],
            })
          } else {
            matches.push(found[0])
            groupSet.add(sectionId)
          }
          continue
        }
        const found = []
        for (const candidateGroup of context.groups) {
          const groupRows = rows.byGroup.get(textOf(candidateGroup.sectionId)) ?? []
          for (const row of groupRows) {
            if (normalizeQuestionNumber(row.number) === key) found.push({ row, group: candidateGroup })
          }
        }
        if (found.length === 0) {
          result.missingQuestions.push(key)
        } else if (found.length > 1) {
          result.ambiguousQuestions.push({
            question: key,
            groups: found.map(item => ({
              label: textOf(item.group.label),
              sectionId: textOf(item.group.sectionId),
              address: item.row.address,
            })),
          })
        } else if (found.length === 1) {
          matches.push(found[0].row)
          groupSet.add(textOf(found[0].group.sectionId))
        }
      }
      if (group === null) {
        if (groupSet.size > 1) {
          result.blockers.push({
            code: 'mixed-groups',
            message: '这些题号分属多个题组；一次只处理一个题组，请给 section 分组',
          })
        } else if (groupSet.size === 1) {
          const only = [...groupSet][0]
          group = context.groups.find(item => textOf(item.sectionId) === only) ?? null
        }
      }
      if (group === null) {
        if (result.blockers.length === 0 && (result.missingQuestions.length > 0 || result.ambiguousQuestions.length > 0)) {
          result.blockers.push({ code: 'missing-questions', message: '有题号无法唯一定位到题组' })
        } else if (result.blockers.length === 0) {
          result.blockers.push({ code: 'missing-section', message: '无法由题号唯一确定题组' })
        }
        return result
      }
      selected = matches.map(row => ({ address: row.address, number: textOf(row.number) }))
    }
    if (result.missingQuestions.length > 0) {
      result.blockers.push({
        code: 'missing-questions',
        message: `题组里没有这些题号：${result.missingQuestions.join('、')}`,
      })
    }
    if (result.ambiguousQuestions.length > 0) {
      result.blockers.push({
        code: 'ambiguous-questions',
        message: `这些题号有多个匹配：${result.ambiguousQuestions.map(item => item.question).join('、')}`,
      })
    }
    if (group === null) {
      result.blockers.push({ code: 'missing-section', message: '无法确定题组' })
      return result
    }
    const unique = []
    const seen = new Set()
    for (const item of selected) {
      if (!isNoteAddress(item.address) || seen.has(item.address)) continue
      seen.add(item.address)
      unique.push({ address: item.address, number: textOf(item.number) || textOf(byAddress.get(item.address)?.number) })
    }
    if (unique.length === 0) {
      result.blockers.push({ code: 'empty-group', message: '这个题组没有可处理的题' })
    }
    result.group = group
    result.selected = unique
    result.alreadyAnswered = unique.filter(item => hasAnswer(context.answers[item.address])).map(item => item.address)
    result.toSolve = unique.filter(item => !hasAnswer(context.answers[item.address])).map(item => item.address)
    result.existingMeta = unique.filter(item => hasMeta(context.meta[item.address])).map(item => item.address)
    return result
  }

  /** Build the base target result shared by plan/run/check. */
  function targetResult(entry, selection) {
    const context = entry.context
    const base = {
      index: entry.index,
      requested: entry.requested.public,
      chapter: entry.chapter === null ? null : { code: textOf(entry.chapter.code), title: textOf(entry.chapter.title) },
      state: 'blocked',
      prepared: context?.prepared?.ok === true,
      group: selection.group === null
        ? null
        : {
          label: textOf(selection.group.label),
          sectionId: textOf(selection.group.sectionId),
          number: textOf(selection.group.number),
          title: textOf(selection.group.title),
          addresses: Array.isArray(selection.group.addresses) ? selection.group.addresses : [],
        },
      selected: selection.selected,
      toSolve: selection.toSolve,
      alreadyAnswered: selection.alreadyAnswered,
      existingMeta: selection.existingMeta,
      missingQuestions: selection.missingQuestions,
      ambiguousQuestions: selection.ambiguousQuestions,
      blockers: [],
      warnings: [],
    }
    if (entry.chapterError !== null) {
      base.state = 'invalid'
      base.blockers = [{ ...entry.chapterError }]
      return base
    }
    const blockers = [
      ...(context?.blockers ?? []).map(item => ({ code: item.code, message: item.message })),
      ...selection.blockers.map(item => ({ code: item.code, message: item.message })),
    ]
    // De-duplicate identical blocker codes.
    const seen = new Set()
    base.blockers = blockers.filter(item => {
      const key = `${item.code}\u0000${item.message}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (selection.missingQuestions.length > 0) base.state = 'blocked'
    else if (selection.selected.length === 0) base.state = 'blocked'
    else if (base.blockers.length > 0) base.state = 'blocked'
    else if (selection.toSolve.length === 0) base.state = 'skip'
    else base.state = 'runnable'
    return base
  }

  /** Whether a target is blocked only by the chapter-level blockers prepare can fix. */
  function selectionBlockersAllFromContext(entry, selection) {
    if (!isRecord(entry.context) || entry.chapterError !== null) return false
    const known = new Set(entry.context.blockers.map(item => `${item.code}\u0000${item.message}`))
    return selection.blockers.every(item => known.has(`${item.code}\u0000${item.message}`))
  }

  /** The plan action. Read-only: no model, OCR, prefix or canonical write. */
  async function planAction(request) {
    const resolved = await resolveRequestTargets(request)
    if (resolved.ok !== true) return { ok: false, action: 'plan', error: resolved.message }
    for (const context of resolved.contexts.values()) {
      context.prepare = await inspectPreparation(context)
    }
    const targets = []
    const warnings = []
    for (const entry of resolved.entries) {
      const selection = resolveEntrySelection(entry)
      const result = targetResult(entry, selection)
      const prepare = entry.context?.prepare
      if (isRecord(prepare)) {
        result.prepare = targetPrepareSummary(prepare)
        if (result.state === 'blocked' && prepare.state === 'available'
          && entry.chapterError === null
          && selectionBlockersAllFromContext(entry, selection)) {
          result.state = 'preparable'
        }
      }
      targets.push(result)
    }
    const chapters = [...resolved.contexts.values()].map(chapterSummary)
    const counts = countStates(targets)
    const prepareStates = [...resolved.contexts.values()]
      .map(context => context.prepare)
      .filter(item => isRecord(item))
    const prepareSummary = {
      chapters: prepareStates.length,
      available: prepareStates.filter(item => item.state === 'available').length,
      canonicalOnly: prepareStates.filter(item => item.state === 'canonical-only').length,
      noop: prepareStates.filter(item => item.state === 'noop').length,
      blocked: prepareStates.filter(item => item.state === 'blocked').length,
      possible: prepareStates.filter(item => item.possible === true).length,
      ocrPages: prepareStates.reduce((sum, item) => sum + (item.possible === true ? item.ocr.estimatedPages : 0), 0),
      estimatedCny: Number(prepareStates.reduce((sum, item) => sum + (item.possible === true ? item.ocr.estimatedCny ?? 0 : 0), 0).toFixed(4)),
      baseSessions: prepareStates.filter(item => item.possible === true && item.prefix.needed === true).length,
      note: '预计 OCR 页数/费用按目录页数与缺失页计算；prepare 会先提取原生文本，只有扫描章才 OCR；prepare 会真实调用 OCR/模型，必须先让用户确认整份计划。',
    }
    if (prepareStates.some(item => item.state === 'available')) {
      warnings.push('有章节可通过 prepare 准备（需用户确认整份计划；会真实调用 OCR/模型并可能产生费用）。')
    }
    return {
      ok: true,
      action: 'plan',
      book: { id: textOf(request.book.id), title: textOf(request.book.title) },
      library: { id: textOf(request.library.id), name: textOf(request.library.name) },
      targets,
      chapters,
      summary: {
        ...counts,
        prepare: prepareSummary,
        note: 'plan 只读：不建立前缀/OCR、不建会话、不写 canonical 索引页；缺少前缀/OCR 的可准备章节标为 preparable。run 仍只对已准备题组运行，并会在开始前用已准备数据补齐缺失的 canonical 索引/页。',
      },
      warnings,
    }
  }

  /** The check action. Read-only canonical verification. */
  async function checkAction(request) {
    const resolved = await resolveRequestTargets(request)
    if (resolved.ok !== true) return { ok: false, action: 'check', error: resolved.message }
    const targets = []
    for (const entry of resolved.entries) {
      const selection = resolveEntrySelection(entry)
      const result = targetResult(entry, selection)
      const context = entry.context
      const index = context?.storedIndex ?? null
      if (entry.chapterError !== null) {
        result.state = 'invalid'
      } else if (selection.selected.length === 0 || selection.group === null) {
        result.state = 'blocked'
      } else {
        result.checks = selection.selected.map(item => {
          const answer = index !== null && hasAnswer(index.answers?.[item.address])
          const metadata = index !== null && hasMeta(index.meta?.[item.address])
          return {
            address: item.address,
            number: item.number,
            answer,
            metadata,
            ...(answer ? { answerOrigin: textOf(index.answers[item.address].origin) } : {}),
          }
        })
        const missingAnswers = result.checks.filter(item => item.answer !== true).map(item => item.address)
        const missingMetadata = result.checks.filter(item => item.metadata !== true).map(item => item.address)
        result.missingAnswers = missingAnswers
        result.missingMetadata = missingMetadata
        result.canonicalIndex = index === null ? 'missing' : 'present'
        result.state = index !== null && missingAnswers.length === 0 && missingMetadata.length === 0 ? 'ok' : 'missing'
      }
      targets.push(result)
    }
    const chapters = [...resolved.contexts.values()].map(chapterSummary)
    const allOk = targets.length > 0 && targets.every(target => target.state === 'ok')
    return {
      ok: allOk,
      action: 'check',
      book: { id: textOf(request.book.id), title: textOf(request.book.title) },
      library: { id: textOf(request.library.id), name: textOf(request.library.name) },
      targets,
      chapters,
      summary: { ...countStates(targets), checked: targets.filter(target => Array.isArray(target.checks)).length },
      warnings: [],
    }
  }

  function countStates(targets) {
    const counts = { total: targets.length, done: 0, runnable: 0, skip: 0, preparable: 0, blocked: 0, failed: 0, invalid: 0, ok: 0, missing: 0 }
    for (const target of targets) {
      if (typeof target.state === 'string' && Object.prototype.hasOwnProperty.call(counts, target.state)) {
        counts[target.state] += 1
      }
    }
    return counts
  }

  /** Re-read a chapter context from its persisted canonical index. */
  function refreshContextFromIndex(context, index) {
    context.storedIndex = index
    context.groups = Array.isArray(index.groups) ? index.groups : null
    context.questions = Array.isArray(index.questions) ? index.questions : []
    context.answers = isRecord(index.answers) ? index.answers : {}
    context.meta = isRecord(index.meta) ? index.meta : {}
    context.pageExists = true
    context.materials = {
      ...context.materials,
      canonicalIndex: 'present',
      canonicalPage: 'present',
      willBuild: false,
    }
  }

  /** The note-page asset directory the chapter exercise renderer uses. */
  function noteAssetDir(library, book, code) {
    return join(library.libraryDir, '.pdfdesk', 'illustrations', book, code)
  }

  /**
   * Materialize the deterministic canonical index and chapter page from the
   * already prepared source. Never starts prefix/OCR.
   */
  async function materializeChapterCore(context) {
    if (context.prepared?.ok !== true) {
      return { ok: false, code: 'missing-source', message: '这一章还没有可用的文本/OCR，不能补索引/页' }
    }
    if (context.prefix.state !== 'ready') {
      return { ok: false, code: 'missing-prefix', message: '这一章还没有可用的共享前缀' }
    }
    if (!isRecord(options.exerciseQuiz) || typeof options.exerciseQuiz.ensure !== 'function'
      || !isRecord(options.chapterExerciseService) || typeof options.chapterExerciseService.ensure !== 'function') {
      return { ok: false, code: 'exercise-service-unavailable', message: '章节习题服务尚未就绪' }
    }
    const { library, book, chapter } = context
    try {
      const ensured = await options.exerciseQuiz.ensure({
        library,
        book: book.id,
        code: chapter.code,
        source: context.source,
        chosen: context.chosen,
        adoptLegacy: false,
      })
      if (!isRecord(ensured) || ensured.ok !== true) {
        return { ok: false, code: 'exercise-index-build-failed', message: '章节习题索引生成失败' }
      }
      const index = await readChapterQuiz({ library, book: book.id, code: chapter.code })
      if (index === null) {
        return { ok: false, code: 'exercise-index-build-failed', message: '章节习题索引写入后读不到' }
      }
      const rendered = await options.chapterExerciseService.ensure({
        library,
        book: book.id,
        code: chapter.code,
        index,
        bookTitle: textOf(book.title),
        chapterTitle: textOf(chapter.title),
        theme: 'light',
        assetDir: noteAssetDir(library, book.id, chapter.code),
      })
      if (!isRecord(rendered) || rendered.ok !== true) {
        return { ok: false, code: 'exercise-page-build-failed', message: '章节习题页生成失败' }
      }
      return { ok: true, index }
    } catch (error) {
      return { ok: false, code: 'exercise-materialize-failed', message: messageOf(error) }
    }
  }

  /** Materialize under the chapter lock. */
  async function materializeChapter(context) {
    const { library, book, chapter } = context
    return withChapterLock(chapterLockKey(library, book.id, chapter.code), () => materializeChapterCore(context))
  }

  /**
   * Open (or reuse) the live agent handle of one fresh exercise branch.
   * The id is reserved before `agents.create` so the new Agent's very first
   * tool-visibility pass already excludes this tool.
   */
  async function createBranchAgent(context, group, services, model) {
    const { library, book, chapter } = context
    const brief = buildChapterBrief({ bookTitle: book.title, chapter })
    const indexText = exerciseAddressIndex(context.source)
    return withChapterLock(chapterLockKey(library, book.id, chapter.code), async () => {
      const manifest = await readChapterSessions(library.libraryDir, book.id, chapter.code)
      const currentPdf = await pdfIdentityOf(context.pdfPath)
      const prefix = await prefixStateOf(library, book.id, chapter.code, currentPdf, context.pdfPath, manifest)
      if (prefix.state !== 'ready' || manifest === null) {
        return { ok: false, code: prefix.state === 'building' ? 'prefix-building' : 'missing-prefix', message: '共享前缀不可用，未创建会话' }
      }
      const scan = manifest.scan === true
      let scanMap = ''
      let chapterText = ''
      if (scan) {
        scanMap = typeof manifest.scanText === 'string' ? manifest.scanText.trim() : ''
        if (scanMap === '') {
          return { ok: false, code: 'missing-prefix-map', message: '扫描章的前缀没有章节地图，未创建会话' }
        }
        if (indexText !== '') scanMap = `${scanMap}\n\n${indexText}`
      } else {
        chapterText = await readChapterText(library.libraryDir, book.id, chapter.code)
        if (typeof chapterText !== 'string' || chapterText.trim() === '') {
          chapterText = typeof context.chosen?.text === 'string' ? context.chosen.text : ''
        }
        if (chapterText.trim() === '') {
          return { ok: false, code: 'missing-text', message: '这一章没有可用的章节文本，未创建会话' }
        }
        if (indexText !== '') chapterText = `${chapterText.trimEnd()}\n\n${indexText}`
      }
      try {
        const branch = await ensureBranchSession({
          agents: services.agents,
          sessionQuery: services.query,
          presets: services.presets,
          workspace: services.workspace,
          libraryDir: library.libraryDir,
          book: book.id,
          code: chapter.code,
          cwd: library.libraryDir,
          manifest,
          mode: 'exercise',
          brief,
          fresh: true,
          section: !scan,
          chapterText,
          scan,
          scanMap,
          agentOptions: model,
          pending: options.pending,
          pendingTitle: pendingTitleOf(book.id, chapter.code, textOf(group.label)),
          newId: () => {
            const id = `session-${randomUUID()}`
            reservedSessions.add(id)
            return id
          },
        })
        if (branch.briefApplied !== true) {
          return {
            ok: false,
            code: 'branch-brief-missing',
            sessionId: branch.sessionId,
            message: '习题分支没有带上章节说明，已停止以避免空跑模型',
          }
        }
        const agent = services.agents.get(branch.sessionId)
        if (agent === undefined || agent === null || typeof agent.followup !== 'function') {
          return { ok: false, code: 'session-unavailable', sessionId: branch.sessionId, message: '新会话的 Agent 不可用' }
        }
        try {
          const tools = typeof agent.ctx?.get === 'function' ? agent.ctx.get('tools') : null
          if (tools !== null && tools !== undefined && typeof tools.restrict === 'function') {
            tools.restrict({ deny: [EXERCISE_BATCH_TOOL_NAME] })
          }
        } catch {
          // The per-Agent grant already withholds the tool via reservedSessions.
        }
        return { ok: true, sessionId: branch.sessionId, agent }
      } catch (error) {
        return { ok: false, code: 'session-create-failed', message: messageOf(error) }
      }
    })
  }

  /* ---------------------------------------------------------- final answer -- */

  /** The text blocks of one assistant message event, or ''. */
  function assistantMessageText(event) {
    const data = isRecord(event?.data) ? event.data : {}
    const message = isRecord(data.message) ? data.message : isRecord(event?.message) ? event.message : {}
    const content = Array.isArray(message.content) ? message.content
      : Array.isArray(data.content) ? data.content : []
    return content
      .filter(block => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join('')
  }

  /** The last assistant/message event after the baseline (the final answer). */
  function finalAssistantText(events, baseline) {
    let text = ''
    let found = false
    for (const event of Array.isArray(events) ? events : []) {
      if (!isRecord(event) || event.type !== 'assistant/message') continue
      if (Number.isFinite(event.seq) && Number(event.seq) <= baseline) continue
      const value = assistantMessageText(event)
      if (value.trim() !== '') {
        text = value
        found = true
      }
    }
    return found ? text : ''
  }

  /** Wait for the turn this tool started to reach its `turn/end`. */
  async function waitForTurn(sessionId, query, agent, baseline, signal) {
    const deadline = Date.now() + targetTimeoutMs
    const cancel = () => {
      try {
        if (agent !== null && agent !== undefined && typeof agent.cancel === 'function') {
          agent.cancel({ kind: 'user' })
        }
      } catch {
        // cancellation is best-effort
      }
    }
    for (;;) {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        cancel()
        return { ok: false, code: 'cancelled', message: '批量任务已取消' }
      }
      if (Date.now() > deadline) {
        cancel()
        return { ok: false, code: 'timeout', message: `等待会话结束超时（${Math.round(targetTimeoutMs / 1000)} 秒）` }
      }
      try {
        const snapshot = await query.readSession(sessionId)
        const events = Array.isArray(snapshot?.events) ? snapshot.events : []
        const ends = events.filter(event => isRecord(event) && event.type === 'turn/end'
          && Number.isFinite(event.seq) && Number(event.seq) > baseline)
        if (ends.length > 0) {
          const last = ends.reduce((left, right) => (Number(right.seq) > Number(left.seq) ? right : left))
          return { ok: true, events, end: last }
        }
      } catch {
        // A just-created session can be transiently unreadable; retry until the deadline.
      }
      await sleep(pollMs, signal)
    }
  }

  /**
   * Wait for the session's turn and parse the two fences. No retry: a bad
   * answer is returned as a failure for the caller to report.
   */
  async function solveInSession(session) {
    const { agent, sessionId, query, prompt, expected, groupAddresses, signal } = session
    let baseline = 0
    try {
      const snapshot = await query.readSession(sessionId)
      for (const event of Array.isArray(snapshot?.events) ? snapshot.events : []) {
        if (isRecord(event) && Number.isFinite(event.seq)) baseline = Math.max(baseline, Number(event.seq))
      }
    } catch {
      baseline = 0
    }
    try {
      agent.followup(userMessage(prompt))
    } catch (error) {
      return { ok: false, code: 'session-turn-failed', message: messageOf(error) }
    }
    const waited = await waitForTurn(sessionId, query, agent, baseline, signal)
    if (waited.ok !== true) return waited
    const kind = turnEndKind(waited.end)
    if (kind !== 'completed') {
      return {
        ok: false,
        code: 'session-turn-failed',
        message: kind === 'error' ? turnEndMessage(waited.end) : `会话回合没有完成（${kind || 'unknown'}）`,
      }
    }
    const finalText = finalAssistantText(waited.events, baseline)
    if (finalText.trim() === '') {
      return { ok: false, code: 'no-final-answer', message: '会话没有产生最终回答' }
    }
    const solutionsFence = extractSolutionsFence(finalText)
    if (solutionsFence === null) {
      return { ok: false, code: 'no-solutions-fence', message: '最终回答里没有 pdfdesk-solutions 围栏' }
    }
    const solutions = parseSolutionsAnswer(solutionsFence)
    if (solutions.length === 0) {
      return { ok: false, code: 'no-solutions', message: 'pdfdesk-solutions 围栏里没有可用解答' }
    }
    const expectedSet = new Set(expected)
    const actualSet = new Set(solutions.map(item => item.address))
    const missing = expected.filter(address => !actualSet.has(address))
    const extra = [...actualSet].filter(address => !expectedSet.has(address))
    if (missing.length > 0 || extra.length > 0) {
      return {
        ok: false,
        code: 'address-mismatch',
        message: `解答地址与本次选中的题不一致${missing.length > 0 ? `；缺 ${missing.join('、')}` : ''}${extra.length > 0 ? `；多 ${extra.join('、')}` : ''}`,
        missing,
        extra,
      }
    }
    const rawMeta = extractExerciseMetaFence(finalText)
    if (rawMeta === null) {
      return { ok: false, code: 'no-meta-fence', message: '最终回答里没有 pdfdesk-exercise-meta 围栏' }
    }
    const groupSet = new Set(groupAddresses)
    const metaItems = []
    for (const raw of rawMeta) {
      const item = normalizeCatalogItem(raw)
      if (item === null) continue
      if (!groupSet.has(item.address)) {
        return {
          ok: false,
          code: 'meta-address-mismatch',
          message: `元数据围栏里有不属于本组的地址：${item.address}`,
        }
      }
      metaItems.push(item)
    }
    const metaSet = new Set(metaItems.map(item => item.address))
    const missingMeta = expected.filter(address => !metaSet.has(address))
    if (missingMeta.length > 0) {
      return {
        ok: false,
        code: 'meta-address-missing',
        message: `元数据没有覆盖本次解答的地址：${missingMeta.join('、')}`,
      }
    }
    const groupMetaCount = metaItems.filter(item => groupSet.has(item.address)).length
    const warnings = groupMetaCount < groupSet.size
      ? [`元数据只覆盖了本组 ${groupMetaCount}/${groupSet.size} 个地址；本次解答地址已全部覆盖`]
      : []
    return { ok: true, solutions, metaItems, warnings }
  }

  /**
   * Write one group's verified answers to canonical, re-read and verify.
   * Existing answers/metadata are never overwritten.
   */
  async function writeBack(context, group, expected, solutions, metaItems, service) {
    const { library, book, chapter } = context
    return withChapterLock(chapterLockKey(library, book.id, chapter.code), async () => {
      try {
        const index = await readChapterQuiz({ library, book: book.id, code: chapter.code })
        if (index === null) {
          return { ok: false, code: 'exercise-index-missing', message: '章节习题索引不存在，无法写回' }
        }
        const expectedSet = new Set(expected)
        const conflicts = expected.filter(address => hasAnswer(index.answers?.[address]))
        if (conflicts.length > 0) {
          return {
            ok: false,
            code: 'answer-conflict',
            message: `这些题在本次求解期间已有答案，未覆盖：${conflicts.join('、')}`,
            conflicts,
          }
        }
        const questionAddresses = new Set((Array.isArray(index.questions) ? index.questions : [])
          .map(question => question?.address)
          .filter(address => isNoteAddress(address)))
        const fresh = solutions.filter(item => expectedSet.has(item.address)
          && typeof item.body === 'string' && item.body.trim() !== '')
        if (fresh.length !== expected.length) {
          return { ok: false, code: 'write-refused', message: '解答地址与目标不一致，未写入' }
        }
        const groupAddresses = new Set(group.addresses)
        const catalog = metaItems.filter(item => groupAddresses.has(item.address)
          && !hasMeta(index.meta?.[item.address]))
        const skippedExistingMeta = metaItems
          .filter(item => groupAddresses.has(item.address) && hasMeta(index.meta?.[item.address]))
          .map(item => item.address)
        const now = new Date().toISOString()
        const nextIndex = mergeCanonicalAnswerState({
          index,
          fresh,
          catalog,
          questionAddresses,
          now,
        })
        const written = await writeChapterQuiz({
          library,
          book: book.id,
          code: chapter.code,
          index: nextIndex,
        })
        const stored = await readChapterQuiz({ library, book: book.id, code: chapter.code })
        let pageBuilt = false
        if (stored !== null) {
          try {
            const rendered = await service.chapterExerciseService.ensure({
              library,
              book: book.id,
              code: chapter.code,
              index: stored,
              bookTitle: textOf(book.title),
              chapterTitle: textOf(chapter.title),
              theme: 'light',
              assetDir: noteAssetDir(library, book.id, chapter.code),
            })
            pageBuilt = isRecord(rendered) && rendered.ok === true
          } catch {
            pageBuilt = false
          }
        }
        const verifiedAnswers = stored !== null
          && expected.every(address => hasAnswer(stored.answers?.[address])
            && stored.answers[address].body.trim() === fresh.find(item => item.address === address)?.body.trim())
        const verifiedMeta = stored !== null
          && expected.every(address => hasMeta(stored.meta?.[address]))
          && catalog.every(item => hasMeta(stored.meta?.[item.address]))
        const verifiedHash = stored !== null
          && typeof stored.hash === 'string'
          && stored.hash === chapterQuizHash(stored)
          && stored.hash === written.hash
        if (!verifiedAnswers || !verifiedMeta || !verifiedHash) {
          return {
            ok: false,
            code: 'verification-failed',
            message: 'canonical 写回后重新读取核验失败',
            verification: { answers: verifiedAnswers, metadata: verifiedMeta, hash: verifiedHash },
            pageBuilt,
          }
        }
        return {
          ok: true,
          written: expected,
          metaWritten: catalog.map(item => item.address),
          metaSkippedExisting: skippedExistingMeta,
          pageBuilt,
          hash: stored.hash,
          verification: { answers: true, metadata: true, hash: true },
        }
      } catch (error) {
        return { ok: false, code: 'write-failed', message: messageOf(error) }
      }
    })
  }

  /** Execute one effective group run. */
  async function executeRun(run, services, model, signal) {
    const { context, group } = run
    const prompt = buildExerciseSolvePrompt({
      label: group.label,
      scope: run.addresses,
      groupAddresses: group.addresses,
    })
    if (prompt === '') {
      return { ok: false, status: 'failed', code: 'empty-prompt', message: '这个题组没有可用的地址' }
    }
    const branch = await createBranchAgent(context, group, services, model)
    if (branch.ok !== true) {
      const environmental = ['no-model', 'missing-prefix', 'prefix-building', 'missing-prefix-map', 'missing-source', 'missing-text'].includes(branch.code)
      return {
        ok: false,
        status: environmental ? 'blocked' : 'failed',
        code: branch.code,
        message: branch.message,
        ...(typeof branch.sessionId === 'string' ? { sessionId: branch.sessionId } : {}),
      }
    }
    const solved = await solveInSession({
      agent: branch.agent,
      sessionId: branch.sessionId,
      query: services.query,
      prompt,
      expected: run.addresses,
      groupAddresses: group.addresses,
      signal,
    })
    if (solved.ok !== true) {
      return {
        ok: false,
        status: 'failed',
        sessionId: branch.sessionId,
        code: solved.code,
        message: solved.message,
        ...(Array.isArray(solved.missing) && solved.missing.length > 0 ? { missing: solved.missing } : {}),
        ...(Array.isArray(solved.extra) && solved.extra.length > 0 ? { extra: solved.extra } : {}),
      }
    }
    const written = await writeBack(context, group, run.addresses, solved.solutions, solved.metaItems, {
      chapterExerciseService: options.chapterExerciseService,
    })
    if (written.ok !== true) {
      return {
        ok: false,
        status: 'failed',
        sessionId: branch.sessionId,
        code: written.code,
        message: written.message,
        ...(Array.isArray(written.conflicts) ? { conflicts: written.conflicts } : {}),
        ...(isRecord(written.verification) ? { verification: written.verification } : {}),
      }
    }
    return {
      ok: true,
      status: 'done',
      sessionId: branch.sessionId,
      written: written.written,
      metaWritten: written.metaWritten,
      metaSkippedExisting: written.metaSkippedExisting,
      pageBuilt: written.pageBuilt,
      verification: written.verification,
      hash: written.hash,
      warnings: solved.warnings,
    }
  }

  /** The run action. */
  async function runAction(request, exec) {
    const signal = exec !== null && exec !== undefined && exec.signal !== undefined ? exec.signal : undefined
    const session = sessionServices()
    if (session.ok !== true) {
      return { ok: false, action: 'run', error: session.message, code: session.code }
    }
    const services = session.services
    const model = modelOf(services)
    if (model === null) {
      return { ok: false, action: 'run', error: '没有可用的默认模型，不能启动批量解答会话', code: 'no-model' }
    }
    const resolved = await resolveRequestTargets(request)
    if (resolved.ok !== true) return { ok: false, action: 'run', error: resolved.message }
    // Resolve once to find chapters that need materialization.
    const first = []
    for (const entry of resolved.entries) {
      const selection = resolveEntrySelection(entry)
      first.push({ entry, selection, result: targetResult(entry, selection) })
    }
    const materializeCodes = new Set()
    for (const item of first) {
      if ((item.result.state === 'runnable' || item.result.state === 'skip')
        && item.entry.context !== null && item.entry.context.blockers.length === 0) {
        materializeCodes.add(item.entry.chapter.code)
      }
    }
    const materializeErrors = new Map()
    await Promise.all([...materializeCodes].map(async code => {
      const context = resolved.contexts.get(code)
      const result = await materializeChapter(context)
      if (result.ok === true) refreshContextFromIndex(context, result.index)
      else materializeErrors.set(code, { code: result.code, message: result.message })
    }))
    // Resolve again against the canonical index that will receive the writes.
    const entries = []
    for (const entry of resolved.entries) {
      const selection = resolveEntrySelection(entry)
      const result = targetResult(entry, selection)
      if (entry.chapter !== null && materializeErrors.has(entry.chapter.code)) {
        const failure = materializeErrors.get(entry.chapter.code)
        result.blockers.push({ code: failure.code, message: failure.message })
        result.state = 'blocked'
      }
      entries.push({ entry, selection, result })
    }
    // Group runnable targets by canonical group.
    const runsByKey = new Map()
    for (const item of entries) {
      if (item.result.state !== 'runnable' || item.result.group === null) continue
      const key = `${item.entry.chapter.code}\u0000${item.result.group.sectionId}`
      let run = runsByKey.get(key)
      if (run === undefined) {
        run = {
          key,
          groupKey: `${item.entry.context.library.libraryDir}\u0000${item.entry.context.book.id}\u0000${item.entry.chapter.code}|${item.result.group.sectionId}`,
          context: item.entry.context,
          group: item.result.group,
          addresses: [],
          targetIndexes: [],
        }
        runsByKey.set(key, run)
      }
      for (const address of item.result.toSolve) {
        if (!run.addresses.includes(address)) run.addresses.push(address)
      }
      run.targetIndexes.push(item.entry.index)
    }
    const runs = [...runsByKey.values()]
    const runResults = new Map()
    const queue = [...runs]
    const concurrency = boundedInteger(request.concurrency, DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY)
    const worker = async () => {
      for (;;) {
        const run = queue.shift()
        if (run === undefined) return
        if (signal !== undefined && signal !== null && signal.aborted === true) {
          runResults.set(run.key, { ok: false, status: 'failed', code: 'cancelled', message: '批量任务已取消' })
          continue
        }
        if (activeGroups.has(run.groupKey)) {
          runResults.set(run.key, { ok: false, status: 'blocked', code: 'duplicate-in-flight', message: '这个题组已有批量解答在进行中，未重复启动' })
          continue
        }
        activeGroups.add(run.groupKey)
        try {
          runResults.set(run.key, await executeRun(run, services, model, signal))
        } catch (error) {
          runResults.set(run.key, { ok: false, status: 'failed', code: 'run-failed', message: messageOf(error) })
        } finally {
          activeGroups.delete(run.groupKey)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, runs.length)) }, worker))
    // Fold group results back into targets.
    for (const item of entries) {
      if (item.result.state !== 'runnable' || item.result.group === null) continue
      const key = `${item.entry.chapter.code}\u0000${item.result.group.sectionId}`
      const runResult = runResults.get(key)
      if (runResult === undefined) {
        item.result.state = 'failed'
        item.result.blockers.push({ code: 'run-missing', message: '批量运行没有返回这个题组的结果' })
        continue
      }
      if (runResult.ok === true) {
        item.result.state = 'done'
        item.result.sessionId = runResult.sessionId
        item.result.written = runResult.written
        item.result.metaWritten = runResult.metaWritten
        item.result.metaSkippedExisting = runResult.metaSkippedExisting
        item.result.verification = runResult.verification
        item.result.pageBuilt = runResult.pageBuilt
        item.result.warnings = [...item.result.warnings, ...(Array.isArray(runResult.warnings) ? runResult.warnings : [])]
      } else if (runResult.status === 'blocked') {
        item.result.state = 'blocked'
        if (typeof runResult.sessionId === 'string') item.result.sessionId = runResult.sessionId
        item.result.blockers.push({ code: runResult.code, message: runResult.message })
      } else {
        item.result.state = 'failed'
        if (typeof runResult.sessionId === 'string') item.result.sessionId = runResult.sessionId
        item.result.error = { code: runResult.code, message: runResult.message }
        if (Array.isArray(runResult.missing)) item.result.missing = runResult.missing
        if (Array.isArray(runResult.extra)) item.result.extra = runResult.extra
        if (Array.isArray(runResult.conflicts)) item.result.conflicts = runResult.conflicts
        if (isRecord(runResult.verification)) item.result.verification = runResult.verification
        if (typeof runResult.pageBuilt === 'boolean') item.result.pageBuilt = runResult.pageBuilt
      }
    }
    const targets = entries.map(item => item.result)
    const chapters = [...resolved.contexts.values()].map(chapterSummary)
    const ok = targets.length > 0 && targets.every(target => target.state === 'done' || target.state === 'skip')
    return {
      ok,
      action: 'run',
      book: { id: textOf(request.book.id), title: textOf(request.book.title) },
      library: { id: textOf(request.library.id), name: textOf(request.library.name) },
      targets,
      chapters,
      runs: runs.map(run => {
        const result = runResults.get(run.key)
        return {
          group: {
            label: textOf(run.group.label),
            sectionId: textOf(run.group.sectionId),
            number: textOf(run.group.number),
            title: textOf(run.group.title),
          },
          addresses: run.addresses,
          state: isRecord(result) ? result.status : 'failed',
          ...(isRecord(result) && typeof result.sessionId === 'string' ? { sessionId: result.sessionId } : {}),
        }
      }),
      summary: {
        ...countStates(targets),
        groups: runs.length,
        concurrency,
        note: 'run 只对可用题组各开一个独立的新习题会话；已有答案跳过且不覆盖；写回后重新读取 canonical 索引核验。',
      },
      warnings: [],
    }
  }

  /**
   * The paid preparation action. Callers must have explicit user confirmation
   * for the whole plan; the `confirm` flag is only an explicit signal to the
   * model, not an authorization boundary. It prepares only target chapters,
   * scans only missing OCR pages, and never creates exercise sessions/answers.
   */
  async function prepareAction(request, exec) {
    const signal = exec !== null && exec !== undefined ? exec.signal : undefined
    const resolved = await resolveRequestTargets(request)
    if (resolved.ok !== true) return { ok: false, action: 'prepare', error: resolved.message }
    const contexts = [...resolved.contexts.values()]
    if (contexts.length === 0) {
      return { ok: false, action: 'prepare', error: '没有任何可准备的章节（target 的 chapter 无效）', code: 'no-chapter' }
    }
    const prepared = []
    for (const context of contexts) {
      const result = await prepareOneChapter(context.match, context.library, signal)
      prepared.push(result)
      // A paid preparation failure stops the whole action; later chapters are
      // not attempted (no automatic retry and no additional spend).
      if (result.ok !== true) break
    }
    const after = await planAction(request)
    const allChaptersOk = prepared.length > 0 && prepared.every(item => item.ok === true)
    const targetsReady = Array.isArray(after.targets) && after.targets.length > 0
      && after.targets.every(target => target.state === 'runnable' || target.state === 'skip')
    const remaining = isRecord(after.summary) && isRecord(after.summary.prepare) ? after.summary.prepare : null
    const actual = {
      chapters: prepared.length,
      ok: prepared.filter(item => item.ok === true).length,
      failed: prepared.filter(item => item.ok !== true).length,
      ocr: {
        pages: prepared.reduce((sum, item) => sum + Math.max(0, Number(item.ocr?.recognizedPages) || 0), 0),
        actualCny: Number(prepared.reduce((sum, item) => sum + Math.max(0, Number(item.ocr?.actualCny) || 0), 0).toFixed(4)),
      },
      baseSessions: {
        created: prepared.filter(item => item.prefix?.created === true).length,
        reused: prepared.filter(item => item.prefix?.reused === true).length,
      },
      canonicalPages: prepared.filter(item => item.canonical?.page === 'present').length,
      notAttempted: Math.max(0, contexts.length - prepared.length),
    }
    return {
      ok: allChaptersOk && targetsReady,
      action: 'prepare',
      book: { id: textOf(request.book.id), title: textOf(request.book.title) },
      library: { id: textOf(request.library.id), name: textOf(request.library.name) },
      prepare: prepared,
      targets: after.targets,
      chapters: after.chapters,
      summary: {
        ...after.summary,
        prepare: actual,
        remainingPlan: remaining,
        note: 'prepare 只处理目标章节：只识别缺失 OCR 页，复用已备 OCR/前缀；成功后补齐 canonical 索引/页，不创建题解会话、不写答案；失败/超时停止，不自动重试或追加付费。targets/chapters 是 prepare 后的只读 plan 结果，remainingPlan 是仍未执行的准备计划。',
      },
      warnings: after.warnings,
    }
  }

  /** Normalize and validate the request envelope. */
  async function loadRequest(record, action) {
    const rawTargets = record.targets
    if (!Array.isArray(rawTargets) || rawTargets.length === 0) {
      return { ok: false, error: { code: 'bad-request', message: 'targets 必须是非空数组' } }
    }
    if (rawTargets.length > MAX_TARGETS) {
      return { ok: false, error: { code: 'too-many-targets', message: `一次最多处理 ${MAX_TARGETS} 个 target` } }
    }
    const targetList = []
    for (let index = 0; index < rawTargets.length; index += 1) {
      const raw = isRecord(rawTargets[index]) ? rawTargets[index] : {}
      const chapter = textOf(raw.chapter)
      const section = textOf(raw.section)
      const questions = normalizeQuestionList(raw.questions)
      const invalid = chapter === ''
        ? { code: 'bad-chapter', message: 'target 缺少 chapter' }
        : questions.ok !== true
          ? { code: 'bad-questions', message: questions.message }
          : null
      targetList.push({
        index,
        chapter,
        section,
        questions: questions.ok === true ? questions.list : [],
        request: {
          chapter,
          section,
          questions: raw.questions === undefined ? undefined : raw.questions,
        },
        invalid,
      })
    }
    const library = await libraryContext()
    if (library.ok !== true) return { ok: false, error: { code: library.code, message: library.message } }
    const pickedBook = resolveBookInCatalog(library.catalog, record.book)
    if (pickedBook.ok !== true) return { ok: false, error: { code: pickedBook.code, message: pickedBook.message } }
    const targets = targetList.map(item => ({
      index: item.index,
      chapter: item.chapter,
      invalid: item.invalid,
      requested: {
        chapter: item.chapter,
        section: item.section,
        questionsInput: item.request.questions,
        public: {
          chapter: item.chapter,
          ...(item.section === '' ? {} : { section: item.section }),
          ...(item.request.questions === undefined ? {} : { questions: item.request.questions }),
        },
      },
    }))
    return {
      ok: true,
      action,
      library: library.library,
      catalog: library.catalog,
      book: pickedBook.book,
      targets,
      concurrency: record.concurrency,
    }
  }

  async function execute(args, exec) {
    const record = isRecord(args) ? args : {}
    const action = textOf(record.action)
    if (action !== 'plan' && action !== 'prepare' && action !== 'run' && action !== 'check') {
      return { ok: false, action, error: 'action 只能是 plan、prepare、run 或 check', code: 'bad-action' }
    }
    const caller = exec !== null && exec !== undefined && isRecord(exec.agent) && typeof exec.agent.id === 'string'
      ? exec.agent.id : ''
    if (caller === '') {
      return { ok: false, action, error: '没有可用的会话身份', code: 'no-agent' }
    }
    if (await excluded(caller)) {
      return { ok: false, action, error: '该会话不能调用批量生成解答工具', code: 'tool-not-allowed' }
    }
    if (exec.signal !== undefined && exec.signal !== null && exec.signal.aborted === true) {
      return { ok: false, action, error: '调用已取消', code: 'cancelled' }
    }
    if (action === 'prepare' && record.confirm !== true) {
      return {
        ok: false,
        action,
        error: 'prepare 会真实调用 OCR/模型并可能产生费用；请先把 plan 结果（含缺 OCR 页、预计页数与约 CNY）交给用户确认，用户明确确认整份计划后再传 confirm:true。',
        code: 'confirmation-required',
      }
    }
    try {
      const request = await loadRequest(record, action)
      if (request.ok !== true) {
        return { ok: false, action, error: request.error.message, code: request.error.code }
      }
      if (action === 'plan') return await planAction(request)
      if (action === 'check') return await checkAction(request)
      if (action === 'prepare') return await prepareAction(request, exec)
      return await runAction(request, exec)
    } catch (error) {
      return { ok: false, action, error: messageOf(error), code: 'batch-failed' }
    }
  }

  return {
    name: EXERCISE_BATCH_TOOL_NAME,
    description: '在当前启用的书库里按题单批量处理书内习题（仅当用户明确要求批量生成/核对解答时使用）。先 action=plan 只读查看每章/题组是否可运行、哪些已答会跳过、缺题/歧义、缺前缀/OCR、缺 canonical 索引/页；缺少前缀/OCR 但可准备的章节会标为 preparable，并给出缺哪些 OCR 页、预计 OCR 页数与约 CNY、是否需新建共享前缀以及是否需补 canonical 索引/页。action=prepare 会真实调用现有 OCR/新建前缀/模型流程并可能产生费用，只有先把 plan 结果（含 OCR 页数与费用）交给用户、用户明确确认整份计划后才能调用，并传 confirm:true；它只处理目标章节、只识别缺失页、复用已有 OCR/前缀、失败停止且不自动重试，不创建题解会话、不写答案。action=run 只对已准备的可运行题组各开一个独立的新习题会话，等模型完成后解析 pdfdesk-solutions 与 pdfdesk-exercise-meta，把答案和元数据写回 canonical 章节习题索引并重新读取核验；action=check 只读核对指定题的答案和元数据是否存在。book 只接受当前书库中的书名或 id；targets 的 chapter 支持 c03、章号或章名；section 支持节号（3.1）、sectionId 或题组名（习题一/章首练习）；questions 是印刷题号数组，省略表示整组。已有答案默认跳过且绝不覆盖；plan/check/run 不会自动新建前缀或 OCR；基础通用会话保持只读、不能使用本工具；工具自建题解会话不再看到本工具；不会把多个题组混进同一个会话。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['plan', 'prepare', 'run', 'check'],
          description: 'plan=只读解析与准备计划；prepare=在用户确认后准备目标章节（OCR/前缀/canonical，可能产生费用）；run=对可用题组创建独立会话并等待写回核验；check=只读核对答案与元数据。',
        },
        book: { type: 'string', description: '当前书库中的书名或 book id。' },
        targets: {
          type: 'array',
          description: '要处理的题组；每个 target 只对应一个题组。',
          items: {
            type: 'object',
            properties: {
              chapter: { type: 'string', description: '章节代码（c03）、章号（3/第三章）或章名。' },
              section: { type: 'string', description: '节号（3.1）、sectionId（s-3.1）或题组名（习题一/章首练习）。省略时用 questions 在本章唯一匹配题组。' },
              questions: {
                type: 'array',
                description: '印刷题号数组（字符串或数字，如 ["2","5"] / [2,5]）；省略表示该组全部未答题。',
                items: { oneOf: [{ type: 'string' }, { type: 'number' }] },
              },
            },
            required: ['chapter'],
            additionalProperties: false,
          },
        },
        confirm: {
          type: 'boolean',
          description: '仅 prepare 使用；必须由用户明确确认整份 plan（含 OCR 页数/费用与模型调用）后设为 true。只是调用方的显式确认标记，不是安全边界。',
        },
        concurrency: { type: 'integer', description: 'run 时最多同时进行的题组数，默认 2，最大 4。' },
      },
      required: ['action', 'book', 'targets'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
        },
        required: ['ok', 'action'],
        additionalProperties: true,
      },
      render: (args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute,
    applies,
  }
}
