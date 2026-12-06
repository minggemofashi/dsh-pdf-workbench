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

## T-20261206-03 · 产物来由落库 + 产物会话不能新建产物（UI 前置轮）

- 入口：`article_pdf`（`src/host/article-tool.js`，产物会话的硬拦与来由记录）；新存储 `src/host/stores/products.js`（`<库>/.pdfdesk/products/<书>/<章>.json`）；`links` 加 `artifact`（`src/host/stores/links.js`、`src/host/routes/sessions.js`）；`GET /pdfdesk/artifacts` 响应新增 `products`（`src/host/routes/artifacts.js`）；删除产物时清理记录（`src/host/routes/trash.js`）；会话分类（`src/client/features/sessions/{state,index,create,navigation}.js`）。**界面本轮不动**（产物区重排留 T-20261206-04）。
- 原因：产物区一直是目录扫描，只有文件名、没有"谁写的"；`article_pdf` 手里有 `sessionId` 却没有落盘。产物会话（`[书 cNN] <产物名> · <模式>`）只能靠标题分到产物下，且没有任何约束——同样的 `article_pdf` 调用会再写一对新 md+pdf，悄悄多出一个产物。
- 修法：① `article_pdf` 发布成功后写来由记录 `{ stem → sessionId/title/mode/createdAt/updatedAt }`，首次写入者即创建者，后续重写只更新 `updatedAt`；读时只返回仍有文件的 stem，删到最后一个格式时删除记录。② 会话标题带产物名、且该产物仍有文件时，`safeArticleTitle(title)` 必须等于该产物名，否则报错「这个会话只修改产物「X」，不能新建其它产物。新产物不会存进插件的产物区；要新产物，请回到本章另开一个会话」，且不落任何文件；章节会话保持原有自由。③ 产物会话的 seed 从一行「产物：X」扩成四条：两个具体文件路径、只改不建、用户要新产物时如何说明。④ `links` 每条可带 `artifact`（旧链接读时补空、写时只在有值时落字段），截断的长标题也能挂回产物。⑤ 顺带修两个既有分类 bug：带档位的产物会话（`产物 · 答疑·精读（续 2）`）以前解析不出产物；章节会话的「继续」会续到产物会话上——现在按产物隔离。
- 契约：新增库内存储 `.pdfdesk/products/<书>/<章>.json`（`format: 1`，加入 store registry；书改名跟着搬）；`links` schema 加可选 `artifact`（向后兼容，旧文件不迁移）；`POST /pdfdesk/links` 接受 `artifact`；`GET /pdfdesk/artifacts` 响应加 `products`（向后兼容，旧客户端忽略）；`article_pdf` 在产物会话里拒绝新标题（行为收紧，已确认）。用户 2026-12-06 确认：按产出会话实例分组、来由存 `<库>/.pdfdesk/products/`、硬拦 + 提示另开章节会话、本轮先做数据与规则。
- 验证：`node test/products.test.mjs` → 0（26 条：来由读写/创建者保留/路径拒绝/损坏文件/无临时文件/删除后过滤/标题解析含档位/硬拦且不落文件/章节会话仍可新建/links.artifact 旧形状不变）；`node test/session-artifact.test.mjs` → 0（7 条：产物会话只进 byArtifact、不进章节组、截断标题靠链接归位、带档位标题解析）；仓库 `test/*.test.mjs` 49 条全 0；`node test/client-build.test.mjs` → 0（bundle 1686.5 KB）；`node scripts/arch-snapshot.mjs` 无 diff（routes 111 / localStorage 51 / endpoints 96 / locale 未动）、`check-routes.mjs`、`check-client-modules.mjs` → 0；`node --check` 全部 host/client 文件 → 0。
- 风险：需重启 DSH 才生效，本轮未做真机重启验收；硬拦只覆盖 `article_pdf`，DSH 自带写文件工具若可在产物目录写入仍能绕过（绕过的文件没有来由，下一轮 UI 会落在「来源未记录」组）；会话被用户改名后标题不再携带产物名，硬拦与归组都会失效（来由记录仍在）；产物名本身含 `·` 或超过标题 80 字上限时依赖链接兜底；界面仍是旧布局，本轮不要据此判断好不看。
- 用户可见：还没有可见变化（本轮只落数据与规则）；下一轮产物区会按产出会话分组、同名 md+pdf 合成一张卡，届时能看到「由哪个会话产出」。

## T-20261206-04 · 产物区按产出会话重排（界面轮）

- 入口：章节抽屉的「产物」区（`src/client/features/artifacts/artifacts.js` 的 `ChapterArtifacts`）；新的 `⋯` 菜单、产物会话块复用 `SessionGroupMenu`（`src/client/features/sessions/dialogs.js`）；会话索引与加载（`src/client/features/sessions/index.js`、`src/client/app/use-workbench.js`）；locale 与样式（`src/client/shared/locale.js`、`src/client/app/theme.js`）。数据与规则来自 T-20261206-03。
- 原因：旧产物区是"一个文件一行"的平铺列表：同名 md+pdf 占两行、每行十来个可点区域（打开/所在文件夹/转PDF/打印/删除 + 提取/答疑/习题各带 +另起）、只有 PDF 行显示"会话 N"，且看不出一个产物是哪个会话产出的。产物会话的「另起」还是 v1.7.2 之前的老交互（独立 +另起 按钮），与章节面板统一后的 `SessionGroupMenu`（继续/另起/档位）不一致。
- 修法：① 同名 `.md`/`.pdf` 折成一个产物，格式做成可点的 MD/PDF chip，主格式（PDF 优先）走「打开」；计数改为「N 个产物 · M 个文件」。② 产物按产出会话分组：组头是 模式 + 会话标题（可点开）+ 时间；没有来由记录的旧产物统一落在最后一组「来源未记录（旧产物）」。③ 行上只留 `打开` + `⋯`；`⋯` 菜单提供 打开所在文件夹 / 转 PDF / 打印 / 按格式删除（删除 PDF、删除 MD 分开），右键快捷方式保留。④ 每个产物下可展开「产物会话 N」：提取/答疑/习题 三组复用章节面板的 `SessionGroupMenu`（继续 / 另起 / 答疑三档），产物的会话在这里续接、另起；导入行在产物作用域里隐藏。⑤ `buildSessionIndex` 增加 `knownIds`，产出会话已不存在/被归档时组头只显示文字并带提示。⑥ 修一个既有 bug：旧产物区把会话对象直接传给 `openSessionRow`（它要 id），"打开已有产物会话"实际是坏的；现在传 id。
- 契约：无新增接口；`GET /pdfdesk/artifacts` 的 `products` 字段被客户端使用（T-20261206-03 已加）；新增 locale 键 7 个（zh/en 同步，快照 zh 1414 / en 1412）；`SessionGroupMenu` 增加可选 `artifact` 与 `knownIds`（向后的默认值，章节面板行为不变）。用户 2026-12-06 确认：按产出会话实例分组、md+pdf 一张卡、`打开 + ⋯`、按格式删除、复用统一会话菜单。
- 验证：仓库 `test/*.test.mjs` 49 个文件全 0（`products` 26 条、`session-artifact` 8 条含 `knownIds`）；`node test/client-build.test.mjs` → 0（bundle 1695.8 KB）；`arch-snapshot` 已按 `--write` 更新（routes 111 / localStorage 51 / endpoints 96 / locale 1414/1412）；`check-routes` / `check-client-modules` / `check-keys` → 0；`node --check client.js` → 0。静态画廊（真实 CSS + mock 行，1280/1600/1920 × 明暗 6 张 + 菜单展开 2 张）：3 个产出组、4 个产物、无横向溢出，行高 26px，`⋯` 菜单 236×177。
- 风险：需重启 DSH 才做真机验收，本轮只过静态画廊，真实 hover/焦点/长名单滚动未点测；会话服务未就绪时产物会话菜单禁用；旧 `parent__child` 派生文件现在各算一个产物（以前只做缩进排序），历史文件会多几行；产物名过长时名称省略、靠 title 查看全名；「来源未记录」组只在有旧产物时出现。
- 用户可见：产物区按"哪个会话产出的"分组，同名 Markdown/PDF 合成一张卡，只留「打开」和「⋯」；点产出会话的标题能直接回到那个会话；每个产物下的「产物会话」用和上面会话面板一样的「＋ 提取 / ＋ 答疑 / ＋ 习题」菜单续接或另起。

## T-20261206-05 · 习题 PDF 工具链补漏：`build` / `crop` / 缓存键，规范补四处坑

- 入口：`tools/pdfkit.py`（新增 `cmd_crop`、`cmd_build`、`parse_tex_log`、`_tex_hint`、`cache_key` / `load_cache` / `save_cache` / `_path_fingerprint`；改 `default_out`、`cmd_render`、`cmd_text`）；`tools/规范/04_习题PDF格式.md`（§2 命名、§3 表、§4 结构、§6 模板、§7 编译、§7.1 报错对照、§9 自检）、`tools/规范/03_习题解答.md`（第 1、3 步）、`tools/规范/00_共同约定.md`（§5 速查、§6 并发）、`tools/AGENTS.md`（硬规则 6）。
- 原因：一次习题会话复盘暴露四类浪费——① `pdfkit render/text` 缓存只按「文件名词干 + 文件是否存在」判命中：两个会话都把构建文件叫 `handout.pdf` 时互相读到对方的页图与正文，换 dpi/bands 也拿旧图顶（`skipped_existing: [45]` 就是 170 dpi 的图被 400 dpi 请求当成已有）；② 局部放大没有工具，只能现写 PIL 裁六次、按百分比猜坐标；③ 编译要人肉跑两遍 `xelatex` + grep `!` + 数页数，而 `-halt-on-error` 停在报错处时仍会写出残片 PDF（实测：第 1 页已排出 → 留下 1 页残片），看起来正像「内容丢了」；④ 规范没写「控制词后紧跟汉字会拼成不存在的命令」`\quad课本`，也没说长题干框不可断页、多问只用一个 `prf`。
- 修法：① 缓存键 = 源路径 + 大小 + 修改时间 + 参数（dpi/bands/overlap/gray），落 `缓存/<stem>-<路径指纹>/<kind>/.pdfkit-cache.json`（原子写）；键不符才重做，`--force` 强制；换 bands 时顺带删掉上一轮的孤儿页图（`dropped_stale`）；`text` 同样按源文件签名判命中。② 新增 `crop <pdf> --page|--pages --band 0.86-0.94 [--x 0.2-0.8] [--box x0,y0,x1,y1] [--dpi 600]`，一次出条带图；宽于 1600 px 时回 `too_wide`（实测读图侧会把 4961 px 缩到 2000 px，横向不收窄等于白加 dpi）。③ 新增 `build <tex> [--out] [--aux-dir] [--runs 2]`：ASCII 临时名编译（行号与源文件一一对应，规避老发行版的中文命令行路径问题）、两遍 xelatex、日志解析成 `{ok, pages, errors[{line,message,hint}], overfull[], missing_chars[]}`；失败删残片并在 `stale_pdf` 点名旧文件；aux/log 收进 `缓存\pdfbuild\<词干>`（`--aux-dir` 可指定），tex 与 pdf 留在产物目录。④ 日志里的 **`Overfull \vbox` 升级为硬错误**：不可断盒子高过一页时 TeX 不报错、直接把超出部分裁掉（实测 1868pt ≈ 2.5 页内容消失、页数 5→3），这正是「页数不对 / 内容丢了」的真凶；原先只数 `\hbox` 会漏。⑤ 顺带修 `render --out xxx.png`：以前会把 `.png` 当目录建（README 的封面用法是坏的），现在按后缀区分「单页文件 / 目录」，多页或 `--bands>1` 时明确报错。
- 契约：`tools/pdfkit.py` 命令行接口向后兼容（原有子命令与参数不变）。缓存目录布局改变：旧 `缓存\<stem>\pages` 不再命中，会重渲一次（`prune` 可清）；缓存目录里新增隐藏文件 `.pdfkit-cache.json`。不涉及插件 `src/`、路由、locale、存储键。
- 验证（本机实跑，Python 用 `py.cmd` 的 DSH runtime；仓库内无 Python 测试，故按行为逐条验）：模板从 04 §6 抽出 + 45 段长题干 → `build` exit 0、`ok:true`、`pages:5`、`overfull:[]`（规范里的模板真的能编译）；把同文档的 `breakable` 去掉 → exit 1、`errors[0] = Overfull \vbox (1868.5pt too high)`、`partial_pdf_deleted:true`，pypdf 计数可断版 p1 1116 字/5 页 vs 不可断版 p1 79 字、p2 5365 字/3 页（多出 2 页被裁）；`\quad课本的` → exit 1、行号 4、`hint` 命中「读成了 \quad课」且无 PDF 残留；`render` 170→400 dpi 不再 `skipped`、再跑即 `skipped:[1]`、`--bands 2` 得 `dropped_stale:[p0001.png]`、`--force` 重渲；`text` 二次运行 `skipped:[1]`，同名文件复制到别处 → 缓存目录指纹不同（`same-stem-8e4d22aa` ≠ `…-2c1596df`）；`crop` 600 dpi 全宽条 4961×562 且 `too_wide` 命中，`--x 0.18-0.42` 得 1191×562，读图确认取到页顶 ℤ 标题；中文+空格文件名词干（`代数学基础 第二章 习题一 解答.tex`）在 TeX Live 2026 上直接编译通过。
- 风险：本机没有真实书库（`D:\数学书库` 不存在），全部用 `samples\分片\…` 与自造 tex 验证，**未做真实习题页的端到端复跑**；Typst 分支未验证（本机 xelatex 可用）；`dist\` 未重建，下次 `build-dist.ps1` 才带上新 tools；`--aux-dir` 若指向 Windows 保留设备名（如 `aux`）目录打不开，属系统限制，未加特判；`build` 固定跑 2 遍，长文档多花几秒。
- 用户可见：做习题时编译不再需要人肉跑两遍 xelatex、grep `!`、数页数——一条 `build` 返回是否通过、页数、出错**行号**和改法；编译失败不会再拿到一份残片 PDF 去「查内容丢没丢」；同一工作区里两个会话各自叫 `handout.pdf` 也不会互相串页图；读扫描件小字用 `crop` 一条命令出条带图，不用再写 PIL。

## T-20261206-06 · 产物区去按钮壳 + 旧产物自动回溯产出会话

- 入口：章节抽屉「产物」区的行控件与样式（`src/client/features/artifacts/artifacts.js`、`src/client/app/theme.js`）；旧产物回溯（`src/host/trace-products.js`、`src/host/routes/artifacts.js` 的 `POST /pdfdesk/trace-products`、`src/client/app/use-workbench.js`、`src/client/features/env/diagnostics.js`）；来由存储的 `recordProduct` 支持写入文件时间（`src/host/stores/products.js`）。
- 原因：① T-20261206-04 的行控件用了 `KitButton`，而它不在 `nativeOnly` 白名单里，于是渲染成宿主 Button：自带边框、圆角、内边距与居中文字——产物名看起来像一个巨大的输入框，"产物会话"整行也带一圈边框。静态画廊没有复现宿主按钮，所以上一轮截图里看不出来。② 旧产物没有来由记录，全部落在「来源未记录」，无法按会话分组。
- 修法：① 名称、格式 chip、产物会话切换改回原生 `button`；产物行改成单列网格（格式 · 名称 · 大小时间 · 打开 · ⋯），行与行之间只用 1px 发丝线，去掉整块 hover 底色；组与组之间 12px + 发丝线；标题 13/600、组头 12、行名 13；「打开」「⋯」是无边框文字操作；产物会话区用左侧 1px 竖线缩进；section 头加发丝线。② 旧产物回溯：宿主读该章会话日志的 `tool/call` 与 `tool/result`（不看聊天正文），`article_pdf` 的 `title` 记 3 分、出现 `<stem>.pdf/.md` 文件全名记 2 分，取最高分、同分取时间最早的事件；命中的写回 `products` 存储，`createdAt` 用产物文件的 mtime。客户端发现"有产物但无来由"且会话索引已就绪时，每章每次页面访问触发一次回溯，成功后重载列表；最多扫 40 个会话。
- 契约：新增路由 `POST /pdfdesk/trace-products`（同源、POST、需书库；读 `sessionQuery.readSession/readTitle`，不写会话）；新增 client endpoint `trace-products`；架构快照 routes 112 / endpoints 97；`GET /pdfdesk/artifacts` 的 `products` 已在上一轮接入。无新增 localStorage / locale 键。用户 2026-12-06 提出"UI 没有高级感，需要调整"与"旧产物应当尝试追溯会话"。
- 验证：`node test/trace-products.test.mjs` → 0（9 条：article_pdf 标题压过文件名、模式来自会话标题、文件名证据、聊天正文不算证据、无证据保持未知、命中落盘、createdAt 用文件时间、已有记录不重复回溯）；仓库 `test/*.test.mjs` 50 个文件全 0；`products` 26 条、`session-artifact` 8 条；`node test/client-build.test.mjs` → 0（bundle 1699.9 KB）；`arch-snapshot` 按 `--write` 更新并复核通过（routes 112 / localStorage 51 / endpoints 97 / locale 1414·1412）；`check-routes` / `check-client-modules` / `check-keys` / `node --check client.js` → 0。静态画廊（真实 CSS + mock 行）1280/1600/1920 × 明暗 6 张 + 菜单展开 2 张：行高 38px、组 3 个、产物 4 个、无横向溢出；行内不再有输入框状边框。
- 风险：需重启 DSH 做真机验收；回溯只在会话日志仍存在、且工具调用里真的出现文件名时有效——会话归档、日志缺失、产物是手动拷进来的仍留在「来源未记录」；每章每次页面访问只尝试一次（刷新会再试一次）；最多扫 40 个会话，旧章节可能在第 41 个会话之前产出；样式仅过静态画廊，真实 hover/焦点与长名单滚动未点测。
- 用户可见：产物区不再是"一排输入框"，改成发丝线分隔的清单，名称左对齐、时间右对齐、操作收成文字与 `⋯`；旧产物会自动尝试找回产出它的会话，找回后才从「来源未记录」移出去。
