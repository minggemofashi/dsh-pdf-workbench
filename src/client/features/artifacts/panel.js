/**
 * Produced files and the preview next to the reader: rendering a Markdown file
 * to PDF, opening an artifact (text to the preview, PDF to the reader), moving
 * one to the trash, deleting a book, starting a conversation about an artifact,
 * and retrying the preview load when it failed.
 * @module dsh-pdf-workbench/client/features/artifacts/panel
 */

import { clearStoredWorkspace, readStoredWorkspace } from '../sessions/index.js'
import { dropBooks } from '../shelf/actions.js'
import { setCoverLibrary } from '../shelf/cover.js'
import { readStoredPage, restoredReaderPage, restoredReaderVariant } from '../reader/state.js'
import { readBookScale } from '../reader/view-prefs.js'
import { readGlobalMode } from '../settings/mode.js'
import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { clientContext } from '../../shared/plugin-context.js'
import { useCallback, useEffect } from '../../shared/react.js'
import { trace } from '../../shared/trace.js'
import { LAYOUT_SINGLE, chapterLayout, closeDocumentTabActions, dispatchWorkspace, documentOpenActions, emptyPaneActions, getWorkspace, layoutKey, readerBesideActions } from '../workspace/layout.js'

    /**
     * Which view a bootstrap response opens.
     *
     * A library with no books is **not** a dead end: the shelf has its own empty
     * state (and the import button), so only a *missing* library falls back to
     * the library list. That distinction used to be lost here — `books.length ===
     * 0` forced `'libraries'`, which made a freshly added empty library
     * impossible to open.
     *
     * @param {{ forced?: string, hasLibrary?: boolean, known?: boolean, stored?: string, work?: object | null }} input
     *   `forced` is the view a switch asked for, `stored` the last saved view,
     *   `work` the view in memory (`null` on the first load), `known` whether the
     *   stored book still exists, `hasLibrary` whether an active library is set.
     * @returns {string} `'shelf'`, `'book'` or `'libraries'`.
     */
    export function viewAfterBootstrap(input) {
      const { forced = '', hasLibrary = false, known = false, stored = '', work = null } = input
      if (!hasLibrary) return 'libraries'
      if (forced === 'shelf' || forced === 'libraries') return forced
      if (work !== null && work !== undefined) return work.view === 'book' && !known ? 'shelf' : work.view
      if (stored === 'book' && known) return 'book'
      if (stored === 'libraries') return 'libraries'
      return 'shelf'
    }

    /**
     * The artifact verbs and the preview retry.
     *
     * The page owns the preview state, the artifact lists and the busy flags;
     * these verbs write them through the setters handed in.
     *
     * @param {object} deps - the page's handles.
     * @returns {object} the nine verbs the page still calls.
     */
    export function useArtifactPanel(deps) {
      const {
        artifactsGen,
        artifactsRef,
        artifactsToken,
        book,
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
      } = deps

      /**
       * Open one produced file. Text opens the page's preview; a PDF opens the
       * reader; other binaries get the preview's note.
       * @param {object} chapter - the chapter the file belongs to.
       * @param {object} item - `{ name, kind, size, mtime }`.
       * @returns {void}
       */
      /** Right-click a .md artifact: render it to PDF next to the md. */
      const renderArtifact = useCallback(async (item, code) => {
        if (work === null || work.bookId === null) return
        if (!window.confirm(format('renderConfirm', { name: item.name }))) return
        showNotice(format('renderWorking'))
        try {
          await request('POST', 'render', { book: work.bookId, code, name: item.name })
          showNotice(format('renderDone', { name: item.name.replace(/\.md$/i, '.pdf') }))
          await reloadArtifacts(code)
        } catch (error) {
          showNotice(error !== null && error !== undefined && typeof error.message === 'string' && error.message !== ''
            ? error.message.slice(0, 240)
            : format('renderFailed'))
        }
      }, [reloadArtifacts, showNotice, work])

      /** Right-click a PDF artifact: move it to the library recycle bin. */
      const trashArtifact = useCallback(async (item, code) => {
        if (work === null || work.bookId === null) return
        if (!window.confirm(format('trashFileConfirm', { name: item.name }))) return
        try {
          await request('POST', 'trash-artifact', { book: work.bookId, code, name: item.name })
          // P2 2.3: a deleted product must not leave a split tab pointing at a
          // file that is gone; close it wherever it sits.
          const key = layoutKey(work.bookId, code)
          for (const action of closeDocumentTabActions(chapterLayout(getWorkspace(), key), key, item.name)) {
            dispatchWorkspace(action)
          }
          // 2026-12-13: the pane the deleted product lived in must not stay on
          // the bare `＋` hint; it falls back to the chapter PDF.
          const after = chapterLayout(getWorkspace(), key)
          for (let pane = 0; pane < after.panes.length; pane += 1) {
            for (const action of emptyPaneActions(chapterLayout(getWorkspace(), key), key, pane)) dispatchWorkspace(action)
          }
          showNotice(format('trashDone'))
          await reloadArtifacts(code)
        } catch (error) {
          showNotice(error !== undefined && error !== null && typeof error.message === 'string' ? error.message.slice(0, 200) : format('trashFailed'))
        }
      }, [reloadArtifacts, showNotice, work])

      /**
       * Show one produced file in the OS file manager. The row only names the
       * file; the Host rebuilds the path from the catalog, so a stale list
       * cannot reveal something outside the chapter's own folder.
       * @param {object} item - `{ name }`.
       * @param {string} code - chapter code.
       * @returns {Promise<void>} nothing.
       */
      const revealArtifact = useCallback(async (item, code) => {
        if (work === null || work.bookId === null) return
        try {
          await request('POST', 'artifact/reveal', { book: work.bookId, code, name: item.name })
        } catch (error) {
          showNotice(error !== undefined && error !== null && typeof error.message === 'string' && error.message !== ''
            ? error.message.slice(0, 200)
            : format('revealFailed'))
        }
      }, [showNotice, work])

      /**
       * Build a printable HTML page for one Markdown product and show it. The
       * Host does the conversion; no TeX is involved and no PDF is written.
       * @param {object} item - `{ name, kind }`.
       * @param {string} code - chapter code.
       * @returns {void}
       */
      const printArtifact = useCallback((item, code) => {
        if (work === null || work.bookId === null || item === null || item === undefined) return
        if (!/\.md$/i.test(String(item.name ?? ''))) return
        const bookId = work.bookId
        const name = String(item.name)
        setPrintPage({ name, html: '', busy: true, error: '' })
        void request('POST', 'print-page', { book: bookId, code, name })
          .then(payload => {
            setPrintPage(current => (current === null || current.name !== name
              ? current
              : { ...current, html: typeof payload.html === 'string' ? payload.html : '', busy: false, error: '' }))
          })
          .catch(reason => {
            setPrintPage(current => (current === null || current.name !== name
              ? current
              : { ...current, html: '', busy: false, error: errorText(reason) }))
          })
      }, [work])

      /** Right-click a hidden book: move its chapter PDFs to the recycle bin. */
      const trashBook = useCallback(async bookId => {
        if (!window.confirm(format('trashBookConfirm', { id: bookId }))) return
        try {
          await request('POST', 'trash-book', { book: bookId })
          saveShelfGroups(dropBooks(shelfGroups, [bookId]).groups)
          showNotice(format('trashDone'))
          setGroup(null)
          setReloadKey(key => key + 1)
        } catch (error) {
          showNotice(error !== undefined && error !== null && typeof error.message === 'string' ? error.message.slice(0, 200) : format('trashFailed'))
        }
      }, [shelfGroups, showNotice])

      /** Button in the hidden shelf: trash every selected book, keep recoverable. */
      const trashSelected = useCallback(async () => {
        if (selected.size === 0) return
        if (!window.confirm(format('trashSelectedConfirm', { n: selected.size }))) return
        const ids = new Set(selected)
        const trashed = new Set()
        for (const id of selected) {
          try {
            await request('POST', 'trash-book', { book: id })
            trashed.add(id)
          } catch {
            // failed ones stay hidden instead of popping back into the library
          }
        }
        if (trashed.size === 0) {
          showNotice(format('trashFailed'))
          return
        }
        saveShelfGroups(dropBooks(shelfGroups, [...trashed]).groups)
        showNotice(format('trashDone'))
        setSelected(new Set())
        setGroup('hidden')
        setWork(previous => previous === null ? previous : { ...previous, view: 'shelf', bookId: null, activeChapter: null })
        setReloadKey(key => key + 1)
      }, [selected, shelfGroups, showNotice])

      const chapterSessionId = (bookId, code) => {
        const groups = sessionIndex.byChapter.get(`${bookId}|${code}`)
        if (groups === undefined || groups === null) return ''
        for (const list of [groups.qa, groups.extract, groups.exercise, groups.general]) {
          if (Array.isArray(list) && list.length > 0 && typeof list[0].id === 'string') return list[0].id
        }
        return ''
      }

      const openArtifact = useCallback((chapter, item) => {
        if (book === null) return
        if (item.kind === 'pdf') {
          // P2 2.3: a produced PDF opens beside the chapter, not in the 100%
          // reader. The focused pane receives it; a chapter still in the single
          // layout opens its right pane, and the chapter file stays put.
          const key = layoutKey(book.id, chapter.code)
          const tab = { kind: 'note', name: item.name }
          const live = chapterLayout(getWorkspace(), key)
          // 2026-12-13: the other half keeps (or gets) the page being read, so
          // the product opens beside it instead of leaving a blank pane.
          for (const action of readerBesideActions(live, key)) dispatchWorkspace(action)
          for (const action of documentOpenActions(live, key, tab)) dispatchWorkspace(action)
          openReader({
            bookId: book.id,
            code: chapter.code,
            title: chapter.title,
            fileName: typeof chapter.file === 'string' ? chapter.file : '',
            name: '',
            bookTitle: book.title,
          })
          return
        }
        // S2b (2026-12-16): a produced HTML is the screen product and now has
        // a place in the 100% column too. Opening it from the chapter page or
        // the artifact list lights its html tab and enters the single layout
        // directly; the same tab strip still switches back to the PDF. It
        // never reaches the text preview below.
        if (item.kind === 'html') {
          const key = layoutKey(book.id, chapter.code)
          const tab = { kind: 'html', name: item.name }
          const live = chapterLayout(getWorkspace(), key)
          // `openTab` lights the tab wherever it already lives (one copy per
          // content) or appends it to the focused pane; the explicit layout
          // makes that same pane the 100% column's page.
          dispatchWorkspace({ type: 'openTab', chapter: key, pane: live.focus === 1 ? 1 : 0, tab })
          dispatchWorkspace({ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
          openReader({
            bookId: book.id,
            code: chapter.code,
            title: chapter.title,
            fileName: typeof chapter.file === 'string' ? chapter.file : '',
            name: '',
            bookTitle: book.title,
          })
          return
        }
        // Word documents go to DSH's own document preview: the preview tab
        // speaks dsh-resource session addresses, and the chapter's existing
        // conversation gives us a session that can resolve the artifact path.
        if (item.kind === 'office') {
          const sessionId = chapterSessionId(book.id, chapter.code)
          if (sessionId === '') {
            showNotice(format('officeArtifactHint'))
            return
          }
          showNotice(format('officeOpening'))
          const query = new URLSearchParams({ book: book.id, code: chapter.code, name: item.name })
          void request('GET', `artifact-ref?${query.toString()}`).then(payload => {
            const rel = payload !== null && payload !== undefined && typeof payload.rel === 'string' ? payload.rel : ''
            const sidebar = clientContext === null ? null : clientContext.get('sidebarRight')
            if (rel === '' || sidebar === null || sidebar === undefined || typeof sidebar.openResource !== 'function') {
              showNotice(format('officeOpenFailed'))
              return
            }
            const path = rel.split('/').map(segment => encodeURIComponent(segment)).join('/')
            try {
              sidebar.openResource(`dsh-resource://file/session/${encodeURIComponent(sessionId)}/${path}`, { destination: 'sidebar' })
            } catch {
              showNotice(format('officeOpenFailed'))
            }
          }).catch(() => showNotice(format('officeOpenFailed')))
          return
        }
        const token = previewToken.current + 1
        previewToken.current = token
        const base = {
          bookId: book.id,
          code: chapter.code,
          chapterTitle: chapter.title,
          name: item.name,
          kind: item.kind,
          size: item.size,
          mtime: item.mtime,
          truncated: false,
          encoding: 'utf-8',
          error: '',
          errorCode: '',
        }
        if (item.kind !== 'text') {
          setPreview({ ...base, phase: 'unsupported', text: '' })
          return
        }
        setPreview({ ...base, phase: 'loading', text: '' })
        const query = `artifact?book=${encodeURIComponent(book.id)}&code=${encodeURIComponent(chapter.code)}&name=${encodeURIComponent(item.name)}`
        request('GET', query).then(data => {
          if (previewToken.current !== token) return
          setPreview(previous => previous === null ? null : {
            ...previous,
            kind: typeof data.kind === 'string' ? data.kind : previous.kind,
            phase: 'ready',
            text: typeof data.text === 'string' ? data.text : '',
            size: typeof data.size === 'number' ? data.size : previous.size,
            mtime: typeof data.mtime === 'number' ? data.mtime : previous.mtime,
            truncated: data.truncated === true,
            encoding: typeof data.encoding === 'string' ? data.encoding : 'utf-8',
            error: '',
            errorCode: '',
          })
        }).catch(reason => {
          if (previewToken.current !== token) return
          setPreview(previous => previous === null ? null : {
            ...previous,
            phase: 'error',
            error: errorText(reason),
            errorCode: typeof reason?.code === 'string' ? reason.code : '',
          })
        })
      }, [book, openReader, showNotice])

      const retryPreview = useCallback(() => {
        const current = previewRef.current
        if (current === null) return
        openArtifact({ code: current.code, title: current.chapterTitle }, {
          name: current.name,
          kind: current.kind,
          size: current.size,
          mtime: current.mtime,
        })
      }, [openArtifact])

      // Escape is the drawer's second way out; the row underneath keeps focus.
      // Capture phase, so a host shortcut cannot take the key first.
      useEffect(() => {
        if (preview === null) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          closePreview()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [closePreview, preview])

      // The import dialog is modal; Escape closes it wherever focus is.
      useEffect(() => {
        if (picker === null) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setPicker(null)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [picker])

      // The outline dialog is modal too.
      useEffect(() => {
        if (digest === null) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setDigest(null)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [digest])

      // The shelf-name dialog is modal too.
      useEffect(() => {
        if (shelfName === null) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setShelfName(null)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [shelfName])


      // Opening a preview moves focus into the scrollable text so PageDown and
      // arrow keys work; closing puts it back on the row that opened it.
      useEffect(() => {
        if (preview === null) {
          const key = pendingFileFocus.current
          pendingFileFocus.current = ''
          const node = key === '' ? undefined : fileRefs.current.get(key)
          if (node !== undefined) node.focus()
          return
        }
        if (previewBody.current !== null) previewBody.current.focus({ preventScroll: true })
        else if (previewPane.current !== null) previewPane.current.focus({ preventScroll: true })
      }, [preview === null ? '' : `${preview.code}|${preview.name}`, preview === null ? '' : preview.phase])

      // Every expanded chapter of the open book is listed, so its row can say
      // how many files it has without being opened first; one scan of the book's
      // directories covers the collapsed rows.
      useEffect(() => {
        if (work === null || work.view !== 'book' || work.bookId === null) return
        const bookId = work.bookId
        const codes = Array.isArray(work.expandedByBook[bookId]) ? work.expandedByBook[bookId] : []
        for (const code of codes) loadArtifacts(bookId, code)
        if (countsRef.current[bookId] === undefined && !countsState.current.tried.has(bookId)) {
          loadCounts(bookId, artifactsGen.current)
        }
      }, [loadArtifacts, loadCounts, work])


      // Load the catalog and the stored position; `reloadKey` re-runs it.
      useEffect(() => {
        let alive = true
        // A reload after a library switch must not flash the loading state, and a
        // stale response from an earlier switch must not win the race.
        setPhase(previous => previous === 'ready' ? previous : 'loading')
        setError('')
        const sequence = bootstrapSeq.current + 1
        bootstrapSeq.current = sequence
        const forcedView = pendingView.current
        pendingView.current = ''
        request('GET', 'bootstrap').then(data => {
          if (!alive || sequence !== bootstrapSeq.current) return
          const books = Array.isArray(data.books) ? data.books : []
          const stored = data.state !== null && typeof data.state === 'object' ? data.state : {}
          const expandedByBook = {}
          const rawMap = stored.expandedByBook !== null && typeof stored.expandedByBook === 'object' ? stored.expandedByBook : {}
          for (const [id, codes] of Object.entries(rawMap)) {
            if (Array.isArray(codes)) expandedByBook[id] = codes.filter(code => typeof code === 'string')
          }
          const lastReadByBook = {}
          const rawReads = stored.lastReadByBook !== null && stored.lastReadByBook !== undefined
            && typeof stored.lastReadByBook === 'object' ? stored.lastReadByBook : {}
          for (const [id, code] of Object.entries(rawReads)) {
            if (typeof id === 'string' && id !== '' && typeof code === 'string' && /^[\w-]{1,16}$/u.test(code)) {
              lastReadByBook[id] = code
            }
          }
          const known = typeof stored.bookId === 'string' && books.some(book => book.id === stored.bookId)
          const libraryId = data.library !== null && typeof data.library === 'object' && typeof data.library.id === 'string' ? data.library.id : ''
          const storedWorkspace = readStoredWorkspace(libraryId)
          const storedWorkspaceEntry = storedWorkspace !== null && Array.isArray(data.workspaces)
            ? data.workspaces.find(item => item !== null && typeof item === 'object' && item.id === storedWorkspace.workspaceId)
            : null
          if (storedWorkspace !== null && storedWorkspaceEntry === undefined) clearStoredWorkspace(libraryId)
          const effectiveTarget = storedWorkspace !== null && storedWorkspaceEntry !== null && storedWorkspaceEntry !== undefined
            ? { workspaceId: storedWorkspaceEntry.id, cwd: typeof storedWorkspaceEntry.path === 'string' ? storedWorkspaceEntry.path : storedWorkspace.cwd }
            : data.target !== null && typeof data.target === 'object'
              ? {
                workspaceId: typeof data.target.workspaceId === 'string' && data.target.workspaceId !== '' ? data.target.workspaceId : null,
                cwd: typeof data.target.cwd === 'string' ? data.target.cwd : '',
              }
              : { workspaceId: null, cwd: '' }
          workspaceTarget.current = effectiveTarget.workspaceId === null ? null : effectiveTarget
          // Scopes this session's cover overrides to the library being loaded.
          setCoverLibrary(libraryId)
          setCatalog({
            books,
            skipped: Array.isArray(data.skipped) ? data.skipped : [],
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            source: data.source === 'index.json' ? 'index.json' : 'scan',
            indexIgnored: data.indexIgnored === true,
            problem: data.problem !== null && typeof data.problem === 'object' ? data.problem : null,
            version: typeof data.version === 'string' ? data.version : '0.0.0',
            libraryId: data.library !== null && typeof data.library === 'object' && typeof data.library.id === 'string' ? data.library.id : '',
            covers: new Set(Array.isArray(data.covers) ? data.covers : []),
            generated: new Set(Array.isArray(data.generated) ? data.generated : []),
            libraryDir: typeof data.libraryDir === 'string' ? data.libraryDir : '',
            dataDir: typeof data.dataDir === 'string' ? data.dataDir : '',
            fragmentDir: typeof data.fragmentDir === 'string' ? data.fragmentDir : '',
            artifactDir: typeof data.artifactDir === 'string' ? data.artifactDir : '',
            resumeRatio: typeof data.resumeRatio === 'number' ? data.resumeRatio : 0.85,
            target: effectiveTarget,
          })
          setLibs(data.libraries !== null && typeof data.libraries === 'object' && Array.isArray(data.libraries.items)
            ? { items: data.libraries.items, activeId: typeof data.libraries.activeId === 'string' ? data.libraries.activeId : '' }
            : { items: [], activeId: '' })
          setLibrary(data.library !== null && typeof data.library === 'object' ? data.library : null)
          const groups = data.shelves !== null && typeof data.shelves === 'object' ? data.shelves : {}
          const hidden = Array.isArray(groups.hidden) ? groups.hidden.filter(id => typeof id === 'string') : []
          const shelves = Array.isArray(groups.shelves)
            ? groups.shelves.filter(item => item !== null && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string')
            : []
          const main = Array.isArray(groups.main) ? groups.main.filter(id => typeof id === 'string') : []
          setEnvTools(data.environment !== null && typeof data.environment === 'object' ? { python: data.environment.python === true, tex: data.environment.tex === true } : { python: false, tex: false })
          setWorkspaces(Array.isArray(data.workspaces)
            ? data.workspaces.filter(item => item !== null && typeof item === 'object'
              && typeof item.id === 'string' && typeof item.path === 'string')
            : [])
          setShelfGroups({ hidden, shelves, main })
          // Refresh re-reads data; it must not lose the shelf you are looking at.
          setGroup(previous => {
            if (previous === null) return previous
            if (previous === 'hidden') return hidden.length === 0 ? null : 'hidden'
            return shelves.some(shelf => shelf.id === previous) ? previous : null
          })
          setSelected(new Set())
          const hasLibrary = data.library !== null && typeof data.library === 'object'
          const forced = forcedView
          const nextView = viewAfterBootstrap({
            forced,
            hasLibrary,
            known,
            stored: typeof stored.view === 'string' ? stored.view : '',
            work: workRef.current,
          })
          trace('bootstrap', 'forced=', forced, 'stored=', stored.view, 'books=', books.length, 'view=', nextView)
          setWork({
            view: nextView,
            bookId: nextView === 'book'
              ? (workRef.current !== null && typeof workRef.current.bookId === 'string' && known ? workRef.current.bookId : stored.bookId)
              : null,
            activeChapter: typeof stored.activeChapter === 'string' ? stored.activeChapter : null,
            expandedByBook,
            lastReadByBook,
          })
          setPending(data.pending !== null && typeof data.pending === 'object' ? data.pending : {})
          setLinks(data.links !== null && typeof data.links === 'object' ? data.links : {})
          // Reopen the reader where it was left (the last visit was a chapter
          // page with a PDF open), so returning from a conversation lands back
          // in the same page.
          const storedReader = stored.reader !== null && typeof stored.reader === 'object' ? stored.reader : null
          if (storedReader !== null && stored.view === 'book' && known) {
            const restoreBook = books.find(item => item.id === storedReader.bookId)
            const restoreChapter = restoreBook === undefined || !Array.isArray(restoreBook.chapters)
              ? undefined
              : restoreBook.chapters.find(item => item.code === storedReader.code)
            if (restoreBook !== undefined && restoreChapter !== undefined) {
              const rememberedWidth = readBookScale(restoreBook.id)
              const localPage = (typeof storedReader.name === 'string' ? storedReader.name : '') === ''
                ? readStoredPage(restoreBook.id, restoreChapter.code)
                : null
              const restoreLayout = chapterLayout(getWorkspace(), layoutKey(restoreBook.id, restoreChapter.code))
              setReader({
                bookId: restoreBook.id,
                code: restoreChapter.code,
                title: restoreChapter.title ?? '',
                bookTitle: restoreBook.title,
                fileName: restoreChapter.file ?? '',
                name: typeof storedReader.name === 'string' ? storedReader.name : '',
                page: restoredReaderPage(storedReader, localPage),
                variant: restoredReaderVariant(restoreLayout),
                count: 0,
                // The book's own width and the global mode outrank the last
                // position: they are the reader's standing choice.
                scale: rememberedWidth !== null
                  ? rememberedWidth.scale
                  : (typeof storedReader.scale === 'number' ? storedReader.scale : null),
                mode: readGlobalMode() ?? (storedReader.mode === 'continuous' ? 'continuous' : 'single'),
                jump: 0,
                phase: 'loading',
                error: '',
                attempt: 0,
              })
            }
          }
          // A refresh re-reads produced files instead of trusting the old cache;
          // requests still in flight belong to the previous generation.
          artifactsGen.current += 1
          artifactsRef.current = {}
          artifactsToken.current = new Map()
          countsRef.current = {}
          countsState.current = { pending: new Set(), tried: new Set() }
          setArtifacts({})
          setCounts({})
          const waiters = reloadWaiters.current
          reloadWaiters.current = []
          for (const resolve of waiters) resolve(books)
          setPhase('ready')
        }).catch(reason => {
          if (!alive) return
          const waiters = reloadWaiters.current
          reloadWaiters.current = []
          for (const resolve of waiters) resolve([])
          setPhase('error')
          setError(errorText(reason))
        })
        return () => { alive = false }
      }, [reloadKey])

      return {
        openArtifact,
        printArtifact,
        renderArtifact,
        retryPreview,
        revealArtifact,
        trashArtifact,
        trashBook,
        trashSelected,
      }
    }
