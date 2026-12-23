/**
 * The in-memory clipboard for one PDF region cut out by the reader.
 *
 * The reader owns the selection, the crop and the encoding; this module is
 * only the hand-off to the blank sheet. The page is never written to disk here:
 * a paste reads the current clip, turns it into an ordinary `image` element and
 * lets the sheet's normal debounced save store it. Keeping the hand-off in one
 * module lets the reader and every mounted blank pane share the same clip
 * without adding a cross-package event or a storage key.
 *
 * @module dsh-pdf-workbench/client/features/blanks/snip-clipboard
 */

/** The latest copied region, or null. Never serialized; refreshed each visit. */
let current = null

/**
 * Remember one copied region.
 *
 * The clip is copied shallowly so a later mutation of the caller's object
 * cannot change what a paste reads. Validation and encoding belong to the
 * reader's crop path and the blank's `image` sanitizer, not here.
 *
 * @param {{ src?: unknown, width?: unknown, height?: unknown, page?: unknown, book?: unknown, code?: unknown } | null} clip - the copied region.
 * @returns {{ src?: unknown, width?: unknown, height?: unknown, page?: unknown, book?: unknown, code?: unknown } | null} what is now stored.
 */
function setSnipClip(clip) {
  current = clip !== null && typeof clip === 'object' ? { ...clip } : null
  return getSnipClip()
}

/**
 * Read the latest copied region.
 * @returns {{ src?: unknown, width?: unknown, height?: unknown, page?: unknown, book?: unknown, code?: unknown } | null} a copy of the clip, or null.
 */
function getSnipClip() {
  return current === null ? null : { ...current }
}

/**
 * Forget the copied region (used when a clip is consumed or a test resets the
 * module). A paste never clears the clip on its own: one copied region can be
 * pasted more than once.
 * @returns {void}
 */
function clearSnipClip() {
  current = null
}

export {
  setSnipClip,
  getSnipClip,
  clearSnipClip,
}
