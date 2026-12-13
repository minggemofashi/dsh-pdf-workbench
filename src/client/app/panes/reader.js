/**
 * The reader panel: hands the reader state and verbs to `ReaderView`, or the
 * split workspace when this chapter's layout is `split`.
 * @module dsh-pdf-workbench/client/app/panes/reader
 */

import { ReaderView } from '../../features/reader/reader.js'
import { SplitWorkspace, bilingualActions, useTooNarrow } from '../../features/workspace/split.js'
import { LAYOUT_SINGLE, LAYOUT_SPLIT, chapterLayout, chapterOpenActions, chatOpenActions, dispatchWorkspace, getWorkspace, layoutKey, layoutTabOfDocument, notebookOpenActions, placeTabActions } from '../../features/workspace/layout.js'
import { ViewMenu, WorkspaceTabs, useChapterLayout } from '../../features/workspace/tabs.js'
import { queueChatAct } from '../../features/chat/act-queue.js'
import { NoteViewStage } from '../../features/notes/view.js'
import { ADDRESS_LOCATING, addressMissingText, addressPageOf, readCachedChapterSource, readChapterSource } from '../../features/reader/address.js'
import { bridgeFrameOfSource, readActMessage } from '../../features/workspace/address-bridge.js'
import { HTML_ACTION_EVENT } from '../../shared/events.js'
import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef } from '../../shared/react.js'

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
        mathMode,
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
      const readerNow = useRef(reader)
      readerNow.current = reader
      const chapterNow = useRef(chapter)
      chapterNow.current = chapter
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
      const openAtPage = useCallback(page => {
        const current = readerNow.current
        if (current === null || current === undefined) return
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        const live = chapterNow.current
        const targetPane = live.focus === 1 ? 1 : 0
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
          openAtPage(page)
        }
        const cached = readCachedChapterSource(clickedBook, clickedCode)
        if (cached !== null) {
          apply(cached)
          return
        }
        notify(ADDRESS_LOCATING)
        void readChapterSource(clickedBook, clickedCode).then(apply).catch(() => fail('source read failed'))
      }, [book, openAtPage, showNotice])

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
        queueChatAct(payload)
        if (typeof revealChatNow.current === 'function') revealChatNow.current()
        if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
        if (typeof CustomEvent !== 'function') return
        window.dispatchEvent(new CustomEvent(HTML_ACTION_EVENT, { detail: payload }))
      }, [])

      // The single column has no SplitPane to forward a page's act, so the
      // page hears its registered note frame itself. Only a `note` frame is
      // taken here: an `html` frame belongs to a split pane, which tags the act
      // with that pane's chapter and calls `dispatchHtmlAction` directly.
      // `readActMessage` without a window validates the source against the
      // bridge registry, so a message from an unregistered frame is ignored.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onMessage = event => {
          const act = readActMessage(event)
          if (act === null) return
          const frame = bridgeFrameOfSource(event.source)
          if (frame === null || frame.kind !== 'note') return
          dispatchHtmlAction({ ...act, kind: frame.kind, bookId: frame.bookId, code: frame.code })
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [dispatchHtmlAction])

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
          const tab = layoutTabOfDocument({ name: reader.name, variant: reader.variant })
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
       * The 100% entry to the chapter's chat (P3): the document the reader is
       * showing stays in the left pane, the chat opens in the right one and
       * takes the focus, and the chapter switches to the split. The actions
       * come from the store snapshot; this only hands them over. Boss
       * 2026-12-10 12:2x: this is the reader's single `开始聊天` entry, which
       * replaced the four New buttons.
       * @returns {void}
       */
      const openChat = () => {
        if (reader === null) return
        const key = layoutKey(reader.bookId, reader.code)
        const tab = layoutTabOfDocument({ name: reader.name, variant: reader.variant })
        for (const action of chatOpenActions(chapter, key, tab)) dispatchWorkspace(action)
      }

      /**
       * Make this chapter's chat the visible half (B7, 2026-12-13).
       *
       * The queued 给简单题 act needs a chat pane to land in, and that pane only
       * mounts while its tab is the lit tab of its half. So: a chapter that
       * already holds a chat tab lights that tab and its half (the split is the
       * layout that draws it, so the single column has to enter it too), and a
       * chapter without one goes through the existing `开始聊天` opening —
       * document in one half, chat in the other, focus on the chat. The live
       * chapter and document are the ones this render holds: the entry is
       * re-made and re-assigned on every render, and only the once-registered
       * listener reads it through the ref.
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
          // `activateTab` lights the tab and its half in one step; the layout
          // action is free when the chapter is already split.
          dispatchWorkspace({ type: 'activateTab', chapter: key, pane, index: found })
          dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SPLIT })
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
          key: `notebook|${bookId}|${code}`,
          bookId,
          code,
          fill: false,
          active: true,
          // N6b-3: the single column has no second pane, so the click goes to
          // the original PDF page through `openNoteAddress`; the split wires
          // the same resolver to its own panes.
          onOpenAddress: openNoteAddress,
        })
        : null

      const viewMenu = h(ViewMenu, { bookId, code, onPick: switchView })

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
      const content = showSplit
        ? h(SplitWorkspace, {
          bookId,
          code,
          title: reader.title,
          bookTitle: reader.bookTitle,
          // P3 W1: the 100% reader is still one chapter; the split's `＋` menu
          // offers the book's other chapters, so its list travels as a prop.
          chapters: book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : [],
          reader,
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
          onExit: exitSplit,
          onShelf: () => {
            closeReader()
            backToShelf()
          },
          onBack: closeReader,
        })
        : h(ReaderView, {
          reader,
          railSide,
          roughness,
          canTranslate,
          canExport,
          mathMode,
          tabStrip,
          viewMenu,
          // B1: the notebook stage takes the document's place while its tab is
          // lit; the reader keeps its own document behind it.
          notebook,
          // B2: the 100% bar's 生成本章笔记 uses the same opener, so the entry
          // opens/focuses the notebook beside the document instead of mounting
          // the N2c panel; the other half keeps the PDF being read.
          onOpenNotebook: () => openNotebook(chapter.focus === 1 ? 0 : 1),
          onBilingual: openBilingual,
          onStartChat: openChat,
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
          onBookmarks: openBookmarks,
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

      return h('div', { className: 'md-reader-area', ref: areaRef }, content)
    }
