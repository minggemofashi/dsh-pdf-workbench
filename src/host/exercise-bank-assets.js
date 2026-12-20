/**
 * Fixed visual and interaction assets of the exercise-bank document.
 *
 * The Markdown stays content; `exercise-bank.js` renders it into a single
 * self-contained HTML file. This module owns the exercise-only design language
 * (deep-space green/lime in dark, blue-grey in light), the star-map geometry's
 * presentation, the single-question layout and the paper-only print rules.
 *
 * The bank is intentionally its own visual world: the handoff approved the
 * fluorescent deep-space direction and the user explicitly said the generic
 * plugin UI constraints yield to that effect. It still ships no network
 * resource, no external font, no dependency and no localStorage access.
 *
 * @module dsh-pdf-workbench/exercise-bank-assets
 */

export const BANK_CSS = `
/* ----------------------------------------------------------------------- *
 * Exercise bank tokens — light is blue-grey, dark is deep-space lime.
 * ----------------------------------------------------------------------- */
.pdfdesk-bank-body {
  --bk-bg: #eef3f9;
  --bk-side: #e4ecf6;
  --bk-panel: #fbfdff;
  --bk-soft: rgba(37, 75, 124, .055);
  --bk-ink: #10253a;
  --bk-ink-2: #40576d;
  --bk-muted: #6e8196;
  --bk-line: rgba(24, 57, 91, .16);
  --bk-line-strong: rgba(24, 57, 91, .28);
  --bk-accent: #2f5b9c;
  --bk-accent-ink: #f7fbff;
  --bk-glow: rgba(47, 91, 156, .13);
  --bk-orbit: #6f92ba;
  --bk-solved: #4578be;
  --bk-solved-rgb: 69, 120, 190;
  --bk-solved-ink: #f8fbff;
  --bk-unsolved: #bcc9d8;
  --bk-unsolved-rgb: 188, 201, 216;
  --bk-unsolved-ink: #33495e;
  --bk-star-solved: #8ebbef;
  --bk-star-solved-ink: #17375e;
  --bk-star-solved-ring: rgba(61, 110, 169, .64);
  --bk-star-solved-ring-strong: #285c98;
  --bk-star-solved-glow: rgba(104, 158, 222, .24);
  --bk-star-unsolved: #d5dee8;
  --bk-star-unsolved-ink: #40566c;
  --bk-star-unsolved-ring: rgba(92, 116, 143, .46);
  --bk-star-unsolved-ring-strong: #55728f;
  --bk-star-unsolved-glow: rgba(111, 139, 168, .1);
  --bk-grid: rgba(40, 82, 131, .07);
  --bk-shadow: 0 28px 90px -46px rgba(24, 48, 82, .42);
  --bk-sans: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif;
  --bk-serif: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif;
  --bk-mono: "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  background: var(--bk-bg);
  color-scheme: light;
  overflow-x: hidden;
}
html[data-theme="dark"] .pdfdesk-bank-body {
  --bk-bg: #050908;
  --bk-side: #07100d;
  --bk-panel: rgba(11, 22, 17, .88);
  --bk-soft: rgba(214, 255, 88, .055);
  --bk-ink: #f4f2e8;
  --bk-ink-2: #bdc9b8;
  --bk-muted: #819083;
  --bk-line: rgba(211, 255, 99, .16);
  --bk-line-strong: rgba(211, 255, 99, .3);
  --bk-accent: #d4ff4f;
  --bk-accent-ink: #0b1408;
  --bk-glow: rgba(210, 255, 83, .18);
  --bk-orbit: #c6ef62;
  --bk-solved: #d4ff4f;
  --bk-solved-rgb: 212, 255, 79;
  --bk-solved-ink: #0d1806;
  --bk-unsolved: #b9c7c0;
  --bk-unsolved-rgb: 185, 199, 192;
  --bk-unsolved-ink: #233029;
  --bk-star-solved: #d7ff55;
  --bk-star-solved-ink: #101c06;
  --bk-star-solved-ring: rgba(215, 255, 85, .56);
  --bk-star-solved-ring-strong: #e4ff91;
  --bk-star-solved-glow: rgba(215, 255, 85, .18);
  --bk-star-unsolved: #c4cec8;
  --bk-star-unsolved-ink: #24302b;
  --bk-star-unsolved-ring: rgba(196, 206, 200, .36);
  --bk-star-unsolved-ring-strong: #d9e1dd;
  --bk-star-unsolved-glow: rgba(196, 206, 200, .08);
  --bk-grid: rgba(206, 255, 104, .055);
  --bk-shadow: 0 32px 110px -42px rgba(0, 0, 0, .8);
  background: var(--bk-bg);
  color-scheme: dark;
}

html, body.pdfdesk-bank-body { margin: 0; padding: 0; }
body.pdfdesk-bank-body { min-height: 100vh; background: var(--bk-bg); }
.pdfdesk-doc.pdfdesk-bank {
  width: 100%; max-width: none; margin: 0; padding: 0; min-height: 100vh;
  color: var(--bk-ink); font-family: var(--bk-sans); font-size: 15px; line-height: 1.6;
  /* Re-point the generic prose colours to this document's palette. */
  --note-text: var(--bk-ink);
  --note-heading: var(--bk-ink);
  --note-text-sub: var(--bk-muted);
  --note-border: var(--bk-line);
  --note-border-strong: var(--bk-line-strong);
  --note-link: var(--bk-accent);
  --note-code-bg: var(--bk-soft);
  --note-pre-bg: var(--bk-soft);
  --note-quote-text: var(--bk-ink-2);
  --note-table-head-bg: var(--bk-soft);
  --note-zebra-bg: transparent;
  --note-missing-bg: var(--bk-soft);
  --note-missing-text: var(--bk-muted);
  --note-caption: var(--bk-muted);
  --note-highlight: color-mix(in srgb, var(--bk-accent) 28%, transparent);
}
.pdfdesk-bank *, .pdfdesk-bank *::before, .pdfdesk-bank *::after { box-sizing: border-box; }
.pdfdesk-bank [hidden] { display: none !important; }
.pdfdesk-bank button:focus-visible, .pdfdesk-bank a:focus-visible {
  outline: 2px solid var(--bk-accent); outline-offset: 3px;
}
.pdfdesk-bank a { color: var(--bk-accent); }
.pdfdesk-bank ::selection { background: color-mix(in srgb, var(--bk-accent) 36%, transparent); color: var(--bk-ink); }
.bank-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

/* ----------------------------------------------------------------------- *
 * Home: star-map cover
 * ----------------------------------------------------------------------- */
.pdfdesk-bank[data-view="home"] .bank-reader { display: none; }
.pdfdesk-bank[data-view="question"] .bank-home { display: none; }
.bank-home {
  position: relative; isolation: isolate; min-height: 100vh; overflow: hidden;
  display: flex; flex-direction: column;
  padding: clamp(22px, 3vw, 42px) clamp(24px, 4.2vw, 68px) clamp(18px, 2vw, 28px);
  background:
    radial-gradient(ellipse at 74% 44%, rgba(58, 102, 178, .17), transparent 42%),
    radial-gradient(circle at 12% 6%, rgba(255, 255, 255, .8), transparent 44%),
    linear-gradient(135deg, #f7faff 0%, #e7eff9 48%, #d5e2f0 100%);
}
html[data-theme="dark"] .bank-home {
  background:
    radial-gradient(ellipse at 76% 50%, rgba(112, 148, 44, .085) 0%, rgba(32, 57, 24, .075) 25%, transparent 46%),
    linear-gradient(135deg, #040706 0%, #070b08 52%, #030504 100%);
}
.bank-home::before {
  content: ""; position: absolute; inset: 0; z-index: -2; pointer-events: none;
  background-image:
    linear-gradient(var(--bk-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--bk-grid) 1px, transparent 1px);
  background-size: clamp(58px, 6vw, 96px) clamp(58px, 6vw, 96px);
  -webkit-mask-image: linear-gradient(to bottom, transparent 2%, #000 18%, #000 82%, transparent 99%);
  mask-image: linear-gradient(to bottom, transparent 2%, #000 18%, #000 82%, transparent 99%);
}
.bank-home-top {
  display: flex; align-items: center; justify-content: space-between; gap: 20px;
  padding-bottom: clamp(12px, 1.6vh, 18px); border-bottom: 1px solid var(--bk-line);
  color: var(--bk-muted); font: 600 11px/1.5 var(--bk-mono); letter-spacing: .13em;
}
.bank-crumb { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--bk-serif); font-size: 12px; letter-spacing: .07em; }
.bank-crumb b { color: var(--bk-ink-2); font-weight: 600; }
.bank-crumb i { font-style: normal; opacity: .45; padding: 0 8px; }
.bank-edition { display: inline-flex; align-items: center; gap: 10px; white-space: nowrap; }
.bank-edition::before { content: ""; width: 18px; height: 1px; background: var(--bk-accent); }
.bank-edition-accent { color: var(--bk-accent); font-weight: 700; letter-spacing: .12em; }
.bank-edition-sep { opacity: .5; }
.bank-home-body {
  flex: 1 1 auto; min-height: 0; display: grid; align-items: center;
  grid-template-columns: minmax(340px, .95fr) minmax(0, 1.3fr);
  gap: clamp(8px, 1.8vw, 32px); padding: clamp(14px, 2.4vh, 32px) 0;
}
.bank-intro { position: relative; z-index: 3; min-width: 0; align-self: start; padding-top: clamp(10px, 2.2vh, 26px); }
.bank-kicker {
  display: flex; align-items: center; gap: 12px; margin: 0 0 clamp(28px, 4.4vh, 46px);
  color: var(--bk-accent); font: 700 clamp(12px, .92vw, 14px)/1.25 var(--bk-mono); letter-spacing: .145em;
}
.bank-kicker-rule { width: clamp(28px, 3.2vw, 54px); height: 1px; background: currentColor; }
.bank-kicker-sep { opacity: .55; }
.pdfdesk-bank .bank-title {
  margin: clamp(72px, 14.4vh, 160px) 0 clamp(12px, 1.8vh, 20px); padding: 0; border: 0;
  color: var(--bk-ink); font-family: var(--bk-sans); font-weight: 900;
  font-size: var(--bank-title-size, clamp(88px, 11vw, 200px));
  line-height: .9; letter-spacing: -.075em; white-space: nowrap;
  text-shadow: 0 16px 60px var(--bk-glow);
}
html[data-theme="dark"] .pdfdesk-bank .bank-title { text-shadow: 0 18px 70px rgba(0, 0, 0, .62); }
p.bank-chapter {
  display: flex; align-items: center; gap: clamp(12px, 1.4vw, 20px); flex-wrap: wrap;
  margin: 0 0 clamp(42px, 6vh, 62px); color: var(--bk-ink-2);
  font: 400 clamp(22px, 2.15vw, 36px)/1.35 var(--bk-serif); letter-spacing: .06em;
}
.bank-chapter::before { content: "——"; color: var(--bk-ink-2); opacity: .7; font: 300 clamp(20px, 2vw, 34px)/1 var(--bk-serif); letter-spacing: -.05em; flex: none; }
.bank-chapter span { min-width: 0; overflow-wrap: anywhere; }
.bank-shortcuts { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin: 0 0 clamp(8px, 1.2vh, 15px); }
.bank-shortcut {
  appearance: none; border: 0; background: transparent; padding: 2px 1px; cursor: pointer;
  color: var(--bk-accent); opacity: .9; font: 700 clamp(24px, 2.2vw, 34px)/.9 var(--bk-mono);
  transition: transform .16s ease, opacity .16s ease, text-shadow .16s ease;
}
.bank-shortcut:hover, .bank-shortcut:focus-visible { opacity: 1; transform: translateY(-2px); text-shadow: 0 0 18px var(--bk-glow); }
.bank-stats {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px clamp(22px, 2.6vw, 38px);
  margin: 0; padding: 0;
  color: var(--bk-muted);
}
.bank-stat { display: flex; flex-direction: row; align-items: baseline; gap: 8px; min-width: 0; }
.bank-stat strong { color: var(--bk-accent); font: 700 clamp(17px, 1.35vw, 22px)/1 var(--bk-mono); letter-spacing: -.02em; }
.bank-stat span { font: 600 clamp(9px, .72vw, 11px)/1.2 var(--bk-mono); letter-spacing: .13em; }

.bank-sky { position: relative; z-index: 2; align-self: stretch; min-width: 0; display: flex; align-items: center; justify-content: center; }
.bank-sky::before {
  content: ""; position: absolute; z-index: -1; width: 70%; aspect-ratio: 1; border-radius: 50%;
  left: 54%; top: 50%; transform: translate(-50%, -50%); pointer-events: none;
  background: radial-gradient(circle, color-mix(in srgb, var(--bk-orbit) 18%, transparent) 0%, color-mix(in srgb, var(--bk-orbit) 8%, transparent) 28%, color-mix(in srgb, var(--bk-orbit) 3%, transparent) 48%, transparent 68%);
  opacity: .55;
}
html[data-theme="dark"] .bank-sky::before {
  background: radial-gradient(circle, rgba(201, 241, 90, .26) 0%, rgba(124, 168, 55, .14) 24%, rgba(49, 88, 34, .065) 44%, transparent 68%);
  opacity: 1;
}
/* Faint concentric guide circles outward from the orbit centre: visual
   direction only, never interactive and never mistaken for a real ring. */
.bank-sky::after {
  content: ""; position: absolute; z-index: -2; pointer-events: none; border-radius: 50%;
  left: 54%; top: 50%; width: min(132%, 1240px); aspect-ratio: 1; transform: translate(-50%, -50%); opacity: .62;
  background:
    radial-gradient(circle, transparent 0 30.8%, color-mix(in srgb, var(--bk-orbit) 15%, transparent) 30.9% 31.05%, transparent 31.15%),
    radial-gradient(circle, transparent 0 46.8%, color-mix(in srgb, var(--bk-orbit) 12%, transparent) 46.9% 47.05%, transparent 47.15%),
    radial-gradient(circle, transparent 0 62.8%, color-mix(in srgb, var(--bk-orbit) 9%, transparent) 62.9% 63.05%, transparent 63.15%),
    radial-gradient(circle, transparent 0 78.8%, color-mix(in srgb, var(--bk-orbit) 7%, transparent) 78.9% 79.05%, transparent 79.15%);
}
.bank-galaxy { width: 100%; }
.bank-orbit { position: relative; width: 107%; max-width: 1100px; aspect-ratio: 1000 / 680; margin: 0; }
.bank-orbit-map { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; display: block; }
.bank-orbit-map .bank-ring { fill: none; stroke: var(--bk-orbit); vector-effect: non-scaling-stroke; }
.bank-orbit-map .bank-ring-outer { filter: drop-shadow(0 0 4px color-mix(in srgb, var(--bk-orbit) 22%, transparent)); }
.bank-orbit-map .bank-star { fill: var(--bk-ink-2); }
.bank-orbit-map .bank-star-bright { fill: var(--bk-accent); }
.bank-orbit-map .bank-tick { stroke: var(--bk-orbit); vector-effect: non-scaling-stroke; }
.bank-orbit-map .bank-core { fill: var(--bk-bg); stroke: var(--bk-solved); vector-effect: non-scaling-stroke; }
.bank-orbit-map .bank-core-dot { fill: var(--bk-orbit); }
.bank-orbit-map .bank-axis { stroke: var(--bk-line); stroke-width: 1; vector-effect: non-scaling-stroke; stroke-dasharray: 2 8; }
.bank-core-halo { fill: var(--bk-accent); opacity: .035; }

/* A planet is one small solid dot inside a thin circular frame, with no
   printed number: once the interaction is known, the dot alone is the
   affordance. The hit area is a transparent 42px button so the drawing can
   stay delicate without making the pointer target fiddly. Selection
   enlarges only the frame — never the dot — and nothing here stacks two
   frame rings on top of one another. */
.bank-planet {
  position: absolute; z-index: 5; display: grid; place-items: center; padding: 0; margin: 0;
  left: calc(var(--bank-x) * 1%); top: calc(var(--bank-y) * 1%);
  width: 42px; height: 42px; appearance: none; border: 0; background: transparent; cursor: pointer;
  --bank-planet-colour: var(--bk-star-unsolved);
  --bank-planet-ring: var(--bk-star-unsolved-ring);
  --bank-planet-ring-strong: var(--bk-star-unsolved-ring-strong);
  --bank-planet-glow: var(--bk-star-unsolved-glow);
  --bank-planet-dot: 13px;
  --bank-planet-frame: 16px;
  transform: translate(-50%, -50%) scale(var(--bank-planet-scale, 1));
  transition: transform .32s cubic-bezier(.22, .61, .36, 1);
}
.bank-planet[data-solved="true"] {
  --bank-planet-colour: var(--bk-star-solved);
  --bank-planet-ring: var(--bk-star-solved-ring);
  --bank-planet-ring-strong: var(--bk-star-solved-ring-strong);
  --bank-planet-glow: var(--bk-star-solved-glow);
}
.bank-planet > span {
  position: relative; z-index: 2; display: block;
  width: var(--bank-planet-dot); height: var(--bank-planet-dot); border-radius: 50%;
  background: var(--bank-planet-colour);
  box-shadow: inset 0 0 0 .5px color-mix(in srgb, var(--bk-ink) 14%, transparent), 0 0 9px var(--bank-planet-glow);
  transition: transform .32s cubic-bezier(.22, .61, .36, 1), box-shadow .32s cubic-bezier(.22, .61, .36, 1);
}
.bank-planet::before {
  content: ""; position: absolute; z-index: 1; left: 50%; top: 50%;
  width: calc(var(--bank-planet-dot) + var(--bank-planet-frame)); height: calc(var(--bank-planet-dot) + var(--bank-planet-frame));
  border: 1px solid var(--bank-planet-ring); border-radius: 50%;
  transform: translate(-50%, -50%) scale(1); transform-origin: center;
  transition: transform .36s cubic-bezier(.22, .61, .36, 1), border-color .36s cubic-bezier(.22, .61, .36, 1), box-shadow .36s cubic-bezier(.22, .61, .36, 1);
  pointer-events: none;
}
.bank-planet:hover, .bank-planet:focus-visible {
  z-index: 8; transform: translate(-50%, -50%) scale(calc(var(--bank-planet-scale, 1) * 1.06));
}
.bank-planet:hover > span, .bank-planet:focus-visible > span { transform: scale(1.04); }
.bank-planet:hover::before, .bank-planet:focus-visible::before {
  transform: translate(-50%, -50%) scale(1.14); border-color: var(--bank-planet-ring-strong);
}
.bank-planet[aria-pressed="true"] {
  z-index: 8; transform: translate(-50%, -50%) scale(calc(var(--bank-planet-scale, 1) * 1.06));
}
.bank-planet[aria-pressed="true"] > span { transform: scale(1.06); box-shadow: 0 0 13px var(--bank-planet-glow); }
.bank-planet[aria-pressed="true"]::before {
  transform: translate(-50%, -50%) scale(1.5); border-color: var(--bank-planet-ring-strong);
  box-shadow: 0 0 12px var(--bank-planet-glow);
}

.bank-counter {
  position: absolute; z-index: 6; right: clamp(2px, 1vw, 14px); top: clamp(-6px, -.4vh, 0px);
  display: flex; flex-direction: column; align-items: flex-end; gap: 5px; pointer-events: none;
  color: var(--bk-ink-2); text-align: right;
}
.bank-counter strong { color: var(--bk-accent); font: 700 clamp(70px, 8vw, 140px)/.78 var(--bk-mono); letter-spacing: -.1em; }
.bank-counter span { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; font: 600 clamp(10px, .82vw, 13px)/1.15 var(--bk-mono); letter-spacing: .16em; }
.bank-counter em { font-style: normal; color: var(--bk-muted); font-size: .72em; letter-spacing: .13em; }
.bank-galaxy-foot {
  display: flex; justify-content: space-between; align-items: center; gap: 16px;
  margin: 0 2%; color: var(--bk-muted); font: 600 10px/1.3 var(--bk-mono); letter-spacing: .12em;
}
.bank-galaxy-foot span { white-space: nowrap; }

.bank-home-foot { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-top: auto; padding-top: 12px; }
.bank-foot-note { color: var(--bk-muted); font: 600 11px/1.5 var(--bk-mono); letter-spacing: .15em; white-space: nowrap; }
.bank-foot-note b { color: var(--bk-ink-2); font-weight: 600; }
.bank-foot-end { display: flex; align-items: center; justify-content: flex-end; gap: clamp(14px, 2vw, 28px); margin-left: auto; }
.bank-foot-hint { display: inline-flex; align-items: baseline; gap: 6px; color: var(--bk-ink); font: 600 clamp(12px, .95vw, 15px)/1.4 var(--bk-sans); letter-spacing: .03em; white-space: nowrap; }
.bank-foot-hint b { color: var(--bk-accent); font: 700 15px/1 var(--bk-mono); }
.bank-foot-hint i { color: var(--bk-accent); font: 500 1.2em/1 var(--bk-mono); font-style: normal; }
.bank-galaxy-nav { display: flex; align-items: center; gap: 10px; margin-left: 0; }
.bank-galaxy-btn {
  width: 38px; height: 38px; display: grid; place-items: center; appearance: none; cursor: pointer;
  border: 1px solid var(--bk-line-strong); border-radius: 50%; background: transparent; color: var(--bk-ink);
  font: 500 18px/1 var(--bk-mono); transition: background .16s ease, color .16s ease, border-color .16s ease;
}
.bank-galaxy-btn:hover:not(:disabled) { background: var(--bk-accent); color: var(--bk-accent-ink); border-color: var(--bk-accent); }
.bank-galaxy-btn:disabled { opacity: .28; cursor: default; }
.bank-galaxy-count { min-width: 68px; text-align: center; color: var(--bk-ink-2); font: 600 11px/1 var(--bk-mono); letter-spacing: .08em; }
.bank-edge-label {
  position: absolute; z-index: 1; right: clamp(8px, 1.1vw, 18px); top: 46%;
  writing-mode: vertical-rl; pointer-events: none;
  color: var(--bk-muted); opacity: .62; font: 500 10px/1 var(--bk-mono); letter-spacing: .32em; white-space: nowrap;
}
@media (max-width: 1599px) {
  .bank-edge-label { display: none; }
}

/* ----------------------------------------------------------------------- *
 * Bounty popover / bottom sheet
 * ----------------------------------------------------------------------- */
@keyframes bank-bounty-in {
  from { opacity: 0; transform: translateY(12px) scale(.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.bank-bounty {
  position: fixed; z-index: 70; width: min(332px, calc(100vw - 24px));
  padding: 18px 20px 16px; border: 1px solid var(--bk-line-strong); border-top: 2px solid var(--bk-accent);
  border-radius: 12px; background: var(--bk-panel); color: var(--bk-ink); box-shadow: var(--bk-shadow);
  backdrop-filter: none;
  animation: bank-bounty-in .46s cubic-bezier(.22, .61, .36, 1) both;
}
html[data-theme="dark"] .bank-bounty { background: #0a1410; }
.bank-bounty[data-bank-pinned="false"] { pointer-events: none; }
.bank-bounty-top { display: flex; align-items: center; gap: 10px; color: var(--bk-muted); font: 600 9px/1 var(--bk-mono); letter-spacing: .14em; }
.bank-bounty-rule { flex: 1 1 auto; height: 1px; background: var(--bk-line); }
.bank-bounty-no { color: var(--bk-accent); font: 800 12px/1 var(--bk-mono); letter-spacing: .04em; }
.pdfdesk-bank .bank-bounty-title { margin: 14px 0 6px; padding: 0; border: 0; color: var(--bk-ink); font: 650 19px/1.35 var(--bk-sans); letter-spacing: -.02em; }
p.bank-bounty-stars { margin: 0 0 11px; color: var(--bk-accent); font: 500 13px/1.3 var(--bk-mono); letter-spacing: .12em; }
p.bank-bounty-summary { margin: 0 0 14px; color: var(--bk-ink-2); font: 15px/1.68 var(--bk-serif); }
p.bank-bounty-status { display: flex; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 8px; color: var(--bk-ink); font: 600 11px/1.5 var(--bk-sans); }
.bank-bounty-status span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.bank-bounty-status span::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--bk-muted); opacity: .45; }
.bank-bounty-status span[data-state="on"]::before { background: var(--bk-accent); opacity: 1; }
p.bank-bounty-tags { margin: 0 0 14px; color: var(--bk-muted); font: 500 11px/1.5 var(--bk-mono); letter-spacing: .02em; }
p.bank-bounty-tags:empty { display: none; }
p.bank-bounty-hint { margin: 13px 0 0; color: var(--bk-muted); font: 11px/1.4 var(--bk-sans); }
.bank-cta {
  display: inline-flex; align-items: center; justify-content: center; gap: 12px;
  border: 1px solid var(--bk-accent); border-radius: 999px; padding: 9px 16px;
  background: var(--bk-accent); color: var(--bk-accent-ink); cursor: pointer;
  font: 650 13px/1.2 var(--bk-sans); letter-spacing: .02em;
  transition: transform .16s ease, filter .16s ease, background .16s ease;
}
.bank-cta:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.04); }
.bank-cta:disabled { opacity: .5; cursor: default; }
.bank-bounty .bank-cta { width: 100%; margin-top: 2px; }
.bank-bounty[data-bank-pinned="false"] .bank-cta { display: none; }
.bank-bounty[data-bank-pinned="true"] p.bank-bounty-hint { display: none; }
.bank-bounty[data-bank-pinned="true"] p.bank-bounty-tags { margin-bottom: 12px; }

/* ----------------------------------------------------------------------- *
 * Arrival animation overlay (about 1.3s, reduced-motion skips in script)
 * ----------------------------------------------------------------------- */
.bank-arrival { position: fixed; inset: 0; z-index: 200; overflow: hidden; pointer-events: none; background: var(--bk-bg); }
.pdfdesk-bank[data-bank-arriving="true"] .bank-home { visibility: hidden; }
.bank-arrival-streaks {
  position: absolute; left: 50%; top: 50%; width: 190vmax; height: 190vmax; margin: -95vmax 0 0 -95vmax;
  border-radius: 50%; opacity: 0;
  background: repeating-conic-gradient(from 0deg, transparent 0deg 6deg, var(--bk-accent) 6.2deg, transparent 6.6deg 13deg);
  -webkit-mask-image: radial-gradient(circle, transparent 0 9%, #000 30%, #000 58%, transparent 78%);
  mask-image: radial-gradient(circle, transparent 0 9%, #000 30%, #000 58%, transparent 78%);
  filter: blur(0);
}
.bank-arrival-planet {
  position: absolute; left: 0; top: 0; width: 54px; height: 54px; border-radius: 50%;
  --bank-planet-colour: var(--bk-star-unsolved); --bank-planet-ink: var(--bk-star-unsolved-ink);
  background-color: var(--bank-planet-colour);
  box-shadow: 0 0 0 7px color-mix(in srgb, var(--bank-planet-colour) 10%, transparent), 0 0 70px 14px color-mix(in srgb, var(--bank-planet-colour) 42%, transparent);
  will-change: transform, filter, opacity;
}
.bank-arrival-planet[data-solved="true"] { --bank-planet-colour: var(--bk-star-solved); }
.bank-arrival-label {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  color: var(--bk-accent); font: 700 11px/1 var(--bk-mono); letter-spacing: .28em; opacity: .92;
}

/* ----------------------------------------------------------------------- *
 * Single-question reader
 * ----------------------------------------------------------------------- */
.bank-reader { position: relative; display: grid; grid-template-columns: 286px minmax(0, 1fr); min-height: 100vh; background: var(--bk-bg); }
.bank-toc {
  position: sticky; top: 0; z-index: 40; height: 100vh; overflow-y: auto; display: flex; flex-direction: column;
  padding: 26px 18px 20px; border-right: 1px solid var(--bk-line); background: var(--bk-side);
}
.bank-toc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 0 8px 16px; border-bottom: 1px solid var(--bk-line); }
.bank-toc-kicker { display: block; margin-bottom: 7px; color: var(--bk-accent); font: 700 9px/1 var(--bk-mono); letter-spacing: .16em; }
.bank-toc-head h2 { margin: 0; padding: 0; border: 0; color: var(--bk-ink); font: 650 18px/1.25 var(--bk-sans); letter-spacing: -.01em; }
p.bank-toc-mention { margin: 12px 4px 18px; color: var(--bk-muted); font: 11px/1.5 var(--bk-sans); }
.bank-toc-close { display: none; width: 32px; height: 32px; border: 1px solid var(--bk-line); border-radius: 50%; background: transparent; color: var(--bk-ink); cursor: pointer; font: 400 18px/1 var(--bk-sans); }
.bank-toc-list { display: flex; flex-direction: column; gap: 2px; }
.bank-toc-item {
  display: grid; grid-template-columns: 26px minmax(0, 1fr) 5px; align-items: center; gap: 10px;
  width: 100%; padding: 10px 9px; border: 0; border-left: 2px solid transparent; border-radius: 0 6px 6px 0;
  background: transparent; color: var(--bk-ink-2); text-align: left; cursor: pointer;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.bank-toc-item:hover { background: var(--bk-soft); color: var(--bk-ink); }
.bank-toc-item[aria-current="true"] { border-left-color: var(--bk-accent); background: var(--bk-soft); color: var(--bk-ink); }
.bank-toc-no { color: var(--bk-muted); font: 600 11px/1 var(--bk-mono); }
.bank-toc-item[aria-current="true"] .bank-toc-no { color: var(--bk-accent); }
.bank-toc-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 500 13px/1.45 var(--bk-sans); }
.bank-toc-dot { width: 5px; height: 5px; border-radius: 50%; background: transparent; border: 1px solid var(--bk-muted); opacity: .6; }
.bank-toc-dot[data-solved="true"] { border: 0; background: var(--bk-solved); opacity: 1; }
.bank-toc-foot { margin-top: auto; padding: 16px 8px 0; color: var(--bk-muted); font: 10px/1.55 var(--bk-mono); letter-spacing: .04em; }
.bank-toc-scrim { display: none; }

.bank-main { min-width: 0; display: flex; flex-direction: column; }
.bank-qtoolbar {
  position: sticky; top: 0; z-index: 30; display: grid; grid-template-columns: auto minmax(120px, 1fr) auto;
  grid-template-areas: "left progress right"; align-items: center; gap: 18px;
  padding: 12px clamp(20px, 3vw, 42px); border-bottom: 1px solid var(--bk-line);
  background: var(--bk-bg);
}
.bank-qtools-left { grid-area: left; display: flex; align-items: center; gap: 8px; }
.bank-qtools-right { grid-area: right; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px 16px; }
.bank-progress { grid-area: progress; display: flex; align-items: center; justify-content: center; gap: 5px; min-width: 0; color: var(--bk-muted); font: 600 11px/1 var(--bk-mono); }
.bank-progress-label { margin-right: 9px; letter-spacing: .06em; white-space: nowrap; }
.bank-progress strong { color: var(--bk-accent); font: 700 16px/1 var(--bk-mono); }
.bank-progress-total { white-space: nowrap; }
.bank-progress-track { width: clamp(34px, 5vw, 72px); height: 2px; margin-left: 8px; background: var(--bk-line); overflow: hidden; }
.bank-progress-track i { display: block; width: 100%; height: 100%; background: var(--bk-accent); transform-origin: left center; transform: scaleX(var(--bank-progress, 0)); transition: transform .16s ease; }
.bank-backbtn, .bank-toc-toggle, .bank-stepnav button, .bank-printbtns button, .bank-linkbtn {
  appearance: none; border: 0; background: transparent; color: var(--bk-ink-2); cursor: pointer;
  padding: 6px 8px; border-radius: 6px; font: 600 12px/1.2 var(--bk-sans); white-space: nowrap;
  transition: background .15s ease, color .15s ease;
}
.bank-backbtn:hover, .bank-toc-toggle:hover, .bank-stepnav button:hover:not(:disabled), .bank-printbtns button:hover, .bank-linkbtn:hover { background: var(--bk-soft); color: var(--bk-ink); }
.bank-toc-toggle { display: none; border: 1px solid var(--bk-line); }
.bank-stepnav, .bank-printbtns { display: flex; align-items: center; gap: 2px; }
.bank-printbtns { padding-left: 10px; border-left: 1px solid var(--bk-line); }
.bank-stepnav button:disabled { opacity: .3; cursor: default; }
.bank-printbtns button { font-size: 11px; color: var(--bk-muted); }
.bank-printbtns button:disabled { opacity: .45; cursor: default; }

.bank-question-viewport { flex: 1 1 auto; padding: clamp(30px, 4.4vw, 64px) clamp(24px, 5vw, 68px) 84px; }
.bank-question { max-width: 940px; margin: 0 auto; outline: none; }
.bank-qhead { display: flex; align-items: flex-start; gap: clamp(14px, 2.4vw, 28px); margin: 0 0 30px; padding-bottom: 24px; border-bottom: 1px solid var(--bk-line); }
.bank-qno { flex: none; display: flex; flex-direction: column; align-items: flex-start; min-width: clamp(58px, 6vw, 86px); color: var(--bk-accent); font-family: var(--bk-mono); line-height: .8; }
.bank-qno span { margin-bottom: 8px; color: var(--bk-muted); font-size: 9px; font-weight: 600; letter-spacing: .14em; }
.bank-qno strong { font-size: clamp(48px, 5.1vw, 76px); font-weight: 800; letter-spacing: -.09em; }
.bank-qheading { min-width: 0; padding-top: 4px; }
p.bank-qkicker { margin: 0 0 9px; color: var(--bk-muted); font: 600 10px/1.4 var(--bk-mono); letter-spacing: .1em; }
.pdfdesk-bank .bank-qtitle { margin: 0; padding: 0; border: 0; color: var(--bk-ink); font: 650 clamp(25px, 2.8vw, 42px)/1.25 var(--bk-sans); letter-spacing: -.035em; }
.bank-qmeta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin-top: 12px; }
.bank-qstars { color: var(--bk-accent); font: 500 13px/1.3 var(--bk-mono); letter-spacing: .14em; }
.bank-qtag { display: inline-flex; align-items: center; padding: 3px 9px; border: 1px solid var(--bk-line); border-radius: 999px; color: var(--bk-ink-2); font: 11px/1.2 var(--bk-sans); }
.bank-linkbtn { margin-left: auto; padding: 5px 3px; color: var(--bk-muted); font-size: 11px; text-decoration: underline; text-decoration-color: var(--bk-line-strong); text-underline-offset: 3px; }
.bank-linkbtn:hover { text-decoration-color: currentColor; }

.bank-statement { position: relative; margin: 0 0 4px; padding-left: clamp(16px, 2vw, 26px); border-left: 2px solid var(--bk-accent); }
.bank-sectionlabel, .bank-panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; margin: 0 0 16px; }
.bank-sectionlabel span { color: var(--bk-ink); font: 650 13px/1.2 var(--bk-sans); letter-spacing: .06em; }
.bank-sectionlabel i, .bank-panel-head > span { color: var(--bk-muted); font: 600 9px/1.2 var(--bk-mono); letter-spacing: .15em; font-style: normal; text-transform: uppercase; }
.bank-prose { max-width: 760px; color: var(--bk-ink); font: 400 clamp(16px, 1.15vw, 18px)/1.95 var(--bk-serif); letter-spacing: .012em; overflow-wrap: anywhere; }
.bank-prose > :first-child { margin-top: 0; }
.bank-prose > :last-child { margin-bottom: 0; }
.bank-prose p { margin: 0 0 1.05em; }
.bank-prose h1, .bank-prose h2, .bank-prose h3, .bank-prose h4 { margin: 1.25em 0 .5em; padding: 0; border: 0; color: var(--bk-ink); font-family: var(--bk-sans); line-height: 1.35; }
.bank-prose ul, .bank-prose ol { margin: .55em 0 1em; padding-left: 1.7em; }
.bank-prose li { margin: .24em 0; }
.bank-prose .katex-display { margin: 1.15em 0; padding: .15em 0; overflow-x: auto; overflow-y: hidden; }
.bank-prose .katex { font-size: 1.05em; }
.bank-prose blockquote { margin: 1em 0; padding: 2px 0 2px 16px; border-left: 2px solid var(--bk-line-strong); color: var(--bk-ink-2); }
.bank-prose code { padding: .1em .34em; border-radius: 4px; background: var(--bk-soft); color: var(--bk-ink); font-size: .88em; }
.bank-prose pre { overflow-x: auto; padding: 14px 16px; border: 1px solid var(--bk-line); border-radius: 8px; background: var(--bk-soft); color: var(--bk-ink); font-size: .84em; line-height: 1.65; }
.bank-prose pre code { padding: 0; background: transparent; }
.bank-prose table { width: 100%; margin: 1em 0; border-collapse: collapse; font-size: .9em; }
.bank-prose th, .bank-prose td { padding: 7px 10px; border: 1px solid var(--bk-line); text-align: left; }
.bank-prose th { background: var(--bk-soft); font-family: var(--bk-sans); }
.bank-prose img { max-width: 100%; height: auto; border-radius: 6px; }
.bank-prose hr { margin: 1.7em 0; border: 0; border-top: 1px solid var(--bk-line); }
.bank-prose .katex-error { color: #b65b4e; }

.bank-actbar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 16px; margin: 28px 0 0; padding-top: 20px; border-top: 1px solid var(--bk-line); }
.bank-reveal { min-width: 108px; padding: 10px 20px; font-size: 13px; }
.bank-reveal[aria-expanded="true"] { background: transparent; color: var(--bk-ink); }
.bank-askai { padding: 10px 18px; border-color: var(--bk-line-strong); background: transparent; color: var(--bk-ink); font-size: 13px; }
.bank-askai:hover:not(:disabled) { border-color: var(--bk-accent); background: var(--bk-soft); color: var(--bk-ink); filter: none; }
.bank-tabs { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; padding: 3px; border: 1px solid var(--bk-line); border-radius: 999px; }
.bank-tab {
  appearance: none; border: 0; border-radius: 999px; padding: 7px 13px; background: transparent;
  color: var(--bk-muted); cursor: pointer; font: 600 12px/1.25 var(--bk-sans); white-space: nowrap;
  transition: background .15s ease, color .15s ease;
}
.bank-tab:hover { color: var(--bk-ink); }
.bank-tab[aria-selected="true"] { background: var(--bk-soft); color: var(--bk-ink); box-shadow: inset 0 0 0 1px var(--bk-line); }
.bank-tab[data-bank-present="true"]::after { content: ""; display: inline-block; width: 4px; height: 4px; margin-left: 6px; border-radius: 50%; background: var(--bk-accent); vertical-align: 2px; }

.bank-panel { margin-top: 22px; padding: clamp(22px, 2.8vw, 36px); border: 1px solid var(--bk-line); border-radius: 14px; background: var(--bk-panel); box-shadow: var(--bk-shadow); }
.bank-panel-head { flex-wrap: wrap; align-items: center; padding-bottom: 14px; margin-bottom: 24px; border-bottom: 1px solid var(--bk-line); }
.bank-panel-head h3 { margin: 0; padding: 0; border: 0; color: var(--bk-ink); font: 650 15px/1.3 var(--bk-sans); letter-spacing: .03em; }
.bank-panel-head > .bank-panel-regen { margin: 0 0 0 auto; padding: 6px 12px; }
.bank-proof-prose { max-width: 760px; }
.bank-proof-prose > p:not(:first-child), .bank-step-proof .bank-prose > p:not(:first-child) { text-indent: 2em; }

.bank-steps { display: flex; flex-direction: column; }
.bank-step { position: relative; margin: 0 0 0 20px; padding: 0 0 32px 38px; border-left: 1px solid var(--bk-line); }
.bank-step:last-child { padding-bottom: 0; border-left-color: transparent; }
.bank-step-no {
  position: absolute; left: -18px; top: 0; width: 36px; height: 36px; display: grid; place-items: center;
  border: 1px solid var(--bk-accent); border-radius: 50%; background: var(--bk-bg); color: var(--bk-accent);
  font: 700 11px/1 var(--bk-mono);
}
.pdfdesk-bank .bank-step-title { margin: 3px 0 11px; padding: 0; border: 0; color: var(--bk-ink); font: 650 clamp(18px, 1.6vw, 22px)/1.4 var(--bk-sans); letter-spacing: -.015em; }
.bank-step-title p { margin: 0; }
.bank-step-statement { margin-bottom: 4px; }
.bank-step-proof { margin-top: 16px; padding: 15px 18px 1px; border-left: 2px solid var(--bk-line); border-radius: 0 10px 10px 0; background: var(--bk-soft); }
.bank-step-proof-label { margin-bottom: 11px; color: var(--bk-muted); font: 700 9px/1 var(--bk-mono); letter-spacing: .15em; }
.bank-step-proof > summary { cursor: pointer; }
.bank-step-proof:not([open]) { padding-bottom: 14px; }
.bank-step-proof:not([open]) > .bank-step-proof-label { margin-bottom: 0; }
.bank-step-proof .bank-prose { font-size: clamp(15px, 1.05vw, 17px); }

.bank-empty { margin: 4px 0 0; padding: 24px; border: 1px dashed var(--bk-line-strong); border-radius: 10px; background: var(--bk-soft); color: var(--bk-ink-2); font: 14px/1.7 var(--bk-sans); }
.bank-empty-title { margin: 0 0 6px; color: var(--bk-ink); font: 650 16px/1.4 var(--bk-sans); }
.bank-empty p { margin: 0 0 10px; }
.bank-empty p:last-child { margin-bottom: 0; }
.bank-empty-note { color: var(--bk-muted); font-size: 12px; }
.bank-btn {
  display: inline-flex; align-items: center; justify-content: center; margin-top: 4px; padding: 8px 14px;
  border: 1px solid var(--bk-line-strong); border-radius: 999px; background: transparent; color: var(--bk-ink);
  cursor: pointer; font: 600 12px/1.2 var(--bk-sans); transition: background .15s ease, border-color .15s ease;
}
.bank-btn:hover { background: var(--bk-soft); border-color: var(--bk-accent); }
.bank-btn-solid { border-color: var(--bk-accent); background: var(--bk-accent); color: var(--bk-accent-ink); }
.bank-btn-solid:hover { filter: brightness(1.04); background: var(--bk-accent); }
.bank-empty[data-bank-waiting="true"] { border-style: solid; border-color: var(--bk-line); }

/* ----------------------------------------------------------------------- *
 * Narrow / split-pane reader
 * ----------------------------------------------------------------------- */
.bank-toc-scrim {
  position: fixed; inset: 0; z-index: 39; display: none; margin: 0; padding: 0; border: 0;
  background: rgba(3, 8, 12, .52); cursor: pointer;
}
@media (max-width: 1040px) {
  .bank-reader { display: block; }
  .bank-toc {
    position: fixed; left: 0; top: 0; bottom: 0; width: min(82vw, 320px); height: auto;
    transform: translateX(-104%); transition: transform .18s ease;
  }
  /* A closed drawer must cast no shadow: translateX(-104%) left its 70px blur
     bleeding into the narrow page's left edge (2026-12-16 light-mode report). */
  .bank-reader[data-toc-open="true"] .bank-toc { transform: translateX(0); box-shadow: 30px 0 70px -36px rgba(0, 0, 0, .6); }
  .bank-reader[data-toc-open="true"] .bank-toc-scrim { display: block; }
  .bank-toc-close { display: inline-grid; place-items: center; }
  .bank-toc-toggle { display: inline-flex; align-items: center; }
  .bank-qtoolbar { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "left progress" "right right"; gap: 9px 14px; padding: 11px clamp(16px, 3vw, 30px); }
  .bank-qtools-right { justify-content: space-between; }
  .bank-question-viewport { padding: clamp(26px, 4.5vw, 46px) clamp(18px, 4vw, 42px) 68px; }
}
@media (max-width: 1100px) {
  .bank-home { padding: 18px 20px 14px; }
  .bank-home-top { padding-bottom: 12px; gap: 12px; }
  .bank-edition { gap: 7px; font-size: 9px; letter-spacing: .1em; }
  .bank-edition::before { width: 12px; }
  .bank-home-body { grid-template-columns: minmax(0, 1fr); align-items: start; gap: 8px; padding: clamp(14px, 2.2vh, 24px) 0 2px; }
  .bank-intro { display: block; padding-top: 0; }
  .bank-kicker { margin-bottom: 9px; font-size: clamp(10px, 1.45vw, 12px); letter-spacing: .1em; gap: 8px; }
  .bank-kicker-rule { width: 24px; }
  .pdfdesk-bank .bank-title { margin: 0 0 12px; font-size: var(--bank-title-size-sm, clamp(54px, 12vw, 88px)); line-height: .95; }
  p.bank-chapter { margin-bottom: 14px; font-size: clamp(18px, 2.8vw, 25px); gap: 10px; }
  .bank-shortcuts { margin: 0 0 5px; gap: 2px 10px; }
  .bank-shortcut { font-size: clamp(23px, 3.2vw, 30px); }
  .bank-stats { gap: 9px 20px; }
  .bank-stat strong { font-size: 18px; }
  .bank-stat span { font-size: 9px; }
  .bank-sky { min-height: 0; }
  .bank-sky::before, .bank-sky::after { left: 50%; }
  .bank-orbit { width: 100%; max-width: 900px; margin: 0 auto; }
  .bank-counter { top: 4px; right: clamp(2px, 2vw, 16px); gap: 3px; }
  .bank-counter strong { font-size: clamp(54px, 9.4vw, 100px); }
  .bank-counter span { font-size: clamp(8px, .95vw, 11px); }
  .bank-galaxy-foot { margin: 0; font-size: clamp(7.5px, .95vw, 10px); }
  .bank-edge-label { display: none; }
  .bank-home-foot { margin-top: 8px; align-items: center; gap: 8px 14px; flex-wrap: wrap; }
  .bank-foot-note { font-size: 9px; }
  .bank-foot-end { gap: 16px; flex-wrap: wrap; }
  .bank-foot-hint { font-size: clamp(11px, 1.45vw, 14px); }
  .bank-galaxy-count { min-width: 56px; font-size: 10px; }
  .bank-galaxy-btn { width: 34px; height: 34px; }
  .bank-planet { width: 38px; height: 38px; --bank-planet-dot: 12px; --bank-planet-frame: 14px; }
  .bank-bounty { left: 10px !important; right: 10px !important; top: auto !important; bottom: 10px; width: auto; padding: 15px 17px 14px; }
  .bank-bounty-title { margin-top: 10px; font-size: 18px; }
  p.bank-bounty-summary { margin-bottom: 11px; font-size: 14px; }
  p.bank-bounty-tags { margin-bottom: 10px; }
  .bank-bounty .bank-cta { padding: 10px 16px; }
}
@media (max-width: 940px) {
  .pdfdesk-bank .bank-qtitle { font-size: clamp(24px, 5vw, 32px); }
  .bank-qno { min-width: 52px; }
  .bank-qno strong { font-size: clamp(42px, 9vw, 58px); }
  .bank-qhead { gap: 12px; margin-bottom: 24px; padding-bottom: 18px; }
  .bank-qtools-right { gap: 6px 8px; justify-content: flex-start; }
  .bank-printbtns { padding-left: 0; border-left: 0; }
  .bank-step { margin-left: 15px; padding-left: 30px; }
  .bank-step-no { left: -16px; width: 32px; height: 32px; font-size: 10px; }
  .bank-panel { padding: 20px 16px; border-radius: 12px; }
  .bank-prose { font-size: 16.5px; line-height: 1.9; }
  .bank-statement { padding-left: 15px; }
  .bank-linkbtn { margin-left: 0; }
}
@media (max-width: 600px) {
  .bank-edition { display: none; }
  .bank-galaxy-foot { font-size: 7.5px; letter-spacing: .07em; }
}
@media (max-width: 460px) {
  .bank-home { padding-left: 14px; padding-right: 14px; }
  .bank-progress-label { display: none; }
  .bank-progress-track { width: 28px; margin-left: 3px; }
  .bank-stepnav button, .bank-printbtns button { padding-left: 5px; padding-right: 5px; }
  .bank-qtoolbar { padding-left: 10px; padding-right: 10px; }
  .bank-question-viewport { padding-left: 14px; padding-right: 14px; }
  .bank-tabs { width: 100%; }
  .bank-tab { flex: 1 1 auto; padding-left: 9px; padding-right: 9px; }
  .bank-reveal { width: 100%; }
  .bank-actbar { align-items: stretch; }
  .bank-empty { padding: 18px 14px; }
}
@media (max-width: 380px) {
  .bank-planet { --bank-planet-dot: 11px; --bank-planet-frame: 13px; width: 36px; height: 36px; }
  .bank-planet[aria-pressed="true"]::before { transform: translate(-50%, -50%) scale(1.36); }
  .bank-foot-hint { font-size: 10.5px; white-space: normal; }
}

/* ----------------------------------------------------------------------- *
 * Reduced motion: keep the look, remove every non-essential transition.
 * ----------------------------------------------------------------------- */
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-bank *, .pdfdesk-bank *::before, .pdfdesk-bank *::after {
    animation-duration: .01ms !important; animation-iteration-count: 1 !important;
    transition-duration: .01ms !important; scroll-behavior: auto !important;
  }
}

/* ----------------------------------------------------------------------- *
 * Paper: white, black, no star map, no controls. The reader script marks the
 * root data-print="all|current"; a print triggered on home matches neither and
 * produces no map or reader chrome.
 * ----------------------------------------------------------------------- */
@media print {
  html, html[data-theme] { background: #fff !important; }
  body.pdfdesk-bank-body, html[data-theme="dark"] .pdfdesk-bank-body {
    min-height: 0 !important; background: #fff !important; color: #111 !important; color-scheme: light !important;
  }
  .pdfdesk-bank, html[data-theme="dark"] .pdfdesk-bank {
    --bk-bg: #fff; --bk-side: #fff; --bk-panel: #fff; --bk-soft: #f5f5f5;
    --bk-ink: #111; --bk-ink-2: #222; --bk-muted: #555; --bk-line: #c8c8c8; --bk-line-strong: #999;
    --bk-accent: #111; --bk-accent-ink: #fff; --bk-glow: transparent;
    --bk-solved: #111; --bk-unsolved: #777; --note-text: #111; --note-heading: #111;
    --note-text-sub: #444; --note-border: #c8c8c8; --note-border-strong: #999;
    --note-link: #111; --note-code-bg: #f2f2f2; --note-pre-bg: #f7f7f7;
    min-height: 0 !important; padding: 0 !important; color: #111 !important; background: #fff !important;
  }
  .bank-home, .bank-bounty, .bank-arrival, .bank-toc, .bank-toc-scrim, .bank-qtoolbar,
  .bank-actbar, .bank-linkbtn, .bank-empty .bank-btn, .bank-panel-regen, .bank-galaxy-nav, .bank-foot-note {
    display: none !important;
  }
  .bank-reader { display: block !important; min-height: 0 !important; background: #fff !important; }
  .bank-main { display: block !important; }
  .bank-question-viewport { padding: 0 !important; }
  .bank-question { display: none !important; max-width: none !important; margin: 0 !important; padding: 0 !important; color: #111 !important; }
  .pdfdesk-bank[data-print="all"] .bank-question { display: block !important; }
  .pdfdesk-bank[data-print="all"] .bank-question + .bank-question { break-before: page; page-break-before: always; }
  .pdfdesk-bank[data-print="current"] .bank-question[data-bank-print-current="true"] { display: block !important; }

  .bank-qhead { margin-bottom: 16px; padding-bottom: 12px; break-inside: avoid; }
  .bank-qno { color: #111; }
  .bank-qno span { color: #555; }
  .pdfdesk-bank .bank-qtitle { color: #111; font-size: 19pt; }
  .bank-qkicker, .bank-qstars, .bank-qmeta { color: #333; }
  .bank-qtag { color: #333; }
  .bank-statement { margin-bottom: 14px; }
  .bank-sectionlabel { margin-bottom: 7px; }
  .bank-sectionlabel span, .bank-sectionlabel i { color: #111; }
  .bank-prose { max-width: none; color: #111; font-size: 11.5pt; line-height: 1.78; }
  .bank-prose p { margin-bottom: .72em; }
  .bank-prose .katex-display { margin: .7em 0; overflow: visible; }
  .bank-prose pre, .bank-prose code { white-space: pre-wrap; overflow-wrap: anywhere; }

  .bank-panel {
    display: none !important; margin: 12px 0 0 !important; padding: 0 !important; border: 0 !important;
    border-radius: 0 !important; background: #fff !important; box-shadow: none !important;
  }
  .pdfdesk-bank[data-print="all"] .bank-panel[data-bank-panel="answer"] { display: block !important; }
  .pdfdesk-bank[data-print="current"][data-print-tab="answer"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="answer"],
  .pdfdesk-bank[data-print="current"][data-print-tab="same"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="same"],
  .pdfdesk-bank[data-print="current"][data-print-tab="steps"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="steps"],
  .pdfdesk-bank[data-print="current"][data-print-tab="auto"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="auto"] {
    display: block !important;
  }
  .bank-panel-head { margin-bottom: 10px; padding-bottom: 7px; break-after: avoid; }
  .bank-panel-head h3, .bank-panel-head > span { color: #111; }
  .bank-empty { border: 0; padding: 0; background: transparent; color: #333; break-inside: avoid; }
  .bank-empty-title { color: #111; font-size: 12pt; }
  .bank-empty-note { color: #444; }
  .bank-empty > p:not(.bank-empty-title) { display: none !important; }
  .bank-step { break-inside: avoid; padding-bottom: 18px; margin-left: 14px; padding-left: 28px; }
  .bank-step:last-child { padding-bottom: 0; }
  .bank-step-no { left: -13px; width: 26px; height: 26px; background: #fff; color: #111; border-color: #333; font-size: 9pt; }
  .pdfdesk-bank .bank-step-title { margin: 1px 0 7px; color: #111; font-size: 13pt; }
  .bank-step-proof { margin-top: 10px; padding: 10px 12px 1px; border-left-color: #999; background: #f8f8f8; break-inside: avoid; }
  .bank-step-proof-label { color: #555; margin-bottom: 6px; }
  .bank-step-proof .bank-prose { font-size: 11pt; }
  .bank-proof-prose > p:not(:first-child), .bank-step-proof .bank-prose > p:not(:first-child) { text-indent: 2em; }
  a { color: #111 !important; text-decoration: underline; }
}
`

export const BANK_SCRIPT = String.raw`(function () {
  var root = document.querySelector('[data-bank-root]');
  var dataNode = document.getElementById('bank-data');
  if (root === null || dataNode === null) return;
  var data;
  try { data = JSON.parse(dataNode.textContent || '{}'); } catch (error) { return; }
  var questions = Array.isArray(data.questions) ? data.questions : [];
  var pages = Array.isArray(data.pages) ? data.pages : [];
  if (questions.length === 0) return;
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches === true; } catch (error) { reduceMotion = false; }
  var state = {
    view: 'home', index: -1, tab: '', galaxy: 0, selected: -1, hovered: -1,
    waiting: null, pendingAutoBefore: null, entering: false, tocOpen: false
  };
  var lastRequestAt = 0;
  var panels = Array.prototype.slice.call(root.querySelectorAll('[data-bank-panel]'));
  var articles = Array.prototype.slice.call(root.querySelectorAll('[data-bank-question]'));
  var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-bank-tab]'));
  var tocItems = Array.prototype.slice.call(root.querySelectorAll('[data-bank-jump]'));
  var planetButtons = Array.prototype.slice.call(root.querySelectorAll('[data-bank-planet]'));
  var galaxies = Array.prototype.slice.call(root.querySelectorAll('[data-bank-galaxy]'));
  var shortcutPages = Array.prototype.slice.call(root.querySelectorAll('[data-bank-shortcuts-page]'));
  var bounty = root.querySelector('[data-bank-bounty]');
  var arrival = root.querySelector('[data-bank-arrival]');
  var arrivalPlanet = root.querySelector('[data-bank-arrival-planet]');
  var lastGalaxyButton = null;

  function pad2(value) { var text = String(value); return text.length < 2 ? '0' + text : text; }
  function parentWindow() { return window.parent !== window ? window.parent : null; }
  function findQuestion(selector, value) {
    for (var i = 0; i < questions.length; i += 1) {
      if (String(questions[i][selector]) === String(value)) return questions[i];
    }
    return null;
  }
  function questionAt(index) {
    return Number.isInteger(index) && index >= 0 && index < questions.length ? questions[index] : null;
  }
  function currentQuestion() { return questionAt(state.index); }
  function pageOf(index) {
    if (!questions[index]) return 0;
    return typeof questions[index].page === 'number' ? questions[index].page : Math.floor(index / 10);
  }
  function activeArticle() {
    return articles.filter(function (node) { return Number(node.getAttribute('data-bank-question')) === state.index; })[0] || null;
  }
  function panelOf(tab, index) {
    var wanted = typeof index === 'number' ? index : state.index;
    return panels.filter(function (node) {
      var owner = node.closest ? node.closest('[data-bank-question]') : null;
      return String(node.getAttribute('data-bank-panel')) === tab
        && owner !== null && Number(owner.getAttribute('data-bank-question')) === wanted;
    })[0] || null;
  }
  function sigOf(tab) {
    var panel = panelOf(tab);
    return panel === null ? '' : String(panel.getAttribute('data-bank-sig') || '');
  }
  function hasContent(question, tab) {
    if (tab === 'answer') return question.solved === true;
    return question[tab] === true;
  }
  function clearSelection() {
    state.selected = -1;
    state.hovered = -1;
    planetButtons.forEach(function (button) { button.setAttribute('aria-pressed', 'false'); });
    if (bounty !== null) { bounty.hidden = true; bounty.setAttribute('data-bank-pinned', 'false'); }
  }
  function currentPlanet(index) {
    return planetButtons.filter(function (button) { return Number(button.getAttribute('data-bank-planet')) === index; })[0] || null;
  }
  function placeBounty(button) {
    if (bounty === null || button === null || bounty.hidden) return;
    if (window.innerWidth <= 1100) {
      bounty.style.left = '';
      bounty.style.top = '';
      return;
    }
    var rect = button.getBoundingClientRect();
    var width = bounty.offsetWidth || 332;
    var height = bounty.offsetHeight || 270;
    var gap = 20;
    var left = rect.right + gap;
    if (left + width > window.innerWidth - 14) left = rect.left - width - gap;
    if (left < 14) left = Math.max(14, Math.min(window.innerWidth - width - 14, rect.left - width / 2));
    var top = rect.top + rect.height / 2 - height / 2;
    if (top < 14) top = 14;
    if (top + height > window.innerHeight - 14) top = Math.max(14, window.innerHeight - height - 14);
    bounty.style.left = Math.round(left) + 'px';
    bounty.style.top = Math.round(top) + 'px';
  }
  function paintBounty(index, pinned) {
    var question = questionAt(index);
    if (bounty === null || question === null || state.view !== 'home') {
      if (bounty !== null) bounty.hidden = true;
      return;
    }
    var number = bounty.querySelector('[data-bank-bounty-number]');
    var title = bounty.querySelector('[data-bank-bounty-title]');
    var stars = bounty.querySelector('[data-bank-bounty-stars]');
    var summary = bounty.querySelector('[data-bank-bounty-summary]');
    var tags = bounty.querySelector('[data-bank-bounty-tags]');
    var status = bounty.querySelector('[data-bank-bounty-status]');
    if (number !== null) number.textContent = question.number;
    if (title !== null) title.textContent = question.title;
    if (stars !== null) stars.textContent = question.stars;
    if (summary !== null) summary.textContent = question.summary;
    if (tags !== null) tags.textContent = question.tags;
    if (status !== null) {
      status.textContent = '';
      var labels = question.statusItems || [];
      for (var i = 0; i < labels.length; i += 1) {
        var item = document.createElement('span');
        item.textContent = labels[i].label;
        item.setAttribute('data-state', labels[i].on === true ? 'on' : 'off');
        status.appendChild(item);
      }
    }
    bounty.hidden = false;
    bounty.setAttribute('data-bank-pinned', pinned === true ? 'true' : 'false');
    // A click may only pin a card the hover preview already showed. Replaying
    // the same entrance keeps that click's hand-over smooth instead of snapping.
    if (pinned === true) {
      bounty.style.animation = 'none';
      void bounty.offsetWidth;
      bounty.style.animation = '';
    }
    placeBounty(currentPlanet(index));
  }
  function hoverPlanet(index) {
    if (state.view !== 'home') return;
    state.hovered = index;
    paintBounty(index, false);
  }
  function leavePlanet(index) {
    if (state.hovered !== index) return;
    state.hovered = -1;
    if (state.selected >= 0) paintBounty(state.selected, true);
    else if (bounty !== null) bounty.hidden = true;
  }
  function selectPlanet(index) {
    if (state.view !== 'home') return;
    state.selected = index;
    state.hovered = -1;
    planetButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(Number(button.getAttribute('data-bank-planet')) === index));
    });
    paintBounty(index, true);
  }

  function applyGalaxy(page, announce) {
    if (pages.length === 0) return;
    var value = Math.max(0, Math.min(pages.length - 1, Math.trunc(Number(page) || 0)));
    state.galaxy = value;
    root.setAttribute('data-galaxy-page', String(value));
    galaxies.forEach(function (node) { node.hidden = Number(node.getAttribute('data-bank-galaxy')) !== value; });
    shortcutPages.forEach(function (node) { node.hidden = Number(node.getAttribute('data-bank-shortcuts-page')) !== value; });
    var pageInfo = pages[value] || { count: 0, start: 0 };
    var counter = root.querySelector('[data-bank-counter]');
    if (counter !== null) counter.textContent = pad2(pageInfo.count || 0);
    var edition = root.querySelector('[data-bank-edition-page]');
    if (edition !== null) edition.textContent = pad2(value + 1);
    var count = root.querySelector('[data-bank-galaxy-count]');
    if (count !== null) count.textContent = pad2(value + 1) + ' / ' + pad2(pages.length);
    var prev = root.querySelector('[data-bank-galaxy-prev]');
    var next = root.querySelector('[data-bank-galaxy-next]');
    if (prev !== null) prev.disabled = value <= 0;
    if (next !== null) next.disabled = value >= pages.length - 1;
    clearSelection();
    if (announce === true) announceView();
  }
  function stepGalaxy(delta) {
    if (state.view !== 'home') return;
    applyGalaxy(state.galaxy + delta, true);
  }

  function viewPayload() {
    var canonicalSection = data.canonicalSolve === true ? String(data.canonicalSectionId || '') : '';
    if (state.view !== 'question') {
      if (canonicalSection !== '') return { view: 'section', sectionId: canonicalSection, galaxy: state.galaxy };
      return { view: 'home', galaxy: state.galaxy };
    }
    var waiting = state.waiting !== null && state.waiting.index === state.index && state.waiting.tab === state.tab
      && !hasContent(currentQuestion(), state.tab);
    var payload = {
      view: 'question', index: state.index, tab: state.tab, waiting: waiting,
      beforeSame: state.pendingAutoBefore !== null && state.tab === 'auto' ? state.pendingAutoBefore.same : '',
      beforeSteps: state.pendingAutoBefore !== null && state.tab === 'auto' ? state.pendingAutoBefore.steps : ''
    };
    if (canonicalSection !== '') {
      payload.sectionId = canonicalSection;
      var here = currentQuestion();
      if (here !== null) payload.address = here.address;
    }
    return payload;
  }
  function announceView() {
    var host = parentWindow();
    if (host !== null) host.postMessage({ type: 'pdfdesk:bank-view', view: viewPayload() }, '*');
  }
  function postAct(action, question, text, regenerate) {
    var host = parentWindow();
    if (host === null || question === null) return;
    var payload = {
      type: 'pdfdesk:act', action: action, address: question.address,
      text: String(text || ''), link: String(data.pageStem || '')
    };
    if (data.canonicalSolve === true && action.indexOf('scaffold') === 0) {
      var canonicalSection = String(data.canonicalSectionId || '');
      if (canonicalSection !== '') payload.section = canonicalSection;
    }
    if (regenerate === true) payload.regenerate = true;
    if (data.canonicalSolve === true && action === 'exercise-solve') {
      payload.exercises = String(data.canonicalExercises || '');
      payload.group = String(data.groupLabel || '');
    }
    host.postMessage(payload, '*');
  }
  function askAiAbout(question) {
    var host = parentWindow();
    if (host === null || question === null) return;
    var statement = String(question.actText || '').trim();
    if (statement.length > 3000) statement = statement.slice(0, 3000) + '…';
    var title = String(question.title || '').trim();
    var nl = String.fromCharCode(10);
    var prompt = '请只读下面这道课本习题，帮我理解题意和解题思路；先不要给完整答案，除非我明确要求。' + nl + nl
      + (title === '' ? '' : title + '：' + nl) + statement;
    host.postMessage({
      type: 'pdfdesk:act', action: 'ask-ai', address: question.address,
      label: '问 AI 这道题', prompt: prompt
    }, '*');
  }
  function requestScaffold(tab, regenerate) {
    var question = currentQuestion();
    if (state.view !== 'question' || question === null || tab === 'answer') return;
    var hasExisting = hasContent(question, tab);
    if (hasExisting && regenerate !== true) return;
    if (state.waiting !== null && state.waiting.index === state.index && state.waiting.tab === tab) {
      // The waiting panel's button is 「查看生成过程」 now: ask the parent to
      // reopen the existing process panel, never to launch a second task.
      postAct('scaffold-' + tab, question, question.actText || question.title || '');
      return;
    }
    var now = Date.now();
    if (state.waiting !== null && state.waiting.index === state.index && state.waiting.tab === tab && now - state.waiting.at < 2500) return;
    if (now - lastRequestAt < 2500) return;
    lastRequestAt = now;
    state.waiting = { index: state.index, tab: tab, at: now };
    state.pendingAutoBefore = tab === 'auto' ? { same: sigOf('same'), steps: sigOf('steps') } : null;
    state.tab = tab;
    paintTabs();
    announceView();
    postAct('scaffold-' + tab, question, question.actText || question.title || '', hasExisting);
  }
  function waitTitle(tab) {
    if (tab === 'same') return '正在生成同逻辑拆解…';
    if (tab === 'steps') return '正在生成按逻辑拆解…';
    return '正在等待自动选择拆解…';
  }
  function waitNote(tab) {
    if (tab === 'same') return '已向习题会话发出同逻辑拆解请求，生成完成后会回到这道题并打开这一页。';
    if (tab === 'steps') return '已向习题会话发出按逻辑拆解请求，生成完成后会回到这道题并打开这一页。';
    return '已向习题会话发出自动拆解请求；模型选定后，会写入同逻辑或按逻辑，并在完成后自动打开对应子页。';
  }
  function syncWaitingPanels() {
    for (var i = 0; i < panels.length; i += 1) {
      var panel = panels[i];
      var owner = panel.closest ? panel.closest('[data-bank-question]') : null;
      var ownerIndex = owner === null ? -1 : Number(owner.getAttribute('data-bank-question'));
      var tab = String(panel.getAttribute('data-bank-panel'));
      var taskWaiting = state.waiting !== null && state.waiting.index === ownerIndex && state.waiting.tab === tab;
      var empty = panel.querySelector('.bank-empty');
      if (empty !== null) {
        var waiting = taskWaiting && panel.getAttribute('data-bank-existing') !== 'true';
        empty.setAttribute('data-bank-waiting', waiting ? 'true' : 'false');
        var title = empty.querySelector('[data-bank-wait-title]');
        var note = empty.querySelector('[data-bank-wait-note]');
        var requestButton = empty.querySelector('[data-bank-request-scaffold]');
        if (title !== null) title.textContent = waiting ? waitTitle(tab) : (empty.getAttribute('data-bank-idle-title') || title.getAttribute('data-bank-idle-title') || title.textContent);
        if (note !== null) note.textContent = waiting ? waitNote(tab) : (empty.getAttribute('data-bank-idle-note') || note.getAttribute('data-bank-idle-note') || '');
        if (requestButton !== null) requestButton.textContent = waiting ? '查看生成过程' : (requestButton.getAttribute('data-bank-idle-label') || requestButton.textContent);
      }
      var regenButton = panel.querySelector('[data-bank-regenerate-scaffold]');
      if (regenButton !== null) {
        regenButton.textContent = taskWaiting ? '查看生成过程' : (regenButton.getAttribute('data-bank-idle-label') || '重新生成');
        regenButton.setAttribute('data-bank-waiting', taskWaiting ? 'true' : 'false');
      }
    }
  }
  function paintTabs() {
    root.setAttribute('data-print-tab', state.tab === '' ? 'statement' : state.tab);
    var question = currentQuestion();
    for (var i = 0; i < tabs.length; i += 1) {
      var tabNode = tabs[i];
      var owner = tabNode.closest ? tabNode.closest('[data-bank-question]') : null;
      var ownerIndex = owner === null ? -1 : Number(owner.getAttribute('data-bank-question'));
      var active = ownerIndex === state.index && String(tabNode.getAttribute('data-bank-tab')) === state.tab;
      tabNode.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (var p = 0; p < panels.length; p += 1) {
      var panel = panels[p];
      var panelOwner = panel.closest ? panel.closest('[data-bank-question]') : null;
      var pIndex = panelOwner === null ? -1 : Number(panelOwner.getAttribute('data-bank-question'));
      panel.hidden = !(pIndex === state.index && String(panel.getAttribute('data-bank-panel')) === state.tab);
    }
    var reveal = activeArticle() === null ? null : activeArticle().querySelector('[data-bank-reveal]');
    if (reveal !== null) {
      var expanded = state.tab === 'answer';
      reveal.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      reveal.textContent = expanded ? '收起解答' : '显示解答';
    }
    if (question !== null) syncWaitingPanels();
  }
  function switchTab(tab, options) {
    if (state.view !== 'question') return;
    var question = currentQuestion();
    if (question === null) return;
    var next = tab === 'answer' || tab === 'same' || tab === 'steps' || tab === 'auto' ? tab : '';
    if (next !== 'auto') state.pendingAutoBefore = null;
    state.tab = next;
    paintTabs();
    if (!(options && options.silent === true)) announceView();
  }
  function chooseTab(tab) {
    if (state.view !== 'question') return;
    var question = currentQuestion();
    if (question === null) return;
    if (tab !== 'answer' && tab !== 'same' && tab !== 'steps' && tab !== 'auto') return;
    // 2026-12-16: opening a tab never spends a model request. A missing page
    // (same / steps / auto, like an unsolved answer) opens the quiet empty
    // panel first; only its explicit request button posts the act.
    if (tab === 'answer' || hasContent(question, tab)) state.pendingAutoBefore = null;
    switchTab(tab);
  }

  function closeToc() {
    state.tocOpen = false;
    var reader = root.querySelector('[data-bank-reader]');
    if (reader !== null) reader.setAttribute('data-toc-open', 'false');
    var toggle = root.querySelector('[data-bank-toc-open]');
    if (toggle !== null) toggle.setAttribute('aria-expanded', 'false');
  }
  function openToc() {
    state.tocOpen = true;
    var reader = root.querySelector('[data-bank-reader]');
    if (reader !== null) reader.setAttribute('data-toc-open', 'true');
    var toggle = root.querySelector('[data-bank-toc-open]');
    if (toggle !== null) toggle.setAttribute('aria-expanded', 'true');
  }

  function showQuestion(index, tab, options) {
    var question = questionAt(index);
    if (question === null) return;
    options = options || {};
    state.view = 'question';
    state.index = index;
    state.selected = -1;
    state.hovered = -1;
    if (bounty !== null) bounty.hidden = true;
    root.setAttribute('data-view', 'question');
    root.setAttribute('data-galaxy-page', String(pageOf(index)));
    closeToc();
    for (var i = 0; i < articles.length; i += 1) {
      var node = articles[i];
      node.hidden = Number(node.getAttribute('data-bank-question')) !== index;
      node.setAttribute('data-bank-print-current', Number(node.getAttribute('data-bank-question')) === index ? 'true' : 'false');
    }
    for (var j = 0; j < tocItems.length; j += 1) {
      tocItems[j].setAttribute('aria-current', Number(tocItems[j].getAttribute('data-bank-jump')) === index ? 'true' : 'false');
    }
    var progress = root.querySelector('[data-bank-progress]');
    if (progress !== null) progress.textContent = pad2(index + 1);
    var total = root.querySelector('[data-bank-progress-total]');
    if (total !== null) total.textContent = pad2(questions.length);
    var fill = root.querySelector('[data-bank-progress-bar]');
    if (fill !== null) fill.style.setProperty('--bank-progress', String((index + 1) / questions.length));
    var prev = root.querySelector('[data-bank-prev]');
    var next = root.querySelector('[data-bank-next]');
    if (prev !== null) prev.disabled = index <= 0;
    if (next !== null) next.disabled = index >= questions.length - 1;
    var tocProgress = root.querySelector('[data-bank-toc-progress]');
    if (tocProgress !== null) tocProgress.textContent = pad2(index + 1);
    var waiting = options.waiting === true;
    state.waiting = waiting && tab !== '' && !hasContent(question, tab)
      ? { index: index, tab: tab, at: Date.now() } : null;
    state.pendingAutoBefore = options.pendingAutoBefore || null;
    state.tab = tab || '';
    paintTabs();
    if (options.silent !== true) announceView();
    if (options.keepScroll !== true && typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    if (options.focus === true) {
      var target = activeArticle();
      var heading = target === null ? null : target.querySelector('[data-bank-qtitle]');
      if (heading !== null && typeof heading.focus === 'function') heading.focus({ preventScroll: true });
    }
  }

  function goHome(options) {
    options = options || {};
    var last = state.index;
    state.view = 'home';
    state.selected = -1;
    state.hovered = -1;
    state.waiting = null;
    state.pendingAutoBefore = null;
    state.tab = '';
    root.setAttribute('data-view', 'home');
    for (var i = 0; i < articles.length; i += 1) {
      articles[i].hidden = true;
      articles[i].setAttribute('data-bank-print-current', 'false');
    }
    if (bounty !== null) bounty.hidden = true;
    applyGalaxy(last >= 0 ? pageOf(last) : state.galaxy, false);
    announceView();
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    if (options.focus === true) {
      var target = currentPlanet(last >= 0 ? last : ((pages[state.galaxy] || {}).start || 0));
      if (target !== null && typeof target.focus === 'function') target.focus({ preventScroll: true });
    }
  }
  function runArrival(button, done) {
    if (arrival === null || arrivalPlanet === null || reduceMotion || typeof arrivalPlanet.animate !== 'function' || button === null) {
      done();
      return true;
    }
    var rect = button.getBoundingClientRect();
    var startX = rect.left + rect.width / 2;
    var startY = rect.top + rect.height / 2;
    var endX = window.innerWidth / 2;
    var endY = window.innerHeight / 2;
    var diameter = Math.max(40, Math.min(rect.width, rect.height));
    var scale = Math.max(window.innerWidth, window.innerHeight) / diameter * 1.25;
    arrivalPlanet.setAttribute('data-solved', button.getAttribute('data-solved') || 'false');
    arrivalPlanet.style.width = diameter + 'px';
    arrivalPlanet.style.height = diameter + 'px';
    arrivalPlanet.style.left = Math.round(startX) + 'px';
    arrivalPlanet.style.top = Math.round(startY) + 'px';
    var streaks = arrival.querySelector('.bank-arrival-streaks');
    arrival.hidden = false;
    root.setAttribute('data-bank-arriving', 'true');
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      arrival.hidden = true;
      root.removeAttribute('data-bank-arriving');
      done();
    }
    var dx = endX - startX;
    var dy = endY - startY;
    try {
      var planetMove = arrivalPlanet.animate([
        { transform: 'translate(-50%, -50%) scale(1)', filter: 'blur(0px)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + (dx * .58) + 'px), calc(-50% + ' + (dy * .58) + 'px)) scale(' + (scale * .2) + ')', filter: 'blur(5px)', opacity: 1, offset: .5 },
        { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) scale(' + scale + ')', filter: 'blur(15px)', opacity: .96 }
      ], { duration: 1280, easing: 'cubic-bezier(.22,.65,.12,1)', fill: 'forwards' });
      var streakMove = streaks === null ? null : streaks.animate([
        { transform: 'scale(.06) rotate(0deg)', opacity: 0, filter: 'blur(0px)' },
        { transform: 'scale(.52) rotate(16deg)', opacity: .5, filter: 'blur(1px)', offset: .55 },
        { transform: 'scale(1.8) rotate(31deg)', opacity: 0, filter: 'blur(12px)' }
      ], { duration: 1280, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'forwards' });
      if (planetMove !== undefined && typeof planetMove.finished !== 'undefined') planetMove.finished.then(function () { setTimeout(finish, 90); }).catch(finish);
      else setTimeout(finish, 1350);
      if (streakMove !== null && typeof streakMove.finished !== 'undefined') streakMove.finished.catch(function () {});
      setTimeout(finish, 1850);
    } catch (error) { finish(); }
    return true;
  }
  function goQuestion(index, options) {
    options = options || {};
    var question = questionAt(index);
    if (question === null) return;
    state.waiting = null;
    state.pendingAutoBefore = null;
    showQuestion(index, '', { focus: options.focus === true });
  }
  function investigate(index) {
    var question = questionAt(index);
    if (state.view !== 'home' || question === null || state.entering) return;
    var button = currentPlanet(index);
    if (button === null) return;
    state.entering = true;
    var arriveButton = button;
    var started = runArrival(arriveButton, function () {
      state.entering = false;
      showQuestion(index, '', { focus: true });
    });
    if (started !== true) state.entering = false;
  }

  function focusAddress(address) {
    var found = null;
    for (var i = 0; i < questions.length; i += 1) if (questions[i].address === address) { found = i; break; }
    if (found === null) return false;
    state.waiting = null;
    state.pendingAutoBefore = null;
    showQuestion(found, '', { focus: true, keepScroll: true });
    var node = activeArticle();
    if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'start' });
    return true;
  }
  function applyRemoteView(view, announce) {
    if (view === null || typeof view !== 'object') return;
    if (view.view === 'home' || view.view === 'section') {
      var galaxy = Number(view.galaxy);
      state.view = 'home';
      state.index = -1;
      state.tab = '';
      state.waiting = null;
      state.pendingAutoBefore = null;
      root.setAttribute('data-view', 'home');
      for (var i = 0; i < articles.length; i += 1) articles[i].hidden = true;
      if (bounty !== null) bounty.hidden = true;
      applyGalaxy(Number.isFinite(galaxy) ? galaxy : 0, false);
      if (announce === true) announceView();
      return;
    }
    if (view.view !== 'question') return;
    var index = Number(view.index);
    if (typeof view.address === 'string' && view.address !== '') {
      for (var at = 0; at < questions.length; at += 1) {
        if (questions[at].address === view.address) { index = at; break; }
      }
    }
    var question = questionAt(index);
    if (question === null) { applyRemoteView({ view: 'home', galaxy: 0 }, announce); return; }
    var tab = view.tab === 'answer' || view.tab === 'same' || view.tab === 'steps' || view.tab === 'auto' ? view.tab : '';
    var waiting = view.waiting === true;
    var pendingAutoBefore = null;
    var resolved = false;
    if (tab === 'auto' && !question.auto && waiting) {
      var beforeSame = typeof view.beforeSame === 'string' ? view.beforeSame : '';
      var beforeSteps = typeof view.beforeSteps === 'string' ? view.beforeSteps : '';
      pendingAutoBefore = { same: beforeSame, steps: beforeSteps };
      var nowSame = sigOf('same');
      var nowSteps = sigOf('steps');
      if (nowSame !== beforeSame && question.same === true) { tab = 'same'; waiting = false; pendingAutoBefore = null; resolved = true; }
      else if (nowSteps !== beforeSteps && question.steps === true) { tab = 'steps'; waiting = false; pendingAutoBefore = null; resolved = true; }
    }
    if (waiting && hasContent(question, tab)) waiting = false;
    showQuestion(index, tab, { waiting: waiting, pendingAutoBefore: pendingAutoBefore, silent: announce !== true, keepScroll: true });
    if (announce === true || resolved) announceView();
  }
  function printCurrent() {
    if (state.view !== 'question') return;
    var active = activeArticle();
    for (var i = 0; i < articles.length; i += 1) {
      articles[i].setAttribute('data-bank-print-current', articles[i] === active ? 'true' : 'false');
    }
    root.setAttribute('data-print', 'current');
    root.setAttribute('data-print-tab', state.tab === '' ? 'statement' : state.tab);
    if (typeof window.print === 'function') {
      try { window.focus(); window.print(); } catch (error) { clearPrint(); }
    }
  }
  function printAll() {
    root.setAttribute('data-print', 'all');
    root.setAttribute('data-print-tab', 'all');
    if (typeof window.print === 'function') {
      try { window.focus(); window.print(); } catch (error) { clearPrint(); }
    }
  }
  function clearPrint() {
    root.setAttribute('data-print', '');
    root.setAttribute('data-print-tab', state.tab === '' ? 'statement' : state.tab);
    for (var i = 0; i < articles.length; i += 1) {
      articles[i].setAttribute('data-bank-print-current', Number(articles[i].getAttribute('data-bank-question')) === state.index ? 'true' : 'false');
    }
  }
  var exportResetTimer = 0;
  function finishExport(message) {
    var button = root.querySelector('button[data-bank-export-pdf]');
    if (button === null) return;
    window.clearTimeout(exportResetTimer);
    button.disabled = false;
    button.textContent = '导出 PDF';
    var ok = message.ok === true;
    button.setAttribute('title', ok ? '已开始下载 PDF' : String(message.message || '导出 PDF 失败'));
    if (!ok) button.textContent = '导出失败，重试';
    exportResetTimer = window.setTimeout(function () {
      button.textContent = '导出 PDF';
      button.setAttribute('title', '导出整份习题为带文本层的 PDF（使用本机 Edge/Chrome）');
    }, 3000);
  }
  function exportPdf(button) {
    var host = parentWindow();
    window.clearTimeout(exportResetTimer);
    if (host === null) {
      button.textContent = '请在阅读器中打开';
      exportResetTimer = window.setTimeout(function () { button.textContent = '导出 PDF'; }, 2000);
      return;
    }
    if (button.disabled === true) return;
    button.disabled = true;
    button.textContent = '正在生成 PDF…';
    var message = { type: 'pdfdesk:artifact-export-pdf' };
    var canonicalSection = data.canonicalSolve === true ? String(data.canonicalSectionId || '') : '';
    if (canonicalSection !== '') message.section = canonicalSection;
    host.postMessage(message, '*');
  }
  window.addEventListener('beforeprint', function () {
    if (root.getAttribute('data-print') === 'all' || root.getAttribute('data-print') === 'current') return;
    if (state.view !== 'question') return;
    var active = activeArticle();
    for (var i = 0; i < articles.length; i += 1) {
      articles[i].setAttribute('data-bank-print-current', articles[i] === active ? 'true' : 'false');
    }
    root.setAttribute('data-print', 'current');
    root.setAttribute('data-print-tab', state.tab === '' ? 'statement' : state.tab);
  });
  window.addEventListener('afterprint', clearPrint);

  /* --------------------------------------------------------------- events -- */
  root.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var shortcut = target.closest('[data-bank-shortcut]');
    if (shortcut !== null) { goQuestion(Number(shortcut.getAttribute('data-bank-shortcut')), { focus: true }); return; }
    var planet = target.closest('[data-bank-planet]');
    if (planet !== null) { selectPlanet(Number(planet.getAttribute('data-bank-planet'))); return; }
    if (target.closest('[data-bank-investigate]') !== null) { investigate(state.selected); return; }
    if (target.closest('[data-bank-galaxy-prev]') !== null) { stepGalaxy(-1); return; }
    if (target.closest('[data-bank-galaxy-next]') !== null) { stepGalaxy(1); return; }
    if (target.closest('[data-bank-home]') !== null) { goHome({ focus: true }); return; }
    if (target.closest('[data-bank-toc-open]') !== null) { openToc(); return; }
    if (target.closest('[data-bank-toc-close]') !== null) { closeToc(); return; }
    var jump = target.closest('[data-bank-jump]');
    if (jump !== null) { goQuestion(Number(jump.getAttribute('data-bank-jump')), { focus: true }); return; }
    if (target.closest('[data-bank-prev]') !== null) { if (state.index > 0) goQuestion(state.index - 1, { focus: true }); return; }
    if (target.closest('[data-bank-next]') !== null) { if (state.index < questions.length - 1) goQuestion(state.index + 1, { focus: true }); return; }
    if (target.closest('[data-bank-reveal]') !== null) {
      if (state.view === 'question') { if (state.tab === 'answer') { switchTab(''); } else { state.pendingAutoBefore = null; switchTab('answer'); } }
      return;
    }
    var tabButton = target.closest('[data-bank-tab]');
    if (tabButton !== null) { chooseTab(String(tabButton.getAttribute('data-bank-tab'))); return; }
    var request = target.closest('[data-bank-request-scaffold]');
    if (request !== null) { requestScaffold(String(request.getAttribute('data-bank-request-scaffold'))); return; }
    var regenerate = target.closest('[data-bank-regenerate-scaffold]');
    if (regenerate !== null) { requestScaffold(String(regenerate.getAttribute('data-bank-regenerate-scaffold')), true); return; }
    if (target.closest('[data-bank-generate-answer]') !== null) {
      var q = currentQuestion();
      if (q !== null) postAct('exercise-solve', q, data.groupLabel || '');
      return;
    }
    if (target.closest('[data-bank-ask-ai]') !== null) {
      askAiAbout(currentQuestion());
      return;
    }
    if (target.closest('[data-bank-open-note]') !== null) {
      var noteQ = currentQuestion();
      if (noteQ !== null) postAct('open-note', noteQ, noteQ.title || '');
      return;
    }
    // The question articles also carry data-bank-print-current (true/false)
    // for the print stylesheet, so this selector must name the button: a bare
    // [data-bank-print-current] matched every click inside the stem and opened
    // the print dialog (2026-12-16).
    if (target.closest('button[data-bank-print-all]') !== null) { printAll(); return; }
    if (target.closest('button[data-bank-print-current]') !== null) { printCurrent(); return; }
    var exportButton = target.closest('button[data-bank-export-pdf]');
    if (exportButton !== null) { exportPdf(exportButton); return; }
  });

  planetButtons.forEach(function (button) {
    var index = Number(button.getAttribute('data-bank-planet'));
    button.addEventListener('pointerenter', function () { hoverPlanet(index); });
    button.addEventListener('pointerleave', function () { leavePlanet(index); });
    button.addEventListener('focus', function () { hoverPlanet(index); });
    button.addEventListener('blur', function () { leavePlanet(index); });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (state.selected >= 0) { clearSelection(); return; }
    if (state.tocOpen) closeToc();
  });
  window.addEventListener('resize', function () {
    if (state.view === 'home' && state.selected >= 0) placeBounty(currentPlanet(state.selected));
  });
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var link = target.closest('a[href^="#addr-"]');
    if (link === null) return;
    var address = String(link.getAttribute('href') || '').slice(6);
    if (findQuestion('address', address) === null) return;
    event.preventDefault();
    event.stopPropagation();
    focusAddress(address);
  }, true);

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (message === null || typeof message !== 'object') return;
    if (message.type === 'pdfdesk:refresh-bank') { window.location.reload(); return; }
    if (message.type === 'pdfdesk:restore-bank-view') { applyRemoteView(message.view, false); return; }
    if (message.type === 'pdfdesk:focus-address' && typeof message.address === 'string') focusAddress(message.address);
    if (message.type === 'pdfdesk:artifact-export-pdf-result') finishExport(message);
  });

  /* ------------------------------------------------------------ start-up -- */
  applyGalaxy(0, false);
  clearPrint();
  if (window.location && typeof window.location.hash === 'string' && window.location.hash.indexOf('#addr-') === 0) {
    var initial = window.location.hash.slice(6);
    try { initial = decodeURIComponent(initial); } catch (error) { initial = ''; }
    if (initial !== '') focusAddress(initial);
  }
})();
`

/*
 * H52: only an address-less homework page needs the two optional script lines
 * below.  The shared BANK_SCRIPT text itself stays byte-for-byte what H51
 * emitted, so every canonical and addressed legacy page is unchanged; the
 * homework copy is derived at render time.
 */
const HOMEWORK_VIEW_NEEDLE = "    if (canonicalSection !== '') {\n      payload.sectionId = canonicalSection;\n      var here = currentQuestion();\n      if (here !== null) payload.address = here.address;\n    }"
const HOMEWORK_VIEW_REPLACEMENT = "    if (canonicalSection !== '' || data.homework === true) {\n      if (canonicalSection !== '') payload.sectionId = canonicalSection;\n      var here = currentQuestion();\n      if (here !== null) payload.address = here.address;\n    }"
const HOMEWORK_ACT_NEEDLE = '    if (regenerate === true) payload.regenerate = true;'
const HOMEWORK_ACT_LINE = "    if (data.homework === true && action.indexOf('scaffold') === 0) payload.homework = true;\n"

/**
 * The exercise-bank script for one render.
 *
 * An addressed page gets the exact shared script (no H52 lines, byte-identical
 * HTML).  Only an address-less homework page gets the derived copy that marks
 * its scaffold acts `homework:true` and restores its `hw-…` question address
 * in the remembered view.
 * @param {unknown} homework - whether the page is an address-less AI homework answer.
 * @returns {string} the script for the document.
 */
export function bankScriptFor(homework) {
  if (homework !== true) return BANK_SCRIPT
  if (!BANK_SCRIPT.includes(HOMEWORK_VIEW_NEEDLE) || !BANK_SCRIPT.includes(HOMEWORK_ACT_NEEDLE)) {
    throw new Error('exercise bank script: homework hook target not found')
  }
  return BANK_SCRIPT
    .replace(HOMEWORK_VIEW_NEEDLE, () => HOMEWORK_VIEW_REPLACEMENT)
    .replace(HOMEWORK_ACT_NEEDLE, () => HOMEWORK_ACT_LINE + HOMEWORK_ACT_NEEDLE)
}
