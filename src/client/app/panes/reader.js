/**
 * The reader panel: hands the reader state and verbs to `ReaderView`.
 * @module dsh-pdf-workbench/client/app/panes/reader
 */

import React from 'react'
import { ReaderView } from '../../features/reader/reader.js'
import { ViewMenu, WorkspaceTabs } from '../../features/workspace/tabs.js'
import { format } from '../../shared/locale.js'
import { h } from '../../shared/react.js'

    /**
     * Render the reader half of the page (nothing while the shelf is showing).
     *
     * @param {object} paneProps - the page's state, setters and verbs.
     * @returns {import('react').ReactElement|null} the reader node.
     */
    export function ReaderPane(paneProps) {
      const {
        backToShelf,
        blankPane,
        book,
        busy,
        canExport,
        canTranslate,
        closeBlankPane,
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

      // The workspace strip (1.2): one tab per open document of this chapter
      // under the reader's top bar, and the `视图` switch beside the tools. Both
      // only exist while a document is open; the split layout itself is 1.3.
      const tabStrip = reader === null
        ? null
        : h(WorkspaceTabs, {
          bookId: reader.bookId,
          code: reader.code,
          title: reader.title,
          bookTitle: reader.bookTitle,
          name: reader.name,
          variant: reader.variant,
          page: reader.page,
          onOpen: openReader,
          onCloseReader: closeReader,
        })

      return h(React.Fragment, null,
        reader === null
          ? null
          : h(ReaderView, {
            reader,
            railSide,
            roughness,
            canTranslate,
            canExport,
            mathMode,
            blankPane,
            tabStrip,
            viewMenu: h(ViewMenu),
            onCloseBlank: closeBlankPane,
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
          }),
      )
    }
