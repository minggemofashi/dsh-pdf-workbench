/**
 * The reclaimable side of imports and deletions (T-20261201-U7).
 *
 *   node test/trash-restore.test.mjs
 *
 * Real files in a temporary library and plugin data folder:
 *
 *   - `toTrash` records where an item came from and `listTrash` shows it;
 *   - `restoreTrashEntry` puts it back, never overwrites a same-name file, and
 *     still handles entries written before the sidecar existed;
 *   - `listImportSnapshots` / `restoreImportSnapshot` list the pre-import
 *     snapshots, restore one, back the current file up first, and refuse an old
 *     snapshot that recorded no paths.
 */
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { listTrash, restoreTrashEntry, toTrash } = await import('../src/host/trash-store.js')
const { emptyTrash } = await import('../src/host/storage.js')
const { listImportSnapshots, restoreImportSnapshot } = await import('../src/host/import-snapshots.js')

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-trash-'))
const library = join(root, 'library')
const dataDir = join(root, 'data')
await mkdir(join(library, '分片', '书'), { recursive: true })
await mkdir(join(library, '整本'), { recursive: true })
await writeFile(join(library, '分片', '书', '书_c00_甲_p001-010.pdf'), 'chapter')
await writeFile(join(library, '整本', '整本.pdf'), 'whole')

/* ------------------------------------------------------------------ trash -- */

const bookMove = await toTrash({ libraryDir: library, source: join(library, '分片', '书'), kind: 'book' })
ok('a trashed folder gets a sidecar', existsSync(`${bookMove.path}.trash.json`))
const record = JSON.parse(await readFile(`${bookMove.path}.trash.json`, 'utf8'))
ok('the sidecar records the original path', record.from === '分片/书' && record.kind === 'book', record)

const list = await listTrash(library)
ok('the trash lists the folder', list.length === 1 && list[0].kind === 'dir', list)
ok('the name and original place are shown', list[0].name === '书' && list[0].from === '分片/书', list[0])
ok('a folder row carries its own size', list[0].files >= 1 && list[0].bytes > 0, list[0])

const back = await restoreTrashEntry({ libraryDir: library, entry: list[0].entry })
ok('restore puts it back where it came from', existsSync(join(library, '分片', '书', '书_c00_甲_p001-010.pdf')), back)
ok('the sidecar does not come back with it', !existsSync(join(library, '分片', '书.trash.json')))
ok('the trash is empty after a restore', (await listTrash(library)).length === 0)

// A same-name file is never overwritten.
await toTrash({ libraryDir: library, source: join(library, '分片', '书'), kind: 'book' })
await mkdir(join(library, '分片', '书'))
await writeFile(join(library, '分片', '书', 'manual.pdf'), 'manual')
const conflict = await restoreTrashEntry({ libraryDir: library, entry: (await listTrash(library))[0].entry })
ok('a restored folder gets a -2 suffix on conflict', conflict.restored.endsWith(`${'书'}-2`), conflict)
ok('the existing folder is untouched', existsSync(join(library, '分片', '书', 'manual.pdf')))
await rm(join(library, '分片', '书'), { recursive: true, force: true })
await rm(join(library, '分片', '书-2'), { recursive: true, force: true })

// Translated files keep their bucket and go back to the chapter folder.
await mkdir(join(library, '分片', '书'), { recursive: true })
await writeFile(join(library, '分片', '书', '书_c00_甲_translated.pdf'), 'translated')
await toTrash({ libraryDir: library, source: join(library, '分片', '书', '书_c00_甲_translated.pdf'), bucket: '译文', kind: 'translated' })
const translated = (await listTrash(library))[0]
ok('a translated file is listed from the 译文 bucket', translated.entry.startsWith('译文/'), translated)
ok('its original folder is recorded', translated.from === '分片/书/书_c00_甲_translated.pdf', translated.from)
await restoreTrashEntry({ libraryDir: library, entry: translated.entry })
ok('a translated file returns to the chapter folder', existsSync(join(library, '分片', '书', '书_c00_甲_translated.pdf')))

// Entries written before the sidecar existed still list and restore.
await writeFile(join(library, '回收站', `1700000000000-旧书.pdf`), 'legacy')
const legacy = (await listTrash(library)).find(item => item.name === '旧书.pdf')
ok('a legacy entry is listed with a guessed place', legacy !== undefined && legacy.from === '整本/旧书.pdf', legacy)
await restoreTrashEntry({ libraryDir: library, entry: legacy.entry })
ok('a legacy entry restores to the guess', existsSync(join(library, '整本', '旧书.pdf')))

// Emptying the trash removes every top-level entry and its sidecar, so a list
// re-read afterwards is empty (the settings dialog refreshes it in place).
await writeFile(join(library, '整本', '待清空.pdf'), 'empty-me')
await toTrash({ libraryDir: library, source: join(library, '整本', '待清空.pdf'), kind: 'file' })
await writeFile(join(library, '分片', '书', '书_c00_甲_translated.pdf'), 'translated')
await toTrash({ libraryDir: library, source: join(library, '分片', '书', '书_c00_甲_translated.pdf'), bucket: '译文', kind: 'translated' })
ok('two entries wait in the trash before emptying', (await listTrash(library)).length === 2)
const emptied = await emptyTrash({ libraryDir: library })
ok('emptying reports a positive removal', emptied.removed > 0 && emptied.bytes > 0, emptied)
ok('the trash list is empty after emptying', (await listTrash(library)).length === 0)
ok('nothing is left in 回收站, not even a sidecar', (await readdir(join(library, '回收站'))).length === 0)

/* -------------------------------------------------------------- snapshots -- */

const snapshotName = 'pre-import-1700000000000'
const snapshotBase = join(dataDir, 'backup', snapshotName)
await mkdir(join(snapshotBase, '0', 'data', 'notes'), { recursive: true })
await writeFile(join(snapshotBase, '0', 'data', 'notes', 'state.json'), 'old-state')
const target = join(dataDir, 'notes', 'state.json')
await mkdir(join(dataDir, 'notes'), { recursive: true })
await writeFile(target, 'current-state')
await writeFile(join(snapshotBase, 'targets.json'), `${JSON.stringify({ targets: [{ index: '0', target }] })}\n`)

const snapshots = await listImportSnapshots(dataDir)
ok('the snapshot is listed', snapshots.length === 1 && snapshots[0].name === snapshotName, snapshots)
ok('a recorded snapshot is restorable', snapshots[0].restorable === true && snapshots[0].targets[0] === target, snapshots[0])

const restored = await restoreImportSnapshot({ dataDir, name: snapshotName })
ok('the snapshot restores its file', await readFile(target, 'utf8') === 'old-state', restored)
ok('the current file is backed up first', restored.backupDir !== '' && existsSync(restored.backupDir), restored)
const aside = join(restored.backupDir, '0', 'data', 'notes', 'state.json')
ok('the backed-up copy is the previous content', await readFile(aside, 'utf8') === 'current-state', aside)

// An old snapshot without targets.json refuses instead of guessing.
const legacyName = 'pre-import-1600000000000'
await mkdir(join(dataDir, 'backup', legacyName, '0', 'data'), { recursive: true })
let refused = ''
try {
  await restoreImportSnapshot({ dataDir, name: legacyName })
} catch (error) {
  refused = String(error !== null && error !== undefined && error.code !== undefined ? error.code : error)
}
ok('an old snapshot without paths is refused by code', refused === 'no-targets', refused)

await rm(root, { recursive: true, force: true })
console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`TRASH RESTORE FAILED (${failures})`)
  process.exit(1)
}
console.log('trash restore ok')
