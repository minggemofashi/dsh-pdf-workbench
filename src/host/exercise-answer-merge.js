/**
 * The canonical answer/metadata merge shared by the browser write route and
 * the AI exercise-batch bridge.
 *
 * The route `POST /pdfdesk/chapter-exercises/answers` and the Host tool
 * `pdfdesk_exercise_batch` both write one chapter's `index.json`. Keeping the
 * merge here means the two callers cannot drift in which addresses win, what
 * an answer row looks like, or how catalog metadata is folded into `meta`.
 * Nothing in this module touches the filesystem; callers own the lock and the
 * atomic write.
 *
 * @module dsh-pdf-workbench/exercise-answer-merge
 */
import { normalizeCatalogItem } from './exercise-catalog.js'
import { CANONICAL_ANSWER_ORIGIN } from './exercise-quiz.js'
import { isNoteAddress } from './note-cards.js'

/** A plain object record, never null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** One row of `index.meta` merged with one fresh normalized catalog item. */
export function mergeCanonicalMeta(previous, item) {
  const base = isRecord(previous) ? previous : {}
  const previousStars = Number(base.stars)
  const previousTemplate = Number(base.summaryTemplate)
  const gave = item.shortTitle !== '' || item.stars > 0 || item.tags.length > 0 || item.summary !== ''
  if (!gave && (previous === null || previous === undefined)) return null
  return {
    shortTitle: item.shortTitle !== '' ? item.shortTitle : (typeof base.shortTitle === 'string' ? base.shortTitle : ''),
    stars: item.stars > 0 ? item.stars : (Number.isFinite(previousStars) ? previousStars : 0),
    tags: item.tags.length > 0
      ? item.tags
      : (Array.isArray(base.tags) ? base.tags.filter(tag => typeof tag === 'string') : []),
    summary: item.summary !== '' ? item.summary : (typeof base.summary === 'string' ? base.summary : ''),
    summaryTemplate: item.summary !== ''
      ? item.summaryTemplate
      : (Number.isFinite(previousTemplate) ? previousTemplate : 0),
  }
}

/**
 * The answers one request's `items` field carries, read like a fenced answer.
 * @param {unknown[]} items - the raw field.
 * @returns {Array<{ address: string, body: string }>} the answers, in field order.
 */
export function solutionsFromItems(items) {
  const answers = new Map()
  for (const entry of Array.isArray(items) ? items : []) {
    if (!isRecord(entry)) continue
    const address = typeof entry.address === 'string' ? entry.address.trim() : ''
    const body = typeof entry.body === 'string' ? entry.body.trim() : ''
    if (!isNoteAddress(address) || body === '') continue
    answers.set(address, body)
  }
  const list = []
  for (const [address, body] of answers) list.push({ address, body })
  return list
}

/**
 * Fold one batch of already-validated answers and raw catalog items into a
 * copy of the canonical chapter index. The caller validates that `fresh` only
 * covers the addressed group and current questions.
 * @param {{ index: object, fresh: Array<{ address: string, body: string }>, catalog?: unknown, questionAddresses: Set<string> | readonly string[], now: string }} input - current index, the answers, the metadata fence and the chapter's current addresses.
 * @returns {object} the next index (answers/meta merged, `generatedAt` set).
 */
export function mergeCanonicalAnswerState(input) {
  const record = isRecord(input) ? input : {}
  const index = isRecord(record.index) ? record.index : {}
  const known = record.questionAddresses instanceof Set
    ? record.questionAddresses
    : new Set(Array.isArray(record.questionAddresses) ? record.questionAddresses : [])
  const now = typeof record.now === 'string' && record.now !== '' ? record.now : new Date().toISOString()
  const answers = { ...(isRecord(index.answers) ? index.answers : {}) }
  for (const item of Array.isArray(record.fresh) ? record.fresh : []) {
    if (!isRecord(item)) continue
    const address = typeof item.address === 'string' ? item.address : ''
    const body = typeof item.body === 'string' ? item.body : ''
    if (!known.has(address) || body.trim() === '') continue
    answers[address] = { body, updatedAt: now, origin: CANONICAL_ANSWER_ORIGIN }
  }
  const meta = { ...(isRecord(index.meta) ? index.meta : {}) }
  if (Array.isArray(record.catalog)) {
    for (const raw of record.catalog) {
      const item = normalizeCatalogItem(raw)
      if (item === null || !known.has(item.address)) continue
      const merged = mergeCanonicalMeta(meta[item.address], item)
      if (merged !== null) meta[item.address] = merged
    }
  }
  return { ...index, answers, meta, generatedAt: now }
}
