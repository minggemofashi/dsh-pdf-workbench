# CB-28 · 只有卓里奇 c17 有轨道图排版，其他章的「轨道图」静默回退旧画布

- **状态**：H35 已修；待重启 DSH 手测。
- **关联功能卡**：[思维导图](../features/mindmap.md) · [H13 双样式](../features/mindmap.md)

## 现场

用户对比两张截图：卓里奇 §17 的「轨道图」是暖纸六条主题线 + 左编号 + 站点横排；代数学基础 §2 同样选中「轨道图」，却显示许多圆角文字框 + 连线（旧画布 + 新主题）。顶部高亮的是「轨道图」，看起来像样式选错/新 bug。

## 根因

- `html-studio-client.js` 的 `railLayoutMatches(d)` 做了 c17 专用的严格匹配：必须 35 个 **固定 id** 节点在 `RAIL_LAYOUT` 的硬编码列里、必须 6 区、`d.nodes.length === 35`。H13 只交付了这一定稿样章。
- c02 是 6 区 **39 节点**，`railLayoutMatches` 为 false → `render`/`canRender` 退回旧画布（core 的 legacy view）；UI 的 `data.style` 仍是 rail 所以高亮不变。H13 的收尾限制写了“其他章回退旧画布”，但没有在 UI 明示；用户确认改需求为所有章统一轨道图。
- H35 实现通用排版后又暴露旧标签实现的缺陷：标签分组 key 只有 `row.left:gap`，不同分区的 lane left 都是 0 → 同 gap 的标签全被分进第一区组，被挤到首行顶部；同列标签取 `s.r.top`（r 没有 top，只有 y）→ desired 为 undefined → style.top 为空。两处一起修。

## 修复（H35）

- 新增 `railLayoutFor(d)`：`railLayoutMatches` 的 c17 仍走手工 `RAIL_LAYOUT`（坐标/标题换行/专用跨区 route/标签槽冻结）；非空 doc 按区生成通用 conf：每区 `perCol=ceil(ids.length/6)` → 最多 6 列，`first=334`，`step` 按最大列数适应当前 2560 宽，lane 高 `max(168, rows*156+30)`，总高不足 1800 取 1800，超过动态加高。`railHeight` 参与 fit/scale/paper 高度，board 设内联高度。`canRender`/`render` 的 rail 仅要求 layout 非空；`railShellHtml` 用动态 conf/titleBreaks，阅读文案条数动态。
- `drawRailRoutes` 通用路径：同区 forward=贝塞尔；同列上下=垂直线；回退=顶部绕行；跨区=下/上折线；全部真实 edge 都出 path + label。c17 curated 的硬编码折线/标签位置保持。分组 key 加 `job.row.top`；同列 y 改 `s.r.y`/`t.r.y`。
- 实测真实 c02 bundle：39 nodes/41 paths/41 labels，全为 `mm-studio-rail`，同区标签都落在自己 lane，node×label 0 交集；c17 35/37/37，0 交集。截图在 `.dsh-scratch/h35-rail/`。

## 防回归

- `test/mindmap-pan-zoom.test.mjs` 20 checks：新增 `railLayoutFor` 存在/非空 doc 不再匹配 35 固定节点、分组键含 row.top、同列用 r.y。
- 未覆盖：dark/1280/1920 截图、真实 DSH 重启后的 iframe、极密数据的行高（经验值）；c17 因分组键修复，标签位置与 H13 截图不完全一致（更合理）。
