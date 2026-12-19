/**
 * Every window event this plugin sends or listens for.
 *
 * Two families:
 *
 *   - `pdfdesk:*` — this plugin's own surfaces talking to each other: the
 *     workbench, the right-column preview, the journal seat in the shell
 *     overlay, and the pomodoro capsule;
 *   - `study-clock:hello` — the pomodoro capsule's greeting, answered by the
 *     journal bridge so that capsule can open the journal from any page.
 *
 * Names are cross-bundle contract like the route paths: register one here
 * instead of spelling it at the call site.
 * @module dsh-pdf-workbench/client/shared/events
 */

    /**
     * Highlighter width changed on one surface; the other re-reads it.
     * @type {string}
     */
    const HIGHLIGHT_WIDTH_EVENT = 'pdfdesk:highlight-width'

    /**
     * Paper inversion changed on one surface; the other re-reads it.
     * @type {string}
     */
    const PAPER_MODE_EVENT = 'pdfdesk:paper-mode'

    /**
     * A chapter's paper-enhancement level changed in the other surface.
     * @type {string}
     */
    const ENHANCE_EVENT = 'pdfdesk:enhance'

    /**
     * A shelf's heatmap label changed (the heatmap dialog writes it).
     * @type {string}
     */
    const HEATMAP_LABEL_EVENT = 'pdfdesk:heatmap-label'

    /**
     * The pomodoro capsule asks the shell overlay to open the journal.
     * @type {string}
     */
    const OPEN_JOURNAL_EVENT = 'pdfdesk:open-journal'

    /**
     * The journal bridge answers the capsule's hello, which shows its entry.
     * @type {string}
     */
    const JOURNAL_READY_EVENT = 'pdfdesk:journal-ready'

    /**
     * The journal add-on was switched off; the capsule drops its 感悟 entry
     * without waiting for a reload (switching it back on re-sends the hello).
     * @type {string}
     */
    const JOURNAL_DISABLED_EVENT = 'pdfdesk:journal-disabled'

    /**
     * The pomodoro capsule announces itself; the journal bridge answers.
     * @type {string}
     */
    const STUDY_CLOCK_HELLO = 'study-clock:hello'

    /**
     * The settings tab wrote the pomodoro preferences; the capsule re-reads them.
     * @type {string}
     */
    const STUDY_CLOCK_SETTINGS_EVENT = 'study-clock:settings-changed'

    /**
     * The message editor wrote the reminder quotes; the capsule re-reads them.
     * @type {string}
     */
    const STUDY_CLOCK_MESSAGES_EVENT = 'study-clock:messages-changed'

    /**
     * A note/exercise page's 给简单题 button reached the page layer; the chat
     * pane picks the request up (the page broadcasts one CustomEvent).
     * @type {string}
     */
    const HTML_ACTION_EVENT = 'pdfdesk:html-action'

    /**
     * A blank sheet's marks changed; the blank list re-reads it.
     * @type {string}
     */
    const BLANKS_CHANGED_EVENT = 'pdfdesk:blanks-changed'

    /**
     * A 疑问 mark announced itself; a chat pane already open on that chapter's
     * 答疑 slot appends the text to its draft (nobody listening = nothing
     * happens, and the announcer writes no composer).
     * @type {string}
     */
    const QUESTION_INJECT_EVENT = 'pdfdesk:question-inject'

    /**
     * A note page's companion-registered action was pressed. The workbench
     * forwards the act with its chapter and card text; the optional companion
     * owns everything that happens next.
     * @type {string}
     */
    const EXTENSION_ACTION_EVENT = 'pdfdesk:extension-action'

    /**
     * A companion wrote a note block through the notebook route; an open note
     * page for that chapter drops its cached HTML and reads it again.
     * @type {string}
     */
    const NOTEBOOK_CHANGED_EVENT = 'pdfdesk:notebook-changed'

    /**
     * The old solving chain wrote answers for a chapter (the existing
     * `exercise-page` solutions route). A mounted 课本习题 html tab re-reads its
     * cached page so the new answers appear without a manual refresh. Emitted
     * only after the write succeeded; the payload is `{ bookId, code }`.
     * @type {string}
     */
    const CHAPTER_EXERCISES_CHANGED_EVENT = 'pdfdesk:chapter-exercises-changed'

/**
 * Every name this bundle and the pomodoro capsule exchange, in one list.
 *
 * Phase 4 of the 2026-12 refactor: a cross-bundle event is a contract like a
 * route path, so it is registered here instead of being spelled at the call
 * site. `test/events.test.mjs` fails when a literal event name appears in the
 * client source without a row here, or when two rows share a name.
 * @type {readonly string[]}
 */
export const CROSS_BUNDLE_EVENTS = Object.freeze([
  HIGHLIGHT_WIDTH_EVENT,
  PAPER_MODE_EVENT,
  ENHANCE_EVENT,
  HEATMAP_LABEL_EVENT,
  OPEN_JOURNAL_EVENT,
  JOURNAL_READY_EVENT,
  JOURNAL_DISABLED_EVENT,
  STUDY_CLOCK_HELLO,
  STUDY_CLOCK_SETTINGS_EVENT,
  STUDY_CLOCK_MESSAGES_EVENT,
  HTML_ACTION_EVENT,
  BLANKS_CHANGED_EVENT,
  QUESTION_INJECT_EVENT,
  EXTENSION_ACTION_EVENT,
  NOTEBOOK_CHANGED_EVENT,
  CHAPTER_EXERCISES_CHANGED_EVENT,
])

export {
  HIGHLIGHT_WIDTH_EVENT,
  PAPER_MODE_EVENT,
  ENHANCE_EVENT,
  HEATMAP_LABEL_EVENT,
  OPEN_JOURNAL_EVENT,
  JOURNAL_READY_EVENT,
  JOURNAL_DISABLED_EVENT,
  STUDY_CLOCK_HELLO,
  STUDY_CLOCK_SETTINGS_EVENT,
  STUDY_CLOCK_MESSAGES_EVENT,
  BLANKS_CHANGED_EVENT,
  HTML_ACTION_EVENT,
  QUESTION_INJECT_EVENT,
  EXTENSION_ACTION_EVENT,
  NOTEBOOK_CHANGED_EVENT,
  CHAPTER_EXERCISES_CHANGED_EVENT,
}
