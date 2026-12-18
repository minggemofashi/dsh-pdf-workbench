/**
 * Portable per-page translation cache shared by every PDF copy of the same
 * page in one library.
 *
 * The chapter cache under `.pdfdesk/translation/<book>/<code>/page-NNN.md`
 * stays page-number based for compatibility. This store beside it is keyed by
 * the rendered page fingerprint plus translation identity (target, model,
 * prompt version, OCR text hash and the normalized source blocks). It keeps
 * only portable translation text, never page-number-shaped ids or layout
 * coordinates for another file: callers re-attach the translated text to the
 * local blocks before writing the usual per-chapter files.
 *
 * @module dsh-pdf-workbench/translation-pages
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Format of one shared page-translation record. */
export const TRANSLATION_PAGE_FORMAT = 1

/**
 * Bump this whenever the block translation prompt or its parsing contract
 * changes in a way that should invalidate already translated pages. Font and
 * template changes must NOT bump it: layout is derived from the cached text.
 */
export const TRANSLATION_PROMPT_VERSION = 'blocks-20261218-v1'

const SHA256 = /^[a-f0-9]{64}$/u

/** Stable SHA-256 of a string. */
export function textHash(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex')
}

/** Hash of the OCR reference text, or an empty string when there is none. */
export function ocrReferenceHash(reference) {
  const text = typeof reference === 'string' ? reference.trim() : ''
  return text === '' ? '' : textHash(text)
}

/**
 * Identity of the source blocks that does not encode the local page number or
 * the file's block ids. A split copy keeps the same normalized geometry and
 * source text, so its ids may differ while this hash remains equal.
 */
export function pageSourceHash(blocks) {
  const rows = (Array.isArray(blocks) ? blocks : []).map(block => ({
    text: String(block?.text ?? ''),
    bbox: Array.isArray(block?.bbox)
      ? block.bbox.slice(0, 4).map(value => Number(Number(value).toFixed(6)))
      : null,
  }))
  return textHash(JSON.stringify(rows))
}

/**
 * All identity fields of one page's translation. `key` is the filename-safe
 * digest; the other fields are checked again when the record is read.
 * @param {{ fingerprint: string, target: string, model: string, promptVersion?: string,
 *   reference?: string, blocks?: object[] }} input - page and prompt identity.
 * @returns {{ fingerprint: string, target: string, model: string, promptVersion: string,
 *   ocrHash: string, sourceHash: string, key: string }} the identity.
 */
export function translationIdentity(input) {
  const fingerprint = String(input?.fingerprint ?? '')
  const target = input?.target === 'zh' ? 'zh' : 'en'
  const model = String(input?.model ?? '')
  const promptVersion = String(input?.promptVersion ?? TRANSLATION_PROMPT_VERSION)
  const ocrHash = ocrReferenceHash(input?.reference)
  const sourceHash = pageSourceHash(input?.blocks)
  const key = textHash([fingerprint, target, model, promptVersion, ocrHash, sourceHash].join('\u0000'))
  return { fingerprint, target, model, promptVersion, ocrHash, sourceHash, key }
}

/**
 * The file of one shared translation. Only fixed-width digests reach paths.
 * @param {string} root - shared cache root, normally `<library>/.pdfdesk/translation/.pages`.
 * @param {{ fingerprint: string, target: string, key: string }} identity - the page identity.
 * @returns {string} absolute cache path.
 */
export function translationPageFile(root, identity) {
  const fingerprint = String(identity?.fingerprint ?? '')
  const target = identity?.target === 'zh' ? 'zh' : 'en'
  const key = String(identity?.key ?? '')
  if (!SHA256.test(fingerprint) || !SHA256.test(key)) {
    throw new Error('译文页缓存的页面指纹或键不合法')
  }
  return join(root, fingerprint, target, `${key}.json`)
}

/**
 * Build the portable record from the local blocks and their translations.
 * `blocks: null` records a whole-page fallback that has text but no per-block
 * alignment; it can still save a second model call.
 * @param {ReturnType<typeof translationIdentity>} identity - page identity.
 * @param {object[] | null} blocks - local source blocks, when block translation succeeded.
 * @param {object[] | null} translated - translated blocks in the same order.
 * @param {string} markdown - translated page Markdown.
 * @returns {object} portable record.
 */
export function makeTranslationPageRecord(identity, blocks, translated, markdown) {
  let rows = null
  if (Array.isArray(blocks) && Array.isArray(translated) && blocks.length > 0 && translated.length === blocks.length) {
    rows = blocks.map((block, index) => ({
      sourceHash: textHash(String(block?.text ?? '')),
      md: String(translated[index]?.md ?? ''),
    }))
    if (rows.some(row => row.md === '')) rows = null
  }
  return {
    format: TRANSLATION_PAGE_FORMAT,
    ...identity,
    markdown: String(markdown ?? ''),
    blocks: rows,
    savedAt: Date.now(),
  }
}

/**
 * Re-attach a cached translation to this file's local blocks. Returns null when
 * the record no longer matches; callers then translate normally rather than
 * risk placing another block's text in the wrong box.
 * @param {object | null | undefined} record - a record read from the shared cache.
 * @param {object[] | null | undefined} blocks - this file's local source blocks.
 * @returns {{ markdown: string, translated: object[] | null } | null} usable translation.
 */
export function applyTranslationPage(record, blocks) {
  if (record === null || typeof record !== 'object' || record.format !== TRANSLATION_PAGE_FORMAT) return null
  if (typeof record.markdown !== 'string' || record.markdown.trim() === '') return null
  if (record.blocks === null) return { markdown: record.markdown, translated: null }
  if (!Array.isArray(record.blocks) || !Array.isArray(blocks) || record.blocks.length === 0 || blocks.length !== record.blocks.length) return null
  const translated = []
  for (let index = 0; index < blocks.length; index += 1) {
    const row = record.blocks[index]
    if (row === null || typeof row !== 'object') return null
    if (row.sourceHash !== textHash(String(blocks[index]?.text ?? ''))) return null
    if (typeof row.md !== 'string' || row.md === '') return null
    translated.push({ ...blocks[index], md: row.md, missing: false })
  }
  return { markdown: record.markdown, translated }
}

/**
 * Read one cached page translation, rejecting records written for another
 * identity or with an unknown format. Corruption is a miss, never an error.
 * @param {string} root - shared cache root.
 * @param {ReturnType<typeof translationIdentity>} identity - wanted identity.
 * @returns {Promise<object | null>} the record, or null.
 */
export async function readTranslationPage(root, identity) {
  let record
  try {
    record = JSON.parse(await readFile(translationPageFile(root, identity), 'utf8'))
  } catch {
    return null
  }
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return null
  if (record.format !== TRANSLATION_PAGE_FORMAT) return null
  for (const field of ['fingerprint', 'target', 'model', 'promptVersion', 'ocrHash', 'sourceHash', 'key']) {
    if (record[field] !== identity[field]) return null
  }
  if (typeof record.markdown !== 'string' || record.markdown.trim() === '') return null
  if (record.blocks !== null && !Array.isArray(record.blocks)) return null
  return record
}

/**
 * Atomically store one shared page translation. Failures are the caller's to
 * report; the translation itself has already been saved to the chapter cache.
 * @param {string} root - shared cache root.
 * @param {object} record - record from makeTranslationPageRecord.
 * @returns {Promise<string>} the record path.
 */
export async function writeTranslationPage(root, record) {
  const path = translationPageFile(root, record)
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  return path
}
