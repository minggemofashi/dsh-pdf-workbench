/**
 * Visual and interaction assets of the chapter-level textbook-exercise page
 * (片 B, 2026-12-19).
 *
 * This is a *new* page, not the old group-level exercise bank: the old
 * `BANK_SCRIPT` state machine (pages of at most ten questions, bounty dock,
 * subpage tabs, print/export) is not imported or changed here. The page keeps
 * the bank's star-map language — deep-space lime in dark, blue-grey in light,
 * deterministic orbits and planet buttons — and owns only the three fixed
 * levels:
 *
 *   home (one galaxy per section + every statement listed)
 *     → section star map (all questions, no ten-question paging)
 *       → one question (statement always visible, answer or 暂无解答).
 *
 * Moving from the home galaxies into a section plays the agreed 1s blur
 * transition; `prefers-reduced-motion: reduce` skips it. Every resource stays
 * inline (KaTeX fonts are inlined by the renderer), no network, no storage.
 *
 * @module dsh-pdf-workbench/chapter-exercise-assets
 */

export const CHAPTER_BANK_CSS = `
/* ----------------------------------------------------------------------- *
 * Chapter textbook exercises — light is blue-grey, dark is deep-space lime.
 * ----------------------------------------------------------------------- */
.pdfdesk-textbook-body {
  --tb-bg: #eef3f9;
  --tb-bg-2: #e4ecf6;
  --tb-panel: #fbfdff;
  --tb-soft: rgba(37, 75, 124, .055);
  --tb-ink: #10253a;
  --tb-ink-2: #40576d;
  --tb-muted: #6e8196;
  --tb-line: rgba(24, 57, 91, .16);
  --tb-line-strong: rgba(24, 57, 91, .28);
  --tb-accent: #2f5b9c;
  --tb-accent-ink: #f7fbff;
  --tb-orbit: #6f92ba;
  --tb-solved: #4578be;
  --tb-unsolved: #bcc9d8;
  --tb-star-solved: #8ebbef;
  --tb-star-unsolved: #d5dee8;
  --tb-glow: rgba(47, 91, 156, .13);
  --tb-shadow: 0 18px 50px -32px rgba(24, 48, 82, .45);
  --tb-sans: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif;
  --tb-serif: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif;
  --tb-mono: "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  background: var(--tb-bg);
  color-scheme: light;
  overflow-x: hidden;
}
html[data-theme="dark"] .pdfdesk-textbook-body {
  --tb-bg: #050908;
  --tb-bg-2: #07100d;
  --tb-panel: rgba(11, 22, 17, .88);
  --tb-soft: rgba(214, 255, 88, .055);
  --tb-ink: #f4f2e8;
  --tb-ink-2: #bdc9b8;
  --tb-muted: #819083;
  --tb-line: rgba(211, 255, 99, .16);
  --tb-line-strong: rgba(211, 255, 99, .3);
  --tb-accent: #d4ff4f;
  --tb-accent-ink: #0b1408;
  --tb-orbit: #c6ef62;
  --tb-solved: #d4ff4f;
  --tb-unsolved: #b9c7c0;
  --tb-star-solved: #d7ff55;
  --tb-star-unsolved: #c4cec8;
  --tb-glow: rgba(210, 255, 83, .18);
  --tb-shadow: 0 22px 70px -36px rgba(0, 0, 0, .8);
  background: var(--tb-bg);
  color-scheme: dark;
}
html, body.pdfdesk-textbook-body { margin: 0; padding: 0; }
body.pdfdesk-textbook-body { min-height: 100vh; background: var(--tb-bg); }
.pdfdesk-doc.pdfdesk-textbook {
  width: 100%; max-width: none; margin: 0; padding: 0; min-height: 100vh;
  color: var(--tb-ink); font-family: var(--tb-sans); font-size: 15px; line-height: 1.65;
  /* Re-point the generic prose colours to this document's palette. */
  --note-text: var(--tb-ink);
  --note-heading: var(--tb-ink);
  --note-text-sub: var(--tb-muted);
  --note-border: var(--tb-line);
  --note-border-strong: var(--tb-line-strong);
  --note-link: var(--tb-accent);
  --note-code-bg: var(--tb-soft);
  --note-pre-bg: var(--tb-soft);
  --note-quote-text: var(--tb-ink-2);
  --note-table-head-bg: var(--tb-soft);
  --note-zebra-bg: transparent;
  --note-missing-bg: var(--tb-soft);
  --note-missing-text: var(--tb-muted);
  --note-caption: var(--tb-muted);
  --note-highlight: color-mix(in srgb, var(--tb-accent) 28%, transparent);
  background: var(--tb-bg);
}
.pdfdesk-textbook *, .pdfdesk-textbook *::before, .pdfdesk-textbook *::after { box-sizing: border-box; }
.pdfdesk-textbook [hidden] { display: none !important; }
.pdfdesk-textbook button:focus-visible, .pdfdesk-textbook a:focus-visible {
  outline: 2px solid var(--tb-accent); outline-offset: 3px;
}
.pdfdesk-textbook a { color: var(--tb-accent); }
.pdfdesk-textbook ::selection { background: color-mix(in srgb, var(--tb-accent) 36%, transparent); color: var(--tb-ink); }
.pdfdesk-textbook .tb-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

/* ----------------------------------------------------------------------- *
 * Transition: a plain one-second blur between the home galaxies and a
 * section star map. The JS swaps the view at the blur peak (500ms) and the
 * CSS veil fades away by 1000ms; reduced motion skips both.
 * ----------------------------------------------------------------------- */
.tb-transition {
  position: fixed; inset: 0; z-index: 60; pointer-events: none; opacity: 0;
  background: color-mix(in srgb, var(--tb-bg) 58%, transparent);
  -webkit-backdrop-filter: blur(0px); backdrop-filter: blur(0px);
}
.tb-transition.is-active {
  pointer-events: auto;
  animation: tb-veil 1000ms cubic-bezier(.4, 0, .2, 1) both;
}
@keyframes tb-veil {
  0% { opacity: 0; -webkit-backdrop-filter: blur(0px); backdrop-filter: blur(0px); }
  42% { opacity: 1; -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
  58% { opacity: 1; -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
  100% { opacity: 0; -webkit-backdrop-filter: blur(0px); backdrop-filter: blur(0px); }
}

/* ----------------------------------------------------------------------- *
 * Shared shell
 * ----------------------------------------------------------------------- */
.tb-home, .tb-section, .tb-question {
  width: 100%; max-width: 1180px; margin: 0 auto;
  padding: clamp(16px, 2.6vw, 36px) clamp(16px, 3.4vw, 48px) 56px;
  min-width: 0;
}
.tb-top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding-bottom: 12px; border-bottom: 1px solid var(--tb-line);
  color: var(--tb-muted); font: 600 11px/1.5 var(--tb-mono); letter-spacing: .12em;
}
.tb-crumb { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--tb-serif); font-size: 12px; letter-spacing: .06em; }
.tb-crumb b { color: var(--tb-ink-2); font-weight: 600; }
.tb-crumb i { font-style: normal; opacity: .45; padding: 0 8px; }
.tb-edition { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; color: var(--tb-accent); font-weight: 700; letter-spacing: .1em; }
.tb-edition::before { content: ""; width: 18px; height: 1px; background: var(--tb-accent); }
.tb-kicker { margin: 0 0 8px; color: var(--tb-accent); font: 700 11px/1.4 var(--tb-mono); letter-spacing: .14em; }
.tb-hero { padding: clamp(24px, 4.6vw, 54px) 0 clamp(20px, 3vw, 36px); }
.tb-title { margin: 0; font: 650 clamp(28px, 4.2vw, 46px)/1.22 var(--tb-serif); letter-spacing: .02em; color: var(--tb-ink); }
.tb-lead { margin: 12px 0 0; max-width: 56ch; color: var(--tb-ink-2); font-size: 14px; line-height: 1.7; }
.tb-stats { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 20px 0 0; padding: 0; list-style: none; }
.tb-stat { display: flex; align-items: baseline; gap: 6px; color: var(--tb-muted); font-size: 12px; }
.tb-stat strong { color: var(--tb-accent); font: 700 20px/1 var(--tb-mono); }
.tb-h2 { margin: 0 0 12px; color: var(--tb-ink-2); font: 600 15px/1.4 var(--tb-sans); letter-spacing: .02em; }
.tb-h2 span { margin-left: 8px; color: var(--tb-muted); font: 500 11px/1 var(--tb-mono); letter-spacing: .1em; }
.tb-empty { padding: 20px; border: 1px dashed var(--tb-line-strong); border-radius: 12px; background: var(--tb-soft); }
.tb-empty-title { margin: 0 0 4px; color: var(--tb-ink); font-size: 15px; font-weight: 600; }
.tb-empty p { margin: 0; color: var(--tb-muted); font-size: 13px; line-height: 1.65; }

/* ----------------------------------------------------------------------- *
 * Home: one galaxy per section, then every statement.
 * ----------------------------------------------------------------------- */
.tb-galaxies {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px; margin: 0 0 clamp(24px, 3.4vw, 40px);
}
.tb-galaxy {
  display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; gap: 14px;
  width: 100%; padding: 12px 14px; margin: 0; appearance: none; cursor: pointer; text-align: left;
  border: 1px solid var(--tb-line); border-radius: 12px; background: var(--tb-panel);
  color: var(--tb-ink); font-family: var(--tb-sans);
  transition: border-color .16s ease, background .16s ease, transform .16s ease;
}
.tb-galaxy:hover, .tb-galaxy:focus-visible {
  border-color: var(--tb-accent); background: color-mix(in srgb, var(--tb-panel) 82%, var(--tb-accent) 18%);
}
.tb-galaxy:hover { transform: translateY(-1px); }
.tb-galaxy-map { display: block; width: 96px; height: 62px; }
.tb-galaxy-map svg { display: block; width: 100%; height: 100%; overflow: visible; }
.tb-galaxy-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.tb-galaxy-label { color: var(--tb-accent); font: 700 18px/1.25 var(--tb-serif); letter-spacing: .03em; }
.tb-galaxy-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tb-ink-2); font-size: 12px; }
.tb-galaxy-meta { color: var(--tb-muted); font: 500 11px/1.5 var(--tb-mono); letter-spacing: .04em; }
.tb-galaxy-go { margin-top: 4px; color: var(--tb-accent); font-size: 12px; font-weight: 600; }
.tb-galaxy-go i { font-style: normal; padding-left: 2px; }
.tb-mini-star { fill: var(--tb-ink-2); }
.tb-mini-star-bright { fill: var(--tb-accent); }
.tb-mini-ring { fill: none; stroke: var(--tb-orbit); stroke-width: 1; opacity: .34; }
.tb-mini-core { fill: var(--tb-bg); stroke: var(--tb-accent); stroke-width: 1.2; }
.tb-mini-planet { fill: var(--tb-star-solved); }
.tb-mini-planet-unsolved { fill: var(--tb-star-unsolved); }

.tb-all { min-width: 0; }
.tb-group { padding-top: 4px; margin-top: 20px; border-top: 1px solid var(--tb-line); }
.tb-group:first-of-type { margin-top: 0; border-top: 0; padding-top: 0; }
.tb-group-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; margin: 12px 0 4px; }
.tb-group-label { margin: 0; color: var(--tb-ink); font: 600 17px/1.4 var(--tb-serif); }
.tb-group-title { color: var(--tb-muted); font-size: 12px; }
.tb-group-count { margin-left: auto; color: var(--tb-muted); font: 500 11px/1.4 var(--tb-mono); letter-spacing: .04em; white-space: nowrap; }

.tb-qlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.tb-qitem {
  display: grid; grid-template-columns: 78px minmax(0, 1fr) auto; align-items: baseline; gap: 10px;
  padding: 8px 10px; border-radius: 8px; color: var(--tb-ink); text-decoration: none;
  transition: background .14s ease;
}
.tb-qitem:hover, .tb-qitem:focus-visible { background: var(--tb-soft); }
.tb-qnum { color: var(--tb-accent); font: 700 12px/1.5 var(--tb-mono); white-space: nowrap; }
.tb-qtext { min-width: 0; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
.tb-qtext > :first-child { margin-top: 0; }
.tb-qtext > :last-child { margin-bottom: 0; }
.tb-qtext .katex { font-size: 1.02em; }
.tb-qstate { color: var(--tb-muted); font: 500 11px/1.5 var(--tb-sans); white-space: nowrap; }
.tb-qstate[data-solved="false"] { color: var(--tb-muted); }
.tb-qstate[data-solved="true"] { color: var(--tb-accent); font-weight: 600; }
.tb-qdot { display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: var(--tb-unsolved); vertical-align: 1px; }
.tb-qstate[data-solved="true"] .tb-qdot { background: var(--tb-solved); box-shadow: 0 0 6px var(--tb-glow); }

/* ----------------------------------------------------------------------- *
 * Section star map
 * ----------------------------------------------------------------------- */
.tb-crumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 14px 0 0; font-size: 12px; color: var(--tb-muted); }
.tb-crumbs button {
  appearance: none; border: 0; padding: 2px 4px; margin: 0; border-radius: 4px; background: transparent;
  color: var(--tb-accent); font: inherit; cursor: pointer;
}
.tb-crumbs button:hover, .tb-crumbs button:focus-visible { background: var(--tb-soft); text-decoration: underline; }
.tb-crumbs > span[aria-hidden="true"] { opacity: .5; }
.tb-section-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; padding: 12px 0 4px; }
.tb-section-title { margin: 0; font: 650 clamp(24px, 3.4vw, 36px)/1.25 var(--tb-serif); letter-spacing: .02em; }
.tb-section-sub { color: var(--tb-muted); font-size: 13px; }
.tb-section-count { margin-left: auto; color: var(--tb-accent); font: 600 12px/1.4 var(--tb-mono); white-space: nowrap; }
.tb-starfield { position: relative; padding: 4px 0 10px; }
.tb-orbit { position: relative; width: 100%; max-width: 900px; aspect-ratio: 1000 / 680; margin: 0 auto; }
.tb-orbit-map { position: absolute; inset: 0; width: 100%; height: 100%; display: block; overflow: visible; }
.tb-orbit-map .tb-ring { fill: none; stroke: var(--tb-orbit); vector-effect: non-scaling-stroke; }
.tb-orbit-map .tb-ring-outer { filter: drop-shadow(0 0 4px color-mix(in srgb, var(--tb-orbit) 22%, transparent)); }
.tb-orbit-map .tb-star { fill: var(--tb-ink-2); }
.tb-orbit-map .tb-star-bright { fill: var(--tb-accent); }
.tb-orbit-map .tb-tick { stroke: var(--tb-orbit); vector-effect: non-scaling-stroke; }
.tb-orbit-map .tb-core { fill: var(--tb-bg); stroke: var(--tb-accent); vector-effect: non-scaling-stroke; }
.tb-orbit-map .tb-core-dot { fill: var(--tb-orbit); }
.tb-orbit-map .tb-axis { stroke: var(--tb-line); stroke-width: 1; vector-effect: non-scaling-stroke; stroke-dasharray: 2 8; }
.tb-orbit-map .tb-core-halo { fill: var(--tb-accent); opacity: .035; }
.tb-planet {
  position: absolute; z-index: 5; display: grid; place-items: center; padding: 0; margin: 0;
  left: calc(var(--tb-x) * 1%); top: calc(var(--tb-y) * 1%);
  width: var(--tb-hit, 42px); height: var(--tb-hit, 42px);
  appearance: none; border: 0; background: transparent; cursor: pointer;
  --tb-planet-colour: var(--tb-star-unsolved);
  --tb-planet-ring: color-mix(in srgb, var(--tb-orbit) 52%, transparent);
  --tb-planet-dot: 12px;
  transform: translate(-50%, -50%) scale(var(--tb-scale, 1));
  transition: transform .18s ease;
}
.tb-planet[data-solved="true"] {
  --tb-planet-colour: var(--tb-star-solved);
  --tb-planet-ring: color-mix(in srgb, var(--tb-accent) 65%, transparent);
}
.tb-planet > span {
  position: relative; z-index: 2; display: block; width: var(--tb-planet-dot); height: var(--tb-planet-dot); border-radius: 50%;
  background: var(--tb-planet-colour); box-shadow: 0 0 8px var(--tb-glow);
  transition: transform .18s ease;
}
.tb-planet::before {
  content: ""; position: absolute; z-index: 1; left: 50%; top: 50%;
  width: calc(var(--tb-planet-dot) + 15px); height: calc(var(--tb-planet-dot) + 15px);
  border: 1px solid var(--tb-planet-ring); border-radius: 50%;
  transform: translate(-50%, -50%); pointer-events: none; transition: border-color .18s ease, transform .18s ease;
}
.tb-planet:hover, .tb-planet:focus-visible { z-index: 8; transform: translate(-50%, -50%) scale(calc(var(--tb-scale, 1) * 1.06)); }
.tb-planet:hover::before, .tb-planet:focus-visible::before { border-color: var(--tb-accent); transform: translate(-50%, -50%) scale(1.12); }

/* ----------------------------------------------------------------------- *
 * Single question
 * ----------------------------------------------------------------------- */
.tb-question { max-width: 960px; }
.tb-qhead { padding: 16px 0 8px; }
.tb-qkicker { margin: 0 0 4px; color: var(--tb-accent); font: 600 12px/1.5 var(--tb-mono); letter-spacing: .05em; }
.tb-qtitle { margin: 0; font: 650 clamp(24px, 3.2vw, 34px)/1.3 var(--tb-serif); letter-spacing: .015em; color: var(--tb-ink); }
.tb-qtitle:focus { outline: none; }
.tb-qmeta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 10px; }
.tb-qmeta:empty { display: none; }
.tb-stars { color: var(--tb-accent); font-size: 15px; letter-spacing: 2px; white-space: nowrap; }
.tb-tag { display: inline-flex; align-items: center; padding: 2px 8px; border: 1px solid var(--tb-line); border-radius: 6px; color: var(--tb-ink-2); font-size: 11px; line-height: 1.5; background: var(--tb-soft); }
.tb-summary { flex-basis: 100%; margin: 2px 0 0; color: var(--tb-ink-2); font-size: 13px; line-height: 1.65; }
.tb-question section { min-width: 0; }
.tb-statement { margin-top: 18px; padding: 16px 18px; border: 1px solid var(--tb-line); border-radius: 12px; background: var(--tb-panel); }
.tb-answer { margin-top: 12px; padding: 16px 18px; border: 1px solid var(--tb-line); border-radius: 12px; background: var(--tb-panel); }
.tb-section-label {
  display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px;
  color: var(--tb-muted); font: 600 11px/1.4 var(--tb-mono); letter-spacing: .1em;
}
.tb-section-label::after { content: ""; flex: 1 1 auto; height: 1px; background: var(--tb-line); }
.tb-prose { min-width: 0; max-width: 100%; overflow-x: auto; overflow-wrap: anywhere; font-size: 15px; line-height: 1.72; color: var(--tb-ink); }
.tb-prose > :first-child { margin-top: 0; }
.tb-prose > :last-child { margin-bottom: 0; }
.tb-prose .katex-display { margin: 12px 0; overflow-x: auto; overflow-y: hidden; padding-bottom: 2px; }
.tb-prose table { max-width: 100%; }
.tb-proof-prose { padding-left: 12px; border-left: 2px solid color-mix(in srgb, var(--tb-accent) 38%, transparent); }
.tb-empty .tb-empty-title { color: var(--tb-ink); }
.tb-qfoot {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;
  margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--tb-line);
}
.tb-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.tb-btn {
  appearance: none; cursor: pointer; padding: 7px 14px; border-radius: 8px;
  border: 1px solid var(--tb-line-strong); background: transparent; color: var(--tb-ink);
  font: 600 13px/1.4 var(--tb-sans); letter-spacing: .01em;
  transition: background .16s ease, border-color .16s ease, color .16s ease, opacity .16s ease;
}
.tb-btn:hover:not(:disabled), .tb-btn:focus-visible { border-color: var(--tb-accent); background: var(--tb-soft); }
.tb-btn.tb-btn-solid { border-color: var(--tb-accent); background: var(--tb-accent); color: var(--tb-accent-ink); }
.tb-btn.tb-btn-solid:hover:not(:disabled), .tb-btn.tb-btn-solid:focus-visible { background: color-mix(in srgb, var(--tb-accent) 84%, var(--tb-ink) 16%); border-color: var(--tb-accent); }
.tb-btn:disabled { opacity: .42; cursor: default; }
.tb-btn[data-busy="true"] { opacity: .7; cursor: progress; }
.tb-ask::before { content: "✦"; margin-right: 5px; color: var(--tb-accent); font-size: 11px; }
.tb-standalone-note { flex-basis: 100%; margin: 0; color: var(--tb-muted); font-size: 12px; line-height: 1.6; }
.tb-stepnav { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.tb-stepnav button {
  appearance: none; cursor: pointer; padding: 6px 10px; border: 1px solid transparent; border-radius: 8px;
  background: transparent; color: var(--tb-ink-2); font: 600 12px/1.4 var(--tb-sans);
  transition: background .16s ease, color .16s ease;
}
.tb-stepnav button:hover:not(:disabled), .tb-stepnav button:focus-visible { background: var(--tb-soft); color: var(--tb-accent); }
.tb-stepnav button:disabled { opacity: .32; cursor: default; }

/* ----------------------------------------------------------------------- *
 * Narrow layout: everything still fits at 360/420 without sideways scroll.
 * ----------------------------------------------------------------------- */
@media (max-width: 720px) {
  .tb-home, .tb-section, .tb-question { padding: 12px 12px 40px; }
  .tb-edition { display: none; }
  .tb-galaxies { grid-template-columns: 1fr; }
  .tb-galaxy { grid-template-columns: 84px minmax(0, 1fr); }
  .tb-galaxy-map { width: 84px; height: 56px; }
  .tb-qitem { grid-template-columns: 56px minmax(0, 1fr); row-gap: 2px; padding: 8px 6px; }
  .tb-qstate { grid-column: 2; }
  .tb-qnum { font-size: 11px; }
  .tb-statement, .tb-answer { padding: 12px; border-radius: 10px; }
  .tb-qfoot { align-items: flex-start; }
  .tb-stepnav { margin-left: 0; }
  .tb-section-count { margin-left: 0; }
}
@media (max-width: 460px) {
  .tb-title { font-size: clamp(24px, 7.4vw, 32px); }
  .tb-hero { padding: 18px 0 16px; }
  .tb-prose { font-size: 14px; }
  .tb-planet { --tb-hit: 30px; --tb-planet-dot: 10px; }
  .tb-qitem { grid-template-columns: 48px minmax(0, 1fr); gap: 8px; }
  .tb-actions { width: 100%; }
  .tb-stepnav { width: 100%; justify-content: space-between; }
}
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-textbook *, .pdfdesk-textbook *::before, .pdfdesk-textbook *::after {
    animation-duration: .01ms !important; animation-iteration-count: 1 !important;
    transition-duration: .01ms !important; scroll-behavior: auto !important;
  }
  .tb-transition { display: none !important; }
}
@media print {
  .tb-transition, .tb-actions, .tb-stepnav, .tb-crumbs, .tb-galaxy, .tb-top, .tb-starfield { display: none !important; }
  .pdfdesk-textbook-body { background: #fff; }
  .tb-home, .tb-section, .tb-question { max-width: none; padding: 0; }
  .tb-statement, .tb-answer { break-inside: avoid; border-color: #bbb; background: #fff; }
}
`

/**
 * The page's one inline script. It reads the data block the renderer wrote,
 * switches the three pre-rendered levels, reports the view to the parent
 * (`pdfdesk:bank-view`), accepts `pdfdesk:restore-bank-view` /
 * `pdfdesk:focus-address` / `pdfdesk:focus-section` / `pdfdesk:refresh-bank`,
 * handles `#addr-…` / `#section-…` and `?address=` / `?section=` deep links,
 * and posts the two question actions through the existing `pdfdesk:act`
 * bridge (F1 will route `ask-ai`; the old chat turn still writes solving
 * answers through the existing `exercise-solve` path).
 *
 * No network, no storage, no `eval`, no innerHTML: only class/attribute/text
 * changes on nodes the Host rendered. All content text stays in the document.
 */
export const CHAPTER_BANK_SCRIPT = `(function () {
  'use strict';
  var root = document.querySelector('[data-textbook-root]');
  if (root === null || root === undefined) return;
  var dataNode = document.getElementById('textbook-data');
  var data = null;
  try { data = JSON.parse(dataNode === null ? '{}' : (dataNode.textContent || '{}')); } catch (error) { data = null; }
  if (data === null || typeof data !== 'object') return;
  var groups = Array.isArray(data.groups) ? data.groups : [];
  var questions = Array.isArray(data.questions) ? data.questions : [];
  var byAddress = {};
  var bySection = {};
  var i;
  for (i = 0; i < groups.length; i += 1) {
    if (groups[i] !== null && typeof groups[i] === 'object' && typeof groups[i].sectionId === 'string' && groups[i].sectionId !== '') {
      bySection[groups[i].sectionId] = groups[i];
    }
  }
  for (i = 0; i < questions.length; i += 1) {
    if (questions[i] !== null && typeof questions[i] === 'object' && typeof questions[i].address === 'string' && questions[i].address !== '') {
      byAddress[questions[i].address] = questions[i];
    }
  }
  var viewNodes = root.querySelectorAll('[data-textbook-view]');
  var veil = root.querySelector('[data-textbook-transition]');
  var standalone = false;
  try { standalone = window.parent === window; } catch (error) { standalone = true; }
  var motionQuery = null;
  try { if (typeof window.matchMedia === 'function') motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (error) { motionQuery = null; }
  var state = { view: 'home', sectionId: '', address: '', transitioning: false };
  var timer = 0;
  var solveTimer = 0;
  var lastSolveAt = 0;
  var loadedWithDeepLink = false;
  var hasNavigated = false;

  function reducedMotion() {
    return motionQuery !== null && motionQuery.matches === true;
  }
  function decode(value) {
    var text = String(value === null || value === undefined ? '' : value);
    try { return decodeURIComponent(text); } catch (error) { return text; }
  }
  function cleanAddress(value) {
    var text = String(value === null || value === undefined ? '' : value).replace(/^#addr-/, '');
    return decode(text);
  }
  function cleanSection(value) {
    var text = String(value === null || value === undefined ? '' : value).replace(/^#section-/, '');
    return decode(text);
  }
  function questionIndex(address) {
    var q = byAddress[address];
    if (q === undefined) return -1;
    if (typeof q.index === 'number' && questions[q.index] !== undefined && questions[q.index].address === address) return q.index;
    for (var k = 0; k < questions.length; k += 1) {
      if (questions[k] !== null && typeof questions[k] === 'object' && questions[k].address === address) return k;
    }
    return -1;
  }
  function scrollTop() {
    try { if (typeof window.scrollTo === 'function') window.scrollTo(0, 0); } catch (error) {}
  }
  /**
   * Whether this document currently has a real user activation.
   *
   * The page lives in a sandboxed iframe without allow-same-origin. Chromium's
   * permissions policy refuses a programmatic focus() without a user gesture
   * and logs "Permissions policy violation: focus-without-user-activation".
   * A deep link / parent message / load / reload / timer is not a gesture, so
   * it must not move focus; a real click or key press (and the 1s transition
   * they start, while activation is still transient) may. Without an explicit
   * active activation the heading is skipped silently: the view changes and
   * the page stays usable, only the focus move is omitted.
   * @returns {boolean} true only when the browser reports active user activation.
   */
  function canFocus() {
    try {
      return typeof navigator !== 'undefined' && navigator.userActivation !== null
        && navigator.userActivation !== undefined && navigator.userActivation.isActive === true;
    } catch (error) { return false; }
  }
  function focusNode(selector) {
    if (!canFocus()) return;
    var node = root.querySelector(selector);
    if (node !== null && node !== undefined && typeof node.focus === 'function') {
      try { node.focus({ preventScroll: true }); } catch (error) { try { node.focus(); } catch (inner) {} }
    }
  }
  function focusTitle(kind, key) {
    if (!canFocus()) return;
    for (var k = 0; k < viewNodes.length; k += 1) {
      var node = viewNodes[k];
      if (node.getAttribute('data-textbook-view') !== kind) continue;
      if (kind === 'question' && node.getAttribute('data-textbook-question') !== key) continue;
      if (kind === 'section' && node.getAttribute('data-section-id') !== key) continue;
      var title = node.querySelector(kind === 'question' ? '[data-textbook-qtitle]' : '[data-textbook-section-title]');
      if (title !== null && title !== undefined && typeof title.focus === 'function') {
        try { title.focus({ preventScroll: true }); } catch (error) { try { title.focus(); } catch (inner) {} }
        return;
      }
    }
  }
  function paint() {
    root.setAttribute('data-view', state.view);
    root.setAttribute('data-section', state.sectionId);
    root.setAttribute('data-address', state.address);
    for (var k = 0; k < viewNodes.length; k += 1) {
      var node = viewNodes[k];
      var kind = node.getAttribute('data-textbook-view');
      var show = false;
      if (kind === state.view) {
        if (kind === 'home') show = true;
        else if (kind === 'section') show = node.getAttribute('data-section-id') === state.sectionId;
        else if (kind === 'question') show = node.getAttribute('data-textbook-question') === state.address;
      }
      if (show) node.removeAttribute('hidden');
      else node.setAttribute('hidden', '');
    }
  }
  function viewPayload() {
    if (state.view === 'section') return { view: 'section', sectionId: state.sectionId };
    if (state.view === 'question') {
      var index = questionIndex(state.address);
      return {
        view: 'question', index: index < 0 ? 0 : index, tab: '', waiting: false,
        beforeSame: '', beforeSteps: '', address: state.address, sectionId: state.sectionId
      };
    }
    return { view: 'home', galaxy: 0 };
  }
  function report() {
    var host = null;
    try { host = window.parent; } catch (error) { host = null; }
    if (host === null || host === undefined || host === window || typeof host.postMessage !== 'function') return;
    try { host.postMessage({ type: 'pdfdesk:bank-view', view: viewPayload() }, '*'); } catch (error) {}
  }
  function postToParent(message) {
    var host = null;
    try { host = window.parent; } catch (error) { host = null; }
    if (host === null || host === undefined || host === window || typeof host.postMessage !== 'function') return false;
    try { host.postMessage(message, '*'); return true; } catch (error) { return false; }
  }
  function stopTransition() {
    if (timer !== 0) { try { window.clearTimeout(timer); } catch (error) {} timer = 0; }
    state.transitioning = false;
    root.removeAttribute('data-transitioning');
    if (veil !== null && veil !== undefined) {
      veil.className = 'tb-transition';
      veil.setAttribute('hidden', '');
    }
  }
  function syncLocation() {
    // A best-effort hash mirror: the page is normally in an opaque-origin
    // sandbox, where history.replaceState may be refused. Should that happen,
    // writing location.hash still keeps reloads on the same question.
    var base = '';
    var next = '';
    try {
      // Keep the chapter/theme query, but drop the one-shot deep-link keys so
      // a reload follows the current view instead of reopening the old link.
      var search = '';
      if (typeof URLSearchParams === 'function') {
        var params = new URLSearchParams(String(window.location.search || ''));
        params.delete('address');
        params.delete('section');
        var rest = params.toString();
        search = rest === '' ? '' : '?' + rest;
      } else {
        search = String(window.location.search || '');
      }
      base = String(window.location.pathname || '') + search;
    } catch (error) { base = ''; }
    if (state.view === 'question') next = '#addr-' + encodeURIComponent(state.address);
    else if (state.view === 'section') next = '#section-' + encodeURIComponent(state.sectionId);
    try {
      if (window.history !== null && window.history !== undefined && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', base + next);
        return;
      }
    } catch (error) {}
    try {
      if (next === '' && String(window.location.hash || '') !== '') window.location.hash = '';
      else if (next !== '' && String(window.location.hash || '') !== next) window.location.hash = next;
    } catch (error) {}
  }
  function goHome(options) {
    options = options || {};
    if (options.keepTransition !== true) stopTransition();
    state.view = 'home'; state.sectionId = ''; state.address = '';
    paint(); scrollTop();
    if (options.silent !== true) { hasNavigated = true; syncLocation(); report(); }
    if (options.focus === true) focusNode('[data-textbook-home-focus]');
    return true;
  }
  function goSection(sectionId, options) {
    options = options || {};
    if (bySection[sectionId] === undefined) return false;
    if (options.keepTransition !== true) stopTransition();
    state.view = 'section'; state.sectionId = sectionId; state.address = '';
    paint(); scrollTop();
    if (options.silent !== true) { hasNavigated = true; syncLocation(); report(); }
    if (options.focus === true) focusTitle('section', sectionId);
    return true;
  }
  function goQuestion(address, options) {
    options = options || {};
    var question = byAddress[address];
    if (question === undefined) return false;
    if (options.keepTransition !== true) stopTransition();
    state.view = 'question'; state.address = address; state.sectionId = typeof question.sectionId === 'string' ? question.sectionId : '';
    paint(); scrollTop();
    if (options.silent !== true) { hasNavigated = true; syncLocation(); report(); }
    if (options.focus === true) focusTitle('question', address);
    return true;
  }
  function applyView(view) {
    if (view === null || typeof view !== 'object') return false;
    if (view.view === 'section') return goSection(cleanSection(view.sectionId), { silent: true });
    if (view.view === 'question') {
      var address = typeof view.address === 'string' ? cleanAddress(view.address) : '';
      if (address !== '' && byAddress[address] !== undefined) return goQuestion(address, { silent: true });
      var index = Number(view.index);
      if (isFinite(index) && index >= 0 && index < questions.length && questions[index] !== null && typeof questions[index] === 'object') {
        return goQuestion(questions[index].address, { silent: true });
      }
      return false;
    }
    if (view.view === 'home') return goHome({ silent: true });
    return false;
  }
  function beginTransition(sectionId) {
    if (bySection[sectionId] === undefined) return;
    if (reducedMotion() || veil === null || veil === undefined) {
      stopTransition();
      goSection(sectionId, { focus: true });
      return;
    }
    if (state.transitioning) return;
    stopTransition();
    state.transitioning = true;
    root.setAttribute('data-transitioning', 'true');
    veil.removeAttribute('hidden');
    // Read the layout once so a second transition restarts the keyframes even
    // when the class was removed and re-added in the same task.
    void veil.offsetWidth;
    veil.className = 'tb-transition is-active';
    timer = window.setTimeout(function () {
      timer = 0;
      goSection(sectionId, { keepTransition: true, focus: false });
      timer = window.setTimeout(function () {
        timer = 0;
        state.transitioning = false;
        root.removeAttribute('data-transitioning');
        if (veil !== null && veil !== undefined) {
          veil.className = 'tb-transition';
          veil.setAttribute('hidden', '');
        }
        focusTitle('section', sectionId);
      }, 500);
    }, 500);
  }
  function solveCurrent(button) {
    var question = byAddress[state.address];
    if (question === undefined || button === null || button === undefined) return;
    if (standalone) return;
    var now = Date.now();
    if (now - lastSolveAt < 2500) return;
    lastSolveAt = now;
    var group = bySection[state.sectionId] === undefined ? null : bySection[state.sectionId];
    var label = group !== null && typeof group.label === 'string' ? group.label : '';
    var all = group !== null && Array.isArray(group.addresses) ? group.addresses.join(',') : question.address;
    var sent = postToParent({
      type: 'pdfdesk:act', action: 'exercise-solve', address: question.address,
      text: label, exercises: question.address, group: all,
      bookId: data.bookId || '', code: data.code || ''
    });
    if (!sent) return;
    button.disabled = true;
    button.setAttribute('data-busy', 'true');
    button.setAttribute('aria-busy', 'true');
    var original = button.textContent;
    button.textContent = '已发送，等待生成…';
    if (solveTimer !== 0) { try { window.clearTimeout(solveTimer); } catch (error) {} }
    solveTimer = window.setTimeout(function () {
      solveTimer = 0;
      try {
        if (button.isConnected === false) return;
        button.disabled = false;
        button.removeAttribute('data-busy');
        button.removeAttribute('aria-busy');
        button.textContent = original;
      } catch (error) {}
    }, 8000);
  }
  function askCurrent() {
    var question = byAddress[state.address];
    if (question === undefined || standalone) return;
    var group = bySection[state.sectionId] === undefined ? null : bySection[state.sectionId];
    var label = group !== null && typeof group.label === 'string' && group.label !== '' ? group.label : '习题';
    var number = typeof question.number === 'string' && question.number !== '' ? question.number : String(questionIndex(question.address) + 1);
    var statement = typeof question.statement === 'string' ? question.statement.trim() : '';
    if (statement.length > 3000) statement = statement.slice(0, 3000) + '…';
    var prompt = '请只读下面这道课本习题，帮我理解题意和解题思路；先不要给完整答案，除非我明确要求。\\n\\n'
      + label + ' 第 ' + number + ' 题：\\n' + statement;
    postToParent({
      type: 'pdfdesk:act', action: 'ask-ai', source: 'textbook-exercise',
      address: question.address, bookId: data.bookId || '', code: data.code || '',
      label: '问 AI 这道题', prompt: prompt,
      ref: { bookId: data.bookId || '', code: data.code || '', address: question.address }
    });
  }
  function parseHashTarget() {
    var hash = '';
    try { hash = String(window.location.hash || ''); } catch (error) { hash = ''; }
    if (hash.indexOf('#addr-') === 0) return { view: 'question', address: cleanAddress(hash.slice(6)) };
    if (hash.indexOf('#section-') === 0) return { view: 'section', sectionId: cleanSection(hash.slice(9)) };
    return null;
  }
  function parseSearchTarget() {
    var search = '';
    try { search = String(window.location.search || ''); } catch (error) { search = ''; }
    if (search === '') return null;
    var address = '';
    var section = '';
    try {
      if (typeof URLSearchParams === 'function') {
        var params = new URLSearchParams(search);
        address = params.get('address') || '';
        section = params.get('section') || '';
      } else {
        var parts = search.replace(/^\\?/, '').split('&');
        for (var k = 0; k < parts.length; k += 1) {
          var pair = parts[k].split('=');
          var key = decode(pair[0] || '');
          var value = decode(pair.slice(1).join('='));
          if (key === 'address') address = value;
          if (key === 'section') section = value;
        }
      }
    } catch (error) { address = ''; section = ''; }
    if (address !== '') return { view: 'question', address: address };
    if (section !== '') return { view: 'section', sectionId: section };
    return null;
  }

  /* ---------------------------------------------------- standalone state -- */
  if (standalone) {
    root.setAttribute('data-standalone', 'true');
    var note = root.querySelector('[data-textbook-standalone-note]');
    if (note !== null && note !== undefined) note.removeAttribute('hidden');
    var owned = root.querySelectorAll('[data-textbook-solve], [data-textbook-ask]');
    for (i = 0; i < owned.length; i += 1) {
      owned[i].disabled = true;
      owned[i].setAttribute('title', '请在「课本习题」标签中打开后使用');
    }
  }

  /* --------------------------------------------------------- interactions -- */
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || target === undefined || typeof target.closest !== 'function') return;
    var jump = target.closest('[data-textbook-jump]');
    if (jump === null) return;
    var address = jump.getAttribute('data-textbook-jump') || '';
    if (byAddress[address] === undefined) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    goQuestion(address, { focus: true });
  }, true);

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || target === undefined || typeof target.closest !== 'function') return;
    if (target.closest('[data-textbook-jump]') !== null) return;
    if (target.closest('[data-textbook-home]') !== null) { goHome({ focus: true }); return; }
    var back = target.closest('[data-textbook-back-section]');
    if (back !== null) { goSection(back.getAttribute('data-textbook-back-section') || '', { focus: true }); return; }
    var galaxy = target.closest('[data-textbook-section]');
    if (galaxy !== null) { beginTransition(galaxy.getAttribute('data-textbook-section') || ''); return; }
    var solve = target.closest('[data-textbook-solve]');
    if (solve !== null) { solveCurrent(solve); return; }
    if (target.closest('[data-textbook-ask]') !== null) { askCurrent(); return; }
    var prev = target.closest('[data-textbook-prev]');
    if (prev !== null) { var p = questionIndex(state.address); if (p > 0) goQuestion(questions[p - 1].address, { focus: true }); return; }
    var next = target.closest('[data-textbook-next]');
    if (next !== null) { var n = questionIndex(state.address); if (n >= 0 && n < questions.length - 1) goQuestion(questions[n + 1].address, { focus: true }); return; }
  });

  window.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || state.view !== 'question') return;
    if (state.transitioning) return;
    // Leave the question through its own section; reading the first
    // back-section button in the document would jump to another question's
    // section because every hidden article carries one.
    if (state.sectionId !== '' && bySection[state.sectionId] !== undefined) goSection(state.sectionId, { focus: true });
    else goHome({ focus: true });
  });

  window.addEventListener('message', function (event) {
    var fromParent = false;
    try { fromParent = standalone || event.source === window.parent; } catch (error) { fromParent = false; }
    if (!fromParent) return;
    var message = event.data;
    if (message === null || typeof message !== 'object') return;
    if (message.type === 'pdfdesk:focus-address' && typeof message.address === 'string') {
      var address = cleanAddress(message.address);
      if (address !== '' && byAddress[address] !== undefined) goQuestion(address, { focus: true });
      return;
    }
    if (message.type === 'pdfdesk:focus-section' && typeof message.sectionId === 'string') {
      var section = cleanSection(message.sectionId);
      if (section !== '' && bySection[section] !== undefined) goSection(section, { focus: true });
      return;
    }
    if (message.type === 'pdfdesk:restore-bank-view') {
      // An explicit deep link (URL hash / search) wins over the tab's old
      // remembered view on the first load; a later navigation mirrors itself
      // into the hash, so a rebuild of the frame reopens the same question.
      if (loadedWithDeepLink && !hasNavigated) return;
      applyView(message.view);
      return;
    }
    if (message.type === 'pdfdesk:refresh-bank') {
      try { if (window.location !== null && typeof window.location.reload === 'function') window.location.reload(); } catch (error) {}
    }
  });

  window.addEventListener('hashchange', function () {
    var target = parseHashTarget();
    if (target === null) return;
    if (target.view === 'question') {
      if (state.view === 'question' && state.address === target.address) return;
      goQuestion(target.address, { focus: true });
    } else {
      if (state.view === 'section' && state.sectionId === target.sectionId) return;
      goSection(target.sectionId, { focus: true });
    }
  });

  /* --------------------------------------------------------------- start -- */
  paint();
  var initial = parseHashTarget() || parseSearchTarget();
  if (initial !== null) {
    var applied = initial.view === 'question'
      ? (initial.address !== '' && byAddress[initial.address] !== undefined ? goQuestion(initial.address, { silent: true, focus: true }) : false)
      : goSection(initial.sectionId, { silent: true, focus: true });
    if (applied) {
      loadedWithDeepLink = true;
      syncLocation();
      report();
      paint();
    }
  }
  if (data.bookId !== undefined) root.setAttribute('data-chapter-code', String(data.code || ''));
})();
`
