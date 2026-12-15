# 待发布批次（自 v2.0.1 起）

> 本文件记录 v2.0.1 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.0.1.md（2026-12-15）。

## T-20261215-14 · 习题页没包定界符的独立公式行自动按行间公式渲染

- 入口：HTML 文档/片段渲染（`src/host/html-render.js` 的 `wrapBareMathLines`、`prepareDocumentSource`）；缓存重渲染版本（`src/host/routes/artifacts.js` 的 `HTML_RENDERER_VERSION`）；习题生成提示词（`src/client/shared/locale.js` 的 `exerciseContract`）。
- 原因：用户截图里的「习题二 解答」源 Markdown 有 12 行独立的裸 TeX（如 `1 + \frac{\cos x}{1!} + … = …`）没有 `$…$`/`$$…$$`。既有归一化只转换 `\(...\)`/`\[...\]`，不会给完全无定界符的行补符号，于是 KaTeX 规则看不见它们。用同一段输入可稳定复现。新增保守兜底：只包不含 `$`、不含中文/全角文字、不含反引号、带 TeX 命令和数学运算符、且命令外没有三个以上连续英文字母的独立行；代码块、已有公式不动。习题提示词同时明确从 OCR/原题抄来的裸 `\frac`、`\sum` 必须补定界符。缓存版本 15→16，旧 HTML 下次打开自动重渲染，不改用户 Markdown。
- 契约：无。只升级内部 HTML 缓存版本，不改路由、事件、存储结构或 Markdown schema。
- 验证：`node test/html-render.test.mjs` → 退出码 0，503 项；`node test/artifact-html.test.mjs` → 退出码 0，118 项；`node test/note-html.test.mjs` → 退出码 0，121/121；`node test/article-exercise-default.test.mjs` → 退出码 0，57 项；`node test/chat-card.test.mjs` → 退出码 0，319 项；真实「习题二 解答.md」经 `renderMarkdownFragment` 渲染后无 `\frac` 原文残留、36 个行间公式块。`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs`、`node test/client-build.test.mjs`、其余架构测试均退出码 0；`node scripts/build-client.mjs --out client.js` 已重建并通过 `client-build.test.mjs`。
- 风险：兜底只覆盖独立成行的公式；夹在中文句子里的无定界符公式仍靠提示词约束，需后续观察。旧页需 DSH 重新加载插件后首次打开触发版本升级重渲染。
- 用户可见：习题页里的裸 LaTeX 公式行不再原样露出，已有习题也会自动重渲染成正常公式。

## T-20261215-15 · 笔记后台生成显式用模型低推理档，不再把十分钟花在隐藏思考上

- 入口：`/pdfdesk/note-task` 的 generate 路径（`src/host/note-task.js` 的 `withNoteTaskReasoning`、`beginNoteTask`；`index.js` 的 `sessionServices().llm`）。
- 原因：用户实测 665 秒生成 26 张卡。任务日志与慢会话日志显示只有一次模型调用：18:40:27→18:51:32；推理阶段到 18:50:52 才结束（约 621 秒），最后正文只花约 40 秒；输出 31,465 tokens，其中推理文本 84,136 字符、最终 JSONL 仅 7,395 字符。笔记任务创建会话时只带 provider/model，没有显式 `reasoningEffort`，走了高档推理。现仅对隐藏的 generate 分支：向模型服务读取它声明的 effort 列表，支持 `low` 才附加 `reasoningEffort: 'low'`，不支持或查不到元数据就回退原选择；全局默认（用户设为 max）与普通会话不变。
- 契约：无。`sessionServices` 增加只读 `llm` 句柄供后台任务查模型元数据；任务日志仍只记录 provider/model。
- 验证：`node test/note-task.test.mjs` → 退出码 0，313/313（含“支持 low 时传入”“不支持 low 时保持默认”两条新增回归）；`node test/model-choice.test.mjs` → 退出码 0，27 项；`node test/note-absorb.test.mjs` → 56/56；`node test/answer-card.test.mjs` → 97/97；`node --check index.js` 与受影响 host 模块退出码 0；`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs` 及其余架构测试退出码 0。未做真机计时，实际耗时需下一次生成验证。
- 风险：低推理档可能让卡片漏写或格式出错；一旦出现就改回 high 再测。若不支持 low 的 provider 会回退默认，不会报错。当前沙箱下 `node scripts/build-host-ui.mjs` 的 esbuild JS API 报 `spawn EPERM`；已直接执行同一 esbuild 二进制成功，`vendor/host-ui.cjs`、`vendor/host-ui.css` 无 diff；本单元不改 host-ui 源。
- 用户可见：生成笔记不再因后台任务默认最高推理档而白等数分钟；普通阅读、答疑和全局模型档位不受影响。
