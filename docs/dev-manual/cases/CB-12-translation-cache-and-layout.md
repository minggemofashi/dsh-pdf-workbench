# CB-12 · 翻译缓存、分块、排版与选字（付费链路）

- **状态**：历史已修；覆盖模式仍实验；关联 [翻译与 OCR](../features/translation-ocr.md) · [PDF 阅读](../features/pdf-reading.md)

## 现场

- “清理不重要缓存”后，按段落重建报 `no-cache`，已付费逐页译文无法重渲。
- 第一次翻译整章后叠加层字号/位置对不上原文；块缓存像被丢了，退回整页重排。
- 原书译过，拆成子章/重新导入同一页仍重新付费；模型偶尔返回裸 LaTeX（`\pi`、`\(f\)`）导致解析失败，再整页调用、额外计费。
- Typst 重排后公式上下标/字体/标题级别不对；只改排版也必须知道不能动翻译 prompt 版本身份。
- 选字在译文/生成 PDF 上误出现或点不动；或 OCR 扫描页开选字没回退。

## 根因/修复

1. **清理误删**：旧清理删光 `.pdfdesk/translation`，重建实际读 `page-NNN.md/blocks.json/layout.json` + target sidecar。`pruneTranslationRoot` 改为逐层只保留译文/定位/块，只删任务记录/缩略图；付费内容不得当“不重要缓存”清（T-20261204-N1/N-3 / `0e84165`；仓库外 cache 回归脚本）。
2. **首次丢块缓存**（v1.6.1）：首次翻译就留逐页块缓存，叠加层按块重排，避免整页回退；改翻译解析/块合并不能绕开缓存写。
3. **共享页指纹缓存**（T-20261218-21 / `09adfe7`）：原书/拆章以内容身份（页指纹+语言+模型+promptVersion+OCR hash+源块 hash）共用 `.pages` 缓存；命中只重绑本地块 id；任一身份变/坏缓存=miss；`startChapterJob` 先查缓存再调模型。`test/translation-pages.test.mjs`（14）。
4. **裸 LaTeX JSON**（T-20261218-28 / `3500f1e`）：`repairJsonStringEscapes` 只在字符串内把非法转义补双反斜杠，合法 `\\`、`\"`、`\n`、`\uXXXX` 原义保留；不放宽块形状；`test/ocr-translation-source.test.mjs`。真实 A/B/C 只单页、无图 C 未改默认（`docs/changes/translate-ab-20261218.md`）。
5. **排版渲染 vs 翻译 prompt**：`TRANSLATED_RENDER_REVISION`（当前 `r4`，`routes`/`.render-version`）变化触发从缓存重排，不调模型；`TRANSLATION_PROMPT_VERSION='blocks-20261218-v1'` 只在提示/解析契约变时递增。Typst 空底数/上下标、字体 fallback、标题三档字号等修在 `tools/md2typst.py`/`md2overlay_typst.py`/`translation-headings.py`/`fontClassOf`；`latex-to-typst.test`（22）。样章 Serre c09 279 公式/warn0 仅样张证据（T-20261219-03/06）。
6. **三种视图边界**：`box/crop` 框选按块布局、`cover/overlay` 覆盖是实验（导出/打印仍是原书）、`dual` 双语是分栏左原右译文（`:doc:translated`，旧 `:right` 只读回退）；`cover` 标注/疑问按页内百分比可能错位；框存 masks 不是普通 annot。不要再加旧的 reader 内 dual 双列模式。
7. **选字与 OCR**：v2.1.1 新增“选择文字”只对原章 PDF，复用 pdf.js TextLayer；扫描页无文字层只读 `chapter-ocr action:'page-text'` 的已有 durable OCR，不调模型、不计费；选字只写未发送草稿，不自动发送（`pdf-text-select.test.mjs` 18；`chat/attachment-model.js` excerpt）。
8. **OCR 相关缓存计费**归 [CB-13](CB-13-ocr-prefix-and-billing.md)：v2.1.1 durable OCR 内嵌 PDF、只补缺页；不要把 OCR 结果只留可清缓存。
9. **其它**：覆盖层从 1400px 位图改 DOM 文本+KaTeX（v1.5.0）；块对齐/盖错层曾靠每页 `overlayTextPageOk` 退回；双栏/跨页提示“疑似双栏”仍保留；清除翻译缓存/改目标语言要走显式路由并写 `translation-target.json`。

## 防回归 / 测试

`translation-pages`14、`latex-to-typst`22、`ocr-translation-source`、`translation-*`、`pdf-text-select`18、`translation-cache-test`（历史仓库外）；真实模型/OCR 付费路径、真实导入旧缓存、Typst 渲染样张以手工/历史 T 为证据，不能拿单测通过说模型结果正确。

## 未覆盖 / 注意

- 覆盖翻译仍是实验、导出/打印是原书；双语相对稳定。
- `docs/TRANSLATION.md` 头部仍有“未实现”旧口径，与当前源码冲突；`docs/features.md` 也落后，以本卡/源码为准。
- 改 `TRANSLATION_PROMPT_VERSION` = 让模型重翻；改 `TRANSLATED_RENDER_REVISION` = 只重排缓存；两者不要混。
