/**
 * 片 A: the chapter-level exercise index (canonical data layer + background
 * refresh + book-id follow-through).
 *
 *   node test/exercise-quiz.test.mjs
 *
 * Plain Node, a throwaway library, synthetic sources/sidecars only — no real
 * book path and no real book data are used here. The real c02/c18 numbers were
 * checked out-of-tree against a read-only library during the A slice; this test
 * locks the rules with small generated fixtures:
 *
 *   - groups/questions come from `exerciseGroupsOf`, statements verbatim;
 *   - legacy answers are merged by address, solutions beat an md `prf`, a
 *     conflicting old label is never used to bind anything, and an md without
 *     a current `.addresses.json` contributes no answer;
 *   - catalog metadata and scaffolds are attributed by address/heading anchor;
 *   - unmapped legacy material is reported, not guessed;
 *   - orphan answers survive a question disappearing and return with it;
 *   - the hash ignores generatedAt/mtime but changes with every rendered part;
 *   - read/write are atomic, hash-unchanged writes are skipped;
 *   - the service is single-flight per chapter, dirty-reruns once, limits
 *     concurrency, and turns every failure into a warning;
 *   - book-rename and book-ids move `.pdfdesk/exercises/<book>` with the id;
 *   - `extensions.has(id)` tracks live registrations.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/exercise-quiz
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { loadCatalog } from '../src/host/index-source.js'
import { planBookRename, renameBook } from '../src/host/book-rename.js'
import { repairBookIds } from '../src/host/book-ids.js'
import { createExtensionRegistry } from '../src/host/extensions.js'
import { exerciseProductsOf, readLegacyExerciseProducts } from '../src/host/exercise-legacy.js'
import {
  buildChapterQuizIndex,
  CANONICAL_ANSWER_ORIGIN,
  chapterQuizDir,
  chapterQuizHash,
  chapterQuizPath,
  parseChapterQuizIndex,
  QUIZ_INDEX_FORMAT,
  QUIZ_INDEX_KIND,
  QUIZ_INDEX_VERSION,
  readChapterQuiz,
  writeChapterQuiz,
} from '../src/host/exercise-quiz.js'
import { createExerciseQuizService } from '../src/host/exercise-quiz-service.js'
import { writeSource } from '../src/host/stores/source.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** Write a text file, creating its folder. */
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

/** Whether a path exists. */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------ fixtures -- */

const BOOK = 'book1'
const CODE = 'c01'

/**
 * A deterministic synthetic chapter source: three sections, 3 + 2 + 1 `exr`
 * problems plus a theorem and an example that must never become questions.
 */
const SOURCE = {
  format: 1,
  version: 1,
  parserVersion: 9,
  book: BOOK,
  code: CODE,
  provider: 'text',
  quality: 'ok',
  pdf: null,
  sections: [
    { id: 's-2.1', number: '2.1', title: '第一节', page: 1, order: 0 },
    { id: 's-2.2', number: '2.2', title: '第二节', page: 10, order: 1 },
    { id: 's-2.3', number: '2.3', title: '第三节', page: 20, order: 2 },
  ],
  theorems: [
    { id: 'thm-exr-1', kind: 'exr', number: '1', title: '', page: 3, pageEnd: 3, statement: '第一题：证明 $1+1=2$。', proofId: '' },
    { id: 'thm-exr-2', kind: 'exr', number: '2', title: '', page: 4, pageEnd: 4, statement: '第二题。', proofId: '' },
    { id: 'thm-exr-3', kind: 'exr', number: '3', title: '', page: 5, pageEnd: 5, statement: '第三题。', proofId: '' },
    { id: 'thm-exr-1-s2', kind: 'exr', number: '1', title: '', page: 12, pageEnd: 12, statement: '第二节第一题。', proofId: '' },
    { id: 'thm-exr-2-s2', kind: 'exr', number: '2', title: '', page: 13, pageEnd: 13, statement: '第二节第二题。', proofId: '' },
    { id: 'thm-exr-1-s3', kind: 'exr', number: '1', title: '', page: 22, pageEnd: 22, statement: '第三节第一题。', proofId: '' },
    { id: 'thm-thm-1', kind: 'thm', number: '1.1', title: '定理', page: 2, pageEnd: 2, statement: '一个定理。', proofId: '' },
    { id: 'thm-ex-1', kind: 'ex', number: '例 1', title: '', page: 2, pageEnd: 2, statement: '一个例题。', proofId: '' },
  ],
  proofs: [],
  figures: [],
  tables: [],
  definitionScans: [],
  updatedAt: 1,
}

const EXPECTED_GROUP_SHAPE = [
  { sectionId: 's-2.1', label: '习题一', order: 0, number: '2.1', title: '第一节', addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'] },
  { sectionId: 's-2.2', label: '习题二', order: 1, number: '2.2', title: '第二节', addresses: ['thm-exr-1-s2', 'thm-exr-2-s2'] },
  { sectionId: 's-2.3', label: '习题三', order: 2, number: '2.3', title: '第三节', addresses: ['thm-exr-1-s3'] },
]

/** One legacy answer entry. */
function answerOf(body, extra = {}) {
  return { body, updatedAt: '2026-12-19T00:00:00.000Z', origin: 'solutions', ...extra }
}

/** One legacy product row for the pure build tests. */
function productOf(overrides = {}) {
  return {
    stem: '一本书 第二章 习题九 解答',
    label: '习题九',
    addresses: [],
    answers: new Map(),
    meta: new Map(),
    scaffolds: new Map(),
    unmapped: [],
    warnings: [],
    ...overrides,
  }
}

/** A legacy report from product rows. */
function reportOf(...products) {
  return { products, unmapped: [], warnings: [] }
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-exercise-quiz-'))
try {
  /* ============================================================ pure build -- */

  const empty = buildChapterQuizIndex({
    book: BOOK,
    code: CODE,
    source: SOURCE,
    legacy: null,
    chosen: { text: '原始章节文本', mtimeMs: 1234 },
    now: '2026-12-19T00:00:00.000Z',
  })

  same('the index carries format/version/kind and the chapter identity', {
    format: empty.format,
    version: empty.version,
    kind: empty.kind,
    book: empty.book,
    code: empty.code,
  }, {
    format: QUIZ_INDEX_FORMAT,
    version: QUIZ_INDEX_VERSION,
    kind: QUIZ_INDEX_KIND,
    book: BOOK,
    code: CODE,
  })
  same('groups follow exerciseGroupsOf, with the section number/title and addresses',
    empty.groups, EXPECTED_GROUP_SHAPE)
  ok('questions are exactly the current exr records (theorem/example excluded)',
    empty.questions.length === 6
    && empty.questions.every(question => question.address.startsWith('thm-exr-'))
    && empty.questions.every(question => question.address !== 'thm-thm-1' && question.address !== 'thm-ex-1'),
    empty.questions.map(question => question.address))
  same('a question carries its section, 0-based group position, number, page and statement',
    empty.questions[0],
    { address: 'thm-exr-1', sectionId: 's-2.1', position: 0, number: '1', page: 3, statement: '第一题：证明 $1+1=2$。' })
  same('positions restart per group and the statement stays verbatim',
    empty.questions.slice(3, 5).map(question => ({ address: question.address, sectionId: question.sectionId, position: question.position, statement: question.statement })),
    [
      { address: 'thm-exr-1-s2', sectionId: 's-2.2', position: 0, statement: '第二节第一题。' },
      { address: 'thm-exr-2-s2', sectionId: 's-2.2', position: 1, statement: '第二节第二题。' },
    ])
  ok('an empty legacy side yields no answers, orphans, metadata or scaffolds',
    Object.keys(empty.answers).length === 0
    && Object.keys(empty.orphanAnswers).length === 0
    && Object.keys(empty.meta).length === 0
    && Object.keys(empty.scaffolds).length === 0,
    { answers: empty.answers, meta: empty.meta, scaffolds: empty.scaffolds })
  ok('the source identity hashes the chosen text (mtime is diagnostic, parserVersion kept)',
    empty.source.sha256 === createHash('sha256').update('原始章节文本', 'utf8').digest('hex')
    && empty.source.size === Buffer.byteLength('原始章节文本', 'utf8')
    && empty.source.mtimeMs === 1234
    && empty.source.parserVersion === 9,
    empty.source)
  ok('the index hash is a 64-char sha256 and is stored on the index',
    /^[0-9a-f]{64}$/u.test(empty.hash) && empty.hash === chapterQuizHash(empty) && empty.generatedAt === '2026-12-19T00:00:00.000Z',
    { hash: empty.hash, generatedAt: empty.generatedAt })
  ok('a null source still builds a valid empty index instead of throwing',
    buildChapterQuizIndex({ book: BOOK, code: CODE, source: null, legacy: null }).questions.length === 0)

  // Label conflict: the stem says 习题九 (a group that does not exist) and the
  // only current group it could be confused with is 习题一/二/三. The answer is
  // attached to thm-exr-2 because that is the address, nothing else.
  {
    const legacy = reportOf(productOf({
      stem: '一本书 第二章 习题九 解答',
      label: '习题九',
      addresses: ['thm-exr-2'],
      answers: new Map([['thm-exr-2', answerOf('按地址合入的解答', { origin: 'md' })]]),
    }))
    const built = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy })
    same('legacy answers bind by address even when the stem names a different 习题 label',
      Object.keys(built.answers), ['thm-exr-2'])
    ok('the merged answer keeps its body/origin and never replaces the source statement',
      built.answers['thm-exr-2'].body === '按地址合入的解答'
      && built.answers['thm-exr-2'].origin === 'md'
      && built.questions.find(question => question.address === 'thm-exr-2').statement === '第二题。',
      built.answers['thm-exr-2'])
    ok('the legacy report keeps the product label/addresses as read (not rewritten to the derived label)',
      built.legacy.products.length === 1
      && built.legacy.products[0].label === '习题九'
      && built.legacy.products[0].addresses[0] === 'thm-exr-2'
      && built.legacy.products[0].answers === 1,
      built.legacy.products)
  }

  // Rank: solutions beats an md proof, first product wins a same-rank conflict.
  {
    const mdFirst = productOf({ stem: 'a 习题九 解答', answers: new Map([['thm-exr-1', answerOf('md 版', { origin: 'md' })]]) })
    const solutionsLater = productOf({ stem: 'b 习题九 解答', answers: new Map([['thm-exr-1', answerOf('solutions 版')]]) })
    const built = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: reportOf(mdFirst, solutionsLater) })
    ok('a solutions.json answer outranks an md proof for the same address',
      built.answers['thm-exr-1'].body === 'solutions 版' && built.answers['thm-exr-1'].origin === 'solutions',
      built.answers['thm-exr-1'])

    const first = productOf({ stem: 'a 习题九 解答', answers: new Map([['thm-exr-2', answerOf('先读到的')]]) })
    const second = productOf({ stem: 'b 习题九 解答', answers: new Map([['thm-exr-2', answerOf('后读到的')]]) })
    const conflict = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: reportOf(first, second) })
    ok('two equal-rank answers for one address keep the first and report a warning',
      conflict.answers['thm-exr-2'].body === '先读到的'
      && conflict.legacy.warnings.some(warning => warning.includes('answer conflict at thm-exr-2')),
      { answer: conflict.answers['thm-exr-2'], warnings: conflict.legacy.warnings })
  }

  // Canonical answers already in the index win; legacy-origin rows in the
  // previous index are ignored so a changed sidecar is seen on the next rebuild.
  {
    const previous = {
      ...empty,
      answers: {
        'thm-exr-1': { body: '新写的 canonical 解答', updatedAt: '2026-12-20T00:00:00.000Z', origin: CANONICAL_ANSWER_ORIGIN },
        'thm-exr-2': { body: '上次缓存的旧 solutions', updatedAt: 'old', origin: 'solutions' },
      },
      orphanAnswers: {
        'thm-exr-gone': { body: '题被删后保留的 canonical', updatedAt: '2026-12-20T00:00:00.000Z', origin: CANONICAL_ANSWER_ORIGIN },
      },
    }
    const legacy = reportOf(productOf({
      answers: new Map([
        ['thm-exr-1', answerOf('旧 solutions 版')],
        ['thm-exr-2', answerOf('新的 solutions 版')],
      ]),
    }))
    const merged = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy, previous })
    ok('a canonical answer beats the legacy sidecar for the same address',
      merged.answers['thm-exr-1'].body === '新写的 canonical 解答'
      && merged.answers['thm-exr-1'].origin === CANONICAL_ANSWER_ORIGIN,
      merged.answers['thm-exr-1'])
    ok('a previous legacy-origin answer is re-read from the current sidecar (stale cache not pinned)',
      merged.answers['thm-exr-2'].body === '新的 solutions 版' && merged.answers['thm-exr-2'].origin === 'solutions',
      merged.answers['thm-exr-2'])
    ok('a canonical answer whose address is no longer a question stays in orphanAnswers, not answers',
      merged.orphanAnswers['thm-exr-gone']?.body === '题被删后保留的 canonical'
      && merged.answers['thm-exr-gone'] === undefined,
      { orphan: merged.orphanAnswers['thm-exr-gone'], keys: Object.keys(merged.answers) })

    const reducedSource = { ...SOURCE, theorems: SOURCE.theorems.filter(theorem => theorem.id !== 'thm-exr-1') }
    const reduced = buildChapterQuizIndex({ book: BOOK, code: CODE, source: reducedSource, legacy: null, previous: merged })
    ok('removing a question moves its canonical answer into orphanAnswers (not deleted)',
      reduced.answers['thm-exr-1'] === undefined
      && reduced.orphanAnswers['thm-exr-1']?.body === '新写的 canonical 解答',
      { answers: Object.keys(reduced.answers), orphan: reduced.orphanAnswers['thm-exr-1'] })
    const restored = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: null, previous: reduced })
    ok('the question returning restores its canonical answer (and drops the orphan copy)',
      restored.answers['thm-exr-1']?.body === '新写的 canonical 解答'
      && restored.orphanAnswers['thm-exr-1'] === undefined,
      { answer: restored.answers['thm-exr-1'], orphan: restored.orphanAnswers['thm-exr-1'] })
  }

  // A legacy answer for an address the source does not have: kept as orphan and
  // reported, never attached to a look-alike problem.
  {
    const legacy = reportOf(productOf({
      answers: new Map([['thm-exr-99', answerOf('一道 source 里不存在的题的答案')]]),
    }))
    const built = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy })
    ok('a legacy answer for a non-question address goes to orphanAnswers and is reported',
      built.answers['thm-exr-99'] === undefined
      && built.orphanAnswers['thm-exr-99']?.body === '一道 source 里不存在的题的答案'
      && built.legacy.warnings.some(warning => warning === 'orphan-answer: thm-exr-99'),
      { orphan: built.orphanAnswers['thm-exr-99'], warnings: built.legacy.warnings })
  }

  // Metadata/scaffolds: legacy wins when present, the previous index only fills
  // a gap; rows for non-questions are not rendered.
  {
    const previous = {
      ...empty,
      meta: {
        'thm-exr-1': { shortTitle: '旧目录题', stars: 1, tags: [], summary: '', summaryTemplate: 0 },
        'thm-exr-2': { shortTitle: '只在前次', stars: 2, tags: ['旧'], summary: '上次摘要', summaryTemplate: 1 },
        'thm-exr-not-a-question': { shortTitle: '孤儿元数据', stars: 9, tags: [], summary: '', summaryTemplate: 0 },
      },
      scaffolds: {
        'thm-exr-1': { same: { steps: [{ title: '旧拆解', statement: '旧s', proof: '旧p' }] } },
        'thm-exr-2': { same: { steps: [{ title: '保留拆解', statement: 's', proof: 'p' }] } },
      },
    }
    const legacy = reportOf(productOf({
      meta: new Map([['thm-exr-1', { shortTitle: '新目录题', stars: 5, tags: ['环'], summary: '新摘要', summaryTemplate: 2 }]]),
      scaffolds: new Map([['thm-exr-1', { same: { steps: [{ title: '新拆解', statement: '新s', proof: '新p' }] } }]]),
    }))
    const built = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy, previous })
    ok('fresh catalog metadata replaces the previous row for that address',
      built.meta['thm-exr-1']?.shortTitle === '新目录题' && built.meta['thm-exr-1']?.stars === 5
      && JSON.stringify(built.meta['thm-exr-1'].tags) === '["环"]',
      built.meta['thm-exr-1'])
    ok('previous metadata fills only the address the legacy side does not cover',
      built.meta['thm-exr-2']?.shortTitle === '只在前次' && built.meta['thm-exr-not-a-question'] === undefined,
      built.meta)
    ok('fresh scaffold steps replace the previous steps for that address',
      built.scaffolds['thm-exr-1']?.same?.steps?.[0]?.title === '新拆解', built.scaffolds['thm-exr-1'])
    ok('previous scaffolds fill an address the legacy side does not cover',
      built.scaffolds['thm-exr-2']?.same?.steps?.[0]?.title === '保留拆解', built.scaffolds['thm-exr-2'])
    const partialLegacy = reportOf(productOf({
      meta: new Map([['thm-exr-1', { shortTitle: '旧稿题名', stars: 4, tags: [], summary: '', summaryTemplate: 0 }]]),
    }))
    const richPrevious = {
      ...previous,
      meta: {
        ...previous.meta,
        'thm-exr-1': { shortTitle: '前次题名', stars: 2, tags: ['旧'], summary: '上次摘要', summaryTemplate: 1 },
      },
    }
    const partial = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: partialLegacy, previous: richPrevious })
    ok('a partial legacy row recovered from Markdown wins its title/stars and keeps richer previous summary/tags',
      partial.meta['thm-exr-1']?.shortTitle === '旧稿题名' && partial.meta['thm-exr-1']?.stars === 4
      && JSON.stringify(partial.meta['thm-exr-1']?.tags) === '["旧"]'
      && partial.meta['thm-exr-1']?.summary === '上次摘要'
      && partial.meta['thm-exr-1']?.summaryTemplate === 1, partial.meta['thm-exr-1'])
  }

  // Hash: volatile fields out, every rendered part in.
  {
    const base = buildChapterQuizIndex({
      book: BOOK, code: CODE, source: SOURCE, legacy: reportOf(productOf({
        answers: new Map([['thm-exr-1', answerOf('答案甲')]]),
        meta: new Map([['thm-exr-2', { shortTitle: '题二', stars: 2, tags: ['环'], summary: '摘要', summaryTemplate: 0 }]]),
        scaffolds: new Map([['thm-exr-3', { same: { steps: [{ title: '拆', statement: 's', proof: 'p' }] } }]]),
      })),
      chosen: { text: '源文本', mtimeMs: 111 },
      now: '2026-01-01T00:00:00.000Z',
    })
    const later = buildChapterQuizIndex({
      book: BOOK, code: CODE, source: SOURCE, legacy: reportOf(productOf({
        answers: new Map([['thm-exr-1', answerOf('答案甲')]]),
        meta: new Map([['thm-exr-2', { shortTitle: '题二', stars: 2, tags: ['环'], summary: '摘要', summaryTemplate: 0 }]]),
        scaffolds: new Map([['thm-exr-3', { same: { steps: [{ title: '拆', statement: 's', proof: 'p' }] } }]]),
      })),
      chosen: { text: '源文本', mtimeMs: 999 },
      now: '2027-06-06T06:06:06.000Z',
    })
    ok('generatedAt and the source mtime are not part of the hash',
      base.hash === later.hash, { a: base.hash, b: later.hash })
    const reordered = {}
    for (const key of Object.keys(base).reverse()) reordered[key] = base[key]
    reordered.generatedAt = '1999-01-01T00:00:00.000Z'
    reordered.hash = 'not-the-hash'
    reordered.source = { ...base.source, mtimeMs: 424242 }
    reordered.answers = { 'thm-exr-2': { body: '另一题答案', updatedAt: 't', origin: 'canonical' }, ...base.answers }
    const reorderedCopy = { ...reordered, answers: Object.fromEntries(Object.entries(reordered.answers).reverse()) }
    ok('property order does not affect the hash (canonical JSON)',
      chapterQuizHash(reorderedCopy) === chapterQuizHash({ ...base, answers: { 'thm-exr-1': base.answers['thm-exr-1'], 'thm-exr-2': { body: '另一题答案', updatedAt: 't', origin: 'canonical' } } }),
      { actual: chapterQuizHash(reorderedCopy), expected: chapterQuizHash({ ...base, answers: { 'thm-exr-1': base.answers['thm-exr-1'], 'thm-exr-2': { body: '另一题答案', updatedAt: 't', origin: 'canonical' } } }) })

    const clone = value => JSON.parse(JSON.stringify(value))
    const withAnswer = clone(base)
    withAnswer.answers['thm-exr-1'].body = '改过的答案'
    ok('changing an answer body changes the hash', chapterQuizHash(withAnswer) !== base.hash)
    const withMeta = clone(base)
    withMeta.meta['thm-exr-2'].stars = 3
    ok('changing catalog metadata changes the hash', chapterQuizHash(withMeta) !== base.hash)
    const withScaffold = clone(base)
    withScaffold.scaffolds['thm-exr-3'].same.steps[0].title = '改过的拆解'
    ok('changing scaffold steps changes the hash', chapterQuizHash(withScaffold) !== base.hash)
    const withStatement = clone(base)
    withStatement.questions[0].statement = '改过的题干（本层不会写回 source）'
    ok('changing a question statement changes the hash', chapterQuizHash(withStatement) !== base.hash)
    const withOrphan = clone(base)
    withOrphan.orphanAnswers['thm-exr-gone'] = { body: '孤题答案', updatedAt: 't', origin: 'canonical' }
    ok('changing orphanAnswers changes the hash (an orphan write must not be skipped)', chapterQuizHash(withOrphan) !== base.hash)
    const withSource = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: null, chosen: { text: '换过的源文本', mtimeMs: 111 } })
    const withSource2 = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: null, chosen: { text: '源文本', mtimeMs: 111 } })
    ok('changing the chosen source text changes the hash', withSource.hash !== withSource2.hash)
  }

  // Parsing: damaged/foreign files are null; a missing stored hash is recomputed.
  {
    const text = JSON.stringify(empty)
    ok('a valid index round-trips through parse',
      parseChapterQuizIndex(text, { book: BOOK, code: CODE })?.questions.length === 6
      && parseChapterQuizIndex(text, { book: BOOK, code: CODE })?.hash === empty.hash)
    ok('another book or chapter reads as null',
      parseChapterQuizIndex(text, { book: 'other', code: CODE }) === null
      && parseChapterQuizIndex(text, { book: BOOK, code: 'c99' }) === null)
    ok('damaged JSON, a foreign format or a missing required field reads as null',
      parseChapterQuizIndex('{ not json', { book: BOOK, code: CODE }) === null
      && parseChapterQuizIndex(JSON.stringify({ ...empty, format: 2 }), { book: BOOK, code: CODE }) === null
      && parseChapterQuizIndex(JSON.stringify({ ...empty, questions: null }), { book: BOOK, code: CODE }) === null)
    const noHash = { ...empty }
    delete noHash.hash
    const parsed = parseChapterQuizIndex(JSON.stringify(noHash), { book: BOOK, code: CODE })
    ok('an index without a stored hash gets the computed one on read', parsed !== null && parsed.hash === empty.hash, parsed?.hash)
  }

  /* =============================================== legacy reader on disk -- */

  const legacyRoot = join(work, 'legacy')
  const legacyLibrary = {
    id: 'legacy',
    name: 'legacy fixture',
    libraryDir: legacyRoot,
    fragmentDir: join(legacyRoot, '分片'),
    artifactDir: join(legacyRoot, '产物'),
  }
  const legacyDir = join(legacyLibrary.artifactDir, BOOK, CODE)
  const legacyMatch = { book: { id: BOOK }, chapter: { code: CODE } }
  await writeSource(legacyLibrary, BOOK, CODE, SOURCE)

  const STEM_A = '合成本 第二章 习题一 解答'
  const STEM_B = '合成本 第二章 习题二 解答'
  const STEM_C = '合成本 第二章 习题三 解答'
  const STEM_STALE = '合成本 第二章 习题二 解答（过期锚）'
  const STEM_SOLUTIONS_ONLY = '合成本 第二章 习题三 解答（仅解答）'
  const STEM_OLD = '合成本 第二章 习题一 解答（旧稿）'

  /** Synthetic Markdown: one `##` per heading, a stmt box and optional prf. */
  function markdownOf(entries) {
    return entries.map((entry, position) => {
      const lines = [`## 第 ${position + 1} 题`, '', '::: stmt', `合成题干 ${position + 1}。`, ':::']
      if (typeof entry.answer === 'string') lines.push('', '::: prf', entry.answer, ':::')
      else lines.push('', '（解答待生成）')
      return lines.join('\n')
    }).join('\n\n') + '\n'
  }

  /** A generated legacy product with its sidecars. */
  async function writeLegacyProduct(stem, spec) {
    const mdText = spec.markdown ?? markdownOf(spec.entries ?? [])
    await put(join(legacyDir, `${stem}.md`), mdText)
    const info = await stat(join(legacyDir, `${stem}.md`))
    const identity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
    if (spec.addresses !== undefined) {
      await put(join(legacyDir, `${stem}.addresses.json`), JSON.stringify({
        format: 1,
        book: BOOK,
        code: CODE,
        source: spec.stale === true ? { size: identity.size + 1, mtimeMs: identity.mtimeMs } : identity,
        items: spec.addresses.map((address, headingIndex) => ({ headingIndex, address })),
      }, null, 2))
    }
    if (spec.solutions !== undefined) {
      await put(join(legacyDir, `${stem}.solutions.json`), JSON.stringify({
        format: 1, book: BOOK, code: CODE, stem, items: spec.solutions,
      }, null, 2))
    }
    if (spec.catalog !== undefined) {
      await put(join(legacyDir, `${stem}.catalog.json`), JSON.stringify({ format: 1, book: BOOK, code: CODE, items: spec.catalog }, null, 2))
    }
    if (spec.scaffold !== undefined) {
      await put(join(legacyDir, `${stem}.scaffold.json`), JSON.stringify({
        format: 1, book: BOOK, code: CODE, source: identity, items: spec.scaffold,
      }, null, 2))
    }
  }

  await writeLegacyProduct(STEM_A, {
    entries: [{ answer: '甲题一 md 解答' }, { answer: '甲题二 md 解答' }, {}],
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'],
    solutions: [
      { address: 'thm-exr-1', body: '甲题一 solutions 解答', updatedAt: '2026-12-10T00:00:00.000Z' },
      { address: 'thm-exr-3', body: '甲题三 solutions 解答', updatedAt: '2026-12-11T00:00:00.000Z' },
    ],
    catalog: [
      { address: 'thm-exr-1', shortTitle: '甲一', stars: 3, tags: ['环'], summary: '甲一摘要', summaryTemplate: 2 },
      { address: 'thm-exr-2', shortTitle: '甲二', stars: 0, tags: [], summary: '', summaryTemplate: 0 },
      { address: 'thm-exr-9', shortTitle: '配不上的目录项', stars: 9, tags: [], summary: '', summaryTemplate: 0 },
    ],
    scaffold: [
      { headingIndex: 0, mode: 'same', steps: [{ title: '一', statement: 's1', proof: 'p1' }] },
      { headingIndex: 1, mode: 'steps', steps: [{ title: '二', statement: 's2', proof: 'p2' }, { title: '二b', statement: 's3', proof: 'p3' }] },
      { headingIndex: 2, mode: 'same', steps: [{ title: '三', statement: 's4', proof: 'p4' }] },
      { headingIndex: 9, mode: 'same', steps: [{ title: '配不上的拆解', statement: 's9', proof: 'p9' }] },
    ],
  })
  await writeLegacyProduct(STEM_B, {
    entries: [{ answer: '乙题一 md 解答' }, { answer: '乙题二 md 解答' }],
    addresses: ['thm-exr-1-s2', 'thm-exr-2-s2'],
  })
  // 1 heading, 1 problem in 习题三: the stem/count fallback CAN name the cover
  // address, but without a `.addresses.json` the prf must NOT become an answer.
  await writeLegacyProduct(STEM_C, {
    markdown: ['## 1. 丙题旧标题', '', '::: stmt', '★★★☆☆ 合成题干。', ':::', '', '::: prf', '丙题一 md 解答', ':::', ''].join('\n'),
  })
  // A current sidecar is required to anchor md proofs: a stale one anchors nothing.
  await writeLegacyProduct(STEM_STALE, {
    entries: [{ answer: '过期锚一 md 解答' }, { answer: '过期锚二 md 解答' }],
    addresses: ['thm-exr-1-s2', 'thm-exr-2-s2'],
    stale: true,
  })
  // `.solutions.json` is an answer source on its own: this product has no
  // `.addresses.json` and its md has no prf/anchors, yet its sidecar answer must
  // still be merged by address (it answers the same address as 丙 above).
  await writeLegacyProduct(STEM_SOLUTIONS_ONLY, {
    markdown: ['# 仅解答的旧产物', '', '正文没有 prf，也没有地址锚点。', ''].join('\n'),
    solutions: [{ address: 'thm-exr-1-s3', body: '仅解答 sidecar 的答案', updatedAt: '2026-12-12T00:00:00.000Z' }],
  })
  // c02's old 「习题一」 draft shape: ### answers, a single ## title, no sidecars.
  await writeLegacyProduct(STEM_OLD, {
    markdown: ['# 合成本 第二章', '', '## 习题一 解答', '', '### 1 旧格式的题', '', '旧稿正文。', '', '### 2 旧格式的题', '', '旧稿正文二。', ''].join('\n'),
  })

  {
    const discovered = await exerciseProductsOf(legacyLibrary, legacyMatch)
    const discoveredStems = discovered.map(product => product.stem).sort()
    same('product discovery still finds the address-registered/inferable exercise products',
      discoveredStems, [STEM_A, STEM_B, STEM_C, STEM_STALE].sort())
    ok('stems whose label/count cannot pair are not discovered by the old rule either',
      !discoveredStems.includes(STEM_OLD) && !discoveredStems.includes(STEM_SOLUTIONS_ONLY), discoveredStems)

    const report = await readLegacyExerciseProducts({ library: legacyLibrary, match: legacyMatch, source: SOURCE })
    const byStem = stem => report.products.find(product => product.stem === stem)
    const a = byStem(STEM_A)
    const b = byStem(STEM_B)
    const c = byStem(STEM_C)
    const stale = byStem(STEM_STALE)
    ok('the old draft is reported as unmapped (never bound by its 习题一 label)',
      byStem(STEM_OLD) === undefined
      && report.unmapped.some(entry => entry.stem === STEM_OLD && entry.reason === 'no-addresses'),
      report.unmapped)
    ok('solutions.json is the preferred answer source; a sidecar-anchored md prf fills only missing addresses',
      a !== undefined
      && a.answers.size === 3
      && a.answers.get('thm-exr-1')?.body === '甲题一 solutions 解答' && a.answers.get('thm-exr-1').origin === 'solutions'
      && a.answers.get('thm-exr-2')?.body === '甲题二 md 解答' && a.answers.get('thm-exr-2').origin === 'md'
      && a.answers.get('thm-exr-3')?.body === '甲题三 solutions 解答' && a.answers.get('thm-exr-3').origin === 'solutions',
      a === undefined ? 'missing product' : [...a.answers.entries()])
    ok('catalog metadata is attributed by address and catalog rows outside the product are reported unmapped',
      a !== undefined
      && a.meta.size === 2
      && a.meta.get('thm-exr-1')?.shortTitle === '甲一' && a.meta.get('thm-exr-1')?.stars === 3
      && JSON.stringify(a.meta.get('thm-exr-1')?.tags) === '["环"]'
      && a.unmapped.includes('catalog:thm-exr-9'),
      a === undefined ? 'missing product' : { meta: [...a.meta.entries()], unmapped: a.unmapped })
    ok('scaffold steps are attributed by headingIndex→address and an unmatched heading is reported',
      a !== undefined
      && a.scaffolds.get('thm-exr-1')?.same?.steps?.[0]?.title === '一'
      && a.scaffolds.get('thm-exr-2')?.steps?.steps?.length === 2
      && a.scaffolds.get('thm-exr-3')?.same?.steps?.[0]?.title === '三'
      && a.unmapped.includes('scaffold:9:same'),
      a === undefined ? 'missing product' : { scaffolds: [...a.scaffolds.entries()], unmapped: a.unmapped })
    ok('a product with a current .addresses.json and md prf answers from the md side',
      b !== undefined
      && b.answers.size === 2
      && b.answers.get('thm-exr-1-s2')?.body === '乙题一 md 解答' && b.answers.get('thm-exr-1-s2').origin === 'md'
      && b.answers.get('thm-exr-2-s2')?.body === '乙题二 md 解答' && b.answers.get('thm-exr-2-s2').origin === 'md',
      b === undefined ? 'missing product' : [...b.answers.entries()])
    ok('a sidecar-less old md prf migrates by the same exact label/count inference that maps its addresses',
      c !== undefined
      && c.answers.size === 1
      && c.addresses.length === 1 && c.addresses[0] === 'thm-exr-1-s3'
      && c.answers.get('thm-exr-1-s3')?.body === '丙题一 md 解答' && c.answers.get('thm-exr-1-s3')?.origin === 'md'
      && !c.unmapped.includes('prf:no-anchors'),
      c === undefined ? 'missing product' : { answers: [...c.answers.entries()], addresses: c.addresses, unmapped: c.unmapped })
    ok('the same sidecar-less old product migrates its real Markdown heading and printed stars as metadata',
      c?.meta.get('thm-exr-1-s3')?.shortTitle === '1. 丙题旧标题'
      && c?.meta.get('thm-exr-1-s3')?.stars === 3
      && JSON.stringify(c?.meta.get('thm-exr-1-s3')?.tags) === '[]'
      && c?.meta.get('thm-exr-1-s3')?.summary === '',
      c?.meta.get('thm-exr-1-s3'))
    ok('a present-but-stale .addresses.json is never overridden by inference; its md proofs stay unmapped',
      stale !== undefined
      && stale.answers.size === 0
      && stale.unmapped.includes('prf:no-anchors'),
      stale === undefined ? 'missing product' : { answers: [...stale.answers.entries()], unmapped: stale.unmapped })
    const solutionsOnly = byStem(STEM_SOLUTIONS_ONLY)
    ok('a .solutions.json-only product (no .addresses.json, no md prf) still merges by its sidecar address',
      solutionsOnly !== undefined
      && solutionsOnly.addresses.length === 0
      && solutionsOnly.answers.size === 1
      && solutionsOnly.answers.get('thm-exr-1-s3')?.body === '仅解答 sidecar 的答案'
      && solutionsOnly.answers.get('thm-exr-1-s3')?.origin === 'solutions'
      && solutionsOnly.unmapped.length === 0,
      solutionsOnly === undefined ? 'missing product' : { addresses: solutionsOnly.addresses, answers: [...solutionsOnly.answers.entries()], unmapped: solutionsOnly.unmapped })
    ok('every unmapped item is in the top-level report as { stem, label, reason }',
      report.unmapped.some(entry => entry.stem === STEM_A && entry.reason === 'catalog:thm-exr-9')
      && report.unmapped.some(entry => entry.stem === STEM_A && entry.reason === 'scaffold:9:same')
      && !report.unmapped.some(entry => entry.stem === STEM_C)
      && report.unmapped.some(entry => entry.stem === STEM_STALE && entry.reason === 'prf:no-anchors')
      && report.unmapped.some(entry => entry.stem === STEM_OLD && entry.reason === 'no-addresses'),
      report.unmapped)

    // Passing the already-discovered products must not change a single answer.
    const reportWithProducts = await readLegacyExerciseProducts({ library: legacyLibrary, match: legacyMatch, products: discovered, source: SOURCE })
    const shapeOf = value => value.products.map(product => ({
      stem: product.stem,
      addresses: product.addresses,
      answers: [...product.answers.entries()],
      meta: [...product.meta.entries()],
      scaffolds: [...product.scaffolds.entries()],
      unmapped: product.unmapped,
    })).sort((left, right) => left.stem.localeCompare(right.stem))
    same('passing the note page\'s discovered products yields the same legacy report',
      shapeOf(reportWithProducts), shapeOf(report))

    const built = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: report })
    same('the built index merges exactly the address-attributed answers, in question order',
      Object.keys(built.answers), ['thm-exr-1', 'thm-exr-2', 'thm-exr-3', 'thm-exr-1-s2', 'thm-exr-2-s2', 'thm-exr-1-s3'])
    ok('a sidecar-less 丙 md answer is migrated in the report; solutions.json still outranks it at the same address, while stale-sidecar proofs never reach the index',
      built.answers['thm-exr-1-s3']?.body === '仅解答 sidecar 的答案'
      && built.answers['thm-exr-1-s3']?.origin === 'solutions'
      && built.answers['thm-exr-1-s2'].body === '乙题一 md 解答'
      && built.answers['thm-exr-2-s2'].body === '乙题二 md 解答'
      && !JSON.stringify(built.answers).includes('丙题一 md 解答')
      && !JSON.stringify(built.answers).includes('过期锚'),
      built.answers)
    same('catalog metadata plus recovered old heading/stars lands under the address keys (and only those)',
      Object.keys(built.meta), ['thm-exr-1', 'thm-exr-2', 'thm-exr-1-s3'])
    ok('the recovered metadata reaches the canonical index without inventing summary or tags',
      built.meta['thm-exr-1-s3']?.shortTitle === '1. 丙题旧标题' && built.meta['thm-exr-1-s3']?.stars === 3
      && built.meta['thm-exr-1-s3']?.tags.length === 0 && built.meta['thm-exr-1-s3']?.summary === '')
    same('scaffolds land under the address keys with their modes',
      Object.keys(built.scaffolds), ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'])
    ok('the index statements still come from the source, not the generated legacy md',
      built.questions[0].statement === '第一题：证明 $1+1=2$。'
      && !JSON.stringify(built.questions).includes('合成题干'),
      built.questions[0])
    ok('the legacy summary counts the products and carries the unmapped report',
      built.legacy.products.length === 5
      && built.legacy.unmapped.length === 4
      && built.legacy.products.find(product => product.stem === STEM_A)?.answers === 3
      && built.legacy.products.find(product => product.stem === STEM_A)?.meta === 2
      && built.legacy.products.find(product => product.stem === STEM_A)?.scaffolds === 3,
      built.legacy)
    ok('the compatibility migration is visible on the canonical c17-shaped product (no sidecar, exact label/count)',
      built.legacy.products.find(product => product.stem === STEM_C)?.answers === 1
      && built.legacy.products.find(product => product.stem === STEM_C)?.meta === 1
      && built.legacy.products.find(product => product.stem === STEM_STALE)?.answers === 0)

    // The built index keeps an answer whose question the source dropped.
    const orphanReport = reportOf(productOf({ stem: '一本书 第二章 习题九 解答', answers: new Map([['thm-exr-0-gone', answerOf('孤题')]]) }))
    const orphanIndex = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: orphanReport })
    ok('the built index exposes orphanAnswers for an address the source dropped',
      orphanIndex.orphanAnswers['thm-exr-0-gone']?.body === '孤题'
      && orphanIndex.answers['thm-exr-0-gone'] === undefined, orphanIndex.orphanAnswers)
  }

  /* ================================================ atomic read/write -- */

  const writeLibrary = { id: 'write', name: 'write', libraryDir: join(work, 'writelib'), artifactDir: join(work, 'writelib-art') }
  const indexDir = chapterQuizDir(writeLibrary, BOOK, CODE)
  const indexFile = chapterQuizPath(writeLibrary, BOOK, CODE)
  ok('the index lives under <library>/.pdfdesk/exercises/<book>/<code>/index.json',
    indexDir === join(writeLibrary.libraryDir, '.pdfdesk', 'exercises', BOOK, CODE)
    && indexFile === join(indexDir, 'index.json'),
    { indexDir, indexFile })
  ok('an invalid path segment answers an empty dir/path instead of escaping the library',
    chapterQuizDir(writeLibrary, '..', CODE) === '' && chapterQuizDir(writeLibrary, BOOK, 'c/01') === ''
    && chapterQuizPath(writeLibrary, '', CODE) === '')
  ok('no folder is created until a write actually happens', !(await exists(indexDir)))

  {
    const first = await writeChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE, index: empty })
    ok('the first write creates the folder, lands index.json and reports written',
      first.written === true && first.hash === empty.hash && first.path === indexFile && await exists(indexFile), first)
    const onDisk = await readChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE })
    ok('the written index reads back with the same content and hash',
      onDisk !== null && onDisk.hash === empty.hash && onDisk.generatedAt === empty.generatedAt
      && JSON.stringify(onDisk.questions) === JSON.stringify(empty.questions)
      && JSON.stringify(onDisk.groups) === JSON.stringify(empty.groups)
      && JSON.stringify(onDisk.source) === JSON.stringify(empty.source),
      onDisk === null ? 'null' : { hash: onDisk.hash, questions: onDisk.questions.length })
    same('only index.json remains in the chapter folder (no temporary file)',
      await readdir(indexDir), ['index.json'])

    // A rebuild with only generatedAt changed has the same hash → no write.
    const before = await readFile(indexFile, 'utf8')
    const infoBefore = await stat(indexFile)
    const rebuilt = buildChapterQuizIndex({ book: BOOK, code: CODE, source: SOURCE, legacy: null, chosen: { text: '原始章节文本', mtimeMs: 4242 }, now: '2028-08-08T08:08:08.000Z' })
    ok('a rebuild with a new timestamp but same content has the same hash', rebuilt.hash === empty.hash, { a: rebuilt.hash, b: empty.hash })
    const skipped = await writeChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE, index: rebuilt })
    ok('an unchanged hash writes nothing (written=false, file bytes untouched)',
      skipped.written === false
      && skipped.hash === empty.hash
      && await readFile(indexFile, 'utf8') === before
      && (await stat(indexFile)).mtimeMs === infoBefore.mtimeMs,
      skipped)

    const changedIndex = JSON.parse(JSON.stringify(empty))
    changedIndex.answers['thm-exr-1'] = { body: '写进索引的新答案', updatedAt: '2026-12-21T00:00:00.000Z', origin: CANONICAL_ANSWER_ORIGIN }
    changedIndex.hash = chapterQuizHash(changedIndex)
    const changed = await writeChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE, index: changedIndex, previous: onDisk })
    ok('a changed answer changes the hash and is written',
      changed.written === true && changed.hash !== empty.hash, changed)
    const reread = await readChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE })
    ok('the new answer is on disk after the second write',
      reread?.answers['thm-exr-1']?.body === '写进索引的新答案'
      && reread.answers['thm-exr-1']?.origin === CANONICAL_ANSWER_ORIGIN,
      reread?.answers)
    same('still no temporary file after the second write', await readdir(indexDir), ['index.json'])

    // Explicit previous vs reading it back: both skip an unchanged hash.
    const skippedAgain = await writeChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE, index: reread })
    ok('passing the just-written index as previous also skips without a read', skippedAgain.written === false)

    // Read-modify-write footgun: the edited object handed back as `previous`
    // must not compare its own new hash with itself and skip the write.
    reread.answers['thm-exr-2'] = { body: '就地改写后的答案', updatedAt: '2026-12-22T00:00:00.000Z', origin: CANONICAL_ANSWER_ORIGIN }
    const inPlace = await writeChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE, index: reread, previous: reread })
    const afterInPlace = await readChapterQuiz({ library: writeLibrary, book: BOOK, code: CODE })
    ok('a read-modify-write that passes the edited index as previous still writes',
      inPlace.written === true && afterInPlace?.answers['thm-exr-2']?.body === '就地改写后的答案',
      { inPlace, answer: afterInPlace?.answers['thm-exr-2'] })
  }

  {
    // Missing file / damaged file / foreign book.
    const readLib = { id: 'read', name: 'read', libraryDir: join(work, 'readlib'), artifactDir: join(work, 'readlib-art') }
    ok('a missing index reads as null', await readChapterQuiz({ library: readLib, book: BOOK, code: CODE }) === null)
    await put(chapterQuizPath(readLib, BOOK, CODE), '{ not json')
    ok('a damaged index reads as null', await readChapterQuiz({ library: readLib, book: BOOK, code: CODE }) === null)
    await put(chapterQuizPath(readLib, BOOK, CODE), JSON.stringify({ ...empty, book: 'other' }))
    ok('an index naming another book reads as null', await readChapterQuiz({ library: readLib, book: BOOK, code: CODE }) === null)
    ok('readChapterQuiz on an invalid segment reads as null', await readChapterQuiz({ library: readLib, book: '..', code: CODE }) === null)
  }

  {
    // A failed write leaves no temporary and does not hide the previous index.
    const failLib = { id: 'fail', name: 'fail', libraryDir: join(work, 'faillib'), artifactDir: join(work, 'faillib-art') }
    const failDir = chapterQuizDir(failLib, BOOK, CODE)
    await mkdir(join(failDir, '..'), { recursive: true })
    await writeFile(failDir, 'this is a file, not a folder', 'utf8')
    let rejected = false
    try {
      await writeChapterQuiz({ library: failLib, book: BOOK, code: CODE, index: empty })
    } catch {
      rejected = true
    }
    ok('a write that cannot create the chapter folder rejects (the service catches it into a warning)', rejected)
    const leftovers = (await readdir(join(failDir, '..'))).filter(name => name.endsWith('.tmp'))
    same('a failed write leaves no temporary file behind', leftovers, [])

    let invalidRejected = false
    try {
      await writeChapterQuiz({ library: failLib, book: BOOK, code: CODE, index: { ...empty, questions: null } })
    } catch {
      invalidRejected = true
    }
    ok('writeChapterQuiz refuses an invalid index body', invalidRejected)
  }

  /* ================================================== background service -- */

  const serviceLibrary = { id: 'svc', name: 'svc', libraryDir: join(work, 'svclib'), artifactDir: join(work, 'svclib-art') }
  const quiet = { products: [], unmapped: [], warnings: [] }

  {
    // Two synchronous schedules before the pump runs → one run with the latest input.
    let calls = 0
    const seen = []
    const service = createExerciseQuizService({
      legacyOf: async input => {
        calls += 1
        seen.push(input)
        return quiet
      },
    })
    const p1 = service.schedule({ library: serviceLibrary, book: BOOK, code: CODE, source: SOURCE, chosen: null })
    const p2 = service.schedule({ library: serviceLibrary, book: BOOK, code: CODE, source: SOURCE, chosen: null, now: '2026-12-19T01:00:00.000Z' })
    const results = await Promise.all([p1, p2])
    await service.idle()
    ok('two queued schedules for one chapter coalesce into a single run carrying the latest input',
      calls === 1 && results.every(result => result.ok === true)
      && results[0] === results[1]
      && seen.length === 1 && results[0].index.generatedAt === '2026-12-19T01:00:00.000Z',
      { calls, results: results.map(result => result.ok), generatedAt: results[0].index?.generatedAt })
    ok('the coalesced run wrote the index and idle() resolved after it',
      await exists(chapterQuizPath(serviceLibrary, BOOK, CODE))
      && (await readChapterQuiz({ library: serviceLibrary, book: BOOK, code: CODE }))?.questions.length === 6)
  }

  {
    // A schedule arriving while the first run is in flight marks it dirty and
    // re-runs once (not once per call); both waiters see the final result.
    let calls = 0
    let release
    let started
    const startedPromise = new Promise(resolve => { started = resolve })
    const gate = new Promise(resolve => { release = resolve })
    const service = createExerciseQuizService({
      legacyOf: async input => {
        calls += 1
        if (calls === 1) {
          started()
          await gate
        }
        return { products: [], unmapped: [], warnings: [], calls }
      },
    })
    const p1 = service.schedule({ library: serviceLibrary, book: BOOK, code: CODE, source: SOURCE })
    await startedPromise
    const p2 = service.schedule({ library: serviceLibrary, book: BOOK, code: CODE, source: SOURCE, now: '2026-12-19T02:00:00.000Z' })
    const p3 = service.schedule({ library: serviceLibrary, book: BOOK, code: CODE, source: SOURCE, now: '2026-12-19T03:00:00.000Z' })
    release()
    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    await service.idle()
    ok('a schedule arriving mid-flight marks the chapter dirty and re-runs exactly once with the latest input',
      calls === 2 && r1 === r2 && r2 === r3 && r1.ok === true
      && r1.index.generatedAt === '2026-12-19T03:00:00.000Z',
      { calls, same: r1 === r2 && r2 === r3, generatedAt: r1.index?.generatedAt })
  }

  {
    // Global concurrency: two chapters with limit 1 run one after the other.
    let active = 0
    let peak = 0
    const order = []
    const service = createExerciseQuizService({
      legacyOf: async input => {
        active += 1
        peak = Math.max(peak, active)
        order.push(input.code)
        await new Promise(resolve => setTimeout(resolve, 10))
        active -= 1
        return quiet
      },
    })
    const pA = service.schedule({ library: serviceLibrary, book: BOOK, code: 'c01', source: SOURCE })
    const pB = service.schedule({ library: serviceLibrary, book: BOOK, code: 'c02', source: SOURCE })
    const [rA, rB] = await Promise.all([pA, pB])
    await service.idle()
    ok('different chapters respect the default concurrency limit of 1',
      rA.ok === true && rB.ok === true && peak === 1 && order.length === 2, { peak, order })

    let activeTwo = 0
    let peakTwo = 0
    const serviceTwo = createExerciseQuizService({
      concurrency: 2,
      legacyOf: async () => {
        activeTwo += 1
        peakTwo = Math.max(peakTwo, activeTwo)
        await new Promise(resolve => setTimeout(resolve, 10))
        activeTwo -= 1
        return quiet
      },
    })
    await Promise.all([
      serviceTwo.schedule({ library: serviceLibrary, book: BOOK, code: 'c03', source: SOURCE }),
      serviceTwo.schedule({ library: serviceLibrary, book: BOOK, code: 'c04', source: SOURCE }),
    ])
    await serviceTwo.idle()
    ok('concurrency=2 lets two different chapters run together (and no more than two)',
      peakTwo === 2, { peak: peakTwo })
    await rm(chapterQuizDir(serviceLibrary, BOOK, 'c01'), { recursive: true, force: true })
    await rm(chapterQuizDir(serviceLibrary, BOOK, 'c02'), { recursive: true, force: true })
    await rm(chapterQuizDir(serviceLibrary, BOOK, 'c03'), { recursive: true, force: true })
    await rm(chapterQuizDir(serviceLibrary, BOOK, 'c04'), { recursive: true, force: true })
  }

  {
    // Failure: warn only, never reject, keep an existing index untouched, and
    // a later success still runs (the single-flight row was cleaned up).
    const failLibrary = { id: 'svcfail', name: 'svcfail', libraryDir: join(work, 'svcfail-lib'), artifactDir: join(work, 'svcfail-art') }
    const warnings = []
    let shouldFail = true
    const service = createExerciseQuizService({
      warn: message => { warnings.push(message) },
      legacyOf: async () => {
        if (shouldFail) throw new Error('legacy boom')
        return quiet
      },
    })
    const failed = await service.schedule({ library: failLibrary, book: BOOK, code: CODE, source: SOURCE })
    await service.idle()
    ok('a failing legacy read resolves { ok:false } and warns (never rejects)',
      failed.ok === false && failed.error === 'legacy boom'
      && warnings.some(message => message.includes('legacy boom'))
      && warnings.some(message => message.startsWith('[pdfdesk:exercise-quiz] refresh failed')),
      { failed, warnings })
    ok('a failed first refresh creates no index', !(await exists(chapterQuizPath(failLibrary, BOOK, CODE))))
    shouldFail = false
    const recovered = await service.schedule({ library: failLibrary, book: BOOK, code: CODE, source: SOURCE })
    await service.idle()
    ok('the same service recovers on the next schedule after a failure',
      recovered.ok === true && await exists(chapterQuizPath(failLibrary, BOOK, CODE)), recovered)
    const before = await readFile(chapterQuizPath(failLibrary, BOOK, CODE), 'utf8')
    shouldFail = true
    const failedAgain = await service.ensure({ library: failLibrary, book: BOOK, code: CODE, source: SOURCE })
    await service.idle()
    ok('a later failure leaves the existing index byte-for-byte untouched',
      failedAgain.ok === false && await readFile(chapterQuizPath(failLibrary, BOOK, CODE), 'utf8') === before,
      failedAgain)
    ok('an invalid chapter input is warned and resolves { ok:false } without throwing',
      (await service.schedule({ library: failLibrary, book: '', code: CODE })).ok === false
      && warnings.some(message => message.includes('invalid chapter')))
    await service.idle()
  }

  {
    // End to end: default legacy reader + real fixture products + service.
    const service = createExerciseQuizService()
    const result = await service.ensure({ library: legacyLibrary, book: BOOK, code: CODE, source: SOURCE, chosen: { text: '端到端源文本', mtimeMs: 1 } })
    await service.idle()
    const index = await readChapterQuiz({ library: legacyLibrary, book: BOOK, code: CODE })
    ok('the service with the default legacy reader builds the full index end to end',
      result.ok === true && result.written === true && index !== null
      && Object.keys(index.answers).length === 6
      && Object.keys(index.meta).length === 3
      && Object.keys(index.scaffolds).length === 3
      && index.legacy.products.length === 5
      && index.legacy.unmapped.length === 4
      && index.answers['thm-exr-1']?.origin === 'solutions'
      && index.answers['thm-exr-2']?.origin === 'md'
      && index.answers['thm-exr-1-s3']?.origin === 'solutions',
      { ok: result.ok, written: result.written, answers: index === null ? 0 : Object.keys(index.answers).length })
    const again = await service.ensure({ library: legacyLibrary, book: BOOK, code: CODE, source: SOURCE, chosen: { text: '端到端源文本', mtimeMs: 99 } })
    await service.idle()
    ok('the second equal-content ensure is a hash-unchanged no-op', again.ok === true && again.written === false, again)
    ok('idle() resolves immediately when there is nothing to wait for', await Promise.race([
      service.idle().then(() => true),
      new Promise(resolve => setTimeout(() => resolve(false), 200)),
    ]))
  }

  {
    // A caller without the in-memory source (B's route, a script) gets the
    // stored source instead of silently indexing an empty chapter.
    const storedLibrary = { ...serviceLibrary }
    await writeSource(storedLibrary, BOOK, CODE, SOURCE)
    const warnings = []
    const service = createExerciseQuizService({ warn: message => warnings.push(message) })
    const result = await service.ensure({ library: storedLibrary, book: BOOK, code: CODE })
    await service.idle()
    ok('ensure without a source falls back to the stored chapter source instead of indexing an empty chapter',
      result.ok === true && result.index.questions.length === 6 && warnings.length === 0,
      { ok: result.ok, questions: result.index?.questions?.length, warnings })
  }

  /* ============================================ book id follows the data -- */

  {
    const renameRoot = join(work, 'rename-lib')
    const fragmentDir = join(renameRoot, '分片')
    const artifactDir = join(renameRoot, '产物')
    const coverDir = join(renameRoot, '封面')
    const dataDir = join(work, 'rename-data')
    await put(join(fragmentDir, '旧书', '旧书_c01_第1章_起.pdf'), '%PDF-1.4')
    const oldExercise = join(renameRoot, '.pdfdesk', 'exercises', '旧书', 'c01', 'index.json')
    await put(oldExercise, JSON.stringify({ format: 1, kind: 'chapter-exercise-index', book: '旧书', code: 'c01' }))
    const paths = { libraryDir: renameRoot, fragmentDir, artifactDir, coverDir, indexPath: join(renameRoot, '索引.json') }
    const catalog = await loadCatalog({ ...paths, name: '库' })
    const book = catalog.books.find(item => item.id === '旧书')
    ok('the rename fixture catalog derives the old book id', book !== undefined, catalog.books.map(item => item.id))
    const plan = await planBookRename({ paths, dataDir, catalog, bookId: '旧书', title: '新书' })
    ok('the rename plan lists the exercise-index folder as a per-book move',
      plan.moves.some(move => move.from === join(renameRoot, '.pdfdesk', 'exercises', '旧书')
        && move.to === join(renameRoot, '.pdfdesk', 'exercises', '新书')),
      plan.moves)
    const applied = await renameBook({ paths, dataDir, catalog, bookId: '旧书', title: '新书' })
    ok('a book rename moves .pdfdesk/exercises/<old id> to the new id with the index intact',
      applied.dryRun === false
      && await exists(join(renameRoot, '.pdfdesk', 'exercises', '新书', 'c01', 'index.json'))
      && !(await exists(join(renameRoot, '.pdfdesk', 'exercises', '旧书'))),
      applied.plan?.moves)
  }

  {
    const idsRoot = join(work, 'ids-lib')
    const dataDir = join(work, 'ids-data')
    await put(join(idsRoot, '缓存', '重命名记录', '1.json'), JSON.stringify([{
      dir: join(idsRoot, '分片', '旧书'),
      old: '旧书_c01_第1章_起.pdf',
      new: '新书_c01_第1章_起.pdf',
    }]))
    await put(join(idsRoot, '.pdfdesk', 'exercises', '旧书', 'c01', 'index.json'), '{"format":1}')
    await put(join(dataDir, 'state.json'), JSON.stringify({ version: 1, bookId: '旧书', expandedByBook: { 旧书: ['c01'] }, reader: { bookId: '旧书', code: 'c01' } }))
    const repaired = await repairBookIds({ libraryDir: idsRoot, dataDir, currentIds: ['新书'] })
    ok('repairBookIds moves .pdfdesk/exercises/<old id> with the repaired book id',
      repaired.moved.includes('.pdfdesk/exercises/旧书')
      && await exists(join(idsRoot, '.pdfdesk', 'exercises', '新书', 'c01', 'index.json'))
      && !(await exists(join(idsRoot, '.pdfdesk', 'exercises', '旧书'))),
      { moved: repaired.moved, applied: repaired.applied })
  }

  /* ============================================== extensions.has(id) -- */

  {
    const registry = createExtensionRegistry()
    ok('an empty registry has no extension', registry.has('math-figure') === false)
    const dispose = registry.register({
      id: 'math-figure',
      noteActions: [{ action: 'ext-map-open', label: '图库' }],
      pageActions: [],
    })
    ok('a live registration makes has(id) true without disturbing the action lists',
      registry.has('math-figure') === true && registry.has('other') === false
      && registry.noteActions().length === 1 && registry.noteActions()[0].action === 'ext-map-open',
      registry.noteActions())
    dispose()
    ok('disposing the registration makes has(id) false again', registry.has('math-figure') === false)
    ok('non-string ids are not an extension', registry.has(null) === false && registry.has('') === false && registry.has(7) === false)
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE QUIZ FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise quiz ok')
