/**
 * Ink state: the per-page annotation store, the undo/redo history that backs
 * it, and the editor state the tool rail reads (active tool, note draft,
 * highlight width).
 * @module dsh-pdf-workbench/client/features/ink/state
 */

import { sameList } from './controls.js'
import { bumpAnnotRev, mirrorPageAnnotations } from '../reader/sync.js'
import { chapterEditKind, markEditKind } from '../../shared/edit-kind.js'
import { useInkStyle } from '../settings/ink-style.js'
import { h, useCallback, useRef, useState } from '../../shared/react.js'

    // Undo/redo per page, shared by the reader and the right column: the state
    // before every ink/box edit is pushed on a stack, so one undo takes back the
    // last action whichever pane made it.
    const HISTORY_LIMIT = 40

    const pageHistory = new Map()

    /**
     * The two lists that make up one page's marks.
     * @param {object[]} annots - strokes and notes.
     * @param {object[]} masks - translation boxes.
     * @returns {{annots: object[], masks: object[]}} a shallow copy safe to keep.
     */
    function snapshotOf(annots, masks) {
      return {
        annots: Array.isArray(annots) ? [...annots] : [],
        masks: Array.isArray(masks) ? [...masks] : [],
      }
    }

    /**
     * Two box lists with the same geometry, within a hair. "框住本页块" uses it to
     * recognise its own boxes: a second press then takes them away instead of
     * stacking a duplicate set on top.
     * @param {object[]} first - boxes on the page.
     * @param {object[]} second - boxes the block pass produced.
     * @returns {boolean} true when every box matches in order.
     */
    function sameMasks(first, second) {
      if (!Array.isArray(first) || !Array.isArray(second) || first.length !== second.length) return false
      for (let index = 0; index < first.length; index += 1) {
        const a = first[index]
        const b = second[index]
        if (a === null || a === undefined || b === null || b === undefined) return false
        if (Math.abs(a.x - b.x) > 0.002 || Math.abs(a.y - b.y) > 0.002
          || Math.abs(a.w - b.w) > 0.002 || Math.abs(a.h - b.h) > 0.002) return false
      }
      return true
    }

    function historyBucket(key) {
      let bucket = pageHistory.get(key)
      if (bucket === undefined) {
        bucket = { undo: [], redo: [] }
        pageHistory.set(key, bucket)
        // A long read visits many pages; keep the map from growing forever.
        while (pageHistory.size > 60) {
          const oldest = pageHistory.keys().next().value
          if (oldest === key) break
          pageHistory.delete(oldest)
        }
      }
      return bucket
    }

    /**
     * Remember a page as it was before an edit, and drop the redo branch.
     * @param {string} key - book|code|page key.
     * @param {{annots: object[], masks: object[]}} snapshot - state before the edit.
     * @returns {void}
     */
    function recordHistory(key, snapshot) {
      const bucket = historyBucket(key)
      bucket.undo.push(snapshot)
      if (bucket.undo.length > HISTORY_LIMIT) bucket.undo.shift()
      bucket.redo.length = 0
    }

    /**
     * @param {string} key - book|code|page key.
     * @param {{annots: object[], masks: object[]}} current - state now.
     * @returns {{annots: object[], masks: object[]} | null} the previous state.
     */
    function undoHistory(key, current) {
      const bucket = historyBucket(key)
      const previous = bucket.undo.pop()
      if (previous === undefined) return null
      bucket.redo.push(snapshotOf(current.annots, current.masks))
      if (bucket.redo.length > HISTORY_LIMIT) bucket.redo.shift()
      return previous
    }

    /**
     * @param {string} key - book|code|page key.
     * @param {{annots: object[], masks: object[]}} current - state now.
     * @returns {{annots: object[], masks: object[]} | null} the state to restore.
     */
    function redoHistory(key, current) {
      const bucket = historyBucket(key)
      const next = bucket.redo.pop()
      if (next === undefined) return null
      bucket.undo.push(snapshotOf(current.annots, current.masks))
      if (bucket.undo.length > HISTORY_LIMIT) bucket.undo.shift()
      return next
    }

    /**
     * @param {string} key - book|code|page key.
     * @returns {{undo: number, redo: number}} how many steps each way.
     */
    function historyDepth(key) {
      const bucket = pageHistory.get(key)
      return bucket === undefined ? { undo: 0, redo: 0 } : { undo: bucket.undo.length, redo: bucket.redo.length }
    }

    /**
     * The document key of a chapter's translated PDF. The translation is a
     * document of its own (it reflows, so its page N is not the chapter's page
     * N): its ink lives under this key instead of the chapter's. A real produced
     * file name can never collide with it because file names end in `.pdf`.
     */
    const TRANSLATED_DOCUMENT = 'translated'

    /**
     * One chapter's page marks: where a page's ink and boxes live, what
     * "before this edit" means, and the one revision counter both ends read.
     * The reader and the right column edit the same pages, so these rules live
     * here instead of being re-derived in each component.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'reader'|'side'} origin - which end reports its edits.
     * @param {string} [documentKey] - the produced PDF's own name; empty for the
     *   chapter PDF. A produced PDF is a document of its own, so its ink must
     *   not appear on the chapter: the key carries this one extra dimension
     *   while the chapter's existing keys stay exactly as they were.
     * @param {Function} [legacyKeys] - `(kind, page) => string[]`: older keys to
     *   read when this document's own key was never written (the bilingual
     *   column's `:right` marks, a translated page's chapter-keyed marks). Reads
     *   only: the first edit lands on the document's own key.
     * @returns {{ storageKey: Function, historyKeyOf: Function, readList: Function, load: Function, save: Function, restore: Function, undo: Function, redo: Function, depth: Function }} the store.
     */
    function createAnnotationStore(bookId, code, origin, documentKey, legacyKeys) {
      const document = typeof documentKey === 'string' ? documentKey.trim() : ''
      const storageKey = (kind, page) => document === ''
        ? `pdfdesk:${kind}:${bookId}:${code}:${page}`
        : `pdfdesk:${kind}:${bookId}:${code}:${page}:doc:${document}`
      const historyKeyOf = page => document === ''
        ? `pdfdesk:history:${bookId}:${code}:${page}`
        : `pdfdesk:history:${bookId}:${code}:${page}:doc:${document}`
      const readRaw = key => {
        try {
          return window.localStorage.getItem(key)
        } catch {
          return null
        }
      }
      const parseList = raw => {
        try {
          const parsed = raw === null ? [] : JSON.parse(raw)
          return Array.isArray(parsed) ? parsed : []
        } catch {
          return []
        }
      }
      const readList = (kind, page) => {
        const own = readRaw(storageKey(kind, page))
        // A key that exists wins even when it holds an empty list: the user may
        // have erased every mark, and the old key must not bring them back.
        if (own !== null) return parseList(own)
        if (typeof legacyKeys !== 'function') return []
        const legacy = legacyKeys(kind, page)
        for (const key of Array.isArray(legacy) ? legacy : []) {
          const raw = readRaw(key)
          if (raw !== null) return parseList(raw)
        }
        return []
      }
      const writeList = (kind, page, list) => {
        try {
          window.localStorage.setItem(storageKey(kind, page), JSON.stringify(list))
        } catch {
          // storage unavailable: the edit stays on screen only
        }
      }
      // A produced PDF has no chapter mirror and no chapter-wide revision: its
      // ink stays on this browser, keyed by the document it was drawn on.
      const announce = () => document === '' ? bumpAnnotRev(bookId, code, origin) : 0
      return {
        storageKey,
        historyKeyOf,
        readList,
        /**
         * Both lists of one page, as this end should show them.
         * @param {number} page - 1-based page number.
         * @returns {{annots: object[], masks: object[]}} the page's marks.
         */
        load(page) {
          return { annots: readList('annots', page), masks: readList('masks', page) }
        },
        /**
         * Commit one changed list: file the previous state, persist it, mirror
         * it and announce a new revision.
         * @param {number} page - page number.
         * @param {'annots'|'masks'} kind - which list changed.
         * @param {object[]} next - the new list.
         * @param {{annots: object[], masks: object[]}} current - state before the edit.
         * @returns {number | null} the new revision, or null when nothing changed.
         */
        save(page, kind, next, current) {
          if (sameList(next, current[kind])) return null
          recordHistory(historyKeyOf(page), snapshotOf(current.annots, current.masks))
          writeList(kind, page, next)
          if (document === '') mirrorPageAnnotations(bookId, code, page)
          return announce()
        },
        /**
         * Put both lists back (undo/redo) without filing another history step.
         * @param {number} page - page number.
         * @param {{annots: object[], masks: object[]}} snapshot - the state to restore.
         * @returns {number} the new revision.
         */
        restore(page, snapshot) {
          writeList('annots', page, snapshot.annots)
          writeList('masks', page, snapshot.masks)
          if (document === '') mirrorPageAnnotations(bookId, code, page)
          return announce()
        },
        undo(page, current) {
          return undoHistory(historyKeyOf(page), current)
        },
        redo(page, current) {
          return redoHistory(historyKeyOf(page), current)
        },
        depth(page) {
          return historyDepth(historyKeyOf(page))
        },
      }
    }

    /**
     * The write path for one chapter's page ink: save, undo, redo and depth.
     * Both panes edit the same pages, so these rules live here instead of being
     * re-implemented per pane. UI state (strokes arrays, drafts, selection) stays
     * with the pane that owns it; the callbacks let it react to a commit.
     * @param {{ inkStore: object, pageRef: object, editKey: string,
     *   onPrefetchClear?: Function, onCommit?: Function, onRestore?: Function }} options - the store, the page it writes and the listeners.
     * @returns {{ save: Function, restore: Function, undo: Function, redo: Function, depth: Function }} the write path.
     */
    function createInkEditing(options) {
      const { inkStore, pageRef, editKey } = options
      const clearPrefetch = typeof options.onPrefetchClear === 'function' ? options.onPrefetchClear : null
      const onCommit = typeof options.onCommit === 'function' ? options.onCommit : null
      const onRestore = typeof options.onRestore === 'function' ? options.onRestore : null
      const markInk = () => markEditKind(editKey, 'ink')
      return {
        /**
         * @param {'annots'|'masks'} kind - which list changed.
         * @param {object[]} next - the new list.
         * @param {{ annots: object[], masks: object[] }} current - state before the edit.
         * @returns {number | null} the new revision, or null when nothing changed.
         */
        save(kind, next, current) {
          const rev = inkStore.save(pageRef.current, kind, next, current)
          if (rev === null) return null
          if (clearPrefetch !== null) clearPrefetch()
          markInk()
          if (onCommit !== null) onCommit(kind, next, rev)
          return rev
        },
        /**
         * @param {{ annots: object[], masks: object[] }} snapshot - the state to restore.
         * @returns {number} the new revision.
         */
        restore(snapshot) {
          const rev = inkStore.restore(pageRef.current, snapshot)
          markInk()
          if (onRestore !== null) onRestore(snapshot, rev)
          return rev
        },
        /**
         * @param {{ annots: object[], masks: object[] }} current - state now.
         * @returns {{ annots: object[], masks: object[] } | null} the previous state.
         */
        undo(current) {
          return inkStore.undo(pageRef.current, current)
        },
        /**
         * @param {{ annots: object[], masks: object[] }} current - state now.
         * @returns {{ annots: object[], masks: object[] } | null} the state to restore.
         */
        redo(current) {
          return inkStore.redo(pageRef.current, current)
        },
        /**
         * @returns {number} how many steps can be undone on the current page.
         */
        depth() {
          return inkStore.depth(pageRef.current)
        },
      }
    }

    /**
     * One pane's editing state for the page ink: the lists, the in-progress
     * drafts, the selection, the note being typed and the history that goes with
     * them. The write path is `createInkEditing`; this hook is the state and the
     * small actions around it, so the reader and the preview stop declaring it
     * twice.
     * @param {{ inkStore: object, pageRef: object, editKey: string, pageNumber: number,
     *   onPrefetchClear?: Function, onRev?: Function }} options - the store, the page and the listeners.
     * @returns {object} the state, its setters and the commit/undo actions.
     */
    function useInkEditorState(options) {
      const { inkStore, pageRef, editKey } = options
      const [strokes, setStrokes] = useState([])
      const [masks, setMasks] = useState([])
      const [selection, setSelection] = useState(null)
      const [draftStroke, setDraftStroke] = useState(null)
      const [textDraft, setTextDraft] = useState(null)
      // The text box under the last text-tool press: a press without a drag
      // selects it, while a drag draws a new box through it.
      const textHitRef = useRef(-1)
      const [noteEdit, setNoteEdit] = useState(null)
      // The note style is part of the one global style record: changing the
      // size/font/colour here updates the reader, preview and blank sheet at
      // once, and a later note never starts from an older pane's copy.
      const [inkStyle, setInkStyle] = useInkStyle()
      const noteStyle = inkStyle.noteStyle
      const setNoteStyle = useCallback(patch => {
        if (patch !== null && typeof patch === 'object') setInkStyle({ noteStyle: patch })
      }, [setInkStyle])
      const [shapeDraft, setShapeDraft] = useState(null)
      const [drag, setDrag] = useState(null)
      const [resize, setResize] = useState(null)
      const [resizeEntry, setResizeEntry] = useState(null)
      const [inkRev, setInkRev] = useState(0)
      const [, bumpHistory] = useState(0)
      const strokesRef = useRef([])
      const masksRef = useRef([])
      const erasing = useRef(false)
      const snapshot = () => snapshotOf(strokesRef.current, masksRef.current)
      const inkEditing = createInkEditing({
        inkStore,
        pageRef,
        editKey,
        onPrefetchClear: options.onPrefetchClear,
        onCommit: (kind, next, rev) => {
          bumpHistory(value => value + 1)
          if (kind === 'annots') {
            strokesRef.current = next
            setStrokes(next)
          } else {
            masksRef.current = next
            setMasks(next)
          }
          setInkRev(value => value + 1)
          if (typeof options.onRev === 'function') options.onRev(rev)
        },
        onRestore: (restored, rev) => {
          strokesRef.current = restored.annots
          masksRef.current = restored.masks
          setStrokes(restored.annots)
          setMasks(restored.masks)
          setInkRev(value => value + 1)
          if (typeof options.onRev === 'function') options.onRev(rev)
        },
      })
      return {
        strokes,
        setStrokes,
        strokesRef,
        masks,
        setMasks,
        masksRef,
        selection,
        setSelection,
        draftStroke,
        setDraftStroke,
        textDraft,
        setTextDraft,
        textHitRef,
        noteEdit,
        setNoteEdit,
        noteStyle,
        setNoteStyle,
        shapeDraft,
        setShapeDraft,
        drag,
        setDrag,
        resize,
        setResize,
        resizeEntry,
        setResizeEntry,
        erasing,
        inkRev,
        setInkRev,
        bumpHistory,
        saveAnnots: next => inkEditing.save('annots', next, snapshot()),
        saveMasks: next => inkEditing.save('masks', next, snapshot()),
        restorePage: value => inkEditing.restore(value),
        undoPage: () => {
          const previous = inkEditing.undo(snapshot())
          if (previous === null) return
          inkEditing.restore(previous)
          bumpHistory(value => value + 1)
        },
        redoPage: () => {
          const next = inkEditing.redo(snapshot())
          if (next === null) return
          inkEditing.restore(next)
          bumpHistory(value => value + 1)
        },
        historyCounts: inkStore.depth(options.pageNumber),
      }
    }

export {
  HISTORY_LIMIT,
  TRANSLATED_DOCUMENT,
  pageHistory,
  snapshotOf,
  sameMasks,
  historyBucket,
  recordHistory,
  undoHistory,
  redoHistory,
  historyDepth,
  createAnnotationStore,
  createInkEditing,
  useInkEditorState,
}
