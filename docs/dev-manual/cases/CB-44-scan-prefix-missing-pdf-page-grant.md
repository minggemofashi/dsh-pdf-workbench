# CB-44 · 扫描章建前缀报“基础会话没有读取章节文件”（H66）

- **状态**：根因已定位并修代码；定向回归通过，**需重启 DSH 后让 c06 重试验收**。未改 OCR/PDF，未发起真实模型调用。
- **关联**：[聊天会话与共享前缀](../features/chat-sessions.md) · [笔记任务工具首步 CB-27](CB-27-note-task-tools-hidden-and-stray-cua.md) · [OCR 与翻译](../features/translation-ocr.md)

## 现场

- 用户截图：`概率论习题集` 第六章「收敛性质」已能打开 PDF，聊天页点「建立前缀与 OCR」后红字 `建立前缀失败：基础会话没有读取章节文件`。
- 只读诊断：
  - 该章 `ocr.json`/`ocr.md` 已在 20:01:06 生成；sidecar `quality = {text:"ocr", coverage:0.75, needsReview:[2]}`，未通过 `ocrQualityUsable`（覆盖率 <80% 且第 2 页需复核），因此 `scanOcrText` 返回空，前端按既有流程走 **`pdf_page` 看页图**回退，不是 OCR 失败后多收费的路径。
  - 20:01:06、20:01:37 两个隐藏基础会话日志都只有一次完成回合：assistant 没有真实 `tool/call`，而是把 `pdf_page` 当作纯文本输出（“工具不可用”/DSML 文本），`turn/end` completed、没有 `tool/result`；`ensureBaseSession` 因此判 `!opened`，报“基础会话没有读取章节文件”。
  - `pending` 临时绑定在 `base-session.js` 中是在 `agents.create` 之后才写入；隐藏 Agent 创建时 `agent/created` 的权限扫描看到“无章节”，`pdf_page.applies` 为 false，并把该否定结果缓存 60s。写入 pending 后没有再 `forgetChapter` + `toolVisibility` 刷新，模型拿到的工具目录没有 `pdf_page`。`restrictBaseTools(['pdf_page'])` 只是白名单，不等于授予 scoped registry 里的工具。
- 对比：同一批 c07 的 OCR `coverage` 达标、无 needsReview，走无工具 OCR 文字路径，成功复用；c06 是唯一触发 `pdf_page` 回退且因授权缺失卡死的章（另有 c06 第二次重试同样失败）。

## 根因

`base-session.js::ensureBaseSession` 的扫描页图回退与 note-task 的“临时 pending 绑定后首步工具不可见”（CB-27/H34）是同一类竞态，但本路径漏了修复：

1. 先 `agents.create` → `agent/created` 规定时工具可见性扫描时，`pending` 还没有该 base 的章节记录；
2. `chapterCached` 把「无章节」负结果缓存 60 秒；
3. 之后才 `pending.put`，既没有清缓存，也没有 `toolVisibilityChanged` 刷新；
4. 隐藏 base 的 `restrictBaseTools(['pdf_page'])` 只保留白名单，不会把未授权的 `pdf_page` 从 scoped registry 发出来；
5. 模型没有 `pdf_page` 可用，只能把工具调用当文本输出，回合无 `tool/result` → “基础会话没有读取章节文件”。

与 `ocrQualityUsable` 没直接关系；OCR 质量差**本来就是**要安全回退到 `pdf_page`，坏的是回退后的工具授权。

## 修复与防回归

- `src/host/base-session.js::ensureBaseSession`：新增可选的 `forgetChapter(sessionId)`、`toolVisibilityChanged(sessionId)` 注入；在扫描回退的 `pending.put` **之后、`agent.followup` 之前**先调用 `forgetChapter(id)` 清掉负缓存，再 `await toolVisibilityChanged(id)` 发布新的 per-Agent 工具授权。OCR 文字路径无需、也不写 pending/刷新。错误兜底、pending 清理、base turn 校验/归档逻辑不动。
- `src/host/routes/chapter.js` `POST /pdfdesk/base-session`：把既有 `services.forgetChapter`（index 中 `chapters.forgetChapter`）和 `services.toolVisibilityChanged`（index 中 `refreshToolVisibility`）传给 `ensureBaseSession`。没有新服务/路由/存储键/事件。
- 测试 `test/ocr-prefix.test.mjs`：服务 fixture 增加两个回调与生命周期记录，`needsReview without allow → image path` 断言顺序严格为 `put → forget → refresh → followup`、调用 id 为该隐藏 base 的 id；现有 OCR 文字/超限/allow 路径不回归。**39/39** exit0。`test/base-session` 不存在，本次用 `ocr-prefix` 覆盖真实 route+ensureBaseSession 逻辑；另跑相关前缀/可见性测试待收尾记录。
- 未在真实 UI 点重试、未调用真实模型（费用规则）；未修改 OCR sidecar/PDF，未重新 OCR。

## 风险/未覆盖

- 真实效果需重启 DSH 加载新 Host 代码后，在 c06 聊天页点「重试」：应重新建隐藏 base，授予 `pdf_page`，走页图读完 4 页并写 `sessions.json`、`scanText`，然后解除前缀门禁。若仍无 `pdf_page`，需继续查 DSH scoped registry/agent preset 环境；本修复按现有 note-task 已验证的 `forgetChapter → toolVisibilityChanged` 模式。
- c06 OCR 已有但质量 75% + 第2页 needsReview，仍会合法地被 gate 拒绝；不是 OCR 丢失。要使用 OCR 文字前缀需用户显式允许低质量 OCR（现有 allow 机制），或等修复后页图回退；不要把低质量 OCR 硬塞进前缀。
- 本轮只改基础会话的扫描回退授权。其它不经过 chapter-prefix 的页码/扫描入口若有同类临时绑定需另查。
