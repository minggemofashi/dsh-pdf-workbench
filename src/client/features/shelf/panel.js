/**
 * The shelf panel: selecting books, moving/removing/hiding them through
 * `features/shelf/actions`, creating and deleting shelves, the per-library
 * display switches, and the single writer of the shelf document.
 * @module dsh-pdf-workbench/client/features/shelf/panel
 */

import { deletedShelf, hideBooks, releasedHidden, showBooks, unfiledBooks } from './actions.js'
import { shelfCreateFromSelection } from './selection.js'
import { shelfMoveBooks, wholeBaseId, wholeFormKey, writeShelfAddPdfOff, writeShelfFlag, writeWholeAlways } from './view.js'
import { changeHeatmapStyle } from '../heatmap/style.js'
import { request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback } from '../../shared/react.js'
import { SHELF_HEATMAP_KEY, SHOW_HIDDEN_KEY, SHOW_LOOSE_KEY, SHOW_WHOLE_KEY } from '../../shared/storage-keys.js'

    /**
     * The shelf panel's state reads and verbs.
     *
     * The page owns the selection, the shelf document and the display switches;
     * every write goes through one of these verbs, so no call site hand-builds a
     * document that could drop `main` or hide a book without unfiling it.
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.activeLibraryId - the active library's id (display switches are per library).
     * @param {*} deps.addPdfOff - the shelves whose add-PDF card is switched off.
     * @param {*} deps.book - the open book (`null` on the shelf).
     * @param {*} deps.books - every book in the library.
     * @param {*} deps.commit - rewrites the workbench position and writes it.
     * @param {*} deps.group - the shelf being shown (`null` = main).
     * @param {*} deps.groupRef - ref mirroring `group`.
     * @param {*} deps.readerRef - ref mirroring the reader state.
     * @param {*} deps.selected - the selected book ids.
     * @param {*} deps.setAddPdfOff - rewrites the add-PDF switches.
     * @param {*} deps.setCreateError - clears the creation error when the view changes.
     * @param {*} deps.setGroup - rewrites the shelf being shown.
     * @param {*} deps.setPreview - rewrites the preview.
     * @param {*} deps.setReader - rewrites the reader state.
     * @param {*} deps.setSelected - rewrites the selection.
     * @param {*} deps.setShelfGroups - rewrites the shelf document (the hook writes through `saveShelfGroups`).
     * @param {*} deps.setShelfHeatmap - the heat-map card switch.
     * @param {*} deps.setShelfName - the shelf-name dialog value.
     * @param {*} deps.setShelfPick - opens the shelf picker.
     * @param {*} deps.setShowHiddenShelf - the hidden-shelf switch.
     * @param {*} deps.setShowLoose - the "un-named splits" switch.
     * @param {*} deps.setShowWhole - the "whole books" switch.
     * @param {*} deps.setWholeAlways - the pinned whole forms.
     * @param {*} deps.shelfGroups - the shelf document (`{ hidden, shelves, main }`).
     * @param {*} deps.shelfName - the shelf-name dialog value (read side).
     * @param {*} deps.showLoose - read side of the "un-named splits" switch.
     * @param {*} deps.showNotice - the transient notice line.
     * @param {*} deps.showWhole - read side of the "whole books" switch.
     * @param {*} deps.wholeAlways - the pinned whole forms (read side).
     * @param {*} deps.work - the workbench position (view/book/chapter).
     * @returns {object} the shelf verbs and derived values the page still reads.
     */
    export function useShelfPanel(deps) {
      const {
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
      } = deps

      /**
       * Persist hidden books / shelves for the active library. Returns the
       * write promise so a caller that immediately reloads (the split result)
       * cannot read the old group back before this write lands. A body without
       * `main` keeps the current order: ordinary saves never wipe sorting.
       *
       * The Host owns the tree: it repairs a dangling parent or a cycle and
       * answers with the stored groups, so the page adopts that answer instead
       * of keeping the copy it just computed. For a valid tree the answer is
       * the request, so nothing on screen moves.
       * @param {{ hidden: string[], shelves: object[], main?: string[] }} next - groups to store.
       * @returns {Promise<void>} completion, including a failed write.
       */
      const saveShelfGroups = useCallback(next => {
        setShelfGroups(current => ({
          hidden: next.hidden,
          shelves: next.shelves,
          main: next.main === undefined ? current.main ?? [] : next.main,
        }))
        return request('POST', 'shelves', next)
          .then(payload => {
            if (payload !== null && typeof payload === 'object'
              && Array.isArray(payload.hidden) && Array.isArray(payload.shelves) && Array.isArray(payload.main)) {
              setShelfGroups({ hidden: payload.hidden, shelves: payload.shelves, main: payload.main })
            }
          })
          .catch(() => {})
      }, [])

      const toggleSelect = useCallback(id => {
        setSelected(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      const selectMany = useCallback((ids, additive) => {
        setSelected(previous => {
          const next = additive ? new Set(previous) : new Set()
          for (const id of ids) next.add(id)
          return next
        })
      }, [])

      const clearSelection = useCallback(() => setSelected(new Set()), [])

      const openGroup = useCallback(id => {
        setGroup(id)
        setSelected(new Set())
        setReader(null)
        readerRef.current = null
        setPreview(null)
        // Write the view too (commit = setWork + save): a bare setWork leaves
        // the stored view on the book page for the next bootstrap.
        if (work === null) return
        commit({ ...work, view: 'shelf', bookId: null, activeChapter: null })
      }, [commit, work])

      const createShelf = useCallback(() => {
        const title = String(shelfName ?? '').trim()
        if (title === '') {
          showNotice(format('shelfNameEmpty'))
          return
        }
        if (selected.size === 0) return
        const result = shelfCreateFromSelection(shelfGroups, groupRef.current, title.slice(0, 60), [...selected])
        saveShelfGroups(result.groups)
        // Only a nested create removes books from the view the user is looking
        // at; say where they went instead of letting them seem to vanish.
        if (result.nested) showNotice(format('shelfAddedTo', { n: result.moved, name: result.shelf.name }))
        setShelfName(null)
        setSelected(new Set())
      }, [group, saveShelfGroups, selected, shelfGroups, shelfName, showNotice])

      const hideSelected = useCallback(() => {
        if (selected.size === 0) return
        saveShelfGroups(hideBooks(shelfGroups, selected).groups)
        setSelected(new Set())
      }, [saveShelfGroups, selected, shelfGroups])

      /** Whether this shelf shows its add-PDF card (the main shelf always does). */
      const shelfAddPdfOn = group === null || group === 'hidden' ? true : !addPdfOff.includes(group)
      const toggleShelfAddPdf = useCallback(() => {
        if (group === null || group === 'hidden') return
        const current = new Set(addPdfOff)
        if (current.has(group)) current.delete(group)
        else current.add(group)
        const next = [...current]
        setAddPdfOff(next)
        writeShelfAddPdfOff(activeLibraryId, next)
      }, [activeLibraryId, addPdfOff, group])

      /**
       * Move the selected books into a shelf nested one level down (or onto a
       * top-level shelf, when the main shelf is on screen). Inside a shelf the
       * move takes the books out of the shelf they are shown in, so the parent
       * stops listing them; books already in the target are not duplicated.
       * @param {string} shelfId - target shelf id.
       * @returns {void}
       */
      const addSelectedToShelf = useCallback(shelfId => {
        if (selected.size === 0) return
        const result = shelfMoveBooks(shelfGroups, group, shelfId, [...selected])
        if (result === null) {
          const shelf = shelfGroups.shelves.find(item => item.id === shelfId)
          if (shelf === undefined) return
          showNotice(format('shelfAlreadyIn', { name: shelf.name }))
        } else {
          saveShelfGroups(result.groups)
          showNotice(group === null
            ? format('shelfAddedTo', { n: result.moved, name: result.shelf.name })
            : format('shelfMovedTo', { n: result.moved, name: result.shelf.name }))
        }
        setShelfPick(false)
        setSelected(new Set())
      }, [group, saveShelfGroups, selected, shelfGroups, showNotice])

      const unhideSelected = useCallback(() => {
        if (selected.size === 0) return
        saveShelfGroups(showBooks(shelfGroups, selected).groups)
        setSelected(new Set())
      }, [saveShelfGroups, selected, shelfGroups])

      /** The whole-form keys the current selection would pin or unpin. */
      const selectedWholeForms = [...selected]
        .map(id => books.find(item => item.id === id))
        .filter(item => item !== undefined)
        .map(wholeFormKey)
        .filter(key => key !== '')
      const selectedWholeAllPinned = selectedWholeForms.length > 0
        && selectedWholeForms.every(key => wholeAlways.includes(key))
      // Pinning only means something for a book that still has a whole PDF.
      const wholeFormApplicable = selectedWholeForms.some(key => books.some(item => item.whole === true && wholeBaseId(item.id) === key))

      /**
       * Pin (or unpin) the selected books' whole-PDF forms. A pinned whole card
       * stays visible whatever the "whole books" switch says, and both cards of
       * one book resolve to the same key, so pinning from either one works. The
       * split chapters and the files themselves are untouched.
       */
      const toggleWholeForms = useCallback(() => {
        const picked = [...selected]
          .map(id => books.find(item => item.id === id))
          .filter(item => item !== undefined)
          .map(wholeFormKey)
          .filter(key => key !== '')
        if (picked.length === 0) return
        const current = new Set(wholeAlways)
        const allPinned = picked.every(key => current.has(key))
        if (allPinned) for (const key of picked) current.delete(key)
        else for (const key of picked) current.add(key)
        const next = [...current]
        setWholeAlways(next)
        writeWholeAlways(activeLibraryId, next)
      }, [activeLibraryId, books, selected, wholeAlways])

      /** Unpin every book: whole PDFs follow the shelf switch again. */
      const resetWholeForms = useCallback(() => {
        setWholeAlways([])
        writeWholeAlways(activeLibraryId, [])
      }, [activeLibraryId])

      /** Flip the main shelf's "whole books" switch and remember it. */
      const toggleShowWhole = useCallback(() => {
        const next = !showWhole
        setShowWhole(next)
        writeShelfFlag(SHOW_WHOLE_KEY, next)
      }, [showWhole])

      /** Flip the main shelf's "split by hand" switch and remember it. */
      const toggleShowLoose = useCallback(() => {
        const next = !showLoose
        setShowLoose(next)
        writeShelfFlag(SHOW_LOOSE_KEY, next)
      }, [showLoose])

      /** Flip the shelf's heat-map tile and remember it. */
      const toggleShelfHeatmap = useCallback(() => {
        setShelfHeatmap(current => {
          const next = !current
          writeShelfFlag(SHELF_HEATMAP_KEY, next)
          return next
        })
      }, [])

      /** The active library's heat-map style: label plus colour scale. */
      const updateHeatmapStyle = useCallback(patch => {
        changeHeatmapStyle(activeLibraryId, patch)
      }, [activeLibraryId])

      /** Flip the hidden-books entry and remember it. */
      const toggleShowHiddenShelf = useCallback(() => {
        setShowHiddenShelf(current => {
          const next = !current
          writeShelfFlag(SHOW_HIDDEN_KEY, next)
          return next
        })
      }, [])

      const removeFromShelf = useCallback(() => {
        if (group === null || group === 'hidden' || selected.size === 0) return
        const result = unfiledBooks(shelfGroups, group, selected)
        if (result !== null) saveShelfGroups(result.groups)
        setSelected(new Set())
      }, [group, saveShelfGroups, selected, shelfGroups])

      const deleteShelf = useCallback(id => {
        if (id === 'hidden') {
          if (typeof window !== 'undefined' && typeof window.confirm === 'function'
            && !window.confirm(format('hiddenDeleteConfirm'))) return
          // "Deleting" the hidden shelf just releases every hidden book back to
          // the library; shelves nested under it move to the root.
          saveShelfGroups(releasedHidden(shelfGroups).groups)
          if (group === 'hidden') setGroup(null)
          setSelected(new Set())
          return
        }
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('shelfDeleteConfirm'))) return
        // Removing a shelf must also remove its nested shelves, otherwise their
        // parent id points at nothing and their books never return to the library.
        const result = deletedShelf(shelfGroups, id)
        if (result === null) return
        saveShelfGroups(result.groups)
        if (group !== null && result.removed.includes(group)) setGroup(null)
        setSelected(new Set())
      }, [group, saveShelfGroups, shelfGroups])

      const goShelf = useCallback(() => {
        // Breadcrumb navigation must not depend on the book-specific focus/restore
        // path: set the view directly and drop everything the chapter page opened.
        setReader(null)
        readerRef.current = null
        setPreview(null)
        setGroup(null)
        setSelected(new Set())
        setCreateError(null)
        // Persist the same way `commit` does (setWork + save): the reader save
        // effect only runs when `reader` changes, so a bare setWork left the
        // stored view on the book page and the next bootstrap reopened it.
        if (work === null) return
        commit({ ...work, view: 'shelf', bookId: null, activeChapter: null })
      }, [commit, work])

      return {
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
        updateHeatmapStyle,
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
        wholeFormApplicable,
      }
    }
