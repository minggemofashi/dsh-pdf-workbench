# CB-52 · 疑问裁图路径已进 prompt，但章节分支没有 read_image 工具（H85）

- **状态**：已修（H85），Host 改动需重启 DSH；**旧分支要「另起」或新建分支才会拿到新工具**。未调用真实模型、未真机重跑。
- **关联**：[CB-51 疑问附件裁图](CB-51-question-attachment-crop-image.md) · [聊天与会话](../features/chat-sessions.md) · [标注与白纸](../features/annotations-blanks.md)

## 现场

- 2026-12-23 10:49，用户在 `[卓里奇数分二 c18] 答疑（续 2）`（`session-7ffc47f0-0df9-42f8-8534-e7af5c19281c`）里问「你看不到疑问 3 吗？」。
- H84 已把疑问裁图路径写进输入框附件块（该轮附件含 `D:\长期文件\数学文件拆分稿\.pdfdesk\questions\卓里奇数分二\c18\crops\q-mxzj92in-k7m8kr.webp`），也要求模型先 `read_image`。
- 但该会话的模型工具表里只有 `read`，没有 `read_image`。模型对 `.webp` 调 `read`，得到二进制文件，随后说明「没有工具能把这张图渲染成图像」，退回 `pdf_page` 看整页并只能猜框住的是哪一处。
- 真实证据：该会话 `request/header` 的工具列表含 `read`、`pdf_page`、`pdf_text`、`figure_render` 等，但没有 `read_image`；模型 `tool-call` 调的是 `read` 而不是 `read_image`。

## 根因

- H84 修了「裁图路径没进 prompt」，但章节分支的工具白名单 `BRANCH_TOOL_ALLOW` 仍没有 `read_image`；`restrictAgentTools` 会把不在 allow 里的全局工具从该分支裁掉。
- 所以模型拿得到图片路径，却没有能读图片的工具；提示词让它「先 read_image」与实际工具表不一致。
- 这不是附件模型的问题，也不是裁图文件缺失：`read_image` 是 DSH 的全局工具（`dsh-tool-fs`），只受分支 allow 列表控制。

## 修复（H85）

- `src/host/base-session.js` 的 `BRANCH_TOOL_ALLOW` 加入 `'read_image'`；新分支会话会同时看到 `read` 与 `read_image`。
- `src/client/features/chat/attachment-model.js` 的疑问附件说明补一句降级：若本会话没有 `read_image`，先用 `pdf_page` 取整页，并明确告诉用户看不到框选区域、请用户确认框住哪一处，不要猜。
- 未改：裁图路由、疑问存储、图片路径格式、工具名、模型选择。旧分支的 allow 列表在创建时固定，不会自动补工具；需要「另起」一个新分支（或等会话重新创建）才能生效。

## 防回归与验证

- `node test/branch-brief.test.mjs` → exit 0，**94**：`BRANCH_TOOL_ALLOW` 含 `read_image` 的断言。
- `node test/attachments.test.mjs` → exit 0，**84**：附件说明含 `read_image` 与无工具时的降级提示。
- `node test/client-modules.test.mjs`、`node test/hook-bindings.test.mjs`、`node test/client-build.test.mjs` 通过；`client.js` 已重建。
- **未覆盖**：未调用真实模型验证新分支里模型是否改用 `read_image`；旧分支不会自动获得工具，需用户重启 DSH 后点「另起」再问一次疑问 3。

## 风险/边界

- 旧分支会话的 allow 列表是创建时固定的；继续在旧会话里问，仍可能看不到 `read_image`。这是 DSH 会话级工具限制的现有行为，不能靠客户端热更新。
- 若部署没有挂载附件存储，`read_image` 本身不会注册；此时模型按新说明退回 `pdf_page` 并请用户确认，不会假装修好。
