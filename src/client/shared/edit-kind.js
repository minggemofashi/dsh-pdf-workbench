/**
 * Which kind of edit a chapter last saw. One chapter is edited by the ink layer
 * and by the question layer, and undo must not mix the two stacks, so both
 * write the same marker.
 * @module dsh-pdf-workbench/client/shared/edit-kind
 */

    /**
     * The last kind of edit per chapter, so undo knows which stack to use.
     * @type {Map<string, 'ink'|'question'>}
     */
    const chapterEditKind = new Map()

    /**
     * @param {string} key - chapter key.
     * @param {'ink'|'question'} kind - what was edited last.
     * @returns {void}
     */
    function markEditKind(key, kind) {
      chapterEditKind.set(key, kind)
    }

export {
  chapterEditKind,
  markEditKind,
}
