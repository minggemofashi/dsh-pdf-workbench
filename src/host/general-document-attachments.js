/**
 * Generated question-HTML files inside a general Session's attachment library.
 *
 * The document store stays authoritative. Each rendered document also gets one
 * `.html` attachment under the session's current directory, with a readable
 * filename derived from its title. A hidden manifest records filename + SHA-256
 * so rename/delete can remove only files this feature generated, never a user's
 * same-named upload. Missing files are restored lazily by the attachment list.
 *
 * @module dsh-pdf-workbench/general-document-attachments
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  generalAttachmentDir,
  readGeneralHtmlManifest,
  safeGeneralAttachmentName,
  writeGeneralHtmlManifest,
} from './stores/general-attachments.js'

/**
 * Hash bytes written or read for generated-file ownership.
 * @param {Buffer | string} value - file bytes or rendered HTML.
 * @returns {string} lowercase SHA-256.
 */
function hashOf(value) {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * Read a file's SHA-256, or '' when it cannot be read.
 * @param {string} path - absolute file path.
 * @returns {Promise<string>} lowercase SHA-256 or ''.
 */
async function fileHash(path) {
  try {
    return hashOf(await readFile(path))
  } catch {
    return ''
  }
}

/**
 * Readable, safe `.html` filename derived from a question document title.
 * @param {unknown} title - document title.
 * @returns {string} one basename ending in `.html`.
 */
export function generalDocumentAttachmentName(title) {
  const raw = String(title ?? '').trim().replace(/(?:\.html?)+$/i, '')
  const cleaned = safeGeneralAttachmentName(raw)
    .replace(/^\.+/, '')
    .slice(0, 150)
    .replace(/[. ]+$/u, '')
  return `${cleaned === '' ? 'attachment' : cleaned}.html`
}

/**
 * @param {string} base - readable candidate from {@link generalDocumentAttachmentName}.
 * @param {number} counter - collision number (0 is the bare name).
 * @returns {string} candidate basename.
 */
function numberedName(base, counter) {
  return counter === 0 ? base : `${base.slice(0, -'.html'.length)}-${counter}.html`
}

/**
 * Write/update the generated HTML attachment for one question document.
 * A title change moves the owned file to a new name and removes only the old
 * generated file; a user-modified/uploaded file at that name is never deleted
 * or overwritten.
 * @param {{ root: string, sessionId: string, document: { id: string, title: string }, html: string }} options - current root, Session, document and rendered HTML.
 * @returns {Promise<{ name: string, hash: string } | null>} written generated file, or null for an invalid document.
 */
export async function syncGeneralDocumentAttachment(options) {
  const { root, sessionId, document, html } = options
  if (document === null || typeof document !== 'object' || typeof document.id !== 'string' || document.id === '') return null
  if (typeof html !== 'string') throw new Error('问题 HTML 渲染结果不合法')
  const docId = document.id
  const bytes = Buffer.from(html, 'utf8')
  const hash = hashOf(bytes)
  const dir = generalAttachmentDir(root, sessionId)
  await mkdir(dir, { recursive: true })
  const entries = await readGeneralHtmlManifest(dir)
  const previous = entries[docId]

  let previousOwned = false
  let previousMissing = false
  if (previous !== undefined) {
    const info = await stat(join(dir, previous.name)).catch(() => null)
    if (info === null) previousMissing = true
    else if (info.isFile()) previousOwned = await fileHash(join(dir, previous.name)) === previous.hash
  }

  const occupied = new Set((await readdir(dir).catch(() => [])).map(name => name.toLowerCase()))
  for (const [id, entry] of Object.entries(entries)) {
    if (id !== docId) occupied.add(entry.name.toLowerCase())
  }
  // The document's own old name stays available only while it is still ours
  // (or absent). A user-replaced file keeps its name and forces a suffixed one.
  if (previous !== undefined && (previousOwned || previousMissing)) occupied.delete(previous.name.toLowerCase())

  const base = generalDocumentAttachmentName(document.title)
  let name = base
  let counter = 0
  while (occupied.has(name.toLowerCase())) {
    counter += 1
    name = numberedName(base, counter)
  }
  const target = join(dir, name)
  const temporary = join(dir, `.pdfdesk-html-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`)
  try {
    await writeFile(temporary, bytes)
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }

  const nextEntries = { ...entries, [docId]: { name, hash } }
  try {
    await writeGeneralHtmlManifest(dir, nextEntries)
  } catch (error) {
    // Do not leave a readable orphan when there was no earlier owned file.
    if (previous === undefined || !previousOwned || previous.name !== name) await unlink(target).catch(() => {})
    throw error
  }
  if (previous !== undefined && previousOwned && previous.name !== name) {
    if (await fileHash(join(dir, previous.name)) === previous.hash) await unlink(join(dir, previous.name)).catch(() => {})
  }
  return { name, hash }
}

/**
 * Remove the generated attachment owned by one deleted document.
 * The file is unlinked only when its bytes still match the manifest hash.
 * @param {{ root: string, sessionId: string, documentId: string }} options - current root, Session and document id.
 * @returns {Promise<{ removed: boolean }>} whether an owned file was removed.
 */
export async function removeGeneralDocumentAttachment(options) {
  const { root, sessionId, documentId } = options
  if (typeof documentId !== 'string' || documentId === '') return { removed: false }
  const dir = generalAttachmentDir(root, sessionId)
  const entries = await readGeneralHtmlManifest(dir)
  const entry = entries[documentId]
  if (entry === undefined) return { removed: false }
  let removed = false
  const path = join(dir, entry.name)
  const bytes = await readFile(path).catch(() => null)
  if (bytes !== null && hashOf(bytes) === entry.hash) removed = await unlink(path).then(() => true).catch(() => false)
  const nextEntries = { ...entries }
  delete nextEntries[documentId]
  await writeGeneralHtmlManifest(dir, nextEntries)
  return { removed }
}

/**
 * Restore generated HTML files that are missing or no longer match the manifest
 * (for example documents created before this feature existed). One render/write
 * failure never blocks listing the other attachments or the document API.
 * @param {{ root: string, sessionId: string, documents: Array<object>, render: (document: object) => Promise<string> }} options - current root, Session, stored documents and renderer.
 * @returns {Promise<void>} completion.
 */
export async function ensureGeneralDocumentAttachments(options) {
  const { root, sessionId, documents, render } = options
  if (!Array.isArray(documents) || documents.length === 0) return
  const dir = generalAttachmentDir(root, sessionId)
  const entries = await readGeneralHtmlManifest(dir)
  for (const document of documents) {
    if (document === null || typeof document !== 'object' || typeof document.id !== 'string' || document.id === '') continue
    const entry = entries[document.id]
    if (entry !== undefined) {
      const info = await stat(join(dir, entry.name)).catch(() => null)
      if (info !== null && info.isFile() && await fileHash(join(dir, entry.name)) === entry.hash) continue
    }
    try {
      const html = await render(document)
      await syncGeneralDocumentAttachment({ root, sessionId, document, html })
      Object.assign(entries, await readGeneralHtmlManifest(dir))
    } catch {
      // The document store stays available; the next list request retries.
    }
  }
}
