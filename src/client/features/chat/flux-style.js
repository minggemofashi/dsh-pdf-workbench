/**
 * FLUX chat surfaces, scoped to the chat pane.
 *
 * The stylesheet is appended to the plugin's one stylesheet in app/theme.js.
 * Every selector lives under `.md-chat-pane.md-flux`, so the paper palette,
 * the square rails, the hard shadows and the entrance motion never reach the
 * reader, notes, settings or the host shell. Light is the default; the host's
 * existing dark marker switches the same token names.
 *
 * @module dsh-pdf-workbench/client/features/chat/flux-style
 */

export const FLUX_CHAT_CSS = `
/* ==========================================================================
   FLUX chat pane. Paper, ink and the brand blue; the chrome belongs to the
   host, so only the pane itself is painted here.
   ========================================================================== */
.md-chat-pane.md-flux {
  --flux-paper: #f4f4f1;
  --flux-surface: #ffffff;
  --flux-ink: #0d1015;
  --flux-ink-2: #29303a;
  --flux-muted: #626b76;
  --flux-line: #d5dad4;
  --flux-line-soft: #e0e4de;
  --flux-line-strong: #aeb5ae;
  --flux-blue: #4d6bfe;
  --flux-solid: #4662f0;
  --flux-blue-dark: #304ad7;
  --flux-blue-wash: #edf0ff;
  --flux-on-blue: #ffffff;
  --flux-user-ink: #ffffff;
  --flux-user-border: #304ad7;
  --flux-danger: #bb3d46;
  --flux-msg-rule: #d3d8d2;
  --flux-answer-rule: #0d1015;
  --flux-scroll-thumb: #b9c0b8;
  --flux-composer-bg: #ffffff;
  --flux-composer-border: #0d1015;
  --flux-composer-shadow: 5px 5px 0 #0d1015;
  --flux-send-disabled-bg: #e9ebe7;
  --flux-send-disabled-border: #d4d8d2;
  --flux-send-disabled-ink: #8b9492;
  --flux-artifact-bg: #ffffff;
  --flux-artifact-hover: #fbfbff;
  --flux-artifact-border: #0d1015;
  --flux-artifact-type-bg: #0d1015;
  --flux-artifact-type-border: transparent;
  --flux-artifact-type-ink: #ffffff;
  --flux-artifact-type-small: #9ba5b2;
  --flux-progress-track: #d7dcd6;
  --flux-sans: "Noto Sans SC", "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif;
  --flux-display: "Bahnschrift", "Noto Sans SC", "Microsoft YaHei UI", "Segoe UI", sans-serif;
  --flux-mono: "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  --flux-ease: cubic-bezier(.18, .9, .24, 1);
  --flux-tag-cut: polygon(0 0, calc(100% - 11px) 0, 100% 11px, 100% 100%, 0 100%);
  /* The chat's own children still read the plugin's --pdf-* names. Re-point
     them on this element only, so inline styles and shared widgets follow
     FLUX without repainting any other pane. */
  --pdf-bg: var(--flux-paper);
  --pdf-bg-sub: var(--flux-surface);
  --pdf-surface: var(--flux-surface);
  --pdf-border: var(--flux-line);
  --pdf-border-strong: var(--flux-line-strong);
  --pdf-text: var(--flux-ink);
  --pdf-text-sub: var(--flux-muted);
  --pdf-accent: var(--flux-blue);
  --pdf-danger: var(--flux-danger);
  --pdf-shadow: none;
  --pdf-radius: 3px;
  --pdf-paper: var(--flux-paper);
  --pdf-hairline: var(--flux-line);
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 0;
  gap: 0;
  overflow: hidden;
  box-sizing: border-box;
  container-type: inline-size;
  container-name: fluxchat;
  color-scheme: light;
  background: var(--flux-paper);
  color: var(--flux-ink);
  font-family: var(--flux-sans);
  font-size: 14px;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .md-chat-pane.md-flux {
  /* Night-proof "夜校样": the notebook's ink-green paper / cards, ivory text
     and soft lime accent, not a second neutral-blue theme. Token names are
     historical and stay stable for every rule and inline widget below. */
  --flux-paper: #101a15;
  --flux-surface: #17241d;
  --flux-ink: #f1f4e7;
  --flux-ink-2: #e5ecdf;
  --flux-muted: #9caea0;
  --flux-line: rgba(220, 233, 160, .19);
  --flux-line-soft: rgba(220, 233, 160, .12);
  --flux-line-strong: rgba(220, 233, 160, .34);
  --flux-blue: #dce9a0;
  --flux-solid: #dce9a0;
  --flux-blue-dark: #cbd9a0;
  --flux-blue-wash: rgba(220, 233, 160, .10);
  --flux-on-blue: #17231e;
  --flux-user-ink: #17231e;
  --flux-user-border: #b9cb7d;
  --flux-danger: #ff929a;
  --flux-msg-rule: rgba(220, 233, 160, .15);
  --flux-answer-rule: #607b69;
  --flux-scroll-thumb: #526f5c;
  --flux-composer-bg: #17241d;
  --flux-composer-border: #3e5644;
  --flux-composer-shadow: 5px 5px 0 #070d0a;
  --flux-send-disabled-bg: #1b2b21;
  --flux-send-disabled-border: #304536;
  --flux-send-disabled-ink: #7e9e90;
  --flux-artifact-bg: #17241d;
  --flux-artifact-hover: #1c2d23;
  --flux-artifact-border: #3e5644;
  --flux-artifact-type-bg: #0b130f;
  --flux-artifact-type-border: #314638;
  --flux-artifact-type-ink: #f1f4e7;
  --flux-artifact-type-small: #9caea0;
  --flux-progress-track: #263b2e;
  color-scheme: dark;
}
.md-chat-pane.md-flux *,
.md-chat-pane.md-flux *::before,
.md-chat-pane.md-flux *::after { box-sizing: border-box; }
.md-chat-pane.md-flux ::selection { background: var(--flux-blue); color: var(--flux-on-blue); }
.md-chat-pane.md-flux button,
.md-chat-pane.md-flux select,
.md-chat-pane.md-flux textarea { font-family: inherit; }
.md-chat-pane.md-flux :is(button, select, textarea, a):focus-visible {
  outline: 2px solid var(--flux-blue);
  outline-offset: 2px;
}

/* ── Context rail: real chapter number, real chapter / target / session ── */
.md-chat-pane.md-flux .md-flux-context {
  flex: none;
  min-height: 60px;
  display: flex;
  align-items: stretch;
  background: var(--flux-surface);
  border-bottom: 1.5px solid var(--flux-ink);
  position: relative;
  z-index: 35;
}
.md-chat-pane.md-flux .md-flux-index {
  flex: none;
  width: 74px;
  margin-left: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  line-height: 1;
}
.md-chat-pane.md-flux .md-flux-index strong {
  font-family: var(--flux-display);
  font-size: 29px;
  line-height: 1;
  font-weight: 800;
  letter-spacing: -.04em;
}
.md-chat-pane.md-flux .md-flux-index small {
  margin-top: 4px;
  font-family: var(--flux-mono);
  font-size: 6.5px;
  line-height: 1.3;
  letter-spacing: .14em;
  opacity: .82;
}
.md-chat-pane.md-flux .md-flux-fields {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: stretch;
}
.md-chat-pane.md-flux .md-flux-field {
  position: relative;
  min-width: 0;
  padding: 9px 22px 8px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  border-right: 1px solid var(--flux-line-soft);
}
.md-chat-pane.md-flux .md-flux-chapter-field { flex: 1.45 1 190px; }
.md-chat-pane.md-flux .md-flux-reference-field { flex: .75 1 130px; }
.md-chat-pane.md-flux .md-flux-field-label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-family: var(--flux-mono);
  font-size: 8px;
  line-height: 1.5;
  font-weight: 600;
  letter-spacing: .08em;
  color: var(--flux-muted);
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-field-label b {
  font-weight: 700;
  color: var(--flux-blue-dark);
}
.md-chat-pane.md-flux .md-flux-select-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  min-width: 0;
  min-height: 26px;
  margin: 0;
  padding: 1px 20px 1px 0;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: var(--flux-ink);
  font-family: var(--flux-sans);
  font-size: 12.5px;
  line-height: 1.45;
  font-weight: 700;
  text-overflow: ellipsis;
  cursor: pointer;
}
.md-chat-pane.md-flux .md-flux-select:focus,
.md-chat-pane.md-flux .md-flux-select:focus-visible { outline: 2px solid var(--flux-blue); outline-offset: 1px; }
.md-chat-pane.md-flux .md-flux-select option { color: #0d1015; background: #ffffff; }
body[data-ds-dark-theme] .md-chat-pane.md-flux .md-flux-select option { color: #e5ecdf; background: #17241d; }
.md-chat-pane.md-flux .md-flux-static-value {
  min-width: 0;
  min-height: 26px;
  display: flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--flux-ink);
  font-size: 12.5px;
  line-height: 1.45;
  font-weight: 700;
}
.md-chat-pane.md-flux .md-flux-caret {
  position: absolute;
  right: 1px;
  top: 50%;
  transform: translateY(-52%);
  pointer-events: none;
  color: var(--flux-muted);
  font-size: 10px;
  line-height: 1;
}
.md-chat-pane.md-flux .md-flux-session-field {
  flex: 1 1 180px;
  min-width: 0;
  padding: 9px 22px 8px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: stretch;
  gap: 1px;
  border: 0;
  background: transparent;
  color: var(--flux-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background .16s ease;
}
.md-chat-pane.md-flux .md-flux-session-field:hover { background: var(--flux-blue-wash); }
.md-chat-pane.md-flux .md-flux-session-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 26px;
}
.md-chat-pane.md-flux .md-flux-session-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--flux-ink);
  font-size: 12.5px;
  line-height: 1.45;
  font-weight: 700;
}
.md-chat-pane.md-flux .md-flux-session-caret {
  flex: none;
  color: var(--flux-muted);
  font-size: 10px;
  line-height: 1;
}

/* ── Active thread: the real book chapter, not a fixed exercise title ── */
.md-chat-pane.md-flux .md-flux-thread {
  flex: none;
  width: 100%;
  max-width: 954px;
  margin: 0 auto;
  padding: 19px 27px 9px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
}
.md-chat-pane.md-flux .md-flux-thread-copy { min-width: 0; }
.md-chat-pane.md-flux .md-flux-kicker {
  margin: 0 0 3px;
  display: flex;
  align-items: center;
  gap: 7px;
  font-family: var(--flux-mono);
  font-size: 8.5px;
  line-height: 1.5;
  font-weight: 600;
  letter-spacing: .09em;
  color: var(--flux-blue-dark);
  text-transform: uppercase;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-kicker::before {
  content: "";
  flex: none;
  width: 16px;
  height: 2px;
  background: var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-title {
  margin: 0;
  color: var(--flux-ink);
  font-family: var(--flux-sans);
  font-size: clamp(25px, 3.2cqi, 34px);
  line-height: 1.25;
  font-weight: 800;
  letter-spacing: -.035em;
  overflow-wrap: anywhere;
}
.md-chat-pane.md-flux .md-flux-mode-tag {
  flex: none;
  padding: 4px 8px;
  border: 1px solid var(--flux-line-strong);
  border-radius: 2px;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  font-family: var(--flux-sans);
  font-size: 10px;
  line-height: 1.5;
  font-weight: 700;
  letter-spacing: .06em;
  white-space: nowrap;
}

/* ── Notices and status rows ─────────────────────────────────────────── */
.md-chat-pane.md-flux .md-flux-notice {
  flex: none;
  width: calc(100% - 56px);
  max-width: 900px;
  margin: 8px auto 0;
  padding: 7px 11px;
  border-left: 3px solid var(--flux-line-strong);
  background: var(--flux-surface);
  color: var(--flux-muted);
  font-size: 12px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.md-chat-pane.md-flux .md-flux-notice.is-error {
  border-left-color: var(--flux-danger);
  color: var(--flux-danger);
}
.md-chat-pane.md-flux .md-flux-more {
  flex: none;
  width: 100%;
  max-width: 900px;
  margin: 7px auto 0;
  padding: 0 28px;
  color: var(--flux-muted);
  font-size: 12px;
  line-height: 1.6;
}

/* ── Conversation canvas / stream ────────────────────────────────────── */
.md-chat-pane.md-flux .md-flux-log {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 28px;
  box-sizing: border-box;
}
.md-chat-pane.md-flux .md-flux-stream {
  width: 100%;
  /* 900px reading column + 12px inside each edge, so the artifact's blue
     hard shadow (up to 7px on hover) and a 2px focus ring are not clipped by
     the scrollport itself. */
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
  scrollbar-color: var(--flux-scroll-thumb) transparent;
}
.md-chat-pane.md-flux .md-flux-stream::-webkit-scrollbar { width: 8px; }
.md-chat-pane.md-flux .md-flux-stream::-webkit-scrollbar-thumb {
  background: var(--flux-scroll-thumb);
  border: 2px solid var(--flux-paper);
  border-radius: 0;
}
.md-chat-pane.md-flux .md-flux-entry {
  flex: none;
  min-width: 0;
  margin: 0;
  padding: 0;
}
.md-chat-pane.md-flux .md-flux-empty {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 12px;
  color: var(--flux-muted);
  font-size: 13px;
  line-height: 1.75;
  text-align: center;
}
.md-chat-pane.md-flux .md-flux-log-resize {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 8px;
  z-index: 5;
  cursor: row-resize;
  touch-action: none;
}
/* Hover draws only a 2px hairline through the 8px invisible drag target;
   the legacy unpainted hit area never becomes a full-width grey band. */
.md-chat-pane.md-flux .md-flux-log-resize:hover {
  background: linear-gradient(to bottom, transparent 3px, var(--flux-line-strong) 3px, var(--flux-line-strong) 5px, transparent 5px);
}

/* ── Messages: no assistant shells; one blue cut-corner user block ────── */
.md-chat-pane.md-flux .md-flux-msg {
  --flux-delay: 0ms;
  position: relative;
  display: grid;
  align-items: start;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-msg.is-assistant {
  grid-template-columns: 58px minmax(0, 1fr);
  column-gap: 6px;
  padding-top: 17px;
  margin-bottom: 20px;
  border-top: 1px solid var(--flux-msg-rule);
}
.md-chat-pane.md-flux .md-flux-msg.is-assistant.is-answer {
  padding-top: 18px;
  border-top: 2px solid var(--flux-answer-rule);
}
.md-chat-pane.md-flux .md-flux-msg.is-user {
  grid-template-columns: minmax(0, 1fr) 58px;
  column-gap: 6px;
  justify-items: end;
  margin: 5px 0 21px;
}
.md-chat-pane.md-flux .md-flux-msg.is-cue {
  display: block;
  padding-top: 16px;
  margin-bottom: 20px;
  border-top: 1px solid var(--flux-msg-rule);
}
.md-chat-pane.md-flux .md-flux-rail {
  min-width: 0;
  padding-top: 3px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-rail {
  align-items: flex-end;
  padding-top: 4px;
}
.md-chat-pane.md-flux .md-flux-code {
  font-family: var(--flux-mono);
  font-size: 8px;
  line-height: 1.4;
  font-weight: 700;
  letter-spacing: .06em;
  color: var(--flux-blue-dark);
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-rail-line {
  width: 18px;
  height: 2px;
  background: var(--flux-ink);
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-rail-line { background: var(--flux-blue); }
.md-chat-pane.md-flux .md-flux-body {
  min-width: 0;
  max-width: 100%;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-body {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.md-chat-pane.md-flux .md-flux-bubble {
  position: relative;
  max-width: 100%;
  min-width: 0;
  color: var(--flux-ink);
}
.md-chat-pane.md-flux .md-flux-msg.is-assistant .md-flux-bubble {
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
}
.md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-bubble { padding-left: 30px; }
.md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-done {
  position: absolute;
  left: 0;
  top: 3px;
  display: inline-grid;
  place-items: center;
  width: 21px;
  height: 21px;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  border-radius: 2px;
  font-family: var(--flux-display);
  font-size: 14px;
  line-height: 1;
  font-weight: 800;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-bubble {
  width: fit-content;
  max-width: 100%;
  padding: 11px 18px 12px;
  border: 1px solid var(--flux-user-border);
  border-radius: 0;
  background: var(--flux-solid);
  color: var(--flux-user-ink);
  clip-path: var(--flux-tag-cut);
}
.md-chat-pane.md-flux .md-flux-copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  color: var(--flux-ink-2);
  font-size: 15.5px;
  line-height: 1.82;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-copy {
  color: var(--flux-ink-2);
  font-size: 16px;
  line-height: 1.85;
  text-wrap: pretty;
}
.md-chat-pane.md-flux .md-flux-copy > p { margin: 0; }
.md-chat-pane.md-flux .md-flux-msg.is-assistant .md-flux-copy > p + p {
  padding-top: 12px;
  border-top: 1px solid var(--flux-msg-rule);
}
.md-chat-pane.md-flux .md-flux-copy strong {
  color: var(--flux-ink);
  font-weight: 750;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy {
  display: block;
  color: inherit;
  font-size: 15px;
  line-height: 1.68;
  font-weight: 650;
  letter-spacing: .01em;
  white-space: pre-wrap;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy * {
  color: inherit !important;
  border-color: color-mix(in srgb, var(--flux-user-ink) 45%, transparent) !important;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy a { text-decoration: underline; text-underline-offset: 2px; }
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy code,
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy pre {
  background: color-mix(in srgb, var(--flux-ink) 20%, transparent) !important;
}
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy::selection,
.md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy *::selection {
  background: var(--flux-user-ink);
  color: var(--flux-solid);
}
.md-chat-pane.md-flux .md-flux-streaming-text { display: block; white-space: pre-wrap; }
.md-chat-pane.md-flux .md-flux-msg.is-cue .md-flux-copy { display: block; }

/* A real produced file is the one heavy functional block in an answer. */
.md-chat-pane.md-flux .md-flux-artifact {
  position: relative;
  display: grid;
  grid-template-columns: 49px minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-width: 0;
  margin-top: 10px;
  padding: 11px 12px;
  border: 1.5px solid var(--flux-artifact-border);
  border-radius: 3px;
  background: var(--flux-artifact-bg);
  color: var(--flux-ink);
  text-align: left;
  cursor: pointer;
  box-shadow: 5px 5px 0 var(--flux-blue);
  transition: transform .18s var(--flux-ease), box-shadow .18s var(--flux-ease), background .18s ease;
}
.md-chat-pane.md-flux .md-flux-artifact:hover:not(:disabled) {
  transform: translate(-2px, -2px);
  border-color: var(--flux-artifact-border);
  background: var(--flux-artifact-hover);
  color: var(--flux-ink);
  box-shadow: 7px 7px 0 var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-artifact:active:not(:disabled) {
  transform: translate(2px, 2px);
  box-shadow: 1px 1px 0 var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-artifact-type {
  width: 49px;
  height: 49px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border: 1px solid var(--flux-artifact-type-border);
  border-radius: 2px;
  background: var(--flux-artifact-type-bg);
  color: var(--flux-artifact-type-ink);
  line-height: 1;
}
.md-chat-pane.md-flux .md-flux-artifact-type small {
  font-family: var(--flux-mono);
  font-size: 6.5px;
  line-height: 1.2;
  letter-spacing: .1em;
  color: var(--flux-artifact-type-small);
}
.md-chat-pane.md-flux .md-flux-artifact-type strong {
  font-family: var(--flux-display);
  font-size: 15px;
  line-height: 1.15;
  font-weight: 800;
  letter-spacing: .02em;
  color: var(--flux-artifact-type-ink);
}
.md-chat-pane.md-flux .md-flux-artifact-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.md-chat-pane.md-flux .md-flux-artifact-kicker {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: var(--flux-mono);
  font-size: 8px;
  line-height: 1.4;
  font-weight: 600;
  letter-spacing: .07em;
  color: var(--flux-blue-dark);
}
.md-chat-pane.md-flux .md-flux-artifact-kicker::before {
  content: "";
  flex: none;
  width: 14px;
  height: 1px;
  background: var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-artifact-name {
  color: var(--flux-ink);
  font-size: 13px;
  line-height: 1.55;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.md-chat-pane.md-flux .md-flux-artifact-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 11px 0 13px;
  border: 1px solid var(--flux-blue-dark);
  border-radius: 2px;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  font-size: 12px;
  line-height: 1;
  font-weight: 700;
  white-space: nowrap;
  transition: background .18s ease, border-color .18s ease, color .18s ease;
}
.md-chat-pane.md-flux .md-flux-artifact-arrow {
  font-family: var(--flux-mono);
  font-size: 13px;
  transition: transform .18s var(--flux-ease);
}
.md-chat-pane.md-flux .md-flux-artifact:hover .md-flux-artifact-action {
  background: var(--flux-ink);
  border-color: var(--flux-ink);
  color: var(--flux-paper);
}
.md-chat-pane.md-flux .md-flux-artifact:hover .md-flux-artifact-arrow { transform: translate(2px, -2px); }

/* Typing row from the real pending state. */
.md-chat-pane.md-flux .md-flux-typing {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-height: 24px;
  color: var(--flux-muted);
  font-size: 12px;
  line-height: 1.5;
}
.md-chat-pane.md-flux .md-flux-typing-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--flux-blue);
  animation: pdfdeskFluxTyping .86s ease-in-out infinite;
}
.md-chat-pane.md-flux .md-flux-typing-dot:nth-child(2) { animation-delay: .12s; opacity: .65; }
.md-chat-pane.md-flux .md-flux-typing-dot:nth-child(3) { animation-delay: .24s; opacity: .38; }
.md-chat-pane.md-flux .md-flux-typing-label { margin-left: 3px; color: var(--flux-muted); font-size: 12px; }

/* Real action rows under an answer: quiet, aligned with the answer column. */
.md-chat-pane.md-flux .md-flux-extras {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
  max-width: calc(100% - 64px);
  margin: 8px 0 0 64px;
  box-sizing: border-box;
}
.md-chat-pane.md-flux .md-flux-extras > * {
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding-left: 0;
}
.md-chat-pane.md-flux .md-flux-extras .md-btn {
  min-height: 28px;
  padding: 3px 9px;
  border: 1px solid var(--flux-line-strong);
  border-radius: 3px;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  font-size: 11.5px;
  line-height: 1.4;
  font-weight: 650;
}
.md-chat-pane.md-flux .md-flux-extras .md-btn:hover:not(:disabled) {
  border-color: var(--flux-ink);
  background: var(--flux-ink);
  color: var(--flux-paper);
  transform: translateY(-1px);
}
.md-chat-pane.md-flux .md-flux-extras .md-btn-ghost {
  border-color: var(--flux-line-strong);
  background: transparent;
}
.md-chat-pane.md-flux .md-concept-action { gap: 6px; }
.md-chat-pane.md-flux .md-concept-prompt { color: var(--flux-muted); font-size: 11.5px; }
.md-chat-pane.md-flux .md-concept-item,
.md-chat-pane.md-flux .md-concept-chip,
.md-chat-pane.md-flux .md-concept-add {
  border-radius: 3px;
  font-size: 11.5px;
}
.md-chat-pane.md-flux .md-concept-item { background: var(--flux-surface); }
.md-chat-pane.md-flux .md-chat-income,
.md-chat-pane.md-flux .md-chat-answer-card,
.md-chat-pane.md-flux .md-chat-answer-solutions { padding-left: 0; }
.md-chat-pane.md-flux .md-chat-answer-solutions { align-items: center; }

/* The real prefix gate becomes one FLUX sheet, not an empty decorative CTA. */
.md-chat-pane.md-flux .md-flux-prefix {
  width: 100%;
  margin: 28px 0 20px;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
  list-style: none;
}
.md-chat-pane.md-flux .md-flux-prefix.is-center { margin: auto; }
.md-chat-pane.md-flux .md-flux-prefix-card {
  width: 100%;
  max-width: 540px;
  padding: 26px 28px 25px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  border: 1.5px solid var(--flux-ink);
  border-radius: 3px;
  background: var(--flux-surface);
  box-shadow: 6px 6px 0 var(--flux-blue);
  color: var(--flux-ink);
  text-align: left;
}
.md-chat-pane.md-flux .md-flux-prefix-card > strong {
  font-size: 20px;
  line-height: 1.45;
  font-weight: 800;
  letter-spacing: -.02em;
}
.md-chat-pane.md-flux .md-flux-prefix-card > p {
  margin: 0;
  color: var(--flux-ink-2);
  font-size: 13px;
  line-height: 1.75;
}
.md-chat-pane.md-flux .md-flux-prefix-card > p + p { color: var(--flux-muted); font-size: 12px; }
.md-chat-pane.md-flux .md-flux-prefix-card .md-flux-notice {
  width: 100%;
  margin: 4px 0 0;
}
.md-chat-pane.md-flux .md-flux-prefix-card .md-btn-primary {
  margin-top: 8px;
  min-height: 36px;
  padding: 0 14px;
  border: 1.5px solid var(--flux-blue-dark);
  border-radius: 3px;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  box-shadow: 3px 3px 0 var(--flux-ink);
  font-size: 12px;
  font-weight: 700;
}

/* ── Command composer ─────────────────────────────────────────────────── */
.md-chat-pane.md-flux .md-flux-composer {
  flex: none;
  position: relative;
  z-index: 30;
  padding: 5px 28px 14px;
  background: var(--flux-paper);
}
.md-chat-pane.md-flux .md-flux-composer-inner {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-tools {
  min-height: 32px;
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-tools-label {
  margin-right: 2px;
  color: var(--flux-muted);
  font-size: 11px;
  line-height: 1.5;
  font-weight: 700;
  letter-spacing: .02em;
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-tools .md-chat-chip,
.md-chat-pane.md-flux .md-flux-tools button.md-chat-mode-select {
  box-sizing: border-box;
  height: 31px;
  max-width: 100%;
  min-width: 0;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid var(--flux-line-strong);
  border-radius: 3px;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  font-family: var(--flux-sans);
  font-size: 11.5px;
  line-height: 1;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease, color .16s ease, transform .16s ease;
}
.md-chat-pane.md-flux .md-flux-tools .md-chat-chip:hover:not(:disabled),
.md-chat-pane.md-flux .md-flux-tools button.md-chat-mode-select:hover:not(:disabled) {
  border-color: var(--flux-ink);
  background: var(--flux-surface);
  color: var(--flux-ink);
  transform: translateY(-1px);
}
.md-chat-pane.md-flux .md-flux-tools .md-chat-chip:disabled,
.md-chat-pane.md-flux .md-flux-tools button.md-chat-mode-select:disabled { opacity: .5; cursor: not-allowed; }
.md-chat-pane.md-flux .md-flux-tools .md-chat-chip[aria-expanded="true"],
.md-chat-pane.md-flux .md-flux-tools button.md-chat-mode-select[aria-expanded="true"] {
  border-color: var(--flux-blue);
  color: var(--flux-blue-dark);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--flux-blue) 16%, transparent);
}
.md-chat-pane.md-flux .md-chat-model-wrap { min-width: 0; max-width: 100%; }
.md-chat-pane.md-flux .md-chat-chip-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-attachments-wrap { margin-bottom: 8px; min-width: 0; }
.md-chat-pane.md-flux .md-flux-attachments .md-chat-chip {
  border: 1px solid var(--flux-line-strong);
  border-radius: 3px;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  font-size: 11.5px;
  line-height: 1.5;
}
.md-chat-pane.md-flux .md-flux-attachments .md-chat-chip:hover {
  border-color: var(--flux-ink);
  color: var(--flux-ink);
}
.md-chat-pane.md-flux .md-flux-quote summary { color: var(--flux-muted); font-size: 11.5px; }
.md-chat-pane.md-flux .md-chat-attachment-quote { color: var(--flux-muted); }
.md-chat-pane.md-flux .md-flux-user-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-box {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  padding: 9px 9px 9px 17px;
  border: 1.5px solid var(--flux-composer-border);
  border-radius: 4px;
  background: var(--flux-composer-bg);
  box-shadow: var(--flux-composer-shadow);
  transition: border-color .18s ease, box-shadow .18s ease;
}
.md-chat-pane.md-flux .md-flux-box:focus-within {
  border-color: var(--flux-blue);
  box-shadow: 5px 5px 0 var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-input {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
  min-height: 44px;
  max-height: 140px;
  margin: 0;
  padding: 5px 0;
  display: block;
  resize: none;
  border: 0;
  border-radius: 0;
  outline: 0;
  background: transparent;
  box-shadow: none;
  color: var(--flux-ink);
  font-family: var(--flux-sans);
  font-size: 15px;
  line-height: 1.7;
  overflow-y: auto;
  scrollbar-width: thin;
}
.md-chat-pane.md-flux .md-flux-input:focus,
.md-chat-pane.md-flux .md-flux-input:focus-visible {
  outline: none;
  border: 0;
  box-shadow: none;
}
.md-chat-pane.md-flux .md-flux-input::placeholder { color: var(--flux-muted); }
.md-chat-pane.md-flux .md-flux-box > .md-btn,
.md-chat-pane.md-flux .md-flux-box > .md-flux-send {
  flex: none;
  min-height: 42px;
  padding: 0 13px;
  border: 1.5px solid var(--flux-blue-dark);
  border-radius: 3px;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  font-family: var(--flux-sans);
  font-size: 13px;
  line-height: 1;
  font-weight: 750;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: none;
  transition: background .18s ease, border-color .18s ease, color .18s ease, transform .14s ease;
}
.md-chat-pane.md-flux .md-flux-box > .md-btn:hover:not(:disabled),
.md-chat-pane.md-flux .md-flux-box > .md-flux-send:hover:not(:disabled) {
  border-color: var(--flux-ink);
  background: var(--flux-ink);
  color: var(--flux-paper);
  transform: translateY(-1px);
}
.md-chat-pane.md-flux .md-flux-box > .md-btn:disabled,
.md-chat-pane.md-flux .md-flux-box > .md-flux-send:disabled {
  border-color: var(--flux-send-disabled-border);
  background: var(--flux-send-disabled-bg);
  color: var(--flux-send-disabled-ink);
  cursor: not-allowed;
  transform: none;
}
.md-chat-pane.md-flux .md-flux-send .md-chat-send-arrow { display: inline-block; }

/* Official-parity dictation: one hollow microphone beside Send, and a compact
   capture row above the draft while the microphone is active. */
.md-chat-pane.md-flux .md-flux-voice-mic {
  flex: none;
  width: 42px;
  height: 42px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--flux-line-strong);
  border-radius: 3px;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease, color .16s ease, transform .14s ease;
}
.md-chat-pane.md-flux .md-flux-voice-mic:hover {
  border-color: var(--flux-blue);
  background: var(--flux-blue-wash);
  color: var(--flux-blue-dark);
  transform: translateY(-1px);
}
.md-chat-pane.md-flux .md-flux-voice-mic:focus-visible,
.md-chat-pane.md-flux .md-flux-voice-round:focus-visible,
.md-chat-pane.md-flux .md-flux-voice-action:focus-visible {
  outline: 2px solid var(--flux-blue);
  outline-offset: 2px;
}
.md-chat-pane.md-flux .md-flux-voice-row {
  min-height: 38px;
  margin-bottom: 8px;
  padding: 4px 8px;
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  min-width: 0;
  border: 1px solid var(--flux-line-strong);
  border-left: 3px solid var(--flux-blue);
  border-radius: 3px;
  background: var(--flux-surface);
  color: var(--flux-ink);
  font-family: var(--flux-sans);
}
.md-chat-pane.md-flux .md-flux-voice-wave {
  flex: 1 1 120px;
  width: 0;
  height: 24px;
  min-width: 24px;
  display: block;
  color: var(--flux-blue-dark);
}
.md-chat-pane.md-flux .md-flux-voice-status {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--flux-ink-2);
  font-size: 12px;
  line-height: 1.5;
}
.md-chat-pane.md-flux .md-flux-voice-round {
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--flux-line-strong);
  border-radius: 50%;
  background: var(--flux-surface);
  color: var(--flux-ink-2);
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease, color .16s ease;
}
.md-chat-pane.md-flux .md-flux-voice-round:hover {
  border-color: var(--flux-blue);
  background: var(--flux-blue-wash);
  color: var(--flux-blue-dark);
}
.md-chat-pane.md-flux .md-flux-voice-stop {
  border-color: var(--flux-solid);
  background: var(--flux-solid);
  color: var(--flux-on-blue);
}
.md-chat-pane.md-flux .md-flux-voice-stop:hover {
  border-color: var(--flux-blue-dark);
  background: var(--flux-blue-dark);
  color: var(--flux-on-blue);
}
.md-chat-pane.md-flux .md-flux-voice-action {
  flex: none;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--flux-blue-dark);
  border-radius: 3px;
  background: var(--flux-solid);
  color: var(--flux-on-blue);
  font-family: var(--flux-sans);
  font-size: 12px;
  line-height: 1;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: background .16s ease, border-color .16s ease, color .16s ease;
}
.md-chat-pane.md-flux .md-flux-voice-action:hover {
  border-color: var(--flux-ink);
  background: var(--flux-ink);
  color: var(--flux-paper);
}

/* Real status data: no invented numbers, five compact readings. */
.md-chat-pane.md-flux .md-chat-status.md-flux-telemetry {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 14px;
  width: 100%;
  min-width: 0;
  margin: 11px 0 0;
  padding: 0;
  color: var(--flux-muted);
  font-family: var(--flux-sans);
  font-size: 10.5px;
  line-height: 1.5;
  white-space: nowrap;
}
.md-chat-pane.md-flux .md-flux-stat {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-stat small { color: var(--flux-muted); font-size: 10px; }
.md-chat-pane.md-flux .md-flux-stat strong {
  color: var(--flux-ink);
  font-family: var(--flux-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: -.02em;
}
.md-chat-pane.md-flux .md-flux-stat-sep { color: var(--flux-line-strong); }
.md-chat-pane.md-flux .md-flux-telemetry .md-flux-running-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--flux-blue);
}
.md-chat-pane.md-flux .md-flux-progress {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-left: auto;
  min-width: 0;
}
.md-chat-pane.md-flux .md-flux-progress small { color: var(--flux-muted); font-size: 10px; }
.md-chat-pane.md-flux .md-flux-progress-track {
  width: 62px;
  height: 4px;
  flex: none;
  overflow: hidden;
  background: var(--flux-progress-track);
}
.md-chat-pane.md-flux .md-flux-progress-fill {
  display: block;
  height: 100%;
  background: var(--flux-blue);
  transition: width .5s var(--flux-ease);
}
.md-chat-pane.md-flux .md-flux-progress strong {
  color: var(--flux-ink);
  font-family: var(--flux-mono);
  font-size: 11px;
  font-weight: 700;
}

/* Shared controls inside the pane follow the same square, quiet vocabulary. */
.md-chat-pane.md-flux .md-btn {
  border-radius: 3px;
  font-family: var(--flux-sans);
}
.md-chat-pane.md-flux .md-chat-income .md-btn,
.md-chat-pane.md-flux .md-chat-answer-card .md-btn { font-size: 12px; }
/* Portalled surfaces live outside the pane and cannot inherit its tokens. */
.md-pane-menu.md-flux-model-menu,
.md-pane-menu.md-flux-portal-menu {
  border: 1.5px solid #0d1015;
  border-radius: 3px;
  background: #ffffff;
  color: #0d1015;
  box-shadow: 5px 5px 0 #0d1015;
}
body[data-ds-dark-theme] .md-pane-menu.md-flux-model-menu,
body[data-ds-dark-theme] .md-pane-menu.md-flux-portal-menu {
  border-color: #3e5644;
  background: #17241d;
  color: #f1f4e7;
  box-shadow: 5px 5px 0 #070d0a;
}
.md-pane-menu.md-flux-model-menu .md-chat-model-option {
  border-radius: 2px;
  color: #29303a;
}
body[data-ds-dark-theme] .md-pane-menu.md-flux-model-menu .md-chat-model-option { color: #e5ecdf; }
.md-pane-menu.md-flux-model-menu .md-chat-model-option:hover,
.md-pane-menu.md-flux-model-menu .md-chat-model-option:focus-visible { background: #edf0ff; color: #304ad7; }
.md-pane-menu.md-flux-model-menu .md-chat-model-option[aria-selected='true'] { color: #304ad7; }
body[data-ds-dark-theme] .md-pane-menu.md-flux-model-menu .md-chat-model-option:hover,
body[data-ds-dark-theme] .md-pane-menu.md-flux-model-menu .md-chat-model-option:focus-visible { background: rgba(220, 233, 160, .10); color: #dce9a0; }
body[data-ds-dark-theme] .md-pane-menu.md-flux-model-menu .md-chat-model-option[aria-selected='true'] { color: #dce9a0; }
.md-pane-menu.md-flux-portal-menu .md-fallback-row { border-radius: 2px; color: inherit; }
.md-pane-menu.md-flux-portal-menu .md-fallback-row:hover { background: rgba(77, 107, 254, .10); }
body[data-ds-dark-theme] .md-pane-menu.md-flux-portal-menu .md-fallback-row:hover { background: rgba(220, 233, 160, .10); }

/* When FLUX chat is the single main-column stage, the workspace tab strip,
   shelf/back controls and view switch stay; the hidden PDF's pager, tools and
   annotation rail stay out of its way. */
.md-reader[data-chat-stage='true'] .md-reader-tools > :not(.md-view-control),
.md-reader[data-chat-stage='true'] .md-reader-subbar,
.md-reader[data-chat-stage='true'] .md-rail-wrap,
.md-reader[data-chat-stage='true'] .md-rail-tab,
.md-reader[data-chat-stage='true'] .md-reader-note-reveal,
.md-reader[data-chat-stage='true'] .md-selection-panel { display: none !important; }

/* ── FLUX entrance motion. The negative right / bottom insets keep the
      artifact hard shadow visible while an assistant row is clipped in. ── */
@keyframes pdfdeskFluxMsgReveal { from { opacity: 0; } to { opacity: 1; } }
@keyframes pdfdeskFluxCutIn {
  0% { opacity: 0; clip-path: inset(0 100% -30px 0); transform: translate3d(-14px, 9px, 0); }
  54% { opacity: 1; clip-path: inset(0 -30px -30px 0); transform: translate3d(0, -2px, 0); }
  100% { opacity: 1; clip-path: inset(0 -30px -30px 0); transform: none; }
}
@keyframes pdfdeskFluxShotIn {
  0% { opacity: 0; transform: translate3d(56px, 9px, 0) skewX(-7deg); }
  52% { opacity: 1; transform: translate3d(-5px, 0, 0) skewX(1.1deg); }
  76% { transform: translate3d(2px, 0, 0) skewX(-.35deg); }
  100% { opacity: 1; transform: none; }
}
@keyframes pdfdeskFluxRailIn { from { opacity: 0; transform: scaleX(0); } to { opacity: 1; transform: scaleX(1); } }
@keyframes pdfdeskFluxCodeIn { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
@keyframes pdfdeskFluxDoneIn {
  0% { opacity: 0; transform: scale(.4) rotate(-14deg); }
  100% { opacity: 1; transform: scale(1) rotate(0); }
}
@keyframes pdfdeskFluxTyping {
  0%, 60%, 100% { transform: translateY(0); opacity: .4; }
  30% { transform: translateY(-4px); opacity: 1; }
}
.md-chat-pane.md-flux .md-flux-msg.is-entering { animation: pdfdeskFluxMsgReveal .14s linear var(--flux-delay) both; }
.md-chat-pane.md-flux .md-flux-entry > .md-flux-extras {
  animation: pdfdeskFluxMsgReveal .14s linear var(--flux-delay, 0ms) both;
}
.md-chat-pane.md-flux .md-flux-msg.is-entering .md-flux-bubble {
  animation: pdfdeskFluxCutIn .46s var(--flux-ease) var(--flux-delay) both;
}
.md-chat-pane.md-flux .md-flux-msg.is-entering.is-user .md-flux-bubble {
  animation: pdfdeskFluxShotIn .5s cubic-bezier(.18, .9, .24, 1.06) var(--flux-delay) both;
}
.md-chat-pane.md-flux .md-flux-msg.is-entering .md-flux-rail {
  transform-origin: left center;
  animation: pdfdeskFluxRailIn .42s var(--flux-ease) var(--flux-delay) both;
}
.md-chat-pane.md-flux .md-flux-msg.is-entering.is-user .md-flux-rail { transform-origin: right center; }
.md-chat-pane.md-flux .md-flux-msg.is-entering .md-flux-code {
  animation: pdfdeskFluxCodeIn .28s ease calc(var(--flux-delay) + 130ms) both;
}
.md-chat-pane.md-flux .md-flux-msg.is-answer.is-entering .md-flux-done {
  animation: pdfdeskFluxDoneIn .28s var(--flux-ease) calc(var(--flux-delay) + 240ms) both;
}

/* ── Narrow pane (split view): the same order, made denser. ──────────── */
@container fluxchat (max-width: 760px) {
  .md-chat-pane.md-flux .md-flux-context {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 8px 14px;
    min-height: 0;
    padding: 10px 13px 9px;
  }
  .md-chat-pane.md-flux .md-flux-index { display: none; }
  .md-chat-pane.md-flux .md-flux-fields { display: contents; }
  .md-chat-pane.md-flux .md-flux-field { padding: 0; border-right: 0; }
  .md-chat-pane.md-flux .md-flux-chapter-field { grid-column: 1 / -1; }
  .md-chat-pane.md-flux .md-flux-reference-field { grid-column: 1; }
  .md-chat-pane.md-flux .md-flux-session-field {
    grid-column: 2;
    padding: 0;
    min-width: 0;
    justify-content: center;
  }
  .md-chat-pane.md-flux .md-flux-field-label { font-size: 8px; }
  .md-chat-pane.md-flux .md-flux-select { min-height: 24px; font-size: 12px; }
  .md-chat-pane.md-flux .md-flux-session-line { min-height: 24px; }
  .md-chat-pane.md-flux .md-flux-session-name { font-size: 12px; }
  .md-chat-pane.md-flux .md-flux-thread { padding: 15px 16px 8px; gap: 10px; }
  .md-chat-pane.md-flux .md-flux-title { font-size: 24px; letter-spacing: -.03em; }
  .md-chat-pane.md-flux .md-flux-kicker { font-size: 8px; }
  .md-chat-pane.md-flux .md-flux-mode-tag { font-size: 9px; padding: 3px 6px; }
  .md-chat-pane.md-flux .md-flux-notice { width: calc(100% - 28px); margin-top: 7px; }
  .md-chat-pane.md-flux .md-flux-more { padding: 0 16px; }
  .md-chat-pane.md-flux .md-flux-log { padding: 0 14px; }
  .md-chat-pane.md-flux .md-flux-stream { padding: 2px 10px 14px; }
  .md-chat-pane.md-flux .md-flux-msg.is-assistant {
    grid-template-columns: 43px minmax(0, 1fr);
    column-gap: 5px;
    padding-top: 14px;
    margin-bottom: 16px;
  }
  .md-chat-pane.md-flux .md-flux-msg.is-assistant.is-answer { padding-top: 15px; }
  .md-chat-pane.md-flux .md-flux-msg.is-user {
    grid-template-columns: minmax(0, 1fr) 43px;
    column-gap: 5px;
    margin: 4px 0 17px;
  }
  .md-chat-pane.md-flux .md-flux-code { font-size: 7.5px; letter-spacing: .04em; }
  .md-chat-pane.md-flux .md-flux-rail-line { width: 13px; }
  .md-chat-pane.md-flux .md-flux-copy { font-size: 15px; line-height: 1.8; }
  .md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-copy { font-size: 15.5px; line-height: 1.82; }
  .md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-copy { font-size: 14.5px; line-height: 1.65; }
  .md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-bubble { padding-left: 27px; }
  .md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-done { width: 19px; height: 19px; font-size: 13px; }
  .md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-bubble { padding: 9px 14px 10px; }
  .md-chat-pane.md-flux .md-flux-extras { margin-left: 48px; max-width: calc(100% - 48px); gap: 6px; }
  .md-chat-pane.md-flux .md-flux-artifact {
    grid-template-columns: 43px minmax(0, 1fr);
    gap: 9px 10px;
    padding: 10px;
    box-shadow: 4px 4px 0 var(--flux-blue);
  }
  .md-chat-pane.md-flux .md-flux-artifact:hover:not(:disabled) { box-shadow: 6px 6px 0 var(--flux-blue); }
  .md-chat-pane.md-flux .md-flux-artifact-type { width: 43px; height: 43px; }
  .md-chat-pane.md-flux .md-flux-artifact-type strong { font-size: 13px; }
  .md-chat-pane.md-flux .md-flux-artifact-action { grid-column: 2; justify-self: start; min-height: 31px; padding: 0 10px; }
  .md-chat-pane.md-flux .md-flux-prefix-card { padding: 22px 20px 21px; }
  .md-chat-pane.md-flux .md-flux-prefix-card > strong { font-size: 18px; }
  .md-chat-pane.md-flux .md-flux-composer { padding: 4px 14px 11px; }
  .md-chat-pane.md-flux .md-flux-tools { gap: 6px; margin-bottom: 7px; }
  .md-chat-pane.md-flux .md-flux-tools-label { width: 100%; margin-bottom: -2px; font-size: 10.5px; }
  .md-chat-pane.md-flux .md-flux-tools .md-chat-chip,
  .md-chat-pane.md-flux .md-flux-tools button.md-chat-mode-select { height: 30px; padding: 0 9px; font-size: 11px; }
  .md-chat-pane.md-flux .md-flux-box { padding: 8px 8px 8px 12px; gap: 8px; box-shadow: 4px 4px 0 var(--flux-composer-border); }
  .md-chat-pane.md-flux .md-flux-box:focus-within { box-shadow: 4px 4px 0 var(--flux-blue); }
  .md-chat-pane.md-flux .md-flux-input { min-height: 42px; font-size: 15px; }
  .md-chat-pane.md-flux .md-flux-box > .md-btn,
  .md-chat-pane.md-flux .md-flux-box > .md-flux-send { min-height: 40px; padding: 0 10px; font-size: 12.5px; }
  .md-chat-pane.md-flux .md-flux-voice-mic { width: 40px; height: 40px; }
  .md-chat-pane.md-flux .md-flux-voice-row { gap: 6px; padding: 4px 6px; }
  .md-chat-pane.md-flux .md-chat-status.md-flux-telemetry { gap: 4px 11px; margin-top: 9px; font-size: 10px; white-space: normal; }
  .md-chat-pane.md-flux .md-flux-progress { margin-left: 0; }
}

@container fluxchat (max-width: 440px) {
  .md-chat-pane.md-flux .md-flux-thread { padding: 13px 12px 7px; }
  .md-chat-pane.md-flux .md-flux-title { font-size: 21px; }
  .md-chat-pane.md-flux .md-flux-mode-tag { display: none; }
  .md-chat-pane.md-flux .md-flux-log { padding: 0 11px; }
  .md-chat-pane.md-flux .md-flux-stream { padding: 2px 7px 12px; }
  .md-chat-pane.md-flux .md-flux-composer { padding: 4px 11px 10px; }
  .md-chat-pane.md-flux .md-flux-msg.is-user .md-flux-bubble { padding: 8px 12px 9px; }
  .md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-bubble { padding-left: 25px; }
  .md-chat-pane.md-flux .md-flux-msg.is-answer .md-flux-done { width: 18px; height: 18px; font-size: 12px; }
  .md-chat-pane.md-flux .md-chat-status.md-flux-telemetry { gap: 3px 9px; }
  .md-chat-pane.md-flux .md-flux-progress-track { width: 46px; }
  .md-chat-pane.md-flux .md-flux-prefix-card { padding: 19px 16px; }
}

@media (prefers-reduced-motion: reduce) {
  .md-chat-pane.md-flux *,
  .md-chat-pane.md-flux *::before,
  .md-chat-pane.md-flux *::after {
    animation-duration: .01ms !important;
    animation-delay: 0ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
    scroll-behavior: auto !important;
  }
}
`
