/**
 * Auto-created exercise cards for the chapter notebook (2026-12-17).
 *
 * Once an exercise HTML page exists, every problem it covers gets one linked
 * `exercise` block on its own P4 address. The card opens the exercise product
 * at that problem and the note page adds the usual 「跳转原文」 button. The
 * notebook is updated in place and idempotently: existing reader cards and
 * blocks keep their content, order and prune state; only the linked exercise
 * block for the same product at each problem address is added or refreshed.
 *
 * No model is called, and no new route, schema field, locale key or storage
 * key is introduced: the block shape is the existing `exercise` block accepted
 * by the notebook store since 2026-12-13 (`{ type, title, text, link }`).
 *
 * @module dsh-pdf-workbench/exercise-note-cards
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { chapterArtifactDir } from './artifacts.js'
import { exerciseGroupsOf, exerciseLabelFromStem } from './exercise-page.js'
import { cardOf, readNotebook, upsertCard, writeNotebook } from './stores/notebook.js'

/**
 * The fixed card copy for one problem. The product label is the book's own
 * 习题组 name and `number` is the printed problem number the source carries.
 * @param {{ stem: string, label: string }} group - the exercise product.
 * @param {{ address: string, number?: string }} problem - one problem in it.
 * @param {number} index - zero-based fallback when the source has no number.
 * @returns {{ type: 'exercise', title: string, text: string, link: string }} the block body.
 */
export function exerciseCardBlock(group, problem, index = 0) {
  const number = typeof problem?.number === 'string' && problem.number.trim() !== ''
    ? problem.number.trim()
    : String(index + 1)
  const title = `${group.label} · 第 ${number} 题`
  return {
    type: 'exercise',
    title,
    text: `打开《${group.label} 解答》第 ${number} 题`,
    link: group.stem,
  }
}

/**
 * Pure notebook updater: add/refresh the linked exercise block at each problem
 * address of the supplied ready products. Existing cards keep their kind,
 * title, page, other blocks and review/prune state; a matching existing
 * exercise block keeps its id and createdAt when refreshed.
 * @param {object} notebook - the chapter notebook.
 * @param {Array<{ stem: string, label: string, addresses: string[], problems: Array<object> }>} products - HTML-ready exercise products.
 * @param {number} [now] - update time.
 * @returns {{ notebook: object, changed: boolean }} the next notebook and whether it differs.
 */
export function syncExerciseCardsInNotebook(notebook, products, now = Date.now()) {
  let next = notebook
  let changed = false
  for (const product of Array.isArray(products) ? products : []) {
    if (product === null || typeof product !== 'object') continue
    const stem = typeof product.stem === 'string' ? product.stem.trim() : ''
    const label = typeof product.label === 'string' && product.label.trim() !== ''
      ? product.label.trim()
      : '习题'
    if (stem === '') continue
    const addresses = Array.isArray(product.addresses) ? product.addresses : []
    const problems = Array.isArray(product.problems) ? product.problems : []
    for (let index = 0; index < addresses.length; index += 1) {
      const address = typeof addresses[index] === 'string' ? addresses[index].trim() : ''
      if (address === '') continue
      const problem = problems.find(item => item !== null && typeof item === 'object' && item.address === address)
        ?? { address, number: '' }
      const desired = exerciseCardBlock({ stem, label }, problem, index)
      const currentCard = cardOf(next, address)
      const blocks = currentCard !== null && Array.isArray(currentCard.blocks) ? currentCard.blocks : []
      const existing = blocks.find(block => block !== null && typeof block === 'object'
        && block.type === 'exercise' && block.link === stem)
      if (existing !== undefined && existing.title === desired.title && existing.text === desired.text) continue
      const input = {
        address,
        kind: currentCard !== null && typeof currentCard.kind === 'string' ? currentCard.kind : 'exercise',
        ...(currentCard !== null && typeof currentCard.title === 'string' && currentCard.title !== ''
          ? { title: currentCard.title }
          : { title: desired.title }),
        ...(currentCard !== null && Number.isFinite(Number(currentCard.page)) && Number(currentCard.page) > 0
          ? { page: Number(currentCard.page) }
          : Number.isFinite(Number(problem.page)) && Number(problem.page) > 0 ? { page: Number(problem.page) } : {}),
        blocks: [{ ...desired, ...(existing !== undefined && typeof existing.id === 'string' ? { id: existing.id } : {}) }],
      }
      const updated = upsertCard(next, input, now)
      if (updated !== next) {
        next = updated
        changed = true
      }
    }
  }
  return { notebook: changed ? { ...next, updatedAt: now } : next, changed }
}

/**
 * Find the source group matching one discovered exercise product.
 * @param {object} source - the chapter source.
 * @param {{ addresses: string[] }} product - discovered product.
 * @returns {object | null} the matching group or null.
 */
function groupForProduct(source, product) {
  const addresses = Array.isArray(product.addresses) ? product.addresses : []
  for (const group of exerciseGroupsOf(source)) {
    if (group.addresses.length === addresses.length && group.addresses.every(address => addresses.includes(address))) {
      return group
    }
  }
  return null
}

/**
 * Ensure the chapter notebook has one linked card per problem for every
 * exercise product whose HTML has actually been written.
 *
 * Callers may pass one freshly written `{ stem, group }`, one `{ stem }` whose
 * group is found from its product label and the chapter `source`, or the chapter's
 * discovered `{ products }` (the read list from `exerciseProductsOf`). HTML
 * presence is checked on disk here, so a Markdown-only product never creates
 * cards; a later HTML write will. Reading/writing uses the existing notebook
 * store only.
 * @param {{ library: object, book: string, code: string, source: object, notebook?: object, products?: object[], stem?: string, group?: object }} input - where and what to sync.
 * @returns {Promise<{ notebook: object, changed: boolean }>} the notebook after sync.
 */
export async function syncExerciseNoteCards(input) {
  const book = typeof input.book === 'string' ? input.book : ''
  const code = typeof input.code === 'string' ? input.code : ''
  let notebook = input.notebook ?? await readNotebook(input.library, book, code)
  const dir = chapterArtifactDir(input.library, book, code)
  /** @type {Array<{ stem: string, label: string, addresses: string[], problems: object[] }>} */
  const ready = []
  if (typeof input.stem === 'string' && input.stem !== '') {
    let group = input.group !== null && typeof input.group === 'object' ? input.group : null
    if (group === null && input.source !== null && typeof input.source === 'object') {
      const label = exerciseLabelFromStem(input.stem)
      if (label !== '') group = exerciseGroupsOf(input.source).find(item => item.label === label) ?? null
    }
    const info = await stat(join(dir, `${input.stem}.html`)).catch(() => null)
    if (info !== null && info.isFile() && group !== null) {
      ready.push({
        stem: input.stem,
        label: group.label,
        addresses: group.addresses,
        problems: group.problems,
      })
    }
  } else {
    for (const product of Array.isArray(input.products) ? input.products : []) {
      if (product === null || typeof product !== 'object' || typeof product.stem !== 'string') continue
      const info = await stat(join(dir, `${product.stem}.html`)).catch(() => null)
      if (info === null || !info.isFile()) continue
      const group = groupForProduct(input.source, product)
      if (group === null) continue
      ready.push({
        stem: product.stem,
        label: group.label,
        addresses: group.addresses,
        problems: group.problems,
      })
    }
  }
  if (ready.length === 0) return { notebook, changed: false }
  const result = syncExerciseCardsInNotebook(notebook, ready)
  if (result.changed) notebook = await writeNotebook(input.library, book, code, result.notebook)
  return { notebook, changed: result.changed }
}
