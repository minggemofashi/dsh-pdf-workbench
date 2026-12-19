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
import { renderIllustrationSvg } from '../packages/math-figure/src/illustration/index.js'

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

function selectorMatches(node, selector) {
  const match = /^([a-zA-Z][\w-]*)?(?:\.([\w-]+))?$/u.exec(String(selector))
  if (!match || (match[1] === undefined && match[2] === undefined)) return false
  const wantedTag = match[1] ? match[1].toUpperCase() : ''
  const wantedClass = match[2] || ''
  const tagOk = wantedTag === '' || node.tagName === wantedTag
  const classOk = wantedClass === '' || (node.classList && node.classList.contains(wantedClass))
  return tagOk && classOk
}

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
    this.scrollLeft = 0
    this.scrollTop = 0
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
    this._innerHTML = ''
    this._svgNode = null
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
    let stopped = false
    evt.stopPropagation = () => { stopped = true }
    // Bubble through parents like a real click would, so delegated list
    // handlers (gallery rows, trash restore) are exercised.
    let node = this
    while (node && !stopped) {
      evt.currentTarget = node
      for (const fn of [...(node._listeners.get(type) || [])]) fn(evt)
      node = node.parentNode
    }
    return evt
  }
  click() { return this.dispatch('click', {}) }
  focus() {}
  closest(selector) {
    let node = this
    while (node) {
      if (node.isFragment) return null
      if (selectorMatches(node, selector)) return node
      node = node.parentNode
    }
    return null
  }
  querySelector(selector) {
    if (selector === 'svg' && this._svgNode) return this._svgNode
    for (const child of this.children) {
      if (typeof child.querySelector !== 'function') continue
      if (selectorMatches(child, selector)) return child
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
  const attrsById = new Map()
  for (const match of html.matchAll(/<([a-zA-Z][\w-]*)([^>]*)\bid="([^"]+)"([^>]*)>/gu)) {
    tagById.set(match[3], match[1])
    attrsById.set(match[3], `${match[2]} ${match[4]}`)
  }
  const elements = new Map()
  for (const [id, tag] of tagById) {
    const el = new FakeElement(tag)
    el.id = id
    // Copy static attributes so aria-label/title/type/hidden match the real page.
    for (const attr of (attrsById.get(id) || '').matchAll(/([a-zA-Z][\w:-]*)(?:="([^"]*)")?/gu)) {
      const name = attr[1]
      const value = attr[2]
      if (name === 'id') continue
      if (value === undefined) {
        if (name === 'hidden') el.hidden = true
        else if (name === 'disabled') el.disabled = true
        else el.setAttribute(name, '')
        continue
      }
      el.setAttribute(name, value)
      if (name === 'title') el.title = value
      if (name === 'value') el.value = value
      if (name === 'type') el.type = value
      if (name === 'hidden') el.hidden = true
      if (name === 'disabled') el.disabled = true
    }
    elements.set(id, el)
  }
  const document = {
    body: new FakeElement('body'),
    documentElement: new FakeElement('html'),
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

function createFakeStorage(seed = {}) {
  const data = new Map(Object.entries(seed))
  return {
    getItem(key) { return data.has(String(key)) ? data.get(String(key)) : null },
    setItem(key, value) { data.set(String(key), String(value)) },
    removeItem(key) { data.delete(String(key)) },
  }
}

const DOM_IDS = [...uiHtml.matchAll(/\bid="([^"]+)"/gu)].map(match => match[1])

/** Boot the real ui.html inline script with fake DOM, timers and fetch. */
function bootWorkbench(router, options = {}) {
  const { document, elements } = createFakeDocument(uiHtml)
  const clock = createClock()
  const fetch = createFetch(router)
  const storage = createFakeStorage(options.storage || {})
  // Countdown tests need Date.now() to move with the fake timer clock.
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(clock.now); else super(...args) }
    static now() { return clock.now }
  }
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
    localStorage: storage,
  }
  if (options.matchMedia !== undefined && options.matchMedia !== null) {
    window.matchMedia = () => options.matchMedia
  }
  const sandbox = {
    window,
    document,
    fetch: fetch.fetchImpl,
    Date: FakeDate,
    localStorage: storage,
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
  const keydown = async (key, options = {}) => {
    const event = {
      key,
      target: options.target === undefined ? document.body : options.target,
      ctrlKey: options.ctrlKey === true,
      metaKey: options.metaKey === true,
      altKey: options.altKey === true,
      shiftKey: options.shiftKey === true,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true },
      stopPropagation() {},
    }
    for (const fn of [...(windowListeners.get('keydown') || [])]) fn(event)
    await settle()
    return event
  }
  const wheel = async (options = {}) => {
    const payload = {
      deltaY: options.deltaY === undefined ? 0 : options.deltaY,
      deltaX: options.deltaX === undefined ? 0 : options.deltaX,
      deltaMode: options.deltaMode === undefined ? 0 : options.deltaMode,
      ctrlKey: options.ctrlKey === true,
      metaKey: options.metaKey === true,
      shiftKey: options.shiftKey === true,
      altKey: options.altKey === true,
      defaultPrevented: false,
      preventDefault() { payload.defaultPrevented = true },
    }
    const event = el('preview').dispatch('wheel', payload)
    await settle()
    event.defaultPrevented = payload.defaultPrevented
    return event
  }
  const galleryRows = () => el('galleryList').children.filter(child => child.classList && child.classList.contains('gallery-row'))
  const galleryRowButton = row => (row ? row.children.find(child => child.classList.contains('gallery-item')) || null : null)
  const galleryDeleteButton = row => (row ? row.children.find(child => child.classList.contains('gallery-delete')) || null : null)
  const trashRows = () => el('trashList').children.filter(child => child.classList && child.classList.contains('trash-item'))
  const trashRestoreButton = row => (row ? row.children.find(child => child.classList.contains('trash-restore')) || null : null)
  const trashRemaining = row => (row ? row.querySelector('.trash-remaining') : null)
  const clickEl = async element => { element.dispatch('click', {}); await settle() }
  const setTarget = async value => {
    el('targetSelect').value = value
    el('targetSelect').dispatch('change', {})
    await settle()
  }
  const rowText = row => row.textContent
  const trashState = () => ({
    pressed: el('btnTrashToggle').getAttribute('aria-pressed'),
    label: el('btnTrashToggle').getAttribute('aria-label') || '',
    title: el('btnTrashToggle').title || '',
    count: el('trashCount').textContent,
    countHidden: el('trashCount').hidden === true,
    trashIconHidden: el('trashIcon').hidden === true,
    backIconHidden: el('trashBackIcon').hidden === true,
  })
  const signalsAborted = () => fetch.requests.filter(request => request.signal && request.signal.aborted).length
  const calls = (method, pathname) => fetch.requests.filter(request => {
    const url = new URL(request.path, 'http://localhost')
    return request.method === method && url.pathname === pathname
  })
  return {
    elements, el, window, clock, fetch, requests: fetch.requests, parentMessages, sendMessage, document,
    open, parentClose, click, submit, advance, keydown, wheel, settle, galleryRows, galleryRowButton, galleryDeleteButton,
    trashRows, trashRestoreButton, trashRemaining, clickEl, setTarget, rowText, trashState, signalsAborted, calls,
    storage,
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
    usedIn: [],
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
    usedIn: [],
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
const GALLERY_PAYLOAD = {
  action: 'ext-math-figure-gallery',
  bookId: 'book-a',
  code: 'c01',
  address: '',
  text: '本章图库',
}
const TARGETS = [
  { address: 'thm-1.1', title: '已知推出结论', page: 3, kind: 'theorem' },
  { address: 'thm-1.2', title: '另一条目', page: 5, kind: 'theorem' },
]
const USED_ONE = [{ address: 'thm-1.1', blockId: 'blk-aaaaaaaa', title: '图', cardTitle: '已知推出结论' }]
const USED_TWO = [
  { address: 'thm-1.1', blockId: 'blk-aaaaaaaa', title: '图', cardTitle: '已知推出结论' },
  { address: 'thm-1.2', blockId: 'blk-bbbbbbbb', title: '图', cardTitle: '另一条目' },
]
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
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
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
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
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
    && wb.el('btnArgument').hidden === false && wb.el('btnArgument').disabled === true
    && wb.el('btnCommutative').hidden === false && wb.el('btnCommutative').disabled === true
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
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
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
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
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
    && wb.galleryRowButton(wb.galleryRows()[0]).disabled === true)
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
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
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
    && wb.galleryRowButton(wb.galleryRows()[0]).disabled === false)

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
      return { status: 200, body: { ok: true, items: [phase === 'failed' ? figureMeta(failedFigure) : figureMeta(figure)], targets: TARGETS, trashCount: 0 } }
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
      return { status: 200, body: { ok: true, items: [figureMeta(failedFigure)], targets: TARGETS, trashCount: 0 } }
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
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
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

/* ------------------- gallery entry: calm browsing, target needed to draw -- */

{
  let jobPhase = 'generating'
  const completed = draftFigure(JOB_ID, '图库入口新画的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return {
        status: 200,
        body: {
          ok: true,
          items: [figureMeta(draftFigure('fig-entry-1', '旧草稿甲')), figureMeta(draftFigure('fig-entry-2', '旧草稿乙'))],
          targets: TARGETS,
          trashCount: 0,
        },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      return { status: 200, body: { ok: true, figure: id === JOB_ID ? completed : draftFigure(id, '旧草稿甲') } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return {
        status: 202,
        body: { ok: true, jobId: JOB_ID, job: acceptedJob({ address: request.body.address }), figure: placeholderMeta(JOB_ID, 'generating', { address: request.body.address }) },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') {
        return { status: 200, body: { ok: true, job: acceptedJob({ address: 'thm-1.2' }), figure: placeholderMeta(JOB_ID, 'generating', { address: 'thm-1.2' }) } }
      }
      return { status: 200, body: { ok: true, job: acceptedJob({ address: 'thm-1.2', state: 'done' }), figure: figureMeta(completed) } }
    }
    return undefined
  })
  await wb.open(GALLERY_PAYLOAD)
  ok('the gallery entry opens in browsing mode: existing drafts are listed but never auto-selected and nothing is generated',
    wb.calls('GET', '/math-figure/figures').length === 1
    && wb.calls('GET', '/math-figure/figure').length === 0
    && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.galleryRows().length === 2
    && wb.el('stageEmpty').hidden === false
    && wb.el('figureTitle').textContent === '还没有选中插图',
    { requests: wb.requests.map(r => `${r.method} ${r.path}`), title: wb.el('figureTitle').textContent })
  ok('the gallery entry has no default target, so logic/commutative stay disabled with a hint while the mindmap stays available',
    wb.el('targetSelect').value === ''
    && wb.el('btnArgument').hidden === false && wb.el('btnArgument').disabled === true
    && wb.el('btnCommutative').hidden === false && wb.el('btnCommutative').disabled === true
    && wb.el('btnMindmap').disabled === false
    && wb.el('targetHint').textContent.includes('请选择目标条目'),
    { target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
  const options = wb.el('targetSelect').children.filter(child => child.tagName === 'OPTION')
  ok('the target selector lists every server target with its address',
    options.length === 3
    && options[1].value === 'thm-1.1' && options[1].textContent.includes('已知推出结论')
    && options[2].value === 'thm-1.2' && options[2].textContent.includes('另一条目'),
    options.map(option => `${option.value}:${option.textContent}`))
  await wb.setTarget('thm-1.2')
  ok('choosing a target enables drawing at that card and says where the new figure will go',
    wb.el('targetSelect').value === 'thm-1.2'
    && wb.el('btnArgument').disabled === false && wb.el('btnCommutative').disabled === false
    && wb.el('targetHint').textContent.includes('写到这个条目'),
    wb.el('targetHint').textContent)
  await wb.click('btnArgument')
  const firstPost = wb.calls('POST', '/math-figure/generate')[0]
  ok('logical-figure generation from the gallery entry posts the chosen target address, never the empty context address',
    wb.calls('POST', '/math-figure/generate').length === 1
    && firstPost && firstPost.body.address === 'thm-1.2'
    && firstPost.body.kind === 'argument'
    && firstPost.body.choice && firstPost.body.choice.mode === 'follow',
    firstPost && firstPost.body)
  // A same-context replay must not reset the target selection or abort the job.
  await wb.open(GALLERY_PAYLOAD)
  ok('replaying the same gallery context keeps the chosen target and re-attaches without aborting or re-posting',
    wb.el('targetSelect').value === 'thm-1.2'
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.signalsAborted() === 0
    && wb.calls('GET', '/math-figure/job').length === 1
    && wb.el('stageLoading').hidden === false,
    { posts: wb.calls('POST', '/math-figure/generate').length, jobs: wb.calls('GET', '/math-figure/job').length, aborted: wb.signalsAborted() })
  jobPhase = 'done'
  await wb.advance(1200)
  ok('the gallery-entry job finishes into the preview without any extra generate',
    wb.el('previewWrap').hidden === false
    && wb.el('figureTitle').textContent === '图库入口新画的图'
    && wb.calls('POST', '/math-figure/generate').length === 1,
    { title: wb.el('figureTitle').textContent })
}

/* ------------------ target defaults, re-selection and empty targets -- */

{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: [TARGETS[1]], trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 202, body: { ok: true, jobId: JOB_ID, job: acceptedJob({ address: request.body.address }), figure: placeholderMeta(JOB_ID) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      return { status: 200, body: { ok: true, job: acceptedJob({ address: 'thm-1.2' }), figure: placeholderMeta(JOB_ID) } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a card context whose address is not a target starts with no target and disabled draw buttons',
    wb.el('targetSelect').value === ''
    && wb.el('btnArgument').disabled === true && wb.el('btnCommutative').disabled === true
    && wb.el('targetHint').textContent.includes('请选择目标条目'),
    { target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
  await wb.setTarget('thm-1.2')
  await wb.click('btnArgument')
  const body = wb.calls('POST', '/math-figure/generate')[0]?.body
  ok('after choosing a target the logic button posts that target instead of the card context address',
    wb.calls('POST', '/math-figure/generate').length === 1 && body && body.address === 'thm-1.2',
    body)
}
{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: [], trashCount: 0 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('empty targets show a hint and disable logic/commutative; the mindmap button stays usable',
    wb.el('targetBar').hidden === false
    && wb.el('targetSelect').disabled === true
    && wb.el('targetHint').textContent.includes('还没有可插入的笔记卡片')
    && wb.el('btnArgument').disabled === true && wb.el('btnCommutative').disabled === true
    && wb.el('btnMindmap').disabled === false
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { hint: wb.el('targetHint').textContent })
}
{
  let targets = TARGETS.concat([{ address: 'thm-1.3', title: '第三张卡', page: 7, kind: 'theorem' }])
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(draftFigure('fig-target-1', '目标图'))], targets, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: draftFigure('fig-target-1', '目标图') } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a card context defaults to its own address when that address is a target',
    wb.el('targetSelect').value === 'thm-1.1' && wb.el('btnArgument').disabled === false)
  await wb.setTarget('thm-1.3')
  targets = TARGETS
  await wb.open(CARD_PAYLOAD)
  ok('when the chosen target disappears, the selection falls back to the context address and the hint says so',
    wb.el('targetSelect').value === 'thm-1.1'
    && wb.el('targetHint').textContent.includes('已改回')
    && wb.el('btnArgument').disabled === false,
    { target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
  await wb.setTarget('thm-1.2')
  targets = []
  await wb.open(CARD_PAYLOAD)
  ok('when no targets remain the selection clears with a hint and disabled draw buttons',
    wb.el('targetSelect').value === ''
    && wb.el('targetHint').textContent.includes('还没有可插入的笔记卡片')
    && wb.el('btnArgument').disabled === true && wb.el('btnCommutative').disabled === true,
    { target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
}

/* ------------- draft/failed placeholders delete directly; generating cannot -- */

{
  const rows = [draftFigure('fig-draft-1', '草稿甲'), draftFigure('fig-draft-2', '草稿乙')]
  let trashCount = 0
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: rows.map(figureMeta), targets: TARGETS, trashCount } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const found = rows.find(figure => figure.id === url.searchParams.get('id'))
      return { status: 200, body: { ok: true, figure: found } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      const index = rows.findIndex(figure => figure.id === request.body.id)
      if (index !== -1) rows.splice(index, 1)
      trashCount += 1
      return { status: 200, body: { ok: true, figure: figureMeta(rows[0] || draftFigure('gone', 'gone')), expiresAt: 1_700_000_300_000 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a matched draft is selected on open and the insert box shows the default target',
    wb.el('figureTitle').textContent === '草稿甲'
    && wb.el('insertTargetNote').textContent.includes('已知推出结论（thm-1.1）')
    && wb.el('btnInsert').disabled === false
    && wb.el('targetSelect').value === 'thm-1.1',
    { target: wb.el('insertTargetNote').textContent })
  const beforeDelete = wb.requests.length
  await wb.clickEl(wb.galleryDeleteButton(wb.galleryRows()[0]))
  const deleteFlow = wb.requests.slice(beforeDelete).map(request => {
    const url = new URL(request.path, 'http://localhost')
    return `${request.method} ${url.pathname}`
  })
  ok('deleting a draft needs no confirmation: it posts /trash directly and never calls delete-block or DELETE /delete',
    wb.el('confirmBackdrop').hidden === true
    && deleteFlow[0] === 'POST /math-figure/trash'
    && wb.calls('POST', '/math-figure/trash').length === 1
    && wb.calls('POST', '/math-figure/trash')[0].body.id === 'fig-draft-1'
    && wb.calls('POST', '/pdfdesk/notebook').length === 0
    && wb.calls('POST', '/math-figure/delete').length === 0
    && wb.calls('DELETE', '/math-figure/delete').length === 0,
    { flow: deleteFlow, trash: wb.calls('POST', '/math-figure/trash').map(request => request.body) })
  ok('the deleted selected figure clears the stage and editor and posts pdfdesk-ext:changed',
    wb.el('stageEmpty').hidden === false
    && wb.el('editorForm').hidden === true
    && wb.el('previewWrap').hidden === true
    && wb.el('preview').innerHTML === ''
    && wb.el('figureTitle').textContent === '还没有选中插图'
    && wb.parentMessages.some(message => message.data && message.data.type === 'pdfdesk-ext:changed'
      && message.data.payload.bookId === 'book-a' && message.data.payload.code === 'c01'),
    { messages: wb.parentMessages.map(message => message.data && message.data.type), title: wb.el('figureTitle').textContent })
  ok('the banner says the figure can be restored within 5 minutes and the trash counter follows',
    wb.el('banner').hidden === false
    && wb.el('bannerText').textContent.includes('已移到回收站')
    && wb.el('bannerText').textContent.includes('5 分钟内可恢复')
    && wb.trashState().count === '1' && wb.trashState().label === '查看回收站，共 1 项'
    && wb.trashState().countHidden === false && wb.trashState().trashIconHidden === false
    && wb.trashState().backIconHidden === true
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('草稿乙'),
    { banner: wb.el('bannerText').textContent, toggle: wb.trashState() })
}
{
  let items = [placeholderMeta('fig-failed-1', 'failed', { title: '', error: { code: 'invalid-document', message: '生成失败示例' } })]
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      items = []
      return { status: 200, body: { ok: true, expiresAt: 1_700_000_300_000 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a failed placeholder shows its durable error and an enabled delete button',
    wb.el('stageFailed').hidden === false
    && wb.galleryRows().length === 1
    && wb.galleryDeleteButton(wb.galleryRows()[0]).disabled === false)
  await wb.clickEl(wb.galleryDeleteButton(wb.galleryRows()[0]))
  ok('a failed placeholder is deleted directly (no confirm) with the 5-minute restore banner',
    wb.el('confirmBackdrop').hidden === true
    && wb.calls('POST', '/math-figure/trash').length === 1
    && wb.el('bannerText').textContent.includes('5 分钟内可恢复')
    && wb.el('stageFailed').hidden === true
    && wb.el('stageEmpty').hidden === false,
    { banner: wb.el('bannerText').textContent })
}
{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [placeholderMeta(JOB_ID, 'generating')], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      return { status: 409, body: { ok: false, error: { code: 'job-in-progress', message: '生成中不可删除' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const row = wb.galleryRows()[0]
  ok('a generating row cannot be deleted: its delete button is disabled with an explanation',
    wb.galleryDeleteButton(row).disabled === true
    && wb.galleryDeleteButton(row).title.includes('生成中')
    && wb.el('stageLoading').hidden === false)
  await wb.clickEl(wb.galleryDeleteButton(row))
  ok('an attempted delete of a generating row never calls /trash', wb.calls('POST', '/math-figure/trash').length === 0)
}

/* ---------- insert at chosen target, block-first delete, trash, restore ------ */

{
  const figureId = 'fig-insert-1'
  let figure = draftFigure(figureId, '待插入的图')
  let blocks = []
  let blockSeq = 0
  const trash = new Map()
  const titleOf = address => (TARGETS.find(target => target.address === address) || {}).title || address
  const usedInOf = id => blocks
    .filter(block => block.text.includes(`(${id}.svg)`))
    .map(block => ({ address: block.address, blockId: block.blockId, title: block.title, cardTitle: titleOf(block.address) }))
  const withUsedIn = f => ({ ...f, usedIn: usedInOf(f.id) })
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = figure && !figure.deleted ? [figureMeta(withUsedIn(figure))] : []
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: trash.size } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      if (!figure || figure.deleted || url.searchParams.get('id') !== figure.id) {
        return { status: 404, body: { ok: false, error: { code: 'figure-not-found', message: '没有找到这张图' } } }
      }
      return { status: 200, body: { ok: true, figure: withUsedIn(figure) } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/save') {
      const doc = request.body.doc
      figure = { ...figure, doc, title: doc.title, status: request.body.status }
      return { status: 200, body: { ok: true, figure: withUsedIn(figure) } }
    }
    if (request.method === 'POST' && url.pathname === '/pdfdesk/notebook') {
      const body = request.body
      if (body.action === 'add-block') {
        blockSeq += 1
        blocks.push({ address: body.address, blockId: `blk-new-${blockSeq}`, title: body.block.title, text: body.block.text })
        return { status: 200, body: { ok: true } }
      }
      if (body.action === 'delete-block') {
        const index = blocks.findIndex(block => block.address === body.address && block.blockId === body.blockId)
        if (index === -1) return { status: 404, body: { ok: false, error: { code: 'no-block', message: '这张卡上没有这个块' } } }
        blocks.splice(index, 1)
        return { status: 200, body: { ok: true } }
      }
      return { status: 400, body: { ok: false, error: { code: 'invalid-action', message: '未知操作' } } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      if (usedInOf(request.body.id).length > 0) {
        return { status: 409, body: { ok: false, error: { code: 'used-in-note', message: '这张图还插在笔记里，请先从笔记移除图块再删除' } } }
      }
      if (!figure || figure.deleted || figure.id !== request.body.id) {
        return { status: 404, body: { ok: false, error: { code: 'figure-not-found', message: '没有找到这张图' } } }
      }
      trash.set(figure.id, { ...withUsedIn(figure), deletedAt: 1_700_000_000_000, expiresAt: 1_700_000_300_000 })
      figure = { ...figure, deleted: true }
      return { status: 200, body: { ok: true, figure: figureMeta(withUsedIn(figure)), expiresAt: 1_700_000_300_000 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/trash') {
      const items = [...trash.values()].map(item => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        status: item.status,
        deletedAt: item.deletedAt,
        expiresAt: item.expiresAt,
        remainingMs: 300000,
      }))
      return { status: 200, body: { ok: true, items, ttlMs: 300000 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/restore') {
      const item = trash.get(request.body.id)
      if (!item) return { status: 404, body: { ok: false, error: { code: 'not-in-trash', message: '这张图不在回收站里' } } }
      trash.delete(request.body.id)
      figure = { ...item, deleted: false }
      return { status: 200, body: { ok: true, figure: figureMeta(withUsedIn(figure)) } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a draft that matches the open card is selected and the insert box shows the default target',
    wb.el('figureTitle').textContent === '待插入的图'
    && wb.el('insertTargetNote').textContent.includes('已知推出结论（thm-1.1）')
    && wb.el('btnInsert').disabled === false,
    wb.el('insertTargetNote').textContent)
  await wb.setTarget('thm-1.2')
  ok('the insert box follows the chosen target',
    wb.el('targetSelect').value === 'thm-1.2'
    && wb.el('insertTargetNote').textContent.includes('另一条目（thm-1.2）'),
    wb.el('insertTargetNote').textContent)
  const beforeConfirm = wb.requests.length
  await wb.click('btnInsert')
  ok('inserting asks for confirmation and names the exact target before writing anything',
    wb.el('confirmBackdrop').hidden === false
    && wb.el('confirmTitle').textContent === '确认插入笔记'
    && wb.el('confirmList').textContent.includes('另一条目（thm-1.2）')
    && wb.requests.length === beforeConfirm
    && wb.calls('POST', '/math-figure/save').length === 0,
    { title: wb.el('confirmTitle').textContent, list: wb.el('confirmList').textContent, requests: wb.requests.length - beforeConfirm })
  await wb.click('btnConfirmCancel')
  ok('cancelling the insert confirmation writes nothing at all',
    wb.el('confirmBackdrop').hidden === true
    && wb.requests.length === beforeConfirm
    && wb.el('figureTitle').textContent === '待插入的图')
  await wb.click('btnInsert')
  await wb.click('btnConfirmOk')
  await wb.settle()
  const insertFlow = wb.requests.slice(beforeConfirm)
  const insertSteps = insertFlow.map(request => `${request.method} ${new URL(request.path, 'http://localhost').pathname}`)
  ok('confirming inserts in order: save draft, add-block at the chosen target, save confirmed, then re-read usedIn',
    insertSteps.length === 5
    && insertSteps[0] === 'POST /math-figure/save'
    && insertSteps[1] === 'POST /pdfdesk/notebook'
    && insertSteps[2] === 'POST /math-figure/save'
    && insertSteps[3] === 'GET /math-figure/figure'
    && insertSteps[4] === 'GET /math-figure/figures',
    insertSteps)
  const draftSave = insertFlow[0].body
  const addBlock = insertFlow[1].body
  const confirmSave = insertFlow[2].body
  ok('the block is added at the chosen target while the figure doc scope stays untouched',
    addBlock.action === 'add-block'
    && addBlock.address === 'thm-1.2'
    && addBlock.book === 'book-a' && addBlock.code === 'c01'
    && addBlock.block.type === 'figure'
    && addBlock.block.text === '![图](fig-insert-1.svg)'
    && addBlock.block.title === '待插入的图'
    && draftSave.status === 'draft' && draftSave.doc.scope.address === 'thm-1.1'
    && confirmSave.status === 'confirmed' && confirmSave.doc.scope.address === 'thm-1.1',
    { addBlock, draftStatus: draftSave.status, scope: draftSave.doc.scope })
  ok('after insertion the figure is marked usedIn, shows where it went and blocks a duplicate insert',
    wb.el('btnInsert').disabled === true
    && wb.el('btnInsert').textContent === '已插入笔记'
    && wb.el('insertNote').textContent.includes('已插入到：')
    && wb.el('insertNote').textContent.includes('另一条目（thm-1.2）')
    && wb.el('insertTargetNote').textContent.includes('另一条目（thm-1.2）')
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('已插入笔记'),
    { note: wb.el('insertNote').textContent, row: wb.rowText(wb.galleryRows()[0]) })
  ok('the parent is told that the note gained a figure block (inserted keeps its old payload shape)',
    wb.parentMessages.some(message => message.data && message.data.type === 'pdfdesk-ext:inserted'
      && message.data.payload.bookId === 'book-a' && message.data.payload.code === 'c01'
      && message.data.payload.address === 'thm-1.2'),
    wb.parentMessages)

  // Deleting the inserted figure: custom confirm that lists the affected card.
  const deleteButton = wb.galleryDeleteButton(wb.galleryRows()[0])
  const beforeDeleteConfirm = wb.requests.length
  await wb.clickEl(deleteButton)
  ok('deleting a figure with usedIn opens a custom confirmation listing the affected card and the restore caveat',
    wb.el('confirmBackdrop').hidden === false
    && wb.el('confirmTitle').textContent === '删除已插入笔记的图？'
    && wb.el('confirmList').textContent.includes('另一条目（thm-1.2）')
    && wb.el('confirmNote').textContent === '确认后立即移除笔记里的对应图块；回收站恢复只回图库，不自动放回笔记。'
    && wb.el('btnConfirmOk').textContent === '移除图块并删除'
    && wb.requests.length === beforeDeleteConfirm
    && wb.calls('POST', '/math-figure/trash').length === 0,
    { list: wb.el('confirmList').textContent, note: wb.el('confirmNote').textContent })
  ok('the confirmation is a custom dialog, not window.confirm',
    !inlineScript.includes('window.confirm') && !uiHtml.includes('window.confirm'))
  await wb.click('btnConfirmCancel')
  ok('cancelling the delete confirmation removes nothing from the note or the gallery',
    wb.el('confirmBackdrop').hidden === true
    && wb.requests.length === beforeDeleteConfirm
    && wb.galleryRows().length === 1
    && wb.el('figureTitle').textContent === '待插入的图')
  await wb.clickEl(deleteButton)
  await wb.click('btnConfirmOk')
  await wb.settle()
  const deleteFlow = wb.requests.slice(beforeDeleteConfirm)
  const deleteSteps = deleteFlow.map(request => `${request.method} ${new URL(request.path, 'http://localhost').pathname}`)
  const blockDelete = deleteFlow.find(request => request.method === 'POST' && new URL(request.path, 'http://localhost').pathname === '/pdfdesk/notebook')
  const trashPost = deleteFlow.find(request => request.method === 'POST' && new URL(request.path, 'http://localhost').pathname === '/math-figure/trash')
  ok('deleting an inserted figure removes its note block first and only then POSTs /trash',
    deleteSteps[0] === 'POST /pdfdesk/notebook'
    && deleteSteps[1] === 'POST /math-figure/trash'
    && blockDelete && blockDelete.body.action === 'delete-block'
    && trashPost && trashPost.body.book === 'book-a' && trashPost.body.code === 'c01' && trashPost.body.id === 'fig-insert-1',
    { steps: deleteSteps, blockBody: blockDelete && blockDelete.body, trashBody: trashPost && trashPost.body })
  ok('the delete-block body identifies the exact card and block id',
    blockDelete.body.book === 'book-a' && blockDelete.body.code === 'c01'
    && blockDelete.body.address === 'thm-1.2' && blockDelete.body.blockId === 'blk-new-1')
  ok('the selected figure is cleared from the stage/editor after deletion',
    wb.el('stageEmpty').hidden === false
    && wb.el('editorForm').hidden === true
    && wb.el('previewWrap').hidden === true
    && wb.el('preview').innerHTML === ''
    && wb.el('figureTitle').textContent === '还没有选中插图',
    { title: wb.el('figureTitle').textContent, empty: wb.el('stageEmpty').hidden })
  ok('deleting an inserted figure posts pdfdesk-ext:changed with the chapter context and the banner promises 5-minute restore',
    wb.parentMessages.some(message => message.data && message.data.type === 'pdfdesk-ext:changed'
      && message.data.payload.bookId === 'book-a' && message.data.payload.code === 'c01'
      && message.data.payload.address === 'thm-1.2')
    && wb.el('bannerText').textContent.includes('已移除笔记图块并移到回收站')
    && wb.el('bannerText').textContent.includes('5 分钟内可恢复')
    && wb.trashState().count === '1' && wb.trashState().label === '查看回收站，共 1 项'
    && wb.trashState().trashIconHidden === false && wb.trashState().backIconHidden === true
    && wb.galleryRows().length === 0,
    { banner: wb.el('bannerText').textContent, toggle: wb.trashState() })
  ok('the workbench never falls back to the legacy /delete endpoint',
    wb.calls('POST', '/math-figure/delete').length === 0 && wb.calls('DELETE', '/math-figure/delete').length === 0)

  // Trash view: server remainingMs countdown, restore, then re-insert.
  await wb.click('btnTrashToggle')
  ok('the trash toggle loads GET /trash and shows the server countdown and restore note',
    wb.calls('GET', '/math-figure/trash').length === 1
    && wb.trashRows().length === 1
    && wb.rowText(wb.trashRows()[0]).includes('待插入的图')
    && wb.trashRemaining(wb.trashRows()[0]).textContent === '剩余 5:00'
    && wb.el('galleryTitle').textContent === '回收站'
    && wb.el('galleryCount').textContent === '1 项'
    && wb.trashState().pressed === 'true' && wb.trashState().label === '返回本章图库'
    && wb.trashState().title === '返回本章图库'
    && wb.trashState().backIconHidden === false && wb.trashState().trashIconHidden === true
    && wb.trashState().count === '1' && wb.trashState().countHidden === true
    && wb.el('trashHint').hidden === false
    && wb.el('trashHint').textContent.includes('恢复只回图库，不自动放回笔记')
    && wb.el('trashList').hidden === false
    && wb.el('galleryList').hidden === true,
    { rows: wb.trashRows().length, remaining: wb.trashRemaining(wb.trashRows()[0])?.textContent })
  await wb.advance(1000)
  ok('the trash countdown ticks down from the server remainingMs (not from expiresAt / the local wall clock)',
    wb.trashRemaining(wb.trashRows()[0]).textContent === '剩余 4:59',
    wb.trashRemaining(wb.trashRows()[0]).textContent)
  await wb.advance(1000)
  ok('the countdown keeps ticking without any new request',
    wb.trashRemaining(wb.trashRows()[0]).textContent === '剩余 4:58'
    && wb.calls('GET', '/math-figure/trash').length === 1,
    wb.trashRemaining(wb.trashRows()[0]).textContent)
  const notebookBeforeRestore = wb.calls('POST', '/pdfdesk/notebook').length
  const beforeRestore = wb.requests.length
  await wb.clickEl(wb.trashRestoreButton(wb.trashRows()[0]))
  await wb.settle()
  const restoreFlow = wb.requests.slice(beforeRestore).map(request => `${request.method} ${new URL(request.path, 'http://localhost').pathname}`)
  ok('restoring POSTs /restore, refreshes both trash and gallery, and removes the item from the trash list',
    restoreFlow[0] === 'POST /math-figure/restore'
    && restoreFlow.includes('GET /math-figure/trash')
    && restoreFlow.includes('GET /math-figure/figures')
    && wb.calls('POST', '/math-figure/restore')[0].body.id === 'fig-insert-1'
    && wb.trashRows().length === 0
    && wb.el('trashEmpty').hidden === false
    && wb.el('trashEmpty').textContent.includes('回收站是空的')
    && wb.el('galleryCount').textContent === '0 项'
    && wb.el('bannerText').textContent.includes('已恢复到本章图库')
    && wb.el('bannerText').textContent.includes('不会自动放回笔记'),
    { flow: restoreFlow, banner: wb.el('bannerText').textContent })
  ok('restore never writes a note block',
    wb.calls('POST', '/pdfdesk/notebook').length === notebookBeforeRestore)
  await wb.click('btnTrashToggle')
  ok('switching back shows the restored figure in the gallery with the trash counter at zero',
    wb.el('galleryTitle').textContent === '本章图库'
    && wb.galleryRows().length === 1
    && wb.rowText(wb.galleryRows()[0]).includes('待插入的图')
    && wb.trashState().pressed === 'false' && wb.trashState().count === '0'
    && wb.trashState().countHidden === true && wb.trashState().trashIconHidden === false
    && wb.trashState().backIconHidden === true && wb.trashState().label === '查看回收站，共 0 项'
    && wb.el('trashList').hidden === true)
  await wb.clickEl(wb.galleryRowButton(wb.galleryRows()[0]))
  ok('a restored figure whose usedIn is empty can be inserted again even though its status is still confirmed',
    wb.el('figureTitle').textContent === '待插入的图'
    && wb.el('btnInsert').disabled === false
    && wb.el('btnInsert').textContent === '确认插入笔记'
    && !wb.el('insertNote').textContent.includes('已插入到')
    && wb.el('insertTargetNote').textContent.includes('另一条目（thm-1.2）'),
    { note: wb.el('insertNote').textContent, btn: wb.el('btnInsert').textContent })
  await wb.click('btnInsert')
  ok('re-inserting the restored figure asks for target confirmation again',
    wb.el('confirmBackdrop').hidden === false
    && wb.el('confirmList').textContent.includes('另一条目（thm-1.2）'))
  await wb.click('btnConfirmOk')
  await wb.settle()
  const addBlockPosts = wb.calls('POST', '/pdfdesk/notebook').filter(request => request.body.action === 'add-block')
  ok('the restored figure is inserted again at the same target with a fresh block id',
    addBlockPosts.length === 2
    && addBlockPosts[1].body.address === 'thm-1.2'
    && wb.el('btnInsert').disabled === true
    && wb.el('btnInsert').textContent === '已插入笔记'
    && wb.el('insertNote').textContent.includes('已插入到：另一条目（thm-1.2）'),
    { addBlock: addBlockPosts.map(request => request.body), note: wb.el('insertNote').textContent })
}

/* -------------------- a failed block removal aborts before /trash ----------- */

{
  const figureId = 'fig-linked-1'
  const linked = { ...draftFigure(figureId, '已插入的图'), status: 'confirmed' }
  let blocks = [
    { address: 'thm-1.1', blockId: 'blk-aaaaaaaa', title: '图' },
    { address: 'thm-1.2', blockId: 'blk-bbbbbbbb', title: '图' },
  ]
  const usedInNow = () => blocks.map(block => ({ ...block, cardTitle: (TARGETS.find(target => target.address === block.address) || {}).title || block.address }))
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [{ ...figureMeta(linked), usedIn: usedInNow() }], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: { ...linked, usedIn: usedInNow() } } }
    }
    if (request.method === 'POST' && url.pathname === '/pdfdesk/notebook') {
      if (request.body.action !== 'delete-block') return { status: 400, body: { ok: false, error: { message: '意外操作' } } }
      if (request.body.address === 'thm-1.2') {
        return { status: 500, body: { ok: false, error: { code: 'block-delete-failed', message: '图块删除服务异常' } } }
      }
      blocks = blocks.filter(block => !(block.address === request.body.address && block.blockId === request.body.blockId))
      return { status: 200, body: { ok: true } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      return { status: 200, body: { ok: true } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('a figure with two usedIn entries shows both inserted locations and disables the insert button',
    wb.el('btnInsert').disabled === true
    && wb.el('insertNote').textContent.includes('已插入到：')
    && wb.el('insertNote').textContent.includes('已知推出结论（thm-1.1）')
    && wb.el('insertNote').textContent.includes('另一条目（thm-1.2）'),
    wb.el('insertNote').textContent)
  await wb.clickEl(wb.galleryDeleteButton(wb.galleryRows()[0]))
  ok('the delete confirmation lists both affected cards before any request is sent',
    wb.el('confirmList').children.length === 2
    && wb.el('confirmList').textContent.includes('已知推出结论（thm-1.1）')
    && wb.el('confirmList').textContent.includes('另一条目（thm-1.2）')
    && wb.calls('POST', '/pdfdesk/notebook').length === 0
    && wb.calls('POST', '/math-figure/trash').length === 0,
    wb.el('confirmList').textContent)
  await wb.click('btnConfirmOk')
  await wb.settle()
  const notebookPosts = wb.calls('POST', '/pdfdesk/notebook')
  ok('blocks are removed one at a time in order and a failure stops before /trash is called',
    notebookPosts.length === 2
    && notebookPosts[0].body.address === 'thm-1.1' && notebookPosts[0].body.blockId === 'blk-aaaaaaaa'
    && notebookPosts[1].body.address === 'thm-1.2' && notebookPosts[1].body.blockId === 'blk-bbbbbbbb'
    && wb.calls('POST', '/math-figure/trash').length === 0,
    { notebook: notebookPosts.map(request => request.body), trash: wb.calls('POST', '/math-figure/trash').length })
  ok('a failed block removal keeps the figure in the gallery and says it was not moved to the trash',
    wb.el('bannerText').textContent.includes('移除笔记图块失败')
    && wb.el('bannerText').textContent.includes('图块删除服务异常')
    && wb.el('bannerText').textContent.includes('已移除 1 个图块')
    && wb.el('bannerText').textContent.includes('图稿仍在图库中，尚未移入回收站')
    && wb.galleryRows().length === 1
    && wb.el('figureTitle').textContent === '已插入的图',
    wb.el('bannerText').textContent)
  ok('the partially changed note is announced to the parent even though the figure stayed',
    wb.parentMessages.some(message => message.data && message.data.type === 'pdfdesk-ext:changed'
      && message.data.payload.bookId === 'book-a' && message.data.payload.code === 'c01'))
  ok('the gallery refresh syncs the remaining usedIn into the selected figure',
    wb.el('insertNote').textContent.includes('另一条目（thm-1.2）')
    && !wb.el('insertNote').textContent.includes('已知推出结论（thm-1.1）')
    && wb.el('btnInsert').disabled === true,
    wb.el('insertNote').textContent)
}

/* ---------- a 409 used-in-note from /trash fails safe and reveals usedIn ----- */

{
  let fresh = false
  const linked = { ...draftFigure('fig-stale-1', '被引用的图'), status: 'confirmed' }
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [{ ...figureMeta(linked), usedIn: fresh ? USED_ONE : [] }], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: { ...linked, usedIn: fresh ? USED_ONE : [] } } }
    }
    if (request.method === 'POST' && url.pathname === '/pdfdesk/notebook') {
      return { status: 409, body: { ok: false, error: { code: 'block-delete-unexpected', message: '不应调用 delete-block' } } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/trash') {
      fresh = true
      return { status: 409, body: { ok: false, error: { code: 'used-in-note', message: '这张图还插在笔记里，请先从笔记移除图块再删除' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.clickEl(wb.galleryDeleteButton(wb.galleryRows()[0]))
  ok('a 409 used-in-note from /trash is reported as a failure and never loses the figure',
    wb.calls('POST', '/math-figure/trash').length === 1
    && wb.el('bannerText').textContent.includes('这张图还插在笔记里')
    && wb.el('bannerText').textContent.includes('图稿仍在图库中')
    && wb.galleryRows().length === 1
    && wb.el('figureTitle').textContent === '被引用的图',
    { banner: wb.el('bannerText').textContent, rows: wb.galleryRows().length })
  ok('the refreshed gallery reveals the real usedIn, marks the row and requires confirmation on the next delete',
    wb.rowText(wb.galleryRows()[0]).includes('已插入笔记')
    && wb.calls('GET', '/math-figure/figures').length >= 2
    && wb.el('insertNote').textContent.includes('已插入到：已知推出结论（thm-1.1）'))
  await wb.clickEl(wb.galleryDeleteButton(wb.galleryRows()[0]))
  ok('after the refresh, deleting the referenced figure opens the confirmation instead of calling trash again',
    wb.el('confirmBackdrop').hidden === false
    && wb.calls('POST', '/math-figure/trash').length === 1
    && wb.calls('POST', '/pdfdesk/notebook').length === 0,
    { confirm: wb.el('confirmBackdrop').hidden, trash: wb.calls('POST', '/math-figure/trash').length })
}

/* --------------- a failed confirmed save keeps pendingConfirm / no duplicate -- */

{
  const figureId = 'fig-pending-1'
  let figure = draftFigure(figureId, '确认失败的图')
  let blocks = []
  let failConfirm = true
  const usedInNow = () => blocks.map(block => ({
    address: block.address,
    blockId: block.blockId,
    title: block.title,
    cardTitle: (TARGETS.find(target => target.address === block.address) || {}).title || block.address,
  }))
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [{ ...figureMeta(figure), usedIn: usedInNow() }], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: { ...figure, usedIn: usedInNow() } } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/save') {
      if (request.body.status === 'confirmed') {
        if (failConfirm) {
          failConfirm = false
          return { status: 500, body: { ok: false, error: { code: 'disk', message: '确认状态保存失败' } } }
        }
        figure = { ...figure, doc: request.body.doc, status: 'confirmed' }
        return { status: 200, body: { ok: true, figure: { ...figure, usedIn: usedInNow() } } }
      }
      figure = { ...figure, doc: request.body.doc, title: request.body.doc.title }
      return { status: 200, body: { ok: true, figure: { ...figure, usedIn: usedInNow() } } }
    }
    if (request.method === 'POST' && url.pathname === '/pdfdesk/notebook') {
      if (request.body.action === 'add-block') {
        blocks.push({ address: request.body.address, blockId: 'blk-pending-1', title: request.body.block.title, text: request.body.block.text })
        return { status: 200, body: { ok: true } }
      }
      return { status: 400, body: { ok: false, error: { message: '意外操作' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnInsert')
  await wb.click('btnConfirmOk')
  await wb.settle()
  ok('a failed confirmed-save keeps one pending record, says the block was already written and offers a retry',
    wb.el('bannerText').textContent.includes('保存“已确认”状态失败')
    && wb.el('btnInsert').textContent === '重试保存确认'
    && wb.el('btnInsert').disabled === false
    && wb.el('insertNote').textContent.includes('重试只会补存状态，不会重复插入')
    && wb.calls('POST', '/pdfdesk/notebook').length === 1
    && wb.calls('POST', '/math-figure/save').length === 2,
    { banner: wb.el('bannerText').textContent, btn: wb.el('btnInsert').textContent })
  const savesBeforeRetry = wb.calls('POST', '/math-figure/save').length
  await wb.click('btnInsert')
  await wb.settle()
  ok('retrying the confirmation skips the dialog, does not add a second block, and completes the insert',
    wb.el('confirmBackdrop').hidden === true
    && wb.calls('POST', '/pdfdesk/notebook').length === 1
    && wb.calls('POST', '/math-figure/save').length === savesBeforeRetry + 1
    && wb.el('btnInsert').disabled === true
    && wb.el('btnInsert').textContent === '已插入笔记'
    && wb.el('insertNote').textContent.includes('已插入到：已知推出结论（thm-1.1）'),
    { saves: wb.calls('POST', '/math-figure/save').length, note: wb.el('insertNote').textContent })
}

/* --------------------- trash expiry: countdown reaches zero, auto-removed ---- */

{
  let trashReads = 0
  const expiredMeta = { id: 'fig-exp-1', kind: 'argument', title: '快过期的图', status: 'draft', deletedAt: 1, expiresAt: 2, remainingMs: 2500 }
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: trashReads >= 2 ? 0 : 1 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/trash') {
      trashReads += 1
      if (trashReads >= 2) return { status: 200, body: { ok: true, items: [], ttlMs: 300000 } }
      return { status: 200, body: { ok: true, items: [expiredMeta], ttlMs: 300000 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('an unexpired trash count from /figures shows on the gallery toggle',
    wb.trashState().count === '1' && wb.trashState().label === '查看回收站，共 1 项'
    && wb.trashState().countHidden === false && wb.trashState().pressed === 'false')
  await wb.click('btnTrashToggle')
  ok('the trash row starts from the server remainingMs (2.5s shows as 0:03)',
    wb.trashRows().length === 1
    && wb.trashRemaining(wb.trashRows()[0]).textContent === '剩余 0:03',
    wb.trashRemaining(wb.trashRows()[0])?.textContent)
  await wb.advance(2000)
  ok('the countdown is still visible just before expiry',
    wb.trashRows().length === 1
    && wb.trashRemaining(wb.trashRows()[0]).textContent === '剩余 0:01',
    wb.trashRemaining(wb.trashRows()[0])?.textContent)
  await wb.advance(1000)
  ok('an expired row is removed automatically, the empty state appears and the server lists are refreshed',
    wb.trashRows().length === 0
    && wb.el('trashEmpty').hidden === false
    && wb.el('trashEmpty').textContent.includes('回收站是空的')
    && wb.el('galleryCount').textContent === '0 项'
    && wb.calls('GET', '/math-figure/trash').length === 2
    && wb.calls('GET', '/math-figure/figures').length === 2,
    { rows: wb.trashRows().length, trashGets: wb.calls('GET', '/math-figure/trash').length, figureGets: wb.calls('GET', '/math-figure/figures').length })
  ok('the trash ticker stops once the trash is empty', wb.clock.pending() === 0, { timers: wb.clock.pending() })
  await wb.click('btnTrashToggle')
  ok('after expiry the gallery toggle reads an empty trash count and hides the badge',
    wb.trashState().count === '0' && wb.trashState().countHidden === true
    && wb.trashState().label === '查看回收站，共 0 项'
    && wb.trashState().pressed === 'false' && wb.trashState().trashIconHidden === false
    && wb.trashState().backIconHidden === true && wb.el('galleryTitle').textContent === '本章图库')
}

/* --------------------------------- AI choice: pinned / follow / malformed ---- */

{
  let phase = 'generating'
  const completed = draftFigure(JOB_ID, '模型生成的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: phase === 'done' ? [figureMeta(completed)] : [], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      const revise = typeof request.body.instruction === 'string' && request.body.instruction !== ''
      return {
        status: 202,
        body: {
          ok: true,
          jobId: JOB_ID,
          job: acceptedJob({ mode: revise ? 'revise' : 'new', instruction: revise ? request.body.instruction : '' }),
          figure: placeholderMeta(JOB_ID),
        },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (phase === 'done') return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(completed) } }
      return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  }, { storage: { 'pdfdesk:ai:figure': JSON.stringify({ mode: 'pinned', provider: 'provider-x', model: 'model-y' }) } })
  await wb.open(CARD_PAYLOAD)
  ok('opening a card context preselects the card address when it is a target, with logic/commutative enabled',
    wb.el('targetSelect').value === 'thm-1.1'
    && wb.el('btnArgument').disabled === false
    && wb.el('btnCommutative').disabled === false)
  await wb.click('btnArgument')
  const newChoice = wb.calls('POST', '/math-figure/generate')[0]?.body.choice
  ok('a pinned AI figure model is sent as choice on the new-generation request',
    newChoice && newChoice.mode === 'pinned' && newChoice.provider === 'provider-x' && newChoice.model === 'model-y',
    newChoice)
  phase = 'done'
  await wb.advance(1200)
  wb.el('instructionInput').value = '把标题改得更短'
  await wb.submit('reviseForm')
  const revisePost = wb.calls('POST', '/math-figure/generate')[1]
  ok('the same pinned choice is sent on the revision request too',
    revisePost && revisePost.body.choice
    && revisePost.body.choice.mode === 'pinned'
    && revisePost.body.choice.provider === 'provider-x'
    && revisePost.body.choice.model === 'model-y',
    revisePost && revisePost.body.choice)
}
{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 202, body: { ok: true, jobId: JOB_ID, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    return undefined
  }, { storage: { 'pdfdesk:ai:figure': '{not-json' } })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnArgument')
  const choice = wb.calls('POST', '/math-figure/generate')[0]?.body.choice
  ok('a malformed stored choice falls back to {mode:"follow"} without failing generation',
    choice && choice.mode === 'follow' && choice.provider === undefined && wb.el('stageLoading').hidden === false,
    choice)
}
{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 202, body: { ok: true, jobId: JOB_ID, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
    }
    return undefined
  }, { storage: { 'pdfdesk:ai:figure': JSON.stringify({ mode: 'pinned', provider: 'provider-x', model: '   ' }) } })
  await wb.open(CARD_PAYLOAD)
  await wb.click('btnArgument')
  const choice = wb.calls('POST', '/math-figure/generate')[0]?.body.choice
  ok('a pinned choice with an empty provider/model falls back to follow',
    choice && choice.mode === 'follow' && choice.provider === undefined,
    choice)
}

/* ---------------------------- preview zoom: relative, resets, accessible ---- */

{
  const SVG2 = SVG.replace('A → B', 'C → D')
  const first = draftFigure('fig-zoom-1', '缩放第一张')
  const second = { ...draftFigure('fig-zoom-2', '缩放第二张'), svg: SVG2 }
  const byId = id => (id === second.id ? second : first)
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(second)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: byId(url.searchParams.get('id')) } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const svgNode = () => wb.el('preview').querySelector('svg')
  ok('the selected figure starts at 100% fit: minus/fit disabled, plus enabled, with aria/title labels',
    wb.el('zoomPercent').textContent === '100%'
    && svgNode().style.width === '100%'
    && svgNode().style.maxWidth === '100%'
    && wb.el('preview').classList.contains('is-zoomed') === false
    && wb.el('btnZoomOut').disabled === true && wb.el('btnZoomFit').disabled === true && wb.el('btnZoomIn').disabled === false
    && wb.el('btnZoomIn').getAttribute('aria-label').includes('放大预览') && wb.el('btnZoomIn').getAttribute('aria-label').includes('Ctrl+=')
    && wb.el('btnZoomIn').title.includes('放大预览') && wb.el('btnZoomIn').title.includes('Ctrl+=')
    && wb.el('btnZoomOut').getAttribute('aria-label').includes('缩小预览') && wb.el('btnZoomOut').getAttribute('aria-label').includes('Ctrl+-')
    && wb.el('btnZoomOut').title.includes('缩小预览') && wb.el('btnZoomOut').title.includes('Ctrl+-')
    && wb.el('btnZoomFit').getAttribute('aria-label').includes('适应宽度') && wb.el('btnZoomFit').getAttribute('aria-label').includes('F')
    && wb.el('btnZoomFit').title.includes('适应宽度') && wb.el('btnZoomFit').title.includes('0')
    && wb.el('btnZoomIn').getAttribute('aria-keyshortcuts').includes('Control+=')
    && wb.el('zoomPercent').getAttribute('aria-live') === 'polite',
    { percent: wb.el('zoomPercent').textContent, width: svgNode().style.width })
  ok('the preview SVG markup is the trusted renderer output, unchanged by the zoom controls',
    wb.el('preview').innerHTML === SVG)
  await wb.click('btnZoomIn')
  ok('zooming in scales the SVG to 125% of the fit width, marks the preview scrollable and leaves the SVG content untouched',
    wb.el('zoomPercent').textContent === '125%'
    && svgNode().style.width === '125%'
    && svgNode().style.maxWidth === 'none'
    && wb.el('preview').classList.contains('is-zoomed') === true
    && wb.el('preview').innerHTML === SVG
    && wb.el('btnZoomOut').disabled === false
    && wb.el('btnZoomFit').disabled === false,
    { percent: wb.el('zoomPercent').textContent, width: svgNode().style.width, cls: wb.el('preview').className })
  for (let i = 0; i < 8; i += 1) await wb.click('btnZoomIn')
  ok('zoom is capped at 400% and the plus button disables at the cap',
    wb.el('zoomPercent').textContent === '400%'
    && svgNode().style.width === '400%'
    && wb.el('btnZoomIn').disabled === true,
    wb.el('zoomPercent').textContent)
  await wb.click('btnZoomOut')
  ok('zooming out steps back to 300% and re-enables the plus button',
    wb.el('zoomPercent').textContent === '300%'
    && wb.el('btnZoomIn').disabled === false)
  await wb.click('btnZoomFit')
  ok('fit resets to 100%, restores max-width and removes the scroll class',
    wb.el('zoomPercent').textContent === '100%'
    && svgNode().style.width === '100%'
    && svgNode().style.maxWidth === '100%'
    && wb.el('preview').classList.contains('is-zoomed') === false
    && wb.el('btnZoomOut').disabled === true && wb.el('btnZoomFit').disabled === true)
  await wb.click('btnZoomIn')
  await wb.click('btnZoomIn')
  ok('two steps land at 150% before switching figures', wb.el('zoomPercent').textContent === '150%')
  await wb.clickEl(wb.galleryRowButton(wb.galleryRows()[1]))
  ok('switching to another figure resets the zoom to 100% fit and swaps in its SVG',
    wb.el('figureTitle').textContent === '缩放第二张'
    && wb.el('zoomPercent').textContent === '100%'
    && wb.el('preview').classList.contains('is-zoomed') === false
    && wb.el('preview').innerHTML === SVG2
    && svgNode().style.width === '100%'
    && wb.el('btnZoomOut').disabled === true,
    { percent: wb.el('zoomPercent').textContent, title: wb.el('figureTitle').textContent })
  await wb.click('btnZoomIn')
  await wb.clickEl(wb.galleryRowButton(wb.galleryRows()[1]))
  ok('re-selecting the same figure also resets the zoom to fit',
    wb.el('zoomPercent').textContent === '100%'
    && wb.el('preview').classList.contains('is-zoomed') === false
    && wb.el('btnZoomOut').disabled === true,
    wb.el('zoomPercent').textContent)
  ok('the preview pane keeps overflow:auto and has a dedicated zoomed layout so the left/top edge stays reachable',
    /\.preview \{[^}]*overflow: auto;/u.test(uiHtml)
    && /\.preview\.is-zoomed \{/u.test(uiHtml)
    && /\.preview-tools \{/u.test(uiHtml))
}

/* ------------------------- preview keyboard shortcuts: zoom, fit, pan ---- */

{
  const first = draftFigure('fig-keys-1', '快捷键预览图')
  const second = draftFigure('fig-keys-2', '第二张快捷键图')
  let releaseSecond = null
  const secondGate = new Promise(resolve => { releaseSecond = resolve })
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(second)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      if (id === second.id) return secondGate.then(() => ({ status: 200, body: { ok: true, figure: second } }))
      return { status: 200, body: { ok: true, figure: first } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const preview = wb.el('preview')
  const svgNode = () => preview.querySelector('svg')
  const percent = () => wb.el('zoomPercent').textContent

  ok('the zoom toolbar names its shortcuts in titles/aria-label/aria-keyshortcuts and shows a short switching hint',
    wb.el('btnZoomIn').title.includes('放大预览') && wb.el('btnZoomIn').title.includes('Ctrl+=')
    && wb.el('btnZoomIn').getAttribute('aria-label').includes('放大预览')
    && wb.el('btnZoomIn').getAttribute('aria-keyshortcuts').includes('Control+=')
    && wb.el('btnZoomOut').title.includes('缩小预览') && wb.el('btnZoomOut').title.includes('Ctrl+-')
    && wb.el('btnZoomOut').getAttribute('aria-keyshortcuts').includes('Control+-')
    && wb.el('btnZoomFit').title.includes('适应宽度') && wb.el('btnZoomFit').title.includes('0')
    && wb.el('btnZoomFit').getAttribute('aria-keyshortcuts').includes('F')
    && wb.el('zoomHint').title.includes('方向键平移')
    && wb.el('zoomHint').title.includes('Ctrl+滚轮缩放')
    && wb.el('zoomHint').title.includes('Shift+滚轮左右滚动')
    && /id="zoomHint"[^>]*>\+ \/ − \/ Ctrl\+滚轮 缩放 · 0 \/ F 适应 · 方向键 \/ 滚轮平移 · Shift\+滚轮左右 · Home 回左上</u.test(uiHtml)
    && /id="preview"[^>]*title="Ctrl\+滚轮缩放；滚轮上下滚动；Shift\+滚轮左右滚动"/u.test(uiHtml)
    && /\.preview-tools \{[^}]*flex-wrap: wrap;/u.test(uiHtml)
    && /\.zoom-hint \{[^}]*overflow-wrap: anywhere;/u.test(uiHtml)
    && /\.zoom-hint \{ display: none; \}/u.test(uiHtml),
    { hint: wb.el('zoomHint').title, title: wb.el('btnZoomIn').title })

  const ctrlEquals = await wb.keydown('=', { ctrlKey: true })
  ok('Ctrl+= zooms one step in (100% → 125%) and prevents the browser page zoom',
    percent() === '125%' && svgNode().style.width === '125%'
    && wb.el('preview').classList.contains('is-zoomed') === true
    && ctrlEquals.defaultPrevented === true,
    { percent: percent(), prevented: ctrlEquals.defaultPrevented })
  const plainPlus = await wb.keydown('+')
  ok('the plain + key takes another step (125% → 150%)',
    percent() === '150%' && svgNode().style.width === '150%' && plainPlus.defaultPrevented === true,
    percent())

  preview.scrollLeft = 100
  preview.scrollTop = 60
  const right = await wb.keydown('ArrowRight')
  const afterRight = [preview.scrollLeft, preview.scrollTop]
  const down = await wb.keydown('ArrowDown')
  const afterDown = [preview.scrollLeft, preview.scrollTop]
  const left = await wb.keydown('ArrowLeft')
  const afterLeft = [preview.scrollLeft, preview.scrollTop]
  const up = await wb.keydown('ArrowUp')
  ok('arrow keys pan a zoomed preview by 72px per press and prevent the page from scrolling',
    right.defaultPrevented && down.defaultPrevented && left.defaultPrevented && up.defaultPrevented
    && afterRight[0] === 172 && afterRight[1] === 60
    && afterDown[0] === 172 && afterDown[1] === 132
    && afterLeft[0] === 100 && afterLeft[1] === 132
    && preview.scrollLeft === 100 && preview.scrollTop === 60,
    { afterRight, afterDown, afterLeft, afterUp: [preview.scrollLeft, preview.scrollTop] })

  const home = await wb.keydown('Home')
  ok('Home returns the zoomed preview to its top-left corner',
    home.defaultPrevented === true && preview.scrollLeft === 0 && preview.scrollTop === 0)

  const scrollCalls = []
  preview.scrollBy = options => {
    scrollCalls.push(options)
    preview.scrollLeft += options.left || 0
    preview.scrollTop += options.top || 0
  }
  const downBy = await wb.keydown('ArrowDown')
  ok('pan prefers scrollBy when the preview provides it, with the same 72px step',
    downBy.defaultPrevented === true && scrollCalls.length === 1
    && scrollCalls[0].left === 0 && scrollCalls[0].top === 72
    && preview.scrollTop === 72,
    scrollCalls)
  delete preview.scrollBy

  preview.scrollLeft = 40
  preview.scrollTop = 30
  const zero = await wb.keydown('0')
  ok('0 fits back to 100%, restores max-width and clears both scroll offsets',
    zero.defaultPrevented === true && percent() === '100%'
    && svgNode().style.width === '100%' && svgNode().style.maxWidth === '100%'
    && preview.scrollLeft === 0 && preview.scrollTop === 0
    && wb.el('preview').classList.contains('is-zoomed') === false
    && wb.el('btnZoomOut').disabled === true && wb.el('btnZoomFit').disabled === true,
    { percent: percent(), left: preview.scrollLeft, top: preview.scrollTop })

  const idleRight = await wb.keydown('ArrowRight')
  const idleHome = await wb.keydown('Home')
  ok('at 100% fit the arrow keys and Home are left alone and nothing scrolls',
    idleRight.defaultPrevented === false && idleHome.defaultPrevented === false
    && preview.scrollLeft === 0 && preview.scrollTop === 0)
  const enter = await wb.keydown('Enter')
  const space = await wb.keydown(' ')
  const tab = await wb.keydown('Tab')
  ok('Enter, Space and Tab are never intercepted by the preview shortcuts',
    enter.defaultPrevented === false && space.defaultPrevented === false && tab.defaultPrevented === false
    && percent() === '100%')

  await wb.keydown('+')
  await wb.keydown('+')
  const ctrlZero = await wb.keydown('0', { ctrlKey: true })
  const ctrlF = await wb.keydown('f', { ctrlKey: true })
  const altF = await wb.keydown('f', { altKey: true })
  ok('0 and F stay reserved for the browser when Ctrl/Meta/Alt is held (zoom stays at 150%)',
    ctrlZero.defaultPrevented === false && ctrlF.defaultPrevented === false && altF.defaultPrevented === false
    && percent() === '150%',
    { percent: percent() })
  preview.scrollLeft = 30
  preview.scrollTop = 20
  const bigF = await wb.keydown('F')
  ok('F fits like 0 and resets the zoom/scroll state',
    bigF.defaultPrevented === true && percent() === '100%'
    && preview.scrollLeft === 0 && preview.scrollTop === 0
    && wb.el('preview').classList.contains('is-zoomed') === false)

  for (let i = 0; i < 10; i += 1) await wb.keydown('+')
  ok('keyboard zoom-in stops at the 400% cap and the plus button disables',
    percent() === '400%' && svgNode().style.width === '400%' && wb.el('btnZoomIn').disabled === true,
    percent())
  const atCap = await wb.keydown('+')
  ok('one more + at the cap is a no-op', percent() === '400%' && atCap.defaultPrevented === true)
  for (let i = 0; i < 12; i += 1) await wb.keydown('-')
  ok('keyboard zoom-out stops at the 100% floor and the minus/fit buttons disable',
    percent() === '100%' && wb.el('btnZoomOut').disabled === true && wb.el('btnZoomFit').disabled === true,
    percent())
  const atFloor = await wb.keydown('-')
  ok('one more - at 100% is a no-op', percent() === '100%' && atFloor.defaultPrevented === true)

  await wb.keydown('+')
  await wb.keydown('+')
  preview.scrollLeft = 100
  preview.scrollTop = 80
  const editableZoom = [
    await wb.keydown('=', { ctrlKey: true, target: wb.el('titleInput') }),
    await wb.keydown('-', { target: wb.el('docInput') }),
    await wb.keydown('0', { target: wb.el('targetSelect') }),
    await wb.keydown('F', { target: { tagName: 'DIV', isContentEditable: true } }),
  ]
  ok('typing in inputs, textareas, selects and contenteditable never triggers zoom shortcuts',
    editableZoom.every(event => event.defaultPrevented === false)
    && percent() === '150%' && wb.el('preview').classList.contains('is-zoomed') === true,
    { percent: percent(), prevented: editableZoom.map(event => event.defaultPrevented) })
  const editablePan = [
    await wb.keydown('ArrowRight', { target: wb.el('titleInput') }),
    await wb.keydown('ArrowDown', { target: wb.el('docInput') }),
    await wb.keydown('Home', { target: wb.el('instructionInput') }),
  ]
  ok('form fields keep their arrow and Home keys while the preview is zoomed',
    editablePan.every(event => event.defaultPrevented === false)
    && preview.scrollLeft === 100 && preview.scrollTop === 80,
    { left: preview.scrollLeft, top: preview.scrollTop })

  await wb.click('btnInsert')
  ok('the insert confirmation dialog opens while the preview is zoomed and scrolled',
    wb.el('confirmBackdrop').hidden === false && percent() === '150%')
  const confirmZoom = await wb.keydown('=', { target: wb.el('btnConfirmOk'), ctrlKey: true })
  const confirmPan = await wb.keydown('ArrowRight')
  const confirmFit = await wb.keydown('0')
  ok('while a confirm dialog is open, zoom and pan shortcuts do nothing',
    confirmZoom.defaultPrevented === false && confirmPan.defaultPrevented === false && confirmFit.defaultPrevented === false
    && percent() === '150%' && preview.scrollLeft === 100 && preview.scrollTop === 80
    && wb.el('confirmBackdrop').hidden === false,
    { percent: percent(), left: preview.scrollLeft, top: preview.scrollTop })
  await wb.keydown('Escape')
  ok('Escape still only closes the confirm dialog and leaves the zoom untouched',
    wb.el('confirmBackdrop').hidden === true && percent() === '150%')
  const afterConfirm = await wb.keydown('0')
  ok('preview shortcuts work again once the dialog is closed',
    afterConfirm.defaultPrevented === true && percent() === '100%'
    && preview.scrollLeft === 0 && preview.scrollTop === 0)

  await wb.keydown('+')
  await wb.clickEl(wb.galleryRowButton(wb.galleryRows()[1]))
  ok('clicking another gallery row hides the preview while its figure is loading',
    wb.el('previewWrap').hidden === true && wb.el('stageLoading').hidden === false
    && wb.el('figureTitle').textContent === '正在载入图稿')
  const whileHidden = await wb.keydown('+')
  ok('shortcuts are ignored while the preview is hidden by a pending selection',
    whileHidden.defaultPrevented === false && percent() === '125%',
    { percent: percent(), prevented: whileHidden.defaultPrevented })
  releaseSecond()
  await wb.settle()
  ok('the deferred selection ends on the second figure at 100% fit',
    wb.el('figureTitle').textContent === '第二张快捷键图' && percent() === '100%'
    && wb.el('previewWrap').hidden === false
    && wb.el('preview').classList.contains('is-zoomed') === false)
}

/* ------------------------- preview mouse wheel: zoom and panning ---------- */

{
  const figure = draftFigure('fig-wheel-1', '滚轮预览图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(figure)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const preview = wb.el('preview')
  const percent = () => wb.el('zoomPercent').textContent

  // A fit preview with no scrollable extent leaves the wheel to the page.
  preview.scrollWidth = 0
  preview.clientWidth = 0
  preview.scrollHeight = 0
  preview.clientHeight = 0
  const fitWheel = await wb.wheel({ deltaY: 120 })
  ok('plain wheel over a fit preview without overflow is left to the page',
    fitWheel.defaultPrevented === false && percent() === '100%')
  const altWheel = await wb.wheel({ deltaY: -100, altKey: true })
  ok('Alt+wheel is not hijacked', altWheel.defaultPrevented === false && percent() === '100%')

  const ctrlIn = await wb.wheel({ deltaY: -100, ctrlKey: true })
  ok('Ctrl+wheel up zooms one step in, cancels browser page zoom and marks the preview zoomed',
    ctrlIn.defaultPrevented === true && percent() === '125%'
    && preview.classList.contains('is-zoomed') === true)
  const ctrlOut = await wb.wheel({ deltaY: 100, ctrlKey: true })
  ok('Ctrl+wheel down zooms one step out back to fit',
    ctrlOut.defaultPrevented === true && percent() === '100%'
    && preview.classList.contains('is-zoomed') === false)

  const tiny1 = await wb.wheel({ deltaY: -15, ctrlKey: true })
  const tiny1Percent = percent()
  const tiny2 = await wb.wheel({ deltaY: -15, ctrlKey: true })
  const tiny2Percent = percent()
  const tiny3 = await wb.wheel({ deltaY: -15, ctrlKey: true })
  ok('small trackpad Ctrl+wheel deltas accumulate, then take exactly one zoom step',
    tiny1.defaultPrevented && tiny2.defaultPrevented && tiny3.defaultPrevented
    && tiny1Percent === '100%' && tiny2Percent === '100%' && percent() === '125%',
    { tiny1Percent, tiny2Percent, percent: percent() })
  await wb.wheel({ deltaY: 100, ctrlKey: true })
  const lineWheel = await wb.wheel({ deltaY: -3, deltaMode: 1, ctrlKey: true })
  ok('line-mode Ctrl+wheel deltas normalize to one zoom step',
    lineWheel.defaultPrevented === true && percent() === '125%', percent())
  await wb.keydown('+')
  ok('one more + reaches 150% for the wheel panning checks', percent() === '150%', percent())

  preview.scrollLeft = 100
  preview.scrollTop = 100
  preview.scrollWidth = 1800
  preview.clientWidth = 900
  preview.scrollHeight = 1800
  preview.clientHeight = 500
  const downWheel = await wb.wheel({ deltaY: 120 })
  ok('plain wheel down scrolls a zoomed preview vertically and cancels page scroll',
    downWheel.defaultPrevented === true && preview.scrollLeft === 100 && preview.scrollTop === 220,
    { left: preview.scrollLeft, top: preview.scrollTop })
  const upWheel = await wb.wheel({ deltaY: -50 })
  ok('plain wheel up scrolls back up without moving sideways',
    upWheel.defaultPrevented === true && preview.scrollLeft === 100 && preview.scrollTop === 170,
    { left: preview.scrollLeft, top: preview.scrollTop })
  const shiftWheel = await wb.wheel({ deltaY: 100, shiftKey: true })
  ok('Shift+wheel scrolls a zoomed preview horizontally (deltaY), leaving scrollTop alone',
    shiftWheel.defaultPrevented === true && preview.scrollLeft === 200 && preview.scrollTop === 170,
    { left: preview.scrollLeft, top: preview.scrollTop })
  const shiftDx = await wb.wheel({ deltaX: -40, shiftKey: true })
  ok('Shift+wheel also accepts a horizontal delta',
    shiftDx.defaultPrevented === true && preview.scrollLeft === 160 && preview.scrollTop === 170,
    { left: preview.scrollLeft, top: preview.scrollTop })
  const naturalDx = await wb.wheel({ deltaX: 30 })
  ok('a trackpad horizontal delta pans without Shift when zoomed',
    naturalDx.defaultPrevented === true && preview.scrollLeft === 190 && preview.scrollTop === 170,
    { left: preview.scrollLeft, top: preview.scrollTop })

  await wb.keydown('0')
  preview.scrollWidth = 0
  preview.clientWidth = 0
  preview.scrollHeight = 0
  preview.clientHeight = 0
  preview.scrollLeft = 0
  preview.scrollTop = 0
  const fitShift = await wb.wheel({ deltaY: 100, shiftKey: true })
  ok('Shift+wheel at fit with no horizontal overflow is not hijacked',
    fitShift.defaultPrevented === false && percent() === '100%')

  await wb.click('btnInsert')
  const confirmWheel = await wb.wheel({ deltaY: -100, ctrlKey: true })
  ok('wheel shortcuts do nothing while a confirm dialog is open',
    wb.el('confirmBackdrop').hidden === false && confirmWheel.defaultPrevented === false
    && percent() === '100%')
  await wb.keydown('Escape')
  ok('closing the confirm dialog restores wheel zoom',
    wb.el('confirmBackdrop').hidden === true
    && (await wb.wheel({ deltaY: -100, ctrlKey: true })).defaultPrevented === true
    && percent() === '125%')
}

{
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
    }
    return undefined
  })
  await wb.open(GALLERY_PAYLOAD)
  const ignored = []
  for (const key of ['=', '+', '-', '0', 'f', 'F', 'Home', 'ArrowRight', 'ArrowUp', ' ']) ignored.push(await wb.keydown(key))
  ok('with no figure (empty preview) zoom and pan shortcuts do nothing and are not prevented',
    wb.el('previewWrap').hidden === true && wb.el('stageEmpty').hidden === false
    && ignored.every(event => event.defaultPrevented === false)
    && wb.el('zoomPercent').textContent !== '125%',
    ignored.map(event => event.defaultPrevented))
}

/* -------------- figure-card deep link: gallery load selects the figure ---- */

{
  const first = draftFigure('fig-open-1', '同地址的旧草稿')
  const requested = { ...draftFigure('fig-open-2', '被点击的图卡'), address: 'thm-1.2' }
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(requested)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      return { status: 200, body: { ok: true, figure: id === requested.id ? requested : first } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { message: 'opening must not generate' } } }
    }
    return undefined
  })
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', text: '插图', figureId: `  ${requested.id}  ` })
  const figureGets = wb.calls('GET', '/math-figure/figure')
  ok('a figure-card open loads the gallery and selects exactly the requested figure (trimmed figureId)',
    figureGets.length === 1
    && new URL(figureGets[0].path, 'http://localhost').searchParams.get('id') === requested.id
    && wb.el('figureTitle').textContent === '被点击的图卡'
    && wb.el('previewWrap').hidden === false
    && wb.galleryRowButton(wb.galleryRows()[1]).classList.contains('is-active') === true
    && wb.galleryRowButton(wb.galleryRows()[0]).classList.contains('is-active') === false,
    { ids: figureGets.map(request => request.path), title: wb.el('figureTitle').textContent })
  ok('the figure-card open never generates and never auto-picks another draft at the same address',
    wb.calls('POST', '/math-figure/generate').length === 0
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.el('stageEmpty').hidden === true,
    wb.requests.map(request => `${request.method} ${request.path}`))
  ok('the figure-card open defaults the target entry to context.address (not the figure address) and keeps it usable',
    wb.el('targetSelect').value === 'thm-1.1' && wb.el('btnArgument').disabled === false
    && wb.el('targetHint').textContent.includes('写到这个条目'),
    { target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
  ok('the figure-card open lands on the gallery view',
    wb.el('galleryList').hidden === false && wb.el('trashList').hidden === true
    && wb.el('galleryTitle').textContent === '本章图库')

  // figureId must not become part of the context identity: a later same-card
  // gallery replay keeps the preview, reader zoom and chosen target.
  await wb.keydown('+')
  await wb.setTarget('thm-1.2')
  await wb.open({ ...GALLERY_PAYLOAD, address: 'thm-1.1' })
  ok('figureId stays a deep-link target, not context identity: a same-card gallery replay keeps preview, zoom and target',
    wb.el('figureTitle').textContent === '被点击的图卡'
    && wb.el('zoomPercent').textContent === '125%'
    && wb.el('targetSelect').value === 'thm-1.2'
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.signalsAborted() === 0,
    {
      title: wb.el('figureTitle').textContent,
      zoom: wb.el('zoomPercent').textContent,
      target: wb.el('targetSelect').value,
    })
}

{
  let jobPhase = 'generating'
  const completed = draftFigure(JOB_ID, '生成中的图被点开')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = jobPhase === 'generating' ? [placeholderMeta(JOB_ID)] : [figureMeta(completed)]
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(completed) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { message: 'reattach must not generate' } } }
    }
    return undefined
  })
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: JOB_ID })
  ok('a figure-card open pointing at a generating placeholder re-attaches to its job instead of calling /figure',
    wb.el('stageLoading').hidden === false && wb.el('loadingLabel').textContent === '正在生成逻辑图'
    && wb.el('previewWrap').hidden === true
    && wb.calls('GET', '/math-figure/figure').length === 0
    && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.calls('GET', '/math-figure/job').length === 0,
    { requests: wb.requests.map(request => `${request.method} ${request.path}`) })
  jobPhase = 'done'
  await wb.advance(1200)
  ok('the re-attached generating figure finishes into its preview without generating again',
    wb.el('figureTitle').textContent === '生成中的图被点开'
    && wb.el('previewWrap').hidden === false
    && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.calls('GET', '/math-figure/job').length === 1,
    { title: wb.el('figureTitle').textContent, jobs: wb.calls('GET', '/math-figure/job').length })
}

{
  const first = draftFigure('fig-gone-1', '同地址的旧图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: first } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { message: 'missing figure must not generate' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('the logic entry first shows the existing draft at the card address', wb.el('figureTitle').textContent === '同地址的旧图')
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: 'fig-does-not-exist' })
  ok('a missing figure in the same context shows a clear banner, drops the old preview and never generates',
    wb.el('banner').hidden === false
    && wb.el('bannerText').textContent === '找不到这张图，可能已删除或不在本章图库。'
    && wb.el('figureTitle').textContent === '还没有选中插图'
    && wb.el('previewWrap').hidden === true && wb.el('stageEmpty').hidden === false
    && wb.el('preview').children.length === 0
    && wb.el('preview').innerHTML === ''
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('targetSelect').value === 'thm-1.1',
    {
      banner: wb.el('bannerText').textContent,
      title: wb.el('figureTitle').textContent,
      previewHidden: wb.el('previewWrap').hidden,
      target: wb.el('targetSelect').value,
    })
  const ignored = await wb.keydown('+')
  ok('after a missing figure no preview shortcuts are active',
    ignored.defaultPrevented === false && wb.el('zoomPercent').textContent === '100%')

  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', address: 'thm-1.2', figureId: 'fig-gone-fresh' })
  ok('on a fresh context a missing figure also ends on an empty stage with the banner and no /figure or generate',
    wb.el('banner').hidden === false
    && wb.el('bannerText').textContent === '找不到这张图，可能已删除或不在本章图库。'
    && wb.el('figureTitle').textContent === '还没有选中插图'
    && wb.el('previewWrap').hidden === true && wb.el('stageEmpty').hidden === false
    && wb.el('targetSelect').value === 'thm-1.2'
    && wb.calls('GET', '/math-figure/figure').length === 1
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { title: wb.el('figureTitle').textContent, target: wb.el('targetSelect').value })
}

{
  const first = draftFigure('fig-fallback-1', '逻辑图入口旧草稿')
  const other = { ...draftFigure('fig-fallback-2', '另一个地址的图'), address: 'thm-1.2' }
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(other)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      return { status: 200, body: { ok: true, figure: id === other.id ? other : first } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { message: 'fallback must not generate' } } }
    }
    return undefined
  })
  await wb.open({ ...GALLERY_PAYLOAD, figureId: 42 })
  ok('a gallery action with a malformed figureId keeps the calm gallery behaviour: no auto-select, no generate',
    wb.el('stageEmpty').hidden === false && wb.el('figureTitle').textContent === '还没有选中插图'
    && wb.galleryRows().length === 2
    && wb.calls('GET', '/math-figure/figure').length === 0
    && wb.calls('POST', '/math-figure/generate').length === 0)
  await wb.open({ ...CARD_PAYLOAD, figureId: other.id })
  ok('a logic action ignores a stray figureId and resumes by address/kind as before',
    wb.el('figureTitle').textContent === '逻辑图入口旧草稿'
    && wb.calls('GET', '/math-figure/figure').length === 1
    && new URL(wb.calls('GET', '/math-figure/figure')[0].path, 'http://localhost').searchParams.get('id') === first.id
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { title: wb.el('figureTitle').textContent })
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', address: 'thm-9.9', figureId: other.id })
  ok('a figure-card open whose context address is not a target falls back to the existing empty-target rule and hint',
    wb.el('figureTitle').textContent === '另一个地址的图'
    && wb.el('targetSelect').value === ''
    && wb.el('btnArgument').disabled === true && wb.el('btnCommutative').disabled === true
    && wb.el('targetHint').textContent.includes('请选择目标条目'),
    { title: wb.el('figureTitle').textContent, target: wb.el('targetSelect').value, hint: wb.el('targetHint').textContent })
}

{
  const first = draftFigure('fig-noid-1', '图库里的旧草稿')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first)], targets: TARGETS, trashCount: 0 } }
    }
    return undefined
  })
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: '   ' })
  ok('an ext-math-figure-open without a usable figureId behaves like the gallery entry: browsing only',
    wb.el('stageEmpty').hidden === false && wb.el('figureTitle').textContent === '还没有选中插图'
    && wb.galleryRows().length === 1
    && wb.el('targetSelect').value === 'thm-1.1'
    && wb.calls('GET', '/math-figure/figure').length === 0
    && wb.calls('POST', '/math-figure/generate').length === 0)
}

{
  let jobPhase = 'generating'
  let started = false
  const completed = draftFigure(JOB_ID, '模型生成的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = !started ? [] : jobPhase === 'generating' ? [placeholderMeta(JOB_ID)] : [figureMeta(completed)]
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      started = true
      return {
        status: 202,
        body: {
          ok: true,
          jobId: JOB_ID,
          job: acceptedJob({ address: request.body.address }),
          figure: placeholderMeta(JOB_ID, 'generating', { address: request.body.address }),
        },
      }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') {
        return { status: 200, body: { ok: true, job: acceptedJob({ address: 'thm-1.2' }), figure: placeholderMeta(JOB_ID, 'generating', { address: 'thm-1.2' }) } }
      }
      return { status: 200, body: { ok: true, job: acceptedJob({ address: 'thm-1.2', state: 'done' }), figure: figureMeta(completed) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: completed } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  await wb.setTarget('thm-1.2')
  await wb.click('btnArgument')
  ok('the logic entry starts a background job at the chosen target',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图')
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: JOB_ID })
  ok('linking the figure already being generated re-attaches to the same job without aborting or re-posting',
    wb.calls('POST', '/math-figure/generate').length === 1
    && wb.signalsAborted() === 0
    && wb.calls('GET', '/math-figure/job').length === 1
    && wb.el('stageLoading').hidden === false
    && wb.el('loadingLabel').textContent === '正在生成逻辑图'
    && wb.el('previewWrap').hidden === true,
    { posts: wb.calls('POST', '/math-figure/generate').length, jobs: wb.calls('GET', '/math-figure/job').length, aborted: wb.signalsAborted() })
  ok('the same-context figure link also updates the target entry back to the context address',
    wb.el('targetSelect').value === 'thm-1.1',
    { target: wb.el('targetSelect').value })
  jobPhase = 'done'
  await wb.advance(1200)
  ok('the re-attached job finishes into the generated figure without another generate',
    wb.el('figureTitle').textContent === '模型生成的图' && wb.el('previewWrap').hidden === false
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.signalsAborted() === 0,
    { title: wb.el('figureTitle').textContent })
}

{
  let jobPhase = 'generating'
  let started = false
  const completed = draftFigure(JOB_ID, '生成完成后仍在的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = !started ? [] : jobPhase === 'generating' ? [placeholderMeta(JOB_ID)] : [figureMeta(completed)]
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      started = true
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
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: 'fig-missing-while-job' })
  ok('a missing figure clicked during an active job shows the banner while the job keeps running untouched',
    wb.el('banner').hidden === false
    && wb.el('bannerText').textContent === '找不到这张图，可能已删除或不在本章图库。'
    && wb.el('stageLoading').hidden === false && wb.el('previewWrap').hidden === true
    && wb.el('figureTitle').textContent === '正在生成逻辑图'
    && wb.signalsAborted() === 0
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.calls('GET', '/math-figure/figure').length === 0,
    {
      title: wb.el('figureTitle').textContent,
      banner: wb.el('bannerText').textContent,
      aborted: wb.signalsAborted(),
    })
  jobPhase = 'done'
  await wb.advance(1200)
  ok('the untouched job still finishes into its figure after the missing link (no extra generate)',
    wb.el('figureTitle').textContent === '生成完成后仍在的图'
    && wb.el('previewWrap').hidden === false
    && wb.calls('POST', '/math-figure/generate').length === 1
    && wb.signalsAborted() === 0,
    { title: wb.el('figureTitle').textContent })
}

{
  let jobPhase = 'generating'
  const running = draftFigure(JOB_ID, '正在生成的图')
  const other = draftFigure('fig-other-1', '另一张已保存的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      const items = jobPhase === 'generating'
        ? [placeholderMeta(JOB_ID), figureMeta(other)]
        : [figureMeta(running), figureMeta(other)]
      return { status: 200, body: { ok: true, items, targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/job') {
      if (jobPhase === 'generating') return { status: 200, body: { ok: true, job: acceptedJob(), figure: placeholderMeta(JOB_ID) } }
      return { status: 200, body: { ok: true, job: acceptedJob({ state: 'done' }), figure: figureMeta(running) } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      return { status: 200, body: { ok: true, figure: id === other.id ? other : running } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/generate') {
      return { status: 500, body: { ok: false, error: { message: 'must not generate' } } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('opening the card context attaches to the existing running job',
    wb.el('stageLoading').hidden === false && wb.el('loadingLabel').textContent === '正在生成逻辑图')
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: other.id })
  ok('a link to another figure during an active job neither aborts nor resets the job; the selection is queued',
    wb.signalsAborted() === 0 && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('stageLoading').hidden === false
    && wb.calls('GET', '/math-figure/figure').length === 0,
    { aborted: wb.signalsAborted(), figureGets: wb.calls('GET', '/math-figure/figure').length })
  jobPhase = 'done'
  await wb.advance(1200)
  const figureIds = wb.calls('GET', '/math-figure/figure')
    .map(request => new URL(request.path, 'http://localhost').searchParams.get('id'))
  ok('once the job settles the queued figure is selected from the gallery, with no extra generate',
    wb.el('figureTitle').textContent === '另一张已保存的图'
    && wb.el('previewWrap').hidden === false
    && figureIds.includes(JOB_ID) && figureIds.includes(other.id)
    && figureIds[figureIds.length - 1] === other.id
    && wb.signalsAborted() === 0
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { ids: figureIds, title: wb.el('figureTitle').textContent })
}

{
  const first = draftFigure('fig-queue-1', '先点开的图')
  const second = draftFigure('fig-queue-2', '排队等待的图')
  let releaseFirst = null
  const firstGate = new Promise(resolve => { releaseFirst = resolve })
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(second)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      const id = url.searchParams.get('id')
      if (id === first.id) return firstGate.then(() => ({ status: 200, body: { ok: true, figure: first } }))
      return { status: 200, body: { ok: true, figure: second } }
    }
    return undefined
  })
  await wb.open(GALLERY_PAYLOAD)
  await wb.clickEl(wb.galleryRowButton(wb.galleryRows()[0]))
  ok('the first gallery click starts a selection that is still pending',
    wb.el('stageLoading').hidden === false && wb.el('previewWrap').hidden === true
    && wb.calls('GET', '/math-figure/figure').length === 1)
  await wb.open({ ...GALLERY_PAYLOAD, action: 'ext-math-figure-open', figureId: second.id })
  ok('a figure-card link arriving during a pending selection is queued, not dropped or reset',
    wb.el('stageLoading').hidden === false && wb.signalsAborted() === 0
    && wb.calls('GET', '/math-figure/figure').length === 1
    && new URL(wb.calls('GET', '/math-figure/figure')[0].path, 'http://localhost').searchParams.get('id') === first.id,
    { figureGets: wb.calls('GET', '/math-figure/figure').map(request => request.path), aborted: wb.signalsAborted() })
  releaseFirst()
  await wb.settle()
  const ids = wb.calls('GET', '/math-figure/figure')
    .map(request => new URL(request.path, 'http://localhost').searchParams.get('id'))
  ok('after the busy selection settles the queued deep link takes the preview',
    wb.el('figureTitle').textContent === '排队等待的图'
    && wb.el('previewWrap').hidden === false
    && ids.length === 2 && ids[0] === first.id && ids[1] === second.id
    && wb.signalsAborted() === 0
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { ids, title: wb.el('figureTitle').textContent })
}

{
  const first = draftFigure('fig-save-1', '先打开的图')
  const second = draftFigure('fig-save-2', '保存结束后要选的图')
  const saved = { ...first, title: '保存后的标题' }
  let releaseSave = null
  const saveGate = new Promise(resolve => { releaseSave = resolve })
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(second)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/save') {
      return saveGate.then(() => ({ status: 200, body: { ok: true, figure: saved } }))
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: url.searchParams.get('id') === second.id ? second : first } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  wb.el('titleInput').value = '保存后的标题'
  wb.el('docInput').value = JSON.stringify(argumentDoc({ id: first.id, title: '保存后的标题' }))
  await wb.click('btnApply')
  ok('clicking 应用并重绘 starts a save that blocks the editor',
    wb.el('btnApply').disabled === true && wb.el('figureTitle').textContent === '先打开的图'
    && wb.calls('POST', '/math-figure/save').length === 1)
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: second.id })
  ok('a figure-card link arriving during a pending save is queued after the save and does not abort it',
    wb.el('btnApply').disabled === true && wb.el('figureTitle').textContent === '先打开的图'
    && wb.signalsAborted() === 0 && wb.calls('POST', '/math-figure/save').length === 1
    && wb.calls('GET', '/math-figure/figure').length === 1,
    { title: wb.el('figureTitle').textContent, aborted: wb.signalsAborted() })
  releaseSave()
  await wb.settle()
  const ids = wb.calls('GET', '/math-figure/figure')
    .map(request => new URL(request.path, 'http://localhost').searchParams.get('id'))
  ok('after the save settles the queued figure is selected and the saved draft was painted first',
    wb.el('figureTitle').textContent === '保存结束后要选的图'
    && wb.el('previewWrap').hidden === false
    && ids.length === 2 && ids[0] === first.id && ids[1] === second.id
    && wb.signalsAborted() === 0
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { ids, title: wb.el('figureTitle').textContent })
}

{
  const first = draftFigure('fig-trash-1', '图库第一张')
  const second = draftFigure('fig-trash-2', '回收站后要选的图')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(first), figureMeta(second)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure: url.searchParams.get('id') === second.id ? second : first } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/trash') {
      return { status: 200, body: { ok: true, items: [], ttlMs: 300000 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  ok('the card entry starts with the first figure selected', wb.el('figureTitle').textContent === '图库第一张')
  await wb.click('btnTrashToggle')
  ok('the trash view is active before the figure card is clicked',
    wb.el('trashList').hidden === false && wb.el('galleryList').hidden === true
    && wb.el('galleryTitle').textContent === '回收站')
  await wb.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: second.id })
  ok('a figure-card link from the trash view switches back to the gallery and selects the requested figure',
    wb.el('galleryList').hidden === false && wb.el('trashList').hidden === true
    && wb.el('galleryTitle').textContent === '本章图库'
    && wb.el('figureTitle').textContent === '回收站后要选的图'
    && wb.el('previewWrap').hidden === false
    && wb.calls('GET', '/math-figure/figure').length === 2
    && wb.calls('POST', '/math-figure/generate').length === 0,
    {
      title: wb.el('figureTitle').textContent,
      galleryHidden: wb.el('galleryList').hidden,
      trashHidden: wb.el('trashList').hidden,
      galleryTitle: wb.el('galleryTitle').textContent,
    })
}

/* ------------------------------------ theme tokens, brand logo, trash SVG -- */

{
  const style = /<style>([\s\S]*?)<\/style>/u.exec(uiHtml)[1]
  const lightSource = /:root \{([\s\S]*?)\n    \}/u.exec(style)
  const darkSource = /:root\[data-theme="dark"\] \{([\s\S]*?)\n    \}/u.exec(style)
  const mediaSource = /:root:not\(\[data-theme\]\) \{([\s\S]*?)\n      \}/u.exec(style)
  const varsOf = block => new Map([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu)]
    .map(match => [match[1], match[2].trim()]))
  const lightVars = lightSource ? varsOf(lightSource[1]) : new Map()
  const darkVars = darkSource ? varsOf(darkSource[1]) : new Map()
  const mediaVars = mediaSource ? varsOf(mediaSource[1]) : new Map()
  const pairedTokens = [
    '--bg', '--surface', '--surface-subtle', '--surface-hover', '--surface-active',
    '--border', '--border-strong', '--border-hover', '--text', '--text-sub',
    '--text-muted', '--text-faint', '--accent', '--accent-hover', '--on-accent',
    '--focus', '--selection-bg', '--disabled-bg', '--banner-close-hover-bg',
    '--pill-bg', '--pill-confirmed-bg', '--pill-generating-bg', '--pill-failed-bg',
    '--spinner-track', '--feedback-bg', '--error-bg', '--error-border', '--backdrop',
    '--shadow', '--paper-bg',
  ]
  ok('the light and explicit dark token blocks define every chrome token as a pair with different values',
    lightSource !== null && darkSource !== null
    && pairedTokens.every(name => lightVars.has(name) && darkVars.has(name))
    && pairedTokens.filter(name => name !== '--paper-bg')
      .every(name => lightVars.get(name) !== darkVars.get(name)),
    pairedTokens.filter(name => !lightVars.has(name) || !darkVars.has(name)
      || (name !== '--paper-bg' && lightVars.get(name) === darkVars.get(name))))
  ok('the generated preview keeps a fixed white paper token in both themes',
    lightVars.get('--paper-bg') === '#ffffff' && darkVars.get('--paper-bg') === '#ffffff'
    && mediaVars.get('--paper-bg') === '#ffffff'
    && /\.preview \{[^}]*background: var\(--paper-bg\);/u.test(style)
    && !/\.preview \{[^}]*filter\s*:/u.test(style))
  ok('the prefers-color-scheme fallback mirrors the explicit dark tokens and never beats a parent-set theme',
    mediaSource !== null && mediaVars.size === darkVars.size
    && [...darkVars].every(([name, value]) => mediaVars.get(name) === value)
    && /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{/u.test(style))
  const withoutTokenBlocks = style
    .replace(/:root \{[\s\S]*?\n    \}/u, '')
    .replace(/:root\[data-theme="dark"\] \{[\s\S]*?\n    \}/u, '')
    .replace(/:root:not\(\[data-theme\]\) \{[\s\S]*?\n      \}/u, '')
  ok('components spend theme tokens instead of hardcoded colors outside the paired token blocks',
    !/#[0-9a-f]{3,8}\b|rgba?\(/iu.test(withoutTokenBlocks),
    withoutTokenBlocks.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/giu))

  const brand = /<div class="brand-mark" aria-hidden="true">([\s\S]*?)<\/div>/u.exec(uiHtml)
  const brandMarkup = brand ? brand[1] : ''
  ok('the top-left brand mark inlines both A-star-sigma logos and keeps the 数学插图 heading accessible',
    brand !== null
    && (brandMarkup.match(/<svg\b/gu) || []).length === 2
    && brandMarkup.includes('brand-logo-light') && brandMarkup.includes('brand-logo-dark')
    && brandMarkup.includes('A-node-sigma-light-bg') && brandMarkup.includes('A-node-sigma-dark-bg')
    && brandMarkup.includes('fill="#D94A2A"') && brandMarkup.includes('fill="#FFB454"')
    && (brandMarkup.match(/viewBox="0 0 1024 1024"/gu) || []).length === 2
    && !brandMarkup.includes('∑')
    && uiHtml.includes('<h1 class="brand-title">数学插图</h1>'))
  ok('the dark theme swaps the brand logo pair by rule, and the pair is fixed to 36px without distorting the square art',
    /:root\[data-theme="dark"\] \.brand-logo-light \{ display: none; \}/u.test(style)
    && /:root\[data-theme="dark"\] \.brand-logo-dark \{ display: block; \}/u.test(style)
    && /\.brand-logo \{ display: block; width: 36px; height: 36px; \}/u.test(style)
    && /\.brand-logo-dark \{ display: none; \}/u.test(style))

  const trashButton = /<button[^>]*id="btnTrashToggle"[^>]*>([\s\S]*?)<\/button>/u.exec(uiHtml)
  const trashMarkup = trashButton ? trashButton[0] : ''
  const inlineScriptSource = /<script>([\s\S]*?)<\/script>/u.exec(uiHtml)[1]
  ok('the trash toggle markup holds two SVG icon nodes and an independent count badge with accessible labels',
    trashButton !== null
    && trashMarkup.includes('id="trashIcon"') && trashMarkup.includes('id="trashBackIcon"')
    && (trashMarkup.match(/<svg\b/gu) || []).length === 2
    && (trashMarkup.match(/aria-hidden="true"/gu) || []).length >= 2
    && trashMarkup.includes('id="trashCount"') && trashMarkup.includes('aria-label="查看回收站，共 0 项"')
    && trashMarkup.includes('aria-pressed="false"')
    && !trashMarkup.includes('回收站 ('))
  ok('the renderer updates the icon nodes and count span without replacing the button text (which would delete SVG)',
    !/btnTrashToggle\.textContent/u.test(inlineScriptSource)
    && inlineScriptSource.includes('els.trashIcon.hidden = trashView')
    && inlineScriptSource.includes('els.trashBackIcon.hidden = !trashView')
    && inlineScriptSource.includes('els.trashCount.textContent = String(state.trashCount)'))
}

{
  // Theme message in the iframe: the parent value wins and survives later opens.
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
    }
    return undefined
  })
  const root = wb.document.documentElement
  ok('a standalone workbench starts from the system light preference when the parent says nothing',
    root.getAttribute('data-theme') === 'light')
  await wb.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: true } })
  ok('a pdfdesk-ext:theme message from the parent flips html[data-theme] to dark in real time',
    root.getAttribute('data-theme') === 'dark')
  await wb.open(CARD_PAYLOAD)
  ok('opening the workbench does not reset the theme sent by the parent', root.getAttribute('data-theme') === 'dark')
  await wb.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: false } })
  ok('a later light theme message flips the workbench back in real time', root.getAttribute('data-theme') === 'light')
  await wb.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: 'true' } })
  await wb.sendMessage({ type: 'pdfdesk-ext:theme' })
  ok('malformed theme payloads are ignored instead of repainting the workbench',
    root.getAttribute('data-theme') === 'light')
}

{
  // Standalone fallback follows matchMedia until a parent message pins it.
  const makeMedia = matches => {
    const listeners = []
    return {
      matches,
      addEventListener(type, fn) { if (type === 'change') listeners.push(fn) },
      removeEventListener(type, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) },
      emit(next) { this.matches = next; for (const fn of [...listeners]) fn({ matches: next }) },
    }
  }
  const media = makeMedia(true)
  const wb = bootWorkbench(() => undefined, { matchMedia: media })
  const root = wb.document.documentElement
  ok('a standalone dark OS preference selects the dark token block before any message',
    root.getAttribute('data-theme') === 'dark')
  media.emit(false)
  ok('a standalone OS scheme change repaints the workbench live', root.getAttribute('data-theme') === 'light')
  await wb.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: true } })
  media.emit(false)
  ok('once the parent has sent a theme, an OS preference change no longer overrides it',
    root.getAttribute('data-theme') === 'dark')
  await wb.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: false } })
  ok('the parent can still switch back to light after the OS fallback was pinned',
    root.getAttribute('data-theme') === 'light')
}

{
  // The SVG toggle nodes survive every renderGallery call; the count is a separate span.
  const figure = draftFigure('fig-trash-svg-1', '删除后仍保留图标')
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(figure)], targets: TARGETS, trashCount: 1 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/trash') {
      return { status: 200, body: { ok: true, items: [], ttlMs: 300000 } }
    }
    return undefined
  })
  await wb.open(CARD_PAYLOAD)
  const toggle = wb.el('btnTrashToggle')
  toggle.appendChild(wb.el('trashIcon'))
  await wb.click('btnTrashToggle')
  const inTrash = wb.trashState()
  ok('switching to the trash turns the toggle into an active back-arrow state and keeps its SVG child',
    inTrash.pressed === 'true' && inTrash.label === '返回本章图库' && inTrash.title === '返回本章图库'
    && inTrash.trashIconHidden === true && inTrash.backIconHidden === false
    && inTrash.count === '0' && inTrash.countHidden === true
    && toggle.children.includes(wb.el('trashIcon')), { state: inTrash, children: toggle.children.length })
  await wb.click('btnTrashToggle')
  const back = wb.trashState()
  ok('switching back shows the trash SVG again with the refreshed count and the same SVG node alive',
    back.pressed === 'false' && back.label === '查看回收站，共 0 项'
    && back.trashIconHidden === false && back.backIconHidden === true
    && back.count === '0' && back.countHidden === true
    && toggle.children.includes(wb.el('trashIcon'))
    && toggle.textContent === '', { state: back })
}

{
  // Theme is chrome-only: the same figure comes back byte-for-byte under both themes.
  const figure = draftFigure('fig-theme-bytes-1', '主题不影响出图')
  const makeRouter = () => request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [figureMeta(figure)], targets: TARGETS, trashCount: 0 } }
    }
    if (request.method === 'GET' && url.pathname === '/math-figure/figure') {
      return { status: 200, body: { ok: true, figure } }
    }
    if (request.method === 'POST' && url.pathname === '/math-figure/save') {
      return { status: 200, body: { ok: true, figure } }
    }
    return undefined
  }
  const light = bootWorkbench(makeRouter())
  const dark = bootWorkbench(makeRouter())
  await light.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: figure.id })
  await dark.open({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: figure.id })
  await dark.sendMessage({ type: 'pdfdesk-ext:theme', payload: { dark: true } })
  ok('light and dark paint the exact same generated SVG bytes in the fixed-paper preview',
    light.document.documentElement.getAttribute('data-theme') === 'light'
    && dark.document.documentElement.getAttribute('data-theme') === 'dark'
    && light.el('preview').innerHTML === figure.svg && dark.el('preview').innerHTML === figure.svg
    && light.el('preview').innerHTML === dark.el('preview').innerHTML
    && light.el('docInput').value === dark.el('docInput').value)
  await light.click('btnApply')
  await dark.click('btnApply')
  const lightSave = light.calls('POST', '/math-figure/save')[0]
  const darkSave = dark.calls('POST', '/math-figure/save')[0]
  ok('saving/exporting the same figure sends byte-identical payloads in light and dark, with no theme tokens in the SVG',
    lightSave !== undefined && darkSave !== undefined
    && JSON.stringify(lightSave.body) === JSON.stringify(darkSave.body)
    && !light.el('preview').innerHTML.includes('--paper-bg')
    && !light.el('preview').innerHTML.includes('prefers-color-scheme'),
    { light: lightSave && lightSave.body, dark: darkSave && darkSave.body })
  const rendered = renderIllustrationSvg(argumentDoc({ id: 'arg-theme-bytes', title: '固定 SVG 字节' }))
  const again = renderIllustrationSvg(argumentDoc({ id: 'arg-theme-bytes', title: '固定 SVG 字节' }))
  ok('the illustration renderer emits deterministic fixed-color SVG with no theme variables or currentColor',
    rendered.svg === again.svg && rendered.svg.includes('#')
    && !rendered.svg.includes('var(--') && !rendered.svg.includes('currentColor')
    && !rendered.svg.includes('prefers-color-scheme'))
}

/* ---------------------------------------- overlay bridge: hide, never reset -- */

{
  const elements = []
  const windowListeners = new Map()
  const ctxListeners = new Map()
  const observers = []
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this) }
    observe(target, options) { this.targets.push({ target, options }) }
    disconnect() { this.disconnected = true }
  }
  const notifyMutations = () => {
    for (const observer of observers) if (!observer.disconnected) observer.callback([], observer)
  }
  const bodyAttributes = new Map()
  const rootAttributes = new Map()
  const attributeNode = map => ({
    setAttribute(name, value) { map.set(String(name), String(value)) },
    removeAttribute(name) { map.delete(String(name)) },
    hasAttribute(name) { return map.has(String(name)) },
    getAttribute(name) { return map.has(String(name)) ? map.get(String(name)) : null },
  })
  const rootNode = attributeNode(rootAttributes)
  const fakeDocument = {
    body: {
      children: [],
      appendChild(el) { el.parentNode = this; this.children.push(el); return el },
      removeChild(el) { this.children = this.children.filter(item => item !== el) },
      ...attributeNode(bodyAttributes),
    },
    documentElement: rootNode,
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
  let serviceScheme = ''
  const sandbox = {
    window: fakeWindow,
    document: fakeDocument,
    MutationObserver: FakeMutationObserver,
    CustomEvent: FakeCustomEvent,
    console,
  }
  fakeWindow.__ModuleLoader__ = { load(spec) { loaded = spec } }
  vm.createContext(sandbox)
  vm.runInContext(bridgeSource, sandbox, { filename: 'math-figure-client.js' })
  const factory = loaded.factory(() => ({}))
  const effects = []
  factory.apply({
    effect(fn) { effects.push(fn()) },
    get(name) {
      if (name !== 'theme' || serviceScheme === '') return null
      return { getTheme() { return { active: { colorScheme: serviceScheme } } } }
    },
    on(event, fn) {
      const list = ctxListeners.get(event) || []
      list.push(fn)
      ctxListeners.set(event, list)
      return () => ctxListeners.set(event, (ctxListeners.get(event) || []).filter(item => item !== fn))
    },
  })
  const emitContext = event => {
    for (const fn of [...(ctxListeners.get(event) || [])]) fn()
  }
  const fireAction = payload => fakeWindow.dispatchEvent(new FakeCustomEvent('pdfdesk:extension-action', { detail: payload }))
  fireAction(CARD_PAYLOAD)
  const overlay = fakeDocument.getElementById('dsh-math-figure-overlay')
  const frame = fakeDocument.getElementById('dsh-math-figure-frame')
  ok('the bridge lazily mounts one overlay iframe for the extension action',
    overlay !== null && frame !== null && overlay.style.display === 'flex'
    && frame.src === '/math-figure/ui' && fakeDocument.body.children.length === 1,
    { overlay: overlay !== null, src: frame && frame.src })
  const messageList = () => frame.contentWindow.messages
  const messagesOfType = type => messageList().filter(message => message.data && message.data.type === type)
  const openMessages = () => messagesOfType('pdfdesk-ext:open')
  const themeMessages = () => messagesOfType('pdfdesk-ext:theme')
  // Fire the real iframe load listener (what a browser does after src loads).
  ok('theme observer is installed for the shell body attribute before any open',
    observers.length === 1 && observers[0].targets.some(item => item.target === fakeDocument.body
      && item.options.attributeFilter.includes('data-ds-dark-theme')),
    observers.map(observer => observer.targets.map(item => item.options.attributeFilter)))
  for (const fn of [...(frame.listeners.get('load') || [])]) fn({})
  ok('on iframe load the bridge sends the current light theme before the queued open message',
    frame.dataset.loaded === 'true' && messageList().length === 2
    && messageList()[0].data.type === 'pdfdesk-ext:theme'
    && messageList()[0].data.payload.dark === false
    && messageList()[1].data.type === 'pdfdesk-ext:open'
    && messageList()[1].data.payload.action === 'ext-math-figure-logic',
    messageList().map(message => message.data))
  frame.contentWindow.messages.length = 0
  fireAction(CARD_PAYLOAD)
  ok('after the iframe is loaded a repeat open is forwarded via postMessage on the same frame',
    openMessages().length === 1
    && openMessages()[0].data.payload.action === 'ext-math-figure-logic'
    && themeMessages().length === 1 && messageList()[0].data.type === 'pdfdesk-ext:theme',
    messageList().map(message => message.data))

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
    overlay.style.display === 'flex' && openMessages().length === 1
    && openMessages()[0].data.payload.action === 'ext-math-figure-logic'
    && themeMessages().length === 1 && messageList()[0].data.type === 'pdfdesk-ext:theme'
    && fakeDocument.body.children.length === 1
    && frame.src === '/math-figure/ui')
  fireAction({ ...CARD_PAYLOAD, action: 'ext-math-figure-mindmap', address: '' })
  ok('a different action while open forwards its payload to the same frame (the page handles replay/reset)',
    openMessages().length === 2
    && openMessages()[1].data.payload.action === 'ext-math-figure-mindmap')
  fireAction({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: 'fig-bridge-1' })
  ok('a figure-card open forwards detail.figureId into the workbench postMessage payload',
    openMessages().length === 3
    && openMessages()[2].data.payload.action === 'ext-math-figure-open'
    && openMessages()[2].data.payload.figureId === 'fig-bridge-1'
    && openMessages()[2].data.payload.address === 'thm-1.1',
    openMessages()[2] && openMessages()[2].data.payload)
  fireAction({ ...CARD_PAYLOAD, action: 'ext-math-figure-open', figureId: 42 })
  ok('a missing or non-string figureId is forwarded as an empty string, keeping the payload shape stable',
    openMessages().length === 4
    && openMessages()[3].data.payload.action === 'ext-math-figure-open'
    && openMessages()[3].data.payload.figureId === '',
    openMessages()[3] && openMessages()[3].data.payload)

  // A companion that removed note blocks (deleting an inserted figure) announces
  // `changed`; it refreshes the open note just like the original `inserted` notice.
  const notebookEvents = []
  fakeWindow.addEventListener('pdfdesk:notebook-changed', event => notebookEvents.push(event.detail))
  for (const fn of [...(windowListeners.get('message') || [])]) {
    fn({ source: frame.contentWindow, data: { type: 'pdfdesk-ext:inserted', payload: { bookId: 'book-a', code: 'c01', address: 'thm-1.1' } } })
  }
  for (const fn of [...(windowListeners.get('message') || [])]) {
    fn({ source: frame.contentWindow, data: { type: 'pdfdesk-ext:changed', payload: { bookId: 'book-a', code: 'c01', address: 'thm-1.2' } } })
  }
  ok('both inserted and changed notices from the frame dispatch pdfdesk:notebook-changed (old inserted behavior kept)',
    notebookEvents.length === 2
    && notebookEvents[0].bookId === 'book-a' && notebookEvents[0].code === 'c01' && notebookEvents[0].address === 'thm-1.1' && notebookEvents[0].source === 'math-figure'
    && notebookEvents[1].bookId === 'book-a' && notebookEvents[1].code === 'c01' && notebookEvents[1].address === 'thm-1.2' && notebookEvents[1].source === 'math-figure',
    notebookEvents)
  for (const fn of [...(windowListeners.get('message') || [])]) {
    fn({ source: frame.contentWindow, data: { type: 'pdfdesk-ext:changed', payload: { bookId: 42 } } })
  }
  ok('a changed notice with a malformed payload is ignored', notebookEvents.length === 2, notebookEvents)

  // DSH flips the shell palette on body[data-ds-dark-theme]; the mutation
  // observer must push the new scheme to the live iframe immediately.
  frame.contentWindow.messages.length = 0
  fakeDocument.body.setAttribute('data-ds-dark-theme', '')
  notifyMutations()
  ok('a live body[data-ds-dark-theme] mutation posts the dark theme to the mounted iframe',
    themeMessages().length === 1 && themeMessages()[0].data.payload.dark === true
    && frame.style.background === '#10151c',
    { messages: messageList().map(message => message.data), background: frame.style.background })
  frame.contentWindow.messages.length = 0
  fireAction(CARD_PAYLOAD)
  ok('reopening after a theme change sends the current dark theme before the open payload',
    messageList().length === 2 && messageList()[0].data.type === 'pdfdesk-ext:theme'
    && messageList()[0].data.payload.dark === true
    && messageList()[1].data.type === 'pdfdesk-ext:open',
    messageList().map(message => message.data))
  frame.contentWindow.messages.length = 0
  fakeDocument.body.removeAttribute('data-ds-dark-theme')
  emitContext('theme/change')
  ok('the theme/change service event pushes light back to the iframe and restores its frame background',
    themeMessages().length === 1 && themeMessages()[0].data.payload.dark === false
    && frame.style.background === '#f4f5f7',
    { messages: messageList().map(message => message.data), background: frame.style.background })
  frame.contentWindow.messages.length = 0
  serviceScheme = 'dark'
  emitContext('theme/change')
  frame.contentWindow.messages.length = 0
  fakeDocument.body.setAttribute('data-ds-dark-theme', '')
  serviceScheme = 'light'
  emitContext('theme/change')
  ok('the optional theme service wins over the body attribute, matching the reader theme module',
    themeMessages().length === 1 && themeMessages()[0].data.payload.dark === false
    && frame.style.background === '#f4f5f7',
    messageList().map(message => message.data))
  serviceScheme = ''
  fakeDocument.body.removeAttribute('data-ds-dark-theme')
  frame.contentWindow.messages.length = 0
  const dispose = effects[effects.length - 1]
  if (typeof dispose === 'function') dispose()
  ok('disposing the bridge disconnects the theme observer and removes the overlay',
    typeof dispose === 'function' && observers.length > 0 && observers.every(observer => observer.disconnected === true)
    && fakeDocument.body.children.length === 0 && overlay.removed === true,
    {
      dispose: typeof dispose,
      observers: observers.map(observer => ({ disconnected: observer.disconnected, targets: observer.targets.length })),
      children: fakeDocument.body.children.length,
      removed: overlay.removed,
      effects: effects.length,
    })
}

{
  // D3 (2026-12-19): the old preview's 「在标签中打开」 button asks the host for
  // this chapter's mindmap workspace tab. It never closes the preview, never
  // starts a generation and never touches the selected figure: the same old
  // preview stays open and usable behind the message.
  const wb = bootWorkbench(request => {
    const url = new URL(request.path, 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/math-figure/figures') {
      return { status: 200, body: { ok: true, items: [], targets: TARGETS, trashCount: 0 } }
    }
    return undefined
  })
  ok('before a chapter is opened the 在标签中打开 button is hidden', wb.el('btnOpenTab').hidden === true)
  await wb.open(CARD_PAYLOAD)
  const openTab = wb.el('btnOpenTab')
  ok('after opening a chapter the 在标签中打开 button is visible and accessible',
    openTab.hidden === false && openTab.getAttribute('aria-label') === '在标签中打开'
    && String(openTab.title).includes('在标签中打开') && openTab.disabled !== true,
    { hidden: openTab.hidden, aria: openTab.getAttribute('aria-label'), title: openTab.title })
  wb.parentMessages.length = 0
  await wb.click('btnOpenTab')
  const posted = wb.parentMessages.filter(message => message.data && message.data.type === 'pdfdesk-ext:open-mindmap-tab')
  ok('clicking 在标签中打开 asks the parent for this chapter’s mindmap tab',
    posted.length === 1 && posted[0].data.bookId === CARD_PAYLOAD.bookId && posted[0].data.code === CARD_PAYLOAD.code
    && posted[0].targetOrigin === '*' && Object.keys(posted[0].data).sort().join(',') === 'bookId,code,type',
    wb.parentMessages.map(message => message.data))
  ok('the click does not close the old preview, generate anything or hide the old entry',
    wb.parentMessages.every(message => !message.data || message.data.type !== 'pdfdesk-ext:close')
    && wb.calls('POST', '/math-figure/generate').length === 0
    && wb.el('btnMindmap').hidden === false && wb.el('btnOpenTab').hidden === false,
    { generate: wb.calls('POST', '/math-figure/generate').length, messages: wb.parentMessages.map(message => message.data) })
  wb.parentMessages.length = 0
  await wb.click('btnMindmap')
  ok('the visible 打开本章导图 button opens the new chapter HTML tab and never regenerates a legacy draft',
    wb.el('btnMindmap').hidden === false
    && wb.parentMessages.filter(message => message.data && message.data.type === 'pdfdesk-ext:open-mindmap-tab').length === 1
    && wb.calls('POST', '/math-figure/generate').length === 0,
    { generate: wb.calls('POST', '/math-figure/generate').length, messages: wb.parentMessages.map(message => message.data) })
}

/* ------------------------------------------------------------------- done -- */

console.log(`\n${passed} checks`)
if (failed > 0) {
  console.log(`${failed} failed`)
  process.exit(1)
}
console.log('math-figure workbench client ok')
