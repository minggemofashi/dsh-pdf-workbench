/**
 * The chat pane's local guard decisions (boss 2026-12-12 22:1x).
 *
 * Four small rules that are pinned by tests instead of by a render:
 *
 *   1. the 答疑 gate — only a non-empty 答疑 draft that has not been confirmed
 *      is classified before it is sent;
 *   2. the 习题 preset — one bubble asking to solve the whole chapter, only in
 *      an empty, settled 习题 conversation that this mount has not answered or
 *      refused yet;
 *   3. the prefix gate's centered CTA — the 建立前缀与 OCR card replaces the
 *      assistant placeholder only while the chapter really has no usable
 *      prefix; a ready chapter's session failures keep the old bubble;
 *   4. the automatic slot session — the pane creates the active slot's
 *      conversation itself once the prefix is ready, one attempt per
 *      `${chatKey}|${slot}` and mount.
 *
 * Nothing here touches storage, history or the network: the pane owns the
 * effects and the text, these functions only answer the questions.
 * @module dsh-pdf-workbench/client/features/chat/guard
 */

    /** The slot the exercise gate protects. */
    const GUARD_SLOT = 'qa'

    /** The slot the preset belongs to. */
    const EXERCISE_SLOT = 'exercise'

    /** The suffix of one chapter's preset memory key. */
    const EXERCISE_PRESET_SUFFIX = 'exercise'

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** A plain object, or {} for anything else. */
    function recordOf(value) {
      return value !== null && typeof value === 'object' ? value : {}
    }

    /**
     * Whether a draft must be classified before it is sent.
     *
     * Only 答疑 is gated: 习题 exists to solve exercises and the other legacy
     * modes are not conversations this guard owns. An empty draft never leaves
     * the composer, and `bypass` is the one confirmed continuation (the guard's
     * own 是的 button, the 习题 preset), which must not ask a second time.
     * @param {{ slot?: unknown, text?: unknown, bypass?: unknown }} input - the slot, the draft and the confirmation flag.
     * @returns {boolean} true when the pane must ask the Host first.
     */
    function chatGuardNeeded(input) {
      const state = recordOf(input)
      if (textOf(state.slot) !== GUARD_SLOT) return false
      if (textOf(state.text) === '') return false
      return state.bypass !== true
    }

    /**
     * Whether the local 「你确定要我解题吗」 bubble is on screen. The stored
     * text is what the classifier read; a cleared text hides the bubble, and a
     * slot switch drops it (the question belonged to the 答疑 conversation).
     * @param {{ slot?: unknown, text?: unknown }} input - the slot and the guarded draft.
     * @returns {boolean} true when the bubble renders.
     */
    function chatGuardVisible(input) {
      const state = recordOf(input)
      return textOf(state.slot) === GUARD_SLOT && textOf(state.text) !== ''
    }

    /**
     * The refusal key of one chapter's 习题 preset.
     *
     * The memory is per mount (the pane keeps it in a ref), so the key only has
     * to name the chapter and the slot; an empty chapter reads as '' and is
     * never stored.
     * @param {unknown} chatKey - `${bookId}|${code}`.
     * @returns {string} the key, or '' when the chapter is unknown.
     */
    function exercisePresetKey(chatKey) {
      const key = textOf(chatKey)
      return key === '' ? '' : `${key}|${EXERCISE_PRESET_SUFFIX}`
    }

    /**
     * Whether the 习题 preset bubble shows.
     *
     * It appears only in a 习题 slot whose conversation is retained and still
     * empty (`ready`), is not answering (`running`) or sending (`busy`), and
     * that this mount has not refused. A number that is missing or not finite
     * reads as an empty conversation: a preset is harmless, a stuck one is not.
     * @param {{ slot?: unknown, ready?: unknown, running?: unknown, busy?: unknown, messageCount?: unknown, refused?: unknown }} input - the slot's state.
     * @returns {boolean} true when the bubble renders.
     */
    function exercisePresetVisible(input) {
      const state = recordOf(input)
      if (textOf(state.slot) !== EXERCISE_SLOT) return false
      if (state.ready !== true) return false
      if (state.running === true || state.busy === true) return false
      if (state.refused === true) return false
      const count = typeof state.messageCount === 'number' && Number.isFinite(state.messageCount)
        ? state.messageCount
        : 0
      return count <= 0
    }

    /**
     * Whether the prefix gate is the centered 建立前缀与 OCR card.
     *
     * The CTA is about the chapter's shared prefix, so it owns `prefix` (no
     * usable manifest), a build while the manifest is not ready, and a retry
     * of either. A *ready* chapter creates only a slot branch: its `building`
     * is the session create and its failed `session` retry stays the old
     * assistant placeholder, or the card would claim to build a prefix that
     * already exists.
     * @param {unknown} action - a {@link module:./prefix.js~chatPrefixAction} result.
     * @param {{ ready?: unknown, failureKind?: unknown }} [options] - whether the chapter prefix is ready and what the recorded failure was.
     * @returns {boolean} true when the gate renders the card.
     */
    function chatPrefixCtaVisible(action, options) {
      const state = recordOf(options)
      const kind = textOf(action)
      if (kind === 'prefix') return true
      if (kind === 'building') return state.ready !== true
      if (kind === 'retry') return textOf(state.failureKind) !== 'session'
      return false
    }

    /**
     * Whether the pane creates the active slot's session by itself.
     *
     * `session` is the prefix action that means "the chapter is ready and this
     * slot has no conversation" — the pane answers it instead of waiting for a
     * click. One attempt per chapter|slot and mount: `attempted` is written
     * before the async create, so a re-render during the build cannot start a
     * second one. A build already in flight (`building`), a running turn or a
     * send in flight and an explicitly unchosen workspace (`hasWorkspace: false`)
     * all hold the automatic create back; the composer's own button stays.
     * @param {{ action?: unknown, building?: unknown, running?: unknown, sending?: unknown, attempted?: unknown, hasWorkspace?: unknown }} input - the gate state.
     * @returns {boolean} true when the effect should create the session.
     */
    function chatAutoSessionWanted(input) {
      const state = recordOf(input)
      if (textOf(state.action) !== 'session') return false
      if (state.building === true || state.running === true || state.sending === true) return false
      if (state.attempted === true) return false
      return state.hasWorkspace !== false
    }

export {
  GUARD_SLOT,
  EXERCISE_SLOT,
  chatAutoSessionWanted,
  chatGuardNeeded,
  chatGuardVisible,
  chatPrefixCtaVisible,
  exercisePresetKey,
  exercisePresetVisible,
}
