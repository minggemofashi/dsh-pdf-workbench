/**
 * The read side of the old per-group exercise products under `产物/<book>/<code>/`
 * (片 A, 2026-12-19).
 *
 * The new chapter index (`exercise-quiz.js`) needs the answers, catalog metadata
 * and break-downs the earlier per-group pages already hold, without ever
 * guessing which problem an old page answered. This module therefore:
 *
 *   - discovers the chapter's exercise products exactly as the note page always
 *     has (`exerciseProductsOf`: a stem carrying a 习题 label, addresses from
 *     `.addresses.json` or the count-guarded source fallback);
 *   - reads answers from `<stem>.solutions.json` first, and adopts a `::: prf`
 *     body from the Markdown when a current `.addresses.json` anchors it, or
 *     when there is no address sidecar at all and the stem's 习题 label plus
 *     the exact `##` count map it to one current source group. A present but
 *     stale/unusable sidecar is never overridden by that inference, and a
 *     label/count mismatch is still refused (preserving c02's 「习题一」 draft
 *     safety rule);
 *   - keeps catalog metadata and scaffold steps keyed by the address they belong
 *     to (`headingIndex → address` through the same anchors the renderer uses);
 *   - reports everything it could not place in `unmapped` instead of dropping it
 *     silently.
 *
 * `exerciseAddressesOf` and `exerciseProductsOf` moved here from
 * `routes/notes.js` unchanged; the note routes import them back so there is one
 * discovery rule, not two.
 *
 * @module dsh-pdf-workbench/exercise-legacy
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { addressesNameOf, readHeadingAnchors } from './artifact-addresses.js'
import { readScaffold, scaffoldNameOf } from './artifact-scaffold.js'
import { chapterArtifactDir, listArtifacts } from './artifacts.js'
import { catalogNameOf, readCatalog } from './exercise-catalog.js'
import { bankBoxBodyOf, bankGenericHeadingOf, bankLegacyStarsOf, bankSectionsOf } from './exercise-bank.js'
import { exerciseHeadingCount, exerciseLabelFromStem, exerciseSolutionsFromMarkdown, inferredExerciseAnchors, readSolutions } from './exercise-page.js'
import { isNoteAddress } from './note-cards.js'
import { readSource } from './stores/source.js'

/**
 * The produced files that may stand for an exercise product: the HTML page the
 * pane opens, or the Markdown it was built from (the sidecar sits beside that
 * one). Any other format names no page to open.
 */
const EXERCISE_PRODUCT = /\.(?:html|md|markdown)$/iu

/** The schema marker of `<stem>.addresses.json`; any other number is not ours. */
const ADDRESSES_FORMAT = 1

/** A plain object record, never null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or '' for anything else. */
function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** An ISO timestamp for a file's mtime, or '' when unusable. */
function isoOf(mtimeMs) {
  const value = Number(mtimeMs)
  return Number.isFinite(value) && value > 0 ? new Date(Math.round(value)).toISOString() : ''
}

/**
 * The addresses one exercise product covers, from its `.addresses.json` sidecar.
 *
 * A missing, damaged, foreign or hand-edited sidecar reads as no addresses
 * instead of an error: the note page degrades to the pre-grouping projection.
 * The sidecar belongs to one chapter and one product (the writer stamps both),
 * so a file copied from another chapter is refused as a whole. With no
 * sidecar the caller falls back to the stem's 习题 label and the chapter source
 * (T-132, `inferredExerciseAnchors`), never to a guessed address.
 * @param {string} dir - the chapter's artifact directory.
 * @param {string} stem - the product's file name without its extension.
 * @param {{ book: { id: string }, chapter: { code: string } }} match - the requested chapter.
 * @returns {Promise<string[]>} the P4 addresses, in file order, without duplicates.
 */
export async function exerciseAddressesOf(dir, stem, match) {
  if (typeof dir !== 'string' || dir === '') return []
  const text = await readFile(join(dir, `${stem}.addresses.json`), 'utf8').catch(() => null)
  if (typeof text !== 'string') return []
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  if (parsed.format !== ADDRESSES_FORMAT) return []
  if (parsed.book !== match.book.id || parsed.code !== match.chapter.code) return []
  if (!Array.isArray(parsed.items)) return []
  const addresses = []
  const seen = new Set()
  for (const item of parsed.items) {
    if (item === null || typeof item !== 'object') continue
    const address = typeof item.address === 'string' ? item.address.trim() : ''
    if (!isNoteAddress(address) || seen.has(address)) continue
    seen.add(address)
    addresses.push(address)
  }
  return addresses
}

/**
 * The chapter's produced exercise pages, for the note page's one link row.
 *
 * Both note routes discover the products the same way: list the chapter's
 * produced files, keep the pages whose name carries a 习题 number, and read the
 * sidecar beside each one. A page that names a 习题 group but has no sidecar
 * (a model wrote it directly with `article_pdf`, T-132) is still discovered
 * when its `##` count equals the group's problem count — the same inference
 * the renderer uses. A library without an `artifactDir` (a test harness, an
 * old entry) or an unreadable directory answers `[]`.
 * @param {object | null} library - the active library.
 * @param {{ book: object, chapter: object }} match - the requested chapter.
 * @returns {Promise<Array<{ stem: string, label: string, addresses: string[] }>>} the products.
 */
export async function exerciseProductsOf(library, match) {
  if (library === null || typeof library !== 'object') return []
  if (typeof library.artifactDir !== 'string' || library.artifactDir === '') return []
  let listing
  try {
    listing = await listArtifacts(library, match.book, match.chapter)
  } catch {
    return []
  }
  const seen = new Set()
  const exercises = []
  let sourceRecord = null
  let sourceRead = false
  for (const artifact of listing.artifacts) {
    const name = artifact !== null && typeof artifact === 'object' && typeof artifact.name === 'string'
      ? artifact.name
      : ''
    if (!EXERCISE_PRODUCT.test(name)) continue
    const stem = name.replace(/\.[^.]+$/u, '')
    if (stem === '' || seen.has(stem)) continue
    seen.add(stem)
    const label = exerciseLabelFromStem(stem)
    if (label === '') continue
    let addresses = await exerciseAddressesOf(listing.dir, stem, match)
    if (addresses.length === 0) {
      const markdown = (await readFile(join(listing.dir, `${stem}.md`), 'utf8').catch(() => null))
        ?? (await readFile(join(listing.dir, `${stem}.markdown`), 'utf8').catch(() => null))
      if (typeof markdown !== 'string') continue
      if (!sourceRead) {
        sourceRecord = await readSource(library, match.book.id, match.chapter.code).catch(() => null)
        sourceRead = true
      }
      addresses = inferredExerciseAnchors(sourceRecord, stem, exerciseHeadingCount(markdown)).map(item => item.address)
    }
    if (addresses.length === 0) continue
    exercises.push({ stem, label, addresses })
  }
  return exercises
}

/**
 * One Markdown product (`.md` first, then `.markdown`) with its stat identity.
 * @param {string} dir - the chapter's artifact directory.
 * @param {string} stem - the product stem.
 * @returns {Promise<{ name: string, text: string, info: { size: number, mtimeMs: number } } | null>} the product, or null.
 */
async function readMarkdownProduct(dir, stem) {
  for (const extension of ['md', 'markdown']) {
    const name = `${stem}.${extension}`
    const path = join(dir, name)
    const text = await readFile(path, 'utf8').catch(() => null)
    if (typeof text !== 'string') continue
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isFile()) continue
    return { name, text, info: { size: info.size, mtimeMs: Math.round(info.mtimeMs) } }
  }
  return null
}

/**
 * Read the chapter's old exercise products and attribute everything they carry
 * to P4 addresses.
 *
 * Answers are read from `<stem>.solutions.json` first; a `::: prf` body in the
 * Markdown is adopted only for addresses a **current** `.addresses.json`
 * anchors (the sidecar's `source.size/mtimeMs` must describe this exact
 * Markdown). A Markdown without usable anchors contributes no answers even when
 * its stem names a 习题 group — the count-based inference still lets the note
 * page *discover* that product, but it is never trusted to bind an answer.
 *
 * Catalog metadata is attributed by address and only for addresses the product
 * covers (its anchored addresses plus its answer addresses). Scaffold entries
 * are attributed by `headingIndex → address` through the current anchors (or,
 * with no current sidecar, the same count-guarded stem/group pairing the
 * renderer uses). Anything this cannot place is reported in `unmapped`.
 *
 * Never writes. A missing/unreadable artifact directory is an empty report.
 * @param {{ library?: object | null, match?: { book: { id: string }, chapter: { code: string } } | null, products?: Array<{ stem: string, label?: string, addresses?: string[] }> | null, source?: object | null }} [input] - the chapter and its already-discovered products/source, when the caller has them.
 * @returns {Promise<{ dir: string, products: object[], unmapped: Array<{ stem: string, label: string, reason: string }>, warnings: string[] }>} the report.
 */
export async function readLegacyExerciseProducts(input = {}) {
  const record = isRecord(input) ? input : {}
  const library = record.library
  const match = isRecord(record.match) ? record.match : {}
  const book = trimOf(isRecord(match.book) ? match.book.id : '')
  const code = trimOf(isRecord(match.chapter) ? match.chapter.code : '')
  /** @type {{ dir: string, products: object[], unmapped: Array<{ stem: string, label: string, reason: string }>, warnings: string[] }} */
  const report = { dir: '', products: [], unmapped: [], warnings: [] }
  if (!isRecord(library) || typeof library.artifactDir !== 'string' || library.artifactDir === '') return report
  if (book === '' || code === '') return report
  const expectedMatch = { book: { id: book }, chapter: { code } }
  let listing
  try {
    listing = await listArtifacts(library, expectedMatch.book, expectedMatch.chapter)
  } catch {
    return report
  }
  const dir = typeof listing.dir === 'string' && listing.dir !== ''
    ? listing.dir
    : chapterArtifactDir(library, book, code)
  report.dir = dir

  // The note route already discovered the products it projects; reuse those
  // addresses when given, so the two views can never disagree about a stem.
  const knownAddresses = new Map()
  for (const product of Array.isArray(record.products) ? record.products : []) {
    if (!isRecord(product) || typeof product.stem !== 'string') continue
    knownAddresses.set(product.stem, Array.isArray(product.addresses) ? product.addresses.filter(address => typeof address === 'string') : [])
  }

  const candidates = []
  const seen = new Set()
  for (const artifact of listing.artifacts) {
    const name = artifact !== null && typeof artifact === 'object' && typeof artifact.name === 'string' ? artifact.name : ''
    if (!EXERCISE_PRODUCT.test(name)) continue
    const stem = name.replace(/\.[^.]+$/u, '')
    if (stem === '' || seen.has(stem)) continue
    if (exerciseLabelFromStem(stem) === '') continue
    seen.add(stem)
    candidates.push(stem)
  }

  // Inferred addresses need the chapter source; prefer the one the caller just
  // read for the note page, otherwise fall back to the stored record.
  let sourceRecord = isRecord(record.source) ? record.source : null
  let sourceLoaded = record.source !== undefined
  const sourceOf = async () => {
    if (!sourceLoaded) {
      sourceRecord = await readSource(library, book, code).catch(() => null)
      sourceLoaded = true
    }
    return sourceRecord
  }

  for (const stem of candidates) {
    const label = exerciseLabelFromStem(stem)
    const markdown = await readMarkdownProduct(dir, stem)
    const addressSidecar = await readFile(join(dir, `${stem}.addresses.json`), 'utf8').catch(() => null)
    const addressSidecarAbsent = addressSidecar === null
    let addresses = knownAddresses.get(stem)
    if (addresses === undefined) {
      addresses = await exerciseAddressesOf(dir, stem, expectedMatch)
      if (addresses.length === 0 && markdown !== null) {
        addresses = inferredExerciseAnchors(await sourceOf(), stem, exerciseHeadingCount(markdown.text)).map(item => item.address)
      }
    }

    const expected = { book, code, stem }
    const expectedMarkdown = markdown === null
      ? null
      : { book, code, source: { size: markdown.info.size, mtimeMs: markdown.info.mtimeMs } }
    let anchors = expectedMarkdown === null || markdown === null
      ? []
      : await readHeadingAnchors(join(dir, addressesNameOf(markdown.name)), expectedMarkdown)
    // 2026-12-19 migration compatibility: old model-written exercise pages can
    // have real `::: prf` answers but no addresses.json. When that sidecar is
    // entirely absent, reuse the same count-guarded stem→group inference the
    // renderer already uses for addresses. The inferred list must equal the
    // canonical addresses exactly. Never replace a present-but-stale sidecar.
    if (anchors.length === 0 && addressSidecarAbsent && markdown !== null && addresses.length > 0) {
      const inferred = inferredExerciseAnchors(await sourceOf(), stem, exerciseHeadingCount(markdown.text))
      if (inferred.length === addresses.length && inferred.every((item, index) => item.address === addresses[index])) {
        anchors = inferred
      }
    }

    const answers = new Map()
    for (const item of await readSolutions(join(dir, `${stem}.solutions.json`), expected)) {
      answers.set(item.address, { body: item.body, updatedAt: item.updatedAt, origin: 'solutions' })
    }
    if (markdown !== null && anchors.length > 0) {
      const adoptedAt = isoOf(markdown.info.mtimeMs)
      for (const item of exerciseSolutionsFromMarkdown(markdown.text, anchors.map(anchor => anchor.address), anchors)) {
        if (answers.has(item.address)) continue
        answers.set(item.address, { body: item.body, updatedAt: adoptedAt, origin: 'md' })
      }
    }

    const unmapped = []
    if (markdown !== null && anchors.length === 0 && /^\s*:::\s*prf\s*$/mu.test(markdown.text)) {
      // A proof box without a trusted current map (stale sidecar or a label /
      // count that does not match one group) is never attached by guesswork.
      unmapped.push('prf:no-anchors')
    }

    // 2026-12-19 compatibility: old products written before catalog metadata
    // existed still carried a real heading and a printed ★★★★★ difficulty in
    // their Markdown. Recover both through the same trusted anchors that now
    // attribute answers/scaffolds; the original statement itself stays from
    // the canonical source. Missing fields stay missing (no invented summary/tags).
    const markdownMeta = new Map()
    if (markdown !== null && anchors.length > 0) {
      const mdSections = bankSectionsOf(markdown.text)
      for (const anchor of anchors) {
        const section = mdSections[anchor.headingIndex]
        if (section === undefined) continue
        const statementSource = bankBoxBodyOf(section.body, 'stmt')
        const legacyStars = bankLegacyStarsOf(statementSource)
        const shortTitle = bankGenericHeadingOf(section.heading, anchor.headingIndex + 1)
          ? ''
          : trimOf(section.heading)
        if (shortTitle === '' && legacyStars === null) continue
        markdownMeta.set(anchor.address, {
          shortTitle,
          stars: legacyStars === null ? 0 : legacyStars.stars,
          tags: [],
          summary: '',
          summaryTemplate: 0,
        })
      }
    }
    const meta = new Map(markdownMeta)
    const catalog = await readCatalog(join(dir, catalogNameOf(`${stem}.md`)), { book, code })
    if (catalog !== null) {
      const covered = new Set([...addresses, ...answers.keys()])
      const catalogSeen = new Set()
      for (const item of catalog.items) {
        if (!covered.has(item.address)) {
          unmapped.push(`catalog:${item.address}`)
          continue
        }
        if (catalogSeen.has(item.address)) continue
        catalogSeen.add(item.address)
        const fallback = meta.get(item.address)
        meta.set(item.address, fallback === undefined ? {
          shortTitle: item.shortTitle,
          stars: item.stars,
          tags: item.tags,
          summary: item.summary,
          summaryTemplate: item.summaryTemplate,
        } : {
          shortTitle: item.shortTitle !== '' ? item.shortTitle : fallback.shortTitle,
          stars: item.stars > 0 ? item.stars : fallback.stars,
          tags: item.tags.length > 0 ? item.tags : fallback.tags,
          summary: item.summary !== '' ? item.summary : fallback.summary,
          summaryTemplate: item.summary !== '' ? item.summaryTemplate : fallback.summaryTemplate,
        })
      }
    }

    const scaffolds = new Map()
    if (markdown !== null && expectedMarkdown !== null) {
      // Same anchors the renderer uses: a current sidecar, else the stem/group
      // count pairing. `headingIndex → address` is the only attribution.
      let scaffoldAnchors = anchors
      if (scaffoldAnchors.length === 0 && addresses.length > 0 && exerciseHeadingCount(markdown.text) === addresses.length) {
        scaffoldAnchors = addresses.map((address, headingIndex) => ({ headingIndex, address }))
      }
      if (scaffoldAnchors.length > 0) {
        for (const item of await readScaffold(join(dir, scaffoldNameOf(`${stem}.md`)), expectedMarkdown)) {
          const anchor = scaffoldAnchors.find(entry => entry.headingIndex === item.headingIndex)
          if (anchor === undefined) {
            unmapped.push(`scaffold:${item.headingIndex}:${item.mode}`)
            continue
          }
          let target = scaffolds.get(anchor.address)
          if (target === undefined) {
            target = {}
            scaffolds.set(anchor.address, target)
          }
          if (target[item.mode] === undefined) target[item.mode] = { steps: item.steps }
        }
      }
    }

    const warnings = unmapped.map(reason => `unmapped: ${reason}`)
    const kept = addresses.length > 0 || answers.size > 0 || meta.size > 0 || scaffolds.size > 0
    if (kept) {
      report.products.push({
        stem,
        label,
        addresses: [...addresses],
        answers,
        meta,
        scaffolds,
        unmapped,
        warnings,
      })
    }
    const reasons = unmapped.length > 0 ? unmapped : (kept ? [] : ['no-addresses'])
    for (const reason of reasons) {
      report.unmapped.push({ stem, label, reason })
      if (!kept) report.warnings.push(`unmapped: ${stem}: ${reason}`)
    }
    if (kept) report.warnings.push(...warnings)
  }

  return report
}
