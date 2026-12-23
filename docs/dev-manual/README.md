# 开发手册树（整个项目）

> 给 programmer 的长期工作手册，也给用户留一个能直接看懂的入口。
> **范围是整个项目，不只是最近几轮**：从 v0.14 起始版本、阅读/标注/翻译/白板、书库/备份/设置，到笔记、聊天/通用会话、习题、数学配图、新思维导图、构建发布。历史依据来自全部 `docs/changes/v*.md`、`next.md`、`decisions.md`、README 与当前源码/测试。
>
> **开工前先读两份入口**：[常见 bug](common-bugs.md) · [功能实现路径](feature-paths.md)。需要细节时再点每条的“详情”链接。

## 这套手册怎么用

1. 改任何已有界面前，先看 `common-bugs.md` 里有没有同类事故，再看 `feature-paths.md` 找当前功能该走哪条链。
2. 需要动手前，打开 [功能对齐清单](workflows/feature-parity-checklist.md) 填一遍：旧功能、数据来源、可复用实现、验证方法、未覆盖。
3. 改完后：
   - 修 bug：在 [常见 bug](common-bugs.md) 的速查表加/改一行，并在 `cases/` 增改一张事故卡；
   - 改功能/加功能：更新 `features/` 对应功能卡，必要时改 [功能实现路径](feature-paths.md) 的地图；
   - 给事故卡和功能卡补上真实测试、证据和风险，不把聊天结论留在聊天里。
4. 只有需要原始证据时才去翻 `docs/changes/next.md`、历史归档、提交和交接；**那些是原始记录，不是主手册**。需要知道“有哪些东西已退役/被撤回”时看 [演变与退役](history/evolution.md)。

## 目录树

```text
docs/dev-manual/
├─ README.md                         ← 本页：读法、维护规则
├─ common-bugs.md                    ← 人读入口：常见 bug 速查（短）
├─ feature-paths.md                  ← 人读入口：全项目功能地图（短）
├─ workflows/
│  └─ feature-parity-checklist.md    ← 改旧功能前的对齐表模板
├─ history/
│  └─ evolution.md                   ← 版本主线 + 已退役/已撤回路径
├─ cases/                            ← AI 细读：54 张历史事故卡
│  ├─ CB-01…CB-09                    重建/习题/深色/嵌入/测试/缓存/输入/需求
│  └─ CB-10…CB-54                    PDF、标注白板、翻译、OCR、笔记、书身份/备份、外壳、聊天、导图、发布、studio 画布交互、疑问裁图、连续疑问框/自动收起首帧
└─ features/                         ← AI 细读：15 张功能卡（当前能力/路径/契约/测试）
   ├─ reading-workspace.md           阅读器外壳、舞台、iframe、主题
   ├─ pdf-reading.md                 PDF 模式/渲染/位置/索引/选字
   ├─ annotations-blanks.md          标注/疑问/白纸/文档隔离
   ├─ translation-ocr.md             翻译三视图/缓存/Typst/OCR 持久化
   ├─ library-import-backup.md       书库/书架/导入拆分/备份/书身份
   ├─ settings-environment.md        9 设置页/快捷键/主题/环境/可选外接
   ├─ chat-sessions.md               章节答疑/前缀/FLUX/语音
   ├─ general-chat.md                通用会话/附件/问题 HTML/只读工具
   ├─ notes.md                       准备页/按节生成/草稿恢复/反思
   ├─ html-artifacts.md              HTML 产物/笔记页/题框/打印导出
   ├─ exercises.md                   章节习题（legacy + canonical）
   ├─ scaffold-task.md               同逻辑/按逻辑/自动拆解任务
   ├─ math-figures.md                旧插图工作台/旧图库/旧导图/figure_render
   ├─ mindmap.md                     新思维导图/双读法/专注/全屏
   └─ architecture-build.md           架构/存储/测试/构建/发布
```

## 为什么这样组织（先评估）

**科学、对开发有帮助的部分：**

- **分层**：两份入口保持短、用用户能懂的话；详细代码指针、测试、风险放到链接后面的卡里，按需查看，避免上下文被长文淹没。
- **按问题检索，不按时间堆积**：事故卡按“症状/根因/修复/防回归”组织，比按日期堆的开发记录更容易在下次返工前查到；功能卡按“应达到效果/复用路径/契约/未覆盖”组织。
- **整个项目、历史为证**：功能地图覆盖全模块，54 张事故卡来自 v0.14→v2.1.1 的归档事故 + 本轮审计/手测发现（包括 H16 的 iframe 权限接错位置、H21 studio 跳过滚轮缩放），不是“从现在才开始记”。
- **和测试绑定**：每条常见 bug 都尽量指向一个可执行的回归测试或真实浏览器验证；文字手册只是索引，真正兜底的是测试和真实点击。
- **可生长**：新 bug 长出事故卡，新功能长出功能卡；入口只加一行链接，树可以变大而入口不烂。

**它不能代替的：**

- 文档本身不会阻止 AI 犯错；必须配合 **AGENTS / programmer 角色卡的开工必读**、**真实测试**、**收尾更新手册** 三条约束。
- 它不存流水账、不复制 `docs/changes/next.md`。原始变更记录只当证据；可复用的结论才进手册。
- 写“已修复”之前必须问：有哪条真实链路或测试证明？没有就写“待手测/未覆盖”。旧 README/旧 `features.md` 与手册有冲突时先核实；但**只要开发、新需求、现有代码/数据或测试与 `docs/dev-manual/**` 的手册记载有矛盾，就必须先停下问用户**（见下方第 5 条），不能擅自改手册或按一边继续。
- 手册不声称模型生成/OCR 内容“正确”；只记录机制、质量门与限制，事实/公式仍需核验。

**维护硬规则：**

1. **入口必须短且人读**：`common-bugs.md`、`feature-paths.md` 只留结论、检查动作和链接；细节进 `cases/` / `features/` / `history/`。
2. **修 bug 就长一张卡**：一个事故对应一个 CB 编号；通用教训写进入口速查表，证据写进事故卡。重复的只更新原卡。
3. **改功能就同步功能卡**：入口、数据流、写盘、缓存版本、主题、测试有变化，必须改 `features/` 对应卡；不把“应该实现什么效果”只留在脑中。
4. **旧资料只作证据**：阅读 `docs/changes/v*.md` 等后，把可复用结论提炼进手册；不要往手册整段搬日志，也不要把过期文档口径照抄（例如 `docs/features.md` 基线 v2.0.0、`docs/TESTING.md` 4 页签、TRANSLATION.md 头部“未实现”）。
5. **手册矛盾必问用户（2026-12-20 用户固化）**：后续开发中，只要用户新要求、当前代码/数据、测试结果或其它资料与**本手册树**（本目录及 `cases/`、`features/`、`history/`、`workflows/`）的任何记载有矛盾，先停止相关实现，不得擅自判定手册过期、自行改手册、默默按手册拒绝新需求或硬按一边继续。必须向用户说明这四项，等用户明确裁决：
   - **位置**：手册文件 + 小节/条目；
   - **手册原意**：它记载了什么；
   - **当前矛盾**：新需求/代码/测试是什么、和手册哪里冲突；
   - **可选做法及影响**：改实现 / 改手册 / 作为新需求另立口径，各自会影响什么。
   用户确认前不改相关代码和手册事实；确认后再同步实现、对应功能卡/事故卡/入口（必要时 `history/evolution.md`），并把裁决写入 `docs/changes/next.md`。纯排版/链接笔误不构成事实矛盾。

## 当前基线与来源

- 日期：2026-12-20。
- 发布基线：package `2.1.1`；本仓库 `main` 上 H19–H23 为未发布的本地批次（以 `git log -1` 与 `docs/changes/next.md` 顶部为准）。
- 手册扩写依据：`CHANGELOG.md`、`docs/changes/v*.md`、`docs/changes/next.md`、`docs/decisions.md`、`docs/features.md`、README、当前源码与测试；由六个只读调研底稿汇总，不替代源码。
- 主入口：[常见 bug](common-bugs.md) · [功能实现路径](feature-paths.md) · [项目演变](history/evolution.md) · [对齐清单](workflows/feature-parity-checklist.md)。
- 文档守门：`test/dev-manual.test.mjs` 检查链接、结构、入口长度、全部事故/功能卡从入口可达、CB 编号唯一；改动手册后跑它。
