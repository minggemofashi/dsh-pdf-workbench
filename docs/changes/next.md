# 待发布批次（自 v1.7.4 起）

> 本文件记录 v1.7.4 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.7.4.md（2026-12-05，其中前半部分实际发布在 v1.7.3）。

## 附：本批之后仍待做

- 拆卷在真实库的端到端复跑：`--split-volumes` 已能带书签裁剪，但还缺一次「整库 9 本整本 → 逐卷拆章」的完整验收。
- 真 `agentPresets.register` 预设（契约面改动，需用户确认后单独一轮）。
- 市场 PR #21278 合入后，确认上游 `Sync READMEs from data/plugins` 为 success。
- 工作区门禁的真机确认：无工作区点「新建拆分会话」→ 弹选择器 → 取消 → 出现提示。

## T-20261206-01 · 右侧预览 PDF 页面的黑框恢复为浅灰发丝线

- 入口：右栏预览（宿主 `sidebar.right.pane.tab`）的页画布 `.md-side .md-reader-canvas`；改动在 `src/client/app/theme.js`（`.md-root, .md-side` token 块、`.md-reader-canvas` 后置规则），产物 `client.js`。
- 原因：`SidePdfView` 根节点 `.md-side` 由宿主右栏渲染，**不在 `.md-root` 内**，而 `--pdf-*` 只在 `.md-root` 上声明 → 右栏取不到 `--pdf-hairline`；`.md-reader-canvas` 的后置规则 `border-color: var(--pdf-hairline)` 没有 fallback，var 无效时回退到 `currentColor`（浅色 `#0f1115`、深色 `#f2f3f5`），2x DPR 下变成 2 设备像素的实心框。同一页在主阅读器（`.md-root` 内）是浅灰发丝线，故不是 PDF 自带边框；`--pdf-paper-shadow` 同时静默失效（右栏 `box-shadow: none`）。
- 修法：① token 声明改为 `.md-root, .md-side` 共用一条规则（深色 accent 覆盖同步到两个根，并补上两个根都缺的 `--pdf-danger`）；② 样式表里全部裸 `var(--pdf-*)`（221 行 / 291 处）补 `--dsw-*` fallback，canvas 的 `border-color`、`box-shadow` 随之落到 `var(--pdf-hairline, var(--dsw-alias-border-l2))` / `var(--pdf-paper-shadow, none)`；③ 新增 `test/theme-scope.test.mjs` 守住：两根 token 成对、无裸 `var(--pdf-*)`、颜色 fallback 必须指向 `--dsw-*`、canvas 两行规则与深色 accent 覆盖。
- 契约：无。纯 CSS + 一条测试；不改 DOM、React 状态、路由、locale、存储、`package.json` 与 `cordis.patch.yml`。
- 验证：`node test/theme-scope.test.mjs` → 0（7 条）；仓库 `test/*.test.mjs` 45 条全 0；`node --check client.js` / `index.js` / `src/host/**` → 0；`node test/client-build.test.mjs` → 0（bundle 1676.4 KB，与 `src/client` 一致）；`node scripts/arch-snapshot.mjs` / `check-routes.mjs` / `build-host-ui.mjs` → 0；工作区 `check-keys.mjs` / `check-deps.mjs` / `release-guard-test.mjs` → 0。静态画廊（真实 CSS、`.md-side` 置于 `.md-root` 之外，2x）取色：浅色右栏边框 `(15,17,21)` → `(239,239,239)`，与主阅读器逐像素相同；深色 `(242,243,245)` → `(40,41,43)`，与主阅读器相同；1280/1600/1920 × 明暗 6 张，画布 rect 前后完全一致（页面不位移）。
- 风险：客户端 CSS 需重启 DSH 才生效，本轮未做真机重启验收；token 补齐后右栏其它 `--pdf-*` 会真正生效（按下的纸色按钮、叠加/框选/便签、纸面阴影），颜色向主阅读器看齐——这是本次目标，但连续模式、100%/200% 缩放、双语/叠加需真机手测确认。
- 用户可见：右侧预览的 PDF 页面不再有一圈黑框（深色下也不再有白框），改为与主阅读器一致的浅灰发丝线，纸面恢复轻微浮起阴影。

## T-20261206-02 · 关掉的失败提示不再重复弹，错误记进「不重要缓存」

- 入口：阅读器提示条 `.md-reader-note-reveal`（`src/client/features/reader/reader.js`：`dismissNote`、`updateNote`、`rememberFailure`）；设置 → 数据 → 不重要缓存（`src/client/features/settings/dialog.js`：`details.md-settings-notices`）；宿主 `GET/POST /pdfdesk/notices`（`src/host/routes/notices.js`，存储在 `src/host/notices.js`）。
- 原因：提示文字按章存在 `localStorage`（`pdfdesk:translate-note:<书>:<章>`），打开章节时读回；但「关闭」只写进 React state `closedNote`，换章/刷新/重启就丢，旧报错（如「导入标注失败：没有找到标注 sidecar」）每次重开都再弹。
- 修法：① 关闭时把这句话写进同章的 `pdfdesk:note-closed:<书>:<章>`，打开章节时读回，于是关过的提示不再出现；用户再次点失败的操作属于新提示，会清掉这条记忆并照常弹出。② 失败类提示（导入/导出标注、翻译、叠加重建、环境缺失，共 9 处调用点）额外 POST 给宿主，落 `~/.dsh/pdfdesk/notices.json`（`{ format: 1, notices: [...] }`，最近 50 条、新在前、原子写、损坏文件读作空、并发追加串行化）。③ 设置 → 数据 → 不重要缓存里加一个默认收起的 `<details>`「最近错误（N 条）」，列出「时间 · 书 · 章 · 页」+ 原文，带「复制全部」。④「清理不重要缓存」一并删除 `notices.json`，确认框与完成提示都写明（完成提示带「其中 N 条是错误记录」）。
- 契约：新增路由 `GET/POST /pdfdesk/notices`（library-free；POST 同源校验、正文 16 KB 上限、文本截断 500 字）；`POST /pdfdesk/clear-translation-cache` 响应新增 `notices` 计数（向后兼容，旧客户端忽略）；新增 `localStorage` 前缀 `pdfdesk:note-closed:`；新增 locale 键 8 个（zh/en 同步，check-keys 通过）；`test/arch/snapshot.json` 按 `--write` 重写：routes 111、localStorage 51、clientEndpoints 96、locale zh 1407 / en 1405。用户 2026-12-06 明确选择「另存宿主数据目录 notices.json」且「跟不重要缓存一起清」。
- 验证：`node test/notices.test.mjs` → 0（16 条，含并发追加/上限/损坏文件/清理）；`node test/reader-note.test.mjs` → 0（16 条，关闭持久化、新提示不被旧关闭吞、恢复不走 updateNote、9 个失败点带标记）；仓库 `test/*.test.mjs` 47 条全 0；仓库外 `.dsh-scratch/notices-route-test.mjs` 用真实 handler 走 GET/POST/跨站拒绝/405/清缓存连带删除 → 0（8 条）；`node test/client-build.test.mjs` → 0（bundle 1684.2 KB）；`node scripts/arch-snapshot.mjs`、`check-routes.mjs`、`check-client-modules.mjs`、`check-keys.mjs`、`check-deps.mjs`、`host-test.mjs`、`release-guard-test.mjs` → 0。静态画廊（真实 CSS，1280/1600/1920 × 明暗 6 张）：收起态只多一行 summary，展开态行分隔用 1px hairline（浅色 `rgba(0,0,0,.1)`、深色 `rgba(255,255,255,.12)`），摘要 13px，无溢出。
- 风险：需重启 DSH 才生效，本轮未做真机重启验收；记录目前只覆盖阅读器提示条，书库/拆分/批注弹窗的内联报错未纳入（同类可下一轮接）；`notices.json` 不进备份、不参与存储统计（按「不重要」处理）；关闭记忆按章保存，同一章再触发同一错误会重新弹出并追加一条记录——这是有意的（一次动作一次反馈）。
- 用户可见：关掉的失败提示不会再在重开章节后弹回来；失败记录收在 设置 → 数据 → 不重要缓存，可一键复制给 AI 或用于复现，清理缓存时一并删除。
