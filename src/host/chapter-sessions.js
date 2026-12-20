/**
 * The chapter's shared-prefix session map: which hidden base session read the
 * chapter once, at which turn boundary, and which branch each mode forked.
 *
 * Kept in `.pdfdesk/cache/<book>/<code>/sessions.json` beside `text.md`. It is
 * derived data: deleting it only means reading the chapter again.
 * @module dsh-pdf-workbench/chapter-sessions
 */

import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** The conversation modes that can fork from the base session (`guide` included). */
export const SESSION_MODES = ['general', 'extract', 'qa', 'exercise', 'guide']

/**
 * Layout of `sessions.json`. Version 3 means "the base and its branches ran
 * under an agent preset". Version 2 maps point at sessions created before the
 * Host composed one: those sessions had no file or shell tools, so their base
 * turn answered with a refusal and every branch inherited that empty prefix.
 * Bumping this rebuilds every chapter once, then the old ones stay gone.
 */
export const CHAPTER_SESSIONS_FORMAT = 3

/**
 * Chapters whose shared prefix a request in this Host process is building right
 * now, keyed `${book}|${code}`. Only the current Host process, lost on crash
 * (仅当前 Host 进程，崩溃即丢): this is the liveness of an in-flight request,
 * not chapter data, so it is never written to `sessions.json` (or anywhere
 * else) and a restart simply starts from "not building".
 * @type {Map<string, number>}
 */
const prefixBuilds = new Map()

/**
 * @param {*} book - book id.
 * @param {*} code - chapter code.
 * @returns {string} the tracker key, or '' when the pair cannot be tracked.
 */
function prefixBuildKey(book, code) {
  if (typeof book !== 'string' || book === '') return ''
  if (typeof code !== 'string' || code === '') return ''
  return `${book}|${code}`
}

/**
 * Note that this Host process started building one chapter's shared prefix.
 * Only the current Host process, lost on crash: never persisted. Repeated
 * calls nest, so two concurrent requests for one chapter read as building
 * until both stop.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {void}
 */
export function beginPrefixBuild(book, code) {
  const key = prefixBuildKey(book, code)
  if (key === '') return
  prefixBuilds.set(key, (prefixBuilds.get(key) ?? 0) + 1)
}

/**
 * Note that one build attempt for this chapter stopped (success, failure or an
 * early return). Only the current Host process, lost on crash: never
 * persisted. An unusable pair or a key nobody began is a no-op.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {void}
 */
export function endPrefixBuild(book, code) {
  const key = prefixBuildKey(book, code)
  if (key === '') return
  const count = prefixBuilds.get(key) ?? 0
  if (count <= 1) prefixBuilds.delete(key)
  else prefixBuilds.set(key, count - 1)
}

/**
 * Whether this Host process is building this chapter's shared prefix right
 * now. Only the current Host process, lost on crash: a restart answers false.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {boolean} true while at least one request is building it.
 */
export function isPrefixBuilding(book, code) {
  const key = prefixBuildKey(book, code)
  return key !== '' && (prefixBuilds.get(key) ?? 0) > 0
}

/**
 * Where one chapter's session map lives.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute `sessions.json` path.
 */
export function chapterSessionsPath(libraryDir, book, code) {
  return join(libraryDir, '.pdfdesk', 'cache', book, code, 'sessions.json')
}

/**
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<object | null>} the map, or null when this chapter never prepared one.
 */
export async function readChapterSessions(libraryDir, book, code) {
  const raw = await readFile(chapterSessionsPath(libraryDir, book, code), 'utf8').catch(() => null)
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Write the map atomically (a half-written base id would make every branch point
 * at a broken session).
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {object} value - the map.
 * @returns {Promise<string>} the path written.
 */
export async function writeChapterSessions(libraryDir, book, code, value) {
  const path = chapterSessionsPath(libraryDir, book, code)
  await mkdir(join(libraryDir, '.pdfdesk', 'cache', book, code), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
  return path
}

/**
 * Whether a recorded map still matches the PDF it was made from.
 *
 * A page prefix reads the book's content. The OCR vault may later append its
 * own package, or an invisible OCR layer, to that same PDF: the visible pages
 * and the original byte prefix do not change, only the file's size/mtime.
 * `verifiedOcrAnchor` is the optional proof for that one case: the caller has
 * checked the embedded package against the current PDF and hands over its
 * original-prefix anchor. When the prefix was recorded for exactly those
 * original bytes, it is still the same book content and remains usable. Any
 * other stat change still makes it stale; without the proof nothing changes.
 * @param {object | null} manifest - the stored map.
 * @param {{ size: number, mtimeMs: number }} pdf - the PDF's current identity.
 * @param {{ bytes: number, sha256: string } | null} [verifiedOcrAnchor] - verified append-only OCR anchor.
 * @returns {boolean} true when the PDF changed (or the map is unusable).
 */
export function chapterSessionsStale(manifest, pdf, verifiedOcrAnchor = null) {
  if (manifest === null || typeof manifest !== 'object') return true
  if (manifest.format !== CHAPTER_SESSIONS_FORMAT) return true
  if (typeof manifest.base !== 'object' || manifest.base === null) return true
  if (typeof manifest.base.id !== 'string' || manifest.base.id === '') return true
  if (typeof manifest.base.atSeq !== 'number' || manifest.base.atSeq < 1) return true
  const known = manifest.pdf
  if (typeof known !== 'object' || known === null) return true
  if (known.size === pdf.size && known.mtimeMs === pdf.mtimeMs) return false
  const anchor = verifiedOcrAnchor !== null && typeof verifiedOcrAnchor === 'object' ? verifiedOcrAnchor : null
  return anchor === null
    || !Number.isInteger(anchor.bytes) || anchor.bytes <= 0
    || typeof anchor.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(anchor.sha256)
    // Renewal records the post-append identity. On this host the reported
    // mtime can settle a moment after the append (c02: recorded 1224, actual
    // 1356), so accept the current size too when the verified anchor still
    // proves the original byte prefix. A size difference still refuses.
    || (known.size !== anchor.bytes && known.size !== pdf.size)
    || pdf.size <= anchor.bytes
}

/**
 * Carry one chapter's prefix identity across our own append-only OCR embed.
 *
 * Only a manifest that names the exact pre-embed PDF is renewed. The new
 * identity is the file we just wrote; a missing/other manifest is untouched,
 * and a failure here never fails the paid OCR save.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number }} before - PDF stat before the embed.
 * @param {{ size: number, mtimeMs: number }} after - PDF stat after the embed.
 * @returns {Promise<boolean>} true when the manifest was renewed.
 */
export async function renewChapterSessionsAfterAppend(libraryDir, book, code, before, after) {
  try {
    if (before === null || typeof before !== 'object' || after === null || typeof after !== 'object') return false
    if (!(Number(after.size) > Number(before.size))) return false
    const manifest = await readChapterSessions(libraryDir, book, code)
    if (manifest === null || manifest.format !== CHAPTER_SESSIONS_FORMAT) return false
    if (manifest.base === null || typeof manifest.base !== 'object' || typeof manifest.base.id !== 'string' || manifest.base.id === '') return false
    if (typeof manifest.base.atSeq !== 'number' || manifest.base.atSeq < 1) return false
    if (manifest.pdf === null || typeof manifest.pdf !== 'object') return false
    if (manifest.pdf.size !== before.size || manifest.pdf.mtimeMs !== before.mtimeMs) return false
    await writeChapterSessions(libraryDir, book, code, {
      ...manifest,
      pdf: { size: after.size, mtimeMs: after.mtimeMs },
    })
    return true
  } catch {
    return false
  }
}

/**
 * Move a stale map aside instead of deleting anything the user might still want
 * to inspect. Only `sessions.json` moves: `text.md` belongs to the current PDF
 * and the caller has already refreshed it right before this call, so moving it
 * would leave the base prompt pointing at a file that no longer exists.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<string>} the `.stale` folder the old map moved into.
 */
export async function staleChapterSessions(libraryDir, book, code) {
  const at = join(libraryDir, '.pdfdesk', 'cache', '.stale', book, code, String(Date.now()))
  await mkdir(at, { recursive: true })
  const from = join(libraryDir, '.pdfdesk', 'cache', book, code, 'sessions.json')
  const to = join(at, 'sessions.json')
  try {
    await rename(from, to)
  } catch {
    // not present: nothing to move
  }
  return at
}

/**
 * Record the hidden base session and the turn boundary that branches fork at.
 * @param {object} manifest - the current map (or null).
 * @param {{ id: string, atSeq: number }} base - the base session.
 * @param {{ size: number, mtimeMs: number }} pdf - the PDF it read.
 * @returns {object} the next map.
 */
export function withBaseSession(manifest, base, pdf) {
  const current = manifest !== null && typeof manifest === 'object' ? manifest : {}
  return { ...current, format: CHAPTER_SESSIONS_FORMAT, base: { id: base.id, atSeq: base.atSeq }, pdf: { size: pdf.size, mtimeMs: pdf.mtimeMs }, branches: current.branches ?? {} }
}

/**
 * Remember which session serves one mode. Forking twice for the same mode would
 * split its history, so the first branch wins.
 * @param {object} manifest - the current map.
 * @param {string} mode - one of `SESSION_MODES`.
 * @param {string} sessionId - the branch session.
 * @returns {object} the next map.
 */
export function withBranchSession(manifest, mode, sessionId) {
  if (!SESSION_MODES.includes(mode)) throw new Error(`未知模式：${mode}`)
  const branches = manifest !== null && typeof manifest.branches === 'object' && manifest.branches !== null ? manifest.branches : {}
  return { ...manifest, branches: { ...branches, [mode]: String(sessionId) } }
}

/**
 * @param {object | null} manifest - the map.
 * @param {string} mode - one of `SESSION_MODES`.
 * @returns {string} the branch session id, or '' when the mode has not forked yet.
 */
export function branchSessionId(manifest, mode) {
  const branches = manifest !== null && typeof manifest.branches === 'object' && manifest.branches !== null ? manifest.branches : {}
  return typeof branches[mode] === 'string' ? branches[mode] : ''
}

/**
 * Forget one mode's branch, so the next request for that mode forks a fresh
 * conversation instead of reopening the old one. Both halves of the mapping go:
 * the branch id, and the section-only marker `ensureBranchSession` writes
 * beside it. Other modes are left exactly as they are, and the rest of the map
 * (`base`, `pdf`, `format`) is untouched.
 *
 * A caller that also wants to hide the old conversation reads its id first with
 * {@link branchSessionId} and archives it in the workspace registry; this map
 * only remembers branch ids, not which sessions the sidebar hides.
 * @param {object | null} manifest - the current map.
 * @param {string} [mode] - one of `SESSION_MODES`; 导读 by default (N7c).
 * @returns {object | null} the next map (the same one when that mode has no branch).
 */
export function withoutBranchSession(manifest, mode = 'guide') {
  if (!SESSION_MODES.includes(mode)) throw new Error(`未知模式：${mode}`)
  if (manifest === null || typeof manifest !== 'object') return manifest
  const branches = manifest.branches !== null && typeof manifest.branches === 'object' ? manifest.branches : null
  const sections = manifest.sections !== null && typeof manifest.sections === 'object' ? manifest.sections : null
  const hasBranch = branches !== null && mode in branches
  const hasSection = sections !== null && mode in sections
  if (!hasBranch && !hasSection) return manifest
  const next = { ...manifest }
  if (branches !== null) {
    const kept = { ...branches }
    delete kept[mode]
    next.branches = kept
  }
  if (sections !== null) {
    const kept = { ...sections }
    delete kept[mode]
    next.sections = kept
  }
  return next
}

/**
 * Forget every chapter's shared prefix: extracted text, base/branch maps and
 * any stale leftovers under `.pdfdesk/cache`. User sessions, PDFs and
 * annotations live elsewhere and are untouched.
 * @param {string} libraryDir - the library root.
 * @returns {Promise<{ removed: number }>} how many chapter folders were dropped.
 */
export async function clearSharedPrefixCache(libraryDir) {
  const root = join(libraryDir, '.pdfdesk', 'cache')
  let removed = 0
  const books = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const book of books) {
    if (!book.isDirectory() || book.name === '.stale') continue
    const chapters = await readdir(join(root, book.name), { withFileTypes: true }).catch(() => [])
    removed += chapters.filter(chapter => chapter.isDirectory()).length
  }
  await rm(root, { recursive: true, force: true })
  return { removed }
}
