/**
 * Host-side companion illustration service.
 *
 *   node test/math-figure-service.test.mjs
 *
 * Uses a temp library and a fake workbench context / model stream; no network,
 * real user library, or browser is touched.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ILLUSTRATION_EXTENSION,
  createIllustrationRouteHandler,
  createIllustrationService,
  parseIllustrationJson,
} from '../packages/math-figure/src/illustration-service.js'
import { ILLUSTRATION_SCHEMA_VERSION } from '../packages/math-figure/src/illustration/index.js'
import {
  figurePaths,
  illustrationDir,
  isFigureId,
  listFigures,
  readFigure,
} from '../packages/math-figure/src/illustration-store.js'

let passed = 0
function ok(name, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`PASS  ${name}`)
    return
  }
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
  process.exitCode = 1
  throw new Error(`check failed: ${name}`)
}

function argumentDoc(overrides = {}) {
  return {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'argument',
    id: 'arg-test',
    title: '已知推出结论',
    scope: { level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1' },
    target: 'goal',
    statements: [
      { id: 'given', kind: 'given', label: '已知条件 A' },
      { id: 'goal', kind: 'goal', label: '目标结论 B' },
    ],
    steps: [
      { id: 'step-1', kind: 'infer', premises: ['given'], conclusion: 'goal', rule: '由已知直接推出' },
    ],
    layout: { rankdir: 'TB' },
    ...overrides,
  }
}

function mindmapDoc(overrides = {}) {
  return {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'mindmap',
    id: 'map-test',
    title: '本章思维导图',
    scope: { level: 'chapter', book: 'book-a', chapter: 'c01' },
    root: 'root',
    nodes: [
      { id: 'root', parent: null, kind: 'chapter', label: '第一章' },
      { id: 'sec-1', parent: 'root', kind: 'section', label: '第一节' },
      { id: 'thm-1', parent: 'sec-1', kind: 'theorem', label: '直接推出' },
    ],
    ...overrides,
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/**
 * A fake `llm.stream` that hands out one queued reply per call.
 * @param {Array<string|Error>} replies - text or thrown errors in call order.
 */
function createFakeLlm(replies) {
  const calls = []
  return {
    calls,
    async resolveModelInfo() {
      return { inputModalities: ['text'], reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
    },
    async *stream(options) {
      calls.push(options)
      const reply = replies[calls.length - 1]
      if (reply === undefined) throw new Error('fake llm has no reply for this call')
      if (reply instanceof Error) throw reply
      const text = typeof reply === 'function' ? reply(options) : reply
      const middle = Math.floor(text.length / 2)
      if (middle > 0) yield { type: 'text-delta', text: text.slice(0, middle) }
      if (middle < text.length) yield { type: 'text-delta', text: text.slice(middle) }
      yield { type: 'finish', reason: { kind: 'completed' } }
    },
  }
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    raw: Buffer.from(''),
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers = {}) {
      this.statusCode = status
      Object.assign(this.headers, headers)
    },
    end(chunk) {
      this.raw = chunk === undefined ? Buffer.from('') : Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      this.writableEnded = true
    },
  }
}

/**
 * @param {object} service - createIllustrationService result.
 * @param {{method?: string, path: string, query?: object, body?: unknown, remoteAddress?: string, headers?: object, rejectWith?: number}} request
 */
async function call(service, request) {
  const method = request.method ?? 'GET'
  const query = request.query === undefined ? '' : `?${new URLSearchParams(request.query).toString()}`
  const bodyText = request.body === undefined
    ? ''
    : typeof request.body === 'string' ? request.body : JSON.stringify(request.body)
  const headers = { host: '127.0.0.1:59721', ...(request.headers ?? {}) }
  const fakeRequest = {
    method,
    url: `http://127.0.0.1:59721${request.path}${query}`,
    headers,
    socket: { remoteAddress: request.remoteAddress ?? '127.0.0.1' },
    ...(request.rejectWith === undefined ? {} : { rejectWith: request.rejectWith }),
  }
  if (method === 'POST') {
    fakeRequest[Symbol.asyncIterator] = async function* chunks() {
      if (bodyText !== '') yield Buffer.from(bodyText)
    }
  }
  const response = makeResponse()
  await service.handle(fakeRequest, response)
  const text = response.raw.toString('utf8')
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // HTML and plain-text responses are expected on the UI fallback.
  }
  return { status: response.statusCode, headers: response.headers, text, json }
}

const work = await mkdtemp(join(tmpdir(), 'math-figure-service-'))
const libraryDir = join(work, 'library')
const packagesDir = join(work, 'packages')
await mkdir(libraryDir, { recursive: true })
await mkdir(packagesDir, { recursive: true })

const library = { id: 'lib-test', name: '测试书库', libraryDir }
const contexts = {
  'book-a|c01': {
    ok: true,
    library,
    book: { id: 'book-a', title: '线性代数' },
    chapter: { code: 'c01', title: '第一章' },
    notebook: {
      format: 1,
      cards: [
        {
          id: 'card-thm-1.1',
          address: 'thm-1.1',
          kind: 'theorem',
          title: '定理 1.1',
          page: 2,
          blocks: [
            {
              id: 'blk-1',
              type: 'guide-card',
              title: '直接推出',
              text: '目标卡片独有文本_ZETA：已知 A，推出 B。',
              fields: { name: '直接推出', condition: 'A', conclusion: 'B' },
            },
            { id: 'blk-2', type: 'figure', title: '旧图', text: '![旧图](old.svg)' },
          ],
        },
        {
          id: 'card-def-1.2',
          address: 'def-1.2',
          kind: 'definition',
          title: '定义 1.2',
          blocks: [
            { id: 'blk-3', type: 'guide-gap', text: '另一张卡片独有文本_OMEGA。' },
          ],
        },
      ],
    },
    source: { format: 1, book: 'book-a', code: 'c01', sections: [], theorems: [], proofs: [], figures: [], tables: [] },
  },
  'book-a|c02': {
    ok: true,
    library,
    book: { id: 'book-a', title: '线性代数' },
    chapter: { code: 'c02', title: '空章' },
    notebook: { format: 1, cards: [] },
    source: { format: 1, book: 'book-a', code: 'c02', sections: [], theorems: [], proofs: [], figures: [], tables: [] },
  },
}

const desk = {
  async chapterContext(book, code) {
    const wanted = `${book}|${String(code).toLowerCase()}`
    return contexts[wanted] ?? { ok: false, code: 'unknown-chapter', message: `书库里没有 ${book} ${code}` }
  },
}

let llm = createFakeLlm([])
let selection = { provider: 'fake', model: 'fake-model' }
const connection = {
  requestRejection(request) {
    return request.rejectWith
  },
}
const ctx = {
  get(name) {
    if (name === 'pdfdesk') return desk
    if (name === 'llm') return llm
    if (name === 'agentDefaultModel') return { currentSelection: () => selection }
    if (name === 'connection') return connection
    return undefined
  },
}

const service = createIllustrationService(ctx, { packagesDir })

try {
  /* ---- descriptor, parsing and pure helper contracts ---- */
  ok('extension id is math-figure', ILLUSTRATION_EXTENSION.id === 'math-figure')
  ok('the logic note action is exact',
    JSON.stringify(ILLUSTRATION_EXTENSION.noteActions) === JSON.stringify([
      { action: 'ext-math-figure-logic', label: '逻辑图', title: '生成逻辑图', icon: 'logic' },
    ]))
  ok('the mindmap page action is exact',
    JSON.stringify(ILLUSTRATION_EXTENSION.pageActions) === JSON.stringify([
      { action: 'ext-math-figure-mindmap', label: '本章思维导图', title: '生成本章思维导图' },
    ]))
  const fencedParse = parseIllustrationJson(`先说明一下。\n\`\`\`json\n${JSON.stringify(argumentDoc())}\n\`\`\`\n后面还有客套话。`)
  ok('parser extracts a fenced JSON object surrounded by prose', fencedParse.ok === true && fencedParse.doc.kind === 'argument')
  const braceParse = parseIllustrationJson(`结果如下：{"kind":"mindmap","title":"含 } 的标题"} 谢谢。`)
  ok('parser finds a balanced object with braces in strings', braceParse.ok === true && braceParse.doc.title === '含 } 的标题')
  ok('parser rejects non-object JSON', parseIllustrationJson('[1,2,3]').ok === false)

  /* ---- path safety and empty listing ---- */
  ok('store path is the exact chapter illustrations folder',
    illustrationDir(library, 'book-a', 'c01').replaceAll('\\', '/').endsWith('/.pdfdesk/illustrations/book-a/c01'))
  ok('store rejects traversal in book, code and id',
    illustrationDir(library, '../bad', 'c01') === ''
    && illustrationDir(library, 'book-a', '..') === ''
    && figurePaths(library, 'book-a', 'c01', '../escape') === null
    && figurePaths(library, 'book-a', '../bad', 'ok') === null)
  ok('figure ids are short schema-shaped strings', isFigureId('fig-0123456789abcdef') && !isFigureId('../evil') && !isFigureId('a'.repeat(33)))
  ok('store exposes the no-library-safe empty list', (await listFigures(libraryDir, 'book-a', 'c01')).length === 0)

  await mkdir(packagesDir, { recursive: true })
  const missingUi = await call(service, { path: '/math-figure/ui' })
  ok('missing ui.html is a plain 404', missingUi.status === 404 && missingUi.text.includes('ui.html'))
  await writeFile(join(packagesDir, 'ui.html'), '<!doctype html><h1>第一版</h1>', 'utf8')
  const firstUi = await call(service, { path: '/math-figure/ui' })
  ok('ui is served as HTML with no-store', firstUi.status === 200
    && firstUi.headers['content-type'] === 'text/html; charset=utf-8'
    && firstUi.headers['cache-control'] === 'no-store' && firstUi.text.includes('第一版'))
  await writeFile(join(packagesDir, 'ui.html'), '<!doctype html><h1>第二版</h1>', 'utf8')
  const secondUi = await call(service, { path: '/math-figure/ui' })
  ok('ui.html is read at request time', secondUi.text.includes('第二版'))

  const health = await call(service, { path: '/math-figure/health' })
  ok('health returns ok and a version with no-store',
    health.status === 200 && health.json?.ok === true && typeof health.json.version === 'string'
    && health.json.version !== '' && health.headers['cache-control'] === 'no-store')

  const empty = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('figures lists an empty chapter as items:[]', empty.status === 200 && empty.json?.ok === true
    && Array.isArray(empty.json.items) && empty.json.items.length === 0)
  ok('the gallery payload also carries targets from notebook.cards and trashCount 0',
    JSON.stringify(empty.json.targets) === JSON.stringify([
      { address: 'thm-1.1', title: '定理 1.1', page: 2, kind: 'theorem' },
      { address: 'def-1.2', title: '定义 1.2', page: 0, kind: 'definition' },
    ]) && empty.json.trashCount === 0, empty.json)

  /* ---- save / list / read / re-render / confirm / delete ---- */
  const newDoc = argumentDoc()
  delete newDoc.id
  const saved = await call(service, {
    method: 'POST',
    path: '/math-figure/save',
    body: { book: 'book-a', code: 'c01', doc: newDoc },
  })
  ok('save creates a stable fig- id', saved.status === 200 && saved.json?.ok === true
    && /^fig-[0-9a-f]{16}$/u.test(saved.json.figure.id) && saved.json.figure.doc.id === saved.json.figure.id,
  saved.json)
  const first = saved.json.figure
  const firstPaths = figurePaths(libraryDir, 'book-a', 'c01', first.id)
  const firstJsonText = await readFile(firstPaths.json, 'utf8')
  const firstJson = JSON.parse(firstJsonText)
  const firstSvg = await readFile(firstPaths.svg, 'utf8')
  ok('save writes one JSON and one SVG with the expected schema',
    firstJson.format === 1 && firstJson.id === first.id && firstJson.doc.title === '已知推出结论'
    && firstJson.book === 'book-a' && firstJson.code === 'c01' && firstJson.svg === undefined
    && firstSvg.trimStart().startsWith('<svg') && first.status === 'draft'
    && first.width > 0 && first.height > 0 && first.doc.id === first.id)
  ok('stored title/meta matches the validated document', first.kind === 'argument'
    && first.title === '已知推出结论' && first.address === 'thm-1.1')

  const stored = await readFigure(libraryDir, 'book-a', 'c01', first.id)
  ok('store readFigure returns the document and SVG', stored !== null
    && stored.id === first.id && stored.svg === firstSvg && stored.doc.title === first.title)
  const listed = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('list shows one metadata row without doc or svg',
    listed.json?.items?.length === 1 && listed.json.items[0].id === first.id
    && listed.json.items[0].doc === undefined && listed.json.items[0].svg === undefined
    && Array.isArray(listed.json.items[0].usedIn) && listed.json.items[0].usedIn.length === 0)
  const got = await call(service, {
    path: '/math-figure/figure', query: { book: 'book-a', code: 'c01', id: first.id },
  })
  ok('GET figure returns the full {id,kind,title,status,address,book,code,doc,svg,width,height,createdAt,updatedAt} shape',
    got.status === 200 && got.json?.ok === true
    && ['id', 'kind', 'title', 'status', 'address', 'book', 'code', 'doc', 'svg', 'width', 'height', 'createdAt', 'updatedAt']
      .every(key => Object.prototype.hasOwnProperty.call(got.json.figure, key))
    && got.json.figure.svg === firstSvg && got.json.figure.doc.title === first.title)

  const changedDoc = clone(first.doc)
  changedDoc.title = '改过的标题'
  changedDoc.statements[0].label = '重写后的已知条件'
  const updated = await call(service, {
    method: 'POST',
    path: '/math-figure/save',
    body: { book: 'book-a', code: 'c01', doc: changedDoc, status: 'confirmed' },
  })
  const updatedSvg = await readFile(firstPaths.svg, 'utf8')
  ok('saving an existing id re-renders in place and keeps createdAt',
    updated.status === 200 && updated.json.figure.id === first.id
    && updated.json.figure.createdAt === first.createdAt
    && updated.json.figure.updatedAt >= first.updatedAt
    && updated.json.figure.status === 'confirmed'
    && updated.json.figure.title === '改过的标题'
    && updatedSvg !== firstSvg && updatedSvg.includes('重写后的已知条件'), updated.json)

  await new Promise(resolve => setTimeout(resolve, 12))
  const savedMap = await call(service, {
    method: 'POST',
    path: '/math-figure/save',
    body: { book: 'book-a', code: 'c01', doc: mindmapDoc(), status: 'draft' },
  })
  ok('mindmap save works', savedMap.status === 200 && savedMap.json.figure.id === 'map-test'
    && savedMap.json.figure.kind === 'mindmap' && savedMap.json.figure.address === '')
  const ordered = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('list is newest first', ordered.json?.items?.length === 2 && ordered.json.items[0].id === 'map-test')

  const mapFiles = figurePaths(libraryDir, 'book-a', 'c01', 'map-test')
  const removed = await call(service, {
    method: 'POST', path: '/math-figure/delete', body: { book: 'book-a', code: 'c01', id: 'map-test' },
  })
  const mapJsonExists = await stat(mapFiles.json).then(() => true, () => false)
  const mapSvgExists = await stat(mapFiles.svg).then(() => true, () => false)
  ok('delete removes JSON and SVG', removed.status === 200 && removed.json?.ok === true
    && !mapJsonExists && !mapSvgExists)
  const missingDelete = await call(service, {
    method: 'POST', path: '/math-figure/delete', body: { book: 'book-a', code: 'c01', id: 'map-test' },
  })
  ok('deleting a missing valid figure still answers ok', missingDelete.status === 200 && missingDelete.json?.ok === true)

  /* ---- invalid documents never write or leave temp junk ---- */
  const dir = illustrationDir(library, 'book-a', 'c01')
  const beforeInvalid = (await readdir(dir)).sort()
  const invalid = clone(first.doc)
  invalid.statements = []
  const refused = await call(service, {
    method: 'POST', path: '/math-figure/save', body: { book: 'book-a', code: 'c01', doc: invalid },
  })
  const afterInvalid = (await readdir(dir)).sort()
  ok('invalid save is rejected without touching or adding files',
    refused.status === 400 && refused.json?.ok === false && refused.json.error.code === 'invalid-document'
    && JSON.stringify(afterInvalid) === JSON.stringify(beforeInvalid)
    && !afterInvalid.some(name => name.endsWith('.tmp')), refused.json)
  const traversalSave = await call(service, {
    method: 'POST', path: '/math-figure/save',
    body: { book: 'book-a', code: 'c01', doc: { ...first.doc, id: '../../evil' } },
  })
  ok('a traversal id is refused before any write', traversalSave.status === 400
    && traversalSave.json?.error?.code === 'invalid-document'
    && !(await stat(join(work, 'evil.json')).then(() => true, () => false)))

  /* ---- generation ---- */
  const oneBefore = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  const generatedDoc = argumentDoc({ id: 'model-must-not-keep-this', title: '模型生成的图' })
  const fencedReply = `这是结果：\n\`\`\`json\n${JSON.stringify(generatedDoc, null, 2)}\n\`\`\`\n希望有用。`
  llm = createFakeLlm([fencedReply])
  const generated = await call(service, {
    method: 'POST',
    path: '/math-figure/generate',
    // The legacy synchronous contract stays available via mode:'sync'; the
    // default 202 background-job contract is covered by the workbench-jobs test.
    body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', mode: 'sync' },
  })
  ok('generate parses fenced JSON and stores a draft', generated.status === 200 && generated.json?.ok === true
    && generated.json.figure.status === 'draft' && generated.json.figure.kind === 'argument'
    && generated.json.figure.title === '模型生成的图'
    && /^fig-[0-9a-f]{16}$/u.test(generated.json.figure.id)
    && generated.json.figure.doc.id === generated.json.figure.id, generated.json)
  const call1 = llm.calls[0]
  const prompt1 = call1?.messages?.[0]?.content?.[0]?.text ?? ''
  ok('generate calls llm.stream directly with selection, temperature and capped effort',
    llm.calls.length === 1 && call1.provider === 'fake' && call1.model === 'fake-model'
    && call1.temperature === 0.2 && call1.reasoningEffort === 'high'
    && typeof call1.sessionId === 'string' && call1.sessionId.startsWith('session-math-figure-'))
  ok('target-card prompt is tight and includes the renderer guide',
    prompt1.includes('目标卡片独有文本_ZETA') && prompt1.includes('直接推出')
    && !prompt1.includes('另一张卡片独有文本_OMEGA')
    && prompt1.includes('statements') && prompt1.includes('dsh.illustration/1')
    && prompt1.includes('"address":"thm-1.1"'))
  ok('the prompt encourages KaTeX labels and no longer forbids LaTeX/KaTeX',
    prompt1.includes('KaTeX') && prompt1.includes('$…$') && prompt1.includes('$$…$$')
    && prompt1.includes('花括号') && prompt1.includes('trust:false') && prompt1.includes('\\href')
    && prompt1.includes('title 用纯文本')
    && !prompt1.includes('不要写 LaTeX') && !prompt1.includes('纯 Unicode 文字')
    && !prompt1.includes('不使用 KaTeX'), prompt1.slice(0, 240))
  const afterOne = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('generate adds one row', afterOne.json.items.length === oneBefore.json.items.length + 1)

  /* ---- one validation retry ---- */
  const retryGood = argumentDoc({ id: 'ignored-id', title: '重试后成功' })
  retryGood.statements[1].label = '重试后的目标结论'
  llm = createFakeLlm(['{"schema":"bad"}', JSON.stringify(retryGood)])
  const retried = await call(service, {
    method: 'POST', path: '/math-figure/generate',
    body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', mode: 'sync' },
  })
  const prompt2 = llm.calls[1]?.messages?.[0]?.content?.[0]?.text ?? ''
  ok('one validation failure retries once with the error described in the prompt',
    retried.status === 200 && llm.calls.length === 2
    && prompt2.includes('上一次输出未通过校验') && prompt2.includes('statements')
    && retried.json.figure.title === '重试后成功'
    && retried.json.figure.doc.statements[1].label === '重试后的目标结论', retried.json)

  /* ---- failures leave no junk ---- */
  llm = createFakeLlm([])
  const emptyGen = await call(service, {
    method: 'POST', path: '/math-figure/generate',
    body: { book: 'book-a', code: 'c02', kind: 'argument', address: 'thm-1.1', mode: 'sync' },
  })
  ok('empty card with no instruction is refused without calling the model',
    emptyGen.status === 400 && emptyGen.json?.error?.code === 'no-input' && llm.calls.length === 0)
  const beforeFail = (await readdir(dir)).sort()
  const beforeFailList = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  llm = createFakeLlm(['{"schema":"bad"}', 'not json at all'])
  const doubleBad = await call(service, {
    method: 'POST', path: '/math-figure/generate',
    body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', mode: 'sync' },
  })
  const afterFail = (await readdir(dir)).sort()
  const afterFailList = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('two invalid outputs fail cleanly after exactly two calls and store nothing',
    doubleBad.status === 422 && doubleBad.json?.ok === false && doubleBad.json.error.code === 'invalid-document'
    && llm.calls.length === 2
    && JSON.stringify(afterFail) === JSON.stringify(beforeFail)
    && afterFailList.json.items.length === beforeFailList.json.items.length, doubleBad.json)

  const instructionDoc = argumentDoc({
    title: '仅凭说明生成',
    scope: { level: 'card', book: 'book-a', chapter: 'c02', address: 'thm-1.1' },
  })
  llm = createFakeLlm([JSON.stringify(instructionDoc)])
  const fromInstruction = await call(service, {
    method: 'POST', path: '/math-figure/generate',
    body: { book: 'book-a', code: 'c02', kind: 'argument', address: 'thm-1.1', instruction: '依据下面的说明画一张论证图。', mode: 'sync' },
  })
  const instructionPrompt = llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? ''
  ok('empty notebook cards can fall back to the supplied instruction',
    fromInstruction.status === 200 && fromInstruction.json?.figure?.title === '仅凭说明生成'
    && instructionPrompt.includes('依据下面的说明画一张论证图。'), fromInstruction.json)

  /* ---- revision keeps id and receives the current document ---- */
  const prior = generated.json.figure
  const revisedDoc = clone(prior.doc)
  revisedDoc.id = 'model-changed-the-id'
  revisedDoc.statements[1].label = '修改后的目标结论'
  llm = createFakeLlm([`前缀文字 ${JSON.stringify(revisedDoc)} 后缀文字`])
  const revised = await call(service, {
    method: 'POST', path: '/math-figure/generate',
    body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '请让结论更直接', current: prior.id, mode: 'sync' },
  })
  const revisionPrompt = llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? ''
  ok('revision preserves the prior id even if the model changes it',
    revised.status === 200 && revised.json.figure.id === prior.id
    && revised.json.figure.doc.id === prior.id
    && revised.json.figure.doc.statements[1].label === '修改后的目标结论'
    && revised.json.figure.createdAt === prior.createdAt
    && revised.json.figure.updatedAt >= prior.updatedAt, revised.json)
  ok('revision prompt includes the prior document and the instruction',
    revisionPrompt.includes('这是修改任务') && revisionPrompt.includes(prior.doc.title)
    && revisionPrompt.includes('请让结论更直接'))
  const afterRevision = await call(service, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
  ok('revision overwrites the same figure instead of adding a second row',
    afterRevision.json.items.length === afterFailList.json.items.length)

  /* ---- trust fence, origin, methods and body limits ---- */
  const nonLocal = await call(service, { path: '/math-figure/health', remoteAddress: '192.168.1.8' })
  ok('non-loopback reads are forbidden', nonLocal.status === 403 && nonLocal.json?.error?.code === 'forbidden')
  const rejected = await call(service, { path: '/math-figure/health', rejectWith: 401 })
  ok('connection.requestRejection runs before routing', rejected.status === 401 && rejected.text === '')
  const crossOrigin = await call(service, {
    method: 'POST', path: '/math-figure/delete',
    headers: { origin: 'https://evil.example' },
    body: { book: 'book-a', code: 'c01', id: prior.id },
  })
  const stillThere = await readFigure(libraryDir, 'book-a', 'c01', prior.id)
  ok('cross-origin POST is refused without deleting', crossOrigin.status === 403
    && crossOrigin.json?.error?.code === 'cross-origin' && stillThere !== null)
  const sameOrigin = await call(service, {
    method: 'POST', path: '/math-figure/delete',
    headers: { origin: 'http://127.0.0.1:59721' },
    body: { book: 'book-a', code: 'c01', id: 'not-present' },
  })
  ok('matching-origin POST is allowed', sameOrigin.status === 200 && sameOrigin.json?.ok === true)
  const wrongMethod = await call(service, { method: 'POST', path: '/math-figure/health', body: {} })
  ok('wrong method is a JSON 405', wrongMethod.status === 405
    && wrongMethod.json?.error?.code === 'method-not-allowed')
  const tooBig = await call(service, {
    method: 'POST', path: '/math-figure/save', body: `{"pad":"${'x'.repeat(600 * 1024)}"}`,
  })
  ok('oversize body is refused with a JSON 413', tooBig.status === 413
    && tooBig.json?.error?.code === 'too-large')
  const noLibrary = await call(service, { path: '/math-figure/figures', query: { book: 'nope', code: 'c01' } })
  ok('unknown chapter is a clean 404', noLibrary.status === 404 && noLibrary.json?.error?.code === 'unknown-chapter')
  const missingFigure = await call(service, {
    path: '/math-figure/figure', query: { book: 'book-a', code: 'c01', id: 'fig-0000000000000000' },
  })
  ok('missing valid figure is a clean 404', missingFigure.status === 404
    && missingFigure.json?.error?.code === 'figure-not-found')

  const directHandler = createIllustrationRouteHandler(ctx, { packagesDir })
  const handlerHealth = makeResponse()
  await directHandler({
    method: 'GET',
    url: 'http://127.0.0.1:59721/math-figure/health',
    headers: { host: '127.0.0.1:59721' },
    socket: { remoteAddress: '127.0.0.1' },
  }, handlerHealth)
  ok('createIllustrationRouteHandler returns a working prefix handler',
    handlerHealth.statusCode === 200 && JSON.parse(handlerHealth.raw.toString('utf8')).ok === true)
  const directService = createIllustrationService({ desk, packagesDir })
  ok('createIllustrationService also accepts a plain deps object',
    Array.isArray(await directService.listFigures('book-a', 'c01'))
    && (await directService.listFigures('book-a', 'c01')).length >= 1)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${passed} checks`)
console.log('math-figure service ok')
