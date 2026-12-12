/**
 * The translated page as a live DOM text layer: the typesetter's own
 * box/baseline/leading records, so text stays crisp at any zoom.
 *
 * KaTeX loads lazily on the first page that needs a formula; a block that still
 * does not fit after the 6 % allowance keeps its size and is outlined instead.
 * @module dsh-pdf-workbench/client/features/reader/overlay
 */

import { h, useEffect, useMemo, useRef, useState } from '../../shared/react.js'

    // The translated overlay is a DOM text layer when the page has a layout
    // record: the same `box`/`baseline`/`leadingPt` the typesetter measured, so
    // the text is crisp at any zoom and a frame can never be smaller than the
    // words it reveals. Pages without a layout keep the bitmap path untouched.
    // The typesetter prints a serif face (New Computer Modern + a CJK serif); the
    // layer must wrap with a face of the same proportions, or the browser adds a
    // line the typesetter never measured and every such block gets shrunk.
    const OVERLAY_FONT = '"Cambria", "Times New Roman", "Songti SC", "SimSun", serif'

    const KATEX_BASE = '/pdfdesk/vendor/katex/'

    const OVERLAY_MATH = /(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/

    const OVERLAY_STYLE = /(\*\*[^*]+\*\*|`[^`]+`)/

    let katexLoading = null

    let overlayMetricsContext = null

    /** Load the vendored KaTeX build once, only when a page needs a formula. */
    function loadKatex() {
      if (typeof window === 'undefined') return Promise.resolve(null)
      // The vendored build installs its own window handle and ships no types;
      // the loaded value stays unknown until the math renderer checks it.
      const host = /** @type {Window & { katex?: unknown }} */ (window)
      if (host.katex !== undefined && host.katex !== null) return Promise.resolve(host.katex)
      if (katexLoading !== null) return katexLoading
      katexLoading = new Promise(resolve => {
        // The reader's policy allows inline styles but not linked sheets — the
        // host UI stylesheet is injected the same way — so the KaTeX stylesheet
        // is fetched and inlined. An inline sheet has no base URL of its own, so
        // its relative `fonts/…` URLs are made absolute first.
        void window.fetch(`${KATEX_BASE}katex.min.css`, { credentials: 'same-origin' })
          .then(response => (response.ok ? response.text() : ''))
          .then(css => {
            if (css === '') return
            const style = document.createElement('style')
            style.id = 'pdfdesk-katex'
            style.textContent = css.replace(/url\(fonts\//g, `url(${KATEX_BASE}fonts/`)
            document.head.appendChild(style)
          })
          .catch(() => {})
        const script = document.createElement('script')
        script.src = `${KATEX_BASE}katex.min.js`
        script.async = true
        script.onload = () => resolve(host.katex ?? null)
        script.onerror = () => resolve(null)
        document.head.appendChild(script)
      })
      return katexLoading
    }

    /** Fallback font box when a canvas cannot be measured (tests, SSR). */
    const OVERLAY_ASCENT = 0.88

    const OVERLAY_DESCENT = 0.22

    /** CSS line-box ascent/descent for the overlay face at one pixel size. */
    function overlayFontMetrics(fontPx) {
      if (typeof document === 'undefined') return { ascent: fontPx * OVERLAY_ASCENT, descent: fontPx * OVERLAY_DESCENT }
      if (overlayMetricsContext === null) overlayMetricsContext = document.createElement('canvas').getContext('2d')
      const context = overlayMetricsContext
      if (context === null) return { ascent: fontPx * OVERLAY_ASCENT, descent: fontPx * OVERLAY_DESCENT }
      context.font = `${fontPx}px ${OVERLAY_FONT}`
      const measured = context.measureText('汉Hg国')
      const ascent = Number(measured.fontBoundingBoxAscent) || Number(measured.actualBoundingBoxAscent) || fontPx * OVERLAY_ASCENT
      const descent = Number(measured.fontBoundingBoxDescent) || Number(measured.actualBoundingBoxDescent) || fontPx * OVERLAY_DESCENT
      return { ascent, descent }
    }

    /**
     * One block's box in layer pixels. The top is chosen so the first line's
     * baseline — half-leading plus the font ascent — lands on the baseline the
     * typesetter printed. Pure, so the geometry is testable without a DOM.
     */
    function overlayBlockGeometry(block, layerHeight, pxPerPt, scale) {
      const fontPx = Math.max(1, Number(block.fontPt) * scale * pxPerPt)
      const leadingPt = Number(block.leadingPt)
      const leadingPx = Number.isFinite(leadingPt) && leadingPt > 0 ? leadingPt * scale * pxPerPt : fontPx * 1.3
      const metrics = overlayFontMetrics(fontPx)
      const baselinePx = Number(block.baseline) * layerHeight
      const top = baselinePx - ((leadingPx - (metrics.ascent + metrics.descent)) / 2 + metrics.ascent)
      return { fontPx, leadingPx, top }
    }

    /** The alignment CSS value for a layout row's printed alignment. */
    function overlayTextAlign(align) {
      if (align === 'center') return 'center'
      if (align === 'right') return 'right'
      if (align === 'justify') return 'justify'
      return 'left'
    }

    /**
     * Whether a block's Markdown is one formula and nothing else. Such a block
     * was measured by the typesetter as ink, not as a text line: its `box` is
     * the whole line width while `dst` is the formula itself. Using the line box
     * made a formula on a shared line (formula + parenthetical) overlap the
     * parenthetical and pushed the next paragraph around.
     * @param {unknown} md - block Markdown.
     * @returns {boolean} true for a lone `$…$` / `$$…$$` block.
     */
    function overlayMathOnly(md) {
      const text = String(md ?? '').trim()
      if (text.length < 2) return false
      if (!/^\${1,2}[\s\S]*\${1,2}$/u.test(text)) return false
      // Count the delimiters: `$a$，$b$` is a text line with two inline formulas,
      // not one formula block.
      return (text.match(/\$/gu) ?? []).length === (text.startsWith('$$') ? 4 : 2)
    }

    /**
     * Where one block's DOM box goes. Text blocks keep the printed line box so
     * they can wrap; a lone formula uses the typesetter's ink box (`dst`) so a
     * neighbouring block on the same printed line is not covered.
     * @param {object} block - layout row.
     * @param {{ left: number, top: number, width: number }} fallback - the line-box placement.
     * @returns {{ left: number, top: number, width: number }} percentages and pixels.
     */
    function overlayBlockPlacement(block, fallback) {
      const dst = block.dst
      if (!overlayMathOnly(block.md) || !Array.isArray(dst) || dst.length !== 4) return fallback
      const numbers = dst.map(Number)
      if (!numbers.every(Number.isFinite) || numbers[2] <= 0) return fallback
      return {
        left: numbers[0] * 100,
        // Keep the baseline-derived top: only the horizontal box was wrong.
        // A display formula already passes the ink top as its fallback.
        top: fallback.top,
        width: numbers[2] * 100,
      }
    }

    /** One formula: KaTeX when it loaded, the LaTeX source otherwise. */
    function overlayMathNode(katex, latex, display, key) {
      if (katex !== null && katex !== undefined && typeof katex.renderToString === 'function') {
        let html = ''
        try {
          html = katex.renderToString(latex, {
            displayMode: display,
            throwOnError: false,
            strict: 'ignore',
            output: 'html',
          })
        } catch {
          html = ''
        }
        if (html !== '') {
          return h('span', {
            key,
            className: display ? 'md-ov-math md-ov-math-display' : 'md-ov-math',
            dangerouslySetInnerHTML: { __html: html },
          })
        }
      }
      return h('span', { key, className: 'md-ov-math md-ov-math-source' }, latex)
    }

    /** A block's translated markdown as React nodes: prose, maths, bold, code. */
    function overlayBlockContent(block, katex) {
      const text = String(block.md ?? '').trim()
      if (text === '') return null
      const nodes = []
      const parts = text.split(OVERLAY_MATH)
      parts.forEach((part, index) => {
        if (part === '') return
        if (part.length >= 4 && part.startsWith('$$') && part.endsWith('$$')) {
          nodes.push(overlayMathNode(katex, part.slice(2, -2).trim(), true, `m${index}`))
          return
        }
        if (part.length >= 2 && part.startsWith('$') && part.endsWith('$')) {
          nodes.push(overlayMathNode(katex, part.slice(1, -1).trim(), false, `m${index}`))
          return
        }
        const pieces = part.replace(/\s*\n\s*/g, ' ').split(OVERLAY_STYLE)
        pieces.forEach((piece, position) => {
          if (piece === '') return
          if (piece.length >= 4 && piece.startsWith('**') && piece.endsWith('**')) {
            nodes.push(h('strong', { key: `b${index}-${position}` }, piece.slice(2, -2)))
          } else if (piece.length >= 2 && piece.startsWith('`') && piece.endsWith('`')) {
            nodes.push(h('code', { key: `c${index}-${position}` }, piece.slice(1, -1)))
          } else {
            nodes.push(piece)
          }
        })
      })
      return nodes.length === 0 ? null : nodes
    }

    /**
     * The translated page as text, positioned by what the typesetter measured.
     * It is clipped to the current frames: boxes stay the "windows" they always
     * were, but the words behind them are live DOM, so zooming never blurs them.
     * @param {{ blocks: object[], page: object, masks: object[] }} props - layout rows, page size in pt, frames.
     * @returns {import('react').ReactElement} the layer.
     */
    function OverlayTextLayer(props) {
      const root = useRef(null)
      const nodes = useRef(new Map())
      const [katex, setKatex] = useState(null)
      const [size, setSize] = useState({ width: 0, height: 0 })
      // Font scale per block from the fit pass (1 = the typesetter's size).
      const [scales, setScales] = useState({})
      // Blocks that still do not fit after the 6 % allowance: they keep their
      // size and are outlined instead of being squeezed until the page looks
      // uneven (D follow-up, option B).
      const [overflow, setOverflow] = useState(() => new Set())
      const overflowSig = useRef('')
      const blocks = props.blocks
      const clipId = useMemo(() => `md-ov-clip-${Math.random().toString(36).slice(2, 9)}`, [])
      // KaTeX is the expensive part of a render, and the reader re-renders on
      // zoom, page turns and frame edits. The signature keeps the typeset nodes
      // while the blocks themselves are unchanged (a new array each render).
      const contentKey = blocks.map(block => `${block.id}\u0001${block.md ?? ''}`).join('\u0002')
      const contents = useMemo(
        () => blocks.map(block => overlayBlockContent(block, katex)),
        [contentKey, katex],
      )
      useEffect(() => {
        let alive = true
        void loadKatex().then(loaded => {
          if (alive) setKatex(loaded)
        })
        return () => {
          alive = false
        }
      }, [])
      // Formula source is wider than the typeset formula: a fit pass done before
      // KaTeX arrives must not leave the page permanently shrunk.
      useEffect(() => {
        setScales({})
      }, [katex])
      useEffect(() => {
        const node = root.current
        if (node === null) return undefined
        const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight })
        measure()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
      }, [])
      // Fit pass: the browser wraps with its own font, so a block can come out a
      // line taller than the typesetter measured. Borrowing the empty gap down to
      // the next block keeps the size the typesetter chose; only when that is not
      // enough does the block shrink towards the 9 pt floor.
      useEffect(() => {
        if (size.height <= 0 || props.page === null) return
        const tops = new Map()
        for (const block of blocks) {
          const node = nodes.current.get(String(block.id))
          if (node !== undefined) tops.set(String(block.id), node.offsetTop)
        }
        let changed = false
        const next = { ...scales }
        const capped = new Set()
        for (const block of blocks) {
          const node = nodes.current.get(String(block.id))
          if (node === undefined) continue
          const ownTop = tops.get(String(block.id))
          let nextTop = Infinity
          for (const other of blocks) {
            const otherTop = tops.get(String(other.id))
            if (otherTop !== undefined && otherTop > ownTop + 1 && otherTop < nextTop) nextTop = otherTop
          }
          const boxRoom = Number(block.box[3]) * size.height
          const room = nextTop === Infinity ? boxRoom : Math.max(boxRoom, nextTop - ownTop - 2)
          const current = scales[String(block.id)] ?? 1
          const tooWide = node.scrollWidth > node.clientWidth + 1
          if ((node.scrollHeight > room + 1 || tooWide) && Number(block.fontPt) * current > 9.05) {
            if (current > 0.945) {
              next[String(block.id)] = Math.max(0.94, 9 / Number(block.fontPt), current - 0.03)
              changed = true
            } else {
              // Stop at 6 % and outline the block: squeezing further is what made
              // one paragraph look a size smaller than the next.
              capped.add(String(block.id))
            }
          }
        }
        if (changed) setScales(next)
        const signature = [...capped].sort().join(',')
        if (signature !== overflowSig.current) {
          overflowSig.current = signature
          setOverflow(capped)
        }
      })
      if (props.page === null || size.height <= 0) {
        return h('div', { className: 'md-overlay-text', ref: root, 'aria-hidden': true })
      }
      const pxPerPt = size.height / Number(props.page.height)
      const frames = props.masks.filter(mask => mask.w > 0 && mask.h > 0)
      return h('div', {
        className: 'md-overlay-text',
        ref: root,
        'aria-hidden': true,
      },
        h('svg', { className: 'md-overlay-text-defs', width: 0, height: 0, 'aria-hidden': true },
          h('defs', null,
            h('clipPath', { id: clipId, clipPathUnits: 'objectBoundingBox' },
              frames.map((mask, index) => h('rect', {
                key: index,
                x: mask.x,
                y: mask.y,
                width: mask.w,
                height: mask.h,
              }))))),
        h('div', {
          className: 'md-overlay-text-body',
          style: { clipPath: frames.length === 0 ? 'inset(100%)' : `url(#${clipId})` },
        },
          blocks.map((block, blockIndex) => {
            const box = block.box
            // KaTeX is the expensive part: dragging a frame re-renders this
            // component many times, so the content is memoised per page (below)
            // instead of re-typeset on every pointer move.
            const content = contents[blockIndex]
            if (content === null || !Array.isArray(box) || box.length !== 4) return null
            const scale = scales[String(block.id)] ?? 1
            const geometry = overlayBlockGeometry(block, size.height, pxPerPt, scale)
            // A display equation is a block in KaTeX, not a line: its baseline is
            // not exposed the way a text line's is, so the equation is placed by
            // the ink top the typesetter measured. Everything text-led still uses
            // the printed baseline.
            const displayFirst = String(block.md ?? '').trim().startsWith('$$')
            const baseTop = displayFirst && Array.isArray(block.dst) && block.dst.length === 4
              ? Number(block.dst[1]) * size.height
              : geometry.top
            const placement = overlayBlockPlacement(block, {
              left: Number(box[0]) * 100,
              top: baseTop,
              width: Number(box[2]) * 100,
            })
            const mathOnly = overlayMathOnly(block.md)
            return h('div', {
              key: block.id,
              ref: node => {
                const key = String(block.id)
                if (node === null) nodes.current.delete(key)
                else nodes.current.set(key, node)
              },
              className: 'md-overlay-text-block',
              'data-block-id': block.id,
              'data-display': displayFirst ? 'true' : undefined,
              'data-math-only': mathOnly ? 'true' : undefined,
              'data-overflow': block.overflow === true || overflow?.has?.(String(block.id)) === true ? 'true' : undefined,
              style: {
                left: `${placement.left}%`,
                top: `${placement.top}px`,
                width: `${placement.width}%`,
                fontFamily: OVERLAY_FONT,
                fontSize: `${geometry.fontPx}px`,
                lineHeight: `${geometry.leadingPx}px`,
                textAlign: overlayTextAlign(block.align),
                whiteSpace: mathOnly ? 'nowrap' : undefined,
              },
            }, content)
          })))
    }

    /**
     * True when every translated block of a page carries the layout record the
     * text layer needs. One missing row means the bitmap path stays in charge:
     * half a page in DOM and half hidden behind no bitmap would lose text.
     */
    function overlayTextPageOk(blocks, page) {
      if (!Array.isArray(blocks) || blocks.length === 0) return false
      if (page === null || !Number.isFinite(Number(page.width)) || !Number.isFinite(Number(page.height))) return false
      if (!(Number(page.width) > 0) || !(Number(page.height) > 0)) return false
      return blocks.every(block => Array.isArray(block.box) && block.box.length === 4
        && block.box.every(Number.isFinite)
        && Number.isFinite(Number(block.fontPt)) && Number(block.fontPt) > 0
        && Number.isFinite(Number(block.baseline)))
    }

export {
  OverlayTextLayer,
  overlayBlockPlacement,
  overlayMathOnly,
  overlayTextPageOk,
  loadKatex,
  overlayMathNode,
}
