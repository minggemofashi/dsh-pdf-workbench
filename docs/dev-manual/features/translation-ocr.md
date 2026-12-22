# 功能卡 · 翻译与扫描书 OCR

- **状态**：2026-12-23 H83 后；翻译三种视图里覆盖翻译仍为**实验**；OCR 按成功页计费且需用户明确确认；H83 的 AI 批量 `prepare` 只有在用户确认整份计划后才可调用同一 OCR/新建前缀流程，真实 c01/c02 验证已完成（14 页/0.021 元；2 个共享前缀）。相关事故：[CB-12](../cases/CB-12-translation-cache-and-layout.md) / [CB-13](../cases/CB-13-ocr-prefix-and-billing.md) / [CB-25](../cases/CB-25-ocr-empty-page-ink-audit.md)
- **先看入口**：[功能实现路径](../feature-paths.md)

## 用户可见能力与正确效果

### 翻译（一个菜单、三种看法）

- 框选翻译（`box`/存储 `crop`）：按 `layout.json` 的块框放浏览器文本层+KaTeX；框与字同源、缩放清晰；可手动拖多个译文框或“框住本页块”；框存 per-chapter `masks`（不是普通标注）。无可靠块缓存时整页回退，提示可“按段落重建”，重建只读本地缓存零模型调用。
- 覆盖翻译（`cover`/存储 `overlay`，**实验**）：整页译文按页码盖住原文（页号对齐）；标注/疑问按页内百分比，译文边界/页数不同可能错位；**导出/打印仍是原书**，不是译文。
- 双语对照（`dual`）：交给分栏预设，左原 PDF、右 `_translated.pdf` 译文页签/变体（不是旧 reader 内 dual 双列模式）；两列独立标注键，译文变体写 `:doc:translated`。
- 任务：整章按页异步翻译、逐页缓存、失败页记录/取消/断点续译；目标 zh/en；有质量门 OCR 时 rich OCR 块作为主文本源（保留页面图校验，公式块仅明显坏时最小修复），否则视觉块或整页回退；图块/图注/公式可保留原文框。再次选当前模式即关闭；框选工具只在框选视图打开时可用；`pdfdesk:translate-mode` 白名单 `crop|overlay|dual`。
- 排版：有 Typst 用 Typst，否则回退 TeX Live/xelatex；两者都没有必须明确报错。`_translated.pdf`/`_overlay.pdf` **只从逐页缓存重渲，不重复付费**。字体大小/标题分级属渲染修订：`routes` 的 `TRANSLATED_RENDER_REVISION`（当前 `r4`）与 `.render-version` 变化触发重排；`TRANSLATION_PROMPT_VERSION`（`blocks-20261218-v1`）只在提示/解析契约变化时递增，**不要为了样式改动递增 prompt 版本导致重翻**。v2.1.1 样章 Serre c09 重排 6 页/warn0/279 公式；只是样章证据，不是模型正确性保证。

### 扫描书 OCR（v1.8.0；v2.1.1 重大变更）

- 按章、默认不自动做：首次建立前缀/生成笔记前提示页数与费用（按成功页从 DeepSeek 账号扣）；用户确认才跑。可用文字层正常时跳过 OCR；扫描章无可用 OCR 才提示或页图回退，客户端不猜。H83 例外路径：`pdfdesk_exercise_batch` 的 `plan` 只读列出缺页/费用，用户明确确认整份计划后 `prepare` 才调用同一 OCR 服务/质量门/前缀流程；只补缺失页，已备 OCR/前缀/原生文本跳过，失败停止不自动重试；`confirm` 只是调用标记，不是安全边界。2026-12-23 真实 AI 验证按此执行：c01 6/6 + c02 8/8 页，实际 0.021 元、2 个共享前缀；未确认路径不触发付费。
- **空文本但有内容页（H27）**：OCR 偶尔对真实有文字的页返回 `text:''` + `finish:'stop'`；这种页不触发旧的 `needsReview`，coverage 仍可 ≥80%（c02 32/35=91.4%）→ 静默丢内容（c02 丢「习题一」）。`ocr.js auditOcrEmptyPages` 对 chars=0 且未 flagged 的页用 `pdf_ocr_embed.py ink` 量页身墨迹（40dpi，暗像素<180 占页身采样 ≥1%），有墨迹就并入 `quality.needsReview`（不改 coverage/text/cost/schema，不重新计费）；在 `createOcrService.start`、`loadOcrDurable`、`readOcrCandidate` 直读分支都审；缓存回写 enriched `needsReview`，内嵌包不重写（清缓存后可从 vault 再审计）；工具失败/无 bridge 时退回旧行为。纯白/仅页眉页码的页 <1% 不误报。整页图/极少墨迹的阈值是启发式（见 CB-25）。
- **习题页同一质量门（H37）**：`/chapter-exercises` 不再在 `prepared.code==='no-ocr'` 时回退旧索引；它渲染同一主题的 OCR 缺口页（`ocrBlocked:{pages,coverage,review}`），列出缺页和 `data-cx-reocr` 补识别入口；点击走既有 `re-ocr`→`/chapter-ocr` 链，完成后广播 `CHAPTER_EXERCISES_CHANGED_EVENT` 刷新打开的习题 iframe。真实 c06 缺第 4 页导致习题 6.1 整体缺失；授权补 8 个 flagged 页后 coverage 1、needsReview []，重建 source/index 得 3 组 21 题（见 CB-29）。**H57/CB-38 补漏**：损坏原生层可能出现 C0/C1 控制符+Latin-1 乱码而非 PUA；`textQualityOf` 将控制符/替换符 >0.5% 也判 `low`。`/chapter-exercises` 对 `no-ocr` 不再要求 `ocrGateReport` 非空才拦，否则没有 OCR sidecar 的损坏章会回退旧索引/显示空习题；现必出原生文字层损坏或 OCR 缺口提示（无 report 由缓存文字判定损坏，空白扫描不误称损坏），按钮复用 `data-cx-open-note-prep` 打开准备页，不自动 OCR。OCR 结果读回的质量门/覆盖率阈值不变。
- **待复核回退不覆盖旧 OCR source（H29）**：质量门挡住 OCR 后，`/chapter-source` 可能回退到只有占位页的 `text.md`；旧逻辑会把 `writeSource` 写回并覆盖 OCR source，连带丢掉笔记地址/封面样式与 canonical 习题索引。修：`chosen=text && quality=low && blocked OCR markdown 存在 && previousSource.provider==='ocr' && current parser` 时只返回内存 text fallback（`cached:false` 语义不变），不写盘；真实 c02 已恢复 source 9节/124条/54 exr、quiz index 7组/54题，22/22 张卡地址匹配（含回补 1 条段落定义）。见 CB-25。
- 路由 `/pdfdesk/chapter-ocr` actions：`start/status/cancel/info/accept/page-text`；返回页数、完成/失败/缺页、质量门（质量门可手动“仍然用当前 OCR 生成笔记”放行）；质量未通过页/缺页可只重识别问题页；整本 OCR 不在这层全自动；整章约页数上限按当前实现。
- **持久化与防重复计费（v2.1.1）**：OCR 识别成功把结果作为 `pdfdesk-ocr.json` **内嵌追加到源 PDF**，带原字节前缀长度/哈希锚；`loadOcrDurable` 先读可清缓存并校验内嵌/旧缓存，旧缓存可免费迁入；只有成功替换 PDF 后才按新 stat 写 sidecar。写 PDF 失败保留结果并报 `embed-failed`（下次命中缓存不二次计费）。不要只把识别结果留在可清缓存里，否则清缓存/备份漏掉＝重复付费。内嵌追加增大 PDF 且无 GC；加密/签名/只读 PDF 拒绝写；外部非追加重存令锚失效安全拒绝；替换/重存后旧前缀/OCR 要重新验证。
- 部分页已识别时只上传缺失页，不全章重传；合并结果重算覆盖率/复核页并清临时字段，不完整缓存不得标 done。图片 JPEG 重压/水印/重排会使页指纹漏配；跨库/外部副本不保证命中。
- 关键文件：`src/host/ocr.js`、`ocr-vault.js`（`pageInk`）、`ocr-prefix.js`、`routes/ocr.js`、`chapter-text.js`、`note-task.js`（`readOcrCandidate` 审计）、`tools/pdf_ocr_embed.py`（`ink` 子命令）；`routes/translation.js`：`translate-chapter/status/cancel/rebuild-overlay/realign-overlay/rebuild-translated/translated-info/clear-translation-cache`；`translate-job.js` `startChapterJob`/`fontClassOf`；`translate-blocks.js` `parseJson`/`promptFor`；`translation-pages.js`；`tools/{translation-headings.py,md2typst.py,md2overlay_typst.py,realign_overlay.py,block_merge.py}`；`host/derived.js`；客户端 `features/translation/{facts,...}.js`、`reader/reader.js` `setTranslationMode/runTranslate/maskUp`、`reader/overlay.js` `OverlayTextLayer`/`overlayTextPageOk`、`reader/overlay-state.js`。
- 缓存/数据：`<库>/.pdfdesk/translation/<book>/<code>/page-NNN.md`、`.blocks.json`、`.layout.json`、`translation-target.json` 是付费/可重建文本与定位，**清缓存/清不重要缓存必须保留**；共享移植缓存 `<库>/.pdfdesk/translation/.pages/<fingerprint>/<target>/<64位key>.json`（format1，含 fingerprint,target,model,promptVersion,ocrHash,sourceHash,key,markdown,blocks,savedAt）。页指纹+语言+模型+prompt+OCR hash+源块 hash 匹配才复用；本地块 id/几何可重绑，任一身份变或坏缓存=miss，不跨页误配。Host 任务缓存与状态：`translation-target.json` 等；`_translated.pdf/_overlay.pdf` 在对应 PDF 目录 `_产出/`（旧同级产物则原位更新）；`overlayReflowPages` / `pdfdesk:reflow:<book>:<code>` 标示哪页退化。
- 清理注意：不能“清不重要缓存”时删掉整个 translation；`pruneTranslationRoot` 只保留逐页译文/关系文件，删任务记录/缩略图需明确；付费内容保留。
- 模型选择：翻译用「设置 → AI 模型」的独立选择（follow/pinned）；改模型后身份 hash 变，旧缓存不混用；模型需支持图片（除非走 OCR 文本路径且符合实现）。

## 历史坑（证据 → 防回归）

- 清不重要缓存误删整章逐页译文缓存、导致“按段落重建” `no-cache`、已付费重渲 → N1/N-3；清理逻辑只删临时记录/缩略图，保留 pages/blocks/layout/target。
- 覆盖层从 1400px 位图改 DOM 文本+KaTeX（v1.5.0）；整页重排 vs 块对齐；v1.6.1 首次翻译丢掉块缓存 → 首次翻译就写块缓存，否则叠加层退回整页重排；`test/paint-queue` 不相关，翻译相关 `translation-*`、`latex-to-typst`。
- 原书与拆章重复付费：章缓存只按本地页码/块 id，拆分副本 miss；共享页面指纹缓存修复（T-20261218-21 / `09adfe7`）。`test/translation-pages.test.mjs`。
- 模型裸 LaTeX 单反斜杠使 JSON 分块失败并额外整页计费（T-20261218-28 / `3500f1e`）：`repairJsonStringEscapes` 只修字符串内非法转义，保留合法 `\\`、`\"`、`\n`、`\uXXXX`；不放宽块形状；`test/ocr-translation-source.test.mjs`。
- Typst 空底数/上标、字体 fallback、标题 3 档字号/加粗、`\ell_2` 等公式/排版问题（T-20261219-03 等）→ 渲染修订 bump `TRANSLATED_RENDER_REVISION`，不调用模型；`latex-to-typst.test` 22、`translation-pages` 等。
- OCR 缓存被清/被备份排除/旧 done 吞错/部分页识别仍整章重传/失败续跑重复计费（T-20261214-125、T-20261218-20 / `231adfb`、OCR-vault）：see [CB-13](../cases/CB-13-ocr-prefix-and-billing.md)，必须保留 durable OCR 内嵌、锚校验、只补缺页、不完整不得 done，`test/ocr-vault.test.mjs`、`ocr-vault-index`、`ocr-route`、`ocr`、`ocr-prefix`、`ocr-translation-source`。
- 扫描章第一次建前缀会整章按批读、不设页数上限；OCR 质量门/页图回退；旧缓存复用。修改 OCR 触发计费路径先确认「是否需要用户确认/成功页计费」并测不会重复请求。
- H83 AI 批量准备：`plan` 只读、零模型/OCR；`prepare` 只在用户确认整份计划后调用，复用现有 OCR 服务/质量门/`ensureBaseSession`，只补缺页、等待运行中的 OCR、不重复启动，失败不重试；fake 测试 74 项通过；2026-12-23 DSH 完整重启后真实 AI 验证：plan c01/c02 7 组 preparable/14 页/0.021 元/2 前缀；用户确认后 prepare 成功（c01 6/6 页/0.009 元、c02 8/8 页/0.012 元，2 前缀 created/canonical present/7 runnable）；run 7 个独立会话/37 题 done，最终 check 25 组/101 题 25/25 ok；既有 24+40 题答案无覆盖错误，未选中本组题保持未答（仅题组元数据补齐，既有行为）；无失败/取消/自动重试。基础前缀共 14108 tokens（cacheRead 512）；解题会话 token 未返回，不编造；数学正确性未独立复算。

## 验证入口

- 翻译：`translation-pages`（14）、`translation-cache-test`（仓库外历史）、`latex-to-typst`（22）、`translation-*`、`ocr-translation-source`；真实模型 A/B 只在历史（`docs/changes/translate-ab-20261218.md`）单页，不代表默认已换模型；真实排版样张见 `docs/changes/next.md` T-20261219-03/06。
- OCR：`ocr.test.mjs`、`ocr-route.test.mjs`、`ocr-vault.test.mjs`、`ocr-vault-index.test.mjs`、`ocr-prefix.test.mjs`、`ocr-translation-source.test.mjs`；需要真实付费/真实 PDF 的项未由无头/假传输覆盖，必须手测并说明费用。
- 相关文档：`docs/TRANSLATION.md` 头部的“未实现”等旧口径已过时，以源码与本卡为准；`docs/changes/v2.1.1.md`/`next.md` 有当时实测记录。
