# CB-19 · 数学插图/导图的数据、任务与宿主权限

- **状态**：历史已修 + H19 校正；关联 [数学配图](../features/math-figures.md) · [思维导图](../features/mindmap.md) · [CB-05](CB-05-embedded-controls-and-host-chrome.md)

## 现场

- 打开本章图库/旧浮层按钮就自动开始生成模型图，或 Host 重启后旧卡片永远“生成中”；旧图/旧草稿被覆盖、白纸/SVG 受主题污染。
- 从“本章图库”选一个图插入，却插到别的卡或找不到 `usedIn`；已插入图被删后仍留在笔记；删除图库误删正在生成/其它文档的图。
- 导图里 JSON/裸 LaTeX 错误、图层地址不匹配导致整页失败或空白；模型返回的图/层被静默丢弃。
- H16 “放大阅读”已经写出一份修复和通过报告，实际把 `allowFullScreen` 加到了 `ArtifactHtmlStage`，真正的 `AddonTabStage` 没有权限；旧守卫只搜整文件，假绿；夹具用的是手工正确的 iframe，不读宿主组件。

## 根因/防回归

1. **打开 ≠ 生成**（T-20261215-19 等）：旧工作台打开会触发生成/重开卡 permanently generating；修：打开只浏览/选图，生成仅用户点按钮；后台 job 202/同步兼容，关闭只隐藏，重开/刷新按占位/任务状态接回；Host 重启后无内存任务必须显示可重试/已知失败，不能永远 generating。模型调用有费用，打开不调。
2. **插入/归属/usedIn**（T-20261215-24）：生成/确认插入/图库删除/恢复必须用同一 target 地址；“本章图库”进入先选 target，不默认猜；`usedIn` 按 notebook 全 figure 块 Markdown 中整目标 `<id>.svg` 实时算（隐藏也算，非 figure 块不算）；已插入图删除先移除所有 `usedIn` 的块，全部成功才软删；恢复只回库、不自动插回；空 `usedIn` 才能再次插入；5 分钟回收窗口/生成中不可删。`delete`/`restore` HTTP 的加法字段保持旧数据可读。
3. **标签/公式/导出**（T-20261215-21 等）：KaTeX 字体要随 SVG 内嵌或转路径，不依赖外网；`title` 纯文本，`$…$` 公式只作用 label/rule 等允许字段，旧字面 `$` 会变公式是已知兼容变化；导出 `trust:false` 校验，防脚本/越界；主题只换 chrome，SVG 字节/白纸预览不随 DSH 深色改。不能把图形标签用 `innerHTML` 直接塞未校验 HTML。
4. **新旧数据隔离**：旧 `dsh.illustration/1`（logic/commutative/旧 mindmap）保留在 `.pdfdesk/illustrations/`；新 `dsh.mindmap/1` 写 `.pdfdesk/mindmaps/.../bundle.json`，独立 namespace/锁（`withBundleLock`）、读 `ok|missing|invalid` 不抛坏 JSON 不覆盖；图稿/图层生成/重试/修复以 bundle 为准；H11 按节误判/H12 撤回见 CB-09，不要再把整章 source 按节切。旧导图/旧图库数据不删、不迁新包；新按钮不调用旧生成器。
5. **JSON/任务竞态**：模型输出裸 LaTeX/非法转义/截断，解析失败有 `repairJsonStringEscapes`（不破坏合法转义）/`mindmap-json-repair`；图层生成/本地保存并发用锁/合并，旧 task 结果不得覆盖新文档；`mindmap-layer-repair` 16、`mindmap-json-repair` 15 覆盖；修数据要保留原件与失败可重试。
6. **宿主权限真实接线（H16→H19 纠错）**：`AddonTabStage` iframe 才需要 `allow="focus-without-user-activation *; fullscreen *"` + `allowFullScreen:true`；`ArtifactHtmlStage` 保持仅 focus allow、不授予 fullscreen。`feature-parity-guards` 现在按 `function AddonTabStage(...)` 区域切片精确断言，`workspace-addon-tab` 渲染断言 `allowfullscreen`；`prove-iframe-fullscreen` 夹具要使用与源码相同属性。**未重启 DSH 的真实 Electron WebView 全屏仍待手测**；禁止再用“整文件包含字符串”证明 iframe 权限。

## 测试/验证

`mindmap-html`181、`mindmap-core`383、`mindmap-f-actions`60、`mindmap-reading-style`27、`mindmap-layer-repair`16、`mindmap-json-repair`15、`workspace-addon-tab`108、`workspace-split`361、`feature-parity-guards`8、`client-build`16、`theme-scope`17、旧 `illustration`/figure 相关测试。真实模型生成质量/真实 DSH 浮层/嵌入全屏/下载不包含在 Node 测试中；任何 H16 类修复必须重跑**放对位置**的静态守卫、相关组件渲染测试、与源码同属性的 iframe 夹具，再标明待真机。
