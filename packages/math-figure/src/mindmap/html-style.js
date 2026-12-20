/**
 * Inline stylesheet for the interactive mindmap HTML page (D-page).
 *
 * Node-only pure module: `mindmapCss()` returns the page CSS (light + dark
 * tokens keyed by `[data-theme]`, layout, components, focus and reduced-motion
 * rules) and `mindmapStyleSheet()` appends the vendored KaTeX stylesheet with
 * its WOFF2 fonts inlined as `data:` URLs, so the page is fully self-contained
 * and works from `file://` in export mode. No external URLs, no clock, no
 * randomness: the same input always produces the same bytes.
 *
 * The CSS mirrors `layout.js` `LAYOUT_METRICS` (label 15/22, summary 12.5/18,
 * edge label 12.5/17, zone title 13/19, padding 13/14, entry footer 28, …).
 *
 * @module math-figure/mindmap/html-style
 */
import { mathStyleSheet } from '../illustration/math-text.js'
import { readFileSync } from 'node:fs'

// Two new reading styles (C focus / A rail) and their shared light/dark app
// tokens. Generated from the approved design prototypes; legacy tokens above
// remain so old raw render pages and tests stay byte-compatible.
const STUDIO_CSS = readFileSync(new URL('./mindmap-studio.css', import.meta.url), 'utf8')

/**
 * Page CSS without the KaTeX sheet. Kept as a plain template so tests can
 * assert token presence and so the inlined style stays deterministic.
 * @returns {string} CSS text.
 */
function legacyMindmapCss() {
  return `
/* ===== tokens ======================================================== */
:root{
  color-scheme:light;
  --mm-bg:#f2f4f7;
  --mm-bg-soft:#eef1f5;
  --mm-surface:#ffffff;
  --mm-surface-2:#f7f8fa;
  --mm-surface-3:#eef1f5;
  --mm-border:#e3e6eb;
  --mm-border-strong:#c9d0d9;
  --mm-text:#1b2330;
  --mm-text-sub:#485464;
  --mm-text-muted:#6c7787;
  --mm-text-faint:#8d97a5;
  --mm-accent:#2f5fd0;
  --mm-accent-strong:#244db3;
  --mm-accent-soft:#e8eefc;
  --mm-accent-border:#b9cbf3;
  --mm-on-accent:#ffffff;
  --mm-focus:#2f5fd0;
  --mm-shadow:0 1px 2px rgba(16,24,40,.04),0 8px 26px rgba(16,24,40,.07);
  --mm-shadow-sm:0 1px 2px rgba(16,24,40,.06);
  --mm-shadow-lg:0 16px 48px rgba(16,24,40,.18);
  --mm-chip-bg:#eef1f5;
  --mm-dots:rgba(70,85,110,.11);
  --mm-hit:#d98200;
  --mm-hit-soft:rgba(217,130,0,.20);
  --mm-success:#177a52;
  --mm-success-soft:#e4f5ed;
  --mm-success-border:#b5dfca;
  --mm-warn:#955800;
  --mm-warn-soft:#fff4dc;
  --mm-warn-border:#ead09a;
  --mm-danger:#b4232d;
  --mm-danger-soft:#fdecee;
  --mm-danger-border:#f0bcc1;
  --mm-info:#2454b8;
  --mm-info-soft:#e8effc;
  --mm-info-border:#b9cdf3;
  --mm-neut:#5b6573;
  --mm-neut-soft:#eef0f3;
  --mm-neut-border:#d6dbe2;
  --mm-zone-0:#edf2fb;
  --mm-zone-1:#e9f5f0;
  --mm-zone-2:#fbf4e7;
  --mm-zone-3:#f8eef5;
  --mm-zone-4:#eef1fb;
  --mm-zone-5:#eff4f2;
  --mm-zone-title:#5b6676;
  --mm-role-core:#2f5fd0;
  --mm-role-core-soft:#eaf0fd;
  --mm-role-core-border:#c2d3f8;
  --mm-role-key:#0f7a68;
  --mm-role-key-soft:#e6f5f1;
  --mm-role-key-border:#b1ded4;
  --mm-role-question:#9c6500;
  --mm-role-question-soft:#fdf3df;
  --mm-role-question-border:#ecd6a2;
  --mm-role-counterexample:#a9304f;
  --mm-role-counterexample-soft:#fbecef;
  --mm-role-counterexample-border:#efc1cc;
  --mm-role-warning:#a94a18;
  --mm-role-warning-soft:#fdf0e6;
  --mm-role-warning-border:#efcbb3;
  --mm-role-normal:#8d97a5;
  --mm-role-normal-soft:#ffffff;
  --mm-role-normal-border:#c9d0d9;
  --mm-edge-implies:#3e4b5d;
  --mm-edge-reduces:#2f5fd0;
  --mm-edge-equiv:#0f7a68;
  --mm-edge-compare:#7457b0;
  --mm-edge-counter:#a9304f;
  --mm-edge-condition:#9c6500;
  --mm-edge-apply:#176d7c;
  --mm-mark-ex:#2f6fc0;
  --mm-mark-exr:#b0621c;
  --mm-font:system-ui,-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Sans SC",sans-serif;
  --mm-mono:ui-monospace,SFMono-Regular,"Cascadia Mono",Consolas,"Liberation Mono",monospace;
}
:root[data-theme="dark"]{
  color-scheme:dark;
  --mm-bg:#0f141b;
  --mm-bg-soft:#131a23;
  --mm-surface:#171e28;
  --mm-surface-2:#1b2330;
  --mm-surface-3:#222c3b;
  --mm-border:#2b3544;
  --mm-border-strong:#3e4c60;
  --mm-text:#eef2f7;
  --mm-text-sub:#c1cbd9;
  --mm-text-muted:#97a5b7;
  --mm-text-faint:#7a899c;
  --mm-accent:#7ea6ff;
  --mm-accent-strong:#9ab9ff;
  --mm-accent-soft:#1d2a44;
  --mm-accent-border:#3a5590;
  --mm-on-accent:#0c1422;
  --mm-focus:#9ab9ff;
  --mm-shadow:0 1px 2px rgba(0,0,0,.32),0 10px 30px rgba(0,0,0,.36);
  --mm-shadow-sm:0 1px 2px rgba(0,0,0,.35);
  --mm-shadow-lg:0 18px 56px rgba(0,0,0,.55);
  --mm-chip-bg:#232d3c;
  --mm-dots:rgba(160,180,210,.10);
  --mm-hit:#ffbe55;
  --mm-hit-soft:rgba(255,190,85,.22);
  --mm-success:#7fe0b0;
  --mm-success-soft:#143126;
  --mm-success-border:#2b5c46;
  --mm-warn:#f2c678;
  --mm-warn-soft:#3a2d14;
  --mm-warn-border:#6b5527;
  --mm-danger:#ff9aa4;
  --mm-danger-soft:#3a1c20;
  --mm-danger-border:#6e353c;
  --mm-info:#9ab9ff;
  --mm-info-soft:#1c2a46;
  --mm-info-border:#394f7c;
  --mm-neut:#a9b4c2;
  --mm-neut-soft:#232c38;
  --mm-neut-border:#3a4758;
  --mm-zone-0:#16202c;
  --mm-zone-1:#14231f;
  --mm-zone-2:#272115;
  --mm-zone-3:#261a21;
  --mm-zone-4:#1a1e30;
  --mm-zone-5:#1a2424;
  --mm-zone-title:#9dabbb;
  --mm-role-core:#9abbff;
  --mm-role-core-soft:#182644;
  --mm-role-core-border:#3a5486;
  --mm-role-key:#6ad7c0;
  --mm-role-key-soft:#12312b;
  --mm-role-key-border:#2d5d53;
  --mm-role-question:#f2c879;
  --mm-role-question-soft:#33290f;
  --mm-role-question-border:#665226;
  --mm-role-counterexample:#f49bb0;
  --mm-role-counterexample-soft:#371b25;
  --mm-role-counterexample-border:#6b3643;
  --mm-role-warning:#f3ad84;
  --mm-role-warning-soft:#362318;
  --mm-role-warning-border:#673e29;
  --mm-role-normal:#b6c1cf;
  --mm-role-normal-soft:#171e28;
  --mm-role-normal-border:#3e4c60;
  --mm-edge-implies:#aab6c6;
  --mm-edge-reduces:#8fb0ff;
  --mm-edge-equiv:#5fd0b8;
  --mm-edge-compare:#b9a2f0;
  --mm-edge-counter:#f08fa5;
  --mm-edge-condition:#f0c36b;
  --mm-edge-apply:#66c9d8;
  --mm-mark-ex:#4f8ee6;
  --mm-mark-exr:#e08a3a;
}

/* ===== base ========================================================== */
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;height:100%}
body{
  font-family:var(--mm-font);
  font-size:14px;
  line-height:1.5;
  color:var(--mm-text);
  background:var(--mm-bg);
  overflow:hidden;
  -webkit-font-smoothing:antialiased;
  text-rendering:optimizeLegibility;
}
[hidden]{display:none !important}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer}
button:disabled{cursor:not-allowed}
::selection{background:var(--mm-accent-soft);color:var(--mm-text)}
:where(button,[role="button"],input,textarea,select,[tabindex]):focus-visible{outline:2px solid var(--mm-focus);outline-offset:2px}
.mm-sr{position:absolute !important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
svg{display:block}

/* ===== app shell ===================================================== */
.mm-app{
  display:flex;
  flex-direction:column;
  height:100vh;
  height:100dvh;
  min-height:0;
  background:var(--mm-bg);
  color:var(--mm-text);
}
.mm-app.is-focus{
  position:fixed;
  inset:0;
  z-index:2147483000;
  width:100vw;
  height:100vh;
  height:100dvh;
  border-radius:0;
  box-shadow:var(--mm-shadow-lg);
}
.mm-app.is-focus .mm-topbar{display:none}

/* ===== topbar ======================================================== */
.mm-topbar{
  flex:none;
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:8px 12px;
  padding:9px 14px;
  background:var(--mm-surface);
  border-bottom:1px solid var(--mm-border);
  position:relative;
  z-index:30;
}
.mm-brand{display:flex;align-items:center;gap:10px;min-width:0;flex:none;max-width:min(340px,42vw)}
.mm-brand-mark{
  flex:none;width:36px;height:36px;border-radius:10px;
  display:inline-flex;align-items:center;justify-content:center;
  color:var(--mm-accent);background:var(--mm-accent-soft);
  border:1px solid var(--mm-accent-border);
}
.mm-brand-mark svg{width:19px;height:19px}
/* Fixed two-row brand block: small book/chapter line (12px) + 5px gap + title
   (18px) inside 36px. Both rows are explicit block boxes with their own
   line-height, so the title can never ride up under the small line; long
   values ellipsize instead of wrapping. */
.mm-brand-text{display:flex;flex-direction:column;justify-content:center;gap:5px;min-width:0;height:36px;line-height:1.2}
.mm-book{display:block;font-size:10.5px;line-height:12px;font-weight:600;letter-spacing:.05em;color:var(--mm-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-title{display:block;font-size:15.5px;line-height:18px;font-weight:650;margin:0;color:var(--mm-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.005em}
.mm-title.is-search-hit{border-radius:5px;box-shadow:0 0 0 2px var(--mm-hit),0 0 0 6px var(--mm-hit-soft)}
.mm-crumbs{
  display:flex;align-items:center;gap:1px;min-width:0;flex:1 1 180px;
  background:var(--mm-bg-soft);border:1px solid var(--mm-border);border-radius:10px;
  padding:3px 5px;overflow-x:auto;scrollbar-width:none;
}
.mm-crumbs::-webkit-scrollbar{display:none}
.mm-crumb{
  display:inline-flex;align-items:center;gap:5px;flex:none;max-width:220px;
  border:1px solid transparent;background:transparent;border-radius:7px;
  padding:3px 7px;font-size:12px;font-weight:550;color:var(--mm-text-sub);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
button.mm-crumb:hover{background:var(--mm-surface);color:var(--mm-text);border-color:var(--mm-border)}
.mm-crumb.is-current{color:var(--mm-text);font-weight:650;background:var(--mm-surface);border-color:var(--mm-border);box-shadow:var(--mm-shadow-sm);cursor:default}
.mm-crumb-sep{flex:none;color:var(--mm-text-faint);font-size:11px;user-select:none;padding:0 1px}
.mm-crumb-kind{font-size:10px;font-weight:600;color:var(--mm-text-faint);letter-spacing:.02em}
.mm-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-left:auto;min-width:0}
.mm-searchbox{
  display:flex;align-items:center;gap:2px;
  height:34px;padding:2px 4px 2px 8px;
  background:var(--mm-bg-soft);border:1px solid var(--mm-border);border-radius:10px;
  transition:border-color .15s,box-shadow .15s;
}
.mm-searchbox:focus-within{border-color:var(--mm-accent);background:var(--mm-surface);box-shadow:0 0 0 3px var(--mm-accent-soft)}
.mm-search-icon{flex:none;color:var(--mm-text-muted);display:inline-flex}
.mm-search-icon svg{width:15px;height:15px}
.mm-search-input{
  flex:1 1 150px;width:170px;min-width:90px;border:0;outline:0;background:transparent;
  font-size:12.5px;height:28px;padding:0 4px;color:var(--mm-text);
}
.mm-search-input::placeholder{color:var(--mm-text-faint)}
.mm-search-input::-webkit-search-cancel-button{display:none}
.mm-search-count{flex:none;font-size:11px;color:var(--mm-text-muted);white-space:nowrap;padding:0 3px;font-variant-numeric:tabular-nums}
.mm-nav-btn{
  flex:none;display:inline-flex;align-items:center;justify-content:center;
  width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--mm-text-muted);
}
.mm-nav-btn svg{width:14px;height:14px}
.mm-nav-btn:hover:not(:disabled){background:var(--mm-surface-3);color:var(--mm-text)}
.mm-nav-btn:disabled{opacity:.34}
.mm-sep-v{flex:none;width:1px;height:20px;background:var(--mm-border);margin:0 2px}
.mm-layer-toggles{display:flex;align-items:center;gap:4px}
.mm-layer-toggle{
  display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 9px;
  border:1px solid var(--mm-border);border-radius:9px;background:var(--mm-surface-2);
  color:var(--mm-text-sub);font-size:12px;font-weight:550;white-space:nowrap;
  transition:border-color .15s,color .15s;
}
.mm-layer-toggle:hover{border-color:var(--mm-border-strong);color:var(--mm-text)}
.mm-layer-toggle[aria-pressed="true"]{background:var(--mm-accent-soft);border-color:var(--mm-accent-border);color:var(--mm-text)}
.mm-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:5px;font-size:10px;font-weight:700;color:#fff;line-height:1}
.mm-mark--ex{background:var(--mm-mark-ex)}
.mm-mark--exr{background:var(--mm-mark-exr)}
.mm-count{font-size:10.5px;font-weight:600;padding:0 4px;min-width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;border-radius:999px;background:var(--mm-chip-bg);color:var(--mm-text-muted);font-variant-numeric:tabular-nums}
.mm-layer-toggle[aria-pressed="true"] .mm-count{background:var(--mm-surface);color:var(--mm-text-sub)}

/* buttons */
.mm-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  height:34px;padding:0 11px;border:1px solid var(--mm-border-strong);border-radius:9px;
  background:var(--mm-surface);color:var(--mm-text);font-size:12.5px;font-weight:550;
  white-space:nowrap;transition:border-color .15s,color .15s,box-shadow .15s;
}
.mm-btn svg{width:15px;height:15px;flex:none}
.mm-btn:hover:not(:disabled){background:var(--mm-surface-2);border-color:var(--mm-text-faint)}
.mm-btn:active:not(:disabled){background:var(--mm-surface-3)}
/* Disabled primary/danger buttons also get this (0,2,0) rule: keep their text
   legible on the flat disabled surface instead of leaving --mm-on-accent white
   on near-white. */
.mm-btn:disabled{opacity:.68;background:var(--mm-surface-2);color:var(--mm-text-muted);border-color:var(--mm-border)}
.mm-btn--ghost{background:transparent;border-color:transparent;color:var(--mm-text-sub)}
.mm-btn--ghost:hover:not(:disabled){background:var(--mm-surface-3);border-color:var(--mm-border);color:var(--mm-text)}
.mm-btn--ghost[aria-pressed="true"]{background:var(--mm-accent-soft);border-color:var(--mm-accent-border);color:var(--mm-text)}
/* The app-only export link is styled as a ghost button. */
.mm-export{text-decoration:none}
.mm-export:focus-visible{outline:2px solid var(--mm-focus);outline-offset:2px}
.mm-btn--primary{background:var(--mm-accent);border-color:var(--mm-accent);color:var(--mm-on-accent)}
.mm-btn--primary:hover:not(:disabled){background:var(--mm-accent-strong);border-color:var(--mm-accent-strong)}
.mm-btn--danger{color:var(--mm-danger);border-color:var(--mm-danger-border);background:var(--mm-danger-soft)}
.mm-btn--danger:hover:not(:disabled){background:var(--mm-danger);border-color:var(--mm-danger);color:#fff}
.mm-focus-exit{
  display:none;position:absolute;top:12px;right:12px;z-index:80;
  background:var(--mm-surface);box-shadow:var(--mm-shadow);
}
.mm-app.is-focus .mm-focus-exit{display:inline-flex}
.mm-icon-btn{
  display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:none;
  padding:0;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--mm-text-muted);
  transition:color .15s,border-color .15s;
}
.mm-icon-btn svg{width:16px;height:16px}
.mm-icon-btn:hover:not(:disabled){background:var(--mm-surface-3);color:var(--mm-text);border-color:var(--mm-border)}
.mm-icon-btn:disabled{opacity:.36}

/* ===== body / stage ================================================== */
.mm-body{flex:1 1 auto;min-height:0;display:flex;position:relative;overflow:hidden}
.mm-stage{
  position:relative;flex:1 1 auto;min-width:0;min-height:0;overflow:hidden;
  background-color:var(--mm-bg);
  background-image:radial-gradient(var(--mm-dots) 1px, transparent 1.2px);
  background-size:22px 22px;
  cursor:grab;outline:none;touch-action:none;
}
.mm-stage.is-panning{cursor:grabbing}
.mm-canvas-root{position:absolute;inset:0;overflow:hidden}
.mm-canvas{position:absolute;inset:0;overflow:hidden}
.mm-world{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform}

/* map status bar (fragment chrome, fixed to the viewport not the world) */
.mm-mapbar{
  position:absolute;left:12px;top:10px;z-index:7;max-width:calc(100% - 24px);
  display:flex;align-items:center;gap:5px;flex-wrap:wrap;pointer-events:none;
}
.mm-mapmeta{font-size:11px;color:var(--mm-text-muted);font-variant-numeric:tabular-nums;padding:0 3px;white-space:nowrap}
.mm-badge{
  display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;
  border:1px solid var(--mm-neut-border);border-radius:999px;background:var(--mm-neut-soft);color:var(--mm-neut);
  font-size:11px;font-weight:650;line-height:1;white-space:nowrap;letter-spacing:.01em;
}
.mm-badge-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
.mm-badge--none{color:var(--mm-neut);background:var(--mm-neut-soft);border-color:var(--mm-neut-border)}
.mm-badge--generating{color:var(--mm-info);background:var(--mm-info-soft);border-color:var(--mm-info-border)}
.mm-badge--done{color:var(--mm-success);background:var(--mm-success-soft);border-color:var(--mm-success-border)}
.mm-badge--failed{color:var(--mm-danger);background:var(--mm-danger-soft);border-color:var(--mm-danger-border)}
.mm-badge--stale{color:var(--mm-warn);background:var(--mm-warn-soft);border-color:var(--mm-warn-border)}
.mm-badge--orphan{color:var(--mm-neut);background:var(--mm-neut-soft);border-color:var(--mm-neut-border);border-style:dashed}
.mm-badge--sm{height:19px;padding:0 6px;font-size:10.5px;gap:4px}
.mm-spinner{
  display:inline-block;width:11px;height:11px;flex:none;border-radius:50%;
  border:1.6px solid currentColor;border-right-color:transparent;border-bottom-color:transparent;
  animation:mm-spin .8s linear infinite;
}
@keyframes mm-spin{to{transform:rotate(360deg)}}

/* ===== minimap / zoombar / toast ===================================== */
.mm-minimap{
  position:absolute;right:14px;bottom:14px;z-index:9;padding:6px;
  background:var(--mm-surface);border:1px solid var(--mm-border);border-radius:12px;
  box-shadow:var(--mm-shadow);cursor:pointer;user-select:none;touch-action:none;
}
.mm-mini-world{position:relative;background:var(--mm-bg-soft);border-radius:5px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--mm-border)}
.mm-mini-node{position:absolute;background:var(--mm-text-faint);border-radius:2px;opacity:.72}
.mm-mini-node.is-entry{background:var(--mm-accent);opacity:.95}
.mm-mini-node.is-zone{background:var(--mm-border-strong);opacity:.42;border-radius:4px}
/* transparent fill so the mini nodes stay visible when the viewport covers the whole map (fit) */
.mm-mini-view{
  position:absolute;border:2px solid var(--mm-accent);background:transparent;
  border-radius:3px;box-sizing:border-box;pointer-events:none;
  box-shadow:0 0 0 1px var(--mm-surface) inset;
}
.mm-zoombar{
  position:absolute;left:14px;bottom:14px;z-index:9;display:flex;align-items:center;gap:1px;
  padding:4px;background:var(--mm-surface);border:1px solid var(--mm-border);border-radius:11px;
  box-shadow:var(--mm-shadow);
}
.mm-zoombar .mm-icon-btn{width:28px;height:28px}
.mm-zoombar .mm-zoombar-btn{height:28px;padding:0 8px;font-size:11.5px;border-radius:7px}
.mm-zoom-label{min-width:44px;text-align:center;font-size:11.5px;font-weight:600;color:var(--mm-text-sub);font-variant-numeric:tabular-nums;user-select:none}
.mm-zoombar-sep{width:1px;height:18px;background:var(--mm-border);margin:0 3px;flex:none}
.mm-toast{
  position:absolute;left:50%;bottom:20px;transform:translate(-50%,8px);z-index:45;
  max-width:min(560px,calc(100% - 32px));padding:8px 14px;border-radius:10px;
  background:var(--mm-text);color:var(--mm-bg);font-size:12.5px;line-height:1.55;font-weight:500;
  box-shadow:var(--mm-shadow-lg);opacity:0;pointer-events:none;
  transition:opacity .18s ease,transform .18s ease;text-align:center;
}
.mm-toast.is-visible{opacity:1;transform:translate(-50%,0)}
.mm-toast.is-error{background:var(--mm-danger);color:#fff}
:root[data-theme="dark"] .mm-toast.is-error{color:#2a0b0e}

/* ===== world: zones ================================================== */
.mm-zone{
  position:absolute;z-index:0;border-radius:16px;border:0;cursor:pointer;
  transition:box-shadow .16s ease,filter .16s ease;
}
.mm-zone:hover{box-shadow:inset 0 0 0 1px var(--mm-border-strong)}
.mm-zone--tone0{background:var(--mm-zone-0)}
.mm-zone--tone1{background:var(--mm-zone-1)}
.mm-zone--tone2{background:var(--mm-zone-2)}
.mm-zone--tone3{background:var(--mm-zone-3)}
.mm-zone--tone4{background:var(--mm-zone-4)}
.mm-zone--tone5{background:var(--mm-zone-5)}
.mm-zone-title{
  position:absolute;left:18px;top:14px;width:calc(100% - 36px);
  font-size:13px;line-height:19px;font-weight:650;color:var(--mm-zone-title);letter-spacing:.015em;
}
.mm-zone.is-selected{box-shadow:inset 0 0 0 2px var(--mm-accent)}
.mm-zone.is-search-hit{box-shadow:inset 0 0 0 3px var(--mm-hit)}
.mm-line{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-line--math{overflow:visible;text-overflow:clip}

/* ===== world: edges ================================================== */
.mm-edges{position:absolute;left:0;top:0;z-index:1;overflow:visible;pointer-events:none}
.mm-edge{pointer-events:auto;cursor:pointer}
.mm-edge-hit{fill:none;stroke:transparent;stroke-width:18;pointer-events:stroke}
.mm-edge-line{fill:none;stroke:var(--mm-e,var(--mm-edge-implies));stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.mm-edge-arrow{fill:var(--mm-e,var(--mm-edge-implies));stroke:none;pointer-events:none}
.mm-edge--implies{--mm-e:var(--mm-edge-implies)}
.mm-edge--reduces{--mm-e:var(--mm-edge-reduces)}
.mm-edge--equiv{--mm-e:var(--mm-edge-equiv)}
.mm-edge--equiv .mm-edge-line{stroke-width:2.2}
.mm-edge--compare{--mm-e:var(--mm-edge-compare)}
.mm-edge--compare .mm-edge-line{stroke-dasharray:6 4}
.mm-edge--counter{--mm-e:var(--mm-edge-counter)}
.mm-edge--counter .mm-edge-line{stroke-dasharray:7 5}
.mm-edge--condition{--mm-e:var(--mm-edge-condition)}
.mm-edge--condition .mm-edge-line{stroke-dasharray:9 3 2 3}
.mm-edge--apply{--mm-e:var(--mm-edge-apply)}
.mm-edge:hover .mm-edge-line,.mm-edge:focus-visible .mm-edge-line{stroke-width:2.6}
.mm-edge:focus-visible{outline:none}
.mm-edge:focus-visible .mm-edge-line{filter:drop-shadow(0 0 2px var(--mm-focus))}
.mm-edge.is-selected .mm-edge-line{stroke-width:3}
.mm-edge.is-search-hit .mm-edge-line{stroke-width:3.2;filter:drop-shadow(0 0 2px var(--mm-hit))}
.mm-edge-label{
  position:absolute;z-index:2;box-sizing:border-box;cursor:pointer;
  background:var(--mm-surface);border:1px solid var(--mm-border);
  border-left:3px solid var(--mm-e,var(--mm-edge-implies));
  border-radius:7px;box-shadow:var(--mm-shadow-sm);
  transition:border-color .15s,box-shadow .15s;
}
.mm-edge-label:hover{border-color:var(--mm-border-strong);border-left-color:var(--mm-e,var(--mm-edge-implies))}
.mm-edge-label-inner{padding:4px 7px 4px 6px;height:100%;display:flex;flex-direction:column;justify-content:center;overflow:visible}
.mm-edge-label .mm-line{font-size:12.5px;line-height:17px;color:var(--mm-text-sub);font-weight:500}
.mm-edge-label.is-selected{border-color:var(--mm-accent);box-shadow:0 0 0 2px var(--mm-accent-soft),var(--mm-shadow-sm)}
.mm-edge-label.is-search-hit{border-color:var(--mm-hit);box-shadow:0 0 0 3px var(--mm-hit-soft),var(--mm-shadow-sm)}

/* ===== world: nodes ================================================== */
/*
 * Node framing uses inset box-shadows instead of CSS borders: layout.js sizes
 * nodes from padding only (w=236/268, padX=14, contentW=w-28), so a real
 * border would steal 2–5px from the measured text box and trigger ellipsis.
 * The role accent bar is an inset 4px stripe; the content box stays exactly
 * 236/268 × h, matching LAYOUT_METRICS.
 */
.mm-node{
  --mm-node-ring:var(--mm-role-normal-border);
  --mm-node-bar:transparent;
  position:absolute;z-index:3;box-sizing:border-box;overflow:hidden;
  padding:13px 14px 13px;border:0;border-radius:12px;
  background:var(--mm-surface);color:var(--mm-text);cursor:pointer;
  box-shadow:inset 0 0 0 1px var(--mm-node-ring),inset 4px 0 0 0 var(--mm-node-bar),0 1px 2px rgba(16,24,40,.06);
  user-select:text;-webkit-user-select:text;
  transition:box-shadow .16s ease;
}
.mm-node:hover{box-shadow:inset 0 0 0 1px var(--mm-node-ring),inset 4px 0 0 0 var(--mm-node-bar),0 2px 4px rgba(16,24,40,.06),0 10px 26px rgba(16,24,40,.1)}
:root[data-theme="dark"] .mm-node:hover{box-shadow:inset 0 0 0 1px var(--mm-node-ring),inset 4px 0 0 0 var(--mm-node-bar),0 2px 6px rgba(0,0,0,.4),0 12px 28px rgba(0,0,0,.36)}
.mm-node:focus-visible{outline:2px solid var(--mm-focus);outline-offset:2px}
.mm-node.mm-role--core{--mm-node-ring:var(--mm-role-core-border);--mm-node-bar:var(--mm-role-core);background:var(--mm-role-core-soft)}
.mm-node.mm-role--key{--mm-node-ring:var(--mm-role-key-border);--mm-node-bar:var(--mm-role-key);background:var(--mm-role-key-soft)}
.mm-node.mm-role--question{--mm-node-ring:var(--mm-role-question-border);--mm-node-bar:var(--mm-role-question);background:var(--mm-role-question-soft)}
.mm-node.mm-role--counterexample{--mm-node-ring:var(--mm-role-counterexample-border);--mm-node-bar:var(--mm-role-counterexample);background:var(--mm-role-counterexample-soft)}
.mm-node.mm-role--warning{--mm-node-ring:var(--mm-role-warning-border);--mm-node-bar:var(--mm-role-warning);background:var(--mm-role-warning-soft)}
.mm-node.mm-role--normal{--mm-node-ring:var(--mm-role-normal-border);--mm-node-bar:transparent;background:var(--mm-surface)}
.mm-node-label{font-size:15px;line-height:22px;font-weight:620;letter-spacing:.003em;color:var(--mm-text)}
.mm-node-summary{font-size:12.5px;line-height:18px;margin-top:6px;color:var(--mm-text-sub);font-weight:400}
.mm-node .mm-line{max-width:100%}
.mm-node.is-selected{box-shadow:inset 0 0 0 1px var(--mm-accent),inset 4px 0 0 0 var(--mm-node-bar),0 0 0 2px var(--mm-accent),0 10px 28px rgba(16,24,40,.14)}
:root[data-theme="dark"] .mm-node.is-selected{box-shadow:inset 0 0 0 1px var(--mm-accent),inset 4px 0 0 0 var(--mm-node-bar),0 0 0 2px var(--mm-accent),0 12px 30px rgba(0,0,0,.5)}
.mm-node.is-search-hit{box-shadow:inset 0 0 0 1px var(--mm-hit),inset 4px 0 0 0 var(--mm-node-bar),0 0 0 3px var(--mm-hit),0 0 0 8px var(--mm-hit-soft),0 12px 30px rgba(16,24,40,.16);z-index:5}
:root[data-theme="dark"] .mm-node.is-search-hit{box-shadow:inset 0 0 0 1px var(--mm-hit),inset 4px 0 0 0 var(--mm-node-bar),0 0 0 3px var(--mm-hit),0 0 0 8px var(--mm-hit-soft),0 14px 34px rgba(0,0,0,.55)}
.mm-entry-foot{
  position:absolute;display:flex;align-items:center;gap:4px;
  border-top:1px dashed var(--mm-border);padding:0 1px;overflow:hidden;
}
.mm-entry-foot .mm-badge{flex:none}
.mm-foot-actions{display:flex;align-items:center;gap:3px;margin-left:auto;flex:none}
.mm-mini-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:3px;flex:none;
  height:24px;min-width:24px;padding:0 5px;border-radius:7px;
  border:1px solid var(--mm-border-strong);background:var(--mm-surface);color:var(--mm-text-sub);
  font-size:10.5px;font-weight:600;line-height:1;white-space:nowrap;
  transition:border-color .15s,color .15s;
}
.mm-mini-btn svg{width:13px;height:13px;flex:none}
.mm-mini-btn:hover:not(:disabled){background:var(--mm-accent-soft);border-color:var(--mm-accent-border);color:var(--mm-text)}
.mm-mini-btn:disabled{opacity:.5}
.mm-mini-btn.is-busy{color:var(--mm-info);border-color:var(--mm-info-border);background:var(--mm-info-soft);opacity:1}
.mm-mini-btn.is-busy .mm-spinner{width:10px;height:10px;border-width:1.4px}
.mm-mini-note{font-size:10.5px;font-weight:600;color:var(--mm-text-muted);white-space:nowrap;padding:0 3px}

/* ===== layers rail (inside canvas, does not scale) =================== */
.mm-layer-rail{
  position:absolute;left:12px;top:50px;bottom:64px;z-index:8;
  width:min(364px,calc(100% - 24px));display:flex;flex-direction:column;gap:8px;
  overflow:auto;padding-right:2px;scrollbar-width:thin;
}
.mm-layer-section{
  flex:none;display:flex;flex-direction:column;min-height:0;max-height:60%;
  background:var(--mm-surface);border:1px solid var(--mm-border);border-radius:14px;
  box-shadow:var(--mm-shadow);overflow:hidden;
}
.mm-layer-head{
  flex:none;display:flex;align-items:center;gap:7px;padding:8px 10px;
  background:var(--mm-surface-2);border-bottom:1px solid var(--mm-border);
}
.mm-layer-head-title{font-size:12.5px;font-weight:650;color:var(--mm-text);white-space:nowrap}
.mm-layer-head .mm-badge{margin-left:auto}
.mm-layer-list{display:flex;flex-direction:column;gap:2px;padding:5px;overflow:auto;min-height:0;scrollbar-width:thin}
.mm-layer-empty{font-size:12px;color:var(--mm-text-muted);padding:8px 8px 10px;line-height:1.6}
/* Small per-layer generate/retry action in the rail head (app only; export
   never renders the button). Uses the same tokens as the existing buttons so
   dark and narrow layouts inherit contrast. */
.mm-layer-generate{flex:none;height:24px;padding:0 7px;gap:4px;border-radius:7px;font-size:10.5px;font-weight:650;line-height:1}
.mm-layer-generate svg{width:12px;height:12px}
.mm-layer-generate .mm-spinner{width:10px;height:10px;border-width:1.5px}
.mm-layer-generate.is-busy{color:var(--mm-info);border-color:var(--mm-info-border);background:var(--mm-surface-2);opacity:1}
.mm-layer-item{
  display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px 6px;position:relative;
  padding:6px 7px;border:1px solid transparent;border-radius:9px;cursor:pointer;outline-offset:-2px;
  transition:border-color .14s,box-shadow .14s;
}
.mm-layer-item:hover{background:var(--mm-surface-2)}
.mm-layer-item.is-selected{background:var(--mm-accent-soft);border-color:var(--mm-accent-border)}
.mm-layer-item.is-search-hit{box-shadow:0 0 0 2px var(--mm-hit);border-color:var(--mm-hit)}
.mm-layer-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;font-size:10.5px;font-weight:700;color:#fff;line-height:1}
.mm-layer-mark--ex{background:var(--mm-mark-ex)}
.mm-layer-mark--exr{background:var(--mm-mark-exr)}
.mm-layer-no{flex:none;font-size:11.5px;font-weight:650;line-height:20px;color:var(--mm-text);white-space:nowrap;font-variant-numeric:tabular-nums}
.mm-layer-text{flex:1 1 120px;min-width:0;font-size:12.5px;line-height:20px;color:var(--mm-text-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-layer-item.is-expanded .mm-layer-text{white-space:normal;overflow:visible;text-overflow:clip}
.mm-layer-chevron{flex:none;color:var(--mm-text-faint);display:inline-flex;margin-top:3px;transition:transform .15s}
.mm-layer-chevron svg{width:13px;height:13px}
.mm-layer-item.is-expanded .mm-layer-chevron{transform:rotate(90deg)}
.mm-layer-detail{
  flex-basis:100%;display:flex;flex-direction:column;gap:5px;margin-top:2px;
  padding:7px 3px 2px;border-top:1px dashed var(--mm-border);
  font-size:12px;line-height:1.65;color:var(--mm-text-sub);overflow-wrap:anywhere;
}
.mm-layer-detail p{margin:0}
.mm-detail-k{display:inline-block;font-size:10px;font-weight:650;letter-spacing:.03em;color:var(--mm-text-muted);margin-right:5px;vertical-align:1px}
.mm-layer-linked{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.mm-layer-link{
  display:inline-flex;align-items:center;height:22px;padding:0 7px;border-radius:6px;
  border:1px solid var(--mm-border);background:var(--mm-surface-2);color:var(--mm-text-sub);
  font-size:11px;font-weight:550;white-space:nowrap;
}
.mm-layer-link:hover{border-color:var(--mm-accent-border);background:var(--mm-accent-soft);color:var(--mm-text)}
.mm-layer-meta{font-size:10.5px !important;color:var(--mm-text-muted)}

/* ===== empty / loading / error states ================================ */
.mm-empty{
  position:absolute;left:0;top:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:8px;padding:26px 30px;text-align:center;box-sizing:border-box;
  background:var(--mm-surface);border:1px dashed var(--mm-border-strong);border-radius:20px;
  box-shadow:var(--mm-shadow-sm);
}
.mm-empty-icon{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:13px;background:var(--mm-accent-soft);color:var(--mm-accent);border:1px solid var(--mm-accent-border);margin-bottom:2px}
.mm-empty-icon svg{width:23px;height:23px}
.mm-empty--error .mm-empty-icon{background:var(--mm-danger-soft);color:var(--mm-danger);border-color:var(--mm-danger-border)}
.mm-empty-title{font-size:16px;font-weight:650;color:var(--mm-text);margin:0;line-height:1.4}
.mm-empty-desc{font-size:12.5px;line-height:1.7;color:var(--mm-text-sub);margin:0;max-width:520px;overflow-wrap:anywhere;white-space:pre-line}
.mm-empty-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px}
.mm-empty-note{font-size:11.5px;color:var(--mm-text-muted);margin:2px 0 0;line-height:1.6}

/* ===== side panels =================================================== */
.mm-side{
  flex:none;width:392px;min-width:0;display:flex;flex-direction:column;min-height:0;
  background:var(--mm-surface);border-left:1px solid var(--mm-border);z-index:26;
}
.mm-panel{display:flex;flex-direction:column;gap:12px;padding:14px 15px 22px;overflow:auto;flex:1 1 auto;min-height:0;scrollbar-width:thin}
.mm-panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.mm-panel-head h2{font-size:15px;font-weight:650;margin:0;line-height:1.35;color:var(--mm-text);letter-spacing:.005em}
.mm-panel-sub{font-size:11.5px;line-height:1.6;color:var(--mm-text-muted);margin:3px 0 0}
.mm-panel-hint{font-size:11.5px;line-height:1.65;margin:0;color:var(--mm-text-muted)}
.mm-label{display:block;font-size:12px;font-weight:600;color:var(--mm-text-sub);margin-bottom:5px}
.mm-input,.mm-textarea{
  width:100%;box-sizing:border-box;border:1px solid var(--mm-border-strong);border-radius:9px;
  background:var(--mm-surface-2);color:var(--mm-text);font:inherit;font-size:12.5px;line-height:1.55;
  padding:7px 9px;outline:none;transition:border-color .15s,box-shadow .15s;
}
.mm-input:focus,.mm-textarea:focus{border-color:var(--mm-accent);background:var(--mm-surface);box-shadow:0 0 0 3px var(--mm-accent-soft)}
.mm-input:disabled,.mm-textarea:disabled{opacity:.55;background:var(--mm-surface-3);cursor:not-allowed}
.mm-textarea{resize:vertical;min-height:72px}
.mm-code{font-family:var(--mm-mono);font-size:11.5px;line-height:1.55;white-space:pre;overflow:auto;tab-size:2;min-height:190px}
.mm-row{display:flex;gap:7px;align-items:center}
.mm-row .mm-input{flex:1 1 auto;min-width:0}
.mm-hint{font-size:11px;line-height:1.65;margin:0;color:var(--mm-text-muted)}
.mm-edit-block{
  display:flex;flex-direction:column;gap:8px;padding:11px 11px 12px;
  border:1px solid var(--mm-border);border-radius:12px;background:var(--mm-surface);
}
.mm-edit-block > .mm-btn{align-self:flex-start}
.mm-edit-state{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;color:var(--mm-text-muted);line-height:1.6}
.mm-edit-msg,.mm-ask-msg{
  padding:8px 10px;border-radius:9px;font-size:12px;line-height:1.65;
  border:1px solid var(--mm-info-border);background:var(--mm-info-soft);color:var(--mm-text-sub);
  overflow-wrap:anywhere;white-space:pre-line;
}
.mm-edit-msg[data-kind="error"],.mm-ask-msg[data-kind="error"]{border-color:var(--mm-danger-border);background:var(--mm-danger-soft);color:var(--mm-danger)}
.mm-edit-msg[data-kind="ok"]{border-color:var(--mm-success-border);background:var(--mm-success-soft);color:var(--mm-success)}
.mm-edit-actions{display:flex;flex-wrap:wrap;gap:6px}
.mm-edit-danger{border-color:var(--mm-danger-border)}
.mm-edit-block .mm-layer-head-title{display:flex;align-items:center;gap:6px}
.mm-search-results{display:flex;flex-direction:column;gap:14px;min-height:0}
.mm-search-empty{font-size:12.5px;line-height:1.7;color:var(--mm-text-muted);padding:10px 4px;margin:0}
.mm-result-group{display:flex;flex-direction:column;gap:3px}
.mm-result-group-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 2px 2px;font-size:11px;font-weight:650;color:var(--mm-text-muted);letter-spacing:.01em}
.mm-result-group-kind{font-size:9.5px;font-weight:650;padding:1px 5px;border-radius:5px;background:var(--mm-chip-bg);color:var(--mm-text-muted);letter-spacing:.02em}
.mm-result{
  display:flex;align-items:flex-start;gap:7px;width:100%;text-align:left;
  border:1px solid transparent;background:transparent;border-radius:9px;padding:6px 7px;
  font:inherit;font-size:12.5px;line-height:1.6;color:var(--mm-text-sub);
  transition:border-color .14s;
}
.mm-result:hover{background:var(--mm-surface-2);color:var(--mm-text)}
.mm-result.is-active{background:var(--mm-accent-soft);border-color:var(--mm-accent-border);color:var(--mm-text)}
.mm-result-kind{flex:none;font-size:10px;font-weight:700;line-height:1.7;padding:0 5px;margin-top:2px;border-radius:5px;background:var(--mm-chip-bg);color:var(--mm-text-muted)}
.mm-result.is-active .mm-result-kind{background:var(--mm-surface);color:var(--mm-text-sub)}
.mm-result-excerpt{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.mm-result-excerpt mark{background:var(--mm-hit-soft);color:inherit;border-radius:2px;padding:0 1px;font-weight:650}
.mm-ask-context{
  font-size:12px;line-height:1.7;color:var(--mm-text-sub);white-space:pre-line;
  padding:9px 10px;border:1px solid var(--mm-border);border-radius:10px;background:var(--mm-surface-2);
  overflow-wrap:anywhere;
}
.mm-ask-answer{border:1px solid var(--mm-border);border-radius:12px;background:var(--mm-surface-2);padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.mm-ask-meta{font-size:10.5px;color:var(--mm-text-muted);line-height:1.6}
.mm-ask-text{font-size:13px;line-height:1.78;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--mm-text)}

/* ===== footer ======================================================== */
.mm-foot{
  flex:none;display:flex;justify-content:space-between;align-items:center;gap:6px 14px;flex-wrap:wrap;
  padding:4px 14px;font-size:10.5px;line-height:1.7;color:var(--mm-text-muted);
  background:var(--mm-surface);border-top:1px solid var(--mm-border);
}
.mm-foot-left{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60vw}
.mm-foot-right{white-space:nowrap;font-variant-numeric:tabular-nums}

/* ===== narrow screens ================================================ */
@media (max-width:980px){
  .mm-topbar{padding:8px 10px;gap:7px 8px}
  .mm-crumbs{order:3;flex-basis:100%;flex-grow:0}
  .mm-brand{max-width:calc(100% - 60px)}
  .mm-tools{margin-left:0;flex:1 1 auto}
  .mm-searchbox{flex:1 1 190px}
  .mm-search-input{width:100%;flex:1 1 100px}
  .mm-side{
    position:absolute;top:8px;right:8px;bottom:8px;width:min(392px,calc(100% - 16px));
    border:1px solid var(--mm-border);border-radius:14px;box-shadow:var(--mm-shadow-lg);z-index:36;overflow:hidden;
  }
  .mm-layer-rail{left:8px;top:48px;bottom:60px;width:min(340px,calc(100% - 16px))}
  .mm-zoombar{left:8px;bottom:8px}
  .mm-minimap{right:8px;bottom:8px}
  .mm-mapbar{left:8px;top:8px}
  .mm-foot{padding:4px 10px}
}
@media (max-width:640px){
  .mm-brand{max-width:100%}
  .mm-brand-mark{width:30px;height:30px}
  .mm-title{font-size:14px}
  .mm-tools{flex-basis:100%;gap:5px}
  .mm-searchbox{flex:1 1 100%;order:5}
  .mm-btn--ghost span{display:none}
  .mm-btn--ghost{width:34px;padding:0}
  .mm-layer-toggle{padding:0 7px}
  .mm-zoombar .mm-zoombar-btn{padding:0 6px}
  .mm-zoombar .mm-zoombar-btn.mm-zoom-fit-label{display:none}
  .mm-minimap{transform:scale(.82);transform-origin:right bottom}
  .mm-layer-rail{left:6px;right:6px;width:auto;top:44px;bottom:62px}
  .mm-empty{padding:20px 18px}
}

/* ===== motion / print ================================================ */
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.001ms !important;animation-iteration-count:1 !important;transition-duration:.001ms !important;scroll-behavior:auto !important}
  .mm-spinner{animation:none;border-right-color:currentColor;opacity:.7}
}
@media print{
  .mm-topbar,.mm-zoombar,.mm-minimap,.mm-side,.mm-layer-rail,.mm-toast,.mm-foot,.mm-focus-exit{display:none !important}
  html,body,.mm-app{height:auto;overflow:visible;background:#fff}
  .mm-stage{overflow:visible;background:#fff}
  .mm-canvas-root,.mm-canvas,.mm-world{position:static;inset:auto;overflow:visible;transform:none !important}
}
`.trim()
}

/**
 * Full page CSS: the frozen legacy tokens/components plus the two reviewed
 * studio reading styles. New styles only activate when the page root carries
 * `data-mm-style="focus"|"rail"` (set at runtime by the client).
 * @returns {string} CSS text.
 */
export function mindmapCss() {
  return `${legacyMindmapCss()}\n${STUDIO_CSS}`
}

/**
 * Full inline style: page CSS + the self-contained KaTeX sheet (inline WOFF2
 * fonts as data URLs). Cached per process; deterministic.
 * @returns {string} CSS text safe to place inside a `<style>` element.
 */
export function mindmapStyleSheet() {
  return `${mindmapCss()}\n${mathStyleSheet()}\n`
}

/** Alias kept for callers that prefer the page-oriented name. */
export const pageStyleSheet = mindmapStyleSheet
