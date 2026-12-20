/**
 * Local identity and break-down storage for an address-less AI homework answer.
 *
 * A homework answer written from an attachment has no chapter addresses and no
 * canonical index row (H51).  Its questions still need to be found after the
 * page is re-rendered, its sections are reordered, its answers are rewritten
 * or DSH restarts.  A question's identity is therefore the content of its
 * `::: stmt` box: `hw-` + the first 16 hex digits of SHA-256 over the trimmed
 * statement.  The heading, the proof, the position and the file's mtime are
 * not part of the address.  Two byte-identical statements inside one file are
 * told apart by their deterministic occurrence number.
 *
 * The break-downs live beside the Markdown in `<stem>.homework.json`, owned
 * only by these address-less answers.  They never touch the canonical
 * `.pdfdesk/exercises/.../index.json`, the `.addresses.json` map or the
 * legacy `.scaffold.json` sidecar.
 *
 * @module dsh-pdf-workbench/host/homework-scaffold
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { SCAFFOLD_STEPS_MAX, SCAFFOLD_TITLE_MAX } from './artifact-scaffold.js'
import { bankBoxBodyOf, bankSectionsOf } from './exercise-bank.js'

/** Format written by the homework sidecar; a different number is not ours. */
export const HOMEWORK_SCAFFOLD_FORMAT = 1

/** Suffix of one homework sidecar; the stem is the Markdown product name. */
const HOMEWORK_SCAFFOLD_SUFFIX = '.homework.json'

/** Local homework addresses: `hw-` plus 16 lowercase hex digits. */
const HOMEWORK_ADDRESS_PATTERN = /^hw-[0-9a-f]{16}$/u

/** The modes a homework sidecar keeps.  `auto` always resolves to one of them. */
const HOMEWORK_MODES = Object.freeze(['same', 'steps'])

/**
 * The homework sidecar name for one Markdown product name.
 * @param {unknown} markdownName - `<stem>.md` or `<stem>.markdown`.
 * @returns {string} `<stem>.homework.json`, or '' when the name is not Markdown.
 */
export function homeworkScaffoldNameOf(markdownName) {
  if (typeof markdownName !== 'string') return ''
  const match = /\.(?:md|markdown)$/iu.exec(markdownName)
  if (match === null) return ''
  const stem = markdownName.slice(0, -match[0].length)
  if (stem === '') return ''
  return `${stem}${HOMEWORK_SCAFFOLD_SUFFIX}`
}

/**
 * One statement's stable identity input.  CRLF and trailing line whitespace
 * are formatting, not content; everything else (including math and ordering)
 * stays exactly as written so a changed statement is a different question.
 * @param {unknown} statement - the raw `::: stmt` body.
 * @returns {string} normalized statement text.
 */
function normalizedStatement(statement) {
  return String(statement ?? '').replace(/\r\n?/gu, '\n').split('\n')
    .map(line => line.replace(/[ \t]+$/u, '')).join('\n').trim()
}

/**
 * The home-grown answer's questions and their local addresses.
 *
 * A page is eligible only when every top-level `##` section has a non-empty
 * `::: stmt` and `::: prf` box (H51's gate).  The caller still has to require
 * that the file has no real chapter addresses and that its stem names `习题N`.
 * @param {unknown} markdown - the homework Markdown.
 * @returns {Array<{ headingIndex: number, address: string }> | null} anchors, or null when not an address-less homework answer.
 */
export function homeworkAnchorsOf(markdown) {
  const sections = bankSectionsOf(markdown)
  if (sections.length === 0) return null
  const occurrences = new Map()
  const anchors = []
  for (const section of sections) {
    const statement = normalizedStatement(bankBoxBodyOf(section.body, 'stmt'))
    const proof = bankBoxBodyOf(section.body, 'prf')
    if (statement === '' || proof === '') return null
    const occurrence = occurrences.get(statement) ?? 0
    occurrences.set(statement, occurrence + 1)
    const digest = createHash('sha256')
      .update(statement, 'utf8')
      .update('\u0000', 'utf8')
      .update(String(occurrence), 'utf8')
      .digest('hex')
    anchors.push({ headingIndex: section.headingIndex, address: `hw-${digest.slice(0, 16)}` })
  }
  return anchors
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
 * The steps one sidecar entry keeps, mirroring `artifact-scaffold.js`:
 * 1–6 well-formed steps in file order.  A bad step is dropped, never cut.
 * @param {unknown} steps - the entry's `steps`.
 * @returns {Array<{ title: string, statement: string, proof: string }>} usable steps.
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
 * The steps one homework write may store: every step must be well formed (a
 * reader-side bad step is dropped, but a new write is refused instead of
 * silently losing half of the result).
 * @param {unknown} value - the scaffold's `steps`.
 * @returns {Array<{ title: string, statement: string, proof: string }> | null} the cleaned steps, or null when unusable.
 */
export function homeworkStepsForStorage(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > SCAFFOLD_STEPS_MAX) return null
  const steps = []
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object') return null
    const title = textOf(entry.title)
    const statement = textOf(entry.statement)
    const proof = textOf(entry.proof)
    if (title === null || statement === null || proof === null) return null
    if (statement === '' || Array.from(title).length > SCAFFOLD_TITLE_MAX) return null
    steps.push({ title, statement, proof })
  }
  return steps
}

/**
 * Parse one homework sidecar.  A wrong book/code, a foreign format or
 * unreadable JSON reads as an empty list.  One bad entry never discards the
 * rest; a repeated (address, mode) pair keeps the first.
 * @param {unknown} text - the sidecar body.
 * @param {{ book: string, code: string }} expected - the product the request is serving.
 * @returns {Array<{ address: string, mode: string, steps: Array<{ title: string, statement: string, proof: string }>, updatedAt: string }>} usable entries.
 */
export function parseHomeworkScaffolds(text, expected) {
  if (expected === null || typeof expected !== 'object') return []
  if (typeof expected.book !== 'string' || typeof expected.code !== 'string') return []
  if (typeof text !== 'string' || text.trim() === '') return []
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  if (parsed.format !== HOMEWORK_SCAFFOLD_FORMAT) return []
  if (parsed.book !== expected.book || parsed.code !== expected.code) return []
  if (!Array.isArray(parsed.items)) return []
  const items = []
  const seen = new Set()
  for (const entry of parsed.items) {
    if (entry === null || typeof entry !== 'object') continue
    if (typeof entry.address !== 'string' || !HOMEWORK_ADDRESS_PATTERN.test(entry.address)) continue
    if (!HOMEWORK_MODES.includes(entry.mode)) continue
    const steps = stepsOf(entry.steps)
    if (steps.length === 0) continue
    const key = `${entry.address}|${entry.mode}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      address: entry.address,
      mode: entry.mode,
      steps,
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
    })
  }
  return items
}

/**
 * Read one homework sidecar; a missing or unreadable file is simply "no
 * break-down".
 * @param {string} path - the `<stem>.homework.json` path.
 * @param {{ book: string, code: string }} expected - the product the request is serving.
 * @returns {Promise<Array<{ address: string, mode: string, steps: Array<{ title: string, statement: string, proof: string }>, updatedAt: string }>>} usable entries.
 */
export async function readHomeworkScaffolds(path, expected) {
  if (typeof path !== 'string' || path === '') return []
  const text = await readFile(path, 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  return parseHomeworkScaffolds(text, expected)
}

/**
 * Merge one break-down into a homework sidecar body.  Only the same question
 * and mode are replaced; the other mode and the other questions stay.  An
 * unreadable/foreign old body reads as empty.
 * @param {string} text - the old sidecar body, or ''.
 * @param {{ book: string, code: string }} expected - the product.
 * @param {{ address: string, mode: string, steps: Array<{ title: string, statement: string, proof: string }>, updatedAt: string }} entry - the new result.
 * @returns {string} the next JSON body.
 */
export function mergeHomeworkScaffold(text, expected, entry) {
  const kept = parseHomeworkScaffolds(typeof text === 'string' ? text : '', expected)
    .filter(item => !(item.address === entry.address && item.mode === entry.mode))
  kept.push({
    address: entry.address,
    mode: entry.mode,
    steps: stepsOf(entry.steps),
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
  })
  kept.sort((left, right) => left.address.localeCompare(right.address)
    || HOMEWORK_MODES.indexOf(left.mode) - HOMEWORK_MODES.indexOf(right.mode))
  return `${JSON.stringify({
    format: HOMEWORK_SCAFFOLD_FORMAT,
    book: expected.book,
    code: expected.code,
    items: kept,
  }, null, 2)}\n`
}
