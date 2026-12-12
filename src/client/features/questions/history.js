/**
 * Question edits and their undo history: which question was edited last, the
 * per-chapter undo/redo stacks, and the commit step that saves a question and
 * bumps the chapter revision.
 * @module dsh-pdf-workbench/client/features/questions/history
 */

import { bumpQuestionRev, saveChapterQuestions } from './questions.js'
import { chapterEditKind, markEditKind } from '../../shared/edit-kind.js'
import { chapterKey } from '../../shared/chapter.js'

    /**
     * One chapter's question undo/redo stacks, shared by the reader and the
     * right preview: deleting or moving a mark is an edit like ink is, and the
     * toolbar's undo puts it back. Memory only: it is a gesture log, not part
     * of the chapter.
     */
    const questionHistory = new Map()

    /**
     * @param {string} key - chapter key.
     * @returns {{ undo: object[], redo: object[] }} the chapter's stacks.
     */
    function questionBucket(key) {
      let bucket = questionHistory.get(key)
      if (bucket === undefined) {
        bucket = { undo: [], redo: [] }
        questionHistory.set(key, bucket)
        while (questionHistory.size > 60) {
          const oldest = questionHistory.keys().next().value
          if (oldest === key) break
          questionHistory.delete(oldest)
        }
      }
      return bucket
    }

    /**
     * @param {string} key - chapter key.
     * @returns {number} how many question steps can be undone.
     */
    function questionUndoDepth(key) {
      const bucket = questionHistory.get(key)
      return bucket === undefined ? 0 : bucket.undo.length
    }

    /**
     * @param {string} key - chapter key.
     * @returns {number} how many question steps can be redone.
     */
    function questionRedoDepth(key) {
      const bucket = questionHistory.get(key)
      return bucket === undefined ? 0 : bucket.redo.length
    }

    /**
     * File a question edit, dropping the redo branch.
     * @param {string} key - chapter key.
     * @param {{ questions: object[], next: number }} snapshot - the marks before the edit.
     * @returns {void}
     */
    function recordQuestionEdit(key, snapshot) {
      const bucket = questionBucket(key)
      bucket.undo.push(snapshot)
      if (bucket.undo.length > 50) bucket.undo.shift()
      bucket.redo.length = 0
      markEditKind(key, 'question')
    }

    /**
     * @param {string} key - chapter key.
     * @param {{ questions: object[], next: number }} current - the marks now.
     * @returns {{ questions: object[], next: number } | null} what to restore.
     */
    function undoQuestionEdit(key, current) {
      const bucket = questionBucket(key)
      const previous = bucket.undo.pop()
      if (previous === undefined) return null
      bucket.redo.push(current)
      if (bucket.redo.length > 50) bucket.redo.shift()
      markEditKind(key, 'question')
      return previous
    }

    /**
     * @param {string} key - chapter key.
     * @param {{ questions: object[], next: number }} current - the marks now.
     * @returns {{ questions: object[], next: number } | null} what to restore.
     */
    function redoQuestionEdit(key, current) {
      const bucket = questionBucket(key)
      const next = bucket.redo.pop()
      if (next === undefined) return null
      bucket.undo.push(current)
      if (bucket.undo.length > 50) bucket.undo.shift()
      markEditKind(key, 'question')
      return next
    }

    /**
     * The chapter question list's write path, shared by the reader and the
     * preview: record the undo step, update the visible list, persist the
     * chapter JSON, then adopt what the host saved and announce it.
     * @param {{ bookId: string, code: string, origin: string, questionsRef: object, nextRef: object,
     *   setQuestions: Function, bumpQuestionEdits: Function, seenQuestionRev: object,
     *   onFailure?: Function }} options - the list, its refs and listeners.
     * @returns {{ commit: Function, editKey: string }} the write path.
     */
    function createQuestionCommitting(options) {
      const { bookId, code, origin, questionsRef, nextRef, setQuestions, bumpQuestionEdits, seenQuestionRev } = options
      const editKey = chapterKey(bookId, code)
      const fail = typeof options.onFailure === 'function' ? options.onFailure : null
      return {
        editKey,
        /**
         * @param {object[]} list - the new list.
         * @param {number} next - the next free number the host keeps.
         * @param {boolean} [record] - whether this edit joins the undo stack.
         * @returns {void}
         */
        commit(list, next, record = true) {
          if (record) {
            // The stack lives in memory: undo is a gesture log, not chapter data.
            recordQuestionEdit(editKey, { questions: questionsRef.current, next: nextRef.current })
            bumpQuestionEdits(value => value + 1)
          }
          questionsRef.current = list
          nextRef.current = next
          setQuestions(list)
          void saveChapterQuestions(bookId, code, { next, questions: list }).then(saved => {
            questionsRef.current = saved.questions
            nextRef.current = saved.next
            setQuestions(saved.questions)
            seenQuestionRev.current = bumpQuestionRev(bookId, code, /** @type {'reader' | 'side'} */ (origin))
          }).catch(() => {
            if (fail !== null) fail()
          })
        },
      }
    }

export {
  questionHistory,
  questionBucket,
  questionUndoDepth,
  questionRedoDepth,
  recordQuestionEdit,
  undoQuestionEdit,
  redoQuestionEdit,
  createQuestionCommitting,
}
