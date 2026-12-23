/**
 * Whole-book OCR: read-only plan, confirmed start, per-batch checkpoints,
 * resume after a failure / Host restart, cancel, optional prefixes and the
 * `/pdfdesk/chapter-ocr` book actions.
 *
 * Plain Node, no network and no real OCR/model: the OCR service is real, the
 * transport is a fake that returns deterministic pages, and every Python tool
 * is stubbed. Run with:
 *
 *   node test/book-ocr.test.mjs
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fail, sendJson } from '../src/host/http.js'
import { createBookOcrService } from '../src/host/book-ocr.js'
import { createOcrService, ocrPaths, writeOcr, OCR_ENGINE, OCR_PURPOSE_RICH } from '../src/host/ocr.js'
import { createOcrRoutes } from '../src/host/routes/ocr.js'

let checks = 0
let failures = 0

function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(body) {
      this.json = body === undefined ? undefined : JSON.parse(body)
      this.writableEnded = true
    },
  }
}

function codeOfPath(path) {
  return /(c\d{2,3})/u.exec(String(path))?.[1] ?? ''
}

/** Build a fresh library with four chapters and a matching fake toolchain. */
async function harness(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'pdfdesk-book-ocr-'))
  const libraryDir = join(root, '库')
  const fragmentDir = join(libraryDir, '分片')
  const dataDir = join(root, 'data')
  const bookId = 'book1'
  const chapterSpecs = [
    { code: 'c01', title: '第一章 扫描', pages: options.c01Pages ?? 12, native: false },
    { code: 'c02', title: '第二章 原生', pages: 3, native: true },
    { code: 'c03', title: '第三章 缺页', pages: 2, native: false, partial: true },
    { code: 'c04', title: '第四章 待复核', pages: 2, native: false, review: true },
  ]
  const chapterFiles = new Map()
  for (const spec of chapterSpecs) {
    const file = `${bookId}_${spec.code}_p1-${spec.pages}`
    const dir = join(fragmentDir, bookId)
    await mkdir(dir, { recursive: true })
    const path = join(dir, `${file}.pdf`)
    await writeFile(path, Buffer.from(`%PDF chapter ${spec.code} ${spec.pages}\n`, 'utf8'))
    chapterFiles.set(spec.code, { ...spec, file, path })
  }
  const library = {
    id: 'lib-test',
    name: '测试库',
    libraryDir,
    fragmentDir,
    artifactDir: join(libraryDir, '产物'),
    coverDir: join(libraryDir, '封面'),
    indexPath: join(libraryDir, '索引.json'),
  }
  const catalog = {
    books: [{
      id: bookId,
      dir: bookId,
      title: '整本 OCR 测试书',
      author: '',
      chapters: chapterSpecs.map(spec => {
        const file = `${bookId}_${spec.code}_p1-${spec.pages}`
        return { code: spec.code, title: spec.title, file, from: 1, to: spec.pages, kind: 'chapter' }
      }),
    }],
  }
  const toolsDir = join(root, 'tools')
  await mkdir(join(libraryDir, '.pdfdesk', 'cache', bookId), { recursive: true })

  // The pending/review sidecars belong to the exact PDF bytes on disk.
  for (const spec of chapterSpecs) {
    if (!spec.partial && !spec.review) continue
    const info = await stat(chapterFiles.get(spec.code).path)
    const pdf = { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages: spec.pages }
    const pages = []
    const first = spec.partial ? 1 : spec.pages
    for (let n = 1; n <= first; n += 1) {
      const truncated = spec.review === true && n === spec.pages
      pages.push({
        n,
        text: `${spec.code} 第 ${n} 页原 OCR`,
        blocks: [],
        finish: truncated ? 'length' : 'stop',
        chars: 10,
      })
    }
    const sidecar = {
      version: 1,
      engine: { id: OCR_ENGINE, mode: OCR_PURPOSE_RICH, api: 'v1/tools/ocr' },
      pdf,
      job: { id: 'seed', elapsedMs: 1, requests: 1, pagesPerRequest: pages.length, expectedPages: spec.pages },
      quality: {
        text: 'ocr',
        coverage: pages.length / spec.pages,
        needsReview: spec.partial ? [spec.pages] : [spec.pages],
      },
      pages,
      usage: null,
      cost: { pages: pages.length, cny: Number((pages.length * 0.0015).toFixed(6)) },
      generatedAt: Date.now(),
    }
    await writeOcr(ocrPaths(libraryDir, bookId, spec.code), sidecar, pages.map(page => `## 第 ${page.n} 页\n\n${page.text}`).join('\n\n'))
  }

  let requestLog = []
  let failure = null
  let uploads = 0
  const fetchImpl = async (url, init) => {
    uploads += 1
    const blob = init.body.get('file')
    const raw = await blob.text()
    let matched = /slice (c\d{2,3}) (\d+)-(\d+)/u.exec(raw)
    let code = ''
    let from = 1
    let to = 0
    if (matched !== null) {
      code = matched[1]
      from = Number(matched[2])
      to = Number(matched[3])
    } else {
      matched = /chapter (c\d{2,3}) (\d+)/u.exec(raw)
      code = matched?.[1] ?? ''
      from = 1
      to = Number(matched?.[2] ?? 0)
    }
    const entry = { code, from, to, upload: uploads }
    if (typeof failure === 'function' && failure(entry) === true) {
      entry.failed = true
      requestLog.push(entry)
      throw new Error('fake OCR transport failed')
    }
    requestLog.push(entry)
    const count = Math.max(0, to - from + 1)
    const pages = Array.from({ length: count }, (_, index) => ({
      index,
      text: `${code} 第 ${from + index} 页新 OCR 内容`,
      finish_reason: 'stop',
    }))
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        id: `ocr-${code}-${from}`,
        page_count: count,
        pages,
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }),
    }
  }
  const slice = async (source, from, to, out) => {
    await writeFile(out, `%PDF slice ${codeOfPath(source)} ${from}-${to}\n`, 'utf8')
  }
  const ocr = createOcrService({
    authorize: async () => ({ authorization: 'Bearer test' }),
    fetchImpl,
    slice,
  })
  const toolOutput = async (script, args) => {
    if (script.endsWith('pdf_text.py')) {
      const code = codeOfPath(args[0])
      const spec = chapterFiles.get(code)
      if (spec !== undefined && spec.native === true) {
        const text = '这是一段足够长的原生正文，用来让文字层质量检查判定为可用文字层。'
        return JSON.stringify({
          pages: Array.from({ length: spec.pages }, (_, index) => ({ page: index + 1, text })),
          chars: text.length * spec.pages,
          pageCount: spec.pages,
        })
      }
      return JSON.stringify({
        pages: Array.from({ length: spec?.pages ?? 0 }, (_, index) => ({ page: index + 1, text: '' })),
        chars: 0,
        pageCount: spec?.pages ?? 0,
      })
    }
    if (script.endsWith('pdf_scan.py')) {
      const code = codeOfPath(args[0])
      const spec = chapterFiles.get(code)
      return JSON.stringify({
        pages: spec?.pages ?? 0,
        imagePages: spec?.native === true ? 0 : (spec?.pages ?? 0),
        imageRatio: spec?.native === true ? 0 : 1,
      })
    }
    if (script.endsWith('pdf_pagesizes.py')) {
      const code = codeOfPath(args[0])
      const spec = chapterFiles.get(code)
      return JSON.stringify(Array.from({ length: spec?.pages ?? 0 }, () => [600, 800]))
    }
    throw new Error(`unexpected tool ${script}`)
  }
  const config = { dataDir, toolsDir, libraryDir, fragmentDir }
  const libraries = {
    active: async () => library,
    list: async () => ({ items: [library], activeId: library.id }),
  }
  let ensurePrefixCalls = []
  const bookOcr = createBookOcrService({
    ocr,
    ocrVault: null,
    ocrConfigured: async () => 'api-key',
    config,
    toolOutput,
    libraries,
    sessionServices: options.sessionServices,
    pending: options.pending,
    ensurePrefix: options.ensurePrefix === undefined
      ? undefined
      : async input => {
        ensurePrefixCalls.push(input.chapter.code)
        return options.ensurePrefix(input)
      },
    pollMs: 5,
    targetTimeoutMs: 10_000,
  })
  let nextBody = null
  const context = {
    config,
    options: {
      ocr,
      ocrVault: null,
      ocrConfigured: async () => 'api-key',
      bookOcr,
      libraries,
      sessionServices: options.sessionServices,
      pending: options.pending,
    },
    catalog: async () => catalog,
    activeLibrary: async () => library,
    fail,
    sendJson,
    mutationBody: async () => nextBody,
    toolOutput,
  }
  const route = createOcrRoutes(context)[0]
  async function call(method, payload) {
    nextBody = payload
    const response = fakeResponse()
    await route.handler({ method, headers: {} }, response)
    return response
  }
  return {
    root,
    library,
    catalog,
    libraryDir,
    dataDir,
    bookId,
    chapterFiles,
    bookOcr,
    ocr,
    route,
    call,
    config,
    toolOutput,
    setFailure(fn) { failure = fn },
    get requestLog() { return requestLog },
    resetLog() { requestLog = [] },
    resetUploads() { uploads = 0 },
    get uploads() { return uploads },
    get ensurePrefixCalls() { return ensurePrefixCalls },
    async cleanup() {
      await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => {})
    },
  }
}

/** Wait until a run is no longer running. */
async function settle(service, library, bookId) {
  const deadline = Date.now() + 5000
  for (;;) {
    const status = await service.status(library, bookId)
    if (status.run === null || status.run.state !== 'running') {
      // Wait for the loop's final save to land before a test reads the run file
      // or starts a second service against it (a real Host restart is later).
      if (typeof service.idle === 'function') await service.idle()
      return await service.status(library, bookId)
    }
    if (Date.now() > deadline) return status
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

/* --------------------------------------------------------------- plan only -- */
{
  const h = await harness()
  try {
    const beforeCache = await stat(join(h.libraryDir, '.pdfdesk', 'cache', h.bookId, 'c01')).catch(() => null)
    const beforeRunDir = await stat(join(h.dataDir, 'book-ocr-runs')).catch(() => null)
    const beforeText = await stat(join(h.libraryDir, '.pdfdesk', 'cache', h.bookId, 'c01', 'text.md')).catch(() => null)
    const plan = await h.call('POST', { action: 'book-plan', book: h.bookId })
    ok('book-plan answers 200 with a per-chapter plan', plan.statusCode === 200 && plan.json.ok === true && Array.isArray(plan.json.chapters), plan.json)
    const byCode = new Map(plan.json.chapters.map(chapter => [chapter.code, chapter]))
    ok('a scan chapter with no sidecar plans every page',
      byCode.get('c01').ocr.plannedPages === 12 && byCode.get('c01').ocr.needs === true
      && byCode.get('c01').ocr.onlyPages === null, byCode.get('c01'))
    ok('a native chapter is skipped without paying for OCR',
      byCode.get('c02').native === 'ok' && byCode.get('c02').ocr.needs === false
      && byCode.get('c02').ocr.plannedPages === 0, byCode.get('c02'))
    ok('a partial sidecar plans only its missing/review page',
      byCode.get('c03').ocr.needs === true && byCode.get('c03').ocr.plannedPages === 1
      && JSON.stringify(byCode.get('c03').ocr.onlyPages) === '[2]', byCode.get('c03'))
    ok('a complete but flagged sidecar plans its review page, not the chapter',
      byCode.get('c04').ocr.needs === true && byCode.get('c04').ocr.plannedPages === 1
      && JSON.stringify(byCode.get('c04').ocr.onlyPages) === '[2]', byCode.get('c04'))
    ok('the book estimate is missing/review pages at ¥1.5 / 1000',
      plan.json.summary.plannedPages === 14 && plan.json.summary.estimatedCny === 0.021
      && plan.json.priceCnyPerPage === 0.0015, plan.json.summary)
    ok('plan is read-only: no run file, no text cache and no OCR cache written',
      (await stat(join(h.dataDir, 'book-ocr-runs')).catch(() => null)) === null
      && (await stat(join(h.libraryDir, '.pdfdesk', 'cache', h.bookId, 'c01', 'text.md')).catch(() => null)) === null
      && (await stat(join(h.libraryDir, '.pdfdesk', 'cache', h.bookId, 'c01', 'ocr.json')).catch(() => null)) === null,
      { beforeCache: beforeCache !== null, beforeRunDir: beforeRunDir !== null, beforeText: beforeText !== null })
    ok('the plan names the credential state and both ceilings',
      plan.json.credential === 'api-key' && plan.json.maxChapterPages === 260 && plan.json.maxWholePages === 100,
      plan.json)
    const noConfirm = await h.call('POST', { action: 'book-start', book: h.bookId })
    ok('book-start without confirm is refused before any charge',
      noConfirm.statusCode === 400 && noConfirm.json.error.code === 'confirm-required', noConfirm.json)
    ok('the refused start made no OCR request', h.requestLog.length === 0, h.requestLog)
  } finally {
    await h.cleanup()
  }
}

/* ---------------------------------------------------- full, patched, start -- */
{
  const h = await harness()
  try {
    const started = await h.call('POST', {
      action: 'book-start', book: h.bookId, confirm: true,
      chapters: ['c01', 'c02', 'c03', 'c04'], prefix: false,
    })
    ok('book-start answers 200 immediately with a running run',
      started.statusCode === 200 && started.json.ok === true && started.json.run.state === 'running', started.json)
    const status = await settle(h.bookOcr, h.library, h.bookId)
    ok('the run finishes as done', status.run.state === 'done', status.run)
    ok('the run reports actual recognized pages and cost',
      status.run.summary.recognizedPages === 14 && status.run.summary.costCny === 0.021,
      status.run.summary)
    const c01 = status.run.chapters.find(chapter => chapter.code === 'c01')
    const c02 = status.run.chapters.find(chapter => chapter.code === 'c02')
    const c03 = status.run.chapters.find(chapter => chapter.code === 'c03')
    const c04 = status.run.chapters.find(chapter => chapter.code === 'c04')
    ok('native c02 was not OCR\'d and charged nothing',
      (c02.state === 'skipped' || c02.state === 'excluded') && c02.costCny === 0 && c02.recognizedPages === 0, c02)
    ok('c01 uploaded its 12 pages in batches 10 + 2',
      h.requestLog.filter(entry => entry.code === 'c01').map(entry => `${entry.from}-${entry.to}`).join(',') === '1-10,11-12',
      h.requestLog)
    ok('c03 and c04 patched only page 2 (no whole-chapter re-upload)',
      h.requestLog.filter(entry => entry.code === 'c03').map(entry => `${entry.from}-${entry.to}`).join(',') === '2-2'
      && h.requestLog.filter(entry => entry.code === 'c04').map(entry => `${entry.from}-${entry.to}`).join(',') === '2-2',
      h.requestLog)
    ok('each paid chapter keeps its own billed pages',
      c01.costCny === 0.018 && c03.costCny === 0.0015 && c04.costCny === 0.0015
      && c03.recognizedPages === 1 && c04.recognizedPages === 1,
      { c01: c01.costCny, c03: c03.costCny, c04: c04.costCny })
    const patchedC04 = JSON.parse(await readFile(ocrPaths(h.libraryDir, h.bookId, 'c04').json, 'utf8'))
    ok('a patched review page clears needsReview and reaches full coverage',
      patchedC04.pages.length === 2 && patchedC04.quality.needsReview.length === 0
      && patchedC04.quality.coverage === 1, patchedC04.quality)
    const allC01 = JSON.parse(await readFile(ocrPaths(h.libraryDir, h.bookId, 'c01').json, 'utf8'))
    ok('the fresh chapter sidecar holds every page', allC01.pages.length === 12, allC01.pages.length)
    const runFile = await readFile(h.bookOcr.runFileOf(h.libraryDir, h.bookId), 'utf8')
    ok('the run file lives under <dataDir>/book-ocr-runs and is durable',
      h.bookOcr.runFileOf(h.libraryDir, h.bookId).includes(join('data', 'book-ocr-runs')) && runFile.includes('"state": "done"'), h.bookOcr.runFileOf(h.libraryDir, h.bookId))
    const again = await h.call('POST', { action: 'book-status', book: h.bookId })
    ok('book-status exposes the finished run with actual cost',
      again.json.run.state === 'done' && again.json.run.summary.costCny === 0.021, again.json.run)
    const planAfter = await h.call('POST', { action: 'book-plan', book: h.bookId })
    ok('after completion the plan has no OCR work left',
      planAfter.json.summary.plannedPages === 0 && planAfter.json.summary.estimatedCny === 0,
      planAfter.json.summary)
  } finally {
    await h.cleanup()
  }
}

/* --------------------------------------- failed batch checkpoints and resume -- */
{
  const h = await harness()
  try {
    // Fail the 11-12 batch of c01 once; the 1-10 checkpoint must survive.
    h.setFailure(entry => entry.code === 'c01' && entry.from === 11)
    const first = await h.call('POST', { action: 'book-start', book: h.bookId, confirm: true, chapters: ['c01', 'c03', 'c04'], prefix: false })
    ok('a confirmed run starts before the transport fails', first.statusCode === 200, first.json)
    const failed = await settle(h.bookOcr, h.library, h.bookId)
    ok('a failed batch stops the run and is reported as failed',
      failed.run.state === 'failed' && failed.run.error !== null, failed.run)
    const firstC01 = failed.run.chapters.find(chapter => chapter.code === 'c01')
    ok('the failed chapter keeps the 10 pages already paid for',
      firstC01.recognizedPages === 10 && firstC01.costCny === 0.015 && firstC01.state === 'failed',
      firstC01)
    ok('later chapters were not started after the failure',
      failed.run.chapters.find(chapter => chapter.code === 'c03').state === 'pending'
      && failed.run.chapters.find(chapter => chapter.code === 'c04').state === 'pending',
      failed.run.chapters)
    const partial = JSON.parse(await readFile(ocrPaths(h.libraryDir, h.bookId, 'c01').json, 'utf8'))
    ok('the checkpoint sidecar is a partial, not a completed chapter',
      partial.pages.length === 10 && partial.quality.coverage === 10 / 12
      && partial.quality.needsReview.join(',') === '11,12',
      partial.quality)
    const coldStatus = await h.call('POST', { action: 'book-status', book: h.bookId })
    ok('a failed chapter is not misreported as done', coldStatus.json.run.state === 'failed', coldStatus.json.run)

    // A restart must not auto-resume a failed run; only a user-confirmed
    // continue does, and then only the missing pages are bought.
    h.setFailure(null)
    h.resetLog()
    const reopened = createBookOcrService({
      ocr: h.ocr,
      ocrVault: null,
      ocrConfigured: async () => 'api-key',
      config: h.config,
      toolOutput: h.toolOutput,
      libraries: { active: async () => h.library, list: async () => ({ items: [h.library] }) },
      pollMs: 5,
      targetTimeoutMs: 10_000,
    })
    const recovered = await reopened.recover()
    ok('failed runs are not auto-resumed on Host restart', recovered.started === 0, recovered)

    const resumed = await h.call('POST', { action: 'book-start', book: h.bookId, confirm: true })
    ok('a confirmed continue resumes the failed run', resumed.statusCode === 200 && resumed.json.reused === true, resumed.json)
    const finished = await settle(h.bookOcr, h.library, h.bookId)
    ok('the resumed run finishes as done', finished.run.state === 'done', finished.run)
    ok('resume only buys the missing 11-12 pages',
      h.requestLog.map(entry => `${entry.code}:${entry.from}-${entry.to}`).join(',') === 'c01:11-12,c03:2-2,c04:2-2',
      h.requestLog)
    const finalC01 = finished.run.chapters.find(chapter => chapter.code === 'c01')
    ok('the resumed chapter reports all 12 paid pages and ¥0.018 total',
      finalC01.recognizedPages === 12 && finalC01.costCny === 0.018 && finalC01.state === 'done',
      finalC01)
    const finalSidecar = JSON.parse(await readFile(ocrPaths(h.libraryDir, h.bookId, 'c01').json, 'utf8'))
    ok('the resumed sidecar is complete and clean',
      finalSidecar.pages.length === 12 && finalSidecar.quality.coverage === 1
      && finalSidecar.quality.needsReview.length === 0, finalSidecar.quality)
  } finally {
    await h.cleanup()
  }
}

/* ------------------------------------------- restart auto-resume + retention -- */
{
  const h = await harness()
  try {
    // First fail c01's second batch so the partial sidecar (1-10) exists.
    h.setFailure(entry => entry.code === 'c01' && entry.from === 11)
    await h.call('POST', { action: 'book-start', book: h.bookId, confirm: true, chapters: ['c01'], prefix: false })
    const failed = await settle(h.bookOcr, h.library, h.bookId)
    ok('test setup: c01 failure left a partial sidecar',
      failed.run.state === 'failed' && JSON.parse(await readFile(ocrPaths(h.libraryDir, h.bookId, 'c01').json, 'utf8')).pages.length === 10, failed.run)

    // Simulate a Host dying mid-run: the persisted state is still running.
    const runFile = h.bookOcr.runFileOf(h.libraryDir, h.bookId)
    const persisted = JSON.parse(await readFile(runFile, 'utf8'))
    persisted.state = 'running'
    persisted.error = null
    persisted.finishedAt = 0
    persisted.chapters[0].state = 'pending'
    persisted.chapters[0].error = null
    await writeFile(runFile, `${JSON.stringify(persisted, null, 2)}\n`, 'utf8')

    h.setFailure(null)
    h.resetLog()
    const restarted = createBookOcrService({
      ocr: h.ocr,
      ocrVault: null,
      ocrConfigured: async () => 'api-key',
      config: h.config,
      toolOutput: h.toolOutput,
      libraries: { active: async () => h.library, list: async () => ({ items: [h.library] }) },
      pollMs: 5,
      targetTimeoutMs: 10_000,
    })
    const recovery = await restarted.recover()
    ok('a running run is auto-resumed on Host restart', recovery.started === 1, recovery)
    await restarted.idle()
    const after = await restarted.status(h.library, h.bookId)
    ok('the auto-resumed run finishes as done', after.run.state === 'done', after.run)
    ok('auto-resume buys only the missing pages',
      h.requestLog.map(entry => `${entry.code}:${entry.from}-${entry.to}`).join(',') === 'c01:11-12', h.requestLog)
    ok('auto-resume keeps the prior 10-page cost and adds only the missing 2',
      after.run.summary.costCny === 0.018 && after.run.summary.recognizedPages === 12, after.run.summary)

    // A cancelled run is never picked up by recovery.
    const h2 = await harness()
    try {
      h2.setFailure(entry => entry.code === 'c01' && entry.from === 11)
      await h2.call('POST', { action: 'book-start', book: h2.bookId, confirm: true, chapters: ['c01'], prefix: false })
      await settle(h2.bookOcr, h2.library, h2.bookId)
      await h2.call('POST', { action: 'book-cancel', book: h2.bookId })
      const file2 = h2.bookOcr.runFileOf(h2.libraryDir, h2.bookId)
      const record2 = JSON.parse(await readFile(file2, 'utf8'))
      record2.state = 'running'
      record2.cancelledAt = 0
      await writeFile(file2, `${JSON.stringify(record2, null, 2)}\n`, 'utf8')
      // The record's state alone says running, but the cancelled marker was
      // cleared; mark the cancel flag explicitly to prove recovery skips it.
      record2.cancelled = true
      await writeFile(file2, `${JSON.stringify(record2, null, 2)}\n`, 'utf8')
      const fresh2 = createBookOcrService({
        ocr: h2.ocr,
        config: h2.config,
        toolOutput: h2.toolOutput,
        libraries: { active: async () => h2.library, list: async () => ({ items: [h2.library] }) },
        pollMs: 5,
      })
      const rec2 = await fresh2.recover()
      ok('a cancelled run is never auto-resumed', rec2.started === 0, rec2)
    } finally {
      await h2.cleanup()
    }

    // A run whose library folder vanished at restart is not launched; it is
    // marked failed so it cannot loop forever on a missing path.
    const h3 = await harness()
    try {
      h3.setFailure(() => true)
      await h3.call('POST', { action: 'book-start', book: h3.bookId, confirm: true, chapters: ['c01'], prefix: false })
      await settle(h3.bookOcr, h3.library, h3.bookId)
      const file3 = h3.bookOcr.runFileOf(h3.libraryDir, h3.bookId)
      const record3 = JSON.parse(await readFile(file3, 'utf8'))
      record3.state = 'running'
      record3.error = null
      record3.chapters[0].state = 'pending'
      record3.chapters[0].error = null
      await writeFile(file3, `${JSON.stringify(record3, null, 2)}\n`, 'utf8')
      // The recorded library root is gone at restart.
      await rm(h3.libraryDir, { recursive: true, force: true })
      const fresh3 = createBookOcrService({
        ocr: h3.ocr,
        config: h3.config,
        toolOutput: h3.toolOutput,
        libraries: { active: async () => h3.library, list: async () => ({ items: [h3.library] }) },
        pollMs: 5,
      })
      const rec3 = await fresh3.recover()
      const after3 = JSON.parse(await readFile(file3, 'utf8'))
      ok('a run whose library disappeared is not auto-resumed',
        rec3.started === 0 && after3.state === 'failed' && after3.error?.code === 'library-missing',
        { rec3, after3 })
    } finally {
      await h3.cleanup()
    }
  } finally {
    await h.cleanup()
  }
}

/* -------------------------------------------- cancel + prefix option + plan -- */
{
  const h = await harness({
    ensurePrefix: async input => ({
      ok: true,
      base: { sessionId: `base-${input.chapter.code}`, created: true, usage: { total: 700 } },
      mode: 'ocr-map',
    }),
  })
  try {
    const started = await h.call('POST', {
      action: 'book-start', book: h.bookId, confirm: true,
      chapters: ['c01', 'c02', 'c03'], prefix: true,
    })
    ok('prefix option starts the same OCR run', started.statusCode === 200 && started.json.run.prefix === true, started.json)
    const done = await settle(h.bookOcr, h.library, h.bookId)
    ok('the run with prefixes completes', done.run.state === 'done', done.run)
    ok('prefixes are built only for scanned selected chapters (c01, c03)',
      h.ensurePrefixCalls.sort().join(',') === 'c01,c03', h.ensurePrefixCalls)
    ok('native c02 never gets an OCR prefix', done.run.chapters.find(chapter => chapter.code === 'c02').prefix.state !== 'ready'
      || done.run.chapters.find(chapter => chapter.code === 'c02').selected === false, done.run.chapters.find(chapter => chapter.code === 'c02'))
    ok('prefix usage is reported separately from OCR cost',
      done.run.summary.prefixTokens === 1400 && done.run.summary.costCny === 0.0195, done.run.summary)
    ok('a prefix failure does not redo the paid OCR pages', h.requestLog.filter(entry => entry.code === 'c01').length === 2, h.requestLog)

    // Cancel while a job runs: the cancel call returns immediately, the state
    // stays cancelled and the remaining chapters are not started.
    const h2 = await harness()
    try {
      let release = null
      const gate = new Promise(resolve => { release = resolve })
      h2.setFailure(() => false)
      const slowService = createOcrService({
        authorize: async () => ({ authorization: 'Bearer test' }),
        fetchImpl: async () => {
          await gate
          return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'slow', page_count: 1, pages: [{ index: 0, text: 'slow' }] }) }
        },
        slice: async (source, from, to, out) => { await writeFile(out, `%PDF slice ${codeOfPath(source)} ${from}-${to}`, 'utf8') },
      })
      const slow = createBookOcrService({
        ocr: slowService,
        config: h2.config,
        toolOutput: h2.toolOutput,
        libraries: { active: async () => h2.library, list: async () => ({ items: [h2.library] }) },
        pollMs: 5,
      })
      const running = await slow.start(h2.library, h2.bookId, { confirm: true, chapters: ['c01'], prefix: false })
      ok('a slow run starts', running.ok === true && running.run.state === 'running', running)
      const cancelled = await slow.cancel(h2.library, h2.bookId)
      ok('cancel marks the run cancelled and returns at once',
        cancelled.ok === true && cancelled.cancelled === true && cancelled.run.state === 'cancelled', cancelled)
      release()
      await slow.idle()
      const after = await slow.status(h2.library, h2.bookId)
      ok('the run stays cancelled after the in-flight batch settles',
        after.run.state === 'cancelled' && after.run.chapters.find(chapter => chapter.code === 'c01').state === 'cancelled', after.run)
    } finally {
      await h2.cleanup()
    }
  } finally {
    await h.cleanup()
  }
}

/* --------------------------------------------------------------- bad input -- */
{
  const h = await harness()
  try {
    const unknown = await h.call('POST', { action: 'book-plan', book: 'not-a-book' })
    ok('an unknown book is a 404 unknown-book', unknown.statusCode === 404 && unknown.json.error.code === 'unknown-book', unknown.json)
    const noBook = await h.call('POST', { action: 'book-plan', book: '' })
    ok('a missing book is a 400 bad-book', noBook.statusCode === 400 && noBook.json.error.code === 'bad-book', noBook.json)
    const idleCancel = await h.call('POST', { action: 'book-cancel', book: h.bookId })
    ok('cancelling with no run is a quiet 200 with cancelled:false',
      idleCancel.statusCode === 200 && idleCancel.json.cancelled === false && idleCancel.json.run === null, idleCancel.json)
    const badChapter = await h.call('POST', { action: 'book-start', book: h.bookId, confirm: true, chapters: ['c99'] })
    ok('an unknown chapter in the selection is refused before any charge',
      badChapter.statusCode === 404 && badChapter.json.error.code === 'unknown-chapter', badChapter.json)
    const empty = await h.call('POST', { action: 'book-start', book: h.bookId, confirm: true, chapters: ['c02'] })
    ok('selecting only a native chapter is a 400 no-work, with no charge',
      empty.statusCode === 400 && empty.json.error.code === 'no-work' && h.requestLog.length === 0, empty.json)
    const planOne = await h.call('POST', { action: 'book-plan', book: h.bookId, code: 'c01' })
    ok('book-plan accepts a single-chapter filter for the auto-OCR confirm',
      planOne.statusCode === 200 && planOne.json.chapters.length === 1 && planOne.json.chapters[0].code === 'c01', planOne.json)
  } finally {
    await h.cleanup()
  }
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
