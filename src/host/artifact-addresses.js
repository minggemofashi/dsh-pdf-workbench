/**
 * The `<stem>.addresses.json` sidecar of an exercise product (N6b-2).
 *
 * `article_pdf({ addresses })` maps a 0-based `##` heading position to a P4
 * address the chapter source resolves, and publishes the map beside the
 * Markdown/PDF. This module is the read side only; the writer lives in
 * `article-tool.js` and owns the format. Every damaged or stale sidecar reads
 * as "no anchors" instead of an error, so the HTML document — and the PDF it
 * may be printed from — keeps working.
 *
 * The identity in `source` is the **Markdown**, not the PDF: the map names
 * positions in that Markdown, so a republished or hand-edited source
 * invalidates the whole map at once rather than one guessed heading at a time.
 *
 * @module dsh-pdf-workbench/artifact-addresses
 */
import { readFile } from 'node:fs/promises'

import { isNoteAddress } from './note-cards.js'

/** Format written by `article-tool.js`; a different number is not ours. */
export const ADDRESSES_FORMAT = 1

/** Suffix of one sidecar; the stem is the Markdown product name. */
const ADDRESSES_SUFFIX = '.addresses.json'

/**
 * The sidecar name for one Markdown product name.
 * @param {string} markdownName - `<stem>.md` or `<stem>.markdown`.
 * @returns {string} `<stem>.addresses.json`, or '' when the name is not Markdown.
 */
export function addressesNameOf(markdownName) {
  if (typeof markdownName !== 'string') return ''
  const match = /\.(?:md|markdown)$/iu.exec(markdownName)
  if (match === null) return ''
  return `${markdownName.slice(0, -match[0].length)}${ADDRESSES_SUFFIX}`
}

/**
 * Whether a sidecar's `source` names exactly this Markdown version.
 *
 * Both fields are compared strictly: a writer rounds `mtimeMs`, and a source
 * that only looks close is another version as far as heading positions go.
 * @param {unknown} stored - the sidecar's `source` block.
 * @param {{ size: number, mtimeMs: number }} expected - the Markdown actually read.
 * @returns {boolean} true when both fields match exactly.
 */
function sourceMatches(stored, expected) {
  if (stored === null || typeof stored !== 'object') return false
  const source = /** @type {Record<string, unknown>} */ (stored)
  return source.size === expected.size && source.mtimeMs === expected.mtimeMs
}

/**
 * Parse one sidecar body into the anchor list a renderer accepts.
 *
 * Anything that makes the map untrustworthy as a whole — bad JSON, another
 * format, another book/chapter, a missing or mismatched source identity, a
 * non-array `items` — reads as an empty list. Individual entries are filtered
 * one at a time (a negative/non-integer `headingIndex`, an address that fails
 * the P4 syntax, a duplicate position); one bad entry never discards the rest.
 *
 * `headingIndex` is the 0-based position among the Markdown's `^##\s` lines
 * (fenced code skipped), exactly as the writer counted it. The renderer drops
 * indexes beyond its own heading count; this parser cannot know that count and
 * keeps them for the renderer to refuse per entry.
 * @param {string} text - the sidecar file's content.
 * @param {{ book: string, code: string, source: { size: number, mtimeMs: number } }} expected - the product and Markdown the request is serving.
 * @returns {Array<{ headingIndex: number, address: string }>} usable entries, in file order.
 */
export function parseHeadingAnchors(text, expected) {
  if (expected === null || typeof expected !== 'object') return []
  if (expected.source === null || typeof expected.source !== 'object') return []
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  if (parsed.format !== ADDRESSES_FORMAT) return []
  if (parsed.book !== expected.book || parsed.code !== expected.code) return []
  if (!sourceMatches(parsed.source, expected.source)) return []
  if (!Array.isArray(parsed.items)) return []
  const anchors = []
  const positions = new Set()
  for (const entry of parsed.items) {
    if (entry === null || typeof entry !== 'object') continue
    const index = entry.headingIndex
    if (!Number.isInteger(index) || index < 0 || positions.has(index)) continue
    const address = entry.address
    if (!isNoteAddress(address)) continue
    positions.add(index)
    anchors.push({ headingIndex: index, address })
  }
  return anchors
}

/**
 * Read one sidecar; a missing or unreadable file is simply "no anchors".
 * @param {string} path - the `<stem>.addresses.json` path.
 * @param {{ book: string, code: string, source: { size: number, mtimeMs: number } }} expected - the product and Markdown the request is serving.
 * @returns {Promise<Array<{ headingIndex: number, address: string }>>} usable entries, or [].
 */
export async function readHeadingAnchors(path, expected) {
  if (typeof path !== 'string' || path === '') return []
  const text = await readFile(path, 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  return parseHeadingAnchors(text, expected)
}
