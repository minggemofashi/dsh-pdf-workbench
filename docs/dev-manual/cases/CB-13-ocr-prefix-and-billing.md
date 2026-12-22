# CB-13 · OCR、共享前缀与重复计费

- **状态**：v1.8.0 起 OCR；v2.1.1 大改；H83 AI 批量准备已真实验证；关联 [翻译与 OCR](../features/translation-ocr.md) · [笔记](../features/notes.md) · [聊天](../features/chat-sessions.md)

## 现场

- OCR 部分页/状态错误被标 done 或按钮还在“识别中”；质量门没通过却可以生成笔记。
- 清晰件被重复 OCR、部分页已识别仍整章上传、失败/重启后又全章重传；清缓存、改名或重新导入同一 PDF 后再次被收费。
- OCR 追加进 PDF 后，原先建好的章节前缀/摘要与当前 PDF 字节不一致，可能错配或作废；前缀追加后旧扫描缓存复用问题。
- 用户看见“完成”但可用工具读不到文字；或向不支持图片的模型发送页图/没有质量门。

## 根因/修复

1. **OCR 持久化在可清缓存**：识别结果只在按 size+mtime 失效、备份也不包的缓存 sidecar（T-20261218-13/14 相关）；v2.1.1 成功识别后把结果封装为源 PDF 内嵌 `pdfdesk-ocr.json`，含原字节前缀长度/哈希锚；`loadOcrDurable` 先读 durable 再校验；缓存→验证内嵌→旧缓存免费迁入；只有成功替换 PDF 后才按新 stat 写 sidecar；写 PDF 失败保留结果并报 `embed-failed`，下次命中缓存不再计费。`test/ocr-vault.test.mjs`（格式/锚拒绝/删缓存读回/篡改拒绝/首跑一次/写失败不二次扣费）、`ocr-vault-index`。
2. **部分命中仍整章上传**（T-20261218-20 / `231adfb`）：旧 `matchedOcrSidecar` 只有全/不在、部分命中返 null，且合并带临时 `layer`；修：匹配返回局部结果+`needsReview` 缺失页，`missingOcrPages` 只补缺失分批，`mergeOcrPages` 重算覆盖率/复核页并清 `embedded/layer`，不完整缓存不得报 done；失败重启只补缺页。`ocr-route`、`ocr`。
3. **状态吞错/卡死**（T-20261214-125 等）：`status` 不能只看 sidecar 存在就当完成；失败/取消/缺页是不同态；重识别后仍截断的页自动改发该页图片，始终过不了由用户显式 `accept` 才可生成。质量门 `coverage≥0.8` 且 `needsReview` 空（以当前常量为准）；手册/测试里标出这是质量阈值不是事实正确保证。
   - **H27 补漏**：识别器对真实有内容的页返回空文本 + `finish:'stop'` 时，旧 needsReview 不进（coverage 91% 仍过门），静默丢整节（c02 习题一）。`auditOcrEmptyPages` 用 `pdf_ocr_embed.py ink`（页身暗像素 ≥1%）把这类页并入 needsReview；`createOcrService.start` / `loadOcrDurable` / `readOcrCandidate` 都审，缓存写回 enriched flags；不改 coverage/text/cost/schema，不重新 OCR 收费；工具失败无 bridge 退回旧行为。真实 c02 已标 [2,4,5]，笔记页可显示「重新识别这 3 页」。见 [CB-25](CB-25-ocr-empty-page-ink-audit.md)。
4. **页身份/共享**：整本/分章按 `拆分清单.json` 双向同步；外部拆分/丢清单用页面内容指纹（72dpi 灰度渲染哈希）认同一页；局部命中只识别缺页；跨书库不自动匹配；JPEG 重压/水印/重排会漏配。不改/重写用户源 PDF 之外的文件，不静默覆盖已有内嵌包。
5. **前缀追加**：OCR 追加到 PDF 后旧前缀不等于新字节；需校验字节锚/大小后再续用，否则重建并明示。`prefix-append-renewal.test.mjs`（251 checks）覆盖过期/锚不符不续用。不要拿旧前缀配新 PDF 造成模型答错。
6. **费用/范围**：OCR 按章、默认不自动，首次需用户确认并说明页数/费用；上限 260 页/整章、整本 100 页、单批 10 页、请求超时 200 秒（以当前常量/界面为准）；原生文字层可用时跳过；只有用户点击或用户明确确认整份 AI 批量计划后才调用模型/扣费（H83 真实 AI 验证按此执行：未确认不触发付费）；结果通过 `pdf_text`/`pdf_find`/选字回退/笔记生成共用同一份文本，客户端不自己猜扫描/质量。
7. **AI 批量准备（H83，真实 AI 验证已完成）**：`pdfdesk_exercise_batch` 的 `plan` 只读列出缺 OCR 页/费用/前缀状态；`prepare` 只有在用户明确确认整份计划后调用（`confirm` 只是调用标记，不是安全边界），复用现有 `ocr` 服务/质量门/`ensureBaseSession`，只补缺失页、等待运行中的 OCR 不重复启动，已备 OCR/前缀/原生文本跳过；OCR/质量门/凭据/前缀失败立即停止，不重试、不追加付费，也不继续后续章节；不创建题解会话、不写答案。概率论 c01/c02 目标为整章缺 OCR 6/8 页、预计 14 页/0.021 元、2 个共享前缀；fake 测试 74 项通过；2026-12-23 DSH 完整重启后真实 AI 验证：plan c01/c02 7 组 preparable/14 页/0.021 元/2 前缀；用户确认后 prepare 成功（c01 6/6 页/0.009 元、c02 8/8 页/0.012 元，2 前缀 created/canonical present/7 runnable）；run 7 个独立会话/37 题 done，最终 check 25 组/101 题 25/25 ok，既有 24+40 题答案无覆盖错误，未选中本组题保持未答（仅题组元数据补齐，既有行为），无失败/取消/重试。基础前缀共 14108 tokens（cacheRead 512）；解题会话 token 未返回，不编造；数学正确性未独立复算。

## 防回归 / 测试

`ocr.test.mjs`（73，含 H27 空文本页墨迹审计）、`ocr-route.test.mjs`、`ocr-vault.test.mjs`、`ocr-vault-index.test.mjs`、`ocr-prefix.test.mjs`、`ocr-translation-source.test.mjs`、`prefix-append-renewal.test.mjs`、`exercise-batch.test.mjs`（74，含 fake OCR prepare）、`chapter-prefix.test.mjs`、`prefix-confirm.test.mjs`、`note-task`/笔记准备相关。测试用 fake transport/临时库；真实付费 OCR、真实加密/签名 PDF、真实替换内嵌后的读回仍需手测并标费用。**未覆盖**：非追加重存/外部编辑会失锚安全拒绝、PDF 不断追加无 GC、加密/只读拒绝、旧缓存迁移失败处理；`routes/ocr.js` 文件头旧注释“不写 PDF”已过时；H27 的 ink 阈值是启发式，整页图可能被要求复核。H83 真实 OCR/prepare/run/check 已通过（14 页/0.021 元，2 前缀，7 会话/37 题，最终 25 组/101 题 check ok）；剩余边界是数学正确性未独立复算、浏览器同章并发/长超时取消未真机、`confirm` 非安全边界。

## 规则

- 所有 OCR 结果先校验/持久化，失败可重试但不二次计费；缓存清理、备份、导入/改名、拆章必须列 OCR/前缀数据（见 CB-15/16）。
- 不要把“模型名/默认工具”缺失当 OCR 失败；工具授权与 OCR 是两回事。
- 改 OCR 相关代码先问：这笔付费是谁触发、会不会再次触发、旧数据还读得回吗？
