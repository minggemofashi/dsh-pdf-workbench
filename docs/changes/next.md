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

## T-20261206-07 · 产物标题去粗 + 回溯改成「按未记录产物签名」重试，规范补扫描件/引擎/引号三条

- 入口：`src/client/app/theme.js`（`.md-artifacts-title`）；`src/client/features/artifacts/artifacts.js`（`tracedSignatures` 与那个 `useEffect`）；`tools/规范/03_习题解答.md`（第 1 步）、`tools/规范/04_习题PDF格式.md`（§4 引号、§7 引擎路径）。
- 原因：① 产物标题是 13px/600，同级的「会话」标题是 12px/400，用户明确要求"产物不要加粗"。② 用户报告"追溯原会话没作用：习题三四是新的，仍带旧产物标识"。查下来是两件事叠加：运行中的 DSH 进程在本轮之前就起来了（11:02 的 URL 到现在没变），而 `POST /pdfdesk/trace-products` 是 11:27 才加的路由——宿主的进程内路由表里没有它，客户端 `.catch(() => {})` 把 404 吞了，所以一次都没写成；即便路由在，回溯也是"每章每次页面访问只跑一次"，而习题三/四是在那次访问**之后**才写进产物的，签名不变就不会再试。③ 同一反馈里还有三类返工是规范没写的：扫描件整页读图抄题（8 张图）、抄旧会话里的 `xelatex` 绝对路径、ASCII 双引号在 ctex 里变成两个右引号。
- 修法：① 去掉 `.md-artifacts-title` 的 `font-weight: 600`（字号仍 13px，未动）。② 客户端把 `tracedChapters: Set` 换成 `tracedSignatures: Map<章, 未记录产物签名>`：签名 = 该章当前无来由的 stem 排序后拼接，**集合一变就再跑一次**（新产物写进来、或旧的被补齐都会变），发请求前写入签名以避免渲染循环；成功回调仍重载产物列表。③ 规范：03 第 1 步加「`info` 报 `is_scan` 就先走 `dsfile --purpose text_recognition` 拿文字层，只有带图/公式可疑的页才整页读」；04 §7 加「`xelatex` 用 `where` 现查，不抄别的会话里的 `E:\app\latex\…`」；04 §4 加「中文引号写全角「“…”」，ASCII `"` 会渲染成两个右引号」。
- 契约：无新增路由 / locale / localStorage 键；`client.js` 重建（1700.1 KB）。`trace-products` 路由本身与 `products` 存储不动。
- 验证：`node test/*.test.mjs` 50 个文件全 0；`arch-snapshot` 无 diff（routes 112 / endpoints 97 / locale 1414·1412 / localStorage 51）；`check-routes` → 0；`node --check client.js` / `index.js` → 0；`test/client-build.test.mjs` → 0（sha256 与 `src/client` 一致）；bundle 里已确认 `.md-artifacts-title { font-size: 13px; }`。回溯逻辑本身用真实数据验过：把 143 个会话日志喂给 `traceProducts`，c05 的 5 个产物全部命中（含 11:46/11:47 新写的习题三、四），行的 `at` 取到 1796528864066（= 11:47）。
- 风险：**宿主必须重启**才会加载 `trace-products`（这是"完全没作用"的直接原因，客户端改不了）；不重启的话签名机制只会再发一次注定 404 的请求。抽屉关着时写出的产物，要等下次打开产物区或刷新才会被追溯；每章签名不变就不重试，日志缺失/产物是手动拷进去的仍留在「来源未记录」。产物标题与「会话」标题还差 1px 字号（13 vs 12），本轮只按要求去粗，未统一。
- 用户可见：产物标题不再加粗；重启 DSH 后打开某章的产物区，旧产物会自动找回产出会话（新写的也会，不必刷新页面重来），找回后从「来源未记录」移到对应会话组下。

## T-20261206-08 · 产物回溯真正接通：ChapterRow 少转发一个 prop

- 入口：`src/client/features/env/diagnostics.js`（`BookSheet` 渲染 `ChapterRow` 的 props 字面量）；`test/hook-bindings.test.mjs`（新增一条守门）。
- 原因：T-20261206-07 之后用户重启 DSH 仍"没作用"，且 `.pdfdesk/products` 目录始终没被创建。链路是 `use-workbench`（`onTraceProducts`）→ `BookSheet` → `ChapterRow` → `ChapterArtifacts`，**`BookSheet` 传给了 `ChapterRow` 二十多个 props，唯独漏了 `onTraceProducts`**。`ChapterArtifacts` 里 `typeof props.onTraceProducts !== 'function'` 直接 return，POST 从未发出。这与宿主新旧、路由有无都无关——重启也不会有变化。原有的 `hook-bindings` 守门只查「hook 返回 vs 页面读取」和 paneProps 表面，不查组件之间的 prop 转发，所以没拦住。
- 修法：① `ChapterRow` 的 props 字面量补 `onTraceProducts: props.onTraceProducts`。② `hook-bindings.test.mjs` 加一条：`diagnostics.js` 里必须出现**两处** `onTraceProducts: props.onTraceProducts`（BookSheet→ChapterRow、ChapterRow→ChapterArtifacts），少一处就失败，注释里写明这次的事故。
- 契约：无。`client.js` 重建（1700.1 KB）。
- 验证：`node test/hook-bindings.test.mjs` → 0（33 checks，含新的一条）；仓库 `test/*.test.mjs` 50 个文件全 0；`arch-snapshot` 无 diff；`check-routes` → 0；`node --check client.js` → 0；`test/client-build.test.mjs` → 0。链路已静态核对：`onTraceProducts` 在 `diagnostics.js` 内两跳都转发。
- 风险：仍需重启 DSH 才生效（客户端不热更）；本次没有真机验证「重启后 5 个产物落到会话组下」——需要用户在重启后打开 c05 产物区确认。
- 用户可见：重启后打开某章产物区，"来源未记录"里的旧产物终于会归到产出会话下面；新写出的产物也一样。

## T-20261206-09 · `pdfkit build` 补四项成品体检 + `--book/--chapter` 直接落产物

- 入口：`tools/pdfkit.py`（`check_quotes` / `check_squares` / `check_orphan_headings`、`cmd_build` 的输出与 `--book/--chapter`）；`tools/规范/04_习题PDF格式.md`（§7 命令与检查表、§9 自检）、`tools/规范/00_共同约定.md`（速查）、`tools/AGENTS.md`（硬规则 6）。
- 原因：习题会话的反馈里，"编译与版式检查全是每次手搓"——环境自检、两遍编译、按 04 命名并拷回产物、查 Overfull、数页数、拼版找页底孤儿标题、编完才发现 ASCII 引号被排成两个右引号。`build` 上一轮只做到「编译 + 日志 + 页数 + 删残片」，剩下的四件事仍要人肉。
- 修法：① `check_quotes`：源码里中文上下文的 ASCII `"` → 给行号（ctex 会把它排成两个右引号）。② `check_squares`：`\begin{prf}` 数 vs PDF 文字层 `□` 数。③ `check_orphan_headings`：逐页 `pdftotext -layout`，页尾三行里出现节标题（编号 + 中文短标题）就报页码与「下面还剩几行正文」，硬孤儿与孤行都算。④ 新增 `--book <书> --chapter <NN>`（收 `5` 或 `c05`），默认落点 `产物\<书>\c<NN>\<tex 词干>.pdf`，省掉 Copy-Item；`--out` 仍可覆盖。⑤ 输出新增 `checks` / `blockers` / `deliverable`：`ok` 只表示编译通过，`deliverable` 才是「能交」。⑥ 04 §7 换成 `--book/--chapter` 一条命令，并把四项检查做成表格；§9 自检改成看 `deliverable`，删掉「自己拼版查孤儿标题」。
- 契约：`pdfkit build` 命令行向后兼容（`--out` 不变，新增两个可选参数）；输出新增字段，旧的 `ok` / `errors` / `overfull` 语义不变。不涉及插件 `src/`。
- 验证（本机实跑，TeX Live 2026）：合成用例——带 ASCII 引号的文档 → `deliverable:false`、`checks.quotes.issues[0].line=6`、`squares 2/2` 通过；`\section` 后立刻分页的文档 → `orphan_headings.pages=[{page:1, heading:"1 孤儿标题测试", body_lines_below:0}]`、blocker 报「第 1、2 页」。真实文档——把库里 c05 的习题二/三/四 tex 各编译一遍：4 页 / 7 页 / 9 页，`squares` 2/2、3/3、7/7，`orphan_headings.pages=[]`，`quotes` 0 处，三个都 `deliverable:true`（零误报）。落点：`--book _临时测试书 --chapter 5` → `产物\_临时测试书\c05\quotes.pdf`（测完已删）。
- 风险：孤儿标题是启发式——页尾三行里的「数字开头 + 中文短标题」都算，若文档用带编号的页眉/页脚或正文以 `1 由题意…` 结尾，可能误报（04 模板的页眉是书名起头，实测不误报）；□ 数依赖 PDF 文字层能提取 `□`，若字体缺该字形会同时出现在 `missing_chars`；`blocks` 里没有把「页数不在 3–12」当硬拦（只在 `checks.pages` 标 false），短文档不该被挡。
- 用户可见：一条 `build` 命令给完编译结果、页数、□ 数、页底孤儿标题页码、中文引号行号，不用再拼版图数格子；`--book/--chapter` 直接把 PDF 放进 `产物\<书>\cNN\`。

## T-20261206-10 · 离开插件再回来，面包屑的层级不再丢

- 入口：`src/host/domain/shelf-tree.js`（新增 `chainOfBook`）；`src/client/features/shelf/view.js`（`shelfChainOfBook` 转出）；`src/client/app/use-workbench.js`（`crumbChain` 的回落）；`test/shelf-tree.test.mjs`（6 条新用例）。
- 原因：工作台只把"位置"（view / bookId / activeChapter / 书架展开）写进 `state.json`，**打开的那一层书架 id 没存**。于是：在「数学分析 / 整体数学分析」里点开《卓里奇数分二》→ 点左侧会话离开插件（组件卸载）→ 再回到插件，`writeState` 还原 view=book + bookId，但 `group` 是 `useState(null)`，重新挂载后为空 → `shelfChain(groups, null)` 返回空链 → 面包屑只剩「书库 / 书库名 / 书名」，中间两级的跳转全没了。正常点进去时 `group` 还在内存里，所以看起来一切正常。
- 修法：书页还原时**用书架文档反推所属书架**——`chainOfBook(groups, bookId, hiddenLabel)`：书在隐藏收藏就直接给隐藏层；否则取「包含这本书的最浅一层」书架（深度相同按文档顺序，保证同一本书永远显示同一条链），再沿用 `chainOf` 走父链。`use-workbench` 里 `crumbChain` 改成 `group !== null || book === null ? shelfChain(...) : shelfChainOfBook(...)`。没有改 `state.json` 的 schema（那是受保护的存储结构），也没有新增 localStorage / 路由键。
- 契约：无新增路由 / locale / localStorage / 存储字段；只加了 `shelf-tree.js` 的一个导出函数。`client.js` 重建（1701.7 KB）。
- 验证：`node test/shelf-tree.test.mjs` → 0（68 条，新增 6 条：嵌套书还原整条链、主书架书无链、隐藏收藏下的书带出隐藏层、直接进隐藏收藏、双书架取最浅、坏文档不炸）。**真实数据**：拿 `~/.dsh/pdfdesk/shelves.json` 的 lib-default 跑 `chainOfBook(groups,'卓里奇数分二')` → `["数学分析","整体数学分析"]`，与用户截图里正常状态的面包屑一致；`袁荣常微分方程`（在主书架）→ `[]`，行为不变。仓库 51 个测试文件全 0；`arch-snapshot` 无 diff（routes 112 / endpoints 97 / locale 1414·1412 / localStorage 51）；`check-routes` / `node --check client.js` / `client-build.test.mjs` 全 0；bundle 里确认含 `chainOfBook`。
- 风险：仍是"反推"而不是"记住"——一本书若同时放在两层书架里，还原后显示最浅的那条链（点进去仍然正确，只是回来时的层级可能与离开前不同）；真正根治要在 `state.json` 里加 `group` 字段，那是 schema 变更，需用户点头后再做。需重启 DSH 验证（客户端不热更）。
- 用户可见：点会话离开插件、再点回「PDF 阅读」，面包屑仍然显示「书库 / 书库名 / 数学分析 / 整体数学分析 / 书名」，上一级可以直接点回去。

## T-20261206-11 · 扫描章导航（`pdfkit index`）+ 规范三处不一致 + 小结表列宽，并部署到书库

- 入口：`tools/pdfkit.py`（新增 `cmd_index` / `index_path` / `read_index`、`INDEX_DIR`，argparse 加 `index`）；`tools/规范/03_习题解答.md`（新增「扫描章导航」一节 + 第 1 步指向它）；`tools/规范/00_共同约定.md`（§1 括号例外的适用范围、§2 任务③ 只出 PDF + 交付路径写法、§5 速查加 `index`）；`tools/规范/04_习题PDF格式.md`（§2 `.tex`/`.md` 都可选、§3 小结列宽、§4 小结条目、§6 骨架 `tabularx` 列宽）；`tools/AGENTS.md`（硬规则 1 加扫描件先查索引、规则 3 加括号例外）。部署：`D:\长期文件\数学文件拆分稿\{工具\pdfkit.py, AGENTS.md, 规范\00,03,04}`。
- 原因：习题会话反馈里最费时的一段——扫描章没有文字层，`find`/`text` 都用不了，只能按 4 页一批传图猜位置（这次猜错 3 轮、多花约 12 张页图）；页码偏移（物理页 = 书页 − 110）每次都要翻页眉反推；另外用户踩到三处规范自相矛盾（00/AGENTS 禁 `\[ \]` 但 04 模板整段用 `\[ \]`；04 §2 说产物保留 `.tex` 而 c02 样板没有；00 没说 `.md` 要不要出），以及小结表列宽要试（4.6 → 5.0）才不折行。
- 修法：① `pdfkit index set|get|clear <pdf>`：把「页 → 节/习题」与「物理页 = 书页 + offset」写进 `缓存\_idx\<stem>-<路径指纹>.json`（原子写、按源文件 size/mtime 判 `stale`），`get` 直接回 `map_text` 一行表 + `missing_pages`；同一份 PDF 的索引所有会话共用。② 03 加「扫描章导航」五步：`info` 判 `is_scan` → `pdf_page detail:scan` 每批 8 页扫全章（只看页眉/节标题/习题号，不抄题干）→ 立刻 `index set` → 之后所有会话 `index get` → 定位到页再 `detail:read` 抄题。③ 00 §1 把禁令限定到「提取与对话输出」，并写明 04 模板的 `\[ … \]` 是例外；§2 任务③ 说明默认只出 PDF、`.md` 可选，交付路径用相对写法；00 §5 与 AGENTS 规则 1 各加一行指向索引。④ 04 §2 把 `.tex`/`.md` 标成可选并与 c02 样板对齐；小结表列宽固定 `c / >{\raggedright\arraybackslash}p{5.0cm} / X`（`\raggedright` 是实测加的：`p{}` 两端对齐会把「Dirichlet 核与 Riemann–Lebesgue 引理」拉出巨大空隙）。
- 契约：`pdfkit` 新增一个子命令 `index`（原有子命令不变）；缓存目录新增 `_idx/`；**不改插件 `src/`、路由、locale、localStorage**。部署采用「先暂存、逐项自检、旧文件备份」的方式，覆盖了书库 5 个文件，备份在 `D:\长期文件\数学文件拆分稿\缓存\_deploy-bak\20261206-130707\`。00 的合并保留书库独有的两条改名规则（「改名只改名、不动位置」「改名要保住书架归属」）与书库根路径。
- 验证（本机实跑）：`index set` 在真实分片（卓里奇二 c18，78 页）上写出 `_idx\…-084e63ac.json`，`offset_rule` 显示「物理页 = 书页 - 110」，`index get` 回 `found:true / stale:false / map_text`；同一命令在**书库部署副本**上再跑一次，落点是 `D:\长期文件\数学文件拆分稿\缓存\_idx\`（验证完删掉了这份假数据，避免误导后续会话）。模板改动：抽 04 §6 版式头 + 一张挤的三列小结表编译，`ok:true / deliverable:true / overfull:[]`，`crop` 出图确认 `\raggedright` 后「Dirichlet 核与 / Riemann–Lebesgue 引理」不再被拉开空隙、也不再折三行。`py_compile` → 0；`index --help` 正常。部署后逐文件比对 hash 与暂存一致（5/5 OK）。
- 风险：索引内容是扫描时人工记的表，记错就会指错页——`get` 的 `missing_pages` 能看出漏了哪些页，但看不出写错的标签；`stale` 只按 size/mtime 判断，重切后「大小与时间都没变」的极端情形会漏判（实际很难发生）。`p{5.0cm}` 与 `\raggedright` 是**动了版式数值**，与 c02 样板可能有 1mm 级差异，用户已同意。仍未解决：`pdf_page` 仍不能打开自建 PDF（自检仍走 `build` 数字 + `render` 出图）；`concept_mark` 无更正机制；拆书角色卡的注入来源待复现时查 `pending.json`。
- 用户可见：扫描章第一次进会给全章建一张页表，之后任何会话 `index get` 一行拿到「第几页是习题几」和页码偏移，不用再四页四页传图找；小结表不再出现文字被挤成三行/被拉开空隙；提取与习题的括号规则不再打架。

## T-20261206-12 · 更新前自检：备份覆盖面 + 自带环境能力，落成 programmer 清单

- 入口：新增 `docs/PREFLIGHT.md`（数据面 / 环境面 / 契约面三段 + 一键自查）；`AGENTS.md` §5 文档指针加一行（收到「要更新 / 发版」先过 PREFLIGHT）；`src/host/backup.js` 的 `PLUGIN_STATE_FILES` 补 `typeset.json`。
- 原因：用户要求「检查导入导出的备份功能和插件自带的环境是否足够支持这些新功能」，并明确**不交给 CI**，而是 programmer 在收到更新指令时自查——机器分不清「有意不备份」和「忘了备份」。审下来的实情：① 库级数据（标注/白纸/提问/概念/附件，以及 T-20261206-03 新增的 `products/` 产物来由）随 `.pdfdesk/` 整体复制，两条通路都覆盖；② `notices.json`（最近错误）与 localStorage 的「关掉的提示」按设计不进备份；③ **`typeset.json`（排版引擎偏好）此前不在白名单，迁移后引擎回落默认**，而习题 PDF 的编译链路依赖这个设置；④ 自带环境只有便携 CPython 3.12 + PyMuPDF + Pillow 与 Typst，**没有 poppler、没有 TeX**，所以 `text/find/render/sheet/crop/build` 在纯自带环境的机器上跑不起来，`info/index` 与插件内 `pdf_page` 可以。
- 修法：① `typeset.json` 进 `PLUGIN_STATE_FILES`（导入侧按 `plugin-state/*` 通用映射回 `dataDir`，无需改导入）；② 新建 `docs/PREFLIGHT.md`：给出两条备份通路各自覆盖什么、当前覆盖情况表（含「有意不备份」的清单与理由）、环境依赖表（哪个命令要 poppler / 要 TeX、自带环境有没有）、契约面三问（schema / 快照 / 工具 schema 向后兼容），以及 30 秒自查命令；③ `AGENTS.md` §5 加指针，把「收到更新指令先过一遍」写进流程。
- 契约：`PLUGIN_STATE_FILES` 多一个文件（备份包多一项，导入向后兼容：旧包没有该项就跳过）。无路由 / locale / localStorage 变化；`arch-snapshot` 无 diff。
- 验证：**真实导出跑通** —— 用 `exportLibrary` 对真实库（`D:\长期文件\数学文件拆分稿`）执行一次，得到 68 个条目 / 1,085,251 字节，`included.libraryData=true`，zip 里确有 `.pdfdesk/products/{代数学基础/c02,c04; 袁荣常微分方程/c05; 卓里奇数分二/c18}.json`。**顺带确认 T-20261206-07/08 的追溯在生产里生效**：`袁荣常微分方程/c05.json` 现有 5 条来由（含 11:46/11:47 写的习题三、四，`at` 与文件时间对得上）——此前该目录根本不存在。`node test/*.test.mjs` 50 个文件全 0；`arch-snapshot` 无 diff（routes 112 / endpoints 97 / locale 1414·1412 / localStorage 51）；`node --check index.js` → 0。
- 风险：备份覆盖面是**读代码 + 真实导出**验的，没在「另一台机器导入」侧走一遍（导入只做通用路径映射，风险低）；`typeset.json` 加入白名单后，旧备份不含它，导入后引擎仍回落默认——这是备份格式的既有限制，不修。环境缺口本轮只**记录**，未修：`crop/render/text/find` 在无 poppler 的机器上仍报错；`build` 仍必须有 xelatex（04 §7/§8 已有「停或换 Typst」的分支）。
- 用户可见：暂时无界面变化。下一次发版前，programmer 会先按 `docs/PREFLIGHT.md` 说清「这轮新加的数据进不进备份、新命令在只装了插件的机器上跑不跑得起来」，再交 ci。

## T-20261206-13 · `pdf_page` 可以看库内的任意 PDF（核对自建产物）

- 入口：`src/host/page-tool.js`（新增 `resolveLibraryPdf`、`execute` 的 `path` 分支、参数 `path`、`render` 的标题拼接）；新增 `test/page-tool-path.test.mjs`。
- 原因：习题会话要看**自己刚生成的** PDF（习题解答的版式、页数、□），但 `pdf_page` 只认本会话的章节 PDF，只能 `pdfkit render` 到缓存再 `read_image`，多一步且缓存容易和别的书混。
- 修法：`pdf_page` 增加**可选** `path`；给了就按路径取 PDF，不给仍是本章 PDF。栅栏是书库根：相对路径按书库根拼接，两侧都走 `realpath` 再比较前缀，`..`、符号链接、junction 都爬不出去；只接受存在的 `.pdf`。输出里 `book` = 文件名、`code` = 空串，`render` 在 `code` 为空时不再拼一个多余的 ` · `。
- 契约：工具入参新增可选字段（旧调用完全不变）；输出 schema 未改，`code` 允许空串。
- 验证：`node test/page-tool-path.test.mjs` → 0（8 条：库内相对/绝对路径、`..` 越界、库外绝对路径、非 PDF、不存在、空串、书库根不可用）；仓库 `test/*.test.mjs` 51 个文件全 0；`arch-snapshot` 无 diff；`node --check client.js / index.js / src/host/page-tool.js` → 0。
- 风险：**宿主重启后才生效**（工具在 Host 侧注册）；`path` 只放行书库目录内的 PDF，产物在 `产物/` 下够用，但用户如果想看桌面上的文件会被拒（有意）。重启后需手测一次真机：章节会话里 `pdf_page({ path: "产物/…/习题三 解答.pdf", pages: "1" })`。
- 用户可见：习题会话里可以一条 `pdf_page` 直接看刚生成的解答 PDF，不用先渲到缓存再读图。

## T-20261206-14 · `concept_mark` 支持撤销 + `pdfkit` 去掉 poppler 硬依赖

- 入口：`src/host/stores/concepts.js`（新增 `unmarkConcepts`）；`src/host/concept-tool.js`（`forget` 参数、`forgotten` 输出、`render` 与描述）；`test/concepts.test.mjs`（+7 条，共 39）；`tools/pdfkit.py`（`have` / `_fitz` / `render_page_image` / `_text_with_fitz` / `_pdf_pages_text`，改造 `cmd_text` / `cmd_render` / `cmd_sheet` / `cmd_crop` / `build` 的两个文字检查）；`docs/PREFLIGHT.md`、`tools/规范/00_共同约定.md` 的环境说明。
- 原因：① 概念画像只能加不能改——用户把「最小公倍式」错标进去后，唯一的补救是再标一个，错词永久留在里面。② 插件「阅读工具包」只装便携 CPython + PyMuPDF + Pillow，**不含 poppler**；而 `text/find/render/sheet/crop` 之前都是 `need("pdftoppm")` / `need("pdftotext")` 硬退出，纯插件环境跑不了扫描章那一整套（`docs/PREFLIGHT.md` 里记为已知缺口）。
- 修法：① `unmarkConcepts(libraryDir, book, names)` 按 `cleanName` + `nameKey` 归一后删除并原子落盘，返回真正删掉的名字；`concept_mark` 增加可选 `forget: string[]`，`concepts` 改为可选（运行时要求至少给一个），两者可同时给（删错的 + 记对的），输出新增 `forgotten`，`render` 在撤销时输出「已撤销：…」。② `pdfkit` 增加 `render_page_image()`：有 `pdftoppm` 走原路径，没有就用 PyMuPDF 按 dpi 栅格化；`whole_text()` / `cmd_text` 在无 `pdftotext` 时用 PyMuPDF 取字并按页切；`build` 的 □ 数与页底孤儿标题检查改走共享的 `_pdf_pages_text()`，有 poppler 用 `-layout`、没有用 PyMuPDF。`build` 仍必须有 `xelatex`（04 §7/§8 的分支不变）。
- 契约：`concept_mark` 的入参 `concepts` 由必填变可选、新增可选 `forget`；输出新增 `forgotten`（required，恒为数组）。旧调用完全兼容（旧客户端不发 `forget`，拿到空数组）。`pdfkit` 命令行接口无变化。
- 验证：`node test/concepts.test.mjs` → 0（39 条，含删除、大小写/空格归一命中、删不存在的名字是 no-op、空列表不改动、非法书 id）；仓库 `test/*.test.mjs` 51 个文件全 0；`arch-snapshot` 无 diff；`node --check` 相关文件 → 0。**无 poppler 实测**（把 PATH 缩到只剩 System32，`shutil.which('pdftoppm'/'pdftotext')` 均为 None）：`info`（median 656 字）、`text --force`（导出真实正文）、`find`（命中 p.1）、`render --force --bands 2`（出 2 张 993×744）、`sheet`、`crop` 全部通过；`crop` 与 poppler 版的输出尺寸完全一致（2481×281）；`build` 的 `check_squares` 在两种后端都得 2/2、`check_orphan_headings` 均无孤儿。
- 风险：PyMuPDF 与 poppler 的栅格化有细微差别（字体 hinting/抗锯齿），版面与页数一致但像素不完全相同——`crop` 读小字够用，逐像素比对时以 poppler 版为准。`build` 仍必须有 TeX（TinyTeX 也行，检查不再依赖 poppler）。无宿主/客户端代码改动，不需重启；但**书库 `工具\pdfkit.py` 与 `规范\00` 需要重新部署**（本轮已同步）。
- 用户可见：概念标错可以直接让模型「撤销这条」，画像里不再留错词；只装了插件、没装 poppler 的机器也能跑扫描章定位、取文字、渲页与局部放大。

## T-20261206-15 · 章节新会话不再把拆书提示词一起吃掉（方案 A）

- 入口：`src/client/features/sessions/create.js` 的 `createSession`（`reuseId` / `base` 提到外层；`paths` + 章节种子的构建提前到「写归属」之前；新增草稿探针；`prefill` 加 `seeded` 守卫）。`client.js` 重建（1702.4 KB）。
- 原因：用户在一次习题会话里发现开头被塞了「你是本库的拆书员」的角色卡，与「解答习题二」冲突。根因：拆书工具（`features/sessions/panel.js` 的 `startSplitSession`）是把 `splitPrompt` 以**输入框草稿**放进一条新建的空白会话；章节「新会话」会**复用工作区的空白会话**（`findReusableBlank`），而它对拆书会话的唯一排除是 `storedSplitSessionIds()`——**只读 localStorage 指针**，指针缺失（清过存储、换浏览器、`clearStoredSplitSession` 主动清）时就会把带草稿的空白当成可复用的，随后 `beginPrefill(sessionId, draft)`（append）把章节种子追加在拆书卡后面，模型同时看到两份互相矛盾的指令。
- 修法（方案 A）：把章节种子的构建提到写入 links/pending/title **之前**；当这次用的是一条复用来的空白（`reuseId !== null && sessionId === reuseId`）时，先用 `beginPrefill(sessionId, draft, 'keep')` 探一次——`keep` 在已有草稿时不覆盖并返回 `preserved`：
  - `applied`：空白是空的，种子已落进草稿，记 `seeded = true`，后面不再追加；
  - `preserved`：这条空白里有别人写的东西（拆书卡，或用户自己没发出去的草稿）→ **不动它**，`createSessionId(base)` 另开一条真的新会话；
  - 抛错或 `blocked`/`unavailable`：退回原行为（后面照常 append）。
  任何异常都被 `try/catch` 兜住，最坏情况与改动前完全一致。
- 契约：无新增路由 / locale / localStorage 键；会话创建的外部行为不变（成功的调用照旧返回 sessionId、照旧写 links/pending、照旧提示）。新增的只是「复用前先确认草稿为空」这一条内部判定。
- 验证：`node test/client-modules.test.mjs` → 0（9）；`node test/hook-bindings.test.mjs` → 0（33）；`node test/client-build.test.mjs` → 0（bundle 1702.4 KB，与 `src/client` 一致）；`arch-snapshot` 无 diff；`node --check client.js` → 0；仓库 `test/*.test.mjs` 51 个文件全 0。代码结构已人工复核：`if (sessionId === '')` 之后依次是 paths/种子 → 探针 → tier/links/pending → prefill，`else` 分支的闭合位置正确（第一版切块把 `else` 的 `}` 留在了原位，`node --check` 不报但会把归属写入吞进 `else`，已修正）。
- 风险：**这条只在真机上才能验**，且是每次建会话都走的热路径——重启后请至少点一次「习题（新会话）」，确认会话正常建立、种子在输入框里、且没有被拆书卡污染；再点一次「拆书」确认拆书会话本身仍然带提示词。若出现异常，`create.js` 的改动集中在 `createSession` 内，回滚只需还原这一个文件的这一段。
- 用户可见：拆过书之后再去建章节会话，不会再把「你是拆书员」当成本章的提示词；那条拆书会话仍原样留在侧栏。

## T-20261206-23 · LaTeX 定位落文档：安装包不含 TeX，没 TeX 也能用，TeX 只提升质量

- 入口：`docs/PREFLIGHT.md`（§2 环境面新增「TeX 的定位」段）；`tools/规范/04_习题PDF格式.md`（§7 编译在引擎表后新增「没有 TeX 也能用」段）。
- 原因：用户 2026-12-06 明确「环境里需要 latex 的部分本来就是高级功能，没必要加在一键安装包里，安装包保证的是没有 latex 也可以使用，latex 的输出质量高」。PREFLIGHT 原来只写「TeX 不在自带环境」、04 只写「缺 TeX 时按引擎设置停或换 Typst」，都没有把「没有 TeX 也能用」写成产品承诺，容易被下一个会话读成「必须装 TeX」。
- 改法：纯文档两处。明确「一键安装包不装 TeX、也不承诺装；默认『自动』在没有 `xelatex` 时走 Typst（04 §8），整条链路可用；只有手动选『LaTeX』且本机没有 `xelatex` 时才按 04 §7 停下来说明」。不改代码、不改命令、不改 `build` 的依赖判定。
- 契约：无（无路由 / locale / localStorage / 存储 schema 变化）。
- 验证：文档 only，未跑构建；人工核对引用（`04 §8`、`05_导读.md`）存在，两处口径与 04 §7 引擎表不冲突（「`build` 必须有 TeX」只针对 LaTeX 档）。`git diff --stat` 只含这两个文档。
- 风险：无代码风险；书库安装副本 `<库根>\工具\规范\04_习题PDF格式.md` 未同步（本项只改仓库文档，部署时随 04 一起同步）；若 04 后续改版调整引擎表，这段需要跟着改。
- 用户可见：没有界面变化；文档层面把「没装 TeX 也能做习题/导读」写清楚，TeX 不再被当成使用前提。

## T-20261206-24 · 建共享前缀时给进度弹窗（转圈 + 文案），并修掉 12 秒超时的静默回退

- 入口：`src/client/app/use-workbench.js`（`prefixWait` 页状态 + `paneProps`）；`src/client/features/sessions/create.js`（`createSession` 里 350ms 延迟显示、`finally` 关闭）；`src/client/app/panes/dialogs.js`（`KitModal` 内联渲染）；`src/client/shared/locale.js`（zh/en 各 2 键）；`src/client/app/theme.js`（3 条 CSS）；`src/client/features/sessions/index.js`（`base-session` 请求预算 12s → 120s）。
- 原因：用户 2026-12-06 要求「第一次新建会话需要建主会话作为前缀…这个过程要有提示，比如：正在等待建立本章会话前缀（提示：每一章的会话功能只需要建立一次，可以帮助省钱）；然后来个经典的转圈」。原实现只有章节行上的「正在新建…」，而建前缀要模型通读整章（十几秒），看起来就是干等。排查时另发现一个真 bug：`request()` 默认预算 12 秒，`base-session` 超时后客户端 abort、`create.js` 静默回退普通会话，而宿主可能已把前缀建好——用户会看到「等半天，最后没有共享前缀」；弹窗也会在中途凭空消失。
- 改法：① 页状态 `prefixWait`，`createSession` 在调用 `ensureSharedBranch` 前起 350ms 计时（命中缓存不闪框），成功/失败/异常都在 `finally` 清计时并关弹窗；② `DialogsPane` 用现成 `KitModal` 渲染，`role="status"` + `aria-live="polite"`，18px 环形转圈复用现成 `@keyframes md-desk-spin`，不加 `onClose`（等待不可取消）；③ 3 条 CSS 只用 `--pdf-*`（accent/text-sub），标题走 `KitModal` 的 15–16px 档，正文 12px；④ `base-session` 单独给 120000ms 预算（仓库既有长任务先例：split 60s、duplicates 180s），不再被默认 12s 截断。
- 契约：无新增路由 / localStorage；新增 locale 键 `prefixWaitTitle` / `prefixWaitHint`（zh/en 同步），`test/arch/snapshot.json` 已 `--write`（locale zh 1414→1416 / en 1412→1414；routes 112 / localStorage 51 / endpoints 97 不变）。`client.js` 重建（1704.1 KB），未手改。
- 验证：`npm run build:client` → 0（1704.1 KB）；`node --check client.js` 与 6 个改动模块 → 0；`node test/client-build.test.mjs` → 0（16 checks）；`node scripts/arch-snapshot.mjs --write` 后再跑 → 0；`node scripts/check-routes.mjs` 未涉及；`.dsh-scratch/check-keys.mjs` → missing zh: none / missing en: none；`check-deps.mjs` → 0（7 declarations）；`node test/client-modules.test.mjs` / `hook-bindings.test.mjs` / `panes-render.test.mjs` / `overlay-placement.test.mjs` → 0；仓库 `test/*.test.mjs` 51 个文件 0 失败；`npm run build:host-ui` → 0（151713 bytes cjs / 18804 bytes css，因沙箱禁止子进程 EPERM，本次用一次更宽权限重跑）。
- 风险：**需重启 DSH 才能看到**；真机未验（本会话没重启）。弹窗只在 `createSession` 这一段生效，`navigation.js` 的 `resumeOrCreate` 走同一个 `creatingRef` 守卫但不经过 `prefixWait`——若从「继续/刷新后恢复」路径建前缀，仍只有行内状态（不在本需求口径内，记录待下一轮）。120s 若仍不够（超长章节 + 慢模型），会按普通失败回退，不再静默超时。
- 用户可见：第一次为某章点「答疑/习题/通读」时，若共享前缀还没建好，会弹出「正在等待建立本章会话前缀」的模态框、带转圈和「每一章的会话功能只需要建立一次，可以帮助省钱」；建好后自动关闭并进入会话。前缀已存在的章不闪框。之前「等十几秒后悄悄变成普通会话」的问题一并消失。

## T-20261206-20 / 21 · 覆盖翻译（整页译文盖住原文）+ 翻译入口重组

- 入口：`src/client/features/reader/reader.js`（新增 `cover` 态与唯一写入口 `setTranslationMode`；`stageDoc/stagePage/stageCount`；工具条改成 `KitSelect`；页数提示与翻页夹取）；`src/client/features/reader/side.js`（右栏本地 `cover` + `docVariant`，只加两项下拉，原框选按钮位置/行为不动）；`src/client/features/reader/chrome.js`（框选工具显示名跟 `translateBox`）；`src/client/shared/locale.js`（zh/en 各 +5 键）；`test/arch/snapshot.json`。
- 原因：用户 2026-12-06 明确「现在的叠加模式局限性还是有点强，应当增加一个单纯的覆盖模式按钮…点击直接在 PDF 上覆盖原本双语的 PDF，只需要考虑页码，在主栏和右栏 PDF 都应该加」，并把入口改成「打开翻译」下分「框选翻译 / 覆盖翻译」，双语一并统筹；右栏只提供框选/覆盖两项。
- 改法：① 覆盖翻译**不新建文档通道**：复用叠加/双语已经在用的 `dualDoc`（`chapterPdfUrl(..., { variant: 'translated' })`），把主舞台改画 `stageDoc/stagePage/stageCount`，原 `reader.variant` 不动（它是「打开哪份文件」的身份，运行时改不会重载）。② 三种翻译视图互斥由**唯一写入口** `setTranslationMode('box'|'cover'|'dual'|'off')` 保证；切到覆盖时清 `dualDoc` 再按需加载；再选同一项＝关闭（2026-12-06 第二轮反馈后改为：只有框选强制单页；覆盖/双语保持当前模式与缩放，也不再自动 refit）。③ 覆盖只按页码对齐：`coverPage = min(reader.page, coverCount)`，`reader.page` 不被改写；译文页数与原页不一致时复用既有 `overlayReflow` 提示，不新增兜底；翻页/页码上限按 `stageCount` 夹取。④ 主栏工具条把「双语」「叠加」两个按钮换成一个 `KitSelect`（打开翻译 → 框选翻译/覆盖翻译/双语对照），复用导出菜单同款控件与样式，未加新 CSS；右栏在同位置加两项下拉（框选翻译/覆盖翻译），原图标按钮保留，仅显示名改为「框选翻译」。⑤ 覆盖是纯前端显示，导出/打印路径未改，天然不导出。
- 契约：无新增 `/pdfdesk/*` 路由、无 localStorage 键；新增 locale 键 `translateMenu/translateMenuHint/translateBox/translateCover/translateDual`（zh/en 同步）；`test/arch/snapshot.json` 已 `--write`（第二轮反馈后 locale zh 1423 / en 1421；routes 112 / localStorage 51 / endpoints 97 不变）。`client.js` 重建（1707.7 KB），未手改。
- 验证：`node --check` 三个改动模块与 `client.js` → 0；`npm run build:client` → 0（1707.7 KB）；`node test/client-build.test.mjs` → 0（16 checks）；`node scripts/arch-snapshot.mjs --write` 后再跑 → 0；`check-routes.mjs` → 0；`check-keys.mjs` → missing zh/en: none；`check-deps.mjs` → 0；`node test/client-modules.test.mjs` / `hook-bindings.test.mjs` / `panes-render.test.mjs` / `overlay-placement.test.mjs` / `theme-scope.test.mjs` → 0；仓库 `test/*.test.mjs` 51 个文件 0 失败；`npm run build:host-ui` → 0（151713 / 18804 bytes）。
- 风险：**需重启 DSH** 才能看到，真机未验。① 覆盖态下标注/疑问仍按页内百分比画在译文页上，译文页边距不同会错位——本轮未改只读（记录待下一轮，若用户要求再收）。② 覆盖不落盘：重开章节回到原模式（`TRANSLATE_AUTO_OVERLAY` 仍可能自动开框选）；③ 右栏覆盖是本端状态，不与主栏同步（`VIEW_PUBLISHED` 未加字段，遵守「不擅加共享态」）；④ 覆盖/双语保持当前阅读模式与缩放（第二轮反馈后改；框选仍沿用旧行为强制单页）；⑤ 译文页数少于原文时最后一页之后会被夹住并给提示；⑥ 工具条按钮集合净减 1（用户明确要求重组，非顺带改动）。
- 用户可见：工具条上原来的「双语」「叠加」两个按钮变成一个「打开翻译」下拉；主栏可选「框选翻译 / 覆盖翻译 / 双语对照」，右栏可选「框选翻译 / 覆盖翻译」。选「覆盖翻译」后整页译文盖住原文、页码保持不变，再选一次关闭；没有译文时会走原来的「先翻译」询问。

## T-20261206-26 · 翻译入口第二轮反馈：菜单不再右下角弹、不动机缩放、译文行显示语言

- 入口：`src/client/shared/kit.js`（`KitSelect` 新增可选 `local`）；`src/client/features/reader/reader.js`（翻译菜单/语言选择器改用本地菜单；取消覆盖自动 refit；覆盖/双语不再强制单页）；`src/client/features/reader/side.js`（右栏下拉同样本地菜单）；`src/client/features/env/diagnostics.js`（译文行改状态文案）；`src/client/shared/locale.js`（`langZh` 改「简体中文」、`translateFor` 改「翻译语言」、新增 `translatedExists` / `translatedExistsUnknown`）；`src/host/translate-job.js`（成功时写 `translation-target.json`）；`src/host/routes/translation.js`（`translated-info` 返回 `target`；缓存清理保留该 sidecar）。
- 原因：用户 2026-12-06 第二轮反馈——① 「点击打开翻译后会在右下角跳一个弹窗」：新下拉走的是宿主 `Menu` 的 portal，`anchor()` 定位在阅读器容器里没有生效，面板落到视口右下；② 「会改变当前缩放大小」：覆盖模式此前切单页并在译文加载后自动 `onFit`，把用户当前缩放改掉；③ 「这里的译文其实就可以去掉了，显示应一个（已有xx（语言名）译文即可）」：章节行原来直接显示 `*_translated.pdf` 文件名；④ 「选语言功能也应该选语言」：语言选择器显示「中文/English」且无“语言”语义。
- 改法：① `KitSelect` 加 `local: true`，跳过宿主 Menu、用插件自己的 `.md-kit-select-menu`（绝对定位于按钮下方，样式相同）；主栏翻译菜单、语言选择器、右栏翻译下拉都显式传 `local`；导出/其它既有下拉不动。② 覆盖模式不再调 `onFit`；`setTranslationMode` 只在「框选」时沿用旧的强制单页，覆盖与双语保持当前阅读模式与缩放。③ 以后一次翻译成功时在章节缓存目录写 `translation-target.json`（`{format:1,target,updatedAt}`），`translated-info` 优先读它，旧译文回退扫描 `translate-jobs` 里该章最新 `done` 任务的 `target`；缓存清理把该文件与 `page-*.md` 一起保留。章节行的译文值改为「已有简体中文译文 / 已有 English 译文」，取不到语言时显示「已有译文」；打开/删除按钮不变。④ `langZh` 中文名改「简体中文」（en 为 Simplified Chinese），选择器 label 改「翻译语言」。
- 契约：`translated-info` 响应新增可选 `target`（`''`/`zh`/`en`，旧客户端忽略，向后兼容）；新增缓存 sidecar `translation-target.json`（属于可清理缓存目录，但清理时与逐页译文一起保留）；无新增路由 / localStorage；新增 locale 键 2 个（zh/en 同步），`test/arch/snapshot.json` 已 `--write`（locale zh 1423 / en 1421）。`client.js` 重建（1707.7 KB）。
- 验证：`node --check` 全部改动文件与 `client.js` → 0；`npm run build:client` → 0（1707.7 KB）；`node test/client-build.test.mjs` → 0（16 checks）；`node scripts/arch-snapshot.mjs --write` 后再跑 → 0；仓库 `test/*.test.mjs` 51 个文件 0 失败；`check-keys` → missing zh/en: none；`check-deps` → 0；`npm run build:host-ui` → 0（151713 / 18804 bytes）。真机未验（Host 改动需重启 DSH）。
- 风险：① 旧译文的语言依赖 `translate-jobs` 记录；若此前做过「清理不重要缓存」，旧任务已被删且没有 sidecar，会显示「已有译文」而不是具体语言，重新翻译一次即恢复。② `local` 菜单是插件自己的定位，阅读器工具条换行（窄屏）时菜单仍在按钮下方，可能遮住下一行按钮（可接受，未做翻转）。③ 语言名只有 `zh`/`en` 两种，未来加语言需同步 `langZh/langEn` 与主机 target 校验。④ 仍只支持两种目标语言，属既有能力边界。
- 用户可见：点「打开翻译」下拉直接在按钮下方展开，不再从右下角弹出；切覆盖翻译不再改变当前缩放和单页/连续模式；章节详情里译文行显示「已有简体中文译文」而不是一长串文件名；语言选择器显示「简体中文 / English」，并标注为「翻译语言」。

## T-20261206-27 / 28 · 产物追溯补图片与 Office 格式 + 产物按会话默认折叠

- 入口：`src/host/trace-products.js`（`PRODUCT_EXTENSIONS` + `fileMention()` 取代只认 `.pdf`/`.md` 的字符串包含）；`test/trace-products.test.mjs`（新增 5 条：图片、Office、边界反例、计数）；`src/client/features/artifacts/artifacts.js`（`openGroups` 状态、`toggleGroup`、`sourceHead(group, open)`、组体按开关渲染）；`src/client/app/theme.js`（`.md-product-group-toggle` 一条）。
- 原因：用户 2026-12-06 第三轮反馈——截图里 `c06_logic.png` 落在「来源未记录（旧产物）」，而同一个会话已经产出并记录了几份 MD；「需要严查」。查证：该 PNG 由会话 `session-8542c6f5…`（`[Serre表示论 c06] 答疑·精读（续 3）`）第 100 步的 `pwsh` 调用把渲染图复制到 `产物\Serre表示论\c06\c06_logic.png`，`tool/call.arguments` 里明确写着目标路径；但旧 `scoreOf()` 只匹配 `${stem}.pdf` / `${stem}.md`，图片与 Office 文档永远匹配不上。同时用户要求产物区「每一个会话底下…可以折叠隐藏这些产物，默认应当就是隐藏」。
- 改法：① 追溯改成「章节列表能显示的每一种后缀」：`pdf/md/markdown/doc/docx/png/jpg/jpeg/webp/gif/bmp/avif`，并加左右边界（前一个字符必须是路径分隔符、空白、引号或括号；后一个字符不能是字母数字下划线），所以 `c18_logic_v2.png`、`总结逻辑图.pdf` 不会误认成 `c18_logic` / `逻辑图`；`article_pdf` 标题仍是最强证据（分 3）。② 产物区新增 `openGroups`（默认空＝全部收起）：每个来源会话组头前加一个 `▸/▾` 小按钮（`aria-expanded`，复用 `artifactsExpand/artifactsCollapse` 文案，未加 locale 键），点开才渲染该组的产物列表；原来的「产物会话 N」子块和外面整块折叠保持不变。
- 契约：无新增路由 / locale / localStorage / 存储字段；`arch-snapshot` 零 diff（routes 112 / locale zh 1423 en 1421 / localStorage 51 / endpoints 97）。`client.js` 重建（1708.8 KB）。
- 验证：`node test/trace-products.test.mjs` → 0（12 checks，含图片/Office/边界/首轮记录 4 个产物）；仓库 `test/*.test.mjs` 51 个文件 0 失败；`node --check` 三个改动文件与 `client.js` → 0；`node test/client-build.test.mjs` → 0（16 checks，1708.8 KB）；`arch-snapshot` 零 diff；`check-routes` / `check-keys` / `check-deps` / `host-test` → 0；`npm run build:host-ui` → 0（151713 / 18804 bytes）。真实数据侧的结论：`D:\长期文件\数学文件拆分稿\产物` 里顶层可见的非 md/pdf 文件只有 `Serre表示论\c06\c06_logic.png`（`fig/`、`*.pdf.work/` 是目录，不在清单里；`.tex/.aux/.log` 不在可见后缀白名单里），所以本轮补完后该章那一组会从「来源未记录」回到产它的会话。
- 风险：① 追溯仍只在「章节候选会话（最多 40 个）」里找，且只认 `tool/call` 与 `tool/result`，聊天正文不算证据（既有约束）；② 同一 stem 的不同后缀本来就合并成一个产物，所以只要任一格式被提及就算整组命中（既有语义）；③ 边界规则对 CJK 前缀保守：`总结逻辑图.pdf` 不会认成 `逻辑图`，但 `（逻辑图.pdf` 这种带括号前缀会命中；④ 折叠状态不持久化，重开章节回到默认收起；⑤ 需重启 DSH 后，打开该章产物区才会触发一次重追溯并落库。
- 用户可见：图片、Word 等格式的旧产物也会自动归到写它的会话；「来源未记录（旧产物）」只剩真的找不到出处的文件。产物区每个来源会话默认收起，只显示会话标题/模式和日期，点左侧 `▸` 才展开它产出的文件。

## T-20261206-29 · 译文改成状态胶囊 + 语言/打开/删除菜单

- 入口：`src/client/features/env/diagnostics.js`（新增 `TranslatedPill`；PDF 行末尾挂胶囊，删掉原来单独一行「译文 …」）；`src/client/shared/locale.js`（复用 `translatedExists` / `translatedExistsUnknown`）；`src/client/app/theme.js`（`.md-translated-*` 三条）。
- 原因：用户 2026-12-06 第四轮反馈——「那个译文应当类似『状态』那样而不是现在这样，单独给一条太空洞」，要求改成小胶囊：胶囊「已有译文」→ 点开菜单显示已翻译的语言 → 「打开 PDF / 删除译文」。
- 改法：① 章节详情里不再有独立的译文整行；「PDF 文件」那一行末尾出现小胶囊（28px 高、1px 细边、透明底、12px 字，只用 `--pdf-*`），文字直接带语言：「已有简体中文译文 ▾ / 已有 English 译文 ▾」，查不到语言时「已有译文 ▾」（第五轮返修后补）。② 点胶囊弹菜单（复用 `.md-session-menu` 定位与行样式，宽度改为自适应 180–320px）：第一行静态显示语言，分隔线后是「打开 PDF」「删除译文」；打开与删除复用原来的 handler（删除仍有确认框、移入 `回收站\译文\`）。③ 点空白/Esc/滚动/窗口缩放都会关闭菜单；菜单贴边自动翻转/夹住；窄窗口胶囊可换行。
- 契约：无新增路由 / 存储 / localStorage；`translatedPill` 键在返修中删除，胶囊复用 `translatedExists` / `translatedExistsUnknown`；`translatedLabel` 键保留但本处不再使用（无损）。`test/arch/snapshot.json` 已 `--write`（locale zh 1424 / en 1422；routes 112 / localStorage 51 / endpoints 97 不变）。`client.js` 重建（1712.0 KB）。
- 验证：`node --check` 三个改动文件与 `client.js` → 0；`npm run build:client` → 0（1712.0 KB）；`node test/client-build.test.mjs` → 0（16 checks）；仓库 `test/*.test.mjs` 51 个文件 0 失败；`arch-snapshot --write` 后零 diff；`check-routes` → 0；`check-keys` → missing none；`npm run build:host-ui` → 0（151713 / 18804 bytes）。真机未验（客户端改动需重启）。
- 风险：① 胶囊文字带语言后变宽，1280 窄窗会换行到下一行（可接受，未做横向压缩）；② 菜单贴右边缘时靠 `innerWidth` 夹取；③ 语言仍只有 `zh/en` 两档；④ 「删除译文」仍在菜单里，比原来多一步点击，但减少了整行占用。
- 用户可见：章节详情里译文从一整行变成一个小胶囊「已有译文」；点胶囊能看到这份译文是哪种语言，并直接打开或删除，不再占一行位置。

## T-20261206-30 · 译文胶囊与产物分组返修：菜单随滚动关闭、旧译文识别语言、会话行整行展开

- 入口：`src/client/features/env/diagnostics.js`（胶囊文字带语言；菜单在滚动/缩放时关闭）；`src/host/routes/translation.js`（`detectTargetOf` + `translationTargetOf(out)`：sidecar → 任务记录 → 译文首页文字）；`src/client/features/artifacts/artifacts.js`（`sourceHead` 改成整行按钮、去掉模式芯片、加产物数）；`src/client/app/theme.js`（组头按钮/悬停/箭头/标题/计数、胶囊 28px、菜单自适应宽）；`src/client/shared/locale.js`（`artifactGroupCount` 新增、`translatedPill` 删除、英文 `translatedExists` 改 `{lang} translation`）。
- 原因：用户 2026-12-06 第五轮反馈——① 「随着滚动下滑已有译文的菜单会跟着下滑」：菜单是 `position: fixed` 只在打开时算一次位置，滚动后与胶囊脱开；② 「其简体中文属性没体现出来」：旧译文既无 `translation-target.json` 也无任务记录（has only 2 unrelated jobs），菜单只能显示「已有译文」；③ 「产物展开不够显眼，下划线很有误导性，点击应当就是展开而不是打开会话」；④ 「归类有很大错误…不是按类型来分，而是一个会话一条（要有产物）」：组头把模式芯片放在最前，看起来像按类型分组。数据侧复核：`c06_讲义_两小时速通` 与 `c06_习题_轴二_四件套` 的会话日志里都是同一个会话 `session-733b4be0…` 的 `write` 调用，产物来由记录本身没串，问题在展示。
- 改法：① 菜单打开期间监听 `scroll`（capture）与 `resize`，任一发生就关闭，不再浮在原地。② 胶囊文字直接用 `translatedExists`（「已有简体中文译文」）；Host 侧在没有 sidecar、也没有该章 done 任务时，用 `pdf_blocks.py` 读译文第 1 页文字，按 CJK / Latin 词数判 `zh`/`en`，判出来就写入 `<章缓存>/translation-target.json`（之后走缓存，不再跑 Python）；判不出就保持「已有译文」。③ 每个来源会话头改成**整行 `<button>`**：点任意位置开合产物，悬停有底色；去掉标题下划线与「点标题开会话」行为（会话在上面的「会话」区打开）；去掉组头前的模式芯片，标题本身已含模式；右侧加「{n} 个产物」。④ 胶囊 28px 与同排小按钮齐平，菜单宽度改为 180–320px 自适应。
- 契约：无新增路由 / localStorage；`translated-info` 响应结构不变（`target` 仍为 `''|zh|en`）；缓存目录新增/复用 `translation-target.json`（清理时与逐页译文一起保留）；locale 键净变化 0（+`artifactGroupCount`、−`translatedPill`），`test/arch/snapshot.json` 已 `--write`（locale zh 1424 / en 1422；routes 112 / localStorage 51 / endpoints 97 不变）。`client.js` 重建（1712.0 KB）。
- 验证：`node --check` 5 个改动文件与 `client.js` → 0；`npm run build:client` → 0（1712.0 KB）；`node test/client-build.test.mjs` → 0（16 checks）；仓库 `test/*.test.mjs` 51 个文件 0 失败；`arch-snapshot --write` 后再跑 → 0；`check-routes` → 0；`check-keys` → missing none；`check-deps` → 0；`npm run build:host-ui` → 0（151713 / 18804 bytes）。真机未验（Host + 客户端都要重启）。
- 风险：① 语言识别看第 1 页文字，整页公式或空白页可能判不出，仍显示「已有译文」；识别只在首次打开该章详情时跑一次 Python（`pdf_blocks.py` 首页），之后读 sidecar；② 组头不再提供「打开会话」，要开会话用上面的会话列表；③ 组头整行是按钮，键盘 Tab 可聚焦、Enter/空格开合；④ 模式芯片移除后，模式只体现在会话标题里（标题本来就带）。⑤ 菜单滚动即关，是常见下拉行为，但没有跟随滚动的变体。
- 用户可见：译文胶囊直接写「已有简体中文译文」（旧译文首次打开时自动识别，之后固定）；打开菜单后滚动页面，菜单会关闭而不会漂浮；产物区每个会话是一整行，点一行就展开/收起它产出的文件，行内显示「N 个产物」，不再有下划线、也不会点标题跳去会话。

## T-20261206-31 · 章节会话输入框留空：说明改由会话级 system 段承载（T-22）

- 入口：`src/host/base-session.js`（`branchSetup` 包装 preset setup 并注册 `pdfdesk:chapter-brief`；`applyBriefToAgent` 给已打开的旧分支补注册；`ensureBranchSession` 返回 `briefApplied`）；`src/host/routes/chapter.js`（`base-session` 接收 `brief`，最多 16000 字）；`src/client/features/sessions/index.js`（`ensureSharedBranch(..., brief)` 返回 `{id, created, briefApplied}`）；`src/client/features/sessions/create.js`（先把本章说明构建成 `brief`，再调建分支；分支已带说明时不再 `beginPrefill`）；新增 `test/branch-brief.test.mjs`。
- 原因：用户 2026-12-06 截图指出新建章会话的输入框里仍塞满「本章 PDF / 产物目录 / 看书方式 / 附件 / 分块」大段草稿（T-22 一直排在翻译与产物之后）。用户要求输入框只剩「请输入你的问题」，说明走「角色卡」式通道；且「不能牺牲效果」。
- 返修（同日第二、三轮）：真机发现新会话没有 READY 前缀、输入框仍有说明。查 `sessions.json` 为 `branches: {}`、会话日志 `isSeeded=false`，说明**建分支失败后回退成了普通会话**。① 第三轮定位到真正根因：客户端 `MODES` 有 `guide`（导读），而**宿主 `chapter-sessions.js` 的 `SESSION_MODES` 少了 `guide`**，`ensureBranchSession` 直接 `bad-mode` → 400 → 客户端回退。导读会话因此从来没有共享前缀（与 T-22 无关，是一直存在的缺陷）。修复：`SESSION_MODES` 加 `guide`，`stores/pending.js` 的 mode 白名单同步加 `guide`；新增 `test/session-modes.test.mjs` 守住「客户端每个模式宿主都认」。② 第二轮还顺手修了一个潜在崩点：`setup` 里直接读 `agentCtx.systemPrompt`，Cordis 对当前 scope 未暴露的服务是**抛错**而不是返回 undefined；改为 `ctx.get('systemPrompt')`（带 try/catch），并把注册结果写进 `outcome.applied` 决定 `briefApplied`。③ 客户端在建分支失败时 `console.warn` 并把原因记进「设置 → 数据 → 最近错误」，Host 在 `~/.dsh/pdfdesk/base-session-errors.log` 追加一行错误栈，不再静默。
- 改法：① 本章说明不再作为用户草稿，而是建分支时通过 `agents.create({ setup })` 在 `agentCtx.systemPrompt.section({ name: 'pdfdesk:chapter-brief', order: 500, text: () => brief })` 注册为**会话级 system 段**；模型同样能看到路径与阅读规则，输入框留空。② `setup` 先执行原来的 preset 组合（工具/技能），再注册说明；服务通过 `ctx.get('systemPrompt')` 读取，没有该服务或读取抛错时跳过（记 `applied=false`），不会让分支创建失败。③ 已存在的分支：如果该会话当前是活的（`agents.get(id)` 有 agent），用 `agent.ctx.get('systemPrompt')` 就地补注册，输入框同样留空；如果没打开、补不上，则该次仍退回旧做法（把说明作为草稿放进输入框），避免模型完全不知道本章环境。④ 回退普通会话（共享前缀建失败）的路径保持旧行为，并在控制台、最近错误与 Host 日志三处留下原因（**Host 日志当前有作用域 bug 不会写，见 T-20261206-33**，以最近错误为准）。⑤ `brief` 由客户端构建（沿用现有 locale 文案），Host 只做长度上限，不拼提示词。
- 契约：`POST /pdfdesk/base-session` 新增可选请求字段 `brief`（字符串，截断到 16000 字）；响应 `branch` 新增可选 `created` / `briefApplied`（向后兼容，旧客户端忽略）；宿主 `SESSION_MODES` / pending 白名单新增 `guide`（开启导读分支，属修复而非改义）；无新增路由 / locale / localStorage / 存储字段，`arch-snapshot` 零 diff（routes 112 / locale zh 1424 en 1422 / localStorage 51 / endpoints 97）。`client.js` 重建（1713.0 KB）。
- 验证：`node --check` 六个改动文件与 `client.js` → 0；`node test/branch-brief.test.mjs` → 0（13 checks：setup 顺序、段名/order/文本/退役语、空 brief 不注册、缺服务/`get` 抛错不抛、outcome.applied 真/假）；`node test/session-modes.test.mjs` → 0（4 checks：客户端 guide、宿主 guide、两边模式集合包含关系）；仓库 `test/*.test.mjs` **54 个文件 0 失败**；`node test/client-build.test.mjs` → 0（16 checks，1713.0 KB）；`arch-snapshot` 零 diff；`check-routes` / `check-keys` / `check-deps` → 0；`npm run build:host-ui` → 0（151713 / 18804 bytes）。真机未验（Host + 客户端都要重启）。
- 风险：① 说明从「用户消息」变成「system 段」，模型注意力和缓存形态都变了，需真机确认回答质量不降（用户明确要求「不能牺牲效果」）；② 升级前已存在、且当时没打开的旧分支，第一次打开仍会看到一次旧草稿（之后可清空；新建会话不受影响）；③ 说明不再显示在聊天里，用户看不到模型收到了什么（可用开发面板/日志核对）；④ 会话 resume 依赖已提交进日志的 system message；若分支建好后从未发过消息就重启，说明不会被提交（与旧草稿同理）；⑤ `brief` 最长 16000 字，超长章节说明会被截断。
- 用户可见：新建章会话（答疑/习题/通读/通用）后，输入框里只有「请输入你的问题」占位符，不再有本章 PDF/产物/看书规则的大段文字；模型仍知道本章路径和阅读规则，可以直接提问。升级前已经存在且当时没打开的旧会话，可能还会保留一次旧草稿，清空即可。

## T-20261206-33 · 共享前缀失败日志从不落盘：catch 引用了 try 内的块级变量

- 入口：`src/host/routes/chapter.js` 的 `POST /pdfdesk/base-session` 失败分支（`appendFile(... base-session-errors.log ...)`）。
- 原因：`book` / `code` / `mode` 在 `try` 块内用 `const` 声明，`catch` 里写日志时不可见；`ReferenceError` 被日志分支自己的 `try {} catch {}` 吞掉，于是 `~/.dsh/pdfdesk/base-session-errors.log` 从未生成。T-20261206-31 的「Host 日志」承诺因此落空，排查只能靠 `notices.json`。
- 改法：在 `try` 之前 `let book = ''; let code = ''; let mode = ''`，`try` 内改为赋值。日志格式、错误码分支、响应体均不变。
- 契约：无（不改路由、响应、locale、存储、`sessions.json`）。
- 验证：`node --check src/host/routes/chapter.js` → 0；`node test/session-modes.test.mjs` → 0（4 checks）；`node scripts/check-routes.mjs` → 0（20 files / 36 context names）。需要重启 DSH 后下一次 `base-session` 失败才会写入日志。
- 风险：日志现在会真的落盘，可能包含章节路径与错误栈；它本就在 `~/.dsh/pdfdesk/` 下，不随备份/发布带走。重启前旧进程仍是旧代码。
- 用户可见：没有界面变化；共享前缀再失败时，`%USERPROFILE%\.dsh\pdfdesk\base-session-errors.log` 会有时间、书/章/模式、错误码与堆栈，便于定位。

## T-20261206-34 · 新分支载体：文字层正常走「无 seed 全文段」，扫描件走「pdf_page 通读」前缀（扫描路径已由 T-20261206-36 改为快速浏览地图）

- 入口：`src/host/base-session.js`（`chapterSectionText`、`CHAPTER_TEXT_LIMIT`、`BRIEF_SECTION.interpolate`、`baseScanPrompt`、`ensureBaseSession` 的扫描路径与临时 pending、`ensureBranchSession` 的 `section`/`agentOptions`/坏分支回收）；`src/host/routes/chapter.js`（`section` 字段、`allowEmpty` 提取、扫描判定、传 `agentOptions`/`pending`）；`src/host/chapter-text.js`（`textQualityOf`、`prepareChapterText.allowEmpty`）；`src/host/text-tool.js`（低质量缓存仍提示 `pdf_page`）；`src/client/features/sessions/index.js`（`section: true`、预算 300s）；`src/client/features/sessions/create.js`（`briefInSession` 只在 `briefApplied=true` 时跳过草稿；失败提示）；`test/branch-brief.test.mjs`。
- 原因：① 用户明确要求「扫描件也要存前缀，方法是通读全文」；之前只做文字层质量闸门、把扫描件回退普通会话，不符合需求。② DSH 聊天没有隐藏继承 user/assistant/tool 行的公开 API，所以「保留 seed 又隐藏 READY」不可行；文字层正常的书改用无 seed + 全文 system 段，扫描件则必须让 base 真的用 `pdf_page` 读页，再把读页前缀 seed 给分支。③ 真机 `session-2cf9e31c`（Serre表示论 c08 导读）首个回合报 `has no provider/model`：无 seed 分支没有继承 base 的 request header，也没传 `agentOptions`。
- 改法：
  1. **文字层正常**（`textQualityOf` = `ok`，且客户端要 `section`）：不 seed，`agents.create({ meta: { isSeeded:false }, agentOptions, setup })`；`setup` 注册 `pdfdesk:chapter-brief`，文本 = brief + `text.md` 全文（120000 字上限，`interpolate:false`）；`sessions.json` 写 `sections.<mode>=true`。聊天只显示用户自己的消息，输入框空，READY 不出现。
  2. **扫描/坏文字层**（`quality=low` 或 `no-text`）：`prepareChapterText({ allowEmpty:true })` 保留页数与扫描标记；base 用 `baseScanPrompt`，要求 `pdf_page`（`detail:"scan"` 低清一次最多 8 页、关键页 `detail:"read"`）通读全章后只回 READY；建 base 前写一条临时 pending（`[book code] 通读`），让 `pdf_page` 的 `when` 对该会话可见，`whenIdle` 后移除；分支仍从 base seed，`agentOptions` 补齐，brief 段注册，输入框空。**扫描件会显示继承的读页/READY 行**，这是保留前缀的取舍。
  3. **模型选择**：`ensureBranchSession` 接收 `agentOptions` 并在 fresh/seed 两条路径都传给 `agents.create`；fresh 分支没有 `agentOptions` 时抛 `no-model`，不建坏会话。
  4. **坏分支回收**：已存在的分支若日志里有 `turn/end` 错误 `no provider/model`，`ensureBranchSession` 归档它、从 `sessions.json` 删掉 `branches[mode]`/`sections[mode]`，再建新分支；不会永远返回坏会话。
  5. `pdf_text`/`pdf_find` 遇到 `quality=low` 的缓存仍提示改用 `pdf_page`，不把扫描页占位文字当正文。
  6. 客户端建前缀预算 120s → 300s，给 30 页左右的扫描件留出分批读页时间。
- 契约：`POST /pdfdesk/base-session` 新增可选 `section`（缺省旧路径）；无 `bad-text` 失败码；`sessions.json` 新增可选 `sections`（旧映射按 false 读）与临时 pending；分支 `meta.isSeeded=false` 仅文字段路径；无新路由 / locale / localStorage；`arch-snapshot` 零 diff（routes 112 / locale zh 1424 · en 1422 / localStorage 51 / endpoints 97）。`client.js` 重建 **1713.0 KB**。
- 验证：`node --check` 全部改动文件与 `client.js` → 0；`node test/branch-brief.test.mjs` → 0（**52 checks**：全文段/截断/`interpolate:false`/无 seed 新建/映射/质量闸门/扫描 prompt/`allowEmpty`/扫描 base 的 pending 生命周期/`agentOptions` 透传/无模型拒绝/坏分支回收）；`node test/session-modes.test.mjs` → 0（4 checks）；仓库 `test/*.test.mjs` **54 个文件 0 失败**；`node test/client-build.test.mjs` → 0（16 checks，1713.0 KB）；`node scripts/arch-snapshot.mjs` → 0；`check-routes.mjs` → 0（20 files / 36 context names）；`.dsh-scratch/{check-keys,check-deps,host-test}.mjs` → 0；`npm run build:host-ui` → 0（151713 / 18804 bytes，需一次更宽权限绕过 esbuild EPERM）。真实文字层抽样：`概率论/c02` → `low`；`卓里奇数分二/c19` → `low`；`Serre表示论/c02` → `ok`。
- 风险：① 扫描 base 要多次 `pdf_page` 读页，30 页约 4 次低清调用，长章（135 页）可能超过 300s；超时会回退普通会话，不会留下坏 base。② 扫描分支的 seed 含页图，首请求 token 高；这就是「一章只读一次」的成本。③ 扫描分支仍显示继承的读页/READY 行（T-25 的旧取舍）；文字分支不显示。④ `pdf_page` 可见性依赖临时 pending；若 pending 写入失败或工具注册异常，base 会读不到页，按 `base-failed` 回退。⑤ 旧 seed 分支不迁移；坏分支会被归档，但侧栏里可能还留一条历史会话。⑥ 全文段上限 120000 字，超出截断并提示 `pdf_text` 补读。⑦ 需完全退出 DSH 重启；本轮未重启。
- 用户可见：文字层正常的书（Serre 等）新建章会话输入框干净、没有 READY；扫描件（概率论、基础物理、卓里奇等）第一次点模式会先让 base 用 `pdf_page` 通读全章再建分支，之后该章各模式共享同一份读页前缀，输入框干净、模型能看到整章页图；扫描件会显示继承的读页/READY 行。首建扫描前缀比文字章慢，进度弹窗会一直显示到读完。

## T-20261206-35 · 拆书角色卡泄漏到章节会话：拆书段改为「库内 cwd + 首条用户消息是拆书提示」双条件

- 入口：`src/host/split-role.js`（`SPLIT_PROMPT`、`firstText`、`firstUserText`、按会话缓存的 `WeakMap`）；新增 `test/split-role.test.mjs`。
- 原因：`index.js` 把 `pdfdesk-split-role` 注册成全局 system 段，判据只有「会话 cwd 在某个书库目录内」。章节 base/分支/回退普通会话的 cwd 也是书库根（`ensureBaseSession` / `ensureBranchSession` 都传 `cwd: library.libraryDir`），所以 Serre表示论 c08 导读这类章节会话也拿到了「你是本库的拆书员」身份卡；模型回复里同时出现章节前缀、拆书角色卡与章节信息。这是 T-20261206-15 修了客户端草稿之后仍然残留的 Host 侧注入源。
- 改法：保留「cwd 在书库内」判断，再要求该会话**第一条用户消息**是拆书提示（`你是本库的拆书员` / `You are the splitter of this library`）。只检查第一条 `user/message` 或 `agent/inbox/spliced`（拆书提示在首次发送时是 inbox 事件），命中后按 Session 缓存；章节 seed 的第一条是 base 的「请先读…」或用户问题，不命中，因此不再注入。拆分会话仍由客户端写入同一条拆书提示，继续拿到角色卡。
- 契约：无（不改路由、响应、locale、存储、`sessions.json`）。
- 验证：`node --check src/host/split-role.js` → 0；`node test/split-role.test.mjs` → 0（8 checks：库内拆书提示/英文提示/inbox 提示命中卡片；章节提示、带 seed 的章节首条、后续才提到拆书员、库外、无会话都不命中）；仓库 `test/*.test.mjs` **54 个文件 0 失败**；`arch-snapshot` 零 diff；`check-routes` → 0。
- 风险：① 拆分会话如果第一条消息不是拆书提示（用户清掉草稿后自己问），不会再收到角色卡；这是有意的「只认拆书提示」。② 章节会话的第一条问题若恰好以「你是本库的拆书员」开头，会误命中；正常提问不会。③ 需重启 DSH 才生效；本轮未重启。
- 用户可见：导读/答疑/习题等章节会话不再自称「拆书员」，只保留阅读/答疑所需的章节上下文；拆书会话仍按角色卡工作。

## T-20261206-36 · 扫描前缀改为「30 秒快速浏览 → 章节地图 → 无 seed 分支」，base 限制工具

- 入口：`src/host/base-session.js`（`baseScanPrompt` 改为快速浏览/章节地图、`scanSectionText`、`restrictBaseTools`、`ensureBaseSession` 的 `scanText` 与旧扫描 base 重建、`ensureBranchSession` 的 `scan`/`needsScanRebuild` 分支）；`src/host/routes/chapter.js`（扫描 base 的 `cwd: config.dataDir`、`base.mapText` 传给分支、旧扫描 base/分支重建）；`test/branch-brief.test.mjs`。
- 原因：① 用户实测扫描前缀等了 **3 分 45 秒**（代数学基础 c05，40 页）；base 日志显示它只调了一次 `pdf_page`，随后花 3 分钟读库根 `AGENTS.md`、插件源码、`book_intake` 工具，因为 base 的 cwd 在书库根且拿到了全部工具。② 用户明确：「前缀的任务应当是简单读一遍，明白大概在讲什么，做好定位即可（30s 内完成）」；旧 prompt 要求逐页通读，方向错了。③ 旧扫描分支 seed 了 base 的 READY 轮，用户又看到 READY 与「以上为继承的历史消息」。
- 改法：① `baseScanPrompt` 改为快速浏览：`pdf_page` 只用 `detail:"scan"`，**最多 2 次、最多 16 页**，先看目录/节标题再按节开头抽样；最后一条回复直接输出 **章节地图**（≤800 字：节号/标题 → 页码范围 + 关键概念/定理编号），不写文件、不回复 READY、不回答问题；prompt 明确禁止 pwsh/read/grep、插件源码、`AGENTS.md`。② 扫描 base 的 `cwd` 改为 `config.dataDir`，避开书库根 `AGENTS.md` 的「找书/拆书」指令；`pdf_page` 走临时 pending，不依赖 cwd。③ `setup` 里 `restrictBaseTools`：扫描 base 只允许 `pdf_page`，文字 base 只允许 `read`；杜绝 base 自己查工具/源码。④ `ensureBaseSession` 从 base 日志最后一条非空 assistant 文本取章节地图，写入 `sessions.json` 的 `scan: true` / `scanText`；没有地图或只有 READY 按 `base-failed` 回退，不把坏 base 记下来。⑤ `ensureBranchSession` 的扫描路径改为 **无 seed 新建分支**，`setup` 注册 `scanSectionText`（brief + 章节地图，`interpolate:false`），`meta.isSeeded:false`；因此没有 READY、没有继承分隔线、输入框空。⑥ 旧扫描 base（无 `scanText`）和旧扫描分支（`sections.<mode>` 不为 true）会被归档/重建一次；文字路径不变。
- 契约：`sessions.json` 新增可选 `scan: true` / `scanText`；扫描分支 `meta.isSeeded=false`、`sections.<mode>=true`；无新路由 / locale / localStorage；`client.js` 不变（仍 1713.0 KB）；`arch-snapshot` 零 diff（routes 112 / locale 1424·1422 / localStorage 51 / endpoints 97）。
- 验证：`node --check src/host/base-session.js`、`src/host/routes/chapter.js` → 0；`node test/branch-brief.test.mjs` → 0（**63 checks**：快速浏览 prompt/章节地图/`restrictBaseTools` 路径/scanText 提取/无 seed 扫描分支/旧分支重建/模型选择/坏分支回收）；仓库 `test/*.test.mjs` **54 个文件 0 失败**；`node test/client-build.test.mjs` → 0；`arch-snapshot` / `check-routes` → 0。
- 风险：① 快速浏览只看最多 24 页，章节地图可能漏掉后半章的细节；分支回答具体问题时仍要靠 `pdf_page` 补看。② 30s 是目标不是硬保证；模型推理慢时可能 30–60s。③ 旧扫描分支会被归档重建一次，侧栏可能留历史记录。④ 扫描 base 的 `cwd` 在 dataDir，base 已归档、不可见；`pdf_page` 依赖 pending 绑定。⑤ 若模型只回 READY/不写地图，本次回退普通会话并记 `base-failed`，需要重试。⑥ 需完全退出 DSH 重启；本轮未重启。
- 用户可见：扫描件第一次点模式不再逐页通读，而是快速翻 2–3 批页、写一份章节地图（通常几十秒）；分支随后在干净输入框里打开，**没有 READY、没有继承分隔线**，模型靠地图定位、用 `pdf_page` 看细节。文字层正常的书不变。
- 复测（2026-12-06 20:53，基础物理上 c03，扫描 15 页）：base 总 **20.7s**（压缩前同类扫描章 67.2s，最初 c05 为 225s）；`pdf_page` 2 次（`1,2` / `3-10`），请求 10 页实得 10 页（T-37 修复后首尾不再丢）；章节地图 1112 字（目标 ≤800，旧版 2024 字）；分支无 seed、0 turn，输入框干净；base 工具只有 `pdf_page`。**覆盖缺口**：15 页章只看到 p1–p10，p11–p15 标「未核实」——两次调用最多 10 页（第一次 2 页找目录），要覆盖整章需第三次调用或改第二次的抽样策略（待用户定）。

## T-20261206-37 · `pdf_page` 把「字符串化的页码数组」读丢首尾页：2/9/30 页从未渲染，章节地图误标「未核实」

- 入口：`src/host/page-spec.js`（`readPages` 的字符串分支先剥掉首尾 `[]`）；`test/page-spec.test.mjs`（新增，15 checks）。
- 原因：c03 扫描 base 的三次 `pdf_page` 参数是字符串 `"[1, 2]"`、`"[2, 3, 4, 5, 6, 7, 8, 9]"`、`"[9, 12, 15, 18, 21, 24, 27, 30]"`——模型把数组序列化成了字符串。`readPages` 只按分隔符切，`Number("[1")`、`Number("9]")` 都是 NaN 并被静默丢弃，于是三次调用实际渲染的是 1 / 3–8 / 12·15·18·21·24·27。工具只按「实际渲染的页」回话，模型便以为第 2、9、30 页渲染未返回图像；第 2 页恰好是目录页，地图因此把 §3.2 起的起页全标成推断/未核实。
- 证据：base 会话 `session-eee6fb67-1e32-4dd4-a005-291b992769e2` 的三次 `tool/call` 参数与 `tool/result` 图像块逐页对应（1；3–8；12–27）；`node -e "readPages('[1, 2]', 8)"` 修复前 `[]`、修复后 `[1,2]`；三串输入修复后分别为 `[1,2]`、`[2..9]`、`[9,12,15,18,21,24,27,30]`。
- 修法：字符串分支 `trim()` 后剥掉开头的 `[` 与结尾的 `]`（各剥一层，不要求成对），再走原来的分隔符/区间解析；数组、逗号串、区间、单值、去重、上限的行为不变。
- 契约：`readPages` 的输入语义新增「JSON 数组写成字符串」；返回类型与调用方（`pdf_page` / `pdf_text`）不变；无路由 / locale / 存储变化；`arch-snapshot` 零 diff。
- 验证：`node test/page-spec.test.mjs` → 0（15 checks：三次真实调用 + 带空格、单边括号、括号内区间 + 原有 array/comma/range/single/dedupe/cap/空值）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`node --check src/host/page-spec.js` → 0；`arch-snapshot` / `check-routes` → 0。
- 风险：① 只剥一层括号，`[[1,2]]` 不会成功（模型不会这么写）；`"第3页"` 这类无数字可解析时仍回退到读者页码（旧行为，本次未改）。② 修复后扫描 base 每次 `pdf_page` 会真的渲染 8 页（此前实际只有 6 页），单次图片量增加，但仍在 prompt 的 2 次 / 16 页预算内。③ c03 已缓存的章节地图仍缺 2/9/30，需要重建一次才准确。④ 需重启 DSH 才生效（Host 代码无热更新）。
- 用户可见：扫描件导读时模型能真的看到它点名的每一页（含目录页），章节地图不再把「没渲染」的页误标成「未核实」；页码写法的容错也更宽（数组、逗号串、区间、字符串化的数组都读）。

## T-20261206-38 · 扫描前缀改成「整章通读」：15 页章不再留 5 页「未核实」

- 入口：`src/host/base-session.js`（`baseScanPrompt`）；`test/branch-brief.test.mjs`。
- 原因：1.1 复测（20.7s）后用户明确：「何必要仔细看 PDF？通读一遍难道是很困难的事情吗？」——20.7s 里 base 只看了 p1–p10，15 页章的 p11–p15 只能标「未核实」，地图定位不完整。看页本身并不贵：最初 225s 那次是 base 在查 `AGENTS.md`/源码/工具，不是翻页慢；T-36 已把 base 工具收到只剩 `pdf_page`、cwd 移出书库根，所以翻页可以放开。
- 改法：`baseScanPrompt` 由「先看 1–2 页找目录 → 再看 3–10 页，最多 2 次 / 16 页」改成「从第 1 页起按顺序分批通读，每批最多 8 页」，并把预计批数写进 prompt（如 28 页 = 约 4 批）；**不设页数上限**（2026-12-06 21:30 用户决定取消 40 页上限：「应当不设这个限制，但是在建前缀的时候就给预期提示」）。其余约束不变（`detail:"scan"`、禁文字层、禁 pwsh/read/grep/AGENTS.md/源码、章节地图 ≤800 字作为最后一条回复、不写文件、不回复 READY）。
- 契约：无（prompt 字符串 + 测试）；不改路由 / locale / 存储 / `package.json`；`arch-snapshot` 零 diff。
- 验证：`node test/branch-brief.test.mjs` → 0（**64 checks**：新增「28 页 = 约 4 批看完」「135 页 = 约 17 批看完、不再有 40 页上限」两条，原「最多 2 次/16 页」断言删除）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`node --check src/host/base-session.js` → 0；`arch-snapshot` / `check-routes` → 0。
- 风险：① 页数直接决定耗时：40 页实测 58.9s，135 页的章会到 3–4 分钟；因为不再截断，长章只能靠「等待弹窗给预期」来消化。② base 仍是一次性会话，中途卡住会走 `base-failed` 回退，需要重试。③ 已缓存的章节地图不会自动重建（例如基础物理上 c03 的 1112 字地图、代数学基础 c03 的旧地图），要重建需清掉该章 `sessions.json` 的 `scanText`。④ 需重启 DSH 才生效（Host 代码无热更新）。
- 用户可见：扫描件第一次点导读，模型会把整章从第 1 页翻到最后再写地图，不再有「后 9 页没看」的缺口；页数越多等待越久，因此等待弹窗要给预期（见 T-20261206-40）。
- 复测（2026-12-06 21:12，基础物理上 c04，扫描 **49 页**）：base 总 **58.9s**；`pdf_page` **5 次**、`1-8 / 9-16 / 17-24 / 25-32 / 33-40`，请求 40 页实得 40 页；地图 974 字。当时按「>40 页只看前 40 页」的规则，p41–49 标未看；用户随后决定取消 40 页上限（见上），下一轮 49 页的章会读满 7 批、预计 70–75s。
- 真机补记（2026-12-06 21:58，基础物理上 c03 重建）：base 第一次 `pdf_page` 误传了 `path`，被「只能看当前书库目录里的 PDF」拒绝，多花约 8s；prompt 已明确「不要传 path 参数——本章 PDF 已经绑定好」，末尾的 `PDF：…` 也改成「只是告诉你这是哪一份，不要传给 pdf_page」。同次运行 2 次真实调用（`1-8` / `9-15`）读完 15 页，地图 **625 字**，总 37.8s（含那次被拒的调用）。

## T-20261206-39 · 「正在等待建立本章会话前缀」弹窗的 × 点不动：不可关闭的对话框不再画关闭按钮

- 入口：`src/client/shared/kit.js`（`KitModal`）；`src/client/app/theme.js`（`.md-modal-quiet button`）；产物 `client.js`（重建 1713.0 → 1713.4 KB）。
- 原因：用户实测该等待弹窗右上角的 × 无效。`prefixWait` 刻意不传 `onClose`（等待不能取消，见 `dialogs.js` 的注释），但宿主 `Modal` 不看 `onClose` 有没有值——它总是画 `<button className={css.close} onClick={onClose}>`（`Modal.tsx:81`），并把 Escape／遮罩点击直接接到 `onClose`（`useModalLayer`）。于是 × 成了空点击，按 Escape 会调用 `undefined` 抛错。
- 修法：`KitModal` 里判断 `onClose` 不是函数时——① 给宿主 Modal 传一个 no-op `onClose`（Escape 不再抛）；② 给卡片追加 `md-modal-quiet`，样式表加 `.md-modal-quiet button { display: none; }` 把宿主自带的 × 隐藏。可关闭的对话框行为完全不变；无宿主 UI 的 fallback 本来就按 `onClose` 决定画不画 ×，未改。
- 契约：无（客户端内部）；不改路由 / locale / 存储 / `package.json`；`host-ui.cjs` 151713 / `host-ui.css` 18804 bytes 不变；`arch-snapshot` 零 diff（routes 112 / locale 1424·1422 / localStorage 51 / endpoints 97）。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（1713.4 KB）；`node scripts/build-host-ui.mjs` → 0；`node test/client-build.test.mjs` → 0（16 checks）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`arch-snapshot` → 0。
- 风险：① 只在真机上确认：等待弹窗要 350ms 后才出现，需要一个会建前缀的扫描章（40 页以上的章更容易看到），本轮未重启验证。② `.md-modal-quiet button` 会隐藏该卡片里所有按钮；等待弹窗没有按钮，将来若加「取消」要改这个选择器。③ 客户端改动需重启 DSH。
- 用户可见：「正在等待建立本章会话前缀」的弹窗不再有那个点了没反应的 ×，只留转圈和说明；按 Escape 也不会再报错。

## T-20261206-40 · 建前缀的等待弹窗给预期：本章约 N 页、预计 X 秒

- 入口：`src/client/features/sessions/create.js`（`chapterPageCount`、`waitSeconds`、`setPrefixWait({pages, seconds})`）；`src/client/app/use-workbench.js`（`prefixWait` 由 `false` 改为 `null | {pages, seconds}`）；`src/client/app/panes/dialogs.js`（渲染）；`src/client/shared/locale.js`（新增 `prefixWaitEstimate`）；产物 `client.js` 1714.4 KB。
- 原因：取消 40 页上限后，扫描前缀耗时随页数线性增长（实测 **1.38–1.47 s/页**：c03 15 页 20.7s、c04 40 页 58.9s），而等待弹窗只有一句「每章只需建立一次」，用户不知道要等多久。用户在 2026-12-06 明确要求「不设限制，但是在建前缀的时候就给预期提示」。
- 改法：从章节 split 文件名里的页码范围算页数（`基础物理上_c04_…_p056-104.pdf` → 49 页，正则容忍空格与 `-–—~`），按 1.5 s/页估时并四舍五入到 5 秒；弹窗文案变成「本章约 {pages} 页，扫描件要逐页翻完再写地图，预计 {seconds} 秒左右。」+ 原「每一章的会话功能只需要建立一次，可以帮助省钱」。页数算不出来（手工改名/没有范围）时只显示原句。
- 契约：locale 新增键 `prefixWaitEstimate`（zh/en 同步）；`test/arch/snapshot.json` 按 `--write` 重写（locale zh 1424 → **1425**、en 1422 → **1423**，routes 112 / localStorage 51 / endpoints 97 不变）；无路由 / 存储 / `package.json` 变化。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（1714.4 KB）；`node test/client-build.test.mjs` → 0（16 checks）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`arch-snapshot` 零 diff（1425/1423）；`check-routes` → 0；`.dsh-scratch/check-keys.mjs` → 0（missing zh/en none）。
- 风险：① 估时是实测均值，单次波动 ±10s，页数越多的章偏差越大（135 页的章预计 200s，实际可能更长）。② 页数只认文件名里的 `56-104` / `056-104` 这类范围；拆书时没带页码或手工改名的章会退回原句。③ 弹窗在 350ms 后才出现，缓存命中的章不会闪。④ 客户端改动需重启 DSH。
- 用户可见：第一次点某章的导读/答疑、需要建前缀时，等待弹窗会写明这一章多少页、大约要等多少秒。

## T-20261206-41 · 章节分支只带阅读要用的工具：40 个工具 / 38 KB schema → 9 个 / 6.6 KB

- 入口：`src/host/base-session.js`（新增 `BRANCH_TOOL_ALLOW`、`restrictAgentTools`；`branchSetup` 在挂完 preset 后收紧工具表；`restrictBaseTools` 改为调用同一个收紧函数）；`test/branch-brief.test.mjs`。
- 原因：交接文档 1.3。实测一个「[代数学基础 c03] 导读」分支的 `request/header`：**40 个工具，schema 合计 38,002 字符**。与阅读有关的只有 `pdf_page` 873 / `pdf_text` 501 / `pdf_find` 391 / `article_pdf` 907 / `concept_mark` 760 与 `figure_render` 719；其余是 `pwsh` 3495、`workflow` 3389、`plugin_manager` 2691、`schedule_*` 4719、`subagent*` 5306、goals 1731、jobs 1153、`web_*` 566、`music_control` 990 等，**每个分支回合都随请求重发**。同一分支的 system 提示 9,868 字符：DSH 通用说明 6,214、PDF 段落 1,261、章节地图 2,073、身份+音乐 317。用户 2026-12-06 已关掉音乐插件，音乐那段与 `music_control` schema 不再出现。
- 改法：`branchSetup` 在 preset 挂载后调用 `tools.restrict({ allow: BRANCH_TOOL_ALLOW })`，作用域只限该 agent（与 base 的 `restrictBaseTools` 共用 `restrictAgentTools`，其他会话不受影响）。白名单 9 个：`article_pdf`、`concept_mark`、`edit`、`figure_render`、`pdf_find`、`pdf_page`、`pdf_text`、`read`、`write`。preset-free 的 SDK / headless 分支不收紧。白名单依据是插件自己的 prompt 用到的工具（`pdf_*`、`article_pdf`、`concept_mark`、答疑配图的 `figure_render`）加上产物会话可能用到的读/写/编辑；`pwsh` 不在内——插件明确规定不许用 pwsh 打开 PDF，排版走 `article_pdf`。
- 契约：无路由 / locale / 存储变化；新增导出常量 `BRANCH_TOOL_ALLOW`（模块内契约，测试据此断言）；`arch-snapshot` 零 diff。
- 验证：`node test/branch-brief.test.mjs` → 0（**71 checks**，新增 6 条：收紧只调用一次、携带导出白名单、保留章节工具、保留 `figure_render` 与文件工具、剔除部署工具、preset-free 分支不收紧）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`node --check src/host/base-session.js` → 0；`arch-snapshot` / `check-routes` → 0。
- 风险：① 白名单漏工具会让某个模式少能力；已按插件 prompt 的引用挑过，真机发现要用别的再加。② `tools.restrict` 只动工具表、不动 system 提示：DSH 通用说明那 6.2 KB 还在，里面还写着「用 glob / web_search / subagent」等已不可用的工具；要一并砍掉得让插件注册自己的 preset（T-22 方向，契约面），列为下一阶段。③ 子代理 / 定时任务 / 开服之类的能力在这些会话里彻底不可用（本来就是设计目标）。④ Host 改动需重启 DSH。
- 用户可见：章节会话不再带整机工具（音乐、定时任务、子代理、插件管理、网页搜索、代码执行），首轮请求明显变短；阅读、答疑、习题、产物流程不变。

## T-20261206-42 · 章节会话改挂插件自己的 pdf-reader preset，不再用 standard

- 入口：`cordis.patch.yml`（新增 `preset-pdf-reader` 声明）；`src/host/base-session.js`（新增 `PDF_READER_PRESET`、`preferredPreset`，`chapterComposition` 优先它）；`test/branch-brief.test.mjs`。
- 原因：T-41 只砍了工具表，system 提示里 DSH 的 **6,214 字符通用说明**还在（read/glob/web/subagent/schedule/present/runtime 的使用指导），因为那段来自 standard preset 挂的插件（bash、fs-search、jobs、schedule、skill、goal、plan、subagent、workflow、web、cordis、present、office、plugin-manager）。用户 2026-12-06 确认「加插件自带的 pdf-reader preset」。
- 改法：preset 只挂 4 组——`persona`（一句「阅读助手」前缀）、`time-context`、`tool-fs`（read/write/edit，关掉 applyPatch 与 readImage）、`compaction`（basic + tool-result-pruner）。`chapterComposition` 先 `resolve('pdf-reader')`；拿不到（老 DSH / 该行激活失败）就回落部署默认 preset，不会把章节会话弄坏。base 与 branch 共用这个 composition。
- 契约：`cordis.patch.yml` 新增一条 preset 声明（**受保护文件，用户已确认**）；新增导出 `PDF_READER_PRESET`；无路由 / locale / 存储变化；`arch-snapshot` 零 diff。
- 验证：`node test/branch-brief.test.mjs` → 0（**76 checks**，新增 5 条：优先 pdf-reader、按 id 挂载、回落 standard、回落仍可挂载、无 registry 返回 null）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`arch-snapshot` → 0；`plugin_manager list_plugins` 显示 `include:preset-pdf-reader` **active**（行被接受、子插件都能解析）；用 `set_plugin include:pdfdesk` 触发 recompose 生效，**没有重启**。
- 风险：① 只在新建分支上生效，已存在的分支保留原 preset（旧 agent 不重挂）。② preset 行将来若失效（DSH 升级改包名），会静默回落 standard：会话仍可用，但省不了 token；诊断看 Plugins 页。③ 新 preset 不带 `agent-instructions`，章节会话不再读书库 AGENTS.md（符合预期，但库级规则也就不进上下文）。④ 工具白名单（T-41）里 `figure_render` 来自 Host 插件、`pdf_*` 也来自 Host，preset 只负责 read/write/edit；若某模式以后要用别的主机工具，仍受白名单限制。
- 用户可见：章节会话的系统提示少掉一大段通用工具说明；一次导读首轮请求从「工具 38 KB + 提示 9.9 KB」预计降到 **约 6.6 KB + 3–4 KB**（具体数字以下一次真机日志为准）。
- 真机补记（2026-12-06 21:58，基础物理上 c03 重建）：新 preset 生效后的 base 会话 `request/header` 只有 **1 个工具**（`pdf_page`，base 白名单），system 提示 **2,716 字符**（旧分支同口径 9,868），里面已经没有 `music`、「coding agent」、workflow/subagent 等通用说明，首行是 `You are a reading assistant for one chapter of a book.`。分支（9 个工具）的数字要等该分支发第一条消息后从它的日志读。

## T-20261206-43 · 被归档的分支不再被静默复用：点模式会重建，而不是打开一个看不见的会话

- 入口：`src/host/base-session.js`（`isArchivedBranch`、`ensureBranchSession` 的复用判断）；`test/branch-brief.test.mjs`。
- 原因：侧栏的空会话清理会把「点了模式但一句话没问」的分支当空会话归档，而 `sessions.json` 仍记着那个 id。`branchFatalError` 只认「无模型」错误、不认归档，于是下次点同一模式会把一个**已归档、侧栏看不见**的会话重新选中。基础物理上 c03 就踩到过（当时是手工清映射绕开的）。
- 修法：复用分支前再读一次宿主的归档集合——`ctx.get('workspaceRegistry')` 暴露 `get archivedSessionIds()`（`dsh-workspace/src/index.ts:369`）。命中就把这个分支当作死分支处理：照旧 `archiveSession`（对已归档 id 是幂等的），删掉 `branches[mode]`/`sections[mode]`，再新建一个干净分支。
- 契约：无（只读宿主已有的 getter；不改路由 / locale / 存储 / 快照）。
- 验证：`node test/branch-brief.test.mjs` → 0（**80 checks**，新增 3 条：归档分支被替换而不是复用、新分支写进 manifest、旧 id 再归档一次是无害的）；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`arch-snapshot` / `check-routes` → 0。
- 风险：① 归档分支会被替换成新会话，旧的那条仍留在归档里（不删除）；用户若想找回，在 DSH 归档里取消归档即可，但它不会自动接回章节映射。② 只在分支复用路径生效，base 与文字层分支不受影响。③ Host 改动需要 recompose 或重启。
- 用户可见：点「导读/答疑/习题」时，如果上一轮的会话已经不在了（被当空会话清掉），会直接新建一条可见的对话，而不是弹出一个侧栏里找不到的旧会话。

## T-20261206-44 · 空会话清理补两个盲区；等待预估「宁大勿小」；pdf-reader 标为专用

- 入口：`src/client/features/sessions/create.js`（`settlePending` 的 `force` 分支、等待秒数公式）；`src/client/features/sessions/panel.js`（`startSplitSession` 里「建了空白但没打开」的路径）；`src/client/app/use-workbench.js`（把 `archiveSessionRow` 传给面板）；`cordis.patch.yml`（preset 描述）；产物 `client.js` 1714.9 KB。
- 原因：① 核对「空会话清理到底清什么」时发现：自动清理只清「pending 记录里的空白」和「带工作台标题的空白」，**未命名且不在 pending 的空白永远不清**；手动「清理空会话」（`force: true`）也走同一条跳过逻辑；拆分会话打开失败时，刚建的空白既不归档也不预填，成为第三条遗留路径。② 等待弹窗按 1.5 s/页估算，15 页估 25s、实测约 30s 跑超；用户要求「尽可能大一些，提前完成更安全」。③ 新 preset 出现在 DSH 的预选列表里，普通对话误选会只剩 read/write/edit。
- 改法：① `settlePending` 在 `force === true`（用户在设置里显式清理）时也归档未命名空白；自动清理仍保留它们给「新建」复用，避免把用户正要用的输入框清掉。② `startSplitSession` 记住本次创建的会话，`openHostSession` 失败或中途抛错时归档它（打开成功则不碰）。③ 估算改为 `max(30, ceil((20 + 2.2 × 页数) / 10) × 10)` 秒：15 页 → 60s、39 页 → 110s、49 页 → 130s、135 页 → 320s，文案不变。④ preset 描述改为「此模式专门配合 PDF 插件使用，平时请勿误选」。⑤ preset 行加 `disabled: !!js "!ctx.get('agentPresets')"`：没有预设注册表的部署（SDK / headless）不再声明这一行，也不会在 Plugins 页留一条失败诊断。⑥ README 第 117 行的「和普通网页会话用同一套 preset（有 read/pwsh/edit）」已过期，改成 pdf-reader 的实际工具面 + 扫描章整章通读的说明。
- 契约：preset `description` 文字与一行 `disabled` 表达式（`id`/`plugins` 不变）；`useSessionPanel` 多收一个已有依赖；无路由 / locale / 存储变化；`arch-snapshot` 零 diff。
- 验证：`build-client` → 0（1714.9 KB）；`build-host-ui` → 0（151713 / 18804 bytes 不变）；`client-build` 16 checks、`client-modules` 9 checks、`hook-bindings` 33 checks；仓库 `test/*.test.mjs` **55 个文件 0 失败**；`arch-snapshot` / `check-routes` → 0。
- 风险：① 手动清理在 `force` 下本来就会越过 `sessionIsRetained`，现在连未命名空白一起清——这正是「清理空会话」的显式语义；`keepId`、pending、`pendingDrafts` 三个守卫仍在。② 估算偏大：长章显示「预计 5 分钟」而实际 3 分钟，按用户要求取安全侧；页数未知时仍只显示原句。③ 拆分失败归档只发生在「未打开」的空白上，已打开的会话不受影响。
- 用户可见：设置里的「清理空会话」能真正清掉未命名的空白会话；建前缀的等待时间宁大勿小；DSH 预选列表里「PDF 阅读」写着专用提示。

### 记录：为什么 pdf-reader 不带 `agent-instructions`

库根 `AGENTS.md` 是「按意图分发（提取/答疑/导读/习题 → 对应规范）+ 硬规则（用 `工具\py.cmd` 找书、页码换算、公式禁令、`规范/0x` 文件）」。对**单章会话**来说：找书那套要 `pwsh`/`glob`，白名单里没有；规范文件也不该由会话去读。插件自己的 guide/qa/习题契约已经覆盖了模式与排版规则，所以不挂 `agent-instructions` 是刻意的——当初 base 被这份文件带去「找书/拆书」正是 3 分 45 秒事故的原因。若以后要恢复库级规则，应另做「库级 brief」而不是把整份 AGENTS.md 灌进每个章节会话。