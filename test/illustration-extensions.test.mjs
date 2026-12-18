/**
 * Generic note-page extension seams used by the optional illustration bundle.
 *
 *   node test/illustration-extensions.test.mjs
 *
 * The workbench owns no drawing feature: a companion registers action
 * descriptors, the Host renders them into the note page through the existing
 * bridge contract, and the in-page button later becomes a window event for that
 * companion. This file pins the small pure contract and the `figure` block's
 * read-only note projection / inline SVG path.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

import { BRIDGE_ACT_TYPE, isBridgeExtensionAct, readActMessage, registerAddressFrame, resetAddressFrames } from '../src/client/features/workspace/address-bridge.js'
import { createExtensionRegistry } from '../src/host/extensions.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { apply as applyMathFigure } from '../packages/math-figure/index.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
function articleOf(html) {
  const match = /<article[^>]*>([\s\S]*)<\/article>/u.exec(html)
  return match === null ? html : match[1]
}
function lastScriptOf(html) {
  // Renderer 24 appends the independent inner-scroll reporter after the fixed
  // bridge; these checks exercise the interaction bridge itself.
  for (const match of html.matchAll(/<script>\n([\s\S]*?)<\/script>/gu)) {
    if (match[1].includes("'pdfdesk:open-address'")) return match[1]
  }
  return ''
}

/**
 * The real attributes of one shipped button, read back from the rendered page.
 * A button's label is already plain text in the fixture; only its HTML entities
 * need turning back for the fake DOM to give the bridge the same strings.
 * @param {string} html - the rendered page.
 * @param {string} action - the button's `data-pdfdesk-action`.
 * @returns {{ attrs: object, disabled: boolean } | null} the button shape, or null when it was not rendered.
 */
function shippedButton(html, action) {
  const tag = new RegExp(`<button[^>]*data-pdfdesk-action="${action}"[^>]*>`, 'u').exec(html)
  if (tag === null) return null
  const attrs = {}
  for (const match of tag[0].matchAll(/([a-z0-9-]+)="([^"]*)"/gu)) {
    attrs[match[1]] = match[2].replace(/&quot;/gu, '"').replace(/&amp;/gu, '&')
  }
  return { attrs, disabled: /\sdisabled(?:\s|>)/u.test(tag[0]) }
}

/**
 * Run the shipped bridge body against one fake button and report the messages
 * it posted and whether it consumed the click. Only the handful of selector
 * shapes the bridge asks a button during a click are understood; the point is
 * to execute the real script and its address gate, not to emulate a browser.
 * @param {string} html - the complete bridge document.
 * @param {object} attrs - the button's real attributes.
 * @param {boolean} [disabled] - whether the button is disabled.
 * @returns {{ posted: object[], prevented: number, stopped: number, button: object }} the observed click.
 */
function clickBridgeButton(html, attrs, disabled = false) {
  const posted = []
  const listeners = { click: [] }
  const parent = { postMessage(message) { posted.push(message) } }
  const windowObject = {
    parent,
    addEventListener() {},
    setTimeout() { return 1 },
    requestAnimationFrame(callback) { callback(); return 1 },
  }
  const documentObject = {
    scrollingElement: null,
    addEventListener(type, handler) {
      if (Array.isArray(listeners[type])) listeners[type].push(handler)
    },
    getElementById() { return null },
    querySelectorAll() { return [] },
  }
  vm.runInNewContext(lastScriptOf(html), { window: windowObject, document: documentObject })
  const button = {
    attrs: { ...attrs },
    parent: null,
    disabled,
    innerText: '',
    getAttribute(name) {
      return button.attrs[name] === undefined ? null : String(button.attrs[name])
    },
    setAttribute(name, value) { button.attrs[name] = String(value) },
    closest(selector) {
      for (const rule of selector.split(',').map(item => item.trim())) {
        if (rule === '[data-pdfdesk-action]' && button.attrs['data-pdfdesk-action'] !== undefined) return button
        if (rule === '[data-pdfdesk-address]' && button.attrs['data-pdfdesk-address'] !== undefined) return button
        if (rule === '.pdfdesk-ext-btn' && String(button.attrs.class ?? '').split(/\s+/u).includes('pdfdesk-ext-btn')) return button
      }
      return null
    },
    querySelectorAll() { return [] },
  }
  const event = {
    target: button,
    prevented: 0,
    stopped: 0,
    preventDefault() { event.prevented += 1 },
    stopPropagation() { event.stopped += 1 },
  }
  for (const handler of listeners.click) handler(event)
  return { posted, prevented: event.prevented, stopped: event.stopped, button }
}

/* --------------------------------------------------------- registry -- */
{
  const registry = createExtensionRegistry()
  const dispose = registry.register({
    id: 'demo-addon',
    noteActions: [
      { action: 'ext-demo-logic', label: '逻辑图', title: '生成逻辑图', icon: 'logic' },
      { action: 'bad', label: '不会注册' },
      { action: 'ext-demo-empty', label: '' },
    ],
    pageActions: [{ action: 'ext-demo-map', label: '本章导图', title: '生成本章导图' }],
  })
  ok('valid companion note and page actions are exposed with the ext- prefix',
    registry.noteActions().length === 1 && registry.noteActions()[0].action === 'ext-demo-logic'
    && registry.pageActions().length === 1 && registry.pageActions()[0].action === 'ext-demo-map',
    registry.noteActions())
  ok('invalid action ids and blank labels are dropped', registry.noteActions().every(item => item.action.startsWith('ext-')))
  const second = registry.register({ id: 'second-addon', noteActions: [{ action: 'ext-demo-logic', label: '重复' }] })
  ok('the first registration wins a duplicate action id',
    registry.noteActions().length === 1 && registry.noteActions()[0].label === '逻辑图', registry.noteActions())
  second()
  dispose()
  ok('disposing a registration removes its actions', registry.noteActions().length === 0 && registry.pageActions().length === 0)
}

/* ------------------------------------------------- rendered note page -- */
{
  const registry = createExtensionRegistry()
  registry.register({
    id: 'demo-addon',
    noteActions: [{ action: 'ext-demo-logic', label: '逻辑图', title: '生成逻辑图', icon: 'logic' }],
    pageActions: [{ action: 'ext-demo-map', label: '本章导图', title: '生成本章导图' }],
  })
  const markdown = '> [!定理] 示例 · 第 1 页\n>\n> 正文。\n'
  const common = {
    title: 't', bridge: true,
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  }
  const withExt = await renderMarkdownHtml(markdown, {
    ...common,
    entryActions: registry.noteActions(),
    extensionPageActions: registry.pageActions(),
  })
  const withExtBody = articleOf(withExt)
  ok('registered note actions become bridge buttons beside the native pair',
    withExtBody.includes('data-pdfdesk-action="walk"') && withExtBody.includes('data-pdfdesk-action="ext-demo-logic"')
    && withExtBody.includes('aria-label="生成逻辑图"'), withExtBody.slice(0, 500))
  const withExtGroup = /<span class="pdfdesk-act-group">([\s\S]*?)<\/span>/u.exec(withExtBody)?.[1] ?? ''
  ok('a registered note action adds a fourth circle before the reload icon (walk, check, companion, reload)',
    (withExtGroup.match(/<button\b/gu) ?? []).length === 4
    && withExtGroup.indexOf('data-pdfdesk-action="check"') < withExtGroup.indexOf('data-pdfdesk-action="ext-demo-logic"')
    && withExtGroup.indexOf('data-pdfdesk-action="ext-demo-logic"') < withExtGroup.indexOf('data-pdfdesk-action="reload-card"')
    && /<button[^>]*class="pdfdesk-act pdfdesk-act-reload"[^>]*><svg /u.test(withExtGroup)
    && !withExtGroup.includes('>重载</button>'),
    withExtGroup)
  ok('registered page actions render as a bar at the top of the bridge document',
    withExtBody.includes('pdfdesk-ext-bar') && withExtBody.includes('data-pdfdesk-action="ext-demo-map"')
    && withExtBody.indexOf('pdfdesk-ext-bar') < withExtBody.indexOf('pdfdesk-co '),
    withExtBody.slice(0, 700))
  const withoutExt = await renderMarkdownHtml(markdown, common)
  const withoutExtBody = articleOf(withoutExt)
  ok('without an extension the page has neither extra button nor page bar',
    !withoutExtBody.includes('ext-demo-logic') && !withoutExtBody.includes('pdfdesk-ext-bar'))
  const printPage = await renderMarkdownHtml(markdown, { ...common, bridge: false, entryActions: registry.noteActions(), extensionPageActions: registry.pageActions() })
  const printBody = articleOf(printPage)
  ok('a print page shows no companion button or bar', !printBody.includes('ext-demo-logic') && !printBody.includes('pdfdesk-ext-bar'))

  // Run the script the page actually shipped, against the attributes the page
  // actually rendered: a page action has no address and no pages, so the old
  // address gate dropped its click before postMessage. This is the regression
  // that a text-only assertion on the button markup could not catch.
  const pageButton = shippedButton(withExt, 'ext-demo-map')
  ok('the shipped page action has no address or pages (its ext- id is the contract)',
    pageButton !== null && pageButton.attrs['data-pdfdesk-address'] === undefined
    && pageButton.attrs['data-pdfdesk-pages'] === undefined
    && pageButton.attrs['data-pdfdesk-text'] === '本章导图', pageButton)
  const clicked = pageButton === null
    ? { posted: [], prevented: 0, stopped: 0 }
    : clickBridgeButton(withExt, pageButton.attrs, pageButton.disabled)
  ok('note page page-action actually posts: the bridge accepts a no-address ext act and consumes the click',
    clicked.posted.length === 1
    && clicked.posted[0].type === BRIDGE_ACT_TYPE
    && clicked.posted[0].action === 'ext-demo-map'
    && clicked.posted[0].address === ''
    && clicked.posted[0].text === '本章导图'
    && clicked.prevented === 1 && clicked.stopped === 1,
    clicked)
  const ordinaryNoAddress = clickBridgeButton(withExt, {
    class: 'pdfdesk-ext-btn',
    'data-pdfdesk-action': 'open-note',
    'data-pdfdesk-text': '没有地址的普通动作',
  })
  ok('the address gate still drops a no-address ordinary action (no over-broad relay)',
    ordinaryNoAddress.posted.length === 0, ordinaryNoAddress.posted)
  const malformedExt = clickBridgeButton(withExt, {
    class: 'pdfdesk-ext-btn',
    'data-pdfdesk-action': 'ext-',
    'data-pdfdesk-text': '不是合法扩展动作',
  })
  ok('a malformed ext- id without an address stays dropped', malformedExt.posted.length === 0, malformedExt.posted)
}

/* -------------------------------------------------- bridge act gate -- */
{
  resetAddressFrames()
  const frame = { postMessage() {} }
  const off = registerAddressFrame(frame, { kind: 'note', bookId: 'book', code: 'c01' })
  const pageAct = readActMessage({
    source: frame,
    data: { type: BRIDGE_ACT_TYPE, action: 'ext-demo-map', text: '本章导图' },
  }, frame)
  ok('a companion action without an address is accepted from a registered frame',
    pageAct !== null && pageAct.action === 'ext-demo-map' && pageAct.address === '' && pageAct.text === '本章导图', pageAct)
  ok('the companion action prefix is recognized and bad shapes are refused',
    isBridgeExtensionAct('ext-demo-logic') && !isBridgeExtensionAct('ext-') && !isBridgeExtensionAct('ext-Demo')
    && readActMessage({ source: frame, data: { type: BRIDGE_ACT_TYPE, action: 'ext-BAD', text: 'x' } }, frame) === null)
  off()
  resetAddressFrames()
}

/* ------------------------------------------ figure block + local SVG -- */
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-illustration-ext-'))
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="#2563eb"/><text x="2" y="7" font-size="6">A→B</text></svg>'
    await writeFile(join(dir, 'fig-test.svg'), svg, 'utf8')
    const notebook = {
      format: 1, version: 1, book: 'book', code: 'c01', updatedAt: 0, prune: [],
      cards: [{
        id: 'card-s-1.1', address: 's-1.1', kind: 'guide', title: '§1 集合', page: 1, hidden: [], deletedAt: null, review: null,
        blocks: [{ id: 'blk-1', type: 'figure', title: '逻辑图', text: '![图](fig-test.svg)' }],
      }],
    }
    const source = {
      format: 1, version: 1, book: 'book', code: 'c01',
      sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1 }],
      theorems: [], proofs: [], figures: [], tables: [],
    }
    const projected = projectNoteDocument(notebook, source, { view: 'full', exercises: [] })
    ok('a figure block projects as a caption callout with its Markdown image',
      projected.markdown.includes('> [!图] 逻辑图') && projected.markdown.includes('> ![图](fig-test.svg)'),
      projected.markdown.slice(0, 300))
    const html = await renderMarkdownHtml(projected.markdown, {
      title: '笔记', callouts: projected.callouts, tocEntries: projected.toc, assetDir: dir, bridge: true, note: true,
    })
    ok('a local companion SVG is inlined as a data image (not a missing-image note)',
      html.includes('data:image/svg+xml;base64,') && html.includes('class="pdfdesk-image"')
      && !html.includes('未能内联'), html.slice(0, 500))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/* ---------------------------------------- optional bundle wiring -- */
{
  const calls = { extension: null, route: null, disposers: [] }
  const fakeCtx = {
    get(name) {
      if (name === 'pdfdesk') return { registerNoteExtension(extension) { calls.extension = extension; return () => {} } }
      if (name === 'webServer') return { register(route) { calls.route = route; return () => {} } }
      return undefined
    },
    effect(effect) {
      const dispose = effect()
      if (typeof dispose === 'function') calls.disposers.push(dispose)
    },
  }
  applyMathFigure(fakeCtx)
  ok('the optional illustration bundle registers its note/page actions and own route prefix',
    calls.extension !== null && calls.extension.id === 'math-figure'
    && calls.extension.noteActions[0].action === 'ext-math-figure-logic'
    && calls.extension.pageActions[0].action === 'ext-math-figure-mindmap'
    && calls.route !== null && calls.route.kind === 'prefix' && calls.route.path === '/math-figure'
    && typeof calls.route.handler === 'function', calls)
  ok('the bundle also registers both effects for teardown', calls.disposers.length === 2, calls.disposers.length)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failed`)
  process.exit(1)
}
console.log('illustration extensions ok')
