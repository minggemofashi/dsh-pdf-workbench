/**
 * Selectable PDF text for one rendered page (MVP: one page at a time).
 *
 * The canvas stays the visual page; while the reader picks 「选择文字」 this
 * component mounts PDF.js's own TextLayer over it. The layer is transparent
 * text only, so native drag-selection, keyboard selection and Ctrl+C work
 * without changing how a page is painted. A small floating bar offers copy and
 * quote-to-chat; nothing is persisted as an annotation.
 *
 * @module dsh-pdf-workbench/client/features/reader/text-select
 */
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { format } from '../../shared/locale.js'
import { loadPdfjs } from '../../shared/pdfjs.js'
import { request } from '../../shared/api.js'
import { addQuoteToChat } from '../workspace/address-bridge.js'

async function copyText(text) {
  try {
    const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard
    if (clipboard !== null && clipboard !== undefined && typeof clipboard.writeText === 'function') {
      await clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy selection copy path.
  }
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
  const input = document.createElement('textarea')
  input.value = text
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.left = '-9999px'
  document.body.appendChild(input)
  input.select()
  let ok = false
  try { ok = document.execCommand('copy') === true } catch { ok = false }
  input.remove()
  return ok
}

/**
 * One page's transparent PDF.js text layer plus the selection action bar.
 * @param {{ doc: object, pageNumber: number, scale?: number|null, bookId: string, code: string }} props - displayed page and chapter.
 * @returns {import('react').ReactElement} the layer.
 */
export function PdfTextSelectLayer(props) {
  const layerRef = useRef(null)
  const rootRef = useRef(null)
  const [bar, setBar] = useState(null)
  const [status, setStatus] = useState('')
  const [fallback, setFallback] = useState({ state: 'idle', text: '' })

  useEffect(() => {
    const node = layerRef.current
    if (node === null || props.doc === null || props.doc === undefined || !Number.isFinite(Number(props.pageNumber))) return undefined
    let selectCancelled = false
    let layer = null
    node.replaceChildren()
    setBar(null)
    setStatus('')
    setFallback({ state: 'idle', text: '' })
    // PDF.js's own selection guard: while the pointer is down, cover the layer
    // with the end-of-content box so a drag cannot jump past the page's text.
    const beginSelection = () => { node.classList.add('selecting') }
    const endSelection = () => { node.classList.remove('selecting') }
    node.addEventListener('mousedown', beginSelection)
    document.addEventListener('pointerup', endSelection)
    document.addEventListener('pointercancel', endSelection)
    window.addEventListener('blur', endSelection)
    const setup = async () => {
      const page = await props.doc.getPage(props.pageNumber)
      if (selectCancelled) return
      const textContent = await page.getTextContent()
      if (selectCancelled) return
      const items = Array.isArray(textContent?.items) ? textContent.items : []
      const hasPdfText = items.some(item => item !== null && typeof item === 'object'
        && typeof item.str === 'string' && item.str.trim() !== '')
      if (!hasPdfText) {
        // Scanned pages have no PDF text layer: fall back to the OCR text the
        // Host already stores for this page, shown as a selectable panel.
        setFallback({ state: 'loading', text: '' })
        request('POST', 'chapter-ocr', {
          action: 'page-text', book: props.bookId, code: props.code, page: props.pageNumber,
        }).then(payload => {
          if (selectCancelled) return
          const text = payload !== null && typeof payload === 'object' && typeof payload.text === 'string'
            ? payload.text : ''
          setFallback(text.trim() === '' ? { state: 'empty', text: '' } : { state: 'ready', text })
        }, () => {
          if (!selectCancelled) setFallback({ state: 'empty', text: '' })
        })
        return
      }
      const lib = await loadPdfjs()
      if (selectCancelled) return
      const host = node.parentElement
      const base = page.getViewport({ scale: 1 })
      const cw = host !== null && host !== undefined && host.clientWidth > 0 ? host.clientWidth : base.width
      const ch = host !== null && host !== undefined && host.clientHeight > 0 ? host.clientHeight : base.height
      const scale = cw > 0 && base.width > 0 ? cw / base.width : (Number(props.scale) > 0 ? Number(props.scale) : 1)
      const viewport = page.getViewport({ scale })
      node.style.setProperty('--total-scale-factor', String(scale))
      node.style.setProperty('--scale-factor', String(scale))
      node.style.setProperty('--scale-round-x', '1px')
      node.style.setProperty('--scale-round-y', '1px')
      layer = new lib.TextLayer({ textContentSource: textContent, container: node, viewport })
      await layer.render()
      if (selectCancelled) {
        try { layer.cancel() } catch { /* already done */ }
        return
      }
      node.style.width = `${cw}px`
      node.style.height = `${Math.max(1, ch)}px`
      const end = document.createElement('div')
      end.className = 'endOfContent'
      node.append(end)
    }
    void setup().catch(() => {
      if (!selectCancelled) setBar(null)
    })
    return () => {
      selectCancelled = true
      if (layer !== null && typeof layer.cancel === 'function') {
        try { layer.cancel() } catch { /* already done */ }
      }
      node.removeEventListener('mousedown', beginSelection)
      document.removeEventListener('pointerup', endSelection)
      document.removeEventListener('pointercancel', endSelection)
      window.removeEventListener('blur', endSelection)
      node.classList.remove('selecting')
      node.replaceChildren()
    }
  }, [props.doc, props.pageNumber, props.scale])

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onSelection = event => {
      const target = event.target
      if (target !== null && target !== undefined && typeof target.closest === 'function'
        && target.closest('.md-pdf-text-actions') !== null) return
      const node = rootRef.current
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (node === null || selection === null || selection === undefined || selection.rangeCount < 1 || selection.isCollapsed) {
        setBar(null)
        return
      }
      const range = selection.getRangeAt(0)
      if (!node.contains(range.startContainer) && !node.contains(range.endContainer)) {
        setBar(null)
        return
      }
      const text = String(selection).trim()
      if (text === '') {
        setBar(null)
        return
      }
      const rect = range.getBoundingClientRect()
      const width = typeof window.innerWidth === 'number' ? window.innerWidth : 1024
      const x = Math.max(120, Math.min((rect.left + rect.width / 2), width - 120))
      setBar({ text, x, y: Math.max(56, rect.top) })
      setStatus('')
    }
    document.addEventListener('mouseup', onSelection, true)
    document.addEventListener('keyup', onSelection, true)
    return () => {
      document.removeEventListener('mouseup', onSelection, true)
      document.removeEventListener('keyup', onSelection, true)
    }
  }, [props.doc, props.pageNumber])

  const barNode = bar === null
    ? null
    : h('div', {
      className: 'md-pdf-text-actions',
      role: 'toolbar',
      'aria-label': format('textSelect'),
      style: {
        position: 'fixed', left: `${bar.x}px`, top: `${bar.y}px`, transform: 'translate(-50%, -100%)',
        display: 'flex', alignItems: 'center', gap: '4px', padding: '4px', zIndex: 80,
        background: 'var(--pdf-surface)', border: '1px solid var(--pdf-border-strong)',
        borderRadius: '6px', boxShadow: 'var(--pdf-shadow)', pointerEvents: 'auto',
      },
      onMouseDown: event => event.preventDefault(),
    },
      h('button', {
        type: 'button', className: 'md-btn md-btn-small',
        onClick: () => {
          void copyText(bar.text).then(ok => { if (ok) setStatus('copied') })
        },
      }, format('textSelectCopy')),
      h('button', {
        type: 'button', className: 'md-btn md-btn-small',
        onClick: () => {
          const ok = addQuoteToChat(props.bookId, props.code, {
            text: bar.text, address: '', page: props.pageNumber, excerpt: true,
          })
          if (ok) setStatus('quoted')
        },
      }, format('textSelectQuote')),
      status === '' ? null : h('span', { style: { color: 'var(--pdf-text-sub)', fontSize: '12px', padding: '0 4px' } },
        format(status === 'copied' ? 'textSelectCopied' : 'textSelectQuoted')))

  const fallbackNode = fallback.state === 'idle'
    ? null
    : h('div', {
      className: 'md-pdf-text-fallback',
      role: 'region',
      'aria-label': format('textSelect'),
    },
      h('div', { className: 'md-pdf-text-fallback-head' },
        fallback.state === 'ready'
          ? format('textSelectOcrFallback')
          : fallback.state === 'loading' ? format('readerLoading') : format('textSelectNoText')),
      fallback.state === 'ready' ? h('div', { className: 'md-pdf-text-fallback-body' }, fallback.text) : null)

  return h('div', { className: 'md-pdf-text-select', ref: rootRef },
    h('div', { className: 'md-pdf-text-layer', ref: layerRef }),
    fallbackNode,
    barNode)
}
