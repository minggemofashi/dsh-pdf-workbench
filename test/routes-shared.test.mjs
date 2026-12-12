/**
 * The two request-body guards in `src/host/routes/shared.js`.
 *
 *   node test/routes-shared.test.mjs
 *
 * `bodyRecord` replaced the inline `body !== null && typeof body === 'object'
 * ? body : {}` guard that every route used to repeat, so it has to behave
 * exactly like it: an object (an array included) is handed back unchanged,
 * everything else becomes a fresh empty record. `optionalRecord` keeps the
 * "no object field" case as `null` instead of `{}`, which is what separates a
 * client that sent no `choice` from one that sent an empty one.
 *
 * Plain Node, no mocks, nothing written to disk. Exit: 0 = every check passes,
 * 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/routes-shared
 */
import { bodyRecord, optionalRecord } from '../src/host/routes/shared.js'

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

/* --------------------------------------------------------------- checks -- */

// ------------------------------------------------ bodyRecord: not an object --
const notObjects = [null, undefined, 42, 0, '', 'x', false, true]
const trivial = notObjects.map(value => bodyRecord(value))
ok('bodyRecord turns null into an empty record',
  trivial[0] !== null && typeof trivial[0] === 'object' && Object.keys(trivial[0]).length === 0, trivial[0])
ok('bodyRecord turns undefined into an empty record',
  Object.keys(trivial[1]).length === 0, trivial[1])
ok('bodyRecord turns every scalar into an empty record',
  notObjects.slice(2).every((value, index) => {
    const record = trivial[index + 2]
    return record !== null && typeof record === 'object' && Object.keys(record).length === 0
  }), trivial.slice(2))
ok('each fallback is a fresh object, not one shared empty record',
  bodyRecord(null) !== bodyRecord(null), 'the two fallbacks were the same object')

// ------------------------------------------------ bodyRecord: object input --
const body = { book: 'b1', code: 'c01', page: 3 }
ok('bodyRecord hands back the very same object', bodyRecord(body) === body)
ok('bodyRecord keeps every field readable',
  bodyRecord(body).book === 'b1' && bodyRecord(body).code === 'c01' && bodyRecord(body).page === 3)
const list = [1, 2]
ok('bodyRecord passes an array through, exactly like the old guard did',
  bodyRecord(list) === list && bodyRecord(list).length === 2)

// ------------------------------------------------ optionalRecord: not object --
ok('optionalRecord answers null for null and undefined',
  optionalRecord(null) === null && optionalRecord(undefined) === null,
  { null: optionalRecord(null), undefined: optionalRecord(undefined) })
ok('optionalRecord answers null for every scalar',
  [42, 0, '', 'x', false].every(value => optionalRecord(value) === null),
  [42, 0, '', 'x', false].map(value => optionalRecord(value)))
const empty = optionalRecord({})
ok('an absent field stays distinct from an empty object',
  optionalRecord(undefined) === null && empty !== null && Object.keys(empty).length === 0, empty)

// ------------------------------------------------ optionalRecord: object input --
const choice = { mode: 'pinned', provider: 'p', model: 'm' }
ok('optionalRecord hands back the very same object', optionalRecord(choice) === choice)
const rect = [1, 2, 3, 4]
ok('optionalRecord passes an array through, like bodyRecord does',
  optionalRecord(rect) === rect && optionalRecord(rect).length === 4)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
