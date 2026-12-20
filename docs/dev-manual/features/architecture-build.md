# 功能卡 · 全项目架构、构建、存储与测试

- **状态**：2026-12-20 当前架构；覆盖 `math-desk` 主插件与同仓可选 bundle。
- **先看入口**：[功能实现路径](../feature-paths.md) · 事故模式：[CB-20 发布/契约漂移](../cases/CB-20-release-build-contract-drift.md)

## 1. 全局架构（先画边界）

```text
DSH Host（Node ESM，index.js）
  ├─ ctx.webServer.register({prefix:'/pdfdesk', handler})   ← 所有 HTTP 路由
  ├─ ctx.provide('pdfdesk', {reading, registerNoteExtension, chapterContext, ...})
  ├─ DSH Agent 工具注册（按 Agent/会话授权；见下）
  ├─ 子进程：Python（PyMuPDF/Pillow/OCR/翻译/排版）、本机 Chromium、Typst
  └─ 读/写：<库>/（分片、整本、产物、封面、.pdfdesk）、~/.dsh/pdfdesk/（全局状态）

DSH 浏览器 / WebView（React）
  ├─ src/client/entry.js → esbuild → client.js（经典脚本构建产物，不手改）
  ├─ app/plugin.js 注册 locale、全局 CSS、sidebar.panellist、main、shell.overlay、contextMenus
  ├─ WorkbenchRoot → ShelfPane / DialogsPane / ReaderPane / GeneralPane
  ├─ 子舞台 iframe：artifact-html、note-html、add-on（思维导图）
  └─ 共享 API：src/client/shared/api.js request() → 同源 /pdfdesk/*
```

- **双半是硬边界**：Host 负责文件/路由/任务/DSH 服务；浏览器通过 `bootstrap` 或 `/pdfdesk/*` 获取数据。Host 访问运行时服务用 `ctx.get('<name>')`，不直接抓未声明 inject 的 `ctx.<service>`。
- **路由装配**：`src/host/routes.js` 建 router；`createNoteRoutes`（notes/exercise/note/general?）、`createArtifactRoutes` 等域工厂注册在 `src/host/routes/*.js`，实际入口 `src/host/routes.js:93,102` 附近。当前 `arch-snapshot` 报 `routes=149`（含内部端点，别当路由文件数）、`zh=en=1830`、`localStorage=54`、`endpoints=125`（2026-12-20 快照）。
- **入口校验**：`requestRejection`（DSH 信任栅栏）→ loopback 检查 → 无书库只放行 `LIBRARY_FREE` 白名单；写接口 `allows`/`isSameOrigin` 校验。无书库也可以启动（bootstrap 返回空载荷）；不伪造默认书库。
- **浏览器入口**：`src/client/app/plugin.js` 注册 locale/全局 CSS/sidebar/main/overlay 等；主界面在 `app/workbench.js`，全局 state 由 `app/use-workbench.js` 和 `features/*` hooks 管理；`PageBoundary` 隔离页面错误。**不再注册右侧 PDF 会话预览**（v2.0.0 退役，右栏归 DSH 自己的文件预览）。
- **可选 bundle**：`packages/math-figure`（数学插图/旧导图/新思维导图，`inject=['tools','pdfdesk']`，需要主插件；不装不影响主流程）；`packages/study-clock`（番茄钟/热力/感悟，经事件与书库协作）。它们通过 `pdfdesk` 服务、`window.__pdfdeskAddonTabs`、postMessage、`registerNoteExtension` 等公开口协作，不 import 主插件内部实现。
- **模块边界**：`client.js` 是组装层不是功能仓库；`src/client/` 是唯一源（`client-build` 校验产物与源一致）；`src/host/` 下按域拆，本手册提到的各功能卡给出入口。

## 2. 六类登记口与受保护契约

| 登记口/契约 | 位置 | 注意 |
| --- | --- | --- |
| 路由 | `src/host/routes/*.js` 注册到 router；`/pdfdesk/*` | 改路由/方法/响应形状要过用户确认、`arch-snapshot`、`check-routes`。`arch-snapshot` 比“路由数”更严格：逐条快照 |
| 存储键 | `src/client/shared/storage-keys.js` + `AGENTS`/`EXTENDING` | `localStorage` 的键/形状不要悄悄改名；旧键要只读回退/迁移；`arch-snapshot` 有清单 |
| 跨包事件 | `src/client/shared/events.js` 等登记 | 事件名是契约；新事件走登记表+测试，不直接 window 乱发 |
| 工具 | `src/host/tools` 注册与 DSH AgentGrantRegistry；当前 9 个工具名（以 `test/tools.test.mjs` 为准） | DSH 的 tools API 可能变（如 `register` 参数/`include` 结构）；授权按 Agent/任务，不在运行前滥用 |
| 设置页签 | `features/settings/tabs.js` 的 `SETTINGS_TABS` | 固定顺序 `reading/library/clock/keys/env/addons/data/ai/about`；无 study-clock 时 clock 隐藏并回落 reading |
| 配图类型/笔记扩展 | `figure-types`、`registerNoteExtension`、`chapterContext` | 新插画/动作走扩展注册，不在宿主硬编码第三方包路径；`math-figure` 不装时入口不出现 |

其他受保护面：`package.json` 的 `exports/engines/dsh`、`cordis.patch.yml`、locale 结构、`/pdfdesk/*` 路由、Host/浏览器共享事件名，以及 `<库>/.pdfdesk/` 和 `~/.dsh/pdfdesk/` 的目录/键/sidecar 形状。**不要**为了修界面改这些；确需改动先列计划得到用户确认。

## 3. 数据存储图与备份口径（当前源码口径）

| 位置/范围 | 内容 | 备份/风险 |
| --- | --- | --- |
| `<库>/分片/<书id>/`、`整本/`、库根 PDF | 教材 PDF | **不进整机迁移包**；换机自己带；删书进 `回收站/` |
| `<库>/产物/<书id>/<章>/` | Markdown/HTML/PDF 产物 + `.html.meta.json`、`.solutions.json`、`.addresses.json`、`.catalog.json`、`.scaffold.json` 等 | 跟库；整机迁移/书库包按白名单搬运；**当前备份白名单是否覆盖所有旧 sidecar 需以 `backup.js` 和测试为准**（已知 `.solutions.json` 可能不在白名单，重要旧解答请自留原件） |
| `<库>/封面/`、`封面/生成/` | 用户封面优先于生成封面 | 迁移包包含封面目录（按 libraries/<id>/covers 归档恢复） |
| `<库>/.pdfdesk/` | `annotations/`、`blanks/`、`questions/`、`bookmarks/`、`notebook/`、`source/`、`translation/`、`cache/`、`exercises/`、`mindmaps/`、`illustrations/`、`concepts/`、`attachments/`、`journal/` 等 | 各域有不同 schema；缓存/派生可重建；笔记/批注/白板/译文通常随库；迁移包/单库导出**覆盖范围不同**（见 [书库与备份](library-import-backup.md)）；不要假设“设置里所有东西都会迁走” |
| `~/.dsh/pdfdesk/` | 插件全局状态：`libraries.json`、`shelves.json`、`state.json`、`pending.json`、`general/`（通用会话注册表/问题、附件默认根）、`note-tasks/` 等 | 会话本体由 DSH 保存；note-task 日志含模型原文仅本机调试/草稿恢复用，不随库备份；通用会话在整机包中有限迁移 |
| `~/.dsh/math-figure/` | 插图工具缓存、Typst toolkit 标记 | 可由规格重建，不是主数据 |
| 浏览器 localStorage | `pdfdesk:*` 偏好/部分阅读状态（如 `mode`, `page`, `shortcuts`, `paper-mode`, `ink-style`, `chrome-auto-hide`, `mindmap-style` 等 54 个键，以 snapshot 为准） | 不是笔记/任务的事实源；旧 localStorage→Host 迁移规则因域而异；清站点数据会丢本机偏好 |

**“整机迁移包 / 单书库导出 / PDF 包”是三套不同通道**：整机迁移包覆盖最广但**不含教材 PDF**；单书库导出/导入向导不完整（不跟随自定义产物/封面/索引路径，不能完整恢复所有笔记/产物/封面），不能当唯一备份；新机器端到端恢复未验证。详见 [书库、导入与备份](library-import-backup.md) 与 `docs/PREFLIGHT.md`。

## 4. 构建、验证、测试层级

```powershell
# 在 math-desk 根目录
node --check client.js
node --check index.js
Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }

npm.cmd run build:client          # src/client/** → client.js（esbuild；禁止手改 client.js）
node test\client-build.test.mjs   # 校验 client.js 与 src 构建一致
npm.cmd run build:host-ui         # src/client/host-ui-entry.js → vendor/host-ui.cjs/.css
node scripts\arch-snapshot.mjs    # 路由/locale/localStorage/端点快照
node scripts\check-routes.mjs     # 域模块名字/工厂注册检查
# 按改动受影响的 test\*.test.mjs 逐个 node 跑（没有统一 npm test / Jest）
# 全量：Get-ChildItem test -Filter *.test.mjs | ForEach-Object { node $_.FullName }
# 发版/验收前：powershell -ExecutionPolicy Bypass -File .\build-dist.ps1
```

- 当前约 **243 个** `test/*.test.mjs`，每个是独立 Node 脚本（自写 `ok()`，失败 exit 1）；不要假设旧文档里的测试数/计数是当前值。
- 四层证据：①纯函数/数据规则；②Host 路由/任务 handler + 临时库/假 LLM/fake Agent；③源码/构建守门（静态字符串、snapshot、module/import 检查）；④真实浏览器/CDP/DSH/模型夹具（多数在仓库外 `.dsh-scratch`，未入库、常注“未真机/未重启/未调模型”）。**第 ④ 层不能由第 ③ 层冒充**。
- 改动对应最少验证：Host 路由/契约 → syntax + `arch-snapshot` + `check-routes` + 相关 handler 测试；存储层 → `test/stores.test.mjs` 等；client → `build:client` + `client-build` + `client-modules` + 相关 UI；生成 HTML JS/CSS → 升 renderer 版本 + 对应缓存测试 + 真浏览器。完整必跑见 `AGENTS.md` §4。
- 开发/真实浏览器：受限沙箱里无头 Edge/Chrome 可能起不来，需 `danger-full-access`；无焦点的 headless 页面 `requestFullscreen()` 会报 “not granted”，先 `Page.bringToFront`/真实焦点操作。

## 5. 发布边界（只做本地改动时）

- **programmer 不升版本、不打 tag、不 push、不发布 npm/Release/市场**；只有用户明确说“发布/发版/更新/推送”才交给 `ci`。本地提交是默认留痕（commit message 说明修复/功能）。
- `docs/changes/next.md` 是待发布批次证据：用户可见变化、入口、根因、契约、验证命令+退出码、风险/未覆盖、CHANGELOG 草稿。ci 发布前整份归档为 `docs/changes/vX.Y.Z.md`；旧归档是历史，不是现行口径。
- 发布前检查 `docs/PREFLIGHT.md`/`ci.md`/`RELEASE.md`；市场/GitHub Release 的资产、版本号、README/CHANGELOG、`client.js`/vendor 构建新鲜度都要回读，不以“命令好像成功”当发布完成。v1.7.4 教训：市场 tarball 必须与 Release 资产一致；v2.0.2 教训：运行中的旧 Host 可能把新 HTML/meta 覆盖回旧 renderer 版本，重启前确认状态。
- 当前仓库没有 `.github` CI workflow；实际发布是人工门禁。历史文档中 `docs/TESTING.md` 仍停在 4 页签、`docs/features.md` 标 v2.0.0，需要更新或注明基线；以源码、测试、最新 `docs/changes/next.md` 为准。

## 6. 跨模块反复事故（详见各 CB 卡）

构建/加载陈旧 → [CB-07](../cases/CB-07-cache-versions-and-reload.md) · 只测静态假绿/运行期作用域 → [CB-06](../cases/CB-06-static-tests-vs-real-host.md) · 重构漏接/旧功能不复用 → [CB-01](../cases/CB-01-rebuild-loses-flow.md) · 旧数据/书身份迁移 → [CB-15](../cases/CB-15-book-identity-and-migrations.md) · 备份漏项/半写 → [CB-16](../cases/CB-16-library-import-backup-gaps.md) · DSH 外部契约/发布漂移 → [CB-20](../cases/CB-20-release-build-contract-drift.md)。每条事故卡都有真实现场、根因、防回归与未覆盖。
