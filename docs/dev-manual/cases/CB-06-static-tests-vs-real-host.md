# CB-06 · 单测全绿但真实界面不好用

- **状态**：通用事故模式；多个历史修复均属此类。
- **关联：**[功能对齐清单](../workflows/feature-parity-checklist.md) · [拆解任务](../features/scaffold-task.md) · [思维导图](../features/mindmap.md)

## 现场

| 变体 | 历史现场 | 为什么静态测试没抓到 |
| --- | --- | --- |
| 只测字符串/源码包含 | H13 集成夹具只渲染独立 HTML，没点专注/放大；H15 改前测试只查脚本里有没有 `查看生成过程` 字样 | 字符串存在不等于事件绑定正确、父层接受、Host 执行、结果落盘 |
| hook 放错组件作用域 | H7 准备页 `notePrefix is not defined`（`7df6b4a` 引入，`296a824` 修） | 模块 import/静态扫描通过，没有真正执行组件渲染；`panes-render` 才抓到 Render 期作用域错误 |
| 被覆盖层挡住真实点击 | H2/H3 星系/⊛ 链接看得见点不了：`.cx-page` 大层和 H1 行盒压住链接 | 只查 `<a href>` 存在，没有 `elementFromPoint` 与真实指针分发 |
| 外部链接进宿主没反应 | H12/H13 的 `target=_blank` 放大阅读在 DSH Electron 主窗被 `setWindowOpenHandler` 转外部/拒绝 | 独立 Chrome 允许新 tab；没有在宿主弹窗策略/iframe sandbox 下验证 |
| 仅样式“固定层”无可见变化 | H13/H16 `.is-focus` 只加 `position:fixed`，iframe 里尺寸不变 | 断言 class 名存在通过，没有比较顶栏显示与 stage 高度 |
| 未重载仍测旧进程 | 多轮修改 Host/client 后用户看到的还是旧 `client.js`/旧 renderer | 源码/测试是最新，但运行中的 DSH 仍持旧模块 |

## 根因

这些变体的共同点是：测试只验证了容易写下来的代理指标（字符串存在、class 存在、DOM `.click()` 后某状态改变），没有验证用户实际经历的事件链——命中、父层接收、Host 执行、可见结果、重新加载与宿主权限。代理指标全绿，真实链路仍然断开。

## 防回归：必须建立的验证层级

1. **模块/渲染层**：`node --check`；`test/client-modules.test.mjs`；`test/panes-render.test.mjs`；`node test/client-build.test.mjs`。
2. **真实交互层（浏览器）**：
   - 用 `Input.dispatchMouseEvent` 真实点击，不先用 DOM `.click()` 当唯一证据；
   - 点前检查目标 `elementFromPoint` 命中；对要操作的 iframe 用真实 sandbox 属性（不能全放开）；
   - 等待实际结果（状态变化、postMessage 数组、`document.fullscreenElement`、落盘文件/index），并记录计算样式（如 `display`、颜色、高度）；
   - 键盘测试用真实 keyDown/keyUp（如 Esc 退出专注/全屏）。
3. **证据与真实宿主差距**：无头 Chrome/Edge fixture 证明代码路径；最终还需用户重启 DSH 后手测（或者由你不中断会话的独立环境重载验证）。

## 两个可直接复用的实战脚本

- 习题拆解真实 iframe：`.dsh-scratch/exercise-parity/prove-scaffold-ui.mjs`（父层记录 act；真实 iframe sandbox；真实鼠标点请求/查看过程/重新生成；17 checks）。结果：`scaffold-ui-report.json`。
- 导图控件真实指针/键盘：`.dsh-scratch/mindmap-parity/prove-controls.mjs`（focus-dark/rail-light，17 checks；Chrome `withPage`；`Page.bringToFront` 后再点，没焦点时 requestFullscreen 会 “not granted”）与 `prove-iframe-fullscreen.mjs`（同源 HTTP iframe + allowfullscreen）。

## 注意

- `node test` 通过不是“验收通过”；测试报告必须区分“Node/夹具已验证”和“待用户重启 DSH 手测”。
- 浏览器交互 fixture 如果只用顶层页面，必须补一个嵌入式 iframe 场景，否则宿主 CSS/iframe权限/弹窗拦截不会暴露。
- 单测里被迫打补丁的“不运行某分支”或 `includes` 断言，要问一句：真实场景下这个分支真的不会触发吗？
