/**
 * The `<stem>.scaffold.json` sidecar of an exercise product (S4).
 *
 * A 拆解 answer — the simpler problems one exercise is taken apart into — is
 * stored beside the Markdown/PDF of the exercise product, keyed by the same
 * 0-based `##` heading position the exercise address sidecar uses
 * (`artifact-addresses.js`). The document route reads it while rendering and
 * splices the break-down under that section; nothing here touches the Markdown
 * or the PDF, and a missing, stale or damaged file reads as "no break-down",
 * so the exercise page keeps working exactly as it did before.
 *
 * The identity in `source` is the **Markdown**, not the PDF: the steps name
 * positions in that Markdown, so a republished or hand-edited source
 * invalidates the whole map at once rather than one guessed section at a time.
 *
 * @module dsh-pdf-workbench/artifact-scaffold
 */
import { readFile } from 'node:fs/promises'

/** Format written by the `/artifact-scaffold` route; a different number is not ours. */
export const SCAFFOLD_FORMAT = 1

/** The three break-down modes one entry may name. */
export const SCAFFOLD_MODES = Object.freeze(['same', 'steps', 'auto'])

/** Most steps one entry may carry; the contract asks the model for 2–4. */
export const SCAFFOLD_STEPS_MAX = 6

/** Longest step title, in characters; a longer title drops that step. */
export const SCAFFOLD_TITLE_MAX = 200

/** Suffix of one sidecar; the stem is the Markdown product name. */
const SCAFFOLD_SUFFIX = '.scaffold.json'

/**
 * The sidecar name for one Markdown product name.
 * @param {string} markdownName - `<stem>.md` or `<stem>.markdown`.
 * @returns {string} `<stem>.scaffold.json`, or '' when the name is not Markdown.
 */
export function scaffoldNameOf(markdownName) {
  if (typeof markdownName !== 'string') return ''
  const match = /\.(?:md|markdown)$/iu.exec(markdownName)
  if (match === null) return ''
  return `${markdownName.slice(0, -match[0].length)}${SCAFFOLD_SUFFIX}`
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
 * A trimmed string field: absent reads as '', a non-string as null.
 * @param {unknown} value - one step field.
 * @returns {string | null} the text, or null for a non-string value.
 */
function textOf(value) {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value.trim() : null
}

/**
 * The steps one entry keeps: 1–6 well-formed steps, in file order.
 *
 * A step is kept only when `statement` is a non-empty string and the optional
 * `title`/`proof` are strings too (an empty one is stored as ''). A title
 * longer than {@link SCAFFOLD_TITLE_MAX} characters drops that step instead of
 * being cut: the title is the sub-problem's number and headline, and half of it
 * would mislabel the section. A step past the sixth is dropped, not an error.
 * @param {unknown} steps - the entry's `steps`.
 * @returns {Array<{ title: string, statement: string, proof: string }>} the usable steps.
 */
function stepsOf(steps) {
  if (!Array.isArray(steps)) return []
  const kept = []
  for (const entry of steps) {
    if (kept.length >= SCAFFOLD_STEPS_MAX) break
    if (entry === null || typeof entry !== 'object') continue
    const step = /** @type {Record<string, unknown>} */ (entry)
    const statement = textOf(step.statement)
    if (statement === null || statement === '') continue
    const title = textOf(step.title)
    const proof = textOf(step.proof)
    if (title === null || proof === null) continue
    if (Array.from(title).length > SCAFFOLD_TITLE_MAX) continue
    kept.push({ title, statement, proof })
  }
  return kept
}

/**
 * Parse one sidecar body into the entry list a renderer accepts.
 *
 * Anything that makes the map untrustworthy as a whole — bad JSON, another
 * format, another book/chapter, a missing or mismatched source identity, a
 * non-array `items` — reads as an empty list. Individual entries are filtered
 * one at a time (a negative/non-integer `headingIndex`, a mode outside the
 * three, an empty or over-long step list); one bad entry never discards the
 * rest. A heading carries **one entry per mode** (2026-12-14, T-123): `same`
 * and `steps` may both live under the same problem, while a repeated
 * `(headingIndex, mode)` pair keeps the first entry.
 *
 * `headingIndex` is the 0-based position among the Markdown's `^##\s` lines
 * (fenced code skipped), exactly as the address sidecar counts it. The
 * renderer drops indexes beyond its own heading count; this parser cannot know
 * that count and keeps them for the renderer to refuse per entry.
 * @param {string} text - the sidecar file's content.
 * @param {{ book: string, code: string, source: { size: number, mtimeMs: number } }} expected - the product and Markdown the request is serving.
 * @returns {Array<{ headingIndex: number, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }>} usable entries, in file order.
 */
export function parseScaffold(text, expected) {
  if (expected === null || typeof expected !== 'object') return []
  if (expected.source === null || typeof expected.source !== 'object') return []
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  if (parsed.format !== SCAFFOLD_FORMAT) return []
  if (parsed.book !== expected.book || parsed.code !== expected.code) return []
  if (!sourceMatches(parsed.source, expected.source)) return []
  if (!Array.isArray(parsed.items)) return []
  const items = []
  const seen = new Set()
  for (const entry of parsed.items) {
    if (entry === null || typeof entry !== 'object') continue
    const index = entry.headingIndex
    if (!Number.isInteger(index) || index < 0) continue
    if (!SCAFFOLD_MODES.includes(entry.mode)) continue
    const steps = stepsOf(entry.steps)
    if (steps.length === 0) continue
    const key = `${index}|${entry.mode}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({ headingIndex: index, mode: entry.mode, steps })
  }
  return items
}

/**
 * Read one sidecar; a missing or unreadable file is simply "no break-down".
 * @param {string} path - the `<stem>.scaffold.json` path.
 * @param {{ book: string, code: string, source: { size: number, mtimeMs: number } }} expected - the product and Markdown the request is serving.
 * @returns {Promise<Array<{ headingIndex: number, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }>>} usable entries, or [].
 */
export async function readScaffold(path, expected) {
  if (typeof path !== 'string' || path === '') return []
  const text = await readFile(path, 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  return parseScaffold(text, expected)
}
