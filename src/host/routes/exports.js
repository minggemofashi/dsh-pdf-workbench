/**
 * Produced files: the whole-chapter export job, its status / cancel / page
 * routes, and the one that renders a single page as a standalone product.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/exports
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { resolveDerivedFor } from '../derived.js'
import { fail, readJson, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createExportRoutes(context) {
  const { config, activeLibrary, chapterPdf, runTool } = context

  return [
    {
      path: `${PREFIX}/export-chapter`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request, 8 * 1024 * 1024))
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const pages = Array.isArray(body.pages) ? body.pages : []
          const jobDir = join(config.dataDir, 'export-jobs')
          await mkdir(jobDir, { recursive: true })
          const jobId = `ex-${Date.now().toString(36)}`
          const progressPath = join(jobDir, `${jobId}.progress.json`)
          const specPath = join(jobDir, `${jobId}.spec.json`)
          await writeFile(specPath, JSON.stringify({ pages }), 'utf8')
          const overlayPath = resolveDerivedFor(source, 'overlay')
          const outDir = join(library.artifactDir, book, code)
          await mkdir(outDir, { recursive: true })
          const outName = `${code}_export.pdf`
          const jsonName = `${code}_export.annots.json`
          await writeFile(join(outDir, jsonName),
            JSON.stringify({ version: 1, book, code, pages }, null, 2), 'utf8')
          const outPath = join(outDir, outName)
          // Compose in the background and let the client poll the progress file;
          // a long chapter must not hang one HTTP request.
          void runTool(join(config.toolsDir, 'export_chapter.py'),
            [source, overlayPath, specPath, outPath, progressPath])
            .then(() => {})
            .catch(() => writeFile(`${progressPath}.error`, '1', 'utf8').catch(() => {}))
          sendJson(response, 200, { ok: true, jobId, pdf: outName, json: jsonName, pages: pages.length })
        } catch (error) {
          fail(response, 500, 'export-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/export-status`,
      async handler(request, response, url) {
        try {
          const jobId = url.searchParams.get('job') ?? ''
          if (!/^ex-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          const progressPath = join(config.dataDir, 'export-jobs', `${jobId}.progress.json`)
          /** @type {{ status: string, done: number, total: number } | { status: string, error: string }} */
          let state = { status: 'running', done: 0, total: 0 }
          try {
            state = JSON.parse(await readFile(progressPath, 'utf8'))
          } catch {
            state = { status: 'running', done: 0, total: 0 }
          }
          if (existsSync(`${progressPath}.error`)) state = { status: 'error', error: '导出失败' }
          sendJson(response, 200, { ...state, ok: true })
        } catch (error) {
          fail(response, 404, 'status-missing', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/export-cancel`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const jobId = typeof body.job === 'string' ? body.job : ''
          if (!/^ex-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          await mkdir(join(config.dataDir, 'export-jobs'), { recursive: true })
          await writeFile(join(config.dataDir, 'export-jobs', `${jobId}.progress.json.cancel`), '1', 'utf8')
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'cancel-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/export-page`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request, 8 * 1024 * 1024))
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const page = Math.max(1, Math.round(Number(body.page) || 1))
          const masks = Array.isArray(body.masks) ? body.masks : []
          const annots = Array.isArray(body.annots) ? body.annots : []
          const tmpDir = join(config.dataDir, 'tmp')
          await mkdir(tmpDir, { recursive: true })
          const stamp = Date.now().toString(36)
          const masksPath = join(tmpDir, `export-${stamp}-masks.json`)
          const annotsPath = join(tmpDir, `export-${stamp}-annots.json`)
          await writeFile(masksPath, JSON.stringify(masks), 'utf8')
          await writeFile(annotsPath, JSON.stringify(annots), 'utf8')
          const overlayPath = resolveDerivedFor(source, 'overlay')
          const outDir = join(library.artifactDir, book, code)
          await mkdir(outDir, { recursive: true })
          const outName = `${code}_p${String(page).padStart(3, '0')}_export.pdf`
          const outPath = join(outDir, outName)
          try {
            await runTool(join(config.toolsDir, 'export_page.py'), [
              source, overlayPath, String(page), masksPath, annotsPath, outPath,
            ])
          } finally {
            await unlink(masksPath).catch(() => {})
            await unlink(annotsPath).catch(() => {})
          }
          sendJson(response, 200, { ok: true, pdf: outName, page })
        } catch (error) {
          fail(response, 500, 'export-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
