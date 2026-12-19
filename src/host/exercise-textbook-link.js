/**
 * Note-row links to the unified chapter textbook-exercise viewer.
 *
 * Kept host-side (the client has its own copy in `client/shared/textbook.js`)
 * so routes and note projection agree on one tiny, filename-safe convention.
 * A link is not a file path: it only tells the client which reserved HTML tab
 * to open; the row's own address chooses the exact question/section there.
 *
 * @module dsh-pdf-workbench/exercise-textbook-link
 */

/** Reserved tab name shared with the client. */
export const TEXTBOOK_EXERCISES_TAB = '__textbook-exercises__'

/**
 * @param {string} sectionId - the exercise group's section id.
 * @returns {string} a filename-safe note link naming the unified viewer.
 */
export function textbookExerciseLink(sectionId) {
  return `${TEXTBOOK_EXERCISES_TAB}~${encodeURIComponent(String(sectionId ?? ''))}`
}

/** Whether a stored exercise-row link names the unified chapter viewer. */
export function isTextbookExerciseLink(link) {
  return typeof link === 'string' && link.startsWith(`${TEXTBOOK_EXERCISES_TAB}~`)
}
