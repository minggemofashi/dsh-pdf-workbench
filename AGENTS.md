# Agent 硬约束（dsh-pdf-workbench）

仓库：本文件所在目录，DSH 插件 **dsh-pdf-workbench**（“PDF 阅读”）。
本文件只放硬约束、改完必跑的验证命令和文档指针；教程、任务流转、发布与 CI 细节放 `docs/`。
用户当前明确指令优先于本文件；不确定时停下来问，不猜。

## 0. 默认省钱档（用户 2026-12-23 固化）

- 本仓库默认执行用户全局 `~/.dsh/AGENTS.md` 的省钱档；下列与本档冲突的“每轮更新手册卡/README、默认并行子智能体、固定波次、全量或矩阵验证”等，按省钱档从简：一个执行单元；默认不开子智能体；本轮只写 `docs/changes/next.md`，手册/README 延后到用户验收或发版前集中更新；默认不跑全量、不重复探针。
- 预算默认：小修 ¥5、普通执行单元 ¥10、新功能或根因排查 ¥20；超过先停下汇报，不静默追加。用户当次给预算时用用户值。
- 省钱档不降低质量底线：语法检查、直接相关定向测试、必要的真实入口复现、失败如实记录仍必须做；真实付费调用仍需当次明确授权。
- 用户当次要求“质量优先 / 并行 / 写全套文档”时，按用户当次要求执行；`docs/roles/` 中与本档冲突的默认步骤以本档为准。

## 1. 角色与会话

- **单会话单任务**：一个会话只做一件事；按任务阶段切分，不按时间或 bug 数量切分。
- **开工先读两手册**：每次改 UI/功能前先读 `docs/dev-manual/common-bugs.md`（常见 bug 人读入口）和 `docs/dev-manual/feature-paths.md`（功能路径人读入口），按需点开同目录 `cases/`、`features/` 细卡；目录/维护规则见 `docs/dev-manual/README.md`。再读 `docs/changes/next.md` 顶部当前口径与 `docs/todo.md`；先列功能对齐表，不重搭已有流程，收尾必须更新对应手册卡。
- **手册冲突必问（用户固化规则）**：后续开发中，如果用户的新要求、现有代码/数据、测试/验证结果或其它资料与 `docs/dev-manual/**` 手册树中的任何记载**有矛盾**，先停止相关改动，向用户说明“手册位置 + 手册写的是什么 + 现在的矛盾/需求 + 可选项与影响”，等用户明确裁决后再继续。**不得擅自判定手册过期并改手册，也不得默默按手册拒绝新需求或硬按其中一边实现**；用户裁决后再同步改实现与手册/事故卡，并记录这次裁决。纯排版/链接修正不算事实矛盾。
- **单写者 + 自查**：只有 **programmer** 可以修改业务代码（含 `locale/*.json` 等纯字符串值）。programmer 完成后先按自查清单自查，再交用户手测；不再设独立 code-reviewer / tester 常驻角色。
- **需求只在对话里**：`requirements` 把用户想法写成需求块，直接发给 programmer；不写 `docs/requirements/`、不落盘。
- **CI 独立与发布类型**：只有 `ci` 可以在用户明确要求时发布；**CI 每次更新前必须先问用户「这次是 demo 还是正式版？」**。日常更新只发 **GitHub Pre-release demo**：新 tag `demo-YYYYMMDD-<7位短sha>`、`prerelease=true`、只附 demo zip；不升正式版本号、不发 npm、不改市场、不归档 `next.md`。**只有用户明确选正式版才走全量发布，且动手前必须先问用户本次版本号，不得自选**。programmer 不做任何发布动作；细节见 `docs/ci.md` §1/§2A 与 `docs/roles/ci.md`。
- **验证与成本（用户固化，适用每一次开发）**：按改动面做**最小充分验证**。小 bug 只做语法检查、受影响的定向测试和一次真实数据只读检查即可；**默认不跑全量、不搭浏览器矩阵、不反复截图**。**不主动调用真实模型、OCR、翻译等付费或外部生成**，只有用户当次明确要求才可花钱，否则用已有 Markdown、缓存、fixture、假模型或只读数据。触及 UI/iframe/交互、缓存/存储/schema、并发或受保护契约时，验证随风险升级：加一条最接近真实入口的最小复现或**一个**真实浏览器场景，不能以“省测试”为由跳过直接受影响的检查；无法稳定验证就停并说明。`docs/changes/next.md` 必须如实写跑了什么、没跑什么、哪些留待用户重启手测。本规则常驻，后续交接不再重复抄写。
- 角色文档是行为边界。开工前先读 `docs/roles/<你的角色>.md`；不得越出其中“禁止”一节。
- 任何角色文档的变更必须经用户明确确认后才落盘；确认前只写提案。
- 高风险改动（3 个及以上文件、触碰受保护契约、数据迁移）可应要求临时开一次独立只读复核；它不是常驻门禁。
- 上下文出现稀释信号（重复确认过的事、忘记文件位置、规则自相矛盾、压缩后丢失未落盘的结论）时，按角色文档交接并换会话，不靠感觉硬撑。
- **会话结束前，值得保留的结论必须写进指定文件**；未落盘视为丢弃。
- **改动留痕（硬性）**：每个执行单元收尾必须更新 `docs/changes/next.md`：用户可感知的变化、入口（文件+函数）、原因、契约影响、验证命令与退出码、风险/未覆盖，以及一段可直接进 CHANGELOG 的用户可读草稿。**没更新视为未完成**；ci 不得只凭会话口头结论发版，必须对照该文件与 `git diff` 审阅。
- **会话预算**：单会话超过 300–500 步必须交接换新会话；按波次（3–5 个单元）开工，不按周开巨会话；只读相关文件，不整本读 `client.js` 或全量历史。详见 `docs/decisions.md` DEC-0011。

## 2. 代码修改

- 先复现、再定位根因，**先定位后修**；没有稳定复现不改代码，不用特判、延时、遮罩掩盖症状。
- **最小修复**：只修根因，不重构、不重命名、不清理无关逻辑、不顺手改行为/文案/默认值。
- 改动超过 2 个文件（3 个及以上）必须先出计划并等用户确认。
- 公共接口、事件名、配置结构、数据 schema、受保护文件不得擅自改动；需要动时先出计划并等用户确认。
- 受保护契约至少包括：公开包接口与 `package.json` 的 `exports` / `engines` / `dsh` 配置、`cordis.patch.yml`、`/pdfdesk/*` 路由、locale 键结构、Host/浏览器共享的事件名、`~/.dsh/pdfdesk/` 与 `.pdfdesk/` 的存储键和 sidecar 结构。
- **纯文案通道**：只改纯字符串值（`locale/*.json` 的值、独立文案常量）的 diff 仍由 programmer 落地；不得改 key、层级、占位符、条件分支或逻辑；必须过语法校验与构建，并跑受影响的 smoke，不重复完整功能测试。内联字符串、prompt、错误分支、危险操作流程按正常代码变更走自查与用户手测。
- 验收标准只能来自需求块、用户当前指令或本文件；实现者不得自定、放宽验收标准。
- 测试子 Agent 的验收标准必须来自需求块、用户指令或本文件，不得由 programmer 自定。
- 模块化边界检查并入 programmer 的自查清单；不新增第三套状态/动作/菜单。
- **先联动再动手**：改动前列出并检查对主阅读器/右侧预览、单页/连续/双语/叠加、工具/撤销/导出/打印、快捷键/设置、localStorage/Host 存储、旧数据兼容的影响；只改当前入口视为未完成。
- **交互功能先确认参照**：开始交互类功能前向用户确认可模仿的目标产品/截图；用户说没有时按主流产品取舍并写进计划，不再逐项追问。
- **跨视图同步默认不新增**：先写原因、影响视图、回退方式并请用户确认；程序性滚动/回填不得发布页码（回声抑制）。
- `client.js` 是组装层，不是功能仓库。不得出现第三份页状态、第三套 `annotDown/annotUp`、第三套菜单动作；模块边界见 `docs/decisions.md`。
- Host 不得直接访问未声明 inject 的 `ctx.<service>`，用 `ctx.get('<service>')`。
- 不新增工具条按钮；用户明确要求除外。
- 客户端改动不能热更新，改完需重启验证；不要向用户承诺 HMR。
- 不向用户索要 2FA 码、密码或 token；不把 token 打印到日志或对话。
- 不用 PowerShell 的 `Get-Content` / `Set-Content` 读写含中文的 UTF-8 文本；用编辑器、Node 或本仓库的读写工具。

## 3. 仓库与发布边界

- **默认只本地提交通档，不发版**：只有用户明确说「发布 / 发版 / 更新 / 推送」时，才按 §1 的发布类型门禁行动（先问 demo 还是正式版；demo 只发 GitHub Pre-release，正式版才全量发布）；不要每轮追问“要不要发布”。
- 发布只能由 **ci** 执行，且必须已核对 programmer 的任务结果（diff 范围、根因、验证命令与退出码、未覆盖项）与用户手测结论；发布细节见 `docs/ci.md`。
- ci 不改 `src/`、不改测试；构建失败时停止并退回 programmer，不通过改代码“修构建”。
- 不自动修改 CI 配置；需要新建或修改 CI / Trusted Publishing 时，先由用户确认方案。
- `cordis.patch.yml` 必须保持中性，不写具体书库路径；真实书库由运行时的 `~/.dsh/pdfdesk/libraries.json` 管理。
- 不进 git：`node_modules/`、`dist/`、`.dsh-scratch/`、临时文件、任何带本机绝对路径或凭据的文件。
- 不提交个人目录绝对路径、API Key、token、密码；提交前用 `git diff --cached` 检查。
- 仓库里允许并应持久化的项目记忆：`docs/roles/`、`docs/todo.md`、`docs/decisions.md`、`docs/features.md`、`docs/copy/`、`docs/changes/`、`CHANGELOG.md`、`test/`（架构与规则测试）、`scripts/arch-snapshot.mjs` 与 `scripts/check-routes.mjs`（契约守门）；`docs/requirements/`、`docs/reviews/`、`docs/tests/` 是历史记录，保留但不新增（需求块只在对话/任务里，不落盘）。临时草稿和含个人信息的诊断仍放仓库外。
- CI 细节、发布命令和历史坑只在 `docs/ci.md` / `docs/RELEASE.md`，不要搬回本文件。

## 4. 改完必跑的验证（按改动面取最小充分集）

> 按 §1「验证与成本」：下面列出的检查按改动面取**直接相关的子集**，不是每轮全部跑；不默认追加全量、浏览器矩阵或真实模型调用。触及 UI/iframe、渲染、存储、并发或契约时，不能只靠静态/单测：至少做一条最接近真实入口的最小复现，必要时保留一个真实浏览器场景，并如实记录未覆盖项与待用户手测项。

在仓库根目录执行：

```powershell
node --check client.js
node --check index.js
Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }
```

- 改了 Host 路由/契约后，再跑三条仓库内守门测试（纯 Node，沙箱可跑）：

```powershell
node scripts\arch-snapshot.mjs      # 路由 / locale / localStorage / 端点快照零 diff
node scripts\check-routes.mjs       # 域模块不引用未导入/未提供的名字，工厂都已注册
node test\shelf-tree.test.mjs       # 书架树规则
```

- 改了存储层（`src/host/stores/`）后，再跑 `node test\stores.test.mjs`（schema 版本、原子写、坏文件读默认）。
- 另外七条架构测试守着登记表与模块边界，改到相关处必跑（纯 Node，沙箱可跑）：

```powershell
node test\client-modules.test.mjs     # 跨模块漏 import / 循环依赖
node test\hook-bindings.test.mjs      # 域 hook 返回 / paneProps 表面 vs 页面（S57-FIX1/FIX4 那类崩）
node test\shelf-actions.test.mjs      # 归属写入动作（唯一写入口）
node test\settings-tabs.test.mjs      # 设置页签登记表
node test\events.test.mjs             # 跨包事件登记表
node test\figure-types.test.mjs       # 配图类型登记表
node test\tools.test.mjs              # 工具登记表
```

- **`client.js` 是构建产物**：浏览器端改动改 `src/client/`（当前是 `src/client/entry.js`），然后 `npm run build:client`；不要手改 `client.js`（`test/client-build.test.mjs` 的 sha256 会抓陈旧产物）。改了浏览器端还要跑 `node test/client-build.test.mjs`。
- 改了 `src/client/` 或 vendor UI 后，再跑 `npm run build:host-ui`；失败就停下排查，**不要改构建链掩盖失败**。
- 发布或验收前的分发构建：`powershell -ExecutionPolicy Bypass -File .\build-dist.ps1`。
- 仓库外测试脚本在仓库上一级工作区执行（存在才跑，改动相关项必跑；发版跑与改动相关的全部 `*test*.mjs`）：

```powershell
# 先 cd 到仓库上一级工作区
node .dsh-scratch\check-keys.mjs
node .dsh-scratch\check-deps.mjs
node .dsh-scratch\host-test.mjs
```

- 失败不提交，不判通过。`node --check` 通过不等于自查或用户验收通过。
- 文档-only 改动不强制跑上述命令；必须检查链接、文件名与引用路径。

## 5. 文档指针

| 要做的事 | 先读 |
| --- | --- |
| 判断当前该谁做、拆几个会话 | 队长 + `docs/roles/programmer.md` |
| 把模糊需求问清、写成需求块 | `docs/roles/requirements.md`（只在对话里，不落盘） |
| 实现一个执行单元 | `docs/todo.md` + `docs/roles/programmer.md` |
| 新增一个接口 / 设置项 / 存储域 / 工具 / 图类型 / 跨包事件 / 存储键 | `docs/EXTENDING.md`（六张登记表的固定步骤） |
| 收尾写改动记录（给 ci 审阅） | `docs/changes/README.md` + `docs/changes/next.md` |
| 收到「要更新 / 发版」指令，先过一遍 | `docs/PREFLIGHT.md`（数据面：新落盘进不进备份；环境面：新命令的依赖自带环境有没有；契约面：schema/快照） |
| 发布 | `docs/roles/ci.md` + `docs/ci.md` |
| 查已定架构/被否决方案/隐性契约 | `docs/decisions.md` |
| 真机验收矩阵（补充） | `docs/TESTING.md` |
| major 的功能/README 事实核对 | `docs/features.md` + README |
| 用户可见的版本变化 | `CHANGELOG.md` |

## 6. 文档冲突

优先级从高到低：**用户当前明确指令 → 本文件 → `docs/decisions.md` → `docs/roles/*.md` → 其他文档**。
发现文档互相矛盾时，停止执行，向用户说明冲突点；不要自行选一个解释继续做。
**与 `docs/dev-manual/**` 手册树发生矛盾时一律先问用户**（见 §1「手册冲突必问」）：即使用户新指令或现有代码看起来能证明某一方，也先请用户确认“要改实现还是改手册/这是新需求”，得到明确答复前不继续。用户确认后的结论写回对应功能卡/事故卡/入口（必要时 `history/evolution.md`），并把裁决写进 `docs/changes/next.md`。
