/**
 * Question ids and the next free number in a chapter's list.
 * @module dsh-pdf-workbench/client/features/questions/ids
 */

    /**
     * A fresh question id. The Host only checks the shape; uniqueness keeps two
     * marks made in the same millisecond apart.
     * @returns {string} the id.
     */
    function createQuestionId() {
      return `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    }

    /**
     * The number the next default name (`疑问 N`) should take: the smallest
     * positive number no current mark is named with. A deleted mark therefore
     * gives its number back instead of leaving a gap that the next mark skips.
     * @param {object[]} questions - the chapter's marks.
     * @returns {number} the number to use.
     */
    function nextQuestionNumber(questions) {
      const used = new Set()
      for (const item of Array.isArray(questions) ? questions : []) {
        const match = /^疑问\s*(\d+)$/.exec(String(item !== null && item !== undefined ? item.name : ''))
        if (match !== null) used.add(Number(match[1]))
      }
      let number = 1
      while (used.has(number)) number += 1
      return number
    }

export {
  createQuestionId,
  nextQuestionNumber,
}
