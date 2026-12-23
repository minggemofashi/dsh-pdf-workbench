/**
 * One chapter notebook, projected as Markdown in book order.
 *
 * The notebook is a set of cards keyed by addresses; a reader, a print view and
 * the live preview all need the same answer to "what does this chapter's notes
 * look like". This module is that single projection: it walks the chapter
 * source's sections and theorems, attaches each card to the address that owns
 * it, and renders the blocks as notes callouts (`> [!类型] …`) that
 * `html-render.js` already turns into styled HTML. The book's own proof text and
 * its steps are not part of a notebook (2026-12-13: 笔记里不给证明，只给「按例子的
 * 证明」): a `step-*` address renders nothing and is given no invisible anchor,
 * and a `proof-*` address renders no proof body — only the cards the reader
 * wrote on it, under the same 证明（定理 …） headline, because a card is content
 * the reader asked for. A proof with no card at all disappears. Figures and
 * tables follow by page; a card whose address is not in the source falls back to
 * `page` + `address` under `## 未归类`.
 *
 * The page itself is a **main-line index** plus 条目, in the structure the
 * product fixed on 2026-12-13: the index is the returned `toc` (sections and
 * their entries, which `html-render.js` renders shown). Every section of the
 * source renders its `##` heading — so the chapter keeps the book's structure —
 * but only a section that rendered note content is listed: a jump to an empty
 * page is not an index entry (2026-12-13: 目录里不要什么有的没的都堆进来). A
 * section's 条目 are listed only when one rendered (a chapter's dozens of
 * theorems would bury the sections, so the 2026-12-13 decision listed the
 * sections only). Every 条目 opens with a **skeleton row** — its printed label,
 * the card's short `name` when it wrote one (「定理 4.1.1 素域」), and the page —
 * followed by its blocks in one fixed order: the example derivation (folded),
 * the two answers 按例子的证明 / 检验理解 (both folded), stuck point, Q&A card,
 * exercise cards. An address of a rendered section that has no content renders
 * no card at all: it keeps only an invisible anchor.
 *
 * A card written since 2026-12-13 quotes the book: its `text` is the statement
 * itself, paragraph for paragraph and with the key places in `**…**`, and that
 * quote is the row's body — no 80-character excerpt and no field rows (定理/定义
 * 只抄原文). A card from before the field keeps the old row: the statement's
 * first sentence, cut to 80 characters with the formulas kept (2026-12-13:
 * 定理直接给原文就行了). An English statement is the exception: that legacy row
 * prints the guide card's Chinese `conclusion` instead — the original is one
 * click away in the book — and falls back to the statement when the card wrote
 * no conclusion. Nothing is ever invented from another field. The legacy card's
 * other fields (条件/触发/最小对象) follow below the row; `结论` is printed only
 * as the row, never twice.
 *
 * Blocks are separated by a blank line, and so are the paragraphs inside one
 * card (the row and each labelled field), because a soft break is printed as a
 * space: without it an entry's text runs together into one paragraph. The
 * blank line is written as an empty `>` line, so the card stays one blockquote
 * — one callout, one `id` — instead of splitting into several.
 *
 * Both views are projections of the same `cards` array, never a second copy:
 * `full` keeps hidden and tombstoned cards and marks them 已剪枝, `polished`
 * drops them. No timestamp, no file, no clock and no randomness enter the
 * output, so projecting the same notebook twice is byte-identical — that is
 * what lets the print view and the preview agree. An empty (or fully pruned)
 * notebook returns a fixed empty-state text — unless `skeleton` asks for the
 * chapter's whole index, which is what the note page always renders first
 * (2026-12-13); the empty-state text is Host copy, not a locale key.
 *
 * Block-level pruning is the second axis (N2b): `hiddenBlockIds` says which
 * blocks of one card the reader hid, and the two views read it differently.
 * `polished` skips a hidden block entirely — an address whose only blocks were
 * hidden 答疑/习题 content disappears from the page, while an address that still
 * owns a 导读 block keeps its skeleton row (label + statement excerpt + anchor)
 * without the hidden body. `full` keeps every hidden block and marks it, so the
 * reader can restore it from there. A block's own descriptor carries the id and
 * the state, which is what `html-render.js` turns into the hide/restore button.
 *
 * An `exercise` block that carries a `link` renders as its own card instead of
 * a block of the entry: the headline becomes the block's title (or 习题), and
 * the descriptor's `link` is the artifact stem the page opens, so the card is
 * one click through to that exercise. An exercise block without a link keeps
 * rendering exactly as before.
 *
 * A produced exercise page groups its problems (2026-12-13): when the caller
 * passes `exercises` — one `{ stem, label, addresses }` per artifact whose
 * `.addresses.json` sidecar covers this chapter — every covered 习题 address
 * stops rendering as its own 条目 and the group prints **one** link row where
 * the first covered problem sits (`> [!习题] 习题四 · 第 6 页` /
 * `> 打开《习题四 解答》`). The row is both the TOC entry and the page's
 * one-click way into the product; the cards the reader wrote at a covered
 * address are not the exercise entry, so their Q&A blocks still print. No
 * `exercises` option means no grouping, and the output is byte-identical to
 * before.
 *
 * A note card is no longer one fixed Q&A shape (2026-12-13): a block may carry
 * an `intent` tag (`why` / `what` / `origin` / `boundary` / `example` /
 * `check` / `gap` / `overview` / `other`) and the card's fields are read in the
 * order 定性 → 具体疑问 → 为什么有疑问 → 一句话 → 检验, each its own labelled
 * paragraph and each dropped when empty. The tag is a **label only**: it is
 * appended to the callout headline (never to the ordering of cards or blocks),
 * so the printed page shows 「§1 集合 · 第 1 页 · 为什么」 while the card stays
 * where its address puts it. A block without a tag — every block written before
 * that date — renders exactly as it did, and a legacy `qa` block keeps its
 * 位置 / 卡在哪 lines: old data is never migrated.
 *
 * The printed words follow the document, not the UI locale (2026-12-13): the
 * chapter's own titles decide `zh`/`en` (the same CJK-share rule the reader's
 * address chip uses), and an English chapter's theorem-family cards print
 * `Theorem 2.1 …` in the callout headline and in the TOC instead of `定理 2.1 …`.
 * A Chinese chapter, or one whose text cannot be judged, is byte-identical to
 * before.
 *
 * `projectNoteDocument` returns the same Markdown plus one descriptor per
 * rendered callout, in render order, so `html-render.js` can put a source-known
 * card's address on the element it actually opens (`id="addr-<address>"` on the
 * first callout, `data-pdfdesk-address` on every block of the card). The
 * descriptor unit is the rendered callout, not the stored block: a block with
 * nothing to show is skipped here exactly as it is skipped from the Markdown.
 *
 * Consecutive examples of one section are one visual card (2026-12-14, 片 I):
 * a run of example 条目 with no other 条目 between them shares one frame and
 * one wash, and the first card's title row carries the run's 全部隐藏 / 全部恢复
 * ({@link markExampleGroups}). The fields are additive: a card outside such a
 * run keeps its exact old descriptor shape, and a run of one stays an ordinary
 * card with no group action.
 *
 * Every example row is folded (`> [!例子]-`, 2026-12-14 片 II): the page opens as
 * the run's title rows, and a press opens the one 怎么用 sentence under the row.
 * The run's one card is named by the group's own descriptor — `label`
 * (`例 1–3 · 第 1–2 页`, first and last example number and page) and a stable
 * `key` — and the cards the reader wrote at the run's first address print below
 * the whole run, never between two of its rows.
 *
 * @module dsh-pdf-workbench/note-projection
 */
import { buildNoteIndex, cardKindOf, isNoteAddress, NOTE_BLOCK_TYPES, repairDefinitionGuideCard, stripGuideTextLabel, stripTitleNumberStars } from './note-cards.js'
import { OPENING_EXERCISE_SECTION_ID } from './chapter-source.js'
import { isTextbookExerciseLink } from './exercise-textbook-link.js'
import { hiddenBlockIds } from './stores/notebook.js'

/** The two views a notebook can be projected as. */
export const NOTE_VIEWS = Object.freeze(['full', 'polished'])

/** Fixed empty-state document; deterministic and not a locale key (N2a). */
export const EMPTY_NOTE_MARKDOWN = '# 笔记\n\n本章还没有笔记卡片。\n'

/** Block types as a set. */
const BLOCK_TYPES = new Set(NOTE_BLOCK_TYPES)

/**
 * Field labels per block type, in render order.
 *
 * A `qa` card is a note, not a form (2026-12-14, T-105): its question is the
 * card's title (`问题：…？`), and the body keeps only two short lines — 问题在哪
 * and 要点. The older intent fields (`lens` / `why` / `position` / `check`) are
 * still stored but no longer printed; a card written before the change keeps
 * its question as the title when it has one, and its 卡在哪/一句话 content still
 * reads as 问题在哪/要点. Empty fields are dropped by {@link pushField}.
 */
const FIELD_LABELS = new Map([
  ['guide-card', [['condition', '条件'], ['conclusion', '结论'], ['trigger', '触发'], ['example', '最小对象']]],
  ['qa', [['stuck', '问题在哪'], ['answer', '要点']]],
])

/**
 * The printed label of one intent tag, or '' for no/unknown tag.
 *
 * The words are the question shapes of 总表 §3.2 (为什么 / 是什么 / 怎么想到 /
 * 条件边界 / 要个例子 / 我理解对吗 / 缺的一步 / 整章主线), not locale keys: the note
 * page's words belong to the document, exactly like the theorem labels above.
 * The tag only labels a callout; it never decides where anything is sorted.
 */
const INTENT_LABELS = new Map([
  ['why', '为什么'],
  ['what', '是什么'],
  ['origin', '怎么想到'],
  ['boundary', '条件边界'],
  ['example', '要个例子'],
  ['check', '我理解对吗'],
  ['gap', '缺的一步'],
  ['overview', '整章主线'],
  ['other', '待归类'],
])

/** The fixed heading for cards the source cannot place. */
const UNSORTED_HEADING = '未归类'

/** Node rank within one section on the same page. */
const NODE_RANK = new Map([['theorem', 0], ['figure', 1], ['table', 1], ['proof', 2]])

/**
 * The source families whose cards never render.
 *
 * A `step-*` address is a fragment of the book's proof, and a notebook no longer
 * carries proofs (2026-12-13: 笔记里不给证明). A card the reader wrote on a step
 * has no 条目 to hang under, so it is dropped rather than parked under 未归类.
 * A `proof-*` address is different: it carries no proof body either, but the
 * cards written there are the reader's own and still render.
 */
const NO_CARD_FAMILIES = new Set(['step'])

/**
 * The source families that never own an invisible anchor.
 *
 * A proof renders only through the cards written on it ({@link renderProofCards}),
 * so with no card there is nothing behind the anchor and the address is left out
 * instead of becoming a spot the reader can click into and find empty. A step is
 * never rendered at all, so it is anchored just as little.
 */
const NO_ANCHOR_FAMILIES = new Set(['proof', 'step'])

/**
 * Most entries one note TOC may carry. The HTML renderer caps an explicit TOC
 * at the same number; the projection truncates first so the Markdown and the
 * TOC agree on which cards are listed.
 */
const TOC_LIMIT = 200

/**
 * The source record kinds that make a card a reference card for the TOC:
 * a theorem-like item the reader can look up by its printed type and number.
 * Proofs and steps are theorem-family cards too, but their records have no
 * `kind`, so they stay out — a TOC of every proof would bury the sections.
 */
// `point` (2026-12-15): a slide/handout page-group 要点 row. It is a normal
// 待写 / 条目 reference on the skeleton, just not a printed theorem.
const TOC_SOURCE_KINDS = new Set(['thm', 'lem', 'cor', 'prop', 'ax', 'def', 'ex', 'exr', 'point'])

/** The prefix `html-render.js` uses for a note-card address anchor. */
const ADDRESS_ANCHOR_PREFIX = 'addr-'

/**
 * The callout type of an invisible address anchor.
 *
 * `html-render.js` gives this type a zero-height box that paints nothing, so a
 * source address with no note content still owns `id="addr-<address>"` without
 * taking any room on the page. It exists because the renderer parses with
 * `html: false`: a literal `<a id="addr-…"></a>` written here would be printed
 * as text, not as an anchor.
 */
const ANCHOR_KIND = '锚'

/**
 * The block types the note page no longer prints (2026-12-14).
 *
 * 推导 (`guide-derivation`) and 习题 (`exercise`) were retired: a derivation
 * under every theorem and an exercise card under every exercise address made the
 * page unreadable, and 习题 belong on their 「习题一」 product page. Stored blocks
 * of these types are left alone (no migration on a read path) but render nothing,
 * so an older notebook looks exactly like a freshly generated one.
 */
const RETIRED_TYPES = new Set(['guide-derivation', 'exercise'])

/**
 * The fixed order of one entry's blocks, after its skeleton row.
 *
 * The reader meets the retired 推导 (`guide-derivation`; kept in the order so a
 * stored block never changes place), then the two answers the note page's
 * buttons produce — 按例子的证明 (`walk`) and 检验理解 (`check`), both folded —
 * then the point the reader is stuck at (`guide-gap`), then the Q&A card (`qa`),
 * then the exercise cards (`exercise`; a card with a `link` is N3's exercise
 * card, which this slice still renders as an ordinary exercise). A `guide-card`
 * never reaches this order: it is the skeleton row's own body (see
 * {@link entryCallouts}). Ties keep the stored order.
 */
const BLOCK_ORDER = new Map([
  ['guide-card', 0],
  ['guide-derivation', 1],
  ['walk', 2],
  ['check', 3],
  ['guide-gap', 4],
  ['qa', 5],
  ['exercise', 6],
])

/**
 * The block types that render folded (`<details>` without `open`).
 *
 * The two answers fold by default (2026-12-14): a 按例子的证明 and a 检验理解 are
 * long generated bodies under a 条目 the reader already knows, so the answer
 * opens on demand and never pushes the next 条目 off the page.
 */
const FOLDED_TYPES = new Set(['guide-derivation', 'walk', 'check'])

/**
 * The fixed headline of the two answer blocks (2026-12-14).
 *
 * An answer belongs to the 条目 it was generated for, not to the book passage,
 * so it prints a name of its own instead of the entry's label: `walk` is the
 * 按例子的证明 and `check` the 检验理解. The words are the page's, not locale
 * keys, exactly like the theorem labels above; the entry's label still keeps its
 * place in the row above, and the page mark and pruning mark are unchanged.
 */
const ANSWER_TITLES = new Map([
  ['walk', '按例子的证明'],
  ['check', '检验理解'],
])

/**
 * The one-line body of a placeholder answer (2026-12-14, 片 E).
 *
 * While a walk/check answer is being generated, the note page shows a quiet
 * card where the answer will sit instead of the entry looking untouched; the
 * card is replaced by the real answer when the task writes it.
 */
const PENDING_ANSWER_TEXT = '正在生成…'

/**
 * The fence a `check` block's text carries (2026-12-14, 片 E).
 *
 * The text of a quiz block is one ```` ```pdfdesk-quiz ```` JSON fence — the
 * questions and their choices — and the fence itself is what the note page's
 * renderer parses. `^`/`$` are multiline so the fence may sit after prose or
 * trailing whitespace, and the body is matched lazily to the first closing
 * fence line. A check block written before the quiz existed has no fence and
 * keeps printing its plain text.
 */
const QUIZ_FENCE = /^[ \t]*```pdfdesk-quiz[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*```[ \t]*$/mu

/**
 * The fence a `walk` block's text carries (2026-12-14, 片 H).
 *
 * A 按例子的证明 answer is one ```` ```pdfdesk-walk ```` JSON fence —
 * `{"steps":[{"title":"…","body":"…"}]}`, 3–5 steps — and that fence is printed
 * verbatim in its callout for the renderer to parse. A walk block written before
 * the fence has no `steps` array and keeps printing its plain paragraphs.
 */
const WALK_FENCE = /^[ \t]*```pdfdesk-walk[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*```[ \t]*$/mu

/**
 * The 导读 block types: the three the guide generation writes. They are the
 * content an 条目 exists for, so an address whose 导读 blocks are all hidden
 * still keeps its skeleton row in the 精品 view — the row is the place the
 * index links to, and the statement excerpt is book text, not note text.
 */
const GUIDE_TYPES = new Set(['guide-card', 'guide-gap'])

/**
 * The block ids a page may carry: the same `blk-…` shape the notebook route
 * accepts. A block whose stored id is anything else renders no hide/restore
 * button — the bridge would refuse it, so the button could never work.
 */
const BLOCK_ID = /^blk-[A-Za-z0-9-]{1,40}$/u

/**
 * The most block ids one example group may name (2026-12-14, 片 I).
 *
 * The page's group action travels to the notebook in one request, and the
 * route and the fixed bridge both refuse a longer list. A run that would need
 * more ids than this is left ungrouped rather than half-coverable: a button that
 * can hide only part of its group could never restore the whole of it.
 */
const MAX_EXAMPLE_GROUP_BLOCKS = 50

/**
 * An exercise block's `link`: one artifact stem, a bare file name without its
 * extension. Anything with path punctuation is not a product of this chapter
 * and renders as a plain exercise block.
 */
const BLOCK_LINK = /^[^\\/:*?"<>|]{1,160}$/u

/**
 * The id shape of a companion illustration (2026-12-15): the same short id the
 * math-figure schema and store accept, `fig-…` by convention but any
 * `[A-Za-z][A-Za-z0-9_-]{0,31}` is legal. Only an id of this shape may reach
 * the page as `data-pdfdesk-figure` and the bridge's `figure` field.
 */
const FIGURE_IMAGE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u

/**
 * One Markdown image reference in a figure block's text: `![alt](target)` with
 * an optional title after the target and the target optionally in angle
 * brackets. The alt is one line and the target may hold no whitespace or
 * parentheses, so `matchAll` visits one reference at a time; the extraction
 * accepts only the whole target `<id>.svg` (a bare file name, no path).
 */
const FIGURE_IMAGE = /!\[[^\]\r\n]*\]\(\s*(?:<([^<>\r\n]+)>|([^()\s]+))(?:\s+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\)))?\s*\)/gu

/** The headline of a link card whose block carries no title. */
const LINK_TITLE = '习题'

/**
 * The callout type of one grouped exercise product row (2026-12-13).
 *
 * The row stands where the group's first problem would sit and opens the
 * produced page, so it prints the same 习题 type the book's own exercise rows
 * use.
 */
const EXERCISE_GROUP_KIND = '习题'

/** The hidden set of a card with no address, shared and never written to. */
const NO_HIDDEN_BLOCKS = new Set()

/**
 * Longest skeleton row, in characters. The row is one line of the book cut
 * here; it is an at-a-glance reminder, not a second copy of the statement.
 */
const SKELETON_LIMIT = 80

/**
 * Longest short name a card may hang on its 条目, in characters.
 *
 * The name is printed beside the book's own label in the card headline and in
 * the TOC (「定理 4.1.1 素域」), so it has to stay a phrase: a TOC line is one
 * line, and a headline that wraps stops being scannable.
 */
const CARD_NAME_LIMIT = 24

/**
 * Math-looking runs in the plain titles the chapter source carries. The OCR
 * parser keeps Unicode φ/Φ and `_`/`^` as written, without TeX delimiters, so
 * the note renderer would print those titles literally. These shapes are the
 * safe, unambiguous ones seen in real titles: a function application
 * (`φ(t,t0,x0)`, `Orb(x0)`), a subscript/superscript (`φ_t`, `x^2`), a Greek
 * letter or run (`δ`, `δ*`), and a variable with a trailing index (`过点x0的`,
 * `x12`). Existing delimited math is never touched.
 */
const TITLE_MATH_SPAN = /(\$\$[\s\S]*?\$\$|\$[^$\r\n]*?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])/gu
const TITLE_FUNCTION_MATH = /(?<![A-Za-z0-9\p{Script=Greek}])[A-Za-z\p{Script=Greek}][A-Za-z0-9\p{Script=Greek}]*(?:_(?:\{[A-Za-z0-9\p{Script=Greek}]+\}|[A-Za-z0-9\p{Script=Greek}]+))?\([A-Za-z0-9\p{Script=Greek}_^{},.+\-*/=<>|\s]{1,40}\)/gu
const TITLE_SCRIPT_MATH = /(?<![A-Za-z0-9\p{Script=Greek}])[A-Za-z\p{Script=Greek}][A-Za-z0-9\p{Script=Greek}]*(?:[_^](?:\{[^{}\r\n]+\}|[A-Za-z0-9\p{Script=Greek}]+|\*))+/gu
const TITLE_GREEK_STAR = /(?<!\*)\p{Script=Greek}\*{1,2}(?!\*)/gu
const TITLE_GREEK_MATH = /\p{Script=Greek}+/gu
const TITLE_INDEXED_VAR = /(?<![A-Za-z0-9])[A-Za-z][0-9]+(?![A-Za-z0-9])/gu

/**
 * Unicode Greek letters → standard LaTeX control words. OCR keeps the glyph
 * (`φ`, `Φ`, `δ`), which KaTeX would otherwise typeset as a plain variable;
 * the canonical commands give each letter its proper math-alphabet shape and
 * spacing (`\varphi`, `\Phi`, `\delta`, `\varepsilon`, …).
 */
const TITLE_GREEK_TEX = new Map([
  ['α', '\\alpha'], ['β', '\\beta'], ['γ', '\\gamma'], ['δ', '\\delta'],
  ['ε', '\\varepsilon'], ['ϵ', '\\epsilon'], ['ζ', '\\zeta'], ['η', '\\eta'], ['θ', '\\theta'],
  ['ϑ', '\\vartheta'], ['ι', '\\iota'], ['κ', '\\kappa'], ['ϰ', '\\varkappa'], ['λ', '\\lambda'],
  ['μ', '\\mu'], ['ν', '\\nu'], ['ξ', '\\xi'], ['ο', 'o'], ['π', '\\pi'],
  ['ϖ', '\\varpi'], ['ρ', '\\rho'], ['ϱ', '\\varrho'], ['ς', '\\varsigma'], ['σ', '\\sigma'],
  ['τ', '\\tau'], ['υ', '\\upsilon'], ['ϕ', '\\phi'], ['φ', '\\varphi'], ['χ', '\\chi'],
  ['ψ', '\\psi'], ['ω', '\\omega'],
  ['Γ', '\\Gamma'], ['Δ', '\\Delta'], ['Θ', '\\Theta'], ['Λ', '\\Lambda'],
  ['Ξ', '\\Xi'], ['Π', '\\Pi'], ['Σ', '\\Sigma'], ['Υ', '\\Upsilon'],
  ['Φ', '\\Phi'], ['Ψ', '\\Psi'], ['Ω', '\\Omega'],
])

/** Character classes for {@link titleMathToTex}. */
const TITLE_LATIN_CHAR = /^[A-Za-z]$/u
const TITLE_GREEK_CHAR = /^\p{Script=Greek}$/u
const TITLE_DIGIT_CHAR = /^[0-9]$/u
const TITLE_SCRIPT_TOKEN = /^[A-Za-z0-9\p{Script=Greek}]+/u

/**
 * Turn one bare title-math run into TeX (the body; the caller adds `$…$`).
 *
 * The OCR source keeps math in plain text, so wrapping `φ(t,t0,x0)` in dollars
 * is not enough: `x0`/`t0` would print as two variables and `Orb` as three
 * italic letters. Here Greek letters become control words, a single letter
 * followed by digits gets a real subscript (`x0` → `x_0`, `x12` → `x_{12}`),
 * scripts keep their meaning (`φ_t` → `\varphi_t`, `x^2`, `x^{n+1}`), and a
 * multi-letter function name called with parentheses becomes an upright
 * operator (`Orb(x0)` → `\operatorname{Orb}(x_0)`).
 * @param {string} source - one match selected by a TITLE_* math pattern.
 * @returns {string} the TeX body, without `$` delimiters.
 */
function titleMathToTex(source) {
  let out = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]
    // A control sequence inside a bare run stays as written.
    if (char === '\\') {
      const token = /^\\(?:[A-Za-z]+|.)/u.exec(source.slice(index))?.[0] ?? char
      out += token
      index += token.length
      continue
    }
    if (TITLE_GREEK_CHAR.test(char)) {
      out += TITLE_GREEK_TEX.get(char) ?? char
      index += 1
      let digitsEnd = index
      while (digitsEnd < source.length && TITLE_DIGIT_CHAR.test(source[digitsEnd])) digitsEnd += 1
      if (digitsEnd > index) {
        const digits = source.slice(index, digitsEnd)
        out += digits.length > 1 ? `_{${digits}}` : `_${digits}`
        index = digitsEnd
      }
      continue
    }
    if (TITLE_LATIN_CHAR.test(char)) {
      let wordEnd = index
      while (wordEnd < source.length && TITLE_LATIN_CHAR.test(source[wordEnd])) wordEnd += 1
      const word = source.slice(index, wordEnd)
      let digitsEnd = wordEnd
      while (digitsEnd < source.length && TITLE_DIGIT_CHAR.test(source[digitsEnd])) digitsEnd += 1
      const digits = source.slice(wordEnd, digitsEnd)
      const after = source[digitsEnd] ?? ''
      // `Orb(x0)`, `sin^2`, `Orb_2(x)`: a name, not a product of variables, so
      // print it upright and keep its call parentheses as math delimiters.
      if (word.length >= 2 && (after === '(' || after === '_' || after === '^')) {
        out += `\\operatorname{${word}}`
        if (digits !== '') out += digits.length > 1 ? `_{${digits}}` : `_${digits}`
        index = digitsEnd
        continue
      }
      out += word
      if (digits !== '') {
        out += word.length === 1 ? (digits.length > 1 ? `_{${digits}}` : `_${digits}`) : digits
      }
      index = digitsEnd
      continue
    }
    if (char === '_' || char === '^') {
      const marker = char
      const cursor = index + 1
      // `x^{n+1}`: convert the group's content, keep the braces.
      if (source[cursor] === '{') {
        let depth = 0
        let end = cursor
        for (; end < source.length; end += 1) {
          if (source[end] === '{') depth += 1
          else if (source[end] === '}') {
            depth -= 1
            if (depth === 0) break
          }
        }
        if (end < source.length) {
          out += `${marker}{${titleMathToTex(source.slice(cursor + 1, end))}}`
          index = end + 1
          continue
        }
      }
      if (cursor < source.length && TITLE_GREEK_CHAR.test(source[cursor])) {
        out += marker + titleMathToTex(source[cursor])
        index = cursor + 1
        continue
      }
      const token = TITLE_SCRIPT_TOKEN.exec(source.slice(cursor))?.[0] ?? ''
      if (token !== '') {
        out += marker + (token.length > 1 ? `{${titleMathToTex(token)}}` : titleMathToTex(token))
        index = cursor + token.length
        continue
      }
      out += marker + (source[cursor] ?? '')
      index = cursor + 1
      continue
    }
    out += char
    index += 1
  }
  return out
}

/**
 * Wrap only the plain-text (non-math) pieces of a title in `$…$`.
 * @param {string} text - a title / short name.
 * @param {RegExp} pattern - global pattern selecting one bare math shape.
 * @param {(match: string) => string} [toTex] - TeX body for one match; identity by default.
 * @returns {string} the title with that token shape wrapped as inline math.
 */
function wrapTitleMathTokens(text, pattern, toTex = match => match) {
  return text.split(TITLE_MATH_SPAN).map((part, index) => {
    if (index % 2 === 1 || part === '') return part
    pattern.lastIndex = 0
    return part.replace(pattern, match => `$${toTex(match)}$`)
  }).join('')
}

/**
 * Apply a plain-text transform only outside the existing math spans.
 * @param {string} text - title text.
 * @param {(part: string) => string} transform - transform for prose parts.
 * @returns {string} the mixed text.
 */
function transformOutsideTitleMath(text, transform) {
  return text.split(TITLE_MATH_SPAN).map((part, index) => (index % 2 === 1 ? part : transform(part))).join('')
}

/**
 * Drop the OCR number stars from a title without touching existing TeX:
 * `定理 5.2** Picard…` → `定理 5.2 Picard…`. A `*` inside `$…$` (
 * `$^{*}$6.3.3`) is kept, as is a single `*` exercise number (`习题 6*`).
 * @param {string} text - a title, entry name or card title.
 * @returns {string} the title with number-attached star runs removed.
 */
function stripTitleStarsOutsideMath(text) {
  return transformOutsideTitleMath(text, stripTitleNumberStars)
}

/**
 * Normalize a title for display: clean OCR number stars, then give the bare
 * math forms the OCR source kept as plain title text real TeX (`x0` →
 * `$x_0$`, `Orb(x0)` → `$\operatorname{Orb}(x_0)$`, `δ*` → `$\delta^{*}$`).
 * Existing `$…$` / `$$…$$` / `\(…\)` / `\[…\]` spans are preserved verbatim,
 * so the function is idempotent.
 * @param {unknown} value - a title, entry name or short card name.
 * @returns {string} the normalized label.
 */
function ensureTitleMathDelimiters(value) {
  let text = typeof value === 'string' ? value : ''
  if (text === '') return ''
  text = stripTitleStarsOutsideMath(text)
  text = wrapTitleMathTokens(text, TITLE_FUNCTION_MATH, titleMathToTex)
  text = wrapTitleMathTokens(text, TITLE_SCRIPT_MATH, titleMathToTex)
  text = wrapTitleMathTokens(text, TITLE_GREEK_STAR, match => {
    const stars = '*'.repeat(match.length - 1)
    return `${TITLE_GREEK_TEX.get(match[0]) ?? match[0]}^{${stars}}`
  })
  text = wrapTitleMathTokens(text, TITLE_GREEK_MATH, titleMathToTex)
  text = wrapTitleMathTokens(text, TITLE_INDEXED_VAR, titleMathToTex)
  return text
}

/**
 * The label one 条目 prints: the book's own, plus the card's short name.
 * @param {string} label - the source label (`定理 4.1.1`).
 * @param {string} name - the card's short name, '' for none.
 * @returns {string} the label, unchanged when there is no name and the name alone
 *   when the entry has no label of its own.
 */
function labelWithName(label, name) {
  // An entry can carry no label at all (a record with no kind, number or title);
  // the name is then the whole label, with no join space in front of it.
  if (label === '') return name
  if (name === '') return label
  // A source record may already carry the name in its own title
  // (`定理 2.1 基本定理`); appending the card's copy would print it twice.
  return label.includes(name) ? label : `${label} ${name}`
}

/** The document's fixed h1; it always takes this heading slug first. */
const NOTE_TITLE = '笔记'

/** The one body line of a 待写 skeleton row: an entry the chapter has not written yet. */
const SKELETON_PLACEHOLDER = '待写'

/** The Chinese numerals one section's 习题 group label may need (一 … 九十九). */
const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/**
 * The Chinese numeral of one 1..99 ordinal (一, 十, 二十一, …).
 *
 * The 待写 习题 group row is named by its section's place in the chapter
 * (`习题一`, `习题二`), the same way a produced exercise page is named. Values
 * outside 1..99 are not ordinals this page produces, so they print as-is.
 * @param {unknown} value - the ordinal.
 * @returns {string} the numeral, or the value itself for an unusable one.
 */
function chineseNumberOf(value) {
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number) || number < 1) return textOf(value)
  // A chapter with more than 99 sections is not a shape this label serves;
  // printing the digits is still better than losing the ordinal entirely.
  if (number > 99) return String(number)
  if (number < 10) return CN_DIGITS[number]
  const tens = Math.trunc(number / 10)
  const ones = number % 10
  return `${tens === 1 ? '' : CN_DIGITS[tens]}十${ones === 0 ? '' : CN_DIGITS[ones]}`
}

/**
 * One rendered callout, as `html-render.js` needs it.
 *
 * The unit is the rendered callout, not the stored block: a card with several
 * blocks renders several callouts, and a block with nothing to show renders
 * none. `block` names the stored block a callout renders — the hide/restore
 * button the page draws for it — and is `''` when the callout merges no block
 * (the skeleton row's statement excerpt) or several (a row built from more than
 * one guide card, where hiding one block would dim text it does not own).
 * `hidden` is that block's state in the notebook, `link` the artifact stem an
 * exercise card opens.
 * @typedef {object} CalloutDescriptor
 * @property {string} address - the P4 address the callout belongs to, or ''.
 * @property {boolean} anchorId - whether this callout owns `id="addr-…"`.
 * @property {string} block - the stored block it renders, or '' when it merges none/several.
 * @property {boolean} hidden - whether that block is hidden in the notebook.
 * @property {string} link - the artifact stem an exercise card opens, or ''.
 * @property {'walk' | 'check'} [answer] - the answer block this callout renders
 *   (`walk` = 按例子的证明, `check` = 检验理解); missing on every other callout,
 *   whose shape stays exactly as it was.
 * @property {boolean} [skeleton] - a 待写 placeholder row of a chapter whose
 *   entry has no note content; `html-render.js` draws it quieter and without actions.
 * @property {{ answers: number[], submitted: boolean }} [quiz] - the reader's
 *   answers on a `check` block (2026-12-14, 片 E); present only on a quiz
 *   callout, whose block carries them.
 * @property {{ blocks: string[], hidden: boolean, label: string, key: string }} [exampleGroup] -
 *   the run of consecutive example 条目 this row belongs to (2026-12-14, 片 I):
 *   every block the run renders, whether all of them are hidden, the run's
 *   printed group label (`例 1–3 · 第 1–2 页`) and a key shared by the whole run —
 *   its first block id, or its first address when it names no block
 *   (2026-12-14, 片 II). Shared by every member of the run; missing on every
 *   card outside one.
 * @property {'first' | 'mid' | 'last' | 'only'} [exampleGroupPos] - where this
 *   row sits in its example run; `only` for a run of one.
 * @property {string[]} [exercises] - the exercise addresses this row's 习题
 *   circle asks for (2026-12-14): the section's run, or the covered problems of
 *   the product the row opens. Present only on an exercise group row; the page
 *   turns it into the request's scope instead of 「本章习题」.
 * @property {string} [label] - the row's own short name (`习题一`), present only
 *   on an exercise group row: the circle quotes it as the product's 习题 number
 *   and as the button's label.
 * @property {string} [figure] - the companion illustration id, present only on a
 *   `figure` callout whose block text carries a valid `![…](<id>.svg)` image
 *   reference (2026-12-15): the page makes the figure card open the illustration
 *   panel at this id. Every other callout keeps its exact old shape.
 */

/**
 * Where one projection records what it rendered.
 *
 * `callouts` is one descriptor per rendered top-level callout, in render order
 * (the list `html-render.js` consumes); `toc` is the main-line index candidates
 * in document order, before their heading slugs are assigned; `rendered` is
 * every known source address that produced at least one callout, which is what
 * leaves the rest of a section's addresses to the invisible anchors.
 * @typedef {{ callouts: CalloutDescriptor[],
 *   toc: Array<{ kind: 'section' | 'card' | 'unsorted', label?: string, anchor?: string,
 *     link?: string, address?: string, placeholder?: boolean }>,
 *   rendered: Set<string> }} ProjectionOutput
 */

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for an object that is not null and not an array.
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
 * A trimmed string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the trimmed string.
 */
function trimOf(value) {
  return textOf(value).trim()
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

/**
 * A page used for sorting: known pages first, unknown pages last.
 * @param {unknown} value - candidate.
 * @returns {number} the sort key.
 */
function pageKey(value) {
  const page = pageOf(value)
  return page === 0 ? Number.POSITIVE_INFINITY : page
}

/**
 * A section's `order`, or its array index when the field is unusable.
 * @param {object} section - a source section.
 * @param {number} fallback - array index.
 * @returns {number} the order.
 */
function sectionOrder(section, fallback) {
  const order = Number(section.order)
  return Number.isFinite(order) && order >= 0 ? Math.trunc(order) : fallback
}

/**
 * Compare two strings by code unit, never by locale.
 * @param {string} left - first string.
 * @param {string} right - second string.
 * @returns {number} -1, 0 or 1.
 */
function compareText(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/* --------------------------------------------------- the document language -- */

/**
 * The chapter's language, judged from the titles and the first statement — the
 * Host's minimal mirror of `client/shared/text-lang.js` (the Host cannot import
 * a browser module). The words of the note page belong to the document, not to
 * the UI locale: an English textbook must print `Theorem 9` under a Chinese UI.
 */
const HAN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu

/** Latin letters; digits, punctuation and symbols carry no language. */
const LATIN = /[A-Za-z]/gu

/** Math, blanked before measuring: a formula is notation, not prose. */
const MATH = /\$\$[\s\S]*?\$\$|\$[^$\r\n]*?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\[A-Za-z]+/gu

/** Above this Han share a chapter reads as Chinese; at or below, English. */
const HAN_SHARE = 0.15

/**
 * The source kinds whose printed label is a theorem-family word, and the word
 * each kind starts with in the two languages. The Chinese column mirrors
 * `note-cards.js` (`THEOREM_LABELS`); the English one is what the note page
 * prints instead when the chapter itself is written in English.
 */
const THEOREM_LABEL_ZH = new Map([
  ['thm', '定理'],
  ['lem', '引理'],
  ['cor', '推论'],
  ['prop', '命题'],
  ['ax', '公理'],
  ['def', '定义'],
  ['ex', '例'],
  ['exr', '习题'],
])

/** The English label of each theorem-family kind. */
const THEOREM_LABEL_EN = new Map([
  ['thm', 'Theorem'],
  ['lem', 'Lemma'],
  ['cor', 'Corollary'],
  ['prop', 'Proposition'],
  ['ax', 'Axiom'],
  ['def', 'Definition'],
  ['ex', 'Example'],
  ['exr', 'Exercises'],
])

/**
 * The text with its math spans blanked out.
 * @param {unknown} value - any value.
 * @returns {string} the prose, '' for a non-string.
 */
function proseOf(value) {
  return typeof value === 'string' && value !== '' ? value.replace(MATH, ' ') : ''
}

/**
 * How many matches a text holds.
 * @param {string} text - the prose.
 * @param {RegExp} pattern - a global pattern.
 * @returns {number} the count.
 */
function countOf(text, pattern) {
  const found = text.match(pattern)
  return found === null ? 0 : found.length
}

/**
 * The language of one sample, from the share of Han characters among its
 * letters. Pooling the parts keeps a long English title from outvoting a short
 * Chinese one by accident.
 * @param {unknown[]} samples - the texts to judge together.
 * @returns {'zh' | 'en' | ''} the language; '' when the sample holds no letters.
 */
function textLangOf(samples) {
  let han = 0
  let latin = 0
  for (const sample of samples) {
    const prose = proseOf(sample)
    han += countOf(prose, HAN)
    latin += countOf(prose, LATIN)
  }
  const total = han + latin
  if (total === 0) return ''
  return han / total > HAN_SHARE ? 'zh' : 'en'
}

/**
 * The chapter's own language, from its derived source record.
 *
 * The sample is every section and theorem title plus the first statement that
 * has text — the same evidence `client/shared/text-lang.js` uses, so the Host's
 * note page and the browser's address chip agree. A chapter without a source,
 * or whose titles are numbers only, answers '' and keeps the Chinese labels.
 * @param {object | null} source - a `ChapterSource` record (or anything).
 * @returns {'zh' | 'en' | ''} the language; '' when the sample holds no letters.
 */
export function noteDocumentLang(source) {
  const record = isRecord(source) ? source : {}
  const samples = []
  for (const section of Array.isArray(record.sections) ? record.sections : []) {
    if (isRecord(section)) samples.push(trimOf(section.title))
  }
  const theorems = (Array.isArray(record.theorems) ? record.theorems : []).filter(isRecord)
  for (const theorem of theorems) samples.push(trimOf(theorem.title))
  const first = theorems.find(theorem => trimOf(theorem.statement) !== '')
  if (first !== undefined) samples.push(trimOf(first.statement))
  return textLangOf(samples)
}

/**
 * One source entry's printed title in the chapter's own language.
 *
 * Only a theorem-family title starts with a kind word (`定理 2.1 …`); the
 * stored title is left exactly as it is for Chinese, for an unknown language,
 * and for every non-theorem entry (a section's `§…`, a proof, a figure).
 * @param {{ title?: unknown, record?: unknown }} entry - a `buildNoteIndex` entry.
 * @param {string} lang - the document language.
 * @returns {string} the printed title.
 */
function localizedTitleOf(entry, lang) {
  const title = textOf(isRecord(entry) ? entry.title : '')
  if (lang !== 'en' || title === '') return title
  const record = /** @type {Record<string, unknown>} */ (
    isRecord(entry) && isRecord(entry.record) ? entry.record : {}
  )
  const kind = trimOf(record.kind)
  const zh = THEOREM_LABEL_ZH.get(kind)
  const en = THEOREM_LABEL_EN.get(kind)
  if (zh === undefined || en === undefined || !title.startsWith(zh)) return title
  return `${en}${title.slice(zh.length)}`
}

/**
 * Rewrite a fresh index's theorem-family titles into the document's language.
 * The index is built per projection call and never shared, so this cannot leak
 * into a stored notebook or a validation set.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {string} lang - the document language.
 * @returns {void}
 */
function localizeIndexTitles(index, lang) {
  if (lang !== 'en') return
  for (const entry of index.byAddress.values()) {
    if (!isRecord(entry)) continue
    entry.title = localizedTitleOf(entry, lang)
  }
}

/**
 * The requested view; anything that is not `polished` means `full`.
 * @param {{ view?: string } | string | null} [options] - caller options.
 * @returns {'full' | 'polished'} the view.
 */
function viewOf(options) {
  if (options === null || options === undefined) return 'full'
  const value = typeof options === 'string'
    ? options
    : (isRecord(options) ? textOf(options.view) : '')
  return value === 'polished' ? 'polished' : 'full'
}

/**
 * The cards of a notebook, defensively read.
 * @param {unknown} notebook - any notebook-shaped value.
 * @returns {object[]} the cards.
 */
function cardsOf(notebook) {
  const record = /** @type {{ cards?: unknown }} */ (notebook)
  return isRecord(notebook) && Array.isArray(record.cards) ? record.cards : []
}

/**
 * Whether a card is pruned (hidden or tombstoned).
 * @param {object} card - a notebook card.
 * @returns {boolean} true when the full view marks it 已剪枝.
 */
function isPruned(card) {
  return card.hidden === true || card.deletedAt != null
}

/**
 * The body line that opens a new paragraph inside a callout.
 *
 * The renderer prints a paragraph's soft breaks as spaces, so consecutive `>`
 * lines would run together on the page; an empty `>` line splits them into two
 * paragraphs without closing the blockquote, which keeps the card one callout.
 */
const PARAGRAPH_BREAK = ''

/* ------------------- bare math in generated note prose (2026-12-16/21) -- */
// A qa block is written by the 答疑 prompt's `pdfdesk-card` fence and loaded
// verbatim into the notebook. The answer prose is Markdown with `$…$` math, but
// the short summary in the fence's `fields` is JSON and the model has been seen
// to drop the delimiters there (the visible answer has `$f=O(g)$（$x\in X$）`,
// the card's `answer` has `f=O(g)（x∈X）`). The renderer is not at fault: it only
// turns `$…$` into KaTeX, so undelimited fields print as plain text. The prompt
// asks for `$…$` in every field; this display-layer repair also fixes cards
// already stored that way and any future slip, without rewriting the notebook.
// The same repair covers quoted guide-card text (OCR definitions often leave
// f(x), X and B bare) and model-written guide-card fields.
//
// The repair is deliberately conservative. It protects existing `$…$` /
// `$$…$$` / `\(…\)` / `\[…\]`, code, links and HTML-like text, and wraps only
// unambiguous runs: a single Latin/Greek variable, a run with a math operator,
// Unicode symbol, factorial or TeX command, a function product (`n ln n`) or a
// short function-like group. Bare ASCII notation is translated before KaTeX
// sees it: `ln` → `\ln`, `x^(-n)` → `x^{-n}`, `n！`/`0!,1!` → factorials.
// Plain prose, dates, addresses, URLs and HTML-like strings stay text; `<`/`>`
// are still escaped by the Markdown renderer (`html: false`).

/** Greek letters that may appear bare inside a qa field. */
const QA_GREEK = '\\p{Script=Greek}'

/** Unicode math symbols that make a run unmistakably a formula. */
const QA_MATH_SYMBOLS = '∈∉∋⊂⊆⊃⊇∪∩∀∃⇒⇔→←↔↦±×÷∂∇∝∴∵∠⊥∥⊙⊗⊕∑∏∐∫∮√∞≤≥≠≈≃≅∼≡≪≫≺≻−'

/** Superscript/subscript characters (an `x²` or `aₙ` is math, not prose). */
const QA_SCRIPT_CHARS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'

/**
 * Characters a candidate math run may contain. CJK text and full-width
 * punctuation are deliberately absent, so a run stops at the prose around it.
 */
const QA_MATH_RUN = new RegExp(
  `^[A-Za-z0-9${QA_GREEK}${QA_MATH_SYMBOLS}${QA_SCRIPT_CHARS}\\s()\\[\\]{},.;:+\\-/=<>|!?'^_%\\\\！]+$`,
  'u',
)

/** Familiar function words that may sit inside a formula and their TeX names. */
const QA_TEX_FUNCTIONS = Object.freeze({
  arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
  sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
  log: 'log', ln: 'ln', lg: 'lg', exp: 'exp', lim: 'lim',
  max: 'max', min: 'min', sup: 'sup', inf: 'inf',
  det: 'det', dim: 'dim', ker: 'ker', deg: 'deg', gcd: 'gcd', lcm: 'lcm', arg: 'arg',
  mod: 'bmod', rank: 'operatorname{rank}', trace: 'operatorname{trace}',
  sgn: 'operatorname{sgn}', sign: 'operatorname{sgn}', abs: 'operatorname{abs}',
  const: 'operatorname{const}', forall: 'operatorname{forall}', exists: 'operatorname{exists}',
})
const QA_TEX_FUNCTION_NAMES = Object.keys(QA_TEX_FUNCTIONS).sort((left, right) => right.length - left.length).join('|')
const QA_TEX_FUNCTION_RE = new RegExp(`(^|[^\\\\A-Za-z{])(${QA_TEX_FUNCTION_NAMES})(?![A-Za-z])`, 'gu')

/**
 * Whether one trimmed run is unambiguous enough to wrap as inline math.
 * @param {string} core - the candidate run, without surrounding prose punctuation.
 * @returns {boolean} true when it looks like a formula.
 */
function looksLikeBareQaMath(core) {
  if (core === '') return false
  if (/<\/?[A-Za-z][^<>]*>/u.test(core) || core.includes('://')) return false
  // Any multi-letter word that is not a familiar math function marks English
  // prose (`PDF`, `well-known`, `https`), which must never be wrapped.
  const plain = core.replace(/\\[A-Za-z]+/gu, ' ')
  for (const word of plain.match(/[A-Za-z]{3,}/gu) ?? []) {
    if (QA_TEX_FUNCTIONS[word.toLowerCase()] === undefined) return false
  }
  const hasLetter = new RegExp(`[A-Za-z${QA_GREEK}]`, 'u').test(core)
  const hasGreek = new RegExp(QA_GREEK, 'u').test(core)
  const hasCommand = /\\[A-Za-z]+/u.test(core)
  const hasScript = new RegExp(`[${QA_SCRIPT_CHARS}]`, 'u').test(core)
  const hasOperator = /[=<>^_∈∉∋⊂⊆⊃⊇∪∩∀∃⇒⇔→←↔↦±×÷∂∇∝∴∵∠⊥∥⊙⊗⊕∑∏∐∫∮√∞≤≥≠≈≃≅∼≡≪≫≺≻−+]/u.test(core)
  const hasGroup = /\([^()]*\)|\[[^\[\]]*\]/u.test(core)
  const hasSlash = /[A-Za-z0-9)\]}]\s*\/\s*[A-Za-z0-9(\[{]/u.test(core)
  const hasFactorial = /[A-Za-z0-9)\]}\u0370-\u03ff][!！]/u.test(core)
  const plainWords = plain.match(/[A-Za-z]+/gu) ?? []
  const hasFunction = plainWords.some(word => word.length >= 2 && QA_TEX_FUNCTIONS[word.toLowerCase()] !== undefined)
  // `X`, `f`, `α`: an isolated variable is the most common bare formula in a
  // Chinese summary. Multi-letter all-caps words (`PDF`) have already failed
  // the word check above and never reach this branch.
  const isVariable = /^[A-Za-z'′]+$/u.test(core)
    && core.replace(/['′]+$/u, '').length === 1
  const isGreek = new RegExp(`^${QA_GREEK}+['′]*$`, 'u').test(core)
    && [...core.replace(/['′]+$/u, '')].length === 1
  if (isVariable || isGreek) return true
  if (hasCommand || hasGreek || hasScript) return true
  if (hasLetter && (hasOperator || hasGroup || hasSlash || hasFactorial)) return true
  // `n ln n`, `sin x`: a familiar function beside another operand is a formula
  // even without an equals sign or brackets. A lone English word is not.
  if (hasLetter && hasFunction && plainWords.length >= 2) return true
  // A digit-only run still needs a real relation/script/factorial; plain
  // numbers, dates (`2026-12-16`) and section addresses (`s-1.1`) stay untouched.
  if (!hasLetter) return /[0-9]/u.test(core) && (hasFactorial || /[=<>≤≥≠≈∈^_]|\\[A-Za-z]+/u.test(core))
  return false
}

/**
 * Plain-text math notation → the TeX the author meant. Bare prose often has
 * `x^(-n)`, `ln(n!)` or `0!,1!`; wrapping those literally gives italic
 * letters and a stray parenthesised superscript. Only the notation inside a
 * run already judged to be math is rewritten here.
 * @param {string} core - one bare math run.
 * @returns {string} TeX without outer delimiters.
 */
function plainMathToTex(core) {
  return core
    .replace(/！/gu, '!')
    .replace(/\^\(([^()]*)\)/gu, '^{$1}')
    .replace(/_\(([^()]*)\)/gu, '_{$1}')
    .replace(QA_TEX_FUNCTION_RE, (all, before, name) => `${before}\\${QA_TEX_FUNCTIONS[name]}`)
}

/**
 * Split a bare run at top-level commas, keeping each piece's spacing.
 * `0!,1!,2!` becomes three formulas; commas inside `(x, y)` stay in one.
 * @param {string} core - candidate run.
 * @returns {string[] | null} pieces, or null when there is no top-level comma.
 */
function splitMathCommas(core) {
  const pieces = []
  let depth = 0
  let start = 0
  for (let index = 0; index < core.length; index += 1) {
    const char = core[index]
    if (char === '(' || char === '[' || char === '{') depth += 1
    else if (char === ')' || char === ']' || char === '}') depth = Math.max(0, depth - 1)
    else if (char === ',' && depth === 0) {
      pieces.push(core.slice(start, index))
      start = index + 1
    }
  }
  if (pieces.length === 0) return null
  pieces.push(core.slice(start))
  return pieces
}

/**
 * Wrap one already-trimmed math candidate, or return null if it is prose.
 * @param {string} core - candidate without outer punctuation.
 * @returns {string | null} Markdown/TeX or null.
 */
function wrapBareMathCandidate(core) {
  const pieces = splitMathCommas(core)
  if (pieces !== null) {
    const wrapped = []
    let math = true
    for (const piece of pieces) {
      const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(piece)
      const value = match === null ? piece.trim() : match[2]
      if (value === '' || !looksLikeBareQaMath(value)) {
        math = false
        break
      }
      wrapped.push(`${match[1]}$${plainMathToTex(value)}$${match[3]}`)
    }
    if (math && wrapped.length > 0) return wrapped.join(',')
  }
  return looksLikeBareQaMath(core) ? `$${plainMathToTex(core)}$` : null
}

/**
 * One line of a qa field with its unambiguous bare math runs wrapped in `$…$`.
 *
 * Whitespace and sentence punctuation stay outside the span; an unmatched
 * outer bracket stays outside too, while `f(x)` keeps its balanced pair.
 * @param {string} line - one line of a field.
 * @returns {string} the line with inline math delimiters where needed.
 */
function wrapBareQaMathLine(line) {
  let out = ''
  let candidate = ''
  const flush = () => {
    if (candidate === '') return
    let lead = /^\s*/u.exec(candidate)[0]
    let tail = /\s*$/u.exec(candidate)[0]
    let core = candidate.slice(lead.length, candidate.length - tail.length)
    if (core === '') {
      out += candidate
      candidate = ''
      return
    }
    // ASCII sentence punctuation glued to the previous prose word is not part
    // of a following formula (`, B 是…`): keep it with the surrounding prose.
    while (core.length > 0 && '.,;:!?'.includes(core[0])) {
      lead += core[0]
      core = core.slice(1)
      while (core.length > 0 && /\s/u.test(core[0])) {
        lead += core[0]
        core = core.slice(1)
      }
    }
    if (core === '') {
      out += lead + tail
      candidate = ''
      return
    }
    // Sentence punctuation comes off the run; a factorial `!` attached to an
    // operand stays inside the formula (`n!`, `(n-1)!`, fullwidth `n！`).
    let punctuation = ''
    while (core.length > 0 && '.,;:!?'.includes(core[core.length - 1])) {
      const last = core[core.length - 1]
      if (last === '!' && /[A-Za-z0-9)\]}\u0370-\u03ff!]/u.test(core[core.length - 2] ?? '')) break
      punctuation = last + punctuation
      core = core.slice(0, -1)
    }
    if (punctuation !== '') {
      tail = punctuation + tail
      core = core.trimEnd()
    }
    while (core.startsWith('(') && (core.match(/\(/gu) ?? []).length > (core.match(/\)/gu) ?? []).length) {
      lead += '('
      core = core.slice(1).trimStart()
    }
    while (core.endsWith(')') && (core.match(/\)/gu) ?? []).length > (core.match(/\(/gu) ?? []).length) {
      tail = ')' + tail
      core = core.slice(0, -1).trimEnd()
    }
    while (core.startsWith('[') && (core.match(/\[/gu) ?? []).length > (core.match(/\]/gu) ?? []).length) {
      lead += '['
      core = core.slice(1).trimStart()
    }
    while (core.endsWith(']') && (core.match(/\]/gu) ?? []).length > (core.match(/\[/gu) ?? []).length) {
      tail = ']' + tail
      core = core.slice(0, -1).trimEnd()
    }
    if (core.startsWith("'") && !core.endsWith("'")) {
      lead += "'"
      core = core.slice(1)
    }
    // `_x_` / `__f(x)__` are Markdown emphasis, not subscripts. Keep the
    // underscore markers outside the span so the inner formula is not read as
    // a TeX double subscript (which would paint a KaTeX error).
    const emphasis = /^(_+)([^_]+)\1$/u.exec(core)
    if (emphasis !== null && emphasis[2].trim() !== '') {
      lead += emphasis[1]
      tail = `${emphasis[1]}${tail}`
      core = emphasis[2].trim()
    }
    const wrapped = wrapBareMathCandidate(core)
    out += wrapped === null ? candidate : `${lead}${wrapped}${tail}`
    candidate = ''
  }
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (!QA_MATH_RUN.test(char)) {
      flush()
      out += char
      continue
    }
    // A period followed by a space ends an abbreviation/sentence (`e.g. x`);
    // it must not glue two prose fragments into one candidate formula.
    if (char === '.' && /\s/u.test(line[index + 1] ?? '')) {
      flush()
      out += char
      continue
    }
    candidate += char
  }
  flush()
  return out
}

/**
 * Wrap bare math in one line while leaving already-authored math, code spans,
 * links and HTML-like text byte-for-byte intact.
 * @param {string} line - one line of note prose.
 * @returns {{ text: string, continuing: string | null }} processed line and
 *   the delimiter that must close on a later line (`$$` / `\\]`), if any.
 */
function wrapBareNoteMathLine(line) {
  let out = ''
  let plain = ''
  const flush = () => {
    if (plain === '') return
    out += wrapBareQaMathLine(plain)
    plain = ''
  }
  for (let index = 0; index < line.length;) {
    const char = line[index]
    if (char === '`') {
      let ticks = 1
      while (line[index + ticks] === '`') ticks += 1
      const marker = '`'.repeat(ticks)
      const close = line.indexOf(marker, index + ticks)
      if (close >= 0) {
        flush()
        out += line.slice(index, close + ticks)
        index = close + ticks
        continue
      }
    }
    if (char === '$' && line[index + 1] === '$') {
      flush()
      const close = line.indexOf('$$', index + 2)
      if (close >= 0) {
        out += line.slice(index, close + 2)
        index = close + 2
        continue
      }
      out += line.slice(index)
      return { text: out, continuing: '$$' }
    }
    if (char === '$') {
      let close = -1
      for (let next = index + 1; next < line.length; next += 1) {
        if (line[next] === '$' && line[next - 1] !== '\\') { close = next; break }
      }
      if (close >= 0) {
        flush()
        out += line.slice(index, close + 1)
        index = close + 1
        continue
      }
      // An unmatched dollar is prose/TeX noise, not a safe place to inject a
      // second delimiter into the rest of the line.
      flush()
      out += line.slice(index)
      return { text: out, continuing: null }
    }
    if (char === '\\' && (line[index + 1] === '[' || line[index + 1] === '(')) {
      const opener = line.slice(index, index + 2)
      const closer = opener === '\\[' ? '\\]' : '\\)'
      const close = line.indexOf(closer, index + 2)
      flush()
      if (close >= 0) {
        out += line.slice(index, close + 2)
        index = close + 2
        continue
      }
      out += line.slice(index)
      return { text: out, continuing: opener === '\\[' ? '\\]' : null }
    }
    if (char === '<') {
      const tag = /^<\/?[A-Za-z][^<>]*>/u.exec(line.slice(index))
      if (tag !== null) {
        flush()
        out += tag[0]
        index += tag[0].length
        continue
      }
    }
    plain += char
    index += 1
  }
  flush()
  return { text: out, continuing: null }
}

/**
 * Wrap unambiguous bare math in generated note prose as inline `$…$` Markdown.
 *
 * The stored notebook/source is never rewritten. Existing `$…$` / `$$…$$`,
 * `\(…\)` / `\[…\]`, inline/fenced code, HTML-like text and Markdown links are
 * left alone; only the prose around them is scanned. A second pass is a no-op
 * because each inserted span is recognised as existing math. Bare LaTeX
 * environments (including multi-line ones without delimiters) are preserved
 * whole for `html-render.js` to wrap once as display math rather than broken
 * into per-line commands.
 * @param {unknown} value - one generated field or quoted body.
 * @returns {unknown} the text with safe delimiters added (non-strings pass through).
 */
export function wrapBareQaMath(value) {
  if (typeof value !== 'string' || value === '') return value
  const rows = value.split('\n')
  const out = []
  let fence = null
  let closing = null
  let environment = null
  for (const line of rows) {
    if (fence !== null) {
      out.push(line)
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line)
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) fence = null
      continue
    }
    if (closing !== null) {
      out.push(line)
      if (line.includes(closing)) closing = null
      continue
    }
    if (environment !== null) {
      out.push(line)
      if (line.includes(`\\end{${environment}}`)) environment = null
      continue
    }
    const openFence = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (openFence !== null) {
      fence = { char: openFence[1][0], length: openFence[1].length }
      out.push(line)
      continue
    }
    const openEnvironment = /^ {0,3}\\begin\{([A-Za-z*]+)\}/u.exec(line)
    if (openEnvironment !== null) {
      out.push(line)
      if (!line.includes(`\\end{${openEnvironment[1]}}`)) environment = openEnvironment[1]
      continue
    }
    const processed = wrapBareNoteMathLine(line)
    out.push(processed.text)
    closing = processed.continuing
  }
  return out.join('\n')
}

/**
 * Append one labelled field to a callout body as its own paragraph.
 *
 * The field's own line breaks stay inside that paragraph; only the field as a
 * whole is separated from what precedes it, so an entry reads as one paragraph
 * per field instead of one run-on line.
 * @param {string[]} lines - body lines.
 * @param {string} label - printed label.
 * @param {unknown} value - field value.
 * @returns {void}
 */
function pushField(lines, label, value) {
  if (typeof value !== 'string' || value.trim() === '') return
  const rows = value.split(/\r?\n/u)
  if (lines.length > 0) lines.push(PARAGRAPH_BREAK)
  lines.push(`**${label}**：${rows[0]}`)
  for (let index = 1; index < rows.length; index += 1) lines.push(rows[index])
}

/**
 * Append plain block text as its own paragraph, keeping its line breaks.
 * @param {string[]} lines - body lines.
 * @param {unknown} value - block text.
 * @returns {void}
 */
function pushText(lines, value) {
  if (typeof value !== 'string' || value.trim() === '') return
  const rows = value.split(/\r?\n/u)
  while (rows.length > 1 && rows[rows.length - 1].trim() === '') rows.pop()
  if (lines.length > 0) lines.push(PARAGRAPH_BREAK)
  for (const row of rows) lines.push(row)
}

/** End of a source sentence/paragraph in a definition statement. */
const DEFINITION_PARAGRAPH_END = /[。．.！!？?；;：:][”’"'）)\]】]?\s*$/u

/**
 * How much definition prose one paragraph should gather before a source line
 * boundary becomes a paragraph break. Source statements break at every text
 * line (often one short sentence); turning every one of those into its own
 * paragraph makes a long definition look chopped up. Gathering short adjacent
 * sentences into one paragraph keeps the book's prose grouping readable while
 * still splitting the long blocks that used to run as a single wall of text.
 */
const DEFINITION_PARAGRAPH_TARGET = 170

/**
 * Append a definition's authoritative text with its source paragraphs intact.
 *
 * Source statements separate paragraphs with one newline (and use further
 * newlines inside `$$…$$` / `\\[…\\]` display math, or inside a sentence split
 * around that math). A quoted callout needs an empty quoted line between
 * paragraphs, otherwise Markdown renders every source line as one run-on
 * paragraph (the T-30 repair regression the reader saw on `def-s1-n1`). A new
 * paragraph starts only after a terminal punctuation line outside display math;
 * lines inside display math, and the line that continues a sentence after it,
 * stay in the same paragraph. Authored blank lines and list-like lines keep
 * their own paragraph boundaries.
 * @param {string[]} lines - body lines.
 * @param {unknown} value - the definition's quoted text.
 * @returns {void}
 */
function pushDefinitionText(lines, value) {
  if (typeof value !== 'string' || value.trim() === '') return
  const rows = value.replace(/\r\n?/gu, '\n').split('\n')
  while (rows.length > 1 && rows[rows.length - 1].trim() === '') rows.pop()
  if (lines.length > 0) lines.push(PARAGRAPH_BREAK)
  let hasParagraph = false
  let previousEnded = false
  let afterDisplay = false
  let display = false
  let length = 0
  for (const raw of rows) {
    const row = raw.trimEnd()
    const trimmed = row.trim()
    if (trimmed === '') {
      if (hasParagraph) lines.push(PARAGRAPH_BREAK)
      hasParagraph = false
      previousEnded = false
      afterDisplay = false
      display = false
      length = 0
      continue
    }
    const startsDisplay = /^\$\$/u.test(trimmed) || /^\\\[/u.test(trimmed) || /^\\begin\{/u.test(trimmed)
    const endsDisplay = /\$\$$/u.test(trimmed) || /\\\]$/u.test(trimmed) || /\\end\{[^}]+\}$/u.test(trimmed)
    const displayRow = display || startsDisplay
    if (!displayRow && hasParagraph && previousEnded && !afterDisplay
      && length >= DEFINITION_PARAGRAPH_TARGET) {
      lines.push(PARAGRAPH_BREAK)
      length = 0
    }
    lines.push(row)
    hasParagraph = true
    length += row.length
    if (displayRow) {
      if (startsDisplay && !endsDisplay) display = true
      else if (display && endsDisplay) display = false
      else if (startsDisplay && endsDisplay) display = false
      afterDisplay = !display
    } else {
      afterDisplay = false
      previousEnded = DEFINITION_PARAGRAPH_END.test(row)
    }
  }
}

/**
 * The body lines one block renders, or null when it has nothing to show.
 * Only the fixed mapping of §2.3 is rendered: a guide card shows its four
 * fields, a Q&A shows its four fields, and the text-shaped blocks show text.
 * @param {unknown} block - a stored block.
 * @returns {string[] | null} the body lines, or null.
 */
function blockLines(block) {
  if (!isRecord(block)) return null
  const record = /** @type {Record<string, unknown>} */ (block)
  const type = textOf(record.type)
  if (!BLOCK_TYPES.has(type)) return null
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  const lines = []
  const mapping = FIELD_LABELS.get(type)
  // A guide card that quotes the book carries its whole body in `text` (2026-12-13:
  // 定理/定义只抄原文). The model's old field rows must not print under the quote,
  // and a card with no text keeps them, so every card written before still reads.
  if (mapping !== undefined && !(type === 'guide-card' && hasBlockText(block))) {
    for (const [key, label] of mapping) {
      // A qa field arrives from the model's JSON fence and is printed as
      // Markdown; repair bare math there (2026-12-16) without touching the
      // stored notebook. Guide-card fields already follow their own prompt.
      const value = type === 'qa' || type === 'guide-card' ? wrapBareQaMath(fields[key]) : fields[key]
      pushField(lines, label, value)
    }
  }
  // 2026-12-14 (片 E): a `check` block's text is one quiz fence, and the fence
  // is what the page's renderer parses; it is printed verbatim. A block without
  // a fence — every check block written before the quiz existed — keeps
  // rendering its plain text, so old data reads exactly as it did.
  // 2026-12-14 (片 H): a `walk` block carries its steps in a ```pdfdesk-walk
  // fence the same way, and a walk written before the fence keeps its paragraphs.
  const fence = type === 'check' ? quizFenceOf(block) : type === 'walk' ? walkFenceOf(block) : ''
  // A chapter-level guide card reaches this renderer directly (without
  // entryCallouts' quoted-guide path), so the transport label must be removed
  // here too. The helper is idempotent; ordinary bodies are untouched.
  const guideText = type === 'guide-card' && fence === ''
    ? wrapBareQaMath(stripGuideTextLabel(record.text))
    : record.text
  pushText(lines, fence === '' ? guideText : fence)
  return lines.length === 0 ? null : lines
}

/**
 * The quiz fence a `check` block's text carries, or '' when it has none.
 *
 * The whole fence is returned (surrounding blank space trimmed), never its
 * parsed body: the renderer owns the JSON, and the projection only has to keep
 * it in one piece inside the callout.
 * @param {unknown} block - a stored block.
 * @returns {string} the fence, or ''.
 */
function quizFenceOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'check') return ''
  const text = /** @type {{ text?: unknown }} */ (block).text
  if (typeof text !== 'string') return ''
  const match = QUIZ_FENCE.exec(text)
  if (match !== null) return match[0].trim()
  // 2026-12-14: the task's answer cleaner peels one outer fence off the model's
  // output, so a stored answer may be the bare JSON object rather than a
  // ```pdfdesk-quiz fence. Wrap it back so the renderer keeps one input shape;
  // anything that is not a quiz object stays prose.
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return ''
  try {
    const parsed = JSON.parse(trimmed)
    if (!isRecord(parsed) || !Array.isArray(parsed.questions) || parsed.questions.length === 0) return ''
    return ['```pdfdesk-quiz', trimmed, '```'].join('\n')
  } catch {
    return ''
  }
}

/**
 * The walk fence a `walk` block's text carries, or '' when it has none
 * (2026-12-14, 片 H).
 *
 * The text of a walk answer is one ```` ```pdfdesk-walk ```` JSON fence — the 3–5
 * steps of 按例子的证明 — and the fence itself is what the note page's renderer
 * parses. The whole fence is returned (surrounding blank space trimmed), never
 * its parsed body: the renderer owns the JSON, and the projection only has to
 * keep it in one piece inside the callout. A walk written before the fence has
 * no `steps` array and keeps printing its plain text.
 * @param {unknown} block - a stored block.
 * @returns {string} the fence, or ''.
 */
function walkFenceOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'walk') return ''
  const text = /** @type {{ text?: unknown }} */ (block).text
  if (typeof text !== 'string') return ''
  const match = WALK_FENCE.exec(text)
  if (match !== null) return match[0].trim()
  // Like the quiz above, the task's answer cleaner may peel one outer fence off
  // the model's output, so a stored walk may be the bare JSON object. Wrap it
  // back so the renderer keeps one input shape; anything else stays prose.
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return ''
  try {
    const parsed = JSON.parse(trimmed)
    if (!isRecord(parsed) || !Array.isArray(parsed.steps) || parsed.steps.length === 0) return ''
    return ['```pdfdesk-walk', trimmed, '```'].join('\n')
  } catch {
    return ''
  }
}

/**
 * Whether a block carries its own prose text.
 * @param {unknown} block - a stored block.
 * @returns {boolean} true when `text` has visible content.
 */
function hasBlockText(block) {
  if (!isRecord(block)) return false
  const text = /** @type {{ text?: unknown }} */ (block).text
  return typeof text === 'string' && text.trim() !== ''
}

/**
 * The short name a guide card gives its 条目 (2026-12-13: 目录里写「定理 4.1.1 素域」).
 *
 * The name is one line of at most {@link CARD_NAME_LIMIT} characters — a TOC entry
 * has to stay one line — and a card without one (every card written before this
 * field existed) contributes nothing, so the label stays the book's own.
 * @param {unknown} block - a stored block.
 * @returns {string} the name, or '' when the card has none.
 */
function cardNameOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'guide-card') return ''
  const record = /** @type {Record<string, unknown>} */ (block)
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  const name = oneLine(fields.name)
  const kept = name.length <= CARD_NAME_LIMIT ? name : name.slice(0, CARD_NAME_LIMIT).trim()
  return ensureTitleMathDelimiters(kept)
}

/**
 * The name the first guide card of one 条目 gives it.
 * @param {object[]} cards - the cards stored at the entry's address.
 * @returns {string} the name, or '' when no card wrote one.
 */
function guideNameOf(cards) {
  for (const card of cards) {
    for (const block of orderedBlocks(card)) {
      const name = cardNameOf(block)
      if (name !== '') return name
    }
  }
  return ''
}

/**
 * The callout type for one block, given its card's notebook kind and the
 * source record's own kind.
 *
 * `cardKind` is the notebook kind (`theorem`/`definition`/…), which is too
 * coarse for the printed type: `thm`/`lem`/`cor`/`prop`/`ax` are all
 * `theorem`. `sourceKind` is the source record's `kind` (`thm`, `lem`, `cor`,
 * `prop`, `ax`, `def`, `ex`, `exr`) when the source has one; a proof/step
 * record has no `kind`, so the caller falls back to the card kind and the
 * proof still prints as a theorem.
 * @param {string} type - block type.
 * @param {string} cardKind - notebook card kind.
 * @param {string} [sourceKind] - source record kind, when known.
 * @returns {string} the callout type (`定理`, `引理`, `按例子的证明`, `检验`, …).
 */
function calloutKindOf(type, cardKind, sourceKind) {
  if (type === 'guide-card') {
    if (sourceKind === 'exr' || sourceKind === 'exercise' || cardKind === 'exercise') return '习题'
    if (sourceKind === 'lem') return '引理'
    if (sourceKind === 'cor') return '推论'
    if (sourceKind === 'prop') return '命题'
    if (sourceKind === 'ax') return '公理'
    if (sourceKind === 'def' || cardKind === 'definition') return '定义'
    if (sourceKind === 'ex' || cardKind === 'example') return '例子'
    if (sourceKind === 'thm' || cardKind === 'theorem') return '定理'
    return '说明'
  }
  if (type === 'guide-derivation') return '推导'
  // 2026-12-14: the two answers print their own type name, never 推导 or 解 —
  // each action has one printed word and `html-render.js` styles by it.
  if (type === 'walk') return '按例子的证明'
  if (type === 'check') return '检验'
  if (type === 'guide-gap') return '问题'
  // 2026-12-14 (T-105): a Q&A card is its own type, so the page can hang its
  // one 「跳到这条回答」 button on it without a marker in the text.
  if (type === 'qa') return '答疑'
  if (type === 'exercise') return '解'
  if (type === 'figure') return '图'
  return '说明'
}

/**
 * Collapse a label to one line: a newline would break the callout tag line.
 * @param {unknown} value - candidate label.
 * @returns {string} the one-line label.
 */
function oneLine(value) {
  return trimOf(value).replace(/\s*\r?\n\s*/gu, ' ')
}

/**
 * A heading slug that survives Chinese, spaces and punctuation.
 *
 * This is the same rule `html-render.js` applies to every heading, because the
 * TOC's section links must point at the very ids that renderer assigns. The
 * two modules cannot share the helper without a new dependency edge, so the
 * rule is duplicated here; a section title written as plain text (the source's
 * own section label) slugs identically under both.
 * @param {string} text - heading text.
 * @returns {string} the base slug.
 */
function slugify(text) {
  const base = String(text)
    .toLowerCase()
    .replace(/[`*_~\\$^{}[\]()]/gu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
  return base === '' ? 'section' : base
}

/**
 * A heading slug no earlier heading has taken (base, base-2, base-3, …).
 * @param {string} base - slug from {@link slugify}.
 * @param {Set<string>} used - slugs already handed out.
 * @returns {string} the free slug, recorded in `used`.
 */
function uniqueSlug(base, used) {
  let slug = base
  let suffix = 2
  while (used.has(slug)) {
    slug = `${base}-${suffix}`
    suffix += 1
  }
  used.add(slug)
  return slug
}

/**
 * Whether one source entry is a reference card the TOC may list.
 *
 * Only a theorem-family record with a printed kind is a reference: its card
 * can be looked up by `定理 18` / `定义 3` / `习题 6`. A proof or step is
 * theorem-family too but its record has no `kind`, so it is not.
 * @param {object | null} entry - a `buildNoteIndex` entry.
 * @returns {boolean} true when the card is a reference entry.
 */
function isTocReference(entry) {
  return entry !== null && entry.family === 'theorem' && TOC_SOURCE_KINDS.has(textOf(entry.record?.kind))
}

/**
 * Whether one entry is a 习题 problem (an exercise address).
 *
 * 2026-12-14: 习题 are printed by their 「习题一」 product row and by nothing else,
 * so an exercise address gets no 待写 row of its own and no row for a stored card
 * left over from the generation that used to write them.
 * @param {object | null} entry - a `buildNoteIndex` entry.
 * @returns {boolean} true for an exercise address.
 */
function isExerciseEntry(entry) {
  return entry !== null && typeof entry === 'object' && textOf(entry.kind) === 'exercise'
}

/**
 * Turn the in-render-order candidates into the final TOC entries.
 *
 * `sections` candidates get the heading slug the renderer will assign:
 * `# 笔记` always renders first and takes `笔记`, so it is reserved, and the
 * sections that actually render follow in document order. A section with no
 * note content still renders its heading but is **not listed**: a 待写 line in
 * the main line is a jump to an empty page, and the index is meant to say what
 * the note actually holds (2026-12-13: 目录里不要什么有的没的都堆进来). A `card`
 * candidate is listed only while the render is inside a section; an
 * `unsorted` marker (the `## 未归类` heading) ends that, so a known
 * card the projection could not place under a section is not listed either.
 * Card candidates already carry their `addr-…` anchor; a card with no usable
 * anchor never reaches this function. The whole list is capped at
 * {@link TOC_LIMIT}.
 *
 * A candidate may instead name a produced exercise page (`link` + `address`):
 * that entry is the group's one row, has no in-page anchor of its own, and
 * prints as a link the page opens (2026-12-13). The address is the one the row
 * opens at, so `html-render.js` can draw the bridge action.
 * @param {Array<{ kind: 'section' | 'card' | 'unsorted', label?: string, anchor?: string,
 *   link?: string, address?: string, placeholder?: boolean }>} candidates - collected in document order.
 * @returns {Array<{ level: number, label: string, anchor?: string, link?: string, address?: string }>} the TOC.
 */
function tocEntriesOf(candidates) {
  const entries = []
  const used = new Set([NOTE_TITLE])
  let inSection = false
  for (const candidate of candidates) {
    if (entries.length >= TOC_LIMIT) break
    if (candidate.kind === 'section') {
      const label = oneLine(candidate.label)
      inSection = true
      if (label === '') continue
      if (candidate.placeholder === true) continue
      // The skeleton pre-assigns every section slug (see `sectionMetadataOf`),
      // because it lists headings that render no note content; any other
      // candidate falls back to the old in-order rule.
      const anchor = typeof candidate.anchor === 'string' && candidate.anchor !== ''
        ? candidate.anchor
        : uniqueSlug(slugify(label), used)
      used.add(anchor)
      entries.push({ level: 1, label, anchor })
      continue
    }
    if (candidate.kind === 'unsorted') {
      inSection = false
      continue
    }
    if (!inSection) continue
    if (typeof candidate.link === 'string' && candidate.link !== '') {
      const address = typeof candidate.address === 'string' ? candidate.address : ''
      if (typeof candidate.label !== 'string' || candidate.label === '') continue
      if (!isNoteAddress(address)) continue
      entries.push({ level: 2, label: candidate.label, link: candidate.link, address })
      continue
    }
    if (typeof candidate.anchor !== 'string' || candidate.anchor === '') continue
    if (typeof candidate.label !== 'string' || candidate.label === '') continue
    entries.push({ level: 2, label: candidate.label, anchor: candidate.anchor })
  }
  return entries
}

/**
 * The heading slug, address and printed label of every source section, in
 * document order.
 *
 * The renderer gives every `##` heading an id, including a section that renders
 * no note content, so the per-section button of a note page needs the id of a
 * section the index does not list. The walk starts with the fixed `# 笔记` slug
 * reserved, exactly like {@link tocEntriesOf}, so a section's anchor is the id
 * the page actually renders and the TOC's section link points at it.
 * @param {object[]} sections - sections sorted by `order`.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @returns {Map<string, { anchor: string, address: string, label: string }>} one
 *   entry per section id, in document order.
 */
function sectionMetadataOf(sections, index) {
  const used = new Set([NOTE_TITLE])
  const metadata = new Map()
  for (const section of sections) {
    const entry = entryOf(index, section.id)
    const label = entry === null || entry.title === '' ? trimOf(section.id) : entry.title
    const anchor = uniqueSlug(slugify(oneLine(label)), used)
    metadata.set(section.id, { anchor, address: trimOf(section.id), label })
  }
  return metadata
}

/**
 * One callout headline: source label, optional page, optional intent tag,
 * optional pruning mark.
 * @param {string} label - source-owned label.
 * @param {number} page - page, 0 when unknown.
 * @param {boolean} pruned - whether to mark the card 已剪枝.
 * @param {string} [tag] - the block's printed intent tag, '' for none.
 * @returns {string} the headline.
 */
function headlineOf(label, page, pruned, tag = '') {
  const parts = []
  // Keep square brackets inside formulas (`C[G]`, matrices) intact; only prose
  // brackets are swapped for the fullwidth pair (existing behaviour).
  const text = transformOutsideTitleMath(
    oneLine(ensureTitleMathDelimiters(label)),
    part => part.replaceAll('[', '［').replaceAll(']', '］'),
  )
  if (text !== '') parts.push(text)
  if (page > 0) parts.push(`第 ${page} 页`)
  if (tag !== '') parts.push(tag)
  if (pruned) parts.push('已剪枝')
  return parts.length === 0 ? '笔记' : parts.join(' · ')
}

/**
 * One body line inside a blockquote: `>` for an empty line, `> text` otherwise.
 * @param {string} line - body line.
 * @returns {string} the quoted line.
 */
function quoteLine(line) {
  return line === '' ? '>' : `> ${line}`
}

/**
 * The stored type of one block, or '' for anything but a block-shaped object.
 * @param {unknown} block - a stored block.
 * @returns {string} the type.
 */
function blockTypeOf(block) {
  if (!isRecord(block)) return ''
  return textOf(/** @type {Record<string, unknown>} */ (block).type)
}

/**
 * The id of one block, when the page may carry it: `''` for a block with no id
 * or one the bridge would refuse, so no dead button is drawn.
 * @param {unknown} block - a stored block.
 * @returns {string} the id, or ''.
 */
function blockIdOf(block) {
  if (!isRecord(block)) return ''
  const id = trimOf(/** @type {Record<string, unknown>} */ (block).id)
  return BLOCK_ID.test(id) ? id : ''
}

/**
 * The artifact stem an exercise block links to, or '' when it links to none.
 * Only an `exercise` block takes part: the other types describe a passage of
 * the book, not a product of its own.
 * @param {unknown} block - a stored block.
 * @returns {string} the stem, or ''.
 */
function blockLinkOf(block) {
  if (!isRecord(block)) return ''
  const record = /** @type {Record<string, unknown>} */ (block)
  if (textOf(record.type) !== 'exercise') return ''
  const link = trimOf(record.link)
  return BLOCK_LINK.test(link) ? link : ''
}

/**
 * The companion illustration id a `figure` block's Markdown image refers to, or
 * '' for every other block and every unusable reference (2026-12-15).
 *
 * A figure block's whole body is the image the illustration workbench wrote:
 * `![图](fig-6f91ec74a5e346d9.svg)`. Only a `figure` block takes part — the
 * same `fig-….svg` text in a guide card or a figure block whose image lives
 * elsewhere is not a workbench figure — and only the target that is exactly
 * `<id>.svg` with {@link FIGURE_IMAGE_ID}'s shape counts: a directory, scheme,
 * query or an id with punctuation is dropped, so the value can go straight into
 * an attribute and a bridge message. A block with several images names the
 * first valid one; the Markdown and the stored block are never changed here.
 * @param {unknown} block - a stored block.
 * @returns {string} the illustration id, or ''.
 */
function figureIdOf(block) {
  if (blockTypeOf(block) !== 'figure') return ''
  const text = textOf(/** @type {Record<string, unknown>} */ (block).text)
  if (text === '') return ''
  for (const match of text.matchAll(FIGURE_IMAGE)) {
    const target = (match[1] ?? match[2] ?? '').trim()
    if (!target.endsWith('.svg')) continue
    const candidate = target.slice(0, -4)
    if (FIGURE_IMAGE_ID.test(candidate)) return candidate
  }
  return ''
}

/**
 * The answer kind one rendered callout belongs to, or '' for every other callout.
 *
 * 2026-12-14: `walk` and `check` are the two answers a note page's buttons
 * produce, and `html-render.js` draws its 「重新生成」 circle on the callout that
 * names one. Nothing else may carry the field, so a callout of any other type
 * keeps its exact old descriptor shape.
 * @param {unknown} block - a stored block.
 * @returns {'walk' | 'check' | ''} the answer kind.
 */
function answerOf(block) {
  const type = blockTypeOf(block)
  return type === 'walk' || type === 'check' ? type : ''
}

/**
 * The reader's answers a `check` callout carries, or null for every other callout.
 *
 * 2026-12-14 (片 E): the notebook store validates the quiz when it reads the
 * block, so the projection only forwards it — the renderer decides whether the
 * choices are prefilled, which is why `submitted` travels with the answers. No
 * other callout gains the field, so every old descriptor keeps its shape.
 * @param {unknown} block - a stored block.
 * @returns {{ answers: number[], submitted: boolean } | null} the quiz.
 */
function quizOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'check') return null
  const quiz = /** @type {{ quiz?: unknown }} */ (block).quiz
  if (!isRecord(quiz)) return null
  const answers = /** @type {{ answers?: unknown }} */ (quiz).answers
  if (!Array.isArray(answers)) return null
  return {
    answers: answers.slice(),
    submitted: /** @type {{ submitted?: unknown }} */ (quiz).submitted === true,
  }
}

/**
 * Push one rendered callout's descriptor, naming its answer kind when it has one.
 *
 * `answer` is added last and only for an answer block, so every other descriptor
 * is the same object shape (and the same key order) it has always been.
 * `quiz` follows it on a `check` callout whose block carries the reader's
 * answers (2026-12-14, 片 E); a descriptor without either keeps the old shape.
 * `figure` follows on a `figure` callout whose text carries a valid illustration
 * image reference (2026-12-15); every other descriptor keeps its old key list.
 * @param {CalloutDescriptor[]} callouts - the list to append to.
 * @param {{ address: string, anchorId: boolean, block: string, hidden: boolean, link: string }} descriptor - the base descriptor.
 * @param {unknown} block - the stored block the descriptor renders.
 * @returns {void}
 */
function pushCallout(callouts, descriptor, block) {
  const answer = answerOf(block)
  const quiz = quizOf(block)
  const figure = figureIdOf(block)
  const withAnswer = answer === '' ? descriptor : { ...descriptor, answer }
  const withQuiz = quiz === null ? withAnswer : { ...withAnswer, quiz }
  callouts.push(figure === '' ? withQuiz : { ...withQuiz, figure })
}

/**
 * The produced exercise pages that group this chapter's problems (2026-12-13).
 *
 * `options.exercises` is the route's artifact discovery: one
 * `{ stem, label, addresses }` per exercise product, where `addresses` are the
 * P4 addresses its `<stem>.addresses.json` sidecar covers. Only an address of a
 * theorem-family `exr` record takes part — a stale sidecar that names another
 * chapter, a proof or a section is dropped one entry at a time, so one broken
 * value never hides the rest. The first surviving address is the group's
 * `first`: the row opens the product there and prints that problem's page. A
 * group with no usable address renders nothing, exactly like a missing sidecar.
 * @param {unknown} options - the projection options.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @returns {{ byAddress: Map<string, object>, groups: object[], emitted: Set<string> }} the plan.
 */
function exercisePlanOf(options, index) {
  const input = isRecord(options) ? /** @type {{ exercises?: unknown }} */ (options).exercises : null
  /** @type {Map<string, object>} */
  const byAddress = new Map()
  /** @type {object[]} */
  const groups = []
  const claimed = new Set()
  for (const item of Array.isArray(input) ? input : []) {
    if (!isRecord(item)) continue
    const stem = trimOf(item.stem)
    const label = oneLine(item.label)
    if (!BLOCK_LINK.test(stem) || label === '') continue
    const addresses = []
    for (const value of Array.isArray(item.addresses) ? item.addresses : []) {
      const address = trimOf(value)
      if (!isNoteAddress(address) || claimed.has(address)) continue
      const entry = index.byAddress.get(address)
      if (entry === undefined || entry.family !== 'theorem') continue
      if (textOf(entry.record?.kind) !== 'exr') continue
      addresses.push(address)
    }
    if (addresses.length === 0) continue
    const first = addresses[0]
    const group = {
      stem,
      label,
      addresses,
      first,
      page: pageOf(index.byAddress.get(first)?.page),
      textbook: isTextbookExerciseLink(stem),
    }
    groups.push(group)
    for (const address of addresses) {
      claimed.add(address)
      byAddress.set(address, group)
    }
  }
  return { byAddress, groups, emitted: new Set() }
}

/**
 * The answers a live task is still generating, grouped by the address they
 * belong to (2026-12-14, 片 E).
 *
 * `options.pendingAnswers` is the caller's list of `{ action, address }` — one
 * per answer a generation task has in flight. Only the two action names the
 * note page produces are accepted, only a well-formed P4 address can own one,
 * and the same action is rendered once per address; everything else is dropped
 * one entry at a time, so a stale or malformed value never costs the page.
 * @param {unknown} options - the projection options.
 * @returns {Map<string, Array<'walk' | 'check'>>} address → actions, in caller order.
 */
function pendingPlanOf(options) {
  const input = isRecord(options) ? /** @type {{ pendingAnswers?: unknown }} */ (options).pendingAnswers : null
  /** @type {Map<string, Array<'walk' | 'check'>>} */
  const plan = new Map()
  for (const item of Array.isArray(input) ? input : []) {
    if (!isRecord(item)) continue
    const action = trimOf(item.action)
    if (action !== 'walk' && action !== 'check') continue
    const address = trimOf(item.address)
    if (!isNoteAddress(address)) continue
    const list = plan.get(address)
    if (list === undefined) plan.set(address, [action])
    else if (!list.includes(action)) list.push(action)
  }
  return plan
}

/**
 * The placeholder cards one in-flight answer renders under its 条目.
 *
 * A walk/check answer takes a while to generate, and an entry that looks
 * untouched while it runs reads as a press that did nothing. Each pending
 * action therefore prints one quiet card — the answer's own printed type (the
 * same {@link calloutKindOf} rule the real answer uses) with a single
 * `正在生成…` line — right after the entry, where the answer will sit. The
 * descriptor says `skeleton: true`, which is what makes the renderer draw it
 * quieter and without actions, and it owns no address, no anchor and no TOC
 * entry: it is a status card, not an 条目.
 * @param {string} address - the 条目's address.
 * @param {Map<string, Array<'walk' | 'check'>> | null} pending - the plan, or null.
 * @param {ProjectionOutput | null} output - where to record the callout.
 * @returns {string[]} the placeholder callouts, in the caller's action order.
 */
function pendingAnswerCallouts(address, pending, output) {
  if (pending === null) return []
  const actions = pending.get(address)
  if (actions === undefined) return []
  const chunks = []
  for (const action of actions) {
    const type = action === 'check' ? 'check' : 'walk'
    const kind = calloutKindOf(type, '', '')
    chunks.push([
      `> [!${kind}] ${PENDING_ANSWER_TEXT}`,
      quoteLine(PENDING_ANSWER_TEXT),
    ].join('\n'))
    if (output !== null) {
      output.callouts.push({ address: '', anchorId: false, block: '', hidden: false, link: '', skeleton: true })
    }
  }
  return chunks
}

/**
 * The printed intent tag of one block, or '' when it carries none.
 *
 * The tag is a label on the callout, never a sort key: a block without one (all
 * data written before 2026-12-13) prints nothing extra, and an unrecognised
 * value is ignored rather than printed raw.
 * @param {unknown} block - a stored block.
 * @returns {string} the label ('为什么', '缺的一步', …) or ''.
 */
function intentLabelOf(block) {
  if (!isRecord(block)) return ''
  const tag = trimOf(/** @type {Record<string, unknown>} */ (block).intent)
  return INTENT_LABELS.get(tag) ?? ''
}

/**
 * A lookup for the blocks one card hid, memoised per address.
 *
 * `hiddenBlockIds` is a card-level query, and the projection asks once per card
 * and once per entry (which owns several cards), so the same address would
 * otherwise be scanned repeatedly on a notebook with a long prune history. A
 * card without an address owns no record and can hide nothing.
 * @param {unknown} notebook - the notebook being projected.
 * @returns {(card: object) => Set<string>} the lookup.
 */
function hiddenLookupOf(notebook) {
  /** @type {Map<string, Set<string>>} */
  const cache = new Map()
  const store = /** @type {import('./stores/notebook.js').Notebook} */ (notebook)
  return card => {
    const address = trimOf(isRecord(card) ? card.address : '')
    if (address === '') return NO_HIDDEN_BLOCKS
    const cached = cache.get(address)
    if (cached !== undefined) return cached
    const ids = hiddenBlockIds(store, address)
    cache.set(address, ids)
    return ids
  }
}

/**
 * One card's blocks in the entry's fixed element order.
 *
 * The stored order is not the reading order: the 按例子的证明 belongs before the
 * Q&A card and both belong before an exercise card. Ties (two `guide-gap` blocks,
 * several exercise cards) keep the order the notebook stored them in.
 * @param {unknown} card - a notebook card.
 * @returns {object[]} the blocks.
 */
function orderedBlocks(card) {
  const record = /** @type {{ blocks?: unknown }} */ (isRecord(card) ? card : {})
  const blocks = Array.isArray(record.blocks) ? record.blocks : []
  return blocks
    .map((block, index) => ({ block, index }))
    .sort((left, right) => {
      const leftRank = BLOCK_ORDER.get(blockTypeOf(left.block)) ?? 9
      const rightRank = BLOCK_ORDER.get(blockTypeOf(right.block)) ?? 9
      return leftRank === rightRank ? left.index - right.index : leftRank - rightRank
    })
    .map(item => item.block)
}

/**
 * The length of the longest prefix of `chars` that stays outside a math span.
 *
 * A cut inside `$…$` would leave an unterminated formula in the excerpt, so the
 * prefix ends at the opening delimiter instead. Escaped `\$` is literal, and a
 * `$$…$$` span is skipped as one. An unclosed span is ignored: the text after it
 * is prose as far as this helper is concerned.
 * @param {string[]} chars - the text, one code point per cell.
 * @param {number} limit - characters allowed.
 * @returns {number} the cut position, never more than `limit`.
 */
function cutOutsideMath(chars, limit) {
  let index = 0
  while (index < chars.length) {
    if (chars[index] === '$' && chars[index - 1] !== '\\') {
      const display = chars[index + 1] === '$'
      const open = display ? 2 : 1
      let cursor = index + open
      while (cursor < chars.length) {
        if (chars[cursor] === '$' && chars[cursor - 1] !== '\\') {
          if (!display || chars[cursor + 1] === '$') break
        }
        cursor += 1
      }
      const end = cursor < chars.length ? cursor + open : -1
      if (end !== -1) {
        if (index < limit && limit < end) return index
        index = end
        continue
      }
    }
    index += 1
  }
  return limit
}

/** A sentence terminator: CJK punctuation, or a full stop before a space or the end. */
const SENTENCE_END = /[。；！？!?;]|\.(?=\s|$)/u

/**
 * The ranges one flat statement spends inside math: `$…$`, `$$…$$`, `\(…\)`
 * and `\[…\]`.
 *
 * Sentence detection must not see a terminator inside a formula. The real 袁荣
 * c05 例 5.2 statement carries `y(0)=0,\;y_{+}=…` inside its display formula,
 * and that `;` used to end the row there, leaving a lone `$$` on the page.
 * Escaped `\$` is literal text, and a delimiter with no partner is no range at
 * all: the text after it reads as prose, which is the fail-open reading of a
 * damaged source.
 * @param {string} text - the flat statement.
 * @returns {Array<[number, number]>} half-open ranges, in text order.
 */
function mathSpansOf(text) {
  /** @type {Array<[number, number]>} */
  const spans = []
  let index = 0
  while (index < text.length) {
    if (text[index] === '\\' && (text[index + 1] === '(' || text[index + 1] === '[')) {
      const close = text[index + 1] === '(' ? '\\)' : '\\]'
      const end = text.indexOf(close, index + 2)
      if (end !== -1) {
        spans.push([index, end + close.length])
        index = end + close.length
        continue
      }
      index += 1
      continue
    }
    if (text[index] === '$' && text[index - 1] !== '\\') {
      const display = text[index + 1] === '$'
      const open = display ? 2 : 1
      let cursor = index + open
      while (cursor < text.length) {
        if (text[cursor] === '$' && text[cursor - 1] !== '\\') {
          if (!display || text[cursor + 1] === '$') break
        }
        cursor += 1
      }
      const end = cursor < text.length ? cursor + open : -1
      if (end !== -1) {
        spans.push([index, end])
        index = end
        continue
      }
    }
    index += 1
  }
  return spans
}

/**
 * The first sentence terminator of one flat statement that sits outside every
 * math span.
 *
 * A terminator inside `$…$` / `$$…$$` belongs to a formula (`,\;`, `1.`, …) and
 * ends no sentence; only prose punctuation does. `null` when the statement
 * holds no prose terminator at all.
 * @param {string} text - the flat statement.
 * @returns {RegExpExecArray | null} the match (with its `index`), or null.
 */
function sentenceEndOf(text) {
  const spans = mathSpansOf(text)
  // A fresh global copy per call: the shared rule has no `g` flag, and a saved
  // `lastIndex` would make the next statement start mid-way.
  const pattern = new RegExp(SENTENCE_END.source, 'gu')
  let match = pattern.exec(text)
  while (match !== null) {
    // Read the index out before the callback: the narrowing of `match` does not
    // reach into a closure.
    const at = match.index
    if (!spans.some(([start, end]) => at >= start && at < end)) return match
    match = pattern.exec(text)
  }
  return null
}

/**
 * Emphasis the source kept at the head of a statement (`** When…`, `.** When…`):
 * a label's closing bold mark, never an emphasis mark inside the text.
 */
const LEADING_EMPHASIS = /^[.。,;:]*\*+/u

/**
 * Leading punctuation a statement may carry before its first word.
 *
 * OCR leaves the label's closing period at the head (`.** When…`), and a reader
 * still reads that as an English sentence. Only punctuation is skipped — never
 * a formula (`$…$`), so a statement that opens with math is still not guessed at.
 */
const LEADING_PUNCTUATION = /^[\s.。,，、;；:：!?！？"'“”‘’*_]+/u

/**
 * The first sentence of a flat statement.
 *
 * A terminator at offset 0 — or one whose prefix holds no letter or digit — is
 * the label's leftover period (`. If …`, from `**Theorem 13.**`), not a
 * one-character sentence: skip it and take the sentence after it. Nothing left
 * after the skip keeps the flat text.
 * A terminator inside a formula is not one ({@link sentenceEndOf}), so a
 * display formula that carries `;` or `,` stays in one piece.
 * @param {string} flat - the statement with line breaks collapsed.
 * @returns {string} the first sentence; '' only for empty input.
 */
function firstSentenceOf(flat) {
  let rest = flat
  while (rest !== '') {
    const end = sentenceEndOf(rest)
    if (end === null) return rest
    const head = rest.slice(0, end.index)
    if (end.index > 0 && /[\p{L}\p{N}]/u.test(head)) return rest.slice(0, end.index + end[0].length)
    rest = rest.slice(end.index + end[0].length).replace(/^[\s.。,;:]+/u, '')
  }
  return flat
}

/**
 * The lead-in label a statement row drops (`证明：`, `解：`, `注：`).
 *
 * Only a word that announces what follows is removed — it introduces the
 * statement instead of stating anything. Nothing that carries a symbol or a
 * condition (`设 …`, `若 …`, `对任意 …`) is touched, so the row still reads as
 * the book wrote it.
 */
const LEAD_IN_LABEL = /^(?:证明|解|答|答复|说明|注)\s*[:：]\s*/u

/**
 * The offset of a `$$` opener no later `$$` closes, or -1 when they all pair.
 *
 * A skeleton row may only carry a display formula whole: half of one printed as
 * `$$ …` is exactly the broken row this rule exists for (the real 袁荣 c05
 * 例 5.2 excerpt). The scan pairs the openers in text order, so `$$a$$ … $$b`
 * reports the last one, and an escaped `\$` stays literal text.
 * @param {string} text - the candidate excerpt.
 * @returns {number} the unmatched opener's offset, or -1.
 */
function unpairedDisplayStartOf(text) {
  let open = -1
  let index = 0
  while (index < text.length - 1) {
    if (text[index] === '$' && text[index + 1] === '$' && text[index - 1] !== '\\') {
      open = open === -1 ? index : -1
      index += 2
      continue
    }
    index += 1
  }
  return open
}

/**
 * Drop the tail of a row that a display formula without a partner opens.
 *
 * The display formula either prints whole or does not print at all, so the row
 * ends before the unmatched `$$` and keeps the `…` that marks it as an excerpt.
 * Nothing is prepended, and an excerpt that starts with the bad opener is empty.
 * @param {string} line - the candidate excerpt.
 * @returns {string} the excerpt with its unpaired display tail cut off.
 */
function withoutUnpairedDisplay(line) {
  const start = unpairedDisplayStartOf(line)
  if (start === -1) return line
  const head = line.slice(0, start).trim()
  return head === '' ? '' : `${head}…`
}

/**
 * The one-line excerpt a skeleton row prints for a source statement.
 *
 * The rule is the boss's: the statement's **first sentence**, line breaks
 * collapsed to spaces, formulas kept as written (`$…$`), and the result cut to
 * {@link SKELETON_LIMIT} characters with `…` when it is longer. The cut never
 * lands inside a formula, so the excerpt always renders as balanced math. A
 * leading lead-in label ({@link LEAD_IN_LABEL}) is dropped first: it announces
 * the statement instead of stating anything.
 *
 * A display formula is all or nothing: a statement whose own `$$` is unpaired
 * is cut at that opener ({@link withoutUnpairedDisplay}), so the row never
 * prints half a formula.
 * @param {unknown} statement - the source record's `statement`.
 * @returns {string} the excerpt; '' when there is nothing to print.
 */
function skeletonLineOf(statement) {
  const flat = textOf(statement)
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(LEADING_EMPHASIS, '')
    .replace(/^\s+/u, '')
    .replace(LEAD_IN_LABEL, '')
  if (flat === '') return ''
  const sentence = firstSentenceOf(flat)
  const chars = [...sentence]
  if (chars.length <= SKELETON_LIMIT) return withoutUnpairedDisplay(sentence.trim())
  const body = chars.slice(0, cutOutsideMath(chars, SKELETON_LIMIT - 1)).join('').trim()
  return withoutUnpairedDisplay(body === '' ? '' : `${body}…`)
}

/**
 * Whether a source statement reads as English.
 *
 * The row's one line is the book's own words, except for an English statement:
 * the boss's rule is 英文的给中文，反正点击能跳转回原文, so such a statement is
 * replaced by the guide card's Chinese conclusion. The test is the cheapest
 * evidence available — after any leftover label punctuation ({@link
 * LEADING_PUNCTUATION}, e.g. the `.` of `.** When…`) the first character is a
 * Latin letter and the whole statement holds no Han character — which is enough
 * to tell an English sentence from a Chinese one and never guesses on a formula
 * that opens the statement.
 * @param {unknown} statement - the source record's `statement`.
 * @returns {boolean} true when the statement reads as English.
 */
function looksEnglish(statement) {
  const flat = trimOf(statement).replace(LEADING_PUNCTUATION, '')
  if (flat === '') return false
  if (!/^[A-Za-z]/u.test(flat)) return false
  return countOf(flat, HAN) === 0
}

/**
 * The one-line Chinese conclusion a guide card wrote, as the row of an English
 * entry.
 *
 * The field is the model's own one sentence; it is collapsed to one line (a
 * newline would break the callout) and read through the same excerpt rule as a
 * statement ({@link skeletonLineOf}). Nothing is invented when the field is
 * absent or empty — the caller then keeps the statement.
 * @param {unknown} block - a stored block.
 * @returns {string} the row text; '' when the card wrote no conclusion.
 */
function conclusionRowOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'guide-card') return ''
  const record = /** @type {Record<string, unknown>} */ (block)
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  return wrapBareQaMath(skeletonLineOf(fields.conclusion))
}

/**
 * Append the labelled detail lines a guide card adds below the skeleton row.
 *
 * The card's `conclusion` is the row itself for an English entry (see
 * {@link conclusionRowOf}); when the row prints the statement instead, the
 * conclusion follows here as its own labelled field, so a card's Chinese answer
 * is never dropped. Each field is its own paragraph. A guide card hidden in the
 * 精品 view never reaches this helper: its caller skips it.
 * @param {unknown} block - a stored block.
 * @param {string[]} lines - the body lines to append to.
 * @param {boolean} printConclusion - true when the row did not use the conclusion.
 * @returns {void}
 */
function pushGuideRows(block, lines, printConclusion) {
  if (!isRecord(block) || blockTypeOf(block) !== 'guide-card') return
  const record = /** @type {Record<string, unknown>} */ (block)
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  for (const [key, label] of FIELD_LABELS.get('guide-card') ?? []) {
    if (key === 'conclusion' && printConclusion !== true) continue
    pushField(lines, label, wrapBareQaMath(fields[key]))
  }
}

/**
 * One callout as Markdown: the tag line with its printed type, then its body.
 * A folded type carries the `-` marker, which `html-render.js` turns into a
 * `<details>` without `open`.
 * @param {string} type - block type, which decides the printed type.
 * @param {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean }} context - item facts.
 * @param {string[]} body - body lines.
 * @param {string} [tag] - the block's printed intent tag, '' for none.
 * @returns {string} the callout Markdown.
 */
function calloutMarkdown(type, context, body, tag = '') {
  const kind = calloutKindOf(type, context.kind, context.sourceKind)
  const headline = headlineOf(context.label, context.page, context.pruned, tag)
  const fold = FOLDED_TYPES.has(type) ? '-' : ''
  const lines = [`> [!${kind}]${fold} ${headline}`]
  for (const line of body) lines.push(quoteLine(line))
  return lines.join('\n')
}

/**
 * The item facts one link card prints instead of its entry's: the block's own
 * title, or 习题, and no page mark.
 *
 * A linked exercise is one product of this chapter, not a passage of the book,
 * so it names itself. The page mark stays off for the same reason: the card
 * opens that product, and pointing a reader at the book page there would be a
 * second, wrong destination.
 * @param {object} block - a stored block.
 * @param {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean }} context - the entry's facts.
 * @returns {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean }} the card's facts.
 */
function linkCardContext(block, context) {
  if (blockLinkOf(block) === '') return context
  const title = oneLine(isRecord(block) ? block.title : '')
  return { ...context, label: title === '' ? LINK_TITLE : title, page: 0 }
}

/** The fixed prefix a Q&A card's title prints (2026-12-14, T-105). */
const QA_TITLE_PREFIX = '问题：'

/** Most characters one Q&A card's own question may carry before it is cut. */
const QA_QUESTION_LIMIT = 40

/**
 * The title of one Q&A card: the model's own interrogative (2026-12-14, T-105).
 *
 * A `qa` card is a note taken from one answer, so its first line is the reader's
 * question rather than the printed item it hangs under: 「问题：例子有什么用？」.
 * The words are the model's (only it can turn the exchange into one question);
 * the **format** is fixed here — the 问题： prefix, one line, and a trailing
 * question mark. A question already prefixed with 问题： keeps its words, and one
 * that lost its mark gets it back; nothing is invented beyond that.
 *
 * A card written before the field existed has no question; it keeps the entry's
 * title exactly as it always did (the caller falls back), and its stored
 * 卡在哪/一句话 lines still read as 问题在哪/要点.
 * @param {unknown} block - a stored block.
 * @returns {string} the title, or '' for a block that names no question.
 */
function qaTitleOf(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'qa') return ''
  const record = /** @type {Record<string, unknown>} */ (block)
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  let question = oneLine(fields.question).trim()
  if (question === '') return ''
  question = question.replace(/^问题\s*[:：]\s*/u, '').trim()
  if (question === '') return ''
  const chars = [...question]
  if (chars.length > QA_QUESTION_LIMIT) question = chars.slice(0, QA_QUESTION_LIMIT).join('').trim()
  if (!/[?？]$/u.test(question)) question = `${question}？`
  // The title is inline Markdown too: a question such as 「为什么 f=O(g) 成立？」
  // reaches the same KaTeX pipeline as the body once its bare formula gets
  // delimiters. Cut to the limit first so a span is never sliced in half.
  return `${QA_TITLE_PREFIX}${wrapBareQaMath(question)}`
}

/**
 * Render one block as a notes callout.
 * @param {object} block - a stored block.
 * @param {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean, address: string, known: boolean }} context - item facts.
 * @param {boolean} [allowLinkedExercise] - let an `exercise` block with a valid
 *   product link render as its linked card (the per-problem card path only).
 * @returns {string} the callout Markdown, or '' when the block is empty.
 */
function renderCallout(block, context, allowLinkedExercise = false) {
  // Retired block types print nothing (2026-12-14): a stored derivation or
  // exercise card disappears from the page without touching the notebook.
  const type = textOf(block.type)
  if (RETIRED_TYPES.has(type) && !(allowLinkedExercise && type === 'exercise' && blockLinkOf(block) !== '')) return ''
  // An auto-created per-problem exercise card is a 习题 callout (not the old
  // handout 「解」): its type follows the source entry like a guide card, while
  // its linked-product title/body still come from the exercise block below.
  const calloutType = allowLinkedExercise && type === 'exercise' ? 'guide-card' : type
  const body = blockLines(block)
  // A companion illustration is a note-level insert, not a book passage: it
  // carries its own caption and no page mark. The body is the Markdown image
  // the notebook route validated; the Host renderer inlines local images.
  if (textOf(block.type) === 'figure') {
    const caption = oneLine(isRecord(block) ? block.title : '') || '图'
    return calloutMarkdown('figure', { ...context, label: caption, page: 0 }, body === null ? [] : body, '')
  }
  const link = blockLinkOf(block)
  // A block whose whole content is the product it opens (the client's
  // 「加载习题」) still renders: the card itself is the control, so it needs no
  // body text (2026-12-13). An empty block without a link renders nothing.
  // A Q&A card may carry its whole content in the title (a question with no
  // 要点 written yet), so the title alone is enough to render (2026-12-14).
  const qaTitle = qaTitleOf(block)
  if (body === null && link === '' && qaTitle === '') return ''
  // 2026-12-14: an answer names itself instead of the passage it was generated
  // for (按例子的证明 / 检验理解); the page and pruning marks still follow.
  const facts = linkCardContext(block, context)
  const title = ANSWER_TITLES.get(textOf(block.type))
  // A Q&A card's own question is its title (2026-12-14, T-105), and it carries
  // no page mark: the question is about the note, not about a passage.
  if (qaTitle !== '') {
    return calloutMarkdown(textOf(block.type), { ...facts, label: qaTitle, page: 0 }, body === null ? [] : body, '')
  }
  return calloutMarkdown(
    calloutType,
    title === undefined ? facts : { ...facts, label: title },
    body === null ? [] : body,
    intentLabelOf(block),
  )
}

/**
 * Every callout one card renders, in the entry's fixed element order.
 *
 * A block with nothing to show renders `''` here, so the descriptors pushed to
 * `output.callouts` are one per **rendered callout**, never one per stored
 * block: that is the unit `html-render.js` opens a blockquote for. Only the
 * first callout of a card gets `anchorId: true`; later blocks keep the address
 * (they belong to the same card) but may not repeat the `id`. `address` is
 * emitted only for a card the chapter source actually owns; a card with
 * no/unusable address, or with an address the source does not know (rendered
 * under 未归类), contributes `address: ''`, so the descriptor still occupies
 * its slot and later cards stay aligned. A known address that rendered
 * something is recorded in `output.rendered`, which is what tells a section
 * which of its addresses still need an invisible anchor.
 *
 * A block the reader hid renders nothing in the 精品 view and a marked card in
 * the 全 view; either way its descriptor carries the block's id and state, so
 * the page can draw the restore control where the block sits.
 * @param {object} card - a notebook card.
 * @param {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean, address: string, known: boolean, reference: boolean, tocLabel: string }} context - item facts.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - where to record anchors, or null.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {((block: object) => boolean) | null} [keep] - optional block filter;
 *   a covered exercise address prints only the reader's own blocks (see
 *   {@link keepsExerciseReaderBlock}).
 * @param {boolean} [allowLinkedExercise] - pass through to {@link renderCallout}.
 * @returns {string[]} the callouts.
 */
function cardCallouts(card, context, view, output, hidden, keep = null, allowLinkedExercise = false) {
  const chunks = []
  const address = context.known === true && isNoteAddress(context.address) ? context.address : ''
  const hiddenIds = hidden(card)
  let anchored = false
  for (const block of orderedBlocks(card)) {
    if (keep !== null && !keep(block)) continue
    const id = blockIdOf(block)
    const isHidden = id !== '' && hiddenIds.has(id)
    if (isHidden && view === 'polished') continue
    const chunk = renderCallout(block, context, allowLinkedExercise)
    if (chunk === '') continue
    chunks.push(chunk)
    if (output !== null) {
      const anchorId = address !== '' && !anchored
      pushCallout(
        output.callouts,
        { address, anchorId, block: id, hidden: isHidden, link: blockLinkOf(block) },
        block,
      )
      if (anchorId) anchored = true
      if (address !== '') output.rendered.add(address)
    }
  }
  return chunks
}

/**
 * The printed word a run of consecutive examples is named by (2026-12-14, 片 II).
 *
 * The words of the note page belong to the document, not to the UI locale, and
 * the group header is the same family word the rows themselves print.
 */
const EXAMPLE_GROUP_KIND = '例'

/**
 * The number an example 条目's printed title opens with (`例 1.2 …`).
 *
 * The number is read from the **title**, never counted here: the group header
 * has to say what the book says, and an English chapter's localized title
 * (`Example 1.2 …`, see {@link localizeIndexTitles}) carries the same one.
 */
const EXAMPLE_NUMBER = /^(?:例|Example)[ \t]*([0-9]+(?:\.[0-9]+)*)/u

/**
 * The number an example 条目's title carries, or '' when it carries none.
 * @param {unknown} title - the entry's printed title (`例 1.2 迭代序列不收敛`).
 * @returns {string} the number (`1.2`), or ''.
 */
function exampleNumberIn(title) {
  const match = EXAMPLE_NUMBER.exec(oneLine(title))
  return match === null ? '' : match[1]
}

/**
 * The label of one example run's card (2026-12-14, 片 II).
 *
 * The run is one card on the page, and its header names the whole of it: the
 * first and the last example number as their 条目 titles print them, and the
 * smallest and largest page the run covers (`例 1–3 · 第 1–2 页`). A run of one —
 * or a run whose examples share one page — prints one number and one page
 * (`例 5 · 第 2 页`). An example whose title carries no number keeps the family
 * word alone, and a run with no known page prints no page mark, exactly like
 * {@link headlineOf}. The dash is an en dash in both places: the label is one
 * short phrase in a card header, and a hyphen there would read as arithmetic.
 * @param {Array<{ number: string, page: number }>} run - the run's spans, in render order.
 * @returns {string} the label.
 */
function exampleGroupLabelOf(run) {
  const first = run[0]
  const last = run[run.length - 1]
  const from = trimOf(first.number)
  const to = trimOf(last.number)
  const numbers = from !== '' && to !== '' && from !== to ? `${from}–${to}` : (from !== '' ? from : to)
  let low = 0
  let high = 0
  for (const span of run) {
    const page = pageOf(span.page)
    if (page === 0) continue
    if (low === 0 || page < low) low = page
    if (page > high) high = page
  }
  const head = numbers === '' ? EXAMPLE_GROUP_KIND : `${EXAMPLE_GROUP_KIND} ${numbers}`
  if (low === 0) return head
  return `${head} · ${low === high ? `第 ${low} 页` : `第 ${low}–${high} 页`}`
}

/**
 * Whether one 条目 is an example, by the very rule its printed type uses.
 *
 * 2026-12-14: an example is one visible line plus the book's text folded below,
 * so the projection needs the same `ex` / `example` judgement as
 * {@link calloutKindOf} — never a second rule of its own.
 * @param {string} cardKind - notebook card kind.
 * @param {string} sourceKind - source record kind.
 * @returns {boolean} true for an example 条目.
 */
function isExampleEntry(cardKind, sourceKind) {
  return sourceKind === 'ex' || cardKind === 'example'
}

/**
 * Mark the example 条目 that run together in one section (2026-12-14, 片 I).
 *
 * Consecutive examples of a section are drawn as one card: no gap between
 * them, one shared wash and one shared frame, the first keeping the top corners
 * and the last the bottom ones. The first card's title row also carries the
 * run's 全部隐藏 / 全部恢复, so a whole run is pruned in one press. The run is by
 * **条目** in the section's render order — a theorem, a figure, a proof, a 待写
 * example or the section's exercise run between two examples breaks it — and a
 * run of one gets the `only` position, which draws exactly the card it always
 * drew and no group action.
 *
 * Only the entry's own row descriptor carries the fields; the answers under it
 * (按例子的证明 / 检验理解) are cards of their own and keep their exact old
 * shape. `blocks` is every block id those callouts of the entry rendered (the
 * descriptor's `block`, empty ids skipped), in document order and
 * de-duplicated. `hidden` asks the notebook's hidden set rather than the
 * descriptors, so a block hidden in the 精品 view — which renders no callout and
 * therefore no id — still counts: the run is hidden exactly when none of the
 * blocks it names is visible. A run that would name more than
 * {@link MAX_EXAMPLE_GROUP_BLOCKS} blocks stays ungrouped, because the page's
 * one group action could neither cover nor restore all of it.
 *
 * The group also carries the card's header text and a stable key (2026-12-14,
 * 片 II): `label` is {@link exampleGroupLabelOf}`(run)` — the run's first and
 * last example number and its page span — and `key` is the run's first block id
 * (the run's first address when it names no block), so every row of one run can
 * be addressed and drawn as the one card they are.
 * @param {Array<{ start: number, end: number, example: boolean, address: string,
 *   number: string, page: number, hiddenIds: Set<string> }>} spans - one per
 *   rendered node, in render order: the callout range it produced, whether it is
 *   an example 条目 with a written row, that row's address, the example number
 *   its title prints, its page and the block ids its cards hid.
 * @param {CalloutDescriptor[]} callouts - the section's descriptors, in render order.
 * @returns {void}
 */
function markExampleGroups(spans, callouts) {
  /**
   * One run of consecutive example spans, flushed by the next non-example one.
   * @type {Array<{ start: number, end: number, example: boolean, address: string,
   *   number: string, page: number, hiddenIds: Set<string> }>}
   */
  let run = []
  const flush = () => {
    if (run.length === 0) return
    /** @type {string[]} */
    const blocks = []
    /** @type {Map<string, boolean>} */
    const hiddenOf = new Map()
    for (const span of run) {
      for (const descriptor of callouts.slice(span.start, span.end)) {
        // Only the entry's own callouts are its blocks: an answer callout at
        // another address and the pending placeholder belong to no card of it.
        if (descriptor.address !== span.address || descriptor.block === '') continue
        if (hiddenOf.has(descriptor.block)) continue
        hiddenOf.set(descriptor.block, span.hiddenIds.has(descriptor.block))
        blocks.push(descriptor.block)
      }
    }
    // A group the page could only partly act on is no group at all.
    if (blocks.length > 0 && blocks.length <= MAX_EXAMPLE_GROUP_BLOCKS) {
      const group = {
        blocks,
        hidden: blocks.every(id => hiddenOf.get(id) === true),
        label: exampleGroupLabelOf(run),
        // A group this branch reaches always names a block; the address is the
        // contract's fallback, kept so the key stays stable if that ever changes.
        key: blocks.length > 0 ? blocks[0] : run[0].address,
      }
      run.forEach((span, index) => {
        // The row is the entry's first callout — `entryCallouts` always pushes it
        // before any answer, and a span without one never joins a run.
        const descriptor = callouts[span.start]
        if (descriptor === undefined) return
        descriptor.exampleGroup = group
        descriptor.exampleGroupPos = run.length === 1
          ? 'only'
          : index === 0 ? 'first' : index === run.length - 1 ? 'last' : 'mid'
      })
    }
    run = []
  }
  for (const span of spans) {
    if (span.example) run.push(span)
    else flush()
  }
  flush()
}

/**
 * The group facts one rendered node contributes (2026-12-14, 片 I).
 *
 * A node joins a run only when it is an example 条目 whose own row rendered:
 * a 待写 example, a theorem, a figure, a table and a proof are all breaks. The
 * row is the node's first callout — `entryCallouts` pushes it before any answer,
 * and an entry that rendered no row (a card with no renderable block) has none.
 * The hidden set is read from the cards at the address, because the 精品 view
 * renders a hidden block as no callout at all.
 * @param {object} node - a node from {@link buildNodes}.
 * @param {number} start - the descriptor index the node's render began at.
 * @param {number} end - the descriptor index after its render.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {CalloutDescriptor[]} callouts - the section's descriptors, in render order.
 * @returns {{ start: number, end: number, example: boolean, address: string,
 *   number: string, page: number, hiddenIds: Set<string> }} the span.
 */
function exampleSpanOf(node, start, end, index, layout, hidden, callouts) {
  /** @type {{ start: number, end: number, example: boolean, address: string,
   *   number: string, page: number, hiddenIds: Set<string> }} */
  const span = { start, end, example: false, address: '', number: '', page: 0, hiddenIds: NO_HIDDEN_BLOCKS }
  if (node.type !== 'theorem') return span
  const entry = entryOf(index, node.theorem.id)
  if (entry === null) return span
  if (!isExampleEntry(entry.kind, textOf(entry.record?.kind) || entry.kind)) return span
  const address = trimOf(node.theorem.id)
  if (address === '') return span
  const row = callouts[start]
  if (row === undefined || row.address !== address || row.anchorId !== true || row.skeleton === true) return span
  /** @type {Set<string>} */
  const hiddenIds = new Set()
  for (const card of layout.theorem.get(address) ?? []) {
    for (const id of hidden(card)) hiddenIds.add(id)
  }
  // The run's header names the example by the number its title prints and by
  // its page, so both travel on the span (2026-12-14, 片 II).
  return { start, end, example: true, address, number: exampleNumberIn(entry.title), page: pageOf(entry.page), hiddenIds }
}

/**
 * Move the cards of an example run's first address below the whole run
 * (2026-12-14, 片 II).
 *
 * A run of consecutive examples is one card on the page, and the address a chat
 * round hangs on is the run's **first** one. A Q&A card written there — or the
 * answer the page's own buttons generate — would otherwise print between the
 * run's first and second example and split the very card it belongs to. The
 * row keeps its place (its 怎么用 sentence is the first example's own body), and
 * every other callout of that address moves below the run's last card: exactly
 * the order {@link renderExerciseNode} gives a 习题 group row and the reader's
 * blocks at its first problem.
 *
 * The move works on the two parallel arrays the section already keeps:
 * `chunks[0]` is its `##` heading and every later chunk is one descriptor, in
 * render order. A caller of another shape is left untouched — a page is never
 * worth a mis-addressed card.
 * @param {Array<{ start: number, end: number, example: boolean, address: string,
 *   number: string, page: number, hiddenIds: Set<string> }>} spans - one per rendered node, in render order.
 * @param {string[]} chunks - the section's chunks; `[0]` is its heading.
 * @param {CalloutDescriptor[]} callouts - the section's descriptors, in render order.
 * @returns {void}
 */
function deferExampleGroupReaderBlocks(spans, chunks, callouts) {
  if (chunks.length !== callouts.length + 1) return
  /** @type {Array<Array<{ start: number, end: number, address: string }>>} */
  const runs = []
  /** @type {Array<{ start: number, end: number, address: string }>} */
  let run = []
  for (const span of spans) {
    const row = callouts[span.start]
    const position = row === undefined ? '' : textOf(row.exampleGroupPos)
    // A run of one (`only`) is no group card: its reader block keeps the place
    // the entry always gave it.
    if (position === 'first') {
      run = [span]
      continue
    }
    if (position === 'mid' || position === 'last') {
      if (run.length === 0) continue
      run.push(span)
      if (position === 'last') {
        runs.push(run)
        run = []
      }
      continue
    }
    run = []
  }
  if (runs.length === 0) return
  const pairs = callouts.map((descriptor, index) => ({ descriptor, chunk: chunks[index + 1] }))
  /** @type {Set<number>} */
  const moving = new Set()
  /** @type {Map<number, Array<{ descriptor: CalloutDescriptor, chunk: string }>>} */
  const after = new Map()
  for (const members of runs) {
    const first = members[0]
    const last = members[members.length - 1]
    /** @type {Array<{ descriptor: CalloutDescriptor, chunk: string }>} */
    const items = []
    for (let index = first.start + 1; index < first.end; index += 1) {
      const descriptor = callouts[index]
      // The row itself is the example's own body (its 怎么用 sentence), so the
      // scan starts after it. A callout with no block or another address is not
      // this address's card: the pending placeholder owns no address, and a
      // proof's cards are already below the run.
      if (descriptor === undefined) continue
      if (descriptor.address !== first.address || descriptor.block === '') continue
      items.push(pairs[index])
      moving.add(index)
    }
    if (items.length === 0) continue
    const target = last.end - 1
    const list = after.get(target)
    if (list === undefined) after.set(target, items)
    else list.push(...items)
  }
  if (moving.size === 0) return
  /** @type {Array<{ descriptor: CalloutDescriptor, chunk: string }>} */
  const ordered = []
  pairs.forEach((pair, index) => {
    if (!moving.has(index)) ordered.push(pair)
    const extra = after.get(index)
    if (extra !== undefined) ordered.push(...extra)
  })
  callouts.length = 0
  for (const pair of ordered) callouts.push(pair.descriptor)
  chunks.length = 1
  for (const pair of ordered) chunks.push(pair.chunk)
}

/**
 * Whether a guide card is the shape written before 2026-12-14: any of
 * 条件 / 结论 / 触发 has content.
 *
 * The new shape names the passage and writes one `example` sentence (怎么用);
 * a card carrying any of the old three fields is an old card, whose `example`
 * field is the old 最小对象 and never the sentence. Reading it this way means
 * no stored card ever changes meaning under the new rule.
 * @param {unknown} block - a stored block.
 * @returns {boolean} true for an old-shape guide card.
 */
function isLegacyGuideCard(block) {
  if (!isRecord(block) || blockTypeOf(block) !== 'guide-card') return false
  const record = /** @type {Record<string, unknown>} */ (block)
  const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
  return ['condition', 'conclusion', 'trigger'].some(key => trimOf(fields[key]) !== '')
}

/**
 * The body an example 条目 prints under its headline (2026-12-14, 片 H).
 *
 * Only the new-shape card's `example` field carries it — 怎么用, one or two
 * paragraphs with the key formula kept — and it is printed as written, never cut
 * to one line. An old-shape card ({@link isLegacyGuideCard}: 条件/结论/触发, or a
 * card whose `example` is the old 最小对象) contributes nothing, and neither does
 * a card with an empty field: such an example is its headline row alone.
 * @param {object[]} guides - the visible guide cards, in card order.
 * @returns {string} the body text, or '' for none.
 */
function exampleBodyOf(guides) {
  for (const block of guides) {
    if (isLegacyGuideCard(block)) continue
    const record = /** @type {Record<string, unknown>} */ (block)
    const fields = /** @type {Record<string, unknown>} */ (isRecord(record.fields) ? record.fields : {})
    const body = trimOf(fields.example)
    if (body !== '') return wrapBareQaMath(body)
  }
  return ''
}

/**
 * The callout of an example 条目 (2026-12-14).
 *
 * An example is one title row plus the card's own `example` sentence, and since
 * 2026-12-14 (片 II) the sentence is **folded** (`> [!例子]-`): a section of
 * examples opens as its rows — what the reader needs to scan a run — and a press
 * on a row opens that example's 怎么用. The body is still the card's sentence
 * alone — one or two paragraphs, formulas kept, never the book's text and never
 * a field row. An old-shape card writes no such sentence, so its card is the
 * title row alone. The card type comes from {@link calloutKindOf}, never from a
 * literal here.
 * @param {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean }} context - item facts.
 * @param {string[]} body - the body lines.
 * @param {string} tag - the block's printed intent tag, '' for none.
 * @returns {string} the callout Markdown.
 */
function exampleCalloutMarkdown(context, body, tag) {
  const kind = calloutKindOf('guide-card', context.kind, context.sourceKind)
  const headline = headlineOf(context.label, context.page, context.pruned, tag)
  const lines = [`> [!${kind}]- ${headline}`]
  for (const line of body) lines.push(quoteLine(line))
  return lines.join('\n')
}

/**
 * Render one 条目: its skeleton row first, then its blocks in the fixed order.
 *
 * The skeleton is one callout whose headline is the printed label, the card's
 * short `name` when it wrote one, and the page (`定理 9 素域 · 第 3 页`,
 * `习题 3.1 · 第 8 页`, …). A card that quotes the book (a `guide-card` with
 * `text`) has that quote as the body — paragraph for paragraph, `**…**` kept,
 * and no field rows (2026-12-13: 定理/定义只抄原文). Otherwise the body opens
 * with **one** line of text: the source statement's first sentence
 * ({@link skeletonLineOf}) — the boss's 定理直接给原文就行了. An English statement
 * is the one exception: the row prints the guide card's Chinese `conclusion`
 * instead ({@link conclusionRowOf}), because the original is one click away in
 * the book, and keeps the statement when the card wrote none. The boss's element
 * list has no separate slot for a `guide-card`, so a legacy card's remaining
 * fields (条件/触发/最小对象, {@link pushGuideRows}) follow below the row inside
 * the same card, each its own paragraph; `结论` is printed as a field when it
 * did not become the row, so it is never printed twice. The row also owns
 * `id="addr-<address>"`, which is what the
 * chapter's main-line index links to, and — with `actions` on — the
 * 按例子的证明 / 生成习题 buttons.
 *
 * An example is the exception (2026-12-14, 片 H): its card prints the headline
 * and, for a new-shape card, the card's own `example` sentence as the body — one
 * or two paragraphs, folded under the row (2026-12-14, 片 II: 片 H 之后它先常驻，
 * 现在恢复折叠), never the book's text, and no field row ever reaching the page
 * ({@link exampleCalloutMarkdown}). An old-shape card writes no sentence and is
 * the headline row alone.
 *
 * A theorem-like entry is listed in the index as soon as it renders its
 * skeleton: the skeleton exists exactly when the entry has any content, and an
 * address with no content at all is rendered as an invisible anchor instead
 * (see {@link anchorCallouts}).
 *
 * Block-level pruning reaches the row too (N2b). The 精品 view drops the lines a
 * hidden block contributed and keeps the row itself whenever the address still
 * owns a 导读 block: hiding the guide content is not the same as having no note
 * at all, and the row is the anchor the chapter's index links to. An address
 * whose only blocks were hidden 答疑/习题 content renders nothing here and falls
 * back to the invisible anchor of {@link anchorCallouts}. The 全 view keeps
 * every block and marks it.
 *
 * When exactly one guide card built the row, the row *is* that block's
 * rendering, so its descriptor carries the block id and its hidden state and the
 * page draws the control beside the title. Two guide cards or none leave
 * `block: ''`: hiding one of them would dim text it does not own.
 * @param {string} address - the entry's source address.
 * @param {object} entry - its `buildNoteIndex` entry.
 * @param {object[]} cards - the notebook cards stored at that address.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - where to record anchors and TOC candidates, or null.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {boolean} [skeleton] - whether the page is the always-complete skeleton:
 *   an entry with nothing to show then keeps a 待写 row instead of disappearing.
 * @param {boolean} [placeholder] - whether this entry is known to have no content
 *   at all (no card of its own, no card on its proof), so its row is 待写.
 * @returns {string[]} the callouts.
 */
function entryCallouts(address, entry, cards, view, output, hidden, skeleton = false, placeholder = false) {
  const known = isNoteAddress(address)
  const reference = isTocReference(entry)
  // 2026-12-13: the note page always lists the whole chapter. An entry with no
  // card at all (or with nothing it can render) is not an invisible anchor
  // there — it is one 待写 row, so the reader sees what is not written yet.
  if (placeholder) return skeletonRowCallouts(address, entry, output)
  // 2026-12-13: a card may hang a short name on its 条目 (「定理 4.1.1 素域」);
  // the label is the book's own unless the card wrote one, so every note that
  // predates the field reads exactly as before.
  const label = labelWithName(entry.title, guideNameOf(cards))
  const context = {
    label,
    page: entry.page,
    kind: entry.kind,
    sourceKind: textOf(entry.record?.kind) || entry.kind,
    pruned: view === 'full' && cards.some(card => isPruned(card)),
    address: known ? address : '',
    known: true,
    reference,
    tocLabel: reference ? oneLine(label) : '',
  }
  /** Whether this 条目 is an example: its headline plus the card's own sentence (2026-12-14, 片 H). */
  const example = isExampleEntry(entry.kind, context.sourceKind)
  const statement = skeletonLineOf(entry.record?.statement)
  /** Whether the row should print the card's Chinese conclusion instead. */
  const english = looksEnglish(entry.record?.statement)
  /** The row of an English entry: the first guide card's conclusion, or ''. */
  let conclusion = ''
  /** The guide cards whose fields follow the row. */
  const guides = []
  const rest = []
  /** @type {Array<{ block: object, hidden: boolean }>} */
  const row = []
  let guide = false
  let shows = false
  // A card whose blocks are all retired (a stored 推导 or 习题 card) is no card at
  // all: it prints no row of its own (2026-12-14).
  const stored = Array.isArray(cards) ? cards : []
  const live = stored.filter(card => (Array.isArray(card.blocks) ? card.blocks : [])
    .some(block => !RETIRED_TYPES.has(blockTypeOf(block))))
  // A card that only held a retired block is no card; an entry with *no* card is a
  // different case (its proof may carry the reader's content), so only the first
  // returns here.
  if (stored.length > 0 && live.length === 0) {
    if (!skeleton || isExerciseEntry(entry)) return []
    return skeletonRowCallouts(address, entry, output)
  }
  for (const card of live.length > 0 ? live : stored) {
    const hiddenIds = hidden(card)
    for (const block of orderedBlocks(card)) {
      const type = blockTypeOf(block)
      // A retired block is not content: it renders nothing and must not make the
      // entry claim it has a note (2026-12-14).
      if (RETIRED_TYPES.has(type)) continue
      const id = blockIdOf(block)
      const isHidden = id !== '' && hiddenIds.has(id)
      if (GUIDE_TYPES.has(type)) guide = true
      if (type !== 'guide-card') {
        rest.push({ block, hidden: isHidden })
        // A link-only exercise block renders as the card that opens its product,
        // so it is content for the 精品 view too (2026-12-13).
        if (!isHidden || view === 'full') {
          shows = shows || blockLines(block) !== null || blockLinkOf(block) !== ''
        }
        continue
      }
      const lines = blockLines(block)
      if (lines === null) continue
      if (isHidden && view === 'polished') continue
      row.push({ block, hidden: isHidden })
      if (conclusion === '') conclusion = conclusionRowOf(block)
      guides.push(block)
      shows = true
    }
  }
  // The one row of a skeleton. A card written since 2026-12-13 quotes the book
  // itself: its `text` is the whole statement, paragraph for paragraph and with
  // the key places in bold, so that quote is the body and neither the 80-char
  // excerpt nor the field rows print. A card from before the change keeps the
  // old row: the statement as the book wrote it, or — for an English statement —
  // the card's own Chinese sentence, followed by the card's fields.
  /** The guide cards that quote the book, in card order. */
  const quoted = guides.filter(block => hasBlockText(block))
  const usedConclusion = quoted.length === 0 && english && conclusion !== ''
  const details = []
  // 2026-12-14 (片 H): an example prints no field row at all — its body is the
  // card's own `example` sentence and nothing else.
  if (!example && quoted.length === 0) {
    for (const block of guides) pushGuideRows(block, details, !usedConclusion)
  }
  const body = []
  if (example) {
    // The body is the card's own sentence, never the book's text and never a
    // field row: an old-shape card contributes nothing, so its example is the
    // headline row alone. Every line break stays, so a `$$…$$` formula keeps its
    // own line.
    pushText(body, exampleBodyOf(guides))
  } else if (quoted.length > 0) {
    const definition = context.sourceKind === 'def' || context.kind === 'def' || context.kind === 'definition'
    for (const block of quoted) {
      const text = wrapBareQaMath(stripGuideTextLabel(/** @type {{ text?: unknown }} */ (block).text))
      if (definition) pushDefinitionText(body, text)
      else pushText(body, text)
    }
  } else {
    if (usedConclusion) body.push(conclusion)
    else if (statement !== '') body.push(statement)
    if (details.length > 0 && body.length > 0) body.push(PARAGRAPH_BREAK)
    body.push(...details)
  }
  // The skeleton row is what an 条目 is: it exists for a source address that has
  // note content. In the 精品 view a fully hidden 答疑/习题 card is no content —
  // the row goes too and the address keeps only its invisible anchor. A hidden
  // 导读 block is different: the row stays and prints its title and excerpt only.
  if (view === 'polished' && live.length > 0 && !shows && !guide) {
    return skeleton ? skeletonRowCallouts(address, entry, output) : []
  }
  const rowBlock = row.length === 1 ? row[0] : null
  // One guide card built the row, so its intent tag (if it carries one) belongs
  // on the row exactly as {@link renderCallout} would put it there; two cards
  // share the row and neither's tag may speak for it.
  const tag = rowBlock === null ? '' : intentLabelOf(rowBlock.block)
  const chunks = [example
    ? exampleCalloutMarkdown(context, body, tag)
    : calloutMarkdown('guide-card', context, body, tag)]
  const recorded = known ? address : ''
  if (output !== null) {
    output.callouts.push({
      address: recorded,
      anchorId: known,
      block: rowBlock === null ? '' : blockIdOf(rowBlock.block),
      hidden: rowBlock !== null && rowBlock.hidden,
      link: '',
    })
    if (known) {
      output.rendered.add(address)
      if (context.tocLabel !== '') {
        output.toc.push({ kind: 'card', label: context.tocLabel, anchor: `${ADDRESS_ANCHOR_PREFIX}${address}` })
      }
    }
  }
  for (const item of rest) {
    if (item.hidden && view === 'polished') continue
    const chunk = renderCallout(item.block, context)
    if (chunk === '') continue
    chunks.push(chunk)
    if (output !== null) {
      pushCallout(output.callouts, {
        address: recorded,
        anchorId: false,
        block: blockIdOf(item.block),
        hidden: item.hidden,
        link: blockLinkOf(item.block),
      }, item.block)
    }
  }
  return chunks
}

/**
 * The invisible anchor of a source address that has no note content.
 *
 * The note page must still answer `#addr-<address>` and a parent pane's
 * `pdfdesk:focus-address` for that address, so it is rendered as an empty
 * callout of the `锚` type. `html-render.js` styles that type as a zero-height
 * box whose children are not painted: no visual space, but a real `id` in the
 * document and a descriptor in the same list every other card uses. Raw HTML is
 * not an option — the renderer parses with `html: false`, so a literal
 * `<a id="addr-…"></a>` in the Markdown would print as text.
 *
 * The headline is the address's printed label so the Markdown stays readable;
 * nothing of it reaches the page.
 * @param {string} address - a source address.
 * @param {object} entry - its `buildNoteIndex` entry.
 * @param {ProjectionOutput | null} output - where to record the anchor.
 * @returns {string[]} the one callout, or [] for an unusable address.
 */
function anchorCallouts(address, entry, output) {
  if (!isNoteAddress(address)) return []
  if (output !== null) {
    output.callouts.push({ address, anchorId: true, block: '', hidden: false, link: '' })
  }
  return [`> [!${ANCHOR_KIND}] ${headlineOf(entry.title, entry.page, false)}`]
}

/**
 * The one row of an entry that has no note content yet.
 *
 * The skeleton page lists every source section and every 条目 before any card
 * exists (2026-12-13: 第一次生成只出索引信息，骨架要秒出), so an entry the
 * chapter has not written is drawn as a quiet placeholder instead of the
 * statement excerpt a written entry opens with: its printed label and page as
 * the headline, and one `待写` line as the body. The row owns the same
 * `id="addr-<address>"` a written entry does — the address is fixed by the
 * source and never by the cards, so a preview polling while a task streams
 * keeps every anchor stable — and its descriptor says `skeleton: true`, which
 * tells the renderer to draw no 按例子的证明 / 生成习题 button and no block
 * control: there is nothing yet for those actions to act on.
 * @param {string} address - the entry's source address.
 * @param {object} entry - its `buildNoteIndex` entry.
 * @param {ProjectionOutput | null} output - where to record the row.
 * @returns {string[]} the one callout, or [] for an unusable address.
 */
function skeletonRowCallouts(address, entry, output) {
  if (!isNoteAddress(address)) return []
  // 2026-12-14 (T-109): an exercise address is carried by its 「习题一」 product
  // card, never by one 待写 row per problem. The index kind of a `thm-exr-…`
  // record is `exercise`, so this is the same rule the covered-exercise path
  // already applies — but the placeholder path used to bypass it and printed
  // 习题 4 / 5 / 6 … as separate skeleton cards.
  if (isExerciseEntry(entry)) return []
  const sourceKind = textOf(entry.record?.kind) || entry.kind
  const kind = calloutKindOf('guide-card', entry.kind, sourceKind)
  const label = labelWithName(entry.title, '')
  if (output !== null) {
    output.callouts.push({ address, anchorId: true, block: '', hidden: false, link: '', skeleton: true })
    output.rendered.add(address)
    const tocLabel = oneLine(label)
    if (tocLabel !== '') {
      output.toc.push({ kind: 'card', label: tocLabel, anchor: `${ADDRESS_ANCHOR_PREFIX}${address}` })
    }
  }
  return [[
    `> [!${kind}] ${headlineOf(label, entry.page, false)}`,
    quoteLine(SKELETON_PLACEHOLDER),
  ].join('\n')]
}

/**
 * The label of one section's 待写 习题 group (2026-12-13): `习题一` for the
 * chapter's first section, `习题二` for the second, and so on.
 *
 * The section's own number decides the ordinal when it carries one
 * (`4.1` → 一, `4.2` → 二), so a group keeps its name even when an earlier
 * section is missing; a section without a number falls back to its appearance
 * order (`order`), exactly the order the document renders its sections in.
 * Exported for `exercise-page.js` (2026-12-14): the Host names a group's product
 * with the very label this row prints, and one rule must serve both.
 * @param {object} section - a source section.
 * @returns {string} the printed group label.
 */
export function skeletonExerciseLabelOf(section) {
  if (trimOf(section?.id) === OPENING_EXERCISE_SECTION_ID) return '章首练习'
  const number = trimOf(section.number)
  const tail = number.includes('.') ? number.slice(number.lastIndexOf('.') + 1) : number
  const ordinal = tail === '' ? 0 : Math.trunc(Number(tail))
  const value = Number.isFinite(ordinal) && ordinal >= 1 ? ordinal : sectionOrder(section, 0) + 1
  return `${EXERCISE_GROUP_KIND}${chineseNumberOf(value)}`
}

/**
 * The one 待写 row a section's unwritten 习题 entries share (2026-12-13).
 *
 * A chapter's exercise block is one run of problems (习题 1 … 10), so the
 * skeleton lists the run as one row named after its section (`习题一`,
 * `习题二`, …) instead of one row per problem. The row stands where the run's
 * first problem sits and owns that address's anchor; the run's other problems
 * render no row and no index entry of their own. A 条目 the source has already
 * written still renders its own content, exactly as before. A run covered by a
 * produced exercise page is represented by that page's one link row instead
 * ({@link renderExerciseNode}), so no duplicate group row is printed.
 * 2026-12-14: the descriptor also carries the run's own addresses
 * (`exercises`), so the page's 习题 circle can ask the exercise session for this
 * section's problems only — it used to send 「本章习题」 and the model wrote the
 * whole chapter.
 * @param {object} section - the section owning the run.
 * @param {string} address - the run's first problem.
 * @param {ProjectionOutput | null} output - where to record the row.
 * @param {string[]} [exercises] - every exercise address of the run, in book order.
 * @returns {string[]} the one callout, or [] for an unusable address.
 */
function skeletonExerciseRowCallouts(section, address, output, exercises = []) {
  if (!isNoteAddress(address)) return []
  const label = skeletonExerciseLabelOf(section)
  if (output !== null) {
    const list = exercises.filter(item => isNoteAddress(item))
    output.callouts.push(list.length === 0
      ? { address, anchorId: true, block: '', hidden: false, link: '', skeleton: true, label }
      : { address, anchorId: true, block: '', hidden: false, link: '', skeleton: true, label, exercises: list })
    output.rendered.add(address)
    output.toc.push({ kind: 'card', label, anchor: `${ADDRESS_ANCHOR_PREFIX}${address}` })
  }
  return [[
    `> [!${EXERCISE_GROUP_KIND}] ${label}`,
    quoteLine(SKELETON_PLACEHOLDER),
  ].join('\n')]
}

/**
 * Whether one node is an unwritten 习题 entry the skeleton would print a row
 * for: a theorem-family `exr` with no card, on the always-complete page.
 * @param {object} node - a node from {@link buildNodes}.
 * @returns {boolean} true when the node belongs in its section's 习题 group row.
 */
function isSkeletonExerciseNode(node) {
  return node.type === 'theorem' && node.placeholder === true
    && textOf(node.theorem.kind) === 'exr'
}

/**
 * Whether a card has at least one block this projection can show.
 * @param {unknown} card - a notebook card.
 * @returns {boolean} true when the card renders something.
 */
function renderableCard(card) {
  if (!isRecord(card)) return false
  const record = /** @type {{ blocks?: unknown }} */ (card)
  for (const block of Array.isArray(record.blocks) ? record.blocks : []) {
    if (blockLines(block) !== null) return true
    // A block whose whole content is the product it opens (the client's
    // 「加载习题」 writes exactly that: a title and a `link`, no text) still
    // renders — as the link card `renderBlockquoteOpen` turns clickable. Without
    // this a notebook of only linked exercises would read as the empty state.
    if (blockLinkOf(block) !== '') return true
  }
  return false
}

/**
 * The context for one card at one source entry.
 * @param {object} card - the card.
 * @param {{ title: string, page: number, kind: string, family: string, record?: object }} entry - its source entry.
 * @param {'full' | 'polished'} view - the view.
 * @returns {{ label: string, page: number, kind: string, sourceKind: string, pruned: boolean, address: string, known: boolean, reference: boolean, tocLabel: string }} the context.
 */
function contextOf(card, entry, view) {
  const reference = isTocReference(entry)
  return {
    label: entry.title,
    page: entry.page,
    kind: entry.kind,
    sourceKind: textOf(entry.record?.kind) || entry.kind,
    pruned: view === 'full' && isPruned(card),
    address: trimOf(card.address),
    known: true,
    reference,
    tocLabel: reference ? oneLine(entry.title) || trimOf(card.address) : '',
  }
}

/**
 * The entry owning one address, or null when the source has none.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {unknown} address - a card address.
 * @returns {object | null} the entry.
 */
function entryOf(index, address) {
  const value = trimOf(address)
  return value === '' ? null : index.byAddress.get(value) ?? null
}

/**
 * Group renderable cards by the address family they belong to.
 *
 * A `step-*` card is dropped here rather than grouped: a step is a fragment of
 * the book's proof, a notebook carries no proof body, and the reader's own
 * content on a step has no 条目 to hang under ({@link NO_CARD_FAMILIES}).
 * @param {object[]} cards - renderable cards.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @returns {{ section: Map<string, object[]>, theorem: Map<string, object[]>,
 *   proof: Map<string, object[]>, figure: Map<string, object[]>,
 *   table: Map<string, object[]>, unknown: object[] }} the layout.
 */
function layoutCards(cards, index) {
  /** @type {{ section: Map<string, object[]>, theorem: Map<string, object[]>,
   *   proof: Map<string, object[]>, figure: Map<string, object[]>,
   *   table: Map<string, object[]>, unknown: object[] }} */
  const layout = {
    section: new Map(),
    theorem: new Map(),
    proof: new Map(),
    figure: new Map(),
    table: new Map(),
    unknown: [],
  }
  const push = (map, address, card) => {
    const list = map.get(address)
    if (list === undefined) map.set(address, [card])
    else list.push(card)
  }
  for (const card of cards) {
    const entry = entryOf(index, card.address)
    if (entry !== null && NO_CARD_FAMILIES.has(entry.family)) continue
    const map = entry === null ? undefined : layout[entry.family]
    if (map === undefined) {
      layout.unknown.push(card)
      continue
    }
    push(map, trimOf(card.address), card)
  }
  return layout
}

/**
 * The parsed section start pages, corrected for a section heading OCR never saw
 * (2026-12-17, 袁荣 c06 §6.2).
 *
 * `sections[].page` is the page of the first line the parser accepted as the
 * section's heading. A printed book repeats its section title in the running
 * header of later pages; when OCR loses the page that carries the real heading,
 * the first running-header line becomes the section start instead. Everything
 * printed between the previous section's last text and that header page then
 * sits before the declared start and the page-only rule hands it to the
 * previous section: c06's 定义 6.2–6.4 and 例 6.1 on p5 were filed under §6.1
 * because §6.2's heading (p4) came back as `（本页无文本）` and its first text
 * was the p6 running header `§6.2 Lyapunov稳定性`.
 *
 * A source record carries no heading provenance, so a start is moved only when
 * the page layout makes the lost-heading reading the plausible one:
 *  - the previous section's records immediately before the declared start `P`
 *    are a detached band on the single page `P-1`, carrying at least two
 *    numbered, non-exercise records — one of them numbered as this section
 *    (equal to, or dotted under, the section's own number: `定义 6.2` on the
 *    band page is the section-6.2 evidence);
 *  - at least one page with no record separates that band from the previous
 *    section's earlier records (the lost heading page is that gap).
 * The whole band on `P-1` then moves to this section as one page, never record
 * by record. Sections whose stored page is already the heading page — including
 * sections that open on the same page as the previous section's tail — keep
 * their stored pages exactly. Exercise records (`exr`) are not evidence here:
 * their runs already have their own inheritance rule
 * ({@link exerciseSectionIdsOf}). Real-library scan (2026-12-17): among all
 * stored sources only 袁荣 c06 §6.2 meets these conditions; c05 §5.2, 卓里奇
 * c17/c18, Serre and the rest keep their existing placement.
 * @param {object[]} theorems - source theorem records, in document order.
 * @param {object[]} sections - source sections, any order (sorted here like the
 *   projection's own section order).
 * @returns {object[]} the sections in document order; corrected sections are
 *   shallow copies, so the stored source is never mutated.
 */
export function effectiveSectionsOf(theorems, sections) {
  const ordered = (Array.isArray(sections) ? sections : [])
    .filter(isRecord)
    .map((section, position) => ({ section, position }))
    .sort((left, right) => {
      const order = sectionOrder(left.section, left.position) - sectionOrder(right.section, right.position)
      if (order !== 0) return order
      const leftPage = pageKey(left.section.page)
      const rightPage = pageKey(right.section.page)
      if (leftPage === rightPage) return 0
      return leftPage < rightPage ? -1 : 1
    })
    .map(item => item.section)
  if (ordered.length < 2) return ordered
  // Only non-exercise records are evidence: an exercise run belongs to the
  // section its printed block opened in, and that is decided elsewhere.
  const records = (Array.isArray(theorems) ? theorems : []).filter(record => (
    isRecord(record) && trimOf(record.kind) !== 'exr' && pageOf(record.page) > 0
  ))
  /** @type {Map<string, number>} */
  const starts = new Map()
  for (let index = 1; index < ordered.length; index += 1) {
    const section = ordered[index]
    const page = pageOf(section.page)
    const sectionNumber = trimOf(section.number)
    const previousStart = pageOf(ordered[index - 1].page)
    if (sectionNumber === '' || page < 2 || previousStart === 0 || previousStart >= page) continue
    const before = records.filter(record => {
      const recordPage = pageOf(record.page)
      return recordPage >= previousStart && recordPage < page
    })
    if (before.length === 0) continue
    const band = before.filter(record => pageOf(record.page) === page - 1)
    if (band.length === 0) continue
    const earlier = before.filter(record => pageOf(record.page) < page - 1)
    if (earlier.length === 0) continue
    const earlierLast = earlier.reduce((latest, record) => Math.max(latest, pageOf(record.page)), 0)
    // At least one page with no record lies between the previous section's
    // earlier content and the band: the page that should have carried the heading.
    if (page - 1 - earlierLast < 2) continue
    // One stray unnumbered item is not enough: a missed section opening is a
    // run of numbered statements printed together on that page.
    const numbered = band.filter(record => trimOf(record.number) !== '')
    if (numbered.length < 2) continue
    // The band must also name this section: `6.2` / `6.2.x` under §6.2. A
    // previous section's own tail (e.g. `定理 5.2` at the end of §5.1) does not
    // count, which is what keeps ordinary page-tails in their own section.
    const opened = band.some(record => {
      const number = trimOf(record.number)
      return number === sectionNumber || number.startsWith(`${sectionNumber}.`)
    })
    if (!opened) continue
    const id = trimOf(section.id)
    if (id !== '') starts.set(id, page - 1)
  }
  if (starts.size === 0) return ordered
  return ordered.map(section => {
    const start = starts.get(trimOf(section.id))
    return start === undefined ? section : { ...section, page: start }
  })
}

/**
 * The source section a page belongs to: the last section starting at or before
 * the page, in section order. The parser starts a new section at its heading,
 * so this reconstructs the chapter's containment without a stored section id.
 * Callers that start from a stored `ChapterSource` pass the sections through
 * {@link effectiveSectionsOf} first; the corrected page corrects every page
 * lookup made here and in {@link sectionForTheorem}.
 * @param {number} page - 1-based page, 0 when unknown.
 * @param {object[]} sections - sections sorted by `order` (effective starts).
 * @returns {object | null} the section, or null.
 */
function sectionForPage(page, sections) {
  if (page === 0) return null
  let chosen = null
  for (const section of sections) {
    const start = pageOf(section.page)
    if (start > 0 && start <= page) chosen = section
  }
  return chosen
}

/**
 * The section a theorem belongs to.
 *
 * The source record has no theorem→section field, so page-only containment
 * would move a theorem that sits above a section heading on the same page into
 * the *next* section. Two cheap, source-derived hints fix the common cases:
 * the collision suffix `-s2.3` the parser writes into restarted ids, and a
 * dotted theorem number (`2.1.5` belongs under `2.1`, not just `2`). A hint is
 * only trusted when the section starts at or before the theorem's page; the
 * page fallback still covers unnumbered and unusual ids.
 * Exported for `exercise-page.js` (2026-12-14): a group is "the exercises of one
 * section", so the Host groups problems with the very rule this projection
 * places a theorem by, never with a second copy of it.
 * @param {object} theorem - a source theorem.
 * @param {object[]} sections - sections sorted by `order`, ideally the copies
 *   from {@link effectiveSectionsOf} so a lost heading page is already fixed.
 * @returns {object | null} the section, or null.
 */
export function sectionForTheorem(theorem, sections) {
  const page = pageOf(theorem.page)
  if (page === 0) return null
  // The parser records the section whose exercise heading opened an `exr`
  // block. Unlike a page or an id suffix this stays exact when a block ends
  // and the next section starts on the same page (`习题6.1` then `§6.2` on
  // 袁荣 c06 p4). Records written before this optional hint still use the
  // page/suffix fallbacks below.
  const exerciseSectionId = trimOf(theorem.sectionId)
  if (exerciseSectionId !== '') {
    const owned = sections.find(section => trimOf(section.id) === exerciseSectionId)
    if (owned !== undefined) return owned
  }
  const idHint = /-s([0-9][0-9.]*)(?:-|$)/u.exec(textOf(theorem.id))
  if (idHint !== null) {
    for (const section of sections) {
      const start = pageOf(section.page)
      if (trimOf(section.number) === idHint[1] && start > 0 && start <= page) return section
    }
  }
  const number = trimOf(theorem.number)
  if (number.includes('.')) {
    let best = null
    let bestLength = -1
    for (const section of sections) {
      const sectionNumber = trimOf(section.number)
      const start = pageOf(section.page)
      if (sectionNumber === '' || start === 0 || start > page) continue
      if (!number.startsWith(`${sectionNumber}.`)) continue
      if (sectionNumber.length <= bestLength) continue
      best = section
      bestLength = sectionNumber.length
    }
    if (best !== null) return best
  }
  return sectionForPage(page, sections)
}

/**
 * The address family of one exercise record: everything after its number.
 *
 * A chapter's exercise block is printed as one run whose records share an
 * address shape — `thm-exr-1` … `thm-exr-8`, or `thm-exr-1-s6` … for a later
 * section — so the family is the id with its own number cut out (`''`, `-s6`,
 * `-s6-2`). An id outside that shape gets a family nobody else can share, which
 * guarantees it never inherits a neighbour's section.
 * @param {unknown} record - a source 条目.
 * @returns {string} the family.
 */
function exerciseFamilyOf(record) {
  const recordOf = /** @type {{ id?: unknown, number?: unknown } | null} */ (isRecord(record) ? record : null)
  if (recordOf === null) return ''
  const id = trimOf(recordOf.id)
  const number = trimOf(recordOf.number)
  if (id === '' || number === '') return ''
  const suffix = id.startsWith('thm-') && id.endsWith(`-${number}`) ? id.slice('thm-'.length, id.length - number.length - 1) : ''
  return suffix === '' ? `#${id}` : suffix
}

/**
 * The section one exercise record belongs to, following the printed run.
 *
 * A block's last problem can sit on the very page the next section opens on —
 * `thm-exr-8` is printed on p16, where §2 starts — so the page rule alone gives
 * that problem to §2 and splits one block into 「习题一 7 题 + 习题二 1 题」
 * (2026-12-14, user-reported: 「有 8 道题但是只显示七道题」). The run is the
 * source's own order: a record that follows another exercise record of the same
 * address family and a greater number belongs to that record's section. A
 * number that restarts (1 after 8) is a new block and falls back to the page
 * rule, which is what keeps two adjacent sections apart.
 * @param {unknown} record - the exercise record.
 * @param {object[]} sections - source sections in document order.
 * @param {unknown} previous - the exercise record printed just before it, or null.
 * @param {object | null} [previousSection] - the section the previous record was
 *   actually placed in (itself possibly inherited). When absent the previous
 *   record's own page rule is used, which only reaches one problem past a
 *   section boundary.
 * @returns {object | null} the owning section.
 */
export function exerciseSectionOf(record, sections, previous, previousSection = null) {
  const run = isRecord(previous) ? previous : null
  if (run !== null && exerciseFamilyOf(run) === exerciseFamilyOf(record)) {
    const number = Number(trimOf(/** @type {{ number?: unknown }} */ (record).number))
    const previousNumber = Number(trimOf(/** @type {{ number?: unknown }} */ (run).number))
    if (Number.isFinite(number) && Number.isFinite(previousNumber) && number > previousNumber) {
      // Carry the previous record's placed section forward, not the section
      // its page alone would name: §2 can open on the same page as the last
      // three problems of 习题一, and re-reading the page rule for #5 would
      // hand #6 and #7 to 习题二 (卓里奇 c17, 2026-12-14).
      const inherited = isRecord(previousSection) ? previousSection : sectionForTheorem(run, sections)
      if (inherited !== null) return inherited
    }
  }
  return sectionForTheorem(record, sections)
}

/**
 * Every exercise record's section, keyed by its address (2026-12-14).
 *
 * One pass in the source's own order, so every caller — the address ownership,
 * the node placement and the Host's exercise groups — agrees on where a printed
 * block begins and ends. See {@link exerciseSectionOf} for why a printed block
 * must not be split by the page rule. The section starts are normalized through
 * {@link effectiveSectionsOf} first, so exercise groups and the projection read
 * the same page correction for a heading OCR lost.
 * @param {object[]} theorems - the source's theorem records, in document order.
 * @param {object[]} sections - source sections in document order.
 * @returns {Map<string, string>} address → its owning section's id.
 */
export function exerciseSectionIdsOf(theorems, sections) {
  // Correct a heading page OCR never saw before any exercise record is placed
  // (see {@link effectiveSectionsOf}); exercise groups and the projection must
  // read the very same effective starts.
  const effective = effectiveSectionsOf(theorems, sections)
  /** @type {Map<string, string>} */
  const mapped = new Map()
  let previous = null
  let previousSection = null
  for (const record of Array.isArray(theorems) ? theorems : []) {
    if (!isRecord(record)) continue
    if (trimOf(record.kind) !== 'exr') continue
    const section = exerciseSectionOf(record, effective, previous, previousSection)
    previous = record
    previousSection = section
    const id = trimOf(record.id)
    const sectionId = section === null ? '' : trimOf(section.id)
    if (id !== '' && sectionId !== '') mapped.set(id, sectionId)
  }
  return mapped
}

/**
 * The source addresses each section owns, in index order.
 *
 * The projection renders a card where the source record it belongs to sits, and
 * a section that renders nothing at all is dropped. Every address a rendered
 * section owns but whose cards produced no callout is what
 * {@link anchorCallouts} keeps as an invisible anchor, so a deep link into any
 * address of a rendered section still lands somewhere. Addresses whose section
 * does not render are not anchored: there is no heading for them to sit under.
 *
 * The placement mirrors the node walk: a theorem goes to the section its
 * page/number/suffix hints at, a proof follows its theorem, and a figure, table
 * or section card follows its page. A step address is never anchored — the
 * projection does not render steps at all — and neither is a proof's own address
 * ({@link NO_ANCHOR_FAMILIES}): a proof shows up only through the cards written
 * on it, so an anchor without one would be a click into nothing.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object[]} sections - sections in document order.
 * @returns {Map<string, string[]>} section id → addresses.
 */
function sectionAddresses(index, sections) {
  /** @type {Map<string, string[]>} */
  const owned = new Map()
  const add = (section, address) => {
    if (section === null) return
    const id = trimOf(section.id)
    if (id === '') return
    const list = owned.get(id)
    if (list === undefined) owned.set(id, [address])
    else list.push(address)
  }
  // One map decides every exercise's section, so a block that runs past its
  // section's page keeps that section (see {@link exerciseSectionIdsOf}).
  const exerciseSectionIds = exerciseSectionIdsOf(index.theorems, sections)
  for (const [address, entry] of index.byAddress) {
    if (!isNoteAddress(address)) continue
    if (NO_ANCHOR_FAMILIES.has(entry.family)) continue
    if (entry.family === 'section') {
      add(entry.record, address)
      continue
    }
    if (entry.family === 'theorem') {
      const exercise = textOf(entry.kind) === 'exercise'
      const sectionId = exercise ? exerciseSectionIds.get(address) ?? '' : ''
      const section = exercise
        ? (sectionId === '' ? null : sections.find(item => trimOf(item.id) === sectionId) ?? null)
        : sectionForTheorem(entry.record, sections)
      add(section, address)
      continue
    }
    const theorem = /** @type {object | null} */ (isRecord(entry.theorem) ? entry.theorem : null)
    if (theorem !== null) {
      add(sectionForTheorem(theorem, sections), address)
      continue
    }
    add(sectionForPage(entry.page, sections), address)
  }
  return owned
}

/**
 * Sort key for a node inside one section: page, then family rank, then source order.
 * @param {object} left - first node.
 * @param {object} right - second node.
 * @returns {number} the comparison.
 */
function compareNode(left, right) {
  // 2026-12-14: a section's 习题 run always closes the section, whatever page
  // its first record happens to share with the section's first 条目 (卓里奇
  // §2 records 习题二 on the same page as 例 1, which used to put the 习题 group
  // above the examples). Two exr nodes still sort by page among themselves.
  const leftExercise = isExerciseNode(left) ? 1 : 0
  const rightExercise = isExerciseNode(right) ? 1 : 0
  if (leftExercise !== rightExercise) return leftExercise - rightExercise
  const leftPage = pageKey(left.page)
  const rightPage = pageKey(right.page)
  if (leftPage !== rightPage) return leftPage < rightPage ? -1 : 1
  const rank = (NODE_RANK.get(left.type) ?? 9) - (NODE_RANK.get(right.type) ?? 9)
  if (rank !== 0) return rank
  return left.order - right.order
}

/**
 * Whether one node is a 习题 (an `exr` theorem-family record).
 * @param {object} node - a node from {@link buildNodes}.
 * @returns {boolean} true for an exercise node.
 */
function isExerciseNode(node) {
  return node.type === 'theorem' && textOf(node.theorem?.kind) === 'exr'
}

/**
 * Sort key for a card the source cannot place: page, then address.
 * @param {object} left - first card.
 * @param {object} right - second card.
 * @returns {number} the comparison.
 */
function compareUnknown(left, right) {
  const leftPage = pageKey(left.page)
  const rightPage = pageKey(right.page)
  if (leftPage !== rightPage) return leftPage < rightPage ? -1 : 1
  return compareText(trimOf(left.address), trimOf(right.address))
}

/**
 * Render the cards the reader wrote at one proof's address.
 *
 * A notebook carries no proof body (2026-12-13: 笔记里不给证明，只给「按例子的
 * 证明」), so nothing of the book's proof is printed here. What a reader wrote on
 * a `proof-*` address — a Q&A card, a stuck point, a simple exercise — is the
 * reader's own content and still renders, under the same 证明（定理 …） headline
 * the address gives it.
 * @param {object} proof - the source proof.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @returns {string[]} callout chunks.
 */
function renderProofCards(proof, index, layout, view, output, hidden) {
  const proofEntry = entryOf(index, proof.id)
  if (proofEntry === null) return []
  const chunks = []
  for (const card of layout.proof.get(proof.id) ?? []) {
    chunks.push(...cardCallouts(card, contextOf(card, proofEntry, view), view, output, hidden))
  }
  return chunks
}

/**
 * The one row a grouped exercise product prints (2026-12-13).
 *
 * The row stands where the group's first problem would sit: the group's label
 * and that problem's page as the headline, and one body line naming the product.
 * The descriptor's `link` is what makes the whole card the control that opens
 * the produced page (`html-render.js` adds the bridge attributes), so the body
 * needs no link of its own and the renderer's self-link pass never sees it.
 * @param {{ label: string, page: number, addresses: string[] }} group - the exercise plan's group.
 * @returns {string} the callout Markdown.
 */
function exerciseGroupMarkdown(group) {
  const count = Array.isArray(group.addresses) ? group.addresses.length : 0
  const target = group !== null && typeof group === 'object' && group.textbook === true
    ? `打开《章节习题 · ${group.label}》`
    : `打开《${group.label} 解答》`
  return [
    `> [!${EXERCISE_GROUP_KIND}] ${headlineOf(group.label, group.page, false)}`,
    quoteLine(`本节有 ${count} 道习题 · ${target}`),
  ].join('\n')
}

/**
 * Whether one block of a covered exercise address still prints (2026-12-13).
 *
 * The produced page *is* the 习题 entry and its solution cards, so the entry's
 * skeleton row (`guide-card`) and every `exercise` block are represented by the
 * group row instead. What the reader wrote there for their own sake — a Q&A
 * card, a stuck point — is not the exercise, so it keeps printing under the
 * address as before.
 * @param {object} block - a stored block.
 * @returns {boolean} true when the block is not the exercise entry's own.
 */
function keepsExerciseReaderBlock(block) {
  const type = blockTypeOf(block)
  return type !== 'exercise' && type !== 'guide-card'
}

/**
 * Render one covered 习题 node: the group's one row, then the reader's own
 * blocks at this address.
 *
 * The summary row is emitted once per product, at the first covered problem the
 * document walk reaches, regardless of old per-problem exercise blocks already
 * stored in the notebook. The group's other problems render nothing of their
 * own (no skeleton row, no `exercise` card, no TOC entry, no invisible anchor)
 * and keep only the cards the reader wrote on them. The row's descriptor carries
 * `anchorId: false` so `html-render.js` draws no 按例子的证明 / 生成习题 buttons;
 * the row is the control that opens the product, not a 条目.
 * @param {object} node - a theorem node whose address a product covers.
 * @param {object} group - the product covering it.
 * @param {{ byAddress: Map<string, object>, groups: object[], emitted: Set<string> } | null} plan - the exercise plan, or null.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @returns {string[]} callout chunks.
 */
function renderExerciseNode(node, group, plan, index, layout, view, output, hidden) {
  const chunks = []
  if (plan !== null && !plan.emitted.has(group.stem)) {
    plan.emitted.add(group.stem)
    chunks.push(exerciseGroupMarkdown(group))
    if (output !== null) {
      output.callouts.push({
        address: group.first,
        anchorId: false,
        block: '',
        hidden: false,
        link: group.stem,
        label: group.label,
        // 2026-12-14: the product row's 习题 circle regenerates exactly the
        // problems this product covers, never the whole chapter.
        exercises: group.addresses.slice(),
      })
      output.toc.push({ kind: 'card', label: group.label, link: group.stem, address: group.first })
    }
  }
  const theoremEntry = entryOf(index, node.theorem.id)
  if (theoremEntry !== null) {
    for (const card of layout.theorem.get(node.theorem.id) ?? []) {
      const context = contextOf(card, theoremEntry, view)
      chunks.push(...cardCallouts(card, context, view, output, hidden, keepsExerciseReaderBlock))
    }
  }
  if (node.proof !== null) chunks.push(...renderProofCards(node.proof, index, layout, view, output, hidden))
  return chunks
}

/**
 * Render one theorem node: its 条目 (skeleton row + blocks), then the cards at
 * its proof's address.
 *
 * The proof's own steps are not part of a notebook, so no step address is
 * rendered or anchored; the proof address keeps only what the reader wrote on
 * it ({@link renderProofCards}).
 * @param {object} node - a theorem node.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {boolean} [skeleton] - whether a 条目 with no content keeps a 待写 row.
 * @param {Map<string, Array<'walk' | 'check'>> | null} [pending] - the answers
 *   a live task is still generating (2026-12-14, 片 E), each rendered as one
 *   placeholder card right after the entry it belongs to.
 * @returns {string[]} callout chunks.
 */
function renderTheorem(node, index, layout, view, output, hidden, skeleton = false, pending = null) {
  const chunks = []
  const theorem = node.theorem
  const theoremEntry = entryOf(index, theorem.id)
  const theoremCards = layout.theorem.get(theorem.id) ?? []
  // The 待写 row depends on whether the proof prints anything too: a theorem
  // with no card of its own but a proof the reader wrote on is not empty. When
  // the theorem has no row of its own and the page is the skeleton, the proof is
  // rendered into a private sink first so that decision sees its output; the
  // sink is published after the entry row, so the descriptor order is unchanged.
  const proofSink = skeleton && theoremCards.length === 0 ? { callouts: [], toc: [], rendered: new Set() } : null
  const proofChunks = node.proof === null || proofSink === null
    ? []
    : renderProofCards(node.proof, index, layout, view, proofSink, hidden)
  if (theoremEntry !== null) {
    const placeholder = node.placeholder === true
      || (skeleton && theoremCards.length === 0 && proofChunks.length === 0)
    chunks.push(...entryCallouts(
      theorem.id, theoremEntry, theoremCards, view, output, hidden,
      skeleton, placeholder,
    ))
    // A 条目's answers sit under it: the placeholder for one still generating
    // follows the entry row and its blocks, and the proof's cards follow it
    // (2026-12-14, 片 E).
    chunks.push(...pendingAnswerCallouts(theorem.id, pending, output))
  }
  if (proofSink === null) {
    if (node.proof !== null) chunks.push(...renderProofCards(node.proof, index, layout, view, output, hidden))
  } else {
    chunks.push(...proofChunks)
  }
  if (proofSink !== null && output !== null) {
    output.callouts.push(...proofSink.callouts)
    output.toc.push(...proofSink.toc)
    for (const address of proofSink.rendered) output.rendered.add(address)
  }
  return chunks
}

/**
 * Render one standalone proof node (a proof with no theorem, or one the chosen
 * theorem does not own): the cards written at its address, never its steps.
 * @param {object} proof - the source proof.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @returns {string[]} callout chunks.
 */
function renderProof(proof, index, layout, view, output, hidden) {
  return renderProofCards(proof, index, layout, view, output, hidden)
}

/**
 * Render one figure/table node.
 * @param {object} node - a figure/table node.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @returns {string[]} callout chunks.
 */
function renderFigure(node, index, layout, view, output, hidden) {
  const chunks = []
  const entry = entryOf(index, node.record.id)
  if (entry === null) return chunks
  for (const card of layout[node.type].get(node.record.id) ?? []) {
    chunks.push(...cardCallouts(card, contextOf(card, entry, view), view, output, hidden))
  }
  return chunks
}

/**
 * Render one node according to its family.
 * @param {object} node - a node.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {{ byAddress: Map<string, object>, groups: object[], emitted: Set<string> } | null} [exercises] - the exercise plan, or null.
 * @param {boolean} [skeleton] - whether a 条目 with no content keeps a 待写 row.
 * @param {Map<string, Array<'walk' | 'check'>> | null} [pending] - the answers a live task is still generating.
 * @returns {string[]} callout chunks.
 */
function renderNode(node, index, layout, view, output, hidden, exercises = null, skeleton = false, pending = null) {
  if (node.type === 'theorem') {
    const group = exercises === null ? null : exercises.byAddress.get(node.theorem.id) ?? null
    if (group !== null) {
      return renderExerciseNode(node, group, exercises, index, layout, view, output, hidden)
    }
    return renderTheorem(node, index, layout, view, output, hidden, skeleton, pending)
  }
  if (node.type === 'proof') return renderProof(node.record, index, layout, view, output, hidden)
  return renderFigure(node, index, layout, view, output, hidden)
}

/**
 * Render one section: its heading, its direct cards, its nodes in book order,
 * then the invisible anchors of its addresses that rendered nothing.
 *
 * The heading is also a TOC candidate; it is recorded here, where the exact
 * label the Markdown renders is known, and its slug is assigned only after the
 * whole document has been walked (see {@link tocEntriesOf}).
 *
 * A section with no note content still renders its heading: the chapter keeps
 * the book's structure, and the candidate says `placeholder: true`, which keeps
 * the section out of the index — a jump to an empty page is no index entry
 * (2026-12-13). Such a section renders nothing else — the per-address anchors
 * below are for a section that has notes, so a chapter's unwritten sections do
 * not each add a run of invisible callouts.
 *
 * The anchors come last on purpose: an address with no content has no place of
 * its own in the reading order, so it sits where the reader would look for it —
 * at the end of the section that owns it — and, being invisible, costs nothing.
 * The index lists none of them (`output.toc` is only fed by skeleton rows).
 * @param {object} section - a source section.
 * @param {object[]} direct - cards addressed at the section.
 * @param {object[]} nodes - theorem/proof/figure nodes assigned to it.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @param {string[]} [owned] - the source addresses this section owns.
 * @param {{ byAddress: Map<string, object>, groups: object[], emitted: Set<string> } | null} [exercises] - the exercise plan, or null.
 * @param {boolean} [hideExercises] - omit the old 习题 rows and their 生成解答 circles (the math-figure add-on owns the new entry).
 * @param {boolean} [skeleton] - whether the page lists the whole chapter, so an
 *   empty section is still an index entry and a content-less 条目 keeps a 待写 row.
 * @param {Map<string, { anchor: string, address: string, label: string }> | null} [sectionMeta] - each section's rendered slug and label.
 * @param {Map<string, Array<'walk' | 'check'>> | null} [pending] - the answers a live task is still generating.
 * @returns {string} the section Markdown.
 */
function renderSection(section, direct, nodes, index, layout, view, output, hidden, owned = [], exercises = null, skeleton = false, sectionMeta = null, pending = null, hideExercises = false) {
  const entry = entryOf(index, section.id)
  const meta = sectionMeta === null ? null : sectionMeta.get(section.id) ?? null
  const label = meta !== null ? meta.label : (entry === null || entry.title === '' ? trimOf(section.id) : entry.title)
  // A section is written when one of its cards renders: a card whose blocks are
  // all hidden in the 精品 view leaves the heading alone, exactly like a source
  // section nobody wrote on. Render once into a private sink and publish it only
  // if something came out, so the caller records every callout, TOC candidate
  // and rendered address exactly once and in render order — and the index never
  // offers a jump to an empty page (2026-12-13).
  /** @type {ProjectionOutput} */
  const collected = { callouts: [], toc: [], rendered: new Set() }
  const chunks = [`## ${label}`]
  if (entry !== null) {
    for (const card of direct) {
      chunks.push(...cardCallouts(card, contextOf(card, entry, view), view, collected, hidden))
    }
  }
  // 2026-12-13: a section's unwritten 习题 entries are one 待写 group row, not
  // one row per problem (the user's §4.1 listed 习题 1 … 10 as ten lines). A
  // section whose exercise run a produced page covers keeps that page's one
  // link row; grouping only its leftover placeholders would print the same
  // 习题 name twice, so a covered section keeps the per-entry rows.
  const coveredRun = exercises !== null && nodes.some(node => (
    node.type === 'theorem' && exercises.byAddress.has(node.theorem.id)
  ))
  // 2026-12-14: the section's own exercise addresses, in book order. The 待写
  // group row carries them so the chat round it starts can ask for exactly this
  // section's problems instead of 「本章习题」 (the whole chapter's 38).
  const sectionExercises = []
  for (const address of owned) {
    const ownedEntry = index.byAddress.get(address)
    if (ownedEntry !== undefined && ownedEntry.kind === 'exercise') sectionExercises.push(address)
  }
  /** The callout range each node rendered, in render order (2026-12-14, 片 I). */
  const spans = []
  let exerciseGroup = false
  for (const node of nodes) {
    // 2026-12-19 (片 B): with the optional math-figure add-on live, the old
    // 习题 rows (and with them the 生成解答 circle) are not offered on the note
    // page: the chapter page's 「课本习题」 is the one exercise entrance. Only
    // the placeholder exercise nodes are skipped, so a reader's own Q&A card
    // written at an exercise address still renders as an ordinary card.
    if (hideExercises && isSkeletonExerciseNode(node)) continue
    if (skeleton && !coveredRun && isSkeletonExerciseNode(node)) {
      if (!exerciseGroup) {
        exerciseGroup = true
        chunks.push(...skeletonExerciseRowCallouts(section, node.theorem.id, collected, sectionExercises))
      }
      continue
    }
    const start = collected.callouts.length
    chunks.push(...renderNode(node, index, layout, view, collected, hidden, exercises, skeleton, pending))
    spans.push(exampleSpanOf(node, start, collected.callouts.length, index, layout, hidden, collected.callouts))
  }
  // Consecutive examples are one visual card with one group action; only their
  // own rows carry the fields, so every other descriptor keeps its old shape.
  markExampleGroups(spans, collected.callouts)
  // 2026-12-14 (片 II): the run is one card, so the cards written at its first
  // address follow it instead of splitting it (the order `renderExerciseNode`
  // gives a 习题 group and its reader's blocks).
  deferExampleGroupReaderBlocks(spans, chunks, collected.callouts)
  // 2026-12-14: a section whose run a product only partly covers keeps one 待写
  // row per leftover problem. Those rows are the same 习题 circle, so they get
  // the section's run too — a press on 「习题 5」 must not fall back to the whole
  // chapter's exercises. Only skeleton rows of this section's own exercise
  // addresses are touched; the reader's Q&A card at such an address is not.
  if (sectionExercises.length > 0) {
    const run = sectionExercises.slice()
    const runLabel = skeletonExerciseLabelOf(section)
    for (const item of collected.callouts) {
      if (item.skeleton !== true || item.label !== undefined || item.exercises !== undefined) continue
      if (!sectionExercises.includes(item.address)) continue
      item.label = runLabel
      item.exercises = run.slice()
    }
  }
  const placeholder = chunks.length === 1
  // The skeleton page lists every section — a jump to a 待写 section is exactly
  // what its index is for — so there `placeholder` never hides the heading.
  if (output !== null) {
    output.toc.push({
      kind: 'section',
      label,
      // Only the skeleton lists sections that render nothing; every other page
      // keeps the old in-order slug assignment of `tocEntriesOf`.
      anchor: skeleton && meta !== null ? meta.anchor : undefined,
      placeholder: placeholder && !skeleton,
    })
  }
  if (placeholder) return chunks.join('\n\n')
  if (output !== null) {
    output.callouts.push(...collected.callouts)
    output.toc.push(...collected.toc)
    for (const address of collected.rendered) output.rendered.add(address)
  }
  for (const address of owned) {
    if (output !== null && output.rendered.has(address)) continue
    const anchorEntry = entryOf(index, address)
    if (anchorEntry === null) continue
    if (hideExercises && anchorEntry.kind === 'exercise') continue
    chunks.push(...anchorCallouts(address, anchorEntry, output))
  }
  return chunks.join('\n\n')
}

/**
 * Render one unknown-address card with its own fallback title and page.
 * @param {object} card - a card whose address is not in the source.
 * @param {'full' | 'polished'} view - the view.
 * @param {ProjectionOutput | null} output - anchors and TOC candidates.
 * @param {(card: object) => Set<string>} hidden - the blocks one card hid.
 * @returns {string[]} callout chunks.
 */
function renderUnknown(card, view, output, hidden) {
  const address = trimOf(card.address)
  // An unknown-address card's stored title is its own fallback label; give it
  // the same math / OCR-star normalization as a source-owned label.
  const label = ensureTitleMathDelimiters(trimOf(card.title)) || address
  const kind = textOf(card.kind) || cardKindOf(address) || 'guide'
  const context = {
    label,
    page: pageOf(card.page),
    kind,
    sourceKind: kind,
    pruned: view === 'full' && isPruned(card),
    address,
    known: false,
    reference: false,
    tocLabel: '',
  }
  return cardCallouts(card, context, view, output, hidden)
}

/**
 * Build the theorem/proof/figure nodes that actually have renderable cards.
 *
 * A proof node exists only for the cards written at its address: the proof body
 * is not a notebook element, so a proof nobody wrote a card on has no node at
 * all. A theorem node exists for the same reason — its own cards, or the cards
 * at its proof's address, which render right after its 条目. A covered exercise
 * address is the exception (2026-12-13): the group's first problem owns a node
 * even with no card, because that is where the product's one row prints.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object} layout - grouped cards.
 * @param {Map<string, object> | null} [exercises] - the covered exercise addresses, or null.
 * @param {boolean} [skeleton] - whether every 条目 of the source needs a node,
 *   even the ones no card was written on.
 * @returns {{ nodes: object[] }} the nodes.
 */
function buildNodes(index, layout, exercises = null, skeleton = false) {
  const nodes = []
  const theoremById = new Map()
  for (const theorem of index.theorems) theoremById.set(theorem.id, theorem)
  const proofById = new Map()
  for (const proof of index.proofs) proofById.set(proof.id, proof)

  const proofForTheorem = new Map()
  for (const proof of index.proofs) {
    if (typeof proof.theoremId === 'string' && theoremById.has(proof.theoremId) && !proofForTheorem.has(proof.theoremId)) {
      proofForTheorem.set(proof.theoremId, proof)
    }
  }
  for (const theorem of index.theorems) {
    if (proofForTheorem.has(theorem.id)) continue
    const proof = proofById.get(theorem.proofId)
    if (proof !== undefined) proofForTheorem.set(theorem.id, proof)
  }

  const attachedProofs = new Set(proofForTheorem.values())
  for (const theorem of index.theorems) {
    const proof = proofForTheorem.get(theorem.id) ?? null
    const theoremCards = layout.theorem.get(theorem.id) ?? []
    const proofCards = proof === null ? [] : layout.proof.get(proof.id) ?? []
    // Only the group's first problem needs a card-less node: the other covered
    // problems render nothing of their own.
    const group = exercises === null ? null : exercises.get(theorem.id) ?? null
    const opensGroup = group !== null && group.first === theorem.id
    // The skeleton page also needs a node for a 条目 nobody wrote on: that node
    // is where its 待写 row sits. A covered problem of a produced exercise page
    // is represented by the group's one row, so it never gets a placeholder.
    const entry = entryOf(index, theorem.id)
    const placeholder = skeleton && !opensGroup && group === null
      && theoremCards.length === 0 && proofCards.length === 0
      && entry !== null && isTocReference(entry)
    if (theoremCards.length === 0 && proofCards.length === 0 && !opensGroup && !placeholder) continue
    nodes.push({
      type: 'theorem',
      page: pageOf(theorem.page),
      order: index.theorems.indexOf(theorem),
      theorem,
      proof,
      placeholder,
    })
  }

  for (const proof of index.proofs) {
    if (attachedProofs.has(proof)) continue
    const proofCards = layout.proof.get(proof.id) ?? []
    if (proofCards.length === 0) continue
    const entry = entryOf(index, proof.id)
    nodes.push({
      type: 'proof',
      page: entry === null ? 0 : entry.page,
      order: index.proofs.indexOf(proof),
      record: proof,
    })
  }

  /** @type {Array<[string, object[]]>} */
  const families = [['figure', index.figures], ['table', index.tables]]
  for (const [family, records] of families) {
    records.forEach((record, order) => {
      if ((layout[family].get(record.id) ?? []).length === 0) return
      nodes.push({ type: family, page: pageOf(record.page), order, record })
    })
  }

  return { nodes }
}

/**
 * The section one visible card is printed under, or null for a card the page
 * leaves unplaced (an unknown address, or a step the projection never renders).
 *
 * This mirrors the placement rules of {@link sectionAddresses} and the node
 * walk: section cards stay on their own heading, theorem-family cards use the
 * theorem's section (including the exercise-run inheritance), proof/figure/table
 * cards follow the theorem or page they belong to. It exists only for the
 * chapter-home counts, so a proof card — which owns no address anchor — is
 * still counted under its theorem's section.
 * @param {object} entry - the card's entry in the source index.
 * @param {string} address - the card's trimmed address.
 * @param {object[]} sections - ordered source sections.
 * @param {Map<string, string>} exerciseSections - exercise address → section id.
 * @returns {object | null} the owning section.
 */
function coverSectionOf(entry, address, sections, exerciseSections) {
  if (entry.family === 'section') {
    const id = trimOf(entry.record?.id)
    return sections.find(section => trimOf(section.id) === id) ?? null
  }
  if (entry.family === 'theorem') {
    if (entry.kind === 'exercise') {
      const id = exerciseSections.get(address) ?? ''
      return id === '' ? sectionForTheorem(entry.record, sections) : sections.find(section => trimOf(section.id) === id) ?? null
    }
    return sectionForTheorem(entry.record, sections)
  }
  if (isRecord(entry.theorem)) return sectionForTheorem(entry.theorem, sections)
  return sectionForPage(entry.page, sections)
}

/**
 * The chapter-home model for one already-filtered card list.
 *
 * Every number here is measured from the cards this projection renders: a
 * whole card is one 张卡片, blocks never inflate the count. The full view counts
 * a pruned card because it still prints it (marked 已剪枝); polished never sees
 * it. Keywords and the key formula deliberately skip pruned cards even in the
 * full view, so material the reader hid is never promoted to the cover.
 * @param {object[]} cards - renderable cards after the view filter.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object[]} sections - ordered source sections.
 * @param {Map<string, { anchor: string, address: string, label: string }>} sectionMeta - rendered slugs.
 * @param {{ byAddress: Map<string, object>, groups: object[] } | null} [exercises] - the exercise plan, or null.
 * @returns {{ totalCards: number, sections: Array<{ number: string, title: string, count: number, anchor: string }>,
 *   keywords: string[], formula: { tex: string, name: string, source: string } | null }} the cover data.
 */
function chapterCoverOf(cards, index, sections, sectionMeta, exercises = null) {
  const exerciseSections = exerciseSectionIdsOf(index.theorems, sections)
  const coveredExercise = exercises !== null && exercises.byAddress instanceof Map
    ? exercises.byAddress
    : new Map()
  const counts = new Map()
  let totalCards = 0
  for (const card of cards) {
    if (!isRecord(card)) continue
    const address = trimOf(card.address)
    const entry = entryOf(index, address)
    // A step is not a note on the page at all: layoutCards drops it, so it
    // must not be counted as a card either. Unknown cards do render (under
    // 未归类), so they count toward the chapter total.
    if (entry !== null && NO_CARD_FAMILIES.has(entry.family)) continue
    // Old auto-created per-problem exercise cards stay in the notebook, but
    // the page now has one summary card per exercise group instead.
    if (coveredExercise.has(address)) continue
    totalCards += 1
    if (entry === null) continue
    const section = coverSectionOf(entry, address, sections, exerciseSections)
    const id = section === null ? '' : trimOf(section.id)
    if (id !== '') counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  for (const group of exercises !== null && Array.isArray(exercises.groups) ? exercises.groups : []) {
    const first = trimOf(group.first)
    const entry = entryOf(index, first)
    if (entry === null) continue
    totalCards += 1
    const section = coverSectionOf(entry, first, sections, exerciseSections)
    const id = section === null ? '' : trimOf(section.id)
    if (id !== '') counts.set(id, (counts.get(id) ?? 0) + 1)
  }

  const coverSections = []
  for (const section of sections) {
    const id = trimOf(section.id)
    const count = counts.get(id) ?? 0
    const number = trimOf(section.number)
    const meta = sectionMeta.get(id)
    // Keep the source section's own title here (not the index's printed
    // `§N …` form); normalize its bare math the same way as the index does so
    // cover/reader labels render with KaTeX too.
    const title = ensureTitleMathDelimiters(trimOf(section.title)) || trimOf(entryOf(index, id)?.title) || ''
    // The parser records the chapter title itself as an unnumbered first
    // section. It is not a 小节; list it only when cards really live there
    // (e.g. an unnumbered introduction with notes), never as an empty row
    // repeating the hero title.
    if (number === '' && count === 0) continue
    coverSections.push({
      number,
      title: title || number || (meta === undefined ? '' : meta.label),
      count,
      anchor: meta === undefined ? '' : meta.anchor,
    })
  }

  const keywords = []
  const seenNames = new Set()
  for (const card of cards) {
    if (!isRecord(card) || isPruned(card)) continue
    const entry = entryOf(index, trimOf(card.address))
    if (entry !== null && NO_CARD_FAMILIES.has(entry.family)) continue
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      if (!isRecord(block) || block.type !== 'guide-card' || !isRecord(block.fields)) continue
      const name = ensureTitleMathDelimiters(oneLine(block.fields.name))
      if (name === '' || seenNames.has(name)) continue
      seenNames.add(name)
      keywords.push(name)
      if (keywords.length >= 6) break
    }
    if (keywords.length >= 6) break
  }

  let formula = null
  for (const card of cards) {
    if (!isRecord(card) || isPruned(card)) continue
    const address = trimOf(card.address)
    const entry = entryOf(index, address)
    if (entry !== null && NO_CARD_FAMILIES.has(entry.family)) continue
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      if (!isRecord(block) || block.type !== 'guide-card') continue
      const match = /\$\$([\s\S]*?)\$\$/u.exec(textOf(block.text))
      const tex = match === null ? '' : match[1].trim()
      if (tex === '') continue
      const name = isRecord(block.fields) ? ensureTitleMathDelimiters(oneLine(block.fields.name)) : ''
      const source = ensureTitleMathDelimiters(oneLine(entry === null ? card.title : entry.title))
      formula = { tex, name, source }
      break
    }
    if (formula !== null) break
  }

  return { totalCards, sections: coverSections, keywords, formula }
}

/**
 * The source section an anchor address belongs to, or -1 when nothing places it.
 *
 * A reflection keeps its anchor address after the card it was written beside
 * disappears (hidden in 节选, pruned, or the source record vanished). The
 * approved degradation is to print it at the end of the same section, so this
 * mirrors the projection's own section ownership ({@link sectionAddresses}) and
 * only falls back to the source index when the address is not in `owned`.
 * @param {string} anchor - the reflection's stored anchor address.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object[]} sections - sections in document order.
 * @param {Map<string, string[]>} owned - section id → addresses.
 * @returns {number} the section position, or -1.
 */
function reflectionFallbackSection(anchor, index, sections, owned) {
  if (typeof anchor !== 'string' || anchor === '') return -1
  for (const [sectionId, addresses] of owned) {
    if (!Array.isArray(addresses) || !addresses.includes(anchor)) continue
    const position = sections.findIndex(section => trimOf(section?.id) === trimOf(sectionId))
    if (position >= 0) return position
  }
  const entry = index.byAddress.get(anchor)
  if (entry === undefined || entry === null) return -1
  if (trimOf(entry.family) === 'section') {
    const id = trimOf(entry.record?.id)
    const position = sections.findIndex(item => trimOf(item?.id) === id)
    if (position >= 0) return position
  }
  let section = null
  if (isRecord(entry.theorem)) section = sectionForTheorem(entry.theorem, sections)
  else if (trimOf(entry.family) === 'theorem' || trimOf(entry.family) === 'proof') {
    section = sectionForTheorem(entry.record, sections)
  } else section = sectionForPage(entry.page, sections)
  if (section === null) return -1
  const id = trimOf(section.id)
  return sections.findIndex(item => trimOf(item?.id) === id)
}

/**
 * Move the staged reflection callouts next to their anchor card.
 *
 * The reflections are first rendered at the end of the document so the
 * Markdown/LaTeX pipeline and the callout descriptor list stay in one order.
 * Every top-level callout is one blank-line-separated Markdown part (all body
 * lines are quoted, so a callout never contains a blank line). The descriptors
 * line up with those parts in order, which lets this move the reflection parts
 * — and only the reflection parts — beside their anchor: before the anchor
 * card's first callout or after its last. An anchor that renders nothing in
 * this view degrades to the end of its source section, and an address the
 * source never owned degrades to the end of the document. `callouts` is then
 * re-ordered to match the final document order; every other byte of the
 * projection is left alone.
 *
 * Called with no reflections it returns the input unchanged (the pre-T-37
 * projection's exact bytes).
 * @param {string[]} blocks - the document's top-level Markdown blocks.
 * @param {ProjectionOutput} output - callouts in the pre-placement order.
 * @param {object[]} reflections - the visible, normalized reflections in stored order.
 * @param {ReturnType<typeof buildNoteIndex>} index - the source index.
 * @param {object[]} sections - the effective sections in document order.
 * @param {Map<string, string[]>} owned - section id → addresses.
 * @returns {{ markdown: string, callouts: CalloutDescriptor[] }} the placed projection.
 */
function placeReflectionCallouts(blocks, output, reflections, index, sections, owned) {
  const raw = `${blocks.join('\n\n')}\n`
  if (reflections.length === 0) return { markdown: raw, callouts: output.callouts }
  const parts = blocks.join('\n\n').split('\n\n')
  const entries = []
  let cursor = 0
  for (const text of parts) {
    if (text.startsWith('>')) {
      entries.push({ text, callout: cursor })
      cursor += 1
    } else {
      entries.push({ text, callout: -1 })
    }
  }
  // The scan and the descriptor list disagree: keep the staged chapter-end
  // layout instead of risking a descriptor on the wrong card.
  if (cursor !== output.callouts.length) return { markdown: raw, callouts: output.callouts }
  const reflectionStart = cursor - reflections.length
  if (reflectionStart < 0
    || !output.callouts.slice(reflectionStart).every(item => isRecord(item) && isRecord(item.reflection))) {
    return { markdown: raw, callouts: output.callouts }
  }
  const base = []
  const reflectionEntries = []
  for (const entry of entries) {
    if (entry.callout >= reflectionStart) {
      reflectionEntries.push({ ...entry, reflection: output.callouts[entry.callout].reflection })
    } else {
      base.push(entry)
    }
  }
  /** Every anchor card's visible callout range, in the stripped document. */
  const ranges = new Map()
  for (let position = 0; position < base.length; position += 1) {
    const entry = base[position]
    if (entry.callout < 0) continue
    const descriptor = output.callouts[entry.callout]
    const address = descriptor !== null && typeof descriptor === 'object' && typeof descriptor.address === 'string'
      ? descriptor.address
      : ''
    if (address === '') continue
    const range = ranges.get(address)
    if (range === undefined) ranges.set(address, { first: position, last: position })
    else range.last = position
  }
  /** Positions of the document's own section headings, in order. */
  const headings = []
  for (let position = 0; position < base.length; position += 1) {
    if (base[position].text.startsWith('## ')) headings.push(position)
  }
  const insertAt = new Map()
  for (const entry of reflectionEntries) {
    const reflection = entry.reflection
    let position = -1
    const range = ranges.get(reflection.anchor)
    if (range !== undefined) {
      position = reflection.position === 'before' ? range.first : range.last + 1
    } else {
      const section = reflectionFallbackSection(reflection.anchor, index, sections, owned)
      if (section >= 0 && section < headings.length) {
        position = section + 1 < headings.length ? headings[section + 1] : base.length
      }
    }
    if (position < 0) position = base.length
    const list = insertAt.get(position)
    if (list === undefined) insertAt.set(position, [entry])
    else list.push(entry)
  }
  const final = []
  for (let position = 0; position <= base.length; position += 1) {
    const list = insertAt.get(position)
    if (list !== undefined) final.push(...list)
    if (position < base.length) final.push(base[position])
  }
  return {
    markdown: `${final.map(entry => entry.text).join('\n\n')}\n`,
    callouts: final.filter(entry => entry.callout >= 0).map(entry => output.callouts[entry.callout]),
  }
}

/** A reflection line that already opens an enumerated item (`1、`, `（1）`, `a)`…). */
const REFLECTION_ENUM_LINE = /^[ \t\u3000]*(?:\d{1,3}[、．]|[一二三四五六七八九十百]+[、．]|[（(]\d{1,3}[）)]|[A-Za-z][)）])\s*/u

/**
 * The rendered form of one reflection's stored Markdown.
 *
 * T-20261223: a reflection is written as plain notes, where Enter means a
 * visible line break and `1、` items are separate paragraphs. Markdown's normal
 * soft breaks and the absence of a Chinese enumeration family used to collapse
 * that into one run-on paragraph. This normalizes the display copy only:
 *   - a single newline becomes a hard break (two trailing spaces);
 *   - `1、` / `一、` / `（1）` / `a)` lines each become their own paragraph;
 *   - a blank line stays a paragraph break;
 *   - fenced code and display math (`$$` blocks) are left untouched.
 * The stored `reflection.markdown` is never changed, and no global Markdown
 * `breaks` option is enabled. Applied before quoting so the renderer, print
 * view and copy handler all see the same structure.
 * @param {unknown} value - the stored reflection Markdown.
 * @returns {string} the display-only Markdown.
 */
function reflectionMarkdownOf(value) {
  const source = String(value ?? '').replace(/\r\n?/gu, '\n')
  if (source === '') return ''
  const lines = source.split('\n')
  const out = []
  let fence = ''
  let display = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    if (fence !== '') {
      out.push(line)
      if (trimmed.startsWith(fence)) fence = ''
      continue
    }
    if (/^(?:```|~~~)/u.test(trimmed)) {
      fence = trimmed.slice(0, 3)
      out.push(line)
      continue
    }
    if (trimmed === '$$') {
      display = !display
      out.push(line)
      continue
    }
    if (display) {
      out.push(line)
      continue
    }
    if (trimmed === '') {
      out.push('')
      continue
    }
    if (REFLECTION_ENUM_LINE.test(line)) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
      out.push(line.replace(/[ \t]+$/u, ''))
      if (index + 1 < lines.length && lines[index + 1].trim() !== '') out.push('')
      continue
    }
    const next = index + 1 < lines.length ? lines[index + 1] : ''
    const nextTrimmed = next.trim()
    const nextStartsBlock = nextTrimmed === ''
      || REFLECTION_ENUM_LINE.test(next)
      || /^(?:```|~~~|\$\$)/u.test(nextTrimmed)
      || /^\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|>)/u.test(next)
    out.push(nextStartsBlock || /(?: {2,}|\\)$/u.test(line) ? line : `${line}  `)
  }
  return out.join('\n')
}

/**
 * Project one chapter's notebook as Markdown in book order, plus one anchor
 * descriptor per rendered callout.
 *
 * `full` includes hidden/deleted cards and appends 已剪枝 to their callout
 * headline; `polished` drops them before any ordering, so a section whose only
 * cards were pruned loses its content — but not its heading: every section of
 * the source is emitted, in `order`, and one with nothing to show is written as
 * a heading that is not listed in the index (2026-12-13). Inside one section,
 * theorems, figures/tables and unattached proofs are sorted by page and then
 * source order; the cards written at a theorem's proof address are emitted
 * immediately after the theorem's own 条目, and a step address renders nothing.
 * Cards whose address is not in the source are sorted by `page` + `address` at
 * the end under `## 未归类`. No clock is read, so two calls with the same inputs
 * return byte-identical output.
 *
 * Each 条目 starts with its skeleton row (see {@link entryCallouts}) and then
 * carries its blocks in one fixed order — the retired derivation, the two folded
 * answers 按例子的证明 / 检验理解, stuck point, Q&A card, exercise cards — because
 * the reader's questions are always the same ones in the same sequence. Blocks
 * are separated by a blank line, and a card's inner paragraphs (the row, each
 * labelled field) by an empty `>` line, so the page reads in paragraphs. An
 * address of a rendered section that has no content is rendered as an invisible
 * anchor callout, so a deep link to it still lands in the right place while
 * nothing is painted.
 *
 * `callouts` is in render order and describes exactly the callouts the
 * Markdown will open: `{ address, anchorId, block, hidden, link }`. `address` is
 * the card's address only when the card belongs to the chapter source and the
 * address has the P4 shape; a card the source does not own (rendered under
 * `## 未归类`) keeps its fallback label but gets `''`, so no anchor can point at
 * an address N6b-3's source-membership check would refuse. `anchorId` is true
 * only for the first callout of a card, because a card with several blocks
 * renders several callouts and only one element may own `id="addr-<address>"`.
 * A block with nothing to show renders no callout, hence no descriptor — the
 * unit is the rendered callout, not `card.blocks`. `block` is the stored block
 * that callout renders (see {@link CalloutDescriptor}), `hidden` its state, and
 * `link` the artifact stem of an exercise card. An answer callout (a `walk` or
 * a `check` block) additionally names its kind in `answer`
 * ({@link CalloutDescriptor}); every other descriptor keeps the old five fields.
 * The list is empty exactly when the Markdown is the fixed empty state.
 *
 * `toc` is the note page's own main-line index, in document order:
 * `{ level: 1, label, anchor }` for every section that rendered note content —
 * the heading slug it rendered — and `{ level: 2, label, anchor }` for every
 * 条目 that rendered its skeleton row under a known theorem-like address
 * (`addr-<address>`); a 条目's label carries the card's short `name` when it
 * wrote one (「定理 4.1.1 素域」). An empty section keeps its heading but is not
 * listed (2026-12-13: 目录里不要什么有的没的都堆进来). It is the same two-level
 * shape and the same channel as before, so the note page keeps one table of
 * contents; the renderer shows this explicit list open, because it is the page's
 * main line. Entries stay out:
 * proofs, steps, figures, tables, section cards, invisible anchors and cards
 * under `## 未归类` are not 条目 — a chapter's whole list of theorems would bury
 * its sections, so the 2026-12-13 decision listed the sections only. The whole
 * list is capped at 200; it is empty exactly when the Markdown is the empty
 * state or the source has no section to list.
 *
 * `exercises` is the optional artifact discovery (2026-12-13): one
 * `{ stem, label, addresses }` per produced exercise page, where `addresses`
 * are the P4 addresses its sidecar covers. Those addresses stop rendering their
 * own 条目 and the product prints one link row where its first problem sits
 * (see {@link renderExerciseNode}); a TOC entry for that row carries `link` and
 * `address` instead of `anchor`. Without the option — or with no usable address —
 * the projection is byte-identical to the pre-grouping one.
 *
 * `skeleton` is the always-complete page (2026-12-13): the note page must show
 * its whole index — every section and every 条目 — before any card exists, so
 * an entry with no content of its own is rendered as one 待写 row instead of an
 * invisible anchor, every section is listed, and an empty notebook still renders
 * the chapter's skeleton. Only a source with no section at all falls back to the
 * fixed empty state. A written entry renders exactly as before.
 *
 * `pendingAnswers` is the live-generation channel (2026-12-14, 片 E): the caller
 * names the answers a task is still writing as `{ action, address }`, and each
 * one is rendered as a quiet `正在生成…` card right after that 条目, where the
 * real answer will land. The placeholder owns no address, no anchor and no TOC
 * entry, and a pending answer whose address renders no 条目 (an unknown address,
 * or an 习题 covered by a produced page) prints nothing. Without the option the
 * projection is byte-identical to before.
 *
 * `hideExercises` (2026-12-19, 片 B) removes the old exercise rows from the
 * page: the produced-product 习题 link rows and the skeleton's 待写 习题 group
 * rows with their 「生成解答」 circle. It is set by the note routes only while
 * the optional math-figure add-on is live, so the new 「课本习题」 entry is the
 * only exercise entrance then. Absent/false keeps every byte of the old page.
 * @param {object | null} notebook - a `format: 1` notebook (or anything).
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {{ view?: 'full' | 'polished',
 *   exercises?: Array<{ stem: string, label: string, addresses: string[] }>,
 *   hideExercises?: boolean,
 *   skeleton?: boolean,
 *   pendingAnswers?: Array<{ action: 'walk' | 'check', address: string }> }
 *   | 'full' | 'polished'} [options] - the view and the chapter's produced exercise pages.
 * `cover` is the saved note page's chapter-home data (2026-12-17). It is built
 * from the same renderable cards and the same section placement as the
 * document, so its counts never drift from the cards the page actually shows:
 * `totalCards` is the number of renderable cards in this view (a whole pruned
 * card is included only in `full`), `sections` is in document order and carries
 * the printed number, title and heading slug, `keywords` is up to six distinct
 * `fields.name` short names in first-seen order, and `formula` is the first
 * complete display `$$…$$` in a guide-card with its real card title and short
 * name as provenance. Absent fields stay absent — nothing is invented. The
 * object is `null` on the fixed empty state.
 * @returns {{ markdown: string, callouts: CalloutDescriptor[],
 *   toc: Array<{ level: number, label: string, anchor?: string, link?: string, address?: string }>,
 *   sections: Array<{ anchor: string, address: string, label: string }>,
 *   cover: { totalCards: number, sections: Array<{ number: string, title: string, count: number, anchor: string }>,
 *     keywords: string[], formula: { tex: string, name: string, source: string } | null } | null }}
 *   the projection, its anchors, its TOC and every section's heading slug.
 */
export function projectNoteDocument(notebook, source, options = {}) {
  const view = viewOf(options)
  // 2026-12-13: the note page is a skeleton first — its index and every 条目
  // render before a single card exists. The option is the projection's switch;
  // the routes pass it on every read, and a caller that does not gets the old
  // document byte for byte.
  // `options` is also accepted as a bare view string, and `isRecord` is not a
  // type predicate, so the flag is read through a local record view.
  const skeleton = isRecord(options)
    && /** @type {{ skeleton?: unknown }} */ (options).skeleton === true
  // 2026-12-19 (片 B): the note routes set this while the optional math-figure
  // add-on owns the exercise entry. Off/absent is byte-identical to before.
  const hideExercises = isRecord(options)
    && /** @type {{ hideExercises?: unknown }} */ (options).hideExercises === true
  // A live task's unfinished answers are placed under their 条目, never in the
  // index: they are a status card, not content (2026-12-14, 片 E).
  const pending = pendingPlanOf(options)
  const index = buildNoteIndex(source)
  // OCR title lines keep φ(t,t0,x0), φ_t, δ … as plain text. Normalize the
  // printed index title once (never the stored source) so every consumer —
  // Markdown headings/cards, explicit TOC, cover index, reader nav/next — sees
  // the same delimited math.
  for (const entry of index.byAddress.values()) {
    if (isRecord(entry) && typeof entry.title === 'string' && entry.title !== '') {
      entry.title = ensureTitleMathDelimiters(entry.title)
    }
  }
  // The page's printed words follow the book, not the UI: an English chapter
  // lists `Theorem 2.1` in its cards and its TOC, a Chinese one keeps 定理.
  localizeIndexTitles(index, noteDocumentLang(source))
  const cards = cardsOf(notebook)
    .filter(card => {
      if (!renderableCard(card)) return false
      if (view !== 'polished') return true
      return !isPruned(card)
    })
    // Legacy definition cards may have stored only the first paragraph of a
    // model-written quote. Complete that body in this projection copy from the
    // Host's source statement; the stored notebook is never rewritten here.
    // New cards are already completed by the shared validator before writing.
    .map(card => repairDefinitionGuideCard(card, index.byAddress.get(card.address)))
  // The produced exercise pages this chapter has, if the caller discovered any.
  // Without the option every covered address is unknown and nothing changes.
  // An empty plan (rather than null) keeps every consumer's `byAddress`/
  // `groups` shape intact; no exercise address is "covered", and the skeleton
  // 习题 rows are skipped explicitly in renderSection below.
  const exercises = hideExercises
    ? { byAddress: new Map(), groups: [], emitted: new Set() }
    : exercisePlanOf(options, index)
  /** @type {{ callouts: CalloutDescriptor[],
   *   toc: Array<{ kind: 'section' | 'card' | 'unsorted', label?: string, anchor?: string,
   *     link?: string, address?: string, placeholder?: boolean }>,
   *   rendered: Set<string> }} */
  const output = { callouts: [], toc: [], rendered: new Set() }
  const reflectionList = notebook !== null && typeof notebook === 'object' && Array.isArray(notebook.reflections)
    ? notebook.reflections
    : []
  const visibleReflections = reflectionList.filter(item => isRecord(item)
    && typeof item.markdown === 'string' && item.markdown.trim() !== ''
    && (view === 'full' || item.deletedAt == null))
  // An empty notebook is the fixed empty state only when the source has no
  // section to list: a chapter with sections always answers with its skeleton.
  if (cards.length === 0 && visibleReflections.length === 0 && (!skeleton || index.sections.length === 0)) {
    return { markdown: EMPTY_NOTE_MARKDOWN, callouts: [], toc: [], sections: [], cover: null }
  }
  // A covered address is represented by its group's one row, so it must never
  // get the invisible anchor a content-less section address would receive.
  for (const address of exercises.byAddress.keys()) output.rendered.add(address)

  const hidden = hiddenLookupOf(notebook)
  const layout = layoutCards(cards, index)
  const orderedSections = index.sections.map((section, position) => ({ section, position }))
  orderedSections.sort((left, right) => {
    const order = sectionOrder(left.section, left.position) - sectionOrder(right.section, right.position)
    if (order !== 0) return order
    const leftPage = pageKey(left.section.page)
    const rightPage = pageKey(right.section.page)
    if (leftPage === rightPage) return 0
    return leftPage < rightPage ? -1 : 1
  })
  // 2026-12-17: a section heading OCR lost leaves `section.page` on the first
  // running-header page; pull its detached page back before any caller below
  // uses section starts (see {@link effectiveSectionsOf}).
  const sections = effectiveSectionsOf(index.theorems, orderedSections.map(item => item.section))
  const sectionMeta = sectionMetadataOf(sections, index)
  const cover = chapterCoverOf(cards, index, sections, sectionMeta, exercises)

  const { nodes } = buildNodes(index, layout, exercises.byAddress, skeleton)
  const owned = sectionAddresses(index, sections)
  const grouped = new Map()
  const orphans = []
  // The same map the ownership uses: an exercise node sits under the section its
  // printed block belongs to, never under the section its last page touches.
  const exerciseSectionIds = exerciseSectionIdsOf(index.theorems, sections)
  for (const node of nodes) {
    let section
    if (node.type === 'theorem' && textOf(node.theorem?.kind) === 'exr') {
      const sectionId = trimOf(node.theorem?.id) === '' ? '' : exerciseSectionIds.get(trimOf(node.theorem?.id)) ?? ''
      section = sectionId === '' ? sectionForTheorem(node.theorem, sections) : sections.find(item => trimOf(item.id) === sectionId) ?? null
    } else {
      section = node.type === 'theorem'
        ? sectionForTheorem(node.theorem, sections)
        : sectionForPage(node.page, sections)
    }
    if (section === null && sections.length > 0 && node.page > 0) section = sections[0]
    if (section === null) {
      orphans.push(node)
      continue
    }
    const list = grouped.get(section.id)
    if (list === undefined) grouped.set(section.id, [node])
    else list.push(node)
  }

  const blocks = [`# ${NOTE_TITLE}`]
  for (const section of sections) {
    const direct = layout.section.get(section.id) ?? []
    const assigned = grouped.get(section.id) ?? []
    // Every section renders, written or not: a section with no note content
    // keeps its heading but not an index entry (see renderSection).
    blocks.push(renderSection(
      section, direct, assigned.sort(compareNode), index, layout, view, output, hidden, owned.get(section.id) ?? [],
      exercises, skeleton, sectionMeta, pending, hideExercises,
    ))
  }

  if (sections.length === 0) {
    for (const node of orphans.sort(compareNode)) {
      if (hideExercises && isSkeletonExerciseNode(node)) continue
      const chunks = renderNode(node, index, layout, view, output, hidden, exercises, skeleton, pending)
      if (chunks.length > 0) blocks.push(chunks.join('\n\n'))
    }
  }

  const unsorted = []
  // `## 未归类` ends the section context, so the marker is pushed *before* the
  // cards it holds are rendered: whatever the source cannot place must never be
  // nested under the last section in the index. (A section with no content used
  // to be skipped, which hid this ordering; every section renders now.)
  const hasUnsorted = (sections.length > 0 && orphans.length > 0) || layout.unknown.length > 0
  if (hasUnsorted && output !== null) output.toc.push({ kind: 'unsorted' })
  if (sections.length > 0 && orphans.length > 0) {
    unsorted.push(...orphans.sort(compareNode).flatMap(node => renderNode(node, index, layout, view, output, hidden, exercises, skeleton, pending)))
  }
  for (const card of layout.unknown.slice().sort(compareUnknown)) {
    unsorted.push(...renderUnknown(card, view, output, hidden))
  }
  if (unsorted.length > 0) {
    blocks.push(`## ${UNSORTED_HEADING}`)
    blocks.push(...unsorted)
  }

  // T-20261218-37: user-written reflections are never model cards. They have
  // no address and are kept in notebook.reflections; each is staged at the
  // chapter end, then moved beside its anchor card by placeReflectionCallouts
  // below (full view: tombstones are shown as 已剪枝; polished hides them).
  // Their Markdown goes through the same renderer as the rest of the page, so
  // math and print agree.
  if (visibleReflections.length > 0) {
    for (const reflection of visibleReflections) {
      const pruned = reflection.deletedAt != null
      const lines = reflectionMarkdownOf(reflection.markdown).split('\n')
      const quoted = lines.map(line => (line === '' ? '>' : `> ${line}`)).join('\n')
      blocks.push(`> [!感悟] 我的感悟${pruned ? ' · 已剪枝' : ''}\n${quoted}`)
      output.callouts.push({
        address: '',
        anchorId: false,
        block: '',
        hidden: false,
        link: '',
        reflection: {
          id: reflection.id,
          anchor: reflection.anchor,
          position: reflection.position,
          deleted: pruned,
          markdown: reflection.markdown,
        },
      })
    }
  }

  const placed = placeReflectionCallouts(blocks, output, visibleReflections, index, sections, owned)
  return {
    markdown: placed.markdown,
    callouts: placed.callouts,
    toc: tocEntriesOf(output.toc),
    sections: [...sectionMeta.values()],
    cover,
  }
}

/**
 * Project one chapter's notebook as Markdown in book order.
 *
 * The Markdown half of {@link projectNoteDocument}; callers that only need the
 * text keep this signature and its byte-identical output.
 * @param {object | null} notebook - a `format: 1` notebook (or anything).
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {{ view?: 'full' | 'polished',
 *   exercises?: Array<{ stem: string, label: string, addresses: string[] }>,
 *   skeleton?: boolean }
 *   | 'full' | 'polished'} [options] - the view and the chapter's produced exercise pages.
 * @returns {string} the Markdown projection, always ending in one newline.
 */
export function projectNoteMarkdown(notebook, source, options = {}) {
  return projectNoteDocument(notebook, source, options).markdown
}

export { ensureTitleMathDelimiters }
