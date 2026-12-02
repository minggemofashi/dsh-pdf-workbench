/**
 * Shelf membership data repair (U3): a book filed in a shelf and in a shelf
 * below it exists twice; the view already hides the ancestor copy, and the store
 * now cleans the data the same way.
 *
 *   node test/shelf-membership.test.mjs
 *
 * The repair runs once on load, keeps a backup of `shelves.json`, and is
 * idempotent; an ordinary save also stops writing ancestor copies back.
 */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { dedupeAncestorBooks } from '../src/host/domain/shelf-tree.js'
import { ShelfGroups } from '../src/host/stores/shelves.js'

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

/** A groups document with the given shelves. */
function documentOf(shelves, hidden = [], main = []) {
  return { hidden, shelves, main }
}

/** One shelf row (ids must satisfy `g-…`; the store sanitizes). */
function shelf(id, books, parent) {
  const row = { id, name: id, books }
  if (parent !== undefined) row.parent = parent
  return row
}

// Pure rule.
{
  const groups = documentOf([
    shelf('g-parent', ['a', 'b']),
    shelf('g-child', ['a'], 'g-parent'),
  ])
  const { groups: next, removed } = dedupeAncestorBooks(groups)
  ok('a book also filed below is removed from the parent', next.shelves[0].books.join(',') === 'b', next.shelves[0].books)
  ok('the deepest shelf keeps the book', next.shelves[1].books.join(',') === 'a', next.shelves[1].books)
  ok('the removal is reported', removed.length === 1 && removed[0].shelf === 'g-parent' && removed[0].book === 'a', removed)
}
{
  const groups = documentOf([
    shelf('g-gp', ['a']),
    shelf('g-p', ['a'], 'g-gp'),
    shelf('g-c', ['a'], 'g-p'),
  ])
  const { groups: next, removed } = dedupeAncestorBooks(groups)
  ok('a three-level chain keeps only the deepest copy', next.shelves.map(row => row.books.join(',')).join('|') === '||a', next.shelves)
  ok('both ancestors are reported', removed.length === 2, removed)
}
{
  const groups = documentOf([
    shelf('g-left', ['a']),
    shelf('g-right', ['a']),
  ])
  const { groups: next, removed } = dedupeAncestorBooks(groups)
  ok('sibling shelves both keep their book', next.shelves[0].books.join(',') === 'a' && next.shelves[1].books.join(',') === 'a', next.shelves)
  ok('no sibling removal is reported', removed.length === 0, removed)
}
{
  const groups = documentOf([shelf('g-s', ['a'])], ['a'], ['a'])
  const { groups: next, removed } = dedupeAncestorBooks(groups)
  ok('hidden and main lists are untouched', next.hidden.join(',') === 'a' && next.main.join(',') === 'a', next)
  ok('a clean document is returned as-is', next === groups && removed.length === 0)
}

// Store migration.
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-shelves-'))
try {
  const file = join(work, 'shelves.json')
  const original = {
    version: 1,
    libraries: {
      lib: {
        hidden: ['c'],
        main: ['a', 'b', 'c'],
        shelves: [
          { id: 'g-one', name: '甲', books: ['a', 'b'] },
          { id: 'g-two', name: '甲·一', books: ['a'], parent: 'g-one' },
        ],
      },
      clean: {
        hidden: [],
        main: [],
        shelves: [{ id: 'g-three', name: '乙', books: ['x'] }],
      },
    },
  }
  await writeFile(file, `${JSON.stringify(original, null, 2)}\n`, 'utf8')

  const store = new ShelfGroups(file)
  const groups = await store.get('lib')
  ok('load hands the cleaned document to the page', groups.shelves[0].books.join(',') === 'b' && groups.shelves[1].books.join(',') === 'a', groups.shelves)
  ok('hidden and main survive the migration', groups.hidden.join(',') === 'c' && groups.main.join(',') === 'a,b,c', groups)
  const persisted = JSON.parse(await readFile(file, 'utf8'))
  ok('the cleaned document is written back', persisted.libraries.lib.shelves[0].books.join(',') === 'b', persisted.libraries.lib.shelves)
  ok('a library without duplicates is untouched', persisted.libraries.clean.shelves[0].books.join(',') === 'x', persisted.libraries.clean)
  const backups = await readdir(join(dirname(file), 'backup'))
  ok('the original file is backed up once', backups.length === 1, backups)
  const backup = JSON.parse(await readFile(join(dirname(file), 'backup', backups[0]), 'utf8'))
  ok('the backup still holds the duplicate', backup.libraries.lib.shelves[0].books.join(',') === 'a,b', backup.libraries.lib.shelves)

  const again = new ShelfGroups(file)
  const second = await again.get('lib')
  ok('a second load is idempotent', second.shelves[0].books.join(',') === 'b', second.shelves)
  ok('an idempotent load does not add a backup', (await readdir(join(dirname(file), 'backup'))).length === 1)

  const saved = await store.put('lib2', documentOf([
    { id: 'g-top', name: '顶', books: ['q', 'r'] },
    { id: 'g-low', name: '底', books: ['q'], parent: 'g-top' },
  ]))
  ok('an ordinary save also drops ancestor copies', saved.shelves[0].books.join(',') === 'r' && saved.shelves[1].books.join(',') === 'q', saved.shelves)
  const afterSave = JSON.parse(await readFile(file, 'utf8'))
  ok('the save persists the cleanup', afterSave.libraries.lib2.shelves[0].books.join(',') === 'r', afterSave.libraries.lib2)

  const broken = join(work, 'broken.json')
  await writeFile(broken, '{not json', 'utf8')
  const empty = await new ShelfGroups(broken).get('x')
  ok('a damaged file still reads as empty', empty.shelves.length === 0 && empty.hidden.length === 0, empty)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SHELF MEMBERSHIP FAILED (${failures})`)
  process.exit(1)
}
console.log('shelf membership ok')
