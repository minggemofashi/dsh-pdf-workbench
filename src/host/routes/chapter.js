/**
 * Reading one chapter: the rendered page Markdown, the printable page, the
 * per-page blocks the overlay uses, the extracted chapter text, and the base /
 * branch sessions a chapter's conversations hang off.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/chapter
 */
import { randomUUID } from 'node:crypto'
import { appendFile, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { chapterArtifactDir, readArtifactText, resolveChapter } from '../artifacts.js'
import { boundarySeq, ensureBaseSession, ensureBranchSession, exerciseAddressIndex, SCAN_OCR_TEXT_LIMIT } from '../base-session.js'
import { readPageBlocks } from '../blocks.js'
import { beginPrefixBuild, chapterSessionsStale, endPrefixBuild, isPrefixBuilding, readChapterSessions } from '../chapter-sessions.js'
import { buildSourceRecord, PARSER_VERSION } from '../chapter-source.js'
import { chapterTextPath, prepareChapterText, textQualityOf } from '../chapter-text.js'
import { fail, readJson, sendJson } from '../http.js'
import { loadOcrDurable, ocrAllowFor, ocrPaths, readOcrAllow, verifiedOcrAnchor } from '../ocr.js'
import { printPageHtml } from '../print.js'
import { renderMarkdown } from '../render.js'
import { readSource, writeSource } from '../stores/source.js'
import { chapterCacheDir } from '../translation-cache.js'
import { allows, PREFIX } from '../contracts.js'
import { bodyRecord, optionalRecord } from './shared.js'

/**
 * The OCR quality gate: a recognition that covered less than 80% of the
 * chapter, or that flagged any page for a human look, is not an addressable
 * source by default. The same threshold backs N2's note-task gate
 * (`OCR_MIN_COVERAGE` in `note-task.js`), so a note and its P4b address list
 * never disagree about one sidecar. The reader can override the gate for one
 * chapter through the note page's explicit allow button (2026-12-15); the
 * allowance is read where the gate is applied, not baked into this bar.
 */
const OCR_MIN_COVERAGE = 0.8

/**
 * Whether a sidecar's `needsReview` flags any page. `ocr.js` writes an array of
 * page numbers; older sidecars may carry `false`, `''` or nothing at all.
 * Anything else — `true`, a non-empty array/string/object — fails closed,
 * because a page that asked for a human look must not be cited silently.
 * @param {unknown} value - the sidecar's `quality.needsReview`.
 * @returns {boolean} true when some page needs review.
 */
function flagsReview(value) {
  if (value === undefined || value === null || value === false || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

/**
 * Whether a finished OCR sidecar passes the quality gate. A sidecar written
 * before `coverage` existed has no score to trust and fails conservatively.
 * The same strict check also keeps the OCR route's durable-truth rule from
 * swallowing a failed page patch.
 * @param {{ text?: unknown, coverage?: unknown, needsReview?: unknown } | null} quality - the sidecar's `quality` block.
 * @returns {boolean} true when the recognition succeeded and passed the gate.
 */
export function ocrQualityUsable(quality) {
  if (quality === null || typeof quality !== 'object' || quality.text !== 'ocr') return false
  const coverage = Number(quality.coverage)
  if (!Number.isFinite(coverage) || coverage < OCR_MIN_COVERAGE) return false
  return !flagsReview(quality.needsReview)
}

/**
 * The text one chapter already has on disk, and nothing else: a finished OCR
 * sidecar when its quality verdict says the recognition succeeded *and* passed
 * the quality gate (coverage ≥ 80%, no page flagged for review), or when the
 * reader explicitly allowed that chapter's OCR through the note page's
 * override (2026-12-15); otherwise the native `text.md` layer. A low-quality
 * sidecar without an allowance is ignored — never re-run — and the fallback is
 * the text layer, or "no chapter text" when it is absent.
 * Only existing derived files are read — this never starts OCR, never runs the
 * extractor and never spawns PyMuPDF, because a citation lookup must not cost
 * a recognition.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ provider: 'text' | 'ocr', path: string, info: import('node:fs').Stats } | null>} the source, or null when neither file exists.
 */
async function existingChapterSource(libraryDir, book, code) {
  const ocr = ocrPaths(libraryDir, book, code)
  const sidecar = await readFile(ocr.json, 'utf8').then(raw => JSON.parse(raw)).catch(() => null)
  const ocrInfo = await stat(ocr.markdown).catch(() => null)
  const quality = sidecar !== null && typeof sidecar === 'object' ? sidecar.quality : null
  const allow = await readOcrAllow(libraryDir, book, code)
  const allowed = sidecar !== null && typeof sidecar === 'object' && allow !== null && ocrAllowFor(allow, sidecar)
  const recognized = ocrQualityUsable(quality) || allowed
  const textPath = chapterTextPath(libraryDir, book, code)
  const textInfo = await stat(textPath).catch(() => null)
  if (recognized && ocrInfo !== null && ocrInfo.isFile() && ocrInfo.size > 0) {
    return { provider: 'ocr', path: ocr.markdown, info: ocrInfo }
  }
  if (textInfo !== null && textInfo.isFile() && textInfo.size > 0) {
    return { provider: 'text', path: textPath, info: textInfo }
  }
  return null
}

/**
 * The OCR Markdown a scanned chapter's prefix may build its chapter map from,
 * or '' when the page-image path must be kept.
 *
 * `loadOcr` is given the current PDF identity, so a stale sidecar (the chapter
 * was re-imported or re-split) is ignored. The gate is the note page's gate
 * (`ocrQualityUsable`: text === 'ocr', coverage ≥ 0.8, no page to review), plus
 * the reader's explicit 「仍然用当前 OCR 生成笔记」 allowance (`ocr-allow.json`,
 * matched to the sidecar's PDF by `ocrAllowFor`). The text must be non-empty and
 * within {@link SCAN_OCR_TEXT_LIMIT}: a longer OCR is never truncated into a
 * half map, it simply keeps the page-image path.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number }} pdf - the current PDF identity.
 * @returns {Promise<string>} the usable OCR Markdown, or ''.
 */
async function scanOcrText(libraryDir, book, code, pdf, vault, source) {
  const ocr = (await loadOcrDurable(vault, libraryDir, book, code, source, pdf)).existing
  if (ocr === null) return ''
  const markdown = typeof ocr.markdown === 'string' ? ocr.markdown.trim() : ''
  if (markdown === '' || markdown.length > SCAN_OCR_TEXT_LIMIT) return ''
  const sidecar = ocr.sidecar
  const quality = sidecar !== null && typeof sidecar === 'object' ? sidecar.quality : null
  if (ocrQualityUsable(quality)) return markdown
  const allow = await readOcrAllow(libraryDir, book, code)
  return allow !== null && ocrAllowFor(allow, sidecar) ? markdown : ''
}

/**
 * The PDF identity a source record carries: the catalog's own page range and
 * the file's size/mtime. A missing PDF is not an error — the record stores
 * `null` beside usable text — because a chapter's text can outlive its PDF.
 * @param {string | null} path - the chapter PDF, when the catalog resolved one.
 * @param {{ chapter: object }} match - the catalog rows.
 * @returns {Promise<{ size: number, mtimeMs: number, pages: number } | null>} the identity.
 */
async function pdfIdentityOf(path, match) {
  if (typeof path !== 'string' || path === '') return null
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isFile()) return null
  const from = Number(match.chapter.from)
  const to = Number(match.chapter.to)
  const pages = Number.isFinite(from) && Number.isFinite(to) && from > 0 && to >= from ? to - from + 1 : 0
  return { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages }
}

/**
 * Read the current chapter source, rebuilding it when its text provider,
 * parser generation or mtime moved ahead of the stored record. Shared by the
 * chapter-source route and exercise-branch address setup so the brief and the
 * chapter-exercise page never use two different address spaces.
 * @param {{ libraryDir: string }} library - the active library.
 * @param {{ book: object, chapter: object }} match - the catalog chapter pair.
 * @param {string | null} pdfPath - the chapter PDF.
 * @param {boolean} [force] - ignore a matching stored record (`refresh=1`).
 * @returns {Promise<{ chosen: object | null, source: object | null, cached: boolean }>} the selected text and record.
 */
async function currentChapterSource(library, match, pdfPath, force = false) {
  const book = match.book.id
  const code = match.chapter.code
  const chosen = await existingChapterSource(library.libraryDir, book, code)
  if (chosen === null) return { chosen: null, source: null, cached: false }
  const stored = await readSource(library, book, code)
  if (!force && stored !== null
    && stored.provider === chosen.provider
    && stored.parserVersion === PARSER_VERSION
    && stored.updatedAt >= Math.floor(chosen.info.mtimeMs)) {
    return { chosen, source: stored, cached: true }
  }
  const text = await readFile(chosen.path, 'utf8').catch(() => null)
  if (typeof text !== 'string' || text.trim() === '') return { chosen, source: null, cached: false }
  const pages = (text.match(/^## 第 /gm) ?? []).length
  const quality = chosen.provider === 'ocr' ? 'ok' : textQualityOf(text, pages)
  // A scanned chapter's text.md can be only 「本页无文本」 placeholders.
  // While its OCR sidecar is blocked for review, do not replace the last
  // OCR-derived source with that empty fallback: existing notes and exercise
  // addresses still need the old section/address space (2026-12-20, CB-25).
  const blockedOcrPresent = (await stat(ocrPaths(library.libraryDir, book, code).markdown).catch(() => null))?.isFile() === true
  const record = buildSourceRecord({
    book,
    code,
    text,
    provider: chosen.provider,
    quality,
    pdf: await pdfIdentityOf(pdfPath, match),
  })
  const keepOcrSource = chosen.provider === 'text' && quality === 'low' && blockedOcrPresent
    && stored !== null && stored.provider === 'ocr' && stored.parserVersion === PARSER_VERSION
  return { chosen, source: keepOcrSource ? record : await writeSource(library, book, code, record), cached: false }
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createChapterRoutes(context) {
  const { config, options, catalog, chapterFromQuery, activeLibrary, mutationBody, engineToolEnv, chapterPdf, toolOutput, pending } = context

  return [
    {
      path: `${PREFIX}/render`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const current = await catalog()
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const chapter = resolveChapter(current, book, code)
          if (chapter.ok !== true) {
            fail(response, 404, 'no-chapter', '找不到这一章')
            return
          }
          const name = basename(String(body.name ?? ''))
          if (!/\.md$/i.test(name)) {
            fail(response, 400, 'bad-name', '只支持渲染 .md 文件')
            return
          }
          const library = await activeLibrary()
          const dir = join(library.libraryDir, '产物', book, code)
          const source = join(dir, name)
          try {
            await stat(source)
          } catch {
            fail(response, 404, 'missing-file', '文件不存在（可能已被删除），请点「重新读取」刷新列表')
            return
          }
          const out = `${source.slice(0, source.length - 3)}.pdf`
          await renderMarkdown(options.md2texScript, source, out, engineToolEnv(options))
          sendJson(response, 200, { ok: true, path: out })
        } catch (error) {
          fail(response, 503, 'render-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/print-page`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(
          await catalog(),
          typeof record.book === 'string' ? record.book : '',
          typeof record.code === 'string' ? record.code.toLowerCase() : '',
        )
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const name = typeof record.name === 'string' ? record.name : ''
        // Only a text product can become a print page; a PDF prints itself.
        if (!/\.(md|markdown|txt)$/i.test(name)) {
          fail(response, 400, 'not-printable', '只有 Markdown 产物可以生成打印页')
          return
        }
        const library = await activeLibrary()
        // Read the whole note, not the 512 KiB preview: a long chapter must
        // print completely. The ceiling is the artifact limit and reports 413.
        const artifact = await readArtifactText(library, match.book, match.chapter, name)
        if (artifact.ok !== true) {
          const tooLarge = artifact.reason === 'too-large'
          fail(
            response,
            artifact.reason === 'not-found' ? 404 : tooLarge ? 413 : 400,
            'print-read-failed',
            tooLarge ? '这个产物超过 16MB，无法生成打印页' : '读不到这个产物',
          )
          return
        }
        const html = await printPageHtml(
          `${match.book.id} / ${match.chapter.code} / ${name}`,
          artifact.text,
          { assetDir: chapterArtifactDir(library, match.book.id, match.chapter.code) },
        )
        sendJson(response, 200, { ok: true, title: name, html })
        return
      },
    },
    {
      path: `${PREFIX}/blocks`,
      async handler(request, response, url) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const code = (url.searchParams.get('code') ?? '').toLowerCase()
          const page = Number.parseInt(url.searchParams.get('page') ?? '', 10)
          if (!Number.isFinite(page) || page < 1) {
            fail(response, 400, 'bad-page', '页码不合法')
            return
          }
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const blocks = await readPageBlocks({
            script: join(config.toolsDir, 'pdf_blocks.py'),
            source,
            pageIndex: page,
          })
          // The overlay records where each translated block actually landed; the
          // reader's "框选整页" boxes are cut from that record when it exists, so
          // a frame never has to guess the translation's size. Older translations
          // have no layout and keep the original-box fallback.
          let pageSize = null
          try {
            const layout = JSON.parse(await readFile(
              join(chapterCacheDir(library, book, code), `page-${String(page).padStart(3, '0')}.layout.json`),
              'utf8'))
            const rows = layout !== null && typeof layout === 'object' && Array.isArray(layout.blocks) ? layout.blocks : []
            if (layout !== null && typeof layout === 'object' && layout.page !== null && typeof layout.page === 'object'
              && Number.isFinite(Number(layout.page.width)) && Number.isFinite(Number(layout.page.height))) {
              pageSize = { width: Number(layout.page.width), height: Number(layout.page.height) }
            }
            const byId = new Map(rows.map(row => [String(row.id), row]))
            for (const block of blocks) {
              const row = byId.get(String(block.id))
              if (row === undefined || !Array.isArray(row.dst) || row.dst.length !== 4) continue
              const dst = row.dst.map(Number)
              if (!dst.every(Number.isFinite)) continue
              block.dst = dst
              if (Number.isFinite(Number(row.fontPt))) block.fontPt = Number(row.fontPt)
              // What a DOM text layer needs to put the same text on the same
              // printed baseline; absent in sidecars written before v1.5.
              if (Array.isArray(row.box) && row.box.length === 4) {
                const box = row.box.map(Number)
                if (box.every(Number.isFinite)) block.box = box
              }
              if (Number.isFinite(Number(row.baseline))) block.baseline = Number(row.baseline)
              if (Number.isFinite(Number(row.leadingPt))) block.leadingPt = Number(row.leadingPt)
              if (typeof row.align === 'string') block.align = row.align
              if (typeof row.overflow === 'boolean') block.overflow = row.overflow
            }
          } catch {
            // No layout for this page yet.
          }
          sendJson(response, 200, { ok: true, blocks, page: pageSize })
        } catch (error) {
          fail(response, 500, 'blocks-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/chapter-text`,
      async handler(request, response, url) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const code = (url.searchParams.get('code') ?? '').toLowerCase()
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const result = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'),
            source,
            libraryDir: library.libraryDir,
            book,
            code,
            refresh: url.searchParams.get('refresh') === '1',
            run: (script, args) => toolOutput(script, args),
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          const noText = error !== null && error !== undefined && error.code === 'no-text'
          fail(
            response,
            noText ? 422 : 500,
            noText ? 'no-text' : 'text-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      },
    },
    {
      path: `${PREFIX}/chapter-source`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        try {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          const library = await activeLibrary()
          const book = match.book.id
          const code = match.chapter.code
          // The record is derived data, so a newer `text.md` / `ocr.md` outranks
          // it, and so does a parser upgrade: a record the current rules did not
          // write cannot answer for the current rules. The provider is re-checked
          // too: a finished OCR takes over from a text record even if both writes
          // land in the same millisecond.
          let pdfPath = null
          try {
            pdfPath = await chapterPdf(library, book, code)
          } catch {
            // The PDF identity is a bonus, never the reason a source lookup fails.
            pdfPath = null
          }
          const current = await currentChapterSource(library, match, pdfPath, url.searchParams.get('refresh') === '1')
          if (current.chosen === null || current.source === null) {
            fail(response, 404, 'no-chapter-text', '这一章还没有文本：先提取章节文本或完成 OCR')
            return
          }
          sendJson(response, 200, { ok: true, source: current.source, cached: current.cached })
        } catch (error) {
          fail(response, 500, 'chapter-source-failed', String(error?.message ?? error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/base-session`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        // Declared outside the try: the catch writes the failed request's
        // chapter identity to the Host log, and a block-scoped const would be
        // invisible there (the log had never been written because of that).
        let book = ''
        let code = ''
        let mode = ''
        // Whether this request started the in-memory build tracker. Declared
        // outside the try so `finally` can clean up on every exit after begin
        // while the 405/400/404 returns before it stay untracked.
        let prefixBuilding = false
        try {
          const body = bodyRecord(await readJson(request))
          book = typeof body.book === 'string' ? body.book : ''
          code = typeof body.code === 'string' ? body.code.toLowerCase() : ''
          mode = typeof body.mode === 'string' ? body.mode : ''
          // The chat's stored model choice travels with the create request. Only
          // an object is read (an older client sends none and keeps the
          // deployment default); the value is not validated here because
          // `resolveChoice` owns that and tolerates empty provider/model. An
          // existing shared prefix is reused, so its model does not change.
          const choice = optionalRecord(body.choice)
          // The chapter brief is registered as a session-scoped system section by
          // the branch setup; cap it so a bad client cannot stuff the prompt.
          const brief = typeof body.brief === 'string' ? body.brief.slice(0, 16000) : ''
          // New branches can carry the whole extracted chapter as a hidden
          // system section instead of inheriting the base session's READY turn.
          // Opt-in so an older client keeps the seeded behaviour.
          const section = body.section === true
          // 另起 asks for a new conversation even though the mode has a healthy
          // branch; without this flag the Host renames and reopens that branch,
          // leaving its history in place (2026-12-09 真机).
          const fresh = body.fresh === true
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const info = await stat(source)
          let pdfIdentity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
          // The PDF exists now. Start the in-memory flag before the slow
          // extraction: a client that clicks 新建前缀与 OCR and leaves at once
          // must read "building" from GET chapter-prefix for the whole build,
          // not just for the hidden base turn. The 405/400/404 returns above
          // never begin; every later return/throw is ended by `finally`.
          beginPrefixBuild(book, code)
          prefixBuilding = true
          const text = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'),
            source,
            libraryDir: library.libraryDir,
            book,
            code,
            pdf: pdfIdentity,
            run: (script, args) => toolOutput(script, args),
            // A scan has no reliable text layer; keep the page count and let the
            // base session read the pages with `pdf_page` instead of refusing.
            allowEmpty: true,
          })
          // A broken OCR layer (private-use glyphs) or an empty scan is not a
          // text prefix; it is a page-image prefix. The base session reads the
          // PDF itself, exactly like the text chapters read their text file.
          const scan = text.quality === 'low'
          if (scan && (pending === undefined || typeof pending.put !== 'function')) {
            fail(response, 503, 'pending-unavailable', '扫描件前缀需要会话意图服务')
            return
          }
          // A scan whose OCR is usable makes its chapter map from that text in
          // one tool-free call (2026-12-15). No usable OCR (absent, stale, below
          // the quality gate without an allowance, or over the size limit)
          // keeps the existing page-image path unchanged.
          const ocrText = scan ? await scanOcrText(library.libraryDir, book, code, pdfIdentity, options?.ocrVault ?? null, source) : ''
          // Loading/embedding a cached OCR package may append to this PDF.
          // Re-stat before comparing it with the prefix manifest below.
          if (scan) {
            const currentInfo = await stat(source)
            pdfIdentity = { size: currentInfo.size, mtimeMs: Math.round(currentInfo.mtimeMs) }
          }
          let chapterText = !scan && section && typeof text.path === 'string' && text.path !== ''
            ? await readFile(text.path, 'utf8')
            : ''
          const services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
          if (services === null || services === undefined || services.agents === undefined || services.query === undefined) {
            fail(response, 503, 'session-unavailable', '会话服务尚未就绪')
            return
          }
          // Archiving is what keeps the base session out of the sidebar; without
          // it we would create a visible conversation the user never asked for.
          if (services.workspace === undefined || typeof services.workspace.archiveSession !== 'function') {
            fail(response, 503, 'archive-unavailable', '会话归档服务尚未就绪')
            return
          }
          // The base prompt names the chapter and its extracted text: a prompt
          // without either is how the shared prefix used to end up empty.
          const resolved = resolveChapter(await catalog(), book, code)
          const bookTitle = resolved.ok ? String(resolved.book.title ?? '') : ''
          const chapterTitle = resolved.ok ? String(resolved.chapter.title ?? '') : ''
          const agentOptions = typeof services.agentOptions === 'function' ? services.agentOptions(choice) : null
          const existingPrefix = await readChapterSessions(library.libraryDir, book, code)
          let ocrAppendAnchor = null
          if (existingPrefix !== null && chapterSessionsStale(existingPrefix, pdfIdentity)) {
            ocrAppendAnchor = await verifiedOcrAnchor(options?.ocrVault ?? null, source, pdfIdentity)
          }
          const base = await ensureBaseSession({
            agents: services.agents,
            workspace: services.workspace,
            sessionQuery: services.query,
            presets: services.presets,
            libraryDir: library.libraryDir,
            book,
            code,
            // A scan base runs in the plugin data dir: the library root has an
            // AGENTS.md that used to pull it into book_intake/源码调查 (3m45s).
            cwd: scan ? config.dataDir : library.libraryDir,
            pdf: pdfIdentity,
            textPath: text.path,
            scan,
            ocrText,
            ocrAppendAnchor,
            pdfPath: source,
            pageCount: text.pageCount,
            pending,
            forgetChapter: services.forgetChapter,
            toolVisibilityChanged: services.toolVisibilityChanged,
            bookTitle,
            chapterTitle,
            agentOptions,
            createMessage: value => ({
              role: 'user',
              id: `pdfdesk-${randomUUID()}`,
              content: [{ type: 'text', text: value }],
              source: { kind: 'user' },
            }),
            newId: () => `session-${randomUUID()}`,
            atSeqOf: boundarySeq,
          })
          let scanMap = scan && typeof base.mapText === 'string' ? base.mapText : ''
          if (scan && scanMap.trim() === '') {
            fail(response, 502, 'scan-map-missing', '快速浏览没有写出章节地图，请再点一次重试')
            return
          }
          // N6b-2：习题分支必须看到本章的 exr 地址索引，模型才能在 article_pdf
          // 的 addresses 里按题节顺序逐字复制（Host 会拒绝索引外的地址）。追加在
          // 章节文本 / 章节地图末尾，不新开 section；索引里的地址只影响 HTML 锚点。
          if (mode === 'exercise') {
            // A chat can be opened before the chapter-exercise page has ever
            // run. Build the same address space here so a plain-language solve
            // request can name canonical addresses instead of guessing (or
            // publishing a separate HTML product).
            let record = await readSource(library, book, code).catch(() => null)
            if (record === null || record.parserVersion !== PARSER_VERSION) {
              const current = resolved.ok
                ? await currentChapterSource(library, resolved, source).catch(() => null)
                : null
              if (current?.source !== null && current?.source !== undefined) record = current.source
            }
            const index = exerciseAddressIndex(record)
            if (index !== '') {
              if (scan) scanMap = `${scanMap.trimEnd()}\n\n${index}`
              else if (chapterText !== '') chapterText = `${chapterText.trimEnd()}\n\n${index}`
            }
          }
          let branch = null
          if (mode !== '') {
            branch = await ensureBranchSession({
              agents: services.agents,
              sessionQuery: services.query,
              presets: services.presets,
              workspace: services.workspace,
              libraryDir: library.libraryDir,
              book,
              code,
              cwd: library.libraryDir,
              manifest: base.manifest,
              mode,
              brief,
              fresh,
              // A scan's shared prefix is the quick-browse map (no seed, no
              // READY turn); a text chapter uses the full extracted text.
              section: section && !scan,
              chapterText,
              scan,
              scanMap,
              agentOptions,
              // Bind a newly created branch to this chapter before its agent
              // exists. The browser may see the branch and queue its first
              // exercise prompt before this request finishes; without the
              // early binding the first tool table has only generic tools and
              // waits out the locator's 60 s negative cache.
              pending,
              pendingTitle: `[${book} ${code}] ${mode}`,
              newId: () => `session-${randomUUID()}`,
            })
          }
          // A branch whose chapter section did not land falls back to the client's
          // composer draft: the conversation still works, but every turn pays the
          // text and the composer is no longer clean. Say why in the support log.
          if (branch !== null && branch.briefApplied !== true) {
            try {
              await appendFile(join(config.dataDir, 'base-session-errors.log'),
                `${new Date().toISOString()} ${book}/${code}/${mode} branch-brief-missing reason=${branch.briefReason === '' || branch.briefReason === undefined ? 'unknown' : branch.briefReason}\n\n`, 'utf8')
            } catch {
              // the log must never mask the response
            }
          }
          sendJson(response, 200, {
            ok: true,
            base: { id: base.sessionId, created: base.created, usage: base.usage ?? null },
            branch: branch === null ? null : { id: branch.sessionId, created: branch.created, briefApplied: branch.briefApplied === true },
          })
        } catch (error) {
          // A failed shared prefix silently falls back to a plain session, which
          // hides the reason from everyone. Keep one line per failure where the
          // support path can read it (`%USERPROFILE%\.dsh\pdfdesk\`).
          try {
            const detail = error !== null && error !== undefined && typeof error.stack === 'string'
              ? error.stack
              : String(error)
            await appendFile(join(config.dataDir, 'base-session-errors.log'),
              `${new Date().toISOString()} ${book}/${code}/${mode} code=${error !== null && error !== undefined ? String(error.code) : ''}\n${detail}\n\n`, 'utf8')
          } catch {
            // the log must never mask the original failure
          }
          const reason = error !== null && error !== undefined ? error.code : ''
          if (reason === 'no-text') {
            fail(response, 422, 'no-text', '这一章没有可提取的文本（可能是扫描件）')
          } else if (reason === 'bad-mode' || reason === 'no-base') {
            fail(response, 400, String(reason), String(error && error.message ? error.message : error))
          } else if (reason === 'no-boundary') {
            fail(response, 409, 'no-boundary', '基础会话没有完成一个完整回合')
          } else if (reason === 'no-model') {
            fail(response, 503, 'no-model', '没有可用的默认模型，先退回普通会话')
          } else if (reason === 'base-failed') {
            fail(response, 502, 'base-failed', String(error && error.message ? error.message : error))
          } else {
            fail(response, 500, 'base-session-failed', String(error && error.message ? error.message : error))
          }
        } finally {
          // Any exit after `beginPrefixBuild` (sent response, early return,
          // thrown build) stops the tracker; before it the flag is false.
          if (prefixBuilding) endPrefixBuild(book, code)
        }
        return
      },
    },
    {
      path: `${PREFIX}/chapter-prefix`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        try {
          const book = url.searchParams.get('book') ?? ''
          const code = (url.searchParams.get('code') ?? '').toLowerCase()
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const info = await stat(source)
          const identity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
          // Same extractor and same verdict as the base session: a chapter is a
          // scan when its text layer is unusable, so OCR is offered for exactly
          // the chapters whose prefix would read page images instead of text.
          // This may write the derived `text.md` cache (like GET /chapter-text);
          // it never creates a session, a prefix or an OCR job.
          const text = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'),
            source,
            libraryDir: library.libraryDir,
            book,
            code,
            pdf: identity,
            run: (script, args) => toolOutput(script, args),
            allowEmpty: true,
          })
          const scan = text.quality === 'low'
          const service = options !== null && options !== undefined ? options.ocr : null
          const job = service !== null && service !== undefined && typeof service.status === 'function'
            ? service.status(book, code)
            : null
          const existing = (await loadOcrDurable(options?.ocrVault ?? null, library.libraryDir, book, code, source, identity)).existing
          // A lazy embed above may have appended our OCR package to the PDF.
          // Compare the manifest with the file's identity after that read.
          const currentInfo = await stat(source)
          const currentIdentity = { size: currentInfo.size, mtimeMs: Math.round(currentInfo.mtimeMs) }
          const manifest = await readChapterSessions(library.libraryDir, book, code)
          const storedBase = manifest !== null && typeof manifest.base === 'object' && manifest.base !== null
            && typeof manifest.base.id === 'string' && manifest.base.id !== ''
            && Number(manifest.base.atSeq) >= 1
            ? manifest.base
            : null
          // A stale map still answers with its base and branches: the chat shows
          // "rebuild the prefix" without losing what it already knows. The one
          // exception is an OCR package we appended ourselves: its verified
          // anchor proves the prefix's original PDF bytes are still the current
          // PDF's prefix, so the content it read has not changed.
          let prefix = 'missing'
          if (manifest !== null) {
            let appendAnchor = null
            if (chapterSessionsStale(manifest, currentIdentity)) {
              appendAnchor = await verifiedOcrAnchor(options?.ocrVault ?? null, source, currentIdentity)
            }
            prefix = chapterSessionsStale(manifest, currentIdentity, appendAnchor)
              ? 'stale'
              : storedBase === null ? 'missing' : 'ready'
          }
          const storedBranches = manifest !== null && typeof manifest.branches === 'object' && manifest.branches !== null
            ? manifest.branches
            : {}
          const branches = {}
          for (const [mode, sessionId] of Object.entries(storedBranches)) {
            if (typeof sessionId === 'string' && sessionId !== '') branches[mode] = sessionId
          }
          // The sidecar is the durable truth; only a job that is actually
          // running outranks it. An error is reported only when nothing finished.
          let state = 'missing'
          if (job !== null && job.state === 'running') state = 'running'
          else if (existing !== null) state = 'done'
          else if (job !== null && job.state === 'error') state = 'error'
          // A running job's progress is what the dialog shows; once it has
          // finished (or the Host restarted), the sidecar is the durable count.
          const live = job !== null && job.state === 'running'
          const done = live
            ? Number(job.done) || 0
            : existing !== null ? existing.sidecar.pages.length : Number(job?.done) || 0
          const total = live
            ? Number(job.total) || Number(job.pages) || 0
            : existing !== null
              ? existing.sidecar.pages.length
              : Number(job?.total) || Number(job?.pages) || 0
          sendJson(response, 200, {
            ok: true,
            prefix,
            // Additive liveness flag: true only while this Host process is
            // building the prefix (a remounted client polls this). It is not
            // stored and says nothing about a build from an earlier process.
            building: isPrefixBuilding(book, code),
            scan,
            base: storedBase === null ? null : { id: storedBase.id },
            branches,
            ocr: { state, done, total },
          })
        } catch (error) {
          fail(response, 500, 'prefix-status-failed', String(error?.message ?? error))
        }
        return
      },
    },
  ]
}
