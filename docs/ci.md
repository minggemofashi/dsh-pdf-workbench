# CI 与发布流程

> **执行者：ci**。本文是发布细节的体系入口；`docs/RELEASE.md` 是 2026-11-24 实测的详细 runbook（含历史坑）。两者冲突时，先停下请用户确认，不自行选一个执行。
>
> **当前状态（2026-12-22）：仓库已加入并推送 `.github/workflows/release.yml`；npm 侧 Trusted Publisher 已由用户按 §9 配置，并在 `v2.2.1` 首次发布中验证通过（npm publish 带 provenance）。该次 workflow 完成全量测试、zip 构建和 npm OIDC 发布；npm registry 首次可见超过 150 秒等待，workflow 在等待步骤失败，GitHub Release 与 npm tgz 已按 §5–§8 的兜底流程由 AI 补全。等待窗口已扩至 30 分钟（后续版本生效），完整自动链路仍待下一版验证。** 正式版由 push `v*` tag 触发 GitHub Actions，经 npm Trusted Publishing 发布。本次发布记录见 [v2.2.1 批次](changes/v2.2.1.md)。
>
> **发布类型（2026-12-21 用户固化）**：每次收到「更新 / 发布」后，CI 先问用户 **「这次是 demo 还是正式版？」**。日常更新走 **demo → GitHub Pre-release**（§2A）；只有用户明确选正式版，才进入 §2–§8 的全量发布，并先问用户本次版本号。

## 1. 启动门禁

> **先问类型（每次）**：收到「更新 / 发布」后，CI 必须先问用户「这次是 demo 还是正式版？」并记下回答，不能沿用上次。**demo** 走 §2A 的 GitHub-only 流程，不要求下面的正式版门禁；**正式版**才适用下面的全量门禁，并在动手前问本次版本号（§2）。

以下为**正式版全量发布**的启动门禁。发布不是日常提交的一部分，必须同时满足：

- 用户明确说「发布 / 发版 / 更新 / 推送」；
- programmer 的任务结果与证据齐全：diff 范围、根因、验证命令与退出码、未覆盖项；
- 用户已手测通过，或明确表示接受当前结果（把原话记进发布记录）；
- 发布规模已按本文第 2 节归类；
- **正式版：ci 已在更新前向用户询问并取得本次版本号（X.Y.Z）**，用户给定值优先，不自选；demo 不用正式版本号（§2A）；
- major 已由用户/队长更新 `docs/features.md` 与 README；没有更新就停，不能假装有专职盘点角色。

缺一项就停，交回用户/队长；ci 不补测试、不补自查、不代替 programmer 修代码。

### 1.1 变更记录（`docs/changes/next.md`）

- **programmer 必须写**：每个执行单元收尾更新 `docs/changes/next.md`（格式见 `docs/changes/README.md`），包含用户可感知变化、入口、根因/需求、契约影响、验证命令与退出码、风险与未覆盖、可直接进 CHANGELOG 的草稿。
- **ci 必须审**：逐条对照 `git diff`（文件、行为、契约），确认记录与 diff 一致；对不上就退回 programmer，不自行脑补更新说明。
- **CHANGELOG 从记录起草，以 diff 为准**：只取“用户可感知变化”一节，去掉内部实现与文件名；内部变化只用于核对，不写进面向用户的说明。
- **归档**：发布完成后把 `next.md` 改名为 `docs/changes/vX.Y.Z.md`，并新建空的 `next.md`（标题写明“自 vX.Y.Z 起”）。

## 2. 版本号与发布规模

**先问用户（仅正式版）**：确认是正式版后，CI 在开始任何版本更新前，必须先问用户「本次版本号是多少？」，得到明确的 X.Y.Z 答复后才可动手；不得自行决定、沿用旧版本或按下面语义推断。下表只用于解释与一致性核对，不替代用户指定。**demo 不用正式版本号**（tag 见 §2A）。

| 规模 | 语义 | 版本 bump | 额外要求 |
| --- | --- | --- | --- |
| patch | 修复 bug，不新增用户可见能力 | `1.4.x` → `1.4.x+1` | CHANGELOG 写清修复内容 |
| minor | 向后兼容的新能力 | `1.4.x` → `1.5.0` | ci 整理“用户可见变更摘要” |
| major | 破坏性变更、数据迁移、需要用户改变使用方式的大版本 | `1.x.y` → `2.0.0` | 用户/队长确认 features/README 已更新；ci 不自行补盘点 |

有疑问时停下问用户，不自行降级或自选版本号。用户给定的版本号必须同时出现在：

- `package.json` 的 `version`；
- `package-lock.json` 根 `version` 与 `packages[""].version`；
- git tag `vX.Y.Z`；
- GitHub Release 标题；
- npm 包版本；
- 分发包 `dsh-pdf-workbench-X.Y.Z.zip`；
- README 中若写死了版本，必须同步。

## 2A. Demo Pre-release（GitHub-only，日常更新）

- **先确认类型**：收到「更新 / 发布」后先问用户「这次是 demo 还是正式版？」；答 demo 才走本节，不能把 demo 当正式版发到 npm/市场。
- **只发 GitHub**：push `main` + 新 tag `demo-YYYYMMDD-<7位短sha>`（日期按 Asia/Shanghai 构建当天，短 sha 取 `git rev-parse --short=7 HEAD`）→ GitHub **Pre-release**，只附 demo zip 与简短说明。**每次 demo 用新 tag**，不覆盖旧 demo；`prerelease=true` 让它不进入 Releases 的 Latest。
- **不改正式版本**：不改 `package.json` / `package-lock.json` 版本，不创建 `vX.Y.Z` tag，不写 `CHANGELOG.md` 正式条目，不归档或清空 `docs/changes/next.md`，不改 `docs/todo.md` 的完成状态；不发 npm、不改市场 tarball、不跑 `upload-release-tgz.mjs`。`next.md` 留给正式版继续累积。
- **构建**：工作树须干净且当前 HEAD 已提交；在仓库根目录：

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\build-dist.ps1 -Version "demo-YYYYMMDD-<7位短sha>"
  # → ..\dist\dsh-pdf-workbench-demo-YYYYMMDD-<7位短sha>.zip
  ```

  `-Version` 只改分发目录与 zip 名，不改 `package.json` 的正式版本号；脚本自带分发清理、本机路径泄漏检查与 client 语法校验。构建失败就停止，不发布半成品。
- **推送与创建 Pre-release**：`git push origin main` 后 `git push origin demo-YYYYMMDD-<7位短sha>`；用 GitHub API 创建 Release：`tag_name` 为该 demo tag，`draft=false`、**`prerelease=true`**，只上传 `dsh-pdf-workbench-demo-YYYYMMDD-<7位短sha>.zip`（不上传 tgz）。标题写 `demo-YYYYMMDD-<7位短sha>`；正文先写「**Demo / 预发布，不是正式版；仅供试用，npm 与插件市场不会更新**」，再放本次简短说明（可从 `docs/changes/next.md` 最新待发布条目提炼）与已知问题/未验证项。
- **复核**：GitHub Pre-release 存在且 `prerelease=true`；tag 指向当前 HEAD；demo zip 可下载；`package.json` 版本未变，npm/市场未动，`next.md` 未归档，没有新的正式 `vX.Y.Z` tag。向用户回报 demo Release URL、tag、zip 和仍待手测/未覆盖项。

## 3. 发布前验证（正式版全量）

以下 §3–§8 为正式版全量流程；demo 只按 §2A 构建、发布与复核。

在仓库根目录：

```powershell
node --check client.js
node --check index.js
Get-ChildItem src\host\*.js | ForEach-Object { node --check $_.FullName }
```

- 改了 `src/client/` 或 vendor UI 时：`npm run build:host-ui`。当前沙箱可能因 esbuild 启动 `EPERM` 失败；如果 `vendor/host-ui.*` 本次没有改动，可使用已有产物并在发布记录注明。不要为了跳过失败而改写构建链。
- 至少跑仓库外现有的 `check-keys.mjs`、`check-deps.mjs`、`host-test.mjs`；再跑与本次改动相关的全部 `.dsh-scratch/*test*.mjs`。失败不发布。
- 用户可见交互变更按 `docs/TESTING.md` 的干净环境矩阵补做必要验收；真机结论以用户手测为准，不能只看脚本。
- **开发者模式已删除（2026-11-26 用户要求）**：`client.js` 不得再出现 `DEV_MODE_SUPPORTED`、`Ctrl+Shift+D`、`pdfdesk:dev-mode`、`devModeBadge` 等字样。`build-dist.ps1` 仍会调用 `scripts/prepare-release-client.mjs`：删除 `pdfdesk:dev-only-*` 标记块（留给以后的本机代码）、拒绝 `ENV_GUIDE_ALWAYS` 与上述开发者模式残留、`node --check`；任一步失败即中止打包。发布前可手动验证：
  ```powershell
  Select-String -Path ..\dist\dsh-pdf-workbench-*\client.js -Pattern 'DEV_MODE_SUPPORTED','Ctrl\+Shift\+D','pdfdesk:dev-mode','pdfdesk:dev-only'
  ```
  结果必须无命中；另跑 `.dsh-scratch/release-guard-test.mjs`。
- 分发构建：

```powershell
powershell -ExecutionPolicy Bypass -File .\build-dist.ps1
# 产物：..\dist\dsh-pdf-workbench-X.Y.Z.zip
```

## 4. CHANGELOG 与提交

1. 在 `CHANGELOG.md` 顶部新增 `## vX.Y.Z`，面向用户写“改了什么、为什么”；不写本机路径、token、内部流程。
2. 更新 `package.json` / `package-lock` 版本、README 中固定版本（如有）、界面截图（如界面有变化）。
3. 检查没有个人绝对路径、API Key、token、`.dsh-scratch` 内容进入提交。
4. 提交并打本地 tag：

```powershell
git add -A
git commit -m "vX.Y.Z: <一句话>"
git tag vX.Y.Z
```

## 5. GitHub Release

详细命令与历史坑见 `docs/RELEASE.md` 第 1 节。关键顺序：

1. 确认代理/VPN 与 GCM 凭据可用；schannel 报 `SEC_E_NO_CREDENTIALS` 时使用 `-c http.sslBackend=openssl`。
2. 沙箱拦截 GCM 凭据管道时，对**同一条 push 命令**申请最小范围升级；不打印 token。
3. push main；若远程 tag 指向旧提交，确认本地 tag 正确后强制更新。
4. 创建 `vX.Y.Z` GitHub Release，上传 zip；正文按 `docs/RELEASE.md` 的固定格式，来自 CHANGELOG 的用户可读版本。
5. npm 上 `vX.Y.Z` 可见后，把**同一份 tgz** 放进同一个 Release（市场条目要用它，见第 7 节）：

```powershell
$env:GITHUB_TOKEN = '<repo scope 的 token>'
node scripts/upload-release-tgz.mjs          # 默认取 package.json 的版本与 repository
node scripts/upload-release-tgz.mjs --tag vX.Y.Z --repo owner/repo
```

   脚本会从 registry 下载 `<name>-<version>.tgz`、与已有资产比字节数（相同就跳过，可重跑）、上传后探一次 HTTP，并把可直接粘进市场条目的 URL 打出来。**token 只从环境读，脚本不打印也不写盘。**
6. 复核：main 最新提交 = 本地 HEAD；tag 指向版本提交；Release 存在且 zip 与 tgz 都可下载。

## 6. npm

> **正常正式版不再走本节**：见 §9 的 GitHub Actions 自动发布。本节只用于 npm 侧尚未完成首次 Trusted Publisher 配置，或 workflow/网络故障时的兜底；同一版本不要和自动流程同时发布。

npm 包名固定 **`dsh-pdf-workbench`**。必须从干净 worktree 发布，避免工具包装脚本、`__pycache__` 等进入包。

```powershell
# 从 tag 建干净 worktree（路径按当前工作区调整）
git worktree add ..\dist\npm-release vX.Y.Z
cd ..\dist\npm-release

# 登录：userconfig/cache 放工作区，避免写用户目录被沙箱拒绝
npm login --auth-type=web --userconfig "<工作区>\.dsh-scratch\npmrc" --cache "<工作区>\.dsh-scratch\npm-cache"
```

- Agent 只给用户登录 URL；用户自己完成 2FA。
- **永远不索要、代填或打印 2FA 码、密码、token。**
- 登录命令即使退出码非 0，也必须用 `npm whoami` 复核；不能只看退出码。

```powershell
npm stage publish --access public --userconfig "<工作区>\.dsh-scratch\npmrc" --cache "<工作区>\.dsh-scratch\npm-cache"
```

- 成功后把 staged 批准网址发给用户，由用户批准。
- 批准后用 `npm view dsh-pdf-workbench@X.Y.Z version ...` 实际验证；输出 `X.Y.Z` 才算成功。
- 清理 worktree；不把 npm 凭据留在仓库。

## 7. 市场索引

- npm 新版本可见后，同步市场条目。目录仓库（`minggemofashi/awesome-dsh-plugin`）的 `generate-readme` **只接受 GitHub Release 资产**作 `tarball`；填 `registry.npmjs.org` 会让 `Sync READMEs from data/plugins` 失败（2026-12-04 实测，错误原文：`"tarball" must be hosted on GitHub releases (got registry.npmjs.org)`），README 会停在旧数据。
- 所以顺序是：① 跑 `node scripts/upload-release-tgz.mjs` 把 npm 那份 tgz 放进 Release（脚本会打印 URL）；② 再把条目指过去：

```yaml
tarball: https://github.com/minggemofashi/dsh-pdf-workbench/releases/download/vX.Y.Z/dsh-pdf-workbench-X.Y.Z.tgz
```

- 改完合并后必须看 `Sync READMEs from data/plugins` 是否 success；只有仓库地址、包名、分类、描述或回退 tarball 变化时才改市场条目。
- 市场 tarball 未指向新版本时，不算发布完成。

## 8. 发布后一致性检查

逐项确认，不用“应该可以”代替：

- [ ] `package.json` 版本 = `package-lock.json` 根版本；
- [ ] 本地 tag、远程 tag、GitHub Release 标题一致，且指向版本提交；
- [ ] zip 文件名与版本一致，可下载；
- [ ] Release 里同时有 `<name>-<version>.tgz`（`node scripts/upload-release-tgz.mjs` 跑过），可下载；
- [ ] npm 页面可见，`npm view` 返回正确版本；
- [ ] 市场条目 tarball 指向新版本，且目录仓库的 `Sync READMEs from data/plugins` 是 success；
- [ ] README 安装命令与截图没有过期；
- [ ] CHANGELOG 已包含该版本；
- [ ] 实验/未实测功能仍如实标记；
- [ ] 远程 main 包含发版提交。

## 9. GitHub Actions + npm Trusted Publishing（正式版自动发布）

**正常路径（2026-12-22 起）**：`.github/workflows/release.yml` 只在 push tag `v*` 时运行。用户仍须先明确选正式版并给出本次 `X.Y.Z`；AI 更新版本、`package-lock.json`、`CHANGELOG.md`，提交后创建并推送 `vX.Y.Z` tag。此后不需要人工登录 npm：

- **权限**：工作流使用 `contents: write`（创建 GitHub Release）和 `id-token: write`（npm OIDC）；不存 `NPM_TOKEN`，不跑 npm 登录/2FA。
- **工作流步骤**：Windows runner → Node 26.13.1 / npm 11.20 / `npm ci` → 安装 Python 3.10、PyMuPDF/Pillow 与 pinned Typst → 校验 tag 与 `package.json` / lockfile 根版本一致 → 语法检查、`arch-snapshot`、`check-routes`、`dev-manual`、全部 `test/*.test.mjs`、检查测试未弄脏 checkout → 从 `CHANGELOG.md` 取该版本发布说明 → `build-dist.ps1` 生成 zip（不把 `.github` 打进 zip）→ `npm publish --access public`（OIDC，npm CLI 需 ≥11.5.1 / Node ≥22.14）→ 等 registry 可见 → `gh release create` 附 zip 和发布说明 → `scripts/upload-release-tgz.mjs` 把 npm 的同一份 tgz 放进 Release。
- **测试运行时（2026-12-22 起）**：`.gitattributes` 让 checkout 保持 LF；workflow 安装 Python 3.10.11 与 `pymupdf==1.20.2` / `pillow==12.3.0`，并从 `src/host/typst-install.js` 的 pinned URL/SHA 在 PowerShell 7 里直接安装 Typst 0.15.1（测试步骤设 `MATH_DESK_TYPST`）；全量测试步骤把 `TEMP`/`TMP` 设为 `${{ runner.temp }}`。`build-dist.ps1` 必须保持 **UTF-8 BOM + LF**（非中文 Windows PowerShell 5.1 按 ANSI 解析无 BOM 含中文脚本会失败）。npm 包与分发 zip 都排除 `__pycache__` / `*.pyc` / `*.pyo`。
- **OIDC 与 setup-node**：不要设置 `registry-url`；setup-node v6 会写含占位 `NODE_AUTH_TOKEN` 的 `.npmrc`，干扰 npm 自动探测 GitHub OIDC；v2.2.1 按无 `registry-url` 的配置成功发布。不设置时使用默认 `https://registry.npmjs.org`，发布步骤不传 `NPM_TOKEN`，provenance 由 npm CLI 自动生成。
- **npm 传播**：`npm publish` 成功后，registry 版本可见可能持续数分钟（v2.2.1 超过 150 秒）。等待循环现为 180 次 × 10 秒（最多 30 分钟），job timeout 60 分钟；等待超时仍按 §10/§9 失败处理，不重跑会撞版本的整条 workflow。
- **npm 侧一次性配置**（先把 workflow 推到 GitHub；npm 包已存在）。登录 npmjs.com（账号已开 2FA）→ Packages → `dsh-pdf-workbench` → Settings → Trusted Publisher → GitHub Actions：
  - Organization or user：`minggemofashi`
  - Repository：`dsh-pdf-workbench`
  - Workflow filename：`release.yml`（只写文件名）
  - Environment name：留空（workflow 不使用环境）
  - Allowed actions：勾选 **npm publish**（直接发布；不要只留 stage publish）
  - 保存。也可用 npm CLI（要求 npm ≥ 11.15.0 且账号开启 2FA）：先在仓库根执行一次 `npm login --auth-type=web --registry=https://registry.npmjs.org`，再执行 `npm trust github dsh-pdf-workbench --repository minggemofashi/dsh-pdf-workbench --file release.yml --allow-publish`，用 `npm trust list dsh-pdf-workbench` 核对。
- **有效期**：新建的 Trusted Publisher 必须在 **2 天内完成第一次成功发布**，否则配置过期；过期就删除后重建。建议等下一次正式版准备发布时再做这次配置。
- **Provenance**：GitHub Actions + Trusted Publishing 会自动生成 provenance，不需要额外传 `--provenance`；公开仓库/公开包即可。发布后可在 npm 包页面看到 provenance。
- **安全建议**：首次发布成功后，可在 npm → Settings → Publishing access 选择「Require two-factor authentication and disallow tokens」，这只禁用传统 token 发布，不影响 Trusted Publishing；需要保留人工兜底时先不要改。
- **市场**：workflow 会创建 GitHub Release 并附 zip/tgz，但不会自动改 `awesome-dsh-plugin` 市场条目；市场仓库的同步仍是单独一件事。
- **失败/重试**：npm 尚未发布时可修因后重跑 workflow；如果 npm publish 已成功但 Release 失败，不要重跑整个 workflow（会撞已存在版本），先查 run 日志并手动补 Release。首次 npm 侧未配置好时不要推 `v*` tag，否则自动流程会失败。
- **本地检查**：workflow 运行仓库全部 `test/*.test.mjs`；`.dsh-scratch` 的仓库外检查和真实入口手测仍由发版前后的人工/AI 证据负责。

**npm 侧未配置或 workflow 故障时的兜底**：按 §3–§8 手动执行。手动发布的同一版本不要再次推 `v*` tag，以免自动流程撞版本号；反过来，若自动流程已经发出 npm 版本，也不要用手动 staged 流程重发同一版本。

## 10. 失败处理

- 构建/检查失败：停止，退回 programmer；ci 不改代码、不改测试来“修好”。
- 已打 tag 但 Release 失败：记录状态，核对 tag 与提交，再重试或重建；不要在错误 tag 上继续。
- npm 发布后发现严重问题：不要覆盖已发布版本；按补丁版本修复后重新发布。需要撤回/弃用版本时先问用户。
- 任一渠道状态不明：停在“未完成”，逐项复核；不把部分成功说成发布成功。

## 11. 不要做

- 不在用户没明确要求时发布（demo 或正式版都一样）；没问清发布类型时也不发布。
- 不跳过每次先问「demo 还是正式版」；正式版不自选版本号；demo 不得升正式版本号、用 `vX.Y.Z` tag、写正式 CHANGELOG、归档 `next.md`、发 npm/改市场或上传 tgz；demo 必须 `prerelease=true` 且只附 demo zip。
- 不从脏工作目录发布 npm。
- 不把 2FA 码、密码、token 写进对话、日志或仓库。
- 不在构建失败时改业务代码“修好构建”。
- 不在 npm 版本可见前更新市场 tarball。
- 不把 `docs/RELEASE.md` 的历史命令删掉或重新设计流程；要改先问用户。
