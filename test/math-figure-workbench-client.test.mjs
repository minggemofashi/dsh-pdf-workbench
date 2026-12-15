/**
 * Workbench client behavior and the overlay bridge (no browser needed).
 *
 *   node test/math-figure-workbench-client.test.mjs
 *
 * The real inline script from packages/math-figure/ui.html runs in a `vm`
 * against a minimal fake DOM / clock / fetch layer. This pins the behaviors
 * that a static source check cannot: opening never generates, clicking does,
 * closing only hides, reopening/reloading re-attaches to the same job without
 * paying twice, polling finishes into the gallery, and failures are retryable.
 * The real packages/math-figure/client.js bridge runs against a second tiny
 * fake DOM to pin "close hides only; reopen reuses one iframe".
 */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import vm from 'node:vm'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const uiHtml = await readFile(join(REPO, 'packages', 'math-figure', 'ui.html'), 'utf8')
const bridgeSource = await readFile(join(REPO, 'packages', 'math-figure', 'client.js'), 'utf8')
const inlineScript = /<script>([\s\S]*?)<\/script>/u.exec(uiHtml)[1]

let passed = 0
let failed = 0
function ok(name, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`PASS  ${name}`)
    return true
  }
  failed += 1
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
  return false
}

/* ------------------------------------------------------------------ fake DOM -- */

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase()
    this.isFragment = this.tagName === '#FRAGMENT'
    this.children = []
    this.parentNode = null
    this._text = ''
    this._classes = new Set()
    this._attributes = new Map()
    this._listeners = new Map()
    this.style = {}
    this.dataset = {}
    this.hidden = false
    this.disabled = false
    this.value = ''
    this.title = ''
    this.open = false
    this.type = ''
    this._innerHTML = ''
    this._svgNode = null
    const self = this
    this.classList = {
      add(...names) { for (const name of names) self._classes.add(String(name)) },
      remove(...names) { for (const name of names) self._classes.delete(String(name)) },
      contains(name) { return self._classes.has(String(name)) },
    }
  }
  get id() { return this._attributes.get('id') || '' }
  set id(value) { this._attributes.set('id', String(value)) }
  get className() { return [...this._classes].join(' ') }
  set className(value) { this._classes = new Set(String(value || '').split(/\s+/).filter(Boolean)) }
  get textContent() {
    if (this.children.length === 0) return this._text
    return this._text + this.children.map(child => child.textContent).join('')
  }
  set textContent(value) {
    this._text = value === null || value === undefined ? '' : String(value)
    for (const child of this.children) child.parentNode = null
    this.children = []
  }
  get innerHTML() { return this._innerHTML }
  set innerHTML(value) {
    this._innerHTML = value === null || value === undefined ? '' : String(value)
    this._text = ''
    this.children = []
    if (/<svg[\s>]/iu.test(this._innerHTML)) {
      const node = new FakeElement('svg')
      node.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      this._svgNode = node
      this.children.push(node)
    } else {
      this._svgNode = null
    }
  }
  appendChild(child) {
    if (child === null || child === undefined) return child
    if (child.isFragment) {
      for (const grand of child.children.slice()) this.appendChild(grand)
      child.children = []
      return child
    }
    if (child.parentNode && typeof child.parentNode.removeChild === 'function') child.parentNode.removeChild(child)
    child.parentNode = this
    this.children.push(child)
    return child
  }
  removeChild(child) {
    this.children = this.children.filter(item => item !== child)
    if (child) child.parentNode = null
    return child
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null
    this.children = []
    this._text = ''
    for (const node of nodes) this.appendChild(node)
  }
  setAttribute(name, value) { this._attributes.set(String(name), String(value)) }
  getAttribute(name) { return this._attributes.has(String(name)) ? this._attributes.get(String(name)) : null }
  hasAttribute(name) { return this._attributes.has(String(name)) }
  addEventListener(type, fn) {
    const list = this._listeners.get(type) || []
    list.push(fn)
    this._listeners.set(type, list)
  }
  removeEventListener(type, fn) {
    this._listeners.set(type, (this._listeners.get(type) || []).filter(item => item !== fn))
  }
  dispatch(type, event = {}) {
    const evt = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...event }
    for (const fn of [...(this._listeners.get(type) || [])]) fn(evt)
    return evt
  }
  click() { return this.dispatch('click', {}) }
  focus() {}
  closest(selector) {
    const match = /^([a-zA-Z][\w-]*)?(?:\.([\w-]+))?$/u.exec(String(selector))
    if (!match) return null
    const wantedTag = match[1] ? match[1].toUpperCase() : ''
    const wantedClass = match[2] || ''
    let node = this
    while (node) {
      if (node.isFragment) return null
      const tagOk = wantedTag === '' || node.tagName === wantedTag
      const classOk = wantedClass === '' || node.classList.contains(wantedClass)
      if (tagOk && classOk) return node
      node = node.parentNode
    }
    return null
  }
  querySelector(selector) {
    if (selector === 'svg' && this._svgNode) return this._svgNode
    for (const child of this.children) {
      if (typeof child.querySelector !== 'function') continue
      const found = child.querySelector(selector)
      if (found) return found
    }
    return null
  }
  remove() {
    if (this.parentNode && typeof this.parentNode.removeChild === 'function') this.parentNode.removeChild(this)
  }
}

function createFakeDocument(html) {
  const tagById = new Map()
  for (const match of html.matchAll(/<([a-zA-Z][\w-]*)[^>]*\bid="([^"]+)"/gu)) tagById.set(match[2], match[1])
  const elements = new Map()
  for (const [id, tag] of tagById) {
    const el = new FakeElement(tag)
    el.id = id
    elements.set(id, el)
  }
  const document = {
    body: new FakeElement('body'),
    getElementById(id) { return elements.get(id) || null },
    createElement(tag) { return new FakeElement(tag) },
    createDocumentFragment() {
      const fragment = new FakeElement('#fragment')
      fragment.isFragment = true
      return fragment
    },
  }
  return { document, elements }
}

function createClock() {
  let now = 1_000_000
  let nextId = 1
  const timers = new Map()
  const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise(resolve => setImmediate(resolve)) }
  return {
    get now() { return now },
    pending() { return timers.size },
    setTimeout(fn, delay = 0) {
      const id = nextId
      nextId += 1
      timers.set(id, { id, fn, due: now + Math.max(0, Number(delay) || 0), interval: null })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    setInterval(fn, delay = 0) {
      const id = nextId
      nextId += 1
      const step = Math.max(1, Number(delay) || 1)
      timers.set(id, { id, fn, due: now + step, interval: step })
      return id
    },
    clearInterval(id) { timers.delete(id) },
    async advance(ms) {
      const target = now + ms
      await flush()
      for (let guard = 0; guard < 500; guard += 1) {
        let due = null
        for (const timer of timers.values()) {
          if (timer.due > target) continue
          if (due === null || timer.due < due.due || (timer.due === due.due && timer.id < due.id)) due = timer
        }
        if (due === null) break
        now = due.due
        if (due.interval !== null) due.due = now + due.interval
        else timers.delete(due.id)
        due.fn()
        await flush()
      }
      now = target
      await flush()
    },
  }
}

function createFetch(router) {
  const requests = []
  const fetchImpl = async (path, init = {}) => {
    let body
    if (init.body !== undefined) {
      try { body = JSON.parse(init.body) } catch { body = init.body }
    }
    const request = {
      path: String(path),
      method: String(init.method || 'GET').toUpperCase(),
      body,
      headers: init.headers || {},
      signal: init.signal,
    }
    requests.push(request)
    const result = await router(request)
    if (result === undefined || result === null) throw new Error(`unexpected fetch: ${request.method} ${request.path}`)
    if (result.reject) throw new TypeError(result.reject)
    const status = Number(result.status ?? 200)
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() { return result.body },
    }
  }
  return { fetchImpl, requests }
}

const DOM_IDS = [...uiHtml.matchAll(/\bid="([^"]+)"/gu)].map(match => match[1])

/** Boot the real ui.html inline script with fake DOM, timers and fetch. */
function bootWorkbench(router) {
  const { document, elements } = createFakeDocument(uiHtml)
  const clock = createClock()
  const fetch = createFetch(router)
  const parentMessages = []
  const windowListeners = new Map()
  const fakeParent = { postMessage(data, targetOrigin) { parentMessages.push({ data, targetOrigin }) } }
  const window = {
    parent: fakeParent,
    location: { origin: 'http://127.0.0.1:59721' },
    addEventListener(type, fn) {
      const list = windowListeners.get(type) || []
      list.push(fn)
      windowListeners.set(type, list)
    },
    removeEventListener(type, fn) {
      windowListeners.set(type, (windowListeners.get(type) || []).filter(item => item !== fn))
    },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  }
  const sandbox = {
    window,
    document,
    fetch: fetch.fetchImpl,
    URLSearchParams,
    AbortController,
    console,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setImmediate,
  }
  vm.createContext(sandbox)
  vm.runInContext(inlineScript, sandbox, { filename: 'math-figure-ui-inline.js' })
  const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise(resolve => setImmediate(resolve)) }
  const el = id => elements.get(id)
  const sendMessage = async data => {
    for (const fn of [...(windowListeners.get('message') || [])]) fn({ source: fakeParent, data })
    await settle()
  }
  const open = payload => sendMessage({ type: 'pdfdesk-ext:open', payload })
  const parentClose = () => sendMessage({ type: 'pdfdesk-ext:close' })
  const click = async id => { el(id).dispatch('click', {}); await settle() }
  const submit = async id => { el(id).dispatch('submit', {}); await settle() }
  const advance = async ms => { await clock.advance(ms); await settle() }
  const galleryRows = () => el('galleryList').children.filter(child => child.tagName === 'BUTTON')
  const rowText = row => row.textContent
  const signalsAborted = () => fetch.requests.filter(request => request.signal && request.signal.aborted).length
  const calls = (method, pathname) => fetch.requests.filter(request => {
    const url = new URL(request.path, 'http://localhost')
    return request.method === method && url.pathname === pathname
  })
  return {
    elements, el, window, clock, fetch, requests: fetch.requests, parentMessages, sendMessage,
    open, parentClose, click, submit, advance, settle, galleryRows, rowText, signalsAborted, calls,
  }
}

/* --------------------------------------------------------------- fixtures -- */

const SCHEMA = 'dsh.illustration/1'
function argumentDoc(overrides = {}) {
  return {
    schema: SCHEMA,
    kind: 'argument',
    id: 'arg-test',
    title: '已知推出结论',
    scope: { level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1' },
    target: 'goal',
    statements: [
      { id: 'given', kind: 'given', label: '已知条件 A' },
      { id: 'goal', kind: 'goal', label: '目标结论 B' },
    ],
    steps: [{ id: 'step-1', kind: 'infer', premises: ['given'], conclusion: 'goal', rule: '由已知直接推出' }],
    layout: { rankdir: 'TB' },
    ...overrides,
  }
}
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#fff"/><text x="4" y="20">A → B</text></svg>'
function draftFigure(id, title = '已知推出结论') {
  const now = 1_700_000_000_000
  return {
    id,
    kind: 'argument',
    title,
    status: 'draft',
    address: 'thm-1.1',
    book: 'book-a',
    code: 'c01',
    doc: argumentDoc({ id, title }),
    svg: SVG,
    width: 120,
    height: 80,
    createdAt: now,
    updatedAt: now,
  }
}
function placeholderMeta(id, status = 'generating', extra = {}) {
  const now = 1_700_000_000_000
  return {
    id,
    kind: 'argument',
    title: '',
    status,
    address: 'thm-1.1',
    book: 'book-a',
    code: 'c01',
    width: 0,
    height: 0,
    createdAt: now,
    updatedAt: now,
    ...extra,
  }
}
function figureMeta(figure) {
  const { doc, svg, ...meta } = figure
  return meta
}
const CARD_PAYLOAD = {
  action: 'ext-math-figure-logic',
  bookId: 'book-a',
  code: 'c01',
  address: 'thm-1.1',
  text: '逻辑图',
}
const MINDMAP_PAYLOAD = {
  action: 'ext-math-figure-mindmap',
  bookId: 'book-a',
  code: 'c01',
  address: '',
  text: '本章思维导图',
}
const JOB_ID = 'fig-0123456789abcdef'
function acceptedJob(overrides = {}) {
  const now = 1_700_000_000_000
  return {
    id: JOB_ID,
    jobId: JOB_ID,
    figureId: JOB_ID,
    state: 'generating',
    mode: 'new',
    kind: 'argument',
    address: 'thm-1.1',
    book: 'book-a',
    code: 'c01',
    startedAt: now,
    ...overrides,
  }
}

/* ------------------------------------------------- opening never generates -- */

{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [] } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { code: 'must-not-generate', message: 'opening must not generate' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const generatePosts = () => wb.calls('POST', '/math-figure/generate')
  ok('opening the logic workbench loads the gallery and never calls generate',
    generatePosts().length === 0
    && wb.calls('GET', '/math-figure/figures').length === 1
    && wb.el('contextText').textContent.includes('book-a')
    && wb.el('toolbar').hidden === false,
    { requests: wb.requests.map(r => `${r.method} ${r.path}`) })
  ok('opening leaves the toolbar buttons ready for an explicit click (no auto spinner)',
    wb.el('btnArgument').hidden === false && wb.el('btnArgument').disabled === false
    && wb.el('stageLoading').hidden === true && wb.el('loadingLabel').textContent !== '正在生成逻辑图',
    { loadingHidden: wb.el('stageLoading').hidden, label: wb.el('loadingLabel').textContent })
}
{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [] } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { code: 'must-not-generate', message: 'opening must not generate' } } }
    }
    return undefined
  })
  await wb.open(MINDMAP_PAYLOAD)
  ok('pointing at the chapter mindmap entry only prepares context and gallery, never auto-generates',
    wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('btnMindmap').hidden === false && wb.el('btnMindmap').disabled === false
    && wb.el('btnArgument').hidden === true
    && wb.el('stageLoading').hidden === true,
    { requests: wb.requests.map(r => `${r.method} ${r.path}`) })
}

/* --------------------------- background job: close/reopen, poll, gallery -- */

{
  let listPhase = 'empty'
  let jobPhase = 'generating'
  const completed = draftFigure(JOB_ID, '模型生成的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = listPhase === 'empty' ? [] : listPhase === 'generating' ? [placeholderMeta(JOB_ID)] : [figureMeta(completed)]
      return { status: 200, body: { ok: true, items } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return {
        status: 202,
        body: {
          ok: true,
          jobId: JOB_ID,
          job: acceptedJob(),
          figure: placeholderMeta(JOB_ID),
        },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done', finishedAt: 1_700_000_030_000 }), figure: figureMeta(completed) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnArgument')
  ok('clicking 逻辑图 POSTs once and shows the background loading state',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图'
    && wb.el('btnArgument').disabled === true,
    { requests: wb.requests.map(r => `${r.method} ${r.path}`) })
  const body = wb.calls('POST', '/math-figure/generate')[0].body
  ok('the workbench asks for the job contract (no sync mode, trusted context fields)',
    body.book === 'book-a' && body.code === 'c01' && body.kind === 'argument'
    && body.address === 'thm-1.1' && body.mode === undefined && body.retryOf === undefined,
    body)

  // A second click while the job is active must not POST again.
  await wb.click('btnArgument')
  ok('a second click during the job is ignored (server-side single-flight is backed up by the UI)',
    wb.calls('POST', '/math-figure/generate').length === 1)

  // Close via X: posts close to parent, leaves cursor/job untouched; parent hides only.
  await wb.click('btnClose')
  ok('clicking close only asks the parent to hide the overlay; loading/job state is untouched',
    wb.parentMessages.some(message => message.data && message.data.type === 'pdfdesk-ext:close')
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图'
    && wb.signalsAborted() === 0,
    { messages: wb.parentMessages, aborted: wb.signalsAborted() })
  await wb.parentClose()
  ok('a parent close message is a no-op: no reset, no abort, no second generate',
    wb.el('stageLoading').hidden === false
    && wb.el('contextText').textContent.includes('thm-1.1')
    && wb.signalsAborted() === 0
    && wb.calls('POST', '/math-figure/generate').length === 1,
    { aborted: wb.signalsAborted() })

  // Re-open the same context: replay must not reset/abort/POST; it polls the same job.
  await wb.open(CARD_PAYLOAD)
  ok('reopening the same context re-attaches without aborting or generating again',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.signalsAborted() === 0
    && wb.calls('GET', '/math-figure/job').length === 1,
    { aborted: wb.signalsAborted(), posts: wb.calls('POST', '/math-figure/generate').length })

  // First poll still generating; second poll done, then the figure is fetched and shown.
  await wb.advance(1200)
  ok('polling an unfinished job keeps the loader and schedules another poll',
    wb.calls('GET', '/math-figure/job').length === 2
    && wb.el('stageLoading').hidden === false
    && wb.fetch.requests.every(request => !request.signal || !request.signal.aborted))
  jobPhase = 'done'
  listPhase = 'done'
  await wb.advance(1200)
  ok('when /job reports done the workbench loads the figure and shows its SVG preview',
    wb.calls('GET', '/math-figure/job').length === 3
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.el('stageLoading').hidden === true
    && wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '模型生成的图'
    && wb.el('preview').innerHTML.includes('<svg')
    && wb.el('btnArgument').disabled === false,
    { title: wb.el('figureTitle').textContent, html: wb.el('preview').innerHTML.slice(0, 60) })
  ok('the gallery refreshes after completion and shows the finished draft row',
    wb.el('galleryCount').textContent === '1 张'
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('模型生成的图')
    && wb.rowText(wb.galleryRows()[0]).includes('草稿'))
  ok('the whole close/reopen/poll cycle never aborted a client request and never paid for a second job',
    wb.signalsAborted() === 0 && wb.calls('POST', '/math-figure/generate').length === 1)
}

/* --------------------------------- refresh/reload recovers in-flight job -- */

{
  let jobPhase = 'generating'
  const completed = draftFigure(JOB_ID, '刷新后找回的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = jobPhase === 'generating' ? [placeholderMeta(JOB_ID)] : [figureMeta(completed)]
      return { status: 200, body: { ok: true, items } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { code: 'must-not-generate', message: 'refresh must not generate' } } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(completed) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  })
  // Simulates a fresh iframe after a page refresh: no prior state, gallery has a generating row.
  await wb.open(CARD_PAYLOAD)
  ok('a reloaded workbench finds the persisted generating placeholder, shows its progress and does not POST',
    wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图'
    && wb.calls('GET', '/math-figure/job').length === 0,
    { requests: wb.requests.map(r => `${r.method} ${r.path}`) })
  ok('the gallery exposes the generating row while the job is still running',
    wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('生成中')
    && wb.galleryRows()[0].disabled === true)
  jobPhase = 'done'
  await wb.advance(1200)
  ok('after reload the same poll finishes into the recovered result and refreshed gallery',
    wb.calls('GET', '/math-figure/job').length === 1
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '刷新后找回的图'
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('刷新后找回的图')
    && wb.calls('POST', '/math-figure/generate').length === 0)
}

/* ------------------------------------------------ failure placeholder + retry -- */

{
  let phase = 'generating'
  const failedMeta = placeholderMeta(JOB_ID, 'failed', {
    title: '',
    updatedAt: 1_700_000_020_000,
    error: { code: 'invalid-document', message: '模型两次生成的图文档都未通过校验：statements' },
  })
  const completed = draftFigure(JOB_ID, '重试成功的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = phase === 'failed' ? [failedMeta] : phase === 'done' ? [figureMeta(completed)] : []
      return { status: 200, body: { ok: true, items } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      if (request.body && request.body.retryOf === JOB_ID) phase = 'retrying'
      return {
        status: 202,
        body: { ok: true, jobId: JOB_ID, job: acceptedJob(), figure: placeholderMeta(JOB_ID) },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (phase === 'failed') {
        return {
          status: 200,
          body: {
            ok: true,
            job: acceptedJob({
              state: 'failed',
              error: { code: 'invalid-document', message: '模型两次生成的图文档都未通过校验：statements' },
            }),
            figure: failedMeta,
          },
        }
      }
      if (phase === 'done') return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(completed) } }
      return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      if (phase === 'failed') return { status: 200, body: { ok: true, figure: failedMeta } }
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnArgument')
  // Poll 1 happens while the fake server is still generating.
  await wb.advance(1200)
  phase = 'failed'
  // Poll 2 observes the durable failed state.
  await wb.advance(1200)
  ok('a failed job shows a durable error state with a retry action instead of an empty result',
    wb.el('stageFailed').hidden === false
    && wb.el('stageLoading').hidden === true
    && wb.el('stageFailedText').textContent.includes('statements')
    && wb.el('btnRetryJob').hidden === false
    && wb.el('figureTitle').textContent.includes('没有生成出来'),
    { failed: wb.el('stageFailedText').textContent, title: wb.el('figureTitle').textContent })
  ok('the failed placeholder appears in the refreshed gallery with its error title',
    wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('生成失败')
    && wb.galleryRows()[0].disabled === false)

  // Reopen the context: failure must survive a replay (no auto regenerate, still visible).
  await wb.parentClose()
  await wb.open(CARD_PAYLOAD)
  ok('reopening a failed context keeps the failure visible and does not auto-retry',
    wb.el('stageFailed').hidden === false
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('btnArgument').disabled === false)

  // Retry button sends retryOf and shows progress using the same placeholder row.
  await wb.click('btnRetryJob')
  const retryPost = wb.calls('POST', '/math-figure/generate')[1]
  ok('clicking retry reuses the failed placeholder id via retryOf and returns to loading',
    wb.calls('POST', '/math-figure/generate').length === 2
    && retryPost && retryPost.body && retryPost.body.retryOf === JOB_ID
    && wb.el('stageFailed').hidden === true
    && wb.el('stageLoading').hidden === false,
    retryPost && retryPost.body)
  phase = 'done'
  await wb.advance(1200)
  ok('a successful retry replaces the failed placeholder with the draft in stage and gallery',
    wb.el('stageFailed').hidden === true
    && wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '重试成功的图'
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('重试成功的图')
    && wb.rowText(wb.galleryRows()[0]).includes('草稿'),
    { rows: wb.galleryRows().map(wb.rowText) })
}

/* --------------------------------------- revision failure keeps old figure -- */

{
  let phase = 'generating'
  const figure = draftFigure(JOB_ID, '原图标题')
  const failedFigure = {
    ...figure,
    job: {
      mode: 'revise',
      state: 'failed',
      startedAt: 1_700_000_010_000,
      finishedAt: 1_700_000_020_000,
      error: { code: 'invalid-document', message: '修改输出不合法' },
      instruction: '把标题改得更短',
    },
  }
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [phase === 'failed' ? figureMeta(failedFigure) : figureMeta(figure)] } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 202, body: { ok: true, jobId: JOB_ID, job: acceptedJob({ mode: 'revise', instruction: '把标题改得更短' }), figure: figureMeta(figure) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (phase === 'failed') {
        return {
          status: 200,
          body: {
            ok: true,
            job: acceptedJob({
              mode: 'revise',
              state: 'failed',
              error: { code: 'invalid-document', message: '修改输出不合法' },
              instruction: '把标题改得更短',
            }),
            figure: figureMeta(failedFigure),
          },
        }
      }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'generating' }), figure: figureMeta(figure) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: phase === 'failed' ? failedFigure : figure } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  // A draft result is auto-selected on open without any generation.
  ok('reopening a context with an existing draft selects it (no generate)',
    wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('figureTitle').textContent === '原图标题'
    && wb.el('previewWrap').hidden === false)
  wb.el('instructionInput').value = '把标题改得更短'
  await wb.submit('reviseForm')
  ok('submitting a revision uses the same background job contract',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在按你的要求修改',
    wb.calls('POST', '/math-figure/generate')[0]?.body)
  phase = 'failed'
  await wb.advance(1200)
  ok('a failed revision keeps the old figure, shows the error banner and prefilled instruction',
    wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '原图标题'
    && wb.el('banner').hidden === false
    && wb.el('bannerText').textContent.includes('修改输出不合法')
    && wb.el('instructionInput').value === '把标题改得更短'
    && wb.el('stageFailed').hidden === true,
    { banner: wb.el('bannerText').textContent, title: wb.el('figureTitle').textContent })

  // A fresh reload with the persisted failed revision shows the old figure + banner + instruction.
  const wb2 = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(failedFigure)] } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: failedFigure } }
    }
    return undefined
  })
  await wb2.open(CARD_PAYLOAD)
  ok('after reload the failed revision is visible on the intact old figure with its instruction for retry',
    wb2.el('previewWrap').hidden === false
    && wb2.el('figureTitle').textContent === '原图标题'
    && wb2.el('banner').hidden === false
    && wb2.el('bannerText').textContent.includes('上次修改失败')
    && wb2.el('instructionInput').value === '把标题改得更短'
    && wb2.calls('POST', '/math-figure/generate').length === 0,
    { banner: wb2.el('bannerText').textContent })
}

/* -------------------- switching context only drops local polling, job stays -- */

{
  let jobPhase = 'generating'
  let items = []
  const completed = draftFigure(JOB_ID, '切换上下文后找回的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 202, body: { ok: true, jobId: JOB_ID, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(completed) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnArgument')
  ok('a job is running before switching away', wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false)
  items = [placeholderMeta(JOB_ID)]
  await wb.open(MINDMAP_PAYLOAD)
  ok('opening another context resets only the local page; the server job is not cancelled or re-posted',
    wb.el('contextText').textContent.includes('book-a · c01')
    && wb.el('contextText').textContent.includes('thm-1.1') === false
    && wb.el('stageLoading').hidden === true
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.calls('GET', '/math-figure/generate').length === 0)
  await wb.open(CARD_PAYLOAD)
  ok('returning to the original context re-adopts its persisted generating job without a new POST',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图')
  jobPhase = 'done'
  items = [figureMeta(completed)]
  await wb.advance(1200)
  ok('the job that survived the context switch completes into the stage and gallery',
    wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '切换上下文后找回的图'
    && wb.rowText(wb.galleryRows()[0]).includes('切换上下文后找回的图')
    && wb.calls('POST', '/math-figure/generate').length === 1)
}

/* ---------------------------------------- overlay bridge: hide, never reset -- */

{
  const elements = []
  const listeners = new Map()
  const windowListeners = new Map()
  const fakeDocument = {
    body: {
      children: [],
      appendChild(el) { this.children.push(el); return el },
      removeChild(el) { this.children = this.children.filter(item => item !== el) },
    },
    activeElement: null,
    createElement(tag) {
      const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        style: { cssText: '' },
        dataset: {},
        children: [],
        attributes: {},
        listeners: new Map(),
        src: '',
        title: '',
        removed: false,
        contentWindow: { messages: [], postMessage(data, origin) { this.messages.push({ data, origin }) } },
        setAttribute(name, value) { this.attributes[name] = String(value) },
        getAttribute(name) { return this.attributes[name] ?? null },
        appendChild(child) { this.children.push(child); return child },
        addEventListener(type, fn) {
          const list = this.listeners.get(type) || []
          list.push(fn)
          this.listeners.set(type, list)
        },
        remove() { this.removed = true; if (this.parentNode) this.parentNode.removeChild(this) },
      }
      el.parentNode = null
      elements.push(el)
      return el
    },
    getElementById(id) {
      const walk = node => {
        for (const child of node.children || []) {
          if (child.id === id) return child
          const found = walk(child)
          if (found) return found
        }
        return null
      }
      return walk(fakeDocument.body)
    },
  }
  const fakeWindow = {
    location: { origin: 'http://127.0.0.1:59721' },
    addEventListener(type, fn) {
      const list = windowListeners.get(type) || []
      list.push(fn)
      windowListeners.set(type, list)
    },
    removeEventListener(type, fn) {
      windowListeners.set(type, (windowListeners.get(type) || []).filter(item => item !== fn))
    },
    dispatchEvent(event) {
      for (const fn of [...(windowListeners.get(event.type) || [])]) fn(event)
      return true
    },
  }
  class FakeCustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail }
  }
  let loaded = null
  const sandbox = {
    window: fakeWindow,
    document: fakeDocument,
    CustomEvent: FakeCustomEvent,
    console,
  }
  fakeWindow.__ModuleLoader__ = { load(spec) { loaded = spec } }
  vm.createContext(sandbox)
  vm.runInContext(bridgeSource, sandbox, { filename: 'math-figure-client.js' })
  const factory = loaded.factory(() => ({}))
  const effects = []
  factory.apply({ effect(fn) { effects.push(fn()) } })
  const fireAction = payload => fakeWindow.dispatchEvent(new FakeCustomEvent('pdfdesk:extension-action', { detail: payload }))
  fireAction(CARD_PAYLOAD)
  const overlay = fakeDocument.getElementById('dsh-math-figure-overlay')
  const frame = fakeDocument.getElementById('dsh-math-figure-frame')
  ok('the bridge lazily mounts one overlay iframe for the extension action',
    overlay !== null && frame !== null && overlay.style.display === 'flex'
    && frame.src === '/math-figure/ui' && fakeDocument.body.children.length === 1,
    { overlay: overlay !== null, src: frame && frame.src })
  frame.dataset.loaded = 'true'
  frame.contentWindow.messages.length = 0
  fireAction(CARD_PAYLOAD)
  ok('after the iframe is loaded a repeat open is forwarded via postMessage on the same frame',
    frame.contentWindow.messages.length === 1
    && frame.contentWindow.messages[0].data.type === 'pdfdesk-ext:open'
    && frame.contentWindow.messages[0].data.payload.action === 'ext-math-figure-logic')

  // iframe asks to close; parent hides only — never removes/reloads the frame or tells it to reset.
  frame.contentWindow.messages.length = 0
  for (const fn of [...(windowListeners.get('message') || [])]) {
    fn({ source: frame.contentWindow, data: { type: 'pdfdesk-ext:close' } })
  }
  ok('closing hides the overlay without removing/reloading the iframe or posting a reset to it',
    overlay.style.display === 'none' && frame.removed !== true
    && frame.src === '/math-figure/ui'
    && frame.contentWindow.messages.length === 0
    && fakeDocument.body.children.length === 1,
    { display: overlay.style.display, messages: frame.contentWindow.messages })
  fakeWindow.dispatchEvent({ type: 'keydown', key: 'Escape' })
  ok('Escape also only hides the overlay (no iframe reset)', overlay.style.display === 'none' && frame.contentWindow.messages.length === 0)

  fireAction(CARD_PAYLOAD)
  ok('reopening shows the same iframe and forwards the context again (iframe state stays alive)',
    overlay.style.display === 'flex' && frame.contentWindow.messages.length === 1
    && frame.contentWindow.messages[0].data.type === 'pdfdesk-ext:open'
    && fakeDocument.body.children.length === 1
    && frame.src === '/math-figure/ui')
  fireAction({ ...CARD_PAYLOAD, action: 'ext-math-figure-mindmap', address: '' })
  ok('a different action while open forwards its payload to the same frame (the page handles replay/reset)',
    frame.contentWindow.messages.length === 2
    && frame.contentWindow.messages[1].data.payload.action === 'ext-math-figure-mindmap')
}

/* ------------------------------------------------------------------- done -- */

console.log(`\n${passed} checks`)
if (failed > 0) {
  console.log(`${failed} failed`)
  process.exit(1)
}
console.log('math-figure workbench client ok')
