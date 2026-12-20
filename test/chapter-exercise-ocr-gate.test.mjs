/**
 * The chapter-exercise page must honour the same OCR quality gate as notes:
 * a stored index from an incomplete OCR run is not shown as the whole chapter.
 *
 *   node test/chapter-exercise-ocr-gate.test.mjs
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { ocrPaths } from '../src/host/ocr.js'
import { mutationBody as realMutationBody } from '../src/host/routes/context.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
  }
}

function fakeResponse() {
  const response = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) { response.statusCode = status; response.headers = headers },
    end(body) {
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.raw = body
      response.writableEnded = true
      response.bytes = Buffer.isBuffer(body) ? body : Buffer.from(text, 'utf8')
      response.text = text
    },
  }
  return response
}

async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

const BOOK = 'book1'
const CODE = 'c01'
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-chapter-exercise-ocr-gate-'))
try {
  const libraryDir = join(work, 'lib')
  const dataDir = join(work, 'data')
  const library = { id: 'lib', name: '测试库', libraryDir }
  const catalog = {
    books: [{ id: BOOK, dir: BOOK, title: '一本书', chapters: [{ code: CODE, title: '第一章', from: 1, to: 3 }] }],
  }
  const ocr = ocrPaths(libraryDir, BOOK, CODE)
  await put(ocr.markdown, [
    '## 第 1 页', '', '## 1.1 第一节', '', '定义 1.1 足够长的正文。', '',
    '## 第 2 页', '', '（本页无文本）', '',
    '## 第 3 页', '', '### 习题一', '', '1. 第一题。', '',
  ].join('\n'))
  await put(ocr.json, JSON.stringify({
    version: 1,
    pdf: { size: 10, mtimeMs: 20, pages: 3 },
    quality: { text: 'ocr', coverage: 0.82, needsReview: [2] },
    pages: [
      { n: 1, text: '## 1.1 第一节\n定义 1.1 足够长的正文。', finish: 'stop' },
      { n: 2, text: '', finish: 'stop' },
      { n: 3, text: '### 习题一\n1. 第一题。', finish: 'stop' },
    ],
  }))
  let ocrRunning = false
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: { ocr: { status: () => ({ state: ocrRunning ? 'running' : 'idle' }) } },
    catalog: async () => catalog,
    activeLibrary: async () => library,
    mutationBody: realMutationBody,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      return match.ok ? match : { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
  }
  const route = createNoteRoutes(context).find(item => item.path === '/pdfdesk/chapter-exercises')
  const get = async query => {
    const response = fakeResponse()
    await route.handler({ method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, new URL(`http://127.0.0.1${route.path}${query}`))
    return response
  }

  const blocked = await get(`?book=${BOOK}&code=${CODE}`)
  ok('flagged OCR returns the chapter exercise HTML notice, not a stale exercise index',
    blocked.statusCode === 200 && blocked.text.includes('OCR 不完整，本章习题尚未完整读取')
    && blocked.text.includes('第 2 页') && blocked.text.includes('data-cx-reocr')
    && blocked.text.includes('data-pages="2"') && !blocked.text.includes('data-textbook-section='),
    { status: blocked.statusCode, title: blocked.text.includes('OCR 不完整，本章习题尚未完整读取') })
  ok('the notice uses the dark theme when requested',
    (await get(`?book=${BOOK}&code=${CODE}&theme=dark`)).text.includes('<html lang="zh" data-theme="dark">'))
  ocrRunning = true
  const busy = await get(`?book=${BOOK}&code=${CODE}`)
  ok('a running OCR job renders the re-recognise button disabled',
    busy.text.includes('data-cx-reocr') && busy.text.includes('data-cx-reocr-busy="true"')
    && busy.text.includes('aria-busy="true"') && /data-cx-reocr[^>]*disabled/u.test(busy.text),
    busy.text.slice(busy.text.indexOf('data-cx-reocr') - 100, busy.text.indexOf('data-cx-reocr') + 250))
  ok('the home script handles re-OCR, refresh-bank and the empty-state action without galaxy pages',
    busy.text.includes("action: 're-ocr'") && busy.text.includes("pdfdesk:refresh-bank")
    && busy.text.includes('[data-cx-open-note-prep]') && busy.text.includes('window.location.reload()'))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`CHAPTER EXERCISE OCR GATE FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter exercise ocr gate ok')
