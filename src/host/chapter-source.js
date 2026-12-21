/**
 * One chapter's addressable structure: its sections, the theorem-like
 * statements inside them, the proofs, and the steps a proof is made of.
 *
 * P4 v1 works off the chapter **text** the caller already has — the native
 * `text.md` layer, or a finished OCR sidecar whose quality verdict is usable —
 * and turns it into ids a citation can point at. This module is a pure function
 * over that text: it never opens a file, never starts OCR and never spawns
 * PyMuPDF. A chapter with no usable text yields an empty, degraded record
 * instead of throwing, because "this chapter has no addressable structure" is
 * an answer, not an error.
 *
 * Ids are derived from the text alone (numbers plus the section they sit in),
 * so parsing the same chapter twice gives the same id list:
 *
 *   section      `s-<number>`             unnumbered: `s-p<page>-<i>`
 *   theorem      `thm-<kind>-<number>`    unnumbered: `<kind>-s<section>-n<i>`
 *   proof        `proof-<theoremId>`      unattached: `proof-p<page>-<n>`
 *   step         `step-<theoremId>-<n>`
 *   figure/table `fig-p<page>-<i>` / `tbl-p<page>-<i>` (v1 keeps these empty)
 *
 * Real books restart numbering per section (`例 1` in §2.1, again in §2.3), so
 * the first occurrence keeps the bare id and a later collision gets the
 * section appended (`thm-ex-1-s2.3`). Allocation is a single deterministic pass
 * in document order; nothing is globally renumbered.
 *
 * The rules that find those ids change between releases, so a record states the
 * generation that wrote it (`parserVersion`); a caller holding a record from an
 * older generation re-parses instead of trusting the older rules' answer.
 *
 * @module dsh-pdf-workbench/chapter-source
 */
import { applyReadingUnits } from './reading-units.js'

/** On-disk schema version of a source record. */
export const SOURCE_FORMAT = 1

/** Record shape version, bumped when a field changes meaning. */
export const SOURCE_VERSION = 1

/**
 * Parser generation. A record written by an older generation is re-parsed when
 * it is served, because the sections and statements in it were found by rules
 * that no longer describe the text.
 */
export const PARSER_VERSION = 13

/**
 * Stable id of the synthetic section created for an exercise run printed
 * before the chapter's first numbered section (`知识要点` → `练习题` → `6.1`).
 * It keeps that opening run out of the first numbered section's group; the
 * exercise label layer recognizes this id as `章首练习`.
 */
export const OPENING_EXERCISE_SECTION_ID = 's-opening-exercises'

/** Longest statement kept: a chapter is context, not a database. */
export const MAX_STATEMENT = 4000

/** Most steps one proof may keep. */
export const MAX_PROOF_STEPS = 400

/** Longest accepted title. */
const MAX_TITLE = 160

/** A page marker: what `chapter-text.js` and `ocr.js` both write. */
const PAGE_MARKER = /^#{1,3}\s*第\s*(\d+)\s*页\s*$/u

/** The extractor's marker for a page it could not read. */
const SCAN_MARKER = /^[（(]\s*本页无文本[^）)]*[）)]$/u

/**
 * A page number framed by dots (`· 336 ·`), alone or with the running chapter
 * line (`· 342 · 第十七章 含参变量的积分`). `isNoiseLine` cannot see the dotted
 * form; a numbered definition is the one statement that starts on a page whose
 * last paragraph can be followed by it, so `appendStatement` drops it there.
 */
const DOT_PAGE_NUMBER = /^[·•∙]\s*\d{1,4}\s*[·•∙](?:\s|$)/u

/** Private-use glyphs: a font whose ToUnicode table is broken. */
const PRIVATE_USE = /[\uE000-\uF8FF]/gu

/** Replacement characters: text that was decoded but not understood. */
const REPLACEMENT = /\uFFFD/gu

/** A Markdown heading, with its level. */
const HEADING = /^(#{1,6})\s*(.*)$/u

/** `§2.1 环的零因子和单位` (the `§` may or may not be inside a heading). */
const SECTION_SIGN = /^§\s*(\d+(?:\.\d+)*)\s*[.．]?\s*(.*)$/u

/**
 * A starred section heading: `*§5.2 Peano存在性定理的证明`.
 *
 * Some books mark a selectable reading with an asterisk in front of the section
 * sign. Parser v5 strips that one mark — and only when a `§` follows it, because
 * a starred *list item* (`*3. 证明推论 5.2.`) is content, not a heading.
 */
const STARRED_SECTION = /^\s*[*＊⋆]\s*(?=§)/u

/**
 * A selectable-reading mark in front of a numbered heading. OCR keeps the
 * printed star either bare (`*6.3.3`) or as inline maths (`$^{*}$6.3.3`).
 * It is decoration on the same heading, never part of its number.
 */
const NUMBERED_READING_MARK = /^\s*(?:\$\s*\^\s*\{\s*[*＊⋆]\s*\}\s*\$|[*＊⋆])\s*/u

/**
 * `## 2.1 环的零因子和单位`: a numbered section, as a heading — or, since
 * parser v2, as the bare `2.1 Definitions` / `2.1. Definitions` /
 * `2.1: Definitions` line OCR prints when it drops the heading marker.
 */
const NUMBERED_SECTION = /^(\d+(?:\.\d+)+)\s*[.．、:：]?\s+(\S.*)$/u

/** Chinese theorem-like labels. `例如` never matches because `如` is not a delimiter. */
const CN_LABEL = /^(定理|命题|引理|推论|定义|例|习题|公理)(?=[\s\d（(:：]|$)/u

/** English theorem-like labels; OCR sometimes lowercases them. */
const EN_LABEL = /^(theorem|proposition|lemma|corollary|definition|example|exercise|problem|axiom|claim)(?=[\s\d(（:：.]|$)/iu

/** Most characters a bare (heading-less) section title may carry. */
const BARE_TITLE_MAX = 80

/** Most words a bare section title may carry. */
const BARE_TITLE_WORDS = 12

/** A bare title that ends like a sentence is prose; `?` and `!` stay usable. */
const BARE_TITLE_END = /[.。,，;；]$/u

/** Labels the two sets above leave out — they still open a statement. */
const EXTRA_LABEL = /^(?:remark|note|fact|observation|注|备注)(?=[\s\d.．:：、,，)）（]|$)/iu

/** Label → stored kind. `命题`/`Proposition` are theorem-like (P4 v1 contract). */
const LABEL_KINDS = {
  定理: 'thm',
  命题: 'thm',
  引理: 'lem',
  推论: 'cor',
  定义: 'def',
  例: 'ex',
  习题: 'exr',
  公理: 'ax',
  theorem: 'thm',
  proposition: 'thm',
  lemma: 'lem',
  corollary: 'cor',
  definition: 'def',
  example: 'ex',
  exercise: 'exr',
  problem: 'exr',
  axiom: 'ax',
  claim: 'thm',
}

/** The number after a label: `2.3.5`, `1'`, `Proposition 1.`. */
const NUMBER_PREFIX = /^([0-9]+(?:[.．][0-9]+)*)([′'’″"“”*]*)[.．、)）]?\s*(.*)$/u

/** `证明` / `Proof`, with an optional colon or period. */
const PROOF_LABEL = /^(证明|proof)(?=[\s:：.]|$)/iu

/** A proof the book does not print (`证明留给读者`). */
const PROOF_OMITTED = /^(?:留给|略|从略|留作|此处略|不证)/u

/** The English spelling of an omitted proof. */
const PROOF_OMITTED_EN = /^(?:is\s+)?(?:omitted|left|straightforward|similar|clear)\b/iu

/** A proof-ending mark. */
const END_MARKER = /(?:□|■|∎|◻|证毕[。.]?)\s*$/u

/** A line that is nothing but a proof-ending mark. */
const END_ONLY = /^(?:□|■|∎|◻|证毕[。.]?)$/u

/** `(i) 任取 …`: a parenthesised step marker, with its text on the same line. */
const PAREN_STEP = /^[(（]\s*(?:\d{1,3}|[ivxIVX]{1,5}|[a-zA-Z])\s*[)）]\s*(\S.*)$/u

/** `第一步：令 …` / `第 2 步 …`. */
const CN_STEP = /^第\s*[一二三四五六七八九十百零〇\d]{1,3}\s*步\s*[，,：:、.]?\s*(.*)$/u

/** `Step 1: Then …`. */
const EN_STEP = /^step\s+\d{1,3}\s*[:：.、]?\s*(.*)$/iu

/** A numbered item inside an exercise block: `1. 验证公式`, `11*. 设 …`, `*5. 证明 …`. */
const EXERCISE_ITEM = /^([*]?)\s*(\d{1,2})\s*([*]?)\s*[.、)）](?!\d)\s*(\S.*)$/u

/**
 * A printed exercise-collection heading, after spaces/decoration are removed.
 * Besides the established `习题` / `练习题`, textbooks also title these blocks
 * `复习题`, `思考题`, `总习题`, `综合练习题`, `课后练习` and the like. The
 * optional short suffix names a numbered run (`总习题一`). Test-paper titles
 * are deliberately not here: an exam/syllabus bundle can list many numbered
 * outline items that are not textbook exercises (real `卓里奇数分二 c90`).
 */
const EXERCISE_HEADING = /^(?:(?:总|综合|单元|课后|课堂|复习|思考|讨论|作业|期末|期中|阶段)*(?:练习题|习题|复习题|思考题|作业题|讨论题|自测题|综合题|练习)|(?:练习与思考|思考与练习|习题与思考|思考与探究)题?)(?:[一二三四五六七八九十百零〇0-9A-Za-z]{1,8})?$/u

/** A section title ending in an exercise-collection noun (`第七章复习题`). */
const EXERCISE_TITLE_END = /(?:练习题|习题|复习题|思考题|作业题|讨论题|自测题|综合题|练习)$/u

/**
 * A numbered run-in definition heading, the shape 卓里奇's Chinese translation
 * prints a concept in instead of a `定义 N` label (c17 §1, p1):
 * `1. 含参变量的积分的概念. 含参变量的积分是形如 …`.
 *
 * The marker is an explicit `的概念` / `的定义` right after a short term, closed
 * by a period, colon, whitespace or the line end. A numbered paragraph at large
 * (`1. 设 …`), an exercise item, a proof step, or prose that merely mentions
 * `…的概念` inside a sentence (`…的定义域`, `…的概念是…`) has no such marker.
 */
const CONCEPT_DEFINITION = /^(\d{1,2})\s*[.、．](?!\d)\s*([^。；;，,、！？!?：:.．\r\n]{1,30}?)(?:的概念|的定义)(?:如下)?(?:\s*[.．。:：]\s*|\s+|$)(.*)$/u

/**
 * A term heading starts with the term itself; `本节讨论…的概念。` / `下面给出…
 * 的定义.` starts with a sentence word and is prose. The list is anchored at the
 * start, so a real term that merely contains or starts beside one of these
 * words — 一般线性群, 对称矩阵, 测试函数, 若尔当标准形 — stays usable.
 */
const CONCEPT_PROSE = /^(?:我们|大家|本节|本章|这里|下面|上面|上述|以下|现在|因此|所以|但是|然而|如果|那么|请|试|证明|计算|验证|讨论|介绍|说明|给出|叙述|复述|简述|写出|记住|描述|列举|解释|回答|判断|选择|填空|研究|探讨|称|如何|什么|为什么|是否|可以|需要|应该|已经|曾经|这个|那个|这些|那些|关于)/u

/** A heading or divider that is not content. */
const DIVIDER = /^(?:[-*_]{3,}|\$\$)$/u

/**
 * Whether a line could be a running header: short, plain, and not structure.
 * @param {string} text - the trimmed line.
 * @returns {boolean} true when the line may repeat at the top of a page.
 */
function isHeaderCandidate(text) {
  if (text === '' || text.length > 40) return false
  if (/^[#§$*]/u.test(text)) return false
  if (isExerciseBlockHeading(text)) return false
  if (CN_LABEL.test(text) || EN_LABEL.test(text) || PROOF_LABEL.test(text)) return false
  if (PAREN_STEP.test(text) || CN_STEP.test(text) || EN_STEP.test(text)) return false
  return true
}

/**
 * Whether a page-top line is a running header, a page number, or the book title.
 * @param {string} text - the trimmed line.
 * @param {Set<string>} repeated - lines seen at the top of at least two pages.
 * @returns {boolean} true when the line is output furniture, not prose.
 */
function isNoiseLine(text, repeated) {
  if (text === '') return false
  if (PAGE_MARKER.test(text)) return true
  if (/^\d{1,4}$/u.test(text)) return true
  if (/^第\s*\d+\s*页$/u.test(text) || /^page\s+\d+$/iu.test(text)) return true
  if (repeated.has(text)) return true
  if (text.length <= 40 && /^\d{1,4}\s+\S/u.test(text)) return true
  return false
}

/**
 * Visible characters: page markers and scan markers count as nothing.
 * @param {string} text - the chapter text.
 * @returns {number} the character count.
 */
function visibleChars(text) {
  let total = 0
  for (const line of String(text).split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '' || PAGE_MARKER.test(trimmed) || SCAN_MARKER.test(trimmed)) continue
    for (const char of trimmed) if (!/\s/u.test(char)) total += 1
  }
  return total
}

/**
 * Whether the text lost its glyphs: broken fonts and undecodable bytes.
 * @param {string} text - the chapter text.
 * @param {number} visible - the visible character count.
 * @returns {boolean} true when labels cannot be trusted.
 */
function detectLabelLoss(text, visible) {
  if (visible === 0) return false
  const privateUse = (text.match(PRIVATE_USE) ?? []).length
  const broken = (text.match(REPLACEMENT) ?? []).length
  return privateUse / visible > 0.005 || broken / visible > 0.02
}

/**
 * Split the chapter into pages. Text before the first marker belongs to the
 * first marked page, so an extractor that prints a preamble cannot invent one.
 * @param {string} text - the chapter text.
 * @returns {{ pages: { n: number, lines: string[] }[], marked: boolean }} pages.
 */
function splitPages(text) {
  const lines = String(text).split(/\r?\n/u)
  const pages = []
  let pending = []
  let current = null
  let marked = false
  for (const line of lines) {
    const match = PAGE_MARKER.exec(line.trim())
    if (match !== null) {
      marked = true
      const n = Number(match[1])
      const existing = pages.find(page => page.n === n)
      if (existing === undefined) {
        current = { n, lines: pending }
        pages.push(current)
      } else {
        existing.lines.push(...pending)
        current = existing
      }
      pending = []
      continue
    }
    if (current === null) {
      pending.push(line)
      continue
    }
    current.lines.push(line)
  }
  if (!marked) return { pages: [{ n: 1, lines }], marked: false }
  if (pending.length > 0 && pages.length > 0) pages[0].lines.unshift(...pending)
  return { pages, marked }
}

/**
 * Flatten the pages into lines and mark the running furniture at the top of
 * each one. Only the first four non-empty lines of a page are candidates: a
 * repeated sentence inside the body is prose, not a header.
 * @param {{ n: number, lines: string[] }[]} pages - the split pages.
 * @param {boolean} marked - whether the input had page markers at all.
 * @returns {{ text: string, page: number, noise: boolean }[]} the lines.
 */
function buildLines(pages, marked) {
  const tops = new Map()
  if (marked) {
    for (const page of pages) {
      let seen = 0
      const counted = new Set()
      for (const line of page.lines) {
        const text = line.trim()
        if (text === '') continue
        seen += 1
        if (seen > 4) break
        if (!isHeaderCandidate(text) || counted.has(text)) continue
        counted.add(text)
        tops.set(text, (tops.get(text) ?? 0) + 1)
      }
    }
  }
  const repeated = new Set()
  for (const [text, count] of tops) if (count >= 2) repeated.add(text)

  const lines = []
  for (const page of pages) {
    let seen = 0
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex += 1) {
      const line = page.lines[lineIndex]
      const text = line.trim()
      const top = text !== '' && seen < 4
      if (text !== '') seen += 1
      // A page-top running header is sometimes repeated verbatim as the real
      // section heading further down the same page (袁荣 c06 p4: top `§6.2`,
      // then 习题 6.1, then the real `§6.2`). The top copy is furniture; taking
      // it as the heading opens the section before the previous exercise block
      // ends. Only the exact repeated text is dropped, never another heading.
      const repeatsBelow = top && text !== ''
        && page.lines.slice(lineIndex + 1).some(later => {
          const laterText = later.trim()
          return laterText === text || sameNumberedSectionHeading(text, laterText)
        })
      // A generic exercise heading (`练习题`) legitimately repeats below on
      // the same page when another section starts; it is not a running header.
      const structural = isExerciseBlockHeading(text)
      const noise = marked && top && !structural && (isNoiseLine(text, repeated) || repeatsBelow)
      lines.push({ text, page: page.n, noise })
    }
  }
  return lines
}

/**
 * Drop Markdown decoration around a label line.
 * @param {string} line - the raw line.
 * @returns {string} the line without leading hashes, emphasis, or quotes.
 */
function stripDecoration(line) {
  return String(line).replace(/^[\s#*_>]+/u, '').replace(/\s+$/u, '')
}

/**
 * Whether a page-top line and a lower line print the same numbered section
 * heading, ignoring a dropped `§` sign or OCR spacing. The upper copy is the
 * running header, not the section start: `§5.3 多元特征函数` at the top of a
 * page can precede the previous section's spill-over exercises, while the
 * same `5.3 多元特征函数` lower down is where the new section actually starts.
 * @param {string} top - the page-top line.
 * @param {string} lower - a later line on the same page.
 * @returns {boolean} true when both are the same numbered section heading.
 */
function sameNumberedSectionHeading(top, lower) {
  const compact = line => stripDecoration(String(line))
    .replace(/^§\s*/u, '')
    .replace(/[\s\u3000]+/gu, '')
    .replace(/[*_]+$/u, '')
  const left = compact(top)
  if (!/^\d+(?:\.\d+)+/u.test(left)) return false
  return left === compact(lower)
}

/**
 * The comparable form of a short exercise heading: no Markdown decoration,
 * OCR spacing, or trailing emphasis. Statements keep their raw spacing.
 * @param {string} line - a heading line.
 * @returns {string} the compact heading.
 */
function compactExerciseLabel(line) {
  return stripDecoration(String(line))
    .replace(/[\s\u3000]+/gu, '')
    .replace(/[*_]+$/u, '')
}

/**
 * Whether a line opens an exercise run. Keep the historical permissive
 * `习题…` prefix (it also carries `习题一` and `习题 6.1`) and add the named
 * collection headings that used to be read as prose.
 * @param {string} line - a line without its page marker.
 * @returns {boolean} true for an exercise-block heading.
 */
function isExerciseBlockHeading(line) {
  const compact = compactExerciseLabel(line)
  if (compact === '') return false
  return /^(?:练习题|习题)/u.test(compact) || EXERCISE_HEADING.test(compact)
}

/**
 * Whether a section's printed title itself names an exercise collection, so
 * its numbered items follow without a second `练习题` heading (`第七章复习题`).
 * @param {string} title - the cleaned section title.
 * @returns {boolean} true when the title should open exercise mode.
 */
function isExerciseSectionTitle(title) {
  const compact = compactExerciseLabel(title)
  if (compact === '' || compact.length > 40) return false
  return EXERCISE_HEADING.test(compact) || EXERCISE_TITLE_END.test(compact)
}

/**
 * Keep a title one line and bounded.
 * @param {string} value - proposed title.
 * @returns {string} the trimmed title.
 */
function cleanTitle(value) {
  return String(value)
    .replace(/^[\s#*_]+/u, '')
    .replace(/[\s#*_：:，,。.]+$/u, '')
    .slice(0, MAX_TITLE)
    .trim()
}

/**
 * Drop what OCR leaves of a bold label at the head of a statement: the closing
 * `**` and the separator after it (`**Example.** When…` → `When…`). The rule is
 * anchored, so an emphasis mark inside the statement (`$A^{**}$`) is untouched.
 * @param {string} body - the text after the label and number.
 * @returns {string} the statement without the label's tail.
 */
function stripLabelTail(body) {
  return body.replace(/^[\s.。,，、;；:：*_]+/u, '')
}

/**
 * Match a theorem-like label line.
 * @param {string} line - the (heading-stripped) line.
 * @returns {{ label: string, kind: string, number: string, body: string } | null} the label.
 */
function matchLabel(line) {
  const text = stripDecoration(line)
  if (text === '') return null
  let label = ''
  let consumed = 0
  const chinese = CN_LABEL.exec(text)
  if (chinese !== null) {
    label = chinese[1]
    consumed = chinese[0].length
  } else {
    const english = EN_LABEL.exec(text)
    if (english === null) return null
    label = english[1].toLowerCase()
    consumed = english[0].length
  }
  const kind = LABEL_KINDS[label]
  if (kind === undefined) return null
  const rest = text.slice(consumed).replace(/^[\s:：]+/u, '')
  const number = NUMBER_PREFIX.exec(rest)
  if (number === null) return { label, kind, number: '', body: stripLabelTail(rest) }
  return {
    label,
    kind,
    number: `${number[1]}${number[2]}`,
    body: stripLabelTail(number[3].trim()),
  }
}

/**
 * Match a numbered run-in definition heading (`1. 含参变量的积分的概念. …`).
 * @param {string} line - the line.
 * @returns {{ title: string, body: string } | null} the term and the body.
 */
function matchConceptDefinition(line) {
  const text = stripDecoration(line)
  if (text === '') return null
  const match = CONCEPT_DEFINITION.exec(text)
  if (match === null) return null
  const title = cleanTitle(match[2])
  if (title === '' || CONCEPT_PROSE.test(title)) return null
  return { title, body: stripLabelTail(match[3].trim()) }
}

/**
 * Match a `证明` / `Proof` line, including the "proof omitted" spelling.
 * @param {string} line - the raw line.
 * @returns {{ body: string, omitted: boolean } | null} the proof line.
 */
function matchProof(line) {
  const text = stripDecoration(line)
  const match = PROOF_LABEL.exec(text)
  if (match === null) return null
  const body = text.slice(match[0].length).replace(/^[\s:：.]+/u, '')
  const omitted = match[1].toLowerCase() === 'proof'
    ? PROOF_OMITTED_EN.test(body)
    : PROOF_OMITTED.test(body)
  return { body, omitted }
}

/**
 * Whether a parenthesised group is a title, not a step marker: `(环同态基本
 *定理)` is a title, `(i)` and `(1)` are not.
 * @param {string} inner - the text inside the parentheses.
 * @returns {boolean} true when it can be shown as this item's title.
 */
function isTitleGroup(inner) {
  if (inner === '') return false
  if (/^[ivxIVX\d]+$/u.test(inner)) return false
  if (/[。；;，,]$/u.test(inner)) return false
  return /[\u4E00-\u9FFF A-Za-z]/u.test(inner)
}

/**
 * Split `<title>` off the front of a body when it is parenthesised.
 * @param {string} body - the text after label and number.
 * @returns {{ title: string, body: string }} the title and the remaining body.
 */
function splitTitle(body) {
  const match = /^[（(]\s*([^（()）]{1,40})\s*[)）]\s*(.*)$/u.exec(body)
  if (match === null) return { title: '', body }
  const inner = cleanTitle(match[1])
  if (!isTitleGroup(inner)) return { title: '', body }
  return { title: inner, body: match[2].trim() }
}

/**
 * A number as it may appear inside an id: dots kept, primes spelled out, other
 * punctuation dropped. `1'` → `1p`, `2.3.5` → `2.3.5`.
 * @param {string} value - the printed number.
 * @returns {string} the id fragment, or '' when there is no usable number.
 */
function idNumber(value) {
  if (typeof value !== 'string') return ''
  return value
    .trim()
    .replace(/[．]/gu, '.')
    .replace(/[′’']/gu, 'p')
    .replace(/[″“”"]/gu, 'pp')
    .replace(/[*]/gu, 'x')
    .replace(/[^0-9A-Za-z.]/gu, '')
    .replace(/^\.+|\.+$/gu, '')
}

/**
 * A step marker on one line, if the line starts with one and carries text.
 * A lone `(1)` is an equation number, not a step, so it is ignored.
 * @param {string} text - the trimmed line.
 * @returns {string | null} the step text, or null.
 */
function stepText(text) {
  const paren = PAREN_STEP.exec(text)
  if (paren !== null) return paren[1].trim()
  const chinese = CN_STEP.exec(text)
  if (chinese !== null) {
    const body = chinese[1].trim()
    return body === '' ? text : body
  }
  const english = EN_STEP.exec(text)
  if (english !== null) {
    const body = english[1].trim()
    return body === '' ? text : body
  }
  return null
}

/**
 * Claim an id, suffixing a counter on a collision. Deterministic: ids are
 * allocated in document order, so two parses of the same text agree.
 * @param {Set<string>} used - ids already taken.
 * @param {string} base - the wanted id.
 * @returns {string} a free id.
 */
function claimId(used, base) {
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let index = 2
  while (used.has(`${base}-${index}`)) index += 1
  const id = `${base}-${index}`
  used.add(id)
  return id
}

/**
 * A fresh parse state.
 * @returns {object} the mutable state one chapter is built in.
 */
function createState(labelLoss) {
  return {
    labelLoss,
    sections: [],
    theorems: [],
    proofs: [],
    figures: [],
    tables: [],
    used: new Set(),
    theoremKeys: new Set(),
    proofCounts: new Map(),
    unnumbered: new Map(),
    unnumberedSections: new Map(),
    /** The printed depth of a section (`5.1` → 2); 0 until the first one. */
    sectionDepth: 0,
    /**
     * Section numbers this chapter also prints behind a `#` heading marker.
     * A bare line naming one of them is a page's running header, never the
     * section itself (see {@link collectMarkedSections}).
     * @type {Set<string>}
     */
    markedSections: new Set(),
    warnings: [],
    truncated: false,
    stepsCapped: false,
    section: null,
    openTheorem: null,
    lastTheorem: null,
    /** The open run-in definition (`1. …的概念.`), for its page-furniture guard. */
    conceptDefinition: null,
    proof: null,
    exerciseMode: false,
    /** The section whose printed exercise block is currently open. */
    exerciseSection: null,
    titleTaken: false,
    unattachedProofs: 0,
  }
}

/**
 * Record a diagnostic once.
 * @param {object} state - the parse state.
 * @param {string} warning - the message.
 * @returns {void}
 */
function warn(state, warning) {
  if (!state.warnings.includes(warning)) state.warnings.push(warning)
}

/**
 * End the open statement.
 * @param {object} state - the parse state.
 * @returns {void}
 */
function closeTheorem(state) {
  if (state.openTheorem === null) return
  state.openTheorem.statement = htmlTableToMarkdown(state.openTheorem.statement).trim()
  state.openTheorem = null
}

/**
 * Turn the HTML tables OCR prints inside a statement into GFM tables.
 *
 * The bank / note renderers use markdown-it with raw HTML disabled on purpose,
 * so a `<table>…</table>` carried by OCR appeared as literal tags in c18 习题一
 * (2026-12-16 screenshot). A table belongs to the source, not to one renderer:
 * normalise its rows here once, leaving inline maths in the cells untouched.
 * @param {string} text - the accumulated statement.
 * @returns {string} the statement with safe Markdown tables.
 */
function htmlTableToMarkdown(text) {
  return String(text).replace(/<table\b[^>]*>([\s\S]*?)<\/table>/giu, (whole, body) => {
    const rows = [...String(body).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/giu)].map(row =>
      [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/giu)].map(cell =>
        cell[1].replace(/<br\s*\/?>/giu, ' ').replace(/<[^>]+>/gu, '')
          .replace(/\s+/gu, ' ').trim().replace(/\|/gu, '&#124;')))
      .filter(row => row.length > 0)
    if (rows.length === 0) return whole
    const width = Math.max(...rows.map(row => row.length))
    const filled = rows.map(row => [...row, ...Array(Math.max(0, width - row.length)).fill('')])
    const lines = [
      `| ${filled[0].join(' | ')} |`,
      `| ${filled[0].map(() => '---').join(' | ')} |`,
      ...filled.slice(1).map(row => `| ${row.join(' | ')} |`),
    ]
    return `\n${lines.join('\n')}\n`
  })
}

/**
 * End the open proof.
 * @param {object} state - the parse state.
 * @returns {void}
 */
function closeProof(state) {
  state.proof = null
}

/**
 * Append one line to the open statement.
 * @param {object} state - the parse state.
 * @param {string} text - the line.
 * @param {number} page - its page.
 * @returns {void}
 */
function appendStatement(state, text, page) {
  const theorem = state.openTheorem
  if (theorem === null || text === '') return
  // A definition that starts on a page whose last paragraph runs to the page
  // break must not take the next page's dot-framed page number as its text
  // (卓里奇 c17 §1: the definition ends on p1, `· 336 ·` opens p2). Other
  // statements keep their old, unchanged handling of that furniture.
  if (theorem === state.conceptDefinition && DOT_PAGE_NUMBER.test(text)) return
  if (theorem.statement.length >= MAX_STATEMENT) {
    state.truncated = true
    return
  }
  const joined = theorem.statement === '' ? text : `${theorem.statement}\n${text}`
  if (joined.length > MAX_STATEMENT) {
    theorem.statement = `${joined.slice(0, MAX_STATEMENT - 1)}…`
    theorem.pageEnd = page
    state.truncated = true
    return
  }
  theorem.statement = joined
  theorem.pageEnd = page
}

/**
 * The id of one theorem-like item.
 * @param {object} state - the parse state.
 * @param {string} kind - the stored kind.
 * @param {string} number - the printed number.
 * @param {number} page - the page the label sits on.
 * @returns {string} the id.
 */
function allocateTheoremId(state, kind, number, page) {
  const digits = idNumber(number)
  const sectionNumber = state.section === null ? '' : idNumber(state.section.number)
  if (digits === '') {
    const region = sectionNumber === '' ? `p${page}` : `s${sectionNumber}`
    const key = `${kind}|${region}`
    const count = (state.unnumbered.get(key) ?? 0) + 1
    state.unnumbered.set(key, count)
    return claimId(state.used, `${kind}-${region}-n${count}`)
  }
  const base = `thm-${kind}-${digits}`
  if (!state.used.has(base)) {
    state.used.add(base)
    return base
  }
  // A number that restarts per section (`例 1`) is disambiguated by its section,
  // or by its page when it sits outside one.
  const region = sectionNumber === '' ? `p${page}` : `s${sectionNumber}`
  return claimId(state.used, `${base}-${region}`)
}

/**
 * Start a section.
 * @param {object} state - the parse state.
 * @param {string} number - the printed number, '' when unnumbered.
 * @param {string} title - the title.
 * @param {number} page - the page.
 * @param {string} [idHint] - explicit id for a synthetic section.
 * @returns {void}
 */
function startSection(state, number, title, page, idHint = '') {
  closeProof(state)
  closeTheorem(state)
  state.exerciseMode = false
  state.exerciseSection = null
  state.lastTheorem = null
  const cleanNumber = String(number).replace(/[.．]+$/u, '')
  const cleanTitled = stripPageTail(title)
  let id
  if (cleanNumber !== '') {
    id = claimId(state.used, `s-${cleanNumber}`)
  } else if (idHint !== '') {
    id = claimId(state.used, idHint)
  } else {
    const count = (state.unnumberedSections.get(page) ?? 0) + 1
    state.unnumberedSections.set(page, count)
    id = claimId(state.used, `s-p${page}-${count}`)
  }
  const section = { id, number: cleanNumber, title: cleanTitled, page, order: state.sections.length }
  state.sections.push(section)
  state.section = section
  // Review chapters often print `7.6 第七章复习题` directly above item 1. with
  // no separate exercise label. Open the block with the section so those
  // numbered problems are not lost as top-level prose.
  if (isExerciseSectionTitle(cleanTitled)) {
    state.exerciseMode = true
    state.exerciseSection = section
    state.lastTheorem = null
  }
}

/**
 * Whether a numbered line names a section this chapter already has.
 *
 * A printed book repeats the running section at the top of every page, and the
 * OCR layer carries that line as ordinary text. The same printed number is the
 * same section, whether the header also printed a page number or not.
 * @param {object} state - the parse state.
 * @param {string} number - the printed number (`5.1`).
 * @returns {boolean} true when some section already claimed it.
 */
function isRepeatedSection(state, number) {
  const clean = String(number).replace(/[.．]+$/u, '')
  if (clean === '') return false
  return state.sections.some(section => section.number === clean)
}

/**
 * Whether a numbered line is deeper than this chapter's sections (`5.1.1` under
 * `5.1`).
 *
 * The first numbered section fixes the depth the chapter prints: following lines
 * with more components are sub-headings inside that section, so their statements
 * belong to it. A chapter that prints three levels throughout is unaffected —
 * its own first section sets the depth to three.
 * @param {object} state - the parse state.
 * @param {string} number - the printed number.
 * @returns {boolean} true when the line is a sub-heading, not a section.
 */
function isDeeperThanSections(state, number) {
  const depth = String(number).split(/[.．]/u).filter(part => part !== '').length
  if (state.sectionDepth === 0) {
    state.sectionDepth = depth
    return false
  }
  return depth > state.sectionDepth
}

/** A running header's printed page number, e.g. the `193` of `解的延伸 193`. */
const PAGE_TAIL = /(?:\s|·|•|\|)+(?:\d{1,4}|第\s*\d{1,4}\s*页)$/u

/**
 * Drop a printed page number a running header appended to a section title.
 *
 * A section title that is nothing but a number is left alone (the number is the
 * title), and so is a title whose tail is its own content — only a tail that
 * looks like `… 193` / `… 第 193 页` goes.
 * @param {string} title - the cleaned section title.
 * @returns {string} the title without the page tail.
 */
function stripPageTail(title) {
  const text = typeof title === 'string' ? title : ''
  const stripped = text.replace(PAGE_TAIL, '').trim()
  return stripped === '' ? text : stripped
}

/**
 * Whether a bare `1.1 Title` line opens a section or is prose. OCR prints a
 * section title without the `##` marker, so the only thing separating
 * `1.1 Definitions` from a numbered statement or a numbered sentence is shape:
 * a short, title-like, sentence-free phrase whose number no section has taken.
 * @param {object} state - the parse state.
 * @param {string} number - the printed number.
 * @param {string} title - the text printed after the number.
 * @returns {boolean} true when the line may open a section.
 */
function isBareSection(state, number, title) {
  const text = String(title).trim()
  if (text === '' || text.length > BARE_TITLE_MAX) return false
  if (text.split(/\s+/u).filter(part => part !== '').length > BARE_TITLE_WORDS) return false
  // A title opens with a word; a formula, a number or a bullet does not.
  if (!/^[A-Za-z\u3400-\u9FFF]/u.test(text)) return false
  if (BARE_TITLE_END.test(text)) return false
  // `1.1 Theorem`, `1.1 Proof`, `1.1 Remark`: the number belongs to a statement.
  if (CN_LABEL.test(text) || EN_LABEL.test(text) || PROOF_LABEL.test(text) || EXTRA_LABEL.test(text)) return false
  // Under a broken font the surviving dotted numbers are statement numbers,
  // which `matchGarbledLabel` already owns; no title can be read there anyway.
  if (state.labelLoss) return false
  // A running header repeats a section the body already opened: the same number
  // must not open it a second time.
  const normalized = idNumber(number)
  return !state.sections.some(section => idNumber(section.number) === normalized)
}

/**
 * The identity one numbered item shares with a later back-reference to it:
 * `推论 2.2.2 …` after the corollary itself is a mention, not a second item.
 * @param {object} state - the parse state.
 * @param {string} kind - the stored kind.
 * @param {string} number - the printed number.
 * @returns {string} the duplicate-detection key.
 */
function theoremKey(state, kind, number) {
  const sectionNumber = state.section === null ? '' : idNumber(state.section.number)
  return `${kind}|${idNumber(number)}|${sectionNumber}`
}

/**
 * Start one theorem-like statement.
 * @param {object} state - the parse state.
 * @param {{ kind: string, number: string, body: string }} label - the parsed label.
 * @param {number} page - the page.
 * @param {boolean} [keepExercise] - true when the item is part of an exercise list.
 * @returns {object} the new theorem.
 */
function startTheorem(state, label, page, keepExercise = false) {
  closeProof(state)
  closeTheorem(state)
  if (!keepExercise) state.exerciseMode = false
  if (label.number !== '') state.theoremKeys.add(theoremKey(state, label.kind, label.number))
  const title = splitTitle(label.body)
  const theorem = {
    id: allocateTheoremId(state, label.kind, label.number, page),
    kind: label.kind,
    number: label.number,
    title: title.title,
    page,
    pageEnd: page,
    statement: '',
    proofId: '',
  }
  if (keepExercise && state.exerciseSection !== null) theorem.sectionId = state.exerciseSection.id
  state.theorems.push(theorem)
  state.openTheorem = theorem
  state.lastTheorem = theorem
  if (title.body !== '') appendStatement(state, title.body, page)
  return theorem
}

/**
 * Start one numbered run-in definition (`1. 含参变量的积分的概念. …`) as a
 * `def` row. The printed item number is the book's local subsection numbering,
 * not a `定义 N` number: it stays out of `number`, so the id is the unnumbered
 * `<kind>-s<section>-n<i>` form and an explicit `定义 1` keeps `thm-def-1`.
 * @param {object} state - the parse state.
 * @param {{ title: string, body: string }} concept - the matched heading.
 * @param {number} page - the page.
 * @returns {object} the new theorem.
 */
function startConceptDefinition(state, concept, page) {
  const theorem = startTheorem(state, { kind: 'def', number: '', body: '' }, page)
  state.conceptDefinition = theorem
  theorem.title = cleanTitle(concept.title)
  if (concept.body !== '') appendStatement(state, concept.body, page)
  return theorem
}

/**
 * Start a proof and attach it to the latest theorem when that theorem has no
 * proof yet. A second `证明` (an unread page between two proofs, say) stays
 * unattached instead of claiming a theorem it cannot be proved to belong to.
 * @param {object} state - the parse state.
 * @param {string} body - the text after the label.
 * @param {number} page - the page.
 * @returns {void}
 */
function startProof(state, body, page) {
  closeTheorem(state)
  closeProof(state)
  const theorem = state.lastTheorem !== null && state.lastTheorem.proofId === ''
    ? state.lastTheorem
    : null
  let id
  if (theorem !== null) {
    id = claimId(state.used, `proof-${theorem.id}`)
    theorem.proofId = id
  } else {
    state.unattachedProofs += 1
    id = claimId(state.used, `proof-p${page}-n${state.unattachedProofs}`)
  }
  const proof = { id, theoremId: theorem === null ? '' : theorem.id, steps: [] }
  state.proofs.push(proof)
  state.proof = proof
  if (body !== '' && stepText(body) !== null) addStep(state, body, page)
}

/**
 * Add one step to the open proof when the line starts with a step marker.
 * @param {object} state - the parse state.
 * @param {string} text - the line.
 * @param {number} page - its page.
 * @returns {boolean} true when the line was a step (kept or capped).
 */
function addStep(state, text, page) {
  const proof = state.proof
  if (proof === null) return false
  const body = stepText(text)
  if (body === null) return false
  if (proof.steps.length >= MAX_PROOF_STEPS) {
    state.stepsCapped = true
    return true
  }
  proof.steps.push({ n: proof.steps.length + 1, page, text: body })
  return true
}

/**
 * Start an exercise block (`习题二`); its numbered items become `exr` items.
 * When the heading prints the section number (`习题 6.1`), that section owns
 * the printed block even if a running header for the next section already
 * opened on the same page (袁荣 c06 p4).
 * @param {object} state - the parse state.
 * @param {string} [number] - the printed block/section number, when present.
 * @param {number} [page] - the page the exercise heading sits on.
 * @param {string} [heading] - the printed heading (used for an opening run).
 * @returns {void}
 */
function startExerciseBlock(state, number = '', page = 1, heading = '') {
  closeProof(state)
  closeTheorem(state)
  state.exerciseMode = true
  const printed = cleanSectionNumber(number)
  const named = printed === '' ? null : state.sections.find(section => cleanSectionNumber(section.number) === printed) ?? null
  if (named === null && state.section === null && printed === '') {
    // A chapter-opening exercise heading (before any numbered section) owns
    // its own synthetic section. Without it the page fallback puts those items
    // in the first numbered section, so `知识要点` → `练习题` → `6.1` shows one
    // 11-question 习题一 instead of a separate opening group (c06, 2026-12-21).
    startSection(state, '', cleanTitle(heading) || '练习题', page, OPENING_EXERCISE_SECTION_ID)
    state.lastTheorem = null
    return
  }
  state.exerciseSection = named ?? state.section
  state.lastTheorem = null
}

/**
 * Recognise a label under a broken font: 1-3 odd glyphs or a short word in
 * front of a dotted number, or a bare dotted number at the start of a line.
 * Only consulted when the text already looks glyph-lossy, so ordinary prose
 * never enters here.
 * @param {string} line - the trimmed line.
 * @returns {{ kind: string, number: string, body: string } | null} the label.
 */
function matchGarbledLabel(line) {
  const text = stripDecoration(line)
  const lead = /^([^\d\s]{1,3})[\s\u3000]*(\d+(?:[.．]\d+){1,3})[.．、]?\s+(\S.*)$/u.exec(text)
  if (lead !== null) {
    const prefix = lead[1]
    const odd = /[\uE000-\uF8FF\uFFFD]/u.test(prefix) || /^[A-Za-z]{1,3}$/u.test(prefix)
    if (!odd) return null
    return { kind: 'thm', number: lead[2].replace(/[．]/gu, '.'), body: lead[3] }
  }
  const bare = /^(\d+(?:[.．]\d+){2,3})[.．、]?\s+(\S.*)$/u.exec(text)
  if (bare !== null) return { kind: 'thm', number: bare[1].replace(/[．]/gu, '.'), body: bare[2] }
  return null
}

/**
 * Fold one line into the structure.
 * @param {object} state - the parse state.
 * @param {string} raw - the trimmed line.
 * @param {number} page - its page.
 * @returns {void}
 */
function parseLine(state, raw, page) {
  if (raw === '' || DIVIDER.test(raw)) return
  const heading = HEADING.exec(raw)
  const text = heading === null ? raw : heading[2].trim()
  if (text === '') return
  // OCR often prints Chinese labels with a space between the glyphs (卓里奇
  // c18 §1: `习 题`) and may wrap the heading in emphasis (`**习 题**`, c19
  // §2). Strip decoration first: otherwise the opening `**` hides the label,
  // the whole exercise block is read as prose and every item disappears.
  // Only the heading read sees the normalised copy (statements keep raw text).
  const labelText = stripDecoration(text)
    .replace(/^习[ \t\u3000]{1,3}题/u, '习题')
    .replace(/^(习题)[*_]+/u, '$1')
    .replace(/[\s*_]+$/u, '')

  // 1. A section: `§x.y` with or without a heading marker, or `## x.y title`.
  //    Since parser v2 a bare `x.y title` line counts too: OCR prints the
  //    section title without the marker, so the line is judged by its shape.
  //    Parser v5 also accepts a selectable-reading mark before the sign
  //    (`*§5.2 …`), which otherwise hid the whole section from the notes.
  const marked = text.replace(STARRED_SECTION, '')
  const section = SECTION_SIGN.exec(marked)
  if (section !== null) {
    // A bare `§` line that names a section the chapter also prints as a real
    // heading is that page's running header. The marked line is the section;
    // this one sits in front of the previous section's tail and would cut it in
    // half (parser v5: 袁荣 c05 §5.2's header came before 习题 5.1's last two
    // items, and starting the section there silently dropped them).
    if (heading === null && state.markedSections.has(cleanSectionNumber(section[1]))) return
    if (isRepeatedSection(state, section[1])) return
    if (isDeeperThanSections(state, section[1])) return
    startSection(state, section[1], cleanTitle(section[2]), page)
    return
  }
  const numbered = NUMBERED_SECTION.exec(stripDecoration(text).replace(NUMBERED_READING_MARK, ''))
  if (numbered !== null && matchLabel(text) === null
    && (heading !== null || isBareSection(state, numbered[1], numbered[2]))) {
    // Same running-header rule for a bare `5.2 Title` line.
    if (heading === null && state.markedSections.has(cleanSectionNumber(numbered[1]))) return
    // Parser v4: a running header repeats the chapter's current section at the
    // top of every page, and the OCR layer keeps it as a line — `5.1 Picard存在
    // 和唯一性定理` 或 `5.1 … 167`. Taking each one as a new section turned a
    // six-section chapter into twenty-eight, and every one of them could be
    // generated again with the same pages. A number that is already a section is
    // the same section seen again, never a second one.
    if (isRepeatedSection(state, numbered[1])) return
    // A deeper number (`5.1.1`) is a sub-heading inside the section, not a
    // section of the chapter: its statements belong to the section above it.
    if (isDeeperThanSections(state, numbered[1])) return
    startSection(state, numbered[1], cleanTitle(numbered[2]), page)
    return
  }

  // 2. A proof. Inside an exercise list `证明 …` is item text, not a proof.
  const proof = matchProof(raw)
  if (proof !== null) {
    if (state.exerciseMode) {
      appendStatement(state, text, page)
      return
    }
    if (proof.omitted) {
      appendStatement(state, text, page)
      return
    }
    startProof(state, proof.body, page)
    return
  }

  // 3. A theorem-like label, which also covers `习题 2.1 设 …`.
  const label = matchLabel(labelText)
  if (label !== null) {
    if (label.label === '习题' && label.body === '') {
      startExerciseBlock(state, label.number, page)
      return
    }
    // A numbered item repeated inside the same section is a back-reference
    // (`推论 2.2.2 告诉我们 …`), not a second statement. Re-numbering per
    // section lives in a different section, so `例 1` still becomes a new item.
    if (label.number !== '' && state.theoremKeys.has(theoremKey(state, label.kind, label.number))) {
      appendStatement(state, text, page)
      return
    }
    startTheorem(state, label, page)
    return
  }

  // 4. A glyph-lossy label: the number is what survives a broken font.
  if (state.labelLoss) {
    const garbled = matchGarbledLabel(raw)
    if (garbled !== null) {
      startTheorem(state, garbled, page)
      return
    }
  }

  // 5. A heading that is not a section: an exercise block, or the chapter title.
  if (isExerciseBlockHeading(text)) {
    startExerciseBlock(state, '', page, text)
    return
  }
  // A `### 7. …` line inside an exercise mode is an OCR heading level over a
  // numbered problem, not a new chapter title. Treating it as one reset the
  // mode and silently dropped items 7–12 of c18 习题一 (2026-12-16).
  if (heading !== null && !state.exerciseMode) {
    closeProof(state)
    closeTheorem(state)
    state.exerciseMode = false
    state.lastTheorem = null
    if (!state.titleTaken) {
      state.titleTaken = true
      startSection(state, '', cleanTitle(text), page)
    }
    return
  }

  // 6. A numbered item inside an exercise block.
  if (state.exerciseMode) {
    const item = EXERCISE_ITEM.exec(text)
    if (item !== null) {
      startTheorem(state, { kind: 'exr', number: `${item[2]}${item[3]}`, body: item[4].trim() }, page, true)
      return
    }
    appendStatement(state, text, page)
    return
  }

  // 7. A proof body: only marked steps are addressable in v1.
  if (state.proof !== null) {
    if (END_ONLY.test(raw)) {
      closeProof(state)
      return
    }
    addStep(state, raw, page)
    if (END_MARKER.test(raw)) closeProof(state)
    return
  }

  // 8. A numbered run-in definition (`1. 含参变量的积分的概念. …`, 卓里奇 c17
  //    §1). An exercise item was claimed by step 6, a proof line by step 7, so
  //    this only sees a top-level numbered line; the explicit 概念/定义 marker
  //    is what separates it from an ordinary numbered paragraph.
  const concept = matchConceptDefinition(text)
  if (concept !== null) {
    startConceptDefinition(state, concept, page)
    return
  }

  // 9. A statement line. A trailing `□` is a proof mark, not prose.
  if (state.openTheorem !== null) {
    const line = raw.replace(END_MARKER, '').trim()
    if (line !== '') appendStatement(state, line, page)
  }
}

/**
 * Walk every line and build the structure.
 * @param {{ text: string, page: number, noise: boolean }[]} lines - the chapter lines.
 * @param {{ labelLoss: boolean }} options - parse facts.
 * @returns {object} the parse state.
 */
function parseLines(lines, options) {
  const state = createState(options.labelLoss)
  state.markedSections = collectMarkedSections(lines)
  for (const entry of lines) {
    if (entry.noise) continue
    const text = entry.text.trim()
    if (text === '' || SCAN_MARKER.test(text)) continue
    parseLine(state, text, entry.page)
  }
  closeProof(state)
  closeTheorem(state)
  return state
}

/**
 * The section numbers this chapter prints as real `#`-marked headings.
 *
 * A printed book repeats its current section at the top of every page, and OCR
 * keeps that line as plain text. The marked occurrence is the one place the
 * section really starts; the bare ones are headers, and a header can sit *before*
 * the previous section's last items (袁荣 c05: `*§5.2 …` opens page 13, then 习题
 * 5.1 items 9–10 continue). Knowing which numbers have a marked home is what
 * lets the parser drop exactly those bare lines — and only those.
 * @param {{ text: string, noise: boolean }[]} lines - the chapter lines.
 * @returns {Set<string>} the printed numbers with a marked heading.
 */
function collectMarkedSections(lines) {
  const numbers = new Set()
  for (const entry of lines) {
    if (entry.noise) continue
    const heading = HEADING.exec(String(entry.text).trim())
    if (heading === null) continue
    const body = heading[2].trim().replace(STARRED_SECTION, '')
    const sign = SECTION_SIGN.exec(body)
    if (sign !== null) {
      numbers.add(cleanSectionNumber(sign[1]))
      continue
    }
    const numbered = NUMBERED_SECTION.exec(body)
    if (numbered !== null) numbers.add(cleanSectionNumber(numbered[1]))
  }
  return numbers
}

/**
 * A printed section number without its trailing dots (`5.2.` → `5.2`).
 * @param {unknown} number - the printed number.
 * @returns {string} the comparison form.
 */
function cleanSectionNumber(number) {
  return String(number ?? '').replace(/[.．]+$/u, '')
}

/**
 * Count the pages the extractor could not read.
 * @param {{ lines: string[] }[]} pages - the split pages.
 * @returns {number} how many pages carry a scan marker.
 */
function countScanPages(pages) {
  let count = 0
  for (const page of pages) {
    if (page.lines.some(line => SCAN_MARKER.test(line.trim()))) count += 1
  }
  return count
}

/**
 * The parse result for a chapter with no usable text.
 * @param {string} provider - `text` or `ocr`.
 * @param {number} pages - page count.
 * @param {number} chars - visible characters.
 * @param {boolean} labelLoss - whether glyphs were lost.
 * @param {string[]} warnings - glyph facts.
 * @returns {object} the degraded result.
 */
function emptyResult(provider, pages, chars, labelLoss, warnings) {
  return {
    provider,
    pages,
    chars,
    sections: [],
    theorems: [],
    proofs: [],
    figures: [],
    tables: [],
    labelLoss,
    warnings,
  }
}

/**
 * Parse one chapter's text into its addressable structure. Pure: no file, no
 * clock, no randomness; an unusable input yields a degraded result, never a
 * throw.
 * @param {{ text?: string, provider?: 'text' | 'ocr', quality?: 'ok' | 'low' }} input - the chapter text and what produced it.
 * @returns {{ provider: string, pages: number, chars: number, sections: object[],
 *   theorems: object[], proofs: object[], figures: object[], tables: object[],
 *   labelLoss: boolean, warnings: string[] }} the structure.
 */
export function parseChapterSource(input) {
  const source = input !== null && typeof input === 'object' ? input : {}
  const text = typeof source.text === 'string' ? source.text : ''
  const provider = source.provider === 'ocr' ? 'ocr' : 'text'
  const verdict = source.quality === 'low' ? 'low' : 'ok'
  const chars = visibleChars(text)
  const labelLoss = detectLabelLoss(text, chars)

  if (chars === 0) {
    return emptyResult(provider, 0, 0, labelLoss, ['no-text'])
  }

  const split = splitPages(text)
  const pages = split.pages.length
  if (provider === 'ocr' && verdict === 'low') {
    // OCR that came back with a low-quality verdict is not a source at all:
    // enumerating broken labels would be worse than saying so.
    return emptyResult(provider, pages, chars, labelLoss, ['ocr-low-quality'])
  }

  const state = parseLines(buildLines(split.pages, split.marked), { labelLoss })
  const warnings = []
  const push = value => {
    if (!warnings.includes(value)) warnings.push(value)
  }
  if (!split.marked) push('no-page-markers')
  if (verdict === 'low') push('quality-low')
  if (labelLoss) push('label-loss')
  const scans = countScanPages(split.pages)
  if (scans > 0 && scans < pages) push(`scan-pages:${scans}`)
  for (const warning of state.warnings) push(warning)
  if (state.truncated) push('statement-truncated')
  if (state.stepsCapped) push('steps-capped')

  return {
    provider,
    pages,
    chars,
    sections: state.sections,
    theorems: state.theorems,
    proofs: state.proofs,
    figures: state.figures,
    tables: state.tables,
    labelLoss,
    warnings,
  }
}

/**
 * One PDF identity, or null when the caller has none.
 * @param {unknown} value - `{ size, mtimeMs, pages }`.
 * @returns {{ size: number, mtimeMs: number, pages: number } | null} the identity.
 */
function readPdf(value) {
  if (value === null || typeof value !== 'object') return null
  const source = /** @type {Record<string, unknown>} */ (value)
  const size = Number(source.size)
  const mtimeMs = Number(source.mtimeMs)
  const pages = Math.round(Number(source.pages))
  if (!Number.isFinite(size) || !Number.isFinite(mtimeMs)) return null
  return { size, mtimeMs, pages: Number.isFinite(pages) && pages > 0 ? pages : 0 }
}

/**
 * Build the on-disk record for one chapter. This is the schema the `source`
 * store writes; `format` and `version` are stamped here, never by a caller.
 * @param {{ book?: string, code?: string, text?: string, provider?: 'text' | 'ocr',
 *   quality?: 'ok' | 'low', pdf?: { size: number, mtimeMs: number, pages: number } | null }} input - the chapter.
 * @returns {object} the source record.
 */
export function buildSourceRecord(input) {
  const source = input !== null && typeof input === 'object' ? input : {}
  // Slides and handouts often have no `1.1`-style section number. When the
  // ordinary parser found (almost) no section, the reading-unit layer adds
  // the page-based units and `point` addresses (parser generation 6).
  const parsed = applyReadingUnits(parseChapterSource(source), typeof source.text === 'string' ? source.text : '')
  return {
    format: SOURCE_FORMAT,
    version: SOURCE_VERSION,
    parserVersion: PARSER_VERSION,
    book: typeof source.book === 'string' ? source.book : '',
    code: typeof source.code === 'string' ? source.code : '',
    provider: parsed.provider,
    pdf: readPdf(source.pdf),
    quality: {
      chars: parsed.chars,
      pageCount: parsed.pages,
      provider: parsed.provider,
      labelLoss: parsed.labelLoss,
      warnings: parsed.warnings,
    },
    sections: parsed.sections,
    theorems: parsed.theorems,
    proofs: parsed.proofs,
    figures: parsed.figures,
    tables: parsed.tables,
    updatedAt: Date.now(),
  }
}

/**
 * The id of a page-level figure or table placeholder, `fig-p<page>-<i>`.
 * P4a stores no figures or tables — v1 never guesses one from text — but the
 * id rule is fixed here so P4b can fill the two lists without inventing a new
 * scheme.
 * @param {'fig' | 'tbl'} prefix - the row family.
 * @param {number} page - the page the row sits on.
 * @param {number} index - the 1-based position on that page.
 * @returns {string} the id, or '' when the inputs are unusable.
 */
export function placeholderId(prefix, page, index) {
  const family = prefix === 'tbl' ? 'tbl' : 'fig'
  const n = Math.round(Number(page))
  const i = Math.round(Number(index))
  if (!Number.isFinite(n) || n < 1 || !Number.isFinite(i) || i < 1) return ''
  return `${family}-p${n}-${i}`
}

/**
 * The id of one proof step. A proof that could not be attached to a theorem
 * falls back to its own id, so the id stays unique and stable.
 * @param {object | string} proof - a proof record, or a theorem id.
 * @param {number} n - the 1-based step number.
 * @returns {string} the step id, or '' when there is no base id.
 */
export function stepId(proof, n) {
  const base = typeof proof === 'string'
    ? proof
    : proof !== null && typeof proof === 'object'
      ? (proof.theoremId !== '' ? proof.theoremId : proof.id)
      : ''
  if (typeof base !== 'string' || base === '') return ''
  return `step-${base}-${n}`
}

/**
 * Every id in one record, grouped by kind. Two parses of the same chapter must
 * return the same lists, which is what `test/chapter-source.test.mjs` freezes.
 * @param {object} record - a source record.
 * @returns {{ sections: string[], theorems: string[], proofs: string[], steps: string[],
 *   figures: string[], tables: string[] }} the ids.
 */
export function sourceIds(record) {
  const value = record !== null && typeof record === 'object' ? record : {}
  const list = key => (Array.isArray(value[key]) ? value[key] : [])
  const proofs = list('proofs')
  return {
    sections: list('sections').map(item => item.id),
    theorems: list('theorems').map(item => item.id),
    proofs: proofs.map(item => item.id),
    steps: proofs.flatMap(proof => (Array.isArray(proof.steps) ? proof.steps : []).map(step => stepId(proof, step.n))),
    figures: list('figures').map(item => item.id),
    tables: list('tables').map(item => item.id),
  }
}
