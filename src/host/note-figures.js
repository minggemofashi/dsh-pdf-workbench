/**
 * Durable images for note cards.
 *
 * A Q&A answer may carry an image produced by `figure_render` (a DSH attachment
 * object). When the answer is saved into a note card, the card keeps a
 * `figure` block whose Markdown image points at the library's illustration
 * folder; the note page can then inline it and a library backup carries it.
 *
 * The model's path is untrusted input. Only the DSH attachment store and the
 * math-figure cache are sources; everything else keeps its original text.
 *
 * @module dsh-pdf-workbench/note-figures
 */
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'

import { pythonCandidates, pythonEnv } from './python-install.js'

/** One Markdown image reference. The alt may contain balanced `[0,1]`. */
const IMAGE_MARKDOWN = /!\[([^\n]*?)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/gu

/** A note image is a page insert, not an archive: keep it bounded. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** Extensions a copied fallback may keep; anything else becomes `.png`. */
const IMAGE_EXTENSION = /^\.(?:png|jpe?g|webp|gif)$/iu

/**
 * The two directories a generated image may come from.
 * @param {{ dataDir?: string }} config - resolved plugin paths.
 * @returns {string[]} the absolute roots.
 */
function imageRoots(config) {
  if (typeof config.dataDir !== 'string' || config.dataDir === '') return []
  const home = dirname(config.dataDir)
  return [
    join(home, 'attachments', 'v1', 'objects'),
    join(home, 'math-figure', 'cache'),
  ]
}

/**
 * Resolve one source image only when it lives under an allowed root.
 * @param {string} raw - the Markdown image destination.
 * @param {string[]} roots - allowed directories.
 * @returns {Promise<string | null>} the real path, or null.
 */
async function allowedImage(raw, roots) {
  if (raw === '' || !isAbsolute(raw)) return null
  let real
  try {
    real = await realpath(resolve(raw))
  } catch {
    return null
  }
  for (const root of roots) {
    let realRoot
    try {
      realRoot = await realpath(root)
    } catch {
      continue
    }
    if (real === realRoot || real.startsWith(`${realRoot}${sep}`)) return real
  }
  return null
}

/**
 * Convert one image to WebP with the bundled Pillow. A missing interpreter or
 * Pillow is not fatal: the caller copies the source file instead.
 * @param {string} source - source image path.
 * @param {string} target - destination `.webp`.
 * @param {{ toolsDir?: string }} config - plugin paths.
 * @returns {Promise<boolean>} whether the WebP file was written.
 */
async function convertToWebp(source, target, config) {
  if (typeof config.toolsDir !== 'string' || config.toolsDir === '') return false
  const script = join(config.toolsDir, 'image_to_webp.py')
  if (!existsSync(script)) return false
  for (const python of pythonCandidates()) {
    try {
      await new Promise((resolvePromise, reject) => {
        execFile(python, [script, source, target], {
          timeout: 60000,
          windowsHide: true,
          env: pythonEnv({}),
        }, error => {
          if (error === null) resolvePromise()
          else reject(error)
        })
      })
      const info = await stat(target).catch(() => null)
      if (info !== null && info.isFile() && info.size > 0) return true
    } catch {
      // Try the next interpreter, then let the caller keep the original file.
    }
  }
  return false
}

/**
 * Copy the image references of one `figure` block into the chapter's
 * illustration folder and rewrite the block to the relative names.
 *
 * Idempotent: a block whose image is already relative, or outside the two
 * generated-image roots, is returned unchanged.
 * @param {object} block - a validated note block.
 * @param {{ config: { dataDir?: string, toolsDir?: string }, libraryDir: string, book: string, code: string }} input - the chapter.
 * @returns {Promise<object>} the block with library-relative image paths.
 */
export async function persistNoteFigureImages(block, input) {
  if (block === null || typeof block !== 'object' || block.type !== 'figure'
    || typeof block.text !== 'string' || input === null || typeof input !== 'object') return block
  const config = input.config !== null && typeof input.config === 'object' ? input.config : {}
  if (typeof input.libraryDir !== 'string' || input.libraryDir === ''
    || typeof input.book !== 'string' || input.book === ''
    || typeof input.code !== 'string' || input.code === '') return block
  const roots = imageRoots(config)
  if (roots.length === 0) return block
  const dir = join(input.libraryDir, '.pdfdesk', 'illustrations', input.book, input.code)
  const matches = [...block.text.matchAll(IMAGE_MARKDOWN)]
  if (matches.length === 0) return block
  let result = ''
  let last = 0
  let changed = false
  for (const match of matches) {
    result += block.text.slice(last, match.index)
    last = match.index + match[0].length
    const raw = match[2].trim().replace(/^<|>$/gu, '')
    const source = await allowedImage(raw, roots)
    if (source === null) {
      result += match[0]
      continue
    }
    const info = await stat(source).catch(() => null)
    if (info === null || info.isFile() !== true || info.size === 0 || info.size > MAX_IMAGE_BYTES) {
      result += match[0]
      continue
    }
    const bytes = await readFile(source)
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    await mkdir(dir, { recursive: true })
    const extension = extname(source).toLowerCase()
    if (extension !== '.webp') {
      const webpName = `fig-${hash}.webp`
      if (await convertToWebp(source, join(dir, webpName), config)) {
        result += `![${match[1]}](${webpName})`
        changed = true
        continue
      }
    }
    const fallbackName = IMAGE_EXTENSION.test(extension) ? `fig-${hash}${extension}` : `fig-${hash}.png`
    await copyFile(source, join(dir, fallbackName))
    result += `![${match[1]}](${fallbackName})`
    changed = true
  }
  result += block.text.slice(last)
  return changed ? { ...block, text: result } : block
}

export { IMAGE_MARKDOWN, MAX_IMAGE_BYTES }
