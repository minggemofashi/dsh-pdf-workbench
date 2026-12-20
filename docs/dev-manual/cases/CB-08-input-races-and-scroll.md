# CB-08 · 真实输入/滚动/竞态测试暴露不了的问题

- **状态**：历史修复（H10 等）；作为测试设计注意点保留。
- **关联：**[阅读器与工作台](../features/reading-workspace.md)

## 现场

- 连续模式切换到某模式后立即滚轮，被旧的“跳转/回填”逻辑拉回原页；报告丢失。旧自动测试直接设 `scrollTop = p4`，跳过了真实 wheel/touch 事件与重试定时器，所以全绿。
- 类似的还有：测试用 `.click()` 绕开命中测试；用 `setTimeout`/固定 sleep 代替等待真实完成状态；用单次消息断言代替任务重开/完成的全流程。

## 根因

- 交互状态机的健壮性在“真实输入、真实时序、用户接管”里；程序性赋值/合成事件不触发同样的竞态、pointer capture、焦点、compositor、滚动链。
- 回归测试写了实现内部假设（例如“scrollTop 改了就应翻页”），没有覆盖用户可见结果（用户滚轮后页面应停在新位置、不得弹回）。

## 防回归规则

1. **交互测试用真实输入**：Chrome DevTools `Input.dispatchMouseEvent`、`Input.dispatchKeyEvent`、`Input.synthesizeScrollGesture` 或真实 wheel/touch/pointer 事件；检查点前 `elementFromPoint` 命中。
2. **等待真实结果而不是时间**：轮询业务状态（消息数/文件写入/任务 done/fullscreenElement），不依赖固定延时；失败时打印状态详情。
3. **测试用户接管**：H10 的 `takeOverContinuousScroll` 在真实 scrollport 的 `wheel/touchstart/pointerdown`（passive）上取消待执行 retry；用户接管后清 `jumpingUntil=0`/`switchingMode=false`。
4. **程序性滚动/回填绝不发布页码**（防回声）；只有用户/显式翻页能改阅读位置。
5. **竞态检查**：连续点击不应重复创建任务；旧回调/旧 taskId 不得覆盖新状态；组件卸载应清理 timer/observer/listener；异步返回要核对 target/taskId 仍匹配。

## 相关测试/证据

- `docs/changes/next.md` H10 条目（连续模式真实输入接管）；`test/` 中对应连续模式/滚动/报告回归（以实际文件名为准）。
- H15 的 `prove-scaffold-ui.mjs` 也按这个原则：真实沙箱 iframe + 真实鼠标点击 + 等待消息/状态变化，而不是在页面里调用 `.click()` 当唯一证据。
- H16 的 `prove-controls.mjs`：真实点击、真实 Esc keyDown/Up；带 `Page.bringToFront` 才符合用户有焦点时的浏览器全屏行为。
