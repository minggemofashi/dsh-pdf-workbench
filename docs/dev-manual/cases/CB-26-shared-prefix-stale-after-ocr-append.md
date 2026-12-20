# CB-26 · 重新 OCR 补页后共享前缀被误判过期（need-prefix）

- **状态**：已修（H33）；c02 的 `sessions.json` 身份已修复并通过真实 `ensureBaseSession` 复用验证；待用户重试「生成本节」（会调用模型）。
- **关联**：[翻译与 OCR](../features/translation-ocr.md) · [笔记](../features/notes.md) · [CB-25](CB-25-ocr-empty-page-ink-audit.md) · [CB-13](CB-13-ocr-prefix-and-billing.md)

## 现场

- 用户点击「OCR 不完整，重新识别未识别的 3 页（第 2、4、5 页）」后补识别成功：`coverage=1`、`needsReview=[]`、35/35 页有文本、成本 3 页 ¥0.0045；source 为 `ocr/9节/134条/61 exr`，canonical 索引 **8 组 61 题**（「习题一」7 题回来了）。
- 随后点「生成本节」，toast：「生成失败 本章还没有共享前缀。先打开一次本章完成通读，再生成笔记」（need-prefix）。用户问「共享前缀会因此消失对吗？」

## 根因

- 共享前缀没有消失：base session `session-6b66148f-709f-4fb0-8f10-0f137dab4b7a` 的文件仍在 DSH 的 pdfdesk sessions 目录；`sessions.json` 的 `base.atSeq=16`、`branches.guide=session-ce831c…`、`scanText`、`scan=true` 都在，未重建新 base。
- `sessions.json.pdf={size:3670733,mtimeMs:1797759661224}`，实际 c02 PDF `{size:3670733,mtimeMs:1797759661356}`：size 相同，mtime 差 132ms。重 OCR 时 `embedOcrCopy→renewChapterSessionsAfterAppend` 记录的是 append 后 stat（.224），但文件最终 mtime（.355）略晚；`chapterSessionsStale` 原本只接受（a）stat 完全相等，或（b）verified OCR anchor 且 manifest size === anchor.bytes。真实 manifest 已是 append 后的 size 3670733，而 anchor 是原前缀 3618464（sha256 `a9718a…` 实测匹配当前 PDF 前 3618464 字节），所以被误判 stale，note-task 返回 need-prefix。
- 不是我们恢复 source 时动过会话文件，也不是用户没进行「通读」。

## 修复（H33）

- `src/host/chapter-sessions.js` `chapterSessionsStale`：verified anchor 验证原前缀后，接受 `known.size===anchor.bytes`（旧 manifest）**或** `known.size===pdf.size`（append 后 manifest，mtime 漂移）；仍要求有效 anchor、`pdf.size > anchor.bytes`、size 匹配、manifest/base 完好。shared by note-task、chapter-prefix 状态、ensureBaseSession。
- 真实 c02：备份后只将 `sessions.json.pdf.mtimeMs` 修为实际 1797759661356；保留 base/branches/scan/scanText。`chapterSessionsStale(current)` 从 true 变 false；`ensureBaseSession({agents:null,scan:true,ocrAppendAnchor:<verified>,...})` 实测返回 `{created:false,sessionId:'session-6b66148f…',mapLength:762}`，旧前缀复用、无模型调用。
- 注意：旧 `scanText` 仍写「2、4、5页无文本…缺项未核实」，那是旧通读地图；若要更新地图，需要重新通读（另一次模型调用，本轮未做）。

## 防回归 / 测试

- `test/prefix-append-renewal.test.mjs` **27/27**：新增 drifted post-append manifest + verified anchor + 当前 size 相等 → fresh；同一 manifest 无 anchor → stale。`node --check src/host/chapter-sessions.js` 0；全量见 `docs/changes/next.md` H33。
- 未覆盖：未重启后点「生成本节」真实调用模型；已验证前缀判定/复用；接受范围依赖 verified OCR anchor，无法识别 anchor 之后被替换成同样大小的外部改动（既有锚模型也有此局限）。
