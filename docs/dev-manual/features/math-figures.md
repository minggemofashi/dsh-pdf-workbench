# 功能卡 · 数学配图（figure_render / 旧插图工作台 / 旧图库 / 旧导图）

- **状态**：2026-12-20；可选同仓插件 `packages/math-figure`，**必须依赖 dsh-pdf-workbench**；新版思维导图另见 [思维导图](mindmap.md)。
- **先看入口**：[功能实现路径](../feature-paths.md)；事故卡 [CB-19](../cases/CB-19-math-figure-data-and-jobs.md)

## 1. 四代能力，不要混成一套

| 代际 | 数据/入口 | 现在定位 |
| --- | --- | --- |
| `figure_render` 工具 | `v:1` 规格：`geometry/diagram/plot/polar/parametric` → PNG/SVG 路径 | 独立工具，仍可用（仅章节会话）+ 会话标题匹配 `^\[(.+?) (c\d{2,3})\]`；模型只写 JSON，确定性代码画 SVG；有 Typst 才栅格化内嵌 PNG，无 Typst 仍输出 SVG 缓存路径；正命中缓存、否定不缓存；标签纯文本；旧 diagram ≠ 工作台 commutative 的 schema |
| 旧插图工作台 `dsh.illustration/1` | `/math-figure/ui`、旧浮层、`.pdfdesk/illustrations/` | 现行可选：卡片逻辑图 `argument`、交换图 `commutative`、待确认/确认/修改/图库/回收站/插入笔记；绑定当前选中卡片，从「本章图库」进入先选目标 |
| 旧 `kind:'mindmap'` | 同一 `dsh.illustration/1`，单根章级树 | **旧数据保留、不迁新包、不静默覆盖**；新版按钮不再调旧生成器；旧数据最多作为旧版历史 |
| 新思维导图 `dsh.mindmap/1` | `/math-figure/map*`、工作区 addon tab、`.pdfdesk/mindmaps/.../bundle.json` | 当前主导图：Atlas/chain/inner、搜索、图层、问 AI、编辑/撤销/重建、导出、C/A 读法，详见 [思维导图](mindmap.md) |

可选边界：不装/禁用 math-figure 时，没有逻辑图/本章图库/本章思维导图入口，设置→AI「绘图」行不显示；阅读、答疑、翻译、普通笔记照常。旧笔记已插入的 figure 块仍按普通图注 callout + 本地 `<id>.svg` 显示，不要求插件在线。遗留 addon 标签无 provider 时显示“插件未启用”，不发请求/不建 iframe。主插件不写死 `/math-figure` 路径。入口 `index.js` 声明 `inject=['tools','pdfdesk']`，单独安装本包不会出 `figure_render`。

## 2. 旧插图工作台的正确效果

- 打开只是浏览/选图，**不自动生成**；点“逻辑图/交换图”才发后台任务（默认 202；兼容 sync / Prefer: wait）；关闭只隐藏，重开/刷新按占位接回；失败留图库可重试；修改失败保留旧 doc/SVG 只挂 `job.state:'failed'`；生成中的图禁删。
- 确认插入：先保存草稿，再 `POST /pdfdesk/notebook` 向所选条目追加 `figure` 块（标题 + 指向本地 `<id>.svg` 的图片语法），最后标 confirmed 并通知笔记重读。目标选择器同时决定生成卡片与插入位置；从本章图库进入必须选 target，不能猜。
- 图库/回收站：草稿/失败占位可软删；5 分钟内可从图库内回收站恢复；已插入图删除前确认，先逐个移除所有 `usedIn` 的 `figure` 块，全部成功才进回收站；失败图仍在库；恢复只回图库、不自动写回笔记；空 `usedIn` 可再次插入。旧硬删接口只兼容保留，UI 不再调。
- 标签/规则支持 `$…$`/`$$…$$`，KaTeX 以 `trust:false` 嵌入 SVG；`title` 纯文本；旧纯文本数据照读；图随 DSH 明暗切 chrome，但预览白纸和 SVG 字节不变（主题不写进 SVG）。
- 存储：`<库>/.pdfdesk/illustrations/<book>/<code>/…`（旧数据不迁）；figure 块被本体 notebook 投影并渲染（`figure-types` 登记）；`usedIn` 是该章 notebook 全部 `figure` 块 Markdown 中整目标 `<id>.svg` 的实时真值（隐藏块也算，非 figure 块提到不算）；`pdfdesk:ai:figure` 模型选择 follow/pinned 只作用于本次生成。白名单/删除/恢复 HTTP 返回是加法字段，旧无 `deletedAt/usedIn/choice` 照读。
- 关键文件：`packages/math-figure/{ui.html,client.js,index.js}`、`packages/math-figure/src/illustration-service.js`、`illustration-*`（旧 task/store/insert/usedIn/trash；准确名字用 grep 查 `packages/math-figure/src`），`features/notes` 的 figure 投影/host routes 与 notebook 写入口、`routes/notes.js` 的 `notebook` action、`src/host/routes/artifacts.js` 的 SVG 读取。

## 3. 旧导图的处置边界

- 旧版按章笔记树走 `dsh.illustration/1`；当前新导图用独立 `dsh.mindmap/1`，两套数据/路由/入口。旧导图数据不删除、不迁移；旧“打开本章思维导图”按钮只打开新 addon 标签（见下），不要再调用旧生成器。
- 历史误判：H11 曾把“点旧浮层按钮没跳到新版”误读成“导图要按当前节过滤”，大改按节存储/提示词/bundle；H12 已整条撤回（`722f4c6`），`424127d` 是错误中间版，不要 cherry-pick。当前整章 `source`、每章一个 bundle。详见 [CB-09](../cases/CB-09-requirement-drift-and-data-migration.md)。
- 旧 `DETAIL.md`/README/`docs/features.md` 中关于旧导图的描述有多版本混杂，以新 `mindmap/` 代码与新 `dsh.mindmap/1` schema 为准；旧图/旧输出保留兼容。

## 4. 历史坑与防回归（CB-19）

- **打开导图自动生成/重启后停在“生成中”**（T-20261215-19 等）：入口只打开；只有用户点“生成本章导图/生成/重试”才调用；页面首次加载显示真实状态或历史可读内容，不自动付费；旧任务在 Host 重启后无进程，不能永久卡 generating。
- **目标/归属错**（T-20261215-24）：从图库进来没有 target/选错地址，插入到了别的卡；生成、插入、`usedIn`、删除/恢复都按同一 target/address；草稿图未插入前 `usedIn` 空，删除后需重新选。
- **导出/标签**（T-20261215-21 及 H11）：KaTeX 字体缺失、长边/图幅、标签截断/公式渲染；导出 SVG 内联字体或纯路径、不依赖网络；标签校验/转义防脚本；修 SVG 仍保持内容可复制/搜索。
- **旧图库与新导图混淆**（H11/H12）：两套 `bundle` 不能互相读写；不要把新数据写进 `illustrations`，不要让图库删除影响新 bundle；新增能力用新 namespace/字段别覆盖旧数据。
- **模型/JSON/任务竞态**：JSON 转义/截断/超时、重试重写旧结果、并发生成/删除冲突、任务 id 对不上；H13/G2 的 `mindmap-layer-repair`/`mindmap-json-repair` 等处理已生成数据的修复，解析前校验、失败存原数据供重试。
- **插件边界/宿主**：math-figure 通过 `pdfdesk`、工具/扩展口/iframe 桥接入，不 import 主插件内部文件；`cordis.patch.yml` 不写死路径/个人目录；插件停用时入口隐藏但不弄丢旧 figure 块。宿主 DSH API 升级（工具/工作区/预设）可能让功能消失——按 CB-20 检查授权/预设副本。

## 5. 测试与验证

`figure-types`、`figure-render`/`math-figure`（旧工具/服务/illustration-service）、`illus-*`/旧图库相关、`note-projection`/`html-render`（figure 块投影）、`notebook`/`routes-*`（插入/删除写盘）、`workspace-addon-tab`（旧入口/新 tab）等，以 `test/` 当前文件为准。真实模型生成质量、Typst 栅格化、真实 DSH 浮层/拖拽/图库回收站需手测；不要拿新导图测试冒充旧插图工作台通过。
