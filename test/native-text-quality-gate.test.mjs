/**
 * A native PDF text layer whose font map yields control-character mojibake is
 * damaged, not a usable chapter source. Notes/tasks refuse it as `no-ocr` and
 * the chapter-exercise route shows an actionable prompt instead of falling
 * through to a stale index or a silent empty atlas.
 *
 *   node test/native-text-quality-gate.test.mjs
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { chapterTextPath, textLayerDamagedOf, textQualityOf } from '../src/host/chapter-text.js'
import { readNotePreviewSource } from '../src/host/note-task.js'
import { mutationBody as realMutationBody } from '../src/host/routes/context.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { resolveChapter } from '../src/host/artifacts.js'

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
    statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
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

const BOOK = '概率论习题集'
const CODE = 'c07'
const CORRUPT = [
  '## 第 1 页', '',
  '1ÔÙ', 'VÇ4•½n', '4•½n\x0f\x1bïÄ3VÇØ¥Ók-‡\x1b/ , ÙSN²~´†‘ÅCþS\x0f\x1bÜ©',
  'Úk\'\x1bÂñ5Ÿ, •)fŒê½Æ, rŒê½ÆÚ¥%4•½n\x1f. dŒê½ÆŒ±í',
].join('\n')

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-native-text-gate-'))
try {
  const libraryDir = join(work, 'lib')
  const dataDir = join(work, 'data')
  const library = { id: 'lib', name: '测试库', libraryDir }
  const catalog = {
    books: [{ id: BOOK, dir: BOOK, title: BOOK, chapters: [{ code: CODE, title: '未命名', from: 1, to: 1 }] }],
  }
  await put(chapterTextPath(libraryDir, BOOK, CODE), CORRUPT)
  await put(`${chapterTextPath(libraryDir, BOOK, CODE)}.meta.json`, JSON.stringify({
    size: 10, mtimeMs: 20, chars: 100, pageCount: 1, quality: 'ok',
  }))
  ok('the corrupted native text is below the readability gate despite old meta quality ok',
    textQualityOf(CORRUPT, 1) === 'low' && textLayerDamagedOf(CORRUPT) === true)

  const preview = await readNotePreviewSource({ library, book: BOOK, code: CODE, chapterPdf: async () => '' })
  ok('the notes/task chooser refuses a damaged native layer as no-ocr with a concrete reason, not a scan guess',
    preview.ok === false && preview.code === 'no-ocr' && preview.status === 409
    && preview.message.includes('原生文字层已损坏') && !preview.message.includes('这是扫描章'), preview)

  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: { ocr: { status: () => ({ state: 'idle' }) } },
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
  const blocked = await get(`?book=${encodeURIComponent(BOOK)}&code=${CODE}`)
  ok('the chapter-exercise page shows a native-text-damaged prompt with a preparation action',
    blocked.statusCode === 200
    && blocked.text.includes('原生文字层已损坏，本章习题暂时无法提取')
    && blocked.text.includes('不是没有习题')
    && blocked.text.includes('data-cx-open-note-prep')
    && blocked.text.includes('准备笔记：建立前缀与 OCR'), blocked.text.slice(0, 1200))
  ok('the prompt replaces the empty/stale exercise views and does not offer a galaxy',
    !blocked.text.includes('本章暂无习题') && !blocked.text.includes('data-textbook-section=')
    && blocked.text.includes('<button type="button" class="cx-open-note-prep" data-cx-open-note-prep>准备笔记：建立前缀与 OCR</button>'), blocked.text.slice(0, 1600))
  ok('the native-text prompt follows the requested dark theme and its footer names the reason',
    (await get(`?book=${encodeURIComponent(BOOK)}&code=${CODE}&theme=dark`)).text.includes('<html lang="zh" data-theme="dark">')
    && blocked.text.includes('原生文字层异常') && blocked.text.includes('完成 OCR 后本页自动重建')
    && !blocked.text.includes('点击星系进入分节星图'), blocked.text.slice(-1200))

  // A genuinely blank scan (no native text body) still gets a generic OCR
  // prompt, not the damaged-layer diagnosis.
  await put(chapterTextPath(libraryDir, BOOK, CODE), '## 第 1 页\n\n（本页无文本，可能是扫描页）')
  const scan = await get(`?book=${encodeURIComponent(BOOK)}&code=${CODE}`)
  ok('a blank scan without OCR is also blocked, without falsely claiming damaged native text',
    scan.statusCode === 200 && scan.text.includes('OCR 不完整，本章习题尚未完整读取')
    && scan.text.includes('data-cx-open-note-prep') && !scan.text.includes('原生文字层已损坏'), scan.text.slice(0, 900))
  ok('the blank scan prompt footer is truthful too',
    scan.text.includes('OCR 待补全') && !scan.text.includes('点击星系进入分节星图'))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('native text quality gate ok')
