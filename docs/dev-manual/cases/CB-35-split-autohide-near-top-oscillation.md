# CB-35 · 分栏 PDF 下滑时工具栏反复收展；轻微滚动即召回、标签栏过渡冒出滚动条

- **状态**：已修（H56）；**H89 把分栏规则推广到主栏并统一为 `recallHold`（见下），旧“单栏滚轮上滑即时召回”已被 2026-12-23 用户新决定取代**；定向单测 + 无头 Edge 真实分栏夹具通过，**待用户重启 DSH 后真机手测**。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md) · [设置、外壳与环境](../features/settings-environment.md)
- **用户裁决（2026-12-21，后由 2026-12-23 更新）**：旧手册写“向上滚即召回”，用户明确左右分栏要改成“正在滚动的那栏上滑到顶才展开”，当时单栏滚轮上滑即时召回保留；**2026-12-23 用户进一步确认主栏也要对齐分栏：只有真实上滑到逻辑顶才展开（旧“单栏轻上滑即时召回”不再保留）**，H89 已按新口径实现并更新测试/手册。

## 现场

左栏连续 PDF 已下滑；右栏笔记 iframe 既不在最顶、也没有下滑很多（轻微滚了一小段）。此时工具栏收下一次后反复展开/收起，周期约 400ms；下滑本应保持收起。收展期间顶部标签行还短暂出现纵向滚动条。右栏换成 PDF 也一样，只要两栏都越过了 4px 隐藏阈值。

## 根因

- `chrome-autohide.js` 用滚动容器的 `scrollTop > 4` 计算“两栏都已离开顶部”。折叠动画在逐帧补偿时给每栏 `scrollTop` 减去 chrome 高度；只滚了一小段的笔记 iframe 被夹到 `0`。
- 380ms 稳定窗结束后，`away` 重新从补偿后的 `scrollTop` 计算：夹到 0 的栏变成“在顶部”→展开；展开补偿又把该栏的 `scrollTop` 加回阈值以上→再次收起。真实夹具录到 `collapsed` 与 `null` 每约 400ms 交替。
- `.md-workspace-tabrow` / `.md-split-tabs` 只有 `overflow-x:auto`；CSS 把另一轴也计算为 `auto`。展开时高度从 0 动画回原值，中间高度装不下 28px 的页签，于是出现 10px 纵向滚动条（夹具逐帧量到）。
- 右栏笔记是 sandbox iframe，父页听不到它的滚动；`INNER_SCROLL_SCRIPT` 已在顶时再向上滚不会产生 `scroll`，需要单独报告这次意图。

## 修复

- `src/client/app/chrome-autohide.js`：增加 `splitHold`（H56 当时仅分栏）。左右分栏（`.md-workspace-split` 可见）折叠后，布局补偿造成的 `scrollTop` 变化不能自动展开；只有真实滚轮上滑并把该栏滚到逻辑顶部才清 latch；H56 当时单栏保留滚轮上滑即时召回，**H89 已改为 `recallHold` 主栏/分栏同一规则（见下）**。
- 同文件 `stageTopInset()`：连续模式页首书写留白在滚动容器内部，逻辑顶部要减去首个 `.md-reader-plane-pad` 的高度；`stagesAwayNow()`、`onScroll`、顶部判定与滚轮上限使用同一口径。
- `src/client/app/theme.js`：给 `.md-workspace-tabrow`、`.md-split-tabs` 固定 `overflow-y:hidden`，只保留横向滚动，高度过渡期间不再出现纵向滚动条。
- `src/host/html-render.js` 的 `INNER_SCROLL_SCRIPT`：在 iframe 已到顶时收到向上滚轮，主动发给父页一条 `delta:-1, wheel:true` 的召回意图；补偿消息仍由 `quietUntil` 标成 `delta:0`，不会误召回。

## 2026-12-23 H89 更新

- `splitHold` 改为所有布局共用的 `recallHold`；主栏与分栏同一“hidden 后只有当前滚动区的真实上滑到逻辑顶（主栏/分栏 PDF 走滚轮；iframe 内 wheel/touch 由脚本上报；或白纸滚轮上滑）才清 latch”规则，旧“单栏即时召回”删除。折叠期间 hold 固定 away=true，`evaluate`/resize/补偿/滚动条拖拽/程序滚动都不会把已收起状态误展开；顶部热区/标题栏/菜单仍可召回。
- `onWheel` 忽略 Ctrl/Meta/Shift，只认 tracked region/blank（mark 工具 capture 层映射到同 host stage；note 编辑器/右工具条排除）；新增 `scroll-intent.js` 160ms 程序滚动标记 + `lastWheelDirection`，主栏/分栏的 `scrollToPage`、fit/zoom 锚点、模式重置、pad/landing 写入都不再触发召回。iframe 顶部上滑仍由 `pdfdesk-inner-scroll` 上报；`stageTopInset` 逻辑顶口径不变。
- **验证（H89）**：`chrome-autohide` **108**、`zoom-gesture` **83**、`continuous-wheel-bounds` 7、`reader-continuous-scroll` 9、`split-shortcuts` 22、`split-page-memory` 21、`workspace-split` 361、`reader-polish` 52 全 exit 0；真实无头 Edge `probe-main-recall-v2` 7/7（主栏轻上滑保持收起、写顶不展开、到顶真实上滑展开、热区召回）、`probe-split-recall` 6/6、`probe-autohide-paint` maxTimerDeviation 0.4375px；未重启 DSH 手测。详见 [CB-56](CB-56-main-autohide-and-zoom-flash.md)。

## 防回归与验证

- `node test/chrome-autohide.test.mjs` **97/97**：新增分栏保持、逻辑顶部、iframe 向上意图与标签栏 `overflow-y:hidden` 守卫。
- 真实无头 Edge（`.dsh-scratch/probe-split-note-recall.mjs`、`probe-split-recall.mjs`）用真实 `Input.dispatchMouseEvent` 滚轮：左 PDF 下滑 + 右笔记轻微滚动后只收起一次，连续观察保持收起；右笔记滚轮上滑 30px 不召回；继续滚到顶才展开。左 PDF 同样：距顶 30px 上滑不展开，滚到顶才展开。展开过渡 164 个采样帧标签行纵向滚动条计数为 0。
- 单栏回归 `.dsh-scratch/probe-single-recall.mjs` 2/2 当时断言“下滑收起后小上滑仍即时展开”；**该断言已被 H89 新口径取代**（主栏现在与分栏一样轻微上滑不召回，由 `probe-main-recall-v2.mjs` 覆盖）。既有 `h38b-autohide-verify` 3/3、`h38c-scrollbar-check` 通过（滚动条拖拽仍跟手、不折叠）；`client-build` 16、`client-modules` 9、`workspace-split` 361、`arch-snapshot`、`check-routes`、`client.js` 重建及语法检查通过。
- 未重启真实 DSH、未跑全量、未做真机火焰/触控板手测。

## 风险/未覆盖

- 新规则仅改变“已收起后靠上滑召回”：顶部热区、DSH 原生标题栏、打开菜单仍照常展开；拖动滚动条仍只滚动不改 chrome 状态（H43 保留）。H89 后主栏同样只认真实上滑到逻辑顶；程序滚动/补偿/拖滚动条不展开。
- 真机触摸拖动是否能在 iframe 顶部稳定召回仍待手测；父页仍只监听 wheel（`touchmove` 仅 iframe 脚本有），触屏主栏滚动不改变 chrome、隐藏后触屏召回依赖热区/标题栏/菜单；当前脚本仅监听 wheel/touch 已有语义。
