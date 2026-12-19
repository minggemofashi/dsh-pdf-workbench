/**
 * Shared identity of the chapter-level textbook-exercise viewer (B slice).
 *
 * The chapter exercise HTML is not a normal artifact under `产物/`: it is
 * served on demand from the chapter source (`GET /pdfdesk/chapter-exercises`)
 * and opened as a reserved HTML tab. Both the tab wiring (B slice) and the
 * mind-map layer jump (D3 slice) need the very same tab name, so it lives in
 * one small module instead of being spelled twice.
 *
 * @module dsh-pdf-workbench/client/shared/textbook
 */

/** Reserved `name` of the html tab that shows one chapter's textbook exercises. */
export const TEXTBOOK_EXERCISES_TAB = '__textbook-exercises__'

/** The visible title of that reserved tab and its chapter-page entry. */
export const TEXTBOOK_EXERCISES_LABEL = '章节习题'

/** Path of the chapter exercise HTML route (before query string). */
export const CHAPTER_EXERCISES_PATH = '/pdfdesk/chapter-exercises'

/**
 * A note exercise row's stable link to the unified chapter viewer. One chapter
 * may have several exercise groups that all open the same reserved tab; the
 * suffix keeps each row distinct while the client resolves any link with this
 * prefix to the one chapter page. The row's address still chooses the target.
 * @param {string} sectionId - the exercise group's section id.
 * @returns {string} a `BLOCK_LINK`-safe link (no `: / \\ ? * " < > |`).
 */
export function textbookExerciseLink(sectionId) {
  return `${TEXTBOOK_EXERCISES_TAB}~${encodeURIComponent(String(sectionId ?? ''))}`
}

/** Whether one note exercise-row link names the unified chapter viewer. */
export function isTextbookExerciseLink(link) {
  return typeof link === 'string' && link.startsWith(`${TEXTBOOK_EXERCISES_TAB}~`)
}
