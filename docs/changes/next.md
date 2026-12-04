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
