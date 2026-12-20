# 功能实现路径（现有能力 · 正确效果 · 怎么复用）

> 开工先读这一页；要代码级细节点每行最右的“实现细节”。
> 先确认“这事已经有什么、该改哪条链、用户应看到什么效果”，再动手，避免重搭和返工。

## 改之前先花 5 分钟

1. 在下面功能地图里找到你改的是哪一行；打开它的功能卡。
2. 如果是改旧功能/迁移入口：先填 [功能对齐清单](workflows/feature-parity-checklist.md)，把旧动作、状态、写回、主题、打印/导出、退出恢复逐项列出来。
3. 找**现有可复用实现**：先复用已有渲染器、路由、任务服务、桥消息；不要新建平行数据流或第三套 UI。
4. 动手后按“验证三件套”：相关单测 + 真实浏览器/iframe 点击 + 重启 DSH 手测（或明确标未覆盖）。

## 当前功能地图

| 功能 | 用户入口 / 应达到的效果 | 主实现路径（简版） | 实现细节 |
| --- | --- | --- | --- |
| 书库、书架、设置、主题、导入导出 | 侧栏书库/书架、章节页；跟宿主明暗主题 | DSH 插件客户端 `src/client/**`；设置/主题 token 在 `app/theme.js`、`features/settings/**`；宿主由 `client.js` 重建 | [阅读器与工作台](features/reading-workspace.md) |
| PDF 阅读、标注、翻译、白纸 | 主栏/分栏 PDF；单页/连续、缩放、翻页；工具、框选翻译、白纸画布 | `features/reader/reader.js` 的 `ReaderView`；`features/reader/*`、`translation/*`、`blanks/*`、ink 等；数据/host 侧见 `docs/features.md` | [阅读器与工作台](features/reading-workspace.md) |
| 笔记 / 笔记准备 / 答疑收入笔记 / 聊天 | 章节页只“打开/生成笔记”，不自动重建；准备页建前缀/OCR；聊天答疑不跑偏；生成过程可恢复 | `features/notes/**`、`features/chat/pane.js`；Host `note-task.js`、`routes/notes.js`；`note-html` 自包含页；数据在 notebook store | [笔记与聊天](features/notes-chat.md) |
| 章节习题：总览 + 按节星图/单题页 | 章总览只导航；点星系进入按节题库（`习题一/二/三…`）；单题页有显示解答、问 AI、同逻辑/按逻辑/自动、打印/导出；明暗都正常 | 两条来源：①旧产物 `产物/…解答.md`+sidecars → `/pdfdesk/artifact-html`；②canonical `.pdfdesk/exercises/…/index.json` → `chapter-exercise-home.js` → 复用 `exercise-bank.js` + `exercise-bank-assets.js`；路由在 `routes/notes.js` / `routes/artifacts.js` | [章节习题](features/exercises.md) |
| 生成解答（canonical / legacy） | 未解可生成；已解可重新生成；答案写回同一题页；旧解答不丢 | canonical 直写 `/chapter-exercises/answers`；legacy 走 `ExercisePicker` → 习题会话 → 写回；`features/chat/pane.js`、`notes.js`、`exercise-quiz.js` | [章节习题](features/exercises.md) |
| 同逻辑 / 按逻辑 / 自动拆解 + 查看过程 + 重新生成 | 点后才请求；过程窗显示思考/回复；关闭/切 tab/离页任务继续；运行中可重开；完成后能重新生成并替换 | 题库脚本发 `scaffold-<mode>`（canonical 带 `section`，重生成带 `regenerate:true`）→ `address-bridge` → `reader.startScaffoldTask` → `/pdfdesk/exercise-scaffold-task` 隐藏会话 → `writeScaffoldTaskResult` 写 canonical index（±legacy `.scaffold.json`）→ 重载当前 iframe | [拆解任务](features/scaffold-task.md) |
| 思维导图（新版：聚焦图谱/轨道图） | 笔记/旧浮层进入章总览；搜索、图层、切样式、编辑、问 AI、导出；**专注**变无顶栏沉浸视图可退出；**放大阅读**真正全屏；外层不叠 PDF 工具条 | provider `/math-figure/map?book&code&theme&style` → `AddonTabStage`（`split.js`）→ `packages/math-figure/src/mindmap/{service,html,html-client,html-studio-client}.js` + CSS；主题/样式经 `theme`/`style` 消息；专注/放大走 `toggleFocus` / `requestFullscreen` | [思维导图](features/mindmap.md) |
| 笔记/思维导图旧“数学插图”浮层 | 旧逻辑图/交换图仍在；旧浮层“打开本章导图”只打开新版 tab，不触发生成 | `packages/math-figure/ui.html` 与 `client.js`；`illustration-service.js` 旧注册；新版独立走 `mindmap/service.js` | [思维导图](features/mindmap.md) |
| 生成物导出 / 打印 | 习题打印白纸黑字、不打印控制条；导出 PDF/整章不依赖页面网络 | 习题 `BANK_SCRIPT` + `@media print`，`/pdfdesk/artifact-print` 用本机 Chromium；导图 `map-export` 自包含 HTML + `data-mm-export`；需保留对应按钮/协议 | [章节习题](features/exercises.md) · [思维导图](features/mindmap.md) |

## 最容易搞混的：章节习题有两条数据来源

```text
旧产物（legacy）
  产物/<书>/<章>/…解答.md + .addresses/.solutions/.scaffold/.catalog.json
  → /pdfdesk/artifact-html?book&code&name&theme
  → 同一套题库页面/脚本；pageStem 非空，写 .scaffold.json 等 sidecar

章级 canonical
  .pdfdesk/exercises/<书>/<章>/index.json（从章原文投影所有习题，合并 legacy）
  → chapter.html 总览（星系链接）
  → sections/section-NN.html 按节页（仍调用同一 renderExerciseBankHtml）
  → /pdfdesk/chapter-exercises?book&code[&section][&theme]
  → 同一套题库页面/脚本；pageStem 为空，但带 canonicalSectionId；回写 index.json
```

**规则：**改题库界面/动作必须两条都过；不要在章级页面对旧产物做“扁平化重写”；不要把 canonical 当旧产物去找 Markdown 文件名。细节看 [章节习题](features/exercises.md)。

## 当前正确效果清单（修改前对照）

- **点才有请求**：打开“同逻辑/按逻辑/自动”空面板只显示说明，点“请求…”或“重新生成”才发动作。
- **过程可见**：点后能看到过程窗（模型思考/回复）；等待时按钮写「查看生成过程」；点它能重开同一任务，不是再开一份。
- **退出不打断，重进能接上**：关闭过程窗/切标签/离开阅读页，Host 任务继续；回来能重开或等它完成；重新生成只替换当前 mode，旧内容在新结果到达前不消失。
- **写回真实**：canonical 写 `index.json` 的 `answers/scaffolds`；legacy 同时写 sidecar；下一次打开/刷新能看到新内容。
- **主题跟随**：自包含 iframe 页面根节点写对 `data-theme`；明暗都正常。**PDF 工具条只属于 PDF 舞台**，不能盖在 HTML/导图/白纸上。
- **舞台控件有可见效果**：「放大阅读」在应用内真实全屏且可退出；「专注」顶栏消失、有可见退出钮；都响应 Esc。
- **打印/导出不因外观改动失效**：按钮集合不变；打印仍白底黑字，控制按钮不打印。

## 找实现的位置

- 阅读器外壳与 iframe：`src/client/app/panes/reader.js`、`src/client/features/reader/reader.js`、`src/client/features/workspace/{split,layout,tabs,html-view,address-bridge,addon-registry}.js`，详见 [阅读器与工作台](features/reading-workspace.md)。
- 习题：`src/host/{exercise-bank.js,exercise-bank-assets.js,exercise-quiz.js,chapter-exercise-home.js,chapter-exercise-service.js}`、`src/host/routes/notes.js` / `artifacts.js`、`src/client/features/exercise/**`，详见 [章节习题](features/exercises.md) 和 [拆解任务](features/scaffold-task.md)。
- 导图：`packages/math-figure/src/mindmap/**`、`packages/math-figure/client.js`、`src/client/features/workspace/split.js`，详见 [思维导图](features/mindmap.md)。
- 笔记/聊天：`src/client/features/notes/**`、`src/client/features/chat/**`、`src/host/note-*.js`、`src/host/stores/notebook.js`，详见 [笔记与聊天](features/notes-chat.md)。

## 完成标准

- [ ] 功能对齐表填过，旧动作没有消失；
- [ ] 有真实浏览器/iframe 点击验证，不只有字符串断言；
- [ ] 改生成 HTML/JS/CSS 时对应 renderer version 已升，client 已重建；
- [ ] 事故卡/功能卡与 `docs/changes/next.md`、`docs/todo.md` 已更新；
- [ ] 需要重启 DSH 才能看的项，已明确告诉用户，不冒充真机通过。
