/**
 * Every `localStorage` key this plugin owns.
 *
 * One table so a renamed or retired key is a one-line change and the guards
 * (`scripts/arch-snapshot.mjs` freezes the list) see the whole surface. Keys
 * ending in `:` are prefixes: the suffix identifies a book, session or shelf.
 * Event names live in `shared/events.js`.
 * @module dsh-pdf-workbench/client/shared/storage-keys
 */

    /**
     * A session's answer tier (`quick` | `close` | `long`); the suffix is the
     * session id.
     * @type {string}
     */
    const SESSION_TIER_PREFIX = 'pdfdesk:tier:'

    /**
     * A chapter's DSH workspace target, JSON; the suffix is the library id.
     * @type {string}
     */
    const WORKSPACE_STORAGE = 'pdfdesk:workspace:'

    /**
     * The workbench layout (P0 §3.1): `version`, `defaultRatio` and one
     * `panes`/`ratio`/`focus` record per `book|code`. Not the same key as
     * `WORKSPACE_STORAGE` above, which remembers a chapter's DSH workspace.
     * @type {string}
     */
    const WORKSPACE_LAYOUT_KEY = 'pdfdesk:workspace'

    /**
     * The open split session, JSON; the suffix is the library id.
     * @type {string}
     */
    const SPLIT_SESSION_STORAGE = 'pdfdesk:split-session:'

    /**
     * Whether the shelf shows whole, unsplit books.
     * @type {string}
     */
    const SHOW_WHOLE_KEY = 'pdfdesk:show-whole'

    /**
     * Whether the shelf shows books split into chapters but named by hand.
     * @type {string}
     */
    const SHOW_LOOSE_KEY = 'pdfdesk:show-loose'

    /**
     * Whether the shelf shows the study heat-map tile. Defaults to shown.
     * @type {string}
     */
    const SHELF_HEATMAP_KEY = 'pdfdesk:shelfHeatmap'

    /**
     * The retired machine-wide heat-map label; still read as the fallback for
     * libraries with no style yet.
     * @type {string}
     */
    const HEATMAP_LABEL_KEY = 'pdfdesk:heatmapLabel'

    /**
     * Per-library heat-map style (label + palette), JSON; the suffix is the
     * library id.
     * @type {string}
     */
    const HEATMAP_STYLE_PREFIX = 'pdfdesk:heatmap-style:'

    /**
     * Whether the shelf offers the hidden-books entry. Defaults to shown.
     * @type {string}
     */
    const SHOW_HIDDEN_KEY = 'pdfdesk:showHidden'

    /**
     * The top-card order of one shelf, JSON; the suffix is `<libraryId>:<group>`.
     * @type {string}
     */
    const SHELF_TOP_PREFIX = 'pdfdesk:shelf-top:'

    /**
     * The book ids always shown whole, JSON; the suffix is the library id.
     * @type {string}
     */
    const WHOLE_ALWAYS_PREFIX = 'pdfdesk:whole-always:'

    /**
     * The book ids whose add-PDF tile is hidden, JSON; the suffix is the
     * library id.
     * @type {string}
     */
    const SHELF_ADD_PDF_PREFIX = 'pdfdesk:shelf-add-pdf-off:'

    /** `'1'` when AI sessions are kept in the host session rather than the library. */
    const HOST_SESSION_KEY = 'pdfdesk:ai-session-host'

    /**
     * The Workspace last selected on the general-conversation store page.
     * A plain Workspace id; absent means the user still has to choose.
     * @type {string}
     */
    const GENERAL_WORKSPACE_KEY = 'pdfdesk:general-workspace'

    /**
     * One book's reader pane width, JSON; the suffix is the book id.
     * @type {string}
     */
    const WIDTH_PREFIX = 'pdfdesk:width:'

    /** The reading mode shared by every book (`single` | `continuous`). */
    const MODE_KEY = 'pdfdesk:mode'

    /**
     * One chapter's chat composer drafts, JSON `{ [mode]: text }` — one entry
     * per chapter, no book-wide list; the suffix is `book|code`. Empty texts
     * are dropped before writing, so a chapter with nothing unsent has `{}`.
     * @type {string}
     */
    const CHAT_DRAFT_STORAGE = 'pdfdesk:chat:draft:'

    /**
     * The conversation each chapter was last on (its chat slot and its
     * session), JSON `{ v: 1, chapters: { '<book>|<code>': { slot,
     * sessionId } } }`, the last used chapter at the end of the map.
     * `shared/chat-last.js` is the only reader and writer.
     * @type {string}
     */
    const CHAT_LAST_KEY = 'pdfdesk:chat-last'

    /**
     * Whether the journal add-on (pomodoro entry + heat-map note wall) is
     * offered. Defaults to on.
     * @type {string}
     */
    const JOURNAL_ON_KEY = 'pdfdesk:journal-enabled'

    /**
     * Cross-bundle pomodoro settings owned by dsh-study-clock; the settings tab
     * reads/writes the same key.
     * @type {string}
     */
    const STUDY_CLOCK_SETTINGS_KEY = 'study-clock:settings'

    /**
     * Reminder quotes shared with dsh-study-clock; JSON, both message lists in
     * one key.
     * @type {string}
     */
    const CLOCK_MESSAGES_KEY = 'pdfdesk:clock-messages'

    /** The generated-cover recipe cache, JSON (`v3` schema). */
    const COVER_RECIPE_CACHE_KEY = 'pdfdesk:cover-cache:v3'

    /**
     * One chapter's overlay reflow, JSON; the suffix is `<bookId>:<code>`
     * (both URI-encoded).
     * @type {string}
     */
    const OVERLAY_REFLOW_PREFIX = 'pdfdesk:reflow:'

    /** The keyboard bindings, JSON (`version` + `bindings`). */
    const SHORTCUTS_KEY = 'pdfdesk:shortcuts'

    /**
     * Colours saved from the custom-colour picker, JSON array (newest first).
     * @type {string}
     */
    const CUSTOM_COLORS_KEY = 'pdfdesk:customColors'

    /**
     * Retired (P1.5b-2): the old blank pane's share. Kept so old data can be
     * recognized by tools; nothing reads it any more (the split starts 50/50).
     * @type {string}
     */
    const BLANK_SPLIT_KEY = 'pdfdesk:blankSplit'

    /** The remembered highlighter width, in CSS pixels. */
    const HIGHLIGHT_WIDTH_KEY = 'pdfdesk:highlight-width'

    /**
     * The pen's stroke width and the eraser's pad size, JSON
     * `{ penWidth, eraseSize }`. One record for both fields: the reader and the
     * right-column preview read and write the same two numbers, so the pen is
     * the same in either pane and survives a remount. `settings/ink-style.js`
     * owns the ranges and clamps whatever it reads.
     * @type {string}
     */
    const INK_STYLE_KEY = 'pdfdesk:ink-style'

    /** The key of {@link NOTE_FONTS} the note editor should start with. */
    const NOTE_FONT_KEY = 'pdfdesk:note-font'

    /** The last note-text font size the user chose (a number string, 12–48). */
    const NOTE_SIZE_KEY = 'pdfdesk:note-size'

    /**
     * The shared plane's `left`/`right`/`top`/`bottom` margins, JSON, in page
     * units.
     */
    const PLANE_MARGINS_KEY = 'pdfdesk:plane-margins'

    /** Whether paper inversion is on (`'1'` | `'0'`). */
    const PAPER_MODE_KEY = 'pdfdesk:paper-mode'

    /**
     * Which reading layout the mindmap uses (`focus` = C 聚焦图谱, the
     * default; `rail` = A 轨道图). Light/dark never lives here — it follows
     * the DSH theme.
     * @type {string}
     */
    const MINDMAP_STYLE_KEY = 'pdfdesk:mindmap-style'

    /**
     * One chapter's paper-enhancement level; the suffix is `<bookId>:<code>`
     * (both URI-encoded).
     * @type {string}
     */
    const ENHANCE_KEY_PREFIX = 'pdfdesk:enhance:'

    /** The remembered answer to "split it now?" after an import (`ask` | `split` | `later`). */
    const IMPORT_SPLIT_KEY = 'pdfdesk:import-split'

    /** The last split result, JSON, so the wizard can show it again. */
    const SPLIT_RESULT_KEY = 'pdfdesk:split-result'

    /** How many rendered pages the reader caches, as a number string. */
    const PAGE_CACHE_LIMIT_KEY = 'pdfdesk:page-cache-limit'

    /** The environment-guide steps the reader has seen, JSON array. */
    const ENV_GUIDE_SEEN = 'pdfdesk:env-guide-seen'

    /** Whether the "ask before translating" step is skipped (`'1'` | `'0'`). */
    const TRANSLATE_SKIP_ASK = 'pdfdesk:translate-skip-ask'

    /** Whether a finished translation opens its overlay automatically. Defaults to on. */
    const TRANSLATE_AUTO_OVERLAY = 'pdfdesk:translate-auto-overlay'

    /** The translation target language: `en` or `zh`. */
    const TRANSLATE_TARGET = 'pdfdesk:translate-target'

    /**
     * The translation view the reader and the right-column preview both open
     * with: `crop` (box reveal), `overlay` (whole-page cover) or `dual`
     * (bilingual). The two entries read and write it through
     * {@link readTranslateMode} / {@link writeTranslateMode}, so whichever one
     * was used last is where the next visit starts.
     * @type {string}
     */
    const TRANSLATE_MODE = 'pdfdesk:translate-mode'

    /**
     * The only values {@link TRANSLATE_MODE} may hold. Anything else is treated
     * as no memory, never as a guess.
     * @type {string[]}
     */
    const TRANSLATE_MODES = ['crop', 'overlay', 'dual']

    /**
     * Whether a finished answer offers the preview-PDF button.
     * @type {string}
     */
    const PREVIEW_PDF_KEY = 'pdfdesk:preview-pdf'

    /**
     * Whether deleting a non-PDF file is allowed in the artwork view.
     * @type {string}
     */
    const DELETE_NON_PDF_KEY = 'pdfdesk:delete-non-pdf'

    /**
     * Which side of the stage the tool rail sits on (`left` | `right`).
     * @type {string}
     */
    const RAIL_SIDE_KEY = 'pdfdesk:rail-side'

    /**
     * The hand-drawn (rough.js) line roughness the ink tools use.
     * @type {string}
     */
    const ROUGHNESS_KEY = 'pdfdesk:roughness'

    /**
     * The last reader note the user closed; the suffix is the book and chapter.
     * @type {string}
     */
    const NOTE_CLOSED_PREFIX = 'pdfdesk:note-closed:'

    /**
     * Whether the environment onboarding card has been dismissed.
     * @type {string}
     */
    const ENV_ONBOARDED_KEY = 'pdfdesk:env-onboarded'

    /**
     * Whether the reader's diagnostics layer is switched on.
     * @type {string}
     */
    const DIAG_KEY = 'pdfdesk:diag'

    /**
     * Whether the right column's toolbar is collapsed.
     * @type {string}
     */
    const SIDE_TOOLBAR_KEY = 'pdfdesk:side-toolbar'

    /**
     * Whether reading downward may hide the plugin's top chrome automatically
     * (`'1'` | `'0'`, default on). The settings reading tab owns the switch.
     * @type {string}
     */
    const CHROME_AUTO_HIDE_KEY = 'pdfdesk:chrome-auto-hide'

    /**
     * How many days the trash keeps a dropped book.
     * @type {string}
     */
    const STORAGE_KEEP_DAYS_KEY = 'pdfdesk:storage-keep-days'

    /**
     * The generated-cover cache version marker.
     * @type {string}
     */
    const COVERS_KEY = 'pdfdesk:covers'

    /**
     * What a new session should default to delivering: `chat` (answer in the
     * conversation only), `html` (ship the HTML product) or `both`, which is
     * also what a profile with no value reads. `settings/prefs.js` owns the
     * three names; the session seed is the only reader of the result.
     * @type {string}
     */
    const OUTPUT_MODE_KEY = 'pdfdesk:output'

    /**
     * Whether the trace ring prints to the console: store `'1'` here, then reload.
     * @type {string}
     */
    const DEBUG_KEY = 'pdfdesk:debug'

    /**
     * The translation view to reopen with: one of {@link TRANSLATE_MODES}, or
     * `''` when nothing (or nothing this build knows) was remembered. The
     * whitelist lives here, not at the two call sites, so the reader and the
     * preview can never disagree about what a stored value means.
     * @returns {'' | 'crop' | 'overlay' | 'dual'} the remembered mode.
     */
    function readTranslateMode() {
      try {
        const raw = window.localStorage.getItem(TRANSLATE_MODE) ?? ''
        return TRANSLATE_MODES.includes(raw) ? /** @type {'crop' | 'overlay' | 'dual'} */ (raw) : ''
      } catch {
        return ''
      }
    }

    /**
     * Remember one translation view. Closing a view is not a view, so an empty
     * or unknown value writes nothing and the last real pick stays.
     * @param {string} mode - `crop`, `overlay` or `dual`.
     * @returns {void}
     */
    function writeTranslateMode(mode) {
      if (!TRANSLATE_MODES.includes(mode)) return
      try {
        window.localStorage.setItem(TRANSLATE_MODE, mode)
      } catch {
        // storage unavailable: the pick lasts for this visit
      }
    }

export {
  SESSION_TIER_PREFIX,
  WORKSPACE_STORAGE,
  WORKSPACE_LAYOUT_KEY,
  SPLIT_SESSION_STORAGE,
  SHOW_WHOLE_KEY,
  SHOW_LOOSE_KEY,
  SHELF_HEATMAP_KEY,
  HEATMAP_LABEL_KEY,
  HEATMAP_STYLE_PREFIX,
  SHOW_HIDDEN_KEY,
  SHELF_TOP_PREFIX,
  WHOLE_ALWAYS_PREFIX,
  SHELF_ADD_PDF_PREFIX,
  HOST_SESSION_KEY,
  GENERAL_WORKSPACE_KEY,
  WIDTH_PREFIX,
  MODE_KEY,
  CHAT_DRAFT_STORAGE,
  CHAT_LAST_KEY,
  JOURNAL_ON_KEY,
  STUDY_CLOCK_SETTINGS_KEY,
  CLOCK_MESSAGES_KEY,
  COVER_RECIPE_CACHE_KEY,
  OVERLAY_REFLOW_PREFIX,
  SHORTCUTS_KEY,
  CUSTOM_COLORS_KEY,
  BLANK_SPLIT_KEY,
  HIGHLIGHT_WIDTH_KEY,
  INK_STYLE_KEY,
  NOTE_FONT_KEY,
  NOTE_SIZE_KEY,
  PLANE_MARGINS_KEY,
  PAPER_MODE_KEY,
  MINDMAP_STYLE_KEY,
  ENHANCE_KEY_PREFIX,
  IMPORT_SPLIT_KEY,
  SPLIT_RESULT_KEY,
  PAGE_CACHE_LIMIT_KEY,
  ENV_GUIDE_SEEN,
  TRANSLATE_SKIP_ASK,
  TRANSLATE_AUTO_OVERLAY,
  TRANSLATE_TARGET,
  TRANSLATE_MODE,
  TRANSLATE_MODES,
  readTranslateMode,
  writeTranslateMode,
  PREVIEW_PDF_KEY,
  DELETE_NON_PDF_KEY,
  RAIL_SIDE_KEY,
  ROUGHNESS_KEY,
  NOTE_CLOSED_PREFIX,
  ENV_ONBOARDED_KEY,
  DIAG_KEY,
  SIDE_TOOLBAR_KEY,
  CHROME_AUTO_HIDE_KEY,
  STORAGE_KEEP_DAYS_KEY,
  COVERS_KEY,
  OUTPUT_MODE_KEY,
  DEBUG_KEY,
}
