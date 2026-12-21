# CB-07 · 改了生成物或界面，用户仍看到旧版本

- **状态**：已修并立为规则；涉及多次历史缓存事故。
- **关联功能卡**：[章节习题](../features/exercises.md) · [章节习题](CB-04-dark-theme-missing.md) · [阅读器与工作台](../features/reading-workspace.md)

## 现场

- 旧题库页已经能渲染新按钮，用户打开仍没有按钮（H1 前）。
- H14 修复 dark 后，真实 c17 的 `chapter.html` 已带 dark，但按节 `section-03.html` 仍是旧缓存/旧输出；用户看到的按节页仍浅色。
- H15 改了题库按钮/脚本，若 `CHAPTER_BANK_RENDERER_VERSION` 不升，旧 `sections/*.html`（没有重新生成按钮、没有 section 字段的脚本）会一直服务；`HTML_RENDERER_VERSION` 不升，旧产物 `产物/*.html` 同样保持旧按钮。
- 改 `src/client/` 后不 `build:client`，DSH 刷新仍加载旧 `client.js`；Host 模块只改源文件不重启 DSH，旧进程仍用旧 route/renderer。

## 根因

生成物并不都从源码实时渲染：旧 HTML 有 renderer 版本缓存，章习题有 indexHash+renderer+theme 缓存，浏览器有已构建的 `client.js`，DSH 进程还持有启动时加载的 Host 模块。只改源码/数据而不更新对应版本或重启，旧物会继续被服务，看起来像修复无效。

## 规则

1. **生成 HTML/CSS/JS 改变 → 找到它自己的 renderer version 并 +1**
   - 章节总览/按节生成物：`src/host/chapter-exercise-home.js` 的 `CHAPTER_BANK_RENDERER_VERSION`（H14 6→7，H15 7→8，H24 8→9；H56 14→15，H57 15→16）。
   - 普通产物/旧题库页：`src/host/routes/artifacts.js` 的 `HTML_RENDERER_VERSION`（H15 26→27，H24 27→28）。
   - 同时更新 pin 版本的相关测试（`chapter-exercise-bank`、`artifact-html`、`chrome-autohide`）和 `exercise-bank`/`chapter-exercise-route`。
2. **数据变了靠 hash，不靠手删缓存**：canonical index 的 `chapterQuizHash` 覆盖 questions/answers/meta/scaffolds/theme 等；`chapter-exercise-service.js` 按 `indexHash + theme + renderer + titles` 重建 `chapter.html` 与 `sections/`。旧产物缓存用源/元数据 sidecar stat + renderer。
3. **不手改真实库内的生成缓存**来“修”展示；版本升后，下一次 GET 自动重建。
4. **client 必须 build**：改 `src/client/**` → `npm.cmd run build:client` → `node test/client-build.test.mjs`；改 `src/client/` 或 vendor UI 后按仓库约束 `npm.cmd run build:host-ui`。不要直接改 `client.js` 源码。
5. **Host/DSh 加载**：DSH 进程内存里是启动时加载的 Host 模块与旧客户端资源；用户不重启/重载就看不到新逻辑。交付必须写明“需要重启 DSH”；fixture/无头验证不能冒充重载后的 DSH。
6. **companion 单独看**：`packages/math-figure/**` 有自己的 `client.js` / `ui.html` / `src/mindmap/*`；它的 HTML 是每次路由渲染的，但运行中的宿主 client 和 iframe 权限仍要重启 DSH 才更新。

## 防回归

- `test/client-build.test.mjs` 检查 `client.js` sha 与 src 构建一致；`build:client` 后 SHA-256 写入 `docs/changes/next.md`/`todo.md`。
- `test/artifact-html.test.mjs`、`chrome-autohide.test.mjs` 断言 `HTML_RENDERER_VERSION` 当前值；`chapter-exercise-bank.test.mjs` 断言 `CHAPTER_BANK_RENDERER_VERSION` 当前值。
- 流程：凡是“改完看不到”先查三个版本/构建/重启，再怀疑逻辑。不要先删库缓存。

## 当前基线（2026-12-20 H24 后）

- 当前值（H57 后）：`CHAPTER_BANK_RENDERER_VERSION = 16`；`HTML_RENDERER_VERSION = 36`。
- `client.js` 3,231,656 B，SHA-256 `A1E275586D6DACD65315F15ABFA82116E2C5FC7B5E466161229F6EA96A0EFA31`（H26 构建；后续改动以 `docs/changes/next.md` 最新为准）。
