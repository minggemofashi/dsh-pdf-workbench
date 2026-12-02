# 客户端拆分蓝图（Phase 2.2，2026-12）

> 配套 `docs/REFACTOR-PLAN-2026-12.md` §3 与 §4 Phase 2。本文件只写"怎么拆、先拆谁、怎么验证"，不写代码。
> 当前状态：**Phase 2.2 完成**。`client.js` 是构建产物（`scripts/build-client.mjs`），源文件是 `src/client/entry.js`（**27 行外壳**）+ `shared/`（24 模块）+ `features/`（61 模块）+ `app/`（4 模块：`workbench` / `plugin` / `boundary` / `theme`）。

## 1. 现在的形状（实测）

`entry.js` 里 72 个顶层组件；去掉组件后仍剩约 6.7k 行辅助代码（i18n 词典、存储键、`request`、几何/工具函数）。按"区域"看：

| 区域 | 行范围 | 大致内容 | 体积 |
| --- | --- | --- | --- |
| 共享层 + 词典 | 41–6721 | 纸面反色上下文、i18n `zh`/`en`、存储键、`request`、几何工具、配色 | ~6.7k |
| 书架与拆分 | 6752–13014 | `CoverView` `HeatmapDialog` `SplitDialog` `SettingsDialog` `LibrariesPage` `Shelf` `BlankView` | ~6.3k |
| 预览与阅读器前段 | 13695–18860 | `PreviewPane` `PressurePad` `ConceptAction` `EnhanceDefs` `ColumnInk` `ContinuousView` `PdfViewer` | ~5.2k |
| 阅读器主体 | 18861–22429 | `ReaderView` | 3.6k |
| 诊断与右侧预览 | 22506–26844 | `ChapterRow` `Diagnostics` `SidePdfView` | ~4.3k |
| 工作台容器 | 26938–31290 | `WorkbenchPage`（大部分应用状态与动作） | 4.4k |

单文件最大 4.4k 行，计划 §6 要求"任一功能模块 ≤800 行"，所以大块必须继续下沉。

## 2. 目标目录（与计划 §3 对齐）

```
src/client/
  entry.js                 # 只剩 __ModuleLoader__ 外壳 + 注册；≤150 行
  shared/
    locale.js              # zh/en 词典（拆完后再按域分文件）
    storage-keys.js        # 37 个 localStorage 键的单一来源
    api.js                 # request() + 端点常量（与 contracts.js 对齐）
    events.js              # 跨包事件名登记
    kit.js                 # 基础组件（Button/Modal/Tooltip…）
    geometry.js            # 坐标/缩放/夹取等纯函数
  app/
    shell.js               # 侧栏/面板/路由（view 切换）
    workbench.js           # 现在的 WorkbenchPage：先整体搬，再拆 hook
  features/
    shelf/                 # Shelf BookCard CollectionCard CoverView LibraryPage
    reader/                # ReaderView ContinuousView PdfViewer SidePdfView（页状态单一来源）
    ink/                   # InkMarks ColumnInk MaskBoxes PressurePad（一套 annotDown/annotUp）
    settings/              # SettingsDialog + 每页签一个模块 + SETTINGS_TABS 表
    sessions/              # ChapterSessions SessionGroupMenu SessionPicker
    translation/           # 双语/叠加/重排相关的组件与工具
    artifacts/             # ChapterArtifacts PreviewPane
    attachments/           # AttachmentPreview
    questions/             # ChapterQuestions QuestionMarks
    blanks/                # ChapterBlanks BlankView
    concepts/              # ConceptAction
    journal/               # JournalEditor JournalBridge
    heatmap/               # StudyHeatmapCard HeatmapDialog
    env/                   # EnvGuide EnvLights EngineRow ToolkitRow Diagnostics
```

## 3. 拆分顺序（每刀一个可回退单元）

1. **`shared/`**：`request`/端点常量、存储键表、事件名、几何工具、i18n 词典。这一步不改任何组件，只把"被到处引用"的名字收口，后面每刀都变小。
   - **已完成（T-20261201-S1）**：`shared/{react,locale,api,storage-keys,events,geometry}.js`；`entry.js` 31 377 → 28 863 行；契约快照零 diff。约定：搬过去的代码**保留 4 空格缩进**（旧测试按 `    function name(` 抓文本），词典键保留 6 空格缩进。
2. **`features/shelf`**：`Shelf`/`BookCard`/`CollectionCard`/`CoverView`/`LibrariesPage` + `shelfView`/`shelfChildShelves`/`shelfMoveBooks`（书架视图与树调用）。Host 已是权威（DEC-0021）。
   - **部分完成**：视图逻辑（21 个纯数据声明）→ `features/shelf/view.js`（T-20261201-S2）；封面（`CoverView` + 43 个声明）→ `features/shelf/cover.js`（T-20261201-S4）；组件 `Shelf` / `BookCard` / `CollectionCard` / `StudyHeatmapCard` / `ShelfNameDialog` / `ShelfPickDialog` → `features/shelf/shelf.js` + `features/heatmap/card.js`（T-20261201-S5）；`LibrariesPage` → `features/shelf/libraries.js`，其拆分起点 `SplitStart` → `features/split/start.js`（T-20261201-S9）。**书架域已全部搬完。**
3. **`features/reader`**：`ReaderView` 先整体搬（3.6k 行先落位），再按"页状态 / 工具条 / 叠加层 / 侧栏"拆到 ≤800 行。
   - **已完成（S19–S36）**：叠加层 → `features/reader/overlay.js`；页 → `features/reader/page.js`；画布 → `features/reader/view.js`；页码状态 → `features/reader/state.js`；小件 → `features/reader/chrome.js`；几何 → `features/reader/geometry.js`；叠加重排记忆 → `features/reader/overlay-state.js`；预取 → `features/reader/view-prefs.js`；文字块 → `features/reader/blocks.js`；**阅读器主体 → `features/reader/reader.js`（3 606 行）**；**右栏预览 → `features/reader/side.js`（2 263 行）**；墨迹 → `features/ink/{controls,state,rough,marks,translate,pressure}.js`；问题 → `features/questions/{questions,history,ids,inject,brief}.js`；会话 → `features/sessions/{state,dialogs,host,index,persona}.js`；设置 → `features/settings/{prefs,dialog,shortcuts,highlight,mode}.js`；译文 → `features/translation/facts.js`；工作台与外壳 → `app/{workbench,boundary,theme,plugin}.js`。
   - **已收尾**：`entry.js` 只剩 27 行外壳（`import { apply }` + 插件描述符），`WorkbenchPage` / 注册 / 零散 helper 都已归位。
4. **`features/settings`**：`SettingsDialog` 拆成 8 个页签模块 + `SETTINGS_TABS` 表。
5. 其余 feature 按上表逐个搬；`WorkbenchPage` 最后拆（它持有跨域状态，先落 `app/` 再抽 hook）。
6. `entry.js` 只剩外壳与注册。

## 4. 每刀的固定动作

```powershell
# 1) 只搬不改：组件与它独占的 helper 一起移动，跨组件共享的一律先放 shared/
# 2) 重建产物
npm run build:client
# 3) 静态守门
node test\client-build.test.mjs      # 产物与源同步（sha256）
node scripts\arch-snapshot.mjs       # locale 键 / localStorage / 端点零 diff
# 4) 仓库外回归（读的是合并源，见 shared/client-source）
node .dsh-scratch\check-keys.mjs
node .dsh-scratch\check-deps.mjs
node .dsh-scratch\shelf-view-single-source-test.mjs   # 及其他 shelf/ui 测试
# 5) 体积记录：产物 ≤ 当前 +5%
```

## 5. 已知难点

| 难点 | 说明 | 对策 |
| --- | --- | --- |
| 静态测试按文本抓函数 | 34 个脚本从源码里 `slice('function X(')` 或按缩进扫词典 | 已提供 `scripts/client-source.mjs`（读整个 `src/client/**`）；拆分后测试不用再改路径 |
| `WorkbenchPage` 的闭包状态 | 4.4k 行里大量 `useState`/`useCallback` 互相引用 | 先整体搬进 `app/workbench.js`，再按"能独立成 hook 的一组状态"拆 |
| i18n 词典 1.1k 键 | `check-keys` 按 6 空格缩进扫描 | 拆 `shared/locale.js` 时保持"每个键一行、6 空格缩进"的形态，直到 `check-keys` 改写为按文件扫描 |
| 页状态三份 | `ReaderPage` / `ContinuousView` / `SidePdfView` 各有一点 | 属于 Phase 3 的"归属模型统一"，拆 reader 时先不动语义 |
| 事件与端点字符串 | 散在调用点 | 第一刀 `shared/events.js` + `shared/api.js` 就收口 |
