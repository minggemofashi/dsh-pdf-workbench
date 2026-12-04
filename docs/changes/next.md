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
