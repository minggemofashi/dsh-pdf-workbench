# CB-02 · 请求按逻辑后「查看生成过程」没反应

- **状态**：代码/夹具已修；**待用户重启 DSH 后真机复测**（H15，commit `2bd685b`）。
- **关联功能卡**：[拆解任务](../features/scaffold-task.md) · [章节习题](../features/exercises.md)

## 现场（已实机复现）

真实 DSH 里打开 c17「习题三」按节页 →「按逻辑」→ 点「请求按逻辑拆解」后，界面立刻显示“正在生成按逻辑拆解…”，按钮变成「查看生成过程」；点它没有任何过程窗。实际没有任何模型调用发生。

## 根因（文件级）

- canonical 按节页由 `chapter-exercise-home.js` 的 `renderChapterSectionHtml` 生成，`pageStem` 故意为 `''`（它没有 legacy `产物/…解答.md`）。
- `exercise-bank-assets.js` 的 `postAct` 只发 `link: String(data.pageStem || '')` → `link:''`。
- `reader.js` `startScaffoldTask` 先用 `artifactScaffoldName(payload.link)` 取 name；为空就 `showNotice('这份习题页没有可写入的文件名')` 并 `return true`。Host `/pdfdesk/exercise-scaffold-task` 从未收到 start，也没有 taskId。
- 但题库脚本在点击时已先把 `state.waiting` 置真并改按钮文字，于是出现“有等待态、没任务”的假象；离开页面后页面重载，等待态消失，看起来像退出打断。
- 第二层根因：Host `writeScaffoldTaskResult` 原只接受真实 Markdown 文件并写 `.scaffold.json`；canonical index 的 scaffold 合并也是 legacy 优先，直接写也会被旧 sidecar 覆盖。

## 修复要点

1. canonical 页 `postAct` 对 scaffold 类动作带 `section=canonicalSectionId`；`address-bridge.js` 只在 scaffold act 上透传合法 `section`。
2. `reader.startScaffoldTask` 的合法目标为 `name !== ''` **或** `section !== ''`；两者都空才报错。POST body 带 `section`。
3. Host 路由 `/pdfdesk/exercise-scaffold-task`：`section` 非空时允许空 `name`；用 `exerciseTargetOf({address,section})` 重算 group 并验证地址属于该 section。
4. `writeScaffoldTaskResult`：canonical 目标直接写 canonical index `scaffolds[address][mode]={steps,origin:'canonical',updatedAt}`；legacy 目标仍先写 `.scaffold.json`，然后同步 canonical index。`exercise-quiz.js` 按 mode 合并，canonical previous 优先于 legacy。
5. 旧产物和 canonical 的缓存版本都升：`HTML_RENDERER_VERSION` 26→27、`CHAPTER_BANK_RENDERER_VERSION` 7→8。旧缓存不会带新目标信息。

## 防回归（必须有）

- `test/chapter-exercise-route.test.mjs`（43 checks）：canonical 空 name + section 启动任务 → done → index 写入 origin=canonical → 按节 HTML 有新步骤和「重新生成」→ legacy 冲突不覆盖 → 重生成替换旧结果 → legacy 仍写 `.scaffold.json`。
- `test/act-bridge.test.mjs`（79 checks）：只给 scaffold 动作保留合法 `section`/布尔 `regenerate`；旧 act 键集合不变。
- 无头 Edge 真实沙箱 iframe + 真鼠标：`.dsh-scratch/exercise-parity/prove-scaffold-ui.mjs` 17/17 PASS，验证发出 `scaffold-steps, section:'s-3', link:''`。

## 未覆盖/边界

- 未调用真实模型；Host 调用由 fake 隐藏会话覆盖。
- DSH 任务表在内存，重启 DSH 会丢在途任务；关对话框/离页不丢由 Host 任务与 `reader` 轮询/`latestFor` 维持。
- 如果将来再加第三类习题页面：不允许 `name='' && section=''`；必须显式提供 Host 可验证的写目标，否则不能进入等待态。
