/**
 * The reader panel's page state: opening a document, the landing retries a page
 * turn needs, the visit's back/forward history, the page/mode/zoom setters, the
 * keyboard bindings and the close path. The page keeps the workbench position
 * and the catalog; this hook owns what the reader is showing.
 * @module dsh-pdf-workbench/client/features/reader/panel
 */

import {
  loadChapterBookmarks, loadSharedReadingPosition, saveChapterBookmarks, saveSharedReadingPosition,
} from './chapter-data.js'
import { clampChapterPage, readReaderPage, reportChapterPage, setChapterCount, setChapterPage } from './state.js'
import { READER_ACTIONS, readBookScale, writeBookScale } from './view-prefs.js'
import { readGlobalMode, writeGlobalMode } from '../settings/mode.js'
import { shortcutActionOf } from '../settings/shortcuts.js'
import { errorText } from '../../shared/api.js'
import { chapterPdfUrl } from '../../shared/chapter.js'
import { sharedDocuments } from '../../shared/documents.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { useCallback, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { readView, syncView, subscribeView } from '../../shared/viewer-bus.js'

    /**
     * Reader actions owned by whichever PDF surface is actually on screen.
     * The single ReaderView keeps the existing readerRef/readerStage path;
     * while the split workspace is visible, its focused SidePdfView takes
     * these four actions instead.
     */
    const SPLIT_PANE_SHORTCUT_ACTIONS = new Set(['prevPage', 'nextPage', 'scrollUp', 'scrollDown'])

    // Number of visible split workspaces claiming those actions. This is an
    // explicit mount contract from ReaderPaneBody, never a DOM/focus guess:
    // the workbench's single reader state stays loaded in memory while split
    // is on screen, and document.activeElement does not name the logical pane.
    const splitPaneShortcutOwners = { count: 0 }

    /**
     * Claim the page/scroll shortcuts for the visible split workspace. The
     * split's focused SidePdfView listens for them against its own page and
     * stage; the workbench listener must yield rather than move the hidden
     * single reader or swallow the press.
     * @param {boolean} active - whether ReaderPaneBody is actually showing split.
     * @returns {void}
     */
    export function useSplitPaneShortcutScope(active) {
      const claimed = active === true
      useEffect(() => {
        if (!claimed) return undefined
        splitPaneShortcutOwners.count += 1
        return () => {
          splitPaneShortcutOwners.count = Math.max(0, splitPaneShortcutOwners.count - 1)
        }
      }, [claimed])
    }

    /**
     * Whether the workbench listener must leave one action to the split pane.
     * @param {string} action - the shortcut action id.
     * @param {boolean} splitVisible - whether a split workspace owns the keys.
     * @returns {boolean} true when the split pane is the handler.
     */
    function splitPaneOwnsShortcut(action, splitVisible) {
      return splitVisible === true && SPLIT_PANE_SHORTCUT_ACTIONS.has(action)
    }

    /**
     * The reader panel's state and verbs.
     *
     * The page hands in its reader state, refs and setters; everything below
     * reads and writes those, so the identity rules are the ones the component
     * had: these callbacks rebuild exactly when the values they list change.
     * The reader's own page number still has one home: `features/reader/state`.
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.book - the open book row (`null` on the shelf).
     * @param {*} deps.chapterRefs - the chapter rows, by chapter code.
     * @param {*} deps.error - the page's error line.
     * @param {*} deps.library - the active library (for the chapter PDF).
     * @param {*} deps.pendingReaderFocus - the chapter to focus once the reader is mounted.
     * @param {*} deps.persist - writes the workbench position now.
     * @param {*} deps.phase - the page phase (`loading` | `ready`).
     * @param {*} deps.preview - the right column's preview state.
     * @param {*} deps.reader - the reader state: open document, page, mode, zoom, variant.
     * @param {*} deps.readerDoc - ref holding the loaded pdf.js document.
     * @param {*} deps.readerPane - ref for the reader pane element.
     * @param {*} deps.readerRef - ref mirroring `reader`.
     * @param {*} deps.readerStage - ref for the scrolling stage element.
     * @param {*} deps.save - the debounced workbench save.
     * @param {*} deps.setBookmarkItems - the chapter bookmark rows.
     * @param {*} deps.setBookmarkOpen - opens and closes the bookmark dialog.
     * @param {*} deps.setPicker - opens and closes the session picker.
     * @param {*} deps.setPreview - rewrites the preview state.
     * @param {*} deps.setReader - rewrites the reader state.
     * @param {*} deps.setRenaming - opens and closes the session rename box.
     * @param {*} deps.workRef - ref mirroring the workbench position.
     * @returns {object} the reader's verbs and values the page still reads:
     *   `closeReader`,
     *   `fitScale`,
     *   `historyEdge`,
     *   `openBookmarks`,
     *   `openReader`,
     *   `readerError`,
     *   `readerFit`,
     *   `readerHistoryBack`,
     *   `readerHistoryForward`,
     *   `readerMode`,
     *   `readerNext`,
     *   `readerPage`,
     *   `readerPrev`,
     *   `readerScale`,
     *   `readerVisible`,
     *   `readerZoom`,
     *   `saveBookmarks`.
     */
    export function useReaderPanel(deps) {
      const {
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
      } = deps

      // One-shot ownership token for the async shared-position lookup when a
      // chapter opens. Any explicit page move or newer open cancels it.
      const sharedRestoreRef = useRef(0)
      const openReader = useCallback((target, force) => {
        pendingReaderFocus.current = target.code
        setPreview(null)
        setPicker(null)
        setRenaming(null)
        const name = target.name ?? ''
        const wanted = Number(target.page)
        const explicitPage = Number.isFinite(wanted) && wanted > 0
        const restoreToken = ++sharedRestoreRef.current
        const page = Number.isFinite(wanted) && wanted > 0 ? Math.round(wanted) : readReaderPage(target.bookId, target.code)
        // The width belongs to the book and the reading mode to everyone: both
        // are remembered across reader closes and app restarts.
        const rememberedWidth = readBookScale(target.bookId)
        const rememberedMode = readGlobalMode()
        // The chapter PDF shares one page with its right-column preview. A
        // produced PDF is a document of its own, so it keeps its page locally.
        // Only a real difference is announced: re-opening the same document must
        // not scroll both views back to the top of the page.
        if (name === '' && Number(readView(target.bookId, target.code).page) !== page) {
          setChapterPage(target.bookId, target.code, 'reader', page, 'load')
        }
        setReader(previous => {
          const same = previous !== null && previous.bookId === target.bookId
            && previous.code === target.code && previous.name === name
            && previous.variant === (target.variant ?? '')
          const focus = typeof target.questionFocus === 'string' ? target.questionFocus : ''
          if (same && force !== true && previous.phase !== 'error') {
            const limit = previous.count > 0 ? previous.count : page
            const next = Math.max(1, Math.min(limit, page))
            if (next === previous.page) {
              return { ...previous, title: target.title, bookTitle: target.bookTitle ?? previous.bookTitle, questionFocus: focus }
            }
            return {
              ...previous,
              title: target.title,
              bookTitle: target.bookTitle ?? previous.bookTitle,
              page: next,
              questionFocus: focus,
              jump: (previous.jump ?? 0) + 1,
            }
          }
          return {
            bookId: target.bookId,
            code: target.code,
            title: target.title,
            bookTitle: target.bookTitle ?? '',
            fileName: target.fileName ?? '',
            name,
            variant: target.variant ?? '',
            page,
            count: 0,
            scale: rememberedWidth === null ? null : rememberedWidth.scale,
            mode: rememberedMode ?? (target.mode === 'continuous' ? 'continuous' : 'single'),
            jump: 0,
            questionFocus: focus,
            phase: 'loading',
            error: '',
            attempt: same ? previous.attempt + 1 : 0,
          }
        })
        if (name === '' && (target.variant ?? '') === '' && !explicitPage) {
          void loadSharedReadingPosition(target.bookId, target.code).then(shared => {
            if (shared === null || sharedRestoreRef.current !== restoreToken) return
            const shown = readerRef.current
            if (shown === null || shown.bookId !== target.bookId || shown.code !== target.code
              || shown.name !== '' || (shown.variant ?? '') !== '' || shown.page !== page) return
            const next = Number(shown.count) > 0 ? Math.min(Number(shown.count), shared.page) : shared.page
            if (next === shown.page) return
            setReader(previous => previous === null || previous.bookId !== target.bookId
              || previous.code !== target.code || previous.page === next
              ? previous
              : { ...previous, page: next, jump: (previous.jump ?? 0) + 1 })
            setChapterPage(target.bookId, target.code, 'reader', next, 'load')
          })
        }
      }, [])

      // Loading one document: the pdf.js build first, then its bytes from the
      // Host. The document is shared with the right column, so opening the
      // preview of the chapter being read reuses this parse instead of paying
      // for it a second time.
      useEffect(() => {
        if (reader === null) return undefined
        let cancelled = false
        let claim = null
        const load = async () => {
          try {
            const lib = await loadPdfjs()
            if (cancelled) return
            // The revision the other pane already adopted is part of the URL:
            // a rebuild and the preview then agree on which file they mean.
            const rev = Number(readView(reader.bookId, reader.code).docRev) || 0
            const url = chapterPdfUrl(reader.bookId, reader.code, {
              name: reader.name,
              variant: reader.variant === 'translated' ? 'translated' : '',
              rev,
              // A retry is a new attempt: it must not pick up the document it
              // just failed with.
              retry: reader.attempt,
            })
            claim = await sharedDocuments.claim(url, () => lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() }))
            if (cancelled) {
              claim.release()
              claim = null
              return
            }
            const doc = claim.doc
            readerDoc.current = doc
            // Only the source document owns the chapter's page count. A
            // translated file may have a different count; letting it publish one
            // would shrink the chapter's page (the render clamps instead).
            const sourceDoc = reader.name === '' && reader.variant !== 'translated'
            setReader(previous => previous === null ? null : {
              ...previous,
              page: sourceDoc ? Math.max(1, Math.min(doc.numPages || 1, previous.page || 1)) : previous.page,
              count: doc.numPages || 0,
              phase: 'ready',
              error: '',
            })
            if (sourceDoc) setChapterCount(reader.bookId, reader.code, doc.numPages || 0)
          } catch (error) {
            if (cancelled) return
            const name = error !== null && error !== undefined ? String(error.name) : ''
            if (name === 'AbortException' || name === 'RenderingCancelledException') return
            setReader(previous => previous === null ? null : { ...previous, phase: 'error', error: errorText(error) })
          }
        }
        void load()
        return () => {
          cancelled = true
          readerDoc.current = null
          if (claim !== null) {
            claim.release()
            claim = null
          }
        }
      }, [reader === null ? '' : `${reader.bookId}|${reader.code}|${reader.name}|${reader.variant}|${reader.attempt}`])

      /**
       * The scale that fits one page to the stage, clamped to sane zoom levels.
       * @param {number} baseWidth - the page's width at scale 1.
       * @returns {number} the scale to use.
       */
      const fitScale = useCallback(baseWidth => {
        const stage = readerStage.current
        const available = stage === null ? 0 : Math.max(0, stage.clientWidth - 48)
        const scale = available > 0 && baseWidth > 0 ? available / baseWidth : 1
        return Math.max(0.3, Math.min(3, Math.round(scale * 100) / 100))
      }, [])

      // The viewer paints pages itself; the workbench only records the scale a
      // fresh document settled on, so the toolbar shows the fit width as 100%.
      const readerScale = useCallback(scale => {
        setReader(previous => previous === null || previous.scale !== null ? previous : { ...previous, scale })
      }, [])

      // One batch of page-turn landing retries at a time. A new turn, a reader
      // or mode change, and the user's own scrolling all cancel the rest of the
      // batch, so a late retry can never pull the page back.
      const landTimers = useRef([])
      const landGeneration = useRef(0)
      const clearLanding = useCallback(() => {
        landGeneration.current += 1
        for (const timer of landTimers.current) window.clearTimeout(timer)
        landTimers.current = []
      }, [])

      // A single-page turn lands where the reader continues: a forward turn or
      // a page-number jump starts the new page at its top, while turning back
      // starts at its bottom when the page is taller than the stage (and at its
      // top when the page fits). Continuous mode and the bilingual columns move
      // through their own effects; the pager stops at the first/last page before
      // it reaches this. The new page paints asynchronously, so the landing is
      // settled again after its box has replaced the previous page's; a settle
      // whose batch was replaced does nothing.
      const landPage = useCallback((page, atBottom) => {
        clearLanding()
        const generation = landGeneration.current
        const settle = () => {
          if (generation !== landGeneration.current) return
          const shown = readerRef.current
          const stage = readerStage.current
          if (shown === null || stage === null) return
          if (shown.mode !== 'single' || shown.phase !== 'ready' || shown.page !== page) return
          const box = stage.querySelector('.md-reader-single-page')
          const height = box === null ? 0 : box.getBoundingClientRect().height
          stage.scrollTop = atBottom && height > stage.clientHeight ? stage.scrollHeight : 0
        }
        landTimers.current = [80, 240, 600, 1000].map(delay => window.setTimeout(settle, delay))
      }, [clearLanding])

      // The retries belong to one page turn of the document in the single view.
      // Leaving that document or that view drops them, and any gesture on the
      // page drops them too: once the reader starts scrolling, the rest of the
      // landing must not fight them.
      const landKey = reader === null
        ? ''
        : `${reader.bookId}|${reader.code}|${reader.name}|${reader.variant}|${reader.mode}`
      useEffect(() => {
        clearLanding()
        const shown = readerRef.current
        if (shown === null || shown.mode !== 'single') return undefined
        const stop = () => clearLanding()
        window.addEventListener('wheel', stop, { passive: true, capture: true })
        window.addEventListener('touchstart', stop, { passive: true, capture: true })
        window.addEventListener('pointerdown', stop, { capture: true })
        window.addEventListener('keydown', stop, { capture: true })
        return () => {
          window.removeEventListener('wheel', stop, { capture: true })
          window.removeEventListener('touchstart', stop, { capture: true })
          window.removeEventListener('pointerdown', stop, { capture: true })
          window.removeEventListener('keydown', stop, { capture: true })
          clearLanding()
        }
      }, [landKey, clearLanding])

      // Reading history for one visit. Only explicit page moves (the pager, the
      // page box, a question or session jump) are recorded; continuous scrolling
      // reports pages through `readerVisible` and must not fill the stack.
      // `pages[index]` is the page the reader is on right now.
      const historyRef = useRef({ pages: [], index: -1 })
      const [historyEdge, setHistoryEdge] = useState({ back: false, forward: false })
      const historyKey = reader === null
        ? ''
        : `${reader.bookId}|${reader.code}|${reader.name}|${reader.variant}`
      useEffect(() => {
        historyRef.current = { pages: [], index: -1 }
        setHistoryEdge({ back: false, forward: false })
      }, [historyKey])
      const historyPush = useCallback(page => {
        const state = historyRef.current
        if (state.pages[state.index] === page) return
        const pages = state.pages.slice(0, state.index + 1)
        pages.push(page)
        // A visit is not a browser tab: the last hundred jumps are plenty.
        if (pages.length > 100) pages.shift()
        historyRef.current = { pages, index: pages.length - 1 }
        setHistoryEdge({ back: historyRef.current.index > 0, forward: false })
      }, [])
      const historyGo = useCallback(delta => {
        const shown = readerRef.current
        const state = historyRef.current
        const index = state.index + delta
        if (shown === null || index < 0 || index >= state.pages.length) return
        historyRef.current = { pages: state.pages, index }
        setHistoryEdge({ back: index > 0, forward: index < state.pages.length - 1 })
        const limit = shown.count > 0 ? shown.count : 1
        const next = Math.max(1, Math.min(limit, state.pages[index]))
        if (next === shown.page) return
        landPage(next, false)
        setReader(previous => previous === null || previous.page === next
          ? previous
          : { ...previous, page: next, jump: (previous.jump ?? 0) + 1 })
      }, [landPage])

      // Every page move of a chapter PDF goes through the chapter's shared
      // page, so the preview, the page box, the annotation keys and the undo
      // keys can never be on different pages. A produced PDF is not a chapter,
      // so it keeps its page to itself. `atBottom` marks the one turn that
      // lands at the new page's bottom.
      const readerPage = useCallback((page, atBottom = false) => {
        sharedRestoreRef.current += 1
        const shown = readerRef.current
        if (shown === null) return
        const limit = shown.count > 0 ? shown.count : 1
        const wanted = Math.max(1, Math.min(limit, Math.round(page)))
        if (wanted !== shown.page) {
          // Back needs both ends of the move: the page left and the page reached.
          historyPush(shown.page)
          historyPush(wanted)
          landPage(wanted, atBottom)
        }
        if (shown.name === '') {
          setChapterPage(shown.bookId, shown.code, 'reader', page, 'navigate')
          if ((shown.variant ?? '') !== 'translated') void saveSharedReadingPosition(shown.bookId, shown.code, wanted)
          return
        }
        setReader(previous => {
          if (previous === null) return null
          const limit = previous.count > 0 ? previous.count : 1
          const next = Math.max(1, Math.min(limit, Math.round(page)))
          if (next === previous.page) return previous
          return { ...previous, page: next, jump: (previous.jump ?? 0) + 1 }
        })
      }, [landPage, historyPush])

      const readerHistoryBack = useCallback(() => historyGo(-1), [historyGo])
      const readerHistoryForward = useCallback(() => historyGo(1), [historyGo])

      const readerPrev = useCallback(() => {
        const shown = readerRef.current
        if (shown === null || shown.page <= 1) return
        readerPage(shown.page - 1, true)
      }, [readerPage])

      const readerNext = useCallback(() => {
        const shown = readerRef.current
        if (shown === null) return
        const limit = shown.count > 0 ? shown.count : shown.page
        if (shown.page >= limit) return
        readerPage(shown.page + 1)
      }, [readerPage])

      /** A page scrolled into view in continuous mode: a report, never a jump. */
      const readerVisible = useCallback(page => {
        sharedRestoreRef.current += 1
        const shown = readerRef.current
        if (shown === null) return
        if (shown.name === '') {
          const accepted = reportChapterPage(shown.bookId, shown.code, 'reader', page)
          if (accepted && (shown.variant ?? '') !== 'translated') {
            const limit = shown.count > 0 ? shown.count : Math.round(Number(page) || 1)
            const saved = Math.max(1, Math.min(limit, Math.round(Number(page) || 1)))
            void saveSharedReadingPosition(shown.bookId, shown.code, saved)
          }
          return
        }
        setReader(previous => (previous === null || previous.page === page ? previous : { ...previous, page }))
      }, [])

      /**
       * A focused split pane's own PDF reported an accepted page. Bring that
       * page into the workbench reader (the one persisted with `/state`), and
       * for the original chapter keep the chapter view and shared reading
       * position in step. The translated pane owns a separate document's page:
       * it must not overwrite the original chapter's shared position.
       * @param {string} bookId - the reported chapter's book.
       * @param {string} code - the reported chapter code.
       * @param {'reader'|'translated'} kind - the focused pane's document kind.
       * @param {number} page - the accepted page.
       * @returns {void}
       */
      const readerSplitPage = useCallback((bookId, code, kind, page) => {
        sharedRestoreRef.current += 1
        const shown = readerRef.current
        if (shown === null || shown.bookId !== bookId || shown.code !== code || shown.name !== '') return
        const next = clampChapterPage(page, Number(shown.count) || 0)
        if (kind === 'reader') {
          setChapterPage(bookId, code, 'reader', next, 'navigate')
          void saveSharedReadingPosition(bookId, code, next)
        }
        const variant = kind === 'translated' ? 'translated' : ''
        setReader(previous => {
          if (previous === null || previous.bookId !== bookId || previous.code !== code) return previous
          if (previous.page === next && (previous.variant ?? '') === variant) return previous
          return { ...previous, page: next, variant }
        })
      }, [])

      const readerMode = useCallback(mode => {
        // Two modes only: single and continuous are two views of the same notes.
        const next = mode === 'continuous' ? 'continuous' : 'single'
        writeGlobalMode(next)
        setReader(previous => previous === null
          ? null
          : { ...previous, mode: next, jump: (previous.jump ?? 0) + 1 })
      }, [])

      /** A continuous page failed to paint: surface it like a document error. */
      const readerError = useCallback(error => {
        setReader(previous => previous === null ? null : { ...previous, phase: 'error', error: errorText(error) })
      }, [])

      const readerZoom = useCallback(factor => {
        setReader(previous => {
          if (previous === null) return null
          const current = previous.scale ?? 1
          const scale = Math.max(0.3, Math.min(4, Math.round(current * factor * 100) / 100))
          writeBookScale(previous.bookId, scale)
          return { ...previous, scale }
        })
      }, [])

      const readerFit = useCallback(() => {
        setReader(previous => {
          if (previous === null) return null
          // "Fit" is a width choice of its own: remember it as fit, not as the
          // number a particular window size produced.
          writeBookScale(previous.bookId, null)
          return { ...previous, scale: null }
        })
      }, [])

      const closeReader = useCallback(() => {
        sharedRestoreRef.current += 1
        setReader(null)
      }, [])

      // Whether the open book reads at "fit the width". The stored preference is
      // the truth here: `reader.scale` records the number a fit produced, not the
      // choice, so only this flag lets the viewer re-fit when the stage changes
      // width (the blank sheet beside the PDF, the rail, the window) without
      // touching a zoom the reader picked by hand.
      const readerFitMode = useMemo(() => {
        if (reader === null) return false
        const stored = readBookScale(reader.bookId)
        return stored === null || stored.scale === null
      }, [reader === null ? '' : reader.bookId, reader === null ? null : reader.scale])

      // Bookmarks belong to the chapter and live in the library sidecar; the
      // dialog loads them when it opens and saves the whole list on each edit.
      const openBookmarks = useCallback(async () => {
        const shown = readerRef.current
        if (shown === null) return
        setBookmarkOpen(true)
        try {
          setBookmarkItems(await loadChapterBookmarks(shown.bookId, shown.code))
        } catch {
          setBookmarkItems([])
        }
      }, [])
      const saveBookmarks = useCallback(async list => {
        const shown = readerRef.current
        if (shown === null) return list
        return await saveChapterBookmarks(shown.bookId, shown.code, list)
      }, [])

      // The right column follows this reader's zoom, mode and variant. The page
      // does not travel this way: it goes through setChapterPage /
      // reportChapterPage, which remember why it moved.
      const readerViewKey = reader === null
        ? ''
        : `${reader.bookId}|${reader.code}|${reader.scale}|${reader.mode}|${reader.variant}`
      useEffect(() => {
        const shown = readerRef.current
        if (shown === null) return
        syncView(shown.bookId, shown.code, {
          scale: shown.scale,
          mode: shown.mode,
          variant: shown.variant,
        }, 'reader')
      }, [readerViewKey])

      // The preview's page and reading mode come back here; its zoom never does.
      // A page this reader moved to is already on screen; one the preview moved
      // to carries a jump, so the reader scrolls there before anything is drawn
      // on the wrong page.
      const readerLinkKey = reader === null ? '' : `${reader.bookId}|${reader.code}`
      useEffect(() => {
        const shown = readerRef.current
        if (shown === null) return undefined
        return subscribeView(shown.bookId, shown.code, state => {
          if (typeof state.page === 'number') {
            const jumpTo = state.cause === 'navigate' || state.cause === 'load' || state.origin !== 'reader'
            setReader(previous => {
              if (previous === null) return null
              const wanted = Math.max(1, Math.round(state.page))
              const next = previous.count > 0 ? Math.min(previous.count, wanted) : wanted
              if (next === previous.page && !jumpTo) return previous
              return { ...previous, page: next, jump: jumpTo ? (previous.jump ?? 0) + 1 : (previous.jump ?? 0) }
            })
          }
          if (state.mode === 'single' || state.mode === 'continuous') {
            setReader(previous => (previous === null || previous.mode === state.mode
              ? previous
              : { ...previous, mode: state.mode, jump: (previous.jump ?? 0) + 1 }))
          }
        })
      }, [readerLinkKey])

      // Reader keyboard: every binding comes from the user's shortcut table
      // (Settings → 快捷键), whose defaults are the keys this reader has always
      // used. A text field keeps its own keys, except for the close gesture.
      useEffect(() => {
        if (reader === null) return undefined
        const stage = readerStage
        const onKeyDown = event => {
          const target = event.target
          // The in-place note editor owns Escape (cancel) and every other key
          // it types, in the reader and in the right column alike. This
          // listener runs in the capture phase on window, so it would otherwise
          // close the reader out from under an open note.
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-note-editor') !== null) return
          const action = shortcutActionOf(event)
          if (action === '') return
          // The session menu closes itself on Escape; let that press reach it
          // instead of closing the reader underneath and losing the menu too.
          if (action === 'closeReader' && document.querySelector('.md-session-menu') !== null) return
          // Same rule for the tool popover: it sits inside the reader, so one
          // Escape puts the popover away and leaves the reader open. The reader's
          // own listener closes it — this only keeps the press from also landing
          // here first (both listen on window, and this one was registered first).
          const tools = document.querySelector('.md-reader-subbar')
          if (action === 'closeReader' && tools !== null && tools.getClientRects().length > 0) return
          // And for the view menu: Escape there means "close the menu", not
          // "leave the reader". The menu listens on document, which fires after
          // this window listener, so the press has to be left alone here.
          const viewMenu = document.querySelector('.md-view-menu')
          if (action === 'closeReader' && viewMenu !== null && viewMenu.getClientRects().length > 0) return
          const typing = target !== null && target !== undefined
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)
          if (typing && action !== 'closeReader') return
          // Tool and page-box keys belong to the reader, which owns their state;
          // leaving them alone here lets that listener run unswallowed.
          if (READER_ACTIONS.has(action)) return
          // A visible split workspace owns the page/scroll keys. Its focused
          // SidePdfView applies them to its own page and stage, so neither
          // preventDefault nor the single reader's state belongs to this path.
          if (splitPaneOwnsShortcut(action, splitPaneShortcutOwners.count > 0)) return
          event.preventDefault()
          if (action === 'closeReader') event.stopPropagation()
          if (action === 'closeReader') closeReader()
          else if (action === 'firstPage') readerPage(1)
          else if (action === 'lastPage') {
            const shown = readerRef.current
            if (shown !== null && shown.count > 0) readerPage(shown.count)
          } else if (action === 'prevPage' || action === 'nextPage') {
            // Page keys turn pages only in single mode. Continuous mode reads
            // by scrolling, so a page jump would lose the reader's place; the
            // arrow keys move the column sideways instead and every other key
            // bound to a page action stays inert there.
            if (reader.mode === 'continuous') {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                const node = stage === undefined ? null : stage.current
                if (node !== null) node.scrollBy({ left: action === 'nextPage' ? 96 : -96, behavior: 'auto' })
              }
            } else if (action === 'prevPage') readerPrev()
            else readerNext()
          } else if (action === 'scrollUp' || action === 'scrollDown') {
            const node = stage === undefined ? null : stage.current
            // Smooth scrolling: the 96px step used to land in one frame, which
            // read as a hard jump on a tall page.
            if (node !== null) node.scrollBy({ top: action === 'scrollDown' ? 96 : -96, behavior: 'smooth' })
          } else if (action === 'zoomIn') readerZoom(1.2)
          else if (action === 'zoomOut') readerZoom(1 / 1.2)
          else if (action === 'fitWidth') readerFit()
          else if (action === 'toggleMode') readerMode(reader.mode === 'single' ? 'continuous' : 'single')
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [closeReader, reader, readerFit, readerMode, readerNext, readerPage, readerPrev, readerZoom])

      // Opening the reader moves focus into it; closing returns it to the chapter.
      useEffect(() => {
        if (reader !== null) {
          if (readerPane.current !== null) readerPane.current.focus({ preventScroll: true })
          return
        }
        const code = pendingReaderFocus.current
        pendingReaderFocus.current = ''
        if (code === '') return
        const row = chapterRefs.current.get(code)
        if (row !== undefined) row.focus()
      }, [reader === null ? '' : `${reader.bookId}|${reader.code}|${reader.name}`])

      // Persist the reading position (open document, page, mode, zoom) with the
      // workbench position; `persist` reads the live reader at flush time.
      useEffect(() => {
        const current = workRef.current
        if (current === null) return
        save(current)
      }, [save, reader])

      return {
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
      }
    }

export {
  SPLIT_PANE_SHORTCUT_ACTIONS,
  splitPaneOwnsShortcut,
}
