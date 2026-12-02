/**
 * The library's `回收站`: what goes in, what is listed, and how one item goes
 * back where it came from.
 *
 * Every move writes a sidecar (`<entry>.trash.json`) recording the original
 * path. Without it a restore could only guess between `分片/` and `整本/`, and
 * a translated chapter could land in the wrong folder; with it, restore is a
 * plain move back. Old trash entries without a sidecar are still listed and get
 * the historical guess (split folder or whole PDF).
 * @module dsh-pdf-workbench/trash-store
 */
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'

/** The trash folder inside one library. */
const TRASH_FOLDER = '回收站'

/**
 * The trash folder path.
 * @param {string} libraryDir - the library root.
 * @returns {string} absolute path.
 */
function trashDirOf(libraryDir) {
  return join(libraryDir, TRASH_FOLDER)
}

/**
 * Whether a relative path stays inside the library.
 * @param {string} value - a relative path.
 * @returns {boolean} safe?
 */
function insideLibrary(value) {
  if (typeof value !== 'string' || value === '') return false
  if (isAbsolute(value)) return false
  if (value === '..' || value.startsWith(`..${'/'}`) || value.startsWith(`..${'\\'}`)) return false
  return true
}

/**
 * Move one file or folder into the trash and record where it came from.
 * @param {{ libraryDir: string, source: string, bucket?: string, kind?: string }} options - library, source path and an optional subfolder (`译文`).
 * @returns {Promise<{ path: string, record: object }>} the trash entry and its sidecar.
 */
export async function toTrash(options) {
  const libraryDir = String(options.libraryDir ?? '')
  const source = String(options.source ?? '')
  const trashRoot = trashDirOf(libraryDir)
  const bucket = typeof options.bucket === 'string' && options.bucket !== '' ? options.bucket : ''
  const targetDir = bucket === '' ? trashRoot : join(trashRoot, bucket)
  await mkdir(targetDir, { recursive: true })
  const stamp = Date.now()
  const name = `${stamp}-${basename(source)}`
  const target = join(targetDir, name)
  await rename(source, target)
  const rel = relative(libraryDir, source)
  const record = {
    from: insideLibrary(rel) ? rel.replace(/\\/gu, '/') : '',
    name: basename(source),
    kind: typeof options.kind === 'string' ? options.kind : 'file',
    bucket,
    at: stamp,
  }
  try {
    await writeFile(`${target}.trash.json`, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  } catch {
    // the entry is already in the trash; a missing sidecar only weakens the guess
  }
  return { path: target, record }
}

/**
 * Sum the files under a folder (used for a trashed split book's size).
 * @param {string} root - folder.
 * @returns {Promise<{ files: number, bytes: number }>} totals.
 */
async function measure(root) {
  let files = 0
  let bytes = 0
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      const inner = await measure(path)
      files += inner.files
      bytes += inner.bytes
      continue
    }
    const info = await stat(path).catch(() => null)
    if (info === null) continue
    files += 1
    bytes += info.size
  }
  return { files, bytes }
}

/**
 * Describe one trash entry, preferring its sidecar and falling back to the
 * entry name.
 * @param {string} libraryDir - the library root.
 * @param {string} entryPath - absolute entry path.
 * @param {string} relEntry - path relative to the trash root (with `/`).
 * @param {boolean} isDirectory - whether it is a folder.
 * @returns {Promise<object>} the list row.
 */
async function describe(libraryDir, entryPath, relEntry, isDirectory) {
  const info = await stat(entryPath).catch(() => null)
  let record = null
  try {
    const parsed = JSON.parse(await readFile(`${entryPath}.trash.json`, 'utf8'))
    record = parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    record = null
  }
  const measured = isDirectory ? await measure(entryPath) : { files: 1, bytes: info === null ? 0 : info.size }
  const stamped = /^(\d{10,})-([\s\S]+)$/u.exec(basename(relEntry))
  const originalName = record !== null && typeof record.name === 'string' && record.name !== ''
    ? record.name
    : stamped === null ? basename(relEntry) : stamped[2]
  const at = record !== null && Number.isFinite(Number(record.at))
    ? Number(record.at)
    : stamped === null ? (info === null ? 0 : info.mtimeMs) : Number(stamped[1])
  // The historical guess, only used when the item predates the sidecar.
  const from = record !== null && insideLibrary(record.from) ? String(record.from).replace(/\\/gu, '/') : ''
  const guess = from !== '' ? from : isDirectory
    ? `分片/${originalName}`
    : `整本/${originalName}`
  return {
    entry: relEntry.split('\\').join('/'),
    name: originalName,
    kind: isDirectory ? 'dir' : 'file',
    bytes: measured.bytes,
    files: measured.files,
    at,
    from: guess,
    restorable: from !== '' || /\.pdf$/iu.test(originalName) || isDirectory,
  }
}

/**
 * List one library's trash, newest first.
 * @param {string} libraryDir - the library root.
 * @returns {Promise<object[]>} the rows.
 */
export async function listTrash(libraryDir) {
  const trashRoot = trashDirOf(libraryDir)
  const rows = []
  for (const entry of await readdir(trashRoot, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.endsWith('.trash.json')) continue
    if (entry.name === '译文' && entry.isDirectory()) {
      for (const sub of await readdir(join(trashRoot, entry.name), { withFileTypes: true }).catch(() => [])) {
        if (sub.name.endsWith('.trash.json')) continue
        rows.push(await describe(libraryDir, join(trashRoot, entry.name, sub.name), `${entry.name}/${sub.name}`, sub.isDirectory()))
      }
      continue
    }
    rows.push(await describe(libraryDir, join(trashRoot, entry.name), entry.name, entry.isDirectory()))
  }
  return rows.sort((left, right) => right.at - left.at)
}

/**
 * Pick a destination that does not exist yet: `name.pdf`, `name-2.pdf`, …
 * @param {string} target - wanted path.
 * @returns {Promise<string>} a free path.
 */
async function freeTarget(target) {
  const extension = extname(target)
  const stem = target.slice(0, target.length - extension.length)
  let candidate = target
  let index = 2
  while (index < 1000) {
    if (await stat(candidate).catch(() => null) === null) return candidate
    candidate = `${stem}-${index}${extension}`
    index += 1
  }
  return candidate
}

/**
 * Move one trash entry back to its recorded place, or the best guess.
 * A same-name file is never overwritten: the restored copy gets `-2`.
 * @param {{ libraryDir: string, entry: string }} options - library and the row's `entry` value.
 * @returns {Promise<{ restored: string, from: string }>} where it landed.
 */
export async function restoreTrashEntry(options) {
  const libraryDir = String(options.libraryDir ?? '')
  const entry = String(options.entry ?? '').replace(/\\/gu, '/')
  if (entry === '' || entry.startsWith('/') || entry.split('/').includes('..')) {
    throw Object.assign(new Error('回收站条目名不合法'), { code: 'bad-entry' })
  }
  const trashRoot = trashDirOf(libraryDir)
  const source = join(trashRoot, ...entry.split('/'))
  const info = await stat(source).catch(() => null)
  if (info === null) throw Object.assign(new Error('回收站里没有这个条目'), { code: 'missing-entry' })
  const rows = await listTrash(libraryDir)
  const row = rows.find(item => item.entry === entry)
  if (row === undefined) throw Object.assign(new Error('回收站里没有这个条目'), { code: 'missing-entry' })
  const target = await freeTarget(join(libraryDir, ...row.from.split('/')))
  if (!insideLibrary(relative(libraryDir, target))) {
    throw Object.assign(new Error('还原目标不在书库内'), { code: 'bad-target' })
  }
  await mkdir(dirname(target), { recursive: true })
  try {
    await rename(source, target)
  } catch (error) {
    if (error !== null && error !== undefined && error.code === 'EXDEV') {
      await cp(source, target, { recursive: true })
      await rm(source, { recursive: true, force: true })
    } else {
      throw error
    }
  }
  await rm(`${source}.trash.json`, { force: true }).catch(() => {})
  return { restored: target, from: row.from }
}
