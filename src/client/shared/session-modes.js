/**
 * What kind of session a chapter conversation is: extract / Q&A / exercise,
 * plus the legacy general one. The chat pane exposes only `CHAT_SLOTS`
 * (答疑 / 习题); 会话 was merged into 答疑, so a general record reads as the
 * Q&A slot. The full list stays here because old titles and records still
 * parse through it.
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
     * The conversations the chat pane offers, in picker order. `general` is
     * deliberately absent: 会话 was merged into 答疑, and no new general session
     * is created. Its old sessions fold into the Q&A slot through
     * `chatSlotOf`. `extract` and `guide` are absent too: 提取 is no longer a
     * chat slot, and 导读 is the reader's chapter-note task. Their old sessions
     * stay readable and still parse through `ALL_MODES` / `TITLE_MODE`.
     * @type {readonly string[]}
     */
    const CHAT_SLOTS = Object.freeze(['qa', 'exercise'])

    /**
     * The slot a fresh chat opens on: Q&A is the common case.
     * @type {string}
     */
    const CHAT_DEFAULT_SLOT = 'qa'

    /**
     * The chat slot a mode belongs to. A mode outside `CHAT_SLOTS` (an old
     * `general` / `extract` / `guide` record, a stale picker value) falls back
     * to the default slot, so no caller can select a slot the pane no longer
     * offers and an old 会话 conversation keeps showing in 答疑.
     * @param {string} mode - a session mode.
     * @returns {string} a `CHAT_SLOTS` member.
     */
    function chatSlotOf(mode) {
      return CHAT_SLOTS.includes(mode) ? mode : CHAT_DEFAULT_SLOT
    }

    /**
     * Types shown in the session panel; the legacy general entry stays in the
     * table so old titles keep a type, even though it is no longer offered.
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
     *
     * N7b merged 会话(general) into 答疑, so the general workflow — the default
     * one — offers the two chat slots instead of a 会话 group. The math
     * workflow keeps listing the legacy types (`SESSION_TYPES` is not shrunk;
     * old records still parse) and its callers intersect with `CHAT_SLOTS`.
     * @param {string} workflow - active workflow id, or '' for general.
     * @returns {string[]} type ids.
     */
    function sessionModesFor(workflow) {
      const active = typeof workflow === 'string' ? workflow : ''
      if (active === '') return [...CHAT_SLOTS]
      return SESSION_TYPES.filter(item => item.workflow === '' || item.workflow === active).map(item => item.id)
    }

    /**
     * The mode word written into a session title (data, not UI copy).
     * @type {Record<string, string>}
     */
    const TITLE_MODE = { general: '会话', extract: '提取', qa: '答疑', exercise: '习题', guide: '导读' }

    /**
     * Answer tiers a Q&A session can be created with. Empty since 2026-12-13:
     * the three tiers were merged into the one 答疑 answer, so a new session
     * never picks one. Nothing that reads old data may use this list — old
     * titles and old `pdfdesk:tier:` values still resolve through `TIER_TITLE`
     * / `KNOWN_TIERS`; being empty is what stops a new tier being written.
     * @type {readonly string[]}
     */
    const SESSION_TIERS = Object.freeze([])

    /**
     * The tier word written into a Q&A title after the mode (`答疑·精读（续 2）`).
     * Data, not UI copy: `parseSessionTitle` still reads the mode from the
     * prefix, so the tier can follow it without breaking the chapter binding.
     * @type {Record<string, string>}
     */
    const TIER_TITLE = { quick: '快答', close: '精读', long: '长文' }

    /**
     * Every tier that was ever written, in the order `TIER_TITLE` lists them.
     * Read side only: `readSessionTier` and `recordTier` still decode a stored
     * tier and an old title (`答疑·精读（续 2）`), while `SESSION_TIERS` decides
     * what a new session may pick.
     * @type {readonly string[]}
     */
    const KNOWN_TIERS = Object.freeze(Object.keys(TIER_TITLE))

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
  KNOWN_TIERS,
  SESSION_TIERS,
}
