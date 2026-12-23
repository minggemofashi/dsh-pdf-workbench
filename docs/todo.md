# 待办 · 最小可执行单元

> **维护者：队长/用户**。programmer 只按“状态”规则更新自己单元的状态，不改范围、验收标准或增删单元。
> 这里只放已经拆好的执行单元；未拆清的需求留在对话/任务里，不进入本文件。
> **2026-11-25 组织收缩（DEC-0012）**：只剩 `requirements` / `programmer` / `ci` 三张身份卡，默认单会话；本文件下方历史记录中出现的 boss / auditor / code-reviewer / tester / release-manager 等角色名保留原样，仅作历史，不再生效。
> **2026-11-24 试跑例外**：本批 5 条用户实测候选均登记在本文件；U2/U3 为阻塞项，未拆清前不得进入 programmer。本批验收口径来自用户直接指令，已写入各单元详情。

## 验收总表（2026-11-30）

> A–I 九个未发布单元与更早挂着的验收项，统一记在 [`docs/archive/acceptance/验收清单-2026-11-30.md`](archive/acceptance/验收清单-2026-11-30.md)：一次重启、一张勾选表。用户 2026-11-30 指示：**验收单独记，方便以后一起测**。
> **换窗口开工先读**：仓库上一级 `archive/handoffs/PDF阅读插件-交接-2026-11-30-2.md`（2026-11-30 21:30，A–M 全量与下一步计划）。

## 入队规则

一个单元必须满足：

- **一件事**：一个会话可以完成，且只有一个用户可感知的结果。
- **有边界**：写明涉及的文件/模块；预计超过 2 个文件时，执行前必须另出计划等确认。
- **有验收来源**：只能引用 `docs/requirements/` 的具体小节或 `AGENTS.md` 的硬约束，不能写“看起来正常”。
- **有依赖**：前置单元、环境、数据或用户确认写清楚；依赖未满足不标为可执行。
- **不打包**：不把“顺便修一下”“顺手重构”塞进同一单元；同类但独立的修复拆成独立单元。
- **不重复拆解**：同一个结果被拆成多个会话反复规划时，boss 必须退回原因，不再继续切碎。

## 状态与报告

| 状态 | 含义 | 谁写入 |
| --- | --- | --- |
| `待执行` | 已拆好，等待 programmer | 队长 |
| `进行中` | 当前会话正在做 | programmer |
| `待用户验收` | programmer 自查完成，等用户手测 | programmer |
| `退回执行` | 用户手测不通过，回到 programmer | 用户/队长 |
| `阻塞` | 缺依赖/需要用户确认；必须写明阻塞原因 | 当前环节 |
| `完成` | 用户手测通过；是否发布另见 `CHANGELOG.md` / Release | 用户/队长 |
| `已关闭` | 用户确认无需修复/取消，或现象不再出现；**不等于发布** | 用户/队长 |

状态只能按 `待执行 → 进行中 → 待用户验收 → 完成` 前进；用户手测不通过用 `退回执行`。`已关闭` 是终态，与发布无关。当前环节只改状态列，不改执行单元、验收来源、影响范围、依赖。队长负责新增、拆解、优先级、验收来源和关闭；不追每次交接。

证据规则：不再新写 `docs/reviews/` / `docs/tests/` 报告；证据留在 programmer 的任务结果或对话里（命令、退出码、文件:行号、未覆盖）。历史报告保留不删；“报告”列保留给历史单元，新单元留空。

## 优先级

- `P0`：阻断性 bug、数据损坏、安全问题，或正在阻断发布。
- `P1`：明确的用户可见缺陷或已承诺的功能。
- `P2`：体验优化、文档补齐、非阻断清理。

## 当前队列（2026-11-24）

> **本轮试跑**：用户实测 5 条产品 bug（项目 v1.4.0）。这些是已报 bug，不是需求访谈；按用户指令直达 programmer，不走 auditor / feedback-collector。
> **本轮只派发 `T-20261124-01`（U1）**；U2/U3 为阻塞候选，补齐复现/预期后再拆；U4/U5 为后续独立单元，本轮不执行。5 条不得合并成一个“右栏修复”单元。
> **验收来源**：本批为用户 2026-11-24 直接指令（U1 验收 1–4，U4/U5 现状/预期/验收），已写入单元详情；用户当前指令优先于一般“验收来源只能引用 `docs/requirements/` 或 `AGENTS.md`”的规则。programmer 不得自定或放宽验收标准。
> **优先级**：P1 的 U2/U3 因缺复现而阻塞，所以首轮先派 P2 的 U1；执行顺序不等于优先级。
> **发布**：本轮不发布；5 项均为 bug 修复，按 patch 级，实际发布须用户另行明确指令。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接角色 | 状态 | 报告 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261124-01 | P2 | 无翻译件或翻译中时，主阅读器右侧竖排工具条与右侧预览顶部工具条的“叠加”入口同时禁用 | `client.js`：`ReaderView` 竖排工具条 + `SidePdfView` 顶部工具条；翻译可用性/翻译中状态的单一来源 | 用户 2026-11-24 指令 U1 验收 1–4 + W3 补充裁决（详见单元详情） | 先复现；≥3 文件或触碰共享状态契约须先出计划等确认 | programmer | 完成 | docs/tests/T-20261124-01.md |
| T-20261124-02 | P1 | 右侧预览 PDF 疑问框功能不可用（已关闭） | `client.js`：`SidePdfView` 疑问工具/疑问层 | 用户 2026-11-24 报告 U2；2026-11-24 用户确认现象自行恢复正常，取消修复 | 已关闭：无代码改动；若在同一 commit 或其后台复现，重开并附最小复现 | programmer | 已关闭 | — |
| T-20261124-03 | P1（暂定） | 右侧预览连续模式手形工具无法平移页面 | 待复现：`SidePdfView` 手形/`scrollGrab`/连续视图事件接线 | 用户 2026-11-24 报告 U3（报为 bug，视为预期应可用；若复现证明仅设计如此，停下交 boss/用户） | 先复现再最小修复；不得与 U2 合并 | programmer | 完成 | docs/tests/T-20261124-03.md |
| T-20261124-04 | P2 | 右侧预览 PDF 右键菜单点击外部不关闭 | 待复现：`SidePdfView` 右键菜单/`SIDE_MENU_KIND`/DSH `contextMenus` 或插件 `FallbackMenu` | 用户 2026-11-24 指令 U4 现状/预期/验收 | 独立单元；后续派发，本轮不执行 | programmer | 完成 | docs/tests/T-20261124-04.md |
| T-20261124-05 | P2 | 重命名疑问的输入框透明 | 待复现：疑问重命名输入框（`client.js` `.md-question-input` 附近） | 用户 2026-11-24 指令 U5 现状/预期/验收 | 独立单元；后续派发，本轮不执行 | programmer | 完成 | docs/tests/T-20261124-05.md |
| T-20261124-06 | P2 | 把 U1 最终设计写入 SIDE-PREVIEW 契约文档（chapterKey 翻译事实缓存、右栏自查询、`VIEW_PUBLISHED` 未扩展） | `docs/SIDE-PREVIEW.md` §5.1/§5.2（若涉及）、§6.1.4；对照 `client.js:3241–3474`、`:3154–3157`、`:15875–15886` | DEC-0009（已接受）；`docs/reviews/T-20261124-01.md` Round 2 Suggestion 1 | 解除：设计已定稿；不涉代码，随下次文档批次派发，本轮不派发 | programmer（只改文档） | 已关闭（2026-12-13：右栏 tab 已退役 `c0c27f5` / T-20261213-13；本单元要补的 §5.1/§5.2/§6.1.4 契约随 `docs/SIDE-PREVIEW.md` 整篇标为历史，不再单独补写） | — |
| T-20261124-07 | P2 | 右栏竖排“框选/叠加”与右键菜单同名项在无译文时未禁用（与 U1 门控一致） | `client.js`：`SidePdfView` 竖排工具条与右键菜单同名项（约 `:15894`、`:15465`） | 用户 2026-11-24 报告（右栏右部工具栏无译文时框选按钮未禁用）；`docs/reviews/T-20261124-01.md` Suggestion 1；DEC-0009 | 复用 DEC-0009 共享事实；先复现四态；与 T-08 分开 | programmer | 完成 | docs/tests/T-20261124-07.md |
| T-20261124-08 | P2 | 右栏文本框拖动创建失效（变为点击式生成） | `client.js`：`SidePdfView` 文本工具创建路径（待复现细化） | 用户 2026-11-24 报告（与主阅读器行为不一致） | 先复现再最小修复；≥3 文件或契约先出计划 | programmer | 完成 | docs/tests/T-20261124-08.md |
| T-20261124-09 | P2 | 主阅读器竖排“叠加/框选译文”按钮点击无反应、完全拖不出框 | `client.js`：`ReaderView` 竖排 `mask` 工具激活与拖拽创建路径（待复现细化） | 用户 2026-11-24 报告（有译文时仍点了没反应/拖不出框；无译文按 U1 语义禁用） | 先复现，区分“U1 禁用语义误伤”与“工具断线”；≥3 文件或契约先出计划 | programmer | 完成 | docs/tests/T-20261124-09.md |
| T-20261124-10 | P2 | 框选译文的框无法删除（右栏预览可复现；右键弹菜单但删不掉） | `client.js`：mask 框命中/右键菜单/删除路径与 `SidePdfView` mask 层事件（待复现细化） | 用户 2026-11-24 报告（框选译文的框均不可删除，右键会跳出菜单） | 先复现；优先右栏；不与 T-09/T-08 合并 | programmer | 完成 | docs/tests/T-20261124-10.md |

> 队列非空也不代表所有单元都可领取：U1/U3/U4/U5 已随 v1.4.1 发布（U2 已关闭）；T-07/T-08/T-09/T-10 已修完、过审并经用户 2026-11-24 批量实测通过、已随 v1.4.1 发布（tester 已备案，见 `docs/tests/`）；2026-11-24 用户裁决：审查发现的边角限制统一接受并记录在 DEC-0010（U1 R1–R3、首击观察、T-07/T-09 pressed 与取消语义、译文 PDF 叠加、T-10 无工具右键），不修，遇到相关 bug 再开单元；T-06 随文档批次。
> 仓库外旧计划的 triage 结论原在 `docs/boss-handover.md` §2.1；该文件已随 DEC-0012 退役，历史内容见 git `d8a20d4`。

## 当前队列（2026-11-25 · v1.5 改进）

> **排序已由用户 2026-11-25 确认**：先清可验证的软件缺陷 → 不依赖硬件的功能 → 等数位板复现/视觉判定的项 → 独立项目。执行顺序 ≠ 优先级：#1/#5B 是 P1 但要等复现；#4 用户已定必做，但要先测基线。9 项均无 P0（无数据损坏/安全问题）。
> **2026-11-25 18:20 重排**：T-12（#10 AI 模型）延后，先做更简单的 T-04（#3 书库范围放宽）；T-12 的 S1+S2 已在工作树，S3 待接。当前顺序见《PDF阅读插件-1.5-进度与统计-2026-11-25.md》§5。
> **2026-11-25 19:35 交接**：换会话前的新接手入口是《PDF阅读插件-1.5-交接-2026-11-25.md》（工作区根），含改动清单、陷阱、手测清单与剩余队列。工作树 7 个文件未提交。
> 需求原文与现状证据见 `docs/requirements/2026-11-25-v1.5改进需求.md`（历史记录，不再新增）。DEC-0012 后没有队长角色：本表由用户口头确认、programmer 落盘；范围与验收仍以需求规格为准。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261125-01 | P1 | 单页模式翻页落点：上一页停新页底部、下一页停顶部 | `client.js` 落点区 | 需求 §8.3 + Q8-1…4 = A | 7 条手测已由用户 2026-11-25 通过 | programmer | 完成（未提交） |
| T-20261125-02 | P1 | 右栏顶栏 `⋯` 不再被竖排工具栏截获 | `client.js` `.md-side-bar` 右内边距 | 需求 §6.3 验收 1/2 | 用户 2026-11-25 手测通过（窄栏可点、布局未变） | programmer | 完成（未提交） |
| T-20261125-03 | P1 | 连续模式疑问框不重复加载、PDF 不闪 | `client.js` 疑问加载与疑问层 | 需求 §7.3 | 用户 2026-11-25 手测通过（往回滚不白页）；请求去重未动 | programmer | 完成（未提交；Q7-2 未定） |
| T-20261125-04 | P1 | 书库可读未按命名改造的 PDF，用户可选显示/隐藏 | `src/host/index-source.js`、`src/host/pdf-source.js` + 书库 UI | 需求 §3.3、§3.7 | 用户 2026-11-25 手测通过（两个开关、提示可关、`分片/` 整本 PDF 可读） | programmer | 完成（未提交） |
| T-20261125-05 | P1 | 阅读器与右栏上方工具条（含右栏疑问按钮） | `client.js` 顶栏 | 需求 §5.3 验收 4/5 | Q5-1「书本」经用户确认是笔误、已取消；Q5-2→撤销/重做、Q5-4 放副栏、Q5-5 沿用现有按钮尺寸；复用 DEC-0003 单一动作源 | programmer | 完成（用户 2026-11-26 16:47 手测「可以」） |
| T-20261125-06 | P1 | 笔/橡皮与光标对齐 | `client.js` 坐标换算与光标 | 需求 §1.3 | 数位板复现（Q1-4）+ Q1-1/Q1-2/Q1-5 | programmer | 阻塞：待复现 |
| T-20261125-07 | P1 | 数位板手移不动、笔/橡皮抬笔消失 | `client.js` pan 与指针手势 | 需求 §5.3 验收 1–3 | 同 T-06 复现；与 T-06 同片代码，复现一次覆盖两单元 | programmer | 阻塞：待复现 |
| T-20261125-08 | P2 | 启动/上下文基线 + 其它 API 兼容 | 度量 + 配置 | 需求 §4.3 | Q4-1 由 T-12 回答（复用 DSH 已配置模型）；Q4-2/Q4-3 先测基线再定目标 | programmer | 进行中（基线已测，待拍板目标值） |
| T-20261125-09 | P2 | 翻译覆盖层文字对齐（不裁字/不重叠/基线/字号下限） | `tools/pdf_blocks.py`、`tools/md2overlay.py`、`src/host/routes.js`、`client.js` | 需求 §9.3 | A（几何闭环）+E（翻译质量）2026-11-25 20:20 落码；B 21:10 落码、**21:58 修基线假达标**（标记另起一行/缩进/单位）；C/D 2026-11-25 21:40 已拍板（C 内置 KaTeX；D 先做公式转换 spike；导出仍走 LaTeX） | programmer | 完成（用户 2026-11-26 16:47 手测「可以」） |
| T-20261125-13 | P2 | 设置页一键清除翻译缓存（逐页 md/blocks/layout/job），正在进行的任务跳过 | `src/host/routes.js`（`POST /pdfdesk/clear-translation-cache`）、`client.js` 设置 → 数据 | 用户 2026-11-25 20:07 指令 | 无 | programmer | 完成（用户 2026-11-26 16:47 手测「可以」） |
| T-20261125-14 | P2 | 右侧预览与 PDF 页页码统一 | `client.js`：`SidePdfView` 页码 vs 主阅读器页码 | 用户 2026-11-25 20:49 指令（**暂不执行**） | 待复现：两处页码当前口径（预览页号 / PDF 物理页号 / 是否有偏移） | programmer | 已关闭（右栏 tab 退役 `c0c27f5` / T-20261213-13：右栏改用宿主文件预览，页码由宿主负责，本插件不再有第二套右栏页码） |
| T-20261125-15 | P2 | 右侧预览单页模式滚轮无法滑到空白处（与 PDF 页同步） | `client.js`：`SidePdfView` 单页滚动容器 | 用户 2026-11-25 20:49 指令（**暂不执行**） | 待复现：单页模式滚轮是否被截断；对照主阅读器单页滚动范围 | programmer | 已关闭（同上：右栏 tab 退役 `c0c27f5` / T-20261213-13，右栏不再有本插件的单页容器；`SidePdfView` 只剩分栏 pane 在用） |
| T-20261125-16 | P1 | 叠加层改浏览器文本层（C）——任意缩放清晰、可即时修订 | 新渲染路径（`client.js` 叠加层）+ Host 输出 layout JSON + 公式 KaTeX | 需求 §9.3 第 5 条；用户 2026-11-25 21:10 拍板排入下一轮 | Q9-5=引入已拍板；B 的 `layout.json` 契约已就绪；KaTeX 已 vendor | programmer | **主阅读器 + 右栏预览已落码；用户 2026-11-25 手测正常**；复制/Alt 划选整组 2026-11-26 11:50 按用户要求**撤下**（补发 md 会让文本层真正绘出、叠加显示错乱），文本层代码保留但休眠 |
| T-20261125-17 | P1 | 排版引擎换 Typst（D）——`measure()` 精排、免 TeX Live、编译提速 | `tools/md2tex.py`/`md2overlay.py` 的排版内核 | 需求 §9.3 全量 + 产物兼容；用户 2026-11-25 21:10 拍板排入下一轮 | 用户 2026-11-25 23:35 拍板“全面替换”（叠加 + 读版 + 导出全走 Typst）：**已落码，待重启手测**；分发=按需下载+已装优先（DEC-0013） | programmer | 完成（2026-11-26 手测通过；未发布） |
| T-20261125-10 | P2 | PDF 拆分小包（独立仓库/产品） | 新仓库 | 需求 §2.3 | Q2-1…Q2-7；>1MB 不集成进插件 | programmer | 完成（用户 2026-11-26 16:47 手测「可以」；`工具/` 复制收尾按用户 2026-11-26 17:19 **取消**：该功能有严重 bug 且可有可无） |
| T-20261125-11 | P1 | 连续模式页码跟视口顶边走：上一页完全移出才切换 | `client.js` 连续模式页码上报 | 用户 2026-11-25 报告 + 需求 §7.3 | 用户 2026-11-25 手测通过 | programmer | 完成（未提交） |
| T-20261125-12 | P1 | 设置页可选每个 AI 环节使用的 DSH 模型，默认跟随 DSH 默认 | `src/host/`（AI 调用）+ 设置页 UI + locale | 需求 §10.3（Q4-1 的实际答案） | 用户 2026-11-25 手测：自检通过，但**会话改走 Host 后丢工作区归属**（工作区重选、预填失效）→ 已改回浏览器建会话，Host 路径改为默认关闭的实验开关 `pdfdesk:ai-session-host=1` | programmer | 完成（用户 2026-11-26 16:47 手测「可以」；会话归属仍为已知限制，Host 通道默认关闭） |

## 当前队列（2026-11-26 · 导入导出统一）

> 用户 2026-11-26 12:20 起提出、12:35 拍板（DEC-0014）。**下一会话入口**：工作区根《PDF阅读插件-导入导出统一-交接-2026-11-26.md》（含现状盘点、风险、分期与验证命令）。本表由 programmer 落盘，范围与验收以 DEC-0014 与交接文档为准。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261126-01 | P1 | 统一导入管线：`src/host/imports.js` + `POST /pdfdesk/imports`（magic bytes、拒快捷方式/假 PDF/0 字节、统一 `-2` 命名、同内容去重、统一报告、原子落盘） | 新模块 + 路由 + 测试 | DEC-0014 §1；用户"快捷方式不许进、减少重复文件" | 旧 `/import`、`/library-import` 保留一版做薄包装；新增 `imports-test.mjs` ≥15 条 | programmer | 完成（v1.5.0 已发布）（16:15 手测通过校验/去重/拒收；同日按用户确认追加「.lnk 定位目标再导入」，见 T-12 证据） |
| T-20261126-02 | P1 | 三个导入入口改走统一管线：封面「+」、书库「导入文件」、「导入书籍包」改为**上传 ZIP**（不再手输路径）；迁移包导入同样上传 | `client.js` + 路由 | DEC-0014 §1；用户"手输路径用户拿不到" | 依赖 T-01；报告统一展示 | programmer | 完成（v1.5.0 已发布）（16:15 手测「可以」+ 追加两项已补：打包记录🗑删除、书库卡片「进入书库」「📂打开目录」，见 T-13 证据） |
| T-20261126-03 | P2 | 文件布局标准 + 设置页只读「数据位置」 | 新 `docs/LAYOUT.md`；`client.js` 设置页；`bootstrap` 加 `dataDir` | DEC-0014 §2、§4；用户"路径要说明、不允许改" | 目录名不改；`bootstrap` 只增字段 | programmer | 完成（用户 2026-11-26 16:15 手测「可以」） |
| T-20261126-04 | P2 | 译文缓存迁入 `<书库>/.pdfdesk/translation/` + 一次性迁移 | `routes.js:958/1128/1186/1660/1684/1721`、`translate-job` 的 `cacheDir`、迁移脚本 | DEC-0014 §5（用户本轮已拍板） | 受保护存储键变更：先出计划再动手；迁移不删旧数据 | programmer | 完成（用户 2026-11-26 16:15 手测「可以」：已译章节叠加/双语正常、缓存已在书库内） |
| T-20261126-05 | P2 | 「导出书库包」（索引 + `.pdfdesk` + 可选产物，**不含 PDF**） | 新路由 + 设置页按钮 + 文档 | DEC-0014 §3（备份不含 PDF：版权） | 复用 `zip.js`/`backup.js` 打包与 manifest | programmer | 完成（用户 2026-11-26 16:15 手测「可以」：书库包/PDF 包内容与命名正确） |
| T-20261126-06 | P3 | 缓存与重复文件治理：`translate-jobs`/`backup`/`回收站` 保留期与一键清理、缓存占用显示、pdf.js 位图缓存上限设置 | `src/host/` + 设置页 | DEC-0014；用户"优化存储但不降质量" | 只删可重建物；永不自动删 PDF/标注/产物 | programmer | 完成（v1.5.0 已发布）（a/b/c/d 四项全部落码，2026-11-26 17:10，见 T-06b/c/d 证据） |
| T-20261126-06a | P2 | 存储占用面板：`GET /storage` 分区统计（译文缓存/遗留/任务/临时/中间目录/快照/打包/回收站）+ 「清理可重建缓存」「清空回收站」（均需确认） | 新 `src/host/storage.js`、`routes.js`、`client.js` | DEC-0014 §4（缓存占用只读展示）+ §7 R7（回收站一键清空）；用户 2026-11-26 15:47 确认先做本单元 | 不放 bootstrap，打开数据页按需统计；只删可重建物，回收站只在点击时清 | programmer | 完成（v1.5.0 已发布）（16:15 手测「可以看见」；同日按用户提问增补会话/字体/缓存三个分区 + 打包体积提示，见 T-14 证据） |
| T-20261126-06b | P2 | 保留期清理：回收站「N 天前」、译文缓存「N 天未用」、过期任务状态；**不自动删、每个动作都要确认** | `src/host/storage.js`、`routes.js`（`POST /storage/prune`）、`client.js` | DEC-0014 §7 R7；用户"优化存储但不降质量" | 只删可重建物；保留期 30/90/180 天可选并记忆 | programmer | 完成（v1.5.0 已发布）（2026-11-26 17:00 落码，见证据） |
| T-20261126-06c | P3 | 页面位图缓存上限做成设置项（2/3/5/8 页，默认 5），改完不用重开书 | `client.js` | 用户"运行内存做成设置项"（原 `PAGE_PRELOAD_LIMIT = 5`） | 只读 localStorage，不动渲染管线 | programmer | 完成（v1.5.0 已发布）（2026-11-26 16:58 落码，见证据） |
| T-20261126-06d | P3 | 同内容旧文件报告：按大小 + SHA-256 分组，只报告不删 | `src/host/storage.js`、`routes.js`（`GET /duplicates`）、`client.js` | DEC-0014 §7；用户"减少重复文件" | 先按大小分组再哈希；大文件流式哈希 | programmer | 完成（v1.5.0 已发布）（2026-11-26 17:05 落码，见证据） |
| T-20261126-07 | P2 | 开发版侧栏标识：配置 `label` → `bootstrap` → 侧栏/页面标题显示「PDF阅读开发版」 | `index.js`/`routes.js`（bootstrap）+ `client.js` + `pdfdev` 档配置 | 用户"左侧功能栏加一行 PDF阅读开发版" | 不能同 DSH 装两份（路由前缀冲突） | programmer | 已关闭（用户 2026-11-26 17:25 拍板取消：两个 DSH 档已能区分开发版与正式版，不值得为侧栏标签改导航注册与 profile 配置） |
| T-20261126-08 | P1 | 打包数据/导出书库包改为**后台任务**；设置 → 数据 新增「打包记录」（类型/时间/大小/下载/📂打开位置）；文件被移走或删除后记录自动消失；记录不随迁移包迁移 | 新 `src/host/exports.js`、`routes.js`、`client.js`、测试 | 用户 2026-11-26 14:45：打包数据报「Failed to fetch」+ 记录/打开位置/自动清理要求 | 旧同步 `create` 与同步导出保留做兼容；一次只允许一个打包任务 | programmer | 完成（v1.5.0 已发布）（16:15 手测「可以」；同日答「为什么这么大」并加体积提示行，见 T-14 证据） |
| T-20261126-09 | P1 | 导入向导：PDF 包必选、笔记包可选；逐本勾选要导入的书与数据；书库已有相同 PDF 的书自动勾选并置灰，并询问是否覆盖笔记；笔迹不做重复判断；大文件（64 MB）两次提醒后允许导入 | `src/host/book-wizard.js`、`routes.js`、`client.js`、测试 | 用户 2026-11-26 14:45 四条要求 + 15:10 回答 | 分组：子目录=拆分书，散装整本 PDF 也可单独选；笔记包兼容书库包与整机迁移包 | programmer | 完成（v1.5.0 已发布）（16:15 手测「可以」但判定界面太丑 → 退回执行；同日重做为专用大面板，见 T-20261126-09 证据 16:45） |
| T-20261126-10 | P2 | 导入时「选择 PDF 包 / 数据包」的 UI 优化（本轮按用户要求**不做**，仅记录） | `client.js` 向导面板 | 用户 2026-11-26 15:32 | 用户口述：入口与包选择界面需要优化；等下一轮细化 | programmer | 已关闭（并入 T-20261126-09 的界面重做：分步大面板 + 拖放 + 已选文件显示） |
| T-20261126-11 | P1 | 拆分工具页面异常、无法正常拆分（待复现） | `client.js` 的 `SplitDialog` / `SplitStart` | 用户 2026-11-26 15:32 报告 | 用户 15:52 描述：操作页面太小、什么都点不到 | programmer | 完成（v1.5.0 已发布）（16:15 退回 ⇒ 16:40 竖排大图 + 虚线剪刀 ⇒ 16:52 按用户要求改为**每行 4 页 + 竖向虚线剪刀**，见证据） |
| T-20261126-12 | P1 | 导入时 `.lnk` 解析目标路径并导入目标 PDF（.lnk 本身永不入库；网络路径/目标丢失/非 PDF 明确拒绝） | 新 `src/host/shortcut.js`、`imports.js`、`client.js`（accept + 文案） | 用户 2026-11-26 16:20「快捷方式不能直接定位其背后的文件吗」→ 选择「支持定位目标再导入」 | 只收本地目标；`.url/.desktop` 仍拒绝 | programmer | 完成（v1.5.0 已发布）（16:35 落码，见证据） |
| T-20261126-13 | P2 | 打包记录逐条删除；书库卡片新增「进入书库」与「📂 打开书库目录」 | `routes.js`（`/exports/delete`、`/library/reveal`）、`exports.js`、`client.js` | 用户 2026-11-26 16:20「需要增加删除这些包的按钮」「书库上增加一个进入书库按钮」（选项＝两个都要） | 删除只删 `backup/` 内插件命名的包 | programmer | 完成（v1.5.0 已发布）（16:40 落码，见证据） |
| T-20261126-14 | P3 | 迁移包体积可视化：存储面板增加 DSH 会话/字体/会话缓存三分区，数据页显示「体积主要来自会话」提示 | `src/host/storage.js`、`client.js` | 用户 2026-11-26 16:20「为什么这么大」 | 保留默认含会话（用户已选）；不改变打包内容 | programmer | 完成（v1.5.0 已发布）（16:45 落码，见证据） |
| T-20261126-15 | P1 | 删除书后目录/拆分列表仍出现「幽灵书」 | `routes.js`（`invalidateCatalog` + 7 处写操作）、`index-source.js`（校验索引条目） | 用户 2026-11-26 17:05 报告 | 已复现两个根因：目录缓存 2 秒未失效、索引死条目未校验 | programmer | 完成（v1.5.0 已发布）（17:15 落码，见证据） |
| T-20261126-16 | P2 | 拆分方案按书记忆，误关/崩溃后可恢复 | `client.js` 的 `SplitDialog` | 用户 2026-11-26 17:05「最好能记住我们对一本书的拆分方式」 | localStorage `pdfdesk:split-cuts:<书id>`；只恢复小于总页数的拆点 | programmer | 完成（v1.5.0 已发布）（17:15 落码，见证据） |
| T-20261126-17 | P3 | 封面缩略图加 ETag + 短缓存（原来 `no-store`，书架每次渲染都重下） | `src/host/http.js`、`routes.js` 的 `/cover` | 用户 2026-11-26 17:19「只要缩略图不会重复下载问题就不大——可以记一下」 | 只在 `/cover` 生效，其它响应仍是 `no-store` | programmer | 完成（17:30 落码；`cover-cache-test` 9 条全过） |
| T-20261126-18 | P2 | 删除旧导入接口 `/import`、`/library-import`（兼容期结束） | `routes.js`、删 `src/host/book-import.js`、测试迁移 | 用户 2026-11-26 17:29「现在就是大更新了，可以试着删」 | 客户端已全部走 `/imports`；测试改用新路由并断言旧路由 404 | programmer | 完成（v1.5.0 已发布）（17:40 落码；两条旧路由已 404，见证据） |
| T-20261126-19 | P1 | 导入改为流式解包（不再整包读进内存） | `src/host/zip.js`、`imports.js`、`book-wizard.js` | 用户 2026-11-26 17:29「这个能增强稳定性，建议现在修」 | 中央目录 + 逐条流式；CRC/大小校验；纯函数签名不变 | programmer | 完成（v1.5.0 已发布）（18:05 落码；45 条断言 + 36 个回归脚本全过） |
| T-20261126-20 | P1 | 两种 AI 模式：日常（简短、像网页端）/ 高质（可长篇推导），设置里切换；两种都读整章 | `client.js`（种子文案、设置页） | 用户 2026-11-26 17:35 + 17:44 + 18:00 三次拍板 | 只影响新会话；思考深度由 DSH 模型决定，插件不覆盖 | programmer | 完成（v1.5.0 已发布）（17:52 落码、18:00 更正语义，见证据） |
| T-20261126-21 | P1 | 笔/橡皮光标对齐真正的笔尖/橡皮头 | `client.js` 的 `.md-canvas-capture` 光标规则 | 用户 2026-11-26 17:35「笔的笔尖位置，橡皮的橡皮头位置」 | CSS 自定义 SVG 光标 + 热点；保留 crosshair/cell 回退 | programmer | 完成（v1.5.0 已发布）（18:20 落码；`pen-cursor-test` 8 条全过） |
| T-20261126-22 | P1 | 迁移包打包与读取流式化（`backup.js` 仍整包内存） | `src/host/zip.js`、`backup.js` | 用户 2026-11-26 18:15「都改吧」 | 复用已完成的流式 ZIP API；包格式与 manifest 不变 | programmer | 完成（v1.5.0 已发布）（18:40 落码；`backup-stream-test` 37 条 + 37 个回归脚本全过） |


**T-20261125-02 证据（2026-11-25，第二版：布局零改动）**

- 第一版给顶栏加 40px 右内边距，用户实测判定“右侧工具栏布局被改”并要求回调 → 已回滚为原 `padding: 6px 8px`。
- 根因不变：`.md-side-bar`（`client.js:14317`）`flex-wrap: wrap`，末行 `⋯` 被 `.md-side-gap`（`flex:1`）推到最右；竖排栏 `.md-rail-wrap`（`:14151`）占最右 30px、`z-index:40`、`pointer-events:auto`，右栏变体 `.md-side-rail-wrap`（`:14181`）从 `top:44px` 起。顶栏换行后 `⋯` 落在竖条里，指针一进去就被竖排栏接走。
- 修复（第二版）：只给 `.md-side-more`（`:14331`）加 `position: relative; z-index: 41`，高于竖排栏的 40；布局属性一个没动。
- 验证：`node --check client.js` / `src/host/*.js` exit 0；`issue6-side-bar-rail-clearance-test.mjs` exit 0（10 条断言 + 去掉 z-index 的负向对照）；`issue6-rail-hit-test.mjs` exit 0（无头 Edge，12 个宽度：`⋯` 矩形与改前逐宽度相同＝布局未变，`elementFromPoint` 12/12 落在 `⋯`；去掉 z-index 后 11/12 被 `md-rail-wrap` 接走）。该脚本需 danger-full-access——Chromium Mojo 命名管道在受限沙箱下 0x5 拒绝启动。
- 待用户手测：右栏拉窄到工具条换行 → 指针移向右上角 `⋯` → 点开菜单；显示/隐藏两态各一次；同时确认工具栏布局与改前一致。

**T-20261125-11 证据（2026-11-25，连续模式页码）**

- 用户报告：连续模式滚到半页页码就变（理想是上一页完全移出视口才切），疑问工具随后无法使用。
- 根因两处：① `ReaderPage` 的 IntersectionObserver 用 `entry.intersectionRatio >= 0.5` 上报页码（`client.js:9497`），而它的根带 `rootMargin: '900px 0px'` 预取边距（`:9499`）——比例按“视口＋900px”算，下一页还在屏幕外就已“半可见”。② 滚动兜底按“页顶离视口顶最近”取页（`Math.abs(node.top - stageTop - 24)`）：页高大于视口时，页 3 的页顶早就比页 4 的页顶离视口顶更远，于是页 3 还铺满屏幕，页码就翻到 4。
- 修复：主阅读器连续模式不再由观察者上报（`onVisible: null`，`:12968`；`ReaderPage` 只在有处理函数时上报），改为滚动落定后按“视口顶边所在页”取页（`:11857` 起：`top <= stageTop + 24`，无匹配时退到最上面的已挂载页），沿用 180ms 去抖；补 `switchingMode` / `jumpingUntil` 保护，跳页等程序性滚动不发布页码。
- 验证：`node --check client.js` exit 0；`continuous-page-indicator-test.mjs` exit 0（7 条断言 + 还原“最近页顶”负向对照失败 2 条）。
- 待用户手测：连续模式滚过一整页——页 3 未完全移出前页码保持 3；移出后变 4；往回滚一小段页码不来回跳。

**T-20261125-03 证据（2026-11-25，闪烁部分）**

- 用户报告（重启后）：“闪烁仍然存在，建议增加预加载，或者至少让加载的范围长一些（比如上下两页）”。
- 根因两处，都在 `ReaderPage`：① 页高只在“进入 900px 预取带”时才测量（原 `client.js:9476` 的 `if (... || !visible) return`），未测量的页只靠 canvas 默认 150px，页被接近时长高、整列内容下移；② 离开预取带就把 canvas 重置成 1×1（原 `:9504–9508`），往回滚时先是白页、再等重绘。
- 修复：① 页高改为**挂载即测**并按文档缓存（`pageHeightCache`，WeakMap，`:9457` 起 + `ReaderPage` 高度 effect），同一页只 `getPage` 一次；② 画布保留范围改为**当前页上下各 2 页**（`currentPage` 由 `ContinuousView` 传入，`painted = visible || near`，`:9524–9536`），超出才释放。最多 5 张常驻画布，避免整章 300 页都占内存。
- 验证：`node --check client.js` / `index.js` / `src/host/*.js` exit 0；`continuous-preload-test.mjs` exit 0（9 条断言 + 去掉邻页窗口的负向对照失败 1 条）。
- 待用户手测：连续模式上下快速滚过 3–5 页，重点看**往回滚**时是否还有白页；以及滚入新页时页内容是否还会上下跳。
- 未做：Q7-2（是否所有已渲染页都显示疑问框）、请求去重；若白页仍在，下一步是把位图转存到离屏缓存（内存换时间），需要用户确认内存取舍。

**T-20261125-12 证据（2026-11-25，S1 只读目录）**

- 计划：`PDF阅读插件-1.5-AI模型选择-计划-2026-11-25.md`（工作区根）。
- S1 改动：`src/host/routes.js` 新增 `GET /pdfdesk/ai-catalog`（列入 libraryFree，缺能力时退化为空列表）；`index.js` 新增只读 `aiCatalog()`（`llm.listProviders` + `listModels` + `agentDefaultModel.currentSelection`，单 provider 失败进 `failures`）；`client.js` 设置页新增「AI 模型」页签，打开才请求一次，只展示当前默认与各供应商模型。
- 行为零变化：路由只读，不调用 `saveSelection` / `selectModel`；设置页不写任何存储；翻译与会话路径未动。
- 验证：`node --check client.js / index.js / src/host/*.js` exit 0；`check-keys` / `check-deps` / `host-test` exit 0；`ai-catalog-route-test.mjs` exit 0（8 条断言：200、字段回显、模态、退化、无需书库、POST 405）。
- 下一步 S2：先做**不改代码**的 spike，验证 Host `agents.create(agentOptions)` 建出的会话与浏览器建的等价（列表可见、预设、可续聊、重启可恢复），再改 `createSessionId`。

**T-20261125-12 证据（2026-11-25，S2 会话选模型）**

- 设置页：三行（整章翻译 / 阅读器会话 / 其它），每行「跟随 DSH 默认 开/关」+ 按供应商分组的下拉；选择存 `pdfdesk:ai:*`（每功能一个键），只存本机，不写 DSH。
- Host：`POST /pdfdesk/ai-session` → `agents.create({ sessionId, meta: { cwd }, agentOptions: { provider, model } })`。与仓库既有 `ensureBaseSession` 同一调用形状，模型只作为创建参数。
- 自检：`POST /pdfdesk/ai-probe` → 读默认 → 用所选模型建临时会话 → 再读默认 → 归档并 dispose → 返回 `before/after/same`；设置页直接显示"全局默认未变"或标红。
- 客户端：`createSessionId` 先请求 `ai-session`，失败才退回原来的 `remote.session.create`（退回时 `console.warn`，会话仍能建但不保证模型）。
- 隔离：全仓不调用 `agentDefaultModel.saveSelection`、不调用 `remote.session.selectModel`。
- 验证：`node --check` 三项 exit 0；`check-keys` / `check-deps` / `host-test` exit 0；`ai-catalog-route-test.mjs` 8 条断言、`ai-session-route-test.mjs` 13 条断言全通过。
- 待用户手测（重启后）：① 选一个明显不同的模型 → 新建章节会话 → 会话里显示的模型应是它；② 回 DSH 新建普通会话 → 仍是原默认；③ 点「运行自检」→ 显示"创建成功；全局默认未变"。
- 未做：S3 翻译通道切换（`translate.js` 仍直连 DeepSeek）；翻译行现在可选但尚未生效。

**T-20261125-12 证据（2026-11-25 19:25，S3 翻译换 DSH 通道）**

- 范围：只换传输层。提示词、`balanceMath`/`parseJson` 解析、缓存键（`page-NNN.md`、`.blocks.json`）、产物（`_translated.pdf`、`_overlay.pdf`）、断点续译、job JSON 形状全部不动；`apiKey` → `ai` 通道。
- Host：`index.js` 新增 `aiTranslate(choice)`——`resolveChoice`（follow 实时读 DSH 默认 / pinned 用所选）→ `llm.resolveModelInfo` 校验 `inputModalities` 含 `image` → 返回 `{ label, image(bytes), chat({prompt, image, signal, onUsage}) }`；页图经 `ctx.attachments.saveImage` 存一份，块翻译与整页兜底共用同一附件；`chat` 消费 `llm.stream`（`text-delta` 拼接、`usage` 汇总、`finish.reason` 为 `error/aborted` 时抛错），错误一律带 `provider / model`。只读 `agentDefaultModel`，全仓仍无 `saveSelection` / `selectModel`。
- 路由：`translate-chapter`、`translate-page` 请求体新增可选 `ai`（缺省 = follow，旧客户端不受影响）；任务启动**前**解析模型——`model-cannot-read-image` → 422、`no-model`/`no-llm`/`model-missing` → 503，不再让任务跑完 0 页。`translate-page` 的 data URL 只接受 png/jpeg/webp。
- 客户端：阅读器翻译/叠加入口改为按「整章翻译」行的模型是否支持读图 gate（`canTranslate = python && tex && 模型可读图`）；`translate-chapter` 带 `ai: readAiChoice('translate')`；设置页改选后通知外壳重读目录；模型缺失时 `EnvPrompt` 新增 `translate-model` 种类，直接跳到设置 → AI 模型页签；DeepSeek Key 行保留但标注"不再需要"。
- 文案：zh/en 各新增 `envNeedTranslateModel`、`envPromptAiModels`、`apiKeyDeprecated`，改写 `envImpact`、`settingsAiPending`（翻译行已接、会话行仍等）。
- 验证（全部 exit 0）：`node --check client.js`、`index.js`、`src/host/*.js`；`check-keys`（zh/en 无缺）；`check-deps`（457 条声明、无前向引用）；`host-test`；`ai-catalog-route-test`（8）；`ai-session-route-test`（13）；`loose-books-test`（18）；**新增** `translate-ai-route-test.mjs`（20 条：选择透传、data URL 解码、附件引用、`$$` 闭合、旧客户端无 `ai`、422/503/400/502 映射、无宿主能力降级）；**新增** `translate-job-test.mjs`（7 条：任务记录模型、栅格化 1 页、1 张图、整页提示词、`page-001.md` 缓存、产物写出）——该脚本要 spawn Python，workspace-write 下 `spawn EPERM`，需 danger-full-access 跑。
- 未覆盖：真实模型调用与真实附件体积（140 DPI 实测 212–356 KB/页，1158×1638）；断网/无权限供应商的真机报错；会话行的工作区归属（S2 遗留）。
- 2026-11-25 19:50 用户追加：① `\[ … \]` 要按 `$$ … $$` 处理 —— `balanceMath` 的 `'$$'` 替换在 JS 里等价于单个 `$`，已改成函数替换（`src/host/translate.js`），补两条断言；② 翻译前提示要说明附件占用 —— 确认框加 `translateStorageHint`（约 0.3 MB/页，按本章页数估算），设置页 AI 页签加 `settingsAiStorage`；③ 旧缓存已按用户指令清空（`~/.dsh/pdfdesk/translation` 30 文件、`translate-jobs` 20 文件）。
- 2026-11-25 20:30 真机首跑失败（用户报告"所有页面都没有返回译文"）：job JSON 的 `blockErrors` 显示真实原因 `400 {"type":"MissingSessionID","message":"Request is missing x-opencode-session …"}`。根因：OpenCode 渠道要求每个请求带 `x-opencode-session` 头，DSH 的 opencode 适配器只从 `GenerateOptions.sessionId` 填它（asar 里 `withSessionHeader`），而插件的后台翻译不是 Agent Session，没传 `sessionId` → 每一页都被上游 400。
  - 修：`index.js` 的 `aiTranslate` 生成一次"每次运行固定"的路由键 `session-pdfdesk-<uuid>` 并随 `llm.stream` 传入；`src/host/digest.js` 的提纲调用同一个坑，一并补 `session-pdfdesk-digest-<uuid>`。
  - 顺带修可观测性：`translate-job.js` 整页兜底失败时把原因记进 `state.blockErrors`，全灭时把第一条原因带进 `state.error`（之前只显示"请检查模型与网络"）。
  - 验证：新增 `ai-translate-wiring-test.mjs`（10 条：走真实 `apply()` → 路由 → `aiTranslate`，断言 `sessionId`、ImageBlock、默认/钉住模型、无图模型 422）exit 0；`translate-ai-route-test`、`host-test`、`check-keys` 全绿。**待用户重启后重测**。

**T-20261125-09 证据（2026-11-25 21:10，B：基线锚定 + 字号分级）**
- 用户 20:49 指令："B 现在做"，并接受三个判定值（正文 ≥9pt、首行基线 ≤2pt、允许扩框到相邻留白）。
- `tools/pdf_blocks.py`：每块新增 `firstBaseline`（首个基线，按页高归一）、`leading`（印刷行距）、`align`（left/center/right/justify，按行首/行尾/中心漂移判定）、`font`（主字体）、`lines`；`size` 改为**按字符数加权的正文主字号** ÷ 中位数（不再是块内最大字号）。
- `tools/md2overlay.py`：`[t]` minipage 的参考点就是首行基线，因此 `textblock` 的 y 直接取印刷基线（旧代码把 y 当"盒子上沿"，每块都高出约一个字身——这就是"对不齐"的主因）；行距用原文 leading（夹在 1.15–1.6×字号）；对齐按原文 `align`；去掉窄块 ×0.8 与 `adjustbox` 整体缩放（它是"字号忽大忽小"与 4–6pt 的来源），改用 `room_right` 先借右侧留白；超高时按实测高度只缩到 9pt 下限，仍溢出记 `overflow`。
- 测量：每块首行放一个零宽白色 1pt 标记（`MDnnn`），按标记做**精确**归属——两处重叠块曾被并成一组，导致一框吞掉另一块文字；正文以显示公式开头的块不放标记，按几何归属。layout 增加 `renderPt`、`baselineDelta`、`overflow`、`scale`，`fontPt` 改为"请求的正文字号"（公式的 script 字号不再触发下限误判）。
- 验证：`translate-job-test` 13 条 exit 0——`max baselineDelta = 1.69pt`（≤2pt 判定值）、`min fontPt = 9.0`、layout 24 行 dst 全合法；`overlay-probe.mjs` 在样张第 1 页逐块打印 target/got/delta（26 块，24 行有测量）。
- 未覆盖：两处重叠块在样张封面上仍拿不到测量（客户端回退到原 bbox 画框）；页底审计漂移最大 1.7pt（仍在上限内）；C/D 未动。
- 待手测：重新翻译一章 → 叠加 → 框选整页，看首行是否与原文同高、字号是否基本一致。

**T-20261125-09 证据（2026-11-25 21:58，B 基线修正：标记另起一行 + 缩进 + 单位）**

- 真机手测前的自检发现 B 的“首行基线 ≤2pt”是假达标：`layout.json` 的 `baselineDelta` 量的是**白标记**，PDF 里正文实际低 3.9–26.6pt（真实页 13/14 块低约一行）。三处根因都在 `tools/md2overlay.py`：
  1. minipage 开头处于垂直模式，`\hbox{…MDnnn}` **自占一行**，正文从第二行开始（最小复现 `marker.tex`：标记基线 100.3 / 正文 115.9）；
  2. ctexart 的 `\parindent=2em` 没清零，首行缩进 20pt 并越过块宽 20pt（贴页边时被裁）；
  3. `[t]` minipage 的参考点是**盒顶**不是首行基线（10pt 时基线在 y+7.6pt），“y 即基线”的前提不成立；另有单位问题：`TPHorizModule` 用 1pt 而页面/测量用 bp，越靠右漂移越大（约 2bp）。
- 修法：`\leavevmode` 让标记留在首行；导言区 `\parindent=0pt`；`TPHorizModule/TPVertModule` 改 1bp；第二遍编译按实测基线做 **y 校正**（不再只缩字号）；inline/display 公式判定用未缩放字号，避免两遍之间翻转；标记存在但文字被邻块抢走时仍记基线用于校正，不写 dst。
- `layout.json` **追加** `box`（放置框，归一）、`baseline`、`leadingPt`、`align`（原有字段不改语义）；`GET /pdfdesk/blocks` 把这几项一并交给阅读器，作为 C 文本层的数据。
- 验证：新增 `.dsh-scratch/overlay-baseline-test.py`（26 块样页）**max 基线偏差 0.75pt、max 首行缩进 0.01pt**、layout 与实测一致；`translate-job-test` 14 条 exit 0（max baselineDelta **0.88pt**、min fontPt 9.0、dst 合法）；`translate-ai-route-test` 29 条 exit 0（新增“text-layer geometry reaches the reader”）；`host-test`、`check-keys`、`check-deps`、`ai-translate-wiring-test` 全绿；`overlay-probe` 逐块 delta 0.00–0.01。
- 未覆盖：样页 4 个“文字被邻块抢走”的块没有 dst（回退原 bbox）；C/D 未动。
- 待手测：重启 → 重新翻译一章 → 叠加 → 框选整页：首行与原文同基线、右侧不再被裁、行距随原文。
**T-20261125-09 证据（2026-11-25 20:20，A+E 子集）**

- 用户 20:07 指令："A+E 试试看"。用户已看过《PDF阅读插件-1.5-叠加对齐-方案对比-2026-11-25.md》，本轮先做几何闭环（A）与翻译质量低垂果实（E），B/C/D 未动。
- **A 几何闭环**：`tools/md2overlay.py` 编译后用 PyMuPDF 回读，按"块放置矩形"把每段文字归到来源块，写出 `page-NNN.layout.json`（`id / dst / fontPt / lines`；`dst` = 译文实际占据的归一化矩形）；`src/host/routes.js` 的 `GET /pdfdesk/blocks` 读到该文件就把 `dst`/`fontPt` 附着到对应块；`client.js` 的"框选整页"优先用 `dst` 画框，没有记录时退回原来的 bbox+padding。旧译文没有 layout → 行为不变。
- **E1**：`tools/pdf_blocks.py` 的块文本上限 400 → 4000 字符（长段落不再只把前半段发给模型）。
- **E2**：`src/host/translate-blocks.js` 缺块不再静默——先整页请求，缺的 id 单独再请求一次；仍缺则标 `missing: true`。`src/host/translate-job.js` 把缺块页记进 `state.blockErrors`，客户端 `doneNote` 显示"有 N 页存在没译出来的块"。
- **E3**：块翻译提示词增加"不得合并/拆分块；空块返回空串；变量与定理号不译"。
- 验证（全 exit 0）：`node --check` client/index/src/host/*；两个 Python 脚本 `ast.parse`；`check-keys`；`check-deps`；`host-test`；`translate-ai-route-test` 28 条（新增清缓存 4 条 + layout 合并 2 条，无沙箱时后者 SKIP）；`translate-job-test` 13 条（新增：块 JSON 缓存、叠加 PDF、layout 26 行、dst 合法、fontPt > 0，需 danger-full-access）。
- 未覆盖：B（基线/字号分级）、C/D；真实模型下的缺块重试效果；字号不一与首行基线仍未解决（A 只管框，B 才管字）。
- 待手测：重新翻译一章 → 叠加 →「框选整页」→ 框应贴住译文而不是原文段落，末行不再被切；缺块页会在完成提示里点名。

**T-20261125-16 证据（2026-11-25 22:20，C：浏览器文本层，主阅读器已落码）**

- 用户 21:40 拍板：C 引入（Q9-5=A）、公式内置 KaTeX、导出仍走 LaTeX。
- Host：`GET /pdfdesk/blocks` 追加返回 `page: {width,height}`（layout 的实测纸型）与每块 `box / baseline / leadingPt / align / overflow`（B 修正已写入 layout.json；旧 sidecar 缺字段 → 客户端自动回退位图）。vendor 白名单新增 `katex/katex.min.js`、`katex.min.css`、`katex/fonts/*.woff2`（KaTeX 0.19.1 浏览器构建 + 20 个 woff2 子集，约 546KB）。
- 客户端：新增 `OverlayTextLayer`——叠加页从“1400px 位图 + 框裁切”改为 DOM 文本层：
  - 块位置用 `box`（页比例），字号 `fontPt`、行距 `leadingPt` 按层高换算 px，首行基线用 canvas 的 `fontBoundingBoxAscent` 反推 line box 的 top；框（mask）变成文本层的 `clipPath`（多个框合成一个 SVG clipPath），不再有位图背景。
  - 公式：KaTeX 按需加载（首个公式时注入 script；CSS **fetch 后内联**并把字体 URL 改绝对——Web 端 CSP 只允许 inline style、不允许外链样式表，和 host-ui.css 同一套路），`$…$` 行内、`$$…$$` 行间；加载失败或语法错误退回 LaTeX 源码，不阻塞正文；粗体/行内代码保留。
  - 性能：块内容（含 KaTeX 排版）按页面内容签名 memo，框拖拽/缩放不再重复排版公式；放不下按 3% 步长缩到 9pt 下限，仍溢出标 `data-overflow`；KaTeX 到达后重置缩放重新量。
  - 布局记录按页取（`page`、翻页重新请求）；行间公式是 block 元素、CSS 基线不可靠，按 layout 的 `dst` 顶对齐，正文仍按 `baseline`。
  - 「框住整页」在文本层就绪时直接取每个块的 `getBoundingClientRect` 生成框——框与字同源，不再“框比字小”。
  - 无 layout / 旧译文 / 整页重排 → 继续走原位图路径；右栏预览同样接文本层（只读框 + 框工具时随框实时更新）；文本层 `pointer-events:none`，框选/画笔手势不变，文本选中留到下一步。
- 验证（全 exit 0）：`overlay-text-layer-test.mjs`（页面资格、对齐映射、基线几何、markdown→节点、KaTeX 退化、组件渲染树的 clipPath/块定位/空块/无框全隐；**另用 u3-home 缓存的 85 块真实模型译文验证解析，61 块含公式全部生成节点**）；`overlay-text-layer-dom-test.mjs`（无头 Edge：块 top/left/字号/行距、行内与行间 KaTeX、框内命中框外不可见、层不吃指针事件）；`overlay-katex-csp-test.mjs`（按 Web 端 CSP 起页面：脚本同源加载、样式内联且字体 URL 绝对、公式可渲染；该策略会挡字体文件，故记录 fallback）；`host-test`（KaTeX 三条 + 路径逃逸）、`translate-ai-route-test` 30 条（新增 page 尺寸）、`translate-job-test`、`overlay-baseline-test`、`overlay-real-pages-test`、`mask-boxes-test`、`dual-overlay-test`、`ai-translate-wiring-test`；`node --check` 全过。
- 未覆盖/下一步：文本选中/复制入口（需要新的交互入口，不与框选抢指针）；缺 `box` 的旧 layout 只回退位图；真机首测。若 Web 端 CSP 挡了 `font-src`，KaTeX 会退到系统字体（公式仍可读、字形不如 KaTeX 字体），必要时再加 Cambria Math 回退。
- 待手测：重启 → 有译文的一章 → 开叠加 →「框住整页」：文字应清晰（200% 不糊）、框贴字、首行与原文同基线；公式正常；无 layout 的旧译文仍按原位图显示。

**T-20261125-17 证据（2026-11-25 22:30，D：LaTeX→Typst 数学转换器 spike）**

- 用户 21:40 拍板“先做转换器 spike”。扫描工作区 123 个 Markdown、13,969 行，抽出 **358 条真实公式**（去重；1,190 次出现），另含 50 条补充构造与 14 条能力探针；用 Typst 0.15.1 逐条编译。
- 结果：真实干净 **354/354 转换+编译（100%）**；真实全部 357/358（唯一失败是文档散文被 `$...$` 误抽）；补充集 50/50；探针 11/14；全语料 418/422（99.1%）。**已转换的 418 条全部编译成功**，没有“转换成功但编译失败”。
- 4 条明确不可转换：`\color`、`\phantom`、`rcases`、1 条误抽散文；没有静默吞错。
- Top 缺口：环境结构（array 列格式/`\hline`/`\Vmatrix`/`rcases`）、定界符尺寸（`\big/\Big/\middle` 塌成普通符号）、重音与多行脚标（`\substack`/`\overset`/`\widehat`）、文本字体（`\text{中文}` 依赖 fallback、`\textsc` 无 smallcaps）、编号/颜色/宏（`\tag/\label/\eqref` 忽略，扩展包宏未展开）。
- 关键限制：真实语料只有 1 个 pmatrix、1 个公式环境，没有 cases/array/binom/substack，88 条是单符号；**100% 是语法/编译覆盖，不等于排版保真**。D 的下一步是“保真语料 2.0 + 视觉/尺寸断言 + 52MB 二进制分发决定”，不宜直接替换内核。
- 产物：`.dsh-scratch/typst-convert/REPORT.md`（含失败分类与 5 个观感风险样例）、`out/gallery.pdf`；复现 `py -3 .dsh-scratch\typst-convert\extract_corpus.py → latex2typst.py → validate.py`。

**T-20261125-09 证据（2026-11-25 22:45，叠加归属改用抽取顺序）**

- 用真实译文页（`.dsh-scratch/u3-home/pdfdesk/translation/Serre表示论/c01`，85 块真实模型译文）跑 `md2overlay.py` 时发现：长译文越到下块时，旧的“最近标记”归属会把溢出的行判给下一块——85 块里 1 块无测量、17 块 `lines`/`dst` 被邻块污染，`overflow` 虚报 58 块。
- 修法：`measure_page` 改为**按抽取顺序归属**（textpos 按块顺序写内容流，标记之后的 span 属于该块直到下一个标记）；无标记的“行间公式开头”块仍先按几何矩形认领。仍是 1 个文件。
- 验证（新增 `overlay-real-pages-test.py`）：真实 7 页 **85/85 块全部有 layout**、`overflow` 58→17、max 基线偏差 1.25pt、min font 9.00；`overlay-baseline-test` 1.17pt/0.01pt；`translate-job-test` 0.82pt；`overlay-probe` 26/26 块（含两个公式块）delta 0～-0.01。

**T-20261125-17 证据（2026-11-26 00:30，D：全面替换落码）**

- 用户 2026-11-25 23:35 拍板“全面替换”（叠加 + 读版 + 导出全走 Typst，C 手测正常）。
- 新增模块：`tools/latex_to_typst.py`（spike 转换器产品化）、`tools/typst_runtime.py`（找/跑 Typst）、`tools/overlay_layout.py`（两引擎共享的放置/测量/layout.json 契约）、`tools/md2overlay_typst.py`（Typst 叠加内核）、`tools/md2typst.py`（Typst 读版 PDF）、`src/host/engine.js`（引擎解析）。
- `tools/md2overlay.py` 改为共享契约；行间公式块用“不可见标记单独一行 + 累积式三遍校正”，基线精度提到 0.01pt；`measure_page` 改为按内容流顺序归属、按行统计、按基线取首行、裁掉 Typst 数学 span 的夸张字体框。
- 接线：`index.js` 启动时 `resolveTypeset()`（有 Typst 就用 typst，否则 LaTeX；`MATH_DESK_ENGINE=latex` 可强制）；`routes.js`/`translate-job.js` 传 `overlayScript`/`typstEnv`；`runTool`/`toolOutput`/`renderMarkdown` 支持 env；`.render-version` 标记改为 `版本-引擎`，切引擎会自动重渲读版 PDF；`rebuild_overlay.py`/`realign_overlay.py` 认 `MATH_DESK_OVERLAY_SCRIPT`。
- 验证（全 exit 0）：`overlay-engines-compare.py` 真实 85 块两引擎都 85/85 行，Typst 基线 max 0.58pt（LaTeX 0.67）、字号均值差 0.13pt、**快 9.5×**（10.5s vs 99s），Typst 多 6 块 overflow；`overlay-baseline-test` 0.01pt；`translate-job-test`（LaTeX）与 `translate-job-typst-test`（Typst，26 行 layout、delta 0.01）都过；`md2typst-test` 41/41；`rebuild-overlay` 带 Typst env 重建出 PDF 且 layout 更新；`host-test`；`node --check` 全部。
- 本机 Typst 安装：`tools/typst/typst.exe`（52MB，已进 `.gitignore`，`build-dist.ps1` 打包时剔除）。分发方式（按需下载/用户自装/随包）仍未拍板。
- 已知差异：Typst 叠加比 LaTeX 多 6 块 overflow（Serre 85 块）；CJK-Latin 间距/断行导致行数、字号略有差异；读版 PDF 与 md2tex 有已知观感差异（行距换算、NO_TITLE 优先级、标题、表格降级）。
- 待办：重启手测（双语读版 + 叠加 + 新翻译）；全量测试重跑；docs/CHANGELOG/README；52MB 分发决策；文本选中入口。

**T-20261125-17 证据（2026-11-26 00:50，D 收尾拍板与下一窗口顺序）**

- 用户 2026-11-26 00:45 拍板：① 分发 = **按需下载 + 已装优先**（DEC-0013）；② 提交 = **手测通过后一次性提交**；③ 用户先重启手测（重启会关 DSH），之后程序员接手。
- 基线自查（00:42–00:45，全 exit 0）：`node --check` client/index/`src/host/*`；`check-keys`（zh/en 无缺）；`check-deps`（457 条、无前向引用）；`host-test`（含 KaTeX vendor 三条 200、路径逃逸拒绝）；`resolveTypeset()` 实测 `typst` + `md2overlay_typst.py` + `md2typst.py`，`typst.exe` 52,487,680 B。
- 未跑：其余 9 个全量脚本（含 3 个需 danger-full-access），已列入交接 §7.2 步骤 0。
- 手测清单与分发 5 行草案见《PDF阅读插件-1.5-D-全面替换-交接-2026-11-26.md》§7.3/§7.4。

**T-20261125-17 证据（2026-11-26 08:20，手测失败与 P0 根因）**

- 用户 08:07 手测：翻译 c04 失败，`md2typst.py` 报 `typst failed: failed to write PDF file (拒绝访问 os error 5)`；叠加文字字号不一/对不齐；深色模式下叠加框、疑问框、选中框不可见；叠加框内无法拖拽其它框。
- **P0 根因**：`tools/typst/typst.exe` 位于工作区（Low 完整性标签 `Mandatory Label\Low`），Windows 以 Low 运行该进程；Low 不能写 Medium 目录，而 `%TEMP%` 与 `分片\Serre表示论` 均为 Medium。`xelatex.exe` 装在 Medium 目录，所以 LaTeX 路径不犯。验证：同一命令写 `D:\长期文件\数学文件拆分稿\`（Low）成功、写 `%TEMP%` 失败；把 typst 复制到 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\` 并 `icacls /setintegritylevel Medium` 后，两处都成功（各 155,614 B）。
- **修复**：删除 Low 副本 `tools/typst/`，`resolveTypeset()` 现解析到 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe`；`typst_runtime.py` 对 `failed to write PDF file` 追加可操作提示（完整性级别/只读/回退 LaTeX）。
- **框的修复**：叠加/疑问/选中框改用页内固定色 `#2563eb` + 白色描边（PDF 页恒为白底，界面令牌在深色主题变浅会消失）；`.md-overlay-layer` 只在 `annotTool === 'mask'` 时接管指针（此前一直吞掉手势），`.md-mask-boxes` 同步；选中文本框补可见边框。
- 验证：`node --check client.js` exit 0；`typst_runtime.py` `ast.parse` 通过；`resolveTypeset()` 输出 `typst %LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe`。未提交。
- 待手测：重启后重译 c04；深色模式框可见性；非 mask 工具下其它框可拖拽；字号/基线不一待定位（疑似 Typst 多 6 块 overflow 触发缩放）。

**T-20261125-17 证据（2026-11-26 09:20，手测回归修复与全量回归）**

- 用户 08:11 / 09:06 手测：P0（typst 写 PDF 被拒）已修；追加报告叠加层字号不一、深色模式框不可见、框内拖不出框、翻译按钮点了没反应。
- 修复：叠加/疑问/选中框改页内固定色 `#2563eb` + 白描边；隐形缩放手柄与握把改为仅在可见时 `pointer-events: auto`（这才是「框内拖不出框」的真因）；误加的 `.md-overlay-layer` 指针门控已回退（它导致十字光标消失）；翻译的成本/覆盖确认改用 `KitModal`（沙箱宿主会静默吞掉原生 `window.confirm`）。
- 全量回归（全部 exit 0）：`node --check` ×3；`check-keys`；`check-deps`（460 条）；`host-test`；`translate-ai-route-test`（1 条 SKIP：无宿主能力）；`translate-job-test`（LaTeX）；`translate-job-typst-test`（Typst，TEMP 指到工作区）；`overlay-baseline-test`（0.01pt）；`overlay-real-pages-test`（真实页基线）；`md2typst-test`（41/41）；`overlay-text-layer-test`；`overlay-text-layer-dom-test`；`overlay-katex-csp-test`；`overlay-engines-compare`（两引擎 `layout.json` 契约一致）。
- 字号不一的证据：`overlay-engines-compare` 逐块显示两引擎差异（例：`b-0005-02` 9.0pt/11 行 vs 10.0pt/7 行），说明差异来自排版层适配，而非客户端渲染；已把叠加层字体改为与页面一致的衬线栈并让它优先借用下方空隙再缩字号。
- 文档：`CHANGELOG.md` 新增 v1.5（未发布）小节；`README.md` 环境要求改为「Typst 推荐、TeX Live 回退」。
- 分发落地（2026-11-26 10:40）：`src/host/typst-install.js`（钉 v0.15.1 + SHA256、下载→校验→解压→`icacls /setintegritylevel Medium`、幂等、非 Windows 报 `unsupported`）；`engine.js` 新增 `locateTypst()`（来源 env/tools/local/path）与 `typstVersion`/`typstSource`；`GET|POST /pdfdesk/engine`（进 libraryFree，POST 同源校验，错误 400/502）；设置 → 环境 新增「排版引擎」行 + 下载按钮 + zh/en 9 个文案键。验证：`node --check` 四文件 0、`check-keys` 0、`check-deps`（460）0、`host-test` 0、版本探测实测 `0.15.1`（装到 `%LOCALAPPDATA%\dsh-pdf-workbench\typst`）。文档：`docs/RELEASE.md` §7、`安装与分发.md` 新增 Typst 说明。未覆盖：POST 的真实下载未跑（22 MB + 联网 + 写 `%LOCALAPPDATA%`），待 UI 手测。

**T-20261125-13 证据（2026-11-25 20:20，清翻译缓存按钮）**

- 路由：`POST /pdfdesk/clear-translation-cache`（libraryFree），删除 `dataDir/translation/**` 与 `dataDir/translate-jobs/*`；`status === 'running'` 的 job JSON 跳过，避免打断正在跑的翻译。返回 `{ removed, skipped }`。
- 客户端：设置 → 数据 → "翻译缓存"一节，按钮 + 二次确认 + 结果提示；文案说明产物 PDF 不会被删除。
- 验证：`translate-ai-route-test` 4 条断言（200、逐页文件清空、running job 保留且 skipped=1、GET 405）。
- 待手测：设置 → 数据 → 清除翻译缓存 → 提示"已清除 N 项"；翻译中的章节不会被清掉。

**T-20261125-04 证据（2026-11-25，W3 书库范围放宽）**

- 用户 2026-11-25 18:20 指令：先做简单功能，接着做 W3 书库放宽。五项未决按早期默认执行（默认隐藏 + 书库开关、每 PDF 一章、仅 `分片/` 目录、混合目录排在标准章后）。
- Host：`src/host/index-source.js` 里不合命名规则的 PDF 从"只计数"改为保留——分配 `cNN`（排在既有章之后、不覆盖）并标记 `loose: true`；整本都是未识别文件的目录不再进 `skipped`，而是成为 `loose: true` 的书。文件名排序用码位比较（`第一章` 在 `第二章` 前，拼音排序会反过来）。
- 客户端：书库顶部出现「显示未识别书籍 / 隐藏未识别书籍」开关（存 `pdfdesk:show-loose`）；默认隐藏，隐藏时显示"有 N 本未识别书籍，仍可打开"。
- 不写盘：`索引.json` 与磁盘文件名一律不动，`loose` 只存在于内存目录。
- 验证：`node --check` 三项 exit 0；`check-keys`/`check-deps`/`host-test` exit 0；`loose-books-test.mjs` exit 0（14 条断言：未改造目录成书、标记、两个 PDF 都读、标题、编号、不再 skipped、正常书不受影响、翻译产物不进章、混合目录两类共存、编号不冲突）。
- 待手测：书库里放一本未改名的书 → 默认不出现 → 点开关 → 出现且能打开、能翻页。
- 用户 2026-11-25 18:45 补充：① 未识别书籍**也要包括整本未拆分的 PDF**；② 开关改成**两个独立按钮**——「整本书：显示/隐藏」与「未按命名拆分：显示/隐藏」，**默认都显示**，各自存本机（`pdfdesk:show-whole` / `pdfdesk:show-loose`）；③ 混合目录的 loose 章**保持直接显示**（Q3-5 = B）。
- 说明：`整本/` 目录里的书一直能显示；不显示的是"整本 PDF 放进 `分片/` 或名字不带 `cNN`"——旧逻辑会把整个目录跳过，W3 补上这个缺口。
- 用户 2026-11-25 19:05 追加问题与根因（已修）：
  - **整本书没识别**：`分片/` 根目录下直接放的 PDF 从未进入目录——`scanFragments` 只遍历子目录（`if (!entry.isDirectory() && !entry.isSymbolicLink()) continue`），`scanWholeBooks` 只读 `整本/` 与库根。修：`scanWholeBooks` 增加第三个来源 `分片/`（`wholeAt: 'fragment'`），`pdf-source.js` 的 `chapterPdfPath` 支持该位置。实测用户库：该书进入目录，`whole=true`，路径解析到 `分片\\<文件>.pdf`。
  - **按钮点了没反应**：书架的框选层用 `event.target.closest('.md-card, .md-collection, .md-btn')` 判断"按在控件上"，但 `KitButton` 渲染宿主按钮时会剥掉 `md-*` 类名，按到按钮被当成空白区 → `setPointerCapture` 抢走指针 → click 到不了按钮。修：判断里补上 `button, a, [role="button"], input, select`。
- 用户 2026-11-25 19:20 拍板：`ppt/` 这类目录 = **一本多章**（22 个 PDF = 一本 22 章），不拆成 22 本书；顶部黄色提示**自动淡出**（7 秒开始淡、7.8 秒移除，文案变化会重新出现）**且可点击关闭**。
- 未做：隐藏书籍/书架分组对 loose 书的兼容未单独验证；`loose` 书加入书架分组的入口未测。

**T-20261125-05 证据（2026-11-26 10:45，上方工具条 + 右栏疑问按钮）**

- 阅读器副栏（`md-reader-subbar`）新增绘制工具组：手、笔、橡皮、疑问、文本框、撤销、重做；图标与竖排/右栏同源，按下态复用 `annotTool`，撤销/重做复用 `undoEither`/`redoEither` 与 `undoAvailable`/`redoAvailable`（DEC-0003，单一动作源）。
- 取值：Q5-1「书本」**经用户 2026-11-26 确认为笔误，已从副栏移除**；Q5-2 = 撤销/重做；Q5-4 放副栏；Q5-5 沿用 `md-btn-small` 尺寸，手测后再定是否放大。
- 右栏预览顶部 `.md-side-bar` 在文本框之后新增疑问按钮（`toggleTool('question')`），与竖排疑问入口同一状态。
- 验证：`node --check client.js` 0；`check-keys` 0；`host-test` 0；新增 `.dsh-scratch/t05-toolbar-test.mjs`（20 条接线断言：副栏 8 个入口、图标与竖排逐一对齐、右栏疑问入口、drawbar 布局）exit 0。
- 待手测：副栏按钮逐个有按下态且与竖排同动作；右栏疑问可落框、刷新/切页后仍在、可撤销/删除；竖排工具条与快捷键无回归。

**T-20261125-08 证据（2026-11-26 10:55，成本基线）**

- **启动体积**：`client.js` 1,080,918 B（`package.json` 的 `dsh.client.immediately = true`，每次 DSH 启动都要加载解析）；Host `src/host/` 37 文件 / 355,716 B，`/pdfdesk/*` 路由 85 条；`vendor/katex` 273 KB 仅叠加层首个公式时加载。
- **启动耗时**：`index.js` 新增 `startup.json` 记录（每次 apply 落一条 `{at, applyMs, engine}`，保留 30 条）；数据在 `~/.dsh/pdfdesk/startup.json`，需要用户重启 3 次启用 + 3 次禁用才能给出中位数，目前**尚无数据**。
- **上下文 token**：`~/.dsh/pdfdesk/pressure.json` 实测，新建章节会话最小 **11,521** tokens、常见 **20k–40k**（window 1,000,000–1,048,576）；`sessionSeedText` 本身只有几百字符，成本主体是整章文本前缀（基础会话）。
- **其它 API**：翻译/会话已走 DSH 已配置模型（T-12 S3）；错误路径有测试覆盖（`translate-ai-route-test` 的 422/503/502、无图模型 422）。
- 验证：`node --check index.js` 0；`host-test` 0。
- 待拍板：Q4-2 启动目标（建议 apply ≤ 300 ms）、Q4-3 首条 token 上限（建议 ≤ 15,000，或改为「整章前缀按需注入」）、Q4-4 关闭方式（建议整插件禁用、数据保留）。
- 2026-11-26 11:25 补测「其它 API」可读错误：`ai-translate-wiring-test` 新增 3 条断言——provider 失败返回 502、消息包含模型名、保留上游原因；全部通过，实际消息为「翻译调用失败（opencode-go / deepseek-v4.1-flash）：401 unauthorized」，满足 §4.3-1 的「可读 + 指明功能与供应商/模型」。
- 2026-11-26 11:35 关闭安全核验（只读，未实际禁用）：用户数据全部在插件**外部**——`~/.dsh/pdfdesk/`（8 个状态文件 + translation/jobs，35 文件 / 22.29 MB）与书库的 `.pdfdesk/`（`annotations/`、`cache/`、`questions/`，19 文件 / 85,311 B）；插件目录内没有任何 `.pdfdesk`/`libraries.json`/`state.json`（只有 `package.json`、`package-lock.json`、`screenshots.json`）。profile 里是 `link:C:/…/math-desk` 依赖，禁用=删依赖项，不会碰外部目录 → 重新启用后 `libraries.json`/`state.json`/`.pdfdesk` 原样可读。§4.3-4 的「关闭状态重启后保持」属 DSH 插件管理行为，插件侧无需改动。

**T-20261125-16 证据（2026-11-26 11:00，叠加层复制入口）**

- 叠加工具栏新增「复制译文」：按 `box[1]` 纵向排序把本页块的 `md` 拼成文本写入剪贴板（`navigator.clipboard`，不可用时 `document.execCommand('copy')` 降级）；空页提示「这一页没有可框的文本块」。
- 复制的是文本层正在画的那份块，不重新解析 PDF；**不改任何指针手势**，因此与框选/画笔/疑问不冲突。
- 验证：`node --check client.js` 0；`check-keys` 0；新增 `.dsh-scratch/c-copy-test.mjs`（14 条断言）exit 0。
- 未做：叠加层内划选/选中复制（会与框选手势抢指针，待用户拍板手势后再实现）。
- **已知坏点（2026-11-26 14:10，用户手测）**：「复制译文」在部分页面仍提示「这一页没有可框的文本块」。`copyPageTranslation` 取的是 `GET /pdfdesk/blocks` 返回的 `overlayTextBlocks`，而「显示」与「复制」可能不是同一来源：无 `layout.json` 的页走位图回退仍能显示文字，但块上的 `md` 为空 → 复制为空。修法：复制在块拼不出文本时回退到页级译文（让 `/blocks` 在无 layout 时也返回 `md`，或新增只读 `pageMd`），不要依赖 layout。详见 `PDF阅读插件-v1.5-后续-交接-2026-11-26.md` §3。→ **2026-11-26 11:40 按此落码，11:45 用户手测判定「叠加层显示错乱」；11:50 整组按用户要求撤下，见下方结论。**
- **待做（2026-11-26 用户追加）**：双语模式也要支持复制。双语右栏是 pdf.js 渲染的 `_translated.pdf`，没有 DOM 文本，需在双语列头加「复制译文」按钮（或复用副栏按钮），数据源同样走页级译文缓存，公式按设置定界符输出。→ **随整组一起取消（2026-11-26 11:50）。**

**T-20261125-16 结论（2026-11-26 11:50，复制 / 划选整组撤下）**

- 用户手测（重启后）：叠加层**显示错乱**，判定「完全坏掉了」，指令「取消这个复制的功能」；确认范围 = **整组都删**（两个复制入口 + Alt 划选/「选字」+ 设置里的「公式复制格式」），叠加回到位图显示。
- 根因（说明为什么这次一定会看见）：`/pdfdesk/blocks` 以前只发 PDF 原文块 + 版面几何，客户端按 `md` 非空过滤，`overlayTextReady` 永远为 false → v1.5 的 DOM 文本层**从未真正绘出**，叠加一直走位图层（这层是用户已经认可的显示）。补发 `md` 后文本层第一次真正生效，真机上的字体/行距/位置与位图不一致，于是「显示错乱」。**结论：复制功能的前提（让客户端拿到每块译文）与当前叠加显示方案冲突，先不修显示，直接撤功能。**
- 已撤（`git diff` 只留 D 的 Typst 与上一波未提交功能）：
  - `src/host/routes.js` `/pdfdesk/blocks`：恢复只发 `{ ok, blocks, page }`，不再读 `blocks.json` / `page-NNN.md`，不返回 `pageMd`。
  - `client.js`：删 `copyPageTranslation` / `copyDualTranslation` / `translationTextOf` / `writeClipboard` / `selectionLatex` / `mathForCopy` / `readCopyMathFormat` / `writeCopyMathFormat` / `COPY_MATH_FORMAT`；删叠加副栏「复制译文」「选字」按钮与 Alt 划选提示、双语列头「复制译文」按钮与结果行、`altSelect`/`selectMode` 状态与 Alt 监听、`maskDown` 的 Alt 拦截、`OverlayTextLayer` 的 `selectable`/`data-select`/`onCopy`/`data-latex`、`.md-overlay-text[data-select]` 两条 CSS；删 zh/en 的 `copyTranslation*`、`overlaySelect*`、`translatePrefsMath*` 共 9 对文案键与设置里的公式格式下拉。
  - 保留：v1.5 的文本层组件与 fit/overflow 代码原样保留（休眠，`md` 不到即不绘出）；`overlayBlocksEmpty` 文案仍给「框住本页块」用。
- 测试处置：删掉只测已撤功能的 `alt-select-test.mjs`、`c-copy-test.mjs`、`copy-translation-test.mjs`（`peek-copy.mjs` 临时诊断一并删）；新增 `.dsh-scratch/copy-removed-test.mjs`（18 条守卫：路由不发 md/pageMd、两个入口与文案不在、划选管线不在、文本层仍按 md 过滤保持休眠）。
- 验证（exit 0）：`copy-removed-test.mjs` 18 条；`node --check client.js / index.js / src/host/*.js`；`check-keys`、`check-deps`、`host-test`、`translate-ai-route-test`、`overlay-text-layer-test`、`t05-toolbar-test`、`fit-cap-test`、`translate-prefs-test`、`split-ui-test`、`env-guide-test`、`dual-overlay-test`。
- 未提交；需要用户重启手测：叠加应回到「位图 + 框」的原样显示，且界面里不再有复制/选字入口。
- 遗留：若要重做复制，必须先解决「文本层与位图的显示一致性」，否则会重演这次错乱；届时先删 `copy-removed-test.mjs`。

**T-20261125-17 证据（2026-11-26 11:05，两引擎排版差异量化）**

- `overlay-engines-compare`（真实 85 块）：字号 |Δ| 最大 **1.20pt**、均值 **0.13pt**；行数差 **−4..+2**；Typst 多 **6 块** overflow；耗时 **70.68s vs 7.94s（8.9×）**；逐页基线最大偏差 LaTeX ≤0.67pt、Typst ≤0.58pt。
- 最大差异样本：`b-0005-02`（9.0pt/11 行 vs 10.0pt/7 行）、`b-0004-13`（10.5/14 vs 9.7/10）、`b-0004-09`（9.9/10 vs 9.8/7）——共同点是「LaTeX 行数明显多于 Typst」。
- 判断：字号不一致的主因是两端断行不同触发的自适应缩放，不在客户端；下一步先确认 LaTeX 的 `lines` 是否把测量标记行计入（若是，差异被高估），再决定调 Typst 断行/行距还是调上限。单开调优单元，不在 D 收尾里硬调。
- 2026-11-26 11:15 归因（新增 `.dsh-scratch/inspect-block.py`、`inspect-page.py`）：`b-0005-02` 两引擎的放置 `box` **完全相同**（宽 375.4pt、高 0.1308），但 LaTeX 测到 11 行 9.0pt 且 `dst` 越出 box（dstW 0.8554 > box 右缘、dstH 0.1335 > box 高），Typst 测到 7 行 10.0pt 且 `dst` 落在 box 内（0.8282 / 0.0683）。同一页其余块行数一致（1/5/1/5/6），只有这一块差 4 行 —— 说明差异集中在「长段 + 行内公式多」的块，是**断行策略/行内公式宽度**不同，不是测量标记行（+4 行不可能来自 1 行标记）。
- 2026-11-26 11:45 再归因：两引擎的 `w_pt` 计算**逐字相同**（`room_right` → `max(40, min((right-left)*页宽, 页宽-x-4))`）。该块译文 256 字符，375pt 宽、9pt CJK 本应约 41 字/行（≈7 行），LaTeX 却排了 11 行 ≈ 23 字/行 —— 等于段内实际字形约 16pt，说明 LaTeX 的 `\fontsize` 没有作用到 CJK 字体（混排字号不一致），这才是 "C 时代看起来对不齐/字号不一" 的来源；Typst 的 7 行才是忠实结果。→ 结论修正：**优先做方案 B**（给 Typst 的 6 个 overflow 块加「最多缩 6% + 溢出标记」，保证整页视觉一致），LaTeX 侧的混排字号问题已随 D 移除，不再修。
- 2026-11-26 12:20 实施方案 B（客户端自适应）：单块缩到 **0.94** 即停（`current > 0.945` 守卫），停止后保留字号并标 `data-overflow`（红虚线）；标记同时来自排版器的 `block.overflow` 与客户端上限 `overflow?.has?.(id)`，用 `overflowSig` 去重避免重复渲染。仍在收缩前借用下方空隙，尽量不触发上限。验证：`node --check client.js` 0、`overlay-text-layer-test` 0、新增 `.dsh-scratch/fit-cap-test.mjs`（8 条断言）0。可回退：只改 `client.js` 的 fit 段与一处渲染属性。

**T-20261125-10 预研（2026-11-26 12:00，只读）**

- 依赖：本机 **PyMuPDF 1.20.2** 已在（插件本就依赖），`pypdf` 未装 —— 拆分工具可以零新增依赖。
- 体量两条路线：
  - **A 复用 pdf.js 缩略图网格**：`pdf.min.mjs` 458,705 B + worker 1,265,413 B ≈ **1.7 MB**，交互最好（缩略图选页、点页间加拆点），符合需求「>1 MB → 独立仓库、不集成」；
  - **B PyMuPDF 预生成缩略图**：只输出缩略图 + 一个轻 HTML，**<100 KB**，但缩放/重排交互弱。
- 建议：独立仓 `pdf-split`，单个 `split.py`（outline 按章切 + 页码范围命名 `<书id>_cNN_<章名>_p起-止.pdf`，输出到 `分片\<书id>\`）+ 单个 HTML；默认 A，B 作为极简变体。
- 待用户定：仓库名/许可、只要「书签按章切」还是也要「缩略图手选」（Q2 各项）。

**「Alt+拖选 + 复制公式格式」证据（2026-11-26 13:20，用户拍板）**

- 用户拍板：支持 **Alt+拖选**，但必须有**明显提示**；复制数学公式必须是 **LaTeX 格式**，并让用户自选 **`$…$`/`$$…$$`** 或 **`\(…\)`/`\[…\]`**。
- 实现：① 叠加层在按住 Alt 时切到可选文本（`data-select="true"` → `pointer-events:auto; user-select:text`），同时 `maskDown` 对 `altKey` 直接返回，不画框；② 公式节点带 `data-latex`，`copy` 事件用选区克隆 + LaTeX 重建写剪贴板（否则复制到的是 `x2` 这种渲染字形）；③ 复制格式偏好 `pdfdesk:copy-math-format`（默认 `$`，可选 `\(`），「复制译文」按钮与 Alt+Ctrl+C 都遵守；④ 副栏常驻提示「Alt+拖选 可选中译文，Ctrl+C 复制（公式保持 LaTeX）」；⑤ 设置 → 数据 → 翻译偏好 增加「复制的公式格式」下拉。
- 验证：`node --check client.js` 0、`check-keys` 0、`.dsh-scratch/alt-select-test.mjs` **16 条断言全过**（含 7 条纯函数行为断言：`$` 原样、`\(` 转换、先块级后行内、纯文本不动）。
- 待手测：Alt+拖选出现蓝色选区；Ctrl+C 粘贴到笔记里公式是 LaTeX；切到 `\(` 后两种复制都变 `\(…\)`。

**「翻译减少重复操作」证据（2026-11-26 12:55，用户新指令）**

- 用户原话：「翻译要尽可能减少用户的重复操作」。
- 三处减少：① 成本/附件确认弹窗里可勾「以后不再询问」，勾后每章直接开跑（**覆盖已有译文的确认保留**，因为不可逆）；② 目标语言存本机（`pdfdesk:translate-target`），重开阅读器不再回到 `zh`；③ 翻译完成后**自动打开叠加**（`pdfdesk:translate-auto-overlay`，默认开，可在 设置 → 数据 → 翻译偏好 关掉）。
- 设置新增「翻译偏好」区块（两个开关）；弹窗新增「以后不再询问」；zh/en 各 6 个文案键。
- 验证：`node --check client.js` 0、`check-keys` 0、新增 `.dsh-scratch/translate-prefs-test.mjs`（12 条断言）0。
- 待手测：勾「以后不再询问」→ 下一章点翻译应直接开始；翻译完应自动进叠加；设置里关掉自动叠加后不再自动打开。

**T-20261125-10 证据（2026-11-26 12:40，拆分器核心）**

- 用户 12:30 定范围：**页间剪刀手选 + 自定义页码范围**、只要普通 PDF、按插件命名写进 `分片/`、支持多文件拆分、**先不公开（本地脚本）**、「只做对我们插件有帮助的功能」。
- 新增 `tools/split_pdf.py`：`--ranges "1-10,11-17"` / `--breaks "10,17"` / `--bookmarks` 三种输入，输出 `<id>_cNN_<标题>_p起-止.pdf`（标题缺省 `未命名`，非法字符清理）到指定目录，并写 `拆分清单.json`；越界、缺模式、无书签都明确报错，不猜。
- 验证：`.dsh-scratch/split-pdf-test.py` **10 条断言全过**（真实 3 页章节：ranges 出 2 份、breaks 出 3 份、命名合规、清单完整、越界/无模式拒绝、无书签提示）。
- 待做：缩略图 + 页间剪刀 UI（复用插件已 vendor 的 pdf.js，**不新增体积**）、多选区一次导出、接「拆分工具」把 `pdfsplit` 复制进书库 `工具/`。
- 2026-11-26 13:40 UI 已落码：整本书书页右上角「拆分为章节」→ `SplitDialog`（`md-split` 网格）：缩略图按 `IntersectionObserver` 懒渲染（124 页不一次性画）、页间剪刀点一下加拆点/再点取消、右侧实时显示范围与输出文件名预览、`开始拆分` 走 `POST /pdfdesk/split`；Host 侧解析整本 PDF → `runTool('split_pdf.py', …)` 写进 `分片/<书id>/`，完成后自动 `reload()` 书库。验证：`node --check` 三处 0、`check-keys` 0、`host-test` 0、新增 `.dsh-scratch/split-ui-test.mjs`（17 条接线断言）0；`split-pdf-test.py` 10 条仍全过。

**「环境引导正常化 + 开发者模式收口」证据（2026-11-26 11:55）**

- 用户指令：① 调试期「每次启动都弹环境清单」的做法取消，改成正常要求；② 开发者模式相关的东西不许随发布包上传，上传前必须检查。
- 改动（`client.js`）：删 `ENV_GUIDE_ALWAYS`（原值 `true`，导致每次启动都弹）；正常门控改为 **缺项 且 没点过「不再提示」** 才自动出现；开发者模式（`pdfdesk:dev-mode`，仅本机）仍可重放新用户清单（忽略缺项与确认状态）。
- **设置 → 环境** 新增「重新打开『开始前检查』」入口 + 说明（`guideForced` 强制打开，关闭后恢复常规门控）——这补上了交接 §4.4 的待办。
- 引导脚注文案从「调试期每次启动都会显示；正式版只弹一次」改为「缺项时自动出现；点过『不再提示』后，可在 设置 → 环境 重新打开」。
- 开发者模式收口为 `const DEV_MODE_SUPPORTED = true`（状态初始化与 `Ctrl+Shift+D` 监听都由它门控）；徽标与快捷键监听用 `// pdfdesk:dev-only-start` … `// pdfdesk:dev-only-end` 标出，供打包时删除。
- **发布闸门（2026-11-26 12:15 用户拍板后落码）**：新增 `scripts/prepare-release-client.mjs`——把 `DEV_MODE_SUPPORTED` 改成 `false`、删掉所有 `pdfdesk:dev-only-*` 块、拒绝 `ENV_GUIDE_ALWAYS` 回归、改写后 `node --check`；`build-dist.ps1` 在拷贝完成后调用它，失败即中止；`docs/ci.md` §3 发布前清单加一条。
- 验证（exit 0）：`env-guide-test.mjs` 25 条（含「没有 ENV_GUIDE_ALWAYS」「缺项才弹」「不再提示生效」「设置可重开」「DEV_MODE_SUPPORTED 可编译关闭」）；新增 `.dsh-scratch/release-guard-test.mjs` 13 条（正常改写、徽标/快捷键被删、状态编译成常量、相关文案不进包、清理后可解析、`ENV_GUIDE_ALWAYS` 回归拒绝、标记不成对拒绝、开关缺失拒绝、重复清理幂等）；`node --check client.js` 0；`check-keys` 0；`check-deps` 0；**真跑了一次 `build-dist.ps1`**（1.4.1）：guard 输出「developer mode removed」，泄漏检查通过，zip 6,038,971 B；解包核对分发版 `client.js` = `DEV_MODE_SUPPORTED = false`、无 `pdfdesk:dev-only` 标记、无 `devModeBadge` / `devModeHint` / `Ctrl+Shift+D` / `pdfdesk:dev-mode` / `setDevMode`、`devMode` 已成常量 `false`、`node --check` 0，仓库源码仍保留开发者模式；核对后已把测试产物删除并还原原 `dist\`。
- 顺带修：`docs/todo.md` 两处本机绝对路径（会触发 `build-dist.ps1` 的泄漏检查）。
- 使用方式（拆实例，不拆版本）：桌面版留市场版；开发用独立档 `dsh web --profile pdfdev` + `dsh plugin --profile pdfdev add link:<repo>`，插件数据用 `cordis.patch.yml` 的 `dataDir`/`libraryDir` 指到测试目录。操作手册与启动脚本在工作区根：`PDF阅读插件-开发实例与发布闸门-2026-11-26.md`、`dsh-pdfdev.ps1`（不放进仓库，含本机路径）。

**「每次打开都提示环境」修复证据（2026-11-26 13:55）**

- 用户报告：环境引导「开始前检查」每次打开都出现，要求先修好。
- 复现/定位（本机只读核对）：Chromium localStorage 的 origin 是 `dsh-app://app`（Desktop 壳的稳定 origin，**不是** `http://127.0.0.1:<随机端口>`），所以偏好本身能跨启动保留；`pdfdesk:env-onboarded` 已存为 `1`（用户点过「不再提示」）。正常门控下不会再弹，唯一绕过它的是**开发者模式**：旧代码 `if (!guideForced && !devMode && ...)` 让开发者模式每次启动都重放清单；本机 leveldb 里存在 `pdfdesk:dev-mode` 键（至少切换过一次），结合「点过不再提示仍每次弹」判定该开关仍开着。
- 修复（`client.js`）：① 开发者模式不再在每次启动重放清单；改成**切换开启时重放一次**（`devReplay` state，不持久化，关掉清单即清除）。② 「知道了」现在也算确认：把当前缺项类别记进 `pdfdesk:env-guide-seen`，同一类缺项下次不再自动弹；装了东西（缺项变少）保持安静，出现**新的**缺项类别才再提醒一次。③ 「不再提示」仍长期静默；`设置 → 环境 → 重新打开『开始前检查』` 仍可随时手动重放。徽标提示与清单脚注同步。
- 验证（exit 0）：`node --check client.js`；`env-guide-test.mjs` 改断言（门控用 `devReplay`、`env-guide-seen` 规则、`知道了` 写 seen、启动不受开发者模式影响）；`release-guard-test.mjs` 仍通过（dev-only 块可整体删除、`DEV_MODE_SUPPORTED` 可编译成 false）；`check-keys`、`check-deps`、`split-entries-test`、`host-test` 全过。
- 未覆盖：真机视觉（徽标/清单出现时机）需重启手测；用户当前那份 localStorage 里 `pdfdesk:env-onboarded` 已是 1，重启后不应再出现清单；若想彻底关掉开发者模式按 `Ctrl+Shift+D`。旧数据兼容：`env-guide-seen` 缺失时按空数组处理，不影响已有 `env-onboarded`。
- → 2026-11-26 14:05 用户拍板：开发者模式只能重放清单、模拟不了新用户，**整体删除**；见下条证据。

**「删除开发者模式」证据（2026-11-26 14:05）**

- 用户判断：开发者模式只能换出「开始前检查」提示，模拟不了空书库/新用户环境，"可以删掉了，我还是跑虚拟机吧"。
- 删除（`client.js`）：`DEV_MODE_SUPPORTED` 常量、`devMode`/`devReplay` 状态、`Ctrl+Shift+D` 监听、右下角徽标、`devModeBadge`/`devModeHint` 中英文案、`.md-dev-badge` 样式、`pdfdesk:dev-mode` 键；环境清单门控回到「缺项类别 + 已确认 + 不再提示」，不再有开发调试旁路。
- 发布闸门（`scripts/prepare-release-client.mjs`）：保留 dev-only 标记块删除与 `ENV_GUIDE_ALWAYS` 拒绝，新增拒绝 `DEV_MODE_SUPPORTED` / `Ctrl+Shift+D` / `pdfdesk:dev-mode` / `devModeBadge` / `devModeHint` 残留，改写后 `node --check`；`docs/ci.md` 发布前检查同步。
- 验证（exit 0）：`node --check client.js`、`node --check scripts/prepare-release-client.mjs`；`env-guide-test.mjs`（含「developer mode removed」断言）；`release-guard-test.mjs` 11 条（正常清理、解析、无 dev-only/无开发者模式残留、`ENV_GUIDE_ALWAYS` 拒绝、标记不成对拒绝、字样残留拒绝、dev-only 块被删、幂等）；`check-keys`、`check-deps`、`host-test`。
- 兼容性：旧 localStorage 里残留的 `pdfdesk:dev-mode` 不再被任何代码读取，无害；`env-onboarded` / `env-guide-seen` 不受影响。

**T-20261126-03 证据（2026-11-26 14:20，布局标准 + 只读数据位置）**

- 新增 `docs/LAYOUT.md`：PDF 区（`分片/`、`整本/`）与数据区（`产物/`、`封面/`、`.pdfdesk/`、`回收站/`、`工具/`、`索引.json`）的归属、谁写谁读、可删性；全局 `%DSH_HOME%/pdfdesk/` 各文件用途与可删性；写明**目录名不改**、备份/导出不含 PDF、只删可重建项。目录名一个没动。
- Host：`GET /pdfdesk/bootstrap` 两个分支（有书库/无书库）都新增只读字段 `dataDir`，只增不改，客户端不提交它。
- 客户端：`catalog` 读取 `data.dataDir`；`SettingsDialog` 新增 `libraryDir` / `dataDir` 两个 props；设置 → 数据 顶部新增只读区块「数据位置」（书库目录、插件数据目录 + 说明「由 profile 配置决定，不能在设置里修改」+ PDF 区/数据区一句话）；中英文案各 6 键。
- 缓存占用**不在本单元**：todo 表把「缓存占用显示」列在 T-06，且 bootstrap 里递归统计大缓存会拖慢每次加载；T-06 再做（可在需要时按需计算）。
- 验证（exit 0）：新增 `.dsh-scratch/layout-test.mjs` **26 条**（文档存在与目录登记、无书库时 bootstrap 仍返回 `dataDir`、有书库时 `dataDir`+`libraryDir`、客户端读取与传参、只读区块存在、没有写回入口、6 个文案键中英各一份、Host 两分支都发字段）；回归 `check-keys`、`check-deps`、`env-guide-test`、`release-guard-test`、`split-entries-test`、`split-ui-test`、`host-test`、`imports-test`、`book-import-test`、`routes-e2e-test`；`node --check` 全部源文件。
- 未覆盖：设置页视觉与长路径换行需真机手测；路径只读展示不阻止用户去资源管理器改目录（文档已写清后果）。

**T-20261126-04 证据（2026-11-26 14:30，译文缓存迁入书库）**

- 用户 2026-11-26 14:05 确认按计划做 T-04（DEC-0014 §5）。
- 新增 `src/host/translation-cache.js`：`translationRoot(library)` / `chapterCacheDir(library, book, code)`（`<库>/.pdfdesk/translation/<书id>/<章>`）、`legacyTranslationRoot(dataDir)`，以及 `migrateTranslationCache({ dataDir, libraries })`：
  - 只搬**归属唯一**的书：书 id 只在恰好一个已登记书库的 `分片/<id>/` 或 `整本/<id>.pdf` 中出现；
  - 一个书库都没有、或多个书库都有同名书 → **不猜**，旧缓存原地保留并计入 `skipped`；
  - 跨卷（插件数据在 C:、书库在 D:）`rename` 失败时复制 + 校验大小后删源；失败保留旧数据并告警；
  - 目标已存在同名文件：大小相同视为重复、删旧；大小不同保留两边、告警（不覆盖）；
  - 写 `<书book>/.migrated-from-global` 标记；旧目录清空后删除；重复运行无副作用（幂等）。
- `index.js`：启动时创建迁移 Promise（无登记书库时用 profile 的 fallback 书库），`ctx.logger` 记录告警，并把 `translationMigration` 注入路由；迁移失败只告警、不阻塞插件。
- `routes.js`：`/blocks`、`/translate-chapter`、三个 rebuild（overlay/realign/translated）改用 `chapterCacheDir(...)`；六条涉及缓存的路由在分发前 `await ensureTranslationCache()`（等待迁移，异常吞掉不影响路由）；「清除翻译缓存」改为清**每个已登记书库**的 `.pdfdesk/translation` + 旧全局目录 + `translate-jobs`（仍在跑的 job 跳过）。
- `backup.js`：书库数据改为按条目复制并**排除 `.pdfdesk/translation`**——迁移包继续不含译文缓存（手稿 §3.1 的承诺；缓存可重建、跨库变大后也不该进包）。
- `docs/LAYOUT.md`：登记 `<库>/.pdfdesk/translation/<书id>/<章>/`，并把全局 `translation/` 标为「已迁入书库，仅剩无法判断归属的旧数据」。
- 验证（exit 0）：新增 `.dsh-scratch/translation-cache-test.mjs` **29 条**（路径助手；唯一归属搬迁 + 标记 + 旧目录删除；同名书跳过且两边都不建新缓存；幂等；删掉另一个书库后重跑才搬；路由无旧全局路径、5 个读写点用新助手、6 条路由等待迁移；`index.js` 注入；清除缓存清各库且先等迁移；迁移包保留标注、排除译文缓存）；`translate-ai-route-test.mjs` 夹具改到 `<库>/.pdfdesk/translation`（`libraries.list()` 返回登记项）；回归 `check-keys`、`check-deps`、`layout-test`、`env-guide-test`、`release-guard-test`、`host-test`、`imports-test`、`book-import-test`、`split-import-test`、`split-entries-test`、`split-ui-test`、`backup-test`、`backup-create-test`、`backup-import-test`、`translate-ai-route-test`；`node --check` 全部源文件。
- 未覆盖 / 需手测：**真实跨卷迁移**（用户 `dataDir` 在 C:、书库在 D:，重启后 `Serre表示论` 的 18 个缓存文件会走 copy+校验+删源，测试机同卷只覆盖 rename 分支）；旧译文在迁移后能否继续叠加/重建（需打开已译章节看叠加与双语）；迁移期间不要开新翻译（启动瞬间完成，窗口极小）。
- 兼容性：旧全局 `translation/` 只保留无法判断归属的内容；插件不再从旧路径读（不做回退，避免再次串缓存）。

**T-20261126-05 证据（2026-11-26 14:40，导出书库包）**

- 新增 `src/host/library-export.js`：把 `索引.json` + `.pdfdesk/`（**排除 `translation/`**）+ 可选 `产物/` 复制到临时目录，`packDirectory` 打包到 `%DSH_HOME%/pdfdesk/backup/library-export-<UTC时间>.zip`；manifest 写 `format: 'pdfdesk-library-export'`（故意不用迁移包的 `1`，避免被「导入迁移包」误认）、`kind`、`note`（写明不含 PDF）、`library`、`included: { index, libraryData, artifacts, pdf: false }` 与逐文件 sha256。
- `backup.js`：`buildManifest`/`packDirectory` 增加可选 `format` 透传（默认仍是迁移包格式 `1`，旧调用不变）。
- `routes.js`：新增 `POST /pdfdesk/library-export`（same-origin + JSON：`{ includeArtifacts }`，无书库 409，失败 500）；`/pdfdesk/backup/file` 的合法文件名放宽为 `dsh-workbench-backup-*.zip | library-export-*.zip`（仍禁止路径穿越）。
- `client.js`：设置 → 数据 新增「导出书库包」区块：说明（不含 PDF，要 PDF 自己压缩 `分片/`、`整本/`）、复选框「包含产物」、开始打包、生成后下载链接与大小；中英各 7 个键。
- `docs/LAYOUT.md`：把「导出书库包」从待做改为已实现，并写清内容与 manifest。
- 验证（exit 0）：新增 `.dsh-scratch/library-export-test.mjs` **25 条**（200、文件名、下载地址、报告 `pdf:false`；ZIP 内有 `索引.json`/标注、无 `translation/`、无 `分片/`、无 `整本/`、包内无任何 `.pdf`；manifest kind/format/note/文件清单/书库；`includeArtifacts` 时产物进包；下载内容一致、非法名 400；迁移包下载仍可用且可 `readBackup`；无书库 409）；回归 `check-keys`、`check-deps`、`layout-test`、`translation-cache-test`、`env-guide-test`、`release-guard-test`、`host-test`、`imports-test`、`book-import-test`、`split-import-test`、`backup-test`、`backup-create-test`、`backup-import-test`、`translate-ai-route-test`、`split-entries-test`、`split-ui-test`；`node --check` 全部源文件。
- 未覆盖 / 需手测：设置页按钮与下载视觉；真实库（索引 + 标注 + 产物）打包体积与耗时；「包含产物」时大 PDF 的打包内存（`packDirectory` 走 Python zip 优先，无 Python 时 Node 全内存）；导出的包在另一台机器手工解压后的合并（目前没有「导入书库包」入口，属后续单元）。
- 兼容性：迁移包格式与下载路径不变；新增文件名前缀只放宽了下载校验。

**T-20261126-08 证据（2026-11-26 15:05，后台打包 + 打包记录 + 打开位置）**

- 用户报告：点「打包数据」弹「迁移操作失败 (Failed to fetch)」。定位：本机真数据打包需要 7.5s / 126 MB（会话 121 MB 占大头），而客户端通用请求超时是 12s；长请求一旦被传输层掐断，前端只看到 `Failed to fetch`。结论：把打包从同步请求改成后台任务，而不是继续调超时。
- 新增 `src/host/exports.js`：`listExports(dataDir)` 直接扫 `backup/` 得到两类包（`dsh-workbench-backup-*.zip` / `library-export-*.zip`），按时间倒序；文件被移走或删除后自然消失（没有会过期的索引文件）；`startExportJob(kind, run)` 同一时间只允许一个任务，完成/失败留在内存 job 列表；`revealInFileManager(path)` 用资源管理器选中文件（macOS `open -R`、Linux `xdg-open`）。
- `routes.js`：`POST /backup` 新增 `action: 'create-async'`（返回 job；旧 `create` 保留兼容）；`POST /library-export` 支持 `async: true`；新增 `GET /exports`（记录 + job 列表，免书库）与 `POST /reveal {name}`（只接受插件的包名、文件必须存在、回调路径固定在 `backup/` 内；测试可注入 `revealFile`）。
- `client.js`：打包数据 / 导出书库包都改为「立即返回 job → 每 1.5s 轮询 `/exports`」；新增「打包记录」区块：类型 · 时间 · 大小 +「下载」+ 📂「打开文件位置」；运行中/完成/失败状态行；两个按钮共用同一 busy（一次只能打一个包）。旧同步响应字段与下载逻辑删除。
- 记录不进迁移包：迁移包只收 `PLUGIN_STATE_FILES` + 书库 `.pdfdesk`，`backup/` 目录本来就不在包内；记录又是扫描得出，无需排除逻辑。
- 验证（exit 0）：新增 `.dsh-scratch/exports-test.mjs` **22 条**（两类包都出现、忽略 `staging-`/`pre-import-`、倒序、删除文件后记录消失、`create-async` 立即返回 running → 轮询 done → 记录出现且可下载、书库包 async 同样、`reveal` 只在 backup 内且校验名字/存在、并发打包 409、没有额外索引文件）；`library-export-test`、`backup-create-test`、`backup-import-test`、`backup-test`、`imports-test`、`translation-cache-test`、`layout-test`、`host-test`、`routes-e2e-test`、`check-keys`、`check-deps`、`env-guide-test`、`release-guard-test` 全过；`node --check` 全部源文件。
- 兼容性：旧客户端仍可调同步 `create`/同步导出；新客户端不再使用它们。
- 未覆盖 / 需手测：真实 126 MB 打包在设置页的等待体验（可离开面板再回来）、📂 是否按预期在资源管理器中选中文件、打包中关闭面板/刷新页面后的记录恢复（job 只在内存，完成后记录从目录扫出来）。

**T-20261126-09 需求与进度（2026-11-26 15:20）**

- 用户 15:10 回答：① **PDF 包分组**：有拆分的按子目录成书，未拆分的整本 PDF 也可单独选；② **笔记包**：兼容「导出书库包」与「整机迁移包」；③ **阈值 64 MB**；④ **入口**：设置 → 数据「导入书籍包」与书库「+」共用同一向导。
- 已落码（15:20）：**大文件两次提醒**。客户端导入 PDF 前检查 `file.size > 64 MB`：第一次弹「文件较大，建议拆分（说明上下文/花费代价）」，选「仍然导入」后再弹一次后果确认，确认后请求带 `allowLarge=1`；取消则跳过该文件并提示。Host `/imports` 与旧 `/import` 的 pdf 分支只在 `allowLarge=1` 时把上限放宽到 2 GB（`MAX_ARCHIVE_FILE_BYTES`），md/txt 仍为 64 MB；`importSingle` 支持 `maxBytes`。中英文案各 7 键。
- 验证：`imports-test.mjs` 增至 **38 条**（新增「确认后允许导入超过 64 MB 的整本 PDF」；原来拒绝 65 MB 的断言保留）；`check-keys`、`node --check` 通过。
- 大文件提醒已落码（见下）；导入向导也已落码（2026-11-26 15:40），证据见下条。
- 设计假设（实现时按此，若不同意再改）：书 id 取子目录名；散装整本 PDF 的书 id 取文件名 stem；已有书判定用「大小 + sha256」对比该库 `整本/` 与 `分片/` 下的 PDF；笔记包中按 `.pdfdesk/annotations|questions|attachments/<书id>` 匹配，同名书跨多个迁移书库 id 时取并集并提示。

**T-20261126-09 实现证据（2026-11-26 15:40，导入向导）**

- 新增 `src/host/book-wizard.js`：
  - `booksFromPdfEntries`：ZIP 里 `<书id>/<章>.pdf`（忽略开头 `分片/`）= 分片书；散装 `<书名>.pdf`（忽略开头 `整本/`）= 整本书；非 PDF / 假 PDF 跳过并告警；书 id 合法性校验。
  - `notesFromEntries`：同时接受「导出书库包」（`.pdfdesk/annotations|questions|attachments/<书id>/…`）与「整机迁移包」（`libraries/<libId>/.pdfdesk/…`）。
  - `inspectBookPack`：逐本给出文件清单、大小、`existing`（对书库 `整本/` + `分片/` 按大小 + sha256 比对）、`notes` 统计、`warnings`。
  - `applyBookPack`：只处理勾选的书；已存在的书**不复制 PDF**；分片书写进 `分片/<书id>/`（同名同内容算重复、不同内容 `-2`），整本书写进 `整本/`；笔记按每本 `merge`（缺则补）/`overwrite`（覆盖）/`skip` 写入 `.pdfdesk/<类别>/<书id>/…`；全部临时文件 + rename 原子落盘。
- `routes.js`：新增 `POST /imports/stage`（原始字节暂存为 `stage-<uuid>.zip`，只收合法 ZIP，两小时未用自动清理）、`POST /book-import/inspect`、`POST /book-import/apply`；令牌严格校验格式与存在性，apply 后删除暂存包；无书库 409、坏包 400、过期 404。
- `client.js`：新增 `BookImportWizard` 面板（选 PDF 包 / 可选笔记包「导出书库包或整机迁移包」→ 逐本勾选 → 开始导入 → 报告）；已有书自动勾选并置灰（PDF 不重复导入），笔记列可选合并/覆盖/跳过；两个入口共用：设置 → 数据「导入书籍包」、书库「+」（文件框同时接受 `.pdf` 与 `.zip`，ZIP 走向导，单 PDF 走原快速导入 + 拆分询问）。旧的「导入书籍包」直传 UI 删除（Host 旧路由保留兼容）。
- 验证（exit 0）：新增 `.dsh-scratch/book-wizard-test.mjs` **26 条**（暂存/坏 ZIP、分组两种书、跳过非 PDF/假 PDF、已有书标记、书库包与迁移包笔记识别、只导入勾选书、已有书不重复复制、笔记 merge/overwrite、apply 删暂存、坏令牌/过期令牌、ZIP 穿越拒绝）；`split-entries-test`（文件框接受 zip + 向导接线）、`book-import-test`（改断言到向导）更新；回归 20 个脚本全过；`node --check` 全部源文件。
- 未覆盖 / 需手测：向导的视觉与交互（无头浏览器断言不具备）；真实大包、同名不同内容、笔记包与书 id 不匹配时的提示；`+` 入口选 PDF 与选 ZIP 两条路径；导入后书库刷新与「顺便拆分」提示的先后。
- 兼容性：旧 `/library-import` 路由与 `book-import.js` 仍保留（无 UI 入口）；大文件两次提醒与 `allowLarge` 逻辑不变。

**2026-11-26 15:45 修复与新增（打包失败根因、书库名、PDF 包）**

- **`net::ERR_UNEXPECTED` 根因**：`POST /pdfdesk/backup` 的 JSON 体上限是 16 KB；客户端「包含浏览器设置」把全部 `pdfdesk:*`（含逐页 `masks/annots/page` 缓存）装进 `settings`，一旦超过 16 KB，Host 的 `readJson` 直接 `request.destroy()`，Chromium 侧就是 `ERR_UNEXPECTED`（不是超时，也不是路由异常）。修法：① Host `mutationBody` 支持可选上限，`/backup` 放宽到 16 MB；② 客户端新增 `isPortableSetting()`，只迁移真正的偏好键，排除 `masks/annots/page/partial/translate-job/shared-branch/diag/debug/dev-mode`；③ 应用导入设置时同样过滤。
- **书库包带书库名**：`library-export-<书库名>-<时间>.zip`；历史记录解析出 `library` 字段，设置页显示「书库包 · 书库名 · 时间 · 大小」。旧的无名包仍能被识别与下载。
- **新增 PDF 包导出**：`POST /pdfdesk/pdf-export`（`scope: fragments|whole|both`，支持 `async`），打包 `分片/`、`整本/` 的 PDF，manifest `kind: pdf-pack`、`included.pdf: true`、不含 `.pdfdesk`；命名 `pdf-pack-<书库名>-<时间>.zip`，与书库包/迁移包分开；设置 → 数据 新增「导出 PDF 包」区块；历史记录新增「PDF 包」类型。
- 验证：`exports-test` 24 条（含「>16 KB 设置体能受理」「客户端只迁移便携偏好」）、`library-export-test` 32 条（含书库名、PDF 包内容/manifest）全过；`check-keys`、`node --check` 通过。
- 发现但未修：**拆分工具页面异常**（T-20261126-11）——需用户描述具体症状后复现；导入包选择 UI 优化（T-20261126-10）——按用户要求本轮只记录不做。

**T-20261126-11 证据（2026-11-26 15:58，拆分面板太小）**

- 用户描述：拆分弹窗「操作页面太小了，什么都点不到」。
- 根因：拆分面板借用 `KitModal`，并用 `className: 'md-split-modal'` 想放大，但项目里**没有任何 `.md-split-modal` 样式**，宿主 Modal 按默认窄宽度渲染；`.md-split` 是「缩略图网格 + 260px 侧栏」的宽布局，在窄面板里被压扁，缩略图/剪刀/开始按钮都挤到点不到。
- 修复（`client.js`）：拆分面板不再走 `KitModal`，改为专用全屏覆盖层：`md-split-backdrop` + `md-split-panel`（`width: min(1180px, 96vw)`、`height: min(840px, 92vh)`、头部标题+关闭、body 内部滚动）；`.md-split` 高度撑满、窄屏（≤860px）自动改单列并把范围栏放前面；点遮罩关闭、`Esc` 关闭；标题、缩略图、剪刀、范围预览、开始/关闭按钮都留在面板内。
- 验证：`node --check client.js`；`split-ui-test` 通过（面板类名与关键接线）；回归待跑。
- 未覆盖：真机视觉与点击（需手测：弹窗应接近全屏，缩略图能滚动，页间剪刀可点，范围实时更新，开始拆分可用）。

**T-20261126-06a 证据（2026-11-26 15:52，存储占用面板）**

- 用户 15:47 确认：先做 T-06a（只读占用 + 清理可重建缓存 + 清空回收站），T-06b/c/d 留后续；本轮不改保留期、不做位图上限、不做重复文件报告。
- 新增 `src/host/storage.js`：
  - `measureStorage({ dataDir, libraries })` 只读扫描并按区域返回 `{keys, bytes, files, safe}`：`translation`（各库 `.pdfdesk/translation`）、`legacy`（旧全局 `translation/`）、`jobs`（`translate-jobs` + `export-jobs`）、`tmp`、`staging`（`backup/staging-*`）、`preImport`、`packages`（`backup/*.zip`，用 `exports.js` 的 `isExportName` 认）、`trash`（各库 `回收站`）；`safe: 'rebuild' | 'manual'` 区分可重建与需用户确认；符号链接一律跳过，不跟随到库外。
  - `cleanTemporary({ dataDir, busy })`：只删 `tmp/` 的过期项（`stage-*.zip` 2 小时、其余 1 小时，与导入向导的暂存期一致）与 `staging-*`；`busy`（有打包任务在跑）时**完全不碰** `backup/`。打包文件、导入前快照、译文缓存、产物一律不动。
  - `emptyTrash(library)`：只清当前库 `回收站/` 顶层条目；目录缺失返回 0。
- `routes.js`：`GET /storage`（免书库）、`POST /storage/clean`（同源 + 405）、`POST /trash/empty`（同源 + 无书库 409）；`/storage` 只加进免书库白名单。**只增不改**，既有路由与存储结构一个没动。
- `client.js`：设置 → 数据「数据位置」下方新增「存储占用」：各区域 MB（0 不显示）+ 合计 +「刷新」「清理可重建缓存」「清空回收站」（两个删除动作都先 `window.confirm` 才发请求）；统计在切到数据页时按需读取（`tab !== 'data' || storage !== null` 才跳过），**不进 bootstrap**——与 T-03 证据里「缓存占用按 T-06 处理」一致；中英各 20 个文案键。
- 验证（全绿，exit 0）：`node --check client.js / index.js / src/host/*.js`（42 个模块）；新增 `.dsh-scratch/storage-test.mjs` **44 条**（八区统计与合计、测量只读、过期/新鲜临时文件与暂存包、`busy` 时跳过 staging、打包文件/快照/译文缓存不动、回收站清空且不动 `分片/`、`/storage` 免书库 200、`/storage/clean` 免书库 200、POST 405、跨源 403、`/trash/empty` 无书库 409、客户端按需读取与两处确认、中英文案）；回归 **27 个脚本全 exit 0**（`host-test`、`imports-test`、`book-wizard-test`、`exports-test`、`library-export-test`、`translation-cache-test`、`layout-test`、`split-ui/-entries/-import`、`book-import-test`、`backup-*`、`routes-e2e-test`、`check-keys`、`check-deps`、`env-guide-test`、`release-guard-test` 等）；`docs/LAYOUT.md` 与 `CHANGELOG.md` 同步。
- 未覆盖 / 需手测：设置页视觉与长列表换行；真实书库（`Serre表示论`）的占用数字是否与资源管理器一致；清空回收站后书架/书库是否立即刷新；打包进行中点「清理可重建缓存」应只报「没有可清理的临时文件」（Host 已跳过 staging）。
- 未做（留给 T-06b/c/d）：保留期自动清理、`translation` 的「清理 N 天未用」、pdf.js 页面位图上限设置（`client.js` 的 `PAGE_PRELOAD_LIMIT = 5`）、同内容旧文件报告；`封面/` 缩略图未纳入统计。

**2026-11-26 18:40 迁移包流式化 + 笔/橡皮光标（T-20261126-21/22 证据）**

- 用户 18:15「都改吧」：迁移包也流式化 + 笔/橡皮光标按拍板做（笔尖 / 橡皮头）。
- **T-21 光标**（`client.js`）：`.md-canvas-capture[data-tool="pen"]` 改为自定义 SVG 笔形光标，热点 `3 24`（笔尖）；`[data-tool="erase"]` 改为橡皮头光标，热点 `3 21`；两者都保留 `crosshair` / `cell` 作为系统回退，其它工具不变。测试 `pen-cursor-test` **8 条**（含「SVG 已 URL 编码」与「其它工具仍十字」）。
- **T-22 迁移包流式**（`src/host/zip.js` + `backup.js`）：
  - `zip.js` 新增 `writeZipFile()`：顺序写本地头 → 数据（`createReadStream` / Buffer，deflate 走 `createDeflateRaw`）→ 中央目录 + EOCD；CRC 与压缩/原始大小在数据落盘后按 offset 回填（不用 data descriptor，产物与 `writeZip` 同构）；条目数/大小越过 ZIP32 边界抛 `zip64`；失败删半成品。
  - `backup.js`：`packDirectory` 不再预读文件，Node 回退改 `writeZipFile`（**Python 可用时也先不读内存**了）；`inspectBackup`/`readBackup` 改 `listZipEntries` + `readZipEntryBuffer`（单条 >512 MB 抛 `too-large`）；`importBackup` 改为「先全量流式校验（含清单外条目）→ 逐条 `pipeZipEntry` 到 `.import-<uuid>.tmp` → 比 sha256/bytes → rename」，失败删临时文件。包名、manifest 字段、pre-import 快照、merge/overwrite/skip 语义与错误码均未改。
  - 一致性补丁（我复核时加的）：`importBackup` 入口也按 `MAX_BACKUP_ENTRY_BYTES` 拒绝超大条目，避免「inspect 拒绝、import 却接受」。
- 验证（exit 0）：新增 `.dsh-scratch/backup-stream-test.mjs` **37 条**（`writeZipFile` 产物被 `readZip`/`listZipEntries`/Python `zipfile` 三方交叉验证；store/deflate/中文名/嵌套/空文件；清空 PATH 走 Node 回退且无 `.tmp` 残留；`readBackup` 形状与篡改包报错；512 MB `too-large`；`createBackup` 端到端；`importBackup` merge 改名不覆盖、逐文件 sha256、无 `.import-` 残留）；**回归 37 个脚本全过**；`node --check` client / index / 43 个 host 模块全 0。
- 内存实测（40 MB 假会话文件）：`writeZipFile` store/deflate 打包与 `importBackup` 导入的 `arrayBuffers` 增量均为 **0**（采样点强制 GC；不强制时会看到 17–40 MB 的已死读块噪声）。
- 未覆盖：zip64（>4 GB / >65535 条目）只抛错不写入；真实 >512 MB 条目用改目录大小模拟、没有实体文件；本沙箱下 Python 打包分支（`execFile` 管道被禁）未端到端跑，真机仍优先 Python；`inspect` 仍按条目缓冲（126 MB 包 inspect 峰值≈包内总和，单条封顶 512 MB），要彻底流式需改 `readBackup` 返回形状，影响 routes 与既有测试，建议另开单元；强制杀进程时可能残留 `.import-*.tmp`（正常路径会删）。

**2026-11-26 18:05 删旧导入接口 + 流式解包（T-20261126-18/19 证据）**

- 用户 17:29 拍板：旧接口「现在就是大更新了，可以试着删」；流式化「能增强稳定性，建议现在修」。
- **T-18 删除旧接口**：`routes.js` 移除 `POST /pdfdesk/import` 与 `POST /pdfdesk/library-import` 两个薄包装，`src/host/book-import.js` 整文件删除（仅这两个路由引用）。客户端早已全部走 `/imports`，删除对用户无感；测试同步：`imports-test` 改为断言两条旧路由 **404** 且 `/imports` 仍是入口，`split-import-test` 的四个调用迁到 `/imports?kind=pdf`，`routes-e2e-test` 的书包导入改为向 `/imports?kind=book-zip&target=fragment` 发原始字节（`fakeRequest` 补 async iterator），`book-import-test` 重写为直接验证 `importArchive()` 并断言旧路由/旧模块已不存在。
- **T-19 流式解包**：`zip.js` 新增 `listZipEntries()`（只读中央目录 + 每条本地头定位 `dataStart`，拒绝 zip64/加密/分卷/截断）、`pipeZipEntry()`（按数据区间 `createReadStream`，deflate 经 `createInflateRaw`，`pipeline` + 计量 Transform 统计字节/CRC32/sha256，写完校验大小与 CRC）、`readZipEntryHead()`、`readZipEntryBuffer()`；`imports.js` 的 `importArchive()` 与 `book-wizard.js` 的 `inspectBookPack()`/`applyBookPack()` 改为「列目录 → 逐条流式落临时文件 → 校验 → rename」，不再 `readFile` 整包或整份 PDF。`booksFromPdfEntries`/`notesFromEntries` 的纯函数签名保持不变（`book-wizard-test` 仍直接单测它们）。
- 验证（exit 0）：新增 `.dsh-scratch/zip-stream-test.mjs` **45 条**（store/deflate/中文名/嵌套目录、与 `readZip` 交叉验证字节与 sha256、截断/CRC 损坏/非 ZIP/zip64/加密/穿越路径的可读错误码、`readZipEntryBuffer` 超限、30 MB store 与 deflate 各导入一次、向导 inspect 的内存、损坏条目不留临时文件、`bytes` 入参兼容）；回归 **36 个脚本全过**；`node --check` client / index / 43 个 host 模块全 0。
- 内存实测（30 MB 条目）：堆增量 +1~2 MB、buffer 峰值 +23 MB（store）/ +7 MB（deflate）/ +14 MB（向导 inspect）——相对于旧实现「整包 + 全部条目同时在内存」已经是数量级差别；buffer 峰值含 V8 未及时回收的流块，故断言口径取「小于条目大小」。
- 未覆盖：zip64（>4 GB 或 >65535 条目）明确拒绝而非支持；加密 ZIP 只报错；真实 GB 级包未实测（测试用 30 MB，避免拖慢）；`backup.js` 的迁移包读取/打包仍是整包内存（126 MB 级别，未纳入本单元）。

**2026-11-26 17:52 两种思考模式（T-20261126-20 证据）**

- 用户 17:35 提需求（会话/模型性能要分档），17:44 拍板两条口径：**日常模式不带整章，只带当前页/选中内容**；**默认日常**。
- 实现（`client.js`）：
  - 偏好 `pdfdesk:ai-mode`（`'quality'` 才走高质，其余一律日常）；`readAiMode()` / `writeAiMode()`。
  - **两种模式都走整章共享前缀**（用户 18:00 更正：「前缀仍然跑全章，不然效果不好」）；差别只在种子里的回答风格要求。
  - 种子文案：`DAILY_READING_LINE`（「整章已读过；回答像网页聊天：先给结论，3–5 句说清」）+ 当前页号；高质 `WHOLE_CHAPTER_LINE`（明确允许长篇推导与证明）。
  - 设置 → AI 顶部新增「思考模式」两个按钮（日常/高质）与两段说明，写清「只影响之后新建的会话」；中英各 6 个文案键。
  - **风格提示词可编辑**（用户 18:50「提示词给用户改的空间也不赖」）：同样的两句风格要求抽成 `DEFAULT_STYLE` 常量，设置 → AI 增加两个文本框（`pdfdesk:ai-style:daily|quality`），失焦即保存、清空后「恢复默认」；种子改用 `readStylePrompt(mode)`，用户自填优先。中英各 4 个文案键。
- 验证（exit 0）：新增 `.dsh-scratch/ai-mode-test.mjs` **18 条**（默认值与只接受两值、日常跳过共享前缀、种子文案与当前页、设置页按钮与两段说明、中英文案、只影响新会话）；`node --check client.js`、`check-keys`、`check-deps` 全 0。
- 未覆盖 / 需手测：真实会话的 token 对比（日常应只有几百 token，高质仍是 1–4 万）；日常模式下「提取/习题」的提示词是否仍假设整章（种子已声明只看给定内容，但提示词模板未改，可能先抱怨看不到整章）——这是本单元最大风险，请手测一种模式各开一次会话确认语气。

**2026-11-26 17:19 用户拍板（不做/关闭）与封面缓存（T-20261126-17 证据）**

- 用户拍板：**T-20261126-07 取消**（两个 DSH 档已能区分开发版/正式版）；**「只含最近 N 天会话」不做**（迁移包体积只做提示）；**`工具/` 复制收尾不做**（用户认为该功能有严重 bug 且可有可无）；**封面缩略图"可以记一下"，前提是不要重复下载**。
- 核对结论：封面确实**每次都重新下载** —— `/cover` 走 `sendBytes`，响应头是 `cache-control: no-store`、没有 ETag。→ 已修。
- 修改：`http.js` 的 `sendBytes` 接受可选 `cache: { etag, maxAge }`（只改响应头，默认行为仍是 `no-store`）；新增 `sendNotModified()`；`routes.js` 的 `/cover` 改为按文件 `size + mtime` 生成 ETag、命中 `If-None-Match` 回 **304**、否则回 200 带 `etag` 与 `private, max-age=300`。换封面后 ETag 变化，浏览器会重新取一张，不会卡在旧图。
- 验证（exit 0）：新增 `.dsh-scratch/cover-cache-test.mjs` **9 条**（200 + ETag + `max-age`、带 `If-None-Match` 回 304 且不发图片字节、过期 ETag 仍回 200、换图后 ETag 变、无封面仍 404）。
- 未覆盖：真实浏览器对 `<img>` 的 `If-None-Match` 行为（Chromium 会带，但不同 WebView 可能不带）。

**2026-11-26 17:10 幽灵书修复 + 拆分方案记忆（T-20261126-15/16 证据）**

- 用户报告：拆分目标里出现「书库里已经删除的书」；并希望记住一本书的拆分方案（怕误退）。
- **T-20261126-15 幽灵书**，两个独立根因（都已复现）：
  1. **目录缓存 2 秒未失效**（`routes.js` 的 `catalog()` + `CATALOG_TTL_MS = 2000`）：删除成功→客户端立刻拉 `/bootstrap`→命中的是删除前的缓存，于是书架和拆分下拉继续显示已删的书，直到下一次手动刷新。修法：新增 `invalidateCatalog()`，在**所有会改变书列表的写操作**后调用——`/trash-book`、`/split`、`/imports`（pdf/md 与 book-zip）、旧 `/import`、旧 `/library-import`、`/book-import/apply`、`/samples/install`。
  2. **索引是缓存却无人校验**（`index-source.js`）：删除只把文件搬进 `回收站/`，`索引.json` 里的死条目仍在，`loadCatalog` 无条件信任它。修法：新增 `bookStillPresent()` / `dropMissingBooks()`，逐个校验 `整本/<file>.pdf`、根目录 `<file>.pdf`、`分片/<file>.pdf` 或 `分片/<dir>` 是否存在；不存在的条目丢弃，并给出「索引里有 N 本已经不存在的书，已忽略」的提示（覆盖在资源管理器里手动删文件的情况）。
  - 真实库核对（只读）：两个书库 `source=scan`、无死条目；本机没有 `索引.json` 的库同样受益于 (1)。
- **T-20261126-16 拆分方案记忆**（`client.js` 的 `SplitDialog`）：拆点按书存 `pdfdesk:split-cuts:<书id>`（localStorage），打开面板时恢复（只恢复 `< 总页数` 的拆点），面板里显示「已恢复上次的 N 个拆点」与「清除记录」；每次加减拆点立即写入。误关/崩溃重开不再丢方案。
- 验证（exit 0）：新增 `.dsh-scratch/ghost-book-test.mjs` **14 条**（删除后立刻取目录已不含该书、其它书仍在、整本书列表干净、索引死条目被忽略且给提示、拆点持久化与清除的中英文案）；`node --check` client / 44 个 host 模块；`check-keys`、`check-deps` 全过。
- 未覆盖：真实书库里复现删除→立即刷新的时序（测试用临时库，时序等价但窗口更短）；多书库时删除非当前库的书（缓存按 `library.id` 比对，未单测）。

**2026-11-26 16:47 §3 全过 + 16:52 拆分面板最终态 + T-06b/c/d 证据**

- 用户 16:47：T-20261125-05/09/10/12/13 全部「可以」→ 五条置**完成**；本轮到此 v1.5 遗留队列清零（只剩数位板两项待复现）。
- **T-11 最终态**（用户 16:52：「面板太大，每行保留 4 页比较合理；另外虚线是竖着的」）：
  - `.md-split-pages` 由竖向大图列表改为 **每行 4 页** 网格（1100px 三列、820px 两列）；页宽随格子，缩略图仍按 CSS 宽 × DPR 渲染、每页只画一次。
  - 剪刀改**竖向**：贴在每页**右边缘**的竖虚线 + 圆形 ✂（`border-left`，不再 `border-top`）；已切开变红实线，页码变红底白字（`md-split-num-on`），`aria-pressed` 保留。
  - `split-ui-test` 同步断言：每行 4 页、竖虚线、2/3 列降级、DPR、paint-once、单 observer。
- **T-06b 保留期**（`storage.js` + `routes.js` + `client.js`）：`pruneTrash`（回收站按「最近文件 mtime 超过 N 天」）、`pruneTranslationIdle`（各库 `.pdfdesk/translation/<书>/<章>`）、`pruneStaleJobs`（`translate-jobs` / `export-jobs` 里非 running 且过期）；`POST /storage/prune {target, days}`（同源、坏 target 400、无书库清回收站 409、jobs 不需要书库）；设置页保留期下拉 30/90/180 天（`pdfdesk:storage-keep-days`）+ 两个按钮，均二次确认。**没有任何定时删除**。
- **T-06c 位图上限**：删除 `PAGE_PRELOAD_LIMIT` 常量，改为 `readPageCacheLimit()`（默认 5、夹 2–8、键 `pdfdesk:page-cache-limit`）在驱逐点实时读取，设置里改完立即生效；设置 → 阅读 增加 2/3/5/8 下拉与说明。
- **T-06d 重复 PDF**：`scanDuplicates({ library })` 扫 `整本/` 与 `分片/<书>/`，先按大小分组、再对同组流式 SHA-256，返回 `{ scanned, wasted, groups:[{ size, count, wasted, files }] }`；`GET /duplicates` 只读；设置页「重复 PDF」区块显示「N 组、多占 X MB」与分组清单，**不提供删除**。
- 验证（exit 0）：`node --check` client / index / 44 个 host 模块；新增 `.dsh-scratch/retention-test.mjs` **38 条**（回收站保留期、译文缓存闲置、任务状态、三种 target 路由 + 坏 target/跨源/409、保留期下拉与确认、位图上限默认/夹取/读取点/设置项、重复分组与改内容后不再重复、客户端接线）；`storage-test` 46 条、`split-ui-test`、`split-entries-test` 等**回归 31 个脚本全过**。
- 未覆盖 / 需手测：真实大书库重复扫描耗时（按钮等待，最长 180s 超时）；保留期按钮在真库上的实际删除清单；位图上限调到 2 页时连续模式的回滚观感。

**T-20261126-12 证据（2026-11-26 16:35，.lnk 解析目标后导入）**

- 用户 16:20 问「快捷方式不能直接定位其背后的文件吗」，确认选「支持定位目标再导入」。
- 新增 `src/host/shortcut.js`（238 行，纯函数 `resolveShortcutTarget(bytes)`）：校验 HeaderSize `0x4C` / LinkCLSID / HasLinkInfo；**必须先跳过 LinkTargetIDList**（`0x4C + 2 + IDListSize` 才是 LinkInfo —— 实测 `WScript.Shell` 生成的 .lnk 都带 IDList，按字面从 0x4C 读会全部解析失败）；LocalBasePath 的 Unicode 字段优先，缺失时 ANSI 按 UTF-8 → GBK → latin1 解码（中文 Windows 的 `LinkInfoHeaderSize` 常为 `0x1C`，根本没有 Unicode 字段）；网络路径读 `CommonNetworkRelativeLink` 的 NetName；全部偏移做边界检查，异常一律返回 null。
- `src/host/imports.js`：`kind === 'pdf'` 且名字是 `.lnk` 时走新分支 → 解析目标 → 分类（本地/网络）→ stat → 校验扩展名 `.pdf` 与大小 → 复制到 staging → **复用既有导入流程**（magic bytes、去重、`-2` 命名、原子落盘），落盘名用目标文件名，报告项加 `source: 'shortcut'` 与原目标路径；`.lnk` 本身永不入库，暂存副本 finally 删除。`.url/.desktop/desktop.ini/Thumbs.db` 与 `kind=md` 收到 .lnk 的拒绝行为未变。
- 错误码：`shortcut-network`（UNC / `\\?\UNC\`）、`shortcut-missing`（目标不存在或读不到）、`shortcut-type`（不是 `.pdf` 或不是普通文件）、`shortcut-bad`（头/IDList/LinkInfo 损坏、非绝对路径）；超限仍走 `too-large`，内容不是 PDF 仍走 `fake-pdf`。文案统一带「请直接拖原 PDF 到书库」。
- 客户端：封面「+」文件框 accept 加 `.lnk`（按 `kind=pdf` 上传）；书库「导入文件」提示补一句「快捷方式会按它指向的 PDF 导入，快捷方式本身不会入库」。
- 验证（exit 0）：`node --check` 全部源文件（44 个 host 模块）；新增 `.dsh-scratch/lnk-test.mjs` **32 条**（真 COM 生成的 .lnk，中文目标；落盘名=目标文件名、库内递归无 `.lnk`、同目标 duplicate、目标丢失→`shortcut-missing`、`.txt`→`shortcut-type`、文件夹→`shortcut-type`、超限不复制且清临时、截断/0 字节/无 LinkInfo/大写 `.LNK`→`shortcut-bad`、`kind=md` 仍是可读拒绝，**0 SKIP**）；`imports-test` 38 条（旧「.lnk 一律拒绝」断言按新行为改成 `shortcut-bad`，其余未动）；回归 28 个脚本全过。
- 未覆盖：真 SMB 共享（只做了合成字节；实测**不可达** UNC 目标的 .lnk 根本不写 LinkInfo，会落到 `shortcut-bad` 而不是 `shortcut-network`）、OneDrive 未水合文件（映射成 `shortcut-missing`）、junction/symlink 目标（`stat` 跟随链接）、盘符漂移（只校验存在 + 扩展名 + 大小，不校验 VolumeID）、多级快捷方式（按「不是 PDF」拒绝）。

**2026-11-26 16:15 手测反馈处理（T-11 返工 / T-09 重做 / T-13 / T-14 证据）**

- 用户手测结论：T-03、T-04、T-05 通过；T-06a「可以看见」；T-01、T-02、T-08 通过但有追加项；T-09「可以，但页面真的太丑了」；T-11「缩略图加载太慢、很模糊看不清，切开的箭头太不显眼」。
- **T-11 返工**（`client.js`）：
  - 根因①「模糊」：`paintSplitThumb` 固定按 132px 出图，`.md-split-page` 也是 132px，HiDPI 下再被放大到 264 物理像素；而且 132px 的整页 PDF 本来就读不清。→ 改为按 **CSS 宽度 × `devicePixelRatio`（上限 2）** 出图，页宽 `min(620px, 100%)`。
  - 根因②「慢」：`register(number)` 每次渲染返回新闭包 → React 每次都 detach/attach 全部 canvas，每次 attach 又新建一个 `IntersectionObserver` 并重画；点一次剪刀就等于整列缩略图重绘。→ 改为 **按页码缓存 ref 回调 + 单个 observer + `dataset.painted` 只画一次**，`rootMargin` 600px。
  - 根因③「剪刀不显眼」：旧样式宽 12px、`opacity .4`、贴在右边缘。→ 改成 WPS 同款：页间**整行虚线** + 居中圆形 ✂ 按钮，悬停变蓝、已切开变红实线并显示「已切开」，带 `aria-pressed`。
  - 测试：`split-ui-test` 的旧断言「存在 `.md-split-grid`」换成新设计断言（竖向列表、虚线、✂、DPR、paint-once、单 observer、aria），改版依据写进脚本注释。
- **T-09 界面重做**（`client.js`）：旧版借用宿主窄弹窗，两个长按钮被挤到截断（用户截图里「选择 PDF」「选择笔记包（可…」都被切）。→ 专用大面板 `min(860px, 94vw)`：① PDF 包 ② 笔记包 ③ 要导入的书 三步卡片，每步有虚线拖放区（拖 ZIP 即可）+ 已选文件名与大小 +「重新选择」；书列表独立滚动；底部固定操作栏。新增文案键中英各 6 个。
- **T-13**：`POST /exports/delete`（同源、只认插件命名的包、只删 `backup/` 内文件）+ 打包记录行 🗑（二次确认后刷新）；`POST /library/reveal` + `exports.js` 的 `revealDirectory()`（explorer 打开目录）+ 书库卡片「进入书库」「📂 打开书库目录」。
- **T-14**：`measureStorage` 增 `sessions`（`dirname(dataDir)/sessions`，与 `collectBackup` 同一推导）、`fonts`、`projcache` 三区；设置 → 数据 增加一句体积提示（会话约 X MB / 字体约 Y MB），保留默认含会话。
- 验证（exit 0）：`node --check client.js / src/host/{routes,exports,storage}.js`；`storage-test` **46 条**、`exports-test` **33 条**、`split-ui-test`、`split-entries-test`、`book-wizard-test`、`host-test`、`routes-e2e-test`、`layout-test`、`library-export-test`、`imports-test`、`check-keys`、`check-deps`、`env-guide-test`、`release-guard-test` 全过。
- 未覆盖 / 需手测：缩略图真机清晰度与滚动流畅度、虚线剪刀的命中区、向导拖放、书库卡片两个按钮、删除包后的记录刷新。

**T-20261125-10 证据（2026-11-26 11:50，三处拆分入口 + 书库封面「+」导入）**

- 用户 11:50 拍板范围：**整套**（三个拆分入口 + 封面「+」导入 + 导入后问「要顺便拆分吗」）；交互按主流（库末尾「+」磁贴），新增 17 对中英文案。
- 入口：① 书库页工具区新增「按页拆分整本 PDF」卡片：整本书下拉 + 「打开拆分面板」+「导入 PDF 并拆分」；② 书本页原有的「拆分为章节」不变；③ 设置 → 数据 新增同名区块（`SplitStart` 共用同一选书块，点开始先关设置再开面板，避免两层模态叠着）；④ 书库封面网格末尾新增「+」磁贴（仅默认书架；空书架给一个导入按钮）。
- 导入链路：`POST /pdfdesk/import` 把 PDF 写进 `整本/` 并返回落盘路径（重名自动 `-2`）；客户端用返回文件的 stem 在 catalog 里找 `whole === true` 且 `chapters[0].file === stem` 的整本书，找到才弹「《X》已导入 整本/。现在按页拆分成章吗？」（应用内 `KitModal`，`以后再说` / `现在拆分`）；找不到就不问、只报导入成功，不猜。
- 关键坑：整本书的 `file` 在 **`c00` 章节对象**上，`book.file` 不存在——第一版按 `book.file` 匹配永远匹配不到，被下面的真实路由测试抓出并改掉。
- 文案：旧「拆分工具」卡片原借用读版文案（`splitHint` 重复键被后者覆盖，显示成「在这个整本 PDF 上按页切开」）→ 改用 `splitToolStart` / `splitToolCardHint`，并删掉 zh 里被覆盖的重复键；新增键中英各一份（`check-keys` 无缺）。
- 验证（全绿，exit 0）：`node --check client.js / index.js / src/host/*.js`；新增 `.dsh-scratch/split-entries-test.mjs`（24 条：纯函数 9 条 + 接线 15 条）与 `.dsh-scratch/split-import-test.mjs`（12 条真实路由 + 临时书库：导入落到 `整本/`、catalog 出现整本 `c00`、重名 `-2` 对上、非 pdf 400、分片书不算拆分对象）；`check-keys`、`check-deps`、`host-test`、`translate-ai-route-test`、`overlay-text-layer-test`、`t05-toolbar-test`、`copy-removed-test`、`fit-cap-test`、`translate-prefs-test`、`split-ui-test`、`env-guide-test`、`dual-overlay-test`、`split-pdf-test.py`。
- 未覆盖：视觉（新卡片排版、「+」磁贴尺寸、设置里区块）没有无头浏览器断言，需用户手测；导入大文件（>64 MB 会被 Host 拒）未实测。
- 未提交（等手测通过后一次性提交）。

**T-20261126-01 / -02 证据（2026-11-26 13:30，统一导入管线 + 三入口改上传）**

- 用户本轮确认范围：T-01 + T-02 一起做（2026-11-26 13:14 在对话里选定），其余 T-03…07 不动。
- 新增 `src/host/imports.js`：`sanitizeName`（去目录、非法字符→`_`、隐藏/`desktop.ini`/`Thumbs.db`/`.lnk`/`.url`/`.desktop`/保留名拒绝、160 字截断）→ `checkMagic`（PDF `%PDF-`、ZIP `PK\x03\x04`、md/txt 必须 UTF-8 且无 NUL）→ 大小常量（单文件 64 MB / 包内单文件 2 GB / 包总量 4 GB）→ `receiveUpload` 流式写 `dataDir/tmp` → `importSingle`/`importArchive` 去重（size + sha256，同内容 `duplicate` 不写盘）→ 统一 `-2, -3…` 命名 → 原子 `rename` 落盘（跨卷回退 copy + 目标目录内 rename）→ 统一报告 `{ targetDir, imported, duplicates, renamed, skipped, rejected }`。
- 新路由 `POST /pdfdesk/imports`（原始字节；`kind=pdf|md|book-zip|migration`；`target=whole|fragment`、`subdir`、`strategy=merge|overwrite|skip`）：pdf/md 进 `整本/`；book-zip 进 `分片/` 或 `整本/`；migration 先校验 ZIP 头 + manifest + 校验和，把临时路径与 manifest 返回给设置页，再由 `/backup` 完成导入并在成功后删除临时包。
- 兼容：`POST /pdfdesk/import` 改为薄包装（旧响应 `path/pdf/bytes` 保留，重复时 `duplicate:true`）；`/pdfdesk/library-import` 仍走 `book-import.js`，该模块改为委托 `importArchive` 并保留旧报告形状（一版后删）；`/backup` 的 JSON `inspect/import` 不变（路径型仍可用）。
- 客户端（`client.js`）：书库「导入文件」（多文件，md/txt 自动走 `kind=md`）、封面「+」与拆分卡的「导入 PDF 并拆分」、设置 → 数据「导入书籍包」、设置 → 数据「导入迁移包」全部改浏览器上传，不再有任何手输路径；报告统一为「新增 / 重复跳过 / 改名 / 拒绝（原因）」。迁移包选完后按本机同 id 已登记书库自动预填 `dataRoots`（不同 id 不猜，仍需手填），仍可手改。
- 验证（全绿，exit 0）：`node --check client.js / index.js / src/host/*.js`；新增 `.dsh-scratch/imports-test.mjs` **37 条**（有效 PDF、同内容去重、同名 `-2`、假 PDF、0 字节、`.lnk`、改名快捷方式、隐藏/系统/保留名、非法字符、大写扩展名、65 MB 超限、md 无引擎 503、非 UTF-8、书籍包 2 本 + 非 PDF/假 PDF 拒绝、整包重复全 duplicate、ZIP 穿越 400 且未越界、merge/skip/overwrite、迁移包无 manifest 400、真迁移包上传 → 临时路径 + manifest → `/backup` 检查/导入 → 临时包删除、旧 `/import` 兼容）；`book-import-test`（改为 `-2` + 去重）、`split-import-test`（改为不同内容测 `-2` + 同内容 duplicate）、`routes-e2e-test`（书包夹具改真 `%PDF-` 头）同步更新；回归 `check-keys`、`check-deps`、`host-test`、`translate-ai-route-test`、`overlay-text-layer-test`、`t05-toolbar-test`、`copy-removed-test`、`fit-cap-test`、`translate-prefs-test`、`split-ui-test`、`split-entries-test`、`env-guide-test`、`release-guard-test`、`zip-test`、`backup-test`、`backup-create-test`、`backup-import-test` 全过。
- 未覆盖 / 需手测：设置页与书库导入的视觉效果、真实 ZIP 上传（几 MB 到 GB 级）、迁移包从「选择」到「开始导入」的整条链路（含自动预填书库根）、md 上传在装有 Python/TeX 的机器上渲染、大包内存占用（`importArchive` 仍把 Zip 读进内存，沿用旧行为）。
- 未提交（等手测通过后一次性提交）。

## 单元详情（2026-11-24）
### T-20261124-01 · U1 无翻译件/翻译中时，两个“叠加”入口禁用

- 状态：完成（v1.4.1 已发布；Round 2 测试通过：验收 1–4 + W3/W2；review Round 2 的 3 Warning 仅记录，发布前回应）
- Round 2 Warning 处置（boss 2026-11-24）：R1–R3 **仅记录、发布前回应**，本轮不修复、不阻塞 tester；R6 与 Suggestion 3 接受为已知残余；详见 `docs/reviews/T-20261124-01.md` Round 2。tester Round 2 另记录一个观察项：reload 后约 7 s 的首击未触发、二次成功（未归因，发布前与上述 Warning 一并回应）。
- 承接角色：programmer
- 用户可感知的结果：
  1. 未检测到本章翻译件时，①主阅读器右侧竖排工具条里的“叠加”按钮、②右侧预览顶部工具条里的“叠加”按钮均为灰色禁用，点击无动作；
  2. 翻译完成、翻译件可用后，两个入口都恢复可用，且状态始终一致；
  3. 翻译任务进行中（含已有旧翻译件、正在重译）两个入口均禁用；
  4. “翻译”入口始终保持正常，不受影响。
- 不做什么：
  - 不改主阅读器**顶部横向**工具栏的“叠加”按钮现状（用户已确认不在本次范围）；
  - 不改“翻译”按钮、翻译流程或文案；
  - 不为两个入口各造一套“是否有翻译件/是否翻译中”的状态；
  - 不顺手处理 U2–U5 或其它右栏问题；
  - 不把右栏竖排工具条、右栏右键菜单里的同名“叠加”项擅自纳入；若复现发现同样会误点，只记录并交 boss/用户裁决。
- 影响范围：
  - `client.js`：`ReaderView` 的竖排工具条 `railTool('mask', ...)`（约 12738 行）与 `hasTranslation` / `translating`；
  - `client.js`：`SidePdfView` 顶部 `.md-side-bar` 的 `mask` 按钮（约 15802–15809 行）；右栏目前没有“本章是否有翻译件/是否翻译中”的状态，需要接同一来源；
  - 单一来源：复用或抽取“本章翻译件是否存在 + 是否翻译中”的共享查询/模块级状态，禁止两个组件各存一份；若需要新增共享状态、改 `VIEW_PUBLISHED` 等契约，先出计划等用户确认；
  - 可能涉及现有 `GET translated-info` 与 `docRev` 刷新；不改 Host 存储、路由或 sidecar 结构。
- 验收来源：用户 2026-11-24 指令 U1 现状/期望/验收 1–4；用户已确认：两个入口 = 主阅读器右侧竖排工具条 + 右侧预览顶部工具条；翻译进行中 = 禁用。参考 `docs/TRANSLATION.md` §2.4/§4.4（叠加依赖翻译件）与 `docs/SIDE-PREVIEW.md` §6.1.4（右栏叠加框按需加载译文）。
- **用户 2026-11-24 补充裁决（W3，追加验收来源）**：
  - 阅读器未挂载时，右栏 tab 仍是独立 PDF 预览，应能按需加载译文；**reader 是否挂载不得改变右栏“叠加”的可用性**。
  - 本章有可用翻译件 → 右栏“叠加”可用且点击能加载译文；无翻译件 → 禁用；翻译中 → 禁用；查询中/状态未知 → 先禁用或显示加载，**不得把“未知”当永久禁用**。
  - 修法：把翻译事实提升为按 `bookId:code` 键控的共享查询/缓存；reader 在时更新，reader 不在时右栏也能取到；不得让右栏另存一份。
  - W3 属 U1 边界缺陷（不是已知限制）；tester 验收须加入“重启后只恢复右栏 tab、reader 未挂载”场景；复现为禁用则 U1 不通过 → `退回执行`。
  - 返修约定：W1/W2/W3 合并为一次 U1 返修，走 Round 2 审查与重测，不拆多个窗口。
- 验证方式：
  - 手动验收 1–3：未翻译章节（两入口灰、点击无动作）、翻译完成（两入口恢复且一致）、翻译中（两入口灰）；“翻译”按钮始终可用；
  - 覆盖单页/连续、右栏顶部工具条显示/隐藏（`⋯` 手柄）两种状态，确认没有出现第三处同名入口不一致；
  - `node --check client.js`；若改动 `src/client/` 或 vendor UI，跑 `npm run build:host-ui`；按 `AGENTS.md` §4 跑受影响 smoke（至少 `side-smoke.mjs`，涉及翻译/叠加时跑 `dual-overlay-test.mjs`）；客户端改动需重启 DSH 验证，不承诺 HMR。
- 依赖/风险：
  - 先复现并定位根因；没有稳定复现不改代码；
  - 用户预计可能涉及两个组件；若根因跨组件、改动 ≥3 文件或触碰受保护契约，**先出计划并等用户确认**，不得直接改；
  - 翻译中状态目前只在主阅读器本地（`translating`），右栏要禁用需接同一信号；不得用轮询、延时或遮罩掩盖；
  - 右栏顶部工具条可隐藏（`⋯` 手柄），隐藏态下入口不可见，不要求额外入口。
- 报告：`docs/reviews/T-20261124-01.md`（Round 1/2）· `docs/tests/T-20261124-01.md`（Round 1/2）
- 发布规模：patch（发布时按实际影响复核）

### T-20261124-02 · U2 右侧预览疑问框不可用

- 状态：已关闭（2026-11-24 用户报告现象自行恢复正常，取消修复计划；未改代码、未定位根因；若在 HEAD `460ebbb` 或其后复现，重开单元并附最小复现）
- 2026-11-24 复现结论（programmer）：HEAD 未复现；静态证据显示右栏疑问工具/疑问层/创建保存撤销路径均存在（工具 `client.js:16164`、层 `:15634–15644`、创建 `:8007–8035`、提交 `:15552–15578`、撤销 `:15583–15610`）；组件级 harness（真实 `client.js` + React/ReactDOM + jsdom + 假 pdf.js/Host）通过。证据：`.dsh-scratch/u2-repro-evidence.md`（仓库外）。真机 Edge 在本会话被沙箱阻止，真实集成未覆盖。
- 承接角色：programmer
- 用户可感知的结果：右栏疑问框与主阅读器一致——能选中工具、能落框、能保存、刷新/切页后还在、能撤销/删除；若复现证明右栏设计为只读，本单元转“记录现状”交 boss/用户裁决。
- 不做什么：
  - 先复现再改代码；复现不稳定只做根因定位，不提交猜测性修复；
  - 不扩大为右栏其它工具修复；不改 U1 已验收的两处“叠加”门控；
  - 不与 U3 合并（独立单元）。
- 影响范围（待复现后细化）：`client.js` 右栏 `SidePdfView` 的疑问工具/疑问层；可能涉及 `src/host/questions.js` 与共享批注存储；若需改受保护契约（questions 路由/存储键/共享事件），先出计划等用户确认。
- 验收来源：用户 2026-11-24 报告 U2（右侧预览疑问框不可用），报为 bug 即视为预期应可用；参考主阅读器同章行为与 `docs/SIDE-PREVIEW.md` 的右侧预览能力约定。若复现证明右栏设计为只读，停止并交 boss/用户，不自行改需求。
- 复现清单（programmer 先自查，结果写进诊断）：工具能否选中；能否在页上拖出/点出疑问框；是否保存；刷新/切页后是否还在；单页/连续是否都异常；主阅读器同章是否正常；右栏是否只读。
- 验证方式：`node --check client.js`；按 `AGENTS.md` §4 跑受影响 smoke；客户端改动需重启 DSH 验证；真机复现证据放 `.dsh-scratch/`。
- 依赖/风险：先复现再修；≥3 文件或触碰受保护契约先出计划等确认；不得用“看起来应该支持”代替证据。
- 报告：`docs/reviews/T-20261124-02.md`（Round 1）· `docs/tests/T-20261124-02.md`（Round 1）
- 发布规模：无（已关闭，无代码改动）

### T-20261124-03 · U3 右侧预览连续模式手形工具无法移动页面

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 2：依据用户桌面 DSH 实测通过——“连续模式手形拖动可滚动、松手不回弹；单页手形平移正常；换其它工具后不误滚”；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-03.md`）
- 2026-11-24 boss 裁决：不重派同一无浏览器环境；U4/U5 修完后由用户在桌面 DSH 一次性实测 U3/U4/U5，tester 据用户实测证据与自动化证据落盘，报告注明“用户实测、tester 无法独立复验”。
- 承接角色：programmer
- 用户可感知的结果：连续模式下，右栏手形工具拖动应能平移/滚动页面；不触发选择、标注或页面跳转；单页模式保持正常。
- 不做什么：
  - 不与 U2 合并；若后续确认与 U2 是同一处事件接线问题，由 programmer 提出合并，由 boss/用户裁决；
  - 不写代码直到复现稳定；不靠特判、延时或遮罩掩盖；不改 U1 已验收的门控。
- 影响范围（待复现后细化）：`client.js` 右栏 `SidePdfView` 的 `tool === 'hand'`、`scrollGrab`、`onPan`/`setSidePan`、连续视图事件处理；可能涉及 `PdfViewer`/`ContinuousView` 的手形接线。
- 验收来源：用户 2026-11-24 报告 U3（右侧预览连续模式手形工具无法平移），报为 bug 即视为预期应可用；参考主阅读器连续模式的手形行为与 `docs/SIDE-PREVIEW.md` 的右侧预览能力约定。
- 复现清单（programmer 先自查，结果写进诊断）：手形工具是否正常选中；拖动时完全不动/抖动/回弹/只动一点；单页是否正常；是否仅连续模式异常；缩放/适应栏宽是否影响。
- 验证方式：`node --check client.js`；按 `AGENTS.md` §4 跑受影响 smoke；客户端改动需重启 DSH 验证；真机复现证据放 `.dsh-scratch/`。
- 依赖/风险：先复现再修；若根因跨视图/触碰受保护契约，先出计划等确认；不改 `side-smoke`。
- 报告：`docs/reviews/T-20261124-03.md`（Round 1）· `docs/tests/T-20261124-03.md`（Round 1 阻塞 / Round 2 用户实测通过）
- 发布规模：patch

### T-20261124-04 · U4 右侧预览右键菜单点击外部不关闭

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“右键菜单点外关闭、点菜单项执行并关闭、别处右键切换不叠加”；review Round 1 无 Critical、3 条 Suggestion 仅记录；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-04.md`）
- 2026-11-24 boss 裁决：3 条 Suggestion 仅记录、不修（收窄阅读态 / click 与 dblclick / `context-menu-trigger` 对等性）；真机项随 U3/U4/U5 一次性桌面验收。
- 承接角色：programmer
- 用户可感知的结果：
  - 右栏 PDF 上弹出右键菜单后，左键点击菜单外任何区域，菜单关闭；
  - 点菜单内正常项后关闭；
  - 在别处重新右键时，旧菜单关闭或切换，不叠加；
  - 不误触底层按钮、页面或标注；不出现多个菜单同时存在；Esc 若已有行为需保持。
- 不做什么：不改菜单项内容/动作；不改右键菜单以外的交互；不并入 U1；不把“菜单不关”用全局遮罩层临时掩盖（先定位根因）。
- 影响范围（待复现后细化）：`client.js` 右栏 `SidePdfView` 的 `openSideMenu`、`SIDE_MENU_KIND`、`registerSidePreview`；若走 DSH `contextMenus` 服务，需确认外部点击关闭是宿主行为还是插件注册行为；插件降级路径 `FallbackMenu` 也需核对。根因可能在宿主侧时，先报告，不改 DSH 宿主。
- 验收来源：用户 2026-11-24 指令 U4 现状/预期/验收；参考 `docs/SIDE-PREVIEW.md` §6.4（右键菜单契约）。
- 验证方式：手动覆盖页面右键/工具条 `⋯` 两种打开点、菜单内/外点击、别处右键、Esc；确认不误触底层；按 `AGENTS.md` §4 跑 `node --check` 与受影响 smoke；客户端改动需重启 DSH 验证。
- 依赖/风险：独立单元；排在 U1 之后由用户/boss 派发；若根因在 DSH 共享菜单，需另定方案（不能改宿主）。
- 报告：`docs/reviews/T-20261124-04.md`（Round 1）· `docs/tests/T-20261124-04.md`（Round 1）
- 发布规模：patch

### T-20261124-05 · U5 重命名疑问的输入框透明

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“重命名输入框有不透明背景，浅/深色页面可读，Enter/Esc 正常”；review Round 1 无 Critical、2 条 Suggestion 仅记录；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-05.md`）
- 2026-11-24 boss 裁决：2 条 Suggestion 仅记录、不修；U5 真机项并入 U3/U4/U5 一次性桌面验收。
- 承接角色：programmer
- 用户可感知的结果：
  - 重命名疑问时，输入框有正常的不透明背景，与现有输入框/对话框样式一致；
  - 在白色、深色或其他页面内容上背景都清晰可读；
  - 输入、确认、取消、Esc 行为正常；不改变重命名业务逻辑；不影响背后的标注和页面。
- 不做什么：不改重命名业务逻辑/快捷键；不顺手改其它弹窗/输入框；不新增工具条按钮；不并入 U1。
- 影响范围（待复现后细化）：`client.js` 疑问重命名输入框（`.md-question-input` 附近，约 7901/13821 行）；背景可能来自 `KitInput`/主题 token；若需改 `locale` 或 vendor 样式，先确认是否受保护。
- 验收来源：用户 2026-11-24 指令 U5 现状/预期/验收。
- 验证方式：手动在浅色/深色页面背景上触发重命名，检查背景不透明度、文字可读性、确认/取消/Esc；按 `AGENTS.md` §4 跑 `node --check`；客户端改动需重启 DSH 验证。
- 依赖/风险：独立单元；后续派发；样式修复不得改变重命名数据流。
- 报告：`docs/reviews/T-20261124-05.md`（Round 1）· `docs/tests/T-20261124-05.md`（Round 1）
- 发布规模：patch

### T-20261124-06 · 把 U1 最终设计写入 SIDE-PREVIEW 契约文档

- 状态：已关闭（2026-12-13：右栏 tab 已退役 `c0c27f5` / T-20261213-13；待补的契约随 `docs/SIDE-PREVIEW.md` 整篇标为历史，不再单独补写；设计定稿仍见 DEC-0009）
- 承接角色：programmer（只改文档）
- 用户可感知的结果：无用户可见变化；维护者读到的契约与实现一致。
- 不做什么：不改代码、不改字段语义或行为；不与 U1 代码改动混在同一提交；不改 README/features。
- 影响范围：`docs/SIDE-PREVIEW.md` §5.1/§5.2（确认为原 `VIEW_PUBLISHED` 字段集、无需扩展）、§6.1.4（右栏按需加载译文）；记录 chapterKey 翻译事实缓存与右栏自查询；对照 `client.js:3241–3474`、`:3154–3157`、`:15875–15886`。
- 验收来源：DEC-0009（已接受）；`docs/reviews/T-20261124-01.md` Round 2 Suggestion 1；用户 2026-11-24 W3 裁决。
- 验证方式：逐字段对照实现与文档；文档-only 改动检查链接、文件名与引用路径（`AGENTS.md` §4）。
- 依赖/风险：设计已定稿，不再阻塞；若发现文档与实现不符，停止并交 boss/用户。
- 报告：`docs/reviews/T-20261124-06.md`（Round 1）· `docs/tests/T-20261124-06.md`（Round 1）
- 发布规模：patch（文档，随下次发布）

### T-20261124-07 · 右栏其余同名“叠加/框选”入口与 U1 门控一致

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“无译文章节右栏竖排/右键菜单‘叠加/框选’灰色、点不动；有译文可用；翻译中灰”；review Round 1 无 Critical、0 Warning、3 条 Suggestion 仅记录；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-07.md`）
- 2026-11-24 boss 裁决：3 条 Suggestion 仅记录、不修；T-07 真机项并入 T-07/T-08/T-09/T-10 批量桌面实测。
- 承接角色：programmer
- 用户可感知的结果：右栏竖排工具条与右键菜单里的同名“叠加/框选”项，在“无翻译件 / 翻译中 / 有翻译件 / reader 未挂载”四态下与 U1 两处入口语义一致；无译文时禁用。
- 不做什么：不并入 U1；不改 U1 已验收的两处入口；不顺手改菜单其它项或其它工具；不与 T-08 合并。
- 影响范围：`client.js` 右栏竖排工具条（约 15894 行）与右键菜单（约 15465 行）中的同名“叠加/框选”项；复用 DEC-0009 的 chapterKey 共享事实，不另造状态。
- 验收来源：用户 2026-11-24 报告（右栏右部工具栏无译文时框选按钮未禁用）；`docs/reviews/T-20261124-01.md` Suggestion 1；DEC-0009。
- 验证方式：先复现四态下两入口行为，再定最小修法；按 `AGENTS.md` §4 验证；真机由用户桌面一次性实测（沙箱无浏览器）。
- 依赖/风险：复用 W3 共享门控；若无法直接复用或需改契约，先停下交 boss。
- 报告：`docs/reviews/T-20261124-07.md`（Round 1）· `docs/tests/T-20261124-07.md`（Round 1）
- 发布规模：patch

### T-20261124-08 · 右栏文本框拖动创建失效（点击式生成）

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“右栏文本工具拖动建框为拖拽大小、有虚线草稿；空白单击仍默认尺寸”；review Round 3 无 Critical、0 Warning、1 条 Suggestion 仅记录；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-08.md`）
- 2026-11-24 boss 裁决：1 条 Suggestion 仅记录、不修；T-08 真机项并入 T-07/T-08/T-09/T-10 批量桌面实测。
- 承接角色：programmer
- 用户可感知的结果：右栏预览 PDF 上按住拖动创建文本框时，应按拖拽语义生成，而不是松手时在点击处生成默认尺寸文本框；与主阅读器同章行为一致。
- 不做什么：不改主阅读器已正常的文本框创建；不改其它工具；不改 U1/U3/U4/U5 的改动；不与 T-07 合并。
- 影响范围（待复现后细化）：`client.js` 右栏 `SidePdfView` 的文本工具指针处理（创建/提交路径）与主阅读器对应实现；可能涉及共享 `createPlane`/坐标换算。
- 验收来源：用户 2026-11-24 报告（右栏文本框拖动生成失效，与 PDF 页功能不一致）。
- 复现清单：主阅读器同章拖动是否正常；右栏拖动时是否有虚线/草稿；松手后文本框位置/尺寸是否为点击式默认值；单页/连续是否都异常。
- 验证方式：node --check；受影响的 `.dsh-scratch/*test*.mjs`；真机由用户桌面一次性实测（沙箱无浏览器）。
- 依赖/风险：先复现再修；若需改共享契约/≥3 文件先出计划。
- 报告：`docs/reviews/T-20261124-08.md`（Round 1–3）· `docs/tests/T-20261124-08.md`（Round 1）
- 发布规模：patch

### T-20261124-09 · 主阅读器竖排“叠加/框选译文”按钮点击无反应、完全拖不出框

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“主阅读器（原文 PDF、有译文）竖排‘叠加’点击后选中并出现叠加层，能拖出框保存”；review Round 1 无 Critical、2 Warning、1 Suggestion 仅记录/发布前回应；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-09.md`）
- 2026-11-24 boss 裁决：Warning 1–2 仅记录、发布前回应；Warning 2（译文 PDF 上竖排 mask 仍启用但无叠加层）需用户确认产品预期，若实际是在译文 PDF 上点击则另开单元；T-09 真机项汇入 T-07/T-08/T-09/T-10 批量实测。
- 承接角色：programmer
- 用户可感知的结果：本章有可用翻译件时，主阅读器右侧竖排“叠加/框选译文”按钮应可选中，并在页面上拖出框选译文框；不得出现“看起来可用但点击无反应/完全拖不出框”。无译文时按 U1 语义保持禁用并可见禁用态。
- 不做什么：不改 U1 已验收的“无译文禁用”语义；不改右栏；不改其它工具；不与 T-10 合并（若根因确为同一处，由 programmer 提出、boss/用户裁决）。
- 影响范围（待复现细化）：`client.js` `ReaderView` 竖排 `mask` 工具激活、mask 拖拽创建路径与 `translationFacts` 门控。
- 验收来源：用户 2026-11-24 报告（主阅读器叠加按钮点了没反应、完全拖不出框）。
- 复现清单：按钮在有无译文时的 disabled/选中态；点击后工具是否激活；页面上拖动是否有草稿/框；右栏同工具是否正常；判断是 U1 门控误伤（有译文仍禁用）还是工具本身断线。
- 验证方式：`node --check`；跑受影响的 `.dsh-scratch/*test*.mjs`；真机由用户桌面一次性实测（沙箱无浏览器）。
- 依赖/风险：先复现再修；若需改共享契约/≥3 文件先出计划。
- 报告：`docs/reviews/T-20261124-09.md`（Round 1）· `docs/tests/T-20261124-09.md`（Round 1）
- 发布规模：patch

### T-20261124-10 · 框选译文的框无法删除（右栏预览可复现）

- 状态：完成（v1.4.1 已发布；2026-11-24 tester Round 1：依据用户桌面 DSH 实测通过——“右栏选中‘叠加/框选译文’后右键已有框立即消失、不弹页面菜单、Ctrl+Z 可撤回；拖动/改大小/空白新建正常”；review Round 1 无 Critical、0 Warning、3 条 Suggestion 仅记录；tester 本环境无浏览器（沙箱 Mojo 0x5），未独立复验；详见 `docs/tests/T-20261124-10.md`）
- 2026-11-24 boss 裁决：3 条 Suggestion 仅记录、不修（含“未选 mask 工具时右键只弹页面菜单”的已知残余——与疑问“先选工具再右键删除”惯例一致；若要“无工具删除”另行开单元）；T-10 真机项并入批量实测。
- 承接角色：programmer
- 用户可感知的结果：对已存在的框选译文框，应能按既定交互删除（右键菜单含删除项/Delete 键等），删除后立即消失并持久化；不得出现“右键只弹菜单、无删除或删除无效”。
- 不做什么：不改 U1 门控；不改其它标注类型的删除；不与 T-09/T-08 合并；不把删除失败用遮罩掩盖。
- 影响范围（待复现细化）：`client.js` mask 框命中/右键菜单/删除路径、`SidePdfView` 的 mask 层事件与共享存储写路径。
- 验收来源：用户 2026-11-24 报告（框选译文的框均不可删除，右键会跳出菜单）。
- 复现清单：框在右栏/主阅读器是否存在；右键菜单是否含删除项；点删除后 DOM 与存储是否变化；Delete 键；刷新后是否复活；是否受 U4 菜单关闭修复影响。
- 验证方式：`node --check`；跑受影响的 `.dsh-scratch/*test*.mjs`；真机由用户桌面一次性实测。
- 依赖/风险：先复现再修；优先在右栏复现（主阅读器受 T-09 影响暂不可测）。
- 报告：`docs/reviews/T-20261124-10.md`（Round 1）· `docs/tests/T-20261124-10.md`（Round 1）
- 发布规模：patch

## 2026-11-27 拆分路由修复（用户报告）

- 用户报告：拆分工具里“明明有书”，点「开始拆分」仍提示「没有这本书」；F12 里 `POST /pdfdesk/split` 返回 404。活动书库与插件配置的库（profile 未配置时是默认的 `~/数学书库`）不是同一个，后者没有 `分片/`、`整本/`。
- 根因①（404 的直接原因）：`src/host/routes.js` 的 `/split` 用 `loadCatalog(config)` 查书，`config` 是启动时的默认库；书架/拆分下拉来自 `catalog()`（活动书库）。两者不是同一个库时，任何书都查不到，所以“有书也提示没有这本书”。修法：改用 `catalog(true)`（活动书库、强制重扫）。
- 根因②（修掉 ① 后的下一个失败）：`runTool('split_pdf.py', …)` 用相对脚本名；Host 进程 cwd 是工作区根，Python 报 `can't open file '…\split_pdf.py'`（`runTool` 会把这类失败吞成「没有可用的 Python」）。修法：`runTool(join(config.toolsDir, 'split_pdf.py'), …)`，与导出/叠加等其它工具调用一致。
- 改动：仅 `src/host/routes.js`（2 处 + 3 行注释）；未动 `/pdfdesk/*` 路由形状、配置结构、数据 schema、locale。
- 验证（exit 0）：新增 `.dsh-scratch/split-active-library-test.mjs`（9 条：默认库与活动库分离 → `/imports` 导入进活动库 → bootstrap 能看到书 → `/split` 200 → 分片写进活动库；默认库无写入）；该脚本要 spawn Python，workspace-write 下 `spawn EPERM`，用 danger-full-access 跑；`split-ui-test`（断言更新为绝对工具路径 + 活动书库目录）、`host-test`、`split-import-test`、`split-entries-test`、`ghost-book-test`、`routes-e2e-test`、`base-route-test`、`empty-library-test`、`loose-books-test`、`book-wizard-test`、`imports-test` 全过；`node --check` client/index/全部 host 模块 0；`check-keys`、`check-deps` 0。
- 未覆盖 / 需用户手测：真实 DSH 重启后，在真实书库任选一本整本书点「开始拆分」，确认缩略图、开始拆分、拆分后书库刷新的完整链路；未改 `client.js`，拆分面板视觉与交互不变。
- 同批修复（用户 2026-11-27 明确要求）：`/render`、`/trash-book` 改用活动书库目录；`runTool` 在解释器存在但脚本失败时回报真实 stderr，不再吞成「没有可用的 Python」。详见下一节。
- 状态：待用户验收

## 2026-11-27 活动书库路由补齐 + 工具错误（用户报告）

- 用户引用上一轮“同类未修”后要求修复。
- `/render`：`loadCatalog(config)` → `catalog()`；并修正 `resolveChapter` 的返回判断（它返回 `{ok:false}` 而不是 `null`，旧代码会把失败当成章继续去查产物文件，把“书/章不存在”误报成“文件不存在”）。
- `/trash-book`：`loadCatalog(config)` → `catalog()`，书 id 与目录名不同时也能按活动书库的 `row.dir` 找到并移走。
- `runTool`：保留 `python`→`py` 回退；只有全部候选都 ENOENT 才报「没有可用的 Python」，否则把最后一次真实 stderr（截 2000 字）抛给路由。
- 验证（exit 0）：新增 `.dsh-scratch/active-library-routes-test.mjs` 9 条（活动库与默认库分离；render 到 missing-file 而非 no-chapter；未知书仍 no-chapter；split 非法范围返回“页码范围超出文档”而不是“没有可用的 Python”；trash 按目录名移走并进回收站）；`split-active-library-test`、`split-ui-test`、`split-import-test`、`split-entries-test`、`host-test`、`routes-e2e-test`、`base-route-test`、`empty-library-test`、`loose-books-test`、`book-wizard-test`、`imports-test`、`question-seed-test`、`question-ui-test`、`questions-test`、`ai-mode-test`、`ai-session-route-test`、`chapter-sessions-test` 全过；`node --check` client/index/全部 host 模块 0；`check-keys`、`check-deps` 0。
- 未覆盖 / 需用户手测：真实书库里的「产物转 PDF」（render 成功路径需要真实排版引擎）、删除一本目录名与 id 不同的书；`runTool` 的 `py` 回退在 Windows Store Python 别名环境下未实测。
- 状态：待用户验收

## 2026-11-27 疑问标记对 AI 不可见（用户报告）

- 用户报告：使用「疑问」功能后问「看到疑问一」，AI 在章节正文、`产物\...\c18\` 里搜不到，回「没有标着疑问一的东西，这个编号应该是你自己记的」。实际标记在 `<书库>\.pdfdesk\questions\卓里奇数分二\c18.json`（疑问 1，第 13 页）。
- 根因：疑问标记只存隐藏的 `.pdfdesk/questions`；会话 seed 只给书库/书目录/PDF/产物路径，没有标记列表；右侧预览新建时注入的 `看到疑问：<名称>` 也没有页码。AI 的 grep 看不到隐藏目录，正文/产物里又没有这个词，于是把标记当成用户虚构的编号。
- 修法（`client.js`）：新增 `questionsSeedText` / `chapterQuestionsBrief`，新会话与恢复空白会话的 seed 增加本章疑问标记（名称 + 页码）；新增 `question-crop` / `question-crops` Host 路由，把每个标记的 `{page, rect}` 渲染成**无损 WebP**，seed 带图片绝对路径；右侧预览新建疑问时先截图，注入行带 `图片（框选区域）：<path>` 和 `请先 read_image` 指令。通用会话仍只给地址，不塞章节标记。
- 验证（exit 0）：`question-seed-test` 13 条（空列表、缺页码、单/多标记、图片路径、真实 `readQuestions` 存取、seed 接线、注入行页码）；`question-ui-test`、`questions-test`、`ai-mode-test`、`ai-session-route-test`、`chapter-sessions-test`、`host-test`、`split-ui-test`、`split-active-library-test`、`question-crop-test`（单个/批量截图、真实 WebP、越界失败）全过；`node --check` client/index/全部 host 模块 0；`check-keys`、`check-deps` 0。
- 未覆盖 / 需用户手测：真实 c18 的「疑问 1」在第 13 页；已用 `crop_question.py` 对真实 PDF 渲染出 1401×349 的**无损 WebP（84 KB；同图 PNG 167 KB）**，肉眼确认正是「命题…完备的充要条件」那一段。重启后新建疑问或从右侧「疑问跳转」选已有疑问，确认注入行带图片路径且 AI 会 `read_image`。**已经开过的会话**若没注入过图片，需重新选一次疑问或新开会话；seed 在创建时固定。
- 已知无关失败：`.dsh-scratch/session-seed-test.mjs` 在 v1.5.0 删掉 `WHOLE_CHAPTER_LINE` 后未更新，测试自身过期（并非本次改动引入）。
- 状态：待用户验收

## 2026-11-27 右侧预览疑问工具无效（用户报告）

- 用户报告：右侧预览点疑问框后光标不变、不能在 PDF 上框选；并指出页码实际与显示不一致。
- 根因①：疑问层用 `displayPage`（翻译件页数不足时 `min(count, page)` 的 clamp 结果）作为过滤/落盘页号；标注用章节页 `page`。两者不一致时，右侧显示页、工具栏页码和标记归属页错位，疑问层可能落在不是用户正在看的那一页，表现为光标不变、拖不出框。
- 根因②：右侧预览在 `tool === 'question'` 时仍挂载整页 `editLayer`（`md-annot-edit`），它的 `editDown` 对 question 也执行 `preventDefault/stopPropagation`；主阅读器早已把 question 排除在编辑层外。不同 WebView/缩放下不能依赖层叠顺序来绕开它，已按主阅读器移除。
- 修法（`client.js`）：`editLayer` 条件加 `tool === 'question'`；`createQuestion` 的 `page` 改用章节页 `page`；`questionLayer` 过滤改用 `page`。`PdfViewer` 仍用 `displayPage` 渲染，`overlayPage` 仍为 `displayPage`。
- 验证（exit 0）：新增 `.dsh-scratch/side-question-tool-test.mjs` 7 条；`question-ui-test`、`questions-test`、`question-seed-test`、`ai-mode-test`、`ai-session-route-test`、`chapter-sessions-test`、`node --check client.js` 全过。
- 未覆盖 / 需用户手测：右侧预览单页/连续、源文件/翻译件、页码一致/不一致四种组合下点疑问框 → 光标变十字 → 拖出框 → 保存 → 主阅读器同页出现；以及右侧已有疑问的拖动/缩放/右键删除。无头环境无法模拟真实指针拖拽，需桌面手测。
- 状态：待用户验收

## 2026-11-27 右侧预览页码差一页（用户报告）

- 用户报告：右侧预览页码乱飘，总定位到上一页/下一页。
- 根因：连续模式靠 `ReaderPage` 的 `IntersectionObserver` 50% 可见比例发布页码；页面高过视口时，下一页刚过半就报下一页，而视口顶部还在上一页。主阅读器已改用“视口顶部 + 24px 所在页”，右侧仍用 50% 规则，差一页。
- 修法（`client.js`）：右侧不再把 `onVisible` 交给观察者；新增连续模式滚动监听，按与主阅读器相同的“视口顶部 + 24px”规则发布 `reportChapterPage`，180 ms 去抖，程序化滚动（`jumping`）期间不发布。双语右栏保留观察者规则（它有自己的列）。
- 验证（exit 0）：新增 `.dsh-scratch/side-page-drift-test.mjs` 9 条；`question-ui-test`、`questions-test`、`question-seed-test`、`side-question-tool-test`、`host-test`、`split-ui-test`、`check-keys`、`check-deps` 全过；`node --check client.js` 0。
- 未覆盖 / 需手测：右侧预览单页/连续、源文件/翻译件、滚动/翻页/点疑问跳转，确认页码与视口顶部页一致，不再差一页。无头环境无法模拟真实滚动。
- 状态：待用户验收

## 2026-11-27 拆分完成后的两个选择（用户需求）

- 用户要求：整本拆完后询问「是否移除整本形式的书？」与「是否打开拆分后的书？」并让功能真实可用。
- 客户端（`client.js`）：`SplitDialog` 成功后不再直接关面板，改为保留 `splitResult` 并弹出 `SplitResultDialog`；两个复选框（移除整本默认不勾、打开拆分后的书默认勾）+「完成 / 以后再说」；移除调用 `POST /pdfdesk/trash-book { book, file, whole: true }`，成功后 `reload()`；打开调用 `openBook(book.id)` 进入章节列表。
- Host（`routes.js`）：`/trash-book` 新增可选 `whole: true` + `file`；只在 `整本/`、库根、`分片/` 里找**单个** `<file>.pdf` 并移进 `回收站`，绝不碰同名的 `分片/<书id>/` 目录；`file` 缺省回退书 id；移动后 `invalidateCatalog()`。
- 验证（exit 0）：新增 `.dsh-scratch/split-result-route-test.mjs` 7 条（`book` 为 `id@hash` 时按 `file` 找到原 PDF；整本移走、同名分片保留；重复移除 404；缺 file 回退）；新增 `.dsh-scratch/split-result-ui-test.mjs` 14 条（两个问题、实际动作、默认值、中英键）；`split-ui`、`split-import`、`split-entries`、`ghost-book`、`host-test`、`routes-e2e`、`active-library-routes`、`check-keys`、`check-deps` 全过。
- 未覆盖 / 需手测：真实整本拆分后两个复选框的实际效果；移除后回收站可恢复；打开后章节列表出现；无头环境无法点真实弹窗。
- 状态：待用户验收

## 2026-11-27 疑问框选区域截图给 AI（用户需求）

- 用户澄清：不要“给疑问起问题名”的功能，要 AI 精确看到被框住的地方。
- 做法：Host 新增 `tools/crop_question.py`（PyMuPDF 渲染 + Pillow 编码为无损 WebP）和 `/pdfdesk/question-crop`（单个）、`/pdfdesk/question-crops`（批量）路由；图片存 `<书库>/.pdfdesk/questions/<书>/<章>/crops/<疑问id>.webp`。
- 新建疑问：右侧预览先调 `/question-crop` 截取框选区域，再注入 `看到疑问：名称（第 N 页）\n图片（框选区域）：<绝对路径>\n请先 read_image 这张图片…`。
- 已有疑问：从右侧「疑问跳转」选中某个疑问时会补截图并注入；新会话 seed 会批量给所有疑问补图（最多 40 个，缓存复用）。
- 验证（exit 0）：`question-crop-test` 8 条（单个 200、写入 crops、.webp、真实 WebP、批量包含已有疑问、批量落盘、越界失败）；`question-seed-test`（seed 带图片路径）、`question-ui-test`、`side-question-tool-test`、`side-page-drift-test`、`split-result-ui`、`check-keys`、`check-deps`、`node --check` 全过。
- 已用真实 c18「疑问 1」验证：`crop_question.py` 输出 1401×349 无损 WebP（84 KB；同图 PNG 167 KB），内容正是第 13 页「命题…完备的充要条件」那一段。
- 未覆盖 / 需手测：重启后新建疑问 → 注入行带图片路径 → AI 调 `read_image` 能读到；已有疑问从「疑问跳转」选一次 → 当前会话注入；新会话 seed 的图片路径；翻译件/旋转页的框选坐标（当前按源 PDF 页面渲染，旋转页未单测）。
- 状态：待用户验收

## 2026-11-27 拆分提示：手动拆分仍属整本（用户需求）

- 用户要求：给拆分增加提示——手动拆开的文件仍属于整本，只有在拆分会话里处理之后才有章节名和分片显示。
- 文案（中英各一条，`splitStaysWhole`）：显示在书库「拆分会话」卡片和「拆分与命名」指南；未改任何拆分/目录/会话逻辑。
- 验证（exit 0）：`check-keys`、`split-ui-test`（新增 3 条：中英文案、两处显示）、`node --check client.js` 全过。
- 状态：待用户验收

## 2026-11-27 书库使用提示：删除 PDF（用户需求）

- 用户要求：在书库页的「使用提示」里写清楚如何删除 PDF。
- 文案（中英各一条，`tipsDelete`）：显示在书库/书本页底部的「使用提示」详情；路径为 单击书卡选中 →「隐藏所选」→ 打开「隐藏书籍」→ 选中该书 →「删除所选（移入回收站）」；彻底删除去 设置 → 数据 → 清空回收站。
- 未改删除逻辑；只补可发现性。
- 验证（exit 0）：`check-keys`、新增 `.dsh-scratch/library-tips-test.mjs` 10 条、`node --check client.js` 全过。
- 状态：待用户验收

## 2026-11-27 拆分结果回到书架 + 导入拆分记忆 + 右侧工具栏让开滚动条 + 连续模式远滚空白

- 用户报告四事：拆分后的 PDF 不出现在书架；导入后的「是否拆分」要能记住；右侧竖排工具栏压住滚动条；连续模式下滑过多后一片空白（主阅读器与右侧预览都有）。
- **拆分不出现在书架**：根因是旧版 `/pdfdesk/trash-book` 忽略 `whole`，在「拆分完成 → 移除整本形式的书」时把同名的 `分片/<书id>/` 目录移进回收站，整本 PDF 却留在原地；目录没了，书架自然只剩整本。现场：`回收站/1795744134213-Abstract…`（23 个分片）、`1795745088343`、`1795745114557-Asymptotic…` 全是拆分产物，`分片/` 里没有同名目录。Host 修复（`whole:true` + `file` 只移原始整本 PDF）前一会话已落码，但当时运行的 Host 是 08:40 起动的旧模块。本次复核该修复（`split-result-route-test` 7 条 + 新增 `split-catalog-flow-test` 16 条），把被误删的 Abstract 拆分目录移回 `分片/`（Asymptotic 已在 10:21 重新拆分，未重复恢复）；「打开拆分后的书」改为按目录名解析分片书，不再打开整本。
- **导入后是否拆分带记忆**：`pdfdesk:import-split` 存 `ask|split|later`；对话框新增「记住这个选择」，选「现在拆分」→ 以后导入直接开拆分面板，选「以后再说」→ 不再弹窗；设置 → 阅读新增「导入后是否拆分」下拉，可改回每次询问。中英文案各 5 条。
- **右侧工具栏压滚动条**：`.md-rail-wrap/.md-rail-tab[data-side=right]` 内移 20px（Windows 原生滚动条 17px），面板右距 28→48，右侧预览阅读区 padding-right 40→48；主阅读器 58px 不变。栅格断言见 `rail-scrollbar-test`；本会话沙箱禁止 Chromium（mojo 拒绝访问），未生成截图，需重启后手测。
- **连续模式远滚空白**：两个叠加根因——(1) 挂载窗口 ±12 外的幽灵槽只有 240px，窗口移动时离开窗口的页塌陷，把列高拉走几千像素；(2) 窗口只跟已挂载页的 observer 报告走，滚动条拖拽/甩动落到带外后没有任何页报告，窗口永不跟。修法：幽灵槽按已量到的真实页高预留（`pageHeightCache` + 量到后触发重渲）；连续列在视口离开挂载带时按“顶边上方/下方”的页数发布目标页（`onFollow`，右侧预览经 `reportSide` 接住）；翻页/切模式/缩放这类程序化滚动期间用 `isSettling` 静默。
- 验证（exit 0）：`node --check` client/index/全部 host 模块；`check-keys`、`check-deps`、`host-test`；新增 `continuous-far-scroll-test`（12+3）、`import-split-memory-test`（14+3）、`rail-scrollbar-test`（7+反证）、`split-catalog-flow-test`（16）、`split-after-import-test`（环境限制，见下）；`split-ui`、`split-result-ui`（按新解析改断言）、`split-result-route`、`continuous-preload`、`continuous-page-indicator`、`ghost-book`、`library-tips` 全过。
- 环境限制：本会话沙箱内 Node 子进程管道被拒（`spawn EPERM`），`split-active-library-test`、`active-library-routes-test` 中真正执行 `split_pdf.py` 的两条断言无法在会话内跑；Chromium 无法启动（mojo 命名管道拒绝），UI 截图改由栅格断言 + 手测覆盖。
- 未覆盖 / 需用户手测：重启 DSH 后——(1) 书架出现 Abstract（23 章）与 Asymptotic（11 章）两本分片书；(2) 导入一本 PDF，勾「记住这个选择」选一次，再导入确认不再按原样询问、设置项可恢复；(3) 左右两种工具栏位置下拖动主阅读器与右侧预览的滚动条；(4) 连续模式用滚动条一路拖到底/顶、滚轮连甩，确认不再空白。
- 状态：待用户验收

## 2026-11-27 整本显示按书设置 + 拆分出的书归入「未按命名拆分」

- 用户要求：(1) 整本是否显示要能对「选中的书」单独设置，入口和「隐藏所选」同位置，避免一开整本书总开关就冒出一堆重复卡片；**全局「整本书」开关保留**。(2) 拆分后的书应归到「未按命名拆分」（用户先写「未重命名的书」，随后明确为「未按拆分命名」）。
- **修正（同日第二轮）**：第一版做成「不显示整本」黑名单被用户否决——一旦隐藏就选不中，没法改回来；且「隐藏书籍」里的书不应再被整本/未按命名开关过滤。改成**白名单**：默认跟随全局开关，选中的书可设「一直显示整本」，卡片始终可见、随时可取消。
- **整本按书显示（白名单）**：`pdfdesk:whole-always:<书库id>` 存 base id 列表（视图偏好，localStorage，**不动 `shelves.json` 的 hidden 结构**）。选中后工具条「隐藏所选」右侧出现「一直显示整本 / 取消一直显示」：整本卡与分片卡经 `wholeFormKey`（整本取自身 id、分片取 `dir`，都去掉 `@hash` 后缀）归一到同一个 key；选中里没有整本 PDF 的书时按钮置灰。全局「整本书显示/隐藏」只管未被固定的整本（`(n)` 也按这个数）；切换行在有固定项时多一个「取消固定整本（{n}）」全部清除。
- **隐藏书籍页永远全部显示**：`group === 'hidden'` 时跳过整本/未按命名两个过滤器，并隐藏那排开关（那一页是你主动去的地方，放进去的书不该再被开关藏掉）。
- **拆分后归入未按命名拆分**：`src/host/index-source.js` 新增占位标题判定 `UNRENAMED_TITLE = /^(?:未命名|untitled)$/i`；一本分片书的每一章都还是占位标题 ⇒ `loose: true`（`bookRow` 接受书级 loose），即落入书架默认隐藏的「未按命名拆分」开关。章名有真实标题、或只改了一部分的书不受影响；切分工具按书签命名（`--bookmarks`）的书也照旧正常显示。
- 验证（exit 0）：`shelf-whole-form-test` 23 条（白名单/隐藏页/置灰，含 pin、hidden-bypass、toggle、reset、disable 五条反证）、`split-unrenamed-loose-test` 9 条（真实 PDF 目录：全占位/已命名/只改一章/英文 Untitled）；`loose-books-test`、`empty-library-test`、`ghost-book-test`、`library-tips-test`、`split-*`、`host-test`、`routes-e2e-test`、连续模式三套、`check-keys`、`check-deps`、`node --check` client/index/全部 host 模块全过。
- 另：真实书库现有 4 本分片书因章名仍是「未命名」被判为未按命名（Abstract 23、Asymptotic 11、do Carmo 8、ppt 22——ppt 原本就是 loose）；10:42/10:44 的「移除整本」已只移动 `.pdf` 到回收站、分片目录保留，说明上一轮 Host 修复在真机生效。
- 未覆盖 / 需用户手测：重启 DSH 后——(1) 选中一本已拆分的书（或它的整本卡）→「一直显示整本」→ 关掉整本书总开关，确认它仍在；再选中它「取消一直显示」后随总开关消失；「取消固定整本（n）」清空。(2) 打开「隐藏书籍」，确认里面的整本/未命名书都显示、没有被开关藏掉。(3) 新拆一本书，确认它出现在「未按命名拆分」开关下而不是主书架；在拆分会话里改名后回到主书架。
- 状态：待用户验收

## 2026-11-27 拆分面板页码跳转 + 加入书架 + 书架内添加 PDF

- 用户要求：(1) 拆分面板右侧「拆分结果」那行的页码可点击跳转（先问效果，用户选：滚到该页 + 短暂高亮）；(2) 选中书后除「新建书架」外还能「加入书架」；(3) 自定义书架内部也要有外面书库页同款「添加 PDF」（用户选：顶部常驻开关，按书架记忆；书架内导入自动加入当前书架）。
- **拆分面板页码跳转**：`SplitDialog` 新增 `jumpToPage(number)`——夹到 1..总页数，按 `attach` 里的画布节点算偏移，`scrollTo({ behavior: 'smooth' })` 到该页顶部，`flashPage` 状态让该页描边 1.2 秒后自动消失；时长期间再点会重置计时器，卸载时清计时器。范围行改成「每个页码一个按钮」（单页范围也只有一个按钮），`splitJumpTo` 提供 `跳到第 {n} 页` 的无障碍标题。不动任何切点。
- **加入书架**：新增 `ShelfPickDialog`（复用 `md-picker-list/md-picker-row`），列出现有书架及各自本数；选中工具条「新建书架」右侧加「加入书架」，没有书架时置灰并在标题说明，隐藏书籍页不提供。加入时按 `Set` 去重，只把真正新增的书报进提示，已全在书架里则提示「已经有这些书」，成功后关闭选择器并清空选中。
- **书架内添加 PDF**：`Shelf.importTile` 从「仅主书架」改为「主书架，或开关打开的自定义书架」；顶部面包屑行右端加常驻开关「添加 PDF：开/关」（`aria-pressed`，按书架记忆，存 `pdfdesk:shelf-add-pdf-off:<书库id>`）；空书架的空态也给同一个添加入口。书架内导入成功后把新书 id（文件 stem）并入当前书架（文件本身仍落 `整本\`），重复导入同一个文件也会并入；隐藏书籍页不提供该卡片。
- 验证（exit 0）：新增 `split-jump-test`（16 条 + 3 条反证）、`shelf-add-to-test`（16 条 + 3 条反证）、`shelf-add-pdf-test`（18 条 + 3 条反证）；`split-ui`、`split-result-*`、`shelf-whole-form`、`split-unrenamed-loose`、`loose-books`、`empty-library`、`ghost-book`、`library-tips`、`import-split-memory`、`rail-scrollbar`、连续模式三套、`host-test`、`routes-e2e-test`、`check-keys`、`check-deps`、`node --check` client/index/全部 host 模块全过。
- 未覆盖 / 需用户手测：重启 DSH 后——(1) 打开拆分面板，点右侧范围内的页码（含首尾页）确认滚到该页并亮一下、切点未变；(2) 选中几本书 →「加入书架」→ 选一个书架，确认书进入且计数正确，再加一次提示「已经有这些书」；(3) 进入「高等代数学」，顶部开关关掉后加号卡片消失、重进仍记住，打开后恢复；在书架内导入一本 PDF，确认它自动出现在当前书架，同时 整本\ 里有文件。
- 状态：待用户验收

## 2026-11-27 上线前检查：导入功能归属、版权声明、外部依赖声明

- 用户提问：(1) 导入 PDF 的功能是不是只有本机有；(2) 可以上线，但要补版权风险声明；(3) 检查有没有需要单独安装却没声明、没下载渠道的东西（如 Typst）。
- **导入功能归属**：是正式功能，不是本机独有。v1.5.0 的「导入导出统一」与 v1.5.1 已发布：`git show v1.5.1:src/host/imports.js` 存在，`git show v1.5.1:client.js` 有 `importTileTitle` 与 `/pdfdesk/imports`；npm `dsh-pdf-workbench@1.5.1` 已上线（370 个文件）。本机多出来的是工作树里**尚未提交**的这批改进（疑问截图、拆分结果对话框、整本固定、拆分跳转、加入书架、书架内添加 PDF、导入拆分记忆等），它们还没有发版。
- **版权声明（新增，三处）**：README 新增「使用与版权声明」（不提供/不内置/不分发书籍内容、不破解 DRM、只处理有权文件、结果仅个人学习、PDF 仅本机处理、MIT 与侵权联系渠道）；`安装与分发.md` 新增「版权」一节（分发包不含书籍 PDF、演示截图也要用自有文件、Typst 不随包分发）；插件内「设置 → 关于」与书库「使用提示」各一条中英文声明（`aboutCopyright` / `tipsCopyright`）。
- **依赖声明与渠道盘点**：
  - **PyMuPDF（fitz）**：拆分/取文字/栅格化/叠加都依赖，此前**完全没声明**。README 环境要求与 `安装与分发.md` 新增 `py -m pip install pymupdf pillow` 与 PyMuPDF 安装链接；环境检查与设置页提示补上包名（中英）。
  - **Pillow**：此前只在安装文档给 `pdfkit.py` 提过一句；现在与 PyMuPDF 一起声明，覆盖 `crop_question.py`。
  - **缺包提示归到 Host 一处**：`routes.js` 新增 `dependencyHint()`，`runTool` / `toolOutput` 把 `ModuleNotFoundError: No module named 'fitz' / 'PIL'` 映射成「请运行 py -m pip install …」；`toolOutput` 遇到缺包不再重试解释器后误报「没有可用的 Python」。
  - 已确认有声明和渠道的：Python（python.org）、Typst（设置页一键下载，`TYPST_VERSION` 0.15.1 + SHA-256 + GitHub Release；文档另给 `winget install --id Typst.Typst`）、TeX Live（可选，tug.org；装了 Typst 就不需要）、PowerPoint/LibreOffice（补了 libreoffice.org 链接）、手写字体（插件内下载/导入）、pdf.js / KaTeX / rough.js / 两款 OFL 字体（随包，`vendor/` 与 README 致谢）。
  - **未做**：没有在启动时真正探测 PyMuPDF/Pillow 是否可导入（环境检查仍只判断 python 是否存在）；缺包时由工具执行路径给出 pip 提示。若要做成「环境页显示 PyMuPDF ✓/✗」需要一次 Python 子进程探测，留待下一轮。
- 验证（exit 0）：新增 `missing-package-hint-test` 9 条（真实 `dependencyHint` 映射 + 两处接线 + 单一来源）、`copyright-and-deps-test` 19 条（三处声明、pip 命令与链接、Typst/Python/TeX/LibreOffice 渠道；含 3 条反证）；`check-keys`、`check-deps`、`split-*`、`shelf-*`、连续模式三套、`host-test`、`routes-e2e-test`、`node --check` client/index/全部 host 模块全过。
- 发布边界：版本号、tag、push、npm、市场条目仍归 ci；本轮没有改版本号，也没有提交。
- 状态：待用户验收

## 2026-11-27 环境安装项在选择书库页与设置里齐备

- 用户追问：需要安装的环境和东西，选择书库页与设置菜单都要有。此前状态：设置 → 环境已有 Python / Typst（一键安装）/ TeX / API Key；选择书库页的「环境」卡片只有 Python / TeX 两行状态与下载入口，**两处都没有 PyMuPDF + Pillow**，选择书库页也没有 Typst 状态与安装入口。
- 改动（`client.js`）：新增共享组件 `PipPackagesRow()`——显示 `py -m pip install pymupdf pillow`、一句用途说明（拆分/翻译/导出需要，只阅读不需要 Python）与「复制命令」按钮（复制失败时把命令直接显示出来）。两处入口都渲染它：
  - **选择书库页**（LibrariesPage 的「环境」卡片）：pip 行 + `EngineStatusRow`（Typst 状态与一键下载）+ 原有 Python / TeX 下载按钮；
  - **设置 → 环境**：pip 行插在 Python 与 TeX 之间，其余（Typst 一键安装、检查入口）不变。
- 文案：中英各 5 条（`envPipPackages` / `envPipHint` / `envPipCommand` / `envPipCopy` / `envPipCopied`）。
- 验证（exit 0）：新增 `env-surfaces-test` 12 条（两处入口、共享行、复制回退、Typst 一键安装；含 library/settings/copy 三条反证）；`copyright-and-deps-test`、`missing-package-hint-test`、`split-*`、`shelf-*`、连续模式三套、`host-test`、`routes-e2e-test`、`check-keys`、`check-deps`、`node --check` client/index/全部 host 模块全过。
- 未覆盖 / 需用户手测：重启 DSH 后——(1) 选择书库页（没有书库或点「书库」面包屑）的「环境」卡片能看到 Python、PyMuPDF+Pillow 命令与复制、Typst 状态与「下载 Typst」、TeX 入口；(2) 设置 → 环境同样有 PyMuPDF+Pillow 行，「开始前检查」仍可重开。
- 状态：待用户验收

## 2026-11-27 书架隐藏 / 拆分回当前书架 / 拆分会话 + 勾选记忆

- 用户直接指令：自定义书架内的书无法隐藏（近世代数基础可复现）；拆分后的书不自动进入当前书架（傅里叶分析）；拆分结果框的「打开拆分后的书」没有作用，功能应改为打开最初的「拆分文件」对话；这里需要记忆功能。用户拍板：**记忆 = 记住结果框两个勾选**；**没有拆分会话时自动新建**；**本轮只修 bug，重构下一轮**。
- 根因：
  - 自定义书架分支只按 `activeShelf.books` 取书，没有减去 `shelves.json.hidden`；隐藏只写 `hidden`，不把书移出书架，所以书继续显示。
  - `/pdfdesk/split` 只写 `分片/<书id>/`，不写书架；拆分书 id 由拆分文件名截断产生（傅里叶为 `FourierAnalysis(T.W.Körner)(z-library.sk`），与整本 id 不同；且章节全为「未命名」使书为 `loose`，即使加入书架也会被「未按命名拆分」开关藏掉。
  - 结果框用旧的 `books` 快照找拆分书，`reload()` 不等刷新完成；刷新未完成时 target 为空，点击只关闭弹窗。
  - 两个勾选是 `useState` 默认值，没有存储。
- 改动（只 `client.js`）：
  - 自定义书架成员先排除 hidden；自定义/隐藏书架作为「显式位置」不再被整本/未命名开关二次过滤（否则刚加入的拆分书仍不可见）；集合卡计数同步排除 hidden。
  - `reload()` 返回刷新后的书目（`reloadWaiters`）；拆分完成后等刷新，按 `dir === 整本书id && whole !== true` 找新书并 `await saveShelfGroups` 加入拆分时所在的自定义书架。
  - `SplitResultDialog` 第二项改为「打开拆分会话」，调用 `startSplitSession()`；没有会话时自动新建；失败留在弹窗提示。`startSplitSession` 返回 boolean，`saveShelfGroups` 返回写入 Promise。
  - 新增 `pdfdesk:split-result` 记忆两个勾选；点「完成」写入，「以后再说」不写。默认「不移除整本 / 打开拆分会话」。
- 文案：zh/en 改写 `splitResultOpenAsk` / `splitResultOpenHint`，新增 `splitResultOpenFailed`；locale 键结构不变。
- 契约：无新路由、无 `shelves.json` schema 变化、无 `package.json`/接口变化；新增 localStorage 键。
- 验证（全部 exit 0）：`node --check client.js` / `index.js` / `src/host/*.js`；`check-keys`；`check-deps`（531 条）；`host-test`；新增 `shelf-visibility-test`、`split-result-flow-test`；更新并跑 `split-result-ui-test`、`shelf-whole-form-test`、`shelf-add-pdf-test`、`shelf-add-to-test`、`split-ui-test`、`split-session-test`、`split-jump-test`、`split-unrenamed-loose-test`、`loose-books-test`、`empty-library-test`、`ghost-book-test`、`library-tips-test`、`import-split-memory-test`、`split-result-route-test`、`split-import-test`、`split-entries-test`、`split-catalog-flow-test`。
- 未覆盖 / 需手测：`split-active-library-test`、`split-after-import-test` 在本会话沙箱内 `spawn EPERM`（真实 Python 拆分未跑）；重启 DSH 后手测——自定义书架隐藏/取消隐藏、傅里叶拆分后自动出现在「数学分析」、结果框打开/新建拆分会话、两个勾选记忆。
- 状态：待用户验收

## 当前队列（2026-11-28 · 拆分预览 / 荧光笔 / 书架嵌套 / 不重要缓存）

> 用户 2026-11-28 直接指令（三项一起提出）；开工前已出计划并由用户确认：建子书架＝**移入**，荧光笔＝**笔面板里切「笔/荧光笔」+ 四色**。
> 同日追加：预览大图按用户选择**保留缓存 + 一键清理**（方案 B），并入设置里的「不重要缓存」；两条历史失败按现状修正测试断言。
> 本表由 programmer 落盘，范围与验收以本节为准；改动记录见 `docs/changes/next.md`。
> 客户端不能热更：四项都要**重启 DSH** 后手测。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-01 | P1 | 拆分面板双击缩略图整页预览（低质量扫描件看清章号） | `client.js`（`SplitPagePreview` / `SplitDialog`）、`src/host/routes.js`、`tools/pdf_thumbs.py` | 用户 2026-11-28 指令 1 | 宽度上限 480→1600；Host 单页 1200、pdf.js 回退大画布；Esc 先关预览；拆点与滚动位置不变 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-02 | P1 | 笔的荧光笔形态（主阅读器 + 右栏预览） | `client.js`（`PenStyleControls`、两栏笔设置、`createInkGestures`） | 用户 2026-11-28 指令 2；用户确认四色 + 笔型切换 | 22px、38% 透明、四色；笔画多一个可选 `opacity`，旧数据按 1 渲染；不新增工具条按钮 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-03 | P1 | 书架内新建书架＝嵌套：选中的书移入新书架 | `client.js`（`shelfCreateFromSelection` / `createShelf`） | 用户 2026-11-28 指令 3；用户确认「移入新书架」 | 只动当前书架；其它书架保留同一本书；子书架可继续往下嵌套 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-04 | P1 | 预览大图并入「不重要缓存」一键清理，存储面板显示缩略图占用 | `client.js`、`src/host/routes.js`、`src/host/storage.js` | 用户 2026-11-28 追加指令（方案 B：保留缓存 + 清理按钮） | 不改路由形状；`clear-translation-cache` 多清 `thumbs/` 并在响应里单列 `thumbs`；不做定时静默删除（DEC-0014） | programmer | 完成（v1.6.0 已发布） |
| T-20261128-05 | P2 | 纠正两条历史失败：`t08-test` 断言写在 pointerdown、`ui-polish-test` 断言过期 | 仓库外 `.dsh-scratch/t08-test.mjs`、`ui-polish-test.mjs` | 用户 2026-11-28「已知bug可以先修一下」 | 只改测试断言，不改产品行为；`t08` 实际点击选中、拖拽新建，与主阅读器一致 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-01 证据（2026-11-28）**

- 根因：`SplitDialog` 的缩略图框只有剪刀按钮有点击，页面本身没有打开动作；Host 缩略图宽度上限写死 480（`routes.js` `THUMB_WIDTH_MAX`、`pdf_thumbs.py` `WIDTH_MAX`），240px 的格子对低质量扫描件就是看不清章号。
- 修：新增 `SplitPagePreview` 与 `SPLIT_PREVIEW_WIDTH = 1200`；双击页框打开大图，Host 走 `/pdfdesk/pdf-layout` 单页请求并用响应里的 `width`/`v` 拼图（旧 Host 截到 480 也能显示）；pdf.js 回退按 window×DPR 画大画布；Esc 逐层关闭（`previewPageRef`），点暗处关闭。上限 480→1600。
- 验证：`node --check client.js` exit 0；`split-page-preview-test.mjs` 21 条 exit 0；`split-thumbs-route-test.mjs`（含 1600/1200 新用例）、`split-thumbs-client-test.mjs`、`split-ui-test.mjs` exit 0；`py -3 tools/pdf_thumbs.py … 1200 1 1` exit 0（478 ms、166 KB）。
- 待手测：重启 → 拆分面板 → 双击缩略图 → 大图可读；Esc 只关大图；拆点/滚动位置不变。

**T-20261128-02 证据（2026-11-28）**

- 根因：`createInkGestures` 只写 `color/width`，两栏笔面板只有 1–10px 实心色；没有半透明高亮这种「很粗的标记笔」。
- 修：新增 `HIGHLIGHT_COLORS/HIGHLIGHT_WIDTH/HIGHLIGHT_OPACITY` 与共用 `PenStyleControls`；笔画新增可选 `opacity`，`flat` 提交时去掉压感（避免高亮带忽粗忽细）；两栏草稿与 `InkMarks` 按 `opacity` 渲染，旧笔画缺省 1；选中面板粗细上限 10→40。
- 验证：`ink-gestures-test.mjs` exit 0；新增 `highlight-pen-test.mjs` 21 条 exit 0（含负向对照）；`note-style-test`、`column-ink-test`、`history-test`、`canvas-test`、`u1-test`、`t05`、`t07`、`t10`、`page-store-test` exit 0。
- 待手测：主阅读器与右栏各一次：笔面板切「荧光笔」→ 选颜色 → 整行拖一条；切回「笔」恢复原设置；刷新后荧光笔仍在。

**T-20261128-03 证据（2026-11-28）**

- 根因：`createShelf` 新建时只做 `books: [...selected]` 的复制，从不从当前书架移除；主书架之所以看起来「消失」，是因为主视图用 `!shelved` 过滤，两处语义不一致。
- 修：新增纯函数 `shelfCreateFromSelection`，`createShelf` 改走它；当前是真实书架时把选中的书从该书架移入新书架（其它书架不动），`parent` 仍按原规则记录；嵌套创建提示「已加入「X」：N 本」。
- 验证：新增 `shelf-nested-create-test.mjs` 25 条 exit 0（含负向对照：根/嵌套/再嵌套/隐藏/去重、父书架只交出选中的书、其它书架不动）；`shelf-add-to-test`、`shelf-visibility-test`、`shelf-view-single-source-test`、`split-completion-test` exit 0。
- 待手测：书架 → 选中几本 → 新建书架 → 原书架不再列出这几本、新子书架出现；子书架里再建一层仍可嵌套；其它书架里的同一本书不受影响。

**T-20261128-04 证据（2026-11-28，用户选方案 B）**

- 现状：预览大图（1200px）与网格缩略图（240px）都在 `~/.dsh/pdfdesk/thumbs/<key>/<宽>/`，只能靠手动找目录清；设置里的存储面板也不统计它。
- 修：`measureStorage` 新增 `thumbs` 分区（12 区，`safe: 'rebuild'`）；`POST /pdfdesk/clear-translation-cache` 在清翻译缓存后逐个删除 `thumbs/<key>/`，响应新增 `thumbs` 计数（`removed`/`skipped` 语义不变）；设置 → 数据里该区块改名「不重要缓存」，按钮「清理不重要缓存」，确认/说明写明翻译缓存 + 缩略图/预览大图；存储面板新增「拆分缩略图与预览大图」。按用户选择保留缓存，**不做定时静默删除**（DEC-0014）。
- 验证：新增 `unimportant-cache-test.mjs` 21 条 exit 0（分区统计、一次清两类缓存、`thumbs` 计数、幂等、GET 405、文案/接线）；`storage-test.mjs` 46 条 exit 0（11→12 区）；`retention-test`、`translation-cache-test`、`translate-ai-route-test`、`host-test` exit 0；`check-keys`/`check-deps` exit 0。
- 代价：清空后第一次打开拆分面板要重新渲染首屏缩略图（约几百毫秒）；清理时若有渲染在跑，可能写回少量文件，再点一次即可。
- 待手测：设置 → 数据 → 看到「拆分缩略图与预览大图」占用 → 点「清理不重要缓存」→ 确认/结果提示正确 → 再开拆分面板，缩略图重建、双击预览仍可用。

**T-20261128-05 证据（2026-11-28，两条历史失败）**

- `t08-test.mjs`：不是产品 bug。断言写在 `pointerdown`，要求「按下即选中 + sideDrag」；实际实现（与主阅读器一致）是「按下保留草稿，松开未移动才选中旧框」。这样在旧框上直接拖拽仍能新建框。已把断言改成两段：按下有草稿/未选中；松开后选中 index 0、kind text、不开编辑器。
- `ui-polish-test.mjs`：两条断言过期——`.md-reader-modes` 的 gap 自 `695cc00` 起是 4px（断言写 2px）；`bookOverwriteConfirm` 键已随旧导入弹窗移除，只保留 `dataOverwriteConfirm`。已改成现状。
- 验证：`t08-test.mjs` exit 0（全部场景）、`ui-polish-test.mjs` exit 0；产品代码未改。
- 事故备注：修 `storage-test.mjs` 时用 PowerShell 读写中文 UTF-8 导致该文件编码损坏；已按原逻辑重建（46 条断言，未放宽），事故只影响仓库外测试脚本，未触碰仓库文件或用户数据。

## 当前队列（2026-11-28 · 反色阅读）

> 用户 2026-11-28 拍板（方案见工作区根《PDF阅读插件-反色阅读-方案-2026-11-28.md》）：跟随 DSH 深色主题自动反色 + 手动覆盖；`invert(1) hue-rotate(180deg)`；黑/白合并成一个随模式切换的「单色墨」；普通模式框保持品牌蓝、反色模式框变白；白色只用于单色墨与形状填充，荧光笔不加白。
> 本批只改 `client.js`（样式 + 渲染 + 本机偏好），不碰 Host / 路由 / 存储 schema / `shelves.json`；客户端不能热更，需重启 DSH 手测。不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-06 | P1 | 反色阅读（夜间黑纸）：跟随深色主题 + 手动覆盖；只反纸面；单色墨；框/把手/输入框适配 | `client.js`（`usePaperMode`、`PaperInvertProvider`、`paperInkColor`/palette、主阅读器/右栏/设置入口、CSS） | 用户 2026-11-28 拍板 + 方案 §1 验收口径 | 不升版本；重启 DSH 手测；方案要求 6 张真机截图 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-06 证据（2026-11-28）**

- 根因/需求：阅读器没有纸面显示模式；DSH 深色主题下 PDF 仍是白纸，夜间刺眼；标注墨色在反色后需要自动对比，旧黑色笔迹不能消失。
- 实现：新增 `pdfdesk:paper-mode`（`auto`/`on`/`off`）+ `usePaperMode()`；`body[data-ds-dark-theme]` 存在性 + MutationObserver + `storage`/CustomEvent 同步；主阅读器/右栏根节点 `data-paper`，CSS 只对 `.md-reader-canvas`、`.md-overlay-text`、`.md-mask-page-image` 加 `invert(1) hue-rotate(180deg)`；`paperInkColor`/`monoInk`/`isMonoInk`/`penPalette`/`notePalette` 映射；固定色改 `--annot-ui-ink/bg/halo`；顶栏 ☾/☀ 按钮、右栏 `⋯` 菜单行、设置三档；中英 6 条文案。
- 验证（exit 0）：`node --check client.js` / `index.js` / `src/host/*.js`；`check-keys`；`check-deps`（532 条）；`host-test`；新增 `paper-invert-test` 48 条（含 3 条负向对照）；`note-style`、`column-ink`、`notes`、`ink-gestures`、`highlight-pen`、`history`、`canvas`、`u1`、`t05`、`t07`、`t08`、`t10`、`pen-cursor`、`ui-polish`；`split-page-preview`、`split-thumbs-*`、`split-ui`、`split-jump`、`split-entries`、`split-completion`、`split-*-flow`、`storage`、`unimportant-cache`、`release-guard`、`change-record`。
- 测试注入：`column-ink-test` / `notes-test` 因新增 `usePaperInvert`/`paperInkColor`/`notePalette`/`isMonoInk` 依赖，只更新测试桩；未改产品行为。`split-active-library-test`、`split-after-import-test` 本轮尝试时在真实拆分接口处因沙箱 `spawn EPERM` 失败（Python 拆分进程，非反色代码）。
- 未覆盖 / 需手测：重启 DSH 后——(1) 深色主题自动反色、顶栏按钮覆盖、设置三档、刷新/重启保持、右栏同步；(2) 单页/连续/双语/译文/叠加/右栏；(3) 纯文字/彩色插图/扫描页、200%/300% 缩放；(4) 旧黑/旧彩色/新单色/荧光笔/形状描边与填充/文本笔记占位符与光标；(5) marquee/文字框/遮罩框/问号框/把手/选中描边；(6) 拆分面板/封面/导出不反色。未做真机截图（重启会结束当前会话）。

## 当前队列（2026-11-28 · 阅读交互四项）

> 用户 2026-11-28 直接指令；已在对话确认：荧光笔＝笔迹粗细 12–40px、对比度＝反色按钮旁弹层 100–200%、触控板＝主阅读器与右栏都支持。
> 本批只改 `client.js` + 文档；客户端不能热更，需重启 DSH 手测；不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-07 | P1 | 荧光笔笔迹粗细可调（12–40px，默认 22，两栏共用本机记忆） | `client.js`：`HIGHLIGHT_WIDTH_*`、`useHighlightWidth`、`PenStyleControls`、两栏 marker | 用户 2026-11-28 指令 + 对话确认 | 旧笔画不迁移；滑杆只在荧光笔形态出现 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-08 | P1 | 左右工具条悬停设置面板在指针移入时不再消失 | `client.js`：`keepRailPanel`/`keepSidePanel`、面板 `onPointerEnter`、关闭宽限、面板间距/桥接 CSS | 用户 2026-11-28 报告「悬停菜单会消失」 | 不新增按钮；主阅读器与右栏一致 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-09 | P1 | 章节对比度 100–200%（依赖反色、按书+章记忆、两栏同步） | `client.js`：`useChapterContrast`、`--paper-contrast`、滤镜 `contrast()`、主阅读器弹层、右栏 `⋯` 子菜单 | 用户 2026-11-28 指令 + 对话确认 | 只反色纸面生效；普通模式不变；不碰 Host | programmer | 已关闭（用户 2026-11-28 判定「对比度效果不好」，由 T-20261128-16 文字增强整体替换；旧实现已删除，不留两套） |
| T-20261128-10 | P1 | 触控板双指捏合缩放（主阅读器 + 右栏） | `client.js`：两处 `wheel` 监听、`onZoomBy`、侧栏 `zoomTo` | 用户 2026-11-28 指令 + 对话确认 | 普通双指滚动不变；主阅读器双栏不拦截 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-07…10 证据（2026-11-28）**

- 荧光笔：新增 `pdfdesk:highlight-width`（12–40，默认 22）+ `useHighlightWidth`，两栏共用；`PenStyleControls` 荧光笔分支增加滑杆与 `annotHighlightSize`；旧笔画宽度不变。`highlight-pen-test` 25 条 exit 0。
- 悬停：面板 `onPointerEnter` 取消关闭；关闭宽限 600/800ms；`right 48→34px`、`left 28→32px` 把空隙压到 2px。`rail-hover-test` 9 条 exit 0；`note-style-test` 旧 220ms 断言按新需求更新后 exit 0。
- 对比度：`pdfdesk:contrast:<book>:<code>` + `useChapterContrast`；主阅读器 `▾` 弹层 100–200%（step 5，重置），右栏 `⋯` 五档；CSS 只对三层纸面加 `contrast(var(--paper-contrast, 1))`；普通模式无滤镜。`chapter-contrast-test` 15 条 exit 0。
- 触控板：主阅读器 `props.paneRef`、右栏 `sideRoot` 原生 `wheel`（`passive:false`，`ctrlKey` + `.md-reader-stage`）；`exp(-delta*0.0025)` 单次 0.67–1.5；主阅读器走 `onZoomBy: readerZoom`，右栏走 `zoomTo`。`trackpad-zoom-test` 11 条 exit 0。
- 回归：`paper-invert`、`column-ink`、`notes`、`ink-gestures`、`history`、`canvas`、`u1`、`t05`、`t07`、`t08`、`t10`、`pen-cursor`、`ui-polish`、`split-page-preview`、`split-thumbs-client`、`split-ui`、`split-jump`、`storage`、`unimportant-cache`、`release-guard` 等 25 个脚本 exit 0；`check-keys`/`check-deps` exit 0。
- 环境/历史失败同前：`split-active-library`/`split-after-import` 的 `spawn EPERM`；`overlay-text-layer-dom` 的 Edge 调试端口；`side-page-drift`、`reading-memory`、`dual-overlay`、`copyright-and-deps` 的改动前已有失败。
- 待手测：重启 DSH 后——荧光笔 12/22/40 + 重启记忆；左右工具条移入面板不消失、移出 0.6–0.8s 关闭；反色章节 100/150/200%、切章/重启记忆、右栏同步；触控板捏合两栏缩放、普通滚动不变、Ctrl+滚轮缩放、双栏不缩放。未做真机截图（重启会结束当前会话）。

## 当前队列（2026-11-28 · 阅读器 UI 三项）

> 用户 2026-11-28 指令「先解决 UI 问题」；范围按工作区根《PDF阅读插件-UI与文字增强-方案-2026-11-28.md》§1 取阅读器这一屏三项，用户在对话中选定：先做 UI-1/2/3，书架面包屑 UI-4 下一轮；窄宽度允许隐藏 `⇤` 首页 / `适应宽度` / 缩放百分比以保顶栏单行。
> 本批只改 `client.js` + 文档；客户端不能热更，需重启 DSH 手测；不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-11 | P1 | 竖排工具条框与图标对齐（左右栏 + 右栏预览） | `client.js`：`.md-rail` 的 `flex: none`、`.md-rail-wrap` 44px、面板 46px、三条工具栏 z-index 41 | 用户 2026-11-28「右栏竖排工具条框/图标错位」+ 方案 §1 UI-1 | 不新增按钮；滚动条车道仍留 20px；悬停面板仍在框边 2px | programmer | 完成（v1.6.0 已发布） |
| T-20261128-12 | P1 | 窄宽度顶栏保单行（书名让位；必要时收起首页/适应宽度/缩放百分比） | `client.js`：`md-reader-first`/`md-reader-fit`、`pdfdesk-reader` 容器查询、`.md-reader-titles` flex | 用户 2026-11-28「顶部变两行挤压阅读区」+ 方案 §1 UI-2 + 对话确认可隐藏 | Home/F 仍可达；双栏 `md-hidden` 不变；不新增按钮 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-13 | P1 | 右侧预览新增反色按钮（与主阅读器同步） | `client.js`：`.md-side-bar` 的 `md-side-paper` + 其 CSS | 用户 2026-11-28「右栏预览缺反色按钮」+ 方案 §1 UI-3 | 复用 `paperInvert`/`paperInvertHint`，不新增 locale 键；不新增依赖 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-11…13 证据（2026-11-28）**

- 根因：`.md-rail` 是被 30px `.md-rail-wrap` 压缩的 flex 项——44px 的框被压到 30px，34px 按钮溢出框外、图标相对框中心右偏；`.md-reader-bar` / `.md-side-bar` 没有层级，`md-rail-wrap`（`top:0;bottom:0;z-index:40`）盖住顶栏右侧的 `×` 与反色按钮（静态画廊 `elementFromPoint` 实测落在 `md-rail-wrap`）；顶栏换行是 flex 断行按 `.md-reader-titles` 的 260px basis 算的，标题本可收缩却被提前挤到第二行。
- 修法：`.md-rail { flex: none }`；wrap 30→44、面板 34/32→46；三条工具栏 z-index 41；`.md-reader` 加容器查询 `pdfdesk-reader`（≤740px 隐藏 `⇤`/`适应宽度`/百分比）；`.md-reader-titles` basis 0；右栏新增 `md-side-paper` 28px 按钮。
- 证据：`reader-ui-geometry-test` 22 条 exit 0（4 条负向对照）；静态画廊（真实 `client.js` CSS）全宽 1280/1600/1920 × 明暗 6 张 + 分栏 6 张——框宽 44、框右缘距边 20、`×` 命中自身、全宽顶栏均单行、分栏 619px 时顶栏仍单行；`issue6-rail-hit-test` 12 个宽度命中测试 exit 0，负向对照 11/12 复现旧 bug。
- 回归：`rail-hover`、`issue6-side-bar-rail-clearance`、`ui-polish`、`t05`、`t07`、`t08`、`t10`、`u1`、`note-style`、`layout`、`paper-invert`、`trackpad-zoom`、`highlight-pen`、`chapter-contrast`、`split-ui`、`split-page-preview`、`unimportant-cache`、`storage`（46）、`release-guard`、`change-record`、`host-test` 均 exit 0；`check-keys` / `check-deps` exit 0。
- 待手测：重启 DSH 后——① 左/右竖排框完整、图标居中、不压滚动条、鼠标移入设置面板不消失；② 1280 全宽与打开右侧预览时顶栏单行、`×` 可点、Home/F 仍生效；③ 右栏 ☾ 与主阅读器同步、重启后保持。
- 未做/风险：书架面包屑 UI-4 留待下一轮；fit 宽度下竖排框仍会压住纸右缘约 40px（既有 `fitScale` 用 `clientWidth - 48`，没算竖排车道；改前约 33px），若要「框绝不上纸」需下一轮改 fit 计算（会使适应宽度下的页面窄 44px，需用户拍板）。

## 当前队列（2026-11-28 · 竖排条让位 + 书架面包屑）

> 用户 2026-11-28 手测反馈「PDF 页顶部工具栏将工具条遮挡了，其它没有问题」（T-14），并指令「接着做面包屑」（T-15，方案 §1 UI-4）。
> 只改 `client.js` + 文档；客户端不能热更，需重启 DSH 手测；不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-14 | P1 | 竖排工具条从顶栏/工具行下方开始（主阅读器 + 右栏预览） | `client.js`：两处 `ResizeObserver`、`--pdf-reader-rail-top`/`--pdf-side-rail-top`、`.md-rail` 的 `max-height`/`scrollbar-width` | 用户 2026-11-28 手测反馈 | 工具行折行/收起都成立；保留工具栏 z-index 41 兜底；不新增按钮 | programmer | 完成（v1.6.0 已发布） |
| T-20261128-15 | P1 | 面包屑显示多级书架链路（点祖先返回；hidden 一级；父缺失/成环截断） | `client.js`：`shelfChain`、`crumbChain.map`、`.md-crumb-ancestor`/`.md-crumbs` CSS | 用户 2026-11-28 指令 + 方案 §1 UI-4 | 只读 `shelves[].parent`，不改 schema/路由；长名省略、窄屏换行 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-14…15 证据（2026-11-28）**

- T-14 根因：上一轮把顶栏/工具行抬到竖排条之上后，竖排条仍在阅读器里垂直居中（`top:0`），工具行折行时条顶钻到工具栏下面。修法：`ReaderView`/`SidePdfView` 用 `ResizeObserver` 把工具栏高度写进 CSS 变量，`.md-rail-wrap`/`.md-side-rail-wrap` 的 `top` 跟随；`.md-rail` 高度上限改为车道高度并隐藏内部滚动条。画廊量测：工具行底到条顶 25.5–72.5px，全为正。
- T-15 根因：面包屑只读当前 `shelfPage.groupName`，不读 `shelves[].parent`。修法：纯函数 `shelfChain`（root→current，hidden 一级，缺失父/环/20 层截断）+ `crumbChain.map` 渲染（祖先与书页所属书架可点，`openGroup(id)`）；`.md-crumbs` 可换行、祖先名 16ch 省略。
- 验证：`shelf-breadcrumb-test` 20 条、`reader-ui-geometry-test` 28 条、`issue6-side-bar-rail-clearance` 10 条、`rail-hover` 8 条、`issue6-rail-hit-test`（无头 Edge）均 exit 0；`shelf-view-single-source`、`shelf-*`、`split-result-route`、`library-tips`、`change-record`、`release-guard`、`check-keys`/`check-deps` exit 0。
- 待手测：重启后——① 竖排条顶端不再压住顶栏/工具行（工具行收起再打开、窗口变矮也看一次）；② 3 层书架面包屑、点祖先返回、hidden 链路、书页书名后点中间层返回、悬空父/成环不白屏。
- 未做/风险：`--pdf-reader-rail-top` 首帧为 0（ResizeObserver 回调前竖排条会在旧位置一帧）；窄屏折行时分隔符可能落在行尾；未做真机截图。

## 当前队列（2026-11-28 · 文字增强 FUNC-1）

> 用户 2026-11-28 拍板：对比度效果不好，改用三档「文字增强」；对话确认：三档（柔和/清晰/黑白）、**所有档只处理近灰像素**（彩色插图保留原色）、入口＝右栏 `⋯` 子菜单 + 主阅读器 `⌄` 子栏下拉（顶栏不再放 `▾`）。
> 只改 `client.js` + 文档；客户端不能热更，需重启 DSH 手测；不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-16 | P1 | 文字增强替换对比度（按章记忆的三档 S 曲线、只作用反色、只处理近灰像素、两栏同步） | `client.js`：`useChapterEnhance`/`ENHANCE_*`、`EnhanceDefs` SVG 滤镜、`--pdf-enh`、`⌄` 子栏下拉、右栏 `⋯` 子菜单；删除 contrast 全套 | 用户 2026-11-28 指令 + 方案 §2 FUNC-1 + 三项对话确认 | 不新增依赖/按钮；普通纸面不变；旧 `pdfdesk:contrast*` 键不读不迁移 | programmer | 完成（v1.6.0 已发布） |

**T-20261128-16 证据（2026-11-28）**

- 根因：`contrast()` 围绕中灰做线性拉伸，灰纸与灰字一起动，扫描件反而更糊。改为 SVG `feComponentTransfer` **线性增益**（柔和 1.3 / 清晰 1.9 / 黑白 2.8，黑点 0.02）：同一条滤镜里先反色 + 色相回正，再用 `|base − gray|` 色度遮罩把彩色像素排除（`feComposite out/over`），所以四个档位都不动彩色插图。
- **两轮按用户实测回调**：① 第一版（1.65/−0.33）对卓里奇类浅灰书「效果不大」——实测该页反色后纸 0.004、字核 0.427，被算成 0.414（比关闭更暗）。② 中间试过带趾部的 table 曲线，字变亮了，但用户反馈「字边缘不锐利、认不清」：趾部把抗锯齿边像素压到 0，只剩字芯。③ 最终**回退为线性 + 黑点 0.02**：边像素等比保留，只抬增益；clear 把 0.427→≈0.77、ink→1.0，纸 0→0。真实页 CSS 探针（真实插件 CSS + 真实滤镜）放大核对：字更白且边缘连续。
- 入口：主阅读器 `⌄` 子栏末尾一个紧凑下拉（4 档；未反色时禁用并提示「反色后生效」）；右栏 `⋯` 新增「文字增强」子菜单（同样 4 档、反色门控、勾选当前档）。顶栏对比度 `▾`、弹层、右栏对比度子菜单、`useChapterContrast`/`--paper-contrast`/`paperContrast*` 文案全部删除，未留两套。
- 存储：`pdfdesk:enhance:<book>:<code>`（off 时删键），`pdfdesk:enhance` 广播 + `storage` 监听，两栏同一档；不动 Host、路由、locale 键结构。
- 验证：`paper-enhance-test` 27 条（含 4 条负向对照）exit 0；`paper-invert-test` 按新滤镜语法更新后 48 条 exit 0；`check-keys` / `check-deps`（534） / `node --check` 全 0；`reader-ui-geometry`、`ui-polish`、`t05`、`highlight-pen`、`note-style`、`layout`、`rail-hover`、`issue6-*` 全 0。
- 渲染证据：真实 `EnhanceDefs` + 真实插件 CSS 渲染卓里奇页：关闭/清晰/黑白三档对比，清晰与黑白字明显更白、笔画连续；合成页（纸 #f4f4f4、正文 #3e3e3e、浅灰行 #8f8f8f、红/蓝块）四档纸近黑、正文逐档变白，红/蓝块 RGB 与色度四档完全一致。
- 待手测：重启后选**卓里奇**一章与一本原本就清楚的书各看一次（反色 → 柔和/清晰/黑白）；彩色插图页确认颜色保留；切章/重启记忆；右栏 `⋯` 与主阅读器同步；关闭档回到原反色。
- 未做/风险：线性无趾部，纸不是纯白（反色后 >0.1）的旧复印会把纸与噪点一起提亮（本库实测纸面均为 0.0）；色度阈值 0.10 仍是经验值；`feBlend difference` / `feComposite` 依赖 Chromium 的 SVG 滤镜实现（DSH 桌面为 Chromium，风险低）；未在真实扫描件上量过 200%/300% 缩放下的观感与性能。

## 当前队列（2026-11-28 · 叠加层整页重排修复，v1.6.0 后）

> 用户 2026-11-28 报告：整章翻译后提示「第 1–7 页没按块翻译…可以在叠加里按段落重建」，但叠加里找不到按钮。
> 定位：① 章节首次翻译时 `cacheDir` 尚未创建，`page-NNN.blocks.json` 写盘静默失败 → 所有页退回整页翻译；② 叠加层的重排判断只看页数，逐页重排页数相同 → 提示/按钮永不出现。
> 只改 `client.js`、`src/host/translate-job.js` 与文档；需重启 DSH 手测；不升版本、不提交、不发布。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖/备注 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261128-17 | P1 | 叠加层首次翻译即按块对齐；整页重排时出现「按段落重建」按钮 | `src/host/translate-job.js`（前置 mkdir）、`client.js`（`overlayReflowKey`/`read`/`write`、完成回调记录、叠加判断、重建后清除） | 用户 2026-11-28 报告 + 复现（该章 cache 无任何 `*.blocks.json`） | 旧章节需重新翻译一次；不改路由、locale、缓存格式 | programmer | 完成（v1.6.1 已发布） |

**T-20261128-17 证据（2026-11-28）**

- 复现：`Serre表示论/c07` 的翻译缓存只有 `page-00N.md`，没有任何 `page-00N.blocks.json`；`translate-jobs/tr-mx0i3gma.json` 记录 `overlayReflowPages: [1..7]`、无 `blockErrors`。
- 根因①（Host）：`translate-job.js` 在逐页循环内写 blocks，但 `mkdir(cacheDir)` 在循环结束后才执行，首次翻译时目录不存在，`writeFile(...).catch(()=>{})` 吞掉失败；块提取本身正常（`pdf_blocks.py` 对第 1 页返回 11 个块）。修：循环前创建 `cacheDir`。
- 根因②（Client）：叠加层用 `dualDoc.numPages !== reader.count` 判断重排；逐页重排的叠加 PDF 页数与章节相同，永远判不出。修：任务完成时把 `overlayReflowPages` 记进 `pdfdesk:reflow:<book>:<code>`，叠加层加载时与页数判断取并集；`realign-overlay` 成功后清除。
- 验证：`translate-job-test`（cache 目录故意不预建）exit 0——blocks 与 layout 均写出；新增 `overlay-reflow-test` 12 条 exit 0（键编码、存取/清除、脏数据、Host 前置 mkdir、两处完成回调、叠加读取、重建清除、3 条负向）；`paper-enhance`、`paper-invert`、`reader-ui-geometry`、`ui-polish`、`t05`、`check-keys`、`check-deps`、`release-guard`、`change-record` 全 0。
- 待手测：重启 DSH → 重新翻译 Serre c07（不续译）→ 打开叠加层，应不再提示整页重排且译文贴原文；找一章无文本层的扫描页翻译 → 叠加层提示条出现「按段落重建」按钮，点击后提示变为已完成、按钮消失；重启后该提示仍在。
- 未做/风险：已翻译过的章节没有块缓存，必须重译一次；旧章节不会凭空出现「按段落重建」按钮（本机无重排记录）。

## T-20261129-01 · 高级感升级：排版体系、书目页、纸面

- 状态：完成（v1.6.1 已发布，2026-11-29）
- 承接角色：programmer
- 用户可感知的结果：字号 / 圆角 / 框线收成一套；书名与书目页改用衬线，数字等宽；书架封面像书（书脊、内框），合集变成一摞书并随本数加厚，显示馆藏读数；没有用户封面的书用第一页生成专属封面（纸色/墨色/散落的文字碎片/书脊条纹）；书目页多一个页数；阅读器纸面浮起；浅色底是微暖的纸。阅读器工具条保持原样。
- 不做什么：不改阅读器顶栏 / 工具行、不改 DOM 结构、不新增按钮、不改交互与默认值、不引入依赖或字体文件。
- 影响范围：`client.js`（CSS 模板与 `BookSheet`）；`docs/changes/next.md`。
- 验收来源：用户 2026-11-29 直接指令「请你先进行高级感的完全升级」；视觉方向为对话中确认的衬线标题、数字等宽、发丝线、书目页。
- 验证方式：`node --check`；`ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `paper-invert` / `paper-enhance` / `check-keys` / `check-deps`；headless Edge 静态预览 1280 / 1600、明暗。
- 依赖/风险：客户端改动需重启 DSH 手测；字号统一后个别密集面板可能换行，需扫 1280 / 1600 / 1920 与深浅色。
- 发布规模：minor（外观改版）

- **（2026-11-29 用户想法，未拆解）2.5D 图书馆模式**：书库页增加「书架 / 图书馆」视图切换；整面书墙、书架间移动、点击书播放“手拿起”的动画；主题（深夜书房 / 赛博 / 水墨）作为外观包。效果图在仓库外 `.dsh-scratch/tester-u1/library-night.png` / `library-cyber.png`。状态：**待用户确认是否做、先做哪个主题**，拆成单元前不派发。

## T-20261129-02 · 封面：随机页、句子弹幕、保存进书库（待用户验收）

- 状态：**完成（v1.6.1 已发布）**（2026-11-29）。方案全部落地；重启 DSH 后手测工作室的保存 / 删除 / 备份还原。
- 承接角色：programmer
- 用户 2026-11-29 已定：
  1. 从**随机一页“有内容”的页**抽句子（非 c00 章节、约 12%–78% 页，优先有文本层）；
  2. 句子像弹幕一样印在封面上：**全部水平、没有角度**，位置随机；书名/作者固定在同一个高度；
  3. 默认封面稳定（`hash(书 id)` 种子）；「随机刷新」只改预览；「保存」后成为正式封面；
  4. 保存要**换机可带走**：写进书库 `封面/生成/<book>.jpg`，**360×480 JPEG，不存 PNG**；
  5. 与**备份/还原**联动；
  6. 选中书卡时显示第一页缩略图 + `P.1` 切换；「封面」按钮打开工作室：随机刷新 / 保存 / 删除 / 关闭。
- **已实现（工作区，未提交）**：
  - `client.js`：`buildCoverRecipe()`（随机章节/页、pdf.js 文本行、句子切分、纸色/墨色/48 条书脊 bands、可选图版）；`paintContentCover()`（平排句子、末行基线固定的标题、作者/强调线固定、书脊、图版；**JPEG 0.86，实测 19–25KB**；图版先占位，句子不会压上去）；`CoverView` 的 `P.1` / `封面` / 工作室；保存/删除 POST `pdfdesk/cover-generate`，本会话用 `coverOverrides` 立即生效；旧的 `pdfdesk:covers` 只清理一次。
  - `src/host/routes.js`：新增 `POST /pdfdesk/cover-generate`（JPEG ≤300KB、SOI 校验、临时文件 + rename、remove）；`GET /pdfdesk/cover` 先用户封面再 `生成/<book>.jpg`（生成封面 `max-age=0`）；`userCoverIds()`/`generatedCoverIds()` 扫描，bootstrap 的 `covers` 取并集、`generated` 只列实际生效的生成封面。
  - `src/host/backup.js`：迁移包新增 `libraries/<id>/covers/…`（含用户封面与 `生成/`），`destinationOf()` 还原到 `<库根>/封面/…`。
  - `src/host/http.js`：`sendBytes` 允许 `maxAge: 0`。
  - 首页随机页渲染宽度 560px；封面 360×480；阅读器工具条未动。
- **未做（可选项，不阻塞）**：每书多张历史封面 + active 指针；自定义 `coverDir` 在书库根之外时的还原路径；旧 localStorage 配方的数据迁移（本功能从未发布，直接丢弃）。
- 验证：`host-test` 新增封面断言（保存/用户封面优先/`generated` 只在无用户封面时生效/PNG 拒绝/超限/404/跨站/备份/还原/删除）→ 0；`cover-cache-test` 13 项 → 0；`backup-*` 3 个 → 0；`ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `paper-invert` / `paper-enhance` / `check-keys` / `check-deps` / `change-record` / `release-guard` → 0；headless Edge 渲染 8 本样例，截图 `.dsh-scratch/tester-u1/covers-v3.png`（仓库外）。
- 手测入口（需重启 DSH）：书库 → 选中一本没有封面的书 →「封面」→ 随机刷新 → 保存 → 刷新页面仍在；再选中 → 删除 → 回到默认；备份 → 删 `封面/生成/<book>.jpg` → 还原 → 封面回来。
- 相关文件：`client.js`（CoverView、cover recipe/painter、`cover-save` 客户端）、`src/host/routes.js`（cover 路由）、`src/host/backup.js`（备份）、`src/host/http.js`（缓存头）。

## T-20261129-03 · 书架装帧：合集卡与书封（待用户验收）

- 状态：**完成（v1.6.1 已发布）**（2026-11-29）。纯 CSS + 一个 className；重启 DSH 后看书架。
- 承接角色：programmer
- 用户 2026-11-29 指令：方向 A（纸本装帧）可以做，其它方向不做；重点是「合并起来的那个书架」（合集/文件夹卡），单本书的封面优化也可以。
- 已实现：
  - 合集卡：三本叠放的书（书脊、页口、错位、单一落影）；顶部纸标签写合集名，标签最多两行；1 本显示单本、2–5 本显示两本，不再把 1 本画成三本；hover 去掉灰底，只轻微抬起。
  - 单本书：封面 4px 纸边、4px 书脊、页口、紧接触阴影；用户封面 / 生成封面 / 占位封面同一套；hover 去掉灰底，只抬 1px 并收紧阴影；圆角从 10px 收到 2px/6px。
  - 不改 DOM 结构、组件状态、事件、路由、locale；`CollectionCard` 只按 count 增加 `md-collection-one` / `md-collection-thin` 两个 className。
- 影响范围：`client.js` 的 CSS 模板与 `CollectionCard` 一行 className。
- 验证：`node --check client.js` → 0；`ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `paper-invert` / `paper-enhance` / `check-keys` / `check-deps` / `release-guard` / `change-record` → 0；`shelf-view-single-source-test`（补了 harness 缺的 `bookPageTotal` stub）→ 0；静态预览 `.dsh-scratch/tester-u1/shelf-v2-{1280,1600,1920}-{light,dark}.png` 共 6 张（仓库外）。
- 风险/未覆盖：客户端需重启 DSH 才能看到；静态 harness 不能验证真实 `KitButton` 的 hover / selected 焦点态，需要真机扫一遍；合集名超过两行会截断；1 本合集用 `display:none` 隐藏下层，打印/导出不受影响。
- 相关文件：`client.js`（`.md-collection*`、`.md-cover*`、`CollectionCard`）。

## T-20261129-04 · 封面加载提速（待用户验收）

- 状态：**完成（v1.6.1 已发布）**（2026-11-29）。用户反馈「现在的封面加载有些慢」。
- 根因：默认封面每本都要打开整章 PDF；上一版为了内存把封面任务串行成一条队列；分析页按 560px 渲染；刷新后全部重做。
- 已实现：
  1. 默认封面配方（句子/纸色/墨色/bands/图版）写入 `pdfdesk:cover-cache:v3`（localStorage，160 条上限，quota 时保留最新一半）；命中直接重画，不打开 PDF。缓存是可丢弃的加速层，不是保存封面；保存封面仍是 `封面/生成/<book>.jpg`。
  2. 封面任务并发从 1 提到 2；选中书卡的 `P.1` 探测优先插队；只有视口附近（320px 预取）的卡片才进入队列，滑动到才生成，先填满看得见的第一屏。
  3. 随机页分析从 560px 降到 360px；渲染 canvas 直接分析，去掉 JPEG 编码 + `<img>` 解码往返。
- 影响范围：`client.js` 的 cover recipe/queue 区域；无路由/schema 变化，新增一个 localStorage 缓存键。
- 验证：`cover-recipe-cache-test` 8 条、`cover-slot-test` 6 条、`node --check client.js`、`ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `paper-invert` / `paper-enhance` / `check-keys` / `check-deps` / `release-guard` / `change-record` → 0。
- 风险：首次访问仍需打开 PDF（缓存为空）；缓存含书页句子片段，仅本机；localStorage 满时自动缩半；画法改动时要 bump `v3`。
- 手测：重启 DSH → 第一次打开书架看封面逐个出现 → 刷新/重开 → 应几乎立即出现（命中缓存）。
- 相关文件：`client.js`（`coverPageSource`、`requestContentCover`、`coverSlot`、`COVER_RECIPE_CACHE_*`）。

## T-20261129-05 · 反色纸面匹配系统底色（待用户验收）

- 状态：**完成（v1.6.1 已发布）**（2026-11-29）。用户反馈「PDF 的反色模式有点太黑了，改为和系统一样的颜色」。
- 原因：反色用 `invert(1)`，白纸被压成纯黑 `#000`，和系统深色底 `#1b1b1c` 不是同一个黑。
- 已实现：
  - 三个纸面层（PDF canvas、译文 DOM 文字层、遮罩位图）的滤镜末尾统一加 `contrast(var(--pdf-invert-contrast, 1))`；深色主题下该值为 `.788`，把反色后的纸面从 0 抬到 `#1b1b1c` 附近（白字落到 `#e4` 左右）。
  - 深色主题下把页面外框 `.md-reader-page-wrap` / `.md-side` 的底色从 `#000` 改为 `var(--pdf-bg)`，纸面与阅读器背景连成一片，只剩发丝边框和纸面阴影勾边。
  - 浅色主题或强制开反色时该系数仍为 1，保留原来的黑底白字；`data-enh` 的 soft/clear/ink 也走同一层 contrast，纸色一致。
- 影响范围：`client.js` 的纸面反色 CSS；不改状态、路由、locale、存储。
- 验证：`paper-invert-test`、`paper-enhance-test`（已同步新的 filter 串）→ 0；`node --check client.js`；静态对比图 `.dsh-scratch/tester-u1/paper-invert-compare.png`（仓库外）。
- 风险：`.788` 按默认深色底 `#1b1b1c` 标定；自定义主题底色差很多时会偏亮/偏暗；白字变为 `#e4`，比纯白柔和；彩图也会被轻微压缩对比度，`data-enh` 仍可提亮文字。
- 相关文件：`client.js`（`--pdf-invert-contrast`、三处 paper filter、page-wrap 背景）。

## T-20261129-06 · 笔/橡皮光标对位与擦除范围（待用户验收）

- 状态：**完成（v1.6.1 已发布）**（2026-11-29）。用户反馈「还是有光标和想要的位置不对应」「笔和橡皮不要点下去就变成十字」「笔应当在笔尖，橡皮应当在橡皮头」「橡皮太大，参考 PPT 的笔和橡皮图标」，并拍板：光标换朴素些、橡皮头取**前缘中点**、十字工具保持系统十字、本轮不动工具条图标。
- 根因（三处，缺一不可）：
  1. **一按就换光标**：`annotDown` 在按下时把 pointer capture 挂到页面的 `.md-annot`（`client.js:17209` 附近），而 `.md-annot` / `.md-annot-edit` 对 pen 写死 `cursor: crosshair`、对 erase 写死 `cell`；捕获期间浏览器按被捕获元素显示光标，于是笔/橡皮一按就跳成十字/格子。只有 stage 上的 `.md-canvas-capture` 有笔/橡皮光标。
  2. **锚点与画出来的尖端不重合**：旧笔光标 28×28、热点 (3,24)，但笔尖画在 (6,24) → 看得见的笔尖在实际落点右侧 3px；旧橡皮 26×26、热点 (3,21)，灰垫旋转 −20° 后前缘中点约在 (13.1,20.5) → 偏差约 10px。
  3. **擦除范围没跟图标走**：橡皮命中半径用 `inkReach` = 8px + 线宽一半（屏幕上直径约 18px），以热点为圆心，和 14px 宽的灰垫对不上，观感上「擦得比图标大」。
- 已实现（只动 `client.js`，CSS + 两个光标 SVG + 擦除半径）：
  - 三个可能持有指针的图层（capture / annot / annot-edit）合成一组按 `data-tool` 的光标声明，按下不再换光标；其余工具仍是系统 `crosshair`（热点天然在中心），并保留 `crosshair` / `cell` 系统回退。
  - 重画朴素光标：笔 24×24、热点 (3,21) 就是路径笔尖顶点；橡皮 24×24、热点 (12,19) = 灰垫前缘中点（10px 宽灰垫）。
  - 新增 `inkEraseReach()`（5px + 线宽一半），橡皮手势改用它；选中/点开文字框仍用 `inkReach`。阅读器、右侧预览、双语栏三处橡皮都接到同一规则。
- 影响范围：`client.js` 的 `.md-canvas-capture[data-tool]` / `.md-annot[data-tool]` / `.md-annot-edit` 光标规则，`inkEraseReach`，`createInkGestures` 新增可选 `eraseHit`；不改 DOM、状态、事件名、路由、locale、存储。
- 验证：`pen-cursor-test.mjs` 15 条 → 0（三层共用光标、热点=画出顶点、旧覆盖已删除、回退仍在）；`node --check client.js` / `index.js` / `src/host/*.js` → 0；`check-keys` / `check-deps` / `host-test` → 0；对照图 `.dsh-scratch/pen-cursor-out/pen-cursor-sheet.png`（仓库外）。
- 风险：光标热点是整数像素，笔/橡皮图标长 24px，**Windows 显示缩放会整体放大**（热点同比放大，不跑偏）；擦除半径 9px→6px，细笔画擦起来更精确但需要对准；双语栏（`ColumnInk`）原先固定 1.2% 页宽，现在按同一规则换算，观感与主阅读器一致。
- 相关文件：`client.js`（`.md-canvas-capture[data-tool="pen"]/[data-tool="erase"]` 规则、`inkEraseReach`、`createInkGestures`、`annotDown` 侧的两处 `eraseHit`）。

## 2026-11-30 · 四板块、配图与画像（候选，未拆解）

> **来源**：用户 2026-11-30 对话；架构见 `docs/decisions.md` DEC-0015 / DEC-0016 / DEC-0017。
> **本表是候选，不是已拆好的执行单元**：标 `待确认` 的项在用户点头前不得派发；标 `待拆解` 的项先拆成单会话单元。
> **背景**：用户把插件收敛为四个板块（会话/PDF 管理、PDF 阅读、成就感、对话质量）；配图与画像是对话质量的一部分；绘图包独立于阅读工具包。

### 已定（不再反复）

- 四板块及其边界（DEC-0015）；画像按书、不按书库；跨书援引先查画像，没读只指路。
- 感悟按天、按书库收集，热力图点某天打开便签墙；不许插图；`$`/`$$`/`\[`/`\(` 都收。
- 长答才出 PDF，短答留对话；图只在能替代解释时提议。
- 配图 = 规格 + 确定性渲染 + 校验；matplotlib / Geometry DSL / TikZ-cd；绘图包独立，挂数学模式（DEC-0016/0017）。

### 候选单元

| ID | 优先级 | 候选结果 | 影响范围 | 验收来源 | 依赖 / 待确认 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| C-20261130-01 | P2 | 番茄钟胶囊：点菜单外收起，带短动画 | `packages/study-clock/client.js` 面板/胶囊 | 用户 2026-11-30 指令 | 动画时长/缓动未定（建议 ≤160ms） | 待确认 |
| C-20261130-02 | P2 | 热力图封面可配 emoji/短标签 | `client.js` `StudyHeatmapCard` + 设置→书库 + localStorage | 用户 2026-11-30 指令 | “图标”指封面文字还是整图未定 | 待确认 |
| C-20261130-03 | P1 | 感悟系统：本库按天 md + 胶囊入口 + 热力图日页 + 公式归一化 | 新 host 模块 + `client.js` + `packages/study-clock` + `<库>/.pdfdesk/journal/` | 用户 2026-11-30 指令 | 路径/格式/胶囊挂载/无学习时钟兜底未定 | 待拆解 |
| C-20261130-04 | P2 | 新增白纸：自由书写页 | 新 host 模块 + `/pdfdesk/blanks` + `client.js` 章节组/`BlankView` | 用户 2026-11-30 指令 | 已确认按提案（DEC-0018） | **已实现 · 待用户验收**（T-20261130-N） |
| C-20261130-05 | P1 | 章节附件路径写进新会话 seed | `client.js` seed + locale | 用户 2026-11-30 指令 | 会话中途新增是否注入未定 | 待确认 |
| C-20261130-06 | P2 | 附件点击开官方右侧预览（无会话时退回抽屉） | `client.js` 附件行 + 抽屉 | 用户 2026-11-30 指令 | 已验证：官方右栏需已挂载会话，章节面板没有 → 走抽屉（T-20261130-P） | **已实现 · 待用户验收** |
| C-20261130-07 | P1 | 会话入口统一：章节只留一个「提问」 | `client.js` 章节面板/创建路径 | 用户 2026-11-30 指令（“精简统一”） | 一个入口 vs 保留三标签；陪练去留未定 | 待确认 |
| C-20261130-08 | P1 | 回答契约 + 援引规则，替换四段式 | `tools/规范/02_答疑.md` + seed + 人格默认 | 用户 2026-11-30 指令 | 是否替换；L0/L1/L2；字数预算未定 | 待确认 |
| C-20261130-09 | P1 | 按书画像：概念账本 + 三态 + 窄注入 + “看不懂”按钮 | 新 host 模块 + `client.js` 侧栏 + 存储 | 用户 2026-11-30 指令 | 账本 schema/存储位置/证据权重未定 | 待拆解 |
| C-20261130-10 | P1 | 读整章：地图 + 按页读 + 工具 + A/B | `src/host` + seed + 工具注册 | 用户 2026-11-30 指令（借鉴 pdf-reader） | 架构未拍板；先 A/B | 待确认 |
| C-20261130-11 | P1 | 配图：`figure_render` + `math-figure` + 三渲染器 | 独立包/模块 + `md2tex`/`md2typst` 插图 | DEC-0016 | spec schema/工具名/测试集/安装策略未定 | **已实现**（T-20261201-01 + T-20261201-03：几何 / 交换图 / 函数图象；函数图象用内置 SVG，未接 matplotlib） |
| C-20261130-12 | P1 | 绘图包独立、挂数学模式 | 独立包 + 设置入口 | DEC-0017 | 独立 bundle vs 插件内模块；“数学模式”口径未定 | 待拆解 |
| C-20261130-13 | P2 | PDF 阅读器标准差距清单 | 文档 + 后续单元 | 用户 2026-11-30 指令 | 目录/搜索/缩略图/文本选择/链接，哪些必做未定 | 待拆解 |
| C-20261130-14 | P1 | 长文交付闭环：md→PDF，对话留三行 | `md2tex`/`md2typst` + seed | 用户 2026-11-30 指令 | 自动 vs 手动转 PDF 未定 | 待拆解 |

### 2026-11-30 第二轮结论（覆盖上表状态）

- **C-07 会话入口**：保留提取/答疑/习题三个入口；每组的「新建/强制新建/导入」收成一个按钮 + 菜单；「＋ 答疑」悬停出快答/精读/长文三档；档位是会话级，标题不动，行尾显示徽标。——设计已定，待开工。
- **C-08 回答契约**：发生学顺序（零门槛具体问题 → 动机 + 钩子 → 同一动作 → 多场景对上 → 定义 → 例子 → 兑现/边界）；引入按视频/杂志级（场景/数字、可视化动作、记忆句、可读出声）；动机 ≤3 句 + 1–3 个具体钩子，技术性应用后置，浅显可省；动机一段仍说不清→自动生成《动机导读》+ 一句话版；长文写成独立短文，导语即导读；快答 ≤250 字、精读 ≤700 字、长文→PDF；三档都不复述问题、不写总结、后文一句带过。——结构已定，`02_答疑.md` 是否替换待点头。
- **C-09 画像**：概念账本（三态/窄注入/“看不懂”按钮）已采纳。
- **C-10 读整章**：保留整章前缀 + `pdf_find`/`pdf_text`；先诊断前缀是否完整。
- **C-04 白纸**：按章、一卡一列表、轻量 `BlankView`、不插 PDF 页序。
- **C-12 绘图包**：挂数学 workflow（`workflow: 'math'`），不是书库 `mode`。
- **C-13 阅读器**：先做书签/大纲编辑器 + 历史前进/后退；OCR 搜索可选；公式区域 OCR 不可靠。
- **C-01/02/03/05/06/14**：细节按用户“先别定”，对应功能开工前再确认。

### 2026-11-30 第三轮结论

- **交接**：工作区根 `PDF阅读插件-交接-2026-11-30.md`（接手先读；含「＋答疑」无反应的诊断步骤）。
- **第一单元**：回答契约 + 三档菜单（C-07 + C-08 合并），已实现（工作区，未提交）；`02_答疑.md` 已替换。2026-11-30 下午用隔离宿主（`.dsh-scratch/hometest`，真实浏览器走 CDP）复现：章节面板与阅读器工具条两处菜单的悬停/点击/Enter/外点都正常，点「精读」能建会话并出徽标；顺手修了「菜单开着按 Esc 会把菜单和阅读器一起关掉」的缺陷（阅读器快捷键让一层）。用户端的「＋答疑」无反应确认是启动后加载的旧 client（16:23:46 启动、最后一次改动 16:29:07），不是当前代码。状态：**待用户验收**（重启 DSH 后手测，清单见 `docs/changes/next.md` T-20261130-A §六）。
- **绘图包**：插件内独立模块 + 独立依赖包，不进阅读工具包。
- **OCR**：不做；扫描件只做手动书签/大纲 + 历史前进/后退。
- **白纸默认**：可删、暂不导出、A4；用户不反对就按此。
- **仍未定**：数学 workflow 的边界（配图包挂载点）；`02_答疑.md` 替换随第一单元确认。

### 2026-11-30 第四轮结论

- **C-10 读整章诊断（已定位根因）**：共享前缀链路原来是断的，三处叠加——基础会话 `agents.create` 没带 `agentOptions`（模型一开就报 `no provider/model`）；`baseReadPrompt` 在标题为空时把 `text.md` 路径一起丢掉（提示词只剩“请”）；失败回合仍被记账并分叉，坏缓存一直复用。证据：真实基础会话 `session-2f05190b…`（Serre表示论 c04）解压后 9 行日志，`turn/end` 是错误、零正文页。
- **第二单元（T-20261130-B）**：已修（工作区，未提交）：基础会话用部署默认模型、提示词必带章节与全文路径、只有 `turn/end` 为 `completed` 且至少一条成功 `tool/result` 才记账，否则归档 + 释放并抛 `base-failed`；`sessions.json` 升 `format: 2`，旧缓存下次点击自动重建（旧文件移到 `.stale`，旧分支会话保留）。验证：`base-session-test` / `base-route-test` / 全套 smoke 全 0；隔离宿主真实 HTTP 从「200 + 坏 manifest」变成「502 + 不写 manifest」。状态：**待用户验收**（Host 改动，必须重启 DSH；手测见 `docs/changes/next.md` T-20261130-B §六）。
- **未覆盖**：本机隔离宿主没有 API Key，成功路径（模型真读完整章）只由注入单测覆盖，需要用户真机确认正文覆盖页码。
- **第三单元（T-20261130-C）**：按页看图。用户在阅读器点「＋答疑」时，新会话 seed 增加「图片（当前页 第 N 页）：<绝对路径>」+「请先 read_image」；Host 新增 `POST /pdfdesk/page-image`，复用缩略图缓存（1600px JPEG）不建第二份缓存。用户已定：**暂不做 OCR**（本地 Paddle 栈 numpy ABI 坏；DeepSeek 官方 OCR/文件解析留作以后，云端要上传书籍）。验证：`page-image-test` 12 条 + 全套 smoke 全 0；`read_image` 实测可读工作区外绝对路径。状态：**待用户验收**（Host 新路由，必须重启 DSH；手测见 `docs/changes/next.md` T-20261130-C §六）。
- **第四单元（T-20261130-D）**：止住逐页翻书。真实会话日志证实答疑时模型用 `pwsh` + 用户自带的 `pdfkit.py` + `read_image` 两页一轮地爬 PDF（`[代数学基础 c01] 答疑` 15 次 pwsh / 28 次 read_image，首答 44 s、回合 396 s；`[卓里奇数分二 c18]` 首答 108 s）。已修：新增 `pdf_page` 工具（一次 1–4 页，图片直接作为工具结果返回，复用缩略图缓存；不传页码 = 读者当前页）、`POST /pdfdesk/reader-page` 上报阅读位置、seed 明令禁止逐页读 PDF。验证：`page-tool-test` 22 条 + 全套 smoke 全 0；隔离宿主挂载与路由 200。状态：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-D §六）。
- **验收方式（2026-11-30 19:47 用户指示）**：A–D 四单元**不安排专门手测，改为在使用中手测**；用户原话「A-D需要在使用中手测，当前先不测，先记录」。当前 DSH 进程是 18:39 启动的，晚于 19:28–19:36 的改动，需一次重启才会加载 A（client）、C（`POST /pdfdesk/page-image`）、D（`pdf_page` + `POST /pdfdesk/reader-page`）。发现异常另开修复单元，不在原单元里改。
- **下一步候选**：真机确认首答耗时与 `pdf_page` 实际调用；按会话清理附件；`pdf_find` / `pdf_text` 工具（C-10 剩余，已由 T-20261130-E 实现）、白纸 C-04、书签/大纲 + 历史前进后退 C-13、画像 C-09、配图 C-11/12。

### 2026-11-30 第五轮结论

- **第五单元（T-20261130-E）文字层工具**：新增 `pdf_text`（按页取文字，≤8 页/次）与 `pdf_find`（本章文字层里找词/短语，返回页码+上下文）；两者复用整章共享前缀的 `.pdfdesk/cache/<book>/<code>/text.md`，命中缓存不跑 Python；扫描件直接提示“没有文字层，改用 pdf_page”，同一 PDF 十分钟内只试一次提取。`page-tool.js` 抽出共用的 `createChapterLocator`，`routes.js` 导出 `toolOutput`，`client.js` seed 一行扩写。
- **验证**：`text-tool-test` 35 条 + `page-tool-test` 回归 + `host-test`（新增 stub 断言 `tools= pdf_page(when),pdf_text(when),pdf_find(when)`）+ 全套 smoke 全 0。状态：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-E §六）。
- **未覆盖**：模型是否真的先用 `pdf_find` 再 `pdf_page`；中文不分词、`pdf_find` 是纯子串匹配；扫描件首次提取耗时。
- **验收口径**：与 A–D 相同——不专门手测，在使用中验证。
- **下一步候选**：书签/大纲编辑器（C-13 后半）、白纸 C-04、画像 C-09、配图 C-11/12、按会话清理附件。

### 2026-11-30 第六轮结论

- **C-13 前半（T-20261130-F）阅读器历史前进/后退**：页码条新增 ↶ / ↷，Alt+←/→ 同效；只记显式跳页（页码框、上一页/下一页、首页、疑问跳转、会话跳转），连续模式滚动上报的页码不入栈；每章一次访问最多 100 个位置，换章/换译本/重开清空；纯客户端内存，不动存储与路由。验证：`reader-history-test` 24 条 + `shortcuts-test` / `ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `fit-cap` / `split-ui` / `env-guide` / `release-guard` / `tier-check` / `ai-mode` / `check-deps` / `host-test` 全 0。状态：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-F §六）。
- **未覆盖**：真机按钮位置与 1280 宽度下的页码条、Alt+← 在 Electron 里的接管、连续模式落点。
- **下一步候选**：书签/大纲编辑器（C-13 后半，先定 sidecar 路径与入口）、白纸 C-04、画像 C-09、配图 C-11/12、按会话清理附件（`~/.dsh/attachments` 本机已 1245 个对象 / 443 MB，pdf_page 每页图都会落一份）。

### 2026-11-30 第七轮结论

- **附件占用治理（安全的那一半）**：DSH 的 `attachments` 服务是 immutable、content-addressed，没有 delete；旧会话仍从它读图，插件层删文件会让旧会话图片打不开。故本轮只做：存储占用新增「模型附件（DSH 附件库）」只读行与「图片请求缓存」行；保留期新增「清理 {days} 天前的图片请求缓存」（可重建）。`src/host/storage.js` 新增 `pruneAttachmentCache`；`/pdfdesk/storage/prune` 新增 target `imageCache`。本机附件库 1245 对象 / 443 MB，请求图缓存约 81 MB 可回收。验证：`attachment-cache-test` 13 条 → 0。
- **C-13 后半（书签/大纲 v1，T-20261130-G）**：`src/host/bookmarks.js`（新，`.pdfdesk/bookmarks/<书>/<章>.json`，format 1，原子写、按页排序、≤300 条）+ `GET/PUT /pdfdesk/bookmarks`（与 questions 同形）+ 阅读器工具行「书签」对话框（加当前页/跳转/删除，跳转走 `readerPage` 因此进阅读历史）。验证：`bookmarks-test`（真实 handler + 临时书库，覆盖 200/400/404/405、排序、清洗、上限、坏文件）+ `bookmarks-ui-test` 16 条 + 全套 smoke 全 0。
- **未覆盖**：书签对话框真机层级/输入法回车；附件库的 443 MB 需 DSH 层面 GC，插件不做；书签无嵌套/拖拽/回收站，同页可多条。
- **下一步候选**：白纸 C-04、画像 C-09、配图 C-11/12、DSH 附件 GC 提案、书签嵌套与拖拽。

### 2026-11-30 第八轮结论

- **番茄钟点外收起（C-01）**：`packages/study-clock/client.js` 面板打开时加 `pointerdown` 捕获监听，面板外一按即收起；Esc 保留；原本就有 160 ms `sc-in` 动画。验证：`study-clock-ui-test` 扩充 8 条全过（含点外收起、Esc、动画、标签四类）。
- **热力图封面标签（C-02）**：新增 `pdfdesk:heatmapLabel`（1–4 码点），设置 → 书库输入框；卡片右上角显示，`pdfdesk:heatmap-label` 事件即时刷新。验证：同上测试 + `check-keys` 0。
- **数据修复**：`~/.dsh/study-clock/records.jsonl` 丢失、只剩 `records.jsonl.bak-20261129-215611`，已恢复（10 行 / 3 次专注，Serre表示论 c06）。教训：调学习时钟用临时 `DSH_HOME`。
- **状态**：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-H §六）。
- **下一步候选**：白纸 C-04、附件入 seed C-05 / 附件点击预览 C-06、画像 C-09、配图 C-11/12。

### 2026-11-30 第九轮结论

- **章节附件入 seed（C-05，T-20261130-I）**：新增 `loadChapterAttachmentPaths`，`sessionSeedText` 第 8 参数列出本章附件绝对路径（≤12 条），`createSession` 与 `seedExistingSession` 建会话前先取列表；通用会话不注入。验证：`seed-attachments-test` 8 条 + 相关 smoke 全 0；`tier-check` 一条陈旧签名断言按新签名更新（意图未变）。
- **状态**：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-I §六）。
- **下一步候选**：白纸 C-04（最大缺口，需先定入口与存储）、附件点击预览 C-06、画像 C-09、配图 C-11/12。

### 2026-11-30 第十轮结论

- **书 id 修复（T-20261130-J，11-27 老欠账）**：新增 `src/host/book-ids.js`（账本投票、保守映射、四份 store 改写、per-book 目录迁移）与 `GET /pdfdesk/book-ids`、`POST /pdfdesk/book-ids/repair`；设置 → 数据新增「书 id 修复」，修复后迁移浏览器 annots/masks/page 键并刷新书库；改前备份到 `~/.dsh/pdfdesk/backup/book-ids-<时间>/`。验证：`book-ids-test` 20 条 + 真实数据只读扫描（4 条失效、1 条可修：袁荣《常微分方程》）+ 相关 smoke 全 0。状态：**待用户验收**（需重启；手测见 `docs/changes/next.md` T-20261130-J §六）。
- **未覆盖**：账本缺失/冲突只报告；旧会话标题不改；一次只修当前书库；工作台内改名入口未做。
- **用户 2026-11-30 指令的下两项**：C-14 长文交付闭环 → C-03 感悟系统。
- **下一步候选**：C-14、C-03、白纸 C-04、附件预览 C-06、画像 C-09、配图 C-11/12。

### 2026-11-30 第十一轮结论

- **长文交付闭环（C-14，T-20261130-K）**：新增 `article_pdf` 工具：模型把长文 Markdown 交给它，Host 写 `<标题>.md` 并用 Typst（无则 LaTeX）排成 `<标题>.pdf` 放进本章产物区；失败时保留 md、删半成品并报「排版失败」。`tierSeed.long` 中英都加了“写完调 article_pdf、对话只留三行”。验证：`article-tool-test` 全过 + **真实端到端** 54 KB PDF（Typst 0.15.1）+ `host-test` 注册确认 + 回归全 0。状态：**待用户验收**（需重启；手测见 `docs/changes/next.md` T-20261130-K §六）。
- **未覆盖**：模型是否真的调用；同名覆盖；Typst 安装后需重启才生效。
- **下一步**：C-03 感悟系统（本库按天 md + 胶囊入口 + 热力图日页 + 公式归一化）。

### 2026-11-30 第十二轮结论

- **感悟 v1（C-03 第一块，T-20261130-L）**：新增 `src/host/journal.js`（`<库根>/.pdfdesk/journal/YYYY-MM-DD.md`、公式归一化 `\(\)`/`\[\]`→`$`/`$$`、20 000 上限、原子写、空内容删文件、区间列表）+ `GET/PUT /pdfdesk/journal` + 年度热力图点某天的「当日感悟」编辑框（加载/保存/失败提示，中英 6 键）。验证：`journal-test`（模块 + 真实 handler）+ `journal-ui-test` 10 条 + 相关 smoke 全 0。状态：**待用户验收**（需重启；手测见 `docs/changes/next.md` T-20261130-L §六）。
- **未覆盖**：胶囊快速入口、便签墙/按月汇总、Markdown 预览、自动保存。
- **下一步候选**：C-03 剩余（胶囊入口 + 便签墙）、白纸 C-04、附件预览 C-06、画像 C-09、配图 C-11/12。

### 2026-11-30 第十三轮结论

- **感悟 v2（T-20261130-M）**：抽出共用 `JournalEditor`；年度热力图增加「按月感悟墙」（日期+摘要胶囊，点击回填该天）；工作台头部新增「感悟」快速入口；编辑器加 Markdown 预览（自带小型渲染器，输入全转义）；Host `listJournalDays` 返回 120 字摘要。验证：`journal-ui-test` 19 条 + `journal-test`（含 preview）+ 相关 smoke 全 0。状态：**待用户验收**（需重启；手测见 `docs/changes/next.md` T-20261130-M §五）。
- **C-03 状态**：按天 md、热力图日页、公式归一化、便签墙、快速入口、预览——规划内的都做完了；未做搜索/跨年聚合。
- **下一步候选**：白纸 C-04、附件预览 C-06、画像 C-09、配图 C-11/12（后三项都需要用户先拍板细节或属于独立包）。

### 2026-11-30 第十四轮结论

- **白纸 C-04（T-20261130-N）**：新增 `src/host/blanks.js`（`<库根>/.pdfdesk/blanks/<书>/<章>.json`，format 1，A4，元素沿用阅读器 annots 结构；原子写、读取清洗、每章 ≤ 40 张）+ `GET/POST/PUT/DELETE /pdfdesk/blanks` + 章节面板「白纸」组 + `BlankView`（笔/橡皮/文字/形状、撤销 40 步、0.7 s 防抖保存、关闭前补存）。复用 `createInkGestures` / `InkMarks` / `NoteEditor`，**没有**第二套页状态或 `annotDown/annotUp`；`InkMarks` 增加可选 `paperInvert`（白纸不受反色阅读影响）。验证：`blank-test`（真实 handler，22 组断言）+ `blank-ui-test`（22 条静态）+ 30 个脚本回归全 0。schema 记 **DEC-0018**。
- **感悟入口搬家（T-20261130-O）**：按用户 2026-11-30 指示，把「感悟」从工作台头部移进番茄钟胶囊面板。跨插件走三段式 window 事件：`study-clock:hello` → `pdfdesk:journal-ready` → `pdfdesk:open-journal`；PDF 阅读缺席时入口隐藏，不留死按钮。头部按钮删除，`journalQuick` / `journalQuickHint` 两键一并删掉。验证：`journal-ui-test` 20 条 + `study-clock-ui-test` 25 条 + 回归全 0。契约记 **DEC-0018**。
- **状态**：两项都**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-N §五、T-20261130-O §五）。
- **附件点击预览 C-06（T-20261130-P）**：先验证了官方右栏只认「已挂载会话」的 `dsh-resource://file/session/...`，章节面板没有会话 → 按交接允许的「退回抽屉」实现：附件行改按钮，点开插件自己的抽屉（图片/PDF/文本就地看，其它类型给「在浏览器打开」）。不改路由，`/pdfdesk/attachments/file` 的 MIME 分支够用。验证：`attachment-preview-test` 10 条 + `attachments-test` 全 0。状态：**待用户验收**（需重启；手测见 `docs/changes/next.md` T-20261130-P §五）。
- **未覆盖**：白纸手感（笔压、橡皮半径、A4 在 1280 宽下是否够写）、删除不可恢复、书 id 改名暂不迁移 `blanks/`；感悟入口依赖三个事件名不变；附件抽屉里的大 PDF 用浏览器内置查看器（不是阅读器那套笔迹），文本只认 UTF-8。
- **下一步候选**：画像 C-09（先出 DEC 草案问用户）、配图 C-11/12（独立包）、书 id 修复补 `blanks/` 迁移、附件文本编码探测。

### 2026-11-30 第十五轮结论

- **用户拍板（2026-11-30）**：画像账本存 `<库根>/.pdfdesk/concepts/<书>.json`；写入走「看不懂」按钮 + 模型 `concept_mark` 声明；配图包放本仓库 `packages/math-figure`，首期函数 2D + 平面几何 + 交换图，matplotlib 装独立 venv。记 **DEC-0019 / DEC-0020**。
- **画像 C-09（T-20261130-Q）**：新增 `src/host/concepts.js`（三态账本、原子写、证据上限、读者表态 sticky、按会话反查）+ `src/host/concept-tool.js`（`concept_mark`）+ `GET /pdfdesk/concepts`、`GET /pdfdesk/concepts/session`、`POST /pdfdesk/concepts/mark` + seed 注入本章画像（≤8 条）+ 已回答动作行上的「看不懂」菜单。验证：`concept-test`（真实 handler）+ `concept-ui-test` 21 条 + `host-test`（`tools=` 多一个 `concept_mark(when)`）全 0。状态：**待用户验收**（需重启 DSH；手测见 `docs/changes/next.md` T-20261130-Q §五）。
- **未覆盖**：模型是否稳定调用 `concept_mark`（不调用就没有账本、按钮也不出现）；流式回答没有按钮；`known` 没有写入路径；`sessionConcepts` 是全目录扫描。
- **下一步**：配图 C-11（下一轮）——先读 `dsh-doc` 的 `references/host-plugin.md` 与 `references/tool-design.md`，再建 `packages/math-figure`：spec schema v1 → 平面几何 SVG → 交换图 SVG → 函数 2D（独立 venv + matplotlib）→ `math-figure` skill → 9 张样例基线。

### 2026-11-30 第十六轮结论

- **书架「移入子书架」（T-20261130-R，用户报障，两轮）**：根因是两条入口语义不一致——选择框喂全部书架、写入只加不删（`shelfAddBooks`），所以「移入」实际是贴标签，书留在原书架。第一轮：新增 `shelfChildShelves`（只列直接子书架）与 `shelfMoveBooks`（进子书架 + 出父书架、拒收非直接子、无变化返回 null）；选中条在书架内改文案「移入子书架」；`canAddToShelf` 改为按子书架数。第二轮（用户复报父书架仍列出子书架里的书）：认定是修复前留下的重复数据 + `shelfView` 不看归属层级，改为**视图层扣掉任何后代书架里的书**（不改数据、不需迁移）；旧重复刷新后立刻不再显示。验证：`shelf-add-to-test` 32 条（含负向对照）+ `shelf-view-single-source-test`（新增父子/祖孙两级嵌套断言）+ `shelf-visibility-test` 按新语义更新 + 全套 42 脚本 0。
- **未覆盖**：数据里旧的重复条目仍在（视图隐藏；删除子书架后书会回到主书架）；只支持向下一层移动。
- **下一步**：配图 C-11（同上一轮）。

### 2026-12-01 第十七轮结论（配图 v1 第一刀，工作区未提交）

- **T-20261201-01 · `packages/math-figure` v1**：独立 Host-only bundle（`package.json` + `cordis.patch.yml` + `index.js`，不 import 主插件），注册 `figure_render` 工具；`src/spec.js` 做 v1 规格校验（未知字段直接拒绝、报错点名可用字段）；`src/geometry.js` 与 `src/diagram.js` 输出纯 SVG（线/圆/路径/多边形/文字，不用 marker 与样式表）；`src/rasterize.js` 用 Typst 把 SVG 栅格化成 PNG（子进程输出写日志文件而不是管道，受限沙箱下不会 `spawn EPERM`）；附 `locale/*.json`、`docs/DETAIL.md`、`icon.svg`、`skills/math-figure/SKILL.md` 与 6 张样例。
- **与 DEC-0016 / DEC-0020 的两处偏离（待用户确认）**：① 交换图没有走 TikZ-cd，改用同一套内置 SVG——确定性更强、不依赖 LaTeX，渲染结果与 TikZ-cd 视觉等价；② 栅格化用 Typst（本机阅读插件已装；缺失时只返回 SVG 路径，不内联显示），没有新增 matplotlib/venv 依赖。函数 2D（matplotlib）留到下一刀。
- **验证**：`node --check` 6 个文件全 0；规格合法/拒绝 13 条全过；6 张样例 SVG → PNG（Typst 0.15.1，192 dpi）全过并逐张人眼核对；工具端到端（假 ctx + 附件桩）出图、第二次命中缓存、坏规格中文报错 3 项全过。
- **未覆盖**：workflow 门控——`when` 暂为常开，DEC-0020 要求“只有数学 workflow 可见”，没找到 workflow 识别接口，安装后会出现在所有会话（本包已通过 `inject: ['tools','pdfdesk']` 绑到大包，没装大包时不会出现）；函数 2D。**已安装到 profile（2026-12-01，applied，无需重启），skill 已复制到 `~/.dsh/skills/math-figure`，真实调用出图成功。**
- **下一步候选**：确认偏离 → 安装 bundle + 复制 skill；函数 2D（matplotlib venv + 3 张样例）；workflow 门控。

### 2026-12-01 第十八轮结论（设置失效项清理）

- **T-20261201-02 · 设置里“没有指向”的功能和说明**：按用户指令删除 DeepSeek API Key 整条残留链路——`client.js` 的 state/`saveApiKey`/`GET deepseek-key` effect/`onApiKeyChange`/`envTools.apiKey` 与 9 个旧文案键，`src/host/routes.js` 的 `deepseekKey()`、`/pdfdesk/deepseek-key` 路由与 bootstrap 的 `environment.apiKey`，`src/host/config.js` 的 `deepseekApiKey`；并修正 6 处过时说明（`envMissing` / `envImpact` / `manualEnvLead` / `envHint` / `dualNeedsTranslation` / `renderFailed`），不再声称“必须 TeX / 必须 API Key”。
- **验证**：`node --check` 三个文件 0；`check-keys` 0（中英成对）；`check-deps` 0；`host-test` 0；全仓 grep `apiKey|API Key|deepseek-key` → 0。
- **风险**：删除了一条受保护路由（当前客户端已无调用点）；旧 `deepseek.json` 保留但不再读取。
- **下一步**：重启后按 `docs/changes/next.md` T-20261201-02 §五 手测；其它仍显过时的说明按同样方式点名后删。

### 2026-12-01 第十九轮结论（函数图象）

- **T-20261201-03 · `plot`（函数图象）**：`src/expr.js`（白名单表达式 → AST 求值，17 个函数、`x/pi/e`、`+ - * / ^`）+ `src/plot.js`（采样、自动 y 范围、跳变/无定义断线、越界裁剪、刻度/网格/零轴/底部图例）+ `spec.js` 的 plot 校验 + 3 张样例 + SKILL/DETAIL 的 plot 速查；`RENDERER_VERSION` 升到 `math-figure/3`。
- **与 DEC-0016 的偏离**：没有用 matplotlib（本机 PyPI 不可达，无法验证 venv），函数图象与另外两类共用内置 SVG + Typst；用户已表示“偏离无所谓”。
- **验证**：9 张样例渲染 + 10 条拒绝用例 + 9 张栅格化 + 工具 9 条全过；真实调用两次出图并入对话；插件重新组合后生效（`application: applied`）。
- **下一步候选**：md2typst/md2tex 插图嵌入（DEC-0016 第 4 条）；极坐标/参数曲线；matplotlib 可选后端；workflow 门控。

### 2026-12-01 第二十轮结论（交接 + 重构立项，功能冻结）

- **交接**：工作区根 `PDF阅读插件-交接-2026-12-01.md`（接手先读；含环境、本窗口四单元、待手测、已知坑）。
- **重构立项（T-20261201-R1，P0，待用户确认 §9）**：计划见 `docs/REFACTOR-PLAN-2026-12.md`。用户指示：项目停一停，先处理逻辑耦合、模块化、按功能梳理、自查可扩展性，并正视反复出现的嵌套问题。**功能冻结**，Phase 0 基线 → Phase 1 Host 解耦 → Phase 2 Client 解耦（需客户端构建步骤）→ Phase 3 归属模型统一 → Phase 4 可扩展性收口。
- **诊断数字**：`client.js` 31 378 行 / 72 个顶层组件 / 224 处静默 `catch {}`；`src/host/routes.js` 4 331 行 / 78 条路由；37 个 localStorage 键、53 个客户端端点；171 个测试脚本；工作树 41 项未提交。
- **已记录的五个耦合**：巨型文件、状态分散（页状态×3、书的归属×5）、树语义分裂（父字段在 Host、树逻辑在 client 三处且不防环）、契约靠约定（路由/键/事件无登记表）、失败静默。
- **待用户拍板**：① 是否允许引入客户端构建步骤（esbuild，Phase 2 前提）；② 书面确认重构期冻结功能；③ 已知缺陷留到 Phase 3；④ 发布节奏（整批完成发 1.7 / Host 完成先发 1.6.2）。
- **下一步**：用户答复后从 Phase 0 开工；未答复前不动代码。

### 2026-12-01 第二十一轮结论（重构 Phase 0 + Phase 1.2/1.4，工作区未提交）

- **Phase 0 基线（T-20261201-R1）**：新增 `scripts/arch-snapshot.mjs`（冻结 98 条路由 + 2 条前缀、locale 1 127/1 125 键、`localStorage` 46 键、客户端端点 84 个）、`scripts/check-routes.mjs`、`test/shelf-tree.test.mjs`、`test/arch/snapshot.json`；59 个 host/静态脚本跑出基线（3 个沙箱红 + 2 个既有断言红，清单见 `docs/changes/next.md` R1）。
- **书架树（T-20261201-R2）**：`src/host/domain/shelf-tree.js` 成为父子/环/深度/重挂的唯一实现，`shelf-groups.js` 改调它；父子环、自指、悬空 parent、超深链在保存时就地修复；61 条测试。
- **Host 路由表（T-20261201-R3）**：4 331 行单个 handler 拆成 `routes/` 下 17 个域模块 + `router.js` + `contracts.js`；`routes.js` 只剩 fence / 409 / 翻译缓存迁移 / `routeContext` / 注册 / 404。路由快照零 diff，`host-test` 输出 134 行逐行一致；`check-routes.mjs` 抓出并修掉 5 处漏传/漏导入（`aiFor`、`answerAiFailure`、`readReadingToolkit`、`installReadingToolkitNow`、`imageBytesOf`）。
- **Phase 1.3 第一批（T-20261201-R5）**：`stores/{shelves,state,pending,links,bookmarks}.js` 迁入并删旧文件；`test/stores.test.mjs` 33 条（版本 / 键 / 原子写无 `.tmp` / 坏文件读默认 / 清洗）；其余 store（questions / blanks / journal / concepts / attachments / annotations / 翻译缓存）待下一单元。
- **Phase 1.5（T-20261201-R6）**：`client.js` 的 `saveShelfGroups` 保存后采用 `POST /shelves` 的答复（Host 修复结果立即生效）；决策见 DEC-0021，两端共用同一份树实现留到 Phase 2 构建后。**客户端改动待用户重启手测**（书架新建/重命名/移入/隐藏/排序/拆分入架）。
- **未做**：`stores/` 剩余域、Phase 2.1 esbuild spike（用户已批准，先出对比报告）。`routes.js` 已压到 121 行（R4），Phase 1 全部完成。
- **用户已拍板（2026-12-01）**：① Phase 2 允许引入 esbuild 构建步骤，**先做 spike 对比**；② 接受三条守门测试并写进 `AGENTS.md`（已落盘：§3 记忆清单 + §4 验证命令）；③ 先不发布，等用户手测。
- **下一步**：`routes/context.js` + `domain/thumbnails.js` 收掉 `routes.js` 剩余共享机制 → Phase 1.3 `stores/` → 客户端薄封装；然后是 Phase 2.1 构建 spike。

### 2026-12-01 第二十二轮结论（Phase 2.1 构建 spike，工作区未提交）

- **T-20261201-R7 · esbuild 构建 spike**：`scripts/build-client.mjs`（CJS 打包 → 内联进 `window.__ModuleLoader__.load` 外壳，factory 返回入口 default export）、`scripts/spike/client-entry.js`（import 真实的 `domain/shelf-tree.js`）、`test/client-build.test.mjs`（10 条 + 沙箱 SKIP 1 条）、报告 `docs/client-build-spike-2026-12-01.md`。
- **结论**：构建链跑通；真实模块穿过外壳可用；外部 react 经 factory 的 `require` 解析；全量 31 378 行打包 **198 ms / 1 365 137 B**（源 1 604 710 B）；`client.js` 未改。
- **顺带发现（既有 bug，未修）**：中/英字符串表各 3 处重复键（`splitFailed` / `aiPromptTitle` / `storageAttachments` / `storageImageCache`），后者静默覆盖前者；建议单开单元修，不混进重构。
- **待用户拍板**：是否把 `client.js` 改为构建产物（Phase 2.2 第一刀：`src/client/entry.js` 原样承接 factory 主体，产物与手写版做页面级对比）。
- **未做**：`stores/` 剩余域；页面级截图对比（沙箱起不了浏览器）。

### 2026-12-01 第二十三轮结论（Phase 2.2 第一刀，工作区未提交）

- **T-20261201-R8 · client.js 改为构建产物**：源 `src/client/entry.js`（factory 主体原样搬入、`export default` 插件描述符、保留原缩进）；`scripts/build-client.mjs` 加 `--entry` 与 sha256 构建戳；`package.json` 加 `build:client`；产物 1 421 234 B（-11.4%）。
- **验证**：产物按 DSH 方式装载成功；`test/client-build.test.mjs` 12 条（含防陈旧 sha256）；81 个 host/静态脚本只剩 6 个既有红项；`arch-snapshot`/`check-routes`/两个 test/`host-test` 全绿。
- **配套**：34 个静态测试与 `arch-snapshot` 改为扫 `src/client/entry.js`（产物被 esbuild 重排，扫它会产生假契约变更）。
- **待用户手测**（客户端改动，需重启）：启动、书架、阅读器四种模式、设置、导入导出。
- **下一步**：Phase 2.2 按 `shared → shelf → reader → settings → …` 拆；每刀 `npm run build:client` + 截图对比 + 体积记录。

### 2026-12-01 第二十四轮结论（Phase 1.3 完成，工作区未提交）

- **T-20261201-R9 · 其余六个存储进 `stores/`**：`questions` / `blanks` / `journal` / `concepts` / `attachments` / `annotations` 迁入 `src/host/stores/`，旧文件删除，头注释补 on-disk schema；导入点更新 `concept-tool.js` 与 `routes/{notes,annotations,attachments}.js`；`test/stores.test.mjs` 扩到 **50 条**。
- **Phase 1.3 完成**：`stores/` 共 11 个模块，`src/host/` 根目录不再有存储实现。
- **验证**：`stores` 50 条 0；`arch-snapshot`/`check-routes`/`shelf-tree`/`client-build` 全 0；`host-test` 134 行逐行一致；81 个脚本只剩 6 个既有红项。
- **未做**：客户端仍在等用户手测 R8 的构建产物；Phase 2.2 功能拆分未开始。
- **下一步**：等手测结论后拆 `shared/`；否则先做只读的拆分准备（拼源助手、模块边界草图）。

### 2026-12-01 第二十五轮结论（拆分准备 + STORES 登记表，工作区未提交）

- **T-20261201-R10**：新增 `scripts/client-source.mjs`（读整个 `src/client/**`，`arch-snapshot` 与 34 个仓库外静态测试改用；拆分后不会因文件变多而误报）；新增拆分蓝图 `docs/client-split-plan-2026-12.md`（31 377 行 / 72 组件的区域与目标目录、顺序、每刀动作、难点）；新增 `src/host/stores/registry.js`（`STORES` 11 条 + `stores.test.mjs` 54 条，登记表与目录双向校验）。
- **验证**：`stores` 54 条 0；`arch-snapshot`/`check-routes`/`shelf-tree`/`client-build` 全 0；`host-test` 134 行逐行一致；81 个脚本只剩 6 个既有红项。
- **未做**：Phase 2.2 的功能拆分仍未开始——等用户手测 R8 的构建产物。
- **下一步**：手测通过后按蓝图第一刀 `shared/`（`request`/端点常量、存储键表、事件名、几何、词典）。

### 2026-12-01 第二十六轮结论（用户报障：PDF 包导出 EPERM，已修）

- **T-20261201-B1 · 打包时的符号链接 EPERM**：`fs.cp` 默认保留链接，用户书库 `分片/` 是指向 `D:\各种课本\…拆分后常用课本` 的目录符号链接 → 暂存目录里重建链接时 Windows 无权限 `EPERM`。修法：`library-export.js` 与 `backup.js` 的四处 `cp` 都加 `dereference: true`（跟随链接、把真实 PDF 打进包）。
- **验证**：新增 `test/symlink-pack.test.mjs`（普通目录 4 条通过；符号链接场景沙箱 `SKIP`，普通 Windows 配置会真跑）；`library-export` / 4 个 `backup-*` 测试全 0；`host-test` 134 行逐行一致；`arch-snapshot` / `check-routes` / `stores` 全 0。
- **待用户复测**：重启 DSH 后重试一次"PDF 打包"。
- **注意**：跟随链接会把链接指向的真实目录完整打包（包会变大），这是打包的预期语义；如需"跳过外链"要另立需求。

### 2026-12-01 第二十七轮结论（Phase 2.2 第 1–4 刀，工作区未提交）

- **T-20261201-G1 · 构建链**：`scripts/build-client.mjs` 在 JS API 撞到沙箱 `spawn EPERM` 时自动回退到 esbuild 二进制（`stdio: 'inherit'`），`npm run build:client` 在沙箱里也能跑；构建戳从"只哈希 `entry.js`"改成 `clientSourceHash()`（整个 `src/client/**`），拆分后改子模块也会被 `test/client-build` 抓到。产物重新生成：1 421 234 → **1 377 963 B**（-3.0%，ASCII 转义改 UTF-8，运行期字符串相同）。
- **T-20261201-S1 · `shared/` 六模块**：`react.js` / `locale.js`（zh 1 127 + en 1 125 键 + `format` / `useT` / `bindLocale`）/ `api.js`（`request` / `errorText` / 端点前缀）/ `storage-keys.js`（32 个键）/ `events.js`（7 个事件名，其中三个原先是字面量）/ `geometry.js`（9 个纯几何声明）。`entry.js` **31 377 → 28 863 行**。
- **验证**：`arch-snapshot` 零 diff（98/2/1127/1125/46/84）；59 个仓库外脚本 **0 delta**（新增 `.dsh-scratch/run-baseline.mjs` 做退出码比对）；`host-test` 134 行逐行一致；`client-build` 16 条 0（esbuild 那步不再 SKIP）；产物装载探针与 `locale` 活绑定探针均通过。
- **T-20261201-S2 · 书架视图逻辑**：`features/shelf/view.js`（628 行）——`shelfView` / 树编辑 / 顶卡顺序 / whole·loose 开关等 **21 个纯数据声明**整块搬入（`closure.mjs` 证实无外部依赖）；`entry.js` → 28 290 行。四条孤儿注释同时归位到 `storage-keys.js` 的键上。
- **T-20261201-S3 · 宿主原语桥 + Kit + 诊断环**：`shared/host-ui.js`（94 行）、`shared/kit.js`（273 行，KitButton/Input/Modal/Select）、`shared/trace.js`（45 行）；`entry.js` → 27 931 行。踩坑一处：两个模块只 import 了 hook 别名，`React.forwardRef` 在产物里 `ReferenceError`，`node --check`/构建都不报——靠 `.dsh-scratch/probe/load-client.mjs` 装载探针抓到，补 `import React from 'react'` 后修复。**以后每刀必须跑装载探针**。
- **T-20261201-S4 · 封面**：`features/shelf/cover.js`（1 095 行，`CoverView` + 43 个封面声明）、`shared/pdfjs.js`（58 行）、`shared/books.js`（31 行）；`coverLibraryId` 的赋值改为 `setCoverLibrary()`；`entry.js` → **26 868 行**。新增仓库外工具 `cut-move` / `closure` / `uses` / `deps` / `run-baseline`，下一刀可复用。
- **验证**（S1 之后每一刀都跑）：`arch-snapshot` 零 diff（98/2/1127/1125/46/84）；59 个仓库外脚本 **0 delta**；`host-test` 134 行逐行一致；`client-build` 16 条 0；`cover-*` / `shelf-*` / `u1-*` / `split-*` 相关脚本逐条绿；产物 1 379 688 B（R8 的 -3.0%）。
- **配了 3 个测试改动**（断言不变、只改抓取点）：`journal-ui-test` / `study-clock-ui-test` 的事件字面量改常量名；`cover-recipe-cache-test` 的切片改为"键所在行 + 剩余段"。
- **已知陈旧（非本轮回归）**：`paper-invert` / `highlight-pen` / `paper-enhance` / `ink-gestures` / `column-ink` / `u2-drag-test` / `split-entries-test` 等直接对 `client.js` 逐字断言的脚本，自 R8 产物化起就红（引号、`const`→`var`、重排），不在 59 脚本基线内，已用 C0 之前的产物逐一复核过"不是本轮引入"；后续批量改用 `clientSource()`。
- **待用户手测**（客户端改动，需重启）：启动、书架（封面/合集卡/切书库）、阅读器四种模式、设置、导入导出。
- **下一步**：`features/shelf` 的组件（`Shelf` / `BookCard` / `CollectionCard` / `StudyHeatmapCard` / `ShelfNameDialog` / `ShelfPickDialog`；`LibrariesPage` 因依赖 env UI 与 `SplitStart` 可稍后）→ `features/reader` → `features/settings` → 其余 feature → `WorkbenchPage` 最后。

### 2026-12-01 第二十八轮结论（用户报告 `SHELF_TOP_PREFIX is not defined`，已修 + 新增模块守门）

- **用户报告**：重启后打开书架报 `SHELF_TOP_PREFIX is not defined`。
- **根因**：S2 搬到 `features/shelf/view.js` 的 `readShelfTop`/`writeShelfTop` 等漏了 `storage-keys.js` 的 import（`SHELF_TOP_PREFIX`、`SHELF_ADD_PDF_PREFIX`、`WHOLE_ALWAYS_PREFIX`、`HEATMAP_LABEL_KEY` 成自由变量）。同批查出 `shared/kit.js` 的 `format` 也没 import——打开弹窗会 `format is not defined`（用户尚未触发）。
- **为什么没被抓住**：`node --check` 只解析、esbuild 不查自由变量、装载探针只跑模块初始化。**这是 ESM 拆分的系统性问题，不是一次性笔误**。
- **修法**：view.js 补 storage-keys import；kit.js 补 `format` import。
- **新增守门**（仓库内）：
  - `scripts/check-client-modules.mjs`：跨模块自由变量检查（剥注释/字符串、按 0/4 空格顶层声明判归属、排除属性访问与局部声明，另查 `React.` 无 import）；
  - `test/client-modules.test.mjs` 9 条：静态检查 + 两条反向对照 + **运行时探针**（打包一个 import `features/shelf/view.js` 的入口并真的调用 `shelfView`/`writeShelfTop`/`readShelfTop`）。
- **验证**：两条新命令 0；`client-build` 16 条 0；`arch-snapshot` 零 diff；59 脚本 0 delta；`host-test` 134 行一致。
- **待用户确认**：是否把 `node test\client-modules.test.mjs` 写进 `AGENTS.md` §4（协议变更需用户点头，本轮未改）。
- **待用户手测**：重启后打开书架、拖动顶卡、切 whole/loose、打开任意弹窗。

### 2026-12-01 第二十九轮结论（书架组件 + 热力 + 感悟拆完，工作区未提交）

- **T-20261201-S5 · 书架组件**：`features/shelf/shelf.js`（772 行：`Shelf` / `BookCard` / `CollectionCard` / `ShelfNameDialog` / `ShelfPickDialog`）、`features/heatmap/card.js`（133 行：`StudyHeatmapCard`）、`shared/heat.js`（54 行：`heatLevel` / `heatColor` / `heatDateKey`，卡片/年历/感悟共用）。`entry.js` → 25 982 行。
- **T-20261201-S6 · 年历**：`features/heatmap/dialog.js`（270 行，`HeatmapDialog`），依赖 `request` / 共享 heat / Kit / locale / `JournalEditor`。`entry.js` → 25 735 行。
- **T-20261201-S7 · 感悟**：`features/journal/journal.js`（223 行：`JournalEditor`、`JournalBridge`、三个 Markdown 纯函数）。`entry.js` → **25 543 行**。
- **守门又抓到两处漏 import**：`Shelf` → `StudyHeatmapCard`（跨模块渲染）、`HeatmapDialog` → `JournalEditor`（点某天开感悟）；`check-client-modules` 当场报出，补 import 后清零。B2 的守门在真实拆分里立刻回本。
- **验证**：`check-client-modules` 0（21 个文件）；`client-modules.test` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 零 diff；59 脚本 **0 delta**；装载探针 `plugin ok`；产物 1 378 906 B。
- **数字**：`entry.js` 31 377 → **25 543（-18.6%）**；`shared/` 12 个模块；`features/` 有 shelf(view/cover/shelf)、heatmap(card/dialog)、journal。
- **未做**：`LibrariesPage`（依赖 env UI 与 `SplitStart`，随 env feature 搬）、`features/reader`、`features/settings`、其余 feature、`WorkbenchPage`。
- **待用户手测**（客户端改动，需重启）：书架网格/合集卡/拖拽/两个小弹窗/热力卡与年历、年历里点某天开感悟、番茄钟胶囊开感悟。
- **下一步**：`features/reader`（`ReaderView` 先整体搬再拆）或 `features/settings`（8 页签 + `SETTINGS_TABS` 登记表）。

### 2026-12-01 第三十轮结论（环境面板 + 书库首页拆完，书架域收口，工作区未提交）

- **T-20261201-S8 · 环境面板**：`features/env/env.js`（`EnvGuide` / `EngineRow` / `PipPackagesRow` / `ToolkitRow` / `EnvLights` / `useEngineStatus` / `useToolkitStatus` / `toolkitProgressText`）、`shared/links.js`（`GITHUB_URL` / `TEXLIVE_URL` / `PYTHON_URL`）。`entry.js` → 25 181 行。
- **T-20261201-S9 · 书库首页 + 拆分起点**：`features/shelf/libraries.js`（`LibrariesPage` + 独占的 `PixelWhale`、`formatBytes`）、`features/split/start.js`（`SplitStart` + `wholeBooksOf`）。`entry.js` → **24 726 行（相对 R8 起点 -21.2%）**；产物 1 379 249 B。
- **验证**：`check-client-modules` 0（25 个文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 零 diff；59 脚本 **0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（9 个模块 require react）。
- **书架域收口**：`features/shelf/` 四个模块（view / cover / shelf / libraries）+ `features/heatmap` + `features/split/start` 完成；`shared/` 13 个模块；共 23 个源文件、7 432 行模块代码。
- **未做**：`ReaderView` 与阅读器组件群（`PdfViewer` / `ContinuousView` / `SidePdfView` / `ReaderPage` / `InkMarks` / `ColumnInk` / `MaskBoxes` / `PreviewPane` 等）、`SettingsDialog`（8 页签）、`WorkbenchPage`（4.4k）、sessions / translation / artifacts / attachments / questions / blanks / concepts。
- **待用户手测**（客户端改动，需重启）：书库首页（引擎/工具包灯、环境引导、新建库）、导入页的"开始拆分"。
- **下一步**：`features/settings`（8 页签 + `SETTINGS_TABS` 登记表）或 `features/reader`（先整体搬再拆，closure 约 335 个声明，需分组成若干刀）。

### 2026-12-01 第三十一轮结论（纸面反色/产物/会话类型表拆出，工作区未提交）

- **T-20261201-S11**：`shared/paper.js`（`PaperInvertContext` / `usePaperInvert` / `PaperInvertProvider`）、`shared/format.js`（`formatSize` / `formatDate`）、`features/artifacts/artifacts.js`（`ChapterArtifacts` / `PreviewPane` / `MAX_PREVIEW_LINES` / `artifactBadge`）、`shared/session-modes.js`（`MODES` / `GENERAL_MODE` / `ALL_MODES` / `SESSION_TYPES` / `sessionModesFor` / `TITLE_MODE` / `SESSION_TIERS`）。`entry.js` 24 726 → **24 337 行**；模块 27 个 / 7 916 行；产物 1 379 589 B。
- **工具修复**：`cut-move.mjs` 的声明边界改成"累计括号 + 行尾运算符 + 下一行续行符"判断——三元表达式 `const X = cond ? a : b` 之前会被截断（本轮实际踩到并修好）。
- **验证**：`check-client-modules` 0（29 文件）；`client-build` 16 条 0；`arch-snapshot` 零 diff；59 脚本 **0 delta**；装载探针 `plugin ok`。
- **未做**：`features/reader`、`features/settings`、`WorkbenchPage`、sessions/translation/questions/blanks/concepts 等域。
- **待用户手测**（客户端改动，需重启）：阅读器纸面反色、章节产物列表与预览、会话面板。
- **下一步**：`features/settings`（8 页签 + `SETTINGS_TABS`）或 `features/reader`（约 335 声明，分组搬）。

### 2026-12-01 第三十二轮结论（视图总线/注解同步/时间格式/问题域拆出，工作区未提交）

- **T-20261201-S12**：`shared/viewer-bus.js`（9 个视图状态声明）、`features/reader/sync.js`（9 个注解镜像声明 + `localChapterPages`）、`shared/format.js` 追加 `formatTime`、`features/questions/questions.js`（8 个问题域声明）。`entry.js` 24 337 → **23 731 行**；模块 30 个；产物 1 379 729 B。
- **测试修正**：`page-store-test` 的切片改为「bus 模块 + entry 页写入函数 + `JUMP_WINDOW_MS`」，7 条断言仍全过。
- **快照**：`localStorageKeys` 有两条变量实参的扫描伪项随搬移变化，已核对真实 `pdfdesk:*` **38 条完全一致**后 `--write`；其余段零 diff。
- **验证**：`check-client-modules` 0（32 文件）；`client-build` 16 条 0；`shelf-tree`/`stores`/`symlink-pack`/`check-routes` 0；59 脚本 **0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`。
- **未做**：阅读器组件本体、`SettingsDialog`、`WorkbenchPage`、sessions/translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：阅读器翻页/滚动联动与右栏同步、问题标记与列表、章节产物、会话时间显示。
- **下一步**：`features/settings`（8 页签 + `SETTINGS_TABS`）或按组搬阅读器组件（`ReaderView` 闭包约 300+ 声明，需分组）。

### 2026-12-01 第三十三轮结论（设置存取层拆出，工作区未提交）

- **T-20261201-S13**：`features/settings/prefs.js`（约 600 行，40 个设置存取声明）：快捷键、`SHORTCUT_ACTIONS`/`KEY_LABELS`、页面缓存上限、导入拆分、AI 模式与 AI 选择、笔记样式提示词、`readPrefBool`/`isPortableSetting`、小赖字体、纸面模式、工作流、`IMPORT_SPLIT_CHOICES`；`shared/note-style.js`（`DEFAULT_STYLE`，被存取层与笔记编辑器共用）。`entry.js` 23 731 → **23 174 行**；模块 32 个；产物 1 380 262 B。
- **验证**：`check-client-modules` 0（34 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；快照 local 段零 diff。
- **未做**：`SettingsDialog` 本体（下一刀只剩渲染与 8 页签）、阅读器组件群、`WorkbenchPage`、sessions/translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：设置里的快捷键、AI、纸张反色、工作流、笔记样式与字体状态；阅读器与问题（上一轮改的）一并复核。
- **下一步**：`features/settings/dialog.js`（需要先有 `features/sessions` 的会话工具与 `clientContext` 访问器）或直接按组搬阅读器组件。

### 2026-12-01 第三十四轮结论（设置对话框搬完，工作区未提交）

- **T-20261201-S14**：`shared/plugin-context.js`（`clientContext` 改成 `setClientContext`，`apply` 一行替换）、`features/sessions/state.js`（12 个会话工具）、`features/questions/questions.js` 追加 `saveChapterQuestions`/`bumpQuestionRev`、`features/settings/dialog.js`（`SettingsDialog` 8 页签）、`features/ink/pressure.js`（`PressurePad`）。`entry.js` 23 174 → **21 246 行**；模块 36 个；产物 1 380 387 B。
- **守门再次生效**：搬 `SettingsDialog` 时 `check-client-modules` 抓到它还渲染 `PressurePad`（仍在 entry），于是顺手拆出 `features/ink/pressure.js`。
- **验证**：`check-client-modules` 0（38 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`。
- **未做**：阅读器组件群（`ReaderView`/`PdfViewer`/`ContinuousView`/`SidePdfView`/`InkMarks`/`ColumnInk`/`MaskBoxes`/`NoteEditor`/`OverlayTextLayer` 等）、`WorkbenchPage`、translation/blanks/concepts 域。
- **待用户手测**（客户端改动，需重启）：**设置 8 个页签全部**、会话面板、问题列表与标记、阅读器与右栏联动。
- **下一步**：按组搬阅读器（先 `features/reader/` 的页面基础与工具条，再叠加层/侧栏），最后 `WorkbenchPage`。

### 2026-12-01 第三十五轮结论（墨迹渲染核心拆出，工作区未提交）

- **T-20261201-S15**：`features/ink/marks.js`（约 1 020 行：`InkMarks`/`StaticInk`/`ShapeMark` + 墨色、字体、rough.js 懒加载与草图路径等 14 个声明）、`features/ink/translate.js`（`translateEntry`）。`entry.js` 21 246 → **20 825 行**；模块 38 个；产物 1 380 645 B。
- **接线修复**：`roughLib` 是懒加载的可变模块状态，entry 侧加载函数赋值 → 改为 `setRoughLib()`（构建拦住 `Cannot assign to import`）。
- **验证**：`check-client-modules` 0（40 文件）；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- **未做**：`ColumnInk`/`MaskBoxes`/`NoteEditor`/`PressurePad`(已拆)/`OverlayTextLayer`/`EnhanceDefs`/`PdfViewer`/`ContinuousView`/`SidePdfView`/`ReaderView`/`ReaderPage`、`WorkbenchPage`、translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：墨迹全路径（笔/荧光笔/形状/文字/橡皮/反色墨色）、设置页、会话、问题、阅读器与右栏联动。
- **下一步**：继续按组搬阅读器（叠加层与侧栏），最后 `WorkbenchPage`。

### 2026-12-01 第三十六轮结论（纸面增强拆出，工作区未提交）

- **T-20261201-S16**：`features/reader/enhance.js`（约 430 行：`EnhanceDefs`、级数/曲线常量、`normalizeEnhance`/`enhActive`/`enhanceTransfer`、按章读写与 `useChapterEnhance` 广播）。`entry.js` 20 825 → **20 654 行**；模块 41 个；产物 1 380 399 B。
- **验证**：`check-client-modules` 0（41 文件）；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- **未做**：`MaskBoxes`/`OverlayTextLayer`/`ColumnInk`/`NoteEditor`/`PdfViewer`/`ContinuousView`/`SidePdfView`/`ReaderPage`/`ReaderView`、`WorkbenchPage`、translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：纸面增强四级切换、墨迹全路径、设置页。
- **下一步**：叠加层（`MaskBoxes`/`OverlayTextLayer`）→ 侧栏 → 阅读器主体 → `WorkbenchPage`。

### 2026-12-01 第三十七轮结论（壳层小件拆出，工作区未提交）

- **T-20261201-S17**：`features/shell/chrome.js`（`DeskIcon` + `TransientHint`）。`entry.js` 20 654 → **20 597 行**；模块 42 个；产物 1 380 739 B。
- **验证**：`check-client-modules` 0；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- **未做**：叠加层（`MaskBoxes`/`OverlayTextLayer`）、侧栏（`SidePdfView`/`SideTitle`）、阅读器主体（`PdfViewer`/`ContinuousView`/`ReaderPage`/`ReaderView`）、`WorkbenchPage`、translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：侧栏入口、提示 toast、纸面增强、墨迹、设置。
- **下一步**：叠加层 → 侧栏 → 阅读器主体 → `WorkbenchPage`。

### 2026-12-01 第三十八轮结论（遮罩框拆出，工作区未提交）

- **T-20261201-S18**：`features/reader/masks.js`（`MaskBoxes`）、`features/reader/mask-handles.js`（`MASK_HANDLES`）、`features/reader/icons.js`（`annotIcon`）。`entry.js` 20 597 → **20 359 行**；模块 45 个；产物 1 380 884 B。
- **验证**：`check-client-modules` 0；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- **未做**：`OverlayTextLayer`/`ColumnInk`/`NoteEditor`/`PdfViewer`/`ContinuousView`/`SidePdfView`/`ReaderPage`/`ReaderView`、`WorkbenchPage`、translation/blanks/concepts。
- **待用户手测**（客户端改动，需重启）：遮罩框交互、工具条图标、纸面增强、墨迹、设置。
- **下一步**：`OverlayTextLayer`（叠加层，含 KaTeX/块几何）→ 侧栏 → 阅读器主体 → `WorkbenchPage`。

### 2026-12-01 第三十九轮结论（叠加层、页与画布、墨迹控件拆出，工作区未提交）

- **T-20261201-S19**：`features/reader/overlay.js`（338 行：`OverlayTextLayer` + KaTeX 懒加载 + 块几何/排版，共 16 个声明）。`entry.js` 20 359 → **20 053 行**；模块 46 个。
- **T-20261201-S20**：`features/reader/page.js`（230 行：`paintPageCanvas` / `pageHeightCache` / `ReaderPage` / `BlockOverlay`）、`features/reader/view.js`（802 行：`PdfViewer` / `ContinuousView` / `PlaneBounds` / plane 存取 / `usePlaneMargins`）。`entry.js` → **19 075 行**；模块 48 个。
- **T-20261201-S21**：`features/ink/controls.js`（769 行：调色板与常量、`applyNote`、`NoteStyleControls` / `PenStyleControls` / `NoteStyleMenu`、`NoteEditor`、`ColumnInk`）。`entry.js` → **18 343 行**；模块 49 个；产物 **1 381 125 B**。
- **工具修复**：新增 `.dsh-scratch/mask.mjs`（同长掩码：字面量/注释内部换成空格、保留定界符），`cut-move.mjs` 与 `closure.mjs` 改读掩码源码。此前字符串/模板/正则里的括号会被当成代码括号，声明边界一路吞到下一个声明（`loadKatex` 里的 `/url\(fonts\//`、`OVERLAY_MATH` 结尾的 `/`），`closure.mjs` 也因此在整个 `entry.js` 后半段找不到声明。
- **守门生效**：搬完 `page.js` / `view.js` 后 `check-client-modules` 立刻抓到 entry 仍在用 `readPlaneMargins` / `planeMarginListeners`（`usePlaneMargins` 还留在 entry）→ 该 hook 属于 plane 域，随存储与广播一并挪进 `view.js`。
- **验证**（每刀都跑）：`check-client-modules` 0（49 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`（15 个模块 require react）；`check-keys` / `check-deps` / `check-docs` / `change-record-test` 0。
- **未做**：`ReaderView`（3 544 行，闭包 107 个声明）、`SidePdfView`（2 202 行）、`SideTitle`（7 行）、阅读器其余小件、`WorkbenchPage`（约 4.4k）、translation/blanks/concepts、Phase 3/4。
- **待用户手测**（客户端改动，需重启）：译文叠加层（缩放/翻页/遮罩拖动/公式与脚注）、单页/连续/双语/叠加四种视图、平面边与 `+` 把手在阅读器与右栏同步、墨迹样式面板与文本备注、双语列墨迹。
- **下一步**：先测本轮；再按 `client-split-plan` §3 继续——先搬 `SideTitle`、会话对话框、`DiagPanel`/`FallbackMenu` 这类小件压低 `ReaderView` 的闭包，再搬 `ReaderView`；`SidePdfView` 要等它依赖的阅读器件都就位，避免 entry ↔ module 循环 import。

### 2026-12-01 第四十轮结论（空白纸、会话对话框、右栏地址、页码状态拆出，工作区未提交）

- **T-20261201-S22**：`features/blanks/blanks.js`（742 行：`BlankView` / `ChapterBlanks` / `BLANK_HISTORY_LIMIT` / `readNoteFont` / `writeNoteFont` / `defaultNoteStyle` / `SHAPE_TOOLS` / `createInkGestures`）。`entry.js` 18 343 → **17 643 行**；模块 50 个。异味：手势工厂与字体存取暂随空白纸，待拆 `features/ink` / `shared/note-style.js` 时归位（模块头已写明）。
- **T-20261201-S23**：`features/sessions/dialogs.js`（567 行：`ChapterSessions` / `SessionGroupMenu` / `SessionPicker` / `DigestDialog` / `BookmarkDialog` / `PrintDialog`）。`entry.js` → **17 109 行**；模块 51 个。
- **T-20261201-S24**：`shared/side-panel.js`（90 行：右栏 tab/地址/menu family/`sideTarget`）+ `features/reader/chrome.js`（168 行：`useDiag` / `DiagPanel` / `FallbackMenu` / `SideTitle` / 纸面图标 / 工具标签）。`entry.js` → **16 929 行**；模块 53 个。
- **T-20261201-S25**：`features/reader/state.js`（211 行：`setChapterPage` / `reportChapterPage` / `setChapterCount` / `clampChapterPage` / `useChapterView` / 页草稿 / 页码存取）。`entry.js` → **16 751 行**；模块 54 个；产物 **1 381 578 B**。
- **构建抓到一类守门抓不到的回归**：`sideTabsReady` / `sideMenuReady` 是可变模块状态，搬走后 entry 的赋值变成给 import 赋值，esbuild 报 `Cannot assign to import`；`check-client-modules` 只查"用了没导入"，查不到这种。按 S15 的 `setRoughLib` 先例加 setter。**结论：每刀必须 rebuild，不能只跑静态守门。**
- **验证**（每刀）：`check-client-modules` 0（54 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`（16 个模块 require react）；`check-keys` / `check-deps` 0。
- **闭包进展**：`ReaderView` 107 → **63**；`SidePdfView` 90 → **69**；`WorkbenchPage` 145 → **117**。
- **未做**：`ReaderView`（3 544 行）、`SidePdfView`（2 202 行）、`ChapterRow` / `BookSheet` / `Diagnostics` / `AttachmentPreview` / `ConceptAction`、split 域（`SplitDialog` 474 + `BookImportWizard` 237 + 缩略图 + `SplitResultDialog`）、translation facts（需连同 `chapterKey` / `chapterPdfUrl` 一起搬）、`WorkbenchPage`、Phase 3/4。
- **待用户手测**（客户端改动，需重启）：空白纸全流程、会话面板/选择器/摘要/书签/打印、右栏标签与右键菜单、诊断面板、翻页与页码同步（含离开再回来的页码记忆与页草稿）。
- **下一步**：先搬 split 域与 `ChapterRow`/`BookSheet`/`Diagnostics`/`AttachmentPreview`/`ConceptAction`（闭包都是 1–9，安全），把 `ReaderView` 闭包压到 40 以下再整体搬；`SidePdfView` 最后。

### 2026-12-01 第四十一轮结论（拆分域、诊断、笔迹/问题编辑状态、概念与译文拆出，工作区未提交）

- **T-20261201-S26**：`shared/chapter.js`（37：`chapterKey` / `chapterPdfUrl`）+ `features/split/thumbs.js`（62）+ `features/split/dialog.js`（743：`SplitDialog` / `SplitPagePreview` / `SplitResultDialog` / 结果选择）。`entry.js` 16 751 → **15 970 行**；模块 57 个。
- **T-20261201-S27**：`features/split/import-wizard.js`（256：`BookImportWizard`）+ `features/env/diagnostics.js`（510：`ChapterRow` / `BookSheet` / `Diagnostics` / `AttachmentPreview` / `attachmentKindOf` / `sessionCount`）。`entry.js` → **15 249 行**；模块 59 个。
- **T-20261201-S28**：`shared/edit-kind.js`（23）+ `features/ink/state.js`（384：注解仓 + 撤销栈 + `useInkEditorState`）+ `features/questions/history.js`（151：问题撤销栈与提交）。`entry.js` → **14 775 行**；模块 62 个。搬完 `ReaderView` 闭包 63 → **39**。
- **T-20261201-S29**：`features/translation/facts.js`（280）+ `features/concepts/concepts.js`（107）+ `features/split/books.js`（98）。`entry.js` → **14 372 行**；模块 65 个；产物 **1 382 196 B**。
- **顺序命中**：译文事实那一簇原先卡在 `chapterKey` / `chapterPdfUrl`（S26 提到 `shared/chapter.js` 才能整簇搬），`SplitDialog` 也靠这一步才不依赖 entry——**先把被多处引用的小 helper 提到 shared，再搬它上面那一簇**，这轮两次验证了这个顺序。
- **验证**（每刀）：`check-client-modules` 0（65 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`（17 个模块 require react）；`check-keys` / `check-deps` 0。
- **闭包进展**：`ReaderView` 107 → **39**；`SidePdfView` 90 → **46**；`WorkbenchPage` 145 → **93**。
- **未做**：`ReaderView`（3 544 行）、`SidePdfView`（2 202 行）、`WorkbenchPage`（约 4.3k）、插件注册（`apply` / `registerSidePreview` / `CSS`）、`InkMarks` 之外的零散 helper（`roughReady` / `offPageExtent` / `maskPageImage` / `boxesIntersect` / `entryBounds` / `forwardWheel` / `useHighlightWidth` / `readOverlayReflow` 等）、Phase 3/4。
- **待用户手测**（客户端改动，需重启）：拆分对话框与结果对话框、导入向导、诊断面板、笔迹与问题撤销（交替编辑不串栈）、译文状态在主阅读器与右栏一致、概念动作、拆分后书的归属。
- **下一步**：`ReaderView` 闭包已到 39，可以先搬它（`features/reader/reader.js`）：剩下的闭包多是小的 helper（`maskPageImage` / `entryBounds` / `boxesIntersect` / `offPageExtent` / `forwardWheel` / `roughReady` 等），可先归到 `shared/geometry.js` 或 `features/reader/page.js`；然后 `SidePdfView`；最后 `WorkbenchPage` 与注册。

### 2026-12-01 第四十二轮结论（阅读器主体与右栏预览搬出，工作区未提交）

- **T-20261201-S30**：阅读器依赖收口 8 个小模块（`features/questions/ids.js` 36、`shared/documents.js` 117、`shared/desk.js` 21、`features/settings/shortcuts.js` 53、`features/ink/rough.js` 15、`features/reader/geometry.js` 140、`features/reader/overlay-state.js` 62、`features/settings/highlight.js` 79）。`entry.js` 14 372 → **13 986 行**；模块 73 个。搬完 `ReaderView` 闭包 **25 → 1**。
- **T-20261201-S31**：`features/reader/reader.js`（3 606 行：`ReaderView` 整体——四种视图、工具条、会话面板、全部标记层）。`entry.js` → **10 436 行**；模块 74 个。**本窗口风险最大的一刀。**
- **T-20261201-S32**：`features/sessions/host.js`（195：工作区服务/归档/右栏 panel 请求）+ `features/settings/mode.js`（43）+ `features/questions/inject.js`（157）。`entry.js` → **10 139 行**；模块 77 个。
- **T-20261201-S33**：`features/reader/side.js`（2 263 行：`SidePdfView` 整体）。`entry.js` → **7 929 行**；模块 78 个；产物 **1 383 098 B**。
- **构建第三次抓到可变模块状态**：`pendingDeskOpen` / `pendingDeskSession` 是 `let`，`registerSidePreview` 里还有赋值 → `Cannot assign to import`；加 `setPendingDeskOpen` / `setPendingDeskSession`。到目前第 3、4 个同类（`roughLib`、`sideTabsReady`/`sideMenuReady`）——**这条已经写进交接页的固定流程：每刀 rebuild**。
- **验证**（每刀）：`check-client-modules` 0（78 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`（19 个模块 require react）；`check-keys` / `check-deps` 0。
- **剩余**（`entry.js` 52 个声明 / 5 258 行）：`WorkbenchPage` 4 288、`registerSidePreview` 71、`apply` 70、`PageBoundary` 52、`EnvPrompt` / `WorkspacePrompt`、`buildSessionIndex` 134、`parsePageBlocks` 106、`createSessionId` 33、`renameSession` 25、`splitSessionReusable` 23、`shelfCreateFromSelection` 23、`readStoredSplitSession` 20 等零散 helper。
- **待用户手测**（客户端改动，需重启）：**阅读器全路径**（四种视图、翻页/跳页/滚动联动、工具条与撤销、会话面板、问题与墨迹、遮罩、译文与叠加层、纸面反色/增强、快捷键）与**右栏预览**（翻页、与主阅读器页码同步、笔迹与问题、译文与遮罩、菜单动作）。
- **下一步**：先搬零散 helper（会话/书架/解析/边界组）→ `WorkbenchPage` → `apply` / `registerSidePreview` / `PageBoundary` → `entry.js` 只剩 `__ModuleLoader__` 外壳。

### 2026-12-01 第四十三轮结论（Phase 2.2 收尾：entry.js 只剩 27 行外壳，工作区未提交）

- **T-20261201-S34**：零散 helper 收口 8 个模块（`features/sessions/index.js` 435、`features/split/session.js` 150、`features/reader/view-prefs.js` 103、`features/questions/brief.js` 81、`features/reader/chapter-data.js` 79、`features/env/seen.js` 41、`features/shelf/selection.js` 44、`features/reader/blocks.js` 125）。`entry.js` 7 929 → **7 045 行**；模块 86 个。依赖修正：`readHostSessionOptIn` / `sameDirectory` 造成两模块互引，改成单向。
- **T-20261201-S35**：`app/theme.js`（1 719：`CSS`）+ `app/boundary.js`（74：`PageBoundary`）+ `app/workbench.js`（4 371：`WorkbenchPage` / `WorkbenchRoot`）+ `features/env/prompts.js`（146）+ `features/sessions/persona.js`（34）。`entry.js` → **830 行**；模块 91 个。
- **T-20261201-S36**：`app/plugin.js`（185：`NS` / `apply` / `registerSidePreview`）；`entry.js` 重写为 **27 行外壳**（`import { apply }` + 描述符）。产物 **1 384 075 B**；模块 **92 个**（`shared/` 24 / 3 929 行、`features/` 61 / 22 990 行、`app/` 4 / 6 349 行）。
- **工具修复**（S35 踩到两次）：
  - `cut-move.mjs` 不认识 `class` 声明 → 补 `class ${name} ` 模式；
  - `declarationEnd` 对**跨行模板字面量**判断错误：`const CSS = \`…\`` 710 行，内部 `{}` 被掩码后括号深度为 0，边界停在第 1 行、把 CSS 正文留在 entry，`node --check` 立刻报语法错。改为用掩码文本中"反引号累计奇偶"判断是否仍在模板内。
- **入口测试点随搬家变化**：`.dsh-scratch/check-deps.mjs` 原来从合并源切 `function WorkbenchPage()` → `/* ---- plugin -- */`，两段已分散 → 改为直接读 `src/client/app/workbench.js` 并切到下一个顶层函数；断言不变（`declarations tracked: 575` / `forward references: none`）。
- **验证**：`check-client-modules` 0（92 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`（21 个模块 require react）；`check-keys` / `check-deps` 0。
- **Phase 2 结束**：`entry.js` 31 377 → **27 行（-99.9%）**；客户端源码现为 92 个文件的分层结构（`entry` / `app` / `features` / `shared`）。
- **待用户手测**（客户端改动，需重启）：S10–S36 全部客户端改动；这一批新增的重点是**插件注册本身**（侧栏入口、主面板、感悟座位、概念动作、右栏标签页、样式注入）与工作台全部面板——装载探针只能证明产物能被 DSH 装载，注册效果必须真机看。
- **下一轮**：Phase 3（归属模型统一：collections/hidden/order/whole，修计划 §7 的嵌套缺陷；`features/reader/state.js` 是页码唯一写入点）、Phase 4（`SETTINGS_TABS` / `TOOLS` / `FIGURE_TYPES` / `CROSS_BUNDLE_EVENTS` 登记表）、已排期的 zh/en 重复键 bug、`host-ui-entry.js` / `viewer.js` 两个独立构建入口（与本重构无关，可选）。

### 2026-12-01 第四十四轮结论（Phase 3a：书架树两端共用一份实现，工作区未提交）

- **T-20261201-S37**：`features/shelf/view.js` 的 `shelfChain` / `shelfChildShelves` / `shelfMoveBooks` 委托 `src/host/domain/shelf-tree.js` 的 `chainOf` / `childrenOf` / `moveBooks`；`shelfView` 的后代扣减改用 `descendants()`。`scripts/client-source.mjs` 把共享域模块纳入浏览器端源码与 sha256（否则改树规则后 `client.js` 不会被视为过期）。
- **行为收敛**：面包屑深度上限 20 → `MAX_DEPTH`(60)；`shelfMoveBooks` 现在保留 `main` 并清洗 id（旧实现每次移动都会丢主架次序）。
- **测试改动**（断言不变，只改注入与抓取点）：4 个 `shelfView` 测试注入 `descendants`；`shelf-breadcrumb-test` 注入 `chainOf` 并把深度上限改成 `MAX_DEPTH`，环守卫的负向对照改成"守卫在共享模块、客户端只委托"；`shelf-add-to-test` 注入 `moveBooks`/`childrenOf`，"移动会离开父书架"的负向对照改成行为对照（`shelfAddBooks` 保留父副本、`shelfMoveBooks` 不保留）。
- **验证**：`check-client-modules` 0（93 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff；`check-routes` / `shelf-tree` 61 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- **计划 §7 状态**：#1 环、#2 悬空、#4 视图重复展示 **已修**；#3「隐藏 / 移出 / 书架成员」仍是两套字段（`hidden` 与 `shelves[].books`），统一它要改 `shelves.json` 的语义并做迁移，**需要用户拍板**。
- **待用户手测**：书架面包屑（多层）、把书拖进子书架、拆分结果落多个书架、隐藏书架与"移出"。
- **下一步**：Phase 3b（归属模型统一，待拍板）或 Phase 4 登记表（`SETTINGS_TABS` / `TOOLS` / `FIGURE_TYPES` / `CROSS_BUNDLE_EVENTS`）+ 已排期的 zh/en 重复键 bug。

### 2026-12-01 第四十五轮结论（Phase 3b：归属写入收口，工作区未提交）

- **T-20261201-S38**：新增 `features/shelf/actions.js`（`hideBooks` / `showBooks` / `dropBooks` / `unfiledBooks` / `renamedShelf` / `deletedShelf` / `releasedHidden`，全部纯函数）；`app/workbench.js` 的 6 个按钮（隐藏、取消隐藏、回收站 ×2、移出书架、删书架 / 删隐藏书架）改调动作；`saveShelfGroups` 仍是唯一写入口；新增 `test/shelf-actions.test.mjs` 23 条（含纯度、`main` 不丢、不重复登记、删子树、释放隐藏）。
- **为什么**：§7 #3 的根源是**写路径多**——`saveShelfGroups` 的 9 个调用点各自手拼 `{hidden, shelves}`，其中 4 处漏 `main`，隐藏与"在书架里"可同时成立。现在只有 `actions.js` 生成新文档。
- **刻意不做**：`shelves.json` 结构不变、无 `version` 迁移；"取消隐藏回到哪"仍是当前语义。真正"一本书一个归属"要改 schema，是 3c，**待用户拍板**。
- **验证**：`check-client-modules` 0（94 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff；`check-routes` / `shelf-tree` 61 / `shelf-actions` 23 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0（`declarations tracked` 572）。
- **待用户手测**：隐藏 / 取消隐藏、回收站、移出书架、删书架与删隐藏书架、移动后主架次序是否保留。
- **下一步**：Phase 3c 是否要做（schema 统一 + 迁移）由用户拍板；否则进 Phase 4（`SETTINGS_TABS` / `TOOLS` / `FIGURE_TYPES` / `CROSS_BUNDLE_EVENTS`）与已排期的 zh/en 重复键 bug。

### 2026-12-01 第四十六轮结论（清理重复键 + `SETTINGS_TABS` 登记表，工作区未提交）

- **T-20261201-S39**：`src/client/shared/locale.js` 删掉 6 行重复键（zh 4、en 2），保留的都是**运行时生效的那一份**：`splitFailed` / `aiPromptTitle` / `storageAttachments` / `storageImageCache`（后两个是混进 zh 的英文）。`build-client` 的 `duplicate-object-key` 警告消失；快照 locale 计数本就按去重统计，**零 diff**。
- **T-20261201-S40**：新增 `features/settings/tabs.js`（`SETTINGS_TABS` 8 行冻结 + `DEFAULT_SETTINGS_TAB`），`features/settings/dialog.js` 改为 `SETTINGS_TABS.map(...)`；新增 `test/settings-tabs.test.mjs` 23 条（id 唯一、默认页签在表内、每个页签有 pane 分支、每个 labelKey 在 zh/en 各一份、负向对照挡住内联列表）。
- **Phase 4 审计**：`shared/events.js` 只登记 7 个事件，实际另有 **12 个 `pdfdesk:*` 事件字面量**散在调用点（`pdfdesk:diag` / `roughness` / `side-toolbar` / `preview-pdf` / `delete-non-pdf` / `rail-side` / `socratic` / `storage-keep-days` / `covers` / `debug` / `journal-ready` / `env-onboarded`），清单与文件位置已写进 `docs/changes/next.md`。同前缀的 `pdfdesk:*` 还有一批是 localStorage 键，已在 `shared/storage-keys.js` 登记，不混为一谈。
- **登记表进度**：`ROUTES`、`STORES`、`SETTINGS_TABS` 三张已落地（3/6）；`TOOLS` / `FIGURE_TYPES` / `CROSS_BUNDLE_EVENTS` 待做。
- **验证**：`check-client-modules` 0（95 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff；`check-routes` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- **待用户手测**：设置对话框 8 个页签（标题与切换）；其余为纯文案与构建，无手测项。
- **下一步**：`CROSS_BUNDLE_EVENTS`（按上面的 12 个清单收口 + 架构测试）→ `TOOLS` / `FIGURE_TYPES`；或按用户要求回到 Phase 3c（schema 统一）。

### 2026-12-01 第四十七轮结论（`CROSS_BUNDLE_EVENTS` + 存储键收口，工作区未提交）

- **T-20261201-S41**：`shared/events.js` 新增 `JOURNAL_READY_EVENT` 与冻结的 `CROSS_BUNDLE_EVENTS`（8 个）；`features/journal/journal.js` 唯一的事件字面量改用常量；新增 `test/events.test.mjs` 16 条（唯一/前缀/双向登记/"客户端别处不得出现未登记事件字面量"/每个登记事件都被用到/负向对照）。
- **审计修正**：上一轮记的"12 个未登记事件"里 **11 个其实是 localStorage 键，真正的包间事件只有 `pdfdesk:journal-ready`**。这个误判已写进 `docs/changes/next.md` 的 Phase 4 进度块。
- **T-20261201-S42**：11 个内联 `localStorage` 键搬进 `shared/storage-keys.js`（`PREVIEW_PDF_KEY` / `DELETE_NON_PDF_KEY` / `RAIL_SIDE_KEY` / `ROUGHNESS_KEY` / `SOCRATIC_KEY` / `ENV_ONBOARDED_KEY` / `DIAG_KEY` / `SIDE_TOOLBAR_KEY` / `STORAGE_KEEP_DAYS_KEY` / `COVERS_KEY` / `DEBUG_KEY`），20 处调用点改常量；顺手清掉 4 行重复注释。快照 `localStorage=46` 数量不变（`--write` 已执行，同名集合有重排）；`pdfdesk:env-onboarded` 之前没被快照扫到（经 `readPrefBool` 传参），这次进表。
- **踩坑记录**：`arch-snapshot` 的 `localStorage.*(` 正则会命中**注释里**的 `localStorage.setItem(…, '1')`，给键写文档注释时别写成调用形状（本次因此多出一条 `"…"` 键，已改注释修掉）。
- **验证**：`check-client-modules` 0（95 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff；`check-routes` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `events` 16 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- **Phase 4**：六张登记表 **4/6**（`ROUTES` / `STORES` / `SETTINGS_TABS` / `CROSS_BUNDLE_EVENTS`）；剩 `TOOLS`、`FIGURE_TYPES`。
- **待用户手测**：感悟胶囊入口（跨包事件链）、以及这批键对应的开关（预览 PDF、非 PDF 删除、工具条左右、笔触粗糙度、苏格拉底人格、环境引导、诊断层、右栏工具条、回收站天数、调试日志）。
- **下一步**：`TOOLS`（Host 工具登记 + `applies` 谓词）与 `FIGURE_TYPES`（`packages/math-figure`）；或按用户要求回到 Phase 3c。

### 2026-12-01 第四十八轮结论（`TOOLS` 与 `FIGURE_TYPES` 登记表落地，Phase 4 六张齐）

- **T-20261201-S43**：新增 `src/host/tools.js`（`TOOLS` 5 行 + `TOOL_NAMES`，名字取自各模块的 `*_TOOL_NAME` 常量）；`index.js` 从 5 段手写注册改成"建 Map → 遍历 `TOOLS`"，表里有而工厂没造出来时抛错。新增 `test/tools.test.mjs` 10 条（含"名字与顺序冻结为契约"和两条结构对照）。**`host-test` 的 `tools= pdf_page(when),pdf_text(when),pdf_find(when),article_pdf(when),concept_mark(when)` 逐字不变**。
- **T-20261201-S44**：新增 `packages/math-figure/src/types.js`（`FIGURE_TYPES` 三行 + `figureType` + 两段文案生成器）；`index.js` 的 `draw` / `typeLabel` / 两处描述改为查表（生成文案与原文逐字相同）。新增 `test/figure-types.test.mjs` 23 条：表冻结、`normalizeSpec` 与表双向一致（3 个合法最小 spec 通过、5 个外来类型被拒）、描述确实来自表、负向对照。
- **Phase 4：六张登记表全部落地**——`ROUTES` / `STORES` / `SETTINGS_TABS` / `CROSS_BUNDLE_EVENTS` / `TOOLS` / `FIGURE_TYPES`，各自有仓库内测试；只剩"新增 X 的 recipe 写进文档"这一收尾（非代码）。
- **验证**：`check-client-modules` 0；`client-modules` 9 条 0；`client-build` 16 条 0；快照零 diff（98/2/1127/1125/46/84）；`check-routes` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `events` 16 / `figure-types` 23 / `tools` 10 / `stores` 54 / `symlink-pack` 4 全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- **待用户手测**：重启后确认五个工具（`pdf_page` / `pdf_text` / `pdf_find` / `article_pdf` / `concept_mark`）在真实会话里仍可调用；让 AI 画三种图（几何/交换图/函数图象）。
- **下一步**：Phase 4 文档收尾（recipe 表进 `AGENTS.md` 指针或 `docs/`）；之后是 Phase 3c（schema 统一，待拍板）与 `app/workbench.js` 的继续拆分（4 371 行，超 800 行目标）。

### 2026-12-01 第四十九轮结论（Phase 4 收尾：新增东西的 recipe 成文，本窗口交接）

- **文档**：新增 `docs/EXTENDING.md`——六张登记表的"新增 X 只动一处"步骤（接口 / 设置页签 / 存储域 / 工具 / 图 / 跨包事件 / 存储键），每行都写了"守住它的测试"；面板/弹窗一节如实标注"暂未单独登记，用 `KitModal`，别另起层"。
- **待用户点头的两件协议变更**（都只差确认）：① `AGENTS.md` §5 的文档指针加一行 `docs/EXTENDING.md`；② `AGENTS.md` §4 的命令清单加 `test/client-modules.test.mjs` / `test/shelf-actions.test.mjs` / `test/settings-tabs.test.mjs` / `test/events.test.mjs` / `test/figure-types.test.mjs` / `test/tools.test.mjs`。
- **本窗口总账**：Phase 0/1/2 完成（`entry.js` 31 377 → 27 行）、Phase 3a/3b 完成（书架树一份实现、归属写入收口）、Phase 4 完成（六张登记表 + recipe 文档）。19 个新模块、6 个新架构测试、3 个源文件级 bug 修复（重复键、`main` 丢失、`journal-ready` 未登记）。
- **交接**：新页 `PDF阅读插件-交接-2026-12-01-7.md`（下一位先读它）。
- **验证**：见交接页 §4 的固定流程；本窗口最后一次全绿：59 脚本 0 delta、`host-test` 134 行一致、装载探针 `plugin ok`、快照零 diff。

### 2026-12-01 第五十轮结论（工作台拆分第一刀 S45，工作区未提交）

- **T-20261201-S45**：`app/workbench.js` 的**会话创建域**（14 个声明、581 行）搬进 `src/client/features/sessions/create.js` 的 `useSessionFactory(deps)`；页面 4 348 → **3 797 行**（`WorkbenchPage` 4 268 → 3 687）。19 个入参 / 7 个返回值；`removePendingRecord` / `registerPending` / `restorePanel` / `seedFor` / `sideTabAvailable` / `loadOutline` / `findReusableBlank` 只在这族内部互相调用，不再对外。
- **怎么保证不漂**：`.dsh-scratch/cut-s45.mjs` 按行切片（备份 `workbench.before-s45.js`），`verify-s45.mjs` 断言「模块里这 581 行与备份逐行相等」→ `text identical: true`；`check-deps` 的声明数 572 → 528。
- **验证**：构建 0（1 357.7 KB）；`check-client-modules` 96 文件 0；快照零 diff（98/2/1127/1125/46/84）；9 条架构测试全 0；**59 脚本 0 delta**；`host-test` 134 行逐行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` / `check-docs` / `change-record-test` 0。
- **协议变更（用户 2026-12-01 明确同意）**：`AGENTS.md` §4 加 6 条架构测试命令、§5 加 `docs/EXTENDING.md` 指针；`docs/EXTENDING.md` 的 recipe 从此在新窗口可见。
- **待用户手测**：章节行新建 / 答疑 / 提取 / 习题 → seed；同一章再点复用空白；右栏「在工作台打开」；拆分结果「打开拆分会话」；上下文将满时的「续 N」编号；归档后不再被续接。
- **T-20261201-S46**（同轮第二刀）：阅读器面板状态 458 行 / 29 个声明（18 个 `useCallback`、3 个 `useRef`、1 个 `useState`、6 个 `useEffect`）→ `features/reader/panel.js` 的 `useReaderPanel`（21 入参 / 17 出参）；页面 3 797 → **3 381 行**。页码唯一写入点仍是 `features/reader/state.js`，只搬调用方。`verify-cut.mjs` → `text identical: true`；`check-deps` 声明 528 → 494；其余门禁同 S45 全绿（97 文件、快照零 diff、59 脚本 0 delta、`host-test` 134 行一致、`plugin ok`）。
- **待用户手测（S46 追加）**：打开章节 → 翻页 → 关闭 → 再打开回原位；单页连续翻页落点；连续模式远滚回来页码一致；键盘 ←/→/PageUp/PageDown/`+`/`-`/Esc；书签增删；右栏与主阅读器页码同步且无回声。
- **T-20261201-S47**（同轮第三刀）：导入入口 139 行（`importFiles` / `importPdfFile` / `copyAiPrompt` + doc）→ `features/shelf/import.js` 的 `useImportFlow`（15 入参 / 3 出参）；页面 3 381 → **3 264 行**。只管动作不持状态；`/pdfdesk/imports` 请求形状逐行照搬。`verify-s47.mjs` → `text identical: true`（135 行）；`check-deps` 494 → 476；门禁全绿（98 文件、59 脚本 0 delta、`host-test` 134 行一致、`plugin ok`）。
- **待用户手测（S47 追加）**：导入正常 PDF / >64 MB 二次确认 / 「记住这个选择」/ 书架内添加 PDF 自动并入 / 复制 AI 拆分提示词。
- **T-20261201-S51**（同一轮第七刀）：产物与预览 467 行（9 个声明）→ `features/artifacts/panel.js` 的 `useArtifactPanel`（58 入参 / 8 出参）；页面 2 860 → **2 464**。分两步：S51a 把 `useShelfPanel` 调用点挪到产物块之前（产物块用到它返回的 `saveShelfGroups`），S51b 把 `const busy = phase === 'loading'` 抬到调用点之前（否则入参 TDZ）再切块。整段 467 行 `text identical: true`；声明 450 → **424**；门禁全绿（102 文件、59 脚本 0 delta、`host-test` 134 行一致、`plugin ok`）。
- **本轮累计（七刀）**：`workbench.js` 4 348 → **2 464 行（-43%）**；7 个新模块（`sessions/create` 674、`reader/panel` 574、`artifacts/panel` 567、`shelf/panel` 373、`shelf/import` 206、`settings/update` 187、`shelf/library-switch` 183）。
- **T-20261201-S52**（同一轮第八刀）：会话导航 464 行（23 个声明）→ `features/sessions/navigation.js` 的 `useSessionNavigation`（47 入参 / 20 出参）；页面 2 464 → **2 071**。两处前置搬家：`refreshSessions` 与 `useSessionFactory` 调用块抬到块前；`verify-s52.mjs` 剔掉这两块后比非空行 → `text identical: true`；声明 424 → 403。
- **T-20261201-S53**：拆分会话入口与会话清理 146 行 → `features/sessions/panel.js`（26 入参 / 5 出参）；页面 2 071 → 1 960。**T-20261201-S54**：章节摘要 48 行 → `features/sessions/digest.js`（8 入参 / 3 出参）；页面 1 960 → **1 927**。
- **渲染拆分（用户 2026-12-01 选 B）**：**S55** 对话框层 344 行 → `app/panes/dialogs.js`（页面 1 927 → 1 685）；**S56** 书架页 126 行 + 阅读器 57 行 → `app/panes/{shelf,reader}.js`（页面 1 685 → **1 558**）。两刀都用「`paneProps` + `display: contents` 包裹 + 逐字搬」，文本逐行一致（344 / 126+57）。
- **T-20261201-S57**（口径 C）：整个页面函数体 1 443 行 → `app/use-workbench.js` 的 `useWorkbench()`（返回 7 个渲染句柄）；`app/workbench.js` **65 行**（渲染三件 + 槽组件 + 导出），剪掉 171 个只有容器在用的 import 名称。`verify-s57.mjs` → 1 443 行 `identical: true`；声明数 378 → 7。
- **状态**：外壳（app/workbench.js）已完成；容器（use-workbench.js ~1 500 行）如果要继续拆，需要让各域 hook 自己持有状态（那会改 hook 的入参形状），是下一层级的事。（`generateDigest` / `closeDigest` / `copyDigest` / `startSplitSession` / `backToLibraries` / `readerNewSession` / `retryRename` / `purgeBlanks` / `reconciled` / `cleanupNow`，约 300 行）与渲染树（约 570 行）。渲染树要拆成 `ShelfPane` / `ReaderPane` / `Dialogs`，**口径（外壳是否 ≤1500 行）需要用户拍板**。
- **T-20261201-S48**（同一轮第四刀）：更新中心 135 行（`checkUpdates` / `discoverMarketUpdate` / `installUpdate`）→ `features/settings/update.js` 的 `useUpdateCenter`（10 入参 / 2 出参）；页面 3 264 → 3 145。
- **T-20261201-S49**（同一轮第五刀）：书库切换与样本安装 113 行（`installSample` … `pickLibraryDir`）→ `features/shelf/library-switch.js` 的 `useLibrarySwitch`（16 入参 / 6 出参）；页面 3 145 → **3 058**。整段 113 行逐行一致（`verify-s49.mjs`）。
- **门禁（S48/S49）**：构建 0、`check-client-modules` 0（100 文件）、快照零 diff、59 脚本 0 delta、`host-test` 134 行一致、`plugin ok`、`check-keys` / `check-deps` 0（声明 476 → 458 → 454）。
- **T-20261201-S50**（同一轮第六刀）：书架面板 256 行（`saveShelfGroups` … `goShelf`：选择、建/删架、隐藏/取消隐藏、移出、回收站、整本固定、三个显示开关、唯一写入口）→ `features/shelf/panel.js` 的 `useShelfPanel`（30 入参 / 23 出参）；页面 3 058 → **2 859**。第一次 `check-client-modules` 报了 6 个未声明名字——全是五个存储键常量，补 import 后归零（教训：`wb-free2` 的 import 侧会漏掉"被当作页面名"的导入常量，门禁必须逐条看输出）。整段 256 行 `text identical: true`；声明 454 → 450。
- **下一步**：S50 起只剩三类——① 产物与预览（`retryPreview` 255 行 + 产物动作，约 460 行，**70 个入参**）；② 会话目录剩余（约 500 行，**51 个入参**，且中间夹着 `useSessionFactory` 调用，需要两段切）；③ 书架选择态与动作（约 280 行，45 入参，中间夹着 `useImportFlow` 调用，同样需要两段切）。**都建议先把页面句柄收成一个 `page` 对象**（一次列出名字，之后每个 hook 只收一个参数）。渲染树 570 行是压到 800 行的决定性一块，口径待用户确认。
- **下一步**：S48 继续拆。剩余大块按「入参宽度」排序：产物与预览（654–1113 一带，9 个声明 / 460 行，但 **70 个入参**——建议先把页面句柄收成一个 `page` 对象再搬）、会话目录剩余（约 540 行）、书架选择态与动作（约 300 行、出参 4）、书库与更新中心（约 1460 行）、渲染树（`return (…)` 570 行，考虑拆成 `ShelfPane` / `ReaderPane` / `Dialogs` 三个子组件）。**要压到 800 行目标，渲染树也必须拆**——这一点建议下个会话先和用户确认目标口径（`app/workbench.js` 是应用外壳还是普通功能模块）。

- **T-20261201-T1**（本轮追加，事故修复，工作区未提交）：启用「PDF 阅读」后任意会话整步失败（`TOOL_ACTIVATION_FAILED`），报 `cannot resolve availability of tool "pdf_text": tool.applies is not a function`。根因：DSH 每步 `await registration.when(context)`（`dsh-tools` 的 `resolve()`），而插件的 `when` 读 `tool.applies`；`pdf_text` / `pdf_find` 的谓词挂在 `createTextTools()` 的外层包装上，两个工具定义上没有（`pdf_page` / `article_pdf` / `concept_mark` 都有）。修：`src/host/text-tool.js` 把谓词提成 `const applies`，两个定义各带一份，外层保留；`test/tools.test.mjs` 加 3 条守卫（共 13 条）。验证：`node --check` / `arch-snapshot`（零 diff）/ `check-routes` / 9 条架构测试 0；**59 脚本 0 delta**；`host-test` 134 行一致；`check-keys` / `check-deps` / `check-docs` / `change-record-test` 0；`plugin ok`。插件已重新启用（`include:pdfdesk`、`active`）。记录：`docs/changes/next.md` T-20261201-T1、交接页 §10。
- **待手测（T-20261201-T1）**：在**章节会话**里真调一次 `pdf_text` 与 `pdf_find`；扫描件（无文字层）应提示改用 `pdf_page`。§8 手测清单第 6 项因此从「待测」升级为「必修」。
- **候选（未拆解）**：工具注册通用守卫——扫 `TOOLS` 的五个工具定义，缺 `applies`（或让 `when` 回调试跑一次会抛）即红。理由：条件写错的代价不是单工具失效，而是**整个会话每一步都不可用**（`resolve()` 在模型开始前就抛）；现有守卫只覆盖 `pdf_text` / `pdf_find` 这两条。

### 2026-12-03 第五十一轮结论（番茄钟同页停留提醒 + 感悟窗与设置里的语录编辑，工作区未提交）

- **T-20261203-CLK1 阅读心跳**：`pdfdesk.reading()` 以前只在 `PUT /pdfdesk/state` 时刷新；阅读器停在一页超过 10 分钟就返回 null，番茄钟把长考记成离开；右侧预览则从不报告。现在 `/pdfdesk/reader-page` 同时是心跳（主阅读器翻页 + 60 秒；右侧预览翻页 + 可见时 60 秒），`READING_TTL_MS` 10 分钟 → 2 分钟只兜停摆，关闭阅读器补写 `reader: null`。改动 `index.js`、`src/host/routes/annotations.js`、`app/use-workbench.js`、`features/reader/side.js`。记录见 `docs/changes/next.md` T-20261203-CLK1。
- **T-20261203-CM1 同页停留提醒与两处 UI**：番茄钟改为**同一页连续停留 10/20/30 分钟**才弹一句提醒（翻页、换书/章、离开阅读、暂停都重置；隐藏页签不累计），休息结束抽一条；语录存 `pdfdesk:clock-messages`（缺省四条用户原话 + 四条休息语），编辑器搬进 **设置 → 番茄钟「提醒语录」**（休息/长时分段、勾选启用、编辑、删除、添加、导入/导出/恢复默认）。感悟窗改成**单用途**：打开即列最近 200 天感悟预览（日期在右），输入关键词只做过滤，点行按天打开 `pdfdesk:open-journal`；热力图旧 find-row 删除。新增事件只 `study-clock:messages-changed`；`pdfdesk:open-insights` 本轮删掉。视觉按 `--pdf-*` token 收：36px 搜索框、44px 分隔行、内容 320–560px 自适应、设置里 36px 输入/16px 勾选/28px 删除。决策记 DEC-0023，记录见 `docs/changes/next.md` T-20261203-CM1。
- **T-20261203-RD4 顶栏去 ×**：阅读器顶栏最右的「关闭预览」按钮按用户 22:3x 要求删除；「‹ 返回章节」「⌂ 书架」、Esc 与返回路径不动。`client.js` **1646.2 KB**。
- **验证**：`node --check` 全改动文件 0；构建 **1646.2 KB**；`test/*.mjs` **39 个文件 0 失败**（`clock-messages` 28 条、`journal-find` 重写 13 条、`journal-toggle` 9 条）；快照 `--write` 后复核 0（110 / 2 / **1382** / **1380** / 50 / 95）；`check-routes` / `check-keys` / `check-deps` / `host-test` / `change-record` / `release-guard` 全 0。画廊 HTML 已更新（`insights-gallery.html` 三态、`toast-gallery.html` 圆点尾巴版）；**无头截图本轮没重拍**（Edge escalation 被拒）。
- **状态**：**待用户验收**（Host 与客户端都改了，必须重启 DSH）。手测：右侧预览停留 12 分钟看番茄钟是否仍记阅读；同一页坐住 10 分钟看气泡与提示音（翻一页应重新计时）；休息结束是否抽一条；设置 → 番茄钟改一条/停用/导入/导出/恢复默认；热力图搜索打开感悟窗，未输入时应有最近列表，输入即过滤，点行开当天；关阅读器后 2 分钟内番茄钟停记。
- **已知边界**：右侧预览关闭仍靠 2 分钟 TTL；语录默认值跨 bundle 两处重复；`.txt` 导入按 UTF-8；感悟默认列表一次拉全库 preview（客户端截 200 天）；同页停留按 250ms tick + 5 秒阅读轮询，翻页检测最多晚 5 秒；页面隐藏、暂停都会重置停留计时。详见 DEC-0023 与 `docs/changes/next.md` 的风险段。

### 2026-12-03 第五十二轮结论（右栏会话列表、语录浮窗、阅读在场，工作区未提交）

- **T-20261203-SJ1 右栏「跳到会话」列全部会话**：`findSession(mode)` 换成 `chapterSessions(book, code)`——遍历会话列表、跳过归档/子代理/草稿（`blank: true`）/标题解析不出书章模式、按 `updatedAt` 倒序；标签去掉 `[book cNN]` 前缀；菜单 = 会话行 + 分隔线 + 四条 `＋ 模式` 新建，空章先给一条 disabled「还没有对话」。新增 locale `sideSessionsEmpty`。记录见 `docs/changes/next.md` T-20261203-SJ1。
- **T-20261203-MS1 提醒语录独立浮窗**：编辑器从 设置 → 番茄钟 搬进 `features/insights/messages-window.js`（复用 `md-settings-modal`/`md-settings-content` 壳，单用途）；设置页只留标题 + 12px 说明 + 「编辑」，打开前先关设置。字号 13px（`.md-kit-input` 与内层 `input` 各一份）、行高 36px、列表 `max-height: 360px` 独立滚动、内容 320–560px。存储键/事件/模型不动；新增 locale `clockMessagesEdit`。DEC-0023 §浮窗与入口 3 由 DEC-0024 取代。记录见 T-20261203-MS1。
- **T-20261203-RP1 阅读在场**：右侧预览心跳的可见性改用宿主契约 `useTabInfo().tab.visible`（旧宿主退回 `checkVisibility`）；新增插件级守望器 `features/reader/presence.js`——每 15 秒问 `sidebarRight.active()` + `isExpanded()`，自家地址走 `sideTarget`，宿主 file 预览地址按 `catalog.books[].chapters[].pdfPath` 后缀匹配回书/章，页码取章节共享视图；由 `app/plugin.js` 的 `ctx.effect` 启动，服务晚到时重试 20 × 500ms。不新增路由/存储键/事件。记录见 T-20261203-RP1。
- **验证**：`node --check` 全改动文件 0；构建 **1655.6 KB**；`test/*.mjs` **41 个文件 0 失败**（新增 `side-jump` 14 条、`reader-presence` 17 条；`clock-messages` 35 条、`journal-find` 13 条重写）；快照 `--write` 后复核 0（110 / 2 / **1384** / **1382** / 50 / 95）；`check-routes` / `check-keys` / `check-deps` / `host-test` 全 0。静态画廊 `messages-gallery.html`（真实 CSS）已生成；**无头截图仍没重拍**（沙箱禁止起浏览器）。
- **状态**：**待用户验收**（客户端改动，必须重启 DSH）。手测：同一章「另起」出 `答疑（续 2）` 并发一轮 → 右栏 ⋯「跳到会话」应看到 `答疑` 与 `答疑·精读（续 2）` 两项，点哪个开哪个；草稿不出现。设置 → 番茄钟看「提醒语录 · 编辑」一行 → 打开窗口看字号/滚动/导入导出。开番茄钟 → 从阅读器跳到对话把 PDF 留在右栏停 10 分钟，今天净阅读应增长；用 DSH 自带预览打开同一章 PDF 也应继续记；右栏收起或切走页签即停。
- **已知边界**：右栏收起/浮动面板/别的页签在前都不记；关闭 PDF 仍靠 120 秒 TTL；宿主 `Input` 若用内联字号，13px 可能不生效（真机先看这一条）；会话很多时子菜单不截断。详见 DEC-0024 与 `docs/changes/next.md` 的风险段。

## 待拆解入口

- 新需求规格：`docs/requirements/`
- 角色调整提案：`docs/feedback/`
- 用户直接指令：由用户在对话中给出，boss 拆解后写入本表
- **（2026-11-27 用户指令，未拆解）改「书 id」后书架归属丢失**：`分片\<书 id>` 的目录名、或章文件名前缀一改，`~/.dsh/pdfdesk/shelves.json` 里记的还是旧 id → 旧 id 悬空，书从原书架里掉出去；`state.json` 的 `bookId` / `expandedByBook` 同样指向旧 id，原来打开的那本书也打不开。实测 2026-11-27 19:01–19:18 一批 11 本改名后，三个书架 26 条记录里 **14 条对不上**（数学分析 11、抽象代数 3），用外部脚本按 `缓存\重命名记录` 的 old→new 反推才修回来（修好 2/2、13/13、7/7，悬空 0）。
  - 【需求】改书 id 后，书仍留在原来那个书架里。
  - 【现状】书架归属只按书 id 字符串记（`shelves[].books`、`hidden`），改名只动文件系统，两个 json 不跟着改，无处提示。
  - 【期望】改名入口做一次原子迁移：同步 `shelves[].books`、`hidden`、`state.bookId`、`expandedByBook`；外部改名的书，刷新后也能被认回原位（保守匹配，认不准就不动并提示）。
  - 【验收】① 改一本分片书的 id 后刷新，它仍在原书架、书架计数不变；② `state.bookId` 不再指向不存在的 id（原书能打开，或回落到书架）；③ 未改名的书、整本卡、`hidden` 行为不变；④ 迁移只改 id 字符串，`shelves.json` 结构 / `version` 不变，可回退。
  - 【不做】不改书架结构、不改 `hidden` 语义、不新增常驻按钮。
  - 【未决】改名入口做进工作台（可原子同步），还是只接受外部命令行改名（只能启动时迁移）？后者要定匹配策略——长书名在章文件名里会被截成 40 字前缀（如 `AbstractAlgebra,ThirdEdition(DavidS.Dumm`），歧义时不得猜。
  - 参考实现：外部脚本 `D:\长期文件\数学文件拆分稿\工具\sync_shelves.py`（读 `缓存\重命名记录\` 的 old→new 反推旧 id→新 id，写前备份到 `~/.dsh/pdfdesk/backup/`，可 dry-run）。本次修复的原始数据备份：`~/.dsh/pdfdesk/backup/shelves-20261127-192616.json.bak`。
  - 状态（2026-11-30）：**部分实现（T-20261130-J）**。外部改名后的归位已做：设置 → 数据 →「书 id 修复」按 `缓存/重命名记录` 保守匹配，改 `shelves.json`/`state.json`/`links.json`/`pending.json`，搬 `.pdfdesk/{questions,bookmarks,attachments,cache}/<旧id>` 与 `产物/<旧id>`，迁移浏览器 `annots/masks/page` 键，改前备份。**未做**：工作台内的“改名入口”（连文件一起搬），以及 DSH 会话标题（旧会话仍按旧 id 命名）。记录见 `docs/changes/next.md` T-20261130-J。
- **下一轮（2026-11-27 用户指令，未拆解）**：大文件拆分面板性能——打开慢、滚动卡、有闪退风险；需虚拟化/释放缩略图位图/简略模式兜底。规格与验收待拍板项见 [`docs/requirements/2026-11-27-大文件拆分性能.md`](requirements/2026-11-27-大文件拆分性能.md)。
  - **状态（2026-11-27）：待用户验收**。用户选方案 B（WPS 式 Host 缩略图）并批准新增路由/缓存；已实现 `/pdfdesk/pdf-layout`、`/pdfdesk/pdf-thumb`、`tools/pdf_thumbs.py` 与拆分面板图片网格（pdf.js 降级保留）。记录见 `docs/changes/next.md` 第一、二节（拆分预览 / 不重要缓存）；未提交、未发布。
- **重构（2026-11-27 用户拍板，下一轮）**：先只修 bug，重构不与本轮同批；下轮抽出 `shelfView`（主/自定义/隐藏书架的成员与计数单一来源）和拆分收尾流程（等待刷新、按目录定位拆分书、加入书架、打开拆分会话），纯重构不得改行为，并补回归测试。
  - **状态（2026-11-27）：待用户验收**。已抽出 `shelfView` / `shelfAddBooks` / `splitShelfTarget` / `splitBookIds` / `fileSplitBooks`（`client.js`），行为等价对照与回归测试见 `docs/changes/next.md`；未提交、未发布。

## 用户报修（2026-12-04 下午，交接后新增）

- **R1「按段落重建」Typst 崩溃**（`\bar` → `sym.backslashbar`）：已修 `latex_to_typst.py` 映射与 `md2overlay_typst.py` 反斜杠兜底，真实 c02 第 1 页已能出 layout（12 行、基线 0.01pt）。状态：**待用户重试**（无需重启，Python 随用随读）。
- **R2 翻译慢 / 未按块**：已改「使用模型最便宜推理档 + 并发 4 + 块提示词强制每个 id 出现」；需重启 DSH 后重翻一章看耗时与缺块。状态：**待用户验收**。
- **R3 前缀会话不可隐藏**：复核结论是 DSH 0.2.3 的侧栏归档筛选（隐藏已归档 / 全部对话 / 仅已归档），不是归档失效；DSH 存储里 88 条 archivedSessionIds 含全部章节 base 会话（c02/c03/c04/c05 逐一核对），默认隐藏。若仍可见，把侧栏「筛选会话」切回「隐藏已归档」。状态：**已解释，无代码改动**。
- **R4 叠加层右边缘/公式换行/重叠**：已改原块右边界、重叠块合并、块按阅读顺序排序、混合公式独占行、纵向重排、realign 按块缓存重建；真实 c02 15 页审计 0 overflow / 0 dst 重叠。状态：**待用户重试「按段落重建」**（无需重启）。
- **R5 按段落重建整页错位**：有 `.blocks.json` 的页面改为直接按块重建，只在整页重排章节使用段落配对；c02 p4 的 `则:` 不再错位。状态：**待用户验收**。

## 下一轮修复清单（2026-12-04 定位，用户 opt-in「都先不改」，代码未动）

> 全部已定位到根因；标注「已复现」的是在本机真跑出来的。排序即建议实施顺序（N-3 必须早于 N-1/N-2）。
> **2026-12-04 11:5x 用户指示继续开发**：N-3 / N-1 / N-2 / N-8① 已落码并过回归，状态见各单元；记录见 `docs/changes/next.md` T-20261204-N1。其余单元仍待执行。

### N-1 · 叠加层把 Typst 源码当正文印出（已复现）

- **状态（2026-12-04）**：待用户验收（代码与负向对照回归已完成；缓存为空，需重翻/重建后才看得到效果）。

- 症状：叠加层里出现 `par(leading: 1.197pt, justify: false)[…]`。实测 Serre c01/c02/c03/c05/c06/c07 的 `_产出\*_overlay.pdf` 各有 2–5 处，c04（11-26 生成）0 处。
- 根因：`tools/md2overlay_typst.py:225-228` 把 code 模式的 `par(…) […]`（`:219` 生成）塞进 `align(center)[%s]` / `align(right)[%s]` 的**内容块**（markup 模式），只有 center/right 对齐的块漏。
- 修复：写 `align(center, %s)` / `align(right, %s)`；并加编译后断言（PDF 文本含 `par(` / `#place(` 即失败）。
- 验收：用 `align: center|right` 的 3 块造数跑 `md2overlay_typst.py`，抽出文本 `par(` 计数为 0；重建后 c01 p1/p3 不应再有源码。
- 依赖：已有译文需重建（缓存已空，见 N-3）。

### N-2 · 译文块被推到页面右侧（已复现）

- **状态（2026-12-04）**：待用户验收（c02 p14 `b-0014-08` 实测 0.8743 → 0.2291，c02 全书推挤 4 → 0）。

- 症状：译文段落贴到页宽 87–90%，右侧被裁。
- 根因：`tools/overlay_layout.py:27-32` 的 `same_line()` 只比 bbox 竖向重叠，上一行含高公式时下一行被判成同一行；`:76-88` `start_x()` 随即 `x = min(0.9, other_right + 0.006)`。实测 Serre c02 p14 `b-0014-08`：0.2291 → 0.8743（PDF 里 x0=0.874、x1=0.985）。全库推挤 368 块（Serre 21 / 卓里奇 347，77 块被 0.9 截断）。
- 修复：`same_line()` 改比 `firstBaseline`（`tools/pdf_blocks.py:156` 已写），容差 `0.5 × min(块高)`，缺字段回退旧逻辑；`start_x()/room_right()` 传块；再加「邻块宽 < 0.5 才算同行」条件（实测 368 → 65 → 19）。
- 验收：`pdf_blocks + start_x` 于 c02 p14 得 0.2291；重建后该块首 span `x0≈0.229`。

### N-3 · 「按段落重建」失败：清理缓存把 `page-*.md` 删了

- **状态（2026-12-04）**：待用户验收（清理保留 `page-*.md/.blocks.json/.layout.json`，文案已改）。

- 症状：点「按段落重建」报「还没有可复用的逐页译文」，但本章已翻译、叠加层能显示。
- 根因：realign 只读 `<库根>\.pdfdesk\translation\<书>\<章>\page-NNN.md`（`src/host/routes/translation.js:265`，缺失 404 `no-cache`），而「清理不重要缓存」删整个目录（`translation.js:82`）。真机 `.pdfdesk\translation` 与 `~\.dsh\pdfdesk\translate-jobs` mtime 同为 2026-12-02 23:54:34。文案「译文 PDF 生成后翻译缓存就没用了」（`src/client/shared/locale.js:1043`）与 realign/rebuild 的依赖矛盾。
- 修复：清理时保留 `page-*.md` 与 `page-*.blocks.json`（只删 job 记录/大件）；改文案。
- 验收：对任一已翻译章点「清理不重要缓存」后，`page-*.md` 仍在且「按段落重建」仍 200。
- 注意：**必须早于 N-1/N-2 的重建**，否则重建一次、清理一次又回到原点。

### N-4 · 「疑问跳转」过度搜索、定位不准

- **状态（2026-12-04）**：待用户验收（注入带章名/物理页/归一化矩形，并明确“不要搜工作区”）。

- 症状：注入「看到疑问：疑问 1（第 4 页）」后模型 grep 全库、读 `.pdfdesk/**`，2 分 44 秒仍未指到框。
- 根因：疑问只存 `id/name/page/rect/createdAt`（`src/host/stores/questions.js:2-6,101-107`），注入模板只有名字+页码（`src/client/features/questions/inject.js:56-73`），没有章名/矩形/原文/图片；裁图失败时也没有兜底。
- 修复：`inject.js` 注入三行——物理页 + 归一化矩形 + 「别在工作区搜，先 `pdf_page` 看第 N 页」；章名从 bootstrap 取；crop 成功时带图。
- 验收：新建答疑后再点「疑问跳转」，首条消息含页码/矩形/章名，模型首轮不再 grep 工作区。

### N-5 · 「需要工作区」面板 UI

- **状态（2026-12-04）**：待用户验收（同路径工作区置顶/高亮、重复路径禁用创建、按路径自动复用、错误 role=alert）。

- 组件：`src/client/features/env/prompts.js:71-129`，渲染于 `src/client/app/panes/dialogs.js:545-553`。
- 问题：host 小按钮 28px、路径换行溢出（`.md-workspace-item` 是死代码）；书库自己的工作区不置顶不高亮；「创建并继续」预填书库目录且不查重；错误用蓝色 note 无 `role="alert"`；正文没说「会记住、只用于本库」。另有「已有同路径 Workspace 仍弹窗」的路径：`src/client/features/sessions/navigation.js:398-405` + `index.js:592-593`。
- 修复：选项两行（标题+路径）、同路径项置顶 + `aria-current`、已存在同路径时清空预填、路径重复时禁用「创建并继续」、补一句「选中后会记住」。
- 验收：书库目录已有 Workspace 时不再弹窗，或弹窗里那一项高亮在首位。

### N-6 · 新增「新建拆分对话」按钮

- **状态（2026-12-04）**：待用户验收（`startSplitSession({fresh:true})` + 书库第三个按钮，中英文案已加、快照已更新）。

- 现状：`src/client/features/shelf/libraries.js:368-372` → `src/client/features/sessions/panel.js:54-59` → `readStoredSplitSession`（每库只存一个指针）→ 有则 `openHostSession`，没有才建；无「另起」。
- 修复：`startSplitSession(options)` 加 `fresh` 跳过重开分支（`panel.js:78-106`）；书库卡同一行加第三个按钮「新建拆分对话」（zh `locale.js:76` / en `:1469`）；`use-workbench.js:1320` 旁加 `onSplitNew`；并让 `findReusableBlank`（`features/sessions/create.js:213-227`）排除拆分会话 id。
- 验收：同一书库连点两次「新建拆分对话」，得到两条独立会话，标题/指针正确。

### N-7 · 拆分与命名规则更严厉（不误改别的书，保留区分度）

- **状态（2026-12-04）**：待用户验收（命名展示/80 字上限/`_` 边界/脚本目录归属/回收站精确-边界-唯一匹配已落码并过测试，含同名书反例；**安装副本同步**需用户确认，真机改名零影响待手测）。

- 风险点：① `tools/rename_chapters.py:48,61` 对整个书目录 glob 所有 PDF、套统一前缀；② `src/host/domain/book-ids.js:63-107,341-351` 读全库旧台账投票并搬目录；③ `src/host/routes/trash.js:131-132,145` 前缀匹配取首个；④ `src/host/book-rename.js:180` `startsWith(stem)` 无 `_` 边界。
- 清洗链：`src/host/domain/split-plan.js:103-105`＝`tools/split_pdf.py:37-39` 删空格/`_` 并截 40 字（会截掉上/下/白皮书/卷/作者）；`src/host/index-source.js:126-141` 删括号分卷；`:150-153` 保护词白名单缺「白皮书」。
- 另注：书库里的 `工具\rename_chapters.py` 是**安装副本**，拆书对话实际跑它——规则改动要同步安装包。
- 修复：书名白名单保留（上/下/中/册、第 N 卷/卷 N、白皮书/蓝皮书、作者「著/编/译」）；清洗只删空白与非法字符、不删词；改名限定「本书自己的分片目录 + 本书记录」，禁跨书 glob；只有超 80 字才尾部截断。
- 验收：新增 ≥8 条命名测试（含《数学分析 上》《拓扑学 白皮书》《Serre 表示论》同名书反例）；改名一本不应改动任何其它书目录/索引/会话标题。

### N-8 · 上下移动 PDF 不丝滑

- **状态（2026-12-04）**：待用户验收（①–⑥ 全部落码：平滑、队列、固定框 ref、缓存 ±4、扫描收敛、contain；真机仍需滚动手测）。

- 主因：页绘制跟着 IntersectionObserver 立即开画、无队列无 rAF（`src/client/features/reader/page.js:122-150`），预取带仅 900px（111% 下一页约 935px）；离带即把 canvas 缩成 1×1（`:116-120`）。次因：每张 canvas 一个 CSS filter + 纸影（`app/theme.js:732-735,1678-1681`）、单页模式每帧 `setFixedBox`（`features/reader/view.js:33-58`）、停滚后一次量 25 槽（`reader.js:2181-2185`）、**↑↓ 是 96px 硬跳**（`panel.js:548-550`）。
- 修复（按性价比）：① ↑↓ 改 `behavior:'smooth'`；② 页绘制串行化（队列 + 一帧一页，当前页优先）；③ `setFixedBox` 改 ref 直写；④ 离带不清零、near ±4；⑤ 停滚只量首末槽；⑥ `.md-reader-slot` 加 `contain: layout style`。
- 验收：连续模式 30 页快速滚动无白页闪；↑↓ 平滑；深色反色开/关对比确认 filter 占比。

## 单元模板

```markdown
| T-YYYYMMDD-NN | P? | <一句话结果> | <文件/模块> | `docs/requirements/<file>.md#<section>` 或 `AGENTS.md#<section>` | <前置单元/用户确认/环境> | <角色> | 待执行 | — |
```

### 单元详情模板

```markdown
## T-YYYYMMDD-NN · <标题>

- 状态：待执行
- 承接角色：
- 用户可感知的结果：
- 不做什么：
- 影响范围：
- 验收来源：
- 验证方式：
- 依赖/风险：
- 报告：`docs/reviews/<ID>.md`（Round N）· `docs/tests/<ID>.md`（Round N）
- 发布规模：patch / minor / major / 待定
```

## 2026-12-06 新需求（用户已确认口径，待拆解 / 待排期）

> 来源：用户 2026-12-06 会话中的明确指令；**本轮只记录，未开工**。
> 状态列由 programmer 按实际推进更新；拆解、优先级与验收口径仍归队长 / 用户。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接角色 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261206-20 | P1 | 覆盖翻译：整页译文盖住原文，只按页码对齐，仅阅读时显示（不导出） | `src/client/features/reader/{reader,side,overlay}.js`；translated / overlay 产物的页数判定 | 用户 2026-12-06：「整页译文盖住原文」「只要页码」「只阅读时显示」「主栏和右栏都要」 | 先确认译文 PDF 与原文页数不一致时怎么提示 | programmer | 完成 |
| T-20261206-21 | P1 | 翻译入口重组：主栏「叠加」改叫「打开翻译」，下分「框选翻译 / 覆盖翻译」，双语一并纳入；**右栏的框选翻译按钮不变** | `src/client/features/reader/chrome.js`、`reader.js` 工具条、`locale/*.json` | 用户 2026-12-06：「现在的名字还是有点模糊」「双语翻译也统筹进去」「右侧工具条的框选翻译按钮不用变」 | T-20261206-20 的覆盖能力 | programmer | 完成 |
| T-20261206-22 | P2 | 会话操作说明改由「角色卡」承载：输入框只剩「请输入你的问题」，且不降质 | `src/host/base-session.js` 的 `chapterComposition`、`src/client/features/sessions/create.js` 的种子注入 | 用户 2026-12-06：「不能存前缀里，那样太粗糙」「模仿角色卡那样」 | T-34 已把新分支改成「无 seed + 全文 system 段」；guide 白名单已修。**概率论 c02 是扫描件、文字层坏（quality=low），不能用来验干净前缀；改用 Serre表示论 c02** | programmer | 完成 |
| T-20261206-23 | P2 | LaTeX 定位落文档：一键安装包不含 TeX；没有 TeX 也能用（Typst 档）；TeX 只提升输出质量 | `docs/PREFLIGHT.md`、`tools/规范/04_习题PDF格式.md` | 用户 2026-12-06：「latex 部分本来就是高级功能，没必要加在一键安装包里」 | 无 | programmer | 完成 |
| T-20261206-24 | P1 | 建共享前缀时给进度提示：转圈 + 「正在等待建立本章会话前缀（每章只需建立一次，可以省钱）」 | `src/client/features/sessions/create.js` 的 `ensureSharedBranch` 调用处、`locale/*.json` | 用户 2026-12-06：「这个过程要有提示…来个经典的转圈，这样不会干等」 | 无 | programmer | 完成 |
| T-20261206-25 | P2 | 分支会话不显示「通读本章全文 / READY」那轮前缀 | `src/host/base-session.js` 的 `seed` 构建；依赖宿主是否支持隐藏 seeded 事件 | 用户 2026-12-06：「我只是希望它不要显示出来」 | 已查：DSH 聊天 UI 固定显示继承历史（仅加分隔线），换回 `sessions.fork` 同样不隐藏；无公开隐藏 API。**T-34 文字层正常的新分支不 seed，READY 不再显示**；T-36 扫描分支改为无 seed 章节地图后也不再显示 READY；旧 seed 分支不迁移 | programmer | 完成 |
| T-20261206-26 | P1 | 翻译入口第二轮反馈：下拉不再右下角弹出、覆盖不改变缩放、章节译文行显示「已有xx译文」、语言选择器用语言名 | `src/client/shared/kit.js`、`reader/{reader,side}.js`、`features/env/diagnostics.js`、`src/host/{translate-job.js,routes/translation.js}`、`locale` | 用户 2026-12-06：「点击打开翻译后会在右下角跳一个弹窗」「会改变当前缩放大小」「显示应一个（已有xx译文即可）」「选语言功能也应该选语言」 | T-20261206-20/21 已落地 | programmer | 完成 |
| T-20261206-27 | P1 | 产物追溯补充图片与 Office 格式（旧 PNG 不再进「来源未记录」） | `src/host/trace-products.js`、`test/trace-products.test.mjs` | 用户 2026-12-06：「似乎有一些格式的产物不会被追溯？需要严查」；实测 c06_logic.png 由 pwsh 调用写出但旧规则只认 pdf/md | 无 | programmer | 完成 |
| T-20261206-28 | P1 | 产物区按来源会话折叠：默认隐藏产物，点开才显示 | `src/client/features/artifacts/artifacts.js`、`src/client/app/theme.js` | 用户 2026-12-06：「每一个会话底下应当可以折叠隐藏这些产物，默认应当就是隐藏」 | 无 | programmer | 完成 |
| T-20261206-29 | P1 | 译文改状态胶囊：胶囊「已有译文」→ 菜单（显示语言）→ 打开/删除 | `src/client/features/env/diagnostics.js`、`src/client/shared/locale.js`、`src/client/app/theme.js` | 用户 2026-12-06：「译文应当类似状态…单独给一条太空洞改成小胶囊」 | T-20261206-26 的译文状态 | programmer | 完成 |
| T-20261206-30 | P1 | 第五轮返修：译文菜单随滚动关闭、旧译文识别语言、产物会话行整行展开（去模式芯片/下划线） | `src/client/features/env/diagnostics.js`、`src/client/features/artifacts/artifacts.js`、`src/client/app/theme.js`、`src/client/shared/locale.js`、`src/host/routes/translation.js` | 用户 2026-12-06：「菜单会跟着下滑」「简体中文属性没体现」「下划线误导，点击应当展开」「一个会话一条」 | T-20261206-29 | programmer | 完成 |
| T-20261206-32 | P1 | 无文本/坏文字层章（扫描件）点导读/答疑无任何「建前缀」反馈，且每次尝试留下一条空会话 | `src/client/features/sessions/create.js`（no-text/bad-text 分支）、`src/host/routes/chapter.js`、`src/host/chapter-text.js` | 用户 2026-12-06 晚：「这次连建前缀的过程都没了」；notices 18:43 两条 `基础物理下 c01 … 没有可提取的文本`；两个空会话 `ef96531c`/`81089e0d` | T-20261206-33 已修；T-34 已改为扫描件走 `pdf_page` 通读前缀，不再回退；失败时仍有可见提示；空会话复用/清理待做 | programmer | 完成 |
| T-20261206-33 | P2 | `base-session` 失败日志从不落盘：catch 里引用了 try 内的 `book/code/mode`（块级作用域），ReferenceError 被内层 catch 吞掉 | `src/host/routes/chapter.js` 的 base-session catch | 本轮排查时 `~/.dsh/pdfdesk/base-session-errors.log` 始终不存在；代码审阅确认作用域错误 | 无 | programmer | 完成 |
| T-20261206-34 | P1 | 新分支载体：文字层正常走「无 seed 全文 system 段」；扫描件走「pdf_page 通读」前缀；补 agentOptions、修坏分支回收 | `src/host/base-session.js`、`src/host/routes/chapter.js`、`src/host/chapter-text.js`、`src/host/text-tool.js`、`src/client/features/sessions/{index,create}.js`、`test/branch-brief.test.mjs` | 用户 2026-12-06 晚：扫描件也要存前缀，方法是通读全文；T-25「READY 不要显示」+ T-22「输入框留空」；`session-2cf9e31c` 暴露无 seed 分支缺模型 | T-33；T-31 | programmer | 完成 |
| T-20261206-35 | P1 | 拆书角色卡泄漏到章节会话：拆书段改为「库内 cwd + 首条用户消息是拆书提示」双条件 | `src/host/split-role.js`、`test/split-role.test.mjs` | 用户 2026-12-06 晚：Serre c08 导读模型自称拆书员 | T-20261206-15 | programmer | 完成 |
| T-20261206-36 | P1 | 扫描前缀改为「30 秒快速浏览（2 次/16 页/800 字）→ 章节地图 → 无 seed 分支」；base 限制工具、cwd 避开书库 AGENTS.md、旧扫描分支重建 | `src/host/base-session.js`、`src/host/routes/chapter.js`、`test/branch-brief.test.mjs` | 用户 2026-12-06 晚：前缀等 3m45s 太久；前缀应快速浏览做定位（30s）；READY 又出现 | T-20261206-34 | programmer | 完成 |

### 口径补充（2026-12-06 追问后确认）

- **T-20 页数不一致**：沿用双语模式现有的按页判定——译文本来就是按页生成的，页数不会不一致；不要新造一套兜底，覆盖模式复用现有判定与提示。
- **T-21 入口形态**：工具条上**一个按钮 + 下拉菜单**。主栏 PDF 页三项「框选翻译 / 覆盖翻译 / 双语对照」；**右侧预览只有两项**「框选翻译 / 覆盖翻译」（右侧不提供双语）。
- **T-24 进度提示**：用**弹窗**（符合 `pdfdesk-design-system`，要有高级感），不是行内占位或顶部条；文案含「正在等待建立本章会话前缀」＋「每一章的会话功能只需要建立一次，可以帮助省钱」＋转圈。
- **T-25 线索**：`git log` 显示分支最早用 `sessions.fork(baseId, atSeq)`（commit 878d849），8361678 改成 `agents.create({ seed: 前缀, inheritedEventCount, meta.isSeeded })` 之后 READY 轮才出现在历史里；用户确认「以前也不会有这种显示」。先查当前 DSH 的 `sessions.fork` 是否还在、是否不显示继承轮次；若在，评估换回 fork（注意 8361678 换掉它可能另有原因：driver / 持久化）。
- **T-22 角色卡载体**：推荐「注册插件自己的 agent preset」，理由与阻塞点见交接 §2.2；`qa-persona.md` 是全局的，会把每章内容串味，不采用。

### 2026-12-06 宿主能力核查（programmer，只读查源码，未改代码）

- **T-22 可行**：`agents.create({ setup })` 在会话发布前调用 `setup(agent.ctx, agent)`（`dsh-agent-loop` 的 `initializeAgent`），而 `agentCtx.systemPrompt.section({ name, text: () => ... })` 支持**动态文本**回调（`dsh-system-prompt` README「Contribute a prompt section」）。因此可在建分支时按「书/章/模式」闭包注入每章说明，不必把内容塞进输入框草稿；`resume` 后依赖已提交的 system message 保留。工作量：撤 6 个客户端注入点 + 说明文本搬到 Host 侧组织，属独立大单元，建议排在 T-20/21 之后。
- **T-25 不可行（按现有 DSH）**：分叉/种子会话的继承消息**照常显示**——`dsh-client-ui-chat` README 明确在最后一个 `session/end-seed { inherited: true }` 处显示「以上为继承的历史消息」分隔线；`sessions.fork` 与现有 `agents.create({ seed })` 用同一个继承标记（`dsh-session/lib/types/fork.js` 与 Session 构造器自动补 marker），换回 fork 也藏不掉 READY 轮；没有公开 API 能隐藏聊天消息。若要「不显示」，只能改前缀设计（例如不 seed 通读轮、改为系统提示按需读章），属产品级取舍，待用户拍板。

## 2026-12-17 · 笔记 HTML 改版

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261217-01 | P1 | 保存后的笔记页：独立整栏首屏页（锁成一屏、不可上下左右滚动；含零卡片但有真实章节的可写骨架）+ 一页一节/连读/窄屏抽屉 + 语义类型字标；章节页、分栏 `＋`、PDF 阅读器笔记入口均进整栏；卡片操作统一右下角、显式 SVG+文字「跳转原文」进左 PDF / 右笔记分栏、proof/check 折叠与内层步骤展开、检验理解可选可提交、定义无按例子证明按钮、所有类型角标内轨对齐、按书证明走例子的短提示、节切换微动效、退出及切会话返回恢复阅读位置；**生成整章/整节不再自动分栏，状态融入 HTML、目标节局部标记、停止/失败重试/生成过程入口统一、清除 text 字段前缀**；浅色 V3 纸本，深色 A 夜校样，深色首屏松墨续页弱化 | `src/host/note-cover.js`、`src/host/note-reader.js`、`src/host/note-reader-theme.js`、`src/host/note-cards.js`（文本前缀清理）、`src/host/note-projection.js`（`cover` 数据 / 旧数据清理）、`src/host/html-render.js`、`src/host/note-task.js`、`src/host/routes/notes.js`、`src/client/app/use-workbench.js`、`src/client/app/panes/reader.js`（生成动作不拆分）、`src/client/features/notes/view.js`（任务内嵌状态协议/渠道）、`src/client/features/workspace/split.js`、`client.js`（重建）；测试与 `docs/changes/next.md` | 用户 2026-12-17 连续指令、选稿和实机退回：公式真 LaTeX、填满主栏、各入口打开笔记进整栏、空骨架章节也要新首屏、首屏锁定一页；卡片按钮/角标/折叠/检验理解/定义按钮/显式跳转与分栏/动效/位置记忆；生成过程不自动拆栏且融合 HTML 局部更新、text 前缀修正 | 已在本地实现并通过核心/浏览器自查；需重启 DSH 后用户手测 | programmer | 待用户重启验收 |
| T-20261217-02 | P1 | 第九轮实机反馈收口：`**text**：` 彻底清除；标题裸数学/已有 LaTeX 在卡片、目录、封面和下一节全部用 KaTeX 排版；习题 HTML 存在后自动建立每题链接卡（不再显示该卡「生成解答」圆钮，只留跳原文）；例子「全部展开」回标题行右端、例子 footer 与定理/定义一致；生成解答选题面板公式正常；split 笔记页也由 HTML 占满并把宿主上下按钮收进 HTML `⋯` 菜单/生成卡；侧栏 PDF 工具栏展开收起加 160ms 动效 | `src/host/note-projection.js`、`html-render.js`、`note-cover.js`、`note-reader.js`、`note-reader-theme.js`、`exercise-note-cards.js`、`routes/notes.js`、`routes/artifacts.js`、`src/client/features/notes/exercise-picker.js`、`view.js`、`src/client/features/reader/side.js`、`src/client/app/theme.js`、`client.js`；测试与 `docs/changes/next.md` | 用户 2026-12-17 09:0x 连续实测反馈与确认：习题 HTML 生成后自动建立每题卡片、仅清习题卡「生成解答」；标题缺定界符需补；按钮融入 HTML、HTML 占满分栏；展开收起要丝滑 | 已在本地实现；全仓 184/184 测试文件通过；需重启 DSH 后用户手测 | programmer | 待用户重启验收 |
| T-20261217-03 | P1 | 第十轮实机反馈收口：OCR 漏页的分节起点纠正（c06 p5 定义/例归 §6.2，11 张习题二卡都在 §6.2；§6.1 只剩 12 卡）；旧习题 md `**题.**/**解.**` 解答归入解答面板、星标进题头、旧 HTML cache 版本 22→23 自动重渲染；标题裸数学转规范 TeX（`x_0`/`\operatorname{Orb}`/希腊命令）、`**` 题号清理、封面 KaTeX 作用域与字距；笔记控件悬停/焦点功能解释浮层；例子点击展开修复 + `::details-content` 160ms 折叠动效；主栏顶部 PDF 工具栏 160ms FLIP 动效；分栏 `+` 打开笔记回退为留在分栏；client.js 重建 | `src/host/note-projection.js`（`effectiveSectionsOf`）、`note-task.js`（按节页窗）、`exercise-bank.js`、`exercise-page.js`、`html-render.js`、`routes/artifacts.js`（renderer 23）、`note-cards.js`、`note-reader.js`、`note-reader-theme.js`、`note-cover.js`、`src/client/features/notes/view.js`、`src/client/features/workspace/split.js`（恢复基线）、`src/client/features/reader/reader.js`、`src/client/app/theme.js`、`client.js`；新测试 `note-section-index`、`note-title-math` 与 `docs/changes/next.md` T-03 | 用户 2026-12-17 10:0x–10:3x 实机反馈：标题仍不像标准 LaTeX、标题 `**`、第二节定义跑第一节且习题卡“又不见”、旧 HTML 解答混入题干与星标在题干、例子无法展开且折叠需动效、主栏顶栏需动效、分栏 `+` 跳主栏、菜单/按钮需悬停解释 | 已实现并全仓 185/185 测试文件通过；无真实浏览器 E2E/截图；待重启 DSH 手测 | programmer | 待用户重启验收 |

证据与未覆盖见 `docs/changes/next.md` 的 T-20261217-01、T-20261217-02、T-20261217-03。

**下一会话先读 `docs/changes/next.md` 的 T-20261217-03**：先请用户重启 DSH 手测（旧 c05 HTML 在 Host 载入新代码后首次打开自动按 renderer 23 重渲染）；本环境未取得真实浏览器截图/E2E，悬停浮层、`::details-content` 折叠动效、主栏工具栏 FLIP、菜单窄屏和真实 React 消息时序尚未真机确认。T-20261217-02 中“分栏 `+` 进整栏”已被用户本轮纠正，现行行为是 `+` 留在分栏；旧问题「习题卡来源」仍按用户 09:0x 确认：习题 HTML 生成后自动每题建卡。

## 2026-12-17 · FLUX 聊天面板接入

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261217-04 | P1 | 将已确认的 FLUX 聊天设计接入 PDF阅读插件章节聊天窗：真实章号/书章标题索引栏；助手无气泡、F/YOU 编号 rail、蓝底切角用户块与仅真实产物/答案卡触发的蓝勾解答样式；全部真实功能保留为安静操作条；真实遥测改成 FLUX 步数/速度/token/缓存/窗口条；FLUX 浅/深色随宿主流转、900px 阅读列、容器查询窄栏、保留入场取消重播；不改宿主标签/其他页面/路由/locale/存储/schema | 新增 `src/client/features/chat/flux-style.js`；改 `src/client/app/theme.js`、`src/client/features/chat/{pane,message,status-bar,session-panel,attachments}.js`、`client.js`（重建）；更新 `test/chat-{card,chapter,chrome,concepts,pane,session-panel,status-bar}.test.mjs`；新增 `test/flux-chat.test.mjs`；`docs/changes/next.md` T-04 | 用户 2026-12-17 六项确认（只改聊天窗 / 真实数据 FLUX 索引栏 / 全保留按 FLUX 重排 / 跟随宿主双主题 / FLUX 尺度+窄栏自适应 / 保留入场取消重播）与开工确认 | 已实现；全仓 186/186 测试文件通过；本会话未重启运行中的 DSH，需用户重启后手测宽窄栏/深浅色与真实交互 | programmer | 待用户重启验收 |

证据与未覆盖见 `docs/changes/next.md` 的 T-20261217-04。**客户端改动需重启 DSH 后生效；本会话未取得真实浏览器截图/E2E，宽整栏与窄分栏的浅/深色、真实流式时序、产物/收入笔记/引用/懂了吗等真实点击需用户重启后手测。**

2026-12-17 重启后用户截图反馈两项并已修复：①聊天不能进主栏——现单栏中 litTab 为 chat 时由 `ReaderView.chatStage` 用同一 `ChatPane` 占满主栏，并保留 tab strip/视图入口、隐藏背后 PDF 专用工具；②聊天可一直向下滑——删除 assistant 入场 `::after` 在动画结束后仍以 `translateY(340%)` 撑大滚动区的溢出源。详见 `docs/changes/next.md` T-20261217-04 的「实机反馈修正」；client.js 已重建，全仓 186/186 测试通过，待用户再次重启验收。

## 2026-12-17 · 顶部标题栏 / 工具栏自动收起

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261217-05 | P1 | 按《收起顶栏-实现交接》落地 M1–M4：新增轻量纯 reducer + `useChromeAutoHide(rootRef)`，仅切 `.md-root[data-chrome-collapsed="true"]` 与临时 `inert`；滚动向下 4px 累计锁存、320ms settle 防布局钳位回弹、分栏 `every`、短页、顶部 26px 热区、顶栏/中缝悬停、滚轮向上/真实上滑/回顶召回、菜单与 body portal 强制展开、工具托盘开关保持、240ms 高度/位移过渡、reduced-motion、顶部中点提示。不含 M5 iframe 滚动桥接，不改业务组件/按钮/主题/数据。 | 新增 `src/client/app/chrome-autohide.js`、`test/chrome-autohide.test.mjs`；改 `src/client/app/workbench.js`（仅接一行 hook）、`src/client/app/theme.js`（仅追加折叠 CSS）、`client.js`（重建）、`docs/changes/next.md` | 用户 2026-12-17 指令「按这个交接实现一下顶部标题栏的自动收起」；`layout-shell-三案/收起顶栏-实现交接.md` | 已实现；仓库全仓 187/187 测试文件通过；独立 Chrome 159 真实夹具 59/59 + reduced-motion/失焦清理 7/7，有 1280/1600/1920 深浅色实拍；运行中的 DSH 未重启 | programmer | 待用户重启验收 |
| T-20261217-06 | P1 | 接续用户实机反馈补齐自动收起：①M5 让笔记/习题/星图等 sandbox iframe 的真实内滚经独立 `pdfdesk-inner-scroll` 几何报告驱动 chrome，聊天 `.md-flux-stream` 直接内滚同规则，单独全屏白纸滚轮向下收工具条并折 gap、向上召回；活跃/未滚动 iframe 按 every 与 PDF 同组。②悬停 DSH 原生 Windows 标题条也能召回插件顶栏，离开保留区给 600ms linger，回顶栏取消、下滚立刻收；向上越界拖拽区只认 hostTop、不被当侧边离开。③深色 FLUX 聊天/模型与回退菜单/option 全盘换夜校样绿墨与柔黄绿（浅色不变）。不改宿主原生条、业务状态/按钮/数据 schema。 | 改 `src/client/app/chrome-autohide.js`、`src/client/app/theme.js`（仅折叠 CSS 与白纸 gap）、`src/client/features/chat/flux-style.js`（仅深色 token/门户颜色）、`src/host/html-render.js`（bridge HTML 追加独立几何 reporter）、`src/host/routes/artifacts.js`（renderer 23→24）、受影响 HTML/聊天/自动收起测试、`client.js`（重建）、`docs/changes/next.md` | 用户 2026-12-17 实机反馈与指令「M5 iframe 内滚动、单独全屏白纸触发，DSH 原生条也展开，否则现在有点敏感肌，移一下就取消展开了；聊天配色适配一起做了」；早先确认「全盘夜校样适配」 | 已实现；全仓 187/187 测试文件通过；独立 Chrome 159 实际源码夹具 v2 57/57、旧 M1–M4 回归 60/60、reduced-motion/窗口失焦 10/10；已保存深浅色与不同布局截图；运行中的 DSH 未重启 | programmer | 待用户重启验收 |
| T-20261217-07 | P1 | 用户反馈分栏中缝一移上去就误展开，并要求在设置菜单阅读页加开关让用户自行选择自动展开/收回：把 `.md-split-divider` 从 `CHROME_KEEP_SELECTOR` 移除，使中缝不再召回/保持/延后收顶栏；新增「设置 → 阅读 → 顶部工具栏自动收起」开关（默认开，`pdfdesk:chrome-auto-hide` `'1'/'0'`，跨 reload 保留），实时控制整个自动收起 hook，关闭后 PDF/聊天/iframe 滚动均不折顶栏、无强制 inert，开启后从下一次下滑恢复；保留手动收起、分栏拖拽和相关 DOM/样式。 | 改 `src/client/app/chrome-autohide.js`、`src/client/features/settings/prefs.js`、`src/client/features/settings/dialog.js`、`src/client/shared/storage-keys.js`、`src/client/shared/locale.js`、测试 `test/chrome-autohide.test.mjs`、有意更新 `test/arch/snapshot.json`、`client.js`（重建）、`docs/changes/next.md` | 用户 2026-12-17 实机指令「中间那条改变比例的线不要影响展开与收回，现在一移动到中间那条线上就会展开工具栏，设置菜单阅读栏增加一个开关给用户自己选择是否自动展开收回」；取代 T06 中中缝上下段悬停召回/保持的旧规则 | 已实现；仓库 187/187 测试文件通过、`chrome-autohide` 94 checks、架构快照仅增 2×2 locale 键与 1 个偏好键；独立 Chrome 159 v3 分缝/开关 27/27、真实设置组件 UI 13/13、旧回归 58+57+10；运行中的 DSH 未重启 | programmer | 待用户重启验收 |
| T-20261217-08 | P1 | 用户反馈「聊天不能在主栏」并补充「还有白纸也不能在主栏」：修复 T04 只改渲染未改入口的问题。单栏 `聊天` 入口改为把 chat 作为主栏 lit tab（focused pane，保持 single，已有副本原地复用）；白纸入口改为把 blank 放主栏并用真实 `BlankPane` 挂 `blankStage`，ReaderView 接该 stage 并隐藏隐藏 PDF 顶栏；切回单栏/视图切换时保留聚焦 chat/blank，不再退回 PDF；分栏 pane 的 `＋` 聊天/白纸仍保持本栏。旧右栏副本可正确点亮到主栏，无数据迁移。 | 改 `src/client/features/workspace/layout.js`、`src/client/app/panes/reader.js`、`src/client/features/reader/reader.js`、`src/client/features/workspace/split.js`、受影响测试 `test/workspace-split.test.mjs`、`workspace-layout.test.mjs`、`chat-act-queue.test.mjs`、`blank-open.test.mjs`、`notebook-tab.test.mjs`、`html-tab.test.mjs`、`client.js`（重建）、`docs/changes/next.md` | 用户 2026-12-17 实机指令「聊天不能在主栏，需要修复一下」「还有白纸也不能在主栏的问题」；取代 T04 仅渲染的局部处理及旧 P3/P1.5b 的 chat/blank 右栏强制规则 | 已实现；全仓 187/187 测试文件通过；workspace-split 357、workspace-layout 120、chat-act-queue 63、blank-open 6、notebook-tab 91、html-tab 69；本轮未做新主栏实机/E2E，运行中的 DSH 未重启 | programmer | 待用户重启验收 |

证据、截图路径、契约影响与未覆盖项见 `docs/changes/next.md` T-20261217-05 与 `.dsh-scratch/chrome-autohide/verify-results.json`、`shots/`。**客户端改动必须重启 DSH 后生效；下一步请用户重启实测单栏/分栏真实 PDF、视图与 `＋` portal 菜单、工具托盘保持、短页/放大、减少动态偏好及退出清理。iframe 内滚动（笔记/习题/聊天）按交接留作独立 M5，不在本轮。**

T-20261217-06 的证据、截图、契约与未覆盖项见 `docs/changes/next.md` T-20261217-06 与 `.dsh-scratch/chrome-autohide/verify-v2-results.json`、`verify-v2.log`、`shots-v2/`。**本次同时改了客户端与 Host：旧缓存产物按 renderer 24 下次打开自动重渲染；两份改动都要重启 DSH 才加载。下一步请重启后实测：在笔记/习题/星图 iframe 内向下滚与向上滚；直接滚聊天记录；单独全屏白纸滚轮（手形拖动平移尚未接管，见风险）；鼠标悬停 DSH 原生标题栏展开、移到正文后约 600ms 才收、缓冲中回顶栏取消；深色聊天仅变墨绿纸/柔黄绿块/暖白字，浅色保持原样。**

T-20261217-07 的证据、截图、契约影响与未覆盖项见 `docs/changes/next.md` T-20261217-07 与 `.dsh-scratch/chrome-autohide/verify-v3-results.json`、`verify-settings-ui-results.json`、`shots-v3/`。**本次只改客户端与文档/测试：重启 DSH 后请实测①双栏 PDF 向下读收起后，鼠标移到中缝上半/下半段不再展开，停在线上也不阻止正常收回；拖动中缝仍能改比例。②设置 → 阅读出现「顶部工具栏自动收起」开/关，切换立刻生效且重开后保留；关掉后在 PDF、聊天、笔记 iframe 内下滚都不会自动收顶栏，仍可手动收；重新打开后下一次下滑恢复自动收起。**

T-20261217-08 的证据、契约影响与未覆盖项见 `docs/changes/next.md` T-20261217-08。**修复的是「聊天/白纸仍被入口强制放进分栏右栏」：重启 DSH 后请实测①单栏点「聊天 / 开始聊天」或主标签行「＋ → 开始聊天」，聊天应整栏铺满主栏，原 PDF 留在标签里可切回；旧的在右栏的聊天再点开也应整栏显示。②单栏点「＋ → 白纸 / 新建白纸」或从悬浮白纸列表点开，白纸应整栏显示真实画布与自己的工具条，不再跳到右边分栏。③单栏点视图切分栏再切回，当前聊天/白纸应保留在切换后的可见栏/主栏，不再变回 PDF；分栏内各栏自己的＋聊天/白纸仍应留在该栏。**

## 2026-12-17 · 语音听写切片（通用会话之前置单元）

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261217-09 | P1 | 给所有现有插件聊天输入框接入 DSH 官方语音听写：仅官方语音已就绪时显示麦克风；录音条含取消、实时波形、停止；停止后经官方 `remote.speech.transcribe` 转成可编辑草稿，插入原光标，不自动发送；草稿被修改则保留待插入并显式确认/丢弃；权限拒绝/设备缺失/中断/空识别/超长有反馈，失焦/切 scope/Escape 取消。作为通用会话语音的独立可复用前置模块，不改宿主原生输入框与官方插件。 | 新增 `src/client/features/chat/voice-input.js`、`test/chat-voice.test.mjs`；小改 `src/client/features/chat/{pane,flux-style}.js`、`src/client/shared/locale.js`（各新增 20 文案键）、`test/chat-pane.test.mjs`、`test/arch/snapshot.json`；重建 `client.js`；记录 `docs/changes/next.md` T-09；原件备份及仅语音回退补丁在 `.dsh-scratch/voice-rollback/` | 用户确认的语音范围与行为：所有插件聊天输入框、官方同款可编辑听写、不自动发送、未就绪直接隐藏；用户指令先做语音形成可回退检查点，再分批做通用会话 | 已实现；全仓 188/188 测试文件通过；独立无头 Chrome 159 假麦克风+mock 官方 speech Remote 夹具 9/9；真实 DSH 中的真实麦克风与云端/本地转写需重启后用户手测 | programmer | 待用户重启验收 |

语音切片证据、未覆盖和回退方式见 `docs/changes/next.md` T-20261217-09 与 `.dsh-scratch/voice-ui/verify-results.json`、`shots/recording-{light,dark}.png`、`shots/conflict-light.png`。**客户端改动必须重启 DSH 后生效；请先重启实测官方语音就绪时章节聊天输入框的麦克风、录音条、停止转写、插入可编辑草稿；不要自动发送，官方语音未就绪时不应出现麦克风。** 语音验收前不进入默认聊天模式通用会话的代码改动。**21:43 三次实机退回修正**：根因确认为官方 speech namespace 是独立 Cordis 服务 `remote.speech`，不是根 `remote.speech` 属性；改为 `get('remote.speech')`，夹具同步覆盖并通过 9/9、chat-voice 22 checks；同时去掉输入框原生 resize 斜纹与消息区底边宽拖拽灰带（不可见拖拽仍可调高）。新产物 SHA-256 `68857FEB7F88DF1DDD0757F14F79375DD8719BBC76D323062C7A46EF52DC8460`，详见 `docs/changes/next.md` T-09 修正三；仍待用户彻底重启后验收。**21:50 实机确认麦克风已出现；拖拽区改细为悬停2px线，FLUX拖拽不再二次预留140px，可拖回原底部；`chat-chrome` 64 checks，最新 `client.js` SHA-256 `75F32705255B5654A0EA3C73176E3304AABED8A65F912D6EF057A15D853A4089`，待重启手测拖拽。**

**用户验收记录（2026-12-17 晚）**：用户确认语音切片「ok」，麦克风已在真实 DSH 窗口截图出现，完成本轮验收；正式状态：T-20261217-09 语音功能已验收，仅保留“真实 DSH 语音转写/演示手感”的常规手测提醒。

## 2026-12-17 · 通用会话（原生聊天模式）分批实现

> 产品确认稿、技术锚点与建议批次已完整落盘：[GENERAL-CHAT-HANDOFF.md](GENERAL-CHAT-HANDOFF.md)。压缩上下文后先读此文件，再读本表；G1 已实现待用户重启验收，G2–G5 尚未开工。

| ID | 优先级 | 执行单元 | 影响范围 | 验收来源 | 依赖 | 承接 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-20261217-10A | P1 | G1 通用会话地基：磁贴入口；工作区选择与按天会话页；新建原生聊天模式会话并打开主栏聊天；发送/流式/停止/重命名；与原生历史同一会话；版本门槛 | `src/client/features/general/{model,state,registry,pane,style}.js`；`app/{workbench,theme,use-workbench}.js`；`shelf/shelf.js`；Host `stores/general.js`、`routes/general.js`、`config/registry/context/contracts/index`；`package.json` engines；locale/测试/`client.js` | 用户逐批确认的产品口径 + `docs/GENERAL-CHAT-HANDOFF.md` §1–4、§7 G1 | 语音切片已落地 | programmer | 待用户重启验收 |
| T-20261217-10B | P1 | G2–G5：管理/搜索/回收站；附件库与 PDF 附件阅读；通用聊天展示（语义分段/思考/模型与联网）；书库只读工具；问题 HTML 全流程、多文档、反馈回到聊天 | 按各批另行细化，不与 G1 混做 | 同上 §3–7 | G1 稳定后按批推进 | programmer | 进行中（G2 待验收；G3 切片 A–Q 已实现，新增 Q `general_attachment_read` 只读列出/读取本会话附件（文本/PDF 文字层/常见图片），**PDF 附件内嵌**已在 G3-PDF-EMBED 实现（主栏 PDF 页签、翻页/缩放、新标签回退）；**按模型能力黄牌**已在 G3-MODEL-CAPABILITY-WARNING 实现（Host `llm.resolveModelInfo` 可选 `inputModalities`，缺失保守黄牌）；**真 per-session 联网开关**仍无公开 API（G3-WEB-TOGGLE 仅核查）；G4 已完成 A+B 目录元数据/开关与 C `general_library_read` 真只读工具（list/toc/text/pages/notes/annotations/bookmarks/artifacts/artifact/reading/journal）；G5 已完成 1–3、4A 文档页签/重命名/移除、4B 单题重答改题补充、4C HTML 反馈引用条、4D 普通模式手动整理与多文档主题分流、4E 普通追问改题路由/星图关键词刷新/HTML 内容搜索；G6 本地 UI 收口 G6-UI-GENERAL-SHELF-ALIGN 已完成（热力图同封面磁贴+拖拽、列表章节壳/面包屑、浅色超淡蓝软蓝、深色夜校绿、底部遥测、加号右移、说明去句号、深色黄绿气泡）；**真实模型/DSH 重启手测与正式发布级收口未做**） |

**T-20261217-10A 证据（2026-12-17 晚）**：G1 已实现并构建，完整改动记录、契约影响、风险与 CHANGELOG 草稿见 `docs/changes/next.md` 的 T-20261217-10A。最终 `client.js` 为 2,817,085 bytes / 2,751.1 KB，SHA-256 `88A1CE60800575938CBB12BFE59A578BF22C7CA1F9DFF47C9952561F46F96EC2`。本地全仓 `node test/*.test.mjs` → 191/191 文件通过；新增 `general-store` 13 checks、`general-routes` 11、`general-chat` 21、`empty-shelf` 10；架构快照 `routes=129/prefix=3/zh=en=1608/localStorage=53/endpoints=109`。独立无头 Chrome 159 实源码 + mock 原生 Session/Workspace 服务夹具 `.dsh-scratch/general-ui/verify.mjs` → 28/28，覆盖工作区选择/记忆、按具体日期分组、原生 `chat` 新建、流式/最终答案、停止、重命名、首条后入列、较早历史、离开重开、切工作区及 1280/1600/1920 浅深色无溢出；截图在 `.dsh-scratch/general-ui/shots/`，结果在 `.dsh-scratch/general-ui/verify-results.json`。本轮**未重启用户运行中的 DSH**，需重启后真机验收；G2–G5（置顶/归档/回收站/搜索、附件、书库只读、问题 HTML 等）未开工。G1 只收录经磁贴创建并写入 `~/.dsh/pdfdesk/general/sessions.json` 的原生会话，不回溯导入纯原生侧栏创建的聊天；工作区下拉来自 bootstrap，原生侧栏新增工作区后可能需刷新插件。

**T-20261217-10B · G2 证据（2026-12-17 晚）**：G2（置顶/取消置顶、归档/恢复、删除到插件回收站/逐条恢复/确认清空、列表内联重命名、标题+聊天正文关键词搜索/片段高亮/正文命中跳转、取消旧请求）已实现，完整记录、契约影响、风险与 CHANGELOG 草稿见 `docs/changes/next.md` 的 T-20261217-10B。最终 `client.js` 为 2,865,493 bytes / 2,798.3 KB，SHA-256 `CA2E9B4F2C305DE4FCF7ADFE7EE2D89FEFA7DE4CFFC3C9756DE402E5AA185B5F`。全仓 `node test/*.test.mjs` → 191/191 文件通过；`general-store` 20 checks、`general-routes` 17、`general-chat` 32；架构快照 `routes=130/prefix=3/zh=en=1641/localStorage=53/endpoints=110`；`GeneralStore` schema v1→v2 新增 `trashedAt`；新增 `/pdfdesk/general/trash/clear`。独立无头 Chrome 159 实源码 + mock 原生 Session/Workspace 夹具 `.dsh-scratch/general-ui/verify.mjs` → 45/45；G2 截图 `g2-pinned-light-1600.png`、`g2-search-light-1600.png`、`g2-trash-light-1600.png`、`g2-trash-confirm-light-1600.png`。**未重启运行中的 DSH**，G2 待用户重启验收；G3–G5 未开工。已知边界：回收站清空只删插件注册表行，不删原生会话日志/文件；正文搜索跳转定位首条同词消息（宿主 `sessions.search` 不返回消息序号）；HTML 内容与附件文件名搜索数据源待 G3/G5。

**T-20261217-10B · G3 切片 A 证据（2026-12-17 晚）**：每通用会话独立附件库（`general/attachments/<sessionId>/`）完成第一切片：新增 Host store `general-attachments.js`、`/pdfdesk/general/attachments` GET/POST、`/file` GET、`/remove` POST（library-free），新增客户端 `features/general/attachments.js` 与 `GeneralAttachmentsPanel` 顶部「附件」面板（上传任意类型/base64、列表、文件名+大小、外链打开/预览、移除），全部 50MB/空文件/会话 id/安全 basename/同名后缀/原子写清洗；与章节附件库分离。最终 `client.js` 为 2,877,904 bytes / 2,810.5 KB，SHA-256 `9B07BF2D89F8D71A8FCF57DA0404A66FE3043DBF50148E5267E764C11B672929`。全仓 `node test/*.test.mjs` → 192/192 文件通过；新增 `general-attachments.test.mjs` 20 checks，`general-chat` 33 checks；架构快照 `routes=133/prefix=3/zh=en=1654/localStorage=53/endpoints=112`；`check-routes`/`check-keys`/`check-deps`/`release-guard`/`stores.test` 全过。完整记录与风险见 `docs/changes/next.md` 的 G3 切片 A。**G3 只完成切片 A，不是全量**：尚未做输入框 `＋`/拖拽/粘贴、草稿 chip 与发送自动入库、AI 知库位置/读取附件工具、模型兼容黄牌、PDF 内嵌阅读、附件文件名接入搜索；本轮按用户要求未再启动需授权的 headless Chrome，面板真实浏览器交互未 E2E，G1/G2 的 45/45 浏览器证据为上一轮未改源码前采集。G4–G5 未开工。

**T-20261217-10B · G3 切片 B 证据（2026-12-17 晚）**：通用输入框 `＋` 添加/拖入/粘贴文件进入草稿 chip（文件名、大小、× 移除；50MB 超限提前拒绝）和发送时上传到每会话库（先上传成功、再原生 prompt；接受后清草稿/刷新面板；上传或 prompt 失败保留草稿并 best-effort 回滚本轮新增文件）已实现；新增 3 个 locale key（中英各 1657），无新路由/存储键。最终 `client.js` 为 2,889,087 bytes / 2,821.4 KB，SHA-256 `9A69968CEFE1540120C4B9AC3C93ADB93DE12B68CFE64C5B3D06157ED60B6B78`。全仓 `node test/*.test.mjs` → 192/192；`general-chat.test.mjs` 34 checks、`general-attachments.test.mjs` 20 checks；架构快照 `routes=133/prefix=3/zh=en=1657/localStorage=53/endpoints=112`。完整记录/风险见 `docs/changes/next.md` 的 G3 切片 B。**仍非完整 G3**：AI 尚不知道库位置/不能读取附件，无模型兼容黄牌，PDF 附件未接插件阅读器，附件文件名未接搜索，回收站不移动附件文件；本轮未启动需授权的 Chrome，composer 上传/拖/粘贴/回滚只有 Host HTTP 测试与源码接线，未做浏览器 E2E；G4–G5 未开工。

**T-20261217-10B · G3 切片 C 证据（2026-12-17 晚）**：新增 Host 路由 `/pdfdesk/general/attachments/search`（按 workspaceId+q 搜附件文件名、不读内容、跳过 trash、已挂 library-free 前缀），`features/general/attachments.js` 的 `searchGeneralAttachmentNames`，`generalSearchHits` 第四来源 `attachment`，搜索 UI 来源「附件名」及点击后 `openAttachments` 自动展开当前会话附件库。最终 `client.js` 2,891,022 bytes / 2,823.3 KB，SHA-256 `DAB699DB44DBBDEEDDFF28E6C8E3F5E1B9F394DDD776C65ADCD98E83D70B8359`。全仓 192/192；`general-attachments` 24 checks、`general-chat` 36 checks；快照 `routes=134/prefix=3/zh=en=1658/localStorage=53/endpoints=113`。完整记录/风险见 `docs/changes/next.md` 的 G3 切片 C。仍未做 HTML 内容搜索、AI 读附件工具/库位置注入、模型兼容黄牌、PDF 内嵌阅读、语义分段/思考/模型联网与 G4–G5；本轮未启动需授权 Chrome，未新增浏览器 E2E。

**T-20261217-10B · G3 切片 D 证据（2026-12-17 晚）**：草稿附件 chip 增加 object URL 可点击新标签预览/打开（`URL.createObjectURL`/`URL.revokeObjectURL` 在移除、发送接受、卸载时释放；未发送仍只存在内存/不入库）；`style.js` 增加 `.md-gen-draft-open`；无新路由/键/依赖。最终 `client.js` 2,892,817 bytes / 2,825.0 KB，SHA-256 `20451F7AB3C4355779869D075B29491A2D8E81268F2C38D3A7CFBBB411D4A029`。`general-chat` 36 checks、`theme-scope` 17 checks、全仓 192/192；快照仍 `routes=134/prefix=3/zh=en=1658/localStorage=53/endpoints=113`。仍未做浏览器 object URL 预览 E2E，未启动需授权 Chrome；AI 读附件/库位置、模型黄牌、PDF 内嵌、语义分段/思考/模型联网、HTML 搜索与 G4–G5 仍未动。

**T-20261217-10B · G3 切片 E 证据（2026-12-17 晚）**：`model.js` 新增 `splitAssistantSegments`（顶层空行分段、标题跟正文、松列表合并、fenced code/$$ math/表格内部空行不拆）；`GeneralChat` 对最终 AI 消息按块渲染多气泡并保持高亮/编号，用户与流式不拆。最终 `client.js` 2,896,131 bytes / 2,828.3 KB，SHA-256 `BE4D62A2295822496460D746D0F7D166B679D808F33C8F2EA79D0028ED4F9ABF`。`general-chat` 41 checks，全仓重跑 192/192（第一次 note-task 既有环境性 EPERM，单跑通过）；快照不变 `134/1658/53/113`。完整记录/风险见 `docs/changes/next.md` G3 切片 E。仍是客户端 Markdown 块分段而非 AI 语义协议；思考按钮、模型/推理/联网、AI 读取/库位置提示、模型黄牌、PDF 内嵌、HTML 搜索与 G4–G5 仍未动；本轮未启动需授权 Chrome，无新增浏览器 E2E。

**T-20261217-10B · G3 切片 F 证据（2026-12-17 晚）**：`generalReasoningByKey` 从原生 `assistant/message` reasoning/thinking 块与 live `reasoning-delta` 取真实 reasoning 文本（不合成）；`GeneralChat` 对原生 reasoning 非空的助手消息显示默认折叠的「思考过程」按钮（第一段/流式实时消息，aria-expanded，点击展开 `<pre>`），无 reasoning 不显示；`generalThinking` 中英各 1 key，CSS token-only。最终 `client.js` 2,902,010 bytes / 2,834.0 KB，SHA-256 `06E8B83B36C5F4FC70F4A5A15C16DF2E5ADA9EF0528D66BA1F733684CF1427FC`。`general-chat` 44 checks，全仓 192/192；快照 `routes=134/prefix=3/zh=en=1659/localStorage=53/endpoints=113`。仍未做真实 provider reasoning 时序/Chrome E2E；模型/推理强度/联网控制、AI 读附件/库位置、模型黄牌、PDF 内嵌、HTML 搜索与 G4–G5 未动。

**T-20261217-10B · G3 切片 G 证据（2026-12-17 晚）**：把附件面板/输入区关于“模型可读”的过度暗示改为诚实现状——中英 `generalAttachmentsHint` 更新，新增 `generalAttachmentsNotReadable` 提醒当前聊天 AI 还不能读取附件内容、发送只保存到会话库；`GeneralChat` 有草稿附件时在输入框上方渲染 `.md-gen-draft-warning` role=status；仅 UI/文案，无后端/模型能力；locale 中英各 1660。最终 `client.js` 2,902,933 bytes / 2,834.9 KB，SHA-256 `A1808A160CBB8900F146775AEBA673B0ED6917FFBFA304875FBE3D7B7D2ACB71`；全仓 192/192；快照 `routes=134/prefix=3/zh=en=1660/localStorage=53/endpoints=113`。完整记录与风险见 `docs/changes/next.md` G3 切片 G。仍未实现 AI 读附件/库位置/模型黄牌/PDF 内嵌/模型推理联网/HTML 搜索/G4–G5；本轮未启动需授权 Chrome，无新增浏览器 E2E。

**T-20261217-10B · G3 切片 H 证据（2026-12-17 晚）**：`GET /pdfdesk/general/attachments` 新增附加字段 `dir`（真实会话库目录）；附件面板显示库位置/等宽路径并可复制（`navigator.clipboard.writeText`，已复制/失败状态），新增 4 个中英 locale key（各 1664），无新路由/存储键。最终 `client.js` 2,905,745 bytes / 2,837.6 KB，SHA-256 `56712070B39E78F0F703AFFD29A7F8A3BC3A2DE1B17C18187FC052AB0D75D1E7`；`general-attachments` 25 checks、`general-chat` 45 checks、全仓 192/192；快照 `routes=134/prefix=3/zh=en=1664/localStorage=53/endpoints=113`。完整记录/风险见 `docs/changes/next.md` G3 切片 H。仍只是用户可见路径，AI 仍不能读附件/不知道库位置；模型/推理/联网控制、模型黄牌、PDF 内嵌、HTML 搜索与 G4–G5 未动；本轮未启动需授权 Chrome。

**T-20261217-10B · G3 切片 I 证据（2026-12-17 晚）**：附件面板图片类（`kind==='image'`）在名称前加 28×28 `img.md-gen-att-thumb`（走 Host file URL，loading=lazy），草稿条里 `image/*` File 用 object URL 加缩略图；`.md-gen-att-open` 改 row+center 并加 `.md-gen-att-text/.md-gen-draft-text`；无新 locale/路由/key/依赖。最终 `client.js` 2,906,801 bytes / 2,838.7 KB，SHA-256 `3216364E46C15FCCF0F3AC0E04546DE9C75ACE90DB010D8DC0B543C31C1819F0`。`general-chat` 45 checks、`theme-scope` 17、全仓 192/192；快照不变。未做浏览器缩略图/深色视觉 E2E；AI 读附件/模型推理联网/模型黄牌/PDF 内嵌/HTML 搜索与 G4–G5 仍未动；本轮未启动需授权 Chrome。

**T-20261217-10B · G3 切片 J 证据（2026-12-17 晚）**：`GeneralChat` 附件面板打开时挂 `window.keydown`，仅 Esc `preventDefault` + `setAttachmentsOpen(false)`，cleanup 移除监听；不清草稿/不上传/不取消回答，其它 Esc 行为不动；无新 locale/route/键/样式。最终 `client.js` 2,907,212 bytes / 2,839.1 KB，SHA-256 `9709339771A21978E5F323A5EC0C60E9DA13339EA800DCB4705BFF5886BF075F`；`general-chat` 46 checks，全仓 192/192；快照仍 `routes=134/prefix=3/zh=en=1664/localStorage=53/endpoints=113`。未做 Esc 真浏览器/宿主冲突 E2E；G3 剩余与 G4–G5 仍未动。

**T-20261217-10B · G3 浏览器夹具补验（用户允许弹窗后，2026-12-17 晚）**：重建当前 G3 源码夹具并补 scratch mock 附件端点后，在 `danger-full-access` 下跑 headless Chrome `.dsh-scratch/general-ui/verify.mjs` → **56 checks, 0 failures**：原 G1/G2 45 checks 全过；新增 11 条 G3 浏览器检查覆盖原生思考按钮折叠/展开/再折叠、附件面板库路径+诚实提示+复制按钮、面板上传/列表/移除、Esc 关闭不改输入区、草稿 object URL 预览+1 张图片缩略图+警告、发送先入库后 prompt/清 chip、prompt 拒绝保留草稿并回滚新上传、两段回答两个完整气泡且思考按钮只增 1。新截图 6 张 `shots/g3-thinking-1600.png`、`g3-attachments-empty-1600.png`、`g3-attachments-one-1600.png`、`g3-draft-attachments-1600.png`、`g3-rollback-1600.png`、`g3-segmented-1600.png`；已人工查看草稿截图。完整记录见 `docs/changes/next.md` 的「G3 浏览器夹具补验」。这是 mock Host/Session 浏览器夹具，不是真实 DSH/真实模型；未点击剪贴板复制、未做真实深色 G3 面板/真实新标签/系统文件选择器；未改业务代码或包版本。

**T-20261217-10B · G3 切片 K 证据（2026-12-17 晚）**：`GeneralChat` 接入 DSH 公开 Client Service `modelDirectories.directoryFor(sessionId)` → `ModelDirectory.store/load/select`，输入框上方新增原生模型下拉与推理强度下拉（模型目录 groups/models 与 reasoning.efforts/defaultEffort；切换只调用该会话 select，不动 page 偏好/全局默认/预设）。新增 6 个中英 locale key（各 1670），token-only 样式；`general-chat.test.mjs` 47 checks，全仓 192/192，快照 `routes=134/prefix=3/zh=en=1670/localStorage=53/endpoints=113`；`client.js` 2,916,939 bytes / 2,848.6 KB，SHA-256 `B2291B78677D7322B7EAE9249D0811EB9885B453FC7D997FB7285495467748B8`。scratch mock `modelDirectories` 后 headless Chrome 夹具 **60/60 checks**（新 4 条模型 initial/切模型/切回/切 effort），截图 `shots/g3-model-controls-1600.png`（已看）。完整记录/风险见 `docs/changes/next.md` G3 切片 K。仍无联网开关（DSH web 工具 enablement 是 Host 配置 + provider searchReady 可见性，未发现 per-session toggle）、AI 读附件、模型兼容黄牌、PDF 内嵌、HTML 搜索与 G4–G5；mock 模型目录不是真 provider。

**T-20261217-10B · G3 切片 L 证据（2026-12-17 晚）**：新增 Host 回调 `generalWebStatus(provider)`（`ctx.get('web').searchReady(route)/fetchReady(route)`，缺服务 null/known false）与 `GET /pdfdesk/general/web-status`；客户端 `loadGeneralWebStatus` + `webState` effect 仅显示只读「联网: 可用/当前模型不可用/检查中/未知」，随模型 provider 切换更新；明确不是单会话联网开关（DSH 未见公开 per-session web toggle）。新增 6 中英 locale（各1676），无 store；全仓 192/192，`general-routes` 20 checks、`general-chat` 48 checks；快照 `routes=135/prefix=3/zh=en=1676/localStorage=53/endpoints=114`；`client.js` 2,919,898 bytes / 2,851.5 KB，SHA-256 `558A705BE9C6C868716BF82E2C3360ABB8BE2161EE2263FB844815692D7D2513`。headless Chrome 夹具 **62/62 checks**（新增 Alpha 可用、切 Beta 不可用两条），`shots/g3-model-controls-1600.png` 已更新重看。完整见 `next.md` G3 切片 L；仍未实现真开关、AI 读附件/库位置、模型兼容黄牌、PDF 内嵌、HTML 搜索与 G4–G5。

**T-20261217-10B · G3 切片 M 证据（2026-12-17 晚）**：`attachments.js` 新增 `isGeneralTextAttachment`/`generalAttachmentContextText`（仅本次发送的纯文本草稿 UTF-8 内联，单文件64K/总128K 字符上限，marker 转义，二进制只元数据）；`sendDraft` 在附件上传后构造隐藏 `〔输入框附件〕…〔/输入框附件〕` 块并传给原生 prompt（`promptText`），用户气泡经既有 `stripAttachmentContext` 仍只显示原文；面板/草稿文案改为「附件库不能按需读，纯文本草稿随本条消息提供」。全仓 192/192；`general-chat` 50 checks（新增 File/隐藏块/转义/二进制/strip 纯测试 + promptText 接线）；快照不变 `routes=135/prefix=3/zh=en=1676/localStorage=53/endpoints=114`；`client.js` 2,923,569 bytes / 2,855.0 KB，SHA-256 `F674D8A101C97B7F82C6322177A58A0D3C26607E28C42ED4E749857EB5231C45`。headless Chrome 夹具 **62/62**（增强发送断言：prompt 文本含隐藏块/draft body/PDF 未内联提示，用户可见气泡不含隐藏内容），仍非完整工具式按需读取。完整见 `next.md` G3 切片 M。未实现：库历史/PDF/图片按需读、真联网开关、模型黄牌、PDF 内嵌、HTML 搜索、G4/G5。

**T-20261217-10B · G3 切片 N 证据（2026-12-17 晚）**：`readGeneralTextAttachmentExcerpt(sessionId,name)` + `isGeneralTextAttachmentName`；附件库文本文件按钮「引用文本」→ 输入区 `md-gen-draft-quote` chip（可取消、不删库文件），发送时与文本草稿一起进隐藏附件上下文并受同样 64K/128K 字符上限；成功发送清引用、拒绝保留；非文本无引用按钮。locale 中英各 +5（各1681），全仓 192/192；`general-chat` 51 checks；快照 `routes=135/prefix=3/zh=en=1681/localStorage=53/endpoints=114`；`client.js` 2,928,214 bytes / 2,859.6 KB，SHA-256 `83FA5AF0E736565DBEBE40AA6A339CA5E225DAD3B22B99F68279EF8EBFBAF37C`。headless Chrome 夹具 **63/63 checks**（新增显式引用文本按钮/已引用禁用 chip，发送 prompt 同时含库引用文本 `panel body`、草稿文本 `draft body`、二进制未内联提示，可见气泡仍不含隐藏块）。完整见 `next.md` G3 切片 N；仍是显式引用、不是 AI 自主按需读库；真联网开关/模型黄牌/PDF 内嵌/HTML 搜索/G4/G5 未动。

**T-20261217-10B · G3 切片 O 证据（2026-12-17 晚）**：新增 `GET /pdfdesk/general/attachments/pdf-text` + index `generalAttachmentPdfText(path)` 调既有 `pdf_text.py`（PyMuPDF 文字层）；Host 校验本会话附件/PDF kind、跳过空白页、输出「第N页」拼接最多64K/truncated，空文本 422 `pdf-no-text`（扫描件不 OCR、不伪内容）；客户端 `readGeneralPdfAttachmentExcerpt`，附件库 PDF 也有「引用文本」按钮并沿用切片 N 引用/隐藏上下文流程；hint 更新（键数不变各1681）。`general-attachments` **31 checks**（stub 提取器验证路径/格式化/非PDF400/缺失404/截断标志）、`general-chat` 51 checks；全仓 192/192；快照 `routes=136/prefix=3/zh=en=1681/localStorage=53/endpoints=115`；`client.js` 2,928,837 bytes / 2,860.2 KB，SHA-256 `210B16F005270527847DF19C8DF17A8A404365E64B9F96F2509F87E3C8696F4D`。headless Chrome 既有夹具回归 63/63（本轮未新增 PDF mock 浏览器检查，也未用真实 PyMuPDF 端到端）。完整/风险见 `next.md` G3 切片 O。仍无 AI 自主按需读库/工具路径注入、真联网开关、模型黄牌、PDF 附件内嵌阅读、HTML 搜索、G4/G5。

**T-20261217-10B · G3 切片 O 补验**：获授权后真实 `pdf_text.py` 冒烟成功（本地 `.dsh-scratch/adj/p1.pdf` → pages=1/chars=523，首行「1.1 定义」）；scratch mock 增加 PDF 提取路由后 headless Chrome 夹具 → **64/64 checks**（新增 PDF 附件上传/「引用文本」/隐藏 prompt 含提取文字检查），产品代码/哈希不变。仍未真实 DSH 重启手测/大 PDF 性能/扫描件真实 422 路径未跑；仍是用户显式引用，不是 AI 自主按需读库。

**T-20261217-10B · G3 切片 P 证据（2026-12-17 晚）**：`quotingName` 单飞读取态（按钮禁用语「读取中…」，finally 清空、失败可重试） + 模型目录加载/选择失败错误旁 `.md-gen-model-retry`「重试」调 `ModelDirectory.load()`；新增中英 `generalAttachmentQuoting`（各1682）；`general-chat` **52 checks**、theme-scope 17、全仓 192/192；快照 `routes=136/prefix=3/zh=en=1682/localStorage=53/endpoints=115`；`client.js` 2,930,129 bytes / 2,861.5 KB，SHA-256 `508DA94CCD6460BF536DD221550C90EF247D7BE335EE0C8E7BE553663EBD5B4A`。headless Chrome 既有夹具回归 **64/64**（未新增 busy/重试时序检查）。完整见 next.md G3 切片 P；仍缺 G3 其余与 G4/G5。

**T-20261217-10B · G4 切片 A 证据（2026-12-17 晚）**：新增只读 `GET /pdfdesk/general/library-overview`（当前书库精简目录：书名/作者/format/whole/loose/章节 code/title，不含正文/路径/笔记）与 `loadGeneralLibraryOverview`、`generalLibraryContextText` 隐藏块（书≤80、每本≤80章、总≤12000字符，声明没正文工具/不要声称读过）；sendDraft 每次取目录放 contextParts 第一块；无新 locale/store/依赖。`general-chat` **54 checks**，全仓 192/192；快照 `routes=137/prefix=3/zh=en=1682/localStorage=53/endpoints=116`；`client.js` 2,932,902 bytes / 2,864.2 KB，SHA-256 `4D4846F94227C76352C3009E9720FA9AF56BEEEF2D1E1A3F6057E11AE1195592`。headless Chrome 既有夹具回归 **64/64**（mock 书库为空，未浏览器断言非空目录块；纯函数测试覆盖）。完整/风险见 next.md G4 切片 A；**仅元数据目录，不是完整 G4 工具/正文读取**。

**T-20261217-10B · G4 切片 B 证据（2026-12-17 晚）**：模型行新增 `.md-gen-library-toggle`（默认 on，`aria-pressed`，文案书库目录: 附带/不附带）；关闭后 sendDraft 不再 fetch/注入 G4-A 目录隐藏块，附件/引用/正文照常，内存 state 重开恢复默认；新增 4 中英 locale（各1686）。`general-chat` **55 checks**，全仓 192/192；快照 `routes=137/prefix=3/zh=en=1686/localStorage=53/endpoints=116`；`client.js` 2,935,029 bytes / 2,866.2 KB，SHA-256 `016DCE5E607A23C2B1E9E0C1332F3139D4C1F76C4D992D1C04DB2FE79C72F110`。headless Chrome 夹具 **65/65 checks**（新增 toggle 默认 on→off→on 浏览器检查；mock 空书库未验证真正发送时 prompt 省略，纯/静态覆盖）。完整见 next.md G4 切片 B；仍非工具/正文读取。

**T-20261217-10B · G5 切片 1 证据（2026-12-17 晚）**：新增 `src/host/stores/general-documents.js` `GeneralDocumentsStore`（dataDir/general/documents.json，schema v1，per-Session mode + 有序多文档 + 稳定 doc/q id + 原地修改/移除题目/重命名/移除文档 + 原子写，损坏读空），config 新 `generalDocumentsPath`、registry 登记 `generalDocuments`、index 构造并传 options（暂无路由/客户端使用）；无 UI 变化、client 哈希不变。新增 `test/general-documents.test.mjs` **16 checks**，`stores.test` 139；全仓 **193/193** 文件通过；快照不变 `routes=137/prefix=3/zh=en=1686/localStorage=53/endpoints=116`。完整/风险见 next.md G5 切片 1；**仅数据层，不是 G5 已实现**。

**T-20261217-10B · G5 切片 2 证据（2026-12-17 晚）**：新增 `src/host/general-document-html.js`（`renderGeneralAnswerHtml`/`renderGeneralDocumentHtml`，复用真实 Markdown/KaTeX 渲染器、中性 `gd-*` 样式、自包含打印/details helper、仅本文档链接的关键词/关系星图，无星图数据时退化为问题编号星图）；`routes/general.js` 新增 `GET/POST /pdfdesk/general/documents` 与 `GET /pdfdesk/general/documents/html`（create/add/update 的 `answerMarkdown` 由 Host 渲染为安全 answerHtml；rename/remove/set-map；严格 CSP HTML）；store 增加可选 v1 兼容 `map` 与 `setDocumentMap`/removeQuestion 清链接。新增 `general-document-html` **12 checks**；`general-documents` **19**；`general-routes` **42**；`stores` **139**；全仓 **194/194**；快照 `routes=139/prefix=3/zh=en=1686/localStorage=53/endpoints=116`；`client.js` 仍 `016DCE5E…F110`（无 client 改动）。独立样例 HTML headless Chrome 1280×1800 已人工看，截图 `.dsh-scratch/general-ui/shots/g5-html-sample-1280.png`。完整记录/契约/风险在 `next.md`「G5 切片 2」。仍未提交/升版/发布；G5 用户流程 G5-3/4/5 未做。

**T-20261217-10B · G5 切片 3 证据（2026-12-18 凌晨）**：通用聊天新增 `general/questions.js` 隐藏协议指令/围栏解析与 `documents.js` 客户端写回；`pane.js` 新增常驻回答模式切换、首发送选择卡（不调用模型）、候选逐条勾选/编辑/确认/取消/折叠摘要、温和失败「转普通聊天/改一下问题」、最终产物按钮；`style.js` token-only 新样式；locale 中英各 **+33**=1719；store `general-documents` schema v1 加 `modeChosen`（新会话 false，首选择/切模式持久 true），路由响应同步。新增 `test/general-questions.test.mjs` **15**，`general-documents` **20**，`general-routes` 42，`stores` 139，`theme-scope` 17，`client-build` 16，`client-modules` 9；全仓 **195/195**；快照 `routes=139/prefix=3/zh=en=1719/localStorage=53/endpoints=117`；`client.js` **2,990,834 bytes / 2,920.7 KB / SHA-256 `098B801BFE52D37225A7541D04A1A7A1ED5AEF2BB50480914B12858DD31968DF`**。headless Chrome mock 夹具 **77 checks, 0 failures**（旧 65 回归 + G5 12 条；覆盖模式界面/首发送不调模型/候选题编辑/确认写回/空候选失败/转普通/回填改题/产物按钮/模式持久）；真实模型协议与重启手测未做。完整记录、风险和未覆盖见 `next.md`「G5 切片 3」；**G5 仍未完成**（缺手动整理、文档管理、单题重答改题移除、多文档分流、反馈引用条、HTML 搜索），G4 工具/ G3 其余未动。

**T-20261217-10B · G5 切片 4A 证据（2026-12-18 凌晨）**：`documents.js` 新增 rename/remove-question/remove-document transport；`pane.js` 新增 `GeneralDocumentView` 主栏内嵌 iframe、聊天/文档横向页签、文档内联重命名、题目管理列表逐题移除（二次确认）、整份移除（二次确认保留聊天）；产物卡普通左键改为打开主栏对应文档（修饰键保留新标签）；`style.js` token-only 文档视图样式；locale 中英各 +16 `generalDocument*`=1735。`general-questions` **16**（新增文档 UI 接线/文档 locale）、全仓 **195/195**；快照 `routes=139/prefix=3/zh=en=1735/localStorage=53/endpoints=117`；`client.js` **3,009,793 bytes / 2,939.3 KB，SHA-256 `7C3A61ECA33AA21F0C06DDCA39A7B60195DBFDDAF307C742E82E4BA66E8CA969`**。headless Chrome mock 夹具 **82 checks, 0 failures**（+5：产物打开主栏/页签/iframe；重命名持久；移除一题保留其余；切回聊天气泡仍在；移除文档确认且聊天消息数量不变）；`shots/g5-document-view-1600.png` 已人工查看。未做单题重答/改题/补充要求、普通模式手动整理、HTML 内反馈引用、多文档主题分流、HTML 搜索；真实模型/DSH 重启未测。详见 next.md「G5 切片 4A」。

**T-20261217-10B · G5 切片 4B 证据（2026-12-18 凌晨）**：`questions.js` 新第三围栏 `pdfdesk-question-update`/更新指令/解析（稳定 documentId+questionId，action 支持重新回答/改题/补充要求，note 进隐藏块）；`documents.js` `updateGeneralQuestionInDocument` 走既有 update-question；`pane.js` GeneralDocumentView 三动作表单、GeneralChat `updateOpenQuestion` 原生 prompt、`saveQuestionUpdateResponse` 自动原地更新并刷新文档状态/产物「问题 HTML 已更新」；locale 中英各 +12=1747。`general-questions` **20 checks**；全仓 **195/195**；快照 `routes=139/prefix=3/zh=en=1747/localStorage=53/endpoints=117`；`client.js` **3,024,616 bytes / 2,953.7 KB / SHA-256 `21781E00BA54D71FD4A505B92579C8F0323035580FEFE773081D5812E670FCB7`**。headless Chrome mock 夹具 **83 checks, 0 failures**（新增重新回答全链路浏览器检查；旧回归全过）；截图 `shots/g5-reanswered-1600.png` 未人工逐张。**未做** HTML 内反馈引用条（目前只是文档管理面板按钮）、普通模式手动整理、多文档主题分流、普通追问识别修改某题、HTML 搜索；改题/补充要求仅纯+静态覆盖，真实模型协议/DSH 重启未测；G4/G3 其余未动。详见 next.md「G5 切片 4B」。

**T-20261217-10B · G5 切片 4C 证据（2026-12-18 凌晨）**：`general-document-html.js` 每题增加可折叠「发送消息」表单+固定同源 postMessage 脚本（独立打开提示、打印隐藏）；`questions.js` 反馈可见引用格式生成/解析；`pane.js` 全局 message 监听校验同源/type/当前文档/题目归属，`sendQuestionFeedbackFromHtml` 发更新协议并切回聊天，用户气泡显示 `问题 HTML · 文档 · 问题 N` 引用小条+正文；更新沿用 4B 原地写回。`general-questions` **22**、`general-document-html` **13**、全仓 **195/195**；快照不变 `routes=139/zh=en=1747/endpoints=117`；`client.js` **3,029,607 bytes / 2,958.6 KB，SHA-256 `7F40FC63C900CD3599EDC53A63DBB75A87B2885CF6CE2C7E350477B92C55F8F0`**；headless Chrome mock **84 checks, 0 failures**（新增 postMessage→引用条→prompt→对应题写回）。**未做**普通模式手动整理、多文档主题分流、普通聊天追问识别改题、HTML 内容搜索、真实 iframe/DSH/模型手测；G4/G3 其余未动。详见 next.md「G5 切片 4C」。

**T-20261217-10B · G5 切片 4D 证据（2026-12-18 凌晨）**：`questions.js` 候选题/文档协议新增可选 `targetDocumentId`（已有文档 id 或 `new`）与 `generalQuestionManualTranscript`（上一个文档响应之后的普通问答，过滤协议/组织/反馈行）；`generalQuestionCandidateInstruction` 支持 `scope:'single'|'all'` 的隐藏内容范围并列出文档 id/已收录题；`documents.js` `saveGeneralQuestionDocument` 按 `new`/已有 id 分流（重放复用、同文档只追加缺失题，多文档漏回目标/未知 id 拒绝，不误并入）；`pane.js` 普通模式 AI 回答末段「整理此条」与输入区「整理整段」（不切模式、不消费草稿），候选题新增 `.md-gen-qc-topic`「新建第二份 / 并入现有 / 取消」及多文档下拉（模型给出未知文档 id 时也进入分流询问而非静默选第一份），确认与保存携带目标；`style.js` token-only 手动/分流样式；locale 中英各 +11=1758（快照已 `--write` 复核）。`general-questions` **39 checks**、`client-build` 16、`theme-scope` 17、`general-routes` 42、`general-documents` 20、`general-document-html` 13；全仓 **195/195 文件通过**；快照 `routes=139/source=modules/prefix=3/zh=en=1758/localStorage=53/endpoints=117`；`client.js` **3,047,794 bytes / 2,976.4 KB，SHA-256 `27158DC826CC0E6137FB5A138DAC08166AFC1362E00C6A33571B574346485673`**。获准以 `danger-full-access` 重建夹具跑 headless Chrome `.dsh-scratch/general-ui/verify.mjs` → **95 checks, 0 failures**（旧 84 + 新 11：手动按钮/单条范围/首份文档/再整理、三向分流与取消、整段边界与同主题自动并入、文档级追加、单文档提示、新建第二份、两文档下拉改选并入）；截图 `shots/g5-4d-*.png` 4 张已人工查看。详见 next.md「G5 切片 4D」；**真实模型协议遵循/真实 DSH 重启/深色新卡片/长对话截断未测**，普通追问识别修改某题、HTML 搜索、星图自动更新、G4 工具/G3 其余仍未动。

**T-20261217-10B · G4-C–D + G5-4E 证据（2026-12-18 凌晨）**：新增 `general_library_read` 真只读工具（`general-library-tool.js`）并接入 TOOLS/index，按 general registry（未进回收站）逐会话生效；支持 list/toc/text(含 OCR 侧车/缓存提取)/pages(委派 pageTool 返回图片)/notes/annotations/bookmarks/artifacts/artifact/reading/journal，无写入动作。`questions.js` 新增普通追问隐藏路由 `generalQuestionFollowupInstruction` 与更新协议可选 `keywords`；`documents.js` 新增星图局部刷新 `updatedGeneralQuestionMap`/set-map 与 HTML 搜索 transport；`pane.js` 普通 deliverDraft 带追问说明、更新写回同步 star-map、列表搜索合并 `source:'html'` 并打开文档/题目锚点；`state.js` 携带 `openDocumentId/openDocumentQuestionId`；`routes/general.js` 新增 library-free `GET /pdfdesk/general/documents/search`；locale +1 中英；快照 `--write` 为 `routes=140/zh=en=1759/endpoints=118`。新增 `general-library-tool` **15 checks**；`general-questions` 44、`general-routes` 45、`general-chat` 56、`tools` 13；全仓 **196/196 文件通过**；`client.js` **3,058,192 bytes / 2,986.5 KB，SHA-256 `A1E750E9608C310EC8CA239AF4403F8D611582BBC32FF2294052CB1D10D76548`**；headless Chrome mock 旧 95 条回归全过。**未做真实 DSH/真实模型手测；本轮新功能的浏览器断言未新增**，只读工具只在单测 stub/静态接线覆盖，普通追问/星图刷新/HTML 搜索为纯函数+路由+静态接线；G3 剩余四项与 G6 真机/文档发布级收口仍未完成。详见 next.md「G4 切片 C–D + G5 切片 4E」。

**T-20261217-10B · G3 切片 Q + G5-4E 浏览器补验（2026-12-18 凌晨）**：新增 `general_attachment_read` 只读工具（`general-attachment-tool.js`，`appliesToGeneral` 逐会话门禁）：list 返回当前会话附件库 dir/items；read 读 text（32000 字截断）、PDF 用 pdf_text.py 仅提取文字层（无文字层 ok:false 不 OCR）、常见图片通过 attachments.saveImages 返回 image block，其它只读元数据；不会跨会话/写删。附件面板/草稿提示中英改为「可调用只读工具按需查看本会话附件库；扫描件不自动 OCR」，允许发送和显式引用 pipeline 不变。`test/general-attachment-tool.test.mjs` **9 checks**、tools 13（列表新增 attachment tool）；全仓 **197/197 文件通过**；快照不变；`client.js` **3,058,330 bytes / 2,986.7 KB，SHA-256 `B91D4DF034FFC2DF0B9ABCFFC08575F3479E47A35F7EDBE2C4854D5D188BEC66`**。浏览器 fixture 扩展 mock HTML 搜索/更新警告断言并新增 2 条：普通追问 hidden ids→update 协议仅原地改咖啡题、用户气泡不泄围栏；搜索最终答案「更新后的水温答案」命中来源「问题 HTML 内容」并打开对应文档 `#gd-q-<questionId>`。headless Chrome `verify.mjs` **97 checks, 0 failures**（旧 95 + 新 2）。仍未真机/真实模型；按模型能力黄牌（目录无 capability）、真联网开关、PDF 附件内嵌、G6 真机/深色/正式文档未做。

**2026-12-18 换会话交接 / 用户授权新增执行单元**：用户原话「我换个会话，允许你加单元，只要能实现效果且不影响其它部分，写交接」。详细交接见 `docs/GENERAL-CHAT-HANDOFF.md` §22（顶部指针已指向 §21–§22；当前基线/完成项/剩余建议单元 G3-PDF-EMBED → ATTACHMENT-WARNING → WEB-TOGGLE → G6 本地收尾与硬约束都在 §22）。本次仅更新交接文档，未改业务代码/测试/构建产物；仍不提交、不升版、不发布。新会话可直接从 G3-PDF-EMBED 开单元，前提是不影响现有章节 reader/分栏/其它既有功能，逐单元补测试、快照与 next.md 记录。

**T-20261217-10B · G3-PDF-EMBED 证据（2026-12-18 凌晨）**：新增隔离的 `src/client/features/general/pdf-viewer.js`（随包 pdf.js + `pdfAssetUrls` + 既有 `paintPageCanvas`，按页懒绘/取消、loading task 销毁、fit-width + 0.5–3× 缩放、上一页/下一页与页码）。`pane.js`：附件库 PDF 行普通左键进主栏内嵌 PDF 页签、修饰键仍走 `target=_blank`；`GeneralChat` 新增 `openPdfTabs/activePdfName`，聊天/问题 HTML/PDF 页签互斥可切回，移除附件关闭对应 PDF 页签；新标签回退保留。`style.js` 仅 token-only `.md-gen-pdf*`；locale 中英各 +17；无新 Host 路由/store/tool/schema。`test/general-pdf.test.mjs` **11 checks**，全仓 **198/198 文件通过**；快照 `routes=140/source=modules/prefix=3/zh=en=1776/localStorage=53/endpoints=118`；`client.js` **3,079,246 bytes / 3,007.1 KB，SHA-256 `EED9B2D462B3C32A5C8F318C1AE90A082F8C1D4333966EE2BBE3F82C97E954E2`**。headless Chrome（真实 vendored pdf.js + 真实两页 PDF 样本，其余仍 mock）`verify.mjs` → **108 checks, 0 failures**（旧 97 + 新 11：附件行链接/回退、真实 canvas 像素绘制、放大重绘、第 2 页懒绘、三档宽度、浅深色、切回聊天保留页签并可重开、移除附件清理页签）；六张 `g3-pdf-embed-*.png` 已查看。`host-test.mjs` 两轮均在既有 `.dsh-scratch/artifact-fixture/.../讲义.pdf` rename 处 EPERM（退出码 1，非本单元）；未重启真实 DSH/未真机手测。

**T-20261217-10B · G3-MODEL-CAPABILITY-WARNING + G3-WEB-TOGGLE 核查证据（2026-12-18 凌晨）**：运行时 Host `llm.resolveModelInfo(provider,model)` 公开 `LlmResolvedModelInfo.inputModalities?: ('text'|'image')[]`（`modelController.catalog()` 不含）。新增 `src/host/general-model-capabilities.js` helper，缺服务/空参数/字段缺失/异常均 `{known:false,inputModalities:null}`，过滤去重；`index.js` 经 `ctx.get('llm')` 接入，无强制 inject/profile 更改；新增 library-free GET `/pdfdesk/general/model-capabilities`（`routes/general.js`）。客户端 `attachments.js` 新增 `loadGeneralModelCapabilities`、`generalDraftAttachmentKind`、`generalDraftAttachmentWarnings`；`pane.js` 在 `currentProvider/currentModelId` 变化时探测，按当前模型声明给图片草稿黄牌（未声明/仅 text/失败均保守提示，明确含 image 才清除），不支持二进制显示元数据提示；基础提示和发送/入库不改；`style.js` 无改动（复用既有 token-only `.md-gen-draft-warning`）；locale 中英各 +2（`generalAttachmentModelImageWarning`、`generalAttachmentBinaryWarning`）。新增 `test/general-model-capabilities.test.mjs` **15 checks**，`general-routes` **51**，全仓 **199/199 文件通过**；快照 `routes=141/source=modules/prefix=3/zh=en=1778/localStorage=53/endpoints=119`；`client.js` **3,084,193 bytes / 3,011.9 KB，SHA-256 `381E586C94AF3CA1524E24FD51B41384437E0DF9551450D4850EF52A3C39767F`**。headless Chrome fixture（mock Host/LLM modality 映射，非真实 provider）→ **111 checks, 0 failures**（旧 108 + 新 3：默认 image-capable 模型无黄牌、切 text-only 模型显示图片黄牌且可发送、二进制独立黄牌、切回仅清图片黄牌；精确 URL 调用序列核对）；截图 `g3-model-warning-1600.png` 已查看。G3-WEB-TOGGLE 经 `cordis_inspect` 复核 Host `web`、`sessionController`、Client Service 均无公开 per-session web enable/override；`tools.guard` 是通用拒绝守卫、不等价也不隐藏工具/provider 原生联网，未做假开关、未改代码。未重启真实 DSH、未真机测 provider `inputModalities`/工具可见性。

**T-20261217-10B · G6-UI-GENERAL-SHELF-ALIGN 证据（2026-12-18 凌晨）**：按用户连续 UI 反馈完成一轮：① `shelf.js` 的通用会话磁贴改为 `GeneralShelfTile`，直接使用 `.md-card` + `.md-cover` + `.md-cover-rule`（与热力图同封面、白纸、左书脊、右侧 2px/6px 小圆角、双层纸阴影、hover 只加深阴影/上移 1px），仅将内部图画换成浅色柔蓝气泡（14% 主题蓝洗+38% 蓝边+主题蓝线）、深色夜校黄绿气泡/墨绿底；不再走 `CollectionCard`，保留 `role=button` 键盘 Enter/Space、拖拽 id、无删除。② `shelf/view.js` 新增 `displayTopOrder`：旧版不含 `__general` 的已存顶栏顺序首次展示时插到 `heatmap` 之后；拖拽时 `__general` 进入通用排序与持久化，用户可再拖到任意位置。③ `pane.js` GeneralList 用共享 `.md-inner/.md-head/.md-title/.md-meta/.md-body` 章节壳；面包屑改为 `PDF阅读 / 通用会话：工作区`（冒号后不可点）；移除列表顶部返回书架按钮（聊天页返回列表保留）；浅色页面 5% 主题蓝超淡底纹、主按钮/选中 tab 柔和蓝洗（不再实心高饱和蓝）；深色列表局部映射 FLUX 夜校墨绿 #101a15、象牙字 #f1f4e7、柔 lime #dce9a0（与聊天一致）。④ GeneralChat 复用 `useChatContext` + `ChatStatusBar` 读取既有 `/pdfdesk/context`，在底部保留真实步数/tok/s/总 tok/缓存命中/上下文；附件 `＋` 移到输入框右侧、语音之后发送之前。⑤ `shared/locale.js` 仅改 11 组中英说明的句尾标点（key 不变）。无新路由/schema/依赖。全仓 **199/199 文件通过**；`general-chat` **63**、`general-pdf` 11、`theme-scope` 17、`empty-shelf` 12、`client-build` 16；headless Chrome `.dsh-scratch/general-ui/verify.mjs` 加 `shelf.html` 独立真实 Shelf 夹具 → **125 checks, 0 failures**（旧 111 + 新 14：列表共享列/面包屑冒号/无返回按钮/浅色软蓝按钮/超淡蓝底/深色绿页+黄绿用户气泡/磁贴白纸右圆角分层阴影/hover 阴影/深色 lime 气泡/拖拽到另一 collection 后回位/点击打开/刷新保留顺序）；最终 `client.js` **3,094,647 bytes / 3,022.1 KB，SHA-256 `20032C6603CFD353ABAAADEDDDFD65F422522FAE64398DC46059E4437090A67B`**；快照不变 `routes=141/zh=en=1778/endpoints=119`。截图 `list-light-1600.png`、`list-dark-1600.png`、`shelf-general-next-heatmap-1600.png`、`shelf-general-next-heatmap-dark-1600.png`、`chat-light-1600.png` 已查看。未提交/未升版/未发布；真实 DSH 窗口未由 AI 操控，待用户实机确认。

## T-20261218-01 · 工具可见性修复（2026-12-18 凌晨）

- 状态：**待用户验收**。用户确认“修复一下，但是保证功能”并选择“按计划修”。
- 范围：`src/host/agent-tool-visibility.js`（新增公开 registry 形状 `AgentGrantRegistry` + 逐 Agent 授权 helper）、`index.js`、`packages/math-figure/index.js`、`src/host/routes/general.js`、`src/host/note-task.js`、`cordis.patch.yml`（仅原生 `preset-chat` allow 扩入两个通用只读工具名）、测试与 `docs/changes/next.md` T-20261218-01。未升版/未改 engines/路由/存储/schema/客户端。
- 验证：最终全仓 200/200 文件通过；实际 DSH rc.4 HMR reload `pdfdesk`、`math-figure` 均 applied，标准会话 `Tool.listTools` 不再出现 10 个插件工具；生产 `AgentGrantRegistry` 经实际安装的 `NativeToolRegistry.include` 探针按角色隔离。真实通用会话使用工具与完整重启仍需用户手测。

## T-20261218-02 · 通用会话六项报修与改版（2026-12-18）

- 状态：**待用户验收**。用户 2026-12-18 报障并确认清单后实施；未提交、未升版、未发布。完整改动记录/根因/契约/验证/风险见 `docs/changes/next.md` 的 T-20261218-02～07。
- T-20261218-02 步数/遥测：`index.js` `sessionUsage()` 改读 `sessionQuery.observeSession` 的 `sessionStats`/`tokenUsage`（旧宿主回退 `sessionUsageOf`），`/pdfdesk/context` 增量 `turns` + `usage.cacheWrite`，`chat/status-bar.js` 显示「N 轮 M 步 · tok/s」并统一总 tok/缓存/速度口径；locale 中英各 +1 `chatStatusCounts`；测试 `session-usage` 36、`chat-status-bar` 40、`chat-pane` 414、`general-chat` 78。
- T-20261218-03 工作区记忆：`general/state.js` 新增 `findGeneralWorkspace`，`general/pane.js` GeneralPane 删除暂缺即 `clearGeneralWorkspace` 的 effect；`general-chat.test.mjs` +5 条。
- T-20261218-04 原生左侧栏：`general/actions.js` 新增 `promoteNewGeneralSession`（等快照就绪后公开 `uiWorkspace.pinSession`→`unpinSession`，只对新建触发，失败 trace 不阻断创建）；`general/pane.js` 新建成功分支调用；`general-chat.test.mjs` +9 条。
- T-20261218-05 问题 HTML 改版：`src/host/general-document-html.js` 重写为题库式「首屏星图（每题一颗星球）+ 题目预览（含 AI 关键词）+ 单题页」，复用 `BANK_CSS/BANK_SCRIPT`，去星级/标签/同逻辑/按逻辑/自动拆解/在笔记中查看等数学特化，操作改为 重新回答/修改问题/补充要求/移除本题；`general/pane.js` GeneralDocumentView 删旧「问题管理（20）」列表与表单，iframe 铺满剩余高度，新增 `pdfdesk:general-question-action` 消息处理并复用 `updateOpenQuestion`/`removeOpenQuestion`，保留 feedback 与 `#gd-q-<id>` 深链；`general/style.js` 满高；测试 `general-document-html` 21、`general-questions` 45、`general-chat` 78、`general-routes` 53。
- T-20261218-06 附件根目录 + HTML 入附件：新增 `src/host/stores/general-attachment-settings.js`（`general/attachment-settings.json`，绝对路径校验/缺省回退）与 `src/host/general-document-attachments.js`（`<title>.html`、SHA-256 manifest、rename/remove 清旧、懒补建旧文档）；`routes/general.js` 新增 `GET/POST /pdfdesk/general/attachment-settings` 并让全部通用附件读写取动态 root，文档变更后同步生成 HTML、附件列表带 `generated/documentId`、`.html` 附件以 inline `text/html` 打开；`settings/dialog.js` data 页签加根目录设置；locale 中英各 +15；`general-attachments` 50、`general-document-attachments` 15、`general-routes` 63。
- T-20261218-07 面包屑持久化：`sessions/panel.js` `backToLibraries`、`shelf/panel.js` `goShelf`/`openGroup` 裸 `setWork` 改 `commit`（`use-workbench.js` 传 `commit`/`work`），修「切回 PDF阅读→点书库仍回到上次 PDF 章节页」；新增 `test/breadcrumb-persist.test.mjs` 18 checks。
- 验证：最终 `node scripts/build-client.mjs --out client.js` → 0（3,102,115 bytes）；`node --check client.js`/`index.js`/全部 host 文件 → 0；全量 `node test/*.test.mjs` → **202/202 文件通过**；`arch-snapshot`（`routes=142/source=modules/prefix=3/zh=en=1794/localStorage=53/endpoints=120`）、`check-routes`、`check-keys`、`check-deps` 均 0；`client.js` SHA-256 `ba7136643c346cbb72b7773edb8fd6b5faf0aabe80689c5168400d5f0863b5ef`。
- 未覆盖 / 风险：未重启真实 DSH，未完成真机手测；headless Chrome/Edge 在沙箱内被 crashpad/mojo EPERM 拦截，星图页无截图/点击 E2E（仅脚本语法编译+静态测试）；`build-host-ui` 因既有 esbuild `spawn EPERM` 未跑（未改 host-ui 入口/vendor，vendor 哈希未变）；`host-test.mjs` 既有 `.dsh-scratch/artifact-fixture/.../讲义.pdf` rename EPERM 仍在；旧已删的 `general-workspace` localStorage 值需用户重选一次。

## T-20261218-08 · 后续修复：工具输出 lossless JSON / 文档 HTML 空白 / 页签关闭按钮（2026-12-18 下午，待用户手测）

- 状态：**待用户验收（用户手测中）**。完整记录见 `docs/changes/next.md` T-20261218-08；未提交/未升版/未发布。
- ① `general_library_read` `action:"toc"`：根因 `chapterSummary()` 固定输出真实目录不存在的 `from/to` 两个 `undefined` 键 → DSH lossless JSON 校验失败。`src/host/general-library-tool.js` 改为有值才展开；`test/general-library-tool.test.mjs` 用真实目录形态夹具 + lossless 断言（16 checks）。
- ② 文档 HTML 空白：`/pdfdesk/general/documents/html` 的 CSP `frame-ancestors 'none'` 改为 `'self'`（同源 iframe 可嵌入），`test/general-routes.test.mjs` 增断言（63 checks）。
- ③ 文档页签新增 `×` **关闭按钮（只关闭页签，不删除文档）**：按用户澄清调整；`closedDocumentIds` 隐藏页签、当前打开则回聊天，产物卡可重新打开，文档头「移除文档 → 确认移除」仍是唯一删除入口；`pane.js` 页签 wrapper + `md-gen-doctab-remove`、新增 locale `generalDocumentCloseTab`（中英各 1，快照 1795）；`style.js` 新增 token-only `.md-gen-doctab-group/.md-gen-doctab-remove`。
- 其它工具审计（pdf_page/pdf_text/pdf_find/chapter_index/article_pdf/concept_mark/note_cards_put/general_attachment_read/figure_render）：未发现第二个同类 `undefined` 自有属性问题。`client.js` 已重建 3,105,662 bytes / SHA-256 `1ed6777c83a4c90c242990608d54c44d8c1b45a3941240ded8fb0f72139aed73`；全量 202/202 曾在工具修复后通过；按用户要求后续只跑定向测试（general-routes 63、general-library-tool 16、general-questions 45 均 0）。
- 未覆盖：未做浏览器 E2E/重启手测；CSP 放行后需用户确认星图实际显示；其它工具仅静态审计+既有测试。

## T-20261218-09 · 打印状态修复 + 通用会话数据纳入迁移备份（2026-12-18 下午，待用户手测）

- 状态：**待用户验收**。完整记录见 `docs/changes/next.md` T-20261218-09；未提交/未升版/未发布。
- 打印：`src/host/exercise-bank-assets.js` 的 `printAll/printCurrent` 删除成功后同步 `clearPrint()`，改为 `window.focus()` 后打印、由 `afterprint` 清理；`src/host/general-document-html.js` 补 `[data-print="current"]` 的答案打印规则（通用问题无 tab 条）。`exercise-bank` 53、`general-document-html` 22。**真实打印对话框未由 AI 验证；若仍不弹，下一步改父窗口代理打印。**
- 备份：`src/host/backup.js` 的 `PLUGIN_STATE_FILES` 增 `general/documents.json`、`general/sessions.json`，`collectBackup` 归档当前生效附件根到 `plugin-state/general/attachments`；不归档 `attachment-settings.json`（旧机器绝对 root 不还原）。新增 `test/general-backup.test.mjs` 15/15；`migration-backup` 55 checks。
- 发布前审计（只读）：环境/确定性闸门通过（详见 next.md）；**单库导出/书库导入向导仍不能完整恢复自定义目录、封面、notebook/source/products/产物/索引，本轮未改**；无 CI，发布仍手工；版本/README/features/CHANGELOG/dist 待用户明确发版后由 ci 整理。
- 验证：`general-backup` 15/15、`migration-backup` 55、`general-document-html` 22、`exercise-bank` 53、`general-routes` 63、`general-attachments` 50、`stores` 139、`routes-storage` 29/29、`client-build` 16；`arch-snapshot`/`check-routes`/`check-keys`/`check-deps`/`release-guard-test`/`git diff --check` 均 0；`client.js` 未重建（无 client 改动）。

## T-20261218-10 · 通用问题 HTML「导出 PDF」：本机 Edge/Chrome 无头打印（2026-12-18 下午，待用户手测）

- 状态：**待用户验收**。完整记录见 `docs/changes/next.md` T-20261218-10；未提交/未升版/未发布。
- 入口：新增 `src/host/chromium-pdf.js`（Edge→Chrome 查找、`htmlToPdf`、超时/清理）；`src/host/general-document-html.js` 新增 `renderGeneralDocumentPrintHtml`、工具栏 `button[data-gd-export-pdf]` 与 `pdfdesk:general-export-pdf(-result)` 消息；`src/host/routes/general.js` 新增 `POST /pdfdesk/general/documents/pdf`；客户端 `documents.js` `exportGeneralQuestionDocumentPdf`、`pane.js` `handleExportFromHtml`；locale 中英各 +1。
- 验证：真实马原文档经 Edge 导出 **20 页 / 2,414,720 bytes / 11,829 字文本层 / 4 个字体子集 / 0 图**；真实路由返回 200 `%PDF`；`general-document-html` 24、`general-routes` 66、`chromium-pdf` 6、`general-questions` 45、`general-chat` 78、`client-modules` 9、`hook-bindings` 33、`client-build` 16 均过；快照 `routes=143/zh=en=1796/endpoints=121`；`client.js` 3,109,524 bytes / SHA-256 `8A1C0D88D266B9CDA0CF375953E342609476DB77C3B7DC70657224E3107E0D51`。
- 风险：仅导出整份（不含星图首页）；需真实 DSH 重载后点击测试 blob 下载；依赖本机 Edge/Chrome（Windows 自带 Edge），找不到时报可读错误；90s 超时、无并发队列；未真机点过下载流程。

## T-20261218-11 · 书库首页顶栏新增「向作者反馈」（2026-12-18 下午，待用户手测）

- 状态：**待用户验收**。完整记录见 `docs/changes/next.md` T-20261218-11；未提交/未升版/未发布。
- 位置：`LibrariesDeck` 第 1 页右上角现有工具行，`设置　刷新　向作者反馈　书库 01 / 02`（复用 `.md-deck-topbtn`；不动 hero / 能力格 / 书库卡片 / 底部 01–05 导航 / 第 2 页）。理由：与设置/刷新同属辅助动作、第一屏可见、零新增视觉样式。
- 入口：新增 `src/client/shared/feedback.js`（`feedbackIssueUrl` / `openExternalLink` / `openFeedbackIssue`）；`settings/dialog.js` 的 `openFeedback` 改用它（与首页共用同一预填 GitHub issue URL）；`use-workbench.js` 传 `onFeedback`（用 `catalog.version`）；`deck.js` 在刷新后加可选按钮；locale 中英各 +1 `feedbackHome`。无 Host/路由/存储/CSS 改动。
- 验证：新增 `test/home-feedback.test.mjs` 15 checks；`settings-cleanup` 21、`settings-tabs` 25、`client-modules` 9、`hook-bindings` 33、`client-build` 16 均过；`arch-snapshot`（`routes=143/zh=en=1797/endpoints=121`）、`check-routes`、`check-keys`、`check-deps`、`release-guard-test`、`git diff --check` 均 0；`client.js` 3,109,996 bytes / SHA-256 `0264B6AA3FA87E999C0FA9025EA5A57E380C4716ACF43F148CF52DE3EFA2753D`。deck 画廊截图 `feedback-p1-{1280,1600,1920}-{light,dark}.png` 六张及空库态已看，18 张 report 全 `overflow: []`；980/1024 窄宽也已补拍、980 查看正常。
- 风险：未在真实 DSH 点击外链（共享 `openExternalLink` 改为单次 anchor，取代设置页原先 window.open→anchor 的双触发写法）；需重启/刷新后手测；tooltip 在触摸屏不显示；只第 1 页有入口。

## T-20261218-37 · notebook 顶层 reflections /「我的感悟」数据模型、路由、投影与页面交互（2026-12-18 晚，待用户手测）

- 状态：**待用户验收**。完整记录见 `docs/changes/next.md` T-20261218-37；从 `6936ad6` 沿用顶层 `reflections[]` 方案，仅本地提交，未升版/未 push/未发布。首轮反馈后已把添加入口改为顶栏「我的感悟」切换模式：默认隐藏接缝，打开后显示细虚线 + 居中极简 `+`（悬停说明）；感悟卡编辑/删除改为无边框文字动作；定义卡按约 170 字目标分组为自然段（修掉 T-30 补齐后一大段/7 碎段两种问题）。
- 入口：`src/host/stores/notebook.js`（`saveReflection`/`deleteReflection`，编辑保留原 anchor）；`src/host/routes/notes.js`（`save-reflection`/`delete-reflection`）；`src/host/note-projection.js`（anchor before/after 插入、同节末尾/文档末尾降级、描述符重排、`pushDefinitionText` 定义分段）；`src/host/html-render.js` + `src/host/note-reader.js`（感悟卡、默认隐藏/顶栏切换的虚线 + 接缝、页内编辑器、编辑/删除/恢复、打印隐藏、编辑器 CSS 独立作用域与 `[hidden]` 修复）；`src/client/features/workspace/address-bridge.js` + `src/client/app/panes/reader.js`（`pdfdesk:reflection` 门禁与保存/删除后重读）。测试 `test/reflection-notes.test.mjs` 64/64、`test/definition-guide-completeness.test.mjs` 18/18。
- 验证：全仓 `test/*.test.mjs` **218/218 通过**；`arch-snapshot`（routes=146/zh=en=1821/localStorage=53/endpoints=124）、`check-routes`、`check-keys`、`check-deps` 均 0；`build:client` 成功（client.js 3090.5 KB，`client-build` 16）；`build:host-ui` 成功（产物无 diff）；改动 JS/`client.js`/`index.js`/host 文件 `node --check` 均 0。无头 Edge（真实 c17 只读投影 + 内存样例感悟）验证明暗三档宽度、默认隐藏/按下显示、无溢出、编辑器 560/200；用户真实 DSH 窗口已确认顶栏按钮与提示、定义多段显示，并在真实窗口中修过编辑器 CSS 作用域问题。
- 未覆盖：真实 DSH 窗口已手测保存链路（顶栏开关→细虚线 +→编辑器→保存→页面重读出现感悟卡→notebook JSON 写入，随后已恢复 c17 备份无残留）；「编辑→删除→恢复」交互链未在真实窗口点完（由真实路由 Node 端到端测试、消息门禁测试、静态渲染断言与无头 Edge 编辑态覆盖），需用户手测；写入失败重读会丢未保存 textarea；未知锚点降级到文档末尾；定义分段阈值（约 170 字）是显示层启发式，需按真实书页反馈再调。未运行既有环境 flaky 的 `host-test.mjs`。

## T-20261219-01 · 「选择文字」扫描页回退 OCR 文本（待用户验收）

- 状态：**待用户验收**；完整记录见 docs/changes/next.md T-20261219-01；未 push/未发布。
- 入口：src/host/routes/ocr.js 新增 chapter-ocr 的只读 page-text 动作；src/client/features/reader/text-select.js 在 PDF 无文字层时渲染 OCR 文本可选中面板/空态；src/client/app/theme.js fallback 样式；src/client/shared/locale.js 中英各 +2；	est/pdf-text-select.test.mjs 15/15；rch-snapshot zh=en=1823。
- 验证：全仓 	est/*.test.mjs **218/218 通过**；rch-snapshot、check-routes 通过；client.js 3093.7 KB；host-ui 无 diff。
- 风险：回退面板是页级 OCR 文本面板，不是原版面坐标；未 OCR 页只有空态提示；需刷新/重启后真机确认。

## T-20261219-02 · 「选择文字」复制按钮可点 + 选区不越界（待用户验收）

- 状态：**待用户验收**；完整记录见 docs/changes/next.md T-20261219-02。
- 入口：	ext-select.js 动作条 pointerEvents:auto + endOfContent/.selecting 选区边界；	heme.js .markedContent { display:contents } 与 endOfContent 规则；	est/pdf-text-select.test.mjs 18/18。
- 验证：pdf-text-select 18/18、	heme-scope 17 checks、client-build 16；client.js 3094.8 KB；全仓 218/218 通过。
- 未覆盖：需用户刷新 DSH 后手测。

## T-20261219-03 · Serre c09 译文公式恢复排版、页数回到 6 页、叠加 layout 补齐（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-03；仅本地提交，未 push、未升版、未发布。
- 用户可感知：Serre c09 的 `_translated.pdf` 与 `_overlay.pdf` 已用逐页译文缓存重排（零模型调用），两份都是 **6 页** 与原文相等，第 7 页不再被页数相等约束挡住；translated warn 0 字节（此前 815 字节、279 处公式退回原始 LaTeX），`{}^sH` 等公式正常排版；`page-004/005.layout.json` 生成，6 页 layout 齐全、块数一致、无 overflow。
- 根因（两个）：① `tools/latex_to_typst.py` `Converter.parse_sequence` 空底数保护只看「前面是否出现过非空片段」，`R({}^sH)` 因此输出 `R(^(s) H)` → Typst `unexpected hat`（`""^(s)` 本身合法，是交接 §28 的误判）；改为只看紧邻 `out[-1]`，空组/空锚前补 `""`。② `src/host/routes/translation.js` 的 `rebuild-translated` 漏传 `MATH_DESK_FONTSIZE`，用默认 11pt 覆盖了翻译任务的 9pt（源文 9.786pt），修好转换器仍 7 页；`translate-job.js` 导出 `fontClassOf` 复用，路由读 `pdf_fontsize.py` 后传字号 → 6 页。renderTag 追加 `TRANSLATED_RENDER_REVISION='r2'`。
- 入口：`tools/latex_to_typst.py`；`src/host/translate-job.js`（export fontClassOf）；`src/host/routes/translation.js`（TRANSLATED_RENDER_REVISION、rebuild-translated）；新增 `test/latex-to-typst.test.mjs` 22 checks（无 Python/Typst 时 SKIP 执行项）；`docs/TRANSLATION.md` 缓存说明。
- 验证：`node test/latex-to-typst.test.mjs` 22/22；全仓 `test/*.test.mjs` **219/219**；`check-routes`/`arch-snapshot` 无 diff（routes=146 zh=en=1823 localStorage=53 endpoints=124）；`node --check` 两 Host 文件、`py_compile` exit 0；临时路由集成 `rebuild-route-test.mjs` 9/9（旧标记触发重排、输出 10pt、warn 空、写 r2、二次 skipped）；真实 c09 重排 translated/overlay 均 6 页、warn 0、layout 1–6 全有且 overflow/scale 正常，已转图人工看 translated p3/p4/p5 与 overlay p4/p5；`translate-job-typst-test`、`translate-ai-route-test`、`typeset-route-test` exit 0；`translation-cache-test` exit 1 仅既有陈旧断言（期望 `chapterCacheDir(` 5 次，HEAD 本身就是 6 次，与本单元无关）。
- 未覆盖：真实 DSH 窗口未手测；Host 重载前实际缓存 `.render-version` 故意保留旧值 `2.1.0-typst`，让运行中的旧路由跳过、不把已修好的 6 页覆盖回 7 页；重载后首次打开会按 `r2` 自动重排一次并写新标记（其它旧标记章节首次打开也会重排一次，不调模型；LaTeX 引擎多一次编译）。其余章节未逐个验证，翻译质量/速度未改提示词或调用量。

## T-20261219-04 · 双语/覆盖翻译标题加粗 + 框选翻译跨页/重复拖框加固（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-04；仅本地提交，未 push/未升版/未发布。
- 用户可感知：① 双语对照、覆盖翻译的 `_translated.pdf` 现在与框选翻译共用 `heading_of` 标题判定，章节/节/大小更大的短标题分别以 `#`/`##`/`###` 加粗分级（Serre c09：第9章/阿廷定理/9.1/9.2/9.3/9.4 二级、对 (i)⇒(ii) 证明的应用 三级；仍 6 页、warn 0）；② 主阅读器框选翻译：拖框草稿 ref+state 同步、pointerup 在 state updater 外提交、pointerdown 阻止原生拖选/只收主键、pointercancel 收尾、换页丢弃在途草稿。
- 根因：① reading PDF 由 `page-NNN.md`（纯拼接块文本，无 `#` 标记）渲染，而框选视图从块大小/编号判定标题，所以只有框选有加粗；新增 `tools/translation_headings.py`（原 `md2overlay_typst.py` 的标题判定迁出复用），rebuild-translated 与 translate-job 用带标题标记的 draft（无块缓存的页回落 plain）。② 旧 `maskUp` 在 `setMaskDraft(draft => …)` 的渲染阶段 updater 里调用 `savePageMasks`（副作用 + masksRef 竞态）且 maskDown 不 preventDefault；**该症状未能用真实 ReaderView 无头夹具复现**（单页/翻页/位图/文本层路径都能一页多框），所以是加固假设，需用户真机复核。
- 入口：`tools/translation_headings.py`（heading_of/marked_block_md/mark_translated_blocks/cache_markdown + CLI）；`tools/md2overlay_typst.py`（改为 import）；`src/host/routes/translation.js`（TRANSLATED_RENDER_REVISION='r3' + helper draft）；`src/host/translate-job.js`（helper）；`src/client/features/reader/reader.js`（maskDraftRef/maskDown/maskMove/maskUp/page-reset effect/onPointerCancel）；`test/translation-headings.test.mjs` 14、`test/mask-draft.test.mjs` 8、`test/latex-to-typst.test.mjs` 22。
- 验证：全仓 `test/*.test.mjs` **221/221 通过**；`translation-headings` 14/14（含 Python 真跑）、`mask-draft` 8/8、`latex-to-typst` 22/22；`check-routes`/`arch-snapshot`/`check-keys`/`check-deps`/`node --check`/`py_compile` exit 0；`build:client` → client.js 3,169,633 bytes / SHA-256 `F8203EFB9BD91DA5C3D6C285AB67AC9DEF5D60A23E874E186E207DA95C07E5A8`，`build:host-ui` 无 diff；真实 c09 标题稿重排 translated 6 页 warn 0（260,974 bytes，SHA-256 `97227BC2121A43F6A0FC198E7E3E6FE8C639278E9983AD7D4957FAE4DC8B7751`），转图人工看 p1/p6 标题加粗正常；真实 ReaderView 无头夹具单页/翻页拖多框 11 条相关检查全过；overlay 重构后重排产物 hash 与当前实际 overlay 一致（19DF…A99F，6 页）；rebuild-route-test 9/9、translate-job-typst-test exit 0。
- 未覆盖：真实 DSH 窗口未手测；框选“换页后不能拖/一页一个框”未复现，需用户刷新/重载后复测，若仍出现请给出章节页、主栏/右栏、输入设备与控制台报错；标题加粗依赖块缓存（整页回退页无），启发式沿用 overlay，`9.4：…`（全角冒号）与 `习题` 仍不加粗（与框选视图一致）；实际缓存 `.render-version` 当前是 `2.1.0-typst-r2`，r3 Host 重载后首次打开会自动重排一次写 r3（不调模型）。

## T-20261219-05 · 索引 SVG 按钮移入「标注」工具条（主栏 + 分栏/右栏，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-05；仅本地提交，未 push/未升版/未发布。
- 用户可感知：主栏顶栏页码/缩放排不再有索引 SVG 按钮，它现在位于展开工具条的「标注」组末尾（撤销/重做之后）；右栏预览与分栏 PDF 面板的索引 SVG 也从顶行移到下方「标注」工具行（疑问工具之后、笔记入口之前）。索引按钮图标、aria-label「索引」、展开态、目录/书签/搜索、Ctrl/Cmd+F、跳转行为都不变。
- 入口：`src/client/features/reader/reader.js`（`h(IndexDrawer,{...origin:'reader'})` 从 `.md-reader-bar` 移入 `readerSectionAnnot` 的 `.md-reader-drawbar` redo 之后）；`src/client/features/reader/side.js`（`indexEntry,` 从 `md-side-row-top` 移到 `md-side-row-annot` 的 `md-side-section[data-label=标注]`，疑问之后 `notesRow` 之前）；`src/client/app/theme.js` 选择器改 `.md-reader .md-reader-drawbar .md-index-trigger`；`test/index-drawer.test.mjs` 新增 2 条位置断言（16/16）、`test/workspace-split.test.mjs` 更新顶行/标注行断言（360 checks）。
- 验证：全仓 `test/*.test.mjs` **221/221**；`node --check` reader.js/side.js/client.js exit 0；`check-routes`/`arch-snapshot`（不变 routes=146 zh=en=1823 localStorage=53 endpoints=124）exit 0；`client.js` 重建 3,170,006 bytes / SHA-256 `DB3A08D580D783F785FDF409D557044F4C209F44B138AB3BF44F4D5427608019`；`build:host-ui` 无 diff。无头真实 ReaderView 夹具展开 `.md-tools-toggle` 后测量：触发器 32×32 位于 drawbar（x=1104,y=72,w=327,h=32）内、`closest('.md-reader-drawbar')` 真、顶栏无 `.md-reader-bar .md-index-trigger`，截图 `shots/01b-tools-open.png` 已人工查看。
- 未覆盖：真实 DSH 窗口未手测，需刷新/重启加载新 client；右栏/分栏位置为静态断言 + 同一 `SidePdfView` 覆盖，未单独做右栏窄栏截图（32px 沿用 `.md-side .md-index-trigger` 规则）。

## T-20261219-06 · 译文标题缩小并分级 + 「选中文字」拖选复制修复（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-06；仅本地提交，未 push/未升版/未发布。
- 用户可感知：① 双语/覆盖的标题不再巨大且大/小标题有区分：9pt 正文下 H1（第9章/阿廷定理）12.60pt、H2（9.1/9.2/9.3/9.4）10.80pt、H3（对 (i)⇒(ii) 证明的应用）9.72pt，均加粗（旧为 H1/H2 都 16.13pt、H3 12.31pt）。Serre c09 已重排 6 页/warn 0。②「选中文字」恢复拖选→浮出操作条→复制原文（已复制）/引用到聊天；无头真实 c09 文本层实测拖选得到多行选区，点击复制后剪贴板读回一致。
- 根因：① md2typst 把 `#` 与 `##` 都折成 Typst level1，且 em 尺寸叠加 Typst 默认标题字号（1.4em/1.2em）→ 16.13/16.13/12.31pt；修复为只在 `MATH_DESK_TRANSLATED_READING=1`（route/job 传）下用绝对字号 size×1.40/1.20/1.08 且 `#/##/###` 直接映射 Typst level 1/2/3。② 7759fb2 的 `.selecting .endOfContent{top:0}` 在 mousedown 时让 endOfContent 盖住整层文字，当前 Chromium 因此不延伸选区（`getSelection()` 为空）；删除该规则及 `.selecting` 的 mousedown/pointerup 监听，保留页面下方的 endOfContent 边界与 markedContent display:contents。
- 入口：`tools/md2typst.py`（`MATH_DESK_TRANSLATED_READING` 分支 + preamble 绝对字号）；`src/host/routes/translation.js`（env + `TRANSLATED_RENDER_REVISION='r4'`）；`src/host/translate-job.js`（env）；`src/client/features/reader/text-select.js`（删 selecting 守卫）；`src/client/app/theme.js`（删 `.selecting .endOfContent` 规则）；`test/translation-headings.test.mjs` 17、`test/pdf-text-select.test.mjs` 18、`test/latex-to-typst.test.mjs` 22。
- 验证：真实 c09 `_translated.pdf` 6 页、260,994 bytes、SHA-256 `A993AC67091C274BA84C5E5250A1802A3C0745AF5E3D5AFBEAF13DE5DE6FC827`、warn 0；PyMuPDF 实测 9.0/12.60/10.80/9.72pt，转图看 p1/p6 正常；`client.js` 重建 3,169,176 bytes / SHA-256 `72E7557EBA45ECD69A818E986C1760C9F24CE24A0B84D88F0AA1073F435EC676`，`build:host-ui` 无 diff；`check-routes`/`arch-snapshot` exit 0；无头真实 ReaderView 夹具 `verify-text-select.mjs` run7 通过（真实鼠标拖选多行、操作条出现、点击复制后状态已复制、clipboard.readText 与选区一致；修复前同夹具 selection 为空；临时禁用 .selecting 规则后选区恢复）；全仓 221/221（中间一次 `ocr.test.mjs` 偶发失败，单独重跑 65/65；重跑整套见本轮最终结果）。
- 未覆盖：真实 DSH 窗口需刷新/重开加载新 client 后验收；r4 字号比例如需再调可改 1.40/1.20/1.08 三个数并再 bump revision；`.selecting` 移除后若极端拖出页面重现扩选需另做边界方案（不要恢复 top:0）；其它 reading PDF 不受影响；「引用到聊天」按钮本轮未单独点击。

## T-20261219-07 · 连续模式打开后页码不更新（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-07；仅本地提交，未 push/未升版/未发布。
- 用户可感知：记住为「连续」模式的章节重新打开/重载后，滚动整章会实时更新工具栏页码；打开「选择文字」后继续滚动也照常更新。之前页码停在初始值，需手动切模式或翻页才恢复。
- 根因：连续滚动上报 effect 依赖 `[reader.mode, reader.page, props.stageRef]`，但加载中的 `ReaderView` 没有渲染 stage，effect 首次运行因 `stageRef.current` 为空直接返回；记住的连续模式从 loading→ready 时 mode/page 不变，effect 不重跑，滚动监听从未挂上。
- 入口：`src/client/features/reader/reader.js` 该 effect 依赖加入 `reader.phase`；重建 `client.js`（3,169,190 bytes，SHA-256 `41D075C12B5A64F8F99BC25C300BF01CBA3401613CB36012A95C760DDC6D1848`）；新增 `test/reader-continuous-scroll.test.mjs` 3 checks。
- 验证：无头真实 `useReaderPanel + ReaderView` + Serre c09 夹具预置 remembered continuous，修复前滚到 p4/p5/p6 页码全停 1；修复后 p4→4、开「选择文字」p5→5、p6→6（`CONTINUOUS PROBE OK`，4 PASS）。`reader-continuous-scroll` 3/3、`pdf-text-select` 18/18、`client-build` 16、`arch-snapshot`/`check-routes`/`client-modules`/`hook-bindings`/`build:host-ui`/`node --check` 均 exit 0；全仓 **222/222 文件 exit 0**。
- 未覆盖：真实 DSH 窗口需刷新/重开加载新 client 后手测；无头夹具 mock Host JSON、仅真实 PDF；未改单页/译文/分屏/共享页协议。

## T-20261219-08 · 所有绘制样式改为一次修改、全局实时记忆（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-08；仅本地提交，未 push/未升版/未发布。
- 用户可感知：普通笔墨色/粗细、荧光笔形态/颜色/大小、橡皮大小、文字框完整样式（字号、字体、颜色、粗体/斜体、对齐）都改一次全局记住，主栏/右栏/白纸、切页/重开/重启一致；改一个字段不重置其他字段，字号不再被其他面板的旧值拉回；调整已有文字框样式也更新全局记忆。
- 根因：全局 hook 以前只记 `penWidth`/`eraseSize`，笔色/荧光笔状态是各面板本地 `useState`；`useInkEditorState` 的 `noteStyle` 也是每实例本地副本，只写 font/size 旧键且无订阅，颜色/粗斜体/对齐不持久化；`patchSelection` 改已有文字框不进全局记录。
- 入口：`src/client/features/settings/ink-style.js`（单一 `InkStyle` 记录 + `noteStyle` 嵌套合并/归一化/订阅 + 旧键只读迁移）；`reader/reader.js`、`reader/side.js`、`ink/state.js`、`blanks/blanks.js` 全部改为消费同一 hook；`settings/highlight.js` 代理兼容；重写 `test/ink-style.test.mjs` 56 checks、`test/note-size-memory.test.mjs` 20 checks。
- 验证：真实 `ReaderView` 工具栏 UI 改样式→刷新→控件仍保持（27/27 PASS）；多面板真实 hook + `useInkEditorState`（6/6 PASS）；全仓 **222/222 文件 exit 0**；`client-build` 16、`events` 23、`arch-snapshot` 零 diff、`check-routes`、`client-modules` 9、`hook-bindings` 33、`build-host-ui` 无 diff、`node --check` 全过；`client.js` 3,172,923 bytes，SHA-256 `C7D0AD4BE5A466797FC86D700FA17007CBAEE961429D2C0FDF46082C69B078C8`。连续模式/选字回归夹具 4 PASS。
- 未覆盖：真实 DSH 桌面窗口需刷新/重启后手测；已绘制对象逐对象填充/线型/opacity 不改为全局默认；旧单用途键保留作迁移，回滚旧 build 再写会丢新字段。

## T-20261219-A · 章级课本习题索引数据层（A 片，已撤回）

- 状态：**已撤回（2026-12-19 H，用户要求）**；相关代码/测试已删除，不随本批发布；以下为历史记录，详见 `docs/changes/next.md` T-20261219-H。
- 用户可感知：暂无 UI 变化；打开笔记时后台静默建立/刷新 `<library>/.pdfdesk/exercises/<book>/<code>/index.json`（仅 `dsh-math-figure` 附加插件启用时），按地址归并旧答案（c02 3 条、c18 13 条），题干只取章节源数据。
- 入口：`src/host/routes/notes.js`（note-html 成功响应后 `quizService.schedule`）、`src/host/exercise-quiz.js`、`src/host/exercise-legacy.js`、`src/host/exercise-quiz-service.js`、`extensions.js`（`has`）、`book-rename.js`/`book-ids.js`（`.pdfdesk/exercises` 随书改名）。
- 验证：`node test/exercise-quiz.test.mjs`(97)、`node test/exercise-quiz-route.test.mjs`(24)、`note-html`(125)、`routes-notes`(152)、`arch-snapshot`/`check-routes` 均 exit 0；真实 c02/c18 只读核对见 next.md。
- 未覆盖：章级 HTML/入口（B 片）、写回与问 AI（B2/E/F）；真机 add-on 启停待 B/E 一并验证。

## T-20261219-D1 · 新思维导图内核（D1 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-D1；仅本地提交，未 push/未升版/未发布。
- 用户可感知：暂无 UI 变化；新增独立的新思维导图内核模块（`dsh.mindmap/1` schema、确定性布局、章节材料投影、提示词、bundle 原子存储/撤销/失效标记）；旧数学插图与旧思维导图不变。
- 入口：`packages/math-figure/src/mindmap/{schema,layout,project,guide,store}.js`；测试 `test/mindmap-core.test.mjs`。
- 验证：`mindmap-core`(383)、`math-figure-illustration`(172)、`check-routes`、`arch-snapshot` 均 exit 0；真实 c02/c18 投影预算见 next.md。
- 未覆盖：服务/路由/jobs（D2）、交互式 HTML 页面（D-page）、宿主导图标签（D3）、图层（E）、问 AI/导出（F）待后续分片。

## T-20261219-C · 笔记页检索（C 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-C；仅本地提交，未 push/未升版/未发布。
- 用户可感知：已保存笔记顶栏新增「搜索」；关键词/公式（正文、`\frac` 源、渲染后文本如 `U(R)`）可搜，显示第几处/共几处，上一处/下一处/Enter 回绕；命中自动切到所在节、展开折叠例卡并滚到可见位置；Esc 关闭清高亮；笔记标签聚焦时 `Ctrl/Cmd+F` 归笔记搜索，不再被 PDF 索引抽屉抢。
- 入口：`src/host/note-reader.js`（顶栏按钮/查找行/`NOTE_READER_SCRIPT` 查找控制器）、`src/host/html-render.js`（仅 noteReader 页 `data-pdfdesk-tex`）、`src/client/features/notes/view.js`（父级 Ctrl+F 转发）、`src/client/features/reader/reader.js`（`!hideTopBar`）、`src/client/features/workspace/split.js`（`focused`）；`client.js` 重建；新增 `test/note-search.test.mjs`。
- 验证：`note-search`(53)、`note-reader`(65)、`note-html`(125)、`note-view`(111)、`note-title-math`(77)、`note-live-tab`(137)、`html-render`(568)、`client-modules`(9)、`workspace-split`(360)、`client-build`(16)、`arch-snapshot`、`check-routes`、`build:host-ui` 均 exit 0；真实 Edge headless 验收 **42/42**（截图 13 张：`.dsh-scratch/note-search/*.png`）。
- 未覆盖：子串匹配非语义（`\dfrac`≠`\frac` 等）；跨块不命中；搜索状态不持久；live preview/打印页无搜索；真实 DSH 桌面窗口未手测。

## T-20261219-D2 · 新思维导图服务/路由/后台任务（D2 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-D2；仅本地提交，未 push/未升版/未发布。
- 用户可感知：新导图数据与后台能力就绪（`/math-figure/map*`）：章总览/链图/内图按需生成、后台继续、失败保留旧图可重试、缓存复用、修改/撤销/删除、图层自动生成、整章自包含导出；旧数学插图/旧导图路由不受影响。
- 入口：`packages/math-figure/src/mindmap/service.js`；`packages/math-figure/index.js`（仅 prefix 先分发 `/math-figure/map*`）；测试 `test/mindmap-service.test.mjs`。
- 验证：`mindmap-service`(247)、`mindmap-core`(383)、`math-figure-service`(51)、`workbench-jobs`(89)、`math-figure-illustration`(172)、`illustration-gating`(90)、`events`(23)、`check-routes`、`arch-snapshot` 均 exit 0；真实渲染 smoke 7/7。真实 Edge 端到端由 D-page 的 mock 验收 143/143 覆盖。
- 未覆盖：`/map-ask`（F1）；真实 provider abort/跨进程锁；单图重生成后的旧 generator stale 判定；图层生成/重试 UI。

## T-20261219-D-page · 新思维导图交互式 HTML 页面（D-page 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-D-page；仅本地提交，未 push/未升版/未发布。
- 用户可感知：导图标签页可用：总览/链图/内图按需生成且后台继续、平移缩放（10–800%/光标锚定/拖拽/适合窗口/100%）、小地图、专注、面包屑、入口卡独立生成按钮、状态徽标、图层、整包搜索（Ctrl+F）、可折叠编辑（标题/修改要求/高级 JSON/撤销）、删除重建、深色/窄屏、离线只读导出。
- 入口：`packages/math-figure/src/mindmap/{html.js,html-client.js,html-style.js}`；测试 `test/mindmap-html.test.mjs`。
- 验证：`mindmap-html`(181)、`mindmap-core`、`math-figure-illustration`、`check-routes`、`arch-snapshot` 均 exit 0；真实 Edge headless 验收 **143/143**（截图 14 张：`.dsh-scratch/mindmap-samples/shots/`）。
- 未覆盖：真实模型输出质量（手造 fixture）；宿主内嵌（D3）；图层生成/重试按钮；问 AI（F1）。

## T-20261219-F1 · 问 AI 此节点 + 导出整章按钮 + 图层生成/重试（F1 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-F1；仅本地提交，未 push/未升版/未发布。
- 用户可感知：导图里选中节点后「问 AI 此节点」可用（只读当前图+选中节点+邻接边，显示引用：图/节点/rev，不改图）；顶栏新增「导出整章」下载离线自包含 HTML；例题/习题图层未生成/失败时可在图层面板点「生成/重试」。
- 入口：`packages/math-figure/src/mindmap/service.js`（`handleAsk` `/map-ask`）；`html.js`/`html-client.js`/`html-style.js`（`data-mm-export`、`data-mm-layer-generate`）；新增 `test/mindmap-ask.test.mjs`、`test/mindmap-f-actions.test.mjs`。
- 验证：`mindmap-ask`(74)、`mindmap-f-actions`(60)、`mindmap-html`(181)、`mindmap-service`(247)、`mindmap-core`(383)、`check-routes`、`arch-snapshot`、`mindmap-d2-smoke`(7) 均 exit 0；真实 Edge headless：`edge-f1` **27/27**、`edge-verify` **143/143**，exit 0。
- 未覆盖：真实 provider 的 system 行为（无真实模型调用；服务端无图写入路径）；超时后后台流可能自然结束（结果丢弃）；问 AI 仅节点级、纯文本回答；DSH 宿主内嵌与真实下载未在完整宿主里手测（D3 接）。

## T-20261219-B · 章课本习题三层 HTML + 入口门控（B 片，已撤回）

- 状态：**已撤回（2026-12-19 H，用户要求）**；相关代码/测试已删除，不随本批发布；以下为历史记录，详见 `docs/changes/next.md` T-20261219-H。
- 用户可感知：启用 `dsh-math-figure` 后，章节/书页的旧习题入口变为「课本习题」标签：章级按节星系图 + 全部题题干直列 → 点星系 1 秒模糊过场 → 该节星图（全部题）→ 单题页（题干常显、未解答显示「暂无解答」、旧答案按地址挂回、星级/短标题/标签/摘要仅生成后显示、题内生成解答/问 AI 挂点）；关闭 addon 完全保持旧行为。
- 入口：`src/host/chapter-exercise-bank.js`、`chapter-exercise-assets.js`、`chapter-exercise-service.js`；`src/host/routes/notes.js`（2 新路由）；`src/host/note-projection.js`（`hideExercises`）；客户端 `shared/textbook.js`/`api.js`/`tabs.js`/`split.js`/`artifacts.js`/`diagnostics.js`/`use-workbench.js`/`reader.js`/`address-bridge.js`/`html-view.js`/`chat/pane.js`/`shared/events.js`；`client.js` 重建；新增 `test/chapter-exercise-bank.test.mjs`(40)、`chapter-exercise-route.test.mjs`(33)、`chapter-exercise-gating.test.mjs`(29)；`arch/snapshot.json` routes 146→148。
- 验证：上述测试 + `note-html`(125)/`routes-notes`(152)/`exercise-quiz-route`(26)/`workspace-split`(361)/`illustration-gating`/`client-build`/`events`/`client-modules`/`note-view`/`note-projection`/`html-tab`/`artifact-html`/`arch-snapshot`/`check-routes` 均 exit 0；真实 c02/c18 只读核对通过；真实 Edge headless **47/47**（10 张截图 `.dsh-scratch/chapter-exercises/browser-*.png`）。
- 未覆盖：题内生成解答写回仍走旧 `exercise-page`（`.solutions.json`/旧 `.md`）再重建；旧产物/旧会话「加载习题」仍是历史入口；`ask-ai` 的 chat 处理待 F2；真实 DSH 宿主内完整交互未手测；c18 页约 5.8 MiB。

## T-20261219-D3 · 宿主 addon 标签 + 新思维导图入口 + 旧预览「在标签中打开」（D3 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-D3；仅本地提交，未 push/未升版/未发布。
- 2026-12-19 H 更新：标签/导图页保留；导图习题层点击不再打开新章页，改为提示从旧「习题X 解答」产物进入；删除内部 `exerciseUrlBase`/旧页 `url`。
- 用户可感知：启用 `dsh-math-figure` 后，笔记页「本章思维导图」不再弹旧浮层，而是在工作区开一个「思维导图」标签（直接显示章 Atlas，不自动生成；随宿主亮/暗主题切换不重载；两栏可各一份共享服务端版本；标签里点习题层只提示从旧分节习题产物进入，不再打开已删除的章级页）；旧「数学插图」浮层照旧可用，顶栏多一个 SVG「在标签中打开」按钮；关 addon 后遗留标签显示「附加插件未启用」占位不报错不请求。
- 入口：`src/client/features/workspace/addon-registry.js`（新）、`workspace/{layout,tabs,split}.js`、`app/plugin.js`、`app/panes/reader.js`、`features/reader/reader.js`、`shared/locale.js`、`packages/math-figure/{client.js,ui.html}`；`client.js` 重建；新增 `test/workspace-addon-tab.test.mjs`(108)。
- 验证：`workspace-addon-tab`(108) + 20 条相关回归 + `address`/`chat-question-inject`（旧断言更新）、`arch-snapshot`（zh/en 1826）、`check-routes`、`client-build`(16)、`build:host-ui` 均 exit 0；真实 Edge headless **31/31**（7 张截图 `.dsh-scratch/addon-tab/browser-*.png`）。
- 未覆盖：真 `ReaderView`/`SplitWorkspace` React 壳未在浏览器跑（harness 用真实 client.js/ui.html/renderMindmapPage 页/B 页 + 近似 stage）；仅 sectionId 无 address 的 open-exercise 只开首页；addon 页同源（trusted addon）。

## T-20261219-F2 · 课本习题「问 AI 这道题」只读通道接通（F2 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-F2；仅本地提交，未 push/未升版/未发布。
- 2026-12-19 H 更新：入口改挂旧按节单题页「显示解答」旁的「问 AI 这道题」，F2 协议/队列/只读提示不变；旧页原始消息由 ArtifactHtmlStage 补章身份；浏览器实测按钮消息 10/10、协议 93 checks。
- 用户可感知：在旧按节单题页点「问 AI 这道题」，会在该章习题对话里以可见的「问 AI 这道题」气泡发起只读提问（带当前题题干，隐藏只读要求：不改题干/答案/文件、不生成解答产物）；重开对话仍显示为这一句可见提问。
- 入口：`src/host/exercise-bank.js`（按钮）+ `src/host/exercise-bank-assets.js`（`askAiAbout`）；`src/client/features/workspace/address-bridge.js`（`readActMessage` ask-ai）、`src/client/features/chat/act-queue.js`（签名/字段）、`src/client/features/chat/pane.js`（`HTML_ACT_TURN_ACTIONS`/`htmlActKindOf`/`htmlActRequest`/`injectedRequestLabel`）；`client.js` 重建；`test/textbook-ask.test.mjs`(93) + `.dsh-scratch/textbook-ask/chain-check.mjs`(18)。
- 验证：`textbook-ask`(93)、`chain-check`(18)、`act-bridge`(76)、`html-act-kinds`(39)、`chat-act-queue`(63)、`chat-card`(338)、`chat-pane`(428)、`chat-question-inject`(38)、`chat-message`(81)、`chat-action`(72)、`workspace-split`(361)、`workspace-addon-tab`(108)、`client-modules`、`hook-bindings`、`events`、`settings-tabs`、`arch-snapshot`、`check-routes`、`client-build` 均 exit 0。
- 未覆盖：未跑真实浏览器/模型；只读靠 prompt+客户端不写回（非服务端工具禁用）；ask-ai 落在既有习题会话；同地址不同问题气泡首行可能相同。

## T-20261219-G1 · 习题解答写回 canonical + 旧习题产物从「过往产物」收起（G1 片，已撤回）

- 状态：**已撤回（2026-12-19 H，用户要求）**；相关代码/测试已删除，不随本批发布；以下为历史记录，详见 `docs/changes/next.md` T-20261219-H。
- 用户可感知：在「课本习题」生成解答后，答案直接写进章级 canonical 索引（不再只存在于旧 `.md/.solutions.json`；旧链仍写以兼容回退）；启用 math-figure 时章节页「过往产物」不再列旧习题 MD/HTML/PDF（文件仍在磁盘，关 addon 可见），其它文件照常。
- 入口：`src/host/routes/notes.js`（新 `POST /pdfdesk/chapter-exercises/answers`）；`src/client/features/chat/pane.js`（`writeSolutions` 双写/失败隔离/事件保留）；`src/client/features/artifacts/artifacts.js`（`withoutLegacyExerciseArtifacts`/`ChapterEntries`）；`client.js` 重建；新增 `test/chapter-answers.test.mjs`(58)；snapshot routes 148→149 / endpoints 124→125。
- 验证：`chapter-answers`(58)、`chapter-exercise-bank`(40)、`route`(33)、`gating`(29)、`exercise-quiz`(97)、`quiz-route`(26)、`exercise-page`(125)、`exercise-bank`(56)、`note-html`(125)、`routes-notes`(152)、`chat-act-queue`(63)、`chat-pane`(428)、`chat-card`(338)、`chat-question-inject`(38)、`workspace-split`(361)、`client-modules`、`hook-bindings`、`events`、`arch-snapshot`、`check-routes`、`client-build` 均 exit 0。
- 未覆盖：canonical 读-改-写与后台 ensure 的理论竞争窗口（未改 A 服务）；重复 POST 非零写盘幂等；未真机手测生成解答→刷新；未跑 build:host-ui。

## T-20261219-G2 · 真实模型实测后的导图加固（A/B 决策 + 地址/JSON 容错 + mm-p2）（G2 片，待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-G2 与 `packages/math-figure/docs/MINDMAP-REDESIGN.md` 附录；仅本地提交，未 push/未升版/未发布。
- 用户可感知：真实模型生成章导图/链图/习题层更稳：模型常见的“习题地址漏/多写 -s2.x 后缀”与“JSON 字符串里公式单反斜杠未转义”会被自动无损纠正（真正缺题/错题仍报错可重试）；提示词升级 mm-p2（旧 mm-p1 图标可能过期可重建）；默认仍为序列 JSON 直出（A）策略，A 实测结构与成本优于 B 底稿方案。
- 入口：`packages/math-figure/src/mindmap/{schema,guide,service}.js`；新增 `test/mindmap-layer-repair.test.mjs`(16)、`test/mindmap-json-repair.test.mjs`(15)。
- 验证：真实 c02 e2e：atlas 26 节点/26 边/5 链入口通过；链图 8 节点/7 边通过；问 AI 真实回答 200；图层次轮真实回复经修复后 32 例+54 习题全通过（85/86 有知识节点引用）；真实渲染 1.57 MB、搜索索引 206；headless 截图 7 张（`.dsh-scratch/mindmap-real/shots/`）。A/B 记录 `.dsh-scratch/mindmap-ab/report.md`。测试 `layer-repair`(16)、`json-repair`(15)、`mindmap-core`(383)、`service`(247)、`html`(181)、`ask`(74) 等均 exit 0。
- 未覆盖：其它模型地址错法仍会报错；LaTeX-safe 解析对合法 `\n` 换行有字面化取舍；A/B 模型为 opencode-go deepseek-v4.1-flash（非 deepseek-account/deepseek-flash 默认）；未在真实 DSH 窗口里点生成（e2e+真实页面截图覆盖）；真实库暂无 mm-p1 图。

## T-20261219-H · 恢复旧按节习题 + 问 AI；删除章级习题新路径；OCR 追加封装续用前缀（历史阶段，已由 H2 修订）

- 状态：**已由 H2 修订**（用户确认方案 A 并要求实装，章级习题收集内核恢复且改版；OCR 追加续期与旧单题页问 AI 仍保留）。本节留作过程记录；当前验收看 `T-20261219-H2`。
- 用户可感知：启停附加插件都恢复旧按节习题入口/旧产物列表；旧单题页「显示解答」旁新增「问 AI 这道题」，复用只读 ask-ai；生成解答只写旧链。新章级课本习题页/索引/路由/写回全部删除，真实库旧缓存不删但不读；导图标签保留、习题层点击提示走旧产物。OCR 内嵌仅追加原 PDF 字节时自动续用前缀，c17 不再提示重建。
- 入口：`src/host/exercise-bank.js`、`exercise-bank-assets.js`、`routes/notes.js`（恢复 A 前）、`chapter-sessions.js`（`chapterSessionsStale`/`renewChapterSessionsAfterAppend`）、`ocr.js`（`verifiedOcrAnchor`/`embedOcrCopy`）、`base-session.js`、`routes/chapter.js`、`note-task.js`、`app/panes/reader.js`、`features/chat/pane.js`、`features/workspace/address-bridge.js`、D3 的 mindmap `service.js/html.js/html-client.js`；`client.js` 重建；新增 `test/prefix-append-renewal.test.mjs`，更新受影响的 exercise-bank/chapter-entries/textbook-ask/workspace-addon-tab/workspace-split/mindmap 断言，删除 6 个章级新路径测试、快照 routes 149→146/endpoints 125→124。
- 验证：旧 c17 旧产物真实渲染→无头 Edge 旧星图/单题/按钮/消息 **10/10**；`prefix-append-renewal` **25**、`exercise-bank` **59**、`textbook-ask` **93**、`chapter-entries` **15**；全量测试、arch/check-routes、构建结果见 next.md。
- 未覆盖：真实模型回答未调用；真实 DSH 桌面窗口需重启后手测；D3 习题层不直接定位旧分节；旧 `.pdfdesk/exercises` 磁盘缓存保留但不读不写。

## T-20261219-H1 · 手测补丁：渲染器版本 25→26，旧题库缓存重渲染出问 AI 入口（待用户验收）

- 状态：**已由 H2 接续**；`HTML_RENDERER_VERSION=26` 的旧题库缓存失效继续有效；完整记录见 `docs/changes/next.md` T-20261219-H1，现随 H2 一起验收。
- 根因：真实 c17 旧产物 HTML 是改动前（18:18 本地）生成的 `renderer:25` 缓存，不含新按钮；源 Markdown 未变，`/artifact-html` 判定缓存仍有效，直接返回旧 HTML。
- 修复：`src/host/routes/artifacts.js` 的 `HTML_RENDERER_VERSION` 25→26；旧缓存下次请求自动重渲染；同步 artifact-html/chrome-autohide 断言。全量测试 233/233 exit0（71.8 s），artifact-html 123、chrome-autohide 94、exercise-bank 59。需用户重载 DSH 后再测「问 AI」入口。

## T-20261219-H2 · 方案 A 实装：章节习题统一星系总览 + 章级收集内核 + 笔记卡片跳转（初版，已由 H3 修正）

- 状态：**已由 H3 修正**。用户手测显示 H2 误把自己新搭的节/题页面当作星系目标，且回弹/标题 LaTeX/问 AI 不合格。总览、收集内核、统一入口、旧产物保留、笔记跳转仍有效，错误的内部视图已撤；当前验收看 H3。
- 用户可感知：章节页始终只有一个「章节习题」主入口（不依赖附加插件）；打开是方案 A 浅色/深色星图风格总览——每页最多 5 个可点击星系（每个是分节星图的迷你轨道图，轨道/小点按题数）、顶部 `⊛` 直达、底部同款翻页、只显示标题/统计/分节题签，不显示题目内容、无章级打印。点星系/⊛进入生成好的分节星图；再点行星进入单题页，「问 AI 这道题」「生成解答」沿用；节内「打印本节」只打印当前节题目与已有解答。过往产物全部保留（含附件/复制/截图等自定义习题）。笔记生成成功即自动备好 `.pdfdesk/exercises/.../index.json + chapter.html`，笔记里每个源习题分节都有习题卡片可点击跳到统一页；生成解答写回 canonical 并重建页面。
- 验证：真实 c02（7 组/54 题）与 c17（5 组/53 题）只读源生成；无头 Edge 1600×1000/1280×900 交互 **各 19/19**；打印 PDF 只含当前节 1 页；全量测试 **239/239 文件 exit 0**；`client.js` 重建并过 client-build；详见 next.md。

## T-20261219-H3 · 手测驳回后的修正：星系进旧版按节首页；总览停止回弹；标题 KaTeX；撤掉 tb 节/题视图（初版，已由 H4 补修）

- 状态：**已由 H4 补修**。H3 仍有真实指针被遮、旧 ask 校验顺序拒收、无 sidecar 旧答案未迁移、切屏位置丢失、题目内分段压缩等问题，用户复测后 H4 已逐项修；当前验收看 H4。
- 范围：用户明确选择“保留章级总览，只按确认范围修”。新章级总览保留；点击星系/⊛ 改为服务器返回由 canonical 自动生成的**成熟旧版按节首页**，旧的 `tb-section/tb-question` 页面从最终产品移除。修了总览桌面视口锁/overscroll（不再回弹）、分节标题 KaTeX（真实 c18 上标①）、旧首页生成解答 canonical 双写范围。旧首页仍能按行星→悬赏单→开始调查→单题→问AI/生成/打印/导出。
- 验证：全量 239/239 exit0；真实 c18 在 1216×903、1280×900、1600×1000、1920×1080 明/暗各 11/11；`textbook-ask`93、`chapter-exercise-bank`23、`chapter-exercise-route`35、`chapter-answers`58、`exercise-bank`59 均 exit0；真实模型未调用，需用户重载手测。

## T-20261219-H4 · 复测根因修复：真实指针命中、旧 ask 身份继承、旧解答兼容、切屏位置记忆、题目内分段（初版，ask 消费/旧题信息已由 H5 调整）

- 状态：**已由 H5 调整**。真实命中、旧解答迁移、切屏位置与分段修继续有效；H4 的 ask 自动只读发问不是用户想要，H5 改为未发送引用；旧解答迁移还补了旧题名/星级。当前验收看 H5。
- 根因/修法：`⊛` 同时被 `.cx-page` 与 H1 大标题行盒盖住 → pointer-events + 快捷符层叠；旧 bank ask-ai raw 无 bookId/code，在 ArtifactHtmlStage 补身份前就被 readActMessage 拒 → 只对缺省字段从已注册 frame 继承；无 addresses sidecar 的旧解答被忽略 → 仅在 sidecar 缺失且题名编号/题数严格相等时复用推断 anchors，stale 仍拒绝；切屏丢失 sectionId/address/tab/scroll → 新总览与旧页通过既有 bank-view/restore 回复合，返回链接 reset=1 清位置；题目源单换行被 CommonMark 合并 → 仅生成旧版页面时把非结构正文/公式行分段，保护表格/列表/公式块。
- 验证：全量239/239、78.1s；真实 c18 Edge 1216明暗/1280明各15/15（真实鼠标坐标 hit-test与点击、旧页问AI raw、生成act、状态回报、重挂恢复）；真实 c02 memory 7/7；真实 c17 旧稿无 sidecar 的7道解答迁移且旧首页7颗solved planet；`chapter-exercise-bank`26、`exercise-quiz`98、`textbook-ask`95。未调用真实模型，需用户重载手测。

## T-20261219-H5 · 手测口径修正：问 AI 只走未发送引用；旧稿题名/星级/元数据随可信迁移补齐（待用户验收）

- 状态：**待用户验收**；完整记录见 `docs/changes/next.md` T-20261219-H5；仅本地提交，未 push/未升版/未发布。需重载 DSH 后手测引用 chip 和真实模型问答。
- 内容：旧 bank `ask-ai` 通过 readActMessage 后，reader 改为 `askQuoteFromAct`→既有 `addQuoteToChat` 写进答疑未发送草稿通用 quote chip，reveal chat；不 queueChatAct、不填正文、不自动发、不写文件；pane `HTML_ACT_TURN_ACTIONS` 不放 ask-ai。无 sidecar 旧解答迁移时，除答案/拆解外还用可信 anchors 读取旧 md 真实 `##` 题名与 `:::stmt` 开头 ★★★★★，旧 catalog 有值优先、previous 更丰富摘要/标签不被部分条目清空，不编造缺失 summary/tags。
- 验证：真实 c17 只读构建 `answers=7,meta=7,scaffolds=1`；旧页 bank-data 前3题题名与星级 `3/2/2` 星、第3题 same=true；旧首页7个已解行星。最终全量239/239 exit0（79.3s）；`textbook-ask`96、`exercise-quiz`101、`workspace-split`361；client.js 3,206,273 bytes SHA-256 790ED86D…D6FB。未调用真实模型，需用户重载后确认引用出现且不自动发送。

## T-20261220-H6 · 章节习题空态明确一般流程说明（待用户验收）

- 状态：**待用户验收**；仅本地改动，未升版/未 push/未发布。无需改 client.js；重载/刷新后打开空章即可。
- 内容：空态标题下方明示「一般流程：打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 读取出习题。」并提示当前源尚无读出习题、完成流程后重新打开本页。只改空态说明，正常总览/数据/入口不变。`CHAPTER_BANK_RENDERER_VERSION` 3→4，旧空章缓存自动失效重写。
- 验证：`chapter-exercise-bank`27、`chapter-exercise-route`35；真实主栏宽1216×903无头Edge空态截图 `.dsh-scratch/chapter-exercises/empty-workflow-guide.png`；最终全量239/239 exit0（78.6s）。

## T-20261220-H7 · 笔记准备页复用聊天前缀/OCR，空习题页同一入口（待用户验收）

- 状态：**待用户验收**；仅本地提交，未升版/未 push/未发布。改 client.js，需重载 DSH；未实际启动 OCR/模型，未写真实库。
- 根因：空笔记章节条目的「生成笔记」旧实现只打开笔记页骨架，不启动任务；c00 前置封面目录无正文/无 notebook。用户确认：入口点击不生成；先进入笔记风格准备页说明流程 + 提供 OCR/前缀按钮；空习题页同一入口；必须复用聊天页前缀/OCR。
- 内容：新 `notes/preparation.js` 直接复用聊天 `useChatPrefix/chatPrefixAction/chatPrefixPhase` 与 `createChatPrefix` callback；无卡片且前缀未 ready 时显示准备页，ready 后回旧笔记骨架；没有调用任何 note task/模型。空习题页按钮发内部 `open-note-prep` pane 动作（仅打开笔记准备页），渲染版本5。`.md-note-prep*` 仅用允许 token，按钮accent描边。
- 验证：新增 `note-preparation`（修复后9）；全量 **240/240 exit0，80.0s**；`act-bridge`、`address-bridge`、`chapter-exercise-bank`、`hook-bindings`33、`client-modules`9、`events`24、`arch-snapshot`、`check-routes`、`check-keys`、`check-deps`、`release-guard-test`通过；修复后 client.js 3,212,007 B SHA-256 `5F1102FF…22BB6`；build:client/build:host-ui exit0。无头 Edge 静态样张 6 张1280/1600/1920 明暗在 `.dsh-scratch/note-prep/prep-{light,dark}-{1280,1600,1920}.png`，空习题页1216 `.dsh-scratch/note-prep/exercise-empty-1216.png`；这是静态主题对照非真实 DSH 运行页。需用户重载后点测三链路与聊天/笔记共享结果。
- 首版 `7df6b4a` 运行时把 hook 放在了错误组件，用户重载遇到 `notePrefix is not defined`；已移到 `NoteViewStage` 内并加作用域回归检查。当前待再次重载手测，未实际调用 OCR/前缀。

## T-20261220-H8 · 流程末步改为「提取原文为卡片」；三版浅色视觉待用户选择

- 状态：文案已改；**视觉三选一待用户选择**，未改正式样式，未调模型/OCR。
- 文案：`preparation.js` 和章节习题空态改为「打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 提取原文为卡片。」渲染版本6；`note-preparation`10、`chapter-exercise-bank`28通过；client.js 3,212,013 B SHA-256 `644CADD8…0618`。仍需重载验证最终文案。
- 三版浅色样张在 `.dsh-scratch/note-prep/variants/`：A-paper（纸本正文，米绿纸面无卡）、B-proof（校样卡，奶白卡+编号流程）、C-margin（高亮旁批，深绿侧栏+荧光标题）；每版1600×1000 PNG同目录。等用户挑 A/B/C 后再单轮替换 `.md-note-prep*` 并处理深色/窄屏/构建。

## T-20261220-H9 · 选定 A「纸本正文」：笔记准备页正式样式落地（待用户验收）

- 状态：**待用户验收**；用户已选 A；仅本地提交，未升版/未 push。改 client.js 需重载；不调 OCR/模型。
- 内容：`preparation.js` 改成 A 的纸本结构（ eyebrow/衬线标题/流程旁注/正文状态/动作区+共用说明）；`.md-note-prep*` 改为与 Host 笔记 light V3 相同的米绿纸面 `#edf0df`、深绿衬线标题+黄绿底线、浅绿流程框、电气蓝描边按钮；深色采用笔记 dark A 夜里配色，640px窄屏调整。共享前缀 Hook/按钮/事件/条件均未动。流程末步继续是「提取原文为卡片」。
- 验证：`note-preparation`12；全量240/240 exit0 79.5s；`theme-scope`、`client-build`16、`side-jump`14、`hook-bindings`33、`client-modules`9、arch/route/keys/deps/release guards通过；client.js 3,217,361 B SHA-256 `F8D367F...F8E1`。真实theme.CSS+production markup静态样张 `.dsh-scratch/note-prep/A-prod-{light,dark}-{1280,1600,1920}.png`、`A-prod-light-640.png`；未真实重载DSH界面，需用户手测。

## T-20261220-H10 · 连续模式切模式后立刻滚动被跳转重试拉回/报告丢失（待用户验收）

- 状态：**待用户验收**；仅本地提交，未发布。主阅读器真实无头对照通过；右栏同构修复仅有静态断言，未实际滚轮验收。
- 根因：`scrollToPage` 的延迟重定位`[80,240,600,1000]`未跟踪，用户切连续后马上滚动会被后续重试拉回；`onScroll` 在`switchingMode`/`jumpingUntil`保护期直接return不补报，导致一次手势停止后页码长期旧值。旧无头探针等待1200ms再直接设scrollTop，绕过了竞态。
- 修法：`reader.js` 记录并清理`scrollJumpTimers`；wheel/touchstart/pointerdown真实输入用`takeOverContinuousScroll`取消重试并清保护；deferred `readVisible` 每80ms补报直到保护过期。`side.js`同样记录`jumpTimers`、输入接管并延后观察。
- 验证：修复前 `continuous-probe/run-switch.log` page1/top2037不变；修复后 `run-switch-fixed2.log` 7 PASS（切连续后100ms真实wheel→page2，再滚到下一页）；`run-final.log` 8 PASS（记住连续加载+真实wheel+选字p4→5→6）。`reader-continuous-scroll`3→8；全量240/240 exit0 79.5s；其余架构检查通过（同上）。

## T-20261220-H11 · 思维导图按当前节 + 停用旧浮层生成 + 放大入口 + 审计漏洞修复（待用户验收）

- 状态：**待用户验收**；仅本地提交，未升版/未 push。未调用真实模型、未重启真实 DSH；需重载手测。
- 主修：旧“数学插图”浮层 `#btnMindmap` 不再走旧 `/math-figure/generate`，改成显眼“打开本节导图”并打开新版标签；只有从笔记当前节带 sectionId 时才显示。笔记按钮改“本节思维导图”；sectionId 从 note-reader DOM→BRIDGE_SCRIPT→extension act→addon tab可选字段→URL→service→project 过滤/分节storage/任务键→export，全链贯通。新节默认 Atlas 标题“本节思维导图”、提示词/搜索/删除/导出文案改本节；独立保存 `<code>--<sectionId>/bundle.json`，旧整章API兼容。
- 新页：已生成入口卡不再有易误触重建刷新图标；编辑面板重建前确认；新增可见“放大阅读”新窗口链接；宿主sandbox允许 downloads/popups。
- 漏洞修复：校验错误最多50条；ask纳入总并发上限/dispose abort；插件卸载dispose；导出 emoji 文件名安全截断；pullView single-flight不再误报断线。未修：ask临时面板stale/切tab状态丢失/非Atlas图层按钮无操作及计数/map总数无上限。
- 验证：新增 `mindmap-section`13；`mindmap-service`253含fake LLM分节生成/缓存/prompt隔离/独立storage；全量 **241/241 exit0，78.8s**；client-build16、client.js 3,218,465 B SHA `F7E054F6…5ECE3`、build:host-ui/arch/routes/keys/deps/release guard通过。真实库只读c02 section=s-2.2返回scope section、atlas标题本节、canonical book/code且不写盘。需手测当前节入口/放大/导出/无旧草稿。

## T-20261220-H12 · 撤回误判的按节改造；章总览恢复整章材料，保留直达新画面与安全修复（待用户验收）

- 状态：**待用户验收**；仅本地提交，未发布。H11 的 sectionId/按节材料/分节 storage/本节文案整链已撤回，章 Atlas 重新吃整章 source，每章一份 bundle；删除节专用测试。
- 保留：旧浮层可见按钮“打开本章导图”只打开新版 HTML、不再旧 generate；新版入口卡无易误触重建图标，编辑面板重建需确认；可见“放大阅读”新窗口入口；iframe允许 downloads/popups；ask 并发上限+dispose abort；校验错误≤50；导出文件名码点截断；pullView single-flight；插件卸载 dispose。
- 验证：`math-figure-workbench-client`224含真实 fake DOM `btnMindmap`点击只发 open-mindmap-tab、generate=0；`mindmap-service`247（旧章级API无section）；全量240/240 exit0，79.0s；client.js SHA `0583DE64…0CA9`；需重载手测从笔记/旧浮层都进新标签、章Atlas覆盖整章、放大/导出/不重复旧草稿。

## T-20261220-H13 · 思维导图双阅读样式落地：C 聚焦图谱（默认）/ A 轨道图；浅色暖纸 / 深色午夜，顶栏与分栏统一皮肤（待用户验收）

- 状态：**待用户验收**；本地实现与构建完成，未升版、未 push、未发布。**需重启/重载 DSH 后手测**（当前桌面主进程承载本会话，未安全重启）。
- 内容：`html-studio-client.js` 在真实页面里渲染 C 聚焦（默认）与 A 轨道；顶栏新增“聚焦图谱/轨道图”两选一开关，切换保留选中节点/搜索/图层；设置 → 阅读 → 新增“思维导图样式”，写 `pdfdesk:mindmap-style`，并与顶栏经 `styleAware` provider + `style` / `style-changed` 消息双向同步；浅色用 A 暖纸墨色、深色用 C 午夜配色，明暗继续跟 DSH。
- 样式范围：导图真实顶栏、搜索、图层开关、专注/放大/问AI/编辑/导出、编辑/问答侧栏、图层抽屉、空态均走新 token；宿主 `.md-root:has(.md-addon-stage[data-reading-style])` 覆盖 `--pdf-*`，页签行/分栏条/分栏 tab/分隔线/iframe 背景随两套主题；离开导图恢复宿主原样。
- 数据与边界：不改 `dsh.mindmap/1` doc/bundle；C 适用于任何有 doc 的图；A 的 c17 定稿六线布局只匹配 c17 Atlas（35 节点/6 区），其它章/链图/内图回退现有画布 + 新主题（不崩，但未自动生成 A 排版）。
- 验证：全量 **241/241 test files exit 0**（含新 `mindmap-reading-style`27）；`arch-snapshot`（zh/en=1830, localStorage=54）、`check-routes`、`check-keys`/`check-deps`/`release-guard-test`、`client-build`/`client-modules`、`build:client`/`build:host-ui` 均 exit0；`client.js` 3,224,480 B SHA `28BE9F2B…07CC06`。真实 headless Chrome 集成夹具：C 浅/深各 35 态全部点选、A 浅/深 35 节点/37 路/37 标签、搜索（点/边/图层/分区）、打开空链图并返回、主题消息、样式消息、样式切换保选择均通过；1280/1600/1920 无横溢。详见 `docs/changes/next.md` T-20261220-H13。

## T-20261220-H14 · 章节习题按节星图/单题页适配深色模式（待用户验收）

- 状态：**待用户验收**；仅本地改动，未升版、未 push、未发布。需重启/重载 DSH 后手测（当前桌面主进程承载本会话，未安全重启）。
- 根因与修法：按节星图由 `renderChapterSectionHtml` 交给 `renderExerciseBankHtml` 生成，theme 传入但旧 bank 渲染器未写到 `<html>`；真实 c17 的 `chapter.html` 已带 dark，`sections/section-03.html` 仍是 `<html lang="zh">`。现在 `renderExerciseBankHtml` 接受 theme 并补 `data-theme`；`CHAPTER_BANK_RENDERER_VERSION` 6→7 让缓存自动重建；未传 theme 的 artifact-html 旧路径保持原样。无新 token/路由/schema/依赖。
- 验证：`chapter-exercise-bank` 29 checks、`chapter-exercise-route` 36 checks、`exercise-bank` 59、`artifact-html` 123 全 exit0；全量 **241/241 test files exit 0**；host/routes/index/client syntax、`arch-snapshot`、`check-routes`、`client-build`16、`client-modules`9、`check-keys`/`check-deps`/`release-guard-test` 全 exit0。真实 c17 索引无头 Edge：`exercise-dark/prove-section-theme.mjs` **28/28 PASS**，1280/1600/1920 × 明/暗真实点击进入「习题三」并校验计算色/无横溢，暗色继续进入单题页仍为暗色；6 张主截图 + 1 张单题深色截图在 `.dsh-scratch/exercise-dark/shots/`。详见 `docs/changes/next.md` T-20261220-H14。

## T-20261220-H15 · 章节习题拆解功能对齐：查看过程、重新生成、canonical 写回、离页继续（待用户验收）

- 状态：**待用户验收**；仅本地改动，未升版、未 push、未发布。需重启/重载 DSH 后手测（当前桌面主进程承载本会话，未安全重启）。
- 根因与修法：canonical 按节页 `pageStem:''`，旧脚本只发 link=''；`startScaffoldTask` 拒绝并提示无文件名但页面已进 waiting。现在 scaffold act 对 canonical 带 `section`、对已生成重跑带 `regenerate:true`；`reader.startScaffoldTask` 接受 section 目标并区分重开/重生成；`/pdfdesk/exercise-scaffold-task` 的 canonical start 无需 Markdown，`writeScaffoldTaskResult` 写 canonical `index.scaffolds`（origin canonical）并保留 legacy `.scaffold.json` 写回；`exercise-quiz` 合并 canonical 优先；已有面板新增「重新生成」并保留等待态。
- 版本：`CHAPTER_BANK_RENDERER_VERSION` 7→8，`HTML_RENDERER_VERSION` 26→27。
- 验证：`chapter-exercise-bank`31、`chapter-exercise-route`43、`exercise-bank`59、`exercise-quiz`101、`exercise-scaffold-task`19、`act-bridge`79、`feature-parity-guards`8 全 exit0；无头 Edge 真实沙箱 iframe + 真实鼠标 `exercise-parity/prove-scaffold-ui.mjs` **17/17 PASS**（请求/查看过程/重新生成/切 tab 保持）。全量 **242/242 test files exit 0**（第三次最终重跑；先前两次 note-task 临时 EPERM 单跑通过）；`build:client`/`build:host-ui`/语法/守门全 exit0；client.js SHA-256 `CC54A245…D74D3B741`。
- 风险：未调用真实模型、未重启 DSH 真机点测；Host 任务表仍在内存，重启 DSH 会丢在途任务；同题不同模式并发未强制单飞。详见 `docs/changes/next.md` T-20261220-H15。

## T-20261220-H16 · 思维导图专注/放大阅读生效；非 PDF 舞台隐藏 PDF 右侧工具条（待用户验收）

- 状态：**待用户验收**；仅本地改动，未升版、未 push、未发布，需重启/重载 DSH 后手测。
- 修法：`专注`（`toggleFocus`/`.is-focus`）隐藏 `.mm-topbar` 并显示 `.mm-focus-exit` 浮动退出钮（Esc 可退）；`放大阅读` 点击改为 `preventDefault` + `toggleReadingFullscreen()` → 根元素 `requestFullscreen()`，`fullscreenchange` 同步标签（放大阅读/退出放大）；`AddonTabStage` iframe 加 `allowFullScreen` 与 `allow="… fullscreen *"`；`ReaderView` 写 `data-html-stage`，`theme.js` 对 html/addon/blank 舞台隐藏 `.md-rail-wrap`、`.md-rail-tab`。
- 验证：`mindmap-html`181、`mindmap-reading-style`27、`mindmap-f-actions`60、`workspace-addon-tab`108、`workspace-split`361、`theme-scope`17、`feature-parity-guards`8 全 exit0；真实 Chrome `mindmap-parity/prove-controls.mjs` **17/17 PASS**（focus-dark/rail-light：真实指针专注→顶栏隐藏/stage 增高/退出钮/Esc；放大→真实 Fullscreen 进入/标签翻转/再点退出）；同源 HTTP iframe（与宿主相同 sandbox+allowfullscreen）内嵌全屏实测通过；全量 242/242 exit 0；构建全通过，client.js 3,226,062 B SHA `CC54A245…D74D3B741`。截图 `.dsh-scratch/mindmap-parity/focus-mode-{focus-dark,rail-light}.png` 等。
- 风险：真实 DSH WebView 的 Fullscreen 最终表现与右栏隐藏需用户重载后确认；无 JS 时 `target=_blank` 回退仍在。详见 `docs/changes/next.md` T-20261220-H16。

## T-20261220-H17 · 开发注意手册与功能实现路径手册（并入本轮）

- 状态：**已落盘并已由 H18 重构**。初版在 `docs/` 根目录，H18 已迁到 `docs/dev-manual/`（`common-bugs.md`、`feature-paths.md`、`README.md` + `cases/`9 张 + `features/`5 张 + `workflows/`1 张）；`AGENTS.md` §1 与 `docs/roles/programmer.md` 列为开工先读；新增 `test/feature-parity-guards.test.mjs`（8 checks）、`test/dev-manual.test.mjs`（9 checks）。详见 `docs/changes/next.md` T-20261220-H17/H18。

## T-20261220-H18 · 开发手册树重构为 `docs/dev-manual/`（人读入口 + 超链细读卡，待用户确认）

- 状态：**待用户确认**（文档/测试已落盘并本地提交，未升版、未 push）。需求来自用户 2026-12-20 消息：两份自己可读的手册、超链引用 AI 可读细读说明、全部 md 在一个文件夹、先评估科学性。
- 评估与结构：科学前提是入口短、细节分层、测试与流程兜底；全部 18 个 md 在 `docs/dev-manual/`：`README.md`（目录/评估/维护规则）、`common-bugs.md`44 行（速查）、`feature-paths.md`68 行（功能地图/正确效果/复用路径）、`cases/`9 张事故卡、`features/`5 张功能卡、`workflows/feature-parity-checklist.md`。旧 `docs/COMMON-BUGS.md`、`docs/FEATURE-PATHS.md` 已删；`AGENTS.md`/`programmer.md` 指向新入口。
- 验证：`node test/dev-manual.test.mjs` **9/9 PASS**（链接全可解析且不逃出手册树、9 事故卡/5 功能卡都被入口链接、行数上限、章节结构、AGENTS/role 引用、CB 编号连续）；全量 test **243/243 exit 0**（含新文档守门测试）。
- 详见 `docs/changes/next.md` T-20261220-H18。

## T-20261220-H19 · 思维导图 iframe 全屏权限纠错（待用户重启 DSH 手测）

- 状态：**代码/测试/构建已修，待用户重启 DSH 手测**；本地提交，不升版、不 push。
- 发现：全项目手册复审发现 H16 把 `allowFullScreen`/fullscreen 权限误加到 `ArtifactHtmlStage`（HTML 习题 iframe），真正导图的 `AddonTabStage` 没有；旧 `feature-parity-guards` 只搜整文件、iframe 夹具手写正确属性，假绿。
- 修复：`split.js` 恢复到正确组件；`ArtifactHtmlStage` 只留 focus；`feature-parity-guards` 按组件区域精确断言；`workspace-addon-tab` 108 checks 渲染断言 allowfullscreen。`client.js` 新 SHA `F092AF24296EBA7A81FE1AE7A8B42BE643984E9C15B975A82C3B535A9B0193BE`（3,226,071 B）。
- 验证：feature-parity-guards 8、workspace-addon-tab 108、workspace-split 361、client-build 16、build:client/build:host-ui 全 exit0；全量 243/243 exit0。详见 `docs/changes/next.md` T-20261220-H19。

## T-20261220-H20 · 开发手册扩为整个项目文档（待用户阅读/验收）

- 状态：**已落盘**；全项目 40 个 md 在 `docs/dev-manual/`（2 人读入口 + README + history/evolution + workflows + 20 事故卡 + 15 功能卡），覆盖 v0.14→v2.1.1 与未发布 H 批次；原 `notes-chat.md` 删除、`common-bugs/feature-paths/README` 全量重写。
- 验证：`node test/dev-manual.test.mjs` 9/9 PASS（40 md 相对链接/事故卡与功能卡全部可达/行数上限/章节/编号）；全量 **243/243 exit 0**。详见 `docs/changes/next.md` T-20261220-H20。

## T-20261220-H21 · 思维导图聚焦目录可收起 + 画布滚轮平移/指针锚缩放（待用户重启 DSH 手测）

- 状态：**源码/静态守门/真实 Chrome 夹具已验，待用户重启 DSH 手测**；本地提交、未升版/未 push。
- 修法：studio 接管视图状态（scale/fitMode/scroll，同图重渲染保视角；`fitBoard(true)` 重置）；滚轮上下、Shift 左右、Ctrl/Meta 指针锚局部缩放（0.1–8 clamp，deltaMode 换算）；`+/-/0/F/方向键` 生效；核心 `studioViewOn()` 委派并在 legacy fallback 统一映射。聚焦目录新增真实 toggle 按钮/aria，折叠为 64px 竖条、中央 1968px + 三列重居中并重画边线；明暗 token 适配。
- 验证：`test/mindmap-pan-zoom.test.mjs` 18/18；9 个 mindmap 测试 exit0；全量 **244/244 exit 0**；真实 Chrome `prove-panzoom.mjs` 32/32（真实 mouseWheel+修饰键、键盘、真实按钮、1280/1600/1920×明暗、缩放后点选邻接概念）；legacy rail fallback `prove-panzoom-fallback.mjs` 5/5。详见 `docs/changes/next.md` T-20261220-H21。
- 风险：未重启 DSH 真机手测；折叠状态只在当前页面会话内保留，刷新默认展开；没有新增可见 zoombar。

## T-20261220-H22 · 章节习题加入主栏与分栏 pane 的 `＋` 菜单（待用户重启 DSH 手测）

- 状态：**源码/静态守门/真实 React+Chrome 菜单夹具已验，待用户重启 DSH 手测**；本地提交、未升版/未 push。
- 修法：复用既有 `{kind:'html', name:TEXTBOOK_EXERCISES_TAB}` 保留 tab 与 `chapterOpenActions`。100% 主栏 `TabAddMenu` 新增 `onOpenTextbook`（菜单顺序聊天 → 章节习题 → 白纸），`ReaderView`/`app/panes/reader.js` 接通 `openTextbookFromPlus`（单栏打开）；分栏 `PaneAddMenu` 新增 `onTextbook`/`exerciseActive`（聊天后一行、当前 pane 已是章节习题时隐藏），`SplitWorkspace.openTextbook(index)` 用 `openInPane` 在点开 `＋` 的 pane 打开并保持分栏。无新路由/存储/schema/依赖/locale 键。
- 验证：`test/chapter-exercise-plus.test.mjs` **12/12 PASS**；`client-build`16、`client-modules`9、`panes-render` PASS、`hook-bindings`33、`chapter-exercise-gating`29、`workspace-split`361、`notebook-tab`91、`workspace-layout`120 exit0；全量 **245/245 exit 0**（首跑偶发 note-task EPERM，单跑 382/382 后全量重跑绿）；真实 React+Chrome 夹具 `.dsh-scratch/plus-menu-harness/prove-plus.mjs` **6/6 PASS**。`build:client` 产物 3,227,831 B，SHA-256 `1B8B4E60…8ECAA`；`build:host-ui` exit0。详见 `docs/changes/next.md` T-20261220-H22。
- 风险：未重启 DSH 真机手测；React 夹具不覆盖 DSH 全壳的焦点/弹层定位/真实章节切换。`client.js` 已重建，旧进程必须重载后才加载。

## T-20261220-H23 · 固化“开发与手册矛盾必须先问用户”规则

- 状态：**已落盘**；纯文档/规则 + 单测，不改业务代码，不升版/不 push。
- 内容：`AGENTS.md` §1/§6、`docs/roles/programmer.md`（改动前必须确认/禁止/工作流）、`docs/dev-manual/README.md` 维护硬规则第 5 条（四要素报告模板 + 等用户裁决）、`common-bugs.md`/`feature-paths.md`/`feature-parity-checklist.md` 同步；`test/dev-manual.test.mjs` 新增规则守门。
- 验证：`node test/dev-manual.test.mjs` **10/10 PASS**；全量 **245/245 exit 0**。详见 `docs/changes/next.md` T-20261220-H23。

## T-20261220-H24 · 修复 canonical「章节习题」按节页导出 PDF（待用户重启 DSH 手测）

- 状态：**源码/定向测试/全量/真实 c04 无头 Edge 已验，待用户重启 DSH 手测**；本地提交、未升版/未 push。
- 根因：canonical 章节习题保留 tab 的 `name='__textbook-exercises__'` 被当产物文件名发给 `/pdfdesk/artifact-pdf`，Host `htmlNameOf` 只认 `.md/.markdown/.html` → 400 `bad-name`（按钮显示「导出失败，重试」）；请求里没带 iframe 的 `canonicalSectionId`，Host 也没有 canonical 导出分支。
- 修法：`BANK_SCRIPT.exportPdf` 在 canonical 页把 `canonicalSectionId` 作为可选 `section` 放进导出消息；`ArtifactHtmlStage` 校验后传给 `downloadArtifactPdf`；`api.js` 仅在 section 非空时把它加入请求体；`/pdfdesk/artifact-pdf` 走 canonical 分支 `readChapterQuiz` → `chapterExerciseSectionsOf` 验证节 → `renderChapterSectionHtml(...,{print:'all'})` → 既有 `htmlToPdf`；旧 `.md` 路径/请求不变。`HTML_RENDERER_VERSION` 27→28、`CHAPTER_BANK_RENDERER_VERSION` 8→9；`client.js` 重建，`build:host-ui` 重跑。
- 验证：`artifact-html` **128**、`chapter-exercise-bank` **33**、`exercise-bank` **60**、`workspace-split` **361**、`chrome-autohide` **94**、`client-build` **16**、`client-modules` **9**、`dev-manual` **10** 均 exit0；全量 **245/245 exit 0（80.8s）**；arch-snapshot、check-routes、check-keys、check-deps、全部语法检查 exit0。真实 c04 只读端到端：`/pdfdesk/artifact-pdf {book:'代数学基础',code:'c04',name:'__textbook-exercises__',section:'s-4.1'}` → **200 / 339188 B / 3794 ms**，Edge PDF **10 页 / 1771 字符**有文本层；文件名「代数学基础 第四章 习题一.pdf」。`host-test.mjs` 既有备份 rename EPERM（环境，非本次改动）仍现。详见 `docs/changes/next.md` T-20261220-H24 与 `docs/dev-manual/cases/CB-22-canonical-exercise-export-name.md`。
- 风险：未重启 DSH 真机手测（Host/client 都需重载）；旧 `.md` 导出回归也待手点；`__ungrouped__` 节 id 已放行但无真实样章。

## T-20261220-H25 · 修复分栏 PDF 连续模式页码不更新（待用户重启 DSH 手测）

- 状态：**源码/定向测试/全量/真实分栏无头 Edge 探针已验，待用户重启 DSH 手测**；本地提交、未升版/未 push。
- 根因：分栏 pane 的 `SidePdfView` 连续模式上报 effect 依赖只有 `mode/phase/bookId/code/takeOverSideScroll`；但 `.md-reader-stage` 要等 `doc` + `baseWidth` 才挂载。`phase=ready` 首次 render 时 `baseWidth` 仍 0，effect 拿 `stage.current=null` 退出；之后 stage 挂载但依赖不变，不再订阅，页码永远停在旧值（主阅读器没有这层延迟挂载）。
- 修法：`src/client/features/reader/side.js` 连续上报 effect 依赖补 `doc, baseWidth`（并注释 stage 延迟挂载原因）；`client.js` 重建 3,228,289 B SHA-256 `12B2971C…D5FB93`；`build:host-ui` 通过。
- 验证：新增 `reader-continuous-scroll` 1 条（**9 checks**）；`side-jump`14、`split-shortcuts`22、`split-page-memory`21、`workspace-split`361、`client-build`16、`client-modules`9、`chrome-autohide`94、`dev-manual`10 exit0；全量 **245/245 exit 0（93.9s）**；真实 c04 分栏探针 `.dsh-scratch/side-continuous-probe/probe.mjs`：修前真实滚轮 3 次 scrollTop 858→4158 页码 1/22 不变，修后 1→2→3→4 / 22 且 panePages 收到 2/3/4。详见 `docs/changes/next.md` T-20261220-H25。
- 风险：未重启 DSH 真机手测；探针覆盖分栏连续滚动/页码/回调，不覆盖切回单栏、拖分栏宽度、双 PDF pane、触摸板惯性。

## T-20261220-H26 · 通用会话记忆最后一次停留的界面（待用户重启 DSH 手测）

- 状态：**源码/单测/无头 Edge 卸载重挂夹具已验，待用户重启 DSH 手测**；本地提交、未升版/未 push。
- 根因：`generalNavigation` 只记 list/chat 与 sessionId；通用会话内部所在界面（问题 HTML 文档/题锚点、附件 PDF 页签、附件库面板、已关闭文档页签）是 `GeneralChat` 局部 state。点击原生 DSH 左侧会话时主槽位切到 `conversation`，整棵卸载；回到 PDF 阅读重新挂载，局部 state 归零，被重置回普通聊天页。
- 修法：`general/state.js` 新增 `generalChatViews` Map + `readGeneralChatView`/`rememberGeneralChatView`（六字段归一化、按 sessionId、不落盘）；`GeneralChat` 六个 state 从记忆初始化、任一变化写回、session/reload 重置 effect 也读记忆、不存在的文档 id 自动清回聊天；`openGeneralChat` 无搜索目标恢复记忆，搜索目标（正文/附件/HTML）仍定向覆盖并保留 PDF 页签/已关闭列表；返回列表/关闭不清记忆。
- 验证：`node test/general-chat.test.mjs` **89 checks** exit 0（新增 11 条）；无头 Edge `.dsh-scratch/general-ui/verify.mjs` 新增 `window.__setGeneralMounted` 卸载/重挂：**H26 两条 PASS**（问题 HTML 同一文档页签+同 iframe/标题；切聊天后重挂仍在聊天且文档页签保留）；旧夹具另有 3 条既有失败（旧遥测/旧问题管理 selector，非本次路径）。`client.js` 重建 3,231,656 B SHA-256 `A1E27558…0EFA31`；`build:host-ui` 通过。详见 `docs/changes/next.md` T-20261220-H26 与 `CB-24`。
- 风险：未重启 DSH 真机手测；记忆只在当前页面 renderer 内存，整页刷新/应用重启后不保留；未发送草稿/滚动位置/展开菜单也不在本次范围。

## T-20261220-H27 · OCR 空文本但有可见内容的页纳入缺页复核（待用户重启 DSH 手测）

- 状态：**源码/定向测试/全量/真实 c02 sidecar 审计已验，待用户重启 DSH 手测并点「重新识别这 3 页」**；本地提交、未升版/未 push。
- 根因：c02 的 OCR 对真实有内容的第 2/4/5 页返回 `text:''`+`finish:'stop'`（chars=0），coverage 32/35=91.4% ≥80%、needsReview=[] → 质量门静默通过；source 无 s-2.1 exr，7 组只剩习题二…八，笔记页共用同 source/index 也缺习题一。
- 修法：`tools/pdf_ocr_embed.py ink <pdf> <pages>` 低分辨率页身墨迹阈值（40dpi，暗像素≥1%）；`ocr-vault.js pageInk` → `ocr.js auditOcrEmptyPages` 把 chars=0 且未 flagged 的有墨迹页并入 `quality.needsReview`（不改 coverage/text/cost/schema、不调 OCR API、不改 PDF）；`createOcrService.start` / `loadOcrDurable` / `readOcrCandidate` 直读分支都审；缓存回写 enriched flags；补丁后仍空页纳入 still-incomplete。真实 c02 cache 已从 `[]`→`[2,4,5]`（仍 missing=[]、coverage 0.9142857），源 PDF/文字未改，未付费。
- 验证：`ocr.test.mjs` **72/72**（+8）；ocr-vault 33、ocr-vault-index 11、ocr-route 31、ocr-prefix 38、note-task 382、note-html 125、chapter-source-route 47、ocr-translation-source 13 exit0；全量 **245/245 exit 0（80.5s）**；真 CLI c02 `ink 2,4,5` 三页 ink=true，合成空白页 false/20行文字页 true；真实 `loadOcrDurable` 写回 needsReview [2,4,5] 后 RAW `loadOcr` 也读到。详见 `docs/changes/next.md` T-20261220-H27 与 `CB-25`。未改 client.js。
- 风险/未覆盖：未重启真机点「重新识别这 3 页」；未真实调用付费 OCR；阈值（页身暗像素≥1%）会漏极少量字迹/纯图页或误报含图页；旧 sidecar 仅走 vault/source 的读取才会懒审计，`existingChapterSource` citation 直读不主动量墨迹；习题一文字要用户点击补识别后才重建回来（3 页约 ¥0.0045）。

## T-20261220-H28 · 已有笔记/已有 source 的笔记页也显示 OCR 缺页「重新识别」入口（待用户重启 DSH 手测）

- 状态：**源码/单测/全量已验，待用户重启 DSH 后手测**；本地提交、未升版/未 push。
- 根因：`/note-html` 只在 `unavailable`（投影为空）或 `ocrSource`（prepared.ok 且 chosen.provider ocr）时取 `ocrGateReport`。H27 后 c02 `needsReview=[2,4,5]` → `prepared.code='no-ocr'`、`prepared.ok=false`，但既有 source/notebook 仍投影非空 → `unavailable=false`、`ocrSource=false` → ocr=null、review=[]、pageActions=[] → 无按钮。不是 H27 flags 没生效。
- 修法：`src/host/routes/notes.js` `/note-html` 新增 `ocrBlocked`（prepared.ok!==true && code==='no-ocr'）并纳入 `ocrGateReport` 触发；既有笔记照常渲染，pageAction 追加 re-ocr「重新识别这 3 页」；allow-ocr 仍只在 unavailable 分支。
- 验证：`note-html.test.mjs` **126/126**（新增 1 条：有旧 source 的被阻塞 OCR 笔记页仍渲染 §1.1 集合、含 re-ocr/pages=3、不含 allow）；全量 **245/245 exit 0（109.2s）**；`node --check routes/notes.js` 通过。详见 `docs/changes/next.md` T-20261220-H28 与 CB-25。
- 风险：未重启真机手点；`/note-preview` 不变；已有笔记时不显示 allow-ocr；按钮在阅读壳中的可见度待用户确认。

## T-20261220-H29 · OCR 待复核回退不覆盖已有 OCR source（已恢复 c02 数据，待用户重启加载 H29）

- 状态：**代码/单测/全量/真实数据恢复已验；待用户重启 DSH 加载 H29 手测**，本地提交、未升版/未 push。
- 现场：H27 后用户笔记页样式消失，变成「第 1–12 页 / 第 13–24 页 / 第 25–35 页 / 未归类」，且没看到按钮。实证 source c02 在 14:35:30 被覆盖为 `provider:'text', 3 节/0 theorem, quality chars:0 no-text`；index 变 0 组。
- 根因：c02 needsReview [2,4,5] → `/chapter-source` 回退到 c02 只有占位的 `text.md`，旧逻辑 `writeSource` 把 OCR source 覆盖 → 22 张笔记本卡地址不匹配挤进未归类，cover/section 样式壳消失；`ensureChapterQuizFor` 从退化 source 把 index 重算为 0 组。H28 按钮条件修复有效（单测 126），但截图若来自 H28 前进程仍无按钮。
- 修法：`routes/chapter.js` `/chapter-source` 在 chosen=text、textQuality=low、blocked OCR markdown 存在、previous source 为 current-gen OCR 时不写 fallback（照旧返回 text source + cached:false）；保留 OCR source 快照，gate 仍挡生成。真实修复：用 c02 `ocr.md` 重建 source，并按原哈希回补丢失的 `def-prose-c8b0c3de8d0d` 定义行（9节/124条/54 exr，chars37441 pages35，22/22 张卡地址匹配）；quiz service 重建 canonical index 7组/54题，chapter.ensure 重渲 chapter.html 成功；坏 source 备份在 scratch。
- 验证：chapter-source-route **48/48**（+1）；note-html 126、note-task 382；全量 **245/245 exit 0（104s）**；真实 c02 文件核对通过；未付费重 OCR。
- 风险：未重启真实 DSH 手测；旧 Host 若在重启前再调 `/chapter-source` 可再次覆盖（需重启）；source 回退返回 text 是既有语义；习题一仍须点击补 OCR。

## T-20261220-H30 · 首轮恢复被旧 Host 再覆盖：二次恢复 c02 + 真实路由集成验证

- 状态：**已二次恢复（17:21:50）并做真实数据/真实路由代码集成验证通过；当前 DSH 进程 17:19 启动已加载 H29；待用户刷新已打开的笔记页确认**。
- 实证：17:21 截图时 source mtime=14:59:41 仍是 `provider:'text', 3节/0 theorem`，index 0 组；14:53 首轮恢复在 H29 提交（14:59:15）后 26 秒被尚未重启的旧 Host 再次覆盖。当前进程启动 17:19:46/17:20:01，晚于 H29，故截图是旧覆盖残留。
- 二次恢复：从 c02 ocr.md 重建 source 9节/123条/54 exr → 按原哈希+P0004 回补 `def-prose-c8b0c3de8d0d` → 22/22 张卡匹配、124 theorems → rebuild canonical index 7组/54题 + chapter.html；needsReview 仍 [2,4,5]。
- 真实集成验证：`integration-chapter-route.mjs` 用真实 `createChapterRoutes` 调 `/chapter-source` 两次（默认+refresh=1），返回 text fallback 但 source mtime/sha/updatedAt 完全不变、仍 ocr/9节/124条；`integration-note-html.mjs` 用真实 `createNoteRoutes` 渲染 c02 得到 200/1.32MB，cover/章节标题/定义卡/re-ocr(2,4,5)/「重新识别这 3 页」=true，「未归类」「第1–12页」=false（只背景 chapter.html 预热遇沙箱 EPERM 警告，无影响）。回归 245/245 成立。无付费 OCR。
- 风险：实际窗口需用户手动刷新；未做浏览器端到端；chapter-source 返回 text fallback 是既有语义；习题一仍待点击。

## T-20261220-H31 · 阅读壳里把页面操作放正文前；实机验证旧缓存与恢复后的页面

- 状态：**已修改+测试；H29 数据恢复已在当前窗口实机确认（切「节选」后显示封面 8 小节/23 卡、§2.1 卡片正常）；H31 需重启 DSH 加载 Host 新渲染**；本地提交。
- 实机：当前窗口点章节习题显示 07 GROUPS/54 EXERCISES/习题二…八；切回笔记「全部」仍旧；点「节选」后（另一 note-html 缓存键）显示正常封面和 §2.1。定位：`noteHtmlCache` 是 `book|code|view`，Ctrl+R/F5 未清（我试了）；H30 的“无需重启”不准确，需重启或换未缓存 view。三张截图里看到的旧样貌是旧缓存。
- 按钮位置根因：`renderMarkdownHtml` 原把 pageActionHtml 放 fragment.body 末；note-reader 按 h2 切节 → 落在最后 §2.8 底部、§2.1 顶部看不到。实 HTML 改前 reOcrAt=373235 > firstSectionAt=378843（位于最后 section）。
- 修：`html-render.js` `noteReaderOn` 时把 pageActions 放 `fragment.body` 之前 → 在 `.pdfdesk-reader-preamble`（CSS 只隐藏 h1/toc）里，正文首个 h2 上方；非 reader 页面顺序不变。
- 验证：note-html **127/127**（新增 readerAt < reOcrAt < firstSectionAt）；html-render 568 checks ok；真数据 `/note-html` 集成 `{readerAt:360619,reOcrAt:373235,firstSectionAt:378843,inPreamble:true}`；全量首跑 244/245 仅 note-task EPERM 临时 rename，单跑 note-task **382/382**，全量复跑 **245/245 exit 0（79.3s）**；`node --check` 0。
- 风险：需用户重启（一次）加载 H31；当前客户端缓存的「节选」新页仍旧 Host 渲染（按钮不在 preamble），重启后全刷新；未付费 OCR。

## T-20261220-H32 · OCR 缺页按钮文案说清「为什么、补什么」

- 状态：**代码+测试通过，待重启/重载加载 H31/H32 后手测**；本地提交。
- 用户：只写“重新识别这 3 页”不知道识别什么，应说 OCR 不完整、重新识别未识别的页。
- 修：`routes/notes.js` pageAction label；单页 `OCR 不完整，重新识别未识别的第 3 页`；多页 `OCR 不完整，重新识别未识别的 3 页（第 2、4、5 页）`（>6 页列前6+等）；行为/计费/字段不变。
- 验证：`note-html` 127/127（更新旧标签断言+单页 data-text 文案）；真实 c02 `/note-html` 重渲染 200/1,317,248 长度、新 `reOcrLabel=true`、cover/定义卡等仍过；`node --check routes/notes.js` 0；全量首跑 244/245 仅 note-task 的 Windows 临时文件 rename EPERM 偶发，复跑 **245/245 exit 0（79.6s）**；未改 client。尚未重启后手点。

## T-20261220-H33 · OCR 补页后共享前缀被误判过期（实际 base 仍在）

- 状态：**已修，真实 c02 前缀记录修复并通过 ensureBaseSession 复用验证；待用户重试「生成本节」**；本地提交。
- 用户：补 OCR 后点生成本节 toast need-prefix，问共享前缀是否因此消失。实测 base session `session-6b66148f-709f-4fb0-8f10-0f137dab4b7a` 仍在；sessions.json base/branches/scan/scanText 全在。
- 根因：sessions.pdf={3670733,1797759661224}，实际 PDF={3670733,1797759661356}，mtime 差 132ms；verified anchor bytes=3618464、sha 实测匹配；manifest 已是 append 后 size，旧 stale 只认 exact mtime 或 manifest size===anchor size → 误判 stale → need-prefix。非用户没通读。
- 修：`chapter-sessions.js chapterSessionsStale` 有 verified OCR anchor 时接受 known.size===pdf.size（mtime 漂移）；仍拒绝无锚/坏锚/未增长/size 不符/坏 manifest。数据仅修 c02 sessions.json pdf.mtimeMs=1797759661356，base/branches/scanText 保留；plainStale true→false；ensureBaseSession 真数据 `{created:false, sessionId:6b66…, mapLength:762}`。
- 验证：prefix-append-renewal **27/27**（+2：drift+anchor fresh、无锚 stale）；node --check 0；补 OCR 成功：coverage1/35页/needsReview[]，source 9节/134条/61 exr，index 8组61题（习题一7题回来），成本 cost pages3 ¥0.0045。
- 未做/风险：未点生成（会调模型）；旧 scanText 仍写2/4/5页无文本（旧图），更新要重通读；anchor 后同 size 外改无法识别（既有局限）。

## T-20261220-H34 · 笔记任务工具可见性修复；改清「发现并填充本节卡片」/「补齐漏卡」；撤下整理/重建

- 状态：**已修+测试+重建 client，待重启 DSH 手测新 UI/首轮工具表**；本地提交。
- 现场：17:53–17:58 fill-empty 任务 101 步 / 96 cua_run_code / 5 note_cards_put / 1 approval asked（用户取消），约 799 万 usage；notebook 仍 22 卡（无卡片写入）；定义发现写 source +16 defs（134→150 theorems）；用户批评成本失控/授权/功能语义。
- 根因：chapterCached 负结果 60s；agent/created 先于 pending.put 缓存 null；pending 后 refreshAll 仍 null→pdf_text 第 38 步才出现，首步只有 cua/edit/note_cards/read/write。cua_run_code 由 DSH CUA 子作用域注册，restrict 没滤掉。不是用户操作错。
- 修：page-tool forgetChapter + index sessionServices + note-task pending 后调 forgetChapter 再 toolVisibilityChanged；prompt 禁 cua/终端/文件/联网并缺工具即停；section 按钮改名「发现并填充本节卡片」，fillEmpty 文案「补齐漏卡（全章扫描）」，note-reader 菜单+过程提示同步；撤下 organize/rebuild 的 UI 入口（后端兼容保留）；build client/host-ui。
- 测试：branch-brief 92（新增负缓存清）；note-task 382、note-html 127、note-reader ok、note-cover ok、note-view 111、note-live-tab 137、note-task-client 257、html-render 568、workspace-split ok、routes-notes 152、client-build ok；client.js 3,230,845 B（SHA-256 `859F5D7D…5576727`）；全量 **245/245 exit 0，96.2s**。
- 风险：未重启手点；cua_run_code 仍可能在 tools（需 DSH 侧支持）；整理/重建底层 API 仍在；16 definitions kept; no rerun model.

## T-20261220-H35 · 轨道图对任意章总览自动排版

- 状态：已修（工作区），待重启 DSH 看真实页；用户确认 **A：所有章节统一成卓里奇 c17 那种轨道图**。
- 根因：H13 `railLayoutMatches` 只认 35 节点 c17 定稿；c02 39 节点（6 区）不匹配，高亮「轨道图」却静默回退旧画布。H13 手册写过“其他章回退”的旧限制，经用户裁决改。
- 修：`packages/math-figure/src/mindmap/html-studio-client.js` 增 `railLayoutFor(d)`：非 c17 按 zone 打包最多 6 列、自适应 step/高度/board；同区/跨区通用连线、同列竖线、回退绕行、动态标签；curated c17 走原 RAIL_LAYOUT。修标签分组键（加 row.top，避免跨区叠到第一区）和 `.r.y` 取 top 的坐标错误（4 个同列标签 top 丢失）。`railShellHtml` 的 lane 数文案按实际区数。
- 实测（无头 Edge 1600×1000，真实 bundle）：c02 studio rail active，39 节点 / 41 paths / 41 labels，全部同区标签落区，node×label overlap 0，overflowX false；c17 35/37/37 同前，overlap 0。截图 `.dsh-scratch/h35-rail/c02-rail-1600.png`、`c17-rail-1600.png`。
- 测试：`mindmap-pan-zoom` 20（新增 2），其余 mindmap-* exit 0；全量 **245/245 exit 0，107.1s**。无 client.js 改动。
- 风险：仅 light/1600 新截图；未重启；极密/极长标题只按经验行高（rows*156+30）；c17 标签因修复分组键位置变好（不再全部叠第一区）。

## T-20261220-H36 · 通用会话问题页滚动条安静化

- 状态：已改 Host HTML（改完需重启 DSH 才能看到新页），只动 `src/host/general-document-html.js`。
- 现场：通用会话问题页 20 题，左侧 sticky 目录 100vh+overflow-y auto、右侧 body 根滚动各一根 Windows 原厂粗滚动条（箭头）。
- 修：GENERAL_DOCUMENT_CSS + SCRIPT 加 quiet scrollbar：10px 透明轨/3px padding 后 4px 可见圆角细条；滚动时给 html 加 gd-page-scrolling / toc 加 gd-toc-scrolling，520ms 后撤；toc hover 也显示；根 scrollbar 颜色 --gd-scroll-thumb 明暗取自既有 --bk-line-strong。只挂 `.gd-*` 与 `html:has(body.gd-body)`，不动 BANK_CSS/习题页。
- 实测（无头 Edge 1600×1000，去掉 --hide-scrollbars 的 scratch harness 副本，30 题，展开第 2 题）：idle 无条；滚动时 html/toc 类均出现；scrollbarWidth thin，clientW 1600→1590=10px；scrollH 3522；截图 `.dsh-scratch/h35-rail/general-scrollbar-idle.png` / `-scrolling.png`。light 实测；深色未截图。
- 验证：general-document-html.test 25（+1）、node --check；全量 **245/245 exit 0，107.1s**。
- 风险：:has 需现有 Chromium（DSH 满足）；深色/1280 未截；不改习题共享样式。

## T-20261220-H37 · c06 习题缺失/错号：OCR 缺页门控 + 补识别 + parser v10（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 现场：c06 章节习题只有「习题二」「习题四 *6.3.3」18 题，缺 PDF 第 217 页的「习题6.1」；补 OCR 后还暴露同页页眉把 6.1 并进 6.2、第 2 题吸收 §6.2 正文。
- 根因：OCR 第 4 页为空且已标 needsReview=8 页，但 `/chapter-exercises` 仍回退旧 stored source/index 且无提示；`#### $^{*}$6.3.3` 未剥行内星号 → phantom `s-p36-1` → 习题四；`EXERCISE_ITEM` 不认 `*5.`；同页顶部运行页眉 `§6.2` 先开分节，题号/分节归属错。
- 修法：parser v10（同页重复页眉噪声、行内星号深标题折叠、前导星号小题、`startExerciseBlock(number)` 绑定命名分节、exr 可选 `sectionId`）；`sectionForTheorem` 优先 sectionId；习题页 `no-ocr` 返回缺口页和 `data-cx-reocr`（同主题、补识别/自动刷新）；re-ocr 完成广播已有 `CHAPTER_EXERCISES_CHANGED_EVENT`；renderer 10/29。详见 `docs/changes/next.md` H37 与 `CB-29`。
- 真实数据：用户授权补 8 个 flagged 页，`done 8/8 cny=0.012`，OCR coverage 1 / needsReview []；第 4 页 1593 字。重建 source（parser10）/index = 3 组 21 题（2/11/8，习题三含 *5）/chapter.html；旧产物 2 题答案+2 meta 保留。
- 验证：`chapter-source`160、`note-projection`343、`chapter-exercise-ocr-gate`4、`chapter-exercise-bank`33、`chapter-exercise-route`43、`artifact-html`128、`exercise-quiz`101、`ocr`72、`client-build`16、`arch-snapshot`/`check-routes` 全 0；无头 Edge `.dsh-scratch/c06-exercise-check.mjs` **14/14**；全量首跑 245/246，唯一失败为新增事故卡章节标题格式，已补标题并单跑 `dev-manual` 通过（不重跑全量）。截图 `.dsh-scratch/c06-exercise-shots/`；备份 `.dsh-scratch/c06-reocr-backup-20261220-234448/`。
- 风险：待重启真实 DSH 手测；`exr.sectionId` 为向后兼容可选字段；c06 的 `statement-truncated` 来自非习题例 6.13，未动。

## T-20261220-H38 · 自动收起稳定布局 + 缩放保页 + 习题恢复滚动（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 现场：拖 PDF 滚动条→顶部工具栏反复收展且 PDF 位置改变；放大/缩小→PDF 页码变；切出再回习题→没完全回上次位置；习题视图因自动收起无法下滑、被弹回。
- 根因：自动收起把顶部 chrome `height:0`/去 padding/去 row-gap，PDF/iframe 高度随收展变化，底部 clamp 被误读成上滑；连续缩放预览改 slot 高度让 `reader.page` 被邻页上报污染，scale effect 再滚错页；`restore-scroll` 只一次套用，KaTeX/题目恢复后高度增长不再追目标。
- 修法：collapsed 只视觉隐藏（保留布局盒）；zoom 开始/Fit 捕获视口顶页，开始与提交后 `jumpingUntil` 静默重排，scale effect 滚回 anchor；bridge restoreScroll 立即+rAF+80/240ms 重试并带 generation，用户输入/focus 取消；`HTML_RENDERER_VERSION 30`、`CHAPTER_BANK_RENDERER_VERSION 11`。
- 验证：`chrome-autohide`94、`zoom-gesture`62、`html-render`569、`client-build`16、`node --check client.js` 全 0；`build:client` 3156.8 KB；`build:host-ui` 成功；`.dsh-scratch/h38-interaction-check.mjs` **2/2**（真实 CSS 收展舞台 top/height/scrollTop 不变；真实 bridge 延迟长高后滚到目标 1300）。按用户要求未重跑全量。详见 `docs/changes/next.md` H38 / `CB-30`。
- 风险：自动收起保留顶部占位；缩放只保当前顶页（页内精确 y 回到页顶既有行为）；恢复重试仅 240ms；真实 DSH 重启手测待完成。

## T-20261220-H39 · 补修分栏 SidePdfView 直接缩放保页（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户反馈「没修好」+两张分栏截图：左侧 PDF 37/49 → 31/49，右侧仍是章节总览。定位到分栏 PDF 由 `SidePdfView` 渲染，H38 的 `ReaderView` 手势锚点没覆盖它；它直接改 `renderScale`，页高变了 scrollTop 不变，页码倒退。
- 修法：`side.js` 的 `zoomTo`/`fitToColumn`/`toggleAutoFit`/`toggleFollow` 先 `captureSideZoomAnchor()` 读视口顶边当前页；`renderScale` 变化 effect 在 continuous 时 `scrollToPage(anchor)`；无新契约/缓存版本。
- 验证：`zoom-gesture` 63、`client-build` 16、`node --check side.js`、`build:client` 全 0；未跑全量，未重启真机手测。

## T-20261221-H40 · 恢复顶部折叠动画；逐帧滚动补偿避免 PDF 位移（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：H38 只做透明隐藏留出大块空白带、很难看，并把滚动条观感也带坏。撤销该外观方案，恢复高度 0 的 240ms 折叠和原滚动条；不再靠保留空占位。
- 修法：`theme.js` 恢复原 collapsed 高度/padding/row-gap 折叠规则；`chrome-autohide.js` 在 hidden 切换时逐帧按 stage/iframe rect.top 差值补偿 `scrollTop`/发送 `pdfdesk:inner-scroll-by`，380ms 静默避免回馈；`INNER_SCROLL_SCRIPT` 处理 inner-scroll-by；顶部需 `scrollTop > chrome总高+4` 才允许隐藏，避免 clamp 振荡；`HTML_RENDERER_VERSION 30→31`、`CHAPTER_BANK_RENDERER_VERSION 11→12`。
- 验证：`chrome-autohide`95、`html-render`569、`zoom-gesture`63、`artifact-html`128、`chapter-exercise-bank`33；真实 fixture 无头 Edge 3/3（折叠高度0/顶部无空带、左栏 paper 视口位置误差≤3px、不反弹）。未跑全量。

## T-20261221-H41 · 裸多行 `\begin{cases}` 公式显示修复（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 现场：c05 第五章 习题六第 5 题「含参数方程组的参数导数」的初值问题显示成红色原始 `\begin{cases} \dfrac… \end{cases}`。
- 根因：真实 index/source 的 `thm-exr-5-s5.6.statement` 丢外层 `$$`；`wrapBareMathLines` 只修单行裸公式，没覆盖多行裸环境块。
- 修法：`html-render.js` 索引扫描成对 `\begin{env}…\end{env}` 纯公式块并整块包 `$$`；不碰含 `$`/反引号/CJK/代码栅栏的块；renderer 版本 32/13 让旧缓存失效。
- 验证：`html-render` 570/570（新增多行 cases 测试）；真实 c05 section-06 重建后 `katex-display`/`pdfdesk-math-block` 为真、无 raw `<p>\begin{cases}`；`artifact-html`128、`chapter-exercise-bank`33、`chrome-autohide`95；未跑全量。

## T-20261221-H42 · source store 保留 exr.sectionId（c06 重启后恢复习题一；待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户最新截图：重启后 c06 回到「02 GROUPS 21 EXERCISES」、只有习题二/三；检查磁盘 source parser10 的 21 条 exr 全部缺 `sectionId`，而当前 parser 能产出 21 条 sectionId。
- 根因：`stores/source.js` `sanitizeTheorem` 仅保留固定字段，写入/读取时丢弃可选 `sectionId`；H37 当次内存 index 正确，重启后从落盘 source 重建就并回习题二。
- 修法：`sanitizeTheorem` 保留可选 `sectionId`（trim≤200，缺省不写）；重跑 c06 重建脚本后磁盘 `exr withSection=21`、index `[习题一2,习题二11,习题三8]`、chapter.html 含三个标签。
- 验证：`chapter-source` **161/161**（新增重启往返保持 sectionId 断言）；未跑全量。

## T-20261221-H43 · 滚动条拖拽不触发自动收起（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：拖动滚动条时滑块不跟手、位置乱飘。根因 H40 的逐帧 `scrollTop` 补偿也在滚动条拖动时执行，和浏览器按指针设 scrollTop 相互抵消。
- 修法：`chrome-autohide.js` 只在最近 300ms 有 wheel 时才把直接 stage scroll 当折叠意图；否则只更新 lastTop。`INNER_SCROLL_SCRIPT` 发 `wheel` 标记；`onInnerScroll` 非 wheel 只更新 innerFrames。版本 33/14。
- 验证：`chrome-autohide`95、`html-render`570、`zoom-gesture`63、`client-build`16、`artifact-html`128、`chapter-exercise-bank`33、`chapter-source`161；Edge `.dsh-scratch/h38c-scrollbar-check.mjs` 真拖条 scrollTop 88→262→438→614→788→964 单调跟手且不收起；`h38b` 滚轮折叠 3/3。

## T-20261221-H44 · DSH 原生侧边栏收起/展开时 PDF 适应宽度平滑过渡（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：收起 DSH 原生侧边栏时 PDF 页有「抖动」。
- 根因：阅读区宽度在侧边栏 200ms 动画中逐帧变；`PdfViewer` 等 120ms 后一次 `onRefit` → 旧 raster 尺寸保持不变，结束后一次放大跳变；continuous `props.scale===null` 期间又取 1，重排瞬间会先闪 scale 1。
- 修法：`view.js` 复用 `applyPageZoom` 做逐帧 CSS 预览，静默后 settle+一次 onRefit；新增 `baseWidth` 让 continuous 的 null 待重排 scale 立即用 fitScale。`reader.js` 在 `onFitStart` 抓顶页并 jumpingUntil。无 DOM/按钮/新 token。
- 验证：`zoom-gesture`66、`client-build`16、`node --check client.js/index.js`、`check-keys`/`check-deps`/`release-guard` 全0；`build:client`3,165.6KB、`build:host-ui` 成功；独立 Edge fixture `.dsh-scratch/fit-smooth/verify.mjs [single]` 连续/单页各 PASS（真实 PdfViewer + 真 CSS；704→985px、scale1.17→1.64、9–18 预览帧/7–9 中间宽度、final transform 清空）；6 张 1280/1600/1920 明暗截图。未跑全量。

## T-20261221-H45 · 正式重排离屏完成后整帧替换，消除文字闪白（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：H44 后文字部分还是闪烁。根因是 `paintPageCanvas` 先改可见 canvas width/height 会立即清屏，pdf.js `render.promise` 异步完成前画面空白；连续模式还要排队。
- 修法：`page.js paintPageCanvas` 改离屏 canvas 渲染，完成后同一任务内设置可见 canvas 尺寸+drawImage 替换；返回 `{promise,cancel}` 兼容单页/连续/通用 PDF 查看器/预热缓存；不改 UI 布局/状态/token。`client.js` 3,166.5KB。
- 验证：`paint-buffer`4、`zoom-gesture`66、`client-build`16、`paint-density`10、`general-pdf`11、`node --check client.js`、`build:client`/`build:host-ui` 全0；`.dsh-scratch/fit-smooth` 60ms 异步 fake render，连续/单页均 47 帧 `blankFrames=0`、预览 PASS；6 张夹具截图重拍。未跑全量。

## T-20261221-H46 · 适应宽度动画保持页内精确锚点，重排两段 scale 不回弹（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：边界和文字仍抖动，不够平滑。根因是 H44 只看顶页页码，预览未补偿页内偏移；连续 `reader.scale` 重排经过 null→numeric 两段 effect，第二次清掉锚点并 `scrollToPage` 跳页顶。
- 修法：`view.js` 捕获 `stageRect.top+24` 所在页+页内 fraction，传 `onFitStart({anchor})`；每次 gesture/settle 后按真实 box rect 写 scrollTop 固定该点，cancel/settle 还原；`reader.js` 用 `fitResizeAnchor` 保存 payload，continuous 两段 scale 都恢复精确 fraction、numeric 后清掉，复用 scrollJumpTimers；无页内锚点时不滚回页顶。`client.js` 3,170.4KB。
- 验证：`.dsh-scratch/fit-smooth/verify.mjs`：continuous mid `FIT_SCROLL=1400` anchorDrift **0.57px**（最终 anchorY 24.57）、single mid `FIT_SCROLL=300` **0.47px**（最终 23.6）、top=0 两模式仍 PASS、blankFrames 0；`zoom-gesture` **68/68**、`client-build`16、`node --check client.js`、`build:client`/`build:host-ui` 全0；未跑全量。

## T-20261221-H47 · 习题/普通分支会话首步就授予 PDF 工具（修 5.9M token/53 步的因；待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：两道习题解答用了 53 步、5.9M token（97% cache 命中）且很慢。核查真实会话 `aedbe717…`：首步工具表只有 cua/edit/figure_render/read/write，PDF 工具到 step33/启动后 60.687s 才由 tool-addition 加入；前 32 步 cua 探源码使 context 从 11k 涨到 141k，后 21 步重复读 157k–190k，累计 5,856,957。
- 根因：`chapterCached` 否定缓存 TTL 60s；agent/created 发生在客户端 POST pending 前，缓存 null；`/pdfdesk/pending` 路由只 put，忘了 forgetChapter+refresh（H34 只修了 note-task 自建 pending 路径）。
- 修法：`routes/sessions.js` 在 `/pending` put 成功后和 `/pending/remove` remove 后调用 `refreshChapterTools`：forgetChapter → await toolVisibilityChanged，再响应；无新契约；纯 Host。
- 验证：新增 `session-pending-tools` **5/5**（负缓存→POST pending→put/forget/refresh 顺序→refresh 看到 chapter；remove；无回调仍可）；`branch-brief`92、`tools`16、`arch-snapshot`、`check-routes`、`shelf-tree`68、`node --check sessions.js` 全 0；未跑全量。

## T-20261221-H48 · 补页首锚点空洞 + 清翻页 landing 定时器（上下闪动；待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户：PDF 区还是上下闪动。H46 锚点只在 stageTop+24 落进纸内才建；正常页首该线在页号带（夹具 scrollTop936/pageTop996 → 纸顶视口 y=60）→ anchor null → 预览把页首推 14.43px。另有旧翻页 landing timers 80/240/600/1000ms 没在 fit 预览开始时清除，可能在过渡中把页滚回顶部。
- 修法：`view.js` capture 页上方取下一张页 fraction0，reference=当前纸顶视口 y；页缝下方取上一页 fraction1 reference=纸底 y；payload 带 reference，keepScrollAnchor/ReaderView 恢复改减 reference（不再固定24）。`fitResizePreview` 非空时先清 scrollJumpTimers。`client.js` 3,171.4KB。
- 验证：夹具默认页首 scrollTop936 anchor `{page1,fraction0,reference60}` drift **0**（原14.43），continuous mid 0.57px、single mid0.48px，blankFrames0；`zoom-gesture`68、`client-build`16、`build:client`/`build:host-ui`、`node --check` 通过；未跑全量。

## T-20261221-H49 · fit 预览统一缩放已挂载页+幽灵槽（真实窗口仍上下闪；待重启手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 真实证据：按用户要求连续抓 99 张（`.dsh-scratch/sidebar-live-capture.json`），H48 下帧14@8038 收起页15页首 → 帧15@8841 页15中段 → 帧16@9609 展开页15页首，证明 settle 前后页面整体跳。
- 根因：`applyPageZoom` 跳过 anchorTop 以上页；fit 预览沿用，只缩当前及以下；settle 时第3–13页、幽灵槽1–2页等一次性按新 fit 重排，当前页被推几百px，在 fit useEffect 恢复前已绘制。
- 修法：`page.js applyPageZoom` `allPages:true` 让 fit 预览缩所有已挂载页；`view.js` 同时抓 ghost slot 的 inline minHeight 按 ratio 缩放（cancel 恢复、settle 交给 React）；不传 `allPages` 的普通 zoom 不变。`client.js` 3,172.6KB。
- 验证：`zoom-gesture`69、`client-build`16、build:client/build:host-ui 全0；夹具 top/mid 连续/单页 PASS；真实 H49 需重启确认。

## T-20261221-H50 · 分栏 SidePdfView 接入主栏 fit 预览（用户澄清真正坏的是分栏 PDF）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户澄清：H44–H49 的主栏是好的，问题在另一块（分栏/右侧）PDF 预览；不再继续猜主栏。
- 证据：真实 SidePdfView+c04 PDF，700↔1040px 200ms 过渡；初接后 settle `scrollTop` 937→1869，anchorY -441.94（drift 465.98px），scrollTop setter 证实是 ContinuousView `padTop` effect 在 next commit 加 +932 盖掉锚点恢复；最终加 rAF/收尾重试与 `fitPadAnchor` 后 drift 0.47–0.48px、bad0。
- 修法：`side.js` autoFit 时停止每帧 `setStageWidth`，传 `fitMode/onRefit/onFitStart/fitPadAnchor` 给 `PdfViewer`；settle 后一次提交 `stageWidth`+`sideFitCommit` 并用精确 `{page,fraction,reference}` 锚点（immediate+rAF+80/240/600/1000ms）恢复，取消旧 jumpTimers。`view.js` 可选 `fitPadAnchor`：settle 后把 padTop 变化交给同一锚点而非 raw delta（仅 Side 传，主栏不变）。普通手动 zoom 仍走原 `captureSideZoomAnchor`/`scrollToPage`。
- 验证：`zoom-gesture`72、`client-build`16、client-modules/hook-bindings/workspace-split/side-jump/reader-continuous-scroll 全0；真实 probe 页1与页4、放大与缩小 drift<0.5px、bad0；主栏夹具 top0/mid0.57 回归 PASS；`client.js` 3,176.5KB。未跑全量。

## T-20261221-H51 · 附件作业的 AI 解答启用新版习题星图样式（H44–H50 PDF 记录不删）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 现场：`session-b1aaa31a…`（`[卓里奇数分二 c19] 习题（续 2）`）01:26 用户发「看到附件作业13，解答一下」；模型按旧 `exerciseContract` 写 `习题十三 解答.md` + `article_pdf handout`，生成 `产物/.../习题十三 解答.html`。无 `.addresses.json`、stem 不在 c19 的两个 canonical 组里，`renderArtifactHtml` 落到 `renderMarkdownHtml` 旧 handout（renderer33）；不是 canonical 缓存，也不是 SidePdfView。
- 修法：`routes/artifacts.js` 识别无地址且每节 stmt/prf 完整的作业解答，用局部 `hw-N` 展示锚点仍调用 `renderExerciseBankHtml(... readOnly:true)`，`kind:'bank'`；`exercise-bank.js` 新增 `readOnly` 隐藏所有需真实地址的动作，只留解答 tab/星图/单题/显示解答/打印导出。`HTML_RENDERER_VERSION 33→34`；canonical 默认不变（仍14）。
- 验证：`artifact-html`129（含无地址作业新断言）、`exercise-bank`60、`chapter-exercise-bank`33、`chrome-autohide`95；真实 c19 md 渲染4行星4题0后端动作；无头 Edge 进题展开真实 `prf` 成功。未跑全量、未改 client.js。

## T-20261221-H52 · 无地址 AI 作业补齐三种拆解 +「问 AI 这道题」（题干指纹 + 独立作业 sidecar）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户确认（2026-12-21）：范围 = 三种拆解 +「问 AI 这道题」，不接「在笔记中查看」「生成解答」；选“题干指纹 + 独立作业 sidecar”；交互沿用现有题库；确认是新需求并同步手册。交接新增“少测试 / 不主动调用真实模型 / 不做浏览器矩阵”约束后，取消真实模型验证，未跑全量。
- 修法：新增 `src/host/homework-scaffold.js`（`homeworkAnchorsOf`、`homeworkScaffoldNameOf`、parse/read/merge、`homeworkStepsForStorage`）。本地地址 `hw-<16hex>` 取归一化 `::: stmt` 正文（+ 同文重复序号）的 SHA-256 前 16 位；拆解写 `<stem>.homework.json`（format 1，`items:[{address,mode,steps,updatedAt}]`），不碰 canonical index / `.addresses.json` / `.scaffold.json` / md。`exercise-bank.js` 加细粒度 `capabilities`（默认保持旧 `readOnly` 语义）；`bankScriptFor(true)` 只为作业页派生 `homework:true` act 标记与 `address` 视图恢复，共享 `BANK_SCRIPT` 原样（canonical 版本仍 14）。`routes/artifacts.js` 无地址分支读作业 sidecar、传 `homework:true` + capabilities，`HTML_RENDERER_VERSION 34→35`；`.html.meta.json` 可选 `homework` 身份参与缓存判定。`routes/notes.js` `/exercise-scaffold-task` 新增可选 `homework:true` 目标分支 → 同一任务服务 → `writeHomeworkScaffoldResult`（按地址+mode 合并、进程内串行）；`address-bridge.js` / `reader.js` 传并纳入 `sameTarget`；`exercise-scaffold-task.js` 可选回传 `homework:true`；`client.js` 重建 3,176.8 KB。
- 验证（定向）：`homework-scaffold` 18、`artifact-html` 130、`chapter-exercise-route` 50、`act-bridge` 82、`exercise-scaffold-task` 24、`exercise-bank` 60、`chapter-exercise-bank` 33、`chrome-autohide` 95、`client-build` 16、`node --check`、`build-client`/`build-host-ui` 全 0；真实 homework13 只读纯渲染（`check-real-h52.mjs`，未写真实库）4 题 → 4×同/按/自动、4 个问 AI、12 个请求按钮、0 生成/笔记按钮；另有此前已跑 `workspace-split` 361、`zoom-gesture` 72、`html-view` 14、`client-modules` 9、`arch-snapshot`、`check-routes`、`shelf-tree` 68。**未跑全量、未做无头浏览器点击、未调用真实模型**。
- 风险/未覆盖：需用户重启 DSH 后手测真实作业页（请求→过程窗→完成刷新保留原题原 tab→重启重开仍在）；真实模型是否返回正确的 `hw-…` address 卡尚未真实验证（同一 `scaffoldFromAnswer` + 同一任务服务）；题干改写即新地址，旧 sidecar 条目不自动清理；跨进程并发写未覆盖。H44–H50 PDF 记录与 CB-32 保留未动。

## T-20261221-H53 · 章节习题抬头 OCR 变体（粗体+空格「习 题」与「练习题」读不到）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 原因：`parseLine` 先在原串折叠「习 题」再去装饰，`**习 题**` 匹配不到；概率论第六章用「练习题」抬头，旧规则只认「习题」。
- 修法：先 `stripDecoration` 再规范化并去掉标签尾部 `*`/`_`；习题块入口接受「练习题」；`PARSER_VERSION 10→11`。无 schema/路由/locale/renderer 变更。
- 验证：`chapter-source` **164/164**；`node --check`；真实 c19 OCR：`exr=25`、`习题一:s-1:8 | 习题二:s-2:17`；真实概率论 c06 OCR：`exr=16`、`习题一:s-6.1:6 | 习题二:s-6.2:5 | 习题三:s-6.3:5`。未跑全量。

## T-20261221-H54 · 答疑新增「章节问题概括」回答类型（overview）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户口径（已确认五份样稿）：第一段只复述「这一章大概在讲什么」；第二段另起说整章主要问题；再比较前置知识已走到哪和本章的新问题，最后用本章习题说明作者希望学完能做什么；不写成备考长文。
- 入口：`src/host/intent.js` 加 `overview` 判定；`src/client/features/chat/intent.js` 加 `OVERVIEW_INTENT`/`chatOverviewCue`；`src/client/features/chat/pane.js` 加 `CHAPTER_OVERVIEW_HINT` 与 `promptWithFenceReminder` 的 overview 分支，`sendDraft` 先分类后组 prompt；`client.js` 重建 3,180.0 KB。
- 验证：`intent` 64/64、`chat-guard` 63、`chat-pane` 432、`client-build` 16、`arch-snapshot` ok、`node --check`、build-client/build-host-ui 成功。未跑全量、未调真实模型。

## T-20261221-H55 · 答疑长答气泡内加段间细灰线

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`src/client/features/chat/flux-style.js` 的 `.md-flux-msg.is-assistant .md-flux-copy > p + p` 用既有 `--flux-msg-rule` 加 1px 上边线和 12px 上内边距；同一个气泡内分段，首段「你问的是」仍独立气泡；无 DOM/状态/接口变化；`client.js` 重建 3,180.2 KB。
- 验证：`flux-chat` 26、`client-build` 16、`node --check client.js` exit0；未重启 DSH、未做浏览器截图。旧消息重载后自动套用。

## T-20261221-H56 · 分栏顶端召回/滚轮边界 + 笔记裸 LaTeX 与裸数学统一修复（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户确认：2026-12-21 用户报告分栏 PDF 下滑工具栏反复收展（右笔记栏轻微滚动可稳定复现）、分栏上滑应到顶才展开、连续分栏滚轮不能进预留空白（只能手形拖动）、笔记公式裸排版/阶乘/变量不显示为 LaTeX；并在提出旧手册“向上滚即召回”冲突后回复“继续吧”，确认按新规则同步实现、手册与 README（单栏即时召回保留，分栏到顶才召回）。
- 入口/修法：`src/client/app/chrome-autohide.js` 加 `splitHold`/`isSplitView`/`stageTopInset`/`stagesAwayNow`，分栏收起后不被补偿 clamp 误展开，只有真实上滑到逻辑顶才清 latch；`src/client/app/theme.js` 给标签行 `overflow-y:hidden`；`src/host/html-render.js` 的 `INNER_SCROLL_SCRIPT` 上报 iframe 已顶的向上滚轮意图；`src/client/features/reader/view.js` 连续模式 stage `wheel` 以 `topPad` 与 `scrollHeight-bottomPad-clientHeight` 夹边界（手形 `scrollDrag` 直接写不改），导出纯函数 `clampContinuousWheelScroll`；`html-render.js::wrapBareMathLines` 去引用前缀识别整块裸环境；`note-projection.js::wrapBareQaMath` 扩展为受保护扫描并覆盖 guide-card 原文/字段/例子/结论，`plainMathToTex` 修 `\ln`、`^()`/`_()` 分组、阶乘/全角感叹号、顶层逗号列表；`HTML_RENDERER_VERSION 35→36`、`CHAPTER_BANK_RENDERER_VERSION 14→15`，`client.js` 重建 3,185.4 KB，`build-host-ui` 重建。
- 验证：`chrome-autohide`97、`continuous-wheel-bounds`7、`qa-card-math`36、`html-render`571、`note-projection`343、`definition-guide-completeness`18、`note-html`127、`note-reader`65、`artifact-html`130、`chapter-exercise-bank`33、`chapter-exercise-route`50、`client-build`16、`client-modules`9、`zoom-gesture`72、`side-jump`14、`reader-continuous-scroll`9、`workspace-split`361、`hook-bindings`33、`arch-snapshot` ok、`check-routes` ok、`node --check` client/index/host 全 0。真实无头 Edge：`probe-split-note-recall` 3/3、`probe-split-recall` 6/6、`probe-wheel-bounds` 6/6、既有 `h38b`3/3、`h38c` PASS；真实 c19 只读投影+HTML 渲染 607 KaTeX、47 display、0 error，实拍 `h56-note-qa.png`/`h56-note-aligned.png`；未跑全量、未调用真实模型/OCR、未重启真机 DSH。
- 风险/未覆盖：真实桌面窗口需重启加载新 Host/client 后手测；滚轮边界只夹纵向滚轮，滚动条拖拽/键盘/程序滚动仍可到 pad（H43 拖条跟手保留）；分栏召回限 wheel/touch 现有语义，iframe 顶部向上滚轮由消息桥上报；旧 c17/c18 还有既有行内 `\tag` 错误未扩范围。

## T-20261221-H57 · 损坏原生文字层提示 + 章节习题空态窄屏重叠（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 用户报告：截图《概率论习题集》c07 原生文字层读成乱码但未提示，章节习题只显示「本章暂无习题」且分栏空态卡文字重叠。
- 修法：`chapter-text.js` 新增控制符/U+FFFD/PUA >0.5% 的 `textLayerDamagedOf` 供 `textQualityOf` 与 `chooseNoteText` 拒绝原生损坏层；`/chapter-exercises` 对任意 `prepared.code==='no-ocr'` 必出缺口页（无 OCR report 也拦，区分原生损坏与空白扫描）；`chapter-exercise-home.js` 原生损坏说明与既有准备按钮、真实页脚；`chapter-exercise-home-assets.js` ≤860px 空态卡入流；`CHAPTER_BANK_RENDERER_VERSION 15→16`，README/手册卡同步。无新路由/事件/schema/OCR 调用。
- 验证：`native-text-quality-gate` 7/7、`branch-brief` 94、`chapter-exercise-ocr-gate` 4/4、`chapter-exercise-bank` 35、`chapter-exercise-route` 50、`note-html` 127/127，修改源 `node --check`、`build-host-ui`、README lint 全 exit 0；真实 c07 只读判定 `low/damaged`，预览返回 `no-ocr` 并说明原生层损坏；无头 Edge 604×680 旧 CSS 复现重叠，新两页各 12 项几何检查 PASS。未跑全量、未调用真实模型/OCR、未重启真实 DSH。
- 风险/未覆盖：需重启 DSH 后手测 c07 笔记/章节习题提示与分栏布局；真实损坏缓存未手删/未改写，由门控与版本失效；检测为保守启发式，无明显控制符的纯拉丁乱码可能漏检。

## T-20261221-H58 · 多题组求解独立习题会话 + 分支首问绑定 + 离屏回写（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 现场：真实 exercise 会话 `session-89ba4e18-2117-44ca-8f5a-115fc8e2ec3a` c07 习题二 2、3 题首问 16:00:26 即发，step1 只有通用工具，step9（+65s）才获 PDF 工具，24 次调用全是 cua 翻旧源码；第二问 16:00:49 只是 `next-turn` 插队，全程仅 1 次 turn/start，16:03:16 用户中止，无解答。
- 修法：`ensureBranchSession` 在两种新分支 `agents.create` 前绑定 pending（失败清理），路由传 pending/临时标题；`pane.js` 每次求解经 `exerciseActNeedsFreshSession` 判新开并用 `{fresh:true,wait:true}`，`createCreateQueue` 串行创建；`createChatSession` fresh 至少续2；离屏 `awaySolutionWrites` retain 隐藏求解会话，收 durable fence 后共用 `postExerciseSolutions` 双写并广播；无新路由/事件/schema/模型调用。
- 验证：新增 `branch-pending-binding` **6/6**、`exercise-parallel-sessions` **18/18**；`chat-pane`432、`chat-act-queue`63、`chat-prefix`56、`branch-brief`94、`fork-parent-source`7、`session-pending-tools`5、`workspace-split`361、`chat-chapter`86、`note-preparation`12、`client-build`16、`client-modules`9、`hook-bindings`33、`arch-snapshot`/`check-routes`、README lint、dev-manual 10/10、`build-client` 3,193.2 KB、`build-host-ui` 全 exit0。未重启 DSH/未重跑真实模型。
- 风险/未覆盖：并行会话同时消耗模型额度；真实桌面手测两个题组各自生成及后台写回。离屏写回只扩 `exercise-solution`，缺围栏保留返回后手动收入；无新回答的异常中止 watcher 可能保留 retain 到返回。旧日志/旧会话不改写。

## T-20261221-H59 · 书页定位上次阅读章节（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：Host `stores/state.js`/`stores/registry.js`/`book-ids.js` 增可选 `lastReadByBook` 并支持书 id 修复；Client `use-workbench.js` 从真实 reader 打开记录、三条持久化路径发送、局部 commit 保留；`artifacts/panel.js` 还原，`env/diagnostics.js` BookSheet/ChapterRow 自动与按钮定位，`theme.js` 同主题 token 的 32px 发丝框 SVG 按钮/行高亮，`locale.js` 中英 3 键，重建 `client.js` 3,199.7 KB / host-ui；无新路由/事件/localStorage 键，`state.json` version 4 兼容，arch 快照有意更新 locale 键。
- 验证：新增 `book-last-read` 23/23、`stores`139、`chapter-exercise-gating`29、`breadcrumb-persist`18、`theme-scope`17、`book-rename`33、`client-build`16、`client-modules`9、arch-snapshot/check-routes/语法全 0；无头 Edge 真实组件夹具 13/13，覆盖明暗、自动/手动点击、60 行窗外目标、原展开保持、无记录/失效禁用、不打开不展开，截图仓库外 `.dsh-scratch/book-locate/`。未跑全量、未调真实模型/OCR、未重启真实 DSH。
- 风险/未覆盖：需重启 DSH 后手测；旧版本未存 per-book last-read，不能从 activeChapter/expandedByBook 伪造，更新后打开一次章 PDF 才建立记录；离开阅读器留在原书页不自动再定位（可点按钮）；按书 id 记忆，外部改名走既有书 id 修复（map key 已覆盖）。

## T-20261221-H60 · 重复/带名习题抬头与「复习题」节解析修复（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`src/host/chapter-source.js` 新增 `compactExerciseLabel`/`isExerciseBlockHeading`/`isExerciseSectionTitle`/`sameNumberedSectionHeading`，调整 `isHeaderCandidate`、`buildLines`、`startSection`、`parseLine`；`PARSER_VERSION 11→12`。无新路由/事件/schema/locale/客户端逻辑，旧 source/index 下次读取自动重建，不写真实库。
- 验证：新增 c07 同形重复/复习题节、10 种带名抬头、页眉溢出归属、测试卷/习题课反向保护后 `chapter-source` **171/171**；`chapter-source-route`48、`chapter-exercise-route`50、`chapter-exercise-bank`35、`chapter-exercise-gating`29、`note-task`382、`note-html`127、arch/check-routes/build 全 0；37 份缓存 OCR 旧/新内存对照仅 5 份《概率论》章节改善：c07 4组19→6组38（习题四7.4六题、习题六7.6十三题），c05 5→21（5/5/6/5），c01 19→25，c02 同21/ c03同18纠正错归节；真实 c07 内存生成 canonical 总览/按节 HTML 并用无头 Edge 核对 6组38题、s7.4六题/s7.6十三题。未跑全量、未调真实模型/OCR、未重启真实 DSH。
- 风险/未覆盖：重启后旧 source/index 自动按 parser12 重建，需手测 c07 及《概率论》c01/c02/c03/c05；本轮不动真实 `.pdfdesk` 缓存。带名词表限中文教材常见形式；独立「测试题/单元测试题」卷/大纲合集（c90）与「习题课」不自动抽题；英文 Exercises 节及无同页真实标题可消歧的无编号溢出抬头不在范围。

## T-20261221-H61 · 拆书预检改用持久工具包，工作区只授权当前书库（待用户重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`src/host/toolkit.js` 新增 `TOOLKIT_WRAPPERS` 每次安装按用户生成 `py.cmd`/`node.cmd`（持久工具包优先）；`tools/book_intake.py::doctor` 只探当前库 `分片/整本/缓存`，不把只读 `书库` 当写点，路径与 `linked/via/error` 分字段；`tools/split-role.md` 收紧范围，README/功能卡/CB-41 同步。仓库与真实书库工具同步；未发布。
- 本机配置：`~\.dsh\storages\workspace.json` 以备份+原子写仅新增 `D:\各种课本\大学数学电子课本\拆分后常用课本`（当前库 `分片` 真实目标），父目录未登记；该条需重启 DSH 载入。真实 doctor exit0：PyMuPDF1.24.14、pypdf7.2.0、Pillow10.4.0、只写分片/整本/缓存全 OK。未启动拆分。
- 验证：新增 `split-toolkit` **10/10**，`split-role` **9/9**、`arch-snapshot`/`check-routes`/JS及Python语法全 0；真实 doctor 复跑 exit0；未跑全量、未重启 DSH、未用 computer use（用户禁用）、未在受限拆书会话复测。
- 风险/未覆盖：旧 DSH 进程内存工作区列表不含窄授权，必须重启；其他用户需升级到 H61 并新开拆书会话生成 wrapper；没装阅读工具包时 PyMuPDF 仍真 MISS，属正常环境要求。`书库` 只读来源仍可供工具查找对应整本；取消的是写要求和父目录授权。

## T-20261221-H62 · 撤销“为拆书新建工作区”的错误方案；修复 whole_candidates 重名覆盖（已由 H63 接管写入权限）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`tools/book_intake.py` 第二份 `whole_candidates(library)` 改名 `pending_whole_books`，更新 `batch_report()` 与 `--pending`；doctor 尾句去掉“新建工作区”。`tools/split-role.md` 明确额外工作区/额外可写根不能扩大已有会话，只报告物理目录越界；README/功能卡/CB-41 加 H62 更正，新增 CB-42。
- 证据：18:40 拆书会话已加载额外 workspace 仍 `write 分片` MISS（PyMuPDF OK），证明新工作区无用；DSH `workspace-write` 只覆盖当前会话 root+temp，Windows 下 `additionalWritableRoots` 不授予子进程。`workspace.json` 中额外条目已移除，备份 `workspace.json.bak-1797850131596-remove-extra-workspace`；当前进程需重启才更新 UI 内存列表。
- 验证：真实 `--plan --json` before books0/failed2 → after books2/failed0；单本 `--json` 不再 TypeError；`split-toolkit` **13/13**（新增 AST 重名、plan、单本回归）、`split-role` **9/9**、`arch-snapshot`/`check-routes`/`dev-manual`/README lint/语法全 0。真实受限 doctor 现有 PyMuPDF OK 但 `write 分片` 仍 MISS。
- 下一步/风险：要把实际书籍目录放回书库自己的工作区（推荐，需移动 46 目录/615 PDF 并确认引用），或由用户明确把拆书会话切完全权限；不要新建工作区或手改 ACL。长期可选 Host 侧受控拆书工具，单独立项。

## T-20261221-H63 · 拆书 book_intake 调用改走 Host 侧 `pdfdesk_split`（待用户重启手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`src/host/split-tool.js`（新）提供 `pdfdesk_split`：仅拆书会话（复用 `createSplitRoleSection`），按 session cwd 解析当前登记书库，自动 `--library`；仅允许当前库根/分片真实目标内路径，拒绝 `--library` 和库外 `--map/--whole`/positional/未知 flag；Host 进程执行 `book_intake.py`，15min 超时，返回 exitCode/stdout/stderr/truncated。`src/host/tools.js` 与 `index.js` 注册该工具（冻结工具列表新增一项）；`src/client/shared/locale.js` zh/en `splitPrompt` 值与 `tools/split-role.md` 改用工具并重建 `client.js`。
- 验证：`split-tool` **13/13**（路径/参数/权限/保留 exit2/真实 runner）、`tools` **16**、`split-toolkit` 13、`split-role` 9、`client-build` 16、`arch-snapshot`/`check-routes`/语法全 0。真实 Host 工具对当前书库只读跑 doctor exit0、plan books2/failed0、writeProblems=[]。未跑全量、未调用模型/OCR、未拆章。
- 风险/未覆盖：需重启 DSH 并新开拆书会话；`appliesToSplit` 在首条用户消息后刷新，工具是否在首轮模型工具表出现待真机手测；Host 工具是正常用户权限而非沙箱，防止越权依赖会话判定和参数白名单；15min 超时。

## T-20261221-H64 · 审核 `pdfdesk_split` 串库风险并加固路径/cwd/登记库匹配（待用户验收）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 发现/修复：① 相对 positional/`--map`/`--whole` 之前按会话 cwd 校验后却把原相对串交给 Python；Host 子进程 cwd 不是会话 cwd，可能解析到别处。现在传给 Python 的一律是 realpath 后的绝对路径，并固定 child cwd=当前书库真实路径。② 书库归属改为 canonical realpath exact match；同一 cwd 匹配多个登记库拒绝；在当前库与其他全部登记库的 root/`fragmentDir` 真目标中取最长归属，嵌套/共享/重复登记 fail closed；不取全局 `libraries.active()`。③ 两个并发拆书会话测试各自只拿自己的 `--library`；其他已登记库、嵌套库、共享路径、多登记、非拆书会话均拒绝。`validateSplitArgs` 和 `runBookIntake` 签名新增可选第4参数/cwd（向后兼容）。
- 验证：`test/split-tool.test.mjs` **19/19**；真实两库 `libraries.json` 下用新工具只读 `--plan --json` exit0/failed0/writeProblems0、`--doctor --json` exit0/ok true；`node --check src/host/split-tool.js` 0；相关测试与文档守门待最终复跑。未改动旧章节工具的全局 active library 依赖（独立遗留风险，需另开执行单元）。
- 风险/未覆盖：工具只保证物理路径属于当前会话登记的库，不保证语义上“选对书”；同库内仍靠 role/用户确认。Host 进程权限非 OS 沙箱，逻辑隔离依赖严格白名单。需重启 DSH + 新拆书会话手测。

## T-20261221-H65 · 扫描书 map/章表/文件名丢失原书“第X章”（已完成，待用户验收）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`tools/split-role.md` map 示例/硬规则保留原书章号；`tools/book_intake.py::chapter_label` 允许 `第X章_` 幂等分隔，`--map` 读取时统一做 `chapter_label(row["label"])`；`tools/README.md` 同步。`pdfdesk_split` 无需改接口。
- 数据：只读对照 `缓存\_heads\*-01/02.png` 确认原书 c01–c07 写有“第X章”；修正 `缓存\_heads\概率论习题集-map.json`、`马克思主义基本原理【数字版】-map.json`（备份 `.bak-1797852666315` / `.bak-1797852666319`），重新 apply/rename 后两本书章表与 18 个分片 PDF 名包含 `第一章_`…`第七章_`；c00/c99/c08 保持原样。官方重命名记录保留。
- 验证：`split-toolkit.test.mjs` **14/14**（新增真实 map fixture：保留中文章号、`第X章_` 幂等、后记原样）；`py_compile` 0；两本书真实 apply/rename exit0/ok true，文件名与章表复核一致。其余相关守门待最终复跑。
- 风险：工具不凭 code 猜章号；纯扫描书仍依赖模型读图按角色卡填写。历史其它书需逐本核对，不自动批量补。

## T-20261221-H66 · 扫描章建前缀报“基础会话没有读取章节文件”（已修，待重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`base-session.js::ensureBaseSession` 新增 `forgetChapter`/`toolVisibilityChanged` 两个可选回调；扫描回退在 `pending.put` 后、`followup` 前依次清负缓存并等待工具可见性刷新；`routes/chapter.js` 从既有 services 传入。`test/ocr-prefix.test.mjs` fixture 记录生命周期。
- 证据：c06 OCR `coverage=0.75, needsReview=[2]` 不满足 `ocrQualityUsable`，应走 `baseScanPrompt` + `pdf_page`；两个隐藏 base 日志无真实 tool call 且无 `tool/result`，模型把工具调用输出成文本，导致 `!opened`。`ensureBaseSession` 在 agents.create 后才 pending.put，`agent/created` 时 `chapterCached` 把“无章节”负结果缓存 60s；以后没有 forget/refresh。restrictBaseTools 白名单不等于授予 scoped tool。
- 验证：`ocr-prefix.test.mjs` **39/39**（新增 put→forget→refresh→followup 的顺序与 id 断言）；待跑 `chapter-prefix` 等相关测试。未调用真实模型/OCR；未真机重试。
- 风险：需重启 DSH 加载 Host 修改，在 c06 点重试；若仍无 pdf_page 则继续查 scoped registry/preset。c06 的 OCR 仍低于质量门，本次修复后走页图回退是预期，不是重复 OCR。

## T-20261221-H67 · 章首练习题被并入 6.1，章节习题少一组（已修，待重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 入口：`chapter-source.js` parser 12→13；`OPENING_EXERCISE_SECTION_ID='s-opening-exercises'`。`startExerciseBlock` 在“尚无任何 section 且习题抬头不带节号”时先建无编号合成节（标题保留印刷抬头），将该组习题 `exerciseSection` 绑定它；`startSection` 接受可选 idHint，普通无编号节仍 s-pN-n。`note-projection.js::skeletonExerciseLabelOf` 对该合成节命名「章首练习」，不重排 6.1→习题一、6.2→习题二、6.3→习题三；`exercise-page.js::exerciseLabelFromStem` 支持章首练习 stem。无 schema/路由/存储键/客户端改动。
- 证据：真实 c06 OCR 正常，原 index 3 组37题、s-6.1 有11题；OCR 4段两组共6+5+6+20。真实只读重解析官方 buildChapterQuizIndex 得 4组37题：章首练习6 /习题一5 /习题二6 /习题三20；前6题 sectionId=s-opening-exercises，后5题 s-6.1。
- 验证：chapter-source 174/174、exercise-page 125、exercise-quiz 101、note-projection 343/343、chapter-exercise-bank 35、chapter-exercise-route 50、chapter-source-route 48/48；node --check 0；提交前补跑路由/架构/文档守门。未全量、未真机、未重 OCR。
- 风险：重启后 c06 应显示 04 GROUPS / 37 EXERCISES，首组「章首练习」；需顺带看笔记页/按节页对合成节显示是否正常。带节号但尚无节的 `习题 6.1` 不走此规则，避免误挂。

## T-20261221-H68 · 只选第 5 题却生成“章首练习的 5 题”（已修，待重启 DSH 手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 根因：`exerciseSolveAskLine` 的 `<组名>的 <题号> 题` 对「章首练习的 5 题」产生“五道题”歧义；真实会话 reasoning 确认模型解了 1–5，而地址行只有 `thm-exr-5`。`pdfdesk-exercise-meta` 的“覆盖整组全部地址”未说明不是解题范围。
- 修复：`src/client/features/chat/pane.js` 有 scope 统一写 `<组名>的第 <题号列表> 题`，单题「章首练习的第 5 题」；done 同源。元数据行增加“这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题”。元数据仍覆盖整组。注释同步。重建 `client.js`（3199.7 KB）。
- 验证：`chat-action` **73**（新增单题 thm-exr-5 + group 1..6 夹具，检查首句/地址/done/无歧义/元数据范围）；`chat-act-queue` **63**；`exercise-bank` **60**；`client-build` **16**；build exit0。`npm run build:client` 被本机 PowerShell 执行策略拒绝，改用 `node scripts/build-client.mjs --out client.js`。未真实模型/真机。
- 风险：需重启 DSH 重新选第5题；旧请求不重写。该项不解决“聊天自由请求创建独立 HTML 而非写回章节习题”，另案。

## T-20261222-H69 · 自由聊天解书本题另起独立 HTML、未写回章节习题（已修，c05 已补，待重启手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 证据：c05 canonical 修复前 5 组/35 题/answers=0/meta=0；12 道题地址本来就在。自由聊天没有 picker 的 `exercises/group`，旧合同默认 HTML；习题分支 23:30 早于习题页 23:33，缺地址索引；一次 12 题跨 4 组。
- 代码：
  - `locale.js` zh/en `exerciseContract` 新增优先分流（书内已有题用 `pdfdesk-solutions`，地址从索引逐字复制，不写 HTML；元数据不迫使多解题；优先于默认 HTML 输出；明确要 HTML/【来自笔记 · 习题】例外）。
  - `base-session.js`：地址索引头同时指向 canonical 解答与明确 HTML；`exerciseAddressIndex` 用 `exerciseGroupsOf` 插入 `【题组】label · 节号标题` 组标题，逐题行格式不变。
  - `routes/chapter.js`：抽出 `currentChapterSource(library,match,pdfPath,force)`，`/chapter-source` 与 exercise 分支共用；分支在 source 缺失/parser 过期时从准备文本/OCR 建 canonical source 后注入地址索引，stored 当前 source 复用。
  - `client/features/chat/solutions.js`：`solutionsAddressesOf` + `canonicalSolutionTargets`；`pane.js`：`postCanonicalSolutionsForAnswer` 按 canonical 索引顺序跨组 POST `/chapter-exercises/answers`，组件 effect 自动处理无 picker 目标的新回答；`handledSolutionAnswers` 用 session|message 去重，重开旧会话不重放。
  - `README.md` 更新习题会话默认行为；`features/exercises.md`、`common-bugs.md`、CB-47 同步。
- 当前 c05 数据：官方 `writeChapterQuiz` 写入 12 answers + 12 meta，题号严格映射（5.1.1–5.5.1）；分组合计 习题一 2/5、习题二 0/5、习题三 4/6、习题四 5/5、习题五 1/14；重建复跑保留。备份 `E:\插件开发\.dsh-scratch\h69-c05-index-before-1797868738666.json`。独立 HTML 保留。
- 验证：seed-exercise-addresses 23；chapter-source-route 48；chapter-source 174；chat-card 340；chat-act-queue 66；article-exercise-default 57；note-task 382；prefix-append-renewal 27；ocr-prefix 39；branch-brief 94；client-build 16；build-client exit0（3207.5 KB）；node --check 关键文件 0。真实 c05 index/rebuilt/只读 render 验证；未真机。
- 风险：旧 c05 chat 有旧合同/无地址索引，需「另起」；跨组写回依赖模型新回答带围栏及地址；章节索引 OCR 门控失败则只 warn；极长索引 cap 未改。

## T-20261222-H70 · 习题地址索引截断，c04 后半章被判“未见于索引”（已修，待重启/新会话手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 证据：c04 source/index 有 57 题、6 组，4.6 复习题 1–33 与六个点名地址都在；旧 `exerciseAddressIndex` 输出 4152 字，只列 39 条明细（到 4.6 第 15 题）+6 个题组标题，尾部错误说“上面只列 45 题、其余题没有地址”。该次 canonical answers=17（含 6 题，更新时间 2026-12-21T16:13:10–11Z）；6 个地址是模型最终按规律补出，不能依赖。
- 修复：`base-session.js::exerciseAddressIndex` 保留 200 条/4000 字题面明细预算，但截断后按组追加 `【仅地址补全】` 的“题号=地址”补全；抬头说明以补全区为准，补全区声明这些题都在书里、不得说未见于索引；尾句计数只算明细行，地址完整。纯 Host 改动，无 schema/路由/客户端/渲染器版本变化。
- 验证：真实 c04 重跑输出 4550 字、57 个地址全在（六个点名地址全中）；`seed-exercise-addresses` **27**、`chapter-source-route` 48/48、`prefix-append-renewal` 27/27、`note-task` 382/382、`node --check` exit0。未调用模型/OCR、未真机。
- 风险：旧 c04 chat 系统段仍是截断文本，需「另起」；补全区无独立总量上限（极端长章会增加上下文）；c04 17 个答案已在索引中，本次无需重做。既有日志门禁、canonical 答案保护不变。

## T-20261222-H71 · 自由聊天解题后没有星级和题目信息（已修，c04 已补 17 题，待重启手测）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 证据：c04 修复前 `answers=17 / meta=0`；会话最终 assistant 消息含 `pdfdesk-solutions`、无 `pdfdesk-exercise-meta`。H69 的 free-chat 合同写“如要附”，picker 才强制元数据。`exercise-bank.js` 无元数据时显示“暂无星级/题目信息待生成”。
- 用户裁定：以后 free-chat 仍只覆盖本次实际解答的地址（不复用整组）；当前只补 c04 本次已解 17 题，未解 40 题保持待生成。
- 修复：`locale.js` 中/英 `exerciseContract` 改为自由聊天必出 `pdfdesk-exercise-meta`，每个已解地址一项（shortTitle≤20、stars 1–5、tags 1–3 且单个≤12、不写摘要）；picker 的“这次元数据要覆盖整组的全部地址”清单仍优先。`chat-card` 342 新增两条断言。重建 client.js 3208.7 KB 与 host-ui。c04 用官方 `writeChapterQuiz` 补 17 条，备份 `E:\插件开发\.dsh-scratch\h71-c04-index-before-1797870871204.json`，现 answers=17/meta=17，17/17 已解都有 shortTitle/stars/tags/summary；未解 40 题无 meta。
- 验证：`chat-card` 342、`chat-pane` 432、`article-exercise-default` 57、`client-build` 16、`node --check`、build-client/build-host-ui 0；真实 c04 s-4.2 只读 render 能读到补入短标题/摘要。未真机。
- 风险：旧 c04 chat 的 system prompt 仍是“如要附”，继续旧 chat 解新题可能仍缺元数据，需另起/新开；若模型仍漏，客户端不会伪造星级。未解 40 题按裁定保持待生成。

## T-20261222-H72 · npm 正式版 CI 自动发布（workflow 已推 main，待一次性 npm 配置）

- 状态：**完成（v2.2.1 正式版，用户 2026-12-22 验收；证据见 [v2.2.1 批次](changes/v2.2.1.md)）**
- 方案：GitHub Actions（`.github/workflows/release.yml`，仅 `v*` tag）+ npm Trusted Publishing OIDC；不存 `NPM_TOKEN`，不用 `npm login`/2FA。Node 26.13.1 / npm 11.20，windows-latest；校验 tag/package-lock → 语法/架构/route/dev-manual/全部仓库 test → 提取 CHANGELOG 当前版本说明 → build-dist.ps1 → `npm publish --access public` → 等 public registry → `gh release create`（zip+notes）→ `upload-release-tgz.mjs` 上传 npm tgz。
- 用户一次性操作：推送 workflow 后，在 npmjs.com 的 `dsh-pdf-workbench` Settings → Trusted Publisher → GitHub Actions 配置 owner/repo、workflow `release.yml`、environment 留空、允许 `npm publish`；或 npm ≥11.15 时做一次 `npm login` 后运行 `npm trust ... --allow-publish`。必须在 2 天内完成首次成功发布。以后用户只需给正式版本号，AI 打 tag/push 即可，Actions 发布 npm 和 GitHub Release。
- 验证：workflow YAML 用 PyYAML 解析通过；本地校验 tag/package-lock；CHANGELOG 提取脚本在 RUNNER_TEMP 下实际运行；build-dist.ps1 PowerShell Parser 通过。**没用真实 GitHub Actions 跑过，也没有推送/打 tag/发布。** 用户明确同意后 `docs/roles/ci.md` 已同步为自动发布路径；`docs/RELEASE.md` 保留手动兜底。
- 风险：首次 Actions 运行可能暴露 Windows runner/全部仓库测试的平台问题；npm publish 成功后 Release 失败不可直接重跑整个 workflow（会撞已存在版本）；市场条目更新不在 workflow 内。

## T-20261222-H81 · 旧习题会话当前视图为空时仍被复用，新求解没有另起（待用户重启手测）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 证据：2026-12-22 19:56:42 用户完整重启 DSH，19:57:39 打开旧 c04 习题会话，19:58:10 只点一次「习题二」生成解答；DSH 日志请求仍进旧会话 `session-6b0d31b9-c960-4d2a-8c18-a3578711ce9e` 的 `agent/inbox/spliced target:"next-turn"`（turn 5），c04 `sessions.json` 仍是 12-20 旧映射、没有新分支。旧会话当前 event window 未加载，`view.messages.length===0`，`exerciseActNeedsFreshSession` 把它当成空白会话，H58 fresh 分支被跳过。
- 修复：`pane.js` 新增模块级 `reusableBlankSessions` Set，只记录本页面前缀就绪自动创建（约 4502 行）、前缀 CTA 的 session 创建（约 5876 行，仅 `prefixKind==='session'`）、顶部「另起」（约 6479 行）返回的空白 session id；`exerciseActNeedsFreshSession` 增 `knownBlank`，effectiveId 非空时只有 `knownBlank===true && messageCount===0` 才复用，旧/未知会话空视图也必须 fresh；act effect 传入 `knownBlank: reusableBlankSessions.has(effectiveId)`；`sendDraft` 在 `session.prompt` 被接受后、卸载早退前清除；不依赖 `hasMore`/`lastTurnEndSeq`。H58 显式 fresh 求解创建保持原样、不记入。无路由/事件/locale/schema/模型调用变化。
- 验证：`exercise-parallel-sessions` **27/27**、`chat-pane` **432**、`chat-act-queue` **66**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33**、`dev-manual` **10**、`node --check client.js` exit 0；`npm.cmd run build:client` exit 0（3209.5 KB）、`npm.cmd run build:host-ui` exit 0（151713/18804 bytes）；等价 `node scripts/build-client.mjs --out client.js` / `node scripts/build-host-ui.mjs` 也 exit 0。裸 `npm` 被本机 PowerShell 执行策略拒绝，改用 `npm.cmd`。未调用真实模型/OCR、未做真实浏览器点击、未改真实书库/会话数据。
- 风险/未覆盖：需用户重启 DSH 后手测旧 c04 会话点一次「生成解答」是否新开独立分支（并验证全新自动空白第一问仍复用、「另起」空白可复用、第二问仍新开）；本页新建的空白会话若被插件外通道写入消息且视图仍未加载，仍可能命中 `messageCount===0`。详见 [CB-50](dev-manual/cases/CB-50-old-exercise-sessions-reused-when-view-empty.md) 与 `docs/changes/next.md` H81。

## T-20261222-H82 · AI 可按题单批量生成/核对书内习题解答（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 入口/实现：新增 Host 工具 `pdfdesk_exercise_batch`（`src/host/exercise-batch-tool.js`，动作 plan/run/check），注册到 `src/host/tools.js`、`index.js`，并加入 `src/host/base-session.js::BRANCH_TOOL_ALLOW` 让章节 AI 可用；普通/标准 AI 可见，通用会话（preset-chat）仍只读。`plan`/`check` 只读、零模型/OCR；`run` 只对可用题组各开独立 fresh 会话，使用与人工「生成解答」等价的请求与 `pdfdesk-solutions`/`pdfdesk-exercise-meta` 契约，写回 canonical 后重读核验，不覆盖已有答案/元数据、不自动重试、不自动建前缀/OCR。canonical 写回与 `routes/notes.js` 共用 `src/host/exercise-answer-merge.js`；`exercise-quiz.js` 新增 `preservePreviousExerciseAnswers`，`exercise-quiz-service.js` 支持 `adoptLegacy:false`，让旧 `产物/` 中未进入 canonical 的 legacy 答案不被误当已有答案（真实库 c07 7.1 属此情况）。
- 验证：`test/exercise-batch.test.mjs` 56、`test/tools.test.mjs` 16、`chapter-answers` 58、`exercise-quiz` 101、`exercise-quiz-route` 10、`chapter-exercise-route` 50、`chapter-exercise-bank` 35、`chat-action` 73、`chat-act-queue` 66、`exercise-parallel-sessions` 27/27、`agent-tool-visibility` 13、`session-pending-tools` 5、`seed-exercise-addresses` 27、`branch-brief` 94、`hook-bindings` 33、`client-modules` 9、`client-build` 16、`shelf-tree` 68、`note-task` 382/382、`arch-snapshot`、`check-routes`、`dev-manual` 与语法检查全部 exit 0。真实 AI 会话验证（DSH 完整重启后，2026-12-23）：plan 概率论习题集 25 组/101 题=5 组 24 题 runnable、13 组 40 题 skip、7 组（c01/c02）blocked；5 组 run（c06 6.3 3/20、c03 3.1 3/6、c03 3.4 13/31、c07 7.1 2/5、c07 7.6 3/13；答案数/整组题数）共 24 题/5 个独立会话全部 done，verification answers/metadata/hash 均 true、pageBuilt true；最后 check 24 题/5 会话全部 ok，c03 索引/页由 run 补建后 present；元数据均覆盖整组；未调用 OCR，既有 40 题答案未改。
- 风险/未覆盖：c01/c02 与范围 B（自动前缀/OCR/习题页、完整 61 题）在 H82 时未做（其 B 范围后由 H83 实现，已真实验证）；数学解答正确性未做人工/独立校验；浏览器同时手动生成同一章的并发、超时/取消的长等待真实场景未覆盖；工具自建会话的排除是 Host 进程内的（再重启后打开旧批量题解会话未实测）；`plan` 只读而 `run` 才补 c03 索引/页，legacy-only 答案不计入已有且不被覆盖；`run` 同步等待（默认并发 2，单组上限 30 分钟），失败不自动重试。详见 `docs/changes/next.md` H82 与 [章节习题](dev-manual/features/exercises.md)。

## T-20261223-H83 · AI 批量准备：确认后补齐缺页 OCR、共享前缀与 canonical 习题页（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 入口/实现：`pdfdesk_exercise_batch` 扩展 `prepare` 动作（同一工具名）；`plan` 标记 `preparable` 并给出缺 OCR 页/预计页数/约 CNY/前缀/索引页状态；`prepare` 需 `confirm:true` 且只在用户明确确认整份计划后调用，逐章复用现有 `ocr` 服务/授权、`prepareChapterText`、`ensureBaseSession`、`exerciseQuiz.ensure({adoptLegacy:false})` 与 `chapterExerciseService.ensure`，只补缺失页、跳过已有原生文本/OCR/前缀、等待正在运行的 OCR、失败即停且不重试/不继续后续章节，不创建题解会话、不写答案。`index.js` 注入 `ocr`/`config`/`toolOutput`/`ocrConfigured` 及 `forgetChapter`/`toolVisibilityChanged`；`src/host/ocr-quality.js`、`src/host/chapter-ocr-text.js` 从 `routes/chapter.js` 抽取共享 helper，路由行为不变。基础通用会话仍只读。
- 口径裁决（用户 2026-12-23 确认）：付费的 OCR/新建前缀/模型动作在用户明确确认整份 AI 批量计划后可由工具调用；仍需明确确认，不自动执行；`confirm` 只是调用标记，不是安全边界。
- 验证：`test/exercise-batch.test.mjs` **74**（H82 回归 + H83 fake OCR/session/agent）、`tools` 16、`ocr` 73、`ocr-route` 31、`ocr-vault` 33、`ocr-prefix` 39、`chapter-prefix` 60、`prefix-append-renewal` 27、`prefix-confirm` 12、`chapter-source-route` 48、`chapter-source` 174、`chapter-exercise-ocr-gate` 4、`chapter-exercise-route` 50、`chapter-exercise-bank` 35、`chapter-answers` 58、`exercise-quiz` 101、`exercise-quiz-route` 10、`branch-brief` 94、`branch-pending-binding` 6、`agent-tool-visibility` 13、`exercise-parallel-sessions` 27、`note-task` 382、`shelf-tree` 68、`hook-bindings` 33、`client-modules` 9、`client-build` 16、`dev-manual` 10、`arch-snapshot`、`check-routes` 与语法检查全部 exit 0；父工作区 check-keys / check-deps → 0，host-test 因既有 artifact-fixture EPERM 未完成（未作为通过证据）。真实 AI 会话验证（DSH 完整重启后）已完成：plan c01/c02 共 7 个题组全部 `preparable`、14 页 OCR、预计 0.021 元、2 个前缀、canonical willBuild；用户确认后 prepare 成功：c01 6/6 页/实际 0.009 元/前缀新建（base `session-97e42975-a7d1-4ffe-b918-cb679f13bb22`，usage input=5894 output=1113 total=7007 cacheRead=0，mode ocr-map）、c02 8/8 页/实际 0.012 元/前缀新建（base `session-24aee1e0-698c-48fa-b78e-73562fe587bc`，usage input=5561 output=1028 total=7101 cacheRead=512，mode ocr-map），2 个前缀 created、canonical 习题页/索引 present、7 个目标题组 runnable；run 7 个独立新会话/37 题全部 done、verification answers/metadata/hash 均 true、pageBuilt true；最终 check 25 组/101 题 25/25 `ok`、missingAnswers/missingMetadata 为空，A 之前 24 题与原已答 40 题保持有答案、无覆盖错误，c01/c02 未选中本组题保持未答（仅题组元数据补齐，既有行为）；真实运行无失败/取消/自动重试。基础前缀共 14108 tokens（cacheRead 512）；解题会话 token 用量工具未返回，未编造。
- 风险/未覆盖：数学解答正确性未独立人工复算；浏览器同一章同时手动 OCR/新建前缀的并发、长时间超时/取消未真机；`confirm` 只是模型确认标记不是安全边界，仍禁止无确认付费；解题会话 token 用量工具未返回，不编造；未选中的本组题保持未答、仅题组元数据补齐（既有行为）；H82 既有边界（重启后旧批量题解会话隔离、legacy 不计入已有等）仍适用；基础通用会话保持只读。父工作区 host-test 仍受既有 artifact-fixture EPERM 影响（未作为通过证据）。详见 `docs/changes/next.md` H83 与 [章节习题](dev-manual/features/exercises.md)。

## T-20261223-H84 · 疑问附件带上框选裁图，旧答疑会话也能看清框住的内容（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 证据：真实会话 `session-b317b634-2261-4345-8748-9491941c4ad0`（`[代数学基础 c04] 答疑 (续 6)`）第 10 轮，08:34 加入的新「疑问 2」（`q-mxzehldz-gimpqq`，第 7 页 / `thm-lem-4.2.1`）隐藏附件只有 `{"kind":"question","label":"疑问 2","payload":{"page":7,"address":"thm-lem-4.2.1"}}`；裁图 `q-mxzehldz-gimpqq.webp` 已由“加入聊天”生成（08:34:46），但只在 `preview`，未进 prompt。该会话 seed 创建较早，只列了「疑问 1」的裁图路径。模型调用 `pdf_page(7)` 看到的是不带疑问框的原始整页。
- 修复：`attachmentContextText` 序列化 `question` 时把非空 `preview` 提升为 `payload.image`（仅当 payload 无 `image`），并指示模型先 `read_image`、不要只看整页；无裁图时退回 `pdf_page` 并提示列出选项让用户确认。chip 与草稿存储形状、路由、工具、locale、schema 均不变。已同步 annotations-blanks、chat-sessions、CB-11、common-bugs 与新增 CB-51；`client.js` 已重建（3210.6 KB）。
- 验证：`attachments` **84**、`chat-pane` **432**、`chat-question-inject` **38**、`chat-draft` **36**、`pdf-text-select` **18/18**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33**、`dev-manual` **10**；`node --check` 与 build:client/build:host-ui exit 0。真实 c04 疑问表/裁图/会话附件块只读复核；复现脚本确认修复后隐藏块带 `"image"`。
- 风险/未覆盖：未重启 DSH、未调用真实模型、未真机点击；旧会话已发出的消息不会回填图片，需重新“加入聊天”或新开答疑；裁图缓存被清理时 `read_image` 可能失败，需重加疑问；需用户重启后手测模型是否先 `read_image` 并指出框住的原文。详见 [CB-51](dev-manual/cases/CB-51-question-attachment-crop-image.md) 与 `docs/changes/next.md` H84。

## T-20261223-H85 · 疑问裁图已进 prompt 仍看不到：章节分支补上 read_image 工具（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 证据：真实会话 `session-7ffc47f0-0df9-42f8-8534-e7af5c19281c`（`[卓里奇数分二 c18] 答疑（续 2）`）10:49 的工具表没有 `read_image`；模型拿到裁图 `q-mxzj92in-k7m8kr.webp` 路径后调 `read` 得二进制，说明“没有工具能把这张图渲染成图像”，退回 `pdf_page` 猜框住哪一处。
- 修复：`src/host/base-session.js` `BRANCH_TOOL_ALLOW` 加入 `read_image`；`attachment-model.js` 附件说明补“无 read_image 时退回 pdf_page 并请用户确认”；旧分支的工具列表创建时固定，需另起。
- 验证：`branch-brief` **94**、`attachments` **84**、`chat-pane` **433**、`client-modules` **9**、`client-build` **16**、`node --check` 0、build:client（3219.3 KB）/build:host-ui 0；未调用真实模型。
- 风险/未覆盖：未重启 DSH、未真机；旧分支仍没有工具；部署未挂载附件存储时 `read_image` 不注册，模型按降级说明退回。详见 [CB-52](dev-manual/cases/CB-52-question-crop-missing-read-image-tool.md) 与 `docs/changes/next.md` H85。

## T-20261223-H86 · 答疑图内联、图随卡片收入笔记、全章回答分段（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 需求口径（用户确认）：聊天图内联 + 点击看大图；图随解答进入笔记卡片并复制进书库（WebP 可）；全章/笼统概括回答由模型按语义分段，单点不分；只有明确要图或回答含 figure_render 图时才带图。
- 实现：`/pdfdesk/local-image` 只读路由（DSH 附件 + math-figure 缓存，字节嗅探，≤20 MB）；`message.js` 解析含 `[0,1]` 的 alt 并渲染 `ChatImage`；`cardWithFigure`/`figureBlocksOf` 给卡片加 `figure` 块；`ChatIncome`/`ChatAnswerCard` 写入 qa 后补写 figure；Host `note-figures.js` 复制图片到 `.pdfdesk/illustrations/<book>/<code>/`（优先 WebP，失败保留原图），`routes/notes.js` 与 absorb 任务持久化 figure；`qaContract`/`FENCE_REMINDER_TEXT` 增加全章分段规则。
- 验证：`attachments` **84**、`chat-message` **83**、`chat-card` **345**、`chat-pane` **433**、`html-render` **572**、`branch-brief` **94**、`note-figures` **9**、`note-task` **383**、`client-modules` **9**、`hook-bindings` **33**、`client-build` **16**、`dev-manual` **10**、`arch-snapshot`、`check-routes` 全部 exit 0；真实 c16 笔记只读渲染无原始 `$$`、15 处 `katex-display`；WebP 转换脚本用真实 PNG 验证；未调用真实模型、未真机点击。
- 风险/未覆盖：旧分支无 `read_image`（H85）；图片源只允许 DSH 附件与 math-figure 缓存；WebP 依赖 Python/Pillow，失败回退原图；已保存的旧卡片不会自动补图；全章分段依赖模型；灯箱/聊天图需真机手测。详见 `docs/changes/next.md` H86、[笔记](dev-manual/features/notes.md) 与 [聊天与会话](dev-manual/features/chat-sessions.md)。

## T-20261223-H87 · 连续模式疑问框不再提前卸载；顶部工具栏悬停展开首帧不再闪（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 现场：连续模式页码切到第 2 页、第 1 页仍在视口内时，第 1 页的疑问框被卸载；鼠标移到顶部展开自动收起的工具栏时，整页内容先闪一下。用户 2026-12-23 确认按计划同时修。
- 修复：`QuestionMarks` 新增只读 `readonly` 模式；`reader.js`/`side.js` 的邻页 `overlayFor` 同时挂 `StaticInk` 和只读疑问层，当前页仍用可交互层；`theme.js` 给顶栏正常态补 `min-height: 0` 并增加只读疑问层 CSS；`chrome-autohide.js` 把 `data-chrome-collapsed` 切换延到下一 rAF，与 `beginStabilize` 同帧执行。
- 验证：`question-document-scope` **16**、`ink-document-scope` **26**、`workspace-split` **361**、`chrome-autohide` **99**、`theme-scope` **17**、`continuous-wheel-bounds` **7**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33** 全部 exit 0；`node --check` 0；`build:client`（3221.8 KB）/`build:host-ui` 0；无头 Edge 夹具展开首帧纸面偏差从 ~83px 降到 ~1.3px；jsdom 只读组件探针 5/5；`probe-single-recall` 2/2。
- 风险/未覆盖：未在真实 DSH 里打开真实 PDF 连续滚动/自动收起手测；只读邻页疑问框不能拖拽/改名/右键，也不显示名称/手柄；问题很多时连续带内 DOM 会略增；`.dsh-scratch/question-ui-test.mjs` 是旧脚本，未作为通过证据。详见 `docs/changes/next.md` H87、[标注与白纸](dev-manual/features/annotations-blanks.md)、[PDF 阅读](dev-manual/features/pdf-reading.md) 与 [CB-53](dev-manual/cases/CB-53-continuous-question-marks-unmounted.md) / [CB-54](dev-manual/cases/CB-54-autohide-expand-first-frame-flash.md)。

## T-20261223-H88 · 白纸反色、文本框鼠标拖动、PDF 区域框选复制与白纸粘贴（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：白纸随 `paper-mode` 仅屏幕反色（PNG/SVG 导出白纸并映射白单色墨迹；JSON 保留原元素）；文本框手形左键拖动、选中四角缩放/删除、双击编辑；主栏/分栏新增「框选复制」，只裁当前页选区（长边 1400、WebP/JPEG、白底、4M 上限），内存剪贴板，白纸 Ctrl+V 贴成普通 image，自动选中+手形，可反复粘贴。新增 `blanks/snip-clipboard.js`、`reader/snip.js`；locale 4 键；无 schema/路由变更。详见 `docs/changes/next.md` H88、[标注与白纸](dev-manual/features/annotations-blanks.md)、[CB-55](dev-manual/cases/CB-55-white-paper-invert-and-text-drag.md)。
- 验证：定向 48+57 项与 reader-snip 43、wiring 29、blank/theme 等全过；真实无头 Edge `.dsh-scratch/blank-probe` 21/21、真实 pdf.js `.dsh-scratch/snip-probe` 10/10；`client-build` 16、`dev-manual` 10、`arch-snapshot`、`check-routes` 通过。未重启 DSH、未真机整链（工具栏拖框→白纸粘贴）、未测旋转/cover/译文页裁剪与触屏；未调真实模型/OCR。

## T-20261223-H89 · 主栏自动收起对齐分栏；放大缩小不再闪屏（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：主栏与分栏统一“真实上滑到逻辑顶才展开”，轻微上滑/程序滚动/滚动条/缩放不召回；`onWheel` 忽略 Ctrl/Meta/Shift 与非舞台目标；新增 `reader/scroll-intent.js`；按钮/键盘/Fit/分栏/Ctrl+滚轮统一精确锚点、allPages+ghost 预览与 `useLayoutEffect`。详见 `docs/changes/next.md` H89、[PDF 阅读](dev-manual/features/pdf-reading.md)、[CB-56](dev-manual/cases/CB-56-main-autohide-and-zoom-flash.md)。
- 验证：`chrome-autohide` 108、`zoom-gesture` 83 等与 batch A 48 项全过；真实无头 Edge `probe-main-recall-v2` 7/7、`probe-split-recall` 6/6、`probe-autohide-paint` 0.4375px；client-build/arch/routes 通过。未重启 DSH 手测；触屏父页未监听；旧 `probe-single-recall` 已过期。

## T-20261223-H90 · 思维导图主题稳定、外层保持 DSH 配色（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：`map-view` 轮询回包不再覆盖主题；主题仅由初始 URL + 宿主 theme 消息；生成/保存/撤销/自动图层不翻色、不重建 iframe；删除 `MINDMAP_HOST_CSS`，只 iframe 内暖纸/午夜，外层/标签条/分栏条/另一栏保持 DSH；跟随 DSH（DSH 跟系统即随系统）。详见 `docs/changes/next.md` H90、[思维导图](dev-manual/features/mindmap.md)、[CB-57](dev-manual/cases/CB-57-mindmap-theme-reset-and-host-skin.md)。
- 验证：9 个 mindmap 测试与 workspace-addon-tab、theme-scope 全过；真实无头 Edge `mindmap-theme-probe` 10/10；client-build 16、arch/routes 通过。未重启 DSH 手测；首帧主题竞态/加载前舞台底色未做；不新增独立 OS 监听。

## T-20261223-H91 · 我的感悟徽章/分段/LaTeX 复制、习题页引用去重与骨架插卡（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：感悟「悟」徽章、单换行/编号分段/空行分段（不全局 breaks）；note-reader copy 输出 `$…$`/`$$…$$`；习题页隐藏通用选区引用、保留问 AI；骨架落点/自动 upsert 建卡/add-block/幂等、fresh source 修 c07、旧「加载习题」退役；renderer 37/17。详见 `docs/changes/next.md` H91、[笔记](dev-manual/features/notes.md)、[章节习题](dev-manual/features/exercises.md)、[CB-58](dev-manual/cases/CB-58-exercise-skeleton-insert-and-quote.md) / [CB-59](dev-manual/cases/CB-59-reflection-line-breaks-and-latex-copy.md)。
- 验证：batch B 57 项与 `reader-snip` 等全过；真实无头 Edge note-reader copy 5/5；client-build 16、arch/routes/dev-manual 通过。未重启 DSH；习题页真实点击/picker/系统剪贴板/打印复制未真机；未调真实模型/OCR。

## T-20261223-H92 · 连续缩放复测仍跳/抖：分栏锚点回退、原生 anchoring 与 Fit 双补偿（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：H89 后用户复测连续缩放仍跳/抖；修复三处残余——`side.js` fit/zoom 的 `jump` 返回 `jumpTo(...)` 结果、仅失败才 `scrollToPage` 页顶 fallback；`theme.js` 只给 `.md-reader-stage` 加 `overflow-anchor:none`；`view.js` 支持 `padAnchor` 用精确锚点替代 raw pad delta、`reader.js` 传 `padAnchor` 且 `fitExact` 清 stale 锚点。H89 记录保留为当时范围，不回改历史。详见 `docs/changes/next.md` H92、[PDF 阅读](dev-manual/features/pdf-reading.md)、[CB-60](dev-manual/cases/CB-60-continuous-zoom-jump-and-fit-double-compensation.md)。
- 验证：`zoom-gesture` **87**、`chrome-autohide` 108；真实无头 Edge + 真实 vendored pdf.js/`ReaderView`/`SidePdfView`/CSS（仓库外 `scratch/task13/EVIDENCE.md`）：分栏 Ctrl+= 665→1.58px、主栏 Ctrl+= auto 409→0.02px、主栏 Fit 409→0.01px、Ctrl+wheel/Fit/缩小 0.1–2.06px 无页变化；未重启真实 DSH，单页未单独复测；`client.js` 已重建 3337.2 KB、`client-build` 16/16。

## T-20261223-H93 · 分栏「框选复制」拖过右侧工具条不再中断（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：H88 的框选复制在分栏 `SidePdfView` 起点补 `setPointerCapture`；`endSideSnip` 让 `pointerleave` 保留草稿、`pointercancel` 清且不裁、`pointerup` 只裁一次并匹配 `pointerId`；window `pointermove`/`pointerup`/`pointercancel` 兜底；主栏 `ReaderView` 记录 `snipLayerRef`/`pointerId` 并补 window move 兜底。rail 的 `pointer-events`/工具条行为不变。详见 `docs/changes/next.md` H93、[标注与白纸](dev-manual/features/annotations-blanks.md)、[CB-61](dev-manual/cases/CB-61-snip-cross-rail-pointer-capture.md)。
- 验证：`reader-snip-wiring` **32**、`reader-snip` **43**；真实组件+无头 Edge `.dsh-scratch/snip-rail-probe/real-probe.mjs` **60 checks**（ReaderView 单页/连续 + SidePdfView pane 单页/连续，跨已聚焦 rail，裁剪成功；共享 CDP 93 同时被其他探针占用会抢焦点，独立 Edge 复跑通过，不当产品问题）；未在真实 DSH 壳内手测；其它工具/触屏/窗口失焦边界未覆盖。

## T-20261223-H94 · 全书 OCR：书页计划→确认→Host 逐章续跑；自动打开扫描章先确认费用（待用户验收）

- 状态：**完成（v2.2.2 正式版，用户 2026-12-23 验收；证据见 [v2.2.2 批次](changes/v2.2.2.md)）**
- 实现：`book-ocr.js` 协调 Host 逐章 OCR（plan 只读、每批检查点、partial sidecar、失败停止不自动重试、取消不自动恢复、DSH 启动续跑 running 剩余页、完成实际页数/费用）；`/pdfdesk/chapter-ocr` 增 `book-plan/book-start/book-status/book-cancel`（无新路由；`book-start` 需 `confirm:true`）；run 文件 `<dataDir>/book-ocr-runs/<hash>.json`（format 1，派生/不进备份/可删）。书页标题行定位按钮旁新增「全书 OCR」按钮；计划弹窗列出每章状态/页数/费用/好处/规则、可勾选、共享前缀默认关；进度可关窗/重挂、失败「继续剩余」primary/「重新计划」secondary（真实浏览器发现的修复，`book-ocr-ui` 16→17）。`sessions/create.js` 打开扫描章/开始需要 OCR 的会话前先用 `ocr/auto-confirm.js::resolveAutoOcr` + 真实 `PrefixWaitDialog` 弹费用确认：拒绝不 start，确认只带计划 `onlyPages`，同页已确认不重复问；失败/取消清确认。`/chapter-prefix` 对 partial sidecar 报 partial。locale 新增 `bookOcr*` 69 + `ocrConfirm*` 7（zh/en 各 76），`arch-snapshot` 1913/1913。详见 `docs/changes/next.md` H94、[翻译与 OCR](dev-manual/features/translation-ocr.md)。
- 验证：`book-ocr` **56**、`book-ocr-ui` **17**、`ocr` **73**、`ocr-route` **31**、`ocr-vault` **33**、`ocr-prefix` **39**、`exercise-batch` **74**、`chapter-prefix` **62**、`address-label-loss` **25**、`chat-pane` 434、`zoom-gesture` 87、`reader-snip-wiring` 32、`reader-snip` 43、`client-modules` 9、`hook-bindings` 33、`theme-scope` 25、`client-build` 16、`arch-snapshot`（routes=150, zh/en=1913, localStorage=54, endpoints=126）、`check-routes`、`node --check client.js/index.js` 全过；真实组件+无头 Edge `.dsh-scratch/book-ocr-ui/evidence.md` **40/40**（真实 BookSheet 按钮/计划弹窗/勾选/前缀/start→running/关重挂接 running/done/failed/cancelled/真实 `PrefixWaitDialog` 自动确认：拒绝 0 start、确认 `onlyPages:[3]`、已确认不重复问；夹具为 file:// + fetch mock，不是真实 DSH 页面）。真实书库只读 plan（未点开始）：《概率论》9/9 ready、0 页/¥0；《概率论习题集》7 章 ready（c00/c99 因 agent 沙箱无 toolkit 报 `native-unknown`）。未真实调用 OCR/模型/前缀、未写真实库；真实 DSH 重启/真实 Host 恢复和 dark 主题未真机。
- 残留/未覆盖：**`address.js` 标签丢失后台自动 OCR 残留未改**（不弹费用确认、会按成功页计费），不能宣称所有自动 OCR 都已改确认，待用户裁决；自动确认只在本次页面运行内去重；真实组件夹具不是 DSH Host Modal/真实窗口；未跑真实付费；真实书库/恢复边界仍需手测。
