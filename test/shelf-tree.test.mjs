/**
 * Shelf-tree rules (Phase 1.4 of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no fixtures and no filesystem:
 *
 *   node test/shelf-tree.test.mjs
 *
 * Every case here is a rule the Host now enforces on the stored shelf
 * document, including the two defects the old split implementation allowed:
 * a parent cycle and a dangling child after a delete.
 */
import {
  MAX_DEPTH,
  addChild,
  assertAcyclic,
  canMoveShelf,
  chainOf,
  chainOfBook,
  childrenOf,
  descendants,
  depthOf,
  moveBooks,
  moveShelf,
  normalizedGroups,
  removeShelf,
  shelfById,
  subtreeBooks,
} from '../src/host/domain/shelf-tree.js'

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

/** Deep equality on plain JSON values. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** A three-level tree: root → child → grandchild, plus a hidden-filed shelf. */
function tree() {
  return normalizedGroups({
    hidden: ['书-隐藏'],
    main: ['书-主'],
    shelves: [
      { id: 'g-root', name: '根', books: ['书-根'] },
      { id: 'g-child', name: '子', books: ['书-子'], parent: 'g-root' },
      { id: 'g-grand', name: '孙', books: ['书-孙'], parent: 'g-child' },
      { id: 'g-hid', name: '隐藏里', books: ['书-藏书'], parent: 'hidden' },
    ],
  })
}

// A restored book page: membership is the only evidence of where it came from.
const restoredTrail = normalizedGroups({
  hidden: [],
  main: [],
  shelves: [
    { id: 'g-root', name: 'Root', books: ['b-root'] },
    { id: 'g-child', name: 'Child', books: ['b-child'], parent: 'g-root' },
    { id: 'g-grand', name: 'Grand', books: ['b-grand'], parent: 'g-child' },
    { id: 'g-hid', name: 'Hidden', books: ['b-hid'], parent: 'hidden' },
    { id: 'g-loose', name: 'Loose', books: [] },
  ],
})
const twoShelves = normalizedGroups({
  hidden: [],
  main: [],
  shelves: [
    { id: 'g-a', name: 'A', books: ['b-both'] },
    { id: 'g-b', name: 'B', books: [] },
    { id: 'g-c', name: 'C', books: ['b-both'], parent: 'g-b' },
  ],
})

/* ------------------------------------------------------------- normalizing -- */const clean = normalizedGroups(tree())
same('normalize keeps a valid document unchanged', clean, tree())

const dropped = normalizedGroups({
  shelves: [
    { id: 'bad id', name: '坏 id', books: [] },
    { id: 'g-a', name: '  ', books: [] },
    { id: 'g-b', name: '好', books: ['书', '书', 'bad/id'] },
    { id: 'g-b', name: '重复', books: [] },
  ],
  hidden: ['书', 3, '书'],
  main: null,
})
same('normalize drops invalid, unnamed and duplicate shelves', dropped.shelves.map(shelf => shelf.id), ['g-b'])
same('normalize sanitizes book lists', dropped.shelves[0].books, ['书'])
same('normalize sanitizes hidden', dropped.hidden, ['书'])
same('normalize defaults main to an empty order', dropped.main, [])

const dangling = normalizedGroups({ shelves: [{ id: 'g-one', name: '一', books: [], parent: 'g-gone' }] })
same('normalize drops a parent that names no shelf', dangling.shelves[0], { id: 'g-one', name: '一', books: [] })

const selfParent = normalizedGroups({ shelves: [{ id: 'g-self', name: '自', books: [], parent: 'g-self' }] })
same('normalize drops a self parent', selfParent.shelves[0].parent, undefined)

const cycle = normalizedGroups({
  shelves: [
    { id: 'g-a', name: 'A', books: [], parent: 'g-b' },
    { id: 'g-b', name: 'B', books: [], parent: 'g-a' },
  ],
})
ok('normalize breaks a two-shelf cycle', assertAcyclic(cycle).ok === true, assertAcyclic(cycle))
ok('normalize keeps both shelves of a broken cycle', cycle.shelves.length === 2, cycle.shelves.map(shelf => shelf.id))
ok('a broken cycle leaves at most one nested link', cycle.shelves.filter(shelf => shelf.parent !== undefined).length <= 1, cycle.shelves)

const hiddenParent = normalizedGroups({ shelves: [{ id: 'g-h', name: '藏', books: [], parent: 'hidden' }] })
same('normalize keeps the hidden pseudo-parent', hiddenParent.shelves[0].parent, 'hidden')
ok('assertAcyclic accepts the hidden pseudo-parent', assertAcyclic(hiddenParent).ok === true)

const deep = { shelves: [] }
for (let index = 0; index < 60; index += 1) {
  deep.shelves.push({
    id: `g-${index.toString(36)}`,
    name: `层${index}`,
    books: [],
    parent: index === 0 ? 'hidden' : `g-${(index - 1).toString(36)}`,
  })
}
const cut = normalizedGroups(deep)
ok('normalize keeps every shelf of a deep chain', cut.shelves.length === 60, cut.shelves.length)
ok('normalize cuts a chain deeper than MAX_DEPTH',
  cut.shelves.every(shelf => depthOf(cut, shelf.id) <= MAX_DEPTH),
  cut.shelves.map(shelf => [shelf.id, depthOf(cut, shelf.id)]).filter(([, depth]) => depth > MAX_DEPTH))
ok('assertAcyclic sees no cycle in a deep chain', assertAcyclic(cut).ok === true)

/* ------------------------------------------------------------------- shape -- */
const groups = tree()
same('childrenOf(root) lists the direct child only', childrenOf(groups, null).map(shelf => shelf.id), ['g-root'])
same('childrenOf(child) lists the grandchild', childrenOf(groups, 'g-child').map(shelf => shelf.id), ['g-grand'])
same('childrenOf(hidden) lists the hidden-filed shelf', childrenOf(groups, 'hidden').map(shelf => shelf.id), ['g-hid'])
same('shelfById finds a nested shelf', shelfById(groups, 'g-grand')?.name, '孙')
same('shelfById returns null for an unknown shelf', shelfById(groups, 'g-gone'), null)

/* -------------------------------------------------------------- descendants -- */
same('descendants walks the whole subtree', descendants(groups, 'g-root'), ['g-child', 'g-grand'])
same('descendants of a leaf is empty', descendants(groups, 'g-grand'), [])
ok('descendants of an unknown shelf is empty', descendants(groups, 'g-gone').length === 0)
same('depthOf counts from the root', [depthOf(groups, 'g-root'), depthOf(groups, 'g-child'), depthOf(groups, 'g-grand')], [1, 2, 3])
same('depthOf counts the hidden collection as a level', depthOf(groups, 'g-hid'), 2)
same('chainOf gives the breadcrumb root first', chainOf(groups, 'g-grand', '隐藏').map(row => row.id), ['g-root', 'g-child', 'g-grand'])
same('chainOf starts at the hidden collection', chainOf(groups, 'g-hid', '隐藏').map(row => row.id), ['hidden', 'g-hid'])
same('chainOf is empty on the main shelf', chainOf(groups, null, '隐藏'), [])

/* ------------------------------------------------------------------ adding -- */
const added = addChild(groups, { id: 'g-new', name: ' 新架 ', books: ['书-A', '书-A'], parent: 'g-child' })
ok('addChild accepts a valid shelf', added !== null)
same('addChild trims the name', added?.shelf.name, '新架')
same('addChild dedupes books', added?.shelf.books, ['书-A'])
ok('addChild leaves the input document untouched', shelfById(groups, 'g-new') === null)
ok('addChild refuses a duplicate id', addChild(groups, { id: 'g-root', name: '重', books: [] }) === null)
ok('addChild refuses an invalid id', addChild(groups, { id: 'nope', name: '名', books: [] }) === null)
ok('addChild refuses an empty name', addChild(groups, { id: 'g-n2', name: '  ', books: [] }) === null)
ok('addChild refuses an unknown parent', addChild(groups, { id: 'g-n3', name: '名', books: [], parent: 'g-gone' }) === null)

/* ---------------------------------------------------------------- moving in -- */
const moved = moveBooks(groups, 'g-root', 'g-child', ['书-根', '书-新'])
ok('moveBooks moves into a direct child', moved !== null)
same('moveBooks adds to the child', moved?.shelf.books, ['书-子', '书-根', '书-新'])
same('moveBooks removes from the parent shelf', moved?.groups.shelves.find(shelf => shelf.id === 'g-root')?.books, [])
ok('moveBooks refuses a shelf that is not a direct child', moveBooks(groups, 'g-root', 'g-grand', ['书-根']) === null)
ok('moveBooks refuses an unknown shelf', moveBooks(groups, 'g-root', 'g-gone', ['书-根']) === null)
ok('moveBooks returns null when nothing would change', moveBooks(groups, 'g-root', 'g-child', ['书-子']) === null)
ok('moveBooks on the main shelf files without removing anywhere', moveBooks(groups, null, 'g-root', ['书-主']) !== null)

/* --------------------------------------------------------- moving a shelf -- */
same('canMoveShelf refuses a cycle', canMoveShelf(groups, 'g-root', 'g-grand'), { ok: false, reason: 'cycle' })
same('canMoveShelf refuses itself', canMoveShelf(groups, 'g-root', 'g-root'), { ok: false, reason: 'self-parent' })
same('canMoveShelf refuses an unknown parent', canMoveShelf(groups, 'g-root', 'g-gone'), { ok: false, reason: 'dangling-parent' })
same('canMoveShelf accepts the root', canMoveShelf(groups, 'g-grand', null), { ok: true, reason: '' })
ok('moveShelf refuses the cycle it would create', moveShelf(groups, 'g-root', 'g-grand') === null)
const rehomed = moveShelf(groups, 'g-grand', 'hidden')
same('moveShelf files a shelf under the hidden collection', rehomed?.shelf.parent, 'hidden')
same('moveShelf keeps the moved shelf nested nowhere else', chainOf(rehomed?.groups ?? groups, 'g-grand', '隐藏').map(row => row.id), ['hidden', 'g-grand'])

/* --------------------------------------------------------------- removing -- */
const removedRoot = removeShelf(groups, 'g-root')
same('removeShelf re-attaches a child to the root', removedRoot?.groups.shelves.find(shelf => shelf.id === 'g-child')?.parent, undefined)
same('removeShelf reports the reparented children', removedRoot?.reparented, ['g-child'])
ok('removeShelf keeps the grandchild nested under its own parent', removedRoot?.groups.shelves.find(shelf => shelf.id === 'g-grand')?.parent === 'g-child')
same('removeShelf reports the unfiled books', removedRoot?.books, ['书-根'])
ok('removeShelf returns null for an unknown shelf', removeShelf(groups, 'g-gone') === null)
const removedChild = removeShelf(groups, 'g-child')
same('removeShelf re-attaches a child to its grandparent', removedChild?.groups.shelves.find(shelf => shelf.id === 'g-grand')?.parent, 'g-root')
ok('removeShelf never leaves a dangling parent', assertAcyclic(removedChild?.groups ?? groups).ok === true
  && (removedChild?.groups.shelves ?? []).every(shelf => shelf.parent === undefined || shelf.parent === 'hidden' || shelfById(removedChild?.groups, shelf.parent) !== null))

/* ---------------------------------------------------------------- subtree -- */
same('subtreeBooks collects a shelf and everything under it', subtreeBooks(groups, 'g-root'), ['书-根', '书-子', '书-孙'])
same('subtreeBooks of a leaf is its own books', subtreeBooks(groups, 'g-grand'), ['书-孙'])
same('subtreeBooks of an unknown shelf is empty', subtreeBooks(groups, 'g-gone'), [])

/* ------------------------------------------------------------------- main -- */
const mainKept = normalizedGroups({ ...groups, main: ['书-主', '书-根', '书-根'] })
same('normalize dedupes the main order but keeps shelved ids', mainKept.main, ['书-主', '书-根'])

/* ------------------------------------------------------- restoring a trail -- */
// The workbench stores the open book but not the shelf it was opened from, so a
// restored position rebuilds the crumbs from membership. These are the rules
// that rebuild relies on.
same('a book on a nested shelf rebuilds its whole trail',
  chainOfBook(restoredTrail, 'b-grand', 'hidden').map(item => item.id), ['g-root', 'g-child', 'g-grand'])
same('a book on the main shelf has no trail', chainOfBook(restoredTrail, 'b-loose', 'hidden'), [])
same('a book under the hidden collection shows the collection first',
  chainOfBook(restoredTrail, 'b-hid', 'hidden').map(item => item.id), ['hidden', 'g-hid'])
same('a book filed straight into the hidden collection shows it',
  chainOfBook(normalizedGroups({ hidden: ['b-direct'], shelves: [] }), 'b-direct', 'hidden')
    .map(item => item.id), ['hidden'])
same('an unknown book has no trail', chainOfBook(restoredTrail, '', 'hidden'), [])
same('a book filed in two shelves shows the shallowest trail',
  chainOfBook(twoShelves, 'b-both', 'hidden').map(item => item.id), ['g-a'])
same('a malformed document yields no trail', chainOfBook(null, 'b-grand', 'hidden'), [])

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SHELF TREE FAILED (${failures})`)
  process.exit(1)
}
console.log('shelf tree ok')
