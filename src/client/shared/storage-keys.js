/**
 * Every `localStorage` key this plugin owns.
 *
 * One table so a renamed or retired key is a one-line change and the guards
 * (`scripts/arch-snapshot.mjs` freezes the list) see the whole surface. Keys
 * ending in `:` are prefixes: the suffix identifies a book, session or shelf.
 * Event names live in `shared/events.js`.
 * @module dsh-pdf-workbench/client/shared/storage-keys
 */

    const SESSION_TIER_PREFIX = 'pdfdesk:tier:'
    const WORKFLOW_STORAGE = 'pdfdesk:workflow'
    const WORKSPACE_STORAGE = 'pdfdesk:workspace:'
    /**
     * The workbench layout (P0 §3.1): `version`, `defaultRatio` and one
     * `panes`/`ratio`/`focus` record per `book|code`. Not the same key as
     * `WORKSPACE_STORAGE` above, which remembers a chapter's DSH workspace.
     */
    const WORKSPACE_LAYOUT_KEY = 'pdfdesk:workspace'
    const SPLIT_SESSION_STORAGE = 'pdfdesk:split-session:'
    /** Whether the shelf shows whole, unsplit books. */
    const SHOW_WHOLE_KEY = 'pdfdesk:show-whole'
    /** Whether the shelf shows books split into chapters but named by hand. */
    const SHOW_LOOSE_KEY = 'pdfdesk:show-loose'
    /** Whether the shelf shows the study heat-map tile. Defaults to shown. */
    const SHELF_HEATMAP_KEY = 'pdfdesk:shelfHeatmap'
    /** The retired machine-wide heat-map label; still read as the fallback for libraries with no style yet. */
    const HEATMAP_LABEL_KEY = 'pdfdesk:heatmapLabel'
    /** Per-library heat-map style (label + palette), JSON; the suffix is the library id. */
    const HEATMAP_STYLE_PREFIX = 'pdfdesk:heatmap-style:'
    /** Whether the shelf offers the hidden-books entry. Defaults to shown. */
    const SHOW_HIDDEN_KEY = 'pdfdesk:showHidden'
    const SHELF_TOP_PREFIX = 'pdfdesk:shelf-top:'
    const WHOLE_ALWAYS_PREFIX = 'pdfdesk:whole-always:'
    const SHELF_ADD_PDF_PREFIX = 'pdfdesk:shelf-add-pdf-off:'
    const HOST_SESSION_KEY = 'pdfdesk:ai-session-host'
    const WIDTH_PREFIX = 'pdfdesk:width:'
    const MODE_KEY = 'pdfdesk:mode'
    const QUESTION_INJECT_KEY = 'pdfdesk:question-inject'
    /** Whether the journal add-on (pomodoro entry + heat-map note wall) is offered. Defaults to on. */
    const JOURNAL_ON_KEY = 'pdfdesk:journal-enabled'
    /** Cross-bundle pomodoro settings owned by dsh-study-clock; the settings tab reads/writes the same key. */
    const STUDY_CLOCK_SETTINGS_KEY = 'study-clock:settings'
    /** Reminder quotes shared with dsh-study-clock; JSON, both message lists in one key. */
    const CLOCK_MESSAGES_KEY = 'pdfdesk:clock-messages'
    const COVER_RECIPE_CACHE_KEY = 'pdfdesk:cover-cache:v3'
    const OVERLAY_REFLOW_PREFIX = 'pdfdesk:reflow:'
    const SHORTCUTS_KEY = 'pdfdesk:shortcuts'
    /** Colours saved from the custom-colour picker, JSON array (newest first). */
    const CUSTOM_COLORS_KEY = 'pdfdesk:customColors'
    /** Retired (P1.5b-2): the old blank pane's share. Kept so old data can be
     * recognized by tools; nothing reads it any more (the split starts 50/50). */
    const BLANK_SPLIT_KEY = 'pdfdesk:blankSplit'
    const HIGHLIGHT_WIDTH_KEY = 'pdfdesk:highlight-width'
    const NOTE_FONT_KEY = 'pdfdesk:note-font'
    const PLANE_MARGINS_KEY = 'pdfdesk:plane-margins'
    const PAPER_MODE_KEY = 'pdfdesk:paper-mode'
    const ENHANCE_KEY_PREFIX = 'pdfdesk:enhance:'
    const IMPORT_SPLIT_KEY = 'pdfdesk:import-split'
    const SPLIT_RESULT_KEY = 'pdfdesk:split-result'
    const AI_MODE_KEY = 'pdfdesk:ai-mode'
    const PAGE_CACHE_LIMIT_KEY = 'pdfdesk:page-cache-limit'
    const ENV_GUIDE_SEEN = 'pdfdesk:env-guide-seen'
    const TRANSLATE_SKIP_ASK = 'pdfdesk:translate-skip-ask'
    const TRANSLATE_AUTO_OVERLAY = 'pdfdesk:translate-auto-overlay'
    const TRANSLATE_TARGET = 'pdfdesk:translate-target'
    /** Whether a finished answer offers the preview-PDF button. */
    const PREVIEW_PDF_KEY = 'pdfdesk:preview-pdf'
    /** Whether deleting a non-PDF file is allowed in the artwork view. */
    const DELETE_NON_PDF_KEY = 'pdfdesk:delete-non-pdf'
    /** Which side of the stage the tool rail sits on (`left` | `right`). */
    const RAIL_SIDE_KEY = 'pdfdesk:rail-side'
    /** The hand-drawn (rough.js) line roughness the ink tools use. */
    const ROUGHNESS_KEY = 'pdfdesk:roughness'
    /** The last reader note the user closed; the suffix is the book and chapter. */
    const NOTE_CLOSED_PREFIX = 'pdfdesk:note-closed:'
    /** Whether the environment onboarding card has been dismissed. */
    const ENV_ONBOARDED_KEY = 'pdfdesk:env-onboarded'
    /** Whether the reader's diagnostics layer is switched on. */
    const DIAG_KEY = 'pdfdesk:diag'
    /** Whether the right column's toolbar is collapsed. */
    const SIDE_TOOLBAR_KEY = 'pdfdesk:side-toolbar'
    /** How many days the trash keeps a dropped book. */
    const STORAGE_KEEP_DAYS_KEY = 'pdfdesk:storage-keep-days'
    /** The generated-cover cache version marker. */
    const COVERS_KEY = 'pdfdesk:covers'
    /** Whether the trace ring prints to the console: store `'1'` here, then reload. */
    const DEBUG_KEY = 'pdfdesk:debug'

export {
  SESSION_TIER_PREFIX,
  WORKFLOW_STORAGE,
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
  WIDTH_PREFIX,
  MODE_KEY,
  QUESTION_INJECT_KEY,
  JOURNAL_ON_KEY,
  STUDY_CLOCK_SETTINGS_KEY,
  CLOCK_MESSAGES_KEY,
  COVER_RECIPE_CACHE_KEY,
  OVERLAY_REFLOW_PREFIX,
  SHORTCUTS_KEY,
  CUSTOM_COLORS_KEY,
  BLANK_SPLIT_KEY,
  HIGHLIGHT_WIDTH_KEY,
  NOTE_FONT_KEY,
  PLANE_MARGINS_KEY,
  PAPER_MODE_KEY,
  ENHANCE_KEY_PREFIX,
  IMPORT_SPLIT_KEY,
  SPLIT_RESULT_KEY,
  AI_MODE_KEY,
  PAGE_CACHE_LIMIT_KEY,
  ENV_GUIDE_SEEN,
  TRANSLATE_SKIP_ASK,
  TRANSLATE_AUTO_OVERLAY,
  TRANSLATE_TARGET,
  PREVIEW_PDF_KEY,
  DELETE_NON_PDF_KEY,
  RAIL_SIDE_KEY,
  ROUGHNESS_KEY,
  NOTE_CLOSED_PREFIX,
  ENV_ONBOARDED_KEY,
  DIAG_KEY,
  SIDE_TOOLBAR_KEY,
  STORAGE_KEEP_DAYS_KEY,
  COVERS_KEY,
  DEBUG_KEY,
}
