/**
 * N2b: the `/pdfdesk/note-preview` render-only route.
 *
 *   node test/note-preview.test.mjs
 *
 * Plain Node: a temp library with one parsed source record, chapter texts and a
 * fake response. The route may only read: it must render the cards the client
 * has so far as one self-contained HTML document, answer JSON for bad input,
 * and never write a notebook or a source record (the absent-source case proves
 * the in-memory build).
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-preview
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { notebookFile } from '../src/host/stores/notebook.js'
import { sourceFile, writeSource } from '../src/host/stores/source.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** A response object `sendJson`/`fail`/`sendNoteHtml` can write to. */
function fakeResponse() {
  const response = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.statusCode = status
      response.headers = headers
    },
    end(body) {
      response.raw = body
      response.writableEnded = true
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.bytes = Buffer.isBuffer(body) ? body : Buffer.from(text, 'utf8')
      try {
        response.json = JSON.parse(text)
      } catch {
        response.text = text
      }
    },
  }
  return response
}

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-note-preview-'))
const dataDir = join(libraryDir, 'plugin-data')
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })

const GOOD_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '证明 由定义直接得到。 □',
  '',
  '## 第 2 页',
  '',
  '推论 1.2 空集是唯一的。',
  '',
  '## 1.3 习题',
  '',
  '习题',
  '',
  '1. 求值。',
].join('\n')

const SCAN_TEXT = [
  '## 第 1 页',
  '',
  '（本页无文本，可能是扫描页）',
  '',
  '## 第 2 页',
  '',
  '（本页无文本，可能是扫描页）',
].join('\n')

const codes = ['c01', 'c02', 'c03', 'c04', 'c05']
const chapters = []
const pdfPaths = {}
for (let index = 0; index < codes.length; index += 1) {
  const code = codes[index]
  const from = index * 2 + 1
  const to = from + 1
  const file = `book1_${code}_p${from}-${to}`
  const path = join(bookDir, `${file}.pdf`)
  await writeFile(path, Buffer.from(`%PDF-1.4 note-preview ${code}`, 'utf8'))
  pdfPaths[code] = path
  chapters.push({ code, title: String(index + 1), file, from, to })
}

const catalog = { books: [{ id: 'book1', dir: 'book1', title: '一本书', chapters }] }
const artifactRoot = join(libraryDir, '产物')
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir, artifactDir: artifactRoot }

await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01'), { recursive: true })
await writeFile(chapterTextPath(libraryDir, 'book1', 'c01'), `${GOOD_TEXT}\n`, 'utf8')
await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c02'), { recursive: true })
await writeFile(chapterTextPath(libraryDir, 'book1', 'c02'), `${SCAN_TEXT}\n`, 'utf8')
await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c03'), { recursive: true })
await writeFile(chapterTextPath(libraryDir, 'book1', 'c03'), `${GOOD_TEXT}\n`, 'utf8')
// c05 has a readable text layer but no numbered section or theorem: nothing to
// address a card against, so the preview must refuse with no-text.
await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c05'), { recursive: true })
await writeFile(chapterTextPath(libraryDir, 'book1', 'c05'),
  '## 第 1 页\n\n这一页只有一段说明文字，没有编号的节、定理或证明，因此没有可引用的地址。\n', 'utf8')

// c01 has P4b's stored record; c03 deliberately has none (the preview must not create it).
const storedSource = await writeSource(library, 'book1', 'c01', buildSourceRecord({
  book: 'book1',
  code: 'c01',
  text: GOOD_TEXT,
  provider: 'text',
  quality: 'ok',
  pdf: null,
}))

const proofA = storedSource.proofs[0]?.id ?? ''

// One produced 习题一 covers c01's single exercise address, so the live preview
// must show the one link row instead of a per-problem card.
const PREVIEW_EXR = storedSource.theorems.find(theorem => theorem.kind === 'exr')
const PREVIEW_STEM = '一本书 第一章 习题一 解答'
if (PREVIEW_EXR !== undefined) {
  const dir = join(artifactRoot, 'book1', 'c01')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${PREVIEW_STEM}.md`), '# 习题一\n\n习题正文。\n', 'utf8')
  await writeFile(join(dir, `${PREVIEW_STEM}.addresses.json`), `${JSON.stringify({
    format: 1,
    book: 'book1',
    code: 'c01',
    items: [{ headingIndex: 0, address: PREVIEW_EXR.id }],
  }, null, 2)}\n`, 'utf8')
}

const VALID_CARDS = [{
  address: 's-1.1',
  blocks: [{
    type: 'guide-card',
    fields: { condition: '条件甲', conclusion: '结论乙', trigger: '看到集合', example: 'A={1}' },
  }],
}]

/* -------------------------------------------------------- fake host -- */
/**
 * Build one preview harness.
 * @param {{ body?: unknown, contextOptions?: object }} [options] - harness switches.
 * @returns {object} the harness.
 */
function makeHarness(options = {}) {
  const state = {
    body: options.body ?? { book: 'book1', code: 'c01', cards: VALID_CARDS },
    limit: 0,
  }
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: options.contextOptions ?? {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterPdf: async (activeLibrary, book, code) => pdfPaths[code] ?? null,
    mutationBody: async (request, response, limit) => {
      state.limit = limit
      return state.body
    },
  }
  const routes = createNoteRoutes(context)
  const route = routes.find(item => item.path === '/pdfdesk/note-preview')
  return { state, context, routes, route }
}

/**
 * One preview request.
 * @param {object} harness - the harness.
 * @param {string} method - HTTP method.
 * @param {object} [body] - body override.
 * @returns {Promise<object>} the fake response.
 */
async function preview(harness, method = 'POST', body) {
  harness.state.body = body === undefined ? harness.state.body : body
  const response = fakeResponse()
  await harness.route.handler(
    { method, headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    response,
    new URL('http://127.0.0.1/pdfdesk/note-preview'),
  )
  return response
}

/* ------------------------------------------------------ route shape -- */
{
  const harness = makeHarness()
  ok('the notes domain gains the note-preview route',
    harness.route !== undefined && harness.routes.some(item => item.path === '/pdfdesk/note-task'),
    harness.routes.map(item => item.path))
  const get = await preview(harness, 'GET')
  ok('a GET is refused with 405 method-not-allowed',
    get.statusCode === 405 && get.json.ok === false && get.json.error.code === 'method-not-allowed', get.json)
}

/* --------------------------------------------------------- render -- */
{
  const harness = makeHarness()
  const sourceBefore = await readFile(sourceFile(library, 'book1', 'c01'), 'utf8')
  const response = await preview(harness)
  ok('valid cards render a 200 HTML document',
    response.statusCode === 200 && response.text !== undefined
    && response.text.startsWith('<!doctype html'), { status: response.statusCode, head: response.text?.slice(0, 60) })
  ok('the document is served as text/html with no-store',
    response.headers['content-type'] === 'text/html; charset=utf-8'
    && response.headers['cache-control'] === 'no-store', response.headers)
  ok('the document carries the artifact-html CSP',
    response.headers['content-security-policy']
    === "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'",
    response.headers['content-security-policy'])
  ok('the preview ships the fixed bridge next to the print helper',
    (response.text.match(/<script>/gu) ?? []).length === 3
    && (response.text.match(/<\/script>/gu) ?? []).length === 3
    && response.text.includes("'pdfdesk:open-address'") && response.text.includes("'pdfdesk:focus-address'")
    && response.text.includes("'pdfdesk-inner-scroll'"))
  ok('the body is served as bytes with a matching content-length',
    Number(response.headers['content-length']) === response.bytes.length, {
      header: response.headers['content-length'],
      bytes: response.bytes.length,
    })
  ok('the rendered card carries its fields',
    response.text.includes('条件甲') && response.text.includes('结论乙'), response.text.slice(0, 400))
  ok('the previewed card carries its address anchor',
    response.text.includes('id="addr-s-1.1"') && response.text.includes('data-pdfdesk-address="s-1.1"'),
    response.text.slice(0, 800))
  ok('the rendered section uses the source title',
    response.text.includes('§1.1') && response.text.includes('集合'), response.text.slice(0, 800))
  ok('the document is self-contained (no external URL)',
    !/https?:\/\//u.test(response.text.replace(/data:[^"')\s]+/gu, '')), response.text.slice(0, 300))
  ok('the body ceiling passed to mutationBody is 16MB',
    harness.state.limit === 16 * 1024 * 1024, harness.state.limit)
  ok('the preview did not create a notebook file',
    await readFile(notebookFile(library, 'book1', 'c01'), 'utf8').catch(() => null) === null)
  ok('the preview did not rewrite the stored source record',
    (await readFile(sourceFile(library, 'book1', 'c01'), 'utf8')) === sourceBefore)

  const tocStart = response.text.indexOf('<details class="pdfdesk-toc"')
  const tocEnd = tocStart < 0 ? -1 : response.text.indexOf('</details>', tocStart)
  const toc = tocStart < 0 || tocEnd < 0 ? '' : response.text.slice(tocStart, tocEnd)
  ok('the preview renders a TOC from the projected sections',
    toc.includes('§1.1 集合') && toc.includes('href="#1-1-集合"'), toc)
  // 2026-12-13: the preview is the complete skeleton, so the index also lists
  // the 条目 nobody has written on yet.
  ok('the preview TOC lists every 条目, written or waiting',
    toc.includes('href="#addr-thm-'), toc)
  ok('the preview TOC link targets a heading the page rendered',
    toc.includes('href="#1-1-集合"') && response.text.includes('<h2 id="1-1-集合"'))
  // 2026-12-13: no 「生成本节」 buttons on the live preview. This page is only on
  // screen while a run owns the chapter, and a section press there could only
  // join that run (writing nothing for the clicked section) while the page said
  // 「正在生成」 — generation actions belong to the saved page.
  ok('the live preview offers no per-section generate button',
    !response.text.includes('data-pdfdesk-action="generate-section"'),
    (response.text.match(/data-pdfdesk-action="[a-z-]+"/gu) ?? []).slice(0, 12))
}

/* ------------------------------ the grouped 习题 row (2026-12-13) -- */
{
  if (PREVIEW_EXR === undefined) {
    ok('the c01 fixture parses its exercise address', false,
      storedSource.theorems.map(theorem => theorem.kind))
  } else {
    const harness = makeHarness({
      body: {
        book: 'book1',
        code: 'c01',
        cards: [{
          address: PREVIEW_EXR.id,
          blocks: [
            { type: 'exercise', title: '习题 1', text: '', link: PREVIEW_STEM },
            { type: 'guide-gap', text: '预览答疑' },
          ],
        }],
      },
    })
    const response = await preview(harness)
    ok('the live preview prints the collected group row linked to the unified 章节习题 page',
      response.statusCode === 200
      && response.text.includes('打开《章节习题 · 习题三》')
      && response.text.includes('data-pdfdesk-action="open-exercise"')
      && response.text.includes('data-pdfdesk-link="__textbook-exercises__~s-1.3"'),
      { status: response.statusCode, text: response.text?.includes('打开《章节习题 · 习题三》'), links: [...(response.text ?? '').matchAll(/data-pdfdesk-link="([^"]+)"/gu)].map(match => match[1]), json: response.json })
    ok('the preview keeps the reader\'s own note at the covered address',
      response.text.includes('预览答疑'), response.text?.slice(0, 900))
    ok('the preview index carries the exercise link row',
      (() => {
        const start = response.text.indexOf('<details class="pdfdesk-toc"')
        const end = start < 0 ? -1 : response.text.indexOf('</details>', start)
        const toc = start < 0 || end < 0 ? '' : response.text.slice(start, end)
        return toc.includes('data-pdfdesk-link="') && toc.includes('href="#"')
      })(), response.text?.slice(0, 700))
    ok('the preview renders no per-problem card for the covered address',
      (() => {
        const start = response.text.indexOf('<article class="pdfdesk-doc')
        const end = response.text.indexOf('</article>')
        const body = start < 0 || end < 0 ? '' : response.text.slice(start, end)
        return body !== ''
          && (body.match(/pdfdesk-co--exercise/gu) ?? []).length === 1
          && !body.includes('pdfdesk-co--solution')
      })(), response.text?.slice(0, 900))
  }
}

/* ---------------------------------------------- preview TOC follows cards -- */
{
  const theorem = storedSource.theorems[0]
  const harness = makeHarness({
    body: {
      book: 'book1',
      code: 'c01',
      cards: [{
        address: theorem.id,
        blocks: [{ type: 'guide-card', fields: { condition: '预览定理条件' } }],
      }],
    },
  })
  const response = await preview(harness)
  const tocStart = response.text.indexOf('<details class="pdfdesk-toc"')
  const tocEnd = tocStart < 0 ? -1 : response.text.indexOf('</details>', tocStart)
  const toc = tocStart < 0 || tocEnd < 0 ? '' : response.text.slice(tocStart, tocEnd)
  ok('the preview TOC lists a reference card once it arrives',
    response.statusCode === 200 && toc.includes('定理 1.1')
    && toc.includes(`href="#addr-${theorem.id}"`), { toc, body: response.text?.slice(0, 600) ?? response.json })
  ok('the preview TOC and the card anchor name the same target',
    toc.includes(`href="#addr-${theorem.id}"`)
    && response.text.includes(`id="addr-${theorem.id}"`))
  ok('the preview TOC nests the card under its section',
    toc.indexOf('§1.1 集合') < toc.indexOf('定理 1.1') && toc.includes('pdfdesk-toc-list'),
    toc)
}

/* ----------------------------------------- an absent source is built in memory -- */
{
  const harness = makeHarness({ body: { book: 'book1', code: 'c03', cards: VALID_CARDS } })
  const response = await preview(harness)
  ok('a chapter with text but no P4b record still previews',
    response.statusCode === 200 && response.text.includes('条件甲'), {
      status: response.statusCode,
      body: response.text?.slice(0, 200) ?? response.json,
    })
  ok('the in-memory source build writes no source record',
    await readFile(sourceFile(library, 'book1', 'c03'), 'utf8').catch(() => null) === null)
  ok('the preview writes no notebook for an unparsed chapter',
    await readFile(notebookFile(library, 'book1', 'c03'), 'utf8').catch(() => null) === null)
}

/* ------------------------------------ aliases and skipped cards -- */
{
  const aliasHarness = makeHarness({
    body: {
      book: 'book1',
      code: 'c01',
      cards: [{
        address: 'proof-thm-1.1',
        blocks: [{ type: 'guide-gap', text: '别名证明预览' }],
      }],
    },
  })
  const alias = await preview(aliasHarness)
  ok('an abridged proof address previews its canonical card with 200',
    alias.statusCode === 200 && alias.text !== undefined
    && alias.text.includes('别名证明预览'), {
      status: alias.statusCode,
      body: alias.text?.slice(0, 400) ?? alias.json,
    })
  ok('the aliased card is not rendered as an unknown address',
    alias.text.includes('证明（定理 1.1）') || alias.text.includes('定理 1.1'), alias.text.slice(0, 800))
  ok('the alias preview anchors the canonical address',
    alias.text.includes(`id="addr-${proofA}"`), { proofA, body: alias.text.slice(0, 1200) })

  const mixedHarness = makeHarness({
    body: {
      book: 'book1',
      code: 'c01',
      cards: [
        { address: 'proof-thm-1.1', blocks: [{ type: 'guide-gap', text: '保留的别名卡' }] },
        { address: 's-9.9', blocks: [{ type: 'guide-gap', text: '跨章的坏卡' }] },
      ],
    },
  })
  const mixed = await preview(mixedHarness)
  ok('a mixed batch skips the unknown card and previews the alias',
    mixed.statusCode === 200 && mixed.text.includes('保留的别名卡')
    && !mixed.text.includes('跨章的坏卡') && !mixed.text.includes('本章还没有笔记卡片'), {
      status: mixed.statusCode,
      body: mixed.text?.slice(0, 400) ?? mixed.json,
    })

  const allUnknownHarness = makeHarness({
    body: {
      book: 'book1',
      code: 'c01',
      cards: [
        { address: 's-9.9', blocks: [{ type: 'guide-gap', text: '跨章一' }] },
        { address: 'thm-9.9', blocks: [{ type: 'guide-gap', text: '跨章二' }] },
      ],
    },
  })
  const allUnknown = await preview(allUnknownHarness)
  // 2026-12-13: an all-unknown batch is no longer the fixed empty state — the
  // preview shows the chapter's skeleton, which is what the page opens with.
  ok('a batch where every card is unknown renders the skeleton preview with 200',
    allUnknown.statusCode === 200 && allUnknown.text.includes('待写'), {
      status: allUnknown.statusCode,
      body: allUnknown.text?.slice(0, 300) ?? allUnknown.json,
    })
  ok('the all-unknown skeleton preview anchors every 条目', allUnknown.text.includes('id="addr-thm-'))
  ok('the all-unknown skeleton preview lists the chapter and its 条目',
    allUnknown.text.includes('<details class="pdfdesk-toc"')
    && allUnknown.text.includes('§1.1 集合') && allUnknown.text.includes('定理 1.1'))
}

/* -------------------------------------------------------- bad input -- */
{
  const harness = makeHarness()
  const badType = await preview(harness, 'POST', {
    book: 'book1',
    code: 'c01',
    cards: [{ address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: 'x' } }] }],
  })
  ok('a qa block is refused by the N2 contract with 400 bad-cards',
    badType.statusCode === 400 && badType.json.error.code === 'bad-cards', badType.json)

  const notArray = await preview(harness, 'POST', { book: 'book1', code: 'c01', cards: {} })
  ok('non-array cards is a 400 bad-cards with a JSON error',
    notArray.statusCode === 400 && notArray.json.error.code === 'bad-cards', notArray.json)

  const badBook = await preview(harness, 'POST', { book: '../book1', code: 'c01', cards: [] })
  ok('an invalid book is a 400 invalid-book',
    badBook.statusCode === 400 && badBook.json.error.code === 'invalid-book', badBook.json)

  const unknownChapter = await preview(harness, 'POST', { book: 'book1', code: 'c99', cards: [] })
  ok('an unknown chapter is a 404 unknown-chapter',
    unknownChapter.statusCode === 404 && unknownChapter.json.error.code === 'unknown-chapter', unknownChapter.json)

  const empty = await preview(harness, 'POST', { book: 'book1', code: 'c01', cards: [] })
  ok('an empty card list renders the chapter skeleton',
    empty.statusCode === 200 && empty.text.includes('待写')
    && empty.text.includes('<details class="pdfdesk-toc"'), {
      status: empty.statusCode,
      body: empty.text?.slice(0, 200) ?? empty.json,
    })
}

/* -------------------------------------------------- missing source -- */
{
  const noSource = makeHarness({ body: { book: 'book1', code: 'c04', cards: VALID_CARDS } })
  const response = await preview(noSource)
  ok('a chapter with neither text nor OCR is a 409 no-source',
    response.statusCode === 409 && response.json.error.code === 'no-source', response.json)

  const noOcr = makeHarness({ body: { book: 'book1', code: 'c02', cards: VALID_CARDS } })
  const scan = await preview(noOcr)
  ok('a scanned chapter without usable OCR is a 409 no-ocr',
    scan.statusCode === 409 && scan.json.error.code === 'no-ocr', scan.json)

  const noText = makeHarness({ body: { book: 'book1', code: 'c05', cards: VALID_CARDS } })
  const empty = await preview(noText)
  ok('a chapter with no addressable section/theorem is a 409 no-text',
    empty.statusCode === 409 && empty.json.error.code === 'no-text', empty.json)
}

/* --------------------------------------------------- document limit -- */
{
  const harness = makeHarness({ contextOptions: { notePreviewMaxHtml: 200 } })
  const response = await preview(harness)
  ok('a rendered document over the configured ceiling is a 413 too-large',
    response.statusCode === 413 && response.json.error.code === 'too-large', response.json)
}

await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
