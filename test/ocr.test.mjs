/**
 * Chapter OCR (1.8.0): token parsing, sidecar identity, and the one-job-per-
 * chapter lifecycle. Plain Node, no Host and no network:
 *
 *   node test/ocr.test.mjs
 *
 * The API is replaced by a fake transport, so this freezes the request shape
 * (`purpose` + `file`), the sidecar the tools read back, and every failure the
 * browser has to show (no credential, no balance, cancel, too thick a chapter).
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

import {
  auditOcrEmptyPages,
  createOcrService,
  formatOcrMarkdown,
  loadOcr,
  loadOcrDurable,
  ocrPaths,
  parseOcrPage,
  requestOcr,
  toOcrSidecar,
  writeOcr,
  OCR_API_URL,
  OCR_ENGINE,
  OCR_MAX_PAGES,
  OCR_MAX_WHOLE_PAGES,
  OCR_RETRY_DPI,
  ocrSliceArgs,
} from '../src/host/ocr.js'
import { createTextTools, findInPages } from '../src/host/text-tool.js'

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

/* ------------------------------------------------------------ token parsing -- */

const REF = '<｜ref｜>Lemma 2<｜/ref｜><｜box｜>[[52, 40, 948, 96]]<｜/box｜>'
const ASCII = '<|ref|>Wilson<|/ref|>'
const parsed = parseOcrPage(`前一行\n${REF}\n中间 ${ASCII}\n后一行`)
ok('ref/box tokens are stripped from the readable text',
  !parsed.text.includes('ref｜') && !parsed.text.includes('<|ref|>') && parsed.text.includes('Lemma 2') && parsed.text.includes('Wilson'),
  parsed.text)
ok('a token with a box keeps its normalised bbox',
  parsed.blocks.length === 2 && parsed.blocks[0].bbox.join(',') === '52,40,948,96',
  parsed.blocks)
ok('a token without a box has no geometry', parsed.blocks[1].bbox === null, parsed.blocks[1])
ok('empty ref labels are dropped', parseOcrPage('<|ref|>  <|/ref|>').blocks.length === 0)
const realRich = parseOcrPage([
  '<｜ref｜>text<｜/ref｜><｜box｜>[[94,73,985,212]]<｜/box｜> 第一段正文',
  '<｜ref｜>image<｜/ref｜><｜box｜>[[97,383,984,475]]<｜/box｜>',
  '<｜ref｜>image_caption<｜/ref｜><｜box｜>[[186,496,256,511]]<｜/box｜> <center>图 105</center>',
  '<｜ref｜>equation<｜/ref｜><｜box｜>[[317,739,768,785]]<｜/box｜> $$x+y=z$$',
].join('\n'))
ok('real rich-layout kind tokens become block kinds, not OCR text',
  realRich.blocks.map(block => block.kind).join(',') === 'text,image,image_caption,equation'
  && realRich.blocks[0].text === '第一段正文' && realRich.blocks[1].text === ''
  && realRich.blocks[2].text === '图 105' && realRich.blocks[3].text === '$$x+y=z$$', realRich)
ok('the readable text excludes rich block kinds and image blocks',
  !/^text$/mu.test(realRich.text) && !realRich.text.includes('image_caption') && !realRich.text.includes('image')
  && realRich.text.includes('第一段正文') && realRich.text.includes('图 105') && realRich.text.includes('$$x+y=z$$')
  && realRich.blocks[3].bbox.join(',') === '317,739,768,785', realRich.text)

const sidecar = toOcrSidecar({
  id: 'ocr-1',
  page_count: 2,
  pages: [
    { index: 0, text: '第一页正文', finish_reason: 'stop' },
    { index: 1, text: '第二页', finish_reason: 'length' },
  ],
  usage: { input_tokens: 10, output_tokens: 5 },
}, { size: 100, mtimeMs: 200, pages: 2 }, { mode: 'text_recognition', expectedPages: 2, elapsedMs: 1200 })

ok('pages are numbered from 1 in body order', sidecar.pages.map(page => page.n).join(',') === '1,2', sidecar.pages)
ok('a truncated page lands in needsReview', sidecar.quality.needsReview.join(',') === '2', sidecar.quality)
ok('coverage counts pages with text', sidecar.quality.coverage === 1, sidecar.quality)
ok('billing follows the page count at ¥1.5/1000', sidecar.cost.cny === 0.003, sidecar.cost)
ok('the sidecar records its engine', sidecar.engine.id === OCR_ENGINE && sidecar.version === 1, sidecar.engine)
ok('the markdown view uses the page headings the tools split on',
  formatOcrMarkdown(sidecar).split('\n').filter(line => line.startsWith('## 第 ')).length === 2,
  formatOcrMarkdown(sidecar))

/* --------------------------------------------------------------- sidecar IO -- */

const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-'))
const paths = ocrPaths(libraryDir, 'book', 'c01')
ok('the sidecar sits beside text.md in the chapter cache',
  paths.json.endsWith(join('.pdfdesk', 'cache', 'book', 'c01', 'ocr.json')) && paths.markdown.endsWith('ocr.md'),
  paths)
ok('a chapter without a sidecar reads as null', (await loadOcr(libraryDir, 'book', 'c01', { size: 100, mtimeMs: 200 })) === null)

await writeOcr(paths, sidecar, formatOcrMarkdown(sidecar))
const loaded = await loadOcr(libraryDir, 'book', 'c01', { size: 100, mtimeMs: 200 })
ok('a matching sidecar loads', loaded !== null && loaded.sidecar.pages.length === 2, loaded)
ok('a re-imported PDF (different mtime) reads as stale', (await loadOcr(libraryDir, 'book', 'c01', { size: 100, mtimeMs: 201 })) === null)
ok('the markdown view is what the tools parse', loaded.markdown.includes('## 第 2 页') && loaded.markdown.includes('第二页'), loaded.markdown)

await writeFile(paths.json, '{ not json', 'utf8')
ok('a corrupt sidecar reads as null instead of throwing', (await loadOcr(libraryDir, 'book', 'c01', null)) === null)

/* ------------------------------------------------------------------ requests -- */

const pdfFile = join(libraryDir, 'chapter.pdf')
await writeFile(pdfFile, Buffer.from('%PDF-1.4 test', 'utf8'))
let seen = null
const echo = async (url, init) => {
  seen = { url, init }
  return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'ocr-2', page_count: 1, pages: [{ index: 0, text: 'x' }] }) }
}
await requestOcr({ source: pdfFile, headers: { authorization: 'Bearer test' }, mode: 'text_recognition', fetchImpl: echo })
ok('the endpoint is the documented one', seen.url === OCR_API_URL, seen.url)
ok('the request is multipart with purpose and file',
  seen.init.body instanceof FormData
    && seen.init.body.get('purpose') === 'text_recognition'
    && seen.init.body.get('file') instanceof Blob,
  seen.init.body)
ok('the credential header is passed through', seen.init.headers.authorization === 'Bearer test', seen.init.headers)

/* --------------------------------------------------------------------- jobs -- */

const identity = { size: 100, mtimeMs: 300, pages: 2 }
const created = []
const factory = transport => createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  fetchImpl: transport,
})

const goodBody = JSON.stringify({
  id: 'ocr-3',
  page_count: 2,
  pages: [
    { index: 0, text: '第一页', finish_reason: 'stop' },
    { index: 1, text: '第二页', finish_reason: 'stop' },
  ],
  usage: { input_tokens: 1, output_tokens: 2 },
})
const transport = async () => ({ ok: true, status: 200, text: async () => goodBody })
const service = factory(transport)
created.push(service)

const first = await service.start({
  libraryDir, book: 'book2', code: 'c01', source: pdfFile, pdf: identity, pages: 2,
})
ok('a start returns the running job immediately', first.state === 'running' && first.total === 2, first)
ok('a second start while running is the same job', (await service.start({
  libraryDir, book: 'book2', code: 'c01', source: pdfFile, pdf: identity, pages: 2,
})).state === 'running')

await new Promise(resolve => setTimeout(resolve, 80))
const done = service.status('book2', 'c01')
ok('the job finishes with the sidecar written', done.state === 'done' && done.done === 2, done)
ok('the finished job reports its cost', done.cny === 0.003, done)
ok('the sidecar is readable afterwards', (await loadOcr(libraryDir, 'book2', 'c01', identity)) !== null)

const cached = await service.start({
  libraryDir, book: 'book2', code: 'c01', source: pdfFile, pdf: identity, pages: 2,
})
ok('starting an already recognised chapter is free and cached', cached.state === 'done' && cached.cached === true, cached)

const noCredential = createOcrService({ authorize: async () => null, fetchImpl: transport })
created.push(noCredential)
await noCredential.start({ libraryDir, book: 'book3', code: 'c01', source: pdfFile, pdf: identity, pages: 2 })
await new Promise(resolve => setTimeout(resolve, 40))
const missing = noCredential.status('book3', 'c01')
ok('no credential is a readable error, not a crash',
  missing.state === 'error' && missing.error.includes('没有连接 DeepSeek'), missing)

const noBalance = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  fetchImpl: async () => ({ ok: false, status: 402, text: async () => JSON.stringify({ error: { message: 'Insufficient balance' } }) }),
})
created.push(noBalance)
await noBalance.start({ libraryDir, book: 'book4', code: 'c01', source: pdfFile, pdf: identity, pages: 2 })
await new Promise(resolve => setTimeout(resolve, 40))
const poor = noBalance.status('book4', 'c01')
ok('402 becomes "余额不足"', poor.state === 'error' && poor.error.includes('余额不足'), poor)

const slow = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  fetchImpl: (url, init) => new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    // A cancel that lands before the upload started still has to settle: a real
    // fetch rejects at once for an already-aborted signal.
    if (init.signal.aborted) {
      onAbort()
      return
    }
    init.signal.addEventListener('abort', onAbort, { once: true })
  }),
})
created.push(slow)
await slow.start({ libraryDir, book: 'book5', code: 'c01', source: pdfFile, pdf: identity, pages: 2 })
const cancelled = slow.cancel('book5', 'c01')
await new Promise(resolve => setTimeout(resolve, 40))
const after = slow.status('book5', 'c01')
ok('cancel answers immediately', cancelled.state === 'running', cancelled)
ok('a cancelled job settles as cancelled', after.state === 'cancelled', after)

const thick = factory(transport)
created.push(thick)
let refusal = null
try {
  await thick.start({ libraryDir, book: 'book6', code: 'c01', source: pdfFile, pdf: identity, pages: OCR_MAX_PAGES + 1 })
} catch (error) {
  refusal = error
}
ok('a chapter over the page cap is refused before upload',
  refusal !== null && refusal.code === 'too-many-pages' && refusal.message.includes('这一章'), refusal?.message)

let wholeRefusal = null
try {
  await thick.start({ libraryDir, book: 'book6', code: 'c02', source: pdfFile, pdf: identity, pages: OCR_MAX_WHOLE_PAGES + 1, whole: true })
} catch (error) {
  wholeRefusal = error
}
ok('a whole book over its lower cap is refused with the split advice',
  wholeRefusal !== null && wholeRefusal.code === 'too-many-pages' && wholeRefusal.message.includes('整本'),
  wholeRefusal?.message)

const wholeOk = await factory(transport).start({
  libraryDir, book: 'book7', code: 'c00', source: pdfFile, pdf: identity, pages: OCR_MAX_WHOLE_PAGES, whole: true,
})
ok('a whole book at the cap is still allowed', wholeOk.state === 'running', wholeOk)

/* ------------------------------------------------------------ slice argv -- */

// `pdf_range.py` documents `<in> <out> <from> <to>`; the service callback is
// `(source, from, to, out)`. Passing the callback order straight through made
// the tool read the output path as a page number ("invalid literal for int()").
const sliceArgs = ocrSliceArgs('chapter.pdf', 11, 20, 'slice.pdf')
ok('the slice tool gets <in> <out> <from> <to>, not the callback order',
  sliceArgs.join('|') === 'chapter.pdf|slice.pdf|11|20', sliceArgs)

/* ------------------------------------------------------------- batching -- */

let batchCalls = 0
const batchService = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  slice: async (source, from, to, out) => {
    await writeFile(out, Buffer.from(`%PDF slice ${from}-${to}`, 'utf8'))
  },
  fetchImpl: async () => {
    batchCalls += 1
    // 25 pages in batches of 10: 10, 10, 5 — the merged sidecar must still be
    // pages 1..25 in order.
    const count = batchCalls === 3 ? 5 : 10
    const pages = Array.from({ length: count }, (item, index) => ({
      index,
      text: `第 ${index + 1} 行`,
      finish_reason: 'stop',
    }))
    return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'ocr-batch', page_count: count, pages, usage: { input_tokens: 1, output_tokens: 1 } }) }
  },
})
await batchService.start({
  libraryDir, book: 'book8', code: 'c01', source: pdfFile,
  pdf: { size: 100, mtimeMs: 500, pages: 25 }, pages: 25,
})
await new Promise(resolve => setTimeout(resolve, 120))
const batched = batchService.status('book8', 'c01')
ok('a 25-page chapter is recognised in three requests', batchCalls === 3 && batched.state === 'done', { calls: batchCalls, batched })
const batchedSidecar = await loadOcr(libraryDir, 'book8', 'c01', { size: 100, mtimeMs: 500 })
ok('the merged sidecar keeps every page in order',
  batchedSidecar !== null
    && batchedSidecar.sidecar.pages.length === 25
    && batchedSidecar.sidecar.pages.every((page, index) => page.n === index + 1)
    && batchedSidecar.sidecar.job.requests === 3,
  batchedSidecar?.sidecar.job)

// A broken slicer must read as one sentence, not a Python traceback.
const sliceFails = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  slice: async () => {
    throw new Error("Traceback (most recent call last):\n  File \"pdf_range.py\", line 18, in main\nValueError: invalid literal for int() with base 10: 'slice.pdf'")
  },
  fetchImpl: async () => { throw new Error('must not upload when the slice failed') },
})
await sliceFails.start({
  libraryDir, book: 'book9', code: 'c01', source: pdfFile,
  pdf: { size: 100, mtimeMs: 600, pages: 25 }, pages: 25,
})
await new Promise(resolve => setTimeout(resolve, 80))
const sliceFailure = sliceFails.status('book9', 'c01')
ok('a failed slice reports the last line, not a traceback',
  sliceFailure.state === 'error'
    && sliceFailure.error.includes('按页切分失败')
    && sliceFailure.error.includes('ValueError')
    && !sliceFailure.error.includes('Traceback'),
  sliceFailure)

/* ------------------------------------------------------------ text tools read -- */

const { stat } = await import('node:fs/promises')
const realInfo = await stat(pdfFile)
const toolIdentity = { size: realInfo.size, mtimeMs: Math.round(realInfo.mtimeMs), pages: 2 }
const toolSidecar = toOcrSidecar({
  id: 'ocr-tool',
  page_count: 2,
  pages: [
    { index: 0, text: '第 1 页的 OCR 文本，含有 PGL 这个记号', finish_reason: 'stop' },
    { index: 1, text: '第 2 页的 OCR 文本', finish_reason: 'stop' },
  ],
}, toolIdentity, { mode: 'text_recognition', expectedPages: 2, elapsedMs: 100 })
const toolPaths = ocrPaths(libraryDir, 'tool', 'c01')
await writeOcr(toolPaths, toolSidecar, formatOcrMarkdown(toolSidecar))

/**
 * The two tools over one stubbed locator; `run` is the native extractor.
 */
function toolsFor(book, run) {
  return createTextTools({
    config: { toolsDir: join(libraryDir, 'tools') },
    libraries: { active: async () => ({ libraryDir }) },
    pending: { get: async () => null },
    titleOf: async () => '',
    run,
    chapters: {
      chapterCached: async () => ({ book, code: 'c01' }),
      chapterFile: async () => ({
        ok: true,
        path: pdfFile,
        library: { libraryDir },
        book: { id: book },
        chapter: { code: 'c01' },
      }),
    },
  })
}

const nativeNever = async () => {
  throw new Error('native extraction must not run when OCR exists')
}
const ocrTools = toolsFor('tool', nativeNever)
const textResult = await ocrTools.text.execute({ pages: [1] }, { agent: { id: 's1' } })
ok('pdf_text returns the OCR text when a sidecar exists',
  textResult.text.includes('PGL') && textResult.pages.join(',') === '1', textResult.text)
ok('pdf_text tells the model the words came from OCR, not a native layer',
  textResult.source === 'ocr', textResult.source)
const findResult = await ocrTools.find.execute({ query: 'pgl' }, { agent: { id: 's1' } })
ok('pdf_find searches the OCR text (case-insensitive)',
  findResult.hits.length === 1 && findResult.hits[0].page === 1, findResult.hits)
ok('pdf_find reports the same OCR provenance', findResult.source === 'ocr', findResult.source)

const stalePaths = ocrPaths(libraryDir, 'stale', 'c01')
const staleSidecar = toOcrSidecar({
  id: 'ocr-stale',
  page_count: 2,
  pages: [{ index: 0, text: '旧文件第 1 页' }, { index: 1, text: '旧文件第 2 页' }],
}, { ...toolIdentity, mtimeMs: toolIdentity.mtimeMs + 1 }, { mode: 'text_recognition', expectedPages: 2, elapsedMs: 100 })
await writeOcr(stalePaths, staleSidecar, formatOcrMarkdown(staleSidecar))
const noTextTools = toolsFor('stale', async () => JSON.stringify({ pages: [], chars: 0, pageCount: 0 }))
let fallback = null
try {
  await noTextTools.text.execute({ pages: [1] }, { agent: { id: 's1' } })
} catch (error) {
  fallback = error
}
ok('a sidecar for another PDF is ignored and the native path decides',
  fallback !== null && /没有文字层/u.test(fallback.message), fallback?.message)


/* --------------------------------------------------------- hit dedupe -- */

const pages = new Map([
  [1, '第一段 伽罗瓦 讲了一次，伽罗瓦 又出现一次，伽罗瓦 还是这句。\n\n第二段 换了个地方说 伽罗瓦。'],
  [2, '没有这个词。'],
])
const deduped = findInPages(pages, '伽罗瓦', 10)
ok('pdf_find returns one hit per paragraph, not one per repeat',
  deduped.length === 2 && deduped[0].page === 1 && deduped[1].page === 1, deduped)
const limited = findInPages(pages, '伽罗瓦', 1)
ok('the limit still caps the result', limited.length === 1, limited)

/* -------------------------------------------- per-page repair (2026-12-13) -- */
// The reported case: a scan whose OCR came back complete except one page the
// model truncated. A patch re-recognises exactly that page: every other page
// stays byte-identical (it was already paid for), `needsReview` is recomputed
// from the merged pages, and the bill covers the one page actually sent.
{
  const repairIdentity = { size: 777, mtimeMs: 888, pages: 3 }
  const repairPaths = ocrPaths(libraryDir, 'repair', 'c01')
  const original = toOcrSidecar({
    id: 'ocr-orig',
    page_count: 3,
    pages: [
      { index: 0, text: '第一页原文' },
      { index: 1, text: '第二页原文' },
      { index: 2, text: '第三页被截断', finish_reason: 'length' },
    ],
  }, repairIdentity, { mode: 'text_recognition', expectedPages: 3, elapsedMs: 500, requests: 1 })
  await writeOcr(repairPaths, original, formatOcrMarkdown(original))
  const sliced = []
  const repairService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer test' }),
    slice: async (source, from, to, out) => {
      sliced.push([from, to])
      await writeFile(out, Buffer.from(`%PDF-1.4 slice ${from}-${to}`, 'utf8'))
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        id: 'ocr-patch',
        page_count: 1,
        pages: [{ index: 0, text: '第三页这次完整了', finish_reason: 'stop' }],
        usage: { input_tokens: 3, output_tokens: 4 },
      }),
    }),
  })
  const started = await repairService.start({
    libraryDir, book: 'repair', code: 'c01', source: pdfFile, pdf: repairIdentity, pages: 3,
    onlyPages: [3],
  })
  ok('a patch starts as its own job scoped to the pages it names',
    started.state === 'running' && started.total === 1, started)
  await new Promise(resolve => setTimeout(resolve, 80))
  const patched = await loadOcr(libraryDir, 'repair', 'c01', repairIdentity)
  ok('only the named page was sent, as a page slice',
    sliced.length === 1 && sliced[0].join('-') === '3-3', sliced)
  ok('the patch keeps every other page exactly as it was',
    patched !== null && patched.sidecar.pages.length === 3
    && patched.sidecar.pages[0].text === '第一页原文'
    && patched.sidecar.pages[1].text === '第二页原文', patched?.sidecar.pages)
  ok('the patched page carries the new recognition',
    patched?.sidecar.pages[2].text === '第三页这次完整了'
    && patched.sidecar.pages[2].finish === 'stop', patched?.sidecar.pages[2])
  ok('needsReview is recomputed from the merged pages',
    JSON.stringify(patched?.sidecar.quality.needsReview) === '[]', patched?.sidecar.quality)
  ok('coverage is measured against the chapter, not the patch',
    patched?.sidecar.quality.coverage === 1, patched?.sidecar.quality)
  ok('the bill covers the one page actually recognised',
    patched?.sidecar.cost.pages === 1 && patched.sidecar.cost.cny === 0.0015, patched?.sidecar.cost)
  ok('the finished patch reports the pages it redid',
    repairService.status('repair', 'c01').state === 'done'
    && repairService.status('repair', 'c01').done === 1, repairService.status('repair', 'c01'))
  ok('a patch is never answered from the cache',
    (await repairService.start({
      libraryDir, book: 'repair', code: 'c01', source: pdfFile, pdf: repairIdentity, pages: 3,
      onlyPages: [1],
    })).cached !== true)
  // That patch is now in flight; the validation below must not be answered by
  // its running job instead of being evaluated.
  await new Promise(resolve => setTimeout(resolve, 80))

  let badPage = null
  try {
    await repairService.start({
      libraryDir, book: 'repair', code: 'c01', source: pdfFile, pdf: repairIdentity, pages: 3,
      onlyPages: [9],
    })
  } catch (error) {
    badPage = error
  }
  ok('a page outside the chapter is refused, not sliced',
    badPage !== null && badPage.code === 'bad-pages', badPage?.code)
  let emptyPages = null
  try {
    await repairService.start({
      libraryDir, book: 'repair', code: 'c01', source: pdfFile, pdf: repairIdentity, pages: 3,
      onlyPages: [],
    })
  } catch (error) {
    emptyPages = error
  }
  ok('an empty page list is a mistake, not "everything"',
    emptyPages !== null && emptyPages.code === 'bad-pages', emptyPages?.code)
  let noBase = null
  try {
    await repairService.start({
      libraryDir, book: 'no-sidecar', code: 'c01', source: pdfFile, pdf: repairIdentity, pages: 3,
      onlyPages: [1],
    })
  } catch (error) {
    noBase = error
  }
  ok('patching a chapter with no sidecar refuses instead of running the chapter',
    noBase !== null && noBase.code === 'no-sidecar', noBase?.code)
}

/* --------------------------------- truncated-page image retry (2026-12-14) -- */
// The reported case (c18 p38): sending the page's PDF slice again returned
// finish_reason 'length' again — the recogniser loops over a figure's axis
// labels until the token cap — so the sidecar kept flagging the page and the
// note page (gated on an empty needsReview) looked unchanged. A page still
// truncated after the PDF attempt is retried as a rendered image; the bill
// names every page actually sent, the retry included.
{
  const retryIdentity = { size: 991, mtimeMs: 992, pages: 3 }
  const retryPaths = ocrPaths(libraryDir, 'retry', 'c01')
  const original = toOcrSidecar({
    id: 'ocr-orig-2',
    page_count: 3,
    pages: [
      { index: 0, text: '第一页原文' },
      { index: 1, text: '第二页原文' },
      { index: 2, text: '第三页被截断', finish_reason: 'length' },
    ],
  }, retryIdentity, { mode: 'text_recognition', expectedPages: 3, elapsedMs: 100 })
  await writeOcr(retryPaths, original, formatOcrMarkdown(original))
  const uploads = []
  const imageTypes = []
  const rasterCalls = []
  const retryService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer test' }),
    slice: async (source, from, to, out) => {
      await writeFile(out, Buffer.from(`%PDF-1.4 slice ${from}-${to}`, 'utf8'))
    },
    raster: async (pdf, outDir, dpi) => {
      rasterCalls.push({ pdf, outDir, dpi })
      await mkdir(outDir, { recursive: true })
      await writeFile(join(outDir, 'p0001.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
    },
    fetchImpl: async (url, init) => {
      const file = init.body.get('file')
      uploads.push(file.name)
      const isImage = file.name.endsWith('.png')
      if (isImage) imageTypes.push(file.type)
      const page = isImage
        ? { index: 0, text: '第三页这次完整了', finish_reason: 'stop' }
        : { index: 0, text: '第三页还是循环', finish_reason: 'length' }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: `ocr-${file.name}`, page_count: 1, pages: [page], usage: { input_tokens: 3, output_tokens: 4 } }),
      }
    },
  })
  await retryService.start({
    libraryDir, book: 'retry', code: 'c01', source: pdfFile, pdf: retryIdentity, pages: 3,
    onlyPages: [3],
  })
  await new Promise(resolve => setTimeout(resolve, 120))
  const patched = await loadOcr(libraryDir, 'retry', 'c01', retryIdentity)
  ok('a page still truncated after its PDF slice is retried as a rendered image',
    uploads.length === 2 && uploads[0] === 'p3-3.pdf' && uploads[1] === 'p0001.png'
      && rasterCalls.length === 1 && rasterCalls[0].dpi === OCR_RETRY_DPI
      && imageTypes.length === 1 && imageTypes[0] === 'image/png',
    { uploads, imageTypes, rasterCalls })
  ok('the image retry replaces the truncated page and empties needsReview',
    patched?.sidecar.pages[2].text === '第三页这次完整了'
      && patched.sidecar.pages[2].finish === 'stop'
      && patched.sidecar.pages[2].n === 3
      && JSON.stringify(patched.sidecar.quality.needsReview) === '[]'
      && patched.sidecar.quality.coverage === 1,
    patched?.sidecar.quality)
  ok('the pages the retry did not touch stay byte-identical',
    patched?.sidecar.pages[0].text === '第一页原文'
      && patched.sidecar.pages[1].text === '第二页原文'
      && patched.sidecar.pages.length === 3,
    patched?.sidecar.pages)
  ok('the bill counts the truncated attempt and its image retry',
    patched?.sidecar.cost.pages === 2 && patched.sidecar.cost.cny === 0.003,
    patched?.sidecar.cost)
  ok('the finished retry reports both requests and the merged job state',
    patched?.sidecar.job.requests === 2
      && retryService.status('retry', 'c01').state === 'done'
      && retryService.status('retry', 'c01').cny === 0.003,
    retryService.status('retry', 'c01'))
}

{
  // Control: a patch whose PDF attempt already came back `stop` must not
  // render or upload anything extra.
  const cleanIdentity = { size: 993, mtimeMs: 994, pages: 3 }
  const cleanPaths = ocrPaths(libraryDir, 'retry-clean', 'c01')
  const original = toOcrSidecar({
    id: 'ocr-orig-3',
    page_count: 3,
    pages: [
      { index: 0, text: '第一页原文' },
      { index: 1, text: '第二页原文' },
      { index: 2, text: '第三页被截断', finish_reason: 'length' },
    ],
  }, cleanIdentity, { mode: 'text_recognition', expectedPages: 3, elapsedMs: 100 })
  await writeOcr(cleanPaths, original, formatOcrMarkdown(original))
  let cleanUploads = 0
  let cleanRasters = 0
  const cleanService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer test' }),
    slice: async (source, from, to, out) => {
      await writeFile(out, Buffer.from(`%PDF-1.4 slice ${from}-${to}`, 'utf8'))
    },
    raster: async () => { cleanRasters += 1 },
    fetchImpl: async () => {
      cleanUploads += 1
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: 'ocr-clean', page_count: 1,
          pages: [{ index: 0, text: '第三页一次就完整了', finish_reason: 'stop' }],
        }),
      }
    },
  })
  await cleanService.start({
    libraryDir, book: 'retry-clean', code: 'c01', source: pdfFile, pdf: cleanIdentity, pages: 3,
    onlyPages: [3],
  })
  await new Promise(resolve => setTimeout(resolve, 80))
  const cleanSidecar = await loadOcr(libraryDir, 'retry-clean', 'c01', cleanIdentity)
  ok('a page that stops on the PDF attempt pays for one page and renders nothing',
    cleanUploads === 1 && cleanRasters === 0
      && cleanSidecar?.sidecar.pages[2].text === '第三页一次就完整了'
      && cleanSidecar.sidecar.cost.pages === 1,
    { cleanUploads, cleanRasters, cost: cleanSidecar?.sidecar.cost })
}

{
  // 2026-12-14: a patch that still comes back `length` after the image retry did
  // not do its job. The sidecar is written, but the job must be an error naming
  // the page — the browser shows that line instead of a silent refresh.
  const stuckIdentity = { size: 995, mtimeMs: 996, pages: 3 }
  const stuckPaths = ocrPaths(libraryDir, 'retry-stuck', 'c01')
  const original = toOcrSidecar({
    id: 'ocr-orig-4',
    page_count: 3,
    pages: [
      { index: 0, text: '第一页原文' },
      { index: 1, text: '第二页原文' },
      { index: 2, text: '第三页被截断', finish_reason: 'length' },
    ],
  }, stuckIdentity, { mode: 'text_recognition', expectedPages: 3, elapsedMs: 100 })
  await writeOcr(stuckPaths, original, formatOcrMarkdown(original))
  const stuckService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer test' }),
    slice: async (source, from, to, out) => {
      await writeFile(out, Buffer.from(`%PDF-1.4 slice ${from}-${to}`, 'utf8'))
    },
    raster: async (pdf, outDir) => {
      await mkdir(outDir, { recursive: true })
      await writeFile(join(outDir, 'p0001.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        id: 'ocr-stuck', page_count: 1,
        pages: [{ index: 0, text: '第三页还是截断', finish_reason: 'length' }],
      }),
    }),
  })
  await stuckService.start({
    libraryDir, book: 'retry-stuck', code: 'c01', source: pdfFile, pdf: stuckIdentity, pages: 3,
    onlyPages: [3],
  })
  await new Promise(resolve => setTimeout(resolve, 120))
  const stuck = stuckService.status('retry-stuck', 'c01')
  ok('a patch whose page is still truncated settles as an error naming the page',
    stuck.state === 'error' && stuck.error.includes('第 3 页') && stuck.error.includes('仍不完整')
      && stuck.cny === 0.003,
    stuck)
  const stuckSidecar = await loadOcr(libraryDir, 'retry-stuck', 'c01', stuckIdentity)
  ok('the still-incomplete patch still leaves its merged sidecar on disk, still flagged',
    stuckSidecar !== null && stuckSidecar.sidecar.pages.length === 3
      && stuckSidecar.sidecar.quality.needsReview.join(',') === '3'
      && stuckSidecar.sidecar.cost.pages === 2,
    stuckSidecar?.sidecar.quality)
}

/* ----------------------------------------- empty OCR pages with visible ink -- */

const auditSidecar = toOcrSidecar({
  id: 'ocr-audit', page_count: 3,
  pages: [
    { index: 0, text: '第一页正文', finish_reason: 'stop' },
    { index: 1, text: '', finish_reason: 'stop' },
    { index: 2, text: '', finish_reason: 'stop' },
  ],
}, { size: 100, mtimeMs: 700, pages: 3 }, { mode: 'text_recognition', expectedPages: 3, elapsedMs: 10 })
let inkCalls = 0
let inkSeen = []
const inkVault = {
  pageInk: async (_source, pages) => {
    inkCalls += 1
    inkSeen = pages.slice()
    return [2]
  },
}
const audited = await auditOcrEmptyPages(inkVault, 'audit-source-1.pdf', auditSidecar)
ok('an empty OCR page with visible ink is added to needsReview without changing coverage or text',
  audited !== auditSidecar && audited.quality.needsReview.join(',') === '2'
    && audited.quality.coverage === auditSidecar.quality.coverage
    && audited.pages[1].text === '' && auditSidecar.quality.needsReview.length === 0
    && inkCalls === 1 && inkSeen.join(',') === '2,3',
  { review: audited.quality.needsReview, calls: inkCalls, seen: inkSeen })
const auditedAgain = await auditOcrEmptyPages(inkVault, 'audit-source-1.pdf', auditSidecar)
ok('the visual audit result is cached for the same sidecar snapshot',
  inkCalls === 1 && auditedAgain.quality.needsReview.join(',') === '2', { calls: inkCalls })

const flaggedBefore = {
  ...auditSidecar,
  generatedAt: 1700000000001,
  quality: { ...auditSidecar.quality, needsReview: [3] },
}
let flaggedCalls = 0
let flaggedSeen = []
const auditedPartial = await auditOcrEmptyPages({
  pageInk: async (_source, pages) => {
    flaggedCalls += 1
    flaggedSeen = pages.slice()
    return [2]
  },
}, 'audit-source-2.pdf', flaggedBefore)
ok('already flagged pages are not re-measured and new inked empty pages merge into the sorted review list',
  flaggedCalls === 1 && flaggedSeen.join(',') === '2'
    && auditedPartial.quality.needsReview.join(',') === '2,3', { seen: flaggedSeen, quality: auditedPartial.quality })

const noBridge = await auditOcrEmptyPages({}, 'audit-source-3.pdf', auditSidecar)
ok('a vault without the ink bridge leaves the sidecar untouched', noBridge === auditSidecar)
const brokenBridge = await auditOcrEmptyPages({
  pageInk: async () => { throw new Error('python missing') },
}, 'audit-source-4.pdf', auditSidecar)
ok('a failed ink measurement leaves the sidecar untouched instead of breaking OCR reads',
  brokenBridge === auditSidecar)
let textOnlyCalls = 0
const textOnly = toOcrSidecar({
  id: 'ocr-text-only', page_count: 1,
  pages: [{ index: 0, text: '全文', finish_reason: 'stop' }],
}, { size: 100, mtimeMs: 701, pages: 1 }, { mode: 'text_recognition', expectedPages: 1, elapsedMs: 5 })
await auditOcrEmptyPages({ pageInk: async () => { textOnlyCalls += 1; return [] } }, 'audit-source-5.pdf', textOnly)
ok('a sidecar with no empty pages never spawns the visual check', textOnlyCalls === 0)

const durablePaths = ocrPaths(libraryDir, 'audit-book', 'c01')
const durableSidecar = {
  ...auditSidecar,
  pdf: { size: 100, mtimeMs: 700, pages: 3 },
  embedded: { format: 1, anchor: { bytes: 1, sha256: 'a'.repeat(64) } },
}
await writeOcr(durablePaths, durableSidecar, formatOcrMarkdown(durableSidecar))
const durableAudit = await loadOcrDurable({
  pageInk: async (_source, pages) => pages.includes(2) ? [2] : [],
}, libraryDir, 'audit-book', 'c01', 'audit-source-6.pdf', { size: 100, mtimeMs: 700, pages: 3 })
const durablePersisted = await loadOcr(libraryDir, 'audit-book', 'c01', { size: 100, mtimeMs: 700, pages: 3 })
ok('loadOcrDurable flags empty inked pages and persists the enriched cache for raw quality readers',
  durableAudit.existing !== null && durableAudit.existing.sidecar.quality.needsReview.join(',') === '2'
    && durablePersisted !== null && durablePersisted.sidecar.quality.needsReview.join(',') === '2',
  { audited: durableAudit.existing?.sidecar.quality, persisted: durablePersisted?.sidecar.quality })

/* ------------------------------------- real PyMuPDF ink check (skipped without Python) -- */

let python = null
for (const [command, args] of [['python', []], ['python3', []], ['py', ['-3']]]) {
  const probe = spawnSync(command, [...args, '-c', 'import fitz'], { encoding: 'utf8' })
  if (probe.status === 0) { python = [command, args]; break }
}
if (python === null) {
  console.log('SKIP  real PyMuPDF page ink check (no Python with fitz)')
} else {
  const inkPdf = join(libraryDir, 'ink-smoke.pdf')
  const make = spawnSync(python[0], [...python[1], '-c', [
    'import fitz, sys',
    'd = fitz.open()',
    'd.new_page()',
    'p = d.new_page()',
    'for i in range(20): p.insert_text((72, 72 + i * 20), "Visible ink line %d on this page" % i, fontsize=14)',
    'd.save(sys.argv[1])',
  ].join('\n'), inkPdf], { encoding: 'utf8' })
  const inkRun = make.status === 0 ? spawnSync(python[0], [...python[1], join(process.cwd(), 'tools', 'pdf_ocr_embed.py'), 'ink', inkPdf, '1,2'], { encoding: 'utf8' }) : make
  let inkOut = null
  try { inkOut = JSON.parse(inkRun.stdout) } catch { inkOut = null }
  ok('the real PyMuPDF ink check separates a blank page from a page with visible text',
    inkRun.status === 0 && inkOut !== null && inkOut.ok === true
      && inkOut.pages.length === 2 && inkOut.pages[0].ink === false && inkOut.pages[1].ink === true,
    { status: inkRun.status, stdout: String(inkRun.stdout).slice(0, 200), stderr: String(inkRun.stderr).slice(0, 200) })
}

await rm(libraryDir, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
