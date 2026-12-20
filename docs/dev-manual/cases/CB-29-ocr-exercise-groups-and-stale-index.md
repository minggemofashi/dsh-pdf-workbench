# CB-29 · OCR 缺页绕过习题页质量门；同页页眉/星号小节让习题归错组

- **状态**：已修（H37，parser v10 / 章总览 renderer 10 / 旧产物 renderer 29；H42 补 source store 持久化 `sectionId`）；真实 c06 已补 OCR 并重建源/索引/HTML（coverage 1、needsReview []、3 组 21 题）。**待用户重启 DSH 后打开章节习题手测**。
- **关联功能卡**：[章节习题](../features/exercises.md) · [翻译与 OCR](../features/translation-ocr.md) · [CB-25 OCR 空页审计](CB-25-ocr-empty-page-ink-audit.md) · [CB-07 缓存版本](CB-07-cache-versions-and-reload.md)

## 现场

用户截图《袁荣常微分方程》c06「章节习题」显示 `02 GROUPS 18 EXERCISES 01 PAGES`，只有「01 习题二 Lyapunov稳定性」「02 习题四 *6.3.3 一个例子——摆方程」；PDF 第 217 页（本章第 4 页）明明有「习题 6.1」两题，而 6.3 应是「习题三」且共 8 题。

真实数据核对：

- `.pdfdesk/cache/袁荣常微分方程/c06/ocr.json`：`quality.coverage=0.8095238`、`needsReview=[4,13,14,19,20,32,34,35]`，`pages[3]` 为 `{text:'',finish:'stop',chars:0}`；`ocr.md` 第 4 页只有「（本页无文本）」。第 4 页正是「习题 6.1」到「§6.2」开头。
- 旧 `index.json`：groups 只有 `s-6.2` 11 题与 `s-p36-1` 7 题（03 组缺 Q5），共 18 题。`source` 是更早 parser 9 写出的旧快照。
- 第 4 页补 OCR 后还发现同一页页眉 `§6.2` 出现在 `习题6.1` 前面，随后该页下方才是真正的 `§6.2`；若只修前两条，会把习题一的两题并进「习题二」，且第 2 题题干会一直吞到后面的 §6.2 正文。

## 根因（同一类 OCR 问题的四个断点）

1. **缺页**：OCR 对有内容的第 4 页返回空文本 `finish:'stop'`，质量门已标 `needsReview`；但 `/chapter-exercises` 的 `ensureChapterQuizFor` 在 `readNotePreviewSource` 拒绝 `no-ocr` 后回退到旧 stored source/index，页面照常显示旧索引，既不拦也不提示缺哪页。
2. **星号深标题**：`#### $^{*}$6.3.3 一个例子——摆方程` 的星号在行内公式里；旧解析只剥裸 `*`，于是把 6.3.3 当成新的无编号分节 `s-p36-1`（order=3）。`skeletonExerciseLabelOf` 按分节序号命名 → 「习题四」；`### 习题 6.3` 的题目被挂到这里。
3. **前导星号小题**：`EXERCISE_ITEM` 只支持 `11*`，不支持 `*5.`，所以 8 题只留下 1/2/3/4/6/7/8。
4. **同页重复页眉**：补回第 4 页后，页首 `§6.2`（页眉）先被当成正式分节，接着 `习题6.1` 两题被 `sectionForPage` 归到 6.2；页中真正的 `§6.2` 又因 `isRepeatedSection` 早退，没关掉 exerciseMode，导致第 2 题继续吸收 §6.2 正文。

## 修复（H37）

- `src/host/chapter-source.js`：`PARSER_VERSION 9→10`；行内 `$^{*}$`/裸星号深标题按编号识别并折叠回所属分节；`EXERCISE_ITEM` 支持前导星号；同页顶部与正文重复的同一行视为页眉噪声；`startExerciseBlock(state, number)` 按印刷题头号绑定命名分节；`exr` 记录新增可选 `sectionId`。
- **H42 补漏（重启后习题一又丢失）**：用户重启后截图显示「02 GROUPS 21 EXERCISES」，实际磁盘 c06 source 的 21 条 exr 全部没有 `sectionId`。根因是 `src/host/stores/source.js` 的 `sanitizeTheorem` 固定复制 8 个字段，`writeSource`/`readSource` 都会把可选 `sectionId` 清掉；当次内存 index 正确只是没经过读盘。修法：`sanitizeTheorem` 在值是非空字符串时保留 `sectionId`（trim≤200，缺省不写），旧 source 无字段仍走 page/id-suffix 回退；真实 c06 重新落盘后 `exr withSection=21`，index 3 组（2/11/8），`chapter.html` 三个标签齐全。`chapter-source` **161/161** 新增往返断言。
- `src/host/note-projection.js`：`sectionForTheorem` 优先采用 `exr.sectionId`；旧记录没有该字段时仍走原 page/id-suffix 规则，兼容旧 source。
- `src/host/routes/notes.js` + `chapter-exercise-home.js/-assets.js`：`/chapter-exercises` 在 `prepared.code==='no-ocr'` 时不再展示旧索引，改渲染同一套主题的 OCR 缺口页，列出缺页并提供 `data-cx-reocr` 按钮，真实点击发 `pdfdesk:act action:'re-ocr'`；脚本也修了 0 个星系时提前 return 导致空态按钮无响应，以及 `pdfdesk:refresh-bank` 不刷新的问题。`CHAPTER_BANK_RENDERER_VERSION 9→10`。
- `src/host/exercise-bank-assets.js` + `routes/artifacts.js`：旧题库页也处理 `pdfdesk:refresh-bank`；`HTML_RENDERER_VERSION 28→29`。
- `src/client/app/panes/reader.js`：re-ocr / allow-ocr 完成后广播既有 `CHAPTER_EXERCISES_CHANGED_EVENT`，已打开的章节习题 iframe 自动刷新；重建 `client.js`。

## 防回归与真实数据验证

- 用户明确授权补识别 8 个 flagged 页（按成功页计费）。实际 `onlyPages=[4,13,14,19,20,32,34,35]` → `state:'done', done:8, total:8, cny:0.012`；补后 `quality={text:'ocr',coverage:1,needsReview:[]}`，第 4 页 1593 字，含 `习题6.1` 两题。旧缓存/源/索引/PDF/vault-index 备份在工作区 `.dsh-scratch/c06-reocr-backup-20261220-234448`。
- 真实 c06 重建：`source parserVersion=10, provider=ocr`；`index groups=[习题一 s-6.1 2题, 习题二 s-6.2 11题, 习题三 s-6.3 8题], questions=21`；旧「习题一 解答」产物按地址合并回 2 题答案/2 条 meta；`chapter.html` renderer 10、3 个 section 文件；无 `习题四`/`s-p36-1`。`习题一` 第2题正文止于「证明: φ(t) 是周期解.」，不再吸收 §6.2 正文；§6.3 的 Q5 为「*5. 证明方程…」。
- 单测：`chapter-source` **160/160**；新 `chapter-exercise-ocr-gate` **4/4**；`note-projection` **343/343**；`exercise-page` 125；`chapter-exercise-bank` 33；`chapter-exercise-route` 43；`exercise-quiz` 101；`artifact-html` 128；`client-build` 16；`ocr` 72；`arch-snapshot`/`check-routes`/syntax 全 0。
- 真浏览器（无头 Edge，真实 c06 索引）：`.dsh-scratch/c06-exercise-check.mjs` **14/14 PASS**，覆盖 1280/1600/1920 × 明/暗的已恢复页与 OCR 提示页；检查 3 个星系/21 题、无横溢、深色正确、提示按钮真实指针命中；同源宿主 iframe 真鼠标点击提示按钮确实发出带 8 页的 `re-ocr` act 并禁用按钮。截图 `.dsh-scratch/c06-exercise-shots/`。

## 未覆盖/风险

- 当前 DSH 进程仍加载旧 Host 与旧 client；必须重启 DSH 才会看到新解析/提示脚本。真实 DSH 窗口内还需用户手点并确认。
- `exr.sectionId` 是可选新增字段（向后兼容）；旧 source 没这个字段时仍用 page/suffix 回退。schema 变化已随用户确认的修复方案落盘，索引/缓存由 parser 10/renderer 10/29 自动失效重算。
- c06 完整 OCR 后 `quality.warnings` 有 `statement-truncated`：来自非习题「例 6.13」正文超过 4000 字（不是 21 道习题；最长习题 506 字）。未改该上限，避免越界扩大本轮；笔记卡若涉及例 6.13 需另开单元。
- 若重新 OCR 仍有缺页，新提示页会继续显示缺页并保留 `re-ocr` 入口（按钮 busy 时禁用）；未做真实 DSH 桌面点击自动化（仅独立 Edge + 同源 iframe 宿主验证）。
