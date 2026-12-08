# 待发布批次（自 v1.8.0 起）

> 本文件记录 v1.8.0 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.8.0.md（2026-12-08）。

## 附：本批之后仍待做

- 拆卷在真实库的端到端复跑：`--split-volumes` 已能带书签裁剪，但还缺一次「整库 9 本整本 → 逐卷拆章」的完整验收。
- 市场 PR #21278 合入后，确认上游 `Sync READMEs from data/plugins` 为 success。
- `article_pdf` 的 `markdown_path`（让模型直接指一个已写好的 `.md`）尚未实现；当前 `reuse_last` 覆盖了“失败后改暂存稿再排”，但没有任意路径入口。
- 编译错误的结构化摘要：LaTeX 已从 `doc.log` 回第一条 `!` 错误；Typst 的 stderr 仍受沙箱 `stdio:'ignore'` 限制，需要让 Python 工具写 `.err` sidecar 才能对齐。
- 全局「默认输出 chat / pdf / both」设置尚未做。
- Markdown 版 handout 还排不出 04 的 `stmt`/`prf`/`aside` 题框，需要模型走 `.tex` 模板。
