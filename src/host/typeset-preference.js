/**
 * The user's preferred typesetting engine for generated PDFs.
 *
 * Translation and the overlay stay on the resolved engine for speed; the
 * article/guide PDF can opt into LaTeX, whose maths and CJK line breaking are
 * better, when TeX is installed. `auto` (the default) is Typst first, because a
 * 21 MB download is a much lower bar than TeX Live's 5 GB. The preference is a
 * tiny JSON file in the plugin data dir so the Host can read it at start-up and
 * the Settings page can write it; changing it is a restart-level change, like
 * installing Typst.
 *
 * @module dsh-pdf-workbench/typeset-preference
 */
import { readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** The accepted values. `auto` means Typst when available, LaTeX otherwise. */
export const TYPESET_PREFERENCES = Object.freeze(['auto', 'latex', 'typst'])

/**
 * Keep one preference if it is usable.
 * @param {unknown} value - stored or submitted value.
 * @returns {'auto'|'latex'|'typst'} the preference.
 */
export function normalizeTypesetPreference(value) {
  return TYPESET_PREFERENCES.includes(/** @type {string} */ (value))
    ? /** @type {'auto'|'latex'|'typst'} */ (value)
    : 'auto'
}

/**
 * The preference file.
 * @param {string} dataDir - plugin data directory.
 * @returns {string} absolute path.
 */
export function typesetPreferenceFile(dataDir) {
  return join(dataDir, 'typeset.json')
}

/**
 * Read the preference synchronously; `apply()` resolves the engine once.
 * A missing or damaged file means `auto`.
 * @param {string} dataDir - plugin data directory.
 * @returns {'auto'|'latex'|'typst'} the preference.
 */
export function readTypesetPreferenceSync(dataDir) {
  if (typeof dataDir !== 'string' || dataDir === '') return 'auto'
  try {
    const parsed = JSON.parse(readFileSync(typesetPreferenceFile(dataDir), 'utf8'))
    return normalizeTypesetPreference(parsed !== null && typeof parsed === 'object' ? parsed.preference : '')
  } catch {
    return 'auto'
  }
}

/**
 * Write the preference atomically.
 * @param {string} dataDir - plugin data directory.
 * @param {unknown} value - requested preference.
 * @returns {Promise<'auto'|'latex'|'typst'>} what was stored.
 */
export async function writeTypesetPreference(dataDir, value) {
  const preference = normalizeTypesetPreference(value)
  if (typeof dataDir !== 'string' || dataDir === '') return preference
  const target = typesetPreferenceFile(dataDir)
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ preference }, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
  return preference
}
