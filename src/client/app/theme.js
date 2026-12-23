/**
 * The plugin's stylesheet. It is injected once into the document head (the
 * right column's preview outlives the page) and also travels with the page
 * itself for the frames before that effect runs.
 * @module dsh-pdf-workbench/client/app/theme
 */

import { FLUX_CHAT_CSS } from '../features/chat/flux-style.js'
import { GENERAL_CHAT_CSS } from '../features/general/style.js'

    const CSS = `
/* Excalidraw's hand-drawn text face (SIL OFL 1.1, see vendor/fonts/excalifont/OFL.txt).
   Served by the Host, split into the same unicode-range subsets as upstream. */
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+20-7e,U+a0-a3,U+a5-a6,U+a8-ab,U+ad-b1,U+b4,U+b6-b8,U+ba-ff,U+131,U+152-153,U+2bc,U+2c6,U+2da,U+2dc,U+304,U+308,U+2013-2014,U+2018-201a,U+201c-201e,U+2020,U+2022,U+2024-2026,U+2030,U+2039-203a,U+20ac,U+2122,U+2212; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-be310b9bcd4f1a43f571c46df7809174.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+100-130,U+132-137,U+139-149,U+14c-151,U+154-17e,U+192,U+1fc-1ff,U+218-21b,U+237,U+1e80-1e85,U+1ef2-1ef3,U+2113; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-b9dcf9d2e50a1eaf42fc664b50a3fd0d.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+400-45f,U+490-491,U+2116; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-41b173a47b57366892116a575a43e2b6.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+37e,U+384-38a,U+38c,U+38e-393,U+395-3a1,U+3a3-3a8,U+3aa-3cf,U+3d7; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-3f2c5db56cc93c5a6873b1361d730c16.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+2c7,U+2d8-2d9,U+2db,U+2dd,U+302,U+306-307,U+30a-30c,U+326-328,U+212e,U+2211,U+fb01-fb02; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-349fac6ca4700ffec595a7150a0d1e1d.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+462-463,U+472-475,U+4d8-4d9,U+4e2-4e3,U+4e6-4e9,U+4ee-4ef; }
@font-face { font-family: 'Excalifont'; src: url('/pdfdesk/vendor/fonts/excalifont/Excalifont-Regular-623ccf21b21ef6b3a0d87738f77eb071.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U+300-301,U+303; }
/* One token map for every root the plugin paints. The host sidebar renders the
   right-column preview (.md-side) beside .md-root, not inside it, so a token
   declared only on .md-root reads as invalid there and the property falls back
   to currentColor. Keep both selectors on one rule so they cannot drift. */
.md-root,
.md-side { --pdf-bg: var(--dsw-alias-bg-base); --pdf-bg-sub: var(--dsw-alias-bg-layer-1); --pdf-surface: var(--dsw-alias-bg-layer-2); --pdf-border: var(--dsw-alias-border-l2); --pdf-border-strong: var(--dsw-alias-border-l3); --pdf-text: var(--dsw-alias-label-primary); --pdf-text-sub: var(--dsw-alias-label-secondary); --pdf-accent: var(--dsw-static-blue-600); --pdf-danger: var(--dsw-alias-state-error-primary); --pdf-shadow: var(--dsw-elevation-soft); --pdf-radius: var(--dsw-radius-md); --pdf-hairline: color-mix(in srgb, var(--dsw-alias-border-l2) 62%, transparent); --pdf-paper: var(--dsw-static-neutral-bluish-50); --pdf-shadow-ink: var(--dsw-static-neutral-bluish-1000); --pdf-paper-shadow: 0 1px 1px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 8%, transparent), 0 14px 34px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 12%, transparent); }
.md-root { position: relative; font-variant-numeric: tabular-nums; flex: 1 1 auto; height: 100%; min-height: 0; display: flex; box-sizing: border-box; container-type: inline-size; container-name: pdfdesk; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: 14px; line-height: 1.5; }
/* DSH's brand is near-black in light and near-white in dark; the library keeps a
   blue accent in both, using the platform's own static blue ramp. */
body[data-ds-dark-theme] .md-root,
body[data-ds-dark-theme] .md-side { --pdf-accent: var(--dsw-static-blue-400); }
/* Light mode: a barely-tinted page makes the white cards read as surfaces; dark
   mode already separates layer-2 cards from the base page. */
.md-root:has(.md-home) { background: var(--dsw-static-neutral-bluish-50); }
body[data-ds-dark-theme] .md-root:has(.md-home) { background: var(--dsw-alias-bg-base); }
.md-inner { height: 100%; width: 100%; max-width: 1040px; margin: 0 auto; padding: 0 clamp(18px, 4cqw, 40px); box-sizing: border-box; display: flex; flex-direction: column; min-width: 0; }
.md-head { flex: none; display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 28px 0 14px; }
.md-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: .01em; }
.md-subtitle { margin: 4px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-mode-pill { display: inline-flex; align-items: center; align-self: flex-start; margin-top: 6px; padding: 1px 8px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 999px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.md-mode-pill[data-mode='math'] { color: var(--pdf-accent, var(--dsw-static-blue-600)); border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-env-backdrop { position: fixed; inset: 0; z-index: 90; display: flex; align-items: center; justify-content: center; padding: 20px; background: color-mix(in srgb, var(--dsw-static-neutral-bluish-1000) 28%, transparent); }
.md-env-dialog { width: min(380px, 100%); display: flex; flex-direction: column; gap: 12px; padding: 18px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-elevation-prominent); }
.md-env-title { margin: 0; font-size: 15px; }
.md-env-body { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.md-env-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
/* "开始前检查" only. Host Modal portals outside .md-root, so the pdf tokens
   are re-declared on its card; nothing else reads these classes. */
.md-env-guide-modal.md-env-guide-modal {
  --pdf-bg: var(--dsw-alias-bg-base);
  --pdf-bg-sub: var(--dsw-alias-bg-layer-1);
  --pdf-surface: var(--dsw-alias-bg-layer-2);
  --pdf-border: var(--dsw-alias-border-l2);
  --pdf-border-strong: var(--dsw-alias-border-l3);
  --pdf-text: var(--dsw-alias-label-primary);
  --pdf-text-sub: var(--dsw-alias-label-secondary);
  --pdf-accent: var(--dsw-static-blue-600);
  --pdf-danger: var(--dsw-alias-state-error-primary);
  --pdf-shadow: var(--dsw-elevation-soft);
  --pdf-radius: var(--dsw-radius-md);
  --pdf-hairline: color-mix(in srgb, var(--dsw-alias-border-l2) 62%, transparent);
  width: min(440px, 100%);
}
body[data-ds-dark-theme] .md-env-guide-modal.md-env-guide-modal { --pdf-accent: var(--dsw-static-blue-400); }
.md-env-guide { display: flex; flex-direction: column; max-height: min(64vh, 520px); overflow-y: auto; }
.md-env-guide > .md-shelf-sub { margin: 0 0 4px; font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-env-guide .md-env-row {
  display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: flex-start;
  gap: 4px 12px; padding: 12px 0 12px 10px; margin: 0;
  border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-left: 3px solid transparent;
  font-size: 13px;
}
.md-env-guide .md-env-row > span:first-child {
  flex: 1 1 auto; min-width: 0; font-weight: 600; line-height: 1.5; color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-env-guide .md-env-row-missing > span:first-child { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-env-guide .md-env-row > .md-shelf-sub {
  flex: 1 1 100%; min-width: 0; margin: 0; font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-env-guide .md-env-row > .md-btn { flex: 0 0 auto; margin-left: auto; align-self: center; }
.md-env-guide .md-env-row-ok { border-left-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 45%, transparent); }
.md-env-guide .md-env-row-missing { border-left-color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-env-guide > .md-shelf-sub:last-child {
  margin: 12px 0 0; padding-top: 12px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
/* Two ordered steps: the reading toolkit, then the typesetting engine. Only the
   first unfinished step carries a primary button; a finished one keeps the ✓
   and one line of evidence instead of an action.
   The settings card is a Host Modal and therefore portals outside .md-root,
   where the --pdf-* tokens are declared; every colour below carries the
   matching --dsw-* fallback so the numbering and the frame still paint there. */
.md-env-steps { display: flex; flex-direction: column; margin: 4px 0; padding: 0; list-style: none; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-env-step { display: flex; align-items: flex-start; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-env-step-no { flex: 0 0 auto; display: grid; place-items: center; width: 22px; height: 22px; margin-top: 1px; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); border-radius: 50%; font-size: 12px; font-weight: 600; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; }
.md-env-step-done .md-env-step-no { border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 55%, transparent); color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-env-step-main { display: flex; flex-direction: column; gap: 4px; flex: 1 1 auto; min-width: 0; }
.md-env-step-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; font-size: 13px; font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-env-step-tag { font-size: 12px; font-weight: 400; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-env-step-text { font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-env-step-progress { font-size: 12px; line-height: 1.6; color: var(--pdf-accent, var(--dsw-alias-brand-primary)); font-variant-numeric: tabular-nums; }
.md-env-step-note { font-size: 12px; line-height: 1.6; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-env-step-error { font-size: 12px; line-height: 1.6; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-env-step > .md-btn { flex: 0 0 auto; align-self: center; }
/* The manual exit: a Python of your own, the two pip packages, the TeX download
   and the engine preference, folded away so a first run sees two steps. */
.md-details.md-manual.md-env-advanced {
  margin: 8px 0 0;
  padding: 12px 16px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 10px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}
.md-env-advanced > .md-details-summary { font-size: 12px; font-weight: 550; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-env-advanced[open] > .md-details-summary { margin-bottom: 8px; }
.md-env-advanced > .md-settings-row > span:first-child { flex: 1 1 auto; min-width: 0; }
.md-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.md-modal-body { display: flex; flex-direction: column; gap: 12px; }
.md-modal-foot { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
/* A dialog with no onClose cannot be dismissed; the host Modal still paints its ×. */
.md-modal-quiet button { display: none; }
/* ...but the quiet dialog's own action (the prefix 确定) must stay visible.
   The host Button drops the md-btn class from its DOM, so target the element. */
.md-modal-quiet .md-prefix-actions button { display: inline-flex; align-items: center; }
.md-prefix-wait { display: flex; align-items: flex-start; gap: 12px; }
.md-prefix-wait-spin { flex: 0 0 auto; width: 18px; height: 18px; margin-top: 2px; border: 2px solid color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 30%, transparent); border-top-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); border-radius: 50%; animation: md-desk-spin .8s linear infinite; }
.md-prefix-copy { display: grid; gap: 8px; min-width: 0; }
.md-prefix-check { flex: 0 0 auto; width: 18px; height: 18px; margin-top: 2px; display: inline-grid; place-items: center; color: var(--pdf-accent, var(--dsw-alias-brand-primary)); font-size: 14px; line-height: 1; }
.md-prefix-actions { display: flex; justify-content: flex-end; }
.md-prefix-wait-hint { margin: 0; font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-workspace-dialog { width: min(520px, 100%); }
.md-workspace-list { display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow: auto; }
.md-workspace-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-workspace-item { display: flex; flex-direction: column; gap: 3px; width: 100%; padding: 8px 10px; text-align: left; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
.md-workspace-item:hover { border-color: var(--dsw-alias-brand-primary); }
.md-workspace-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The library's own workspace: first in the list and visibly the current one. */
.md-workspace-item[aria-current="true"] { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-1)); }
.md-workspace-item strong { font-size: 12px; }
.md-workspace-item span { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-workspace-new { display: flex; flex-direction: column; gap: 4px; }
.md-workspace-new .md-settings-input { width: 100%; box-sizing: border-box; }
.md-workspace-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.md-workspace-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-head-actions { display: flex; align-items: center; gap: 8px; }
.md-settings { position: relative; }
.md-settings-version { padding: 4px 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-settings-section { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-settings-heading { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; }
/* The failure log under 不重要缓存: a collapsed summary and a scrollable list.
   It is a debugging aid, so it stays quiet until opened. */
.md-settings-notices { display: flex; flex-direction: column; gap: 8px; }
.md-settings-notices > summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-settings-notices > summary:hover { color: var(--dsw-alias-brand-primary); }
.md-notice-log { display: flex; flex-direction: column; max-height: 220px; overflow: auto; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.md-notice-log-row { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.md-notice-log-row + .md-notice-log-row { border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-notice-log-meta { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.md-notice-log-text { word-break: break-word; overflow-wrap: anywhere; }
.md-typeset-row { flex-wrap: wrap; justify-content: flex-start; }
.md-typeset-options { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.md-typeset-options .md-btn[aria-pressed='true'] { background: var(--pdf-accent, var(--dsw-alias-brand-primary)); border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--dsw-alias-bg-base); }
.md-settings-input { flex: 1 1 auto; min-width: 0; font: inherit; font-size: 12px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
/* Editable style prompts: full width, a few lines tall, vertically resizable. */
.md-prompt-text { flex-basis: 100%; width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; line-height: 1.5; }
.md-kit-input { flex: 1 1 auto; min-width: 0; }
.md-kit-input input { font: inherit; }
.md-kit-select { position: relative; display: inline-flex; flex-direction: column; }
.md-kit-select-menu { position: absolute; top: calc(100% + 4px); left: 0; z-index: 20; min-width: 140px; padding: 4px; display: flex; flex-direction: column; gap: 2px; background: var(--dsw-alias-bg-layer-1); border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md); box-shadow: var(--dsw-elevation-prominent); }
.md-kit-select-option { display: flex; align-items: center; min-height: 30px; padding: 0 8px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
.md-kit-select-option:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.md-kit-select-option:disabled { opacity: .4; cursor: not-allowed; }
.md-settings-tabs { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 0 6px; }
.md-settings-body { display: flex; gap: 16px; align-items: flex-start; min-height: 240px; }
.md-settings-nav { display: flex; flex-direction: column; gap: 6px; flex: 0 0 116px; position: sticky; top: 0; }
.md-settings-nav .md-tab-btn { justify-content: flex-start; width: 100%; }
.md-settings-pane { flex: 1 1 auto; min-width: 0; max-height: min(64vh, 620px); overflow: auto; padding-right: 4px; }
@media (max-width: 640px) { .md-settings-body { flex-direction: column; } .md-settings-nav { flex-direction: row; flex-wrap: wrap; flex-basis: auto; position: static; } .md-settings-pane { max-height: none; } }
.md-tab-btn[data-on='true'] { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-brand-primary); font-weight: 600; }
.md-settings-note { margin: 0; font-size: 12px; color: var(--dsw-alias-brand-primary); }
.md-settings-actions { display: flex; gap: 8px; padding-top: 4px; }
.md-update-box { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); }
.md-update-box .md-btn { align-self: flex-start; }
.md-settings-modal { width: min(720px, 92vw); max-height: 86vh; }
.md-settings-modal .md-modal-body { max-height: calc(86vh - 110px); overflow-y: auto; }
.md-settings-content { max-height: calc(86vh - 110px); overflow-y: auto; }
.md-settings-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 4px; }
/* The 感悟 floating window reuses the settings shell; the search bar, the
   recent/repository list and the empty state are its own. --pdf-* only. */
.md-insights-modal { width: min(720px, 92vw); }
.md-insights-modal .md-env-title { font-size: 16px; }
.md-insights-content { box-sizing: border-box; height: auto; min-height: 320px; max-height: min(560px, 78vh); display: flex; flex-direction: column; gap: 8px; overflow: hidden; }
.md-insights-searchbar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.md-insights-search-icon { flex: 0 0 auto; display: grid; place-items: center; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-insights-searchbar .md-kit-input { flex: 1 1 auto; min-width: 0; height: 36px; }
.md-insights-clear { flex: 0 0 auto; width: 28px; min-width: 28px; padding: 4px 0; }
.md-insights-meta { margin: 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-insights-list { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
.md-insights-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 44px; padding: 0 8px; border: 0; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 0; background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.md-insights-row:last-child { border-bottom: 0; }
.md-insights-row:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-insights-row-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-insights-row-date { flex: 0 0 auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; }
.md-insights-hit { background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 22%, transparent); color: inherit; border-radius: 4px; padding: 0 1px; }
.md-insights-empty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 12px; padding: 24px 8px; }
.md-insights-empty-text { margin: 0; font-size: 13px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-insights-foot { flex: 0 0 auto; display: flex; justify-content: flex-end; padding-top: 8px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
/* Settings → 番茄钟: one row that opens the 提醒语录 window, plus the window
   itself. The list is the one the settings tab used to hold inline; it lives in
   its own scrolling box now. --pdf-* only. */
.md-clock-msg-entry { align-items: flex-start; gap: 12px; font-size: 13px; }
.md-clock-msg-entry-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.md-clock-msg-entry-text > span { font-size: 13px; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-clock-msg-entry .md-settings-note { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-clock-msg-entry-open { flex: 0 0 auto; align-self: center; min-width: 56px; }
.md-clock-msg-modal { width: min(720px, 92vw); }
.md-clock-msg-modal .md-env-title { font-size: 16px; }
.md-clock-msg-content { box-sizing: border-box; height: auto; min-height: 320px; max-height: min(560px, 78vh); display: flex; flex-direction: column; overflow: hidden; }
.md-clock-msg-body { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.md-clock-msg { gap: 8px; }
.md-clock-msg-tabs { display: flex; gap: 4px; align-self: flex-start; padding: 2px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; }
.md-clock-msg-tabs .md-tab-btn { border-color: transparent; background: transparent; }
.md-clock-msg-tabs .md-tab-btn[data-on='true'] { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-clock-msg-hint { margin: 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-clock-msg-example { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-clock-msg-example summary { cursor: pointer; }
.md-clock-msg-example p { margin: 4px 0 0; }
.md-clock-msg-list { flex: 1 1 auto; min-height: 0; max-height: 360px; overflow: auto; display: flex; flex-direction: column; gap: 4px; padding-right: 4px; }
.md-clock-msg-row { display: flex; align-items: center; gap: 8px; }
.md-clock-msg-toggle { flex: 0 0 auto; width: 16px; height: 16px; accent-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-clock-msg-row .md-kit-input { flex: 1 1 auto; min-width: 0; height: 36px; font-size: 13px; line-height: 1.5; }
.md-clock-msg-row .md-kit-input input { font-size: 13px; line-height: 1.5; }
.md-clock-msg-row[data-off='true'] .md-kit-input { opacity: .5; }
.md-clock-msg-remove { flex: 0 0 auto; width: 28px; min-width: 28px; padding: 4px 0; }
.md-clock-msg-add { display: flex; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-clock-msg-add .md-kit-input { flex: 1 1 auto; min-width: 0; height: 36px; font-size: 13px; line-height: 1.5; }
.md-clock-msg-add .md-kit-input input { font-size: 13px; line-height: 1.5; }
.md-clock-msg-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding-top: 8px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-clock-msg-note { margin-left: 4px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-clock-msg-file { display: none; }
.md-shortcut-list { display: flex; flex-direction: column; gap: 4px; }
.md-shortcut-row { gap: 8px; }
.md-shortcut-name { flex: 1 1 auto; min-width: 0; }
.md-shortcut-key { flex: 0 0 auto; min-width: 88px; padding: 2px 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; text-align: center; white-space: nowrap; }
.md-shortcut-row .md-btn { flex: 0 0 auto; }
.md-btn { font: inherit; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; padding: 6px 12px; cursor: pointer; transition: background .12s ease, border-color .12s ease; }
.md-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l3); }
.md-btn:disabled { opacity: .55; cursor: default; }
/* Grayed but still clickable: a missing environment opens the install guide
   instead of swallowing the click. */
.md-btn-unavailable { opacity: .55; }
.md-btn-small { font-size: 12px; padding: 4px 10px; }
.md-btn { border-radius: 10px; }
.md-btn:active:not(:disabled) { transform: translateY(0.5px); }
.md-btn:focus-visible, .md-icon-btn:focus-visible, .md-rail-btn:focus-visible, .md-side-goto:focus-visible, .md-reader-page:focus-visible, .md-reader-lang:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); outline-offset: 1px; }
.md-btn[aria-pressed="true"]:not(.md-btn-ghost) { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, var(--dsw-alias-border-l2)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-2)); }
.md-btn-ghost { background: transparent; border-color: transparent; }
.md-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: transparent; }
.md-crumbs { flex: none; display: flex; align-items: center; flex-wrap: wrap; row-gap: 4px; gap: 6px; font-size: 13px; color: var(--dsw-alias-label-secondary); padding-bottom: 14px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
/* A shelf's own add-PDF switch, parked at the right end of the crumb row. */
.md-crumbs-toggle { margin-left: auto; }
.md-crumb { font: inherit; font-size: 13px; color: var(--dsw-alias-label-secondary); background: none; border: 0; padding: 2px 4px; border-radius: 6px; cursor: pointer; }
.md-crumb:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.md-crumb-sep { opacity: .5; }
.md-crumb-current { color: var(--dsw-alias-label-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 46ch; }
/* Nested shelves can add several levels; an ancestor crumb keeps its click
   target but ellipsises instead of pushing the row wider than the page. */
.md-crumb-ancestor { max-width: 16ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-crumbs button.md-crumb-current { font: inherit; font-size: 13px; color: var(--dsw-alias-label-primary); background: none; border: 0; padding: 2px 4px; min-height: 0; }
.md-notice { flex: none; display: flex; align-items: center; gap: 12px; margin-top: 12px; padding: 8px 12px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); color: var(--dsw-alias-label-secondary); font-size: 13px; }
.md-notice-text { flex: 1; min-width: 0; }
.md-notice-close { flex: none; }
.md-alert { flex: none; display: flex; align-items: center; gap: 12px; margin-top: 12px; padding: 8px 12px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-base)); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); color: var(--dsw-alias-label-primary); font-size: 13px; }
.md-alert-text { flex: 1; min-width: 0; }
.md-hint { flex: none; margin-top: 12px; padding: 8px 12px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-base)); border-left: 3px solid var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-label-secondary); font-size: 12px; }
.md-hint-fading { opacity: 0; transition: opacity .8s ease; }
.md-hint-dismissable { cursor: pointer; }
.md-body { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 0 40px; scrollbar-width: thin; scrollbar-color: transparent transparent; scrollbar-gutter: stable; }
.md-body.md-scrolling { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--dsw-alias-border-l4) 55%, transparent) transparent; }
.md-body::-webkit-scrollbar { width: 8px; height: 8px; }
.md-body::-webkit-scrollbar-track { background: transparent; }
.md-body::-webkit-scrollbar-thumb { background: transparent; border-radius: 6px; }
.md-body.md-scrolling::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--dsw-alias-border-l3) 70%, transparent); }
.md-content { flex: 1 1 auto; min-height: 0; display: flex; align-items: stretch; }
.md-preview { flex: 0 0 clamp(300px, 42%, 560px); min-width: 0; min-height: 0; display: flex; flex-direction: column; margin: 12px 0 0; padding: 12px 0 24px 18px; border-left: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-preview-backdrop { display: none; }
.md-preview:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.md-preview-head { flex: none; display: flex; align-items: flex-start; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-preview-titles { flex: 1 1 auto; min-width: 0; }
.md-preview-name { font-size: 13px; line-height: 1.4; color: var(--dsw-alias-label-primary); word-break: break-all; }
.md-preview-context { margin-top: 2px; font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-preview-meta { margin-top: 2px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-preview-state { padding: 14px 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-preview-notices { flex: none; display: flex; flex-wrap: wrap; gap: 6px; padding-top: 8px; }
.md-preview-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding-top: 10px; overflow: auto; }
.md-preview-note { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 999px; padding: 1px 8px; background: var(--dsw-alias-bg-layer-2); }
.md-code-block { display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; overflow-x: auto; }
.md-code-gutter { position: sticky; left: 0; flex: none; margin: 0; padding-right: 2px; background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); text-align: right; font-variant-numeric: tabular-nums; user-select: none; }
.md-code-text { flex: 1 1 auto; min-width: 0; margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-primary); white-space: pre; }
.md-artifacts { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; padding-top: 10px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.md-artifacts-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-start; }
.md-artifacts-head .md-btn { margin-left: 0; }
.md-artifacts-head .md-btn:last-child { margin-left: auto; }
.md-artifacts-title { font-size: 12px; color: var(--dsw-alias-label-primary); }
.md-artifacts-empty { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-artifacts-empty .md-btn { align-self: flex-start; }
.md-path { align-self: flex-start; max-width: 100%; box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); word-break: break-all; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; padding: 3px 6px; }
.md-file { display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); text-align: left; background: none; border: 0; border-radius: 6px; cursor: pointer; }
.md-file:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-file-kind { flex: none; min-width: 34px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; letter-spacing: .03em; text-align: center; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; padding: 0 4px; }
.md-file[data-kind="text"] .md-file-kind { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent); }
/* The files section (P2 2.3): one flat, read-only row per produced file.
   Hairlines and spacing carry the structure; no boxes around a row. */
.md-artifacts-head { padding-bottom: 8px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-artifacts-title { font-size: 13px; }
.md-product-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.md-product { display: flex; flex-direction: column; border-radius: 6px; }
.md-product + .md-product { border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-product-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto auto; align-items: center; gap: 10px; box-sizing: border-box; min-width: 0; padding: 7px 4px; }
.md-product:hover .md-product-head { background: var(--dsw-alias-interactive-bg-hover); border-radius: 6px; }
.md-product-formats { display: inline-flex; gap: 4px; }
.md-product-badge { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 26px; height: 20px; padding: 0 5px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 4px; background: transparent; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10px; letter-spacing: .06em; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); cursor: pointer; }
.md-product-badge:hover { color: var(--pdf-text, var(--dsw-alias-label-primary)); border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-product-name { min-width: 0; padding: 0; font: inherit; font-size: 13px; line-height: 1.5; color: var(--pdf-text, var(--dsw-alias-label-primary)); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: none; border: 0; cursor: pointer; }
.md-product-name:hover { text-decoration: underline; text-underline-offset: 2px; }
.md-product-meta { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; white-space: nowrap; }
.md-product-open { border: 0; background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-product-open:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-product-more-wrap { position: relative; display: inline-flex; flex: none; }
.md-product-more { padding: 2px 8px; font-size: 15px; line-height: 1; border: 0; }
.md-print-modal { width: min(980px, 96vw); }
.md-print-content { display: flex; flex-direction: column; gap: 10px; }
.md-print-frame { width: 100%; height: min(70vh, 720px); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; background: #fff; }
/* The note frames are the Host's printable page, so the white above is still
   the paper. In dark the stage around them is dark: the iframe's own box would
   paint a white rectangle behind the rounded corners and before the page's
   first paint. Only the note frames follow the shell; the print dialog's frame
   keeps the white paper. */
body[data-ds-dark-theme] .md-note-view-frame,
body[data-ds-dark-theme] .md-note-task-preview { background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
/* The empty-note preparation view uses the same paper palette and editorial
   type as the Host note reader's light 纸本 / 高亮校样 theme (see
   host/note-reader-theme.js), so an empty note reads as the same notebook
   rather than a generic plugin card. The action stays on the shared prefix
   hook; only its surfaces follow the note palette. */
.md-note-prep { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 96px 40px 112px; background: #edf0df; color: #1f2d26; font-family: "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif; }
.md-note-prep-sheet { width: min(820px, 100%); margin: 0 auto; box-sizing: border-box; }
.md-note-prep-eyebrow { display: flex; align-items: center; gap: 12px; margin: 0; color: #5e6f66; font-size: 13px; font-weight: 600; letter-spacing: .08em; }
.md-note-prep-eyebrow::before { content: ""; flex: none; width: 24px; height: 1px; background: #2f6b47; }
.md-note-prep-title { margin: 16px 0 0; padding-bottom: 16px; border-bottom: 2px solid #1d2a24; box-shadow: 0 4px 0 #dce9a0; color: #17231e; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 40px; font-weight: 900; line-height: 1.22; letter-spacing: -.02em; }
.md-note-prep-lead { margin: 28px 0 0; color: #5e6f66; font-size: 16px; line-height: 1.75; }
.md-note-prep-flowbox { margin: 32px 0 0; padding: 20px 22px; border: 1px solid #d7ddc8; border-left: 3px solid #2f6b47; border-radius: 12px; background: #f4f8e9; }
.md-note-prep-flow-label { margin: 0 0 8px; color: #2f6b47; font-size: 13px; font-weight: 650; letter-spacing: .06em; }
.md-note-prep-flow { margin: 0; color: #17231e; font-size: 17px; font-weight: 600; line-height: 1.75; }
.md-note-prep-body { margin: 24px 0 0; color: #1f2d26; font-size: 15px; line-height: 1.8; }
.md-note-prep-state { margin: 8px 0 0; color: #5e6f66; font-size: 15px; line-height: 1.8; }
.md-note-prep-error { margin: 12px 0 0; color: #963a2c; font-size: 13px; line-height: 1.65; }
.md-note-prep-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; margin-top: 32px; }
.md-root .md-note-prep .md-note-prep-start { appearance: none; padding: 12px 20px; border: 1px solid rgba(43,76,255,.55); border-radius: 8px; background: #f7f9ee; color: #2b4cff; font: inherit; font-size: 14px; font-weight: 650; line-height: 1.4; cursor: pointer; }
.md-root .md-note-prep .md-note-prep-start:hover:not(:disabled) { background: #e7ebff; color: #2039b8; }
.md-root .md-note-prep .md-note-prep-start:focus-visible { outline: 2px solid #2b4cff; outline-offset: 2px; }
.md-root .md-note-prep .md-note-prep-start:disabled { opacity: .55; cursor: default; }
.md-note-prep-shared { margin: 0; color: #5e6f66; font-size: 12px; }
body[data-ds-dark-theme] .md-note-prep { background: #101a15; color: #e5ecdf; }
body[data-ds-dark-theme] .md-note-prep-eyebrow,
body[data-ds-dark-theme] .md-note-prep-lead,
body[data-ds-dark-theme] .md-note-prep-state,
body[data-ds-dark-theme] .md-note-prep-shared { color: #9caea0; }
body[data-ds-dark-theme] .md-note-prep-eyebrow::before { background: #b7d68b; }
body[data-ds-dark-theme] .md-note-prep-title { border-bottom-color: #dce9a0; box-shadow: none; color: #f1f4e7; }
body[data-ds-dark-theme] .md-note-prep-flowbox { border-color: #2a3c31; border-left-color: #7eaa78; background: #17241d; }
body[data-ds-dark-theme] .md-note-prep-flow-label { color: #b7d68b; }
body[data-ds-dark-theme] .md-note-prep-flow { color: #e5ecdf; }
body[data-ds-dark-theme] .md-note-prep-body { color: #e5ecdf; }
body[data-ds-dark-theme] .md-note-prep-error { color: #f2a691; }
body[data-ds-dark-theme] .md-root .md-note-prep .md-note-prep-start { border-color: rgba(159,184,255,.48); background: rgba(43,76,255,.08); color: #9fb8ff; }
body[data-ds-dark-theme] .md-root .md-note-prep .md-note-prep-start:hover:not(:disabled) { background: #2b4cff; color: #fff; }
@media (max-width: 640px) {
  .md-note-prep { padding: 40px 20px 64px; }
  .md-note-prep-title { font-size: 32px; }
  .md-note-prep-flow { font-size: 15px; }
}
.md-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 16px; }
.md-card { display: flex; flex-direction: column; gap: 10px; padding: 10px 10px 12px; text-align: left; font: inherit; color: inherit; background: transparent; border: 1px solid transparent; border-radius: 10px; cursor: pointer; transition: border-color .14s ease, background .14s ease, transform .14s ease; position: relative; }
.md-card-selected { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); }
.md-card-check { position: absolute; top: 14px; right: 14px; width: 22px; height: 22px; border-radius: 50%; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); display: flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1; }
/* The shelf's own import tile: a dashed cover at the end of the grid, so adding a
   book starts where the books are instead of in a separate tool card. */
.md-card-add { color: var(--dsw-alias-label-secondary); }
.md-card-add-box { display: flex; align-items: center; justify-content: center; aspect-ratio: 3 / 4; border: 1px dashed var(--dsw-alias-border-l3); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, transparent); transition: border-color .14s ease, color .14s ease; }
.md-card-add:hover .md-card-add-box { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); }
.md-card-add-plus { font-size: 34px; line-height: 1; font-weight: 300; }
.md-empty-actions { display: flex; gap: 8px; margin-top: 10px; }
/* The empty shelf shows the same add-PDF card as the grid, one card wide. */
.md-empty-cards { display: flex; justify-content: center; margin-top: 14px; }
.md-empty-cards .md-card { width: 180px; }
.md-shelf { position: relative; display: flex; flex-direction: column; gap: 16px; }
.md-shelf-loose { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-shelf-head { display: flex; align-items: baseline; gap: 10px; }
.md-collection-row { display: flex; flex-wrap: wrap; gap: 16px; }
.md-collection { position: relative; display: flex; flex-direction: column; gap: 10px; padding: 10px 10px 12px; text-align: left; font: inherit; color: inherit; background: transparent; border: 1px solid transparent; border-radius: 10px; cursor: pointer; }
.md-collection:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: transparent; transform: translateY(-2px); }
.md-collection-stack { position: relative; display: block; aspect-ratio: 3 / 4; }
.md-collection-sheet { position: absolute; inset: 0; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-2); }
.md-collection-sheet.md-sheet-1 { background: linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, var(--dsw-alias-bg-layer-2)), var(--dsw-alias-bg-layer-2) 72%); }
.md-collection-sheet.md-sheet-2 { transform: translate(-6px, 6px) rotate(-2deg); opacity: .8; }
.md-collection-sheet.md-sheet-3 { transform: translate(-12px, 12px) rotate(-4deg); opacity: .55; }
.md-collection-name { font-size: 13px; font-weight: 550; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-collection-count { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-collection-title { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 14px; text-align: center; font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--dsw-alias-label-primary); word-break: break-word; }
.md-marquee { position: absolute; z-index: 3; border: 1px solid var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); border-radius: 6px; pointer-events: none; }
.md-shelf-actions { position: sticky; bottom: 0; z-index: 4; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; }
.md-shelf-selected { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-right: 4px; }
.md-card:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: transparent; transform: translateY(-2px); }
.md-card:active { transform: translateY(1px); }
.md-cover { position: relative; display: block; aspect-ratio: 3 / 4; border-radius: 10px; background: linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, var(--dsw-alias-bg-layer-2)), var(--dsw-alias-bg-layer-2) 72%); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); overflow: hidden; }
.md-cover-img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; }
.md-cover-rule { position: absolute; left: 12%; right: 12%; top: 14%; height: 1px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent); }
.md-cover-mark { position: absolute; left: 12%; bottom: 10%; font-size: 34px; font-weight: 600; line-height: 1; color: var(--dsw-alias-brand-primary); opacity: .9; font-family: ui-serif, "Songti SC", "SimSun", serif; }
.md-card-body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.md-card-title { font-size: 13px; font-weight: 550; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.md-card-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-shelf-head { display: flex; flex-direction: column; gap: 4px; }
.md-heading { margin: 0; font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-shelf-sub { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.md-libraries { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: stretch; max-width: none; }
.md-libraries > .md-shelf-head, .md-libraries > .md-library-list, .md-libraries > .md-alert, .md-libraries > p, .md-libraries > .md-details, .md-libraries > .md-library-tools { grid-column: 1 / -1; }
.md-libraries > .md-shelf-head { grid-row: 1; }
.md-libraries > .md-library-list, .md-libraries > .md-alert, .md-libraries > p { grid-row: 2; grid-column: 1 / -1; }
.md-libraries > .md-library-add { grid-column: 1; grid-row: 3; }
.md-libraries > .md-library-toolcell { grid-column: 2; grid-row: 3; }
.md-libraries > .md-details { grid-row: 4; }
.md-library-toolcell { position: relative; height: 100%; }
.md-library-toolscroll { position: absolute; inset: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); scrollbar-width: thin; scrollbar-color: transparent transparent; }
.md-library-toolscroll::-webkit-scrollbar { width: 6px; }
.md-library-toolscroll::-webkit-scrollbar-thumb { background: transparent; border-radius: 6px; }
.md-library-toolscroll.md-scrolling { scrollbar-color: var(--dsw-alias-border-l4) transparent; }
.md-library-toolscroll.md-scrolling::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l4); }
.md-library-toolscroll:hover { scrollbar-color: var(--dsw-alias-border-l4) transparent; }
.md-library-toolscroll:hover::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l4); }
.md-tool-card { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.md-libraries > .md-library-samples { grid-column: 2; }
.md-library-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.md-library { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); cursor: pointer; transition: background .15s ease, border-color .15s ease, box-shadow .15s ease; }
.md-library:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-library-active { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, var(--dsw-alias-border-l3)); box-shadow: inset 3px 0 0 var(--dsw-alias-brand-primary); }
.md-library-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-library-name { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-libraries .md-path { font-size: 12px; }
.md-libraries .md-shelf-sub { font-size: 13px; line-height: 1.65; }
.md-badge { font-size: 11px; line-height: 1.6; padding: 0 7px; border-radius: 999px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent); border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); }
.md-library-actions { display: flex; gap: 8px; justify-content: flex-end; }
.md-library-actions .md-icon-btn { font-size: 20px; line-height: 1.2; padding: 0 8px; }
.md-subheading { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-input { font: inherit; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; padding: 6px 8px; }
.md-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.md-details { padding: 12px 16px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.md-details-summary { cursor: pointer; font-size: 13px; font-weight: 550; color: var(--dsw-alias-label-primary); }
.md-details[open] .md-details-summary { margin-bottom: 6px; }
.md-library-samples { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.md-manual-path { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-manual-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
/* 书库页的工作区一行：名字和「更换」在同一条线上；没选时先说要紧的那一句。 */
.md-workspace-line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px; line-height: 1.6; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-workspace-name { min-width: 0; overflow-wrap: anywhere; }
.md-workspace-button { margin-left: auto; }
.md-workspace-missing { padding: 8px 10px; border-left: 3px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); border-radius: 6px; background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 8%, transparent); }
.md-workspace-missing .md-workspace-hint { flex: 1 1 100%; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-library-tools { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.md-library-add { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
/* Library landing: restrained surfaces, blue accents, and a solid sticky toolbar;
   keep the existing pixel whale and its slow drift. */
.md-home { position: relative; display: flex; flex-direction: column; gap: 0; max-width: 1120px; margin: 0 auto; padding: 0 24px 48px; box-sizing: border-box; color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 13px; line-height: 1.6; }
.md-home > .md-shelf-head { order: 2; margin: 0 0 12px; }
.md-home > .md-library-list, .md-home > .md-alert, .md-home > p { order: 3; }
.md-home > .md-library-add { order: 4; margin-top: 24px; }
.md-home > .md-home-tools-head { order: 5; margin-top: 32px; margin-bottom: 12px; }
.md-home > .md-library-toolcell { order: 5; }
.md-home > .md-details { order: 7; margin-top: 32px; }
.md-home .md-home-toolbar { position: sticky; top: 0; z-index: 20; height: 44px; box-sizing: border-box; margin: 0 -24px -44px; padding: 0 24px; display: flex; align-items: center; gap: 8px; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .16s ease, background-color .16s ease, border-color .16s ease, visibility .16s ease; background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-bottom: 1px solid transparent; }
.md-home .md-home-toolbar.is-stuck { opacity: 1; visibility: visible; pointer-events: auto; border-bottom-color: var(--pdf-border, var(--dsw-alias-border-l2)); box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }
.md-home .md-home-toolbar-count { margin-left: auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-hero { position: relative; order: 0; padding: 48px 0 8px; max-width: 740px; }
.md-home .md-hero-eyebrow { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: normal; text-transform: none; color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-home .md-hero-title { margin: 12px 0; font-size: 28px; line-height: 1.25; letter-spacing: normal; font-weight: 650; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-hero-lead { margin: 0; max-width: 60ch; font-size: 13px; line-height: 1.7; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-hero-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
.md-home .md-hero-meta { margin: 16px 0 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-hero-whale { position: absolute; top: 32px; right: 16px; width: 340px; height: auto; color: var(--pdf-accent, var(--dsw-static-blue-600)); opacity: .1; pointer-events: none; animation: md-whale 16s ease-in-out infinite alternate; }
@keyframes md-whale { from { transform: translate3d(0, 0, 0); } to { transform: translate3d(-20px, 10px, 0); } }
.md-btn-primary { color: var(--dsw-alias-label-primary-foreground); background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.md-btn-primary:hover { filter: brightness(1.06); }
.md-home .md-shelf-head .md-heading, .md-home .md-home-tools-head .md-heading { font-size: 20px; }
.md-home .md-shelf-sub { font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-library-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 12px; }
.md-home .md-library-list:empty { display: none; }
.md-home .md-library { position: relative; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 16px; border-radius: var(--pdf-radius, var(--dsw-radius-md)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); transition: background-color .16s ease, border-color .16s ease; }
.md-home .md-library:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-home .md-library-active { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); box-shadow: none; }
.md-home .md-library:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 4px; }
.md-home .md-library-name { font-size: 13px; font-weight: 600; letter-spacing: normal; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-library .md-path { margin-top: 8px; padding: 4px 8px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-library-actions { position: absolute; top: 12px; right: 12px; opacity: 0; transition: opacity .16s ease; }
.md-home .md-library:hover .md-library-actions, .md-home .md-library:focus-within .md-library-actions { opacity: 1; }
.md-home .md-library-actions .md-icon-btn { min-height: 32px; padding: 4px 8px; font-size: 13px; }
.md-home .md-badge { font-size: 12px; line-height: 1.5; padding: 4px 8px; border-radius: 6px; color: var(--pdf-accent, var(--dsw-static-blue-600)); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 10%, transparent); border: 1px solid color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 28%, transparent); }
.md-home .md-badge-quiet { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-library-add { max-width: none; width: 100%; box-sizing: border-box; padding: 16px; border-radius: var(--pdf-radius, var(--dsw-radius-md)); gap: 12px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-add-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.md-add-head .md-subheading { margin: 0; font-size: 13px; font-weight: 600; }
.md-home .md-add-head .md-shelf-sub { font-size: 12px; }
.md-add-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-add-row .md-input { height: 34px; box-sizing: border-box; font-size: 12px; }
.md-home .md-add-row .md-input { height: 40px; padding: 8px 12px; font-size: 13px; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; }
.md-home .md-add-row .md-input:focus, .md-home .md-add-row .md-input:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 4px; border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-add-path { flex: 1 1 320px; min-width: 200px; }
.md-add-name { flex: 0 1 150px; width: 150px; }
.md-home .md-add-name { flex: 0 1 160px; width: 160px; }
.md-add-row .md-btn { height: 34px; }
.md-home .md-add-row .md-btn { height: 40px; }
.md-add-submit { margin-left: auto; }
.md-home .md-btn { min-height: 40px; box-sizing: border-box; padding: 8px 12px; border-radius: 6px; font-size: 13px; }
.md-home .md-btn:not(.md-btn-primary):not(.md-btn-ghost) { color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-btn:not(.md-btn-primary):not(.md-btn-ghost):hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-home .md-btn-primary { background: var(--pdf-accent, var(--dsw-static-blue-600)); border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-home .md-btn-primary:hover:not(:disabled) { background: var(--pdf-accent, var(--dsw-static-blue-600)); border-color: var(--pdf-accent, var(--dsw-static-blue-600)); filter: none; }
.md-home .md-btn-ghost { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); background: transparent; border-color: transparent; }
.md-home .md-btn-ghost:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: transparent; }
.md-home .md-btn:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 4px; }
.md-home-tools-head { display: flex; flex-direction: column; gap: 4px; }
.md-home .md-library-toolcell { position: static; height: auto; }
.md-home .md-library-toolscroll { position: static; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 12px; overflow: visible; padding: 0; border: 0; border-radius: 0; background: transparent; scroll-snap-type: none; scrollbar-width: none; }
.md-home .md-library-toolscroll > .md-subheading { display: none; }
.md-home .md-tool-card { min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 16px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: var(--pdf-radius, var(--dsw-radius-md)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-home .md-tool-card .md-btn { align-self: flex-start; margin-top: auto; }
.md-home .md-library-toolscroll > #md-env-card { grid-column: span 2; }
.md-home #md-env-card .md-settings-row { display: flex; align-items: center; justify-content: flex-start; gap: 8px; flex-wrap: wrap; min-width: 0; font-size: 13px; line-height: 1.6; }
.md-home #md-env-card .md-settings-row > span:first-child { flex: 1 1 100%; min-width: 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home #md-env-card .md-settings-row > .md-path { flex: 1 1 280px; min-width: 0; width: auto; max-width: 100%; box-sizing: border-box; align-self: stretch; padding: 8px 12px; font-size: 12px; line-height: 1.6; white-space: normal; word-break: normal; overflow-wrap: anywhere; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home #md-env-card .md-settings-row > .md-btn { flex: 0 0 auto; align-self: center; margin-top: 0; min-width: 96px; min-height: 36px; box-sizing: border-box; padding: 4px 12px; border-radius: 6px; font-size: 12px; white-space: nowrap; }
.md-home #md-env-card .md-settings-row > .md-shelf-sub { flex: 1 1 100%; min-width: 0; }
.md-home .md-manual { border-radius: var(--pdf-radius, var(--dsw-radius-md)); padding: 0; overflow: hidden; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-home .md-manual-summary { gap: 12px; padding: 16px; }
.md-home .md-manual-summary-main { gap: 4px; }
.md-home .md-manual-title { font-size: 13px; font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-manual-sub { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-manual-chevron { font-size: 13px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); transition: transform .16s ease; }
.md-home .md-manual-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 32px; padding: 16px; border-top-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-manual-body { gap: 16px; padding: 16px; border-top-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-manual-lead { font-size: 13px; line-height: 1.7; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-manual-steps { gap: 8px; }
.md-home .md-manual-steps li { padding-left: 32px; font-size: 13px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-manual-steps li::before { top: 4px; width: 24px; height: 24px; border-radius: 6px; font-size: 12px; background: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-home .md-manual-block { gap: 12px; padding-top: 16px; border-top-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-manual-heading { margin: 0; font-size: 13px; font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-manual-text, .md-home .md-manual-list { font-size: 13px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-manual-actions, .md-home .md-library-tools { gap: 8px; }
.md-home .md-library-tools .md-settings-input { flex: 1 1 280px; min-width: 0; max-width: 100%; height: 40px; box-sizing: border-box; padding: 8px 12px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 13px; }
.md-home .md-manual-tree { padding: 12px 16px; font-size: 12px; line-height: 1.6; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; }
.md-home details.md-manual-sub { padding: 12px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: var(--pdf-radius, var(--dsw-radius-md)); }
.md-home .md-manual-sub-summary { font-size: 12px; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-home .md-manual-code { padding: 8px 12px; font-size: 12px; line-height: 1.6; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; }
.md-home .md-manual-label { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-home .md-manual-path .md-path { padding: 4px 8px; font-size: 12px; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-home .md-alert { font-size: 13px; line-height: 1.6; }
@container pdfdesk (max-width: 760px) {
  .md-home { padding: 0 16px 32px; }
  .md-home .md-home-toolbar { margin: 0 -16px -44px; padding: 0 16px; }
  .md-home .md-hero { padding-top: 40px; }
  .md-home .md-hero-whale { width: 200px; right: 8px; opacity: .08; }
  .md-home .md-add-path { flex-basis: 100%; min-width: 0; }
  .md-home .md-add-name { flex: 1 1 160px; width: auto; }
  .md-home .md-add-submit { margin-left: 0; }
  .md-home .md-manual-grid { grid-template-columns: minmax(0, 1fr); }
  .md-home .md-library-toolscroll > #md-env-card { grid-column: 1 / -1; }
}
.md-manual-summary { list-style: none; display: flex; align-items: center; gap: 16px; padding: 18px 22px; cursor: pointer; }
.md-manual-summary::-webkit-details-marker { display: none; }
.md-manual-summary-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.md-manual-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.md-manual-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-manual-chevron { margin-left: auto; font-size: 15px; line-height: 1; color: var(--dsw-alias-label-secondary); transition: transform .18s ease; }
.md-manual[open] .md-manual-chevron { transform: rotate(180deg); }
.md-manual-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 40px; padding: 18px 22px 26px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-manual-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.md-manual-body { display: flex; flex-direction: column; gap: 24px; padding: 20px 22px 28px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); max-width: 880px; }
.md-manual-lead { margin: 0; font-size: 13px; line-height: 1.85; color: var(--dsw-alias-label-primary); }
.md-manual-steps { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; counter-reset: mdstep; }
.md-manual-steps li { position: relative; padding-left: 34px; font-size: 13px; line-height: 1.75; color: var(--dsw-alias-label-secondary); }
.md-manual-steps li::before { counter-increment: mdstep; content: counter(mdstep); position: absolute; left: 0; top: 3px; width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 650; color: var(--dsw-alias-label-primary-foreground); background: var(--dsw-alias-brand-primary); }
.md-manual-block { display: flex; flex-direction: column; gap: 10px; padding-top: 22px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-manual-heading { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: .01em; color: var(--dsw-alias-label-primary); }
.md-manual-text { margin: 0; font-size: 13px; line-height: 1.8; color: var(--dsw-alias-label-secondary); }
.md-manual-list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; line-height: 1.8; color: var(--dsw-alias-label-secondary); }
.md-manual-tree { margin: 0; padding: 14px 16px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.7; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; overflow: auto; white-space: pre; }
details.md-manual-sub { margin-top: 4px; padding: 10px 14px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; }
.md-manual-sub-summary { cursor: pointer; font-size: 12px; font-weight: 550; color: var(--dsw-alias-label-primary); }
.md-manual-sub[open] .md-manual-sub-summary { margin-bottom: 8px; }
.md-manual-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.md-manual-code { display: block; max-height: 130px; overflow: auto; margin: 0; padding: 10px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; white-space: pre-wrap; word-break: break-all; }
.md-manual-path { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-book-head { display: flex; flex-direction: column; gap: 6px; padding: 4px 4px 16px; }
.md-book-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.md-book-title { margin: 0; font-size: 20px; font-weight: 600; }
.md-book-title:focus-visible { outline-offset: 4px; }
.md-book-locate { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 32px; height: 32px; padding: 0; font: inherit; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; cursor: pointer; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.md-book-locate:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l3); }
.md-book-locate:active:not(:disabled) { transform: translateY(0.5px); }
.md-book-locate:disabled { opacity: .55; cursor: default; }
.md-book-heading > .md-book-title { flex: 1 1 auto; min-width: 0; }
.md-book-ocr { position: relative; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 32px; height: 32px; padding: 0; font: inherit; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; cursor: pointer; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.md-book-ocr:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l3); }
.md-book-ocr:active:not(:disabled) { transform: translateY(0.5px); }
.md-book-ocr:disabled, .md-book-ocr[aria-busy="true"] { opacity: .6; cursor: default; }
.md-book-ocr[data-state="running"] { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 45%, transparent); }
.md-book-ocr[data-state="failed"] { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-book-ocr[data-state="done"] { color: var(--dsw-alias-state-success-primary); }
.md-book-ocr-badge { position: absolute; top: -5px; right: -5px; box-sizing: border-box; min-width: 16px; height: 16px; padding: 0 3px; border: 1px solid var(--dsw-alias-bg-layer-1); border-radius: 999px; background: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--dsw-alias-bg-base); font-size: 10px; font-weight: 600; line-height: 14px; text-align: center; font-variant-numeric: tabular-nums; }
.md-book-ocr-badge[data-tone="bad"] { background: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-book-ocr-badge[data-tone="ok"] { background: var(--dsw-alias-state-success-primary); }
.md-book-ocr-modal { width: min(760px, 94vw); }
.md-book-ocr-dialog { display: flex; flex-direction: column; gap: 10px; max-height: min(72vh, 640px); overflow-y: auto; padding-right: 2px; }
.md-book-ocr-intro { margin: 0; font-size: 13px; line-height: 1.6; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-book-ocr-note, .md-book-ocr-hint, .md-book-ocr-current { margin: 0; font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-book-ocr-summary-line, .md-book-ocr-progress-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 8px 10px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); font-size: 13px; line-height: 1.5; }
.md-book-ocr-progress-head { padding: 0; border: 0; background: transparent; }
.md-book-ocr-count { flex: 0 0 auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; }
.md-book-ocr-prefix { display: grid; grid-template-columns: auto 1fr; gap: 3px 8px; align-items: start; padding: 8px 10px; border: 1px dashed var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; font-size: 12.5px; line-height: 1.55; cursor: pointer; }
.md-book-ocr-prefix > input { grid-row: 1 / span 2; margin: 3px 0 0; accent-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-book-ocr-prefix-title { font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-book-ocr-hint { grid-column: 2; }
.md-book-ocr-list-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-book-ocr-list-actions { display: inline-flex; align-items: center; gap: 4px; }
.md-book-ocr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.md-book-ocr-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; }
.md-book-ocr-row[data-disabled="true"] { opacity: .62; }
.md-book-ocr-row[data-blocked="true"] { border-color: color-mix(in srgb, var(--pdf-danger, var(--dsw-alias-state-error-primary)) 35%, transparent); }
.md-book-ocr-row[data-current="true"] { border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 50%, transparent); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 7%, transparent); }
.md-book-ocr-row-main { flex: 1 1 auto; display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; line-height: 1.5; }
.md-book-ocr-progress-row { align-items: center; }
.md-book-ocr-row input[type="checkbox"] { flex: 0 0 auto; margin: 0; accent-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-book-ocr-code { flex: 0 0 auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; }
.md-book-ocr-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-book-ocr-pages { flex: 0 0 auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; font-variant-numeric: tabular-nums; }
.md-book-ocr-row-side { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; max-width: 46%; font-size: 12px; line-height: 1.5; text-align: right; }
.md-book-ocr-state { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-book-ocr-state[data-tone="bad"], .md-book-ocr-state[data-blocked="true"], .md-book-ocr-row-side .md-book-ocr-error { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-book-ocr-state[data-tone="ok"] { color: var(--dsw-alias-state-success-primary); }
.md-book-ocr-fee, .md-book-ocr-prefix-note { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; }
.md-book-ocr-progress-head strong, .md-book-ocr-row-side .md-book-ocr-error { font-size: 12px; }
.md-book-ocr-row-side .md-book-ocr-error { margin: 0; }
.md-book-ocr-loading, .md-book-ocr-error { margin: 0; font-size: 12.5px; line-height: 1.6; }
.md-book-ocr-loading { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-book-ocr-error { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-book-ocr-bar { height: 6px; overflow: hidden; border-radius: 999px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-book-ocr-bar-fill { display: block; height: 100%; border-radius: inherit; background: var(--pdf-accent, var(--dsw-alias-brand-primary)); transition: width .2s ease; }
.md-book-ocr-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.md-book-meta { display: flex; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-chapters { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-chapters-more { display: flex; justify-content: center; padding: 10px 0; }
.md-chapter { border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-row { display: grid; grid-template-columns: 52px minmax(0, 1fr) auto auto auto 18px; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 11px 8px; font: inherit; color: inherit; text-align: left; background: none; border: 0; border-radius: 10px; cursor: pointer; transition: background .15s ease, transform .12s ease; }
.md-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-row:active { transform: scale(.998); }
.md-chapter[data-located="true"] > .md-row { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.md-detail { animation: md-detail-in .16s ease-out; }
@keyframes md-detail-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.md-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--dsw-alias-label-secondary); letter-spacing: .02em; }
.md-ch-title { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-session-count { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.md-kind { font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l3); border-radius: 999px; padding: 1px 7px; white-space: nowrap; }
.md-pages { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.md-last-page { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.md-chevron { position: relative; width: 18px; height: 18px; }
.md-chevron::before { content: ""; position: absolute; top: 50%; left: 40%; width: 6px; height: 6px; border-right: 1.5px solid var(--dsw-alias-label-secondary); border-bottom: 1.5px solid var(--dsw-alias-label-secondary); transform: translate(0, -50%) rotate(-45deg); transition: transform .16s ease; }
.md-chapter[data-open="true"] .md-chevron::before { transform: translate(0, -50%) rotate(45deg); }
.md-detail { display: flex; flex-direction: column; gap: 8px; padding: 2px 8px 16px 70px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-tips { margin-top: 22px; }
.md-tips-line { font-size: 13px; line-height: 1.7; color: var(--dsw-alias-label-secondary); }
.md-detail-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.md-attach-item { display: inline-flex; align-items: center; gap: 4px; max-width: 46%; }
.md-attach-link { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: inherit; text-align: left; background: none; border: 0; padding: 0; cursor: pointer; color: var(--dsw-alias-brand-primary, #2f6df6); text-decoration: none; }
.md-attach-link:hover { text-decoration: underline; }
.md-attach-modal { width: min(960px, 94vw); }
.md-attach-image { display: block; max-width: 100%; max-height: 70vh; margin: 0 auto; object-fit: contain; }
.md-attach-frame { width: 100%; height: min(72vh, 780px); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; }
.md-attach-text { max-height: 70vh; overflow: auto; margin: 0; padding: 12px; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 8px; }
/* Concept ledger: the 「看不懂」 action under an answer and its small menu. */
.md-concept-action { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.md-concept-prompt { flex: 0 0 auto; width: max-content; max-width: 100%; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; word-break: keep-all; writing-mode: horizontal-tb; }
.md-concept-item { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 2px; padding: 1px 2px 1px 8px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 999px; background: var(--pdf-bg, transparent); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-concept-item[data-state="known"] { opacity: .45; }
.md-concept-item[data-state="unknown"] { opacity: .7; border-style: dashed; }
.md-concept-name { font-size: 12px; line-height: 1.5; white-space: nowrap; }
.md-concept-verdict { width: 20px; height: 20px; min-width: 20px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.md-concept-verdict:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-concept-verdict:disabled { opacity: .35; cursor: default; }
.md-concept-notice { flex-basis: 100%; font-size: 11px; line-height: 1.5; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-concept-pop { position: absolute; z-index: 40; right: 0; top: calc(100% + 4px); box-sizing: border-box; width: 280px; padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }
.md-concept-pop-title { font-size: 12px; font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-concept-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.md-concept-chip { font: inherit; font-size: 12px; line-height: 1.5; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); background: none; cursor: pointer; }
.md-concept-chip:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-concept-chip[data-state="shaky"] { border-style: dashed; }
.md-concept-chip[data-state="known"] { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-concept-chip[data-state="unknown"] { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-concept-chip:disabled { opacity: .55; cursor: default; }
.md-concept-add { font: inherit; font-size: 12px; line-height: 1.5; padding: 1px 8px; border-radius: 999px; border: 1px dashed var(--pdf-border, var(--dsw-alias-border-l2)); color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); background: none; cursor: pointer; }
.md-concept-add:hover { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-concept-manual { width: 300px; }
.md-concept-manual-row { display: flex; align-items: center; gap: 6px; }
.md-concept-input { flex: 1 1 auto; min-width: 0; box-sizing: border-box; height: 30px; padding: 0 8px; font: inherit; font-size: 12px; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 8px; }
.md-concept-input:focus { outline: none; border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-concept-manual-add { flex: none; height: 30px; padding: 0 10px; }
.md-concept-pop-notice { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-attach-del { border: none; background: transparent; color: var(--dsw-alias-label-tertiary, #888); cursor: pointer; font-size: 13px; line-height: 1; padding: 2px 4px; }
.md-attach-del:hover { color: var(--dsw-alias-state-warning-primary, #d9534f); }
.md-detail-open { margin-left: auto; }
.md-detail-key { color: var(--dsw-alias-label-secondary); }
.md-translated-wrap { display: inline-flex; }
.md-translated-pill { height: 28px; min-height: 28px; padding: 0 10px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 999px; background: transparent; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; }
.md-translated-pill:hover { color: var(--pdf-text, var(--dsw-alias-label-primary)); border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-session-menu.md-translated-menu { width: auto; min-width: 180px; max-width: 320px; }
.md-translated-menu-head { padding: 2px 8px 4px; }
.md-detail-value { color: var(--dsw-alias-label-primary); word-break: break-all; }
.md-detail-actions { display: flex; gap: 8px; }
.md-detail-empty { color: var(--dsw-alias-label-secondary); }
/* 2026-12-16: the chapter page's three entries — 笔记 / 习题 / 过往产物. */
.md-chapter-entries { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; padding-top: 10px; border-top: 1px dashed var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-chapter-entry { align-items: flex-start; }
.md-chapter-entry-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.md-chapter-entry-actions .md-note-task-entry { display: inline-flex; align-items: center; }
.md-chapter-exercise-open { max-width: min(100%, 560px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-chapter-blanks { margin-top: 4px; }
.md-sessions { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; padding-top: 10px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.md-sessions-head { display: flex; align-items: center; justify-content: flex-start; gap: 10px; flex-wrap: wrap; }
.md-session-digest { margin-left: auto; }
.md-sessions-wrap[data-collapsed="true"] .md-session-group { display: none; }
.md-sessions-title { font-size: 12px; color: var(--dsw-alias-label-primary); }
.md-session-state { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-session-group { display: flex; flex-direction: column; gap: 2px; }
.md-session-group-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-session-mode { flex: none; min-width: 44px; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-session-new { padding: 2px 8px; font-size: 12px; }
.md-session-menu-wrap { position: relative; display: inline-flex; }
.md-session-menu { position: fixed; z-index: 60; box-sizing: border-box; width: 236px; padding: 6px; display: flex; flex-direction: column; gap: 2px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }
.md-session-menu-row { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; padding: 6px 8px; font: inherit; text-align: left; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: none; border: 0; border-radius: 6px; cursor: pointer; }
.md-session-menu-row:hover, .md-session-menu-row:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-session-menu-label { font-size: 12px; line-height: 1.4; }
.md-session-menu-hint { font-size: 11px; line-height: 1.35; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-session-menu-sep { height: 1px; margin: 4px 2px; background: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-session-tier { flex: none; margin-left: 2px; padding: 0 4px; font-size: 11px; line-height: 16px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 4px; }
.md-session-list { list-style: none; margin: 0; padding: 0 0 0 52px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.md-session-row { display: flex; align-items: center; gap: 2px; min-width: 0; border-radius: 6px; }
.md-session-row:hover, .md-session-row:focus-within { background: var(--dsw-alias-interactive-bg-hover); }
.md-session { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); text-align: left; background: none; border: 0; border-radius: 6px; padding: 3px 6px; cursor: pointer; }
.md-session-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-session-link { flex: none; font-size: 11px; line-height: 1.3; color: var(--dsw-alias-brand-primary); border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent); border-radius: 6px; padding: 0 4px; }
.md-session-actions { flex: none; display: flex; gap: 2px; padding-right: 4px; opacity: 0; transition: opacity .1s ease; }
.md-session-row:hover .md-session-actions, .md-session-row:focus-within .md-session-actions { opacity: 1; }
/* Blank rows keep their 贴 / 撤 / 导出 controls visible: they are the only way
   to reach a sheet from the page, and hiding them behind a hover made the list
   look like plain text. */
.md-blank-list .md-session-actions { opacity: 1; }
.md-icon-btn { font: inherit; font-size: 12px; line-height: 1.4; color: var(--dsw-alias-label-secondary); background: none; border: 0; border-radius: 6px; padding: 1px 5px; cursor: pointer; }
.md-icon-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.md-icon-btn-text { font-size: 11px; }
.md-session-edit { flex: 1 1 auto; display: flex; align-items: center; gap: 6px; min-width: 0; padding: 2px 4px; }
.md-session-input { flex: 1 1 auto; min-width: 0; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; padding: 2px 6px; }
.md-session-edit-error { flex: none; font-size: 12px; color: var(--dsw-alias-state-error-primary); }
/* Blank paper: one white A4 sheet in a wide modal. On screen the paper follows
   the reader's inverted-paper mode (auto / on / off) through the data-paper
   rules below; export PNG and the sheet file always keep white paper.
   The card must never grow past the host modal's padding box: the host centers
   an over-tall card on the viewport, so a 660x933 sheet plus its tool rail made
   the card ~1170px tall and pushed the title row and the whole rail above the
   top edge — the reader was left looking at a bare sheet with no tools. Cap the
   card with max-height 100% (the host's documented way) and let the sheet
   scroll inside the stage, never the card. */
.md-blank-modal { width: min(1100px, 96vw); max-height: 100%; }
.md-blank-content { flex: 1 1 auto; min-height: 0; }
.md-blank-content > div:last-child { flex: 1 1 auto; min-height: 0; }
.md-blank-modal .md-modal-body { flex: 1 1 auto; min-height: 0; }
.md-blank-body { position: relative; display: flex; flex-direction: column; gap: 8px; flex: 1 1 auto; min-height: 0; --annot-ui-ink: var(--pdf-accent, var(--dsw-static-blue-600)); --annot-ui-bg: var(--dsw-alias-bg-base); --annot-ui-halo: rgba(255, 255, 255, .85); }
/* The folded drawing rail leaves this floating handle; it sits on the canvas
   corner and never takes layout space. */
.md-blank-rail-handle { position: absolute; top: 4px; right: 4px; z-index: 8; opacity: .92; background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 92%, transparent); }
.md-blank-rail-handle:hover { opacity: 1; }
.md-blank-rail { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 0 8px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
/* The sheet's tools use the reader's Word-style groups (43c13c4): one faint
   wash per group, the caption inline before its controls, and no per-button
   frame. The right column is narrow, so its groups dissolve into one flat row. */
.md-blank-rail .md-blank-group { display: inline-flex; align-items: center; flex: 0 1 auto; flex-wrap: wrap; box-sizing: border-box; min-width: 0; min-height: 40px; gap: 4px; padding: 4px; border-radius: 8px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 3%, transparent); }
.md-blank-rail .md-blank-group[data-label]::before { content: attr(data-label); flex: 0 0 auto; margin-right: 4px; font-size: 11px; line-height: 1.4; white-space: nowrap; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-blank-rail .md-rail-btn { box-sizing: border-box; width: 32px; height: 32px; min-height: 32px; padding: 0; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); box-shadow: none; }
.md-blank-rail .md-rail-btn:hover:not(:disabled):not([data-on="true"]) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); box-shadow: none; }
.md-blank-rail .md-rail-btn[data-on="true"] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
.md-blank-rail .md-rail-btn:disabled { opacity: .55; cursor: default; }
.md-blank-rail .md-rail-btn:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; }
.md-blank-rail .md-rail-btn.md-blank-zoom { width: auto; min-width: 44px; padding: 0 6px; font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; }
.md-blank-rail > .md-rail-sep { display: none; }
.md-blank-rail .md-blank-colors { padding: 0; gap: 4px; }
.md-blank-rail .md-blank-width { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0; }
.md-blank-rail .md-blank-width .md-note-style-label { display: none; }
.md-blank-rail .md-blank-tail { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; }
.md-blank-rail .md-blank-status { margin-left: 0; padding: 0 4px; font-size: 12px; line-height: 1.4; }
.md-blank-side .md-blank-rail .md-blank-group { display: contents; }
/* display: contents leaves the ::before caption as a child, so the flat right
   column would still show three stray labels; the controls alone are the bar. */
.md-blank-side .md-blank-rail .md-blank-group[data-label]::before { display: none; }
.md-blank-side .md-blank-rail { gap: 4px; padding: 4px 0; }
/* Split pane only (the inline sheet): the sheet's tool band must end on the
   same line as the PDF pane's bar. The PDF bar is 4px padding + two 40px rows
   + a 4px gap + 4px padding + a 1px border = 93px; the rail sits behind the
   inline wrapper's 8px top padding and keeps 8px under its last row, so pull
   it up 4px and drop that bottom padding to 4px: 4 + 84 + 4 + 1 = 93. A wide
   pane fits all six groups on one 40px row, so min-height pins that same 93px
   band; border-box includes the 4px bottom padding and the 1px border (89),
   and flex-start keeps the lone row at the top instead of stretching it. The
   seam also takes the PDF bar's shade (border-l3) instead of the lighter
   hairline. */
.md-blank-inline .md-blank-rail { box-sizing: border-box; min-height: 89px; align-content: flex-start; margin-top: -4px; padding: 0 0 4px; border-bottom-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
/* One export button, two formats (P1.5c 收尾): the sheet's own file and a PNG. */
.md-blank-export-wrap { position: relative; display: inline-flex; }
.md-blank-export-menu { position: absolute; top: calc(100% + 4px); right: 0; z-index: 60; min-width: 168px; padding: 4px; display: flex; flex-direction: column; gap: 2px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--pdf-shadow, none); }
.md-blank-colors { display: flex; align-items: center; gap: 4px; padding: 0 4px; }
.md-blank-colors .md-note-color { width: 16px; height: 16px; min-width: 16px; }
.md-blank-width { gap: 6px; }
.md-blank-width input[type="range"] { width: 64px; }
.md-blank-status { margin-left: auto; font-size: 12px; line-height: 1.4; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-blank-status[data-state="error"] { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-blank-stage { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; padding: 0; background: var(--pdf-paper, var(--dsw-static-neutral-bluish-50)); border-radius: 10px; }
/* The sheet is an endless canvas: one viewport, one scaled world layer. The A4
   paper is only a shadow at the origin, so old ink keeps a reference. */
.md-blank-viewport { position: absolute; inset: 0; overflow: hidden; touch-action: none; cursor: grab; }
/* The hand tool is the only one that pans (an empty data-tool calls beginPan),
   so only it may show the closed hand. This was a bare :active, which ties on
   specificity with every tool cursor below (0,2,0) and won on source order:
   pressing down with the eraser swapped the rubber for a grabbing hand. */
.md-blank-viewport[data-tool=""]:active { cursor: grabbing; }
.md-blank-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
/* Two scrollbar lanes float over the sheet's edges (2026-12-13). The canvas is
   endless, so a lane is the way back to the ink: it spans the marks' box (the
   origin A4 on an empty sheet) and its thumb is the share of that box the pane
   shows, so a zoom shortens the thumb and a pan slides it. The lanes sit out of
   the flow, their track is transparent to the pointer and only the thumb takes
   a press, so neither the pen nor a pan near the edge is blocked. They stay
   faint until the pointer is on the thumb, so the white paper stays white.
   The paper is light in both themes, so the thumb takes the paper's own ink
   (near-black in dark mode too) rather than a label colour that flips with the
   theme and would vanish on it.
   BLANK_SCROLL_LANE in features/blanks/blanks.js repeats inset 4 / width 14 /
   end 22: a track is the pane minus them, and test/blanks-feel.test.mjs keeps
   the two in step. */
.md-blank-scroll { position: absolute; z-index: 4; pointer-events: none; }
.md-blank-scroll-y { top: 4px; right: 4px; bottom: 4px; width: 14px; }
.md-blank-scroll-x { left: 4px; right: 22px; bottom: 4px; height: 14px; }
.md-blank-scroll-thumb { position: absolute; border-radius: 999px; opacity: .35; pointer-events: auto; cursor: grab; touch-action: none; background: color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 70%, transparent); transition: opacity .12s ease; }
.md-blank-scroll-y > .md-blank-scroll-thumb { left: 3px; right: 3px; }
.md-blank-scroll-x > .md-blank-scroll-thumb { top: 3px; bottom: 3px; }
.md-blank-scroll-thumb:hover, .md-blank-scroll-thumb:active, .md-blank-scroll-thumb[data-on="true"] { opacity: 1; }
.md-blank-scroll-thumb:active { cursor: grabbing; }
.md-blank-viewport .md-annot-ink { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 2; }
.md-blank-viewport .md-annot-text { pointer-events: none; }
.md-blank-viewport[data-tool=""] .md-annot-text { pointer-events: auto; cursor: move; user-select: none; -webkit-user-select: none; }
/* Pasted pictures (P1.5c): a sheet element under the ink, movable and
   resizable while the hand tool is active; with a drawing tool they are
   transparent to the pointer so the pen draws over them. */
.md-blank-images { position: absolute; inset: 0; z-index: 1; pointer-events: none; }
.md-blank-image { position: absolute; pointer-events: none; user-select: none; }
.md-blank-viewport[data-tool=""] .md-blank-image { pointer-events: auto; cursor: move; }
.md-blank-image > img { display: block; width: 100%; height: 100%; user-select: none; -webkit-user-drag: none; }
.md-blank-image[data-selected='true'] { outline: 2px solid var(--annot-ui-ink, var(--pdf-accent, var(--dsw-static-blue-600))); outline-offset: 2px; }
.md-blank-image-tools { position: absolute; inset: 0; pointer-events: none; }
.md-blank-image-delete { position: absolute; top: -10px; right: -10px; width: 20px; height: 20px; padding: 0; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 999px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; line-height: 1; cursor: pointer; pointer-events: auto; }
.md-blank-image-delete:hover { background: var(--pdf-danger, var(--dsw-alias-state-error-primary)); color: var(--dsw-alias-label-primary-foreground); }
.md-blank-image-resize { position: absolute; right: -7px; bottom: -7px; width: 14px; height: 14px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 3px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); cursor: nwse-resize; pointer-events: auto; }
.md-blank-notice { margin: 0 0 8px; font-size: 12px; line-height: 1.5; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-editor-host { position: absolute; }
/* Selected text: a pane-pixel frame with four corner handles and a delete
   button. The frame ignores the pointer so the note itself still starts the
   move drag; only the handles and the button take it. */
.md-blank-select { position: absolute; inset: 0; z-index: 5; pointer-events: none; }
.md-blank-text-box { position: absolute; box-sizing: border-box; border: 1.5px solid var(--annot-ui-ink, var(--pdf-accent, var(--dsw-static-blue-600))); box-shadow: 0 0 0 1px var(--annot-ui-halo, rgba(255, 255, 255, .85)); border-radius: 2px; pointer-events: none; }
.md-blank-text-handle { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; background: var(--annot-ui-bg, var(--dsw-alias-bg-base)); border: 1.5px solid var(--annot-ui-ink, var(--pdf-accent, var(--dsw-static-blue-600))); border-radius: 6px; pointer-events: auto; cursor: nwse-resize; }
.md-blank-text-handle[data-corner="ne"], .md-blank-text-handle[data-corner="sw"] { cursor: nesw-resize; }
.md-blank-text-delete { position: absolute; top: -10px; right: -10px; width: 20px; height: 20px; padding: 0; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 999px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; line-height: 1; cursor: pointer; pointer-events: auto; }
.md-blank-text-delete:hover { background: var(--pdf-danger, var(--dsw-alias-state-error-primary)); color: var(--dsw-alias-label-primary-foreground); }
.md-blank-zoom { width: auto; min-width: 44px; padding: 0 6px; font-size: 11px; font-variant-numeric: tabular-nums; }
/* A tool cursor holds while the button is down too: one declaration covers the
   idle and the pressed state, so a mark gesture never reads as a pan and the
   result does not depend on where the :active rules sit. */
.md-blank-viewport[data-tool="pen"], .md-blank-viewport[data-tool="pen"]:active { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M4.6 16.6 15.7 5.4 18.6 8.3 7.4 19.4Z' fill='%23fff' stroke='%23111827' stroke-width='1.2' stroke-linejoin='round'/%3E%3Cpath d='M3 21 5.1 17.2 6.8 18.9Z' fill='%23111827'/%3E%3C/svg%3E") 3 21, crosshair; }
.md-blank-viewport[data-tool="erase"], .md-blank-viewport[data-tool="erase"]:active { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'%3E%3Cg transform='rotate(38 14 14)'%3E%3Crect x='9' y='4' width='10' height='20' rx='2' fill='%23fff' stroke='%23111827' stroke-width='1.4'/%3E%3Cpath d='M9 13h10v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2Z' fill='%23e2e8f0' stroke='%23111827' stroke-width='1.4'/%3E%3C/g%3E%3C/svg%3E") 4 19, cell; }
.md-blank-viewport[data-tool="text"], .md-blank-viewport[data-tool="line"], .md-blank-viewport[data-tool="arrow"],
.md-blank-viewport[data-tool="rect"], .md-blank-viewport[data-tool="diamond"], .md-blank-viewport[data-tool="ellipse"] { cursor: crosshair; }
.md-blank-close { margin-left: 4px; }
.md-blank-side { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.md-blank-inline { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; padding: 8px; }
.md-blank-inline .md-blank-body { flex: 1 1 auto; min-height: 0; }
.md-blank-page { position: relative; flex: none; box-sizing: border-box; width: min(100%, 660px); aspect-ratio: 210 / 297; background: #fff; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 4px; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); touch-action: none; overflow: hidden; }
.md-blank-page[data-tool="text"], .md-blank-page[data-tool="line"], .md-blank-page[data-tool="arrow"],
.md-blank-page[data-tool="rect"], .md-blank-page[data-tool="diamond"], .md-blank-page[data-tool="ellipse"] { cursor: crosshair; }
.md-blank-page .md-annot-ink { z-index: 2; }
.md-blank-page .md-annot-text { pointer-events: none; }
.md-blank-page[data-tool=""] .md-annot-text { pointer-events: auto; cursor: text; }
.md-blank-page[data-tool=""] .md-annot-text:hover { border-color: color-mix(in srgb, var(--annot-ui-ink) 55%, transparent); }
/* Inverse paper on the blank sheet: the stage becomes the dark page the reader
   shows, and its annotation chrome, caret, placeholder and scrollbar thumb flip
   with it. The exported SVG/PNG keeps its fixed white paper instead. */
.md-blank-body[data-paper="invert"] { --annot-ui-ink: #fff; --annot-ui-bg: #000; --annot-ui-halo: rgba(0, 0, 0, .55); }
.md-blank-body[data-paper="invert"] .md-blank-stage { background: #000; }
body[data-ds-dark-theme] .md-blank-body[data-paper="invert"] .md-blank-stage { background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-blank-body[data-paper="invert"] .md-note-input { caret-color: #fff; }
.md-blank-body[data-paper="invert"] .md-note-input::placeholder { color: #fff; opacity: .72; }
.md-blank-body[data-paper="invert"] .md-blank-scroll-thumb { background: color-mix(in srgb, #fff 70%, transparent); }
.md-picker { position: absolute; z-index: 9; left: 50%; top: 10%; transform: translateX(-50%); width: min(600px, 94%); max-height: 74%; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; padding: 16px 16px 12px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; }
.md-picker-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-picker-search { font: inherit; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; padding: 6px 10px; }
.md-picker-list { list-style: none; margin: 0; padding: 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }
.md-picker-row { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box; font: inherit; font-size: 12px; text-align: left; color: var(--dsw-alias-label-primary); background: none; border: 0; border-radius: 6px; padding: 5px 6px; cursor: pointer; }
.md-picker-row:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.md-picker-row:disabled { opacity: .55; cursor: default; }
.md-picker-name { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-picker-flag { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 999px; padding: 0 6px; }
.md-picker-time { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.md-picker-note { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-picker-empty { padding: 24px 4px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.md-digest-text { flex: 1 1 auto; min-height: 0; overflow: auto; margin: 0; padding: 12px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-primary); }
.md-digest-actions { flex: none; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* Annotation chrome on the paper: one ink and one halo, flipped together with
   the paper. In normal mode this is the plugin's blue accent (blue-600 light,
   blue-400 dark); inverted mode switches every frame and handle to white. The
   black paper fill and white ink below are paper, not UI tokens. */
.md-reader, .md-side {
  --annot-ui-ink: var(--pdf-accent, var(--dsw-static-blue-600));
  --annot-ui-bg: var(--dsw-alias-bg-base);
  --annot-ui-halo: rgba(255, 255, 255, .85);
  --annot-ui-halo-invert: rgba(0, 0, 0, .55);
}
.md-reader[data-paper="invert"], .md-side[data-paper="invert"] {
  --annot-ui-ink: #fff;
  --annot-ui-bg: #000;
  --annot-ui-halo: var(--annot-ui-halo-invert);
}
/* In dark mode the inverted paper should sit on the same near-black as the
   app, not pure black. A final contrast pivots every paper layer (plain invert
   and the SVG enhancement levels alike): 0 -> #1b1b1c, white -> #e4. In light
   mode the factor is 1, so forced inversion keeps its old black page. */
body { --pdf-invert-contrast: 1; }
body[data-ds-dark-theme] { --pdf-invert-contrast: .788; }
/* Only the paper layers flip: the PDF canvas, the translated DOM text layer,
   and the bitmap inside a mask. The annotation layer and the page wrap stay
   unfiltered, so ink keeps the colours the user picked. */
.md-reader[data-paper="invert"] .md-reader-canvas,
.md-side[data-paper="invert"] .md-reader-canvas {
  filter: var(--pdf-enh, invert(1) hue-rotate(180deg)) contrast(var(--pdf-invert-contrast, 1));
  background: #fff;
}
.md-reader[data-paper="invert"] .md-overlay-text,
.md-side[data-paper="invert"] .md-overlay-text {
  filter: var(--pdf-enh, invert(1) hue-rotate(180deg)) contrast(var(--pdf-invert-contrast, 1));
}
.md-reader[data-paper="invert"] .md-mask-page-image,
.md-side[data-paper="invert"] .md-mask-page-image {
  filter: var(--pdf-enh, invert(1) hue-rotate(180deg)) contrast(var(--pdf-invert-contrast, 1));
}
/* The enhancement levels swap the whole filter: the SVG version already
   inverts, so it must replace the plain invert rather than stack on it. */
.md-reader[data-paper="invert"][data-enh="soft"], .md-side[data-paper="invert"][data-enh="soft"] { --pdf-enh: url(#pdfdesk-enh-soft); }
.md-reader[data-paper="invert"][data-enh="clear"], .md-side[data-paper="invert"][data-enh="clear"] { --pdf-enh: url(#pdfdesk-enh-clear); }
.md-reader[data-paper="invert"][data-enh="ink"], .md-side[data-paper="invert"][data-enh="ink"] { --pdf-enh: url(#pdfdesk-enh-ink); }
/* Day paper: the same grey-only idea without the inversion. The filter only
   replaces the levelled grey pixels, so a coloured figure keeps its colours and
   the white paper stays white while ink gets darker and bolder. */
.md-reader[data-enh="soft"]:not([data-paper="invert"]), .md-side[data-enh="soft"]:not([data-paper="invert"]) { --pdf-enh-day: url(#pdfdesk-day-soft); }
.md-reader[data-enh="clear"]:not([data-paper="invert"]), .md-side[data-enh="clear"]:not([data-paper="invert"]) { --pdf-enh-day: url(#pdfdesk-day-clear); }
.md-reader[data-enh="ink"]:not([data-paper="invert"]), .md-side[data-enh="ink"]:not([data-paper="invert"]) { --pdf-enh-day: url(#pdfdesk-day-ink); }
.md-reader[data-enh]:not([data-paper="invert"]) .md-reader-canvas,
.md-side[data-enh]:not([data-paper="invert"]) .md-reader-canvas,
.md-reader[data-enh]:not([data-paper="invert"]) .md-mask-page-image,
.md-side[data-enh]:not([data-paper="invert"]) .md-mask-page-image {
  filter: var(--pdf-enh-day, none);
}
/* The filter definitions themselves never take space or paint. */
.md-enh-defs { position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none; }
.md-reader[data-paper="invert"] .md-reader-page-wrap,
.md-side[data-paper="invert"] .md-reader-page-wrap {
  background: #000;
}
body[data-ds-dark-theme] .md-reader[data-paper="invert"] .md-reader-page-wrap,
body[data-ds-dark-theme] .md-side[data-paper="invert"] .md-reader-page-wrap {
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
}
.md-reader[data-paper="invert"] .md-note-input,
.md-side[data-paper="invert"] .md-note-input {
  caret-color: #fff;
}
.md-reader[data-paper="invert"] .md-note-input::placeholder,
.md-side[data-paper="invert"] .md-note-input::placeholder {
  color: #fff;
  opacity: .72;
}
.md-reader { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; background: var(--pdf-bg, var(--dsw-alias-bg-base)); color: var(--pdf-text, var(--dsw-alias-label-primary)); container-type: inline-size; container-name: pdfdesk-reader; }
/* The measured reader area (1.5): the single reader and the split both fill it,
   and its width decides whether the split may show at all (<900px → single). */
.md-reader-area { position: absolute; inset: 0; }
/* The single reader fills the measured reader area. The blank sheet is a
   split-pane tab (P1.5b), so this shell no longer hosts a second column. */
.md-reader-shell { position: absolute; inset: 0; }
.md-reader-bar { flex: none; display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; padding: 8px 16px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
/* The bar is a flex item of the reader, so z-index applies without positioning:
   the edge rail (z 40) spans the whole reader height and must not take the
   pointer over the bar's right-hand controls (close, paper). The tab row below
   is also a z-indexed flex item; the bar must outrank it, or the 视图 dropdown
   opens behind the tab strip (same z-index, later sibling wins). */
.md-reader-bar { z-index: 42; }
.md-reader-subbar { z-index: 41; }
/* 2026-12-17: the main reader's top-bar fold is the same 160ms transform-only
   FLIP as the pane toolbar (reader.js owns the WAAPI keyframes). The root is
   clipped only while [data-bar-motion] so the bar can slide out of the top
   while every in-flow row below travels with it; at rest nothing is cut. */
.md-reader[data-bar-motion] { overflow: hidden; }
.md-reader[data-bar-motion] > .md-reader-bar { pointer-events: none; will-change: transform; }
/* Workspace tabs (1.2): one chrome row between the top bar and the tool row.
   It never takes part in the page's scrolling plane; a long tab list and the
   trailing plus scroll sideways together inside this row. */
.md-workspace-tabrow { flex: none; display: flex; align-items: center; gap: 4px; position: relative; z-index: 41; padding: 2px 8px; overflow-x: auto; scrollbar-width: thin; scrollbar-color: transparent transparent; background: var(--pdf-bg, var(--dsw-alias-bg-base)); border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-workspace-tabrow:hover { scrollbar-color: color-mix(in srgb, var(--pdf-border-strong, var(--dsw-alias-border-l3)) 70%, transparent) transparent; }
.md-workspace-tabrow::-webkit-scrollbar { height: 6px; }
.md-workspace-tabrow::-webkit-scrollbar-thumb { background: transparent; border-radius: 6px; }
.md-workspace-tabrow:hover::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--pdf-border-strong, var(--dsw-alias-border-l3)) 55%, transparent); }
.md-workspace-tabs { display: flex; align-items: center; flex: 0 0 auto; gap: 4px; }
.md-workspace-tabrow .md-reader-bar-toggle { margin-left: auto; flex: 0 0 auto; }
/* Compact tab blocks (boss 2026-12-10 19:1x): a whole rounded rectangle told
   apart by gray only — no outline, no bottom line, no blue edge. The grades are
   one token mixed at three strengths: ordinary, inactive pane's shown tab, and
   the focused pane's shown tab. */
.md-workspace-tab { position: relative; box-sizing: border-box; display: inline-flex; align-items: center; flex: 0 0 auto; height: 28px; max-width: 220px; border: 0; border-radius: 6px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 4%, transparent); }
.md-workspace-tab:hover:not([data-on='true']) { background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 7%, transparent); }
.md-workspace-tab[data-on='true'] { background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 12%, transparent); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-split-tabs[data-focus='false'] .md-workspace-tab[data-on='true'] { background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 8%, transparent); }
.md-workspace-tab-label { box-sizing: border-box; display: block; min-width: 0; max-width: 220px; height: 28px; padding: 0 10px; border: 0; border-radius: 0; background: transparent; font: inherit; font-size: 13px; line-height: 28px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.md-workspace-tab[data-on='true'] .md-workspace-tab-label { color: var(--pdf-text, var(--dsw-alias-label-primary)); font-weight: 600; }
/* One faint divider between neighbours, never on either side of the lit tab. */
.md-workspace-tab + .md-workspace-tab::before { content: ''; position: absolute; left: -2px; top: 7px; bottom: 7px; width: 1px; background: color-mix(in srgb, var(--pdf-text-sub, var(--dsw-alias-label-secondary)) 20%, transparent); pointer-events: none; }
.md-workspace-tab[data-on='true']::before,
.md-workspace-tab[data-on='true'] + .md-workspace-tab::before { content: none; }
/* The close × is visible on hover, on the lit tab and on keyboard focus, but it
   stays in the tab order (no display:none) so it can be reached by keyboard. */
.md-workspace-tab-close { box-sizing: border-box; flex: 0 0 auto; align-self: center; width: 20px; min-width: 20px; height: 20px; min-height: 20px; margin: 0 4px 0 0; padding: 0; border: 0; border-radius: 50%; background: transparent; font: inherit; font-size: 13px; line-height: 1; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); cursor: pointer; opacity: 0; transition: opacity .12s ease, background-color .12s ease, color .12s ease; }
.md-workspace-tab:hover .md-workspace-tab-close,
.md-workspace-tab[data-on='true'] .md-workspace-tab-close,
.md-workspace-tab-close:focus-visible { opacity: 1; }
.md-workspace-tab-close:hover,
.md-workspace-tab-close:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
/* Reordering a tab (T-20261211-01): the block being dragged drops its contrast,
   and the edge it would snap to paints a 2px line. The line is a ::after on the
   tab itself, so a drop costs no extra node and no layout shift. */
.md-workspace-tab[data-dragging='true'] { opacity: .55; }
.md-workspace-tab[data-drop='before']::after,
.md-workspace-tab[data-drop='after']::after { content: ''; position: absolute; top: 4px; bottom: 4px; width: 2px; border-radius: 1px; background: var(--pdf-accent, var(--dsw-static-blue-600)); pointer-events: none; }
.md-workspace-tab[data-drop='before']::after { left: -3px; }
.md-workspace-tab[data-drop='after']::after { right: -3px; }
.md-workspace-add-wrap { display: inline-flex; flex: 0 0 auto; }
/* The 100% add menu is portaled under its button (the strip scrolls). */
.md-workspace-add-menu { z-index: 61; }
/* The view switch: single layout is current; split stays a disabled row with
   the reason in its title until the split panes land (1.3). */
.md-view-control { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; }
.md-reader .md-reader-bar .md-view-toggle { box-sizing: border-box; min-height: 32px; padding: 2px 8px; border-radius: 6px; }
.md-view-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 60; min-width: 196px; padding: 6px; display: flex; flex-direction: column; gap: 2px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--pdf-shadow, none); }
/* The view switch is two layout pictures, not two text rows: the whole-page
   picture is one target, the split picture is two targets (left/right pane).
   Clicking a split half switches to the split and focuses that pane. */
.md-view-thumbs { display: flex; align-items: flex-start; gap: 10px; }
.md-view-thumb { box-sizing: border-box; width: 84px; margin: 0; padding: 4px; display: flex; flex-direction: column; align-items: stretch; gap: 4px; border: 1px solid transparent; border-radius: 8px; background: transparent; -webkit-appearance: none; appearance: none; font: inherit; font-size: 12px; line-height: 1.3; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); text-align: center; cursor: pointer; }
.md-view-thumb:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-view-thumb[data-active='true'] { border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 55%, transparent); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 10%, transparent); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-view-thumb-split { cursor: default; }
.md-view-figure { box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 3px; height: 52px; padding: 4px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-view-page { display: block; box-sizing: border-box; width: 58%; height: 100%; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 2px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-view-figure-split { padding: 3px; }
.md-view-half { flex: 1 1 0; box-sizing: border-box; display: flex; align-items: center; justify-content: center; height: 100%; margin: 0; padding: 2px; border: 1px solid transparent; border-radius: 4px; background: transparent; -webkit-appearance: none; appearance: none; cursor: pointer; }
.md-view-half:hover { background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 12%, transparent); }
.md-view-half[data-focus='true'] { border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 55%, transparent); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 10%, transparent); }
.md-view-half .md-view-page { width: 72%; height: 100%; }
.md-view-caption { display: block; }
.md-view-row { display: flex; align-items: center; width: 100%; min-height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; font: inherit; font-size: 12px; text-align: left; color: var(--pdf-text, var(--dsw-alias-label-primary)); cursor: pointer; }
.md-view-row:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-view-row[data-active='true'] { color: var(--pdf-accent, var(--dsw-static-blue-600)); font-weight: 600; }
.md-view-row[data-disabled='true'] { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); cursor: not-allowed; }
/* Split workspace (1.3): a thin global bar over two panes and the divider. The
   only dynamic value is the ratio: the drag rewrites the CSS variable on the
   grid so no pointermove goes through React.
   The md-workspace-split* names are deliberate: the book-split dialog already
   owns .md-split / .md-split-body (grid 1fr+280px), and sharing the class
   made each feature consume the other's layout (P1.5b-2 hand test: the split
   collapsed into the dialog's two-column grid at the top right). */
.md-workspace-split { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; background: var(--pdf-bg, var(--dsw-alias-bg-base)); color: var(--pdf-text, var(--dsw-alias-label-primary)); container-type: inline-size; container-name: pdfdesk-reader; }
/* Above the pane toolbar (.md-side-bar / .md-workspace-tabrow, both 41): the
   bar owns the view menu (z-index 60 inside this stacking context), which must
   not be painted under — or clickable through to — the neighbour's tools. */
.md-split-bar { flex: none; z-index: 43; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-split-bar > .md-btn { box-sizing: border-box; min-height: 32px; padding: 2px 8px; border-radius: 6px; }
.md-split-titles { display: flex; flex-direction: column; gap: 2px; flex: 1 1 0; min-width: 0; }
.md-workspace-split-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, calc((100% - 8px) * var(--md-split-ratio, 0.5))) 8px minmax(0, 1fr); }
.md-split-pane { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-split-tabs { flex: none; position: relative; z-index: 12; display: flex; align-items: center; gap: 4px; padding: 2px 8px; overflow-x: auto; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); scrollbar-width: thin; }
/* The pane strip is the same tab block at a smaller pane budget; its focus is
   the middle gray grade below, not a line. */
.md-split-tabs .md-workspace-tab { max-width: 180px; }
.md-split-tabs .md-workspace-tab-label { max-width: 180px; }
.md-pane-add-wrap { display: inline-flex; flex: 0 0 auto; }
/* The plus is a quiet square: no frame at rest, a hover/focus fill only. */
.md-pane-add { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 28px; min-width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: transparent; font: inherit; font-size: 14px; line-height: 1; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); cursor: pointer; }
.md-pane-add:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-pane-add[aria-expanded='true'] { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-pane-menu { position: absolute; top: 34px; left: 8px; z-index: 60; min-width: 180px; padding: 4px; display: flex; flex-direction: column; gap: 2px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--pdf-shadow, none); }
/* Menu rows and their foldable group rows are one typographic class: 13px, the
   same colour, height and padding. The group caret turns down when it opens. */
.md-pane-menu .md-view-row { font-size: 13px; }
.md-pane-menu-toggle { display: flex; align-items: center; gap: 4px; width: 100%; min-height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; font: inherit; font-size: 13px; text-align: left; color: var(--pdf-text, var(--dsw-alias-label-primary)); cursor: pointer; }
.md-pane-menu-toggle:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-pane-menu-caret { display: inline-flex; align-items: center; justify-content: center; width: 12px; font-size: 13px; line-height: 1; transition: transform .12s ease; }
.md-pane-menu-toggle[aria-expanded='true'] .md-pane-menu-caret { transform: rotate(90deg); }
.md-pane-menu-empty { padding: 2px 8px 6px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-split-divider { position: relative; z-index: 20; cursor: col-resize; touch-action: none; background: transparent; }
/* The 8px column stays the drag target; only a 1px line is visible in its
   middle, and it takes the accent while the pointer is on the seam. */
.md-split-divider::after { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; transform: translateX(-50%); background: var(--pdf-hairline, var(--dsw-alias-border-l2)); pointer-events: none; }
.md-split-divider:hover::after, .md-split-divider:focus-visible::after { background: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-split-doc { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; }
.md-split-doc > .md-side { flex: 1 1 auto; min-height: 0; }
.md-pane-empty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-pane-empty-add { width: 44px; min-width: 44px; height: 44px; font-size: 20px; border-radius: 10px; }
.md-pane-empty-hint { font-size: 12px; }
/* One control height across the reader chrome: every button, group member and
   picker is 32px and shares one baseline. The three groups used to be boxes with
   their own padding and border, which made them 42px tall next to 36px loose
   buttons — three heights in one row. They are flat now and separated by the
   hairlines between groups; pressed state still carries the selection. */
.md-reader-bar > .md-btn { box-sizing: border-box; min-height: 32px; padding: 2px 8px; border-radius: 6px; }
/* The paper switch is a 32px icon button, like the draw-tool icons. */
.md-reader .md-reader-bar .md-paper-toggle { box-sizing: border-box; width: 32px; min-width: 32px; height: 32px; min-height: 32px; padding: 0; }
.md-reader .md-reader-bar .md-paper-toggle[aria-pressed="true"] { color: var(--pdf-accent, var(--dsw-static-blue-600)); border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 60%, transparent); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 14%, transparent); }
.md-paper-control { position: relative; display: inline-flex; align-items: center; gap: 2px; }
/* The bar is icon-first: the shelf, the tool switch and the view switch are
   32px squares like the paper switch, with the label left to title/aria-label.
   The view rule is shared with the split bar because it is the same switch. */
.md-reader .md-reader-bar .md-icon-btn,
.md-view-toggle.md-icon-btn { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 32px; min-width: 32px; height: 32px; min-height: 32px; padding: 0; border: 0; border-radius: 6px; }
.md-reader .md-reader-bar .md-reader-shelf { font-size: 15px; line-height: 1; }
/* 返回章节 stays a text link: the 1px frame and the faint fill appear only on
   hover or keyboard focus, so the resting bar has no box around it. */
.md-reader .md-reader-bar .md-reader-back { background: transparent; border-color: transparent; }
.md-reader .md-reader-bar .md-reader-back:hover:not(:disabled),
.md-reader .md-reader-bar .md-reader-back:focus-visible { border-color: var(--pdf-border, var(--dsw-alias-border-l2)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
/* The bar is one line by contract: its parent is a column, so a wrapped entry
   grows the whole chrome. A long address chip must not squeeze the text entries
   into two lines — every text/icon entry keeps its own line and width, and the
   chip yields with an ellipsis. The note entries reach the bar as the host
   Button, and the kit drops every md-btn-* class before the host gets the list,
   so they are named here by the classes that survive that hand-off. */
.md-reader-bar { overflow-x: clip; }
.md-reader .md-reader-bar > .md-btn,
.md-reader .md-reader-bar .md-reader-back,
.md-reader .md-reader-bar .md-reader-shelf,
.md-reader .md-reader-bar .md-view-toggle,
.md-reader .md-reader-bar .md-note-task-open,
.md-reader .md-reader-bar .md-note-view-open,
.md-reader .md-reader-bar .md-note-review-open,
.md-reader .md-reader-bar .md-reader-fit { white-space: nowrap; flex: 0 0 auto; }
.md-reader .md-reader-bar .md-question-jump { flex: 0 1 auto; min-width: 0; max-width: min(420px, 40vw); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The enhancement picker is a compact select in the tool row, not in the top
   bar: the bar has to stay on one line. */
.md-reader-enh { display: inline-flex; align-items: center; gap: 4px; }
.md-reader-enh .md-reader-lang { min-height: 32px; }
.md-reader-enh .md-reader-lang:disabled { opacity: .55; }
.md-reader-titles { display: flex; flex-direction: column; gap: 4px; flex: 1 1 0; min-width: 0; }
.md-reader-name { font-size: 13px; font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-reader-sub { font-size: 12px; line-height: 1.5; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-reader-tools { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; flex: 0 1 auto; min-width: 0; }
.md-reader-tools .md-btn { white-space: nowrap; flex: 0 0 auto; }
.md-reader-tools > .md-btn { box-sizing: border-box; min-height: 32px; padding: 2px 8px; border-radius: 6px; }
/* A reader column narrower than this (the right preview is open, or a small
   window) cannot hold the first-page / fit / scale controls without pushing the
   tool row onto a second line. They are dropped from the bar there; Home, F and
   the page input still reach them, and zoom in/out stay in the bar. */
/* A narrow panel forces the single layout anyway (plan §1.2: <900px), so the
   view switch is the first control to leave the bar there: it joins the pager,
   zoom and tools only once the bar has room for all of them. */
@container pdfdesk-reader (max-width: 900px) {
  .md-reader-bar .md-view-control,
  .md-split-bar .md-view-control { display: none; }
}
@container pdfdesk-reader (max-width: 740px) {
  .md-reader-bar .md-reader-first,
  .md-reader-bar .md-reader-fit,
  .md-reader-bar .md-reader-scale { display: none; }
}
.md-reader-pager { display: inline-flex; align-items: center; gap: 2px; padding: 0; border: 0; border-radius: 6px; background: transparent; }
.md-reader-pager .md-btn { box-sizing: border-box; border: 0; background: transparent; height: 32px; min-width: 32px; padding: 0 8px; border-radius: 6px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); box-shadow: none; }
.md-reader-pager .md-btn:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
/* The page box is one framed control: the number input and its "/ N" live
   inside the same 32px frame, radius and background, instead of the total
   hanging outside the input's own border. The input is transparent inside the
   frame; focus lights the frame instead of the input. */
.md-reader-pager .md-reader-pagebox { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 32px; min-height: 32px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); overflow: hidden; }
.md-reader-pager .md-reader-pagebox:focus-within { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-reader-pager .md-reader-pagebox .md-kit-input { display: inline-flex; align-items: center; flex: 0 0 auto; height: 30px; min-width: 0; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; }
.md-reader-pager .md-reader-pagebox input { box-sizing: border-box; width: 44px; min-width: 44px; height: 30px; margin: 0; padding: 0 4px; border: 0; border-radius: 0; background: transparent; font: inherit; font-size: 12px; line-height: 30px; text-align: center; color: var(--pdf-text, var(--dsw-alias-label-primary)); font-variant-numeric: tabular-nums; appearance: textfield; }
.md-reader-pager .md-reader-pagebox input::-webkit-outer-spin-button,
.md-reader-pager .md-reader-pagebox input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.md-reader-pager .md-reader-pagebox input:focus-visible { outline: none; }
.md-reader-pager .md-reader-pagebox .md-reader-of { padding: 0 8px 0 2px; font-size: 12px; line-height: 30px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; }
.md-reader-scale { min-width: 40px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); text-align: right; font-variant-numeric: tabular-nums; }
.md-reader-sep { width: 1px; height: 18px; margin: 0 10px; background: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
/* Zoom/Fit anchors and the continuous top pad compensate scrollTop themselves;
   native CSS scroll anchoring would add a second adjustment at settle/pad and
   move the page another 200-700px. Keep it off only on the reading scrollers. */
.md-reader-stage { position: relative; flex: 1 1 auto; min-height: 0; overflow: auto; overflow-anchor: none; scrollbar-gutter: stable; display: flex; align-items: flex-start; justify-content: safe center; padding: 20px 24px 32px; scrollbar-width: thin; scrollbar-color: transparent transparent; }
/* The stage scrollbar is the loudest thing on a page that has no other chrome:
   it is drawn thin, and only once the pointer is in the reading area. */
.md-reader-stage:hover { scrollbar-color: color-mix(in srgb, var(--pdf-border-strong, var(--dsw-alias-border-l3)) 70%, transparent) transparent; }
.md-reader-stage::-webkit-scrollbar { width: 10px; height: 10px; }
.md-reader-stage::-webkit-scrollbar-track { background: transparent; }
.md-reader-stage::-webkit-scrollbar-thumb { background: transparent; border: 3px solid transparent; border-radius: 8px; background-clip: content-box; }
.md-reader-stage:hover::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--pdf-border-strong, var(--dsw-alias-border-l3)) 70%, transparent); background-clip: content-box; }
/* The stage scrolls; this frame does not. The pointer layer lives here so it
   always covers what is on screen, at any scroll offset. */
.md-reader-stage-host { position: relative; flex: 1 1 auto; min-height: 0; display: flex; overflow: hidden; }
.md-reader-stage-host > .md-reader-stage { flex: 1 1 auto; min-height: 0; }
.md-reader-stage[data-mode="continuous"] { flex-direction: column; align-items: flex-start; justify-content: flex-start; }
.md-reader-continuous { width: max-content; min-width: 100%; }
/* The single page rides on the shared annotation plane: the hand tool (or a
   held space) pans it, and a stage-sized capture layer takes the pointer while
   a mark tool is picked so a stroke may continue outside the page. */
/* The hand moves the page, so the stage must not also scroll under it: a
   transformed page would otherwise add scrollbars at the plane's edges. */
.md-reader-stage[data-grab="true"], .md-reader-stage[data-panned="true"] { overflow: hidden; }
.md-reader-stage[data-grab="true"] { cursor: grab; }
.md-reader-stage[data-grab="true"]:active { cursor: grabbing; }
.md-reader-stage[data-panning="true"] { cursor: grabbing; }
.md-canvas-capture { position: absolute; inset: 0; z-index: 20; touch-action: none; }
/* The stage-wide capture layer exists so a mark can start outside the page. While
   a mark is selected its corner handles live in the page layer below, so the
   capture layer must step aside or every handle drag turns into a box drag. */
.md-reader-stage-host:has(.md-shape-handles) .md-canvas-capture,
.md-side-body:has(.md-shape-handles) .md-canvas-capture { pointer-events: none; }
/* The stage-sized layer sits above the page, so it has to show the tool's own
   cursor or picking a pen would look like nothing happened. One mark gesture can
   be owned by three layers — this one, the page's ink layer (it takes the
   pointer capture, so the browser shows that layer's cursor) and the side
   preview's edit layer — so the cursor is declared once for all three and a
   press never swaps it for another. The hotspot is the point the ink lands on:
   the pen's tip and the eraser's front edge midpoint (user decision 2026-11-29);
   every other tool keeps the system crosshair, whose hotspot is its own centre.
   Both icons are plain on purpose, so they read on any page. */
.md-canvas-capture[data-tool="pen"], .md-annot[data-tool="pen"], .md-annot-edit[data-tool="pen"] { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M4.6 16.6 15.7 5.4 18.6 8.3 7.4 19.4Z' fill='%23fff' stroke='%23111827' stroke-width='1.2' stroke-linejoin='round'/%3E%3Cpath d='M3 21 5.1 17.2 6.8 18.9Z' fill='%23111827'/%3E%3C/svg%3E") 3 21, crosshair; }
.md-canvas-capture[data-tool="text"], .md-canvas-capture[data-tool="line"], .md-canvas-capture[data-tool="arrow"], .md-canvas-capture[data-tool="rect"], .md-canvas-capture[data-tool="diamond"], .md-canvas-capture[data-tool="ellipse"] { cursor: crosshair; }
/* The eraser is a slanted rubber held in the right hand: the hotspot sits on
   the rubber's near corner, not in the middle of a box. */
.md-canvas-capture[data-tool="erase"], .md-annot[data-tool="erase"], .md-annot-edit[data-tool="erase"] { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'%3E%3Cg transform='rotate(38 14 14)'%3E%3Crect x='9' y='4' width='10' height='20' rx='2' fill='%23fff' stroke='%23111827' stroke-width='1.4'/%3E%3Cpath d='M9 13h10v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2Z' fill='%23e2e8f0' stroke='%23111827' stroke-width='1.4'/%3E%3C/g%3E%3C/svg%3E") 4 19, cell; }
.md-canvas-capture[data-tool="select"] { cursor: default; }
/* Region copy: the stage/viewport capture layer shows a crosshair, and the
   floating frame tracks the clamped selection on the page while dragging. The
   same class works in the reader's stage-wide capture layer and the side
   preview's page-sized edit layer. */
.md-snip-capture { cursor: crosshair; }
.md-snip-selection { position: absolute; z-index: 2; box-sizing: border-box; border: 1px dashed var(--annot-ui-ink, var(--pdf-accent, var(--dsw-static-blue-600))); background: color-mix(in srgb, var(--annot-ui-ink, var(--pdf-accent, var(--dsw-static-blue-600))) 8%, transparent); border-radius: 2px; pointer-events: none; }
.md-snip-notice { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 45; padding: 6px 10px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 8px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); font-size: 12px; line-height: 1.45; pointer-events: none; }
.md-annot[data-extended="true"] .md-annot-ink { overflow: visible; }
.md-annot-static { pointer-events: none; }
.md-reader-single { position: relative; display: flex; justify-content: safe center; flex: 0 0 auto; width: max-content; margin: 0 auto; }
/* The neighbours sit on the plane above and below the page, so the page keeps
   the stage's own centring and does not shift when they mount. */
.md-reader-neighbour { position: absolute; left: 50%; transform: translateX(-50%); }
.md-reader-neighbour-before { bottom: calc(100% + 24px); }
.md-reader-neighbour-after { top: calc(100% + 24px); }
/* Blank paper at the plane's top and bottom edges in continuous mode. */
.md-reader-plane-pad { flex: 0 0 auto; width: 100%; }
/* The edge of the plane: where the hand and the pen stop. Each edge carries a
   small "+" square, so adding a page is a gesture on the paper itself. */
.md-plane-bounds { position: absolute; z-index: 30; pointer-events: none; border: 1px dashed color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); border-radius: 6px; }
.md-plane-add { position: absolute; width: 18px; height: 18px; min-width: 18px; padding: 0; display: inline-flex; align-items: center; justify-content: center; font: inherit; font-size: 13px; line-height: 1; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); border: 1px dashed color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); border-radius: 6px; box-shadow: var(--dsw-elevation-soft); cursor: pointer; pointer-events: auto; opacity: .8; }
.md-plane-add:hover { opacity: 1; color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.md-reader-note { padding: 6px 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
/* The "已生成 …pdf（共 N tokens）" line is reference noise and used to steal a
   row from the page. It now takes no layout height at all: the note floats as an
   overlay above the top of the stage and only fades in while the reader bar, the
   tool row, or the note itself is hovered. Reading area stays maximal. */
.md-reader-note-reveal { position: relative; height: 0; z-index: 3; }
.md-reader-note-reveal > .md-reader-note {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, transparent);
  border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  opacity: 0;
  transform: translateY(-4px);
  pointer-events: none;
  transition: opacity .18s ease, transform .18s ease;
}
.md-reader-bar:hover ~ .md-reader-note-reveal > .md-reader-note,
.md-reader-subbar:hover ~ .md-reader-note-reveal > .md-reader-note,
.md-reader-note-reveal:hover > .md-reader-note {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}
/* A note that carries a control (×, retry, cancel) is pinned into the flow
   instead: reaching it meant leaving the bar, which faded the floating line
   before the pointer arrived. Only those lines pay the row of reading height;
   a progress line with no control keeps the floating rule above. */
.md-reader-note-reveal[data-pinned="true"] { height: auto; }
.md-reader-note-reveal[data-pinned="true"] > .md-reader-note {
  position: static;
  opacity: 1;
  transform: none;
  pointer-events: auto;
}
.md-reader-lang-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-reader-lang { font: inherit; font-size: 12px; padding: 2px 4px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.md-reader-single-page { position: relative; display: inline-block; line-height: 0; }
.md-overlay-layer { position: absolute; inset: 0; z-index: 4; cursor: crosshair; }
.md-mask-page-image { display: block; }
/* The translated page as live text: clipped to the frames, never a bitmap, so
   it stays sharp at any zoom. The frame borders above it stay interactive. */
.md-overlay-text { position: absolute; inset: 0; pointer-events: none; z-index: 1; }
.md-overlay-text-defs { position: absolute; width: 0; height: 0; overflow: hidden; }
.md-overlay-text-body { position: absolute; inset: 0; }
.md-overlay-text-block { position: absolute; margin: 0; padding: 0; color: #111; white-space: normal; overflow-wrap: break-word; word-break: normal; text-indent: 0; }
.md-overlay-text-block > strong { font-weight: 650; }
.md-overlay-text-block > code { font-family: Consolas, "Courier New", monospace; font-size: .92em; }
.md-ov-math-display { display: block; text-align: center; margin: 0; }
.md-overlay-text-block .katex-display { margin: 0; text-align: center; }
.md-ov-math-source { font-family: Consolas, "Courier New", monospace; opacity: .82; }
.md-overlay-text-block .katex { font-size: 1em; }
.md-overlay-text-block[data-overflow="true"] { outline: 1px dashed color-mix(in srgb, #c0392b 55%, transparent); outline-offset: 1px; }
.md-annot { position: absolute; inset: 0; z-index: 6; pointer-events: none; touch-action: none; overflow: visible; }
.md-annot-readonly { overflow: visible; }
.md-marquee { position: absolute; z-index: 7; border: 1px dashed color-mix(in srgb, var(--annot-ui-ink) 70%, transparent); background: color-mix(in srgb, var(--annot-ui-ink) 7%, transparent); border-radius: 6px; pointer-events: none; }
.md-selection-outline { position: absolute; z-index: 7; border: 1.5px dashed color-mix(in srgb, var(--annot-ui-ink) 85%, transparent); border-radius: 6px; background: color-mix(in srgb, var(--annot-ui-ink) 6%, transparent); pointer-events: none; }
.md-plane-bounds[data-compact="true"] { border-color: transparent; }
.md-annot[data-tool="pen"], .md-annot[data-tool="erase"], .md-annot[data-tool="text"] { pointer-events: auto; }
.md-annot[data-tool="line"], .md-annot[data-tool="arrow"], .md-annot[data-tool="rect"], .md-annot[data-tool="diamond"], .md-annot[data-tool="ellipse"] { pointer-events: auto; cursor: crosshair; }
.md-annot[data-tool="select"] { pointer-events: auto; cursor: default; }
/* Question marks: a thin border on the page, the name only while hovered. The
   layer is inert unless the question (or select) tool is picked, so drawing
   behind a mark stays possible. */
.md-questions { position: absolute; inset: 0; z-index: 7; pointer-events: none; touch-action: none; }
/* The mark tool owns the page while it is picked: the layer itself must take
   the pointer, otherwise a drag-to-create can never start on empty paper. */
.md-questions[data-active="true"] { pointer-events: auto; cursor: crosshair; }
.md-question { position: absolute; box-sizing: border-box; border: 1.5px solid var(--annot-ui-ink); border-radius: 6px; pointer-events: none; box-shadow: 0 0 0 1px var(--annot-ui-halo); }
.md-questions[data-active="true"] .md-question { pointer-events: auto; cursor: move; }
.md-questions[data-reading="true"] .md-question { pointer-events: auto; touch-action: pan-y; cursor: default; }
.md-questions[data-readonly="true"] { pointer-events: none; }
.md-questions[data-readonly="true"] * { pointer-events: none !important; }
.md-questions[data-readonly="true"] .md-question-name,
.md-questions[data-readonly="true"] .md-question-handle { display: none; }
.md-question[data-flash="true"] { border-width: 2px; animation: md-question-flash 1.8s ease-out; }
@keyframes md-question-flash { 0% { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent); } 100% { background: transparent; } }
.md-question-name { position: absolute; left: -1px; bottom: 100%; transform: translateY(-3px); max-width: 240px; padding: 1px 6px; font-size: 11px; line-height: 1.45; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; box-shadow: var(--dsw-elevation-soft); opacity: 0; transition: opacity .12s ease; pointer-events: auto; }
.md-question:hover .md-question-name, .md-question[data-flash="true"] .md-question-name, .md-question:focus-within .md-question-name { opacity: 1; }
.md-question-handle { position: absolute; width: 9px; height: 9px; background: var(--annot-ui-bg); border: 1px solid var(--annot-ui-ink); border-radius: 6px; opacity: 0; pointer-events: auto; z-index: 2; }
.md-questions[data-active="true"] .md-question:hover .md-question-handle, .md-questions[data-active="true"] .md-question[data-flash="true"] .md-question-handle { opacity: 1; }
.md-question-nw { left: -5px; top: -5px; cursor: nwse-resize; }
.md-question-ne { right: -5px; top: -5px; cursor: nesw-resize; }
.md-question-sw { left: -5px; bottom: -5px; cursor: nesw-resize; }
.md-question-se { right: -5px; bottom: -5px; cursor: nwse-resize; }
.md-question-draft { border-style: dashed; background: color-mix(in srgb, var(--annot-ui-ink) 8%, transparent); pointer-events: none; }
/* The rename field paints its own surface. The adapter's wrapper is only
   opaque while the host primitives bundle is in use, so the field must not
   depend on it: this wrapper supplies the background in both UI modes, and the
   adapter's own box is flattened inside it so exactly one surface shows. */
.md-question-input { position: absolute; top: -2px; left: -1px; min-width: 130px; z-index: 3; pointer-events: auto; padding: 2px 7px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; }
.md-question-input:focus-within { border-color: var(--dsw-alias-brand-primary); }
.md-question-input .md-kit-input { display: block; height: auto; padding: 0; background: transparent; border: 0; border-radius: 0; }
.md-question-input input { box-sizing: border-box; width: 100%; min-width: 130px; padding: 0; background: transparent; color: var(--dsw-alias-label-primary); border: 0; outline: none; font: inherit; font-size: 12px; line-height: 18px; }
.md-questions[data-active="true"] .md-question-name { cursor: text; }
.md-question-jump { min-width: 240px; max-width: min(420px, 56vw); }
.md-question-jump .md-btn { min-width: 240px; max-width: min(420px, 56vw); justify-content: flex-start; text-align: left; overflow: hidden; text-overflow: ellipsis; }
.md-annot-text.md-annot-selected { outline: none; border-radius: 0; border-color: var(--annot-ui-ink); box-shadow: 0 0 0 1px var(--annot-ui-halo); }
.md-annot-text.md-annot-selected { cursor: move; }
/* The vertical tool rail: collected PDF tools, revealed only while the pointer
   is on the page edge, with a short fade/slide so it does not pop. */
.md-rail-wrap { position: absolute; top: var(--pdf-reader-rail-top, 0px); bottom: 0; z-index: 40; width: 44px; display: flex; align-items: center; justify-content: center; pointer-events: auto; }
.md-rail-tab { position: absolute; top: 50%; transform: translateY(-50%); width: 16px; height: auto; display: flex; align-items: center; justify-content: center; padding: 0; border: 0; background: transparent; box-shadow: none; font-size: 16px; line-height: 1; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); opacity: .6; z-index: 39; pointer-events: none; transition: opacity .18s ease; }
.md-rail-tab[data-side="right"] { right: 20px; }
.md-rail-tab[data-side="left"] { left: 0; }
/* The rail sits 20px in from the edge on the right: that strip is the
   scrollbar's lane, and a rail flush with the edge swallowed its pointer events
   (the bar showed but could not be dragged). */
.md-rail-wrap[data-side="right"] { right: 20px; }
.md-rail-wrap[data-side="left"] { left: 0; }
/* A lit HTML / add-on / blank stage replaces the PDF document; the PDF-only
   annotation rail and its edge chevron must not float over that page. */
.md-reader[data-html-stage="true"] .md-rail-wrap,
.md-reader[data-html-stage="true"] .md-rail-tab,
.md-reader[data-addon-stage="true"] .md-rail-wrap,
.md-reader[data-addon-stage="true"] .md-rail-tab,
.md-reader[data-blank-stage="true"] .md-rail-wrap,
.md-reader[data-blank-stage="true"] .md-rail-tab { display: none !important; }
/* flex: none: without it the 44px frame is squeezed into the wrap's old 30px
   column, so the 34px buttons hung out of the frame and the icons sat right of
   its centre. The frame is exactly as wide as its wrap now. */
.md-rail { flex: none; display: flex; flex-direction: column; gap: 4px; padding: 6px 4px; max-height: calc(100% - 24px); overflow-y: auto; scrollbar-width: none; background: color-mix(in srgb, var(--dsw-alias-bg-base) 92%, transparent); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 10px; box-shadow: var(--dsw-elevation-prominent); opacity: 0; transform: translateX(10px); transition: opacity .18s ease, transform .18s ease; pointer-events: none; }
.md-rail-wrap[data-side="left"] .md-rail { transform: translateX(-10px); }
.md-rail-wrap:hover .md-rail, .md-rail:hover, .md-rail:focus-within, .md-rail[data-open="true"] { opacity: 1; transform: none; pointer-events: auto; }
.md-rail-btn { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 10px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.md-rail-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.md-rail-btn { width: 34px; height: 34px; border-radius: 10px; transition: background .15s ease, color .15s ease, box-shadow .15s ease; }
.md-rail-btn[aria-pressed="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent); }
.md-rail-btn:hover { box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l3); }
.md-rail-btn:disabled { opacity: .35; cursor: default; }
.md-rail-sep { height: 1px; margin: 3px 4px; background: var(--dsw-alias-border-l2); }
.md-selection-panel { position: absolute; z-index: 30; width: min(280px, 86vw); max-height: calc(100vh - 80px); overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; box-shadow: var(--dsw-elevation-prominent); }
.md-color-inline { flex-basis: 100%; width: 100%; }
.md-selection-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 550; color: var(--dsw-alias-label-primary); cursor: grab; user-select: none; touch-action: none; }
.md-selection-head:active { cursor: grabbing; }
.md-selection-close { cursor: pointer; }
.md-selection-delete { align-self: flex-start; color: var(--dsw-alias-state-error-primary); }
.md-selection-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.md-reader[data-rail="right"] .md-reader-stage { padding-right: 58px; }
.md-reader[data-rail="left"] .md-reader-stage { padding-left: 58px; }
.md-rail-panel { position: absolute; top: 50%; transform: translateY(-50%); width: 260px; max-height: calc(100vh - 110px); overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 96%, transparent); backdrop-filter: blur(10px); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; box-shadow: var(--dsw-elevation-prominent); z-index: 42; pointer-events: auto; }
.md-rail-panel[data-side="right"] { right: 46px; }
.md-rail-panel[data-side="left"] { left: 46px; }
.md-rail-panel-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); padding-bottom: 8px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-rail-panel-hint { margin: 0; font-size: 12px; line-height: 1.7; color: var(--dsw-alias-label-secondary); }
/* The right-side preview gets the same edge rail, but only its core tools. */
.md-side-rail-wrap { top: var(--pdf-side-rail-top, 44px); bottom: 0; }
.md-side-rail-tab { top: calc(50% + 22px); }
.md-shape-handles { position: absolute; inset: 0; pointer-events: none; }
.md-shape-handle { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; background: var(--annot-ui-bg); border: 1.5px solid var(--annot-ui-ink); border-radius: 6px; pointer-events: auto; cursor: nwse-resize; }
.md-shape-rotate { position: absolute; width: 18px; height: 18px; margin: -9px 0 0 -9px; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--annot-ui-bg) 92%, transparent); border: 1.5px solid var(--annot-ui-ink); border-radius: 50%; color: var(--annot-ui-ink); pointer-events: auto; cursor: grab; }
.md-shape-rotate .md-icon { width: 12px; height: 12px; }
/* A press on a text box draws the next one, so moving keeps its own grip above
   the box (the mask boxes use the same idea). */
.md-note-grip { position: absolute; transform: translate(-50%, calc(-100% - 4px)); display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 6px; background: color-mix(in srgb, var(--annot-ui-bg) 92%, transparent); border: 1px solid var(--annot-ui-ink); color: var(--annot-ui-ink); cursor: move; pointer-events: auto; }
.md-note-grip .md-icon { width: 12px; height: 12px; }
/* The pen and eraser cursors are declared once, with the capture layer, so the
   layer that ends up holding the pointer shows the same one. */
.md-annot[data-tool="text"] { cursor: crosshair; }
.md-annot-ink { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
/* A text note is transparent: it sits straight on the page, and a faint outline
   appears only on hover, when it can be double-clicked for editing. */
.md-annot-text { position: absolute; box-sizing: border-box; font-size: 13px; line-height: 1.35; white-space: pre-wrap; overflow-wrap: anywhere; overflow: hidden; pointer-events: none; padding: 2px 4px; border: 1px solid transparent; border-radius: 0; user-select: text; -webkit-user-select: text; }
/* With no tool picked, a note is clickable so a double-click can edit it. */
.md-annot[data-tool=""] .md-annot-text { pointer-events: auto; cursor: text; user-select: text; -webkit-user-select: text; }
.md-annot[data-tool=""] .md-annot-text:hover { border-color: color-mix(in srgb, var(--annot-ui-ink) 55%, transparent); }
/* The in-place editor is transparent too: only the text and the caret show.
   The style row never takes focus, so changing a font cannot blur-save. */
.md-note-editor { position: absolute; z-index: 8; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; min-width: 0; min-height: 0; padding: 1px; border: 1px dashed color-mix(in srgb, var(--annot-ui-ink) 42%, transparent); border-radius: 0; pointer-events: auto; }
/* Text parameters now live in the toolbar: a nested menu, not a box on the page. */
.md-note-style-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.md-note-style-label { min-width: 34px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.md-note-style-btn { min-width: 20px; height: 20px; padding: 0 4px; font: inherit; font-size: 11px; line-height: 1; color: var(--dsw-alias-label-secondary); background: transparent; border: 1px solid transparent; border-radius: 6px; cursor: pointer; text-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-bg-base) 90%, transparent); }
.md-note-style-btn:hover { background: color-mix(in srgb, var(--dsw-alias-bg-base) 70%, transparent); }
.md-note-style-btn[data-on="true"] { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); }
.md-note-size-range { width: 74px; height: 16px; margin: 0; padding: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.md-note-size-value { min-width: 30px; font-size: 11px; line-height: 1; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-bg-base) 90%, transparent); }
.md-note-style-bold { font-weight: 700; }
.md-note-style-italic { font-style: italic; }
.md-pressure { display: flex; flex-direction: column; gap: 8px; }
.md-pressure-pad { width: 100%; height: 160px; box-sizing: border-box; touch-action: none; cursor: crosshair; background: var(--dsw-alias-bg-base); border: 1px dashed var(--dsw-alias-border-l3); border-radius: 10px; }
.md-pressure-pad[data-drawing="true"] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent); }
.md-pressure-read { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.md-note-color { width: 14px; height: 14px; padding: 0; border: 1px solid var(--dsw-alias-border-l3); border-radius: 50%; cursor: pointer; }
.md-note-color[data-on="true"] { box-shadow: 0 0 0 2px var(--dsw-alias-bg-base), 0 0 0 3px var(--dsw-alias-brand-primary); }
.md-color-custom-add { display: inline-grid; place-items: center; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); border-style: dashed; font-size: 11px; line-height: 1; }
.md-note-input { box-sizing: border-box; width: 100%; height: 100%; min-height: 0; max-height: none; overflow: auto; line-height: 1.35; padding: 2px; border-radius: 0; border: none; background: transparent; box-shadow: none; outline: none; caret-color: currentColor; resize: none; }
.md-note-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.85; }
.md-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 3px 6px; }
/* A picked tool must look picked: these are icon-only buttons outside the
   mode group, and without this the text tool read as a dead click. */
.md-reader-subbar .md-icon-btn[aria-pressed="true"], .md-side-bar .md-icon-btn[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.md-icon { display: block; }
.md-reader-note-overlay { color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary)); }
/* Frames sit on the PDF page, which stays white in every theme, so they use a
   page-local colour instead of the chrome tokens (light-tuned tokens vanish on
   white in dark mode). The white ring keeps them visible over dark scans. */
.md-mask { position: absolute; box-sizing: border-box; overflow: visible; border: 1.5px dashed var(--annot-ui-ink); box-shadow: 0 0 0 1px var(--annot-ui-halo); }
/* The image is clipped by the inner wrapper, so the handles on the border are
   not cut off. */
.md-mask-clip { position: absolute; inset: 0; overflow: hidden; }
.md-mask img { position: absolute; max-width: none; user-select: none; pointer-events: none; }
.md-mask-boxes { position: absolute; inset: 0; pointer-events: auto; }
.md-mask-boxes .md-mask { pointer-events: none; }
.md-mask-boxes .md-mask-active { border-style: solid; }
.md-mask-handle { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 6px; background: var(--annot-ui-bg); border: 1px solid var(--annot-ui-ink); box-shadow: var(--dsw-elevation-soft); pointer-events: none; opacity: 0; transition: opacity .12s ease; }
.md-mask[data-hover='true'] .md-mask-handle, .md-mask-active .md-mask-handle, .md-annot-edit .md-mask-handle { opacity: 1; pointer-events: auto; }
.md-mask-handle-nw { left: 0; top: 0; cursor: nwse-resize; }
.md-mask-handle-n { left: 50%; top: 0; cursor: ns-resize; }
.md-mask-handle-ne { left: 100%; top: 0; cursor: nesw-resize; }
.md-mask-handle-e { left: 100%; top: 50%; cursor: ew-resize; }
.md-mask-handle-se { left: 100%; top: 100%; cursor: nwse-resize; }
.md-mask-handle-s { left: 50%; top: 100%; cursor: ns-resize; }
.md-mask-handle-sw { left: 0; top: 100%; cursor: nesw-resize; }
.md-mask-handle-w { left: 0; top: 50%; cursor: ew-resize; }
/* A drag on the box body draws the next box, so moving keeps its own grip: it
   appears on hover and is the only target that starts a move besides Alt+drag.
   Like the handles it must not take pointers while hidden, or it would swallow
   the drag that should draw a frame on top of this one. */
.md-mask-grip { position: absolute; left: 50%; top: 6px; transform: translateX(-50%); display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 6px; background: color-mix(in srgb, var(--annot-ui-bg) 92%, transparent); border: 1px solid var(--annot-ui-ink); color: var(--annot-ui-ink); cursor: move; pointer-events: none; opacity: 0; transition: opacity .12s ease; }
.md-mask[data-hover='true'] .md-mask-grip, .md-mask-active .md-mask-grip, .md-annot-edit .md-mask-grip { opacity: 1; pointer-events: auto; }
.md-mask-grip .md-icon { width: 12px; height: 12px; }
.md-mask-draft { border-style: solid; background: color-mix(in srgb, var(--annot-ui-ink) 16%, transparent); }
@keyframes md-desk-spin { to { transform: rotate(360deg); } }
.md-reader-page-wrap { position: relative; display: inline-block; max-width: 100%; }
.md-pdf-text-select { position: absolute; inset: 0; z-index: 35; pointer-events: none; }
.md-pdf-text-layer { position: absolute; inset: 0; overflow: clip; pointer-events: auto; user-select: text; -webkit-user-select: text; text-align: initial; line-height: 1; text-size-adjust: none; -webkit-text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; }
.md-pdf-text-layer :is(span, br) { position: absolute; color: transparent; white-space: pre; cursor: text; transform-origin: 0% 0%; }
.md-pdf-text-layer > :not(.markedContent), .md-pdf-text-layer .markedContent span:not(.markedContent) { --font-height: 0; font-size: calc(var(--total-scale-factor) * var(--font-height)); transform: scaleX(var(--scale-x, 1)) rotate(var(--rotate, 0deg)); }
.md-pdf-text-layer .markedContent { display: contents; }
.md-pdf-text-layer .endOfContent { display: block; position: absolute; inset: 100% 0 0; z-index: 0; cursor: default; user-select: none; }
.md-pdf-text-layer ::selection { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 36%, transparent); color: transparent; }
.md-pdf-text-fallback { position: absolute; top: 12px; right: 12px; z-index: 36; box-sizing: border-box; width: min(360px, calc(100% - 24px)); max-height: 60%; overflow: auto; padding: 12px; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); border-radius: 10px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); font-size: 13px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; pointer-events: auto; user-select: text; -webkit-user-select: text; }
.md-pdf-text-fallback-head { margin-bottom: 8px; font-size: 12px; line-height: 1.55; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-pdf-text-fallback-body { user-select: text; -webkit-user-select: text; }
.md-pdf-text-fallback ::selection { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 36%, transparent); }
.md-blocklayer { position: absolute; inset: 0; pointer-events: none; z-index: 3; }
.md-blockbox { position: absolute; box-sizing: border-box; border: 1px dashed color-mix(in srgb, var(--dsw-alias-state-error-primary) 85%, transparent); background: transparent; }
.md-blockbox[data-kind="heading"] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 95%, transparent); background: transparent; }
.md-blockbox[data-kind="formula"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 95%, transparent); background: transparent; }
.md-reader-continuous { display: flex; flex-direction: column; align-items: safe center; gap: 18px; width: 100%; }
.md-reader-slot { display: flex; flex-direction: column; align-items: safe center; min-height: 240px; position: relative; contain: layout style; }
.md-reader-ghost { justify-content: center; opacity: .55; }
.md-reader-page-no { padding-bottom: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
/* Expanded, the tools fill the top of the reader instead of floating in a corner:
   a full-width band of labelled sections. Nothing covers the page or the right
   rail, no control ends up alone on a row, and collapsed it disappears entirely
   so the bar is the whole chrome. */
.md-reader-subbar { flex: none; box-sizing: border-box; width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 8px 12px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); animation: md-tools-in .12s ease; }
@keyframes md-tools-in { from { opacity: 0; } to { opacity: 1; } }
/* A section is a soft block, not a bordered column: the caption sits inline
   before the controls and the faint wash alone says where the group ends.
   The JSX order (reading → translation → questions → display → marking → chat)
   is the order the band wraps in; no order, nth-child or :has decides it. */
.md-reader-section { display: flex; align-items: center; box-sizing: border-box; min-height: 40px; flex: 0 0 auto; gap: 6px; padding: 4px 6px; border-radius: 8px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 3%, transparent); }
.md-reader-section::before { content: attr(data-label); flex: 0 0 auto; margin-right: 4px; font-size: 11px; line-height: 1.4; white-space: nowrap; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
/* One control height in the band, pickers included. The later reader-lang and
   question-jump rules carry their own padding, so this has to outrank them rather
   than sit next to them. */
.md-reader-subbar .md-reader-section select,
.md-reader-subbar .md-reader-section .md-reader-lang,
.md-reader-subbar .md-reader-section .md-question-jump { box-sizing: border-box; min-height: 32px; height: 32px; padding-top: 0; padding-bottom: 0; line-height: 1.2; }
.md-reader-section .md-question-jump { min-width: 150px; max-width: 200px; }
.md-reader-section .md-reader-lang { padding-left: 6px; padding-right: 6px; }
/* The section caption already says 新建; the inline lead-in would only repeat it
   and cost the row enough width to wrap. */
.md-reader-subbar .md-reader-newlabel { display: none; }
.md-reader-subbar > .md-reader-sep { display: none; }
.md-reader-subbar .md-btn { box-sizing: border-box; height: 32px; min-height: 32px; padding: 2px 10px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 12px; }
.md-reader-subbar .md-btn { white-space: nowrap; flex: 0 0 auto; }
.md-reader-subbar .md-btn:hover:not(:disabled),
.md-reader-subbar .md-btn:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-reader-modes { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; padding: 0; border: 0; border-radius: 6px; background: transparent; }
.md-reader-modes .md-btn { box-sizing: border-box; border: 1px solid transparent; background: transparent; height: 32px; min-height: 32px; padding: 0 12px; border-radius: 6px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); box-shadow: none; }
.md-reader-modes .md-btn:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-reader-modes .md-btn:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-reader-modes .md-btn[aria-pressed="true"] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
.md-reader-drawbar { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; padding: 0; border: 0; border-radius: 6px; background: transparent; }
.md-reader-drawbar .md-icon-btn { box-sizing: border-box; width: 32px; height: 32px; min-height: 32px; padding: 0; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-reader-drawbar .md-icon-btn:hover:not(:disabled),
.md-reader-drawbar .md-icon-btn:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-reader .md-reader-subbar .md-icon-btn[aria-pressed="true"] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-reader-subbar .md-reader-lang, .md-reader-subbar .md-reader-export, .md-reader-subbar .md-question-jump { box-sizing: border-box; height: 32px; min-height: 32px; padding: 2px 8px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 12px; }
.md-reader-subbar .md-reader-export { min-width: 88px; }
.md-reader-subbar .md-question-jump { min-width: 200px; max-width: min(360px, 56vw); overflow: hidden; text-overflow: ellipsis; }
.md-reader-subbar .md-reader-hint { font-size: 12px; line-height: 1.5; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); flex: 0 1 auto; }
/* KitButton sends text buttons through the host primitives, whose small button
   is 28px with an inset hairline; these rules put them on the same 32px,
   frameless footing as the native icon buttons. The md-subbar-btn class is kept
   by the adapter (unlike the md-btn-* classes), so one rule covers both paths.
   2026-12-14: the 笔记 block's three entries are the same KitButtons, but the
   adapter drops every md-btn-* name and keeps only their own md-note-*-open
   class — so they fell back to the host's 28px outlined small button and drew a
   box inside a row of frameless ones. They are listed here, so the row keeps
   one look; a button outside this row keeps its own. */
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn,
.md-reader .md-reader-subbar .md-reader-section .md-note-task-open,
.md-reader .md-reader-subbar .md-reader-section .md-note-view-open,
.md-reader .md-reader-subbar .md-reader-section .md-note-review-open { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; height: 32px; min-height: 32px; padding: 2px 10px; border: 1px solid transparent; border-radius: 6px; background: transparent; box-shadow: none; font-family: inherit; font-size: 12px; line-height: 1.2; color: var(--pdf-text, var(--dsw-alias-label-primary)); white-space: nowrap; }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn.md-reader-lang,
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn.md-reader-export,
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn.md-question-jump { border-color: var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn.md-question-jump { justify-content: flex-start; text-align: left; }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn:hover:not(:disabled):not([aria-pressed="true"]),
.md-reader .md-reader-subbar .md-reader-section .md-note-task-open:hover:not(:disabled):not([aria-pressed="true"]),
.md-reader .md-reader-subbar .md-reader-section .md-note-view-open:hover:not(:disabled):not([aria-pressed="true"]),
.md-reader .md-reader-subbar .md-reader-section .md-note-review-open:hover:not(:disabled):not([aria-pressed="true"]) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); box-shadow: none; }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn:focus-visible,
.md-reader .md-reader-subbar .md-reader-section .md-note-task-open:focus-visible,
.md-reader .md-reader-subbar .md-reader-section .md-note-view-open:focus-visible,
.md-reader .md-reader-subbar .md-reader-section .md-note-review-open:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 4px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn[aria-pressed="true"],
.md-reader .md-reader-subbar .md-reader-section .md-note-task-open[aria-pressed="true"],
.md-reader .md-reader-subbar .md-reader-section .md-note-view-open[aria-pressed="true"],
.md-reader .md-reader-subbar .md-reader-section .md-note-review-open[aria-pressed="true"] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn:disabled,
.md-reader .md-reader-subbar .md-reader-section .md-note-task-open:disabled,
.md-reader .md-reader-subbar .md-reader-section .md-note-view-open:disabled,
.md-reader .md-reader-subbar .md-reader-section .md-note-review-open:disabled { opacity: .55; cursor: default; }

/* Split panel: WPS-like page grid on the left, ranges and output on the right. */
.md-split-backdrop { position: fixed; inset: 0; z-index: 90; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(15, 23, 42, 0.45); }
.md-split-panel { width: min(1180px, 96vw); height: min(840px, 92vh); display: flex; flex-direction: column; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-radius: 10px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); overflow: hidden; }
.md-split-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--dsw-alias-border-l3); }
.md-split-body { flex: 1; min-height: 0; padding: 14px 16px; overflow: hidden; }
.md-split-side { overflow: auto; }
.md-split { height: 100%; min-height: 0; max-height: none; }
@media (max-width: 860px) { .md-split { grid-template-columns: 1fr; } .md-split-side { order: -1; } }
.md-split { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 14px; min-height: 320px; max-height: 70vh; }
.md-split-pages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: start; gap: 20px 16px; overflow: auto; padding: 8px 14px 20px; }
@media (max-width: 1100px) { .md-split-pages { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 820px) { .md-split-pages { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.md-split-item { position: relative; display: flex; flex-direction: column; min-width: 0; }
.md-split-page { position: relative; width: 100%; border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; overflow: hidden; background: #fff; box-shadow: var(--dsw-elevation-soft); }
.md-split-page canvas { display: block; width: 100%; height: auto; }
/* Host-rendered thumbnails: the frame reserves the page shape and the image
   fills it, so rows never change height while scrolling. */
.md-split-page-host { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); box-shadow: none; }
.md-split-thumb { display: block; width: 100%; height: 100%; object-fit: contain; background: #fff; }
.md-split-thumb-wait { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-split-num { position: absolute; left: 5px; bottom: 5px; font-size: 12px; color: #444; background: rgba(255, 255, 255, 0.9); border-radius: 6px; padding: 0 5px; }
.md-split-num-on { color: #fff; background: #dc2626; }
.md-split-cut { position: absolute; top: 0; bottom: 0; right: -9px; width: 18px; display: flex; flex-direction: column; align-items: center; padding: 0; border: 0; background: transparent; color: #64748b; cursor: pointer; z-index: 2; }
.md-split-cut-line { flex: 1; width: 0; border-left: 2px dashed #c3c9d4; }
.md-split-cut-btn { position: absolute; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; border: 1px dashed #9aa3b2; background: var(--dsw-alias-bg-base); font-size: 12px; line-height: 1; }
.md-split-cut:hover { color: #2563eb; }
.md-split-cut:hover .md-split-cut-line { border-left-color: #2563eb; }
.md-split-cut:hover .md-split-cut-btn { border-color: #2563eb; border-style: solid; }
.md-split-cut:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.md-split-cut-on { color: #dc2626; }
.md-split-cut-on .md-split-cut-line { border-left-style: solid; border-left-color: #dc2626; }
.md-split-cut-on .md-split-cut-btn { border: 1px solid #dc2626; border-style: solid; background: #dc2626; color: #fff; }
.md-split-side { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
/* The range line doubles as the page jump: its numbers are buttons, and the page
   a jump landed on is outlined for a moment. Paper stays white in dark mode. */
.md-split-range { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; }
.md-split-range-dash { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-split-jump { font: inherit; font-size: 12px; line-height: 1.6; padding: 0 4px; border: 0; border-radius: 6px; background: transparent; color: var(--pdf-accent, var(--dsw-static-blue-600)); cursor: pointer; text-decoration: underline dotted; text-underline-offset: 2px; }
.md-split-jump:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); text-decoration: none; }
.md-split-jump:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 1px; }
.md-split-item.md-split-flash .md-split-page { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; }
.md-split-preview { margin: 0; padding-left: 16px; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.md-split-preview-more { list-style: none; margin-left: -16px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
/* The split plan's controls: mode switch, typed ranges, the conflict question
   and the job progress. They sit in the side column above "开始拆分". */
.md-split-modes { justify-content: flex-start; gap: 6px; }
.md-split-modes .md-btn[aria-pressed='true'] { background: var(--pdf-accent, var(--dsw-static-blue-600)); border-color: var(--pdf-accent, var(--dsw-static-blue-600)); color: var(--dsw-alias-bg-base); }
.md-split-range-input { display: flex; flex-direction: column; gap: 4px; }
.md-split-range-input input, .md-split-range-input .md-kit-input { width: 100%; box-sizing: border-box; }
.md-split-step { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.md-split-step-input { width: 72px; box-sizing: border-box; }
.md-split-step .md-kit-input { width: 72px; box-sizing: border-box; }
.md-split-conflict { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 8px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-split-conflict-list { margin: 0; padding-left: 16px; font-size: 11px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); overflow-wrap: anywhere; }
.md-split-progress { display: flex; flex-direction: column; gap: 4px; }
.md-split-progress .md-btn { align-self: flex-start; }
/* Dropping files on the shelf runs the same import as the picker; the page
   outlines itself and says so while a file drag is over it. */
.md-inner[data-drop='true'] { outline: 2px dashed var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: -8px; background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 4%, transparent); }
.md-drop-hint { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); z-index: 40; padding: 6px 14px; border-radius: 999px; background: var(--pdf-accent, var(--dsw-static-blue-600)); color: var(--dsw-alias-bg-base); font-size: 12px; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); pointer-events: none; display: none; }
.md-inner[data-drop='true'] .md-drop-hint { display: block; }
/* Trash rows: the name and "was: path" on the left, the restore button right. */
.md-trash-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.md-trash-list .md-btn { margin-left: auto; }
.md-trash-name { font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
/* The double-click page: a second scrim above the split panel, one page big
   enough to read a scanned chapter number. */
.md-split-lightbox { z-index: 95; }
.md-split-lightbox-panel { display: flex; flex-direction: column; width: min(1100px, 94vw); height: min(92vh, 960px); background: var(--pdf-bg, var(--dsw-alias-bg-base)); color: var(--pdf-text, var(--dsw-alias-label-primary)); border-radius: 10px; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); overflow: hidden; }
.md-split-lightbox-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-split-lightbox-head .md-env-title { margin: 0; }
.md-split-lightbox-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 12px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-split-lightbox-image { display: block; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; border-radius: 6px; }
.md-split-lightbox-canvas { display: block; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; border-radius: 6px; }
@media (max-width: 860px) { .md-split-lightbox-panel { width: 96vw; height: 90vh; } }
.md-wizard-backdrop { position: fixed; inset: 0; z-index: 92; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(15, 23, 42, 0.45); }
.md-wizard-panel { width: min(860px, 94vw); max-height: min(840px, 92vh); display: flex; flex-direction: column; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-radius: 10px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); overflow: hidden; }
.md-wizard-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px; border-bottom: 1px solid var(--dsw-alias-border-l3); }
.md-wizard-body { flex: 1; min-height: 0; overflow: auto; padding: 14px 18px; }
.md-wizard { display: flex; flex-direction: column; gap: 12px; }
.md-wizard-step { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; }
.md-wizard-step-title { font-size: 13px; font-weight: 600; }
.md-wizard-drop { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px dashed #c3c9d4; border-radius: 10px; background: rgba(148, 163, 184, 0.06); }
.md-wizard-drop-filled { border-style: solid; border-color: #34d399; background: rgba(52, 211, 153, 0.08); }
.md-wizard-file { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.md-wizard-books { display: flex; flex-direction: column; gap: 6px; max-height: 34vh; overflow: auto; }
.md-wizard-books .md-settings-row { align-items: center; }
.md-wizard-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--dsw-alias-border-l3); }
.md-reader-export { min-width: 92px; font-size: 12px; }
.md-reader-modes .md-btn[aria-pressed="true"] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
/* The block-box button stays pressed while its own boxes are on the page; the
   next press is the cancel. */
.md-btn[aria-pressed="true"].md-blocks-toggle { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); }
.md-reader .md-reader-subbar .md-btn[aria-pressed="true"].md-blocks-toggle { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
.md-reader .md-reader-bar .md-btn:focus-visible, .md-reader .md-reader-subbar .md-btn:focus-visible, .md-reader .md-reader-page:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 4px; }
.md-reader-newlabel { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-reader-canvas { display: block; flex: none; background: var(--dsw-alias-bg-base); border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-reader-state { margin: 48px auto; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.md-session-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
.md-session-time { flex: none; margin-left: auto; padding-left: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-alert-inline { margin-top: 2px; }
.md-state { padding: 40px 4px; color: var(--dsw-alias-label-secondary); }
.md-state-error { color: var(--dsw-alias-state-error-primary); }
.md-state-detail { margin: 8px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.md-state-actions { margin-top: 14px; }
.md-empty { display: flex; flex-direction: column; gap: 8px; padding: 40px 4px; color: var(--dsw-alias-label-secondary); }
.md-empty-title { font-size: 15px; color: var(--dsw-alias-label-primary); }
.md-diag { display: flex; flex-direction: column; gap: 4px; margin-top: 28px; padding-top: 14px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.md-diag-line { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); word-break: break-word; }
/* The right column's chapter preview: the reader's stage, in a narrow pane. */
.md-side { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; background: var(--dsw-alias-bg-base); }
.md-side-bar { position: relative; z-index: 41; flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 4px 8px; border-bottom: 1px solid var(--dsw-alias-border-l3); }
.md-side-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-height: 40px; }
.md-side-row-top { position: relative; }
/* One 32px control height for every button in the bar: no per-button frame, a
   wash only on hover/focus, the accent only while pressed or expanded. */
.md-side .md-side-bar button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; height: 32px; min-height: 32px; padding: 2px 8px; border: 1px solid transparent; border-radius: 6px; background: transparent; box-shadow: none; font-family: inherit; font-size: 12px; line-height: 1.2; color: var(--pdf-text, var(--dsw-alias-label-primary)); white-space: nowrap; cursor: pointer; }
.md-side .md-side-bar button:hover:not(:disabled):not([aria-pressed='true']):not([aria-expanded='true']) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); box-shadow: none; }
.md-side .md-side-bar button:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-side .md-side-bar button[aria-pressed='true'], .md-side .md-side-bar button[aria-expanded='true'] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-accent, var(--dsw-static-blue-600)); box-shadow: none; }
.md-side .md-side-bar button:disabled { opacity: .55; cursor: default; }
.md-side .md-side-bar .md-icon-btn { width: 32px; min-width: 32px; padding: 0; }
/* Pager: transparent, only the page box keeps its hairline. */
.md-side .md-side-bar .md-side-pager { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; border-radius: 6px; background: transparent; }
.md-side .md-side-bar .md-side-pager .md-side-count { min-width: 56px; border-color: var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-side .md-side-bar .md-side-pager .md-kit-input { display: inline-flex; align-items: center; flex: 0 0 auto; width: 56px; height: 32px; padding: 0 4px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); box-shadow: none; }
.md-side .md-side-bar .md-side-pager .md-kit-input input { width: 100%; font-size: 12px; line-height: 1.2; text-align: center; }
/* The page number doubles as the "go to page" input: a button that turns into
   a box on click, so the jump never depends on window.prompt. */
.md-side-goto { width: 56px; padding: 0; font: inherit; font-size: 12px; text-align: center; color: var(--pdf-text, var(--dsw-alias-label-primary)); background: transparent; border: 0; border-radius: 6px; outline: none; }
.md-side-more { position: relative; z-index: 41; line-height: 1; } /* Above the rail strip (z-index 40): a wrapped toolbar can put this button inside it. */
/* The two always-visible selectors keep their 1px hairline and surface. */
.md-side .md-side-bar .md-question-jump { min-width: 100px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
.md-side .md-side-bar button.md-question-jump,
.md-side .md-side-bar button.md-side-translate { border-color: var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
/* A group box: a faint wash around a title button with a caret; its controls
   unfold in a floating popover under the box, one box at a time. */
.md-side .md-side-bar .md-side-groupbox { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; padding: 2px; border-radius: 8px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 3%, transparent); }
.md-side .md-side-bar .md-side-group-btn { padding: 0 4px; }
.md-side .md-side-bar .md-side-group-btn::after { content: '▾'; margin-left: 4px; font-size: 9px; line-height: 1; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); transition: transform .12s ease; }
.md-side .md-side-bar .md-side-group-btn[aria-expanded='true']::after { transform: rotate(180deg); }
/* opens under the pressed box; side.js supplies the inline left/max-width */
.md-side .md-side-bar .md-side-popover { position: absolute; top: calc(100% + 4px); left: 0; right: auto; z-index: 44; display: flex; align-items: center; flex-wrap: wrap; gap: 4px; width: auto; max-width: 100%; padding: 4px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 8px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }
.md-side .md-side-bar .md-side-zoom { min-width: 36px; font-size: 12px; line-height: 1.4; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.md-side-gap { flex: 1 1 auto; }
.md-side-count { font-variant-numeric: tabular-nums; }
/* The marking row keeps the soft block and caption of the old groups. */
.md-side .md-side-bar .md-side-section { display: flex; align-items: center; flex-wrap: wrap; box-sizing: border-box; flex: 0 0 auto; min-width: 0; max-width: 100%; gap: 4px; min-height: 40px; padding: 4px; border-radius: 8px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 3%, transparent); }
.md-side .md-side-bar .md-side-section::before { content: attr(data-label); flex: 0 0 auto; margin-right: 4px; font-size: 11px; line-height: 1.4; white-space: nowrap; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
/* With the toolbar hidden, the handle fades in on hover and sits in the stage's
   top padding so it never covers the page itself. Both corner chips are the
   same 32x32 box: 8px in from the edge, 32px wide, 8px apart, so the handle's
   right offset is 8 + 32 + 8 = 48px. */
.md-side-handle { position: absolute; top: 6px; right: 48px; z-index: 7; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 32px; min-width: 32px; height: 32px; padding: 0; opacity: 0; transition: opacity .12s ease; font-size: 15px; line-height: 1; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 90%, transparent); }
/* The one-press way back to a hidden toolbar (boss 2026-12-11): the same quiet
   32x32 chip as the handle, at the same corner, without the menu round trip.
   The arrow reads as "expand" here: it is the collapse glyph turned 180deg. */
.md-side-quick { position: absolute; top: 6px; right: 8px; z-index: 7; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 32px; min-width: 32px; height: 32px; padding: 0; line-height: 1; opacity: 0; transition: opacity .12s ease; background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 90%, transparent); }
.md-side-quick svg { transform: rotate(180deg); }
/* A split pane has no host tab strip around it, so its way back to a hidden
   toolbar is always visible instead of only on hover. */
.md-side[data-pane='true'] .md-side-handle { opacity: 1; }
.md-side[data-pane='true'] .md-side-quick { opacity: 1; }
.md-side:hover .md-side-handle, .md-side-handle:focus-visible { opacity: 1; }
.md-side:hover .md-side-quick, .md-side-quick:focus-visible { opacity: 1; }
.md-side[data-toolbar='hidden'] .md-side-body .md-reader-stage { padding-top: 32px; }
/* 2026-12-17: the pane toolbar's 160ms fold/unfold is a transform-only FLIP
   (side.js owns the WAAPI keyframes). The bar is an absolute overlay and the
   body translates with it only while [data-motion]; clipping the root here
   lets the page below cover the moving bar without permanently cutting the
   group popovers or the notes panel, which are anchored below the bar. */
.md-side[data-motion] { overflow: hidden; }
.md-side[data-motion] .md-side-bar,
.md-side[data-motion] .md-side-body { pointer-events: none; will-change: transform; }
.md-side-body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
/* Horizontal padding must stay in step with the width minus twenty in
   SidePdfView's measurement; the stable gutter keeps that measurement from
   moving when the page grows a scrollbar. */
.md-side-body .md-reader-stage { padding: 8px 10px 16px; scrollbar-gutter: stable; }
.md-side-body > .md-reader-stage-host { flex: 1 1 auto; min-height: 0; display: flex; }
.md-side .md-side-body .md-reader-stage { padding-right: 48px; }
/* The developer readout (Ctrl+Alt+D): one small overlay, never takes a click. */
.md-hud { position: absolute; left: 8px; bottom: 8px; z-index: 60; margin: 0; padding: 6px 8px; max-width: calc(100% - 16px); overflow: hidden; white-space: pre-wrap; font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); border: 1px solid var(--dsw-alias-border-l3); border-radius: 6px; pointer-events: none; opacity: 0.94; }
/* The preview's action list when the shared context menu service is absent. */
.md-fallback-backdrop { position: fixed; inset: 0; z-index: 80; }
.md-fallback-menu { position: fixed; min-width: 190px; max-width: 240px; max-height: 70vh; overflow: auto; padding: 4px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l3); border-radius: 10px; box-shadow: var(--dsw-elevation-prominent); }
.md-fallback-row { display: block; width: 100%; padding: 6px 10px; font: inherit; font-size: 13px; text-align: left; color: var(--dsw-alias-label-primary); background: transparent; border: 0; border-radius: 6px; cursor: pointer; }
.md-fallback-row:hover:not(:disabled), .md-fallback-row:focus-visible { background: var(--dsw-alias-interactive-bg-hover); outline: none; }
.md-fallback-row:disabled { opacity: 0.45; cursor: default; }
.md-fallback-parent { font-weight: 600; }
.md-fallback-children { padding-left: 10px; }
.md-side .md-reader-state { margin: 16px; }
/* While the reader is in use, the floating balance widget fades so the page and
   its translation boxes stay readable underneath. The selector belongs to
   dsh-whale-widget-bowl; with that plugin absent the rule matches nothing. */
body[data-pdfdesk-reading='1'] .dshwv-root { opacity: .28; }
.md-annot-readonly { pointer-events: none; }
.md-annot-readonly .md-annot-text { pointer-events: auto; cursor: text; }
/* The side preview's own ink: only the tool layer takes pointer events. */
.md-annot-edit { pointer-events: auto; cursor: crosshair; touch-action: none; }
.md-annot-edit[data-tool='mask'] { cursor: copy; }
/* The reader's overlay boxes, read-only: below the ink, above the page. */
.md-masks-readonly { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.md-masks-readonly .md-mask { border-color: color-mix(in srgb, var(--annot-ui-ink) 55%, transparent); }
.md-root :focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
html[data-platform='darwin'] .md-head { padding-top: calc(var(--dsh-frame-top-clearance, 48px) + 4px); }
@container pdfdesk (max-width: 620px) {
  .md-head { flex-direction: column; align-items: flex-start; gap: 10px; }
  .md-head-actions { align-self: flex-end; }
  .md-row { grid-template-columns: 44px minmax(0, 1fr) auto 18px; }
  .md-pages, .md-kind { display: none; }
  .md-detail { padding-left: 52px; }
  .md-session-list { padding-left: 0; }
  .md-crumb-current { max-width: 24ch; }
  .md-crumb-ancestor { max-width: 10ch; }
}
@container pdfdesk (max-width: 760px) {
  .md-preview { position: absolute; top: 0; right: 0; bottom: 0; z-index: 5; width: min(94%, 460px); margin: 0; padding: 14px 16px 20px 18px; background: var(--dsw-alias-bg-base); border-left: 1px solid var(--dsw-alias-border-l3); }
  .md-preview-backdrop { display: block; position: absolute; inset: 0; z-index: 4; background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent); }
  .md-preview-body { border-radius: 10px; }
}
@container pdfdesk (max-width: 520px) {
  .md-session-time { display: none; }
}
.md-data-progress { height: 3px; margin: 12px 0 2px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-border-l2); }
.md-data-progress-bar { display: block; width: 38%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); animation: md-data-progress 1.1s ease-in-out infinite alternate; }
@keyframes md-data-progress { from { transform: translateX(-30%); } to { transform: translateX(230%); } }

/* Add-library page: the old heavy focus boxes were louder than the form. */
.md-library, .md-library:focus, .md-library:focus-visible { outline: none; }
.md-library-active { border-color: transparent; box-shadow: inset 3px 0 0 var(--dsw-alias-brand-primary); }
.md-add-row input:focus, .md-add-row input:focus-visible, .md-add-row .md-input:focus, .md-add-row .md-input:focus-visible { outline: none; box-shadow: none; border-color: transparent; }
.md-add-row input, .md-add-row .md-input { border-color: var(--dsw-alias-border-l2); }

/* ── 高级感升级：display type / 纸 / 发丝线 ─────────────────────────────
   只加规则，不改结构。标题用衬线，数字等宽，框线统一成一条发丝线，
   圆角收到 6/8/10 三档；正文与工具栏的尺寸仍走上面的统一字号。 */
.md-title,
.md-hero-title,
.md-book-title {
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-weight: 500;
  letter-spacing: 0;
}
.md-title { font-size: 20px; line-height: 1.35; }
.md-hero-title { font-size: 28px; line-height: 1.25; letter-spacing: -.01em; }
.md-book-title { font-size: 28px; line-height: 1.25; letter-spacing: -.01em; }
.md-subtitle { font-size: 12px; letter-spacing: .01em; }
.md-home .md-hero-eyebrow { font-size: 11px; letter-spacing: .12em; }
.md-home .md-hero-lead { font-size: 13px; }

/* 模式不再是一枚彩色胶囊，而是“一个点 + 一行字”。 */
.md-head-titles > .md-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  font-size: 11px;
  line-height: 1.5;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-head-titles > .md-mode-pill::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: .55;
}
.md-head-titles > .md-mode-pill[data-mode='math'] { color: var(--pdf-accent, var(--dsw-static-blue-600)); }

/* 书目页：标题下一条发丝线，元数据按“书”的方式排。 */
.md-book-head { gap: 10px; padding: 4px 2px 18px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-book-meta { gap: 0; font-size: 12px; }
.md-book-meta > span + span::before {
  content: "·";
  margin: 0 10px;
  color: color-mix(in srgb, var(--pdf-text-sub, var(--dsw-alias-label-secondary)) 55%, transparent);
}

/* 分区标题下的一条线，代替整块带框的卡片。 */
.md-shelf-head,
.md-home-tools-head { padding-bottom: 12px; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }

/* 使用提示 / 目录来源：从“带框卡片”收成“发丝线分隔的条目”。 */
.md-details {
  padding: 10px 2px;
  border: 0;
  border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 0;
  background: transparent;
}
.md-details:last-of-type { border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-details-summary { font-size: 13px; font-weight: 500; }
.md-details.md-manual {
  padding: 12px 16px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 10px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}

/* 按钮与输入：8px 的一档，和 10px 的面板分开。 */
.md-btn,
.md-icon-btn,
.md-tab-btn { border-radius: 8px; }

/* 封面是一本书，不是一个圆角矩形：书脊一侧几乎是直角。 */
.md-cover {
  border-radius: 2px 8px 8px 2px;
  border-color: var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-cover::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 5px;
  width: 1px;
  z-index: 3;
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 13%, transparent);
  pointer-events: none;
}
.md-cover-mark { left: 15%; }
.md-card { gap: 10px; }
.md-card:hover .md-cover { box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }

/* A content-generated cover already carries its own spine strip. */
.md-cover.is-generated::before { display: none; }
/* A selected card peeks at page one; the raw page has no spine either. */
.md-cover.is-page::before { display: none; }
.md-cover-tools {
  position: absolute;
  right: 6px;
  bottom: 6px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 4px;
}
.md-cover-peek,
.md-cover-edit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  height: 18px;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 26%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--pdf-bg, var(--dsw-alias-bg-base)) 78%, transparent);
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: 500 9px/1 "Inter", "Segoe UI", sans-serif;
  letter-spacing: .06em;
  cursor: pointer;
  opacity: .6;
  transition: opacity .12s ease, background-color .12s ease;
}
.md-card:hover .md-cover-peek,
.md-card:hover .md-cover-edit,
.md-cover-peek:focus-visible,
.md-cover-edit:focus-visible { opacity: 1; }
.md-cover-peek[aria-pressed="true"] {
  opacity: 1;
  border-color: var(--pdf-accent, var(--dsw-static-blue-600));
  color: var(--pdf-accent, var(--dsw-static-blue-600));
}
/* The studio is a fixed overlay; a hovered card must not become its
   containing block (the card lifts with a transform on hover). */
.md-card:has(.md-cover-studio),
.md-card:has(.md-cover-studio):active { transform: none !important; }
.md-cover-studio {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: grid;
  place-items: center;
}
.md-cover-studio-backdrop {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 32%, transparent);
  backdrop-filter: blur(2px);
}
.md-cover-studio-panel {
  position: relative;
  z-index: 1;
  width: min(340px, 88vw);
  max-height: 86vh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 10px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  box-shadow: var(--pdf-paper-shadow, none);
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-cover-studio-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.md-cover-studio-title {
  font: 500 15px/1.3 "Songti SC", "STSong", "SimSun", serif;
}
.md-cover-studio-close {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  cursor: pointer;
  font-size: 15px;
}
.md-cover-studio-close:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-cover-studio-preview {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: 2px 8px 8px 2px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-cover-studio-empty {
  aspect-ratio: 3 / 4;
  display: grid;
  place-items: center;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 2px 8px 8px 2px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
}
.md-cover-studio-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.md-cover-studio-btn {
  min-height: 28px;
  padding: 4px 10px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
}
.md-cover-studio-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.md-cover-studio-btn.is-primary {
  border-color: var(--pdf-accent, var(--dsw-static-blue-600));
  color: var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-cover-studio-btn.is-busy { opacity: .6; cursor: default; }
.md-cover-studio-meta {
  margin-left: auto;
  font-size: 11px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-variant-numeric: tabular-nums;
}
.md-cover-studio-gallery {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 2px;
}
.md-cover-studio-thumb {
  position: relative;
  width: 58px;
  aspect-ratio: 3 / 4;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 2px 6px 6px 2px;
  overflow: hidden;
  cursor: pointer;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}
.md-cover-studio-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.md-cover-studio-thumb-empty {
  display: block;
  width: 100%;
  height: 100%;
}
.md-cover-studio-thumb-del {
  position: absolute;
  top: 1px;
  right: 2px;
  width: 14px;
  height: 14px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: color-mix(in srgb, var(--pdf-bg, var(--dsw-alias-bg-base)) 85%, transparent);
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 11px;
  cursor: pointer;
}

/* 译文叠加层是排版对齐的，不要继承等宽数字；否则数字宽度变化会让行重新折行。 */
.md-overlay-text,
.md-overlay-text * { font-variant-numeric: normal; }

/* 阅读器纸面浮起来；工具条本身保持原样（用户 2026-11-29 明确要求不改）。 */
.md-reader-canvas {
  border-color: var(--pdf-hairline, var(--dsw-alias-border-l2));
  box-shadow: var(--pdf-paper-shadow, none);
}

/* 浅色下整块界面是一张微暖的纸，白卡片才有“浮起来”的空间。 */
body:not([data-ds-dark-theme]) .md-root { background: var(--pdf-paper, var(--dsw-static-neutral-bluish-50)); }

/* 卡片标题用衬线，和书目页同一套字；元数据仍是无衬线。 */
.md-card-title {
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-weight: 500;
  letter-spacing: 0;
}

/* 没有封面的书不是一块灰板：加一圈内框，像布面精装。 */
.md-cover:not(:has(.md-cover-img))::after {
  content: "";
  position: absolute;
  inset: 9px;
  border: 1px solid color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 9%, transparent);
  border-radius: 1px;
  pointer-events: none;
}

/* ── 书架：厚重感 ──────────────────────────────────────────────
   合集不再是一张灰色方块，而是一摞书：三层书页、左侧书脊、底部页边，
   阴影落在“架子”上。单本书也带同样的接触阴影。 */
.md-shelf-stat {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-variant-numeric: tabular-nums;
}

/* 合集不是三张灰卡：三本叠放的书，书脊、页口、标签都在。
   一本/两到五本用单本/双本形态，避免“1 本”也画成三本。 */
.md-collection { padding: 12px 12px 16px; gap: 16px; transition: transform .14s ease; }
.md-collection:hover { background: transparent; border-color: transparent; transform: translateY(-1px); }
.md-collection-stack {
  filter:
    drop-shadow(0 1px 1px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 10%, transparent))
    drop-shadow(0 10px 16px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 14%, transparent));
  transition: filter .16s ease;
  margin-bottom: calc(var(--stack-depth, 14px) * .35);
}
.md-collection:hover .md-collection-stack {
  filter:
    drop-shadow(0 2px 2px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 12%, transparent))
    drop-shadow(0 16px 24px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 18%, transparent));
}
.md-collection-sheet {
  border-radius: 2px 6px 6px 2px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 90%, var(--pdf-text, var(--dsw-alias-label-primary)));
  overflow: hidden;
}
.md-collection-sheet.md-sheet-1 {
  background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 90%, var(--pdf-text, var(--dsw-alias-label-primary)));
}
.md-collection-sheet.md-sheet-2 {
  transform: translate(calc(var(--stack-depth, 14px) * -.3), calc(var(--stack-depth, 14px) * .5));
  background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 84%, var(--pdf-text, var(--dsw-alias-label-primary)));
}
.md-collection-sheet.md-sheet-3 {
  transform: translate(calc(var(--stack-depth, 14px) * -.6), var(--stack-depth, 14px));
  background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 78%, var(--pdf-text, var(--dsw-alias-label-primary)));
}
.md-collection-sheet::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 7px;
  border-right: 1px solid color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 14%, transparent);
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 8%, transparent);
  pointer-events: none;
}
.md-collection-sheet::after {
  content: "";
  position: absolute;
  left: 3px;
  right: 3px;
  bottom: 0;
  height: 5px;
  border-radius: 0 0 6px 6px;
  background: repeating-linear-gradient(to bottom, color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 14%, transparent) 0 1px, transparent 1px 3px);
  opacity: .55;
  pointer-events: none;
}
.md-collection-one .md-sheet-2,
.md-collection-one .md-sheet-3 { display: none; }
.md-collection-thin .md-sheet-3 { display: none; }
.md-collection-title {
  position: absolute;
  top: 16px;
  left: 12px;
  right: 12px;
  bottom: auto;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--pdf-surface, var(--dsw-alias-bg-layer-2)) 78%, var(--pdf-paper, var(--dsw-static-neutral-bluish-50)));
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 1px;
  text-align: left;
  text-wrap: balance;
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  overflow: hidden;
}

.md-cover {
  border-radius: 2px 6px 6px 2px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 8%, transparent),
    0 6px 12px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 12%, transparent);
  transition: box-shadow .14s ease;
}
.md-cover-img {
  inset: 4px;
  width: calc(100% - 8px);
  height: calc(100% - 8px);
  border-radius: 0 2px 2px 0;
}
.md-cover::before {
  left: 4px;
  top: 4px;
  bottom: 4px;
  width: 4px;
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 9%, transparent);
  border-right: 1px solid color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 12%, transparent);
}
.md-card:hover { background: transparent; transform: translateY(-1px); }
.md-card:hover .md-cover {
  box-shadow:
    0 2px 2px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 10%, transparent),
    0 10px 16px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 16%, transparent);
}
body[data-ds-dark-theme] .md-cover {
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 30%, transparent),
    0 8px 16px color-mix(in srgb, var(--pdf-shadow-ink, var(--dsw-static-neutral-bluish-1000)) 40%, transparent);
}
body[data-ds-dark-theme] .md-collection-sheet {
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 8%, transparent);
}
body[data-ds-dark-theme] .md-root {
  background: color-mix(in srgb, var(--pdf-bg, var(--dsw-alias-bg-base)) 95%, var(--pdf-text, var(--dsw-alias-label-primary)));
}

/* 阅读器顶栏与工具行按用户要求保持上一版：恢复原来的底、分隔线和字号。 */
.md-reader-bar { border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-reader-name { font-size: 14px; }
.md-rail-btn { border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-reader-bar .md-btn,
.md-reader-page { border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-reader-pager,
.md-reader-modes,
.md-reader-drawbar { border-color: var(--pdf-border, var(--dsw-alias-border-l2)); }

/* 深色 + 反色（默认 auto）：纸面 #1b1b1c 与画布 #151517 只差 5/255，纸边在纸面
   里也只差 4/255，--pdf-paper-shadow 又是近黑 ink、落在深色画布上等于没画——
   读起来是一列浮着的字，36px 留白便从"桌边"变成"没对齐的空"。这里把边挪到
   不吃纸面滤镜的 page-wrap 上（滤镜只作用在 .md-reader-canvas），一圈贴合线
   把纸重新立起来；纸自己的 border 让位，避免一深一浅两条边。 */
body[data-ds-dark-theme] .md-reader[data-paper="invert"] .md-reader-canvas,
body[data-ds-dark-theme] .md-side[data-paper="invert"] .md-reader-canvas {
  border-color: transparent;
}
body[data-ds-dark-theme] .md-reader[data-paper="invert"] .md-reader-page-wrap,
body[data-ds-dark-theme] .md-side[data-paper="invert"] .md-reader-page-wrap {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 18%, transparent);
}

/* 反色纸上，选中框是 85% 纯白虚线加白描边手柄，静止时是全屏最亮的东西：注意力
   从"读"被拽到"选"。只减细减淡，线还在、手柄照样能拖，不删元素也不改状态。 */
.md-reader[data-paper="invert"] .md-selection-outline,
.md-side[data-paper="invert"] .md-selection-outline {
  border-width: 1px;
  border-color: color-mix(in srgb, var(--annot-ui-ink) 55%, transparent);
  background: transparent;
}
.md-reader[data-paper="invert"] .md-shape-handle,
.md-side[data-paper="invert"] .md-shape-handle,
.md-reader[data-paper="invert"] .md-shape-rotate,
.md-side[data-paper="invert"] .md-shape-rotate {
  border-width: 1px;
  border-color: color-mix(in srgb, var(--annot-ui-ink) 70%, transparent);
}
.md-reader[data-paper="invert"] .md-note-grip,
.md-side[data-paper="invert"] .md-note-grip {
  border-color: color-mix(in srgb, var(--annot-ui-ink) 60%, transparent);
}

/* The year heat-map dialog. A host Modal portals outside .md-root, so the
   --pdf-* layer is declared again on the content node (same pattern as the
   environment guide modal). */
.md-heatmap-modal { width: min(1120px, 96vw); }
.md-heatmap-content {
  --pdf-text: var(--dsw-alias-label-primary);
  --pdf-text-sub: var(--dsw-alias-label-secondary);
  --pdf-bg: var(--dsw-alias-bg-base);
  --pdf-bg-sub: var(--dsw-alias-bg-layer-1);
  --pdf-accent: var(--dsw-alias-brand-primary);
  --pdf-border: var(--dsw-alias-border-l2);
  display: flex; flex-direction: column; gap: 16px;
}
.md-heatmap-summary { margin: 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-heatmap-totals { margin: 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); display: flex; flex-wrap: wrap; gap: 6px; }
.md-heatmap-totals-label { font-weight: 600; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-heatmap-yearbar { position: relative; display: flex; align-items: center; gap: 8px; }
.md-heatmap-year { min-width: 56px; text-align: center; font-size: 13px; color: var(--pdf-text, var(--dsw-alias-label-primary)); font-variant-numeric: tabular-nums; }
.md-heatmap-scroll { overflow-x: auto; padding: 4px 0 8px; }
.md-heatmap-chart { display: grid; grid-auto-rows: 16px; gap: 2px; min-width: max-content; }
.md-heatmap-month { grid-row: 1; font-size: 11px; line-height: 16px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; overflow: hidden; }
.md-heatmap-weekday { grid-column: 1; font-size: 10px; line-height: 16px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-heatmap-cell { display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 16px; height: 16px; padding: 0; border: 1px solid transparent; border-radius: 3px; font-size: 10px; line-height: 1; cursor: pointer; }
.md-heatmap-emoji { line-height: 1; pointer-events: none; }
.md-heatmap-cell[data-level='0'] { cursor: default; }
.md-heatmap-cell[data-dim='true'] { opacity: .25; }
.md-heatmap-cell[data-selected='true'] { border-color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-heatmap-cell:focus-visible, .md-heatmap-dot:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 1px; }
.md-heatmap-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-heatmap-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.md-heatmap-dot { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; padding: 0; border: 1px solid transparent; border-radius: 50%; font-size: 9px; line-height: 1; cursor: pointer; }
.md-heatmap-dot[aria-pressed='true'] { border-color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-heatmap-detail { font-size: 12px; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-heatmap-journal { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-journal-input { width: 100%; min-height: 112px; resize: vertical; font: inherit; line-height: 1.55; }
.md-journal-wall { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-journal-months { display: flex; flex-direction: column; gap: 6px; max-height: 150px; overflow: auto; }
.md-journal-month { display: flex; gap: 8px; align-items: flex-start; }
.md-journal-month-label { flex: none; width: 44px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-journal-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.md-journal-chip { display: inline-flex; gap: 4px; align-items: baseline; max-width: 220px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-bg-sub, transparent); border-radius: 999px; padding: 1px 8px; font-size: 12px; color: var(--pdf-text, var(--dsw-alias-label-primary)); cursor: pointer; }
.md-journal-chip:hover { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-journal-chip-day { font-variant-numeric: tabular-nums; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-journal-chip-preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px; }
.md-journal-find-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin-left: auto; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); cursor: pointer; }
.md-journal-find-btn:hover, .md-journal-find-btn[aria-expanded="true"] { border-color: var(--pdf-hairline, var(--dsw-alias-border-l2)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-journal-preview { min-height: 112px; padding: 8px 10px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: var(--pdf-radius, 8px); background: var(--pdf-bg, var(--dsw-alias-bg-base)); overflow: auto; font-size: 13px; line-height: 1.6; }
.md-journal-preview h1, .md-journal-preview h2 { font-size: 15px; margin: 4px 0; }
.md-journal-preview h3, .md-journal-preview h4 { font-size: 14px; margin: 4px 0; }
.md-journal-preview p { margin: 4px 0; }
.md-journal-preview code { font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
.md-journal-preview pre { white-space: pre-wrap; margin: 6px 0; }

/* The fixed exit cell at the end of an explicit shelf: only a book dropped
   inside it leaves the shelf. */
/* The fixed exit cell mirrors the import tile: a dashed 3:4 box with an exit
   arrow in the middle and the same title/sub body below. It is a drop zone,
   not a button, so hover/lift stay off. */
.md-card-exit { cursor: default; }
.md-card-exit:hover { background: transparent; border-color: transparent; transform: none; }
.md-card-exit:hover .md-card-add-box { border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-card-exit-icon { display: block; width: 36px; height: 36px; color: inherit; }
.md-card-exit[data-drop="true"] .md-card-add-box { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 8%, transparent); color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-card-exit[data-drop="true"] .md-card-title { color: var(--pdf-accent, var(--dsw-static-blue-600)); }

/* Direct shelf drag: the source card fades, the insertion line and title chip
   follow the pointer, and a collection card is outlined as a drop target. */
.md-card, .md-collection { user-select: none; -webkit-user-select: none; -webkit-user-drag: none; }
.md-card img, .md-collection img, .md-card *, .md-collection * { -webkit-user-drag: none; }
.md-card[data-dragging="true"] { opacity: .45; }
.md-card[data-top-dragging="true"], .md-collection[data-top-dragging="true"] { opacity: .45; }
.md-collection[data-drop="true"] { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: -2px; }
.md-drag-line { position: fixed; z-index: 80; width: 2px; border-radius: 1px; background: var(--pdf-accent, var(--dsw-static-blue-600)); pointer-events: none; }
.md-drag-ghost { position: fixed; left: 0; top: 0; transform: translate3d(var(--drag-x, 0px), var(--drag-y, 0px), 0); z-index: 81; max-width: 240px; padding: 6px 10px; border-radius: 6px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); font-size: 12px; line-height: 1.4; pointer-events: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* The reusable colour field (HSV wheel + brightness + hex/RGB). The wheel is a
   canvas; the inputs are the keyboard path, so the field never grows its own
   modal or a third-party picker. Any surface that needs a colour renders it. */
.md-color-field { display: flex; flex-direction: column; gap: 10px; margin: 4px 0 10px; padding: 10px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: var(--pdf-radius, 8px); background: var(--pdf-bg-sub, transparent); }
.md-color-field-top { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start; }
.md-color-wheel { width: 160px; height: 160px; flex: none; border-radius: 50%; cursor: crosshair; touch-action: none; }
.md-color-wheel:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 3px; }
.md-color-field-side { display: flex; flex-direction: column; gap: 8px; min-width: 168px; flex: 1 1 168px; }
.md-color-preview { height: 34px; border-radius: 6px; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-color-slider { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-color-slider input { width: 100%; accent-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-color-hex { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-color-hex input, .md-color-hex .md-kit-input { flex: 1 1 auto; min-width: 0; }
.md-color-rgb { display: flex; gap: 10px; flex-wrap: wrap; }
.md-color-channel { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-color-channel-name { width: 12px; text-align: center; }
.md-color-channel input, .md-color-channel .md-kit-input { width: 64px; }
.md-color-presets { display: flex; flex-wrap: wrap; gap: 8px; }
.md-color-swatch { width: 24px; height: 24px; padding: 0; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); border-radius: 50%; cursor: pointer; }
.md-color-swatch[aria-pressed='true'] { outline: 2px solid var(--pdf-text, var(--dsw-alias-label-primary)); outline-offset: 1px; }
.md-color-field-foot { display: flex; justify-content: flex-end; }
/* The custom-colour popover is portalled to <body>, so it cannot inherit the
   plugin's --pdf-* tokens from .md-root: it re-declares them from the host's
   --dsw-* values (same trick as the heat-map and env dialogs). Fixed + high
   z-index keeps it above the rails and the host modal. */
.md-color-pop {
  --pdf-bg: var(--dsw-alias-bg-base);
  --pdf-surface: var(--dsw-alias-bg-layer-2);
  --pdf-border: var(--dsw-alias-border-l2);
  --pdf-border-strong: var(--dsw-alias-border-l3);
  --pdf-text: var(--dsw-alias-label-primary);
  --pdf-text-sub: var(--dsw-alias-label-secondary);
  --pdf-accent: var(--dsw-alias-brand-primary);
  --pdf-shadow: var(--dsw-elevation-prominent);
  --pdf-radius: 12px;
  position: fixed;
  z-index: 1200;
  width: 300px;
  max-height: calc(100vh - 16px);
  overflow: auto;
  box-sizing: border-box;
  padding: 12px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: var(--pdf-radius, var(--dsw-radius-md));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-color-pop .md-color-field { gap: 8px; margin: 0; padding: 0; border: 0; background: none; }
.md-color-pop-saved { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 24px; margin-top: 8px; }
.md-color-pop-empty { font-size: 12px; line-height: 1.5; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-color-pop-foot { display: flex; justify-content: flex-end; margin-top: 8px; }
.md-color-saved { width: 24px; height: 24px; }
.md-color-custom-add[data-custom='true'] { border-color: transparent; font-size: 11px; line-height: 1; }

/* The heat-map palette row in Settings → Library: five preset dots, a custom
   entry and a reset. The scale itself lives in shared/heat.js. */
.md-heatmap-style-row { flex-wrap: wrap; justify-content: flex-start; }
.md-heatmap-palette { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-heatmap-palette-swatch { width: 22px; height: 22px; padding: 0; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); border-radius: 50%; cursor: pointer; }
.md-heatmap-palette-swatch[aria-pressed='true'] { outline: 2px solid var(--pdf-text, var(--dsw-alias-label-primary)); outline-offset: 1px; }
.md-heatmap-palette-custom { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); border-radius: 999px; background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 12px; cursor: pointer; }
.md-heatmap-palette-custom[aria-pressed='true'] { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-heatmap-palette-custom-dot { width: 16px; height: 16px; border-radius: 50%; border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3)); }
.md-heatmap-emoji-row { flex-wrap: wrap; align-items: flex-start; }
.md-heatmap-emojis { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.md-heatmap-emoji-field { display: inline-flex; align-items: center; gap: 4px; }
.md-heatmap-emoji-level { width: 8px; font-size: 11px; line-height: 1; text-align: center; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-heatmap-emoji-input { width: 60px; box-sizing: border-box; }
.md-heatmap-emoji-row .md-kit-input { width: 60px; box-sizing: border-box; }
.md-heatmap-level-row { flex-wrap: wrap; align-items: flex-start; }
.md-heatmap-levels { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.md-heatmap-level-field { display: inline-flex; align-items: center; gap: 4px; }
.md-heatmap-level-label { font-size: 12px; line-height: 1.4; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); white-space: nowrap; }
.md-heatmap-level-input { width: 56px; box-sizing: border-box; }
.md-heatmap-color-field { margin-top: 2px; }
.md-journal-library { margin: 0; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }

/* The chat composer's model / workspace chips (C2b): one quiet pill each —
   hairline border, surface fill, 12px type — that only gains a hover wash. The
   model chip used to be a native <select>; boss 2026-12-11 08:1x replaced it
   with a button + a self-drawn menu (the OS popup painted white-on-light in
   dark mode and washed the light one out). Boss 2026-12-11 09:2x: the chat only
   lives in a split pane, which has no .md-reader ancestor, so the old reader
   portal never mounted; the menu now portals to <body> as .md-pane-menu and is
   pinned with position:fixed just above the chip. The portal also leaves the
   .md-root token scope, so this one rule re-declares the few --pdf-* values the
   menu reads; the pane supplies the live fixed coordinates inline. The
   workspace chip stays a plain button; 另起 stays an ordinary ghost button. */
.md-chat-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; min-width: 0; padding: 2px 8px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 8px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font: inherit; font-size: 12px; line-height: 1.6; cursor: pointer; }
button.md-chat-chip:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
button.md-chat-chip:disabled { opacity: .55; cursor: default; }
.md-chat-chip-select { min-width: 0; max-width: 220px; }
.md-chat-chip-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-chat-model-wrap { position: relative; display: inline-flex; min-width: 0; max-width: 100%; }
.md-chat-model-menu { --pdf-bg-sub: var(--dsw-alias-bg-layer-1); --pdf-surface: var(--dsw-alias-bg-layer-2); --pdf-border: var(--dsw-alias-border-l2); --pdf-text: var(--dsw-alias-label-primary); --pdf-text-sub: var(--dsw-alias-label-secondary); --pdf-shadow: var(--dsw-elevation-soft); --pdf-accent: var(--dsw-static-blue-600); position: fixed; z-index: 90; top: auto; min-width: 200px; max-width: min(280px, 80vw); max-height: min(320px, 48vh); overflow-y: auto; }
body[data-ds-dark-theme] .md-chat-model-menu { --pdf-accent: var(--dsw-static-blue-400); }
.md-chat-model-option { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; line-height: 1.5; text-align: left; cursor: pointer; }
.md-chat-model-option:hover, .md-chat-model-option:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-chat-model-option[aria-selected='true'] { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-chat-model-check { flex: 0 0 auto; width: 12px; font-size: 12px; line-height: 1; text-align: center; }
.md-chat-log-resize:hover { background: color-mix(in srgb, var(--pdf-border-strong, var(--dsw-alias-border-l3)) 32%, transparent); }

/* Chat composer (boss 2026-12-13): every control in the tool row is one 32px
   line — the mode select and every chip share that height and the 8px gap —
   while the input and the send button carry a 4% text-colour wash (the light
   theme's layer aliases are pure white, so a layer token would disappear).
   Focus keeps a 1px accent edge and drops the host's black ring. */
.md-chat-pane .md-chat-chip,
.md-chat-pane button.md-chat-mode-select { box-sizing: border-box; height: 32px; white-space: nowrap; }
.md-chat-pane button.md-chat-mode-select { max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.md-chat-pane .md-kit-select { max-width: 100%; min-width: 0; }
.md-chat-pane textarea {
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 4%, transparent);
  border: 1px solid var(--pdf-hairline, var(--pdf-border, var(--dsw-alias-border-l2)));
}
.md-chat-pane textarea:focus,
.md-chat-pane textarea:focus-visible {
  outline: none;
  border-color: var(--pdf-accent, var(--dsw-static-blue-600));
  box-shadow: none;
}
.md-chat-pane .md-chat-send {
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 4%, transparent);
  border: 1px solid var(--pdf-hairline, var(--pdf-border, var(--dsw-alias-border-l2)));
}
.md-chat-pane .md-chat-send:hover:not(:disabled) {
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 6%, transparent);
  border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3));
}

/* ==========================================================================
   Library deck: two slides instead of one long page.
   01 书库（书库列表 / 添加书库，两卡叠放）  02 功能（五片斜块 + 右侧说明）
   底部一条可点的翻页条；像素鲸与细线蓝图在底层。
   版面语言：宋体大标题 + 等宽索引 + 一种 accent 蓝；只用 --pdf-* token。
   字号四档：display / section 34 / body 14 / meta 12。
   ========================================================================== */
.md-body:has(.md-deck) { padding: 0; overflow: hidden; }

.md-deck {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}

/* 底层蓝图：等距网格 + 刻度尺 + 准星圆。只是一个 aria-hidden 的 SVG。 */
.md-deck-blueprint {
  position: absolute;
  z-index: 0;
  top: 24%;
  left: 50%;
  width: min(900px, 88%);
  height: auto;
  transform: translateX(-50%);
  color: var(--pdf-border-strong, var(--dsw-alias-border-l3));
  opacity: .45;
  pointer-events: none;
}
/* 鲸鱼用 accent 蓝，不再漂移；蓝图在上面一层只做细线。 */
.md-deck .md-hero-whale {
  position: absolute;
  z-index: 0;
  top: 24%;
  left: 50%;
  width: min(900px, 88%);
  height: auto;
  margin: 0;
  transform: translateX(-50%);
  color: var(--pdf-accent, var(--dsw-static-blue-600));
  opacity: .16;
  pointer-events: none;
}

.md-deck-track {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  transition: transform .2s cubic-bezier(.22, .61, .36, 1);
}
.md-deck[data-page="2"] .md-deck-track { transform: translateY(-100%); }

.md-deck-page {
  position: relative;
  flex: 0 0 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 8px 0 12px;
}
.md-deck-page-one { padding-top: 28px; justify-content: center; }

/* 入场：只在这一页“活着”时跑一次，160ms。 */
@keyframes md-deck-rise {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
.md-deck-page[data-active="true"] .md-rise {
  animation: md-deck-rise .16s ease-out both;
}

.md-deck-top {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
}
.md-deck-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 0 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-meta-no {
  padding-left: 8px;
  border-left: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  font-variant-numeric: tabular-nums;
}
.md-deck-topbtn {
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: none;
  font: inherit;
  font-size: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  cursor: pointer;
  transition: background-color .14s ease, color .14s ease;
}
.md-deck-topbtn:hover {
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-deck-topbtn:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: 2px;
}

/* ---------- 第 1 页 / 第 2 页共用的大标题 ---------- */
.md-deck-head { margin: 36px 0 0; max-width: 680px; }
.md-deck-page-two .md-deck-head { margin-top: 20px; max-width: 760px; }
.md-deck-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .04em;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-deck-kicker::before {
  content: '';
  flex: none;
  width: 24px;
  height: 2px;
  background: var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-deck-title {
  margin: 8px 0 0;
  font-size: clamp(46px, 6.2cqw, 76px);
  line-height: 1.04;
  /* 与书目页、书架卡片同一套标题字：衬线 + 500 */
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-weight: 500;
  letter-spacing: 0;
}
.md-deck-title-small { font-size: clamp(32px, 3.9cqw, 46px); margin-top: 4px; }
.md-deck-lead {
  margin: 12px 0 0;
  max-width: 32em;
  font-size: 14px;
  line-height: 1.7;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-page-two .md-deck-lead { max-width: 52em; margin-top: 8px; }

/* ---------- 第 1 页：瑞士版式（模块网格、无衬线字阶、浅蓝选中块） ----------
   左列是标题 + 2×2 编号索引 + 说明面板；右列仍是书库台。
   不用渐变 / 光晕 / 斜切 / 投影，层次只靠字重、字号、细分隔线和一块浅蓝。 */
.md-deck-home-grid {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 344px;
  column-gap: 40px;
  align-items: center;
}
.md-deck[data-empty="true"] .md-deck-home-grid { grid-template-columns: minmax(0, 1fr) 344px; }
.md-deck-home-main { position: relative; min-width: 0; }
.md-deck-home-main > .md-deck-head, .md-deck-home-main > .md-deck-caps { position: relative; z-index: 1; }
.md-deck-home-main .md-deck-head { margin: 0; max-width: none; }
.md-deck-page-one .md-deck-kicker { font-weight: 700; letter-spacing: .08em; }
.md-deck-page-one .md-deck-title {
  margin-top: 12px;
  padding-right: 176px;
  font-family: "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-size: clamp(52px, 5.6cqw, 84px);
  font-weight: 800;
  line-height: .98;
  letter-spacing: -.035em;
}
.md-deck-page-one .md-deck-lead { margin-top: 16px; max-width: 34em; line-height: 1.75; }
/* 第 1 页的瑞士网格只留一层很淡的制图线；像素鲸退场，不抢编号与索引。 */
.md-deck[data-page="1"] .md-deck-blueprint { opacity: .22; }
.md-deck[data-page="1"] .md-hero-whale { display: none; }
.md-deck-home-index {
  position: absolute;
  top: -12px;
  right: -4px;
  z-index: 0;
  font-family: "Helvetica Neue", Helvetica, Arial, "Noto Sans CJK SC", sans-serif;
  font-size: clamp(112px, 12.4cqw, 172px);
  line-height: .82;
  font-weight: 700;
  letter-spacing: -.06em;
  font-variant-numeric: tabular-nums;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
  opacity: .17;
  pointer-events: none;
  user-select: none;
  animation: md-deck-index-in .18s ease-out both;
}
@keyframes md-deck-index-in {
  from { opacity: .05; }
  to { opacity: .17; }
}
.md-deck-home-side { display: flex; flex-direction: column; align-items: center; min-width: 0; }
.md-deck-home-side .md-deck-stack { position: relative; top: auto; right: auto; flex: none; }
.md-deck-home-side .md-deck-ctl { position: static; width: auto; margin-top: 16px; }
.md-deck-home-empty { min-width: 0; }
.md-deck-home-empty .md-deck-empty { display: block; }

/* 能力索引：四个等宽模块排成 2×2，编号在上、标题在下，右上角 +/− 表展开。
   选中态只用一层浅蓝 + 蓝色顶线 + 蓝色编号，不再整块深蓝。 */
.md-deck-home-main .md-deck-caps {
  display: block;
  width: auto;
  margin: 24px 0 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: none;
}
.md-deck-caps-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-deck-caps-title { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: .02em; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-deck-caps-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; height: auto; padding: 0; }
.md-deck-cap {
  position: relative;
  min-width: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  min-height: 104px;
  padding: 12px 16px 14px;
  border: 0;
  border-top: 2px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-radius: 0;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color .16s ease, border-color .16s ease, color .16s ease;
}
.md-deck-cap:hover {
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  border-top-color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-cap:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; }
.md-deck-cap[data-on="true"] {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 9%, var(--pdf-bg, var(--dsw-alias-bg-base)));
  border-top-color: var(--pdf-accent, var(--dsw-static-blue-600));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-deck-cap[data-on="true"]:hover {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 13%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
body[data-ds-dark-theme] .md-deck-cap[data-on="true"] {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 16%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
.md-deck-cap-no {
  font-family: "Helvetica Neue", Helvetica, Arial, "Noto Sans CJK SC", sans-serif;
  font-size: 30px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -.04em;
  font-variant-numeric: tabular-nums;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  opacity: .7;
  pointer-events: none;
}
.md-deck-cap[data-on="true"] .md-deck-cap-no { color: var(--pdf-accent, var(--dsw-static-blue-600)); opacity: 1; }
.md-deck-cap-title { font-size: 18px; font-weight: 700; line-height: 1.3; letter-spacing: 0; color: inherit; }
.md-deck-cap::after {
  content: '+';
  position: absolute;
  top: 12px;
  right: 14px;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 20px;
  line-height: 1;
  font-weight: 400;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  pointer-events: none;
}
.md-deck-cap[data-on="true"]::after { content: '−'; color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-deck-cap-panel {
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  min-height: 104px;
  margin-top: 12px;
  padding: 16px 20px;
  border-left: 3px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  background: transparent;
  transition: background-color .16s ease, border-color .16s ease;
}
.md-deck-cap-panel[data-idle="false"] {
  border-left-color: var(--pdf-accent, var(--dsw-static-blue-600));
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 6%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
body[data-ds-dark-theme] .md-deck-cap-panel[data-idle="false"] {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 10%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
.md-deck-cap-idle { margin: 0; font-size: 14px; line-height: 1.7; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-deck-cap-detail { margin: 0; font-size: 14px; line-height: 1.75; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-deck-cap-link {
  display: inline;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: none;
  font: inherit;
  font-weight: 700;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  cursor: pointer;
}
.md-deck-cap-link:hover { text-decoration-thickness: 2px; }
.md-deck-cap-link:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; }

/* ---------- 第 1 页：两卡叠放 ---------- */
.md-deck-stack {
  position: absolute;
  top: calc(50% - 258px);
  right: 80px;
  width: 344px;
  height: 424px;
  perspective: 1600px;
  perspective-origin: 50% 40%;
}
.md-deck-card {
  position: absolute;
  left: 50%;
  top: 50%;
  box-sizing: border-box;
  width: 268px;
  height: 356px;
  margin: -178px 0 0 -134px;
  display: flex;
  flex-direction: column;
  padding: 20px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-radius: 0;
  cursor: pointer;
  transform-style: preserve-3d;
  transition: transform .18s cubic-bezier(.22, .61, .36, 1), background-color .18s ease;
}
.md-deck-card[data-on="false"] {
  transform: translate3d(16px, 16px, 0);
  z-index: 1;
  border-color: var(--pdf-border, var(--dsw-alias-border-l2));
}
/* 叠在后面那张只露一条边，里面的字不探出来 */
.md-deck-card[data-on="false"] > * { visibility: hidden; }
.md-deck-card[data-on="true"] {
  transform: none;
  z-index: 3;
  border-top: 3px solid var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-deck-cardhead {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: .04em;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-cardhead em { font-style: normal; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-deck-rows { list-style: none; margin: 16px 0 0; padding: 0; }
.md-deck-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border-top: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
}
.md-deck-row:last-child { border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-deck-rowpick {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 12px 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 14px;
  text-align: left;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  cursor: pointer;
}
.md-deck-rowpick:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: -2px;
  border-radius: 4px;
}
.md-deck-row.is-current .md-deck-rowpick {
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-weight: 600;
}
.md-deck-rowpick:hover { color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-deck-rowname {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.md-deck-current {
  flex: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-deck-rowacts { display: flex; gap: 4px; opacity: 0; transition: opacity .16s ease; }
.md-deck-row:hover .md-deck-rowacts,
.md-deck-row:focus-within .md-deck-rowacts { opacity: 1; }
.md-deck-icon {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.md-deck-icon:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-deck-cardfoot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 12px;
}
.md-deck-path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}

.md-deck-add {
  align-items: flex-start;
  justify-content: center;
  gap: 8px;
  background: transparent;
  border-style: dashed;
  box-shadow: none;
}
.md-deck-add[data-on="true"] {
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  border-style: solid;
}
.md-deck-plus { font-size: 34px; font-weight: 300; line-height: 1; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-deck-add[data-on="true"] .md-deck-plus { color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-deck-addtitle {
  margin: 0;
  font-size: 30px;
  line-height: 1.15;
  font-family: "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-weight: 700;
  letter-spacing: -.02em;
}
.md-deck-addhint {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}

.md-deck-form { display: flex; flex-direction: column; gap: 8px; width: 100%; margin-top: 12px; }
.md-deck-formrow { display: flex; gap: 8px; }
.md-deck-formrow .md-input { flex: 1; min-width: 0; }
.md-deck-form .md-kit-input { display: flex; align-items: center; min-width: 0; }
.md-deck-form .md-kit-input > input { flex: 1 1 0; width: 100%; min-width: 0; box-sizing: border-box; }
.md-deck .md-input { font-size: 14px; border-radius: 6px; }
.md-deck-submit { justify-content: center; }

/* 按钮只在这一屏收紧：14 / 6px 圆角，主按钮用 accent。 */
.md-deck .md-btn { border-radius: 6px; font-size: 14px; white-space: nowrap; }
.md-deck-cardfoot .md-btn, .md-deck-formrow .md-btn { flex: none; }
/* In the real app KitButton renders the host Button (classes Button_button /
   Button_sm / Button_primary), not the native .md-btn fallback. Keep the same
   no-wrap rule on both paths so a narrow card never breaks a button label. */
.md-deck button.Button_button, .md-deck .md-btn { white-space: nowrap; }
.md-deck-cardfoot button, .md-deck-formrow button { flex: none; }
.md-deck-formrow { align-items: center; }
.md-deck .md-btn-small { font-size: 12px; padding: 4px 12px; }
.md-deck .md-btn-primary {
  background: var(--pdf-accent, var(--dsw-static-blue-600));
  border-color: var(--pdf-accent, var(--dsw-static-blue-600));
  color: var(--dsw-alias-label-primary-foreground);
}
.md-deck .md-btn-primary:hover:not(:disabled) {
  background: var(--pdf-accent, var(--dsw-static-blue-600));
  border-color: var(--pdf-accent, var(--dsw-static-blue-600));
}
.md-deck .md-btn:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: 2px;
}

.md-deck-empty { flex: 1; display: flex; align-items: center; }
.md-deck-emptycard {
  box-sizing: border-box;
  width: 100%;
  max-width: 460px;
  padding: 24px;
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-top: 3px solid var(--pdf-accent, var(--dsw-static-blue-600));
  border-radius: 0;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}
.md-deck-emptylabel {
  margin: 0;
  font-size: 30px;
  line-height: 1.15;
  font-family: "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-weight: 700;
  letter-spacing: -.02em;
}
.md-deck-emptyhint { margin: 8px 0 0; font-size: 12px; line-height: 1.7; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }

.md-deck-ctl {
  position: absolute;
  top: calc(50% + 180px);
  right: 80px;
  width: 344px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}
.md-deck-arrow {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-radius: 0;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  font: inherit;
  font-size: 12px;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  cursor: pointer;
  transition: border-color .16s ease, color .16s ease;
}
.md-deck-arrow:hover { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-deck-arrow:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: 2px;
}
.md-deck-dots { display: flex; gap: 4px; }
.md-deck-dots i { width: 20px; height: 2px; background: var(--pdf-border-strong, var(--dsw-alias-border-l3)); transition: background-color .16s ease; }
.md-deck-dots i.on { background: var(--pdf-accent, var(--dsw-static-blue-600)); }

/* ---------- 底部翻页条 ---------- */
.md-deck-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  margin-top: auto;
  padding: 16px 0 0;
  border: 0;
  border-top: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  background: transparent;
  font: inherit;
  text-align: left;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  cursor: pointer;
  transition: background-color .16s ease, border-color .16s ease;
}
.md-deck-bar:hover,
.md-deck-bar:focus-visible {
  border-top-color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  background: color-mix(in srgb, var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)) 70%, transparent);
}
.md-deck-bar:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: 4px;
}
.md-deck-jumps { display: flex; align-items: center; gap: 24px; flex-wrap: wrap; }
.md-deck-jump {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  transition: color .14s ease;
}
.md-deck-jump em {
  font-style: normal;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-bar:hover .md-deck-jump:hover,
.md-deck-bar:hover .md-deck-jump:hover em { color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-deck-barright { display: inline-flex; align-items: center; gap: 12px; flex: none; }
.md-deck-keys {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  white-space: nowrap;
}
.md-deck-count {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-deck-cue {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  opacity: 0;
  transform: translateY(3px);
  transition: opacity .16s ease, transform .16s ease, color .16s ease;
}
.md-deck-bar:hover .md-deck-cue,
.md-deck-bar:focus-visible .md-deck-cue {
  opacity: 1;
  transform: none;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
}

/* ---------- 第 2 页：五片斜块 + 右侧说明 ---------- */
.md-deck-cols {
  display: flex;
  gap: 40px;
  flex: 1;
  min-height: 0;
  margin-top: 24px;
  padding-bottom: 16px;
}
.md-fan {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  height: 440px;
}
.md-blade {
  position: relative;
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  border-right: 8px solid var(--pdf-bg, var(--dsw-alias-bg-base));
  background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 5%, var(--pdf-bg, var(--dsw-alias-bg-base)));
  cursor: pointer;
  overflow: hidden;
  transform: skewX(-15deg);
  transition: background-color .16s ease, box-shadow .16s ease;
}
.md-blade:last-child { border-right: 0; }
.md-blade:hover {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 10%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
.md-blade[data-on="true"] {
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-blade[data-on="true"]::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 3px;
  background: var(--pdf-accent, var(--dsw-static-blue-600));
  pointer-events: none;
}
.md-blade:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  outline-offset: -4px;
}
.md-blade-no,
.md-blade-name {
  position: absolute;
  pointer-events: none;
  white-space: nowrap;
}
.md-blade-no {
  top: auto;
  bottom: 24px;
  left: 40px;
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-size: 46px;
  line-height: 1;
  letter-spacing: 0;
  color: var(--pdf-border-strong, var(--dsw-alias-border-l3));
}
.md-blade[data-on="true"] .md-blade-no { color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-blade-name {
  top: 44px;
  left: 20px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: .02em;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-blade:hover .md-blade-name { color: var(--pdf-accent, var(--dsw-static-blue-600)); }

.md-panel {
  position: relative;
  flex: none;
  align-self: flex-start;
  width: 380px;
  height: 400px;
  max-height: 100%;
  min-height: 0;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 24px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-top: 2px solid var(--pdf-accent, var(--dsw-static-blue-600));
  border-radius: 10px;
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
  animation: md-deck-swap .16s ease-out both;
}
.md-panel:hover { scrollbar-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)) transparent; }
@keyframes md-deck-swap {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
.md-panel-idx {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: 0;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-panel-title {
  margin: 8px 0 0;
  font-size: 34px;
  line-height: 1.2;
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-weight: 500;
  letter-spacing: 0;
}
.md-panel-body {
  margin: 12px 0 0;
  font-size: 14px;
  line-height: 1.7;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-panel-strong { margin: 12px 0 0; font-size: 14px; font-weight: 600; }
.md-panel-label {
  margin: 20px 0 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .04em;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-panel-tree {
  margin: 8px 0 0;
  padding: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
}
.md-panel-list {
  margin: 8px 0 0;
  padding: 0 0 0 16px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-panel-path {
  display: block;
  margin: 8px 0 0;
  padding: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.md-panel-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.md-panel-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-panel .md-library-tools { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; }
.md-panel-ghost {
  position: absolute;
  right: 0;
  bottom: 40px;
  font-size: 150px;
  line-height: 1;
  font-weight: 600;
  letter-spacing: -.06em;
  color: var(--pdf-accent, var(--dsw-static-blue-600));
  opacity: .07;
  pointer-events: none;
}

.md-deck-error { flex: none; margin-top: 12px; }

@media (max-width: 980px) {
  .md-deck-stack { width: 300px; height: 386px; }
  .md-deck-card { width: 238px; height: 318px; margin: -159px 0 0 -119px; padding: 16px; }
  .md-deck-ctl { top: 414px; width: 300px; }
  .md-panel { width: 320px; }
  .md-deck-cols { gap: 28px; }
  .md-deck-home-grid { grid-template-columns: minmax(0, 1fr) 300px; column-gap: 24px; }
}

/* 720px 及以下的高度：收紧留白与标题，保证建库卡与底部条仍在一屏内。 */
@media (max-height: 720px) {
  .md-deck-page-one { padding-top: 16px; }
  .md-deck-head { margin-top: 16px; }
  .md-deck-title { font-size: clamp(38px, 5.2cqw, 56px); }
  .md-deck-page-two .md-deck-head { margin-top: 12px; }
  .md-deck-page-one .md-deck-title { font-size: clamp(40px, 5.4cqw, 60px); }
  .md-deck-home-main .md-deck-caps { margin-top: 16px; }
  .md-deck-caps-head { padding-top: 8px; margin-bottom: 8px; }
  .md-deck-cap { min-height: 84px; padding: 10px 12px 12px; gap: 10px; }
  .md-deck-cap-no { font-size: 26px; }
  .md-deck-cap-title { font-size: 16px; }
  .md-deck-cap-panel { min-height: 88px; margin-top: 8px; padding: 12px 16px; }
  .md-deck-cap-detail { font-size: 13px; line-height: 1.65; }
  .md-deck-home-index { top: -6px; font-size: clamp(96px, 10.8cqw, 140px); }
  .md-deck-emptycard { padding: 16px; }
  .md-deck-emptylabel { font-size: 28px; }
  .md-deck-addtitle { font-size: 28px; }
}

@media (prefers-reduced-motion: reduce) {
  .md-deck-track { transition: none; }
  .md-deck-page[data-active="true"] .md-rise { animation: none; }
  .md-deck-home-index { animation: none; }
  .md-panel { animation: none; }
  .md-deck-card { transition: none; }
  .md-deck-arrow,
  .md-deck-dots i,
  .md-deck-jump,
  .md-deck-cue,
  .md-deck-topbtn,
  .md-deck-dots i,
  .md-deck-cap,
  .md-deck-cap-panel,
  .md-blade,
  .md-deck-bar { transition: none; }
}

/* Note generation: the process viewer is a dialog opened from the notes top
   bar (next to 本章图库), never inline note content. The body scrolls while
   the footer with resume and the optional retrospective stays visible. */
.md-note-process-backdrop { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; padding: 24px; background: color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 35%, transparent); }
.md-note-process-dialog { width: min(760px, 100%); max-height: calc(100vh - 48px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 13px; line-height: 1.6; box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft)); }
.md-note-process-dialog-head { flex: none; display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-note-process-dialog-title { margin: 0; font-size: 16px; font-weight: 600; }
.md-note-process-summary { margin-left: auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-process-dialog-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 12px 16px; }
.md-note-process-content { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.md-note-process-foot { flex: none; display: flex; flex-direction: column; gap: 8px; max-height: 42vh; overflow: auto; padding: 12px 16px; border-top: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-note-process-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.md-note-process-stages { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.md-note-process-stage { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; margin: 0; padding: 4px 8px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-note-process-stage.is-active { border-color: var(--pdf-accent, var(--dsw-static-blue-600)); }
.md-note-process-stage-name { font-size: 13px; font-weight: 600; }
.md-note-process-stage-time, .md-note-process-stage-detail { font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-process-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.md-note-process-heading { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.6; }
.md-note-process-thinking-box { max-height: 280px; overflow: auto; padding: 8px 12px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-note-process-label { margin: 8px 0 4px; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-process-thinking-group:first-child .md-note-process-label { margin-top: 0; }
.md-note-process-thinking { margin: 0; padding: 0; color: inherit; font-family: inherit; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.md-note-process-empty, .md-note-process-hint { margin: 0; font-size: 12px; line-height: 1.6; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-process-tools, .md-note-process-events { display: flex; flex-direction: column; gap: 4px; max-height: 120px; margin: 0; padding: 0 0 0 20px; overflow: auto; font-size: 12px; }
.md-note-process-tools li, .md-note-process-events li { overflow-wrap: anywhere; }
.md-note-process-tools code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; font-weight: 600; }
.md-note-process-tool-args { margin-left: 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-note-process-review-form { display: flex; flex-direction: column; gap: 4px; }
.md-note-process-question { box-sizing: border-box; width: 100%; min-height: 48px; max-height: 120px; padding: 8px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); color: inherit; font: inherit; font-size: 13px; line-height: 1.6; resize: vertical; }
.md-note-process-question:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); outline-offset: 2px; }
.md-note-process-review-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.md-note-process-review-answer { max-height: 160px; overflow: auto; padding: 8px 12px; border-left: 2px solid var(--pdf-accent, var(--dsw-static-blue-600)); background: var(--pdf-bg, var(--dsw-alias-bg-base)); white-space: pre-wrap; overflow-wrap: anywhere; }
.md-note-process-review-error { margin: 0; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); font-size: 12px; line-height: 1.6; }
@media (max-width: 640px) { .md-note-process-backdrop { padding: 8px; } .md-note-process-dialog { max-height: calc(100vh - 16px); } .md-note-process-foot { max-height: 50vh; } }

/* 2026-12-17: plugin-only top chrome can be auto-hidden while a PDF stage is
   scrolled down. Only these existing chrome rows animate; the document, the
   floating annotation rail and every host surface stay outside this rule.
   interpolate-size lets height animate to/from its intrinsic size, so no
   guessed max-height delays the last few pixels of the fold.
   H38 tried keeping the rows' layout height to stop scroll shifts, but that
   left a large empty white band under the hidden toolbar. We restore the
   original fold and compensate the tracked scroll regions in
   chrome-autohide.js while the height transition runs. */
.md-root :is(.md-reader-bar, .md-reader-subbar, .md-workspace-tabrow, .md-split-bar, .md-split-tabs, .md-side-bar, .md-blank-rail) {
  box-sizing: border-box;
  min-height: 0;
  interpolate-size: allow-keywords;
  transition:
    height 240ms cubic-bezier(.22,.8,.24,1),
    padding-top 240ms cubic-bezier(.22,.8,.24,1),
    padding-bottom 240ms cubic-bezier(.22,.8,.24,1),
    opacity 200ms ease,
    transform 240ms cubic-bezier(.22,.8,.24,1),
    border-bottom-color 180ms ease,
    border-bottom-width 180ms ease;
}
/* The tab rows scroll sideways only. Without clipping the vertical axis,
   overflow-x:auto computes overflow-y:auto too and a height transition shows
   a stray scrollbar inside the row while it grows back. */
.md-root :is(.md-workspace-tabrow, .md-split-tabs) { overflow-y: hidden; }
.md-root[data-chrome-collapsed="true"] :is(.md-reader-bar, .md-reader-subbar, .md-workspace-tabrow, .md-split-bar, .md-split-tabs, .md-side-bar, .md-blank-rail) {
  height: 0 !important;
  min-height: 0 !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  overflow: hidden !important;
  border-bottom-color: transparent !important;
  border-bottom-width: 0 !important;
  opacity: 0;
  transform: translateY(-4px);
  pointer-events: none;
}
/* The whiteboard rail sits in a gapped column; fold that gap with it so the
   canvas really reaches the top instead of leaving an 8px empty strip. */
.md-root .md-blank-body {
  transition: row-gap 240ms cubic-bezier(.22,.8,.24,1);
}
.md-root[data-chrome-collapsed="true"] .md-blank-body { row-gap: 0 !important; }
/* A tiny top-centre mark says the chrome is still available by hovering or
   scrolling up. It is a pseudo-element, not a new DOM node. */
.md-root[data-chrome-collapsed="true"]::after {
  content: "";
  position: absolute;
  top: 0;
  left: 50%;
  z-index: 46;
  width: 32px;
  height: 3px;
  border-radius: 0 0 2px 2px;
  background: color-mix(in srgb, var(--pdf-text-sub, var(--dsw-alias-label-secondary)) 46%, transparent);
  transform: translateX(-50%);
  pointer-events: none;
}
/* Reader index: one SVG trigger and a left overlay drawer shared by the main
   reader and every split pane. Only existing --pdf-* tokens; the PDF stage is
   never resized by the drawer. */
.md-index-wrap { display: inline-flex; align-items: center; flex: 0 0 auto; }
.md-reader .md-reader-drawbar .md-index-trigger,
.md-side .md-index-trigger {
  box-sizing: border-box; width: 32px; min-width: 32px; height: 32px; min-height: 32px;
  padding: 0; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-index-trigger[aria-expanded="true"] { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-index-drawer {
  position: absolute; top: 0; left: 0; bottom: 0; z-index: 56; box-sizing: border-box;
  width: min(340px, calc(100% - 16px)); min-width: 0; display: flex; flex-direction: column;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  border-right: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-index-head { flex: none; display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 0 8px 0 16px; border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-index-title { flex: 1 1 auto; min-width: 0; font-size: 15px; font-weight: 600; line-height: 1.4; }
.md-index-search { flex: none; padding: 12px 16px 8px; }
.md-index-input {
  box-sizing: border-box; width: 100%; min-width: 0; height: 36px; padding: 0 12px;
  font: inherit; font-size: 13px; color: var(--pdf-text, var(--dsw-alias-label-primary));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; outline: none;
}
.md-index-input:focus { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-index-tabs { flex: none; display: flex; gap: 4px; margin: 0 16px 8px; padding: 4px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 6px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-index-tab { flex: 1 1 0; min-width: 0; min-height: 32px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font: inherit; font-size: 13px; cursor: pointer; }
.md-index-tab[data-on="true"] { background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font-weight: 600; }
.md-index-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 4px 8px 12px; }
.md-index-list, .md-index-results, .md-index-bookmarks { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.md-index-group { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.md-index-row {
  display: flex; align-items: center; gap: 4px; box-sizing: border-box; width: 100%; min-width: 0; min-height: 40px;
  padding: 0 8px; border: 0; border-left: 2px solid transparent; border-radius: 6px; background: transparent;
  color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; line-height: 1.5; text-align: left; cursor: pointer;
}
.md-index-row[data-level="1"] { padding-left: 24px; }
.md-index-row:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-index-row[data-selected="true"] { border-left-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 12%, transparent); }
.md-index-row[data-current="true"] { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); font-weight: 600; }
.md-index-section { font-weight: 600; }
.md-index-caret { flex: 0 0 12px; width: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; text-align: center; }
.md-index-row-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-index-row-page { flex: 0 0 auto; font-size: 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-variant-numeric: tabular-nums; white-space: nowrap; }
.md-index-row-main { flex: 1 1 auto; min-width: 0; align-self: stretch; display: flex; align-items: center; gap: 8px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.md-index-icon-btn { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 28px; min-width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font: inherit; font-size: 13px; line-height: 1; cursor: pointer; }
.md-index-icon-btn:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-index-icon-btn:disabled { opacity: .45; cursor: default; }
.md-index-add { display: flex; align-items: center; gap: 8px; padding: 4px 8px 12px; }
.md-index-add .md-index-input { flex: 1 1 auto; }
.md-index-add-btn { flex: 0 0 auto; min-height: 36px; padding: 0 12px; border: 1px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); border-radius: 6px; background: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--pdf-bg, var(--dsw-alias-bg-base)); font: inherit; font-size: 13px; cursor: pointer; }
.md-index-add-btn:disabled { opacity: .45; cursor: default; }
.md-index-bookmark { cursor: default; }
.md-index-bookmark-edit { cursor: default; }
.md-index-bookmark-edit .md-index-input { flex: 1 1 auto; min-width: 0; }
.md-index-result { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box; min-height: 40px; padding: 8px; border: 0; border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); font: inherit; font-size: 13px; line-height: 1.5; text-align: left; cursor: pointer; }
.md-index-result:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-index-result-tag { flex: 0 0 auto; padding: 0 4px; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 4px; font-size: 12px; color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-index-result-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-index-result-text-hit .md-index-result-text { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.md-index-empty { padding: 24px 12px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 13px; line-height: 1.6; text-align: center; }
.md-index-empty p, .md-index-note, .md-index-error { margin: 0; }
.md-index-note { padding: 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 1.6; }
.md-index-error { padding: 4px 8px 8px; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); font-size: 12px; line-height: 1.6; }
.md-index-hint { flex: none; margin: 0; padding: 8px 16px 12px; border-top: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 1.5; }
@media (prefers-reduced-motion: reduce) {
  .md-root :is(.md-reader-bar, .md-reader-subbar, .md-workspace-tabrow, .md-split-bar, .md-split-tabs, .md-side-bar, .md-blank-rail) {
    transition: none !important;
  }
  .md-root .md-blank-body { transition: none !important; }
}
` + FLUX_CHAT_CSS + GENERAL_CHAT_CSS

export {
  CSS,
}
