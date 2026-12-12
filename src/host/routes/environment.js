/**
 * Environment and one-click installs: the typeset engine, the reading toolkit
 * (Python + PyMuPDF + Pillow), the hand-drawn font, the update check and the
 * split tool.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/environment
 */
import { existsSync } from 'node:fs'
import { readdir, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

import { downloadFont, fontStatus, installFont, readFont, removeFont } from '../fonts.js'
import { detectEnvironment, resetPythonProbe } from '../environment.js'
import { fail, isSameOrigin, readJson, sendBytes, sendJson } from '../http.js'
import { chapterPdfPath } from '../pdf-source.js'
import { downloadSizeLabel, installPipPackages, installProgress, pipPackagesProgress, PYTHON_VERSION as TOOLKIT_PYTHON_VERSION } from '../python-install.js'
import { cancelSplitJob, latestSplitJob, runningSplitJob, splitJobStatus, startSplitJob } from '../split-job.js'
import { parseSplitRanges, splitConflicts, splitFilePrefix, splitOutputDir } from '../split-plan.js'
import { installed, installTypst, TYPST_VERSION } from '../typst-install.js'
import { readTypesetPreferenceSync, TYPESET_PREFERENCES, writeTypesetPreference } from '../typeset-preference.js'
import { checkForUpdate } from '../update.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createEnvironmentRoutes(context) {
  const { config, options, catalog, activeLibrary, invalidateCatalog, readReadingToolkit, installReadingToolkitNow } = context

  return [
    {
      path: `${PREFIX}/engine`,
      async handler(request, response, url) {
        const typeset = options.typeset ?? {}
        if (request.method === 'GET') {
          const article = options.articleTypeset ?? {}
          sendJson(response, 200, {
            ok: true,
            engine: typeof typeset.engine === 'string' ? typeset.engine : 'latex',
            typst: typeof typeset.typst === 'string' ? typeset.typst : '',
            version: typeof typeset.version === 'string' ? typeset.version : '',
            source: typeof typeset.source === 'string' ? typeset.source : 'missing',
            installed: installed(),
            pinnedVersion: TYPST_VERSION,
            platform: process.platform,
            // The article/guide PDF has its own engine and preference.
            preference: readTypesetPreferenceSync(config.dataDir),
            articleEngine: typeof article.engine === 'string' ? article.engine : '',
            articleAvailable: article.available !== false,
            articleReason: typeof article.reason === 'string' ? article.reason : '',
            articleTypstVersion: typeof article.typstVersion === 'string' ? article.typstVersion : '',
            latexAvailable: detectEnvironment().tex,
          })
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
        try {
          sendJson(response, 200, { ok: true, ...(await installTypst()) })
        } catch (error) {
          const code = error !== null && error !== undefined && error.code ? String(error.code) : 'install-failed'
          fail(response, code === 'unsupported' ? 400 : 502, code, String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      // The generated article/guide PDF engine: quality (LaTeX) versus speed
      // (Typst). The engine is resolved at start-up, so a change is deliberate
      // and the UI says a restart is needed.
      path: `${PREFIX}/typeset`,
      async handler(request, response) {
        if (request.method === 'GET') {
          const article = options.articleTypeset ?? {}
          sendJson(response, 200, {
            ok: true,
            preference: readTypesetPreferenceSync(config.dataDir),
            engine: typeof article.engine === 'string' ? article.engine : '',
            available: article.available !== false,
            reason: typeof article.reason === 'string' ? article.reason : '',
            typstVersion: typeof article.typstVersion === 'string' ? article.typstVersion : '',
            latexAvailable: detectEnvironment().tex,
          })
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
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 16 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const preference = typeof body.preference === 'string' ? body.preference : ''
        if (!TYPESET_PREFERENCES.includes(preference)) {
          fail(response, 400, 'invalid-preference', '排版引擎只能是 auto / latex / typst')
          return
        }
        try {
          const stored = await writeTypesetPreference(config.dataDir, preference)
          sendJson(response, 200, { ok: true, preference: stored, restartRequired: true })
        } catch (error) {
          fail(response, 500, 'typeset-preference-failed', String(error && error.message ? error.message : error))
        }
      },
    },
      // The reading toolkit: one portable CPython plus PyMuPDF and Pillow. The
      // install runs in the background (about 63 MB of downloads plus pip) and
      // its progress is read back through GET, so no single request has to sit
      // through the whole download.
    {
      path: `${PREFIX}/toolkit`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          const state = readReadingToolkit()
          sendJson(response, 200, {
            ok: true,
            installed: state.installed,
            ready: state.ready,
            dir: state.dir,
            python: state.python,
            pymupdf: state.pymupdf,
            pillow: state.pillow,
            pinnedVersion: TOOLKIT_PYTHON_VERSION,
            size: downloadSizeLabel(),
            progress: installProgress(),
            platform: process.platform,
          })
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
        if (installProgress().installing) {
          sendJson(response, 202, { ok: true, started: false, installing: true })
          return
        }
        // The failure is not thrown at the caller: it lands in the progress
        // snapshot the panel polls, which is what a failed download looks like
        // from the browser.
        void installReadingToolkitNow().catch(() => {})
        sendJson(response, 202, { ok: true, started: true })
        return
      },
    },
    {
      // The two packages the bundled tools actually need, installed into a
      // Python this machine already has: the small alternative to the 63 MB
      // toolkit. Backgrounded like the toolkit install, polled through GET.
      path: `${PREFIX}/pip-packages`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          sendJson(response, 200, { ok: true, progress: pipPackagesProgress() })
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
        if (pipPackagesProgress().installing) {
          sendJson(response, 202, { ok: true, started: false, installing: true })
          return
        }
        // The failure lands in the progress snapshot the panel polls, so the
        // request itself never has to sit through a pip download. A finished
        // install also drops the cached "no Python" probe.
        void installPipPackages().then(() => resetPythonProbe()).catch(() => {})
        sendJson(response, 202, { ok: true, started: true })
        return
      },
    },
    {
      path: `${PREFIX}/split`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 1024 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const book = typeof body.book === 'string' ? body.book : ''
        if (book === '') {
          fail(response, 400, 'invalid-body', '缺少 book')
          return
        }
        const mode = body.mode === 'pages' ? 'pages' : 'cuts'
        const conflict = body.conflict === 'overwrite' || body.conflict === 'suffix' ? body.conflict : ''
        // Resolve the book against the library the user is looking at: `config`
        // still points at the profile's default library, so a book in any other
        // active library was reported as missing.
        const current = await catalog(true)
        const row = Array.isArray(current.books) ? current.books.find(item => item.id === book) : undefined
        if (row === undefined) {
          fail(response, 404, 'unknown-book', '没有这本书')
          return
        }
        const chapters = Array.isArray(row.chapters) ? row.chapters : []
        const chapter = chapters.find(item => item.whole === true) ?? chapters[0]
        if (chapter === undefined) {
          fail(response, 404, 'unknown-chapter', '这本书没有可拆分的 PDF')
          return
        }
        const library = await activeLibrary()
        const source = chapterPdfPath(library, row, chapter)
        if (source.ok !== true || typeof source.path !== 'string') {
          fail(response, 404, 'not-found', '找不到整本 PDF')
          return
        }
        // The output folder is the whole PDF's *file stem*, not `book.id`: a
        // second split of the same book used to land in `书名@hash/` because the
        // catalog had already disambiguated the id against the first split.
        const stem = basename(source.path, extname(source.path)) || row.id
        const outDir = splitOutputDir(library.fragmentDir, stem, conflict === 'suffix')
        const prefix = splitFilePrefix(stem)
        const indexed = existsSync(typeof library.indexPath === 'string' && library.indexPath !== ''
          ? library.indexPath
          : join(library.libraryDir, '索引.json'))
        // One process per output folder: a second click attaches instead of
        // writing the same part files from two jobs.
        const running = runningSplitJob(row.id, outDir)
        if (running !== null) {
          sendJson(response, 200, { ok: true, started: false, running: true, job: running, libraryId: library.id, indexed })
          return
        }
        let names = []
        try {
          names = await readdir(outDir)
        } catch {
          names = []
        }
        const conflicts = splitConflicts(names)
        if (conflicts.length > 0 && conflict === '') {
          // Never overwrite silently: the panel asks first and retries with
          // `conflict: 'overwrite'` or `conflict: 'suffix'`.
          sendJson(response, 200, {
            ok: true,
            started: false,
            conflict: true,
            outDir,
            conflicts,
            libraryId: library.id,
            indexed,
          })
          return
        }
        if (conflict === 'overwrite') {
          for (const name of conflicts) {
            try {
              await unlink(join(outDir, name))
            } catch {
              // a locked part stays and is rewritten by the tool
            }
          }
          names = names.filter(name => !conflicts.includes(name))
        }
        const args = [source.path, outDir, '--id', stem]
        let total = 0
        if (mode === 'pages') {
          const pages = Number(body.pages)
          if (!Number.isInteger(pages) || pages < 1 || pages > 5000) {
            fail(response, 400, 'invalid-pages', '页数不正确')
            return
          }
          const step = body.step === undefined ? 1 : Number(body.step)
          if (!Number.isInteger(step) || step < 1 || step > 5000) {
            fail(response, 400, 'invalid-step', '每组页数不正确')
            return
          }
          args.push('--every-page', '--step', String(step))
          total = Math.ceil(pages / step)
        } else {
          const parsed = parseSplitRanges(body.ranges)
          if (parsed.ok !== true) {
            fail(response, 400, 'invalid-ranges', `页码范围不正确：${parsed.error}`)
            return
          }
          if (parsed.ranges.length < 2) {
            // One range is the whole book: that is not a split.
            fail(response, 400, 'need-cut', '至少要有一个拆点')
            return
          }
          args.push('--ranges', parsed.spec)
          total = parsed.ranges.length
        }
        const job = startSplitJob({
          bookId: row.id,
          libraryId: library.id,
          outDir,
          prefix,
          script: join(config.toolsDir, 'split_pdf.py'),
          args,
          progressDir: join(config.dataDir, 'split-jobs'),
          total,
          existing: new Set(names),
        })
        invalidateCatalog()
        sendJson(response, 200, {
          ok: true,
          started: true,
          job: await splitJobStatus(job.id),
          outDir,
          libraryId: library.id,
          indexed,
        })
        return
      },
    },
    {
      path: `${PREFIX}/split/status`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const id = url.searchParams.get('id') ?? ''
        if (id !== '') {
          const job = await splitJobStatus(id)
          if (job === null) {
            fail(response, 404, 'unknown-job', '没有这个拆分任务')
            return
          }
          sendJson(response, 200, { ok: true, job })
          return
        }
        const book = url.searchParams.get('book') ?? ''
        if (book === '') {
          fail(response, 400, 'invalid-body', '缺少 id 或 book')
          return
        }
        const libraryId = url.searchParams.get('libraryId') ?? ''
        sendJson(response, 200, { ok: true, job: await latestSplitJob(book, libraryId) })
        return
      },
    },
    {
      path: `${PREFIX}/split/cancel`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 64 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const id = typeof body.id === 'string' ? body.id : ''
        if (id === '') {
          fail(response, 400, 'invalid-body', '缺少 id')
          return
        }
        const job = await cancelSplitJob(id)
        if (job === null) {
          fail(response, 404, 'unknown-job', '没有这个拆分任务')
          return
        }
        sendJson(response, 200, { ok: true, job })
        return
      },
    },
    {
      path: `${PREFIX}/font`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          sendJson(response, 200, { ok: true, ...(await fontStatus(config.dataDir)) })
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
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 90 * 1024 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const action = typeof record.action === 'string' ? record.action : ''
        try {
          if (action === 'remove') {
            sendJson(response, 200, { ok: true, ...(await removeFont(config.dataDir)) })
            return
          }
          if (action === 'download') {
            sendJson(response, 200, { ok: true, ...(await downloadFont({ dataDir: config.dataDir })) })
            return
          }
          if (action === 'install') {
            const bytes = typeof record.data === 'string' ? Buffer.from(record.data, 'base64') : Buffer.alloc(0)
            sendJson(response, 200, { ok: true, ...(await installFont({ dataDir: config.dataDir, bytes })) })
            return
          }
          fail(response, 400, 'unknown-action', `未知的字体操作：${action}`)
        } catch (error) {
          const reason = error !== null && error !== undefined ? error.code : ''
          fail(
            response,
            reason === 'too-large' ? 413 : reason === 'download-failed' || reason === 'no-fetch' ? 502 : 400,
            reason === 'too-large' ? 'too-large' : reason === 'download-failed' ? 'download-failed' : 'font-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      },
    },
    {
      path: `${PREFIX}/font/file`,
      async handler(request, response, url) {
        const bytes = await readFont(config.dataDir)
        if (bytes === null) {
          fail(response, 404, 'missing-font', '还没有安装手写字体')
          return
        }
        sendBytes(response, 200, bytes, 'font/ttf', 'inline; filename="Xiaolai-Regular.ttf"')
        return
      },
    },
    {
      path: `${PREFIX}/update`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const result = await checkForUpdate(config.updateProxy)
        sendJson(response, 200, result)
        return
      },
    },
  ]
}
