# CB-20 · 构建产物、DSH 契约与发布漂移

- **状态**：历史教训；发布前仍适用；关联 [架构与构建](../features/architecture-build.md) · [CB-07](CB-07-cache-versions-and-reload.md) · [CB-06](CB-06-static-tests-vs-real-host.md)

## 现场

- 代码本地全绿，升级/重启后功能悄悄回退：新 HTML/meta 被仍在运行的旧 Host 写回旧渲染器版本；装完插件运行 `client.js` 还是旧构建。
- 分拆大文件时漏 import/解构，打包过但运行时整页/某工具 `ReferenceError`；旧测试只扫字符串仍绿。
- 新 DSH 版本下工具注册/Agent include/预设结构变化，`pdf_page`/通用只读工具对模型不可见，或 `cordis.patch.yml` 里的 `preset-chat` 副本已过期；修复后其它 Agent 被污染。
- 发布时 npm/GitHub Release/市场条目的版本/资产不一致；v1.7.4 市场 tarball 必须从 GitHub Release 资产取（不能本地另打）；发布说明/`features.md`/`TESTING.md` 仍写旧版本或旧页签。
- WindowsApps Python 被误判“已就绪”，真正剥离环境（无工具包）下翻译/缩略图失败；开发机的 PATH/缓存掩盖缺依赖。

## 根因

1. **多份真相源（版本/缓存/构建）**：`client.js` 是产物；Host 进程启动加载后不热更；HTML/meta 缓存有 renderer version/hash；文档里复制粘贴的“当前版本/页签/测试数”又会过期。任何一处未同步就是“旧界面/旧功能”。
2. **DSH 外部契约不是本地纯函数**：工具注册的 include 结构、Agent preset、workspace/service API、iframe/permission、CSP/lossless JSON 规则由宿主决定且会升级；插件里的静态 mock/老 fixture 不会自动发现变化。
3. **发布手工步骤多**：`ci.md`/`RELEASE.md` 需要逐项回读实际 npm/Release/市场资产；环境/README/CHANGELOG 多处手抄版本；`docs/changes/next.md` 归档时机、版本 tag 等都可能错位。当前仓库无 `.github` CI workflow，全靠人/agent 执行检查。
4. **假绿/代理指标**：只查整文件 `includes`、源码字符串、旧 mock 或过时断言（H16 全屏权限加错组件仍绿）；工具未授予、真实点击不中、Runtime 作用域错误都要真实渲染/宿主测试。

## 规则 / 防回归

- **改完运行**：Host/路由跑 `node --check` + `scripts/arch-snapshot.mjs` + `scripts/check-routes.mjs` + 相关 routes/tests；client 跑 `npm.cmd run build:client` + `test/client-build.test.mjs` + `client-modules` + `panes-render`/`hook-bindings`；改 client/vendor UI 跑 `build:host-ui`，失败停止不绕过。真实 DSH 重载前不改运行中的旧进程、不手改缓存掩盖。
- **升级依赖/DSH 后**：同步 `cordis.patch.yml` preset 副本，检查工具注册 API/Agent include/授权与实际模型可见性（v2.1 已踩过），检查新 API 返回形状/lossless JSON/CSP/iframe权限；用新版本真实 DSH 冒烟（无头解析不能替代），再发版。当前 `engines.dsh >=0.3.0-rc.3` 只是最低线，升级要读 changelog/assistant notes。
- **版本/缓存**：`HTML_RENDERER_VERSION`（当前 28）、`CHAPTER_BANK_RENDERER_VERSION`（当前 9）、`QUIZ_INDEX_VERSION`、store schema 版本、`TRANSLATION_PROMPT_VERSION`/`TRANSLATED_RENDER_REVISION` 各管一层，不混。旧 Host 重载前不打开/不手删生成缓存；升级后确认新 build 写新 meta。
- **发布**（仅 ci/用户明确授权）：按 `docs/ci.md`/`RELEASE.md`/`PREFLIGHT.md` 逐项给命令退出码、版本、sha256、asset URL；市场/Release/npm 用同一构建验证；不改版本号冒充发布；失败不写“已发布”。不把旧 `docs/features.md`（v2.0.0 基线）或 `docs/TESTING.md`（4 页签）当现行手册，以源码/最新 T/README 为准并在交付中指出陈旧。
- **测试真实验证**：改 UI 不要用 `includes` 当点击成功；关键接线用区域切片/真实渲染断言；像 H16 的 wrong-iframe 必须加“正确定位”测试；假 DOM/fixture 要说明未验宿主。每次发现假绿，把假绿案例写进 CB-06/本卡并升级测试。

## 验证/发布前至少检查

- `git status` 干净、改动范围/diff 审过；`docs/changes/next.md`/`docs/todo.md` 已留痕；无个人路径/凭据；
- 全量 test（当前 243，以实际为准）+ 语法 + snapshot/routes + 相关 built assets；`client-build` 的 sha/大小是最新构建；
- 在**重启/新加载**的 DSH（或用户手测）验 UI/工具/语音/iframe 权限；未验证项写清；
- 发布后回读 npm/Release/市场实际版本/资产/页面，不只信本地命令输出；`v1.7.4` 类资产不一致立即停。
