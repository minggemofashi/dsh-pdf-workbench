/**
 * Chapter translation as a Host-owned background job.
 *
 * The client starts it; the Host rasterizes the chapter PDF with PyMuPDF and
 * calls the vision model page by page, so closing the reader or switching
 * conversations no longer cancels the work.
 * @module dsh-pdf-workbench/translate-job
 */
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { renderMarkdown } from './render.js'
import { pythonCandidates, pythonEnv } from './python-install.js'
import { mergeOcrTranslationBlocks } from './ocr-translation-source.js'
import { translatePage } from './translate.js'
import { translatePageBlocks } from './translate-blocks.js'
import {
  applyTranslationPage, makeTranslationPageRecord, readTranslationPage, translationIdentity, writeTranslationPage,
} from './translation-pages.js'

const CONCURRENCY = 4

function rasterize(script, source, outDir) {
  /** @type {Promise<void>} */
  const promise = new Promise((resolve, reject) => {
    const pythons = pythonCandidates()
    let last = 'no Python found'
    const tryNext = index => {
      if (index >= pythons.length) {
        reject(new Error(last))
        return
      }
      const python = pythons[index]
      execFile(python, [script, source, outDir, '140'], /** @type {import('node:child_process').ExecFileOptions} */ ({ timeout: 180000, windowsHide: true, stdio: 'ignore' }), error => {
        if (error === null) resolve()
        else {
          last = `${python}: ${error.message}`
          tryNext(index + 1)
        }
      })
    }
    tryNext(0)
  })
  return promise
}

function capture(script, args, env) {
  return new Promise((resolve, reject) => {
    const pythons = pythonCandidates()
    const tryNext = index => {
      if (index >= pythons.length) {
        reject(new Error('没有可用的 Python'))
        return
      }
      execFile(
        pythons[index],
        [script, ...args],
        { timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: pythonEnv(env ?? {}) },
        (error, stdout) => {
          if (error === null) resolve(stdout)
          else tryNext(index + 1)
        }
      )
    }
    tryNext(0)
  })
}

/** Body font class for the chapter's own point size. */
export function fontClassOf(fontPt) {
  if (fontPt >= 12.5) return '12pt'
  if (fontPt >= 11.2) return '11pt'
  if (fontPt >= 10) return '10pt'
  return '9pt'
}

/**
 * Start a chapter translation; resolves nothing, writes progress to
 * `<jobDir>/<jobId>.json` and returns at once.
 * @param {{
 *   rasterScript: string,
 *   md2texScript: string,
 *   ai: object,
 *   source: string,
 *   outPath: string,
 *   jobDir: string,
 *   target: 'zh' | 'en',
 *   book: string,
 *   code: string,
 *   cacheDir?: string,
 *   toolsDir: string,
 *   overlayPath?: string,
 *   overlayScript?: string,
 *   typstEnv?: Record<string, string>,
 *   ocrPages?: Map<number, string> | null,
 *   resume?: boolean
 * }} options - job inputs; the optional ones pick the overlay engine, the
 *   per-page cache folder, the resume-from-cache mode, and the per-page OCR
 *   reference text (extra evidence inside the same vision prompt).
 * @returns {Promise<string>} the job id.
 */
export async function startChapterJob(options) {
  if (options.ai === null || options.ai === undefined || typeof options.ai.chat !== 'function' || typeof options.ai.image !== 'function') {
    throw new Error('没有可用的翻译模型：请在 设置 → AI 模型 选择')
  }
  // The engine (v1.5 D) chooses its overlay script and hands Typst's location to
  // the Python child; the defaults keep the LaTeX kernels for old callers/tests.
  const overlayScript = typeof options.overlayScript === 'string' && options.overlayScript !== ''
    ? options.overlayScript
    : join(options.toolsDir, 'md2overlay.py')
  const typstEnv = options.typstEnv !== null && typeof options.typstEnv === 'object' ? options.typstEnv : {}
  const jobId = `tr-${Date.now().toString(36)}`
  const state = {
    id: jobId,
    status: 'running',
    book: options.book,
    code: options.code,
    target: options.target,
    model: options.ai.label,
    total: 0,
    done: 0,
    failed: 0,
    failedPages: /** @type {number[]} */ ([]),
    ocrReferencePages: 0,
    translationCacheHits: 0,
    ocrStructuredPages: 0,
    pdf: '',
    error: '',
    startedAt: Date.now(),
  }
  await mkdir(options.jobDir, { recursive: true })
  const ocrPages = options.ocrPages instanceof Map ? options.ocrPages : null
  const jobPath = join(options.jobDir, `${jobId}.json`)
  await writeFile(jobPath, JSON.stringify(state), 'utf8')
  const save = () => writeFile(jobPath, JSON.stringify(state), 'utf8')
  // Token accounting for the whole chapter: the API reports usage per call, so
  // every page adds its share and the reader can see what a chapter cost.
  const addUsage = usage => {
    state.tokens = state.tokens ?? { input: 0, output: 0, total: 0 }
    state.tokens.input += usage.input
    state.tokens.output += usage.output
    state.tokens.total += usage.total
  }

  void (async () => {
    let temporary = null
    let savedMarkdown = ''
    try {
      temporary = await mkdtemp(join(tmpdir(), 'pdfdesk-translate-'))
      await rasterize(options.rasterScript, options.source, temporary)
      const files = (await readdir(temporary)).filter(name => name.endsWith('.png')).sort()
      state.total = files.length
      await save()
      const chunks = new Array(files.length)
      // The per-page block cache is written while the pages are translated, and
      // the overlay builder reads it back afterwards. On a chapter's FIRST
      // translation this folder does not exist yet (it used to be created only
      // after the loop, at the .md step), so every `page-NNN.blocks.json` write
      // failed silently and the whole overlay fell back to a reflow. Create it
      // before any page runs.
      if (typeof options.cacheDir === 'string' && options.cacheDir !== '') {
        await mkdir(options.cacheDir, { recursive: true })
      }
      let next = 0
      const worker = async () => {
        while (next < files.length) {
          if (existsSync(join(options.jobDir, `${jobId}.cancel`))) {
            throw new Error('翻译已取消')
          }
          const index = next
          next += 1
          // Resume: a page whose markdown is already cached costs nothing, so a
          // chapter interrupted by a crash or a failed page finishes where it
          // stopped instead of re-translating everything.
          if (options.resume === true && typeof options.cacheDir === 'string') {
            try {
              const cached = await readFile(join(options.cacheDir, `page-${String(index + 1).padStart(3, '0')}.md`), 'utf8')
              if (cached.trim() !== '') {
                chunks[index] = cached
                state.done += 1
                await save()
                continue
              }
            } catch {
              // no cached page: translate it below
            }
          }
          // OCR text is only a reference inside the unchanged vision prompt:
          // pages without a trusted reference keep the old prompt byte for byte.
          const reference = ocrPages !== null ? (ocrPages.get(index + 1) ?? '') : ''
          if (reference !== '') state.ocrReferencePages = (state.ocrReferencePages ?? 0) + 1
          let pageMarkdown = ''
          let blockError = ''
          let blockTranslations = null
          let sourceBlocks = null
          let usedWholePageFallback = false
          const hasBlockCache = typeof options.cacheDir === 'string' && options.cacheDir !== ''
            && typeof options.toolsDir === 'string' && options.toolsDir !== ''
          const blockCachePath = hasBlockCache
            ? join(options.cacheDir, `page-${String(index + 1).padStart(3, '0')}.blocks.json`)
            : ''
          const structured = hasBlockCache && options.ocrStructuredPages instanceof Map
            ? options.ocrStructuredPages.get(index + 1)
            : null
          const structuredSource = structured !== null && structured !== undefined
            && Array.isArray(structured.blocks) && structured.blocks.length > 0
          if (structuredSource) {
            sourceBlocks = structured.blocks
            state.ocrStructuredPages = (state.ocrStructuredPages ?? 0) + 1
          } else if (hasBlockCache) {
            try {
              const raw = await capture(join(options.toolsDir, 'pdf_blocks.py'), [options.source, String(index + 1)])
              const parsed = JSON.parse(raw)
              if (Array.isArray(parsed) && parsed.length > 0) sourceBlocks = parsed
              else blockError = '这一页没有解析出文本块'
            } catch (error) {
              blockError = String(error !== null && error !== undefined && error.message ? error.message : error)
            }
          }
          const fingerprint = Array.isArray(options.pageFingerprints) && typeof options.pageFingerprints[index] === 'string'
            ? options.pageFingerprints[index]
            : ''
          /** @type {ReturnType<typeof translationIdentity> | null} */
          let sharedIdentity = null
          if (hasBlockCache && typeof options.sharedCacheRoot === 'string' && options.sharedCacheRoot !== '' && fingerprint !== '') {
            try {
              sharedIdentity = translationIdentity({
                fingerprint,
                target: options.target,
                model: String(options.ai.label ?? ''),
                reference,
                blocks: sourceBlocks ?? [],
              })
              const cached = await readTranslationPage(options.sharedCacheRoot, sharedIdentity)
              const applied = applyTranslationPage(cached, sourceBlocks)
              if (applied !== null) {
                pageMarkdown = applied.markdown
                blockTranslations = applied.translated
                if (blockTranslations !== null) {
                  await writeFile(blockCachePath, JSON.stringify(blockTranslations), 'utf8')
                } else {
                  await rm(blockCachePath, { force: true }).catch(() => {})
                }
                if (blockError !== '') {
                  state.blockErrors = Array.from(new Set([...(state.blockErrors ?? []), `第 ${index + 1} 页：${blockError}`]))
                }
                state.translationCacheHits = (state.translationCacheHits ?? 0) + 1
                chunks[index] = pageMarkdown
                state.done += 1
                await save()
                continue
              }
            } catch {
              // A shared-cache miss, corrupt record or IO error never blocks translation.
            }
          }
          // One image per page: the block call and the whole-page fallback share
          // the same stored attachment, so a retry costs no extra storage.
          const image = await options.ai.image(await readFile(join(temporary, files[index])))
          if (hasBlockCache && sourceBlocks !== null) {
            try {
              const translatedPrompt = await translatePageBlocks({
                chat: options.ai.chat,
                image,
                blocks: sourceBlocks,
                target: options.target,
                ocrSource: structuredSource,
                ...(structuredSource ? {} : { reference }),
                onUsage: addUsage,
              })
              const translated = structuredSource
                ? mergeOcrTranslationBlocks(sourceBlocks, translatedPrompt)
                : translatedPrompt
              const name = `page-${String(index + 1).padStart(3, '0')}.blocks.json`
              // A page that came back with holes is not a success: the overlay
              // would show an empty box and the note would stay silent.
              const missingBlocks = translated.filter(block => block.missing === true).length
              if (missingBlocks > 0) {
                blockError = `第 ${index + 1} 页有 ${missingBlocks} 个块没有返回译文`
              }
              pageMarkdown = translated.map(block => block.md).filter(part => part !== '').join('\n\n')
              if (pageMarkdown.trim() !== '') {
                await writeFile(join(options.cacheDir, name), JSON.stringify(translated), 'utf8').catch(() => {})
                if (missingBlocks === 0) blockTranslations = translated
              } else {
                await rm(join(options.cacheDir, name), { force: true }).catch(() => {})
                blockError = '模型没有返回任何块的译文'
              }
            } catch (error) {
              // Falling back to whole-page translation is not silent any more:
              // the chapter still translates, but the overlay can only be a
              // reflow, so the job says which page lost block alignment.
              blockError = String(error !== null && error !== undefined && error.message ? error.message : error)
              pageMarkdown = ''
            }
          }
          if (blockError !== '') {
            state.blockErrors = Array.from(new Set([...(state.blockErrors ?? []), `第 ${index + 1} 页：${blockError}`]))
          }
          if (pageMarkdown.trim() === '') {
            try {
              pageMarkdown = await translatePage({ chat: options.ai.chat, image, target: options.target, reference, onUsage: addUsage })
              if (pageMarkdown.trim() !== '') usedWholePageFallback = true
            } catch (error) {
              // One page failing must not throw away the pages that worked: keep
              // the page empty, remember why, and let the chapter finish.
              const message = String(error !== null && error !== undefined && error.message ? error.message : error)
              state.blockErrors = Array.from(new Set([...(state.blockErrors ?? []), `第 ${index + 1} 页：整页翻译失败：${message}`]))
              pageMarkdown = ''
            }
          }
          if (pageMarkdown.trim() === '') {
            state.failed = (state.failed ?? 0) + 1
            state.failedPages = Array.from(new Set([...(state.failedPages ?? []), index + 1]))
          } else if (sharedIdentity !== null && (blockTranslations !== null || usedWholePageFallback)) {
            try {
              const record = makeTranslationPageRecord(
                sharedIdentity,
                blockTranslations === null ? null : sourceBlocks,
                blockTranslations,
                pageMarkdown,
              )
              await writeTranslationPage(options.sharedCacheRoot, record)
            } catch {
              // The local per-chapter cache is the contract; sharing is an optimisation.
            }
          }
          chunks[index] = pageMarkdown
          state.done += 1
          await save()
        }
      }
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker()))
      if (chunks.every(chunk => chunk.trim() === '')) {
        // "All pages empty" alone told the user nothing; carry the first real
        // reason (provider error, missing session header, auth, …) into the job.
        const first = Array.isArray(state.blockErrors) && state.blockErrors.length > 0 ? String(state.blockErrors[0]) : ''
        throw new Error(`所有页面都没有返回译文（${options.ai.label}）${first === '' ? '' : `：${first.slice(0, 300)}`}`)
      }
      if (typeof options.cacheDir === 'string' && options.cacheDir !== '') {
        await mkdir(options.cacheDir, { recursive: true })
        for (let index = 0; index < chunks.length; index += 1) {
          // A failed page keeps whatever it had before instead of being
          // overwritten with an empty file.
          if (chunks[index].trim() === '') continue
          const name = `page-${String(index + 1).padStart(3, '0')}.md`
          await writeFile(join(options.cacheDir, name), chunks[index], 'utf8').catch(() => {})
        }
      }
      let markdown = chunks.join('\n\n\\newpage\n\n')
      // Mirror the box-view overlay's heading hierarchy (bold headings) in the
      // reading PDF: the cached page markdown itself has no `#` marks. The
      // helper only reads the block rows already written above; a page without
      // them keeps its plain text.
      if (typeof options.cacheDir === 'string' && options.cacheDir !== '' && typeof options.toolsDir === 'string') {
        try {
          const marked = await capture(join(options.toolsDir, 'translation_headings.py'), [options.cacheDir])
          if (typeof marked === 'string' && marked.trim() !== '') markdown = marked
        } catch {
          markdown = chunks.join('\n\n\\newpage\n\n')
        }
      }
      savedMarkdown = markdown
      if (typeof options.overlayPath === 'string' && typeof options.toolsDir === 'string') {
        try {
          const sizes = JSON.parse(await capture(join(options.toolsDir, 'pdf_pagesizes.py'), [options.source]))
          let fontPt = 0
          try {
            fontPt = Number(JSON.parse(await capture(join(options.toolsDir, 'pdf_fontsize.py'), [options.source]))) || 0
          } catch {
            fontPt = 0
          }
          const fontClass = fontPt >= 12.5 ? '12pt' : fontPt >= 11.2 ? '11pt' : fontPt >= 10 ? '10pt' : '9pt'
          const parts = []
          const reflowPages = []
          for (let index = 0; index < chunks.length; index += 1) {
            const size = sizes[index] ?? sizes[sizes.length - 1] ?? [595, 842]
            const miniMd = join(tmpdir(), `md-${jobId}-${index}.md`)
            const miniPdf = join(tmpdir(), `pg-${jobId}-${index}.pdf`)
            let positioned = false
            if (typeof options.cacheDir === 'string' && options.cacheDir !== '') {
              try {
                const blocksFile = join(options.cacheDir, `page-${String(index + 1).padStart(3, '0')}.blocks.json`)
                await capture(overlayScript, [
                  blocksFile,
                  miniPdf,
                  String(size[0]),
                  String(size[1]),
                  fontClass,
                ], typstEnv)
                positioned = true
              } catch {
                positioned = false
              }
            }
            if (!positioned) {
              reflowPages.push(index + 1)
              await writeFile(miniMd, chunks[index], 'utf8')
              await renderMarkdown(options.md2texScript, miniMd, miniPdf, {
                ...typstEnv,
                MATH_DESK_NO_TITLE: '1',
                MATH_DESK_PAPER: `${size[0] / 72},${size[1] / 72}`,
                MATH_DESK_FONTSIZE: fontClass,
              })
            }
            parts.push(miniPdf)
          }
          await capture(join(options.toolsDir, 'pdf_merge.py'), [options.overlayPath, ...parts])
          state.overlay = basename(options.overlayPath)
          // The overlay is only positionally aligned when every page came from
          // its block boxes. Say so instead of letting the boxes look broken.
          if (reflowPages.length > 0) state.overlayReflowPages = reflowPages
        } catch (error) {
          // The overlay PDF is optional; the natural reading PDF still exists.
          // Say why it is missing instead of silently falling back next time.
          state.overlayError = String(error !== null && error !== undefined && error.message ? error.message : error).slice(0, 400)
        }
      }
      const title = basename(options.outPath, '.pdf').replace(/_translated$/i, '')
      // The reading PDF also uses the chapter's own paper size and body size, so
      // the bilingual columns read at the same scale on both sides.
      let paper = ''
      let fontClass = ''
      if (typeof options.toolsDir === 'string') {
        try {
          const sizes = JSON.parse(await capture(join(options.toolsDir, 'pdf_pagesizes.py'), [options.source]))
          const size = Array.isArray(sizes) ? sizes[0] : null
          if (Array.isArray(size) && size.length === 2) paper = `${size[0] / 72},${size[1] / 72}`
        } catch {
          paper = ''
        }
        try {
          fontClass = fontClassOf(Number(JSON.parse(await capture(join(options.toolsDir, 'pdf_fontsize.py'), [options.source]))) || 0)
        } catch {
          fontClass = ''
        }
      }
      const markdownPath = join(tmpdir(), `${title}.md`)
      await writeFile(markdownPath, markdown, 'utf8')
      try {
        await renderMarkdown(
          options.md2texScript,
          markdownPath,
          options.outPath,
          {
            ...typstEnv,
            // The translated pages keep the book's headings; a generated one
            // would print the chapter's file name on top of page 1.
            MATH_DESK_NO_TITLE: '1',
            // Same heading hierarchy/size policy as rebuild-translated.
            MATH_DESK_TRANSLATED_READING: '1',
            ...(paper === '' ? {} : { MATH_DESK_PAPER: paper }),
            ...(fontClass === '' ? {} : { MATH_DESK_FONTSIZE: fontClass }),
          }
        )
      } finally {
        await rm(markdownPath, { force: true })
      }
      state.status = 'done'
      state.pdf = basename(options.outPath)
      // The chapter list says which language a translation is in; the PDF name
      // cannot, and job records are prunable, so keep one small sidecar beside
      // the per-page cache (the cleanup keeps it with page-NNN.md).
      if (typeof options.cacheDir === 'string' && options.cacheDir !== '') {
        await writeFile(
          join(options.cacheDir, 'translation-target.json'),
          JSON.stringify({ format: 1, target: options.target, updatedAt: Date.now() }),
          'utf8',
        ).catch(() => {})
      }
    } catch (error) {
      state.status = 'error'
      state.error = String(error !== null && error !== undefined && error.message ? error.message : error)
      if (savedMarkdown !== '') {
        const keep = join(options.jobDir, `${jobId}.md`)
        await writeFile(keep, savedMarkdown, 'utf8').catch(() => {})
        state.error = `${state.error}（译文已保留：${keep}）`
      }
    } finally {
      await save()
      if (temporary !== null) await rm(temporary, { recursive: true, force: true })
    }
  })()

  return jobId
}
