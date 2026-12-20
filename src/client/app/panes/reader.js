/**
 * The reader panel: hands the reader state and verbs to `ReaderView`, or the
 * split workspace when this chapter's layout is `split`.
 * @module dsh-pdf-workbench/client/app/panes/reader
 */

import { ReaderView } from '../../features/reader/reader.js'
import { useSplitPaneShortcutScope } from '../../features/reader/panel.js'
import { AddonTabStage, ArtifactHtmlStage, SplitWorkspace, bilingualActions, chapterHasNotebook, chatProducts, useTooNarrow } from '../../features/workspace/split.js'
import { LAYOUT_SINGLE, LAYOUT_SPLIT, chapterLayout, chapterOpenActions, chapterOwnerOf, chatOpenActions, dispatchWorkspace, getWorkspace, layoutKey, layoutTabId, layoutTabOfDocument, notebookOpenActions, openChapterOptions, placeTabActions } from '../../features/workspace/layout.js'
import { useAddonTabRevision } from '../../features/workspace/addon-registry.js'
import { ViewMenu, WorkspaceTabs, tabDisplayOf, useChapterLayout } from '../../features/workspace/tabs.js'
import { queueChatAct, requestChatFocus } from '../../features/chat/act-queue.js'
import { artifactScaffoldName } from '../../features/chat/card.js'
import { ChatPane, htmlActKindOf, htmlActRequest } from '../../features/chat/pane.js'
import { BlankPane } from '../../features/blanks/blanks.js'
import { ScaffoldProcessDialog } from '../../features/exercise/scaffold-panel.js'
import { NoteViewStage, forgetNoteHtml } from '../../features/notes/view.js'
import { startNoteTaskFor } from '../../features/notes/task-store.js'
import { ExercisePicker, pickerActBody, pickerSubmitBody } from '../../features/notes/exercise-picker.js'
import { figureAddonAvailable } from '../../features/settings/addons.js'
import { ADDRESS_LOCATING, addressMissingText, addressPageOf, readCachedChapterSource, readChapterSource } from '../../features/reader/address.js'
import { BRIDGE_ACT_PANE_ACTIONS, addQuoteToChat, askQuoteFromAct, bridgeFrameOfSource, exerciseTabOf, isBridgeExtensionAct, readActMessage, readQuizMessage, requestFrameFocus } from '../../features/workspace/address-bridge.js'
import { readReflectionMessage } from '../../features/workspace/address-bridge.js'
import { errorText, request } from '../../shared/api.js'
import { CHAPTER_EXERCISES_CHANGED_EVENT, EXTENSION_ACTION_EVENT, HTML_ACTION_EVENT } from '../../shared/events.js'
import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { TEXTBOOK_EXERCISES_TAB } from '../../shared/textbook.js'

    /**
     * Whether one page act is the new chapter page's direct 「生成解答」 press
     * (2026-12-19, 片 B).
     *
     * Only the unified chapter page sends both `exercises` (the pressed
     * question) and `group` (its whole section). Legacy per-section banks and
     * artifacts — including user-added copied or screenshot exercises — omit
     * those fields and keep their mature picker path unchanged.
     * @param {*} payload - the read act, tagged with its chapter.
     * @returns {boolean} true for the chapter page's direct solve.
     */
    function isTextbookSolveAct(payload) {
      return payload !== null && typeof payload === 'object'
        && payload.action === 'exercise-solve'
        && typeof payload.exercises === 'string' && payload.exercises !== ''
        && typeof payload.group === 'string' && payload.group !== ''
    }

    /**
     * The reader half of the page, or nothing while the shelf is showing.
     *
     * The layout decision needs the chapter's stored record, which is a hook,
     * so the shell itself stays hook-free: it only guards the closed reader and
     * mounts the body. That keeps `ReaderPane` callable as a plain function by
     * the render probe (`test/panes-render.test.mjs`).
     * @param {object} paneProps - the page's state, setters and verbs.
     * @returns {import('react').ReactElement|null} the reader node.
     */
    export function ReaderPane(paneProps) {
      const reader = paneProps.reader
      if (reader === null || reader === undefined) return null
      return h(ReaderPaneBody, paneProps)
    }

    /**
     * Render the reader half of the page.
     *
     * One chapter has one layout at a time: `single` is the existing
     * `ReaderView` (with its 1.2 tab strip), `split` is the two-pane workspace.
     * The split replaces the reader instead of hiding it, so the two page
     * structures never run at once. Switching layouts is the only place that
     * changes which document the reader owns; inside the split, tabs switch
     * only the pane.
     *
     * @param {object} paneProps - the page's state, setters and verbs.
     * @returns {import('react').ReactElement|null} the reader node.
     */
    function ReaderPaneBody(paneProps) {
      const {
        addons,
        artifacts,
        backToShelf,
        book,
        busy,
        canExport,
        canTranslate,
        closeReader,
        creatingKey,
        fitScale,
        historyEdge,
        loadArtifacts,
        openBookmarks,
        openGeneralSession,
        openReader,
        railSide,
        reader,
        readerDoc,
        readerError,
        readerFit,
        readerFitMode,
        readerHistoryBack,
        readerHistoryForward,
        readerMode,
        readerNewSession,
        readerNext,
        readerPage,
        readerPane,
        readerPrev,
        readerScale,
        readerSplitPage,
        readerStage,
        readerVisible,
        readerZoom,
        roughness,
        setEnvPrompt,
        setTranslateAsk,
        showNotice,
        translateModel,
      } = paneProps

      const bookId = reader === null ? '' : reader.bookId
      const code = reader === null ? '' : reader.code
      // Illustration entries (the notes page's 本章图库 and the add-on's own
      // page buttons) belong to the optional dsh-math-figure bundle: only show
      // them while the add-on list says it is installed and enabled.
      const figureAddon = figureAddonAvailable(addons)
      // D3 (2026-12-19): an add-on tab's provider may register after this pane
      // first rendered (the companion client loads separately); the revision
      // re-renders the tab title and the stage as soon as it does.
      useAddonTabRevision()
      // The chapter's printed page range (`11-17`) lives in the catalog, not in
      // the reader's state: the address menu reads it from here to show the
      // book's own page beside the chapter's. A book without a row (a produced
      // PDF's own pagination, or a whole book) simply hands in no range.
      const chapterPages = (() => {
        const chapters = book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : []
        const row = chapters.find(item => item !== null && typeof item === 'object'
          && String(item.code) === String(code))
        return row === undefined || typeof row.pages !== 'string' ? '' : row.pages
      })()
      // One hook for both layouts: the chapter record decides what renders, and
      // it is read even while the reader is closed so the strip can follow it.
      const chapter = useChapterLayout(bookId, code)
      // The reader area is measured, not assumed: the right preview can make it
      // narrower than the panel. Below 900px the split shows the single layout
      // (plan §1.2) without rewriting the stored record.
      const areaRef = useRef(null)
      const tooNarrow = useTooNarrow(areaRef)
      const key = layoutKey(bookId, code)
      // A cold source read must not overtake a later click or a chapter switch.
      const addressRequest = useRef(0)
      // 2026-12-15: addresses whose single-card reload is in flight, keyed by
      // chapter too. The page's busy button covers the common case; this keeps
      // a second click from buying the same reload again while a page rebuild
      // (triggered by another card's write) has put the button back.
      const reloadingCards = useRef(new Set())
      const readerNow = useRef(reader)
      readerNow.current = reader
      const chapterNow = useRef(chapter)
      chapterNow.current = chapter
      // The note page's own revision (N2b/N3, 2026-12-13). A hide/restore act
      // changes the notebook on disk, so the stage must read the projection
      // again: the counter rides the stage's React key, which is the stage's own
      // fetch entry. It is not a notes-open flag — the lit tab of the strip stays
      // the only truth about what the column shows.
      const [notePageRevision, setNotePageRevision] = useState(0)
      // The produced-page revision (S4, 2026-12-13). A 拆解 answer writes the
      // exercise page's scaffold sidecar from the chat pane, so the page this
      // chapter already has open must be read again: the counter rides the html
      // tab's iframe key, exactly like `notePageRevision` rides the notebook
      // stage's. It is not a page truth and opens nothing — an unopened page
      // stays unopened.
      const [artifactRevision, setArtifactRevision] = useState(0)
      const markArtifactWritten = useCallback(() => setArtifactRevision(value => value + 1), [])
      // 2026-12-14 (T-104): a notebook write made by the chat pane (加载卡片 /
      // 收入笔记 / locate 落点 / 自动写回) changes the chapter's page, so the note
      // stage must read the projection again — exactly what the page layer's own
      // hide/restore actions do below. The stage is keyed by this counter, so a
      // bump remounts it; the chat reports the chapter it wrote, so a
      // conversation switched to another chapter never remounts this one.
      const markNoteWritten = useCallback(() => {
        // Drop the stage's cached HTML as well as remounting it: the stage's
        // fetch de-duplicates by chapter+view, so a bump alone would paint the
        // same bytes back and the card would look frozen (the T-104/T-110 bug).
        if (bookId !== '' && code !== '') forgetNoteHtml(bookId, code)
        setNotePageRevision(value => value + 1)
      }, [bookId, code])
      // 2026-12-14 (T-111): the 习题 picker. A note page's exercise circle names
      // a group by its P4 address; the press opens this panel instead of asking
      // the model for the whole run, and the panel's submit is the one place
      // that writes the page skeleton and starts the turn. The value is the
      // press (`{ bookId, code, address, label }`) or null while closed; it is
      // client memory only, never stored.
      const [exercisePicker, setExercisePicker] = useState(null)
      // N2b/N3: the note page's linked exercise cards name their product by a
      // bare stem, and only the chapter's artifact listing says which page that
      // stem is. A split pane reads that listing anyway; the 100% column would
      // otherwise ask only when the artifacts panel is opened, so the first card
      // click would find no page. One non-forcing read (the loader de-duplicates
      // and is a no-op once cached) while the notes are the tab on screen keeps
      // that click warm.
      useEffect(() => {
        if (bookId === '' || code === '') return
        const panes = Array.isArray(chapter.panes) ? chapter.panes : []
        const slot = panes[chapter.focus === 1 ? 1 : 0]
        if (slot === null || slot === undefined || typeof slot !== 'object') return
        const tabs = Array.isArray(slot.tabs) ? slot.tabs : []
        const index = Number.isInteger(slot.active) ? slot.active : 0
        const lit = tabs[index]
        if (lit === undefined || lit === null || typeof lit !== 'object' || lit.kind !== 'notebook') return
        if (typeof loadArtifacts !== 'function') return
        loadArtifacts(bookId, code)
      }, [bookId, code, chapter, loadArtifacts])
      // The click's hand-off to the chat (B7): the act is parked in the chat
      // queue and this chapter's chat is opened or lit here. The handler below
      // is registered once, so the live entry is read through this ref.
      const revealChatNow = useRef(null)
      const addressStillHere = (clickedBook, clickedCode) => readerNow.current !== null
        && readerNow.current !== undefined
        && readerNow.current.bookId === clickedBook
        && readerNow.current.code === clickedCode

      /**
       * Show this chapter's original PDF at one page from the 100% column.
       *
       * `openTab` lights the `reader` tab the one column draws, without touching
       * the stored layout: a chapter that is split but currently too narrow to
       * show two panes must keep its record for when it widens. That matters
       * while the notebook tab is lit: the address chip stays in the toolbar,
       * but the PDF behind the notebook is what has to come back before the page
       * move is visible. The page itself goes through the reader's existing
       * `openReader`, never a second page store.
       * @param {number} page - the chapter page.
       * @returns {void}
       */
      const openAtPage = useCallback((page, forcedPane) => {
        const current = readerNow.current
        if (current === null || current === undefined) return
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        const live = chapterNow.current
        const targetPane = forcedPane === 0 || forcedPane === 1 ? forcedPane : (live.focus === 1 ? 1 : 0)
        dispatchWorkspace({ type: 'openTab', chapter: key, pane: targetPane, tab: { kind: 'reader' } })
        openReader({
          bookId: current.bookId,
          code: current.code,
          title: current.title,
          bookTitle: current.bookTitle,
          fileName: current.name === '' ? current.fileName : '',
          page: wanted,
        })
      }, [key, openReader])

      /**
       * A note card's explicit 跳转原文: the original PDF goes to the left pane
       * and the notebook stays on the right, both visible. The normal open flow
       * from the chapter page deliberately uses the whole column instead; only
       * this in-note jump enters the split.
       * @param {number} page - the resolved 1-based source page.
       * @returns {void}
       */
      const openNoteBesidePage = useCallback(page => {
        const live = chapterLayout(getWorkspace(), key)
        for (const action of placeTabActions(live, key, { kind: 'notebook' }, 1)) dispatchWorkspace(action)
        const withNotebook = chapterLayout(getWorkspace(), key)
        for (const action of placeTabActions(withNotebook, key, { kind: 'reader' }, 0)) dispatchWorkspace(action)
        openAtPage(page, 0)
      }, [key, openAtPage])

      /**
       * N6b-3 in the 100% column: a note page reports a clicked address, and
       * the source gives the page. A page from another chapter of this book
       * opens that chapter through the same `openReader` path; only a miss is
       * announced, because a click must never look dead.
       * @param {string} address - the P4 address.
       * @param {string} kind - `note` (the stage's only kind today).
       * @param {string} bookId - the chapter the page belongs to.
       * @param {string} code - the chapter code.
       * @returns {void}
       */
      const openNoteAddress = useCallback((address, kind, bookId, code) => {
        const current = readerNow.current
        if (current === null || current === undefined) return
        if (kind !== 'note' && kind !== 'html') return
        if (typeof address !== 'string' || address === '') return
        addressRequest.current += 1
        const requestId = addressRequest.current
        const clickedBook = current.bookId
        const clickedCode = current.code
        const targetBook = typeof bookId === 'string' && bookId !== '' ? bookId : clickedBook
        const targetCode = typeof code === 'string' && code !== '' ? code : clickedCode
        const notify = text => {
          if (typeof showNotice === 'function') showNotice(text)
        }
        const fail = detail => {
          if (requestId !== addressRequest.current) return
          if (!addressStillHere(clickedBook, clickedCode)) return
          notify(addressMissingText(address))
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:address] ${address}: ${detail}`)
          }
        }
        if (targetBook !== clickedBook) {
          fail('another book is not reachable from this column')
          return
        }
        if (targetCode !== clickedCode) {
          const rows = book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : []
          const row = rows.find(item => item !== null && typeof item === 'object'
            && String(item.code) === String(targetCode))
          if (row === undefined) {
            fail('unknown chapter')
            return
          }
          const hasFile = (typeof row.file === 'string' && row.file !== '')
            || (typeof row.pdfPath === 'string' && row.pdfPath !== '')
          if (!hasFile) {
            fail('chapter has no PDF')
            return
          }
          const title = typeof row.title === 'string' && row.title !== '' ? row.title : targetCode
          const fileName = typeof row.file === 'string' ? row.file : ''
          const apply = source => {
            if (requestId !== addressRequest.current) return
            if (!addressStillHere(clickedBook, clickedCode)) return
            const page = addressPageOf(source, address)
            if (page === 0) {
              fail('address is not in that chapter source')
              return
            }
            const targetKey = layoutKey(targetBook, targetCode)
            const targetChapter = chapterLayout(getWorkspace(), targetKey)
            for (const action of chapterOpenActions(targetChapter, targetKey, { kind: 'reader' })) dispatchWorkspace(action)
            openReader({
              bookId: targetBook,
              code: targetCode,
              title,
              bookTitle: current.bookTitle,
              fileName,
              page,
            })
          }
          const cached = readCachedChapterSource(targetBook, targetCode)
          if (cached !== null) {
            apply(cached)
            return
          }
          notify(ADDRESS_LOCATING)
          void readChapterSource(targetBook, targetCode).then(apply).catch(() => fail('source read failed'))
          return
        }
        const apply = source => {
          if (requestId !== addressRequest.current) return
          if (!addressStillHere(clickedBook, clickedCode)) return
          const page = addressPageOf(source, address)
          if (page === 0) {
            fail('address is not in this chapter source')
            return
          }
          if (kind === 'note') openNoteBesidePage(page)
          else openAtPage(page)
        }
        const cached = readCachedChapterSource(clickedBook, clickedCode)
        if (cached !== null) {
          apply(cached)
          return
        }
        notify(ADDRESS_LOCATING)
        void readChapterSource(clickedBook, clickedCode).then(apply).catch(() => fail('source read failed'))
      }, [book, openAtPage, openNoteBesidePage, showNotice])

      // ArtifactHtmlStage hands the sender slot first (its split-pane shape);
      // the single column has no pane index and reads the same chapter anyway.
      const htmlOpenAddress = useCallback((paneIndex, address, kind, targetBook, targetCode) => {
        openNoteAddress(address, kind, targetBook, targetCode)
      }, [openNoteAddress])

      // FLUX chat in the single main column: the same chat pane as the split,
      // with the page derived from the one artifacts map and its reader links
      // routed through the single-column PDF opener. Cross-chapter picks stay
      // local to the chat (the cross-chapter opener is intentionally absent
      // here: the main column has no second pane to open that chapter PDF into).
      const singleChatProductsFor = useCallback((targetBook, targetCode) => {
        if (artifacts === null || artifacts === undefined) return []
        return chatProducts(artifacts[layoutKey(targetBook, targetCode)])
      }, [artifacts])
      const openSingleChatPage = useCallback((page, targetBook, targetCode, targetTitle) => {
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        const current = readerNow.current
        if (current === null || current === undefined) return
        const nextBook = typeof targetBook === 'string' && targetBook !== '' ? targetBook : current.bookId
        const nextCode = typeof targetCode === 'string' && targetCode !== '' ? targetCode : current.code
        if (nextBook === current.bookId && nextCode === current.code) {
          openAtPage(wanted)
          return
        }
        if (nextBook !== current.bookId) return
        const rows = book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : []
        const row = rows.find(item => item !== null && typeof item === 'object'
          && String(item.code) === String(nextCode))
        if (row === undefined) return
        const hasFile = (typeof row.file === 'string' && row.file !== '')
          || (typeof row.pdfPath === 'string' && row.pdfPath !== '')
        if (!hasFile) return
        const nextKey = layoutKey(nextBook, nextCode)
        for (const action of chapterOpenActions(chapterLayout(getWorkspace(), nextKey), nextKey, { kind: 'reader' })) {
          dispatchWorkspace(action)
        }
        openReader({
          bookId: nextBook,
          code: nextCode,
          title: typeof targetTitle === 'string' && targetTitle !== ''
            ? targetTitle
            : (typeof row.title === 'string' && row.title !== '' ? row.title : nextCode),
          bookTitle: current.bookTitle,
          fileName: typeof row.file === 'string' ? row.file : '',
          page: wanted,
        })
      }, [book, openAtPage, openReader])

      /**
       * Open or focus this chapter's reserved 「课本习题」 tab at one address
       * (2026-12-19, 片 B).
       *
       * Used when the optional math-figure add-on is live and a page act still
       * asks for an old exercise entry. The tab is placed in the focused pane
       * of the live layout (the same shape the open-exercise branch uses); the
       * address is delivered through the existing pending-focus bridge, so a
       * freshly opened frame receives it when its script registers.
       * @param {*} address - the pressed question/entry address, or '' for home.
       * @returns {boolean} true when the tab was opened/focused.
       */
      const openTextbookAt = useCallback(address => {
        if (reader === null || reader === undefined) return false
        const key = layoutKey(bookId, code)
        if (key === '') return false
        const live = chapterLayout(getWorkspace(), key)
        const tab = { kind: 'html', name: TEXTBOOK_EXERCISES_TAB }
        const target = live.focus === 1 ? 1 : 0
        for (const step of placeTabActions(live, key, tab, target)) dispatchWorkspace(step)
        if (typeof address === 'string' && address !== '') requestFrameFocus('html', bookId, code, address)
        return true
      }, [bookId, code, reader])

      /**
       * Open the 习题 picker for one press (2026-12-14, T-111).
       *
       * The note page's exercise circle names one group by the P4 address of its
       * first problem and carries that row's own label (`习题一`). The press is
       * not a question: it opens this panel, which lists the group's problems
       * and takes a selection; only its submit starts a chat turn (see
       * `submitExercisePicker`). A press with no usable address is logged and
       * swallowed — never a silent card click.
       * @param {object} payload - the act and the chapter its frame belongs to.
       * @returns {boolean} true when the press was taken here.
       */
      const openExercisePicker = useCallback(payload => {
        if (payload === null || typeof payload !== 'object') return false
        const address = typeof payload.address === 'string' ? payload.address : ''
        const pressBook = typeof payload.bookId === 'string' ? payload.bookId : ''
        const pressCode = typeof payload.code === 'string' ? payload.code : ''
        const warn = detail => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:exercise-solve] ${detail}`)
          }
        }
        if (address === '') {
          warn('no address')
          return true
        }
        if (pressBook === '' || pressCode === '') {
          warn('no chapter')
          return true
        }
        setExercisePicker({
          bookId: pressBook,
          code: pressCode,
          address,
          label: typeof payload.text === 'string' ? payload.text.trim() : '',
        })
        return true
      }, [])

      /**
       * The picker's submit: the frozen two-step 习题 contract (2026-12-14, T-111).
       *
       * 1. `POST exercise-page { action: 'ensure', book, code, address }` writes
       *    the whole page skeleton (every statement + one 待生成 placeholder),
       *    so the note page's card has a product to open the moment the model
       *    answers;
       * 2. the chapter's note page is re-read (`forgetNoteHtml` + the stage's
       *    revision) and its product list refreshed;
       * 3. the picked problems are parked in the chat queue as one
       *    `exercise-solve` act, and this chapter's chat is made visible — the
       *    pane creates a fresh 习题 conversation and sends the request.
       *
       * The order is the contract: a turn must not start before its page exists,
       * and a failed ensure is never silent (one line + one log, the panel stays
       * open so the press can be retried).
       * @param {string[]} selected - the picked addresses, in book order.
       * @returns {Promise<void>} resolves once the press settled, either way.
       */
      const submitExercisePicker = useCallback(selected => {
        const picker = exercisePicker
        if (picker === null || typeof picker !== 'object') return Promise.resolve()
        const pickBook = picker.bookId
        const pickCode = picker.code
        const pickAddress = picker.address
        const warn = detail => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:exercise-solve] ${detail}`)
          }
        }
        // The panel is modal but the column can still change chapter behind it
        // (another pane, a keyboard path); a press for a chapter this column no
        // longer shows must not write that chapter.
        if (!addressStillHere(pickBook, pickCode)) {
          const live = readerNow.current
          warn(`ignored, this column shows ${String(live === null || live === undefined ? '' : live.bookId)}`)
          setExercisePicker(null)
          return Promise.resolve()
        }
        return request('POST', 'exercise-page', pickerSubmitBody(pickBook, pickCode, pickAddress), 60000).then(payload => {
          if (!addressStillHere(pickBook, pickCode)) return
          // T-118: the ensure response names the product stem (`<book> … 解答`).
          // Carry it as the act's `link`; the solved answer's request gives the
          // model the exact `文件：…` line the existing HTML product row needs.
          const stem = payload !== null && typeof payload === 'object' && typeof payload.stem === 'string'
            ? payload.stem
            : ''
          // 2026-12-16: the ensure answer carries the full group; the solving
          // request asks the model for bank metadata for the whole group even
          // though only the picked subset is solved.
          const group = payload !== null && typeof payload === 'object'
            && payload.group !== null && typeof payload.group === 'object'
            && Array.isArray(payload.group.addresses)
            ? payload.group.addresses
            : []
          forgetNoteHtml(pickBook, pickCode)
          setNotePageRevision(value => value + 1)
          if (typeof loadArtifacts === 'function') void loadArtifacts(pickBook, pickCode, true)
          queueChatAct(pickerActBody(pickBook, pickCode, pickAddress, picker.label, selected, stem, group))
          if (typeof revealChatNow.current === 'function') revealChatNow.current()
          setExercisePicker(null)
        }).catch(reason => {
          const text = errorText(reason)
          if (typeof showNotice === 'function') showNotice(text)
          warn(text)
        })
      }, [exercisePicker, loadArtifacts, showNotice])

      // 2026-12-16: 同逻辑 / 按逻辑 / 自动 no longer queue a visible chat turn.
      // They start a fresh hidden exercise session in the Host and paint its
      // process in the dialog below; the visible conversation is never opened
      // and receives no message. The page refreshes once the Host has written
      // the scaffold sidecar.
      const [scaffoldTask, setScaffoldTask] = useState(null)
      const scaffoldTaskRef = useRef(null)
      scaffoldTaskRef.current = scaffoldTask
      const scaffoldDone = useRef('')
      const startScaffoldTask = useCallback(payload => {
        const address = typeof payload.address === 'string' ? payload.address : ''
        const kind = htmlActKindOf(payload.action, address)
        if (kind.kind !== 'scaffold') return false
        const prompt = htmlActRequest(payload).replace(/^\u2063/u, '')
        const section = typeof payload.section === 'string' ? payload.section : ''
        const homework = payload.homework === true
        const name = artifactScaffoldName(payload.link)
        if (name === '' && section === '') {
          if (typeof showNotice === 'function') showNotice('这份习题页没有可写入的文件名')
          return true
        }
        const existing = scaffoldTaskRef.current
        const active = existing !== null && (existing.state === 'starting' || existing.state === 'running')
        const sameTarget = existing !== null && existing.state !== 'failed'
          && existing.book === payload.bookId && existing.code === payload.code
          && existing.name === name && existing.address === address
          && (existing.section || '') === section
          && (existing.homework === true) === homework
          && existing.mode === (kind.mode || 'auto')
        // 「重新生成」 asks for a new run even when an earlier finished task is
        // still retained. A running task for the same target/mode is reopened
        // instead, so double presses and stale buttons never buy a second run.
        const reopen = sameTarget && (payload.regenerate !== true || active)
        if (reopen) {
          // A waiting page (or a returning reader) presses its request button
          // to open the process panel again; it must not launch a second task.
          setScaffoldTask(previous => previous === null ? previous : { ...previous, hidden: false })
          return true
        }
        setScaffoldTask({
          taskId: '', state: 'starting', phase: 'prepare', thinking: '', reply: '', error: '',
          mode: kind.mode || 'auto', address, name, section, homework, book: payload.bookId, code: payload.code, hidden: false,
          feedbackState: 'idle', feedbackText: '',
        })
        void request('POST', 'exercise-scaffold-task', {
          action: 'start', book: payload.bookId, code: payload.code, name, address,
          mode: kind.mode || 'auto', prompt, ...(section === '' ? {} : { section }),
          ...(homework ? { homework: true } : {}),
        }, 60000).then(result => {
          setScaffoldTask(previous => previous === null ? previous : { ...previous, taskId: result.taskId })
        }).catch(reason => {
          const text = errorText(reason)
          if (typeof showNotice === 'function') showNotice(text)
          setScaffoldTask(previous => previous === null ? previous : { ...previous, state: 'failed', error: text })
        })
        return true
      }, [showNotice])
      const sendScaffoldFeedback = useCallback(question => {
        const taskId = scaffoldTask !== null ? scaffoldTask.taskId : ''
        if (taskId === '') return Promise.resolve()
        setScaffoldTask(previous => previous === null ? previous : {
          ...previous, feedbackState: 'running', feedbackQuestion: question, feedbackThinking: '', feedbackText: '', feedbackError: '',
        })
        return request('POST', 'exercise-scaffold-task', { action: 'feedback', taskId, question }).catch(reason => {
          const text = errorText(reason)
          setScaffoldTask(previous => previous === null ? previous : { ...previous, feedbackState: 'error', feedbackError: text })
        })
      }, [scaffoldTask])
      useEffect(() => {
        const task = scaffoldTask
        if (task === null || task.taskId === '') return undefined
        const active = task.state === 'starting' || task.state === 'running' || task.feedbackState === 'running'
        if (!active) return undefined
        let alive = true
        let timer = null
        const tick = async () => {
          try {
            const next = await request('GET', `exercise-scaffold-task?taskId=${encodeURIComponent(task.taskId)}`)
            if (!alive) return
            if (next.state === 'done' && scaffoldDone.current !== task.taskId) {
              scaffoldDone.current = task.taskId
              markArtifactWritten()
              if (typeof loadArtifacts === 'function') void loadArtifacts(bookId, code, true)
            }
            setScaffoldTask(previous => previous !== null && previous.taskId === task.taskId
              ? { ...next, hidden: previous.hidden === true }
              : previous)
            if (next.state === 'starting' || next.state === 'running' || next.feedbackState === 'running') {
              timer = setTimeout(tick, 700)
            }
          } catch (reason) {
            if (!alive) return
            const text = errorText(reason)
            setScaffoldTask(previous => previous === null || previous.taskId !== task.taskId ? previous
              : previous.state === 'done'
                ? { ...previous, feedbackState: 'error', feedbackError: text }
                : { ...previous, state: 'failed', error: text })
          }
        }
        timer = setTimeout(tick, 350)
        return () => {
          alive = false
          if (timer !== null) clearTimeout(timer)
        }
      }, [scaffoldTask, bookId, code, markArtifactWritten, loadArtifacts])
      // The task lives in the Host, not in this component. Closing the dialog
      // or leaving/re-entering the chapter must therefore not lose it: ask the
      // Host for the chapter's newest task on mount and resume polling. A
      // still-running task reopens its process dialog; a task that settled while
      // the reader was away leaves a small reopen chip instead of interrupting.
      useEffect(() => {
        if (bookId === '' || code === '') return undefined
        let alive = true
        void request('GET', `exercise-scaffold-task?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`).then(payload => {
          if (!alive) return
          const latest = payload !== null && typeof payload === 'object'
            && payload.task !== null && payload.task !== undefined && typeof payload.task === 'object'
            ? payload.task : null
          setScaffoldTask(previous => {
            if (previous !== null && previous.book === bookId && previous.code === code) return previous
            if (latest === null) return null
            // Restoring never forces the dialog open. The page's own request
            // panel has the 「查看生成过程」 button; the chip is a second door.
            return { ...latest, hidden: true }
          })
        }).catch(() => {})
        return () => { alive = false }
      }, [bookId, code])

      /**
       * Hand one page action to the app (N6b-3 follow-up, 给简单题).
       *
       * A note/exercise page sends an act to its parent; the panes gate and
       * tag it with their chapter, and this is the one place the page layer
       * hands it on. `payload` carries `{ action, address, text, kind, bookId,
       * code }`.
       *
       * boss 2026-12-13 (B7): the announcement alone was not enough. The chat
       * pane only hears it while its own tab is the lit one of its half, so a
       * chapter with no chat opened — or with another tab lit — swallowed the
       * click without a word. The act is therefore parked in the chat queue
       * first (it survives until a pane can send it), then this chapter's chat
       * is opened or lit, and only then the old signal goes out to wake a pane
       * that is already mounted. No component reaches into another.
       * @param {object} payload - the act and the chapter its frame belongs to.
       * @returns {void}
       */
      const dispatchHtmlAction = useCallback(payload => {
        if (payload === null || typeof payload !== 'object') return
        // 「问 AI 这道题」only quotes the textbook question into the unsent
        // 答疑 draft (the same generic quote chip as a selected passage).
        // It never queues or sends a model turn; the reader types and sends
        // their own question when ready.
        if (payload.action === 'ask-ai') {
          const quote = askQuoteFromAct(payload)
          if (quote !== null && addQuoteToChat(payload.bookId, payload.code, quote)
            && typeof revealChatNow.current === 'function') revealChatNow.current()
          return
        }
        // 2026-12-14 (T-111): a note page cached before the picker still sends
        // the old `exercise-ask` value (and the split's html half forwards an
        // act straight here). It is the same press as `exercise-solve` now, so
        // it opens the panel too — a cached page must not keep buying the
        // whole-chapter 习题 request.
        if (payload.action === 'exercise-ask') {
          if (openExercisePicker(payload)) return
        }
        if (startScaffoldTask(payload)) return
        queueChatAct(payload)
        if (typeof revealChatNow.current === 'function') revealChatNow.current()
        if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
        if (typeof CustomEvent !== 'function') return
        window.dispatchEvent(new CustomEvent(HTML_ACTION_EVENT, { detail: payload }))
      }, [openExercisePicker, startScaffoldTask])

      /**
       * The page actions the pane owns (N2b/N3, 2026-12-13): hide/restore one
       * note block, bring the counterpart document forward, and start the
       * chapter's notes job for one section (N7e, 「生成本节」).
       *
       * These are not questions, so they never enter the chat queue: the queue
       * and its hidden-request machinery belong to 拆解/检验/按例子证明 only.
         * `hide-block` / `restore-block` write the notebook through the route the
         * notebook already has (`POST /pdfdesk/notebook`, one `blockId`) and then
         * make the note page re-read: the cached projection is dropped and the
         * stage's key changes, so its own fetch runs again. The two open verbs
         * light the counterpart tab — its own half when it is already open, the
         * other one when it has to be opened — and let the bridge deliver the
         * scroll, exactly like the reader bar's notebook entry.
         *
         * 2026-12-14 (片 I): `hide-example-group` / `restore-example-group` are
         * an example's group title line. One press prunes every 条目 of that
         * example, so the act carries the whole list in `blocks` and the pane
         * posts it in one request (`hide-blocks` / `restore-blocks`) instead of
         * once per block: the notebook is written once, so the group cannot end
         * up half hidden. A group's blocks sit on several cards, so the request
         * names no address — the list is chapter-wide. Both outcomes re-read the
         * page: a refused write must put the pressed title line back.
       *
       * A refused write is a line plus a log, never a dead click; an act for a
       * chapter this column is not showing is logged and dropped (an address is
       * chapter-local).
       * @param {object} payload - the act and the chapter its frame belongs to.
       * @returns {boolean} true when this is a pane act (handled, or refused, here).
       */
      const dispatchPaneAct = useCallback(payload => {
        if (payload === null || typeof payload !== 'object') return false
        const action = payload.action
        if (!BRIDGE_ACT_PANE_ACTIONS.includes(action) && !isBridgeExtensionAct(action)) return false
        const bookId = typeof payload.bookId === 'string' ? payload.bookId : ''
        const code = typeof payload.code === 'string' ? payload.code : ''
        const key = layoutKey(bookId, code)
        const current = readerNow.current
        if (key === '' || current === null || current === undefined) return true
        const warn = detail => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:act] ${action}: ${detail}`)
          }
        }
        if (current.bookId !== bookId || current.code !== code) {
          warn(`ignored, this column shows ${current.bookId}/${current.code}`)
          return true
        }
        const address = typeof payload.address === 'string' ? payload.address : ''
        // Companion actions stay optional: the registry only rendered this
        // button when a bundle registered it. Announce the press to the window
        // and let that bundle own its panel; an unloaded bundle leaves no listener.
        // 2026-12-15: a figure card's press also names the illustration it opens
        // (`figureId`). The Host bridge and `readActMessage` already validated the
        // id; a press without one carries '' so every older bundle listener sees
        // the same five fields it always did plus this one additive field.
        if (isBridgeExtensionAct(action)) {
          if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent(EXTENSION_ACTION_EVENT, {
              detail: {
                action,
                bookId,
                code,
                address,
                text: typeof payload.text === 'string' ? payload.text : '',
                figureId: typeof payload.figure === 'string' ? payload.figure : '',
              },
            }))
          }
          return true
        }
        // 2026-12-14 (片 E): a quiz submission has its own message
        // (`pdfdesk:quiz`) and is written by `submitQuizAnswer` above; an act
        // that still names it has nothing to open here, so it stops instead of
        // falling through to the exercise branch below.
        if (action === 'quiz-answer') {
          warn('quiz-answer is its own message, nothing to open')
          return true
        }
        // Empty chapter-exercise page: open the shared note preparation sheet.
        // This only navigates; prefix/OCR starts solely from its explicit button
        // and the chat pane's existing createChatPrefix callback.
        if (action === 'open-note-prep') {
          openNotebookFull()
          return true
        }
        // 2026-12-14 (T-105): a Q&A card's 「在答疑里看」 link is neither a
        // question nor an address jump. It parks the card's address for this
        // chapter's chat and makes that chat the visible half; the pane brings
        // the last answer at that address into view once its 答疑 messages are
        // on screen (the focus survives the pane being opened by this press).
        if (action === 'open-chat') {
          if (address === '') {
            warn('no address')
            return true
          }
          requestChatFocus(bookId, code, address)
          if (typeof revealChatNow.current === 'function') revealChatNow.current()
          // The chat may already be the lit tab: lighting it again changes no
          // state, so the pane would never run its focus effect. The same
          // `pdfdesk:html-action` announcement the chat acts use is the nudge it
          // hears while mounted; a pane that mounts later reads the focus store
          // in its own effect.
          if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent(HTML_ACTION_EVENT, { detail: { action, address, bookId, code } }))
          }
          return true
        }
        // 2026-12-14 (T-111): the exercise circle (「生成解答」). It opens the
        // 习题 picker and stops there — no notebook write, no queued request,
        // no message. The panel's submit is the only door to the chat, and it
        // parks the `exercise-solve` act itself.
        if (action === 'exercise-solve') {
          // 2026-12-19 (片 B): while the add-on owns the exercise entry, the
          // old picker is retired. Answer false so the message listener above
          // can hand this solve act to the chat path (the pane itself never
          // queues a turn); gate off keeps the old picker.
          if (isTextbookSolveAct(payload)) return false
          openExercisePicker(payload)
          return true
        }
        // The live record, not the render's copy: a click may arrive between a
        // layout change and the repaint that would have shown it.
        const live = chapterLayout(getWorkspace(), key)
        /**
         * The pane whose strip holds one tab kind, or -1.
         *
         * The counterpart is chosen by the record, not by the focused pane: a
         * click inside a sandboxed iframe never bubbles to the pane's own pointer
         * handler, so the focus is still where the user last clicked and says
         * nothing about the page that asked.
         * @param {string} kind - `notebook` or `html`.
         * @returns {number} the pane index, or -1.
         */
        const paneHolding = kind => {
          const panes = Array.isArray(live.panes) ? live.panes : []
          for (let index = 0; index < panes.length; index += 1) {
            const slot = panes[index]
            if (slot === null || slot === undefined || typeof slot !== 'object') continue
            const tabs = Array.isArray(slot.tabs) ? slot.tabs : []
            if (tabs.some(tab => tab !== null && typeof tab === 'object' && tab.kind === kind)) return index
          }
          return -1
        }
        const opposite = pane => (pane === 1 ? 0 : 1)
        const focusedPane = live.focus === 1 ? 1 : 0
        if (action === 'hide-block' || action === 'restore-block') {
          const block = typeof payload.block === 'string' ? payload.block : ''
          if (block === '') {
            warn('no block id')
            return true
          }
          void request('POST', 'notebook', {
            action: action === 'hide-block' ? 'hide' : 'restore',
            book: bookId,
            code,
            address,
            blockId: block,
          }).then(() => {
            // The notebook changed: drop the cached projection and let the stage
            // read the official page again through its own fetch entry.
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
          }).catch(reason => {
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
          })
          return true
        }
        // 2026-12-14 (片 I): the whole example group in one write. The act's
        // `blocks` is the comma-separated list the Host page rendered on the
        // group's title line; the gate already refused a malformed one, so an
        // empty list here means the page named no block at all. The list is
        // chapter-wide — the group's blocks sit on several cards — so the write
        // names no address and needs none.
        if (action === 'hide-example-group' || action === 'restore-example-group') {
          const blockIds = typeof payload.blocks === 'string'
            ? payload.blocks.split(',').filter(block => block !== '')
            : []
          if (blockIds.length === 0) {
            warn('no blocks')
            return true
          }
          const reread = () => {
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
          }
          void request('POST', 'notebook', {
            action: action === 'hide-example-group' ? 'hide-blocks' : 'restore-blocks',
            book: bookId,
            code,
            blockIds,
          }).then(() => {
            reread()
          }).catch(reason => {
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
            // The press already changed the title line in the page; a refused
            // write must re-read it back to the state the notebook really has.
            reread()
          })
          return true
        }
        if (action === 'open-note' || action === 'generate-section') {
          // 「生成本节」 (N7e) starts the chapter's notes job scoped to the
          // section and shows it on the notes page: the task store records the
          // start before that tab mounts, so the stage renders 「正在生成」
          // instead of the saved page, polls the Host, and re-reads the
          // notebook on its own once the run ends. A refused start is a line
          // plus a log, never a dead click, exactly like hide/restore.
          if (action === 'generate-section') {
            if (address === '') {
              warn('no address')
              return true
            }
            void startNoteTaskFor(bookId, code, { section: address }).catch(reason => {
              const text = errorText(reason)
              if (typeof showNotice === 'function') showNotice(text)
              warn(text)
            })
          }
          // The notes page is one per chapter: light the copy that is already
          // open, and only a chapter without one opens it in the other half.
          const openAt = paneHolding('notebook')
          if (action === 'generate-section' && openAt >= 0) {
            // A generation press never splits the page: keep whichever pane
            // already owns the notebook exactly where it is.
            requestFrameFocus('note', bookId, code, address)
            return true
          }
          if (action === 'generate-section') {
            openNotebookFull()
            requestFrameFocus('note', bookId, code, address)
            return true
          }
          const pane = openAt >= 0 ? openAt : opposite(focusedPane)
          for (const step of notebookOpenActions(live, key, pane)) dispatchWorkspace(step)
          requestFrameFocus('note', bookId, code, address)
          return true
        }
        // 「仍然用当前 OCR 生成笔记」 (2026-12-15): the reader's explicit
        // decision to override the OCR quality gate for this chapter. Record it
        // (`chapter-ocr` accept), then re-read the note page — the Host now
        // treats the same sidecar as usable and renders the chapter skeleton.
        if (action === 'allow-ocr') {
          const refresh = () => {
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
              && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent(CHAPTER_EXERCISES_CHANGED_EVENT, {
                detail: { bookId, code },
              }))
            }
          }
          void request('POST', 'chapter-ocr', { action: 'accept', book: bookId, code }).then(() => {
            refresh()
          }).catch(reason => {
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
            // The bridge already greyed the button; put a fresh page back.
            refresh()
          })
          return true
        }
        // 「重新识别」 (2026-12-13): the one button of a note page that explains a
        // chapter whose OCR is not usable. It names the pages the earlier run
        // left truncated, so the Host re-recognises exactly those and the
        // sidecar is patched in place — the rest of the chapter is not paid for
        // twice. The page is re-read once the job settles, which is what turns
        // the explanation into the chapter's skeleton.
        if (action === 're-ocr') {
          const pages = typeof payload.pages === 'string'
            ? payload.pages.split(',').map(Number).filter(page => Number.isInteger(page) && page > 0)
            : []
          if (pages.length === 0) {
            warn('no pages')
            return true
          }
          // 2026-12-14: the page cached before this press must not be handed
          // back when the reader switches away and returns while the job is
          // still running — the Host's freshly rendered note-html draws the
          // button disabled for exactly that state. Dropping the cache here
          // makes that next read ask the Host instead of restoring this page.
          forgetNoteHtml(bookId, code)
          const refresh = () => {
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
              && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent(CHAPTER_EXERCISES_CHANGED_EVENT, {
                detail: { bookId, code },
              }))
            }
          }
          /**
           * Poll until the patch settles. A page or two is seconds, but one OCR
           * request may take up to 200 s and a patch may be several batches; the
           * cap is the same 15 minutes the answer task uses, so a long job is not
           * left with a page nobody re-reads (the button now stays disabled for
           * the whole job — there is no early self-heal to press again).
           * @param {number} tries - polls left.
           * @returns {void}
           */
          const poll = tries => {
            if (tries <= 0 || typeof window === 'undefined') return
            window.setTimeout(() => {
              void request('POST', 'chapter-ocr', { action: 'status', book: bookId, code }).then(status => {
                if (status.state === 'done') {
                  refresh()
                  return
                }
                if (status.state === 'error' || status.state === 'cancelled') {
                  const text = status.error === '' ? format('ocrFailedLine', { message: format('ocrUnknownError') }) : status.error
                  if (typeof showNotice === 'function') showNotice(text)
                  warn(text)
                  // The page still carries the greyed-out button the press left
                  // behind; re-reading it puts a fresh one back.
                  refresh()
                  return
                }
                poll(tries - 1)
              }, () => { poll(tries - 1) })
            }, 1200)
          }
          void request('POST', 'chapter-ocr', {
            action: 'start',
            book: bookId,
            code,
            onlyPages: pages,
            force: true,
          }, 60000).then(() => {
            if (typeof showNotice === 'function') {
              showNotice(format('ocrPagesRunning'))
            }
            poll(750)
          }).catch(reason => {
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
            // The press already greyed the button in the page; a refused start
            // must put a usable one back.
            refresh()
          })
          return true
        }
        // 2026-12-15: 重载 this one card. One press is one short direct model
        // call (never a note task, never a chapter run): the Host rewrites only
        // this address's guide-card and keeps every other block. The page has
        // already put 「重载中…」 on the pressed button; both outcomes re-read the
        // note page — success because the notebook changed, failure because the
        // old card is still the truth and the busy button must come back.
        if (action === 'reload-card') {
          if (address === '') {
            warn('no address')
            return true
          }
          const inFlight = `${bookId}|${code}|${address}`
          if (reloadingCards.current.has(inFlight)) return true
          reloadingCards.current.add(inFlight)
          const refresh = () => {
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
          }
          const katex = typeof payload.katex === 'string' ? payload.katex : ''
          void request('POST', 'note-card-reload', {
            book: bookId,
            code,
            address,
            ...(katex === '' ? {} : { katex }),
          }, 120000).then(() => {
            reloadingCards.current.delete(inFlight)
            refresh()
            requestFrameFocus('note', bookId, code, address)
          }, reason => {
            reloadingCards.current.delete(inFlight)
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
            // The Host wrote nothing on a refusal; read the stored card back so
            // the page shows it again with a usable 重载 button.
            refresh()
          })
          return true
        }
        // 「按例子证明」 / 「检验」 (2026-12-14): the note page's two answer buttons
        // start one short Host job that writes one answer block at the address;
        // the page is re-read once it settles, which is what shows the written
        // answer. `answer-again` is the same press on a block that already holds
        // an answer: it names that block and which answer it replaces (`walk` or
        // `check`). Neither is a question, so neither enters the chat queue.
        if (action === 'walk' || action === 'check' || action === 'answer-again') {
          const answer = action === 'answer-again' ? payload.answer : action
          if (answer !== 'walk' && answer !== 'check') {
            warn('bad answer action')
            return true
          }
          if (address === '') {
            warn('no address')
            return true
          }
          const block = typeof payload.block === 'string' ? payload.block : ''
          if (action === 'answer-again' && block === '') {
            warn('no block id')
            return true
          }
          const refresh = () => {
            forgetNoteHtml(bookId, code)
            setNotePageRevision(value => value + 1)
          }
          /**
           * Whether a refused start is the Host saying this address already has
           * its answer (409 `already-answered`). `shared/api.js` copies the
           * Host's `error.code` onto the thrown Error, so the code is the test;
           * the message is only a fallback for a body that named it there.
           * @param {unknown} reason - the refusal.
           * @returns {boolean} true when the address is already answered.
           */
          const answeredAlready = reason => {
            if (reason === null || reason === undefined) return false
            const failure = /** @type {{ code?: unknown, message?: unknown }} */ (reason)
            if (typeof failure.code === 'string' && failure.code === 'already-answered') return true
            return typeof failure.message === 'string' && failure.message.includes('already-answered')
          }
          /**
           * Poll until the answer task settles. One block is seconds, but the
           * Host's own budget is 15 minutes; the cap only bounds a poll nobody
           * stops. `unknown-task` is the Host saying it never knew the id (a
           * restart or the finished-task TTL), so the loop ends there instead of
           * asking 750 times.
           * @param {string} taskId - the id the start returned.
           * @param {number} tries - polls left.
           * @returns {void}
           */
          const poll = (taskId, tries) => {
            if (tries <= 0 || typeof window === 'undefined') return
            window.setTimeout(() => {
              void request('GET', `note-task?task=${encodeURIComponent(taskId)}`).then(payload => {
                const task = payload !== null && payload !== undefined
                  && payload.task !== null && payload.task !== undefined && typeof payload.task === 'object'
                  ? payload.task
                  : {}
                const state = typeof task.state === 'string' ? task.state : ''
                if (state === 'done') {
                  refresh()
                  requestFrameFocus('note', bookId, code, address)
                  return
                }
                if (state === 'failed' || state === 'cancelled') {
                  const error = task.error !== null && task.error !== undefined && typeof task.error === 'object'
                    ? task.error
                    : {}
                  const message = typeof error.message === 'string' && error.message !== ''
                    ? error.message
                    : format('noteErrorUnknown')
                  const text = format('noteErrorGeneric', { message })
                  if (typeof showNotice === 'function') showNotice(text)
                  warn(text)
                  // The page still carries the greyed-out button the press left
                  // behind; re-reading it puts a fresh one back.
                  refresh()
                  return
                }
                poll(taskId, tries - 1)
              }, reason => {
                const failure = reason !== null && reason !== undefined
                  ? /** @type {{ code?: unknown }} */ (reason)
                  : {}
                const failureCode = typeof failure.code === 'string' ? failure.code : ''
                // 404 / `unknown-task`: there is nothing left to follow, so the
                // page is re-read once and the loop ends. Anything else is a
                // read the loop retries, exactly like the OCR poll.
                if (failureCode === 'unknown-task') {
                  refresh()
                  return
                }
                poll(taskId, tries - 1)
              })
            }, 1200)
          }
          void request('POST', 'note-task', {
            kind: 'answer',
            action: answer,
            address,
            book: bookId,
            code,
            replace: action === 'answer-again',
            blockId: action === 'answer-again' ? block : undefined,
          }, 60000).then(payload => {
            if (typeof showNotice === 'function') {
              showNotice(format(answer === 'walk' ? 'answerWalkRunning' : 'answerCheckRunning'))
            }
            // 2026-12-14 (片 E): the answer task exists from here on, and the
            // Host draws its 「正在生成」 placeholder once it knows that. Re-read
            // the page *now*, not only when the poll settles, so the placeholder
            // appears the moment the task is accepted and the wait has a face;
            // the settle path below re-reads again, which is what swaps the
            // placeholder for the written answer.
            refresh()
            const taskId = payload !== null && payload !== undefined && typeof payload.taskId === 'string'
              ? payload.taskId
              : ''
            // The Host always answers the id; a body without one is a contract
            // break this loop cannot follow, so the press is undone instead of
            // leaving a greyed-out button behind.
            if (taskId === '') {
              warn('no task id')
              refresh()
              return
            }
            poll(taskId, 750)
          }).catch(reason => {
            // `already-answered` is not a failure: the page already carries the
            // answer, and this client is only showing it from before the write.
            // No line, no log — the re-read is what shows it.
            if (answeredAlready(reason)) {
              refresh()
              return
            }
            const text = errorText(reason)
            if (typeof showNotice === 'function') showNotice(text)
            warn(text)
            // The press already greyed the button in the page; a refused start
            // must put a usable one back.
            refresh()
          })
          return true
        }
        // `open-exercise`: the act names the product by its bare stem, and the
        // chapter's folded product list is what says which file its page is.
        // 2026-12-19 (片 B): with the optional math-figure add-on live that
        // page is replaced by the chapter's reserved 「课本习题」 tab, addressed
        // by the act's own address. Gate off keeps the old product lookup.
        const entry = artifacts === null || artifacts === undefined ? undefined : artifacts[key]
        const tab = exerciseTabOf(chatProducts(entry), payload.link)
        if (tab === null) {
          // A chapter whose products were never listed asks the Host once; the
          // next click finds the page.
          if (typeof loadArtifacts === 'function') loadArtifacts(bookId, code)
          warn(`no produced page for ${String(payload.link)}`)
          return true
        }
        // The exercise page goes to the half the notes page does not use, so
        // opening (or re-lighting) it never takes the notes off screen.
        const notesAt = paneHolding('notebook')
        const target = notesAt >= 0 ? opposite(notesAt) : opposite(focusedPane)
        for (const step of placeTabActions(live, key, tab, target)) dispatchWorkspace(step)
        requestFrameFocus('html', bookId, code, address)
        return true
      }, [artifacts, loadArtifacts, openExercisePicker, showNotice, figureAddon])

      /**
       * 2026-12-14 (片 E): 读者作答 on a quiz block. The note page sends the
       * answers in their own message (`pdfdesk:quiz`), not as an act, because a
       * sheet of numbers does not fit the act's one-text shape; the block id and
       * the address of the card it sits on are what the notebook route's
       * `answer-quiz` verb writes onto that block (`quiz.answers`), never a chat
       * turn. Both outcomes re-read the note page: a written answer is what the
       * block should now show, and a refusal must put the pressed controls back.
       * The frame supplies the chapter — the address is chapter-local, so the
       * message never carries a book or a code.
       * @param {{ kind: string, bookId: string, code: string }} frame - the frame that sent the sheet.
       * @param {{ block: string, answers: number[], address: string }} quiz - the read sheet.
       * @returns {void}
       */
      const submitQuizAnswer = useCallback((frame, quiz) => {
        const warn = detail => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:quiz] ${detail}`)
          }
        }
        if (frame === null || frame === undefined || typeof frame !== 'object') return
        const quizBook = typeof frame.bookId === 'string' ? frame.bookId : ''
        const quizCode = typeof frame.code === 'string' ? frame.code : ''
        if (quizBook === '' || quizCode === '') return
        const address = quiz !== null && quiz !== undefined && typeof quiz.address === 'string'
          ? quiz.address
          : ''
        // The message names the block; the card address travels beside it
        // because the route needs both. Guessing the card from the block would
        // put the answer on whichever card happened to be read first.
        if (address === '') {
          warn('no address')
          return
        }
        const reread = () => {
          forgetNoteHtml(quizBook, quizCode)
          setNotePageRevision(value => value + 1)
        }
        void request('POST', 'notebook', {
          action: 'answer-quiz',
          book: quizBook,
          code: quizCode,
          address,
          blockId: quiz.block,
          answers: quiz.answers,
        }).then(() => {
          reread()
        }).catch(reason => {
          const text = errorText(reason)
          if (typeof showNotice === 'function') showNotice(text)
          warn(text)
          reread()
        })
      }, [showNotice])

      /**
       * T-20261218-37: one reader-written reflection save/delete/restore from a
       * note page. The Host notebook route's `save-reflection` /
       * `delete-reflection` verbs write it — never a model call, never an AI
       * block — and both outcomes re-read the page so an old editor state or a
       * refused write cannot stay on screen as if it had been stored.
       * @param {{ kind: string, bookId: string, code: string }} frame - the frame that sent the write.
       * @param {{ op: 'save' | 'delete', id: string, anchor: string, position: string, markdown: string }} reflection - the validated write.
       * @returns {void}
       */
      const submitReflection = useCallback((frame, reflection) => {
        if (frame === null || frame === undefined || frame.kind !== 'note') return
        const refBook = typeof frame.bookId === 'string' ? frame.bookId : ''
        const refCode = typeof frame.code === 'string' ? frame.code : ''
        if (refBook === '' || refCode === '') return
        const warn = detail => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:reflection] ${detail}`)
          }
        }
        const reread = () => {
          forgetNoteHtml(refBook, refCode)
          setNotePageRevision(value => value + 1)
        }
        const body = reflection.op === 'delete'
          ? { action: 'delete-reflection', book: refBook, code: refCode, id: reflection.id }
          : {
            action: 'save-reflection',
            book: refBook,
            code: refCode,
            ...(reflection.id === '' ? {} : { id: reflection.id }),
            anchor: reflection.anchor,
            position: reflection.position,
            markdown: reflection.markdown,
          }
        void request('POST', 'notebook', body).then(() => {
          reread()
        }).catch(reason => {
          const text = errorText(reason)
          if (typeof showNotice === 'function') showNotice(text)
          warn(text)
          reread()
        })
      }, [showNotice])

      // The single column has no SplitPane to forward a page's act, so the
      // page hears its registered note frame itself. A chat act from a `note`
      // frame is taken here; an `html` frame belongs to a split pane, which tags
      // the act with that pane's chapter and calls `dispatchHtmlAction` directly.
      // `readActMessage` without a window validates the source against the
      // bridge registry, so a message from an unregistered frame is ignored.
      // N2b/N3 (2026-12-13): the pane's own actions are routed here for
      // both frame kinds — they are not chat turns, whatever page sent them.
      // 片 E (2026-12-14): a quiz submission is read before the act, in its own
      // message, and written to the notebook instead of the chat.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onMessage = event => {
          const reflection = readReflectionMessage(event)
          if (reflection !== null) {
            const reflectionFrame = bridgeFrameOfSource(event.source)
            if (reflectionFrame === null) return
            submitReflection(reflectionFrame, reflection)
            return
          }
          const quiz = readQuizMessage(event)
          if (quiz !== null) {
            const quizFrame = bridgeFrameOfSource(event.source)
            if (quizFrame === null) return
            submitQuizAnswer(quizFrame, quiz)
            return
          }
          const act = readActMessage(event)
          if (act === null) return
          const frame = bridgeFrameOfSource(event.source)
          if (frame === null) return
          const payload = { ...act, kind: frame.kind, bookId: frame.bookId, code: frame.code }
          if (dispatchPaneAct(payload)) return
          // 2026-12-19 (片 B): the chapter page's direct solve is the one
          // html-frame act that is a chat turn; `dispatchPaneAct` deliberately
          // answered false for it above. Every other pane act still stops here.
          if (frame.kind !== 'note' && !isTextbookSolveAct(payload)) return
          dispatchHtmlAction(payload)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [dispatchHtmlAction, dispatchPaneAct, submitQuizAnswer, submitReflection])

      /**
       * The `视图` pick. The split picture's halves are placement targets: the
       * document the reader is showing goes into the clicked pane (the split
       * used to put it on the left and only move the focus). One store action
       * list does both the 100% → split move and the split-internal move.
       * @param {'single'|'split'} mode - the layout picked.
       * @param {number} [pane] - the pane half of the split picture (0 or 1).
       * @returns {void}
       */
      const switchView = (mode, pane) => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        if (mode === LAYOUT_SPLIT) {
          // A lit notebook/HTML/chat/blank stage is what the single column
          // shows: the split picture places that visible stage, not the PDF
          // hidden behind it.
          const shown = chapter.panes[chapter.focus === 1 ? 1 : 0]
          const shownTab = shown !== undefined && Array.isArray(shown.tabs) ? shown.tabs[shown.active] : undefined
          const tab = shownTab !== undefined && shownTab !== null
            && (shownTab.kind === 'html' && typeof shownTab.name === 'string'
              || shownTab.kind === 'notebook' || shownTab.kind === 'chat' || shownTab.kind === 'blank'
              || shownTab.kind === 'addon')
            ? shownTab
            : layoutTabOfDocument({ name: reader.name, variant: reader.variant })
          for (const action of placeTabActions(chapter, key, tab, pane)) dispatchWorkspace(action)
          return
        }
        if (chapter.layout === LAYOUT_SINGLE) return
        // The split usually leaves through its own global bar (it owns the
        // focused pane's page); this keeps the menu honest if it is ever picked
        // from elsewhere.
        dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
      }

      /**
       * The bilingual preset (P1.4): the chapter on the left, its translation on
       * the right, each pane reading independently. The actions are computed
       * from the stored record so a translated tab already sitting in the left
       * pane moves out of the way instead of being focused there.
       * @returns {void}
       */
      const openBilingual = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        for (const action of bilingualActions(chapter, key)) dispatchWorkspace(action)
        dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SPLIT })
      }

      /**
       * The main-column `聊天` entry (2026-12-17): unlike the split pane's own
       * `＋ → 聊天`, the reader's entry lights the chapter's chat in the main
       * column and keeps the single layout. The existing one-copy rule means
       * a chat already open elsewhere is focused rather than duplicated.
       * @returns {void}
       */
      const openChat = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        for (const action of chatOpenActions(chapter, key)) dispatchWorkspace(action)
      }

      /**
       * The main-column `＋ → 章节习题` entry: open the reserved chapter
       * textbook-exercise HTML tab in the focused pane and show it in the
       * single column, exactly like chat / blank from the 100% `＋` menu.
       * The tab name is the shared contract; no second exercise page is built.
       * @returns {void}
       */
      const openTextbookFromPlus = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        if (key === '') return
        const live = chapterLayout(getWorkspace(), key)
        for (const action of chapterOpenActions(live, key, { kind: 'html', name: TEXTBOOK_EXERCISES_TAB })) dispatchWorkspace(action)
      }

      /**
       * Make this chapter's chat visible for a queued 给简单题 act (B7,
       * 2026-12-13; main-column entry 2026-12-17).
       *
       * An existing chat tab is activated wherever it lives; in the single
       * layout that lights it in the main column, while an already-split
       * workspace keeps both panes. A chapter without a chat tab uses the
       * main-column `openChat` entry, which inserts it and returns to single.
       * @returns {void}
       */
      const revealChat = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        if (key === '') return
        const panes = Array.isArray(chapter.panes) ? chapter.panes : []
        for (let pane = 0; pane < panes.length; pane += 1) {
          const slot = panes[pane]
          if (slot === null || typeof slot !== 'object' || !Array.isArray(slot.tabs)) continue
          const found = slot.tabs.findIndex(tab => tab !== null && typeof tab === 'object' && tab.kind === 'chat')
          if (found < 0) continue
          // `activateTab` lights the tab and its pane in one step. In the
          // single layout that pane is the main column; keep a live split as-is.
          dispatchWorkspace({ type: 'activateTab', chapter: key, pane, index: found })
          return
        }
        openChat()
      }
      revealChatNow.current = revealChat

      /**
       * The notebook entry (B1, 2026-12-11): the chapter's saved notes page is
       * a tab like any other. Boss 2026-12-11 17:5x: it must open *beside* the
       * document, never in the document's place. From the single column the
       * document being read first goes into the focused half, then the notebook
       * opens in the other half and takes the focus (the split layout opens
       * with it). A split chapter only names the target half.
       * The notebook is not a document, so no `openReader` runs and the PDF
       * being read — its page, zoom and ink — is still there.
       * @param {number} pane - the other pane to light the tab in (0 or 1).
       * @returns {void}
       */
      const openNotebook = pane => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        // Keep the document on screen: from the single layout it is placed in
        // the half that takes the focus, so the notebook's half is free for the
        // tab. A split chapter already has both halves arranged.
        if (chapter.layout === LAYOUT_SINGLE) {
          const focus = chapter.focus === 1 ? 1 : 0
          const tab = layoutTabOfDocument({ name: reader.name, variant: reader.variant })
          for (const action of placeTabActions(chapter, key, tab, focus)) dispatchWorkspace(action)
        }
        for (const action of notebookOpenActions(chapter, key, pane)) dispatchWorkspace(action)
      }
      // The reader toolbar's note entry (and a generated-from-nothing section)
      // enters the new full-column note page directly; no automatic split.
      const openNotebookFull = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        const live = chapterLayout(getWorkspace(), key)
        dispatchWorkspace({
          type: 'openTab',
          chapter: key,
          pane: live.focus === 1 ? 1 : 0,
          tab: { kind: 'notebook' },
        })
        dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
      }

      /**
       * Leaving the split: the workspace hands back the reader target it chose
       * (slice §3.2), already carrying the chapter page when there is one.
       * @param {object|null} target - an `openReader` target, or null to keep the reader as it was.
       * @returns {void}
       */
      const exitSplit = target => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        if (target !== null) openReader(target)
        dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
      }

      if (reader === null) return null

      // P3-2b: the chat's chapter session list reads the page's one model
      // (`sessionIndex.records`) instead of synthesising an index from the
      // list, and gets the page's create verbs (slot branch since 2b, shared
      // prefix alone since 2f); the reader only threads them through.
      const sessionRecords = paneProps.sessionIndex !== null && paneProps.sessionIndex !== undefined
        && Array.isArray(paneProps.sessionIndex.records) ? paneProps.sessionIndex.records : []

      // B1 (2026-12-11): the notebook is a tab, so the column derives what it
      // shows from the store instead of keeping a second "notes open" flag. The
      // lit tab of the pane the strip reads is the only truth; the index is
      // clamped the way the reader reads it, because a stale record must not
      // point past the list.
      const stripPane = chapter.panes[chapter.focus === 1 ? 1 : 0] ?? { tabs: [], active: 0 }
      const stripTabs = Array.isArray(stripPane.tabs) ? stripPane.tabs : []
      const stripActive = Number.isInteger(stripPane.active) ? stripPane.active : 0
      const litTab = stripTabs[stripActive]
      const notebookActive = litTab !== undefined && litTab.kind === 'notebook'
      // The same stage a split pane draws, without the pane's tight padding.
      // One instance per chapter: switching chapters starts on 全程 again.
      const notebook = notebookActive
        ? h(NoteViewStage, {
          // The revision is part of the identity on purpose: a hide/restore
          // write remounts the stage, which is its own way to read the page again.
          key: `notebook|${bookId}|${code}|${notePageRevision}`,
          bookId,
          code,
          fill: false,
          // The single-column notebook is the full-column first-screen page:
          // no stage bar or padding around it; its own top bar owns controls.
          fullColumn: true,
          active: true,
          figureAddon,
          onCreateNotePrefix: paneProps.createChatPrefix,
          // N6b-3: the single column has no second pane, so the click goes to
          // the original PDF page through `openNoteAddress`; the split wires
          // the same resolver to its own panes.
          onOpenAddress: openNoteAddress,
        })
        : null
      // S2b (2026-12-16): the produced HTML page is lit in the 100% column the
      // same way. The shared stage restores its inner view/scroll and keeps the
      // bridge, so 题库 pages look and act the same in one column and in a pane.
      const htmlActive = litTab !== undefined && litTab !== null && litTab.kind === 'html'
        && typeof litTab.name === 'string' && litTab.name !== ''
      const htmlStage = htmlActive
        ? h(ArtifactHtmlStage, {
          bookId,
          code,
          name: litTab.name,
          index: -1,
          artifactRevision,
          notebookOpen: chapterHasNotebook(chapter),
          onHtmlAction: dispatchHtmlAction,
          onOpenAddress: htmlOpenAddress,
        })
        : null
      // FLUX (2026-12-17): the same chat pane is now the 100% stage when its
      // tab is lit. The PDF stays behind it; the view switch and tab strip
      // still belong to ReaderView. All data comes from the page's existing
      // session/artifact functions, so no chat state is duplicated here.
      const chatActive = litTab !== undefined && litTab !== null && litTab.kind === 'chat'
      const chatStage = chatActive
        ? h(ChatPane, {
          key: `chat-main|${bookId}|${code}`,
          bookId,
          code,
          title: reader.title,
          bookTitle: reader.bookTitle,
          products: singleChatProductsFor(bookId, code),
          sessionRecords,
          onCreateChatSession: paneProps.createChatSession,
          onCreateChatPrefix: paneProps.createChatPrefix,
          openChapters: openChapterOptions(chapter, { bookId, code, title: reader.title }),
          productsFor: singleChatProductsFor,
          loadArtifacts,
          aiCatalog: paneProps.aiCatalog,
          sessionModel: paneProps.sessionModel,
          sessionModelPinned: paneProps.sessionModelPinned,
          onChooseSessionModel: paneProps.onChooseSessionModel,
          workspaceTarget: paneProps.workspaceTarget,
          workspaceLabel: paneProps.workspaceLabel,
          onChooseWorkspace: paneProps.onChooseWorkspace,
          bookChapters: book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : [],
          onArtifactWritten: markArtifactWritten,
          onNoteWritten: markNoteWritten,
          paneIndex: chapter.focus === 1 ? 1 : 0,
          onOpenAddress: htmlOpenAddress,
          onOpenPage: openSingleChatPage,
        })
        : null
      // A worksheet is also a first-class main-column stage (2026-12-17).
      // BlankPane already renders an inline `.md-blank-inline` with its own
      // toolbar and fills the remaining column like the chat stage.
      const blankActive = litTab !== undefined && litTab !== null && litTab.kind === 'blank'
      const blankChapter = blankActive ? chapterOwnerOf(litTab) : null
      const blankStage = blankActive
        ? h(BlankPane, {
          key: `blank-main|${blankChapter === null ? bookId : blankChapter.bookId}|${blankChapter === null ? code : blankChapter.code}`,
          bookId: blankChapter === null ? bookId : blankChapter.bookId,
          code: blankChapter === null ? code : blankChapter.code,
        })
        : null
      // D3 (2026-12-19): an add-on page is a first-class main-column stage too
      // (the math-figure mindmap first). Like HTML it replaces the PDF stage
      // while keeping the PDF's page, zoom and ink behind it; the add-on's own
      // provider builds the URL and the stage embeds it same-origin.
      const addonActive = litTab !== undefined && litTab !== null && litTab.kind === 'addon'
      const addonStage = addonActive
        ? h(AddonTabStage, {
          key: `addon-main|${layoutTabId(litTab)}`,
          bookId: typeof litTab.bookId === 'string' && litTab.bookId !== '' ? litTab.bookId : bookId,
          code: typeof litTab.code === 'string' && litTab.code !== '' ? litTab.code : code,
          name: litTab.name,
          title: typeof litTab.title === 'string' ? litTab.title : '',
          index: -1,
          // The add-on's open-exercise message reuses the one textbook-tab
          // opener: the reserved 课本习题 html tab in the focused pane, then the
          // pending focus bridge delivers the address when the frame mounts.
          onOpenExercise: openTextbookAt,
        })
        : null

      const viewMenu = h(ViewMenu, { bookId, code, onPick: switchView })
      // 2026-12-16: the top bar names the page that is actually focused, not
      // the PDF hidden behind an HTML / notebook tab. `pageTitle` is the lit
      // tab's short title; `pageSubtitle` keeps its chapter and book.
      const pageDisplay = tabDisplayOf(litTab, {
        bookId,
        code,
        title: reader.title,
        bookTitle: reader.bookTitle,
      }, book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : [])

      // The workspace strip (1.2): one tab per open document of this chapter
      // under the reader's top bar.
      const tabStrip = h(WorkspaceTabs, {
        bookId,
        code,
        title: reader.title,
        bookTitle: reader.bookTitle,
        name: reader.name,
        variant: reader.variant,
        page: reader.page,
        onOpen: openReader,
        onCloseReader: closeReader,
        // B1: the notebook opens in the other half, beside the document.
        onOpenNotebook: () => openNotebook(chapter.focus === 1 ? 0 : 1),
      })

      const showSplit = chapter.layout === LAYOUT_SPLIT && !tooNarrow
      useSplitPaneShortcutScope(showSplit)
      const content = showSplit
        ? h(SplitWorkspace, {
          bookId,
          code,
          title: reader.title,
          bookTitle: reader.bookTitle,
          // N2b/N3: the same note-page revision the single column's stage key
          // carries, so a hide/restore made in a pane's notes page re-reads there.
          noteRevision: notePageRevision,
          // The illustration entries ride the same add-on gate as the reader
          // bar and the notebook stage.
          figureAddon,
          // S4: a 拆解 answer in the chat pane rewrites this chapter's produced
          // page, and both panes read this one counter for their html tab.
          artifactRevision,
          onArtifactWritten: markArtifactWritten,
          onNoteWritten: markNoteWritten,
          // P3 W1: the 100% reader is still one chapter; the split's `＋` menu
          // offers the book's other chapters, so its list travels as a prop.
          chapters: book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : [],
          reader,
          onReaderPage: readerSplitPage,
          artifacts,
          loadArtifacts,
          sessionRecords,
          onCreateChatSession: paneProps.createChatSession,
          // P3-2f: 新建前缀与 OCR builds the shared base alone, so the chat
          // needs its own prefix-only verb beside the per-slot one.
          onCreateChatPrefix: paneProps.createChatPrefix,
          // C2b: the chat's model chip reads the page's one model inventory and
          // its stored session choice, and writes a new choice back through the
          // page; the workspace chip/首次创建 gate read the chosen target.
          aiCatalog: paneProps.aiCatalog,
          sessionModel: paneProps.sessionModel,
          sessionModelPinned: paneProps.sessionModelPinned,
          onChooseSessionModel: paneProps.onChooseSessionModel,
          workspaceTarget: paneProps.workspaceTarget,
          workspaceLabel: paneProps.workspaceLabel,
          onChooseWorkspace: paneProps.onChooseWorkspace,
          // C4: the whole book's chapters (the current one included) group the
          // chat's session panel; the split reads the same list the `＋` menu
          // offers so a cross-chapter pick can open its PDF.
          bookChapters: book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : [],
          // Address misses and cold reads are visible lines, not silent no-ops.
          onNotice: showNotice,
          // The page's 给简单题 act broadcasts from here; the chat handles it.
          onHtmlAction: dispatchHtmlAction,
          // D3: an add-on page's open-exercise message opens the reserved
          // textbook tab through the same helper as the old exercise entries.
          onOpenExercise: openTextbookAt,
          onExit: exitSplit,
          onShelf: () => {
            closeReader()
            backToShelf()
          },
          onBack: closeReader,
        })
        : h(ReaderView, {
          reader,
          pageTitle: pageDisplay.title,
          pageSubtitle: pageDisplay.subtitle,
          railSide,
          roughness,
          canTranslate,
          canExport,
          tabStrip,
          viewMenu,
          // B1: the notebook stage takes the document's place while its tab is
          // lit; the reader keeps its own document behind it.
          notebook,
          // The notebook's first-screen / reading page owns the column while
          // its tab is lit: fold the PDF page/zoom bar exactly like the HTML
          // exercise page. Reader-bar and split entries keep their old forms.
          immersiveNote: notebookActive,
          htmlStage,
          chatStage,
          blankStage,
          addonStage,
          // B2: the 100% bar's 生成本章笔记 uses the same opener, so the entry
          // opens/focuses the notebook beside the document instead of mounting
          // the N2c panel; the other half keeps the PDF being read.
          onOpenNotebook: () => openNotebookFull(),
          figureAddon,
          onBilingual: openBilingual,
          onStartChat: openChat,
          onOpenTextbook: openTextbookFromPlus,
          onEnvRequired: setEnvPrompt,
          onTranslateConfirm: setTranslateAsk,
          onGeneralSession: openGeneralSession,
          translateModel,
          doc: readerDoc.current,
          busy: creatingKey !== '',
          wholeBook: book !== null && book.whole === true,
          chapterPages,
          // While the notebook tab is lit the chip is still in the toolbar;
          // a menu row must light the reader tab before it moves.
          onAddress: row => openAtPage(row.page),
          fitScale,
          fitMode: readerFitMode,
          onRefit: readerFit,
          onScale: readerScale,
          stageRef: readerStage,
          paneRef: readerPane,
          onBack: closeReader,
          onShelf: () => {
            closeReader()
            backToShelf()
          },
          onPrev: readerPrev,
          onNext: readerNext,
          onPage: readerPage,
          onZoomIn: () => readerZoom(1.2),
          onZoomOut: () => readerZoom(1 / 1.2),
          onZoomBy: readerZoom,
          onFit: readerFit,
          onMode: readerMode,
          onNewSession: (mode, opts) => readerNewSession(
            mode,
            opts !== undefined && opts.forceNew === true,
            opts !== undefined ? opts.tier : '',
          ),
          onVisible: readerVisible,
          historyBack: historyEdge.back,
          historyForward: historyEdge.forward,
          onHistoryBack: readerHistoryBack,
          onHistoryForward: readerHistoryForward,
          onError: readerError,
          onRetry: () => openReader({
            bookId: reader.bookId,
            code: reader.code,
            title: reader.title,
            fileName: reader.fileName,
            name: reader.name,
            bookTitle: reader.bookTitle,
          }, true),
          onExported: () => { void loadArtifacts(reader.bookId, reader.code, true) },
        })

      // 2026-12-14 (T-111): the 习题 picker paints over the reader area as the
      // reader's last child. It is fixed-positioned with the existing
      // `.md-env-backdrop` scrim, so entering the split (which replaces
      // `content`) never moves or drops an open panel.
      const picker = exercisePicker === null
        ? null
        : h(ExercisePicker, {
          key: `exercise-picker|${exercisePicker.bookId}|${exercisePicker.code}|${exercisePicker.address}`,
          bookId: exercisePicker.bookId,
          code: exercisePicker.code,
          address: exercisePicker.address,
          onClose: () => setExercisePicker(null),
          onSubmit: submitExercisePicker,
        })

      const scaffoldOpen = scaffoldTask !== null && scaffoldTask.hidden !== true
      const scaffoldPanel = !scaffoldOpen
        ? null
        : h(ScaffoldProcessDialog, {
          key: `scaffold-process|${scaffoldTask.taskId || 'starting'}`,
          task: scaffoldTask,
          onClose: () => setScaffoldTask(previous => previous === null ? previous : { ...previous, hidden: true }),
          onFeedback: sendScaffoldFeedback,
        })
      const scaffoldRunning = scaffoldTask !== null
        && (scaffoldTask.state === 'starting' || scaffoldTask.state === 'running' || scaffoldTask.feedbackState === 'running')
      const scaffoldReopen = scaffoldTask === null || scaffoldTask.hidden !== true
        ? null
        : h('button', {
          type: 'button',
          className: 'md-btn md-btn-small md-scaffold-reopen',
          title: format('scaffoldProcessTitle'),
          'aria-label': format('scaffoldProcessTitle'),
          style: { position: 'absolute', right: '16px', bottom: '16px', zIndex: 55 },
          onClick: () => setScaffoldTask(previous => previous === null ? previous : { ...previous, hidden: false }),
        }, scaffoldRunning
          ? `${format('scaffoldProcessTitle')} · ${format('scaffoldProcessPhaseGenerate')}`
          : format('scaffoldProcessTitle'))

      return h('div', { className: 'md-reader-area', ref: areaRef }, content, picker, scaffoldPanel, scaffoldReopen)
    }
