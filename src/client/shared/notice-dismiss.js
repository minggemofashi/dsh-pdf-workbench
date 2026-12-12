/**
 * When a note line is a new message and when it is the same one arriving again.
 * A translation poll, a restored chapter and a second completion event all pass
 * the text that is already on the line; only a genuinely different text may
 * reopen a bar the reader closed.
 * @module dsh-pdf-workbench/client/shared/notice-dismiss
 */

    /**
     * Whether a note line has to be re-armed for `next` — shown as a fresh
     * message, its dismissal cleared and its text stored again.
     *
     * Re-arming is only right for a text the reader has not already settled on:
     * an empty text shows nothing at all, and the same text is an echo (a poll
     * tick, a restore, a second "done"), so the dismissal that hides it must
     * survive.
     * @param {string} previous - the text the line last settled on.
     * @param {string} next - the text about to be shown.
     * @returns {boolean} true when the text changed and is not empty.
     */
    function noteNeedsRearm(previous, next) {
      const before = previous === null || previous === undefined ? '' : String(previous)
      const after = next === null || next === undefined ? '' : String(next)
      return after !== '' && after !== before
    }

export {
  noteNeedsRearm,
}
