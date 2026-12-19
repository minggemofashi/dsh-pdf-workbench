/**
 * HTML cache of the chapter textbook-exercise page (片 B, 2026-12-19).
 *
 * A's exercise service owns `<library>/.pdfdesk/exercises/<book>/<code>/index.json`.
 * This service renders that index into the one chapter page and caches the
 * result beside it:
 *
 *   chapter.html       the complete self-contained document
 *   bank.meta.json     { format, renderer, indexHash, htmlHash, theme, renderKey, generatedAt }
 *
 * A cached page is reused only when every fact that shaped it still matches:
 * the index content hash (answers/metadata/questions are all in it), the
 * renderer version, the theme, the chapter/book titles and the book/code. The
 * HTML is verified against `htmlHash` before it is trusted, so a hand-edited or
 * half-written file is simply re-rendered (never served stale, never treated as
 * a user file — this folder is not `产物/`, so no user product can be lost).
 *
 * Writes are tmp+rename, HTML first and meta second: if the second rename
 * fails, the old meta no longer matches the new HTML and the next request
 * re-renders. Requests for one chapter are serialised (a small per-chapter
 * lock), so two concurrent themes/renderer versions can never interleave their
 * two files; a queued request re-checks the cache and reuses a just-written
 * page. `ensure` never rejects: it warns and answers `{ ok:false, error }`, and
 * the route reports one 500 without breaking the library.
 *
 * @module dsh-pdf-workbench/chapter-exercise-service
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  CHAPTER_BANK_RENDERER_VERSION,
  chapterExerciseSectionsOf,
  renderChapterExerciseHtml,
  renderChapterSectionHtml,
} from './chapter-exercise-bank.js'
import { chapterQuizDir, chapterQuizHash } from './exercise-quiz.js'
import { writeTextAtomic } from './exercise-page.js'

/** Schema of `bank.meta.json`. */
export const CHAPTER_BANK_META_FORMAT = 1

/** File name of the rendered chapter page. */
export const CHAPTER_BANK_HTML_NAME = 'chapter.html'

/** File name of the small cache descriptor beside it. */
export const CHAPTER_BANK_META_NAME = 'bank.meta.json'

/** Subfolder holding one mature old-bank homepage per canonical section. */
export const CHAPTER_BANK_SECTIONS_DIR = 'sections'

/** A plain object record (never null and never an array). */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or '' for anything else. */
function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** SHA-256 of a UTF-8 string, as lowercase hex. */
function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** One line for a warning; never the chapter's text. */
function messageOf(error) {
  if (error === null || error === undefined) return 'unknown error'
  return isRecord(error) && typeof error.message === 'string' ? error.message : String(error)
}

/**
 * The two cache files of one chapter, beside its `index.json`.
 * @param {object | string} library - the active library (or its root).
 * @param {string} book - catalog book id.
 * @param {string} code - canonical chapter code.
 * @returns {{ dir: string, html: string, meta: string, sections: string } | null} the paths, or null for an unusable segment.
 */
export function chapterExercisePaths(library, book, code) {
  const dir = chapterQuizDir(library, book, code)
  if (dir === '') return null
  return {
    dir,
    html: join(dir, CHAPTER_BANK_HTML_NAME),
    meta: join(dir, CHAPTER_BANK_META_NAME),
    sections: join(dir, CHAPTER_BANK_SECTIONS_DIR),
  }
}

/**
 * The identity of one rendered page. Everything that can change the bytes
 * (other than the index content itself, which is its own hash) is in here:
 * renderer version, theme, book/code and the two titles printed in the page.
 * `assetDir` is deliberately absent: it can only affect inlined local images,
 * and exercise statements do not carry images; putting an absolute path into
 * the cache key would make a copied library rebuild for no reason.
 * @param {{ renderer: number, indexHash: string, theme: string, bookTitle: string, chapterTitle: string, book: string, code: string }} input - the facts.
 * @returns {string} lowercase hex identity.
 */
export function chapterExerciseRenderKey(input) {
  return sha256(JSON.stringify([
    CHAPTER_BANK_META_FORMAT,
    input.renderer,
    input.indexHash,
    input.theme,
    input.bookTitle,
    input.chapterTitle,
    input.book,
    input.code,
  ]))
}

/**
 * Parse one `bank.meta.json` body. A missing/foreign/incomplete file reads as
 * null, which makes the caller re-render and rewrite the pair.
 * @param {unknown} text - the file's content.
 * @returns {{ format: number, renderer: number, indexHash: string, htmlHash: string, theme: string, renderKey: string, generatedAt: string } | null} the descriptor.
 */
export function parseChapterBankMeta(text) {
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (parsed.format !== CHAPTER_BANK_META_FORMAT) return null
  if (!Number.isInteger(parsed.renderer) || parsed.renderer < 1) return null
  for (const key of ['indexHash', 'htmlHash', 'renderKey']) {
    if (typeof parsed[key] !== 'string' || !/^[0-9a-f]{64}$/u.test(parsed[key])) return null
  }
  return {
    format: CHAPTER_BANK_META_FORMAT,
    renderer: parsed.renderer,
    indexHash: parsed.indexHash,
    htmlHash: parsed.htmlHash,
    theme: parsed.theme === 'dark' ? 'dark' : 'light',
    renderKey: parsed.renderKey,
    generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : '',
  }
}

/**
 * Build the chapter HTML service.
 * @param {{ render?: Function, renderSection?: Function, rendererVersion?: number, warn?: (message: string) => void, now?: () => string }} [options] - injectable renderers/version for tests, a logger and a clock.
 * @returns {{ ensure: (input: object) => Promise<object>, idle: () => Promise<void> }} the service (`ensure` never rejects).
 */
export function createChapterExerciseService(options = {}) {
  const config = isRecord(options) ? options : {}
  const render = typeof config.render === 'function' ? config.render : renderChapterExerciseHtml
  const renderSection = typeof config.renderSection === 'function' ? config.renderSection : renderChapterSectionHtml
  const requestedRenderer = Number(config.rendererVersion)
  const renderer = Number.isInteger(requestedRenderer) && requestedRenderer >= 1
    ? requestedRenderer
    : CHAPTER_BANK_RENDERER_VERSION
  const now = typeof config.now === 'function' ? config.now : () => new Date().toISOString()

  function warn(message) {
    try {
      if (typeof config.warn === 'function') config.warn(message)
      else if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn(message)
    } catch {
      // ignore
    }
  }

  /** Per-chapter gates: one render/write at a time for the same files. */
  const locks = new Map()

  /**
   * Run `task` exclusively for one chapter. Every later caller waits for the
   * previous one; a failed task releases the gate so the next request retries.
   * @param {string} key - chapter key.
   * @param {() => Promise<object>} task - the work.
   * @returns {Promise<object>} the task's result.
   */
  async function withLock(key, task) {
    const prior = locks.get(key) ?? Promise.resolve()
    let release = () => {}
    const gate = new Promise(resolve => { release = resolve })
    const chain = prior.then(() => gate)
    locks.set(key, chain)
    await prior.catch(() => {})
    try {
      return await task()
    } finally {
      release()
      if (locks.get(key) === chain) locks.delete(key)
    }
  }

  /**
   * Return (and cache) one chapter's page for an index that is already on disk.
   * @param {{ library: object, book: string, code: string, index: object, bookTitle?: string, chapterTitle?: string, theme?: 'light'|'dark', assetDir?: string, inlineFonts?: boolean }} input - the chapter, its canonical index and display facts.
   * @returns {Promise<{ ok: true, html: string, htmlHash: string, path: string, metaPath: string, renderer: number, indexHash: string, theme: string, written: boolean } | { ok: false, book: string, code: string, error: string }>} the result.
   */
  async function ensure(input) {
    const value = isRecord(input) ? input : {}
    const book = trimOf(value.book)
    const code = trimOf(value.code)
    const fail = error => ({ ok: false, book, code, error })
    if (book === '' || code === '') {
      warn(`[pdfdesk:chapter-exercises] skipped ${book || '?'}/${code || '?'}: invalid chapter`)
      return fail('invalid chapter')
    }
    const paths = chapterExercisePaths(value.library, book, code)
    if (paths === null) {
      warn(`[pdfdesk:chapter-exercises] skipped ${book}/${code}: unusable chapter path`)
      return fail('invalid chapter')
    }
    if (!isRecord(value.index)) {
      warn(`[pdfdesk:chapter-exercises] skipped ${book}/${code}: missing index`)
      return fail('missing index')
    }
    const index = value.index
    const indexHash = chapterQuizHash(index)
    const theme = value.theme === 'dark' ? 'dark' : 'light'
    const bookTitle = trimOf(value.bookTitle)
    const chapterTitle = trimOf(value.chapterTitle)
    const renderKey = chapterExerciseRenderKey({ renderer, indexHash, theme, bookTitle, chapterTitle, book, code })
    const sectionTargets = chapterExerciseSectionsOf(index).map(target => ({
      ...target,
      path: join(paths.sections, target.fileName),
    }))
    const sectionRefs = () => sectionTargets.map(target => ({ sectionId: target.sectionId, path: target.path }))

    return withLock(`${book}\u0000${code}`, async () => {
      try {
        await mkdir(paths.dir, { recursive: true })
        const cachedMeta = parseChapterBankMeta(await readFile(paths.meta, 'utf8').catch(() => null))
        if (cachedMeta !== null
          && cachedMeta.renderer === renderer
          && cachedMeta.indexHash === indexHash
          && cachedMeta.theme === theme
          && cachedMeta.renderKey === renderKey) {
          const cachedHtml = await readFile(paths.html, 'utf8').catch(() => null)
          if (typeof cachedHtml === 'string' && sha256(cachedHtml) === cachedMeta.htmlHash) {
            const cachedSections = await Promise.all(sectionTargets.map(target =>
              readFile(target.path, 'utf8').then(text => typeof text === 'string' && text !== '').catch(() => false)))
            if (cachedSections.every(Boolean)) {
            return {
              ok: true,
              html: cachedHtml,
              htmlHash: cachedMeta.htmlHash,
              path: paths.html,
              metaPath: paths.meta,
              renderer,
              indexHash,
              theme,
              sections: sectionRefs(),
              written: false,
            }
            }
          }
        }
        const html = await render(index, {
          bookTitle,
          chapterTitle,
          book,
          code,
          theme,
          assetDir: typeof value.assetDir === 'string' ? value.assetDir : '',
          inlineFonts: value.inlineFonts !== false,
        })
        if (typeof html !== 'string' || html.trim() === '') throw new Error('renderer returned no HTML')
        const htmlHash = sha256(html)
        await mkdir(paths.sections, { recursive: true })
        const sectionHtml = []
        for (const target of sectionTargets) {
          const rendered = await renderSection(index, target.sectionId, {
            bookTitle,
            chapterTitle,
            book,
            code,
            theme,
            assetDir: typeof value.assetDir === 'string' ? value.assetDir : '',
            inlineFonts: value.inlineFonts !== false,
          })
          if (typeof rendered !== 'string' || rendered.trim() === '') throw new Error(`section renderer returned no HTML: ${target.sectionId}`)
          sectionHtml.push(rendered)
        }
        const meta = {
          format: CHAPTER_BANK_META_FORMAT,
          renderer,
          indexHash,
          htmlHash,
          theme,
          renderKey,
          generatedAt: now(),
        }
        // HTML first, then the descriptor: a crash in between leaves the old
        // descriptor pointing at a different index/hash, so the pair cannot be
        // mistaken for a valid cache entry.
        await writeTextAtomic(paths.html, html)
        for (let at = 0; at < sectionTargets.length; at += 1) {
          await writeTextAtomic(sectionTargets[at].path, sectionHtml[at])
        }
        await writeTextAtomic(paths.meta, `${JSON.stringify(meta, null, 2)}\n`)
        return {
          ok: true,
          html,
          htmlHash,
          path: paths.html,
          metaPath: paths.meta,
          renderer,
          indexHash,
          theme,
          sections: sectionRefs(),
          written: true,
        }
      } catch (error) {
        const message = messageOf(error)
        warn(`[pdfdesk:chapter-exercises] render failed for ${book}/${code}: ${message}`)
        return fail(message)
      }
    })
  }

  /** Resolve when no chapter gate is held (tests; the route never waits on it). */
  async function idle() {
    for (let round = 0; round < 20; round += 1) {
      const pending = [...locks.values()]
      if (pending.length === 0) return
      await Promise.all(pending.map(item => item.catch(() => {})))
    }
  }

  return { ensure, idle }
}
