# 待发布批次（自 v1.7.2 起）

> 本文件记录 v1.7.2 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.7.2.md（2026-12-04）。

## T-20261204-M1 · v1.7.2 发版的收尾：市场条目 tarball 必须托管在 GitHub Release

- 现象：市场 PR 合并后，目录仓库的 `Sync READMEs from data/plugins` 失败，main 上生成的 README 停在旧数据。
- 根因：`docs/RELEASE.md` 旧口径写「把 tarball 改为 `registry.npmjs.org/...`」，但目录仓库的 `generate-readme` 只接受 **GitHub Release 资产**：
  `data/plugins/minggemofashi__dsh-pdf-workbench.yml: "tarball" must be hosted on GitHub releases (got registry.npmjs.org)`。
  原条目的 v1.3.0 值正是 Release 资产 URL，之前一直没出问题是因为它没被换成 npm 域。
- 修复（2026-12-04）：
  - 把**与 npm 同一份** `dsh-pdf-workbench-1.7.2.tgz`（6 700 839 B）上传到 GitHub Release v1.7.2 的 assets。
  - 市场条目 `tarball` 改指 `https://github.com/minggemofashi/dsh-pdf-workbench/releases/download/v1.7.2/dsh-pdf-workbench-1.7.2.tgz`（PR #3，squash 合并，分支已删）。
  - 合并后 `Sync READMEs from data/plugins` → **success**（commit b002ef2）；`README.zh.md` 已含新简介；tgz 资产 HTTP 200。
  - `docs/RELEASE.md` §3 与 `docs/ci.md` §7 改口径：先传 tgz 到 Release，再改条目；合并后要看 sync workflow 是否 success。
- 契约：只改市场条目的一个字段与文档；应用本体、路由、locale、存储键均未动。
- 风险：`.tgz` 目前是人工从 registry 取回再上传；`build-dist.ps1` 仍只产 `.zip`。要不要把它做成发版固定步骤（或让 `build-dist.ps1` 顺带 `npm pack`）等用户拍板。

### 2026-12-04 09:5x · 追加：把「tgz 进 Release」固化成 CI 步骤

- 用户要求（2026-12-04 09:5x）：「可以，固化到CI里去」——采纳方案 2（从 registry 下**已发布的那份** tgz 再上传，保证与 npm 同一份字节）。
- 新增 `scripts/upload-release-tgz.mjs`：
  - 参数 `--tag vX.Y.Z`（默认 `v` + `package.json` 的 version）、`--repo owner/repo`（默认解析 `repository.url`）；
  - token 只从 `GITHUB_TOKEN` / `GH_TOKEN` 环境读，不打印、不写盘；缺 token / tag 与版本不一致 / 认不出仓库一律 exit 2；
  - 流程：查 release（404 提示先建 Release）→ 从 registry 下载 `<name>-<version>.tgz` → 与同名资产比字节数（一致就跳过，可重跑）→ 不一致则删旧传新 → 上传后探一次 HTTP → 打印可粘进市场条目的 `tarball` URL；
  - 实测：对 v1.7.2 幂等跑 → `asset already in place` / `market tarball: …/v1.7.2/dsh-pdf-workbench-1.7.2.tgz`，exit 0；无 token 与 tag 不匹配两种误用各 exit 2。
- `package.json` 新增脚本 `release:tgz`（`node scripts/upload-release-tgz.mjs`），不改 `exports` / `engines` / `dsh`。
- 文档同步：`docs/ci.md` §5（Release 流程加第 5 步）、§7（市场顺序改成先跑脚本再改条目）、§8（一致性清单加 tgz 与 sync workflow 两项）；`docs/RELEASE.md` §3 换成脚本用法；`docs/roles/ci.md` 职责 6 补一句。
- 验证：`node --check scripts/upload-release-tgz.mjs` 0；仓库内 `test/*.mjs` **42/42 全 0**；`arch-snapshot` 0（键未变）；`check-routes` 0；`check-deps` 0。
- 未做：没有把它接进 GitHub Actions（本仓库仍无 workflow，发布是本地手动）；将来启用 Trusted Publishing 时，这一脚本可以直接当 workflow 的一步。

## T-20261204-M2 · 章节会话不再「没有工具」也不再掉进「未分组」

- 用户可见：修好「点『继续上一个 / ＋答疑』开出来的会话只认得 `load_workspace_dependencies`，读不了本章 `text.md`，还落在侧栏『未分组』里」。新建的提取/答疑/习题/导读会话会带上和普通网页会话同一套 agent preset（有 `read` / `pwsh` / `edit` 等），并挂进书库所在的 Workspace。
- 入口：`/pdfdesk/base-session`（`src/host/routes/chapter.js` 的基础/分支会话创建）；`src/host/base-session.js` 新增 `chapterComposition()`、`attachToWorkspace()`，`ensureBaseSession` / `ensureBranchSession` 改为带 `meta.agentPreset` + `setup` 建会话；`index.js` 的 `sessionServices()` 多给 `presets: ctx.get('agentPresets')`。
- 原因（根因，2026-12-04 真机复现）：
  - 插件 Host 一直用 `ctx.agents.create({ meta: { cwd } })` 直接造会话，**没有组合 agent preset**。DSH 0.2.3 只有调用方给 `meta.agentPreset` 并在 `setup` 里 `agentPresets.mount()` 才组合 preset；否则是「preset-free 组合」，模型只看得到**全局注册**的工具（`load_workspace_dependencies`、`music_control`），`read` / `pwsh` / `edit` 全在 preset 里，所以全没有。
  - 证据：隐藏基础会话 `session-81ce5a88`（Serre表示论 c03，12-03 02:42）被要求「读 text.md 只回 READY」，实际只有 2 个工具，连调 5 次 `load_workspace_dependencies {}` 后回「我无法真正读取该文件…本会话没有提供读文件或执行命令的工具」，`turn/end` 仍是 `completed`；因此被记进 `sessions.json`（当时代码只看「有没有一条成功的 tool/result」），今天 `ensureBranchSession` 就从这条坏前缀 fork 出 `session-93acb910`，该会话同样没有 preset，也从未 `attachSession` → 侧栏「未分组」。
  - 正常会话（40 个工具、在工作区里）都是客户端兜底路径 `createSessionId()` 走 DSH 建会话时建的，preset 与 Workspace 都由 DSH 补齐。
- 修复：
  - `chapterComposition(presets)` 解析部署默认 preset（与网页新会话同一个：`agentPresets.resolve()`），返回 `{ agentPreset, setup }`；没有 preset 注册表的组合（SDK / headless）返回 `null`，保持旧行为。
  - 基础会话与模式分支都带 `meta.agentPreset` + `setup`；分支建好后 `attachToWorkspace()` 把它挂进 `libraryDir` 所属 Workspace（`workspaceRegistry.resolveByPath` + `Workspace.attachSession`）。
  - `CHAPTER_SESSIONS_FORMAT` 2 → 3：老映射（指向 preset-free 会话）一律作废重建，`.stale` 里保留旧文件。
- 契约：`/pdfdesk/base-session` 的请求/响应形状未变；`sessions.json` 的 `format` 由 2 升到 3（旧文件视为失效、移入 `.pdfdesk/cache/.stale/`，PDF、正文缓存与用户会话均不动）；未改 locale / localStorage / 事件名 / `package.json`。架构口径记在 `docs/decisions.md` DEC-0025。
- 验证：`node --check index.js`、`node --check src/host/base-session.js`、`node --check src/host/chapter-sessions.js`、`node --check src/host/routes/chapter.js` → 0；`.dsh-scratch/base-session-test.mjs` → `BASE SESSION OK`（新增 preset 组合、无注册表回退、Workspace 挂载与「不在任何 Workspace 时不报错」四组断言）；`.dsh-scratch/base-route-test.mjs` → `BASE ROUTE OK`（新增 `meta.agentPreset`、`setup` 挂载 `standard`、分支 `attachSession`、`format: 3`）；`scripts/arch-snapshot.mjs` 0（routes=110 / zh=1396 / en=1394 / localStorage=50 / endpoints=95，零 diff）；`scripts/check-routes.mjs` 0；`test/shelf-tree.test.mjs` 61 checks 0。
- 风险 / 未覆盖：
  - **要重启 DSH 才生效**（Host 改动不热更新）；重启后点一次「＋答疑」看新会话里是否有 `read`/`pwsh`，并确认它出现在书库工作区分组里。
  - 基础会话跟着**部署默认 preset** 走。若用户把默认 preset 换成没有 `read` 的组合（例如 `minimal` 关掉 read），基础会话仍读不到，但会 `base-failed` 退回普通会话，不会留下坏缓存。
  - 已污染的 3 条会话（`session-a250e4c8` / `session-93acb910` / `session-bfe124bd`）按用户要求归档，缓存随 `format: 3` 重建；归档动作不在代码里自动做。
  - `attachToWorkspace` 失败会让本次路由失败（会话已建但未挂载），客户端随后退回普通会话；与 DSH 自己的 fork 命令同样不吞这个错误。
- 用户可读草稿：修好了「答疑/提取/习题会话打不开本章文件」：新建的章节会话现在和普通对话一样带完整的读文件与命令工具，也直接出现在书库的工作区分组里，不再掉进「未分组」。之前留下的坏缓存会自动重建一次。

## T-20261204-N1 · 翻译叠加/重建与阅读滚动的四项根因修复（交接 N 清单第一波）

> 交接来源：工作区根《PDF阅读插件-交接-2026-12-04-翻译叠加与拆分.md》；清单在 `docs/todo.md` §下一轮修复清单。
> 本批不重翻任何章节：缓存当前为空，叠加层要用户重新翻译/重建后才会更新（见风险）。

### N-3 · 「清理不重要缓存」不再删掉逐页译文

- 入口：设置 → 数据 →「清理不重要缓存」（`src/host/routes/translation.js:100` 起）；文案 `src/client/shared/locale.js:1045,1047`（en `:2443,2445`）。
- 原因：realign/rebuild 只读 `page-NNN.md`/`page-NNN.blocks.json`，而该按钮把整个 `.pdfdesk/translation` 删光，导致「按段落重建」报 `no-cache`；原文案还声称“译文 PDF 生成后翻译缓存就没用了”，前提是错的。
- 修复：新增 `pruneTranslationRoot()`（`:30,41`）逐层扫翻译缓存，只保留 `page-NNN.md`、`page-NNN.blocks.json`、`page-NNN.layout.json`（layout 很小但决定阅读器叠加层是文本层还是位图）与 `.migrated-from-global` 迁移标记；任务记录、渲染临时文件、缩略图仍按原逻辑删除，响应字段 `{ ok, removed, skipped, thumbs }` 不变。中英文案同步改成“逐页译文会保留”。
- 契约：未改路由、locale 键、存储键；`page-*.md/.blocks.json/.layout.json` 本来就是既有 sidecar。
- 验证：`node .dsh-scratch/unimportant-cache-test.mjs` → 0（新增“逐页译文保留 / 渲染记录被收走 / 文案不再说缓存没用”）；`node .dsh-scratch/translate-ai-route-test.mjs` → 0（26 条，`SKIP` 的 `/blocks` 项要 PyMuPDF spawn）；`node .dsh-scratch/translation-cache-test.mjs` → 0（30 条）；`scripts/arch-snapshot.mjs` → 0（键未变）。
- 风险：按保留期清理（`/storage/prune`，另一个入口）仍会按“N 天未用”删逐页缓存，属用户主动选择的天数策略，本单元未动；清理后 `.render-version` 被删，下次开双语会重渲染一次译文 PDF（设计内的可重建代价）。

### N-1 · Typst 叠加层不再把自己的源码印成正文

- 入口：叠加层渲染 `tools/md2overlay_typst.py`（`build_page` 的 center/right 分支 `:224-236`、编译后守卫 `:310`）。用户可见于任一重建后的 `*_overlay.pdf`。
- 原因：`par(…) […]` 是 code 模式表达式，却被塞进 `align(center)[%s]` / `align(right)[%s]` 的**内容块**；内容块是 markup 模式，没有 `#` 的 `par(` 被当正文排版。只有 center/right 块会漏，Serre c01/c02/c03/c05/c06/c07 各有 2–5 处。
- 修复：改写成 `align(center, %s)` / `align(right, %s)`（纯 code 模式参数）；新增 `assert_no_source_leak()`（`tools/overlay_layout.py:307`）在替换旧 overlay 之前抽取 PDF 文本，命中 `par(` / `#place(` 即报错退出，保留上一份可用产物。
- 契约：无；`page-NNN.layout.json` 形状不变。
- 验证：新增 `.dsh-scratch/overlay-typst-source-test.py` → 0（真实 4 对齐块 `par(`/`#place(` 均为 0；负向对照用旧写法确实印出 `par(`，守卫拒绝该 PDF）；`python .dsh-scratch/overlay-baseline-test.py` → 0（26 块基线偏差 ≤0.01pt）；`node .dsh-scratch/translate-job-typst-test.mjs` → 0（需 danger-full-access，26 行 layout 全达标）。
- 风险：缓存为空，**已有坏叠加层不会自动变好**；需用户重新翻译或重建对应章节（本批不擅自花钱重翻）。

### N-2 · 译文段落不再被推到页面右侧 87–90%

- 入口：`tools/overlay_layout.py` 的 `same_line()`（`:27`）、`start_x()`（`:96`）、`room_right()`（`:73`）；两个引擎共用。
- 原因：`same_line()` 只比 bbox 竖向重叠；上一行含高公式时下一行被判成同一行，`start_x()` 随即把整段推到 `min(0.9, other_right + 0.006)`。实测 Serre c02 p14 `b-0014-08`：0.2291 → 0.8743。
- 修复：有 `firstBaseline`（`pdf_blocks` 已写）时改比首基线，容差 `0.5 × min(块高)`；加“邻块宽 < 0.5 才算同行”条件；缺字段回退旧逻辑。`start_x`/`room_right` 改为传整块。
- 契约：无；`same_line` 是 tools 内部函数。
- 验证：新增 `.dsh-scratch/overlay-push-test.py` → 0（同一块旧规则 0.8743、新规则 0.2291；c02 全书推挤 4 → 0）；用真实 `pdf_blocks` 数据渲染该页后 layout `box[0]=0.2291`、PDF 首 span `x0=0.2291`；`overlay-real-pages-test.py` → 0（85 块、6 块 overflow 与改前同级、基线 ≤0.67pt）。
- 风险：第三条“邻块宽 < 0.5”偏保守，真正的“窄栏并排 + 宽邻块”版式可能少推（实测范围内为 0 误判）；旧缓存缺 `firstBaseline` 时仍是旧行为。

### N-8① · 阅读器 ↑↓ 改为平滑滚动

- 入口：阅读器键盘动作 `scrollUp`/`scrollDown`（`src/client/features/reader/panel.js:552`）。
- 原因：96px 用 `behavior:'auto'` 一帧落地，长页上读作硬跳；N-8 其余项（绘制队列/预取带/量槽）未在本批。
- 契约：无。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（1659.6 KB）；`node test/client-build.test.mjs` → 0（16 条）；`node --check client.js` → 0。
- 风险：真机手感需用户手测（键盘连按时浏览器会从当前位置重启动画）；未做连续模式 30 页快速滚动/白页闪的验收，那些属于 N-8②–⑥。

### 本批共同的验证与未覆盖

- 验证（全 exit 0）：`node --check`（index、client、`src/host/**` 全部）；仓库 `test/*.mjs` **42/42**；`scripts/arch-snapshot.mjs`（routes=110 / zh=1396 / en=1394 / localStorage=50 / endpoints=95，零 diff）；`scripts/check-routes.mjs`；`test/shelf-tree.test.mjs`（61）；工作区 `check-keys`、`check-deps`、`host-test`；`unimportant-cache-test`、`translate-ai-route-test`、`translation-cache-test`、`overlay-typst-source-test.py`、`overlay-push-test.py`、`overlay-baseline-test.py`、`overlay-real-pages-test.py`、`translate-job-typst-test`（danger-full-access）。
- 未覆盖 / 需用户手测：① 重启 DSH 后对任一已译章点「清理不重要缓存」→「按段落重建」应 200；② 重新翻译/重建 Serre c02 第 14 页 → 该段贴左 ~23%，全文无 `par(leading`；③ 阅读器连续模式 ↑↓ 手感；④ 上一刀 M2 的验收（「＋答疑」新会话要有 `read`/`pwsh` 且在书库工作区分组）仍未做。
- 用户可读草稿：修好了四处：清理缓存不再删掉逐页译文（“按段落重建”不会因此失效）、叠加层不再把排版源码印成正文、译文段落不再被挤到页面最右侧、阅读器上下键改为平滑滚动。已经生成过的坏叠加层需要重新翻译或重建一次才会更新。

## T-20261204-N4 · 疑问跳转的首条消息带上章名 / 物理页 / 框选矩形

- 入口：右侧预览创建疑问后的注入（`src/client/features/reader/side.js:1504` → `src/client/features/questions/inject.js:56` `injectQuestionLine`）。
- 原因：注入模板只有「看到疑问：{name}（第 N 页）」和可选的裁图路径，没有章名与矩形；模型把它当正文线索，去工作区 grep/列举 `.pdfdesk`，实测 2 分 44 秒、11 次工具调用仍未定位。
- 修复：新增 `chapterLabel()`（`inject.js:16`）从 `GET /pdfdesk/bootstrap` 读「书名 · 章号 章名」；注入正文现在依次给出：本章、物理第 N 页上的框选区域（明确“不要在工作区里搜索”）、归一化矩形 `x, y, w, h`、先调 `pdf_page` 看第 N 页（要找原话再 `pdf_text`/`pdf_find`）；有裁图时给路径并点名 `read_image`。bootstrap 失败只静默少一行，不阻塞注入。
- 契约：未改路由、locale、存储键；注入文本是模型提示词（原本就是中文硬编码），不是 UI 文案。
- 验证：`node scripts/build-client.mjs --out client.js` → 0；`node .dsh-scratch/question-ui-test.mjs` → `QUESTION UI OK`（新增章名/页/矩形/不要搜索/pdf_page 与 bootstrap 失败两条断言；原永久化断言改为兼容 esbuild 双引号）；`node .dsh-scratch/question-seed-test.mjs` → `QUESTION SEED OK`（改读构建产物，修好 2026-12-01 切模块后读 `entry.js` 的陈旧断言）；`scripts/arch-snapshot.mjs` → 0（键未变）。
- 风险：bootstrap 在切换书库后可能短暂返回旧目录，注入的章名最多差一版；矩形是归一化坐标，模型仍需自己换算到像素（已写明比例）。真机手测：新建答疑 → 在右栏框一个疑问 → 首条消息含三行定位，首轮不再 grep 工作区。
- 用户可见：点「疑问跳转」后，对话里会直接告诉模型是哪本书、哪一页、框在页面的哪个位置，不再满书库找。

## T-20261204-N5 · 「需要工作区」面板：置顶当前项、阻止重复创建、错误可读

- 入口：「需要工作区」弹窗（`src/client/features/env/prompts.js:71`，渲染于 `src/client/app/panes/dialogs.js:545`）；会话目标解析 `src/client/features/sessions/navigation.js:397` `ensureWorkspaceTarget`。
- 原因：① 选项是宿主 28px 小按钮，一长串 `title · path` 又挤又换行，`.md-workspace-item` 两行布局 CSS 从没被引用（死代码）；② 书库自己的工作区不置顶、不高亮，用户要在一长串里找；③ 「创建并继续」预填书库目录且不查重，最容易的动作就是再建一个同路径 Workspace；④ 错误用蓝色 note、无 `role="alert"`；正文没说会记住；⑤ Host `resolveByPath` 没匹配上（分隔符/大小写/尾斜杠口径）时浏览器也不自己按路径找，于是明明已有工作区还是弹窗。
- 修复：选项改原生两行按钮（标题 `<strong>` + 路径 `<span>`，CSS 省略号），书库同路径项排第一并带 `aria-current="true"`/高亮描边；预填在发现同路径工作区时清空；路径重复时禁用「创建并继续」并给一句提示；错误改 `role="alert"` + 危险色；正文补「选中后会记住，只对这个书库生效」；`ensureWorkspaceTarget` 在 catalog 没有 target 时按 `samePath()` 比对 bootstrap 的工作区列表，命中就直接复用并记住，不再弹窗。新增共享 `src/client/shared/paths.js`（只做路径相等判断，`\`/`/`、大小写、尾斜杠归一）。
- 契约：locale 新增一键 `workspaceExistsHint`（zh/en 各 1），`scripts/arch-snapshot.mjs --write` 更新 `test/arch/snapshot.json`：zh 1396→**1397**、en 1394→**1395**，其余计数（routes=110 / localStorage=50 / endpoints=95）不变；未改路由、事件、存储键。
- 验证：`node .dsh-scratch/workspace-prompt-test.mjs` → `WORKSPACE PROMPT OK (18 checks)`（路径归一 4 条 + 置顶/aria-current/两行/省略号/预填清空/重复禁用/提示/role=alert/记住文案/按路径复用 14 条）；`node scripts/build-client.mjs --out client.js` → 0（1664.8 KB）；`node test/client-build.test.mjs` → 0（16 条）；`node scripts/arch-snapshot.mjs` → 0；`scripts/check-routes.mjs` → 0；`check-keys` / `check-deps` → 0；仓库 `test/*.mjs` 42/42 → 0。
- 风险：真机视觉（两行高度、长路径省略、描边高亮）与“已有工作区不再弹窗”需重启手测；8.3 短路径/符号链接不做匹配；`workspaces` 在 bootstrap 刷新时会重建 `ensureWorkspaceTarget`，不影响已记住的 target。
- 用户可见：开新会话时，「需要工作区」先列出书库自己的工作区并高亮；目录已有工作区就不会再让你建第二个；出错时是红色提示而不是一行蓝字。

## T-20261204-N8 · 连续模式滚动：先落低风险三项（①③④⑥），②⑤留待真机 profiling

> N-8 的 ①（↑↓ smooth）已随 T-20261204-N1 提交；本节记录随后落的 ③④⑥，以及没有做的 ②⑤。

- 入口：连续模式页槽 `src/client/features/reader/page.js:112`（缓存窗口）、单页固定框 `src/client/features/reader/view.js:35`（`PlaneBounds`）、纸面/槽位样式 `src/client/app/theme.js:1147`。
- 原因（交接已定位）：离带即把 canvas 缩成 1×1，滚回来整页重绘（白闪）；单页模式每个滚动帧都用 `setFixedBox` 触发整棵 plane 子树重渲染；`.md-reader-slot` 没有 containment，长列表布局抖动会传导到整列。
- 修复：
  - **③ 固定框直写 style**：`fixedBox` state 删除，`boxRef` 直接写 `display/left/top/width/height`；滚动帧不再触发 React 渲染（10 行级的 `useLayoutEffect` 改动，geometry 计算原样保留）。
  - **④ 缓存窗口 2 → 4 页**：`near = |page - currentPage| <= 4`，最多 9 张 canvas 常驻；离带仍释放，避免整章占内存。
  - **⑥ 槽位 `contain: layout style`**：只限布局与样式，**不用 paint**（paint containment 会裁掉页外墨迹/放大后的笔迹）。
  - **①**（上一刀）：`scrollUp/scrollDown` 的 96px 从 `behavior:'auto'` 改 `'smooth'`。
- 未做（明确留下）：
  - **② 页绘制串行化（队列 + 一帧一页、当前页优先）**：会改变 pdf.js 渲染调度，正确性只能在真机滚动里验证；没有浏览器 profiling 就上线，风险是“某页一直不画/队列卡住”。等用户手测本批后另开小步。
  - **⑤ 停滚只量首末槽**：当前按视口顶边找页必须知道各槽顶坐标；只量首末无法在窗口中部定位，需先改成缓存的 `offsetTop` 表，属另一项结构改动。
- 契约：无（纯客户端渲染/样式）。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（1664.5 KB）；`node test/client-build.test.mjs` → 0（16 条）；新增 `.dsh-scratch/reader-smooth-test.mjs` → `READER SMOOTH OK (8 checks)`（平滑、无 `setFixedBox`、ref 直写四属性、±4、contain 且非 paint）；`.dsh-scratch/continuous-preload-test.mjs` → `CONTINUOUS PRELOAD OK`（断言更新为 4 页窗口 + 兼容构建产物写法，负向对照仍能抓住只按可见性 gate 的回归）；仓库 `test/*.mjs` 42/42 → 0；`scripts/arch-snapshot.mjs` → 0。
- 风险 / 未覆盖：**全部视觉收益需真机手测**（连续模式 30 页快速滚动、往回滚、反色开/关各一次；单页模式拖动/缩放时虚线框应仍贴页且不抖）。±4 让常驻位图从 5 张变 9 张，低内存机器若掉帧，下一步先回调到 ±3 而不是改回离带即清。解锁拖动缩放后 `boxRef` 直接写的首帧由 `useLayoutEffect` 补，不会闪。
- 用户可见草稿：连续滚动时上下各多留 4 页已画好的位图，快速往回滚不容易再白一屏；单页模式的虚线纸面框不再每帧重渲染；↑↓ 平滑滚动。

## 附：本批之后仍待做

- N-6（新建拆分对话按钮）、N-7（拆书命名与作用域）未开始。
- N-8②（绘制队列）、N-8⑤（量槽收敛）按上面的理由留待真机验证后另开。
- 真机验收清单见本节各条「未覆盖」；M2 的「＋答疑」验收仍未做。

## T-20261204-N6 · 书库页新增「新建拆分对话」

- 入口：书库 → 拆分工具卡（`src/client/features/shelf/libraries.js:368` 起第三个按钮）；`startSplitSession`（`src/client/features/sessions/panel.js:54`）。
- 原因：原来只有「打开拆分会话」，每次点击都读每库唯一的 localStorage 指针并重开同一个会话（`split/session.js` 的 `readStoredSplitSession`），没有“另起一条”的入口；用户要并行处理两本书/两种拆法时只能覆盖旧会话。
- 修复：`startSplitSession(options)` 新增 `options.fresh === true`，为真时跳过“可复用则重开”分支，直接新建会话并写入新指针；`use-workbench.js:1322` 新增 `onSplitNew`；书库卡同一行加第三个按钮「新建拆分对话」（中 `locale.js:76` / 英 `:1476`）。旧会话不在 UI 里消失（会话列表照常可点），但该库的“打开拆分会话”指针改指新会话——这是每库一个指针的既有语义。章节「新建」继续通过 `storedSplitSessionIds()` 排除所有拆分会话，空白拆分会话不会被章节领走（已有单元测试覆盖该行为，本单元未改）。
- 契约：locale 新增一键 `splitToolNew`（zh/en 各 1），`scripts/arch-snapshot.mjs --write` 更新：zh 1397→**1398**、en 1395→**1396**；未改存储键、路由、事件。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（1665.1 KB）；`node test/client-build.test.mjs` → 0；`.dsh-scratch/split-session-reuse-test.mjs` → `SPLIT SESSION REUSE OK`（新增 fresh 跳过重开、按钮接线、中英文案、章节仍排除拆分 id 四组断言；顺带把两条构建产物引号断言改成兼容写法）；`scripts/arch-snapshot.mjs` → 0；`check-routes` / `check-keys` / `check-deps` → 0；仓库 `test/*.mjs` 42/42 → 0。
- 风险：真机手测——同一书库连点两次「新建拆分对话」应得到两条独立会话、各自提示词都在、指针指向第二条；再点「打开拆分会话」应打开第二条；会话标题由 DSH 生成，插件不另设标题。`libBusy` 期间按钮禁用，连点仍只建一条。
- 用户可见：书库页多了一个「新建拆分对话」按钮，可以同时开多条拆分会话，不必覆盖上一条。

## 附：本批之后仍待做（更新）

- N-7（拆书命名与作用域）未开始。
- N-8②（绘制队列）、N-8⑤（量槽收敛）按上面的理由留待真机验证后另开。
- 真机验收清单见本节各条「未覆盖」；M2 的「＋答疑」验收仍未做。

## T-20261204-N7 · 拆书命名规则与改名作用域（规则层 + 硬边界；迁移类留待专项）

- 入口：书名展示 `src/host/index-source.js:45`（`NOTE_WORDS` → `splitBookTitle`）；分片前缀 `src/host/split-plan.js:101` `splitFilePrefix` 与 `tools/split_pdf.py:35` `safe_title`；章节改名 `tools/rename_chapters.py`；工作台改名 `src/host/book-rename.js:177`。
- 原因（交接 N-7 的四条用户要求）：
  - 《拓扑学（白皮书）》里的「白皮书」原来被当成作者抽走，书名只剩「拓扑学」，与不带白皮书的同名书无法区分；
  - 分片前缀与章节标题在 40 字处硬截断，长书名的 上/下/白皮书/卷/作者 会被截掉；
  - `book-rename.js` 对 `_产出` 产物用 `startsWith(stem)` 无 `_` 边界，`拓扑学` 会吃掉 `拓扑学白皮书_*` 的产物；
  - `rename_chapters.py` 对传入目录不做归属校验，映射一旦指错目录就会给别的书套前缀。
- 修复：
  - `NOTE_WORDS` 增加 `白皮书|蓝皮书`：这两类版本名留在书名里，不再当作者；真正的作者括号（如 `（J-P.Serre）`）仍照旧抽成作者字段。
  - 前缀/标题上限 40 → **80**，且只在超长时截断并用 `…` 标记；清洗仍然只删空白与路径非法字符（`\ / : * ? " < > |`、换行、制表、`_` 分隔符），不删词。JS `splitFilePrefix` 与 Python `safe_title` 镜像同一规则。
  - `rename_chapters.py` 新增 `same_book()`：书目录名必须等于映射的 `book` 或以 `<book>-` 开头（拆分器的「另一个目录」），否则打印原因并 exit 1，一个文件都不动；`target_name()` 把整条文件名（含 `.pdf`）控制在 80 字符内，页码后缀永远保留。
  - `book-rename.js` 的产物匹配改成 `${layout.stem}_`，`拓扑学` 不再匹配 `拓扑学白皮书_*`。
- 未做（本单元明确留下，均涉及真实书库数据，需单独会话 + 用户在场）：
  - `src/host/routes/trash.js` 的前缀匹配仍取首个候选（没有 `_`/`-` 边界、没有“唯一才应用”），恢复回收站时同名前缀书可能选错；
  - `src/host/book-ids.js` 的书 id 修复仍读全库台账投票并搬 sidecar 目录（现有测试只覆盖纯函数与假数据），真实库上跑之前应加“本次只处理这些书”的 scope 与 dry-run 报告；
  - **安装副本未同步**：`<库根>\工具\rename_chapters.py` 仍是 2026-11-27 版（SHA-256 与仓库不同）；拆书对话实际跑的是它。写这个目录超出本次会话的工作区写权限，且属于对真实书库的部署动作，需用户明确确认后同步（复制仓库新版即可，参数与 mapping 格式未变）。
  - 「改名一本后其它书目录/索引/会话标题零变化」的真机验证未做（要有真实书库的可回滚副本）。
- 契约：无路由 / locale / 存储键变化；文件命名规则变化只影响**新生成**的分片/改名产物，已有文件不改名、索引不重算。
- 验证：新增 `.dsh-scratch/naming-rules-test.mjs` → `NAMING RULES OK (15 checks)`（白皮书/蓝皮书/上/卷/作者/版次 7 条展示规则、前缀保留与 80 截断 4 条、`_` 边界与两个 Python 规则 4 条）；新增 `.dsh-scratch/rename-guard-test.py` → `RENAME GUARD OK (7 checks)`（异书目录 exit 1 且不动文件、本书目录 dry-run 正常、80 字符含页码后缀、dry-run 零改名）；仓库 `test/split-plan.test.mjs` **56 checks** → 0（更新 40→80 断言并新增区分词断言）；仓库 `test/*.mjs` 42/42 → 0；`scripts/arch-snapshot.mjs` → 0；`scripts/check-routes.mjs` → 0。
- 风险：`splitFilePrefix` 从 40 变 80 后，同一本长书名书再次拆分出的文件名前缀会和旧文件不同（目录不变，catalog 仍按 `_cNN_` 解析；旧文件不会被自动改名）。`rename_chapters.py` 的归属校验偏保守：若书目录名与 mapping 的 book 完全无关（例如手工改过目录名），会拒绝执行并提示，而不是猜。Python 侧与 JS 侧上限口径略有差异（JS 限前缀 80 字，Python 限整条文件名 80 字符），两者都只会更短、不会产生非法名。
- 用户可见草稿：书名里的「白皮书 / 蓝皮书 / 上册 / 第一卷」不会再被当成作者或截掉；长书名最多 80 字才截断；工作台改书 id 不会再误改名称相近的另一本书的产物；拆书脚本事先确认目录属于这本书，指错目录会直接拒绝。

## T-20261204-N8b · N-8 收尾：绘制队列与停滚扫描收敛（②⑤）

- 入口：新增 `src/client/features/reader/paint-queue.js`；`src/client/features/reader/page.js:121` 的绘制 effect 改走队列；`src/client/features/reader/reader.js:2181` 的停滚落点扫描。
- 原因（交接 N-8 次因，已复现级描述）：① 每个页槽的 effect 一挂上就立刻 `page.render()`，快速滚动时 5–9 张 canvas 同时渲染，当前页的帧被排在后面；② 停滚后一次扫描 **全部已挂载槽（最多 25）** 的 `getBoundingClientRect()`，只为找视口顶边所在页，其中大部分读数无用。
- 修复：
  - **② 串行绘制**：`createPaintQueue(schedule)` 单飞队列——等待一个动画帧后再选题（同一滚动 tick 内挂载的页都来得及入队），按「离当前页的距离」升序取，一次只跑一个 `render`，两个 job 之间让出一帧；取消的 job 直接从队列摘掉，job 抛错被吞掉且不阻塞后续。`page.js` 的绘制 effect 变成 `pagePaintQueue.push({priority: distance, run})`，cleanup 同时取消队列项与 render task。
  - **⑤ 扫描收敛**：槽位按页码排序后顺序扫描，遇到第一个顶边低于视口顶边的槽立即 `break`；典型情况只量 1–2 个槽而不是 25 个。全部在顶边之上时仍回落到最上面的已挂载页（原兜底不变）。
- 契约：无路由 / locale / 存储键 / 事件变化；队列是客户端内部模块。
- 验证：新增仓库测试 `test/paint-queue.test.mjs` → **14 checks**（按优先级出队、同一时刻只有 1 个在跑、取消排队 job 不跑也不卡、抛错 job 不阻塞、dispose 丢弃待跑 job、无注入 scheduler 时默认帧/timer 可跑、非法 job 返回 null）；仓库 `test/*.mjs` **44/44** → 0；`test/client-modules.test.mjs` 9 条 → 0（新模块无未声明引用）；`node scripts/build-client.mjs --out client.js` → 0（**1668.2 KB**）；`test/client-build.test.mjs` → 0；`.dsh-scratch/reader-smooth-test.mjs` 扩到 **12 checks** → 0（队列接线、距离优先、break、按页码排序）；`.dsh-scratch/continuous-preload-test.mjs` → `CONTINUOUS PRELOAD OK`；`scripts/arch-snapshot.mjs` → 0。
- 风险 / 未覆盖：**仍需真机滚动验收**——队列让首屏第一页多等一帧（约 16ms），换来快速滚动时当前页不被离线页抢帧；若某页的 `render.promise` 永不 settle，队列会停在那一个 job（pdf.js 正常路径总会 resolve/reject，本轮没有加超时兜底，避免超时后两个 render 重叠写同一 canvas）。主阅读器与右栏若同时连续模式，共用一个 painter（互不抢占但有先后）。真机重点：连续模式快速滚 30 页无白页、当前页优先清晰、往回滚不闪；单页模式切页仍只画当前页。
- 用户可见草稿：快速滚动时页面按“离你最近的那页优先”一张一张画，不再几页同时抢渲染；停滚后只量需要的槽位，长章节翻页更跟手。

## T-20261204-N7b · 回收站按书 id 定位改为“精确/边界/唯一”，并复核书 id 迁移

- 入口：新增 `src/host/book-match.js` `pickBookName()`；用于 `src/host/routes/trash.js:114-153` 的分片目录与整本 PDF 查找（删除/恢复书时的 id 解析）。
- 原因：原逻辑 `entry.name === book || book.startsWith(entry.name) || entry.name.startsWith(book)` 取**第一个**匹配。删除 `拓扑学白皮书` 时，若磁盘上同时有 `拓扑学` 文件夹，`book.startsWith(entry.name)` 会把 `拓扑学` 送进回收站——删错书。
- 修复：精确同名优先；否则只接受带分隔符的 `<book>_…` / `<book>-…`（以及反向 `book` 以 `<entry>_/-` 开头），并且必须**恰好一个**候选；歧义或零候选返回空，路由照原样报 404，不猜。
- 复核未改：`src/host/book-ids.js` 的旧台账投票读的是**本库** `缓存/重命名记录`、映射键是旧目录名、`settleMapping` 已要求“新 id 存在且旧 id 不存在且候选唯一”，跨书误搬的前提不成立；真实库执行仍建议先备份（该入口本来就会写 `backup/`）。本轮不为它加 scope，避免在没有真实样本时引入新行为。
- 契约：无路由形状 / 存储键变化；`/trash-book` 在“歧义前缀”场景由“猜一个”改为 404（有意收紧）。
- 验证：新增仓库测试 `test/book-match.test.mjs` → **10 checks**（精确优先、`-2` 后缀、`拓扑学` ≠ `拓扑学白皮书`、歧义拒绝、反向边界、空值/无候选）；扩展 `test/book-rename.test.mjs` → **33 checks**（新增同名书反例：改 `拓扑学` 后 `拓扑学白皮书` 的章节文件、`_产出` 译文、`.pdfdesk` 标注零变化；改整本 `代数` 不带走 `_产出/代数笔记_translated.pdf`）；仓库 `test/*.mjs` **44/44** → 0；`.dsh-scratch/routes-e2e-test.mjs` → `ROUTES E2E OK`；`.dsh-scratch/host-test.mjs` → 0；`check-keys` → 0；`scripts/arch-snapshot.mjs` / `check-routes.mjs` → 0。
- 风险 / 未覆盖：文件夹名与 book id 只差空白/标点（没有 `_`/`-` 分隔）的历史书，删除/恢复会改为 404 而不是猜——这是安全取向；真机上若要处理这类书，先在工作台把目录改成带 `-2` 的形式。真实回收站数据未在本次会话操作。
- 用户可见草稿：删除或恢复同名相近的书时，不再可能把另一本书送进回收站；找不到唯一对应时会明确报“找不到”，而不是猜一个。

## 附：本批之后仍待做（最终）

- **安装副本同步**（需用户确认 + 工作区外写权限）：`<库根>\工具\rename_chapters.py` 仍是 2026-11-27 版，拆书对话实际跑它。
- **真机手测**（重启 DSH）：N-3 清缓存后按段落重建；N-1/N-2 重翻或重建后看叠加层；N-8 ↑↓、连续滚动、单页切页；N-4 疑问跳转首条消息；N-5 工作区面板；N-6 两条拆分会话；N-7 改名一本后其它书零变化。
- 上一刀 M2 的「＋答疑」验收（新会话有 `read`/`pwsh`、在书库工作区分组）仍未做。
- 书 id 迁移（`book-ids.js`）未在真实库上执行；执行前先备份，按现有“唯一候选”规则跑一次报告再确认。

## T-20261204-R1 · 「按段落重建」Typst 崩溃：`\bar` 与反斜杠兜底

- 入口：叠加层渲染 `tools/md2overlay_typst.py` 的公式兜底（`:72` `escape_typst`）；LaTeX 映射 `tools/latex_to_typst.py:162` `ACCENT_COMMANDS`。
- 原因（用户 2026-12-04 真机报错）：
  1. `\bar` 没有映射，`convert_latex` 返回失败；失败分支把源码原样放进红色 `#text(...)`；
  2. `escape_typst` 把反斜杠写成 `#sym.backslash`，紧跟字母时被 Typst 解析成标识符 `backslashbar` →
     `error: module sym does not contain backslashbar`，整页编译失败。realign 因此中断，已译好的 c02 第 1 页也一直退回整页重排（`overlayReflowPages:[1]`）。
- 修复：`\bar` 映射为 Typst `overline(...)`（`accent(...)` 会被转换器按未知多字母名拆成 `a c c e n t`，实测后弃用）；`escape_typst` 改用 `\\` 输出字面反斜杠，不再拼出 `#sym.backslash…`。
- 契约：无；只影响 overlay 渲染结果。
- 验证：`.dsh-scratch/overlay-typst-source-test.py` → **9 checks**（新增 `\bar`→`overline(z)`、含 `\bar`+未知命令的页能编译、兜底保留字面 `\bar`、仍写出 layout）；用户真实 c02 `page-001.blocks.json`（含 `\bar{z}`）用新脚本重跑 → 12 行 layout、最大基线偏差 **0.01pt**（此前该页无 layout、整页 reflow）；`translate-job-typst-test` → 26 行 layout、基线 0.01pt；`overlay-real-pages` / `overlay-baseline` 仍 0。
- 风险 / 未覆盖：已存在的 `*_overlay.pdf` 不会自动变好，需要用户重新点「按段落重建」（Python 脚本随用随读，不用重启）；`\bar` 用 overline 视觉上比 LaTeX 的窄横线略宽，属可接受的等价映射。
- 用户可见：按段落重建不再因 `\bar{z}` 之类公式崩溃；第 1 页会按块对齐而不是整页重排。

## T-20261204-R2 · 翻译慢 / 未按块：降推理、并发 4、提示词收紧

- 入口：Host 翻译通道 `index.js` `aiTranslate()`；章节任务 `src/host/translate-job.js` 的 `CONCURRENCY`；块提示词 `src/host/translate-blocks.js` `promptFor()`。
- 原因（用户 2026-12-04 反馈 “翻译速度太慢、太容易出现未按块翻译”）：
  - 真机任务 `tr-mx8ikqma`：15 页耗时约 10 分钟，usage 输出 **191,907 tokens**（约 12.8k/页），说明每页都付了完整思考预算；翻译本身是转写任务，不需要长推理；
  - 并发只有 3；
  - 块提示词没有“每个 id 必须出现”的强约束，模型会漏块，缺块页退回整页翻译（不是按块）。
- 修复：
  - `aiTranslate` 读取 `resolveModelInfo().reasoning.efforts`，若有 `minimal/low/none/off` 中最便宜的一档就随 `llm.stream` 传入；模型不声明推理能力时不传（避免未支持 effort 被拒绝）。翻译质量不受模型默认推理策略影响，速度/成本按模型能力下降。
  - `CONCURRENCY` 3 → **4**（15 页从 5 批变 4 批；失败重试逻辑不变）。
  - 块提示词明确：每个 id 恰好出现一次、公式/数字/页码也不许省略、只返回 JSON 对象、无代码围栏/解释/额外键，并给出一行 JSON 形状示例。
- 契约：`llm.stream` 仅新增可选 `reasoningEffort`；任务记录、缓存键、产物、路由形状均未变。
- 验证：`.dsh-scratch/ai-translate-wiring-test.mjs` → **14 checks**（新增“使用最便宜推理档 low”与“无 reasoning 元数据时不传”）；`translate-ai-route-test` → 26 条 + 1 SKIP（/blocks 需 PyMuPDF spawn）；`translate-job-typst-test` → 全过；仓库 `test/*.mjs` 44/44 → 0；`arch-snapshot` / `check-routes` / `check-keys` / `check-deps` → 0。
- 风险 / 未覆盖：实际提速取决于该模型是否声明 `low/minimal`——`deepseek-v4.1-flash` 若只声明 `high` 则不会变；真机需重启 DSH 后重翻一章观察耗时与块覆盖率；并发 4 在弱网络/供应商限流下可能触发 429，失败页仍按原逻辑记入 `blockErrors` 并重试。
- 用户可见：整章翻译不再每页做长思考，页数多的章节更快；每页提示模型不许漏块，叠加层缺块/整页重排会减少。

## T-20261204-R3 · 叠加层排版：右边界、公式独占行、块重叠与重建错位

- 入口：`tools/overlay_layout.py` `room_right`；新增 `tools/block_merge.py`；`tools/pdf_blocks.py` 块顺序与合并；`tools/md2overlay_typst.py` 的混合公式与纵向重排；`tools/realign_overlay.py` 的按块重建。
- 原因（用户 2026-12-04 反馈 “还是顶到最右边、公式换行糟糕、重叠；当前段落块应包含所有译文”）：
  1. `room_right()` 默认把可用右边界放到页宽 **98.5%**，译文段落因此越过原书右边界、贴到页面最右（实测 c02 多数行的 `box` 右边缘到 0.985）。
  2. PyMuPDF 会把一个印刷段落拆成两个**上下重叠**的块（行尾公式自成一格）。两段译文各按自己的位置排版，就互相压住、下段被裁；c02 p2 的 `b-0002-11`/`b-0002-12` 是原样。
  3. `$$公式$$ 后接正文` 被包进 `par(...)`，Typst 会丢掉块级公式或把它排成行内，出现“公式挤在一行、正文从公式右边接写”。
  4. 降到 9pt 下限仍放不下的块会直接溢出到下一块；`realign_overlay.py` 又按“页 md 段落序号 = 块序号”配对，而 PyMuPDF 的块顺序会把 `Then:` 之类的行排到最后，造成整页后半段错位（c02 p4 重排后文字堆在一起）。
- 修复：
  - `room_right` 改为**沿用原块的打印右边界**（只对同行邻块再收窄，`0.97` 仅防止 bbox 越页）；译文回到原书版心。
  - 新增 `block_merge.merge_overlapping_blocks()`：同列、竖向重叠 ≥30% 小高度、横向重叠 ≥15% 小宽度的块合并为一段（合并 bbox/text/md/首基线）。`pdf_blocks`（新翻译与 realign）和 `md2overlay_typst`（旧缓存重建）都调用。
  - `pdf_blocks` 在分配 id 前**按阅读顺序 (y, x) 排序**，避免 `Then:` 这类后收集的块排在页尾。
  - 混合公式走 `mixed_display_content()`：`$$…$$` 作为块级公式独占一行，前后正文各自 `par`，不再塞进一个 `par`。
  - 纵向重排：测完后若块高于可用空间，保留其实际高度并把后续块整体下移（2pt 间距，受页面下边距封顶）；layout 的 `target/room/box` 同步到新位置，`overflow` 不再误报。
  - `realign_overlay.py`：页面若存在 `page-NNN.blocks.json`，**直接按块译文重建**（合并+排序+原始 firstBaseline），不再拆页 md 重新配对；只有整页重排的章节仍走原来的段落配对。空译文的块回落原文，避免留洞。
- 契约：无路由/locale/存储键变化；`page-NNN.layout.json` 字段不变，`id` 仍来自块缓存（合并块保留首个 id）。
- 验证：
  - 新增 `.dsh-scratch/overlay-reflow-test.py` → **11 checks**（重叠块合并、无 dst 重叠、无 overflow、右边界 ≤0.94、溢出块下移不压下一块、显示公式独占行、真实 c02 p2 重建无重叠且 b-0002-12 已并入）。
  - `.dsh-scratch/overlay-push-test.py` 更新为合成复现 + 真实页面零推挤 → 0；`overlay-baseline` / `overlay-real-pages` / `overlay-typst-source` / `realign-test.py` 全 0。
  - 用真实 c02 15 页缓存逐页重排审计：修复前 **40 行 overflow / 56 对 box 重叠**（旧口径）→ 修复后 **0 overflow / 0 dst 重叠**；真实 `realign_overlay.py` 端到端 15/15 页，p2/p4 截图核对无重叠、无右边缘裁切、矩阵公式独占行。
  - `translate-job-typst-test` → 17 行（合并后块数减少，符合预期）、基线 0.01pt、字号 ≥9pt；仓库 `test/*.mjs` 44/44、`arch-snapshot` / `check-routes` / `py_compile` 全 0。
- 风险 / 未覆盖：
  - 纵向重排为了“不重叠”会让部分块偏离原印刷基线（首段基线仍对齐），页面上部出现的下移会累积；页面下边距不足时会按预算缩小位移，极端页仍可能轻微重叠。
  - 合并判断是几何启发式（30%/15%）；真实书里若两段本来就上下贴得很近，可能被并成一段（文字内容不丢，但段落间距变小）。
  - c02 p4 “并令:”与“则:”之间原书可能有一张**图/非文本公式**，`pdf_blocks` 取不到，译文天然缺这一段；不是排版错位。
  - 需要用户重新点「按段落重建」才会重生成 `_overlay.pdf`（Python 随用随读，不需重启）；旧 `_产出` 文件不会自动替换。
- 用户可见：叠加层回到原书版心，不再贴着页面最右；矩阵/行间公式单独成行，不再挤在正文里；同一段不会再出现两层重叠的文字；重建后的块内容完整落在自己的段落范围内。

