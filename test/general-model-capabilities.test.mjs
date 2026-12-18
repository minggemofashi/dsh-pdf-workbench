/**
 * G3 attachment-capability warnings: public LLM metadata probe and pure draft
 * classification/warning derivation.
 *
 *   node test/general-model-capabilities.test.mjs
 */
import { readFileSync } from 'node:fs'
import {
  generalDraftAttachmentKind,
  generalDraftAttachmentWarnings,
  loadGeneralModelCapabilities,
} from '../src/client/features/general/attachments.js'
import { generalModelCapabilities } from '../src/host/general-model-capabilities.js'
import { zh, en } from '../src/client/shared/locale.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const file = (name, type = '') => ({ name, type })
ok('draft warning classification matches the read tool kinds: text, PDF, raster images, unsupported binary',
  generalDraftAttachmentKind(file('note.txt', 'text/plain'), 'note.txt') === 'text'
    && generalDraftAttachmentKind(file('diagram.svg', 'image/svg+xml'), 'diagram.svg') === 'text'
    && generalDraftAttachmentKind(file('paper.pdf', 'application/pdf'), 'paper.pdf') === 'pdf'
    && generalDraftAttachmentKind(file('photo.PNG', ''), 'photo.PNG') === 'image'
    && generalDraftAttachmentKind(file('paste', 'image/png'), 'paste') === 'image'
    && generalDraftAttachmentKind(file('archive.zip', 'application/zip'), 'archive.zip') === 'binary'
    && generalDraftAttachmentKind(file('blob.bin', 'application/octet-stream'), 'blob.bin') === 'binary')

const drafts = [
  { name: 'note.txt', file: file('note.txt', 'text/plain') },
  { name: 'paper.pdf', file: file('paper.pdf', 'application/pdf') },
  { name: 'scan.png', file: file('scan.png', 'image/png') },
  { name: 'archive.zip', file: file('archive.zip', 'application/zip') },
  { name: 'archive.zip', file: file('archive.zip', 'application/zip') },
]
const unknownWarnings = generalDraftAttachmentWarnings(drafts, null)
ok('missing capability metadata warns for image drafts and lists unique binary names while text/PDF stay quiet',
  unknownWarnings.imageWarning === true && unknownWarnings.binaryNames.join('|') === 'archive.zip', unknownWarnings)
ok('a declared text-only model or known-false metadata still produces the conservative image warning',
  generalDraftAttachmentWarnings(drafts, { known: true, inputModalities: ['text'] }).imageWarning === true
    && generalDraftAttachmentWarnings(drafts, { known: false, inputModalities: null }).imageWarning === true)
ok('only a known declaration that includes image removes the image warning; binary warning is independent',
  generalDraftAttachmentWarnings(drafts, { known: true, inputModalities: ['text', 'image'] }).imageWarning === false
    && generalDraftAttachmentWarnings(drafts, { known: true, inputModalities: ['text', 'image'] }).binaryNames.join('|') === 'archive.zip'
    && generalDraftAttachmentWarnings(drafts.slice(0, 2), { known: false, inputModalities: null }).imageWarning === false
    && generalDraftAttachmentWarnings(drafts.slice(0, 2), null).binaryNames.length === 0
    && generalDraftAttachmentWarnings([], { known: true, inputModalities: ['text'] }).imageWarning === false)

const realFetch = globalThis.fetch
const calls = []
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), method: init?.method ?? '' })
  const text = String(url)
  if (text.includes('model=declared')) {
    return new Response(JSON.stringify({ ok: true, known: true, inputModalities: ['image', 'text', 'audio', 'image'] }), { status: 200 })
  }
  if (text.includes('model=unknown')) {
    return new Response(JSON.stringify({ ok: true, known: false, inputModalities: null }), { status: 200 })
  }
  return new Response(JSON.stringify({ ok: false, error: { message: 'probe unavailable' } }), { status: 503 })
}
try {
  const declared = await loadGeneralModelCapabilities('alpha route', 'declared')
  ok('capability transport asks the exact provider/model route and keeps only normalized image/text modalities',
    calls.at(-1)?.method === 'GET'
      && calls.at(-1)?.url === 'pdfdesk/general/model-capabilities?provider=alpha%20route&model=declared'
      && declared.known === true && declared.inputModalities.join(',') === 'image,text', { call: calls.at(-1), declared })
  const unknown = await loadGeneralModelCapabilities('alpha', 'unknown')
  ok('the Host declaring no modalities stays unknown in the client instead of being guessed from the model id',
    unknown.known === false && unknown.inputModalities === null, unknown)
  const beforeEmpty = calls.length
  const empty = await loadGeneralModelCapabilities('', 'model')
  ok('an empty provider/model skips the network probe and stays unknown', empty.known === false && empty.inputModalities === null
    && calls.length === beforeEmpty, empty)
  let rejected = false
  try { await loadGeneralModelCapabilities('alpha', 'secret') } catch { rejected = true }
  ok('a failed capability probe rejects to the composer catch path rather than claiming support', rejected)
} finally {
  globalThis.fetch = realFetch
}

const probeCalls = []
const fakeLlm = {
  async resolveModelInfo(provider, model) {
    probeCalls.push(`${provider}/${model}`)
    if (model === 'vision') return { provider, id: model, name: 'Vision', inputModalities: ['image', 'text', 'audio', 'image'] }
    if (model === 'text-only') return { provider, id: model, name: 'Text only', inputModalities: ['text'] }
    if (model === 'throws') throw new Error('adapter unavailable')
    return { provider, id: model, name: 'No modality metadata' }
  },
}
const declaredHost = await generalModelCapabilities(fakeLlm, 'alpha', 'vision')
ok('Host capability helper asks llm.resolveModelInfo for the exact route and returns only unique text/image modalities',
  probeCalls.at(-1) === 'alpha/vision' && declaredHost.known === true
    && declaredHost.inputModalities.join(',') === 'image,text', { call: probeCalls.at(-1), declaredHost })
const textOnlyHost = await generalModelCapabilities(fakeLlm, 'alpha', 'text-only')
ok('Host capability helper reports a declared text-only model without inventing image support',
  textOnlyHost.known === true && textOnlyHost.inputModalities.join(',') === 'text', textOnlyHost)
const absentHost = await generalModelCapabilities(fakeLlm, 'alpha', 'no-metadata')
const failedHost = await generalModelCapabilities(fakeLlm, 'alpha', 'throws')
const noLlm = await generalModelCapabilities(undefined, 'alpha', 'no-metadata')
const emptyHost = await generalModelCapabilities(fakeLlm, '', 'vision')
ok('Host capability helper fails closed to unknown for absent metadata, failed resolution, missing service or empty route',
  absentHost.known === false && absentHost.inputModalities === null
    && failedHost.known === false && failedHost.inputModalities === null
    && noLlm.known === false && noLlm.inputModalities === null
    && emptyHost.known === false && emptyHost.inputModalities === null, { absentHost, failedHost, noLlm, emptyHost })

const pane = readFileSync(new URL('../src/client/features/general/pane.js', import.meta.url), 'utf8')
const index = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
ok('GeneralChat probes capability for the currently selected provider and exact model, not a global default',
  pane.includes('loadGeneralModelCapabilities(currentProvider, currentModelId)')
    && pane.includes('const currentModelId =') && pane.includes('}, [currentProvider, currentModelId])')
    && pane.includes("setModelCapabilities({ status: 'ready', known: false, inputModalities: null })"))
ok('composer renders per-kind yellow capability warnings without replacing the base attachment/tool note',
  pane.includes('generalDraftAttachmentWarnings(') && pane.includes("'data-general-warning': 'image'")
    && pane.includes("'data-general-warning': 'binary'")
    && pane.includes("format('generalAttachmentModelImageWarning')")
    && pane.includes("format('generalAttachmentBinaryWarning')")
    && pane.includes("h('p', { className: 'md-gen-draft-warning', role: 'status' }, format('generalAttachmentsNotReadable'))"))
ok('Host plugin wires the capability helper to ctx.get(llm) without requiring the service or changing any profile',
  index.includes("import { generalModelCapabilities as probeGeneralModelCapabilities } from './src/host/general-model-capabilities.js'")
    && index.includes("generalModelCapabilities: (provider, model) => probeGeneralModelCapabilities(ctx.get('llm'), provider, model)"))
ok('both new warning strings exist in Chinese and English without placeholders',
  typeof zh.generalAttachmentModelImageWarning === 'string' && typeof zh.generalAttachmentBinaryWarning === 'string'
    && typeof en.generalAttachmentModelImageWarning === 'string' && typeof en.generalAttachmentBinaryWarning === 'string'
    && !zh.generalAttachmentModelImageWarning.includes('{') && !en.generalAttachmentBinaryWarning.includes('{'))

if (failures > 0) { console.log(`GENERAL MODEL CAPABILITIES FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general model capabilities ok (${checks} checks)`)
