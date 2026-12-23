# CB-51 · 旧答疑会话加入新疑问时，附件只带页号和 P4 地址，模型看不到框住的原文（H84）

- **状态**：已修（H84），`client.js` 已重建；**待用户重启 DSH 后手测**。未调用真实模型/OCR、未做真实浏览器点击；已用真实会话和真实 c04 疑问数据做只读复现。H85 发现分支还缺 `read_image` 工具，见 [CB-52](CB-52-question-crop-missing-read-image-tool.md)。
- **关联**：[标注与白纸](../features/annotations-blanks.md) · [聊天与会话](../features/chat-sessions.md) · [CB-11 疑问文档隔离](CB-11-annotations-blanks-isolation.md)

## 现场

- 2026-12-23 08:34，用户在已有答疑会话 `[代数学基础 c04] 答疑 (续 6)`（`session-b317b634-2261-4345-8748-9491941c4ad0`）里加入「疑问 2」，问它“这是什么意思？举个例子”。
- 该轮用户消息的隐藏附件块只有：

  `[{"kind":"question","id":"q-mxzehldz-gimpqq","label":"疑问 2","payload":{"page":7,"address":"thm-lem-4.2.1"}}]`

  并提示模型“要看框里的内容，自己调 `pdf_page` 取那一页”。
- 模型按提示调用 `pdf_page(7)`，返回的是 PDF 原始整页图，没有阅读器的疑问框；模型无法知道框住的是哪一段。下一轮用户纠正是「疑问 2」后，模型只能列出 4 个候选位置请用户选。
- 该会话创建时（08:33 之前）的系统 seed 里已经有「疑问 1」的裁图路径（`q-mxper4hz-m4nwzu.webp`），所以旧疑问能看到；「疑问 2」的 `createdAt` 是 08:34:38（创建于会话 seed 之后），裁图 `q-mxzehldz-gimpqq.webp` 在 08:34:46 由“加入聊天”生成，但只留在附件 `preview` 里。
- 本地复现（无模型调用）：`node --input-type=module` 调 `questionAttachmentOf` + `attachmentContextText`，确认传入裁图路径时输出仍只有 `{"page":7,"address":"thm-lem-4.2.1"}`，且提示只让调 `pdf_page`。

## 根因

- `src/client/features/chat/attachment-model.js` 的 `attachmentContextText` 只把 `kind/id/label/payload` 序列化给模型；`preview` 被当作纯人读字段丢弃。
- 疑问的裁图路径恰好只存在 `preview`：`questionAttachmentOf` 把 `questionCropPath` 的返回值放进去；`payload` 按早先契约只有 `page` 和 `address`。
- 会话 seed 只在创建时生成一次，之后新建的疑问不会补进去；而“加入聊天”是**附件**路径，不是 seed。结果：新疑问进入旧会话时，模型与“框住的内容”之间没有任何通路。
- `pdf_page` 渲染的是原始 PDF 页，不叠加阅读器的疑问矩形；仅靠页号和 P4 地址无法确定框选范围。P4 地址是整条定理/引理的地址，不等于用户框住的几行。
- 设计不变量错了：**“附件只给地址，模型自己看 PDF 页”对疑问不成立；疑问的内容是阅读器画在页面上的矩形，模型看不到这个矩形。** H85 补充：给路径还不够，分支工具表必须有 `read_image`；否则模型仍只能读二进制。

## 修复（H84）

- `attachmentContextText` 在序列化时，只对 `kind === 'question'` 且 `preview` 非空、payload 里还没有 `image` 的条目，把 `preview` 提升为 `payload.image`；chip 本身、草稿存储、`questionAttachmentOf` 的 payload 形状均不变。旧草稿里已带 `preview` 的疑问 chip 也能补上图片。
- 附件块说明改为：`payload.image` 是 Host 从 PDF 截下的框选区域图片（绝对路径），**回答前先用 `read_image`**；`pdf_page` 的整页图不会画出疑问框；`payload.page`/`payload.address` 仍是物理页和 P4 地址。
- 没有 `image` 的疑问仍退回 `pdf_page`，但明确要求：若看不出框住哪一处，列具体选项请用户确认，不要猜。
- 未改：`/pdfdesk/question-crop(s)` 路由、疑问存储 schema、`~/.dsh` 与 `.pdfdesk/` 数据、locale 键、工具登记、模块边界；quote/artifact 的附件序列化不变；不新增模型调用。

## 防回归与验证

- `node test/attachments.test.mjs` → exit 0，**84**：新增“hidden block promotes the crop path to payload.image”“model is told to read the crop image, not just the page”“a question without a crop still falls back to its page”；旧断言“stored chip keeps its crop path in preview, outside the payload”保留。
- `node test/chat-pane.test.mjs` → exit 0，**432**；`node test/chat-question-inject.test.mjs` → exit 0，**38**；`node test/chat-draft.test.mjs` → exit 0，**36**；`node test/pdf-text-select.test.mjs` → exit 0，**18/18**。
- `node test/client-build.test.mjs` → exit 0，**16**；`node test/client-modules.test.mjs` → exit 0，**9**；`node test/hook-bindings.test.mjs` → exit 0，**33**；`node --check client.js` / `index.js` / `src/client/features/chat/attachment-model.js` / `test/attachments.test.mjs` → exit 0。
- `npm.cmd run build:client` → exit 0（`client.js` 3210.6 KB）；`npm.cmd run build:host-ui` → exit 0（151713/18804 bytes）。
- 真实数据只读复核：c04 疑问表有「疑问 1」（p2）和「疑问 2」（p7，`rect` 落在引理 4.2.1 所在段），两张裁图均在；真实会话第 10 轮附件块与上述复现一致。
- **未覆盖**：未重启用户真实 DSH、未调用真实模型（避免产生付费请求）、未做真实浏览器点击；未验证模型在真机上是否一定先 `read_image`。需要用户重启 DSH 后手测：打开 c04 答疑，重新加入「疑问 2」并发送，模型应先用 `read_image` 看裁图，能说出框住的是引理 4.2.1 上方“更一般地，设 E 是域 F 的扩张……”那段，而不是只答引理公式。

## 风险/边界

- 旧会话里**已经发出去**的消息不会回填图片；用户需要重新“加入聊天”再发一次，或新开答疑会话。seed 仍然只在创建时生成。
- 裁图是派生缓存；若 PDF 变更或裁图文件被清理，`read_image` 可能失败。正常“加入聊天”会先调 `/pdfdesk/question-crop` 重新渲染；旧草稿里的路径若已失效，模型只能退回 `pdf_page` 并按提示请用户确认。
- 裁图路径会进入模型上下文（此前 seed 已经会列出同样的路径），不新增数据面；图片内容仍不写入疑问表或草稿，模型通过 `read_image` 读取。
