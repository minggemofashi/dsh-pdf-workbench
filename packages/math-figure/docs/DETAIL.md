# 数学配图（math-figure）

用**一份 JSON 规格**画数学插图：模型只描述“画什么”，不写绘图代码；同一个规格永远画出同一张图。

**依赖**：本包是 `dsh-pdf-workbench`（PDF 阅读工作台）的附加包，必须先安装并启用它——它提供书库服务与 Typst；单独安装本包不会激活，`figure_render` 也不会出现。画图本身是可选的装饰能力：不装本包，阅读、答疑、翻译等一切照常。

## 数学插图工作台（2026-12-15）

启用本附属包后，笔记页会有两处手动入口：

- 每张笔记条目的动作行多一个 **逻辑图** 按钮：AI 读这张卡片，生成 `argument`（论证/证明逻辑图）或点击窗口里的 **交换图**，再生成 `commutative`（对象与态射的交换图）。是否生成只由用户点按钮决定。
- 笔记页顶部的 **本章思维导图** 按钮：AI 只读已生成的全章笔记卡片，生成 `mindmap`（章级知识树）；不读取原书全文。

点击后会在独立的工作台覆盖层打开“图”页。左侧是该章图库（草稿/已确认/生成中/生成失败），中间是预览，右侧可改标题、用一句自然语言让 AI 修改，或在“高级”里直接改语义 JSON 后重新校验、重绘。每张图都以 `dsh.illustration/1` 语义 JSON 为源，保存 `<书库>/.pdfdesk/illustrations/<书>/<章>/<id>.json` 与同名 `.svg`。

逻辑图和交换图属于某张卡片，在工作台点 **确认插入笔记** 后会按顺序：
1. 先保存当前草稿；
2. 通过阅读插件的 `POST /pdfdesk/notebook` 追加一个 `figure` 块（内容只有 `<id>.svg` 引用与标题）；
3. 标记为已确认，并通知已经打开的笔记页重读。笔记 HTML 会把本地 SVG 内联进页面，不需要时也可用该块的隐藏/恢复控制收起。章级思维导图留在本章图库，不写入某张卡片。

打开工作台或点笔记页的“本章思维导图”只会准备上下文和图库，不会自动生图；只有点工作台里的“逻辑图 / 交换图 / 本章思维导图”才发起生成。生成和修改在后台任务里执行：`POST /math-figure/generate` 默认立即返回 202 的 `{jobId, job, figure}` 占位，界面用 `GET /math-figure/job?book&code&id=` 轮询并刷新图库；关闭覆盖层只是隐藏，任务继续，重新打开或刷新页面会重新接上同一任务，同一上下文只允许一个进行中的任务。生成或修改失败会在图库里留下可重试的失败占位（重新打开/服务重启后也不会变成空结果）。旧的同步调用仍可用 `mode: 'sync'`（或 `?mode=sync` / `Prefer: wait`）得到原来的 200 `{figure}`。生成默认跟随当前 DSH 默认模型，也可在 设置 → AI 模型 里为绘图固定模型（请求可带 `choice`，只作用于本次绘图请求，后台请求不会改写全局模型设置）。标签（`label`）和推理依据（`rule`）可写短中文与标准 KaTeX：行内公式用 `$…$`、独立公式用 `$$…$$`，上下标用花括号（如 `$x^{2}$`），公式始终以 `trust:false` 渲染，禁止 `\href`、`\url`、`\includegraphics` 等需要信任的命令；`title` 仍为纯文本。旧版 `figure_render` 的几何/函数图仍是独立工具，本版本没有把它接入笔记界面。

笔记页顶部的 **本章图库** 入口和 设置 → AI 模型 里的 **绘图** 行只在附属包已安装并启用时显示（阅读本体不硬编码本包文件）。工作台左侧图库可删除：草稿/失败占位直接移入回收站，保留 5 分钟后自动清理，期间可在面板里的「回收站」恢复；已插入卡片的图删除前会确认，确认后先移除笔记里引用它的 `figure` 块再移入回收站，恢复只回图库、不自动放回笔记（`usedIn` 为空的图可再次插入）。图库的「目标条目」选择器（从本章图库入口进入时先选条目）同时决定新画逻辑图/交换图所用的卡片与插入位置，默认是打开面板的卡片；插入前会再次确认目标。预览提供 −/适应/+/百分比缩放（100%–400%），放大后可滚动查看，并支持键盘 `+`/`-`（或 `Ctrl+=`/`Ctrl+-`）缩放、`0`/`F` 适应、放大后方向键平移、`Home` 回左上，以及鼠标 `Ctrl+滚轮` 缩放、滚轮上下滚动、`Shift+滚轮` 左右滚动（面板打开即接管焦点，Esc 关闭）。笔记里已插入的 `figure` 卡片整卡可点击（标题行另有「在插图面板中打开」圆钮），会带 `figureId` 打开工作台并定位到该图；找不到时只提示、不自动生成，也不会中断正在跑的任务。新增的 HTTP 接口为 `GET/POST /math-figure/trash`、`POST /math-figure/restore`；`GET /math-figure/figures` 增 `targets`、`trashCount`，图稿行与 `GET /math-figure/figure` 增 `usedIn`。

工作台覆盖层跟随 DSH 的深浅主题：`packages/math-figure/client.js` 的桥从主题服务或 `body[data-ds-dark-theme]` 读取当前方案（并监听主题事件、属性变化与系统偏好），经 `pdfdesk-ext:theme` 消息实时送入 iframe；`ui.html` 独立打开时按 `prefers-color-scheme` 回退。浅/深色只切换外围 chrome 的成对 CSS 变量，中间预览保持固定白纸底色，生成与导出的 SVG 字节不随主题改变。左上角品牌位内联了 A-star-sigma 的浅/深两枚星图 Σ 矢量标识；图库的回收站入口是带独立计数的 SVG 图标按钮，进入回收站视图后切换为返回箭头。插件入口图标（`icon.svg`）未改。

不装本包时笔记页没有上述按钮，阅读、提问和原有笔记照常；已经插入的 `figure` 块在笔记 HTML 中仍按既有投影显示为图片。图的无障碍、数值语义与跨书知识图谱不在这个首版内。

---

以下为原有 `figure_render` 的说明。

目前支持五类：

| 类型 | `type` | 适合 |
| --- | --- | --- |
| 平面几何 | `geometry` | 三角形/圆/切线/角/多边形/标注点 |
| 交换图 | `diagram` | 方形交换图、拉回、带弯曲箭头与钩箭头的图表 |
| 函数图象 | `plot` | 1–4 条 y=f(x) 曲线、坐标轴与刻度、图例；`tan`/`1/x` 的断点会自动断开 |
| 极坐标图象 | `polar` | 1–4 条 r=f(θ) 曲线（心脏线、玫瑰线等），默认 θ 取 0–2π |
| 参数曲线 | `parametric` | 1–4 条 (x(t), y(t)) 曲线（李萨如、心形线等），默认 t 取 0–2π |

五类都用同一套纯 SVG 渲染（不需要 matplotlib），再经 Typst 栅格化。`figure_render` 只在**书库章节会话**里出现（标题 `[<书> cNN] …`），普通会话看不到这个工具。

## 怎么用

对话里直接说“画个图说明……”，模型会调用 `figure_render` 工具：它校验规格 → 生成 SVG → 用 Typst 栅格化成 PNG → 作为图片返回。图会贴在回答里；同一张图再次请求时命中缓存，不再重画。

没有 Typst 的机器上：图仍然会生成，但只能在结果里拿到 SVG 路径（`~/.dsh/math-figure/cache/<hash>.svg`），对话里不显示图片。Typst 的查找顺序：`MATH_FIGURE_TYPST` / `MATH_DESK_TYPST` → `%LOCALAPPDATA%\dsh-pdf-workbench\typst\`（阅读插件装的那份）→ `~/.dsh/math-figure/typst/` → `PATH`。

## 可选：高清工具包（不装也能画）

```powershell
# 在插件目录里运行；不装也完全不影响画图
node scripts/install.mjs                 # 找到本机 Typst、校验版本、写就绪标记
node scripts/install.mjs --typst "D:\path\to\typst.exe"
node scripts/install.mjs --uninstall     # 退出高清模式
```

装了之后：

- 固定使用同一个**校验过**的 Typst（不再随 PATH 漂移）；
- 出图分辨率从 192 dpi 提到 **288 dpi**（同样的图更清晰）；
- 以后函数图象的运行时（matplotlib）也会记在同一个标记里。

没装时一切照常：用本机找到的任意 Typst、192 dpi；没有 Typst 时只给 SVG。安装状态只记在 `~/.dsh/math-figure/toolkit.json`，删掉该文件或跑 `--uninstall` 即退回基础模式。

## 规格

通用字段：`{ "v": 1, "type": "geometry" | "diagram" | "plot" | "polar" | "parametric", "width": 480, "height": 320 }`，画布 160–1600 像素。坐标是**数学方向**（y 向上），渲染器自己翻转与缩放。

### geometry

```json
{
  "v": 1, "type": "geometry", "width": 420, "height": 300,
  "elements": [
    { "kind": "polygon", "points": [[0,0],[4,0],[0,3]], "fill": "#e8f0fb" },
    { "kind": "point", "at": [0,3], "label": "A" },
    { "kind": "segment", "from": [0,0], "to": [4,0], "label": "a" },
    { "kind": "circle", "center": [0,0], "r": 2, "label": "O" },
    { "kind": "angle", "vertex": [0,0], "from": [1,0], "to": [0,1], "right": true },
    { "kind": "text", "at": [2,2], "text": "说明" }
  ]
}
```

- `point`：`at`、`label`、可选 `labelOffset`（像素）。
- `segment`：`from`/`to`、`label`、可选 `labelAt`、`style: "solid" | "dashed"`。
- `circle`：`center`、`r`（数据单位）、可选 `label`/`labelOffset`/`style`。
- `polygon`：3–24 个顶点，`fill` 为 `"none"` 或 `#rrggbb`。
- `angle`：`vertex` 加两条射线上的点 `from`/`to`；`right: true` 画直角方框，否则画弧；可选 `label`。
- `text`：`at`、`text`、可选 `size`（8–48）。
- 可选 `domain: { "x": [min,max], "y": [min,max] }` 手动定视窗（默认按内容自动取，留 8% 边距）。
- 最多 120 个元素；两轴等比缩放，圆永远是圆。

### diagram

```json
{
  "v": 1, "type": "diagram", "width": 360, "height": 260,
  "nodes": [
    { "id": "A", "at": [0,0], "label": "A" },
    { "id": "B", "at": [1,0], "label": "B" }
  ],
  "arrows": [
    { "from": "A", "to": "B", "label": "f", "style": "hook", "bend": "left" }
  ]
}
```

- `at: [列, 行]` 是整数网格，第 0 行在最上面（像矩阵），范围 ±12；同一格不能放两个节点。
- `shape: "box"` 给节点画圆角框（用于 `A ×_C B` 这类对象），默认只写标签。
- 箭头 `style`：`solid`（默认）/ `dashed` / `hook`（尾部小钩）/ `twohead`（双箭头）。
- `bend: "left" | "right"` 让箭头弯出去，避免两条同向箭头叠在一起。
- `labelOffset: [dx, dy]` 微调箭头标签；节点标签过长会按字数估算宽度。

### plot

```json
{
  "v": 1, "type": "plot", "width": 480, "height": 320,
  "x": [-6.5, 6.5],
  "y": [-1.6, 1.6],
  "functions": [
    { "expr": "sin(x)", "label": "sin x" },
    { "expr": "cos(x) / x", "label": "cos x / x", "style": "dashed", "color": "#b03a48" }
  ]
}
```

- `x` 必填（[最小, 最大]）；`y` 省略时按采样自动取（2%–98% 分位，避开渐近线尖峰）。
- `functions` 1–4 条：`expr`、可选 `label`（图例）、`style: solid|dashed`、`color: #rrggbb`。
- 表达式只允许：数字、`x`、`pi`、`e`、`+ - * / ^`、括号，以及 `sin cos tan asin acos atan sinh cosh tanh exp log ln sqrt abs floor ceil sign`。**不执行任意代码**；不认识的函数会报错并列出可用表。
- `samples` 200–4000（默认 720）；`grid` 默认开。
- 无定义（`sqrt(-1)`、`log(0)`）与跳变（`tan`、`1/x`）处线条自动断开；超出 `y` 范围的部分裁到边框。

### polar

```json
{
  "v": 1, "type": "polar", "width": 460, "height": 340,
  "theta": [0, 6.2832],
  "functions": [
    { "expr": "1 - cos(t)", "label": "心脏线" },
    { "expr": "cos(3*t)", "label": "三叶玫瑰", "color": "#3d6fb4" }
  ]
}
```

- `functions` 1–4 条，每条是 `r = f(t)`；`theta` 省略时取 0–2π（弧度）。
- 变量可写 `t` 或 `theta`（同一个参数），**不接受 `x`**。
- 自动取窗时**保持横纵同比例**（圆就是圆）；显式给 `x` / `y` 时按各自范围缩放，比例可能与数据不同。
- 负 r 按标准极坐标处理（反向绘制）；`1/t` 这类在 0 附近无定义会断开。
- 表达式语法、`samples`（默认 720）、`grid`（默认开）、`style` / `color` 与 `plot` 相同。

### parametric

```json
{
  "v": 1, "type": "parametric", "width": 460, "height": 340,
  "t": [0, 6.2832],
  "functions": [
    { "x": "sin(3*t)", "y": "sin(2*t)", "label": "李萨如 3:2" }
  ]
}
```

- 每条曲线是 `{ "x": "…", "y": "…" }`，两条都是关于 `t` 的表达式；`t` 省略时取 0–2π。
- 变量只能写 `t`；x(t) 与 y(t) 共用同一段采样。
- 自动取窗同样保持比例；曲线越出窗口的部分按线段裁到边框，不会画到框外。
- 心形线示例：`{ "x": "16*sin(t)^3", "y": "13*cos(t) - 5*cos(2*t) - 2*cos(3*t) - cos(4*t)" }`。

## 限制

- 不支持 3D、向量场、相图、统计图；极坐标与参数曲线已支持（2026-12，`polar` / `parametric`）。
- 图例自动放在左上角（白色底板），不能拖动；箭头、标注、图例样式是固定的。
- 旧版 `figure_render` 不支持自环箭头、节点拖拽、任意 LaTeX 标签（它的标签是纯文本；Unicode 希腊字母和上下标可用）。工作台插图（`argument` / `commutative` / `mindmap`）的 `label` 与 `rule` 已支持标准 KaTeX 片段（`$…$` / `$$…$$`，`trust:false`），`title` 仍为纯文本。
- 规格里的未知字段会被**拒绝**（防止拼错后静默失效），报错会指出字段名与可用字段。
- 图缓存按规格哈希存放在 `~/.dsh/math-figure/cache/`，每张图同时保留 `.svg`、`.json`（规格）与 `.png`；删掉即重画。

## 安装与卸载

这是一个独立的 bundle（`packages/math-figure`），与阅读插件互不依赖：

```powershell
# 在 DSH 里用插件管理器安装本地目录
# 目录：<仓库>\packages\math-figure
```

配套的 `math-figure` skill 在 `skills/math-figure/SKILL.md`：把它复制到 `%USERPROFILE%\.dsh\skills\`（或工作区的 `skills\`）后，模型才知道什么时候该画、规格怎么写。卸载只需要禁用这个 bundle；缓存目录可以手动删除。
