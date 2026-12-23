/**
 * The chapter's notes: the notebook the answer card is saved into, the
 * `note-task` generation job, the live `note-preview` and the saved
 * `note-html` view. Book identity (the book-id report and repair, the
 * whole-book rename) moved to `routes/book-identity.js` in P2-1; this module
 * is the note domain only.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change; the note
 * endpoints were added in N2b (task/preview) and N4 (the saved notebook view).
 *
 * @module dsh-pdf-workbench/routes/notes
 */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { ANSWER_TEXT_MAX_BYTES, answerCardFromFence, generateAnswerCard, resolveNoteAddress } from '../answer-card.js'
import { parseScaffold, scaffoldNameOf, SCAFFOLD_FORMAT, SCAFFOLD_MODES } from '../artifact-scaffold.js'
import { addressesNameOf, readHeadingAnchors } from '../artifact-addresses.js'
import { chapterArtifactDir, resolveChapter } from '../artifacts.js'
import { htmlMetaBody, renderArtifactHtml } from './artifacts.js'
import { branchSessionId, readChapterSessions, withoutBranchSession, writeChapterSessions } from '../chapter-sessions.js'
import { readChapterText, textLayerDamagedOf } from '../chapter-text.js'
import { catalogNameOf, mergeCatalog, readCatalog } from '../exercise-catalog.js'
import { mergeCanonicalAnswerState, solutionsFromItems } from '../exercise-answer-merge.js'
import { buildExerciseAddresses, buildExerciseMarkdown, exerciseGroupsOf, exerciseLabelFromStem, exerciseSolutionsFromMarkdown, exerciseStemOf, missingExerciseStatements, parseSolutionsAnswer, readSolutions, serializeSolutionsSidecar, solutionsNameOf, writeTextAtomic } from '../exercise-page.js'
import { exerciseProductsOf } from '../exercise-legacy.js'
import { homeworkAnchorsOf, homeworkScaffoldNameOf, homeworkStepsForStorage, mergeHomeworkScaffold } from '../homework-scaffold.js'
import { createExerciseQuizService } from '../exercise-quiz-service.js'
import { CANONICAL_SCAFFOLD_ORIGIN, readChapterQuiz, writeChapterQuiz } from '../exercise-quiz.js'
import { textbookExerciseLink } from '../exercise-textbook-link.js'
import { createChapterExerciseService } from '../chapter-exercise-service.js'
import { renderChapterExerciseHtml } from '../chapter-exercise-home.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { addBlock, advanceReview, cardHasBlock, cardOf, clearGuide, deleteReflection, duePruned, hideBlock, hideCard, organizeNotebook, readNotebook, removeBlock, restoreBlock, restoreCard, saveReflection, setBlocksHidden, setQuizAnswer, upsertCard, writeNotebook } from '../stores/notebook.js'
import { readSource } from '../stores/source.js'
import { allows, PREFIX } from '../contracts.js'
import { renderMarkdownHtml } from '../html-render.js'
import { classifyIntent } from '../intent.js'
import { loadOcrDurable, ocrPaths } from '../ocr.js'
import { EMPTY_NOTE_MARKDOWN, projectNoteDocument } from '../note-projection.js'
import { persistNoteFigureImages } from '../note-figures.js'
import { renderNoteCover } from '../note-cover.js'
import { readNoteLog } from '../note-log.js'
import { buildNoteIndex, isNoteAddress, toNotebookCards, validateNoteCards, validateNotePatch } from '../note-cards.js'
import { NOTE_RELOAD_BODY_MAX_BYTES, reloadNoteCard } from '../note-card-reload.js'
import { cancelNoteTask, describeNoteCardErrors, NOTE_LOCATE_HINT_CHARS, NOTE_LOCATE_TEXT_CHARS, noteTaskFromLog, pendingAnswers, readNotePreviewSource, readNoteTask, readNoteTaskForReview, startNoteTask } from '../note-task.js'
import { NOTE_REVIEW_QUESTION_CHARS, reviewNoteTask } from '../note-review.js'
import { createExerciseScaffoldService } from '../exercise-scaffold-task.js'
import { bodyRecord, optionalRecord } from './shared.js'

/** Body and rendered-document ceiling for the note preview and the note view (same as artifact HTML). */
const NOTE_PREVIEW_MAX_BYTES = 16 * 1024 * 1024

/** Body ceiling for the answer-card request: a 20KB answer plus JSON escaping. */
const ANSWER_CARD_BODY_MAX_BYTES = 64 * 1024

/**
 * The longest "where should this card go" phrase an answer-card request may
 * carry, after trimming: the reader's own words (`例 1`, `定理 4.1.1`) sit in
 * the same box as an answer, and the route only hands them to
 * `resolveNoteAddress`.
 */
const ANSWER_CARD_POSITION_MAX_CHARS = 200

/** Body ceiling for the intent request: a 4KB sentence plus JSON escaping. */
const INTENT_BODY_MAX_BYTES = 64 * 1024

/**
 * Body ceiling for a `note-task` start.
 *
 * A generation/absorb/answer start carries a few hundred bytes, but a
 * `kind: 'locate'` start carries the answer the card is written from (up to
 * {@link NOTE_LOCATE_TEXT_CHARS} characters, three bytes each in UTF-8) on top
 * of the reader's hint. 64KB would cut a long Chinese answer; the ceiling only
 * bounds the read, while the per-field limits below are what the route refuses.
 */
const NOTE_TASK_BODY_MAX_BYTES = 256 * 1024

/**
 * The three verbs `/pdfdesk/exercise-page` accepts (2026-12-14).
 *
 * `ensure` builds the page of one 习题 group if it does not exist yet (and only
 * fills the problems a page already has not got); `solutions` merges the model's
 * answers into the sidecar and rewrites the page from it; `rebuild` re-projects
 * the page from the source and the sidecar alone, which is the repair verb.
 */
const EXERCISE_PAGE_ACTIONS = new Set(['ensure', 'solutions', 'rebuild'])

/**
 * The notebook POST verbs. Most address one card; `reset-guide` and `organize`
 * are chapter-level (N7c): the first clears every 导读 block and archives the
 * chapter's 导读 branch, the second groups and de-duplicates each card's blocks.
 */
const NOTEBOOK_ACTIONS = new Set(['add-block', 'upsert', 'hide', 'restore', 'review', 'reset-guide', 'organize', 'answer-quiz', 'hide-blocks', 'restore-blocks', 'delete-block', 'save-reflection', 'delete-reflection'])

/**
 * A `blockId` a `hide` / `restore` body may name: `blk-` plus at most 40 safe
 * characters. Without it the verbs keep pruning the whole card.
 */
const BLOCK_TARGET = /^blk-[A-Za-z0-9-]{1,40}$/u

/**
 * The answers one quiz block's submission may carry (2026-12-14, 片 E): one
 * choice per question, each a 0-based option index 0–9. The page sends the
 * chosen index per question; the route only checks the shape, the store keeps
 * the sheet on the block.
 */
const QUIZ_ANSWERS_MAX = 20

/**
 * The blocks one whole-group pruned body may name (2026-12-14, 片 I): an
 * example prunes its 条目 as one group, and the page sends that group's block ids
 * in one request. The list is chapter-wide (a group spans several cards), and the
 * ceiling mirrors the store's own.
 */
const BLOCKS_BODY_MAX = 50

/**
 * The chapter-source entries that can hold a new notebook card (2026-12-23).
 *
 * This is the read-only half of the answer-card target picker: the client
 * merges it with the existing `notebook.cards` and, when the reader picks a
 * source-only address, upserts the card on demand. Only theorem-family entries
 * are offered: sections are headings, not cards. Exercise problems carry their
 * group label (`习题一 · 第 1 题`) so repeated printed numbers stay distinct.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @returns {Array<{ address: string, label: string, page: number }>} target choices in source order.
 */
function noteSourceTargets(source) {
  if (source === null || source === undefined || typeof source !== 'object') return []
  let index = null
  try {
    index = buildNoteIndex(source)
  } catch {
    return []
  }
  /** @type {Map<string, string>} */
  const groupLabels = new Map()
  try {
    for (const group of exerciseGroupsOf(source)) {
      const label = typeof group?.label === 'string' && group.label.trim() !== '' ? group.label.trim() : '习题'
      for (const problem of Array.isArray(group?.problems) ? group.problems : []) {
        const address = typeof problem?.address === 'string' ? problem.address.trim() : ''
        if (address === '') continue
        const number = typeof problem?.number === 'string' ? problem.number.trim() : ''
        groupLabels.set(address, number === '' ? label : `${label} · 第 ${number} 题`)
      }
    }
  } catch {
    // A malformed exercise group only loses the nicer label; the entry stays.
  }
  const targets = []
  for (const [address, entry] of index.byAddress) {
    if (entry === null || entry === undefined || entry.family !== 'theorem') continue
    const kind = typeof entry.kind === 'string' ? entry.kind.trim() : ''
    if (kind === '') continue
    const page = Number(entry.page) > 0 ? Math.round(Number(entry.page)) : 0
    const title = typeof entry.title === 'string' && entry.title.trim() !== '' ? entry.title.trim() : address
    const base = groupLabels.get(address) ?? title
    targets.push({ address, label: page > 0 ? `${base} · 第 ${page} 页` : base, page })
  }
  return targets
}

/**
 * The note documents (live preview and the saved `note-html` view) are
 * self-contained exactly like `artifact-html`: no network, inline styles,
 * inline fonts as data URLs, the one fixed print helper and the one fixed
 * bridge script (both note pages are shown in the pane's iframe).
 */
const NOTE_PREVIEW_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'"

/**
 * Answer with a complete HTML document.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {Buffer} body - UTF-8 document bytes.
 * @returns {void}
 */
function sendNoteHtml(response, body) {
  if (response.writableEnded || response.destroyed) return
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': body.length,
    'content-security-policy': NOTE_PREVIEW_CSP,
  })
  response.end(body)
}

/**
 * Answer with one complete chapter textbook-exercise HTML document.
 *
 * The page is self-contained like the note page (inline CSS/JS, inlined KaTeX
 * fonts, no network) and is shown in the same sandboxed tab frame, so it gets
 * the note page's exact headers: no-store, the no-network CSP and the UTF-8
 * length. It is not an artifact and never carries a path/name from the caller.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {Buffer} body - UTF-8 document bytes.
 * @returns {void}
 */
function sendChapterExercisesHtml(response, body) {
  if (response.writableEnded || response.destroyed) return
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': body.length,
    'content-security-policy': NOTE_PREVIEW_CSP,
  })
  response.end(body)
}

/**
 * The product stem a group's write should land on.
 *
 * The canonical name (`exerciseStemOf`) is used when no product covers the
 * group. A product already covering exactly this group wins — including one
 * the model wrote directly under a shorter title such as `… 习题一 解答` and
 * one discovered by the T-132 fallback. This is what makes 「生成解答」 fill
 * that existing page instead of publishing a second page for the same run.
 * @param {object} library - the active library.
 * @param {{ book: object, chapter: object }} match - the catalog rows.
 * @param {import('../exercise-page.js').ExerciseGroup} group - the exercise group.
 * @returns {Promise<string>} the stem to read and write.
 */
async function exerciseStemForGroup(library, match, group) {
  const canonical = exerciseStemOf(match.book.title, match.chapter.title, group.label)
  const products = await exerciseProductsOf(library, match)
  const cover = products.find(item => item.addresses.length === group.addresses.length
    && group.addresses.every(address => item.addresses.includes(address)))
  return cover === undefined ? canonical : cover.stem
}

/**
 * What a chapter's OCR sidecar says about its own quality, when one exists.
 *
 * Read only to *explain* a refusal or to offer a page patch, never to decide
 * one: `chooseNoteText` in `note-task.js` owns the choice (the quality gate,
 * or the reader's explicit allowance on this page). The note page is the only
 * surface a reader reaches after a press that starts no task, so a bare
 * 「本章还没有笔记卡片」 there hides both the reason and the pages that may
 * still be re-recognised.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ pages: number, coverage: number, review: number[] } | null>} the report, or null.
 */
async function ocrGateReport(libraryDir, book, code, vault = null, source = '') {
  const paths = ocrPaths(libraryDir, book, code)
  let sidecar = null
  if (vault !== null && typeof source === 'string' && source !== '') {
    const info = await stat(source).catch(() => null)
    if (info !== null) {
      const durable = await loadOcrDurable(vault, libraryDir, book, code, source, { size: info.size, mtimeMs: Math.round(info.mtimeMs) })
      sidecar = durable.existing?.sidecar ?? null
    }
  }
  if (sidecar === null) {
    const raw = await readFile(paths.json, 'utf8').catch(() => null)
    if (raw === null) return null
    try {
      sidecar = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (sidecar === null || typeof sidecar !== 'object' || Array.isArray(sidecar)) return null
  const quality = sidecar.quality !== null && typeof sidecar.quality === 'object' ? sidecar.quality : {}
  const pages = Array.isArray(sidecar.pages) ? sidecar.pages.length : 0
  const coverage = Number(quality.coverage)
  const review = Array.isArray(quality.needsReview)
    ? quality.needsReview.map(page => Number(page)).filter(page => Number.isFinite(page) && page > 0)
    : []
  return { pages, coverage: Number.isFinite(coverage) ? coverage : 0, review }
}

/**
 * The page one chapter's notes show when nothing can be generated from it.
 *
 * The refusal's own sentence is reused verbatim (the reader gets the same
 * wording a failed start shows beside the button), and the OCR report adds what
 * is on disk: how much was recognised and which pages did not come back whole.
 * A flagged page blocks the automatic gate; it is named here because the page
 * offers two ways out — re-recognise exactly those pages, or let the reader
 * explicitly allow the current OCR for this chapter (the gate's override,
 * 2026-12-15). Deliberately a plain body, no callouts and no index: there is
 * no address space to navigate.
 * @param {{ code?: string, message?: string } | null} prepared - the `readNotePreviewSource` refusal.
 * @param {{ pages: number, coverage: number, review: number[] } | null} ocr - the sidecar report.
 * @returns {string} the Markdown page body.
 */
function unavailableNoteMarkdown(prepared, ocr) {
  const message = typeof prepared?.message === 'string' && prepared.message !== ''
    ? prepared.message
    : '这一章还没有可用的正文，暂时不能生成笔记。'
  const lines = ['# 笔记', '', `这一章还不能生成笔记。${message}`, '']
  if (ocr !== null) {
    const coverage = ocr.coverage > 0 ? `，覆盖率 ${Math.round(ocr.coverage * 100)}%` : ''
    lines.push(`OCR 现状：已识别 ${ocr.pages} 页${coverage}。`)
    if (ocr.review.length > 0) {
      const shown = ocr.review.slice(0, 6).join('、')
      const tail = ocr.review.length > 6 ? ' 等' : ''
      lines.push(`其中第 ${shown}${tail} 页（共 ${ocr.review.length} 页）没能完整识别，这些页的内容可能缺失；可以只重新识别这几页。`)
    }
    if (prepared?.code === 'no-ocr') {
      lines.push('如果不想再重新识别，也可以点下面的「仍然用当前 OCR 生成笔记」，明确允许后用这份识别结果生成；缺页的内容可能不完整。')
    }
    lines.push('')
    lines.push('有了可定位的节或定理之后，这一页会先出整章骨架，再按节标题右侧的「生成本节」逐节生成。')
  }
  return lines.join('\n')
}

/**
 * The `group` block both exercise routes answer with (2026-12-14).
 *
 * Only what the client needs to name the product and to scope the chat round:
 * the printed label, the section, the stem it must look for among the chapter's
 * products, and the problems' addresses in book order.
 * @param {import('../exercise-page.js').ExerciseGroup} group - the group.
 * @param {string} stem - the product's stem.
 * @returns {{ label: string, sectionId: string, stem: string, addresses: string[] }} the block.
 */
function exerciseGroupBody(group, stem) {
  return { label: group.label, sectionId: group.sectionId, stem, addresses: group.addresses }
}

/**
 * The `problems` block both exercise routes answer with (2026-12-14).
 *
 * The statement is the book's own text, verbatim and untruncated: the client
 * decides how much of it to show. `hasSolution` says whether the stored sidecar
 * already holds an answer for that address, which is how the client knows which
 * problems the chat round still has to ask for.
 * @param {import('../exercise-page.js').ExerciseGroup} group - the group.
 * @param {import('../exercise-page.js').ExerciseSolution[]} items - the answers on disk.
 * @returns {Array<{ address: string, number: string, page: number, title: string, statement: string, hasSolution: boolean }>} the block.
 */
function exerciseProblemsBody(group, items) {
  const solved = new Set()
  for (const item of Array.isArray(items) ? items : []) {
    if (typeof item.body === 'string' && item.body.trim() !== '') solved.add(item.address)
  }
  return group.problems.map(problem => ({
    address: problem.address,
    number: problem.number,
    page: problem.page,
    title: problem.title,
    statement: problem.statement,
    hasSolution: solved.has(problem.address),
  }))
}

/**
 * The answers one product keeps: stored, adopted and this turn's, in that order.
 *
 * Stored answers are authoritative — the sidecar is what a rebuild projects, so
 * a re-sent answer for an address replaces the body (and its `updatedAt`), while
 * an identical body keeps the moment it was first written. Adopted answers (a
 * page written before the sidecar existed) only fill addresses nothing stored.
 * @param {import('../exercise-page.js').ExerciseSolution[]} stored - the sidecar's answers.
 * @param {Array<{ address: string, body: string }>} adopted - the answers an existing page holds.
 * @param {Array<{ address: string, body: string }>} fresh - this turn's answers.
 * @param {string} now - the ISO stamp for a newly written body.
 * @returns {import('../exercise-page.js').ExerciseSolution[]} the merged answers.
 */
function mergeExerciseSolutions(stored, adopted, fresh, now) {
  /** @type {Map<string, import('../exercise-page.js').ExerciseSolution>} */
  const items = new Map()
  for (const item of Array.isArray(stored) ? stored : []) items.set(item.address, item)
  for (const item of Array.isArray(adopted) ? adopted : []) {
    if (items.has(item.address)) continue
    items.set(item.address, { address: item.address, body: item.body, updatedAt: now })
  }
  for (const item of Array.isArray(fresh) ? fresh : []) {
    const previous = items.get(item.address)
    const same = previous !== undefined && previous.body.trim() === item.body.trim()
    items.set(item.address, {
      address: item.address,
      body: item.body,
      updatedAt: same && previous !== undefined ? previous.updatedAt : now,
    })
  }
  return [...items.values()]
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createNoteRoutes(context) {
  const { config, options, catalog, chapterFromQuery, activeLibrary, mutationBody, chapterPdf, pending } = context

  /**
   * Generic note-page actions registered by an optional companion bundle.
   * Without one the lists are empty and the page renders exactly as before.
   * @param {'noteActions' | 'pageActions'} key - registry accessor.
   * @returns {object[]} the registered descriptors.
   */
  function extensionActions(key) {
    const registry = options !== null && options !== undefined ? options.extensions : null
    if (registry === null || registry === undefined || typeof registry[key] !== 'function') return []
    try {
      const list = registry[key]()
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  /**
   * Whether an optional companion with this extension id is live in the Host.
   *
   * The registry only holds a companion whose bundle is enabled and whose
   * `apply` ran, so this is the Host-side `math-figure` gate (the client uses
   * `figureAddonAvailable` on the same condition). A registry without `has`
   * reads as off: an old harness keeps its previous behaviour.
   * @param {string} id - extension id (`math-figure`).
   * @returns {boolean} true only when the companion is registered now.
   */
  function extensionActive(id) {
    const registry = options !== null && options !== undefined ? options.extensions : null
    if (registry === null || registry === undefined || typeof registry.has !== 'function') return false
    try {
      return registry.has(id) === true
    } catch {
      return false
    }
  }

  /**
   * The background writer of the chapter exercise index (片 A, 2026-12-19).
   *
   * One per route table unless a test injects `options.exerciseQuiz`. The note
   * page never awaits it: `schedule` queues the refresh and the response has
   * already been sent; every failure is only a warning.
   */
  const quizService = options !== null && options !== undefined
    && options.exerciseQuiz !== null && typeof options.exerciseQuiz === 'object'
    && typeof options.exerciseQuiz.schedule === 'function'
    ? options.exerciseQuiz
    : createExerciseQuizService()

  /** Log one background warning without letting a broken logger reach a request. */
  function warnBackground(message) {
    try {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn(message)
    } catch {
      // ignore
    }
  }

  /**
   * The HTML cache of the chapter textbook-exercise page (片 B, 2026-12-19).
   *
   * One per route table; tests may inject `options.chapterExerciseService`.
   * It reads the index A already warmed and writes only
   * `.pdfdesk/exercises/<book>/<code>/chapter.html` + `bank.meta.json`.
   */
  const chapterExerciseService = options !== null && options !== undefined
    && options.chapterExerciseService !== null && typeof options.chapterExerciseService === 'object'
    && typeof options.chapterExerciseService.ensure === 'function'
    ? options.chapterExerciseService
    : createChapterExerciseService()

  /**
   * Make sure the canonical exercise index of one matched chapter exists and
   * return it (片 B). The source is read exactly like `note-html` reads it, so
   * the address space and the question statements are the note page's own;
   * A's `quizService.ensure` is awaited here because the page cannot render
   * without the index. It re-reads the chapter's legacy sidecars on every
   * call, so an answer written by the old `exercise-page` chain is picked up
   * (and invalidates the chapter HTML hash) on the next page load.
   *
   * `ensure` never rejects: a failed refresh warns and falls back to the last
   * stored index. A chapter with no source at all still gets an (empty) index.
   * @param {{ ok: true, book: object, chapter: object }} match - the chapter row pair.
   * @returns {Promise<{ library: object, index: object | null }>} the library and the canonical index.
   */
  async function ensureChapterQuizFor(match) {
    const library = await activeLibrary()
    let prepared = null
    try {
      prepared = await readNotePreviewSource({
        library,
        book: match.book.id,
        code: match.chapter.code,
        chapterPdf,
        vault: options !== null && options !== undefined ? (options.ocrVault ?? null) : null,
      })
    } catch {
      prepared = null
    }
    let source
    let chosen = null
    if (prepared !== null && prepared !== undefined && prepared.ok === true) {
      source = prepared.source
      chosen = prepared.chosen ?? null
    } else {
      source = await readSource(library, match.book.id, match.chapter.code).catch(() => null)
    }
    /** @type {{ library: object, book: string, code: string, source?: object, chosen?: object }} */
    const input = { library, book: match.book.id, code: match.chapter.code }
    if (source !== undefined && source !== null) input.source = source
    if (chosen !== null && chosen !== undefined) input.chosen = chosen
    let ensured = null
    try {
      // A's service is the single flight/queue for this chapter; tests that
      // inject a schedule-only spy still work through the same entry.
      if (typeof quizService.ensure === 'function') ensured = await quizService.ensure(input)
      else if (typeof quizService.schedule === 'function') ensured = await quizService.schedule(input)
    } catch (error) {
      warnBackground(`[pdfdesk:chapter-exercises] index refresh failed: ${String(error && error.message ? error.message : error)}`)
    }
    let index = ensured !== null && ensured !== undefined && ensured.ok === true
      && ensured.index !== null && typeof ensured.index === 'object'
      ? ensured.index
      : null
    if (index === null) {
      index = await readChapterQuiz({ library, book: match.book.id, code: match.chapter.code }).catch(() => null)
    }
    return { library, index }
  }

  /**
   * One note-row link per canonical textbook-exercise group. The unified
   * chapter viewer is one tab; the per-group suffix only keeps the rows
   * distinct for projection/emission while the row's first address selects
   * the exact question once the tab opens.
   * @param {object | null} index - canonical chapter exercise index.
   * @returns {Array<{stem: string, label: string, addresses: string[]}>} note projection inputs.
   */
  function textbookExerciseRows(index) {
    const groups = index !== null && typeof index === 'object' && Array.isArray(index.groups) ? index.groups : []
    const rows = []
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i]
      if (group === null || typeof group !== 'object') continue
      const sectionId = typeof group.sectionId === 'string' && group.sectionId !== '' ? group.sectionId : `section-${i + 1}`
      const label = typeof group.label === 'string' && group.label.trim() !== '' ? group.label.trim() : '习题'
      const addresses = Array.isArray(group.addresses) ? group.addresses.filter(value => typeof value === 'string' && value !== '') : []
      if (addresses.length === 0) continue
      rows.push({ stem: textbookExerciseLink(sectionId), label, addresses })
    }
    return rows
  }

  /**
   * Eagerly build both chapter-exercise files from the note's chapter source:
   * `.pdfdesk/exercises/<book>/<code>/index.json` (statements, grouping, merged
   * answers) and `chapter.html` (the unified galaxy overview plus section and
   * question views). Deterministic, no model/network; never rejects to a
   * caller — a failure only warns and the on-demand route retries later.
   * @param {{ ok: true, book: object, chapter: object }} match - chapter rows.
   * @returns {Promise<boolean>} true when both files are ready.
   */
  async function warmChapterExercises(match) {
    try {
      const { library, index } = await ensureChapterQuizFor(match)
      if (index === null) return false
      const rendered = await chapterExerciseService.ensure({
        library,
        book: match.book.id,
        code: match.chapter.code,
        index,
        bookTitle: typeof match.book.title === 'string' ? match.book.title : '',
        chapterTitle: typeof match.chapter.title === 'string' ? match.chapter.title : '',
        theme: 'light',
        assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
      })
      if (rendered === null || rendered === undefined || rendered.ok !== true) {
        warnBackground(`[pdfdesk:chapter-exercises] background HTML refresh failed: ${String(rendered?.error || 'render failed')}`)
        return false
      }
      return true
    } catch (error) {
      warnBackground(`[pdfdesk:exercise-quiz] background refresh failed: ${String(error && error.message ? error.message : error)}`)
      return false
    }
  }

  /**
   * The workbench-owned folder where a companion's portable note images live.
   * Note HTML already inlines local images; pointing assetDir here lets a
   * relative `figure.svg` reference travel with the library backup.
   * @param {object} library - active library.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {string} the absolute folder.
   */
  function noteAssetDir(library, book, code) {
    return join(library.libraryDir, '.pdfdesk', 'illustrations', book, code)
  }

  /**
   * The session services the note task runs on. Read at call time: the Host
   * may still be settling its agent registry when the route is mounted.
   * @returns {object | null} `{ agents, query, workspace, presets, agentOptions }`, or null.
   */
  function sessionServices() {
    if (options === null || options === undefined || typeof options.sessionServices !== 'function') return null
    try {
      return options.sessionServices()
    } catch {
      return null
    }
  }

  /** Rendered-document ceiling; a test may lower it through the context. */
  const previewMaxHtml = Number(options !== null && options !== undefined ? options.notePreviewMaxHtml : 0)
  const maxPreviewHtml = Number.isFinite(previewMaxHtml) && previewMaxHtml > 0 ? previewMaxHtml : NOTE_PREVIEW_MAX_BYTES
  // The saved notebook page has its own ceiling so a test can exercise the 413
  // path without building a 16 MB document; both default to the same limit.
  const noteViewMaxHtml = Number(options !== null && options !== undefined ? options.noteHtmlMaxHtml : 0)
  const maxNoteHtml = Number.isFinite(noteViewMaxHtml) && noteViewMaxHtml > 0 ? noteViewMaxHtml : NOTE_PREVIEW_MAX_BYTES
  // The short answer-card call is bounded at 45 s; a test lowers it through the context.
  const answerCardMaxMs = Number(options !== null && options !== undefined ? options.answerCardTimeoutMs : 0)
  const answerCardTimeoutMs = Number.isFinite(answerCardMaxMs) && answerCardMaxMs > 0 ? answerCardMaxMs : undefined
  // One card's reload is one bounded model call; a test lowers its deadline
  // through the context, like the answer-card one.
  const reloadMaxMs = Number(options !== null && options !== undefined ? options.noteReloadTimeoutMs : 0)
  const noteReloadTimeoutMs = Number.isFinite(reloadMaxMs) && reloadMaxMs > 0 ? reloadMaxMs : undefined
  // The intent judgement is bounded at 20 s; a test lowers it through the context.
  const intentMaxMs = Number(options !== null && options !== undefined ? options.intentTimeoutMs : 0)
  const intentTimeoutMs = Number.isFinite(intentMaxMs) && intentMaxMs > 0 ? intentMaxMs : undefined

  /**
   * The chapter, its source and the 习题 group one exercise request names
   * (2026-12-14).
   *
   * Both exercise routes take a group the same way: by one of its addresses
   * (what the note page's circle carries) or by its section (`section=s-1`, what
   * a caller that only knows the section has). The group's addresses are
   * recomputed from the chapter source — never taken from the request — so the
   * page the Host writes always covers the book's own run.
   * @param {{ book: string, code: string, address: string, section: string }} input - the request's naming.
   * @returns {Promise<{ ok: true, match: object, library: object, group: import('../exercise-page.js').ExerciseGroup } | { ok: false, status: number, code: string, message: string }>} the target or the refusal.
   */
  async function exerciseTargetOf(input) {
    const match = resolveChapter(await catalog(), input.book, input.code)
    if (match.ok !== true) {
      return { ok: false, status: match.code === 'unknown-chapter' ? 404 : 400, code: match.code, message: match.message }
    }
    const library = await activeLibrary()
    const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code, chapterPdf, vault: options?.ocrVault ?? null })
    if (prepared.ok !== true) {
      // No address space, no group: the same refusal the note routes answer with,
      // under the one code this domain calls it.
      return { ok: false, status: prepared.status, code: 'no-source', message: prepared.message }
    }
    const address = typeof input.address === 'string' ? input.address.trim() : ''
    const section = typeof input.section === 'string' ? input.section.trim() : ''
    if (address === '' && section === '') {
      return { ok: false, status: 400, code: 'bad-address', message: '缺少地址（address）或节（section）' }
    }
    if (address !== '' && !isNoteAddress(address)) {
      return { ok: false, status: 400, code: 'bad-address', message: '地址必须形如 thm-exr-1' }
    }
    const groups = exerciseGroupsOf(prepared.source)
    const group = address !== ''
      ? groups.find(item => item.addresses.includes(address))
      : groups.find(item => item.sectionId === section)
    if (group === undefined) {
      return {
        ok: false,
        status: 404,
        code: 'unknown-exercise',
        message: `这一章没有这一组习题（${address !== '' ? address : section}）`,
      }
    }
    return { ok: true, match, library, group }
  }

  /**
   * Validate one address-less AI homework target (H52).
   *
   * The named Markdown must be a real product of this chapter, its stem must
   * name `习题N`, every section must carry a non-empty statement and proof,
   * and the address must be one of the statement-derived `hw-…` addresses of
   * the current text.  Only that exact Markdown file is involved; nothing
   * here reads or writes the canonical exercise index.
   * @param {{ book: string, code: string, name: string, address: string }} input - the request's naming.
   * @returns {Promise<{ ok: true, match: object, library: object, name: string, address: string } | { ok: false, status: number, code: string, message: string }>} the target or the refusal.
   */
  async function homeworkTargetOf(input) {
    const match = resolveChapter(await catalog(), input.book, input.code)
    if (match.ok !== true) {
      return { ok: false, status: match.code === 'unknown-chapter' ? 404 : 400, code: match.code, message: match.message }
    }
    const name = typeof input.name === 'string' ? input.name : ''
    if (!/\.(?:md|markdown)$/iu.test(name) || name.includes('/') || name.includes('\\')) {
      return { ok: false, status: 400, code: 'bad-name', message: '习题页名称不合法' }
    }
    if (exerciseLabelFromStem(name.replace(/\.(?:md|markdown)$/iu, '')) === '') {
      return { ok: false, status: 400, code: 'not-homework', message: '这份产物不是无地址的作业解答' }
    }
    const library = await activeLibrary()
    const dir = chapterArtifactDir(library, match.book.id, match.chapter.code)
    const info = await stat(join(dir, name)).catch(() => null)
    if (info === null || !info.isFile()) {
      return { ok: false, status: 404, code: 'missing-page', message: '这份习题页的 Markdown 已经不在了' }
    }
    if (info.size > NOTE_PREVIEW_MAX_BYTES) {
      return { ok: false, status: 413, code: 'too-large', message: '这份 Markdown 产物超过 16MB' }
    }
    const markdown = await readFile(join(dir, name), 'utf8').catch(() => null)
    if (typeof markdown !== 'string') {
      return { ok: false, status: 415, code: 'not-text', message: '这份产物不能作为作业解答读取' }
    }
    const anchors = homeworkAnchorsOf(markdown)
    if (anchors === null) {
      return { ok: false, status: 400, code: 'not-homework', message: '这份产物不是无地址的作业解答（需要每节都有题干和解答）' }
    }
    const address = typeof input.address === 'string' ? input.address.trim() : ''
    if (!anchors.some(anchor => anchor.address === address)) {
      return { ok: false, status: 404, code: 'unknown-exercise', message: '这道题不在当前作业页的题目指纹里' }
    }
    return { ok: true, match, library, name, address }
  }

  /**
   * The answers an existing page already holds, adopted so a rewrite keeps them.
   *
   * The page's own `<stem>.addresses.json` is the precise map (`headingIndex` →
   * address); without a current one the sections are paired with the group's
   * addresses by position, and only when the counts are equal. A page this
   * module wrote reads back the very bodies the sidecar holds, so the adoption
   * is a no-op for every page but a hand-written or pre-sidecar one.
   * @param {{ dir: string, stem: string, book: string, code: string, group: import('../exercise-page.js').ExerciseGroup }} input - the product being written.
   * @returns {Promise<Array<{ address: string, body: string }>>} the adopted answers.
   */
  async function exerciseAdoptedOf(input) {
    const mdPath = join(input.dir, `${input.stem}.md`)
    const markdown = await readFile(mdPath, 'utf8').catch(() => null)
    if (typeof markdown !== 'string') return []
    const info = await stat(mdPath).catch(() => null)
    if (info === null) return []
    const anchors = await readHeadingAnchors(join(input.dir, addressesNameOf(`${input.stem}.md`)), {
      book: input.book,
      code: input.code,
      source: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
    })
    return exerciseSolutionsFromMarkdown(markdown, input.group.addresses, anchors)
  }

  /**
   * Write the screen page of one exercise product, right after its Markdown.
   *
   * 2026-12-14 (T-116): the page used to be materialised lazily, the first time
   * somebody opened it — so a freshly written exercise product had no `.html` in
   * the listing, and the note card's 「打开《…解答》」 press had nothing to open
   * (the reader saw only the chat answer). The Host now renders it at write time
   * through the very same renderer `/artifact-html` uses, and records the same
   * document sidecar, so the file exists from the first moment.
   *
   * A render failure is not a write failure — the lazy route still has its own
   * chance — so it is only logged and reported as `html: false`. 2026-12-16:
   * always go through the one renderer here. The cached HTML can now go stale
   * from catalog metadata alone (new title/stars or a changed ring count), so
   * comparing only `mtime(html) >= mtime(md)` would leave the old page behind.
   * @param {{ dir: string, stem: string, library: object, match: object }} input - where and which product.
   * @returns {Promise<boolean>} true when `<stem>.html` and its sidecar are current.
   */
  async function materializeExerciseHtml(input) {
    const htmlPath = join(input.dir, `${input.stem}.html`)
    const metaPath = `${htmlPath}.meta.json`
    const mdPath = join(input.dir, `${input.stem}.md`)
    const [htmlInfo, metaInfo, mdInfo] = await Promise.all([
      stat(htmlPath).catch(() => null),
      stat(metaPath).catch(() => null),
      stat(mdPath).catch(() => null),
    ])
    try {
      const rendered = await renderArtifactHtml(
        input.library,
        input.match.book,
        input.match.chapter,
        [`${input.stem}.md`],
      )
      if (rendered.ok !== true) return false
      await writeTextAtomic(htmlPath, rendered.html)
      await writeTextAtomic(metaPath, htmlMetaBody(rendered.source, rendered.scaffold, rendered.catalog, rendered.homework))
      return true
    } catch (error) {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn(`[pdfdesk:exercise-page] the html render failed: ${String(error && error.message ? error.message : error)}`)
      }
      return false
    }
  }

  /**
   * Write one exercise page: the Markdown first, then the address sidecar that
   * describes exactly that file, then the screen page.
   *
   * The sidecar's whole identity is the Markdown's size and mtime, so the two
   * are always written together — a page rewritten without its new map would
   * lose every anchor, and a map describing the previous page is refused as a
   * whole by `artifact-html`. The rendered `.html` and its meta are written last
   * (see {@link materializeExerciseHtml}).
   * @param {{ dir: string, book: string, code: string, stem: string, group: import('../exercise-page.js').ExerciseGroup, items: import('../exercise-page.js').ExerciseSolution[], library: object, match: object }} input - what to write and from which answers.
   * @returns {Promise<boolean>} true when the screen page is current too.
   */
  async function writeExercisePage(input) {
    const mdName = `${input.stem}.md`
    const mdPath = join(input.dir, mdName)
    /** @type {Map<string, string>} */
    const bodies = new Map()
    for (const item of input.items) {
      if (item.body.trim() === '') continue
      bodies.set(item.address, item.body)
    }
    await writeTextAtomic(mdPath, buildExerciseMarkdown(input.group, bodies))
    const info = await stat(mdPath)
    const addresses = buildExerciseAddresses({
      book: input.book,
      code: input.code,
      addresses: input.group.addresses,
      source: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
    })
    await writeTextAtomic(join(input.dir, addressesNameOf(mdName)), `${JSON.stringify(addresses, null, 2)}\n`)
    const ready = await materializeExerciseHtml({ dir: input.dir, stem: input.stem, library: input.library, match: input.match })
    return ready
  }

  /**
   * Ensure the additive catalog exists with a stable galaxy seed and current
   * layout count. A later merge fills only missing metadata fields; nothing
   * already fixed is overwritten (2026-12-16).
   * @param {{ dir: string, mdName: string, book: string, code: string, addresses: string[], catalog: object | null, fresh?: unknown }} input - where and what to merge.
   * @returns {Promise<{ catalog: object, path: string, changed: boolean }>} the merged catalog and whether its file changed.
   */
  async function syncExerciseCatalog(input) {
    const path = join(input.dir, catalogNameOf(input.mdName))
    const merged = mergeCatalog(input.catalog, Array.isArray(input.fresh) ? input.fresh : [], {
      book: input.book,
      code: input.code,
      knownAddresses: input.addresses,
      count: input.addresses.length,
    })
    if (merged.changed) await writeTextAtomic(path, `${JSON.stringify(merged.catalog, null, 2)}\n`)
    return { ...merged, path }
  }

  /** One in-process write chain per homework sidecar, so two tasks finishing together cannot drop one another's entry. */
  const homeworkWriteQueues = new Map()

  /**
   * Store one scaffold for an address-less homework question (H52).
   *
   * The identity is the question's statement-derived `hw-…` address, not a
   * heading position, so reordering or a proof-only rewrite keeps it.  The
   * write goes to `<stem>.homework.json` and nowhere else: no canonical index,
   * no `.addresses.json`, no `.scaffold.json` and never the Markdown itself.
   * @param {{ book: string, code: string, name: string, address: string }} target - the clicked homework question.
   * @param {{ mode: string, steps: Array<object> }} scaffold - the parsed card.
   * @returns {Promise<void>} resolves after the sidecar is atomically stored.
   */
  async function writeHomeworkScaffoldResult(target, scaffold) {
    const resolved = await homeworkTargetOf({
      book: target.book,
      code: target.code,
      name: target.name,
      address: target.address,
    })
    if (resolved.ok !== true) throw new Error(resolved.message)
    if (scaffold.mode !== 'same' && scaffold.mode !== 'steps') throw new Error('拆解内容不合法')
    const steps = homeworkStepsForStorage(scaffold.steps)
    if (steps === null) throw new Error('拆解内容不合法')
    const dir = chapterArtifactDir(resolved.library, resolved.match.book.id, resolved.match.chapter.code)
    const path = join(dir, homeworkScaffoldNameOf(resolved.name))
    const previous = homeworkWriteQueues.get(path) ?? Promise.resolve()
    const write = previous.catch(() => {}).then(async () => {
      const existing = await readFile(path, 'utf8').catch(() => '')
      const text = mergeHomeworkScaffold(existing, {
        book: resolved.match.book.id,
        code: resolved.match.chapter.code,
      }, {
        address: resolved.address,
        mode: scaffold.mode,
        steps,
        updatedAt: new Date().toISOString(),
      })
      await writeTextAtomic(path, text)
    })
    homeworkWriteQueues.set(path, write)
    try {
      await write
    } finally {
      if (homeworkWriteQueues.get(path) === write) homeworkWriteQueues.delete(path)
    }
  }

  /**
   * Write one silent scaffold result. A legacy product keeps its
   * `scaffold.json` sidecar; a canonical chapter-sheet target (`section` set)
   * needs no Markdown product. Both also update the canonical chapter index,
   * so a result written from either page survives the next index rebuild.
   * @param {{ book: string, code: string, name: string, address: string, section?: string }} target - the clicked page.
   * @param {{ mode: string, steps: Array<object> }} scaffold - the parsed card.
   * @returns {Promise<void>} resolves after the result is atomically stored.
   */
  async function writeScaffoldTaskResult(target, scaffold) {
    if (target.homework === true) {
      await writeHomeworkScaffoldResult(target, scaffold)
      return
    }
    const section = typeof target.section === 'string' ? target.section.trim() : ''
    const resolved = await exerciseTargetOf({ book: target.book, code: target.code, address: target.address, section })
    if (resolved.ok !== true) throw new Error(resolved.message)
    const library = resolved.library
    const group = resolved.group
    if (section !== '' && group.sectionId !== section) throw new Error('这个地址不属于所请求的分节')
    const headingIndex = group.addresses.indexOf(target.address)
    if (headingIndex < 0) throw new Error('这个地址不在这份习题页的地址表里')
    if (!SCAFFOLD_MODES.includes(scaffold.mode) || !Array.isArray(scaffold.steps)
      || scaffold.steps.length === 0 || scaffold.steps.length > 6) throw new Error('拆解内容不合法')
    const steps = scaffold.steps.map(step => ({
      title: step.title,
      statement: step.statement,
      proof: step.proof,
    }))
    if (section === '') {
      // Legacy artifact target: keep its sidecar current for /artifact-html.
      const dir = chapterArtifactDir(library, target.book, target.code)
      const mdPath = join(dir, target.name)
      const info = await stat(mdPath).catch(() => null)
      if (info === null || !info.isFile()) throw new Error('这份习题页的 Markdown 已经不在了')
      if (!/\.(?:md|markdown)$/iu.test(target.name) || target.name.includes('/') || target.name.includes('\\')) throw new Error('习题页名称不合法')
      const identity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
      const scaffoldPath = join(dir, scaffoldNameOf(target.name))
      const existing = await readFile(scaffoldPath, 'utf8').catch(() => null)
      const kept = typeof existing === 'string'
        ? parseScaffold(existing, { book: target.book, code: target.code, source: identity })
        : []
      const items = kept.filter(entry => !(entry.headingIndex === headingIndex && entry.mode === scaffold.mode))
      items.push({ headingIndex, mode: scaffold.mode, steps })
      items.sort((left, right) => left.headingIndex - right.headingIndex
        || SCAFFOLD_MODES.indexOf(left.mode) - SCAFFOLD_MODES.indexOf(right.mode))
      await writeTextAtomic(scaffoldPath, `${JSON.stringify({
        format: SCAFFOLD_FORMAT,
        book: target.book,
        code: target.code,
        source: identity,
        items,
      }, null, 2)}\n`)
    }
    // The canonical index is the shared store for both page kinds. A new run
    // replaces this mode while keeping the other modes for the same question.
    const quiz = await ensureChapterQuizFor(resolved.match)
    if (quiz.index === null) throw new Error('章节习题索引不可用')
    const now = new Date().toISOString()
    const current = optionalRecord(quiz.index.scaffolds[target.address]) ?? {}
    const scaffolds = {
      ...quiz.index.scaffolds,
      [target.address]: {
        ...current,
        [scaffold.mode]: { steps, origin: CANONICAL_SCAFFOLD_ORIGIN, updatedAt: now },
      },
    }
    await writeChapterQuiz({
      library,
      book: resolved.match.book.id,
      code: resolved.match.chapter.code,
      index: { ...quiz.index, scaffolds, generatedAt: now },
    })
  }

  /** @type {ReturnType<typeof createExerciseScaffoldService> | null} */
  let exerciseScaffoldTasks = null
  function scaffoldTasks() {
    if (exerciseScaffoldTasks === null) {
      exerciseScaffoldTasks = createExerciseScaffoldService({
        sessionServices,
        writeScaffold: writeScaffoldTaskResult,
        dataDir: config.dataDir,
        timeoutMs: Number(options?.exerciseScaffoldTimeoutMs) || 0,
        feedbackTimeoutMs: Number(options?.exerciseScaffoldFeedbackTimeoutMs) || 0,
      })
    }
    return exerciseScaffoldTasks
  }

  return [
      // 2026-12-16: 同逻辑 / 按逻辑 / 自动 are silent background exercise tasks.
      // The page posts the exact prompt; a fresh hidden session runs it and the
      // Host writes the scaffold sidecar, so no visible chat pane is opened and
      // no message is injected into the conversation the reader was using.
      {
        path: `${PREFIX}/exercise-scaffold-task`,
        async handler(request, response, url) {
          if (request.method === 'GET') {
            if (!allows(request, response, 'GET')) return
            const taskId = url.searchParams.get('taskId') ?? ''
            if (taskId === '') {
              const book = url.searchParams.get('book') ?? ''
              const code = url.searchParams.get('code') ?? ''
              if (book === '' || code === '') {
                fail(response, 400, 'bad-lookup', '缺少 taskId，或要恢复的章节 book / code')
                return
              }
              sendJson(response, 200, { ok: true, task: scaffoldTasks().latestFor(book, code) })
              return
            }
            const state = scaffoldTasks().status(taskId)
            if (state === null) {
              fail(response, 404, 'unknown-task', '这个拆解任务已不在（可能重启过 DSH）')
              return
            }
            sendJson(response, 200, state)
            return
          }
          if (request.method !== 'POST') {
            fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
            return
          }
          if (!isSameOrigin(request)) {
            fail(response, 403, 'cross-origin', '拒绝跨站写入')
            return
          }
          const body = await mutationBody(request, response, 64 * 1024)
          if (body === undefined) return
          const record = bodyRecord(body)
          const action = String(record.action ?? 'start')
          if (action === 'feedback') {
            const result = await scaffoldTasks().feedback({
              taskId: typeof record.taskId === 'string' ? record.taskId : '',
              question: typeof record.question === 'string' ? record.question : '',
            })
            if (result.ok !== true) {
              fail(response, result.error?.code === 'unknown-task' ? 404 : 400,
                result.error?.code ?? 'bad-feedback', result.error?.message ?? '反馈发送失败')
              return
            }
            sendJson(response, 200, result)
            return
          }
          if (action !== 'start') {
            fail(response, 400, 'bad-action', '这个接口接受 start 或 feedback')
            return
          }
          const name = typeof record.name === 'string' ? record.name : ''
          const section = typeof record.section === 'string' ? record.section.trim() : ''
          const canonical = section !== ''
          const mode = typeof record.mode === 'string' ? record.mode : ''
          const prompt = typeof record.prompt === 'string' ? record.prompt : ''
          const homework = record.homework === true
          if (!canonical && (!/\.(?:md|markdown)$/iu.test(name) || name.includes('/') || name.includes('\\'))) {
            fail(response, 400, 'bad-name', '习题页名称不合法')
            return
          }
          if (homework && canonical) {
            fail(response, 400, 'bad-target', '作业题目不能带章节分节')
            return
          }
          if (!SCAFFOLD_MODES.includes(mode) || prompt.trim() === '' || prompt.length > 32000) {
            fail(response, 400, 'bad-request', '拆解请求缺少模式或原文')
            return
          }
          try {
            if (homework) {
              // H52: an address-less AI homework answer targets its own
              // Markdown and its `<stem>.homework.json` sidecar only.  The
              // canonical target lookup and write below stay untouched.
              const target = await homeworkTargetOf({
                book: typeof record.book === 'string' ? record.book : '',
                code: typeof record.code === 'string' ? record.code.toLowerCase() : '',
                name,
                address: typeof record.address === 'string' ? record.address : '',
              })
              if (target.ok !== true) {
                fail(response, target.status, target.code, target.message)
                return
              }
              const book = target.match.book.id
              const code = target.match.chapter.code
              const started = scaffoldTasks().start({
                book,
                code,
                name,
                address: target.address,
                mode,
                prompt,
                section: '',
                homework: true,
                target: { book, code, name, address: target.address, section: '', homework: true },
              })
              sendJson(response, 200, { ok: true, taskId: started.taskId })
              return
            }
            const target = await exerciseTargetOf({
              book: typeof record.book === 'string' ? record.book : '',
              code: typeof record.code === 'string' ? record.code.toLowerCase() : '',
              address: typeof record.address === 'string' ? record.address : '',
              section,
            })
            if (target.ok !== true) {
              fail(response, target.status, target.code, target.message)
              return
            }
            if (section !== '' && target.group.sectionId !== section) {
              fail(response, 404, 'unknown-exercise', '这个地址不属于所请求的分节')
              return
            }
            if (!canonical) {
              const dir = chapterArtifactDir(target.library, target.match.book.id, target.match.chapter.code)
              const info = await stat(join(dir, name)).catch(() => null)
              if (info === null || !info.isFile()) {
                fail(response, 404, 'missing-page', '这份习题页的 Markdown 已经不在了')
                return
              }
            }
            const book = target.match.book.id
            const code = target.match.chapter.code
            const started = scaffoldTasks().start({
              book,
              code,
              name,
              address: String(record.address ?? ''),
              mode,
              prompt,
              section,
              target: { book, code, name, address: typeof record.address === 'string' ? record.address : '', section },
            })
            sendJson(response, 200, { ok: true, taskId: started.taskId })
          } catch (error) {
            fail(response, 500, 'scaffold-task-failed', String(error && error.message ? error.message : error))
          }
        },
      },
      // N3: the chapter notebook the answer card is saved into. GET reads it
      // (missing file is an empty notebook, never a 404); POST only applies the
      // two client verbs — append a block to an existing card, or create/merge
      // one card — with the N0 schema as the validator. N5 adds the pruning
      // verbs (hide / restore / review) and `due=1`, which also returns the
      // pruned cards whose silent review is due. N7c adds two chapter-level
      // verbs: `reset-guide` (clear the 导读 blocks + retire the 导读 branch)
      // and `organize` (group and de-duplicate each card's blocks). There is
      // deliberately no delete/purge verb: a tombstone stays a tombstone.
      // N2a lets `hide` / `restore` name one `blockId` and prune that block
      // instead of the card; without it both verbs answer exactly as before.
      // 2026-12-14 (片 E): `answer-quiz` stores the reader's choices on the quiz
      // block itself (`quiz.answers`); it is the only verb that writes a
      // reader's answer rather than the model's.
    {
      path: `${PREFIX}/notebook`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          if (!allows(request, response, 'GET')) return
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          try {
            const library = await activeLibrary()
            const notebook = await readNotebook(library, match.book.id, match.chapter.code)
            const payload = { ok: true, notebook }
            // The review queue is the same notebook filtered by duePruned; the
            // full notebook still travels so the client can show the card and
            // keep one shape for both reads.
            if (url.searchParams.get('due') === '1') payload.due = duePruned(notebook, Date.now())
            // The answer-card picker asks for the chapter's skeleton entries
            // separately so the common read stays cheap. A missing/unreadable
            // source simply offers no extra targets; existing cards still work.
            if (url.searchParams.get('targets') === '1') {
              let source = null
              try {
                const prepared = await readNotePreviewSource({
                  library,
                  book: match.book.id,
                  code: match.chapter.code,
                  chapterPdf,
                  vault: options?.ocrVault ?? null,
                })
                if (prepared.ok === true) source = prepared.source
              } catch {
                source = null
              }
              if (source === null) source = await readSource(library, match.book.id, match.chapter.code).catch(() => null)
              payload.targets = noteSourceTargets(source)
            }
            sendJson(response, 200, payload)
          } catch (error) {
            fail(response, 500, 'notebook-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (!allows(request, response, 'POST')) return
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response, 256 * 1024)
        if (body === undefined) return
        const record = bodyRecord(body)
        const action = String(record.action ?? '')
        if (!NOTEBOOK_ACTIONS.has(action)) {
          fail(response, 400, 'invalid-action', '这个接口接受 add-block、upsert、hide、restore、review、reset-guide、organize、answer-quiz、hide-blocks、restore-blocks 或 delete-block')
          return
        }
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
        const match = resolveChapter(await catalog(), book, code)
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          const [notebook, storedSource] = await Promise.all([
            readNotebook(library, match.book.id, match.chapter.code),
            readSource(library, match.book.id, match.chapter.code),
          ])
          const at = Date.now()
          if (action === 'save-reflection' || action === 'delete-reflection') {
            const next = action === 'save-reflection'
              ? saveReflection(notebook, record, at)
              : deleteReflection(notebook, typeof record.id === 'string' ? record.id : '', at)
            if (next === notebook) {
              fail(response, 400, 'bad-reflection', '感悟内容、锚点或 id 不合法')
              return
            }
            const storedNotebook = await writeNotebook(library, match.book.id, match.chapter.code, next)
            sendJson(response, 200, { ok: true, notebook: storedNotebook })
            return
          }
          // N7c: the 导读 reset is chapter-level, not card-level. The notebook
          // loses the three 导读 block types (a card left with no blocks is
          // removed outright, because a tombstone would keep the next generated
          // guide invisible), and the chapter's 导读 branch is archived and
          // forgotten so the next generation starts a fresh conversation
          // instead of reopening the one whose notes were just deleted.
          if (action === 'reset-guide') {
            const cleared = clearGuide(notebook, at)
            const sessions = await readChapterSessions(library.libraryDir, match.book.id, match.chapter.code)
            if (sessions !== null) {
              const branchId = branchSessionId(sessions, 'guide')
              if (branchId !== '') {
                const services = sessionServices()
                const workspace = services === null ? null : services.workspace
                if (workspace !== null && workspace !== undefined && typeof workspace.archiveSession === 'function') {
                  try {
                    await workspace.archiveSession(branchId, { stopActivity: true })
                  } catch {
                    // Archiving is cleanup; the mapping still goes, so the old
                    // branch is never reopened even when archiving fails.
                  }
                }
              }
              const nextSessions = withoutBranchSession(sessions)
              if (nextSessions !== sessions) {
                await writeChapterSessions(library.libraryDir, match.book.id, match.chapter.code, nextSessions)
              }
            }
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(library, match.book.id, match.chapter.code, cleared),
            })
            return
          }
          // N7c 「整理笔记」: the browser has no safe way to reorder blocks (a
          // write has to merge with whatever changed on disk meanwhile), so the
          // Host applies the pure tidy behind the same action whitelist.
          if (action === 'organize') {
            const organized = organizeNotebook(notebook, at)
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(library, match.book.id, match.chapter.code, organized),
            })
            return
          }
          // 2026-12-14 (片 E): the reader pressed 提交 on a quiz block. The
          // answers are stored on that block (`quiz.answers`) instead of the
          // block being rewritten, and the answer is the same `{ ok, notebook }`
          // every other write answers. Only two things are this verb's own: the
          // block id's shape and the answer sheet's shape. They are refused
          // before the notebook is asked (a malformed id or sheet is a client
          // bug whatever the stored state is), while a card or block that does
          // not exist is a 404 — the same `fail` style the other verbs use for
          // "there is nothing here to write".
          if (action === 'answer-quiz') {
            const address = typeof record.address === 'string' ? record.address : ''
            const blockId = typeof record.blockId === 'string' && BLOCK_TARGET.test(record.blockId)
              ? record.blockId
              : ''
            if (blockId === '') {
              fail(response, 400, 'bad-block', 'blockId 必须是 blk- 开头的块编号')
              return
            }
            const answers = Array.isArray(record.answers) ? record.answers : null
            const sheetOk = answers !== null
              && answers.length > 0
              && answers.length <= QUIZ_ANSWERS_MAX
              && answers.every(item => Number.isInteger(item) && item >= 0 && item <= 9)
            if (!sheetOk) {
              fail(response, 400, 'bad-answers', `answers 必须是 0–9 的整数数组（1–${QUIZ_ANSWERS_MAX} 项）`)
              return
            }
            const quizCard = cardOf(notebook, address)
            if (quizCard === null) {
              fail(response, 404, 'no-card', '这张卡还没有收入笔记')
              return
            }
            const quizBlocks = Array.isArray(quizCard.blocks) ? quizCard.blocks : []
            const quizBlock = quizBlocks.find(block => block !== null && typeof block === 'object' && block.id === blockId)
            if (quizBlock === undefined) {
              fail(response, 404, 'no-block', '这张卡上没有这个块')
              return
            }
            // The reader's answers live on a `check` block (the store's own rule).
            // A block that is not one has no quiz to answer, and `setQuizAnswer`
            // would refuse it by returning the same notebook — a no-op this
            // route must not report as a write.
            if (quizBlock.type !== 'check') {
              fail(response, 400, 'bad-block', '这个块不是答题块')
              return
            }
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(
                library,
                match.book.id,
                match.chapter.code,
                setQuizAnswer(notebook, address, blockId, answers, at),
              ),
            })
            return
          }
          // 2026-12-14 (片 I): one example's blocks are hidden/restored as a
          // group. The page's group title line carries the whole list
          // (`data-pdfdesk-blocks`) instead of one id per request, because the
          // notebook must not be rewritten once per block and a half-hidden
          // group is exactly the state the page cannot render. The list is
          // chapter-wide, not card-wide: an example's 条目 sit on different cards
          // (its first item's card holds the title line, the 推导 / 卡点 of later
          // items on their own), so there is no address to look a card up by and
          // `address` is accepted and ignored. Only the list's shape is this
          // route's own; which blocks exist and what state they are in belongs to
          // the store. A list no card carries is a 404 — the same "there is
          // nothing here to write" the block-level verbs answer, and the store
          // would otherwise answer 200 while changing nothing.
          if (action === 'hide-blocks' || action === 'restore-blocks') {
            const blockIds = Array.isArray(record.blockIds) ? record.blockIds : null
            const listOk = blockIds !== null
              && blockIds.length > 0
              && blockIds.length <= BLOCKS_BODY_MAX
              && blockIds.every(item => typeof item === 'string' && BLOCK_TARGET.test(item))
            if (!listOk) {
              fail(response, 400, 'bad-blocks', `blockIds 必须是 1–${BLOCKS_BODY_MAX} 个 blk- 开头的块编号`)
              return
            }
            const known = new Set()
            for (const item of Array.isArray(notebook.cards) ? notebook.cards : []) {
              for (const block of Array.isArray(item.blocks) ? item.blocks : []) {
                if (block !== null && typeof block === 'object' && typeof block.id === 'string') known.add(block.id)
              }
            }
            if (!blockIds.some(item => known.has(item))) {
              fail(response, 404, 'no-block', '笔记里没有这些块')
              return
            }
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(
                library,
                match.book.id,
                match.chapter.code,
                setBlocksHidden(notebook, blockIds, action === 'hide-blocks', at),
              ),
            })
            return
          }
          // 2026-12-15 (T-20261215-09): 「重新插入」 physically removes the one
          // qa block a chat answer was inserted as. This is not `hide`: the
          // block leaves `cards` (and a card left empty leaves the notebook),
          // so locate's duplicate check can write the answer again instead of
          // answering `skipped`. Address + block id is the exact identity; a
          // missing card or block is the same 404 the other block verbs use.
          if (action === 'delete-block') {
            const address = typeof record.address === 'string' ? record.address.trim() : ''
            const blockId = typeof record.blockId === 'string' && BLOCK_TARGET.test(record.blockId)
              ? record.blockId
              : ''
            if (address === '') {
              fail(response, 400, 'bad-address', 'delete-block 需要 address')
              return
            }
            if (blockId === '') {
              fail(response, 400, 'bad-block', 'blockId 必须是 blk- 开头的块编号')
              return
            }
            const target = cardOf(notebook, address)
            if (target === null) {
              fail(response, 404, 'no-card', '这张卡还没有收入笔记')
              return
            }
            const targetBlocks = Array.isArray(target.blocks) ? target.blocks : []
            if (!targetBlocks.some(block => block !== null && typeof block === 'object' && block.id === blockId)) {
              fail(response, 404, 'no-block', '这张卡上没有这个块')
              return
            }
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(
                library,
                match.book.id,
                match.chapter.code,
                removeBlock(notebook, address, blockId, at),
              ),
            })
            return
          }
          // N5 pruning verbs only touch a card the notebook already has: an
          // address that exists merely in the source is not a card yet, so
          // there is nothing to hide, restore or review.
          if (action === 'hide' || action === 'restore' || action === 'review') {
            const address = typeof record.address === 'string' ? record.address : ''
            // N2a: `hide` / `restore` take an optional `blockId` and then prune
            // that one block instead of the whole card. An absent `blockId`
            // keeps the whole-card path byte for byte; a malformed one is
            // refused before the store is asked (an id for a block this card
            // does not carry is not an error — the store leaves it untouched).
            // `review` never reads the field.
            const blockId = action === 'review' || record.blockId === undefined || record.blockId === null
              ? ''
              : (typeof record.blockId === 'string' && BLOCK_TARGET.test(record.blockId) ? record.blockId : null)
            if (blockId === null) {
              fail(response, 400, 'invalid-block', 'blockId 必须是 blk- 开头的块编号')
              return
            }
            const target = cardOf(notebook, address)
            if (target === null) {
              fail(response, 400, 'no-card', '这张卡还没有收入笔记')
              return
            }
            // Only `pass`/`fail` reach advanceReview: anything else answered 400
            // just below, and hide/restore never read it.
            const result = record.result === 'pass' || record.result === 'fail' ? record.result : null
            if (action === 'review' && result === null) {
              fail(response, 400, 'invalid-result', 'review 需要 result: pass 或 fail')
              return
            }
            const next = action === 'hide'
              ? (blockId === '' ? hideCard(notebook, target.address, at) : hideBlock(notebook, target.address, blockId, at))
              : action === 'restore'
                ? (blockId === '' ? restoreCard(notebook, target.address, at) : restoreBlock(notebook, target.address, blockId, at))
                : advanceReview(notebook, target.address, { result: result ?? undefined }, at)
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(library, match.book.id, match.chapter.code, next),
            })
            return
          }
          // A chapter P4b has not touched yet has no stored source record. The
          // address space is still derivable from its text, and a card must be
          // validatable before the reader opens the chapter in the new reader;
          // the preview route builds the same record in memory. `upsert` also
          // always asks the preview source: an older stored parser version can
          // lack addresses the note page and exercise index already show (c07:
          // parser 11 knew 19 of 38 exercise addresses), and those new cards
          // must validate against today's address space.
          let source = storedSource
          if (action === 'upsert' || source === null) {
            let prepared = null
            try {
              prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code, chapterPdf, vault: options?.ocrVault ?? null })
            } catch {
              prepared = null
            }
            if (prepared !== null && prepared !== undefined && prepared.ok === true) source = prepared.source
          }
          const card = optionalRecord(record.card)
          const knownAddresses = (Array.isArray(notebook.cards) ? notebook.cards : [])
            .map(item => (item !== null && typeof item === 'object' ? item.address : ''))
            .filter(item => typeof item === 'string' && item !== '')
          const patch = validateNotePatch({
            address: record.address ?? (card === null ? '' : card.address),
            block: record.block,
            blocks: Array.isArray(record.blocks) ? record.blocks : (card === null ? undefined : card.blocks),
          }, source, { knownAddresses })
          if (patch.ok !== true) {
            fail(response, 400, 'bad-card', describeNoteCardErrors(patch.errors))
            return
          }
          const persistedBlocks = await Promise.all(patch.blocks.map(block => persistNoteFigureImages(block, {
            config,
            libraryDir: library.libraryDir,
            book: match.book.id,
            code: match.chapter.code,
          })))
          const now = Date.now()
          let next = notebook
          let duplicate = false
          if (action === 'add-block') {
            // Inserting into a card needs that card: an address only in the
            // source is what kind `upsert` is for (the client asks exactly that).
            if (cardOf(next, patch.address) === null) {
              fail(response, 400, 'no-card', '这张卡还没有收入笔记，先用 upsert 建卡')
              return
            }
            // A block the card already carries is not appended again: the walk
            // turn writes its `guide-derivation` block back when the answer
            // settles, and 「加载卡片」 then posts the very same block. The file
            // is not touched and the read notebook answers as it is; only the
            // success shape gains the optional `duplicate` flag.
            let appended = 0
            for (const block of persistedBlocks) {
              const target = cardOf(next, patch.address)
              if (target !== null && cardHasBlock(target, block)) {
                duplicate = true
                continue
              }
              const after = addBlock(next, patch.address, block, now)
              if (after !== next) {
                next = after
                appended += 1
              }
            }
            if (duplicate && appended === 0) {
              sendJson(response, 200, { ok: true, notebook, duplicate: true })
              return
            }
          } else {
            const meta = buildNoteIndex(source).byAddress.get(patch.address)
            const existing = cardOf(next, patch.address)
            const kind = meta === undefined || meta === null
              ? (existing === null ? '' : existing.kind)
              : meta.kind
            if (kind === '') {
              fail(response, 400, 'bad-card', '这个地址在 source 里没有卡片类型')
              return
            }
            // An upsert retry (or a create-vs-add-block race) must not append
            // the same writable block twice. add-block already has this guard;
            // upsert is the create path for a skeleton entry, so it needs the
            // same idempotence before touching the store.
            let blocks = persistedBlocks
            if (existing !== null) {
              blocks = persistedBlocks.filter(block => !cardHasBlock(existing, block))
              if (blocks.length === 0) {
                sendJson(response, 200, { ok: true, notebook, duplicate: true })
                return
              }
            }
            next = upsertCard(next, {
              address: patch.address,
              kind,
              ...(meta === undefined || meta === null ? {} : { title: meta.title, page: meta.page }),
              blocks,
            }, now)
          }
          sendJson(response, 200, {
            ok: true,
            notebook: await writeNotebook(library, match.book.id, match.chapter.code, next),
            ...(duplicate ? { duplicate: true } : {}),
          })
        } catch (error) {
          fail(response, 400, 'notebook-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 「生成本章笔记」后台任务. POST starts (or joins) one chapter's single-flight
      // generation; GET polls its state and, with `log=1`, the raw support log.
      // A missing prefix/source/OCR answers a 409 code the client can turn into
      // the matching action; missing session/model services answer 503.
      // POST with `{ action: 'cancel' }` is the user's 「停止」: it stops the
      // named waiting/running task, which then settles as `cancelled` (archived
      // and slot-free) instead of `failed`. It answers `{ ok, task }` and needs
      // no chapter: the task id already names the job.
      // 2026-12-14: `kind: 'locate'` reuses the same endpoint for the one turn
      // that decides where an answer goes when its own words named no printed
      // item (the client's 「放到哪个条目」 box). Its GET task carries the
      // resolved `address` and that 条目's printed `title`.
    {
      path: `${PREFIX}/note-task`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          if (!allows(request, response, 'GET')) return
          const taskId = url.searchParams.get('task') ?? ''
          // A Host restart empties the in-memory registry and the finished-task
          // TTL prunes it after 30 minutes; the support log is written once when
          // a task ends and outlives both. Fall back to it (read-only, no write,
          // no TTL change) so a tab that still follows the old id reads the
          // real terminal state instead of `unknown-task`. A live task is still
          // answered from memory, unchanged.
          let task = readNoteTask(taskId)
          if (task === null) task = noteTaskFromLog(taskId, await readNoteLog(config.dataDir, taskId))
          if (task === null) {
            fail(response, 404, 'unknown-task', '这个任务不存在或已过期（Host 可能重启过），请重试')
            return
          }
          const payload = { ok: true, task }
          if (url.searchParams.get('log') === '1') {
            payload.log = await readNoteLog(config.dataDir, taskId)
          }
          sendJson(response, 200, payload)
          return
        }
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, NOTE_TASK_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        // 「停止」 is a verb on an existing task, not a new generation: it is
        // answered before the kind/chapter preconditions, because the id names
        // the job and a finished task cannot be resolved from a chapter anyway.
        if (String(record.action ?? '') === 'cancel') {
          const cancelId = typeof record.taskId === 'string' ? record.taskId.trim() : ''
          if (cancelId === '') {
            fail(response, 400, 'invalid-task', '停止生成需要 taskId')
            return
          }
          const cancelled = cancelNoteTask(cancelId)
          if (cancelled.ok !== true) {
            fail(response, 409, 'not-running', '这个任务已经结束或不存在，不需要停止')
            return
          }
          sendJson(response, 200, { ok: true, task: cancelled.task })
          return
        }
        // User-triggered retrospective of a finished run. This is not another
        // generation: it never touches the notebook, task state or scorecard.
        // Stop a live run first, so the review always sees a settled snapshot.
        if (String(record.action ?? '') === 'review') {
          const reviewId = typeof record.taskId === 'string' ? record.taskId.trim() : ''
          if (reviewId === '') {
            fail(response, 400, 'invalid-task', '复盘需要一个已结束的任务 id')
            return
          }
          const questionInput = record.question
          if (questionInput !== undefined && questionInput !== null && typeof questionInput !== 'string') {
            fail(response, 400, 'bad-question', '复盘问题必须是文本')
            return
          }
          const question = typeof questionInput === 'string' ? questionInput.trim() : ''
          if ([...question].length > NOTE_REVIEW_QUESTION_CHARS) {
            fail(response, 400, 'bad-question', `复盘问题最多 ${NOTE_REVIEW_QUESTION_CHARS} 字`)
            return
          }
          const status = readNoteTask(reviewId)
          if (status !== null && (status.state === 'waiting' || status.state === 'running')) {
            fail(response, 409, 'task-running', '生成还在进行；先停止或等它结束，再让模型复盘')
            return
          }
          let source = readNoteTaskForReview(reviewId)
          if (source === null || source.process === null) {
            const log = await readNoteLog(config.dataDir, reviewId)
            if (log !== null) {
              source = {
                state: typeof log.state === 'string' ? log.state : '',
                process: log.process !== null && typeof log.process === 'object' ? log.process : null,
                error: log.error !== null && typeof log.error === 'object' ? log.error : null,
                model: log.model !== null && typeof log.model === 'object' ? log.model : null,
              }
            }
          }
          if (source === null) {
            fail(response, 404, 'unknown-task', '找不到这次生成的记录，无法复盘')
            return
          }
          if (source.process === null) {
            fail(response, 409, 'no-process', '这次生成没有留下过程记录，无法复盘')
            return
          }
          const services = sessionServices()
          if (services === null || services === undefined || services.llm === null || services.llm === undefined) {
            fail(response, 503, 'session-unavailable', '模型服务尚未就绪，不能复盘这次任务')
            return
          }
          try {
            const text = await reviewNoteTask({
              process: source.process,
              error: source.error,
              model: source.model,
              question,
              llm: services.llm,
            })
            sendJson(response, 200, { ok: true, text })
          } catch (error) {
            const code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'review-failed'
            fail(response, code === 'review-timeout' ? 504 : code === 'no-llm' ? 503 : 502,
              code === 'no-llm' ? 'session-unavailable' : code,
              String(error !== null && error !== undefined && error.message ? error.message : '复盘失败'))
          }
          return
        }
        const kind = record.kind === 'absorb'
          ? 'absorb'
          : record.kind === 'answer' ? 'answer' : record.kind === 'locate' ? 'locate' : record.kind === 'generate' ? 'generate' : ''
        if (kind === '') {
          fail(response, 400, 'invalid-kind', '这个接口只支持生成笔记（kind:generate）、收入笔记（kind:absorb）、按例子/检验答案（kind:answer）或定位落点（kind:locate）')
          return
        }
        // 2026-12-14 (片 G): a 「补齐缺的」 run reuses this endpoint and names the
        // addresses it may write (`only`). The route owns the field's shape only:
        // absent (or empty after trimming) keeps `only` out of the start request
        // so the body stays the one an older client sends, a non-array or an
        // array with a non-string item is a 400, and the address space plus the
        // write window belong to `startNoteTask`. `absorb`/`answer` never read it.
        let only
        if (kind === 'generate' && record.only !== undefined && record.only !== null) {
          if (!Array.isArray(record.only) || record.only.some(item => typeof item !== 'string')) {
            fail(response, 400, 'bad-only', 'only 必须是地址字符串数组')
            return
          }
          const wanted = [...new Set(record.only.map(item => item.trim()).filter(item => item !== ''))]
          if (wanted.length > 0) only = wanted
        }
        if (kind === 'absorb' && (record.card === null || typeof record.card !== 'object' || Array.isArray(record.card))) {
          fail(response, 400, 'bad-card', '缺少要收入的卡片（card）')
          return
        }
        const card = kind === 'absorb' ? optionalRecord(record.card) : null
        // N8: 「按例子的证明」 (walk) and 「检验理解」 (check) reuse this endpoint.
        // The route only settles the shape it owns — a known verb and a
        // non-empty address; the address space and the block contract belong to
        // `startNoteTask`. `card` is absorb's, so an answer task needs none.
        /** @type {'' | 'walk' | 'check'} */
        const answerAction = record.action === 'walk' ? 'walk' : record.action === 'check' ? 'check' : ''
        if (kind === 'answer' && answerAction === '') {
          fail(response, 400, 'invalid-action', '这个接口只支持 walk（按例子的证明）或 check（检验理解）')
          return
        }
        const answerAddress = kind === 'answer' && typeof record.address === 'string' ? record.address : ''
        if (kind === 'answer' && answerAddress.trim() === '') {
          fail(response, 400, 'bad-address', '缺少地址（address）')
          return
        }
        // 2026-12-14: 「收入笔记」 falls back to this endpoint when the answer's own
        // words name no printed item (`no-address`): the reader says where it
        // goes in their own words and the model judges it in a hidden branch.
        // The route owns only the two fields' presence and size — which address
        // exists is `startNoteTask`'s and the locate turn's, never the route's —
        // so a 400 here always means a client bug, not a bad chapter.
        let locateText = ''
        let locateHint = ''
        if (kind === 'locate') {
          locateText = typeof record.text === 'string' ? record.text.trim() : ''
          if (locateText === '') {
            fail(response, 400, 'bad-text', '缺少要定位的答疑回答原文（text）')
            return
          }
          if (locateText.length > NOTE_LOCATE_TEXT_CHARS) {
            fail(response, 400, 'bad-text', `回答原文太长了（最多 ${NOTE_LOCATE_TEXT_CHARS} 字）`)
            return
          }
          locateHint = typeof record.hint === 'string' ? record.hint.trim() : ''
          if (locateHint === '') {
            fail(response, 400, 'bad-hint', '缺少落点说明（hint）：读者要放到哪个条目')
            return
          }
          if (locateHint.length > NOTE_LOCATE_HINT_CHARS) {
            fail(response, 400, 'bad-hint', `落点说明太长了（最多 ${NOTE_LOCATE_HINT_CHARS} 字）`)
            return
          }
        }
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
        const match = resolveChapter(await catalog(), book, code)
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const services = sessionServices()
        if (services === null || services.agents === undefined || services.agents === null
          || services.query === undefined || services.query === null
          || typeof services.query.readSession !== 'function') {
          fail(response, 503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
          return
        }
        if (typeof chapterPdf !== 'function') {
          fail(response, 503, 'unavailable', '会话服务尚未就绪，请稍后再试')
          return
        }
        try {
          const library = await activeLibrary()
          const result = await startNoteTask({
            kind,
            library,
            book: match.book.id,
            code: match.chapter.code,
            chapter: match.chapter,
            bookTitle: String(match.book.title ?? ''),
            chapterTitle: String(match.chapter.title ?? ''),
            choice: optionalRecord(record.choice),
            card,
            replace: record.replace === true,
            // N8: only an answer task carries these three; a generate/absorb
            // start passes `undefined`, so its request is unchanged.
            action: kind === 'answer' && answerAction !== '' ? answerAction : undefined,
            address: kind === 'answer' ? answerAddress : undefined,
            blockId: kind === 'answer' && typeof record.blockId === 'string' ? record.blockId : undefined,
            // 2026-12-14: only a locate task carries these two; every other kind
            // passes `undefined`, so its start object is exactly what it was.
            text: kind === 'locate' ? locateText : undefined,
            hint: kind === 'locate' ? locateHint : undefined,
            // Additive N7e: a section run reuses this same endpoint. An absent
            // scope keeps the whole-chapter generation unchanged; an explicit
            // unknown value is refused by startNoteTask, not silently widened.
            scope: typeof record.scope === 'string' ? record.scope : undefined,
            section: typeof record.section === 'string' ? record.section : undefined,
            // 片 G: only a non-empty address list crosses this line; an absent or
            // emptied one leaves the start object exactly as it was.
            ...(only === undefined ? {} : { only }),
            // A failed/cancelled generation may leave Host-owned draft cards.
            // `resumeFrom` names that earlier task; the runner revalidates the
            // cards against the fresh source and current scope before using them.
            ...(kind === 'generate' && typeof record.resumeFrom === 'string' && record.resumeFrom.trim() !== ''
              ? { resumeFrom: record.resumeFrom.trim() }
              : {}),
            ...(kind === 'generate' && record.fillEmpty === true ? { fillEmpty: true } : {}),
            chapterPdf,
            vault: options?.ocrVault ?? null,
            // 2026-12-19: notes and the chapter's collected exercises are built
            // together. The runner calls this only after a successful generate;
            // it is deterministic and failure-isolated from the note task.
            ...(kind === 'generate' ? { afterNoteReady: () => warmChapterExercises(match) } : {}),
            pending,
            services,
            config,
          })
          if (result.ok !== true) {
            fail(response, result.status, result.code, result.message)
            return
          }
          sendJson(response, 202, { ok: true, taskId: result.taskId })
        } catch (error) {
          fail(response, 500, 'task-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // The live preview: render the cards the client has so far, against the
      // same address space the task validates against. It writes nothing — no
      // notebook, no HTML file, not even the derived source record (the preview
      // builds it in memory when P4b has not run yet). An address the model
      // copied short is repaired exactly like the task; a batch whose cards are
      // all unknown renders the fixed empty state with 200 so a live poll never
      // pauses the preview. A bad block or a cap still answers 400.
    {
      path: `${PREFIX}/note-preview`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, NOTE_PREVIEW_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
        const match = resolveChapter(await catalog(), book, code)
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        if (!Array.isArray(record.cards)) {
          fail(response, 400, 'bad-cards', 'cards 必须是数组')
          return
        }
        try {
          const library = await activeLibrary()
          const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code, chapterPdf, vault: options?.ocrVault ?? null })
          if (prepared.ok !== true) {
            fail(response, prepared.status, prepared.code, prepared.message)
            return
          }
          const verdict = validateNoteCards(record.cards, prepared.source, { tolerateUnknown: true })
          // The live preview carries the raw cards the task has streamed so
          // far, including an address the model may have copied short. A batch
          // that is only unknown addresses is not an error here: the preview
          // renders the fixed empty state and the next poll tries again. Any
          // other contract error (a bad block, a cap, a malformed envelope)
          // still answers 400, exactly like the strict route did.
          const errors = Array.isArray(verdict.errors) ? verdict.errors : []
          const unknownOnly = errors.length > 0
            && errors.every(error => error !== null && typeof error === 'object' && error.code === 'unknown-address')
          if (verdict.ok !== true && !unknownOnly) {
            fail(response, 400, 'bad-cards', describeNoteCardErrors(errors))
            return
          }
          const cards = verdict.ok === true
            ? toNotebookCards(verdict.cards, prepared.source)
            : []
          const notebook = {
            format: 1,
            version: 1,
            book: match.book.id,
            code: match.chapter.code,
            updatedAt: 0,
            cards,
            prune: [],
          }
          const quiz = await ensureChapterQuizFor(match)
          const canonicalExerciseRows = textbookExerciseRows(quiz.index)
          const exercises = canonicalExerciseRows.length > 0
            ? canonicalExerciseRows
            : await exerciseProductsOf(library, match)
          // 2026-12-13: the note page is the chapter's skeleton first — index,
          // sections, every 条目 and its page render at once, before the model
          // answers anything; a written entry still renders its cards.
          const { markdown, callouts, toc } = projectNoteDocument(
            // 2026-12-14 (片 E): an answer run in flight leaves a grey placeholder
            // where its block will land; the registry that knows it is the Host's.
            notebook, prepared.source, {
              view: 'full',
              exercises,
              skeleton: true,
              // 2026-12-19 (片 B): with the math-figure add-on live the chapter
              // page's 「课本习题」 owns the exercise entry, so the old 待写 习题
              // rows / 生成解答 circles are not drawn on this preview either.
              pendingAnswers: pendingAnswers(match.book.id, match.chapter.code),
            },
          )
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
            assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
            callouts,
            tocEntries: toc,
            // 2026-12-13: no 「生成本节」 buttons on the live preview. This page
            // is only on screen while a run owns the chapter, and the Host runs
            // one generation per chapter: a section button here could only join
            // the run already in flight (writing nothing for the section the
            // reader clicked) while the page said 「正在生成」. Generation actions
            // belong to the saved page, which is exactly when no run is live.
            sectionActions: [],
            note: true,
            // 2026-12-13: the main-line index starts collapsed — one 「目录」 line
            // the reader opens when wanted. Only a note page lists an explicit
            // TOC, so an exercise page (artifacts.js) keeps its own heading TOC.
            tocOpen: false,
            bridge: true,
            entryActions: extensionActions('noteActions'),
            extensionPageActions: extensionActions('pageActions'),
          })
          const bytes = Buffer.from(html, 'utf8')
          if (bytes.length > maxPreviewHtml) {
            fail(response, 413, 'too-large', '笔记预览超过 16MB，请减少卡片后再试')
            return
          }
          sendNoteHtml(response, bytes)
        } catch (error) {
          fail(response, 500, 'preview-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // The saved notebook as one self-contained, printable page (N4). Both
      // views are projections of the same cards: `full` keeps hidden/tombstoned
      // cards and marks them 已剪枝, `polished` drops them. Reading only — it
      // writes no notebook and no HTML file. A chapter with no notebook renders
      // the projection's skeleton (200, never a 404); a notebook whose source
      // record is missing still renders, with its cards under 未归类.
      //
      // 2026-12-13: the page's address space no longer comes from the stored
      // source record alone. That record is derived data P4b writes on request,
      // so a chapter the reader never opened had none — and the page then lost
      // its skeleton *and* its per-section 「生成本节」 buttons, i.e. the only
      // generation surface left after the entry stopped running the model on an
      // unwritten chapter. Each press became a silent no-op. The in-memory
      // record `readNotePreviewSource` builds (no extractor, no OCR, no write —
      // the same read `note-preview` already makes) restores it; a chapter that
      // cannot produce one falls back to the stored record and ends in the
      // fixed empty state exactly as before.
    {
      path: `${PREFIX}/note-html`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const requested = url.searchParams.get('view') ?? ''
        const view = requested === '' ? 'full' : requested
        if (view !== 'full' && view !== 'polished') {
          fail(response, 400, 'invalid-view', 'view 只能是 full 或 polished')
          return
        }
        try {
          const library = await activeLibrary()
          const [notebookRead, prepared] = await Promise.all([
            readNotebook(library, match.book.id, match.chapter.code),
            readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code, chapterPdf, vault: options?.ocrVault ?? null })
              .then(value => value, () => null),
          ])
          const source = prepared !== null && prepared !== undefined && prepared.ok === true
            ? prepared.source
            : await readSource(library, match.book.id, match.chapter.code)
          // The canonical chapter index already collects every textbook
          // exercise from the source (and merges generated/legacy answers), so
          // the note's per-group cards appear and link to 章节习题 as soon as
          // the note exists — no waiting for an old product to be generated.
          const quiz = await ensureChapterQuizFor(match)
          const canonicalExerciseRows = textbookExerciseRows(quiz.index)
          const exercises = canonicalExerciseRows.length > 0
            ? canonicalExerciseRows
            : await exerciseProductsOf(library, match)
          // Reading the note page must not mutate the chapter notebook. A
          // produced exercise group is projected as one summary row from the
          // existing exercise plan; old per-problem exercise blocks stay stored
          // but are ignored by the projection.
          const notebook = notebookRead
          const projected = projectNoteDocument(notebook, source, {
            view,
            exercises,
            skeleton: true,
            // The saved page is what the 按例子的证明 / 生成习题 press re-reads
            // while its answer task runs; draw the same 「正在生成…」 card the
            // live preview does, so the wait has a face here too.
            pendingAnswers: pendingAnswers(match.book.id, match.chapter.code),
          })
          // A chapter with nothing to address and no way to get one keeps the
          // fixed empty state today, and every press before it was a silent
          // no-op (2026-12-13): the entry starts no task on a chapter with no
          // card, so this page is the whole outcome of the press. Say why.
          const unavailable = projected.markdown === EMPTY_NOTE_MARKDOWN
            && prepared !== null && prepared !== undefined && prepared.ok !== true
          // A usable OCR note page keeps the re-OCR entry for pages the
          // recogniser flagged (2026-12-15): once the reader has explicitly
          // allowed this OCR, those pages no longer block the notes, but
          // fixing them is still one press on the page that names them.
          const ocrSource = prepared !== null && prepared !== undefined && prepared.ok === true
            && prepared.chosen !== null && typeof prepared.chosen === 'object'
            && prepared.chosen.provider === 'ocr'
          // A chapter that already has notebook cards keeps rendering them
          // when its OCR is blocked (`no-ocr`), so `unavailable` stays false.
          // The blocked sidecar still owns the re-OCR repair for the pages the
          // recogniser left empty or truncated: read its report and offer the
          // same page action on top of the existing notes (2026-12-20).
          const ocrBlocked = prepared !== null && prepared !== undefined
            && prepared.ok !== true && prepared.code === 'no-ocr'
          const ocr = unavailable || ocrSource || ocrBlocked
            ? await ocrGateReport(
              library.libraryDir, match.book.id, match.chapter.code, options?.ocrVault ?? null,
              typeof chapterPdf === 'function' ? (await chapterPdf(library, match.book.id, match.chapter.code)) ?? '' : '',
            )
            : null
          const markdown = unavailable
            ? unavailableNoteMarkdown(prepared, ocr)
            : projected.markdown
          const callouts = unavailable ? [] : projected.callouts
          const toc = unavailable ? [] : projected.toc
          const sections = unavailable ? [] : projected.sections
          // The pages the earlier run left truncated are the whole reason this
          // page has nothing to show, and re-recognising exactly those pages is
          // the way out. The button carries the page list; the pane spends the
          // one request (2026-12-13).
          const review = Array.isArray(ocr?.review) ? ocr.review : []
          // 2026-12-14: while the chapter's OCR job is running the button must
          // stay unclickable on every render of this page — switching away and
          // back used to rebuild it enabled. The Host's own job state is the
          // truth here; the bridge script refuses a busy button.
          const ocrService = options !== null && options !== undefined
            && options.ocr !== null && typeof options.ocr === 'object'
            ? options.ocr
            : null
          const ocrJob = ocrService !== null && typeof ocrService.status === 'function'
            ? ocrService.status(match.book.id, match.chapter.code)
            : null
          const ocrRunning = ocrJob !== null && ocrJob !== undefined && ocrJob.state === 'running'
          /** @type {object[]} */
          const pageActions = []
          if (review.length > 0) {
            const shown = review.slice(0, 6).join('、')
            const more = review.length > 6 ? ' 等' : ''
            const label = review.length === 1
              ? `OCR 不完整，重新识别未识别的第 ${review[0]} 页`
              : `OCR 不完整，重新识别未识别的 ${review.length} 页（第 ${shown}${more} 页）`
            pageActions.push({
              action: 're-ocr',
              label,
              pages: review,
              busy: ocrRunning,
            })
          }
          // 2026-12-15: an OCR that never passes (a figure page that loops at
          // `finish: 'length'`, or too many empty pages) must not leave the
          // notes blocked forever. The reader decides: this button records an
          // explicit allowance for the chapter (chapter-ocr accept), and the
          // gate then treats the same sidecar as usable. No automatic relax.
          if (unavailable && prepared.code === 'no-ocr' && ocr !== null) {
            pageActions.push({ action: 'allow-ocr', label: '仍然用当前 OCR 生成笔记' })
          }
          const pageAction = pageActions.length === 0
            ? undefined
            : pageActions.length === 1 ? pageActions[0] : pageActions
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          // 2026-12-17: only the saved note page carries the chapter-home
          // poster. Its data comes from the same projection as the cards below;
          // a fixed empty state (no source / nothing to address) has no cover.
          const cover = unavailable
            ? { html: '', css: '' }
            : await renderNoteCover({
              book: match.book.title ?? match.book.id ?? '',
              code: match.chapter.code,
              chapterTitle: match.chapter.title ?? '',
              cover: projected.cover,
            })
          // 2026-12-17: a saved page with a cover also gets the 按节 / 连读
          // reading shell. The live preview and the fixed empty state keep
          // their existing one-document flow untouched.
          const noteReader = cover.html === ''
            ? undefined
            : { cover: projected.cover, toc, sections, view }
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
            assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
            callouts,
            tocEntries: toc,
            sectionActions: sections,
            pageAction,
            note: true,
            // Same as the preview above: the note page's main-line index is a
            // collapsed one-liner by default (2026-12-13).
            tocOpen: false,
            bridge: true,
            entryActions: extensionActions('noteActions'),
            extensionPageActions: extensionActions('pageActions'),
            coverHtml: cover.html,
            coverCss: cover.css,
            noteReader,
          })
          const bytes = Buffer.from(html, 'utf8')
          if (bytes.length > maxNoteHtml) {
            fail(response, 413, 'too-large', '笔记页面超过 16MB，请减少卡片后再试')
            return
          }
          sendNoteHtml(response, bytes)
          // The canonical index was ensured above (before the note projection)
          // so every source exercise group already has its linked note row.
          // Finish warming the deterministic chapter HTML in the background;
          // this is core behaviour, independent of the optional illustration
          // add-on. Never awaited, and the on-demand route retries on failure.
          if (quiz.index !== null) {
            try {
              const pending = chapterExerciseService.ensure({
                library,
                book: match.book.id,
                code: match.chapter.code,
                index: quiz.index,
                bookTitle: typeof match.book.title === 'string' ? match.book.title : '',
                chapterTitle: typeof match.chapter.title === 'string' ? match.chapter.title : '',
                theme: 'light',
                assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
              })
              if (pending !== null && typeof pending === 'object' && typeof pending.catch === 'function') {
                pending.catch(error => {
                  warnBackground(`[pdfdesk:chapter-exercises] background HTML refresh failed: ${String(error && error.message ? error.message : error)}`)
                })
              }
            } catch (error) {
              warnBackground(`[pdfdesk:chapter-exercises] background HTML refresh failed: ${String(error && error.message ? error.message : error)}`)
            }
          }
        } catch (error) {
          fail(response, 500, 'note-html-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 2026-12-15: one note card's 重载. POST `{ book, code, address, katex? }`
      // asks the Host to regenerate exactly that card's guide content with one
      // short direct model call (`llm.stream`, high reasoning when advertised).
      // It is deliberately not a `note-task` kind: no chapter single-flight
      // slot, no hidden agent session, no task log. The module validates the
      // reply with `validateNoteCards`, replaces only that card's `guide-card`
      // slot(s) in place (keeping the block id, every other block and every
      // prune/hidden state) and writes the notebook once, atomically; every
      // failure before that write leaves the notebook untouched. The route owns
      // only the request shape and the chapter/address gate; `katex` is the
      // page-collected KaTeX error report, bounded inside the module.
    {
      path: `${PREFIX}/note-card-reload`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response, NOTE_RELOAD_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
        const match = resolveChapter(await catalog(), book, code)
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const address = typeof record.address === 'string' ? record.address.trim() : ''
        // A malformed or over-long address is a client bug; refuse it before
        // any source/model read (the pattern is the same bounded P4 rule the
        // notebook route uses, which is linear and cannot backtrack).
        if (address === '' || address.length > 200 || !isNoteAddress(address)) {
          fail(response, 400, 'bad-address', '地址不合法')
          return
        }
        try {
          const library = await activeLibrary()
          const result = await reloadNoteCard({
            library,
            book: match.book.id,
            code: match.chapter.code,
            address,
            katexErrors: typeof record.katex === 'string' ? record.katex : '',
            services: sessionServices(),
            timeoutMs: noteReloadTimeoutMs,
          })
          if (result.ok !== true) {
            fail(response, result.status, result.code, result.message)
            return
          }
          sendJson(response, 200, {
            ok: true,
            address: result.address,
            blockId: result.blockId,
            attempts: result.attempts,
          })
        } catch (error) {
          fail(response, 500, 'reload-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // N7a: one answer card, on demand. The client posts the 答疑 answer and
      // its address; the Host returns the card and writes nothing. An answer
      // that already carries the `pdfdesk-card` fence is parsed and validated
      // locally (zero tokens); only a fence-less answer starts one short,
      // history-free model turn. The card is never appended to the notebook —
      // the client keeps that decision and the existing absorb route.
    {
      path: `${PREFIX}/answer-card`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, ANSWER_CARD_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
        const match = resolveChapter(await catalog(), book, code)
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const address = typeof record.address === 'string' ? record.address.trim() : ''
        // An empty address is what the model writes when the turn never named
        // the printed item; the route resolves it below from the card's own
        // position or the answer prose. A malformed non-empty address is still
        // a client bug.
        if (address !== '' && !isNoteAddress(address)) {
          fail(response, 400, 'bad-address', '缺少合法的卡片地址')
          return
        }
        const text = typeof record.text === 'string' ? record.text : ''
        if (text.trim() === '') {
          fail(response, 400, 'bad-text', '缺少答疑回答文本')
          return
        }
        if (Buffer.byteLength(text, 'utf8') > ANSWER_TEXT_MAX_BYTES) {
          fail(response, 413, 'too-large', '回答文本超过 20KB，请缩短后再试')
          return
        }
        // The reader's own answer to "which item does this go to?" (`例 1`,
        // `定理 4.1.1`), typed in the client when the prose named nothing. It
        // is only another way to name the same printed item: when it resolves
        // it wins over the answer's own words, and when it does not the route
        // still reports `no-address` so the client can ask again.
        const position = typeof record.position === 'string' ? record.position.trim() : ''
        if (position.length > ANSWER_CARD_POSITION_MAX_CHARS) {
          fail(response, 400, 'bad-position', '落点太长了（最多 200 字）')
          return
        }
        try {
          // The address space comes from the chapter source, built in memory
          // when P4b has not run yet: validating a card must never write.
          const library = await activeLibrary()
          const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code, chapterPdf, vault: options?.ocrVault ?? null })
          if (prepared.ok !== true) {
            fail(response, prepared.status, prepared.code, prepared.message)
            return
          }
          // The card's own words are the last way to learn where it belongs:
          // `定理 4.1.1` in its position or its prose maps to the address the
          // chapter source already has. The reader's typed `position` is read
          // first (`resolveNoteAddress` prefers it). A reference that is unknown
          // or printed twice is not guessed; the reader is asked to open the
          // item first, or to type which one they meant.
          let target = address
          if (target === '') {
            const resolved = resolveNoteAddress({ text, position, source: prepared.source })
            if (resolved.address === '') {
              fail(response, 400, 'no-address', '这条回答没有对应到本章的条目，先点开对应条目再问，或在笔记里手写')
              return
            }
            target = resolved.address
          }
          const local = answerCardFromFence({ text, address: target, source: prepared.source })
          if (local.ok === true) {
            sendJson(response, 200, { ok: true, address: target, card: local.card, source: 'fence' })
            return
          }
          // Every failure except "there is no fence" is final: a broken card is
          // reported (422), never re-asked from a model that would guess.
          if (local.code !== 'no-fence') {
            fail(response, local.status, local.code, local.message)
            return
          }
          const services = sessionServices()
          if (services === null || services.agents === undefined || services.agents === null
            || services.query === undefined || services.query === null
            || typeof services.query.readSession !== 'function') {
            fail(response, 503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
            return
          }
          const generated = await generateAnswerCard({
            services,
            cwd: config.dataDir,
            address: target,
            text,
            timeoutMs: answerCardTimeoutMs,
          })
          if (generated.ok !== true) {
            fail(response, generated.status, generated.code, generated.message)
            return
          }
          const parsed = answerCardFromFence({ text: generated.output, address: target, source: prepared.source })
          if (parsed.ok !== true) {
            if (parsed.code === 'no-fence') fail(response, 422, 'bad-card', '模型没有按约定输出 pdfdesk-card 围栏')
            else fail(response, parsed.status, parsed.code, parsed.message)
            return
          }
          sendJson(response, 200, { ok: true, address: target, card: parsed.card, source: 'model' })
        } catch (error) {
          fail(response, 500, 'answer-card-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // INTENT: one very short judgement before a 答疑 send — is this asking
      // for a specific exercise to be solved? The client asks on every send
      // and fail-opens on any non-200, so the Host must be cheap and must not
      // guess: no model answer is a 502, not `other`. Nothing is written — no
      // chapter sessions.json, no notebook, no task record and no log.
    {
      path: `${PREFIX}/intent`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, INTENT_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        const result = await classifyIntent(record.text, {
          services: sessionServices(),
          cwd: config.dataDir,
          timeoutMs: intentTimeoutMs,
        })
        if (result.ok !== true) {
          fail(response, result.status, result.code, result.message)
          return
        }
        sendJson(response, 200, { ok: true, kind: result.kind })
      },
    },
      // 2026-12-14: one 习题 group as the page that generates it needs it.
      //
      // The note page's exercise row used to send the whole run to a chat round
      // that then wrote the page itself; now the Host owns the page and the
      // model writes answers into it. This read answers what that round needs to
      // know before it starts: which problems the group holds (statement and
      // page included), what the product is called, and which problems already
      // have an answer — so the round only asks for the rest. `address` is the
      // circle's own address (`thm-exr-1`); `section` is the other way in, for a
      // caller that names the run by its section. Nothing is written.
    {
      path: `${PREFIX}/exercise-index`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        try {
          const target = await exerciseTargetOf({
            book: url.searchParams.get('book') ?? '',
            code: (url.searchParams.get('code') ?? '').toLowerCase(),
            address: url.searchParams.get('address') ?? '',
            section: url.searchParams.get('section') ?? '',
          })
          if (target.ok !== true) {
            fail(response, target.status, target.code, target.message)
            return
          }
          const stem = await exerciseStemForGroup(target.library, target.match, target.group)
          const dir = chapterArtifactDir(target.library, target.match.book.id, target.match.chapter.code)
          const items = await readSolutions(join(dir, solutionsNameOf(`${stem}.md`)), {
            book: target.match.book.id,
            code: target.match.chapter.code,
            stem,
          })
          sendJson(response, 200, {
            ok: true,
            group: exerciseGroupBody(target.group, stem),
            problems: exerciseProblemsBody(target.group, items),
          })
        } catch (error) {
          fail(response, 500, 'exercise-index-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 2026-12-14: the Host side of one 习题 page.
      //
      // The product belongs to the group, not to the turn that happened to write
      // it: `ensure` creates `<stem>.md` with **every** problem of the run as its
      // own `##` section (the page's skeleton), the address sidecar the renderer
      // anchors by, and an empty answer sidecar. A later run posts the model's
      // fenced answers to `solutions`; the Host merges them into
      // `<stem>.solutions.json` and re-projects the Markdown from it, which is
      // what appends or replaces a proof without publishing a second page. The
      // new mtime is what makes `/pdfdesk/artifact-html` render the document
      // again — this module never writes HTML or its meta sidecar.
      //
      // `rebuild` is the repair verb: source + sidecar, no model answer.
    {
      path: `${PREFIX}/exercise-page`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, NOTE_TASK_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        const action = typeof record.action === 'string' ? record.action : ''
        if (!EXERCISE_PAGE_ACTIONS.has(action)) {
          fail(response, 400, 'bad-action', '这个接口接受 ensure、solutions 或 rebuild')
          return
        }
        try {
          const target = await exerciseTargetOf({
            book: typeof record.book === 'string' ? record.book : '',
            code: typeof record.code === 'string' ? record.code.toLowerCase() : '',
            address: typeof record.address === 'string' ? record.address : '',
            section: typeof record.section === 'string' ? record.section : '',
          })
          if (target.ok !== true) {
            fail(response, target.status, target.code, target.message)
            return
          }
          const book = target.match.book.id
          const code = target.match.chapter.code
          // The stem is derived, never taken from the request: one group keeps
          // one product even when a client passes a stale name along.
          const stem = await exerciseStemForGroup(target.library, target.match, target.group)
          const expected = { book, code, stem }
          const dir = chapterArtifactDir(target.library, book, code)
          const mdName = `${stem}.md`
          const mdPath = join(dir, mdName)
          const solutionsPath = join(dir, solutionsNameOf(mdName))
          const catalogPath = join(dir, catalogNameOf(mdName))
          await mkdir(dir, { recursive: true })
          const stored = await readSolutions(solutionsPath, expected)
          const storedCatalog = await readCatalog(catalogPath, { book, code })
          // Answers an older page already holds are adopted before anything is
          // re-projected, so a first pass over a product written the old way
          // (by `article_pdf`) keeps its proofs. With every problem already
          // answered there is nothing to adopt and the page is not read.
          const complete = stored.length >= target.group.addresses.length
          const adopted = complete
            ? []
            : await exerciseAdoptedOf({ dir, stem, book, code, group: target.group })
          const now = new Date().toISOString()
          let items = mergeExerciseSolutions(stored, adopted, [], now)

          if (action === 'solutions') {
            const text = typeof record.text === 'string' ? record.text : ''
            // A client that already parsed the answer may send the pairs; the
            // fenced text is the contract and wins when both are present.
            const fresh = Array.isArray(record.items)
              ? solutionsFromItems(record.items)
              : parseSolutionsAnswer(text)
            const scoped = fresh.filter(item => target.group.addresses.includes(item.address))
            if (scoped.length === 0) {
              fail(response, 422, 'no-solutions', '回答里没有这一组习题的 pdfdesk-solutions 围栏或地址标记')
              return
            }
            // 2026-12-16: the structured bank metadata rides in the same
            // answer. Known-group entries only; each field is filled once and
            // never overwritten, and the mystery sentence is built by script.
            await syncExerciseCatalog({
              dir, mdName, book, code, addresses: target.group.addresses,
              catalog: storedCatalog, fresh: record.catalog,
            })
            items = mergeExerciseSolutions(items, [], scoped, now)
            await writeTextAtomic(solutionsPath, serializeSolutionsSidecar({ book, code, stem, items }))
            await writeExercisePage({ dir, book, code, stem, group: target.group, items, library: target.library, match: target.match })
            sendJson(response, 200, {
              ok: true,
              stem,
              group: exerciseGroupBody(target.group, stem),
              problems: exerciseProblemsBody(target.group, items),
              written: scoped.length,
            })
            return
          }

          if (action === 'rebuild') {
            await syncExerciseCatalog({
              dir, mdName, book, code, addresses: target.group.addresses,
              catalog: storedCatalog,
            })
            await writeTextAtomic(solutionsPath, serializeSolutionsSidecar({ book, code, stem, items }))
            await writeExercisePage({ dir, book, code, stem, group: target.group, items, library: target.library, match: target.match })
            sendJson(response, 200, {
              ok: true,
              stem,
              group: exerciseGroupBody(target.group, stem),
              problems: exerciseProblemsBody(target.group, items),
            })
            return
          }

          const existing = await readFile(mdPath, 'utf8').catch(() => null)
          const existingText = typeof existing === 'string' ? existing : null
          const missing = existingText === null
            ? target.group.problems
            : missingExerciseStatements(existingText, target.group)
          // A page whose proofs could not be adopted (no sidecar, no current
          // address map, a heading count that does not line up) is left as it
          // is: rewriting it would delete answers this pass cannot name. The
          // next `solutions` call rewrites it deliberately, with the model's
          // answers in hand.
          const unattributable = existingText !== null && items.length === 0
            && /^\s*:::\s*prf\s*$/mu.test(existingText)
          if (!unattributable) {
            if (missing.length > 0) {
              await writeExercisePage({ dir, book, code, stem, group: target.group, items, library: target.library, match: target.match })
            } else if (existingText !== null) {
              // A complete page keeps its bytes: only its address map may be
              // missing or stale (a cleanup deleted the sidecar, a hand edit moved
              // the file). Re-anchoring it writes the map, never the page.
              const info = await stat(mdPath).catch(() => null)
              const anchors = info === null
                ? []
                : await readHeadingAnchors(join(dir, addressesNameOf(mdName)), {
                  book,
                  code,
                  source: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
                })
              if (info !== null && anchors.length < target.group.addresses.length) {
                const addresses = buildExerciseAddresses({
                  book,
                  code,
                  addresses: target.group.addresses,
                  source: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
                })
                await writeTextAtomic(join(dir, addressesNameOf(mdName)), `${JSON.stringify(addresses, null, 2)}\n`)
              }
            }
            // The empty sidecar is part of the group's page: writing it on the
            // first ensure is what lets every later read answer `hasSolution`.
            await writeTextAtomic(solutionsPath, serializeSolutionsSidecar({ book, code, stem, items }))
          }
          // Every ensured/existing group gets a catalog with a stable seed and
          // the current ring count, even when this pass only repaired sidecars.
          await syncExerciseCatalog({
            dir, mdName, book, code, addresses: target.group.addresses,
            catalog: storedCatalog,
          })
          // The screen page lands with the page itself, so a reader (or a
          // backup) finds `<stem>.html` the moment the group is ensured.
          await materializeExerciseHtml({ dir, stem, library: target.library, match: target.match })
          sendJson(response, 200, {
            ok: true,
            stem,
            group: exerciseGroupBody(target.group, stem),
            problems: exerciseProblemsBody(target.group, items),
          })
        } catch (error) {
          fail(response, 500, 'write-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 2026-12-19 (片 B): one chapter's textbook-exercise HTML, the body of
      // the reserved `课本习题` tab. It is not an artifact under `产物/` and
      // has no add-on gate at the route itself: the page is harmless to
      // render, and every entrance to it is gated on the client (plus the
      // note page's old exercise rows on the Host side). An explicit
      // `?theme=dark` is honoured; anything else is the light page.
      //
      // The route first awaits A's `quizService.ensure` — unlike note-html,
      // which only schedules it — because the page cannot be rendered without
      // the canonical index. The index is then rendered into
      // `<library>/.pdfdesk/exercises/<book>/<code>/chapter.html` (cached by
      // indexHash + renderer + theme + titles) and answered with the same
      // no-store/no-network headers as the note page. No model, no network,
      // no write to source/notebook/`产物/`.
    {
      path: `${PREFIX}/chapter-exercises`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const theme = (url.searchParams.get('theme') ?? '') === 'dark' ? 'dark' : 'light'
        try {
          const library = await activeLibrary()
          // The canonical exercise index is derived from the chapter source.
          // When OCR is flagged incomplete, the stored index may have been
          // built before that verdict (or before the current parser). Do not
          // present it as the whole chapter: show the same OCR gate the note
          // page uses and let the reader repair the named pages in place.
          const prepared = await readNotePreviewSource({
            library,
            book: match.book.id,
            code: match.chapter.code,
            chapterPdf,
            vault: options !== null && options !== undefined ? (options.ocrVault ?? null) : null,
          }).catch(() => null)
          if (prepared !== null && prepared !== undefined && prepared.ok !== true && prepared.code === 'no-ocr') {
            let pdfSource = ''
            if (typeof chapterPdf === 'function') {
              try {
                pdfSource = (await chapterPdf(library, match.book.id, match.chapter.code)) ?? ''
              } catch {
                pdfSource = ''
              }
            }
            let report = await ocrGateReport(
              library.libraryDir,
              match.book.id,
              match.chapter.code,
              options?.ocrVault ?? null,
              pdfSource,
            )
            // A damaged native text layer with no OCR sidecar has no report
            // from disk yet. It must still get the blocking notice instead of
            // falling through to a stale index (or a silently empty atlas).
            if (report === null) {
              const nativeText = await readChapterText(library.libraryDir, match.book.id, match.chapter.code).catch(() => null)
              report = {
                pages: 0,
                coverage: 0,
                review: [],
                nativeTextBroken: nativeText !== null && textLayerDamagedOf(nativeText),
              }
            }
            const ocrService = options !== null && options !== undefined
              && options.ocr !== null && typeof options.ocr === 'object'
              ? options.ocr
              : null
            const ocrJob = ocrService !== null && typeof ocrService.status === 'function'
              ? ocrService.status(match.book.id, match.chapter.code)
              : null
            const noticeHtml = await renderChapterExerciseHtml({ groups: [], questions: [] }, {
              book: match.book.id,
              code: match.chapter.code,
              bookTitle: typeof match.book.title === 'string' ? match.book.title : '',
              chapterTitle: typeof match.chapter.title === 'string' ? match.chapter.title : '',
              theme,
              assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
              ocrBlocked: report,
              ocrBusy: ocrJob !== null && ocrJob !== undefined && ocrJob.state === 'running',
            })
            sendChapterExercisesHtml(response, Buffer.from(noticeHtml, 'utf8'))
            return
          }
          const { index } = await ensureChapterQuizFor(match)
          if (index === null) {
            fail(response, 500, 'chapter-exercises-failed', '章节习题索引不可用')
            return
          }
          const rendered = await chapterExerciseService.ensure({
            library,
            book: match.book.id,
            code: match.chapter.code,
            index,
            bookTitle: typeof match.book.title === 'string' ? match.book.title : '',
            chapterTitle: typeof match.chapter.title === 'string' ? match.chapter.title : '',
            theme,
            assetDir: noteAssetDir(library, match.book.id, match.chapter.code),
          })
          if (rendered.ok !== true) {
            fail(response, 500, 'chapter-exercises-failed', rendered.error || '章节习题页面生成失败')
            return
          }
          const sectionId = (url.searchParams.get('section') ?? '').trim()
          if (sectionId !== '') {
            const section = Array.isArray(rendered.sections)
              ? rendered.sections.find(item => item.sectionId === sectionId)
              : undefined
            if (section === undefined) {
              fail(response, 404, 'unknown-exercise-section', '这一分节不在本章习题中')
              return
            }
            const sectionHtml = await readFile(section.path, 'utf8')
            sendChapterExercisesHtml(response, Buffer.from(sectionHtml, 'utf8'))
            return
          }
          sendChapterExercisesHtml(response, Buffer.from(rendered.html, 'utf8'))
        } catch (error) {
          fail(response, 500, 'chapter-exercises-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // Debug/read-only view of the canonical index the chapter page was built
      // from (B tests and later slices both use it). It runs the same
      // ensure-then-read step as the HTML route, so calling it also warms the
      // index; it never renders or writes the HTML cache.
    {
      path: `${PREFIX}/chapter-exercises/index`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        try {
          const { index } = await ensureChapterQuizFor(match)
          if (index === null) {
            fail(response, 500, 'chapter-exercises-failed', '章节习题索引不可用')
            return
          }
          sendJson(response, 200, {
            ok: true,
            book: match.book.id,
            code: match.chapter.code,
            index,
          })
        } catch (error) {
          fail(response, 500, 'chapter-exercises-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 2026-12-19 (片 G1): the canonical answer write of one exercise group.
      //
      // The chat pane posts the same `pdfdesk-solutions` fence here as to the
      // old `exercise-page` route. This route owns the canonical half: the
      // answers are merged by address straight into A's chapter index
      // (`answers[address] = { body, updatedAt, origin: 'canonical' }`), so a
      // later rebuild from source + legacy sidecars keeps them even when the
      // old `.md` / `.solutions.json` product is gone. It never writes source,
      // notebook or `产物/`; only `index.json` and the light `chapter.html` /
      // `bank.meta.json` beside it.
      //
      // Only answers of the addressed group are accepted (the group's addresses
      // are recomputed from the chapter source, never taken from the request).
      // Structured catalog metadata rides along: known question addresses only,
      // fields the item does not give keep the row's previous value.
      //
      // The write is the response: once `index.json` landed the route answers
      // 200 even if the HTML rebuild failed (`rendered: false` with a safe
      // `renderError`); the next GET rebuilds the page. Internal error text
      // (which may name a local path) is never put into the response.
    {
      path: `${PREFIX}/chapter-exercises/answers`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, NOTE_TASK_BODY_MAX_BYTES)
        if (body === undefined) return
        const record = bodyRecord(body)
        // Shape checks first: a missing or wrongly typed field is a 400, never a
        // silent empty write. `catalog` is optional; `null` counts as absent.
        if (typeof record.book !== 'string' || record.book.trim() === ''
          || typeof record.code !== 'string' || record.code.trim() === ''
          || typeof record.address !== 'string' || record.address.trim() === '') {
          fail(response, 400, 'bad-request', '缺少 book、code 或 address（须为字符串）')
          return
        }
        if (typeof record.text !== 'string' || record.text.trim() === '') {
          fail(response, 400, 'bad-text', '缺少解答正文（text）')
          return
        }
        if (record.catalog !== undefined && record.catalog !== null && !Array.isArray(record.catalog)) {
          fail(response, 400, 'bad-catalog', 'catalog 必须是数组')
          return
        }
        try {
          const target = await exerciseTargetOf({
            book: record.book.trim(),
            code: record.code.trim().toLowerCase(),
            address: record.address.trim(),
            section: '',
          })
          if (target.ok !== true) {
            fail(response, target.status, target.code, target.message)
            return
          }
          const book = target.match.book.id
          const code = target.match.chapter.code
          const { library, index } = await ensureChapterQuizFor(target.match)
          if (index === null) {
            fail(response, 500, 'chapter-exercises-failed', '章节习题索引不可用')
            return
          }
          const questionAddresses = new Set(index.questions.map(question => question.address))
          const groupAddresses = new Set(target.group.addresses)
          // The fence is the contract: only answers that are both this group's
          // and a current question of the index are accepted. Anything else
          // (another group, a vanished address) is dropped, not guessed into a
          // row.
          const fresh = parseSolutionsAnswer(record.text)
            .filter(item => groupAddresses.has(item.address) && questionAddresses.has(item.address))
          if (fresh.length === 0) {
            fail(response, 422, 'no-solutions', '回答里没有这一组习题的 pdfdesk-solutions 围栏或地址标记')
            return
          }
          const now = new Date().toISOString()
          const nextIndex = mergeCanonicalAnswerState({
            index,
            fresh,
            catalog: record.catalog,
            questionAddresses,
            now,
          })
          const written = await writeChapterQuiz({ library, book, code, index: nextIndex })
          // Serve the rebuilt page from what actually landed on disk (the write
          // is atomic; a read-back mismatch falls back to the in-memory index).
          const stored = await readChapterQuiz({ library, book, code }) ?? nextIndex
          let rendered = false
          let renderError = ''
          try {
            const result = await chapterExerciseService.ensure({
              library,
              book,
              code,
              index: stored,
              bookTitle: typeof target.match.book.title === 'string' ? target.match.book.title : '',
              chapterTitle: typeof target.match.chapter.title === 'string' ? target.match.chapter.title : '',
              theme: 'light',
              assetDir: noteAssetDir(library, book, code),
            })
            rendered = result !== null && result !== undefined && result.ok === true
            if (!rendered) renderError = '章节习题页面暂未重建，下次打开时会自动重试'
          } catch {
            // `ensure` is not supposed to reject; a broken injected service still
            // must not turn a landed answer write into an error.
            rendered = false
            renderError = '章节习题页面暂未重建，下次打开时会自动重试'
          }
          const payload = {
            ok: true,
            written: fresh.length,
            addresses: fresh.map(item => item.address),
            hash: written.hash,
            rendered,
          }
          if (!rendered) payload.renderError = renderError
          sendJson(response, 200, payload)
        } catch (error) {
          warnBackground(`[pdfdesk:chapter-answers] canonical write failed: ${String(error && error.message ? error.message : error)}`)
          fail(response, 500, 'chapter-answers-failed', '解答写回失败，请稍后重试')
        }
        return
      },
    },
  ]
}
