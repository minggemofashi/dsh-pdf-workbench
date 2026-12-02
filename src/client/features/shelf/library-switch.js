/**
 * Choosing, adding and removing libraries, and installing the bundled sample
 * into the active one. A switch saves where the reader was, re-reads the
 * catalog, and puts the page back on the shelf it came from.
 * @module dsh-pdf-workbench/client/features/shelf/library-switch
 */

import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { clientContext } from '../../shared/plugin-context.js'
import { useCallback } from '../../shared/react.js'
import { trace } from '../../shared/trace.js'

    /**
     * The library verbs.
     *
     * The page owns the library list, the busy flag and the error line; these
     * verbs write them in the order a switch needs (save → apply → reload).
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.flushSave - writes the debounced reading position before the library switches.
     * @param {*} deps.libBusy - read side of the switch guard.
     * @param {*} deps.library - the active library.
     * @param {*} deps.pendingView - ref with the view a pending switch asked for.
     * @param {*} deps.persist - writes the workbench position now.
     * @param {*} deps.sample - the bundled sample manifest (loaded once).
     * @param {*} deps.sampleBusy - read side of the sample-install guard.
     * @param {*} deps.setLibBusy - the switch guard.
     * @param {*} deps.setLibError - the library error line.
     * @param {*} deps.setLibs - rewrites the library list.
     * @param {*} deps.setLibrary - rewrites the active library.
     * @param {*} deps.setReloadKey - re-reads the catalog.
     * @param {*} deps.setSampleBusy - the sample-install guard.
     * @param {*} deps.setWork - rewrites the workbench position (view/book/chapter).
     * @param {*} deps.showNotice - the transient notice line.
     * @param {*} deps.work - the workbench position.
     * @returns {object} `activateLibrary`, `addLibrary`, `removeLibrary`,
     *   `revealLibrary`, `pickLibraryDir` and `installSample`.
     */
    export function useLibrarySwitch(deps) {
      const {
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
      } = deps

      /** Copy the bundled sample book into the active library. */
      const installSample = useCallback(async () => {        if (sampleBusy) return
        setSampleBusy(true)
        setLibError('')
        try {
          const payload = await request('POST', 'samples/install', {})
          showNotice(format('sampleLoaded', { n: Number(payload.copied) || 0 }))
          setReloadKey(key => key + 1)
        } catch (reason) {
          setLibError(`${format('libraryFailed')} (${errorText(reason)})`)
        } finally {
          setSampleBusy(false)
        }
      }, [sampleBusy, showNotice])

      /** Apply a libraries response to the page's list state. */
      const applyLibraryList = useCallback(payload => {
        if (payload === null || typeof payload !== 'object' || !Array.isArray(payload.items)) return
        setLibs({
          items: payload.items,
          activeId: typeof payload.activeId === 'string' ? payload.activeId : '',
        })
      }, [])

      const activateLibrary = useCallback(async (id, options) => {
        const enter = options !== undefined && options.enter === true
        trace('library click', id, enter, 'busy=', libBusy)
        if (libBusy) return
        setLibBusy(true)
        setLibError('')
        // Double-click navigates first; the switch request only needs to land for
        // the catalog and the toolkit target. Waiting for it made the click feel
        // like a flash with no navigation when the request raced the reload.
        if (enter) {
          pendingView.current = 'shelf'
          if (work !== null) {
            const nextWork = { ...work, view: 'shelf', bookId: null, activeChapter: null }
            trace('enter shelf', id)
            setWork(nextWork)
            void persist(nextWork)
          }
        }
        try {
          const payload = await request('POST', 'libraries/active', { id })
          trace('activated', payload.activeId)
          applyLibraryList(payload)
          const next = Array.isArray(payload.items)
            ? payload.items.find(item => item.id === payload.activeId) ?? null
            : null
          if (next !== null) setLibrary(next)
          if (!enter) {
            // Single click: only switch, and stay on the libraries page.
            pendingView.current = 'libraries'
          }
          setReloadKey(key => key + 1)
        } catch (reason) {
          trace('activate failed', String(reason))
          if (!enter) pendingView.current = 'libraries'
          setLibError(`${format('libraryFailed')} (${errorText(reason)})`)
        } finally {
          setLibBusy(false)
        }
      }, [applyLibraryList, libBusy, persist, work])

      const addLibrary = useCallback(async (dir, name) => {
        const libraryDir = String(dir).trim()
        if (libraryDir === '' || libBusy) return
        setLibBusy(true)
        setLibError('')
        try {
          applyLibraryList(await request('POST', 'libraries/add', { libraryDir, name: String(name).trim() }))
          await flushSave()
          setWork(previous => previous === null ? previous : { ...previous, view: 'shelf', bookId: null, activeChapter: null })
          setReloadKey(key => key + 1)
        } catch (reason) {
          setLibError(`${format('libraryFailed')} (${errorText(reason)})`)
        } finally {
          setLibBusy(false)
        }
      }, [applyLibraryList, flushSave, libBusy])

      const removeLibrary = useCallback(async id => {
        if (libBusy) return
        setLibBusy(true)
        setLibError('')
        try {
          applyLibraryList(await request('POST', 'libraries/remove', { id }))
          setReloadKey(key => key + 1)
        } catch (reason) {
          setLibError(`${format('libraryFailed')} (${errorText(reason)})`)
        } finally {
          setLibBusy(false)
        }
      }, [applyLibraryList, libBusy])

      const revealLibrary = useCallback(async id => {
        try {
          await request('POST', 'library/reveal', { library: id })
        } catch (reason) {
          setLibError(`${format('libraryRevealFailed')} (${errorText(reason)})`)
        }
      }, [])

      const pickLibraryDir = useCallback(async () => {
        const uiWorkspace = clientContext === null ? null : clientContext.get('uiWorkspace')
        if (uiWorkspace === null || uiWorkspace === undefined || typeof uiWorkspace.pickDirectory !== 'function') return null
        try {
          const picked = await uiWorkspace.pickDirectory({ title: format('libraryPick') })
          return typeof picked === 'string' ? picked : null
        } catch {
          return null
        }
      }, [])

      return {
        activateLibrary,
        addLibrary,
        installSample,
        pickLibraryDir,
        removeLibrary,
        revealLibrary,
      }
    }
