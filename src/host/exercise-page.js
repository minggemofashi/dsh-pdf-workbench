/**
 * The exercise page the **Host** builds, and the model only fills answers into
 * (2026-12-14).
 *
 * Until this module, one 习题 page was written by the model in a single
 * `article_pdf` call: it decided which problems to include, and a page that
 * promised eight problems but answered one was the model's own choice. The new
 * contract splits the work by what each side can be trusted with:
 *
 *   - the Host owns the **page**: every problem of one 习题 group (the run of
 *     `exr` records that belongs to one section), in book order, each with the
 *     chapter source's own statement, one `##` section per problem;
 *   - the model owns **answers only**: it returns one fenced
 *     `pdfdesk-solutions` block, one `<!-- 地址：thm-exr-1 -->` marker per
 *     problem it solved, and the Host splices those bodies into the page.
 *
 * One group always means one product: the stem is derived from the book, the
 * chapter and the group's own printed label ({@link exerciseStemOf}), so a
 * second run of the same group appends or replaces answers in the same
 * `<stem>.md` instead of publishing a sibling page.
 *
 * The answers live in `<stem>.solutions.json` beside the Markdown, because the
 * Markdown is a rendering of them ({@link buildExerciseMarkdown}): a rebuild, a
 * missing problem or a repaired statement is re-projected from the sidecar
 * without losing a single answer. `<stem>.addresses.json` maps the page's `##`
 * sections to P4 addresses exactly as `article_pdf` does, so the rendered page
 * keeps its per-section anchors and its 「看笔记」 bridge.
 *
 * @module dsh-pdf-workbench/exercise-page
 */
import { readFile, rename, rm, writeFile } from 'node:fs/promises'

import { buildNoteIndex, isNoteAddress } from './note-cards.js'
import { exerciseSectionIdsOf, skeletonExerciseLabelOf } from './note-projection.js'

/** Format written into `<stem>.solutions.json`; a different number is not ours. */
export const SOLUTIONS_FORMAT = 1

/**
 * Format written into `<stem>.addresses.json`. The same number and the same
 * shape `article_pdf` writes (`ADDRESSES_FORMAT` in `article-tool.js`), because
 * the page it anchors is read by the very same renderer.
 */
export const EXERCISE_ADDRESSES_FORMAT = 1

/**
 * Longest product stem this module writes, in code points.
 *
 * A file name is not a place for a paragraph: the same bound `article-tool.js`
 * puts on a 长文 title (`MAX_TITLE = 80`) keeps a product openable on every
 * platform. A longer stem is cut, never refused — the trailing 「解答」 is what
 * makes the stem read as an exercise page, so it is the part kept.
 */
export const MAX_STEM_CHARS = 80

/**
 * The one line a problem without a solution prints where the `::: prf` box will
 * be. Kept out of the box on purpose: an empty 证明 frame reads as a broken
 * proof, while a plain line reads as "not written yet".
 */
export const PENDING_SOLUTION_TEXT = '（解答待生成）'

/** The suffix every exercise product's stem carries. */
const SOLUTIONS_SUFFIX = '解答'

/**
 * One problem of an exercise group, as both routes answer it.
 * @typedef {object} ExerciseProblem
 * @property {string} address - the P4 address (`thm-exr-…`).
 * @property {string} number - the number the book printed (`1`, `3.1`), or ''.
 * @property {number} page - the page the problem starts on, 0 when unknown.
 * @property {string} title - its printed label (`习题 3.1`), or ''.
 * @property {string} statement - the book's statement, verbatim (may be '').
 */

/**
 * One 习题 group: the problems of one section's run, in book order.
 * @typedef {object} ExerciseGroup
 * @property {string} sectionId - the section the run belongs to.
 * @property {string} label - its group label (`习题一`, or `章首练习` for a run before the first numbered section).
 * @property {number} order - the section's order in the chapter.
 * @property {string[]} addresses - the problems' P4 addresses, in book order.
 * @property {ExerciseProblem[]} problems - the same problems, with their text.
 */

/**
 * One stored answer.
 * @typedef {object} ExerciseSolution
 * @property {string} address - the problem it answers.
 * @property {string} body - the answer's Markdown.
 * @property {string} updatedAt - when this body was written (ISO, '' when unknown).
 */

/**
 * One `{ headingIndex, address }` pair of `<stem>.addresses.json`.
 * @typedef {object} HeadingAnchor
 * @property {number} headingIndex - 0-based position among the page's `##` lines.
 * @property {string} address - the P4 address that section is about.
 */

/* ------------------------------------------------------------------ text -- */

/**
 * A string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the string.
 */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * A trimmed string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the text.
 */
function trimOf(value) {
  return textOf(value).trim()
}

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for an object that is not null and not an array.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A 1-based page number, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the page.
 */
function pageOf(value) {
  const page = Math.round(Number(value))
  return Number.isFinite(page) && page >= 1 ? page : 0
}

/* --------------------------------------------------------------- groups -- */

/**
 * The section a group's problems belong to, and the order its sections render in.
 *
 * `sectionForTheorem` is the projection's own rule (page containment plus the
 * two source hints), so a problem that sits above its section heading on the
 * same page lands where the note page puts it. The list is sorted the way
 * `projectNoteDocument` sorts it — by `order`, its array position as the
 * fallback — because `sectionForPage`, one of the rule's branches, reads the
 * *last* section that starts at or before a page.
 * @param {object[]} sections - `buildNoteIndex(source).sections`, in file order.
 * @returns {object[]} the same records in render order.
 */
function orderedSectionsOf(sections) {
  return sections
    .map((section, position) => ({ section, position }))
    .sort((left, right) => {
      const leftOrder = Number(left.section.order)
      const rightOrder = Number(right.section.order)
      const leftKey = Number.isFinite(leftOrder) && leftOrder >= 0 ? Math.trunc(leftOrder) : left.position
      const rightKey = Number.isFinite(rightOrder) && rightOrder >= 0 ? Math.trunc(rightOrder) : right.position
      return leftKey - rightKey
    })
    .map(item => item.section)
}

/**
 * Every 习题 group of one chapter source, in section order.
 *
 * A group is one section's run of `kind: 'exr'` records: the same unit the note
 * page prints as one 「习题一」 row and the model used to be asked to turn into
 * one page. The label comes from the projection's own rule
 * ({@link skeletonExerciseLabelOf}), so the Host's product name, the note card's
 * row and the chat request all name the run the same way.
 *
 * Addresses follow the source's own order (`buildNoteIndex` walks `theorems`),
 * which is the book's order. A problem whose section cannot be resolved (a
 * chapter with no sections, an unparseable page) belongs to no group and is
 * left out: the note page shows no group row for it either.
 * @param {object | null} source - a `ChapterSource` record (or anything).
 * @returns {ExerciseGroup[]} the groups, in section order.
 */
export function exerciseGroupsOf(source) {
  const index = buildNoteIndex(source)
  const sections = orderedSectionsOf(index.sections)
  const sectionIds = exerciseSectionIdsOf(index.theorems, sections)
  /** @type {Map<string, ExerciseGroup>} */
  const groups = new Map()
  for (const [address, entry] of index.byAddress) {
    if (!isNoteAddress(address)) continue
    if (entry.family !== 'theorem') continue
    const record = /** @type {Record<string, unknown>} */ (entry.record)
    if (trimOf(record.kind) !== 'exr') continue
    // One shared map decides the block's section, so a block whose last problem
    // is printed on the next section's page stays one group (see
    // `exerciseSectionIdsOf`).
    const ownerId = sectionIds.get(address) ?? ''
    const section = ownerId === '' ? null : sections.find(item => trimOf(item.id) === ownerId) ?? null
    if (section === null) continue
    const sectionId = trimOf(section.id)
    if (sectionId === '') continue
    let group = groups.get(sectionId)
    if (group === undefined) {
      const order = Number(section.order)
      group = {
        sectionId,
        label: skeletonExerciseLabelOf(section),
        order: Number.isFinite(order) && order >= 0 ? Math.trunc(order) : sections.indexOf(section),
        addresses: [],
        problems: [],
      }
      groups.set(sectionId, group)
    }
    group.addresses.push(address)
    group.problems.push({
      address,
      number: trimOf(record.number),
      page: pageOf(entry.page),
      title: trimOf(entry.title),
      statement: textOf(record.statement),
    })
  }
  return [...groups.values()]
}

/* --------------------------------------------------- anchors without sidecar -- */

/**
 * The 习题 label an artifact's own file name names: `… 习题四 解答` → `习题四`.
 *
 * The stem is the only place a product says which printed run it answers when
 * the model wrote the page directly (no `<stem>.addresses.json`). A stem with
 * no 习题 number is not treated as an exercise product here, exactly like the
 * note page's discovery rule (`exerciseProductsOf`).
 * @param {unknown} stem - a product stem (file name without its extension).
 * @returns {string} the label (`习题一` …), or '' when the name carries none.
 */
export function exerciseLabelFromStem(stem) {
  const text = trimOf(stem)
  // The synthetic chapter-opening group has a descriptive label instead of a
  // printed exercise number; it must still pair with a product named after it.
  if (/章首练习/u.test(text)) return '章首练习'
  const found = /习题\s*([一二三四五六七八九十百零〇]+)/u.exec(text)
  return found === null ? '' : `习题${found[1]}`
}

/**
 * How many top-level `## ` exercise sections one Markdown page has.
 *
 * This is the positional rule the renderer's heading anchors use
 * (`h2HeadingLines` in `html-render.js`): a line counts only when `##` is
 * followed by whitespace at column 0, `###` never counts, and a fenced block
 * hides the lines inside it. A fallback pairing must use the very same count or
 * it would hand one problem's address to another problem's section.
 * @param {unknown} markdown - the product source.
 * @returns {number} the heading count.
 */
export function exerciseHeadingCount(markdown) {
  let count = 0
  let fence = ''
  for (const line of String(markdown ?? '').split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence) fence = ''
      continue
    }
    if (fence === '' && /^##\s/u.test(line)) count += 1
  }
  return count
}

/**
 * Every exercise address of one chapter source, in book order.
 * @param {object | null} source - a `ChapterSource` record, or anything.
 * @returns {string[]} the usable `exr` addresses.
 */
function chapterExerciseAddresses(source) {
  const record = isRecord(source) ? source : {}
  const theorems = Array.isArray(record.theorems) ? record.theorems : []
  const addresses = []
  for (const row of theorems) {
    if (!isRecord(row) || row.kind !== 'exr') continue
    if (typeof row.id === 'string' && isNoteAddress(row.id)) addresses.push(row.id)
  }
  return addresses
}

/**
 * Heading anchors for an exercise product that has no usable `.addresses.json`.
 *
 * A model told `解答习题一` writes the page directly with `article_pdf` and
 * often forgets the `addresses` argument, so the sidecar never exists. The
 * chapter source still knows each printed group: a product whose own file name
 * names `习题N` is paired with the source group carrying that same label — and
 * only when the page's `##` count equals that group's problem count. The equal
 * count is a hard gate: a wrong address would send a 拆解 to the wrong problem,
 * no button is the acceptable failure.
 *
 * A product whose name carries no 习题 number keeps the older whole-chapter
 * fallback: it pairs with every `exr` address only when the two counts match
 * (the 片 F rule for pre-sidecar pages). Once the name claims a group, the
 * chapter-wide list is never tried — a mismatched group stays unpaired.
 * @param {object | null} source - the chapter source record.
 * @param {unknown} stem - the product stem (file name without its extension).
 * @param {unknown} headingCount - the page's top-level `##` count.
 * @returns {Array<{ headingIndex: number, address: string }>} the inferred anchors, or [].
 */
export function inferredExerciseAnchors(source, stem, headingCount) {
  const count = typeof headingCount === 'number' && Number.isInteger(headingCount) && headingCount > 0 ? headingCount : 0
  if (!isRecord(source) || count === 0) return []
  const label = exerciseLabelFromStem(stem)
  if (label !== '') {
    const group = exerciseGroupsOf(source).find(item => item.label.replace(/\s+/gu, '') === label)
    if (group === undefined || group.addresses.length !== count) return []
    return group.addresses.map((address, headingIndex) => ({ headingIndex, address }))
  }
  const addresses = chapterExerciseAddresses(source)
  if (addresses.length !== count) return []
  return addresses.map((address, headingIndex) => ({ headingIndex, address }))
}

/* ----------------------------------------------------------------- stem -- */

/**
 * A file-name-safe stem for one 习题 group.
 *
 * `<book> <chapter> <label> 解答` is the name the model was asked to publish
 * under, so the Host writes the same product the reader already knows — and a
 * second run of the same group lands on the same file. `/ \ : * ? " < > |` and
 * control characters become spaces (a space, not an underscore: the stem is
 * read by a person), runs of whitespace collapse, and the whole thing is capped
 * at {@link MAX_STEM_CHARS} code points **with the 「解答」 suffix kept**.
 * @param {unknown} bookTitle - the catalog book's title.
 * @param {unknown} chapterTitle - the catalog chapter's title.
 * @param {unknown} label - the group's label (`习题一`).
 * @returns {string} the stem, never empty and always stable for the same input.
 */
export function exerciseStemOf(bookTitle, chapterTitle, label) {
  const base = [bookTitle, chapterTitle, label]
    .map(part => trimOf(part))
    .filter(part => part !== '')
    .join(' ')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[. ]+$/u, '')
  if (base === '') return `习题${SOLUTIONS_SUFFIX}`
  const full = `${base} ${SOLUTIONS_SUFFIX}`
  if (Array.from(full).length <= MAX_STEM_CHARS) return full
  const tail = ` ${SOLUTIONS_SUFFIX}`
  const room = MAX_STEM_CHARS - Array.from(tail).length
  const head = Array.from(base).slice(0, room).join('').trim().replace(/[. ]+$/u, '')
  return head === '' ? `习题${SOLUTIONS_SUFFIX}` : `${head}${tail}`
}

/**
 * The heading one problem prints: `## 第 3 题`.
 *
 * The book's own number wins when it has one; a problem without a number is
 * named by its position in the group, which is the only stable ordinal a page
 * written before the number existed can offer.
 * @param {ExerciseProblem} problem - the problem.
 * @param {number} position - its 0-based position in the group.
 * @returns {string} the heading text, without the leading `## `.
 */
function headingOf(problem, position) {
  const number = trimOf(problem.number)
  return `第 ${number === '' ? position + 1 : number} 题`
}

/**
 * Keep an answer's own Markdown heading out of the page's outline.
 *
 * `##` is the *page's* level: the address sidecar numbers those headings and the
 * renderer hands the i-th one the i-th problem's address. A model that writes
 * `## 第一步` inside an answer would therefore take the next problem's address
 * and shift every anchor after it (a `##` line closes nothing and is counted
 * wherever it sits, even inside a `::: prf` box). Demoting it one level keeps it
 * a heading inside the proof and counts for nothing.
 * @param {string} body - one answer's Markdown.
 * @returns {string} the body with its `##` lines demoted to `###`.
 */
function withoutPageHeadings(body) {
  return String(body ?? '')
    .split('\n')
    .map(line => (/^ {0,3}##\s/u.test(line) ? `#${line}` : line))
    .join('\n')
}

/**
 * The first and last non-blank lines of a line list.
 * @param {string[]} lines - the lines.
 * @returns {{ start: number, end: number }} the first and last non-blank indexes; `start > end` when every line is blank.
 */
function spanOf(lines) {
  let start = 0
  while (start < lines.length && lines[start].trim() === '') start += 1
  let end = lines.length - 1
  while (end >= start && lines[end].trim() === '') end -= 1
  return { start, end }
}

/**
 * Drop the heading lines a segment body opens with.
 *
 * The answer protocol asks for one `## 第 N 题` line per segment, and the page
 * prints that heading itself — kept, it would read as a second heading inside the
 * proof box (and a `##` is what the address sidecar counts, so it would also
 * steal the next problem's address). Only the run of leading heading lines is
 * removed: the answer's first real line onwards is untouched, which is why a
 * heading directly above the prose does not eat the prose.
 * @param {string} body - one segment body.
 * @returns {string} the body without its leading heading lines.
 */
function withoutLeadingHeadings(body) {
  const lines = String(body ?? '').replace(/\r\n?/gu, '\n').split('\n')
  let { start, end } = spanOf(lines)
  while (start <= end && /^#{1,3}\s/u.test(lines[start].trim())) start += 1
  return lines.slice(Math.min(start, end + 1), end + 1).join('\n').trim()
}

/**
 * Drop one wrapping `::: prf` line pair from a segment body.
 *
 * `buildExerciseMarkdown` is what puts every answer in a `::: prf` box, so a body
 * that arrives with its own box would nest a second one. Only a body whose first
 * line is exactly `::: prf` **and** whose last line is exactly `:::` is
 * unwrapped — half a pair is left alone, because the missing half is more likely
 * to be a truncated answer than a wrapper.
 * @param {string} body - one segment body.
 * @returns {string} the body without its wrapping box.
 */
function withoutBoxWrapper(body) {
  const lines = String(body ?? '').replace(/\r\n?/gu, '\n').split('\n')
  const { start, end } = spanOf(lines)
  if (start > end) return ''
  if (!/^:::\s*prf\s*$/u.test(lines[start].trim())) return lines.slice(start, end + 1).join('\n').trim()
  if (!/^:::\s*$/u.test(lines[end].trim())) return lines.slice(start, end + 1).join('\n').trim()
  return lines.slice(start + 1, end).join('\n').trim()
}

/**
 * The lead words the shared renderer treats as a solution label. This mirrors
 * the solution side of `EXERCISE_LEADS` in `html-render.js`, so stripping one
 * here and folding one there stay the same vocabulary.
 */
const SOLUTION_LABEL_WORDS = '解答|答案|分析|证明|提示|讨论|解|答'
/** An optional sub-part name after the lead word, such as `解（ii）`. */
const SOLUTION_LABEL_PART = '(?:（[^（）]{0,12}）|\\([^()]{0,12}\\))?'

/**
 * Remove one leading solution label from a single line.
 *
 * Handles the bold legacy labels real handouts use (`**解.** 在…`,
 * `**解**：…`, `**解：**`, `**分析** 导线…`, `**证明**`) as well as the older
 * plain `解：` / `解.` / `解（ii）：`. A bold run only counts as a label when it
 * ends at punctuation, whitespace or the end of the line, so `**解**释…` stays
 * prose. Returns `null` when the line does not open with a label.
 * @param {string} line - trimmed first line of an answer.
 * @returns {string | null} the line after the label, or `null`.
 */
function stripLeadingSolutionLabel(line) {
  const bold = new RegExp(`^\\*\\*\\s*(?:${SOLUTION_LABEL_WORDS})\\s*${SOLUTION_LABEL_PART}\\s*([.．:：]?)\\s*\\*\\*([.．:：]?)`, 'u').exec(line)
  if (bold !== null) {
    const after = line.slice(bold[0].length)
    if (bold[1] !== '' || bold[2] !== '' || after === '' || /^\s/u.test(after)) return after.trim()
  }
  const bare = new RegExp(`^(?:${SOLUTION_LABEL_WORDS})\\s*${SOLUTION_LABEL_PART}\\s*[.．:：]\\s*`, 'u').exec(line)
  if (bare !== null) return line.slice(bare[0].length).trim()
  return null
}

/**
 * Drop the `解：` / `**解.**` label a handout or model puts at the head of an
 * answer.
 *
 * The bank/fragments already print the answer inside their own `解答` / `证明`
 * frame, so an answer that opens with `**解**：` or `**解.**` (or `解：`, `解:`,
 * a bare `解` line) would read as「解答 → 解」twice — the handout renderer turns
 * such a label into a second folded 解 row (2026-12-14, seen on the real 习题一
 * page and again on the legacy 袁荣 习题五 page on 2026-12-17). Only the
 * **first** line is touched: a `解（ii）：` that names a sub-part keeps its words,
 * it only loses the marker. The other solution lead words (`分析`, `证明`, `答`…)
 * are the same label family and lose only the label word too, so a legacy
 * multi-part answer shows its analysis and answer text instead of nested folds.
 * @param {string} body - one answer.
 * @returns {string} the answer without its own leading solution label.
 */
function withoutSolutionLabel(body) {
  const lines = String(body ?? '').replace(/\r\n?/gu, '\n').split('\n')
  const { start, end } = spanOf(lines)
  if (start > end) return ''
  const rest = stripLeadingSolutionLabel(lines[start].trim())
  if (rest === null) return lines.slice(start, end + 1).join('\n').trim()
  // A bare label line is the whole marker.
  if (rest === '') return lines.slice(start + 1, end + 1).join('\n').trim()
  const next = lines.slice(start, end + 1)
  next[0] = rest
  return next.join('\n').trim()
}

/**
 * One fence segment's body as the answer sidecar stores it.
 *
 * Three layers of the page's own furniture are removed, in whichever order the
 * model wrote them (the chat contract used to ask for two of them): the leading
 * `## 第 N 题` heading, one wrapping `::: prf` … `:::` box, and the answer's own
 * `**解**：` label (see {@link withoutSolutionLabel}). What remains is the
 * answer's own Markdown, which is what the sidecar keeps and what
 * `buildExerciseMarkdown` wraps once. The loop runs until none of the layers
 * moves, so `## 第 1 题` above a box and a box above the heading both end in the
 * same body; it is idempotent, so normalizing a stored body again changes
 * nothing.
 * @param {unknown} body - one segment body (or a whole stored answer).
 * @returns {string} the answer's Markdown alone.
 */
export function normalizeSolutionBody(body) {
 let text = String(body === null || body === undefined ? '' : body).replace(/\r\n?/gu, '\n').trim()
  for (let round = 0; round < 3; round += 1) {
    const before = text
    text = withoutSolutionLabel(withoutBoxWrapper(withoutLeadingHeadings(text)))
    if (text === before) break
  }
  return text
}

/**
 * Drop the `:::` lines of one answer that have no partner.
 *
 * The page wraps every answer in one `::: prf` box, so an unmatched `:::` line
 * inside the body would close that box early and swallow the problems after it
 * (a model that started a box and forgot its closer, or left a stray one, is the
 * one way a single answer can damage the whole page). A pair — a nested
 * `::: note` … `:::` an answer wrote on purpose — is kept exactly as written; only
 * the unmatched lines are removed.
 * @param {string} body - one stored answer.
 * @returns {string} the body with only its balanced box lines.
 */
function withoutUnmatchedBoxes(body) {
  const lines = String(body ?? '').replace(/\r\n?/gu, '\n').split('\n')
  /** @type {number[]} */
  const open = []
  const drop = new Set()
  lines.forEach((line, index) => {
    const text = line.trim()
    if (!/^:::/u.test(text)) return
    if (/^:::\s*$/u.test(text)) {
      if (open.length > 0) open.pop()
      else drop.add(index)
      return
    }
    open.push(index)
  })
  for (const index of open) drop.add(index)
  if (drop.size === 0) return lines.join('\n').trim()
  return lines.filter((line, index) => !drop.has(index)).join('\n').trim()
}

/**
 * One stored answer as the page writes it inside its `::: prf` box.
 *
 * The segment body loses its own heading and box ({@link normalizeSolutionBody}),
 * an unmatched `:::` line is dropped so the answer cannot break the page's own
 * box, and any *inner* `##` line is demoted to `###`: a `##` counts wherever it
 * sits, even inside a box, and would shift the addresses of the problems after it.
 * @param {string} body - one stored answer.
 * @returns {string} the answer ready for the box.
 */
function answerBodyOf(body) {
  return withoutPageHeadings(withoutUnmatchedBoxes(normalizeSolutionBody(body)))
}

/**
 * The answer bodies one `solutions` argument holds, keyed by address.
 *
 * The argument is a `Map<address, body>` or a plain object of the same shape,
 * exactly as the route keeps them. A value that is not a non-empty string is
 * not an answer and is skipped; the address set is the caller's.
 * @param {Map<string, string> | Record<string, unknown> | null | undefined} solutions - the answers.
 * @returns {Map<string, string>} address → body.
 */
function solutionsMapOf(solutions) {
  /** @type {Map<string, string>} */
  const map = new Map()
  if (solutions instanceof Map) {
    for (const [address, body] of solutions) {
      const text = trimOf(body)
      if (!isNoteAddress(address) || text === '') continue
      map.set(address, text)
    }
    return map
  }
  if (!isRecord(solutions)) return map
  const record = /** @type {Record<string, unknown>} */ (solutions)
  for (const [address, body] of Object.entries(record)) {
    const text = trimOf(body)
    if (!isNoteAddress(address) || text === '') continue
    map.set(address, text)
  }
  return map
}

/**
 * The whole page of one group: every problem, its statement, its answer.
 *
 * One `##` section per problem, in book order, so the address sidecar's
 * `headingIndex` is the problem's position. The statement is the book's own
 * text inside a `::: stmt` box; an answer is the model's body inside a
 * `::: prf` box; a problem without one prints {@link PENDING_SOLUTION_TEXT} as
 * a plain line — never an empty proof frame.
 *
 * The build is idempotent with respect to the answer bodies: a body that still
 * carries the page's own furniture (a leading `## 第 N 题`, a wrapping `::: prf`
 * box, or both — the shape older answers and a copying model produce) projects to
 * exactly the same page as one that does not
 * ({@link normalizeSolutionBody}), so a re-projection can never double a heading
 * or nest a box.
 * @param {ExerciseGroup} group - the group.
 * @param {Map<string, string> | Record<string, unknown>} [solutions] - address → body.
 * @returns {string} the Markdown page, ending in one newline.
 */
export function buildExerciseMarkdown(group, solutions) {
  const bodies = solutionsMapOf(solutions)
  const blocks = []
  const problems = Array.isArray(group.problems) ? group.problems : []
  problems.forEach((problem, position) => {
    const lines = [`## ${headingOf(problem, position)}`, '', '::: stmt']
    const statement = textOf(problem.statement).trim()
    if (statement !== '') lines.push(statement)
    lines.push(':::')
    const body = bodies.get(problem.address) ?? ''
    if (body === '') {
      lines.push('', PENDING_SOLUTION_TEXT)
    } else {
      const answer = answerBodyOf(body)
      lines.push('', '::: prf', answer, ':::')
    }
    blocks.push(lines.join('\n'))
  })
  return `${blocks.join('\n\n')}\n`
}

/**
 * The problems of one group whose `##` section the page does not have yet.
 *
 * A page written before a group grew (a re-parse found more problems, a repair
 * filled a gap) is missing sections; `ensure` fills exactly those and leaves
 * every existing section — with its answers — untouched. Matching is by the
 * heading {@link headingOf} prints, which is what the Host itself wrote.
 * @param {string} markdown - the page as it is on disk.
 * @param {ExerciseGroup} group - the group it should hold.
 * @returns {ExerciseProblem[]} the missing problems, in book order.
 */
export function missingExerciseStatements(markdown, group) {
  const present = new Set()
  for (const line of String(markdown ?? '').split(/\r?\n/u)) {
    const match = /^##\s+(.+)$/u.exec(line)
    if (match !== null) present.add(match[1].trim())
  }
  const problems = Array.isArray(group.problems) ? group.problems : []
  return problems.filter((problem, position) => !present.has(headingOf(problem, position)))
}

/* -------------------------------------------------------------- sidecar -- */

/**
 * The sidecar name for one Markdown product name.
 * @param {string} markdownName - `<stem>.md` or `<stem>.markdown`.
 * @returns {string} `<stem>.solutions.json`, or '' when the name is not Markdown.
 */
export function solutionsNameOf(markdownName) {
  if (typeof markdownName !== 'string') return ''
  const match = /\.(?:md|markdown)$/iu.exec(markdownName)
  if (match === null) return ''
  return `${markdownName.slice(0, -match[0].length)}.solutions.json`
}

/**
 * The usable answers of one sidecar body.
 *
 * Anything that makes the file untrustworthy as a whole — bad JSON, another
 * format, another book/chapter/stem — reads as no answers, exactly like
 * `parseScaffold`. Individual entries are filtered one at a time: an address
 * that fails the P4 syntax, an empty body, a repeated address (the first one
 * wins, the file is written by this module and is ordered).
 * @param {unknown} text - the sidecar file's content.
 * @param {{ book: string, code: string, stem: string }} expected - the product being served.
 * @returns {ExerciseSolution[]} the usable answers, in file order.
 */
export function parseSolutionsSidecar(text, expected) {
  if (!isRecord(expected)) return []
  if (typeof expected.book !== 'string' || typeof expected.code !== 'string') return []
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return []
  }
  if (!isRecord(parsed)) return []
  const body = /** @type {Record<string, unknown>} */ (parsed)
  if (body.format !== SOLUTIONS_FORMAT) return []
  if (body.book !== expected.book || body.code !== expected.code) return []
  if (body.stem !== expected.stem) return []
  if (!Array.isArray(body.items)) return []
  /** @type {ExerciseSolution[]} */
  const items = []
  const seen = new Set()
  for (const entry of body.items) {
    if (!isRecord(entry)) continue
    const item = /** @type {Record<string, unknown>} */ (entry)
    const address = trimOf(item.address)
    if (!isNoteAddress(address) || seen.has(address)) continue
    const answer = typeof item.body === 'string' ? item.body : ''
    if (answer.trim() === '') continue
    seen.add(address)
    items.push({ address, body: answer, updatedAt: trimOf(item.updatedAt) })
  }
  return items
}

/**
 * Write one sidecar body: `{ format, book, code, stem, items }`.
 *
 * Only well-formed answers are serialized (the same rule `parseSolutionsSidecar`
 * applies on the way back), so a caller cannot persist half an entry. Indentation
 * matches every other sidecar of this product (`<stem>.addresses.json`).
 * @param {{ book: unknown, code: unknown, stem: unknown, items: unknown }} payload - the answers.
 * @returns {string} the JSON text, ending in one newline.
 */
export function serializeSolutionsSidecar(payload) {
  const record = isRecord(payload) ? payload : {}
  const input = Array.isArray(record.items) ? record.items : []
  /** @type {ExerciseSolution[]} */
  const items = []
  const seen = new Set()
  for (const entry of input) {
    if (!isRecord(entry)) continue
    const item = /** @type {Record<string, unknown>} */ (entry)
    const address = trimOf(item.address)
    if (!isNoteAddress(address) || seen.has(address)) continue
    const answer = typeof item.body === 'string' ? item.body : ''
    if (answer.trim() === '') continue
    seen.add(address)
    items.push({ address, body: answer, updatedAt: trimOf(item.updatedAt) })
  }
  const body = {
    format: SOLUTIONS_FORMAT,
    book: trimOf(record.book),
    code: trimOf(record.code),
    stem: trimOf(record.stem),
    items,
  }
  return `${JSON.stringify(body, null, 2)}\n`
}

/**
 * Read one `<stem>.solutions.json`; a missing or damaged file is "no answers".
 * @param {string} path - the sidecar path.
 * @param {{ book: string, code: string, stem: string }} expected - the product being served.
 * @returns {Promise<ExerciseSolution[]>} the usable answers, or [].
 */
export async function readSolutions(path, expected) {
  if (typeof path !== 'string' || path === '') return []
  const text = await readFile(path, 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  return parseSolutionsSidecar(text, expected)
}

/**
 * The address sidecar of one page: `{ format, book, code, source, items }`.
 *
 * Same structure and same identity rule as `article_pdf`'s own sidecar: `source`
 * is the Markdown's size and mtime, so a page rewritten by this module is
 * re-anchored while an older map is refused as a whole. A repeated address is
 * kept once.
 * @param {{ book: unknown, code: unknown, addresses: unknown, source: unknown }} input - the product's facts.
 * @returns {{ format: number, book: string, code: string, source: { size: number, mtimeMs: number }, items: HeadingAnchor[] }} the sidecar body.
 */
export function buildExerciseAddresses(input) {
  const record = isRecord(input) ? input : {}
  const source = isRecord(record.source) ? record.source : {}
  /** @type {HeadingAnchor[]} */
  const items = []
  const seen = new Set()
  for (const value of Array.isArray(record.addresses) ? record.addresses : []) {
    const address = trimOf(value)
    if (!isNoteAddress(address) || seen.has(address)) continue
    seen.add(address)
    items.push({ headingIndex: items.length, address })
  }
  return {
    format: EXERCISE_ADDRESSES_FORMAT,
    book: trimOf(record.book),
    code: trimOf(record.code),
    source: { size: Number(source.size) || 0, mtimeMs: Number(source.mtimeMs) || 0 },
    items,
  }
}

/* ----------------------------------------------------------- the answer -- */

/**
 * An opening fence line: ```pdfdesk-solutions / ~~~pdfdesk-solutions.
 * `\x60` is the backtick, spelled out so this regex never reads as a stray
 * template literal to a naive source scanner (the same trick `answer-card.js`
 * uses).
 */
const FENCE_OPEN = /^\s{0,3}(\x60{3,}|~{3,})\s*pdfdesk-solutions\s*$/iu

/**
 * One answer marker inside the fence: `<!-- 地址：thm-exr-1 -->`, or the short
 * `<!-- thm-exr-1 -->`. The full-width colon is what the contract shows; the
 * ASCII one is accepted because a model types it just as often.
 */
const SOLUTION_MARK = /^\s{0,3}<!--\s*(?:地址\s*[:：]\s*)?([^\s<>]+)\s*-->\s*$/u

/**
 * Whether one line closes a fence opened with `marker` (the client's rule).
 * @param {string} line - one source line.
 * @param {string} marker - the opening run (``` or ~~~).
 * @returns {boolean} true for a closing fence.
 */
function isClosingFence(line, marker) {
  const text = String(line ?? '').trim()
  if (text === '') return false
  const char = marker[0]
  let run = 0
  while (run < text.length && text[run] === char) run += 1
  return run >= marker.length && text.slice(run).trim() === ''
}

/**
 * The body of the first `pdfdesk-solutions` fence of one answer.
 *
 * An unclosed fence reads as no fence: a half-written answer has no usable
 * list of answers, and its markers must not be trusted one by one.
 * @param {unknown} source - the model's answer.
 * @returns {string} the fence body, or '' when there is none.
 */
function solutionsFenceOf(source) {
  const text = String(source === null || source === undefined ? '' : source).replace(/\r\n?/gu, '\n')
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const open = FENCE_OPEN.exec(lines[index])
    if (open === null) continue
    const collected = []
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      if (isClosingFence(lines[cursor], open[1])) return collected.join('\n').trim()
      collected.push(lines[cursor])
    }
    return ''
  }
  return ''
}

/**
 * The answers one model answer carries: `[{ address, body }]`.
 *
 * The answer is expected to end with one ```pdfdesk-solutions fence whose body
 * is the answers themselves, each introduced by an `<!-- 地址：… -->` marker.
 * A marker with an address that is not a P4 address starts no answer (its text
 * belongs to nothing and is dropped), an empty body is dropped, and a repeated
 * address keeps the **last** body — a model that revised an answer inside one
 * turn keeps the correction. No fence, no answers: the route answers 422 rather
 * than guessing which paragraph was about which problem.
 *
 * What is stored is the answer's own Markdown: a segment that still carries the
 * page's furniture — a leading `## 第 N 题` line, a wrapping `::: prf` … `:::` box,
 * or both — is normalized first ({@link normalizeSolutionBody}). The chat
 * contract no longer asks for either, so this is the fallback for a model that
 * copied the page shape into the fence and for answers written before the
 * contract changed.
 * @param {unknown} text - the model's answer, verbatim.
 * @returns {Array<{ address: string, body: string }>} the answers' own Markdown, in fence order.
 */
export function parseSolutionsAnswer(text) {
  const body = solutionsFenceOf(text)
  if (body === '') return []
  /** @type {Map<string, string>} */
  const answers = new Map()
  let address = ''
  let lines = []
  const flush = () => {
    if (address === '') return
    const answer = normalizeSolutionBody(lines.join('\n'))
    if (answer !== '') answers.set(address, answer)
  }
  for (const line of body.split('\n')) {
    const mark = SOLUTION_MARK.exec(line)
    if (mark === null) {
      lines.push(line)
      continue
    }
    flush()
    const next = trimOf(mark[1])
    address = isNoteAddress(next) ? next : ''
    lines = []
  }
  flush()
  /** @type {Array<{ address: string, body: string }>} */
  const items = []
  for (const [key, value] of answers) items.push({ address: key, body: value })
  return items
}

/* ------------------------------------------------------- reading a page -- */

/**
 * The `##` sections of one page, in document order.
 *
 * Fenced code is skipped, exactly like `h2Count` in `routes/artifacts.js`: a
 * shell snippet may start with `## ` and must not shift the positions the
 * address sidecar numbers.
 * @param {unknown} markdown - the page source.
 * @returns {Array<{ heading: string, body: string }>} the sections.
 */
function sectionsOf(markdown) {
  const lines = String(markdown === null || markdown === undefined ? '' : markdown).replace(/\r\n?/gu, '\n').split('\n')
  /** @type {Array<{ heading: string, lines: string[] }>} */
  const sections = []
  /** @type {{ heading: string, lines: string[] } | null} */
  let current = null
  let fence = ''
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence) fence = ''
      continue
    }
    if (fence === '' && /^##\s/u.test(line)) {
      if (current !== null) sections.push(current)
      current = { heading: line.slice(2).trim(), lines: [] }
      continue
    }
    if (current !== null) current.lines.push(line)
  }
  if (current !== null) sections.push(current)
  return sections.map(section => ({ heading: section.heading, body: section.lines.join('\n') }))
}

/**
 * The body of the first `::: prf` box of one section.
 * @param {string} body - one section's Markdown.
 * @returns {string} the proof's Markdown, or '' when the section has none.
 */
function proofBodyOf(body) {
  const lines = String(body ?? '').split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^\s*:::\s*prf\s*$/u.test(lines[index])) continue
    const collected = []
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      if (/^\s*:::\s*$/u.test(lines[cursor])) return collected.join('\n').trim()
      collected.push(lines[cursor])
    }
    return collected.join('\n').trim()
  }
  return ''
}

/**
 * The answers an **existing** page already holds, keyed back to addresses.
 *
 * This is what keeps a page written before the sidecar existed from being
 * overwritten with a skeleton: the page is the only place those answers live, so
 * the first Host pass adopts them. `anchors` is the page's current
 * `<stem>.addresses.json` (the precise map, `headingIndex` → address); without
 * one, the sections are paired with the group's addresses by position, and only
 * when the two counts are equal — a page that groups three problems into one
 * section would otherwise hand a proof to the wrong problem.
 * @param {unknown} markdown - the page as it is on disk.
 * @param {string[]} addresses - the group's addresses, in page order.
 * @param {HeadingAnchor[] | null} [anchors] - the page's own address map, when it has a current one.
 * @returns {Array<{ address: string, body: string }>} the adopted answers, in page order.
 */
export function exerciseSolutionsFromMarkdown(markdown, addresses, anchors = null) {
  const sections = sectionsOf(markdown)
  const list = Array.isArray(addresses) ? addresses.filter(address => isNoteAddress(address)) : []
  /** @type {HeadingAnchor[]} */
  const pairs = []
  if (Array.isArray(anchors) && anchors.length > 0) {
    for (const anchor of anchors) {
      if (!isRecord(anchor)) continue
      const index = Number(anchor.headingIndex)
      const address = trimOf(anchor.address)
      if (!Number.isInteger(index) || index < 0 || index >= sections.length) continue
      if (!isNoteAddress(address) || !list.includes(address)) continue
      pairs.push({ headingIndex: index, address })
    }
  } else if (sections.length === list.length) {
    list.forEach((address, index) => pairs.push({ headingIndex: index, address }))
  }
  /** @type {Array<{ address: string, body: string }>} */
  const answers = []
  const seen = new Set()
  for (const pair of pairs) {
    if (seen.has(pair.address)) continue
    const body = proofBodyOf(sections[pair.headingIndex].body)
    if (body === '') continue
    seen.add(pair.address)
    answers.push({ address: pair.address, body })
  }
  return answers
}

/* -------------------------------------------------------------- writing -- */

/**
 * Write one text file atomically: a sibling temporary file, then a rename.
 *
 * Same guarantee every other writer in this plugin gives (`article-tool.js`,
 * `routes/artifacts.js`): a reader never sees half a page, and a failed rename
 * leaves no temporary file behind.
 * @param {string} path - the target path.
 * @param {string} text - the UTF-8 body.
 * @returns {Promise<void>} when the rename landed.
 */
export async function writeTextAtomic(path, text) {
  const temporary = `${path}.${process.pid}.tmp`
  try {
    await writeFile(temporary, text, 'utf8')
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}
