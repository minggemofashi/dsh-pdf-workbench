# 开发手册树

> 给 programmer 的长期工作手册，也给用户留一个能直接看懂的入口。
>
> **开工前先读两份入口**：[常见 bug](common-bugs.md) · [功能实现路径](feature-paths.md)。需要细节时再点每条的“详情”链接。

## 这套手册怎么用

1. 改任何已有界面前，先看 `common-bugs.md` 里有没有同类事故，再看 `feature-paths.md` 找当前功能该走哪条链。
2. 需要动手前，打开 [功能对齐清单](workflows/feature-parity-checklist.md) 填一遍：旧功能、数据来源、可复用实现、验证方法、未覆盖。
3. 改完后：
   - 修 bug：在 [常见 bug](common-bugs.md) 的速查表加/改一行，并在 `cases/` 增改一张事故卡；
   - 改功能/加功能：更新 `features/` 对应功能卡，必要时改 [功能实现路径](feature-paths.md) 的地图；
   - 给事故卡和功能卡补上真实测试、证据和风险，不把聊天结论留在聊天里。
4. 只有需要证据时才去翻 `docs/changes/next.md`、历史提交和交接；**那些是原始记录，不是主手册**。

## 目录树

```text
docs/dev-manual/
├─ README.md                          ← 本页：读法、目录、维护规则
├─ common-bugs.md                     ← 人读入口：常见 bug 速查（短）
├─ feature-paths.md                   ← 人读入口：功能地图与复用路径（短）
├─ workflows/
│  └─ feature-parity-checklist.md     ← 改旧功能前的对齐表模板
├─ cases/                             ← AI 细读：历史事故卡（按 CB-xx 编号）
│  ├─ CB-01-rebuild-loses-flow.md
│  ├─ CB-02-canonical-scaffold-no-target.md
│  ├─ CB-03-regenerate-and-reopen-continuity.md
│  ├─ CB-04-dark-theme-missing.md
│  ├─ CB-05-embedded-controls-and-host-chrome.md
│  ├─ CB-06-static-tests-vs-real-host.md
│  ├─ CB-07-cache-versions-and-reload.md
│  ├─ CB-08-input-races-and-scroll.md
│  └─ CB-09-requirement-drift-and-data-migration.md
└─ features/                          ← AI 细读：当前功能卡（实现路径与验收效果）
   ├─ reading-workspace.md
   ├─ exercises.md
   ├─ scaffold-task.md
   ├─ mindmap.md
   └─ notes-chat.md
```

## 为什么这样组织（先评估）

**科学、对开发有帮助的部分：**

- **分层**：两份入口保持短、用用户能懂的话；详细代码指针、测试、风险放到链接后面的卡里，需要时再查，避免上下文被长文淹没。
- **按问题检索，不按时间堆积**：事故卡按“症状/根因/修复/防回归”组织，比按日期堆的开发记录更容易在下次返工前查到。
- **和测试绑定**：每条常见 bug 都尽量指向一个可执行的回归测试或浏览器验证；文字手册只是索引，真正兜底的是测试和真实点击。
- **可生长**：新 bug 长出事故卡，新功能长出功能卡；入口只加一行链接，树可以变大而入口不烂。

**它不能代替的：**

- 文档本身不会阻止 AI 犯错；必须配合 **AGENTS / programmer 角色卡的开工必读**、**真实测试**、**收尾更新手册** 三条约束。
- 它不存流水账、不复制 `docs/changes/next.md`。原始变更记录只当证据；可复用的结论才进手册。
- 写“已修复”之前必须问：有哪条真实链路或测试证明？没有就写“待手测/未覆盖”。

**三条硬维护规则：**

1. **入口必须短且人读**：`common-bugs.md`、`feature-paths.md` 不塞长代码，只留结论、检查动作和链接；细节进 `cases/` / `features/`。
2. **修 bug 就长一张卡**：一个事故对应一个 CB 编号；通用教训写进入口速查表，证据写进事故卡。重复的只更新原卡。
3. **改功能就同步功能卡**：入口、数据流、写盘、缓存版本、主题、测试有变化，必须改 `features/` 对应卡；不把“应该实现什么效果”只留在脑中。

## 当前基线

- 日期：2026-12-20。
- 代码基线：`main` 上 T-20261220-H18 之后（以 `git log -1` 为准）。
- 手册主入口：[常见 bug](common-bugs.md) · [功能实现路径](feature-paths.md)。
- 代码是最终事实；手册有冲突时先以代码/测试核实，再更新手册，不拿旧手册当挡箭牌。
