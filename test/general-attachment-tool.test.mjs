/**
 * G3: on-demand read-only access to one general Session's attachment library.
 *
 *   node test/general-attachment-tool.test.mjs
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { addGeneralAttachment, generalAttachmentDir } from '../src/host/stores/general-attachments.js'
import { createGeneralAttachmentTool, GENERAL_ATTACHMENT_TOOL_NAME } from '../src/host/general-attachment-tool.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-general-attachments-tool-'))
const savedImages = []
const pdfCalls = []
let pdfMode = 'pages'
const tool = createGeneralAttachmentTool({
  root,
  script: 'pdf_text.py',
  runText: async (script, args) => {
    pdfCalls.push({ script, args })
    return JSON.stringify(pdfMode === 'none' ? { pages: [] } : { pages: [{ page: 1, text: 'PDF 第一页正文。' }, { page: 2, text: '第二页。' }] })
  },
  saveImage: async file => {
    savedImages.push(file)
    return { attachmentId: 'img-1', mediaType: file.mediaType, bytes: file.data.length, width: 2, height: 2, name: file.name }
  },
  applies: async sessionId => sessionId === 's-general',
})
const exec = { agent: { id: 's-general' } }
const run = (args, caller = exec) => tool.execute(args, caller)

try {
  ok('tool has the frozen name and only applies to its general session',
    tool.name === GENERAL_ATTACHMENT_TOOL_NAME && tool.name === 'general_attachment_read'
      && (await tool.applies('s-general')) === true && (await tool.applies('s-other')) === false)

  const textBody = '这是一份会话附件。\n第二行。'
  await addGeneralAttachment({ root, sessionId: 's-general', name: 'notes.txt', data: Buffer.from(textBody, 'utf8') })
  await addGeneralAttachment({ root, sessionId: 's-general', name: 'paper.pdf', data: Buffer.from('%PDF-fake', 'utf8') })
  await addGeneralAttachment({ root, sessionId: 's-general', name: 'picture.png', data: Buffer.from([137, 80, 78, 71, 1, 2, 3]) })
  await addGeneralAttachment({ root, sessionId: 's-general', name: 'archive.zip', data: Buffer.from('PK-fake', 'utf8') })
  await addGeneralAttachment({ root, sessionId: 's-other', name: 'secret.txt', data: Buffer.from('other', 'utf8') })

  const list = await run({ action: 'list' })
  ok('list reports this session library location and items, never the other session files',
    list.ok === true && list.dir === generalAttachmentDir(root, 's-general') && list.total === 4
      && list.items.some(item => item.name === 'paper.pdf' && item.kind === 'pdf')
      && !list.items.some(item => item.name === 'secret.txt')
      && !JSON.stringify(list).includes('secret'), list)
  const text = await run({ action: 'read', name: 'notes.txt' })
  ok('read returns a text attachment as UTF-8 with citation and no truncation',
    text.ok === true && text.kind === 'text' && text.text === textBody && text.truncated === false
      && text.citation === '附件《notes.txt》', text)
  const pdf = await run({ action: 'read', name: 'paper.pdf' })
  ok('read extracts a PDF text layer through pdf_text.py and identifies it as PDF text',
    pdf.ok === true && pdf.kind === 'pdf' && pdf.text.includes('PDF 第一页正文') && pdf.text.includes('第 2 页')
      && pdf.citation.includes('PDF 文字层') && pdfCalls[0].script === 'pdf_text.py'
      && pdfCalls[0].args[0] === join(generalAttachmentDir(root, 's-general'), 'paper.pdf'), { pdf, pdfCalls })
  pdfMode = 'none'
  const scanned = await run({ action: 'read', name: 'paper.pdf' })
  ok('a PDF without a text layer returns a clear no-OCR refusal instead of pretending to read it',
    scanned.ok === false && scanned.error.includes('扫描件'), scanned)
  pdfMode = 'pages'

  const image = await run({ action: 'read', name: 'picture.png' })
  const blocks = tool.output.render({ action: 'read' }, image)
  ok('a common image becomes a native image block through the attachment service',
    image.ok === true && image.kind === 'image' && image.image.attachmentId === 'img-1'
      && savedImages[0].mediaType === 'image/png' && savedImages[0].name === 'picture.png'
      && blocks[0].type === 'text' && blocks[0].text.includes('picture.png') && blocks[1].type === 'image', { image, blocks })

  const binary = await run({ action: 'read', name: 'archive.zip' })
  const missing = await run({ action: 'read', name: 'secret.txt' })
  const wrongAction = await run({ action: 'remove', name: 'notes.txt' })
  ok('unsupported binaries, cross-session/unknown names and non-read actions return ok:false without touching files',
    binary.ok === false && binary.kind === 'file' && missing.ok === false
      && wrongAction.ok === false
      && (await readFileBytes(join(generalAttachmentDir(root, 's-general'), 'notes.txt'))) === textBody, { binary, missing, wrongAction })

  const big = 'a'.repeat(33000)
  await addGeneralAttachment({ root, sessionId: 's-general', name: 'big.txt', data: Buffer.from(big, 'utf8') })
  const clipped = await run({ action: 'read', name: 'big.txt' })
  ok('large text attachments are clipped to the tool budget and marked truncated',
    clipped.ok === true && clipped.truncated === true && clipped.text.length === 32000, { length: clipped.text?.length })

  const index = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  ok('index gates the attachment tool with the same general-session predicate and registers it through the tools table',
    index.includes('createGeneralAttachmentTool({') && index.includes('const appliesToGeneral = async sessionId =>')
      && index.includes('root: () => generalAttachmentSettings.currentRoot()')
      && index.includes('new GeneralAttachmentSettingsStore(config.generalAttachmentSettingsPath, config.generalAttachmentsDir)')
      && index.includes('[generalAttachmentTool.name, generalAttachmentTool]')
      && index.includes('applies: appliesToGeneral'), index.slice(0, 120))
} finally {
  await rm(root, { recursive: true, force: true })
}

async function readFileBytes(path) {
  return readFileSync(path, 'utf8')
}

if (failures > 0) { console.log(`GENERAL ATTACHMENT TOOL FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general attachment tool ok (${checks} checks)`)
