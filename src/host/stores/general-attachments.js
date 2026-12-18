/**
 * Per-general-Session attachment library (G3 slice).
 *
 * Files live under `<dataDir>/general/attachments/<sessionId>/` and are
 * deliberately separate from the chapter attachment store. Any file type is
 * accepted (the model capability warning belongs to the browser), names are
 * flattened to one safe basename, duplicates get `-2`, `-3` suffixes and the
 * per-file ceiling is 50 MB. No manifest is required: `addedAt` is the file's
 * mtime, so a copy interrupted before metadata write cannot leave an orphan
 * hidden from the list.
 *
 * @module dsh-pdf-workbench/stores/general-attachments
 */
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

/** Per-file ceiling for one general attachment. */
export const MAX_GENERAL_ATTACHMENT_BYTES = 50 * 1024 * 1024

/** Hidden manifest mapping generated question documents to owned HTML files. */
export const GENERAL_HTML_MANIFEST = '.pdfdesk-question-html.json'

/** A session id: the same shape the registry accepts. */
const SESSION_ID = /^[\w-]{1,80}$/

/**
 * Safe directory for one Session's attachments.
 * @param {string} root - `<dataDir>/general/attachments`.
 * @param {string} sessionId - native Session id.
 * @returns {string} absolute directory.
 */
export function generalAttachmentDir(root, sessionId) {
  if (!SESSION_ID.test(String(sessionId ?? ''))) throw Object.assign(new Error('sessionId 不合法'), { code: 'invalid-session' })
  return join(root, String(sessionId))
}

/**
 * Flatten a browser filename to one safe basename.
 * @param {string} value - proposed name.
 * @returns {string} safe name (never empty).
 */
export function safeGeneralAttachmentName(value) {
  const raw = String(value ?? '')
  const base = basename(raw.replace(/\\/g, '/')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
  return base === '' || base === '.' || base === '..' ? 'attachment' : base.slice(0, 160)
}

/**
 * Read the generated-HTML ownership manifest of one Session directory.
 * A missing or malformed manifest means "no generated files are trusted".
 * @param {string} dir - absolute Session attachment directory.
 * @returns {Promise<Record<string, { name: string, hash: string }>>} entries by document id.
 */
export async function readGeneralHtmlManifest(dir) {
  let parsed
  try {
    parsed = JSON.parse(await readFile(join(dir, GENERAL_HTML_MANIFEST), 'utf8'))
  } catch {
    return {}
  }
  const raw = parsed !== null && typeof parsed === 'object' && parsed.entries !== null && typeof parsed.entries === 'object'
    ? parsed.entries
    : {}
  const entries = {}
  for (const [documentId, entry] of Object.entries(raw)) {
    if (!/^[\w-]{1,120}$/.test(documentId) || entry === null || typeof entry !== 'object') continue
    if (typeof entry.name !== 'string' || typeof entry.hash !== 'string' || !/^[0-9a-f]{64}$/.test(entry.hash)) continue
    const name = safeGeneralAttachmentName(entry.name)
    if (name !== entry.name || !/\.html?$/i.test(name)) continue
    entries[documentId] = { name, hash: entry.hash }
  }
  return entries
}

/**
 * Atomically persist the generated-HTML ownership manifest for one Session.
 * @param {string} dir - absolute Session attachment directory.
 * @param {Record<string, { name: string, hash: string }>} entries - entries by document id.
 * @returns {Promise<void>} completion.
 */
export async function writeGeneralHtmlManifest(dir, entries) {
  await mkdir(dir, { recursive: true })
  const temporary = join(dir, `.pdfdesk-question-html-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`)
  try {
    await writeFile(temporary, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, 'utf8')
    await rename(temporary, join(dir, GENERAL_HTML_MANIFEST))
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

/**
 * Coarse kind for the attachment row; the store itself accepts every type.
 * @param {string} name - safe filename.
 * @returns {'pdf' | 'image' | 'text' | 'file'} kind.
 */
function generalAttachmentKind(name) {
  const extension = extname(name).slice(1).toLowerCase()
  if (extension === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(extension)) return 'image'
  if (['md', 'txt', 'json', 'csv', 'tsv', 'html', 'css', 'js', 'ts', 'py', 'tex', 'yaml', 'yml'].includes(extension)) return 'text'
  return 'file'
}

/**
 * List one Session's attachments, newest first.
 * @param {string} root - attachment library root.
 * @param {string} sessionId - native Session id.
 * @returns {Promise<Array<{ name: string, kind: string, bytes: number, addedAt: number }>>} items.
 */
export async function listGeneralAttachments(root, sessionId) {
  const dir = generalAttachmentDir(root, sessionId)
  const names = await readdir(dir).catch(() => [])
  const items = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const info = await stat(join(dir, name)).catch(() => null)
    if (info === null || !info.isFile()) continue
    items.push({ name, kind: generalAttachmentKind(name), bytes: info.size, addedAt: info.mtimeMs })
  }
  items.sort((left, right) => right.addedAt - left.addedAt || left.name.localeCompare(right.name))
  return items
}

/**
 * Store one uploaded file in its Session's library.
 * @param {{ root: string, sessionId: string, name: string, data: Buffer | Uint8Array }} options - library, Session, filename and bytes.
 * @returns {Promise<{ name: string, kind: string, bytes: number, addedAt: number }>} stored item.
 */
export async function addGeneralAttachment(options) {
  const dir = generalAttachmentDir(options.root, options.sessionId)
  if (!(options.data instanceof Uint8Array)) throw Object.assign(new Error('附件内容不合法'), { code: 'invalid-data' })
  const bytes = Buffer.from(options.data)
  if (bytes.byteLength === 0) throw Object.assign(new Error('附件是空文件'), { code: 'empty-file' })
  if (bytes.byteLength > MAX_GENERAL_ATTACHMENT_BYTES) throw Object.assign(new Error('附件超过 50 MB'), { code: 'too-large' })
  await mkdir(dir, { recursive: true })
  const wanted = safeGeneralAttachmentName(options.name)
  const extension = extname(wanted)
  const stem = wanted.slice(0, Math.max(1, wanted.length - extension.length))
  const taken = new Set((await readdir(dir).catch(() => [])).map(name => name.toLowerCase()))
  const htmlManifest = await readGeneralHtmlManifest(dir)
  for (const entry of Object.values(htmlManifest)) taken.add(entry.name.toLowerCase())
  let name = wanted
  let counter = 0
  while (taken.has(name.toLowerCase())) {
    counter += 1
    name = `${stem}-${counter}${extension}`
  }
  const temporary = join(dir, `.pdfdesk-upload-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`)
  try {
    await writeFile(temporary, bytes)
    await rename(temporary, join(dir, name))
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
  return { name, kind: generalAttachmentKind(name), bytes: bytes.byteLength, addedAt: Date.now() }
}

/**
 * Remove one file by its safe basename.
 * @param {{ root: string, sessionId: string, name: string }} options - library, Session and filename.
 * @returns {Promise<{ removed: boolean }>} whether a file was removed.
 */
export async function removeGeneralAttachment(options) {
  const dir = generalAttachmentDir(options.root, options.sessionId)
  const name = safeGeneralAttachmentName(options.name)
  const removed = await unlink(join(dir, name)).then(() => true).catch(() => false)
  return { removed }
}
