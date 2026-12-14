/**
 * The produced files of a chapter: their counts, the list, one file's text for
 * the preview pane, and the rendered HTML document of one product (S2a).
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/artifacts
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { artifactFilePath, chapterArtifactDir, countArtifacts, findChapter, isFileName, listArtifacts, MAX_ARTIFACT_BYTES, productsInListing, readArtifact, readArtifactText } from '../artifacts.js'
import { addressesNameOf, readHeadingAnchors } from '../artifact-addresses.js'
import { parseScaffold, readScaffold, scaffoldNameOf, SCAFFOLD_FORMAT, SCAFFOLD_MODES, SCAFFOLD_STEPS_MAX, SCAFFOLD_TITLE_MAX } from '../artifact-scaffold.js'
import { revealInFileManager } from '../exports.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { renderMarkdownHtml } from '../html-render.js'
import { isNoteAddress } from '../note-cards.js'
import { PREFIX } from '../contracts.js'
import { readProducts } from '../stores/products.js'
import { readSource } from '../stores/source.js'
import { traceAndRecord } from '../trace-products.js'
import { bodyRecord } from './shared.js'

/** Format of the `<stem>.html.meta.json` sidecar written beside a rendered document. */
const HTML_META_FORMAT = 1

/**
 * Renderer generation; a bump makes every sidecar stale and re-renders on
 * demand. 11 adds the scroll bridge (`pdfdesk:scroll` / `pdfdesk:restore-scroll`),
 * so a document already on disk is rendered once more and carries it.
 * 12 (2026-12-14) reserves the exercise label row's right end for the full
 * action group, so a `::: stmt` label no longer prints its difficulty stars
 * underneath 同逻辑; a page rendered by 11 keeps the old 184px padding and the
 * covered star, so every produced document is rendered once more on next open.
 * 13 (2026-12-14, T-119) gives the exercise page's 题干 / 证明 title strips the
 * exercise family's ochre ink (like the note page's exercise card). A page
 * rendered by 12 keeps the old blue-grey strips, so every produced document is
 * rendered once more on next open.
 * 14 (2026-12-14, T-122) adds the 拆解 card's icon-only 重新生成 button (and the
 * wider summary reserve its row needs). A page rendered by 13 lacks that
 * control, so every produced document is rendered once more on next open.
 */
const HTML_RENDERER_VERSION = 14

/**
 * Ceilings for one step body a `/artifact-scaffold` request may carry, in
 * characters. A longer field is refused, never cut: half a `$…$` or `**…**`
 * would render as broken markup on the exercise page.
 */
const SCAFFOLD_STATEMENT_MAX = 4000
const SCAFFOLD_PROOF_MAX = 8000

/**
 * The served document is self-contained: no network, inline styles, inline
 * fonts as data URLs, the one fixed print helper and the one fixed bridge
 * script (this page is opened in an iframe; the print page is not).
 */
const HTML_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'"

/**
 * The reading themes the document route accepts and stamps onto the response
 * copy. The page itself never names one, and no other value is understood.
 */
const HTML_THEMES = ['dark', 'light']

/**
 * A name this route can serve as a document: `<stem>.md`, `<stem>.markdown` or
 * `<stem>.html`. A dotfile or a name without one of those extensions is refused.
 * @param {unknown} value - the `name` query parameter.
 * @returns {{ stem: string, html: string, sources: string[] } | null} the document name and the Markdown sources in priority order, or null.
 */
function htmlNameOf(value) {
  if (typeof value !== 'string' || !isFileName(value) || value.startsWith('.')) return null
  const match = /\.(md|markdown|html)$/i.exec(value)
  if (match === null) return null
  const stem = value.slice(0, -match[0].length)
  if (stem === '' || stem === '.' || stem === '..') return null
  return { stem, html: `${stem}.html`, sources: [`${stem}.md`, `${stem}.markdown`] }
}

/**
 * The reading theme named by a `theme` query value.
 *
 * The value is never echoed into the page: only the two whitelisted literals
 * are understood, and a missing, empty or other value means "no stamp".
 *
 * @param {unknown} value - the `theme` query parameter.
 * @returns {string} `dark`, `light`, or '' when no accepted theme was named.
 */
function themeOf(value) {
  return typeof value === 'string' && HTML_THEMES.includes(value) ? value : ''
}

/**
 * Read the sidecar that says which Markdown version a generated document came
 * from. An unreadable, damaged or foreign sidecar reads as "no sidecar": the
 * document is then treated as the user's own file and never overwritten. A
 * readable sidecar always identifies the page as ours, even when an older
 * renderer wrote it; the caller compares `renderer` so an upgrade re-renders
 * the old page instead of freezing it.
 * @param {string} path - the `<stem>.html.meta.json` path.
 * @returns {Promise<{ renderer: number, size: number, mtimeMs: number, scaffold: { size: number, mtimeMs: number } | null } | null>} the sidecar, or null.
 */
async function readHtmlMeta(path) {
  let parsed
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object') return null
  if (parsed.format !== HTML_META_FORMAT) return null
  const source = parsed.source
  if (source === null || typeof source !== 'object') return null
  const size = Number(source.size)
  const mtimeMs = Number(source.mtimeMs)
  if (!Number.isFinite(size) || !Number.isFinite(mtimeMs)) return null
  return { renderer: Number(parsed.renderer), size, mtimeMs, scaffold: scaffoldMarkOf(parsed.scaffold) }
}

/**
 * The break-down sidecar identity one document sidecar records, or null.
 *
 * `null` means "there was no `<stem>.scaffold.json` when this page was
 * rendered", which is a fact worth recording: adding one later must make the
 * cached page stale, exactly like rewriting or deleting one.
 * @param {unknown} value - the meta's `scaffold` field.
 * @returns {{ size: number, mtimeMs: number } | null} the identity, or null.
 */
function scaffoldMarkOf(value) {
  if (value === null || typeof value !== 'object') return null
  const record = /** @type {{ size?: unknown, mtimeMs?: unknown }} */ (value)
  const size = record.size
  const mtimeMs = record.mtimeMs
  if (typeof size !== 'number' || !Number.isFinite(size)) return null
  if (typeof mtimeMs !== 'number' || !Number.isFinite(mtimeMs)) return null
  return { size, mtimeMs }
}

/**
 * Whether the recorded scaffold identity still describes the sidecar on disk.
 *
 * Both fields are compared strictly, for the same reason the Markdown identity
 * is: a sidecar that only looks close is another version of the break-down.
 * A missing sidecar is current only when the render recorded its absence too.
 * @param {{ size: number, mtimeMs: number } | null} recorded - the meta's `scaffold`.
 * @param {import('node:fs').Stats | null} info - the sidecar on disk.
 * @returns {boolean} true when nothing about the sidecar moved.
 */
function sameScaffold(recorded, info) {
  if (info === null) return recorded === null
  return recorded !== null && recorded.size === info.size && recorded.mtimeMs === Math.round(info.mtimeMs)
}

/**
 * A trimmed optional string field of an `/artifact-scaffold` body.
 * @param {unknown} value - the field.
 * @returns {string | null} the text ('' when absent), or null for a non-string.
 */
function optionalText(value) {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value.trim() : null
}

/**
 * The steps one `/artifact-scaffold` body may carry: 1–6 well-formed steps.
 *
 * The browser already validates the model's answer fence, so a refusal here is
 * a client bug or a hand-written request. A step is refused, never cut, when a
 * field is over its ceiling; an empty `statement` is not a sub-problem at all.
 * @param {unknown} value - the body's `steps`.
 * @returns {Array<{ title: string, statement: string, proof: string }> | null} the steps, or null when the list is unusable.
 */
function scaffoldRequestSteps(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > SCAFFOLD_STEPS_MAX) return null
  const steps = []
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object') return null
    const step = /** @type {{ title?: unknown, statement?: unknown, proof?: unknown }} */ (entry)
    const title = optionalText(step.title)
    const statement = optionalText(step.statement)
    const proof = optionalText(step.proof)
    if (title === null || statement === null || proof === null) return null
    if (statement === '') return null
    if (Array.from(title).length > SCAFFOLD_TITLE_MAX) return null
    if (Array.from(statement).length > SCAFFOLD_STATEMENT_MAX) return null
    if (Array.from(proof).length > SCAFFOLD_PROOF_MAX) return null
    steps.push({ title, statement, proof })
  }
  return steps
}

/**
 * Write one file atomically: a sibling temporary file, then a rename.
 * @param {string} target - final path.
 * @param {Buffer | string} body - content.
 * @returns {Promise<void>} when the rename landed.
 */
async function writeAtomic(target, body) {
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, body)
    await rename(temporary, target)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * The sidecar body for one render.
 * @param {{ size: number, mtimeMs: number }} source - the Markdown identity that was rendered.
 * @param {{ size: number, mtimeMs: number } | null} scaffold - the break-down sidecar in place while rendering, or null.
 * @returns {string} JSON text.
 */
export function htmlMetaBody(source, scaffold) {
  return `${JSON.stringify({
    format: HTML_META_FORMAT,
    source: { size: source.size, mtimeMs: source.mtimeMs },
    scaffold: scaffold === null ? null : { size: scaffold.size, mtimeMs: scaffold.mtimeMs },
    renderer: HTML_RENDERER_VERSION,
    generatedAt: Date.now(),
  }, null, 2)}\n`
}

/**
 * A regular file's stat, or null when it is missing or not a file.
 * @param {string} path - candidate.
 * @returns {Promise<import('node:fs').Stats | null>} the stat.
 */
async function fileInfo(path) {
  try {
    const info = await stat(path)
    return info.isFile() ? info : null
  } catch {
    return null
  }
}

/**
 * Stamp one whitelisted reading theme on a document's `<html>` start tag.
 *
 * The dark palette in `html-render.js` is selected by `html[data-theme="dark"]`,
 * and a page served from disk cannot carry the client's stamp. This adds it to
 * the response copy: every other attribute is kept as written, an existing
 * `data-theme` takes the requested value instead of becoming a duplicate, and a
 * document without an `<html>` start tag comes back unchanged.
 *
 * @param {string} html - the document text.
 * @param {string} theme - `dark` or `light`, already whitelisted by `themeOf`.
 * @returns {string} the document with the theme stamp.
 */
function stampHtmlTheme(html, theme) {
  if (!HTML_THEMES.includes(theme)) return html
  const tagStart = /<html\b/iu.exec(html)
  if (tagStart === null) return html
  const open = tagStart.index
  // Find the end of the start tag, ignoring a `>` inside a quoted attribute.
  let end = -1
  let quote = ''
  for (let index = open + tagStart[0].length; index < html.length; index += 1) {
    const char = html[index]
    if (quote !== '') {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '>') {
      end = index
      break
    }
  }
  if (end === -1) return html
  const tag = html.slice(open, end)
  const attribute = /\sdata-theme\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/iu
  const stamped = attribute.test(tag)
    ? tag.replace(attribute, ` data-theme="${theme}"`)
    : `${tag} data-theme="${theme}"`
  return `${html.slice(0, open)}${stamped}${html.slice(end)}`
}

/**
 * Answer with a complete HTML document, optionally stamped for a reading theme.
 *
 * The stamp lands on this response only. The file on disk is a shared cache
 * (and may be the user's own page), so it keeps its bytes and the next caller
 * still gets the document as written.
 *
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {Buffer} body - UTF-8 document bytes.
 * @param {string} [theme] - `dark`, `light`, or '' for no stamp.
 * @returns {void}
 */
function sendHtmlDocument(response, body, theme = '') {
  if (response.writableEnded || response.destroyed) return
  const payload = theme === '' ? body : Buffer.from(stampHtmlTheme(body.toString('utf8'), theme), 'utf8')
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': payload.length,
    'content-security-policy': HTML_CSP,
  })
  response.end(payload)
}

/**
 * How many `^## ` headings one Markdown body has (片 F, 2026-12-14).
 *
 * This is the count the exercise address sidecar numbers its positions by, so a
 * fallback pairing must use the very same rule: a line counts only when it
 * starts with `##` plus whitespace at column 0, and a fenced block hides the
 * lines inside it; `###` never counts. The renderer keeps its copy private
 * (`html-render.js` `h2HeadingLines`), so this mirrors it — a different rule
 * would hand one exercise's address to another exercise's section.
 * @param {string} markdown - the product source.
 * @returns {number} the heading count.
 */
function h2Count(markdown) {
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
 * The exercise addresses of one chapter source, in book order (片 F).
 * Only `kind: 'exr'` rows the renderer could actually anchor are listed, so the
 * count compared below is "addresses a page could use", not "rows in the file".
 * @param {object | null} record - a `ChapterSource` record, or anything.
 * @returns {string[]} the P4 addresses.
 */
function exerciseAddressesOf(record) {
  if (record === null || typeof record !== 'object') return []
  const theorems = Array.isArray(record.theorems) ? record.theorems : []
  const addresses = []
  for (const row of theorems) {
    if (row === null || typeof row !== 'object') continue
    if (row.kind !== 'exr') continue
    if (!isNoteAddress(row.id)) continue
    addresses.push(row.id)
  }
  return addresses
}

/**
 * The addresses a product gets when it has no `<stem>.addresses.json` (片 F,
 * 2026-12-14).
 *
 * A product published before the sidecar existed has no address map, so its
 * `::: stmt` boxes carry no `data-pdfdesk-address` and the page draws none of the
 * three 拆分题目 buttons. The chapter source still knows the exercises, so when
 * the page has exactly as many `##` sections as the chapter has `exr` records,
 * the i-th section is taken to be the i-th exercise and gets its address.
 *
 * The equality is a hard gate, deliberately: a page that groups three exercises
 * into one section, or an OCR parse that repeats an exercise, would otherwise be
 * paired off by position and every button would name the wrong question. No
 * three buttons is the acceptable failure; a wrong address is not. A missing or
 * unreadable source record also yields nothing, which is the pre-片-F page.
 * @param {object} library - the active library.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} markdown - the product source the page is rendered from.
 * @returns {Promise<Array<{ headingIndex: number, address: string }>>} the anchors, or [].
 */
async function chapterExerciseAnchors(library, book, code, markdown) {
  // Read-only: the stored record, never a parse and never a write.
  const record = await readSource(library, book, code).catch(() => null)
  const addresses = exerciseAddressesOf(record)
  if (addresses.length === 0) return []
  if (h2Count(markdown) !== addresses.length) return []
  return addresses.map((address, headingIndex) => ({ headingIndex, address }))
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
/**
 * Render one chapter's Markdown artifact to a self-contained document.
 *
 * The source is the first of `sources` that exists (`.md` before `.markdown`),
 * so a product with either spelling opens the same way. The exercise address
 * sidecar is read only while rendering (never for the print page) and only
 * when it still names this exact Markdown; without one (or with one that
 * parses to nothing) the chapter source's `exr` records stand in, but only
 * when the page's `##` count matches theirs (片 F). The 拆解 sidecar is read
 * the same way, and its identity comes back so the document sidecar can
 * record what the page was actually rendered with.
 *
 * 2026-12-14 (T-116): the function left the route factory so the Host can render
 * a page at write time — the exercise page is materialised the moment it is
 * written instead of waiting for the first open. A route and a writer therefore
 * share one renderer, never two that could drift.
 * @param {object} library - the active library.
 * @param {object} book - catalog book row.
 * @param {object} chapter - catalog chapter row.
 * @param {string[]} sources - Markdown file names in priority order.
 * @returns {Promise<{ ok: true, html: string, source: { size: number, mtimeMs: number }, scaffold: { size: number, mtimeMs: number } | null } | { ok: false, reason: string }>} the document, the source identity and the break-down sidecar identity, or why it failed.
 */
export async function renderArtifactHtml(library, book, chapter, sources) {
    const dir = chapterArtifactDir(library, book.id, chapter.code)
    for (const markdownName of sources) {
      const source = await readArtifactText(library, book, chapter, markdownName)
      if (source.ok !== true) {
        // A missing preferred spelling falls through to the next one; any other
        // refusal (binary, too large) is the answer for this product.
        if (source.reason === 'not-found') continue
        return { ok: false, reason: source.reason }
      }
      const identity = { size: source.size, mtimeMs: Math.round(source.mtime) }
      const sidecarAnchors = await readHeadingAnchors(join(dir, addressesNameOf(markdownName)), {
        book: book.id,
        code: chapter.code,
        source: identity,
      })
      // 片 F (2026-12-14): the sidecar is the only address map a product used to
      // have. A product published without one still gets its 拆分题目 buttons
      // from the chapter source's `exr` records — but only when the page's `##`
      // sections and those records line up one-to-one; see
      // `chapterExerciseAnchors`. A present sidecar always wins, byte for byte.
      const headingAnchors = sidecarAnchors.length > 0
        ? sidecarAnchors
        : await chapterExerciseAnchors(library, book.id, chapter.code, source.text)
      // S4: the break-down sidecar names the same `##` positions, so it is read
      // against the same Markdown identity. Its stat is recorded even when the
      // parse yields nothing: a stale or damaged sidecar that stays put must
      // not re-render the page on every request.
      const scaffoldPath = join(dir, scaffoldNameOf(markdownName))
      const scaffolds = await readScaffold(scaffoldPath, {
        book: book.id,
        code: chapter.code,
        source: identity,
      })
      const scaffoldInfo = await fileInfo(scaffoldPath)
      const html = await renderMarkdownHtml(source.text, {
        title: `${book.id} / ${chapter.code} / ${markdownName}`,
        assetDir: dir,
        inlineFonts: true,
        headingAnchors,
        scaffolds,
        // This document lives in the split pane's iframe: the fixed bridge lets
        // a card/section click reach the parent, which places the counterpart.
        bridge: true,
        // The product itself, so an act sent from this page names the artifact
        // its round is about: the chat's 加载习题 row can only open it when the
        // stem came in with the act (N2b/N3, `data-pdfdesk-link`).
        pageStem: markdownName.replace(/\.(?:md|markdown)$/iu, ''),
      })
      return {
        ok: true,
        html,
        source: identity,
        scaffold: scaffoldInfo === null ? null : { size: scaffoldInfo.size, mtimeMs: Math.round(scaffoldInfo.mtimeMs) },
      }
    }
    return { ok: false, reason: 'not-found' }
}

export function createArtifactRoutes(context) {
  const { catalog, chapterFromQuery, activeLibrary, options, mutationBody } = context

  return [
    {
      path: `${PREFIX}/artifact-counts`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const bookId = url.searchParams.get('book') ?? ''
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        sendJson(response, 200, {
          ok: true,
          book: { id: book.id, title: book.title },
          counts: await countArtifacts(await activeLibrary(), book),
        })
        return
      },
    },
    {
      path: `${PREFIX}/artifacts`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const library = await activeLibrary()
        const listing = await listArtifacts(library, match.book, match.chapter)
        // Provenance rows are only meaningful while at least one format of the
        // product still exists; a deleted product must not keep a ghost group.
        const provenance = await readProducts(library.libraryDir, match.book.id, match.chapter.code)
        const products = productsInListing(provenance.products, listing.artifacts)
        sendJson(response, 200, {
          ok: true,
          book: { id: match.book.id, title: match.book.title },
          chapter: { code: match.chapter.code, title: match.chapter.title },
          dir: listing.dir,
          missing: listing.missing,
          truncated: listing.truncated,
          artifacts: listing.artifacts,
          products,
        })
        return
      },
    },
    {
      // Products written before the provenance store have no row yet. Their
      // sessions still hold the evidence (an `article_pdf` title or the output
      // path in a tool call), so the page asks for one trace pass and the result
      // is persisted like a live record.
      path: `${PREFIX}/trace-products`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = findChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code : '')
        if (match === null) {
          fail(response, 404, 'unknown-chapter', '书库里没有这一章')
          return
        }
        const services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
        const query = services !== null && services !== undefined ? services.query : undefined
        if (query === undefined || query === null || typeof query.readSession !== 'function') {
          fail(response, 503, 'session-unavailable', '会话服务尚未就绪')
          return
        }
        const sessionIds = Array.isArray(record.sessionIds)
          ? record.sessionIds.filter(id => typeof id === 'string' && id !== '').slice(0, 40)
          : []
        try {
          const library = await activeLibrary()
          const listing = await listArtifacts(library, match.book, match.chapter)
          const provenance = await readProducts(library.libraryDir, match.book.id, match.chapter.code)
          const titleOf = async id => {
            try {
              const title = await query.readTitle(id)
              return title !== null && title !== undefined && typeof title.title === 'string' ? title.title : ''
            } catch {
              return ''
            }
          }
          const result = await traceAndRecord({
            libraryDir: library.libraryDir,
            book: match.book.id,
            code: match.chapter.code,
            sessionIds,
            files: listing.artifacts,
            records: provenance.products,
            readSession: id => query.readSession(id),
            titleOf,
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'trace-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/artifact`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const preview = await readArtifact(await activeLibrary(), match.book, match.chapter, name)
        if (preview.ok !== true) {
          const status = preview.reason === 'not-found' ? 404 : preview.reason === 'bad-name' ? 400 : 415
          const messages = {
            'bad-name': '文件名不合法',
            'not-found': `这个章里没有 ${name}`,
            'not-text': '这种文件不在页内预览里显示（PDF 阅读器还没接入）',
            binary: '看起来是二进制文件，不在页内预览里显示',
            directory: '这是一个目录，不是文件',
          }
          fail(response, status, preview.reason, messages[preview.reason] ?? '读不了这个文件')
          return
        }
        sendJson(response, 200, { ...preview, ok: true })
        return
      },
    },
    {
      // One chapter artifact as a complete, self-contained HTML document.
      //
      // The Markdown stays the source. A same-stem `.html` with no sidecar is
      // the user's own file: it is served untouched and never overwritten. Our
      // own documents carry `<stem>.html.meta.json` with the Markdown identity
      // (size + mtime) and are rendered again when that identity moved or an
      // older renderer wrote them.
      //
      // `?theme=dark|light` is additive: it stamps the reading theme on the
      // response copy only, so the shared document on disk keeps its bytes.
      path: `${PREFIX}/artifact-html`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const theme = themeOf(url.searchParams.get('theme'))
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const requested = htmlNameOf(url.searchParams.get('name') ?? '')
        if (requested === null) {
          fail(response, 400, 'bad-name', '只有 .md / .markdown / .html 产物可以按 HTML 打开')
          return
        }
        const library = await activeLibrary()
        const htmlPath = artifactFilePath(library, match.book, match.chapter, requested.html)
        if (htmlPath === null) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        // The product may be sourced from `.md` or `.markdown`; the first one
        // that exists is the source, and `.md` wins when both are present.
        let markdownInfo = null
        let markdownName = ''
        for (const name of requested.sources) {
          const candidate = artifactFilePath(library, match.book, match.chapter, name)
          if (candidate === null) continue
          const info = await fileInfo(candidate)
          if (info === null) continue
          markdownInfo = info
          markdownName = name
          break
        }
        const metaPath = `${htmlPath}.meta.json`
        try {
          const htmlInfo = await fileInfo(htmlPath)
          if (htmlInfo !== null && htmlInfo.size > MAX_ARTIFACT_BYTES) {
            fail(response, 413, 'too-large', '这个 HTML 产物超过 16MB')
            return
          }
          const meta = await readHtmlMeta(metaPath)
          // The break-down sidecar of the chosen source, if any. Its absence is
          // a real state too: the document sidecar records `scaffold: null`, so
          // a sidecar added later invalidates the cached page.
          const scaffoldInfo = markdownName === ''
            ? null
            : await fileInfo(join(chapterArtifactDir(library, match.book.id, match.chapter.code), scaffoldNameOf(markdownName)))
          // A sidecar always marks the page as ours. It is current only when
          // this renderer wrote it and the Markdown has not moved since; an
          // older renderer's page falls through and is rendered again instead
          // of being served as-is or mistaken for a hand-written file. The
          // break-down sidecar is part of that identity: re-拆解 one exercise
          // changes only the sidecar, and the page must be rendered again.
          const current = htmlInfo !== null && markdownInfo !== null && meta !== null
            && meta.renderer === HTML_RENDERER_VERSION
            && meta.size === markdownInfo.size
            && meta.mtimeMs === Math.round(markdownInfo.mtimeMs)
            && sameScaffold(meta.scaffold, scaffoldInfo)
          // No sidecar at all: a file the user put there themselves. It wins
          // even when a same-stem Markdown exists, so a custom export is never
          // replaced.
          const userFile = htmlInfo !== null && meta === null
          // The Markdown was deleted after the render; the document is the only
          // artifact left, so keep serving it instead of failing.
          const orphaned = htmlInfo !== null && markdownInfo === null
          if (current || userFile || orphaned) {
            const bytes = await readFile(htmlPath)
            if (bytes.length > MAX_ARTIFACT_BYTES) {
              fail(response, 413, 'too-large', '这个 HTML 产物超过 16MB')
              return
            }
            sendHtmlDocument(response, bytes, theme)
            return
          }
          if (markdownInfo === null) {
            fail(response, 404, 'not-found', `这一章没有 ${requested.sources.join(' / ')} 或 ${requested.html}`)
            return
          }
          if (markdownInfo.size > MAX_ARTIFACT_BYTES) {
            fail(response, 413, 'too-large', '这份 Markdown 产物超过 16MB')
            return
          }
          const rendered = await renderArtifactHtml(library, match.book, match.chapter, requested.sources)
          if (rendered.ok !== true) {
            const tooLarge = rendered.reason === 'too-large'
            const missing = rendered.reason === 'not-found'
            fail(
              response,
              tooLarge ? 413 : missing ? 404 : 400,
              tooLarge ? 'too-large' : missing ? 'not-found' : 'render-failed',
              tooLarge ? '这份 Markdown 产物超过 16MB' : missing ? '读不到这份 Markdown 产物' : '这份产物不能渲染成 HTML',
            )
            return
          }
          const body = Buffer.from(rendered.html, 'utf8')
          if (body.length > MAX_ARTIFACT_BYTES) {
            fail(response, 413, 'too-large', '生成出来的 HTML 超过 16MB')
            return
          }
          await writeAtomic(htmlPath, body)
          try {
            await writeAtomic(metaPath, htmlMetaBody(rendered.source, rendered.scaffold))
          } catch (error) {
            // A document without its sidecar would be mistaken for the user's
            // file on the next request; if this render created it, take it back.
            if (htmlInfo === null) await rm(htmlPath, { force: true }).catch(() => {})
            throw error
          }
          sendHtmlDocument(response, body, theme)
        } catch (error) {
          fail(response, 500, 'artifact-html-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      // One 拆解 answer, stored for one exercise section and one mode (S4).
      //
      // The browser names the product, the section's P4 address and the steps
      // the model wrote; the Host maps the address through the exercise address
      // sidecar and stores the break-down beside that Markdown, keyed by the
      // same 0-based `##` position and its mode. 2026-12-14 (T-123): a heading
      // keeps one entry per mode, so 同逻辑 and 按逻辑 (and 自动) coexist; a
      // re-拆解 of the same mode overwrites only that mode's entry.
      // The page itself is not touched: the document sidecar records the
      // break-down sidecar's identity, so the next `/artifact-html` render
      // picks the new steps up.
      path: `${PREFIX}/artifact-scaffold`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const name = typeof record.name === 'string' ? record.name : ''
        // Only the Markdown source of a product can carry a sidecar; `.html`
        // passes `htmlNameOf` but is a rendered screen, not the source.
        if (htmlNameOf(name) === null || !/\.(?:md|markdown)$/iu.test(name)) {
          fail(response, 400, 'bad-name', '只有 .md / .markdown 产物可以挂子题')
          return
        }
        const match = findChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code : '')
        if (match === null) {
          fail(response, 404, 'unknown-chapter', '书库里没有这一章')
          return
        }
        const mode = typeof record.mode === 'string' ? record.mode : ''
        const steps = scaffoldRequestSteps(record.steps)
        if (!SCAFFOLD_MODES.includes(mode) || steps === null) {
          fail(response, 400, 'invalid-steps', '拆解内容不合法：模式不在三种之内，或子题条数/单条文字超出上限')
          return
        }
        const address = typeof record.address === 'string' ? record.address : ''
        const library = await activeLibrary()
        const dir = chapterArtifactDir(library, match.book.id, match.chapter.code)
        const source = await readArtifactText(library, match.book, match.chapter, name)
        if (source.ok !== true) {
          const tooLarge = source.reason === 'too-large'
          const missing = source.reason === 'not-found'
          fail(
            response,
            tooLarge ? 413 : missing ? 404 : 415,
            tooLarge ? 'too-large' : missing ? 'not-found' : 'not-text',
            tooLarge ? '这份 Markdown 产物超过 16MB' : missing ? '读不到这份 Markdown 产物' : '这份产物不能挂子题',
          )
          return
        }
        const identity = { size: source.size, mtimeMs: Math.round(source.mtime) }
        const anchors = await readHeadingAnchors(join(dir, addressesNameOf(name)), {
          book: match.book.id,
          code: match.chapter.code,
          source: identity,
        })
        const anchor = anchors.find(entry => entry.address === address)
        if (anchor === undefined) {
          fail(response, 400, 'unknown-address', '这个地址不在这份习题产物的当前地址表里')
          return
        }
        const scaffoldPath = join(dir, scaffoldNameOf(name))
        // Only entries that still describe this exact Markdown survive the
        // merge: a sidecar written before the source moved names positions
        // this page no longer has.
        const existing = await readFile(scaffoldPath, 'utf8').catch(() => null)
        const kept = typeof existing === 'string'
          ? parseScaffold(existing, { book: match.book.id, code: match.chapter.code, source: identity })
          : []
        const items = kept.filter(entry => !(entry.headingIndex === anchor.headingIndex && entry.mode === mode))
        items.push({ headingIndex: anchor.headingIndex, mode, steps })
        items.sort((left, right) => left.headingIndex - right.headingIndex
          || SCAFFOLD_MODES.indexOf(left.mode) - SCAFFOLD_MODES.indexOf(right.mode))
        const text = `${JSON.stringify({
          format: SCAFFOLD_FORMAT,
          book: match.book.id,
          code: match.chapter.code,
          source: { size: identity.size, mtimeMs: identity.mtimeMs },
          items,
        }, null, 2)}\n`
        await writeAtomic(scaffoldPath, text)
        sendJson(response, 200, { ok: true, headingIndex: anchor.headingIndex, address: anchor.address, mode })
        return
      },
    },
    {
      // The browser names the row it shows; the Host rebuilds the path from the
      // catalog, so a reveal can only ever point at a produced file of a real
      // chapter — the same rule the listing and the preview follow.
      path: `${PREFIX}/artifact/reveal`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const name = typeof record.name === 'string' ? record.name : ''
        if (!isFileName(name)) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        const library = await activeLibrary()
        const match = findChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code : '')
        if (match === null) {
          fail(response, 404, 'unknown-chapter', '书库里没有这一章')
          return
        }
        const target = join(chapterArtifactDir(library, match.book.id, match.chapter.code), name)
        const info = await stat(target).catch(() => null)
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing-file', '文件不存在（可能已被删除）')
          return
        }
        try {
          const reveal = typeof options.revealFile === 'function' ? options.revealFile : revealInFileManager
          reveal(target)
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
