/**
 * Orchestration for the chapter's shared-prefix sessions: prepare one hidden
 * base session that reads the chapter text once, then fork one independent
 * branch per conversation mode.
 *
 * A branch is created the way DSH requires: read the base session's raw log up
 * to the recorded turn boundary and hand that prefix to `ctx.agents.create`
 * with `meta.isSeeded` — only agent-loop-published sessions persist and get a
 * driver. The services are injected so the policy is unit-tested.
 * @module dsh-pdf-workbench/base-session
 */

import { chapterTextPath } from './chapter-text.js'
import { sourceIds } from './chapter-source.js'
import { exerciseGroupsOf } from './exercise-page.js'
import {
  SESSION_MODES,
  branchSessionId,
  chapterSessionsStale,
  readChapterSessions,
  staleChapterSessions,
  withBaseSession,
  withBranchSession,
  writeChapterSessions,
} from './chapter-sessions.js'

/** What the base session is told to do; it must not answer anything yet. */
export const BASE_READY_PROMPT = '通读本章全文，只回复 READY，不要回答问题，不要输出摘要。'

/**
 * The extracted chapter text becomes a session-scoped system section on a
 * fresh branch: the model gets the whole chapter without inheriting the base
 * session's READY turn (the Chat UI would otherwise render that turn above the
 * conversation and there is no public API to hide it). Capped so one enormous
 * chapter cannot consume the whole context window; the rest stays readable
 * through `pdf_text`.
 */
export const CHAPTER_TEXT_LIMIT = 120000

/** Header before the embedded chapter text. */
const CHAPTER_TEXT_INTRO = '以下是本章全文（Host 已从 PDF 提取）：'

/** Appended when the chapter exceeds {@link CHAPTER_TEXT_LIMIT}. */
const CHAPTER_TEXT_TRUNCATED = '（全文过长，已截断；未显示部分请用 pdf_text 按页读取。）'

/**
 * Compose the system-section text for a fresh branch: the client's chapter
 * rules first, then the extracted chapter text. The text is literal (the
 * section sets `interpolate: false`), so braces in LaTeX do not become prompt
 * variables.
 * @param {string | undefined} brief - the client's chapter rules (paths, reading rules).
 * @param {string} [chapterText] - the extracted chapter text.
 * @returns {string} the section text, or '' when both are empty.
 */
export function chapterSectionText(brief, chapterText) {
  const parts = []
  const rules = typeof brief === 'string' ? brief.trim() : ''
  if (rules !== '') parts.push(rules)
  const text = typeof chapterText === 'string' ? chapterText.trim() : ''
  if (text !== '') {
    const clipped = text.length > CHAPTER_TEXT_LIMIT
      ? `${text.slice(0, CHAPTER_TEXT_LIMIT)}\n\n${CHAPTER_TEXT_TRUNCATED}`
      : text
    parts.push(`${CHAPTER_TEXT_INTRO}\n${clipped}`)
  }
  return parts.join('\n\n')
}

/** Header for a scan's quick-browse map (not the whole chapter text). */
const SCAN_MAP_INTRO = '以下是本章的章节地图（Host 快速浏览所得，不是全文）。本章已做过 OCR：正文用 pdf_text 按页读识别文本；只有公式或符号对不上时才用 pdf_page 取那一两页高清（一次 ≤2 页），不要整节通读高清：'

/**
 * Compose the system-section text for a scan branch: the client's chapter rules
 * plus the quick-browse map the base session wrote. The branch does not inherit
 * the base's READY turn, so the map is the shared prefix and the branch opens on
 * a clean composer; page details stay a `pdf_page` call away.
 * @param {string | undefined} brief - the client's chapter rules.
 * @param {string} [map] - the base session's Markdown chapter map.
 * @returns {string} the section text, or '' when both are empty.
 */
export function scanSectionText(brief, map) {
  const parts = []
  const rules = typeof brief === 'string' ? brief.trim() : ''
  if (rules !== '') parts.push(rules)
  const text = typeof map === 'string' ? map.trim() : ''
  if (text !== '') parts.push(`${SCAN_MAP_INTRO}\n${text.slice(0, CHAPTER_TEXT_LIMIT)}`)
  return parts.join('\n\n')
}

/** 习题地址索引的抬头：模型只从这里逐字复制地址，不猜。 */
const EXERCISE_INDEX_HEAD = '习题地址索引（本章 source 里的练习题；解答书内已有题时，把对应题号行的地址逐字复制进 pdfdesk-solutions 的 <!-- 地址：thm-exr-… -->；只有明确要 HTML 习题页时才写进 article_pdf 的 addresses。题面明细被截断时，以【仅地址补全】的「题号=地址」为准；拿不准或索引里没有的题传空字符串 "", 不要猜、不要编；地址只影响 HTML 锚点）：'

/** 索引最多给多少题写带题面的明细行；其余题仍会进入仅地址补全。 */
const EXERCISE_INDEX_ITEMS = 200

/** 带题面明细最多多少字符（不含抬头与仅地址补全；习题多时先截掉题面，不挤掉章节正文）。 */
const EXERCISE_INDEX_CHARS = 4000

/**
 * One compact address line: `- 3 · thm-exr-3 · p12 · 最小二乘`.
 * @param {object} theorem - an `exr` row of a source record.
 * @returns {string} the line.
 */
function exerciseIndexLine(theorem) {
  const number = typeof theorem.number === 'string' && theorem.number.trim() !== '' ? theorem.number.trim() : '?'
  const page = Number(theorem.page) > 0 ? `p${Math.round(Number(theorem.page))}` : 'p?'
  const title = typeof theorem.title === 'string' ? theorem.title.trim() : ''
  const statement = typeof theorem.statement === 'string' ? theorem.statement.replace(/\s+/gu, ' ').trim() : ''
  const text = (title !== '' ? title : statement !== '' ? statement : '（无标题）').slice(0, 80)
  return `- ${number} · ${theorem.id} · ${page} · ${text}`
}

/**
 * The exercise address index appended to an exercise branch's hidden section.
 *
 * N6b-2: the model can only pass `article_pdf({ addresses })` when it has seen
 * the chapter's `exr` addresses. The index lists nothing but `kind: 'exr'`
 * entries that `sourceIds` can resolve, in source order; a record without a
 * resolvable `exr` row yields '' so the seed never points at an address the
 * tool will reject.
 * The index is not chapter text — its *detail* rows (with a short statement)
 * are capped at 200 rows / 4000 chars so a whole chapter's exercises cannot
 * push the real text out of the section the model reads. Once that detail
 * budget stops, every remaining exercise still gets a compact `题号=地址`
 * completion line, because an address omitted here looks to the model like a
 * book question that does not exist (c04's review questions
 * 17, 18, 21, 23, 30 and 33 were real but fell beyond the 4000-char detail cap).
 * @param {object | null} source - a `ChapterSource` record (or anything).
 * @returns {string} the index text, or '' when the chapter has no usable `exr` row.
 */
export function exerciseAddressIndex(source) {
  const record = source !== null && typeof source === 'object' ? source : null
  if (record === null) return ''
  const known = new Set(sourceIds(record).theorems)
  const rows = (Array.isArray(record.theorems) ? record.theorems : [])
    .filter(row => row !== null && typeof row === 'object' && row.kind === 'exr'
      && typeof row.id === 'string' && row.id !== '' && known.has(row.id))
  if (rows.length === 0) return ''
  // Group headings keep repeated numbers (`1` under 5.1, `1` under 5.2)
  // unambiguous. The headings are not `- ` rows, so the compact per-problem
  // address lines below keep their existing shape.
  const sections = Array.isArray(record.sections) ? record.sections : []
  const groupOfAddress = new Map()
  for (const group of exerciseGroupsOf(record)) {
    const section = sections.find(item => item !== null && typeof item === 'object' && item.id === group.sectionId) ?? null
    const detail = [section?.number, section?.title]
      .filter(part => typeof part === 'string' && part.trim() !== '')
      .join(' ')
    const key = `${group.sectionId}|${group.label}`
    const label = `${group.label}${detail === '' ? '' : ` · ${detail}`}`
    for (const address of group.addresses) groupOfAddress.set(address, {
      key,
      label,
      heading: `【题组】${label}`,
    })
  }
  const lines = []
  let chars = 0
  let detailCount = 0
  const emittedGroups = new Set()
  const omitted = []
  let detailStopped = false
  for (const row of rows) {
    if (detailStopped || detailCount >= EXERCISE_INDEX_ITEMS) {
      detailStopped = true
      omitted.push(row)
      continue
    }
    const group = groupOfAddress.get(row.id) ?? null
    const needsHeading = group !== null && !emittedGroups.has(group.key)
    const heading = needsHeading ? group.heading : ''
    const line = exerciseIndexLine(row)
    const addition = (heading === '' ? 0 : heading.length + 1) + line.length + 1
    if (chars + addition > EXERCISE_INDEX_CHARS) {
      detailStopped = true
      omitted.push(row)
      continue
    }
    if (needsHeading) {
      lines.push(heading)
      emittedGroups.add(group.key)
    }
    lines.push(line)
    chars += addition
    detailCount += 1
  }
  if (detailCount === 0) return ''
  const overflow = []
  if (omitted.length > 0) {
    overflow.push('【仅地址补全】上面题面明细被截断，但以下题都在书里、也都有地址，不得说它们“未见于习题地址索引”；以下按题组给出剩余题的「题号=地址」，这些地址同样完整、可直接复制：')
    /** @type {Map<string, { label: string, pairs: string[] }>} */
    const byGroup = new Map()
    for (const row of omitted) {
      const group = groupOfAddress.get(row.id) ?? null
      const key = group === null ? '' : group.key
      let bucket = byGroup.get(key)
      if (bucket === undefined) {
        bucket = { label: group === null ? '未分组' : group.label, pairs: [] }
        byGroup.set(key, bucket)
      }
      const number = typeof row.number === 'string' && row.number.trim() !== '' ? row.number.trim() : '?'
      bucket.pairs.push(`${number}=${row.id}`)
    }
    for (const bucket of byGroup.values()) {
      overflow.push(`- ${bucket.label}：${bucket.pairs.join('；')}`)
    }
  }
  const tail = omitted.length > 0
    ? `（索引共 ${rows.length} 题：上面题面明细 ${detailCount} 题，剩余 ${omitted.length} 题只列地址（见【仅地址补全】）；全部 ${rows.length} 个地址都已给出，不要猜。）`
    : null
  return [EXERCISE_INDEX_HEAD, ...lines, ...overflow, ...(tail === null ? [] : [tail])].join('\n')
}

/**
 * The `turn/end` reason of one log event. The event carries its payload under
 * `data` (SessionEvent), but older fixtures and projections flatten it, so both
 * shapes are read.
 * @param {object} event - a raw log event.
 * @returns {string} the reason kind, or '' when the event has none.
 */
export function turnEndKind(event) {
  if (event === null || typeof event !== 'object') return ''
  const data = event.data !== null && typeof event.data === 'object' ? event.data : null
  const reason = data !== null && data.reason !== undefined ? data.reason : event.reason
  return reason !== null && typeof reason === 'object' && typeof reason.kind === 'string' ? reason.kind : ''
}

/**
 * The error message of a failed `turn/end`, when it has one.
 * @param {object} event - a raw log event.
 * @returns {string} the message, or a generic fallback.
 */
export function turnEndMessage(event) {
  const data = event !== null && typeof event === 'object' && event.data !== null && typeof event.data === 'object' ? event.data : null
  const reason = data !== null && data.reason !== undefined ? data.reason : (event !== null && typeof event === 'object' ? event.reason : undefined)
  const error = reason !== null && typeof reason === 'object' ? reason.error : undefined
  return error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== ''
    ? error.message
    : '基础会话通读失败'
}

/**
 * The seq a branch may fork at: the end boundary of the last completed turn.
 * The running version returns `{ openTurnStartSeq, lastStepStartSeq,
 * lastStepBoundary: { kind: 'end', seq }, lastTurn }`; an open turn has no end
 * boundary and must not be forked mid-turn.
 * @param {object} boundary - the value of `ctx.agents.turnBoundaryOf(session)`.
 * @returns {number} the inclusive event seq, or 0 when the turn is still open.
 */
export function boundarySeq(boundary) {
  if (boundary === null || typeof boundary !== 'object') return 0
  if (boundary.openTurnStartSeq !== null && boundary.openTurnStartSeq !== undefined) return 0
  const last = boundary.lastStepBoundary
  if (last === null || last === undefined || last.kind !== 'end') return 0
  return Number.isFinite(last.seq) && last.seq > 0 ? last.seq : 0
}

/**
 * The prompt for the hidden base session: read the extracted file, nothing else.
 * The path is the whole point of this turn — a prompt without it reads as
 * "请" and the model answers READY without opening the chapter, which is how
 * every branch used to inherit an empty prefix.
 * @param {{ textPath: string, bookTitle?: string, chapterTitle?: string }} input - the chapter and its text file.
 * @returns {string} the prompt.
 */
export function baseReadPrompt(input) {
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const path = typeof input.textPath === 'string' ? input.textPath : ''
  const what = title === '' ? '这一章' : `《${title}》`
  return `请先读${what}的章节全文文件：${path}。\n${BASE_READY_PROMPT}`
}

/**
 * The prompt for a scanned chapter: there is no usable text layer, so the base
 * session reads the page images with `pdf_page`. Low-resolution pages are cheap
 * enough to go through the whole chapter in batches of eight, however long it
 * is; the batch count tells the model how many calls that is. The pending
 * record the host writes before this turn is what makes `pdf_page` visible to a
 * session that is not otherwise a reader conversation.
 * @param {{ pdfPath?: string, bookTitle?: string, chapterTitle?: string, pageCount?: number }} input - the chapter and its PDF.
 * @returns {string} the prompt.
 */
export function baseScanPrompt(input) {
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const path = typeof input.pdfPath === 'string' ? input.pdfPath : ''
  const pages = typeof input.pageCount === 'number' && Number.isFinite(input.pageCount) && input.pageCount > 0 ? input.pageCount : 0
  const batches = pages > 0 ? Math.ceil(pages / 8) : 0
  const coverage = pages === 0
    ? '先看第 1 页确认总页数'
    : `全章共 ${pages} 页，约 ${batches} 批看完`
  const what = title === '' ? '这一章' : `《${title}》`
  return `请通读${what}。${coverage}，这一章是扫描件。前缀任务只是**把这一章过一遍**：明白这一章大概讲什么、每一节在哪些页、关键定义/定理编号在哪；不要逐页精读，不要抄公式，不要写讲解。\n请用 pdf_page 看页：detail 必须是 "scan"（低清，一次最多 8 页）；**从第 1 页开始按顺序分批看，每批最多 8 页**，直到把整章看完；别跳着抽样，也别为了看目录只读前两页。**不要传 path 参数**——本章 PDF 已经绑定好，传了会被当成别的文件拒绝。不要用 detail "read"，不要查文字层，不要用 pwsh/read/grep 查工具或源码，不要读 AGENTS.md。\n看完立刻把**章节地图**作为最后一条回复直接输出（Markdown，**≤800 字**；每节一行：节号/标题 → 页码范围 + 关键概念/定理编号；不要写总览/长表；没看到的标「未核实」）。不要写文件，不要回复 READY，不要回答问题，不要输出摘要。\n本章 PDF（只是告诉你这是哪一份，不要传给 pdf_page）：${path}`
}

/**
 * Upper bound on the OCR Markdown embedded in one scan-map prompt. A chapter
 * whose OCR is longer keeps the page-image path instead of being truncated:
 * a clipped OCR would produce a chapter map with silently missing sections.
 */
export const SCAN_OCR_TEXT_LIMIT = 120000

/**
 * The prompt for a scanned chapter whose usable OCR text already exists.
 *
 * The OCR Markdown rides in the single user message (the base session makes one
 * text-only call, no tools), so the map costs about one ordinary completion
 * instead of a page-image sweep. The output contract is the same as
 * {@link baseScanPrompt}: a ≤800-character map, one line per section, marked
 * 「未核实」 where the OCR did not show it. Only the derived data is read — this
 * never touches the notes' own OCR gate or starts a new recognition.
 * @param {{ ocrText?: string, bookTitle?: string, chapterTitle?: string }} input - the OCR Markdown and chapter names.
 * @returns {string} the prompt.
 */
export function baseScanOcrPrompt(input) {
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const what = title === '' ? '这一章' : `《${title}》`
  const text = typeof input.ocrText === 'string' ? input.ocrText.trim() : ''
  return `以下是${what}的 OCR 文本（Host 已从本章的识别缓存读出，按页给出；OCR 可能有个别识别错误）。前缀任务只是**把这一章过一遍**：明白这一章大概讲什么、每一节在哪些页、关键定义/定理编号在哪；不要逐页精读，不要抄公式，不要写讲解。\n请只依据下面给出的 OCR 文本，不要再调用任何工具，也不要重新读取章节文件或查看页面图像。\n读完立刻把**章节地图**作为最后一条回复直接输出（Markdown，**≤800 字**；每节一行：节号/标题 → 页码范围 + 关键概念/定理编号；不要写总览/长表；没看到的标「未核实」）。不要写文件，不要回复 READY，不要回答问题，不要输出摘要；只输出章节地图。\n\n${text}`
}

/**
 * The preset this plugin declares in its own `cordis.patch.yml`. Chapter
 * conversations mount it when the deployment registered it; a deployment that
 * refused the row (missing packages, older DSH) keeps the default preset.
 * @type {string}
 */
export const PDF_READER_PRESET = 'pdf-reader'

/**
 * The preset to mount, preferring this plugin's own declaration.
 * @param {object} presets - `ctx.get('agentPresets')`.
 * @returns {Promise<object | null | undefined>} the preset, or whatever the deployment resolves as default.
 */
async function preferredPreset(presets) {
  try {
    const preset = await presets.resolve(PDF_READER_PRESET)
    if (preset !== null && typeof preset === 'object' && preset.id === PDF_READER_PRESET) return preset
  } catch {
    // Not registered here: fall through to the deployment default.
  }
  return await presets.resolve()
}

/**
 * The Agent composition every chapter session runs under.
 *
 * DSH composes an agent preset only when the Agent's creator mounts one:
 * `ctx.agents.create` without `meta.agentPreset` and a `setup` that calls
 * `agentPresets.mount` produces a preset-free Agent whose tool catalog holds
 * only the globally registered tools — no `read`, no shell, no editor. The
 * hidden base session created that way could not open its own chapter file and
 * answered with a refusal, and every branch forked from it inherited the same
 * blindness (only `load_workspace_dependencies` and `music_control` were
 * callable). Compositions without a preset registry (SDK / headless) keep the
 * old behaviour: nothing to mount, nothing recorded.
 * @param {object | undefined} presets - `ctx.get('agentPresets')`.
 * @returns {Promise<{ agentPreset: string, setup: (agentCtx: object) => Promise<void> } | null>} the composition, or null.
 */
export async function chapterComposition(presets) {
  if (presets === undefined || presets === null
    || typeof presets.resolve !== 'function' || typeof presets.mount !== 'function') return null
  const preset = await preferredPreset(presets)
  const agentPreset = preset !== null && typeof preset === 'object' ? preset.id : ''
  if (typeof agentPreset !== 'string' || agentPreset === '') return null
  return {
    agentPreset,
    setup: async agentCtx => { await presets.mount(agentCtx, agentPreset) },
  }
}

/**
 * Put a branch session into the Workspace that owns its directory. The sidebar
 * groups Sessions by Workspace membership, so a session created straight
 * through the Agent service — without the workspace attach the session
 * controller does — is listed under 未分组 even though its cwd is the library.
 * @param {object | undefined} registry - `ctx.get('workspaceRegistry')`.
 * @param {string} directory - the session's directory.
 * @param {string} sessionId - the branch session.
 * @returns {Promise<boolean>} whether a Workspace took it.
 */
export async function attachToWorkspace(registry, directory, sessionId) {
  if (registry === undefined || registry === null || typeof registry.resolveByPath !== 'function') return false
  const workspace = await registry.resolveByPath(directory)
  if (workspace === undefined || workspace === null || typeof workspace.attachSession !== 'function') return false
  await workspace.attachSession(sessionId)
  return true
}

/**
 * Sum the token usage of one base session's assistant steps.
 *
 * The session log records `usage` on every `assistant/message`; the prefix cost
 * is the sum of those steps, not just the last response. `totalTokens` already
 * includes the cached input, so it is the number shown to the user; input and
 * output are kept for the tooltip/details.
 * @param {object[]} events - the session snapshot's events.
 * @returns {{ input: number, output: number, total: number, cacheRead: number } | null} the sum, or null when the log has no usage.
 */
export function sumSessionUsage(events) {
  const sum = { input: 0, output: 0, total: 0, cacheRead: 0 }
  for (const event of Array.isArray(events) ? events : []) {
    if (event === null || typeof event !== 'object' || event.type !== 'assistant/message') continue
    const usage = event.data !== null && typeof event.data === 'object' ? event.data.usage : null
    if (usage === null || typeof usage !== 'object') continue
    sum.input += Math.max(0, Number(usage.inputTokens) || 0)
    sum.output += Math.max(0, Number(usage.outputTokens) || 0)
    sum.total += Math.max(0, Number(usage.totalTokens) || 0)
    sum.cacheRead += Math.max(0, Number(usage.cacheReadTokens) || 0)
  }
  return sum.total > 0 ? sum : null
}

/**
 * Prepare (or reuse) the hidden base session of one chapter.
 * @param {{
 *   agents: object, workspace?: object, sessionQuery?: object, presets?: object,
 *   libraryDir: string, book: string, code: string,
 *   cwd: string, pdf: { size: number, mtimeMs: number }, textPath: string,
 *   createMessage: (text: string) => object, newId: () => string,
 *   archive?: (id: string) => Promise<void>, bookTitle?: string, chapterTitle?: string,
 *   agentOptions: { provider: string, model: string },
 *   scan?: boolean, pdfPath?: string, pageCount?: number,
 *   ocrText?: string,
 *   pending?: { put: Function, remove: Function },
 *   forgetChapter?: (sessionId: string) => void,
 *   toolVisibilityChanged?: (sessionId: string) => Promise<void>,
 *   atSeqOf: (boundary: object) => number,
 *   ocrAppendAnchor?: { bytes: number, sha256: string } | null,
 * }} options - the services, the chapter identity and the model the base runs on.
 *   `scan` reads the PDF pages through `pdf_page` instead of the extracted text;
 *   it writes a temporary pending record so that tool is visible to the hidden
 *   base session.
 *   `ocrText` (with `scan`) is a usable OCR Markdown within the size limit: the
 *   map is then generated from that text in one tool-free call, and the
 *   page-image prompt / pending binding stay the fallback when it is absent or
 *   too long.
 *   Rejects with `no-model` when no selection is given and with `base-failed` /
 *   `no-boundary` when the read turn did not complete, so a broken base is never recorded.
 *   `ocrAppendAnchor` is evidence from a verified embedded OCR package that the
 *   current PDF only appended to the original bytes; see chapterSessionsStale.
 * @returns {Promise<{ manifest: object, created: boolean, sessionId: string, mapText?: string, usage?: object | null }>} the map, the base id, a scan's quick-browse map, and the base turn's token usage.
 */
export async function ensureBaseSession(options) {
  const { agents, libraryDir, book, code, pdf } = options
  const ocrText = options.scan === true && typeof options.ocrText === 'string' ? options.ocrText.trim() : ''
  const useOcrMap = ocrText !== '' && ocrText.length <= SCAN_OCR_TEXT_LIMIT
  const existing = await readChapterSessions(libraryDir, book, code)
  // A scan base is only reusable when it was created by this quick-browse
  // path; an older full-read base has no map and must be rebuilt once.
  const reusableScan = options.scan !== true || (existing !== null && existing.scan === true && typeof existing.scanText === 'string')
  if (existing !== null && !chapterSessionsStale(existing, pdf, options.ocrAppendAnchor ?? null) && reusableScan) {
    return {
      manifest: existing,
      created: false,
      sessionId: existing.base.id,
      mapText: typeof existing.scanText === 'string' ? existing.scanText : '',
    }
  }
  if (existing !== null) await staleChapterSessions(libraryDir, book, code)
  const agentOptions = options.agentOptions
  if (agentOptions === null || typeof agentOptions !== 'object'
    || typeof agentOptions.provider !== 'string' || agentOptions.provider === ''
    || typeof agentOptions.model !== 'string' || agentOptions.model === '') {
    // Without a model the agent would answer with an error turn, and the fork
    // would inherit that error instead of the chapter. Refuse before creating.
    throw Object.assign(new Error('基础会话缺少默认模型（provider/model）'), { code: 'no-model' })
  }
  const composition = await chapterComposition(options.presets)
  const baseSetup = composition === null
    ? undefined
    : async agentCtx => {
      await composition.setup(agentCtx)
      // The base has exactly one job; without this it wanders into the
      // workspace instructions and the plugin source (T-20261206-36).
      restrictBaseTools(agentCtx, options.scan === true ? (useOcrMap ? [] : ['pdf_page']) : ['read'])
    }
  const id = options.newId()
  const handle = await agents.create({
    sessionId: id,
    meta: {
      cwd: options.cwd,
      ...(composition === null ? {} : { agentPreset: composition.agentPreset }),
    },
    agentOptions,
    ...(baseSetup === undefined ? {} : { setup: baseSetup }),
  })
  const agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
  const archive = typeof options.archive === 'function'
    ? options.archive
    : options.workspace !== undefined && typeof options.workspace.archiveSession === 'function'
      ? (sessionId) => options.workspace.archiveSession(sessionId, { stopActivity: true })
      : null
  // Disposing keeps the persisted log readable for forks; the base is never
  // handed to the UI, so a failure has to clean up the same way.
  const dispose = async () => {
    if (handle === null || handle === undefined || typeof handle.dispose !== 'function') return
    try {
      await handle.dispose()
    } catch {
      // Already gone.
    }
  }
  const prompt = options.scan === true
    ? useOcrMap
      ? baseScanOcrPrompt({
        ocrText,
        bookTitle: options.bookTitle,
        chapterTitle: options.chapterTitle,
      })
      : baseScanPrompt({
        pdfPath: options.pdfPath,
        bookTitle: options.bookTitle,
        chapterTitle: options.chapterTitle,
        pageCount: options.pageCount,
      })
    : baseReadPrompt({ textPath: options.textPath ?? chapterTextPath(libraryDir, book, code), bookTitle: options.bookTitle, chapterTitle: options.chapterTitle })
  // `pdf_page` only exists for sessions that resolve to a chapter. A hidden base
  // session has no title yet, so a temporary pending record binds it to this
  // chapter for the turn; it is removed before the base is archived.
  let boundPending = false
  const pending = options.pending
  if (options.scan === true && !useOcrMap && pending !== undefined && typeof pending.put === 'function') {
    await pending.put(id, {
      title: `[${book} ${code}] 通读`,
      bookId: book,
      code,
      mode: 'qa',
    })
    boundPending = true
    // The Agent was created before its temporary chapter binding existed, so
    // its visibility pass cached "no chapter" and withheld pdf_page. Drop that
    // negative answer, then publish the new grant before asking the model to
    // read the pages; otherwise the hidden base has no pdf_page to call and
    // fails with "基础会话没有读取章节文件".
    if (typeof options.forgetChapter === 'function') options.forgetChapter(id)
    if (typeof options.toolVisibilityChanged === 'function') await options.toolVisibilityChanged(id)
  }
  try {
    agent.followup(options.createMessage(prompt))
    await agent.whenIdle()
  } finally {
    if (boundPending && pending !== undefined) {
      try {
        await pending.remove(id)
      } catch {
        // A stale pending record is harmless; the chapter row ignores archived sessions.
      }
    }
  }
  const boundary = agents.turnBoundaryOf(agent.session ?? agent)
  let atSeq = options.atSeqOf(boundary)
  let failure = ''
  let mapText = ''
  let usage = null
  // `lastStepBoundary` can end a step rather than the turn; a branch may only
  // fork at a closed turn, so prefer the log's last `turn/end` when readable.
  // That same event says whether the read happened: a turn that did not complete
  // must not become a recorded base.
  if (options.sessionQuery !== undefined && typeof options.sessionQuery.readSession === 'function') {
    try {
      const snapshot = await options.sessionQuery.readSession(id)
      const events = Array.isArray(snapshot.events) ? snapshot.events : []
      const ends = events.filter(event => event.type === 'turn/end' && Number.isFinite(event.seq))
      if (ends.length > 0) {
        const last = ends.reduce((left, right) => (Number(right.seq) > Number(left.seq) ? right : left))
        atSeq = Number(last.seq)
        const kind = turnEndKind(last)
        if (kind !== '' && kind !== 'completed') {
          failure = kind === 'error' ? turnEndMessage(last) : `基础会话没有完成（${kind}）`
        }
        // A completed turn that never produced a tool result never opened the
        // chapter: the branch would fork a READY-only prefix with no text.
        const opened = events.some(event => event.type === 'tool/result'
          && (event.data === null || event.data === undefined || event.data.error === undefined))
        // The OCR path is one tool-free text call: its equivalent of "opened"
        // is the non-empty final assistant map checked below, not a tool result.
        if (failure === '' && !useOcrMap && !opened) failure = '基础会话没有读取章节文件'
        if (options.scan === true && failure === '') {
          // The scan base's only deliverable is the last non-empty assistant
          // text: the quick-browse map. A READY-only answer is a failure.
          for (let index = events.length - 1; index >= 0; index -= 1) {
            const event = events[index]
            if (event === null || typeof event !== 'object' || event.type !== 'assistant/message') continue
            const content = event.data !== null && typeof event.data === 'object' && event.data.message !== null
              && typeof event.data.message === 'object' && Array.isArray(event.data.message.content)
              ? event.data.message.content
              : []
            const text = content
              .filter(block => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
              .map(block => block.text)
              .join('\n')
              .trim()
            if (text !== '') {
              mapText = text
              break
            }
          }
          if (mapText === '' || /^READY[.!]?$/iu.test(mapText)) failure = '基础会话没有写出章节地图'
        }
      }
      usage = sumSessionUsage(events.filter(event => Number(event.seq) <= atSeq))
    } catch {
      // Keep the boundary value; the branch step will reject an open turn.
    }
  }
  // The OCR path's whole deliverable is the final assistant map: a turn that
  // completed without producing non-empty text is not a usable prefix, even
  // when the log reader could not surface a turn/end to trigger the check above.
  if (useOcrMap && failure === '' && mapText.trim() === '') failure = '基础会话没有写出章节地图'
  if (failure !== '') {
    if (archive !== null) await archive(id)
    await dispose()
    throw Object.assign(new Error(failure), { code: 'base-failed' })
  }
  if (!Number.isFinite(atSeq) || atSeq < 1) {
    await dispose()
    throw Object.assign(new Error('基础会话没有可用的轮次边界'), { code: 'no-boundary' })
  }
  const baseMap = withBaseSession(null, { id, atSeq }, pdf)
  const manifest = options.scan === true
    ? { ...baseMap, scan: true, scanText: mapText }
    : baseMap
  await writeChapterSessions(libraryDir, book, code, manifest)
  if (archive !== null) await archive(id)
  await dispose()
  return { manifest, created: true, sessionId: id, mapText, usage }
}

const BRIEF_SECTION = {
  name: 'pdfdesk:chapter-brief',
  order: 500,
  // The section now carries the literal chapter text; `{{…}}` in LaTeX must
  // not be resolved as prompt variables. This also keeps the small T-22 brief
  // safe when a path or title happens to contain braces.
  interpolate: false,
  retirement: '本期章节说明不再适用。',
}

/**
 * The system-prompt service for one context, or undefined. Cordis throws when a
 * context accesses a service it does not expose, so an optional service must be
 * read through `ctx.get`, never `ctx.<name>`.
 * @param {object} ctx - the agent or plugin context.
 * @returns {object | undefined} the service.
 */
function promptService(ctx) {
  if (ctx === null || typeof ctx !== 'object' || typeof ctx.get !== 'function') return undefined
  try {
    return ctx.get('systemPrompt')
  } catch {
    return undefined
  }
}

/**
 * Restrict one agent's tool catalog to the names its job needs.
 *
 * The restriction is scoped to the agent's context: the deployment preset keeps
 * registering every global tool, and every other session keeps seeing them.
 * @param {object} agentCtx - the agent setup context.
 * @param {readonly string[]} allow - global tool names the agent may call.
 * @returns {void}
 */
function restrictAgentTools(agentCtx, allow) {
  if (agentCtx === null || typeof agentCtx !== 'object' || typeof agentCtx.get !== 'function') return
  let tools
  try {
    tools = agentCtx.get('tools')
  } catch {
    return
  }
  if (tools === null || tools === undefined || typeof tools.restrict !== 'function') return
  let masked = false
  try {
    tools.restrict({ allow })
    masked = true
  } catch {
    // A host without scoped restrictions — or one where one optional allow
    // name is not inherited — keeps the prompt-only guard. The deny fallback
    // below still removes the code-execution escape hatch from this branch.
  }
  if (!masked) try {
    // DSH's restrict accepts unknown deny names as forward declarations. This
    // second, intersecting mask matters when the allow call above threw: the
    // hidden note branch must not be able to reach the general code tool and
    // build its own ad-hoc card store (seen in a real timed-out generation).
    tools.restrict({ deny: ['cua_run_code', 'pwsh', 'workflow', 'subagent', 'subagent_fork'] })
  } catch {
    // A host without scoped restrictions keeps the prompt-only guard.
  }
}

/**
 * Restrict a hidden base session to the tools its one job needs.
 *
 * The base used to see the full preset (pwsh, grep, read, …) and, with the
 * workspace AGENTS.md in context, spent minutes reading the plugin source
 * instead of the chapter (3m45s for a 40-page scan). The branch still gets the
 * chapter tools, but no longer the whole deployment preset.
 * @param {object} agentCtx - the agent setup context.
 * @param {string[]} allow - global tool names the base may call.
 * @returns {void}
 */
function restrictBaseTools(agentCtx, allow) {
  restrictAgentTools(agentCtx, allow)
}

/**
 * Global tools a chapter conversation may call.
 *
 * A branch used to inherit the whole deployment preset: 40 tools and 38 KB of
 * schemas (T-20261206-41 measured it), of which only the five PDF tools are ever
 * useful. `pwsh`, `workflow`, `subagent*`, `schedule_*`, `plugin_manager`,
 * goals, jobs, web and skills were all shipped into every turn. Kept: the PDF
 * tools, the article writer, the concept marker, the figure renderer (答疑 and
 * 习题 call it when the reader asks for a figure) and the file tools an
 * artifact conversation may need to patch a product.
 * @type {readonly string[]}
 */
export const BRANCH_TOOL_ALLOW = Object.freeze([
  'article_pdf',
  'chapter_index',
  'concept_mark',
  'edit',
  'pdfdesk_exercise_batch',
  'figure_render',
  'pdf_find',
  'pdf_page',
  'pdf_text',
  'note_cards_put',
  'read',
  'read_image',
  'write',
])

/**
 * The section registration object for one brief. The text callback is stable
 * per setup so assembly sees the same commit across turns.
 * @param {string} text - the trimmed brief.
 * @returns {object} the `systemPrompt.section` config.
 */
function briefSection(text) {
  return { ...BRIEF_SECTION, text: () => text }
}

/**
 * Register the brief on an already-live branch agent. Existing branches were
 * created before the section existed; when the session is open, this upgrades
 * it in place. A branch that is not live is reported as not applied, so the
 * caller can fall back to the old composer draft.
 * @param {object} agents - the agent service.
 * @param {string} sessionId - the branch session id.
 * @param {string} [brief] - the chapter instructions.
 * @returns {boolean} whether a live agent received the section.
 */
function applyBriefToAgent(agents, sessionId, brief) {
  const text = typeof brief === 'string' ? brief.trim() : ''
  if (text === '' || agents === null || typeof agents !== 'object' || typeof agents.get !== 'function') return false
  const agent = agents.get(sessionId)
  const prompt = agent !== null && agent !== undefined ? promptService(agent.ctx) : undefined
  if (prompt === undefined || prompt === null || typeof prompt.section !== 'function') return false
  try {
    prompt.section(briefSection(text))
    return true
  } catch {
    return false
  }
}

/**
 * Wrap the preset composition with the chapter's operating brief, registered as
 * a session-scoped system-prompt section. The brief used to be pasted into the
 * composer as a user draft; a section keeps the input box empty while the model
 * still receives the paths and reading rules. Compositions without the system
 * prompt service (SDK / headless) simply skip it.
 * @param {object | null} composition - the preset composition, or null.
 * @param {string} brief - the chapter instructions.
 * @param {{ applied?: boolean, reason?: string }} [outcome] - receives whether the section landed.
 * @returns {((agentCtx: object) => Promise<void>) | undefined} the setup callback.
 */
export function branchSetup(composition, brief, outcome) {
  const text = typeof brief === 'string' ? brief.trim() : ''
  if (composition === null && text === '') return undefined
  if (outcome !== undefined) outcome.applied = false
  return async agentCtx => {
    if (composition !== null && typeof composition.setup === 'function') await composition.setup(agentCtx)
    // A chapter conversation needs the chapter tools, not the deployment's whole
    // tool catalog: the preset keeps registering globals, this scope trims them.
    if (composition !== null) restrictAgentTools(agentCtx, BRANCH_TOOL_ALLOW)
    if (text === '') {
      if (outcome !== undefined) outcome.reason = 'no-text'
      return
    }
    if (agentCtx === null || typeof agentCtx !== 'object') {
      if (outcome !== undefined) outcome.reason = 'no-context'
      return
    }
    const prompt = promptService(agentCtx)
    if (prompt === undefined || prompt === null || typeof prompt.section !== 'function') {
      if (outcome !== undefined) outcome.reason = 'no-prompt-service'
      return
    }
    try {
      prompt.section(briefSection(text))
      if (outcome !== undefined) outcome.applied = true
    } catch (error) {
      if (outcome !== undefined) outcome.reason = `section-threw: ${error !== null && error !== undefined && typeof error.message === 'string' ? error.message : String(error)}`
    }
  }
}

/**
 * The fatal error a branch has already recorded, when it can never answer.
 * A branch created without a model selection (the fresh `isSeeded:false` path
 * before T-20261206-34's `agentOptions` fix) has its first turn end with
 * `has no provider/model`; returning that session on every later click would
 * keep the mode permanently broken. A branch whose log cannot be read is not
 * declared broken.
 * @param {object | undefined} sessionQuery - the session reader.
 * @param {string} sessionId - the branch session.
 * @returns {Promise<string>} the fatal message, or '' when the branch is usable.
 */
async function branchFatalError(sessionQuery, sessionId) {
  if (sessionQuery === undefined || sessionQuery === null || typeof sessionQuery.readSession !== 'function') return ''
  try {
    const snapshot = await sessionQuery.readSession(sessionId)
    const events = Array.isArray(snapshot.events) ? snapshot.events : []
    for (const event of events) {
      if (event.type !== 'turn/end' || turnEndKind(event) !== 'error') continue
      const message = turnEndMessage(event)
      if (/no provider\/model/iu.test(message)) return message
    }
  } catch {
    // Unreadable is not broken; keep the existing branch.
  }
  return ''
}

/**
 * Retry the branch's chapter section once the agent exists.
 *
 * `branchSetup` registers the section while the agent is being created; a
 * preset that is still settling can leave `systemPrompt` unreachable at that
 * instant (2026-12-06: one 导读 branch fell back to a composer draft while a
 * 答疑 branch created minutes later got its section). The live agent exposes
 * the same service, so one retry covers the race and also upgrades a reused
 * branch whose agent is already open.
 * @param {object} agents - the agent service.
 * @param {string} sessionId - the branch session.
 * @param {string} text - the section text.
 * @param {{ applied?: boolean, reason?: string }} outcome - updated on success.
 * @returns {void}
 */
function settleBriefSection(agents, sessionId, text, outcome) {
  if (outcome.applied === true || text === '') return
  if (!applyBriefToAgent(agents, sessionId, text)) return
  outcome.applied = true
  outcome.reason = ''
}

/**
 * Whether the workspace registry already archived one session.
 *
 * A chapter's `sessions.json` remembers its branch ids; the registry remembers
 * which sessions the sidebar hides. The two drift when the blank-session
 * cleanup archives an unused branch, so a reuse check has to read both.
 * @param {object | undefined} workspace - `ctx.get('workspaceRegistry')`.
 * @param {string} sessionId - the branch session.
 * @returns {boolean} true when the id sits in the archive set.
 */
function isArchivedBranch(workspace, sessionId) {
  if (workspace === undefined || workspace === null || sessionId === '') return false
  const ids = workspace.archivedSessionIds
  return Array.isArray(ids) && ids.includes(sessionId)
}

/**
 * The session one mode should talk in: its existing branch, a fresh seeded
 * fork of the base at the recorded boundary, or — when `section` is requested —
 * a fresh branch whose whole chapter rides in a hidden session-scoped system
 * section (no inherited READY turn to render).
 * @param {{ agents: object, sessionQuery: object, workspace?: object, presets?: object,
 *   libraryDir: string, book: string, code: string,
 *   cwd: string, manifest: object, mode: string, brief?: string,
 *   chapterText?: string, scan?: boolean, scanMap?: string,
 *   section?: boolean, agentOptions?: object, fresh?: boolean,
 *   pending?: { put: Function, remove?: Function }, pendingTitle?: string,
 *   newId: () => string }} options - the services and the chapter map.
 *   `scan` puts the base's quick-browse map into a fresh no-seed branch, so the
 *   scan prefix is fast and the READY turn never enters the conversation.
 *   `agentOptions` is required for a fresh (non-seeded) branch: a seeded prefix
 *   carried the base's request header and model selection, but a fresh branch
 *   has neither, so the first turn fails with `no provider/model` unless the
 *   caller supplies the same route the base used.
 *   `fresh` skips the existing branch even when it is healthy, so 另起 gets a
 *   new conversation instead of a renamed old one.
 *   `pending` binds each newly created branch to its chapter before
 *   `agents.create` fires `agent/created`, so the first tool table already
 *   includes `pdf_text`/`article_pdf` instead of caching a negative lookup.
 * @returns {Promise<{ manifest: object, sessionId: string, created: boolean, briefApplied: boolean, briefReason?: string }>} the selected branch.
 */
export async function ensureBranchSession(options) {
  const { agents, sessionQuery, libraryDir, book, code, mode } = options
  let manifest = options.manifest
  if (!SESSION_MODES.includes(mode)) throw Object.assign(new Error(`未知模式：${mode}`), { code: 'bad-mode' })
  if (manifest === null || typeof manifest !== 'object' || typeof manifest.base !== 'object' || manifest.base === null) {
    throw Object.assign(new Error('本章还没有基础会话'), { code: 'no-base' })
  }
  const sectionText = options.scan === true
    ? scanSectionText(options.brief, options.scanMap)
    : chapterSectionText(options.brief, options.chapterText)
  const agentOptions = options.agentOptions !== null && typeof options.agentOptions === 'object'
    && typeof options.agentOptions.provider === 'string' && options.agentOptions.provider !== ''
    && typeof options.agentOptions.model === 'string' && options.agentOptions.model !== ''
    ? options.agentOptions
    : null
  // `fresh` is the reader's 另起 (start a new conversation): this mode already
  // has a healthy branch, and reusing it would rename that conversation and
  // carry its whole history along — the opposite of what the button says.
  const existing = options.fresh === true ? '' : branchSessionId(manifest, mode)
  if (existing !== '') {
    const fatal = await branchFatalError(sessionQuery, existing)
    const sectionBranch = manifest.sections !== null && typeof manifest.sections === 'object'
      && manifest.sections[mode] === true
    // A scan branch created before the map path inherited the base's READY
    // turn; the first scan click after this upgrade replaces it with a clean
    // no-seed map branch. Old branches still forever if we reused them.
    const needsScanRebuild = options.scan === true && !sectionBranch
    // The sidebar's blank cleanup archives a branch nobody ever asked a question
    // in (it looks like an unused blank). Reopening that id would select a
    // session the list deliberately hides, so it is rebuilt like a dead branch.
    const archivedBranch = isArchivedBranch(options.workspace, existing)
    if (fatal === '' && !needsScanRebuild && !archivedBranch) {
      // A branch created by the section path already carries the section text;
      // an older seeded branch must keep the small brief, or the whole chapter
      // would be duplicated on top of its inherited tool result.
      const applied = applyBriefToAgent(agents, existing, sectionBranch ? sectionText : options.brief)
      return { manifest, sessionId: existing, created: false, briefApplied: applied }
    }
    // The branch can never answer (e.g. it was created without a model before
    // the agentOptions fix) or is an old scan seed. Archive it and drop the
    // mapping so this click creates the right branch instead of reopening it.
    if (options.workspace !== undefined && options.workspace !== null
      && typeof options.workspace.archiveSession === 'function') {
      try {
        await options.workspace.archiveSession(existing, { stopActivity: true })
      } catch {
        // Archiving is cleanup; the new branch below is still better than reuse.
      }
    }
    const branches = manifest.branches !== null && typeof manifest.branches === 'object' ? { ...manifest.branches } : {}
    delete branches[mode]
    const sections = manifest.sections !== null && typeof manifest.sections === 'object' ? { ...manifest.sections } : {}
    delete sections[mode]
    manifest = { ...manifest, branches, sections }
    await writeChapterSessions(libraryDir, book, code, manifest)
  }
  const bindPending = async sessionId => {
    if (options.pending === undefined || options.pending === null
      || typeof options.pending.put !== 'function') return false
    const proposed = typeof options.pendingTitle === 'string' ? options.pendingTitle.trim() : ''
    const fallback = `${book} ${code} ${mode}`.trim()
    await options.pending.put(sessionId, {
      title: (proposed === '' ? fallback : proposed).slice(0, 200),
      bookId: book,
      code,
      mode,
    })
    return true
  }
  const createBranch = async (sessionId, bound, createOptions) => {
    try {
      await agents.create(createOptions)
    } catch (error) {
      if (bound && typeof options.pending?.remove === 'function') {
        await options.pending.remove(sessionId).catch(() => {})
      }
      throw error
    }
  }
  if (options.section === true || options.scan === true) {
    // The text/scan map is already on disk; no base turn is inherited, so the
    // branch starts with no inherited history and Chat never shows the READY
    // exchange. The model still sees the section through the hidden system text.
    if (sectionText === '') {
      throw Object.assign(new Error(options.scan === true ? '章节地图为空' : '章节全文为空'), { code: 'no-text' })
    }
    if (agentOptions === null) {
      // A fresh branch has no inherited request header; refusing is better than
      // creating a session whose first turn can only fail with no provider/model.
      throw Object.assign(new Error('新分支缺少默认模型（provider/model）'), { code: 'no-model' })
    }
    const composition = await chapterComposition(options.presets)
    const outcome = { applied: false }
    const setup = branchSetup(composition, sectionText, outcome)
    const sessionId = options.newId()
    // The branch is visible to the browser the instant agents.create emits
    // agent/created. Bind its chapter first; a client /pending POST that only
    // arrives after this HTTP response is already too late for a queued solve.
    const bound = await bindPending(sessionId)
    await createBranch(sessionId, bound, {
      sessionId,
      meta: {
        cwd: options.cwd,
        isSeeded: false,
        ...(composition === null ? {} : { agentPreset: composition.agentPreset }),
      },
      // A fresh branch has no inherited request header, so the model selection
      // must come from the caller; without it the first turn fails with
      // `no provider/model` (session-2cf9e31c, Serre c08 导读).
      ...(agentOptions === null ? {} : { agentOptions }),
      ...(setup === undefined ? {} : { setup }),
    })
    // The setup's section registration can miss while a freshly mounted preset
    // settles (observed once on 2026-12-06: an empty composer draft showed up
    // instead). Retry from the live agent before falling back to the composer.
    settleBriefSection(agents, sessionId, sectionText, outcome)
    await attachToWorkspace(options.workspace, options.cwd, sessionId)
    const next = withBranchSession(manifest, mode, sessionId)
    const marked = {
      ...next,
      sections: {
        ...(next.sections !== null && typeof next.sections === 'object' ? next.sections : {}),
        [mode]: true,
      },
    }
    await writeChapterSessions(libraryDir, book, code, marked)
    return {
      manifest: marked,
      sessionId,
      created: true,
      briefApplied: outcome.applied === true,
      briefReason: typeof outcome.reason === 'string' ? outcome.reason : '',
    }
  }
  const snapshot = await sessionQuery.readSession(manifest.base.id)
  // Fork through the base's last completed turn, never a step boundary.
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const ends = events.filter(event => event.type === 'turn/end' && Number.isFinite(event.seq))
  const boundary = ends.length === 0 ? manifest.base.atSeq : Math.max(...ends.map(event => Number(event.seq)))
  const prefix = events.filter(event => Number(event.seq) <= boundary)
  if (prefix.length === 0) throw Object.assign(new Error('基础会话日志为空'), { code: 'no-seed' })
  const composition = await chapterComposition(options.presets)
  const outcome = { applied: false }
  const setup = branchSetup(composition, sectionText, outcome)
  const sessionId = options.newId()
  const bound = await bindPending(sessionId)
  await createBranch(sessionId, bound, {
    sessionId,
    seed: prefix,
    inheritedEventCount: prefix.length,
    // DSH 0.2.2-rc.3+: a fork names the shared parent prefix beside the seed.
    // `endSeq` is that prefix length (the first N stored events of the base),
    // which is exactly what `prefix` holds here. Without it the JSONL/SQLite
    // back ends cannot tell a fork from a fresh session with replayed events.
    parentSource: { sessionId: manifest.base.id, endSeq: prefix.length },
    meta: {
      cwd: options.cwd,
      isSeeded: true,
      ...(composition === null ? {} : { agentPreset: composition.agentPreset }),
    },
    ...(agentOptions === null ? {} : { agentOptions }),
    ...(setup === undefined ? {} : { setup }),
  })
  settleBriefSection(agents, sessionId, sectionText, outcome)
  await attachToWorkspace(options.workspace, options.cwd, sessionId)
  const next = withBranchSession(manifest, mode, sessionId)
  await writeChapterSessions(libraryDir, book, code, next)
  return {
    manifest: next,
    sessionId,
    created: true,
    briefApplied: outcome.applied === true,
    briefReason: typeof outcome.reason === 'string' ? outcome.reason : '',
  }
}
