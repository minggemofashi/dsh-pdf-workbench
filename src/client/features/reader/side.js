/**
 * The right column's chapter preview: the same page box, marks and translation
 * as the reader, in a pane that rides beside the conversation. Page state comes
 * from `./state.js` and the pane reports through the three writers there, so
 * the two views never disagree about the page.
 * @module dsh-pdf-workbench/client/features/reader/side
 */

import React from 'react'
import { SHAPE_TOOLS, createInkGestures } from '../blanks/blanks.js'
import { setSnipClip } from '../blanks/snip-clipboard.js'
import { NOTE_SIZES, NoteEditor, NoteStyleControls, PenStyleControls, applyNote, inkEraseReach, isMonoInk, penPalette } from '../ink/controls.js'
import { InkMarks, ShapeMark, StaticInk, paperInkColor } from '../ink/marks.js'
import { TRANSLATED_DOCUMENT, createAnnotationStore, useInkEditorState } from '../ink/state.js'
import { translateEntry } from '../ink/translate.js'
import { NoteViewButton } from '../notes/view.js'
import { createQuestionCommitting, questionRedoDepth, questionUndoDepth, redoQuestionEdit, undoQuestionEdit } from '../questions/history.js'
import { createQuestionId, nextQuestionNumber } from '../questions/ids.js'
import { addQuestionToChat } from '../questions/inject.js'
import { QuestionMarks, loadChapterQuestions } from '../questions/questions.js'
import { addressAtPage, readCachedChapterSource, readChapterSource } from './address.js'
import { IndexDrawer } from './index-drawer.js'
import { DiagPanel, FallbackMenu, PAPER_ICON_MOON, PAPER_ICON_SUN, TOOL_LABELS, useDiag } from './chrome.js'
import { EnhanceDefs, enhActive, useChapterEnhance } from './enhance.js'
import { boxesIntersect, entryBounds, forwardWheel, maskPageImage, offPageExtent } from './geometry.js'
import { ERASER_ICON, SNIP_ICON, annotIcon } from './icons.js'
import { MaskBoxes } from './masks.js'
import { OverlayTextLayer, overlayTextPageOk } from './overlay.js'
import { reportChapterPage, setChapterCount, setChapterPage, useChapterView } from './state.js'
import { PdfTextSelectLayer } from './text-select.js'
import { cropPdfSnip, snipRectOf } from './snip.js'
import { bumpAnnotRev, syncChapterAnnotations } from './sync.js'
import { PdfViewer, PlaneBounds, applyScalePreview, captureGhostSlots, captureViewportAnchor, createPlane, expandPlaneMargin, restoreGhostSlots, restoreViewportAnchor, scaleGhostSlots, usePlaneMargins } from './view.js'
import { ZOOM_SETTLE_MS, applyPageZoom, createZoomGesture } from './page.js'
import { markProgrammaticScroll } from './scroll-intent.js'
import { openHostSession, requestDeskOpen, requestDeskSession, useArchivedIds } from '../sessions/host.js'
import { SESSION_TITLE, parseSessionTitle, useSessionList } from '../sessions/state.js'
import { HIGHLIGHT_OPACITY } from '../settings/highlight.js'
import { useInkStyle } from '../settings/ink-style.js'
import { readGlobalMode, writeGlobalMode } from '../settings/mode.js'
import { nextPaperMode, usePaperMode } from '../settings/prefs.js'
import { shortcutActionOf } from '../settings/shortcuts.js'
import { refreshTranslationFacts, useTranslationFacts } from '../translation/facts.js'
import { errorText, request } from '../../shared/api.js'
import { ROUGHNESS_KEY, SIDE_TOOLBAR_KEY, readTranslateMode, writeTranslateMode } from '../../shared/storage-keys.js'
import { chapterKey, chapterPdfUrl } from '../../shared/chapter.js'
import { sharedDocuments } from '../../shared/documents.js'
import { chapterEditKind } from '../../shared/edit-kind.js'
import { inkHit, inkPointOfFree, inkReach } from '../../shared/geometry.js'
import { KitButton, KitInput, KitSelect } from '../../shared/kit.js'
import { format, useT } from '../../shared/locale.js'
import { PaperInvertProvider } from '../../shared/paper.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { clientContext } from '../../shared/plugin-context.js'
import { h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { CHAT_SLOTS } from '../../shared/session-modes.js'
import { SIDE_MENU_KIND, sideMenuProviders, sideTarget } from '../../shared/side-panel.js'
import { trace } from '../../shared/trace.js'
import { readView, subscribeView, syncView } from '../../shared/viewer-bus.js'
import { SPLIT_PANE_SHORTCUT_ACTIONS } from './panel.js'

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

    /**
     * What a split pane tells `SidePdfView` through its tab hook: nothing. The
     * right column reads its document from the host tab; a pane is told by
     * `props.pane` instead, and both roles still call the same hook slot so the
     * hook order inside the viewer never depends on how it was mounted.
     */
    const PANE_TAB_INFO = { 'tab': { contentId: '', navigation: {}, visible: true } }

    /**
     * The tab hook a split pane passes in: a constant, hook-free record.
     * @returns {{ tab: { contentId: string, navigation: object, visible: boolean } }} the empty tab.
     */
    function usePaneInfo() {
      return PANE_TAB_INFO
    }

    // 2026-12-17: the pane toolbar folds with a short, compositor-only FLIP.
    // While `data-motion` is set, the stylesheet lifts the bar over the stage and
    // slides it together with the body; the real layout switches at the two
    // endpoints. The duration stays inside the design system's 200ms cap.
    const SIDE_TOOLBAR_MOTION_MS = 160
    const SIDE_TOOLBAR_EASING = 'cubic-bezier(.22, .61, .36, 1)'
    // `theme.js` gives the hidden stage `padding-top: 32px` (room for the two
    // corner chips), while the shown stage uses 8px. The body's FLIP offset
    // closes this 24px gap so the page's top edge stays continuous.
    const SIDE_STAGE_PAD_DELTA = 24

    /**
     * Whether the OS asks for reduced motion. The motion is skipped in JS
     * rather than merely shortened in CSS: no timer or animation should hold
     * the toolbar in its transient state.
     * @returns {boolean} true when motion should be skipped.
     */
    function prefersReducedMotion() {
      return typeof window !== 'undefined' && window !== null
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    }

    /**
     * The local move one split pane makes for one page/scroll action in the
     * user's shortcut table. Keys resolve to action ids before this rule, so
     * PageUp/PageDown and custom bindings keep working. Continuous mode keeps
     * its existing left/right sideways scroll (other page keys stay inert);
     * single mode turns pages through the pane's own goPage.
     * @param {string} action - shortcut action id.
     * @param {string} key - KeyboardEvent.key.
     * @param {string} mode - the pane's local reading mode.
     * @param {number} page - the pane's current page.
     * @param {number} count - the pane's document page count.
     * @returns {{ kind: 'page', page: number } | { kind: 'scroll', options: object } | null} the local move.
     */
    function paneShortcutIntent(action, key, mode, page, count) {
      if (action === 'prevPage' || action === 'nextPage') {
        if (mode === 'continuous') {
          if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
          return { kind: 'scroll', options: { left: action === 'nextPage' ? 96 : -96, behavior: 'auto' } }
        }
        const current = Math.round(Number(page))
        const limit = Math.round(Number(count))
        if (!Number.isFinite(current) || !Number.isFinite(limit) || limit <= 0) return null
        if (action === 'nextPage') {
          if (current >= limit) return null
          return { kind: 'page', page: current + 1 }
        }
        if (current <= 1) return null
        return { kind: 'page', page: current - 1 }
      }
      if (action === 'scrollUp' || action === 'scrollDown') {
        return { kind: 'scroll', options: { top: action === 'scrollDown' ? 96 : -96, behavior: 'smooth' } }
      }
      return null
    }

    // A group popover narrower than this no longer fits its buttons in a
    // 300–420px column; the clamp moves it left instead.
    const MIN_GROUP_POPOVER_WIDTH = 180

    // The top row's group buttons carry a short title of their own; the group
    // ids stay stable so the anchor logic and tests do not depend on copy. The
    // notes entries are no box any more: they close the marking row.
    const GROUP_LABEL_KEYS = {
      question: 'questionGroup',
      address: 'addressGroup',
    }

    /**
     * Inline placement for the group popover: its left edge sits on the pressed
     * box, its width follows the content, and both stay inside the top row. The
     * row is the popover's containing block (`position: relative`), so the
     * numbers are always relative to the pane — never to `window.innerWidth`.
     * @param {{ left: number, width: number, rowWidth: number } | null} anchor - box measured on the press, or null before one.
     * @returns {object | undefined} the inline style that overrides the row-spanning base rule.
     */
    function groupPopoverStyle(anchor) {
      if (anchor === null) return undefined
      const rowWidth = Math.max(0, anchor.rowWidth)
      const minWidth = Math.max(MIN_GROUP_POPOVER_WIDTH, Math.min(anchor.width, rowWidth))
      const left = Math.max(0, Math.min(anchor.left, rowWidth - minWidth))
      return {
        left: `${left}px`,
        right: 'auto',
        top: 'calc(100% + 4px)',
        width: 'auto',
        maxWidth: `${Math.max(0, rowWidth - left - 4)}px`,
      }
    }

    /**
     * One chapter in the right column: the same document the workbench reader
     * shows, with the reader's page and reading mode, and the page's freehand
     * annotations drawn read-only. Zoom stays local because the column is much
     * narrower than the page.
     *
     * A split pane (P1.3) mounts the same viewer with `props.pane` instead of a
     * host tab: it names its own document (chapter, translated or produced PDF),
     * keeps its page and zoom to itself, and never publishes them to the
     * chapter's shared view. A produced PDF draws and keeps notes here under its
     * own `doc:<file name>` key, the same key the 100% reader uses; its
     * questions and translation wait for P3's session choice (boss 2026-12-10
     * 10:0x).
     * @param {{ useTabInfo: Function, pane?: object, menuKey?: string, onOpenNotebook?: Function, onBilingual?: Function, pages?: string, figureAddon?: boolean }} props - the slot's tab information hook, the pane's document, the split pane's unique menu key, its notebook-tab opener, the split pane's 双语 opener, the document's printed page range and whether the illustration add-on is available.
     * @returns {import('react').ReactElement} the preview.
     */
    function SidePdfView(props) {
      useT()
      const paper = usePaperMode()
      const inverted = paper.inverted
      const paperTitle = `${format('paperInvert')} · ${paperModeLabel(paper.mode)}`
      // A split pane names its document; the right column's preview reads it
      // from the host tab. One viewer, two ways to be told what to open.
      const pane = props.pane ?? null
      const paneMode = pane !== null
      const info = props.useTabInfo()
      const target = paneMode
        ? { bookId: String(pane.bookId ?? ''), code: String(pane.code ?? '') }
        : sideTarget(info.tab.contentId)
      // A restored tab record may carry no navigation yet.
      const navigation = paneMode ? {} : info.tab.navigation ?? {}
      const params = paneMode ? null : navigation.params
      const paneName = paneMode && typeof pane.name === 'string' ? pane.name : ''
      const paneVariant = paneMode && pane.variant === 'translated' ? 'translated' : ''
      const paneKey = paneMode ? `${paneName}|${paneVariant}` : ''
      // A produced PDF is a document of its own: it draws and keeps notes under
      // its own `doc:<file name>` key, the same key the 100% reader uses. Its
      // questions and translation are product-scope features that wait for P3's
      // session choice (boss 2026-12-10 10:0x), so this guard now closes only
      // those doors, not the ink.
      const paneReadOnly = paneMode && paneName !== ''
      // Keyboard shortcuts belong to the focused pane only; two viewers must not
      // both answer Ctrl+Z or Delete.
      const paneFocused = paneMode ? pane.focus !== false : true
      // A pane tells its tab strip where it is: the strip keeps the page per tab
      // so switching documents and coming back lands where the reader was.
      const notifyPanePage = page => {
        if (!paneMode) return
        if (typeof pane.onPageChange === 'function') {
          pane.onPageChange(page)
          return
        }
        if (typeof pane.onPage === 'function') pane.onPage(page)
      }
      const variant = paneMode
        ? paneVariant
        : params !== null && typeof params === 'object' && params.variant === 'translated' ? 'translated' : ''
      const bookId = target === null ? '' : target.bookId
      const code = target === null ? '' : target.code
      // The chapter's printed page range (`11-17`): a split pane hands it in
      // with the document it shows, the right column carries it in the host
      // tab's navigation params. Without one the menu keeps the chapter page.
      const chapterPages = paneMode
        ? (typeof props.pages === 'string' ? props.pages : '')
        : (params !== null && typeof params === 'object' && typeof params.pages === 'string' ? params.pages : '')
      // The shared menu holds one live action provider per key. The right
      // column is `book:code`; a split pane is named by the workspace (its pane
      // index is part of the key), so two panes on one chapter never overwrite
      // each other's menu and every row runs against the pane it was opened in.
      const menuKey = paneMode
        ? (typeof props.menuKey === 'string' && props.menuKey !== '' ? props.menuKey : `pane:${bookId}:${code}`)
        : `${bookId}:${code}`
      const [sideEnhance, setSideEnhance] = useChapterEnhance(bookId, code)
      // The chapter's shared state, for the diagnostic overlay.
      const storeView = useChapterView(bookId, code)
      const diag = useDiag()
      const revision = navigation.revision ?? 0
      // The chapter's conversations, for the 提取/答疑/习题 jumps.
      const sessionList = useSessionList()
      const archivedIds = useArchivedIds()
      const [doc, setDoc] = useState(null)
      const [count, setCount] = useState(0)
      const [page, setPage] = useState(1)
      const [jump, setJump] = useState(0)
      const [mode, setMode] = useState(() => (readGlobalMode() === 'continuous' ? 'continuous' : 'single'))
      // The shared mode this column last adopted. The reader's canvas mode is
      // shown here as one page, and is not written back as `single`.
      const modeAdopted = useRef(null)
      // One writer for the reading mode: the global preference follows every
      // change, so single/continuous is the same in the reader and this column.
      // A split pane keeps its own mode: two panes may read differently, and
      // neither may rewrite the other's preference.
      const changeMode = next => {
        if (next !== 'single' && next !== 'continuous') return
        modeAdopted.current = next
        if (!paneMode) writeGlobalMode(next)
        setMode(next)
      }
      // Zoom: the column auto-fits by default and follows its own width. A manual
      // zoom (buttons or menu) leaves auto-fit, and following the reader's zoom is
      // an explicit third mode; all three resolve to one concrete scale.
      const [autoFit, setAutoFit] = useState(true)
      const [follow, setFollow] = useState(false)
      const [manualScale, setManualScale] = useState(null)
      const [followScale, setFollowScale] = useState(null)
      // Page-1 width at scale 1 and the stage's content width: the fit inputs.
      const [baseWidth, setBaseWidth] = useState(0)
      const [stageWidth, setStageWidth] = useState(0)
      const [sideFitCommit, setSideFitCommit] = useState(0)
      // What the tab was opened with, then what the reader switched to. The
      // chapter's shared view already knows, so the first load is the right
      // file instead of loading the source and reloading a moment later.
      // Whole-page cover: this preview paints the translated file too. The mode
      // is local to this pane; the reader publishes no such shared state.
      const [cover, setCover] = useState(false)
      const [shownVariant, setShownVariant] = useState(() => {
        const shared = bookId === '' || code === '' ? {} : readView(bookId, code)
        return shared.variant === 'translated' || variant === 'translated' ? 'translated' : ''
      })
      // What this pane actually paints: the cover always asks for the translated
      // file, while the box view keeps following the reader's variant.
      const docVariant = cover ? 'translated' : shownVariant
      // Page marks live in one shared store: the reader writes the same keys.
      // A produced PDF keeps its ink under its own document key (v1.8.0 rule),
      // and so does the translated variant: it reflows, so its page N is not the
      // chapter's page N. The document key follows what this pane actually
      // paints (`docVariant`), not just how the tab was opened. Marks made before
      // this rule (`:right` from the old bilingual column, or chapter keys from
      // the translated view) are read as a fallback; the first edit lands on the
      // document's own key.
      const inkDocument = paneMode
        ? (paneVariant === 'translated' ? TRANSLATED_DOCUMENT : paneName)
        : (docVariant === 'translated' ? TRANSLATED_DOCUMENT : '')
      const inkLegacy = useMemo(() => {
        if (inkDocument !== TRANSLATED_DOCUMENT) return undefined
        return (kind, page) => (kind === 'annots'
          ? [`pdfdesk:annots:${bookId}:${code}:${page}:right`, `pdfdesk:annots:${bookId}:${code}:${page}`]
          : [`pdfdesk:masks:${bookId}:${code}:${page}`])
      }, [inkDocument, bookId, code])
      const inkStore = useMemo(
        () => createAnnotationStore(bookId, code, 'side', inkDocument, inkLegacy),
        [bookId, code, inkDocument, inkLegacy],
      )
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      // A rebuild the reader already announced is part of the first load: the
      // preview must not fetch the old file and reload a moment later.
      const [docRev, setDocRev] = useState(() => {
        const shared = bookId === '' || code === '' ? {} : readView(bookId, code)
        return typeof shared.docRev === 'number' && shared.docRev > 0 ? shared.docRev : 0
      })
      const [annotRev, setAnnotRev] = useState(0)
      // The overlay/translated page the boxes reveal; loaded only when a box exists.
      const [maskDoc, setMaskDoc] = useState(null)
      const maskClaim = useRef(null)
      // Which `book|code|rev` the mask document belongs to, so a page change does
      // not reload it; `maskLoading` marks the same key while its load is running.
      const maskReady = useRef('')
      const maskLoading = useRef('')
      // Publishing starts only after the opening view has been adopted, so the
      // first render cannot push a default page 1 over the reader's page.
      const [started, setStarted] = useState(false)
      // The toolbar can be hidden for a cleaner page: the preference is global
      // (this is about looks, not about one chapter).
      const [toolsHidden, setToolsHidden] = useState(() => {
        try {
          return window.localStorage.getItem(SIDE_TOOLBAR_KEY) === '0'
        } catch {
          return false
        }
      })
      // 2026-12-17: `toolsHidden` remains the settled state (and what the menu
      // reads); while `toolsMotion` is non-null the bar is still mounted and
      // moves only by transform. The stylesheet clips the root only for this
      // short window, so the group popovers and notes panel are not cut at rest.
      const [toolsMotion, setToolsMotion] = useState(null)
      const sideMotion = useRef({ timer: 0, animations: [], restoreFocus: false })
      const sideBarRef = useRef(null)
      const sideBodyRef = useRef(null)
      // `menuActions` is memoized and calls toggleTools without rebuilding on
      // every toolbar change; the refs keep that stale closure reading the
      // latest settled/motion state (the old functional update was safe there).
      const toolsHiddenRef = useRef(toolsHidden)
      const toolsMotionRef = useRef(toolsMotion)
      toolsHiddenRef.current = toolsHidden
      toolsMotionRef.current = toolsMotion
      const toggleTools = () => {
        // A second press during the 160ms move is ignored; ignoring it beats
        // stacking two animations or committing the old target halfway.
        if (toolsMotionRef.current !== null) return
        const next = !toolsHiddenRef.current
        // Persist the intent now: closing the tab during the move must still
        // remember the new toolbar preference.
        try {
          window.localStorage.setItem(SIDE_TOOLBAR_KEY, next ? '0' : '1')
        } catch {
          // storage unavailable: the choice lasts for this tab only
        }
        // A moving bar cannot keep its anchored layers open: the root clips
        // during motion and the panels would otherwise be left behind when the
        // bar lands. Close them before the first frame.
        if (next) {
          setOpenGroup(null)
          setNotesPanel({ owner: '', name: null })
          const active = typeof document === 'undefined' ? null : document.activeElement
          sideMotion.current.restoreFocus = active !== null && active !== undefined
            && typeof active.closest === 'function' && active.closest('.md-side') !== null
        } else {
          sideMotion.current.restoreFocus = false
        }
        if (prefersReducedMotion()) {
          setToolsHidden(next)
          return
        }
        setToolsMotion(next ? 'closing' : 'opening')
      }
      // The top toolbar row folds its less-used controls into group boxes: one
      // box is open at a time, and it closes on a second press, an outside
      // press, Escape, or when the whole bar is hidden.
      const [openGroup, setOpenGroup] = useState(null)
      // The notes entries live on a row of their own; one of their three panels
      // is open at a time (boss 2026-12-11 15:5x). The row owns this state so
      // the panels cannot cover each other. The value remembers which chapter
      // and document it belongs to, so the first render after a switch already
      // reads as closed (a stale `task` must never auto-start a new chapter's
      // job before the reset effect runs).
      const [notesPanel, setNotesPanel] = useState({ owner: '', name: null })
      // The review entry re-probes its due count after a panel action; a bump
      // remounts it so the badge is not stale.
      // Where the pressed box sits in the top row, measured on the press: the
      // popover opens under that box (boss 2026-12-11 08:2x), not as a strip
      // across the whole row. `rowWidth` keeps it inside a narrow split pane.
      const [groupAnchor, setGroupAnchor] = useState(null)
      useEffect(() => {
        if (openGroup === null) return undefined
        const close = event => {
          if (event.type === 'keydown') {
            if (event.key !== 'Escape') return
          } else if (event.target !== null && event.target !== undefined
            && typeof event.target.closest === 'function'
            && (event.target.closest('.md-side-groupbox') !== null
              || event.target.closest('.md-side-popover') !== null
              // The address chip portals its menu to <body>: that menu is part
              // of this popover's content, and a press inside it must reach the
              // chip before the popover closes under it.
              || event.target.closest('.md-address-menu') !== null)) {
            return
          }
          setOpenGroup(null)
        }
        window.addEventListener('pointerdown', close)
        window.addEventListener('keydown', close)
        return () => {
          window.removeEventListener('pointerdown', close)
          window.removeEventListener('keydown', close)
        }
      }, [openGroup])
      useEffect(() => {
        if (toolsHidden) {
          setOpenGroup(null)
          setNotesPanel({ owner: '', name: null })
        }
      }, [toolsHidden])
      // Another chapter or document starts with every notes panel closed: the
      // owner check above already reads as closed on that render, and this
      // effect drops the stale record.
      useEffect(() => {
        setNotesPanel({ owner: '', name: null })
      }, [bookId, code, paneKey])
      // Annotation and box editing: this end edits too, so both the tool and the
      // in-progress shapes live here and the shared counter tells the reader.
      const [tool, setTool] = useState('')
      // The shared plane is the same object in both panes: same margins, same
      // edge, same "+" handles, same writable area outside the page.
      const planeMargins = usePlaneMargins()
      const plane = createPlane(planeMargins)
      const [sidePan, setSidePan] = useState({ x: 0, y: 0 })
      const [sideExpanded, setSideExpanded] = useState(0)
      useEffect(() => { setSidePan({ x: 0, y: 0 }); setSideExpanded(0) }, [bookId, code, docVariant, mode])
      const expandSidePlane = side => {
        expandPlaneMargin(side)
        setSideExpanded(value => value + 1)
        const shift = 24
        setSidePan(current => ({
          x: side === 'left' ? current.x + shift : side === 'right' ? current.x - shift : current.x,
          y: side === 'top' ? current.y + shift : side === 'bottom' ? current.y - shift : current.y,
        }))
      }
      // Question marks: the same chapter data the reader and the chapter list
      // show. Creating one here saves it and (optionally) appends the line to
      // the conversation this column belongs to.
      const [questions, setQuestions] = useState([])
      const questionsRef = useRef([])
      const questionsNext = useRef(1)
      // The reader writes the same chapter stack; a redraw after an undo is
      // what keeps this pane's toolbar in step with it.
      const [, bumpQuestionEdits] = useState(0)
      const [questionRev, setQuestionRev] = useState(0)
      const [questionFlash, setQuestionFlash] = useState('')
      const seenQuestionRev = useRef(0)
      // The page number turns into an input on click: `window.prompt` does not
      // exist in DSH Desktop, so the menu's "go to page" used to do nothing.
      const [gotoOpen, setGotoOpen] = useState(false)
      // The in-panel fallback menu, at a viewport point, used only when the
      // shared context menu service is not available.
      const [fallbackMenu, setFallbackMenu] = useState(null)
      const gotoInput = useRef(null)
      useEffect(() => {
        // A toolbar opened through the goto menu is moving for its first 160ms;
        // wait for the FLIP to land (and lose inert) before focusing its input.
        if (!gotoOpen || toolsMotion !== null) return
        const node = gotoInput.current
        if (node === null) return
        node.focus()
        try {
          node.select()
        } catch {
          // focus alone is enough
        }
      }, [gotoOpen, toolsMotion])
      const [maskDraft, setMaskDraft] = useState(null)
      // The note being typed in the preview; `index` is its slot in `strokes`,
      // or -1 for one that does not exist yet. The text itself stays inside the
      // editor until saved (`noteText` is what a save reads).
      // Defaults for the next note; the toolbar's text menu edits this, or the
      // open draft when there is one.
      // Tool defaults and the hover settings panel for the side rail.
      // The same one global style record the reader and blank sheets use: ink,
      // width, highlighter form/ink/width and eraser pad are shared live.
      const [sideInkStyle, setSideInkStyle] = useInkStyle()
      const sideColor = sideInkStyle.penColor
      const sideWidth = sideInkStyle.penWidth
      const setSideColor = value => setSideInkStyle({ penColor: value })
      const setSideWidth = value => setSideInkStyle({ penWidth: value })
      const sideEraseSize = sideInkStyle.eraseSize
      const setSideEraseSize = value => setSideInkStyle({ eraseSize: value })
      // The highlighter form of the same pen.
      const sideHighlight = sideInkStyle.highlight
      const sideHighlightColor = sideInkStyle.highlightColor
      const sideHighlightWidth = sideInkStyle.highlightWidth
      const setSideHighlight = value => setSideInkStyle({ highlight: value === true })
      const setSideHighlightColor = value => setSideInkStyle({ highlightColor: value })
      const setSideHighlightWidth = value => setSideInkStyle({ highlightWidth: value })
      const [sidePanel, setSidePanel] = useState(false)
      const [sidePanelTool, setSidePanelTool] = useState('')
      const [sideAnchor, setSideAnchor] = useState(null)
      const sidePanelTimer = useRef(null)
      const sideCloseTimer = useRef(null)
      const beginSidePanel = (element, toolId) => {
        if (sideCloseTimer.current !== null) {
          clearTimeout(sideCloseTimer.current)
          sideCloseTimer.current = null
        }
        setSidePanelTool(toolId)
        const wrap = element.closest('.md-rail-wrap')
        if (wrap !== null) {
          const button = element.getBoundingClientRect()
          const box = wrap.getBoundingClientRect()
          setSideAnchor(button.top - box.top + button.height / 2)
        }
        if (sidePanel) return
        if (sidePanelTimer.current !== null) clearTimeout(sidePanelTimer.current)
        sidePanelTimer.current = setTimeout(() => setSidePanel(true), 400)
      }
      const leaveSidePanel = () => {
        if (sidePanelTimer.current !== null) clearTimeout(sidePanelTimer.current)
        sidePanelTimer.current = null
        if (sideCloseTimer.current !== null) clearTimeout(sideCloseTimer.current)
        sideCloseTimer.current = setTimeout(() => setSidePanel(false), 800)
      }
      const keepSidePanel = () => {
        if (sideCloseTimer.current !== null) {
          clearTimeout(sideCloseTimer.current)
          sideCloseTimer.current = null
        }
      }
      useEffect(() => () => {
        if (sidePanelTimer.current !== null) clearTimeout(sidePanelTimer.current)
        if (sideCloseTimer.current !== null) clearTimeout(sideCloseTimer.current)
      }, [])
      const sideRailTool = (id, labelKey, path, disabled, hint) => h(KitButton, {
        type: 'button',
        className: 'md-rail-btn',
        // A produced PDF may draw its own notes here (boss 2026-12-10 10:0x):
        // only the product-scope doors (questions, translation boxes) stay grey
        // until P3's session choice lands.
        disabled: disabled === true || (paneReadOnly && (id === 'question' || id === 'mask')),
        'aria-pressed': tool === id ? 'true' : 'false',
        title: typeof hint === 'string' && hint !== '' ? hint : format(labelKey),
        'aria-label': format(labelKey),
        onPointerEnter: event => beginSidePanel(event.currentTarget, id),
        onClick: () => toggleTool(id),
      }, annotIcon(path))
      const noteSeq = useRef(0)
      const noteText = useRef('')
      const draftRef = useRef(null)
      const maskDraftRef = useRef(null)
      const maskStartRef = useRef(null)
      // Region copy in the preview: one draft, one async crop token and the
      // document the drag started on (a page/document/tool change cancels it).
      const [snipDraft, setSnipDraft] = useState(null)
      const snipDraftRef = useRef(null)
      const snipTokenRef = useRef(0)
      // The layer that owns the snip drag; pointer capture is taken on it so a
      // drag across the rail keeps receiving moves and its release.
      const snipLayerRef = useRef(null)
      // The latest pointOf for the window-level fallback (the effect below is
      // registered once, while plane/margins can change between renders).
      const pointOfRef = useRef(null)
      // The preview may sit inside a split pane whose host context-menu toast
      // is unavailable; one short line in the body makes copy success/failure
      // visible in every mount.
      const [snipNotice, setSnipNotice] = useState('')
      const snipNoticeTimer = useRef(null)
      const notifySnip = useCallback(text => {
        setSnipNotice(text)
        if (snipNoticeTimer.current !== null) window.clearTimeout(snipNoticeTimer.current)
        snipNoticeTimer.current = window.setTimeout(() => {
          snipNoticeTimer.current = null
          setSnipNotice('')
        }, 4000)
      }, [])
      useEffect(() => () => {
        if (snipNoticeTimer.current !== null) window.clearTimeout(snipNoticeTimer.current)
      }, [])
      const docRef = useRef(doc)
      docRef.current = doc
      const boxRef = useRef(null)
      const boxSize = useRef({ width: 400, height: 600 })
      // Same rule as the reader: the box is measured once per gesture, never on
      // every pointermove (which would force a layout mid-drag).
      const sideGestureRect = useRef(null)
      const captureSideRect = () => {
        const node = boxRef.current
        if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') {
          sideGestureRect.current = null
          return
        }
        const rect = node.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) {
          sideGestureRect.current = null
          return
        }
        sideGestureRect.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        boxSize.current = { width: rect.width, height: rect.height }
      }
      const seenAnnotRev = useRef(0)
      const sideRoot = useRef(null)
      // The preview's tool row wraps on a narrow pane; the side rail's lane has
      // to start below the measured row, not at the old fixed 44px. With the
      // row hidden, 44px keeps the lane clear of the "⋯" handle.
      useEffect(() => {
        const node = sideRoot.current
        if (node === null) return undefined
        const measure = () => {
          const bar = node.querySelector('.md-side-bar')
          node.style.setProperty('--pdf-side-rail-top', `${bar === null ? 44 : bar.offsetHeight}px`)
        }
        if (typeof ResizeObserver !== 'function') {
          measure()
          return undefined
        }
        const observer = new ResizeObserver(measure)
        const bar = node.querySelector('.md-side-bar')
        if (bar !== null) observer.observe(bar)
        measure()
        return () => observer.disconnect()
      }, [toolsHidden])
      // 2026-12-17: the toolbar fold/unfold is a compositor-only FLIP. While
      // data-motion is set, .md-side-bar is position:absolute at the top (its
      // inline style below) and .md-side-body fills the pane; both are shifted
      // with transforms so the page moves with the bar. The real layout
      // switches at the endpoints, where the offsets equal the before/after
      // geometry, including the 24px top-padding difference between the shown
      // and hidden stage. Measure in useLayoutEffect so the first transformed
      // frame is painted before the browser can show the endpoint layout.
      useLayoutEffect(() => {
        const motion = sideMotion.current
        const bar = sideBarRef.current
        const body = sideBodyRef.current
        const clearInline = node => {
          if (node === null || node === undefined) return
          node.style.removeProperty('transform')
          node.style.removeProperty('transition')
          node.style.removeProperty('will-change')
        }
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
        if (toolsMotion === null) {
          cancelMotion()
          clearInline(bar)
          clearInline(body)
          // Returning focus from the just-unmounted hide button keeps keyboard
          // users on the one-press restore control instead of <body>.
          if (motion.restoreFocus) {
            motion.restoreFocus = false
            const root = sideRoot.current
            const quick = root === null ? null : root.querySelector('.md-side-quick')
            const active = typeof document === 'undefined' ? null : document.activeElement
            if (toolsHidden && quick !== null && quick !== undefined
              && typeof quick.focus === 'function'
              && (active === null || active === undefined
                || active === document.body || active === document.documentElement)) {
              try { quick.focus({ preventScroll: true }) } catch { quick.focus() }
            }
          }
          return undefined
        }
        cancelMotion()
        const opening = toolsMotion === 'opening'
        let disposed = false
        const settle = () => {
          if (disposed) return
          disposed = true
          if (motion.timer !== 0) {
            window.clearTimeout(motion.timer)
            motion.timer = 0
          }
          setToolsHidden(!opening)
          setToolsMotion(null)
        }
        if (bar === null || body === null
          || typeof bar.animate !== 'function' || typeof body.animate !== 'function') {
          settle()
          return undefined
        }
        let barHeight = 0
        try { barHeight = bar.getBoundingClientRect().height } catch { barHeight = 0 }
        // The two endpoints are expressed with the shown stage padding (8px):
        // hidden sits above the visible pane (bar -B, body 24), shown is in
        // place (bar 0, body B). See SIDE_STAGE_PAD_DELTA for the 24px.
        const from = opening
          ? { bar: -barHeight, body: SIDE_STAGE_PAD_DELTA }
          : { bar: 0, body: barHeight }
        const to = opening
          ? { bar: 0, body: barHeight }
          : { bar: -barHeight, body: SIDE_STAGE_PAD_DELTA }
        const options = { duration: SIDE_TOOLBAR_MOTION_MS, easing: SIDE_TOOLBAR_EASING, fill: 'both' }
        try {
          const barAnimation = bar.animate([
            { transform: `translate3d(0, ${from.bar}px, 0)` },
            { transform: `translate3d(0, ${to.bar}px, 0)` },
          ], options)
          motion.animations.push(barAnimation)
          const bodyAnimation = body.animate([
            { transform: `translate3d(0, ${from.body}px, 0)` },
            { transform: `translate3d(0, ${to.body}px, 0)` },
          ], options)
          motion.animations.push(bodyAnimation)
          // The timer is the fallback for a hidden tab / rejected promise;
          // the animations are cancelled on unmount and when the endpoint is
          // committed, never left filling the final frame.
          motion.timer = window.setTimeout(settle, SIDE_TOOLBAR_MOTION_MS + 80)
          Promise.all([barAnimation.finished, bodyAnimation.finished]).then(settle, () => {})
        } catch {
          settle()
          return undefined
        }
        return () => {
          disposed = true
          cancelMotion()
        }
      }, [toolsMotion, toolsHidden])
      const stage = useRef(null)
      const slots = useRef(new Map())
      const visibleTimer = useRef(null)
      const jumping = useRef(false)
      const jumpTimers = useRef([])
      const fitAnchorFrame = useRef(0)
      const jumpHoldTimer = useRef(0)
      // Exact viewport anchor for every zoom/fit/follow change, plus the ghost
      // slots and gesture engine for the interactive zoom preview.
      const zoomAnchor = useRef(null)
      const zoomGhosts = useRef([])
      const zoomGestureRef = useRef(null)
      const zoomShown = useRef(1)
      const followRef = useRef(false)
      const autoFitRef = useRef(true)
      const manualScaleRef = useRef(null)
      const autoScaleRef = useRef(1)
      const captureSideAnchorRef = useRef(null)
      const sideFitAnchor = useRef(null)
      const clearJumpTimers = useCallback(() => {
        for (const timer of jumpTimers.current) window.clearTimeout(timer)
        jumpTimers.current = []
        if (jumpHoldTimer.current !== 0) {
          window.clearTimeout(jumpHoldTimer.current)
          jumpHoldTimer.current = 0
        }
        if (fitAnchorFrame.current !== 0) {
          window.cancelAnimationFrame(fitAnchorFrame.current)
          fitAnchorFrame.current = 0
        }
      }, [])
      // A scale change may end without a committed render (zoom at a limit,
      // stage gone); never leave page reporting suppressed forever.
      const holdSideJumping = useCallback(() => {
        jumping.current = true
        if (jumpHoldTimer.current !== 0) window.clearTimeout(jumpHoldTimer.current)
        jumpHoldTimer.current = window.setTimeout(() => {
          jumpHoldTimer.current = 0
          jumping.current = false
        }, 1200)
      }, [])
      const pageRef = useRef(1)
      // The page the document can paint, read by the subscription which runs in
      // a stale-count closure otherwise.
      const countRef = useRef(0)
      pageRef.current = page
      // The same editing state the reader uses: lists, drafts, the note and the
      // history. The write path is inside the hook.
      const inkEditor = useInkEditorState({
        inkStore,
        pageRef,
        editKey: chapterKey(bookId, code),
        pageNumber: page,
        onRev: rev => { seenAnnotRev.current = rev },
      })
      const {
        strokes, setStrokes, strokesRef,
        masks, setMasks, masksRef,
        selection, setSelection,
        draftStroke, setDraftStroke,
        shapeDraft, setShapeDraft,
        noteEdit, setNoteEdit,
        noteStyle, setNoteStyle,
        erasing: erasingRef,
        inkRev,
        bumpHistory,
        saveAnnots: commitStrokes,
        saveMasks: commitMasks,
        restorePage,
        undoPage,
        redoPage,
        historyCounts,
      } = inkEditor
      // Preview selection: the same hand/pen tools as the reader, plus a
      // marquee that picks a mark on this page so it can be moved or deleted.
      const [sideDrag, setSideDrag] = useState(null)
      const [sideMarquee, setSideMarquee] = useState(null)
      const [sideTextDraft, setSideTextDraft] = useState(null)
      // Same click-vs-drag rule as the reader: a press selects the note under
      // it, a drag draws a new box through it.
      const sideTextHitRef = useRef(-1)
      const sideBasePanNeeds = offPageExtent(strokes)
      const sidePanNeeds = sideExpanded === 0
        ? sideBasePanNeeds
        : {
          top: Math.max(sideBasePanNeeds.top, planeMargins.top),
          bottom: Math.max(sideBasePanNeeds.bottom, planeMargins.bottom),
        }
      const noteEditRef = useRef(null)
      noteEditRef.current = noteEdit
      strokesRef.current = strokes
      masksRef.current = masks
      countRef.current = count
      // What this document can paint: the chapter's page stays the source of
      // truth, a translated file with a different count only clamps the render.
      const displayPage = count > 0 ? Math.min(count, page) : page
      const displayPageRef = useRef(displayPage)
      displayPageRef.current = displayPage
      const sessionListRef = useRef(sessionList)
      const archivedRef = useRef(archivedIds)
      sessionListRef.current = sessionList
      archivedRef.current = archivedIds

      // Start where the reader is; the opener's page is the fallback for a tab
      // restored before either end has published anything. A split pane starts
      // where its own tab left off: pages never travel through the chapter's
      // shared view there, so the pane is the only owner of its page.
      useEffect(() => {
        if (paneMode) {
          const wanted = Number(pane.page)
          setPage(Number.isFinite(wanted) && wanted > 0 ? Math.round(wanted) : 1)
          setJump(value => value + 1)
          setStarted(true)
          return
        }
        const shared = bookId === '' || code === '' ? {} : readView(bookId, code)
        const wanted = params !== null && typeof params === 'object' ? Number(params.page) : NaN
        const fromBus = typeof shared.page === 'number' && shared.page > 0 ? shared.page : NaN
        const start = Number.isFinite(fromBus)
          ? fromBus
          : Number.isFinite(wanted) && wanted > 0 ? Math.round(wanted) : 1
        setPage(Math.max(1, start))
        setJump(value => value + 1)
        if (typeof shared.scale === 'number') setFollowScale(shared.scale)
        if (shared.mode === 'single' || shared.mode === 'continuous') setMode(shared.mode)
        if (typeof shared.docRev === 'number' && shared.docRev > 0) setDocRev(shared.docRev)
        setShownVariant(shared.variant === 'translated' || variant === 'translated' ? 'translated' : '')
        setStarted(true)
      }, [revision, bookId, code, paneMode, paneKey])

      // The document itself: the reader's route, the reader's revision.
      useEffect(() => {
        if (bookId === '' || code === '') {
          setPhase('error')
          setError(format('sideForeign'))
          return undefined
        }
        let cancelled = false
        let claim = null
        setPhase('loading')
        setError('')
        void (async () => {
          try {
            const lib = await loadPdfjs()
            if (cancelled) return
            // The chapter's URL is the reader's URL: when the reader still has
            // this file open, the preview joins its document (no second
            // download, no second worker, no second parse).
            const url = chapterPdfUrl(bookId, code, { name: paneName, variant: docVariant, rev: docRev })
            claim = await sharedDocuments.claim(url, () => lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() }))
            if (cancelled) {
              claim.release()
              claim = null
              return
            }
            const loaded = claim.doc
            setDoc(loaded)
            setCount(loaded.numPages || 0)
            // The page is the chapter's, not this file's: a translated file with
            // fewer pages must not shrink the chapter's page (the render clamps
            // to what this document actually has). A source file may vouch for
            // the chapter's page count when the reader has not loaded yet; a
            // split pane's document is its own, so it must not publish a count
            // into the chapter's shared view.
            if (!paneMode && docVariant !== 'translated' && bookId !== '' && code !== '') {
              setChapterCount(bookId, code, loaded.numPages || 0, 'side')
            }
            setPhase('ready')
          } catch (failure) {
            if (cancelled) return
            const name = failure !== null && failure !== undefined ? String(failure.name) : ''
            if (name === 'AbortException' || name === 'RenderingCancelledException') return
            setPhase('error')
            setError(errorText(failure))
          }
        })()
        return () => {
          cancelled = true
          if (claim !== null) {
            claim.release()
            claim = null
          }
        }
      }, [bookId, code, docVariant, docRev, paneName])

      // The page's annotations: the reader's storage is the single source.
      useEffect(() => {
        if (bookId === '' || code === '') return
        setStrokes(inkStore.readList('annots', page))
      }, [inkStore, bookId, code, page, annotRev])

      // The page's overlay boxes: same storage, same keys as the reader. A box
      // is only useful with the translated page inside it, so the second
      // document is loaded on demand (below) and never for a page without boxes.
      useEffect(() => {
        if (bookId === '' || code === '') return
        setMasks(inkStore.readList('masks', page).filter(mask => Number(mask.w) > 0 && Number(mask.h) > 0))
      }, [inkStore, bookId, code, page, annotRev])

      // A new file version or another chapter invalidates the translated page.
      // Declared before the loader below: its setup clears the ready marker the
      // loader checks, so a re-render in the same commit still reloads.
      useEffect(() => {
        maskReady.current = ''
        maskLoading.current = ''
        setMaskDoc(null)
        return () => {
          const claim = maskClaim.current
          maskClaim.current = null
          if (claim !== null) claim.release()
        }
      }, [bookId, code, docRev])

      // The boxes reveal the overlay (or translated) page, the same documents the
      // reader uses for the same job. Loaded once per file version, and only when
      // the current page actually has boxes.
      const wantsMaskDoc = (masks.length > 0 || tool === 'mask') && docVariant !== 'translated'
      useEffect(() => {
        if (!wantsMaskDoc || bookId === '' || code === '') return undefined
        const key = `${bookId}|${code}|${docRev}`
        if (maskReady.current === key || maskLoading.current === key) return undefined
        maskLoading.current = key
        let cancelled = false
        void (async () => {
          try {
            const lib = await loadPdfjs()
            for (const name of ['overlay', 'translated']) {
              if (cancelled) return
              const url = chapterPdfUrl(bookId, code, { variant: name, rev: docRev })
              try {
                const claim = await sharedDocuments.claim(url, () => lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() }))
                if (cancelled) {
                  claim.release()
                  return
                }
                const previous = maskClaim.current
                maskClaim.current = claim
                if (previous !== null) previous.release()
                maskReady.current = key
                maskLoading.current = ''
                setMaskDoc(claim.doc)
                return
              } catch {
                // this variant is not produced yet: try the next one
              }
            }
          } catch {
            // no translation yet: the boxes simply stay empty
          }
          // Nothing to load (or the build vanished): allow a later retry.
          if (maskLoading.current === key) maskLoading.current = ''
        })()
        return () => {
          cancelled = true
          if (maskLoading.current === key) maskLoading.current = ''
        }
      }, [wantsMaskDoc, bookId, code, docRev])

      /* ------------------------------------------------------- editing -- */
      // Both ends write the same keys through the shared annotation store, so
      // every local edit persists first and then announces itself.

      // A draft belongs to the page it was started on: a page change (or the
      // reader's edit) would otherwise save it into the new page's list. An
      // in-flight stroke or box is dropped for the same reason.
      useEffect(() => {
        setNoteEdit(null)
        draftRef.current = null
        setDraftStroke(null)
        maskStartRef.current = null
        maskDraftRef.current = null
        setMaskDraft(null)
      }, [page, annotRev, shownVariant])

      // The text draft is dropped when the page or the shown file changes, not
      // on `annotRev`: a commit from this pane (the implicit save a new press
      // performs while a note editor is open) bumps the revision, and clearing
      // the draft that same press just started would make the drag fail
      // silently.
      useEffect(() => {
        setSideTextDraft(null)
      }, [page, shownVariant])

      // Picking another tool also drops the in-flight text draft; the edit layer
      // may stay mounted for pen/select/mask, so the state would otherwise
      // survive and swallow the next text drag's moves. `tool` is kept out of
      // the effects above, which also clear the note being typed.
      useEffect(() => {
        if (tool !== 'text') setSideTextDraft(null)
      }, [tool])
      // Picking region copy starts from the bare page: a selected shape/text
      // would keep its handles above the page and disable the capture layer.
      useEffect(() => {
        if (tool !== 'snip') return
        setSelection(null)
        setSideDrag(null)
        setSideMarquee(null)
      }, [tool])
      // Region copy: a page/document/tool change (or unmount) drops the draft
      // and invalidates any crop already running for the old region.
      useEffect(() => {
        snipTokenRef.current += 1
        snipDraftRef.current = null
        snipLayerRef.current = null
        setSnipDraft(null)
        return () => { snipTokenRef.current += 1 }
      }, [page, displayPage, shownVariant, doc, docRev, tool])
      // Escape cancels an in-flight region drag silently.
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
          sideGestureRect.current = null
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [snipDraft !== null])

      // Point in page coordinates (0..1 plus the plane's margins). Measured
      // against the editing layer, which is exactly the page box at any zoom;
      // the box width is remembered so the eraser's pixel tolerance can become
      // page units.
      const pointOf = event => {
        const cached = sideGestureRect.current
        if (cached !== null) {
          return plane.clampPoint([
            (event.clientX - cached.left) / cached.width,
            (event.clientY - cached.top) / cached.height,
          ])
        }
        const node = boxRef.current
        if (node === null) return null
        const raw = inkPointOfFree(event, node)
        if (raw === null) return null
        const rect = node.getBoundingClientRect()
        boxSize.current = { width: rect.width, height: rect.height }
        return plane.clampPoint(raw)
      }
      pointOfRef.current = pointOf
      const toleranceFor = widthPx => inkReach(widthPx, boxSize.current.width)
      const hitTest = (entry, point) => inkHit(entry, point, toleranceFor)
      // Same rule as the reader: one pad size for every stroke, not each
      // stroke's own width. `inkEraseReach` turns that shared pad (px) into
      // page units at this zoom, so a thin line is as easy to erase as a thick
      // one and the two panes wipe the same distance.
      const eraseReach = () => inkEraseReach(sideEraseSize, boxSize.current.width)
      const eraseHit = (entry, point) => inkHit(entry, point, eraseReach)
      const openNote = (point, box) => {
        const list = strokesRef.current
        const found = box === undefined
          ? list.findIndex(entry => entry.kind === 'text' && hitTest(entry, point))
          : -1
        noteSeq.current += 1
        if (found >= 0) {
          const entry = list[found]
          noteText.current = String(entry.text ?? '')
          setNoteEdit({
            id: noteSeq.current,
            index: found,
            x: entry.x,
            y: entry.y,
            text: noteText.current,
            color: entry.color ?? '#1f1f1f',
            fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : NOTE_SIZES[0],
            fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : 'normal',
            textAlign: typeof entry.textAlign === 'string' ? entry.textAlign : 'left',
            fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
            fontStyle: entry.fontStyle === 'italic' ? 'italic' : 'normal',
          })
          return
        }
        noteText.current = ''
        // A drag-created box opens at exactly the dragged size, like the reader's
        // note: the press point alone is only the fallback for a plain click.
        const fallbackWidth = Math.min(0.38, Math.max(0.18, 1 - point[0] - 0.02))
        const x = box === undefined ? point[0] : box.x
        const y = box === undefined ? point[1] : box.y
        const w = box === undefined ? fallbackWidth : Math.max(0.04, box.w)
        const h = box === undefined ? 0.09 : Math.max(0.035, box.h)
        setNoteEdit({
          id: noteSeq.current,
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
        // Clear first: a blur that lands after this save must not save (or
        // delete) the same note a second time.
        noteEditRef.current = null
        setNoteEdit(null)
        if (draft.index < 0 && noteText.current.trim() === '') return
        commitStrokes(applyNote(strokesRef.current, draft, noteText.current))
      }
      const shapeDraftRef = useRef(null)
      // Same rule as the reader: the highlighter is the pen's form, not a shape fill.
      const sideMarkerPen = sideHighlight && tool === 'pen'
      const sideGestures = createInkGestures({
        tool,
        strokesRef,
        draftRef,
        erasing: erasingRef,
        saveAnnots: commitStrokes,
        setDraftStroke,
        hitTest,
        eraseHit,
        color: sideMarkerPen ? sideHighlightColor : sideColor,
        width: sideMarkerPen ? sideHighlightWidth : sideWidth,
        opacity: sideMarkerPen ? HIGHLIGHT_OPACITY : undefined,
        shapeTools: SHAPE_TOOLS,
        shapeDraftRef,
        setShapeDraft,
      })
      const editDown = event => {
        if (tool === '') return
        captureSideRect()
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        event.stopPropagation()
        if (tool === 'snip') {
          if (doc === null || doc === undefined || phase !== 'ready') return
          snipTokenRef.current += 1
          const layerNode = event.currentTarget
          snipLayerRef.current = layerNode
          if (layerNode !== null && layerNode !== undefined && typeof layerNode.setPointerCapture === 'function') {
            try { layerNode.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
          }
          const draft = {
            page: displayPageRef.current,
            doc,
            bookId,
            code,
            pointerId: event.pointerId,
            x0: point[0],
            y0: point[1],
            x1: point[0],
            y1: point[1],
          }
          snipDraftRef.current = draft
          setSnipDraft(draft)
          return
        }
        if (tool === 'select') {
          const list = strokesRef.current
          const found = list.findIndex(entry => hitTest(entry, point))
          if (found >= 0) {
            const entry = list[found]
            setSelection({ index: found, kind: entry.kind === 'text' ? 'text' : entry.kind === 'shape' ? 'shape' : 'stroke' })
            setSideDrag({ index: found, start: point, dx: 0, dy: 0 })
            return
          }
          setSelection(null)
          setSideMarquee({ x0: point[0], y0: point[1], x1: point[0], y1: point[1] })
          return
        }
        if (tool === 'erase') {
          sideGestures.down(event, point)
          return
        }
        if (tool === 'mask') {
          maskStartRef.current = point
          maskDraftRef.current = { x: point[0], y: point[1], w: 0, h: 0 }
          setMaskDraft(maskDraftRef.current)
          return
        }
        if (tool === 'text') {
          // A drag always draws a new box, even over an existing one; a press
          // without a drag selects the note under the pointer.
          if (noteEditRef.current !== null) saveNote(noteEditRef.current.id)
          sideTextHitRef.current = strokesRef.current.findIndex(entry => entry.kind === 'text' && hitTest(entry, point))
          setSideTextDraft({ x0: point[0], y0: point[1], x1: point[0], y1: point[1] })
          return
        }
        if (SHAPE_TOOLS.includes(tool)) {
          sideGestures.down(event, point)
          return
        }
        if (tool === 'pen') sideGestures.down(event, point)
      }
      const editMove = event => {
        if (snipDraftRef.current !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          const next = { ...snipDraftRef.current, x1: point[0], y1: point[1] }
          snipDraftRef.current = next
          setSnipDraft(next)
          return
        }
        if (sideDrag !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          setSideDrag(current => (current === null ? null : { ...current, dx: point[0] - current.start[0], dy: point[1] - current.start[1] }))
          return
        }
        if (sideMarquee !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          setSideMarquee(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        if (sideTextDraft !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          setSideTextDraft(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        if (tool === 'erase' && erasingRef.current) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          sideGestures.move(event, point)
          return
        }
        if (tool === 'mask' && maskStartRef.current !== null) {
          const point = pointOf(event)
          if (point === null) return
          const start = maskStartRef.current
          maskDraftRef.current = {
            x: Math.min(start[0], point[0]),
            y: Math.min(start[1], point[1]),
            w: Math.abs(point[0] - start[0]),
            h: Math.abs(point[1] - start[1]),
          }
          setMaskDraft(maskDraftRef.current)
          return
        }
        if (shapeDraftRef.current !== null) {
          const point = pointOf(event)
          if (point === null) return
          sideGestures.move(event, point)
          return
        }
        if (draftRef.current === null) return
        const point = pointOf(event)
        if (point === null) return
        sideGestures.move(event, point)
      }
      /**
       * Crop one finished preview drag and put it on the shared snip clipboard.
       * A page/document/tool change or a second drag bumps the token and drops
       * the stale result; a click/tiny drag never reaches this call.
       * @param {{ page: number, doc: object, bookId: string, code: string, x0: number, y0: number, x1: number, y1: number }} draft - the finished drag.
       * @returns {Promise<void>} completion.
       */
      const finishSideSnip = async draft => {
        const rect = snipRectOf(draft.x0, draft.y0, draft.x1, draft.y1)
        if (rect === null) return
        snipTokenRef.current += 1
        const token = snipTokenRef.current
        try {
          const snip = await cropPdfSnip(draft.doc, draft.page, rect)
          if (token !== snipTokenRef.current) return
          if (draft.doc !== docRef.current || draft.page !== displayPageRef.current) return
          setSnipClip({ ...snip, page: draft.page, book: draft.bookId, code: draft.code })
          notifySnip(format('snipCopied'))
          setTool(current => (current === 'snip' ? 'hand' : current))
        } catch (error) {
          if (token !== snipTokenRef.current) return
          if (draft.doc !== docRef.current || draft.page !== displayPageRef.current) return
          const reason = error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== ''
            ? error.message
            : (error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : String(error))
          notifySnip(format('snipCopyFailed', { reason }))
        }
      }
      /**
       * Consume one pointer event for an active preview region drag.
       * `pointerleave` keeps the draft (pointer capture normally suppresses it
       * during the drag; the window fallback below keeps it alive elsewhere);
       * `pointercancel` clears it without a crop; `pointerup` crops once.
       * @param {PointerEvent | null} event - the ending pointer event.
       * @returns {boolean} whether a snip drag owned the event.
       */
      const endSideSnip = event => {
        const draft = snipDraftRef.current
        if (draft === null) return false
        const type = event !== null && event !== undefined ? event.type : ''
        if (type !== 'pointerleave' && draft.pointerId !== undefined && event !== null && event !== undefined
          && event.pointerId !== undefined && event.pointerId !== draft.pointerId) return false
        // Moving over the rail (or anywhere off the preview) must not end the
        // region; capture and the window fallback continue it.
        if (type === 'pointerleave') return true
        snipDraftRef.current = null
        snipLayerRef.current = null
        setSnipDraft(null)
        // A cancelled pointer is not a copy request.
        if (type === 'pointercancel') return true
        void finishSideSnip(draft)
        return true
      }
      const editUp = event => {
        // Ignore a leave while the drag is live; keep the frozen page box, the
        // window fallback still measures against it.
        if (snipDraftRef.current !== null && event !== null && event !== undefined && event.type === 'pointerleave') return
        sideGestureRect.current = null
        if (endSideSnip(event)) return
        if (sideTextDraft !== null) {
          const draft = sideTextDraft
          setSideTextDraft(null)
          const x = Math.min(draft.x0, draft.x1)
          const y = Math.min(draft.y0, draft.y1)
          const w = Math.abs(draft.x1 - draft.x0)
          const h = Math.abs(draft.y1 - draft.y0)
          const hit = sideTextHitRef.current
          sideTextHitRef.current = -1
          if (w > 0.012 && h > 0.012) openNote([x, y], { x, y, w, h })
          else if (hit >= 0 && strokesRef.current[hit] !== undefined) setSelection({ index: hit, kind: 'text' })
          return
        }
        if (sideDrag !== null) {
          const moved = sideDrag
          setSideDrag(null)
          if (Math.hypot(moved.dx, moved.dy) > 0.003) {
            commitStrokes(strokesRef.current.map((entry, index) => (
              index === moved.index ? translateEntry(entry, moved.dx, moved.dy) : entry
            )))
          }
          return
        }
        if (sideMarquee !== null) {
          const box = {
            x: Math.min(sideMarquee.x0, sideMarquee.x1),
            y: Math.min(sideMarquee.y0, sideMarquee.y1),
            w: Math.abs(sideMarquee.x1 - sideMarquee.x0),
            h: Math.abs(sideMarquee.y1 - sideMarquee.y0),
          }
          setSideMarquee(null)
          if (box.w > 0.005 || box.h > 0.005) {
            const found = strokesRef.current.findIndex(entry => boxesIntersect(box, entryBounds(entry)))
            if (found >= 0) {
              const entry = strokesRef.current[found]
              setSelection({ index: found, kind: entry.kind === 'text' ? 'text' : entry.kind === 'shape' ? 'shape' : 'stroke' })
            }
          }
          return
        }
        sideGestures.up()
        if (tool === 'mask') {
          const start = maskStartRef.current
          const draft = maskDraftRef.current
          maskStartRef.current = null
          maskDraftRef.current = null
          setMaskDraft(null)
          if (draft === null || start === null) return
          // A drag small enough to be a click draws nothing; boxes are deleted
          // with a right-click now, not by tapping them.
          if (draft.w > 0.02 && draft.h > 0.02) commitMasks([...masksRef.current, draft])
          return
        }
      }
      // Window-level fallback for an active region drag. A captured drag is
      // handled by the layer's own handlers and skipped here; if capture is
      // lost or unavailable, moves/releases outside the preview still reach the
      // draft, so the rail can never swallow the release.
      useEffect(() => {
        const onMove = event => {
          const draft = snipDraftRef.current
          if (draft === null) return
          if (draft.pointerId !== undefined && event.pointerId !== draft.pointerId) return
          const layer = snipLayerRef.current
          if (layer !== null && layer !== undefined
            && (event.target === layer || (typeof layer.contains === 'function' && layer.contains(event.target)))) return
          const measure = pointOfRef.current
          const point = measure === null ? null : measure(event)
          if (point === null) return
          event.preventDefault()
          const next = { ...draft, x1: point[0], y1: point[1] }
          snipDraftRef.current = next
          setSnipDraft(next)
        }
        const onEnd = event => {
          if (snipDraftRef.current === null) return
          if (event.type === 'pointerleave') return
          endSideSnip(event)
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onEnd)
        window.addEventListener('pointercancel', onEnd)
        return () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onEnd)
          window.removeEventListener('pointercancel', onEnd)
        }
      }, [])
      const toggleTool = name => {
        // A produced PDF draws its own notes here (boss 2026-12-10 10:0x). Its
        // questions and translation boxes stay product scope and wait for P3's
        // session choice.
        if (paneReadOnly && (name === 'question' || name === 'mask')) return
        setTool(current => (current === name ? '' : name))
      }
      useEffect(() => {
        if (selection === null) return undefined
        const onKeyDown = event => {
          // Only the focused pane answers: two viewers in one window must not
          // both delete their own selection.
          if (!paneFocused) return
          if (event.key !== 'Backspace' && event.key !== 'Delete') return
          const target = event.target
          if (target !== null && target !== undefined && typeof target.tagName === 'string'
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)) return
          commitStrokes(strokesRef.current.filter((entry, index) => index !== selection.index))
          setSelection(null)
          event.preventDefault()
          event.stopPropagation()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [selection, paneFocused])

      // Every conversation one chapter has, newest first. One entry per mode
      // could not name the exact session once "另起" created several per mode,
      // so the menu lists them all and the user picks the one they meant.
      // The chapter is a parameter: the menu callback outlives a chapter switch.
      const chapterSessions = (book, code) => {
        const list = sessionListRef.current
        if (list === null || list === undefined || list.phase !== 'ready' || !Array.isArray(list.ids)) return []
        const found = []
        for (const id of list.ids) {
          if (archivedRef.current.has(id)) continue
          const summary = list.byId === undefined ? undefined : list.byId[id]
          if (summary === undefined || summary.origin === 'subagent') continue
          // A created-but-unsent session is a draft: it has no turn to resume.
          if (summary.blank === true) continue
          const parsed = parseSessionTitle(summary.title)
          if (parsed === null || parsed.mode === null) continue
          if (parsed.bookKey !== book || parsed.code !== code) continue
          // The durable title carries the binding prefix; the menu says the part
          // that tells the conversations apart (`答疑·精读（续 2）`, `习题`).
          const label = String(summary.title).replace(SESSION_TITLE, '$3').trim()
          found.push({ id, label: label === '' ? parsed.mode : label, updatedAt: Number(summary.updatedAt) || 0 })
        }
        return found.sort((left, right) => right.updatedAt - left.updatedAt || left.label.localeCompare(right.label))
      }

      // The translated page as one image: every box reads it through CSS, so a
      // page with ten boxes holds one decoded bitmap instead of ten canvases.
      const [maskImage, setMaskImage] = useState('')
      const maskImageCache = useRef(new Map())
      const wantMaskImage = maskDoc !== null && (masks.length > 0 || tool === 'mask') && shownVariant !== 'translated'
      useEffect(() => {
        if (!wantMaskImage) return undefined
        // The translated page is painted from this document's own pages.
        const pageNumber = displayPageRef.current
        const key = `${pageNumber}|${docRev}`
        const cached = maskImageCache.current.get(key)
        if (cached !== undefined) {
          setMaskImage(cached)
          return undefined
        }
        let cancelled = false
        void (async () => {
          const doc = maskDoc
          if (doc === null) return
          const rendered = await maskPageImage(doc, pageNumber, 1200)
          if (cancelled) return
          if (rendered.url === '') {
            setMaskImage('')
            return
          }
          const cache = maskImageCache.current
          cache.set(key, rendered.url)
          // Keep only the pages just looked at: the string is a full page.
          while (cache.size > 2) {
            const oldest = cache.keys().next().value
            cache.delete(oldest)
          }
          setMaskImage(rendered.url)
        })()
        return () => { cancelled = true }
      }, [wantMaskImage, maskDoc, page, docRev])

      // The same layout record the reader's text layer uses, fetched for the page
      // this column shows. Without it the boxes keep revealing the old bitmap.
      const [overlayBlocks, setOverlayBlocks] = useState([])
      const [overlayBlocksPage, setOverlayBlocksPage] = useState(null)
      const [overlayPageSize, setOverlayPageSize] = useState(null)
      const wantTextLayer = bookId !== '' && code !== '' && shownVariant !== 'translated'
        && (masks.length > 0 || tool === 'mask')
      useEffect(() => {
        if (!wantTextLayer) {
          setOverlayBlocks([])
          setOverlayBlocksPage(null)
          setOverlayPageSize(null)
          return undefined
        }
        let cancelled = false
        void (async () => {
          try {
            const payload = await request('GET',
              `blocks?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}&page=${page}`)
            if (cancelled) return
            setOverlayBlocks(Array.isArray(payload.blocks) ? payload.blocks : [])
            setOverlayBlocksPage(page)
            setOverlayPageSize(payload.page !== null && payload.page !== undefined ? payload.page : null)
          } catch {
            if (cancelled) return
            setOverlayBlocks([])
            setOverlayBlocksPage(null)
            setOverlayPageSize(null)
          }
        })()
        return () => { cancelled = true }
      }, [wantTextLayer, bookId, code, page, docRev])
      const overlayTextBlocks = (overlayBlocksPage === page ? overlayBlocks : [])
        .filter(block => String(block.md ?? '').trim() !== '')
      const overlayTextReady = wantTextLayer && overlayTextPageOk(overlayTextBlocks, overlayPageSize)

      // One page fits the column: page 1's width at scale 1 against the stage's
      // content width. Recomputed whenever either side of that ratio changes, so
      // resizing the pane, the window or the dock refits on its own. `stageWidth`
      // is already the content width (the stage's horizontal padding removed).
      const autoScale = baseWidth > 0 && stageWidth > 0
        ? Math.max(0.2, Math.min(3, Math.round(stageWidth / baseWidth * 100) / 100))
        : 1
      const renderScale = follow && typeof followScale === 'number'
        ? followScale
        : autoFit
          ? autoScale
          : (manualScale === null ? autoScale : manualScale)
      const shown = renderScale
      // Zoom buttons work from what is on screen; a ref keeps their callbacks
      // identity-stable across renders.
      const renderScaleRef = useRef(renderScale)
      renderScaleRef.current = renderScale
      zoomShown.current = renderScale
      followRef.current = follow
      autoFitRef.current = autoFit
      manualScaleRef.current = manualScale
      autoScaleRef.current = autoScale
      // The main column already transitions fit-width changes as a transform
      // preview and commits the real scale once after the width settles. Do the
      // same here instead of feeding every intermediate width into renderScale.
      const sideFitActive = autoFit && !(follow && typeof followScale === 'number')
      const sideFitActiveRef = useRef(sideFitActive)
      sideFitActiveRef.current = sideFitActive
      const stageWidthRef = useRef(stageWidth)
      stageWidthRef.current = stageWidth
      const refitSide = useCallback(() => {
        const node = stage.current
        if (node === null || node === undefined) return
        const content = Math.max(0, node.clientWidth - 20)
        if (content > 0 && Math.abs(stageWidthRef.current - content) > 0.01) setStageWidth(content)
        setSideFitCommit(value => value + 1)
      }, [])
      const captureSideZoomAnchor = useCallback(() => {
        const scrollport = stage.current
        const anchor = captureViewportAnchor(scrollport, { mode, page: displayPage })
        zoomAnchor.current = anchor === null ? null : { anchor, page: anchor.page, mode }
        zoomGhosts.current = captureGhostSlots(scrollport)
        return anchor
      }, [mode, displayPage])
      captureSideAnchorRef.current = captureSideZoomAnchor
      const canSelectText = !paneReadOnly && docVariant !== 'translated'
      const textSelectLayer = tool === 'readtext' && canSelectText && doc !== null
        ? h(PdfTextSelectLayer, {
          doc,
          pageNumber: displayPage,
          scale: renderScale,
          bookId,
          code,
        })
        : null

      // Interactive zoom (buttons, menu, pinch): accumulate one target scale
      // with the same CSS preview + exact viewport anchor as the main column,
      // then commit once after the input is quiet. The old direct state write
      // reflowed every page per wheel notch and opened a blank band before the
      // raster landed.
      if (zoomGestureRef.current === null) {
        zoomGestureRef.current = createZoomGesture({
          settleMs: ZOOM_SETTLE_MS,
          minScale: 0.2,
          maxScale: 4,
          currentScale: () => zoomShown.current,
          paint: event => {
            const node = stage.current
            applyPageZoom(node, { ...event, allPages: true })
            if (node === null || node === undefined) return
            const preview = event.preview === true && Number.isFinite(Number(event.from)) && Number(event.from) > 0
              && Number.isFinite(Number(event.to)) && Number(event.to) > 0
            const ratio = preview ? Number(event.to) / Number(event.from) : 1
            if (event.phase === 'cancel') {
              restoreGhostSlots(zoomGhosts.current)
              zoomGhosts.current = []
              jumping.current = false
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
            const shownScale = Number(zoomShown.current)
            const base = Number.isFinite(shownScale) && shownScale > 0 ? shownScale : 1
            const next = Math.max(0.2, Math.min(4, Math.round(base * factor * 100) / 100))
            setFollow(false)
            setAutoFit(false)
            setManualScale(next)
          },
        })
      }
      const zoomSideBy = useCallback(factor => {
        const gesture = zoomGestureRef.current
        if (gesture === null) return
        if (!gesture.active()) {
          sideFitAnchor.current = null
          captureSideZoomAnchor()
          clearJumpTimers()
        }
        holdSideJumping()
        gesture.step(factor, zoomShown.current)
      }, [captureSideZoomAnchor, clearJumpTimers, holdSideJumping])
      const cancelSideZoomGesture = useCallback(() => {
        const gesture = zoomGestureRef.current
        if (gesture !== null && gesture.active()) gesture.cancel()
      }, [])
      const fitToColumn = useCallback(() => {
        cancelSideZoomGesture()
        // Already in auto-fit (possibly mid width animation): let that preview
        // keep its anchor instead of clearing it under the finish callback.
        if (!sideFitActiveRef.current) sideFitAnchor.current = null
        const from = Number(renderScaleRef.current)
        const target = Number(autoScale)
        if (Number.isFinite(from) && from > 0 && Number.isFinite(target) && target > 0
          && Math.abs(target - from) > 0.001) {
          const anchor = captureSideZoomAnchor()
          clearJumpTimers()
          holdSideJumping()
          applyScalePreview(stage.current, from, target, anchor)
        } else {
          zoomAnchor.current = null
          zoomGhosts.current = []
        }
        setFollow(false)
        setAutoFit(true)
        setManualScale(null)
      }, [autoScale, cancelSideZoomGesture, captureSideZoomAnchor, clearJumpTimers, holdSideJumping])
      // Trackpad pinch: Chromium reports it as ctrl+wheel. Keep normal two-finger
      // scrolling untouched and turn the pinch into the preview's own zoom.
      useEffect(() => {
        const node = sideRoot.current
        if (node === null || typeof node.addEventListener !== 'function') return undefined
        const onWheel = event => {
          if (event.ctrlKey !== true || event.deltaY === 0) return
          const target = event.target
          if (target === null || target === undefined || typeof target.closest !== 'function') return
          // The mark tool's pointer layer is a sibling of the scroller inside
          // the same stage host; Ctrl+wheel over it still zooms the preview.
          if (target.closest('.md-reader-stage, .md-reader-stage-host') === null) return
          if (target.closest('.md-note-editor, .md-rail-panel') !== null) return
          event.preventDefault()
          event.stopPropagation()
          const delta = event.deltaMode === 1
            ? event.deltaY * 16
            : event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY
          const factor = Math.max(0.67, Math.min(1.5, Math.exp(-delta * 0.0025)))
          zoomSideBy(factor)
        }
        node.addEventListener('wheel', onWheel, { passive: false, capture: true })
        return () => node.removeEventListener('wheel', onWheel, { capture: true })
      }, [bookId, code, zoomSideBy])
      // The toggles read the current mode from refs: a setState updater must stay
      // pure, and entering a mode needs the other two writes decided up front.
      const modeRef = useRef({ autoFit, follow })
      modeRef.current = { autoFit, follow }
      const toggleAutoFit = useCallback(() => {
        cancelSideZoomGesture()
        sideFitAnchor.current = null
        const next = !modeRef.current.autoFit
        if (next) {
          const from = Number(renderScaleRef.current)
          const target = Number(autoScale)
          if (Number.isFinite(from) && from > 0 && Number.isFinite(target) && target > 0
            && Math.abs(target - from) > 0.001) {
            const anchor = captureSideZoomAnchor()
            clearJumpTimers()
            holdSideJumping()
            applyScalePreview(stage.current, from, target, anchor)
          } else {
            zoomAnchor.current = null
            zoomGhosts.current = []
          }
        } else {
          // Leaving auto-fit keeps the size the reader is looking at.
          zoomAnchor.current = null
          zoomGhosts.current = []
        }
        setFollow(false)
        setAutoFit(next)
        setManualScale(next ? null : renderScaleRef.current)
      }, [autoScale, cancelSideZoomGesture, captureSideZoomAnchor, clearJumpTimers, holdSideJumping])
      const toggleFollow = useCallback(() => {
        cancelSideZoomGesture()
        sideFitAnchor.current = null
        const next = !modeRef.current.follow
        const from = Number(renderScaleRef.current)
        const manualNext = manualScale
        const target = next
          ? (typeof followScale === 'number' ? followScale : (manualNext === null ? autoScale : manualNext))
          : (autoFit ? autoScale : (manualNext === null ? autoScale : manualNext))
        if (Number.isFinite(from) && from > 0 && Number.isFinite(Number(target)) && Number(target) > 0
          && Math.abs(Number(target) - from) > 0.001) {
          const anchor = captureSideZoomAnchor()
          clearJumpTimers()
          holdSideJumping()
          applyScalePreview(stage.current, from, Number(target), anchor)
        } else {
          zoomAnchor.current = null
          zoomGhosts.current = []
        }
        setFollow(next)
        if (next) setAutoFit(false)
      }, [autoFit, autoScale, cancelSideZoomGesture, captureSideZoomAnchor, clearJumpTimers, followScale, holdSideJumping, manualScale])

      // Page 1's intrinsic width: the denominator of every fit.
      useEffect(() => {
        if (doc === null) return undefined
        let cancelled = false
        void doc.getPage(1).then(page => {
          if (!cancelled) setBaseWidth(page.getViewport({ scale: 1 }).width)
        }).catch(() => {
          // A document whose first page cannot be read still gets a scale, so the
          // paint below can report the real failure instead of waiting forever.
          if (!cancelled) setBaseWidth(current => (current > 0 ? current : 600))
        })
        return () => { cancelled = true }
      }, [doc])

      const noopScale = useCallback(() => {}, [])
      const onError = useCallback(failure => {
        setPhase('error')
        setError(errorText(failure))
      }, [])
      // The dock gives the tab its real width only after the first layout, and the
      // stage only exists once the document may paint, so wait for the node rather
      // than depending on an effect that ran before it appeared.
      useEffect(() => {
        if (phase !== 'ready') return undefined
        let cancelled = false
        let frames = 0
        let observer = null
        const apply = (width, force = false) => {
          if (!force && sideFitActiveRef.current) return
          const content = Math.max(0, width - 20)
          if (content > 0) setStageWidth(current => (Math.abs(current - content) <= 1 ? current : content))
        }
        const bind = () => {
          if (cancelled) return
          const node = stage.current
          if (node === null) {
            frames += 1
            if (frames < 120) requestAnimationFrame(bind)
            return
          }
          if (typeof ResizeObserver === 'function') {
            observer = new ResizeObserver(entries => {
              apply(entries[0] !== undefined && entries[0].contentRect !== undefined
                ? entries[0].contentRect.width
                : node.clientWidth)
            })
            observer.observe(node)
          }
          apply(node.clientWidth, true)
        }
        bind()
        return () => {
          cancelled = true
          cancelAnimationFrame(frames)
          if (observer !== null) observer.disconnect()
        }
      }, [phase])
      const registerSlot = useCallback((number, node) => {
        if (node === null) slots.current.delete(number)
        else slots.current.set(number, node)
      }, [])
      const goPage = useCallback(number => {
        if (bookId === '' || code === '') return
        if (paneMode) {
          // The pane owns its page: clamp to this document and keep it local.
          const wanted = Math.max(1, Math.round(Number(number) || 1))
          const next = count > 0 ? Math.min(count, wanted) : wanted
          setPage(next)
          setJump(value => value + 1)
          notifyPanePage(next)
          return
        }
        // The chapter owns the page: this end only asks for the move.
        setChapterPage(bookId, code, 'side', number, 'navigate')
      }, [bookId, code, paneMode, pane, count])
      // A focused split pane owns the workbench's page/scroll shortcuts. The
      // single ReaderView is not mounted here, so its workbench listener yields
      // these four actions (see SPLIT_PANE_SHORTCUT_ACTIONS): this effect moves
      // this pane's own page and stage, never the hidden single-reader state.
      // Text fields and the inline note editor keep their native keys, and
      // only the pane the workspace marks focused answers.
      useEffect(() => {
        if (!paneMode || !paneFocused) return undefined
        const onKeyDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-note-editor') !== null) return
          const typing = target !== null && target !== undefined
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)
          if (typing) return
          const action = shortcutActionOf(event)
          // Zoom and Fit act on the focused pane's own viewer (the workbench
          // panel no longer writes the hidden single reader's scale).
          if (action === 'zoomIn' || action === 'zoomOut' || action === 'fitWidth') {
            if (phase !== 'ready') return
            event.preventDefault()
            if (action === 'zoomIn') zoomSideBy(1.2)
            else if (action === 'zoomOut') zoomSideBy(1 / 1.2)
            else fitToColumn()
            return
          }
          if (!SPLIT_PANE_SHORTCUT_ACTIONS.has(action)) return
          event.preventDefault()
          const intent = paneShortcutIntent(action, event.key, mode, pageRef.current, countRef.current)
          if (intent === null) return
          if (intent.kind === 'page') {
            goPage(intent.page)
            return
          }
          const node = stage.current
          if (node !== null && node !== undefined) node.scrollBy(intent.options)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [fitToColumn, goPage, mode, paneFocused, paneMode, phase, zoomSideBy])
      // An address jump from the workspace. A pane owns its page, so the only
      // way into it is this viewer's `goPage`; the nonce makes a second jump to
      // the same page distinguishable from the first. `0` is "nothing pending".
      const paneJumpSeen = useRef(0)
      useEffect(() => {
        if (!paneMode) return
        const token = Number(pane.pageJump) || 0
        if (token === 0 || paneJumpSeen.current === token) return
        paneJumpSeen.current = token
        const wanted = Number(pane.pageJumpPage)
        if (!Number.isFinite(wanted) || wanted < 1) return
        goPage(wanted)
        if (typeof pane.onPageJumpConsumed === 'function') pane.onPageJumpConsumed()
      }, [paneMode, pane?.pageJump, pane?.pageJumpPage, pane?.onPageJumpConsumed, goPage])
      // One way for this preview to report the page it is on: the scroll listener
      // below and the column's own far-scroll follower both use it.
      const reportSide = useCallback(page => {
        if (bookId === '' || code === '') return
        if (paneMode) {
          setPage(page)
          notifyPanePage(page)
          return
        }
        reportChapterPage(bookId, code, 'side', page)
      }, [bookId, code, paneMode, pane])
      const onSideFitStart = useCallback(payload => {
        clearJumpTimers()
        jumping.current = false
        const anchor = payload !== null && payload !== undefined ? payload.anchor : null
        zoomAnchor.current = null
        zoomGhosts.current = []
        sideFitAnchor.current = anchor !== null && anchor !== undefined ? anchor : null
      }, [clearJumpTimers])
      const takeOverSideScroll = useCallback(() => {
        clearJumpTimers()
        jumping.current = false
        if (zoomGestureRef.current !== null && zoomGestureRef.current.active()) zoomGestureRef.current.cancel()
      }, [clearJumpTimers])
      // The Host also needs to know this preview is reading: `pdf_page` defaults
      // to the page on screen, and the study clock treats a fresh report as
      // "still reading". A page turn reports once; while the tab stays visible a
      // slow beat keeps the context from expiring. Visibility is the tab's own
      // flag from the host, not a DOM measurement: the column can be collapsed,
      // another tab can be in front, and a keep-mounted body is hidden with
      // `display: none` while its tab is in the background. A hidden tab reports
      // nothing, so it cannot steal the session from what the user is reading.
      // An older host that does not publish the flag keeps the DOM measurement.
      const hostVisible = typeof info.tab.visible === 'boolean' ? info.tab.visible : null
      useEffect(() => {
        // A split pane is not the workbench reader: its page is not the one
        // `pdf_page` should default to, so it reports nothing to the Host.
        if (paneMode || bookId === '' || code === '' || phase !== 'ready' || hostVisible === false) return undefined
        // A contract flag answers immediately; the DOM only stands in for hosts
        // that predate it, and it is read per report because it changes without
        // a render.
        const shown = () => {
          if (hostVisible !== null) return hostVisible
          const node = sideRoot.current
          return node === null || node === undefined || typeof node.checkVisibility !== 'function'
            || node.checkVisibility()
        }
        const report = () => {
          if (!shown()) return
          const value = Math.round(Number(pageRef.current))
          if (!Number.isFinite(value) || value < 1) return
          void request('POST', 'reader-page', { book: bookId, code, page: value }).catch(() => {})
        }
        const timer = window.setTimeout(report, 600)
        const beat = window.setInterval(() => {
          if (document.visibilityState === 'visible') report()
        }, 60_000)
        return () => {
          window.clearTimeout(timer)
          window.clearInterval(beat)
        }
      }, [bookId, code, page, phase, hostVisible, paneMode])
      // While this preview scrolls itself to a page, its places on the way are
      // not where the reader is: the far-scroll follower stays quiet.
      const isSettling = useCallback(() => jumping.current, [])

      // In continuous mode the page is the one at the viewport's top edge, not
      // the page whose center crossed 50%: the latter reports the next/previous
      // page while the current one is still being read, which made the shared
      // page number and this preview drift by one. The stage is rendered only
      // after `doc` and `baseWidth` exist (the body shows the loading state
      // before that), so `phase` alone is not a sufficient trigger: the first
      // ready render can have no scroller yet. Re-run when they make it mount.
      useEffect(() => {
        if (mode !== 'continuous' || phase !== 'ready') return undefined
        const scrollport = stage.current
        if (scrollport === null || scrollport === undefined) return undefined
        const readVisible = () => {
          visibleTimer.current = null
          // A programmatic jump is still settling. Defer this observation
          // instead of dropping it: the user may have scrolled during the
          // jump and stopped, leaving the shared page number behind.
          if (jumping.current) {
            visibleTimer.current = window.setTimeout(readVisible, 80)
            return
          }
            const edge = scrollport.getBoundingClientRect().top + 24
            let best = null
            let first = null
            slots.current.forEach((node, number) => {
              if (node === null || node === undefined) return
              if (first === null || number < first) first = number
              if (node.getBoundingClientRect().top <= edge && (best === null || number > best)) best = number
            })
            // A drag far past the mounted window leaves no slot above the edge;
            // fall back to the topmost mounted page so the window can follow.
            const chosen = best === null ? first : best
            if (chosen !== null && chosen !== pageRef.current) reportSide(chosen)
        }
        const onScroll = () => {
          if (visibleTimer.current !== null) clearTimeout(visibleTimer.current)
          visibleTimer.current = window.setTimeout(readVisible, 180)
        }
        scrollport.addEventListener('scroll', onScroll, { passive: true })
        scrollport.addEventListener('wheel', takeOverSideScroll, { passive: true })
        scrollport.addEventListener('touchstart', takeOverSideScroll, { passive: true })
        scrollport.addEventListener('pointerdown', takeOverSideScroll, { passive: true })
        return () => {
          scrollport.removeEventListener('scroll', onScroll)
          scrollport.removeEventListener('wheel', takeOverSideScroll)
          scrollport.removeEventListener('touchstart', takeOverSideScroll)
          scrollport.removeEventListener('pointerdown', takeOverSideScroll)
          if (visibleTimer.current !== null) {
            clearTimeout(visibleTimer.current)
            visibleTimer.current = null
          }
        }
      }, [mode, phase, bookId, code, doc, baseWidth, takeOverSideScroll])

      const scrollToPage = useCallback(number => {
        clearJumpTimers()
        jumping.current = true
        const jumpTo = () => {
          const node = slots.current.get(number)
          const scrollport = stage.current
          if (node === null || node === undefined || scrollport === null || scrollport === undefined) return
          if (scrollport.getAttribute('data-mode') !== 'continuous') return
          const top = node.getBoundingClientRect().top - scrollport.getBoundingClientRect().top + scrollport.scrollTop
          markProgrammaticScroll(scrollport)
          scrollport.scrollTop = Math.max(0, top)
        }
        jumpTo()
        for (const delay of [80, 240, 600]) jumpTimers.current.push(window.setTimeout(jumpTo, delay))
        jumpTimers.current.push(window.setTimeout(() => { jumping.current = false }, 900))
      }, [clearJumpTimers])
      useEffect(() => () => { clearJumpTimers() }, [clearJumpTimers])

      useEffect(() => {
        if (mode !== 'continuous' || phase !== 'ready') return
        scrollToPage(displayPageRef.current)
        // The page is read but not watched: pages reported by scrolling must not
        // scroll the column again. `jump` marks the explicit moves.
      }, [jump, mode, phase, scrollToPage])
      // Every zoom/fit/follow change keeps the exact point under the top edge.
      // The preview and direct changes stretched the old bitmaps before the
      // commit; this layout effect holds that point across React's commit, so
      // neither the blank band nor the page-top jump can be painted.
      const lastSideScale = useRef(renderScale)
      useLayoutEffect(() => {
        const changed = lastSideScale.current !== renderScale
        lastSideScale.current = renderScale
        if (mode !== 'continuous' && mode !== 'single') {
          sideFitAnchor.current = null
          zoomAnchor.current = null
          zoomGhosts.current = []
          return
        }
        if (phase !== 'ready') return
        const scrollport = stage.current
        if (scrollport === null || scrollport === undefined) return
        const continuous = mode === 'continuous'
        const jumpTo = anchor => {
          if (continuous && typeof scrollport.getAttribute === 'function'
            && scrollport.getAttribute('data-mode') !== 'continuous') return false
          return restoreViewportAnchor(scrollport, anchor)
        }
        const fitAnchor = sideFitAnchor.current
        if (fitAnchor !== null && fitAnchor !== undefined) {
          sideFitAnchor.current = null
          zoomAnchor.current = null
          zoomGhosts.current = []
          clearJumpTimers()
          jumping.current = true
          const jump = () => jumpTo(fitAnchor)
          const placed = jump()
          if (!placed) {
            if (continuous && Number.isFinite(Number(fitAnchor.page)) && Number(fitAnchor.page) > 0) {
              scrollToPage(Number.isFinite(Number(fitAnchor.page)) ? Number(fitAnchor.page) : displayPageRef.current)
            }
            jumping.current = false
            return
          }
          if (fitAnchorFrame.current !== 0) window.cancelAnimationFrame(fitAnchorFrame.current)
          fitAnchorFrame.current = window.requestAnimationFrame(jump)
          if (continuous) {
            // The continuous column shifts scrollTop by the top plane margin
            // when the new page height arrives on its next commit. Retry after
            // that commit, exactly like the main column's fit anchor.
            for (const delay of [80, 240, 600, 1000]) jumpTimers.current.push(window.setTimeout(jump, delay))
            jumpTimers.current.push(window.setTimeout(() => { jumping.current = false }, 1100))
          } else {
            jumping.current = false
          }
          return
        }
        const zoom = zoomAnchor.current
        if (zoom !== null && zoom !== undefined && (zoom.mode === undefined || zoom.mode === mode)) {
          zoomAnchor.current = null
          zoomGhosts.current = []
          const anchor = zoom.anchor
          const page = Number(zoom.page)
          if (anchor !== null && anchor !== undefined) {
            clearJumpTimers()
            jumping.current = true
            const jump = () => jumpTo(anchor)
            const placed = jump()
            if (placed) {
              if (continuous) {
                if (fitAnchorFrame.current !== 0) window.cancelAnimationFrame(fitAnchorFrame.current)
                fitAnchorFrame.current = window.requestAnimationFrame(jump)
                for (const delay of [80, 240, 600, 1000]) jumpTimers.current.push(window.setTimeout(jump, delay))
                jumpTimers.current.push(window.setTimeout(() => { jumping.current = false }, 1100))
              } else {
                jumping.current = false
              }
              return
            }
            jumping.current = false
          }
          if (continuous && Number.isFinite(page) && page > 0) {
            scrollToPage(page)
            return
          }
          jumping.current = false
          return
        }
        zoomAnchor.current = null
        if (!changed) return
        const anchorPage = zoom !== null && zoom !== undefined && Number.isFinite(Number(zoom.page))
          ? Number(zoom.page)
          : displayPageRef.current
        if (continuous) scrollToPage(anchorPage)
      }, [mode, phase, renderScale, scrollToPage, sideFitCommit, clearJumpTimers])

      // A mode switch invalidates any report the view being left had queued:
      // that report would otherwise rename the shared page right after the
      // switch, so the toolbar number and the page on screen disagree.
      const lastSideMode = useRef(mode)
      useEffect(() => {
        const from = lastSideMode.current
        lastSideMode.current = mode
        if (from === mode) return
        if (visibleTimer.current !== null) {
          clearTimeout(visibleTimer.current)
          visibleTimer.current = null
        }
        sideFitAnchor.current = null
        zoomAnchor.current = null
        zoomGhosts.current = []
        jumping.current = true
        if (mode === 'single') {
          const scrollport = stage.current
          if (scrollport !== null && scrollport !== undefined) {
            markProgrammaticScroll(scrollport)
            scrollport.scrollTop = 0
            scrollport.scrollLeft = 0
          }
        }
        const timer = setTimeout(() => { jumping.current = false }, 700)
        return () => clearTimeout(timer)
      }, [mode])

      // Where this preview is, for the reader; its zoom never travels back. The
      // page does not travel this way: it moves through setChapterPage. A
      // preview always shows one page, so it never publishes a mode of its own.
      // A split pane publishes nothing: its page and mode belong to the pane.
      useEffect(() => {
        if (paneMode || !started || bookId === '' || code === '') return
        syncView(bookId, code, { mode }, 'side')
      }, [started, bookId, code, mode, paneMode])

      // The reader's page and mode come back here; its zoom never does. A page
      // the reader moved to carries a jump, so this column scrolls there.
      // A split pane shares marks with the chapter, never a position: only the
      // ink and question revisions travel into it.
      useEffect(() => {
        if (bookId === '' || code === '') return undefined
        return subscribeView(bookId, code, state => {
          if (paneMode) {
            const ink = Number(state.annotRev) || 0
            if (ink > seenAnnotRev.current) {
              seenAnnotRev.current = ink
              setAnnotRev(ink)
            }
            const marks = Number(state.questionRev) || 0
            if (marks > seenQuestionRev.current) {
              seenQuestionRev.current = marks
              setQuestionRev(value => value + 1)
            }
            return
          }
          if (typeof state.page === 'number') {
            const jumpTo = state.cause === 'navigate' || state.cause === 'load' || state.origin !== 'side'
            const wanted = Math.max(1, Math.round(state.page))
            const next = countRef.current > 0 ? Math.min(countRef.current, wanted) : wanted
            setPage(current => (current === next ? current : next))
            if (jumpTo) setJump(value => value + 1)
          }
          if (state.scale === null || typeof state.scale === 'number') {
            // Following the reader's zoom is a direct scale change here: keep
            // the point being read and stretch the painted pages before React
            // commits the new scale.
            if (followRef.current) {
              const from = Number(renderScaleRef.current)
              const followed = typeof state.scale === 'number'
                ? Math.max(0.2, Math.min(4, Math.round(state.scale * 100) / 100))
                : null
              // A pending fit sends `null`; while following, the column falls
              // back to its own auto/manual scale until the numeric value lands.
              const target = followed !== null
                ? followed
                : (autoFitRef.current ? autoScaleRef.current : (manualScaleRef.current === null ? autoScaleRef.current : manualScaleRef.current))
              if (Number.isFinite(from) && from > 0 && Number.isFinite(target) && target > 0
                && Math.abs(target - from) > 0.001 && typeof captureSideAnchorRef.current === 'function') {
                cancelSideZoomGesture()
                const anchor = captureSideAnchorRef.current()
                clearJumpTimers()
                holdSideJumping()
                applyScalePreview(stage.current, from, target, anchor)
              }
            }
            setFollowScale(state.scale)
          }
          if (state.mode === 'single' || state.mode === 'continuous') {
            modeAdopted.current = state.mode
            setMode(state.mode)
          }
          if (state.variant === '' || state.variant === 'translated') setShownVariant(state.variant)
          if (typeof state.docRev === 'number') setDocRev(current => (state.docRev > current ? state.docRev : current))
          const annot = Number(state.annotRev) || 0
          if (annot > seenAnnotRev.current) {
            seenAnnotRev.current = annot
            setAnnotRev(annot)
          }
          const marks = Number(state.questionRev) || 0
          if (marks > seenQuestionRev.current) {
            seenQuestionRev.current = marks
            setQuestionRev(value => value + 1)
          }
        })
      }, [bookId, code, paneMode, cancelSideZoomGesture, clearJumpTimers, holdSideJumping])

      useEffect(() => () => {
        if (visibleTimer.current !== null) clearTimeout(visibleTimer.current)
        if (zoomGestureRef.current !== null) zoomGestureRef.current.cancel()
        zoomAnchor.current = null
        zoomGhosts.current = []
        sideFitAnchor.current = null
      }, [bookId, code])

      // Reconcile with the library mirror on open, so a cleared browser gets the
      // notes back even when this panel is the first thing to load them.
      useEffect(() => {
        if (bookId === '' || code === '') return undefined
        let cancelled = false
        void (async () => {
          const result = await syncChapterAnnotations(bookId, code)
          if (cancelled || result.restored === 0) return
          seenAnnotRev.current = bumpAnnotRev(bookId, code, 'side')
          setAnnotRev(seenAnnotRev.current)
        })()
        return () => { cancelled = true }
      }, [bookId, code])

      // While the pointer is over the preview, any floating desktop widget that
      // paints above the page fades out of the way (the balance widget's root is
      // `.dshwv-root`); the rule is inert when that plugin is absent.
      useEffect(() => {
        const node = sideRoot.current
        if (node === null || typeof document === 'undefined' || document.body === undefined) return undefined
        const enter = () => { document.body.dataset.pdfdeskReading = '1' }
        const leave = () => { delete document.body.dataset.pdfdeskReading }
        node.addEventListener('pointerenter', enter)
        node.addEventListener('pointerleave', leave)
        return () => {
          node.removeEventListener('pointerenter', enter)
          node.removeEventListener('pointerleave', leave)
          delete document.body.dataset.pdfdeskReading
        }
      }, [])

      // The reader's annotation layer without its pointer handlers: this side
      // only shows what the workbench holds.
      const shapeRoughness = (() => {
        try {
          const value = Number(window.localStorage.getItem(ROUGHNESS_KEY))
          return Number.isFinite(value) ? value : 1
        } catch {
          return 1
        }
      })()
      // Both panes share one annotation plane, so off-page marks are shown here
      // too instead of being filtered out (that is what made the preview look
      // out of sync with the reader). The marks themselves are drawn by the same
      // renderer as the reader's.
      const annotLayer = h('div', { className: 'md-annot md-annot-readonly', 'data-extended': 'true', 'aria-hidden': true },
        h(InkMarks, {
          entries: strokes,
          roughness: shapeRoughness,
          hiddenNoteIndex: noteEdit === null ? -1 : noteEdit.index,
          drag: sideDrag,
          onNoteContextMenu: (index, event) => {
            event.preventDefault()
            event.stopPropagation()
            commitStrokes(strokesRef.current.filter((entry, item) => item !== index))
            setSelection(null)
          },
        }),
        selection === null
          ? null
          : (() => {
            if (strokes[selection.index] !== undefined && strokes[selection.index].kind === 'text') return null
            const box = entryBounds(strokes[selection.index])
            const dx = sideDrag === null ? 0 : sideDrag.dx
            const dy = sideDrag === null ? 0 : sideDrag.dy
            if (box.w <= 0 && box.h <= 0) return null
            return h('div', {
              className: 'md-selection-outline',
              style: {
                left: `${(box.x + dx) * 100}%`,
                top: `${(box.y + dy) * 100}%`,
                width: `${Math.max(box.w, 0.008) * 100}%`,
                height: `${Math.max(box.h, 0.008) * 100}%`,
              },
            })
          })(),
        sideMarquee === null
          ? null
          : (() => {
            const box = {
              x: Math.min(sideMarquee.x0, sideMarquee.x1),
              y: Math.min(sideMarquee.y0, sideMarquee.y1),
              w: Math.abs(sideMarquee.x1 - sideMarquee.x0),
              h: Math.abs(sideMarquee.y1 - sideMarquee.y0),
            }
            return h('div', {
              className: 'md-marquee',
              style: { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` },
            })
          })())

      // The boxes: each one clips the translated page to its own region, exactly
      // as the reader's overlay layer does. The frame shows as soon as a box
      // exists, even while the translated page is still loading. With the box
      // tool picked the editable copy in the edit layer takes over instead.
      const masksLayer = masks.length === 0 || docVariant === 'translated' || tool === 'mask'
        ? null
        : h('div', { className: 'md-masks-readonly', 'aria-hidden': true },
          overlayTextReady ? h(OverlayTextLayer, { blocks: overlayTextBlocks, page: overlayPageSize, masks }) : null,
          masks.map((mask, index) => h('div', {
            key: `${mask.x}-${mask.y}-${index}`,
            className: 'md-mask',
            style: {
              left: `${mask.x * 100}%`,
              top: `${mask.y * 100}%`,
              width: `${mask.w * 100}%`,
              height: `${mask.h * 100}%`,
            },
          },
            h('div', { className: 'md-mask-clip' },
              maskImage === '' || overlayTextReady ? null : h('div', {
                className: 'md-mask-page-image',
                style: {
                  position: 'absolute',
                  left: `${-(mask.x / mask.w) * 100}%`,
                  top: `${-(mask.y / mask.h) * 100}%`,
                  width: `${100 / mask.w}%`,
                  height: `${100 / mask.h}%`,
                  maxWidth: 'none',
                  backgroundImage: `url("${maskImage}")`,
                  backgroundSize: '100% 100%',
                  backgroundRepeat: 'no-repeat',
                },
              })))))

      // The editing surface: an invisible page-sized layer that only takes pointer
      // events while a tool is picked, so scrolling stays untouched otherwise.
      // The question tool is excluded: its own marks layer handles the drag, and
      // this layer would swallow every press before it (the reader does the same).
      const sideSnipSelection = snipDraft === null || tool !== 'snip'
        ? null
        : (() => {
          const clamp = value => Math.min(1, Math.max(0, Number(value) || 0))
          const x0 = Math.min(clamp(snipDraft.x0), clamp(snipDraft.x1))
          const y0 = Math.min(clamp(snipDraft.y0), clamp(snipDraft.y1))
          const x1 = Math.max(clamp(snipDraft.x0), clamp(snipDraft.x1))
          const y1 = Math.max(clamp(snipDraft.y0), clamp(snipDraft.y1))
          return h('div', {
            className: 'md-snip-selection',
            'aria-hidden': true,
            style: {
              left: `${x0 * 100}%`,
              top: `${y0 * 100}%`,
              width: `${(x1 - x0) * 100}%`,
              height: `${(y1 - y0) * 100}%`,
            },
          })
        })()
      const editLayer = tool === '' || tool === 'hand' || tool === 'question' || tool === 'readtext'
        ? null
        : h('div', {
          className: 'md-annot md-annot-edit',
          'data-extended': 'true',
          'data-tool': tool,
          ref: boxRef,
          onPointerDown: editDown,
          onWheel: forwardWheel,
          onPointerMove: editMove,
          onPointerUp: editUp,
          onPointerLeave: editUp,
          onPointerCancel: editUp,
        },
          draftStroke === null
            ? null
            : h('svg', {
              className: 'md-annot-ink',
              viewBox: '0 0 1 1',
              preserveAspectRatio: 'none',
              'aria-hidden': true,
            }, h('polyline', {
              points: draftStroke.points.map(point => `${point[0]},${point[1]}`).join(' '),
              fill: 'none',
              stroke: paperInkColor(draftStroke.color ?? '#e0554a', inverted),
              strokeWidth: draftStroke.width,
              opacity: draftStroke.opacity,
              vectorEffect: 'non-scaling-stroke',
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            })),
          shapeDraft === null
            ? null
            : h('svg', {
              className: 'md-annot-ink',
              viewBox: '0 0 1 1',
              preserveAspectRatio: 'none',
              'aria-hidden': true,
            }, h(ShapeMark, {
              entry: {
                kind: 'shape',
                ...shapeDraft,
                x: Math.min(shapeDraft.x0, shapeDraft.x1),
                y: Math.min(shapeDraft.y0, shapeDraft.y1),
                w: Math.abs(shapeDraft.x1 - shapeDraft.x0),
                h: Math.abs(shapeDraft.y1 - shapeDraft.y0),
              },
              roughness: shapeRoughness,
            })),
          // The same dashed box the reader draws while a text area is dragged:
          // without it the drag looks like a dead click until the release.
          sideTextDraft === null
            ? null
            : h('svg', {
              className: 'md-annot-ink',
              viewBox: '0 0 1 1',
              preserveAspectRatio: 'none',
              'aria-hidden': true,
            }, h('rect', {
              className: 'md-text-draft',
              x: Math.min(sideTextDraft.x0, sideTextDraft.x1),
              y: Math.min(sideTextDraft.y0, sideTextDraft.y1),
              width: Math.abs(sideTextDraft.x1 - sideTextDraft.x0),
              height: Math.abs(sideTextDraft.y1 - sideTextDraft.y0),
              fill: 'none',
              style: { stroke: 'var(--annot-ui-ink, #2f6df6)' },
              strokeWidth: 1.5,
              strokeDasharray: '5 4',
              vectorEffect: 'non-scaling-stroke',
            })),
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
            }),
          sideSnipSelection,
          // With the box tool picked the boxes move and resize in place, and a
          // right-click deletes one (undo brings it back). The text layer is
          // repeated here so moving a box keeps the revealed words visible.
          overlayTextReady ? h(OverlayTextLayer, { blocks: overlayTextBlocks, page: overlayPageSize, masks }) : null,
          tool === 'mask'
            ? h(MaskBoxes, {
              masks,
              image: overlayTextReady ? '' : maskImage,
              onChange: (index, mask) => commitMasks(masksRef.current.map((item, position) => (position === index ? mask : item))),
              onDelete: index => commitMasks(masksRef.current.filter((item, position) => position !== index)),
            })
            : null,
          noteEdit === null
            ? null
            : h(NoteEditor, {
              key: `note-${noteEdit.id}`,
              draft: noteEdit,
              unbounded: true,
              onChange: changeNote,
              onSave: () => saveNote(noteEdit.id),
              onCancel: cancelNote,
            }))

      // The chapter's question marks: loaded here, saved here, shared with the
      // reader through the chapter's view link. A produced PDF has no chapter
      // questions (T-16): a product pane loads none, and its questions wait for
      // P3's session choice.
      useEffect(() => {
        if (paneReadOnly) return undefined
        let cancelled = false
        void loadChapterQuestions(bookId, code).then(payload => {
          if (cancelled) return
          questionsRef.current = payload.questions
          questionsNext.current = payload.next
          setQuestions(payload.questions)
        }).catch(() => {
          // A chapter with no readable questions file simply has none.
        })
        return () => { cancelled = true }
      }, [bookId, code, questionRev, paneReadOnly])
      const questionCommitting = createQuestionCommitting({
        bookId,
        code,
        origin: 'side',
        questionsRef,
        nextRef: questionsNext,
        setQuestions,
        bumpQuestionEdits,
        seenQuestionRev,
        onFailure: () => { notifySide(format('questionSaveFailed')) },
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
        const cached = readCachedChapterSource(bookId, code)
        const source = cached !== null ? cached : await readChapterSource(bookId, code)
        const row = source === null ? null : addressAtPage(source, page)
        return row === null ? '' : row.id
      }
      const createQuestion = rect => {
        // Same gap-filling number as the reader: one numbering rule for both.
        const number = nextQuestionNumber(questionsRef.current)
        const question = {
          id: createQuestionId(),
          name: `疑问 ${number}`,
          // The chapter page, not the clamped document page: a translated file
          // with fewer pages must not rename the page the mark belongs to.
          page,
          rect,
          createdAt: Date.now(),
        }
        commitQuestions([...questionsRef.current, question], Math.max(questionsNext.current, number + 1))
        // Drawing only records the mark. Filling the composer is an explicit
        // 「加入聊天」 from the mark's menu, never a side effect of drawing.
      }
      const flashQuestion = id => {
        setQuestionFlash(id)
        window.setTimeout(() => setQuestionFlash(current => (current === id ? '' : current)), 1800)
      }
      // Undo follows the last kind of edit, like the reader: a deleted mark is
      // restored from the chapter's question stack, ink from the page's stack.
      const editKey = chapterKey(bookId, code)
      const questionUndoCount = questionUndoDepth(editKey)
      const questionRedoCount = questionRedoDepth(editKey)
      const questionKindActive = tool === 'question' || (chapterEditKind.get(editKey) ?? 'ink') === 'question'
      const undoCount = questionKindActive ? questionUndoCount : historyCounts.undo
      const redoCount = questionKindActive ? questionRedoCount : historyCounts.redo
      const undoOne = () => {
        if (questionKindActive && questionUndoCount > 0) {
          const snapshot = undoQuestionEdit(editKey, { questions: questionsRef.current, next: questionsNext.current })
          if (snapshot !== null) {
            commitQuestions(snapshot.questions, snapshot.next, false)
            return
          }
        }
        undoPage()
      }
      const redoOne = () => {
        if (questionKindActive && questionRedoCount > 0) {
          const snapshot = redoQuestionEdit(editKey, { questions: questionsRef.current, next: questionsNext.current })
          if (snapshot !== null) {
            commitQuestions(snapshot.questions, snapshot.next, false)
            return
          }
        }
        redoPage()
      }
      useEffect(() => {
        const onKeyDown = event => {
          // With the full reader open, its handler owns Ctrl+Z/Y; this one only
          // serves the standalone right-column preview. In split mode there is
          // no reader, so the focused pane is the one that answers.
          if (!paneFocused) return
          if (typeof document !== 'undefined' && document.querySelector('.md-reader') !== null) return
          if (!(event.ctrlKey === true || event.metaKey === true) || event.altKey === true) return
          const key = String(event.key).toLowerCase()
          if (key !== 'z' && key !== 'y') return
          const target = event.target
          if (target !== null && target !== undefined && typeof target.tagName === 'string'
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)) return
          if (noteEditRef.current !== null) return
          const redo = key === 'y' || (key === 'z' && event.shiftKey === true)
          if (redo ? redoCount === 0 : undoCount === 0) return
          event.preventDefault()
          event.stopPropagation()
          if (redo) redoOne()
          else undoOne()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [undoCount, redoCount, paneFocused])

      const questionLayer = h(QuestionMarks, {
        // Annotations read by the chapter page too; the displayed page may be
        // clamped when the translated file has fewer pages.
        questions: questions.filter(item => Number(item.page) === page),
        active: tool === 'question',
        create: tool === 'question',
        reading: tool === '',
        flash: questionFlash,
        onCreate: rect => createQuestion(rect),
        onCommit: (id, rect) => commitQuestions(questionsRef.current.map(item => (item.id === id ? { ...item, rect } : item)), questionsNext.current),
        onDelete: id => commitQuestions(questionsRef.current.filter(item => item.id !== id), questionsNext.current),
        onRename: (id, name) => commitQuestions(questionsRef.current.map(item => (item.id === id ? { ...item, name } : item)), questionsNext.current),
        onAsk: question => {
          void questionPageAddress(question.page).then(address => addQuestionToChat(bookId, code, question, address))
        },
      })
      // The current page keeps the interactive question layer; every other
      // mounted page gets a read-only copy so a continuous scroll never unmounts
      // a box while the page is still in view.
      const sideNeighbourOverlay = page => {
        const ink = h(StaticInk, {
          key: `side-ink-${page}`,
          bookId,
          code,
          page,
          // The same document key the store uses: a product or translated
          // page must not paint the chapter's neighbour-page ink.
          document: inkDocument,
          rev: annotRev + inkRev,
        })
        const marks = questions.filter(item => Number(item.page) === page)
        if (marks.length === 0) return ink
        return [
          ink,
          h(QuestionMarks, {
            key: `side-questions-${page}`,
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
      // The same plane edge as the reader, with the same "+" squares: the plane
      // is shared, so widening it in one pane is immediately true in the other.
      const sideBounds = h(PlaneBounds, { margins: planeMargins, onExpand: expandSidePlane })
      // The pointer layer covers the preview's viewport so a mark may start
      // outside the page, exactly like the reader. PdfViewer wraps it outside
      // the scroller, so scrolling cannot uncover it. The box tool is the
      // exception, again like the reader: its boxes keep their own pointer
      // layer inside the page box (drag the grip, pull a handle, right-click
      // to delete), so a viewport layer above them would eat every one of
      // those gestures (T-10).
      const sideMarkTool = tool !== '' && tool !== 'hand' && tool !== 'question' && tool !== 'mask'
      const sideCapture = sideMarkTool
        ? h('div', {
          className: tool === 'snip' ? 'md-canvas-capture md-snip-capture' : 'md-canvas-capture',
          'data-tool': tool,
          onPointerDown: editDown,
          onWheel: forwardWheel,
          onPointerMove: editMove,
          onPointerUp: editUp,
          onPointerLeave: editUp,
          onPointerCancel: editUp,
          onContextMenu: event => {
            event.preventDefault()
            const point = pointOf(event)
            const found = point === null ? -1 : strokesRef.current.findIndex(entry => entry.kind === 'text' && hitTest(entry, point))
            if (found < 0) return
            event.preventDefault()
            event.stopPropagation()
            commitStrokes(strokesRef.current.filter((entry, index) => index !== found))
            setSelection(null)
          },
        })
        : null

      // Feedback from a menu action that runs outside a component message line.
      const notifySide = text => {
        const menus = clientContext === null ? null : clientContext.get('contextMenus')
        if (menus !== null && menus !== undefined && typeof menus.notify === 'function') menus.notify(text)
      }

      // The preview's actions live in the shared context menu. It is registered
      // once for the whole target kind and asks the mounted preview for actions,
      // so the menu always reflects the live page, mode and zoom.
      const menuState = useRef(null)
      menuState.current = {
        page, count, mode, autoFit, follow, phase, bookId, code, target, tool, toolsHidden,
        strokes: strokes.length, masks: masks.length,
        undo: undoCount, redo: redoCount,
        paperMode: paper.mode,
        enhance: sideEnhance,
        tabActions: info.tab.actions,
      }
      // The menu resolves once per target kind; reading the actions from a ref
      // keeps it from capturing a stale page's undo stack.
      const historyActions = useRef({ undo: undoPage, redo: redoPage })
      // The hidden-toolbar menu captures its actions through this ref; point it
      // at the same routing the visible buttons use.
      historyActions.current = { undo: undoOne, redo: redoOne }
      const menuActions = useCallback(() => {
        const state = menuState.current
        if (state === null) return []
        const ready = state.phase === 'ready'
        const check = on => (on ? '✓ ' : '')
        // The chapter's own conversations, as the session list knows them now.
        const conversations = chapterSessions(state.bookId, state.code)
        // Grouped like pages of a tiny menu: paging, tools, zoom, mode, sessions,
        // and a preview group for the housekeeping rows. Seven root rows beat
        // fourteen, and submenus only open when asked for.
        return [
          {
            id: 'paging',
            label: format('sideMenuPaging'),
            children: [
              { id: 'prev', label: format('readerPrev'), disabled: !ready || state.page <= 1, run: () => goPage(state.page - 1) },
              { id: 'next', label: format('readerNext'), disabled: !ready || state.count === 0 || state.page >= state.count, run: () => goPage(state.page + 1) },
              { id: 'first', label: format('readerFirst'), disabled: !ready || state.page <= 1, run: () => goPage(1) },
              {
                id: 'goto',
                label: format('sideMenuGoto'),
                disabled: !ready || state.count === 0,
                run: () => {
                  // The input lives in the toolbar, so a hidden toolbar comes
                  // back for the jump (the saved preference is untouched).
                  setGotoOpen(true)
                  if (state.toolsHidden) {
                    sideMotion.current.restoreFocus = false
                    if (prefersReducedMotion()) setToolsHidden(false)
                    else setToolsMotion('opening')
                  }
                },
              },
            ],
          },
          {
            id: 'tools',
            label: format('sideMenuTools'),
            children: [
              { id: 'pen', label: `${check(state.tool === 'pen')}${format('annotPen')}`, run: () => toggleTool('pen') },
              { id: 'hand', label: `${check(state.tool === 'hand')}${format('annotHand')}`, run: () => toggleTool('hand') },
              { id: 'erase', label: `${check(state.tool === 'erase')}${format('annotErase')}`, run: () => toggleTool('erase') },
              { id: 'text', label: `${check(state.tool === 'text')}${format('annotText')}`, run: () => toggleTool('text') },
              { id: 'readtext', label: `${check(state.tool === 'readtext')}${format('textSelect')}`, run: () => toggleTool('readtext') },
              { id: 'snip', label: `${check(state.tool === 'snip')}${format('annotSnip')}`, disabled: state.phase !== 'ready', run: () => toggleTool('snip') },
              { id: 'mask', label: `${check(state.tool === 'mask')}${format('translateBox')}`, disabled: state.overlayUnavailable === true, run: () => toggleTool('mask') },
              {
                id: 'undo',
                label: format('undo'),
                disabled: state.undo === 0,
                separatorBefore: true,
                run: () => historyActions.current.undo(),
              },
              {
                id: 'redo',
                label: format('redo'),
                disabled: state.redo === 0,
                run: () => historyActions.current.redo(),
              },
              {
                id: 'clear-annots',
                label: format('sideMenuClearAnnots'),
                disabled: state.strokes === 0,
                separatorBefore: true,
                run: () => commitStrokes([]),
              },
              {
                id: 'clear-masks',
                label: format('sideMenuClearMasks'),
                disabled: state.masks === 0,
                run: () => commitMasks([]),
              },
            ],
          },
          {
            id: 'zoom',
            label: format('sideMenuZoom'),
            children: [
              { id: 'zoom-in', label: format('readerZoomIn'), run: () => zoomSideBy(1.2) },
              { id: 'zoom-out', label: format('readerZoomOut'), run: () => zoomSideBy(1 / 1.2) },
              { id: 'fit', label: format('readerFit'), run: () => fitToColumn() },
              { id: 'auto-fit', label: `${check(state.autoFit)}${format('sideMenuAutoFit')}`, run: () => toggleAutoFit() },
              {
                id: 'follow',
                label: `${check(state.follow)}${format('sideMenuFollowReader')}`,
                separatorBefore: true,
                run: () => toggleFollow(),
              },
              {
                id: 'center-plane',
                label: format('canvasCenter'),
                run: () => setSidePan({ x: 0, y: 0 }),
              },
            ],
          },
          {
            id: 'mode',
            label: format(state.mode === 'single' ? 'readerModeContinuous' : 'readerModeSingle'),
            separatorBefore: true,
            run: () => changeMode(state.mode === 'single' ? 'continuous' : 'single'),
          },
          {
            id: 'paper',
            label: `${format('paperInvert')} · ${paperModeLabel(state.paperMode)}`,
            run: () => paper.setMode(nextPaperMode(state.paperMode)),
          },
          {
            id: 'enhance',
            label: `${check(state.enhance !== 'off')}${format('paperEnhance')}`,
            children: [['off', 'paperEnhanceOff'], ['soft', 'paperEnhanceSoft'], ['clear', 'paperEnhanceClear'], ['ink', 'paperEnhanceInk']].map(([value, key]) => ({
              id: `enhance-${value}`,
              label: `${check(state.enhance === value)}${format(key)}`,
              run: () => setSideEnhance(value),
            })),
          },
          {
            id: 'sessions',
            label: format('sideMenuSessions'),
            children: [
              ...(conversations.length === 0
                ? [{ id: 'session-none', label: format('sideSessionsEmpty'), disabled: true }]
                : conversations.map(entry => ({
                  id: `session-${entry.id}`,
                  label: entry.label,
                  run: () => {
                    if (!openHostSession(entry.id)) notifySide(format('sessionUnavailable'))
                  },
                }))),
              // Starting a conversation stays apart from the list above: a new one
              // never looks like one of the user's existing conversations. Only the
              // three chat slots are offered; 提取 / 导读 are no longer new-session
              // types (their old conversations still open from the list above).
              ...CHAT_SLOTS.map(mode => ({
                id: `session-new-${mode}`,
                label: `＋ ${format(`mode.${mode}`)}`,
                separatorBefore: mode === CHAT_SLOTS[0],
                run: () => requestDeskSession(state.bookId, state.code, mode),
              })),
            ],
          },
          {
            id: 'desk',
            label: format('sideOpenInDesk'),
            disabled: state.target === null,
            run: () => requestDeskOpen(state.bookId, state.code, state.page),
          },
          {
            id: 'preview',
            label: format('sideMenuPreview'),
            separatorBefore: true,
            children: [
              { id: 'reload', label: format('sideMenuReload'), run: () => setDocRev(value => value + 1) },
              { id: 'toolbar', label: format(state.toolsHidden ? 'sideShowToolbar' : 'sideHideToolbar'), run: () => toggleTools() },
              {
                id: 'close',
                label: format('sideMenuClose'),
                separatorBefore: true,
                run: () => {
                  const actions = state.tabActions
                  if (actions !== null && actions !== undefined && typeof actions.close === 'function') actions.close()
                },
              },
            ],
          },
        ]
          // A pane's menu is the preview's own (the T-38 rows): the conversation
          // list reaches the tab it was opened from, and `在桌面打开` / `关闭 tab`
          // belong to the right column's tab. A pane has no tab actions, so the
          // close row would be a dead click.
          .filter(item => !paneMode || (item.id !== 'sessions' && item.id !== 'desk'))
          .map(item => (paneMode && item.id === 'preview' && Array.isArray(item.children)
            ? { ...item, children: item.children.filter(child => child.id !== 'close') }
            : item))
        // The action bodies read `menuState`, so only the constructors matter.
      }, [fitToColumn, goPage, paneMode, paper.setMode, setSideEnhance, toggleAutoFit, toggleFollow, zoomSideBy])

      const openSideMenu = useCallback(event => {
        if (event !== null && event !== undefined) {
          event.preventDefault()
          event.stopPropagation()
        }
        const node = event !== null && event !== undefined && event.currentTarget !== undefined ? event.currentTarget : null
        const rect = node !== null && typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null
        const blank = event === null || event === undefined || (event.clientX === 0 && event.clientY === 0)
        const point = blank && rect !== null
          ? { x: rect.left + 8, y: rect.bottom - 2 }
          : { x: event.clientX, y: event.clientY }
        const menus = clientContext === null ? null : clientContext.get('contextMenus')
        if (menus === null || menus === undefined || typeof menus.open !== 'function') {
          // No shared menu in this build: show the same rows in the panel, so a
          // right-click is never a dead end.
          setFallbackMenu({ x: point.x, y: point.y })
          return
        }
        setFallbackMenu(null)
        // A pane names itself so the resolver picks this pane's provider; the
        // right column keeps the chapter target its menu has always used.
        const value = paneMode
          ? { bookId, code, page, key: menuKey }
          : { bookId, code, page }
        try {
          menus.open({ kind: SIDE_MENU_KIND, value }, point)
        } catch (error) {
          // A mounted service that refuses to open must not eat the gesture.
          trace('side', 'menu open failed', String(error))
          setFallbackMenu({ x: point.x, y: point.y })
        }
      }, [bookId, code, menuKey, page, paneMode])

      // The shared menu closes from a document-level pointerdown listener. The
      // preview's own page surfaces stop propagation while a tool or a question
      // mark owns the press, so that listener never saw a click on the PDF and
      // the menu stayed open. Close it here first, before any tool consumes the
      // press: the dismiss click must not draw or select under the menu.
      // Right presses are left to the menu's own repeated-gesture handling.
      useEffect(() => {
        const node = sideRoot.current
        if (node === null) return undefined
        const onDown = event => {
          if (event.button === 2 || fallbackMenu !== null) return
          if (!(event.target instanceof Element) || event.target.closest('.md-side-body') === null) return
          const menus = clientContext === null ? null : clientContext.get('contextMenus')
          if (menus === null || menus === undefined || typeof menus.close !== 'function') return
          const active = menus.active === null || menus.active === undefined || typeof menus.active.getSnapshot !== 'function'
            ? null
            : menus.active.getSnapshot()
          if (active === null || active === undefined) return
          menus.close()
          event.preventDefault()
          event.stopPropagation()
        }
        node.addEventListener('pointerdown', onDown, true)
        return () => node.removeEventListener('pointerdown', onDown, true)
      }, [fallbackMenu])

      useEffect(() => {
        // One provider per mounted surface, registered while it is mounted and
        // removed on unmount. The right column contributes `book:code`; a split
        // pane contributes its own key, so both panes stay addressable at once.
        if (bookId === '' || code === '' || menuKey === '') return undefined
        const provider = () => menuActions()
        sideMenuProviders.set(menuKey, provider)
        return () => {
          if (sideMenuProviders.get(menuKey) === provider) sideMenuProviders.delete(menuKey)
        }
      }, [bookId, code, menuActions, menuKey])

      // The top bar's "叠加" frames the translated page, so it needs this
      // chapter's translation facts. It reads the shared per-chapter cache and,
      // when the reader is not mounted (restored tab, preview only), asks the
      // Host itself; an unknown answer keeps the button disabled until a query
      // fills it, so a reader-less preview does not stay locked (review W3).
      const translation = useTranslationFacts(bookId, code)
      const overlayUnavailable = translation.exists !== true || translation.translating === true
      // menuActions reads the live gates through menuState; the translation
      // facts it needs are resolved here, after that ref's literal was built.
      menuState.current.overlayUnavailable = overlayUnavailable
      useEffect(() => {
        if (bookId === '' || code === '' || translation.known) return undefined
        void refreshTranslationFacts(bookId, code)
        return undefined
      }, [bookId, code, translation.known])
      // The translation view picked last comes back here too (P1): both entries
      // read one key, so the column reopens whichever surface was used. It waits
      // for the chapter's translation facts (a view opened on a chapter with
      // none would show nothing), stays shut in a produced pane (translation is
      // a product-scope door there), and runs once per mount: a chapter switch
      // never reopens it by itself.
      const modeRestored = useRef(false)
      useEffect(() => {
        if (modeRestored.current) return
        if (translation.known !== true) return
        modeRestored.current = true
        if (paneReadOnly || translation.exists !== true) return
        const stored = readTranslateMode()
        if (stored === 'crop') setTool('mask')
        else if (stored === 'overlay') setCover(true)
      }, [paneReadOnly, translation.known, translation.exists])

      const body = target === null
        ? h('div', { className: 'md-reader-state', role: 'alert' }, format('sideForeign'))
        : phase === 'error'
          ? h('div', { className: 'md-reader-state md-state-error', role: 'alert' },
            h('div', null, error === '' ? format('readerFailed') : error),
            h('div', { className: 'md-state-actions' },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                onClick: () => setDocRev(value => value + 1),
              }, format('readerRetry'))))
          : doc === null || baseWidth === 0
            ? h('div', { className: 'md-reader-state', role: 'status' }, format('readerLoading'))
            : h(PdfViewer, {
              variant: 'stage',
              mode,
              doc,
              page: displayPage,
              count,
              scale: renderScale,
              fitScale: noopScale,
              fitMode: sideFitActive,
              fitPadAnchor: sideFitActive,
              onRefit: refitSide,
              onFitStart: onSideFitStart,
              stageRef: stage,
              onScale: noopScale,
              showBlocks: false,
              bookId,
              code,
              registerSlot,
              onError,
              // A far scroll (scrollbar drag / fling) lands outside the mounted
              // window; this preview's own 180 ms listener would only nudge the
              // window 12 pages at a time, so let the column report the page.
              onFollow: reportSide,
              isSettling,
              pan: mode === 'single' ? sidePan : null,
              // In single mode the hand may only move the page as far as the
              // page's own ink needs; otherwise it can drag a blank page up or
              // down and leave the preview looking empty.
              panNeeds: mode === 'single' ? sidePanNeeds : null,
              margins: planeMargins,
              onPan: setSidePan,
              panEnabled: tool === 'hand' && mode === 'single',
              scrollGrab: mode === 'continuous' && tool === 'hand',
              // The plane edge is fixed to the viewport (not a child of the
              // scroller) in single mode. As a child it extends the scrollable
              // area by whole plane margins, which is what made the preview
              // scroll through large blank areas after the page.
              stableHost: true,
              onExpandPlane: expandSidePlane,
              // The page's own layers; the plane edge is fixed outside the
              // scroller now, so it must not be repeated inside the page.
              // A pinned sheet must be reachable from this column too: the card
              // is the door to the editor, and the reader may show the preview
              // while the main pane is elsewhere.
              // A produced PDF draws and keeps its own notes here, under its own
              // document key. Its questions stay empty: the load door above never
              // opened for a product pane, so `questionLayer` has no items to
              // paint on its pages.
              children: [masksLayer, annotLayer, editLayer, questionLayer, textSelectLayer].filter(Boolean),
              // Continuous mode has no single page box: the same layers ride on
              // the page being read, so drawing and boxes work there too.
              overlay: [sideBounds, masksLayer, annotLayer, editLayer, questionLayer, textSelectLayer].filter(Boolean),
              overlayPage: displayPage,
              // Neighbour pages carry their own committed marks, exactly like
              // the reader, so panning the preview shows the same plane. Their
              // question boxes stay mounted while the page is in the band.
              overlayFor: sideNeighbourOverlay,
            })

      // A split pane follows the right column's toolbar preference (P1.5b 收尾):
      // hiding is about looks, not about one surface. The ⋯ handle is the door
      // back, and its menu carries the same `显示工具条` row.
      const hideTools = toolsHidden

      // Word-style group boxes (T-20261210-32): the top row keeps the paging
      // controls visible and folds the rest into title buttons. A group opens
      // in ONE popover under the pressed box (boss 2026-12-11 08:2x), not as a
      // strip across the row: the press measures the box against the row, and
      // the inline style clamps that anchor inside the pane. The split pane and
      // the right column are one component. 疑问 and 定理 are boxes too (boss
      // 2026-12-11 15:2x): their inline controls widened the row enough to wrap
      // it in a narrow pane.
      const groupLabel = key => format(GROUP_LABEL_KEYS[key] ?? key)
      const groupBox = key => h('div', {
        className: 'md-side-groupbox',
        'data-group': key,
      },
        h('button', {
          type: 'button',
          className: 'md-side-group-btn',
          'aria-haspopup': 'true',
          'aria-expanded': openGroup === key ? 'true' : 'false',
          onClick: event => {
            // The button's offsetParent is its group box, so measure the box
            // against the row, which is the popover's containing block.
            const box = event.currentTarget.closest('.md-side-groupbox')
            const row = box === null ? null : box.closest('.md-side-row-top')
            if (box !== null && row !== null) {
              setGroupAnchor({
                left: box.offsetLeft,
                width: box.offsetWidth,
                rowWidth: row.clientWidth,
              })
            }
            // The group popover and a notes panel must not overlap: opening a
            // box folds the notes row away.
            setNotesPanel({ owner: '', name: null })
            setOpenGroup(current => (current === key ? null : key))
          },
        }, groupLabel(key)),
      )

      // The controls each top-row box unfolds; the popover renders the matching
      // array under the pressed box, so it shows only that group's controls.
      const readGroup = [
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn',
          title: format('readerModeSingle'),
          'aria-label': format('readerModeSingle'),
          'aria-pressed': mode === 'single' ? 'true' : 'false',
          onClick: () => changeMode('single'),
        }, annotIcon('M6 3h7l5 5v13H6zM13 3v5h5')),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn',
          title: format('readerModeContinuous'),
          'aria-label': format('readerModeContinuous'),
          'aria-pressed': mode === 'continuous' ? 'true' : 'false',
          onClick: () => changeMode('continuous'),
        }, annotIcon('M5 7h9v13H5zM9 3h9v13')),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small',
          title: format('readerZoomOut'),
          'aria-label': format('readerZoomOut'),
          disabled: phase !== 'ready',
          onClick: () => zoomSideBy(1 / 1.2),
        }, '−'),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small',
          title: format('readerFit'),
          'aria-label': format('readerFit'),
          disabled: phase !== 'ready',
          onClick: () => fitToColumn(),
        }, '⤢'),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small',
          title: format('readerZoomIn'),
          'aria-label': format('readerZoomIn'),
          disabled: phase !== 'ready',
          onClick: () => zoomSideBy(1.2),
        }, '+'),
        h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small md-icon-btn',
          title: format('canvasCenterHint'),
          'aria-label': format('canvasCenter'),
          onClick: () => {
            setSidePan({ x: 0, y: 0 })
            if (mode === 'continuous') scrollToPage(page)
          },
        }, annotIcon('M12 4v16M4 12h16M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8')),
      ]
      const translateGroup = [
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn',
          disabled: overlayUnavailable || paneReadOnly,
          'aria-pressed': tool === 'mask' ? 'true' : 'false',
          title: format('overlayHint'),
          'aria-label': format('translateBox'),
          onClick: () => toggleTool('mask'),
        }, annotIcon('M4 4h16v16H4zM8 4v16M16 4v16')),
        // The reader's translation choices, plus 双语 in a split pane: the pair
        // is the split preset (P1.4), so a pane opens the other document next
        // to itself instead of drawing columns inside the preview.
        h(KitSelect, {
          className: 'md-side-translate',
          value: cover ? 'cover' : tool === 'mask' ? 'box' : '',
          disabled: overlayUnavailable || paneReadOnly,
          local: true,
          title: format('translateMenuHint'),
          label: format('translateMenu'),
          placeholder: format('translateMenu'),
          options: [
            { value: 'box', label: format('translateBox') },
            { value: 'cover', label: format('translateCover') },
            ...(paneMode && typeof props.onBilingual === 'function'
              ? [{ value: 'dual', label: format('translateDual') }]
              : []),
          ],
          onChange: id => {
            // The pick is the mode for both entries (P1): the reader reads the
            // same key, so whichever surface was used last is where the next
            // visit starts. Picking the current view again closes it, and a
            // close is not a view: it writes nothing.
            if (id === 'box') {
              setCover(false)
              toggleTool('mask')
              if (tool !== 'mask') writeTranslateMode('crop')
              return
            }
            if (id === 'dual') {
              setCover(false)
              writeTranslateMode('dual')
              // The option only exists when the handler does; the guard keeps
              // the call typed without changing what a click does.
              if (typeof props.onBilingual === 'function') props.onBilingual()
              return
            }
            setCover(value => !value)
            if (cover !== true) writeTranslateMode('overlay')
          },
        }),
      ]
      const undoGroup = [
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn',
          disabled: undoCount === 0,
          title: format('undoHint'),
          'aria-label': format('undo'),
          onClick: () => undoOne(),
        }, annotIcon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn',
          disabled: redoCount === 0,
          title: format('redoHint'),
          'aria-label': format('redo'),
          onClick: () => redoOne(),
        }, annotIcon('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3')),
      ]
      const viewGroup = [
        h('span', { className: 'md-side-zoom', title: format(autoFit ? 'sideAutoFitOn' : 'sideMenuZoom') },
          `${Math.round(shown * 100)}%`),
        // The reader's paper switch, one size down: same preference, same
        // icons, so the preview can be inverted without opening the reader.
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn md-side-paper',
          'aria-pressed': inverted ? 'true' : 'false',
          title: paperTitle,
          'aria-label': paperTitle,
          onClick: () => paper.setMode(nextPaperMode(paper.mode)),
        }, annotIcon(inverted ? PAPER_ICON_SUN : PAPER_ICON_MOON)),
      ]
      const questionGroup = [
        // The chapter's question jump is a product-scope door: a produced pane
        // loads no questions, so the select is disabled and says why.
        h(KitSelect, {
          className: 'md-question-jump',
          value: '',
          label: format('questionJump'),
          placeholder: questions.length === 0 ? format('questionJumpEmpty') : format('questionJump'),
          title: questions.length === 0 ? format('questionJumpEmpty') : questions.map(item => item.name).join(' / '),
          disabled: questions.length === 0,
          options: questions.map(item => ({ value: item.id, label: `${item.name} · 第 ${item.page} 页` })),
          onChange: id => {
            const found = questionsRef.current.find(item => item.id === id)
            if (found === undefined) return
            goPage(found.page)
            flashQuestion(found.id)
            // A jump only moves the page. Asking about the mark is the explicit
            // 「加入聊天」 on its own context menu.
          },
        }),
      ]
      const indexEntry = h(IndexDrawer, {
        bookId,
        code,
        page,
        pages: chapterPages,
        origin: 'side',
        // A produced PDF draws its own pagination; a pane owns its page and
        // jumps through its existing local writer instead of publishing one.
        enabled: paneName === '',
        onJump: target => {
          if (paneMode) {
            goPage(target.page)
            return
          }
          setChapterPage(bookId, code, 'side', target.page)
        },
      })
      // N2c/N4/N5: the chapter's notes job, its saved notebook and its review.
      // Only a chapter document has a source and a notebook: a produced PDF pane
      // (`paneName` names a file) has neither, so it shows no notes entries. A
      // translated chapter is still the same chapter, so it keeps them.
      //
      // Boss 2026-12-11 17:5x (screenshot): two sections always read as two
      // toolbar rows (`标注` on one line, `笔记` on the next). The three entries
      // therefore live inside the marking section through a `display: contents`
      // group: it adds no box of its own, so a normal pane keeps the entries on
      // the marking line, and a genuinely narrow one wraps them inside that same
      // surface. Its `data-label` is the `笔记` word that separates the two tool
      // sets. One of the notes panels is open at a time, and a second press on
      // the same entry closes its panel.
      const chapterDocument = paneName === '' && bookId !== '' && code !== ''
      // B1 (2026-12-11): a split pane hands the chapter's notebook entry an
      // `onOpen`, so the entry lights the notebook tab instead of opening the
      // floating panel. The pane binds it to the *other* half (boss 17:5x), so
      // the document here keeps its place. The right column has no tab strip
      // and keeps the panel, which is why the entries' controlled state stays
      // wired below.
      const openNotebook = typeof props.onOpenNotebook === 'function' ? props.onOpenNotebook : null
      // Which owner the open panel belongs to; a switch reads as closed.
      const notesOwner = `${bookId}|${code}|${paneKey}`
      const activeNotesPanel = notesPanel.owner === notesOwner ? notesPanel.name : null
      const closeNotesPanel = () => setNotesPanel({ owner: '', name: null })
      const toggleNotesPanel = name => {
        setOpenGroup(null)
        setNotesPanel(current => ({
          owner: notesOwner,
          name: (current.owner === notesOwner ? current.name : null) === name ? null : name,
        }))
      }
      const notesRow = chapterDocument
        ? h('div', {
          className: 'md-side-section md-side-notes',
          'data-label': format('noteGroup'),
          // Zero-box group: its children are laid out by the marking section,
          // so the notes share the 标注 line instead of opening a block below.
          style: { display: 'contents' },
        },
          h(NoteViewButton, {
            key: `note-view|${chapterKey(bookId, code)}`,
            bookId,
            code,
            zone: true,
            open: activeNotesPanel === 'view',
            onToggle: () => toggleNotesPanel('view'),
            onClose: closeNotesPanel,
            // A pane's entry opens the notebook tab; the right column's opens
            // the panel above. `active` is never true here: a pane showing the
            // notebook draws that instead of this toolbar.
            onOpen: openNotebook,
            active: false,
            // The row owns the review entry and its panel; the view entry
            // drops the nested copy it keeps for the 100% reader bar.
            review: false,
            figureAddon: props.figureAddon === true,
          })
        )
        : null
      const groupContent = {
        question: questionGroup,
        readerSectionRead: readGroup,
        readerSectionTranslate: translateGroup,
        undo: undoGroup,
        readerSectionView: viewGroup,
      }

      return h(PaperInvertProvider, { value: inverted }, h('div', {
        className: 'md-side',
        ref: sideRoot,
        'data-mode': mode,
        'data-pane': paneMode ? 'true' : undefined,
        // During a fold/unfold the chrome stays in its shown geometry so the
        // FLIP offsets stay symmetric; toolsHidden only commits at the end.
        'data-toolbar': hideTools && toolsMotion === null ? 'hidden' : 'shown',
        'data-motion': toolsMotion === null ? undefined : toolsMotion,
        'data-paper': inverted ? 'invert' : undefined,
        'data-enh': enhActive(sideEnhance) ? sideEnhance : undefined,
        onContextMenu: openSideMenu,
      },
        h(EnhanceDefs, { key: 'enh-defs' }),
        hideTools && toolsMotion === null
          // The way back to the toolbar: a handle that appears when the pointer
          // is over the preview, without taking any layout space. Both surfaces
          // open their menu here; a pane shows the handle always, and the menu's
          // toolbar row brings the toolbar back.
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-side-handle',
            title: format('sideShowToolbar'),
            'aria-label': format('sideShowToolbar'),
            'aria-haspopup': 'menu',
            disabled: target === null,
            onClick: event => openSideMenu(event),
          }, '⋯')
          : null,
        // Boss 2026-12-11: with the toolbar hidden, reaching the menu just to
        // bring it back was two presses. A chip beside the ⋯ handle restores
        // the toolbar at once; the handle keeps the menu and the menu keeps its
        // 「显示工具条」 row. Both chips are 32px boxes in the stylesheet and the
        // handle's `right: 8 + 32 + 8` spaces the pair an exact 8px apart, so
        // nothing here measures it.
        // It stays live without a menu target: the toolbar preference is the
        // preview's own, so the way back must not depend on an open document.
        hideTools && toolsMotion === null
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-side-quick',
            title: format('sideShowToolbar'),
            'aria-label': format('sideShowToolbar'),
            onClick: () => toggleTools(),
          }, annotIcon('M4 15l8-8 8 8M5 20h14'))
          : null,
        hideTools && toolsMotion === null ? null : h('div', {
          className: 'md-side-bar',
          ref: sideBarRef,
          // The bar is an overlay only while the FLIP moves; inert + the
          // stylesheet's pointer-events keep the moving buttons out of reach.
          inert: toolsMotion === null ? undefined : '',
          // The hide control below is placed against this bar, not the pane
          // (boss 2026-12-11 17:5x). The base rule is already `position:
          // relative`; during motion it is lifted so the body can fill the
          // pane and translate as one stage beneath it.
          style: toolsMotion === null
            ? { position: 'relative' }
            : { position: 'absolute', top: 0, left: 0, right: 0 },
        },
          h('div', { className: 'md-side-row md-side-row-top' },
            h('div', { className: 'md-side-pager' },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                title: format('readerPrev'),
                'aria-label': format('readerPrev'),
                disabled: page <= 1 || phase !== 'ready',
                onClick: () => goPage(page - 1),
              }, '‹'),
              gotoOpen
                ? h(KitInput, {
                  key: 'goto',
                  ref: gotoInput,
                  className: 'md-side-goto',
                  type: 'text',
                  inputMode: 'numeric',
                  defaultValue: String(page),
                  'aria-label': format('sideGotoPrompt'),
                  title: format('sideGotoPrompt'),
                  onKeyDown: event => {
                    event.stopPropagation()
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      setGotoOpen(false)
                      return
                    }
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    const wanted = Number.parseInt(event.currentTarget.value, 10)
                    setGotoOpen(false)
                    if (Number.isFinite(wanted)) goPage(wanted)
                  },
                  onBlur: () => setGotoOpen(false),
                })
                : h(KitButton, {
                  type: 'button',
                  className: 'md-btn md-btn-small md-side-count',
                  title: format('sideGotoHint'),
                  'aria-label': format('sideMenuGoto'),
                  disabled: count === 0 || phase !== 'ready',
                  onClick: () => setGotoOpen(true),
                }, count === 0 ? String(page) : `${page} / ${count}`),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                title: format('readerNext'),
                'aria-label': format('readerNext'),
                disabled: count === 0 || page >= count || phase !== 'ready',
                onClick: () => goPage(page + 1),
              }, '›'),
            ),
            // The page number stays between its two arrows. The question jump
            // and address chip used to unfold here and wrapped a narrow pane's
            // top row, so each is a title box now (boss 2026-12-11 15:2x).
            groupBox('question'),
            groupBox('readerSectionRead'),
            groupBox('readerSectionTranslate'),
            groupBox('undo'),
            groupBox('readerSectionView'),
            h('span', { className: 'md-side-gap', 'aria-hidden': true }),
            // Both surfaces open the shared menu with ⋯: the right column and a
            // split pane (whose menu rows are cut for a pane). A pane's hide
            // action sits at the bar's bottom-right corner (below).
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-side-more',
              title: format('sideMenuHint'),
              'aria-label': format('sideMenuMore'),
              'aria-haspopup': 'menu',
              disabled: target === null,
              onClick: event => openSideMenu(event),
            }, '⋯'),
            // ONE popover, as the row's last child, opens under the box that
            // was pressed: the inline style overrides the base rule's
            // full-row left/right, so its width follows its content.
            openGroup === null
              ? null
              : h('div', {
                className: 'md-side-popover',
                style: groupPopoverStyle(groupAnchor),
                role: 'group',
                'aria-label': groupLabel(openGroup),
              }, ...(groupContent[openGroup] ?? [])),
          ),
          // The marking tools stay unfolded on the row below; the notes entries
          // close that same row. The row is the panels' `position: relative`
          // zone, so they open under the bar's full width.
          h('div', {
            className: 'md-side-row md-side-row-annot',
            style: { position: 'relative' },
          },
            h('div', {
              className: 'md-side-section',
              'data-label': format('readerSectionAnnot'),
            },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                'aria-pressed': tool === 'select' ? 'true' : 'false',
                title: format('annotSelect'),
                'aria-label': format('annotSelect'),
                onClick: () => toggleTool('select'),
              }, annotIcon('M5 3l7 17 2-7 7-2z')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                'aria-pressed': tool === 'hand' ? 'true' : 'false',
                title: format('annotHand'),
                'aria-label': format('annotHand'),
                onClick: () => toggleTool('hand'),
              }, annotIcon('M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                'aria-pressed': tool === 'pen' ? 'true' : 'false',
                title: format('annotHint'),
                'aria-label': format('annotPen'),
                onClick: () => toggleTool('pen'),
              }, annotIcon('M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                'aria-pressed': tool === 'erase' ? 'true' : 'false',
                title: format('annotEraseHint'),
                'aria-label': format('annotErase'),
                onClick: () => toggleTool('erase'),
              }, annotIcon(ERASER_ICON)),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                'aria-pressed': tool === 'text' ? 'true' : 'false',
                title: format('annotTextHint'),
                'aria-label': format('annotText'),
                onClick: () => toggleTool('text'),
              }, annotIcon('M4 6h16M12 6v13M9 19h6')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                disabled: !canSelectText,
                'aria-pressed': tool === 'readtext' ? 'true' : 'false',
                title: format('textSelect'),
                'aria-label': format('textSelect'),
                onClick: () => toggleTool('readtext'),
              }, annotIcon('M4 3h4M4 7h4M4 11h4M12 5h8M12 10h8M12 15h8M4 19h16')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-icon-btn',
                disabled: paneReadOnly,
                'aria-pressed': tool === 'question' ? 'true' : 'false',
                title: format('questionTool'),
                'aria-label': format('questionTool'),
                onClick: () => toggleTool('question'),
              }, annotIcon('M4 4h16v16H4zM9.6 9.6a2.4 2.4 0 1 1 3.3 2.2c-.7.3-1 .8-1 1.4v.4M12 16.6h.01')),
              // The index SVG trigger sits in the annotation group (split pane
              // and right preview alike), not in the folding top row.
              indexEntry,
              // Boss 2026-12-11 17:5x: the notes entries belong to this same
              // section, after the marking tools; a second section read as a
              // second toolbar row. `notesRow` is the zero-box group above.
              notesRow,
            ),
          ),
          // A pane has no tab strip, so its hide control rides the toolbar's
          // own bottom-right corner (boss 2026-12-11 17:5x): inside the bar it
          // hides, instead of floating over the preview. The hidden state still
          // restores through the ⋯ handle above, whose menu offers the same row.
          paneMode && !hideTools
            ? h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-side-hide',
              title: format('sideHideToolbar'),
              'aria-label': format('sideHideToolbar'),
              onClick: () => toggleTools(),
              // Inline only: the shared stylesheet is not this change's to
              // edit. The `.md-btn` chrome keeps its normal hover; only the
              // placement and the compact square are set here. The button is
              // the bar's last child and the bar is `position: relative`, so
              // "bottom-right" means the toolbar's corner, not the pane's.
              style: {
                position: 'absolute',
                right: '8px',
                bottom: '8px',
                zIndex: 42,
                boxSizing: 'border-box',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '32px',
                height: '32px',
                padding: 0,
              },
            }, annotIcon('M4 15l8-8 8 8M5 20h14'))
            : null,
        ),
        // The pointer layer lives beside the scroller, not inside it: it must
        // cover the visible preview at any scroll offset, and it must not be
        // pushed around by the stage's own positioning.
        h('div', { className: 'md-side-body', ref: sideBodyRef }, body, sideCapture,
          snipNotice === '' ? null : h('div', { className: 'md-snip-notice', role: 'status' }, snipNotice)),
        h('div', { className: 'md-rail-tab md-side-rail-tab', 'data-side': 'right', 'aria-hidden': true }, '‹'),
        h('div', {
          className: 'md-rail-wrap md-side-rail-wrap',
          'data-side': 'right',
          onPointerLeave: leaveSidePanel,
        },
          h('div', { className: 'md-rail md-side-rail' },
            sideRailTool('select', 'annotSelect', 'M5 3l7 17 2-7 7-2z'),
            sideRailTool('hand', 'annotHand', 'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'),
            sideRailTool('pen', 'annotPen', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'),
            sideRailTool('erase', 'annotErase', ERASER_ICON),
            sideRailTool('text', 'annotText', 'M4 6h16M12 6v13M9 19h6'),
            sideRailTool('snip', 'annotSnip', SNIP_ICON, phase !== 'ready', format('annotSnipHint')),
            sideRailTool('question', 'questionTool', 'M4 4h16v16H4zM9.6 9.6a2.4 2.4 0 1 1 3.3 2.2c-.7.3-1 .8-1 1.4v.4M12 16.6h.01'),
            sideRailTool('line', 'shapeLine', 'M4 20 20 4'),
            sideRailTool('arrow', 'shapeArrow', 'M4 20 20 4M10 4h10v10'),
            sideRailTool('rect', 'shapeRect', 'M4 5h16v14H4z'),
            sideRailTool('diamond', 'shapeDiamond', 'M12 3 21 12 12 21 3 12z'),
            sideRailTool('ellipse', 'shapeEllipse', 'M12 5c5 0 8 3 8 7s-3 7-8 7-8-3-8-7 3-7 8-7z'),
            sideRailTool('mask', 'translateBox', 'M4 4h16v16H4zM8 4v16M16 4v16', overlayUnavailable),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: undoCount === 0,
              title: format('undoHint'), 'aria-label': format('undo'),
              onClick: () => undoOne(),
            }, annotIcon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: redoCount === 0,
              title: format('redoHint'), 'aria-label': format('redo'),
              onClick: () => redoOne(),
            }, annotIcon('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3'))
          ),
          sidePanel && sidePanelTool !== ''
            ? h('div', {
              className: 'md-rail-panel',
              'data-side': 'right',
              style: sideAnchor === null ? undefined : { top: `${sideAnchor}px` },
              onPointerEnter: keepSidePanel,
            },
              h('div', { className: 'md-rail-panel-title' },
                `${format('toolSettings')} · ${format(TOOL_LABELS[sidePanelTool] ?? 'annotPen')}`),
              sidePanelTool === 'text'
                ? h(NoteStyleControls, { style: noteEdit ?? noteStyle, onChange: changeNoteStyle })
                : sidePanelTool === 'snip'
                  ? h('p', { className: 'md-rail-panel-hint' }, format('annotSnipHint'))
                : sidePanelTool === 'question'
                  ? h('p', { className: 'md-rail-panel-hint' }, format('questionPanelHint'))
                  : sidePanelTool === 'mask'
                  ? h('p', { className: 'md-rail-panel-hint' }, format('toolPanelMaskHint'))
                  : sidePanelTool === 'erase'
                    ? h(React.Fragment, null,
                      h('p', { className: 'md-rail-panel-hint' }, format('annotEraseHint')),
                      // The reader's own slider, same range and step, writing
                      // the one shared `eraseSize`: moving it here moves the
                      // reader's pad too, and vice versa.
                      h('div', { className: 'md-note-style-row' },
                        h('span', { className: 'md-note-style-label' }, format('annotEraseSize')),
                        h('input', {
                          type: 'range', min: 8, max: 40, step: 2,
                          value: sideEraseSize,
                          'aria-label': format('annotEraseSize'),
                          onChange: event => setSideEraseSize(Number(event.target.value) || 14),
                        }),
                        h('span', { className: 'md-note-size-value' }, `${sideEraseSize}px`)
                      ))
                    : sidePanelTool === 'pen'
                      ? h(PenStyleControls, {
                        color: sideColor,
                        width: sideWidth,
                        highlight: sideHighlight,
                        highlightColor: sideHighlightColor,
                        highlightWidth: sideHighlightWidth,
                        onColor: setSideColor,
                        onWidth: setSideWidth,
                        onHighlight: setSideHighlight,
                        onHighlightColor: setSideHighlightColor,
                        onHighlightWidth: setSideHighlightWidth,
                      })
                      : h(React.Fragment, null,
                        h('div', { className: 'md-note-style-row' },
                          h('span', { className: 'md-note-style-label' }, format('annotColor')),
                          penPalette(inverted).map((color, index) => h(KitButton, {
                            key: color,
                            type: 'button',
                            className: 'md-note-color',
                            style: { background: color },
                            'data-on': (index === 0 ? isMonoInk(sideColor) : sideColor === color) ? 'true' : undefined,
                            'aria-label': color,
                            onMouseDown: event => event.preventDefault(),
                            onClick: () => setSideColor(color),
                          }))
                        ),
                        h('div', { className: 'md-note-style-row' },
                          h('span', { className: 'md-note-style-label' }, format('annotWidthHint')),
                          h('input', {
                            type: 'range', min: 1, max: 10, step: 1,
                            value: sideWidth,
                            'aria-label': format('annotWidthHint'),
                            onChange: event => setSideWidth(Number(event.target.value) || 2),
                          }),
                          h('span', { className: 'md-note-size-value' }, `${sideWidth}px`)
                        )
                      )
            )
            : null
        ),
        diag
          ? h(DiagPanel, {
            lines: [
              `book   ${bookId}/${code} · ${shownVariant === 'translated' ? 'translated' : 'source'} · ${mode}`,
              `page   ${page} / ${count} · display ${displayPage} · jump ${jump} · ${Math.round(shown * 100)}%`,
              `shared ${storeView.page ?? '—'} / ${storeView.count ?? '—'} · jump ${storeView.jump ?? 0} · ${storeView.cause ?? '—'} @${storeView.origin ?? '—'}`,
              `tool   ${tool || '—'} · ${autoFit ? 'auto' : follow ? 'follow' : 'manual'}`,
              `annot  pdfdesk:annots:${bookId}:${code}:${page}`,
            ],
          })
          : null,
        fallbackMenu === null
          ? null
          : h(FallbackMenu, {
            x: fallbackMenu.x,
            y: fallbackMenu.y,
            rows: menuActions(),
            onClose: () => setFallbackMenu(null),
          })))
    }

export {
  paneShortcutIntent,
  SidePdfView,
  usePaneInfo,
}
