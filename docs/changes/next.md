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


## T-20261205-P1 · 拆书提速：一本书的章表由本地命令给出（book_intake.py）+ 会话只调它

- 现象（用户 2026-12-05 10:3x）：只新增一本书，拆分会话跑了 **10 分 25 秒**、37 步、44 次工具调用、**18.3 万输入 token**、31.6 万字符工具输出；其中前 5 条输出 21.8 万字符全是整库扫描（全库审计脚本 5.0 万、逐本 resolve 4.7 万、读每个整本的书签 4.0 万、dump 每页对象 3.8 万、列 500+ 文件名 3.2 万）。做完《初等数论》还不停，又去分析了 Korner 傅里叶。
- 根因：工具里**没有一条命令**能回答「这本书的分片该叫什么」；`pdfkit.py` 只有 info/text/split/lookup 等，`auto_chapters.py` 走的是整本上传问模型。会话只能列全库、读工具源码、现写审计脚本。另有两条环境坑把时间放大：本机没装 poppler（`pdfinfo/pdftotext/pdftoppm/pdftocairo` 全缺，`pdfkit` 的 info/text/render/sheet/find/split 实际不可用）、`rename_chapters.py` 把回滚表写死到不存在的 `D:\数学书库`。
- 修复：
  - 新增 `tools/book_intake.py`（约 820 行，纯本地）：整本**书签目录** + 片文件名页码范围对齐出章表；无书签时读 c00 前 3 页文字层；都没有就 `source=none` 明说「需要人看」，不猜。`--pending` 只列未命名/没 cNN/章表过期的书（按片 mtime 倒序）；`--apply` 写 `缓存\章表\章表_<id>.json`（旧位置 `缓存\章表_<id>.json` 也算已存在，不重复写）；`--rename` 调 `rename_chapters.py`（默认 dry-run，`--yes` 才改）。双后端（pypdf / PyMuPDF），**不依赖 poppler**；整本 PDF 从 `拆分清单.json` 的 `input` 找（文件搬过家就按文件名在 `整本\`/`书库\<分类>\` 里找一次），再退到 `整本\`、库根、`分片\` 散装、`缓存\_sources.txt`。
  - `tools/pdfkit.py`：`pdf_pages()` 在没装 poppler 时退回 pypdf / PyMuPDF 数页，`cmd_info` 的 `pdfinfo` 元数据缺省为空 —— `info` / `resolve` / `lookup` 恢复可用（本机实测 `resolve` 不再 `actual_pages: null`）。
  - `tools/rename_chapters.py`：回滚表目录改为 `Path(__file__).parent.parent`（即库根），写死 `D:\数学书库` 只作兜底。
  - `src/host/toolkit.js`：`TOOLKIT_FILES` 增加 `book_intake.py`，下次「新建拆分对话」自动装进 `<库>\工具\`。
  - `src/client/shared/locale.js`：中英 `splitPrompt` 换成「只做一本 → 先跑 `--pending` → 只对这一本跑 intake → ok 就 `--apply --rename --yes`」+ 三条硬规则（不列其它书、不写临时脚本、不探测 pip/poppler/解释器；一本书 ≤6 次调用）。占位符仍只有 `{dir}`，未改 key、未加参数。
- 契约：无路由、无 localStorage、无事件名、无存储键变化；`索引.json` schema 未动；章表仍是 `缓存\章表\` 下的 JSON（`rename_chapters.py` 现成格式）。
- 验证：
  - `.dsh-scratch/test-book_intake.py` → **15 checks 全过**（书签对齐 4 行/c00/c01/c02/c90、前置与尾部合并、`--apply` 落盘、`--pending` 认出「未命名」、改名后目录靠 `拆分清单.json` 仍能对齐、无书签时 `source=none` + `scan=true` 且 exit 2）。
  - 真库只读实测：《初等数论》16 片 → `证据=outline 置信=1.00`，**253 ms**，16 行与人工章表结构逐行一致；《华师数分上》16 片同样 outline（c00 前置合并、c99 索引），`--apply` 正确拒绝覆盖已有章表（exit 2）；`--pending --library` 全库 **0.12 s**（当前 0 本待办）。
  - 仓库守门：`node --check`（client.js / index.js / src/host 全部）0；`scripts/arch-snapshot.mjs` 0（routes=110 source=modules prefix=2 zh=1398 en=1396 localStorage=50 endpoints=95，**零 diff**）；`scripts/check-routes.mjs` 0；`test/client-build.test.mjs` 16 checks 0；`test/*.test.mjs` 其余 8 个（client-modules / hook-bindings / shelf-actions / settings-tabs / events / figure-types / tools / shelf-tree / stores）全 0。
- 风险 / 未覆盖：
  - **扫描件且没有书签**的书仍然要人看图：intake 只会报 `证据=none / scan=true` 并停下（这一步省掉的是「整库审计」，不是「看图」）。下一步可加 `--heads`（用带 PyMuPDF 的解释器把每片第 1 页渲成 PNG 供模型比对），本轮未做。
  - 「整本」候选靠 `拆分清单.json` 与文件名打分；两本书名字都不像、页数又恰好相等时理论上可能选错，故只在「末页相等或名字有交集或来自拆清单」时才采纳（自测第 5 例专门覆盖了这个假阳性）。
  - 客户端与 Host 改动**需重启 DSH** 才生效；重启后要**点「新建拆分对话」**（不是「打开拆分会话」）才会装新工具、拿到新提示词 —— 旧会话里的提示词是写死的，不会更新。
  - 中英提示词是行为约束，不是硬闸：模型仍可能不照做，但 `--pending` 的第一条就是「0 本 → 停下」，比原来的「自由发挥」收敛得多。
- 用户可读草稿：拆书不再全库扫一遍。新增的 `book_intake.py` 直接读书签目录、和已切好的页范围对一遍，一本约 0.3 秒出章表；拆分会话改成「只做一本、先问待办、只调这一条命令」。另外修好了没装 poppler 时 `info/resolve/lookup` 不可用、以及改名回滚表写死盘符两个老坑。

### 2026-12-05 追加：三处工具缺失（交接自拆分会话的收尾报告）

- 拆分会话报告里点名的三项，本轮一并处理：① poppler 全缺 → `pdfkit` 的页数读取改双后端（`text/render/sheet/find/split` 仍需 poppler，已写进 `pdfkit.py` 文档与 README）；② `rename_chapters.py` 回滚表写死 `D:\数学书库` → 改库根；③ 没有「读目录 → 章表」的命令 → `book_intake.py`。
- 未处理：`auto_chapters.py` 仍依赖 `dsfile.mjs`（整本上传、要 API），本轮不动；它现在只作为「intake 报 none 且用户同意花钱」的备选。

### 2026-12-05 追加（二）：扫描件也必须能走完 —— 对照图分张 + 「停下问人」的判定

- 用户追加要求：`扫描件 + 没有书签` 也要能进行；章首不一定在片首；片很多时不能糊成一张；实在定不了时**不要空转**，要问用户「是否有误 / 要不要再花 token」。
- 复现/取证：`Algebra_Lang`（25 片，1-bit TIFF 扫描、无书签）—— 只看每片第 1 页会漏章；`c00` 的 p1/p2 是封面与版权，目录在 p11–p16，只看前两页只会看到封面（截图核对）。
- 修复（都在 `tools/book_intake.py`）：
  - `--heads` 改为**两张东西**：`<书>-toc.png`（c00 均匀取样最多 6 页，偏后 60%，因为目录通常在序言之后）+ `<书>-NN.png` 胶片（每片前 `--heads-window` 页，默认 4；每张 `--heads-per-sheet` 片，默认 6，**片多自动分张**）。
  - 取图走 `part_thumbs()`：一个 PDF 只解析一次（原来按页各开一次，25 片 × 4 页要 15 s）；四个线程并行解码 + JPEG `draft()` 降采样 → 实测 25 片 **8–9 s**；1-bit TIFF 无法 draft，这部分是硬成本。
  - **每一步都给结论**：结果里新增 `next: {verdict, why, costTokens, do}`，`verdict` 只有三种 —— `auto`（书签对齐，直接改）/ `scan-read`（看对照图，给出约多少 token）/ `ask-user`（页码断档、目录页也取不到图、>30% 格子没图、没把握 → 停下问人，`costTokens=0`）。文本输出最后两行固定是「建议：…」与「下一步：…」。
  - `--map` 从「只校验」升级为正式入口：`validate_map()` 逐片比对（片必须一一对应、章号 cNN、章名非空/无非法字符、不重复），通过后与自动路径共用「写表 + `--rename`」；缺片/多片直接 exit 2 并列出差在哪。
- 提示词（`src/client/shared/locale.js` 中英）：第二步固定 `--heads --json`，然后**照 `next.verdict` 走**；`ask-user` 时只回三行（哪几片定不了 / 下一步花多少 / 要不要继续），等用户回答，一本书只问一次；`scan-read` 读图不计入 6 次工具调用上限。
- 验证：`.dsh-scratch/test-book_intake.py` 扩到 **29 checks 全过**（新增：扫描件出目录图 + 1 张胶片、window=4、无缺图格、8 片出 2 张、缺片的 map 被拒且提示「没有对应的行」、齐了的 map 能写表、页码断档直接 `ask-user`）；真机只读实跑 `Algebra_Lang --heads` 25 片 8.9 s，`初等数论 --heads` 仍是 `auto`（有书签不生成图）；仓库守门 `arch-snapshot` 零 diff、`check-routes` 0、`client-build` 16 checks 0、`node --check` 全 0。
- 风险 / 未覆盖：1-bit TIFF 扫描页不能靠 `draft()` 降采样，8–9 s 是这块的硬成本（`--heads-window 2` 可减半）；胶片每张约 1.5k token，25 片约 9k，`costTokens` 是按 1.5k/张的上界估计；目录页取样是启发式（后 60%），若某本书目录在 c00 最前面就会取偏 —— 但每片胶片本身带章名，仍能定名。

### 2026-12-05 追加（三）：作者名不再被悄悄丢掉

- 用户指出的问题：改名/推断书 id 时把作者括号整个删掉了，两本《高等代数》会撞成同一个 id；书架上也不显示作者。
- 修复（`tools/book_intake.py`）：
  - 新增 `split_title_author()`：目录名 → (书名, 作者)。站点名/出版社/年份 丢弃，版本与卷册（`第X版`、`第X卷`、`白皮书`）留在书名里，作者括号（中英文、多人 `潘承洞, 潘承彪`、`梁绍荣，管靖主编`）提取成 `author`。
  - 新增 `suggest_id()`：id 默认=书名；**库里已有同名书时自动改成 书名+作者短名**（`高等代数丘维声` / `高等代数谢启鸿`），`--with-author` 强制带作者，`--id` 直接指定；`idNote` 说明这次为什么这样取。
  - 章表 JSON 增加 `title` / `author` 字段（`rename_chapters.py` 忽略未知字段，不受影响），作者随章表落盘，不再只活在目录名里。
  - 修掉一个路径比较的坑：`--library` 带 `..` 时「自己」会被当成 sibling，导致每本书都被加上作者；现在两侧都先 `normcase(abspath())` 再比。
- 验证：`.dsh-scratch/test-book_intake.py` 新增第 10 组 **5 checks**（解析作者 / 单独一本不带作者 / 撞名自动带作者 / 撞名有 idNote / `--with-author` 强制），全过；真机目录名回归：`高等代数(第四版) (丘维声) (Z-Library)` → 书名「高等代数(第四版)」、作者「丘维声」；`初等数论(第三版) (潘承洞, 潘承彪)` → 作者「潘承洞, 潘承彪」；`拓扑学(白皮书)` → 作者为空、白皮书留在书名。
- 未覆盖：已经改过名、目录里没有作者的旧书（如现在的 `初等数论` 目录），作者已不可从目录名恢复；要补只能从整本 PDF/封面读，属于另一个单元。

### 2026-12-05 追加（四）：作者从封面上找（书名下面那一行），找不到就算

- 用户口径：作者写在封面上（书名下面）；拆分时顺手读出来，没有就算了。不要求改名目录、不要求额外付钱。
- 实现（`tools/book_intake.py`）：
  - `cover_author()`：读 c00 前两页（封面/扉页）的文字层，`guess_author_from_cover()` 只认 `…著 / …编著 / …主编 / …编` 这类明确标记；**译者（…译）与出版社/书店/Press 一律跳过**；`B.A.` 这类缩写去掉，中文名去空格拼成短名（`李 植` → `李植`），英文名保留空格（`Serge Lang`）。
  - 作者优先级：`--author` 指定 > 目录名括号 > 封面 > 空；`authorSource` 记录来源，文本输出多一行「书名：… 作者：…（来源：…）」。
  - 扫描件没有文字层：作者由模型看对照图的封面格读出，写进 `--map` 的 `"author"`，`--map` 会收下并落进章表（`authorSource: 章表`）。
- 真机验证：`卓里奇数分一`（封面文字层：`□ B.A.卓里奇 著` / `□ 李 植 译`）→ 作者「卓里奇（来源：封面）」，译者不采纳；`初等数论`（扫描）→ 作者未识别，不影响出章表。
- 验证：`.dsh-scratch/test-book_intake.py` 新增第 11 组 5 checks（`B.A.卓里奇 著`→卓里奇、`丘维声 著`→丘维声、`张三 译`→空、出版社行→空、`Serge Lang 著`→Serge Lang），全过；`arch-snapshot` 零 diff、`client-build` 16 checks 0、`py_compile` 0。
- 未覆盖：文字层是乱码的扫描/OCR 件（如《概率论》那类 CID 字体）读不出作者，只能走视觉——现在 `--heads` 的目录图第一格就是封面，模型能看到，但要不要把「读封面作者」写成固定指令，等用户确认后再加。

### 2026-12-05 追加（五）：书库封面上的作者行（不打印「PDF」占位，长名不切断）

- 界面：只改**书库首页 → 书籍封面**这一屏的封面文字层（canvas）。用户口径：作者不一定有，常规渠道没有就不标记；有的话在封面上要好看。
- 问题（代码定位 `src/client/features/shelf/cover.js`）：
  1. `context.fillText(String(meta.author || 'PDF').slice(0, 18), …)` —— 没有作者时封面上直接印 **PDF** 三个字母，书库里一半书看起来像坏图；
  2. 有作者时硬切 18 个字符、没有省略号，`梁绍荣，管靖主编,梁绍荣…` 这类会被拦腰截断；
  3. 作者固定 15px，宽度只按字数估，长作者名可能顶到封面边缘（360 宽的卡）。
- 改法（单文件，约 30 行，无 DOM / 状态 / 颜色变更）：
  - 新增 `coverAuthorLine(text, context, maxWidth)`：空作者返回 `null`（**什么都不画**）；否则 15px → 13px 依次试排，仍超宽就在字符边界加省略号；
  - 调用处改为 `authorLine === null ? 不画 : 画`；无作者时强调线从 `+50` 收到 `+36`，标题块下面不留一条空缝。
- 同步（拆书工具，非 UI）：`tools/book_intake.py` 无作者时不再打印「作者：（未识别）」，只在真读到作者时打一行「作者：X（来源：…）」。
- 验证：`node --check client.js` 0；`arch-snapshot` 零 diff（routes=110/zh=1398/en=1396/localStorage=50/endpoints=95）；`test/client-build.test.mjs` 16 checks 0；工作区 `check-keys` / `check-deps` / `release-guard-test` 全 0；无浏览器逻辑校验 `.dsh-scratch/cover-author-check.mjs` **4/4**（空作者→null、短名 15px、中文长名 15px、超长作者 13px+省略号）。
- 未覆盖：**本会话沙箱起不了 Edge**（`launchEdge` 报 devtools 端点未就绪，spawn 被拒），所以按 design-system 要求的 6 张截图没做出来；需要重启后在书库首页看三件事：(1) 无作者的书封面上不再有「PDF」；(2) 三本以上的长作者名不被切断、不顶边；(3) 有/无作者的书并排时，标题与细线的间距看起来一致。

### 2026-12-05 追加（六）：封面作者行收口（16px / 留白 112px）+ 截图证据

- 用户授权跑沙箱后补上了截图：`.dsh-scratch/tester-u1/covers-author-{1280,1600,1920}.png`（headless Edge + 真 `paintContentCover()`，mock 五本书：三本有作者、两本无作者）。
- 依据截图又收了两处：
  1. 作者 15px → **16px**（标题 42px 之下不再显得像注释），超宽时仍降到 13px + 省略号；
  2. 作者可用宽度 `width-64` → **`width-112`**：五本书里的超长作者原来几乎顶到封面左右边，现在留出约 56px 边距并正常省略。
- 截图结论：无作者的两本封面**没有作者行、也没有 PDF 占位**，强调线比有作者时高 14px；有作者的三本作者居中、16px、与标题和强调线间距一致；1280 / 1600 / 1920 三档都不溢出。
- 复跑守门：`node --check client.js` 0、`arch-snapshot` 零 diff、`client-build` 16 checks 0、`check-keys` / `check-deps` / `release-guard-test` 全 0、无浏览器逻辑校验 `cover-author-check.mjs` 4/4（16px 档）。
- 说明：前一条追加写的「沙箱起不了 Edge、没有截图」已作废，以本条为准；Edge 用完通过 CDP `Browser.close` 关掉，没有留在后台。

### 2026-12-05 追加（七）：按拆分会话规则做了一次真实重命名 + 修掉节级书签被当章名的坑

- 用户授权（2026-12-05 11:5x）：「可以按照拆分会话的原则进行一次重命名」，我仍是 programmer。
- 重命名（本机书库 `D:\长期文件\数学文件拆分稿`，已留回滚表）：
  - `分片\Korner傅里叶` → `分片\傅里叶分析（Körner）`，8 个分片前缀同步改成 `傅里叶分析（Körner）_cNN_…`；
  - `缓存\章表_Korner傅里叶.json` → `章表_傅里叶分析（Körner）.json`，`book` 字段同步；
  - 回滚表：`缓存\重命名记录\20261205-115335-Korner傅里叶.json`；该书无 `产物\`、无 `.pdfdesk\cache\`，所以没有会话/产物需要迁移。
  - 验证：`index-source.parseChapterFile("傅里叶分析（Körner）_c01_第一部分_傅里叶级数_p016-091.pdf")` → `{short:"傅里叶分析（Körner）", code:"c01", title:"第一部分 傅里叶级数", pages:"16-91"}`；`splitBookTitle("傅里叶分析（Körner）")` → `{title:"傅里叶分析", author:"Körner"}`（书库封面靠这两个字段显示书名与作者）。
- 修 bug（真机 dogfooding 抓到）：Korner 整本 PDF 的书签是**节级**的（`01.0_pp_i_iv_Frontmatter`、`06.0_pp_1_2_Fourier_Series`），原来 `intake` 会把它们对到片起点上（置信 0.88）并准备当章名，等于把「第一部分 傅里叶级数」写成 `06.0_pp_1_2_Fourier_Series`。现在 `usable_outline()` 丢掉节级条目（`^\d+(\.\d+)*[_ .、]` / `_pp_` / `pp 12` / 纯罗马数字），该书的结论变成 `证据=none`（诚实），《初等数论》《华师数分上》仍是 1.00 不受影响。
- 验证：`.dsh-scratch/test-book_intake.py` 新增第 12 组 6 checks（5 条节级判定 + 节号书不能走 outline），全套通过；真库回归 `傅里叶分析（Körner）`→none、`初等数论`→outline 1.00、`华师数分上`→outline 1.00。
- 未覆盖：改名后**这本书的旧会话**（如果有）会按旧书 id 找不到；本轮已确认无产物/无会话缓存。另：封面只在浏览器绘制，`client.js` 改动需要刷新页面（应用 11:46 启动、bundle 11:41 构建，属新版本）。

### 2026-12-05 追加（八）：没有配方可用的书也有「书名 + 作者」封面（不再只显示首字母）

- 用户拍板（「嗯」）：大书/取不到页面的书，封面也要显示书名与作者。
- 原因：`paintContentCover()` 需要先抽到一页可用的配方（句子、纸色、强调色）；大 PDF 或读不出页面的书抽不到 → 之前退回 `.md-cover` 的「首字母 + 渐变」占位，字永远不变，这就是「大一些的书就没有用」。
- 新增 `paintPlainCover(meta, host)`（`src/client/features/shelf/cover.js`）：
  - 背景 = `.md-cover` 同一套主题（`--dsw-alias-bg-layer-2` 打底 + `--dsw-alias-brand-primary` 10% 斜向渐变），颜色全部 `getComputedStyle` 读取，**没有新增硬编码色值**；取不到 token 时才有中性兜底；
  - 文字块与内容封面完全同构：标题 42/36px 居中、作者经 `coverAuthorLine()` 适配（16→13px + 省略号）、强调短线；**没有作者就不画作者行**，短线相应上移；
  - 只在 `requestContentCover()` 返回 `null` 时使用（内容封面优先），并且用 `holderRef.current` 当取色宿主。
- 验证（headless Edge + 真 `paintPlainCover`，新增两本「无配方」书）：`.dsh-scratch/tester-u1/covers-author-{1280,1600,1920}.png` 右侧两本 —— `高等代数学`（无作者：只有标题，无作者行）、`实变函数论 / 侯友良 王茂发`（有作者）；与左侧五本内容封面同一套标题/作者/短线节奏，纸色明显更近（把 0.16 的渐变洗成 0.10 后重截）。
- 守门：`node --check client.js` 0、`arch-snapshot` 零 diff、`client-build` 16 checks 0、`check-keys` / `check-deps` / `release-guard-test` 全 0；截图用的 Edge 已 `Browser.close` 关闭。
- 未覆盖：纯文字封面不进 `contentCoverCache`，每次进视口会重画一次（约 1–2 ms，未测出卡顿）；如果后续觉得费，可加一个 `book.id` 维度的内存缓存。

### 2026-12-05 追加（九）：「随机刷新」对没有页面配方的书不再是空操作

- 现象（用户）：「书名可以看见了，但是刷新封面还是没有用」。
- 根因（`src/client/features/shelf/cover.js` 的 `randomize()`）：它先 `buildCoverRecipe()`，取不到配方就直接 `return`——**不报错、不改预览、不换文字**。而「取不到配方」正是大书/读不出页面那批书，所以点按钮看着像坏的；同时 `saveStudio()` 要求 `studioRecipe !== null`，这类书的「保存」也是灰的。
- 修复：
  - `paintPlainCover(meta, host, seed)` 现在接受 seed：用 seed 轮换纸面渐变的方向（4 向）与浓度（0.08/0.12/0.18，共 12 档），所以纯文字封面点一次「随机刷新」就**看得见**变化；颜色仍全部来自主题 token；
  - `randomize()`：配方为 null 时改为「换纸面的纯文字封面」，并写入 `studioRecipe = { plain: true, seed }`，不再静默 return；
  - `openStudio()`：没有配方时也置 `{ plain: true, seed: 0 }`，于是这类书的「保存」可用——存的是 `封面/生成/<书>.jpg`，下次直接读文件；
  - 书架默认仍用 seed 0（同一本书每次进视口长得一样），只有用户点刷新才变。
- 验证：headless Edge 真 painter 截图 `.dsh-scratch/tester-u1/covers-author-{1280,1600,1920}.png`，右侧两本纯文字封面用 seed 0 与 seed 4，纸面方向/浓度明显不同；`node --check client.js` 0、`arch-snapshot` 零 diff、`client-build` 16 checks 0、`check-keys` / `check-deps` / `release-guard-test` 全 0；Edge 已关闭。
- 未覆盖：seed 只影响纸面，不换字体/排版（避免一本一个样）；「随机刷新」对有配方的书仍是换句子+纸色，行为未变。

### 2026-12-05 追加（十）：修掉「随机刷新」里的 NaN 与扫描页无变化

- 用户截图（傅里叶分析 · 封面面板）暴露了两处我自己的错：
  1. 面板底下那个 **NaN** 是我写的状态行——JS 没有 Python 的 `%` 格式化，`'… %d 句' % (n)` 直接算成 `NaN`，于是 `setStudioError(NaN)` 显示成 NaN。这也说明按钮其实**点到了、也执行了**，不是没反应。
  2. 这本书是扫描页：`coverSentences()` 返回空数组，配方里没有句子，于是每次刷新只换了采样页的纸色，肉眼几乎一样。
- 修复（`src/client/features/shelf/cover.js`）：
  - 三处 `%` 全改成字符串拼接；
  - `buildCoverRecipe()`：`sentences` 为空时**当作没有可用配方**返回 `null`（扫描页只画一张「纸 + 书名 + 作者」，不假装有内容封面）；
  - `requestContentCover()`：`localStorage` 里旧的「0 句配方」一律丢弃，不再复用；
  - `randomize()`：兜底走 `paintPlainCover(seed)`，纸面方向/浓度按 seed 换（12 档），卡片同步更新；状态行写实话——`已换一张：第 N 页 · M 句` / `这本书没有可读文字，已换一种纸面` / `读不到这本书的页面（原因），已换纸面`。
- 验证：`node --check client.js` 0；`arch-snapshot` 零 diff；`client-build` 16 checks 0；`check-keys` / `check-deps` 全 0；构建产物里已无 `已换一张：第 %d` 这类残留（脚本断言 false）。
- 未覆盖：真机点击仍要用户手测（本次截图已证明点击链路通，剩下是「变化是否可见」）。

### 2026-12-05 追加（十一）：回退「0 句就当没有封面」——先定位再改

- 用户提醒「先用第一性原理定位根因，是不是没抓取到文字」。实测（`pypdf` 读真实分片）：
  - `傅里叶分析（Körner）` c01–c99 **前 60 页文字长度中位数 = 0**，c00（前置）才有文字（中位 1066 字）——正文是**扫描件，没有文字层**；
  - c04 第 59 页抽出 **0 字**；该页整页位图平均色 **rgb(244,244,244)**，即灰度扫描。
  - 所以封面没有句子是**数据本身如此**，不是抓取逻辑坏了；旧封面的“颜色”来自 `analyzeCoverImage()` 对这一页位图的取色（纸/墨/强调色），与句子无关。
- 我的错：上一轮把「0 句」当成「没有可用配方」返回 `null`，把按页取色的封面换成了纯色渐变 → 用户看到「颜色丢了」。**已回退**：
  - `buildCoverRecipe()` 重新返回带空 `sentences` 的配方；
  - 缓存里 0 句的配方不再丢弃；
  - `paintContentCover()`：0 句时只在页面纸色上叠一层 **10% 的 accent 暖色渐变**，方向按 seed 转（4 向），让「随机刷新」看得见，纸色本身不变；
  - `paintPlainCover()` 只留给**根本没有 PDF** 的书。
- 同时修：状态行 `NaN`、面板 meta `undefined · p.undefined`（纯文字封面显示「纸面封面」）。
- 验证：构建产物断言「0 句不再 return null」为 true、`drawnSentences` / `warm.addColorStop` 均在；`node --check client.js` 0、`arch-snapshot` 零 diff、`client-build` 16 checks 0、`check-keys` / `check-deps` 0。
- 未覆盖：灰度扫描的纸面本就是近白（rgb 244），若要让这类封面更暖，属于美术取舍（可在纸色上叠 4–6% 暖色），等用户确认。

### 2026-12-05 追加（十二）：彻底回退封面实验，只保留必要的作者行修复

- 用户口径：「不需要（暖色），而且你也没有完全回退到之前的样子，现在看起来特别丑没有高级感；那扫描件没有文字就没有文字咯」。
- 已删除（全部是我这几轮加的实验，不是原设计）：
  - `paintPlainCover()` 整段（纯文字/纸面封面）及其在书架与「随机刷新」里的调用；
  - `paintContentCover()` 里 0 句时叠的 10% 暖色渐变；
  - 无作者时强调线上移（`+36`）的规则——回到原来的固定 `+50`；
  - `studioRecipe.plain` 的「纸面封面」提示。
- 现在 `cover.js` 相对 HEAD 只剩三处，都是用户明确要的：
  1. `coverAuthorLine()`：作者名 15px→13px 拟合、字符边界省略，**没有作者就不画**（不再打印 `PDF`）；
  2. 作者行位置、alpha 0.7、强调线 `+50`、字号 15 全部与原实现一致；
  3. `randomize()`：换页成功时把卡片一起更新并写明「第 N 页 · M 句」；扫描页写明「这一页没有文字（扫描件），只换了纸色」；取不到页面时写「取不到可用的页面」。
- 保留的事实：`傅里叶分析（Körner）` 正文是灰度扫描（前 60 页 0 字、位图平均 rgb(244,244,244)），所以它的封面本来就只有纸色 + 书名（+ 作者），这与改动前一致。
- 验证：`node --check client.js` 0；构建产物断言 `paintPlainCover` / `纸面封面` / `warm.addColorStop` 均已不存在；`arch-snapshot` 零 diff；`client-build` 16 checks 0；`check-keys` / `check-deps` / `release-guard-test` 全 0；`git diff src/client/features/shelf/cover.js` 仅 +55 行且全是上述三处。

## T-20261205-P2 · 拆书：整批四步流程 + 一次性会话 + 随插件分发的角色卡

- 用户要求（2026-12-05 12:4x）：① 拆分会话不要再把 token 花在「猜要干什么」；② 要能一次处理多本书，流程为「检测待办 → 问用户是否全处理 → 试算看是否超出预设 → 全量处理」；③ 现有「一本书 ≤6 次调用」限制太死，干不完活；④ 会话要一次性，不要「回到上一个拆分会话」；⑤ 角色要像 programmer / CI 那样有身份卡，且**别的机器装插件也能用**。
- 取证（`session-947f1aa3`，12:36–12:40）：10 步 / 3.4 万输入 token / 4.1 分钟（上一版 18.3 万）。卡点是三处工具缺陷，不是模型：
  - `--apply` 撞上旧章表就拒绝（「章表已存在」，要 `--force`），模型为此多跑两轮；
  - 第 1 片书签不在片首时给「请人确认」告警，把 `auto` 变成 `ask-user`，自相矛盾；
  - 每次第二句都带 `--heads`，即使判定是 `auto` 也生成图片。
- 工具（`tools/book_intake.py`）：
  - 新增 `--plan`（整批试算：每本 verdict / 是否看图 / 预计 token，不写文件）与 `--run`（整批执行：自动项改名、人工项跳过，逐本报告 `done/skipped/failed`）；
  - `--apply` 覆盖旧章表改为默认行为并留 `.bak`（不再靠 `--force` 卡住）；
  - 第 1 片首条书签不在片首时**不再告警**（那是封面/版权/目录），`ok` 不再被误判；
  - `--run` 在目录名 ≠ 书 id 时先改目录名（`rename_chapters.py` 要求两者相等，否则整批「不属于这本书」）。
- 会话与角色（`src/client`）：
  - `panel.js`：`startSplitSession` 一律新建，删掉「读指针 → 复用」分支（一次性会话）；
  - 角色卡 `tools/split-role.md`（身份、五条禁令、工具表、四步流程、看图流程、收尾格式），加入 `TOOLKIT_FILES`，`toolkit/install` 会复制到 `<书库>\工具\split-role.md`，**任何装插件的机器都有**；
  - `locale.splitPrompt`（中/英）改成三段：先读角色卡 → 四步流程（pending → 问用户 → plan → run）→ 一次性声明；删掉 6 次调用上限。
- 验证：
  - 真库 `--plan`：1 本待整理、0.6 s；`--run --yes`：目录 `Visual group theory (Carter N.C.) (Z-Library)` → `Visual group theory`，13 个分片改成 `_cNN_<章名>_p起-止.pdf`，章表 + `.bak` 落盘，`已完成 1 / 跳过 0 / 失败 0`；
  - `arch-snapshot` 零 diff、`check-routes` 0、`client-build` 16 checks 0、`client-modules` / `hook-bindings` 0、`check-keys` / `check-deps` 0；`test-book_intake.py` 全过；`node --check client.js` 0。
- 未做（下一步，需用户拍板）：
  - 目前角色卡是「随工具箱落盘 + 会话第一句读它」；真正「像预设会话那样」要用 DSH 的 `agentPresets.register({ id, plugins })` 注册 `pdf-split` 预设，并在 Host 侧用 `ctx.agents.create({ meta: { agentPreset }, setup })` 建会话（`src/host/base-session.js` 的 `chapterComposition()` 已有同样写法）。这会把拆分会话从「客户端建会话 + 预填提示词」改成「Host 建会话 + 预设组合」，属于契约面改动，需要单独一轮与用户确认。

### 2026-12-05 追加（十三）：拆书角色改成「随插件注入的系统提示段」

- 用户口径（2026-12-05 12:5x）：「这个角色应当是其它从插件市场上下载的用户也可用的，就像预设的会话那样」。
- 查了运行时 API：`agentPresets.register(definition)` 可用，但 `PresetDefinition.plugins` 是一串 **loader 入口**（按包名组合插件），不是一段文字；要注册一个能用的 `pdf-split` 预设，得先复制标准预设的整套入口清单，属于契约面改动。因此本轮先做**等效且低风险**的一件事：
  - 新增 `src/host/split-role.js`：`createSplitRoleSection({ toolsDir, librariesPath })` 返回一个提示段 provider —— 读 `tools/split-role.md` 与 `~/.dsh/pdfdesk/libraries.json`（各缓存 5 s），**只有当会话 cwd 位于某个书库目录（含其子目录）时**才返回角色卡，其它会话返回空串；JSON 读取容忍 BOM；
  - `index.js` 在 `apply` 里注册 `systemPrompt.section({ name: 'pdf-split-role', order: 12, text: … })`；
  - 角色卡随包分发（`tools/split-role.md`，也在 `TOOLKIT_FILES` 里复制到书库），所以**别的机器装插件后开在书库目录的会话自动带角色**；
  - 中英 `splitPrompt` 收成一行（中 140 字 / 英 234 字），只留「先 `--pending` → 问我要不要全处理 → 照角色卡四步做」。
- 验证：
  - `createSplitRoleSection` 定向单测：书库根 1968 字、子目录 1968 字、库外 0 字，且包含「拆书角色卡」；BOM 文件也能解析；
  - `node --check index.js` / `src/host/split-role.js` 0；`arch-snapshot` 零 diff（routes=110 / zh=1398 / en=1396 / localStorage=50 / endpoints=95）；`check-routes` 0；`client-build` 16 checks 0；`check-keys` / `check-deps` 0。
- 风险 / 未覆盖：
  - 空串提示段仍可能被组装进系统消息（DSH 未明确跳过空段），实际影响是几十字节；若确认会出现空段，可改成只在库内注册（需要按会话动态挂载，属下一轮）。
  - 真正的 `agentPresets.register({ id: 'pdf-split', plugins })` 仍待做：需要复制标准预设的入口清单，并把建会话从客户端挪到 Host（`ctx.agents.create({ meta: { agentPreset }, setup })`）。本轮先把「身份随插件生效」落地，避免为了预设把会话创建路径改坏。

### 2026-12-05 追加（十四）：打开 PDF 报 413 —— 单文件上限 64 MB 太低

- 现象（用户）：「打开 PDF 的提示」：`Unexpected server response (413) while retrieving PDF "dsh-app://app/pdfdesk/pdf?book=7864_几何学概论&code=c00"`。
- 定位：`7864_几何学概论.pdf` 在 `整本\`，**87.3 MB**；`src/host/pdf-source.js` 的 `MAX_PDF_BYTES = 64 MB`，`pdf-stream.js:127` 判定 `too-large`，`routes/pdf.js:171` 映射成 **413**，pdf.js 原样报出。
- 修复：
  - `MAX_PDF_BYTES` 64 MB → **256 MB**（注释写清：分片几 MB，但整本扫描件会到 80 MB 以上；路由是按 range 流式发送的，这个值只是“单个文件上限”）；
  - `routes/pdf.js` 的 413 文案改成「这个 PDF 太大了（上限 256 MB）」，不再只有一句“太大了”。
- 验证：`node --check`（pdf-source / routes/pdf / 全部 host）0；`arch-snapshot` 零 diff；`check-routes` 0；`test/tools.test.mjs` 0；`check-deps` 0。
- 风险 / 未覆盖：256 MB 的扫描件首次打开会更慢（pdf.js 仍需解析 xref、按需拉页）；真正省内存的办法还是把这本书按章拆开（`book_intake --plan/--run` 现在就能做）。要生效需**重启 DSH**（Host 改动）。

### 2026-12-05 追加（十五）：改名 WinError 5 = 短暂占用，加重试后这本已收尾

- 现象：批量 `--run --yes` 跑 `7864_几何学概论`（10 片）时，改第一个文件就 `WinError 5 拒绝访问`，会话按规则停下并回滚。
- 定位（不是权限，也不是只读）：
  - 该目录 10 个 PDF 的 Attributes 全是 `Archive`（无只读），`icacls` 显示 `Authenticated Users:(M)`；
  - 两分钟后我用 `Rename-Item` 直接改名**成功**并改回，且能 `File.Open(ReadWrite, None)` 独占打开 → 说明当时没有持久占用，是**短时间被持有**（拆分刚在 13:02:43 写完 10 个文件，杀毒/阅读器/索引器在扫）。
- 修复：`tools/rename_chapters.py` 新增 `rename_with_retry()` —— 只在 `winerror in (5, 32)` / `errno in (13, 11)` 时按 0.3s 退避重试 6 次，其它错误照旧立刻抛出；真有占用仍会失败，不会把「占用」说成「成功」。角色卡里「不重试」约束的是模型不要重复跑整条命令，工具内部的瞬时重试不属于它。
- 收尾：把更新后的 `rename_chapters.py` / `book_intake.py` / `split-role.md` 同步进 `<库>\工具\`，重跑 `--run --yes` → `已完成 1 本，跳过 0，失败 0`；10 个分片已改为 `7864_几何学概论_c00_封面_p001-011.pdf` … `c09_第9章_…_p223-237.pdf`，章表与 `.bak` 均已落盘。
- 验证：`py_compile` 0、`test-book_intake.py` 全过、`arch-snapshot` 零 diff、`check-routes` 0。

### 2026-12-05 追加（十六）：遇到「第X部分」不再硬判，改成发选项

- 用户口径（2026-12-05 13:1x）：「现在的判断还是太死板了，遇到不符合常理的情况，应当向用户发选项处理才对」；具体诉求：这本书有「第X部分」片，但只想要「第X章」。
- 取证（`7864_几何学概论`，10 片）：章号出现 2,4,5,6,7,9，缺 1、3、8，而这三个正好是「第一部分/第二部分/第三部分」——
  说明它们本来就是第 1、3、8 章，只是书签标题写成了「部分」。
- 工具（`tools/book_intake.py`）：
  - 新增 `part_chapters()` / `renumber_part_chapters()`：把「第X部分」按**缺掉的章号**依次补成第X章（补不出唯一解时不动，交给 question）；
  - 新增 `--parts renumber|keep`（默认 renumber）：保留原样时只加提示，不改名；
  - 结果里新增 `question` 字段（含 `id` / `text` / `options[].flag`）：出现「第X部分」时返回 `--parts renumber` 与 `--parts keep` 两个选项，供会话原样转给用户；
  - **顺手修了一个真 bug**：`--apply` / `--map` 仍要求 `--force` 才覆盖旧章表（上一轮会话就是卡在这），现在默认覆盖并保留 `.bak`。
- 角色卡（`tools/split-role.md`）：新增「六、拿不准就发选项，不要硬判」，列出四种固定情形（部分/章、页码断档、扫描件无文字、同名书 id），规定一次只问一个、只有“推荐”项可默认执行。
- 真机收尾（`7864_几何学概论`，已改好）：
  `c01 第1章_几何学发展概述`、`c03 第3章_欧氏几何、仿射几何与射影几何`、`c08 第8章_“大学几何”与“中学几何”`，其余 c00/c02/c04–c07/c09 不变；章表与 `.bak` 同步。
- 验证：`py_compile` 0、`test-book_intake.py` 全过（含节级书签、封面作者等 30+ 断言）、`arch-snapshot` 零 diff、`check-routes` 0；真库 `--plan` 现在报「待整理 0 本」。
- 未覆盖：「缺号补章」只在“缺的号数与部分数相等且落在已有章号之间”时成立；更复杂的书（部分里含多章）需要重切，这一条目前只给 `question`，没有自动重切。

### 2026-12-05 追加（十七）：合订本检测 + 入口去重

- 用户要求（2026-12-05 13:1x）：① 加一道检测——查到**合订本**整本书要问是否帮忙拆成分卷（明确更慢、更费 token）；② 检查拆分会话的入口，书库页「打开 / 新建」两个按钮是多余的。
- 合订本检测（`tools/book_intake.py`）：
  - `detect_omnibus(pdf)`：一级书签里有两卷以上「第X卷」，或文件名命中 `合订/合集/套装/X卷合一/X册/全N卷/上下册/Vol N`；返回证据（哪条命中、页数、卷数）；
  - `whole_books()` 扫 `整本\`，`pending_wholes()` **只报合订本**（普通整本 PDF 不打扰用户；`_translated`/`_overlay` 跳过）；
  - `--plan` / `--pending` 现在会带上它们，verdict=`ask-user`，`question.options` = ①拆成分卷（慢，约 4k token）②先不动，跳过；成本按 `2500 + 1500×卷数` 估；
  - `print_batch` 会把 `question.text` 与每个选项打印出来，会话可原样转给用户。
- 入口去重（`src/client`）：
  - 书库页拆成两个按钮（`打开拆分会话` + `新建拆分对话`）→ **只留一个**，文案改「新建拆分会话」；
  - 拆分结果弹窗「是否打开拆分会话？」→「要新建一条拆分会话吗？」（行为本来就是新建）；
  - `onSplitNew` 属性保留但不再有按钮，避免动页面 props 面。
- 真库实测 `--plan`：
  ```
  待整理 2 本：自动 0 / 看图 0 / 人工 2，预计 8000 token
    合订本  古今数学思想 (Vol - Vol4)…    ? 要拆成分卷吗？①拆成分卷（约 4000 token）②先不动
    合订本  数学：它的内容、方法和意义(全三册)…  ? 同上
  ```
- 验证：`py_compile` 0、`test-book_intake.py` 全过、`node --check client.js` 0、`arch-snapshot` 零 diff、`client-build` 16 checks 0、`check-keys` 0；工具与角色卡已同步进 `<库>\工具\`。
- 未覆盖：真正“拆卷”这一步还没做——目前只给选项；用户选①后需要再加一条命令（按一级「第X卷」书签切，`split_pdf.py --bookmarks` 已具备能力，但要先确认它对这本书的卷级书签可用）。

### 2026-12-05 追加（十八）：本会话收尾 + 交接文档

- 交接文档：`工作区根\PDF阅读插件-交接-2026-12-05-拆书提速与工作区门禁.md`（本会话交付清单、下一会话任务「工作区门禁与文案」、欠账两项、命令备忘、踩坑清单）。
- 下一会话的第一件事：按交接文档第二节做「无工作区时所有会话入口的提示」——审计结果已写在文档里（`libraries.js:371` 按钮只是变灰、`panel.js:54` 静默 return、`create.js:459` 只有错误条、`locale.js:90-92` 文案分散）。
- 本会话未做、已交接：合订本「拆成分卷」的实现、真 `agentPresets.register` 预设。

## T-20261205-W1 · 会话的工作区前置门禁与书库页工作区行

- 用户要求（2026-12-05 13:3x）：让用户选了工作区才可以新建拆分会话；所有会话相关功能都要有这样一句提示；提示要明确——书库页的「更改」很不明显。
- 现状与根因（读代码核对；交接文档里有两处要修正）：
  - 书库页按钮 `disabled: workspaceLabel === ''`（`libraries.js:371`）在点击前就把事件吞了：既没说为什么不能点，也没说去哪选；旁边的工作区行只写「工作区：未选择工作区」+「更改」（`locale:92`），像装饰。
  - `ensureWorkspaceTarget()` 本来就会主动弹选择器（`navigation.js:421`），所以章节入口不是「没反应」，而是**取消后静默**：`navigation.js:501/514` 与 `panel.js:60` 都是 `if (target === null) return`。
  - `create.js:459` 的错误条只在「已有 target、创建失败」时出现，取消选择器走不到那里；交接文档把它当成前置门禁的落点，实际不是。
- 改动（4 个代码文件 + 1 个快照）：
  - `src/client/features/shelf/libraries.js`：派生 `workspaceChosen`；工作区行改成 `.md-workspace-line` —— 已选为「名字 + 更换…」，未选为 `.md-workspace-missing` 强调条（一句原因 + 「选择工作区」）；拆分按钮不再按工作区禁用。按钮总数不变，只是把选择器按钮挪到它所改的那一行。
  - `src/client/features/sessions/navigation.js`：`ensureWorkspaceTarget` 在选择器被取消时 `showNotice(format('workspaceRequired'))`——一处覆盖拆分、章节四按钮、右栏与阅读器入口。
  - `src/client/features/sessions/panel.js`：取消时返回 `null` 而不是 `false`（取消不是失败）。
  - `src/client/features/split/dialog.js`：`opened === null` 时留在拆分结果弹窗、不写「已打开」记忆、不报「打开失败」。
  - `src/client/app/theme.js`：新增 `.md-workspace-line / -name / -button / -missing`；颜色只用 `--pdf-accent` / `--pdf-text*`，间距 4 的倍数，圆角 6px，未新增硬编码色值。
  - `src/client/shared/locale.js`：新增 `workspaceMissingHint`（中/英）；`workspaceChange` 改「更换…」/「Change…」。
- 契约影响：**locale 键新增 1 个**（`workspaceMissingHint`），`test/arch/snapshot.json` 用 `--write` 同步（zh 1398→1399、en 1396→1397）；routes 110 / localStorage 50 / endpoints 95 零变化；无事件名、存储键、schema、路由改动。
- 验证（仓库根目录，全部 0）：
  - `node --check client.js` / `index.js` / `src\host\**\*.js` / 本次改动的客户端模块；
  - `node scripts\arch-snapshot.mjs` → `snapshot ok (routes=110 source=modules zh=1399 en=1397 localStorage=50 endpoints=95)`；
  - `node scripts\check-routes.mjs` → `route modules ok (19 files, 36 context names)`；
  - `node test\client-build.test.mjs` → `16 checks`（已重跑 `node scripts/build-client.mjs --out client.js`，sha 对齐）；
  - `client-modules` / `hook-bindings` / `shelf-actions` → 9 / 32 / 26 checks 全过；
  - `.dsh-scratch\check-keys.mjs` 缺键 none、`check-deps.mjs` 前向引用 none。
- 截图（`.dsh-scratch/tester-u1/`）：`workspace-gate-{1280,1600,1920}-{light,dark}.png` 共 6 张；静态画廊 `.dsh-scratch/workspace-gate-preview.html` 直接取构建后 `client.js` 的 CSS；三档宽度 `pageOverflow=0`、两张卡片 `scrollWidth-clientWidth=0`。
- 风险 / 未覆盖：
  - 画廊只画了卡片两态；**工作区选择器弹窗与 toast 没在静态页复现**，需要真机（重启 DSH 后）确认：无工作区点「新建拆分会话」→ 弹选择器 → 取消 → 出现「请先选择或新建一个工作区，再开始会话。」；
  - `workspaceChange` 是共用键，目前只有书库页在用；以后别处复用会显示「更换…」；
  - 只验证了 Edge 无头；且本会话 Edge 需放开沙箱才能起（mojo 命名管道被拦），真机截图与手测仍以用户那台为准。
- CHANGELOG 草稿：
  > 没选工作区时不再只把按钮变灰：书库页会直接说明「会话需要一个工作区」，旁边就是「选择工作区」；选好之后显示当前工作区名字，按钮变成「更换…」。任何会话入口在没选工作区时都会先请你选一个，取消也会明确告诉你为什么没建。

## T-20261205-P3 · 合订本要在「读标题」时就确认（`--pending` 漏报 + 只认一级卷）

- 用户报告（2026-12-05 14:0x）：拆分会话里第一步回「待整理 0 本，不需要询问」就收尾了，整本里那两本合订本从没问过「要不要分卷」；并指出判断应该发生在**读标题**的时候。
- 复现：`--pending` 输出 `待整理 0 本`，`--plan` 却报 2 本合订本（古今数学思想 / 数学·全三册）。
- 根因（两处）：
  1. `--pending` 只调 `pending_books()`（只扫 `分片\`），从不调 `pending_wholes()`；只有 `batch_report()` 会带整本。会话第一步看到 0 本就不会进第 3 步 → 合订本永远问不到。
  2. `detect_omnibus` 只认 **level 1** 的「第X卷」。真实两本是：古今数学思想「第一册…第四册」在 level 1（另有「第X册目录」在 level 2），数学·全三册「第一卷/第二卷/第三卷」在 **level 2** → 结构化证据全部漏掉，判定退化成「文件名写着 Vol4 / 三册」，置信度却仍是 1.00。
- 改动（`tools/book_intake.py`）：
  - 新增 `volume_marks(outline)`：在书签**任何层级**找 `第X卷/册`，按卷号去重、优先非「目录」条目，带出每卷起始页；
  - `detect_omnibus`：书签读到 ≥2 卷才算实锤，文件名只作补充；新增 `structured` / `volumeMarks` / `volumePagesTrusted`；
  - 卷起始页不递增时（第二/三/四册都指 p.386）明确写「后几卷的起始页书签不准，拆卷前要重新定位」，不把它当可用分界；
  - 新增 `whole_questions()`，`batch_report` 与 `--pending` 共用；`--pending` 现在同时报分片与整本，标题行写「待整理 N 本（分片 A + 整本里 B）」，JSON 追加 `wholes`（`pending` 结构不变）；
  - 证据只有文件名时不再冒充合订本：标「待确认」、置信 0.4、问题写成确认式、默认「不用，跳过」；拆卷成本按真实卷数估（4 册 8500 / 3 卷 7000）；
  - 堵住 PyMuPDF 的 stdout 噪音：新增 `_quiet_fitz()`，开 PDF 前关掉 mupdf 的自动 errors/warnings 显示。坏 xref 的《数学概观》原本会让 `--json` 前面多一行 `MuPDF error:`，严格 `JSON.parse` 直接失败；诊断信息仍可用 `fitz.TOOLS.mupdf_warnings()` 单独取。
- 真库验证（`D:\长期文件\数学文件拆分稿`，插件 python 3.12 + PyMuPDF）：
  - `--pending` → `待整理 2 本（分片 0 + 整本里 2）`；`古今数学思想` → `书签里读到 4 册：第一册 p.34、第二册 p.386…；后几卷的起始页书签不准`；`数学·全三册` → `书签里读到 3 卷：第一卷 p.1、第二卷 p.329、第三卷 p.739`；
  - `--pending --json` 纯净可解析（`pending=0, wholes=2`，两本都是 `needs=合订本`、`confidence=1`、`volumes=4/3`）；
  - `--plan` → 同两本、人工 2、预计 15500 token（原 8000）；第二书库仍是 `待整理 0 本`；
  - `--pending` / `--plan` / 单本判定（Visual group theory）退出码均 0。
- 未覆盖 / 风险：
  - 只凭书签判断：没有书签、文件名也不像多卷的扫描件仍不会报（免 OCR 的前提下没有更硬的依据）；
  - 「第X部/篇」不算卷册，避免把一卷内的分部当合订。
- 生效：`<库>\工具\book_intake.py` 与 `split-role.md` 已用同一份覆盖（源/目标 sha256 一致，`463FB43C…` / `ACC638C5…`），覆盖后从库内副本跑 `--pending` 已是新输出、退出码 0；角色卡里「约 4k token」的旧报价改成「按工具报的 token 数」；下次新建拆分会话 `toolkit/install` 还会再覆盖一次。

## T-20261205-P4 · 拆分会话慢：对照图看不清，模型自己裁了 12 张图

- 用户报告（2026-12-05 18:35）：拆分会话还是很慢；给了最新一次会话（`session-b6bf3509`，库 `D:\空书库`，书《[数学名著译丛]数学概观》，14 片、扫描件）。
- 取证（会话 JSONL 解压后逐事件计时）：
  - 整场 **440 s**，其中 **模型 372 s（85%）**、工具 54 s；39 个 step，`turn/end` 是用户中止。
  - 17 个 step 是 `read_image`（视觉步 19–29 s）；请求头确认 `model=deepseek-v4.1-flash, reasoningEffort=max`。
  - 工具侧只有 4 次调用：`--pending` 1.5 s、问用户 18 s、`--plan` 2 s、单本判定 3 s + `--heads` 16 s。
  - **后 23 步是在补工具**：模型用 `Add-Type System.Drawing` 自己裁 12 张图（`s1p1…s1q5`、`ch12head`、`c13head`）并逐张读，之后又去 `--help` + grep + 5 次 read 翻 `book_intake.py` 源码 300 行，只为搞清 map 格式 —— 这段约 211 s，占 48%。
- 根因：
  1. `HEAD_TILE_W=200`、6 片/张：每页只有 200px 宽，中文章名读不出来（`HEAD_TILE=200×290`，一张 990px 宽放 24 页）；
  2. `build_toc_sheet` 3 列 × 360px 均匀采样 6 页，中文章名同样读不出；
  3. 角色卡只有一句「写 map json」，没有骨架示例，模型只能反读源码。
- 改动（`tools/book_intake.py` + `tools/split-role.md`）：
  - 新增 `HEAD_BAND=0.30` 与 `part_thumbs(..., band=)`：只裁页面顶部 30%，`HEAD_TILE_W/H` 提到 760×340，`window` 4→2、每张 4 片 —— 一张图 4 片 × 2 页，章名读得清；
  - `build_toc_sheet`：2 列 × 780px、只取 c00 **最后两页**（目录压在前置内容末尾），一张图两页；
  - `--heads` 额外落 `<书>.json` 页范围索引（`heads.index`：片↔页、每张图含哪些片），文本输出也打印它；
  - 角色卡第五节重写：读章名带 → 核对目录图上的章号/印刷页 → **照抄 map 骨架**（给了完整 JSON 示例）→ `--map --apply`；明令禁止自己裁图、禁止读工具源码。
- 验证（`.dsh-scratch/preview_heads.py`，同一套生成函数，输出到工作区）：
  - 14 片生成 **2.9 s**：1 张目录 + 4 张章名带，无缺图；
  - 章名可读：`第一章 模型与现实`、`第二章 数论`、`第三章 代数`（`book-01.png`）；
  - 目录可读：`第六章 逻辑代数 p.168 … 第十二章 数学的社会学… p.325`（`toc.png`）；
  - `py_compile` 0；单本判定/`--pending` 未被改动。
- 未覆盖 / 风险：
  - 章名带只裁页面顶部 30%：标题压在页面中部的书会看不到（这类仍要回退到人工确认）；
  - 目录图只覆盖 c00 最后两页：更早的目录页看不到，章名以章名带为准（角色卡已写明）；
  - 图片从 990×1796 变成 1694×1400，单张视觉 token 略增，但步数从 ~17 张降到 5 张；
  - **还没在真实拆分会话里复跑**（要新建会话才会同步工具），下一轮用它跑同一本书对比步数。
- 生效：`book_intake.py` 与 `split-role.md` 已同步进 `D:\长期文件\数学文件拆分稿\工具\` 和 `D:\空书库\工具\`（哈希一致）；从空书库副本端到端跑 `--heads` 成功：4 张章名带 + 1 张目录 + 页范围索引 `缓存\_heads\<书>.json`，`ok:false` 是扫描件的正常 verdict（exit 2 = 需要人读图）。

## T-20261205-P5 · 拆卷工具、纯页码书签、沙箱写权限：三处补在工具侧

- 用户转述拆分会话的反馈（2026-12-05 20:00），三件事叠加把时间烧掉了：
  1. **角色卡承诺了没实现的功能**：卡里写「①拆成分卷」，但 `book_intake.py` 只有检测+提问，没有拆卷；会话先 `--run` 白跑、又读源码/README/`--help` 才断定得自己干；
  2. **定分界的手法错了**：该抽**单页高分辨率**看页眉卷次（「Ⅲ 228」），会话先拼了 5 张 60 dpi、每张 80 页的大版面，页码读不出，白烧约 1 万 token；
  3. **沙箱与 junction 冲突没有前置探测**：`分片\`、`整本\` 是指向 `D:\各种课本\…` 的 junction，workspace-write 写不进，第一次 `--run` 死在改目录名，之后又做 ACL/`whoami`/写探针排查。
  另有隐患：`数学概观` 被判 `auto / 0 token`，但书签标题是纯页码（1、11、30…），照 auto 会生成「第1章_1」。
- 改动（都在 `tools/book_intake.py`，角色卡同步）：
  - **`--probe-pages 386,1000,1400`**：把指定页渲成单页大图（150 dpi、宽 ≤1400）落到 `缓存\_probe\`，用于读页眉卷次；
  - **`--split-volumes [--breaks …] [--apply]`**：按分界切成 `整本\<书> 第N卷.pdf`（PyMuPDF `insert_pdf`，无损；不带 `--apply` 只试算），切完写 `缓存\_split\<书>.json` 标记；
  - **`pending_wholes` 两道去重**：有标记就跳过；旁边已经存在 `<书名> 第N卷.pdf`（工具拆的或人手工拆的，括号补充会被剥掉再比）也跳过 —— 现有两本原文件立刻不再被反复问；
  - **纯页码书签 → 看图**：`outline_has_no_names()`（≥80% 条目是纯数字/罗马数字/`p.12` 即命中），命中就不走 outline 命名，改走 `scan-read` 并给出「书签标题只有页码，不能当章名」；
  - **`--plan` 前置写权限探测**：`preflight()` 在库根、`分片\`、`整本\`、`缓存\` 各写一个探针文件；写不进就进报告（JSON `writeProblems`、文本 `! 写不进 …` + 「否则 --run 会在改目录名那一步失败」）；
  - 角色卡：工具表加两条命令，新增「六、合订本怎么拆」（探页 → 切 → 报），写明「大范围拼版只适合找空白页/封面页，读页码/卷次一律单页高分辨率」，硬规则里 `整本\` 只允许 `--split-volumes`。
- 验证：
  - 临时库端到端：`--probe-pages 3,6` 出 2 张 PNG；8 页 PDF `--breaks 6 --apply` 得到 5 页 + 3 页两卷、原文件保留、标记 `_split\15Puzzle.json` 落盘；给 `古今数学思想` 补标记后 `pending_wholes` 由 1 本变 0；
  - 真库 `D:\长期文件\数学文件拆分稿`：`--pending` 由「2 本合订本」变 **0 本**（两本旁边已有手工拆的 `第1..N卷.pdf`）；
  - `数学概观`：判定从 outline 改为 `scan-read`，警告「书签标题只有页码（…pdf），不能当章名；已改为看图定名」，`why` 同步改成「书签标题只有页码…」；
  - `--plan` 在真库报 4 条 `Permission denied`（库根/分片/整本/缓存）并提示先解决写权限；
  - `py_compile` 0。
- 初版风险（三条已按追加（二十）收掉，保留作记录）：
  - 纯页码判定是启发式：有些书真的用「1、2、3」当章名，会被推到看图（宁可多花图，不写错名）；
  - 拆卷要求 PyMuPDF（插件 python 自带），且保留原整本文件（不自动删）；
  - `--probe-pages` 的 150 dpi 对极小页眉可能仍吃力，必要时加 `--probe-dpi`；
  - 手工拆的分卷若命名不带 `第N卷`，`volumes_already_split` 认不出，仍会被问一次（可加标记兜底）。

### 2026-12-05 追加（二十）：堵上三个小口子

- **口径**：用户 2026-12-05 20:2x「把小口子堵上」。
- 1）手工拆的分卷认不出的问题：
  - `VOLUME_FILE` 正则扩到 `第N卷/第N册/卷N/Vol N/Volume N` 四种写法；
  - 新增 `--mark-split`：不切文件，只补 `缓存\_split\<书>.json` 标记（手工拆过、名字完全不合规时的兜底），角色卡第六节写明什么时候用。
- 2）纯页码启发式误伤：
  - `outline_has_no_names(outline, parts)` 先看**密度**：书签条数 > max(3×片数, 20) 即判「页码书签」（真书里 349 条对 352 页）；条数少时才退回「标题 == 页号」。
  - 单测：59 条纯数字 / 5 片 → True；4 条「1、2、3、4」/ 4 片（页 1/13/25/40）→ **False**（不再误伤用编号当章名的书）。
- 3）探页清晰度：
  - `--probe-dpi N`（默认 150），宽度上限仍是 1400；页眉太小就调大。
- 验证：
  - `--mark-split` 在临时库写出 `_split\puzzle.json`（`pages:8, volumes:[]`，UTF-8 落盘正确）；
  - `--probe-pages 2 --probe-dpi 300` → 1400×2000 的单页图；
  - 三种卷名变体（`Vol 1`/`第2册`/`卷3`）被 `volumes_already_split` 认出 = True；
  - `py_compile` 0；工具与角色卡已同步两个库（哈希一致）。

### 2026-12-05 追加（二十一）：整本按章拆 + 「不从这里拆」标记

- 用户口径（2026-12-05 20:3x）：分卷那套机制可以复用来拆整本；但**拆分会话默认只能按章拆**；
  对整本要给**多选**（选是否拆），没勾的整本打「不从这里拆」标记、以后不再出现，并且要说清楚。
- 新增 `--split-chapters`（`book_intake.py <整本.pdf>`）：
  - 无 `--map` 时走书签：`outline_chapter_plan()` 只取「第X章/Chapter N」条目，前置页自动成 c00；
  - 有 `--map` 时用模型读图写出的 `{book, chapters:[{from,to,code,label}]}`；
  - `validate_plan()` 要求从 p1 排到末页、不重不漏，否则一个文件都不写；
  - 产物 `分片\<书 id>\<id>_cNN_<章名>_p起-止.pdf` + `拆分清单.json`（`{input, parts[]}`）+ 章表；
  - 默认 dry-run，`--apply` 才写；`--force` 覆盖同名；**合订本默认拒绝**（exit 2，提示先拆卷），确要拆才 `--allow-omnibus`；`--book-id` 可指定 id。
- 新增整本多选与标记：
  - `whole_candidates()` 列出没处理过的整本，分成「可按章拆」和「合订本（本会话不处理）」两组；
  - `print_whole_candidates()` 明文写：**勾选 = 按章拆；不勾 = 打「不从这里拆」标记**，并给出反悔方法（删 `缓存\_skip\<书>.json`）；
  - `--decline-whole --books "书名1;书名2"` 按书名关键词写 `缓存\_skip\<书>.json`，匹配不到/匹配多本都如实报错；
  - `--pending` / `--plan` 都改成「分片 N / 整本 M」并在同一处打印多选清单，避免再出现「0 本 → 收尾」。
- 验证：
  - 合成 20 页、三个「第X章」书签的书：`--split-chapters` 零图拆出 `c01 p1-7`/`c02 p8-14`/`c03 p15-20`，`--apply` 后目录只有 3 个 PDF + 清单；
  - 8 页 PDF + map 三章：拆出 `c00 p1-2`/`c01 p3-5`/`c02 p6-8`，写清单与章表，`--pending` 当场变 0；
  - 真库《古今数学思想》原整本：`--split-chapters` 被拒（`合订本（4 卷）…先拆卷`），exit 2；
  - 真库 `--pending`：`待整理 9 本（分片 0 / 整本 9）` + 9 行多选清单；两本已拆卷的原文件不再出现。
- 未覆盖 / 风险：
  - 手工拆出来的 4+3 卷文件是 pdftocairo 重渲染的，**书签全丢了**，所以这 9 本目前都只能「需看图定章」；想零图，得从原整本用本工具的 `--split-volumes` 重拆一遍（书签会跟着走），再逐卷拆章 —— 旧的手工分卷要先挪走，否则 `volumes_already_split` 会继续挡住原书；
  - 多选本身由会话的 `ask_user_question` 承担，工具只输出清单；不勾的必须显式跑一次 `--decline-whole`，否则下次还会出现（提示里写明了）。

### 2026-12-05 追加（二十二）：拆卷带书签 + 目录条目不再冒充合订本

- 用户口径（2026-12-05 20:3x）：拆分会话默认只按章拆；但这批手动分卷的卷文件没有书签，按章拆只能看图。
- 改动：
  - `split_volumes` 拆完每卷后用 `_retarget_toc()` 把整本书签**裁到卷内并重编号**再写进去（`insert_pdf` 本身不带书签，实测 67 条 → 0 条）；
  - `volume_marks()` 排除「第X册目录」这类目录条目，否则第 1 卷带着四册目录会被判成「4 册合订本」，按章拆被误拒；
  - 每卷报告里带 `tocEntries`。
- 验证（临时库，古今数学思想原整本）：
  - `--split-volumes --breaks 386,1000,1400 --apply` → 4 卷，书签 24 / 23 / 15 / 5 条；
  - 卷 2 的章计划 20 段、卷 1 15 段；卷 1 `--split-chapters` 试算直接给出 `c00 前置 p1-33`、`c01 美索不达米亚的数学 p34-48` …（零图）；
  - 原整本仍判为合订本（4 册），卷文件不再被误判。
- 结论修正：上一段说「只能重拆、只保页」不准确 —— **书签也保住了**，重拆后这些书可以零图按章拆。

### 2026-12-05 追加（二十三）：环境缺件、一页一张、串行 —— 三件叠加的反馈

- 用户反馈（2026-12-05 21:2x，拆分会话实测 7 本 / 76 片 / 0 误拆，墙钟 32 分钟）：钱不在「扫描件本身」，在
  ①`py.cmd` 的解释器没有 PyMuPDF/poppler（角色卡还说「自带两种后端，不要探测环境」，害得先发 3 次废命令、两个解释器来回切）；
  ②`--probe-pages` 一页一张图，一页一轮往返；
  ③7 本完全独立却串行；另有 `--split-chapters` 不写标记、`--plan` 的 cost 恒为 0。
- 修：
  - **环境**：给 `py.cmd` 指向的 DSH 自带 Python（`~\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python`）装上 PyMuPDF（2.2）；给插件 Python 补 pypdf；新增 `--doctor`（解释器 / PyMuPDF / pypdf / Pillow / pdftocairo 一次报齐）；
  - `_load_pdf()` 改成**优先 PyMuPDF**（原「先 pypdf」会让探页拿到 pypdf 后端而报「需要 PyMuPDF」）；新增 `_fitz_module()` 兼容 PyMuPDF 2.x 的 `pymupdf` 模块名（`fitz` 已弃用）；
  - **探页拼图**：`--probe-pages … --probe-sheet` 把多页拼成一张（2 列，每页 780px，可 `--probe-dpi`），找目录/章界的图量与往返都降一个量级；
  - **自动标记**：`--split-chapters --apply` 成功后写 `缓存\_split\<书>.json`，不用再手工 `--mark-split`；
  - **成本可见**：整本候选行给 `costTokens`（零图=0；需看图按「约 25 页/章 + 每张 4 片」估算），`--plan` JSON 增 `wholeCostTokens`，多选行打印「约 N token」。
- 角色卡：删掉「不探测环境」的错误说法，改成**开工先跑一次 `--doctor`，缺件原样报用户、别自己换解释器**；补「找目录用拼图」和「多卷合订本的目录常集中在某一卷前置页」两条经验；`整本\` 允许的动作扩到 `--split-volumes` / `--split-chapters`。
- 验证：
  - `--doctor`（DSH python）五项全 OK：PyMuPDF 2.2 / pypdf 6.21.4 / Pillow 12.3.0 / pdftocairo（TeX Live）；
  - `--probe-pages 19,23,27,31 --probe-sheet` → 一张 1584×2290 的对照图；
  - 20 页书 `--split-chapters --apply` → 3 段 + 清单 + 章表 + `_split\gamma-like.json`，紧接着 `--pending` = 0；
  - `--plan` 对无书签的 8 页整本显示「需看图定章（约 3000 token）」。
- 仍属会话层、工具管不了的：7 本并行（应开 3–4 个 worker，串行只留「写 map + 落盘」）；权限（拆书会话的工作区根应包含 `D:\各种课本\`，否则每次落盘要提权）。

### 2026-12-05 追加（二十四）：回退 PyMuPDF + `--doctor` 查写权限（不写死路径）

- 用户要求（2026-12-05 21:3x）：把 `pymupdf` 回退到和插件同一版；并问「权限目录怎么保证其它用户也能用」。
- 回退：
  - DSH 自带 Python 的 PyMuPDF 2.2 → **1.24.14**（与插件一致），卸掉 2.x 顺带拉进来的 `pymupdf-layout`、`pymupdf4llm`；`pip check` 无破损依赖；
  - `--doctor` 现在报 PyMuPDF 1.24.14。
- `--doctor --library <库>` 新增写权限检查（不写死任何目录）：
  - 对 `分片`/`书库`/`整本`/`缓存` 逐个 `realpath` + 写探针；
  - 是 junction 就标「（链接）」并给出**真实路径**；写不进就标 MISS + 真实路径；
  - 换机器/换用户都一样：路径全部从 `--library`（或调用方的 `libraries.json`）推出来。
- 实测（本机真库）：
  ```
  MISS write 分片   D:\各种课本\大学数学电子课本\拆分后常用课本（链接）  不可写：Permission denied
  MISS write 书库   D:\各种课本\大学数学电子课本（链接）  不可写：Permission denied
  ```
  换到工作区内可写的临时库则四项全 OK —— 说明检查本身是通用的，不是针对某台机器。
- 角色卡：`--doctor --library <库>` 作为第 2 条硬规则；写权限 MISS 时把真实路径报用户，不许自己反复提权。
- 仍待定的「保证其它用户」办法（未做，属插件侧）：建拆分会话时若检测到 `分片\`/`书库\` 的 realpath 在工作区外，就把工作区建在**真实路径**上（而不是 hardcode `D:\各种课本\`）。

### 2026-12-05 追加（二十五）：拆完按拆分面板的规矩问「整本要不要移进回收站」

- 用户口径（2026-12-05 21:4x）：拆分后应当询问是否把整本移到回收站，**像拆分面板那样**。
- 改动（`tools/book_intake.py` + 角色卡）：
  - 新增 `--trash-whole`：把整本 PDF 移进 `<库>\回收站\`，命名 `<毫秒时间戳>-<原名>.pdf`，并写 `<同名>.trash.json` 侧车 `{from:"整本/<原名>", name, kind:"book", bucket:"", at}` —— 与 `src/host/trash-store.js` 的 `toTrash()` 完全同格式，所以插件「回收站」能列出、能一键还原；
  - `--split-chapters --apply` 成功的输出末尾主动提示：整本还在、要不要移进回收站（同一命令加 `--trash-whole`）；
  - 角色卡第七节写明：拆完必须问一句（照抄拆分面板文案「是否移除整本形式的书？原始整本 PDF 移到 回收站\，拆分出的章节保留。」），**默认保留，不要自作主张删**。
- 验证（临时库）：
  - 20 页书 `--split-chapters --apply` → 3 段 + 清单 + 章表，末尾出现「整本还在…要移进回收站吗」；
  - 紧接着 `--trash-whole` → `回收站\1796478474325-chaptest.pdf` + `…pdf.trash.json`，侧车 `{"from":"整本/chaptest.pdf","name":"chaptest.pdf","kind":"book","bucket":"","at":…}`；
  - `py_compile` 0。
- 未覆盖：没在真机上点插件回收站的「还原」按钮做回环（侧车格式与 `toTrash` 相同，按代码路径应可直接还原）；`--split-volumes` 暂不加同样的提示（拆卷后整本通常还要留作对照）。

## 发布草稿（1.7.4，2026-12-05）

> 本段是给 ci 的发布准备：版本号、tag、CHANGELOG 正文、分发构建、发布动作都还没做（按规矩由 ci 执行）。
> 代码已冻结在工作树，全部守门 0；`client.js` 已重建（1667.4 KB）。

### 给 CHANGELOG 的正文（可直接用）

## v1.7.4（2026-12-05）

这一版把「拆书」从“会话自己摸索”收成一条有工具兜底的流水线，并把书库页的工作区入口说明白。

- **没选工作区不再只灰按钮**：书库页「分片工具」卡直接写「会话需要一个工作区来存放」，旁边就是「选择工作区」；选好后显示当前工作区名，按钮变「更换…」。任何会话入口（拆分、章节答疑、右栏打开）在没选工作区时都会先弹选择器，取消也会明确说一句为什么没建；拆分结果弹窗不会再把“取消”误报成“打开失败”。
- **整本可以直接按章拆**：`book_intake.py <整本.pdf> --split-chapters`，书签里能读出「第X章」就**零图**拆（前置自动成 c00），读不出就用对照图写一份章表再拆；产物是 `分片\<书 id>\<id>_cNN_章名_p起-止.pdf`，同时写 `拆分清单.json`、章表和「已拆」标记，拆完这本书当场就是已整理。合订本默认拒绝，提示先拆卷。
- **整本先问再拆，不拆的要记住**：`--pending` / `--plan` 把整本列成多选——勾选=按章拆，不勾的用一条命令打「不从这里拆」标记，以后不再出现（删 `缓存\_skip\<书>.json` 可反悔），提示里写清了后果。
- **拆完问「整本怎么处理」**：和拆分面板同一个动作，整本可移进 `回收站\`（带侧车，可在回收站还原），拆出的章节保留；默认保留，不自作主张删。
- **合订本识别改读书签**：不再只看文件名，也不只认一级卷——任何层级的「第X卷/册」都算，`第X册目录` 这类目录条目排除；按卷拆时**书签按卷裁剪重编号写进每卷**，所以每卷之后都能零图按章拆。卷起始页不可信时（后几卷都指同一页）会明确提示“拆前要重新定位”。
- **对照图重做，读图更省**：胶片改成每页顶部 30% 的「章名带」（760px 宽、一张 4 片），目录图取前置内容最后两页、每页 780px；新增页范围索引 `heads.index`，不用再从文件名猜片号；`--probe-pages … --probe-sheet` 可把 6–8 页拼成一张对照图，找目录不再一页一轮。
- **书签只有页码时不再自动命名**：书签标题全是 `1、11、30…` 的书会被判成“需看图”，不会生成「第1章_1」这种错名。
- **环境与写入先体检**：`--doctor --library <库>` 一次报解释器、PyMuPDF、pypdf、Pillow、pdftocairo，以及 `分片\/书库\` 能不能写（是 junction 就给真实路径）；`--plan` 也会先探写权限，不再等到改目录名那一刻才失败。`--plan` 的整本行给出成本估算（零图=0）。
- 内部：locale 新增 `workspaceMissingHint`（zh 1398→1399、en 1396→1397）；`--pending/--plan --json` 新增 `wholeCandidates`（原 `wholes` 语义并入）；`book_intake.py` 新增 `--doctor / --split-chapters / --split-volumes / --probe-pages / --probe-sheet / --decline-whole / --trash-whole / --mark-split / --probe-dpi`；`client.js` 重建 1667.4 KB。

### 契约影响（ci 审阅用）

- 路由 110 / localStorage 50 / endpoints 95 / prefix 2：**零变化**；
- locale 键：新增 1 个 `workspaceMissingHint`（中英），快照已用 `--write` 同步；
- `/pdfdesk/*` 路由、事件名、存储键、sidecar 结构：未改；`book_intake.py` 的 JSON 输出有**加法字段**（`wholeCandidates`、`costTokens`、`writeProblems`、`heads.index`、`marker`）；
- 回收站写入格式与 `src/host/trash-store.js` 的 `toTrash()` 完全一致（`<时间戳>-<原名>.pdf` + `.trash.json`）。

### 守门（2026-12-05 21:5x 全跑，均 exit 0）

```
node --check client.js / index.js / src\host\**\*.js        0
scripts\arch-snapshot.mjs   routes=110 zh=1399 en=1397 localStorage=50 endpoints=95
scripts\check-routes.mjs    19 files / 36 context names
test\client-build.test.mjs  16 checks
client-modules 9 / hook-bindings 32 / shelf-actions 26 / settings-tabs 27 /
events 20 / figure-types 29 / tools 13 / shelf-tree 61
.dsh-scratch\check-keys.mjs  缺键 none
.dsh-scratch\check-deps.mjs  前向引用 none
.dsh-scratch\release-guard-test.mjs  RELEASE GUARD OK
py_compile tools\book_intake.py  0
```

### 发布前仍需人手确认

- 真机手测：书库页无工作区提示、选完工作区恢复可用；`--split-chapters` 在一本有书签的书上零图跑通；回收站里点一次「还原」把本轮移走的整本还回 `整本\`（本轮已实际移入 9 本 / 181.7 MB，可直接拿来做回环）；
- `build-dist.ps1` 分发构建（ci 执行）；
- 版本号、tag、push、Release、npm、市场条目：**均未动**，等 ci 明确发布指令。

