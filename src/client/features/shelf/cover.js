/**
 * Book covers: the URL, the cache, the recipe, and the painted plate.
 *
 * A cover is content-derived: the Host serves the first page (or a saved PNG),
 * the browser samples it for a palette, and `paintContentCover` draws the plate
 * from that palette and the book's own words. The recipe is cached in
 * `localStorage` so a repaint is cheap, and rendered data URLs live in a small
 * in-memory map keyed by book id.
 * @module dsh-pdf-workbench/client/features/shelf/cover
 */

import { COVER_RECIPE_CACHE_KEY, COVERS_KEY } from '../../shared/storage-keys.js'
import { translate } from '../../shared/locale.js'
import { trace } from '../../shared/trace.js'
import { bookPageTotal } from '../../shared/books.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { h, useState, useEffect, useRef } from '../../shared/react.js'

    /** Rendered cover data URLs by book id; a null entry is "this book has none". */
    const coverCache = new Map()

    /**
     * Two cover jobs at a time: a shelf of a hundred books must not open a
     * hundred PDFs at once, but one-at-a-time made the shelf visibly crawl.
     * The selected card's page-one peek jumps the background queue.
     */
    const COVER_CONCURRENCY = 2

    let coverActive = 0

    const coverWaiting = []

    /**
     * Run one cover job under the shared concurrency cap.
     * @template T
     * @param {() => T | Promise<T>} task - the job.
     * @param {boolean} [priority] - run before background cover jobs.
     * @returns {Promise<T>} the job's result.
     */
    function coverSlot(task, priority) {
      return new Promise((resolve, reject) => {
        const run = () => {
          coverActive += 1
          Promise.resolve().then(task).then(resolve, reject).finally(() => {
            coverActive -= 1
            const next = coverWaiting.shift()
            if (next !== undefined) next()
          })
        }
        if (coverActive < COVER_CONCURRENCY && coverWaiting.length === 0) run()
        else if (priority === true) coverWaiting.unshift(run)
        else coverWaiting.push(run)
      })
    }

    /**
     * The address of a cover image: the user's own `封面/<book>.<ext>` when the
     * host has one, otherwise the studio's saved `封面/生成/<book>.jpg`.
     * @param {object} book - catalog book row.
     * @param {number} [rev] - a cache-busting revision after a fresh save.
     * @returns {string} the URL.
     */
    function coverUrlFor(book, rev) {
      const url = new URL(`pdfdesk/cover?book=${encodeURIComponent(book.id)}`, document.baseURI)
      if (typeof rev === 'number' && rev > 0) url.searchParams.set('rev', rev.toString(36))
      return url.href
    }

    /**
     * Covers changed in this session, so a remount shows the new state before
     * the next bootstrap arrives: `{ has, generated, rev }` per book id.
     * Entries are scoped to the active library, so switching libraries cannot
     * hand one library's cover to a same-named book in another.
     */
    const coverOverrides = new Map()

    /** The library the bootstrap props belong to. */
    let coverLibraryId = ''

    /** @param {string} bookId - book id. @returns {string} the override key. */
    function coverOverrideKey(bookId) {
      return `${coverLibraryId}\u0000${String(bookId)}`
    }

    /**
     * The effective cover facts for one book: an override set earlier in this
     * session wins over the bootstrap props.
     * @param {string} bookId - book id.
     * @param {{ hasCover?: boolean, generated?: boolean }} props - bootstrap facts.
     * @returns {{ has: boolean, generated: boolean, user: boolean, rev: number }} facts.
     */
    function coverFactsOf(bookId, props) {
      const override = coverOverrides.get(coverOverrideKey(bookId))
      const has = override === undefined ? props.hasCover === true : override.has
      const generated = override === undefined ? props.generated === true : override.generated
      return { has, generated, user: has && !generated, rev: override === undefined ? 0 : override.rev }
    }

    /**
     * Remember a cover change until the next bootstrap replaces it.
     * @param {string} bookId - book id.
     * @param {boolean} has - whether a cover file exists now.
     * @param {boolean} generated - whether that cover is the studio's JPEG.
     * @param {number} rev - cache-busting revision.
     * @returns {void}
     */
    function rememberCoverFacts(bookId, has, generated, rev) {
      coverOverrides.set(coverOverrideKey(bookId), { has, generated, rev })
    }

    /**
     * Save or remove the one cover the studio painted for a book.
     * @param {string} bookId - book id.
     * @param {string|null} data - a JPEG data URL, or null to remove the file.
     * @returns {Promise<{ url?: string }>} the host's answer.
     */
    async function writeGeneratedCover(bookId, data) {
      const response = await window.fetch(new URL('pdfdesk/cover-generate', document.baseURI).href, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data === null ? { book: bookId, remove: true } : { book: bookId, data }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload === null || payload.ok !== true) {
        const message = payload !== null && typeof payload === 'object' && payload.error !== null && typeof payload.error === 'object'
          ? payload.error.message
          : ''
        throw new Error(typeof message === 'string' && message !== '' ? message : `HTTP ${response.status}`)
      }
      return payload
    }

    /**
     * Render a book's first page into a small JPEG. The shelf otherwise has no
     * image of the book; the split PDF is the cheapest source of one.
     * @param {object} book - catalog book row.
     * @returns {Promise<string | null>} a data URL, or null when the book has no PDF.
     */
    async function renderBookCover(book) {
      const chapters = Array.isArray(book.chapters)
        ? book.chapters.filter(chapter => typeof chapter.file === 'string' && chapter.file !== '')
        : []
      if (chapters.length === 0) return null
      const first = chapters.find(chapter => chapter.code === 'c00') ?? chapters[0]
      const lib = await loadPdfjs()
      const url = new URL(`pdfdesk/pdf?book=${encodeURIComponent(book.id)}&code=${encodeURIComponent(first.code)}`, document.baseURI).href
      const task = lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() })
      try {
        const doc = await task.promise
        const page = await doc.getPage(1)
        const viewport = page.getViewport({ scale: Math.min(3, Math.max(0.2, 360 / page.getViewport({ scale: 1 }).width)) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
        return canvas.toDataURL('image/jpeg', 0.82)
      } finally {
        try { void Promise.resolve(task.destroy()).catch(() => {}) } catch { /* already gone */ }
      }
    }

    /** Content covers, one painted recipe per book per library per session. */
    const contentCoverCache = new Map()

    /**
     * Painted recipes survive a reload in localStorage. This is a disposable
     * speed cache, not the source of truth: saved covers are still files under
     * `封面/生成/`, and clearing this key only costs one repaint. The key
     * carries the painter version and the metadata the painting reads, so a
     * renamed book or a changed page count misses instead of showing stale art.
     * Bump the `v3` suffix whenever `paintContentCover`/`buildCoverRecipe`
     * change what the same recipe draws.
     */
    const COVER_RECIPE_CACHE_LIMIT = 160

    const coverRecipeCache = new Map()

    let coverRecipeCacheLoaded = false

    let coverRecipeCacheTimer = null

    /** Strictly increasing recency: a burst of covers can share one Date.now(). */
    let coverRecipeClock = 0

    /**
     * A monotonic timestamp for cache recency.
     * @returns {number} unique-per-write milliseconds.
     */
    function nextCoverRecipeAt() {
      coverRecipeClock = Math.max(Date.now(), coverRecipeClock + 1)
      return coverRecipeClock
    }

    /**
     * Cache key for one book's default cover.
     * @param {object} book - catalog book row.
     * @returns {string} versioned, library-scoped key.
     */
    function coverRecipeKeyOf(book) {
      return `${coverLibraryId}\u0000${book.id}\u0000${String(book.title)}\u0000${String(book.author ?? '')}\u0000${bookPageTotal(book)}`
    }

    /**
     * Whether a parsed recipe is safe to paint (a corrupt cache entry must not
     * poison the shelf).
     * @param {unknown} recipe - parsed value.
     * @returns {boolean} true when the shape matches painter v2.
     */
    function coverRecipeUsable(recipe) {
      if (recipe === null || typeof recipe !== 'object') return false
      // The cache is untyped JSON; this cast names only what the guard reads,
      // every field staying `unknown` until the checks below prove it.
      const item = /** @type {{ v?: unknown, seed?: unknown, paper?: unknown, ink?: unknown, accent?: unknown, bands?: unknown, sentences?: unknown, figure?: { url?: unknown } | null }} */ (recipe)
      return item.v === 2
        && Number.isFinite(item.seed)
        && Array.isArray(item.paper) && item.paper.length === 3 && item.paper.every(Number.isFinite)
        && Array.isArray(item.ink) && item.ink.length === 3 && item.ink.every(Number.isFinite)
        && Array.isArray(item.accent) && item.accent.length === 3 && item.accent.every(Number.isFinite)
        && Array.isArray(item.bands)
        && Array.isArray(item.sentences)
        && (item.figure === null || (item.figure !== null && typeof item.figure === 'object' && typeof item.figure.url === 'string'))
    }

    /** Read the recipe cache once, dropping anything that no longer parses. */
    function loadCoverRecipeCache() {
      if (coverRecipeCacheLoaded) return
      coverRecipeCacheLoaded = true
      try {
        const raw = window.localStorage.getItem(COVER_RECIPE_CACHE_KEY)
        const parsed = raw === null ? null : JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
        for (const [key, value] of Object.entries(parsed)) {
          if (value === null || typeof value !== 'object') continue
          if (!coverRecipeUsable(value.recipe)) continue
          coverRecipeCache.set(key, { recipe: value.recipe, at: Number(value.at) || 0 })
        }
      } catch {
        // corrupt or unavailable storage: paint from the PDF as before
      }
    }

    /** Write the recipe cache now (called by the debounce timer). */
    function persistCoverRecipeCache() {
      coverRecipeCacheTimer = null
      const write = () => window.localStorage.setItem(COVER_RECIPE_CACHE_KEY, JSON.stringify(Object.fromEntries(coverRecipeCache)))
      try {
        write()
      } catch {
        // Quota is the common failure: keep the newest half and try once more.
        try {
          const newest = [...coverRecipeCache.entries()]
            .sort((left, right) => right[1].at - left[1].at)
            .slice(0, Math.max(1, Math.floor(coverRecipeCache.size / 2)))
          coverRecipeCache.clear()
          for (const [key, entry] of newest) coverRecipeCache.set(key, entry)
          write()
        } catch {
          // disabled storage: the in-memory cache still works this session
        }
      }
    }

    /** Coalesce cache writes: one JSON write per burst, not one per book. */
    function scheduleCoverRecipeCacheWrite() {
      if (coverRecipeCacheTimer !== null) return
      coverRecipeCacheTimer = window.setTimeout(persistCoverRecipeCache, 500)
    }

    /**
     * Remember one freshly painted default cover.
     * @param {string} key - `coverRecipeKeyOf`.
     * @param {object} recipe - painter v2 recipe.
     * @returns {void}
     */
    function rememberCoverRecipe(key, recipe) {
      loadCoverRecipeCache()
      coverRecipeCache.set(key, { recipe, at: nextCoverRecipeAt() })
      if (coverRecipeCache.size > COVER_RECIPE_CACHE_LIMIT) {
        const oldest = [...coverRecipeCache.entries()].sort((left, right) => left[1].at - right[1].at)
        const drop = coverRecipeCache.size - COVER_RECIPE_CACHE_LIMIT
        for (let index = 0; index < drop; index += 1) coverRecipeCache.delete(oldest[index][0])
      }
      scheduleCoverRecipeCacheWrite()
    }

    /**
     * One cached recipe, or null when it is missing/corrupt.
     * @param {string} key - `coverRecipeKeyOf`.
     * @returns {object|null} the recipe.
     */
    function cachedCoverRecipe(key) {
      loadCoverRecipeCache()
      const entry = coverRecipeCache.get(key)
      if (entry === undefined) return null
      if (!coverRecipeUsable(entry.recipe)) {
        coverRecipeCache.delete(key)
        return null
      }
      return entry.recipe
    }

    /** Average RGB of a list of { r, g, b } samples. */
    function coverAverageColor(samples) {
      let r = 0
      let g = 0
      let b = 0
      for (const sample of samples) {
        r += sample.r
        g += sample.g
        b += sample.b
      }
      const count = Math.max(1, samples.length)
      return [Math.round(r / count), Math.round(g / count), Math.round(b / count)]
    }

    /** Linear blend between two RGB triples. */
    function coverMix(from, to, weight) {
      return [
        Math.round(from[0] + (to[0] - from[0]) * weight),
        Math.round(from[1] + (to[1] - from[1]) * weight),
        Math.round(from[2] + (to[2] - from[2]) * weight),
      ]
    }

    /** Load one image element, rejecting when the data URL cannot decode. */
    function loadCoverImage(src) {
      return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('cover image decode failed'))
        image.src = src
      })
    }

    /** FNV-1a over a book id: the default cover is stable per book. */
    function coverSeedOf(text) {
      let value = 2166136261
      for (const char of String(text || '')) {
        value ^= char.charCodeAt(0)
        value = Math.imul(value, 16777619)
      }
      return value >>> 0 || 1
    }

    /** mulberry32: deterministic placement for a given seed. */
    function coverRng(seed) {
      let state = seed >>> 0 || 1
      return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let value = state
        value = Math.imul(value ^ (value >>> 15), value | 1)
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296
      }
    }

    /** One release of the studio kept recipes in localStorage; saved covers are files now. */
    let legacyCoverRecipesCleared = false

    function clearLegacyCoverRecipes() {
      if (legacyCoverRecipesCleared) return
      legacyCoverRecipesCleared = true
      try {
        window.localStorage.removeItem(COVERS_KEY)
      } catch {
        // storage unavailable: nothing to clear
      }
    }

    /** Split pdf.js text content into printed lines, top to bottom. */
    function coverTextLines(content) {
      const items = content !== null && content !== undefined && Array.isArray(content.items) ? content.items : []
      const groups = []
      for (const item of items) {
        if (item === null || item === undefined || typeof item.str !== 'string' || item.str.trim() === '') continue
        const y = Array.isArray(item.transform) ? Number(item.transform[5]) || 0 : 0
        let group = groups.find(candidate => Math.abs(candidate.y - y) <= 2)
        if (group === undefined) {
          group = { y, items: [] }
          groups.push(group)
        }
        group.items.push(item)
      }
      return groups
        .sort((left, right) => right.y - left.y)
        .map(group => group.items
          .sort((left, right) => Number(left.transform[4]) - Number(right.transform[4]))
          .map(item => item.str)
          .join('')
          .replace(/\s+/g, ' ')
          .trim())
        .filter(line => line.length >= 6)
    }

    /** Turn printed lines into readable sentences for the cover. */
    function coverSentences(lines) {
      const sentences = []
      for (const line of lines) {
        const pieces = String(line).split(/(?<=[。！？；!?;])\s*/)
        for (const piece of pieces) {
          const text = piece.trim()
          if (text.length < 10) continue
          if (text.length <= 44) sentences.push(text)
          else for (let index = 0; index < text.length; index += 30) sentences.push(text.slice(index, index + 30))
        }
      }
      return sentences.slice(0, 18)
    }

    /**
     * Read paper, ink, the page's row rhythm and (optionally) a dense figure
     * from one rendered page. Everything the painter needs, image-free.
     */
    function analyzeCoverImage(image, seed) {
      const width = 64
      const height = 86
      const analysis = document.createElement('canvas')
      analysis.width = width
      analysis.height = height
      const context = analysis.getContext('2d', { willReadFrequently: true })
      if (context === null) return null
      context.drawImage(image, 0, 0, width, height)
      const pixels = context.getImageData(0, 0, width, height).data
      const rowInk = new Array(height).fill(0)
      const inkGrid = Array.from({ length: height }, () => new Array(width).fill(0))
      const samples = []
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = (y * width + x) * 4
          const r = pixels[index]
          const g = pixels[index + 1]
          const b = pixels[index + 2]
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b
          rowInk[y] += (255 - luminance) / 255
          inkGrid[y][x] = (255 - luminance) / 255
          samples.push({ r, g, b, luminance })
        }
      }
      samples.sort((left, right) => left.luminance - right.luminance)
      const ink = coverAverageColor(samples.slice(0, Math.max(1, Math.floor(samples.length * 0.1))))
      const paper = coverAverageColor(samples.slice(-Math.max(1, Math.floor(samples.length * 0.35))))
      const inkLum = 0.299 * ink[0] + 0.587 * ink[1] + 0.114 * ink[2]
      const paperLum = 0.299 * paper[0] + 0.587 * paper[1] + 0.114 * paper[2]
      const inkRgb = inkLum > 150 ? [31, 28, 24] : inkLum > 90 ? coverMix(ink, [24, 21, 18], 0.5) : ink
      const paperRgb = paperLum < 170 ? coverMix(paper, [246, 243, 236], 0.7) : paper
      const coverPaper = coverMix(paperRgb, [246, 241, 231], 0.45)
      const maxRow = Math.max(1, ...rowInk)
      const rhythm = rowInk.map(value => value / maxRow)
      const bands = Array.from({ length: 48 }, (_, index) => rhythm[Math.min(rhythm.length - 1, Math.floor((index / 48) * rhythm.length))] || 0)

      const accents = [[163, 58, 42], [49, 85, 107], [122, 90, 46], [60, 107, 74], [107, 63, 94]]
      const accent = accents[seed % accents.length]

      // A dense block is a figure/formula; crop it as a small plate.
      let figure = null
      let figureScore = 0
      let figureCell = null
      for (let gy = 0; gy <= height - 14; gy += 3) {
        for (let gx = 0; gx <= width - 14; gx += 3) {
          let inkSum = 0
          let inkedRows = 0
          for (let y = gy; y < gy + 14; y += 1) {
            let rowSum = 0
            for (let x = gx; x < gx + 14; x += 1) rowSum += inkGrid[y][x]
            if (rowSum > 1.6) inkedRows += 1
            inkSum += rowSum
          }
          const density = inkSum / 196
          if (density < 0.3) continue
          const score = density * (inkedRows / 14)
          if (score > figureScore) {
            figureScore = score
            figureCell = { gx, gy }
          }
        }
      }
      if (figureCell !== null && figureScore > 0.26) {
        const gx = Math.max(0, figureCell.gx - 2)
        const gy = Math.max(0, figureCell.gy - 2)
        const gw = Math.min(width - gx, 18)
        const gh = Math.min(height - gy, 18)
        const figureX = (gx / width) * image.width
        const figureY = (gy / height) * image.height
        const figureW = (gw / width) * image.width
        const figureH = (gh / height) * image.height
        if (figureW > image.width * 0.06 && figureH > image.height * 0.04) {
          const plate = document.createElement('canvas')
          plate.width = 180
          plate.height = Math.max(1, Math.round(180 * (figureH / figureW)))
          const plateContext = plate.getContext('2d')
          if (plateContext !== null) {
            plateContext.drawImage(image, figureX, figureY, figureW, figureH, 0, 0, plate.width, plate.height)
            figure = { url: plate.toDataURL('image/jpeg', 0.82), ratio: figureH / figureW }
          }
        }
      }
      return { paper: coverPaper, ink: inkRgb, accent, bands, figure }
    }

    /** Render one page of one chapter and read its printed lines. */
    async function coverPageSource(book, chapter, seed) {
      const lib = await loadPdfjs()
      const url = new URL(`pdfdesk/pdf?book=${encodeURIComponent(book.id)}&code=${encodeURIComponent(chapter.code)}`, document.baseURI).href
      const task = lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() })
      try {
        const doc = await task.promise
        const total = Math.max(1, Number(doc.numPages) || 1)
        const random = coverRng(seed)
        const startPage = Math.min(total, Math.max(1, Math.round(total * (0.12 + random() * 0.66))))
        const candidates = [startPage]
        for (const step of [1, -1, 2, -2]) {
          const next = startPage + step
          if (next >= 1 && next <= total && !candidates.includes(next)) candidates.push(next)
        }
        let source = null
        for (const pageNumber of candidates.slice(0, 3)) {
          const page = await doc.getPage(pageNumber)
          const base = page.getViewport({ scale: 1 })
          // 360px is enough for palette/bands and the small figure plate, and
          // renders roughly 2.4× faster than the old 560px analysis page.
          const viewport = page.getViewport({ scale: Math.min(3, Math.max(0.2, 360 / base.width)) })
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.floor(viewport.width))
          canvas.height = Math.max(1, Math.floor(viewport.height))
          const context = canvas.getContext('2d')
          await page.render({ canvasContext: context, viewport }).promise
          const content = await page.getTextContent()
          // Hand the canvas itself to the analyzer: no JPEG encode + <img>
          // decode round-trip for every book on the shelf.
          source = { canvas, lines: coverTextLines(content), pageNumber, total }
          if (source.lines.length > 0) break
        }
        return source
      } finally {
        try { void Promise.resolve(task.destroy()).catch(() => {}) } catch { /* already gone */ }
      }
    }

    /**
     * Build one cover recipe. A deterministic seed makes the default cover
     * stable; a fresh seed is the "random refresh".
     * @param {object} book - the book row.
     * @param {number} seed - the recipe seed.
     * @returns {Promise<object|null>} the recipe, or null when the book has no PDF.
     */
    async function buildCoverRecipe(book, seed) {
      const chapters = Array.isArray(book.chapters)
        ? book.chapters.filter(chapter => typeof chapter.file === 'string' && chapter.file !== '')
        : []
      if (chapters.length === 0) return null
      const pool = chapters.filter(chapter => chapter.code !== 'c00')
      const candidates = pool.length > 0 ? pool : chapters
      const random = coverRng(seed)
      const chapter = candidates[Math.floor(random() * candidates.length)] ?? candidates[0]
      const source = await coverPageSource(book, chapter, seed)
      if (source === null || source.canvas === null) return null
      const analysis = analyzeCoverImage(source.canvas, seed)
      if (analysis === null) return null
      return {
        v: 2,
        seed,
        chapter: chapter.code,
        page: source.pageNumber,
        sentences: coverSentences(source.lines),
        paper: analysis.paper,
        ink: analysis.ink,
        accent: analysis.accent,
        bands: analysis.bands,
        figure: analysis.figure,
      }
    }

    /**
     * The author line on a generated cover: one line, centered, 15px shrunk to
     * 13px, then ellipsized on a character boundary. No author means no line —
     * the old `'PDF'` placeholder made every unnamed book look broken.
     * @param {string} text - the author (may be empty).
     * @param {CanvasRenderingContext2D} context - the cover context.
     * @param {number} maxWidth - the width the line may occupy.
     * @returns {{ text: string, size: number } | null} the line, or null when there is no author.
     */
    function coverAuthorLine(text, context, maxWidth) {
      const clean = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim()
      if (clean === '') return null
      for (const size of [15, 13]) {
        context.font = `400 ${size}px "SimSun", "Songti SC", serif`
        if (context.measureText(clean).width <= maxWidth) return { text: clean, size }
      }
      const characters = Array.from(clean)
      let cut = characters.length
      while (cut > 1) {
        const candidate = `${characters.slice(0, cut).join('')}…`
        if (context.measureText(candidate).width <= maxWidth) return { text: candidate, size: 13 }
        cut -= 1
      }
      return { text: `${characters[0]}…`, size: 13 }
    }

    /** Paint one recipe at 360×480: flat sentences, fixed title, optional plate. */
    async function paintContentCover(recipe, meta) {
      const width = 360
      const height = 480
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (context === null) return ''
      const paper = recipe.paper
      const ink = recipe.ink
      const accent = recipe.accent
      const paperCss = `rgb(${paper[0]}, ${paper[1]}, ${paper[2]})`
      const inkCss = `rgb(${ink[0]}, ${ink[1]}, ${ink[2]})`
      context.fillStyle = paperCss
      context.fillRect(0, 0, width, height)
      const random = coverRng(recipe.seed ^ 0x9e3779b9)
      for (let index = 0; index < 1400; index += 1) {
        context.globalAlpha = 0.025
        context.fillStyle = ink[0] > 150 ? '#ffffff' : '#000000'
        context.fillRect(random() * width, random() * height, 1, 1)
      }
      context.globalAlpha = 1

      const titleCharacters = Array.from(String(meta.title || '?'))
      const clipped = titleCharacters.length > 18 ? `${titleCharacters.slice(0, 17).join('')}…` : titleCharacters.join('')
      const perLine = Math.ceil(Array.from(clipped).length / 2)
      const titleLines = Array.from(clipped).length <= 6
        ? [clipped]
        : [Array.from(clipped).slice(0, perLine).join(''), Array.from(clipped).slice(perLine).join('')].filter(Boolean)
      const longest = Math.max(1, ...titleLines.map(line => Array.from(line).length))
      const titleSize = Math.min(titleLines.length > 1 ? 36 : 42, Math.floor(304 / longest))
      // The last title line and the author sit at fixed heights, so a one-line
      // title and a two-line title still put every author and accent rule on the
      // same row across the shelf.
      const titleLastBaseline = 190
      const titleLineHeight = titleSize + 7
      const titleFirstBaseline = titleLastBaseline - (titleLines.length - 1) * titleLineHeight
      const titleTop = titleFirstBaseline - titleSize - 4
      // The author line (when there is one) sits where it always did; the rule
      // stays on the same row whether or not a book has an author.
      const authorLine = coverAuthorLine(meta.author, context, width - 80)
      const accentY = titleLastBaseline + 50

      // A figure plate is placed before the sentences, so printed lines never
      // run underneath it.
      let plate = null
      if (recipe.figure !== null && recipe.figure !== undefined && typeof recipe.figure.url === 'string') {
        const ratio = Math.max(0.35, Math.min(2.4, Number(recipe.figure.ratio) || 0.7))
        const plateWidth = Math.min(128, 150 / ratio)
        const plateHeight = plateWidth * ratio
        plate = {
          width: plateWidth,
          height: plateHeight,
          x: width - plateWidth - 30,
          y: height - plateHeight - 34,
        }
      }
      const plateBox = plate === null ? null : {
        x: plate.x - 8,
        y: plate.y - 8,
        w: plate.width + 16,
        h: plate.height + 16,
      }

      // Sentences are printed flat, scattered like bullets but never tilted.
      const placed = []
      const zones = [{ top: 24, bottom: titleTop - 12 }, { top: accentY + 16, bottom: height - 30 }]
      const sentences = Array.isArray(recipe.sentences) ? recipe.sentences.slice(0, 14) : []
      for (let index = 0; index < sentences.length; index += 1) {
        const text = String(sentences[index])
        const fontSize = 12 + Math.round(random() * 4)
        context.font = `400 ${fontSize}px "SimSun", "Songti SC", serif`
        const textWidth = context.measureText(text).width
        if (textWidth > width - 52) continue
        const zone = zones[index % 2]
        if (zone.bottom - zone.top < fontSize) continue
        let spot = null
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const x = 26 + random() * Math.max(1, width - 52 - textWidth)
          const y = zone.top + random() * Math.max(1, zone.bottom - zone.top - fontSize)
          const box = { x, y, w: textWidth, h: fontSize + 4 }
          if (placed.some(other => box.x < other.x + other.w + 4 && other.x < box.x + box.w + 4 && box.y < other.y + other.h + 2 && other.y < box.y + box.h + 2)) continue
          if (plateBox !== null && box.x < plateBox.x + plateBox.w && plateBox.x < box.x + box.w && box.y < plateBox.y + plateBox.h && plateBox.y < box.y + box.h) continue
          spot = box
          break
        }
        if (spot === null) continue
        placed.push(spot)
        context.globalAlpha = 0.24 + random() * 0.2
        context.fillStyle = inkCss
        context.textAlign = 'left'
        context.textBaseline = 'top'
        context.fillText(text, spot.x, spot.y)
      }
      context.globalAlpha = 1

      // Optional plate: a figure/formula, tipped in slightly askew.
      if (plate !== null) {
        try {
          const image = await loadCoverImage(recipe.figure.url)
          const plateW = plate.width
          const plateH = plate.height
          const plateX = plate.x
          const plateY = plate.y
          context.save()
          context.translate(plateX + plateW / 2, plateY + plateH / 2)
          context.rotate((((recipe.seed >>> 0) % 9) - 4) * 0.012)
          context.shadowColor = 'rgba(0, 0, 0, .26)'
          context.shadowBlur = 12
          context.shadowOffsetY = 5
          context.fillStyle = paperCss
          context.fillRect(-plateW / 2 - 4, -plateH / 2 - 4, plateW + 8, plateH + 8)
          context.shadowColor = 'transparent'
          context.drawImage(image, -plateW / 2, -plateH / 2, plateW, plateH)
          context.restore()
        } catch {
          // a broken plate never blocks the cover
        }
      }

      context.fillStyle = inkCss
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.font = `400 ${titleSize}px "SimSun", "Songti SC", serif`
      titleLines.forEach((line, index) => {
        context.fillText(line, width / 2 + 4, titleFirstBaseline + index * titleLineHeight)
      })
      if (authorLine !== null) {
        context.globalAlpha = 0.7
        context.font = `400 ${authorLine.size}px "SimSun", "Songti SC", serif`
        context.fillText(authorLine.text, width / 2 + 4, titleLastBaseline + 34)
        context.globalAlpha = 1
      }
      context.fillStyle = `rgb(${accent[0]}, ${accent[1]}, ${accent[2]})`
      context.fillRect(width / 2 - 21, accentY, 46, 2)

      const spineWidth = 9
      const spineTone = coverMix(paper, ink, 0.14)
      context.fillStyle = `rgb(${spineTone[0]}, ${spineTone[1]}, ${spineTone[2]})`
      context.fillRect(0, 0, spineWidth, height)
      for (let index = 0; index < 48; index += 1) {
        const value = Number((recipe.bands || [])[index]) || 0
        context.globalAlpha = 0.07 + value * 0.24
        context.fillStyle = inkCss
        context.fillRect(3, 14 + index * 9, 3, 1 + value * 2)
      }
      context.globalAlpha = 0.35
      context.fillRect(spineWidth, 0, 1, height)
      context.globalAlpha = 0.42
      context.font = '400 9px "Inter", "Segoe UI", sans-serif'
      context.textAlign = 'right'
      context.fillText(`${meta.pages || 0} 页`, width - 26, height - 16)
      context.globalAlpha = 1
      // Saved covers are JPEG files: small enough to travel in a backup, and
      // never the multi-megabyte PNG a 360×480 canvas would produce.
      return canvas.toDataURL('image/jpeg', 0.86)
    }

    /** Metadata a painter needs, kept out of the recipe. */
    function coverMetaOf(book) {
      return { title: book.title, author: book.author || '', pages: bookPageTotal(book) }
    }

    /**
     * Queue one cover render, reusing a cached result.
     * @param {object} book - catalog book row.
     * @returns {Promise<string | null>} a data URL or null.
     */
    function requestCover(book) {
      if (coverCache.has(book.id)) return Promise.resolve(coverCache.get(book.id))
      // The selected card's peek is interactive, so it goes ahead of the
      // background covers waiting in the same two-slot queue.
      return coverSlot(async () => {
        if (coverCache.has(book.id)) return coverCache.get(book.id)
        const data = await renderBookCover(book).catch(() => null)
        coverCache.set(book.id, data)
        return data
      }, true)
    }

    /**
     * One book's content cover, from the session map, the persistent recipe
     * cache, or (only on a miss) the PDF. Painting needs the whole chapter, so
     * misses go through the shared two-slot queue; a cache hit paints at once.
     * @param {object} book - catalog book row.
     * @returns {Promise<{ recipe: object, url: string } | null>} the painted cover, or null.
     */
    async function requestContentCover(book) {
      const key = coverRecipeKeyOf(book)
      if (contentCoverCache.has(key)) return contentCoverCache.get(key)
      const cached = cachedCoverRecipe(key)
      if (cached !== null) {
        try {
          const value = { recipe: cached, url: await paintContentCover(cached, coverMetaOf(book)) }
          contentCoverCache.set(key, value)
          trace('cover', 'cache', book.id)
          return value
        } catch {
          // A broken figure/data URL must fall back to a fresh recipe.
          coverRecipeCache.delete(key)
        }
      }
      return coverSlot(async () => {
        if (contentCoverCache.has(key)) return contentCoverCache.get(key)
        const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const recipe = await buildCoverRecipe(book, coverSeedOf(book.id))
        const value = recipe === null ? null : { recipe, url: await paintContentCover(recipe, coverMetaOf(book)) }
        if (value !== null) rememberCoverRecipe(key, recipe)
        contentCoverCache.set(key, value)
        const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started)
        trace('cover', 'build', book.id, `${elapsed}ms`, value === null ? 'empty' : 'ok')
        return value
      })
    }

    /**
     * One book's cover: the user's image when present, otherwise the first page of
     * its first PDF as a small JPEG, otherwise the lettered placeholder.
     * @param {{ book: object }} props - the book row.
     * @returns {import('react').ReactElement} the cover box.
     */
    /**
     * One book's cover: the user's own image when the library has one, otherwise
     * the cover studio's saved JPEG, otherwise a deterministic content cover.
     * Page one is available as a "is this the right book?" peek.
     * @param {{ book: object, hasCover?: boolean, generated?: boolean, selected?: boolean }} props - the book row and bootstrap facts.
     * @returns {import('react').ReactElement} the cover box.
     */
    function CoverView(props) {
      const book = props.book
      const mark = Array.from(String(book.title))[0] ?? '书'
      const [pageSrc, setPageSrc] = useState(() => coverCache.get(book.id) ?? null)
      const [cover, setCover] = useState(null)
      const [recipe, setRecipe] = useState(null)
      const [savedUrl, setSavedUrl] = useState('')
      const [facts, setFacts] = useState(() => coverFactsOf(book.id, props))
      const [studioOpen, setStudioOpen] = useState(false)
      const [studioRecipe, setStudioRecipe] = useState(null)
      const [studioCover, setStudioCover] = useState('')
      const [studioBusy, setStudioBusy] = useState(false)
      const [studioError, setStudioError] = useState('')
      const [showPage, setShowPage] = useState(false)
      const holderRef = useRef(null)
      const [inView, setInView] = useState(false)

      const userCover = facts.user
      const generatedCover = facts.has && facts.generated
      const contentCover = cover !== null || generatedCover

      // Off-screen cards must not open their PDFs on the first paint: only the
      // covers near the viewport enter the two-slot queue. A large shelf then
      // fills what the user can see instead of spending its time below the fold.
      useEffect(() => {
        if (typeof IntersectionObserver !== 'function') {
          setInView(true)
          return undefined
        }
        const node = holderRef.current
        if (node === null) {
          setInView(true)
          return undefined
        }
        const observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
            setInView(true)
            observer.disconnect()
          }
        }, { rootMargin: '320px 0px' })
        observer.observe(node)
        return () => observer.disconnect()
      }, [])

      useEffect(() => {
        clearLegacyCoverRecipes()
      }, [])

      // Bootstrap facts stay authoritative; an override only bridges the gap
      // between a save and the next bootstrap.
      useEffect(() => {
        setFacts(coverFactsOf(book.id, props))
      }, [book.id, props.hasCover, props.generated])

      useEffect(() => {
        setShowPage(props.selected === true && !userCover)
        if (props.selected !== true) setStudioOpen(false)
      }, [props.selected, userCover])

      // Page one is only needed for the peek: render it when the card is
      // selected instead of for every book on the shelf at once.
      useEffect(() => {
        if (props.selected !== true || pageSrc !== null) return undefined
        let cancelled = false
        void requestCover(book).then(data => {
          if (!cancelled && data !== null) setPageSrc(data)
        })
        return () => { cancelled = true }
      }, [book, props.selected, pageSrc])

      // Active cover: a saved file wins; otherwise paint the deterministic
      // default. A user image is never repainted over.
      useEffect(() => {
        if (userCover || generatedCover) {
          setSavedUrl(generatedCover ? coverUrlFor(book, facts.rev) : '')
          return undefined
        }
        if (!inView) return undefined
        let cancelled = false
        setSavedUrl('')
        setCover(null)
        setRecipe(null)
        void (async () => {
          try {
            const active = await requestContentCover(book)
            if (cancelled || active === null) return
            setRecipe(active.recipe)
            setCover(active.url)
          } catch {
            // A page that cannot be parsed leaves the raw first page in place.
            if (!cancelled) setCover(null)
          }
        })()
        return () => { cancelled = true }
      }, [book, userCover, generatedCover, facts.rev, inView])

      const showingPage = showPage && pageSrc !== null
      const serverSrc = facts.has ? coverUrlFor(book, facts.rev) : null
      const src = serverSrc !== null ? serverSrc : (cover !== null ? cover : pageSrc)
      const displaySrc = showingPage ? pageSrc : src

      function stop(event) {
        event.preventDefault()
        event.stopPropagation()
      }

      function openStudio(event) {
        stop(event)
        setStudioError('')
        setStudioRecipe(generatedCover ? null : recipe)
        setStudioCover(src === null || src === undefined ? '' : src)
        setStudioOpen(true)
      }

      async function randomize(event) {
        stop(event)
        if (studioBusy) return
        setStudioBusy(true)
        setStudioError('')
        try {
          const seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0
          const next = await buildCoverRecipe(book, seed)
          if (next === null) {
            // Nothing to sample: say so instead of silently doing nothing.
            setStudioError('这本书取不到可用的页面，换不了封面')
            return
          }
          const url = await paintContentCover(next, coverMetaOf(book))
          setStudioRecipe(next)
          setStudioCover(url)
          setRecipe(next)
          setCover(url)
          setStudioError(Array.isArray(next.sentences) && next.sentences.length === 0
            ? '这一页没有文字（扫描件），只换了纸色：第 ' + (Number(next.page) || 0) + ' 页'
            : '已换一张：第 ' + (Number(next.page) || 0) + ' 页 · '
              + (Array.isArray(next.sentences) ? next.sentences.length : 0) + ' 句')
        } catch (error) {
          setStudioError('读不到这本书的页面（'
            + String(error !== null && error !== undefined && error.message ? error.message : error)
            + '）')
        } finally {
          setStudioBusy(false)
        }
      }

      async function saveStudio(event) {
        stop(event)
        if (studioRecipe === null || studioBusy) return
        setStudioBusy(true)
        setStudioError('')
        try {
          await writeGeneratedCover(book.id, studioCover)
          const rev = Date.now()
          rememberCoverFacts(book.id, true, true, rev)
          setFacts(coverFactsOf(book.id, props))
          setSavedUrl(coverUrlFor(book, rev))
          // Leave the page-one peek so the saved cover is what the card shows.
          setShowPage(false)
        } catch (error) {
          setStudioError(String(error !== null && error !== undefined && error.message ? error.message : error))
        } finally {
          setStudioBusy(false)
        }
      }

      async function removeSaved(event) {
        stop(event)
        if (studioBusy) return
        setStudioBusy(true)
        setStudioError('')
        try {
          await writeGeneratedCover(book.id, null)
          rememberCoverFacts(book.id, false, false, 0)
          setFacts(coverFactsOf(book.id, props))
          setStudioOpen(false)
          // Back to the default cover, not the page-one peek.
          setShowPage(false)
        } catch (error) {
          setStudioError(String(error !== null && error !== undefined && error.message ? error.message : error))
        } finally {
          setStudioBusy(false)
        }
      }

      return h('span', {
        ref: holderRef,
        className: 'md-cover'
          + (contentCover && !userCover ? ' is-generated' : '')
          + (showingPage ? ' is-page' : ''),
      },
        h('span', { className: 'md-cover-rule' }),
        h('span', { className: 'md-cover-mark' }, mark),
        displaySrc === null || displaySrc === undefined || displaySrc === ''
          ? null
          : h('img', { className: 'md-cover-img', alt: '', src: displaySrc, draggable: false }),
        props.selected === true && (pageSrc !== null || !userCover)
          ? h('span', { className: 'md-cover-tools' },
            pageSrc !== null
              ? h('span', {
                className: 'md-cover-peek',
                role: 'button',
                tabIndex: 0,
                'aria-pressed': showPage ? 'true' : 'false',
                title: 'P.1',
                onClick: event => {
                  stop(event)
                  setShowPage(value => !value)
                },
              }, 'P.1')
              : null,
            userCover
              ? null
              : h('span', {
                className: 'md-cover-edit',
                role: 'button',
                tabIndex: 0,
                title: '封面',
                onClick: openStudio,
              }, '封面')
          )
          : null,
        studioOpen
          ? h('span', { className: 'md-cover-studio', onClick: event => event.stopPropagation() },
            h('span', {
              className: 'md-cover-studio-backdrop',
              onClick: event => {
                stop(event)
                setStudioOpen(false)
              },
            }),
            h('span', { className: 'md-cover-studio-panel' },
              h('span', { className: 'md-cover-studio-head' },
                h('span', { className: 'md-cover-studio-title' }, '封面'),
                h('span', {
                  className: 'md-cover-studio-close',
                  role: 'button',
                  tabIndex: 0,
                  title: '关闭',
                  onClick: event => {
                    stop(event)
                    setStudioOpen(false)
                  },
                }, '×')
              ),
              studioCover === ''
                ? h('span', { className: 'md-cover-studio-empty' }, '生成中…')
                : h('img', { className: 'md-cover-studio-preview', alt: '', src: studioCover, draggable: false }),
              h('span', { className: 'md-cover-studio-actions' },
                h('span', {
                  className: 'md-cover-studio-btn' + (studioBusy ? ' is-busy' : ''),
                  role: 'button',
                  tabIndex: 0,
                  onClick: randomize,
                }, studioBusy ? '生成中…' : '随机刷新'),
                h('span', {
                  className: 'md-cover-studio-btn is-primary',
                  role: 'button',
                  tabIndex: 0,
                  'aria-disabled': studioRecipe === null ? 'true' : 'false',
                  onClick: saveStudio,
                }, studioBusy ? '保存中…' : '保存'),
                studioRecipe === null
                  ? null
                  : h('span', { className: 'md-cover-studio-meta' }, `${studioRecipe.chapter} · p.${studioRecipe.page}`)
              ),
              studioError === ''
                ? null
                : h('span', { className: 'md-cover-studio-meta' }, studioError),
              savedUrl === ''
                ? null
                : h('span', { className: 'md-cover-studio-gallery' },
                  h('span', { className: 'md-cover-studio-thumb' },
                    h('img', { alt: '', src: savedUrl, draggable: false }),
                    h('span', {
                      className: 'md-cover-studio-thumb-del',
                      role: 'button',
                      tabIndex: 0,
                      title: '删除',
                      onClick: removeSaved,
                    }, '×')
                  )
                )
            )
          )
          : null
      )
    }

    /**
     * Point every cover URL at the active library. Covers are addressed per
     * library on the Host side, so the workbench sets this whenever it changes.
     * @param {string} libraryId - the library whose books are on screen.
     * @returns {void}
     */
    function setCoverLibrary(libraryId) {
      coverLibraryId = libraryId
    }

export {
  coverCache,
  COVER_CONCURRENCY,
  coverSlot,
  coverUrlFor,
  coverFactsOf,
  rememberCoverFacts,
  writeGeneratedCover,
  renderBookCover,
  coverMetaOf,
  requestCover,
  requestContentCover,
  CoverView,
  setCoverLibrary,
  clearLegacyCoverRecipes,
}
