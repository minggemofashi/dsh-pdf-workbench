/**
 * General-conversation surfaces. Appended after FLUX so the absolute overlay
 * wins over the chat pane's ordinary relative layout; all colours come from
 * the existing `--pdf-*` tokens (remapped by `.md-chat-pane.md-flux` inside a
 * general chat).
 *
 * @module dsh-pdf-workbench/client/features/general/style
 */

export const GENERAL_CHAT_CSS = `
/* ── General conversations: one overlay over the workbench ─────────────── */
.md-root > .md-general.md-general {
  position: absolute;
  inset: 0;
  z-index: 80;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 14px;
  line-height: 1.6;
}
.md-general *,
.md-general *::before,
.md-general *::after { box-sizing: border-box; }
.md-general-list {
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
body:not([data-ds-dark-theme]) .md-general.md-general-list {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 5%, var(--pdf-bg, var(--dsw-alias-bg-base)));
}
/* Dark mode joins the FLUX night-school paper: same ink-green surface, ivory
   type and soft lime accent as the chat page and the tile illustration. */
body[data-ds-dark-theme] .md-general.md-general-list {
  --pdf-bg: #101a15;
  --pdf-bg-sub: #17241d;
  --pdf-surface: #17241d;
  --pdf-border: rgba(220, 233, 160, .19);
  --pdf-border-strong: rgba(220, 233, 160, .34);
  --pdf-text: #f1f4e7;
  --pdf-text-sub: #9caea0;
  --pdf-accent: #dce9a0;
  --pdf-danger: #ff929a;
  --pdf-hairline: var(--pdf-border, var(--dsw-alias-border-l2));
  --pdf-shadow: none;
}

/* ── List page ─────────────────────────────────────────────────────────── */
.md-gen-head {
  flex: none;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 28px 0 14px;
  border-bottom: 0;
  background: transparent;
}
.md-gen-head-main {
  flex: 1 1 240px;
  min-width: 0;
  display: block;
}
.md-gen-title {
  margin: 0;
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-size: 20px;
  line-height: 1.35;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-gen-subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  letter-spacing: .01em;
  line-height: 1.6;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-gen-head-tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.md-gen-inner { min-height: 0; }
.md-gen-crumbs { margin: 0; }
.md-gen-crumb-section { padding: 0; font-size: 13px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: transparent;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .14s ease, border-color .14s ease;
}
.md-gen-btn:hover:not(:disabled) {
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3));
}
.md-gen-btn:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.md-gen-btn:disabled { opacity: .48; cursor: not-allowed; }
.md-gen-btn-quiet { border-color: transparent; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-btn-quiet:hover:not(:disabled) { border-color: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-btn-primary {
  background: var(--pdf-accent, var(--dsw-alias-brand-primary));
  border-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
  color: var(--pdf-bg, var(--dsw-alias-bg-base));
  font-weight: 600;
}
.md-gen-btn-primary:hover:not(:disabled) {
  background: var(--pdf-accent, var(--dsw-alias-brand-primary));
  border-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
}
/* Light-mode list actions take the same soft blue wash as the tile's chat
   marks and heat-map cells; dark mode keeps the solid night-school lime. */
body:not([data-ds-dark-theme]) .md-general-list .md-gen-btn-primary {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 14%, var(--pdf-surface, var(--dsw-alias-bg-layer-2)));
  border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 38%, var(--pdf-border, var(--dsw-alias-border-l2)));
  color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 72%, var(--pdf-text, var(--dsw-alias-label-primary)));
}
body:not([data-ds-dark-theme]) .md-general-list .md-gen-btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 20%, var(--pdf-surface, var(--dsw-alias-bg-layer-2)));
  border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 52%, var(--pdf-border, var(--dsw-alias-border-l2)));
}
body:not([data-ds-dark-theme]) .md-general-list .md-gen-tab[aria-selected="true"] {
  border-bottom-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 70%, var(--pdf-border, var(--dsw-alias-border-l2)));
}
.md-gen-workspace {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
}
.md-gen-workspace-label { white-space: nowrap; }
.md-gen-select {
  min-width: 0;
  max-width: min(360px, 55vw);
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
}
.md-gen-select:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.md-gen-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 0 40px;
}
.md-gen-list-inner {
  width: 100%;
  max-width: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.md-gen-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 32px 2px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 13px;
  line-height: 1.7;
}
.md-gen-state-title {
  margin: 0;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 15px;
  font-weight: 600;
  line-height: 1.5;
}
.md-gen-state p { margin: 0; }
.md-gen-state .md-gen-btn { margin-top: 4px; }
.md-gen-notice {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-left: 3px solid var(--pdf-accent, var(--dsw-alias-brand-primary));
  border-radius: 8px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 13px;
  line-height: 1.65;
}
.md-gen-notice.is-error {
  border-left-color: var(--pdf-danger, var(--dsw-alias-state-error-primary));
  color: var(--pdf-danger, var(--dsw-alias-state-error-primary));
}
.md-gen-notice-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.md-gen-day { display: flex; flex-direction: column; gap: 0; }
.md-gen-day-title {
  margin: 0;
  padding: 0 2px 10px;
  border-bottom: 0;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-size: 18px;
  font-weight: 500;
  line-height: 1.4;
}
.md-gen-session-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-gen-session {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 14px;
  line-height: 1.55;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color .12s ease;
}
.md-gen-session:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-gen-session:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: -2px; }
.md-gen-session-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 550;
}
.md-gen-running { flex: none; color: var(--pdf-accent, var(--dsw-alias-brand-primary)); font-size: 12px; white-space: nowrap; }
.md-gen-session-go { flex: none; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 18px; line-height: 1; }

/* ── Chat page: FLUX mechanics, general-conversation chrome ────────────── */
.md-gen-chat-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 52px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
}
.md-general-chat .md-gen-btn { min-height: 30px; border-radius: 3px; }
.md-general-chat .md-gen-btn-quiet { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-chat-titlewrap {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.md-gen-chat-title {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 15px;
  font-weight: 650;
  line-height: 1.5;
}
.md-gen-rename-form {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.md-gen-rename-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 3px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
}
.md-gen-rename-input:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-general-chat .md-gen-workspace { flex: none; }
.md-gen-chat-main {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.md-gen-stream {
  width: 100%;
  max-width: 924px;
  max-height: 100%;
  flex: 1 1 auto;
  min-height: 0;
  margin: 0 auto;
  padding: 2px 12px 18px;
  display: flex;
  flex-direction: column;
  gap: 0;
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)) transparent;
}
.md-gen-stream::-webkit-scrollbar { width: 8px; }
.md-gen-stream::-webkit-scrollbar-thumb {
  background: var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border: 2px solid var(--pdf-bg, var(--dsw-alias-bg-base));
  border-radius: 0;
}
.md-gen-stream .md-gen-empty { flex: 1 1 auto; }
.md-gen-more { flex: none; padding: 8px 0 16px; text-align: center; }
.md-gen-more .md-gen-btn { min-height: 28px; font-size: 12px; }
.md-gen-chat-state {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 13px;
  line-height: 1.7;
  text-align: center;
}
.md-gen-chat-state p { margin: 0; max-width: 64ch; overflow-wrap: anywhere; }
.md-gen-chat-notice { width: calc(100% - 56px); max-width: 900px; margin: 8px auto 0; }
.md-gen-composer-note {
  margin: 8px 0 0;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 11.5px;
  line-height: 1.5;
}
.md-general-chat .md-flux-composer { padding-top: 5px; }
.md-general-chat .md-flux-box { align-items: flex-end; }
.md-general-chat .md-flux-input { min-height: 44px; }
.md-gen-send-stop {
  border-color: var(--pdf-danger, var(--dsw-alias-state-error-primary)) !important;
  background: var(--pdf-danger, var(--dsw-alias-state-error-primary)) !important;
  color: var(--pdf-bg, var(--dsw-alias-bg-base)) !important;
}

/* ── G2 management: tabs, search, row actions, archive and recycle bin ─── */
.md-gen-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-gen-tabs { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 16px; }
.md-gen-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 0;
  border: 0;
  border-bottom: 1px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 13px;
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
  transition: color .14s ease, border-color .14s ease;
}
.md-gen-tab:hover { background: transparent; color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-tab[aria-selected="true"] {
  background: transparent;
  border-color: transparent;
  border-bottom-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-weight: 600;
}
.md-gen-tab:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.md-gen-tab-count { font-size: 12px; font-weight: 400; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-search { position: relative; flex: 1 1 220px; max-width: 360px; margin-left: auto; }
.md-gen-search-input {
  width: 100%;
  min-height: 32px;
  padding: 4px 32px 4px 10px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
  line-height: 1.4;
}
.md-gen-search-input::placeholder { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-search-input:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-search-clear {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.md-gen-search-clear:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-search-clear:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-search-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  line-height: 1.6;
}
.md-gen-search-results { display: flex; flex-direction: column; gap: 0; border-top: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-gen-search-hit {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  width: 100%;
  padding: 12px 8px;
  border: 0;
  border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: transparent;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.md-gen-search-hit:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-gen-search-hit:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: -2px; }
.md-gen-search-meta { display: flex; align-items: center; gap: 8px; min-width: 0; width: 100%; }
.md-gen-search-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; line-height: 1.5; }
.md-gen-search-source {
  flex: none;
  padding: 0 6px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 999px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.md-gen-search-snippet {
  display: block;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 13px;
  line-height: 1.6;
}
.md-gen-search-snippet mark {
  padding: 0 1px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 22%, transparent);
  color: inherit;
}
.md-gen-session-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-gen-session-row > .md-gen-session { flex: 1 1 auto; width: auto; min-width: 0; }
.md-gen-session-more {
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}
.md-gen-session-more:hover:not(:disabled),
.md-gen-session-more[aria-expanded="true"] { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-session-more:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-session-more:disabled { opacity: .45; cursor: default; }
.md-gen-session.is-trashed { flex: 1 1 auto; cursor: default; opacity: .72; }
.md-gen-session.is-trashed:hover { background: transparent; }
.md-gen-trash-meta { flex: none; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; white-space: nowrap; }
.md-gen-restore { flex: none; }
.md-gen-row-rename { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 8px; }
.md-gen-row-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
}
.md-gen-row-input:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-pinned > .md-gen-day-title { color: var(--pdf-accent, var(--dsw-alias-brand-primary)); }
.md-gen-menu-layer { position: absolute; inset: 0; z-index: 45; }
.md-gen-menu {
  position: absolute;
  box-sizing: border-box;
  width: 208px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-radius: 10px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-gen-menu-row {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}
.md-gen-menu-row:hover:not(:disabled),
.md-gen-menu-row:focus-visible { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); outline: none; }
.md-gen-menu-row:disabled { opacity: .45; cursor: default; }
.md-gen-menu-row.is-danger { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-gen-menu-sep { height: 1px; margin: 4px 2px; background: var(--pdf-border, var(--dsw-alias-border-l2)); }
.md-gen-trash-tools { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.md-gen-trash-hint { flex: 1 1 280px; margin: 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 1.6; }
.md-gen-confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-left: 3px solid var(--pdf-danger, var(--dsw-alias-state-error-primary));
  border-radius: 8px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 13px;
  line-height: 1.65;
}
.md-gen-confirm p { margin: 0; }
.md-gen-confirm-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.md-gen-btn-danger {
  color: var(--pdf-danger, var(--dsw-alias-state-error-primary));
  border-color: color-mix(in srgb, var(--pdf-danger, var(--dsw-alias-state-error-primary)) 35%, transparent);
}
.md-gen-btn-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--pdf-danger, var(--dsw-alias-state-error-primary)) 10%, transparent);
  border-color: var(--pdf-danger, var(--dsw-alias-state-error-primary));
}
.md-gen-hit {
  border-radius: 4px;
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 10%, transparent);
}

/* ── G3 slice: per-Session attachment library popover ─────────────────── */
.md-gen-att-trigger[aria-pressed="true"] {
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-gen-attachments {
  position: absolute;
  top: 56px;
  right: 16px;
  bottom: 16px;
  z-index: 36;
  width: min(360px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  overflow: hidden;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 10px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-gen-att-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.md-gen-att-title { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.5; }
.md-gen-att-hint { margin: 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 1.65; }
.md-gen-att-location {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  line-height: 1.5;
}
.md-gen-att-location-label { flex: none; white-space: nowrap; }
.md-gen-att-path {
  flex: 1 1 140px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11.5px;
}
.md-gen-att-copy { flex: none; min-height: 24px !important; padding: 2px 6px !important; font-size: 11px !important; }
.md-gen-att-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.md-gen-att-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.md-gen-att-row { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 6px 0; border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2)); }
.md-gen-att-open { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: row; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; color: var(--pdf-text, var(--dsw-alias-label-primary)); text-decoration: none; }
.md-gen-att-open:hover { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-gen-att-open:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-att-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.md-gen-att-thumb { flex: none; width: 28px; height: 28px; object-fit: cover; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 3px; }
.md-gen-att-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 550; line-height: 1.5; }
.md-gen-att-meta { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 1.5; }
.md-gen-att-remove { flex: none; min-height: 28px; padding: 4px 8px; font-size: 12px; }
.md-gen-att-empty { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; padding: 24px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 13px; line-height: 1.7; text-align: center; }

/* ── G3 slice B: composer pick / drop / paste draft chips ─────────────── */
.md-gen-attach-add {
  flex: none;
  width: 42px;
  height: 42px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  border-radius: 3px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}
.md-gen-attach-add:hover:not(:disabled) {
  border-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-accent, var(--dsw-alias-brand-primary));
}
.md-gen-attach-add:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.md-gen-attach-add:disabled { opacity: .45; cursor: default; }
.md-gen-draft-warning {
  margin: 0 0 8px;
  color: var(--dsw-alias-state-warning-primary, var(--pdf-accent, var(--dsw-alias-brand-primary)));
  font-size: 12px;
  line-height: 1.55;
}
.md-gen-model-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin: 0 0 8px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  line-height: 1.5;
}
.md-gen-model-field { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.md-gen-model-label { flex: none; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-model-select {
  max-width: 220px;
  height: 28px;
  padding: 2px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 12px;
}
.md-gen-model-select:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-model-select:disabled { opacity: .55; cursor: default; }
.md-gen-model-error { color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); font-size: 12px; }
.md-gen-model-retry { margin-left: 4px; min-height: 22px; padding: 1px 6px; font-size: 12px; }
.md-gen-model-status { color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-web-status {
  padding: 2px 6px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  white-space: nowrap;
}
.md-gen-library-toggle {
  padding: 2px 6px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.md-gen-library-toggle.is-on { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-library-toggle:hover { background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-gen-library-toggle:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-draft-attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 96px;
  margin: 0 0 8px;
  overflow-y: auto;
}
.md-gen-draft-file {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 280px;
  min-height: 28px;
  padding: 3px 4px 3px 10px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 3px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 12px;
  line-height: 1.4;
}
.md-gen-draft-open {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  border-radius: 3px;
  color: inherit;
  text-decoration: none;
}
.md-gen-draft-open:hover { text-decoration: underline; text-underline-offset: 2px; }
.md-gen-draft-open:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-draft-text { display: inline-flex; flex-direction: column; gap: 1px; min-width: 0; }
.md-gen-draft-name { min-width: 0; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-gen-draft-size { flex: none; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 11px; }
.md-gen-draft-remove {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.md-gen-draft-remove:hover:not(:disabled) { background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); }
.md-gen-draft-remove:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-draft-remove:disabled { opacity: .45; cursor: default; }
.md-flux-box[data-drop="true"] {
  border-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 20%, transparent);
}

/* ── G3 thinking: native reasoning, collapsed by default ──────────────── */
.md-gen-thinking { margin: 6px 0 0 64px; }
.md-gen-thinking-toggle {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 2px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 3px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.md-gen-thinking-toggle:hover { border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-thinking-toggle:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.md-gen-thinking-text {
  margin: 8px 0 0;
  max-height: 260px;
  overflow: auto;
  padding: 10px 12px;
  border-left: 2px solid var(--pdf-border-strong, var(--dsw-alias-border-l3));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-family: inherit;
  font-size: 12px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* ── G5: question-HTML mode, candidate confirmation, artifact button ───── */
.md-gen-question-mode {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0 0 8px;
}
.md-gen-question-mode-label { margin-right: 2px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-question-mode-btn {
  min-height: 26px;
  padding: 2px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.md-gen-question-mode-btn.is-on { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-question-mode-btn:hover:not(:disabled) { background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-gen-question-mode-btn:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-question-mode-btn:disabled { opacity: .5; cursor: default; }
.md-gen-manual-btn {
  min-height: 26px;
  padding: 2px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.md-gen-manual-btn:hover:not(:disabled) { border-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-manual-btn:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-manual-btn:disabled { opacity: .5; cursor: default; }
.md-gen-manual-single { margin: 6px 0 0 64px; }
.md-gen-manual-single-btn { min-height: 24px; padding: 2px 8px; font-size: 12px; }
.md-gen-mode-card {
  margin: 12px 0 0 64px;
  padding: 12px 16px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 10px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 13px;
  line-height: 1.6;
}
.md-gen-mode-card-title { margin: 0 0 12px; }
.md-gen-mode-card-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.md-gen-qc, .md-gen-qf, .md-gen-qart { min-width: min(100%, 420px); font-size: 13px; line-height: 1.6; }
.md-gen-qc-title { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
.md-gen-qc-hint { margin: 0 0 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-qc-list, .md-gen-qc-summary-list { margin: 0; padding-left: 20px; }
.md-gen-qc-row { display: flex; align-items: flex-start; gap: 8px; margin: 8px 0; padding: 0; }
.md-gen-qc-check { flex: none; padding-top: 6px; }
.md-gen-qc-input {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  resize: vertical;
  padding: 4px 8px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
}
.md-gen-qc-input:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-qc-input:disabled { opacity: .6; }
.md-gen-qc-error { margin: 8px 0 0; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); font-size: 12px; }
.md-gen-qc-actions, .md-gen-qf-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.md-gen-qc-topic {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 8px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
}
.md-gen-qc-topic-hint { margin: 0 0 8px; }
.md-gen-qc-topic-field { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-qc-topic-select {
  min-width: 0;
  max-width: 100%;
  min-height: 28px;
  padding: 2px 6px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 12px;
}
.md-gen-qc-topic-select:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-qc-topic .md-gen-qc-actions { margin-top: 0; }
.md-gen-qc.is-collapsed { padding: 0; }
.md-gen-qc-summary { margin-top: 4px; font-size: 12px; }
.md-gen-qc-summary > summary { cursor: pointer; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-qc-summary-list { margin-top: 8px; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); }
.md-gen-qf-text { margin: 0; }
.md-gen-qf-detail { margin: 8px 0 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-qart { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: min(100%, 360px); }
.md-gen-qart-text { min-width: 0; }
.md-gen-qart-title { margin: 0 0 4px; font-weight: 600; }
.md-gen-qart-meta { margin: 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; overflow-wrap: anywhere; }
.md-gen-qart-open { flex: none; text-decoration: none; }
.md-gen-qart.is-error { display: block; }
.md-gen-qart-working { margin: 0; color: var(--pdf-text-sub, var(--dsw-alias-label-secondary)); font-size: 12px; }
.md-gen-doctabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 8px 16px;
  overflow-x: auto;
  border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
}
.md-gen-doctab {
  flex: 0 1 auto;
  max-width: 240px;
  min-height: 28px;
  padding: 4px 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.md-gen-doctab.is-on { border-color: var(--pdf-accent, var(--dsw-alias-brand-primary)); background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-doctab:hover { background: var(--pdf-surface, var(--dsw-alias-bg-layer-2)); }
.md-gen-doctab:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-doctab-group {
  display: inline-flex;
  align-items: stretch;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  border-radius: 6px;
  background: transparent;
  overflow: hidden;
}
.md-gen-doctab-group.is-on {
  border-color: var(--pdf-accent, var(--dsw-alias-brand-primary));
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}
.md-gen-doctab-group .md-gen-doctab { flex: 0 1 auto; min-width: 0; max-width: 220px; border: 0; border-radius: 0; background: transparent; }
.md-gen-doctab-group .md-gen-doctab.is-on { background: transparent; }
.md-gen-doctab-group:focus-within { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.md-gen-doctab-group .md-gen-doctab:focus-visible { outline: none; }
.md-gen-doctab-remove {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  padding: 0;
  border: 0;
  border-left: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  background: transparent;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.md-gen-doctab-remove:hover:not(:disabled) { color: var(--pdf-text, var(--dsw-alias-label-primary)); background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); }
.md-gen-doctab-remove:disabled { opacity: .45; cursor: default; }
.md-gen-doctab-remove:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: -2px; }
.md-gen-docview { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 16px; }
.md-gen-docview-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex: none; }
.md-gen-docview-title { margin: 0; min-width: 0; flex: 1 1 200px; overflow-wrap: anywhere; font-size: 18px; font-weight: 600; line-height: 1.4; }
.md-gen-doc-rename-form { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex: 1 1 100%; }
.md-gen-doc-rename-input { flex: 1 1 200px; min-width: 0; }
.md-gen-doc-confirm { padding: 8px 12px; border: 1px solid var(--pdf-danger, var(--dsw-alias-state-error-primary)); border-radius: 6px; background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)); color: var(--pdf-text, var(--dsw-alias-label-primary)); font-size: 13px; }
.md-gen-doc-confirm p { margin: 0 0 8px; }
.md-gen-doc-confirm-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.md-gen-doc-error { margin: 0; color: var(--pdf-danger, var(--dsw-alias-state-error-primary)); font-size: 12px; }
.md-gen-doc-frame { flex: 1 1 auto; width: 100%; min-height: 0; display: block; border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--pdf-bg, var(--dsw-alias-bg-base)); }
.md-gen-feedback-sent { display: flex; flex-direction: column; gap: 6px; }
.md-gen-feedback-quote { padding: 2px 6px; border-left: 2px solid currentColor; font-size: 12px; opacity: .8; }
.md-gen-feedback-text { white-space: pre-wrap; }

/* ── G3 PDF embed: isolated in-column attachment reader ───────────────── */
.md-gen-pdfview {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
}
.md-gen-pdfhead {
  flex: none;
  display: flex;
  align-items: center;
  min-width: 0;
  padding: 8px 16px;
  border-bottom: 1px solid var(--pdf-hairline, var(--dsw-alias-border-l2));
}
.md-gen-pdfname {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}
.md-gen-pdfbar {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
}
.md-gen-pdfnav, .md-gen-pdfzoom { display: flex; align-items: center; gap: 4px; }
.md-gen-pdfbar .md-gen-btn { min-height: 30px; padding: 4px 8px; font-size: 12px; }
.md-gen-pdf-status, .md-gen-pdf-zoom-value {
  min-width: 64px;
  text-align: center;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.md-gen-pdf-zoom-value { min-width: 48px; }
.md-gen-pdf-external { margin-left: auto; text-decoration: none; }
.md-gen-pdfstate {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 13px;
  line-height: 1.7;
  text-align: center;
}
.md-gen-pdfstate.is-error { color: var(--pdf-text, var(--dsw-alias-label-primary)); }
.md-gen-pdf-error-text { margin: 0; max-width: 64ch; overflow-wrap: anywhere; }
.md-gen-pdf-error-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; }
.md-gen-pdfscroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 16px 16px 24px;
  background: var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1));
  overscroll-behavior: contain;
}
.md-gen-pdfscroll:focus-visible { outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary)); outline-offset: -2px; }
.md-gen-pdfpages { display: flex; flex-direction: column; align-items: center; gap: 12px; min-width: min-content; }
.md-gen-pdf-page {
  position: relative;
  flex: none;
  overflow: hidden;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
  box-shadow: var(--pdf-shadow, var(--dsw-elevation-soft));
}
.md-gen-pdf-canvas { display: block; max-width: none; }
.md-gen-pdf-page-wait, .md-gen-pdf-page-error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
}
.md-gen-pdf-page-error {
  background: var(--pdf-bg, var(--dsw-alias-bg-base));
  color: var(--pdf-danger, var(--dsw-alias-state-error-primary));
}

/* ── Shelf entry: the heat-map paper cover with only the illustration swapped ── */
.md-gen-shelf-tile:focus-visible {
  outline: 2px solid var(--pdf-accent, var(--dsw-alias-brand-primary));
  outline-offset: 2px;
}
.md-gen-shelf-tile-title {
  position: absolute;
  left: 12%;
  right: 12%;
  top: 14%;
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", ui-serif, serif;
  font-size: 15px;
  line-height: 1.35;
  color: var(--pdf-text, var(--dsw-alias-label-primary));
}
.md-gen-shelf-tile-art {
  position: absolute;
  left: 15%;
  right: 15%;
  bottom: 14%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.md-gen-shelf-tile-bubbles {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.md-gen-shelf-tile-bubble {
  box-sizing: border-box;
  min-height: 22px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 7px 9px;
  border: 1px solid var(--pdf-border, var(--dsw-alias-border-l2));
}
.md-gen-shelf-tile-bubble.is-in {
  align-self: flex-start;
  width: 64%;
  border-radius: 10px 10px 10px 3px;
  background: var(--pdf-surface, var(--dsw-alias-bg-layer-2));
}
.md-gen-shelf-tile-bubble.is-out {
  align-self: flex-end;
  width: 70%;
  padding: 8px 10px;
  border-color: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 38%, var(--pdf-border, var(--dsw-alias-border-l2)));
  border-radius: 10px 10px 3px 10px;
  background: color-mix(in srgb, var(--pdf-accent, var(--dsw-alias-brand-primary)) 14%, var(--pdf-surface, var(--dsw-alias-bg-layer-2)));
  color: var(--pdf-accent, var(--dsw-alias-brand-primary));
}
.md-gen-shelf-tile-dots { display: flex; align-items: center; gap: 4px; }
.md-gen-shelf-tile-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
}
.md-gen-shelf-tile-line {
  display: block;
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: currentColor;
  opacity: .85;
}
.md-gen-shelf-tile-line.is-short { width: 62%; opacity: .62; }
.md-gen-shelf-tile-sub {
  display: block;
  margin-top: 8px;
  color: var(--pdf-text-sub, var(--dsw-alias-label-secondary));
  font-size: 12px;
  line-height: 1.5;
}
/* The cover follows the shelf's dark paper; its chat marks use the same FLUX
   night-school lime/ink values as the general chat bubbles they preview. */
body[data-ds-dark-theme] .md-gen-shelf-tile-bubble.is-in {
  border-color: #3e5644;
  background: #17241d;
}
body[data-ds-dark-theme] .md-gen-shelf-tile-bubble.is-out {
  border-color: #cbd9a0;
  background: #dce9a0;
  color: #17231e;
}
body[data-ds-dark-theme] .md-gen-shelf-tile-dot { background: #9caea0; }
`
