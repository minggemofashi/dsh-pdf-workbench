/**
 * What kind of session a chapter conversation is: extract / Q&A / exercise,
 * plus the always-available general one.
 *
 * Data, not copy: `TITLE_MODE` is the word written into a session title and is
 * parsed back by `parseSessionTitle`; the labels live in the dictionaries.
 * @module dsh-pdf-workbench/client/shared/session-modes
 */

    /** Session modes, in the order the chapter shows them. */
    const MODES = ['extract', 'qa', 'exercise', 'guide']

    /** The always-available, purpose-free session type. */
    const GENERAL_MODE = 'general'

    const ALL_MODES = [GENERAL_MODE, ...MODES]

    /** Types shown in the session panel; general is always present. */
    const SESSION_TYPES = Object.freeze([
      { id: GENERAL_MODE, workflow: '' },
      { id: 'extract', workflow: 'math' },
      { id: 'qa', workflow: 'math' },
      { id: 'exercise', workflow: 'math' },
      { id: 'guide', workflow: 'math' },
    ])

    /**
     * Session types available for one workflow.
     * @param {string} workflow - active workflow id, or '' for general.
     * @returns {string[]} type ids.
     */
    function sessionModesFor(workflow) {
      return SESSION_TYPES.filter(item => item.workflow === '' || item.workflow === workflow).map(item => item.id)
    }

    /** The mode word written into a session title (data, not UI copy). */
    const TITLE_MODE = { general: '会话', extract: '提取', qa: '答疑', exercise: '习题', guide: '导读' }

    /** Answer tiers a Q&A session can be created with. */
    const SESSION_TIERS = ['quick', 'close', 'long']

    /**
     * The tier word written into a Q&A title after the mode (`答疑·精读（续 2）`).
     * Data, not UI copy: `parseSessionTitle` still reads the mode from the
     * prefix, so the tier can follow it without breaking the chapter binding.
     */
    const TIER_TITLE = { quick: '快答', close: '精读', long: '长文' }

export {
  MODES,
  GENERAL_MODE,
  ALL_MODES,
  SESSION_TYPES,
  sessionModesFor,
  TITLE_MODE,
  TIER_TITLE,
  SESSION_TIERS,
}
