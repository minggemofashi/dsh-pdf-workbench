---
name: math-figure
description: 用 figure_render 工具画数学插图（平面几何、交换图、函数图象、极坐标、参数曲线）时的规格写法与选型：什么时候该画、五类图的 JSON 字段、报错怎么改。模型只写规格，不写 TikZ/SVG/Python 绘图代码。
---

# math-figure

图是用来**替代一段解释**的：位置关系、切线/直角、图表之间“先走哪条路”的约束，文字说不清而一张图就清楚时画。为了好看、为了凑排版、用户没要求且不影响理解时不要画。

## 硬规则

1. 只调用 `figure_render`，**不要**自己写 TikZ、SVG、matplotlib 或任何绘图代码；也不要让模型“画个 ASCII 图”代替。
2. 规格是 JSON 对象，`v: 1`，`type` 只能是 `geometry`、`diagram`、`plot`、`polar` 或 `parametric`。
3. 坐标是**数学方向**（y 向上），单位随意（只取比例）；渲染器负责缩放与留白。
4. 一次只画一个结论。元素超过 ~40 个时拆成两张图。
5. 图画完要用一两句话点出图里的关键关系，不要只丢一张图。

## 什么时候画

- **几何关系**：圆与切线、直角/夹角、相似与平行、动点轨迹的示意。
- **交换图**：证明里出现“先 f 后 g 等于先 h 后 k”的约束、拉回/推出、长正合列的一小段。
- **函数/极坐标/参数曲线**：单调性、极值、渐近线、周期、对称性，或“心脏线”“玫瑰线”“李萨如”这类形状本身就是结论的时候。
- **不画**：纯代数变形、纯计算过程、可以用三行文字说清的定义。

## geometry 速查

```json
{
  "v": 1, "type": "geometry", "width": 420, "height": 300,
  "elements": [
    { "kind": "polygon", "points": [[0,0],[4,0],[0,3]], "fill": "#e8f0fb" },
    { "kind": "segment", "from": [0,0], "to": [4,0], "label": "a" },
    { "kind": "circle", "center": [0,0], "r": 2, "label": "O" },
    { "kind": "angle", "vertex": [0,0], "from": [1,0], "to": [0,1], "right": true },
    { "kind": "point", "at": [0,3], "label": "A", "labelOffset": [-6, 16] },
    { "kind": "text", "at": [2,2], "text": "说明" }
  ]
}
```

- 元素：`point` / `segment` / `circle` / `polygon` / `angle` / `text`。
- `angle` 用三条信息定角：顶点 `vertex`，两条射线上各一点 `from`、`to`；`right: true` 画直角框，否则画弧并可带 `label`。
- 标签和点/线打架时用 `labelOffset`（像素，右 x 下 y 为正）挪开，别改坐标。
- 想固定视窗（例如保证原点和单位长度一致）时加 `domain: { "x": [-1,5], "y": [-1,4] }`。

## diagram 速查

```json
{
  "v": 1, "type": "diagram", "width": 360, "height": 260,
  "nodes": [
    { "id": "A", "at": [0,0], "label": "A" },
    { "id": "B", "at": [1,0], "label": "B" },
    { "id": "C", "at": [0,1], "label": "C", "shape": "box" }
  ],
  "arrows": [
    { "from": "A", "to": "B", "label": "f" },
    { "from": "A", "to": "C", "label": "i", "style": "hook" },
    { "from": "C", "to": "B", "label": "h", "bend": "right", "style": "dashed" }
  ]
}
```

- `at: [列, 行]`，整数网格，第 0 行在最上面；范围 ±12，一格只能一个节点。
- 节点默认只有标签；`shape: "box"` 画圆角框（对象、乘积、拉回这类）。
- 箭头：`solid`（默认）/ `dashed` / `hook`（↪）/ `twohead`（↠）；同一对节点两条箭头时用 `bend: "left" | "right"` 分开。
- 标签是纯文本：可以用 `α β γ × ≈ →` 这类 Unicode，但不要写 `$...$` LaTeX。

## plot 速查（函数图象）

```json
{
  "v": 1, "type": "plot", "width": 480, "height": 320,
  "x": [-6.5, 6.5],
  "functions": [
    { "expr": "sin(x)", "label": "sin x" },
    { "expr": "cos(x)/x", "label": "cos x / x", "style": "dashed", "color": "#b03a48" }
  ]
}
```

- `x` 必填；`y` 省略时自动取范围（渐近线不会把画面压扁）。
- `functions` 1–4 条，`expr` 只认：数字、`x`、`pi`、`e`、`+ - * / ^`、括号，和函数 `sin cos tan asin acos atan sinh cosh tanh exp log ln sqrt abs floor ceil sign`。**不要写 LaTeX**（`\sin`、`\frac`）也不要写 Python。
- 乘号必须写 `*`（`2x` 会报错，写 `2*x`）；幂是 `^`。
- 无定义点与跳变（`tan`、`1/x`）会自己断开，不用手工分段；超出 `y` 的部分裁到边框。
- 只在「形状」本身是信息时画：单调性、极值、渐近线、交点。列个表更清楚的不要画。

## polar 速查（极坐标）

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

- `functions` 1–4 条，每条是 `r = f(t)`；`theta` 省略时 0–2π（弧度）。
- 变量写 `t` 或 `theta` 都行（同一个参数）；**不要写 `x`**。
- 自动取窗并**保持横纵比例一致**，圆就是圆；想固定视窗时给 `x` / `y`（此时按各自范围缩放，比例可能不同）。
- 负的 r 按标准极坐标处理（反向），`1/t` 这类在 0 附近无定义会自动断开。

## parametric 速查（参数曲线）

```json
{
  "v": 1, "type": "parametric", "width": 460, "height": 340,
  "t": [0, 6.2832],
  "functions": [
    { "x": "sin(3*t)", "y": "sin(2*t)", "label": "李萨如 3:2" }
  ]
}
```

- 每条 `{ "x": "...", "y": "..." }` 都是关于 `t` 的表达式；`t` 省略时 0–2π。
- 变量只能写 `t`；两条表达式共用同一段采样。
- 同样自动取窗、保持比例；超出视窗的部分裁到边框，不会画出框外。
- 示例：`{ "x": "16*sin(t)^3", "y": "13*cos(t) - 5*cos(2*t) - 2*cos(3*t) - cos(4*t)" }` 是心形线。

## 报错怎么改

工具会直接回一条“规格不合法：……”，按字段改，不要猜着连调：

| 报错 | 改法 |
| --- | --- |
| `必须是非空字符串（箭头用它引用）` / `引用了不存在的节点` | 节点 `id` 与箭头 `from`/`to` 必须逐字一致 |
| `必须是 [x, y] 两个数` | 坐标写成两个数，不要写字符串或对象 |
| `不接受字段 “x”` | 删掉多余字段；可用字段列在报错里 |
| `最少 3 个顶点` / `r 必须大于 0` | 补全形状或半径 |
| `在同一格` | 两个节点 `at` 相同，挪一格 |
| `自环暂不支持` | 不要写 `from` 与 `to` 相同的箭头 |
| `expr 不合法：不认识的名称 “f”` | 只能用表里列出的函数；`\sin` 要去掉反斜杠，`2x` 要写 `2*x`；polar 的变量是 `t`/`theta`，parametric 是 `t` |
| `plot.functions 至少需要一个函数` / `polar.functions 至少需要一个函数` | 至少写一条 `{ "expr": "..." }` |
| `parametric.functions[0].y 必须是非空字符串` | 参数曲线每条必须同时有 `x` 与 `y` 两条表达式 |
| `plot.x 必须给出` / `最大值必须大于最小值` | 补上 `"x": [min, max]`，且 min < max；`theta`/`t` 同理 |

工具报“当前环境没有 Typst，图不能内联显示”时：图已经画好并把 SVG 路径给了你，**不要把规格再改一遍重试**；把路径告诉用户，并说明装上绘图工具包（`node scripts/install.mjs`，可选）后可以在对话里直接看到图。

## 画得好一点

- 画布按内容定：横长 480×320、竖长 360×420；四周会自留白，不用手动偏移。
- 只标**读懂所需的**点和角，标 4–6 个字母就够；标签用与书中一致的记号。
- 虚线只表示“辅助线/假设的箭头”，别用它表现“重要”。
- 图里不要写字太多；说明放正文，图里最多一个短 `text`。
