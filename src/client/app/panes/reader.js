/**
 * The reader panel: hands the reader state and verbs to `ReaderView`, or the
 * split workspace when this chapter's layout is `split`.
 * @module dsh-pdf-workbench/client/app/panes/reader
 */

import { ReaderView } from '../../features/reader/reader.js'
import { SplitWorkspace, bilingualActions, useTooNarrow } from '../../features/workspace/split.js'
import { LAYOUT_SINGLE, LAYOUT_SPLIT, chatOpenActions, dispatchWorkspace, layoutKey, layoutTabOfDocument, placeTabActions } from '../../features/workspace/layout.js'
import { ViewMenu, WorkspaceTabs, useChapterLayout } from '../../features/workspace/tabs.js'
import { format } from '../../shared/locale.js'
import { h, useRef } from '../../shared/react.js'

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
        translateModel,
      } = paneProps

      const bookId = reader === null ? '' : reader.bookId
      const code = reader === null ? '' : reader.code
      // One hook for both layouts: the chapter record decides what renders, and
      // it is read even while the reader is closed so the strip can follow it.
      const chapter = useChapterLayout(bookId, code)
      // The reader area is measured, not assumed: the right preview can make it
      // narrower than the panel. Below 900px the split shows the single layout
      // (plan §1.2) without rewriting the stored record.
      const areaRef = useRef(null)
      const tooNarrow = useTooNarrow(areaRef)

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
          onBilingual: openBilingual,
          onStartChat: openChat,
          onEnvRequired: setEnvPrompt,
          onTranslateConfirm: setTranslateAsk,
          onGeneralSession: openGeneralSession,
          translateModel,
          doc: readerDoc.current,
          busy: creatingKey !== '',
          wholeBook: book !== null && book.whole === true,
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
