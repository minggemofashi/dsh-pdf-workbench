/**
 * The reader body: one chapter's page box, the tool rail, the session panel and
 * every mark layer over the page (ink, notes, questions, masks, the translated
 * text layer), in single, continuous and overlay modes.
 *
 * Page state comes from `./state.js` (one writer), so this component only reads
 * `useChapterView()` and calls the three writers.
 * @module dsh-pdf-workbench/client/features/reader/reader
 */

import React from 'react'
import { BlankView, SHAPE_TOOLS, createInkGestures } from '../blanks/blanks.js'
import { setSnipClip } from '../blanks/snip-clipboard.js'
import { ColorFieldButton, NOTE_SIZES, NoteEditor, NoteStyleControls, PenStyleControls, applyNote, inkEraseReach, isMonoInk, penPalette } from '../ink/controls.js'
import { InkMarks, ShapeMark, StaticInk, paperInkColor } from '../ink/marks.js'
import { roughReady } from '../ink/rough.js'
import { TRANSLATED_DOCUMENT, createAnnotationStore, sameMasks, useInkEditorState } from '../ink/state.js'
import { translateEntry } from '../ink/translate.js'
import { createQuestionCommitting, questionRedoDepth, questionUndoDepth, redoQuestionEdit, undoQuestionEdit } from '../questions/history.js'
import { createQuestionId, nextQuestionNumber } from '../questions/ids.js'
import { NoteViewButton } from '../notes/view.js'
import { QuestionMarks, loadChapterQuestions } from '../questions/questions.js'
import { addQuestionToChat } from '../questions/inject.js'
import { addressAtPage, readCachedChapterSource, readChapterSource } from './address.js'
import { IndexDrawer } from './index-drawer.js'
import { DiagPanel, PAPER_ICON_MOON, PAPER_ICON_SUN, TOOL_LABELS, useDiag } from './chrome.js'
import { EnhanceDefs, enhActive, useChapterEnhance } from './enhance.js'
import { boxesIntersect, entryBounds, forwardWheel, maskPageImage, offPageExtent } from './geometry.js'
import { ERASER_ICON, SNIP_ICON, annotIcon } from './icons.js'
import { MaskBoxes } from './masks.js'
import { readOverlayReflow, writeOverlayReflow } from './overlay-state.js'
import { OverlayTextLayer, overlayTextPageOk } from './overlay.js'
import { BlockOverlay, ZOOM_SETTLE_MS, applyPageZoom, createZoomGesture } from './page.js'
import { createPageDraftStore, saveReaderPage, useChapterView } from './state.js'
import { PdfTextSelectLayer } from './text-select.js'
import { cropPdfSnip, snipRectOf } from './snip.js'
import { bumpAnnotRev, syncChapterAnnotations } from './sync.js'
import { ContinuousView, PdfViewer, PlaneBounds, applyScalePreview, captureGhostSlots, captureViewportAnchor, createPlane, expandPlaneMargin, restoreGhostSlots, restoreViewportAnchor, scaleGhostSlots, usePlaneMargins } from './view.js'
import { markProgrammaticScroll } from './scroll-intent.js'
import { modeOf } from '../sessions/state.js'
import { TabAddMenu } from '../workspace/tabs.js'
import { HIGHLIGHT_OPACITY } from '../settings/highlight.js'
import { useInkStyle } from '../settings/ink-style.js'
import { nextPaperMode, readAiChoice, readPrefBool, usePaperMode } from '../settings/prefs.js'
import { TOOL_SHORTCUTS, shortcutActionOf } from '../settings/shortcuts.js'
import { forgetStoredJob, ownsStoredJob, readStoredJob, readTranslateTarget, refreshTranslationFacts, translationJobKey, useTranslationFacts, writeTranslateTarget, writeTranslationFacts } from '../translation/facts.js'
import { request } from '../../shared/api.js'
import { requestDeskOpen } from '../sessions/host.js'
import { chapterKey, chapterPdfUrl } from '../../shared/chapter.js'
import { deskStatus, setDeskStatus } from '../../shared/desk.js'
import { sharedDocuments } from '../../shared/documents.js'
import { chapterEditKind } from '../../shared/edit-kind.js'
import { BLANKS_CHANGED_EVENT } from '../../shared/events.js'
import { inkHit, inkPointOfFree, inkReach, noteBox, normalizeAngle, shapeAngle, shapeCenter, shapeFromDisplay, shapeRatio, shapeToDisplay } from '../../shared/geometry.js'
import { KitButton, KitInput, KitSelect } from '../../shared/kit.js'
import { en, format, translate, zh } from '../../shared/locale.js'
import { noteNeedsRearm } from '../../shared/notice-dismiss.js'
import { recordNotice } from '../../shared/notices.js'
import { PaperInvertProvider } from '../../shared/paper.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { NOTE_CLOSED_PREFIX, TRANSLATE_AUTO_OVERLAY, TRANSLATE_SKIP_ASK, readTranslateMode, writeTranslateMode } from '../../shared/storage-keys.js'
import { bumpViewer, readView, subscribeView, syncView } from '../../shared/viewer-bus.js'

    /**
     * The current paper mode's name for the quick switch's tooltip, so the
     * button says whether it follows the theme or is pinned on/off.
     * @param {string} mode - the stored paper mode.
     * @returns {string} the translated mode name.
     */
    function paperModeLabel(mode) {
      if (mode === 'on') return format('paperInvertOn')
      if (mode === 'off') return format('paperInvertOff')
      return format('paperInvertAuto')
    }

    // 2026-12-17: the main PDF toolbar folds with the same short, compositor-
    // only FLIP as the pane toolbar (side.js): 160ms, under the design system's
    // 200ms cap. Only transform moves; the real layout switches at the two
    // endpoints so nothing jumps when the animation lands.
    const READER_BAR_MOTION_MS = 160
    const READER_BAR_EASING = 'cubic-bezier(.22, .61, .36, 1)'

    /**
     * Whether the OS asks for reduced motion. The fold is skipped in JS rather
     * than merely shortened in CSS: no timer or animation should hold the bar in
     * its transient state.
     * @returns {boolean} true when the toolbar should switch immediately.
     */
    function prefersReducedMotion() {
      return typeof window !== 'undefined' && window !== null
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    }

    /**
     * The full-page PDF reader: one page or a continuous column, page
     * navigation, zoom, reading-mode switch, and the chapter's New actions
     * (start the chat, open the blank sheet) as the tab strip's `＋` menu.
     * `tabStrip` (the workspace tabs, 1.2) and `viewMenu` (the `视图` switch)
     * are rendered by the page and placed here; the reader does not own them.
     * `notebook` (B1) is the saved-notes stage the page derives from the layout;
     * while it is handed in it stands in for the document's stages.
      * @param {{ reader: object, doc: object, busy: boolean, fitScale: Function, onScale: Function, stageRef: object, paneRef: object, onBack: Function, onShelf: Function, onPrev: Function, onNext: Function, onPage: Function, onZoomIn: Function, onZoomOut: Function, onZoomBy: Function, onFit: Function, onRetry: Function, onMode: Function, onStartChat: Function, onOpenNotebook?: Function, figureAddon?: boolean, onVisible: Function, onHistoryBack: Function, onHistoryForward: Function, historyBack: boolean, historyForward: boolean, onBookmarks: Function, tabStrip?: import('react').ReactNode, viewMenu?: import('react').ReactNode, notebook?: import('react').ReactNode, htmlStage?: import('react').ReactNode, chatStage?: import('react').ReactNode, blankStage?: import('react').ReactNode, addonStage?: import('react').ReactNode,
     *   railSide?: 'left' | 'right', roughness?: number, wholeBook?: boolean,
     *   chapterPages?: string, onAddress?: Function,
     *   canExport?: boolean, canTranslate?: boolean, fitMode?: boolean, translateModel?: object,
     *   onBilingual?: Function, onEnvRequired?: Function, onExported?: Function,
     *   onTranslateConfirm?: Function, onRefit?: Function, onError?: Function }} props - the open reader and its handlers.
     * @returns {import('react').ReactElement} the reader.
     */
    function ReaderView(props) {
      const reader = props.reader
      const paper = usePaperMode()
      const inverted = paper.inverted
      const paperTitle = `${format('paperInvert')} · ${paperModeLabel(paper.mode)}`
      const [enhance, setEnhance] = useChapterEnhance(reader.bookId, reader.code)
      // The chapter's shared state, for the diagnostic overlay: the page box and
      // the annotation key are read from the same record the preview uses.
      const storeView = useChapterView(reader.bookId, reader.code)
      const diag = useDiag()
      const railSide = props.railSide === 'left' ? 'left' : 'right'
      const [pageText, setPageText] = useState(String(reader.page))
      const pageInput = useRef(null)
      const [showBlocks, setShowBlocks] = useState(false)
      // The single page and its annotations sit on one shared, pannable plane:
      // marks may live outside the page, and the hand tool (or a held space)
      // moves the plane. Pan is a per-visit value and resets with the document.
      const [inkPan, setInkPan] = useState({ x: 0, y: 0 })
      // A "+" press means the user asked for room outside the page: unlock
      // vertical panning to the plane edge, even when no note lives there yet.
      const [planeExpanded, setPlaneExpanded] = useState(0)
      useEffect(() => {
        setInkPan({ x: 0, y: 0 })
        setPlaneExpanded(0)
        // A mode change gets a fresh plane: a pan left over from the previous
        // view could put the page off-screen behind a hidden-overflow stage,
        // which looks exactly like a blank viewer.
      }, [reader.bookId, reader.code, reader.name, reader.variant, reader.mode])
      // Holding the space bar switches to the hand tool for as long as it is
      // held; releasing it gives the previous tool back without a mode change.
      const [spaceHeld, setSpaceHeld] = useState(false)
      const [toolsOpen, setToolsOpen] = useState(false)
      const hasHtmlStage = props.htmlStage !== null && props.htmlStage !== undefined
      const hasBlankStage = props.blankStage !== null && props.blankStage !== undefined
      // D3 (2026-12-19): an add-on page owns its own top bar exactly like an
      // HTML product page, so the PDF toolbar folds for it too.
      const hasAddonStage = props.addonStage !== null && props.addonStage !== undefined
      const hideTopBar = hasHtmlStage || hasBlankStage || props.immersiveNote === true || hasAddonStage
      // 2026-12-16: a produced HTML page is the whole page being read; the
      // PDF toolbar above it would only talk about a hidden document. Fold
      // the top bar for HTML, show it again for every other tab. The tab row
      // carries the toggle so it can always be brought back.
      // 2026-12-17: the full-column notebook page does the same: its own bar
      // owns 全部/节选, 图库, 生成过程, 按节/连读 and 打印.
      // `barOpen` is the target state (the toggle label and aria-expanded flip at
      // press time); `barMotion` is non-null only while the 160ms fold runs.
      const [barOpen, setBarOpen] = useState(!hideTopBar)
      const [barMotion, setBarMotion] = useState(null)
      // One move owns its timer, animations and the frame a reversal resumes
      // from. A ref keeps them out of render without scheduling a frame per tick.
      const barMotionRef = useRef({ timer: 0, animations: [], resume: null })
      // A tab switch (HTML stage / full-column notebook) is not a fold gesture:
      // commit the bar in the same pre-paint layout as the stage that replaces
      // the document, cancel any move in flight, and never slide a stale PDF
      // toolbar across the new page. Taking the effect as a layout effect keeps
      // the old toolbar from painting once for the switch.
      useLayoutEffect(() => {
        setBarMotion(null)
        setBarOpen(!hideTopBar)
        if (hideTopBar) setToolsOpen(false)
      }, [hideTopBar])
      const toggleBar = () => {
        const next = !barOpen
        if (barOpen) setToolsOpen(false)
        setBarOpen(next)
        // Reduced motion commits the endpoint at once: no WAAPI animation, no
        // timer, no transient inert frame.
        if (prefersReducedMotion()) {
          setBarMotion(null)
          return
        }
        // A press while the previous move is still running flips the direction;
        // the layout effect measures the current frame and reverses from there.
        setBarMotion(next ? 'opening' : 'closing')
      }
      // 2026-12-14: the review panel the tool row's 笔记 block opens. The block
      // owns it, like the side toolbar's notes row owns its own, so the panel
      // anchors under that row instead of the whole reader.
      const barRef = useRef(null)
      const subbarRef = useRef(null)
      // The workspace tab strip (1.2) sits between the bar and the tool row.
      // Its height belongs in the rail's lane too, or the rail starts under the
      // bar and overlaps the tabs.
      const tabsRef = useRef(null)
      // Whether the strip exists (not its element identity: that changes on
      // every render and would rebuild the observer for nothing).
      const hasTabs = props.tabStrip !== null && props.tabStrip !== undefined
      // The edge rail is centred down the reader, but the bar and its tool row
      // come first: on a narrow reader the tool row wraps to two or three lines
      // and a centred rail ran underneath it. Publish the real height of both
      // rows so the rail's lane can start below them instead of guessing.
      useEffect(() => {
        const node = props.paneRef === null || props.paneRef === undefined ? null : props.paneRef.current
        if (node === null) return undefined
        const measure = () => {
          // The tools band takes layout space when open and none when closed, so
          // the rail's lane follows whatever is actually above the page.
          const top = (barRef.current === null ? 0 : barRef.current.offsetHeight)
            + (tabsRef.current === null ? 0 : tabsRef.current.offsetHeight)
            + (subbarRef.current === null ? 0 : subbarRef.current.offsetHeight)
          node.style.setProperty('--pdf-reader-rail-top', `${top}px`)
        }
        if (typeof ResizeObserver !== 'function') {
          measure()
          return undefined
        }
        const observer = new ResizeObserver(measure)
        if (barRef.current !== null) observer.observe(barRef.current)
        if (tabsRef.current !== null) observer.observe(tabsRef.current)
        if (subbarRef.current !== null) observer.observe(subbarRef.current)
        measure()
        return () => observer.disconnect()
      }, [props.paneRef, toolsOpen, hasTabs, barOpen])

      // 2026-12-17: the top-bar fold is a compositor-only FLIP in the same
      // motion language as the pane toolbar (side.js). While data-bar-motion is
      // set, .md-reader-bar is lifted out of the flow as an absolute overlay and
      // every in-flow row after it (the tab strip with its toggle, the tool row,
      // status notes, the PDF/notebook/HTML stage) travels by the bar's height
      // with one transform. The real layout switches at the two endpoints, where
      // the offsets equal the settled geometry, so nothing jumps. The tab strip
      // is one of those rows and never goes inert: its toggle stays visible and
      // pressable, and a press mid-flight reverses the FLIP from the frame it is
      // on instead of stacking a second animation.
      useLayoutEffect(() => {
        const motion = barMotionRef.current
        const bar = barRef.current
        const root = bar === null || bar === undefined ? null : bar.parentElement
        const opening = barMotion === 'opening'
        const resume = motion.resume
        motion.resume = null

        const cancelMotion = () => {
          if (motion.timer !== 0) {
            window.clearTimeout(motion.timer)
            motion.timer = 0
          }
          for (const animation of motion.animations) {
            try { animation.cancel() } catch {}
          }
          motion.animations = []
        }
        if (barMotion === null) {
          cancelMotion()
          return undefined
        }
        if (bar === null || root === null) {
          // Never leave the transient data attribute or inert state behind when
          // there is no node to animate.
          cancelMotion()
          setBarMotion(null)
          return undefined
        }
        let barHeight = 0
        try { barHeight = bar.getBoundingClientRect().height } catch { barHeight = 0 }
        if (barHeight <= 0 || typeof bar.animate !== 'function') {
          // No layout to measure (or WAAPI unavailable): commit at once rather
          // than leave the bar inert and absolute.
          setBarMotion(null)
          return undefined
        }
        // Only normal-flow rows move with the bar; absolutely positioned
        // overlays (edge rail, HUD, selection panel) keep their own anchoring.
        const nodes = []
        for (let sibling = bar.nextElementSibling; sibling !== null; sibling = sibling.nextElementSibling) {
          let position = ''
          try { position = window.getComputedStyle(sibling).position } catch { position = '' }
          if (position !== 'absolute' && position !== 'fixed') nodes.push(sibling)
        }
        // A reversal starts where the bar and rows are (the previous cleanup
        // stored the frame it was on); a fresh move starts at the settled
        // endpoint it is leaving.
        const fromBar = resume !== null ? resume.bar : (opening ? -barHeight : 0)
        const fromContent = resume !== null ? resume.content : (opening ? 0 : barHeight)
        const toBar = opening ? 0 : -barHeight
        const toContent = opening ? barHeight : 0
        const options = { duration: READER_BAR_MOTION_MS, easing: READER_BAR_EASING, fill: 'both' }
        let disposed = false
        const settle = () => {
          if (disposed) return
          disposed = true
          setBarMotion(null)
        }
        try {
          const barAnimation = bar.animate([
            { transform: `translate3d(0, ${fromBar}px, 0)` },
            { transform: `translate3d(0, ${toBar}px, 0)` },
          ], options)
          motion.animations.push(barAnimation)
          const rowAnimations = nodes.map(node => node.animate([
            { transform: `translate3d(0, ${fromContent}px, 0)` },
            { transform: `translate3d(0, ${toContent}px, 0)` },
          ], options))
          motion.animations.push(...rowAnimations)
          // `finished` settles a normal run; the timer is the fallback for a
          // hidden tab or a rejected promise. Reversal, tab switch, reduced
          // motion and unmount all cancel both via the cleanup below, so no
          // transient fill or timer survives.
          motion.timer = window.setTimeout(settle, READER_BAR_MOTION_MS + 80)
          Promise.all(motion.animations.map(animation => animation.finished)).then(settle, () => {})
        } catch {
          cancelMotion()
          setBarMotion(null)
          return undefined
        }
        return () => {
          disposed = true
          // Remember the painted frame before canceling: a press during the
          // 160ms picks these offsets up in the next effect run and reverses
          // from exactly here.
          if (nodes.length > 0 && root.isConnected !== false) {
            try {
              const rootTop = root.getBoundingClientRect().top
              motion.resume = {
                bar: bar.getBoundingClientRect().top - rootTop,
                content: nodes[0].getBoundingClientRect().top - rootTop,
              }
            } catch {
              motion.resume = null
            }
          } else {
            motion.resume = null
          }
          cancelMotion()
        }
      }, [barMotion, barOpen])

      // The tool panel is a popover now, not a second row: one press outside it,
      // or Escape, puts it away. Escape is stopped here so the same press does
      // not also close the reader — one layer at a time, like the session menu.
      useEffect(() => {
        if (!toolsOpen) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (target === null || target === undefined || typeof target.closest !== 'function') return
          if (target.closest('.md-reader-subbar') !== null) return
          if (target.closest('.md-tools-toggle') !== null) return
          setToolsOpen(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          setToolsOpen(false)
        }
        window.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('keydown', onKeyDown, true)
        return () => {
          window.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('keydown', onKeyDown, true)
        }
      }, [toolsOpen])
      const [overlay, setOverlay] = useState(false)
      const [maskDraft, setMaskDraft] = useState(null)
      // The live draft the pointer handlers read on release. React state can be
      // one render behind a fast drag; the commit must never come from inside a
      // state updater (that side effect and the masksRef snapshot raced).
      const maskDraftRef = useRef(null)
      // Region copy (2026-12-23): one in-flight drag and one async crop token.
      // The token is bumped by a new drag, a page/document/tool change and
      // unmount, so a crop that finishes after any of those is discarded.
      const [snipDraft, setSnipDraft] = useState(null)
      const snipDraftRef = useRef(null)
      const snipTokenRef = useRef(0)
      // The layer that owns the snip drag (capture target), for the window
      // pointermove fallback and for deciding who already handled a move.
      const snipLayerRef = useRef(null)
      const readerPageRef = useRef(reader.page)
      readerPageRef.current = reader.page
      const stageDocRef = useRef(null)
      // The boxes "框住本页块" made on this page: a second press removes them, and
      // the button stays pressed while the page still holds exactly these boxes.
      const [autoBoxes, setAutoBoxes] = useState(null)
      // Freehand annotations, one array of strokes per page, normalized so they
      // follow the page box through any zoom.
      const [annotTool, setAnnotTool] = useState('')
      // The single page is the shared annotation plane: a mark may live past the
      // page edge and stays visible, because single and continuous are two views
      // of the same notes. Continuous keeps marks inside their own page (they
      // would otherwise overlap the next page) and draws a read-only copy per
      // page instead, so no page loses its ink while the reader turns.
      const extended = reader.mode !== 'continuous'
      // The hand is the only tool that moves the plane; holding the space bar is
      // the same gesture without changing the picked tool.
      const handActive = annotTool === 'hand' || spaceHeld
      // The tools that leave marks. Only these get the stage-sized capture layer
      // (so a stroke can start outside the page); the question box keeps its own
      // page-sized layer and the mask layer keeps its own pointers.
      const inkTool = annotTool !== '' && annotTool !== 'hand' && annotTool !== 'question' && annotTool !== 'mask' && annotTool !== 'readtext'
      useEffect(() => {
        if (!spaceHeld) return undefined
        // A window that loses focus never delivers the keyup: drop the hold.
        const release = () => setSpaceHeld(false)
        window.addEventListener('blur', release)
        return () => window.removeEventListener('blur', release)
      }, [spaceHeld])
      // Hold the space bar to pan. A keypress inside a field or the open note
      // editor belongs to that field, so it is ignored there.
      useEffect(() => {
        const isTyping = target => target !== null && target !== undefined
          && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true
            || (typeof target.closest === 'function' && target.closest('.md-note-editor') !== null))
        const down = event => {
          if (event.code !== 'Space' || event.repeat === true || isTyping(event.target)) return
          event.preventDefault()
          setSpaceHeld(true)
        }
        const up = event => {
          if (event.code !== 'Space') return
          setSpaceHeld(false)
        }
        window.addEventListener('keydown', down)
        window.addEventListener('keyup', up)
        return () => {
          window.removeEventListener('keydown', down)
          window.removeEventListener('keyup', up)
        }
      }, [])
      // Alt+←/→ walk the page jumps of this visit. The plain arrows already
      // belong to page turns and the plane, so history gets the Alt form; the
      // handler claims the event so the shell never treats it as back/forward.
      useEffect(() => {
        const isTyping = target => target !== null && target !== undefined
          && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)
        const walk = event => {
          if (event.altKey !== true || event.ctrlKey === true || event.metaKey === true) return
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          if (isTyping(event.target)) return
          event.preventDefault()
          if (event.key === 'ArrowLeft') props.onHistoryBack()
          else props.onHistoryForward()
        }
        window.addEventListener('keydown', walk)
        return () => window.removeEventListener('keydown', walk)
      }, [props.onHistoryBack, props.onHistoryForward])
      // Every tool's visible style is one remembered record, shared with the
      // right preview and blank sheet: ink, width, highlighter form/ink/width,
      // eraser pad and the next text box's style survive a remount and update
      // every mounted surface at once.
      const [inkStyle, setInkStyle] = useInkStyle()
      const annotColor = inkStyle.penColor
      const annotWidth = inkStyle.penWidth
      const annotEraseSize = inkStyle.eraseSize
      const setAnnotColor = value => setInkStyle({ penColor: value })
      const setAnnotWidth = value => setInkStyle({ penWidth: value })
      const setAnnotEraseSize = value => setInkStyle({ eraseSize: value })
      // The pen's highlighter form: same tool, thick translucent marker.
      const annotHighlight = inkStyle.highlight
      const annotHighlightColor = inkStyle.highlightColor
      const annotHighlightWidth = inkStyle.highlightWidth
      const setAnnotHighlight = value => setInkStyle({ highlight: value === true })
      const setAnnotHighlightColor = value => setInkStyle({ highlightColor: value })
      const setAnnotHighlightWidth = value => setInkStyle({ highlightWidth: value })
      // Which page `strokes` belongs to. The interactive layer is only drawn
      // once the list matches the page on screen; until then the page shows its
      // committed marks through a read-only copy, so a page turn never paints
      // the previous page's ink on top of the new one for a frame.
      const [inkPage, setInkPage] = useState(reader.page)
      // The page the pen writes on. It follows `reader.page` when the reader
      // moves, and in continuous mode a pointer on another page adopts that page
      // (reports are debounced, so the paper under the pen can be ahead).
      const annotPage = useRef(reader.page)
      // The plane is finite but the user may widen it a page at a time; the
      // choice is global, like the reading width.
      const planeMargins = usePlaneMargins()
      const plane = createPlane(planeMargins)
      const expandPlane = side => {
        expandPlaneMargin(side)
        setPlaneExpanded(value => value + 1)
        // Nudge the plane toward the new edge so the added room is visible
        // instead of making the "+" look inert.
        const shift = 24
        setInkPan(current => ({
          x: side === 'left' ? current.x + shift : side === 'right' ? current.x - shift : current.x,
          y: side === 'top' ? current.y + shift : side === 'bottom' ? current.y - shift : current.y,
        }))
      }
      // The text adjustment panel: opened by a right-click on a text box, never
      // by a plain selection. It floats, moves by its header, closes with its
      // button or with a press anywhere else.
      const [stylePanel, setStylePanel] = useState(null)
      const stylePanelRef = useRef(null)
      const stylePanelDrag = useRef(null)
      const [roughTick, setRoughTick] = useState(0)
      // Pointer-near-the-edge state for the rail. CSS :hover alone proved
      // unreliable once the rail sits over the scrolling stage, so the section
      // also opens it by position.
      const [railOpen, setRailOpen] = useState(false)
      const [railPanel, setRailPanel] = useState(false)
      // The reader box does not move between a pointerenter and its leave, so it is
      // measured once per entry. Measuring it inside pointermove forced a layout
      // on every mouse move, which made every drag stutter.
      const railRect = useRef(null)
      // Vertical centre of the tool button that opened the panel, so the panel
      // sits beside that icon instead of at the middle of the page.
      const [railAnchor, setRailAnchor] = useState(null)
      // The tool the pointer is on, not the selected tool: hovering the text
      // icon must show text controls even while the pen is still selected.
      const [panelTool, setPanelTool] = useState('')
      const railPanelTimer = useRef(null)
      const railCloseTimer = useRef(null)
      const beginRailPanel = (element, toolId) => {
        if (railCloseTimer.current !== null) {
          clearTimeout(railCloseTimer.current)
          railCloseTimer.current = null
        }
        setPanelTool(toolId)
        const wrap = element.closest('.md-rail-wrap')
        if (wrap !== null) {
          const button = element.getBoundingClientRect()
          const box = wrap.getBoundingClientRect()
          setRailAnchor(button.top - box.top + button.height / 2)
        }
        if (railPanel) return
        if (railPanelTimer.current !== null) clearTimeout(railPanelTimer.current)
        railPanelTimer.current = setTimeout(() => setRailPanel(true), 400)
      }
      const leaveRail = () => {
        if (railPanelTimer.current !== null) clearTimeout(railPanelTimer.current)
        railPanelTimer.current = null
        // The panel sits a few pixels beside the rail: allow a slow diagonal
        // move onto it, then close. A pointer entering the panel cancels this.
        if (railCloseTimer.current !== null) clearTimeout(railCloseTimer.current)
        railCloseTimer.current = setTimeout(() => setRailPanel(false), 600)
      }
      const keepRailPanel = () => {
        if (railCloseTimer.current !== null) {
          clearTimeout(railCloseTimer.current)
          railCloseTimer.current = null
        }
      }
      useEffect(() => () => {
        if (railPanelTimer.current !== null) clearTimeout(railPanelTimer.current)
        if (railCloseTimer.current !== null) clearTimeout(railCloseTimer.current)
      }, [])
      const onRailPointer = event => {
        // A drag owns the pointer: opening the rail mid-gesture only re-renders
        // the reader and moves the hit targets under the cursor.
        if (drawingRef.current) return
        let rect = railRect.current
        if (rect === null) {
          rect = event.currentTarget.getBoundingClientRect()
          railRect.current = rect
        }
        const fromEdge = railSide === 'right' ? rect.right - event.clientX : event.clientX - rect.left
        const open = fromEdge <= 48
        // Far from the edge and already closed: nothing to schedule. Skipping the
        // state update here keeps a plain mouse move from touching React at all.
        if (!open && !railOpen) return
        setRailOpen(current => (current === open ? current : open))
      }
      const trackRailPointer = event => {
        railRect.current = event.currentTarget.getBoundingClientRect()
      }
      useEffect(() => {
        let alive = true
        roughReady.then(() => { if (alive) setRoughTick(value => value + 1) })
        return () => { alive = false }
      }, [])
      const noteSeq = useRef(0)
      // The editor owns the text while typing; this ref is what gets saved.
      const noteText = useRef('')
      const [translatedImage, setTranslatedImage] = useState('')
      // The layout record of the page currently shown, for the DOM text layer.
      // Empty when the page has no layout (old translation) or is still loading.
      const [overlayBlocks, setOverlayBlocks] = useState([])
      const [overlayBlocksPage, setOverlayBlocksPage] = useState(null)
      const [overlayPageSize, setOverlayPageSize] = useState(null)
      const [overlayNote, setOverlayNote] = useState('')
      // The overlay PDF can be a whole-page reflow (a chapter translated page by
      // page). That is what the box reveal cannot line up with, and it is what
      // "realign from cached text" rebuilds, so the note carries the button.
      const [overlayReflow, setOverlayReflow] = useState(false)
      const [realigning, setRealigning] = useState(false)
      const overlaySource = useRef('')
      const overlayLayer = useRef(null)
      const overlayStart = useRef(null)
      // A mask draft belongs to the page it started on: a page turn drops the
      // in-flight box instead of letting it leak onto the next page.
      useEffect(() => {
        overlayStart.current = null
        maskDraftRef.current = null
        setMaskDraft(null)
      }, [reader.page, reader.bookId, reader.code])
      const [translateTarget, setTranslateTarget] = useState(() => readTranslateTarget())
      // Translation facts live in the shared per-chapter cache, not in this
      // component: switching chapters must not carry the previous chapter's
      // answer along, and the preview must read the same record.
      const translation = useTranslationFacts(reader.bookId, reader.code)
      const hasTranslation = translation.exists === true
      const translating = translation.translating
      // The chapter this render shows. In-flight job callbacks compare against
      // it, so a result for the chapter the user left cannot touch this one.
      const chapterRef = useRef('')
      chapterRef.current = chapterKey(reader.bookId, reader.code)
      const [translateNote, setTranslateNote] = useState('')
      // The note line can be closed; the dismissal is per chapter and survives a
      // reload (the Host keeps the failure itself, this only hides the bar).
      const [closedNote, setClosedNote] = useState('')
      // The text this line last settled on. A job poll, a restore and a second
      // completion event all hand `updateNote` the text already on the line;
      // comparing against this ref tells a new message from an echo of one the
      // reader may have closed.
      const shownNote = useRef('')
      // Blank-sheet actions used to be silent: a failed pin looked like a dead
      // button. One short line says what happened; region copy reuses it for
      // its copied/failed feedback.
      const [blankNotice, setBlankNotice] = useState('')
      const blankNoticeTimer = useRef(null)
      const notifyBlank = useCallback(text => {
        setBlankNotice(text)
        if (blankNoticeTimer.current !== null) window.clearTimeout(blankNoticeTimer.current)
        blankNoticeTimer.current = window.setTimeout(() => {
          blankNoticeTimer.current = null
          setBlankNotice('')
        }, 4000)
      }, [])
      const slotRefs = useRef(new Map())
      const switchingMode = useRef(false)
      // Until this timestamp a programmatic jump is still settling: the pages it
      // crosses must not report themselves as the page being read.
      const jumpingUntil = useRef(0)
      // The delayed re-measure after a column jump belongs to that jump only.
      // A real scroll gesture must be able to take the column over.
      const scrollJumpTimers = useRef([])
      // Same question for the continuous column's far-scroll follower.
      const isSettling = useCallback(() => switchingMode.current || Date.now() < jumpingUntil.current, [])
      const visibleTimer = useRef(null)
      // "Cover" paints the whole translated page over the original: same page
      // number, no block alignment, display only. One writer (setTranslationMode
      // below) keeps cover / overlay mutually exclusive.
      const [cover, setCover] = useState(false)
      // The translated file has its own page geometry: a pan taken from the
      // original page no longer applies once it covers the stage.
      useEffect(() => {
        setInkPan({ x: 0, y: 0 })
        setPlaneExpanded(0)
      }, [cover])
      // The box view and the cover belong to the document they were opened on,
      // so a chapter or file change puts both away. Left on, the rail's mask
      // tool stayed lit (and, before the gate, enabled) on a chapter that has no
      // translation. This only answers "the document changed"; the mode memory
      // below decides what the visit's first document opens with.
      const translationView = useRef({
        opened: `${chapterKey(reader.bookId, reader.code)}|${reader.name}|${reader.variant}`,
        shown: '',
        restored: false,
      })
      useEffect(() => {
        const key = `${chapterKey(reader.bookId, reader.code)}|${reader.name}|${reader.variant}`
        const view = translationView.current
        if (view.shown === key) return
        const first = view.shown === ''
        view.shown = key
        if (first) return
        setOverlay(false)
        setCover(false)
        setAnnotTool(value => (value === 'mask' ? '' : value))
      }, [reader.bookId, reader.code, reader.name, reader.variant])
      // The last translation view the user picked comes back once per visit
      // (P1), on the document the visit opened with, and only after the Host has
      // confirmed this chapter has a translation: opening either view on a
      // chapter without one paints a failure line and logs it. A chapter switch
      // never reopens anything by itself.
      useEffect(() => {
        const view = translationView.current
        if (view.restored) return
        if (view.shown !== view.opened || reader.variant === 'translated') {
          view.restored = true
          return
        }
        if (translation.known !== true) return
        view.restored = true
        if (translation.exists !== true) return
        const stored = readTranslateMode()
        if (stored === 'crop') setOverlay(true)
        else if (stored === 'overlay') setCover(true)
      }, [reader.bookId, reader.code, reader.name, reader.variant, translation.known, translation.exists])
      // Zoom is a gesture now (P0): the wheel and the +/− buttons only
      // accumulate a target scale and scale the page boxes with a CSS
      // transform; the committed scale — and with it the one real raster — is
      // written once the input has been quiet for ZOOM_SETTLE_MS. Before this,
      // every notch called `onZoomBy`, i.e. a state change that re-viewport'ed
      // and re-rendered up to nine canvases, and `scrollToPage`/
      // `writeBookScale` ran on each of those notches.
      const zoomShownScale = useRef(reader.scale)
      zoomShownScale.current = reader.scale
      const zoomCommit = useRef(props.onZoomBy)
      zoomCommit.current = props.onZoomBy
      const zoomStageRef = useRef(props.stageRef)
      zoomStageRef.current = props.stageRef
      const zoomModeRef = useRef(reader.mode)
      zoomModeRef.current = reader.mode
      const zoomPageRef = useRef(reader.page)
      zoomPageRef.current = reader.page
      const viewKeyRef = useRef('')
      viewKeyRef.current = `${reader.bookId}|${reader.code}|${reader.name}|${reader.variant}|${reader.mode}|${reader.phase}`
      // The exact point of the document under the viewport's top edge when a
      // zoom gesture starts: `{ anchor, page, mode }`. Keeping that point (not
      // just the page number) keeps the text being read in place across zoom.
      const zoomAnchor = useRef(null)
      // Ghost slots captured at gesture start so the preview scales the whole
      // column together instead of resizing the reserved pages at settle.
      const zoomGhosts = useRef([])
      // A fit-width resize or an explicit Fit carries the exact viewport point
      // and, when there is no page under the edge, a page fallback. It must not
      // jump to the page top at settle.
      const fitResizeAnchor = useRef(null)
      const captureZoomAnchor = useCallback(() => {
        const stage = props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current
        const anchor = captureViewportAnchor(stage, { mode: zoomModeRef.current, page: zoomPageRef.current })
        zoomAnchor.current = anchor === null
          ? null
          : { anchor, page: anchor.page, mode: zoomModeRef.current }
        zoomGhosts.current = captureGhostSlots(stage)
        return anchor
      }, [props.stageRef])
      const zoomGestureRef = useRef(null)
      if (zoomGestureRef.current === null) {
        zoomGestureRef.current = createZoomGesture({
          settleMs: ZOOM_SETTLE_MS,
          // The preview only touches the pages inside this reader's stage; the
          // right column's copy has its own scale and repaints when the bus
          // tells it to, at settle.
          currentScale: () => zoomShownScale.current,
          paint: event => {
            const ref = zoomStageRef.current
            const node = ref === null || ref === undefined ? null : ref.current
            // Every mounted page (and the ghosts below) scales together: the
            // viewport anchor keeps the point being read fixed, so the pages
            // above can move without pushing it away.
            applyPageZoom(node, { ...event, allPages: true })
            if (node === null || node === undefined) return
            const preview = event.preview === true && Number.isFinite(Number(event.from)) && Number(event.from) > 0
              && Number.isFinite(Number(event.to)) && Number(event.to) > 0
            const ratio = preview ? Number(event.to) / Number(event.from) : 1
            if (event.phase === 'cancel') {
              restoreGhostSlots(zoomGhosts.current)
              zoomGhosts.current = []
            } else if (preview) {
              scaleGhostSlots(zoomGhosts.current, ratio)
            }
            const captured = zoomAnchor.current
            const anchor = captured === null || captured === undefined ? null : captured.anchor
            if (anchor !== null && anchor !== undefined && (preview || event.phase === 'cancel')) {
              if (event.phase === 'settle') zoomGhosts.current = []
              restoreViewportAnchor(node, anchor)
            }
            if (event.phase === 'cancel') zoomAnchor.current = null
          },
          commit: factor => {
            const run = zoomCommit.current
            if (typeof run === 'function') run(factor)
          },
        })
      }
      const zoomStep = useCallback(factor => {
        if (typeof zoomCommit.current !== 'function') return
        const gesture = zoomGestureRef.current
        if (gesture === null) return
        if (!gesture.active()) {
          captureZoomAnchor()
          // A page-turn landing batch still in flight would jump to the page top
          // in the middle of the zoom preview.
          for (const timer of scrollJumpTimers.current) window.clearTimeout(timer)
          scrollJumpTimers.current = []
        }
        // A slow zoom can last longer than the suppression window; keep page
        // reports and page-turn landing timers quiet for as long as input comes.
        jumpingUntil.current = Date.now() + 1100
        gesture.step(factor, zoomShownScale.current)
      }, [captureZoomAnchor])
      // A fit-width transition follows the native sidebar shrink/grow. Its
      // transform preview changes slot heights, so capture the top page before
      // the first frame and hold page reports until the settled re-fit lands.
      // The scale effect below then scrolls back to this page, not to a
      // neighbour reported while the column was being re-sized.
      const fitResizePreview = useCallback(payload => {
        if (payload === null || payload === undefined) {
          fitResizeAnchor.current = null
          return
        }
        // A page-turn landing batch can still be in flight (80/240/600/1000ms).
        // Letting one of those landing timers jump to the page top mid-transition
        // would fight the fit anchor and show up as a vertical flash.
        for (const timer of scrollJumpTimers.current) window.clearTimeout(timer)
        scrollJumpTimers.current = []
        fitResizeAnchor.current = { ...payload, mode: zoomModeRef.current }
        zoomAnchor.current = null
        zoomGhosts.current = []
        jumpingUntil.current = Date.now() + 1100
      }, [])
      // Moving to another chapter or view abandons a gesture in flight: the
      // pages it was scaling are about to unmount, and its zoom must not land
      // on the document that replaces them.
      useEffect(() => () => {
        if (zoomGestureRef.current !== null) zoomGestureRef.current.cancel()
        zoomAnchor.current = null
        zoomGhosts.current = []
        fitResizeAnchor.current = null
      }, [reader.bookId, reader.code, reader.name, reader.variant, reader.mode])
      // Trackpad pinch arrives in Chromium as a wheel with ctrlKey set. The
      // browser would zoom the whole page; inside the page area it should zoom
      // the PDF instead, with the same feel as the +/- buttons.
      useEffect(() => {
        const node = props.paneRef === null || props.paneRef === undefined ? null : props.paneRef.current
        if (node === null || typeof node.addEventListener !== 'function') return undefined
        const onWheel = event => {
          if (event.ctrlKey !== true || event.deltaY === 0) return
          const target = event.target
          if (target === null || target === undefined || typeof target.closest !== 'function') return
          // The mark tool's pointer layer sits beside the scroller in the same
          // stage host; Ctrl+wheel over it still belongs to the page.
          if (target.closest('.md-reader-stage, .md-reader-stage-host') === null) return
          if (target.closest('.md-note-editor, .md-rail-panel') !== null) return
          event.preventDefault()
          event.stopPropagation()
          const delta = event.deltaMode === 1
            ? event.deltaY * 16
            : event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY
          const factor = Math.max(0.67, Math.min(1.5, Math.exp(-delta * 0.0025)))
          zoomStep(factor)
        }
        node.addEventListener('wheel', onWheel, { passive: false, capture: true })
        return () => node.removeEventListener('wheel', onWheel, { capture: true })
      }, [props.paneRef, zoomStep])
      const jobRef = useRef('')
      const noteKey = `pdfdesk:translate-note:${reader.bookId}:${reader.code}`
      const noteClosedKey = `${NOTE_CLOSED_PREFIX}${reader.bookId}:${reader.code}`
      // A failure also goes to the Host's log, so closing the bar keeps the
      // evidence findable (设置 → 数据 → 不重要缓存).
      const rememberFailure = value => {
        void recordNotice({ book: reader.name, code: reader.code, page: reader.page, text: value })
      }
      // A new text is never swallowed by an older dismissal. The same text
      // arriving again (a 2 s poll tick, the restore path, a second "done") is
      // an echo, so the close the reader made has to survive it.
      const updateNote = (value, failed = false) => {
        const rearm = noteNeedsRearm(shownNote.current, value)
        shownNote.current = value
        setTranslateNote(value)
        // An echo is still evidence: a failure is logged even when the bar
        // stays closed.
        if (failed === true) rememberFailure(value)
        if (rearm) {
          setClosedNote('')
          try {
            window.localStorage.setItem(noteKey, value)
            window.localStorage.removeItem(noteClosedKey)
          } catch {
            // storage unavailable
          }
        }
      }
      const dismissNote = () => {
        setClosedNote(translateNote)
        try {
          window.localStorage.setItem(noteClosedKey, translateNote)
        } catch {
          // storage unavailable
        }
      }
      // A finished chapter can still have empty pages; say which ones instead
      // of reporting a clean success the reader cannot trust.
      const doneNote = state => {
        const missing = Array.isArray(state.failedPages) ? state.failedPages : []
        const tokens = state.tokens !== null && typeof state.tokens === 'object' ? Number(state.tokens.total) || 0 : 0
        const suffix = tokens > 0 ? `（${format('translateTokens', { n: tokens.toLocaleString() })}）` : ''
        const base = missing.length === 0
          ? `${format('translateDone')}：${state.pdf}${suffix}`
          : format('translateDonePartial', { n: missing.length, pages: missing.join('、'), tokens: tokens.toLocaleString() })
        // The overlay can only sit on the original's text when every page came
        // from its block boxes; a page translated whole-page is a reflow.
        const reflow = Array.isArray(state.overlayReflowPages) ? state.overlayReflowPages : []
        // Pages that came back block-wise but with empty blocks: the overlay has
        // holes there, and saying so is better than a clean "done".
        const holes = Array.isArray(state.blockErrors) ? state.blockErrors : []
        const tail = holes.length === 0 ? '' : `；${format('translateBlocksMissing', { n: holes.length })}`
        if (reflow.length === 0) return `${base}${tail}`
        return `${base}；${format('translateBlocksFallback', { n: reflow.length, pages: reflow.join('、') })}`
      }
      const partialKey = `pdfdesk:partial:${reader.bookId}:${reader.code}`
      const [partialPages, setPartialPages] = useState([])
      // Last failed action, so a failure in export/import gets a retry button
      // instead of a dead-end message.
      const [retryAction, setRetryAction] = useState(null)
      const [exportJob, setExportJob] = useState('')
      // Bumped whenever the translated/overlay file on disk changes, so the
      // reader (and the side preview) reloads the same new bytes.
      const [docRev, setDocRev] = useState(0)
      // Annotation edits are shared: each end persists, then announces, and the
      // other end re-reads that page. `remoteAnnotRev` is this end's reload signal.
      const [remoteAnnotRev, setRemoteAnnotRev] = useState(0)
      const seenAnnotRev = useRef(0)
      // Neighbouring pages' marks, read before the reader arrives on them, so a
      // turn does not show a blank page while localStorage is read. Any edit
      // clears it: a stale copy would be worse than the tiny read it saves.
      const annotPrefetch = useRef(new Map())
      // Unsaved edits, one per page. They are deliberately not annotations: they
      // never reach the store, the disk or an export.
      const pageDrafts = useMemo(() => createPageDraftStore(), [reader.bookId, reader.code, reader.name, reader.variant])
      // Page marks live in the shared store: the side preview writes the same
      // keys. A produced PDF is a document of its own, so its ink carries the
      // file name; the chapter PDF keeps the existing chapter-wide keys. The
      // translated variant is a document of its own too (it reflows, so its
      // page N is not the chapter's): it gets the translated key, and marks made
      // before this rule are read as a fallback (see `legacyInk`).
      const documentKey = reader.name !== ''
        ? reader.name
        : reader.variant === 'translated' ? TRANSLATED_DOCUMENT : ''
      const legacyInk = useMemo(() => {
        if (documentKey !== TRANSLATED_DOCUMENT) return undefined
        return (kind, page) => (kind === 'annots'
          ? [`pdfdesk:annots:${reader.bookId}:${reader.code}:${page}:right`, `pdfdesk:annots:${reader.bookId}:${reader.code}:${page}`]
          : [`pdfdesk:masks:${reader.bookId}:${reader.code}:${page}`])
      }, [documentKey, reader.bookId, reader.code])
      // Questions are chapter marks (the model is told the page number in the
      // chapter PDF), not marks of one file. A produced PDF has its own pages,
      // so the chapter's question boxes must not be painted on it — and neither
      // must they be painted on the translated variant: the boxes belong to the
      // original page they were drawn on, and the same predicate already gates
      // the note row (`panel.js`'s `sourceDoc`).
      const chapterDocument = reader.name === '' && reader.variant !== 'translated'
      const canSelectText = chapterDocument
      const inkStore = useMemo(
        () => createAnnotationStore(reader.bookId, reader.code, 'reader', documentKey, legacyInk),
        [reader.bookId, reader.code, documentKey, legacyInk],
      )
      // One editing state for the page ink: the lists, the in-progress drafts,
      // the selection, the note being typed and the history. The write path is
      // inside the hook, so the reader and the preview cannot diverge.
      const inkEditor = useInkEditorState({
        inkStore,
        pageRef: annotPage,
        editKey: chapterKey(reader.bookId, reader.code),
        pageNumber: inkPage,
        onPrefetchClear: () => { annotPrefetch.current.clear() },
        onRev: rev => { seenAnnotRev.current = rev },
      })
      const {
        strokes, setStrokes, strokesRef,
        masks, setMasks, masksRef,
        selection, setSelection,
        draftStroke, setDraftStroke,
        textDraft, setTextDraft,
        textHitRef,
        noteEdit, setNoteEdit,
        noteStyle, setNoteStyle,
        shapeDraft, setShapeDraft,
        drag, setDrag,
        resize, setResize,
        resizeEntry, setResizeEntry,
        erasing,
        inkRev, setInkRev,
        bumpHistory,
        saveAnnots: savePageAnnots,
        saveMasks: savePageMasks,
        restorePage,
        undoPage,
        redoPage,
        historyCounts,
      } = inkEditor
      // Marquee selection: drag on empty paper with the select tool; selected
      // marks then move together on the next drag.
      const [marquee, setMarquee] = useState(null)
      const [groupSelection, setGroupSelection] = useState([])
      const [groupDrag, setGroupDrag] = useState(null)
      useEffect(() => {
        if (annotTool === 'select') return
        setMarquee(null)
        setGroupSelection([])
        setGroupDrag(null)
        // A region-copy drag starts from the bare page; an old shape/text
        // selection would keep its handles (and disable the capture layer).
        if (annotTool === 'snip') setSelection(null)
      }, [annotTool])
      const basePanNeeds = offPageExtent(strokes)
      const panNeeds = planeExpanded === 0
        ? basePanNeeds
        : {
          top: Math.max(basePanNeeds.top, planeMargins.top),
          bottom: Math.max(basePanNeeds.bottom, planeMargins.bottom),
        }
      // `noteEdit` lives in the shared hook; this ref mirrors it for handlers
      // that run after the render (keyboard, blur).
      const noteEditRef = useRef(null)
      noteEditRef.current = noteEdit
      useEffect(() => {
        annotPrefetch.current.clear()
      }, [inkStore])
      strokesRef.current = strokes
      masksRef.current = masks
      useEffect(() => {
        if (documentKey !== '') return undefined
        seenAnnotRev.current = Number(readView(reader.bookId, reader.code).annotRev) || 0
        return subscribeView(reader.bookId, reader.code, state => {
          if (state.origin !== 'side') return
          const next = Number(state.annotRev) || 0
          if (next <= seenAnnotRev.current) return
          seenAnnotRev.current = next
          annotPrefetch.current.clear()
          setRemoteAnnotRev(value => value + 1)
        })
      }, [reader.bookId, reader.code, documentKey])
      // Every edit goes through the shared store: state, storage, the library
      // mirror and the announcement stay in step, and a page's own load never
      // writes anything back. Each commit first files the page as it was, so the
      // toolbar's undo has something to go back to.
      // Reconcile with the library mirror on open: a cleared browser gets its
      // pages back, a browser that predates the mirror hands them over.
      useEffect(() => {
        if (documentKey !== '') return undefined
        let cancelled = false
        void (async () => {
          const result = await syncChapterAnnotations(reader.bookId, reader.code)
          if (cancelled || result.restored === 0) return
          seenAnnotRev.current = bumpAnnotRev(reader.bookId, reader.code, 'reader')
          setRemoteAnnotRev(value => value + 1)
        })()
        return () => { cancelled = true }
      }, [reader.bookId, reader.code, documentKey])
      useEffect(() => {
        if (docRev === 0) return
        syncView(reader.bookId, reader.code, { docRev }, 'reader')
      }, [docRev, reader.bookId, reader.code])
      const cancelExport = () => {
        if (exportJob === '') return
        void request('POST', 'export-cancel', { job: exportJob }).catch(() => {})
        setExportJob('')
        updateNote(format('exportCancelled'))
      }
      const rememberPartial = state => {
        const missing = Array.isArray(state.failedPages) ? state.failedPages : []
        setPartialPages(missing)
        try {
          if (missing.length === 0) window.localStorage.removeItem(partialKey)
          else window.localStorage.setItem(partialKey, JSON.stringify(missing))
        } catch {
          // storage unavailable
        }
      }
      useEffect(() => {
        try {
          const raw = window.localStorage.getItem(partialKey)
          setPartialPages(raw === null ? [] : JSON.parse(raw))
        } catch {
          setPartialPages([])
        }
      }, [partialKey])
      useEffect(() => {
        // Restore the stored bar text without treating it as a fresh message:
        // a dismissal made last time must still hold after reopening the chapter.
        try {
          const raw = window.localStorage.getItem(noteKey)
          if (raw !== null) {
            setTranslateNote(raw)
            // The line's identity is restored with it, so a poll repeating this
            // text is recognised as an echo instead of a new message.
            shownNote.current = raw
          }
        } catch {
          // storage unavailable
        }
      }, [noteKey])
      useEffect(() => {
        try {
          setClosedNote(window.localStorage.getItem(noteClosedKey) ?? '')
        } catch {
          setClosedNote('')
        }
      }, [noteClosedKey])
      const cancelTranslate = () => {
        if (jobRef.current === '') return
        const jobId = jobRef.current
        request('POST', 'translate-cancel', { job: jobId }).catch(() => {})
        jobRef.current = ''
        forgetStoredJob(reader.bookId, reader.code, jobId)
        // Only the job this button cancels may reset the chapter's state; a
        // newer job for the same chapter keeps its own key.
        if (ownsStoredJob(reader.bookId, reader.code, jobId)) {
          writeTranslationFacts(reader.bookId, reader.code, { translating: false })
        }
        setDeskStatus('idle')
        updateNote(format('translateCancelled'))
      }
      // The translated document the box reveal and the whole-page cover paint;
      // it is not a second reader view (bilingual is the split preset, P1.4).
      const [translatedDoc, setTranslatedDoc] = useState(null)
      const rebuilt = useRef(new Set())
      useEffect(() => setPageText(String(reader.page)), [reader.page])
      useEffect(() => {
        saveReaderPage(reader.bookId, reader.code, reader.page)
      }, [reader.bookId, reader.code, reader.page])
      useEffect(() => {
        if (!overlay && !cover) {
          overlaySource.current = ''
          setOverlayNote('')
          setOverlayBlocks([])
          setOverlayBlocksPage(null)
          setOverlayPageSize(null)
          return undefined
        }
        let cancelled = false
        let held = null
        const load = async () => {
          try {
            // The chapter PDF is rendered from the cached page markdown. Re-render
            // it when this release changed the renderer (a marker on the Host
            // keeps it a one-off), so old `\(...\)` left-overs get fixed without
            // paying for the translation again.
            try {
              const key = `${reader.bookId}|${reader.code}|${docRev}|translated`
              if (!rebuilt.current.has(key)) {
                await request('POST', 'rebuild-translated', { book: reader.bookId, code: reader.code })
                rebuilt.current.add(key)
              }
            } catch {
              // no cached pages yet, or XeLaTeX failed: read what exists
            }
            const lib = await loadPdfjs()
            // The same URL is the same file: the right column's box reveal uses
            // the very document this pane already parsed when it asks for the
            // same variant.
            const make = async variant => {
              const url = chapterPdfUrl(reader.bookId, reader.code, { name: reader.name, variant, rev: docRev })
              return sharedDocuments.claim(url, () => lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() }))
            }
            let next = null
            let notice = ''
            if (overlay && reader.variant !== 'translated') {
              // Rebuild from the cached per-page blocks so an old overlay PDF
              // rendered by an earlier release cannot hide the fix.
              try {
                const key = `${reader.bookId}|${reader.code}|${docRev}|overlay`
                if (!rebuilt.current.has(key)) {
                  await request('POST', 'rebuild-overlay', { book: reader.bookId, code: reader.code })
                  rebuilt.current.add(key)
                }
              } catch {
                // keep the existing overlay if the rebuild fails
              }
              try {
                next = await make('overlay')
              } catch {
                next = null
              }
              if (next === null) {
                // No overlay layer to reveal: show the whole translation instead
                // and say so, rather than silently leaving the original.
                next = await make('translated')
                notice = format('overlayFallback')
              }
            } else if (reader.variant !== 'translated') {
              next = await make('translated')
            } else {
              next = await make('')
            }
            const doc = next.doc
            overlaySource.current = notice === '' && overlay ? 'overlay' : 'translated'
            if (cancelled) {
              next.release()
              return
            }
            held = next
            setOverlayNote(notice)
            setTranslatedDoc(doc)
            if (doc !== null && overlay && notice === '' && !cancelled) {
              // Two-column pages position poorly: say so instead of pretending
              // the boxes line up. A later release can reflow by column.
              try {
                const payload = await request('GET',
                  `blocks?book=${encodeURIComponent(reader.bookId)}&code=${encodeURIComponent(reader.code)}&page=${reader.page}`)
                const list = Array.isArray(payload.blocks) ? payload.blocks : []
                const looksTwoColumn = list.some((first, index) => list.slice(index + 1).some(second => {
                  const a = first.bbox
                  const b = second.bbox
                  if (!Array.isArray(a) || !Array.isArray(b)) return false
                  const overlap = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
                  if (overlap < 0.5 * Math.min(a[3], b[3])) return false
                  const apart = a[0] + a[2] <= b[0] + 0.01 || b[0] + b[2] <= a[0] + 0.01
                  return apart && a[2] < 0.45 && b[2] < 0.45
                }))
                if (!cancelled && looksTwoColumn) setOverlayNote(format('overlayTwoColumns'))
              } catch {
                // blocks are optional here
              }
            }
          } catch {
            if (!cancelled) {
              overlaySource.current = ''
              setOverlayNote(overlay ? format('overlayMissing') : '')
              updateNote(format(overlay || cover ? 'overlayMissing' : 'translateFailed'), true)
              setCover(false)
            }
          }
        }
        void load()
        return () => {
          cancelled = true
          if (held !== null) {
            held.release()
            held = null
          }
        }
      }, [overlay, cover, reader.bookId, reader.code, docRev])


      // The layout record belongs to one page, so it is fetched on every turn —
      // the document-level effect above only checks two-column layout once.
      useEffect(() => {
        if (!overlay || reader.bookId === '' || reader.code === '') {
          setOverlayBlocks([])
          setOverlayBlocksPage(null)
          setOverlayPageSize(null)
          return undefined
        }
        let cancelled = false
        void (async () => {
          try {
            const payload = await request('GET',
              `blocks?book=${encodeURIComponent(reader.bookId)}&code=${encodeURIComponent(reader.code)}&page=${reader.page}`)
            if (cancelled) return
            setOverlayBlocks(Array.isArray(payload.blocks) ? payload.blocks : [])
            setOverlayBlocksPage(reader.page)
            setOverlayPageSize(payload.page !== null && payload.page !== undefined ? payload.page : null)
          } catch {
            if (cancelled) return
            setOverlayBlocks([])
            setOverlayBlocksPage(null)
            setOverlayPageSize(null)
          }
        })()
        return () => {
          cancelled = true
        }
      }, [overlay, reader.bookId, reader.code, reader.page, docRev])

      // Only the current page's record counts: a page turn must not paint the
      // previous page's text for a frame.
      const overlayBlocksCurrent = overlayBlocksPage === reader.page ? overlayBlocks : []
      const overlayTextBlocks = (Array.isArray(overlayBlocksCurrent) ? overlayBlocksCurrent : [])
        .filter(block => String(block.md ?? '').trim() !== '')
      // Text layer only when the whole page has a layout record; otherwise the
      // bitmap reveal stays in charge, exactly as before this release.
      const overlayTextReady = overlay && overlayTextPageOk(overlayTextBlocks, overlayPageSize)

      // The reader keeps the shared per-chapter facts fresh while it is open;
      // the preview asks for the same facts itself when the reader is not
      // mounted, so neither end depends on the other being alive.
      useEffect(() => {
        if (reader.bookId === '' || reader.code === '') return
        void refreshTranslationFacts(reader.bookId, reader.code)
      }, [reader.bookId, reader.code])
      const maskKey = `pdfdesk:masks:${reader.bookId}:${reader.code}:${reader.page}`
      useEffect(() => {
        const prefetched = annotPrefetch.current.get(reader.page)
        const list = prefetched === undefined ? inkStore.readList('masks', reader.page) : prefetched.masks
        masksRef.current = list
        setMasks(list)
      }, [inkStore, maskKey, remoteAnnotRev])
      useEffect(() => {
        // The DOM text layer needs no bitmap: rasterising the typeset page here
        // would only add a 1400px JPEG the reader never shows.
        if (!overlay || translatedDoc === null || overlayTextReady) {
          setTranslatedImage('')
          setOverlayReflow(false)
          return undefined
        }
        let cancelled = false
        void (async () => {
          const pageNumber = Math.min(reader.page, translatedDoc.numPages || 1)
          const rendered = await maskPageImage(translatedDoc, pageNumber, 1400)
          if (cancelled) return
          // A page with no text means the overlay PDF has nothing to reveal
          // there. Say it out loud: a blank reveal would just look English.
          if (rendered.url === '') {
            setTranslatedImage('')
            setOverlayReflow(false)
            if (overlaySource.current === 'overlay') setOverlayNote(format('overlayEmpty'))
            return
          }
          setTranslatedImage(rendered.url)
          // A positioned overlay is one page per page. More (or fewer) pages
          // mean it was built by reflowing whole pages, so its type size and
          // line positions do not sit on the original's: say that instead of
          // letting the box reveal look broken. The note then offers a free
          // rebuild from the cached per-page text.
          if (overlaySource.current === 'overlay') {
            // A page-by-page reflow keeps the same page count, so the file alone
            // cannot be told apart from a positioned overlay; the last
            // translation's reflow list is the other half of the answer.
            const reflow = translatedDoc.numPages !== reader.count
              || readOverlayReflow(reader.bookId, reader.code).length > 0
            setOverlayReflow(reflow)
            if (!rendered.hasText) setOverlayNote(format('overlayEmpty'))
            else if (reflow) setOverlayNote(format('overlayReflow'))
            else setOverlayNote('')
          } else {
            setOverlayReflow(false)
          }
        })()
        return () => {
          cancelled = true
        }
      }, [overlay, translatedDoc, reader.page, overlayTextReady])

      const pointOf = event => {
        const node = overlayLayer.current
        if (node === null) return null
        const rect = node.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return null
        return {
          x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
          y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
        }
      }
      const maskDown = event => {
        if (!overlay || (event.button !== undefined && event.button !== 0)) return
        const point = pointOf(event)
        if (point === null) return
        // The reveal layer has no text of its own to select; prevent the
        // browser from turning the drag into a native text/image drag (the
        // prohibited cursor) while boxes are being drawn.
        if (typeof event.preventDefault === 'function') event.preventDefault()
        overlayStart.current = point
        const draft = { x: point.x, y: point.y, w: 0, h: 0 }
        maskDraftRef.current = draft
        setMaskDraft(draft)
      }
      const maskMove = event => {
        if (overlayStart.current === null) return
        const point = pointOf(event)
        if (point === null) return
        const start = overlayStart.current
        const draft = {
          x: Math.min(start.x, point.x),
          y: Math.min(start.y, point.y),
          w: Math.abs(point.x - start.x),
          h: Math.abs(point.y - start.y),
        }
        maskDraftRef.current = draft
        setMaskDraft(draft)
      }
      const maskUp = () => {
        if (overlayStart.current === null) return
        overlayStart.current = null
        const draft = maskDraftRef.current
        maskDraftRef.current = null
        setMaskDraft(null)
        if (draft !== null && draft.w > 0.02 && draft.h > 0.02) savePageMasks([...masksRef.current, draft])
      }
      // Masks drawn by hand clip whatever sticks out of the box, which is how a
      // translated paragraph got cut in half. This builds the boxes from the
      // page's own text blocks instead, with a little padding for descenders.
      const maskAllBlocks = async () => {
        try {
          // With a text layer the frames come from the words themselves: the
          // layer knows each block's real rectangle, so a frame can never cut
          // the text it reveals (the old dst boxes could, by a line).
          const layerNode = overlayLayer.current === null ? null : overlayLayer.current.querySelector('.md-overlay-text')
          if (layerNode !== null) {
            const layerRect = layerNode.getBoundingClientRect()
            const next = []
            if (layerRect.width > 0 && layerRect.height > 0) {
              for (const node of layerNode.querySelectorAll('[data-block-id]')) {
                const rect = node.getBoundingClientRect()
                if (rect.width <= 0 || rect.height <= 0) continue
                const left = Math.max(0, (rect.left - layerRect.left) / layerRect.width - 0.002)
                const top = Math.max(0, (rect.top - layerRect.top) / layerRect.height - 0.002)
                const right = Math.min(1, (rect.right - layerRect.left) / layerRect.width + 0.002)
                const bottom = Math.min(1, (rect.bottom - layerRect.top) / layerRect.height + 0.004)
                next.push({ x: left, y: top, w: right - left, h: bottom - top })
              }
            }
            if (next.length > 0) {
              if (autoBoxes !== null && sameMasks(masksRef.current, autoBoxes)) {
                setAutoBoxes(null)
                savePageMasks([])
                return
              }
              setAutoBoxes(next)
              savePageMasks(next)
              return
            }
          }
          const payload = await request('GET',
            `blocks?book=${encodeURIComponent(reader.bookId)}&code=${encodeURIComponent(reader.code)}&page=${reader.page}`)
          const list = Array.isArray(payload.blocks) ? payload.blocks : []
          const next = []
          for (const block of list) {
            if (!Array.isArray(block.bbox) || block.bbox.length < 4) continue
            if (typeof block.md === 'string' && block.md.trim() === '') continue
            const x = Number(block.bbox[0])
            const y = Number(block.bbox[1])
            const w = Number(block.bbox[2])
            const h = Number(block.bbox[3])
            if (![x, y, w, h].every(Number.isFinite)) continue
            // When the overlay recorded where the translation actually landed, the
            // frame follows that rectangle instead of the original paragraph: a
            // Chinese translation is usually taller than the English it replaced,
            // and the old "+0.022" guess cut the last line. Older translations have
            // no record and keep the fallback box.
            const dst = Array.isArray(block.dst) && block.dst.length === 4 ? block.dst.map(Number) : null
            if (dst !== null && dst.every(Number.isFinite) && dst[2] > 0.01 && dst[3] > 0.005) {
              const left = Math.max(0, dst[0] - 0.003)
              const top = Math.max(0, dst[1] - 0.003)
              const right = Math.min(1, dst[0] + dst[2] + 0.003)
              const bottom = Math.min(1, dst[1] + dst[3] + 0.004)
              next.push({ x: left, y: top, w: right - left, h: bottom - top })
              continue
            }
            const left = Math.max(0, x - 0.004)
            const top = Math.max(0, y - 0.004)
            const right = Math.min(1, x + w + 0.004)
            // A paragraph may borrow the gap below its block, so the box reaches
            // a line further down; the text never leaves the block horizontally.
            const bottom = Math.min(1, y + h + 0.022)
            next.push({ x: left, y: top, w: right - left, h: bottom - top })
          }
          if (next.length === 0) {
            setOverlayNote(format('overlayBlocksEmpty'))
            return
          }
          // Pressing the button on its own boxes is the cancel gesture: no
          // duplicate set, no "nothing happened" click.
          if (autoBoxes !== null && sameMasks(masksRef.current, autoBoxes)) {
            setAutoBoxes(null)
            savePageMasks([])
            return
          }
          setAutoBoxes(next)
          savePageMasks(next)
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? error.message : String(error)
          setOverlayNote(`${format('overlayBlocksFailed')}：${message}`)
        }
      }
      // Rebuild the overlay from the cached page text, placed on the original's
      // paragraphs. Zero API calls; the Host keeps the replaced overlay as
      // `.bak`. It is an approximation (a merged paragraph may come out smaller),
      // but the boxes then reveal text where the original text sits.
      const realignOverlay = async () => {
        if (realigning) return
        setRealigning(true)
        setOverlayNote(format('overlayRealignWorking'))
        updateNote(format('overlayRealignWorking'))
        try {
          await request('POST', 'realign-overlay', { book: reader.bookId, code: reader.code }, 180000)
          // The overlay is now built from paragraphs, so the reflow hint and its
          // button must not outlive the rebuild.
          writeOverlayReflow(reader.bookId, reader.code, [])
          setOverlayReflow(false)
          updateNote(format('overlayRealignDone'))
          setDocRev(value => value + 1)
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? error.message : String(error)
          setOverlayNote(`${format('overlayRealignFailed')}：${message}`)
          updateNote(`${format('overlayRealignFailed')}：${message}`, true)
        } finally {
          setRealigning(false)
        }
      }

      const annotKey = `pdfdesk:annots:${reader.bookId}:${reader.code}:${reader.page}`
      useEffect(() => {
        const prefetched = annotPrefetch.current.get(reader.page)
        const list = prefetched === undefined ? inkStore.readList('annots', reader.page) : prefetched.annots
        strokesRef.current = list
        annotPage.current = reader.page
        setStrokes(list)
        setInkPage(reader.page)
      }, [inkStore, annotKey, remoteAnnotRev])
      // The viewer only ever shows `reader.page`; a stale editing page (an
      // adopted continuous page whose report was rejected, or the page before a
      // mode switch) must not survive a page move or leaving continuous.
      useEffect(() => {
        annotPage.current = reader.page
        setInkPage(reader.page)
      }, [reader.page, reader.mode])
      // Load one page's ink into the editor. Used when a pointer lands on a page
      // the reader has not reported yet: continuous scrolling is debounced, so
      // the paper under the pen can be a page ahead of `reader.page`.
      const loadPageAnnots = page => {
        const list = inkStore.readList('annots', page)
        strokesRef.current = list
        annotPage.current = page
        setStrokes(list)
        setInkPage(page)
        setSelection(null)
        setGroupSelection([])
        setMarquee(null)
        setGroupDrag(null)
        setDraftStroke(null)
        setTextDraft(null)
        setDrag(null)
        setResize(null)
        setResizeEntry(null)
      }
      // Warm the neighbouring pages' marks: the reader usually turns one page,
      // and a page must not appear bare while its ink is read.
      useEffect(() => {
        const total = Number(reader.count) || 0
        const targets = [reader.page - 1, reader.page + 1]
          .filter(page => page >= 1 && (total <= 0 || page <= total))
        const idle = typeof requestIdleCallback === 'function'
          ? callback => requestIdleCallback(callback, { timeout: 800 })
          : callback => setTimeout(callback, 150)
        const handles = targets.map(page => idle(() => {
          if (annotPrefetch.current.has(page)) return
          annotPrefetch.current.set(page, {
            annots: inkStore.readList('annots', page),
            masks: inkStore.readList('masks', page),
          })
        }))
        return () => {
          if (typeof cancelIdleCallback === 'function') handles.forEach(handle => cancelIdleCallback(/** @type {number} */ (handle)))
          else handles.forEach(handle => clearTimeout(handle))
        }
      }, [inkStore, reader.page, reader.count])
      // Turning the page moves the ink under the editor: a draft left open would
      // save itself onto the wrong page. Unsaved edits are stashed for the page
      // they belong to and restored when the reader comes back; a remote edit
      // (the same page, a new revision) still cancels the open editor.
      const lastAnnotKey = useRef(annotKey)
      // True between a mark tool's press and its release. A page report that
      // lands in between (the reader reports continuous pages on a debounce) may
      // not wipe the stroke that is being drawn.
      const drawingRef = useRef(false)
      // One press owns exactly one release. Both the layer's pointerup and the
      // window-level fallback call annotUp; without this flag the second call
      // would save the same translation twice (a double move and two undo steps).
      const gesturingRef = useRef(false)
      useEffect(() => {
        const pageChanged = lastAnnotKey.current !== annotKey
        lastAnnotKey.current = annotKey
        if (!drawingRef.current) {
          if (pageChanged) {
            const draft = noteEditRef.current
            if (draft !== null) {
              const page = draft.page ?? reader.page
              pageDrafts.stash(page, { noteEdit: { ...draft, text: noteText.current }, text: noteText.current })
            }
            setNoteEdit(null)
            const restored = pageDrafts.take(reader.page)
            if (restored !== undefined) {
              noteText.current = restored.text
              setNoteEdit({ ...restored.noteEdit, page: reader.page })
            }
          } else if (noteEditRef.current !== null) {
            setNoteEdit(null)
          }
          setDraftStroke(null)
          setTextDraft(null)
          setSelection(null)
          setDrag(null)
          setResize(null)
          setResizeEntry(null)
        }
        // The block pass belongs to one page: keep its signature only while the
        // boxes on screen are still that page's.
        setAutoBoxes(null)
      }, [annotKey, remoteAnnotRev, pageDrafts, reader.page])
      // Point in page coordinates (0..1). The ink layer is exactly the page box,
      // so the same numbers work at any zoom. A stage-sized capture layer (the
      // single page, where the shared plane can be drawn outside the page) is
      // measured against the page node and does not clamp.
      const annotBox = useRef({ width: 400, height: 600 })
      // The page boxes the pointer can be measured against, by page number: in
      // continuous mode the box of the page being read changes as the reader
      // scrolls, and a stale box would put a stroke a page height off.
      const pageNodes = useRef(new Map())
      // The page rect cannot change while a gesture runs, so it is measured once
      // on pointerdown. Re-measuring it on every pointermove forces a layout in
      // the middle of the drag, which is what made moving and resizing stutter.
      const gestureRect = useRef(null)
      const captureGestureRect = () => {
        const candidate = pageNodes.current.get(annotPage.current)
        if (candidate === null || candidate === undefined || candidate.isConnected === false
          || typeof candidate.getBoundingClientRect !== 'function') {
          gestureRect.current = null
          return
        }
        const rect = candidate.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) {
          gestureRect.current = null
          return
        }
        gestureRect.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        annotBox.current = { width: rect.width, height: rect.height }
      }
      const annotPoint = event => {
        const cached = gestureRect.current
        if (cached !== null) {
          return plane.clampPoint([
            (event.clientX - cached.left) / cached.width,
            (event.clientY - cached.top) / cached.height,
          ])
        }
        // The page's own node is the ruler in both views (the capture layer is
        // stage-sized). If it is missing, the event's own layer is page-sized
        // and works the same way.
        const candidate = pageNodes.current.get(annotPage.current)
        const usable = candidate !== null && candidate !== undefined
          && typeof candidate.getBoundingClientRect === 'function'
          && candidate.isConnected !== false && candidate.getBoundingClientRect().width > 0
        const node = usable ? candidate : event.currentTarget
        const raw = inkPointOfFree(event, node)
        if (raw === null) return null
        // The shared plane is finite: a point is clamped to the plane's margins,
        // so a stray drag can never leave a mark so far away that the page is
        // lost.
        const point = plane.clampPoint(raw)
        const rect = node.getBoundingClientRect()
        annotBox.current = { width: rect.width, height: rect.height }
        return point
      }
      // Pen pressure is 0.5 for a mouse and 0..1 for a stylus. Keep it per sample
      // so the stroke can thin out at the ends of a fast pen stroke.
      const strokePressure = event => {
        const value = Number(event.pressure)
        return Number.isFinite(value) && value > 0 ? Math.min(1, Math.max(0.05, value)) : 0.5
      }
      // Tolerance in page units: ~8px of slack plus half the stroke's own width,
      // so a thick line is as easy to hit as it looks.
      const toleranceFor = widthPx => inkReach(widthPx, annotBox.current.width)
      // The eraser reaches as far as its own pad covers (one size for every
      // stroke), not as far as the stroke is wide (user decision 2026-12-02).
      const eraseReach = () => inkEraseReach(annotEraseSize, annotBox.current.width)
      const eraseHit = (entry, point) => inkHit(entry, point, eraseReach)
      // A text note is hit inside its rough box; a stroke inside its reach. The
      // shared hit test keeps the reader and the other columns on one rule.
      const annotHit = (entry, point) => inkHit(entry, point, toleranceFor)
      // Notes are edited where they sit. Text that already exists under the
      // pointer is opened for editing instead of stacking a second note on top.
      // `side` says which layer opened the draft, so the editor renders in that
      // column and never in the other one.
      const openNote = (point, side, box) => {
        const list = strokesRef.current
        const found = box === undefined
          ? list.findIndex(entry => entry.kind === 'text' && annotHit(entry, point))
          : -1
        noteSeq.current += 1
        if (found >= 0) {
          const entry = list[found]
          const bounds = noteBox(entry)
          noteText.current = String(entry.text ?? '')
          setNoteEdit({
            id: noteSeq.current,
            page: annotPage.current,
            side,
            index: found,
            x: bounds.x,
            y: bounds.y,
            w: bounds.w,
            h: bounds.h,
            text: noteText.current,
            color: entry.color ?? annotColor,
            fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : NOTE_SIZES[0],
            fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : 'normal',
            textAlign: typeof entry.textAlign === 'string' ? entry.textAlign : 'left',
            fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
            fontStyle: entry.fontStyle === 'italic' ? 'italic' : 'normal',
          })
          return
        }
        const fallbackWidth = Math.min(0.38, Math.max(0.18, 1 - point[0] - 0.02))
        // The shared plane lets a note live outside the page; continuous keeps
        // the box on the page, as page views always have.
        // A note may sit where the plane allows, in either view.
        const free = true
        const x = free
          ? (box === undefined ? point[0] : box.x)
          : (box === undefined
            ? Math.min(point[0], Math.max(0, 1 - fallbackWidth - 0.02))
            : Math.max(0, Math.min(1 - 0.02, box.x)))
        const y = free
          ? (box === undefined ? point[1] : box.y)
          : (box === undefined ? Math.min(point[1], 1 - 0.04) : Math.max(0, Math.min(1 - 0.02, box.y)))
        const w = box === undefined ? fallbackWidth : Math.max(0.04, free ? box.w : Math.min(1 - x, box.w))
        const h = box === undefined ? 0.09 : Math.max(0.035, free ? box.h : Math.min(1 - y, box.h))
        noteText.current = ''
        setNoteEdit({
          id: noteSeq.current,
          page: annotPage.current,
          side,
          index: -1,
          x,
          y,
          w,
          h,
          text: '',
          color: noteStyle.color,
          fontSize: noteStyle.fontSize,
          fontFamily: noteStyle.fontFamily,
          textAlign: noteStyle.textAlign ?? 'left',
          fontWeight: noteStyle.fontWeight === 'bold' ? 'bold' : 'normal',
          fontStyle: noteStyle.fontStyle === 'italic' ? 'italic' : 'normal',
        })
      }
      const changeNote = text => {
        noteText.current = text
      }
      const changeNoteStyle = patch => {
        // The complete text style is a global preference: the next note of any
        // book/blank starts with it and the other mounted surfaces follow now.
        setNoteStyle(patch)
        setNoteEdit(current => (current === null ? current : { ...current, ...patch }))
      }
      const cancelNote = () => setNoteEdit(null)
      const saveNote = id => {
        const draft = noteEditRef.current
        if (draft === null || draft.id !== id) return
        setNoteEdit(null)
        // A blur that lands after the page moved must not write onto the new
        // page: keep the words as a draft of the page they belong to.
        const page = draft.page ?? reader.page
        if (page !== annotPage.current) {
          pageDrafts.stash(page, { noteEdit: { ...draft, text: noteText.current }, text: noteText.current })
          return
        }
        // Nothing typed into a brand-new note: nothing to store.
        if (draft.index < 0 && noteText.current.trim() === '') return
        savePageAnnots(applyNote(strokesRef.current, draft, noteText.current))
      }
      const selectedEntry = selection === null ? undefined : strokes[selection.index]
      const patchSelection = patch => {
        if (selection === null) return
        const entry = strokesRef.current[selection.index]
        if (entry !== undefined && entry.kind === 'text') {
          // Adjusting an existing note is still a style choice: the next note
          // remembers the last size/family/colour/emphasis/alignment too.
          const notePatch = {}
          for (const key of ['fontSize', 'fontFamily', 'color', 'textAlign', 'fontWeight', 'fontStyle']) {
            if (Object.prototype.hasOwnProperty.call(patch, key)) notePatch[key] = patch[key]
          }
          if (Object.keys(notePatch).length > 0) setNoteStyle(notePatch)
        }
        savePageAnnots(strokesRef.current.map((entry, index) => (index === selection.index ? { ...entry, ...patch } : entry)))
      }
      const deleteSelection = () => {
        if (selection === null) return
        savePageAnnots(strokesRef.current.filter((entry, index) => index !== selection.index))
        setSelection(null)
      }
      // Right-click deletes a text box (the gesture the note UI promises); the
      // page-annotation store records it, so Cmd/Ctrl+Z brings it back.
      const deleteNoteAt = (index, event) => {
        event.preventDefault()
        event.stopPropagation()
        savePageAnnots(strokesRef.current.filter((entry, item) => item !== index))
        setSelection(null)
        setGroupSelection([])
      }
      // Backspace/Delete removes the picked marks (single or marquee group) so
      // selections can be cleared without reaching for the toolbar.
      useEffect(() => {
        const onKeyDown = event => {
          if (event.key !== 'Backspace' && event.key !== 'Delete') return
          if (noteEditRef.current !== null) return
          const target = event.target
          if (target !== null && target !== undefined && typeof target.tagName === 'string'
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)) return
          if (groupSelection.length > 0) {
            const doomed = new Set(groupSelection)
            savePageAnnots(strokesRef.current.filter((entry, index) => !doomed.has(index)))
            setGroupSelection([])
            setSelection(null)
          } else if (selection !== null) {
            deleteSelection()
          } else {
            return
          }
          event.preventDefault()
          event.stopPropagation()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [selection, groupSelection, deleteSelection])
      const duplicateSelection = () => {
        if (selection === null) return
        const source = strokesRef.current[selection.index]
        if (source === undefined) return
        const copy = translateEntry(source, 0.02, 0.02)
        if (copy.kind === 'shape') copy.seed = Math.floor(Math.random() * 2147483647)
        const next = [...strokesRef.current, copy]
        savePageAnnots(next)
        setSelection({ index: next.length - 1, kind: copy.kind === 'text' ? 'text' : copy.kind === 'shape' ? 'shape' : 'stroke' })
      }
      const reorderSelection = toFront => {
        if (selection === null) return
        const list = [...strokesRef.current]
        const [entry] = list.splice(selection.index, 1)
        if (entry === undefined) return
        if (toFront) list.push(entry)
        else list.unshift(entry)
        savePageAnnots(list)
        setSelection({ index: toFront ? list.length - 1 : 0, kind: entry.kind === 'text' ? 'text' : entry.kind === 'shape' ? 'shape' : 'stroke' })
      }
      const clearAnnots = () => {
        savePageAnnots([])
        setSelection(null)
      }
      /**
       * One rail button: picking a tool toggles it, like the horizontal row did.
       * @param {string} id - tool id.
       * @param {string} labelKey - locale key for the label and tooltip.
       * @param {string} path - SVG path for `annotIcon`.
       * @param {boolean} [disabled] - whether the tool is unavailable right now.
       * @param {Function} [onPick] - replaces the default tool toggle (the mask
       *   tool also needs the overlay layer that its boxes draw through).
       * @param {string} [hint] - tooltip override, for a disabled tool that has
       *   to say which switch turns it on.
       * @returns {import('react').ReactElement} the button.
       */
      const railTool = (id, labelKey, path, disabled, onPick, hint) => h(KitButton, {
        type: 'button',
        className: 'md-rail-btn',
        disabled: disabled === true,
        'aria-pressed': annotTool === id ? 'true' : 'false',
        title: typeof hint === 'string' && hint !== '' ? hint : format(labelKey),
        'aria-label': format(labelKey),
        onPointerEnter: event => beginRailPanel(event.currentTarget, id),
        onClick: () => {
          if (typeof onPick === 'function') onPick()
          else setAnnotTool(value => (value === id ? '' : id))
        },
      }, annotIcon(path))
      // The top sub-bar repeats the drawing tools with the same icons and the same
      // action source as the rail and the preview bar (DEC-0003): one `annotTool`
      // state, no second tool store.
      const readerDrawTool = (id, labelKey, path, disabled, hint) => h(KitButton, {
        type: 'button', className: 'md-btn md-btn-small md-icon-btn',
        disabled: disabled === true,
        'aria-pressed': annotTool === id ? 'true' : 'false',
        title: typeof hint === 'string' && hint !== '' ? hint : format(labelKey),
        'aria-label': format(labelKey),
        onClick: () => setAnnotTool(value => (value === id ? '' : id)),
      }, annotIcon(path))
      const strokeDraft = useRef(null)
      const shapeDraftRef = useRef(null)
      // The marker is the pen's form only: picking a shape while the pen is set
      // to highlighter must still draw a normal shape.
      const markerPen = annotHighlight && annotTool === 'pen'
      const inkGestures = createInkGestures({
        tool: annotTool,
        strokesRef,
        draftRef: strokeDraft,
        erasing,
        saveAnnots: savePageAnnots,
        setDraftStroke,
        hitTest: annotHit,
        eraseHit,
        color: markerPen ? annotHighlightColor : annotColor,
        width: markerPen ? annotHighlightWidth : annotWidth,
        opacity: markerPen ? HIGHLIGHT_OPACITY : undefined,
        flat: markerPen,
        smooth: true,
        // A marker keeps one even width: pressure would make the band wobble.
        sample: (event, point) => (markerPen
          ? [point[0], point[1]]
          : [point[0], point[1], strokePressure(event)]),
        shapeTools: SHAPE_TOOLS,
        shapeDraftRef,
        setShapeDraft,
        // Freshly drawn shapes come out selected: the handles (corners,
        // rotate) appear at once instead of waiting for the select tool.
        onShape: ({ index }) => setSelection({ index, kind: 'shape' }),
        // The page aspect (height / width) rides along on each new shape, so a
        // rotation can be drawn as a rigid rotation in the stretched mark layer.
        aspect: () => {
          const rect = gestureRect.current
          return rect !== null && rect !== undefined && rect.width > 0 ? rect.height / rect.width : 0
        },
      })
      /**
       * Pointer position as page fractions measured against a frozen page box.
       * @param {{ clientX: number, clientY: number }} event - pointer event.
       * @param {{ left: number, top: number, width: number, height: number }} rect - the page's box.
       * @returns {[number, number] | null} page coordinates, or null when the box is unreadable.
       */
      const snipPointIn = (event, rect) => {
        if (rect === null || rect === undefined || !(Number(rect.width) > 0) || !(Number(rect.height) > 0)) return null
        return [
          (event.clientX - rect.left) / rect.width,
          (event.clientY - rect.top) / rect.height,
        ]
      }
      const annotDown = (event, side) => {
        if (event.button !== 0) return
        if (annotTool === '' || annotTool === 'readtext') return
        if (annotTool === 'snip') {
          // Region copy measures the page under the pointer directly instead
          // of adopting it as the annotation page: continuous mode may be a
          // page ahead of the debounced reader page, and the crop belongs to
          // the page the drag started on.
          if (noteEdit !== null || stageDoc === null || stageDoc === undefined) return
          const pageNo = !extended ? plane.pageAtPointer(event, pageNodes.current) : stagePage
          if (pageNo === null || pageNo === undefined) return
          const pageNode = pageNodes.current.get(pageNo)
          if (pageNode === null || pageNode === undefined || pageNode.isConnected === false
            || typeof pageNode.getBoundingClientRect !== 'function') return
          const pageRect = pageNode.getBoundingClientRect()
          if (pageRect.width <= 0 || pageRect.height <= 0) return
          const layerNode = event.currentTarget
          const captureNode = layerNode !== null && layerNode !== undefined
            && typeof layerNode.classList !== 'undefined'
            && layerNode.classList.contains('md-canvas-capture')
            ? layerNode
            : (layerNode !== null && layerNode !== undefined && typeof layerNode.closest === 'function'
              ? layerNode.closest('.md-reader-stage-host')?.querySelector('.md-canvas-capture') ?? null
              : null)
          const layerRect = captureNode !== null && captureNode !== undefined && typeof captureNode.getBoundingClientRect === 'function'
            ? captureNode.getBoundingClientRect()
            : pageRect
          const at = snipPointIn(event, pageRect)
          if (at === null) return
          event.preventDefault()
          snipLayerRef.current = layerNode
          drawingRef.current = true
          gesturingRef.current = true
          // A new drag invalidates any crop still running for the old region.
          snipTokenRef.current += 1
          const draft = {
            page: pageNo,
            doc: stageDoc,
            bookId: reader.bookId,
            code: reader.code,
            readerPage: reader.page,
            pointerId: event.pointerId,
            pageLeft: pageRect.left,
            pageTop: pageRect.top,
            pageWidth: pageRect.width,
            pageHeight: pageRect.height,
            layerLeft: layerRect.left,
            layerTop: layerRect.top,
            x0: at[0],
            y0: at[1],
            x1: at[0],
            y1: at[1],
          }
          snipDraftRef.current = draft
          setSnipDraft(draft)
          if (layerNode !== null && layerNode !== undefined && typeof layerNode.setPointerCapture === 'function') {
            try { layerNode.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
          }
          return
        }
        // Keep receiving moves and the release even when the pointer leaves the
        // page mid-drag; without this a drag towards the page edge stops dead.
        // The capture layer steps aside once handles appear, so capture is taken
        // on the page's annotation layer instead (the one that keeps the drag).
        const downLayer = event.currentTarget
        const pageNode = pageNodes.current.get(annotPage.current)
        const captureTarget = downLayer !== null && downLayer !== undefined && downLayer.classList !== undefined
          && downLayer.classList.contains('md-annot')
          ? downLayer
          : (pageNode !== null && pageNode !== undefined && typeof pageNode.querySelector === 'function'
            ? pageNode.querySelector('.md-annot:not(.md-annot-static)')
            : null)
        if (captureTarget !== null && captureTarget !== undefined && typeof captureTarget.setPointerCapture === 'function') {
          try { captureTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
        }
        // Continuous mode: the paper under the pen is the page being written on,
        // even when the reader's page report has not caught up yet (it is
        // debounced while scrolling). Adopt that page before the stroke starts,
        // and report it without a jump so the shared page, the preview and the
        // export all point at the page that now carries the ink.
        if (!extended) {
          const target = plane.pageAtPointer(event, pageNodes.current)
          if (target === null) return
          if (target !== annotPage.current) {
            loadPageAnnots(target)
            if (typeof props.onVisible === 'function') props.onVisible(target)
          }
        } else if (annotPage.current !== reader.page) {
          // The single page always writes on the page it shows.
          loadPageAnnots(reader.page)
        }
        // Freeze the page box for this gesture: pointermove must not re-measure it.
        captureGestureRect()
        const point = annotPoint(event)
        if (point === null) return
        drawingRef.current = true
        gesturingRef.current = true
        event.preventDefault()
        if (annotTool === 'select') {          const list = strokesRef.current
          // A drag that starts on a selected mark moves the whole group.
          if (groupSelection.length > 0 && groupSelection.some(index => annotHit(list[index], point))) {
            setGroupDrag({ indices: [...groupSelection], start: point, dx: 0, dy: 0 })
            return
          }
          const found = list.findIndex(entry => annotHit(entry, point))
          if (found >= 0) {
            setGroupSelection([])
            setSelection({ index: found, kind: list[found].kind === 'text' ? 'text' : list[found].kind === 'shape' ? 'shape' : 'stroke' })
            setDrag({ index: found, start: point, dx: 0, dy: 0 })
            return
          }
          // Empty paper: start a marquee instead of clearing the selection.
          setSelection(null)
          setGroupSelection([])
          setMarquee({ x0: point[0], y0: point[1], x1: point[0], y1: point[1] })
          return
        }
        if (SHAPE_TOOLS.includes(annotTool)) {
          inkGestures.down(event, point)
          return
        }
        if (annotTool === 'erase') {
          inkGestures.down(event, point)
          return
        }
        if (annotTool === 'text') {
          // A drag always draws a new box, even when it starts on an existing
          // one, so boxes can be layered. A press without a drag selects the
          // box under the pointer instead (its resize handles then appear).
          if (noteEditRef.current !== null) saveNote(noteEditRef.current.id)
          textHitRef.current = strokesRef.current.findIndex(entry => entry.kind === 'text' && annotHit(entry, point))
          setTextDraft({ x0: point[0], y0: point[1], x1: point[0], y1: point[1], side })
          return
        }
        if (annotTool === 'pen') inkGestures.down(event, point)
      }
      const annotMoveNow = event => {
        if (snipDraftRef.current !== null) {
          const live = snipDraftRef.current
          const at = snipPointIn(event, {
            left: live.pageLeft,
            top: live.pageTop,
            width: live.pageWidth,
            height: live.pageHeight,
          })
          if (at === null) return
          event.preventDefault()
          const next = { ...live, x1: at[0], y1: at[1] }
          snipDraftRef.current = next
          setSnipDraft(next)
          return
        }
        if (annotTool === 'erase' && erasing.current) {
          // Dragging the eraser sweeps several strokes away, not just the one
          // under the first press.
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          inkGestures.move(event, point)
          return
        }
        if (textDraft !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          setTextDraft(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        if (resize !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          const original = resize.original
          if (resize.corner === 'rotate') {
            const pivot = shapeCenter(original)
            // Angles are measured in display space: the mark layer is a
            // stretched unit square, so a raw atan2 in it would rotate the
            // shape faster vertically than horizontally (and render sheared).
            const ratio = shapeRatio(original)
            const now = Math.atan2((point[1] - pivot.y) * ratio, point[0] - pivot.x)
            const start = Number.isFinite(resize.startAngle) ? resize.startAngle : now
            let next = (shapeAngle(original)) + (now - start)
            // Shift snaps rotation to 15° like most drawing tools; it never
            // turns the shape into a freeform one.
            if (event.shiftKey) next = Math.round(next / (Math.PI / 12)) * (Math.PI / 12)
            setResizeEntry({ ...original, angle: normalizeAngle(next) })
            return
          }
          // Work in the shape's own axes so a dragged corner follows the
          // pointer even after the shape was rotated.
          const local = (() => {
            if (shapeAngle(original) === 0) return [point[0] - resize.start[0], point[1] - resize.start[1]]
            const from = shapeFromDisplay(original, resize.start)
            const to = shapeFromDisplay(original, point)
            return [to[0] - from[0], to[1] - from[1]]
          })()
          const dx = local[0]
          const dy = local[1]
          if (original.shape === 'line' || original.shape === 'arrow') {
            setResizeEntry(resize.corner === 'start'
              ? { ...original, x0: original.x0 + dx, y0: original.y0 + dy }
              : { ...original, x1: original.x1 + dx, y1: original.y1 + dy })
          } else {
            let left = original.x
            let top = original.y
            let right = original.x + original.w
            let bottom = original.y + original.h
            if (resize.corner.includes('w')) left += dx
            else right += dx
            if (resize.corner.includes('n')) top += dy
            else bottom += dy
            let width = Math.max(0.01, Math.abs(right - left))
            let height = Math.max(0.01, Math.abs(bottom - top))
            // Shift keeps the shape's original aspect ratio; the opposite
            // corner stays put so the box grows/shrinks from the handle.
            if (event.shiftKey && original.w > 0 && original.h > 0) {
              const ratio = original.w / original.h
              if (Math.abs(dx) * original.h >= Math.abs(dy) * original.w) height = width / ratio
              else width = height * ratio
              if (resize.corner.includes('w')) left = right - width
              else right = left + width
              if (resize.corner.includes('n')) top = bottom - height
              else bottom = top + height
            }
            setResizeEntry({
              ...original,
              x: Math.min(left, right),
              y: Math.min(top, bottom),
              w: width,
              h: height,
            })
          }
          return
        }
        if (shapeDraftRef.current !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          inkGestures.move(event, point)
          return
        }
        if (groupDrag !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          setGroupDrag(current => (current === null ? null : { ...current, dx: point[0] - current.start[0], dy: point[1] - current.start[1] }))
          return
        }
        if (marquee !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          setMarquee(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        if (drag !== null) {
          const point = annotPoint(event)
          if (point === null) return
          event.preventDefault()
          setDrag(current => (current === null ? null : { ...current, dx: point[0] - current.start[0], dy: point[1] - current.start[1] }))
          return
        }
        if (strokeDraft.current === null) return
        const point = annotPoint(event)
        if (point === null) return
        inkGestures.move(event, point)
      }
      // Box gestures are rounded to one update per animation frame: pointermove
      // can fire several times per frame, and every update re-renders the whole
      // reader. The last pointer position in the frame wins; the pen and eraser
      // still get every sample.
      const moveFrame = useRef(0)
      const pendingMove = useRef(null)
      const cancelPendingMove = () => {
        if (moveFrame.current !== 0) {
          window.cancelAnimationFrame(moveFrame.current)
          moveFrame.current = 0
        }
        pendingMove.current = null
      }
      const annotMove = event => {
        const boxGesture = resize !== null || drag !== null || groupDrag !== null
          || marquee !== null || textDraft !== null || shapeDraftRef.current !== null
          || snipDraftRef.current !== null
        if (!boxGesture || typeof window.requestAnimationFrame !== 'function') {
          annotMoveNow(event)
          return
        }
        event.preventDefault()
        pendingMove.current = event
        if (moveFrame.current !== 0) return
        moveFrame.current = window.requestAnimationFrame(() => {
          moveFrame.current = 0
          const pending = pendingMove.current
          pendingMove.current = null
          if (pending !== null) annotMoveNow(pending)
        })
      }
      /**
       * Crop one finished region drag, write it to the shared snip clipboard
       * and leave the hand tool armed. A click/short drag returns before this
       * call; a page/document/tool change or a second drag bumps the token and
       * discards the stale result.
       * @param {{ page: number, doc: object, bookId: string, code: string, readerPage: number, x0: number, y0: number, x1: number, y1: number }} draft - the finished drag.
       * @returns {Promise<void>} completion.
       */
      const finishSnip = async draft => {
        const rect = snipRectOf(draft.x0, draft.y0, draft.x1, draft.y1)
        if (rect === null) return
        snipTokenRef.current += 1
        const token = snipTokenRef.current
        try {
          const snip = await cropPdfSnip(draft.doc, draft.page, rect)
          if (token !== snipTokenRef.current) return
          if (draft.doc !== stageDocRef.current || draft.readerPage !== readerPageRef.current) return
          setSnipClip({ ...snip, page: draft.page, book: draft.bookId, code: draft.code })
          notifyBlank(format('snipCopied'))
          setAnnotTool(current => (current === 'snip' ? 'hand' : current))
        } catch (error) {
          if (token !== snipTokenRef.current) return
          if (draft.doc !== stageDocRef.current || draft.readerPage !== readerPageRef.current) return
          const reason = error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== ''
            ? error.message
            : (error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : String(error))
          notifyBlank(format('snipCopyFailed', { reason }))
        }
      }
      const annotUp = event => {
        if (!gesturingRef.current) return
        gesturingRef.current = false
        cancelPendingMove()
        gestureRect.current = null
        drawingRef.current = false
        inkGestures.up()
        if (snipDraftRef.current !== null) {
          const draft = snipDraftRef.current
          snipDraftRef.current = null
          snipLayerRef.current = null
          setSnipDraft(null)
          // A cancelled pointer is not a copy request.
          if (event !== null && event !== undefined && event.type === 'pointercancel') return
          void finishSnip(draft)
          return
        }
        if (textDraft !== null) {
          const draft = textDraft
          setTextDraft(null)
          const x = Math.min(draft.x0, draft.x1)
          const y = Math.min(draft.y0, draft.y1)
          const w = Math.abs(draft.x1 - draft.x0)
          const h = Math.abs(draft.y1 - draft.y0)
          const hit = textHitRef.current
          textHitRef.current = -1
          if (w > 0.012 && h > 0.012) openNote([x, y], draft.side, { x, y, w, h })
          else if (hit >= 0 && strokesRef.current[hit] !== undefined) setSelection({ index: hit, kind: 'text' })
          return
        }
        if (resizeEntry !== null && resize !== null) {
          savePageAnnots(strokesRef.current.map((entry, index) => (index === resize.index ? resizeEntry : entry)))
          setResize(null)
          setResizeEntry(null)
          return
        }
        if (groupDrag !== null) {
          const moved = groupDrag
          setGroupDrag(null)
          if (Math.hypot(moved.dx, moved.dy) > 0.003) {
            const set = new Set(moved.indices)
            savePageAnnots(strokesRef.current.map((entry, index) => (
              set.has(index) ? translateEntry(entry, moved.dx, moved.dy) : entry
            )))
          }
          return
        }
        if (marquee !== null) {
          const box = {
            x: Math.min(marquee.x0, marquee.x1),
            y: Math.min(marquee.y0, marquee.y1),
            w: Math.abs(marquee.x1 - marquee.x0),
            h: Math.abs(marquee.y1 - marquee.y0),
          }
          setMarquee(null)
          if (box.w > 0.005 || box.h > 0.005) {
            const hits = []
            strokesRef.current.forEach((entry, index) => {
              if (boxesIntersect(box, entryBounds(entry))) hits.push(index)
            })
            if (hits.length === 1) {
              const entry = strokesRef.current[hits[0]]
              setGroupSelection([])
              setSelection({ index: hits[0], kind: entry.kind === 'text' ? 'text' : entry.kind === 'shape' ? 'shape' : 'stroke' })
            } else if (hits.length > 1) {
              setSelection(null)
              setGroupSelection(hits)
            } else {
              setGroupSelection([])
            }
          }
          return
        }
        if (drag !== null) {
          const moved = drag
          setDrag(null)
          if (Math.hypot(moved.dx, moved.dy) > 0.003) {
            savePageAnnots(strokesRef.current.map((entry, index) => (
              index === moved.index ? translateEntry(entry, moved.dx, moved.dy) : entry
            )))
          }
          return
        }
      }
      // A gesture now ends on the release itself, not on pointerleave: setting
      // pointer capture retargets the pointer, and the browser would otherwise
      // fire pointerleave on the layer that was left behind and cancel the drag
      // the moment it started. The window listener also catches releases that
      // happen outside the reader.
      const annotUpRef = useRef(null)
      useEffect(() => { annotUpRef.current = annotUp })
      useEffect(() => {
        const end = event => {
          if (annotUpRef.current !== null) annotUpRef.current(event)
        }
        // Window-level pointermove fallback for region copy: a captured move
        // already reaches the capture layer and is skipped here; if capture is
        // lost/unavailable, a drag across the rail still updates the region.
        const onSnipMove = event => {
          const draft = snipDraftRef.current
          if (draft === null) return
          if (draft.pointerId !== undefined && event.pointerId !== draft.pointerId) return
          const layer = snipLayerRef.current
          if (layer !== null && layer !== undefined
            && (event.target === layer || (typeof layer.contains === 'function' && layer.contains(event.target)))) return
          annotMoveNow(event)
        }
        window.addEventListener('pointermove', onSnipMove)
        window.addEventListener('pointerup', end)
        window.addEventListener('pointercancel', end)
        return () => {
          window.removeEventListener('pointermove', onSnipMove)
          window.removeEventListener('pointerup', end)
          window.removeEventListener('pointercancel', end)
        }
      }, [])

      // Restore masks/notes from the sidecar written by "export chapter": the
      // file lives in the chapter artifacts, so another machine (or a fresh
      // browser profile) can pick the annotations back up.
      const importAnnots = async () => {
        updateNote(format('importingAnnots'))
        try {
          const payload = await request('POST', 'import-annots', {
            book: reader.bookId,
            code: reader.code,
          })
          const list = Array.isArray(payload.pages) ? payload.pages : []
          let count = 0
          for (const item of list) {
            const page = Number(item.page)
            if (!Number.isFinite(page)) continue
            const pageMasks = Array.isArray(item.masks) ? item.masks : []
            const pageAnnots = Array.isArray(item.annots) ? item.annots : []
            try {
              window.localStorage.setItem(inkStore.storageKey('masks', page), JSON.stringify(pageMasks))
              window.localStorage.setItem(inkStore.storageKey('annots', page), JSON.stringify(pageAnnots))
            } catch {
              continue
            }
            if (page === reader.page) {
              masksRef.current = pageMasks
              strokesRef.current = pageAnnots
              setMasks(pageMasks)
              setStrokes(pageAnnots)
            }
            count += 1
          }
          updateNote(format('importAnnotsDone', { n: count }))
          setRetryAction(null)
          setDocRev(value => value + 1)
          // Every page was written straight to storage, so the editor's own save
          // helpers never ran: announce once for the whole import.
          seenAnnotRev.current = bumpAnnotRev(reader.bookId, reader.code, 'reader')
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? String(error.message) : String(error)
          updateNote(`${format('importAnnotsFailed')}：${message}`, true)
          setRetryAction(() => importAnnots)
        }
      }

      // Whole chapter: pages without masks or notes stay the plain original; the
      // sidecar JSON keeps the normalized data next to the PDF.
      const exportChapter = async () => {
        if (props.canExport !== true) {
          if (typeof props.onEnvRequired === 'function') props.onEnvRequired('export')
          return
        }
        updateNote(format('exportingChapter'))
        try {
          const total = reader.count > 0 ? reader.count : 1
          const pages = []
          for (let page = 1; page <= total; page += 1) {
            const pageMasks = inkStore.readList('masks', page)
            const pageAnnots = inkStore.readList('annots', page)
            const hasMasks = pageMasks.length > 0
            const hasAnnots = pageAnnots.length > 0
            if (hasMasks || hasAnnots) pages.push({ page, masks: pageMasks, annots: pageAnnots })
          }
          const started = await request('POST', 'export-chapter', {
            book: reader.bookId,
            code: reader.code,
            pages,
          })
          setExportJob(started.jobId)
          let finished = false
          for (;;) {
            await new Promise(resolve => setTimeout(resolve, 700))
            const state = await request('GET', `export-status?job=${encodeURIComponent(started.jobId)}`)
            if (state.status === 'done') {
              updateNote(`${format('exportDone')}：${started.pdf}（${format('exportAnnotatedPages', { n: started.pages })}，附 ${started.json}）`)
              setRetryAction(null)
              if (typeof props.onExported === 'function') props.onExported()
              finished = true
              break
            }
            if (state.status === 'cancelled') {
              updateNote(format('exportCancelled'))
              finished = true
              break
            }
            if (state.status === 'error') throw new Error(state.error === '' || state.error === undefined ? '导出失败' : state.error)
            const percent = state.total > 0 ? Math.round((state.done / state.total) * 100) : 0
            updateNote(`${format('exportingChapter')} ${percent}%`)
          }
          setExportJob('')
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? String(error.message) : String(error)
          setExportJob('')
          updateNote(`${format('exportFailed')}：${message}`, true)
          setRetryAction(() => exportChapter)
        }
      }

      // Compose the current page on the Host: original page, the revealed parts
      // of the overlay PDF, and the annotations. Saved into the chapter's
      // produced files so it can be opened from the shelf like any artifact.
      const exportPage = async () => {
        if (props.canExport !== true) {
          if (typeof props.onEnvRequired === 'function') props.onEnvRequired('export')
          return
        }
        updateNote(format('exporting'))
        try {
          const payload = await request('POST', 'export-page', {
            book: reader.bookId,
            code: reader.code,
            page: reader.page,
            masks,
            annots: strokes,
          })
          updateNote(`${format('exportDone')}：${payload.pdf}`)
          setRetryAction(null)
          // The new PDF lands in the chapter's artifact list; refresh it so the
          // file shows up as soon as the reader closes instead of on reopen.
          if (typeof props.onExported === 'function') props.onExported()
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? String(error.message) : String(error)
          updateNote(`${format('exportFailed')}：${message}`, true)
          setRetryAction(() => exportPage)
        }
      }

      // A chapter translation runs on the Host; reopening the reader resumes
      // watching it instead of losing the progress. The facts it learns belong to
      // the chapter that started the job, even if the reader has moved on or is
      // gone: only this chapter's UI reacts to them.
      useEffect(() => {
        let cancelled = false
        const bookId = reader.bookId
        const code = reader.code
        const key = chapterKey(bookId, code)
        const jobId = readStoredJob(bookId, code)
        if (jobId === '') return undefined
        const mine = () => chapterRef.current === key
        const owns = () => ownsStoredJob(bookId, code, jobId)
        if (deskStatus.job === '') deskStatus.job = jobId
        writeTranslationFacts(bookId, code, { translating: true })
        const tick = async () => {
          try {
            const state = await request('GET', `translate-status?job=${encodeURIComponent(jobId)}`)
            const owned = owns()
            if (state.status === 'done') {
              if (owned) forgetStoredJob(bookId, code, jobId)
              writeTranslationFacts(bookId, code, owned
                ? { translating: false, exists: true }
                : { exists: true })
              if (deskStatus.job === jobId) deskStatus.job = ''
              if (cancelled || !mine()) return
              setDeskStatus('done')
              setTimeout(() => setDeskStatus('idle'), 8000)
              rememberPartial(state)
              // The overlay is rebuilt from these pages next time it opens; keep
              // which ones are reflows so the reader can offer the paragraph
              // rebuild instead of showing a silently misaligned layer.
              writeOverlayReflow(bookId, code, Array.isArray(state.overlayReflowPages) ? state.overlayReflowPages : [])
              setDocRev(value => value + 1)
              updateNote(doneNote(state))
              return
            }
            if (state.status === 'error') {
              if (!owned) return
              forgetStoredJob(bookId, code, jobId)
              writeTranslationFacts(bookId, code, { translating: false })
              // A finished job may still have left an older usable artifact:
              // ask the file once so the entries can recover.
              void refreshTranslationFacts(bookId, code)
              if (deskStatus.job === jobId) deskStatus.job = ''
              if (cancelled || !mine()) return
              setDeskStatus('error')
              setTimeout(() => setDeskStatus('idle'), 8000)
              updateNote(`${format('translateFailed')}：${state.error}`, true)
              return
            }
            if (state.status !== 'running') throw new Error('翻译状态不可用')
            if (!owned) return
            if (cancelled || !mine()) return
            updateNote(`${format('translating')} ${state.done}/${state.total}`)
            setTimeout(() => { void tick() }, 2000)
          } catch {
            // The job file may be gone or the route failed. It cannot be verified,
            // so stop claiming it is running and stop resuming it (review W2).
            if (!owns()) return
            forgetStoredJob(bookId, code, jobId)
            writeTranslationFacts(bookId, code, { translating: false })
            // Recover the availability from the file itself (an older artifact
            // may still be usable) instead of leaving the entries locked.
            void refreshTranslationFacts(bookId, code)
            if (deskStatus.job === jobId) deskStatus.job = ''
            if (cancelled || !mine()) return
            setDeskStatus('error')
            setTimeout(() => setDeskStatus('idle'), 8000)
            updateNote(format('translateFailed'), true)
          }
        }
        void tick()
        return () => {
          cancelled = true
        }
      }, [reader.bookId, reader.code])

      const registerSlot = useCallback((page, node) => {
        if (node === null) slotRefs.current.delete(page)
        else slotRefs.current.set(page, node)
      }, [])

      // Scrolling to a page before the column knows every page height lands on
      // the wrong offset, so repeat once after the placeholders settle.
      const clearScrollJumpTimers = useCallback(() => {
        for (const timer of scrollJumpTimers.current) window.clearTimeout(timer)
        scrollJumpTimers.current = []
      }, [])
      const takeOverContinuousScroll = useCallback(() => {
        clearScrollJumpTimers()
        // The user's own gesture ends both suppression windows. Otherwise an
        // early wheel is either pulled back by a pending jump retry or its
        // scroll report is dropped without another event to report it.
        jumpingUntil.current = 0
        switchingMode.current = false
        if (zoomGestureRef.current !== null && zoomGestureRef.current.active()) zoomGestureRef.current.cancel()
      }, [clearScrollJumpTimers])
      const scrollToPage = useCallback(page => {
        clearScrollJumpTimers()
        const jump = () => {
          const stage = props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current
          const node = slotRefs.current.get(page)
          if (stage === null || stage === undefined || node === null || node === undefined) return
          // A delayed retry from the view we already left must not scroll the
          // single page back out of view.
          if (stage.getAttribute('data-mode') !== 'continuous') return
          // Scroll the stage itself. `scrollIntoView` also scrolls an outer
          // ancestor while the stage is still measuring, which left the reader
          // on a blank area after a mode switch.
          const top = node.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop
          markProgrammaticScroll(stage)
          stage.scrollTop = Math.max(0, top)
        }
        jump()
        for (const delay of [80, 240, 600, 1000]) {
          scrollJumpTimers.current.push(window.setTimeout(jump, delay))
        }
      }, [props.stageRef, clearScrollJumpTimers])
      useEffect(() => () => { clearScrollJumpTimers() }, [clearScrollJumpTimers])

      // A jump scrolls the column programmatically. The pages it crosses in
      // between must not report themselves as "where the reader is", or the
      // preview would drag the reader back to the page it just left.
      useEffect(() => {
        jumpingUntil.current = Date.now() + 700
      }, [reader.jump])

      // Explicit page changes (buttons, the page box, restore) scroll the
      // continuous column; pages reported by scrolling itself do not, so this
      // deliberately ignores `reader.page` unless a jump asked for it.
      useEffect(() => {
        if (reader.mode !== 'continuous' || reader.phase !== 'ready') return
        scrollToPage(reader.page)
        // `reader.page` is intentionally read but not watched: pages reported by
        // scrolling itself must not scroll the column again.
      }, [reader.jump, reader.mode, reader.phase, scrollToPage])

      // Switching back to a single page starts that page at the top of the stage.
      useEffect(() => {
        if (reader.mode !== 'single') return undefined
        const reset = () => {
          const stage = props.stageRef.current
          if (stage !== null) {
            markProgrammaticScroll(stage)
            stage.scrollTop = 0
            stage.scrollLeft = 0
          }
        }
        reset()
        const timer = window.setTimeout(reset, 80)
        return () => window.clearTimeout(timer)
      }, [reader.mode, props.stageRef])
      // Entering continuous mode keeps the page you were reading instead of
      // starting at the top of the chapter. Only a real single->continuous
      // switch scrolls: a remount while already in continuous mode must not
      // yank the reader back to the page start.
      const previousMode = useRef(reader.mode)
      useEffect(() => {
        switchingMode.current = true
        // A report queued by the view we are leaving must not rename the page
        // after the switch.
        if (visibleTimer.current !== null) {
          clearTimeout(visibleTimer.current)
          visibleTimer.current = null
        }
        const timer = setTimeout(() => { switchingMode.current = false }, 600)
        const from = previousMode.current
        previousMode.current = reader.mode
        fitResizeAnchor.current = null
        zoomAnchor.current = null
        zoomGhosts.current = []
        if (reader.mode === 'continuous' && from !== 'continuous') {
          scrollToPage(reader.page)
        }
        return () => {
          switchingMode.current = false
          clearTimeout(timer)
        }
      }, [reader.mode])
      // Zooming changes every page's pixel height, so keep the exact point being
      // read under the viewport's top edge instead of whatever scrollTop lands
      // on after the heights change. A layout effect restores it before the
      // browser paints, so the reflow never shows as a one-frame jump/flash.
      const lastScale = useRef(reader.scale)
      useLayoutEffect(() => {
        const changed = lastScale.current !== reader.scale
        lastScale.current = reader.scale
        if (!changed || reader.phase !== 'ready') return
        const stageOf = () => (props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current)
        const stage = stageOf()
        if (stage === null || stage === undefined) return
        const continuous = reader.mode === 'continuous'
        const stable = () => stageOf() === stage && stage.isConnected !== false
        const jumpTo = anchor => {
          if (!stable()) return false
          if (continuous && typeof stage.getAttribute === 'function' && stage.getAttribute('data-mode') !== 'continuous') return false
          return restoreViewportAnchor(stage, anchor)
        }
        // Fit-width resize / explicit Fit: keep the point across both the null
        // and numeric scale commits instead of falling back to the page top.
        const fitResize = fitResizeAnchor.current
        if (fitResize !== null && fitResize !== undefined && fitResize.mode !== undefined && fitResize.mode !== reader.mode) {
          fitResizeAnchor.current = null
        }
        if (fitResize !== null && fitResize !== undefined
          && (fitResize.mode === undefined || fitResize.mode === reader.mode)) {
          jumpingUntil.current = Date.now() + 1100
          const fitAnchor = fitResize.anchor
          if (fitAnchor === null || fitAnchor === undefined) {
            // A width-preview with no point under the edge (page seam/top gap)
            // keeps the current scrollTop across both commits; an explicit Fit
            // falls back to the page top.
            if (fitResize.page === undefined) {
              if (reader.scale !== null) fitResizeAnchor.current = null
              return
            }
            fitResizeAnchor.current = null
            if (continuous && reader.scale !== null) scrollToPage(Number(fitResize.page))
            return
          }
          zoomAnchor.current = null
          zoomGhosts.current = []
          clearScrollJumpTimers()
          const placed = jumpTo(fitAnchor)
          if (!placed) {
            fitResizeAnchor.current = null
            if (continuous && Number.isFinite(Number(fitResize.page))) scrollToPage(Number(fitResize.page))
            return
          }
          if (continuous) {
            for (const delay of [80, 240, 600, 1000]) scrollJumpTimers.current.push(window.setTimeout(() => { jumpTo(fitAnchor) }, delay))
          } else if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => { jumpTo(fitAnchor) })
          }
          if (reader.scale !== null) fitResizeAnchor.current = null
          return
        }
        // Wheel/button/keyboard zoom settle: the anchor captured at the start of
        // the gesture survives the commit and any late page-height retries.
        const zoom = zoomAnchor.current
        if (zoom !== null && zoom !== undefined && (zoom.mode === undefined || zoom.mode === reader.mode)) {
          jumpingUntil.current = Date.now() + 1100
          const anchor = zoom.anchor
          const page = Number(zoom.page)
          zoomGhosts.current = []
          if (anchor !== null && anchor !== undefined) {
            clearScrollJumpTimers()
            const placed = jumpTo(anchor)
            if (placed) {
              if (continuous) {
                for (const delay of [80, 240, 600, 1000]) scrollJumpTimers.current.push(window.setTimeout(() => { jumpTo(anchor) }, delay))
              }
              if (reader.scale !== null) zoomAnchor.current = null
              return
            }
          }
          zoomAnchor.current = null
          if (continuous && Number.isFinite(page) && page > 0) {
            scrollToPage(page)
            return
          }
          return
        }
        zoomAnchor.current = null
        if (!continuous) return
        jumpingUntil.current = Date.now() + 1100
        scrollToPage(reader.page)
      }, [reader.mode, reader.scale, reader.phase, scrollToPage, clearScrollJumpTimers, props.stageRef])
      // Scroll mode: the page indicator follows the page the viewport's top
      // edge is in, not the page whose top happens to be nearest to it. With a
      // page taller than the viewport the old "nearest top" rule turned the
      // page over while the reader was still looking at the middle of the old
      // one, so the number (and the question layer that follows it) moved
      // before the previous page had scrolled out.
      // `phase` must be a dependency: the stage only exists after loading, so
      // a chapter that opens straight into a remembered continuous mode keeps
      // the same mode and page while loading -> ready and must still re-run
      // this effect to attach its scroll listener to the newly mounted stage.
      useEffect(() => {
        if (reader.mode !== 'continuous') return undefined
        const stage = props.stageRef.current
        if (stage === null || stage === undefined) return undefined
        let timer = null
        const readVisible = () => {
          timer = null
          // A jump scrolls the column programmatically; pages it crosses on
          // the way must not be published as "where the reader is". A report
          // that arrives while such a guard is active is deferred, never lost:
          // the user may have scrolled during the guard and stopped there.
          if (switchingMode.current || Date.now() < jumpingUntil.current) {
            timer = window.setTimeout(readVisible, 80)
            return
          }
            const edge = stage.getBoundingClientRect().top + 24
            let best = null
            let first = null
            // Slots are registered in page order, so the scan can stop at the
            // first slot below the viewport's top edge. The old code measured
            // every mounted slot (up to 25) on each settle even though only the
            // ones above the edge can matter.
            const entries = [...slotRefs.current.entries()].sort((left, right) => left[0] - right[0])
            for (const [page, node] of entries) {
              if (node === null || node === undefined) continue
              if (first === null) first = page
              if (node.getBoundingClientRect().top <= edge) best = best === null ? page : Math.max(best, page)
              else break
            }
            // A drag far past the mounted window leaves no slot above the edge;
            // fall back to the topmost mounted page so the window can follow.
            const chosen = best === null ? first : best
            if (chosen !== null && chosen !== reader.page) props.onVisible(chosen)
        }
        const onScroll = () => {
          if (timer !== null) clearTimeout(timer)
          timer = window.setTimeout(readVisible, 180)
        }
        stage.addEventListener('scroll', onScroll, { passive: true })
        stage.addEventListener('wheel', takeOverContinuousScroll, { passive: true })
        stage.addEventListener('touchstart', takeOverContinuousScroll, { passive: true })
        stage.addEventListener('pointerdown', takeOverContinuousScroll, { passive: true })
        return () => {
          stage.removeEventListener('scroll', onScroll)
          stage.removeEventListener('wheel', takeOverContinuousScroll)
          stage.removeEventListener('touchstart', takeOverContinuousScroll)
          stage.removeEventListener('pointerdown', takeOverContinuousScroll)
          if (timer !== null) clearTimeout(timer)
        }
      }, [reader.mode, reader.page, reader.phase, props.stageRef, takeOverContinuousScroll])

      const commitPage = () => {
        const value = Number.parseInt(pageText, 10)
        if (!Number.isFinite(value)) {
          setPageText(String(reader.page))
          return
        }
        props.onPage(value)
      }
      /**
       * Explain why translation cannot start: a missing image-capable model is a
       * different fix from a missing Python/TeX toolchain.
       * @returns {void}
       */
      const askTranslate = () => {
        if (typeof props.onEnvRequired !== 'function') return
        const model = props.translateModel
        props.onEnvRequired(model === null || model === undefined || model.images !== true ? 'translate-model' : 'translate')
      }
      const runTranslate = async (resume = false) => {
        if (props.canTranslate !== true) {
          askTranslate()
          return
        }
        if (translating || reader.phase !== 'ready') return
        const bookId = reader.bookId
        const code = reader.code
        const key = chapterKey(bookId, code)
        const mine = () => chapterRef.current === key
        let jobId = ''
        const owns = () => (jobId === '' ? true : ownsStoredJob(bookId, code, jobId))
        writeTranslationFacts(bookId, code, { translating: true })
        setDeskStatus('busy')
        updateNote(format(resume ? 'translatingResume' : 'translating'))
        try {
          const started = await request('POST', 'translate-chapter', {
            book: bookId,
            code,
            target: translateTarget,
            resume,
            ai: readAiChoice('translate'),
          })
          if (started === null || typeof started.jobId !== 'string') throw new Error('翻译任务没有启动')
          jobId = started.jobId
          jobRef.current = jobId
          deskStatus.job = jobId
          try {
            window.localStorage.setItem(translationJobKey(bookId, code), jobId)
          } catch {
            // storage unavailable
          }
          for (;;) {
            await new Promise(resolve => setTimeout(resolve, 2000))
            const state = await request('GET', `translate-status?job=${encodeURIComponent(jobId)}`)
            const owned = owns()
            if (state.status === 'done') {
              if (owned) forgetStoredJob(bookId, code, jobId)
              // The artifact now exists for the chapter that started the job.
              writeTranslationFacts(bookId, code, owned
                ? { translating: false, exists: true }
                : { exists: true })
              if (!owned || !mine()) break
              rememberPartial(state)
              writeOverlayReflow(bookId, code, Array.isArray(state.overlayReflowPages) ? state.overlayReflowPages : [])
              setDocRev(value => value + 1)
              updateNote(doneNote(state))
              // One click for the whole chapter: open what the user would open
              // next anyway (they can turn it off in Settings → Data).
              if (readPrefBool(TRANSLATE_AUTO_OVERLAY, true) && !overlay && !cover) {
                if (reader.mode !== 'single') props.onMode('single')
                setTranslatedDoc(null)
                setTimeout(bumpViewer, 80)
                setOverlay(true)
              }
              break
            }
            if (state.status === 'error') throw new Error(state.error === '' ? '翻译失败' : state.error)
            if (state.status !== 'running') throw new Error('翻译状态不可用')
            // Still watch the job after the reader moved to another chapter, but
            // never write its progress onto that chapter's note.
            if (!owned || !mine()) continue
            updateNote(`${format('translating')} ${state.done}/${state.total}`)
          }
        } catch (error) {
          const message = error !== null && error !== undefined && error.message ? String(error.message) : String(error)
          // A status this build cannot read is not a running job: clear the key
          // that would resume it, and let the entries recover (review W2). A
          // newer job for the same chapter keeps its own key and state.
          if (owns()) {
            forgetStoredJob(bookId, code, jobId)
            writeTranslationFacts(bookId, code, { translating: false })
            // An older artifact may still be usable; ask the file once.
            void refreshTranslationFacts(bookId, code)
            if (mine()) {
              setDeskStatus('error')
              setTimeout(() => setDeskStatus('idle'), 8000)
              updateNote(`${format('translateFailed')}：${message}`, true)
            }
          }
        } finally {
          if (jobId !== '' && jobRef.current === jobId) jobRef.current = ''
          if (jobId !== '' && deskStatus.job === jobId) deskStatus.job = ''
          if (owns()) writeTranslationFacts(bookId, code, { translating: false })
        }
      }
      // One writer for the reader's own translation views: the box reveal
      // ("框选") and the whole-page cover. Bilingual is not one of them any more
      // (P1.4): it hands the chapter to the split preset and leaves the reader.
      // Only this function changes the two views, so they never overlap.
      const setTranslationMode = mode => {
        if (reader.variant === 'translated') return
        if (mode !== 'off' && !hasTranslation) {
          if (props.canTranslate !== true) {
            askTranslate()
            return
          }
          if (typeof window !== 'undefined' && typeof window.confirm === 'function'
            && window.confirm(format('dualNeedsTranslation'))) {
            void runTranslate()
          }
          return
        }
        if (mode === 'dual') {
          // Bilingual is the split preset (P1.4): the reader hands the chapter
          // over to the two-pane workspace (left original, right translated)
          // instead of drawing a second column inside itself. The dropdown keeps
          // the "双语对照" value as the one entry to that preset.
          writeTranslateMode('dual')
          if (typeof props.onBilingual === 'function') props.onBilingual()
          return
        }
        if (mode === 'box' && reader.mode !== 'single') props.onMode('single')
        // The pick is remembered (P1) for both entries to reopen with. Picking
        // the current view again is "off", which is not a view: it writes
        // nothing, so the last real pick survives.
        if (mode === 'box') writeTranslateMode('crop')
        else if (mode === 'cover') writeTranslateMode('overlay')
        setOverlay(mode === 'box')
        setCover(mode === 'cover')
        // The mask tool draws through the box view; with that view closed it has
        // nothing to draw on, and the rail next to it is greyed by the same gate.
        if (mode !== 'box') setAnnotTool(value => (value === 'mask' ? '' : value))
        // Each view loads its own second document (overlay layer vs whole-page
        // translation): drop the held one and let the loader fetch the right file.
        setTranslatedDoc(null)
        setTimeout(bumpViewer, 80)
      }
      const label = reader.name === '' ? `${reader.fileName}.pdf` : reader.name
      const ready = reader.phase === 'ready'
      // The page this document can paint. The chapter's page stays the source of
      // truth; a translated file with a different page count only clamps here.
      const visiblePage = reader.count > 0 ? Math.min(reader.page, reader.count) : reader.page
      // The cover paints the translated page at the same page number. Its own
      // page count only clamps what can be drawn; reader.page stays the chapter's
      // page, so switching back to the original restores the same position.
      const coverCount = cover && translatedDoc !== null ? (translatedDoc.numPages || 0) : 0
      const coverPage = coverCount > 0 ? Math.min(reader.page, coverCount) : reader.page
      // What the stage paints: the original document, or the translated page on
      // top of it in cover mode.
      const stageDoc = cover && translatedDoc !== null ? translatedDoc : props.doc
      const stagePage = cover ? coverPage : visiblePage
      const stageCount = cover ? coverCount : reader.count
      stageDocRef.current = stageDoc
      // The snip tool crops the page the stage is actually painting; it is
      // disabled until that document (and the reader phase) is ready.
      const snipReady = stageDoc !== null && stageDoc !== undefined && reader.phase === 'ready'
      // A region drag and its async crop belong to one page/document/tool; any
      // change (or unmount) invalidates both the draft and the in-flight crop.
      useEffect(() => {
        snipTokenRef.current += 1
        snipDraftRef.current = null
        snipLayerRef.current = null
        setSnipDraft(null)
        return () => { snipTokenRef.current += 1 }
      }, [reader.page, reader.bookId, reader.code, reader.name, reader.variant, reader.mode, stageDoc, stagePage, annotTool, docRev])
      // Escape cancels an in-flight region drag silently: the pointerup that
      // follows finds no draft and therefore no crop.
      useEffect(() => {
        if (snipDraft === null) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          snipDraftRef.current = null
          snipLayerRef.current = null
          setSnipDraft(null)
          snipTokenRef.current += 1
          drawingRef.current = false
          gesturingRef.current = false
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [snipDraft !== null])
      // "Fit the width" keeps the exact point under the top edge: stretch the
      // already-painted pages to the fitted scale before the state commit so no
      // blank band appears while the new raster arrives, then let the scale
      // effect pin the anchor across the null→numeric fit commits.
      const fitExact = useCallback(() => {
        const stage = props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current
        if (stage === null || stage === undefined || reader.phase !== 'ready') return
        if (zoomGestureRef.current !== null && zoomGestureRef.current.active()) zoomGestureRef.current.cancel()
        const key = viewKeyRef.current
        const current = Number(reader.scale)
        const anchor = captureViewportAnchor(stage, { mode: reader.mode, page: reader.page })
        fitResizePreview({ anchor, page: anchor === null ? reader.page : anchor.page })
        const run = baseWidth => {
          if (viewKeyRef.current !== key || props.stageRef.current !== stage || stage.isConnected === false) {
            fitResizeAnchor.current = null
            return
          }
          const fitScale = props.fitScale
          const target = typeof fitScale === 'function' && baseWidth > 0 ? Number(fitScale(baseWidth)) : NaN
          if (Number.isFinite(target) && target > 0 && Number.isFinite(current) && current > 0
            && Math.abs(target - current) > 0.001 && Number(zoomShownScale.current) === current) {
            applyScalePreview(stage, current, target, anchor)
          }
          const onFit = props.onFit
          if (typeof onFit === 'function') onFit()
          // Fit while already at fit (scale still null) commits no scale
          // change, so the layout effect never consumes this anchor; drop it
          // rather than letting a later pad/zoom reuse a stale point.
          if (!(Number.isFinite(current) && current > 0)) fitResizeAnchor.current = null
        }
        const doc = stageDoc
        if (doc !== null && doc !== undefined && typeof doc.getPage === 'function') {
          void doc.getPage(1).then(page => {
            let width = 0
            try { width = Number(page.getViewport({ scale: 1 }).width) || 0 } catch { width = 0 }
            run(width)
          }).catch(() => { run(0) })
        } else {
          run(0)
        }
      }, [props.stageRef, props.fitScale, props.onFit, reader.phase, reader.scale, reader.mode, reader.page, stageDoc, fitResizePreview])
      // The one translation dropdown: its current value and the re-pick toggle-off.
      const translationMode = cover ? 'cover' : overlay ? 'box' : ''
      const chooseTranslation = mode => setTranslationMode(translationMode === mode ? 'off' : mode)
      // Cover cannot leave the translated file's last page: the chapter may have
      // more pages than the translation (whole-page reflow).
      const nextPage = () => {
        if (cover && coverCount > 0 && reader.page >= coverCount) return
        props.onNext()
      }
      const sub = [reader.bookTitle, `${reader.code} ${reader.title}`].filter(item => typeof item === 'string' && item !== '').join(' · ')
      // 2026-12-16: the bar names the focused tab, not the PDF behind it. The
      // dialog's own label stays the document being shown behind the stage.
      const pageTitle = typeof props.pageTitle === 'string' && props.pageTitle !== '' ? props.pageTitle : label
      const pageSubtitle = typeof props.pageSubtitle === 'string' ? props.pageSubtitle : sub
      const modeOf = mode => reader.mode === mode
      // The block button is a toggle: pressed while the page still holds exactly
      // the boxes it made, plain when the user has moved or added their own.
      const autoBoxed = autoBoxes !== null && sameMasks(masks, autoBoxes)
      // Question marks share one chapter-wide stack, and the last kind of edit
      // picks the stack: a deleted mark comes back from the question stack, a
      // stroke from ink.
      const editKey = chapterKey(reader.bookId, reader.code)
      const [, bumpQuestionEdits] = useState(0)
      const questionUndoCount = questionUndoDepth(editKey)
      const questionRedoCount = questionRedoDepth(editKey)
      const questionKindActive = chapterDocument
        && (annotTool === 'question' || (chapterEditKind.get(editKey) ?? 'ink') === 'question')
      const undoAvailable = questionKindActive ? questionUndoCount : historyCounts.undo
      const redoAvailable = questionKindActive ? questionRedoCount : historyCounts.redo
      const undoEither = () => {
        if (questionKindActive && questionUndoCount > 0) {
          const snapshot = undoQuestionEdit(editKey, { questions: questionsRef.current, next: questionsNext.current })
          if (snapshot !== null) {
            commitQuestions(snapshot.questions, snapshot.next, false)
            return
          }
        }
        undoPage()
      }
      const redoEither = () => {
        if (questionKindActive && questionRedoCount > 0) {
          const snapshot = redoQuestionEdit(editKey, { questions: questionsRef.current, next: questionsNext.current })
          if (snapshot !== null) {
            commitQuestions(snapshot.questions, snapshot.next, false)
            return
          }
        }
        redoPage()
      }
      // Standard editor shortcuts for annotation history. Inputs and the note
      // editor keep their native text undo.
      useEffect(() => {
        const onKeyDown = event => {
          if (!(event.ctrlKey === true || event.metaKey === true) || event.altKey === true) return
          const key = String(event.key).toLowerCase()
          if (key !== 'z' && key !== 'y') return
          const target = event.target
          if (target !== null && target !== undefined && typeof target.tagName === 'string'
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)) return
          if (noteEditRef.current !== null) return
          const redo = key === 'y' || (key === 'z' && event.shiftKey === true)
          if (redo ? redoAvailable === 0 : undoAvailable === 0) return
          event.preventDefault()
          event.stopPropagation()
          if (redo) redoEither()
          else undoEither()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [undoAvailable, redoAvailable])
      // Each mask paints the translated page into its own canvas, sized as a
      // whole page and shifted by -mask origin. The canvas has no width/height
      // style of its own, so the browser scales the bitmap to exactly the page
      // box: no aspect guess, no SVG clip path, no stretched text.
      // Freehand layer: SVG in page coordinates, above the masks. It only takes
      // pointer events while a tool is picked, so masks and the page stay usable.
      // One layer for the one page the reader shows. The draft still remembers
      // which layer opened it (`side`, always "main" since bilingual left the
      // reader in P1.4), so a note editor is only drawn by the layer that owns
      // the draft.
      // Notes are edited where they sit; the canvas captures pointers on a
      // stage-sized layer, so both entry points share this one double-click.
      const editNoteAt = (event, side) => {
        if (annotTool !== '' && annotTool !== 'text' && annotTool !== 'select') return
        const point = annotPoint(event)
        if (point === null) return
        const found = strokesRef.current.findIndex(entry => entry.kind === 'text' && annotHit(entry, point))
        if (found < 0) return
        event.preventDefault()
        event.stopPropagation()
        const entry = strokesRef.current[found]
        const bounds = noteBox(entry)
        noteSeq.current += 1
        noteText.current = String(entry.text ?? '')
        setSelection({ index: found, kind: 'text' })
        setNoteEdit({
          id: noteSeq.current,
          page: annotPage.current,
          side,
          index: found,
          x: bounds.x,
          y: bounds.y,
          w: bounds.w,
          h: bounds.h,
          text: noteText.current,
          color: entry.color ?? annotColor,
          fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : NOTE_SIZES[0],
          fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : 'normal',
          textAlign: typeof entry.textAlign === 'string' ? entry.textAlign : 'left',
          fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
          fontStyle: entry.fontStyle === 'italic' ? 'italic' : 'normal',
        })
      }

      // The adjustment panel is a right-click gesture: a plain press must stay a
      // press (select, move, edit), so a click on a text box never pops a panel
      // under the pointer. The panel floats over the reader, moves by its
      // header, and any press outside it leaves the adjustment.
      const openStylePanelAt = (event, index) => {
        const entry = strokesRef.current[index]
        if (entry === undefined || entry.kind !== 'text') return
        event.preventDefault()
        event.stopPropagation()
        setSelection({ index, kind: 'text' })
        const pane = props.paneRef === null || props.paneRef === undefined ? null : props.paneRef.current
        const box = pane === null ? null : pane.getBoundingClientRect()
        const width = 300
        const height = 280
        const left = box === null
          ? 220
          : Math.min(Math.max(8, event.clientX - box.left - 24), Math.max(8, box.width - width - 8))
        const top = box === null
          ? 120
          : Math.min(Math.max(8, event.clientY - box.top + 14), Math.max(8, box.height - height - 8))
        setStylePanel({ x: left, y: top })
      }
      const openStylePanelOnLayer = event => {
        event.preventDefault()
        if (annotTool !== '' && annotTool !== 'text' && annotTool !== 'select') return
        const point = annotPoint(event)
        if (point === null) return
        const found = strokesRef.current.findIndex(entry => entry.kind === 'text' && annotHit(entry, point))
        if (found >= 0) openStylePanelAt(event, found)
      }
      const beginStylePanelDrag = event => {
        if (stylePanel === null || event.button !== 0) return
        // The close button lives in the header too; a press on it must not drag.
        if (event.target !== null && event.target !== undefined && typeof event.target.closest === 'function'
          && event.target.closest('.md-selection-close') !== null) return
        event.preventDefault()
        stylePanelDrag.current = { from: [event.clientX, event.clientY], x: stylePanel.x, y: stylePanel.y }
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const moveStylePanel = event => {
        const drag = stylePanelDrag.current
        if (drag === null) return
        event.preventDefault()
        setStylePanel({
          x: drag.x + (event.clientX - drag.from[0]),
          y: drag.y + (event.clientY - drag.from[1]),
        })
      }
      const endStylePanelDrag = () => { stylePanelDrag.current = null }
      useEffect(() => {
        if (stylePanel === null) return undefined
        const onDown = event => {
          const node = stylePanelRef.current
          if (node !== null && node.contains(event.target)) return
          setStylePanel(null)
        }
        window.addEventListener('pointerdown', onDown)
        return () => window.removeEventListener('pointerdown', onDown)
      }, [stylePanel])
      // The panel belongs to one note on one page: turning the page or a remote
      // edit puts it away instead of letting it edit a mark it no longer shows.
      useEffect(() => { setStylePanel(null) }, [annotKey])

      const annotLayer = side => h('div', {
        className: 'md-annot',
        'data-tool': annotTool,
        // Both views share one annotation plane: a mark may live past the page
        // edge and stays visible, so the same notes show in single and
        // continuous. Six page widths and three page heights are the bounds.
        'data-extended': 'true',
        // In the single page a stage-sized capture layer (below) owns the
        // pointers while a mark tool is picked, because off-page marks need
        // coordinates outside the page box; otherwise this layer takes them.
        onPointerDown: event => annotDown(event, side),
        onPointerMove: annotMove,
        onPointerUp: annotUp,
        onDoubleClick: event => editNoteAt(event, side),
        onContextMenu: openStylePanelOnLayer,
      },
        h(InkMarks, {
          entries: strokes,
          roughness: props.roughness,
          hiddenNoteIndex: noteEdit === null ? -1 : noteEdit.index,
          drag,
          dragGroup: groupDrag === null ? null : { indices: groupDrag.indices, dx: groupDrag.dx, dy: groupDrag.dy },
          resize,
          resizeEntry,
          selection,
          noteTitle: annotTool === '' ? format('annotTextEditHint') : undefined,
          onNotePointerDown: annotTool === '' ? (index, event) => event.stopPropagation() : undefined,
          onNoteContextMenu: (index, event) => deleteNoteAt(index, event),
          onNoteDoubleClick: annotTool === ''
            ? (index, event, entry) => {
              event.preventDefault()
              event.stopPropagation()
              const bounds = noteBox(entry)
              noteSeq.current += 1
              noteText.current = String(entry.text ?? '')
              setNoteEdit({
                id: noteSeq.current,
                page: annotPage.current,
                side,
                index,
                x: bounds.x,
                y: bounds.y,
                w: bounds.w,
                h: bounds.h,
                text: noteText.current,
                color: entry.color ?? annotColor,
                fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : NOTE_SIZES[0],
                fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : 'normal',
                textAlign: typeof entry.textAlign === 'string' ? entry.textAlign : 'left',
                fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
                fontStyle: entry.fontStyle === 'italic' ? 'italic' : 'normal',
              })
            }
            : undefined,
          drafts: [
            textDraft === null
              ? null
              : h('rect', {
                key: 'text-draft',
                x: Math.min(textDraft.x0, textDraft.x1),
                y: Math.min(textDraft.y0, textDraft.y1),
                width: Math.abs(textDraft.x1 - textDraft.x0),
                height: Math.abs(textDraft.y1 - textDraft.y0),
                fill: 'none',
                style: { stroke: 'var(--annot-ui-ink, #2f6df6)' },
                strokeWidth: 1.5,
                strokeDasharray: '5 4',
                vectorEffect: 'non-scaling-stroke',
              }),
            shapeDraft === null
              ? null
              : h('g', { key: 'shape-draft', opacity: 0.8 },
                h(ShapeMark, {
                  entry: {
                    kind: 'shape',
                    ...shapeDraft,
                    x: Math.min(shapeDraft.x0, shapeDraft.x1),
                    y: Math.min(shapeDraft.y0, shapeDraft.y1),
                    w: Math.abs(shapeDraft.x1 - shapeDraft.x0),
                    h: Math.abs(shapeDraft.y1 - shapeDraft.y0),
                  },
                  roughness: props.roughness,
                })),
            draftStroke === null
              ? null
              : h('polyline', {
                key: 'draft-stroke',
                points: draftStroke.points.map(point => `${point[0]},${point[1]}`).join(' '),
                fill: 'none',
                stroke: paperInkColor(draftStroke.color ?? '#e0554a', inverted),
                strokeWidth: draftStroke.width ?? 2,
                opacity: draftStroke.opacity,
                vectorEffect: 'non-scaling-stroke',
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              }),
          ],
        }),
        (() => {
          if (marquee === null) return null
          const box = {
            x: Math.min(marquee.x0, marquee.x1),
            y: Math.min(marquee.y0, marquee.y1),
            w: Math.abs(marquee.x1 - marquee.x0),
            h: Math.abs(marquee.y1 - marquee.y0),
          }
          return h('div', {
            className: 'md-marquee',
            style: { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` },
          })
        })(),
        (() => {
          const indices = groupSelection.length > 0
            ? groupSelection
            : selection === null ? [] : [selection.index]
          if (indices.length === 0) return null
          const dx = groupDrag === null ? 0 : groupDrag.dx
          const dy = groupDrag === null ? 0 : groupDrag.dy
          return indices.map(index => {
            const entry = strokes[index]
            const shown = resizeEntry !== null && resize !== null && resize.index === index ? resizeEntry : entry
            if (shown !== undefined && shown.kind === 'text') return null
            const box = entryBounds(shown)
            if (box.w <= 0 && box.h <= 0) return null
            const angle = shown !== undefined && shown.kind === 'shape' ? shapeAngle(shown) : 0
            return h('div', {
              key: `selection-${index}`,
              className: 'md-selection-outline',
              style: {
                left: `${(box.x + dx) * 100}%`,
                top: `${(box.y + dy) * 100}%`,
                width: `${Math.max(box.w, 0.008) * 100}%`,
                height: `${Math.max(box.h, 0.008) * 100}%`,
                ...(angle === 0 ? {} : {
                  transform: `rotate(${(angle * 180) / Math.PI}deg)`,
                  transformOrigin: '50% 50%',
                }),
              },
            })
          })
        })(),
        selection !== null && selectedEntry !== undefined
          && (selectedEntry.kind === 'shape'
            || (selectedEntry.kind === 'text' && (annotTool === 'select' || annotTool === 'text')))
          ? (() => {
            const live = resizeEntry !== null && resize !== null && resize.index === selection.index ? resizeEntry : selectedEntry
            const box = live.kind === 'text' ? noteBox(live) : live
            const gripDrag = drag !== null && drag.index === selection.index ? drag : null
            const angle = live.kind === 'shape' ? shapeAngle(live) : 0
            const centre = shapeCenter(live)
            const placed = (x, y) => (angle === 0 ? [x, y] : shapeToDisplay(live, [x, y]))
            return h('div', { className: 'md-shape-handles' },
              selectedEntry.kind === 'text'
                ? h('span', {
                  key: 'note-grip',
                  className: 'md-note-grip',
                  title: format('annotMoveHint'),
                  'aria-hidden': true,
                  style: {
                    left: `${(box.x + box.w / 2 + (gripDrag === null ? 0 : gripDrag.dx)) * 100}%`,
                    top: `${(box.y + (gripDrag === null ? 0 : gripDrag.dy)) * 100}%`,
                  },
                  onPointerDown: event => {
                    event.preventDefault()
                    event.stopPropagation()
                    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
                    captureGestureRect()
                    drawingRef.current = true
                    gesturingRef.current = true
                    const annot = event.currentTarget.closest('.md-annot')?.getBoundingClientRect()
                    if (annot === undefined || annot === null) return
                    // Same drag state the select tool uses, so the move and its
                    // undo step land in exactly one place.
                    setDrag({
                      index: selection.index,
                      start: [
                        (event.clientX - annot.left) / annot.width,
                        (event.clientY - annot.top) / annot.height,
                      ],
                      dx: 0,
                      dy: 0,
                    })
                  },
                }, annotIcon('M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3'))
                : null,
              selectedEntry.kind === 'shape' && selectedEntry.shape !== 'line' && selectedEntry.shape !== 'arrow'
                ? (() => {
                  const anchor = placed(box.x + box.w / 2, box.y)
                  const normal = [Math.sin(angle), -Math.cos(angle)]
                  const offset = Math.max(0.018, Math.min(0.045, Math.abs(box.h) * 0.08))
                  return h('div', {
                    key: 'rotate',
                    className: 'md-shape-rotate',
                    title: format('annotRotate'),
                    'aria-label': format('annotRotate'),
                    style: {
                      left: `${(anchor[0] + normal[0] * offset) * 100}%`,
                      top: `${(anchor[1] + normal[1] * offset) * 100}%`,
                    },
                    onPointerDown: event => {
                      event.preventDefault()
                      event.stopPropagation()
                      try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
                      captureGestureRect()
                      drawingRef.current = true
                      gesturingRef.current = true
                      const annot = event.currentTarget.closest('.md-annot')?.getBoundingClientRect()
                      if (annot === undefined || annot === null) return
                      const point = [
                        (event.clientX - annot.left) / annot.width,
                        (event.clientY - annot.top) / annot.height,
                      ]
                      const pivot = shapeCenter(live)
                      setResize({
                        index: selection.index,
                        corner: 'rotate',
                        start: point,
                        original: live,
                        startAngle: Math.atan2((point[1] - pivot.y) * shapeRatio(live), point[0] - pivot.x),
                      })
                      setResizeEntry(live)
                    },
                  }, annotIcon('M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6'))
                })()
                : null,
              (selectedEntry.kind === 'shape' && (selectedEntry.shape === 'line' || selectedEntry.shape === 'arrow')
                ? [['start', box.x0, box.y0], ['end', box.x1, box.y1]]
                : [
                  ['nw', box.x, box.y],
                  ['ne', box.x + box.w, box.y],
                  ['sw', box.x, box.y + box.h],
                  ['se', box.x + box.w, box.y + box.h],
                ]).map(item => {
                const point = selectedEntry.kind === 'shape' ? placed(item[1], item[2]) : [item[1], item[2]]
                return h('div', {
                  key: item[0],
                  className: 'md-shape-handle',
                  style: { left: `${point[0] * 100}%`, top: `${point[1] * 100}%` },
                  onPointerDown: event => {
                    event.preventDefault()
                    event.stopPropagation()
                    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
                    captureGestureRect()
                    drawingRef.current = true
                    gesturingRef.current = true
                    const annot = event.currentTarget.closest('.md-annot')?.getBoundingClientRect()
                    if (annot === undefined || annot === null) return
                    const raw = [
                      (event.clientX - annot.left) / annot.width,
                      (event.clientY - annot.top) / annot.height,
                    ]
                    // Handles use the annot layer's own rect: the plane lets a
                    // mark sit outside the page in both views, so no clamping.
                    const original = selectedEntry.kind === 'text' ? { ...selectedEntry, ...box } : box
                    setResize({ index: selection.index, corner: item[0], start: raw, original })
                    setResizeEntry(original)
                  },
                })
              }))
          })()
          : null,
        noteEdit === null || noteEdit.side !== side
          ? null
          : h(NoteEditor, {
            key: `note-${noteEdit.id}`,
            draft: noteEdit,
            // The shared plane lets a note box live off the page; continuous
            // keeps it on the page.
            unbounded: true,
            onChange: changeNote,
            onSave: () => saveNote(noteEdit.id),
            onCancel: cancelNote,
          })
      )

      // Reader-local shortcuts: zoom/Fit, the tools, the page box and the
      // question jump. The workbench handles page/mode/close; zoom and Fit live
      // here so they share the mounted viewer's preview and exact anchor.
      useEffect(() => {
        const onKeyDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-note-editor') !== null) return
          const typing = target !== null && target !== undefined
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)
          if (typing) return
          const action = shortcutActionOf(event)
          if (action === '') return
          // Zoom and Fit belong to the mounted reader so the keyboard takes the
          // same gesture/preview and exact-anchor path as the buttons and
          // Ctrl+wheel. (The panel only handles page/mode/close keys.)
          if (action === 'zoomIn' || action === 'zoomOut' || action === 'fitWidth') {
            if (reader.phase !== 'ready') return
            event.preventDefault()
            if (action === 'zoomIn') zoomStep(1.2)
            else if (action === 'zoomOut') zoomStep(1 / 1.2)
            else fitExact()
            return
          }
          if (action === 'jumpPage') {
            event.preventDefault()
            const node = pageInput.current
            if (node !== null && node !== undefined) {
              node.focus()
              if (typeof node.select === 'function') node.select()
            }
            return
          }
          if (action === 'questionJump') {
            event.preventDefault()
            const pane = props.paneRef === null || props.paneRef === undefined ? null : props.paneRef.current
            const trigger = pane === null ? null : pane.querySelector('.md-question-jump')
            if (trigger !== null && typeof trigger.focus === 'function') trigger.focus()
            return
          }
          const tool = TOOL_SHORTCUTS[action]
          if (tool === undefined) return
          // The question tool writes chapter marks; a produced PDF has other
          // pages, so the shortcut must not arm it there either.
          if (tool === 'question' && !chapterDocument) return
          event.preventDefault()
          setAnnotTool(current => (current === tool ? '' : tool))
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [props.paneRef, chapterDocument, reader.phase, zoomStep, fitExact])

      // Question marks: page positions shared with the right preview and the
      // chapter's question list. `questionsNext` is the number the next default
      // name takes; the Host keeps it ahead of hand-edited names.
      const [questions, setQuestions] = useState([])
      const questionsRef = useRef([])
      const questionsNext = useRef(1)
      const [questionFlash, setQuestionFlash] = useState('')
      const [questionRev, setQuestionRev] = useState(0)
      const seenQuestionRev = useRef(0)
      questionsRef.current = questions
      useEffect(() => {
        // Only the chapter PDF carries the chapter's question marks. A produced
        // PDF is another document; loading the chapter's list here would draw
        // (and allow editing) boxes at the wrong pages.
        if (!chapterDocument) {
          questionsRef.current = []
          questionsNext.current = 1
          setQuestions([])
          return undefined
        }
        let cancelled = false
        void loadChapterQuestions(reader.bookId, reader.code).then(payload => {
          if (cancelled) return
          questionsRef.current = payload.questions
          questionsNext.current = payload.next
          setQuestions(payload.questions)
        }).catch(() => {
          // A chapter with no readable questions file simply has none.
        })
        return () => { cancelled = true }
      }, [reader.bookId, reader.code, reader.name, questionRev, chapterDocument])
      useEffect(() => {
        seenQuestionRev.current = Number(readView(reader.bookId, reader.code).questionRev) || 0
        return subscribeView(reader.bookId, reader.code, state => {
          if (state.origin !== 'side') return
          const rev = Number(state.questionRev) || 0
          if (rev <= seenQuestionRev.current) return
          seenQuestionRev.current = rev
          setQuestionRev(value => value + 1)
        })
      }, [reader.bookId, reader.code])
      // A chapter-list click asks the reader to show one mark: jump happens in
      // the workbench, the highlight lives here for a moment.
      useEffect(() => {
        if (!chapterDocument) return undefined
        const focus = typeof reader.questionFocus === 'string' ? reader.questionFocus : ''
        if (focus === '') return undefined
        setQuestionFlash(focus)
        const timer = window.setTimeout(() => setQuestionFlash(''), 1800)
        return () => window.clearTimeout(timer)
      }, [reader.questionFocus, chapterDocument])
      // A produced PDF disables the question tool; do not leave it armed on the
      // page after switching documents (the buttons show pressed otherwise).
      useEffect(() => {
        if (chapterDocument) return
        setAnnotTool(current => (current === 'question' ? '' : current))
      }, [chapterDocument])
      useEffect(() => {
        if (canSelectText) return
        setAnnotTool(current => (current === 'readtext' ? '' : current))
      }, [canSelectText])
      /**
       * Replace the chapter's marks, on screen first and on disk right after.
       * @param {object[]} list - the marks to keep.
       * @param {number} next - the next default number.
       * @returns {void}
       */
      const questionCommitting = createQuestionCommitting({
        bookId: reader.bookId,
        code: reader.code,
        origin: 'reader',
        questionsRef,
        nextRef: questionsNext,
        setQuestions,
        bumpQuestionEdits,
        seenQuestionRev,
      })
      const commitQuestions = (list, next, record = true) => { questionCommitting.commit(list, next, record) }
      /**
       * The P4 address of one chapter page, for a joined question's payload.
       * The chapter source is already cached for the address chip; a cold
       * chapter reads it once and a failure just leaves the address empty.
       * @param {number} page - the chapter page.
       * @returns {Promise<string>} the address, or ''.
       */
      const questionPageAddress = async page => {
        const cached = readCachedChapterSource(reader.bookId, reader.code)
        const source = cached !== null ? cached : await readChapterSource(reader.bookId, reader.code)
        const row = source === null ? null : addressAtPage(source, page)
        return row === null ? '' : row.id
      }
      const createQuestion = rect => {
        // A produced PDF has its own pages; a mark made here would claim a
        // chapter page that the user never looked at.
        if (!chapterDocument) return
        // Fill the smallest free number: deleting 疑问 1 makes the next mark
        // 疑问 1 again instead of continuing at a later number.
        const number = nextQuestionNumber(questionsRef.current)
        const question = {
          id: createQuestionId(),
          name: `疑问 ${number}`,
          page: inkPage,
          rect,
          createdAt: Date.now(),
        }
        commitQuestions([...questionsRef.current, question], Math.max(questionsNext.current, number + 1))
        // Reading mode never writes into a conversation: only the right preview
        // (the PDF next to the chat) announces a new mark. Here the mark is just
        // a position on the page.
      }
      const commitQuestionRect = (id, rect) => {
        commitQuestions(questionsRef.current.map(item => (item.id === id ? { ...item, rect } : item)), questionsNext.current)
      }
      const deleteQuestion = id => {
        commitQuestions(questionsRef.current.filter(item => item.id !== id), questionsNext.current)
      }
      const renameQuestion = (id, name) => {
        commitQuestions(questionsRef.current.map(item => (item.id === id ? { ...item, name } : item)), questionsNext.current)
      }

      const masksLayer = overlay
        ? h('div', {
          className: 'md-overlay-layer',
          ref: overlayLayer,
          onPointerDown: maskDown,
          onPointerMove: maskMove,
          onPointerUp: maskUp,
          onPointerCancel: maskUp,
          onPointerLeave: maskUp,
        },
          overlayTextReady
            ? h(OverlayTextLayer, { blocks: overlayTextBlocks, page: overlayPageSize, masks })
            : null,
          h(MaskBoxes, {
            masks,
            image: overlayTextReady ? '' : translatedImage,
            onChange: (index, mask) => savePageMasks(masksRef.current.map((item, position) => (position === index ? mask : item))),
            onDelete: index => savePageMasks(masksRef.current.filter((item, position) => position !== index)),
          }),
          maskDraft === null
            ? null
            : h('div', {
              className: 'md-mask md-mask-draft',
              style: {
                left: `${maskDraft.x * 100}%`,
                top: `${maskDraft.y * 100}%`,
                width: `${maskDraft.w * 100}%`,
                height: `${maskDraft.h * 100}%`,
              },
            })
        )
        : null
      const pageQuestions = questions.filter(item => Number(item.page) === inkPage)
      const questionLayer = chapterDocument
        ? h(QuestionMarks, {
          questions: pageQuestions,
          active: annotTool === 'question',
          create: annotTool === 'question',
          reading: annotTool === '',
          flash: questionFlash,
          onCreate: rect => createQuestion(rect),
          onCommit: (id, rect) => commitQuestionRect(id, rect),
          onDelete: id => deleteQuestion(id),
          onRename: (id, name) => renameQuestion(id, name),
          onAsk: question => {
            void questionPageAddress(question.page).then(address => addQuestionToChat(reader.bookId, reader.code, question, address))
          },
        })
        : null
      // Neighbour pages keep their committed ink, and while the continuous
      // column is still showing a page its question boxes must not unmount just
      // because the reader's page pointer moved on. The current page keeps the
      // interactive layer above; every other page gets a read-only copy.
      const neighbourOverlay = page => {
        const ink = h(StaticInk, {
          key: `ink-${page}`,
          bookId: reader.bookId,
          code: reader.code,
          page,
          // The same document key the store uses: a product or translated
          // page must not paint the chapter's neighbour-page ink.
          document: documentKey,
          rev: remoteAnnotRev + inkRev,
        })
        const marks = chapterDocument ? questions.filter(item => Number(item.page) === page) : []
        if (marks.length === 0) return ink
        return [
          ink,
          h(QuestionMarks, {
            key: `questions-${page}`,
            questions: marks,
            active: false,
            create: false,
            reading: false,
            readonly: true,
            flash: '',
            onCreate: () => {},
            onCommit: () => {},
            onDelete: () => {},
            onRename: () => {},
          }),
        ]
      }
      const textSelectLayer = canSelectText && annotTool === 'readtext' && stageDoc !== null && stageDoc !== undefined
        ? h(PdfTextSelectLayer, {
          doc: stageDoc,
          pageNumber: stagePage,
          scale: reader.scale,
          bookId: reader.bookId,
          code: reader.code,
        })
        : null
      // Both views let a mark start outside the page: a stage-sized layer takes
      // the pointers while a mark tool is picked, and the point is measured
      // against the page being read (continuous mode keeps the page association
      // simple; a mark drawn far from the page is still that page's mark).
      // Questions stay page-area marks, the mask tool keeps its own pointer
      // handling, and the open note editor needs the pointer for itself.
      const snipSelection = snipDraft === null || annotTool !== 'snip'
        ? null
        : (() => {
          const clamp = value => Math.min(1, Math.max(0, Number(value) || 0))
          const x0 = Math.min(clamp(snipDraft.x0), clamp(snipDraft.x1))
          const y0 = Math.min(clamp(snipDraft.y0), clamp(snipDraft.y1))
          const x1 = Math.max(clamp(snipDraft.x0), clamp(snipDraft.x1))
          const y1 = Math.max(clamp(snipDraft.y0), clamp(snipDraft.y1))
          const pageWidth = Number(snipDraft.pageWidth) || 0
          const pageHeight = Number(snipDraft.pageHeight) || 0
          const left = (Number(snipDraft.pageLeft) || 0) - (Number(snipDraft.layerLeft) || 0)
          const top = (Number(snipDraft.pageTop) || 0) - (Number(snipDraft.layerTop) || 0)
          return h('div', {
            className: 'md-snip-selection',
            'aria-hidden': true,
            style: {
              left: `${left + x0 * pageWidth}px`,
              top: `${top + y0 * pageHeight}px`,
              width: `${(x1 - x0) * pageWidth}px`,
              height: `${(y1 - y0) * pageHeight}px`,
            },
          })
        })()
      const captureInk = inkTool && noteEdit === null
      const canvasCapture = captureInk
        ? h('div', {
          className: annotTool === 'snip' ? 'md-canvas-capture md-snip-capture' : 'md-canvas-capture',
          'data-tool': annotTool,
          onPointerDown: event => annotDown(event, 'main'),
          onWheel: forwardWheel,
          onPointerMove: annotMove,
          onPointerUp: annotUp,
          onPointerCancel: annotUp,
          onDoubleClick: event => editNoteAt(event, 'main'),
          onContextMenu: event => {
            const point = annotPoint(event)
            const found = point === null ? -1 : strokesRef.current.findIndex(entry => entry.kind === 'text' && annotHit(entry, point))
            if (found >= 0) { deleteNoteAt(found, event); return }
            openStylePanelOnLayer(event)
          },
        }, snipSelection)
        : null
      // The plane's outline: the page box plus its margins, with one "+" square
      // per edge. The right preview renders the same component, so both panes
      // show the same plane and the same handles.
      /**
       * Open the chapter's blank sheet in a split pane (P1.5b). Unlike the old
       * beside-the-PDF pane this always asks the workbench, which puts the sheet
       * in the right pane and switches the chapter to the split layout; only a
       * chapter with no sheet at all creates one first.
       * @returns {Promise<void>} completion.
       */
      const newBlankHere = useCallback(async () => {
        const bookId = reader.bookId
        const code = reader.code
        if (bookId === '' || code === '') return
        try {
          // One sheet per chapter (2026-12-09, boss): the entry opens the sheet
          // this chapter already has; only a chapter with none creates the first.
          const listed = await request('GET', `blanks?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
          const existing = Array.isArray(listed.items) ? listed.items[0] : undefined
          if (existing !== null && existing !== undefined && typeof existing.id === 'string' && existing.id !== '') {
            requestDeskOpen(bookId, code, reader.page, existing.id)
            return
          }
          const created = await request('POST', 'blanks', { book: bookId, code })
          const id = created.blank !== null && created.blank !== undefined && typeof created.blank.id === 'string' ? created.blank.id : ''
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
          if (id === '') return
          // The blank tab names the chapter rather than a file, so the id is the
          // signal that a sheet is wanted; the split pane then loads the newest.
          requestDeskOpen(bookId, code, reader.page, id)
          notifyBlank(format('blankNewDone'))
        } catch (error) {
          notifyBlank(`${format('blankCreateFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        }
      }, [reader.bookId, reader.code, reader.page, notifyBlank])
      // B1 (2026-12-11): the page derives the notebook tab from the store and
      // hands its stage in here. Null means the document's own stages own the
      // page; otherwise the stage replaces them and the top-bar entry reads as
      // pressed. The reader itself never learns a second "notes open" flag.
      const noteStage = props.notebook === null || props.notebook === undefined ? null : props.notebook
      // S2b (2026-12-16): a produced HTML page is the lit tab's content in the
      // 100% column too. Like the notebook stage it replaces the document's
      // stages while the reader behind it keeps its page, zoom and ink.
      const htmlStage = props.htmlStage === null || props.htmlStage === undefined ? null : props.htmlStage
      // FLUX (2026-12-17): a lit chat tab is a first-class main-column stage
      // too. It replaces the PDF stage while staying inside the reader shell,
      // so the tab strip and view switch remain available above it.
      const chatStage = props.chatStage === null || props.chatStage === undefined ? null : props.chatStage
      // A worksheet fills the main column from its own inline stage; its own
      // rail replaces the PDF tool row exactly like the notebook's own bar.
      const blankStage = props.blankStage === null || props.blankStage === undefined ? null : props.blankStage
      // D3 (2026-12-19): an add-on page (the math-figure mindmap first) is the
      // lit tab's content in the 100% column, the same way HTML is: it replaces
      // the document's stages while the reader behind it keeps its page.
      const addonStage = props.addonStage === null || props.addonStage === undefined ? null : props.addonStage
      const planeBoundsLayer = h(PlaneBounds, { margins: planeMargins, onExpand: expandPlane })
      const readerPane = h(PaperInvertProvider, { value: inverted }, h('section', {
        className: 'md-reader',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': chatStage === null ? `${format('openPdf')}：${label}` : pageTitle,
        'data-phase': reader.phase,
        'data-mode': reader.mode,
        'data-rail': railSide,
        'data-paper': inverted ? 'invert' : undefined,
        'data-enh': enhActive(enhance) ? enhance : undefined,
        // Set only while the top bar's FLIP is in flight: theme.js then clips
        // the root and keeps the moving bar out of reach of the pointer.
        'data-bar-motion': barMotion === null ? undefined : barMotion,
        'data-chat-stage': chatStage === null ? undefined : 'true',
        'data-html-stage': htmlStage === null ? undefined : 'true',
        'data-blank-stage': blankStage === null ? undefined : 'true',
        'data-addon-stage': addonStage === null ? undefined : 'true',
        tabIndex: -1,
        ref: props.paneRef,
        onPointerMove: onRailPointer,
        onPointerEnter: trackRailPointer,
        onPointerLeave: () => {
          railRect.current = null
          setRailOpen(false)
        },
      },
        h(EnhanceDefs, { key: 'enh-defs' }),
        h('div', {
          className: 'md-reader-bar',
          ref: barRef,
          // Moving or closed, the bar takes no focus or click. At rest it stays
          // mounted (display:none when closed) so its controls keep their DOM
          // order and React state, exactly like before the fold was animated.
          inert: barOpen && barMotion === null ? undefined : '',
          // During the 160ms the bar is an overlay at the top so the rows
          // below can close the gap by transform; at either endpoint it returns
          // to its normal-flow spot (open) or stays hidden (closed).
          style: barMotion === null
            ? (barOpen ? undefined : { display: 'none' })
            : { position: 'absolute', top: 0, left: 0, right: 0 },
        },
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-icon-btn md-reader-shelf',
            title: format('readerShelfHint'), 'aria-label': format('readerShelf'),
            onClick: props.onShelf,
          }, '⌂'),
          h(KitButton, { type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-reader-back', title: format('readerBackHint'), 'aria-label': format('readerBack'), onClick: props.onBack }, `‹ ${format('readerBack')}`),
          h('div', { className: 'md-reader-titles' },
            h('span', { className: 'md-reader-name', title: pageTitle }, pageTitle),
            pageSubtitle === '' ? null : h('span', { className: 'md-reader-sub', title: pageSubtitle }, pageSubtitle)
          ),
          h('div', { className: 'md-reader-tools' },
            h('div', { className: 'md-reader-pager' },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-reader-history',
                disabled: props.historyBack !== true, title: format('readerHistoryBackHint'), 'aria-label': format('readerHistoryBack'),
                onClick: props.onHistoryBack,
              }, '↶'),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-reader-history',
                disabled: props.historyForward !== true, title: format('readerHistoryForwardHint'), 'aria-label': format('readerHistoryForward'),
                onClick: props.onHistoryForward,
              }, '↷'),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-reader-first',
                disabled: reader.page <= 1, title: format('readerFirstHint'), 'aria-label': format('readerFirst'),
                onClick: () => props.onPage(1),
              }, '⇤'),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: reader.page <= 1, title: format('readerPrev'), 'aria-label': format('readerPrev'),
                onClick: props.onPrev,
              }, '‹'),
              h('span', { className: 'md-reader-pagebox' },
                h(KitInput, {
                  className: 'md-reader-page',
                  ref: pageInput,
                  type: 'number', min: 1, max: stageCount > 0 ? stageCount : undefined,
                  value: pageText,
                  title: format('readerPageHint'),
                  'aria-label': format('readerPage'),
                  onChange: value => setPageText(value),
                  onKeyDown: event => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    commitPage()
                  },
                  onBlur: commitPage,
                }),
                h('span', { className: 'md-reader-of' }, format('readerOf', { n: stageCount > 0 ? stageCount : '?' }))
              ),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: stageCount === 0 || reader.page >= stageCount,
                title: format('readerNext'), 'aria-label': format('readerNext'),
                onClick: nextPage,
              }, '›')
            ),
            // 2026-12-14: the two note entries left this row for the tool row
            // below, beside 聊天 (`md-reader-section[data-label="笔记"]`). This
            // row holds paging, the 定理/定义 chip and zoom and never wraps; the
            // entries took the room the chip needed and squeezed it to a caret.
            h('span', { className: 'md-reader-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small', disabled: !ready,
              title: format('readerZoomOut'), 'aria-label': format('readerZoomOut'),
              onClick: () => zoomStep(1 / 1.2),
            }, '−'),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-reader-fit', disabled: !ready,
              title: format('readerFit'),
              onClick: fitExact,
            }, format('readerFit')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small', disabled: !ready,
              title: format('readerZoomIn'), 'aria-label': format('readerZoomIn'),
              onClick: () => zoomStep(1.2),
            }, '＋'),
            h('span', { className: 'md-reader-scale', 'aria-hidden': true }, `${Math.round((reader.scale ?? 1) * 100)}%`)
          ),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-icon-btn md-tools-toggle',
            'aria-label': format('toolsToggle'), title: format('toolsToggle'),
            'aria-haspopup': 'true', 'aria-expanded': toolsOpen ? 'true' : 'false',
            onClick: () => setToolsOpen(value => !value),
          }, annotIcon('M4 5h16M4 9h16M4 13h16M4 17h16', 16)),
          props.viewMenu === undefined || props.viewMenu === null ? null : props.viewMenu,
          h('span', { className: 'md-paper-control' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-icon-btn md-paper-toggle',
              'aria-pressed': inverted ? 'true' : 'false',
              title: paperTitle, 'aria-label': paperTitle,
              onClick: () => paper.setMode(nextPaperMode(paper.mode)),
            }, annotIcon(inverted ? PAPER_ICON_SUN : PAPER_ICON_MOON)))
        ),
        // The workspace tab strip (1.2): one row under the top bar, above the
        // tool row. The reader keeps its single-column layout; the strip only
        // chooses which document the reader shows. The `＋` at its end carries
        // the chapter's New actions (boss 2026-12-10 19:0x), and it stays put
        // while the tabs themselves scroll.
        hasTabs
          ? h('div', { className: 'md-workspace-tabrow', ref: tabsRef },
            props.tabStrip,
            h(TabAddMenu, {
              onStartChat: typeof props.onStartChat === 'function'
                ? props.onStartChat
                : undefined,
              onNewBlank: newBlankHere,
              onOpenTextbook: typeof props.onOpenTextbook === 'function'
                ? props.onOpenTextbook
                : undefined,
            }),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost md-reader-bar-toggle',
              title: format(barOpen ? 'readerBarCollapse' : 'readerBarExpand'),
              'aria-label': format(barOpen ? 'readerBarCollapse' : 'readerBarExpand'),
              'aria-expanded': barOpen ? 'true' : 'false',
              onClick: toggleBar,
            }, format(barOpen ? 'readerBarCollapse' : 'readerBarExpand')))
          : null,
        h('div', { className: 'md-reader-subbar', ref: subbarRef, style: toolsOpen ? undefined : { display: 'none' } },
          h('div', { className: 'md-reader-section', 'data-label': format('readerSectionRead') },
          h('span', { className: 'md-reader-modes', role: 'group', 'aria-label': format('readerMode') },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-subbar-btn', 'aria-pressed': modeOf('single') ? 'true' : 'false',
              title: format('readerModeSingleHint'),
              onClick: () => props.onMode('single'),
            }, format('readerModeSingle')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-subbar-btn', 'aria-pressed': modeOf('continuous') ? 'true' : 'false',
              title: format('readerModeContinuousHint'),
              onClick: () => props.onMode('continuous'),
            }, format('readerModeContinuous')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              title: format('canvasCenterHint'),
              onClick: () => {
                setInkPan({ x: 0, y: 0 })
                if (reader.mode !== 'continuous') return
                const stage = props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current
                const canvas = stage === null ? null : stage.querySelector('.md-reader-canvas')
                if (stage === null || canvas === null) return
                const stageRect = stage.getBoundingClientRect()
                const pageRect = canvas.getBoundingClientRect()
                const wanted = stage.scrollLeft + (pageRect.left - stageRect.left) + pageRect.width / 2 - stage.clientWidth / 2
                stage.scrollLeft = Math.max(0, Math.min(stage.scrollWidth - stage.clientWidth, wanted))
              },
            }, format('canvasCenter')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-subbar-btn', 'aria-pressed': showBlocks ? 'true' : 'false',
              title: format('blocksHint'),
              onClick: () => setShowBlocks(value => !value),
            }, format('blocksToggle')))),
          h('div', { className: 'md-reader-section', 'data-label': format('readerSectionTranslate') },
            // One translation entry: box reveal / whole-page cover / bilingual.
            // Picking the current one again turns it off; the rail's mask button
            // stays the shortcut for the box view.
            h(KitSelect, {
              className: 'md-reader-lang md-reader-export md-subbar-btn',
              value: translationMode,
              disabled: reader.variant === 'translated',
              local: true,
              title: format('translateMenuHint'),
              label: format('translateMenu'),
              placeholder: format('translateMenu'),
              options: [
                { value: 'box', label: format('translateBox') },
                { value: 'cover', label: format('translateCover') },
                { value: 'dual', label: format('translateDual') },
              ],
              onChange: chooseTranslation,
            }),
            overlay
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-blocks-toggle md-subbar-btn',
                'aria-pressed': autoBoxed ? 'true' : 'false',
                title: format(autoBoxed ? 'overlayBlocksCancelHint' : 'overlayBlocksHint'),
                onClick: () => { void maskAllBlocks() },
              }, autoBoxed ? format('overlayBlocksCancel') : format('overlayBlocks'))
              : null,
            h(KitSelect, {
              className: `md-reader-lang md-reader-export md-subbar-btn${props.canExport === true ? '' : ' md-btn-unavailable'}`,
              value: '',
              title: props.canExport === true ? format('exportGroupHint') : format('envToolkitHint'),
              label: format('exportGroup'),
              placeholder: format('exportGroup'),
              options: [
                { value: 'page', label: format('exportPage') },
                { value: 'chapter', label: format('exportChapter') },
                { value: 'import', label: format('importAnnots') },
              ],
              onChange: action => {
                if (action === 'page') void exportPage()
                else if (action === 'chapter') void exportChapter()
                else if (action === 'import') void importAnnots()
              },
            }),
            h(KitSelect, {
              className: 'md-reader-lang md-subbar-btn',
              value: translateTarget,
              title: format('translateHint'),
              label: format('translateFor'),
              local: true,
              options: [
                { value: 'zh', label: format('langZh') },
                { value: 'en', label: format('langEn') },
              ],
              onChange: value => {
                setTranslateTarget(value)
                writeTranslateTarget(value)
              },
            }),
            h(KitButton, {
              type: 'button',
              className: `md-btn md-btn-small md-subbar-btn${props.canTranslate === true ? '' : ' md-btn-unavailable'}`,
              disabled: translating || reader.phase !== 'ready',
              // Grayed but still clickable: the dialog it opens is the install
              // guide, so the button says why it looks off instead of going dead.
              'aria-disabled': props.canTranslate === true ? undefined : 'true',
              title: props.canTranslate === true ? format('translateHint') : format('envToolkitHint'),
              onClick: () => {
                if (props.canTranslate !== true) {
                  askTranslate()
                  // A dead click hides which piece is missing; say it on the page
                  // so the gap is visible even when the env dialog cannot open.
                  updateNote(format('envMissing'), true)
                  return
                }
                // Say what the run costs before it starts: tokens on the chosen
                // model, and the page images this chapter leaves in the DSH
                // attachment store (nothing deletes them later).
                const pages = Number(reader.count) > 0 ? Number(reader.count) : 0
                const storage = format('translateStorageHint', {
                  pages: pages === 0 ? '~' : String(pages),
                  mb: pages === 0 ? '?' : String(Math.max(1, Math.round(pages * 0.3))),
                })
                const body = `${format('translateCostConfirm')}\n\n${storage}\n\n${format('translateAiDisclaimer')}`
                const ask = typeof props.onTranslateConfirm === 'function' ? props.onTranslateConfirm : null
                const start = () => {
                  if (!hasTranslation) {
                    void runTranslate()
                    return
                  }
                  if (ask === null) {
                    if (window.confirm(format('translateOverwriteConfirm'))) void runTranslate()
                    return
                  }
                  ask({ body: format('translateOverwriteConfirm'), run: () => { void runTranslate() } })
                }
                if (readPrefBool(TRANSLATE_SKIP_ASK, false)) {
                  start()
                  return
                }
                if (ask === null) {
                  if (window.confirm(body)) start()
                  return
                }
                ask({ body, run: start })
              },
            }, translating ? format('translating') : format('translateChapterAction')),
            props.canTranslate !== true
              ? h('span', { className: 'md-reader-hint' }, format('envInlineMissing'))
              : null
          ),
          h('div', { className: 'md-reader-section', 'data-label': format('readerSectionSession') },
          h(KitSelect, {
            className: 'md-question-jump md-subbar-btn',
            value: '',
            label: format('questionJump'),
            placeholder: questions.length === 0 ? format('questionJumpEmpty') : format('questionJump'),
            title: questions.length === 0 ? format('questionJumpEmpty') : questions.map(item => item.name).join(' / '),
            disabled: questions.length === 0,
            options: questions.map(item => ({ value: item.id, label: `${item.name} · 第 ${item.page} 页` })),
            onChange: id => {
              const found = questionsRef.current.find(item => item.id === id)
              if (found === undefined) return
              props.onPage(found.page)
              setQuestionFlash(found.id)
            },
          })),
          h('div', { className: 'md-reader-section', 'data-label': format('readerSectionView') },
          h('span', { className: 'md-reader-enh' },
            h('span', { className: 'md-reader-lang-label' }, format('paperEnhance')),
            h('select', {
              className: 'md-reader-lang',
              value: enhance,
              'aria-label': format('paperEnhance'),
              title: inverted ? format('paperEnhanceHint') : format('paperEnhanceDayHint'),
              onChange: event => setEnhance(event.target.value),
            }, [['off', 'paperEnhanceOff'], ['soft', 'paperEnhanceSoft'], ['clear', 'paperEnhanceClear'], ['ink', 'paperEnhanceInk']].map(([value, key]) =>
              h('option', { key: value, value }, format(key)))))),
          h('div', { className: 'md-reader-section', 'data-label': format('readerSectionAnnot') },
          h('span', { className: 'md-reader-drawbar' },
            readerDrawTool('hand', 'annotHand', 'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'),
            readerDrawTool('pen', 'annotPen', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'),
            readerDrawTool('erase', 'annotErase', ERASER_ICON),
            readerDrawTool('question', 'questionTool', 'M4 4h16v16H4zM9.6 9.6a2.4 2.4 0 1 1 3.3 2.2c-.7.3-1 .8-1 1.4v.4M12 16.6h.01', !chapterDocument),
            readerDrawTool('text', 'annotText', 'M4 6h16M12 6v13M9 19h6'),
            readerDrawTool('readtext', 'textSelect', 'M4 3h4M4 7h4M4 11h4M12 5h8M12 10h8M12 15h8M4 19h16', !canSelectText),
            readerDrawTool('snip', 'annotSnip', SNIP_ICON, !snipReady, format('annotSnipHint')),
            h('span', { className: 'md-reader-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-icon-btn',
              disabled: undoAvailable <= 0,
              title: format('undoHint'), 'aria-label': format('undo'),
              onClick: undoEither,
            }, annotIcon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-icon-btn',
              disabled: redoAvailable <= 0,
              title: format('redoHint'), 'aria-label': format('redo'),
              onClick: redoEither,
            }, annotIcon('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3')),
            // The index SVG trigger lives in the annotation group (主栏), next
            // to the marking tools, instead of taking room in the top bar.
            h(IndexDrawer, {
              bookId: reader.bookId,
              code: reader.code,
              page: reader.page,
              // The catalog's printed range for this chapter (`11-17`); the
              // menu pairs its page with the book's own page when it is known.
              pages: props.chapterPages,
              origin: 'reader',
              // A produced PDF has its own pagination; the chapter source's
              // page numbers would name the wrong section there. Until the PDF
              // is ready its page count is unknown, and the page box's writer
              // would clamp a jump to page 1.
              // A hidden PDF top bar (notebook / HTML / blank stage) has no PDF
              // to search: leave Ctrl/Cmd+F to that stage (the note page owns
              // its own find row, the HTML tab its browser find).
              enabled: !hideTopBar && reader.name === '' && reader.phase === 'ready',
              // A search result names only a page. TOC rows also carry their
              // row id/title; the drawer reports the target uniformly.
              onJump: target => {
                if (typeof props.onAddress === 'function') {
                  props.onAddress({ page: target.page, title: target.title ?? '' })
                  return
                }
                props.onPage(target.page)
              },
            })
          )),
          typeof props.onStartChat === 'function'
            ? h('div', { className: 'md-reader-section', 'data-label': format('chatTabLabel') },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-subbar-btn',
                title: format('chatOpenPanel'),
                onClick: () => props.onStartChat(),
              }, format('chatOpenPanel')))
            : null,
          // 2026-12-14: the chapter's three note entries, right after 聊天 and in
          // the same block 版式 (one 笔记 label + the same 次按钮). They used to
          // live in the top bar, which never wraps: the 定理/定义 chip was
          // squeezed down to its caret to make room. This row already wraps to
          // two lines, and the block joins the second one.
          chapterDocument && props.wholeBook !== true
            ? h('div', { className: 'md-reader-section', 'data-label': format('noteGroup') },
              h(NoteViewButton, {
                key: `note-view|${chapterKey(reader.bookId, reader.code)}`,
                bookId: reader.bookId,
                code: reader.code,
                onOpen: props.onOpenNotebook,
                active: noteStage !== null,
                figureAddon: props.figureAddon === true,
                // This block owns the review entry, so the view entry keeps none.
                review: false,
              }))
            : null,
        ),
        // This line always carries the × (and often cancel / retry / export
        // cancel), so it is pinned: a control the user must press cannot live in
        // a hover reveal that fades as soon as the pointer leaves the bar to
        // reach it. A pure progress line with no control would keep the floating
        // form (theme.js keeps those rules); today every shown line has the ×.
        translateNote === '' || translateNote === closedNote
          ? null
          : h('div', { className: 'md-reader-note-reveal', 'data-pinned': 'true' },
          h('div', { className: 'md-reader-note', role: 'status' },
          h('span', null, translateNote),
          translating ? h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            onClick: cancelTranslate,
          }, format('translateCancel')) : null,
          !translating && partialPages.length > 0 && props.canTranslate === true
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('translateResumeHint'),
              onClick: () => { void runTranslate(true) },
            }, format('translateResume'))
            : null,
          exportJob !== ''
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: cancelExport,
            }, format('exportCancel'))
            : null,
          !translating && retryAction !== null
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: () => {
                const run = retryAction
                setRetryAction(null)
                void run()
              },
            }, format('retryAction'))
            : null,
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            title: format('noticeClose'),
            'aria-label': format('noticeClose'),
            onClick: dismissNote,
          }, '×')
        )),
        annotTool === 'text' && noteEdit === null
          ? h('div', { className: 'md-reader-note' }, format('annotTextActiveHint'))
          : null,
        blankNotice === '' ? null : h('div', { className: 'md-reader-note', role: 'status' }, blankNotice),
        overlay && (overlayNote !== '' || (!overlayTextReady && translatedImage === ''))
          ? h('div', { className: 'md-reader-note md-reader-note-overlay', role: 'status' },
            overlayNote === '' ? format('overlayLoading') : overlayNote,
            // The button disappears while the rebuild runs; the note itself
            // carries the progress, so there is no button label to explain.
            overlayReflow && !realigning
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('overlayRealignHint'),
                onClick: () => { void realignOverlay() },
              }, format('overlayRealign'))
              : null)
          : null,
        // Cover aligns by page number only: a translation whose page count
        // differs was reflowed per page, so say what the user is looking at
        // instead of letting the last pages silently disappear.
        cover && coverCount > 0 && reader.count > 0 && coverCount !== reader.count
          ? h('div', { className: 'md-reader-note md-reader-note-overlay', role: 'status' },
            format('overlayReflow'))
          : null,
        // B1 (2026-12-11): the saved notebook is a tab's content, not a
        // document. When the page hands its stage in, that stage takes the
        // document's place; the reader's own document, its page and its ink
        // wait untouched behind the tab.
        noteStage === null && htmlStage === null && chatStage === null && blankStage === null && addonStage === null
          ? cover && translatedDoc === null
            ? h('div', { className: 'md-reader-stage' },
              h('div', { className: 'md-reader-state', role: 'status' }, format('readerLoading')))
            : reader.phase === 'loading'
              ? h('div', { className: 'md-reader-stage' },
                h('div', { className: 'md-reader-state', role: 'status' }, format('readerLoading')))
              : reader.phase === 'error'
                ? h('div', { className: 'md-reader-stage' },
                  h('div', { className: 'md-reader-state md-state-error', role: 'alert' },
                    h('div', null, reader.error === '' ? format('readerFailed') : reader.error),
                    h('div', { className: 'md-state-actions' },
                      h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: props.onRetry }, format('readerRetry'))
                    )
                  ))
                : h(PdfViewer, {
                  variant: 'stage',
                  mode: reader.mode,
                  doc: stageDoc,
                  page: stagePage,
                  count: stageCount,
                  scale: reader.scale,
                  fitScale: props.fitScale,
                  fitMode: props.fitMode,
                  onRefit: props.onRefit,
                  onFitStart: fitResizePreview,
                  // A Fit/zoom/pad that land in the same commit already put the
                  // exact point back; hand that point to the pad effect so its
                  // raw delta cannot move the page a second time.
                  padAnchor: fitResizeAnchor.current !== null && fitResizeAnchor.current !== undefined
                    ? fitResizeAnchor.current.anchor
                    : zoomAnchor.current !== null && zoomAnchor.current !== undefined
                      ? zoomAnchor.current.anchor
                      : null,
                  stageRef: props.stageRef,
                  onScale: props.onScale,
                  showBlocks,
                  bookId: reader.bookId,
                  code: reader.code,
                  // The stage derives its page from the scroll position (below),
                  // not from IntersectionObserver ratios: those are measured
                  // inside the 900px prefetch margin, so they call a page "half
                  // visible" while it is still off screen. The bilingual column
                  // keeps the observer's report.
                  onVisible: null,
                  // A far scroll outside the mounted band still has to tell the
                  // column where the reader is, or the band never follows.
                  onFollow: props.onVisible,
                  isSettling,
                  registerSlot,
                  onError: props.onError,
                  pan: extended ? inkPan : null,
                  panNeeds,
                  margins: planeMargins,
                  onPan: setInkPan,
                  panEnabled: extended && handActive && noteEdit === null,
                  scrollGrab: reader.mode === 'continuous' && handActive && noteEdit === null,
                  captureLayer: canvasCapture,
                  stableHost: true,
                  onExpandPlane: expandPlane,
                  onPageNode: (page, node) => {
                    if (node === null || node === undefined) pageNodes.current.delete(page)
                    else pageNodes.current.set(page, node)
                  },
                  children: [
                    masksLayer,
                    annotLayer('main'),
                    questionLayer,
                    textSelectLayer,
                    h(BlockOverlay, { key: 'blocks', bookId: reader.bookId, code: reader.code, pageNumber: reader.page, show: showBlocks }),
                  ],
                  // The editing page owns the interactive layer. In continuous
                  // mode that is the page under the pen (`inkPage`), which can be
                  // ahead of the debounced reader page; every other page shows its
                  // committed marks read-only, so a page turn never paints the
                  // previous page's ink on the new page for a frame and never
                  // leaves a page bare.
                  overlay: (masksLayer === null
                    ? [planeBoundsLayer, annotLayer('main'), questionLayer, textSelectLayer].filter(Boolean)
                    : [planeBoundsLayer, masksLayer, annotLayer('main'), questionLayer, textSelectLayer].filter(Boolean)),
                  // Every other page keeps a read-only copy of its own marks, so a
                  // page turn never shows a page bare or drags the previous page's
                  // ink onto it for a frame. Question boxes stay with their page
                  // while the page is still in the mounted band.
                  overlayFor: neighbourOverlay,
                  overlayPage: inkPage,
                })
          : noteStage ?? htmlStage ?? chatStage ?? blankStage ?? addonStage,
        diag
          ? h(DiagPanel, {
            lines: [
              `book   ${reader.bookId}/${reader.code}${reader.name === '' ? '' : ` · ${reader.name}`}`,
              `view   ${reader.variant === 'translated' ? 'translated' : 'source'} · ${reader.mode} · ${reader.phase}`,
              `page   ${reader.page} / ${reader.count} · jump ${reader.jump ?? 0} · ${Math.round((reader.scale ?? 1) * 100)}%`,
              `shared ${storeView.page ?? '—'} / ${storeView.count ?? '—'} · jump ${storeView.jump ?? 0} · ${storeView.cause ?? '—'} @${storeView.origin ?? '—'}`,
              `mode   ${translationMode || 'off'} · tool ${annotTool || '—'}`,
              `annot  ${annotKey}`,
            ],
          })
          : null,
        railOpen
          ? null
          : h('div', { className: 'md-rail-tab', 'data-side': railSide, 'aria-hidden': true },
            railSide === 'right' ? '‹' : '›'),
        h('div', {
          className: 'md-rail-wrap',
          'data-side': railSide,
          onPointerLeave: leaveRail,
        },
          h('div', { className: 'md-rail', 'data-open': railOpen ? 'true' : undefined, role: 'toolbar', 'aria-label': format('annotTools') },
            railTool('hand', 'annotHand', 'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'),
            railTool('select', 'annotSelect', 'M5 3l7 17 2-7 7-2z'),
            railTool('readtext', 'textSelect', 'M4 3h4M4 7h4M4 11h4M12 5h8M12 10h8M12 15h8M4 19h16', !canSelectText),
            railTool('snip', 'annotSnip', SNIP_ICON, !snipReady, undefined, format('annotSnipHint')),
            railTool('pen', 'annotPen', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'),
            railTool('erase', 'annotErase', ERASER_ICON),
            railTool('text', 'annotText', 'M4 6h16M12 6v13M9 19h6'),
            railTool('question', 'questionTool', 'M4 4h16v16H4zM9.6 9.6a2.4 2.4 0 1 1 3.3 2.2c-.7.3-1 .8-1 1.4v.4M12 16.6h.01', !chapterDocument),
            railTool('line', 'shapeLine', 'M4 20 20 4'),
            railTool('arrow', 'shapeArrow', 'M4 20 20 4M10 4h10v10'),
            railTool('rect', 'shapeRect', 'M4 5h16v14H4z'),
            railTool('diamond', 'shapeDiamond', 'M12 3 21 12 12 21 3 12z'),
            railTool('ellipse', 'shapeEllipse', 'M12 5c5 0 8 3 8 7s-3 7-8 7-8-3-8-7 3-7 8-7z'),
            // The boxes live on the box view's own layer, so this tool is only
            // usable while that view is on; the button no longer opens it by
            // itself (picking a greyed tool used to switch the view on, which
            // read as a dead button doing something else). The hint names the
            // switch at the top with two existing labels, not a new locale key.
            railTool('mask', 'translateBox', 'M4 4h16v16H4zM8 4v16M16 4v16', overlay !== true, undefined,
              overlay ? undefined : `${format('translateMenu')} → ${format('translateBox')}`),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: undoAvailable === 0,
              title: format('undoHint'), 'aria-label': format('undo'),
              onClick: undoEither,
            }, annotIcon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: redoAvailable === 0,
              title: format('redoHint'), 'aria-label': format('redo'),
              onClick: redoEither,
            }, annotIcon('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('annotClearHint'), 'aria-label': format('annotClear'),
              onClick: clearAnnots,
            }, annotIcon('M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14'))
          ),
          railPanel && selection === null && panelTool !== ''
            ? h('div', {
              className: 'md-rail-panel',
              'data-side': railSide,
              style: railAnchor === null ? undefined : { top: `${railAnchor}px` },
              onPointerEnter: keepRailPanel,
            },
              h('div', { className: 'md-rail-panel-title' },
                `${format('toolSettings')} · ${format(TOOL_LABELS[panelTool] ?? 'annotPen')}`),
              panelTool === 'text'
                ? h(NoteStyleControls, { style: noteEdit ?? noteStyle, onChange: changeNoteStyle })
                  : panelTool === 'hand'
                    ? h('p', { className: 'md-rail-panel-hint' }, format('handPanelHint'))
                    : panelTool === 'snip'
                      ? h('p', { className: 'md-rail-panel-hint' }, format('annotSnipHint'))
                    : panelTool === 'question'
                  ? h('p', { className: 'md-rail-panel-hint' }, format('questionPanelHint'))
                  : panelTool === 'select'
                  ? h('p', { className: 'md-rail-panel-hint' }, format('toolPanelSelectHint'))
                  : panelTool === 'mask'
                    ? h('p', { className: 'md-rail-panel-hint' }, format('toolPanelMaskHint'))
                    : panelTool === 'erase'
                      ? h(React.Fragment, null,
                        h('p', { className: 'md-rail-panel-hint' }, format('annotEraseHint')),
                        h('div', { className: 'md-note-style-row' },
                          h('span', { className: 'md-note-style-label' }, format('annotEraseSize')),
                          h('input', {
                            type: 'range', min: 8, max: 40, step: 2,
                            value: annotEraseSize,
                            'aria-label': format('annotEraseSize'),
                            onChange: event => setAnnotEraseSize(Number(event.target.value) || 14),
                          }),
                          h('span', { className: 'md-note-size-value' }, `${annotEraseSize}px`)
                        ))
                      : panelTool === 'pen'
                        ? h(PenStyleControls, {
                          color: annotColor,
                          width: annotWidth,
                          highlight: annotHighlight,
                          highlightColor: annotHighlightColor,
                          highlightWidth: annotHighlightWidth,
                          onColor: setAnnotColor,
                          onWidth: setAnnotWidth,
                          onHighlight: setAnnotHighlight,
                          onHighlightColor: setAnnotHighlightColor,
                          onHighlightWidth: setAnnotHighlightWidth,
                        })
                        : h(React.Fragment, null,
                          h('div', { className: 'md-note-style-row' },
                            h('span', { className: 'md-note-style-label' }, format('annotColor')),
                            penPalette(inverted).map((color, index) => h(KitButton, {
                              key: color,
                              type: 'button',
                              className: 'md-note-color',
                              style: { background: color },
                              'data-on': (index === 0 ? isMonoInk(annotColor) : annotColor === color) ? 'true' : undefined,
                              'aria-label': color,
                              onMouseDown: event => event.preventDefault(),
                              onClick: () => setAnnotColor(color),
                            })),
                            h(ColorFieldButton, { value: annotColor, inline: true, onChange: setAnnotColor })
                          ),
                          h('div', { className: 'md-note-style-row' },
                            h('span', { className: 'md-note-style-label' }, format('annotWidthHint')),
                            h('input', {
                              type: 'range', min: 1, max: 10, step: 1,
                              value: annotWidth,
                              'aria-label': format('annotWidthHint'),
                              onChange: event => setAnnotWidth(Number(event.target.value) || 2),
                            }),
                            h('span', { className: 'md-note-size-value' }, `${annotWidth}px`)
                          )
                        )
            )
            : null
        ),
        selection === null || selectedEntry === undefined || stylePanel === null
          ? null
          : h('div', {
            className: 'md-selection-panel',
            ref: stylePanelRef,
            style: { left: `${stylePanel.x}px`, top: `${stylePanel.y}px` },
          },
            h('div', {
              className: 'md-selection-head',
              title: format('selectionPanelDragHint'),
              onPointerDown: beginStylePanelDrag,
              onPointerMove: moveStylePanel,
              onPointerUp: endStylePanelDrag,
              onPointerCancel: endStylePanelDrag,
            },
              h('span', null, format('selectionTitle')),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-selection-close',
                'aria-label': format('previewClose'), title: format('previewClose'),
                onClick: () => { setStylePanel(null); setSelection(null) },
              }, '×')
            ),
            selectedEntry.kind === 'text'
              ? h(NoteStyleControls, { style: selectedEntry, onChange: patchSelection })
              : h(React.Fragment, null,
                h('div', { className: 'md-note-style-row' },
                  h('span', { className: 'md-note-style-label' }, format('annotColor')),
                  penPalette(inverted).map((color, index) => h(KitButton, {
                    key: color,
                    type: 'button',
                    className: 'md-note-color',
                    style: { background: color },
                    'data-on': (index === 0 ? isMonoInk(selectedEntry.color) : (selectedEntry.color ?? '#e0554a') === color) ? 'true' : undefined,
                    'aria-label': color,
                    onClick: () => patchSelection({ color }),
                  })),
                  h(ColorFieldButton, {
                    value: selectedEntry.color,
                    inline: true,
                    onChange: color => patchSelection({ color }),
                  })
                ),
                h('div', { className: 'md-note-style-row' },
                  h('span', { className: 'md-note-style-label' }, format('annotWidthHint')),
                  h('input', {
                    type: 'range', min: 1, max: 40, step: 1,
                    value: selectedEntry.width ?? 2,
                    'aria-label': format('annotWidthHint'),
                    onChange: event => patchSelection({ width: Number(event.target.value) || 2 }),
                  })
                ),
                selectedEntry.kind === 'shape'
                  ? h(React.Fragment, null,
                    h('div', { className: 'md-note-style-row' },
                      h('span', { className: 'md-note-style-label' }, format('fillTitle')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': selectedEntry.fill === undefined || selectedEntry.fill === '' ? 'true' : undefined,
                        onClick: () => patchSelection({ fill: '' }),
                      }, format('fillNone')),
                      ['#f2c94c', '#f28b82', '#aecbfa', '#b7e1cd', '#ffffff'].map(color => h(KitButton, {
                        key: color,
                        type: 'button',
                        className: 'md-note-color',
                        style: { background: color },
                        'data-on': selectedEntry.fill === color ? 'true' : undefined,
                        'aria-label': color,
                        onClick: () => patchSelection({ fill: color }),
                      })),
                      h(ColorFieldButton, {
                        value: selectedEntry.fill,
                        inline: true,
                        onChange: fill => patchSelection({ fill }),
                      })
                    ),
                    h('div', { className: 'md-note-style-row' },
                      h('span', { className: 'md-note-style-label' }, format('fillStyleTitle')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': selectedEntry.fillStyle !== 'solid' ? 'true' : undefined,
                        onClick: () => patchSelection({ fillStyle: 'hachure' }),
                      }, format('fillHachure')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': selectedEntry.fillStyle === 'solid' ? 'true' : undefined,
                        onClick: () => patchSelection({ fillStyle: 'solid' }),
                      }, format('fillSolid'))
                    ),
                    h('div', { className: 'md-note-style-row' },
                      h('span', { className: 'md-note-style-label' }, format('strokeStyleTitle')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': (selectedEntry.strokeStyle ?? 'solid') === 'solid' ? 'true' : undefined,
                        onClick: () => patchSelection({ strokeStyle: 'solid' }),
                      }, format('styleSolid')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': selectedEntry.strokeStyle === 'dashed' ? 'true' : undefined,
                        onClick: () => patchSelection({ strokeStyle: 'dashed' }),
                      }, format('styleDashed')),
                      h(KitButton, {
                        type: 'button', className: 'md-note-style-btn',
                        'data-on': selectedEntry.strokeStyle === 'dotted' ? 'true' : undefined,
                        onClick: () => patchSelection({ strokeStyle: 'dotted' }),
                      }, format('styleDotted'))
                    )
                  )
                  : null
              ),
            h('div', { className: 'md-note-style-row' },
              h('span', { className: 'md-note-style-label' }, format('opacityTitle')),
              h('input', {
                type: 'range', min: 0.2, max: 1, step: 0.05,
                value: selectedEntry.opacity ?? 1,
                'aria-label': format('opacityTitle'),
                onChange: event => patchSelection({ opacity: Number(event.target.value) }),
              }),
              h('span', { className: 'md-note-size-value' }, `${Math.round((selectedEntry.opacity ?? 1) * 100)}%`)
            ),
            h('div', { className: 'md-selection-actions' },
              h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: duplicateSelection }, format('duplicateSelection')),
              h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: () => reorderSelection(true) }, format('bringFront')),
              h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: () => reorderSelection(false) }, format('sendBack'))
            ),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-selection-delete',
              onClick: deleteSelection,
            }, format('selectionDelete'))
          )
      ))
      // The blank sheet is a split-pane tab now (P1.5b): the single reader only
      // owns the PDF column, so the shell no longer hosts a second column.
      return h('div', { className: 'md-reader-shell' }, readerPane)
    }

export {
  ReaderView,
}
