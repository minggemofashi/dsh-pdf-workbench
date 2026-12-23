# 功能实现路径（全项目现有能力 · 正确效果 · 怎么复用）

> 开工先读这一页；要代码级细节点每行最右的“实现细节”。
> 先确认“这事已经有什么、该改哪条链、用户应看到什么效果”，再动手，避免重搭和返工。**这是整个项目的手册，不是只记最近功能。**
> **手册矛盾必问（用户固化）**：新需求、现有代码/数据或验证结果与手册任一记载矛盾 → 先停下，向用户说明“位置/原意/矛盾/选项”，等裁决；不擅自改手册、不按一边硬做。模板见 [README](README.md)。

## 改之前先花 5 分钟

1. 在下面功能地图里找到你改的那一行；打开它的功能卡。
2. 如果是改旧功能/迁移入口：先填 [功能对齐清单](workflows/feature-parity-checklist.md)，把旧动作、状态、写回、主题、打印/导出、退出恢复逐项列出来；想知道某方案是否已退役看 [项目演变](history/evolution.md)。
3. 找**现有可复用实现**：先复用已有渲染器、路由、任务服务、桥消息、样式 token；不要新建平行数据流或第三套 UI。
4. 动手后按“验证三件套”：相关单测 → 构建/守门 → 真浏览器/iframe + 重启 DSH 手测（或明确标未覆盖）。

## 当前功能地图（全项目）

| 功能（用户入口 / 应达到的效果） | 主实现路径（简版） | 实现细节 |
| --- | --- | --- |
| **书库与书架**：多书库、主/自定义书架、封面/隐藏/回收站、整本与分片、去掉改名后书身份修复 | `src/host/libraries.js`、`stores/shelves.js`、`routes/bootstrap.js`、`features/shelf/**`；书 id 由目录/stem/hash 决定 | [书库、导入与备份](features/library-import-backup.md) |
| **导入 / 拆分 / 备份迁移**：导入 PDF/包，按页/按 N 页/书签拆分，整机包/书库包/PDF 包，设置→数据 | `routes/imports.js`、`routes/backup.js`、`split-job.js`、`book-ids.js`、`book-rename.js`、`split-tool.js`、`tools/book_intake.py`；三套包白名单不同 | 同上 |
| **PDF 阅读**：单页/连续、缩放适应（H92 续修缩放跳/抖）、页码/历史、索引抽屉/书签/本地搜索、选择文字、自动收起顶部、反色 | `features/reader/{view,page,paint-queue,index-drawer,text-select,panel,side}.js`、`chapter-data.js`、`routes/reader-search.js`、`app/chrome-autohide.js` | [PDF 阅读](features/pdf-reading.md) |
| **标注 / 疑问 / 白纸**：笔/荧光笔/橡皮/文本/形状/复制层级撤销、疑问框、白纸无限画布/多张/导入导出 PNG、PDF 区域框选复制→白纸贴图（H93 跨右侧 rail 不中断）、白纸随反色 | `features/ink/**`、`settings/ink-style.js`、`features/questions/**`、`features/blanks/**`、`features/reader/{snip,reader,side}.js`、`routes/{annotations,questions,blanks}.js` | [标注与白纸](features/annotations-blanks.md) |
| **翻译**：框选(块对齐)、覆盖(实验)、双语分栏；按页缓存/断点/共享指纹复用/Typst 重排 | `routes/translation.js`、`translate-job.js`、`translation-pages.js`、`tools/md2typst.py`/`md2overlay_typst.py`、`features/translation/**` | [翻译与 OCR](features/translation-ocr.md) |
| **扫描书 OCR**：按章确认/按成功页计费；H94 全书 OCR 计划→确认→Host 逐章可续跑（失败停/取消不恢复/DSH 启动续跑 running）；自动打开扫描章先确认费用；质量门/缺页补认；结果内嵌 PDF 持久化、前缀可续用；partial sidecar 不报 done；`address.js` 标签丢失后台自动 OCR 为未改残留 | `src/host/ocr.js`、`book-ocr.js`、`ocr-vault.js`、`ocr-prefix.js`、`routes/ocr.js`、`chapter-text.js`、`features/ocr/{book,auto-confirm,client}.js`、`features/sessions/create.js`、`features/env/diagnostics.js`、`app/panes/dialogs.js` | 同上 |
| **章节聊天/答疑**：FLUX 界面、共享只读前缀、qa/exercise 两槽、阅读工具、引用/疑问草稿、官方语音、概念画像、章节问题概括（overview） | `features/chat/pane.js`、`intent.js`、`prefix.js`、`card.js`、`voice-input.js`；Host `intent.js`、`routes/chapter.js`、`base-session.js`、`chapter-sessions.js` | [聊天与会话](features/chat-sessions.md) |
| **通用会话**：独立书架入口、原生 DSH chat、附件库、只读书库工具、问题 HTML/PDF 导出 | `features/general/**`、`GeneralPane`、`routes/general.js`、`general-store.js`、`general-document-html.js`、`cordis.patch.yml` preset 副本 | [通用会话](features/general-chat.md) |
| **笔记**：先准备（共享前缀/OCR）→零令牌骨架→按节生成；首屏/按节/连读/搜索；草稿恢复/复盘/我的感悟；阅读页 LaTeX 复制 | `features/notes/**`、`note-task.js`、`routes/notes.js`（notebook/note-task/note-html）、`note-projection.js`、`note-reader.js` | [笔记](features/notes.md) |
| **HTML 产物与打印**：普通 md→自包含 html（meta/版本/安全）、笔记保存页、题框/公式/callout、浏览器打印/Chromium 导出 | `src/host/html-render.js`、`note-html`、`routes/artifacts.js`（`HTML_RENDERER_VERSION=37`）、`features/workspace/html-view.js`、`routes` print | [HTML 产物](features/html-artifacts.md) |
| **章节习题**：章节页按钮、主栏 `＋` 菜单和分栏 pane `＋` 菜单都能打开（H22，主栏单栏 / 分栏留在该 pane）；总览→按节星图/单题页，旧 legacy 产物与章级 canonical 两轨；解答、问 AI、同逻辑/按逻辑/自动、打印/导出；AI 批量 `pdfdesk_exercise_batch`（H82/H83：plan/check/run + prepare；用户确认整份计划后补缺页 OCR/共享前缀/canonical，再按题组独立求解）；骨架插卡、习题页引用去重 | `chapter-exercise-home.js`、`exercise-quiz.js`、`exercise-bank.js` + `exercise-bank-assets.js`、`routes/{notes,artifacts}.js`、`features/exercise/**`；`chapterOpenActions`/`TabAddMenu`/`PaneAddMenu`；canonical 索引/缓存与 legacy sidecar；`exercise-batch-tool.js` + `exercise-answer-merge.js` | [章节习题](features/exercises.md) / [拆解任务](features/scaffold-task.md) |
| **数学配图（可选）**：figure_render、旧插图工作台（逻辑图/交换图/图库/插卡）、旧导图数据、`usedIn` 删除恢复 | `packages/math-figure/**`、`features/notes` figure 块投影、notebook/figures 路由、旧 `.pdfdesk/illustrations/` | [数学配图](features/math-figures.md) |
| **思维导图（可选，新版）**：整章 bundle、Atlas/链/内图、搜索、图层、问 AI、编辑撤销、导出、C 聚焦/A 轨道、专注/全屏；**聚焦图谱左目录可收起；滚轮上下/Shift 左右/Ctrl 指针锚局部缩放，+/-/0/F 生效**；主题跟随 DSH 且只 iframe 内换肤 | `packages/math-figure/src/mindmap/{service,html,html-client,html-studio-client}.js` + CSS；`AddonTabStage`/provider 注册；`.pdfdesk/mindmaps/.../bundle.json` | [思维导图](features/mindmap.md) |
| **工作区外壳/主题**：单栏/分栏、页签、HTML/笔记/导图 iframe 舞台、主题 data-*、PDF rail 隐藏、隐藏式顶栏 | `features/workspace/{split,layout,tabs,addon-registry,address-bridge,html-view}.js`、`app/panes/reader.js`、`app/theme.js`、`shared/theme.js` | [阅读器与工作台](features/reading-workspace.md) |
| **设置 / 环境 / 外接**：9 页签、18 快捷键、阅读工具包/Typst/TeX、模型选择、study-clock 番茄钟/热力图/感悟 | `features/settings/{tabs,prefs,dialog,...}.js`、`features/env/**`、`routes/environment.js`、`packages/study-clock/**` | [设置、外壳与环境](features/settings-environment.md) |
| **架构 / 构建 / 测试 / 发布**：Host/浏览器双半、路由/登记表/存储图、client.js 构建、243 测试、发布边界 | `index.js`、`src/host/routes.js`、`src/client/entry.js` → `build:client`、`scripts/arch-snapshot.mjs`、`AGENTS.md`/`docs/ci.md` | [架构与构建](features/architecture-build.md) |

## 最容易搞混的数据链（改题库/笔记/导图前先分清）

```text
习题 legacy：  产物/…解答.md + sidecars → /pdfdesk/artifact-html → renderExerciseBankHtml（pageStem 非空）
习题 canonical：.pdfdesk/exercises/<book>/<code>/index.json → 章总览/按节 HTML → 同一题库脚本（section 非空、pageStem 空）

笔记：source + notebook → /pdfdesk/note-html 现场投影（无磁盘 HTML 缓存）→ note-reader 壳（首屏/按节/连读）
普通产物：md → /pdfdesk/artifact-html → 自包含 html + .html.meta.json（有 meta 才是生成物，用户手写 html 不覆盖）

通用会话：原生 DSH chat + ~/.dsh/pdfdesk/general/{sessions,documents}.json + 附件根 → GeneralPane / 问题 HTML（不是章节 chat 槽）
新导图：整章 source → bundle.json（dsh.mindmap/1）→ /math-figure/map → addon iframe
旧插图：dsh.illustration/1（.pdfdesk/illustrations/）→ 逻辑图/交换图/旧图库（旧导图不迁新包）
```

规则：**改题库界面/动作必须 legacy 与 canonical 两条都过**；不要拿 canonical 去旧 `产物/` 找 Markdown 文件名；通用会话不是章节 `general` 槽；新导图≠旧插图图库。细节分别看 [章节习题](features/exercises.md)、[笔记](features/notes.md)、[通用会话](features/general-chat.md)、[思维导图](features/mindmap.md)、[数学配图](features/math-figures.md)。

## 当前正确效果清单（修改前对照）

- **默认用户点击才有请求；AI 批量准备需显式确认**：打开面板/导图/图库只展示或选中；拆解、OCR、翻译、笔记生成、导图生成、复盘/模型调用默认由用户点击。H83 例外：`pdfdesk_exercise_batch` 的 `plan` 只读，`prepare`（以及批量 run 的模型调用）只有在用户明确确认整份计划（含 OCR 页数/费用与模型调用）后才可执行；不允许无确认自动执行。2026-12-23 真实 AI 验证已按此口径执行：未确认不触发付费，用户确认后才执行 prepare/run。H94：书页「全书 OCR」`book-plan` 只读，`book-start` 必须 `confirm:true`；自动打开扫描章/开始需要 OCR 的会话前先弹费用确认，拒绝 0 次 start；但 `reader/address.js` 的 label-loss 后台自动修复**仍是未改例外**，不要写成所有自动 OCR 都已确认。
- **过程可见、退出不打断**：生成过程窗/状态能重开；关闭只隐藏；任务在 Host 后台；重进能接上；已完成与重新生成分清。
- **写回真实**：canonical/legacy 各自写入正确位置并重新读取；备份/迁移不遗漏真实数据，旧数据只读兼容不被覆写。
- **布局/主题**：自包含 iframe 根 `data-theme`；共享主题不写死；明暗/窄宽正常；**PDF 工具条只属于 PDF 舞台**，不能盖在 HTML/导图/白纸上。
- **控件有可见效果**：放大阅读是应用内真实全屏、专注隐藏顶栏并有退出钮（Esc）；导图聚焦图谱目录可收起/展开且按钮可命中；滚轮上下、Shift+滚轮左右、Ctrl+滚轮以指针为锚缩放，`+/-/0/F` 与方向键在新 studio 画布生效。
- **付费链路不重复扣费**：OCR/翻译/模型只由用户点击或用户明确确认整份 AI 批量计划后发起；缓存命中先于调用；结果 durable、失败可续而不自动再付费；清理/备份保留付费内容。H94 的整本 run 文件是派生协调状态（不进备份）；OCR 结果仍在 PDF/缓存；H94 自动确认的已确认章只在本次页面运行内去重，失败/取消会清掉重问。
- **AI 批量解题（H82/H83）**：普通/标准 AI 与章节 AI 可调用 `pdfdesk_exercise_batch`；`plan`/`check` 只读且零模型，`run` 只对可用题组各开独立新会话、只解 canonical 未答题并跳过/不覆盖已有答案与元数据，写回后重读核验；基础通用会话保持只读，工具自建题解会话不再看到该工具。H82 已于 2026-12-23 通过真实标准 AI 会话验证（plan 25 组/101 题=5 组 24 题 runnable、13 组 40 题 skip、7 组 c01/c02 blocked；5 组 24 题/5 会话写回，check 全 ok）。H83 新增 `prepare`：plan 把缺前缀/OCR 的 c01/c02 标为 `preparable`（缺 6+8 页、预计 0.021 元、2 个共享前缀）；只有用户明确确认整份计划后才调用现有 OCR/新建前缀/模型流程，只补缺失 OCR 页（原生文本可用/OCR 已备则跳过）、等待运行中的 OCR、失败停止不重试，成功后补 canonical 索引/页；不创建题解会话、不写答案。2026-12-23 真实验证（DSH 完整重启后）：plan c01/c02 7 组全部 preparable/14 页/0.021 元/2 前缀；用户确认后 prepare 成功（c01 6/6 页/0.009 元、c02 8/8 页/0.012 元，2 前缀 created/canonical 习题页与索引 present/7 目标 runnable）；run 7 个独立会话/37 题 done，最终 check 25 组/101 题 25/25 ok，既有 24+40 题答案无覆盖错误，未选中本组题保持未答（仅题组元数据补齐，既有行为）；无失败/取消/自动重试。基础前缀共 14108 tokens（cacheRead 512）；解题会话 token 未返回，不编造；数学正确性未独立复算，浏览器并发与超时/取消未真机覆盖。详见 [章节习题](features/exercises.md)。
- **异步/身份安全**：loading/暂无不等同删除；无库可启动；书 id/章 code/页指纹/题地址/文档 key 各按契约；未知/错配诚实提示。
- **打印/导出不因外观失效**：按钮集合不变；打印白底黑字/展开/隐藏正确；屏幕 HTML 与打印版 PDF/系统打印三条通道分清。

## 找实现的位置 / 完成标准

- 各功能卡在 `features/`：先看“关键文件/函数”和“历史坑”，再 grep 源码；跨模块架构/存储表在 [架构与构建](features/architecture-build.md)。
- 事故/回归模式：本目录同级 [常见 bug](common-bugs.md) → `cases/CB-01…CB-61`；旧版本归档是 `docs/changes/v*.md`，未发布当前批次是 `docs/changes/next.md`。
- 完成前：功能对齐表填过；相关测试+构建/守门通过；真浏览器点击/iframe 验证或明确未覆盖；事故/功能卡与 `docs/changes/next.md`、`docs/todo.md` 更新；需重启 DSH 的项明确告诉用户。
