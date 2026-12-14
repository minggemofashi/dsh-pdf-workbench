/**
 * The `<stem>.scaffold.json` sidecar (S4): naming, parsing and filtering.
 *
 *   node test/artifact-scaffold.test.mjs
 *
 * Plain Node, no library: the file is a sidecar reader, so every case is a
 * string in and a list out. What is checked here is the name rule, the
 * whole-file refusals (bad JSON, foreign format/book/chapter, stale source,
 * non-array items) and the per-entry drops (bad `headingIndex`, a repeated
 * `(headingIndex, mode)`, an unknown mode, empty/over-long steps, a missing
 * statement, an over-long title) — each one drops its own entry without taking
 * the rest of the map. Different modes may share one heading (T-123).
 * `readScaffold` reads a real temp file and treats a missing one as "no
 * break-down".
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/artifact-scaffold
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseScaffold, readScaffold, scaffoldNameOf, SCAFFOLD_FORMAT } from '../src/host/artifact-scaffold.js'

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

/** The product the sidecar must name to be read at all. */
const expected = { book: '书', code: 'c01', source: { size: 10, mtimeMs: 1000 } }

/** The two steps every valid fixture starts from. */
const baseSteps = [
  { title: '3.1.1 先证更弱的命题', statement: ' 弱命题的题干。 ', proof: ' 弱命题的证明。 ' },
  { title: '', statement: '第二步。', proof: '' },
]

/**
 * One sidecar body; `overrides` replaces top-level fields.
 * @param {object} [overrides] - fields to replace.
 * @returns {string} JSON text.
 */
function bodyOf(overrides = {}) {
  return JSON.stringify({
    format: SCAFFOLD_FORMAT,
    book: '书',
    code: 'c01',
    source: { size: 10, mtimeMs: 1000 },
    items: [{ headingIndex: 0, mode: 'same', steps: baseSteps }],
    ...overrides,
  })
}

/* ------------------------------------------------------------------ naming -- */
ok('the sidecar name replaces the Markdown extension',
  scaffoldNameOf('习题.md') === '习题.scaffold.json' && scaffoldNameOf('习题.markdown') === '习题.scaffold.json')
ok('the extension match is case-insensitive and keeps the stem as written',
  scaffoldNameOf('Serre 第三章.MD') === 'Serre 第三章.scaffold.json')
ok('a name that is not Markdown has no sidecar',
  scaffoldNameOf('习题.html') === '' && scaffoldNameOf('习题') === '' && scaffoldNameOf(42) === '')

/* --------------------------------------------------------------- happy path -- */
ok('the format constant is the one the route writes', SCAFFOLD_FORMAT === 1)
const parsed = parseScaffold(bodyOf(), expected)
ok('a valid sidecar reads its one entry with both steps, trimmed',
  parsed.length === 1 && parsed[0].headingIndex === 0 && parsed[0].mode === 'same'
  && parsed[0].steps.length === 2
  && parsed[0].steps[0].title === '3.1.1 先证更弱的命题'
  && parsed[0].steps[0].statement === '弱命题的题干。'
  && parsed[0].steps[0].proof === '弱命题的证明。'
  && parsed[0].steps[1].title === '' && parsed[0].steps[1].proof === '',
  parsed)

/* ------------------------------------------------------ whole-file refusals -- */
ok('damaged JSON reads as no break-down', parseScaffold('{ this is not json', expected).length === 0)
ok('another format number reads as no break-down', parseScaffold(bodyOf({ format: 2 }), expected).length === 0)
ok('another book reads as no break-down', parseScaffold(bodyOf({ book: '别的书' }), expected).length === 0)
ok('another chapter reads as no break-down', parseScaffold(bodyOf({ code: 'c02' }), expected).length === 0)
ok('a missing source identity reads as no break-down', parseScaffold(bodyOf({ source: undefined }), expected).length === 0)
ok('a different Markdown size reads as no break-down',
  parseScaffold(bodyOf({ source: { size: 11, mtimeMs: 1000 } }), expected).length === 0)
ok('a different Markdown mtime reads as no break-down',
  parseScaffold(bodyOf({ source: { size: 10, mtimeMs: 1001 } }), expected).length === 0)
ok('a non-array items reads as no break-down', parseScaffold(bodyOf({ items: { 0: 'x' } }), expected).length === 0)
ok('a request without a source cannot be answered',
  parseScaffold(bodyOf(), { book: '书', code: 'c01' }).length === 0
  && parseScaffold(bodyOf(), null).length === 0)

/* --------------------------------------------------------- per-entry drops -- */
const badIndexes = parseScaffold(bodyOf({
  items: [
    { headingIndex: -1, mode: 'same', steps: baseSteps },
    { headingIndex: 1.5, mode: 'same', steps: baseSteps },
    { headingIndex: '2', mode: 'same', steps: baseSteps },
    { headingIndex: 0, mode: 'same', steps: baseSteps },
    { headingIndex: 0, mode: 'steps', steps: baseSteps },
    { headingIndex: 3, mode: 'same', steps: baseSteps },
    'not an object',
  ],
}), expected)
ok('a negative, fractional or string headingIndex drops its own entry',
  badIndexes.length === 3 && badIndexes.every(entry => entry.headingIndex === 0 || entry.headingIndex === 3),
  badIndexes)
ok('two modes of one headingIndex coexist (same and steps both stay)',
  badIndexes[0].headingIndex === 0 && badIndexes[0].mode === 'same'
  && badIndexes[1].headingIndex === 0 && badIndexes[1].mode === 'steps'
  && badIndexes[2].headingIndex === 3 && badIndexes[2].mode === 'same',
  badIndexes.map(entry => `${entry.headingIndex}:${entry.mode}`))
const repeatedPair = parseScaffold(bodyOf({
  items: [
    { headingIndex: 0, mode: 'same', steps: [{ statement: '第一条', proof: '' }] },
    { headingIndex: 0, mode: 'same', steps: [{ statement: '第二条', proof: '' }] },
  ],
}), expected)
ok('a repeated (headingIndex, mode) pair keeps the first entry only',
  repeatedPair.length === 1 && repeatedPair[0].steps[0].statement === '第一条', repeatedPair)

ok('an unknown mode drops its entry, each valid mode keeps its own',
  parseScaffold(bodyOf({ items: [{ headingIndex: 0, mode: 'auto2', steps: baseSteps }] }), expected).length === 0)
const modes = parseScaffold(bodyOf({
  items: [
    { headingIndex: 0, mode: 'same', steps: baseSteps },
    { headingIndex: 1, mode: 'steps', steps: baseSteps },
    { headingIndex: 2, mode: 'auto', steps: baseSteps },
  ],
}), expected)
ok('the three modes are all accepted', modes.map(entry => entry.mode).join(',') === 'same,steps,auto')

ok('an empty steps array drops its entry',
  parseScaffold(bodyOf({ items: [{ headingIndex: 0, mode: 'same', steps: [] }] }), expected).length === 0)
ok('a steps value that is not an array drops its entry',
  parseScaffold(bodyOf({ items: [{ headingIndex: 0, mode: 'same', steps: 'x' }] }), expected).length === 0)

const weakSteps = parseScaffold(bodyOf({
  items: [{
    headingIndex: 0,
    mode: 'same',
    steps: [
      { title: '好的一条', statement: '有题干。', proof: '' },
      { title: '空题干', statement: '   ', proof: '证明。' },
      { title: '非字符串题干', statement: 42, proof: '' },
      { title: '缺证明字段', statement: '这一条留着。' },
      null,
      { title: 7, statement: '标题不是字符串。', proof: '' },
    ],
  }],
}), expected)
ok('a step without a non-string or empty statement is dropped, the rest survive',
  weakSteps.length === 1 && weakSteps[0].steps.length === 2
  && weakSteps[0].steps[0].statement === '有题干。'
  && weakSteps[0].steps[1].proof === '',
  weakSteps)

const longTitle = parseScaffold(bodyOf({
  items: [{
    headingIndex: 0,
    mode: 'same',
    steps: [
      { title: '长'.repeat(201), statement: '标题超过 200 字。', proof: '' },
      { title: '短标题', statement: '这一条留着。', proof: '' },
    ],
  }],
}), expected)
ok('a title over 200 characters drops that step instead of being cut',
  longTitle.length === 1 && longTitle[0].steps.length === 1 && longTitle[0].steps[0].title === '短标题',
  longTitle)

const manySteps = parseScaffold(bodyOf({
  items: [{
    headingIndex: 0,
    mode: 'same',
    steps: Array.from({ length: 8 }, (_, index) => ({ title: `第 ${index + 1} 步`, statement: '题干。', proof: '' })),
  }],
}), expected)
ok('steps are capped at six, in file order',
  manySteps.length === 1 && manySteps[0].steps.length === 6
  && manySteps[0].steps[5].title === '第 6 步',
  manySteps[0]?.steps?.length)

const ordered = parseScaffold(bodyOf({
  items: [
    { headingIndex: 5, mode: 'steps', steps: baseSteps },
    { headingIndex: 1, mode: 'auto', steps: baseSteps },
  ],
}), expected)
ok('entries keep the file order', ordered.map(entry => entry.headingIndex).join(',') === '5,1')

/* ---------------------------------------------------------------- reading -- */
const root = await mkdtemp(join(tmpdir(), 'pdfdesk-scaffold-'))
try {
  const path = join(root, '习题.scaffold.json')
  await writeFile(path, bodyOf(), 'utf8')
  const read = await readScaffold(path, expected)
  ok('readScaffold reads a sidecar that names this Markdown', read.length === 1 && read[0].steps.length === 2)
  ok('readScaffold reads a missing file as no break-down',
    (await readScaffold(join(root, '没有.scaffold.json'), expected)).length === 0)
  ok('readScaffold reads a folder as no break-down',
    (await readScaffold(root, expected)).length === 0)
  await writeFile(path, bodyOf({ book: '别的书' }), 'utf8')
  ok('readScaffold reads another product as no break-down', (await readScaffold(path, expected)).length === 0)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTIFACT SCAFFOLD FAILED (${failures})`)
  process.exit(1)
}
console.log('artifact scaffold ok')
