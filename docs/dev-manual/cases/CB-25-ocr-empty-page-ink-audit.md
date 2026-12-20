# CB-25 · OCR 把有内容的页返回为空，质量门仍静默通过

- **状态**：已修（H27）；真实 c02 sidecar 审计通过（[2,4,5]）；**待用户重启/重载 DSH 后手点「重新识别这 3 页」并重测**。
- **关联功能卡**：[翻译与 OCR](../features/translation-ocr.md) · [章节习题](../features/exercises.md) · [CB-13 OCR 计费](CB-13-ocr-prefix-and-billing.md) · [CB-08 真实输入](CB-08-input-races-and-scroll.md)

## 现场

- `代数学基础` 第二章 c02 的「章节习题」总览显示 7 组、54 题，从「01 习题二」开始；原书第 5 页（书页 50）的「习题一」7 题没出现。笔记页的习题行也没有习题一。`state.json` 的章节是 c02，`index.json` 的 groups 是 s-2.2…s-2.8。
- 旧 `产物/` 里的「习题一 解答.md」不参与 canonical；不是前端过滤了「习题一」。

## 根因

1. 真实 PDF 第 2、4、5 页有清晰文字（第 5 页就是习题一 7 题），但 `ocr.json` 对这三页存的是 `chars=0, text:''`、`finish:'stop'`；`ocr.md` 写成「本页无文本」。
2. 质量门只看 `coverage >= 0.8` 与 `finish !== 'stop'` 页：32/35 页有字 → coverage 91.4%；needsReview=[] → `ocrQualityUsable` 为 true。笔记页不显示重新识别，`source c02.json` 无 s-2.1 的 exr；`exerciseGroupsOf` 只得 7 组，笔记共用同一 source/index，所以「两边都没有」。
3. 这是“空文本 + stop”这一类响应没有进入待复核的缺口，不是 OCR 计费/写盘失败。

## 修复（H27）

- `tools/pdf_ocr_embed.py` 增加 `ink <pdf> <pages>`：40dpi 灰度页身（去上下各 12%）暗像素比例 ≥1% 记为 `ink:true`；纯白/仅页码的页判 false。用真实 c02 验证 2/4/5 三页均 true。
- `src/host/ocr-vault.js` 暴露 `pageInk(source,pages)`；`src/host/ocr.js` `auditOcrEmptyPages(vault,source,sidecar)` 只对 `chars=0` 且未 flagged 的页量墨迹，`ink:true` 的页号并入 `quality.needsReview`；不改 coverage/text/cost/schema，不重新计费 OCR。`createOcrService.start` 在写盘/内嵌前审计；`loadOcrDurable` 缓存/内嵌读回时审计并把 enriched `needsReview` 写回可重建缓存；`note-task.js readOcrCandidate` 直读缓存分支也调用，所以笔记质量门、`ocrGateReport`、translation 等同步看到；补丁后空页仍被标 → `still-incomplete` 明示。
- 真实 c02 已跑 `loadOcrDurable` + 真 PyMuPDF：cache `needsReview` 从 `[]` 变 `[2,4,5]`，coverage 留 0.9142857，missingOcrPages=[]；源 PDF/文字未改，未调用 OCR API。重启/刷新后笔记页会给出缺页说明 + 「重新识别这 3 页」或「仍然用当前 OCR 生成笔记」。习题一内容要用户点补识别成功并重建 source/index 后才回来（约 ¥0.0045，未付）。
- **H28 补漏（用户复测「没有出现」）**：`/note-html` 原来只在 `unavailable`（投影为空）或 `ocrSource`（`prepared.ok` 且 OCR 源）时取 `ocrGateReport`。c02 已有 source/笔记→`prepared.code='no-ocr'`、`prepared.ok=false`、投影非空→`unavailable=false`、`ocrSource=false`→review=[]、无 pageAction。修：`ocrBlocked`（prepared.ok!==true && code==='no-ocr'）也取 report，既有笔记本照常显示，`pageAction` 追加「重新识别这 3 页」；`allow-ocr` 仍只在空投影分支。测试 `note-html` 126/126（新增有旧 source 的被阻塞 OCR 笔记页仍含 re-ocr/pages=3）。
- **H29 数据回退（用户复测「样式搞没了」）**：被 H27 标记后，阅读器刷新 `GET /chapter-source` → `existingChapterSource` 因 OCR gate 回退到只有占位页的 `text.md`；旧 `/chapter-source` 将回退结果 `writeSource` 覆盖了 c02 原 OCR source（14:35:30，变成 provider text / 3 个伪节 / 0 theorem），22 张笔记卡地址失配→「未归类」、阅读壳封面/样式消失；`ensureChapterQuizFor` 又把 canonical index 从 7 组 54 题重算成 0 组。修：`/chapter-source` 在 `chosen.provider==='text' && quality==='low' && blockedOcrMarkdown 存在 && previousSource.provider==='ocr' && current parser` 时只返回内存中的 text fallback，不覆盖磁盘 OCR source（返回/cached 语义不变）；真实 c02 用 ocr.md 重建 source 并按原哈希回补 `def-prose-c8b0c3de8d0d` 定义行（9节/124条/54 exr，22/22 张卡地址匹配），quiz service 重建 index 7组 54题 + chapter.html。测试 `chapter-source-route` 48/48（+1 保护旧 source），`note-html` 126，全量 245/245。仍未付费补 OCR。
- **H30 二次恢复/真实路由验证**：首轮 14:53 恢复被 14:59:41 仍旧的 H27-era Host 再次覆盖（source mtime 14:59:41 仍 text/3节/0条，index 0 组；当时 DSH 尚未重启）。17:19 重启后的当前进程已加载 H29；17:21:50 再修复 source/index，并用真实 `createChapterRoutes` 调 `/chapter-source`（默认 + refresh=1）验证 source mtime/sha/updatedAt 不变、仍 ocr/9节/124条；用真实 `createNoteRoutes` 渲染 `/note-html` 得到 cover/section/定义卡/re-ocr(2,4,5)/「重新识别这 3 页」=true，「未归类」/旧「第1–12页」=false。用户只需刷新已打开页面；未付费 OCR。
- **H31 实机缓存与按钮位置**：第三张截图实机确认数据已恢复（17:21:50）。CUA：章节习题页显示 7组54题；笔记「全部」仍旧（客户端 `noteHtmlCache` 键 `book|code|view` 里缓存了旧 HTML），点「节选」换未缓存 view 后正常显示恢复的封面（8 小节/23 卡）与 §2.1 卡片。`Ctrl+R`/`F5` 未清该缓存，需重启 DSH。另：`renderMarkdownHtml` 把 pageAction 接在 fragment.body 末尾，note-reader 按 h2 切节后它落在最后 §2.8 的底部，所以在 §2.1 顶部看不到「重新识别这 3 页」。H31 修：`noteReaderOn` 时把 pageAction 放进正文前的 `.pdfdesk-reader-preamble`（CSS 只隐藏 toc/h1），按钮显示在首个节标题上方；非 reader 页面顺序不变。验证 note-html 127/127、html-render 568、真实集成 `inPreamble:true`。H31 生效需重启。
- **H32 按钮措辞**：用户指出「重新识别这 3 页」看不出在识别什么；`routes/notes.js` 的 re-ocr label 改为「OCR 不完整，重新识别未识别的 3 页（第 2、4、5 页）」；单页「OCR 不完整，重新识别未识别的第 3 页」；超过 6 页列前 6 页+等。action/pages/busy/请求体不变；真实 c02 集成新 label 通过，`note-html` 127/127。

## 防回归（已跑证据）

- `test/ocr.test.mjs` **72/72**：新增 8 条覆盖 ink→needsReview、缓存、已 flagged 不重复测量、无 bridge/失败不改 sidecar、无空页不测、`loadOcrDurable` 标记并持久化；真实 PyMuPDF smoke 在沙箱因 `spawnSync` EPERM 被 SKIP，另用真 CLI 实测 c02 `ink 2,4,5` 全 true、合成空白页 false / 20 行文字页 true。
- 相关定向 ocr-vault 33 / ocr-vault-index 11 / ocr-route 31 / ocr-prefix 38 / note-task 382 / note-html 126 / chapter-source-route 48 / ocr-translation-source 13 exit 0；全量 **245/245 exit 0（104s，H29 后）**。
- 未覆盖：未重启真实 DSH 点「重新识别这 3 页」；未真实调用 OCR（付费）；阈值对极少墨迹/整页图可能偏严；`existingChapterSource` citation 直读路径不主动量墨迹；旧 sidecar 只有经 loadOcrDurable/readOcrCandidate 的 vault 路径才懒审计，其它 raw 直读要等缓存回写。
