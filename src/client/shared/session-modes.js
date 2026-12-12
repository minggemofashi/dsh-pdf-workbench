/**
 * What kind of session a chapter conversation is: extract / Q&A / exercise,
 * plus the always-available general one. The chat pane exposes only
 * `CHAT_SLOTS` (会话 / 答疑 / 习题), but the full list stays here because old
 * titles and records still parse through it.
 *
 * Data, not copy: `TITLE_MODE` is the word written into a session title and is
 * parsed back by `parseSessionTitle`; the labels live in the dictionaries.
 * @module dsh-pdf-workbench/client/shared/session-modes
 */

    /**
     * Session modes, in the order the chapter shows them.
     * @type {string[]}
     */
    const MODES = ['extract', 'qa', 'exercise', 'guide']

    /**
     * The always-available, purpose-free session type.
     * @type {string}
     */
    const GENERAL_MODE = 'general'

    /**
     * Every mode, general first.
     * @type {string[]}
     */
    const ALL_MODES = [GENERAL_MODE, ...MODES]

    /**
     * The conversations the chat pane offers, in picker order. `extract` and
     * `guide` are deliberately absent: 提取 is no longer a chat slot, and 导读
     * is the reader's chapter-note task. Their old sessions stay readable
     * elsewhere and still parse through `ALL_MODES` / `TITLE_MODE`.
     * @type {readonly string[]}
     */
    const CHAT_SLOTS = Object.freeze([GENERAL_MODE, 'qa', 'exercise'])

    /**
     * The slot a fresh chat opens on: Q&A is the common case.
     * @type {string}
     */
    const CHAT_DEFAULT_SLOT = 'qa'

    /**
     * The chat slot a mode belongs to. A mode outside `CHAT_SLOTS` (an old
     * `extract` / `guide` record, a stale picker value) falls back to the
     * default slot, so no caller can select a slot the pane no longer offers.
     * @param {string} mode - a session mode.
     * @returns {string} a `CHAT_SLOTS` member.
     */
    function chatSlotOf(mode) {
      return CHAT_SLOTS.includes(mode) ? mode : CHAT_DEFAULT_SLOT
    }

    /**
     * Types shown in the session panel; general is always present.
     * @type {ReadonlyArray<{ id: string, workflow: string }>}
     */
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

    /**
     * The mode word written into a session title (data, not UI copy).
     * @type {Record<string, string>}
     */
    const TITLE_MODE = { general: '会话', extract: '提取', qa: '答疑', exercise: '习题', guide: '导读' }

    /**
     * Answer tiers a Q&A session can be created with.
     * @type {string[]}
     */
    const SESSION_TIERS = ['quick', 'close', 'long']

    /**
     * The tier word written into a Q&A title after the mode (`答疑·精读（续 2）`).
     * Data, not UI copy: `parseSessionTitle` still reads the mode from the
     * prefix, so the tier can follow it without breaking the chapter binding.
     * @type {Record<string, string>}
     */
    const TIER_TITLE = { quick: '快答', close: '精读', long: '长文' }

export {
  MODES,
  GENERAL_MODE,
  ALL_MODES,
  CHAT_SLOTS,
  CHAT_DEFAULT_SLOT,
  chatSlotOf,
  SESSION_TYPES,
  sessionModesFor,
  TITLE_MODE,
  TIER_TITLE,
  SESSION_TIERS,
}
