/**
 * The shelf membership actions (Phase 3a of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no fixtures and no filesystem:
 *
 *   node test/shelf-actions.test.mjs
 *
 * Every button that changes "where a book lives" goes through one of these
 * functions, so this file pins what each button means — including the two
 * things that used to go wrong when the workbench hand-built the document:
 * `main` (the main shelf's order) silently dropped, and a hidden book left in a
 * custom shelf's list.
 */
import {
  deletedShelf,
  dropBooks,
  hideBooks,
  releasedHidden,
  renamedShelf,
  showBooks,
  unfiledBooks,
} from '../src/client/features/shelf/actions.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** A document with one nested shelf, one hidden book and a main order. */
function doc() {
  return {
    hidden: ['h1'],
    main: ['m1', 'm2'],
    shelves: [
      { id: 'g-a', name: '甲', books: ['a', 'b'] },
      { id: 'g-b', name: '乙', books: ['c'], parent: 'g-a' },
      { id: 'g-c', name: '丙', books: [] },
    ],
  }
}

const clone = value => JSON.parse(JSON.stringify(value))

/* ----- hidden / shown ----- */

const hidden = hideBooks(doc(), ['b', 'z'])
ok('hide files the ids into the hidden list', hidden.groups.hidden.join(',') === 'h1,b,z', hidden.groups.hidden)
ok('hide keeps the shelves as they were', hidden.groups.shelves[0].books.join(',') === 'a,b', hidden.groups.shelves[0])
ok('hide keeps the main order', hidden.groups.main.join(',') === 'm1,m2', hidden.groups.main)
ok('hide never lists a book twice', hideBooks(hidden.groups, ['b']).added === 0)

const shown = showBooks(doc(), ['h1'])
ok('show takes the ids out of the hidden list', shown.groups.hidden.length === 0 && shown.removed === 1)
ok('show keeps the shelves as they were', shown.groups.shelves[0].books.join(',') === 'a,b')

/* ----- dropped (recycle bin) ----- */

const dropped = dropBooks(doc(), ['a', 'h1'])
ok('drop forgets the id in the hidden list', dropped.groups.hidden.length === 0, dropped.groups.hidden)
ok('drop forgets the id in every shelf', dropped.groups.shelves.every(shelf => !shelf.books.includes('a')))
ok('drop keeps unrelated books and the main order',
  dropped.groups.shelves[0].books.join(',') === 'b' && dropped.groups.main.join(',') === 'm1,m2')

/* ----- one shelf only ----- */

const unfiled = unfiledBooks(doc(), 'g-a', ['a', 'c'])
ok('unfile only touches the named shelf', unfiled.groups.shelves[0].books.join(',') === 'b' && unfiled.removed === 1)
ok('unfile leaves hidden and main alone',
  unfiled.groups.hidden.join(',') === 'h1' && unfiled.groups.main.join(',') === 'm1,m2')
ok('unfile returns null when the shelf holds none of them', unfiledBooks(doc(), 'g-c', ['a']) === null)
ok('unfile returns null for an unknown shelf', unfiledBooks(doc(), 'g-x', ['a']) === null)

/* ----- a Set selection (what the toolbar actually passes) ----- */

// The page passes the selected ids as a `Set`; these three actions used to
// accept only arrays, so "隐藏所选" / "取消隐藏" / "移出书架" silently did
// nothing. The regression: a Set must mean the same as the equivalent array.
const setHidden = hideBooks(doc(), new Set(['b']))
ok('hide accepts a Set selection', setHidden.groups.hidden.join(',') === 'h1,b', setHidden.groups.hidden)
const setShown = showBooks(doc(), new Set(['h1']))
ok('show accepts a Set selection', setShown.groups.hidden.length === 0 && setShown.removed === 1)
const setUnfiled = unfiledBooks(doc(), 'g-a', new Set(['a']))
ok('unfile accepts a Set selection', setUnfiled !== null && setUnfiled.groups.shelves[0].books.join(',') === 'b', setUnfiled)

/* ----- rename ----- */

const renamed = renamedShelf(doc(), 'g-a', '  新名字  ')
ok('rename trims and keeps the id', renamed.shelf.id === 'g-a' && renamed.shelf.name === '新名字')
ok('rename refuses an empty name', renamedShelf(doc(), 'g-a', '   ') === null)
ok('rename refuses a no-op', renamedShelf(doc(), 'g-a', '甲') === null)

/* ----- delete a shelf (the branch goes away) ----- */

const deleted = deletedShelf(doc(), 'g-a')
ok('delete removes the shelf and its descendants',
  deleted.groups.shelves.map(shelf => shelf.id).join(',') === 'g-c', deleted.groups.shelves.map(shelf => shelf.id))
ok('delete reports the whole branch', deleted.removed.sort().join(',') === 'g-a,g-b', deleted.removed)
ok('delete leaves hidden and main alone',
  deleted.groups.hidden.join(',') === 'h1' && deleted.groups.main.join(',') === 'm1,m2')
ok('delete returns null for an unknown shelf', deletedShelf(doc(), 'g-x') === null)

/* ----- release the hidden collection ----- */

const released = releasedHidden(doc())
ok('release empties the hidden list', released.groups.hidden.length === 0 && released.released === 1)
ok('release moves a shelf filed under it to the root',
  released.groups.shelves.every(shelf => shelf.parent === undefined || shelf.parent !== 'hidden'))

/* ----- purity: inputs are never mutated ----- */

const before = doc()
const snapshot = clone(before)
hideBooks(before, ['a'])
showBooks(before, ['h1'])
dropBooks(before, ['b'])
unfiledBooks(before, 'g-a', ['a'])
renamedShelf(before, 'g-a', 'x')
deletedShelf(before, 'g-a')
releasedHidden(before)
ok('no action mutates its input', JSON.stringify(before) === JSON.stringify(snapshot))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`SHELF ACTIONS FAILED (${failures})`)
  process.exit(1)
}
console.log('shelf actions ok')
