/**
 * The workbench container: every piece of page state and every derived value the
 * panes read, plus the hooks that own each domain. `WorkbenchPage` calls this
 * once and renders the three panes with what it returns.
 * @module dsh-pdf-workbench/client/app/use-workbench
 */

import { BookSheet } from '../features/env/diagnostics.js'
import { buildSessionIndex, productProvenance, sameDirectory } from '../features/sessions/index.js'
import { ENDPOINT, errorText, request } from '../shared/api.js'
import { openFeedbackIssue } from '../shared/feedback.js'
import { format, useT } from '../shared/locale.js'
import { h, useCallback, useEffect, useMemo, useRef, useState } from '../shared/react.js'
import { KitButton } from '../shared/kit.js'
import { LibrariesDeck } from '../features/shelf/deck.js'
import { loadAiCatalog, readAiChoice, refreshXiaolaiFont, resolvedAiModel, writeAiChoice } from '../features/settings/prefs.js'
import { loadPdfjs } from '../shared/pdfjs.js'
import { ALL_MODES } from '../shared/session-modes.js'
import { readShelfAddPdfOff, readShelfFlag, readShelfShown, readShelfTop, readWholeAlways, reorderShelfGroups, reorderTopOrder, shelfChain, shelfChainOfBook, shelfChildShelves, shelfView, writeShelfTop } from '../features/shelf/view.js'
import { useHeatmapStyle } from '../features/heatmap/style.js'
import { sessionService, useSessionList } from '../features/sessions/state.js'
import { Shelf } from '../features/shelf/shelf.js'
import { SHELF_HEATMAP_KEY, SHOW_HIDDEN_KEY, SHOW_LOOSE_KEY, SHOW_WHOLE_KEY, PREVIEW_PDF_KEY, DELETE_NON_PDF_KEY, RAIL_SIDE_KEY, ROUGHNESS_KEY } from '../shared/storage-keys.js'
import { useArchivedIds } from '../features/sessions/host.js'
import { journalEnabled, writeJournalEnabled } from '../features/journal/journal.js'
import { figureAddonAvailable, useAddons } from '../features/settings/addons.js'
import { useArtifactPanel } from '../features/artifacts/panel.js'
import { useDigest } from '../features/sessions/digest.js'
import { useImportFlow } from '../features/shelf/import.js'
import { useLibrarySwitch } from '../features/shelf/library-switch.js'
import { useNarrow } from '../features/reader/view-prefs.js'
import { useReaderPanel } from '../features/reader/panel.js'
import { useSessionFactory } from '../features/sessions/create.js'
import { useSessionNavigation } from '../features/sessions/navigation.js'
import { useSessionPanel } from '../features/sessions/panel.js'
import { openGeneral } from '../features/general/state.js'
import { useShelfPanel } from '../features/shelf/panel.js'
import { useUpdateCenter } from '../features/settings/update.js'
import { viewerBus } from '../shared/viewer-bus.js'
import { LAYOUT_SINGLE, chapterLayout, dispatchWorkspace, getWorkspace, layoutKey } from '../features/workspace/layout.js'
import { setSettingsHandler } from './settings-request.js'

    /** How long a reading position may sit before it is written. */
    const SAVE_DELAY_MS = 180

    /** How long a transient notice stays on screen. */
    const NOTICE_MS = 5000

    /**
     * Build the workbench state for one render.
     *
     * @returns {object} the render-time handles: the three panes' props plus
     *   `rootRef`, `preview`, the two file inputs and their handlers.
     */
    export function useWorkbench() {
      useT()
      // The handwriting face is optional: ask once, then inject its @font-face
      // only when the Host has the file.
      useEffect(() => { void refreshXiaolaiFont() }, [])
      const [catalog, setCatalog] = useState(null)
      const [work, setWork] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [envPrompt, setEnvPrompt] = useState('')
      // Web shells that host the plugin in a sandboxed frame drop window.confirm
      // silently; the translate cost/overwrite questions go through this modal
      // instead so a click always has a visible answer.
      const [translateAsk, setTranslateAsk] = useState(null)
      const [splitBook, setSplitBook] = useState(null)
      // The whole book and the split result, held while the post-split choices
      // are open. Both actions in that dialog are real (trash / open the book).
      const [splitResult, setSplitResult] = useState(null)
      const [guideClosed, setGuideClosed] = useState(false)
      // The settings page can bring the checklist back even when nothing is
      // missing; the flag lives only for that one open.
      const [guideForced, setGuideForced] = useState(false)
      // Settings → 环境: the checklist does not pop on every start, so this is the
      // way back to it after “不再提示” (or when everything is already installed).
      const reopenEnvGuide = useCallback(() => {
        setSettingsOpen(false)
        setGuideForced(true)
        setGuideClosed(false)
      }, [])
      const [askSkipTick, setAskSkipTick] = useState(0)
      const [workspaces, setWorkspaces] = useState([])
      const [workspacePrompt, setWorkspacePrompt] = useState(null)
      const workspaceTarget = useRef(null)
      const workspaceRequest = useRef(null)
      const inFlightSessions = useRef(new Set())
      const [reloadKey, setReloadKey] = useState(0)
      // Callers that need the refreshed catalog (the split result adds the new
      // chapter files to the shelf) wait on the next bootstrap response instead
      // of racing it.
      const reloadWaiters = useRef([])
      // A chapter the right column asked to open, held until the catalog knows it.
      const [deskRequest, setDeskRequest] = useState(null)
      // A 提取/答疑/习题 conversation the right column asked for, same deal.
      const [sessionRequest, setSessionRequest] = useState(null)
      const saveTimer = useRef(null)
      const noticeTimer = useRef(null)
      const bodyRef = useRef(null)
      const headingRef = useRef(null)
      const cardRefs = useRef(new Map())
      const chapterRefs = useRef(new Map())
      const pendingFocus = useRef('')
      const clickGuardRef = useRef(0)
      const workRef = useRef(null)

      const pendingSave = useRef(null)
      // Warm the vendored pdf.js (module + worker) while the page settles, so the
      // first "open PDF" does not pay for the download.
      useEffect(() => {
        const warm = () => { loadPdfjs().catch(() => {}) }
        if (typeof requestIdleCallback === 'function') {
          const handle = requestIdleCallback(warm, { timeout: 4000 })
          return () => {
            if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle)
          }
        }
        const timer = window.setTimeout(warm, 1500)
        return () => window.clearTimeout(timer)
      }, [])
      const freshPending = useRef(new Set())
      const creatingRef = useRef(false)
      const createSessionRef = useRef(null)
      const fileRefs = useRef(new Map())
      const previewRef = useRef(null)
      const previewToken = useRef(0)
      const previewPane = useRef(null)
      const previewBody = useRef(null)
      const pendingFileFocus = useRef('')
      const rootRef = useRef(null)
      const [artifacts, setArtifacts] = useState({})
      const artifactsRef = useRef({})
      const artifactsGen = useRef(0)
      const artifactsToken = useRef(new Map())
      const [counts, setCounts] = useState({})
      const countsRef = useRef({})
      const countsState = useRef({ pending: new Set(), tried: new Set() })
      const [preview, setPreview] = useState(null)
      const [reader, setReader] = useState(null)
      const readerRef = useRef(null)
      const readerDoc = useRef(null)
      const [viewToken, setViewToken] = useState(0)
      useEffect(() => {
        viewerBus.listeners.add(setViewToken)
        return () => {
          viewerBus.listeners.delete(setViewToken)
        }
      }, [])
      const readerStage = useRef(null)
      const readerPane = useRef(null)
      const pendingReaderFocus = useRef('')
      const [links, setLinks] = useState({})
      const linksRef = useRef({})
      const [renaming, setRenaming] = useState(null)
      const [picker, setPicker] = useState(null)
      // The HTML print page of one produced Markdown file (built on demand).
      const [printPage, setPrintPage] = useState(null)
      const [digest, setDigest] = useState(null)
      const [libs, setLibs] = useState({ items: [], activeId: '' })
      const [library, setLibrary] = useState(null)
      const [libBusy, setLibBusy] = useState(false)
      const [libError, setLibError] = useState('')
      const [updateBusy, setUpdateBusy] = useState(false)
      const [updateInfo, setUpdateInfo] = useState(null)
      const [marketUpdate, setMarketUpdate] = useState(null)
      const [updateOperation, setUpdateOperation] = useState(null)
      const [previewPdf, setPreviewPdf] = useState(() => {
        try {
          return window.localStorage.getItem(PREVIEW_PDF_KEY) !== '0'
        } catch {
          return true
        }
      })
      const [allowNonPdfDelete, setAllowNonPdfDelete] = useState(() => {
        try {
          return window.localStorage.getItem(DELETE_NON_PDF_KEY) === '1'
        } catch {
          return false
        }
      })
      // Shelf display choices; both default to shown and only hide their own
      // entry, never the underlying books or study records.
      const [shelfHeatmap, setShelfHeatmap] = useState(() => readShelfShown(SHELF_HEATMAP_KEY))
      const [showHiddenShelf, setShowHiddenShelf] = useState(() => readShelfShown(SHOW_HIDDEN_KEY))
      const [settingsOpen, setSettingsOpen] = useState(false)
      // The shelf's heat-map cover opens a full-year view of the same data.
      const [heatmapOpen, setHeatmapOpen] = useState(false)
      const [settingsTab, setSettingsTab] = useState('reading')
      // The 感悟 floating window; the only entry is the heat map's search
      // button. The reminder-quote editor lives in Settings → 番茄钟.
      const [insightsOpen, setInsightsOpen] = useState(false)
      // The pomodoro capsule is a separate bundle and cannot render this
      // dialog; the plugin-wide bridge (app/settings-request.js) switches the
      // host panel here and hands over the requested tab. The bridge installs
      // this handler, so a request made before the page mounted is delivered.
      useEffect(() => {
        setSettingsHandler(tab => {
          setSettingsTab(typeof tab === 'string' && tab !== '' ? tab : 'clock')
          setSettingsOpen(true)
        })
        return () => setSettingsHandler(null)
      }, [])
      // One door for the 感悟 window: the heat map's search button closes its
      // own dialog first so two host modals never stack.
      const openInsights = useCallback(() => {
        setSettingsOpen(false)
        setHeatmapOpen(false)
        setInsightsOpen(true)
      }, [])
      const closeInsights = useCallback(() => setInsightsOpen(false), [])
      // The 提醒语录 window: the pomodoro tab holds one row that opens it, and
      // the settings dialog closes first so two host modals never stack.
      const [messagesOpen, setMessagesOpen] = useState(false)
      const openMessages = useCallback(() => {
        setSettingsOpen(false)
        setHeatmapOpen(false)
        setMessagesOpen(true)
      }, [])
      const closeMessages = useCallback(() => setMessagesOpen(false), [])
      // Which edge the vertical tool rail sits on; a page reload keeps the choice.
      const [railSide, setRailSide] = useState(() => {
        try {
          return window.localStorage.getItem(RAIL_SIDE_KEY) === 'left' ? 'left' : 'right'
        } catch {
          return 'right'
        }
      })
      // rough.js hand-drawn strength for shapes; 0 draws clean geometry.
      const [roughness, setRoughness] = useState(() => {
        try {
          const value = Number(window.localStorage.getItem(ROUGHNESS_KEY))
          return Number.isFinite(value) ? Math.max(0, Math.min(2, value)) : 1
        } catch {
          return 1
        }
      })
      const [envTools, setEnvTools] = useState({ python: false, tex: false })
      // Translation needs an image-capable model now that page images go through
      // the Host channel, so the shell reads the read-only inventory once and
      // re-reads it when the settings page changes a choice.
      const [aiCatalog, setAiCatalog] = useState(null)
      useEffect(() => {
        let live = true
        loadAiCatalog()
          .then(value => { if (live) setAiCatalog(value) })
          .catch(() => { if (live) setAiCatalog(null) })
        return () => { live = false }
      }, [])
      const refreshAiCatalog = () => {
        loadAiCatalog(true)
          .then(value => setAiCatalog(value))
          .catch(() => setAiCatalog(null))
      }
      // C2b: the chat's model chip. The choice lives in `pdfdesk:ai:session`
      // (prefs owns the shape) and is read again for every create, so this
      // revision only has to re-render the chip after a write; an already open
      // base/branch keeps the model it was created with.
      const [aiModelRevision, setAiModelRevision] = useState(0)
      const onChooseSessionModel = useCallback(choice => {
        writeAiChoice('session', choice)
        setAiModelRevision(value => value + 1)
      }, [])
      useEffect(() => {
        if (!settingsOpen) return undefined
        const onDown = event => {
          if (event.target instanceof Element && event.target.closest('.md-settings, .md-settings-modal, .md-settings-content, .md-settings-page, .md-picker') !== null) return
          setSettingsOpen(false)
        }
        const onKey = event => {
          if (event.key === 'Escape') setSettingsOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        window.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('keydown', onKey, true)
        }
      }, [settingsOpen])
      const [sample, setSample] = useState(null)
      const [sampleBusy, setSampleBusy] = useState(false)
      const [importBusy, setImportBusy] = useState(false)
      const importInput = useRef(null)
      const pdfInput = useRef(null)
      // The file stem of a just-imported PDF, and the whole book it turned into:
      // the catalog reload is async, so the "split it now?" question waits for the
      // book to appear instead of guessing from the file name.
      const importPdfStem = useRef('')
      const [importAsk, setImportAsk] = useState(null)
      // The dialog's "remember this choice" box; cleared each time it opens.
      const [rememberImportSplit, setRememberImportSplit] = useState(false)
      const [bookWizard, setBookWizard] = useState(null)
      // A whole-book PDF over 64 MB is still importable, but not without saying
      // twice what it costs: the whole book's pages enter conversations, so the
      // context fills fast and translating it is expensive. Splitting first is
      // the recommended path.
      const LARGE_PDF_BYTES = 64 * 1024 * 1024
      const [largeAsk, setLargeAsk] = useState(null)
      const largeAskResolver = useRef(null)
      const askLargePdf = file => new Promise(resolve => {
        largeAskResolver.current = resolve
        setLargeAsk({ name: file.name, mb: (file.size / 1048576).toFixed(1), step: 1 })
      })
      const answerLargePdf = confirmed => {
        if (largeAsk === null) return
        if (largeAsk.step === 1 && confirmed) {
          setLargeAsk({ ...largeAsk, step: 2 })
          return
        }
        const resolve = largeAskResolver.current
        largeAskResolver.current = null
        setLargeAsk(null)
        if (typeof resolve === 'function') resolve(confirmed)
      }
      const [shelfGroups, setShelfGroups] = useState({ hidden: [], shelves: [], main: [] })
      // Whole-PDF forms pinned to always show, per book and per library. A view
      // choice like the "whole books" switch (localStorage), not part of the
      // library's hidden list: the files stay where they are. Pinned cards stay
      // selectable, so the choice is always reversible.
      const activeLibraryId = catalog === null || typeof catalog.libraryId !== 'string' ? '' : catalog.libraryId
      // The heat map's colour scale and cover label, per library; the card, the
      // year dialog and Settings all read this one value.
      const heatmapStyle = useHeatmapStyle(activeLibraryId)
      const [wholeAlways, setWholeAlways] = useState(() => readWholeAlways(activeLibraryId))
      useEffect(() => {
        setWholeAlways(readWholeAlways(activeLibraryId))
      }, [activeLibraryId])
      // Shelves whose add-PDF card is switched off in the shelf header.
      const [addPdfOff, setAddPdfOff] = useState(() => readShelfAddPdfOff(activeLibraryId))
      useEffect(() => {
        setAddPdfOff(readShelfAddPdfOff(activeLibraryId))
      }, [activeLibraryId])
      const [group, setGroup] = useState(null)
      const groupRef = useRef(null)
      groupRef.current = group
      // Top-card order: heat map / hidden shelf / custom shelves, per shelf.
      const [shelfTop, setShelfTop] = useState(() => readShelfTop(activeLibraryId, null))
      useEffect(() => {
        setShelfTop(readShelfTop(activeLibraryId, group))
      }, [activeLibraryId, group])
      // Turning the hidden-books entry off while standing inside it leaves for
      // the main shelf; the books stay hidden, only the entrance disappears.
      useEffect(() => {
        if (showHiddenShelf || groupRef.current !== 'hidden') return
        setGroup(null)
        setSelected(new Set())
      }, [showHiddenShelf])
      // The two shelf switches: whole/unsplit books, and split books named by
      // hand. They live with the view, not inside the grid, so one `shelfView`
      // call decides both what the main shelf shows and what its counters say.
      const [showWhole, setShowWhole] = useState(() => readShelfFlag(SHOW_WHOLE_KEY))
      const [showLoose, setShowLoose] = useState(() => readShelfFlag(SHOW_LOOSE_KEY))
      // The journal add-on: the pomodoro capsule's 感悟 entry and the heat-map
      // note wall. Off leaves every note file on disk untouched.
      const [journalOn, setJournalOn] = useState(() => journalEnabled())
      const toggleJournal = useCallback(() => {
        setJournalOn(current => {
          const next = !current
          writeJournalEnabled(next)
          return next
        })
      }, [])
      const [selected, setSelected] = useState(() => new Set())
      // The book whose rename dialog is open, if any.
      const [bookRename, setBookRename] = useState(null)
      const [shelfName, setShelfName] = useState(null)
      // Open while the user picks which existing shelf the selection joins.
      const [shelfPick, setShelfPick] = useState(false)
      const [bookmarkOpen, setBookmarkOpen] = useState(false)
      const [bookmarkItems, setBookmarkItems] = useState([])
      const [marquee, setMarquee] = useState(null)
      const bootstrapSeq = useRef(0)
      const digestRef = useRef(false)
      const pendingDrafts = useRef(new Map())
      const pendingView = useRef('')
      const renameRef = useRef(null)
      const narrow = useNarrow(rootRef)
      const sessionList = useSessionList()
      const archivedIds = useArchivedIds()
      const [pending, setPending] = useState({})
      const pendingRef = useRef({})
      const [creatingKey, setCreatingKey] = useState('')
      const [creatingMode, setCreatingMode] = useState('')
      // `null` when idle; `{ pages, seconds }` while a chapter's prefix is being
      // built, so the modal can say how long the scan read will take.
      const [prefixWait, setPrefixWait] = useState(null)
      const [createError, setCreateError] = useState(null)

      useEffect(() => { workRef.current = work }, [work])
      useEffect(() => { pendingRef.current = pending }, [pending])
      useEffect(() => { artifactsRef.current = artifacts }, [artifacts])
      useEffect(() => { countsRef.current = counts }, [counts])
      useEffect(() => { previewRef.current = preview }, [preview])
      useEffect(() => { linksRef.current = links }, [links])
      useEffect(() => { renameRef.current = renaming }, [renaming])
      useEffect(() => {
        readerRef.current = reader
        // Tell the Host where the reader is, so `pdf_page` can default to this
        // page without any session pinning one. Debounced: a fast scroll must
        // not post a request per page.
        if (reader === null || reader === undefined) return undefined
        const bookId = typeof reader.bookId === 'string' ? reader.bookId : ''
        const code = typeof reader.code === 'string' ? reader.code : ''
        const page = Math.round(Number(reader.page))
        if (bookId === '' || code === '' || !Number.isFinite(page) || page < 1) return undefined
        const report = () => {
          void request('POST', 'reader-page', { book: bookId, code, page }).catch(() => {})
        }
        const timer = window.setTimeout(report, 600)
        // A page turn is a report; staying on one page is a heartbeat. The
        // reading context is the study clock's only signal that this window is
        // still reading, so a quiet chapter must not look like a closed one.
        const beat = window.setInterval(report, 60_000)
        const onVisible = () => {
          if (document.visibilityState === 'visible') report()
        }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          window.clearTimeout(timer)
          window.clearInterval(beat)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [reader])

      const showNotice = useCallback(text => {
        setNotice(text)
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => {
          noticeTimer.current = null
          setNotice('')
        }, NOTICE_MS)
      }, [])

      // Renaming a book: the shelf picks one, the dialog plans/applies it, and
      // a success reloads the catalog so every card shows the new id.
      const startBookRename = useCallback(book => setBookRename(book), [])
      const closeBookRename = useCallback(() => setBookRename(null), [])
      const finishBookRename = useCallback(title => {
        setBookRename(null)
        setSelected(new Set())
        setReloadKey(key => key + 1)
        showNotice(format('bookRenamed', { title }))
      }, [showNotice])

      /**
       * Write one position. `report` asks for the transient failure notice; a
       * teardown flush stays silent. The reader's last page rides along, so
       * leaving for a conversation and coming back reopens the same page.
       */
      const persist = useCallback((next, report) => {
        const shown = readerRef.current
        return request('PUT', 'state', {
          view: next.view,
          bookId: next.bookId,
          activeChapter: next.activeChapter,
          expandedByBook: next.expandedByBook,
          lastReadByBook: next.lastReadByBook,
          reader: shown === null || next.view !== 'book' ? null : {
            bookId: shown.bookId,
            code: shown.code,
            name: shown.name,
            page: shown.page,
            mode: shown.mode,
            scale: shown.scale,
          },
        }).catch(() => {
          if (report === true) showNotice(format('saveFailed'))
        })
      }, [showNotice])

      // Closing the reader while staying on the book page is a state change the
      // navigation flush never sees. Write it now: the stored `reader: null` is
      // what tells the companion reading view (study clock) that the reader is
      // gone, instead of letting the last heartbeat linger until the TTL.
      useEffect(() => {
        if (reader !== null) return
        const current = workRef.current
        if (current === null || current.view !== 'book') return
        void persist(current, false)
      }, [reader, persist])

      const save = useCallback(next => {
        pendingSave.current = next
        if (saveTimer.current !== null) clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => {
          saveTimer.current = null
          const payload = pendingSave.current
          pendingSave.current = null
          if (payload !== null) void persist(payload, true)
        }, SAVE_DELAY_MS)
      }, [persist])

      // Unmounting (switching to a conversation) must not drop the last click.
      useEffect(() => () => {
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
        if (saveTimer.current !== null) {
          clearTimeout(saveTimer.current)
          saveTimer.current = null
        }
        const payload = pendingSave.current
        pendingSave.current = null
        if (payload !== null) void persist(payload, false)
      }, [persist])

      // A pending debounce would otherwise lose the last click on page close.
      useEffect(() => {
        const flush = () => {
          const current = pendingSave.current ?? workRef.current
          if (current === null) return
          if (saveTimer.current !== null) {
            clearTimeout(saveTimer.current)
            saveTimer.current = null
          }
          pendingSave.current = null
          const shown = readerRef.current
          try {
            fetch(ENDPOINT + 'state', {
              method: 'PUT',
              keepalive: true,
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                view: current.view,
                bookId: current.bookId,
                activeChapter: current.activeChapter,
                expandedByBook: current.expandedByBook,
                lastReadByBook: current.lastReadByBook,
                reader: shown === null || current.view !== 'book' ? null : {
                  bookId: shown.bookId,
                  code: shown.code,
                  name: shown.name,
                  page: shown.page,
                  mode: shown.mode,
                  scale: shown.scale,
                },
              }),
            })
          } catch {
            // Closing the page is not a place to report a failed save.
          }
        }
        window.addEventListener('pagehide', flush)
        return () => window.removeEventListener('pagehide', flush)
      }, [])

      const commit = useCallback(next => {
        // Several breadcrumb/row verbs deliberately commit only the navigation
        // fields. Keep the per-book reading memory attached to every such
        // transition instead of requiring each caller to repeat it.
        const current = workRef.current
        const full = next.lastReadByBook === undefined
          && current !== null && current.lastReadByBook !== null && current.lastReadByBook !== undefined
          ? { ...next, lastReadByBook: current.lastReadByBook }
          : next
        setWork(full)
        save(full)
      }, [save])

      // Remember the chapter whose actual PDF was opened, per book. Merely
      // expanding a chapter row or selecting it does not write this map; it is
      // driven only by the reader state, including opens from note jumps/tabs.
      // A produced PDF opened beside the chapter carries a non-empty `name`
      // and must not replace the book's last-read chapter.
      useEffect(() => {
        if (reader === null || typeof reader !== 'object' || reader.name !== '') return
        const current = workRef.current
        const bookId = typeof reader.bookId === 'string' ? reader.bookId : ''
        const code = typeof reader.code === 'string' ? reader.code : ''
        if (current === null || bookId === '' || code === '') return
        const previous = current.lastReadByBook !== null && typeof current.lastReadByBook === 'object'
          ? current.lastReadByBook
          : {}
        if (previous[bookId] === code) return
        commit({ ...current, lastReadByBook: { ...previous, [bookId]: code } })
      }, [reader, commit])

      // Refresh must not re-read a state the debounce has not written yet.
      const flushSave = useCallback(() => {
        if (saveTimer.current !== null) {
          clearTimeout(saveTimer.current)
          saveTimer.current = null
        }
        const pending = pendingSave.current
        pendingSave.current = null
        const current = pending ?? workRef.current
        if (current === null) return Promise.resolve()
        return persist(current, false)
      }, [persist])

      /**
       * Refresh the catalog. The returned promise resolves with the next
       * bootstrap's books, so a caller that has just written files (the split
       * result) can add the new rows without racing the refresh. A failed or
       * abandoned refresh resolves with an empty list.
       * @returns {Promise<object[]>} the refreshed books.
       */
      const reload = useCallback(() => {
        setPreview(null)
        return new Promise(resolve => {
          reloadWaiters.current.push(resolve)
          const bump = () => setReloadKey(key => key + 1)
          try {
            void flushSave().then(bump, bump)
          } catch {
            bump()
          }
        })
      }, [flushSave])

      // A page that closes mid-refresh must not leave a split caller waiting.
      useEffect(() => () => {
        const waiters = reloadWaiters.current
        reloadWaiters.current = []
        for (const resolve of waiters) resolve([])
      }, [])

      /**
       * Read one chapter's produced files. A chapter already read (or being
       * read) is left alone unless `force` asks again. A response that arrives
       * after a reload generation change is dropped.
       * @param {string} bookId - catalog book id.
       * @param {string} code - chapter code.
       * @param {boolean} [force] - re-read even when a listing is cached.
       * @returns {void}
       */
      const loadArtifacts = useCallback((bookId, code, force) => {
        const key = `${bookId}|${code}`
        const current = artifactsRef.current[key]
        if (force !== true && current !== undefined && current.phase !== 'error') return
        const generation = artifactsGen.current
        const token = (artifactsToken.current.get(key) ?? 0) + 1
        artifactsToken.current.set(key, token)
        const settle = entry => {
          if (artifactsGen.current !== generation) return
          if (artifactsToken.current.get(key) !== token) return
          artifactsRef.current = { ...artifactsRef.current, [key]: entry }
          setArtifacts(artifactsRef.current)
        }
        settle({ phase: 'loading', items: [], products: {}, dir: current === undefined ? '' : current.dir ?? '', truncated: false, error: '' })
        const query = `artifacts?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`
        request('GET', query).then(data => {
          settle({
            phase: 'ready',
            items: Array.isArray(data.artifacts) ? data.artifacts : [],
            // Provenance rows by product stem: which session first published
            // each product. The Host already dropped rows whose files are gone.
            products: data.products !== null && typeof data.products === 'object' ? data.products : {},
            dir: typeof data.dir === 'string' ? data.dir : '',
            missing: data.missing === true,
            truncated: data.truncated === true,
            error: '',
          })
        }).catch(reason => {
          settle({ phase: 'error', items: [], products: {}, dir: '', truncated: false, error: errorText(reason) })
        })
      }, [])

      /**
       * Read how many produced files each chapter of one book has, so a
       * collapsed row can say so without being opened first.
       * @param {string} bookId - catalog book id.
       * @param {number} generation - artifacts generation the answer belongs to.
       * @returns {void}
       */
      const loadCounts = useCallback((bookId, generation) => {
        const state = countsState.current
        if (state.pending.has(bookId)) return
        state.pending.add(bookId)
        state.tried.add(bookId)
        request('GET', `artifact-counts?book=${encodeURIComponent(bookId)}`).then(data => {
          if (artifactsGen.current !== generation) return
          const counts = data.counts !== null && typeof data.counts === 'object' ? data.counts : {}
          countsRef.current = { ...countsRef.current, [bookId]: counts }
          setCounts(countsRef.current)
        }).catch(() => {
          // Counts are a hint; the chapter still lists its files when opened.
        }).finally(() => {
          state.pending.delete(bookId)
        })
      }, [])

      const closePreview = useCallback(() => {
        const current = previewRef.current
        previewToken.current += 1
        // Focus is restored by the effect below, after the drawer is gone: in
        // the narrow overlay the list is inert until this render commits, and
        // focusing an inert element silently does nothing.
        pendingFileFocus.current = current === null
          ? ''
          : `${current.bookId}|${current.code}|${current.name}`
        setPreview(null)
      }, [])

      const registerFileRef = useCallback((key, node) => {
        if (node === null) fileRefs.current.delete(key)
        else fileRefs.current.set(key, node)
      }, [])

      const books = catalog === null ? [] : catalog.books
      const book = work !== null && work.view === 'book' ? books.find(item => item.id === work.bookId) ?? null : null
      const expanded = work !== null && work.bookId !== null && Array.isArray(work.expandedByBook[work.bookId])
        ? work.expandedByBook[work.bookId]
        : []
      const sessionIndex = buildSessionIndex(
        sessionList,
        books,
        catalog === null ? '' : catalog.target.cwd,
        pending,
        archivedIds,
        freshPending.current,
        links,
        // Provenance only fills the product of a Record the other sources
        // already placed; it never puts a file-only session into a list.
        productProvenance(artifacts),
      )
      const sessionAvailable = sessionService() !== null

      const retryArtifacts = useCallback(code => {
        if (book === null) return
        loadArtifacts(book.id, code, true)
      }, [book, loadArtifacts])

      const reloadArtifacts = useCallback(code => {
        if (book === null) return
        loadArtifacts(book.id, code, true)
        countsState.current.tried.delete(book.id)
        loadCounts(book.id, artifactsGen.current)
      }, [book, loadArtifacts, loadCounts])

      const copyPath = useCallback(dir => {
        const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
        if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
          showNotice(format('copyFailed'))
          return
        }
        void clipboard.writeText(dir)
          .then(() => showNotice(format('pathCopied')))
          .catch(() => showNotice(format('copyFailed')))
      }, [showNotice])

      /**
       * Open the in-page PDF reader for a chapter PDF or a produced PDF. Opening
       * the same document again keeps its page and zoom; `force` reloads it.
       * @param {{ bookId: string, code: string, title: string, fileName: string, name?: string, bookTitle?: string, page?: number }} target - what to open, optionally at a page.
       * @param {boolean} [force] - reload even when it is already open.
       * @returns {void}
       */
      const {
        closeReader,
        fitScale,
        historyEdge,
        openBookmarks,
        openReader,
        readerError,
        readerFit,
        readerFitMode,
        readerHistoryBack,
        readerHistoryForward,
        readerMode,
        readerNext,
        readerPage,
        readerPrev,
        readerScale,
        readerSplitPage,
        readerVisible,
        readerZoom,
        saveBookmarks,
      } = useReaderPanel({
        book,
        chapterRefs,
        error,
        library,
        pendingReaderFocus,
        persist,
        phase,
        preview,
        reader,
        readerDoc,
        readerPane,
        readerRef,
        readerStage,
        save,
        setBookmarkItems,
        setBookmarkOpen,
        setPicker,
        setPreview,
        setReader,
        setRenaming,
        workRef,
      })


      const {
        addSelectedToShelf,
        clearSelection,
        createShelf,
        deleteShelf,
        goShelf,
        hideSelected,
        openGroup,
        removeFromShelf,
        resetWholeForms,
        saveShelfGroups,
        selectMany,
        selectedWholeAllPinned,
        shelfAddPdfOn,
        toggleSelect,
        toggleShelfAddPdf,
        toggleShelfHeatmap,
        toggleShowHiddenShelf,
        toggleShowLoose,
        toggleShowWhole,
        toggleWholeForms,
        unhideSelected,
        updateHeatmapStyle,
        wholeFormApplicable,
      } = useShelfPanel({
        activeLibraryId,
        addPdfOff,
        book,
        books,
        commit,
        group,
        groupRef,
        readerRef,
        selected,
        setAddPdfOff,
        setCreateError,
        setGroup,
        setPreview,
        setReader,
        setSelected,
        setShelfGroups,
        setShelfHeatmap,
        setShelfName,
        setShelfPick,
        setShowHiddenShelf,
        setShowLoose,
        setShowWhole,
        setWholeAlways,
        shelfGroups,
        shelfName,
        showLoose,
        showNotice,
        showWhole,
        wholeAlways,
        work,
      })

      const busy = phase === 'loading'

      const {
        openArtifact,
        printArtifact,
        renderArtifact,
        retryPreview,
        revealArtifact,
        trashArtifact,
        trashBook,
        trashSelected,
      } = useArtifactPanel({
        artifactsGen,
        artifactsRef,
        artifactsToken,
        bootstrapSeq,
        busy,
        closePreview,
        countsRef,
        countsState,
        digest,
        fileRefs,
        loadArtifacts,
        loadCounts,
        openReader,
        pending,
        pendingFileFocus,
        pendingView,
        phase,
        picker,
        preview,
        previewBody,
        previewPane,
        previewRef,
        previewToken,
        reloadArtifacts,
        reloadKey,
        reloadWaiters,
        saveShelfGroups,
        selected,
        sessionIndex,
        setArtifacts,
        setCatalog,
        setCounts,
        setDigest,
        setEnvTools,
        setError,
        setGroup,
        setLibrary,
        setLibs,
        setLinks,
        setPending,
        setPhase,
        setPicker,
        setPreview,
        setPrintPage,
        setReader,
        setReloadKey,
        setSelected,
        setShelfGroups,
        setShelfName,
        setWork,
        setWorkspaces,
        shelfGroups,
        shelfName,
        showNotice,
        work,
        workRef,
        workspaceTarget,
        book,
      })

      /**
       * Open one chapter's notebook from its produced-files list (B10,
       * 2026-12-13 — boss: 「笔记也是一种产物」, so the row lives in the list and
       * opens the same tab the reader's 查看笔记 does).
       *
       * 2026-12-17: this chapter-page entry opens the notebook in the whole
       * main column (the same rule a produced HTML exercise page uses), instead
       * of a second half beside the PDF. Other notebook entries (reader bar,
       * split `＋`) keep their beside-the-document behavior. The reader is
       * opened only when it is not already on this chapter, so page/zoom/ink
       * in progress stay put.
       * @param {object} chapter - catalog chapter row.
       * @returns {void}
       */
      const openChapterNotebook = useCallback(chapter => {
        if (book === null || chapter === null || typeof chapter !== 'object') return
        if (typeof chapter.code !== 'string' || chapter.code === '') return
        const bookId = book.id
        const key = layoutKey(bookId, chapter.code)
        const live = chapterLayout(getWorkspace(), key)
        const showing = reader !== null && reader !== undefined && reader.bookId === bookId && reader.code === chapter.code
        // 2026-12-17: the chapter page's 「打开笔记」 is the one entry that
        // enters the full-column first-screen page (the exercise page's rule),
        // not a second half beside the PDF. The tab strip still switches back
        // to the chapter PDF; the reader bar / split `＋` entries keep their
        // beside-the-document behavior.
        dispatchWorkspace({ type: 'openTab', chapter: key, pane: live.focus === 1 ? 1 : 0, tab: { kind: 'notebook' } })
        dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
        if (showing) return
        openReader({
          bookId,
          code: chapter.code,
          title: typeof chapter.title === 'string' ? chapter.title : '',
          fileName: typeof chapter.file === 'string' ? chapter.file : '',
          name: '',
          bookTitle: book.title,
        })
      }, [book, openReader, reader])

      const refreshSessions = useCallback(() => {
        const sessions = sessionService()
        if (sessions !== null && typeof sessions.refresh === 'function') void sessions.refresh().catch(() => {})
      }, [])

      const {
        archiveSessionRow,
        createSession,
        findCurrentSession,
        nextContinuation,
        openPdfInSession,
        seedExistingSession,
        settlePending,
      } = useSessionFactory({
        archivedIds,
        book,
        books,
        catalog,
        createSessionRef,
        creatingRef,
        flushSave,
        freshPending,
        links,
        pendingDrafts,
        pendingRef,
        previewPdf,
        readerRef,
        refreshSessions,
        sessionList,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setPending,
        setPrefixWait,
        showNotice,
      })

      const {
        backToShelf,
        cancelRename,
        chooseWorkspace,
        closeImport,
        commitRename,
        createWorkspace,
        ensureWorkspaceTarget,
        importSession,
        onClickRow,
        openBook,
        openGeneralSession,
        openImport,
        openPdf,
        openQuestionRow,
        openSessionRow,
        pickWorkspace,
        renameInput,
        resolveWorkspacePrompt,
        resumeOrCreate,
        startRename,
        unlinkSession,
      } = useSessionNavigation({
        archivedIds,
        book,
        books,
        catalog,
        chapterRefs,
        clickGuardRef,
        commit,
        createSessionRef,
        creatingRef,
        deskRequest,
        flushSave,
        freshPending,
        inFlightSessions,
        library,
        loadArtifacts,
        openReader,
        pendingDrafts,
        pendingFileFocus,
        pendingFocus,
        pendingRef,
        picker,
        previewPdf,
        previewRef,
        previewToken,
        reader,
        readerRef,
        renameRef,
        sessionList,
        sessionRequest,
        setCatalog,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setDeskRequest,
        setLinks,
        setPending,
        setPicker,
        setPreview,
        setRenaming,
        setSessionRequest,
        setWorkspacePrompt,
        setWorkspaces,
        showNotice,
        work,
        workRef,
        workspaceRequest,
        workspaceTarget,
        workspaces,
        refreshSessions,
        createSession,
        findCurrentSession,
        nextContinuation,
        openPdfInSession,
        seedExistingSession,
      })

      /**
       * Create a chat slot's session (P3-2b). The chat has no jump, so it asks
       * `createSession` for the OCR probe itself, keeps the shared-prefix
       * progress inline (the pane draws its own placeholder) and refuses the
       * plain-session fallback: a failure must surface as 重试 in the pane, not
       * as a silent second-best conversation. Nothing is opened or jumped to
       * here — the pane retains the returned id when it wants the messages.
       *
       * C2b: `options.fresh` (另起) numbers this session after the chain the
       * chapter already has, so it becomes `（续 N）` instead of a second
       * unnumbered session; without it the old 新建<模式>会话 path is unchanged.
       * Every create also needs a workspace (boss 2026-12-10 19:2x ⑤): the
       * first one asks for it and refuses to create until it is chosen.
       * @param {string} bookId - the chapter's book id (must be the open book).
       * @param {string} code - the chapter code.
       * @param {string} mode - one of the five chat modes.
       * @param {{ fresh?: boolean }} [options] - `fresh: true` starts a new continuation.
       * @returns {Promise<string>} the new session id.
       */
      const createChatSession = useCallback(async (bookId, code, mode, options) => {
        if (book === null || catalog === null || book.id !== bookId) {
          throw new Error(format('sessionCreateFailed'))
        }
        const chapters = book.chapters
        if (!Array.isArray(chapters)) throw new Error(format('sessionCreateFailed'))
        const chapter = chapters.find(item => item !== null && typeof item === 'object' && item.code === code)
        if (chapter === undefined) throw new Error(format('sessionCreateFailed'))
        const fresh = options !== undefined && options.fresh === true
        // An explicit fresh branch (另起 or one solve request per exercise
        // conversation) must never fall back to the old branch just because
        // its predecessor is still untitled and absent from the title count.
        const continuation = fresh ? Math.max(2, nextContinuation(book.id, chapter.code, mode, '')) : 0
        const target = await ensureWorkspaceTarget()
        if (target === null) throw new Error(format('workspaceRequired'))
        const sessionId = await createSession(chapter, mode, {
          jump: false,
          inline: true,
          ensureOcr: true,
          requirePrefix: true,
          continuation,
          target,
        })
        if (typeof sessionId !== 'string' || sessionId === '') throw new Error(format('sessionCreateFailed'))
        return sessionId
      }, [book, catalog, createSession, ensureWorkspaceTarget, nextContinuation])

      /**
       * Build the chapter's shared prefix only (P3-2f). 新建前缀与 OCR calls
       * this: the hidden base session reads the chapter once and the five chat
       * slots stay empty, each forking its own branch later from the ready
       * prefix (no second chapter read, no second prefix charge). `mode` only
       * keeps `createSession`'s signature; the prefix path never turns it into
       * a branch, a title, a link or a pending row, and nothing is opened or
       * selected here. C2b: the base needs the workspace too, with the same
       * first-create gate as a slot branch.
       * @param {string} bookId - the chapter's book id (must be the open book).
       * @param {string} code - the chapter code.
       * @param {string} mode - the active chat slot (unused by the prefix path).
       * @returns {Promise<string>} the hidden base session id.
       */
      const createChatPrefix = useCallback(async (bookId, code, mode) => {
        if (book === null || catalog === null || book.id !== bookId) {
          throw new Error(format('sessionCreateFailed'))
        }
        const chapters = book.chapters
        if (!Array.isArray(chapters)) throw new Error(format('sessionCreateFailed'))
        const chapter = chapters.find(item => item !== null && typeof item === 'object' && item.code === code)
        if (chapter === undefined) throw new Error(format('sessionCreateFailed'))
        const target = await ensureWorkspaceTarget()
        if (target === null) throw new Error(format('workspaceRequired'))
        const sessionId = await createSession(chapter, mode, {
          jump: false,
          inline: true,
          ensureOcr: true,
          requirePrefix: true,
          prefixOnly: true,
          target,
        })
        if (typeof sessionId !== 'string' || sessionId === '') throw new Error(format('sessionCreateFailed'))
        return sessionId
      }, [book, catalog, createSession, ensureWorkspaceTarget])

      /**
       * Summarize one chapter's conversations into an outline file.
       * @param {object} chapter - the chapter.
       * @returns {Promise<void>} completion.
       */
      const {
        closeDigest,
        copyDigest,
        generateDigest,
      } = useDigest({
        book,
        digestRef,
        error,
        loadArtifacts,
        phase,
        sessionIndex,
        setDigest,
        showNotice,
      })

      const {
        checkUpdates,
        installUpdate,
      } = useUpdateCenter({
        catalog,
        error,
        marketUpdate,
        setMarketUpdate,
        setUpdateBusy,
        setUpdateInfo,
        setUpdateOperation,
        showNotice,
        updateBusy,
        updateInfo,
      })

      /** Optional companion bundles: the settings page lists and installs them. */
      const {
        addons,
        addonBusy,
        addonError,
        installAddon,
        refreshAddons,
      } = useAddons({ showNotice })

      // One gate for every illustration/exercise companion surface: the same
      // `figureAddonAvailable(addons)` the reader and note views use. With the
      // add-on live the chapter page's entries route through the reserved
      // 「课本习题」 tab; with it off the old entries stay untouched.
      const figureAddon = figureAddonAvailable(addons)

      // The Settings dialog is where the add-on state is read, so re-read it
      // whenever that dialog opens: an add-on installed, enabled or disabled in
      // the DSH Plugin Manager while this page stayed mounted is then seen by
      // the AI 绘图 row and by the notes' 本章图库 entry (both read `addons`).
      // Installing from the dialog already refreshes the rows itself.
      useEffect(() => {
        if (!settingsOpen) return undefined
        void refreshAddons()
        return undefined
      }, [settingsOpen, refreshAddons])


      /** Load the bundled sample library's manifest once the libraries page opens. */      useEffect(() => {
        if (work === null || work.view !== 'libraries' || sample !== null) return undefined
        let alive = true
        void request('GET', 'samples')
          .then(payload => {
            if (alive) setSample(payload)
          })
          .catch(() => {
            if (alive) setSample({ book: null })
          })
        return () => { alive = false }
      }, [sample, work])

      const {
        cancelImport,
        copyAiPrompt,
        importFileList,
        importFiles,
        importPdfFile,
      } = useImportFlow({
        LARGE_PDF_BYTES,
        askLargePdf,
        catalog,
        error,
        group,
        importPdfStem,
        saveShelfGroups,
        setBookWizard,
        setImportAsk,
        setImportBusy,
        setReloadKey,
        setRememberImportSplit,
        setSplitBook,
        shelfGroups,
        showNotice,
      })

      const {
        activateLibrary,
        addLibrary,
        installSample,
        pickLibraryDir,
        removeLibrary,
        revealLibrary,
      } = useLibrarySwitch({
        flushSave,
        libBusy,
        library,
        pendingView,
        persist,
        sample,
        sampleBusy,
        setLibBusy,
        setLibError,
        setLibs,
        setLibrary,
        setReloadKey,
        setSampleBusy,
        setWork,
        showNotice,
        work,
      })

      /**
       * Copy the split toolkit into the active library and open a conversation
       * with a prepared prompt — the workflow the library was built with. A
       * remembered conversation is reopened only when every check in
       * `splitSessionReusable` passes; anything else creates a new one, and its
       * pointer is stored only after the conversation actually opened.
       * @returns {Promise<boolean>} whether a split conversation was opened.
       */
      const {
        backToLibraries,
        cleanupNow,
        readerNewSession,
        retryRename,
        startSplitSession,
      } = useSessionPanel({
        archiveSessionRow,
        book,
        catalog,
        commit,
        createError,
        creatingRef,
        ensureWorkspaceTarget,
        libBusy,
        library,
        pendingFocus,
        reader,
        readerRef,
        refreshSessions,
        resumeOrCreate,
        sessionIndex,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setGroup,
        setLibBusy,
        setLibError,
        setPreview,
        setReader,
        setSelected,
        settlePending,
        showNotice,
        work,
      })

      const registerRef = useCallback((id, node) => {
        if (node === null) cardRefs.current.delete(id)
        else cardRefs.current.set(id, node)
      }, [])

      const registerChapterRef = useCallback((code, node) => {
        if (node === null) chapterRefs.current.delete(code)
        else chapterRefs.current.set(code, node)
      }, [])

      // Reset the scroller and restore focus when the view changes, so keyboard
      // users are not dropped to <body> after opening a book or going back. A
      // restored position (no pending user navigation) scrolls to the chapter
      // that was last used instead of the top.
      useEffect(() => {
        if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
        const target = pendingFocus.current
        pendingFocus.current = ''
        if (typeof target !== 'string') return
        if (target === 'heading') {
          if (headingRef.current !== null) headingRef.current.focus()
          return
        }
        if (target.startsWith('card:')) {
          const node = cardRefs.current.get(target.slice(5))
          if (node !== undefined) node.focus()
          return
        }
        const hasLastRead = work !== null && work.bookId !== null
          && work.lastReadByBook !== null && work.lastReadByBook !== undefined
          && typeof work.lastReadByBook[work.bookId] === 'string'
        // BookSheet owns the locate/highlight when a last-read record exists;
        // its effects run before this parent effect, so falling back to the
        // older activeChapter here would scroll away from the recorded chapter.
        if (work !== null && work.view === 'book' && !hasLastRead && typeof work.activeChapter === 'string') {
          const node = chapterRefs.current.get(work.activeChapter)
          if (node !== undefined) node.scrollIntoView({ block: 'center' })
        }
      }, [work === null ? '' : work.view, work === null ? '' : work.bookId])

      const problemText = catalog !== null && catalog.problem !== null
        ? (catalog.problem.code === 'fragment-dir-unreadable'
          ? `${format('problemUnreadable')} ${catalog.problem.message === '' ? '' : `(${catalog.problem.message})`}`.trim()
          : String(catalog.problem.message))
        : ''
      const blockingError = catalog === null ? error : problemText
      const inlineError = catalog !== null && error !== '' && problemText === '' ? error : ''
      const skippedFiles = catalog === null ? 0 : catalog.skipped.reduce((sum, item) => sum + (Number(item.pdfCount) || 0), 0)
      const unparsedFiles = books.reduce((sum, item) => sum + (Number(item.unparsed) || 0), 0)
      const partialFiles = skippedFiles + unparsedFiles
      // Either engine is enough: Typst (≈21 MB) is the default, TeX Live
      // (≈5 GB) the quality-first option. Requiring TeX here made a Typst-only
      // machine look broken.
      const engineReady = envTools.typst === true || envTools.tex === true
      const canRender = envTools.python && engineReady
      // The model, not the old DeepSeek key, decides whether a chapter can be
      // translated: every page image is now sent through the Host channel.
      const translateModel = resolvedAiModel(aiCatalog, 'translate')
      const canTranslate = canRender && translateModel !== null && translateModel.images === true
      // C2b: the chat's session model. `pdfdesk:ai:session` decides what the
      // next base/branch is created with; the pinned flag chooses the chip's
      // value (follow vs provider|model), and the revision re-reads it after a
      // write. Nothing here applies a model to an open conversation.
      const sessionModel = useMemo(() => resolvedAiModel(aiCatalog, 'session'), [aiCatalog, aiModelRevision])
      const sessionModelPinned = useMemo(() => readAiChoice('session').mode === 'pinned', [aiModelRevision])
      const canExport = envTools.python
      const activeWorkspace = catalog === null || catalog.target === null || catalog.target === undefined
        || catalog.target.workspaceId === null || catalog.target.workspaceId === undefined || catalog.target.workspaceId === ''
        ? undefined
        : workspaces.find(item => String(item.id) === String(catalog.target.workspaceId))
      const workspaceLabel = activeWorkspace === undefined
        ? (catalog !== null && catalog.target !== null && catalog.target !== undefined
          && catalog.target.workspaceId !== null && catalog.target.workspaceId !== undefined && catalog.target.workspaceId !== ''
          ? (typeof catalog.target.cwd === 'string' ? catalog.target.cwd : '')
          : '')
        : (activeWorkspace.title === '' ? activeWorkspace.path : activeWorkspace.title)
      // One shelf view for the grid and the breadcrumb: membership, counters and
      // visibility come from `shelfView`, not from copies at the call sites.
      const hiddenLabel = format('hiddenShelf')
      const shelfPage = useMemo(() => shelfView({
        books,
        groups: shelfGroups,
        group,
        showWhole,
        showLoose,
        showHidden: showHiddenShelf,
        mainOrder: shelfGroups.main ?? [],
        wholeAlways,
        hiddenLabel,
      }), [books, group, hiddenLabel, shelfGroups, showWhole, showLoose, showHiddenShelf, wholeAlways])

      /**
       * One drop from the shelf: reorder within the open shelf, or move the
       * book into a custom shelf. The write is optimistic; a failed request
       * restores the exact groups the user saw before the drag.
       * @param {{ bookId: string, sourceGroup: string | null, target: object }} drop - where the card was released.
       * @returns {void}
       */
      const handleReorderDrop = useCallback(drop => {
        const move = reorderShelfGroups({
          groups: shelfGroups,
          mainMembers: shelfPage.group === null ? shelfPage.members.map(book => book.id) : [],
          sourceGroup: drop.sourceGroup,
          bookId: drop.bookId,
          target: drop.target,
        })
        if (move === null) return
        const previous = shelfGroups
        setShelfGroups(move.groups)
        request('POST', 'reorder', { groups: move.groups, main: move.main }).then(payload => {
          if (payload !== null && payload !== undefined && payload.groups !== undefined) setShelfGroups(payload.groups)
        }).catch(() => {
          setShelfGroups(previous)
          showNotice(format('reorderFailed'))
        })
      }, [shelfGroups, shelfPage, showNotice])

      /**
       * Reorder the cards above the book grid (heat map, hidden shelf, custom
       * shelves). The order is a per-device display preference, so it stays in
       * localStorage and does not touch shelves.json.
       * @param {{ itemId: string, beforeId: string | null, items: string[] }} drop - the dragged card and insertion point.
       * @returns {void}
       */
      const handleReorderTop = useCallback(drop => {
        if (typeof drop.itemId !== 'string' || drop.itemId === '') return
        const beforeId = typeof drop.beforeId === 'string' && drop.beforeId !== '' ? drop.beforeId : null
        if (beforeId === drop.itemId) return
        const base = Array.isArray(drop.items) && drop.items.length > 0 ? drop.items : shelfTop
        const current = reorderTopOrder(base, drop.itemId, beforeId)
        setShelfTop(current)
        writeShelfTop(activeLibraryId, group, current)
      }, [activeLibraryId, group, shelfTop])

      let body
      if (blockingError !== '' && (catalog === null || work === null)) {
        body = h('div', { className: 'md-state md-state-error', role: 'alert' },
          h('div', { className: 'md-empty-title' }, format('loadFailed')),
          h('p', { className: 'md-state-detail' }, blockingError),
          h('div', { className: 'md-state-actions' },
            h(KitButton, { type: 'button', className: 'md-btn', onClick: reload }, format('retry'))
          )
        )
      } else if (catalog === null || work === null) {
        body = h('div', { className: 'md-state', role: 'status' }, format('loading'))
      } else if (work.view === 'libraries' || (problemText !== '' && book === null)) {
        // An unreadable library is not a dead end: keep the libraries page, show
        // its path and the reason, and let the user add or pick another root.
        body = h(LibrariesDeck, {
          libraries: libs.items,
          activeId: libs.activeId,
          envTools,
          canRender,
          onToolkitReady: () => setEnvTools(current => ({ ...current, python: true })),
          busy: libBusy,
          error: libError !== '' ? libError : problemText,
          onUse: activateLibrary,
          onRemove: removeLibrary,
          onReveal: revealLibrary,
          onAdd: addLibrary,
          onPick: pickLibraryDir,
          onSplit: startSplitSession,
          onSplitNew: () => startSplitSession({ fresh: true }),
          onSplitBook: book => setSplitBook(book),
          onImportPdf: () => pdfInput.current?.click(),
          books,
          onChooseWorkspace: chooseWorkspace,
          workspaceLabel,
          sample,
          sampleBusy,
          importBusy,
          onImport: () => importInput.current?.click(),
          onLoadSample: installSample,
          onCopyPrompt: copyAiPrompt,
          onSettings: () => setSettingsOpen(true),
          onReload: reload,
          onFeedback: () => openFeedbackIssue(catalog === null ? '' : String(catalog.version ?? '')),
          libraryDir: library === null ? (catalog === null ? '' : catalog.libraryDir) : library.libraryDir,
        })
      } else if (blockingError !== '') {
        body = h('div', { className: 'md-state md-state-error', role: 'alert' },
          h('div', { className: 'md-empty-title' }, format('loadFailed')),
          h('p', { className: 'md-state-detail' }, blockingError),
          h('div', { className: 'md-state-actions' },
            h(KitButton, { type: 'button', className: 'md-btn', onClick: reload }, format('retry'))
          )
        )
      } else if (book !== null) {
        body = h(BookSheet, {
          book,
          lastReadChapter: work !== null && work.lastReadByBook !== null && work.lastReadByBook !== undefined
            && typeof work.lastReadByBook[book.id] === 'string'
            ? work.lastReadByBook[book.id]
            : '',
          figureAddon,
          expanded,
          headingRef,
          sessionIndex,
          sessionAvailable,
          onEnvRequired: setEnvPrompt,
          onSplit: setSplitBook,
          artifacts,
          libraryDir: catalog.libraryDir,
          counts: counts[book.id],
          onOpenQuestion: openQuestionRow,
          creatingKey,
          creatingMode,
          createError,
          onClickRow,
          onOpenPdf: openPdf,
          onNewSession: (chapter, mode, opts) => {
            void resumeOrCreate(chapter, mode, {
              jumpOnCreate: false,
              forceNew: opts !== undefined && opts.forceNew === true,
              tier: opts !== undefined ? opts.tier : '',
            })
          },
          onOpenSession: openSessionRow,
          // B10: the produced-files list's first row is the chapter's notebook.
          onOpenNotebook: openChapterNotebook,
          onArchiveSession: archiveSessionRow,
          onRetryRename: retryRename,
          onDigest: generateDigest,
          onOpenArtifact: openArtifact,
          // A product-owned conversation: continuing is scoped to the same
          // product, starting new is one more continuation under it. The
          // artifact fence in article_pdf keeps that conversation from
          // publishing a second product.
          onArtifactSession: (chapter, artifact, mode, opts) => {
            void resumeOrCreate(chapter, mode, {
              jumpOnCreate: true,
              artifact,
              forceNew: opts !== undefined && opts.forceNew === true,
              tier: opts !== undefined ? opts.tier : '',
            })
          },
          // Old products carry no provenance row; their sessions still hold the
          // tool call that wrote the file. One trace pass per chapter, then the
          // listing reloads with the recovered groups.
          onTraceProducts: (chapter, sessionIds) => {
            if (!Array.isArray(sessionIds) || sessionIds.length === 0) return
            void request('POST', 'trace-products', { book: book.id, code: chapter.code, sessionIds })
              .then(() => loadArtifacts(book.id, chapter.code, true))
              .catch(() => {})
          },
          canRender,
          allowNonPdfDelete,
          onRenderArtifact: renderArtifact,
          onTrashArtifact: trashArtifact,
          onRevealArtifact: revealArtifact,
          onPrint: printArtifact,
          onRetryArtifacts: retryArtifacts,
          onReloadArtifacts: reloadArtifacts,
          onCopyPath: copyPath,
          renaming: renaming === null ? null : renaming,
          onImport: openImport,
          onUnlink: unlinkSession,
          onStartRename: startRename,
          onRenameInput: renameInput,
          onCommitRename: commitRename,
          onCancelRename: cancelRename,
          registerChapterRef,
          registerFileRef,
        })
      } else {
        body = h(Shelf, {
          view: shelfPage,
          libraryId: activeLibraryId,
          showWhole,
          showLoose,
          onToggleWhole: toggleShowWhole,
          onToggleLoose: toggleShowLoose,
          covers: catalog.covers,
          generated: catalog.generated,
          group,
          selected,
          cardRefs,
          onSelect: selectMany,
          onToggle: toggleSelect,
          onOpen: openBook,
          registerRef,
          onOpenGroup: openGroup,
          onOpenHeatmap: () => setHeatmapOpen(true),
          onOpenGeneral: openGeneral,
          onReorderDrop: handleReorderDrop,
          topOrder: shelfTop,
          showHeatmap: shelfHeatmap,
          onReorderTop: handleReorderTop,
          onDeleteGroup: deleteShelf,
          onTrashBook: trashBook,
          onTrashSelected: trashSelected,
          onCreateShelf: () => setShelfName(''),
          onAddToShelf: () => setShelfPick(true),
          canAddToShelf: shelfChildShelves(shelfGroups, group).length > 0,
          showAddPdf: shelfAddPdfOn,
          onHide: hideSelected,
          onUnhide: unhideSelected,
          onRemoveFromShelf: removeFromShelf,
          onWholeForm: toggleWholeForms,
          onResetWholeForms: resetWholeForms,
          wholeFormAllPinned: selectedWholeAllPinned,
          wholeFormApplicable,
          onClear: clearSelection,
          onImportPdf: () => pdfInput.current?.click(),
          bookRename,
          onRenameBook: startBookRename,
          onRenameClose: closeBookRename,
          onRenamed: finishBookRename,
        })
      }

      // In the narrow overlay the page underneath is covered: it must not take
      // clicks or Tab stops while the drawer is open. The import dialog and the
      // reader are modal at every width, so they cover the page the same way.
      const covered = (narrow && preview !== null) || picker !== null || reader !== null || digest !== null || shelfName !== null || settingsOpen || heatmapOpen || messagesOpen
      // The crumbs render before the catalog arrives; `work` is still null then.
      const librariesView = work !== null && work.view === 'libraries'
      // The crumbs name the open shelf and the shelves above it, so a nested
      // shelf shows where it came from: root first, the open shelf last. A book
      // page restored from the stored position has no shelf in memory, so its
      // trail is rebuilt from the shelf document (and the crumb jump survives
      // leaving for a conversation and coming back).
      const crumbChain = group !== null || book === null
        ? shelfChain(shelfGroups, group, hiddenLabel)
        : shelfChainOfBook(shelfGroups, book.id, hiddenLabel)
      const libraryName = library === null || typeof library.name !== 'string' || library.name === ''
        ? format('shelf')
        : library.name

      // Candidates for the import dialog: every real conversation, minus the
      // ones this chapter already shows, most recent first.
      let pickerCandidates = []
      if (picker !== null && sessionList !== null && Array.isArray(sessionList.ids) && sessionList.byId !== undefined) {
        const groups = sessionIndex.byChapter.get(`${picker.bookId}|${picker.code}`)
        const present = new Set()
        if (groups !== undefined) {
          // Every mode counts as placed, not just the three with New buttons:
          // a guide session already in this chapter must not be offered for
          // import a second time.
          for (const mode of ALL_MODES) {
            for (const item of Array.isArray(groups[mode]) ? groups[mode] : []) present.add(item.id)
          }
        }
        for (const id of sessionList.ids) {
          const summary = sessionList.byId[id]
          if (summary === undefined || summary.origin === 'subagent') continue
          if (archivedIds.has(id)) continue
          if (summary.blank === true) continue
          pickerCandidates.push({
            id,
            label: (typeof summary.title === 'string' && summary.title !== '' ? summary.title : summary.displayTitle) || id,
            linked: present.has(id),
            foreign: typeof summary.cwd === 'string' && summary.cwd !== '' && catalog !== null
              && catalog.target.cwd !== '' && !sameDirectory(summary.cwd, catalog.target.cwd),
            updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          })
        }
        pickerCandidates.sort((left, right) => right.updatedAt - left.updatedAt)
      }

      const paneProps = {
        activeLibraryId,
        addSelectedToShelf,
        addonBusy,
        addonError,
        addons,
        aiCatalog,
        allowNonPdfDelete,
        artifacts,
        answerLargePdf,
        askSkipTick,
        bookmarkItems,
        bookmarkOpen,
        books,
        busy,
        canRender,
        catalog,
        checkUpdates,
        cleanupNow,
        closeDigest,
        closeImport,
        closeInsights,
        closeMessages,
        copyDigest,
        createChatPrefix,
        createChatSession,
        createShelf,
        createWorkspace,
        digest,
        envPrompt,
        envTools,
        error,
        group,
        guideClosed,
        guideForced,
        heatmapOpen,
        heatmapStyle,
        insightsOpen,
        importAsk,
        importSession,
        installAddon,
        installUpdate,
        journalOn,
        largeAsk,
        libs,
        marketUpdate,
        messagesOpen,
        picker,
        pickerCandidates,
        pickWorkspace,
        prefixWait,
        previewPdf,
        printPage,
        railSide,
        reader,
        readerPage,
        refreshAiCatalog,
        reload,
        rememberImportSplit,
        reopenEnvGuide,
        resolveWorkspacePrompt,
        roughness,
        saveBookmarks,
        saveShelfGroups,
        selected,
        setAllowNonPdfDelete,
        setAskSkipTick,
        setBookmarkOpen,
        setBookWizard,
        setEnvTools,
        setGuideClosed,
        setGuideForced,
        setHeatmapOpen,
        setImportAsk,
        setPreviewPdf,
        setPrintPage,
        setRailSide,
        setRememberImportSplit,
        setRoughness,
        setSettingsOpen,
        setSettingsTab,
        setShelfName,
        setShelfPick,
        setSplitBook,
        setSplitResult,
        setTranslateAsk,
        settingsOpen,
        settingsTab,
        shelfGroups,
        shelfHeatmap,
        shelfName,
        shelfPick,
        showHiddenShelf,
        showLoose,
        showNotice,
        splitBook,
        splitResult,
        startSplitSession,
        toggleJournal,
        toggleShelfHeatmap,
        toggleShowHiddenShelf,
        toggleShowLoose,
        onHeatmapStyle: updateHeatmapStyle,
        openInsights,
        openMessages,
        translateAsk,
        translateModel,
        updateBusy,
        updateInfo,
        updateOperation,
        workspaceLabel,
        workspacePrompt,
        workspaceTarget: catalog === null || catalog.target === null || catalog.target === undefined ? null : catalog.target,
        workspaces,
        backToLibraries,
        backToShelf,
        blockingError,
        bodyRef,
        book,
        canExport,
        canTranslate,
        cancelImport,
        closePreview,
        closeReader,
        covered,
        creatingKey,
        crumbChain,
        fitScale,
        goShelf,
        historyEdge,
        importBusy,
        inlineError,
        librariesView,
        libraryName,
        loadArtifacts,
        narrow,
        notice,
        onChooseSessionModel,
        onChooseWorkspace: chooseWorkspace,
        onDropFiles: importFileList,
        openBookmarks,
        openGeneralSession,
        openGroup,
        openReader,
        partialFiles,
        preview,
        previewBody,
        previewPane,
        readerDoc,
        readerError,
        readerFit,
        readerFitMode,
        readerHistoryBack,
        readerHistoryForward,
        readerMode,
        readerNewSession,
        readerNext,
        readerPane,
        readerPrev,
        readerScale,
        readerStage,
        readerSplitPage,
        readerVisible,
        readerZoom,
        retryPreview,
        sessionIndex,
        sessionModel,
        sessionModelPinned,
        setEnvPrompt,
        shelfAddPdfOn,
        toggleShelfAddPdf,
        work,
        body,
        bookWizard,
      }

      return {
        importFiles,
        importInput,
        importPdfFile,
        paneProps,
        pdfInput,
        preview,
        rootRef,
      }
    }

export { NOTICE_MS, SAVE_DELAY_MS }
