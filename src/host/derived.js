/**
 * Where one chapter's derived PDFs live.
 *
 * A translation or an overlay is a product of reading, not a chapter. It used to
 * be written beside the chapter PDF, and a split workspace lists
 * `分片/<book>/*.pdf` to count chapters — so a 20-chapter book reported 34
 * "chapters" and the split tool's audit raised 33 naming problems that were all
 * products. Products now live in `_产出/` inside the book folder.
 *
 * The old sibling path is still read and, when present, overwritten in place:
 * nothing has to be migrated for a library to keep working, and a migration only
 * makes the folder tidy.
 *
 * @module dsh-pdf-workbench/derived
 */
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** The folder a chapter's products are written into. */
export const DERIVED_DIR = '_产出'

/**
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} the file name suffix of that product.
 */
export function derivedSuffix(kind) {
  return kind === 'overlay' ? '_overlay' : '_translated'
}

/**
 * @param {string} dir - the chapter PDF's directory.
 * @param {string} stem - the chapter file name without `.pdf`.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} where this product belongs now.
 */
export function derivedPath(dir, stem, kind) {
  return join(dir, DERIVED_DIR, `${stem}${derivedSuffix(kind)}.pdf`)
}

/**
 * @param {string} dir - the chapter PDF's directory.
 * @param {string} stem - the chapter file name without `.pdf`.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} where this product used to be written.
 */
export function legacyDerivedPath(dir, stem, kind) {
  return join(dir, `${stem}${derivedSuffix(kind)}.pdf`)
}

/**
 * The file to read, or to overwrite: an existing product wins wherever it is, so
 * a library written by an older version is updated in place instead of growing a
 * second copy. When neither exists the answer is the new path.
 * @param {string} dir - the chapter PDF's directory.
 * @param {string} stem - the chapter file name without `.pdf`.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} the absolute path.
 */
export function resolveDerived(dir, stem, kind) {
  const next = derivedPath(dir, stem, kind)
  if (existsSync(next)) return next
  const legacy = legacyDerivedPath(dir, stem, kind)
  if (existsSync(legacy)) return legacy
  return next
}

/**
 * @param {string} sourcePdf - the chapter PDF path.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} its product's file name without the folder.
 */
export function sourceStem(sourcePdf) {
  return basename(sourcePdf, '.pdf')
}

/**
 * @param {string} sourcePdf - the chapter PDF path.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {string} the file to read or overwrite.
 */
export function resolveDerivedFor(sourcePdf, kind) {
  return resolveDerived(dirname(sourcePdf), sourceStem(sourcePdf), kind)
}

/**
 * `resolveDerived` plus `mkdir -p`: the first product of a chapter creates the
 * folder, and a legacy product keeps its old directory.
 * @param {string} dir - the chapter PDF's directory.
 * @param {string} stem - the chapter file name without `.pdf`.
 * @param {unknown} kind - `translated` or `overlay`.
 * @returns {Promise<string>} the path to write.
 */
export async function ensureDerived(dir, stem, kind) {
  const path = resolveDerived(dir, stem, kind)
  await mkdir(dirname(path), { recursive: true })
  return path
}
