# 待发布批次（自 v1.7.4 起）

> 本文件记录 v1.7.4 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.7.4.md（2026-12-05，其中前半部分实际发布在 v1.7.3）。

## 附：本批之后仍待做

- 拆卷在真实库的端到端复跑：`--split-volumes` 已能带书签裁剪，但还缺一次「整库 9 本整本 → 逐卷拆章」的完整验收。
- 真 `agentPresets.register` 预设（契约面改动，需用户确认后单独一轮）。
- 市场 PR #21278 合入后，确认上游 `Sync READMEs from data/plugins` 为 success。
- 工作区门禁的真机确认：无工作区点「新建拆分会话」→ 弹选择器 → 取消 → 出现提示。
