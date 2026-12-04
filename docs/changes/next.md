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

