/**
 * SessionRecord: the single read model, and the legacy index adapter.
 *
 *   node test/session-record.test.mjs
 *
 * P3-1a turns "where does this conversation belong" into Records (frozen fields
 * in the P3 spec §2) and keeps `buildSessionIndex` as an adapter with the old
 * return shape. Both halves are pinned here:
 *
 *   1. a copy of the retired index body (verbatim from `sessions/index.js` at
 *      8b7cc00, renamed) is the oracle: on a fixture covering every placement
 *      source it must deep-equal the adapter's Maps, Sets and counters;
 *   2. the model itself must follow the frozen read priority, the identity key,
 *      the product-provenance rules and the legacy listing (archived/subagent/
 *      foreign-workspace) rules.
 *
 * P3-1b adds one additive field to the adapter: `records` is the model's own
 * array (and `[]` when the list is not ready). The legacy fields above keep
 * their values byte for byte; the parity checks below pin that.
 *
 * P3-1c wires the product provenance in: `buildSessionIndex` takes the rows
 * `productProvenance` flattens out of the artifacts state, provenance may only
 * fill the product of an already-placed Record, and a provenance-only Record is
 * never listed. The artifacts route still sends the flat legacy provenance row
 * (not a `ProductRecord`), so `productProvenance` accepts both shapes.
 *
 * Pure Node: `window`/`localStorage` are never touched (`tierOf` is injected).
 */
import { isDeepStrictEqual } from 'node:util'

import { buildSessionIndex, productProvenance, sameDirectory as exportedSameDirectory } from '../src/client/features/sessions/index.js'
import { sessionRecords } from '../src/client/features/sessions/record.js'
import { parseSessionTitle } from '../src/client/features/sessions/state.js'
import { ALL_MODES } from '../src/client/shared/session-modes.js'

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

/* ---------------------------------------------------------- legacy oracle -- */

// The two helpers the retired body called. `sameDirectory` is copied verbatim;
// under Node there is no Client session service, so the legacy copy and the
// adapter both see "not retained" (the retained branch is covered directly on
// the model below).
function sameDirectory(left, right) {
  const normalize = value => String(value).replace(/[\\/]+$/g, '').replace(/\//g, '\\').toLowerCase()
  return normalize(left) === normalize(right)
}

function sessionIsRetained(id) {
  return false
}

// Verbatim `buildSessionIndex` from src/client/features/sessions/index.js at
// 8b7cc00 (lines 165–306); only the name changed. This is the oracle: no
// behaviour may move out of it until P3-1b replaces the row shape.
function legacyBuildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links) {
      const byChapter = new Map()
      const byArtifact = new Map()
      // Every id the index placed (chapter, product or pending). The product
      // section uses it to tell an openable producer from a session that is no
      // longer on this machine.
      const knownIds = new Set()
      if (list === null || list === undefined || list.phase !== 'ready' || !Array.isArray(list.ids) || list.byId === undefined) {
        return { byChapter, byArtifact, knownIds, unresolved: 0, loaded: false, pendingCount: 0 }
      }
      const byId = new Map(books.map(book => [book.id, book]))
      const titleCounts = new Map()
      for (const book of books) titleCounts.set(book.title, (titleCounts.get(book.title) ?? 0) + 1)
      const seen = new Set()
      const placed = new Set()
      let unresolved = 0
      let pendingCount = 0
      const marker = (bookId, code, id) => `${bookId}|${code}|${id}`
      // One bucket per mode: the index sorts every bucket below, so a mode
      // added to the mode list must not leave its bucket undefined.
      const emptyGroups = modes => Object.fromEntries(modes.map(mode => [mode, []]))
      const push = (book, code, mode, row, artifact = '') => {
        knownIds.add(row.id)
        if (artifact !== '') {
          const artifactKey = `${book.id}|${code}|${artifact}`
          const artifactGroups = byArtifact.get(artifactKey) ?? emptyGroups(ALL_MODES)
          artifactGroups[mode].push(row)
          byArtifact.set(artifactKey, artifactGroups)
          placed.add(marker(book.id, code, row.id))
          return
        }
        const key = `${book.id}|${code}`
        const groups = byChapter.get(key) ?? emptyGroups(ALL_MODES)
        groups[mode].push(row)
        byChapter.set(key, groups)
        placed.add(marker(book.id, code, row.id))
      }
      for (const id of list.ids) {
        const summary = list.byId[id]
        if (summary === undefined) continue
        if (archivedIds.has(id)) continue
        if (summary.origin === 'subagent') continue
        // A session attached to another workspace cannot authorize this library's files.
        if (typeof summary.cwd === 'string' && summary.cwd !== '' && targetPath !== '' && !sameDirectory(summary.cwd, targetPath)) continue
        const parsed = parseSessionTitle(summary.title)
        if (parsed === null) {
          // Bracket + code but no usable mode is still a near miss the user should see counted.
          if (typeof summary.title === 'string' && /^[\[【].+?[\s\u3000]+c\d{2,3}[\]】]/i.test(summary.title)) unresolved += 1
          continue
        }
        if (parsed.mode === null) {
          unresolved += 1
          continue
        }
        const titled = titleCounts.get(parsed.bookKey) === 1 ? books.find(book => book.title === parsed.bookKey) : undefined
        const book = byId.get(parsed.bookKey) ?? titled
        if (book === undefined || !Array.isArray(book.chapters)) {
          unresolved += 1
          continue
        }
        if (!book.chapters.some(chapter => chapter.code === parsed.code)) {
          unresolved += 1
          continue
        }
        push(book, parsed.code, parsed.mode, {
          id,
          title: typeof summary.title === 'string' ? summary.title : '',
          displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
          bookTitle: book.title,
          chapterTitle: (book.chapters.find(chapter => chapter.code === parsed.code) ?? {}).title ?? '',
          updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          running: summary.running === true,
          pending: false,
          viaLink: false,
        }, parsed.artifact)
        seen.add(id)
      }
      // Explicit placements: a conversation imported into a chapter, or one that
      // belongs to several. Its title is left alone, so it may sit under both its
      // title's chapter and any linked ones — each chapter lists it once.
      for (const [id, entries] of Object.entries(links ?? {})) {
        if (!Array.isArray(entries)) continue
        const summary = list.byId[id]
        if (summary === undefined || archivedIds.has(id) || summary.origin === 'subagent') continue
        for (const entry of entries) {
          if (entry === null || typeof entry !== 'object') continue
          const book = byId.get(entry.bookId)
          if (book === undefined || !Array.isArray(book.chapters)) continue
          const chapter = book.chapters.find(item => item.code === entry.code)
          if (chapter === undefined) continue
          if (!ALL_MODES.includes(entry.mode)) continue
          if (placed.has(marker(book.id, chapter.code, id))) continue
          push(book, chapter.code, entry.mode, {
            id,
            title: typeof summary.title === 'string' ? summary.title : '',
            displayTitle: typeof summary.displayTitle === 'string' ? summary.displayTitle : '',
            bookTitle: book.title,
            chapterTitle: chapter.title ?? '',
            updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
            running: summary.running === true,
            pending: false,
            viaLink: true,
            link: { bookId: book.id, code: chapter.code, mode: entry.mode, artifact: typeof entry.artifact === 'string' ? entry.artifact : '' },
          }, typeof entry.artifact === 'string' ? entry.artifact : '')
          seen.add(id)
        }
      }
      // Created but never sent: shown under its chapter with the intended title,
      // which becomes durable only when the first turn starts.
      for (const [id, entry] of Object.entries(pending ?? {})) {
        if (seen.has(id) || archivedIds.has(id)) continue
        // A pending blank the user already opened is shown by the conversation,
        // not by the workbench; hiding it avoids a row that looks kept. One
        // created in this visit stays visible so New always gives feedback.
        if (!freshIds.has(id) && sessionIsRetained(id)) continue
        const summary = list.byId[id]
        if (summary === undefined || summary.blank !== true) continue
        if (summary.origin === 'subagent') continue
        if (typeof summary.cwd === 'string' && summary.cwd !== '' && targetPath !== '' && !sameDirectory(summary.cwd, targetPath)) continue
        const book = byId.get(entry.bookId)
        if (book === undefined || !Array.isArray(book.chapters)) continue
        const chapter = book.chapters.find(item => item.code === entry.code)
        if (chapter === undefined) continue
        if (!ALL_MODES.includes(entry.mode)) continue
        push(book, entry.code, entry.mode, {
          id,
          title: entry.title,
          displayTitle: entry.title,
          bookTitle: book.title,
          chapterTitle: chapter.title ?? '',
          updatedAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
          running: false,
          pending: true,
        })
        pendingCount += 1
        seen.add(id)
      }
      for (const groups of byChapter.values()) {
        for (const mode of ALL_MODES) groups[mode].sort((left, right) => right.updatedAt - left.updatedAt)
      }
      return { byChapter, byArtifact, knownIds, unresolved, loaded: true, pendingCount }
}

/* --------------------------------------------------------------- helpers -- */

/** The index as plain data, so Maps and Sets are compared entry by entry. */
function describeIndex(index) {
  const groups = map => [...map.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, modes]) => [key, ALL_MODES.map(mode => [mode, Array.isArray(modes[mode]) ? modes[mode] : null])])
  return {
    loaded: index.loaded,
    unresolved: index.unresolved,
    pendingCount: index.pendingCount,
    knownIds: [...index.knownIds].sort(),
    byChapter: groups(index.byChapter),
    byArtifact: groups(index.byArtifact),
  }
}

const INDEX_FIELDS = ['loaded', 'unresolved', 'pendingCount', 'knownIds', 'byChapter', 'byArtifact']

/** The first field of two described indexes that differs ('' when equal). */
function firstDifference(left, right) {
  return INDEX_FIELDS.find(field => !isDeepStrictEqual(left[field], right[field])) ?? ''
}

/** A minimal ready list from `{ id: summary }`. */
function readyList(byId) {
  return { phase: 'ready', ids: Object.keys(byId), byId }
}

/** One catalog row with a title and chapter codes. */
function book(id, chapters, title = id) {
  return { id, title, chapters: chapters.map(code => ({ code, title: `${code} 的标题` })) }
}

/** The one-book fixture the model tests reuse. */
const oneBook = [book('书甲', ['c01', 'c02', 'c03'])]

/** A summary row. */
function summary(title, extra = {}) {
  return { title, displayTitle: `${title} 显示`, updatedAt: 1, cwd: '', ...extra }
}

/** The model with the defaults filled in. */
function modelOf(extra = {}) {
  return sessionRecords({
    list: readyList({}),
    books: [],
    targetPath: '',
    pending: {},
    archivedIds: new Set(),
    freshIds: new Set(),
    links: {},
    products: [],
    isRetained: () => false,
    tierOf: () => '',
    ...extra,
  })
}

/** Records grouped by session id, for field assertions. */
function bySession(records) {
  const map = new Map()
  for (const record of records) {
    const list = map.get(record.sessionId) ?? []
    list.push(record)
    map.set(record.sessionId, list)
  }
  return map
}

/* ---------------------------------------------------------- the fixture -- */

const books = [
  book('书甲', ['c01', 'c02', 'c03']),
  book('书乙', ['c05']),
  book('id-丙', ['c09'], '丙的标题'),
  book('重名甲', ['c03'], '重名'),
  book('重名乙', ['c03'], '重名'),
  { id: '无章', title: '无章' },
]
const targetPath = 'C:\\lib'
const T0 = 1_700_000_000_000
const at = step => T0 + step * 1000

const summaries = {
  's-extract': summary('[书甲 c01] 提取', { updatedAt: at(0) }),
  's-qa': summary('[书甲 c01] 答疑', { updatedAt: at(1) }),
  's-exercise': summary('[书甲 c01] 习题', { updatedAt: at(2) }),
  's-guide': summary('[书甲 c01] 导读', { updatedAt: at(3), cwd: 'c:/LIB/' }),
  's-general': summary('[书甲 c01] 会话', { updatedAt: at(4) }),
  's-tier': summary('[书乙 c05] 答疑·精读（续 2）', { updatedAt: at(5) }),
  's-product': summary('[书甲 c01] 产物甲 · 提取', { updatedAt: at(6) }),
  's-product-qa': summary('[书甲 c01] 产物甲 · 答疑·快答', { updatedAt: at(7) }),
  's-agree': summary('[书甲 c01] 习题', { updatedAt: at(8) }),
  's-linked': summary('[书甲 c01] 提取', { updatedAt: at(9) }),
  's-truncated': summary('[书甲 c02] 一个被截断得很厉害的产品名', { updatedAt: at(10) }),
  's-pending-fresh': summary('新会话', { updatedAt: at(11), blank: true }),
  's-pending-linked': summary('新会话', { updatedAt: at(12), blank: true }),
  's-pending-blank-false': summary('新会话', { updatedAt: at(13), blank: false }),
  's-pending-unknown-book': summary('新会话', { updatedAt: at(14), blank: true }),
  's-pending-unknown-mode': summary('新会话', { updatedAt: at(15), blank: true }),
  's-archived': summary('[书甲 c01] 提取', { updatedAt: at(16) }),
  's-subagent': summary('[书甲 c01] 提取', { updatedAt: at(17), origin: 'subagent' }),
  's-cwd': summary('[书甲 c01] 提取', { updatedAt: at(18), cwd: 'C:\\other' }),
  's-cwd-link': summary('[书甲 c01] 提取', { updatedAt: at(19), cwd: 'C:\\other' }),
  's-book-title': summary('[丙的标题 c09] 提取', { updatedAt: at(20) }),
  's-link-plain': summary('新会话', { updatedAt: at(21) }),
  's-unknown-book': summary('[不存在的书 c01] 提取', { updatedAt: at(22) }),
  's-unknown-chapter': summary('[书甲 c99] 提取', { updatedAt: at(23) }),
  's-unknown-mode': summary('[书甲 c01] 神秘模式', { updatedAt: at(24) }),
  's-near-miss': summary('【书甲 c01】', { updatedAt: at(25) }),
  's-plain': summary('新会话', { updatedAt: at(26) }),
  's-link-unknown-mode': summary('新会话', { updatedAt: at(27) }),
  's-link-unknown-book': summary('新会话', { updatedAt: at(28) }),
  's-nochapters': summary('[无章 c01] 提取', { updatedAt: at(29) }),
  's-dup-title': summary('[重名 c03] 提取', { updatedAt: at(30) }),
}
const list = { phase: 'ready', ids: [...Object.keys(summaries), 's-missing'], byId: summaries }

const links = {
  's-agree': [{ bookId: '书甲', code: 'c01', mode: 'exercise' }],
  's-linked': [{ bookId: '书甲', code: 'c02', mode: 'qa' }],
  's-truncated': [{ bookId: '书甲', code: 'c02', mode: 'extract', artifact: '一个被截断得很厉害的产品名' }],
  's-pending-linked': [{ bookId: '书甲', code: 'c01', mode: 'exercise' }],
  's-cwd-link': [{ bookId: '书甲', code: 'c01', mode: 'extract' }],
  's-link-plain': [{ bookId: '书甲', code: 'c02', mode: 'qa' }],
  's-link-unknown-mode': [{ bookId: '书甲', code: 'c01', mode: 'weird' }],
  's-link-unknown-book': [{ bookId: '不存在的书', code: 'c01', mode: 'qa' }],
  's-archived': [{ bookId: '书甲', code: 'c02', mode: 'qa' }],
  's-subagent': [{ bookId: '书甲', code: 'c02', mode: 'qa' }],
}

const pending = {
  's-pending-fresh': { bookId: '书甲', code: 'c01', mode: 'qa', title: '[书甲 c01] 答疑', createdAt: T0 + 500 },
  's-pending-linked': { bookId: '书甲', code: 'c01', mode: 'exercise', title: '[书甲 c01] 习题', createdAt: T0 + 600 },
  's-pending-blank-false': { bookId: '书甲', code: 'c01', mode: 'qa', title: '[书甲 c01] 答疑', createdAt: T0 + 700 },
  's-pending-unknown-book': { bookId: '不存在的书', code: 'c01', mode: 'qa', title: '[不存在的书 c01] 答疑', createdAt: T0 + 800 },
  's-pending-unknown-mode': { bookId: '书甲', code: 'c01', mode: 'weird', title: '[书甲 c01] 怪模式', createdAt: T0 + 900 },
}
const archivedIds = new Set(['s-archived'])
const freshIds = new Set([...Object.keys(pending), 's-missing'])

/* ------------------------------------------------------------- parity -- */

const legacyIndex = legacyBuildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links)
const sessionIndex = buildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links)
const oldView = describeIndex(legacyIndex)
const newView = describeIndex(sessionIndex)

ok('the adapter reproduces the legacy index exactly (Maps, Sets, counters)', isDeepStrictEqual(oldView, newView),
  firstDifference(oldView, newView))
ok('the legacy counters survive the adapter', sessionIndex.loaded === true && sessionIndex.unresolved === 7 && sessionIndex.pendingCount === 1,
  { loaded: sessionIndex.loaded, unresolved: sessionIndex.unresolved, pendingCount: sessionIndex.pendingCount })
ok('every chapter group carries every mode bucket, even empty ones',
  [...sessionIndex.byChapter.values()].every(groups => ALL_MODES.every(mode => Array.isArray(groups[mode]))))
ok('byArtifact rows are not repeated under the chapter',
  [...sessionIndex.byChapter.values()].every(groups => ALL_MODES.every(mode => groups[mode].every(row => row.id !== 's-product' && row.id !== 's-product-qa'))))

const chapter = sessionIndex.byChapter.get('书甲|c01')
const titleRow = chapter.extract.find(row => row.id === 's-extract')
ok('a title row keeps the legacy shape (no link key)',
  titleRow !== undefined && titleRow.viaLink === false && !Object.prototype.hasOwnProperty.call(titleRow, 'link'), titleRow)
const agreeRow = chapter.exercise.find(row => row.id === 's-agree')
ok('a link that repeats the title does not turn the row into a linked one',
  agreeRow !== undefined && agreeRow.viaLink === false && !Object.prototype.hasOwnProperty.call(agreeRow, 'link'), agreeRow)
const linkedRow = sessionIndex.byChapter.get('书甲|c02').qa.find(row => row.id === 's-linked')
ok('a link to another chapter is a linked row',
  linkedRow !== undefined && linkedRow.viaLink === true
    && isDeepStrictEqual(linkedRow.link, { bookId: '书甲', code: 'c02', mode: 'qa', artifact: '' }), linkedRow)
const pendingRow = chapter.qa.find(row => row.id === 's-pending-fresh')
ok('a pending row keeps the legacy shape (no viaLink, no link)',
  pendingRow !== undefined && pendingRow.pending === true
    && !Object.prototype.hasOwnProperty.call(pendingRow, 'viaLink')
    && !Object.prototype.hasOwnProperty.call(pendingRow, 'link'), pendingRow)

// P3-1b: the adapter also hands out the model's Records untouched, so a new UI
// can read Record fields directly while every legacy field above stays as-is.
const parityModel = sessionRecords({
  list,
  books,
  targetPath,
  pending,
  archivedIds,
  freshIds,
  links,
  isRetained: () => false,
  tierOf: () => '',
})
const identityOf = record => `${record.sessionId}|${record.bookId}|${record.code}|${record.artifact}`
ok('the adapter exposes the model Records additively',
  Array.isArray(sessionIndex.records)
  && sessionIndex.records.length === parityModel.records.length
  && sessionIndex.records.every(record => record !== null && typeof record === 'object'
    && typeof record.placement === 'string' && typeof record.listed === 'boolean')
  && new Set(sessionIndex.records.map(identityOf)).size === new Set(parityModel.records.map(identityOf)).size
  && [...sessionIndex.records].every(record => parityModel.records.some(other => identityOf(other) === identityOf(record))),
  sessionIndex.records.map(identityOf))
ok('the truncated title is counted but still listed through its link',
  sessionIndex.byArtifact.get('书甲|c02|一个被截断得很厉害的产品名')?.extract[0]?.id === 's-truncated')
ok('archived, subagent and foreign-workspace sessions are not listed',
  !sessionIndex.knownIds.has('s-archived') && !sessionIndex.knownIds.has('s-subagent') && !sessionIndex.knownIds.has('s-cwd'))
ok('a foreign-workspace session still lists through its link',
  sessionIndex.knownIds.has('s-cwd-link')
    && chapter.extract.some(row => row.id === 's-cwd-link' && row.viaLink === true))
// P3-1c: provenance is passed only when the workbench has read a chapter's
// products, so a caller that omits it (the old signature) sees no product row.
ok('without provenance the index never produces a product-placed Record',
  sessionIndex.records.every(record => record.placement !== 'product'),
  sessionIndex.records.map(record => record.placement))

const loadingList = { phase: 'loading', ids: [], byId: {} }
const oldLoading = legacyBuildSessionIndex(loadingList, books, targetPath, pending, archivedIds, freshIds, links)
const newLoading = buildSessionIndex(loadingList, books, targetPath, pending, archivedIds, freshIds, links)
ok('a list that is not ready reads as the legacy empty index',
  isDeepStrictEqual(describeIndex(oldLoading), describeIndex(newLoading))
    && newLoading.loaded === false && newLoading.byChapter.size === 0 && newLoading.byArtifact.size === 0
    && newLoading.knownIds.size === 0 && newLoading.pendingCount === 0 && newLoading.unresolved === 0)
const oldNull = legacyBuildSessionIndex(null, books, targetPath, {}, new Set(), new Set(), {})
const newNull = buildSessionIndex(null, books, targetPath, {}, new Set(), new Set(), {})
ok('a missing list reads as the legacy empty index', isDeepStrictEqual(describeIndex(oldNull), describeIndex(newNull))
  && newNull.loaded === false)
ok('a list that is not ready exposes an empty records array',
  Array.isArray(newLoading.records) && newLoading.records.length === 0
  && Array.isArray(newNull.records) && newNull.records.length === 0
  && newLoading.byChapter.size === 0 && newLoading.knownIds.size === 0,
  { loading: newLoading.records, missing: newNull.records })

/* ------------------------------------------------------- the read model -- */

const empty = sessionRecords()
ok('an untouched model is not loaded',
  isDeepStrictEqual(empty, { records: [], loaded: false, unresolved: 0, pendingCount: 0 }), empty)

const titleModel = modelOf({ books: oneBook, list: readyList({ s: summary('[书甲 c01] 提取') }) })
const titleRecord = titleModel.records[0]
ok('a title alone places a chapter Record',
  titleModel.records.length === 1 && titleRecord.placement === 'title' && titleRecord.listed === true, titleRecord)
ok('a title Record does not invent a link',
  titleRecord.viaLink === false && !Object.prototype.hasOwnProperty.call(titleRecord, 'link'), Object.keys(titleRecord))
ok('the frozen Record fields are all present',
  ['sessionId', 'bookId', 'code', 'mode', 'artifact', 'tier', 'title', 'displayTitle', 'updatedAt', 'running',
    'blank', 'bookTitle', 'chapterTitle', 'placement', 'listed', 'pending', 'viaLink']
    .every(key => Object.prototype.hasOwnProperty.call(titleRecord, key)), Object.keys(titleRecord))

const agreeModel = modelOf({
  books: oneBook,
  list: readyList({ s: summary('[书甲 c01] 提取') }),
  links: { s: [{ bookId: '书甲', code: 'c01', mode: 'extract' }] },
})
ok('a link that agrees with the title leaves the title as the placement',
  agreeModel.records.length === 1 && agreeModel.records[0].placement === 'title' && agreeModel.records[0].viaLink === false,
  agreeModel.records)

const conflictModel = modelOf({
  books: oneBook,
  list: readyList({ s: summary('[书甲 c01] 提取') }),
  links: { s: [{ bookId: '书甲', code: 'c01', mode: 'qa' }] },
})
ok('a conflicting mode lets the link win (link > title)',
  conflictModel.records.length === 1 && conflictModel.records[0].mode === 'qa'
    && conflictModel.records[0].placement === 'link' && conflictModel.records[0].viaLink === true,
  conflictModel.records)

const pendingTitle = '[书甲 c01] 答疑·快答'
const pendingModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('新会话', { blank: true }) }),
  pending: { p: { bookId: '书甲', code: 'c01', mode: 'qa', title: pendingTitle, createdAt: 42 } },
  freshIds: new Set(['p']),
})
const pendingRecord = pendingModel.records[0]
ok('a fresh pending blank is a pending Record (with its created time and tier)',
  pendingModel.records.length === 1 && pendingRecord.placement === 'pending' && pendingRecord.pending === true
    && pendingRecord.listed === true && pendingRecord.updatedAt === 42 && pendingRecord.tier === 'quick'
    && pendingModel.pendingCount === 1, pendingRecord)

const retainedModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('新会话', { blank: true }) }),
  pending: { p: { bookId: '书甲', code: 'c01', mode: 'qa', title: pendingTitle, createdAt: 42 } },
  isRetained: () => true,
})
ok('a pending blank the reader already holds stays hidden',
  retainedModel.records.length === 0 && retainedModel.pendingCount === 0, retainedModel.records)

const notBlankModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('新会话', { blank: false }) }),
  pending: { p: { bookId: '书甲', code: 'c01', mode: 'qa', title: pendingTitle, createdAt: 42 } },
  freshIds: new Set(['p']),
})
ok('a pending intent for a non-blank session is ignored',
  notBlankModel.records.length === 0 && notBlankModel.pendingCount === 0, notBlankModel.records)

const multiModel = modelOf({
  books: oneBook,
  list: readyList({ s: summary('[书甲 c01] 提取') }),
  links: { s: [{ bookId: '书甲', code: 'c02', mode: 'qa' }] },
})
const multi = bySession(multiModel.records).get('s')
const multiKeys = new Set(multiModel.records.map(record => `${record.sessionId}|${record.bookId}|${record.code}|${record.artifact}`))
ok('one session on two chapters is two Records with distinct identity keys',
  multi.length === 2 && multiKeys.size === 2 && multi.every(record => record.sessionId === 's')
    && multi.some(record => record.code === 'c01' && record.placement === 'title')
    && multi.some(record => record.code === 'c02' && record.placement === 'link'), multi)

const fillModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('[书甲 c01] 提取') }),
  products: [{ sessionId: 'p', bookId: '书甲', code: 'c01', artifact: '产物乙', title: '[书甲 c01] 产物乙 · 答疑', mode: 'qa', updatedAt: 9 }],
})
ok('provenance fills the product of an existing chapter Record (placement unchanged)',
  fillModel.records.length === 1 && fillModel.records[0].artifact === '产物乙'
    && fillModel.records[0].placement === 'title' && fillModel.records[0].mode === 'extract', fillModel.records[0])

const chapterProductModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('[书甲 c01] 提取') }),
  products: [{ sessionId: 'p', bookId: '书甲', code: 'c01', artifact: '产物乙', title: '[书甲 c01] 提取', mode: 'extract' }],
})
ok('provenance without a product segment in its title never moves a chapter Record',
  chapterProductModel.records.length === 1 && chapterProductModel.records[0].artifact === ''
    && chapterProductModel.records[0].placement === 'title', chapterProductModel.records[0])

const keepProductModel = modelOf({
  books: oneBook,
  list: readyList({ p: summary('[书甲 c01] 产物甲 · 提取') }),
  products: [{ sessionId: 'p', bookId: '书甲', code: 'c01', artifact: '产物乙', title: '[书甲 c01] 产物乙 · 答疑', mode: 'qa' }],
})
ok('provenance does not replace an artifact another source already placed',
  keepProductModel.records.length === 1 && keepProductModel.records[0].artifact === '产物甲', keepProductModel.records[0])

const provenanceTable = modelOf({
  books: oneBook,
  products: [{ sessionId: 'gone', bookId: '书甲', code: 'c02', artifact: '产物丙', title: '[书甲 c02] 产物丙 · 导读', mode: 'guide', updatedAt: 77 }],
})
const provenanceRecord = provenanceTable.records[0]
ok('provenance alone makes an unlisted product Record (P3-1c)',
  provenanceTable.records.length === 1 && provenanceRecord.placement === 'product' && provenanceRecord.listed === false
    && provenanceRecord.bookId === '书甲' && provenanceRecord.code === 'c02' && provenanceRecord.artifact === '产物丙'
    && provenanceRecord.mode === 'guide' && provenanceRecord.updatedAt === 77, provenanceRecord)

const provenanceNoSegment = modelOf({
  books: oneBook,
  products: [{ sessionId: 'gone', bookId: '书甲', code: 'c01', artifact: '', title: '新会话', mode: 'extract' }],
})
ok('a provenance-only row with no product segment still records its chapter, unlisted',
  provenanceNoSegment.records.length === 1 && provenanceNoSegment.records[0].placement === 'product'
    && provenanceNoSegment.records[0].artifact === '' && provenanceNoSegment.records[0].mode === 'extract'
    && provenanceNoSegment.records[0].listed === false,
  provenanceNoSegment.records[0])

const archivedProvenance = modelOf({
  books: oneBook,
  list: readyList({ gone: summary('新会话', { updatedAt: 5 }) }),
  archivedIds: new Set(['gone']),
  products: [{ sessionId: 'gone', bookId: '书甲', code: 'c02', artifact: '产物丙', title: '[书甲 c02] 产物丙 · 导读', mode: 'guide' }],
})
// P3-1c makes this unconditional: archive is no longer the reason it is hidden.
ok('an archived provenance-only Record still exists, but is not listed',
  archivedProvenance.records.length === 1 && archivedProvenance.records[0].placement === 'product'
    && archivedProvenance.records[0].listed === false, archivedProvenance.records)

const hiddenProvenance = modelOf({
  books: oneBook,
  targetPath: 'C:\\lib',
  list: readyList({
    sub: summary('新会话', { origin: 'subagent' }),
    cwd: summary('新会话', { cwd: 'C:\\other' }),
  }),
  products: [
    { sessionId: 'sub', bookId: '书甲', code: 'c01', artifact: '产物甲', title: '[书甲 c01] 产物甲 · 答疑', mode: 'qa' },
    { sessionId: 'cwd', bookId: '书甲', code: 'c02', artifact: '产物乙', title: '[书甲 c02] 产物乙 · 提取', mode: 'extract' },
  ],
})
ok('subagent and foreign-workspace provenance-only Records are not listed either',
  hiddenProvenance.records.length === 2 && hiddenProvenance.records.every(record => record.listed === false),
  hiddenProvenance.records)

// P3-1c: `productProvenance` is the only bridge from the artifacts state to
// the rows above — ready chapters only, sourced products only. A product row is
// either the flat legacy row the artifacts route sends today
// (`sessionId` / `title` / `mode`) or a `ProductRecord` whose fields sit under
// `source`; the chapter comes from the row when it says one and from the map
// key otherwise.
const provenanceRows = productProvenance({
  '书甲|c01': {
    phase: 'ready',
    products: {
      产物乙: {
        stem: '产物乙',
        book: '书甲',
        code: 'c01',
        title: '[书甲 c01] 产物乙 · 答疑',
        updatedAt: 9,
        source: { sessionId: 's1', mode: 'qa' },
      },
      无来源: { stem: '无来源', book: '书甲', code: 'c01', title: '', updatedAt: 8, source: { sessionId: '', mode: '' } },
      坏记录: null,
    },
  },
  '书甲|c02': {
    phase: 'loading',
    products: { 载入中: { stem: '载入中', title: '', source: { sessionId: 's2', mode: 'qa' } } },
  },
  // The shape the route actually sends today (readProducts in the Host store).
  '书甲|c03': {
    phase: 'ready',
    products: {
      产物戊: { sessionId: 's4', title: '[书甲 c03] 产物戊 · 提取', mode: 'extract', createdAt: 1, updatedAt: 6 },
    },
  },
  '书甲|c04': { phase: 'error', products: {}, error: 'boom' },
  坏条目: null,
  坏产物: { phase: 'ready', products: 'nope' },
  '书乙|c05': {
    phase: 'ready',
    products: {
      产物丁: { stem: '产物丁', book: '', code: '', title: '', updatedAt: 5, source: { sessionId: 's3', mode: 'guide' } },
    },
  },
})
ok('productProvenance flattens a ready chapter into provenance rows',
  provenanceRows.length === 3 && isDeepStrictEqual(provenanceRows[0], {
    sessionId: 's1', bookId: '书甲', code: 'c01', artifact: '产物乙',
    title: '[书甲 c01] 产物乙 · 答疑', mode: 'qa', updatedAt: 9,
  }), provenanceRows)
ok('productProvenance reads the flat legacy row the artifacts route sends',
  isDeepStrictEqual(provenanceRows[1], {
    sessionId: 's4', bookId: '书甲', code: 'c03', artifact: '产物戊',
    title: '[书甲 c03] 产物戊 · 提取', mode: 'extract', updatedAt: 6,
  }), provenanceRows[1])
ok('productProvenance skips loading/error chapters, bad records and sourceless products',
  !provenanceRows.some(row => row.sessionId === 's2' || row.artifact === '无来源' || row.artifact === '载入中')
    && productProvenance(null).length === 0 && productProvenance({}).length === 0, provenanceRows)
ok('productProvenance takes a missing book/code from the artifacts key',
  provenanceRows.length === 3 && provenanceRows[2].sessionId === 's3'
    && provenanceRows[2].bookId === '书乙' && provenanceRows[2].code === 'c05'
    && provenanceRows[2].artifact === '产物丁' && provenanceRows[2].mode === 'guide'
    && provenanceRows[2].updatedAt === 5, provenanceRows[2])

// P3-1c: the workbench hands the adapter the rows `productProvenance` flattens
// out of the artifacts state. Provenance may fill the product of a Record the
// title already placed; the row must then group by product, not by chapter,
// and the session must stay known. This one uses the flat row the route sends
// today, so it covers the real data path end to end.
const fillIndex = buildSessionIndex(
  readyList({ p: summary('[书甲 c01] 提取') }),
  oneBook,
  '',
  {},
  new Set(),
  new Set(),
  {},
  productProvenance({
    '书甲|c01': {
      phase: 'ready',
      products: {
        产物乙: { sessionId: 'p', title: '[书甲 c01] 产物乙 · 答疑', mode: 'qa', createdAt: 1, updatedAt: 9 },
      },
    },
  }),
)
ok('provenance fills the artifact of an existing title row and groups it by product',
  fillIndex.byArtifact.get('书甲|c01|产物乙')?.extract[0]?.id === 'p'
    && (fillIndex.byChapter.get('书甲|c01')?.extract ?? []).every(row => row.id !== 'p')
    && fillIndex.knownIds.has('p')
    && fillIndex.records.some(record => record.sessionId === 'p' && record.placement === 'title'
      && record.artifact === '产物乙' && record.listed === true),
  { byArtifact: [...fillIndex.byArtifact.keys()], knownIds: [...fillIndex.knownIds], records: fillIndex.records })

// P3-1c: a session known only from provenance exists as a Record (the source is
// gone evidence) but never becomes a list row and never counts as known. This
// one feeds a `ProductRecord` (nested `source`), the shape the artifacts route
// will send once it reads `readProductRecords`.
const orphanIndex = buildSessionIndex(
  readyList({}),
  oneBook,
  '',
  {},
  new Set(),
  new Set(),
  {},
  productProvenance({
    '书甲|c02': {
      phase: 'ready',
      products: {
        产物丙: {
          stem: '产物丙',
          book: '书甲',
          code: 'c02',
          title: '[书甲 c02] 产物丙 · 导读',
          updatedAt: 77,
          source: { sessionId: 'gone', mode: 'guide' },
        },
      },
    },
  }),
)
ok('a provenance-only session creates no list row and no known id',
  orphanIndex.records.length === 1 && orphanIndex.records[0].placement === 'product'
    && orphanIndex.records[0].listed === false && orphanIndex.records[0].sessionId === 'gone'
    && orphanIndex.byChapter.size === 0 && orphanIndex.byArtifact.size === 0
    && orphanIndex.knownIds.size === 0 && !orphanIndex.knownIds.has('gone'), orphanIndex.records)

const noStealModel = modelOf({
  books: [book('书甲', ['c01']), book('书乙', ['c05'])],
  list: readyList({ p: summary('[书甲 c01] 提取') }),
  products: [{ sessionId: 'p', bookId: '书乙', code: 'c05', artifact: '产物丁', title: '[书乙 c05] 产物丁 · 导读', mode: 'guide' }],
})
const noSteal = bySession(noStealModel.records).get('p')
ok('provenance never rewrites the book/code of an existing Record',
  noSteal.length === 2 && noSteal.some(record => record.bookId === '书甲' && record.code === 'c01' && record.artifact === '')
    && noSteal.some(record => record.bookId === '书乙' && record.code === 'c05' && record.placement === 'product'), noSteal)

const tierModel = modelOf({
  books: oneBook,
  list: readyList({
    a: summary('[书甲 c01] 答疑·快答'),
    b: summary('[书甲 c01] 答疑·长文'),
    c: summary('[书甲 c01] 答疑'),
    d: summary('[书甲 c01] 提取'),
  }),
  tierOf: id => (id === 'a' ? 'close' : id === 'b' ? 'bogus' : id === 'd' ? 'quick' : ''),
})
const tiers = bySession(tierModel.records)
ok('a stored tier wins over the title word', tiers.get('a')[0].tier === 'close', tiers.get('a')[0].tier)
ok('an invalid stored tier falls back to the title word', tiers.get('b')[0].tier === 'long', tiers.get('b')[0].tier)
ok('a Q&A Record with no tier word has no tier', tiers.get('c')[0].tier === '', tiers.get('c')[0].tier)
ok('a non-Q&A Record never carries a tier', tiers.get('d')[0].tier === '', tiers.get('d')[0].tier)

const hiddenModel = modelOf({
  books: oneBook,
  targetPath: 'C:\\lib',
  list: readyList({
    a: summary('[书甲 c01] 提取'),
    b: summary('[书甲 c01] 提取', { origin: 'subagent' }),
    c: summary('[书甲 c01] 提取', { cwd: 'C:\\other' }),
  }),
  archivedIds: new Set(['a']),
})
ok('archived, subagent and foreign-workspace Records still exist but are not listed',
  hiddenModel.records.length === 3 && hiddenModel.records.every(record => record.listed === false)
    && hiddenModel.unresolved === 0, hiddenModel.records.map(record => [record.sessionId, record.listed]))

const asymModel = modelOf({
  books: oneBook,
  targetPath: 'C:\\lib',
  list: readyList({ c: summary('[书甲 c01] 提取', { cwd: 'C:\\other' }) }),
  links: { c: [{ bookId: '书甲', code: 'c01', mode: 'extract' }] },
})
ok('a link lists a foreign-workspace session (the legacy asymmetry)',
  asymModel.records.length === 1 && asymModel.records[0].listed === true
    && asymModel.records[0].placement === 'link' && asymModel.records[0].viaLink === true, asymModel.records)

const cwdMatchModel = modelOf({
  books: oneBook,
  targetPath: 'C:\\lib',
  list: readyList({ m: summary('[书甲 c01] 提取', { cwd: 'c:/LIB/' }) }),
})
ok('the title branch compares directories loosely (case and separators)',
  cwdMatchModel.records.length === 1 && cwdMatchModel.records[0].listed === true, cwdMatchModel.records)

const unresolvedModel = modelOf({
  books: oneBook,
  list: readyList({
    near: summary('[书甲 c01]'),
    mode: summary('[书甲 c01] 神秘模式'),
    unknownBook: summary('[不存在的书 c01] 提取'),
    unknownChapter: summary('[书甲 c99] 提取'),
    plain: summary('新会话'),
  }),
})
ok('unresolved counts one per unusable title, exactly like the legacy index',
  unresolvedModel.unresolved === 4 && unresolvedModel.records.length === 0, unresolvedModel)

const excludedUnresolved = modelOf({
  books: oneBook,
  list: readyList({ x: summary('[书甲 c99] 提取') }),
  archivedIds: new Set(['x']),
})
ok('a hidden session is never counted as unresolved',
  excludedUnresolved.records.length === 0 && excludedUnresolved.unresolved === 0, excludedUnresolved)

ok('index.js still re-exports the moved sameDirectory for use-workbench',
  exportedSameDirectory('D:\\a\\', 'd:/A') === true && exportedSameDirectory('D:\\a', 'D:\\b') === false)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
