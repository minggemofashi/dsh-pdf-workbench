/**
 * G3-PDF-EMBED: isolated general-attachment PDF viewer helpers and wiring.
 *
 *   node test/general-pdf.test.mjs
 */
import { readFileSync } from 'node:fs'
import {
  GENERAL_PDF_MAX_ZOOM,
  GENERAL_PDF_MIN_ZOOM,
  GENERAL_PDF_ZOOM_STEP,
  clampGeneralPdfZoom,
  generalPdfFitScale,
} from '../src/client/features/general/pdf-viewer.js'
import { zh, en } from '../src/client/shared/locale.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

ok('relative PDF zoom is clamped to a readable bounded range and invalid values fall back to 100%',
  GENERAL_PDF_MIN_ZOOM === 0.5 && GENERAL_PDF_MAX_ZOOM === 3 && GENERAL_PDF_ZOOM_STEP === 1.25
    && clampGeneralPdfZoom(0.01) === 0.5 && clampGeneralPdfZoom(99) === 3
    && clampGeneralPdfZoom(1.5625) === 1.56 && clampGeneralPdfZoom(NaN) === 1
    && clampGeneralPdfZoom(-2) === 1 && clampGeneralPdfZoom('') === 1)
ok('fit-width scale leaves a 32px gutter, uses the widest page, and never collapses or blows up',
  generalPdfFitScale(932, 612) === 1.47
    && generalPdfFitScale(250, 600) === 0.5
    && generalPdfFitScale(2000, 600) === 2.2
    && generalPdfFitScale(0, 600) === 1 && generalPdfFitScale(800, 0) === 1
    && generalPdfFitScale(NaN, 600) === 1, {
    regular: generalPdfFitScale(932, 612), small: generalPdfFitScale(250, 600), large: generalPdfFitScale(2000, 600),
  })

const viewer = readFileSync(new URL('../src/client/features/general/pdf-viewer.js', import.meta.url), 'utf8')
const pane = readFileSync(new URL('../src/client/features/general/pane.js', import.meta.url), 'utf8')
const style = readFileSync(new URL('../src/client/features/general/style.js', import.meta.url), 'utf8')

ok('viewer loads the vendored pdf.js with safe evaluation off, asset URLs, page geometry and the shared canvas painter',
  viewer.includes('loadPdfjs') && viewer.includes('pdfAssetUrls') && viewer.includes('getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() })')
    && viewer.includes('next.numPages') && viewer.includes('getViewport({ scale: 1 })') && viewer.includes('paintPageCanvas(page, canvas, props.scale)'))
ok('viewer cancels a running page render and destroys the loading task on unmount or retry',
  viewer.includes('task.cancel()') && viewer.includes('request.destroy()') && viewer.includes('[url, reloadKey]')
    && viewer.includes('alive = false'))
ok('pages are lazy-painted through IntersectionObserver, resize-aware, and provide a retry state',
  viewer.includes('new IntersectionObserver') && viewer.includes("rootMargin: '600px 0px'")
    && viewer.includes('new ResizeObserver(measure)') && viewer.includes('md-gen-pdf-retry')
    && viewer.includes('setReloadKey(value => value + 1)'))
ok('viewer reads only the session-scoped general attachment URL and keeps raw new-tab links',
  viewer.includes('const url = generalAttachmentUrl(props.sessionId, props.name)')
    && (viewer.match(/target: '_blank'/g) ?? []).length === 2
    && viewer.includes("rel: 'noopener noreferrer'") && viewer.includes('generalPdfOpenTab'))

ok('attachment rows open PDFs in-column on a normal click while modifier clicks keep the link new-tab fallback',
  pane.includes("import { GeneralAttachmentPdfViewer } from './pdf-viewer.js'")
    && pane.includes("'data-general-pdf-open': item.kind === 'pdf' ? 'inline' : undefined")
    && pane.includes('event.metaKey || event.ctrlKey || event.shiftKey || event.altKey')
    && pane.includes('event.preventDefault()') && pane.includes('props.onOpenPdf(item)')
    && pane.includes("target: '_blank', rel: 'noopener noreferrer'"))
ok('GeneralChat tracks one or more PDF tabs and renders the active attachment in the main column above chat/document views',
  pane.includes('const [openPdfTabs, setOpenPdfTabs] = useState(() => readGeneralChatView(sessionId).openPdfTabs)')
    && pane.includes('const [activePdfName, setActivePdfName] = useState(() => readGeneralChatView(sessionId).activePdfName)')
    && pane.includes('const activePdf = activePdfName !== \'\' && openPdfTabs.includes(activePdfName) ? activePdfName : \'\'')
    && pane.includes("h(GeneralAttachmentPdfViewer, { key: `${sessionId}:${activePdf}`, sessionId, name: activePdf })")
    && pane.includes("'data-general-pdf-tab': name")
    && pane.includes('setOpenPdfTabs(previous => previous.includes(name) ? previous : [...previous, name])'))
ok('opening a PDF closes the popover and leaves the chat, while document tabs clear PDF activation and PDF tabs clear the open document',
  pane.includes('onOpenPdf: item => openPdfAttachment(item.name)')
    && pane.includes('setAttachmentsOpen(false)')
    && pane.includes('onRemoved: name => {') && pane.includes('previous.filter(item => item !== name)')
    && (pane.match(/setActivePdfName\(''\)/g) ?? []).length >= 3
    && pane.includes('onClick: () => { setDocActionError(\'\'); setActivePdfName(\'\'); setOpenDocumentId(document.id); setOpenDocumentQuestionId(\'\') }'))

ok('all PDF viewer locale keys exist in both languages with matching placeholders',
  [...Object.keys(zh).filter(key => key.startsWith('generalPdf') || key === 'generalAttachmentOpenPdf')].every(key =>
    typeof en[key] === 'string'
      && (zh[key].match(/\{\w+\}/g) ?? []).sort().join(',') === (en[key].match(/\{\w+\}/g) ?? []).sort().join(',')),
  Object.keys(zh).filter(key => key.startsWith('generalPdf') || key === 'generalAttachmentOpenPdf').filter(key => typeof en[key] !== 'string'))
const pdfStyle = style.slice(style.indexOf('G3 PDF embed'), style.indexOf('Shelf entry'))
ok('viewer styles are token-only and do not introduce hard-coded colours or a new shadow',
  pdfStyle.includes('.md-gen-pdfview') && pdfStyle.includes('.md-gen-pdfscroll') && pdfStyle.includes('.md-gen-pdf-page')
    && !/#[0-9a-fA-F]{3,8}\b/.test(pdfStyle) && !/\brgb\(|\bhsl\(/.test(pdfStyle)
    && !pdfStyle.includes('linear-gradient') && !pdfStyle.includes('backdrop-filter'))

if (failures > 0) { console.log(`GENERAL PDF FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general pdf ok (${checks} checks)`)
