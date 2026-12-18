/**
 * Page-identity bookmarks across the original book and its split chapter.
 *
 *   node test/page-bookmarks.test.mjs
 *
 * Pure Node, temporary library, fake fingerprints (no PDF rendering).
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  applyChapterBookmarkList, canonicalPageKeys, fingerprintSequenceKeys, readSharedPageBookmarks,
  sharedBookmarksFile, visibleChapterBookmarks, writeSharedPageBookmarks,
} from '../src/host/page-bookmarks.js'
import { createBookmarkRoutes } from '../src/host/routes/bookmarks.js'
import { readBookmarks, writeBookmarks } from '../src/host/stores/bookmarks.js'
import { fail, sendJson } from '../src/host/http.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)
ok('page keys add an occurrence number so identical blank/template pages do not alias',
  fingerprintSequenceKeys([A, B, A, A]).join(',') === `${A}:0,${B}:0,${A}:1,${A}:2`)
ok('a child occurrence is counted in the canonical parent sequence, not restarted at its first page',
  canonicalPageKeys([B, A], [C, A, B, A], 3).join(',') === `${B}:0,${A}:1`)
const mismatch = canonicalPageKeys([A], [B, B], 2)
ok('a parent/local fingerprint mismatch receives a private non-shareable key', mismatch[0].includes(':unmapped:'))
ok('without a manifest the local sequence is canonical', canonicalPageKeys([A, A], null).join(',') === `${A}:0,${A}:1`)

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-page-bookmarks-'))
try {
  /* ------------------------------------------------------ pure store rules -- */
  const book = 'series'
  const keys = [`${A}:0`, `${B}:0`]
  const local = [
    { id: 'b-local', title: '旧书签', page: 1, createdAt: 1 },
    { id: 'b-deleted', title: '已删除', page: 2, createdAt: 2 },
  ]
  const shared = {
    format: 1,
    book,
    bookmarks: [
      { id: 'b-local', title: '共享中改名', key: keys[0], createdAt: 1, updatedAt: 5 },
      { id: 'b-other-copy', title: '另一副本书签', key: keys[1], createdAt: 3, updatedAt: 3 },
      { id: 'b-not-this-chapter', title: '别的页', key: `${C}:0`, createdAt: 4, updatedAt: 4 },
    ],
    tombstones: [{ id: 'b-deleted', deletedAt: 6 }],
  }
  const visible = visibleChapterBookmarks(local, shared, keys)
  ok('visible list unions legacy and shared rows for this chapter, de-duplicates ids, and filters tombstones/other pages',
    visible.length === 2 && visible[0].id === 'b-local' && visible[0].title === '共享中改名'
    && visible[1].id === 'b-other-copy' && visible[1].page === 2
    && !visible.some(row => row.id === 'b-deleted' || row.id === 'b-not-this-chapter'), visible)

  const next = applyChapterBookmarkList({
    book, local, shared, localKeys: keys, submitted: [
      { id: 'b-local', title: '新名字', page: 1, createdAt: 1 },
      { id: 'b-new', title: '新增', page: 2, createdAt: 9 },
    ], now: 100,
  })
  ok('saving promotes legacy rows with this chapter key, adds new rows, and tombstones missing visible shared rows',
    next.record.bookmarks.some(row => row.id === 'b-local' && row.title === '新名字' && row.key === keys[0])
    && next.record.bookmarks.some(row => row.id === 'b-new' && row.key === keys[1])
    && !next.record.bookmarks.some(row => row.id === 'b-other-copy')
    && next.record.tombstones.some(row => row.id === 'b-other-copy' && row.deletedAt === 100)
    && next.record.bookmarks.some(row => row.id === 'b-not-this-chapter'), next.record)
  ok('the returned visible list is expressed in local page numbers',
    next.bookmarks.map(row => `${row.id}@${row.page}`).join(',') === 'b-local@1,b-new@2', next.bookmarks)
  const stale = applyChapterBookmarkList({
    book, local, shared: next.record, localKeys: keys,
    submitted: [{ id: 'b-deleted', title: '复活尝试', page: 2, createdAt: 2 }, { id: 'b-local', title: '新名字', page: 1, createdAt: 1 }],
    now: 200,
  })
  ok('a stale legacy id cannot be resurrected past its tombstone',
    !stale.record.bookmarks.some(row => row.id === 'b-deleted')
    && !stale.bookmarks.some(row => row.id === 'b-deleted')
    && stale.record.tombstones.some(row => row.id === 'b-deleted'), stale)

  /* --------------------------------------------------- persistent store io -- */
  const sharedPath = sharedBookmarksFile(work, book)
  await writeSharedPageBookmarks(work, next.record)
  const readBack = await readSharedPageBookmarks(work, book)
  ok('shared bookmarks round-trip atomically under the existing per-book bookmark folder',
    sharedPath.endsWith('_shared.json') && readBack.bookmarks.length === next.record.bookmarks.length
    && readBack.tombstones.some(row => row.id === 'b-other-copy'), { sharedPath, readBack })
  await writeFile(sharedPath, '{broken', 'utf8')
  const broken = await readSharedPageBookmarks(work, book)
  ok('a damaged shared file reads empty without breaking legacy bookmarks', broken.bookmarks.length === 0 && broken.tombstones.length === 0)

  /* ----------------------------------------------------- route integration -- */
  const libraryDir = join(work, 'lib')
  const manifestDir = join(libraryDir, '分片', book)
  await mkdir(manifestDir, { recursive: true })
  const parent = join(libraryDir, '整本', 'series.pdf')
  const child = join(manifestDir, 'series_c02_p2-3.pdf')
  await mkdir(join(libraryDir, '整本'), { recursive: true })
  await writeFile(parent, '%PDF parent')
  await writeFile(child, '%PDF child')
  await writeFile(join(manifestDir, '拆分清单.json'), JSON.stringify({
    input: parent, page_count: 3,
    parts: [
      { code: 'c01', from: 1, to: 1, path: join(manifestDir, 'series_c01_p1.pdf') },
      { code: 'c02', from: 2, to: 3, path: child },
    ],
  }), 'utf8')
  const sourceOf = { c01: parent, c02: child }
  const fps = new Map([[parent, [A, B, A]], [child, [B, A]]])
  const vault = { fingerprints: async source => fps.get(source) ?? [] }
  const library = { id: 'lib', libraryDir }
  const catalog = {
    books: [{
      id: book, dir: book, title: 'Series', chapters: [
        { code: 'c01', title: '一', file: 'series_c01_p1', from: 1, to: 1 },
        { code: 'c02', title: '二', file: 'series_c02_p2-3', from: 2, to: 3 },
      ],
    }],
  }
  let nextBody = null
  const context = {
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const code = url.searchParams.get('code')
      if (!sourceOf[code]) return { ok: false, status: 404, code: 'unknown-chapter', message: 'unknown chapter' }
      return { ok: true, book: catalog.books[0], chapter: catalog.books[0].chapters.find(item => item.code === code) }
    },
    catalog: async () => catalog,
    mutationBody: async () => nextBody,
    chapterPdf: async (lib, id, code) => sourceOf[code] ?? null,
    options: { ocrVault: vault },
    fail, sendJson,
  }
  const handler = createBookmarkRoutes(context)[0].handler
  function response() {
    return {
      statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
      writeHead(status, headers) { this.statusCode = status; this.headers = headers },
      end(body) { this.json = body === undefined ? undefined : JSON.parse(body); this.writableEnded = true },
    }
  }
  async function call(method, code, bookmarks) {
    const url = new URL(`http://localhost/pdfdesk/bookmarks?book=${book}&code=${code}`)
    if (method === 'PUT') nextBody = { book, code, bookmarks }
    const res = response()
    await handler({ method, headers: {} }, res, url)
    return { status: res.statusCode, json: res.json }
  }

  const addedParent = await call('PUT', 'c01', [
    { id: 'b-page1', title: '首个 A 页', page: 1, createdAt: 10 },
    { id: 'b-page3', title: '第二个 A 页', page: 3, createdAt: 11 },
  ])
  ok('PUT on the parent promotes its two same-fingerprint pages under distinct occurrence keys',
    addedParent.status === 200 && addedParent.json.bookmarks.length === 2, addedParent)
  const childBefore = await call('GET', 'c02')
  ok('the child shows only the bookmark for the matching occurrence, at its local page 2',
    childBefore.json.bookmarks.length === 1 && childBefore.json.bookmarks[0].id === 'b-page3'
    && childBefore.json.bookmarks[0].page === 2, childBefore.json)
  const childSave = await call('PUT', 'c02', [
    { id: 'b-page3', title: '第二个 A 页', page: 2, createdAt: 11 },
    { id: 'b-child', title: '子章 B 页', page: 1, createdAt: 12 },
  ])
  const parentAfter = await call('GET', 'c01')
  ok('a child save keeps the parent-only occurrence and adds its own page in the parent view',
    childSave.json.bookmarks.length === 2 && parentAfter.json.bookmarks.length === 3
    && parentAfter.json.bookmarks.find(row => row.id === 'b-child')?.page === 2
    && parentAfter.json.bookmarks.find(row => row.id === 'b-page1')?.page === 1, parentAfter.json)
  const removeParent = await call('PUT', 'c01', [
    { id: 'b-page3', title: '第二个 A 页', page: 3, createdAt: 11 },
    { id: 'b-child', title: '子章 B 页', page: 2, createdAt: 12 },
  ])
  ok('deleting in the parent removes it from shared active rows and records a tombstone',
    !removeParent.json.bookmarks.some(row => row.id === 'b-page1')
    && (await readSharedPageBookmarks(libraryDir, book)).tombstones.some(row => row.id === 'b-page1')
    && !(await readSharedPageBookmarks(libraryDir, book)).bookmarks.some(row => row.id === 'b-page1'), removeParent.json)

  // Legacy file is read-only input: deletion exists only as a shared tombstone.
  await writeBookmarks(libraryDir, book, 'c01', { bookmarks: [
    { id: 'b-legacy', title: '旧文件书签', page: 1, createdAt: 1 },
  ] })
  const mergedLegacy = await call('GET', 'c01')
  ok('an existing legacy bookmark is visible alongside shared rows without rewriting its file',
    mergedLegacy.json.bookmarks.some(row => row.id === 'b-legacy')
    && (await readBookmarks(libraryDir, book, 'c01')).bookmarks.some(row => row.id === 'b-legacy'), mergedLegacy.json)
  const removedLegacy = await call('PUT', 'c01', mergedLegacy.json.bookmarks.filter(row => row.id !== 'b-legacy'))
  ok('deleting a legacy bookmark tombstones it while the old chapter file still physically contains it',
    !removedLegacy.json.bookmarks.some(row => row.id === 'b-legacy')
    && (await readBookmarks(libraryDir, book, 'c01')).bookmarks.some(row => row.id === 'b-legacy'), removedLegacy.json)
  const staleLegacy = await call('PUT', 'c01', [
    ...removedLegacy.json.bookmarks,
    { id: 'b-legacy', title: '旧文件书签', page: 1, createdAt: 1 },
  ])
  ok('submitting a deleted legacy id again cannot resurrect it from the old file',
    !staleLegacy.json.bookmarks.some(row => row.id === 'b-legacy'), staleLegacy.json)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
