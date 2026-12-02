# 重构与解耦计划（2026-12）

> **用户 2026-12-01 指示**：项目先停一停，处理现在的逻辑耦合，把代码做得更紧凑、模块化、按功能梳理；自查功能可扩展性，避免以后开发乱掉；同时正视各功能现在逻辑不完善的地方（例如此前**反复出现的嵌套问题**）。
>
> 本文件是下一阶段的施工图。**动手前先解决 §9 的确认项**；本文件本身不改代码。

## 1. 目标与非目标

### 目标（可验收）

1. `client.js` 变成**组装层**（目标 ≤ 1 500 行），功能代码进 `src/client/features/*`；构建产物与现在行为一致。
2. `src/host/routes.js` 变成**路由表**（目标 ≤ 300 行），每条路由一个模块、一个域一个文件。
3. 存储层每个域一个模块（schema 版本 + 清洗 + 迁移 + 原子写），不再散落在 handler 里。
4. **书架的树语义只有一处实现**（父子、移动、删除、防环、深度、悬空），并有单元测试；客户端只调用不重写。
5. 每个「新增一个 X」都能在登记表里找到唯一入口：路由 / 设置项 / 存储域 / 工具 / 图类型 / 跨包事件 / 面板。
6. 全部既有 smoke 绿；**路由清单、存储键、locale 键零变化**；构建产物体积不增（≤ +5%）。

### 非目标（本轮明确不做）

- 不改 `/pdfdesk/*` 的路径、方法、响应形状；不改 sidecar 语义（只允许**加约束与迁移**）。
- 不改任何用户可见行为、文案、默认值；不顺手修 §7 里列的 bug（留到 Phase 3 或之后单独单元）。
- 不换框架、不引入 TypeScript、不动 `packages/*`、不发版。

## 2. 现状诊断（都是量出来的）

| 指标 | 现状 | 说明 |
| --- | --- | --- |
| `client.js` | **31 378 行 / 1.60 MB** | 72 个顶层组件；文件头是 `window.__ModuleLoader__.load({ factory(require) … })` 的**经典脚本**，不是 ESM |
| 顶层组件 | 72 | 书架、阅读器、墨迹、设置、会话、产物、翻译、环境……全在一个文件 |
| `catch {}` 静默 | 224 处 | 失败时没有日志、没有状态 |
| `src/host/routes.js` | **4 331 行 / 78 条路由** | 一个 handler 里 78 段 `if (path === …)`，HTTP/存储/业务混在一起 |
| Host 模块 | 45 个 | 已比 client 好，但路由与存储仍互相穿插 |
| localStorage 键 | 37 个 | 没有统一键表，多处各自读写 |
| 客户端端点调用 | 53 个 | 字符串散落，没有契约常量 |
| 测试脚本 | 171 个（仓库外） | 纯 Node 的能跑；CDP/管道子进程的在沙箱里跑不了 |
| 工作树 | 41 项未提交 | 全部未发版，版本仍 1.6.1 |

### 五类耦合（每条都有证据）

1. **巨型文件**：`client.js`（31k 行）与 `routes.js`（4.3k 行）。改一处要在 1.6 MB 里翻。
2. **状态分散**：页状态在 `ReaderPage` / `ContinuousView` / `SidePdfView` 各有一套；书的归属拆成 `shelves[].books`、`hidden`、`main`（次序）、`whole`、游离书五个概念（`shelf-groups.js:37` 只清洗不约束）。
3. **树语义分裂**：Host 只存 `parent`（`shelf-groups.js:47-52`），树的实现却在 client 三处：`shelfChildShelves`（`client.js:900`）、`shelfMoveBooks`（`client.js:919`）、`shelfView` 的后代过滤（`client.js:587`），另有一处 60 层深度守卫。**父子环（a→b→a）目前没有拒绝**。
4. **契约靠约定**：路由字符串、localStorage 键、跨包事件名（`study-clock:hello` / `pdfdesk:journal-ready` / `pdfdesk:open-journal`）都写在调用点，没有单一登记处。
5. **失败静默**：224 个 `catch {}`，出问题时既无日志也无 UI 状态，只能靠猜。

## 3. 目标架构

### Host（先做：风险低、契约清晰）

```
src/host/
  contracts.js                # 路由路径、错误码、事件名的唯一来源
  routes/index.js             # 一张表 + 分发（≤300 行）
  routes/{libraries,books,chapters,pdf,translate,artifacts,
          sessions,ai,storage,settings}.js
  stores/{shelves,state,pending,links,bookmarks,questions,
          blanks,concepts,journal,attachments}.js   # schema + 迁移 + 原子写
  domain/{shelf-tree,chapter-locator,translation,typeset,env}.js
```

约束：路由模块只做「校验参数 → 调 domain/store → 回 JSON」；store 不知道 HTTP；domain 不知道磁盘路径。

### Client（Phase 2，需要构建步骤）

```
src/client/
  entry.js                    # 只做 __ModuleLoader__.load 包装与注册
  app/{shell,pages,dialogs,state}.js
  features/{shelf,reader,ink,settings,sessions,translation,
            artifacts,attachments,questions,blanks,concepts,
            journal,heatmap,env}/
  shared/{storage-keys,api,events,kit}/   # 键表、request、事件、基础组件
client.js                     # 构建产物（不手改）
```

构建：`scripts/build-client.mjs`（esbuild，IIFE，`react` 走外部 require），把 bundle 套进现有的 `window.__ModuleLoader__.load({ id: 'dsh-pdf-workbench', factory(require) { … } })` 外壳；`scripts/prepare-release-client.mjs` 继续只处理产物。**没有这一步，client 拆分无法落地。**

## 4. 分阶段计划（每阶段可单独停）

### Phase 0 · 基线（1 会话，不改代码，先建安全网）

- 新增架构测试：路由快照（路径 + 方法 + 状态码）、存储 schema 快照、`localStorage` 键清单、locale 键清单、模块体积/行数。
- 跑一遍 171 个脚本，记录基线红绿（沙箱跑不了的单独标注）。
- 产出 `docs/tests/baseline-2026-12.md`。

**验收**：基线文件提交；之后每一刀都和它比。

### Phase 1 · Host 解耦（2–3 会话）

1.1 `contracts.js`：路径常量 + 错误码，替换 `routes.js` 里的散字符串（纯替换）。
1.2 路由表迁移：78 段 `if` → `routes/index.js` 的登记表 + 每域一个模块。
1.3 存储模块化：先 `stores/shelves.js`（含树 API），再 state/pending/links/bookmarks。
1.4 `domain/shelf-tree.js`：`addChild` / `moveBooks` / `removeShelf`（子级重挂根）/ `descendants` / `assertAcyclic`，配 ≥15 条测试（环、深、删父、悬空、跨层移动）。
1.5 客户端在这阶段**只把调用改到新语义**（`shelfChildShelves/shelfMoveBooks` 变薄封装），行为不变。

**验收**：路由快照 diff 为空；`host-test` 与相关 smoke 全绿；shelf-tree 测试 ≥15 条。

### Phase 2 · Client 解耦（3–4 会话）

2.1 **构建步骤 spike**：esbuild 打包 → 与手写产物做字节/行为对比（同一页面、同一路由、同一截图），出可行性报告给用户确认（§9 第 1 条）。
2.2 抽 `shared/`：`request()`、存储键表、事件名、Kit 基础组件（纯机械替换，先全量换调用点）。
2.3 抽 `features/shelf/`（含统一树调用）、`features/reader/`（页状态单一来源）、`features/ink/`（一套 `annotDown/annotUp`）。
2.4 抽 `features/settings/`：8 个页签各自一个模块 + 一张 `SETTINGS_TABS` 表。
2.5 抽 sessions / translation / artifacts / attachments / questions / blanks / concepts / journal / heatmap / env。
2.6 收尾：`client.js` 只剩 entry + 注册；删掉过渡期的 re-export 壳。

**每步验收**：`node --check` → 构建 → 对应 smoke 全绿 → 关键屏 DOM 冒烟截图对比（书架 / 阅读器 / 设置 / 双语）。

### Phase 3 · 归属模型统一（2 会话）

- 把「书在哪里」收敛成一个模型：`collections: string[]` + `hidden` + `order` + `whole`，由一个 store 管、一个 selector 算；嵌套语义只调 Phase 1 的树模块。
- 修 §7 的嵌套相关缺陷（环、删父、悬空、重复展示），每条配测试。

### Phase 4 · 可扩展性收口（1–2 会话）

- 六张登记表落地：`ROUTES`、`SETTINGS_TABS`、`STORES`（含版本）、`TOOLS`、`FIGURE_TYPES`、`CROSS_BUNDLE_EVENTS`。
- 文档：每个「新增 X」的 recipe 写进 `AGENTS.md` 指针或 `docs/`；架构测试守住登记表（例如路由表没登记就报错）。

### Phase 5（可选）· 回到功能队列

md2typst/md2tex 插图嵌入（DEC-0016 第 4 条）、math-figure 的 workflow 门控、极坐标/参数曲线、附件 GC 提案。

## 5. 可扩展性自查清单（重构后每项都要能一句话回答）

| 要新增 | 登记处 | 必须同步 | 守住它的测试 |
| --- | --- | --- | --- |
| 一个接口 | `contracts.js` + `routes/<域>.js` | 客户端 `api.js`、测试、`docs/` | 路由快照 |
| 一个设置项 | `SETTINGS_TABS` + 该页签模块 | locale（zh/en 成对）、键表 | `check-keys` + 设置页 DOM 冒烟 |
| 一个存储域 | `stores/<域>.js`（schema + 版本 + 迁移） | 备份清单、`docs/decisions.md` | schema 快照 + 原子写/坏文件测试 |
| 一个工具 | `TOOLS` 登记 + `applies` 谓词 | `host-test` 的 `tools=` 断言、SKILL | host-test |
| 一种图 | `figure_render` 的 `type` 分支 | spec 校验、样例、SKILL 表格 | 样例渲染 + 拒绝用例 |
| 一个跨包事件 | `CROSS_BUNDLE_EVENTS` + DEC | 两端代码、文档 | 事件名快照 |
| 一个面板/弹窗 | `app/dialogs.js` 的栈 | z-index token、Esc 层数 | DOM 冒烟 |

## 6. 验收标准与度量

- `client.js` ≤ 1 500 行；任一功能模块 ≤ 800 行。
- `routes.js` ≤ 300 行；任一 `routes/<域>.js` ≤ 600 行。
- 路由 / 存储键 / locale 键快照**零 diff**。
- 171 个脚本里本机可跑的全部为 0；沙箱不可跑的逐条标注原因。
- 构建产物体积 ≤ 现值 +5%；首屏可交互时间不劣化（同一页面实测 3 次取中位）。
- 模块 import 图无环（`scripts/check-imports.mjs` 自建检查）。

## 7. 已知不完善逻辑清单（重构期只记录；Phase 3 及以后修）

| # | 问题 | 证据 | 归属 |
| --- | --- | --- | --- |
| 1 | 书架父子环未拒绝 | Host `normalizedGroups` 已在保存时断环（Phase 1.4）；客户端改用同一模块后不再自留守卫 | **已修（S37）** |
| 2 | 删父书架后子书架悬空 | Host `removeShelf` 重挂到祖父；客户端面包屑/集合都走共享模块 | **已修（S37）** |
| 3 | 「隐藏」「移出」「书架成员」三套语义 | `hidden` 与 `shelves[].books` 各自存；退出格会同时清两者；`shelfMoveBooks` 旧实现还丢 `main` | 部分（S37 保住 `main`；**S38 写入收口到 `features/shelf/actions.js`**，6 个按钮不再手拼文档）；**schema 统一待定** |
| 4 | 父书架重复展示子书架的书 | 视图层扣后代（T-20261130-R），`shelfView` 现已用共享 `descendants()`；数据仍可能重复 | **视图已修（S37）**，数据去重待定 |
| 5 | 书 id 改名：工作台内无入口；blanks/bookmarks/concepts 目录不迁移 | `book-ids.js` 只覆盖部分 store（DEC-0018 已知遗留） | 单独单元 |
| 6 | 附件 443 MB 无 GC | DSH attachments 不可删；只有图片请求缓存可清 | 需 DSH 侧方案 |
| 7 | math-figure 的 workflow 门控未做 | `when: always`，全会话可见 | Phase 5 / 单独单元 |
| 8 | 概念账本 `known` 无写入路径；`sessionConcepts` 全目录扫 | `concepts.js` | 单独单元 |
| 9 | 感悟：无搜索/跨年聚合；同日并发编辑 last-write-wins | `journal.js` | 单独单元 |
| 10 | 翻译：扫描件整页回退、overlay 整页重排、块缓存按页 | `translate-job.js` / TRANSLATION.md 已知限制 | 单独单元 |
| 11 | 224 处静默 `catch {}` | client 224 / routes 34 | Phase 2 逐步收口 |
| 12 | 37 个 localStorage 键无登记 | 全文件散落 | Phase 2.2 |

## 8. 风险与回退

- **构建步骤风险**：加载方式从「手写单文件」变「打包产物」。回退：构建脚本可一键还原 `client.js`（保留 git 历史版本）；spike 阶段先证明字节与行为等价。
- **行为漂移**：每步只搬不改；每步一个 commit（本地），出问题单步 revert。
- **测试缺口**：CDP 画廊在沙箱跑不了 → 先补静态断言与 DOM 冒烟，真机手测补位。
- **时间成本**：按阶段交付，Phase 1 完成即可停。

## 9. 需要用户拍板（开工前）

1. **是否允许引入客户端构建步骤**（esbuild 打包 `src/client/*` → `client.js`）？这是 Phase 2 的前提；推荐允许，并先做 spike 对比。
2. **确认重构期冻结功能**（用户已说「停一停」，书面确认一次）。
3. 是否接受「行为零变化优先，§7 的已知缺陷留到 Phase 3 修」？
4. 发布节奏：整批重构完成后发 1.7，还是 Phase 1（Host）完成就先发一个 1.6.2？

## 10. 进度（2026-12-01，第三十九轮）

| 阶段 | 状态 | 证据 |
| --- | --- | --- |
| Phase 0 基线 | **完成** | `scripts/arch-snapshot.mjs` → 0；`test/arch/snapshot.json` 冻结 98 路由 / 2 前缀 / locale 键 / `localStorage` 46 键 / 端点 84 个；59 个脚本基线已记入 `docs/changes/next.md` R1 |
| Phase 1.1 契约 | **完成**（并入 1.2） | `src/host/contracts.js`（`PREFIX`、`allows()` 405 文案、403/409/503）；各域模块不再自造路径/文案 |
| Phase 1.2 路由表 | **完成** | 4 331 → **121 行**（R4：共享机制搬进 `routes/context.js`，路径谓词进 `contracts.js`）；18 个 `routes/*.js`；`router.add` 重复路径抛错；路由快照零 diff；`host-test` 134 行逐行一致 |
| Phase 1.3 存储模块 | **完成** | `stores/` 现有 11 个模块（shelves/state/pending/links/bookmarks/questions/blanks/journal/concepts/attachments/annotations），`src/host/` 根目录不再有存储；`test/stores.test.mjs` 50 条 |
| Phase 1.4 书架树 | **完成** | `domain/shelf-tree.js` + `test/shelf-tree.test.mjs` 61 条；Host 保存时就地修复环/悬空/超深 |
| Phase 1.5 客户端薄封装 | **完成（权威已移）** | `client.js` 的 `saveShelfGroups` 采用 `POST /shelves` 的答复（DEC-0021）；两端共用同一份 `domain/shelf-tree.js` 需要 Phase 2 构建步骤，暂保留客户端函数 |
| Phase 2 客户端拆分 | **完成（2.2 收尾）** | `entry.js` 31 377 → **27 行（-99.9%）**：只剩 `__ModuleLoader__` 外壳与插件描述符；92 个源文件（`shared/` 24 / `features/` 61 / `app/` 4 + 两个独立构建入口）；产物 1 384 075 B；S1–S36 每刀快照零 diff、59 脚本 0 delta、`host-test` 134 行一致、装载探针 `plugin ok` |
| Phase 3 归属模型统一 | **3a + 3b 完成（树一份实现、写入一处）；3c（schema）待拍板** | S37：`features/shelf/view.js` 的 `shelfChain`/`shelfChildShelves`/`shelfMoveBooks` 委托 `src/host/domain/shelf-tree.js`，`shelfView` 用 `descendants()`；`client-source.mjs` 把共享域模块纳入产物 stamp。S38：新增 `features/shelf/actions.js`（`hideBooks`/`showBooks`/`dropBooks`/`unfiledBooks`/`renamedShelf`/`deletedShelf`/`releasedHidden`），`app/workbench.js` 的 6 个按钮改调动作，`saveShelfGroups` 仍是唯一写入口；`test/shelf-actions.test.mjs` 23 条。**§7 的 #1 环、#2 悬空、#4 视图重复展示已修，#3 写入已收口**；把 `hidden`/成员合成一个 schema 并迁移是 3c，等用户拍板 |
| Phase 4 登记表 | **完成（6/6 + recipe 文档）** | `ROUTES`（Phase 1.2）、`STORES`（`stores/registry.js`）、`SETTINGS_TABS`（S40）、`CROSS_BUNDLE_EVENTS`（S41）、`TOOLS`（S43：`src/host/tools.js`，`host-test` 的 `tools=` 行逐字一致）、`FIGURE_TYPES`（S44：`packages/math-figure/src/types.js`，与 `normalizeSpec` 双向一致）；各配一条仓库内测试。S42 把 11 个内联 `localStorage` 键收进 `shared/storage-keys.js`。**§5 的"新增 X 的 recipe"已落 `docs/EXTENDING.md`**（`AGENTS.md` §5 的指针与 §4 的 6 条测试命令已于 2026-12-01 经用户同意补上） |
| Phase 6 工作台拆分（S45 起） | **逻辑刀 8/9，剩摘要/拆分会话段与渲染树** | S45 会话创建 581 → `sessions/create.js`；S46 阅读器面板 458 → `reader/panel.js`；S47 导入 139 → `shelf/import.js`；S48 更新中心 135 → `settings/update.js`；S49 书库切换 113 → `shelf/library-switch.js`；S50 书架面板 256 → `shelf/panel.js`；S51 产物与预览 467 → `artifacts/panel.js`；S52 会话导航 464 → `sessions/navigation.js`。`workbench.js` 4 348 → **1 927 行**（S53 拆分会话/清理 146 行 → `sessions/panel.js`，S54 摘要 48 行 → `sessions/digest.js`）。渲染已按用户拍板拆成三件：S55 对话框层 344 行 → `app/panes/dialogs.js`，S56 书架页 126 + 阅读器 57 → `app/panes/{shelf,reader}.js`；页面 **1 558 行**。S57 把整个函数体 1 443 行搬进 `app/use-workbench.js`，外壳 **65 行**（渲染三件 + 槽组件）；`check-deps` 声明 378 → 7。容器本身约 1 500 行，若要继续拆需让域 hook 自持状态（下一层级）——要到 §6 的 800 行必须拆渲染，口径待用户确认 |

本轮新增的守门测试（都放仓库内，纯 Node、沙箱可跑）：

```powershell
node scripts/arch-snapshot.mjs     # 契约快照零 diff
node scripts/check-routes.mjs      # 域模块不引用未导入/未提供的名字，工厂都已注册
node test/shelf-tree.test.mjs      # 书架树规则 61 条
```

> 这三条要不要写进 `AGENTS.md` §4，以及 `test/` 是否作为持久化测试位置，都还没经用户确认——见 `docs/changes/next.md` 的"待确认"。
