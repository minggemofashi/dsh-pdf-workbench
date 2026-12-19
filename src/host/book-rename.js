/**
 * Rename a book inside a library: its title (folder / whole PDF name), its id
 * (the chapter-file prefix the catalog derives the id from), and every piece of
 * data stored under that id — annotations, blanks, questions, bookmarks,
 * attachments, translation cache, extracted-text cache, concepts, artifacts,
 * covers, the four plugin stores and `索引.json` when the library has one.
 *
 * The operation is planned first (`dryRun`), backed up before the first write,
 * and undone step by step when a later step fails. The browser never sends a
 * path: it sends the book id and the new title, and the Host resolves every
 * path from the active library's own configuration.
 *
 * @module dsh-pdf-workbench/book-rename
 */
import { copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { rewriteStore } from './book-ids.js'
import { DERIVED_DIR } from './derived.js'
import { parseChapterFile } from './index-source.js'

/** A usable title: one path segment, no control characters, bounded. */
const TITLE = /^[^\\/:*?"<>|\u0000-\u001f]{1,80}$/u

/** A chapter-looking fragment inside a book name would confuse the prefix parser. */
const CHAPTERISH = /_c\d{2,3}/iu

/** Plugin stores that carry book ids. */
const STORE_FILES = ['shelves.json', 'state.json', 'links.json', 'pending.json']

/** Per-book folders (relative to the library root) that follow the id. */
const SIDE_DIRS = [
  ['.pdfdesk', 'annotations'],
  ['.pdfdesk', 'blanks'],
  ['.pdfdesk', 'questions'],
  ['.pdfdesk', 'bookmarks'],
  ['.pdfdesk', 'attachments'],
  ['.pdfdesk', 'translation'],
  ['.pdfdesk', 'cache'],
  ['.pdfdesk', 'products'],
  // The canonical chapter exercise index (片 A): answers/metadata keyed by
  // address must follow a renamed book id or they become orphans on disk.
  ['.pdfdesk', 'exercises'],
]

/** Cover image extensions, in the order the shelf tries them. */
const COVER_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif']

/** Where the splitter writes rename ledgers. */
const LEDGER_DIR = ['缓存', '重命名记录']

/** One failure the route can map to a status and a code. */
function renameError(code, message) {
  const error = /** @type {Error & { code: string }} */ (new Error(message))
  error.code = code
  return error
}

/**
 * Trim and validate the new title.
 * @param {unknown} value - what the reader typed.
 * @returns {string} the title, or '' when unusable.
 */
export function cleanBookTitle(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!TITLE.test(text)) return ''
  if (text === '.' || text === '..') return ''
  if (CHAPTERISH.test(text)) return ''
  return text
}

/** Whether a path exists (any type). */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** Whether a path is a file. */
async function isFile(path) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/** Whether a path is a directory. */
async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Locate one catalog book on disk.
 * @param {{ fragmentDir: string, libraryDir: string }} paths - library layout.
 * @param {object} book - a catalog row.
 * @returns {Promise<{ kind: 'split', dir: string, dirName: string, oldPrefix: string } | { kind: 'whole', file: string, stem: string } | null>} the layout.
 */
async function layoutOf(paths, book) {
  const chapter = Array.isArray(book.chapters) ? book.chapters[0] : null
  const chapterFile = chapter !== null && typeof chapter === 'object' && typeof chapter.file === 'string' ? chapter.file : ''
  const dirNames = [book.dir, book.id]
    .filter(value => typeof value === 'string' && value !== '' && !/[\\/]/.test(value))
  for (const name of dirNames) {
    const dir = join(paths.fragmentDir, name)
    if (!(await isDirectory(dir))) continue
    const parsed = chapterFile === '' ? null : parseChapterFile(`${chapterFile}.pdf`)
    if (parsed === null) return null
    return { kind: 'split', dir, dirName: name, oldPrefix: parsed.short }
  }
  const stem = chapterFile !== '' ? chapterFile : String(book.id ?? '')
  if (stem === '') return null
  for (const dir of [join(paths.libraryDir, '整本'), paths.libraryDir, paths.fragmentDir]) {
    const file = join(dir, `${stem}.pdf`)
    if (await isFile(file)) return { kind: 'whole', file, stem }
  }
  return null
}

/**
 * Plan one rename without touching the disk.
 * @param {{ paths: { libraryDir: string, fragmentDir: string, artifactDir: string, coverDir: string, indexPath: string }, dataDir: string, catalog: object, bookId: string, title: unknown }} input - the library layout, the catalog, the book and the typed title.
 * @returns {Promise<object>} the plan (`renames`, `moves`, `index`, `stores`, `ledger`, `counts`).
 */
export async function planBookRename(input) {
  const { paths, catalog, bookId } = input
  const books = Array.isArray(catalog?.books) ? catalog.books : []
  const book = books.find(item => item !== null && typeof item === 'object' && item.id === bookId) ?? null
  if (book === null) throw renameError('unknown-book', `书库里没有这本书：${String(bookId)}`)
  const nextTitle = cleanBookTitle(input.title)
  if (nextTitle === '') throw renameError('invalid-title', '书名不合法：不能包含 \\ / : * ? " < > |，也不能像章节文件名。')
  const nextId = nextTitle
  const oldId = book.id
  if (nextId === oldId) throw renameError('same-name', '新名字和现在一样。')
  if (books.some(item => item !== null && typeof item === 'object' && item.id === nextId)) {
    throw renameError('conflict', `书库里已经有「${nextId}」了。`)
  }
  const layout = await layoutOf(paths, book)
  if (layout === null) throw renameError('unsupported-book', '这本书的文件名不符合分片规则，暂不支持在工作台里改名。')

  const renames = []
  const moves = []
  const conflicts = []
  const addRename = async (from, to) => {
    if (from === to) return
    if (await exists(to)) conflicts.push(basename(to))
    renames.push({ from, to })
  }

  if (layout.kind === 'split') {
    const files = await readdir(layout.dir).catch(() => [])
    for (const name of files) {
      if (!name.startsWith(`${layout.oldPrefix}_`)) continue
      await addRename(join(layout.dir, name), join(layout.dir, `${nextId}_${name.slice(layout.oldPrefix.length + 1)}`))
    }
    // Products (translated / overlay) sit in `_产出/` and carry the same chapter
    // prefix; left alone they would keep the old name and go missing.
    const productDir = join(layout.dir, DERIVED_DIR)
    const products = await readdir(productDir).catch(() => [])
    for (const name of products) {
      if (!name.startsWith(`${layout.oldPrefix}_`)) continue
      await addRename(join(productDir, name), join(productDir, `${nextId}_${name.slice(layout.oldPrefix.length + 1)}`))
    }
    if (layout.dirName !== nextTitle) {
      await addRename(layout.dir, join(paths.fragmentDir, nextTitle))
    }
  } else {
    const dir = dirname(layout.file)
    for (const suffix of ['.pdf', '_translated.pdf', '_overlay.pdf', '_overlay.pdf.bak']) {
      const from = join(dir, `${layout.stem}${suffix}`)
      if (!(await isFile(from))) continue
      await addRename(from, join(dir, `${nextId}${suffix}`))
    }
    const productDir = join(dir, DERIVED_DIR)
    const products = await readdir(productDir).catch(() => [])
    for (const name of products) {
      // Only this book's own products (`<stem>_translated.pdf` and friends). A
      // bare startsWith(stem) would also rename a book whose id merely extends
      // this one (`拓扑学` vs `拓扑学白皮书`).
      if (!name.startsWith(`${layout.stem}_`)) continue
      await addRename(join(productDir, name), join(productDir, `${nextId}${name.slice(layout.stem.length)}`))
    }
  }

  // Per-book data follows the id, wherever it lives.
  for (const parts of SIDE_DIRS) {
    const from = join(paths.libraryDir, ...parts, oldId)
    const to = join(paths.libraryDir, ...parts, nextId)
    if (!(await isDirectory(from))) continue
    if (await exists(to)) conflicts.push(basename(to))
    moves.push({ from, to })
  }
  const artifactFrom = join(paths.artifactDir, oldId)
  if (await isDirectory(artifactFrom)) {
    const artifactTo = join(paths.artifactDir, nextId)
    if (await exists(artifactTo)) conflicts.push(basename(artifactTo))
    moves.push({ from: artifactFrom, to: artifactTo })
  }
  const conceptsFrom = join(paths.libraryDir, '.pdfdesk', 'concepts', `${oldId}.json`)
  if (await isFile(conceptsFrom)) {
    const conceptsTo = join(paths.libraryDir, '.pdfdesk', 'concepts', `${nextId}.json`)
    if (await exists(conceptsTo)) conflicts.push(basename(conceptsTo))
    moves.push({ from: conceptsFrom, to: conceptsTo })
  }
  for (const ext of COVER_EXT) {
    const from = join(paths.coverDir, `${oldId}.${ext}`)
    if (!(await isFile(from))) continue
    const to = join(paths.coverDir, `${nextId}.${ext}`)
    if (await exists(to)) conflicts.push(basename(to))
    moves.push({ from, to })
  }
  const generatedFrom = join(paths.coverDir, '生成', `${oldId}.jpg`)
  if (await isFile(generatedFrom)) {
    const generatedTo = join(paths.coverDir, '生成', `${nextId}.jpg`)
    if (await exists(generatedTo)) conflicts.push(basename(generatedTo))
    moves.push({ from: generatedFrom, to: generatedTo })
  }

  if (conflicts.length > 0) {
    throw renameError('conflict', `目标文件已存在，改名会覆盖：${[...new Set(conflicts)].join('、')}`)
  }

  const stores = []
  const mapping = new Map([[oldId, nextId]])
  for (const name of STORE_FILES) {
    const file = join(input.dataDir, name)
    if (!(await isFile(file))) continue
    let value = null
    try {
      value = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      continue
    }
    if (value === null || typeof value !== 'object') continue
    const { changed, value: next } = rewriteStore(name, value, mapping)
    if (changed > 0) stores.push({ name, file, value: next })
  }

  let index = null
  if (typeof paths.indexPath === 'string' && paths.indexPath !== '' && await isFile(paths.indexPath)) {
    let parsed = null
    try {
      parsed = JSON.parse(await readFile(paths.indexPath, 'utf8'))
    } catch {
      parsed = null
    }
    if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.books)) {
      let changed = 0
      const prefix = layout.kind === 'split' ? layout.oldPrefix : layout.stem
      const nextBooks = parsed.books.map(entry => {
        if (entry === null || typeof entry !== 'object' || entry.id !== oldId) return entry
        changed += 1
        const next = { ...entry, id: nextId, title: nextTitle }
        if (typeof entry.dir === 'string' && entry.dir !== '') {
          const base = basename(entry.dir)
          const matches = layout.kind === 'split' ? base === layout.dirName : base === layout.stem
          if (matches) next.dir = `${entry.dir.slice(0, entry.dir.length - base.length)}${nextTitle}`
        }
        if (Array.isArray(entry.chapters)) {
          next.chapters = entry.chapters.map(chapter => {
            if (chapter === null || typeof chapter !== 'object' || typeof chapter.pdf !== 'string') return chapter
            const name = basename(chapter.pdf)
            if (!name.startsWith(`${prefix}_`) && name !== `${prefix}.pdf`) return chapter
            const renamed = name.startsWith(`${prefix}_`) ? `${nextId}_${name.slice(prefix.length + 1)}` : `${nextId}.pdf`
            const head = chapter.pdf.slice(0, chapter.pdf.length - name.length)
            return { ...chapter, pdf: `${head}${renamed}` }
          })
        }
        return next
      })
      if (changed > 0) index = { file: paths.indexPath, value: { ...parsed, books: nextBooks } }
    }
  }

  const firstRename = renames.find(item => item.from.endsWith('.pdf')) ?? renames[0] ?? null
  return {
    kind: layout.kind,
    oldId,
    nextId,
    nextTitle,
    oldTitle: typeof book.title === 'string' ? book.title : oldId,
    renames,
    moves,
    index,
    stores,
    // The splitter's ledger shape: the old book directory and one old → new file.
    ledger: firstRename === null ? null : {
      dir: layout.kind === 'split' ? join(paths.fragmentDir, oldId) : join(paths.fragmentDir, oldId),
      old: basename(firstRename.from),
      new: basename(firstRename.to),
    },
    counts: {
      files: renames.length,
      moves: moves.length,
      stores: stores.length,
      index: index === null ? 0 : 1,
    },
  }
}

/** Write JSON atomically. */
async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
}

/**
 * Plan and (unless `dryRun`) apply one rename.
 * @param {object} input - same as {@link planBookRename} plus `dryRun` and `paths`.
 * @returns {Promise<object>} the plan, and for an apply the backup folder.
 */
export async function renameBook(input) {
  const plan = await planBookRename(input)
  if (input.dryRun === true) return { dryRun: true, plan }
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const backup = join(input.dataDir, 'backup', `book-rename-${stamp}`)
  await mkdir(backup, { recursive: true })
  const storeBackups = []
  for (const store of plan.stores) {
    const target = join(backup, store.name)
    await copyFile(store.file, target).catch(() => {})
    storeBackups.push({ file: store.file, backup: target })
  }
  if (plan.index !== null) await copyFile(plan.index.file, join(backup, 'index.json')).catch(() => {})
  await writeJson(join(backup, 'plan.json'), plan)

  const undo = []
  const run = async (from, to) => {
    await rename(from, to)
    undo.push(async () => { await rename(to, from).catch(() => {}) })
  }
  try {
    for (const item of plan.renames) await run(item.from, item.to)
    for (const item of plan.moves) await run(item.from, item.to)
    if (plan.index !== null) await writeJson(plan.index.file, plan.index.value)
    for (const store of plan.stores) await writeJson(store.file, store.value)
    if (plan.ledger !== null) {
      const ledgerDir = join(input.paths.libraryDir, ...LEDGER_DIR)
      await mkdir(ledgerDir, { recursive: true })
      await writeJson(join(ledgerDir, `${stamp}-${plan.oldId}.json`), [plan.ledger])
    }
  } catch (error) {
    for (const step of undo.reverse()) await step()
    for (const item of storeBackups) await copyFile(item.backup, item.file).catch(() => {})
    if (plan.index !== null) await copyFile(join(backup, 'index.json'), plan.index.file).catch(() => {})
    throw renameError('rename-failed', `改名失败，已回滚：${String(error && error.message ? error.message : error)}`)
  }
  return { dryRun: false, plan, backup }
}
