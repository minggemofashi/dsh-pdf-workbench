/**
 * Composer attachments: the generic `{ kind, id, label, payload }` model, the
 * question producer and the two UI surfaces.
 *
 *   node test/attachments.test.mjs
 *
 * The promise this file pins: a chip sends an address, not the content. The
 * question payload is only `{ page, address }`; the crop path is human-only
 * (`preview`) and never appears in the prompt. The same model accepts a future
 * `quote` / `artifact` unchanged — the composer and the quote row are generic.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/attachments
 */
import { readFileSync } from 'node:fs'

import {
  addAttachment,
  attachmentContextText,
  attachmentDetailText,
  attachmentKey,
  attachmentQuoteRow,
  attachmentSummary,
  attachmentsOf,
  parseAttachmentContext,
  promptWithAttachments,
  quoteAttachmentOf,
  quoteLabelOf,
  removeAttachment,
  stripAttachmentContext,
} from '../src/client/features/chat/attachment-model.js'
import { MessageAttachmentQuote, QuotePickButton } from '../src/client/features/chat/attachments.js'
import { QA_SLOT, questionAttachmentOf } from '../src/client/features/chat/questions-inbox.js'
import { attachmentDraftKey, readDrafts } from '../src/client/features/chat/draft-store.js'
import { addQuestionToChat } from '../src/client/features/questions/inject.js'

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

/** One client source, by path under `src/client/`. */
function source(path) {
  return readFileSync(new URL(`../src/client/${path}`, import.meta.url), 'utf8')
}

/* --------------------------------------------------------- the payload -- */

const QUESTION = { id: 'q-1', name: '疑问 3', page: 12, rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }
const QUESTION_ATTACHMENT = questionAttachmentOf(QUESTION, 's-1.2', '/crops/q-1.webp')
ok('a question becomes the generic attachment shape',
  QUESTION_ATTACHMENT !== null
  && QUESTION_ATTACHMENT.kind === 'question'
  && QUESTION_ATTACHMENT.id === 'q-1'
  && QUESTION_ATTACHMENT.label === '疑问 3', QUESTION_ATTACHMENT)
ok('its payload is only page + P4 address',
  JSON.stringify(QUESTION_ATTACHMENT.payload) === JSON.stringify({ page: 12, address: 's-1.2' }),
  QUESTION_ATTACHMENT.payload)
ok('the stored chip keeps its crop path in preview, outside the payload',
  QUESTION_ATTACHMENT.preview === '/crops/q-1.webp'
  && !('image' in QUESTION_ATTACHMENT.payload)
  && !('preview' in QUESTION_ATTACHMENT.payload), QUESTION_ATTACHMENT)
ok('a missing name still labels the chip', questionAttachmentOf({ id: 'q-2', page: 3 }, '', '')?.label === '疑问')
ok('a mark without an id is not an attachment', questionAttachmentOf({ name: '疑问 4' }, '', '') === null)

const QUOTE_ATTACHMENT = { kind: 'quote', id: 'p-1', label: '引用', payload: { address: 's-1.1' } }
ok('a future kind uses the same shape without a new field',
  attachmentsOf([QUOTE_ATTACHMENT])[0].kind === 'quote'
  && attachmentsOf([QUOTE_ATTACHMENT])[0].payload.address === 's-1.1')
ok('a quote travels as its address, not its body',
  attachmentContextText([QUOTE_ATTACHMENT]).includes('"address":"s-1.1"')
  && attachmentDetailText(QUOTE_ATTACHMENT) === '引用\n地址：s-1.1')

/* ------------------------------------------------ the artifact chip -- */

// boss 2026-12-13: a produced file joins the draft from the composer's own
// right-click menu. The chip is an address as well: its payload is the
// product's stem only, so the sent prompt names the product without shipping
// the file.
const ARTIFACT_ATTACHMENT = { kind: 'artifact', id: 'artifact:a', label: 'a', payload: { stem: 'a' } }
ok('an artifact is the same generic shape with a one-key payload',
  attachmentsOf([ARTIFACT_ATTACHMENT])[0].kind === 'artifact'
  && Object.keys(attachmentsOf([ARTIFACT_ATTACHMENT])[0].payload).join() === 'stem'
  && attachmentsOf([ARTIFACT_ATTACHMENT])[0].payload.stem === 'a')
ok('its human detail names the product',
  attachmentDetailText(ARTIFACT_ATTACHMENT) === 'a\n产物：a', attachmentDetailText(ARTIFACT_ATTACHMENT))
ok('its sent quote row is one 产物： link and no repeated name',
  attachmentQuoteRow(ARTIFACT_ATTACHMENT).text === '产物：a'
  && attachmentQuoteRow(ARTIFACT_ATTACHMENT).label === ''
  && attachmentQuoteRow(ARTIFACT_ATTACHMENT).title === 'a', attachmentQuoteRow(ARTIFACT_ATTACHMENT))
ok('a stem-less artifact still shows its label as 产物：',
  attachmentQuoteRow({ kind: 'artifact', id: 'artifact:x', label: '无产物' }).text === '产物：无产物')
ok('the question and quote rows keep their old wording',
  attachmentQuoteRow(QUESTION_ATTACHMENT).label === '疑问 3'
  && attachmentQuoteRow(QUESTION_ATTACHMENT).text === 's-1.2'
  && attachmentQuoteRow(QUESTION_ATTACHMENT).title === 's-1.2'
  && attachmentQuoteRow(QUOTE_ATTACHMENT).text === 's-1.1')
ok('a question without an address falls back to its page, then its name',
  attachmentQuoteRow({ kind: 'question', id: 'q-9', label: '疑问 9', payload: { page: 7 } }).text === '第 7 页'
  && attachmentQuoteRow({ kind: 'question', id: 'q-8', label: '疑问 8', payload: {} }).text === '疑问 8'
  && attachmentQuoteRow(null).text === '')
ok('the same stem twice is one chip',
  addAttachment([ARTIFACT_ATTACHMENT], { ...ARTIFACT_ATTACHMENT, label: '改名' }).length === 1)
ok('two products are two chips',
  addAttachment([ARTIFACT_ATTACHMENT], { kind: 'artifact', id: 'artifact:b', label: 'b', payload: { stem: 'b' } }).length === 2)
const ARTIFACT_CONTEXT = attachmentContextText([ARTIFACT_ATTACHMENT])
const artifactBlock = ARTIFACT_CONTEXT.split('\n').find(line => line.startsWith('[')) ?? ''
ok('the sent block carries kind/id/label and only the stem',
  JSON.stringify(JSON.parse(artifactBlock)) === JSON.stringify([
    { kind: 'artifact', id: 'artifact:a', label: 'a', payload: { stem: 'a' } },
  ]), artifactBlock)
ok('the sent block never carries the chip\'s preview or a body',
  !ARTIFACT_CONTEXT.includes('"preview"') && !ARTIFACT_CONTEXT.includes('"text"'), ARTIFACT_CONTEXT)
ok('the model is told what a stem names',
  ARTIFACT_CONTEXT.includes('payload.stem') && ARTIFACT_CONTEXT.includes('产物'), ARTIFACT_CONTEXT)
ok('an artifact rides ahead of the typed text like any other chip',
  promptWithAttachments('看看这个', [ARTIFACT_ATTACHMENT]) === `${ARTIFACT_CONTEXT}\n\n看看这个`)
ok('the sent message parses its artifact back for the quote row',
  parseAttachmentContext(`${ARTIFACT_CONTEXT}\n\n看看这个`)[0].payload.stem === 'a')

/* ------------------------------------------------------- the quote chip -- */
// 2026-12-13: a text selection becomes the same generic chip, from the chat or
// from a note/artifact page. The payload is where the passage sits — never the
// passage — so the model looks the original up exactly as it does for a 疑问.
const QUOTE_TEXT = '设 f 在闭区间 [a,b] 上连续且可导，则存在 ξ 使得 f′(ξ)=0'
const QUOTE = quoteAttachmentOf({ text: QUOTE_TEXT, address: 's-1.2' })
ok('a selection becomes the generic attachment shape',
  QUOTE !== null && QUOTE.kind === 'quote' && QUOTE.label === `${Array.from(QUOTE_TEXT).slice(0, 12).join('')}…`
  && QUOTE.payload.address === 's-1.2', QUOTE)
ok('the label is the passage\'s first 12 characters, cut with an ellipsis',
  quoteLabelOf(QUOTE_TEXT) === `${Array.from(QUOTE_TEXT).slice(0, 12).join('')}…`,
  quoteLabelOf(QUOTE_TEXT))
ok('a short passage keeps its whole label',
  quoteLabelOf('连续可导') === '连续可导' && quoteLabelOf('') === '', quoteLabelOf('连续可导'))
ok('its payload is only the address',
  JSON.stringify(QUOTE.payload) === JSON.stringify({ address: 's-1.2' }), QUOTE.payload)
ok('a known page joins the payload, rounded',
  JSON.stringify(quoteAttachmentOf({ text: 'x', address: 'a1', page: 12.4 }).payload)
    === JSON.stringify({ address: 'a1', page: 12 }),
  quoteAttachmentOf({ text: 'x', address: 'a1', page: 12.4 }).payload)
ok('the passage itself never travels in the chip',
  !('text' in QUOTE.payload) && !JSON.stringify(QUOTE).includes(QUOTE_TEXT), QUOTE)
ok('selection whitespace is collapsed, both ends trimmed',
  quoteAttachmentOf({ text: '  a\n\n  b  ', address: '' }).label === 'a b')
ok('an empty selection is not an attachment',
  quoteAttachmentOf({ text: '   ', address: 'a1' }) === null && quoteAttachmentOf(null) === null)
ok('the same passage at the same address is one chip',
  addAttachment([QUOTE], quoteAttachmentOf({ text: `  ${QUOTE_TEXT}\n`, address: 's-1.2' })).length === 1)
ok('the same passage at another address is a second chip',
  addAttachment([QUOTE], quoteAttachmentOf({ text: QUOTE_TEXT, address: 's-2.1' })).length === 2)
ok('another passage at the same address is a second chip',
  addAttachment([QUOTE], quoteAttachmentOf({ text: '别的一段话', address: 's-1.2' })).length === 2)
const QUOTE_CONTEXT = attachmentContextText([QUOTE])
ok('the sent block carries the address and no body',
  QUOTE_CONTEXT.includes('"address":"s-1.2"') && !QUOTE_CONTEXT.includes(QUOTE_TEXT), QUOTE_CONTEXT)
ok('the model is told a quote is an address',
  QUOTE_CONTEXT.includes('payload.address') && QUOTE_CONTEXT.includes('选区'), QUOTE_CONTEXT)
ok('the quote detail names the passage and its address',
  attachmentDetailText(QUOTE) === `${QUOTE.label}\n地址：s-1.2`, attachmentDetailText(QUOTE))
ok('a quote row with an address is a link back to it',
  attachmentQuoteRow(QUOTE).text === 's-1.2' && attachmentQuoteRow(QUOTE).link === true,
  attachmentQuoteRow(QUOTE))
ok('a quote row without an address is plain text, not a dead button',
  (() => {
    const row = attachmentQuoteRow({ kind: 'quote', id: 'quote::x', label: '一句话', payload: { address: '' } })
    return row.label === '' && row.text === '一句话' && row.link === false
  })(), attachmentQuoteRow({ kind: 'quote', id: 'quote::x', label: '一句话', payload: { address: '' } }))
ok('a question/artifact row still knows whether it can be opened',
  attachmentQuoteRow(QUESTION_ATTACHMENT).link === true
  && attachmentQuoteRow(ARTIFACT_ATTACHMENT).link === true
  && attachmentQuoteRow({ kind: 'question', id: 'q', label: '疑问', payload: {} }).link === false)

/* ---------------------------------------------------------- the model -- */

ok('malformed attachments are dropped, duplicates collapse',
  attachmentsOf([QUESTION_ATTACHMENT, QUESTION_ATTACHMENT, null, { kind: '', id: 'x' }, { kind: 'quote' }]).length === 1)
ok('the same id in two kinds is two attachments',
  attachmentsOf([{ kind: 'question', id: 'same' }, { kind: 'artifact', id: 'same' }]).length === 2)
ok('adding the same attachment twice is a no-op',
  addAttachment([QUESTION_ATTACHMENT], QUESTION_ATTACHMENT).length === 1)
ok('adding a second question keeps both',
  addAttachment([QUESTION_ATTACHMENT], { ...QUESTION_ATTACHMENT, id: 'q-2', label: '疑问 4' }).length === 2)
ok('removing one leaves the others',
  removeAttachment([QUESTION_ATTACHMENT, { ...QUESTION_ATTACHMENT, id: 'q-2' }], attachmentKey(QUESTION_ATTACHMENT)).length === 1)
ok('the key is kind + id', attachmentKey(QUESTION_ATTACHMENT) === 'question:q-1')
ok('the summary names the labels', attachmentSummary([QUESTION_ATTACHMENT]) === '引用：疑问 3')

/* ------------------------------------------------ the sent text boundary -- */

const CONTEXT = attachmentContextText([QUESTION_ATTACHMENT])
ok('the hidden block carries the address and the page',
  CONTEXT.includes('"address":"s-1.2"') && CONTEXT.includes('"page":12'), CONTEXT)
ok('the hidden block promotes the crop path to payload.image',
  CONTEXT.includes('"image":"/crops/q-1.webp"') && !CONTEXT.includes('"preview"'), CONTEXT)
ok('the model is told to read the crop image, not just the page',
  CONTEXT.includes('payload.image') && CONTEXT.includes('read_image')
  && CONTEXT.includes('pdf_page') && CONTEXT.includes('不会画出疑问框')
  && CONTEXT.includes('若本会话没有 read_image 工具'), CONTEXT)
const NO_CROP_CONTEXT = attachmentContextText([{ ...QUESTION_ATTACHMENT, preview: '' }])
ok('a question without a crop still falls back to its page',
  !NO_CROP_CONTEXT.includes('"image"') && NO_CROP_CONTEXT.includes('没有 image')
  && NO_CROP_CONTEXT.includes('pdf_page'), NO_CROP_CONTEXT)
ok('the prompt puts the address block ahead of the typed text',
  promptWithAttachments('为什么？', [QUESTION_ATTACHMENT]) === `${CONTEXT}\n\n为什么？`)
ok('the rendered user text keeps only the typed words',
  stripAttachmentContext(`${CONTEXT}\n\n为什么？`) === '为什么？')
ok('two hidden blocks are both stripped',
  stripAttachmentContext(`${CONTEXT}\n\ntext\n\n${CONTEXT}`) === 'text')
ok('a truncated block is cut to its opener',
  stripAttachmentContext(`before\n〔输入框附件〕\n"question"`) === 'before')
ok('the sent message can be parsed back for its quote row',
  parseAttachmentContext(`${CONTEXT}\n\n为什么？`).length === 1
  && parseAttachmentContext(`${CONTEXT}\n\n为什么？`)[0].id === 'q-1')
ok('an ordinary message has no attachments',
  parseAttachmentContext('为什么？').length === 0 && stripAttachmentContext('为什么？') === '为什么？')
ok('the human detail shows page, address and the crop path',
  attachmentDetailText(QUESTION_ATTACHMENT).includes('第 12 页')
  && attachmentDetailText(QUESTION_ATTACHMENT).includes('s-1.2')
  && attachmentDetailText(QUESTION_ATTACHMENT).includes('/crops/q-1.webp'))

/* ------------------------------------------------ the producer + pane -- */

const store = new Map()
const listeners = new Map()
let fetchMode = 'ok'
const originalWindow = globalThis.window
const originalFetch = globalThis.fetch
function createWindow() {
  return {
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)) },
      removeItem: key => { store.delete(key) },
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(handler)
    },
    removeEventListener(type, handler) {
      listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== handler))
    },
    dispatchEvent(event) {
      for (const handler of listeners.get(event.type) ?? []) handler(event)
      return true
    },
  }
}
try {
  globalThis.window = createWindow()
  globalThis.fetch = async () => {
    if (fetchMode === 'fail') throw new Error('no crop')
    return { ok: true, status: 200, json: async () => ({ ok: true, path: '/crops/q-1.webp' }) }
  }

  const added = await addQuestionToChat('book-1', 'c04', QUESTION, 's-1.2')
  const stored = readDrafts('book-1', 'c04')
  ok('a closed chat gets the chip in the draft store',
    added === true
    && Array.isArray(stored[attachmentDraftKey(QA_SLOT)])
    && stored[attachmentDraftKey(QA_SLOT)].length === 1, stored)
  ok('the composer text is not filled by the chip', stored[QA_SLOT] === undefined, stored)
  ok('the stored chip has the page + address and a preview',
    stored[attachmentDraftKey(QA_SLOT)][0].payload.page === 12
    && stored[attachmentDraftKey(QA_SLOT)][0].payload.address === 's-1.2'
    && stored[attachmentDraftKey(QA_SLOT)][0].preview === '/crops/q-1.webp', stored)
  ok('the store never contains the hidden prompt block',
    !JSON.stringify(stored).includes('〔输入框附件〕'))

  await addQuestionToChat('book-1', 'c04', QUESTION, 's-1.2')
  ok('clicking the same mark again does not add a second chip',
    readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)].length === 1)

  // A mounted pane takes the event and writes its own state; the announcer must
  // not also write the store.
  store.clear()
  let paneList = []
  const onInject = event => {
    const detail = event.detail
    if (detail.mode !== 'attachment' || detail.bookId !== 'book-1' || detail.code !== 'c04') return
    paneList = addAttachment(paneList, detail.attachment)
    detail.handled = true
  }
  listeners.set('pdfdesk:question-inject', [onInject])
  await addQuestionToChat('book-1', 'c04', QUESTION, 's-1.2')
  ok('an open pane receives one chip and the store stays untouched',
    paneList.length === 1 && readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)] === undefined,
    { paneList, stored: readDrafts('book-1', 'c04') })
  await addQuestionToChat('book-1', 'c04', QUESTION, 's-1.2')
  ok('the pane dedupes the same mark too', paneList.length === 1)
  listeners.set('pdfdesk:question-inject', [])

  // No crop: the chip still exists and the send path only needs page/address.
  fetchMode = 'fail'
  await addQuestionToChat('book-1', 'c04', { ...QUESTION, id: 'q-3', name: '疑问 5' }, '')
  const noCrop = readDrafts('book-1', 'c04')[attachmentDraftKey(QA_SLOT)]
  ok('a failed crop still adds the chip with an empty preview',
    noCrop.some(item => item.id === 'q-3' && item.preview === '' && item.payload.address === ''), noCrop)
} finally {
  globalThis.window = originalWindow
  globalThis.fetch = originalFetch
  store.clear()
  listeners.clear()
}

/* ------------------------------------------------------------- the UI -- */

const questions = source('features/questions/questions.js')
const side = source('features/reader/side.js')
const reader = source('features/reader/reader.js')
const pane = source('features/chat/pane.js')
const composer = source('features/chat/attachments.js')
const model = source('features/chat/attachment-model.js')

ok('the mark owns the context menu and the empty page does not',
  (questions.match(/onContextMenu/gu) ?? []).length === 1
  && questions.includes('setMenu({ x: event.clientX, y: event.clientY')
  // The label goes through the locale now (the key was added once the locale
  // owner freed the file); the menu still carries exactly these two rows.
  && questions.includes("label: format('questionAddToChat')")
  && questions.includes("label: format('trashAction')"))
ok('the menu is the shared floating primitive in a body portal',
  questions.includes("from 'react-dom'")
  && questions.includes("from '../reader/chrome.js'")
  && questions.includes('createPortal(h(FallbackMenu')
  && questions.includes('document.body'))
ok('the delete row keeps the existing delete handler',
  questions.includes('run: () => props.onDelete(menu.question.id)'))
ok('both PDF surfaces pass the add handler',
  side.includes('onAsk: question =>')
  && reader.includes('onAsk: question =>')
  && side.includes('addQuestionToChat(bookId, code, question, address)')
  && reader.includes('addQuestionToChat(reader.bookId, reader.code, question, address)'))
ok('drawing no longer announces a question',
  !side.includes('announceQuestionImage') && !side.includes('injectQuestionLine'))
ok('the composer uses the reusable strip and the sent quote row',
  pane.includes('ComposerAttachments')
  && pane.includes('MessageAttachmentQuote')
  && pane.includes('promptWithAttachments')
  && pane.includes('stripAttachmentContext')
  && pane.includes('parseAttachmentContext')
  && pane.includes('attachmentDraftKey'))
const inboxAt = pane.indexOf('const onQuestionInject = event => {')
const inboxEnd = pane.indexOf('window.addEventListener(QUESTION_INJECT_EVENT, onQuestionInject)')
const inboxBlock = inboxAt >= 0 && inboxEnd > inboxAt ? pane.slice(inboxAt, inboxEnd) : ''
ok('the inbox handler writes a chip, never sends or opens anything',
  inboxBlock.includes('detail.mode === \'attachment\'')
  && inboxBlock.includes('addAttachment(')
  && inboxBlock.includes('detail.handled = true')
  && !/sendDraft|setSlot\(|setChatChapter|setSessionPanelOpen|createChatSession/u.test(inboxBlock),
  inboxBlock.slice(0, 500))
ok('the composer component itself is kind-agnostic',
  !composer.includes("kind === 'question'")
  && !composer.includes("kind === 'quote'")
  && !composer.includes("kind === 'artifact'"))
ok('the model keeps the kinds behind one detail switch',
  model.includes("item.kind === 'question'")
  && model.includes("item.kind === 'quote'")
  && model.includes("item.kind === 'artifact'"))
ok('the sent prompt is JSON of kind/id/label/payload only',
  model.includes('JSON.stringify(attachments.map(item => ({')
  && model.includes("payload: item.kind === 'question'")
  && model.includes('image: item.preview')
  && model.includes(': item.payload'))

/* ------------------------------------------ the sent quote row (artifact) -- */

// The row a send leaves above the bubble. Calling the component directly is
// enough: it holds no hook, so the element tree is exactly what React paints.
const opened = []
const artifactQuote = MessageAttachmentQuote({
  attachments: [ARTIFACT_ATTACHMENT],
  onOpen: item => opened.push(item),
})
const artifactRows = artifactQuote.props.children[1].props.children
ok('the sent row shows 产物：<name> for an artifact, with no repeated name',
  artifactRows.length === 1
  && artifactRows[0].props.children[0] === null
  && artifactRows[0].props.children[1].props.children === '产物：a',
  artifactRows[0].props)
artifactRows[0].props.children[1].props.onClick()
ok('clicking that row hands the whole attachment to the opener',
  opened.length === 1 && opened[0].kind === 'artifact'
  && opened[0].payload.stem === 'a', opened)
ok('the row summary names the label',
  artifactQuote.props.children[0].props.title === '引用：a', artifactQuote.props.children[0].props.title)
const questionQuote = MessageAttachmentQuote({ attachments: [QUESTION_ATTACHMENT], onOpen: () => {} })
const questionRows = questionQuote.props.children[1].props.children
ok('a question row keeps its name and its address',
  questionRows[0].props.children[0].props.children === '疑问 3'
  && questionRows[0].props.children[1].props.children === 's-1.2', questionRows[0].props)
ok('the quote row itself still never branches on a kind',
  !composer.includes("kind === 'artifact'")
  && composer.includes('attachmentQuoteRow('))

/* -------------------------------------- the sent quote row (quote chip) -- */

// A quote's row is the same link-or-text decision its model row made: the
// address opens the passage, and a passage with no address must not look
// clickable. `MessageAttachmentQuote` is hook-free, so calling it is the tree
// React would paint.
const openedQuotes = []
const linkedQuote = MessageAttachmentQuote({ attachments: [QUOTE], onOpen: item => openedQuotes.push(item) })
const linkedRows = linkedQuote.props.children[1].props.children
ok('a quote row with an address is the clickable way back',
  linkedRows.length === 1
  && linkedRows[0].props.children[0].props.children === QUOTE.label
  && linkedRows[0].props.children[1].props.className === 'md-chat-attachment-link'
  && linkedRows[0].props.children[1].props.children === 's-1.2',
  linkedRows[0].props)
linkedRows[0].props.children[1].props.onClick()
ok('clicking it hands the whole quote to the opener',
  openedQuotes.length === 1 && openedQuotes[0].kind === 'quote'
  && openedQuotes[0].payload.address === 's-1.2', openedQuotes)
ok('the quote row summary names its opening words',
  linkedQuote.props.children[0].props.title === `引用：${QUOTE.label}`,
  linkedQuote.props.children[0].props.title)
const addresslessQuote = MessageAttachmentQuote({
  attachments: [{ kind: 'quote', id: 'quote::x', label: '一句话', payload: { address: '' } }],
  onOpen: () => { throw new Error('an addressless quote must not be clickable') },
})
const addresslessRows = addresslessQuote.props.children[1].props.children
ok('a quote row without an address renders as text, not a dead button',
  addresslessRows[0].props.children[0] === null
  && addresslessRows[0].props.children[1].props.className === 'md-chat-attachment-text'
  && typeof addresslessRows[0].props.children[1].props.onClick === 'undefined',
  addresslessRows[0].props)
const picked = []
const pickButton = QuotePickButton({ onPick: () => picked.push('引用') })
ok('the one quote action is a small button with the existing copy',
  pickButton.props.className.includes('md-chat-quote-pick')
  && pickButton.props.className.includes('md-btn-small')
  && pickButton.props.children === '引用'
  && pickButton.props['aria-label'] === '引用所选', pickButton.props)
pickButton.props.onClick()
ok('pressing it runs the one add action', picked.length === 1 && picked[0] === '引用')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`ATTACHMENTS FAILED (${failures})`)
  process.exit(1)
}
console.log('attachments ok')
