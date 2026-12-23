/**
 * The chosen note-reading theme (2026-12-17): light = V3 纸本 / 高亮校样,
 * dark = A 夜校样. Both use the same one-character type stamps and semantic
 * title colours, defined once in the type-system section. This file is pure
 * CSS text; note-reader.js appends it to its structural stylesheet only when
 * the saved note page renders the new reading shell.
 */
const NOTE_READER_THEME_CSS = `
/* Trial 3 · 纸本 / 高亮校样：封面仍是墨场，翻到正文是一张温和的纸；
   深松绿目录 + 柔黄绿高亮 + 电气蓝批注，像一本真的装帧过的讲义。 */
.pdfdesk-has-reader .pdfdesk-reader {
  --note-bg: #edf0df; --note-text: #1f2d26; --note-text-sub: #5e6f66; --note-heading: #17231e;
  --note-link: #2b4cff; --note-accent-ink: #2b4cff; --note-border: rgba(29,41,36,.16); --note-border-strong: rgba(29,41,36,.28);
  --note-toc-bg: #17231e; --note-co-bg: #fbfbf3; --note-co-title: #1c2b24; --note-co-edge: #b8c2a3;
  --note-co-blue: #2b4cff; --note-co-blue-ink: #2946cf; --note-co-gray: #7e8a82; --note-co-gray-ink: #52665b;
  --note-co-green: #2f6b47; --note-co-green-ink: #2f6b47; --note-co-example-ink: #2f6b47;
  --note-co-orange: #2f6b47; --note-co-orange-ink: #2f6b47; --note-co-amber: #526b72; --note-co-amber-ink: #4f6572;
  --note-co-exercise: #756018; --note-co-exercise-ink: #756018;
  max-width: none; margin: 0; padding: 28px clamp(20px, 3.4vw, 48px) 96px; background: #edf0df; color: #1f2d26;
}
.pdfdesk-has-reader .pdfdesk-reader-bar { top: 10px; border: 1px solid #111c17; border-radius: 10px; background: #111c17; box-shadow: 0 8px 20px rgba(23,35,30,.18); padding: 7px 10px; margin-bottom: 24px; }
.pdfdesk-has-reader .pdfdesk-reader-bar button { color: #b9c8b6; }
.pdfdesk-has-reader .pdfdesk-reader-bar button:hover { background: rgba(223,255,82,.10); color: #f1f4e7; }
.pdfdesk-has-reader .pdfdesk-reader-home { color: #f1f4e7 !important; }
.pdfdesk-has-reader .pdfdesk-reader-position { color: #b9c8b6; font-family: "Bahnschrift", "Consolas", sans-serif; letter-spacing: .06em; }
.pdfdesk-has-reader .pdfdesk-reader-mode { padding: 2px; background: rgba(241,244,231,.08); }
.pdfdesk-has-reader .pdfdesk-reader-mode button[aria-pressed="true"] { background: #dfff52; color: #101a15; }
.pdfdesk-has-reader .pdfdesk-reader-print { border: 1px solid rgba(223,255,82,.36) !important; color: #dfff52 !important; }
.pdfdesk-has-reader .pdfdesk-reader-print:hover { background: rgba(223,255,82,.12) !important; color: #f1f4e7 !important; }

.pdfdesk-has-reader .pdfdesk-reader-nav { top: 86px; padding: 20px 14px 16px; border: 1px solid #16231c; border-radius: 14px; background: #16231c; color: #e8eddc; box-shadow: 0 10px 28px rgba(23,35,30,.14); scrollbar-color: rgba(223,255,82,.3) transparent; }
.pdfdesk-has-reader .pdfdesk-reader-nav-head { align-items: center; }
.pdfdesk-has-reader .pdfdesk-reader-nav-title { color: #f1f4e7; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 18px; font-weight: 900; }
.pdfdesk-has-reader .pdfdesk-reader-nav-total { color: #dce9a0; font-family: "Bahnschrift", "Consolas", sans-serif; letter-spacing: .04em; }
.pdfdesk-has-reader .pdfdesk-reader-nav-hint { color: #9dac9d; }
.pdfdesk-has-reader .pdfdesk-reader-nav-link { color: #e8eddc; }
.pdfdesk-has-reader .pdfdesk-reader-nav-link:hover { background: rgba(223,255,82,.10); color: #f5f7e8; }
.pdfdesk-has-reader .pdfdesk-reader-nav-no { color: #dce9a0; font-family: "Bahnschrift", "Consolas", sans-serif; font-size: 12px; }
.pdfdesk-has-reader .pdfdesk-reader-nav-count { color: rgba(235,240,214,.62); font-family: "Bahnschrift", "Consolas", sans-serif; font-size: 11px; }
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link { background: #dce9a0; color: #17231e; box-shadow: none; }
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-no,
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-count { color: #24352b; }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub { border-left-color: rgba(223,255,82,.28); }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub button { color: #aebdae; }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub button:hover { background: rgba(223,255,82,.08); color: #dce9a0; }
.pdfdesk-has-reader .pdfdesk-reader-nav-foot { border-top-color: rgba(223,255,82,.16); color: #9dac9d; }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 { margin-bottom: 26px; padding-bottom: 17px; border-bottom: 2px solid #1d2a24; color: #17231e; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: clamp(31px, 2.8vw, 43px); font-weight: 900; line-height: 1.18; letter-spacing: -.022em; box-shadow: 0 4px 0 #dce9a0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act { border: 1px solid rgba(43,76,255,.55); border-radius: 8px; background: #f7f9ee; color: #2b4cff; font-weight: 650; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act:hover { background: #e7ebff; color: #2039b8; }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) { margin: 16px 0; padding: 18px 22px 14px; border: 1px solid #d7ddc8; border-radius: 12px; background: #fbfbf3; box-shadow: 0 2px 4px rgba(23,35,30,.045); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title { border-bottom: 1px solid #e0e6d4; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 14px; font-weight: 700; letter-spacing: .012em; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title::before { width: 6px; height: 6px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > p { margin: 10px 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { border-radius: 6px; color: #5d7063; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act:hover,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block:hover { background: #e8eedc; color: #1d2a24; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example { border: 1px solid #cbd9b1; border-left: 3px solid #4f7b58; border-radius: 12px; background: #f4f8e9; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title { border-bottom-color: #d8e3c2; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--skeleton { border-color: #c8d1b9; background: rgba(251,251,243,.56); box-shadow: none; }
.pdfdesk-has-reader .pdfdesk-reading-next { margin-top: 32px; padding: 16px 20px; border: 1px solid #17231e; border-radius: 10px; background: #17231e; color: #f1f4e7; }
.pdfdesk-has-reader .pdfdesk-reading-next:hover { border-color: #22352b; background: #22352b; }
.pdfdesk-has-reader .pdfdesk-reading-next-label { color: #a8b6a6; }
.pdfdesk-has-reader .pdfdesk-reading-next-label strong { color: #dce9a0; font-size: 14px; font-weight: 650; }
.pdfdesk-has-reader .pdfdesk-reading-next-go { color: #dce9a0; }

/* 浅色 V3 · 语义类型色：暖纸上用六种低饱和油墨 + 一字标记，扫一眼就能分内容。 */
.pdfdesk-has-reader .pdfdesk-reader {
  --type-badge-radius: 6px;
  --type-theorem: #2946cf; --type-theorem-bg: #e7ebff; --type-theorem-ink: #2039aa;
  --type-lemma-bg: var(--type-theorem-bg); --type-lemma-ink: var(--type-theorem-ink);
  --type-corollary-bg: var(--type-theorem-bg); --type-corollary-ink: var(--type-theorem-ink);
  --type-proposition-bg: var(--type-theorem-bg); --type-proposition-ink: var(--type-theorem-ink);
  --type-axiom-bg: var(--type-theorem-bg); --type-axiom-ink: var(--type-theorem-ink);
  --type-definition: #0d7a70; --type-definition-bg: #d8f0ea; --type-definition-ink: #0a625a;
  --type-example: #2f6b47; --type-example-bg: #e1efd2; --type-example-ink: #285b3c;
  --type-proof: #6744b8; --type-proof-bg: #ece4ff; --type-proof-ink: #57379f;
  --type-remark: #a5530a; --type-remark-bg: #f7e6d2; --type-remark-ink: #8a4206;
  --type-exercise: #9a4a2c; --type-exercise-bg: #f5dfd5; --type-exercise-ink: #823a20;
  --type-skeleton: #76847b;
}

/* Shared type system for the trials: colour + one-character stamp in the title.
   Each trial only supplies its own --type-* variables. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title::before {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 22px; box-sizing: border-box;
  width: 22px; height: 22px; padding: 0; border: 1px solid transparent; border-radius: var(--type-badge-radius, 6px);
  background: var(--type-bg, transparent); color: var(--type-ink, #fff); box-shadow: none; transform: none;
  font-family: "Bahnschrift", "Microsoft YaHei", sans-serif; font-size: 11px; font-weight: 700; line-height: 1; letter-spacing: 0;
}

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--theorem > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--lemma > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--corollary > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--proposition > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--axiom > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--formula > .pdfdesk-co-title {
  --co-ink: var(--type-theorem); color: var(--type-theorem);
}
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--theorem > .pdfdesk-co-title::before { content: "理"; background: var(--type-theorem-bg); color: var(--type-theorem-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--lemma > .pdfdesk-co-title::before { content: "引"; background: var(--type-lemma-bg); color: var(--type-lemma-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--corollary > .pdfdesk-co-title::before { content: "推"; background: var(--type-corollary-bg); color: var(--type-corollary-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--proposition > .pdfdesk-co-title::before { content: "命"; background: var(--type-proposition-bg); color: var(--type-proposition-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--axiom > .pdfdesk-co-title::before { content: "公"; background: var(--type-axiom-bg); color: var(--type-axiom-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--formula > .pdfdesk-co-title::before { content: "式"; background: var(--type-theorem-bg); color: var(--type-theorem-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--definition > .pdfdesk-co-title { --co-ink: var(--type-definition); color: var(--type-definition); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--definition > .pdfdesk-co-title::before { content: "定"; background: var(--type-definition-bg); color: var(--type-definition-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title { --co-ink: var(--type-example); color: var(--type-example); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title::before { content: "例"; background: var(--type-example-bg); color: var(--type-example-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--proof > .pdfdesk-co-title { --co-ink: var(--type-proof); color: var(--type-proof); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--proof > .pdfdesk-co-title::before { content: "证"; background: var(--type-proof-bg); color: var(--type-proof-ink); }
/* A card written at a proof address is rendered by the projection as a theorem-
   coloured callout; its address prefix is the stable type hint the DOM carries. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co[data-pdfdesk-address^="proof-"] > .pdfdesk-co-title { --co-ink: var(--type-proof); color: var(--type-proof); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co[data-pdfdesk-address^="proof-"] > .pdfdesk-co-title::before { content: "证"; background: var(--type-proof-bg); color: var(--type-proof-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--remark > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--answer > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--hint > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--question > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--note > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--aside > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--source > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--unknown > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--gap > .pdfdesk-co-title { --co-ink: var(--type-remark); color: var(--type-remark); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--remark > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--answer > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--hint > .pdfdesk-co-title::before { content: "答"; background: var(--type-remark-bg); color: var(--type-remark-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--question > .pdfdesk-co-title::before { content: "问"; background: var(--type-remark-bg); color: var(--type-remark-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--note > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--aside > .pdfdesk-co-title::before { content: "注"; background: var(--type-remark-bg); color: var(--type-remark-ink); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--source > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--unknown > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--gap > .pdfdesk-co-title::before { content: "补"; background: var(--type-remark-bg); color: var(--type-remark-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--exercise > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--solution > .pdfdesk-co-title,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--stmt > .pdfdesk-co-title { --co-ink: var(--type-exercise); color: var(--type-exercise); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--exercise > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--solution > .pdfdesk-co-title::before,
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--stmt > .pdfdesk-co-title::before { content: "题"; background: var(--type-exercise-bg); color: var(--type-exercise-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--figure > .pdfdesk-co-title { --co-ink: var(--type-example); color: var(--type-example); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--figure > .pdfdesk-co-title::before { content: "图"; background: var(--type-example-bg); color: var(--type-example-ink); }

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--chapter > .pdfdesk-co-title { --co-ink: var(--type-theorem); color: var(--type-theorem); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--chapter > .pdfdesk-co-title::before { content: "章"; background: var(--type-theorem-bg); color: var(--type-theorem-ink); }

/* 我的感悟: the reader's own words keep their own single-character stamp, matching
   the editor dialog's 「悟」 badge. The colour comes from the note accent so it
   reads as the reader's voice rather than a model card type. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection > .pdfdesk-co-title::before {
  content: "悟";
  background: color-mix(in srgb, var(--note-link) 14%, transparent);
  color: var(--note-link);
}
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection > p:not(.pdfdesk-co-title) + p:not(.pdfdesk-co-title) {
  margin-top: 16px;
}

.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-co--skeleton > .pdfdesk-co-title { --co-ink: var(--type-skeleton); color: var(--type-skeleton); border-bottom-color: color-mix(in srgb, var(--type-skeleton) 30%, transparent); font-weight: 600; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-co--skeleton > .pdfdesk-co-title::before { content: "待"; border: 1px dashed color-mix(in srgb, var(--type-skeleton) 62%, transparent); border-radius: var(--type-badge-radius, 6px); background: transparent; color: var(--type-skeleton); }

/* 深色 A · 夜校样：V3 纸本的暗部配对。不是简单反相，而是把纸的暖与松绿搬进夜里：
   深松墨绿底、米白字、柔黄绿只做高亮，圆角与宋体保持 V3 的书卷气。 */
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader {
  --note-bg: #101a15; --note-text: #e5ecdf; --note-text-sub: #9caea0; --note-heading: #f1f4e7;
  --note-link: #dce9a0; --note-accent-ink: #dce9a0; --note-border: rgba(220,233,160,.19); --note-border-strong: rgba(220,233,160,.34);
  --note-toc-bg: #0b130f; --note-co-bg: #17241d; --note-co-title: #e5ecdf; --note-co-edge: #3e5644;
  --note-co-blue: #7b9fff; --note-co-blue-ink: #9fb8ff; --note-co-gray: #7e9e90; --note-co-gray-ink: #8edac8;
  --note-co-green: #b7d68b; --note-co-green-ink: #b7d68b; --note-co-example-ink: #b7d68b;
  --note-co-orange: #f5bd7c; --note-co-orange-ink: #f5bd7c; --note-co-amber: #b28a50; --note-co-amber-ink: #f5bd7c;
  --note-co-exercise: #f2a691; --note-co-exercise-ink: #f2a691;
  max-width: none; margin: 0; padding: 28px clamp(20px, 3.4vw, 48px) 96px;
  background-color: #101a15; color: #e5ecdf;
}
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-bar { top: 10px; border: 1px solid #2a3c31; border-radius: 12px; background: #0b130f; box-shadow: 0 8px 22px rgba(2,10,6,.28); padding: 7px 10px; margin-bottom: 24px; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-bar button { color: #a7b6a9; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-bar button:hover { background: rgba(220,233,160,.10); color: #f1f4e7; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-home { color: #f1f4e7 !important; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-position { color: #a7b6a9; font-family: "Bahnschrift", "Consolas", sans-serif; letter-spacing: .06em; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-mode { padding: 2px; background: rgba(241,244,231,.07); }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-mode button[aria-pressed="true"] { background: #dce9a0; color: #17231e; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-print { border: 1px solid rgba(220,233,160,.34) !important; color: #dce9a0 !important; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-print:hover { background: rgba(220,233,160,.10) !important; color: #f1f4e7 !important; }

html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav { top: 86px; padding: 20px 14px 16px; border: 1px solid #273a2e; border-radius: 14px; background: #0b130f; color: #dfe8d9; box-shadow: 0 10px 28px rgba(2,10,6,.24); scrollbar-color: rgba(220,233,160,.28) transparent; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-head { align-items: center; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-title { color: #f1f4e7; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 18px; font-weight: 900; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-total { color: #dce9a0; font-family: "Bahnschrift", "Consolas", sans-serif; letter-spacing: .04em; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-hint { color: #86998b; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-link { color: inherit; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-link:hover { background: rgba(220,233,160,.09); color: #f1f4e7; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-no { color: #dce9a0; font-family: "Bahnschrift", "Consolas", sans-serif; font-size: 12px; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-count { color: rgba(222,233,211,.58); font-family: "Bahnschrift", "Consolas", sans-serif; font-size: 11px; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link { background: #dce9a0; color: #17231e; box-shadow: none; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-no,
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-count { color: #2a3a2e; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-sub { border-left-color: rgba(220,233,160,.24); }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-sub button { color: #93a79a; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-sub button:hover { background: rgba(220,233,160,.08); color: #dce9a0; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-nav-foot { border-top-color: rgba(220,233,160,.14); color: #7e9385; }

html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 { margin-bottom: 26px; padding-bottom: 17px; border-bottom: 2px solid #dce9a0; color: #f1f4e7; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: clamp(31px, 2.8vw, 43px); font-weight: 900; line-height: 1.18; letter-spacing: -.022em; text-shadow: none; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act { border: 1px solid rgba(159,184,255,.48); border-radius: 8px; background: rgba(43,76,255,.08); color: #9fb8ff; font-weight: 650; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act:hover { background: #2b4cff; color: #fff; }

html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) { margin: 16px 0; padding: 18px 22px 14px; border: 1px solid #2a3c31; border-radius: 12px; background: #17241d; box-shadow: 0 2px 5px rgba(2,9,5,.16); }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title { border-bottom: 1px solid rgba(220,233,160,.15); font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 14px; font-weight: 700; letter-spacing: .012em; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > p { margin: 10px 0; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act,
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { border-radius: 6px; color: #9caea0; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act:hover,
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block:hover { background: rgba(220,233,160,.10); color: #dce9a0; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example { border: 1px solid #30483a; border-left: 3px solid #7eaa78; border-radius: 12px; background: #1a2c22; }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title { border-bottom-color: rgba(183,214,139,.22); }
html[data-theme="dark"] .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--skeleton { border: 1px dashed rgba(220,233,160,.25); background: rgba(23,36,29,.52); box-shadow: none; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reading-next { margin-top: 32px; padding: 16px 20px; border: 1px solid #dce9a0; border-radius: 10px; background: #dce9a0; color: #17231e; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reading-next:hover { border-color: #e9f2b6; background: #e9f2b6; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reading-next-label { color: rgba(23,35,30,.68); }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reading-next-label strong { color: #17231e; font-size: 14px; font-weight: 650; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reading-next-go { color: #17231e; }

/* 夜校样的语义类型色：与浅色 V3 用同一套“字标 + 色相”对应关系，暗部调亮。 */
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader {
  --type-badge-radius: 6px;
  --type-theorem: #9fb8ff; --type-theorem-bg: rgba(91,125,255,.20); --type-theorem-ink: #e4ecff;
  --type-lemma-bg: var(--type-theorem-bg); --type-lemma-ink: var(--type-theorem-ink);
  --type-corollary-bg: var(--type-theorem-bg); --type-corollary-ink: var(--type-theorem-ink);
  --type-proposition-bg: var(--type-theorem-bg); --type-proposition-ink: var(--type-theorem-ink);
  --type-axiom-bg: var(--type-theorem-bg); --type-axiom-ink: var(--type-theorem-ink);
  --type-definition: #70d9c7; --type-definition-bg: rgba(45,212,191,.13); --type-definition-ink: #d4f8f1;
  --type-example: #b7d68b; --type-example-bg: rgba(159,193,105,.15); --type-example-ink: #e1f1c7;
  --type-proof: #c5aeff; --type-proof-bg: rgba(167,139,250,.16); --type-proof-ink: #eee5ff;
  --type-remark: #f5bd7c; --type-remark-bg: rgba(245,158,75,.13); --type-remark-ink: #ffe4c2;
  --type-exercise: #f2a691; --type-exercise-bg: rgba(240,120,93,.13); --type-exercise-ink: #ffdbcf;
  --type-skeleton: #8da093;
}

/* Independent note views + full-column host layout + host controls moved into
   the note's own top bar (2026-12-17 follow-up). */
html[data-pdfdesk-note-view="read"] .pdfdesk-ww { display: none !important; }
html:not([data-pdfdesk-note-view="read"]) .pdfdesk-doc.pdfdesk-has-reader { display: none !important; }
html[data-pdfdesk-note-view="home"] { height: 100%; overflow: hidden !important; overscroll-behavior: none; }
html[data-pdfdesk-note-view="home"] body { height: 100%; overflow: hidden !important; overscroll-behavior: none; }

.pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-bar { max-width: none; }
.pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-grid { grid-template-columns: minmax(236px, 300px) minmax(0, 1fr); gap: 32px; justify-content: stretch; }
.pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-main { min-width: 0; }

.pdfdesk-has-reader .pdfdesk-reader-doc { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 9px; background: rgba(241,244,231,.08); }
.pdfdesk-has-reader .pdfdesk-reader-doc button { height: 28px; padding: 0 10px; }
.pdfdesk-has-reader .pdfdesk-reader-doc button[aria-pressed="true"] { background: #dfff52; color: #101a15; font-weight: 650; }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-doc { background: rgba(241,244,231,.07); }
html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader-doc button[aria-pressed="true"] { background: #dce9a0; color: #17231e; }
.pdfdesk-has-reader .pdfdesk-reader-bar [hidden] { display: none !important; }
.pdfdesk-has-reader .pdfdesk-reader-bar button:disabled { opacity: .42; cursor: default; }

/* Every note card shares the same inner rail. The old detail/proof/example
   selectors carry a higher specificity than the V3 card rule, which pushed
   their title badges 10px farther right than theorem/answer cards. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) { padding: 18px 22px 14px !important; }

/* One action rail at the bottom-right of every card. The page script moves the
   existing icon buttons and the new explicit 跳转原文 button into this rail;
   a folded <details> keeps its rail inside the summary, then moves it to the
   true foot when opened. */
.pdfdesk-has-reader .pdfdesk-card-actions { display: flex; flex: 0 0 100%; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 4px; width: 100%; margin-top: 10px; }
.pdfdesk-has-reader .pdfdesk-card-actions > * { position: static !important; top: auto !important; right: auto !important; float: none !important; margin-left: 0 !important; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 2px; position: static !important; top: auto !important; right: auto !important; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-chat-jump,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card { display: inline-flex; align-items: center; justify-content: center; gap: 5px; width: auto; height: 28px; margin: 0; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--note-text-sub); font: inherit; font-size: 12px; font-weight: 550; line-height: 1; white-space: nowrap; opacity: .9; cursor: pointer; transition: background-color .16s ease, color .16s ease; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act:hover,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block:hover,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-chat-jump:hover,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card:hover { background: color-mix(in srgb, var(--note-link) 10%, transparent); color: var(--note-text); opacity: 1; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act:focus-visible,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block:focus-visible,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-chat-jump:focus-visible,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act > svg,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block > svg,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-chat-jump > svg,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card > svg { display: block; width: 14px; height: 14px; flex: none; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action]::after,
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block[data-pdfdesk-action]::after { content: ""; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action="walk"]::after { content: "按例子的证明"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action="check"]::after { content: "生成习题"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action="reload-card"]::after { content: "重载"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action="answer-again"]::after { content: "重新生成"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act[data-pdfdesk-action="exercise-solve"]::after { content: "生成解答"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block[data-pdfdesk-action="hide-block"]::after { content: "隐藏"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-act-block[data-pdfdesk-action="restore-block"]::after { content: "恢复"; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card { border: 1px solid color-mix(in srgb, var(--note-link) 28%, transparent); background: color-mix(in srgb, var(--note-link) 7%, transparent); color: var(--note-link); font-weight: 600; }
.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card:hover { background: color-mix(in srgb, var(--note-link) 15%, transparent); color: var(--note-text); }
.pdfdesk-has-reader .pdfdesk-jump-card.is-jumping > svg { animation: pdfdesk-jump-nudge .24s ease-out both; }
.pdfdesk-has-reader .pdfdesk-reading-section.is-arriving { animation: pdfdesk-reading-arrive .18s cubic-bezier(.2,.7,.3,1) both; }
.pdfdesk-has-reader .pdfdesk-co--details:not([open]) > .pdfdesk-co-title > .pdfdesk-card-actions { margin-top: 6px; }
@keyframes pdfdesk-reading-arrive { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes pdfdesk-jump-nudge { 0% { transform: translate(0, 0); } 45% { transform: translate(3px, -3px); } 100% { transform: translate(0, 0); } }

/* Closed example cards: the 全部展开 pill stays in the title row; the action
   rail follows below it with the same sans-serif footer look as theorem and
   definition cards. Print keeps its original summary rule. */
@media screen {
  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example.pdfdesk-co--details:not([open]) > .pdfdesk-co-title {
    border-bottom: 0;
    padding-bottom: 0;
    margin-bottom: 0;
    row-gap: 0;
  }
  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example.pdfdesk-co--details:not([open]) > .pdfdesk-co-title > .pdfdesk-card-actions {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--note-border);
    font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
    letter-spacing: normal;
  }
  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example.pdfdesk-co--details:not([open]) > .pdfdesk-co-title > .pdfdesk-co-title-text {
    flex: 1 1 0;
    min-width: 0;
  }
}

.pdfdesk-generation { position: fixed; right: 20px; bottom: 20px; z-index: 95; box-sizing: border-box; width: min(360px, calc(100vw - 32px)); padding: 12px 14px; border: 1px solid #2a3c31; border-radius: 12px; background: #111c17; color: #f1f4e7; box-shadow: 0 10px 28px rgba(6,15,11,.28); font-family: "Noto Sans SC", "Microsoft YaHei UI", sans-serif; font-size: 12px; line-height: 1.5; }
.pdfdesk-generation[hidden] { display: none !important; }
.pdfdesk-generation-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.pdfdesk-generation-head strong { min-width: 0; color: #f1f4e7; font-size: 13px; font-weight: 650; }
.pdfdesk-generation-head span { flex: none; color: #b9c8b6; font-family: "Bahnschrift", "Consolas", sans-serif; font-size: 11px; }
.pdfdesk-generation-progress { margin: 6px 0 0; color: #b9c8b6; font-size: 11px; }
.pdfdesk-generation-error { margin: 6px 0 0; color: #ffb9aa; font-size: 12px; }
.pdfdesk-generation-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: 10px; }
.pdfdesk-generation-actions button { appearance: none; height: 28px; padding: 0 10px; border: 1px solid rgba(223,255,82,.32); border-radius: 7px; background: transparent; color: #dfff52; font: inherit; font-size: 12px; font-weight: 550; cursor: pointer; }
.pdfdesk-generation-actions button:hover { background: rgba(223,255,82,.12); }
.pdfdesk-generation-actions button:disabled { opacity: .45; cursor: default; }
.pdfdesk-generation-actions button[hidden] { display: none; }
html[data-theme="dark"] .pdfdesk-generation { border-color: #3c5342; background: #17241d; color: #e5ecdf; box-shadow: 0 10px 26px rgba(0,0,0,.28); }
html[data-theme="dark"] .pdfdesk-generation-head strong { color: #e5ecdf; }
html[data-theme="dark"] .pdfdesk-generation-actions button { border-color: rgba(220,233,160,.35); color: #dce9a0; }
.pdfdesk-reading-section.is-generating > h2::after { content: "生成中"; display: inline-flex; align-items: center; height: 24px; padding: 0 8px; border-radius: 6px; background: #dce9a0; color: #17231e; font: 600 12px/1 "Noto Sans SC", "Microsoft YaHei UI", sans-serif; letter-spacing: 0; }
.pdfdesk-reader-nav-item.is-generating .pdfdesk-reader-nav-name::after { content: " · 生成中"; color: #dce9a0; font-size: 11px; font-weight: 600; }
html[data-theme="dark"] .pdfdesk-reader-nav-item.is-generating .pdfdesk-reader-nav-name::after { color: #dce9a0; }

@media (max-width: 1080px) {
  .pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-grid { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-bar { max-width: none; }
}

/* Host actions folded into the note page: one overflow sheet + one trigger in
   the reading bar and one in the cover header. The menu lives outside both
   views (after the cover, before the article) so the same nodes stay reachable
   on the home first screen and while reading. */
.pdfdesk-host-menu[hidden],
.pdfdesk-reader-menu-toggle[hidden],
.pdfdesk-ww-menu-toggle[hidden],
.pdfdesk-host-menu [hidden] { display: none !important; }
.pdfdesk-host-menu {
  --menu-bg: #f5f7ea; --menu-fg: #1f2d26; --menu-sub: #5e6f66; --menu-border: rgba(29,41,36,.18);
  --menu-hover: rgba(43,76,255,.08); --menu-accent: #2b4cff; --menu-danger: #b3261e;
  position: fixed; top: 66px; right: clamp(12px, 2.4vw, 24px); z-index: 120;
  box-sizing: border-box; width: min(310px, calc(100vw - 24px));
  max-height: calc(100vh - 84px); max-height: calc(100dvh - 84px); overflow-y: auto;
  padding: 8px; border: 1px solid var(--menu-border); border-radius: 12px;
  background: var(--menu-bg); color: var(--menu-fg); box-shadow: 0 14px 36px rgba(23,35,30,.2);
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: 13px; line-height: 1.5; text-align: left;
}
html[data-theme="dark"] .pdfdesk-host-menu {
  --menu-bg: #17241d; --menu-fg: #e5ecdf; --menu-sub: #9caea0; --menu-border: rgba(220,233,160,.24);
  --menu-hover: rgba(220,233,160,.1); --menu-accent: #dce9a0; --menu-danger: #ffb4a8;
  box-shadow: 0 14px 36px rgba(0,0,0,.35);
}
.pdfdesk-host-menu-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 4px 6px 8px; }
.pdfdesk-host-menu-title { color: var(--menu-fg); font-size: 13px; font-weight: 650; }
.pdfdesk-host-menu-close { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--menu-sub); font: inherit; font-size: 18px; line-height: 1; cursor: pointer; }
.pdfdesk-host-menu-close:hover { background: var(--menu-hover); color: var(--menu-fg); }
.pdfdesk-host-menu-group { display: flex; flex-direction: column; gap: 2px; padding: 6px 0; border-top: 1px solid var(--menu-border); }
.pdfdesk-host-menu-label { padding: 2px 8px 4px; color: var(--menu-sub); font-size: 11px; line-height: 1.5; letter-spacing: .06em; }
.pdfdesk-host-menu-group button { display: flex; align-items: center; justify-content: flex-start; width: 100%; box-sizing: border-box; min-height: 34px; padding: 0 9px; border: 0; border-radius: 8px; background: transparent; color: var(--menu-fg); font: inherit; font-size: 13px; line-height: 1.4; text-align: left; cursor: pointer; }
.pdfdesk-host-menu-group button:hover:not(:disabled) { background: var(--menu-hover); }
.pdfdesk-host-menu-group button:focus-visible, .pdfdesk-host-menu-close:focus-visible, .pdfdesk-reader-menu-toggle:focus-visible, .pdfdesk-ww-menu-toggle:focus-visible { outline: 2px solid var(--menu-accent, var(--note-link)); outline-offset: 2px; }
.pdfdesk-host-menu-group button:disabled { opacity: .42; cursor: default; }
.pdfdesk-host-menu-group button.is-danger { color: var(--menu-danger); }
.pdfdesk-host-menu-seg { display: inline-flex; align-items: center; gap: 2px; align-self: flex-start; margin: 0 6px; padding: 2px; border-radius: 9px; background: color-mix(in srgb, var(--menu-fg) 6%, transparent); }
.pdfdesk-host-menu-seg button { width: auto; min-height: 28px; height: 28px; padding: 0 12px; justify-content: center; }
.pdfdesk-host-menu-seg button[aria-pressed="true"] { background: var(--menu-accent); color: #101a15; font-weight: 650; }
html[data-theme="dark"] .pdfdesk-host-menu-seg button[aria-pressed="true"] { color: #17231e; }
.pdfdesk-host-menu-note, .pdfdesk-host-menu-error, .pdfdesk-host-menu-busy { margin: 0; padding: 4px 9px; font-size: 12px; line-height: 1.55; }
.pdfdesk-host-menu-note { color: var(--menu-sub); }
.pdfdesk-host-menu-busy { color: var(--menu-sub); }
.pdfdesk-host-menu-error { color: var(--menu-danger); }
.pdfdesk-host-menu-usage { padding: 2px 4px; }
.pdfdesk-host-menu-usage p { margin: 2px 0 0; padding: 0 5px; color: var(--menu-sub); font-size: 12px; line-height: 1.55; }
.pdfdesk-host-menu-usage details { padding: 4px 5px; }
.pdfdesk-host-menu-usage summary { color: var(--menu-fg); font-size: 12px; font-weight: 600; cursor: pointer; }
.pdfdesk-host-menu-usage button { width: auto; min-height: 28px; margin-top: 4px; padding: 0 9px; display: inline-flex; border: 1px solid var(--menu-border); border-radius: 7px; background: transparent; color: var(--menu-fg); font: inherit; font-size: 12px; cursor: pointer; }
.pdfdesk-host-menu-usage button:hover { background: var(--menu-hover); }
html[data-pdfdesk-note-view="read"] .pdfdesk-host-menu-group[data-host-menu-view] { display: none !important; }
.pdfdesk-has-reader .pdfdesk-reader-bar .pdfdesk-reader-menu-toggle { min-width: 32px; padding: 0 8px; border: 1px solid rgba(223,255,82,.28) !important; color: #dce9a0 !important; font-size: 15px; line-height: 1; }
.pdfdesk-has-reader .pdfdesk-reader-bar .pdfdesk-reader-menu-toggle:hover { background: rgba(223,255,82,.12) !important; color: #f1f4e7 !important; }
.pdfdesk-ww-top .pdfdesk-ww-menu-toggle { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 30px; height: 30px; padding: 0; border: 1px solid var(--ww-panel-border); border-radius: 8px; background: transparent; color: var(--ww-top-muted); font: inherit; font-size: 16px; line-height: 1; cursor: pointer; }
.pdfdesk-ww-top .pdfdesk-ww-menu-toggle:hover { background: var(--ww-hover-bg); color: var(--ww-hover-fg); }
.pdfdesk-ww-top .pdfdesk-ww-menu-toggle:focus-visible { outline: 2px solid var(--ww-accent); outline-offset: 2px; }

/* Folded cards: reveal on click, then a short height + fade on the native
   ::details-content box (160ms, no JS owner, so rapid clicks and the run's
   全部展开 / 全部收起 reverse cleanly). Browsers without ::details-content or
   interpolate-size simply open instantly; reduced motion disables it. */
@supports selector(::details-content) {
  .pdfdesk-doc.pdfdesk-has-reader details.pdfdesk-co--details { interpolate-size: allow-keywords; }
  .pdfdesk-doc.pdfdesk-has-reader details.pdfdesk-co--details::details-content {
    height: 0; overflow: clip; opacity: 0;
    transition: height .16s ease, opacity .16s ease, content-visibility .16s allow-discrete;
  }
  .pdfdesk-doc.pdfdesk-has-reader details.pdfdesk-co--details[open]::details-content { height: auto; opacity: 1; }
}

/* Hover/focus explanations: one fixed layer under <body>, above the overflow
   menu (z 120). Instant, no transition; deep ink on paper and its dark pairing.
   The box is measured in script and clamped to an 8px viewport margin. */
.pdfdesk-hover-tip {
  position: fixed; z-index: 130; box-sizing: border-box;
  max-width: min(280px, calc(100vw - 16px));
  padding: 8px 10px; border: 1px solid rgba(241,244,231,.16); border-radius: 8px;
  background: #111c17; color: #f1f4e7;
  box-shadow: 0 8px 20px rgba(6,15,11,.28);
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: 12px; font-weight: 500; line-height: 1.55; letter-spacing: .01em;
  text-align: left; white-space: normal; overflow-wrap: anywhere;
  pointer-events: none; user-select: none;
}
.pdfdesk-hover-tip[hidden] { display: none !important; }
html[data-theme="dark"] .pdfdesk-hover-tip {
  border-color: #3c5342; background: #f1f4e7; color: #17231e;
  box-shadow: 0 8px 20px rgba(0,0,0,.32);
}

@media (max-width: 720px) {
  .pdfdesk-ww-top { gap: 6px 10px; }
}
@media (max-width: 480px) {
  .pdfdesk-ww-book { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .pdfdesk-has-reader .pdfdesk-reading-section.is-arriving,
  .pdfdesk-has-reader .pdfdesk-jump-card.is-jumping > svg { animation: none !important; }
  .pdfdesk-doc.pdfdesk-has-reader details.pdfdesk-co--details::details-content { transition: none !important; }
}
@media print {
  html:not([data-pdfdesk-note-view="read"]) .pdfdesk-doc.pdfdesk-has-reader,
  html[data-pdfdesk-note-view="read"] .pdfdesk-doc.pdfdesk-has-reader { display: block !important; }
  .pdfdesk-has-reader .pdfdesk-card-actions { display: none !important; }
  .pdfdesk-host-menu, .pdfdesk-reader-menu-toggle, .pdfdesk-ww-menu-toggle, .pdfdesk-generation { display: none !important; }
  .pdfdesk-hover-tip { display: none !important; }
}
`

export { NOTE_READER_THEME_CSS }
