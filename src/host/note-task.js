/**
 * The 「生成本章笔记」 background task, and N3's 「收入笔记」 absorb task.
 *
 * One request asks the model to turn a whole chapter into notebook cards. The
 * model runs in a hidden `guide` branch (the same fresh, section-only branch the
 * chat uses) and answers with JSONL under the N2 contract (`note-cards.js`).
 * This module owns everything around that one turn:
 *
 *   - the preconditions (a ready shared prefix, a usable chapter source, OCR
 *     quality on scanned chapters);
 *   - an in-memory task registry (`waiting/running/done/failed/cancelled`) with
 *     single-flight per chapter, a run timeout and a finished-task TTL;
 *   - the progressive preview cards a polling client reads while the turn runs,
 *     plus a `progress` character/line/card count that exists even before the
 *     complete card (a 120-second generation must not look like a blank page);
 *   - the all-or-nothing merge into the chapter's notebook (one `writeNotebook`);
 *   - the support log (`note-log.js`) with the raw prompt, raw answer and error.
 *
 * N3 adds `kind: 'absorb'`: one answer card plus the current notebook projection
 * go into one short note turn, which must answer with one card at the same
 * address (qa blocks). It shares the branch/prompt/timeout/log scaffolding, is
 * serialized with a generation of the same chapter (a live task means 409
 * `busy`), and writes at most one `upsertCard` + `writeNotebook` — a failed
 * absorb writes nothing. The branch used is still the hidden section branch:
 * reusing the reader's 导读 conversation would inject a hidden task turn into
 * it, and the N2 branch is archived by the time a card is absorbed.
 *
 * 2026-12-14 (片 B) adds `kind: 'answer'`: a note page's two buttons (`walk` =
 * 按例子的证明, `check` = 检验理解) run one hidden note turn at one address and
 * write the model's prose as one `walk` / `check` block under that 条目's card.
 * It shares the branch/prompt/timeout/log scaffolding of the two kinds above; a
 * first answer appends the block, 「重新生成」 swaps it in place under the same id
 * and position, and a click on an 条目 that already carries this answer is a 409
 * that never asks the model.
 *
 * 2026-12-14 (收入笔记的落点) adds `kind: 'locate'`: when the answer's own words
 * name no printed item (「放在五个例子后面」), the client lets the reader say it
 * in their own words and hands the sentence to one hidden note turn, together
 * with the answer it belongs to and the chapter's address index. The model
 * answers `地址：<P4 地址>` (optionally a second `条目：<印刷名>` line); the Host
 * accepts only an address that is literally in the index, writes one `qa` card
 * (`fields.question` = the reader's words, `fields.answer` = the answer) and
 * reports the address plus the 条目's printed name. An empty or unknown address
 * fails the task with `address-unknown` — it is never guessed — and writes
 * nothing.
 *
 * 「停止」 is a user cancel, not a failure: `cancelNoteTask` asks the live turn
 * to end (the same `agent.cancel({ kind: 'user' })` the run timeout uses), the
 * runner stops before it parses or writes, and the ending is reported as the
 * terminal `cancelled` state. The branch is still archived and the chapter's
 * single-flight slot still released, so the next generation starts at once;
 * nothing of a stopped run reaches the notebook.
 *
 * The registry is process memory only: a Host restart loses every live task,
 * and a finished one is pruned from memory after its TTL. The support log
 * outlives both, and the status route falls back to {@link noteTaskFromLog}, so
 * a tab that still follows an ended task reads its terminal state instead of a
 * 404. The notebook is the user's durable output. A generate run may also add
 * validated `def` rows to the existing derived source record (model-assisted
 * prose-definition discovery), never a new store or route; it writes no links
 * or titles and leaves no pending record behind (a temporary pending intent
 * binds the reader tools for the one turn), and its branch is archived when the
 * turn ends.
 *
 * @module dsh-pdf-workbench/note-task
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'

import { ensureBranchSession, sumSessionUsage, turnEndKind, turnEndMessage } from './base-session.js'
import { buildSourceRecord, PARSER_VERSION } from './chapter-source.js'
import { chapterSessionsStale, readChapterSessions } from './chapter-sessions.js'
import { chapterTextPath, readChapterText, textLayerDamagedOf, textQualityOf } from './chapter-text.js'
import {
  applyDefinitionDiscovery, definitionDiscoveryCacheKey, definitionDiscoveryPrompt, parseDefinitionDiscovery,
} from './definition-discovery.js'
import {
  buildNoteIndex, isNoteAddress, NOTE_FIELD_LIMIT, NOTE_TEXT_LIMIT, parseNoteJsonl, toNotebookCards,
  validateNoteCards, validateNotePatch,
} from './note-cards.js'
import { readNoteLog, writeNoteLog } from './note-log.js'
import { persistNoteFigureImages } from './note-figures.js'
import { effectiveSectionsOf, projectNoteMarkdown } from './note-projection.js'
import { auditOcrEmptyPages, loadOcrDurable, ocrAllowFor, ocrPaths, readOcrAllow, verifiedOcrAnchor } from './ocr.js'
import { maskIncompletePages } from './reading-units.js'
import { blockSignature, cardOf, readNotebook, replaceBlock, upsertCard, writeNotebook } from './stores/notebook.js'
import { readSource, writeSource } from './stores/source.js'
import { NOTE_CARD_BATCH_MAX, NOTE_CARD_TOOL_NAME } from './note-card-tool.js'

export { NOTE_CARD_BATCH_MAX, NOTE_CARD_TOOL_NAME }

/** One generation may run this long before it is failed and cancelled. */
export const NOTE_TASK_TIMEOUT_MS = 15 * 60 * 1000

/**
 * Reasoning effort the hidden note-generation branch and its definition
 * discovery turn ask for when the selected model advertises it. The earlier
 * low cap sped up copying, but missed definitional prose whose wording has no
 * label. Only this background task explicitly asks for `high`; visible chats
 * and the other note kinds keep the user's chosen effort.
 */
export const NOTE_TASK_REASONING_EFFORT = 'high'

/** Wall-clock ceiling of the independent high-reasoning definition discovery call. */
export const NOTE_DEFINITION_DISCOVERY_TIMEOUT_MS = 5 * 60 * 1000

/** Output-token budget of the one definition discovery call. */
export const NOTE_DEFINITION_DISCOVERY_MAX_TOKENS = 16 * 1024

/** Creating the branch (preset mount) may take this long at most. */
export const NOTE_TASK_SETUP_TIMEOUT_MS = 3 * 60 * 1000

/** How often the runner polls the session log for partial cards (the client polls at 1 s). */
export const NOTE_TASK_POLL_MS = 1000

/** Longest reasoning trace kept on the live task (the full log is not kept). */
const NOTE_PROCESS_THINKING_CHARS = 160_000

/** Most tool-call previews kept on the live process. */
const NOTE_PROCESS_TOOLS = 80

/** Which task owns each live hidden generation session. */
const noteSessionTasks = new Map()

/** How long a finished task stays readable from memory. */
export const NOTE_TASK_TTL_MS = 30 * 60 * 1000

/** Address lines sent to the model; longer chapters are listed only in part. */
export const NOTE_ADDRESS_LINES = 4000

/** Characters of the address index sent to the model. */
export const NOTE_ADDRESS_CHARS = 240_000

/**
 * Characters of one section's literal pages injected into a scan section task.
 * 2026-12-14: 16,000 was sized for the assumed 3–6-page section. Real sections
 * run much longer (c18 §1 = 23 pages / 39,947 chars, c19 s-6 = 85,263 chars):
 * the cut tail sent the model back to `pdf_text` for two more full reasoning
 * turns (91 s for c18 §1, and c19 §1 silently skipped the four addresses on
 * pages 11–15). 120,000 is the chapter-text injection ceiling; every section
 * recorded in the real library fits now, and a cut tail still says which pages
 * it left out and asks for pdf_text before any card is written.
 */
export const NOTE_SECTION_TEXT_CHARS = 120_000

/** Characters of the current notebook projection one absorb prompt carries. */
export const NOTE_ABSORB_NOTEBOOK_CHARS = 60_000

/**
 * Characters of the answer one `locate` request carries: the chat answer the
 * card is written from. It is the notebook store's own block-text cap, so a
 * longer answer could not be stored whole anyway; the route refuses one over
 * this before the task exists.
 */
export const NOTE_LOCATE_TEXT_CHARS = NOTE_TEXT_LIMIT

/**
 * Characters of the reader's own 「放到哪个条目」 phrase. It becomes the card's
 * `fields.question`, i.e. a label, not a paragraph.
 */
export const NOTE_LOCATE_HINT_CHARS = 200

/** Most missing addresses one coverage record lists; the count stays the real one. */
const NOTE_COVERAGE_MISSING = 40

/** Longest raw prompt kept in the support log. */
const NOTE_LOG_PROMPT_CHARS = 2 * 1024 * 1024

/** Longest raw model answer kept in the support log. */
const NOTE_LOG_OUTPUT_CHARS = 8 * 1024 * 1024

/**
 * Wall-clock deadline of the one short 「使用总结」 turn after a generation.
 * It is short on purpose: the summary reads only the task's metadata and the
 * product's structure statistics, never the chapter text or a card body.
 */
export const NOTE_USAGE_TIMEOUT_MS = 20 * 1000

/**
 * Longest usage summary kept in the log. The prompt asks for at most 3
 * sentences / 120 characters; this is only the backstop for a model that
 * ignores it.
 */
const NOTE_USAGE_CHARS = 1200

/** At most this many unmatched addresses ride into the summary prompt. */
const NOTE_USAGE_WARNINGS = 20

/**
 * How often the summary wait re-reads the session log until the turn it just
 * asked for exists. The turn appears right after `followup`; the delay is only
 * the log's own write latency.
 */
const NOTE_USAGE_START_POLL_MS = 100

/**
 * How long the one retry of the final summary-log read waits before asking
 * again. DSH may have created the summary session a moment before this read,
 * and a session that new can still lack a readable projection; the retry only
 * covers that transient miss, never a log that is genuinely unreadable.
 */
const NOTE_USAGE_READ_RETRY_MS = 300

/**
 * How long a started summary turn gets to report idle after its 20 s budget ran
 * out, before the session is archived and disposed anyway. A turn that started
 * is never disposed while it still runs; this only bounds a turn that ignores
 * the cancel.
 */
const NOTE_USAGE_SETTLE_MS = 3000

/**
 * How many summary turns in a row may fail before the breaker closes. A closed
 * breaker starts no session at all, so a broken model cannot be paid for once
 * per generation (2026-12-14, 片 E).
 */
const NOTE_USAGE_FAILURE_LIMIT = 2

/** How long a closed usage-summary breaker stays closed (30 minutes). */
const NOTE_USAGE_COOLDOWN_MS = 30 * 60 * 1000

/** The one warning a summary carries while the breaker is closed. */
const NOTE_USAGE_COOLING_MESSAGE = '使用总结连续失败，暂停 30 分钟'

/**
 * The OCR quality gate the spec fixed for scanned chapters: coverage ≥ 80%
 * and no page flagged for review. It is still the automatic bar; the reader
 * can override it for one chapter with the note page's explicit allow button
 * (2026-12-15), which is what lets a forever-truncated figure page stop being
 * a dead end without letting low-quality OCR through by default.
 */
const OCR_MIN_COVERAGE = 0.8

/**
 * The blocks a note generation may put in the notebook (2026-12-14).
 *
 * 推导 (`guide-derivation`) and 习题 (`exercise`) are retired: the reader got a
 * pile of 推导/解 callouts under every theorem and every exercise address, and
 * 习题 are supposed to live on their 「习题一」 product page, which the exercise
 * session writes. The validator still *parses* the two types (older notebooks and
 * an in-flight answer stay readable), but a generation drops them here.
 */
const NOTE_TASK_BLOCK_TYPES = new Set(['guide-card', 'guide-gap'])

/**
 * Live tasks by id, and the one live task per chapter. Module memory: never
 * written, gone on restart (the client then shows 「重新生成」).
 * @type {Map<string, object>}
 */
const tasks = new Map()

/**
 * Consecutive failed summary turns in this process, and the `Date.now()`
 * deadline of the closed breaker (`0` = open). Module memory only: a restart
 * opens the breaker again and neither value is ever written to disk.
 */
let usageFailureStreak = 0
let usageCooldownUntil = 0

/** `${library}|${book}|${code}` → the id of the chapter's waiting/running generate, absorb or locate task. */
const activeTasks = new Map()

/**
 * `${library}|${book}|${code}` → the ids of the chapter's live `answer` tasks.
 *
 * Two answer buttons at one address are two questions, so both may run at once
 * (and the same button at two addresses too). They append different block
 * types to the same cards, never rewrite the notebook; a generation, an absorb
 * or a locate still owns `activeTasks` alone and refuses while any answer runs.
 */
const activeAnswers = new Map()

/** `${library}|${book}|${code}` → the tail of that chapter's serialized answer writes. */
const answerWriteChains = new Map()

/** `${library}|${book}|${code}` → the promise of a start request still in its preflight. */
const startingTasks = new Map()

/**
 * The single-flight key of one chapter. The library scope is part of it: two
 * libraries may hold a book with the same id and code.
 * @param {object | null | undefined} library - the active library.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the key.
 */
function noteTaskKey(library, book, code) {
  const scope = library !== null && library !== undefined
    ? String(library.id ?? library.libraryDir ?? '')
    : ''
  return `${scope}|${book}|${code}`
}

/**
 * Remember one live answer task. Called again for the same task is harmless.
 * @param {string} key - the chapter's single-flight key.
 * @param {string} taskId - the registered answer task.
 * @returns {void}
 */
function addActiveAnswer(key, taskId) {
  const ids = activeAnswers.get(key)
  if (ids === undefined) activeAnswers.set(key, new Set([taskId]))
  else ids.add(taskId)
}

/**
 * Drop one answer task from the live set, pruning the chapter entry when empty.
 * @param {string} key - the chapter's single-flight key.
 * @param {string} taskId - the answer task to forget.
 * @returns {void}
 */
function removeActiveAnswer(key, taskId) {
  const ids = activeAnswers.get(key)
  if (ids === undefined) return
  ids.delete(taskId)
  if (ids.size === 0) activeAnswers.delete(key)
}

/**
 * Run one answer write after every earlier answer write of the chapter.
 *
 * Two answers finishing together each read the notebook and merge their block
 * into the copy they read; without this queue the second write would be based
 * on the copy from before the first and silently drop the other block. The
 * queue covers only the short read-merge-write tail of an answer run, not the
 * model turn. A failed write does not poison the chain for the next answer.
 * @param {string} key - the chapter's single-flight key.
 * @param {() => Promise<void>} run - the critical section.
 * @returns {Promise<void>} settles when this write (and any it waits for) is done.
 */
function withAnswerWrite(key, run) {
  const previous = answerWriteChains.get(key) ?? Promise.resolve()
  const current = previous.catch(() => {}).then(run)
  const tail = current.catch(() => {})
  answerWriteChains.set(key, tail)
  return current.finally(() => {
    if (answerWriteChains.get(key) === tail) answerWriteChains.delete(key)
  })
}

/**
 * Whether a value is a non-array object.
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, unknown>} true for records.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A short message from any thrown value.
 * @param {unknown} error - the thrown value.
 * @returns {string} the message.
 */
function messageOf(error) {
  const thrown = /** @type {{ message?: unknown }} */ (error)
  if (error !== null && error !== undefined && typeof thrown.message === 'string' && thrown.message !== '') {
    return thrown.message.slice(0, 2000)
  }
  return String(error).slice(0, 2000)
}

/**
 * An error carrying the stable code the task status reports.
 * @param {string} code - the machine code.
 * @param {string} message - the text a person reads.
 * @returns {Error} the error.
 */
function taskFailure(code, message) {
  return Object.assign(new Error(message), { code })
}

/**
 * A precondition refusal the route answers with a JSON fail envelope.
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - human-readable message.
 * @returns {{ ok: false, status: number, code: string, message: string }} the refusal.
 */
function refuse(status, code, message) {
  return { ok: false, status, code, message }
}

/**
 * How many `## 第 N 页` markers one text has.
 * @param {string | null} text - the chapter text.
 * @returns {number} the page count.
 */
function pageCountOf(text) {
  if (typeof text !== 'string') return 0
  return (text.match(/^## 第 /gmu) ?? []).length
}

/**
 * The PDF page span of one catalog chapter, or the text's page count.
 * @param {{ from?: number, to?: number }} chapter - the catalog row.
 * @param {string} text - the chosen chapter text.
 * @returns {number} a positive page count (0 when unknown).
 */
function pageSpanOf(chapter, text) {
  const from = Number(chapter !== null && typeof chapter === 'object' ? chapter.from : 0)
  const to = Number(chapter !== null && typeof chapter === 'object' ? chapter.to : 0)
  if (Number.isFinite(from) && Number.isFinite(to) && from > 0 && to >= from) {
    return Math.round(to - from + 1)
  }
  return pageCountOf(text)
}

/** One page marker (`## 第 N 页`), the shape both `text.md` and `ocr.md` write. */
const PAGE_MARKER = /^#{1,3}\s*第\s*(\d+)\s*页\s*$/u

/**
 * The key a section request may be written with: `s-1.2`, `§1.2` or `1.2`.
 * A section id normalizes to its printed number (`s-1.2` → `1.2`), so one
 * section can be named either way; an unnumbered id (`s-p3-1`) keeps its own
 * distinctive key.
 * @param {unknown} value - the body's `section`.
 * @returns {string} the comparison key, or '' when absent.
 */
function noteSectionKey(value) {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/^§\s*/u, '').replace(/^s-/iu, '').toLowerCase()
}

/**
 * The printed label of one section: `§1.2 映射`, or the title/id when it has no
 * number.
 * @param {object} section - the section descriptor.
 * @returns {string} the label.
 */
function sectionLabelOf(section) {
  const number = typeof section.number === 'string' ? section.number.trim() : ''
  const title = typeof section.title === 'string' ? section.title.trim() : ''
  if (number === '') return title === '' ? String(section.id ?? '') : title
  return title === '' ? `§${number}` : `§${number} ${title}`
}

/**
 * Find one section by its id (`s-1.2`) or printed number (`1.2`).
 *
 * The id wins (a section id is unique by construction); a number two sections
 * share is refused instead of guessed, because writing the wrong section
 * silently is worse than asking for the id. The section list itself is a
 * precondition the caller enforces: a section start never builds the index.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {unknown} wanted - the body's `section`.
 * @returns {{ ok: true, section: object } | { ok: false, status: number, code: string, message: string }} the section or the refusal.
 */
export function findNoteSection(source, wanted) {
  const index = buildNoteIndex(source)
  const key = noteSectionKey(wanted)
  if (key === '') {
    return refuse(422, 'bad-section', '按节生成需要在 section 里给出节的 id 或编号（如 s-1.2 或 1.2）')
  }
  const raw = typeof wanted === 'string' ? wanted.trim().toLowerCase() : ''
  const byId = index.sections.find(section => String(section.id ?? '').toLowerCase() === raw)
  if (byId !== undefined) return { ok: true, section: byId }
  const byNumber = index.sections.filter(section => {
    const number = typeof section.number === 'string' ? section.number : ''
    return number !== '' && noteSectionKey(number) === key
  })
  if (byNumber.length === 1) return { ok: true, section: byNumber[0] }
  if (byNumber.length > 1) {
    return refuse(422, 'bad-section', `§${key} 对应多节（${byNumber.map(section => section.id).join('、')}），请用节的 id 指定`)
  }
  return refuse(422, 'bad-section', `这一章没有 §${key} 这一节`)
}

/**
 * The page window one section owns: its own page through the page before the
 * next section, or the chapter's last page for the last section. The window is
 * never empty: two sections opening on one page both get that page (page
 * numbers cannot separate them, but feeding nothing would be worse).
 * @param {object[]} sections - the chapter's section rows, in document order.
 * @param {object} section - the resolved section.
 * @param {number} lastPage - the chapter's last page (1-based), 0 when unknown.
 * @returns {{ page: number, pageEnd: number }} the window.
 */
export function noteSectionRange(sections, section, lastPage) {
  const list = Array.isArray(sections) ? sections : []
  const from = Math.max(1, Math.round(Number(section.page)) || 1)
  const index = list.findIndex(item => item !== null && typeof item === 'object' && item.id === section.id)
  const next = index >= 0 && index + 1 < list.length ? list[index + 1] : null
  const chapterEnd = Math.max(from, Math.round(Number(lastPage)) || 0)
  const nextPage = next !== null && next !== undefined ? Math.round(Number(next.page)) : 0
  let pageEnd = next === null
    ? chapterEnd
    : nextPage > 0 ? nextPage - 1 : from
  if (pageEnd < from) pageEnd = from
  return { page: from, pageEnd }
}

/**
 * Slice one chapter text down to a page window, page markers included.
 *
 * `text.md` and `ocr.md` both mark pages as `## 第 N 页`; the section text
 * handed to the guide branch is built from the same markers so the model sees
 * exactly the pages it was asked about. Text before the first marker belongs to
 * page 1 and is kept only when the window starts there. A text without markers
 * cannot be sliced and is returned whole (`marked: false`), so the caller can
 * fall back instead of feeding nothing.
 * @param {string | null} text - the chosen chapter text.
 * @param {number} fromPage - first page (inclusive).
 * @param {number} toPage - last page (inclusive).
 * @returns {{ text: string, marked: boolean, from: number, to: number }} the slice.
 */
export function sliceChapterTextByPages(text, fromPage, toPage) {
  const source = typeof text === 'string' ? text : ''
  const from = Math.max(1, Math.round(Number(fromPage)) || 1)
  const to = Math.max(from, Math.round(Number(toPage)) || from)
  const lines = source.split(/\r?\n/u)
  let marked = false
  let current = 0
  const kept = []
  for (const line of lines) {
    const match = PAGE_MARKER.exec(line.trim())
    if (match !== null) {
      marked = true
      current = Number(match[1])
      if (current >= from && current <= to) kept.push(line)
      continue
    }
    if (current === 0) {
      if (from <= 1) kept.push(line)
      continue
    }
    if (current >= from && current <= to) kept.push(line)
  }
  if (!marked) return { text: source, marked: false, from, to }
  return { text: kept.join('\n').trim(), marked: true, from, to }
}

/**
 * Slice one section's page window out of a chapter text, capped at `limit`
 * characters on a page boundary.
 *
 * A scan section's pages are injected as literal text, so they are never cut
 * mid-sentence: whole pages are kept in order until the next page would pass
 * the budget, and the result names the pages left out. It returns null when the
 * text has no page markers, when the window holds no body, or when even its
 * first page alone passes the budget — the caller then falls back to `pdf_text`
 * instead of injecting half a page.
 * @param {string} text - a chapter text (`## 第 N 页` markers).
 * @param {number} fromPage - first page (inclusive).
 * @param {number} toPage - last page (inclusive).
 * @param {number} [limit] - character budget.
 * @returns {{ text: string, from: number, to: number, keptTo: number, omittedFrom: number, omittedTo: number } | null} the slice.
 */
export function sectionPageText(text, fromPage, toPage, limit = NOTE_SECTION_TEXT_CHARS) {
  const source = typeof text === 'string' ? text : ''
  const from = Math.max(1, Math.round(Number(fromPage)) || 1)
  const to = Math.max(from, Math.round(Number(toPage)) || from)
  const budget = Number.isFinite(limit) && limit > 0 ? Math.round(limit) : NOTE_SECTION_TEXT_CHARS
  /** @type {Map<number, string[]>} */
  const pageLines = new Map()
  let marked = false
  let current = 0
  for (const line of source.split(/\r?\n/u)) {
    const match = PAGE_MARKER.exec(line.trim())
    if (match !== null) {
      marked = true
      current = Number(match[1])
      const pageBody = pageLines.get(current)
      if (pageBody === undefined) pageLines.set(current, [line])
      else pageBody.push(line)
      continue
    }
    // Text before the first marker belongs to page 1 (`formatChapterText`
    // writes no preamble, but a hand-written text.md may).
    const page = current === 0 ? 1 : current
    const preamble = pageLines.get(page)
    if (preamble === undefined) pageLines.set(page, [line])
    else preamble.push(line)
  }
  if (!marked) return null
  const kept = []
  let chars = 0
  let keptTo = 0
  let omittedFrom = 0
  for (let page = from; page <= to; page += 1) {
    const lines = pageLines.get(page)
    if (lines === undefined) continue
    const body = lines.join('\n').trim()
    if (body === '') continue
    if (chars === 0 && body.length > budget) return null
    if (chars > 0 && chars + body.length + 2 > budget) {
      omittedFrom = page
      break
    }
    kept.push(body)
    chars += body.length + 2
    keptTo = page
  }
  if (kept.length === 0) return null
  let omittedTo = omittedFrom
  if (omittedFrom > 0) {
    for (let page = omittedFrom + 1; page <= to; page += 1) {
      const lines = pageLines.get(page)
      if (lines !== undefined && lines.join('\n').trim() !== '') omittedTo = page
    }
  }
  return { text: kept.join('\n\n'), from, to, keptTo, omittedFrom, omittedTo }
}

/**
 * The hidden-section block that carries one section's literal pages after a
 * scan's quick-browse map.
 * @param {{ text: string, from: number, to: number, omittedFrom: number, omittedTo: number }} section - a {@link sectionPageText} slice.
 * @returns {string} the block.
 */
export function scanSectionBlock(section) {
  const from = Math.max(1, Math.round(Number(section.from)) || 1)
  const to = Math.max(from, Math.round(Number(section.to)) || from)
  const omittedFrom = Math.round(Number(section.omittedFrom)) || 0
  const omittedTo = Math.max(omittedFrom, Math.round(Number(section.omittedTo)) || omittedFrom)
  const lines = [
    `本节原文（第 ${from}–${to} 页），逐字引用即可：`,
    typeof section.text === 'string' ? section.text : '',
  ]
  if (omittedFrom > 0) {
    lines.push(`（本节后几页未给出：第 ${omittedFrom}–${omittedTo} 页；这几页确实是本节内容时再用 pdf_text 读。）`)
  }
  return lines.join('\n')
}

/** A page body that says nothing: the extractor's scan marker or an empty OCR page. */
const EMPTY_PAGE_TEXT = /（本页无文本[^）]*）/gu

/**
 * Whether a slice is nothing but page headers and 「本页无文本」 placeholders.
 * @param {string} text - a {@link sectionPageText} slice.
 * @returns {boolean} true when there is no prose to inject.
 */
function isEmptyPageSlice(text) {
  const body = String(text)
    .replace(/^#{1,3}\s*第\s*\d+\s*页\s*$/gmu, '')
    .replace(EMPTY_PAGE_TEXT, '')
    .trim()
  return body === ''
}

/**
 * One scan section's literal pages for the branch's hidden section.
 *
 * On a scan the chosen text is the only usable one: `text.md` is the native
 * layer, i.e. exactly the unusable layer that made the chapter a scan (its
 * pages read 「本页无文本，可能是扫描页」), while `chosen.text` is the OCR view
 * the task already parsed. `readChapterText` is tried next for a text.md that
 * does carry the pages; a slice of placeholders is rejected like a missing one.
 *
 * Never throws: a miss is the caller's signal to keep the `pdf_text` fallback.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ text: string }} chosen - the text `chooseNoteText` picked.
 * @param {{ page: number, pageEnd: number }} target - the section page window.
 * @returns {Promise<object | null>} the slice, or null.
 */
async function readSectionScanText(libraryDir, book, code, chosen, target) {
  const first = sectionPageText(chosen.text, target.page, target.pageEnd)
  if (first !== null && !isEmptyPageSlice(first.text)) return first
  const native = await readChapterText(libraryDir, book, code).catch(() => null)
  if (typeof native !== 'string' || native.trim() === '') return null
  const second = sectionPageText(native, target.page, target.pageEnd)
  if (second === null || isEmptyPageSlice(second.text)) return null
  return second
}

/**
 * Every address one section owns: the section card itself plus every theorem,
 * proof or step whose start page falls inside the section's window. A card on
 * another page belongs to another section and must not be written by this run.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {object} section - the resolved section descriptor.
 * @param {{ page: number, pageEnd: number }} range - the section's page window.
 * @returns {Set<string>} the addresses.
 */
export function noteSectionAddresses(source, section, range) {
  const index = buildNoteIndex(source)
  const addresses = new Set()
  const id = section !== null && typeof section === 'object' && typeof section.id === 'string' ? section.id : ''
  if (id !== '' && index.byAddress.has(id)) addresses.add(id)
  const from = Math.max(1, Math.round(Number(range.page)) || 1)
  const to = Math.max(from, Math.round(Number(range.pageEnd)) || from)
  for (const [address, entry] of index.byAddress) {
    if (entry.family === 'section') continue
    const page = Number(entry.page)
    if (Number.isFinite(page) && page >= from && page <= to) addresses.add(address)
  }
  return addresses
}

/**
 * Read a chapter's OCR sidecar and Markdown, if both are present.
 *
 * `qualityOk` is the clean-OCR verdict (coverage ≥ 80%, no page flagged for
 * review). `accepted` is the reader's explicit decision to use this OCR anyway
 * (`ocr-allow.json`, 2026-12-15) — the override button on the blocked note
 * page writes it. Either opens the gate; nothing else does. The sidecar's PDF
 * identity is *not* re-checked, mirroring `existingChapterSource`; a stale
 * sidecar is a known P4b gap.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ markdown: string, mtimeMs: number, qualityOk: boolean, accepted: boolean, coverage: number, needsReview: number[] } | null>} the OCR files.
 */
async function readOcrCandidate(libraryDir, book, code, vault = null, source = '') {
  const paths = ocrPaths(libraryDir, book, code)
  let sidecar = null
  let mtimeMs = 0
  try {
    sidecar = JSON.parse(await readFile(paths.json, 'utf8'))
  } catch {
    sidecar = null
  }
  if (isRecord(sidecar)) {
    const info = await stat(paths.markdown).catch(() => null)
    if (info !== null && info.isFile() && info.size > 0) {
      mtimeMs = Math.round(info.mtimeMs)
    } else {
      sidecar = null
    }
  }
  let markdown = sidecar === null ? null : await readFile(paths.markdown, 'utf8').catch(() => null)
  if ((sidecar === null || typeof markdown !== 'string' || markdown.trim() === '')
    && vault !== null && source !== '') {
    const info = await stat(source).catch(() => null)
    if (info !== null && info.isFile()) {
      const durable = await loadOcrDurable(vault, libraryDir, book, code, source, { size: info.size, mtimeMs: Math.round(info.mtimeMs) })
      if (durable.existing !== null) {
        sidecar = durable.existing.sidecar
        markdown = durable.existing.markdown
        mtimeMs = Math.round(info.mtimeMs)
      }
    }
  }
  if (!isRecord(sidecar)) return null
  if (typeof markdown !== 'string' || markdown.trim() === '') return null
  // Cached OCR is read directly here for speed; audit its zero-text pages once
  // so a recogniser that returned empty on a real content page cannot slip
  // past the note/exercise quality gate as a "clean" result.
  sidecar = await auditOcrEmptyPages(vault, source, sidecar)
  const quality = isRecord(sidecar.quality) ? sidecar.quality : {}
  const coverage = Number(quality.coverage)
  const needsReview = Array.isArray(quality.needsReview)
    ? quality.needsReview.filter(page => Number.isFinite(Number(page)))
    : []
  const qualityOk = quality.text === 'ocr'
    && Number.isFinite(coverage)
    && coverage >= OCR_MIN_COVERAGE
    && needsReview.length === 0
  const accept = await readOcrAllow(libraryDir, book, code)
  const accepted = accept !== null && ocrAllowFor(accept, sidecar)
  return {
    markdown,
    mtimeMs,
    qualityOk,
    accepted,
    coverage: Number.isFinite(coverage) ? coverage : 0,
    needsReview,
  }
}

/**
 * Decide which existing text is this chapter's note source.
 *
 * The native `text.md` layer decides whether the chapter is a scan
 * (`textQualityOf`); a scanned chapter needs an OCR sidecar that passes the
 * quality gate, because there is no usable text layer to address cards against.
 * The reader can override that gate for one chapter through the note page's
 * explicit allow button (2026-12-15): `readOcrCandidate` then reports
 * `accepted` and the same OCR text is used. Nothing is relaxed automatically —
 * a page the recogniser never finishes still blocks until the reader decides.
 * A usable text layer may still prefer the OCR view when the clean gate passes
 * (P4b does the same); without OCR it falls back to the text layer.
 *
 * This is the only place that decides; the task and the preview route share it.
 * It never runs OCR, never runs the extractor and never writes.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ ok: true, provider: 'text' | 'ocr', text: string, quality: 'ok' | 'low', mtimeMs: number, scan: boolean, needsReview?: number[] } | { ok: false, status: number, code: string, message: string }>} the choice or the refusal.
 */
async function chooseNoteText(libraryDir, book, code, vault = null, source = '') {
  const textPath = chapterTextPath(libraryDir, book, code)
  const textInfo = await stat(textPath).catch(() => null)
  let text = null
  if (textInfo !== null && textInfo.isFile() && textInfo.size > 0) {
    const raw = await readFile(textPath, 'utf8').catch(() => null)
    if (typeof raw === 'string' && raw.trim() !== '') text = raw
  }
  const ocr = await readOcrCandidate(libraryDir, book, code, vault, source)
  const textQuality = text === null ? 'low' : textQualityOf(text, pageCountOf(text))
  const scan = textQuality === 'low'
  const ocrUsable = ocr !== null && (ocr.qualityOk || ocr.accepted)
  if (text === null && ocr === null) {
    return refuse(409, 'no-source', '这一章还没有可用的文本源：先提取章节文本或完成 OCR')
  }
  if (scan && !ocrUsable) {
    return refuse(409, 'no-ocr', text !== null && textLayerDamagedOf(text)
      ? '这一章的原生文字层已损坏，直接读出的是乱码而非正文；需要先完成 OCR，且识别质量可用（覆盖率 ≥80% 且没有待复核页）'
      : '这是扫描章：需要先完成 OCR，且识别质量可用（覆盖率 ≥80% 且没有待复核页）')
  }
  if (ocrUsable && ocr !== null) {
    return { ok: true, provider: 'ocr', text: ocr.markdown, quality: 'ok', mtimeMs: ocr.mtimeMs, scan, needsReview: ocr.needsReview }
  }
  if (text === null || textInfo === null) {
    // Unreachable: the refusals above cover every case without a usable text
    // layer. Stated anyway so the returned provider and the declared mtime are
    // tied to the text layer they come from.
    return refuse(409, 'no-source', '这一章还没有可用的文本源：先提取章节文本或完成 OCR')
  }
  return { ok: true, provider: 'text', text, quality: textQuality, mtimeMs: Math.round(textInfo.mtimeMs), scan }
}

/**
 * Build the `ChapterSource` a task should parse, reusing P4b's stored record
 * when it is still the same provider for the same file, otherwise writing a
 * fresh one (it is derived data, exactly like `GET chapter-source` writes).
 * @param {{ library: object, book: string, code: string, chosen: object, chapter: object, pdf: { size: number, mtimeMs: number } }} input - the chapter and its chosen text.
 * @returns {Promise<{ ok: true, source: object } | { ok: false, status: number, code: string, message: string }>} the source.
 */
async function ensureTaskSource(input) {
  const { library, book, code, chosen, chapter, pdf } = input
  const stored = await readSource(library, book, code)
  if (stored !== null
    && stored.provider === chosen.provider
    // A record an older parser wrote describes a different address space (the
    // section index rules changed in v4), so it is rebuilt instead of reused.
    && stored.parserVersion === PARSER_VERSION
    && stored.updatedAt >= Math.floor(chosen.mtimeMs)) {
    return { ok: true, source: stored }
  }
  const record = buildSourceRecord({
    book,
    code,
    text: chosen.text,
    provider: chosen.provider,
    quality: chosen.provider === 'ocr' ? 'ok' : chosen.quality,
    pdf: { size: pdf.size, mtimeMs: pdf.mtimeMs, pages: pageSpanOf(chapter, chosen.text) },
  })
  try {
    const source = await writeSource(library, book, code, record)
    return { ok: true, source }
  } catch (error) {
    return refuse(500, 'source-failed', `章节地址解析没有写入：${messageOf(error)}`)
  }
}

/**
 * Read a notebook-ready `ChapterSource` for the preview route without writing
 * anything: the stored record when present, otherwise the same record built in
 * memory from the existing text. 「只渲不写」 must stay true even when P4b has
 * not run yet.
 *
 * N3's absorb task reuses this: it needs the same address space and the same
 * chosen text, and the extra `chosen` return value saves it a second read of
 * the chapter/OCR files. Existing callers ignore it.
 * @param {{ library: object, book: string, code: string }} input - the chapter.
 * @returns {Promise<{ ok: true, source: object, chosen: object } | { ok: false, status: number, code: string, message: string }>} the source or the refusal.
 */
export async function readNotePreviewSource(input) {
  const { library, book, code } = input
  const vault = input.vault ?? null
  const pdfSource = typeof input.source === 'string' && input.source !== ''
    ? input.source
    : typeof input.chapterPdf === 'function'
      ? await input.chapterPdf(library, book, code).catch(() => null)
      : ''
  const chosen = await chooseNoteText(library.libraryDir, book, code, vault, typeof pdfSource === 'string' ? pdfSource : '')
  if (chosen.ok !== true) return chosen
  const stored = await readSource(library, book, code)
  // Use a stored record only when it describes the same provider and is at
  // least as new as the file, exactly like the task's source reuse. A record
  // P4b built from a low-quality OCR (before N2's gate existed) must not
  // validate cards that the task generated against the text layer.
  const fresh = stored !== null
    && stored.provider === chosen.provider
    // Same rule as the task's reuse: a record from an older parser describes a
    // different section index and must not be projected.
    && stored.parserVersion === PARSER_VERSION
    && stored.updatedAt >= Math.floor(chosen.mtimeMs)
    && buildNoteIndex(stored).byAddress.size > 0
  const source = fresh
    ? stored
    : buildSourceRecord({
      book,
      code,
      text: chosen.text,
      provider: chosen.provider,
      quality: chosen.provider === 'ocr' ? 'ok' : chosen.quality,
      pdf: null,
    })
  if (buildNoteIndex(source).byAddress.size === 0) {
    return refuse(409, 'no-text', '这一章没有可记笔记的地址（没有节/定理），不能生成或预览笔记卡片')
  }
  return { ok: true, source, chosen }
}

/**
 * Describe the first few card-contract errors in one line.
 * @param {Array<{ line?: number, code?: string, message?: string }>} errors - validation errors.
 * @returns {string} the description.
 */
export function describeNoteCardErrors(errors) {
  const list = Array.isArray(errors) ? errors : []
  const parts = list.slice(0, 3).map(error => {
    const line = Number(error !== null && typeof error === 'object' ? error.line : 0)
    const message = String(error !== null && typeof error === 'object' && error.message !== undefined ? error.message : '卡片不合法')
    return line > 0 ? `第 ${line} 行：${message}` : message
  })
  if (list.length > 3) parts.push(`另有 ${list.length - 3} 处错误`)
  return parts.join('；')
}

/**
 * One address line for the model's index: `address | kind | printed title | page`.
 *
 * The second column is the notebook kind (`exercise`, `definition`, …), never
 * the address family (`theorem`): `thm-exr-6` belongs to the theorem family but
 * must be written as an exercise, and the old family column made the model read
 * it as a theorem skeleton. An exercise row appends the one instruction that
 * differs for it: it gets no `guide-card` (the 习题一 page carries the
 * statement), only a derivation of how to solve it.
 * @param {string} address - the P4 address.
 * @param {object} entry - its `buildNoteIndex` entry.
 * @returns {string} the line.
 */
function addressLine(address, entry) {
  const title = String(entry.title ?? '').replace(/\s+/gu, ' ').slice(0, 240)
  const page = Number(entry.page) > 0 ? `p.${Math.round(Number(entry.page))}` : ''
  // A slide/handout point row is a theorem-family record with kind `point`,
  // but its index kind is `guide` (it owns a free-form 要点 card, not a
  // theorem card). Show the real row type so the model can tell them apart.
  const kind = entry.family === 'theorem' && entry.record?.kind === 'point' ? 'point' : entry.kind
  return `${address} | ${kind} | ${title} | ${page}`
}

/**
 * The user turn that asks for one chapter's cards.
 *
 * The chapter's own text rides in the branch's hidden system section (or its
 * quick-browse map on a scan), so this prompt carries only the output contract
 * and the address index the model may cite. Sending the chapter twice would
 * double the input cost and make two copies disagree.
 * A section-scoped turn (`input.section`) uses the same contract: only that
 * section's address index is listed and the prompt says which page window it
 * owns, because the branch's hidden section carries only those pages. On a scan
 * `sectionText` says whether those pages were actually injected there, so the
 * prompt can drop the `pdf_text` instruction that would otherwise burn turns.
 * @param {{ source: object, bookTitle: string, chapterTitle: string, scan: boolean,
 *   section?: { id: string, number: string, title: string, page: number, pageEnd: number } | null,
 *   sectionText?: boolean, sectionMissing?: { from: number, to: number } | null,
 *   only?: string[], done?: string[], existing?: string[] }} input - the chapter, optional section,
 *   optional `only` addresses, the addresses already in this run's draft, and the
 *   addresses whose stored card is left untouched by 「填入空卡片」.
 * @returns {{ prompt: string, addresses: number, listed: number }} the prompt and index sizes.
 */
export function noteTaskPrompt(input) {
  const index = buildNoteIndex(input.source)
  const section = isRecord(input.section) ? /** @type {Record<string, unknown>} */ (input.section) : null
  // 「只补缺的地址」: when the caller named the addresses it wants, the index
  // lists only those and the prompt says so at the top. An empty list means
  // "no restriction", exactly like an absent one.
  const only = Array.isArray(input.only) && input.only.length > 0 ? new Set(input.only) : null
  const done = new Set((Array.isArray(input.done) ? input.done : [])
    .filter(address => typeof address === 'string' && address !== ''))
  const existing = new Set((Array.isArray(input.existing) ? input.existing : [])
    .filter(address => typeof address === 'string' && address !== ''))
  const allowed = section === null
    ? null
    : noteSectionAddresses(input.source, section, {
      page: Number(section.page),
      pageEnd: Number(section.pageEnd),
    })
  /** @type {[string, object][]} */
  const entries = []
  for (const [address, entry] of index.byAddress) {
    if (allowed !== null && !allowed.has(address)) continue
    if (only !== null && !only.has(address)) continue
    if (done.has(address)) continue
    if (existing.has(address)) continue
    // 2026-12-14: an exercise address gets no card at all. 习题 live on their
    // 「习题一」 product page, which the exercise session generates; the note task
    // used to list them and ask for a 解题思路 derivation, which the reader saw
    // as a pile of 推导/解 callouts.
    if (entry.kind === 'exercise') continue
    entries.push([address, entry])
  }
  const lines = []
  let chars = 0
  for (const [address, entry] of entries) {
    const line = addressLine(address, entry)
    if (lines.length >= NOTE_ADDRESS_LINES || chars + line.length + 1 > NOTE_ADDRESS_CHARS) break
    lines.push(line)
    chars += line.length + 1
  }
  const pointAddresses = entries.filter(([address]) => address.startsWith('point-')).map(([address]) => address)
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const label = section === null ? '' : sectionLabelOf(section)
  const fromPage = section === null ? 0 : Math.max(1, Math.round(Number(section.page)) || 1)
  const toPage = section === null ? 0 : Math.max(fromPage, Math.round(Number(section.pageEnd)) || fromPage)
  const pages = section === null ? '' : `第 ${fromPage}–${toPage} 页`
  // 2026-12-14: the injected slice was cut at the budget and these pages were
  // left out. The prompt must not claim 「本节原文已给出，不要再用 pdf_text」
  // then — that contradiction made the model spend a reasoning turn on it.
  const missingFrom = input.sectionMissing === null || input.sectionMissing === undefined
    ? 0
    : Math.max(fromPage, Math.round(Number(input.sectionMissing.from)) || fromPage)
  const missingTo = input.sectionMissing === null || input.sectionMissing === undefined
    ? 0
    : Math.max(missingFrom, Math.round(Number(input.sectionMissing.to)) || missingFrom)
  // An `only` list may still name an address this fill run keeps; those kept
  // addresses and their content must stay out of the prompt entirely.
  const onlyLabel = only === null ? null : [...only].filter(address => !existing.has(address))
  const head = [
    ...(onlyLabel === null || onlyLabel.length === 0
      ? []
      : [`本次只补这些地址：${onlyLabel.join('、')}；其它地址一个都不要写。`]),
    ...(done.size === 0 ? [] : [`这些地址的卡片已经收下，不要重写：${[...done].join('、')}。只处理下面索引里剩余的地址。`]),
    // 「填入空卡片」的已有卡地址不进地址索引（下面的 `existing` 过滤）；也不在
    // 提示里逐个点名——它们的地址和正文都不该再占模型的注意力。
    '你在为一章数学书生成笔记卡片。使用 note_cards_put 工具分批提交：每次 1–8 张，参数形状是 {"cards":[{"address":"...","blocks":[...]}]}。不要等最后再输出整批 JSONL，也不要在最终正文重复已提交的卡片，不要写文件或 Markdown 围栏。',
    'Host 会立即校验并保留通过的部分，然后告诉你还剩哪些地址。被退回的只修那一张；已收下的不要重交。把所有要写的卡片提交完，再用一两句话说明结束。',
    '只使用 note_cards_put 提交卡片；需要原文时只使用本会话已注入的原文，或已提供的 pdf_text / pdf_page。不要调用 cua_run_code、终端、文件写入、联网或子代理工具；如果需要的读取工具不在你的工具列表里，立即停止并说明缺少哪个工具，不要自行寻找替代工具。',
    'address 必须从下面的地址索引原样复制；索引里没有的地址一律不要用（未知地址会被退回）。',
    '地址必须逐字复制；proof/step 地址本身已包含 thm-/lem-/cor- 段（例：`proof-thm-thm-2.3.2`），不要删掉任何一段；不确定就少写。',
    ...(section === null ? [] : [`只生成 ${label}（${pages}）的笔记卡片；其它节不要写，下面的地址索引只列本节。`]),
    '',
    ...(pointAddresses.length === 0 ? [] : [
      `本节索引里有 ${pointAddresses.length} 个 point-… 地址（kind 记作 point）：它们是幻灯片/讲义按页分组的『要点卡』，不是定理、定义或例。每个 point 地址都必须写一张 guide-card：fields.name 是 4–12 字小标题；text 按该组页码范围，把概念、结论、推导步骤、条件、公式与数值按原文顺序写成逐条要点（可去掉重复句，不能只剩一句结论）。这一类正文没有别的地方可写，不要跳过任何 point 地址。`,
      '要点卡示例：{"address":"point-…","blocks":[{"type":"guide-card","fields":{"name":"导体的静电平衡"},"text":"- …\\n- …"}]}',
    ]),
    ...(pointAddresses.length === 0 ? [] : ['']),
    'blocks 类型（只用下面两种：guide-card 与 guide-gap；不要输出 qa、guide-derivation、exercise）：',
'- guide-card：theorem（定理/引理/推论/命题/公理）与 definition（定义）只写两样：name 字段是 4–8 字短名（如「素域」「多项式环的泛性」），目录和卡片标题都用它，不要起「关于……的定理」这类空名；text 字段逐字抄书上原文——从正文抄起，不要「定理 2.3.1」这类编号题头，不解释、不缩写、不补话，原文有几个自然段就分几段（段间写 \\n，工具参数里的 text 仍是单个字符串，不能真换行；a) b) c) 等并列条件/步骤也逐项单独成行，每项之间同样写 \\n），把关键处（条件、结论、定义中的术语）用 **…** 加粗。尤其：若一个定义/定理正文的后续自然段继续给出命名、约定或定义说明（无论用什么措辞，例如「如果…就称…为…」「称…为…」「…叫作…」），它们都属于同一地址的原文，必须完整抄入本卡的 text，不能只抄第一句或编号后的第一段，也不能截断——这是定义说明最常见的一类漏抄。这两类不再写 condition/conclusion/trigger/example。example（例）的 guide-card 只写两样：name（4–8 字，概括这个例子——点出它的关键结论或现象，如「迭代在 0 与 x² 间振荡」；不要用定理的名字，也不要写「关于……的例子」）与 example（一句话，≤200 字，中文按字计、$…$ 或 $$…$$ 里的公式不计；只写这条定理的哪一条/哪个条件、用在哪一步、于是得到什么，可以带 1–2 个关键式子，不要复述题面、不要写计算过程、不要写「于是这个例子说明了…」这类空话）。例子的 guide-card 不要写 text、不要抄原文——原文在页面上本来就有；不写 condition/conclusion/trigger。正例：把 $A$ 列满秩代进定理的「$A^TA$ 正定」条件，因此最小二乘解唯一。反例（不接受）：写「这三个数分别是这些多项式的根，于是这三个扩张都是单代数扩张」——只复述了例子，没说定理的哪一步被用上。习题地址不写 guide-card（习题由「习题一」「习题二」这类产物页承担）。这一节地址索引里的**每一个**定理/定义/例子地址都要写一张卡；原文读不全时写 name + 你能确认的一句话，不要整条跳过（漏掉的地址会在页面上留『待写』并计入覆盖报告）。笔记只收定义、定理、例子；书上的背景、历史、前言式叙述（这门学科为什么要研究它、本章如何安排之类）一律不要写进任何卡片——这类内容由答疑去讲，用户要求时才由「收入笔记」落成问答卡，且不超过 300 字、讲故事式、形象简明。',
    '- guide-gap：一条还没弄懂的缺口。用 text；一条一块，不要合并成一长段。',
    '',
    '数学写法（所有块都要遵守）：',
    '公式一律用 `$…$`（行内）或独占一行的 `$$…$$`（独立式子）；禁止 `\\(...\\)` / `\\[...\\]`，也禁止裸写 Ind_H^G、t^{-1}st、H ≤ G、C[G] ⊗_{C[H]} W 这类式子（那样只会当普通文字，渲染不出公式）。',
    '同一句/同一段里的公式只能用单个 `$…$`，不要把 `$$…$$` 夹在句子中间；`$$…$$` 前后必须是换行、独占一行，才是独立式子；不得输出裸 `$` 或未配对的 `$$`。',
    '反例（不接受）：`用 $T_{t_0}$ 表示平移算子：$$(T_{t_0} f)(t) := f(t - t_0).$$ 如果等式 $$A(T_{t_0} f) = T_{t_0}(Af)$$ 对于定义域中的任何 $f$ 都成立`——`$$…$$` 夹在中文句子中间只会渲染成残留的 `$…$`。正例：句内写 `平移算子 $T_{t_0}$ 满足…`，或让 `$$…$$` 独占一行：`$$A(T_{t_0} f) = T_{t_0}(Af)$$`。',
    '正例：`$\\operatorname{Ind}_H^G f(s)=\\frac1h\\sum_{t\\in G}f(t^{-1}st)$`；独立式子单独一行：`$$H \\le G$$`。提交工具参数时 LaTeX 的反斜杠按 JSON 规则转义，如 \\frac 写成 \\\\frac。正文里要引号时用「」或『』，不要写 ASCII 双引号（它必须转义成 \\" 才不会把这一行 JSON 弄坏）。',
    '中文说明与公式混排时，只把公式放进 $…$，不要把整句包进公式；guide-card 的 name/text（定理/定义）与 name/example（例）、guide-gap 的 text 都按这个写法。',
    '并列条件/步骤的分段：原文的 `a)` `b)` `c)`、`(i)(ii)(iii)`、`1)` `2)` `3)`、`（a）` `（b）` 每一项必须单独起一行（JSON 字符串里用 \\n 分隔），禁止把 a) b) 挤在同一句/同一行里；`**如果**`、`**则**` 等引导词也各自独立成行（如 `**如果**` 一行、`a) …` 一行、`b) …` 一行、`**则** …` 一行），不要和条件或结论挤在一行/同一句。',
    '',
    '不要输出 qa 块（答疑由另一条流程写入），也不要输出推导与习题块（2026-12-14：推导已取消，习题只在「习题一」这类产物页里由习题会话生成）；不要输出 title/page/id/kind/createdAt/source，这些由程序填写。',
    '限制：全章最多 2000 张卡；每张卡 1–4 块；每块 text ≤20000 字；fields 里每个字段（含 name）≤8000 字。',
    '只写有把握的地址；宁可少写，不要编造。按地址索引顺序输出。',
    '',
    `本章：${title === '' ? input.source.code ?? '' : title}`,
    section !== null
      ? input.scan === true
        ? input.sectionText === true
          ? missingFrom === 0
            ? `${label}是扫描件：章节地图和本节原文（${pages}）都在系统说明里，本节原文已给出，逐字引用即可；不要再用 pdf_text。地址索引仍是唯一可用的 address。`
            : `${label}是扫描件：章节地图和本节原文的前段在系统说明里，但第 ${missingFrom}–${missingTo} 页还没有给出。先用 pdf_text 一次性把这些页读完（每次最多 8 页），再开始写卡片，不要凭猜测补写没给出的页。地址索引仍是唯一可用的 address。`
          : `${label}是扫描件：章节地图在系统说明里；需要正文时用 pdf_text 读 ${pages}，地址索引仍是唯一可用的 address。`
        : `${label}的原文（${pages}）在系统说明里，只看这些页并按地址索引作答；其它节不在上下文里。`
      : input.scan === true
        ? '本章是扫描件：章节地图在系统说明里；需要正文时用 pdf_text 按页读，地址索引仍是唯一可用的 address。'
        : '本章全文在系统说明里，直接依据它和地址索引作答。',
    '',
    `${section === null ? '地址索引' : '本节地址索引'}（address | kind | 印刷标题 | 页；共 ${entries.length} 个，下面列出 ${lines.length} 个）：`,
    ...lines,
  ]
  return { prompt: head.join('\n'), addresses: entries.length, listed: lines.length }
}

/**
 * The user turn that asks for one answer card to be absorbed into the notebook.
 *
 * The answer card and the current notebook projection are the whole input: one
 * short note turn, no chapter text in the prompt (the hidden section already
 * carries it). The model must answer with one card at the requested address,
 * using qa blocks only.
 * @param {{ address: string, card: object, notebookMarkdown: string, bookTitle?: string, chapterTitle?: string }} input - the card and the notebook.
 * @returns {{ prompt: string, truncated: boolean }} the prompt and whether the notebook projection was cut.
 */
export function absorbTaskPrompt(input) {
  const address = typeof input.address === 'string' ? input.address : ''
  const card = input.card !== null && typeof input.card === 'object' ? input.card : { address, blocks: [] }
  const rawNotebook = typeof input.notebookMarkdown === 'string' ? input.notebookMarkdown.trim() : ''
  const truncated = rawNotebook.length > NOTE_ABSORB_NOTEBOOK_CHARS
  const notebook = rawNotebook === ''
    ? '（这一章还没有其它笔记）'
    : rawNotebook.slice(0, NOTE_ABSORB_NOTEBOOK_CHARS)
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const head = [
    '你在把一张答疑卡收入本章的笔记：像做笔记一样，短、抓重点，不是转述全文。只输出一张卡的 JSON（一行），不要解释，不要 Markdown 围栏，不要写文件。',
    '格式：{"address":"…","blocks":[…]}; address 必须原样使用下面给定的地址。',
    '只输出一个 qa 块，fields 只用 question（把这条答疑的问题写成一句疑问句，≤20 字，以「？」结尾，不写「问题：」前缀）、stuck（一句话说明问题在哪，≤30 字）、answer（一句话提炼最关键的东西，≤80 字；保留回答里的具体对象/公式/结论，不写步骤、不写检验题、不写空话）。不要 position / check。整卡不超过 130 字。',
    'fields 也是 Markdown：公式一律用 $…$ 包住，单个字母或希腊字母也算（例如 $f=O(g)$、$x\\in X$），不能裸写；LaTeX 反斜杠按 JSON 规则双写。',
    '正例：{"question":"例子有什么用？","stuck":"不明确这些例子的作用","answer":"例子是渐近展开的简单示范，是为后文做准备，本身没有额外结论。"}',
    '内容只来自下面的答疑卡：只做整理，不要新增事实、不要抄整章、不要重复已有的同地址 qa 块。',
    '',
    `地址：${address}`,
    `本章：${title === '' ? String(card.address ?? '') : title}`,
    '',
    '答疑卡（JSON）：',
    JSON.stringify(card),
    '',
    `本章笔记（Markdown，只用于判断已有内容，不要重写它${truncated ? '；已截断' : ''}）：`,
    notebook,
  ]
  return { prompt: head.join('\n'), truncated }
}

/**
 * The one answer kind a note page's button asks for (2026-12-14, 片 B):
 * `walk` = 按例子的证明, `check` = 检验理解. The names are the page's own action
 * names, so no layer needs a translation table.
 * @param {unknown} value - the requested action.
 * @returns {'walk' | 'check' | ''} the action, or '' when it is not an answer.
 */
function answerActionOf(value) {
  return value === 'walk' || value === 'check' ? value : ''
}

/**
 * The user turn that asks for one answer at one 条目 (2026-12-14, 片 B).
 *
 * Two buttons ask two different questions, so the prompt differs per action:
 * `walk` proves the statement by walking one concrete example all the way to
 * the general case and prints as exactly one ```pdfdesk-walk fenced JSON block
 * of 3–5 steps; `check` asks for 2–3
 * quiz questions as exactly one ```pdfdesk-quiz fenced JSON block, which the
 * note page renders as an interactive quiz. Neither writes a card: each is
 * exactly that one machine-readable fence. The chapter text is
 * already in the branch's hidden section, so only the 条目 itself rides here —
 * its printed label, its 原文 and (for a walk) the example the card records.
 * @param {{ action: string, entry: { label?: string, kind?: string, statement?: string },
 *   example?: string, examples?: Array<{ id: string, label?: string, page?: number, statement?: string }>,
 *   bookTitle?: string, chapterTitle?: string }} input - the 条目 and the action.
 * @returns {{ prompt: string }} the prompt.
 */
export function answerTaskPrompt(input) {
  const value = isRecord(input) ? input : {}
  const action = answerActionOf(value.action) === 'check' ? 'check' : 'walk'
  const entry = isRecord(value.entry) ? value.entry : {}
  const label = typeof entry.label === 'string' ? entry.label.trim() : ''
  const statement = typeof entry.statement === 'string' ? entry.statement.trim() : ''
  const example = typeof value.example === 'string' ? value.example.trim() : ''
  const exampleList = Array.isArray(value.examples) ? value.examples : []
  const title = [value.bookTitle, value.chapterTitle]
    .filter(part => typeof part === 'string' && part !== '')
    .join(' · ')
  const walk = [
    '以已提供的本章原文中这条定理的书本证明为骨架；不要改换证明，不要调用工具读取文件或联网。',
    '围绕给定的真实例子来解释证明：开头一两句点明这个例子如何落在定理上，再写出定理证明的关键转折和估计，让读者看见为什么这一步需要、为何成立、最后如何推出一般结论。例子中的具体计算只放在能阐明一般论证的地方，不要写成与证明脱节的算例。',
    '写成一段连续的教材式叙述，像正文一样自然阅读：不要编号步骤、不要每步小标题、不要操作清单，也不要分成 3–5 个折叠小框。可以用自然段的起承转合或至多一个轻量边标，但不要套“最后回到一般情形”这类模板收尾。',
    '不再硬压成 200 字或固定句数；把必要的动机和关键转折讲清，能简洁就简洁，但不能压成电报式短句或省略推理。',
    '只输出一段围栏，围栏外不要写任何字；围栏的语言名逐字写 pdfdesk-walk，围栏里是一个 JSON 对象：',
    '```pdfdesk-walk',
    '{"exampleId":"thm-ex-3","proof":"连续的证明叙述（Markdown，可含 $$…$$ 行间公式）"}',
    '```',
    'exampleId 必须从下面的真实例子里原样选一个；proof 是一个字符串：连续的中文证明正文，公式用 `$…$`（行内）或独占一行的 `$$…$$`；不要写 steps/title/body 字段。开头要写出所选例子如何对应这条定理，不用只写编号。',
    '每句话要自足，不写「由上一步」「同理」这类要回看的指代；必要处把理由直接写出来。',
    '不要自造一个与原文无关的例子；如果输入没有提供可核验的例子，就按一般情形直接写连续证明，并在开头说明“下面直接证明一般情形”，不要编造具体对象。',
    '围栏外不要写解释，不要写卡片，也不要写文件。',
  ]
  const check = [
    '只输出一段围栏，围栏外不要写任何字；围栏的语言名逐字写 pdfdesk-quiz，围栏里是一个 JSON 对象：',
    '```pdfdesk-quiz',
    '{"questions":[{"type":"judge","stem":"…","answer":1,"why":"…"},{"type":"choice","stem":"…","options":["A 的说法","B 的说法","C 的说法","D 的说法"],"answer":2,"why":"…"}]}',
    '```',
    'questions 里放 2–3 道题，每道题的 type 只能是 judge（判断）或 choice（选择）。',
    'judge 的 answer 取 0（对）或 1（错）；choice 的 options 给 2–4 项、answer 是 0 起的下标。',
    '每题都要有 stem（题干）和 why（一句中文理由）；stem 里的公式照常用 `$…$`。',
    '题目只考下面这一个条目，不要在题干或选项里透出答案；围栏外不要写「答案：」这类散文字样。',
  ]
  const head = [
    action === 'walk'
      ? '你在按一个具体例子，把一条定理的证明走一遍。只回答下面这一个条目，不要管别的条目。'
      : '你在为一个条目出检验理解的题。只考下面这一个条目，不要扩展到别的条目。',
    action === 'walk'
      ? '不要重复题目，不要写「以下是」这类开场，不要写卡片，不要写文件。'
      : '不要写「以下是」这类开场，不要写卡片、不要写文件。',
    '公式一律用 `$…$`（行内）或独占一行的 `$$…$$`；禁止 `\\(...\\)` / `\\[...\\]`。',
    ...(title === '' ? [] : [`本章：${title}`]),
    '',
    `条目：${label === '' ? '（未命名）' : label}`,
    '原文：',
    statement === '' ? '（这一条没有可引的原文，按条目作答）' : statement,
    ...(action === 'walk'
      ? [
        '卡片里的例子：',
        example === '' ? '（本条卡片未直接记录例子；请从下面的候选里选一个真实例子。）' : example,
        ...(exampleList.length === 0
          ? ['（没有提供可核验的真实例子：不要自造例子；直接写一般情形的连续证明，并说明下面直接证明一般情形。）']
          : [
            '本章候选真实例子（只能从这里选，不可自造）：',
            ...exampleList.slice(0, 8).map(item => `[${item.id}] ${item.label === '' ? item.id : item.label} · 第 ${item.page} 页\n${String(item.statement ?? '').trim().slice(0, 900)}`),
          ]),
      ]
      : []),
    '',
    ...(action === 'walk' ? walk : check),
  ]
  return { prompt: head.join('\n') }
}

/** The one line a locate turn answers with: `地址：<P4 地址>` (ASCII spelling tolerated). */
const LOCATE_ADDRESS_LINE = /^[\s>*#+_~-]*(?:地址|address)\s*\**\s*[:：]\s*\**\s*(.*)$/iu

/** The optional second line naming the printed item: `条目：<印刷名>`. */
const LOCATE_LABEL_LINE = /^[\s>*#+_~-]*(?:条目|title)\s*\**\s*[:：]\s*\**\s*(.*)$/iu

/**
 * One value off a `地址：` / `条目：` line, with the decorations a model still
 * adds removed: whitespace, and one pair of wrapping backticks, quotes or bold
 * markers.
 *
 * Only decoration is stripped — never a word inside the value. An address has
 * to be the whole value, so a line that says something more (`thm-ex-1（例 1）`)
 * stays one unusable address and the task fails instead of guessing which part
 * of it was meant.
 * @param {string} value - the captured line value.
 * @returns {string} the value.
 */
function locateValueOf(value) {
  return String(value)
    .trim()
    .replace(/^[`'"「『*]+/u, '')
    .replace(/[`'"」』*]+$/u, '')
    .trim()
}

/**
 * Read one locate answer (2026-12-14).
 *
 * The contract is two short lines, so this is a line reader rather than a
 * parser: the first `地址：` line decides the address (an empty one is the
 * model's 「拿不准」 answer and stays empty), and the first `条目：` line after
 * it is the optional printed name. Nothing else in the answer is read, and an
 * answer with no address line at all reads as `{ address: '', label: '' }` —
 * both cases are the caller's `address-unknown`, never a guess.
 * @param {unknown} output - the model's final answer.
 * @returns {{ address: string, label: string }} the address and the printed name it named.
 */
export function parseLocateAnswer(output) {
  const raw = typeof output === 'string' ? output : ''
  let address = ''
  let label = ''
  let found = false
  for (const line of raw.split(/\r?\n/u)) {
    const text = line.trim()
    if (text === '') continue
    if (!found) {
      const match = LOCATE_ADDRESS_LINE.exec(text)
      if (match === null) continue
      found = true
      address = locateValueOf(match[1])
      continue
    }
    const match = LOCATE_LABEL_LINE.exec(text)
    if (match === null) continue
    label = locateValueOf(match[1])
    break
  }
  return { address, label }
}

/**
 * The chat's protocol fences (`pdfdesk-card`, `pdfdesk-solutions`). They are
 * transport for the bubble and its buttons, never note content: a locate task
 * receives the whole assistant answer, so the Host has to take them out before
 * the answer feeds a prompt or is written as `qa.fields.answer` (2026-12-15).
 */
const NOTE_PROTOCOL_FENCE_TAGS = Object.freeze(['pdfdesk-card', 'pdfdesk-solutions'])

/** The opening line of a protocol fence: ```tag / ~~~tag, ≤3 leading spaces. */
const NOTE_FENCE_OPEN = /^\s{0,3}(\x60{3,}|~{3,})\s*([A-Za-z][A-Za-z0-9-]*)\s*$/iu

/**
 * Whether one line closes a fence opened with `marker` (same rule as the chat's
 * `scanFences` in `src/client/features/chat/card.js`).
 * @param {string} line - one source line.
 * @param {string} marker - the opening run (``` or ~~~).
 * @returns {boolean} true for a closing fence.
 */
function isNoteClosingFence(line, marker) {
  const text = String(line ?? '').trim()
  if (text === '') return false
  const char = marker[0]
  let run = 0
  while (run < text.length && text[run] === char) run += 1
  return run >= marker.length && text.slice(run).trim() === ''
}

/**
 * Remove the chat protocol fences from one locate answer, using the same line
 * rules as the chat bubble's `scanFences`: both ``` / ~~~ markers, ≤3 leading
 * spaces on the opener, either tag case, and an unclosed protocol fence removes
 * everything to the end. Ordinary code fences and their bodies stay untouched.
 * A text without a protocol fence is returned exactly as it came in (no trim,
 * no line-ending or blank-line rewriting).
 * @param {unknown} source - the assistant answer as the chat sent it.
 * @returns {string} the answer without protocol fence blocks.
 */
function stripNoteProtocolFences(source) {
  const original = typeof source === 'string' ? source : ''
  if (original === '') return original
  const lines = original.replace(/\r\n?/gu, '\n').split('\n')
  const kept = []
  let blocks = 0
  let index = 0
  while (index < lines.length) {
    const open = NOTE_FENCE_OPEN.exec(lines[index])
    if (open === null) {
      kept.push(lines[index])
      index += 1
      continue
    }
    if (!NOTE_PROTOCOL_FENCE_TAGS.includes(String(open[2]).toLowerCase())) {
      // Another language's fence (` ```js `): code, not a protocol block.
      kept.push(lines[index])
      index += 1
      continue
    }
    const marker = open[1]
    let cursor = index + 1
    let closed = false
    while (cursor < lines.length) {
      if (isNoteClosingFence(lines[cursor], marker)) {
        closed = true
        break
      }
      cursor += 1
    }
    blocks += 1
    index = closed ? cursor + 1 : cursor
    // The fence leaves one blank line where it stood, so the words before and
    // after it stay separate paragraphs instead of merging.
    kept.push('')
  }
  if (blocks === 0) return original
  return kept.join('\n').replace(/\n{3,}/gu, '\n\n').trim()
}

/**
 * The user turn that asks where one answer belongs (2026-12-14).
 *
 * 「收入笔记」 used to derive the address from the answer's own words
 * (`answer-card.js`'s `resolveNoteAddress`): a sentence like 「放在五个例子后面」
 * names no printed item, and the reader was left in a `no-address` dead end.
 * This turn hands the judgement to the model: the chapter's address index is
 * the context, the reader's own words plus the answer are the question, and the
 * answer contract is two short lines so {@link parseLocateAnswer} can read it
 * without a parser. The prompt says verbatim-or-empty in so many words, and the
 * caller still re-checks the address against the index — a model that guesses
 * costs a failed task, never a card under the wrong 条目.
 *
 * The index is the same one a generation gets (`addressLine`: address | kind |
 * printed title | page), capped by the same two constants; the chapter text
 * itself rides in the branch's hidden section, not here.
 * @param {{ source?: object | null, text?: unknown, hint?: unknown, bookTitle?: unknown, chapterTitle?: unknown }} input - the chapter and the two texts.
 * @returns {{ prompt: string, addresses: number, listed: number }} the prompt and the index sizes.
 */
export function locateTaskPrompt(input) {
  const value = isRecord(input) ? input : {}
  const index = buildNoteIndex(value.source)
  const text = stripNoteProtocolFences(typeof value.text === 'string' ? value.text : '').trim()
  const hint = typeof value.hint === 'string' ? value.hint.trim() : ''
  const title = [value.bookTitle, value.chapterTitle]
    .filter(part => typeof part === 'string' && part !== '')
    .join(' · ')
  // The chapter names itself the way the generation prompt names it: book ·
  // chapter, or the chapter code when the caller had no titles.
  const chapter = title === ''
    ? String(isRecord(value.source) && typeof value.source.code === 'string' ? value.source.code : '')
    : title
  const lines = []
  let chars = 0
  for (const [address, entry] of index.byAddress) {
    const line = addressLine(address, entry)
    if (lines.length >= NOTE_ADDRESS_LINES || chars + line.length + 1 > NOTE_ADDRESS_CHARS) break
    lines.push(line)
    chars += line.length + 1
  }
  const head = [
    '你在把一条答疑回答放进本章笔记的某个条目下面。这一回合只回答一件事：这条回答说的是哪个印刷条目。',
    '第一行只写：地址：<P4 地址>',
    '需要说明是哪个条目时，第二行写：条目：<印刷名>',
    '地址必须从下面的地址索引里逐字复制（大小写、连字符都要一样），一个字都不要改。拿不准就只写「地址：」，把冒号后面留空——留空不算错，猜错才算。',
    '除了这一两行不要写任何字：不要解释，不要写卡片，不要写文件，也不要加 Markdown 围栏。',
    '',
    '读者说的落点：',
    hint === '' ? '（读者没有说明）' : hint,
    '',
    '这条回答的原文：',
    text === '' ? '（没有原文）' : text,
    '',
    `本章：${chapter}`,
    '',
    `地址索引（address | kind | 印刷标题 | 页；共 ${index.byAddress.size} 个，下面列出 ${lines.length} 个）：`,
    ...lines,
  ]
  return { prompt: head.join('\n'), addresses: index.byAddress.size, listed: lines.length }
}

/**
 * The answer text a note page prints.
 *
 * Only the outer Markdown fence is peeled off (a model that wraps its prose in
 * ``` anyway) and the result is trimmed; nothing else is rewritten, and no
 * sentence is appended. The cap is the notebook store's own block-text cap, so
 * what this returns is exactly what the store would keep.
 * @param {string} output - the model's final answer.
 * @returns {string} the text to store ('' when the answer is empty).
 */
function answerTextOf(output) {
  const raw = typeof output === 'string' ? output.trim() : ''
  if (raw === '') return ''
  const lines = raw.split(/\r?\n/u)
  const fenced = lines.length >= 2
    && /^```/u.test(lines[0].trim())
    && lines[lines.length - 1].trim() === '```'
  const text = fenced ? lines.slice(1, -1).join('\n').trim() : raw
  return text.slice(0, NOTE_TEXT_LIMIT)
}

/**
 * The text of one assistant message, reading both the SessionEvent shape and
 * the flattened one older fixtures use.
 * @param {object} event - one session log event.
 * @returns {string} the text blocks, joined.
 */
function messageTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const message = isRecord(data.message) ? data.message : isRecord(event.message) ? event.message : {}
  const content = Array.isArray(message.content)
    ? message.content
    : Array.isArray(event.content) ? event.content : []
  return content
    .filter(block => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/**
 * The text carried by one durable Assistant settlement's compact `stream`.
 *
 * A step's deltas are committed as `text-chunks` runs (and occasionally raw
 * `chunk` records), so this is the fallback when the settlement's message has
 * no text block of its own (a tool-call-only step, or a flattened log).
 * @param {object} event - one session log event.
 * @returns {string} the joined text deltas.
 */
function streamTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const stream = Array.isArray(data.stream) ? data.stream : Array.isArray(event.stream) ? event.stream : []
  let text = ''
  for (const record of stream) {
    if (!isRecord(record)) continue
    if (record.type === 'text-chunks' && Array.isArray(record.texts)) {
      text += record.texts.filter(part => typeof part === 'string').join('')
      continue
    }
    if (record.type === 'chunk' && isRecord(record.chunk)
      && record.chunk.type === 'text-delta' && typeof record.chunk.text === 'string') {
      text += record.chunk.text
    }
  }
  return text
}

/**
 * The model text of the last completed or streaming step.
 *
 * Durable `assistant/message` events are the settled answer; `assistant/chunk`
 * text deltas give a partial answer while the turn runs (a compacted or older
 * log may carry only the former). A settlement whose message has no text block
 * falls back to its embedded compact `stream`, so a step is never mistaken for
 * an empty answer. Each new `turn|step` starts a fresh accumulator, so
 * tool-step chatter from an earlier step is not glued to the final JSONL.
 * @param {object[]} events - the session log events.
 * @returns {string} the text, trimmed.
 */
function assistantTextOf(events) {
  let key = ''
  let settledKey = ''
  let text = ''
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event)) continue
    if (event.type === 'assistant/chunk') {
      const data = isRecord(event.data) ? event.data : {}
      const chunk = isRecord(data.chunk) ? data.chunk : isRecord(event.chunk) ? event.chunk : null
      if (chunk === null || chunk.type !== 'text-delta' || typeof chunk.text !== 'string') continue
      const nextKey = `${data.turn ?? ''}|${data.step ?? ''}`
      if (nextKey !== key) {
        key = nextKey
        text = ''
      }
      if (nextKey === settledKey) continue
      text += chunk.text
      continue
    }
    if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
      const data = isRecord(event.data) ? event.data : {}
      const nextKey = `${data.turn ?? ''}|${data.step ?? ''}`
      if (nextKey !== key) {
        key = nextKey
        text = ''
      }
      settledKey = nextKey
      const messageText = messageTextOf(event)
      if (messageText.trim() !== '') {
        text = messageText
      } else {
        const streamText = streamTextOf(event)
        if (streamText.trim() !== '') text = streamText
      }
    }
  }
  return text.trim()
}

/**
 * The final answer of a finished turn.
 *
 * The last step's text is the normal answer. A turn whose last step is only a
 * tool call still leaves its JSONL in an earlier step's message, so fall back to
 * the last non-empty assistant message anywhere in the log instead of failing
 * an answer that is there.
 * @param {object[]} events - the session log events.
 * @returns {string} the answer, trimmed.
 */
function finalAssistantText(events) {
  const last = assistantTextOf(events)
  if (last !== '') return last
  let text = ''
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event) || event.type !== 'assistant/message') continue
    const messageText = messageTextOf(event)
    if (messageText.trim() !== '') text = messageText
  }
  return text.trim()
}

/**
 * The failure a log's last `turn/end` records, or ''.
 * @param {object[]} events - the session log events.
 * @returns {string} the failure message, or '' when the turn completed.
 */
function turnFailureOf(events) {
  let last = null
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event) || event.type !== 'turn/end' || !Number.isFinite(event.seq)) continue
    if (last === null || Number(event.seq) > Number(last.seq)) last = event
  }
  if (last === null) return ''
  const kind = turnEndKind(last)
  if (kind === '' || kind === 'completed') return ''
  const message = turnEndMessage(last)
  // `turnEndMessage`'s fallback names the hidden base session's read turn;
  // this is the note turn, so use a neutral sentence instead.
  return message === '基础会话通读失败' ? `任务回合没有完成（${kind}）` : message
}

/**
 * Read one session's durable log.
 * @param {object} sessionQuery - the host session reader.
 * @param {string} sessionId - the session.
 * @returns {Promise<object[]>} its events (empty when the log is unreadable).
 */
async function readSessionEvents(sessionQuery, sessionId) {
  if (sessionQuery === null || sessionQuery === undefined || typeof sessionQuery.readSession !== 'function') {
    throw taskFailure('session-unavailable', '会话日志服务尚未就绪')
  }
  const snapshot = await sessionQuery.readSession(sessionId)
  return isRecord(snapshot) && Array.isArray(snapshot.events) ? snapshot.events : []
}

/**
 * The card shape the status route exposes for preview: address plus blocks,
 * never the Host-owned fields.
 * @param {object[]} cards - parsed cards.
 * @returns {{ address: string, blocks: object[] }[]} the public cards.
 */
function publicCards(cards) {
  return (Array.isArray(cards) ? cards : [])
    .filter(card => isRecord(card) && typeof card.address === 'string')
    .map(card => ({
      address: card.address,
      blocks: Array.isArray(card.blocks) ? card.blocks : [],
    }))
}

/**
 * The cards a run owns: everything for a whole-chapter run, and only the
 * addresses inside the section's page window for a section run. The model is
 * asked for one section; a card it still writes for a neighbour is dropped
 * here (and reported as a warning by the caller) rather than merged into the
 * neighbour's notebook.
 * @param {object} task - the running task.
 * @param {object[]} cards - parsed or validated cards.
 * @returns {object[]} the cards this run may write.
 */
function scopedCards(task, cards) {
  const list = Array.isArray(cards) ? cards : []
  const allowed = task !== null && typeof task === 'object' && task.sectionAddresses instanceof Set
    ? task.sectionAddresses
    : null
  if (allowed === null) return list
  return list.filter(card => isRecord(card) && allowed.has(card.address))
}

/**
 * The addresses one generation run is supposed to write, in index order.
 *
 * The expectation is the run's own address space — a section's page window, a
 * whole chapter, and the `only` list when the caller asked for one — minus
 * every `exercise` address: 习题 live on the 「习题一」 product pages, which the
 * note task never writes. `written` counts the expected addresses that made it
 * into the notebook (a card whose blocks all vanished does not count), so the
 * page can say 「16 个里写了 12 个」 instead of silently leaving holes. A
 * failed/cancelled run computes the same expectation with no written address:
 * the expected set is still known, the notebook is untouched.
 *
 * 2026-12-14: the index also carries addresses no card is ever asked for — a
 * section's own row (`family: 'section'`), a figure or a table (`kind: 'guide'`,
 * `family: 'figure' | 'table'`). The prompt only asks for 定理/定义/例子/证明,
 * so counting those prose rows left `c19` permanently showing 缺口 for 7 section
 * addresses the model is right not to write. They are no longer expected, and
 * 「补齐缺的」 therefore never asks for them.
 * @param {object} task - the running task.
 * @returns {string[]} expected addresses.
 */
function expectedNoteAddressesOf(task) {
  const record = isRecord(task) ? task : {}
  const index = buildNoteIndex(isRecord(record.source) ? record.source : null)
  const scope = record.sectionAddresses instanceof Set ? record.sectionAddresses : null
  const only = Array.isArray(record.only) && record.only.length > 0 ? new Set(record.only) : null
  const expected = []
  for (const [address, entry] of index.byAddress) {
    if (entry.kind === 'exercise') continue
    if (isProseAddressEntry(entry)) continue
    if (scope !== null && !scope.has(address)) continue
    if (only !== null && !only.has(address)) continue
    expected.push(address)
  }
  return expected
}

/**
 * Whether one stored card already carries a guide-card with content. This is
 * the additive definition used by 「填入空卡片」: it never inspects/reworks a
 * card that already has its explanation. A guide-gap-only card still counts as
 * empty for this purpose.
 *
 * The stored shape is the notebook store's, not the route payload's: a live
 * card has `deletedAt: null` (never a missing key) and its blocks carry
 * `type: 'guide-card'` with `text` and/or `fields` (`name` + body). Both the
 * current `name`+`text`/`example` shape and the older condition/conclusion
 * fields are real explanations, so any non-blank text/field counts; only a
 * completely blank guide-card (which the card validator refuses to write) is
 * empty.
 * @param {object} card - one notebook card.
 * @returns {boolean} true when a live card with a non-blank guide-card exists.
 */
function hasGuideCard(card) {
  if (!isRecord(card) || (card.deletedAt !== null && card.deletedAt !== undefined)) return false
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  return blocks.some(block => {
    if (!isRecord(block) || block.type !== 'guide-card') return false
    if (typeof block.text === 'string' && block.text.trim() !== '') return true
    const fields = isRecord(block.fields) ? block.fields : {}
    // `name` alone is only a heading, not an answer. Legacy four-field cards
    // have no name/text (condition/conclusion/...), and an example card has
    // `example`; both still count through this content check.
    return Object.keys(fields).some(key => key !== 'name'
      && typeof fields[key] === 'string' && fields[key].trim() !== '')
  })
}

/**
 * Whether one stored card was pruned out of the polished note page (`hidden`
 * downgrade or the `deletedAt` tombstone). 「填入空卡片」 leaves such addresses
 * alone: generation preserves both tombstones and never resurrects a card, so
 * writing one would stay invisible and only claim coverage. The reader restores
 * a pruned card explicitly; filling others must not undo that decision.
 * @param {object} card - one notebook card.
 * @returns {boolean} true when the card is hidden or tombstoned.
 */
function isPrunedCard(card) {
  return isRecord(card)
    && (card.hidden === true || (card.deletedAt !== null && card.deletedAt !== undefined))
}

/**
 * Existing guide-card addresses which a fill-empty run must leave untouched.
 * Unknown/prose addresses not expected in this run are ignored, as are pruned
 * cards (they are already handled, not empty work the run may write).
 * @param {object} task - the running task (already scoped).
 * @returns {Promise<string[]>} covered expected addresses in reading order.
 */
async function existingGuideAddressesOf(task) {
  let notebook
  try {
    notebook = await readNotebook(task.library, task.book, task.code)
  } catch {
    return []
  }
  const cards = isRecord(notebook) && Array.isArray(notebook.cards) ? notebook.cards : []
  const covered = new Set()
  for (const card of cards) {
    if ((hasGuideCard(card) || isPrunedCard(card)) && typeof card.address === 'string') covered.add(card.address)
  }
  return expectedNoteAddressesOf(task).filter(address => covered.has(address))
}

/**
 * Drop restored drafts whose address the notebook already answers with a card.
 * A resumed fill-empty run must never rewrite a usable card that appeared after
 * the draft was accepted (the reader may have generated or restored it since).
 * @param {object} task - the running task; `reusedAddresses` is already known.
 * @returns {void}
 */
function dropReusedDrafts(task) {
  if (!Array.isArray(task.stagedCards)) return
  const reused = new Set(Array.isArray(task.reusedAddresses) ? task.reusedAddresses : [])
  if (reused.size === 0) return
  const kept = task.stagedCards.filter(card => !reused.has(card.address))
  if (kept.length === task.stagedCards.length) return
  task.stagedCards = kept
  task.cards = publicCards(kept)
  if (isRecord(task.process)) task.process.draftCount = kept.length
  task.progress = noteProgress(typeof task.output === 'string' ? task.output : '', kept.length)
}

/**
 * What one generation run was supposed to write, and what it actually did.
 * @param {object} task - the running task.
 * @param {string[]} writtenAddresses - addresses whose cards were written.
 * @returns {{ expected: number, written: number, missing: string[] }} the coverage.
 */
function coverageOf(task, writtenAddresses) {
  const written = new Set()
  for (const address of Array.isArray(writtenAddresses) ? writtenAddresses : []) {
    if (typeof address === 'string' && address !== '') written.add(address)
  }
  const expected = expectedNoteAddressesOf(task)
  return {
    expected: expected.length,
    written: expected.filter(address => written.has(address)).length,
    missing: expected.filter(address => !written.has(address)).slice(0, NOTE_COVERAGE_MISSING),
  }
}

/**
 * Whether one index entry is a prose row no note card is ever written at.
 *
 * A section renders as a heading, never as a card; a figure or a table has no
 * card type either. The prompt's address index still lists them (they are real
 * addresses a reader can jump to), so the coverage report has to know they are
 * not part of what a run was supposed to write — otherwise the page shows a gap
 * the model is correct to leave (2026-12-14, `c19`'s seven `s-*` rows).
 * @param {{ family?: unknown }} entry - one `buildNoteIndex` entry.
 * @returns {boolean} true for `section` / `figure` / `table`.
 */
function isProseAddressEntry(entry) {
  const family = isRecord(entry) ? entry.family : ''
  return family === 'section' || family === 'figure' || family === 'table'
}

/**
 * How many non-empty lines one streamed answer has. The model answers JSONL, so
 * the line count is the simplest "how much arrived" number a person can read; a
 * chunk that stops mid-line still counts once the line has text on it.
 * @param {string} text - the answer text accumulated so far.
 * @returns {number} the line count (0 for empty or whitespace-only text).
 */
function countLines(text) {
  if (typeof text !== 'string' || text.trim() === '') return 0
  return text.split(/\r?\n/u).filter(line => line.trim() !== '').length
}

/**
 * The live progress one running answer reports: how much text arrived, how many
 * lines it already forms and how many complete cards it parses to. It is status
 * metadata only — the notebook write still waits for the finished turn — and is
 * kept separate from a task so both runners can record the same shape.
 * @param {string} liveText - the accumulated answer text.
 * @param {number} cards - complete cards parsed so far.
 * @returns {{ chars: number, lines: number, cards: number, updatedAt: number }} the progress.
 */
function noteProgress(liveText, cards) {
  return {
    chars: liveText.length,
    lines: countLines(liveText),
    cards: Number.isFinite(cards) && cards > 0 ? Math.round(cards) : 0,
    updatedAt: Date.now(),
  }
}

/**
 * The live, pollable shape of one generation's workbench. Kept deliberately
 * small: the reasoning trace is capped, tool previews are short, and no book
 * text or source object enters it.
 * @param {object} task - the registered generation task.
 * @returns {object} the initial process record.
 */
function createNoteProcess(task) {
  return {
    phase: 'prepare',
    stages: {},
    thinking: { discover: '', generate: '' },
    tools: [],
    draftCount: 0,
    total: expectedNoteAddressesOf(task).length,
    notes: [],
  }
}

/** Mark the start of one visible phase. */
function beginNoteStage(task, id) {
  if (!isRecord(task.process)) return
  task.process.phase = id
  task.process.stages[id] = { startedAt: Date.now(), status: 'running' }
}

/** Mark one visible phase settled. */
function endNoteStage(task, id, status = 'done', detail = '') {
  if (!isRecord(task.process)) return
  const stage = isRecord(task.process.stages[id]) ? task.process.stages[id] : {}
  task.process.stages[id] = {
    ...stage,
    endedAt: Date.now(),
    status,
    ...(detail === '' ? {} : { detail }),
  }
}

/** Append one short human-readable event to the process journal. */
function noteProcessEvent(task, text) {
  if (!isRecord(task.process) || typeof text !== 'string' || text === '') return
  task.process.notes.push({ at: Date.now(), text: text.slice(0, 500) })
  if (task.process.notes.length > 30) task.process.notes.splice(0, task.process.notes.length - 30)
}

/** Append streamed model reasoning to its phase, keeping the newest tail. */
function appendNoteThinking(task, phase, text) {
  if (!isRecord(task.process) || typeof text !== 'string' || text === '') return
  const key = phase === 'discover' ? 'discover' : 'generate'
  const previous = typeof task.process.thinking[key] === 'string' ? task.process.thinking[key] : ''
  const next = previous + text
  task.process.thinking[key] = next.length > NOTE_PROCESS_THINKING_CHARS
    ? `…${next.slice(next.length - NOTE_PROCESS_THINKING_CHARS + 1)}`
    : next
}

/** Keep / update one live tool-call preview; a growing argument preview updates in place. */
function noteProcessTool(task, key, name, argumentText) {
  if (!isRecord(task.process)) return null
  let entry = task.process.tools.find(item => item.key === key)
  if (entry === undefined) {
    entry = { key, name: typeof name === 'string' ? name : '', args: '', at: Date.now() }
    task.process.tools.push(entry)
    if (task.process.tools.length > NOTE_PROCESS_TOOLS) {
      task.process.tools.splice(0, task.process.tools.length - NOTE_PROCESS_TOOLS)
    }
  }
  if (typeof name === 'string' && name !== '') entry.name = name
  if (typeof argumentText === 'string' && argumentText !== '') {
    entry.args = argumentText.replace(/\s+/gu, ' ').slice(0, 280) + (argumentText.length > 280 ? '…' : '')
  }
  return entry
}

/**
 * Whether this session is the live hidden branch of one generation task.
 * The per-Agent tool visibility refresh calls this on Agent/state changes; a
 * non-note session must pay only a Map lookup.
 * @param {string} sessionId - the calling agent's session.
 * @returns {boolean} true while this session may submit note cards.
 */
export function noteTaskAcceptsCards(sessionId) {
  const taskId = noteSessionTasks.get(typeof sessionId === 'string' ? sessionId : '')
  if (taskId === undefined) return false
  const task = tasks.get(taskId)
  return task !== undefined && task.kind === 'generate' && task.state === 'running'
    && task.cancelRequested !== true
}

/** The public, serializable snapshot of the live process window. */
function publicNoteProcess(task) {
  const process = isRecord(task.process) ? task.process : null
  if (process === null) return undefined
  const stages = {}
  for (const [id, stage] of Object.entries(isRecord(process.stages) ? process.stages : {})) {
    if (!isRecord(stage)) continue
    stages[id] = {
      ...(Number.isFinite(stage.startedAt) ? { startedAt: stage.startedAt } : {}),
      ...(Number.isFinite(stage.endedAt) ? { endedAt: stage.endedAt } : {}),
      ...(typeof stage.status === 'string' ? { status: stage.status } : {}),
      ...(typeof stage.detail === 'string' && stage.detail !== '' ? { detail: stage.detail } : {}),
    }
  }
  const thinking = isRecord(process.thinking) ? process.thinking : {}
  return {
    phase: typeof process.phase === 'string' ? process.phase : '',
    stages,
    thinking: {
      discover: typeof thinking.discover === 'string' ? thinking.discover : '',
      generate: typeof thinking.generate === 'string' ? thinking.generate : '',
    },
    tools: (Array.isArray(process.tools) ? process.tools : []).map(item => ({
      name: isRecord(item) && typeof item.name === 'string' ? item.name : '',
      args: isRecord(item) && typeof item.args === 'string' ? item.args : '',
      at: isRecord(item) && Number.isFinite(item.at) ? item.at : 0,
    })),
    draftCount: Number.isFinite(process.draftCount) && process.draftCount > 0 ? Math.round(process.draftCount) : 0,
    total: Number.isFinite(process.total) && process.total > 0 ? Math.round(process.total) : 0,
    notes: (Array.isArray(process.notes) ? process.notes : []).map(item => ({
      at: isRecord(item) && Number.isFinite(item.at) ? item.at : 0,
      text: isRecord(item) && typeof item.text === 'string' ? item.text : '',
    })),
  }
}

/**
 * Submit a small batch of cards to the live generation's Host-owned draft.
 *
 * Validation and ownership stay here: the model chooses addresses, names and
 * text, while the Host answers only accepted/rejected counts, the exact errors
 * and a short list of addresses still missing. An accepted address already in
 * the draft is replaced (a cheap revision) rather than duplicated.
 * @param {string} sessionId - the hidden note branch's session id.
 * @param {unknown} args - the tool call arguments.
 * @returns {object} the compact tool result.
 */
export function submitNoteCards(sessionId, args) {
  const taskId = noteSessionTasks.get(typeof sessionId === 'string' ? sessionId : '')
  const task = taskId === undefined ? undefined : tasks.get(taskId)
  if (task === undefined || !noteTaskAcceptsCards(sessionId)) {
    return { ok: false, error: '当前没有可提交卡片的笔记生成任务。', accepted: 0, rejected: [], draftCount: 0, total: 0 }
  }
  const record = isRecord(args) ? args : {}
  const input = Array.isArray(record.cards) ? record.cards : null
  const expected = expectedNoteAddressesOf(task)
  task.process.total = expected.length
  // 「填入空卡片」: the cards kept by the notebook are not work the model still
  // owes, so the remaining list and the draft denominator only count targets.
  const reused = task.fillEmpty === true && Array.isArray(task.reusedAddresses)
    ? new Set(task.reusedAddresses)
    : null
  const targets = reused === null ? expected : expected.filter(address => !reused.has(address))
  const remainingBefore = targets.filter(address => !task.stagedCards.some(card => card.address === address))
  if (input === null || input.length === 0) {
    return {
      ok: false,
      error: 'cards 必须是非空数组，每项为 {"address":"…","blocks":[…]}。',
      accepted: 0, rejected: [], draftCount: task.stagedCards.length, total: targets.length,
      remainingCount: remainingBefore.length, remainingSample: remainingBefore.slice(0, 12),
    }
  }
  if (input.length > NOTE_CARD_BATCH_MAX) {
    return {
      ok: false,
      error: `一次最多提交 ${NOTE_CARD_BATCH_MAX} 张；请把这一批拆小。`,
      accepted: 0, rejected: [], draftCount: task.stagedCards.length, total: targets.length,
      remainingCount: remainingBefore.length, remainingSample: remainingBefore.slice(0, 12),
    }
  }
  const accepted = []
  const rejected = []
  let updated = 0
  for (let index = 0; index < input.length; index += 1) {
    const raw = input[index]
    const claimed = isRecord(raw) && typeof raw.address === 'string' ? raw.address.trim() : ''
    const verdict = validateNoteCards([raw], task.source, { tolerateUnknown: false })
    if (verdict.ok !== true || verdict.cards.length !== 1) {
      const first = verdict.errors[0]
      rejected.push({
        index: index + 1,
        ...(claimed === '' ? {} : { address: claimed }),
        code: first !== undefined && typeof first.code === 'string' ? first.code : 'bad-card',
        message: first !== undefined && typeof first.message === 'string' ? first.message : '卡片格式不合法',
      })
      continue
    }
    const card = verdict.cards[0]
    if (task.sectionAddresses instanceof Set && !task.sectionAddresses.has(card.address)) {
      rejected.push({
        index: index + 1, address: card.address, code: 'out-of-scope',
        message: '这个地址不在本次生成的范围内，请改为剩余地址里的地址。',
      })
      continue
    }
    if (reused !== null && reused.has(card.address)) {
      rejected.push({
        index: index + 1, address: card.address, code: 'out-of-scope',
        message: '这个地址已有卡片，本次只填空卡片，不要重写它。',
      })
      continue
    }
    const at = task.stagedCards.findIndex(item => item.address === card.address)
    let stored = card
    if (at >= 0) {
      // A revised card replaces this run's draft entry; other addresses stay.
      task.stagedCards[at] = stored
      updated += 1
    } else {
      task.stagedCards.push(stored)
    }
    accepted.push(card.address)
  }
  task.process.draftCount = task.stagedCards.length
  task.cards = publicCards(task.stagedCards)
  task.progress = noteProgress(typeof task.output === 'string' ? task.output : '', task.stagedCards.length)
  if (accepted.length > 0) {
    noteProcessEvent(task, `收下 ${accepted.length} 张草稿（当前 ${task.stagedCards.length}/${targets.length}）`)
  }
  if (rejected.length > 0) noteProcessEvent(task, `退回 ${rejected.length} 张卡片，等待模型修正`)
  const have = new Set(task.stagedCards.map(card => card.address))
  const remaining = targets.filter(address => !have.has(address))
  return {
    ok: rejected.length === 0,
    accepted: accepted.length,
    updated,
    rejected,
    draftCount: task.stagedCards.length,
    total: targets.length,
    remainingCount: remaining.length,
    remainingSample: remaining.slice(0, 12),
    message: rejected.length === 0
      ? `已收下 ${accepted.length} 张；草稿 ${task.stagedCards.length}/${targets.length}。`
      : `收下 ${accepted.length} 张，退回 ${rejected.length} 张；只修正退回的卡片后继续。`,
  }
}

/**
 * The incoming blocks a re-run may add to one existing card.
 *
 * §2.3 (the default): a second `guide-card` / `guide-derivation` at the same
 * address leaves the stored block alone (a re-run fills the missing class), a
 * `guide-gap` is appended unless its text already exists, and `exercise`
 * appends. `qa` never arrives from N2; an existing qa block is preserved by
 * `upsertCard`.
 *
 * With `replace` the re-run is an explicit regeneration: every incoming
 * `guide-card` / `guide-derivation` is kept even when the card already has that
 * class, so {@link mergeCardWithReplacement} can swap the old blocks for this
 * answer's. `guide-gap` still dedupes by text, and every other class still
 * appends.
 * @param {object} notebook - the current notebook.
 * @param {object} input - one `upsertCard` input.
 * @param {boolean} [replace] - whether guide classes replace the stored ones.
 * @returns {object[]} the blocks to append.
 */
function blocksToAdd(notebook, input, replace) {
  const replacing = replace === true
  const existing = cardOf(notebook, input.address)
  const blocks = existing !== null && Array.isArray(existing.blocks) ? existing.blocks : []
  const kept = []
  for (const block of Array.isArray(input.blocks) ? input.blocks : []) {
    if (!isRecord(block)) continue
    if (block.type === 'guide-card' || block.type === 'guide-derivation') {
      if (!replacing && blocks.some(item => isRecord(item) && item.type === block.type)) continue
    } else if (block.type === 'guide-gap') {
      const text = typeof block.text === 'string' ? block.text : ''
      if (blocks.some(item => isRecord(item) && item.type === 'guide-gap' && item.text === text)) continue
    }
    kept.push(block)
  }
  return kept
}

/**
 * Merge one card, letting this answer's guide blocks take over the stored
 * slots when `replace` is set.
 *
 * The default merge is plain `upsertCard`. In replace mode the answer's
 * `guide-card` / `guide-derivation` blocks replace the stored blocks of the
 * class they write, deterministically:
 * - a stored slot of a replaced class takes the next answer block of a
 *   replaced class, in answer order;
 * - a stored slot with no answer block left is deleted, so an old class the
 *   answer writes can shrink;
 * - a class the answer does not write keeps every stored block, so an omitted
 *   class never loses content;
 * - every other block (`qa`, `exercise`, `guide-gap`, …) keeps its exact
 *   position, and answer blocks that found no slot append at the end in answer
 *   order.
 * `upsertCard` runs first so the new blocks still get its ids, caps and
 * provenance; only the resulting order is rebuilt here.
 * @param {object} notebook - the current notebook.
 * @param {object} input - one `upsertCard` input.
 * @param {object[]} blocks - the blocks {@link blocksToAdd} kept.
 * @param {number} now - the write time.
 * @returns {object} the merged notebook.
 */
function mergeCardWithReplacement(notebook, input, blocks, now) {
  const existing = cardOf(notebook, input.address)
  const oldBlocks = existing !== null && Array.isArray(existing.blocks) ? existing.blocks : []
  const updated = upsertCard(notebook, { ...input, blocks }, now)
  const card = cardOf(updated, input.address)
  if (card === null || !Array.isArray(card.blocks) || card.blocks.length <= oldBlocks.length) return updated
  // `upsertCard` appends the new blocks (they carry no id), so the suffix is
  // exactly what was accepted. A cap may shorten it; only stored blocks count.
  const appended = card.blocks.slice(oldBlocks.length)
  const replacing = new Set()
  for (const block of appended) {
    if (isRecord(block) && (block.type === 'guide-card' || block.type === 'guide-derivation')) replacing.add(block.type)
  }
  if (replacing.size === 0) return updated
  const queue = []
  for (let index = 0; index < appended.length; index += 1) {
    const block = appended[index]
    if (isRecord(block) && replacing.has(block.type)) queue.push({ block, index })
  }
  const placed = new Set()
  const ordered = []
  let nextGuide = 0
  for (const block of oldBlocks) {
    if (isRecord(block) && replacing.has(block.type)) {
      if (nextGuide < queue.length) {
        ordered.push(queue[nextGuide].block)
        placed.add(queue[nextGuide].index)
        nextGuide += 1
      }
      continue
    }
    ordered.push(block)
  }
  for (let index = 0; index < appended.length; index += 1) {
    if (!placed.has(index)) ordered.push(appended[index])
  }
  const cards = (Array.isArray(updated.cards) ? updated.cards : [])
    .map(item => (isRecord(item) && item.address === card.address ? { ...item, blocks: ordered } : item))
  return { ...updated, cards }
}

/**
 * Run one promise against a wall-clock timeout.
 * @template T
 * @param {Promise<T>} promise - the work.
 * @param {number} milliseconds - the deadline.
 * @param {() => void} onTimeout - called once when the deadline passes.
 * @param {string} [message] - the failure message.
 * @returns {Promise<T>} the work's value.
 */
function withTimeout(promise, milliseconds, onTimeout, message = '笔记生成超时（15 分钟），请重试') {
  let timer = null
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout()
      } catch {
        // Cancelling is best-effort; the task still fails.
      }
      reject(taskFailure('timeout', message))
    }, milliseconds)
    if (typeof timer.unref === 'function') timer.unref()
  })
  return Promise.race([promise, deadline]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

/**
 * Archive the task's branch so a generation never appears as a chat session.
 * @param {object | undefined} workspace - `workspaceRegistry`.
 * @param {string} sessionId - the branch.
 * @returns {Promise<boolean>} whether the archive landed.
 */
async function archiveTaskSession(workspace, sessionId) {
  if (sessionId === '') return false
  if (workspace === undefined || workspace === null || typeof workspace.archiveSession !== 'function') return false
  try {
    await workspace.archiveSession(sessionId, { stopActivity: true })
    return true
  } catch {
    return false
  }
}

/**
 * Cap one text kept in the support log.
 * @param {string} value - the text.
 * @param {number} limit - characters.
 * @returns {{ text: string, truncated: boolean }} the capped text.
 */
function capLogText(value, limit) {
  const text = typeof value === 'string' ? value : ''
  return text.length > limit ? { text: text.slice(0, limit), truncated: true } : { text, truncated: false }
}

/* ------------------------------------------------------- 使用总结 (usage) -- */

/** The source kinds the note TOC lists as reference cards. */
const USAGE_TOC_KINDS = new Set(['thm', 'lem', 'cor', 'prop', 'ax', 'def', 'ex', 'exr', 'point'])

/**
 * The plain text of one block (its `text` and named fields), for structure
 * counting only. Never sent whole: the prompt carries counts, not card bodies.
 * @param {unknown} block - a stored block.
 * @returns {string} the block's text.
 */
function blockTextOf(block) {
  if (!isRecord(block)) return ''
  const parts = []
  if (typeof block.text === 'string') parts.push(block.text)
  if (isRecord(block.fields)) {
    for (const value of Object.values(block.fields)) {
      if (typeof value === 'string') parts.push(value)
    }
  }
  return parts.join('\n')
}

/**
 * The task metadata and product-structure statistics one usage summary is
 * written from: what structures the run actually used (callout blocks, card
 * anchors, formulas, the TOC), which addresses did not match, and what went
 * wrong. Deliberately no chapter text, no prompt and no card body — the call
 * has to stay short and cheap.
 * @param {object} task - the finished task.
 * @param {{ output?: string, parsed?: object | null, accepted?: number, written?: number, archived?: boolean }} facts - the outcome.
 * @returns {object} a JSON-serializable summary of the run.
 */
export function noteUsageFacts(task, facts) {
  const record = isRecord(task) ? task : {}
  const outcome = isRecord(facts) ? facts : {}
  const cards = Array.isArray(record.cards) ? record.cards : []
  const index = buildNoteIndex(isRecord(record.source) ? record.source : null)
  const blocksByType = {}
  let cardsWithFormula = 0
  let displayFormulas = 0
  let tocCards = 0
  for (const card of cards) {
    if (!isRecord(card)) continue
    const blocks = Array.isArray(card.blocks) ? card.blocks : []
    let cardHasFormula = false
    for (const block of blocks) {
      if (!isRecord(block)) continue
      const type = typeof block.type === 'string' && block.type !== '' ? block.type.slice(0, 40) : 'unknown'
      blocksByType[type] = (blocksByType[type] ?? 0) + 1
      const text = blockTextOf(block)
      if (text.includes('$')) cardHasFormula = true
      displayFormulas += (text.match(/\$\$[\s\S]*?\$\$/gu) ?? []).length
    }
    if (cardHasFormula) cardsWithFormula += 1
    const entry = typeof card.address === 'string' ? index.byAddress.get(card.address) : undefined
    const kind = entry !== undefined && entry !== null && isRecord(entry.record) && typeof entry.record.kind === 'string'
      ? entry.record.kind
      : ''
    if (entry !== undefined && entry !== null && entry.family === 'theorem' && USAGE_TOC_KINDS.has(kind)
      && blocks.some(block => isRecord(block) && block.type === 'guide-card')) {
      tocCards += 1
    }
  }
  const unmatched = []
  for (const warning of Array.isArray(record.warnings) ? record.warnings : []) {
    if (!isRecord(warning) || typeof warning.address !== 'string' || warning.address === '') continue
    unmatched.push({
      address: warning.address.slice(0, 120),
      code: typeof warning.code === 'string' ? warning.code.slice(0, 40) : '',
    })
    if (unmatched.length >= NOTE_USAGE_WARNINGS) break
  }
  const usage = isRecord(record.usage)
    ? {
      input: Math.max(0, Math.round(Number(record.usage.input) || 0)),
      output: Math.max(0, Math.round(Number(record.usage.output) || 0)),
      total: Math.max(0, Math.round(Number(record.usage.total) || 0)),
    }
    : null
  const model = isRecord(record.model) ? record.model : {}
  const prefix = isRecord(record.prefix) ? record.prefix : {}
  const startedAt = Number(record.startedAt)
  const endedAt = Number(record.endedAt)
  const accepted = Number(outcome.accepted)
  const written = Number(outcome.written)
  // The coverage record is computed by the runner; the summary only reports it.
  const coverage = isRecord(record.coverage)
    ? {
      expected: usageCountOf(record.coverage.expected),
      written: usageCountOf(record.coverage.written),
      missing: (Array.isArray(record.coverage.missing) ? record.coverage.missing : [])
        .filter(address => typeof address === 'string')
        .slice(0, NOTE_COVERAGE_MISSING),
    }
    : null
  return {
    book: typeof record.book === 'string' ? record.book.slice(0, 120) : '',
    code: typeof record.code === 'string' ? record.code.slice(0, 40) : '',
    bookTitle: typeof record.bookTitle === 'string' ? record.bookTitle.slice(0, 200) : '',
    chapterTitle: typeof record.chapterTitle === 'string' ? record.chapterTitle.slice(0, 200) : '',
    scope: record.scope === 'section' ? 'section' : 'full',
    section: isRecord(record.target)
      ? `${typeof record.target.id === 'string' ? record.target.id : ''} ${typeof record.target.title === 'string' ? record.target.title : ''}`
        .trim()
        .slice(0, 160)
      : '',
    state: typeof record.state === 'string' ? record.state : '',
    error: isRecord(record.error)
      ? {
        code: typeof record.error.code === 'string' ? record.error.code.slice(0, 60) : '',
        message: typeof record.error.message === 'string' ? record.error.message.slice(0, 400) : '',
      }
      : null,
    model: {
      provider: typeof model.provider === 'string' ? model.provider.slice(0, 80) : '',
      model: typeof model.model === 'string' ? model.model.slice(0, 120) : '',
    },
    elapsedSeconds: Number.isFinite(startedAt) && Number.isFinite(endedAt) && endedAt >= startedAt
      ? Math.round((endedAt - startedAt) / 1000)
      : 0,
    usage,
    prefix: {
      provider: typeof prefix.provider === 'string' ? prefix.provider.slice(0, 40) : '',
      scan: prefix.scan === true,
      quality: typeof prefix.quality === 'string' ? prefix.quality.slice(0, 40) : '',
    },
    product: {
      parsedCards: isRecord(outcome.parsed) && Array.isArray(outcome.parsed.cards) ? outcome.parsed.cards.length : 0,
      acceptedCards: Number.isFinite(accepted) ? Math.max(0, Math.round(accepted)) : 0,
      blocksWritten: Number.isFinite(written) ? Math.max(0, Math.round(written)) : 0,
      blocksByType,
      cardsWithFormula,
      displayFormulas,
      sourceAddresses: index.byAddress.size,
      tocReferenceCards: tocCards,
      sections: index.sections.length,
      theorems: index.theorems.length,
    },
    unmatchedAddresses: unmatched,
    warnings: Array.isArray(record.warnings) ? record.warnings.length : 0,
    coverage,
    outputTruncated: record.truncated === true,
    archived: outcome.archived === true,
  }
}

/**
 * One non-negative count out of an unknown value: anything unreadable is 0, so
 * the deterministic summary can never be knocked over by a stray field.
 * @param {unknown} value - a count from a facts record.
 * @returns {number} a rounded, non-negative integer.
 */
function usageCountOf(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0
}

/**
 * The deterministic part of a 「使用总结」 (2026-12-14, 片 E).
 *
 * The counts, the unmatched addresses, the elapsed time and the warning count
 * come from the run itself, never from the model: a failed summary turn still
 * has to say what the run did, and a successful model paragraph is appended
 * after this line instead of replacing it. Never throws — a facts record with
 * nothing readable reads as 「没有写入卡片」, not as an exception.
 * @param {object} facts - the `noteUsageFacts` record of the run.
 * @returns {string} one Chinese sentence.
 */
export function summaryTextOf(facts) {
  try {
    const record = isRecord(facts) ? facts : {}
    const product = isRecord(record.product) ? record.product : {}
    const written = usageCountOf(product.blocksWritten)
    const parsed = usageCountOf(product.parsedCards)
    const accepted = usageCountOf(product.acceptedCards)
    const parts = [
      // A run that wrote nothing reads as that fact, even when the model did
      // hand in cards: the sentence is about what reached the notebook.
      written === 0
        ? '没有写入卡片'
        : `本次写入 ${written} 张卡（解析 ${parsed} / 接受 ${accepted}）`,
    ]
    const unmatched = Array.isArray(record.unmatchedAddresses) ? record.unmatchedAddresses : []
    if (unmatched.length > 0) {
      // At most three addresses are named; the count stays the real one.
      const named = unmatched
        .map(item => isRecord(item) && typeof item.address === 'string' ? item.address.trim() : '')
        .filter(address => address !== '')
        .slice(0, 3)
      parts.push(named.length === 0
        ? `${unmatched.length} 条地址没对上`
        : `${unmatched.length} 条地址没对上（${named.join('、')}）`)
    }
    parts.push(`用时 ${usageCountOf(record.elapsedSeconds)} 秒`)
    const warnings = usageCountOf(record.warnings)
    if (warnings > 0) parts.push(`${warnings} 个警告`)
    return `${parts.join('；')}。`
  } catch {
    return ''
  }
}

/**
 * Clear the breaker after a summary turn that produced its paragraph.
 * @returns {void}
 */
function noteUsageSucceeded() {
  usageFailureStreak = 0
}

/**
 * Count one summary attempt that produced no paragraph.
 *
 * A missing service or a session without `followup` never reached a model, so
 * it costs nothing and must not close the breaker; every real turn failure
 * (failed, timed out, unreadable log, empty answer) does. The second failure in
 * a row closes the breaker for 30 minutes and clears the streak, so the wait
 * ends with a fresh budget instead of the first retry closing it again.
 * @param {{ code: string, message: string } | null} warning - the attempt's warning.
 * @returns {void}
 */
function noteUsageFailed(warning) {
  const code = isRecord(warning) && typeof warning.code === 'string' ? warning.code : ''
  if (code === 'summary-service' || code === 'summary-session' || code === 'summary-cooling') return
  usageFailureStreak += 1
  if (usageFailureStreak >= NOTE_USAGE_FAILURE_LIMIT) {
    usageCooldownUntil = Date.now() + NOTE_USAGE_COOLDOWN_MS
    usageFailureStreak = 0
  }
}

/**
 * The one-turn prompt of a usage summary. It carries the metadata JSON and
 * exactly three things the summary may cover; it never carries the chapter.
 * @param {object} task - the finished task.
 * @param {object} facts - its outcome.
 * @returns {string} the prompt.
 */
export function noteUsagePrompt(task, facts) {
  return [
    '下面是一次「生成本章笔记」任务结束后的元数据与产物统计（不含章节原文，也不含卡片正文）。',
    '请写一段中文使用总结，硬性要求：最多 3 句、总共不超过 120 字；只写下面三件事，不写客套话：',
    '1. 本次用了哪些结构（题框/锚点/公式/TOC）；',
    '2. 哪里不顺（地址没对上、截断、失败、警告、耗时；没有就直说没有不顺）；',
    '3. 下次生成的一条具体建议。',
    '只输出这段总结，不要标题、列表或代码块，也不要编造统计之外的内容。',
    '',
    JSON.stringify(noteUsageFacts(task, facts), null, 2),
  ].join('\n')
}

/**
 * Whether the summary session's log already carries the turn `followup` asked
 * for.
 *
 * DSH writes `turn/start` before the first token. An assistant event (a turn
 * whose start was projected away) and `turn/end` (a turn that failed before its
 * first token) are the same evidence that the turn exists.
 * @param {object[]} events - the session log.
 * @returns {boolean} true once the turn exists.
 */
function usageTurnStarted(events) {
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event)) continue
    if (event.type === 'turn/start' || event.type === 'turn/end') return true
    if (typeof event.type === 'string' && event.type.startsWith('assistant/')) return true
  }
  return false
}

/**
 * Wait until the summary turn exists in the session log, bounded by the one
 * 20 s budget of the whole summary wait.
 *
 * `whenIdle()` immediately after `followup` returns while the session is still
 * idle — the turn is queued, not started — so the log is empty and the caller
 * used to record that as `summary-empty`. Waiting for the turn's own first
 * event first makes "the model ran and said nothing" distinguishable from "the
 * turn never ran"; the latter is a timeout.
 * @param {object} sessionQuery - the host session reader.
 * @param {string} sessionId - the summary session.
 * @param {number} deadlineAt - `Date.now()` deadline of the whole wait.
 * @returns {Promise<void>} resolves once the turn exists.
 */
async function waitUsageTurnStart(sessionQuery, sessionId, deadlineAt) {
  let lastReadError = null
  for (;;) {
    if (Date.now() >= deadlineAt) throw usageWaitFailure(lastReadError)
    try {
      const events = await readSessionEvents(sessionQuery, sessionId)
      if (usageTurnStarted(events)) return
      // A successful read of a still-empty log is the normal "not started yet";
      // it also clears a transient read failure from an earlier poll.
      lastReadError = null
    } catch (error) {
      // A session being written can be unreadable for a moment (the runner's
      // progress poll tolerates the same); keep waiting until the deadline.
      lastReadError = error
    }
    const remaining = deadlineAt - Date.now()
    if (remaining <= 0) throw usageWaitFailure(lastReadError)
    await new Promise(resolve => {
      setTimeout(resolve, Math.min(NOTE_USAGE_START_POLL_MS, remaining))
    })
  }
}

/**
 * The failure of the wait for the summary turn's first log event: a timeout
 * when the log stayed readable but empty, the read failure when it never
 * became readable.
 * @param {unknown} lastReadError - the last failed read, or null.
 * @returns {Error} the coded failure.
 */
function usageWaitFailure(lastReadError) {
  if (lastReadError === null || lastReadError === undefined) {
    return taskFailure('timeout', '使用总结超时（20 秒）')
  }
  return taskFailure('session-log-failed', `读不到使用总结会话日志：${messageOf(lastReadError)}`)
}

/**
 * The 「使用总结」 of one finished generation: a deterministic sentence plus,
 * when the model answers, its paragraph after it.
 *
 * The log line therefore never depends on the short turn: a failed or cooling
 * summary still says what the run did, and only the warning says the model's
 * part is missing. Two failed turns in a row close the process-local breaker
 * (`usageCooldownUntil`), after which no session is started at all for 30
 * minutes. This never throws and never changes the task.
 * @param {object} task - the finished task.
 * @param {{ output?: string, parsed?: object | null, accepted?: number, written?: number, archived?: boolean }} facts - the outcome.
 * @returns {Promise<{ summary: string, warning: { code: string, message: string } | null }>} the summary, or the reason the model's part is missing.
 */
export async function noteUsageSummary(task, facts) {
  if (!isRecord(task) || task.kind !== 'generate' || task.state === 'cancelled') {
    return { summary: '', warning: null }
  }
  // A run that failed before the model was asked (no branch, no prompt) has
  // nothing to summarize; asking would be a paid call about a non-event.
  if (typeof task.prompt !== 'string' || task.prompt === '') {
    return { summary: '', warning: null }
  }
  const summaryText = summaryTextOf(noteUsageFacts(task, facts))
  if (Date.now() < usageCooldownUntil) {
    return {
      summary: summaryText,
      warning: { code: 'summary-cooling', message: NOTE_USAGE_COOLING_MESSAGE },
    }
  }
  const attempt = await askUsageSummary(task, facts)
  if (attempt.modelText !== '') {
    noteUsageSucceeded()
    return { summary: `${summaryText}\n${attempt.modelText}`, warning: null }
  }
  noteUsageFailed(attempt.warning)
  return { summary: summaryText, warning: attempt.warning }
}

/**
 * Ask the model for the paragraph that follows the deterministic summary.
 *
 * One fresh, preset-free, history-free short turn (the shape `intent.js` and
 * `answer-card.js` already use): the deployment model travels as `agentOptions`,
 * a 20 s wall-clock deadline bounds it, and the session is archived and
 * disposed in `finally` so it never shows up as a chat conversation. This never
 * throws: every failure comes back as `{ modelText: '', warning }`.
 * @param {object} task - the finished task.
 * @param {{ output?: string, parsed?: object | null, accepted?: number, written?: number, archived?: boolean }} facts - the outcome.
 * @returns {Promise<{ modelText: string, warning: { code: string, message: string } | null }>} the model's paragraph, or the reason it is missing.
 */
async function askUsageSummary(task, facts) {
  const services = isRecord(task.services) ? task.services : null
  const agents = services !== null && isRecord(services.agents) ? services.agents : null
  const query = services !== null && isRecord(services.query) ? services.query : null
  if (agents === null || typeof agents.create !== 'function' || query === null || typeof query.readSession !== 'function') {
    return { modelText: '', warning: { code: 'summary-service', message: '会话服务尚未就绪，跳过使用总结' } }
  }
  const config = isRecord(task.config) ? task.config : {}
  const sessionId = `session-pdfdesk-usage-${randomUUID()}`
  let handle = null
  let created = false
  /** @type {Record<string, any> | null} */
  let agent = null
  let turnStarted = false
  let turnEnded = false
  let stopped = false
  /** Ask the live summary turn to end; best-effort and only once. */
  const stopTurn = () => {
    if (stopped || agent === null || typeof agent.cancel !== 'function') return
    stopped = true
    try {
      agent.cancel({ kind: 'user' })
    } catch {
      // Cancelling is best-effort; the session is still archived and disposed.
    }
  }
  try {
    handle = await agents.create({
      sessionId,
      meta: {
        ...(typeof config.dataDir === 'string' && config.dataDir !== '' ? { cwd: config.dataDir } : {}),
        isSeeded: false,
      },
      ...(isRecord(task.model) ? { agentOptions: task.model } : {}),
    })
    created = true
    agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
    if (!isRecord(agent) || typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      return { modelText: '', warning: { code: 'summary-session', message: '使用总结会话缺少 followup/whenIdle' } }
    }
    const deadlineAt = Date.now() + NOTE_USAGE_TIMEOUT_MS
    agent.followup(noteUsagePrompt(task, facts))
    // The turn is queued, not started: `whenIdle()` here would return at once
    // (the session is still idle) and the log would be empty. Wait for the
    // turn's own first event first, then for idle — under the same 20 s budget.
    await waitUsageTurnStart(query, sessionId, deadlineAt)
    turnStarted = true
    const remaining = deadlineAt - Date.now()
    if (remaining <= 0) throw taskFailure('timeout', '使用总结超时（20 秒）')
    await withTimeout(agent.whenIdle(), remaining, stopTurn, '使用总结超时（20 秒）')
    turnEnded = true
    // One short retry, on this read only: DSH may have created the summary
    // session a moment ago, and a session that new can still lack a readable
    // projection, so the first miss is transient. Asking once more after 300 ms
    // tells that apart from a log that is genuinely unreadable — and the latter
    // is recorded as `summary-unreadable`, never as `summary-failed` (which the
    // reader shows as「生成失败」). The per-event polling in
    // `waitUsageTurnStart` above is untouched.
    /** @type {object[]} */
    let events
    try {
      events = await readSessionEvents(query, sessionId)
    } catch {
      await new Promise(resolve => {
        setTimeout(resolve, NOTE_USAGE_READ_RETRY_MS)
      })
      try {
        events = await readSessionEvents(query, sessionId)
      } catch (error) {
        return {
          modelText: '',
          warning: { code: 'summary-unreadable', message: `读不到使用总结会话日志：${messageOf(error)}` },
        }
      }
    }
    const text = finalAssistantText(events).replace(/\s*(?:\r?\n)+\s*/gu, ' ').trim().slice(0, NOTE_USAGE_CHARS)
    if (text === '') {
      // An empty log after a turn that really ended is "the model said
      // nothing"; a turn that ended in failure is a model failure, not a model
      // with nothing to say.
      const turnFailure = turnFailureOf(events)
      if (turnFailure !== '') return { modelText: '', warning: { code: 'summary-failed', message: turnFailure } }
      return { modelText: '', warning: { code: 'summary-empty', message: '模型没有输出使用总结' } }
    }
    return { modelText: text, warning: null }
  } catch (error) {
    // A turn that never appeared (or outlived the budget) is a timeout, not an
    // empty answer: the reader can tell "the model failed / did not run" from
    // "the model had nothing to summarize".
    const timedOut = isRecord(error) && error.code === 'timeout'
    if (timedOut) stopTurn()
    return {
      modelText: '',
      warning: { code: timedOut ? 'summary-timeout' : 'summary-failed', message: messageOf(error) },
    }
  } finally {
    if (created) {
      // Never dispose a session while its turn still runs: that is what cut the
      // old turn off and left the log at `turn/start`. A timed-out turn was
      // just cancelled; the grace only bounds a turn that ignores the cancel.
      if (turnStarted && !turnEnded && agent !== null && typeof agent.whenIdle === 'function') {
        try {
          await withTimeout(agent.whenIdle(), NOTE_USAGE_SETTLE_MS, () => {}, '使用总结回合在超时后没有结束')
        } catch {
          // Best-effort: the archive still hides the session.
        }
      }
      await archiveTaskSession(services?.workspace, sessionId)
      if (handle !== null && handle !== undefined && typeof handle.dispose === 'function') {
        try {
          await handle.dispose()
        } catch {
          // Disposal is best-effort; the archive already hides the session.
        }
      }
    }
  }
}

/**
 * The support-log record of one finished task, without the I/O.
 *
 * `usage` is the additive 「使用总结」 half: when the short call succeeded the
 * record carries `summary`; when it failed it carries `summaryError` and no
 * `summary`, so an old reader (and an old log) simply sees nothing.
 * @param {object} task - the finished task.
 * @param {{ output: string, parsed: object | null, accepted: number, written: number, archived: boolean, card?: object | null, skipped?: boolean }} facts - the outcome.
 * @param {{ summary: string, warning: { code: string, message: string } | null } | null} [usage] - the usage summary, when one was asked for.
 * @returns {object} the JSON-serializable record.
 */
export function noteLogRecord(task, facts, usage = null) {
  const prompt = capLogText(task.prompt, NOTE_LOG_PROMPT_CHARS)
  const output = capLogText(facts.output, NOTE_LOG_OUTPUT_CHARS)
  const kind = publicKindOf(task.kind)
  const summary = isRecord(usage) && typeof usage.summary === 'string' ? usage.summary.trim() : ''
  const warning = isRecord(usage) && isRecord(usage.warning) ? usage.warning : null
  return {
    format: 1,
    taskId: task.id,
    kind,
    book: task.book,
    code: task.code,
    state: task.state,
    startedAt: task.startedAt,
    endedAt: task.endedAt ?? Date.now(),
    sessionId: task.sessionId ?? '',
    model: task.model ?? null,
    prefix: task.prefix,
    section: task.section,
    ...(task.scope === 'section' ? { scope: 'section', target: task.target } : {}),
    usage: task.usage ?? null,
    prompt: prompt.text,
    output: output.text,
    promptTruncated: prompt.truncated,
    outputTruncated: output.truncated,
    truncated: task.truncated === true,
    archived: facts.archived === true,
    error: task.error ?? null,
    warnings: Array.isArray(task.warnings) ? task.warnings : [],
    ...(kind === 'absorb' ? { address: task.address ?? '', card: facts.card ?? null } : {}),
    // An answer log names the button and the 条目 it answered (片 B). `skipped`
    // is the 「already answered」 ending: the run finished `done` without a write
    // because the block it was asked for was already there.
    ...(kind === 'answer'
      ? {
        action: task.action ?? '',
        address: task.address ?? '',
        card: facts.card ?? null,
        ...(facts.skipped === true ? { skipped: true } : {}),
      }
      : {}),
    // A locate log keeps the resolved address and the 条目's printed name (the
    // two things the response reported) plus the reader's own words: after a
    // restart they are what tells the tab where the answer landed.
    ...(kind === 'locate'
      ? {
        address: typeof task.address === 'string' ? task.address : '',
        title: typeof task.title === 'string' ? task.title : '',
        hint: typeof task.hint === 'string' ? task.hint : '',
        card: facts.card ?? null,
        ...(facts.skipped === true ? { skipped: true } : {}),
      }
      : {}),
    cards: {
      parsed: facts.parsed !== null && Array.isArray(facts.parsed.cards) ? facts.parsed.cards.length : 0,
      accepted: facts.accepted,
      blocksWritten: facts.written,
    },
    // A generation log keeps the run's coverage so a Host restart still says
    // how many of the run's addresses never got a card.
    ...(kind === 'generate'
      ? {
        coverage: isRecord(task.coverage) ? task.coverage : null,
        ...(Array.isArray(task.only) && task.only.length > 0 ? { only: task.only } : {}),
        ...(Array.isArray(task.stagedCards) && task.stagedCards.length > 0
          ? { draftCards: task.stagedCards }
          : {}),
        ...(isRecord(task.process) ? { process: publicNoteProcess(task) } : {}),
      }
      : {}),
    ...(summary === '' ? {} : { summary }),
    ...(warning === null ? {} : { summaryError: warning }),
  }
}

/**
 * Write the task's support log. A log failure must never change the task's
 * outcome: the notebook was already written (or refused) by then. The usage
 * summary is asked for here, so it also never changes the outcome.
 * @param {object} task - the task.
 * @param {{ output: string, parsed: object | null, accepted: number, written: number, archived: boolean, card?: object | null, skipped?: boolean }} facts - the outcome.
 * @returns {Promise<void>}
 */
async function writeTaskLog(task, facts) {
  const usage = await noteUsageSummary(task, facts)
  try {
    await writeNoteLog(task.config.dataDir, task.id, noteLogRecord(task, facts, usage))
  } catch {
    // The support trail is a bonus; the task's own state stays authoritative.
  }
}

/**
 * The marker a cancelled run throws to leave its `try` block at the last
 * `await` boundary it crossed.
 *
 * It never reaches a client: the run's catch reads `task.cancelRequested` and
 * records `cancelled` instead of a failure, so this error exists only to stop
 * the run before it parses a partial answer or writes anything.
 * @returns {Error} the error.
 */
function cancellationError() {
  return taskFailure('cancelled', '任务已按用户要求停止')
}

/**
 * Stop this run at its next safe point.
 *
 * Checked after every `await` that could be followed by a write (branch setup,
 * the turn itself, the notebook read), so a cancel that lands mid-generation
 * cannot write a half notebook. A run that has already committed its one
 * `writeNotebook` is done: that batch is complete, not partial.
 * @param {object} task - the running task.
 * @returns {void}
 */
function throwIfCancelled(task) {
  if (task.cancelRequested === true) throw cancellationError()
}

/**
 * Run one task to completion. Every exit funnels through `finally`, so the
 * branch is archived, the log is written and the chapter's single-flight slot
 * is released even when the model, the session reader or the notebook store
 * throw.
 * @param {object} task - the registered task.
 * @returns {Promise<void>}
 */
async function runTask(task) {
  const { services, config, library, book, code, chosen, scanMap, chapterText, chapterTitle, bookTitle } = task
  // `cancelNoteTask` resolves this to stop waiting for the turn. The live turn
  // is asked to abort first; this is the guarantee that a cancel never depends
  // on the agent reporting idle before the task can end.
  /** @type {{ promise: Promise<void> | null, resolve: ((value?: unknown) => void) | null }} */
  const cancelSignal = { promise: null, resolve: null }
  cancelSignal.promise = new Promise(resolve => { cancelSignal.resolve = resolve })
  task.cancelSignal = cancelSignal
  let sessionId = ''
  let createdSessionId = ''
  let agent = null
  let poller = null
  let unwatchStream = null
  let boundPending = false
  let output = ''
  let parsed = null
  let accepted = 0
  let written = 0
  const writtenAddresses = new Set()
  let archived = false
  let events = []
  try {
    // A cancel that arrived between registration and this turn's first await
    // must not create a branch at all; one that lands during the read below
    // still stops before the branch is asked for.
    throwIfCancelled(task)
    // 「填入空卡片」 is intentionally additive: every address which already has
    // a usable guide-card is left untouched and never sent to the model. The
    // check comes BEFORE discovery: a chapter with no empty card finishes here
    // without spending a discovery model call on work it cannot use.
    if (task.fillEmpty === true) {
      task.reusedAddresses = await existingGuideAddressesOf(task)
      dropReusedDrafts(task)
      const expected = expectedNoteAddressesOf(task)
      if (isRecord(task.process)) task.process.total = expected.length
      const covered = new Set(task.reusedAddresses)
      for (const card of task.stagedCards) covered.add(card.address)
      const remaining = expected.filter(address => !covered.has(address))
      if (remaining.length === 0 && task.stagedCards.length === 0) {
        task.coverage = coverageOf(task, task.reusedAddresses)
        task.endedAt = Date.now()
        task.state = 'done'
        beginNoteStage(task, 'discover')
        endNoteStage(task, 'discover', 'skipped', '没有空卡片，未扫描定义')
        if (isRecord(task.process)) task.process.phase = 'done'
        noteProcessEvent(task, '本章没有需要填写的空卡片')
        return
      }
    }
    // One separate high-reasoning pass looks for definitions stated in prose.
    // Its result is an additive source record, so a failure here must never
    // block the ordinary generation; cancellation still stops the run before
    // any branch or notebook write.
    beginNoteStage(task, 'discover')
    try {
      await discoverProseDefinitions(task)
    } catch {
      // Discovery is best-effort; the main generation below is the product.
    } finally {
      endNoteStage(task, 'discover', isRecord(task.process.stages.discover)
        && task.process.stages.discover.endedAt === undefined ? 'done' : task.process.stages.discover.status)
    }
    // Discovery may add definition addresses inside this run's scope; the
    // progress denominator must follow the source the prompt is about to send.
    if (isRecord(task.process)) task.process.total = expectedNoteAddressesOf(task).length
    throwIfCancelled(task)
    // Discovery can add definition rows inside this run's scope and the fresh
    // source may expose a card the pre-check did not see. Recompute what the
    // notebook already answers before the main prompt is built.
    if (task.fillEmpty === true) {
      const reused = await existingGuideAddressesOf(task)
      task.reusedAddresses = reused
      dropReusedDrafts(task)
      const expected = expectedNoteAddressesOf(task)
      if (isRecord(task.process)) task.process.total = expected.length
      const covered = new Set(reused)
      for (const card of task.stagedCards) covered.add(card.address)
      const remaining = expected.filter(address => !covered.has(address))
      if (reused.length > 0) noteProcessEvent(task, `保留 ${reused.length} 张已有卡片，不重写`)
      if (remaining.length === 0 && task.stagedCards.length === 0) {
        task.coverage = coverageOf(task, reused)
        task.endedAt = Date.now()
        task.state = 'done'
        if (isRecord(task.process)) task.process.phase = 'done'
        noteProcessEvent(task, '本章没有需要填写的空卡片')
        return
      }
      noteProcessEvent(task, `本次需补齐 ${remaining.length} 张漏卡`)
    }
    throwIfCancelled(task)
    beginNoteStage(task, 'prepare')
    // A chat click between the preflight and the run may have forked a branch;
    // re-reading keeps this run from writing back an older branch map.
    const currentManifest = await readChapterSessions(library.libraryDir, book, code)
    throwIfCancelled(task)
    // A scan section carries its own pages right after the chapter map; a miss
    // (no usable page text) keeps the map-only section and the pdf_text prompt.
    const scanSection = isRecord(task.scanSection) ? task.scanSection : null
    const scanInput = chosen.scan && scanSection !== null
      ? `${scanMap}\n\n${scanSectionBlock(scanSection)}`
      : scanMap
    const branch = await withTimeout(ensureBranchSession({
      agents: services.agents,
      sessionQuery: services.query,
      presets: services.presets,
      workspace: services.workspace,
      libraryDir: library.libraryDir,
      book,
      code,
      cwd: config.dataDir,
      manifest: currentManifest ?? task.manifest,
      mode: 'guide',
      brief: '',
      fresh: true,
      section: true,
      chapterText: chosen.scan ? '' : chapterText,
      scan: chosen.scan,
      scanMap: chosen.scan ? scanInput : '',
      agentOptions: task.model,
      newId: () => {
        createdSessionId = `session-${randomUUID()}`
        task.sessionId = createdSessionId
        return createdSessionId
      },
    }), NOTE_TASK_SETUP_TIMEOUT_MS, () => {}, '任务会话启动超时，请重试')
    sessionId = branch.sessionId
    createdSessionId = sessionId
    task.sessionId = sessionId
    if (branch.briefApplied !== true) {
      // The whole chapter rides in a hidden system section. Without it the
      // model would see only the address index and answer from nothing.
      throw taskFailure('section-failed', '章节全文没有注入任务会话，请重试')
    }
    agent = typeof services.agents.get === 'function' ? services.agents.get(sessionId) : null
    if (agent === null || agent === undefined) {
      throw taskFailure('session-unavailable', '任务会话没有启动')
    }
    if (typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      throw taskFailure('session-unavailable', '任务会话缺少 followup/whenIdle')
    }
    // `cancelNoteTask` reaches the live turn through this reference, and a
    // cancel that landed while the branch was being created stops here.
    task.agent = agent
    throwIfCancelled(task)
    // The reader tools resolve a session's chapter from this temporary intent.
    // A scan's map names pages, but reading them still goes through pdf_text /
    // pdf_page; without the record those tools refuse. It is removed in the
    // finally below, so the task leaves no links/pending/title behind.
    if (task.pending !== null && typeof task.pending.put === 'function') {
      try {
        await task.pending.put(sessionId, {
          title: `[${book} ${code}] 笔记`.slice(0, 200),
          bookId: book,
          code,
          mode: 'guide',
        })
        boundPending = true
        // `agent/created` may already have evaluated the PDF tools while this
        // pending intent did not exist. Drop that cached "no chapter" answer
        // before asking the tool registry to refresh, otherwise pdf_text /
        // pdf_page stay hidden for the whole 60 s negative TTL.
        if (typeof services.forgetChapter === 'function') services.forgetChapter(sessionId)
      } catch {
        // A text chapter carries its whole content in the system section; a scan
        // without the intent will fail at its first tool call, which the model
        // reports in its turn.
      }
    }
    // A cancel during the pending write must not start the model turn.
    throwIfCancelled(task)
    // The branch exists and answers to the agent service: from here on the
    // task is running, not waiting for its session. Zero progress is published
    // before the first token so the tab already says 「已接收 0 字 / 0 行」.
    task.state = 'running'
    task.progress = noteProgress('', task.stagedCards.length)
    // `note_cards_put` is granted per Agent only while this live generation
    // session may submit. Bind, notify the registry and await it before the
    // turn so an immediate first tool call cannot race the grant.
    noteSessionTasks.set(sessionId, task.id)
    if (typeof services.toolVisibilityChanged === 'function') await services.toolVisibilityChanged(sessionId)
    // DSH publishes live text only as process-local frames: a step's text is
    // not in the session log until the step settles. Accumulate the current
    // attempt here, so the one-second poll never re-reads a growing log per
    // token (that would be O(n²) on a long answer).
    const liveStream = { attemptId: '', text: '', tools: new Map() }
    if (typeof services.watchAssistantStream === 'function') {
      try {
        const unsubscribe = services.watchAssistantStream(sessionId, frame => {
          if (!isRecord(frame)) return
          if (frame.type === 'start') {
            liveStream.attemptId = typeof frame.attemptId === 'string' ? frame.attemptId : ''
            liveStream.text = ''
            liveStream.tools = new Map()
            return
          }
          if (frame.type !== 'chunk') return
          const chunk = isRecord(frame.chunk) ? frame.chunk : null
          if (chunk === null) return
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
            liveStream.text += chunk.text
            return
          }
          if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
            appendNoteThinking(task, 'generate', chunk.text)
            return
          }
          if (chunk.type === 'tool-call-delta') {
            const key = `${liveStream.attemptId}:${typeof chunk.id === 'string' && chunk.id !== '' ? chunk.id : String(chunk.index)}`
            const previous = liveStream.tools.get(key) ?? { name: '', args: '' }
            const next = {
              name: typeof chunk.name === 'string' && chunk.name !== '' ? chunk.name : previous.name,
              args: (previous.args + (typeof chunk.argumentsDelta === 'string' ? chunk.argumentsDelta : '')).slice(0, 4096),
            }
            liveStream.tools.set(key, next)
            noteProcessTool(task, key, next.name, next.args)
          }
        })
        if (typeof unsubscribe === 'function') unwatchStream = unsubscribe
      } catch {
        // No live channel: the readSession fallback below still reports a
        // settled step.
      }
    }
    const built = noteTaskPrompt({
      source: task.source,
      bookTitle,
      chapterTitle,
      scan: chosen.scan,
      section: task.target,
      sectionText: scanSection !== null,
      // The slice the hidden section actually carries; a cut tail is not the
      // same as no text at all, and the prompt has to say which pages are left.
      sectionMissing: scanSection !== null && scanSection.omittedFrom > 0
        ? { from: scanSection.omittedFrom, to: scanSection.omittedTo }
        : null,
      only: task.only,
      done: task.stagedCards.map(card => card.address),
      existing: task.reusedAddresses,
    })
    task.prompt = built.prompt
    task.section = {
      kind: chosen.scan ? 'scan-map' : 'chapter-text',
      chars: chosen.scan ? scanInput.length : chapterText.length,
      ...(task.target === null ? {} : {
        pages: [task.target.page, task.target.pageEnd],
        slice: typeof task.slice === 'string' ? task.slice : 'pages',
      }),
    }
    endNoteStage(task, 'prepare', 'done')
    beginNoteStage(task, 'generate')
    agent.followup({
      role: 'user',
      id: `pdfdesk-${randomUUID()}`,
      content: [{ type: 'text', text: built.prompt }],
      source: { kind: 'user' },
    })
    // While the step is open its live stream is the progressive source; with no
    // stream text, fall back to the durable log (a settled step, or a Host
    // without the live channel). Parsing and card publication stay here, at the
    // poll's one-second rate.
    const refreshProgress = async () => {
      if (sessionId === '') return
      try {
        let liveText = liveStream.text
        if (liveText === '') {
          const snapshot = await services.query.readSession(sessionId)
          const live = isRecord(snapshot) && Array.isArray(snapshot.events) ? snapshot.events : []
          liveText = assistantTextOf(live)
        }
        if (liveText === '') return
        task.output = liveText
        if (task.stagedCards.length > 0) {
          // Tool submissions are the authoritative live cards; stray prose in
          // the final turn must not clear or replace the staged preview.
          task.progress = noteProgress(liveText, task.stagedCards.length)
          return
        }
        const liveParsed = parseNoteJsonl(liveText)
        const cards = scopedCards(task, publicCards(liveParsed.cards))
        // The tab must be able to say 「已接收 N 字 / L 行」 before the first
        // complete card exists: a long JSONL answer spends a while in a
        // half-written line, and an empty preview would look like a dead job.
        task.progress = noteProgress(liveText, cards.length)
        if (isRecord(task.process)) task.process.draftCount = cards.length
        if (cards.length === 0) return
        const key = JSON.stringify(cards)
        if (key !== task.cardsKey) {
          task.cards = cards
          task.cardsKey = key
        }
      } catch {
        // A session being written can be unreadable for a moment; the next poll retries.
      }
    }
    void refreshProgress()
    poller = setInterval(() => { void refreshProgress() }, NOTE_TASK_POLL_MS)
    if (typeof poller.unref === 'function') poller.unref()
    await withTimeout(
      Promise.race([agent.whenIdle(), cancelSignal.promise]),
      NOTE_TASK_TIMEOUT_MS,
      () => {
        if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
      },
      `笔记生成超时（15 分钟）：本次已收下 ${task.stagedCards.length}/${isRecord(task.process) ? task.process.total : 0} 张草稿，可继续生成或重试`,
    )
    // A user cancel ends the turn like a finished one: stop before the partial
    // answer is read, parsed or written.
    throwIfCancelled(task)
    endNoteStage(task, 'generate', 'done')
    if (poller !== null) clearInterval(poller)
    poller = null
    await refreshProgress()
    beginNoteStage(task, 'validate')
    try {
      events = await readSessionEvents(services.query, sessionId)
    } catch (error) {
      throw taskFailure('session-log-failed', `读不到任务会话日志：${messageOf(error)}`)
    }
    output = finalAssistantText(events)
    task.output = output
    task.usage = sumSessionUsage(events)
    const turnFailure = turnFailureOf(events)
    if (turnFailure !== '') throw taskFailure('turn-failed', turnFailure)
    const usingDraft = task.stagedCards.length > 0
    if (usingDraft) {
      parsed = { cards: task.stagedCards, errors: [], truncated: false }
    } else {
      if (output === '') throw taskFailure('empty-output', '模型没有输出任何笔记卡片')
      parsed = parseNoteJsonl(output)
      task.truncated = parsed.truncated === true
      if (parsed.truncated) throw taskFailure('truncated', '模型输出被截断，最后一行 JSON 不完整')
      if (parsed.errors.length > 0) throw taskFailure('bad-jsonl', describeNoteCardErrors(parsed.errors))
      if (parsed.cards.length === 0) throw taskFailure('no-cards', '模型没有输出任何笔记卡片')
    }
    const candidates = usingDraft ? task.stagedCards : parsed.cards
    task.cards = scopedCards(task, publicCards(candidates))
    // Keep the progress line readable after the turn: the tab shows it beside
    // 「笔记已生成」, and a poll that never saw the text still reports the final
    // amount instead of dropping back to "unknown".
    task.progress = noteProgress(output, task.cards.length)
    if (isRecord(task.process)) task.process.draftCount = task.cards.length
    const verdict = validateNoteCards(candidates, task.source, { tolerateUnknown: true })
    // An address the source cannot explain is skipped, not fatal: the cards
    // that do resolve are still written, and the tab names how many were left
    // out. A batch where every card is unknown still fails below.
    if (Array.isArray(verdict.warnings) && verdict.warnings.length > 0) task.warnings = verdict.warnings
    if (verdict.ok !== true) throw taskFailure('bad-cards', describeNoteCardErrors(verdict.errors))
    // A scoped run (a section window and/or an `only` list) writes only its own
    // addresses. A stray card for a neighbour is dropped with a warning instead
    // of landing in that section's notebook; when the whole answer missed the
    // scope, the task fails so the tab never claims 「笔记已生成」 over an empty
    // write.
    // 「填入空卡片」 keeps the cards the notebook already has: a model that
    // ignores the reduced index and writes one of those addresses anyway must
    // not touch that card (its guide-card would be kept but a guide-gap would
    // append). Drop such cards before the write, like any out-of-scope address.
    const keptAddresses = task.fillEmpty === true && Array.isArray(task.reusedAddresses)
      ? new Set(task.reusedAddresses)
      : null
    const owned = scopedCards(task, verdict.cards)
      .filter(card => keptAddresses === null || !keptAddresses.has(card.address))
    if (owned.length < verdict.cards.length) {
      const dropped = verdict.cards.filter(card => !owned.includes(card))
      task.warnings = [
        ...(Array.isArray(task.warnings) ? task.warnings : []),
        ...dropped.map(card => ({
          line: card.line,
          address: card.address,
          code: task.target !== null && !(keptAddresses !== null && keptAddresses.has(card.address))
            ? 'other-section'
            : 'out-of-scope',
        })),
      ]
    }
    if (task.sectionAddresses instanceof Set && owned.length === 0) {
      throw taskFailure('bad-cards', task.target !== null
        ? `模型只写了其它节的卡片（本次只做 ${sectionLabelOf(task.target)}），没有写入任何内容`
        : '模型只写了本次范围外的地址，没有写入任何内容')
    }
    if (keptAddresses !== null && owned.length === 0 && verdict.cards.length > 0) {
      throw taskFailure('bad-cards', '模型只写了已有卡片的地址，本次的空卡片没有写入')
    }
    accepted = owned.length
    endNoteStage(task, 'validate', 'done')
    beginNoteStage(task, 'write')
    const now = Date.now()
    const inputs = toNotebookCards(owned, task.source, { sessionId, createdAt: now })
    const regenerateGuides = task.replace === true
    let notebook = await readNotebook(library, book, code)
    let next = notebook
    for (const input of inputs) {
      // 2026-12-14: 推导 (`guide-derivation`) and 习题 (`exercise`) blocks are
      // retired. A model that still writes them — an older prompt in flight, a
      // cached page, a browser tab that was open before this run — must not put
      // them back into the notebook.
      const wanted = {
        ...input,
        blocks: (Array.isArray(input.blocks) ? input.blocks : [])
          .filter(block => isRecord(block) && NOTE_TASK_BLOCK_TYPES.has(String(block.type))),
      }
      if (wanted.blocks.length === 0) continue
      // A fill-empty target may be a live card whose only guide-card is a
      // heading with no answer (or an empty shell). It has no usable content to
      // preserve, so let this answer's guide-card replace that empty slot;
      // otherwise blocksToAdd would skip it and the target would stay empty.
      // Kept cards are excluded from `owned` before reaching this loop.
      const replaceGuides = regenerateGuides
        || (task.fillEmpty === true && !hasGuideCard(cardOf(next, wanted.address)))
      const blocks = blocksToAdd(next, wanted, replaceGuides)
      if (blocks.length === 0) continue
      next = replaceGuides
        ? mergeCardWithReplacement(next, wanted, blocks, now)
        : upsertCard(next, { ...wanted, blocks }, now)
      written += blocks.length
      writtenAddresses.add(wanted.address)
    }
    // One write per run: an all-or-nothing batch merged into whatever the
    // reader already had. The notebook store replaces the file atomically.
    // A cancel that landed while the notebook was being read must not commit.
    if (written > 0) {
      throwIfCancelled(task)
      await writeNotebook(library, book, code, next)
    }
    task.endedAt = Date.now()
    task.coverage = coverageOf(task, [
      ...writtenAddresses,
      ...(Array.isArray(task.reusedAddresses) ? task.reusedAddresses : []),
    ])
    task.state = 'done'
    endNoteStage(task, 'write', 'done')
    task.process.phase = 'done'
  } catch (error) {
    // A user cancel is the task's own ending, not a failure: no error object,
    // no failure copy on the client and no failure log entry below.
    if (task.cancelRequested === true) {
      task.state = 'cancelled'
      task.error = null
    } else {
      task.state = 'failed'
      task.error = {
        code: error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'task-failed',
        message: messageOf(error),
      }
    }
    task.endedAt = Date.now()
    if (isRecord(task.process)) {
      const current = task.process.phase
      if (typeof current === 'string' && current !== '' && current !== 'done') {
        endNoteStage(task, current, task.cancelRequested === true ? 'cancelled' : 'failed',
          task.cancelRequested === true ? '' : messageOf(error))
      }
    }
    // Nothing reached the notebook on a failed/cancelled run: the expected set
    // is still known, so the coverage names every address the run owed.
    task.coverage = coverageOf(task, task.fillEmpty === true && Array.isArray(task.reusedAddresses) ? task.reusedAddresses : [])
    if (task.usage === undefined && events.length > 0) task.usage = sumSessionUsage(events)
  } finally {
    // Covers success, failure, cancellation and timeout alike: a finished task
    // must leave no listener on the agent stream, and no live turn a later
    // cancel could reach.
    task.agent = null
    task.cancelSignal = null
    if (sessionId !== '' && noteSessionTasks.get(sessionId) === task.id) noteSessionTasks.delete(sessionId)
    if (typeof services.toolVisibilityChanged === 'function') {
      try { await services.toolVisibilityChanged(sessionId) } catch {}
    }
    if (typeof unwatchStream === 'function') {
      try {
        unwatchStream()
      } catch {
        // Disposal is best-effort; the plugin context also owns the listener.
      }
      unwatchStream = null
    }
    if (poller !== null) clearInterval(poller)
    if (boundPending && task.pending !== null && typeof task.pending.remove === 'function') {
      try {
        await task.pending.remove(sessionId)
      } catch {
        // A stale pending record is harmless; the archived session is ignored by
        // the chapter rows and a retry overwrites the entry.
      }
    }
    archived = await archiveTaskSession(services.workspace, sessionId !== '' ? sessionId : createdSessionId)
    await writeTaskLog(task, {
      output: typeof task.output === 'string' && task.output !== '' ? task.output : output,
      parsed,
      accepted,
      written,
      archived,
    })
    // 2026-12-19 (章节习题收集): once a note generation finishes successfully,
    // prepare the chapter's exercise index + HTML immediately (deterministic,
    // no model) so note exercise cards can jump at once. Best effort only: an
    // exercise-preparation failure must never fail a completed note task.
    if (task.state === 'done' && typeof task.afterNoteReady === 'function') {
      try {
        await task.afterNoteReady({ book, code, taskId: task.id })
      } catch {
        // The note itself succeeded; the on-demand exercise routes retry later.
      }
    }
    const key = noteTaskKey(library, book, code)
    if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    const prune = setTimeout(() => {
      tasks.delete(task.id)
      if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    }, NOTE_TASK_TTL_MS)
    if (typeof prune.unref === 'function') prune.unref()
  }
}

/**
 * Run one absorb task to completion.
 *
 * Same scaffolding as {@link runTask}: one hidden fresh section branch, one
 * followup, a wall-clock timeout, a support log and an archived branch. The
 * differences are the input (one answer card plus the notebook projection) and
 * the output contract: one card at the requested address, qa blocks only,
 * validated with `validateNotePatch`, and at most one `upsertCard` +
 * `writeNotebook`. Every failure path leaves the notebook untouched.
 * @param {object} task - the registered absorb task.
 * @returns {Promise<void>}
 */
async function runAbsorbTask(task) {
  const { services, config, library, book, code, chosen, scanMap, chapterText, chapterTitle, bookTitle } = task
  /** @type {{ promise: Promise<void> | null, resolve: ((value?: unknown) => void) | null }} */
  const cancelSignal = { promise: null, resolve: null }
  cancelSignal.promise = new Promise(resolve => { cancelSignal.resolve = resolve })
  task.cancelSignal = cancelSignal
  let sessionId = ''
  let createdSessionId = ''
  let agent = null
  let boundPending = false
  let output = ''
  let parsed = null
  let accepted = 0
  let written = 0
  let archived = false
  let events = []
  let writtenBlocks = []
  try {
    throwIfCancelled(task)
    const currentManifest = await readChapterSessions(library.libraryDir, book, code)
    throwIfCancelled(task)
    const branch = await withTimeout(ensureBranchSession({
      agents: services.agents,
      sessionQuery: services.query,
      presets: services.presets,
      workspace: services.workspace,
      libraryDir: library.libraryDir,
      book,
      code,
      cwd: config.dataDir,
      manifest: currentManifest ?? task.manifest,
      mode: 'guide',
      brief: '',
      fresh: true,
      section: true,
      chapterText: chosen.scan ? '' : chapterText,
      scan: chosen.scan,
      scanMap: chosen.scan ? scanMap : '',
      agentOptions: task.model,
      newId: () => {
        createdSessionId = `session-${randomUUID()}`
        task.sessionId = createdSessionId
        return createdSessionId
      },
    }), NOTE_TASK_SETUP_TIMEOUT_MS, () => {}, '任务会话启动超时，请重试')
    sessionId = branch.sessionId
    createdSessionId = sessionId
    task.sessionId = sessionId
    if (branch.briefApplied !== true) {
      throw taskFailure('section-failed', '章节全文没有注入任务会话，请重试')
    }
    agent = typeof services.agents.get === 'function' ? services.agents.get(sessionId) : null
    if (agent === null || agent === undefined) {
      throw taskFailure('session-unavailable', '任务会话没有启动')
    }
    if (typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      throw taskFailure('session-unavailable', '任务会话缺少 followup/whenIdle')
    }
    // The same live-turn handle a user cancel reaches, exactly like a generate.
    task.agent = agent
    throwIfCancelled(task)
    if (task.pending !== null && typeof task.pending.put === 'function') {
      try {
        await task.pending.put(sessionId, {
          title: `[${book} ${code}] 收入笔记`.slice(0, 200),
          bookId: book,
          code,
          mode: 'guide',
        })
        boundPending = true
      } catch {
        // The prompt carries the card itself; a scan chapter's page reads would
        // fail without the intent, and the model reports that in its turn.
      }
    }
    throwIfCancelled(task)
    task.state = 'running'
    const built = absorbTaskPrompt({
      address: task.address,
      card: task.card,
      notebookMarkdown: task.notebookMarkdown,
      bookTitle,
      chapterTitle,
    })
    task.prompt = built.prompt
    task.truncated = built.truncated === true
    task.section = {
      kind: chosen.scan ? 'scan-map' : 'chapter-text',
      chars: chosen.scan ? scanMap.length : chapterText.length,
    }
    agent.followup({
      role: 'user',
      id: `pdfdesk-${randomUUID()}`,
      content: [{ type: 'text', text: built.prompt }],
      source: { kind: 'user' },
    })
    await withTimeout(Promise.race([agent.whenIdle(), cancelSignal.promise]), NOTE_TASK_TIMEOUT_MS, () => {
      if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
    })
    // Same rule as a generation: a stopped turn writes no card.
    throwIfCancelled(task)
    try {
      events = await readSessionEvents(services.query, sessionId)
    } catch (error) {
      throw taskFailure('session-log-failed', `读不到任务会话日志：${messageOf(error)}`)
    }
    output = finalAssistantText(events)
    task.output = output
    task.usage = sumSessionUsage(events)
    const turnFailure = turnFailureOf(events)
    if (turnFailure !== '') throw taskFailure('turn-failed', turnFailure)
    if (output === '') throw taskFailure('empty-output', '模型没有输出任何笔记卡片')
    parsed = parseNoteJsonl(output)
    if (parsed.truncated) throw taskFailure('truncated', '模型输出被截断，最后一行 JSON 不完整')
    if (parsed.errors.length > 0) throw taskFailure('bad-jsonl', describeNoteCardErrors(parsed.errors))
    if (parsed.cards.length === 0) throw taskFailure('no-cards', '模型没有输出任何笔记卡片')

    // One write at the end: merge the validated blocks into the one card the
    // request named, skipping blocks it already carries.
    const notebook = await readNotebook(library, book, code)
    const existing = cardOf(notebook, task.address)
    const existingSignatures = new Set(
      (existing === null || !Array.isArray(existing.blocks) ? [] : existing.blocks).map(blockSignature),
    )
    const knownAddresses = (Array.isArray(notebook.cards) ? notebook.cards : [])
      .map(item => (isRecord(item) ? item.address : ''))
      .filter(item => typeof item === 'string' && item !== '')
    const collected = []
    for (const parsedCard of parsed.cards) {
      const address = isRecord(parsedCard) ? parsedCard.address : ''
      if (address !== task.address) {
        throw taskFailure('bad-cards', `模型写了别的地址：${String(address ?? '')}`)
      }
      const verdict = validateNotePatch({ address, blocks: parsedCard.blocks }, task.source, { knownAddresses })
      if (verdict.ok !== true) throw taskFailure('bad-cards', describeNoteCardErrors(verdict.errors))
      accepted += verdict.blocks.length
      for (const block of verdict.blocks) {
        const finalBlock = block.type === 'figure'
          ? await persistNoteFigureImages(block, { config, libraryDir: library.libraryDir, book, code })
          : block
        const signature = blockSignature(finalBlock)
        if (existingSignatures.has(signature)) continue
        if (collected.some(item => blockSignature(item) === signature)) continue
        collected.push(finalBlock)
      }
    }
    if (accepted === 0) throw taskFailure('no-cards', '收入笔记没有输出可用的 qa 块')
    // A figure the answer carried is part of the note card, not a model
    // rewrite: keep the input card's figure blocks and copy their images into
    // the library before the single write below.
    const inputBlocks = task.card !== null && typeof task.card === 'object' && Array.isArray(task.card.blocks)
      ? task.card.blocks : []
    for (const inputBlock of inputBlocks) {
      if (inputBlock === null || typeof inputBlock !== 'object' || inputBlock.type !== 'figure') continue
      const persisted = await persistNoteFigureImages(inputBlock, {
        config,
        libraryDir: library.libraryDir,
        book,
        code,
      })
      const signature = blockSignature(persisted)
      if (existingSignatures.has(signature) || collected.some(item => blockSignature(item) === signature)) continue
      collected.push(persisted)
    }
    const meta = buildNoteIndex(task.source).byAddress.get(task.address)
    const kind = meta === undefined || meta === null
      ? (existing === null ? '' : existing.kind)
      : meta.kind
    if (kind === '') throw taskFailure('bad-cards', '这个地址在 source 里没有卡片类型')
    if (collected.length > 0) {
      const now = Date.now()
      const next = upsertCard(notebook, {
        address: task.address,
        kind,
        ...(meta === undefined || meta === null ? {} : { title: meta.title, page: meta.page }),
        blocks: collected,
      }, now)
      throwIfCancelled(task)
      await writeNotebook(library, book, code, next)
      written = collected.length
      writtenBlocks = collected
    }
    task.cards = [{ address: task.address, blocks: writtenBlocks }]
    task.endedAt = Date.now()
    task.state = 'done'
  } catch (error) {
    // A user cancel is the task's own ending, not a failure: no error object,
    // no failure copy on the client and no failure log entry below.
    if (task.cancelRequested === true) {
      task.state = 'cancelled'
      task.error = null
    } else {
      task.state = 'failed'
      task.error = {
        code: error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'task-failed',
        message: messageOf(error),
      }
    }
    task.endedAt = Date.now()
    if (task.usage === undefined && events.length > 0) task.usage = sumSessionUsage(events)
  } finally {
    task.agent = null
    task.cancelSignal = null
    if (boundPending && task.pending !== null && typeof task.pending.remove === 'function') {
      try {
        await task.pending.remove(sessionId)
      } catch {
        // A stale pending record is harmless; the archived session is ignored by
        // the chapter rows and a retry overwrites the entry.
      }
    }
    archived = await archiveTaskSession(services.workspace, sessionId !== '' ? sessionId : createdSessionId)
    await writeTaskLog(task, {
      output: typeof task.output === 'string' && task.output !== '' ? task.output : output,
      parsed,
      accepted,
      written,
      archived,
      card: { address: task.address, blocks: writtenBlocks.length },
    })
    const key = noteTaskKey(library, book, code)
    if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    const prune = setTimeout(() => {
      tasks.delete(task.id)
      if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    }, NOTE_TASK_TTL_MS)
    if (typeof prune.unref === 'function') prune.unref()
  }
}

/**
 * Run one answer task to completion (2026-12-14, 片 B).
 *
 * Same scaffolding as {@link runAbsorbTask}: one hidden fresh section branch,
 * one followup, a wall-clock timeout, a support log and an archived branch. The
 * difference is the output: a `walk` / `check` answer is prose, so no card
 * contract is parsed and at most one block is written — appended under the
 * 条目's card on a first answer, or swapped in place (same id, same position)
 * on 「重新生成」. A run whose answer is already there writes nothing and still
 * ends `done`; every failure path leaves the notebook untouched.
 * @param {object} task - the registered answer task.
 * @returns {Promise<void>}
 */
async function runAnswerTask(task) {
  const { services, config, library, book, code, chosen, scanMap, chapterText, chapterTitle, bookTitle } = task
  /** @type {{ promise: Promise<void> | null, resolve: ((value?: unknown) => void) | null }} */
  const cancelSignal = { promise: null, resolve: null }
  cancelSignal.promise = new Promise(resolve => { cancelSignal.resolve = resolve })
  task.cancelSignal = cancelSignal
  let sessionId = ''
  let createdSessionId = ''
  let agent = null
  let boundPending = false
  let output = ''
  let written = 0
  let skipped = false
  let archived = false
  let events = []
  /** @type {object[]} */
  let writtenBlocks = []
  try {
    throwIfCancelled(task)
    const currentManifest = await readChapterSessions(library.libraryDir, book, code)
    throwIfCancelled(task)
    const branch = await withTimeout(ensureBranchSession({
      agents: services.agents,
      sessionQuery: services.query,
      presets: services.presets,
      workspace: services.workspace,
      libraryDir: library.libraryDir,
      book,
      code,
      cwd: config.dataDir,
      manifest: currentManifest ?? task.manifest,
      mode: 'guide',
      brief: '',
      fresh: true,
      section: true,
      chapterText: chosen.scan ? '' : chapterText,
      scan: chosen.scan,
      scanMap: chosen.scan ? scanMap : '',
      agentOptions: task.model,
      newId: () => {
        createdSessionId = `session-${randomUUID()}`
        task.sessionId = createdSessionId
        return createdSessionId
      },
    }), NOTE_TASK_SETUP_TIMEOUT_MS, () => {}, '任务会话启动超时，请重试')
    sessionId = branch.sessionId
    createdSessionId = sessionId
    task.sessionId = sessionId
    if (branch.briefApplied !== true) {
      // The chapter rides in the hidden system section; without it the answer
      // would have no 原文 to work from.
      throw taskFailure('section-failed', '章节全文没有注入任务会话，请重试')
    }
    agent = typeof services.agents.get === 'function' ? services.agents.get(sessionId) : null
    if (agent === null || agent === undefined) {
      throw taskFailure('session-unavailable', '任务会话没有启动')
    }
    if (typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      throw taskFailure('session-unavailable', '任务会话缺少 followup/whenIdle')
    }
    // The same live-turn handle a user cancel reaches, exactly like a generate.
    task.agent = agent
    throwIfCancelled(task)
    if (task.pending !== null && typeof task.pending.put === 'function') {
      try {
        await task.pending.put(sessionId, {
          title: `[${book} ${code}] 答案`.slice(0, 200),
          bookId: book,
          code,
          mode: 'guide',
        })
        boundPending = true
      } catch {
        // The prompt carries the 条目 itself; a scan chapter's page reads would
        // fail without the intent, and the model reports that in its turn.
      }
    }
    throwIfCancelled(task)
    task.state = 'running'
    const built = answerTaskPrompt({
      action: task.action,
      entry: task.entry,
      example: task.example,
      examples: task.examples,
      bookTitle,
      chapterTitle,
    })
    task.prompt = built.prompt
    task.section = {
      kind: chosen.scan ? 'scan-map' : 'chapter-text',
      chars: chosen.scan ? scanMap.length : chapterText.length,
    }
    agent.followup({
      role: 'user',
      id: `pdfdesk-${randomUUID()}`,
      content: [{ type: 'text', text: built.prompt }],
      source: { kind: 'user' },
    })
    await withTimeout(Promise.race([agent.whenIdle(), cancelSignal.promise]), NOTE_TASK_TIMEOUT_MS, () => {
      if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
    })
    // Same rule as a generation: a stopped turn writes no answer.
    throwIfCancelled(task)
    try {
      events = await readSessionEvents(services.query, sessionId)
    } catch (error) {
      throw taskFailure('session-log-failed', `读不到任务会话日志：${messageOf(error)}`)
    }
    output = finalAssistantText(events)
    task.output = output
    task.usage = sumSessionUsage(events)
    const turnFailure = turnFailureOf(events)
    if (turnFailure !== '') throw taskFailure('turn-failed', turnFailure)
    const text = answerTextOf(output)
    if (text === '') throw taskFailure('empty-output', '模型没有输出答案，请重试')
    if (task.action === 'walk' && Array.isArray(task.examples) && task.examples.length > 0) {
      let chosen = null
      try { chosen = JSON.parse(text) } catch { chosen = null }
      const exampleId = isRecord(chosen) && typeof chosen.exampleId === 'string' ? chosen.exampleId.trim() : ''
      const newProof = isRecord(chosen) && typeof chosen.proof === 'string'
      if (newProof && (exampleId === '' || !task.examples.some(item => isRecord(item) && item.id === exampleId))) {
        throw taskFailure('bad-example', '按例子的证明必须从本章候选真实例子里选择一个例子（exampleId 不合法）')
      }
    }

    // One write at the end: the answer belongs under the 条目's card. Several
    // answers may be in flight for one chapter (walk + check), so serialize
    // this short tail and re-read inside it; otherwise the second writer
    // would merge into a notebook copy from before the first writer.
    const writeKey = noteTaskKey(library, book, code)
    await withAnswerWrite(writeKey, async () => {
      const now = Date.now()
      const notebook = await readNotebook(library, book, code)
      const meta = buildNoteIndex(task.source).byAddress.get(task.address)
      const card = cardOf(notebook, task.address)
      const blocks = card !== null && Array.isArray(card.blocks) ? card.blocks : []
      const block = { type: task.action, text }
      if (task.replace === true) {
        // 「重新生成」 swaps the one block the page still shows: same id, same
        // position, nothing appended. A block the reader deleted meanwhile is not
        // recreated under a new id — that would read as a second answer.
        const blockId = task.blockId
        const known = blockId !== '' && blocks.some(item => isRecord(item) && item.id === blockId)
        if (!known) throw taskFailure('bad-block', '要重新生成的答案已经不存在了，刷新后再试')
        const next = replaceBlock(notebook, task.address, blockId, block, now)
        if (next !== notebook) {
          throwIfCancelled(task)
          await writeNotebook(library, book, code, next)
          written = 1
          const after = cardOf(next, task.address)
          writtenBlocks = (after !== null && Array.isArray(after.blocks) ? after.blocks : [])
            .filter(item => isRecord(item) && item.id === blockId)
        }
      } else if (!blocks.some(item => isRecord(item) && item.type === task.action)) {
        const kind = meta === undefined || meta === null ? (card === null ? '' : card.kind) : meta.kind
        if (kind === '') throw taskFailure('bad-cards', '这个地址在 source 里没有卡片类型')
        const next = upsertCard(notebook, {
          address: task.address,
          kind,
          ...(meta === undefined || meta === null ? {} : { title: meta.title, page: meta.page }),
          blocks: [block],
        }, now)
        throwIfCancelled(task)
        await writeNotebook(library, book, code, next)
        written = 1
        const after = cardOf(next, task.address)
        writtenBlocks = (after !== null && Array.isArray(after.blocks) ? after.blocks : [])
          .filter(item => isRecord(item) && item.type === task.action)
          .slice(-1)
      } else {
        // The answer landed between the preflight guard and this read: the run is
        // done and nothing is written twice.
        skipped = true
      }
      if (written > 0) task.cards = [{ address: task.address, blocks: writtenBlocks }]
    })
    task.endedAt = Date.now()
    task.state = 'done'
  } catch (error) {
    // A user cancel is the task's own ending, not a failure: no error object,
    // no failure copy on the client and no failure log entry below.
    if (task.cancelRequested === true) {
      task.state = 'cancelled'
      task.error = null
    } else {
      task.state = 'failed'
      task.error = {
        code: error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'task-failed',
        message: messageOf(error),
      }
    }
    task.endedAt = Date.now()
    if (task.usage === undefined && events.length > 0) task.usage = sumSessionUsage(events)
  } finally {
    task.agent = null
    task.cancelSignal = null
    if (boundPending && task.pending !== null && typeof task.pending.remove === 'function') {
      try {
        await task.pending.remove(sessionId)
      } catch {
        // A stale pending record is harmless; the archived session is ignored by
        // the chapter rows and a retry overwrites the entry.
      }
    }
    archived = await archiveTaskSession(services.workspace, sessionId !== '' ? sessionId : createdSessionId)
    await writeTaskLog(task, {
      output: typeof task.output === 'string' && task.output !== '' ? task.output : output,
      parsed: null,
      accepted: written,
      written,
      archived,
      skipped,
      card: { address: task.address, blocks: written },
    })
    const key = noteTaskKey(library, book, code)
    removeActiveAnswer(key, task.id)
    const prune = setTimeout(() => {
      tasks.delete(task.id)
      removeActiveAnswer(key, task.id)
    }, NOTE_TASK_TTL_MS)
    if (typeof prune.unref === 'function') prune.unref()
  }
}

/**
 * Run one locate task to completion (2026-12-14).
 *
 * Same scaffolding as {@link runAnswerTask} — one hidden fresh section branch,
 * one followup, a wall-clock timeout, a support log and an archived branch —
 * and a different question: the turn names the printed item the answer belongs
 * to, and the run writes that answer as one `qa` card under it. The address is
 * read from the model's `地址：` line and then checked twice (`isNoteAddress`
 * and the chapter index); an empty or unknown address fails the task with
 * `address-unknown` and writes nothing, because a card under the wrong 条目 is
 * worse than a card the reader has to place again.
 *
 * A run whose card already carries this exact block (the reader pressed 「收入」
 * twice) writes nothing and still ends `done` with the address and the title,
 * so the client can open the saved note page either way.
 * @param {object} task - the registered locate task.
 * @returns {Promise<void>}
 */
async function runLocateTask(task) {
  const { services, config, library, book, code, chosen, scanMap, chapterText, chapterTitle, bookTitle } = task
  /** @type {{ promise: Promise<void> | null, resolve: ((value?: unknown) => void) | null }} */
  const cancelSignal = { promise: null, resolve: null }
  cancelSignal.promise = new Promise(resolve => { cancelSignal.resolve = resolve })
  task.cancelSignal = cancelSignal
  let sessionId = ''
  let createdSessionId = ''
  let agent = null
  let boundPending = false
  let output = ''
  let written = 0
  let skipped = false
  let archived = false
  let events = []
  /** @type {object[]} */
  let writtenBlocks = []
  try {
    throwIfCancelled(task)
    const currentManifest = await readChapterSessions(library.libraryDir, book, code)
    throwIfCancelled(task)
    const branch = await withTimeout(ensureBranchSession({
      agents: services.agents,
      sessionQuery: services.query,
      presets: services.presets,
      workspace: services.workspace,
      libraryDir: library.libraryDir,
      book,
      code,
      cwd: config.dataDir,
      manifest: currentManifest ?? task.manifest,
      mode: 'guide',
      brief: '',
      fresh: true,
      section: true,
      chapterText: chosen.scan ? '' : chapterText,
      scan: chosen.scan,
      scanMap: chosen.scan ? scanMap : '',
      agentOptions: task.model,
      newId: () => {
        createdSessionId = `session-${randomUUID()}`
        task.sessionId = createdSessionId
        return createdSessionId
      },
    }), NOTE_TASK_SETUP_TIMEOUT_MS, () => {}, '任务会话启动超时，请重试')
    sessionId = branch.sessionId
    createdSessionId = sessionId
    task.sessionId = sessionId
    if (branch.briefApplied !== true) {
      // The chapter rides in the hidden system section; a locate turn without it
      // would have only the address index to judge from.
      throw taskFailure('section-failed', '章节全文没有注入任务会话，请重试')
    }
    agent = typeof services.agents.get === 'function' ? services.agents.get(sessionId) : null
    if (agent === null || agent === undefined) {
      throw taskFailure('session-unavailable', '任务会话没有启动')
    }
    if (typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      throw taskFailure('session-unavailable', '任务会话缺少 followup/whenIdle')
    }
    // The same live-turn handle a user cancel reaches, exactly like a generate.
    task.agent = agent
    throwIfCancelled(task)
    if (task.pending !== null && typeof task.pending.put === 'function') {
      try {
        await task.pending.put(sessionId, {
          title: `[${book} ${code}] 落点`.slice(0, 200),
          bookId: book,
          code,
          mode: 'guide',
        })
        boundPending = true
      } catch {
        // The prompt carries the index and both texts; a scan chapter's page
        // reads would fail without the intent, and the model reports that in
        // its turn.
      }
    }
    throwIfCancelled(task)
    task.state = 'running'
    const built = locateTaskPrompt({
      source: task.source,
      text: task.text,
      hint: task.hint,
      bookTitle,
      chapterTitle,
    })
    task.prompt = built.prompt
    task.section = {
      kind: chosen.scan ? 'scan-map' : 'chapter-text',
      chars: chosen.scan ? scanMap.length : chapterText.length,
    }
    agent.followup({
      role: 'user',
      id: `pdfdesk-${randomUUID()}`,
      content: [{ type: 'text', text: built.prompt }],
      source: { kind: 'user' },
    })
    await withTimeout(Promise.race([agent.whenIdle(), cancelSignal.promise]), NOTE_TASK_TIMEOUT_MS, () => {
      if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
    })
    // Same rule as a generation: a stopped turn writes no card.
    throwIfCancelled(task)
    try {
      events = await readSessionEvents(services.query, sessionId)
    } catch (error) {
      throw taskFailure('session-log-failed', `读不到任务会话日志：${messageOf(error)}`)
    }
    output = finalAssistantText(events)
    task.output = output
    task.usage = sumSessionUsage(events)
    const turnFailure = turnFailureOf(events)
    if (turnFailure !== '') throw taskFailure('turn-failed', turnFailure)
    if (output === '') throw taskFailure('empty-output', '模型没有给出落点，请重试')

    // The one thing this turn produces, read strictly: `地址：` decides, and the
    // address has to be a real P4 address of THIS chapter. Both checks are the
    // documented double check; neither is allowed to fall back to a guess.
    const index = buildNoteIndex(task.source)
    const located = parseLocateAnswer(output)
    const meta = index.byAddress.get(located.address)
    if (!isNoteAddress(located.address) || meta === undefined) {
      throw taskFailure('address-unknown', located.address === ''
        ? '模型没有给出落点（地址留空），这张卡没有写进笔记'
        : `模型给的落点不在本章的地址索引里：${located.address.slice(0, 200)}`)
    }
    const printed = typeof meta.title === 'string' ? meta.title.trim() : ''
    const title = printed === '' ? located.label : printed

    // One write at the end: the answer becomes one `qa` card under that 条目.
    // `question` is the reader's own words (that is what the card is for), and
    // `answer` is the answer the note was made from — capped at the same field
    // size the block contract and the store use, so a long answer is stored as
    // far as a field can hold instead of failing the card.
    const notebook = await readNotebook(library, book, code)
    const knownAddresses = (Array.isArray(notebook.cards) ? notebook.cards : [])
      .map(item => (isRecord(item) ? item.address : ''))
      .filter(item => typeof item === 'string' && item !== '')
    const verdict = validateNotePatch({
      address: located.address,
      blocks: [{
        type: 'qa',
        fields: {
          question: task.hint,
          answer: stripNoteProtocolFences(String(task.text)).slice(0, NOTE_FIELD_LIMIT),
        },
      }],
    }, task.source, { knownAddresses })
    if (verdict.ok !== true) throw taskFailure('bad-cards', describeNoteCardErrors(verdict.errors))
    const existing = cardOf(notebook, located.address)
    const existingBlocks = existing !== null && Array.isArray(existing.blocks) ? existing.blocks : []
    if (verdict.blocks.every(block => existingBlocks.some(item => blockSignature(item) === blockSignature(block)))) {
      // The same answer is already filed under this 条目 (a second 「收入」, or the
      // retry of a task whose response the client missed): nothing is written.
      skipped = true
    } else {
      const now = Date.now()
      const next = upsertCard(notebook, {
        address: located.address,
        kind: meta.kind,
        ...(printed === '' ? {} : { title: meta.title }),
        ...(Number(meta.page) > 0 ? { page: Math.round(Number(meta.page)) } : {}),
        blocks: verdict.blocks,
      }, now)
      throwIfCancelled(task)
      await writeNotebook(library, book, code, next)
      written = verdict.blocks.length
      writtenBlocks = verdict.blocks
    }
    // The address and its printed name are the run's result; a waiting/failed
    // task has neither, so the client never reads a half result.
    task.address = located.address
    task.title = title
    if (written > 0) task.cards = [{ address: located.address, blocks: writtenBlocks }]
    task.endedAt = Date.now()
    task.state = 'done'
  } catch (error) {
    // A user cancel is the task's own ending, not a failure: no error object,
    // no failure copy on the client and no failure log entry below.
    if (task.cancelRequested === true) {
      task.state = 'cancelled'
      task.error = null
    } else {
      task.state = 'failed'
      task.error = {
        code: error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'task-failed',
        message: messageOf(error),
      }
    }
    task.endedAt = Date.now()
    if (task.usage === undefined && events.length > 0) task.usage = sumSessionUsage(events)
  } finally {
    task.agent = null
    task.cancelSignal = null
    if (boundPending && task.pending !== null && typeof task.pending.remove === 'function') {
      try {
        await task.pending.remove(sessionId)
      } catch {
        // A stale pending record is harmless; the archived session is ignored by
        // the chapter rows and a retry overwrites the entry.
      }
    }
    archived = await archiveTaskSession(services.workspace, sessionId !== '' ? sessionId : createdSessionId)
    await writeTaskLog(task, {
      output: typeof task.output === 'string' && task.output !== '' ? task.output : output,
      parsed: null,
      accepted: written,
      written,
      archived,
      skipped,
      card: { address: task.address ?? '', blocks: writtenBlocks.length },
    })
    const key = noteTaskKey(library, book, code)
    if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    const prune = setTimeout(() => {
      tasks.delete(task.id)
      if (activeTasks.get(key) === task.id) activeTasks.delete(key)
    }, NOTE_TASK_TTL_MS)
    if (typeof prune.unref === 'function') prune.unref()
  }
}

/**
 * The public name of one task kind.
 *
 * `generate` stays the fallback so an unknown kind is never invented as a new
 * one; the three additive kinds (`absorb`, `answer`, `locate`) keep their own
 * names because the client renders a different row per kind.
 * @param {unknown} kind - the registry's kind.
 * @returns {'generate' | 'absorb' | 'answer' | 'locate'} the public kind.
 */
function publicKindOf(kind) {
  if (kind === 'absorb' || kind === 'answer' || kind === 'locate') return kind
  return 'generate'
}

/**
 * The public shape of one task.
 * @param {object} task - the registered task.
 * @returns {object} `{ id, kind, book, code, state, cards?, progress?, warnings?, error?, truncated?, usage?, startedAt, endedAt? }`.
 */
function publicTask(task) {
  const value = {
    id: task.id,
    kind: publicKindOf(task.kind),
    book: task.book,
    code: task.code,
    state: task.state,
    startedAt: task.startedAt,
  }
  // An answer task names the button and the 条目 it answers: both note-page
  // buttons run this same kind, so the tab has to know which one it follows.
  if (value.kind === 'answer') {
    value.action = task.action
    value.address = task.address
  }
  // A locate task's whole result is where the answer landed and what that 条目
  // is printed as (2026-12-14). Both exist only after the address passed the
  // double check, so a failed task reports neither and the client never reads a
  // half result.
  if (value.kind === 'locate') {
    if (typeof task.address === 'string' && task.address !== '') value.address = task.address
    if (typeof task.title === 'string' && task.title !== '') value.title = task.title
  }
  if (Array.isArray(task.cards) && task.cards.length > 0) value.cards = task.cards
  // Progress exists from `running` onward: it starts at zero before the first
  // token, grows with the live stream, and a finished task keeps the final
  // amount. A waiting/absorb task still adds no empty object.
  if (isRecord(task.progress)) value.progress = task.progress
  // Tolerated-but-skipped cards, with their input line: a done task can say
  // 「已跳过 N 张」 instead of pretending the batch had no holes.
  if (Array.isArray(task.warnings) && task.warnings.length > 0) value.warnings = task.warnings
  if (task.error !== undefined && task.error !== null) value.error = task.error
  if (task.truncated === true) value.truncated = true
  if (task.usage !== undefined && task.usage !== null) value.usage = task.usage
  if (Number.isFinite(task.endedAt)) value.endedAt = task.endedAt
  // A generation task reports its coverage once the runner has computed it
  // (null while waiting/running): the page can then name the addresses that
  // never got a card instead of leaving them silently 「待写」.
  if (value.kind === 'generate') value.coverage = isRecord(task.coverage) ? task.coverage : null
  // Additive only for a section run: a default (full-chapter) task keeps the
  // exact shape an older client already reads.
  if (task.scope === 'section' && isRecord(task.target)) {
    value.scope = 'section'
    value.section = {
      id: task.target.id,
      number: task.target.number,
      title: task.target.title,
      page: task.target.page,
      pageEnd: task.target.pageEnd,
    }
  }
  if (value.kind === 'generate') {
    const process = publicNoteProcess(task)
    if (process !== undefined) value.process = process
    const draftCount = Array.isArray(task.stagedCards) ? task.stagedCards.length : 0
    if (draftCount > 0) {
      value.draft = {
        count: draftCount,
        total: isRecord(task.process) && Number.isFinite(task.process.total) ? task.process.total : 0,
        resumable: (task.state === 'failed' || task.state === 'cancelled') && task.kind === 'generate',
      }
    }
    if (Array.isArray(task.only) && task.only.length > 0) value.only = [...task.only]
  }
  return value
}

/**
 * Read one task's status.
 * @param {string} taskId - the task id.
 * @returns {object | null} the public task, or null when unknown/expired.
 */
export function readNoteTask(taskId) {
  if (typeof taskId !== 'string' || taskId === '') return null
  const task = tasks.get(taskId)
  return task === undefined ? null : publicTask(task)
}

/**
 * Internal read for the optional user-triggered retrospective. Unlike the
 * HTTP status shape this carries the model route and the live process record;
 * the route must not expose it directly.
 * @param {string} taskId - the finished task.
 * @returns {{ state: string, process: object | null, error: object | null, model: object | null } | null} the review source.
 */
export function readNoteTaskForReview(taskId) {
  if (typeof taskId !== 'string' || taskId === '') return null
  const task = tasks.get(taskId)
  if (task === undefined) return null
  return {
    state: typeof task.state === 'string' ? task.state : '',
    process: isRecord(task.process) ? task.process : null,
    error: isRecord(task.error) ? task.error : null,
    model: isRecord(task.model) ? task.model : null,
  }
}

/**
 * The answer runs one chapter is waiting on right now.
 *
 * 2026-12-14 (片 E): the note page shows a placeholder where an answer will
 * land. The page is rendered by the Host, so the Host asks its own registry —
 * no client-side injection, no extra request. Only a live (`waiting` or
 * `running`) `answer` task counts, and only one entry per action/address pair,
 * so a page cannot grow two placeholders for one pending answer.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Array<{ action: 'walk' | 'check', address: string }>} the pending answers.
 */
export function pendingAnswers(book, code) {
  const wantedBook = typeof book === 'string' ? book : ''
  const wantedCode = typeof code === 'string' ? code : ''
  if (wantedBook === '' || wantedCode === '') return []
  /** @type {Array<{ action: 'walk' | 'check', address: string }>} */
  const found = []
  const seen = new Set()
  for (const task of tasks.values()) {
    if (task.kind !== 'answer' || task.book !== wantedBook || task.code !== wantedCode) continue
    if (task.state !== 'waiting' && task.state !== 'running') continue
    const action = task.action === 'check' ? 'check' : 'walk'
    const address = typeof task.address === 'string' ? task.address : ''
    if (address === '') continue
    const key = `${action}|${address}`
    if (seen.has(key)) continue
    seen.add(key)
    found.push({ action, address })
  }
  return found
}

/** The states a support log can hold: the runner writes one only when a run ends. */
const TERMINAL_NOTE_STATES = new Set(['done', 'failed', 'cancelled'])

/**
 * Rebuild one finished task's public shape from its support log.
 *
 * The in-memory registry is empty after a Host restart and ages out after the
 * finished-task TTL, but the log under `config.dataDir/note-tasks` survives
 * both. The status route asks this for the exact shape {@link publicTask}
 * returned in memory, so a tab that still follows the id reads the real
 * terminal state instead of `unknown-task`.
 *
 * A log is written once, when the run ends; a record whose `state` is not
 * terminal is not answerable here. The log's `cards` field is a count summary
 * (`parsed`/`accepted`/`blocksWritten`), not the public preview array — no card
 * body is logged — so a rebuilt task carries no `cards`; a done tab renders the
 * notebook's saved page. The log's `section` describes the input text, while
 * the public `section` names a section target, so it is rebuilt from the
 * logged `target`.
 * @param {string} taskId - the task id the client asked for (also the file name).
 * @param {object | null} log - the record `readNoteLog` returned.
 * @returns {object | null} the public terminal task, or null when the record is not one.
 */
export function noteTaskFromLog(taskId, log) {
  if (typeof taskId !== 'string' || taskId === '') return null
  if (!isRecord(log)) return null
  const state = typeof log.state === 'string' ? log.state : ''
  if (!TERMINAL_NOTE_STATES.has(state)) return null
  const startedAt = typeof log.startedAt === 'number' && Number.isFinite(log.startedAt) ? log.startedAt : 0
  const endedAt = typeof log.endedAt === 'number' && Number.isFinite(log.endedAt) ? log.endedAt : 0
  const value = {
    id: taskId,
    kind: publicKindOf(log.kind),
    book: typeof log.book === 'string' ? log.book : '',
    code: typeof log.code === 'string' ? log.code : '',
    state,
    startedAt,
  }
  // Same two fields a live answer task names (片 B): the log is what a Host
  // restart falls back to, and the tab must still know the button and the 条目.
  if (value.kind === 'answer') {
    value.action = typeof log.action === 'string' ? log.action : ''
    value.address = typeof log.address === 'string' ? log.address : ''
  }
  // Same fields a live locate task reports: a restart must not turn a placed
  // card back into an unknown one.
  if (value.kind === 'locate') {
    if (typeof log.address === 'string' && log.address !== '') value.address = log.address
    if (typeof log.title === 'string' && log.title !== '') value.title = log.title
  }
  // Same optional fields and order as `publicTask`: a field the log does not
  // carry is simply absent, never invented as an empty object.
  if (Array.isArray(log.warnings) && log.warnings.length > 0) value.warnings = log.warnings
  if (isRecord(log.error)) value.error = log.error
  if (log.truncated === true) value.truncated = true
  if (log.usage !== undefined && log.usage !== null) value.usage = log.usage
  if (endedAt > 0) value.endedAt = endedAt
  // Same coverage `publicTask` reports: a tab that outlived a Host restart must
  // still read how many of the run's addresses never got a card.
  if (value.kind === 'generate' && isRecord(log.coverage)) value.coverage = log.coverage
  if (value.kind === 'generate' && isRecord(log.process)) value.process = log.process
  if (value.kind === 'generate' && Array.isArray(log.only) && log.only.length > 0) value.only = log.only
  if (value.kind === 'generate') {
    const draftCount = Array.isArray(log.draftCards) ? log.draftCards.length : 0
    if (draftCount > 0) {
      value.draft = {
        count: draftCount,
        total: isRecord(log.process) && Number.isFinite(log.process.total) ? log.process.total : 0,
        resumable: state === 'failed' || state === 'cancelled',
      }
    }
  }
  if (log.scope === 'section' && isRecord(log.target)) {
    value.scope = 'section'
    value.section = {
      id: log.target.id,
      number: log.target.number,
      title: log.target.title,
      page: log.target.page,
      pageEnd: log.target.pageEnd,
    }
  }
  return value
}

/**
 * Stop one waiting/running note task at the user's request.
 *
 * This marks the task (`cancelRequested`) and asks the live turn to end with
 * the same `agent.cancel({ kind: 'user' })` the run timeout uses. It also
 * resolves the run's cancel signal, so the stop never waits for an agent that
 * is slow to report idle — the 15-minute timeout is not the fallback for a
 * user's 「停止」. The runner is what finishes the job: its next `await`
 * boundary throws, its catch records the terminal `cancelled` state instead of
 * `failed`, and its `finally` does what every ending does — archive the branch
 * (`stopActivity: true`), write the support log (`state: 'cancelled'`, no
 * error) and release the chapter's single-flight slot. Nothing of a stopped
 * run is written to the notebook.
 *
 * The response therefore still says `waiting`/`running` when the cancel only
 * just landed: the client shows 「正在停止…」 until a poll reports `cancelled`.
 * That keeps a second generation from starting while the first branch is still
 * being archived (the slot is held until the runner's finally).
 *
 * Idempotent: repeating the call on the same task reports the same success and
 * never reaches the agent twice. Unknown ids and tasks that already reached
 * `done`/`failed` are `{ ok: false, reason: 'not-running' }`, never a throw.
 * @param {string} taskId - the id `startNoteTask` returned.
 * @returns {{ ok: true, task: object } | { ok: false, reason: string }} the task now stopping, or why it cannot.
 */
export function cancelNoteTask(taskId) {
  if (typeof taskId !== 'string' || taskId === '') return { ok: false, reason: 'not-running' }
  const task = tasks.get(taskId)
  if (task === undefined) return { ok: false, reason: 'not-running' }
  if (task.state !== 'waiting' && task.state !== 'running') {
    // A cancelled task is the idempotent repeat: the same answer, no work.
    return task.state === 'cancelled'
      ? { ok: true, task: publicTask(task) }
      : { ok: false, reason: 'not-running' }
  }
  // Already asked to stop and still unwinding: report the same success without
  // reaching the agent a second time.
  if (task.cancelRequested === true) return { ok: true, task: publicTask(task) }
  task.cancelRequested = true
  task.cancelAt = Date.now()
  task.error = null
  if (typeof task.services?.toolVisibilityChanged === 'function') {
    // Do not let a later step keep seeing note_cards_put after the user stops
    // this generation. The registry update itself is synchronous.
    void Promise.resolve(task.services.toolVisibilityChanged(task.sessionId)).catch(() => {})
  }
  // Stop the run's wait for the turn now. The turn is asked to abort below, and
  // the ending's archive (`stopActivity: true`) is what makes sure it does not
  // outlive the task; a slow or silent `whenIdle` must not become the 15-minute
  // timeout the user was trying to escape.
  if (task.cancelSignal !== null && task.cancelSignal !== undefined
    && typeof task.cancelSignal.resolve === 'function') {
    task.cancelSignal.resolve()
  }
  // `waiting` may not hold an agent yet (the branch is still being created):
  // ask the registry once anyway, so a cancel during setup stops the turn the
  // moment that agent exists instead of waiting for the setup deadline.
  let agent = task.agent ?? null
  if (agent === null && typeof task.sessionId === 'string' && task.sessionId !== '') {
    try {
      agent = typeof task.services.agents.get === 'function' ? task.services.agents.get(task.sessionId) : null
    } catch {
      agent = null
    }
  }
  if (agent !== null && typeof agent.cancel === 'function') {
    try {
      agent.cancel({ kind: 'user' })
    } catch {
      // Best-effort, exactly like the timeout path: the runner's own checks
      // still keep the stopped answer out of the notebook.
    }
  }
  return { ok: true, task: publicTask(task) }
}

/**
 * Forget every task and single-flight slot. Only the tests call this;
 * production relies on the process lifetime and the finished-task TTL.
 * @returns {void}
 */
export function resetNoteTasks() {
  tasks.clear()
  activeTasks.clear()
  activeAnswers.clear()
  answerWriteChains.clear()
  startingTasks.clear()
  noteSessionTasks.clear()
}

/**
 * Open the usage-summary breaker and clear its streak. Only the tests call
 * this; in production the breaker lives and dies with the process, so a
 * restart is the recovery path.
 * @returns {void}
 */
export function resetUsageSummaryBreaker() {
  usageFailureStreak = 0
  usageCooldownUntil = 0
}

/**
 * The live task(s) of one chapter, when they should answer this start.
 *
 * generate + generate keeps N2's single-flight (the second POST gets the same
 * `taskId`). An answer click is the same question only when it names the same
 * button at the same address: that repeat joins the live task, so a double click
 * costs one turn, not two (2026-12-14, 片 B). Two *different* answer questions —
 * walk and check at one address, or an answer at two addresses — are independent
 * and run together; their final writes are serialized by {@link withAnswerWrite}.
 * A locate request is the same question only when it carries the same answer and
 * the same reader's words, so a repeated 「收入」 of one exchange joins the live
 * task (2026-12-14). A generate, an absorb or a locate is still refused while any
 * answer runs (and an answer is refused while one of those runs): an absorb
 * rewrites one card while a generation rewrites the whole notebook, so those
 * kinds must not interleave with each other or with answers. A locate for
 * another exchange is refused as before.
 * @param {object | null | undefined} library - the active library.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {'generate' | 'absorb' | 'answer' | 'locate'} kind - the incoming kind.
 * @param {{ action?: unknown, address?: unknown, text?: unknown, hint?: unknown } | null} [request] - the answer request (`action`/`address`) or the locate request (`text`/`hint`).
 * @returns {{ taskId: string } | { refusal: { ok: false, status: number, code: string, message: string } } | null} the live task, a refusal, or null.
 */
function liveStartOf(library, book, code, kind, request = null) {
  const key = noteTaskKey(library, book, code)
  /** @type {object[]} */
  const live = []
  const primary = activeTasks.get(key)
  if (primary !== undefined) {
    const task = tasks.get(primary)
    if (task !== undefined && (task.state === 'waiting' || task.state === 'running')) live.push(task)
    else activeTasks.delete(key)
  }
  const answerIds = activeAnswers.get(key)
  if (answerIds !== undefined) {
    for (const id of [...answerIds]) {
      const task = tasks.get(id)
      if (task !== undefined && (task.state === 'waiting' || task.state === 'running')) live.push(task)
      else answerIds.delete(id)
    }
    if (answerIds.size === 0) activeAnswers.delete(key)
  }
  if (live.length === 0) return null
  if (kind === 'answer') {
    const wanted = isRecord(request) ? request : {}
    const action = answerActionOf(wanted.action)
    const address = typeof wanted.address === 'string' ? wanted.address.trim() : ''
    if (live.some(task => task.kind !== 'answer')) {
      return { refusal: refuse(409, 'busy', '这一章正在生成笔记、收入笔记或定位落点，等它完成后再试') }
    }
    const same = live.find(task => task.kind === 'answer'
      && typeof task.action === 'string' && task.action === action
      && typeof task.address === 'string' && task.address === address)
    return same === undefined ? null : { taskId: same.id }
  }
  if (kind === 'locate') {
    const wanted = isRecord(request) ? request : {}
    const hint = typeof wanted.hint === 'string' ? wanted.hint.trim() : ''
    const answer = typeof wanted.text === 'string' ? wanted.text.trim() : ''
    const same = live.find(task => task.kind === 'locate'
      && typeof task.hint === 'string' && task.hint === hint
      && typeof task.text === 'string' && task.text === answer)
    if (same !== undefined) return { taskId: same.id }
    return { refusal: refuse(409, 'busy', '这一章正在生成笔记、收入笔记或定位另一个落点，等它完成后再试') }
  }
  if (kind === 'generate' && live.every(task => task.kind === 'generate')) {
    return { taskId: live[0].id }
  }
  return { refusal: refuse(409, 'busy', '这一章正在生成或收入笔记，等它完成后再试') }
}

/**
 * Start one note task, or return the chapter's live one.
 *
 * The preflight is synchronous with respect to a chapter: a second POST while
 * the first is still checking preconditions shares its promise, and a POST for
 * a chapter that already waits/runs gets the same `taskId` back (single-flight)
 * for a generation, for the same answer click and for the same locate request.
 * A different answer click (another button or address) is its own question and
 * starts its own answer task; the two run together and their final writes are
 * serialized. An absorb start, a locate for another exchange, a generate or a
 * locate while an answer runs, and an answer while a generate/absorb/locate
 * runs, are refused with 409 `busy` (see {@link liveStartOf}).
 *
 * A `generate` start may carry `replace: true`: the run swaps the stored
 * `guide-card` / `guide-derivation` classes this answer writes instead of only
 * filling the classes the card is missing, while `qa`/`exercise` and the
 * pruning state stay put. The default (`false`) keeps the additive N2 merge,
 * so an older client sees no change.
 * @param {{
 *   kind?: 'generate' | 'absorb' | 'answer' | 'locate', library: object, book: string, code: string, chapter: object,
 *   bookTitle?: string, chapterTitle?: string, choice?: object | null,
 *   card?: object | null, replace?: boolean,
 *   action?: 'walk' | 'check', address?: string, blockId?: string,
 *   text?: string, hint?: string,
 *   scope?: string, section?: string, only?: string[],
 *   chapterPdf: (library: object, book: string, code: string) => Promise<string | null>,
 *   pending?: { put: Function, remove: Function } | null,
 *   afterNoteReady?: (info: { book: string, code: string, taskId: string }) => (Promise<unknown> | unknown),
 *   services: { agents: object, query: object, workspace?: object, presets?: object, agentOptions?: Function },
 *   config: { dataDir: string },
 * }} input - the chapter, its services and paths.
 *   `scope: 'section'` plus `section` (an id like `s-1.2` or a number like
 *   `1.2`) asks for one section only; it reuses the whole generation and only
 *   narrows the address index, the chapter text and the write filter.
 *   `only` (at most 200 addresses already in the chapter's source) asks for
 *   exactly those addresses — 「只补缺的」 — and intersects with the section
 *   window; an empty array means no restriction.
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the task id or the refusal.
 */
export async function startNoteTask(input) {
  const book = typeof input.book === 'string' ? input.book : ''
  const code = typeof input.code === 'string' ? input.code : ''
  const kind = input.kind === 'absorb'
    ? 'absorb'
    : input.kind === 'answer' ? 'answer' : input.kind === 'locate' ? 'locate' : 'generate'
  // A locate request carries the chat answer exactly as the bubble received it,
  // protocol fences included. Strip them before everything else reads the text
  // (single-flight match, preflight size check, prompt and stored answer), so
  // one task and its retry see the same clean answer (2026-12-15).
  if (kind === 'locate' && typeof input.text === 'string') {
    input = { ...input, text: stripNoteProtocolFences(input.text) }
  }
  // `scope` is additive: absent means the whole chapter, exactly as before. An
  // explicit unknown value is refused instead of silently starting a (much more
  // expensive) whole-chapter run.
  const scopeInput = input.scope
  if (scopeInput !== undefined && scopeInput !== null && scopeInput !== '' && scopeInput !== 'full' && scopeInput !== 'section') {
    return refuse(400, 'invalid-scope', 'scope 只能是 full 或 section')
  }
  const scope = scopeInput === 'section' ? 'section' : 'full'
  // `only` is additive: a caller that names addresses asks for exactly those
  // (「只补缺的」). The shape is settled here; whether each address exists in
  // this chapter's source is settled once that source is built.
  const onlyInput = input.only
  let only = null
  if (onlyInput !== undefined && onlyInput !== null) {
    if (!Array.isArray(onlyInput)) return refuse(400, 'bad-only', 'only 必须是地址数组')
    if (onlyInput.length > 200) return refuse(400, 'bad-only', 'only 最多 200 个地址')
    if (onlyInput.some(address => typeof address !== 'string' || address.trim() === '')) {
      return refuse(400, 'bad-only', 'only 里每一项都必须是非空地址')
    }
    // An empty array means "no restriction": the whole-chapter run is unchanged.
    only = onlyInput.length === 0 ? null : [...new Set(onlyInput.map(address => address.trim()))]
  }
  const pending = input.pending !== null && input.pending !== undefined && typeof input.pending === 'object' ? input.pending : null
  const live = liveStartOf(input.library, book, code, kind, input)
  if (live !== null) {
    if ('taskId' in live) return { ok: true, taskId: live.taskId }
    return live.refusal
  }
  const chapterKey = noteTaskKey(input.library, book, code)
  // Answer and locate preflights are per question, not per chapter: two
  // different answers (walk vs check, or two addresses) locating at once are
  // two questions, so the second must not join the first one's in-flight
  // preflight. `liveStartOf` settles the same-question join, and answer tasks
  // may coexist; the write queue merges their final notebook writes.
  const startingKey = kind === 'locate'
    ? `${chapterKey}|locate|${typeof input.hint === 'string' ? input.hint.trim() : ''}`
    : kind === 'answer'
      ? `${chapterKey}|answer|${answerActionOf(input.action)}|${typeof input.address === 'string' ? input.address.trim() : ''}`
      : `${chapterKey}|${kind}`
  const starting = startingTasks.get(startingKey)
  if (starting !== undefined) return starting
  const promise = (async () => {
    try {
      if (kind === 'absorb') return await beginAbsorbTask({ ...input, kind, pending })
      if (kind === 'answer') return await beginAnswerTask({ ...input, kind, pending })
      if (kind === 'locate') return await beginLocateTask({ ...input, kind, pending })
      return await beginNoteTask({ ...input, kind, pending, scope, only })
    } finally {
      startingTasks.delete(startingKey)
    }
  })()
  startingTasks.set(startingKey, promise)
  return promise
}

/**
 * Ask for the configured high reasoning effort when the selected model advertises it.
 * A provider without that effort (or a failed metadata lookup) keeps the plain
 * model selection, so this request cannot turn a working model choice into an
 * unsupported request. The user's deployment default is never changed.
 * @param {object} services - the note task's session services.
 * @param {{ provider: string, model: string }} model - the selected model route.
 * @returns {Promise<{ provider: string, model: string, reasoningEffort?: string }>} the route to create with.
 */
async function withNoteTaskReasoning(services, model) {
  const llm = services !== null && typeof services === 'object' ? services.llm : undefined
  if (llm === undefined || llm === null || typeof llm.resolveModelInfo !== 'function') return model
  let info = null
  try {
    info = await llm.resolveModelInfo(model.provider, model.model)
  } catch {
    return model
  }
  const efforts = info !== null && info !== undefined && info.reasoning !== undefined
    && info.reasoning !== null && Array.isArray(info.reasoning.efforts)
    ? info.reasoning.efforts
    : []
  const hit = efforts.find(item => item !== null && typeof item === 'object'
    && String(item.id).toLowerCase() === NOTE_TASK_REASONING_EFFORT)
  return hit === undefined ? model : { ...model, reasoningEffort: hit.id }
}

/**
 * The discovered definition addresses inside the run's requested scope.
 * A section run owns every address whose start page is inside its window; a
 * whole-chapter run owns them all.
 * @param {object} task - the live generation task.
 * @param {object} source - the source after merging the discoveries.
 * @param {string[]} addresses - every newly discovered address.
 * @returns {string[]} those the run may write.
 */
function discoveredAddressesInScope(task, source, addresses) {
  if (!Array.isArray(addresses) || addresses.length === 0) return []
  if (!isRecord(task.target)) return addresses.slice()
  const allowed = noteSectionAddresses(source, task.target, {
    page: Number(task.target.page),
    pageEnd: Number(task.target.pageEnd),
  })
  return addresses.filter(address => allowed.has(address))
}

/**
 * Feed persisted discoveries into this run's existing scope filters.
 *
 * Newly found definitions are part of the requested generation: a whole run
 * expects them, a section run expects those in its window, and a 「补齐缺的」
 * or rebuild run (which carries `only`) adds them to that allow-list. Existing
 * address filters remain untouched; no old notebook is rewritten here.
 * @param {object} task - the live generation task.
 * @param {object} source - the saved source with the new rows.
 * @param {string[]} addedAddresses - the newly persisted definition addresses.
 * @returns {void}
 */
function includeDiscoveredInTaskScope(task, source, addedAddresses) {
  if (!Array.isArray(addedAddresses) || addedAddresses.length === 0) return
  task.source = source
  const inScope = discoveredAddressesInScope(task, source, addedAddresses)
  if (isRecord(task.target)) {
    const full = noteSectionAddresses(source, task.target, {
      page: Number(task.target.page),
      pageEnd: Number(task.target.pageEnd),
    })
    if (Array.isArray(task.only)) {
      task.only = [...new Set([...task.only, ...inScope])]
      task.sectionAddresses = new Set(task.only)
    } else {
      task.sectionAddresses = full
    }
    return
  }
  if (Array.isArray(task.only)) {
    task.only = [...new Set([...task.only, ...inScope])]
    task.sectionAddresses = new Set(task.only)
  }
}

/**
 * One independent high-reasoning definition discovery call for a generation.
 *
 * The main generation still works if anything here is missing or fails: no
 * LLM handle, stream error, timeout, cancellation, bad JSON, unknown paragraph
 * ids or a failed source write all return quietly. Only a valid reply whose
 * paragraph range exists verbatim is materialised, saved into the existing
 * source record and fed into this run's prompt/coverage. Existing addresses
 * and notebook cards are never changed by this function.
 * @param {object} task - the live generation task.
 * @returns {Promise<void>} resolved on success or every non-blocking failure.
 */
async function discoverProseDefinitions(task) {
  const services = isRecord(task.services) ? task.services : null
  const llm = services !== null && isRecord(services.llm) ? services.llm : null
  const model = isRecord(task.model) ? task.model : null
  if (llm === null || typeof llm.stream !== 'function' || model === null
    || typeof model.provider !== 'string' || typeof model.model !== 'string') return
  const discoveryText = typeof task.discoveryText === 'string' ? task.discoveryText : task.chapterText
  if (discoveryText.trim() === '') {
    noteProcessEvent(task, '本节没有可单独扫描的原文，跳过定义发现，不扫描整章')
    endNoteStage(task, 'discover', 'skipped', '只扫描本节，缺原文')
    return
  }
  const cacheKey = definitionDiscoveryCacheKey({ text: discoveryText, model })
  const fullKey = typeof task.fullDiscoveryKey === 'string' ? task.fullDiscoveryKey : ''
  const cached = Array.isArray(task.source.definitionScans)
    ? task.source.definitionScans.find(item => isRecord(item)
      && (item.key === cacheKey || (fullKey !== '' && item.key === fullKey)))
    : undefined
  if (cached !== undefined) {
    noteProcessEvent(task, '段落定义发现：原文与模型都没变，复用上次扫描，不再调用模型')
    endNoteStage(task, 'discover', 'skipped', '复用已完成的扫描')
    return
  }
  const prompt = definitionDiscoveryPrompt({
    source: task.source,
    text: discoveryText,
    bookTitle: task.bookTitle,
    chapterTitle: task.chapterTitle,
  })
  let output = ''
  let timer = null
  let failure = ''
  const controller = new AbortController()
  const request = {
    provider: model.provider,
    model: model.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    temperature: 0.1,
    maxTokens: NOTE_DEFINITION_DISCOVERY_MAX_TOKENS,
    sessionId: `session-pdfdesk-definition-${randomUUID()}`,
    signal: controller.signal,
  }
  if (typeof model.reasoningEffort === 'string' && model.reasoningEffort !== '') {
    request.reasoningEffort = model.reasoningEffort
  }
  const read = (async () => {
    for await (const chunk of llm.stream(request)) {
      if (!isRecord(chunk)) continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        output += chunk.text
        continue
      }
      if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
        appendNoteThinking(task, 'discover', chunk.text)
        continue
      }
      if (chunk.type !== 'finish') continue
      const reason = isRecord(chunk.reason) ? chunk.reason : {}
      if (reason.kind === 'error' || reason.kind === 'aborted') {
        const detail = isRecord(reason.failure) ? reason.failure.message : ''
        failure = typeof detail === 'string' && detail !== '' ? detail : 'model-failed'
      }
    }
  })()
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => resolve('timeout'), NOTE_DEFINITION_DISCOVERY_TIMEOUT_MS)
  })
  const cancelled = task.cancelSignal !== null && task.cancelSignal !== undefined
    && task.cancelSignal.promise instanceof Promise
    ? task.cancelSignal.promise.then(() => 'cancelled')
    : new Promise(() => {})
  let outcome
  try {
    outcome = await Promise.race([
      read.then(() => (failure === '' ? 'done' : 'failed')).catch(() => 'failed'),
      deadline,
      cancelled,
    ])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
  if (outcome !== 'done') controller.abort()
  if (outcome !== 'done' || output.trim() === '') return
  if (parseDefinitionDiscovery(output).ok !== true) return

  // Re-read just before writing so a source rebuilt during the model call is
  // not overwritten. Applying the same reply to the latest record is cheap and
  // still validates every paragraph id against the real text.
  let base = task.source
  try {
    const latest = await readSource(task.library, task.book, task.code)
    if (latest !== null && latest.parserVersion === base.parserVersion && latest.provider === base.provider) {
      base = latest
    }
  } catch {
    // The task's prepared source is already a valid base.
  }
  if (task.cancelRequested === true) return
  const applied = applyDefinitionDiscovery(base, discoveryText, output)
  if (applied.ok !== true) return
  if (task.cancelRequested === true) return
  const scans = [
    ...(Array.isArray(base.definitionScans) ? base.definitionScans : []).filter(item => !isRecord(item) || item.key !== cacheKey),
    { key: cacheKey, at: Date.now(), added: applied.added.length },
  ].slice(-12)
  let saved
  try {
    saved = await writeSource(task.library, task.book, task.code, {
      ...applied.source,
      definitionScans: scans,
      updatedAt: Date.now(),
    })
  } catch {
    return
  }
  includeDiscoveredInTaskScope(task, saved, applied.addedAddresses)
  task.source = saved
  noteProcessEvent(task, applied.added.length > 0
    ? `段落定义发现：新增 ${applied.added.length} 条，已并入本次范围`
    : '段落定义发现：没有新增定义，结果已记入缓存')
  endNoteStage(task, 'discover', 'done', applied.added.length > 0 ? `新增 ${applied.added.length} 条` : '未发现新增')
}

/**
 * The precondition checks and registration half of {@link startNoteTask}.
 * @param {object} input - the start request.
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the task id or the refusal.
 */
async function beginNoteTask(input) {
  const { library, book, code, chapter, services, config } = input
  const scope = input.scope === 'section' ? 'section' : 'full'
  // 1. A ready shared prefix: the branch setup below reuses its map, and a
  //    missing/stale base means the model has never read this chapter.
  let pdfPath = null
  try {
    pdfPath = await input.chapterPdf(library, book, code)
  } catch {
    pdfPath = null
  }
  if (typeof pdfPath !== 'string' || pdfPath === '') {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再生成笔记')
  }
  const info = await stat(pdfPath).catch(() => null)
  if (info === null || !info.isFile()) {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再生成笔记')
  }
  const identity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
  const manifest = await readChapterSessions(library.libraryDir, book, code)
  const storedBase = manifest !== null && isRecord(manifest.base)
    && typeof manifest.base.id === 'string' && manifest.base.id !== ''
    && Number(manifest.base.atSeq) >= 1
    ? manifest.base
    : null
  let appendAnchor = null
  if (manifest !== null && storedBase !== null && chapterSessionsStale(manifest, identity)) {
    // An OCR package appended by this plugin leaves the pages the prefix read
    // unchanged. Its verified anchor is the only alternative proof accepted;
    // a real PDF replacement still falls through to the refusal below.
    appendAnchor = await verifiedOcrAnchor(input.vault ?? null, pdfPath, identity)
  }
  if (manifest === null || storedBase === null || chapterSessionsStale(manifest, identity, appendAnchor)) {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再生成笔记')
  }
  // 2. A usable chapter source. A scan needs OCR that passes the quality gate;
  //    no source means nothing to address cards against.
  const chosen = await chooseNoteText(library.libraryDir, book, code)
  if (chosen.ok !== true) return chosen
  const scanMap = manifest.scan === true && typeof manifest.scanText === 'string' ? manifest.scanText : ''
  if (chosen.scan && scanMap.trim() === '') {
    return refuse(409, 'no-text', '扫描章还没有快速浏览地图：请先重建本章共享前缀，再生成笔记')
  }
  // An OCR page the recogniser flagged (finish_reason !== 'stop') is masked in
  // the text the model reads: c18's page 17 was 19k characters of `**+**` and
  // would otherwise eat the whole section budget. The source record above was
  // built from the original text, so addresses/page windows are unchanged.
  const chapterText = chosen.provider === 'ocr'
    ? maskIncompletePages(chosen.text, chosen.needsReview)
    : chosen.text
  // 3. The model route. Without one the branch would be created only to fail.
  let model = null
  try {
    model = typeof input.services.agentOptions === 'function' ? input.services.agentOptions(input.choice ?? null) : null
  } catch (error) {
    return refuse(503, 'no-model', `没有可用的默认模型：${messageOf(error)}`)
  }
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider === ''
    || typeof model.model !== 'string' || model.model === '') {
    return refuse(503, 'no-model', '没有可用的默认模型，先选一个模型再生成笔记')
  }
  model = await withNoteTaskReasoning(services, model)
  // A full-chapter scan also covers every section; keep its cache key so a
  // section run can reuse that older whole-chapter result instead of paying
  // for the same scan again.
  const fullDiscoveryKey = definitionDiscoveryCacheKey({ text: chapterText, model })
  // 4. The address space. Building it may write the derived source record,
  //    exactly like the read-only chapter-source route would on its next read.
  const prepared = await ensureTaskSource({
    library,
    book,
    code,
    chosen,
    chapter,
    pdf: { size: identity.size, mtimeMs: identity.mtimeMs },
  })
  if (prepared.ok !== true) return prepared
  const chapterIndex = buildNoteIndex(prepared.source)
  if (chapterIndex.byAddress.size === 0) {
    return refuse(409, 'no-text', '这一章没有可记笔记的地址（没有节/定理），不能生成笔记卡片')
  }
  // 「只补缺的地址」: every named address must exist in this chapter, otherwise
  // the run would be accepted and then silently write nothing.
  let only = null
  if (Array.isArray(input.only) && input.only.length > 0) {
    const unknown = input.only.filter(address => !chapterIndex.byAddress.has(address))
    if (unknown.length > 0) {
      return refuse(400, 'bad-only', `only 里这些地址不在这章里：${unknown.slice(0, 5).join('、')}${unknown.length > 5 ? ' 等' : ''}`)
    }
    only = [...new Set(input.only)]
  }
  // 5. A section run needs the chapter's index, and the record above is the one
  //    this run resolved: a section start builds the derived index when the
  //    reader never did (2026-12-13 — the note page renders its skeleton from an
  //    in-memory record, so 「生成本节」 must not depend on a file that page never
  //    wrote). The refusal still exists for a chapter whose text has no sections
  //    at all; it never widens to a whole-chapter run.
  if (scope === 'section') {
    const sections = Array.isArray(prepared.source.sections) ? prepared.source.sections : []
    if (sections.length === 0) {
      return refuse(409, 'no-sections', '这一章还没有节索引：先打开一次本章（生成章节索引）后再按节生成笔记')
    }
  }
  // 6. The section this run owns, its page window and the addresses inside it.
  //    Only these pages ride into the branch and only these addresses may be
  //    written; everything else is handled exactly like a whole-chapter run.
  /**
   * The section this run owns, or null for the whole chapter.
   * @type {{ id: string, number: string, title: string, page: number, pageEnd: number } | null}
   */
  let target = null
  let sectionText = chapterText
  let slice = chosen.scan ? 'scan-map' : 'whole'
  let sectionAddresses = null
  let scanSection = null
  if (scope === 'section') {
    const found = findNoteSection(prepared.source, input.section)
    if (found.ok !== true) return found
    // 2026-12-17: the page window follows the same effective section starts the
    // note page projects with. A heading page OCR lost leaves the stored
    // `page` on the first running-header page (袁荣 c06 §6.2: 6 instead of 5);
    // without this a §6.1 run would keep pulling p5's 定义 6.2–6.4 into its
    // prompt and a §6.2 run would never see them. See `effectiveSectionsOf`.
    const sections = effectiveSectionsOf(prepared.source.theorems, prepared.source.sections)
    const sectionPages = sections.map(section => Math.round(Number(section.page)) || 0)
    const lastPage = Math.max(pageCountOf(chosen.text), ...sectionPages, 1)
    // `findNoteSection` returns the stored row; `noteSectionRange` reads the
    // passed section's own `page`, so hand it the effective copy (same id).
    const targetSection = sections.find(section => section.id === found.section.id) ?? found.section
    const range = noteSectionRange(sections, targetSection, lastPage)
    target = {
      id: found.section.id,
      number: typeof found.section.number === 'string' ? found.section.number : '',
      title: typeof found.section.title === 'string' ? found.section.title : '',
      page: range.page,
      pageEnd: range.pageEnd,
    }
    sectionAddresses = noteSectionAddresses(prepared.source, target, range)
    if (!chosen.scan) {
      const sliced = sliceChapterTextByPages(chapterText, range.page, range.pageEnd)
      if (sliced.marked && sliced.text !== '') {
        sectionText = sliced.text
        slice = 'pages'
      } else {
        // No page markers, or a window whose pages carry no body: fall back to
        // the whole text instead of starting a branch with an empty section.
        // The prompt still limits the model to this section's pages.
        sectionText = chapterText
        slice = sliced.marked ? 'whole-empty' : 'whole'
      }
    }
    // A scan section's literal pages ride in the same hidden section as the
    // chapter map, so the model does not spend its first steps re-reading them
    // with pdf_text. A miss is not an error: the prompt keeps the old fallback.
    if (chosen.scan) {
      scanSection = await readSectionScanText(library.libraryDir, book, code, { ...chosen, text: chapterText }, target)
    }
  }
  // Definition discovery must see the same slice as this run, never the whole
  // chapter for a section task. A scan section keeps its literal pages in
  // `scanSection`; without a usable local slice discovery is skipped rather
  // than persisting definitions which this run cannot card (they would show
  // up as 「待写」 in some other section).
  let discoveryText = chapterText
  if (target !== null) {
    if (!chosen.scan) discoveryText = slice === 'pages' ? sectionText : ''
    else discoveryText = scanSection !== null && isRecord(scanSection) && typeof scanSection.text === 'string'
      ? scanSection.text : ''
  }
  // `only` and the section window intersect: a run that asked for both may
  // write only the addresses in both. A section run whose intersection is empty
  // would prompt for nothing and only fail after a full model call, so it is
  // refused here instead.
  if (only !== null) {
    const narrowed = sectionAddresses instanceof Set
      ? [...sectionAddresses].filter(address => only.includes(address))
      : only
    if (scope === 'section' && narrowed.length === 0) {
      return refuse(400, 'bad-only', 'only 里的地址都不在本节的范围内，这次没有可补的地址')
    }
    // Keep the effective list, so the prompt, the write filter and the coverage
    // all name the same addresses when a section window narrowed `only`.
    only = narrowed
    sectionAddresses = new Set(narrowed)
  }
  const task = {
    id: `note-${randomUUID()}`,
    kind: 'generate',
    scope,
    target,
    sectionAddresses,
    only,
    coverage: null,
    slice,
    book,
    code,
    // An explicit regeneration replaces the guide classes this answer writes
    // instead of only filling the classes the card is missing. The route
    // defaults it to false, so an older client keeps the additive merge.
    replace: input.fillEmpty === true ? false : input.replace === true,
    fillEmpty: input.fillEmpty === true,
    fullDiscoveryKey,
    reusedAddresses: [],
    state: 'waiting',
    startedAt: Date.now(),
    endedAt: undefined,
    cards: [],
    stagedCards: [],
    process: null,
    cardsKey: '',
    truncated: false,
    usage: undefined,
    error: null,
    model,
    prefix: { provider: chosen.provider, scan: chosen.scan === true, quality: chosen.quality },
    section: null,
    prompt: '',
    output: '',
    sessionId: '',
    source: prepared.source,
    manifest,
    chosen,
    scanMap,
    scanSection,
    chapterText: sectionText,
    discoveryText,
    bookTitle: typeof input.bookTitle === 'string' ? input.bookTitle : '',
    chapterTitle: typeof input.chapterTitle === 'string' ? input.chapterTitle : '',
    library,
    services,
    config,
    pending: input.pending ?? null,
    afterNoteReady: typeof input.afterNoteReady === 'function' ? input.afterNoteReady : null,
  }
  task.process = createNoteProcess(task)
  // A failed/cancelled run leaves its accepted cards in the Host draft. A new
  // run can name that task and continue from those cards: revalidate every one
  // against the freshly read source and the new run's scope, then only ask the
  // model for what is still missing. Invalid or foreign drafts are ignored.
  const resumeFrom = typeof input.resumeFrom === 'string' ? input.resumeFrom.trim() : ''
  if (resumeFrom !== '') {
    let rawDraft = []
    const previous = tasks.get(resumeFrom)
    if (previous !== undefined && previous.book === book && previous.code === code
      && Array.isArray(previous.stagedCards)) {
      rawDraft = previous.stagedCards
    } else {
      const log = await readNoteLog(config.dataDir, resumeFrom)
      if (log !== null && log.book === book && log.code === code && Array.isArray(log.draftCards)) {
        rawDraft = log.draftCards
      }
    }
    const restored = []
    const seen = new Set()
    for (const raw of rawDraft) {
      const verdict = validateNoteCards([raw], task.source, { tolerateUnknown: false })
      if (verdict.ok !== true || verdict.cards.length !== 1) continue
      const card = verdict.cards[0]
      if (seen.has(card.address)) continue
      if (task.sectionAddresses instanceof Set && !task.sectionAddresses.has(card.address)) continue
      seen.add(card.address)
      restored.push(card)
    }
    if (restored.length > 0) {
      task.stagedCards = restored
      task.cards = publicCards(restored)
      task.resumedFrom = resumeFrom
      task.process.draftCount = restored.length
      noteProcessEvent(task, `续跑：沿用上一轮 ${restored.length} 张已收下的草稿`)
    }
  }
  // A preflight yields to the event loop (file reads, source build), so a
  // concurrent start of the other kind may have registered meanwhile. Re-check
  // synchronously before registering: the check and the set cannot interleave.
  const liveNow = liveStartOf(library, book, code, 'generate')
  if (liveNow !== null) {
    if ('taskId' in liveNow) return { ok: true, taskId: liveNow.taskId }
    return liveNow.refusal
  }
  tasks.set(task.id, task)
  activeTasks.set(noteTaskKey(library, book, code), task.id)
  void runTask(task).catch(() => {})
  return { ok: true, taskId: task.id }
}

/**
 * The preflight and registration half of an absorb start.
 *
 * Absorb differs from a generation in what must exist before the turn: the
 * chapter already has a notebook (an absorb inserts into it), and the answer
 * card is validated against the chapter source before any model call. The
 * branch is still the hidden fresh section branch, so a scan chapter needs the
 * same usable map a generation needs.
 * @param {object} input - the start request (`card` carries the answered card).
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the task id or the refusal.
 */
async function beginAbsorbTask(input) {
  const { library, book, code, services, config } = input
  const requested = isRecord(input.card) ? input.card : null
  if (requested === null) {
    return refuse(400, 'bad-card', '缺少要收入的卡片')
  }
  // 1. The notebook is the target and must exist: an absorb is an insert, not a
  //    generation. A chapter without notes is the client's 「先不显示」 case.
  const notebook = await readNotebook(library, book, code)
  const knownAddresses = (Array.isArray(notebook.cards) ? notebook.cards : [])
    .map(item => (isRecord(item) ? item.address : ''))
    .filter(item => typeof item === 'string' && item !== '')
  if (notebook.cards.length === 0) {
    return refuse(409, 'no-notebook', '这一章还没有笔记：先生成笔记，再收入答疑卡')
  }
  // 2. The address space, read-only (a preview never writes the source record).
  const prepared = await readNotePreviewSource({ library, book, code, vault: input.vault ?? null, chapterPdf: input.chapterPdf })
  if (prepared.ok !== true) return prepared
  // 3. The answered card itself: one address, qa blocks only.
  const verdict = validateNotePatch({ address: requested.address, blocks: requested.blocks }, prepared.source, { knownAddresses })
  if (verdict.ok !== true) {
    return refuse(400, 'bad-card', describeNoteCardErrors(verdict.errors))
  }
  // 4. The hidden branch still needs the chapter's base map; the section text
  //    is read from the same chosen source the generation uses.
  const manifest = await readChapterSessions(library.libraryDir, book, code)
  if (manifest === null || !isRecord(manifest.base) || typeof manifest.base.id !== 'string' || manifest.base.id === '') {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再收入笔记')
  }
  const chosen = prepared.chosen
  const scanMap = manifest.scan === true && typeof manifest.scanText === 'string' ? manifest.scanText : ''
  if (chosen.scan && scanMap.trim() === '') {
    return refuse(409, 'no-text', '扫描章还没有快速浏览地图：请先重建本章共享前缀，再收入笔记')
  }
  const chapterText = chosen.text
  // 5. The model route.
  let model = null
  try {
    model = typeof services.agentOptions === 'function' ? services.agentOptions(input.choice ?? null) : null
  } catch (error) {
    return refuse(503, 'no-model', `没有可用的默认模型：${messageOf(error)}`)
  }
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider === ''
    || typeof model.model !== 'string' || model.model === '') {
    return refuse(503, 'no-model', '没有可用的默认模型，先选一个模型再收入笔记')
  }
  // 6. The current notebook as the model's context, rendered by the same
  //    projection the saved page uses so the two can never disagree.
  const notebookMarkdown = projectNoteMarkdown(notebook, prepared.source, { view: 'full' })
  const task = {
    id: `note-${randomUUID()}`,
    kind: 'absorb',
    book,
    code,
    address: verdict.address,
    card: { address: verdict.address, blocks: verdict.blocks },
    notebookMarkdown,
    state: 'waiting',
    startedAt: Date.now(),
    endedAt: undefined,
    cards: [],
    cardsKey: '',
    truncated: false,
    usage: undefined,
    error: null,
    model,
    prefix: { provider: chosen.provider, scan: chosen.scan === true, quality: chosen.quality },
    section: null,
    prompt: '',
    output: '',
    sessionId: '',
    source: prepared.source,
    manifest,
    chosen,
    scanMap,
    chapterText,
    bookTitle: typeof input.bookTitle === 'string' ? input.bookTitle : '',
    chapterTitle: typeof input.chapterTitle === 'string' ? input.chapterTitle : '',
    library,
    services,
    config,
    pending: input.pending ?? null,
  }
  const liveNow = liveStartOf(library, book, code, 'absorb')
  if (liveNow !== null) {
    if ('refusal' in liveNow) return liveNow.refusal
    return refuse(409, 'busy', '这一章正在生成或收入笔记，等它完成后再试')
  }
  tasks.set(task.id, task)
  activeTasks.set(noteTaskKey(library, book, code), task.id)
  void runAbsorbTask(task).catch(() => {})
  return { ok: true, taskId: task.id }
}

/**
 * The preflight and registration half of an answer start (2026-12-14, 片 B).
 *
 * A note page's two buttons (`walk` = 按例子的证明, `check` = 检验理解) run this:
 * one hidden note turn at one address, whose prose becomes one `walk` / `check`
 * block under that 条目's card. Unlike a generation nothing is rewritten, and
 * unlike an absorb the address must be one the chapter source explains and not
 * an exercise (习题 are answered on their 「习题一」 product page). The chapter
 * source is read read-only — an answer never writes the derived record — and the
 * notebook is inspected before the model is asked, so 「这个条目已经有答案了」
 * costs no call.
 * @param {object} input - the start request (`action`, `address`, `replace`, `blockId`).
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the task id or the refusal.
 */
async function beginAnswerTask(input) {
  const { library, book, code, services, config } = input
  const action = answerActionOf(input.action)
  if (action === '') {
    return refuse(400, 'bad-action', '这个按钮没有对应的答案类型（walk 或 check）')
  }
  // 1. The address space, read-only: the preview never writes the source record.
  const prepared = await readNotePreviewSource({ library, book, code, vault: input.vault ?? null, chapterPdf: input.chapterPdf })
  if (prepared.ok !== true) return prepared
  const address = typeof input.address === 'string' ? input.address.trim() : ''
  const meta = buildNoteIndex(prepared.source).byAddress.get(address)
  // An address the source cannot explain is a bad one, and so is an exercise:
  // its answer is the 习题 product page, not a block under this card.
  if (meta === undefined || meta === null) {
    return refuse(409, 'bad-address', '这个地址不能生成这项答案（习题请到习题产物页）')
  }
  const record = isRecord(meta.record) ? meta.record : {}
  if (record.kind === 'exr' || meta.kind === 'exercise') {
    return refuse(409, 'bad-address', '这个地址不能生成这项答案（习题请到习题产物页）')
  }
  // 2. The hidden branch still needs the chapter's base map; a scan chapter
  //    needs the same usable map a generation needs.
  const manifest = await readChapterSessions(library.libraryDir, book, code)
  if (manifest === null || !isRecord(manifest.base) || typeof manifest.base.id !== 'string' || manifest.base.id === '') {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再按这个按钮')
  }
  const chosen = prepared.chosen
  const scanMap = manifest.scan === true && typeof manifest.scanText === 'string' ? manifest.scanText : ''
  if (chosen.scan && scanMap.trim() === '') {
    return refuse(409, 'no-text', '扫描章还没有快速浏览地图：请先重建本章共享前缀，再按这个按钮')
  }
  const chapterText = chosen.text
  // 3. The model route.
  let model = null
  try {
    model = typeof services.agentOptions === 'function' ? services.agentOptions(input.choice ?? null) : null
  } catch (error) {
    return refuse(503, 'no-model', `没有可用的默认模型：${messageOf(error)}`)
  }
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider === ''
    || typeof model.model !== 'string' || model.model === '') {
    return refuse(503, 'no-model', '没有可用的默认模型，先选一个模型再生成答案')
  }
  // 4. The answer guard: a card that already carries this button's answer is a
  //    409 and the model is never asked. A redo is explicitly `replace`.
  const replace = input.replace === true
  const notebook = await readNotebook(library, book, code)
  const card = cardOf(notebook, address)
  const blocks = card !== null && Array.isArray(card.blocks) ? card.blocks : []
  if (!replace && blocks.some(item => isRecord(item) && item.type === action)) {
    return refuse(409, 'already-answered', '这个条目已经有答案了，要重做请按「重新生成」')
  }
  // 5. The 条目 the turn answers: its printed label, its kind, the 原文 the model
  //    works from, and the one example the card recorded (a walk needs it).
  const statement = typeof record.statement === 'string' && record.statement.trim() !== ''
    ? record.statement
    : (typeof record.text === 'string' ? record.text : '')
  const exampleBlock = blocks.find(item => isRecord(item) && item.type === 'guide-card')
  const exampleFields = exampleBlock !== undefined && isRecord(exampleBlock.fields) ? exampleBlock.fields : null
  const exampleText = exampleFields !== null && typeof exampleFields.example === 'string'
    && exampleFields.example.trim() !== ''
    ? /** @type {string} */ (exampleFields.example)
    : ''
  const targetPage = Number.isFinite(Number(meta.page)) ? Number(meta.page) : 0
  const examples = (Array.isArray(prepared.source.theorems) ? prepared.source.theorems : [])
    .filter(item => isRecord(item) && item.kind === 'ex' && typeof item.statement === 'string' && item.statement.trim() !== '')
    .map(item => ({
      id: String(item.id ?? ''),
      label: `例 ${String(item.number ?? '').trim()}${typeof item.title === 'string' && item.title.trim() !== '' ? ` ${item.title.trim()}` : ''}`.trim(),
      page: Number.isFinite(Number(item.page)) ? Number(item.page) : 0,
      statement: item.statement.trim(),
    }))
    .filter(item => item.id !== '')
    .sort((left, right) => Math.abs(left.page - targetPage) - Math.abs(right.page - targetPage))
    .slice(0, 8)
  const task = {
    id: `note-${randomUUID()}`,
    kind: 'answer',
    book,
    code,
    action,
    address,
    replace,
    blockId: typeof input.blockId === 'string' ? input.blockId : '',
    entry: { label: meta.title, kind: meta.kind, statement },
    example: exampleText,
    examples,
    state: 'waiting',
    startedAt: Date.now(),
    endedAt: undefined,
    cards: [],
    cardsKey: '',
    truncated: false,
    usage: undefined,
    error: null,
    model,
    prefix: { provider: chosen.provider, scan: chosen.scan === true, quality: chosen.quality },
    section: null,
    prompt: '',
    output: '',
    sessionId: '',
    source: prepared.source,
    manifest,
    chosen,
    scanMap,
    chapterText,
    bookTitle: typeof input.bookTitle === 'string' ? input.bookTitle : '',
    chapterTitle: typeof input.chapterTitle === 'string' ? input.chapterTitle : '',
    library,
    services,
    config,
    pending: input.pending ?? null,
  }
  const liveNow = liveStartOf(library, book, code, 'answer', { action, address })
  if (liveNow !== null) {
    if ('taskId' in liveNow) return { ok: true, taskId: liveNow.taskId }
    return liveNow.refusal
  }
  tasks.set(task.id, task)
  addActiveAnswer(noteTaskKey(library, book, code), task.id)
  void runAnswerTask(task).catch(() => {})
  return { ok: true, taskId: task.id }
}

/**
 * The preflight and registration half of a locate start (2026-12-14).
 *
 * 「收入笔记」 falls back to this when the answer's own words name no printed
 * item: the reader types where it goes and the judgement is the model's, in one
 * hidden note turn. The two texts are the request's own shape (an answer this
 * card is made from, ≤ {@link NOTE_LOCATE_TEXT_CHARS}, and the reader's words,
 * ≤ {@link NOTE_LOCATE_HINT_CHARS}); the chapter only has to have an address
 * index, a shared prefix and the hidden branch's text, exactly like an absorb.
 * The address itself is not known yet — it is what the turn answers — so
 * nothing here can validate it; {@link runLocateTask} does that after the turn
 * and refuses to write on anything but a verbatim index address.
 * @param {object} input - the start request (`text` and `hint`).
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the task id or the refusal.
 */
async function beginLocateTask(input) {
  const { library, book, code, services, config } = input
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (text === '') {
    return refuse(400, 'bad-text', '缺少要定位的答疑回答原文（text）')
  }
  if (text.length > NOTE_LOCATE_TEXT_CHARS) {
    return refuse(400, 'bad-text', `回答原文太长了（最多 ${NOTE_LOCATE_TEXT_CHARS} 字）`)
  }
  const hint = typeof input.hint === 'string' ? input.hint.trim() : ''
  if (hint === '') {
    return refuse(400, 'bad-hint', '缺少落点说明（hint）：读者要放哪个条目')
  }
  if (hint.length > NOTE_LOCATE_HINT_CHARS) {
    return refuse(400, 'bad-hint', `落点说明太长了（最多 ${NOTE_LOCATE_HINT_CHARS} 字）`)
  }
  // 1. The address space, read-only: the locate turn may only answer with an
  //    address this record explains, and the card is validated against it.
  const prepared = await readNotePreviewSource({ library, book, code, vault: input.vault ?? null, chapterPdf: input.chapterPdf })
  if (prepared.ok !== true) return prepared
  if (buildNoteIndex(prepared.source).byAddress.size === 0) {
    return refuse(409, 'no-text', '这一章没有可记笔记的地址（没有节/定理），不能收入笔记卡片')
  }
  // 2. The hidden branch still needs the chapter's base map and (for a scan) the
  //    quick-browse map the branch's hidden section carries.
  const manifest = await readChapterSessions(library.libraryDir, book, code)
  if (manifest === null || !isRecord(manifest.base) || typeof manifest.base.id !== 'string' || manifest.base.id === '') {
    return refuse(409, 'need-prefix', '这一章还没有共享前缀：先打开一次本章（完成通读）后再收入笔记')
  }
  const chosen = prepared.chosen
  const scanMap = manifest.scan === true && typeof manifest.scanText === 'string' ? manifest.scanText : ''
  if (chosen.scan && scanMap.trim() === '') {
    return refuse(409, 'no-text', '扫描章还没有快速浏览地图：请先重建本章共享前缀，再收入笔记')
  }
  const chapterText = chosen.text
  // 3. The model route.
  let model = null
  try {
    model = typeof services.agentOptions === 'function' ? services.agentOptions(input.choice ?? null) : null
  } catch (error) {
    return refuse(503, 'no-model', `没有可用的默认模型：${messageOf(error)}`)
  }
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider === ''
    || typeof model.model !== 'string' || model.model === '') {
    return refuse(503, 'no-model', '没有可用的默认模型，先选一个模型再收入笔记')
  }
  const task = {
    id: `note-${randomUUID()}`,
    kind: 'locate',
    book,
    code,
    text,
    hint,
    // Filled in by the runner once the address passed both checks; a waiting,
    // failed or cancelled task reports neither, so the client never reads a
    // half result.
    address: '',
    title: '',
    state: 'waiting',
    startedAt: Date.now(),
    endedAt: undefined,
    cards: [],
    cardsKey: '',
    truncated: false,
    usage: undefined,
    error: null,
    model,
    prefix: { provider: chosen.provider, scan: chosen.scan === true, quality: chosen.quality },
    section: null,
    prompt: '',
    output: '',
    sessionId: '',
    source: prepared.source,
    manifest,
    chosen,
    scanMap,
    chapterText,
    bookTitle: typeof input.bookTitle === 'string' ? input.bookTitle : '',
    chapterTitle: typeof input.chapterTitle === 'string' ? input.chapterTitle : '',
    library,
    services,
    config,
    pending: input.pending ?? null,
  }
  const liveNow = liveStartOf(library, book, code, 'locate', { text, hint })
  if (liveNow !== null) {
    if ('taskId' in liveNow) return { ok: true, taskId: liveNow.taskId }
    return liveNow.refusal
  }
  tasks.set(task.id, task)
  activeTasks.set(noteTaskKey(library, book, code), task.id)
  void runLocateTask(task).catch(() => {})
  return { ok: true, taskId: task.id }
}
