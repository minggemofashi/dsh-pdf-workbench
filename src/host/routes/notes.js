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
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ANSWER_TEXT_MAX_BYTES, answerCardFromFence, generateAnswerCard, resolveNoteAddress } from '../answer-card.js'
import { listArtifacts, resolveChapter } from '../artifacts.js'
import { branchSessionId, readChapterSessions, withoutBranchSession, writeChapterSessions } from '../chapter-sessions.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { addBlock, advanceReview, cardHasBlock, cardOf, clearGuide, duePruned, hideBlock, hideCard, organizeNotebook, readNotebook, restoreBlock, restoreCard, setBlocksHidden, setQuizAnswer, upsertCard, writeNotebook } from '../stores/notebook.js'
import { readSource } from '../stores/source.js'
import { allows, PREFIX } from '../contracts.js'
import { renderMarkdownHtml } from '../html-render.js'
import { classifyIntent } from '../intent.js'
import { ocrPaths } from '../ocr.js'
import { EMPTY_NOTE_MARKDOWN, projectNoteDocument } from '../note-projection.js'
import { readNoteLog } from '../note-log.js'
import { buildNoteIndex, isNoteAddress, toNotebookCards, validateNoteCards, validateNotePatch } from '../note-cards.js'
import { cancelNoteTask, describeNoteCardErrors, NOTE_LOCATE_HINT_CHARS, NOTE_LOCATE_TEXT_CHARS, noteTaskFromLog, pendingAnswers, readNotePreviewSource, readNoteTask, startNoteTask } from '../note-task.js'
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
 * The notebook POST verbs. Most address one card; `reset-guide` and `organize`
 * are chapter-level (N7c): the first clears every 导读 block and archives the
 * chapter's 导读 branch, the second groups and de-duplicates each card's blocks.
 */
const NOTEBOOK_ACTIONS = new Set(['add-block', 'upsert', 'hide', 'restore', 'review', 'reset-guide', 'organize', 'answer-quiz', 'hide-blocks', 'restore-blocks'])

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
 * The label of one exercise product, read from its file name: `习题四`.
 *
 * The stem carries the product's own title (`代数学基础 第四章 习题四 解答`), and
 * the group row prints the shortest part that names it. A product whose name
 * carries no 习题 number is not one of the chapter's exercise pages, so it is
 * skipped rather than guessed at.
 */
const EXERCISE_LABEL = /习题\s*([一二三四五六七八九十百零〇]+)/u

/**
 * The produced files that may stand for an exercise product: the HTML page the
 * pane opens, or the Markdown it was built from (the sidecar sits beside that
 * one). Any other format names no page to open.
 */
const EXERCISE_PRODUCT = /\.(?:html|md|markdown)$/iu

/** The schema marker of `<stem>.addresses.json`; any other number is not ours. */
const ADDRESSES_FORMAT = 1

/**
 * The addresses one exercise product covers, from its `.addresses.json` sidecar.
 *
 * A missing, damaged, foreign or hand-edited sidecar reads as no addresses
 * instead of an error: the note page degrades to the pre-grouping projection.
 * The sidecar belongs to one chapter and one product (the writer stamps both),
 * so a file copied from another chapter is refused as a whole.
 * @param {string} dir - the chapter's artifact directory.
 * @param {string} stem - the product's file name without its extension.
 * @param {{ book: { id: string }, chapter: { code: string } }} match - the requested chapter.
 * @returns {Promise<string[]>} the P4 addresses, in file order, without duplicates.
 */
async function exerciseAddressesOf(dir, stem, match) {
  if (typeof dir !== 'string' || dir === '') return []
  const text = await readFile(join(dir, `${stem}.addresses.json`), 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  if (parsed.format !== ADDRESSES_FORMAT) return []
  if (parsed.book !== match.book.id || parsed.code !== match.chapter.code) return []
  if (!Array.isArray(parsed.items)) return []
  const addresses = []
  const seen = new Set()
  for (const item of parsed.items) {
    if (item === null || typeof item !== 'object') continue
    const address = typeof item.address === 'string' ? item.address.trim() : ''
    if (!isNoteAddress(address) || seen.has(address)) continue
    seen.add(address)
    addresses.push(address)
  }
  return addresses
}

/**
 * The chapter's produced exercise pages, for the note page's one link row.
 *
 * Both note routes discover the products the same way: list the chapter's
 * produced files, keep the pages whose name carries a 习题 number, and read the
 * sidecar beside each one. A library without an `artifactDir` (a test harness,
 * an old entry) or an unreadable directory answers `[]`, so the routes behave
 * exactly as before whenever discovery cannot answer.
 * @param {object | null} library - the active library.
 * @param {{ book: object, chapter: object }} match - the requested chapter.
 * @returns {Promise<Array<{ stem: string, label: string, addresses: string[] }>>} the products.
 */
async function exerciseProductsOf(library, match) {
  if (library === null || typeof library !== 'object') return []
  if (typeof library.artifactDir !== 'string' || library.artifactDir === '') return []
  let listing
  try {
    listing = await listArtifacts(library, match.book, match.chapter)
  } catch {
    return []
  }
  const seen = new Set()
  const exercises = []
  for (const artifact of listing.artifacts) {
    const name = artifact !== null && typeof artifact === 'object' && typeof artifact.name === 'string'
      ? artifact.name
      : ''
    if (!EXERCISE_PRODUCT.test(name)) continue
    const stem = name.replace(/\.[^.]+$/u, '')
    if (stem === '' || seen.has(stem)) continue
    seen.add(stem)
    const found = EXERCISE_LABEL.exec(stem)
    if (found === null) continue
    const addresses = await exerciseAddressesOf(listing.dir, stem, match)
    if (addresses.length === 0) continue
    exercises.push({ stem, label: `习题${found[1]}`, addresses })
  }
  return exercises
}

/**
 * What a chapter's OCR sidecar says about its own quality, when one exists.
 *
 * Read only to *explain* a refusal, never to decide one: `chooseNoteText` in
 * `note-task.js` owns the gate (coverage ≥ 80%, no page flagged for review).
 * The note page is the only surface a reader reaches after a press that starts
 * no task, so a bare 「本章还没有笔记卡片」 there hides both the reason and the
 * one page that stands in the way.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ pages: number, coverage: number, review: number[] } | null>} the report, or null.
 */
async function ocrGateReport(libraryDir, book, code) {
  const paths = ocrPaths(libraryDir, book, code)
  const raw = await readFile(paths.json, 'utf8').catch(() => null)
  if (raw === null) return null
  let sidecar = null
  try {
    sidecar = JSON.parse(raw)
  } catch {
    return null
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
 * actually stands in the way: how much was recognised and which pages did not
 * come back whole. Nothing here promises a review step — the product has no
 * per-page repair UI, so the only honest statement is which page has to be
 * re-recognised. Deliberately a plain body, no callouts and no index: there is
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
      lines.push(`其中第 ${shown}${tail} 页（共 ${ocr.review.length} 页）没能完整识别；这几页重新识别成功之前，这一章不能用来记笔记。`)
    }
    lines.push('')
    lines.push('识别可用之后，这一页会先出整章骨架，再按节标题右侧的「生成本节」逐节生成。')
  }
  return lines.join('\n')
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createNoteRoutes(context) {
  const { config, options, catalog, chapterFromQuery, activeLibrary, mutationBody, chapterPdf, pending } = context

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
  // The intent judgement is bounded at 20 s; a test lowers it through the context.
  const intentMaxMs = Number(options !== null && options !== undefined ? options.intentTimeoutMs : 0)
  const intentTimeoutMs = Number.isFinite(intentMaxMs) && intentMaxMs > 0 ? intentMaxMs : undefined

  return [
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
          fail(response, 400, 'invalid-action', '这个接口接受 add-block、upsert、hide、restore、review、reset-guide、organize、answer-quiz、hide-blocks 或 restore-blocks')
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
          // the preview route builds the same record in memory.
          let source = storedSource
          if (source === null) {
            const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
            source = prepared.ok === true ? prepared.source : null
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
            for (const block of patch.blocks) {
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
            next = upsertCard(next, {
              address: patch.address,
              kind,
              ...(meta === undefined || meta === null ? {} : { title: meta.title, page: meta.page }),
              blocks: patch.blocks,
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
            chapterPdf,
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
          const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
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
          const exercises = await exerciseProductsOf(library, match)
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
              pendingAnswers: pendingAnswers(match.book.id, match.chapter.code),
            },
          )
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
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
          const [notebook, prepared] = await Promise.all([
            readNotebook(library, match.book.id, match.chapter.code),
            readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
              .then(value => value, () => null),
          ])
          const source = prepared !== null && prepared !== undefined && prepared.ok === true
            ? prepared.source
            : await readSource(library, match.book.id, match.chapter.code)
          const exercises = await exerciseProductsOf(library, match)
          const projected = projectNoteDocument(notebook, source, { view, exercises, skeleton: true })
          // A chapter with nothing to address and no way to get one keeps the
          // fixed empty state today, and every press before it was a silent
          // no-op (2026-12-13): the entry starts no task on a chapter with no
          // card, so this page is the whole outcome of the press. Say why.
          const unavailable = projected.markdown === EMPTY_NOTE_MARKDOWN
            && prepared !== null && prepared !== undefined && prepared.ok !== true
          const ocr = unavailable
            ? await ocrGateReport(library.libraryDir, match.book.id, match.chapter.code)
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
          const pageAction = review.length === 0
            ? undefined
            : {
              action: 're-ocr',
              label: review.length === 1 ? `重新识别第 ${review[0]} 页` : `重新识别这 ${review.length} 页`,
              pages: review,
            }
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
            callouts,
            tocEntries: toc,
            sectionActions: sections,
            pageAction,
            note: true,
            // Same as the preview above: the note page's main-line index is a
            // collapsed one-liner by default (2026-12-13).
            tocOpen: false,
            bridge: true,
          })
          const bytes = Buffer.from(html, 'utf8')
          if (bytes.length > maxNoteHtml) {
            fail(response, 413, 'too-large', '笔记页面超过 16MB，请减少卡片后再试')
            return
          }
          sendNoteHtml(response, bytes)
        } catch (error) {
          fail(response, 500, 'note-html-failed', String(error && error.message ? error.message : error))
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
          const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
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
  ]
}
