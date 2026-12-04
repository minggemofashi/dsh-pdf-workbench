# 待发布批次（自 v1.6.1 起）

> 批次版本：**1.7.0**（用户 2026-12-01 指定）。本文件按单元分节记录，发布时由 ci 整份归档为 `docs/changes/v1.7.0.md`。
> ⏳ **2026-12-02 晚 2 · 手测剩余项 + 白纸 U3/U6 代码完成**：导读提速、概念 `?`/手动入口、15 Puzzle 会话链接、拆分每 N 页、感悟搜索按钮化、胶囊 ⚙ 跨页、白纸缩略图/按内容导出、窄窗口降级、旧笔迹兼容守卫都已落；**需重启 DSH 后手测**。记录见文末「2026-12-02 · 晚 2」。


> 状态：**5 项待发布**（2026-11-29，其中 T-12 为纯文档）。供 ci 对照 `git diff` 审阅，并据此写 CHANGELOG 与 Release 说明。
> ⏳ **2026-11-30 19:50 · A–D 四个单元的验收方式（用户指示）**：T-20261130-A/B/C/D 的代码都在工作区，但**当前 DSH 进程是 18:39 启动的，晚于这批文件（19:28–19:36）**——A（client）、C（page-image 路由）、D（pdf_page / reader-page）都还没被加载。用户 2026-11-30 19:47 指示：**不安排专门手测，在使用中手测；当前先记录**。下次重启 DSH 后按各段 §六 边走边测；发现异常另开修复单元，不在原单元里改。
> ✅ **连续模式落笔基准（T-20261129-08）代码完成**：连续模式把含页号的 `.md-reader-slot` 当成"这一页的盒子"，纸面顶部落笔比光标低 20.5px（往下线性收窄，底部为 0）；现在改报 `.md-reader-page-wrap`；**待重启 DSH 在连续模式画一笔**。
> ✅ **阅读工具包一键安装（T-20261129-09）已手测通过**：设置 → 环境一键装 CPython 3.12 + PyMuPDF + Pillow（约 63 MB，下载、校验、解压、pip 全在 Host，失败有错误码、磁盘日志与重试）；用户 2026-11-29 22:32 确认「可以使用」（重启后行显示已就绪，整章翻译可用）。
> ✅ **环境三盏灯（T-20261129-10）代码完成**：设置 → 环境顶部改为 阅读/翻译/排版 三盏灯，缺哪项给哪一项的按钮；引擎与工具包状态上提为 hook，两处界面不再各轮询一次。**待重启看一眼**。
> ✅ **书库显示设置与热力图封面卡（T-20261129-11）代码完成**：书库首页新增学习热力图封面卡（14 周微格、连续天数/今年总计；卡内文案走中英），**只出现在主书架**；点卡片展开**年度热力图**（12 个月 × 7 天的 GitHub 式网格 + 月/星期标签 + 六档可点图例 + ‹ › 翻年），设置 → 书库 可关掉热力图与「隐藏书籍」入口。日期窗已改为过去 14 周；学习时钟「收起」按钮与 `整本/` 产物重复成书也一并修复。**待重启 DSH 验证**。
> ✅ **书架拖动排序 U1/U2/U3（T-20261129-13）代码完成**：`shelves.json` 每库新增 `main`；自定义/隐藏/主书架都按存序渲染；`POST /pdfdesk/reorder` 整组提交，`索引.json` 存在时同步书序，写失败回滚索引。书卡直接拖（4px、落点线、几何缓存不闪），拖到自定义书架卡即跨架；热力图/隐藏/书架卡也能拖动排序（本机顺序），添加 PDF 固定不可拖；自定义/隐藏书架末尾有固定「出口格」，只有书落在格内才移出、一次回主书库。
> ✅ **文档口径（T-20261129-12）完成**：README 环境表与「零依赖首跑」、安装文档的 Python 小节、市场描述（`locale/*.json`）都改成“阅读不需要装东西，翻译/导出一键装阅读工具包”；顺带把仓库外 `copyright-and-deps-test` 两条改动前就红的断言修绿。
> 本批改动文件：`client.js`、`packages/study-clock/client.js`、`src/host/reorder.js`（新增）、`src/host/index-source.js`、`src/host/shelf-groups.js`、`src/host/python-install.js`（新增）、`src/host/routes.js`、`src/host/environment.js`、`src/host/blocks.js`、`src/host/render.js`、`src/host/translate-job.js`、`README.md`、`安装与分发.md`、`locale/zh.json`、`locale/en.json`、`docs/changes/next.md`。
> 上一批记录：`docs/changes/v1.6.1.md`（2026-11-29）。

## 一、用户可感知的变化（CHANGELOG 取这一段）

1. **连续模式下，笔和橡皮的落点回到光标下面**：以前连续模式把"页号那一行 + 纸面"整块当成一页，页号那 20px 也被算成纸的一部分，落笔在纸面顶部会往下偏约 20px、到纸面底部才对齐，画出来的线像被往下拉。笔、橡皮、文字框、直线/矩形，以及擦除与选中的判定半径全都受这个基准影响。现在按纸面本身换算，和单页模式、右侧预览一致。
2. **翻译与导出现在可以"点一下就装好"**：设置 → 环境、选择书库页的环境卡片各多了一行「阅读工具包」，点「安装阅读工具包（约 63 MB）」会在后台下载一个便携 Python 3.12，装好 PyMuPDF 与 Pillow，全程不弹命令行；装的过程中那行显示"正在安装（下载运行时 42%）"，装完同一会话里翻译与导出立刻可用，不用重启。失败会说明是哪一步（下载 / 校验 / 解压 / 软件包 / 自检）并给重试，已下载的运行时不会被重复下载。
3. **缺环境时按钮不再"看起来能用"**：没有装阅读工具包时，「整章翻译」「导出」置灰但仍可点，点开的是安装引导（一键安装入口 + Python/TeX 手动入口），悬停写明"需要阅读工具包：翻译与导出要用它；只阅读不需要"。文案统一用「阅读工具包（Python + PyMuPDF/Pillow + 排版引擎）」，不再只写 Python 3 / TeX Live 这类组件名。
4. **设置 → 环境第一眼就能判断"能不能用"**：顶部新增三盏灯——**阅读**恒亮（内置 pdf.js，什么都不用装）；**翻译**要工具包 + 排版引擎 + 可读图模型三项齐备，缺哪项就在灯上写出来并给那一个按钮（装工具包 / 装 Typst / 选模型）；**排版**显示当前引擎（Typst 版本或 TeX）。下面是原有明细行（Python、工具包、pip 命令、TeX、引擎），手动兜底入口一个没少。
4. **书库首页多了学习热力图，设置里能关掉不用的入口**：主书架第一格是一张「热力图」封面卡，用 14 周·7 天的小格显示每天的学习时长，卡片下方写连续天数与**今年总计**；卡内标题/连续/空态/悬浮分钟数都走中英。数据来自学习时钟插件，没装时显示"还没有记录"，不影响书库。**卡片只在主书架出现**，进入自定义/隐藏书架不会重复；点卡片会展开**年度热力图**：一整年 12 个月 × 7 天的方格，带月份与星期标签，顶部 ‹ › 可翻年，底部六档图例（少 → 多）每个点都能点，点一档只显示该档并写出天数/小时；点某一天显示当天日期与分钟数。过去年份只显示活跃天数/小时，不把当前连续天数冒充成那一年的。设置弹窗新增「书库」页签，两个开关：「显示热力图」关掉后卡片立即消失；「显示隐藏书架」关掉后主书库不再出现「隐藏书籍」入口（里面的书仍保持隐藏，不会回到主书架）。两项都只记在本机，不改书籍文件、隐藏状态或学习记录。
5. **学习时钟的收起按钮、重复的整本书卡都修好了**：番茄钟面板右上角「⌄」以前被拖拽头抢走点击，点了没反应；现在拖动只从非按钮区域开始。整本书扫描也不再 `_translated.pdf` / `_overlay.pdf` 产物当成新书——`整本/` 里一本 15 Puzzle 加两个产物不再显示成三本，只剩原书。
6. **书架可以拖动排序了**：按住书卡直接拖，移动超过 4px 才算拖（单击还是选中，双击还是打开），卡片之间出现一条落点线；松手后主书架/自定义书架/隐藏书架的书卡顺序都会记住。把书拖到「自定义书架」卡上就移进那个书架；拖到热力图卡或「添加 PDF」卡上不接收。书架上方的**书架卡、热力图卡、隐藏书籍卡也能互相拖动排序**，顺序按本机记；「添加 PDF」卡固定不动。自定义/隐藏书架末尾还有一个固定的「移出书架」格：只有书落在格内才移出，一次清掉该书的书架/隐藏归属、回到主书库；落在格子外不会移出。拖动用几何缓存和直接移动的 ghost，不会再一路闪烁。

## 二、内部与契约变化（不写进 CHANGELOG）

- `client.js`（`ContinuousView` 的页槽）
  - 根因：页槽 `ref` 把 `.md-reader-slot` 报给 `onPageNode`，而 slot 还含 `.md-reader-page-no`（11px 字 + 4px 内边距，实测 20.5px）。`annotPoint` / `captureGestureRect` / `plane.pageAtPointer` 都拿这个节点当"这一页的盒子"，于是 `(clientY - top) / height` 的分子多一行页号、分母也多同一行 → 纸面顶部偏 20px，底部为 0，中间线性。
  - 修法：把 `onPageNode` 从 slot 的 `ref` 挪到 `.md-reader-page-wrap` 的 `ref`（墨水层本来就是它的 `inset: 0` 子节点）。`registerSlot` 与 `holder` 仍拿 slot，滚动与量高逻辑不变。
  - 单页模式报的是 `.md-reader-single-page`（正好一页），右侧预览用自己的编辑层做基准，两者一直是对的，所以只有"连续"看得出偏。
  - 不改 DOM 结构、状态、事件名、props 签名、路由、locale、存储；无新依赖。

- `src/host/python-install.js`（新增）· `routes.js` · `environment.js` · `blocks.js` · `render.js` · `translate-job.js`
  - 起因：翻译与导出一直卡在"先装 Python + PyMuPDF + Pillow"这道环境关，与 `PDF阅读插件-环境依赖降低-方案-2026-11-29.md` 的 U1/U2 一致；用户已确认 AGPL 策略为"运行时不打包 PyMuPDF，由 pip 在用户机器上装"。
  - 形态：`GET/POST /pdfdesk/toolkit`。POST 只启动后台安装并立刻返回 202，进度用 GET 轮询（`installProgress()`：phase / done / total / error / code），所以 63 MB 下载不占一个请求。
  - 安装内容与顺序：固定 `python-build-standalone` CPython 3.12.16（20261124，47 497 711 B，SHA-256 固定）→ `tar` 解到 `%LOCALAPPDATA%\dsh-pdf-workbench\python\` → 下载固定的 `PyMuPDF-1.24.14-cp39-abi3-win_amd64.whl` 与 `pillow-10.4.0-cp312-cp312-win_amd64.whl`（各自 SHA-256 固定）→ `pip install --no-index --no-deps --find-links` → 导入自检 → 写 `toolkit.json` 就绪标记。
  - **与方案的一处偏离（有意）**：方案写的是"运行时首次用到时再 pip"，实现改成"安装的一步里装完软件包"。原因：pip 走 PyPI 在网络受限的机器上会长时间挂起（本机实测），而先由 Node 的 `fetch` 把 wheel 抓到本地、再用 `pip --no-index` 装，网络与校验都在我们手里，失败面更小；代价是 63 MB 一次性下完而不是先 47 MB。
  - **第二个偏离（沙箱兼容）**：tar / pip / 自检全部把输出写文件（`stdio` 用 fd），不用管道。DSH 的 workspace-write 会拒绝管道 stdio（`spawn EPERM`），这样安装器在受限环境里也能跑，pip 失败时还能读到日志尾巴。
  - 解析顺序：`pythonCandidates()` = `MATH_DESK_PYTHON` → **就绪**的内置运行时（有 `python.exe` 且有 `toolkit.json`）→ `python` → `py`；四个调用点（`blocks.js`、`render.js`、`translate-job.js` 两处、`routes.js` 两处）从模块级常量改成每次调用时解析，装完不用重启 Host。
  - 环境探测：`detectEnvironment().python` = 就绪的内置运行时 **或** PATH 上的 Python；只有 exe、没有就绪标记的"半装"不算，避免把 pip 失败的运行时当成可用。
  - 客户端：`ToolkitRow` 一处组件，设置 → 环境与选择书库页共用；装完回调 `onToolkitReady` 直接把 `envTools.python` 置真，翻译/导出的置灰当次会话就消失。
  - **第一次真机点击后的修补（2026-11-29 22:15，用户报「安装失败」）**：
    - 事实核对：运行时其实装成了（`%LOCALAPPDATA%\dsh-pdf-workbench\python\` 有 `python.exe` + `toolkit.json`，`python.exe -c "import fitz, PIL"` 输出 `3.12.16 1.24.14 10.4.0`）。屏幕上那行「安装失败」是**旧的/误报的错误文案**：进度轮询的 `GET` 一旦有一次失败也会被当成安装失败，而且失败文案在装完后从不清除。现在轮询失败只忽略（下一拍再问），拿到 `ready:true` 立刻清空错误；真正的失败来自 Host 的 `progress.error`，并附错误码。
    - 失败可事后诊断：安装异常时往 `<LOCALAPPDATA>\dsh-pdf-workbench\python-install.log` 追加一行（时间 / 错误码 / 阶段 / 消息），浏览器关掉也查得到。
    - 下载更抗抖动：仍是 3 次 `fetch` 重试，全部失败后加一次 **HTTP/1.1（`node:https`）兜底**；归档 URL 里的 `+` 改写成 `%2B`——GitHub 的 HTTP/1.1 前对裸 `+` 会 `read ECONNRESET`，编码后两条路径一致。

- `client.js`（U3 环境三盏灯，同批）
  - 入口：设置 → 环境顶部（`EnvLights`）；明细行改为读同一份状态（`EngineRow`/`ToolkitRow` 变成纯展示）。
  - 状态单一来源：新增 `useEngineStatus()` 与 `useToolkitStatus(onReady)` 两个 hook，设置页与选择书库页各调用一次，`GET /engine`、`GET /toolkit` 全客户端各只有一处请求；工具包进度文案 `toolkitProgressText()` 由灯与明细行共用（同一时刻两处显示同一句话）。
  - 翻译灯判定：`工具包就绪 ∧ (Typst ∨ TeX) ∧ 模型可读图`；缺项按 工具包 → 排版 → 模型 的顺序给唯一动作，模型动作把设置页切到 AI 页签（`onOpenAi: () => setTab('ai')`）；为此环境页也开始加载 AI 模型目录（原来只在 AI 页加载）。
  - 样式：新增 `.md-env-lights` 一块（1px 描边 + 10px 圆角 + `--pdf-bg-sub` 底），状态点两态用 `--pdf-accent` / `--pdf-danger`，字号 13px/12px，间距 8/12px；没有新增按钮到工具条，没有改 DOM 层级与 props 契约。
  - **首次真机看到的“没有灯”（2026-11-29 23:00 用户截图）**：设置卡片是宿主 Modal，会 portal 到 `.md-root` 之外，而 `--pdf-*` 只在 `.md-root` 里声明 → 状态点的 `background`、外框的 `border` 全部解析成无效值，三行文字在、点和框不在。修法：三盏灯里每个颜色都补 `--dsw-*` 回退（`var(--pdf-accent, var(--dsw-static-blue-600))` 这类），与 `.md-env-guide-modal` 重新声明 token 的既有做法一致；并用真实 CSS 做了静态画廊在 `.md-root` 外渲染验证（浅色/深色各一张截图，见第四节）。
  - 顺手记一笔：CSS 模板里写反引号（`` `.md-root` ``）会提前结束模板字符串，`node --check` 就是这样抓出来的；静态正则测试不检查语法，所以验证顺序固定为“先 node --check，再静态测试”。

- `client.js`（`StudyHeatmapCard` · `SettingsDialog` 的「书库」页 · `shelfView`）
  - 热力图卡：`GET /study-clock/days` 只读，取 `days[].minutes` 与 `streakDays`；98 个格子按 7 行 × 14 列排，分 6 档（<10 / <20 / <30 / <60 / <120 / ≥120 分钟）。学习时钟插件不在时接口 404，卡片停在"还没有记录"，书库照常渲染。读取开关走 `readShelfShown(SHELF_HEATMAP_KEY)`（缺省显示，只有显式 `'0'` 隐藏），不再直接读 localStorage。卡片可见文案（标题/连续/空态/悬浮分钟数）走中英键；底部小时只统计**当前年份**（`days` 的 key 以 `YYYY-` 过滤），不是全部历史。
  - 年度对话框：`year` 是 state（默认当前年），内容里的 `first/last/start/weekCount/cells` 全部按它算；顶部 `.md-heatmap-yearbar` 的 ‹ › 改年，下一年在当前年禁用；换年时清空图例档位与选中日。当年摘要含连续天数，过去年份用 `heatmapSummaryPast`（只活跃天数/小时，不冒充当前连续）。`changeYear` 只改本地 state，不重新请求接口。
  - 设置页签：`libraryPane` 只加一行「书库首页」+ 两个 `aria-pressed` 开关，复用现有 `.md-settings-section` / `.md-settings-row` / `KitButton`；没有新 CSS、没有新组件、工具条按钮集合不变。中英各 7 个文案键。
  - `shelfView` 新增可选 `input.showHidden`（缺省 `true`，旧调用行为不变）：为 false 时主书架不生成 `hidden` 集合卡；`group === 'hidden'`（隐藏书架自身）与自定义书架不受影响，隐藏书仍被主书架排除。
  - 状态：`shelfHeatmap` / `showHiddenShelf` 在 Workbench 挂载时读 localStorage；toggle 写 `pdfdesk:shelfHeatmap` / `pdfdesk:showHidden`。关闭「显示隐藏书架」时若正停在隐藏书架，回到主书架并清空选中，避免停在一个已隐藏的入口里。
  - 本地显示偏好，不进 `shelves.json`、不进备份、不同步到其它设备；键缺失时与改动前完全一致（热力图显示、隐藏入口显示）。
  - **真机反馈后的修补（2026-11-29，用户报「每个书架都有热力图 / 点开是番茄钟」）**：
    - 只渲染在主书架：`Shelf` 的网格首格改为 `view.group === null ? h(StudyHeatmapCard) : null`；自定义/隐藏书架不再出现第二张卡。
    - 卡片不再打开学习时钟：删掉 `study-clock:open` 派发与监听，卡片始终是 `role="button"`，点击/Enter/Space 调 `props.onOpen`，由 Workbench 打开插件自己的 `HeatmapDialog`；打不开时不再有"看起来能点却没反应"的静态态。
    - 年度视图（`HeatmapDialog`）：当前年份 1 月 1 日到 12 月 31 日，按周日开头的 53 周 × 7 天排成网格；月份用 `Intl.DateTimeFormat` 按 `documentElement.lang` 生成，星期用窄名；数据仍来自 `GET /study-clock/days`。无数据/插件缺席时仍画空网格并给提示。
    - 六档图例：`heatLevel()` 把分钟分成 0（无记录）与 1–6 六档；底部六个点是 `<button aria-pressed>`，点一档只高亮该档并写出「天数 · 小时」，再点取消；点某一天在右下显示日期与分钟数、番茄数。`heatColor()` 只用 `--pdf-text` / `--pdf-accent` 混合，没有硬编码颜色。
    - 门户 token：`HeatmapDialog` 是宿主 Modal，会 portal 到 `.md-root` 之外；`.md-heatmap-content` 重新声明 `--pdf-*` → `--dsw-*` 的映射（与 `.md-env-guide-modal` 同一做法），否则颜色/文字在弹窗里失效。
    - 日期窗：`end = today`、`start = today - 97`（原来 `today-6 … today+91`），98 格正好过去 14 周；`study-heatmap-window-test.mjs` 用冻结时钟验证。
  - **学习时钟收起按钮**：`Panel` 的拖拽头 `onPointerDown` 对 `button/input/select/textarea/a` 提前返回，不再 `setPointerCapture` 抢走「⌄」的 click；收起事件与 `setOpen(false)` 原逻辑不变。
  - **整本书扫描**：`scanWholeBooks` 跳过 `_translated.pdf` / `_overlay.pdf`（与章节扫描 `:353` 的规则一致），产物不再生成卡片；真实书与 `Gamma_function_translate.pdf` 不受影响。

- `client.js`（`shelfView` 排序 · `Shelf` 拖拽）· `shelf-groups.js` · `reorder.js`（新增）· `routes.js`
  - `shelves.json` 每库新增可选 `main: string[]`：`sanitizeGroups` 保留并去重；普通保存（隐藏/加入/删除书架）body 不带 `main` 时 `put` 保留旧值；bootstrap 的兜底与客户端初始 state 都补 `main: []`。
  - `shelfView` 新增 `mainOrder`：主书架按 `main`（未列出的按目录序补后）、自定义按 `shelves[].books`、隐藏按 `hidden` 渲染；未知/重复 id 忽略；隐藏/已入书架的书仍从主书架排除。计数与集合卡不变。
  - 新路由 `POST /pdfdesk/reorder`：body `{ groups: { hidden, shelves }, main }`；Host 先严格校验 `hidden`/`shelves` 是数组（缺了 400，不误清空），再写 `索引.json`（存在时按 `main` 重排 `books`，其他字段保留，2 空格序列化），最后用现有 temp+rename 写 `shelves.json`。索引先写、书架写失败时用原文本回滚索引；缺索引/坏索引只返回 `missing`/`invalid`，不新建、不覆盖。
  - 拖拽：`BookCard` 带 `data-book-id`，`CollectionCard` 带 `data-shelf-id`/`data-drop`/`data-top-id`，热力图带 `data-top-id`；`Shelf` 在 pointerdown 记 pending，移动超过 4px 才激活，渲染落点线/标题 ghost、淡化源卡、给目标书架描边；点击用 capture 抑制一次，单击/双击语义不变。`reorderShelfGroups()` 是纯函数，算完 `groups`/`main` 后由 Workbench 乐观更新并 POST；失败恢复拖动前的 groups 并提示 `reorderFailed`。
  - **首次真机拖动出现“禁行图标”（2026-11-29 23:5x）**：封面是原生可拖的 `<img>`，浏览器先进入 HTML5 拖拽并显示 no-drop 光标，pointer 拖拽根本没拿到手势。修法：卡片 `draggable={false}`、封面图 `draggable={false}`、`.md-shelf` 与卡片的 `dragstart`/`dragstartCapture` 全部 `preventDefault()`，CSS 对 `.md-card`/`.md-collection` 关 `user-select`、对图片关 `-webkit-user-drag`。不改变点击/双击语义。
  - **拖动闪烁/不跟手（2026-11-30 00:0x）**：原实现每次 pointermove 都 `elementFromPoint` + 对每张卡 `getBoundingClientRect`，再 `setDrag({x,y})` 触发整个书架 re-render。改成：拖拽开始时缓存书卡/集合卡/阻塞卡/网格的 rect，之后每 120ms 才刷新一次；`targetAt` 只做纯矩形计算；ghost 位置通过 `.md-shelf` 的 CSS 变量直接移动，不再走 React state；只有落点目标变化时才 `setDrag`。这样拖到卡片/书架边界不会再反复闪。
  - **顶部卡片排序**：`Shelf` 先渲染 `topItems`（热力图 / 隐藏书架 / 自定义书架），再用书卡网格；顶部卡片带 `data-top-id`，同样走 4px 阈值、落点线、ghost 和 click 抑制。顺序存在本机 `pdfdesk:shelf-top:<书库id>:<main|shelf>`，由 `reorderTopOrder()` 计算；添加 PDF 卡没有 `data-top-id`，不可拖也不接收。
  - **出口格（U3）**：只在 `view.group !== null`（自定义/隐藏书架）的网格末尾渲染，外观与「添加 PDF」卡同一套（`.md-card md-card-add md-card-exit`：3:4 虚线框 + 中间出口箭头 + 下方标题/副标题），不是书卡、不可拖；hover 不抬升。`measureTargets` 缓存它的矩形，`targetAt` 在卡片/阻塞卡之前判断指针是否**落在格内**，只有命中才返回 `{ kind: 'exit' }`；命中时整格描边+浅底变 accent。`reorderShelfGroups` 的 exit 分支把书从 `hidden` 和**所有** `shelves[].books` 中移除，`main` 顺序不动，所以一次动作回到主书库；主书架不显示出口格，`sourceGroup === null` 时 no-op。热力图卡、添加 PDF 卡仍不接收书卡。
  - 热力图卡、添加 PDF 卡、隐藏书架卡都不是**书卡**的接收方（没有 book/shelf 数据属性或显式 blocked）；顶部卡片之间可以互相拖。跨架包含“自定义书架卡”和“出口格”，不再需要经过父书架。

- `README.md` · `安装与分发.md` · `locale/zh.json` · `locale/en.json`（U4 文档口径）
  - 原因：文档还在说“翻译需要 Python + DeepSeek API Key”，而实现已经变成“阅读零依赖、翻译/导出一键装工具包、Key 不再需要”。
  - README：环境 tab 的描述改为三盏灯；环境表拆出「阅读本身（零依赖）」与「阅读工具包（约 63 MB 一键装）」，Typst 行写明“装了 Typst 就不再需要 TeX Live”；新增「零依赖首跑」与「手动路径（PyMuPDF 安装说明）」，写明 PyMuPDF AGPL 不随包分发；FAQ 的“翻译按钮没反应”改成按三盏灯自查。
  - 安装文档：Python 小节把“一键安装”放在最前（含安装位置、卸载不删、`python-install.log`），手动 pip 作为替代路径。
  - 市场描述（`locale/**/meta.description`）：删掉“需要 Python + API Key”，改成“只阅读不需要装任何东西；翻译与导出可在设置里一键装阅读工具包；装了 Typst 就不再需要 TeX”。**市场条目的实际文案仍由 ci 在发布时同步**，这里只改随包分发的那份。
  - 纯文案通道：只改字符串与文档，不动键结构、占位符与逻辑。

## 三、受保护契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `package.json` 的 `exports` / `engines` / `dsh` | 未改 | — |
| `cordis.patch.yml` | 未改 | — |
| `/pdfdesk/*` 路由 | **新增** `/pdfdesk/toolkit`（GET 状态 / POST 启动安装）、`/pdfdesk/reorder`（POST 整组排序） | 纯新增，不改既有路由与形状；`toolkit` 在无书库白名单里，`reorder` 需要书库 |
| Host/浏览器共享事件名 | 未改 | — |
| locale 键结构 | 未改 | 文案仍在 `client.js` 的 zh/en 字典里，中英键一一对应；新增热力图/排序文案，`check-keys` 0 |
| `~/.dsh/pdfdesk/` 与 `.pdfdesk/` 存储键 | 未改 | 运行时落在 `%LOCALAPPDATA%\dsh-pdf-workbench\python\`，与 Typst 同级；不进书库、不进备份、卸载插件不删 |
| 浏览器 localStorage 显示键 | **新增** `pdfdesk:shelfHeatmap` / `pdfdesk:showHidden` | 只影响本机书库首页的显示；缺省为显示，旧用户行为不变 |
| `shelves.json` 结构 | **新增** 每库 `main: string[]`（可选） | 用户 2026-11-29 确认 B 方案；旧文件没有该字段时按空序回退，普通保存保留旧值 |
| `索引.json` 结构 | 未改字段；**新增**按 `main` 重排 `books` 的写入 | 只改数组顺序，其他字段值保留；文件按 2 空格重新序列化；不存在时不新建 |
| 标注/笔记 schema | 未改 | — |

- 新增的外部契约：`GET/POST /pdfdesk/toolkit`、`POST /pdfdesk/reorder`、`%LOCALAPPDATA%\dsh-pdf-workbench\python\toolkit.json` 就绪标记，以及 `shelves.json` 的可选 `main` 字段。旧机器/旧文件没有这些时行为与之前一致（按 PATH 找 Python、按目录序回退）。

## 四、验证记录（命令 + 退出码）

- 语法：`node --check client.js`、`node --check index.js`、`src/host/*.js` 全量 → 0。
- 契约：`check-keys.mjs` / `check-deps.mjs` / `release-guard-test.mjs` / `host-test.mjs` → 0。
- 新增 `annot-point-test.mjs`（仓库外）8 条 → 0：slot 不再上报、page-wrap 上报、单页仍报 `.md-reader-single-page`、页号实测 20.5px、slot 基准在纸面顶部偏 20.1px、偏差随页号高度线性收窄；几何量测用 client.js 里真的 `inkPointOfFree` 与真 CSS，在 headless Edge 里跑。
- 回归：`annotations` / `annotation-store` / `ink-geometry` / `ink-gestures` / `column-ink` / `continuous-far-scroll` / `continuous-page-indicator` / `continuous-preload` / `side-page-drift` / `text-box` / `mask-boxes` / `single-select` / `pen-cursor` / `ui-polish` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `split-ui` → 0。
- 顺手修了仓库外 `side-page-drift-test.mjs` 里一条**早已失效**的断言：它还在找 `reportChapterPage(bookId, code, 'side', chosen)`，而该变量在前一批已改名 `page` 并收进 `reportSide`；修前修后都不影响产品代码，不修它整批一直是红的。
- 阅读工具包（本轮新增）：
  - `toolkit-test.mjs`（仓库外）25 条 → 0：候选顺序（含 `MATH_DESK_PYTHON` 优先）、半装不算就绪、已装 reused 且零联网、校验不符只试 1 次、HTTP 错与流中断各重试到 3 次并报 `download-failed`、磁盘满报 `disk-full`、`GET/POST /pdfdesk/toolkit`（无书库 200、POST 202、跨站 403、PUT 405）。
  - `toolkit-ui-test.mjs`（仓库外，静态 + 3 组反证）→ 0：`ToolkitRow` 在两处渲染、GET/POST 接线、`onReady` 置真、翻译/导出置灰类与 `aria-disabled`、环境对话框一键安装入口、中英 19 个键齐全。
  - `no-python-first-run-test.mjs`（仓库外）10 条 → 0：PATH 清空 + 无运行时 → `python:false`；只有 exe → 仍 false；写 `toolkit.json` → 立刻 true；拆分面板保留 pdf.js 回退、缩略图优先 Host；阅读器挂载与 `envTools` 无关、打开一章不查 Python。
  - 真实网络端到端（本机，`.dsh-scratch/toolkit-e2e.mjs`）：运行时下载 + 解压 + 两个 wheel 下载 + `pip --no-index` + 导入自检 → 23 s（运行时已解压的重试路径）；随后用装好的 `python.exe` 跑 `tools/pdf_blocks.py`（233 ms，exit 0，输出真 JSON 块）与 `tools/pdf_thumbs.py`（644 ms，exit 0，产出 `p0001.jpg` / `p0002.jpg`）。
  - 真机安装（用户 2026-11-29 22:12）：`%LOCALAPPDATA%\dsh-pdf-workbench\python\toolkit.json` 为 `ready:true / python 3.12.16 / pymupdf 1.24.14 / pillow 10.4.0`，运行时导入自检 exit 0。
  - HTTP/1.1 兜底单独验证（`.dsh-scratch/http1-small-test.mjs`）：强制 `http1Only` 下载 2.5 MB 的 Pillow wheel，1 s 内通过摘要校验，随后按预期停在 `extract-failed`（wheel 不是 tar.gz）——证明兜底传输本身可用；本机对 github release 资源时通时不通（多次 `ECONNRESET` / 挂起），22:2x 复跑 47 MB 时正好赶上网关不通，属网络而非代码。
  - 依赖声明回归：`env-surfaces-test` / `env-guide-test` / `env-guide-style-test` / `missing-package-hint-test` / `copyright-and-deps-test` / `split-thumbs-route-test` / `split-thumbs-client-test` / `split-page-preview-test` → 全 0（`copyright-and-deps-test` 原先红的 2 条已由 T-12 文档口径修绿）。
  - 新增 `env-lights-test.mjs`（仓库外，静态 + 3 组反证）→ 0：三盏灯存在、阅读恒亮、翻译灯三项与、缺项动作顺序、选模型切页签、环境页加载模型目录、`GET /engine` 与 `GET /toolkit` 各只有一处请求、两处界面共用两个 hook、明细行不再自己请求、样式块只用 `--pdf-*` 且无硬编码颜色、中英 13 个键齐全。
  - `env-surfaces-test` / `toolkit-ui-test` 跟着改名同步（`EngineStatusRow` → `EngineRow` + `useEngineStatus`，`ToolkitRow` 改读 `state`），窗口放宽到容纳三盏灯，断言没有放宽。
  - 三盏灯静态画廊（`.dsh-scratch/lights-gallery.mjs`：抽 client.js 真实 CSS，故意放在 `.md-root` 之外渲染，复现宿主 Modal 的 portal 环境）→ `.dsh-scratch/tester-u1/lights-light-1280.png` 与 `lights-dark-1280.png`：蓝点=就绪、红点=缺排版引擎并带「装 Typst」、外框与底色都画出来；浅色/深色对比正常。
- 书库显示设置（本轮新增）：
  - `shelf-show-hidden-test.mjs`（仓库外）20 条 → 0：`readShelfShown` 缺省/`'1'`/`'0'`/localStorage 抛错；`showHidden` 缺省仍出隐藏入口、false 时主书架无入口且隐藏书仍排除、隐藏书架自身不受影响、自定义书架不受影响、隐藏书全被藏住时读作空书架；静态接线（中英 7 键、两个存储键单点定义、Workbench→`shelfView`→SettingsDialog 的 props、两个 toggle 的写入、热力图卡的读取门）。
  - 回归：`shelf-visibility-test` / `shelf-view-single-source-test` / `shelf-whole-form-test` / `shelf-breadcrumb-test` → 0。
  - 修了仓库外 `shelf-view-single-source-test.mjs` 的**陈旧桩**：它用固定参数表 eval `Shelf`，热力图卡接入后缺 `StudyHeatmapCard` 参数，渲染冒烟直接 `ReferenceError`；补一个同名桩参数后恢复，断言一条没改。
  - 修了仓库外 `reading-memory-test.mjs` 的一条**陈旧断言**：它还在找 `const PAGE_PRELOAD_LIMIT`，而该常量在 v1.5 已改成可设置的 `readPageCacheLimit()`；改成同一意图的函数名（`reading-memory-test` → 0），产品代码未动。
  - `study-heatmap-window-test.mjs` 6 条 → 0：冻结 2026-11-29，start 2026-08-24 / end 2026-11-29 / 98 天；旧的 `+97` 已不在源码里。
  - `study-clock-ui-test.mjs` 13 条 → 0：热力图只在主书架；卡片打开插件自己的 `HeatmapDialog`（不再派发/监听 `study-clock:open`）；年度网格有月/星期标签；六个图例点是可点按钮；卡片/对话框共用 `heatLevel`；卡片可见文案走中英、底部按当年过滤；年度图有 ‹ › 翻年、当前年禁用下一年；收起按钮不再被拖拽头抢 click。
  - `whole-artifacts-test.mjs` 7 条 → 0：`整本/` 的 base + `_overlay` + `_translated` 只留 base；根目录与 `分片/` 的 `_overlay` 也不成书。
  - `shelf-view-single-source-test.mjs` 新增渲染断言：主书架 1 张热力图、自定义/隐藏 0 张（19 条 → 0）。
  - 年度热力图静态画廊（`.dsh-scratch/heatmap-gallery.mjs`：抽 client.js 真实 CSS，故意放在 `.md-root` 之外复现 Host Modal 的 portal）→ `.dsh-scratch/tester-u1/heatmap-{light,dark}-{1280,1600,1920}.png` 六张：月份/星期标签、53 列网格、六档图例、选中档描边、浅色/深色都正常，三档宽度无溢出（窄屏由 `.md-heatmap-scroll` 横向滚动）。
- 书架拖动排序（本轮新增）：
  - `u1-reorder-test.mjs`（仓库外）13 条 → 0：索引 `books` 按 `main` 重排且元数据保留、`shelves.json` 存 `main`、普通保存保留 `main`、损坏索引只报告不写、缺索引不新建、书架写失败回滚索引、`sanitizeGroups` 去重。
  - `u1-shelf-order-test.mjs`（仓库外）6 条 → 0：主/自定义/隐藏按存序、未知/重复 id、隐藏与已入书架过滤、计数不变。
  - `u2-drag-test.mjs`（仓库外）26 条 → 0：`reorderShelfGroups` 的主/自定义/隐藏重排、跨架移动、主书架归档保持主序、拖到自己/当前书架/未知书架为 no-op、出口格清掉 hidden+所有 shelves；顶部卡片顺序 `reorderTopOrder` 与按库/按架存储；静态接线（data 属性、4px、click 抑制、落点线/ghost、热力图/添加卡不接收、Workbench POST、原生 drag 已禁用、添加卡无 `data-top-id`、出口格无拖拽 id）。
  - `u2-drag-dom-test.mjs`（仓库外）9 条 → 0：用真实 `Shelf` 指针处理器 + 假 DOM 跑「2px 不算拖 / 真拖上报 / 目标位置 / 拖后 click 只吞一次 / 顶部卡片拖到另一张前 / 落在出口格上报 exit」。
  - `shelf-view-single-source-test.mjs` 新增 3 条排序断言（自定义/隐藏/主序），19 条 → 0。
  - `shelf-visibility-test.mjs` 的 `saveShelfGroups` 窗口从 200 放宽到 600 字符：U1 在 return 前加了保留 `main` 的 setState，意图不变，断言未放宽。
  - 回归：`host-test` / `shelf-show-hidden-test` / `shelf-whole-form-test` / `shelf-breadcrumb-test` / `shelf-add-pdf-test` / `shelf-add-to-test` / `shelf-nested-create-test` / `shelf-visibility-test` → 0。

## 五、未覆盖 / 风险 / 需要手测

> **本批完整手测清单**：`docs/changes/手测清单-2026-11-29.md`（T-08 落笔 / T-09 工具包 / T-10 三盏灯 / T-11 热力图 / T-12 文档），逐条勾选即可。

- **需重启 DSH 手测（连续模式）**：连续模式下用笔（应从笔尖落笔，纸面顶部不再往下偏）、橡皮（只擦光标覆盖处）、文字框与直线/矩形（起笔点=十字中心）；再切单页模式对照，两处落点应一致。
- **阅读工具包：用户手测结论（2026-11-29 22:32）**：重启后设置 → 环境显示「已就绪」，整章翻译可用，用户确认「可以使用」。**未逐项确认**：卸载/重装插件时运行时保留、断网时的失败提示与「重试安装」、选择书库页那行安装入口（与设置页共用同一组件）。
- **需重启 DSH 手测（书库显示设置）**：(1) 设置 → 书库 有两个开关，默认都开；(2) 关「显示热力图」→ 关掉设置后主书架第一格消失，再开回来恢复；(3) 先用「隐藏所选」藏一本书 → 关「显示隐藏书架」→ 主书库不再有「隐藏书籍」卡；再开回来，卡片与里面的书都在；(4) 停在隐藏书架时关掉这个开关 → 自动回到主书库，书仍隐藏；(5) 刷新页面，两个开关保持上次选择。
- **热力图卡：日期窗/中英/当年总计已完成（2026-11-30）**：日期窗是 `today-97 … today`；卡内标题/连续/空态/悬浮分钟数走中英键；底部小时只统计当前年份。年度对话框可 ‹ › 翻年，过去年份用无连续的摘要。月份/星期仍用 `Intl` 跟随文档语言，不单独做按键；这是有意取舍。
- **需重启 DSH 手测（热力图/学习时钟/整本书）**：(1) 主书架只有一张热力图，进自定义/隐藏书架不再出现；(2) 点热力图卡展开**年度热力图**（不是番茄钟），Enter/Space 同样；顶部 ‹ › 能翻到往年、当前年不能再往后；(3) 底部六个点逐个点：只亮该档并显示「天数 · 小时」，再点取消；(4) 点某一天，右下显示日期/分钟/番茄；Esc 或 × 关闭；(5) 卡片下方是「连续 N 天 · 今年共 X 小时」，英文界面显示英文；(6) 点学习时钟右上「⌄」能收起（重点：以前没反应）；(7) `整本/` 只显示一本 15 Puzzle（原书），`_overlay` / `_translated` 不再成卡。
- **需重启 DSH 手测（书架拖动 U1/U2/U3）**：(1) 主书架按住一张书卡拖到另一张卡前/后，出现落点线，松手后顺序保留，刷新还在；拖动过程应跟手、不闪、不出现禁行/not-allowed 光标；(2) 只点不拖/移动不到 4px 仍是单击选中，双击仍是打开；(3) 进自定义书架拖动，顺序保留；隐藏书架同样；(4) 从主书架把一本拖到某个「自定义书架」卡上，书进入该架、主架消失、计数 +1；(5) 从自定义书架拖到子书架卡，源架少一本、子架多一本；(6) 拖动书架卡/热力图卡/隐藏书籍卡，能在顶部卡片区互相换位，刷新后保持；「添加 PDF」卡固定不能拖；(7) 拖到热力图卡、添加 PDF 卡、隐藏书架卡上不接收（源卡回位）；(8) 自定义书架末尾有「移出书架」格、隐藏书架末尾是「移出隐藏」格：把书拖进格内松手，书离开该架回到主书库；拖到格子外不移动；主书架没有出口格；(9) 断网或把 `shelves.json` 临时设为只读后拖动，界面应恢复原顺序并提示「顺序没有保存」。
- **干净机器整条首跑（U1 的验收物）**：本机无法真正证明"没有 Python 的机器"，只能证明探测与代码路径；用户 2026-11-29 表示暂时没有新机可测，这一条**挂起**。有干净 Windows/VM 时按此步骤补记录：载入示例书 → 打开一章 → 划一笔 → 框选一处问 AI → 拿到带章名页码的回答 → 刷新后批注还在，并记录耗时。
- 双语栏（`ColumnInk`）用自己的一套坐标，不在本次范围内，未单独验证。
- 页号那一行仍占 20.5px 版面（视觉上没变），只是不再算作纸的一部分；以后若把页号挪出纸面或隐藏，`pageNodes` 的基准不受影响。
- 静态核验只能证明"基准换对了"，真机手感（尤其触屏/压感笔）仍需人点。
- **运行时维护成本**：CPython 3.12.16、PyMuPDF 1.24.14、Pillow 10.4.0 与三个 SHA-256 都写死在 `src/host/python-install.js`；升级要同时改 URL、字节数与摘要，建议一年一升。
- **只支持 Windows x64**：非 win32 直接报 `unsupported` 并提示手动装 Python；没有做 macOS/Linux 的端口。
- **镜像/代理**：wheel 从 `files.pythonhosted.org`、运行时从 GitHub Releases 取；公司网络若只允许某个镜像，需要另做配置（本轮不做）。
- **三盏灯：待重启后看一眼**（客户端不能热更）：(1) 设置 → 环境顶部出现带描边的圆角框与三行灯，就绪为蓝点、缺失为红点；(2) 翻译灯在当前状态应显示 `工具包 3.12.16 · Typst 0.15.1 · <模型>`，缺项则列出缺项并给按钮；(3) 浅色/深色、1280/1600/1920 下不溢出、不挤压明细行。静态画廊已出图（`.dsh-scratch/tester-u1/lights-light-1280.png` / `lights-dark-1280.png`，见第四节），真界面仍要人眼过一遍。
- **`copyright-and-deps-test` 的两条历史红断言已修（T-12）**：README 补回「PyMuPDF 安装说明」字样与“装了 Typst 就不再需要 TeX Live”表述（v1.5.x 重写 README 时丢了这两句），测试与断言一条没改；`copyright-and-deps-test` 现为全 0。
- **本机网络对 github release 资源不稳定**：多次出现 `ECONNRESET`、`content-length` 不符与连接挂起；安装已有 3 次重试 + HTTP/1.1 兜底，仍失败时按钮会变成「重试安装」，原因写在 `<LOCALAPPDATA>\dsh-pdf-workbench\python-install.log`。换网络或稍后重试即可；已解压的运行时不会重下。
- **`copyright-and-deps-test` 仍有 2 条红的（改动前就红）**：README 缺「PyMuPDF 安装说明」字样与"装了 Typst 就不再需要 TeX"表述——README 在 v1.5.1/1.6.x 重写时丢了这两句，属文档口径（U4），本轮按"范围外只记录"没有顺手改。
- **`host-test.mjs` 的假 ctx 补了 `provide()`**：`index.js` 上一批新增 `ctx.provide('pdfdesk', …)` 后，仓库外测试桩没有这个方法，整批一直红；只补桩，没有改产品代码与断言。

## 六、版本建议与 CHANGELOG 草稿

- 版本建议：**minor 1.7.0**（新增一键安装与置灰引导，属功能变化；若想先只发落笔修复，可拆成 1.6.2 + 1.7.0 两次）；是否发布由用户明确指令。
- CHANGELOG 草稿：
  - 新增：设置 → 环境与选择书库页可一键安装「阅读工具包」（便携 Python + PyMuPDF + Pillow，约 63 MB），后台下载、校验、安装，失败可重试；装好后翻译与导出立刻可用，不用重启，也不用碰命令行。
  - 新增：设置 → 环境的顶部换成三盏灯——阅读恒亮（内置 pdf.js，不装任何东西）；翻译一眼看出缺工具包 / 缺排版引擎 / 缺可读图模型，并直接给对应按钮；排版显示当前引擎。
  - 新增：书库主书架的学习热力图封面卡（14 周微格、连续天数与合计小时）；设置 → 书库 可关掉热力图与「隐藏书籍」入口，只影响本机显示。
  - 新增：点热力图卡展开年度热力图——12 个月 × 7 天的方格、月份/星期标签、六档可点图例、顶部 ‹ › 翻年；点一档只看该档并显示天数/小时，点某天显示日期与时长。
  - 改进：热力图卡与年度对话框的可见文案走中英；卡片底部改为「今年共 X 小时」；过去年份不显示当前连续天数。
  - 修复：热力图卡只在主书架出现；点卡片不再打开番茄钟；日期窗改为过去 14 周（原来只显示 6 天过去数据、91 格在未来）。
  - 新增：书架可以拖动排序——按住书卡拖过 4px 出现落点线，松手后主书架/自定义/隐藏书架记住顺序；拖到「自定义书架」卡上即移入该架；书架卡/热力图卡/隐藏卡也能在顶部互相排序；自定义/隐藏书架末尾的「移出书架」格把书一次送回主书库；写盘失败会恢复原顺序并提示。
  - 修复：学习时钟面板的收起按钮点击无反应（拖拽头把按钮的 click 抢走了）。
  - 修复：`整本/` 里的 `_translated` / `_overlay` 产物不再显示成额外的书（一本 15 Puzzle 由三张卡恢复为一张）。
  - 改进：缺少阅读工具包时，「整章翻译」与「导出」置灰但仍可点，点开是安装引导；文案统一说「阅读工具包」，不再只写 Python / TeX。
  - 修复：连续模式下落笔位置比光标低（纸面顶部约 20px，越往下越小），笔、橡皮、文字框与图形工具都受影响；现在按纸面本身换算，与单页模式和右侧预览一致。

## 七、给 ci 的审阅清单

- [ ] 本项 diff 只有 `client.js`（`ContinuousView` 页槽的 `ref`：`onPageNode` 从 slot 移到 page-wrap，约 10 行）与 `docs/changes/next.md`；`package.json`、`cordis.patch.yml`、`src/`、`tools/` 未动。
- [ ] 客户端没有新增/删除按钮，没有改 DOM 层级、状态、事件、props 签名、路由、locale、存储键；标注 schema 与坐标系语义不变，旧标注无需迁移。
- [ ] 验证命令与退出码与第四节一致；`annot-point-test.mjs` 是新增回归，仓库外运行。
- [ ] 仓库外 `side-page-drift-test.mjs` 的断言修复已写进第四节，属"测试跟着改名同步"，没有放宽判定。
- [ ] 阅读工具包：只新增 `/pdfdesk/toolkit`，既有 `/pdfdesk/*` 形状未变；运行时与 wheel 的版本、URL、字节数、SHA-256 全部写死在 `src/host/python-install.js`，PyMuPDF 由 pip 在用户机器上装（AGPL 边界，用户 2026-11-29 已确认"不打包"）。
- [ ] 客户端只新增一个 `ToolkitRow` 组件与置灰类 `.md-btn-unavailable`（1 条 CSS），按钮集合不变（工具条没加按钮）。
- [ ] 书库显示设置：diff 只在 `client.js`（热力图卡读取统一走 `readShelfShown`、`shelfView` 可选 `showHidden`、`SettingsDialog` 的「书库」页与两个切换、Workbench 的两个状态与 toggle）与 `docs/changes/next.md`；未动 `shelves.json`、路由、locale 文件、工具条按钮；新增两个 localStorage 键缺省显示，旧数据与旧行为不变。
- [ ] 热力图卡：日期窗为过去 14 周；只渲染在主书架；点击不再派发 `study-clock:open`，由 Workbench 的 `heatmapOpen` 打开 `HeatmapDialog`。年度网格、六档图例、日期详情均在 `client.js`，没有新增路由、存储键或依赖；新增 12 个中英文案键与 `.md-heatmap-*` CSS（门户里重新声明 `--pdf-*` → `--dsw-*`）。
- [ ] 学习时钟收起按钮：只改 `packages/study-clock/client.js` 的 `onGrab` 守卫（按钮等控件不参与拖拽），没有改面板结构、状态或事件名。
- [ ] 整本书扫描：`src/host/index-source.js` 的 `scanWholeBooks` 跳过 `_translated.pdf` / `_overlay.pdf`，与章节扫描既有规则一致；索引、目录结构、书 id 均未改，旧库重新扫描即可恢复。
- [ ] T-10 只动 `client.js`：三盏灯（`EnvLights`）+ `useEngineStatus`/`useToolkitStatus` 两个 hook + 一块 `.md-env-lights` CSS；没有新增路由、依赖或工具条按钮，`GET /engine`、`GET /toolkit` 的请求次数没有增加（全客户端各 1 处）。
- [ ] T-12 只动文档与 `locale/**` 的字符串值（README、`安装与分发.md`、`meta.description`）；没有改 locale 键结构、`package.json`、`cordis.patch.yml`；顺带让 `copyright-and-deps-test` 两条历史红断言转绿（测试与断言未改）。市场条目文案仍由 ci 在发布时同步。
- [ ] 书架拖动 U1/U2：`shelves.json` 每库新增可选 `main`（用户确认 B）；`shelfView` 按 `main`/`shelves[].books`/`hidden` 排序；`POST /pdfdesk/reorder` 校验整组、先写 `索引.json`（存在时只重排 `books`）再写 `shelves.json`，失败回滚索引；书卡拖拽只在 `client.js` 的 `Shelf`/`reorderShelfGroups`。顶部卡片（热力图/隐藏/书架）顺序只存本机 localStorage `pdfdesk:shelf-top:*`，不写 `shelves.json`；添加 PDF 卡没有 `data-top-id`，不可拖。没有新增工具条按钮或依赖。
- [ ] U3 出口格：只在自定义/隐藏书架网格末尾渲染 `div[data-exit]`，`targetAt` 只认格内落点；`reorderShelfGroups` 的 exit 分支清掉 `hidden` 与所有 `shelves[].books` 归属，`main` 不动，所以一次回到主书库；主书架不显示、`sourceGroup===null` 为 no-op；热力图/添加卡仍不接收。
- [ ] 版本号、tag、push、npm、Release 均未动（建议 minor 1.7.0，等用户指令）。

---

## 2026-11-30 · T-20261130-A 回答契约 + 三档菜单（工作区，未提交）

> 交接：工作区根 `PDF阅读插件-交接-2026-11-30.md`（接手先读；含「＋答疑」无反应的诊断步骤）。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **「＋ 答疑」可以直接选档位**：章节面板和阅读器工具条两处，悬停或点击「＋ 答疑」都会出现快答 / 精读 / 长文三档，每档带一句说明；点一档就按该档新建答疑会话。章节面板的提取/习题两组也把原来的「新建 / 另起 / 导入」收成一个按钮 + 菜单；阅读器工具条保留「＋ 提取」「＋ 习题」两个直接按钮。
2. **会话行尾显示档位徽标**：新建的答疑会话在列表里带「快答 / 精读 / 长文」小标；标题不变，旧会话没有徽标。
3. **答疑换了回答方式**：开场像杂志导语/视频开场（场景或数字、可视化动作、记忆句），再给动机与钩子、关键想法、精确定义、例子、边界；快答 ≤250 字、不翻页；精读 ≤700 字、可引页码；长文写成能独立读的短文并落 PDF，对话只留三行。
4. **长动机自动配导读**：动机一段讲不清时，自动生成 1–2 页《动机导读》放本章产物目录，正文只留一句“先读导读” + 一句话版；长文的导语就是导读，不再单独生成。
5. **Esc 一次只关一层**：档位菜单开着时按 Esc 只收起菜单，阅读器留在原处；菜单关掉后再按一次 Esc 才关闭阅读器。（此前一次 Esc 会把菜单连同阅读器一起关掉。）

### 二、内部与契约变化

- `client.js`
  - `SESSION_TIERS` / `SESSION_TIER_PREFIX = 'pdfdesk:tier:'` / `readSessionTier` / `writeSessionTier`：档位只存本机，按 session id 记；导入/链接来的会话没有档位就不显示徽标。
  - `SessionGroupMenu`：每组一个按钮 + `position: fixed` 弹层；悬停 120ms 开、移出 200ms 关，点击/回车立即开，Esc 与外点关闭；Q&A 组三档 + 导入，提取/习题组新建/另起/导入。弹层自身也挂 `onMouseEnter`/`onMouseLeave`：指针从按钮移进固定定位的弹层时取消关闭计时器，避免 200ms 后被误关。
  - `ReaderBar`：把原有的 `＋ 答疑` 按钮换成同一个 `SessionGroupMenu`（阅读器没有导入，隐藏导入行）；`readerNewSession` 增加 tier，`onNewSession` 把 opts 透传；章节面板与阅读器工具条共用一套三档逻辑。
  - `ChapterSessions`：行尾徽标；`items.map(item => row(item, mode))`。
  - `resumeOrCreate`：新增 `tier`；当前会话档位不同就绕过 resume，直接新建；`createSession` 写档位、把 tier 传进 `seedFor`。
  - `sessionSeedText`：新增 `tier` 参数；有档位时追加 `qaContract` + `tierSeed.<tier>` 两行；无档位（旧会话/提取/习题）不加。
  - `seedExistingSession`：从本地映射读回档位，重贴 seed 时保持一致。
  - Workbench `onNewSession`：把 `opts.tier` 传给 `resumeOrCreate`。
  - 阅读器快捷键 effect（`reader !== null` 时挂在 `window` 捕获阶段的 `keydown`）：`closeReader` 前先查 `document.querySelector('.md-session-menu')`，菜单开着就把这次 Esc 让给菜单（菜单自己在 `document` 捕获阶段关自己），避免一次 Esc 关掉菜单和阅读器两层。
  - 新增 `.md-session-menu*`、`.md-session-tier` CSS；只用 `--pdf-*`（带 `--dsw-*` 回退），1px 描边、一档阴影、10px 圆角。
- `tools/规范/02_答疑.md`：四段式替换为发生学顺序（具体场景/问题 → 动机 + 钩子 → 同一动作 → 多场景对上 → 定义 → 例子 → 边界）；新增“视频/杂志级”引入标准、三档、导读、取证、删减顺序、自检；附录保留卷积样例。
- `client.js` 的 zh/en 字典：各新增 12 个键（`tier.*`、`tierHint.*`、`tierSeed.*`、`tierBadgeHint`、`sessionMenuHint`、`qaContract`），`check-keys` 0。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| 会话标题格式 | 未改 | `[书 id 章号] 答疑`；档位不进标题 |
| 路由 / 存储 schema | 新增浏览器 localStorage `pdfdesk:tier:<sessionId>` | 只影响本机徽标；缺省无档位，旧会话不变 |
| Host/浏览器共享事件 | 未改 | — |
| locale 键结构 | 新增 12 个中英配对键 | `check-keys` 0 |
| 工具条按钮集合 | 未改 | 章节面板的组内按钮 3 → 1 |
| `02_答疑.md` | 替换答疑章节 | 提取/习题规范（01/03）未动 |

### 四、验证记录（命令 + 退出码）

- `node --check client.js` → 0；`node --check index.js` → 0；`src/host/*.js` 全量 `node --check` → 0。
- `node .dsh-scratch/check-keys.mjs` → 0（missing zh/en: none）。
- `node .dsh-scratch/check-deps.mjs` → 0（forward references: none）。
- `node .dsh-scratch/host-test.mjs` → 0。
- `node .dsh-scratch/ui-polish-test.mjs` → 0。
- `node .dsh-scratch/ai-mode-test.mjs` → 0（第 54 行断言从 `readAiMode() === 'daily')` 放宽为 `readAiMode() === 'daily'`，因为调用点多了一个 tier 参数；仍验证调用点读取模式）。
- `node .dsh-scratch/tier-check.mjs`（新增，仓库外）→ 0：14 条，覆盖菜单定义/接线、档位写入与回读、同档 resume、seed 追加、中英键配对、02 规范关键词；2026-11-30 下午补 2 条 Esc 让层断言（共 16 条）→ 0。
- `session-seed-test.mjs` 仍红，原因与本次无关：它还在找 `WHOLE_CHAPTER_LINE`，该常量在更早的“风格提示词”改动里已移除；本批没有动这条测试，也没有动那处代码。

**真机复现（2026-11-30 16:40–17:05，隔离宿主 + 无头 Edge，1440×950，数学模式）**

做法：在 `.dsh-scratch/hometest` 建独立 `DSH_HOME`，`dsh plugin --profile web add link:…/math-desk` 装上本插件，复制真实 `~/.dsh/pdfdesk/{libraries,state,shelves}.json`，用 `dsh --profile web --port 51999` 起第二个宿主，真实浏览器走 CDP 复现。命令与会话脚本都在 `.dsh-scratch/hometest/`（`drive.mjs`、`menu-repro*.mjs`、`acceptance.mjs`、`esc-test3.mjs`），截图在 `.dsh-scratch/tester-u1/`。

- 阅读器工具条「＋ 答疑」：悬停 450ms → `aria-expanded=true`，弹层 236×152 出现在按钮下方（贴底时自动翻到上方）；指针移到第一行仍保持打开（hover 守卫生效）；移开 500ms 关闭；点击打开。
- 章节面板「＋ 答疑」：弹层给出 快答/精读/长文/导入 四行；点「精读」→ 新建会话 `[袁荣常微分方程 c05] 答疑`，行尾出现「精读」徽标，顶部提示“已把本章与 PDF 信息放进新会话的输入框”。
- 「＋ 提取」菜单：新建/另起/导入 三行，点外部关闭。
- 键盘：按钮聚焦后 Enter 打开弹层；指针从按钮移进弹层行内不关闭。
- **Esc（本次修的 bug）**：菜单 + 阅读器都在时，修前一次 Esc 把两者一起关掉（阅读器快捷键在 `window` 捕获阶段先跑并 `stopPropagation`，菜单在 `document` 捕获阶段的 Esc 收不到）；修后 Esc #1 只关菜单、阅读器仍在，Esc #2 才关阅读器——`esc-test3.mjs` 实测 `menu:false reader:true` → `reader:false`。
- **旧 client 结论**：同一份磁盘代码在隔离宿主里三档菜单、悬停/点击/Esc 全部正常，说明“真机点「＋ 答疑」没反应”不是当前代码的行为；用户端跑的是 16:23:46 启动时加载的旧 client（最后一次代码改动在 16:29:07）。隔离宿主上**整页刷新**（`Page.reload` 且 `ignoreCache`）就能加载到新 client，不需要重启宿主；桌面端是否同样只需刷新未验证，按 `AGENTS.md` 仍先重启 DSH。

### 五、风险 / 未覆盖

- **客户端加载**：按 `AGENTS.md` 必须先重启 DSH 才能看到菜单/徽标；隔离宿主上实测“整页刷新”也能把新 client 拉起来（未在桌面端验证），所以重启后仍看不到新行为时，让用户对页面再做一次硬刷新并确认 DevTools 里有 `SessionGroupMenu`。两处入口（章节面板、阅读器工具条）都要试。
- **弹层位置**：用 `position: fixed` + 视口高度估算翻转；窗口很矮或面板缩放极端时可能贴边，需真机 1280/1600/1920 看一眼。
- **悬停/触屏**：桌面悬停 120ms 开、移出 200ms 关；触屏用点击。若触屏设备先触发 mouseenter 再触发 click，第一次点可能“开了又关”，需要真机确认后调 `onClick` 的 `open` 判断。
- **同档 resume**：`resumeOrCreate` 只比较本地映射；导入/链接的会话没有映射，点同档会新建而不是续接。可接受，但要在手测里说明。
- **模型是否遵守档位行**：seed 只是强提示；快答可能仍写长。需要同一问题跑三档各一次，观察长度、翻页、PDF 行为。
- **档位 seed 未真机回读**：点「精读」后草稿只在新会话输入框里（未发送不落盘），隔离宿主没装模型、也不便于发消息，所以“首条含回答档位：精读”仍只由 `tier-check.mjs` 静态断言覆盖，需要用户手测第一句话。
- **`02_答疑.md` 是工作区规范**，不在插件包里；换机器/换工作区时这份规范不会自动跟过去，需要用户自己保留。

### 六、手测清单（重启 DSH 后）

1. 打开一章 → 章节面板与阅读器工具条各悬停一次「＋ 答疑」→ 都出现快答/精读/长文；点精读 → 新会话首条含“回答档位：精读”。
2. 会话行尾出现「精读」徽标；标题仍是 `[书 c04] 答疑`。
3. 同一问题分别用快答/精读/长文各问一次：快答不翻页、≤250 字；精读 ≤700 字；长文落 PDF、对话三行。
4. 「＋ 提取」「＋ 习题」菜单：新建/另起/导入都能用。
5. Esc 分两层：菜单开着按 Esc 只收菜单、阅读器不动；再按一次才关阅读器。点外部、触屏点击都能开关；1280/1600/1920 明暗不溢出。

---

## 2026-11-30 · T-20261130-B 整章共享前缀修复（工作区，未提交）

> 交接：工作区根 `PDF阅读插件-交接-2026-11-30.md` 顶部的 17:20 段。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **新建会话真的带着整章正文了**。以前「＋ 答疑 / 提取 / 习题 / 通用」背后的隐藏「基础会话」既没有模型、提示词里也没有章节全文的路径，跑出来是一个错误回合；分叉出来的会话前缀是空的，而且坏缓存被当成可用，之后一直复用。现在基础会话用部署默认模型去读提取好的全文，失败就不记账、直接退回普通会话（和以前看得见的行为一致），下次再点会重新准备。
2. **不会再悄悄留下坏缓存**。基础会话没读完（模型报错、回合没完成、一个工具都没调用）时，不写 `sessions.json`，把基础会话归档并释放，下次点同一章会重新准备。
3. **旧缓存自动重建**。`sessions.json` 加了 `format: 2`；11-30 及以前留下的共享前缀映射一律视为过期，下次点对应章节时重建（只把旧的 `sessions.json` 移到 `.pdfdesk/cache/.stale/`，不删除；`text.md` 留在原处）。注意：**旧的分支会话本身还在会话列表里**，新建的是另一条同标题会话。

### 二、内部与契约变化

- `src/host/base-session.js`
  - `baseReadPrompt()`：标题为空时也一定写出 `请先读这一章的章节全文文件：<path>。`（原来是 `请`，路径整段丢失）。
  - `ensureBaseSession()`：新增必填 `agentOptions: { provider, model }`，直接传给 `agents.create({ sessionId, meta, agentOptions })`；缺模型时抛 `no-model`，不再创建注定失败的会话。
  - 新增 `turnEndKind()` / `turnEndMessage()`：从 `turn/end` 的 `data.reason`（兼容旧的扁平 `reason`）读结束原因；只有 `completed` 算成功，`error` 带上 `LlmFailure.message`。
  - 新增「读过东西」判据：日志里必须至少有一条没有 `error` 的 `tool/result`，否则按 `base-failed` 处理（防止模型只回 READY、前缀仍为空）。
  - 失败路径统一「归档 + dispose」后再抛错；`no-boundary` 现在也会 dispose，不再泄漏一个活着的空 agent。
- `src/host/routes.js`（`POST /pdfdesk/base-session`）
  - 从目录解析书名/章名并传给基础会话（`resolveChapter(await catalog(), …)`）。
  - 通过 `services.agentOptions()` 取部署默认模型，传进 `ensureBaseSession`。
  - 新增错误码映射：`no-model` → 503、`base-failed` → 502（客户端按既有逻辑回退普通会话）。
- `index.js`：`sessionServices()` 增加 `agentOptions: () => resolveChoice(null)`（只读部署默认，不写回）。
- `src/host/chapter-sessions.js`
  - 新增 `CHAPTER_SESSIONS_FORMAT = 2`；`withBaseSession()` 写入 `format`，`chapterSessionsStale()` 把旧格式判为过期（触发重建 + `.stale` 归档）。
  - `staleChapterSessions()` 只移动 `sessions.json`，**不再移动 `text.md` / `text.md.meta.json`**：路由是先 `prepareChapterText` 再 `ensureBaseSession`，如果把正文一起挪走，基础会话的提示词会指向一个已经不存在（或刚被挪走）的文件。旧正文本来就随 PDF 变化被覆盖，归档没有价值。
- 客户端未改（`client.js` 的 `ensureSharedBranch` 复用原回退逻辑）。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由形状 | 未改 | 仍是 `POST /pdfdesk/base-session`，请求/响应字段不变；新增两个错误码 |
| `.pdfdesk/cache/.../sessions.json` | 新增字段 `format` | 旧文件无该字段 → 视为过期并移到 `.stale`；`base` / `pdf` / `branches` 结构不变 |
| 宿主会话创建 | 基础会话多传 `agentOptions` | 只影响隐藏基础会话，不写部署默认；普通会话创建路径未动 |
| locale 键 / 工具条按钮 / 存储键 | 未改 | — |

### 四、验证记录（命令 + 退出码）

- `node --check client.js` / `index.js` / `src/host/*.js` → 0。
- `check-keys` / `check-deps` / `host-test` / `ui-polish-test` / `ai-mode-test` / `tier-check`（16 条）→ 0。
- `chapter-sessions-test` / `shared-prefix-test` → 0。
- `base-session-test.mjs` → 0，新增断言：`agentOptions` 透传、旧标题缺失时提示词仍带路径、缺模型 `no-model`（且不创建会话）、错误回合 `base-failed`（不写 map、归档、释放）、回合完成但零 `tool/result` → `base-failed`。
- `base-route-test.mjs` → 0，新增断言：基础会话拿到默认模型；提示词包含真实 `text.md` 路径且不再是旧的 `请` 形状；把测试事件补成真实形状（`turn/end` 带 `data.reason.completed` + 一条 `tool/result`）。
- **隔离宿主端到端（真实 HTTP，非单测）**：`中国剩余定理 c01`，预置 `text.md` 后 POST `/pdfdesk/base-session`
  - 修复前：`200 {"ok":true,"base":…,"branch":…}`，并写出 `sessions.json`（`format` 缺失、`atSeq=16`），基础会话日志是一个 `MISSING_CREDENTIAL` 错误回合、零 `tool/result`、零正文页。
  - 修复后（同样的无凭据环境）：`502 {"code":"base-failed","message":"llm-deepseek: no API key …"}`，**没有**写 `sessions.json`，基础会话被归档。
  - 该环境没有 API Key，所以「模型真的读完并回 READY」的成功路径无法端到端跑；成功路径由单测（注入假的 completed 回合 + tool/result）覆盖，真机需要用户带 Key 验收。
  - **过期重建的顺序**也单独验过：预置一份旧格式 `sessions.json` 再 POST 同章 → 旧 map 进 `.stale/中国剩余定理/c01/<ts>/sessions.json`，`text.md` 与 meta 仍在原处，随后同样以 502 结束且不写新 map（修 `staleChapterSessions` 之前，这里会把刚提取的正文一起挪走）。

### 五、风险 / 未覆盖

- **必须重启 DSH**：改的是 Host 代码（`src/host/*.js`、`index.js`），页面刷新不够。
- **旧分支会话会残留**：格式升级会让缓存重建，但已存在的旧分支会话不会被删除或重写；用户会在列表里看到同名同章的另一条会话。可接受（不删用户会话），需要在手测说明里讲清楚。
- **成本**：每章第一次点「＋答疑/提取/习题/通用」会跑一次 Python 提取（有缓存则跳过）+ 一次模型「读全文回 READY」。整章越大，这一次越贵；之后四个模式共用同一前缀。
- **只校验「读过东西」，不校验「读够」**：模型若只读了前几页就回 READY，`tool/result` 存在，仍会记账。真机上要看一次会话历史里的页码覆盖。
- **扫描件**：没有可提取文本仍走 `no-text` → 422 → 回退普通会话（行为未变）。
- **未覆盖**：真实模型下 prefix 的 token 量是否接近窗口上限；长章节（>3 万字）分叉是否会被压缩。

### 六、手测清单（重启 DSH 后）

1. 选一章**非扫描件**，点「＋ 答疑」→ 等几秒 → 打开 `.pdfdesk/cache/<书>/<章>/`，应出现 `text.md` 与 `sessions.json`（含 `"format": 2`）。
2. 打开刚建的会话，历史里应有整章正文（`## 第 N 页`…）；问一个必须看后文才能答的问题，回答能引页码。
3. 同一章再点「＋ 习题」→ 应复用同一个基础会话（不重复读全文），只多一条分支；`sessions.json` 的 `branches` 出现 `exercise`。
4. 扫描件章节点「＋ 答疑」→ 应回退成普通会话（不再静默留下坏缓存）。
5. 旧章节（11-30 之前建过共享前缀的）第一次点会重建：`.pdfdesk/cache/.stale/<书>/<章>/` 下出现旧的 `sessions.json` / `text.md`。

**给 CHANGELOG 的草稿**：修复新建会话没有整章正文的问题——隐藏的「基础会话」现在会带着默认模型和章节全文路径去读一次正文，读完才允许分叉；读到一半失败会直接退回普通会话，不再留下空前缀的坏缓存。旧缓存会自动重建一次。

---

## 2026-11-30 · T-20261130-C 按页看图（工作区，未提交）

> 背景：用户书库里能读的主力书（袁荣常微分方程、Artin 代数）都是扫描件，文字层 0 字/页；共享前缀对它们永远为空。用户决定**暂不做 OCR**，先让模型“看当前页”。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **在阅读器里点「＋ 答疑」，模型能看到你正在看的那一页**：新会话的输入框里多一行「图片（读者此刻在第 N 页）：<绝对路径>」和一句「请先 read_image 这张图片，看清这一页；这只是一个起点……」，模型会先把这一页当图片读一遍再回答。扫描件终于有页面内容了（以前 seed 只有书名、章名和 PDF 路径）。
2. 图片是阅读器本来就在显示的那张页面图（预览宽度 1600px），不额外生成、不额外占盘；第二次点同一页直接命中缓存。
3. 只在「答疑」里注入。提取/习题/通用仍只给地址——它们问的是整章，不是这一页。

### 二、内部与契约变化

- `src/host/routes.js`：新增 `POST /pdfdesk/page-image`，入参 `{ book, code, page, width? }`，返回 `{ ok, path, page, width, pages }`。
  - 复用现有缩略图链路：`thumbSource()` 算 PDF 身份 key（path+size+mtime）、`ensureThumbRange()` 渲染并串行化、`thumbImageFile()` 定位文件；宽度默认 `PAGE_IMAGE_WIDTH = 1600`（夹在 80–1600）。
  - 文件就是 `$DSH_HOME/pdfdesk/thumbs/<key>/<width>/pNNNN.jpg`，**没有第二个缓存、不复制**。
  - 错误：405 非 POST、403 跨站、400 `bad-page`、404 `page-not-found` / `unknown-chapter`、502 `page-image-failed`。
- `client.js`：`createSession()` 的 qa 分支在拼完 seed 后，若 `readerRef.current` 正好停在这一章，就调 `page-image` 拿路径，把「图片（当前页 第 N 页）：…／请先 read_image…」作为 `parts` 的最后一段（在 `sessionQuestionLead` 之前）。接口失败静默跳过，会话照常能建。
- 未改：locale 键、工具条按钮、存储键、缩略图缓存格式、`read_image` 的用法（沿用 11-27 疑问截图的既有约定）。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 | **新增** `page-image` | 只读渲染，返回绝对路径；不改既有路由形状 |
| 存储 | 未改 | 复用 `$DSH_HOME/pdfdesk/thumbs`；不写书目库 |
| seed 文本 | qa 多一段 | 其余模式、其余段落顺序不变 |
| locale / 按钮集合 | 未改 | — |

### 四、验证记录（命令 + 退出码）

- `node --check client.js` / `index.js` / `src/host/routes.js` → 0。
- `node .dsh-scratch/page-image-test.mjs`（新增，仓库外；用假的 `renderThumbs`，所以 workspace-write 下能跑）→ 0，12 条：200、路径落在 `thumbs/<key>/1600/p0001.jpg`、默认宽度 1600、返回总页数、文件真实落盘、首渲染只调一次、二次命中缓存、第二页单独渲染、越界 404 `page-not-found`、非法页码 400 `bad-page`、未知书 404、GET 405。
- 全套 smoke：`check-keys` / `check-deps` / `host-test` / `ui-polish-test` / `ai-mode-test` / `tier-check` / `chapter-sessions-test` / `shared-prefix-test` / `base-session-test` / `base-route-test` → 全部 0。
- **`read_image` 能读工作区外的绝对路径（本轮实测两次）**：`D:\长期文件\…\questions\Serre表示论\c06\crops\q-mx1p14ci-kucd6g.webp`（1401×517，公式清楚可读）与 `<用户目录>\.dsh\pdfdesk\thumbs\115b00189b43c53d\240\p0002.jpg` 都成功返回图像。这消除了“路径注入模型读不到”的疑问。
- **隔离宿主端到端（真实 Python 渲染）**：把测试宿主用 `danger-full-access` 起（workspace-write 下 spawn EPERM），POST `/pdfdesk/page-image` `{book:"中国剩余定理", code:"c02", page:2}` → `200 {"ok":true,"path":"…\\.dsh-scratch\\hometest\\pdfdesk\\thumbs\\33bc3df929c03a2e\\1600\\p0002.jpg","page":2,"width":1600,"pages":3}`；再用 `read_image` 打开该 JPEG（1600×2263、282 KB），公式、表格、中文全部清晰可读。
- **扫描件真实页画质**：用同一脚本渲染袁荣 c05 第 6 页（1600 px、191 KB），积分不等式、上下标、`φ_k(x)` 等全部可读——1600 px JPEG q80 这个默认值对数学页够用。
- **仍未验的**：真机“点答疑 → seed 带图 → 模型先 read_image 再答”这一整条交互，要重启后按 §六 手测。

### 五、风险 / 未覆盖

- **必须重启 DSH**：新增的是 Host 路由，页面刷新不够。
- **图片质量**：1600px、JPEG q80（缩略图脚本的既有设置）。公式与上下标在真机是否够清楚没有验证；若糊，下一步把这一页改成无损 WebP（`crop_question.py` 已有无损渲染，按页复用即可）。
- **成本**：每次从阅读器新建答疑，模型多读一张图（约 1.5–2k input tokens）；同一页不重复渲染，但**每条新会话都会再读一次图**。
- **页码口径**：连续模式取“当前顶部页”，不是可视区域中缝；用户若停在跨页处可能差一页。
- **只有 qa**：提取/习题/通用不注入；要不要扩到习题待用户判断。
- **疑问截图链路仍未真机验证**（11-27 遗留）：`read_image` 本身已证明可读，但“模型真的会先 read_image 再答”要看一次真机对话。

### 六、手测清单（重启 DSH 后，用扫描件最直观）

1. 打开袁荣《常微分方程》任一章（扫描件），翻到一页有公式的，点「＋ 答疑」。
2. 新会话输入框应有一行「图片（当前页 第 N 页）：<用户目录>\.dsh\pdfdesk\thumbs\…\1600\p00NN.jpg」+「请先 read_image…」。
3. 问一个只靠这一页才能答的问题（例如“证明里这个不等式为什么成立”），看模型是否先 `read_image`，回答里是否用到了页内公式。
4. 同一页再开一条答疑：`thumbs` 下不应再生成新文件（命中缓存）。
5. 在章节面板（阅读器关闭时）点「＋ 答疑」：seed 里**不应**有图片行。

**给 CHANGELOG 的草稿**：在阅读器里新建答疑时，模型现在能看到你正在阅读的那一页——会话输入框会带上这一页的图片路径并让模型先看图；扫描版教材的公式终于能参与对话，图片直接复用阅读器缓存，不额外占空间。

---

## 2026-11-30 · T-20261130-D 止住逐页翻书：`pdf_page` 工具（工作区，未提交）

> 起因：用户反馈「第一条回答很慢，观察到它会按顺序读 PDF」。查真实会话日志确认：`[代数学基础 c01] 答疑` 里模型跑了 15 次 `pwsh`（`pdfkit.py sheet/render`）+ 28 次 `read_image`，两页一轮；`[卓里奇数分二 c18] 答疑` 20 次 `read_image`、首答 108 秒。慢的不是模型出字，是二十多次工具往返。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **答疑不再逐页爬 PDF**：模型多了一个 `pdf_page` 工具，一次调用就能拿到 1–4 页的图片；会话 seed 也明确要求它不要用 `read`/`pwsh`/Python 去逐页读 PDF。原来一本 45 页的章要二十多轮往返，现在通常 0–1 轮。
2. **说“看第 190 页”它就真的去看**：页是工具的入参，不是开会话时钉死的位置；不传页码时用读者此刻所在的那一页（客户端翻页时会告诉宿主）。
3. 上一轮的「开会话就带当前页图」保留：第一页零往返。

### 二、内部与契约变化

- 新增 `src/host/page-tool.js`：`createPageTool()` 返回 ToolDefinition + `applies()`。
  - `execute`：会话→章节（先读 `pending`，再解析标题 `[书 cNN]`）→ 目录校验 → 渲染（复用 `pdf_thumbs.py` 与 `thumbs/<key>/1600/pNNNN.jpg` 缓存，相近页一次跑区间、离散页逐页跑）→ `attachments.saveImages` → 返回附件引用。
  - `output.render` 把结果渲染成「文字标题 + N 个 image block」，模型一次就“看见”页面，不用再 `read_image`。
  - `applies`：带缓存（正向永久、负向 60 秒），因为 `when` 每个模型步都会问一次。
- 新增 `src/host/reader-page.js`：进程内记住「读者当前页」，`setReaderPage/getReaderPage/normalizePage/clearReaderPages`。
- `src/host/routes.js`：
  - 新增 `POST /pdfdesk/reader-page`（`{book, code, page}` → `{ok:true}`，只做内存记录）。
  - `runTool`/`toolOutput`/`engineToolEnv` 从 `createHandler` 体内移到模块作用域，并 `export runTool`——它们本来就不依赖闭包；`page-tool.js` 复用同一个 Python 运行器，而不是再写一份。
- `index.js`：`inject` 增加 `tools`；注册 `pdf_page`（`when: applies(agent.id)`）；`titleOf` 用 `sessionQuery.readTitle`。
- `client.js`：
  - 阅读器 effect 里加 600ms 防抖上报 `reader-page`；
  - `sessionSeedText()` 的路径段后新增一行：「看书：不要用 read / pwsh / Python 打开这个 PDF 逐页读；需要看某页就调用 pdf_page…」。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| 新增路由 | `POST /pdfdesk/reader-page` | 只写内存，无落盘、无 schema |
| 新增工具 | `pdf_page`（全局注册、按会话条件可见） | 工具名/参数/输出都是新增；不改既有工具 |
| `inject` | 增加 `tools` | Host 插件声明，属既有契约字段的增量 |
| seed 文本 | 路径段后多一行 | 其余段落不变 |
| locale / 存储 / 缩略图缓存 | 未改 | 页面图复用既有缓存目录 |

### 四、验证记录（命令 + 退出码）

- `node --check`：`index.js` / `client.js` / `src/host/{routes,page-tool,reader-page}.js` → 0。
- `node .dsh-scratch/page-tool-test.mjs`（新增，仓库外；渲染与附件都是假的）→ 0，22 条：页码去重排序截断、非法页码丢弃、显式页码取图、只渲染一次、落进缩略图缓存、附件带名、文字+图片块渲染、二次命中缓存、不传页码用读者当前页、越界页只跳过、非章节会话拒绝、`applies` 三种情况、工具名、清理后无当前页。
- `page-image-test.mjs` 增加 3 条：`reader-page` 200、被记住、非法页码忽略 → 0。
- 全套 smoke（check-keys / check-deps / host-test / ui-polish / ai-mode / tier-check / chapter-sessions / shared-prefix / base-session / base-route / page-image / page-tool）→ 全部 0。
- **隔离宿主挂载验证**：`inject` 加 `tools` 后宿主正常启动，`GET /pdfdesk/state` → 405（路由在）、`POST /pdfdesk/reader-page` → `200 {"ok":true}`。
- **未验**：工具在真实答疑会话里是否可见、模型是否真的改调 `pdf_page` 而不是继续爬——需要重启后真机对话；日志里那条“28 次 read_image”的会话是旧版本行为。

### 五、风险 / 未覆盖

- **必须重启 DSH**（新增 Host 模块 + 工具注册 + inject 变化）。
- **`when` 的开销**：每个模型步都会问一次；已用缓存限制为“一次标题读取”，但这是新的每步调用，长会话里要看是否稳定。
- **首轮可见性**：会话第一次提问时标题可能还没写好，此时 `pdf_page` 可能不可见；第一页图已随 seed 给出，所以第一答不受影响。
- **附件增长**：图片进 `~/.dsh/attachments`，目前没有按会话清理策略（后续可挂到 purge）。
- **工具描述与模型行为**：模型可能仍然自己爬（旧习惯）；seed 已明确禁止，真机要看第一次实际调用。
- **routes.js 重构**：`runTool` 从闭包移到模块作用域，行为不变（host-test 与隔离宿主都过），但属于“动了组装层”，复查时留意。

### 六、手测清单（重启 DSH 后）

1. 打开扫描件任意一章，点「＋ 答疑」，问一个需要**下一页**才能答的问题（例如“这个定理的证明在哪里”）。
2. 期望：模型调用 `pdf_page`（一次取 1–4 页），**不再**出现 `pwsh` + `pdfkit.py` + 连续 `read_image` 的长串；首答时间明显下降。
3. 说“看第 190 页”：模型应带 `pages:[190]` 再调一次，而不是重新爬。
4. 不传页码时：应看到它看你当时停留的那一页（翻页后再问一句验证）。
5. 在普通聊天（非 PDF 会话）里：不应出现 `pdf_page` 工具。

**给 CHANGELOG 的草稿**：答疑不再一页一页翻 PDF——模型现在有 `pdf_page` 工具，一次最多看四页，也可以直接按你说的页码去看；扫描版教材的首答从分钟级降到十几秒。

---

## 2026-11-30 · T-20261130-E 文字层工具：`pdf_text` / `pdf_find`（工作区，未提交）

> 接 T-20261130-D：`pdf_page` 解决“看某一页”，但“这个定义在第几页”“把原文给我”这类问题仍然只能靠模型猜页码或逐页渲染。文字层的书（Lang Algebra 每页 1000–1600 字符、Serre 表示论 427 字符/页）本来就有 `text.md`，缺的只是按页取用与检索。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **可以直接问“在第几页”**：模型多了 `pdf_find` 工具，在这一章的文字层里找词或短语，返回页码和前后文；问“子群的定义在哪一页”“Lagrange 定理怎么写的”时，它会先去查页码，再调 `pdf_page` 看那一页，而不是从第一页开始翻。
2. **可以按页要原文**：`pdf_text` 一次返回最多 8 页的文字（不传页码就是读者当前页），核对原话、定理编号、习题序号时不用再渲染图片。
3. **扫描件不再白找**：没有文字层的章（袁荣、Artin 等）会直接说“这一章没有文字层（扫描件），请改用 pdf_page”，并且同一章十分钟内只试一次提取，不会每次提问都跑一遍 Python。

### 二、内部与契约变化

- 新增 `src/host/text-tool.js`：
  - `createTextTools(deps)` 返回 `{ text, find, applies }`；`pdf_text` 与 `pdf_find` 共用同一个章节解析器。
  - 文字来源就是 `prepareChapterText` / `readChapterText` 的 `.pdfdesk/cache/<book>/<code>/text.md`（与整章共享前缀同一份缓存，不新增第二份）；缓存命中时不跑 Python。
  - `parsePageText` 把 `## 第 N 页` 切回页码 → 正文；`findInPages` 不区分大小写、按页升序、带 ±60 字符上下文；空页直接跳过。
  - 上限：`pdf_text` 一次 8 页、单次 12000 字符（超长页截断并标注）；`pdf_find` 命中 1–10 处、默认 5，`query` ≤ 80 字符。
  - 扫描件：`prepareChapterText` 抛 `code:'no-text'` → 转成一句明确提示；同一 PDF（路径+大小+mtime）在进程内记 10 分钟，`pdf_find`/`pdf_text` 不再重复提取。
- `src/host/page-tool.js`：把“会话 → 章节 → 本章 PDF”抽成导出的 `createChapterLocator({ libraries, pending, titleOf })`（catalog 缓存 + 章节缓存 + `chapterFile`），`createPageTool` 改为复用它；`createPageTool` 签名保持兼容（`chapters` 可选，缺省时自建）。
- `src/host/routes.js`：导出 `toolOutput`（原来只有 `runTool` 导出），供文字工具读取 Python 的 stdout；行为不变。
- `index.js`：`titleOf` 提成局部常量；建一个共享 `createChapterLocator`，`pdf_page` / `pdf_text` / `pdf_find` 三处注册共用同一份章节缓存，都用 `when` 按会话过滤。
- `client.js`：seed 里原来那句“需要看某页就调用 pdf_page”扩成“看某页调 pdf_page；查原话/定理名/某词在哪页调 pdf_find / pdf_text”；其余段落不变。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 | 未改 | 没有新增路由；文字直接读 `text.md` |
| 新增工具 | `pdf_text`、`pdf_find`（全局注册、按会话条件可见） | 工具名/参数/输出都是新增；不改既有工具 |
| `inject` | 未改 | 仍是 `['webServer','connection','tools']` |
| locale / 存储 / 按钮集合 | 未改 | 没有新文案键；复用 `.pdfdesk/cache/<book>/<code>/text.md`（派生数据，可删） |
| `client.js` seed | 一行扩写 | 只在该行追加工具名，不新增段落 |

### 四、验证记录（命令 + 退出码）

- `node --check`：`index.js`、`client.js`、`src/host/{page-tool,text-tool,routes}.js` → 0。
- `node .dsh-scratch/text-tool-test.mjs`（新增，仓库外；目录与 `text.md` 是真的，Python 提取是假的）→ 0，35 条：`parsePageText` 切页/丢空页、页码去重排序与 8 页上限、`limit` 夹取、默认取读者当前页、缺页只跳过、超长页截断、整页无文字报错、非章节会话拒绝、缓存命中不跑 Python、`pdf_find` 逐处命中/不区分大小写/limit/无命中提示、空 query 与超长 query 拒绝、`applies` 三种情况、扫描件两种工具都给“改用 pdf_page”且只提取一次。
- 回归：`page-tool-test.mjs` → 0（重构后行为不变）；`host-test.mjs` → 0，并新增 stub 打印 `tools= pdf_page(when),pdf_text(when),pdf_find(when)`，证明三处注册在真实 `apply()` 里都执行到。
- 全套 smoke：`check-keys` / `check-deps` / `page-image-test` / `tier-check` / `chapter-sessions-test` / `base-session-test` / `ui-polish-test` / `ai-mode-test` → 全部 0。
- **未验**：真机里模型是否真的先用 `pdf_find` 再 `pdf_page`；首次 `pdf_text` 在无缓存章上跑 Python 的耗时与失败提示（与 `/pdfdesk/chapter-text` 同一路径，未单独真机跑）。

### 五、风险 / 未覆盖

- **必须重启 DSH**：新增 Host 模块与工具注册。
- **`pdf_find` 是纯子串匹配**：中文不分词，查“子群”不会命中“子 群”；也没有正则。找不到时提示换词或直接看页。
- **文字层质量取决于提取**：公式页的文字层常常是乱码/拆散（PyMuPDF 对数学排版），所以工具描述与提示都把“看图”留作兜底。
- **阴性缓存 10 分钟**：扫描件在本进程内不再重复提取；换了 PDF（大小或 mtime 变）会自动重试。
- **`text.md` 的 stale 判断**：沿用 `prepareChapterText` 的 size+mtime 比对；PDF 被外部替换但大小与 mtime 恰好不变时不会重提取（概率极低）。
- **首次调用成本**：无缓存章第一次 `pdf_text` 要跑一遍整本章节的 `pdf_text.py`（与整章翻译共用这份缓存，之后免费）。

### 六、手测清单（重启 DSH 后）

1. 打开一本**有文字层**的书（Lang《Algebra》），点「＋ 答疑」，问“子群的定义在第几页”。
2. 期望：模型先调 `pdf_find`（拿到页码），再调 `pdf_page` 看那一页；不应出现 `pwsh` + Python 翻书。
3. 接着说“把定义 1.2 的原文贴给我”：应调 `pdf_text`，回答里是文字而不是图片。
4. 打开**扫描件**（袁荣《常微分方程》），问同样的问题：应得到“这一章没有文字层（扫描件）”并改调 `pdf_page`；连续问两次，第二次不应再跑 Python。
5. 普通聊天（非 PDF 会话）里：不应出现 `pdf_text` / `pdf_find`。

**给 CHANGELOG 的草稿**：答疑现在能直接查页码了——新工具会在本章文字层里找词和短语、按页取原文；扫描件会被一句话点明“没有文字层，看页”，不再对着空文本白找。

---

## 2026-11-30 · T-20261130-F 阅读器历史前进/后退（工作区，未提交）

> C-13 的前半：用户 2026-11-30 定「先做书签/大纲编辑器 + 历史前进/后退」。本单元只做历史——不落盘、不改存储，书签/大纲留给下一个单元。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **翻回去过的地方**：页码条左边多了 ↶ / ↷ 两个小按钮，回到上一个/下一个“翻页位置”；没有可回的位置时置灰。
2. **快捷键 Alt+← / Alt+→**：与方向键翻页不冲突（Alt 组合不匹配原来的绑定），也不会触发窗口级的后退/前进。
3. **只记显式跳页**：页码框、上一页/下一页、首页、疑问跳转、会话跳转；连续模式滚动时自动上报的页码不进历史。
4. 一次访问最多 100 个位置；换章、换译本或关掉阅读器再打开，历史清空。

### 二、内部与契约变化

- `client.js`（工作台，`readerPage` 一带）：
  - 新增 `historyRef`（`{ pages, index }`，`pages[index]` 就是当前页）与 `historyEdge`（按钮可用性）。
  - `historyPush(page)`：截断前进分支、相邻去重、最多 100 条。
  - `historyGo(delta)`：夹取到 1..count、复用 `landPage` 保证单页模式的落点、`jump + 1` 让连续模式滚到该页。
  - `readerPage` 在真正换页时先记「出发页」再记「到达页」——后退需要两端。
  - 换章/换译本用 `historyKey` 清空；`readerVisible`（滚动上报）不记账，遵守“程序性滚动不得发布页码”的既有约定。
- `client.js`（`ReaderView`）：页码条内新增两个 `.md-reader-history` 按钮；窗口 `keydown` 处理 Alt+←/→（输入框/文本域内不接管，处理时 `preventDefault`）。
- 未改：存储键、sidecar、路由、Host；locale 只新增 4 个键（中英各一，`check-keys` 0）。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| 存储（`~/.dsh/pdfdesk/`、`.pdfdesk/`、localStorage） | 未改 | 历史只活在一次阅读会话的内存里 |
| `/pdfdesk/*` 路由 | 未改 | 纯客户端 |
| locale 键结构 | 新增 4 个键 | `readerHistoryBack/Forward` 与两条 hint，中英一一对应 |
| 工具条按钮集合 | **新增 2 个** | C-13 用户明确要求的阅读器操作，放在页码条内，不另起工具条 |
| 快捷键绑定 | 未改内置绑定 | Alt+←/→ 是独立监听，不进 `SHORTCUT_ACTIONS`，设置页不新增项 |

### 四、验证记录（命令 + 退出码）

- `node --check client.js` → 0。
- `node .dsh-scratch/check-keys.mjs` → 0（missing zh/en: none）。
- 新增 `reader-history-test.mjs`（仓库外；把 `historyPush`/`historyGo` 从 `client.js` 原样取出来跑，React hooks 用桩）→ 0，24 条：找得到代码块、出发页+到达页入栈、索引、可用性、后退落点、前进、到末尾/越界不动、新跳转截断前进分支、同页去重、100 条上限与丢最早、按钮接线、Alt 接管、状态透传、翻页记账、换章清空、滚动不记账、中英文案。
- 回归：`shortcuts-test` / `ui-polish-test` / `reader-ui-geometry-test` / `layout-test` / `t05-toolbar-test` / `fit-cap-test` / `split-ui-test` / `env-guide-test` / `release-guard-test` / `tier-check` / `ai-mode-test` / `check-deps` / `host-test` → 全部 0。
- **未验**：真机手感（按钮位置与 1280 宽度下的页码条、Alt+← 在 Electron 里是否被接管、连续模式落点）。

### 五、风险 / 未覆盖

- **必须重启 DSH**（客户端改动不能热更）。
- **Alt+← 的兼容**：已在 keydown 里 `preventDefault`，但个别系统/输入法可能先吃掉；输入框内主动让位，避免打断输入。
- **连续模式**：后退回到“上一个显式跳页位置”，不是滚动轨迹；滚动经过的页不记录，这是有意为之。
- **宽度**：页码条多 64px；`.md-reader-tools` 本身 `flex-wrap: wrap`，1280 下需真机看一眼是否换行。
- **未做**：书签与大纲（C-13 后半）、滚动轨迹、跨章历史。

### 六、手测清单（重启 DSH 后）

1. 打开任一章，翻到第 20 页 → 在页码框输入 5 回车 → 点 ↶ 应回到 20 → 点 ↷ 应回到 5。
2. 用 Alt+← / Alt+→ 重复一次，行为相同，且页面不额外翻页。
3. 切到连续模式，滚动两三页（不动页码框）→ 点 ↶：应回到上一次显式跳页的位置。
4. 换一章或关掉阅读器再打开：两个按钮应是灰的。
5. 1280 宽：页码条不溢出、不把缩放按钮挤掉。

**给 CHANGELOG 的草稿**：阅读器多了“上一处 / 下一处”——点页码条左边的 ↶ / ↷ 或按 Alt+←/→，就能回到刚才跳走的位置；连续模式滚动不会把历史刷满。

---

## 2026-11-30 · T-20261130-G 附件占用治理 + 章节书签（工作区，未提交）

> 用户 2026-11-30 20:21 指示「一起做掉」：把 443 MB 模型附件的问题与 C-13 后半（书签/大纲）一并处理。两件事都落在本单元：附件只做安全的部分（可重建缓存 + 只读占用），书签做成可用的 v1。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **存储占用能看见模型附件了**：设置 → 存储占用新增两行——「模型附件（DSH 附件库）」与「图片请求缓存」；保留期多了第三个按钮「清理 {days} 天前的图片请求缓存」，点前确认，清完 DSH 按需重建，会话里的图片和文字不受影响。
2. **阅读器能加书签了**：工具行新增「书签」，打开本章的「书签 / 大纲」对话框；输入标题（默认「第 N 页」）把当前页加进去，点条目跳过去，× 删除。每章一份，存在书库的 `.pdfdesk/bookmarks/<书>/<章>.json`，跟着书库走、进备份。

### 二、内部与契约变化

- `src/host/storage.js`
  - `measureStorage()` 新增两块：`attachments`（`<dshHome>/attachments`，safe: `manual`，只统计）与 `imageCache`（`<dshHome>/cache/attachments/request-images`，safe: `rebuild`）；`home` 仍按 `dirname(dataDir)` 推导。
  - 新增 `pruneAttachmentCache({ home, days })`：删图片请求缓存里超龄的文件，并清掉因此变空的目录。
- `src/host/routes.js`
  - `POST /pdfdesk/storage/prune` 新增 target `imageCache`（不需要书库，因为它是 DSH 的派生缓存）。
  - 新增 `GET/PUT /pdfdesk/bookmarks`，与 `/questions` 同形：GET 走 `chapterFromQuery`，PUT 走 `resolveChapter`，405/400/404 语义一致。
- `src/host/bookmarks.js`（新）
  - 文件：`<库根>/.pdfdesk/bookmarks/<书>/<章>.json`，`{ format: 1, book, code, bookmarks: [{ id, title, page, createdAt }] }`。
  - 校验：id `b-[A-Za-z0-9._-]{1,64}`、页 ≥1、标题 ≤100（空则回退「第 N 页」）、每章 ≤300；按页排序；原子写（tmp + rename）；坏文件读作空。
- `client.js`
  - `loadChapterBookmarks` / `saveChapterBookmarks`：GET/PUT 包装，与 questions 的写法一致。
  - `BookmarkDialog`：`KitModal` 面板；复用 `.md-picker` 列表样式；加当前页、跳转、删除；保存失败在面板内显示。
  - `ReaderView`：工具行 blocks 按钮后新增「书签」按钮（`props.onBookmarks`）。
  - 工作台：`bookmarkOpen` / `bookmarkItems` 状态；打开时按当前章加载；保存用 `readerRef` 里的书/章；跳转走 `readerPage`（因此进阅读历史）。

### 三、为什么附件库只统计、不删

DSH 的 `attachments` 是 **immutable、content-addressed** 的服务（方法只有 save/saveFile/read/…，没有 delete），旧会话的页面图仍然从它读取；直接删文件会让旧会话里的图片打不开、下一轮模型请求可能失败。所以本单元只做两件安全的事：把占用显示出来，并把**可重建的**请求图缓存做成保留期清理。真正的附件回收需要 DSH 层面的引用计数/GC，属于插件外的改动，本轮不动。

### 四、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 | **新增** `GET/PUT /pdfdesk/bookmarks`；`storage/prune` **新增** target `imageCache` | 不改既有路由形状 |
| 存储 sidecar | **新增** `.pdfdesk/bookmarks/<书>/<章>.json`（format 1） | 用户要求的书签落盘；跟书库、进备份 |
| DSH 附件库 | 未改 | 只测量；不删 |
| 工具条按钮 | **新增 1 个「书签」** | C-13 用户明确要求的阅读器功能 |
| locale 键结构 | 新增 15 个键（中英各一） | 书签 10 + 存储 5 |

### 五、验证记录（命令 + 退出码）

- `node --check`：`client.js`、`index.js`、`src/host/*.js` 全量 → 0。
- 新增 `attachment-cache-test.mjs`（仓库外）→ 0，13 条：附件库与请求缓存分别统计且 safe 标记正确、只删超龄文件、新文件保留、附件库本体不动、空目录回收、保留期 1 天不误删、路由与客户端接线。
- 新增 `bookmarks-test.mjs`（仓库外，真实 handler + 临时书库）→ 0：GET 空列表、PUT 按页排序并落文件、读回一致、坏 id/页/重复/超长标题/缺标题的清洗、300 条上限、未知书 404 / 非法章 400 / POST 405 / `..` book 拒绝、坏文件读作空。
- 新增 `bookmarks-ui-test.mjs`（仓库外，静态）→ 0，16 条：读写包装、阅读器按钮、对话框加/跳/删、工作台加载与保存、关闭行为、Host 路由与 GET/PUT 限制、中英文案。
- 回归：`check-keys` / `check-deps` / `host-test` / `ui-polish` / `shortcuts` / `reader-ui-geometry` / `layout` / `t05-toolbar` / `split-ui` / `env-guide` / `release-guard` / `tier-check` / `ai-mode` / `reader-history` / `text-tool` / `page-tool` / `question-ui` → 全部 0。

### 六、风险 / 未覆盖

- **必须重启 DSH**（Host 新模块 + 新路由 + 客户端）。
- **附件库仍是 443 MB**：插件层没有安全删法；选项是等 DSH 提供 GC，或接受增长。本次只清「图片请求缓存」（本机 81 MB 量级，可回收）。
- **书签是扁平列表**：没有嵌套大纲、没有拖拽排序、删除不进回收站；同页可以有多条。
- **书签对话框未真机验证**：`KitModal` 在阅读器上层的层级、输入法回车、跳转后焦点。
- **请求图缓存清理后首次请求会重建**（略慢），不影响正确性。

### 七、手测清单（重启 DSH 后）

1. 设置 → 数据 → 存储占用：出现「模型附件（DSH 附件库）」与「图片请求缓存」两行；点「清理 90 天前的图片请求缓存」→ 确认 → 提示清理条数与 MB；再刷新，数字下降。
2. 打开任一章 → 工具行「书签」→ 输入标题 → 「加当前页」→ 列表出现该条 → 点它跳到该页 → × 删除。
3. 刷新页面/重开阅读器：书签还在；换一章：列表为空。
4. 加两条不同页的书签：列表按页升序；中文标题正常显示。
5. 同一页加两条：都保留。

**给 CHANGELOG 的草稿**：阅读器可以加「书签 / 大纲」了——给某一页起个名字，之后点一下就能跳回去，书签跟着书库一起备份；设置里的存储占用现在能看到模型附件与图片缓存各占多少，并能一键清理可重建的图片请求缓存。

---

## 2026-11-30 · T-20261130-H 番茄钟点外收起 + 热力图封面标签（工作区，未提交）

> 成就感板块的两个小项（C-01 / C-02）。另有一笔数据修复：`~/.dsh/study-clock/records.jsonl` 只剩 11-29 的备份，已从 `records.jsonl.bak-20261129-215611` 恢复（10 行事件、3 次专注会话），恢复后再写任何记录都不会覆盖历史。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **番茄钟面板点外面就收起来**：面板开着时，在页面别处点一下（或按 Esc）回到胶囊；打开/收起仍是原来 160 ms 的短动画。
2. **热力图封面可以挂标签**：设置 → 书库新增「封面标签」，填一个 emoji 或 1–4 个字（如 🍅、专注），主书架热力图卡右上角就会显示；留空即不显示；改完立即生效，不用重开书库。

### 二、内部与契约变化

- `packages/study-clock/client.js`：面板打开的 effect 里新增 `pointerdown` 捕获监听（`stackRef.contains(event.target)` 之外才收起），Esc 逻辑保留；动画 CSS 未改。
- `client.js`（dsh-pdf-workbench）：
  - 新增 `pdfdesk:heatmapLabel` localStorage 键、`readHeatmapLabel()` / `cleanHeatmapLabel()`（按码点截 4 个字符，emoji 不会被劈开）。
  - `StudyHeatmapCard` 读标签并在 `.md-cover` 右上角渲染；监听 `pdfdesk:heatmap-label` 事件即时刷新。
  - 工作台 `heatmapLabel` 状态 + `changeHeatmapLabel()`（写 localStorage + 广播事件）；设置 → 书库新增输入行（`KitInput`）。
- 数据修复：`~/.dsh/study-clock/records.jsonl` 由备份恢复。**注意**：以后调试学习时钟请用临时 `DSH_HOME`，不要动真实记录。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| 浏览器 localStorage | **新增** `pdfdesk:heatmapLabel`（1–4 字符） | 仅本机显示偏好，不进书库/备份 |
| `~/.dsh/study-clock/records.jsonl` | 数据恢复，结构未改 | 仍是追加式事件日志 |
| 路由 / 工具条按钮 / locale 键结构 | 未改 | 新增 3 个中英文案键 |

### 四、验证记录（命令 + 退出码）

- `node --check`：`client.js`、`packages/study-clock/client.js` → 0。
- `check-keys.mjs` → 0。
- `study-clock-ui-test.mjs` 扩充 8 条（点外收起、Esc、动画、标签键与清洗、卡片渲染与事件、设置行、持久化广播、双语文案）→ 全部 PASS。
- 回归：`study-heatmap-window-test` / `shelf-show-hidden-test` / `ui-polish-test` / `t05-toolbar-test` / `shelf-view-single-source-test` → 0。
- 数据恢复核对：恢复后 `records.jsonl` 10 行、3 个 `start` 事件，书为「Serre表示论」c06。

### 五、风险 / 未覆盖

- **必须重启 DSH**（两个客户端文件）。
- 点外收起用捕获阶段监听：若宿主在未来把 pointerdown 完全吞掉（stopPropagation 在捕获阶段更早），需要再看；当前 `shell.overlay` 槽位没有这种拦截。
- 标签最多 4 个码点；超过会被截断，输入框 `maxLength` 只是防手滑。
- 热力图卡右上角是固定 12% 内边距，超长标签会截断——这正是限制 4 个字的原因。

### 六、手测清单（重启 DSH 后）

1. 打开番茄钟面板 → 在页面别处点一下：面板收起、胶囊回来；再打开按 Esc：同样收起。
2. 面板开着点面板内部（按钮/设置）：不应收起。
3. 设置 → 书库 → 封面标签填 `🍅` 或 `专注` → 关掉设置：主书架热力图卡右上角出现该标签；清空后消失。
4. 刷新页面：标签仍在。
5. 只阅读（不动番茄钟）：不应产生新的学习记录。

**给 CHANGELOG 的草稿**：番茄钟面板点页面别处就会收回胶囊；主书架的热力图卡可以在设置里挂一个 emoji 或短标签。

---

## 2026-11-30 · T-20261130-I 章节附件写进新会话 seed（工作区，未提交）

> C-05。以前新会话只知道本章 PDF，不知道读者还给这一章加过讲义、题面截图之类的附件；模型要问“附件在哪”或干脆不用。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **新会话自带本章附件地址**：给某一章加过附件后，再新建提取/答疑/习题会话，输入框的 seed 里会多一段「附件（本章已有，直接打开；图片用 read_image，其它文件用 read）」，逐条列出文件绝对路径；问“附件里这道题”时模型能直接打开，不再反问。

### 二、内部与契约变化

- `client.js`
  - 新增 `loadChapterAttachmentPaths(bookId, code)`：`GET /pdfdesk/attachments` 的列表 + 目录拼成绝对路径；失败返回空数组（会话照常能建）。
  - `sessionSeedText(..., attachments)` 第 8 个参数：有附件时在「看书」那段之后追加附件块，最多 12 条。
  - `seedFor(...)` 透传；`createSession` 与 `seedExistingSession` 在拼 seed 前先取一次列表。
  - 通用会话（`GENERAL_MODE`）仍然只给地址，不注入附件（保持“裸会话”语义）。
- 未改：Host、路由、存储、locale 键、按钮集合。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| seed 文本 | 非通用模式多一段附件列表（有附件时） | 其余段落顺序不变 |
| `/pdfdesk/attachments` | 未改 | 只是新读了它的 GET |
| 存储 / locale / 按钮 | 未改 | — |

### 四、验证记录（命令 + 退出码）

- `node --check client.js` → 0。
- 新增 `seed-attachments-test.mjs`（仓库外，静态）→ 0，8 条：helper 存在与路径拼接、失败返回空、seed 参数与附件块、12 条上限、seedFor 透传、新建/恢复两条路径都先取列表、通用会话不注入。
- 回归：`check-keys` / `check-deps` / `ui-polish` / `ai-mode` / `question-seed` / `t05-toolbar` / `text-tool` → 0。
- 修了一条陈旧断言：`tier-check.mjs` 里 `seedFor(...)` 的签名匹配更新为带 `attachments` 的新签名，意图未变（仍是“tier 必须进 seed”）。

### 五、风险 / 未覆盖

- **必须重启 DSH**（客户端）。
- 附件在会话创建后被删除/改名：seed 里的旧路径读不到，模型会报错并让用户重说；不自动重发 seed。
- 超过 12 个附件时只列前 12 条（按 Host 返回顺序）；没有分页。
- 通用会话不注入附件——如果用户想要“问答里也能看附件”，需要另开单元。
  - **2026-12-01 更新**：已另开单元 `T-20261201-T9` —— 通用会话现在也带附件，上述排除被移除。

### 六、手测清单（重启 DSH 后）

1. 章节下拉 → 给某章传一张图片（或 PDF）附件。
2. 新建「答疑」→ 看输入框 seed 是否有「附件（本章已有…）」和该文件的绝对路径。
3. 问一句“附件里这个公式/这道题……”→ 模型应直接 `read_image`/`read`，不再反问路径。
4. 转到通用会话新建：seed 里不应出现附件块。

**给 CHANGELOG 的草稿**：新建会话时，本章已经添加的附件会连同绝对路径一起交给模型；问“附件里的题”时它直接打开文件，不再先问你要路径。

---

## 2026-11-30 · T-20261130-J 书 id 修复（外部改名后的书架/位置归位）（工作区，未提交）

> 11-27 的老欠账：书 id 就是 `分片/<目录名>`（整本书是 `整本/<名>.pdf`），在插件外改名后，书架归属、上次阅读位置、会话关联都还指着旧 id，书会从书架掉出去。用户 2026-11-30 指示「改书 id 的现在做」。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **设置 → 数据多了「书 id 修复」**：点「扫描书 id」会列出指向不存在书籍的条目，以及能确定对应关系的映射；点「修复能确定的」把它们改到新 id 上——书架顺序、隐藏、上次阅读位置、会话链接、待确认会话、书签目录、产物目录、浏览器里的墨迹/遮罩/页码记录都会跟着走。
2. **认不准就不动**：映射来自拆分器写在 `<书库>/缓存/重命名记录/` 里的账本（新章文件名以新书 id 开头），一处旧 id 对应多个新 id、或账本没有记录时只报告、不动手；改之前把 `shelves.json` / `state.json` / `links.json` / `pending.json` 备份到 `~/.dsh/pdfdesk/backup/book-ids-<时间>/`。

### 二、内部与契约变化

- `src/host/book-ids.js`（新）
  - `readRenameLedger(libraryDir)`：读 `<库根>/缓存/重命名记录/*.json`，用条目的 `dir`（旧书目录）与 `new`（新章文件名，前缀即新书 id）投票。
  - `settleMapping(votes, currentIds)`：只接受“旧 id 已不存在、新 id 现在存在、候选唯一”的映射；多个候选记为 conflict。
  - `collectBookIds(libraryDirs)`：分片目录 + 整本 PDF 的书 id 全集（多书库一起看，避免把别的书库的书误判成失效）。
  - `scanBookIds` / `repairBookIds`：报告/落盘；`rewriteStore` 只替换 id 字符串，结构与 version 不变；备份后原子写。
  - 除四份 store 外，把 `.pdfdesk/{questions,bookmarks,attachments,cache}/<旧 id>` 与 `产物/<旧 id>` 一起改名（新 id 已存在时跳过）。
- `src/host/routes.js`：新增 `GET /pdfdesk/book-ids`（只报告）与 `POST /pdfdesk/book-ids/repair`（同源校验后修复）。
- `client.js`：设置 → 数据新增「书 id 修复」分区；修复成功后把浏览器 localStorage 里 `pdfdesk:(annots|masks|page):<旧 id>:…` 的键迁到新 id，并刷新书库。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 | **新增** `GET /book-ids`、`POST /book-ids/repair` | 不改既有路由 |
| `shelves.json` / `state.json` / `links.json` / `pending.json` | 只在映射命中时替换 id 字符串 | 结构与 version 不变；改前备份 |
| 书库内目录 | `.pdfdesk/{questions,bookmarks,attachments,cache}/<旧 id>`、`产物/<旧 id>` 改名 | 新 id 已存在时跳过 |
| 浏览器 localStorage | 迁移 `annots/masks/page` 三族键 | 只改 id 段 |
| locale | 新增 8 个中英键 | — |

### 四、验证记录（命令 + 退出码）

- `node --check`：`src/host/book-ids.js`、`src/host/routes.js`、`client.js` → 0。
- 新增 `book-ids-test.mjs`（仓库外）→ 0，20 条：账本投票、双候选放弃、扫描/映射/unmapped、四份 store 的精确改写、结构与 version 不变、备份存在、目录迁移（书签/产物）、再跑一次不重复改、磁盘 id 收集（分片+整本）。
- **真实数据只读扫描**（`scan-real-book-ids.mjs`）：2 个书库、磁盘上 34 个书 id；4 条失效（3 条在 `state.json`、1 条在 `shelves.json`），**1 条可确定映射**：`常微分方程 第2版 (袁荣) …` → `袁荣常微分方程`；其余 3 条账本无记录，按设计只报告不动。
- 回归：`check-keys` / `check-deps` / `host-test` / `ui-polish` / `t05-toolbar` / `bookmarks` / `attachment-cache` → 0。

### 五、风险 / 未覆盖

- **依赖拆分器的账本目录** `<书库>/缓存/重命名记录/`；账本被删/搬家时只能报告。人工改名且无账本的不猜。
- **旧会话标题仍带旧 id**：DSH 的会话名没有改，工作台按标题把会话归到章节，所以旧会话不会自动出现在改名后的书下（链接、书架、位置、墨迹都会回来，会话标题不会）。
- **一次只修当前书库的账本**：其他书库的失效 id 要切到那个书库再扫描。
- **目录迁移不做备份**：只改目录名，新 id 已存在则跳过并在 `moved` 里体现。
- 未做“工作台内一键改名（连文件一起搬）”——那是另一件事，本单元只归位。

### 六、手测清单（重启 DSH 后）

1. **先备份**：把 `~/.dsh/pdfdesk/` 与测试书库各拷一份。
2. 用一本测试书：把 `分片/<旧 id>` 目录改名，或直接对现有账本里的一本书执行外部改名。
3. 设置 → 数据 →「扫描书 id」：应列出失效条目；能确定的那条出现在映射里。
4. 点「修复能确定的」→ 提示修复条数；刷新书库：书回到原书架、位置与墨迹还在；`~/.dsh/pdfdesk/backup/book-ids-<时间>/` 里有四份原文件。
5. 想撤销：把备份里的四份文件拷回 `~/.dsh/pdfdesk/`，刷新。

**给 CHANGELOG 的草稿**：书籍目录（书 id）在插件外改名后，书架、阅读位置、会话关联和笔记不会再掉——设置里新增「书 id 修复」，按拆分器的重命名记录保守匹配，一键归位，改前自动备份。

---

## 2026-11-30 · T-20261130-K 长文交付闭环：`article_pdf`（工作区，未提交）

> C-14。长文档原本只“要求模型写长文、落 md→PDF”，但插件没有任何东西能把 Markdown 排成 PDF：模型只能把全文贴在对话里，用户再手动复制导出。用户 2026-11-30 指示：从简单的开始做，C-14 优先。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **长文档的回答现在真的会变成 PDF**：模型写完长文后会调用 `article_pdf`，本章的产物区里出现 `<标题>.pdf`（以及同名的 `.md` 源文件），对话里只留「钩子 / 结论 / 文件」三行，不再把整篇贴进聊天。
2. **排版用的是插件自己的引擎**：装了 Typst 就用 Typst（本机 0.15.1），否则退回 LaTeX；两者都没有时报一句「排版失败」并保留 Markdown 正文，不会假装成功。
3. 产物区里点开就能看、能打印；构建分发/迁移包时跟着走。

### 二、内部与契约变化

- `src/host/article-tool.js`（新）：`createArticleTool(deps)`。
  - 参数：`markdown`（必填，≤200 000 字符）、`title`（可选，≤120，清洗为文件名安全串，空则 `<书名> <章号> 长文`）。
  - 章节解析复用 `createChapterLocator`（与 `pdf_page` / `pdf_text` 同一份缓存）；产物目录 `chapterArtifactDir({ artifactDir: library.artifactDir }, book, code)`。
  - 写 `<标题>.md`，再用 `renderMarkdown(typeset.readingScript, md, pdf, typeset.env)` 排版；失败时删掉半成品 PDF，保留 md，并把原因写进错误。
  - 返回 `{ book, code, title, name, path, engine, chars }`，渲染成一段带路径的文字。
- `index.js`：注册 `article_pdf`（`when` 按章节会话过滤），复用启动时解析的 `typeset` 与 `renderMarkdown`。
- `client.js`：`tierSeed.long` 增加「写完后调 article_pdf …对话只留三行」，中英同步。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| 新增工具 | `article_pdf`（全局注册、按会话可见） | 不改既有工具 |
| 产物区 | 新增 `<标题>.pdf` + `<标题>.md` | 产物区本来就有；命名规则同导出 |
| `/pdfdesk/*` 路由 / 存储 / locale 键 | 未改 | — |
| prompt（tierSeed.long） | 一句扩写 | 不新增段 |

### 四、验证记录（命令 + 退出码）

- `node --check`：`src/host/article-tool.js`、`index.js`、`client.js` → 0。
- 新增 `article-tool-test.mjs`（仓库外；排版器是假的）→ 0：工具名、标题清洗与兜底、返回书名/章号、文件名、落盘位置（产物区）、PDF 与 md 都写、脚本与 env 透传、渲染文本、空正文/超长/非章节会话拒绝、`applies`、排版失败报错且删 PDF 留 md。
- **真实端到端**（`article-e2e.mjs`，Typst 0.15.1）：一篇带行内/行间公式的中文长文 → `拉格朗日定理为什么重要.pdf`，54 102 字节，`%PDF-` 头，engine=typst。
- `host-test` 输出确认注册：`tools= pdf_page(when),pdf_text(when),pdf_find(when),article_pdf(when)`。
- 回归：`check-keys` / `check-deps` / `ui-polish` / `tier-check` / `ai-mode` / `t05-toolbar` / `text-tool` / `page-tool` → 全 0。

### 五、风险 / 未覆盖

- **必须重启 DSH**（Host 新模块 + 工具注册 + 客户端 seed）。
- **依赖排版引擎**：Typst 未装且没有 TeX 时只能拿到 md + 明确报错；`typeset` 在启动时解析一次，装完 Typst 需要重启。
- **同名覆盖**：标题相同会覆盖上一次的 PDF/md（没有自动加序号）。
- **产物体积**：长文 PDF 每次几十到几百 KB，会进产物区与迁移包。
- **模型是否真的调用 `article_pdf`** 需要真机验证；seed 已写明，但模型可能仍把全文贴在对话里。
- 排版失败时错误文案里带 Typst/LaTeX 的原始报错，可能较长。

### 六、手测清单（重启 DSH 后）

1. 在有文字层或扫描件的任一章节，点「＋ 答疑」→ 选**长文**档，问一个值得写成短文的问题。
2. 期望：回答只留三行，模型调用一次 `article_pdf`；本章产物区出现 `<标题>.pdf`（可在产物列表里打开），同名 `.md` 也在。
3. 打开 PDF 看：标题、中文、行内/行间公式、分页正常。
4. 把 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe` 临时改名并重启 → 长文应报「排版失败（…）」而仍保留 md；改回并重启恢复。
5. 快答 / 精读档不应触发 `article_pdf`。

**给 CHANGELOG 的草稿**：长文档的回答现在会直接排成本章产物区里的 PDF（Typst 或 LaTeX），对话里只留三行；不用再把整篇复制出来手动导出。

---

## 2026-11-30 · T-20261130-L 感悟 v1：热力图日页笔记（工作区，未提交）

> C-03 的第一块。DEC-0015 把「感悟」定在成就感板块：按天、按书库收集，热力图点某天打开。本单元先落地“点某天 → 写当天感悟 → 存进书库”的最小闭环；胶囊入口与便签墙留到后续。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **年度热力图里点某一天，下面多了一块「当日感悟」**：直接写 Markdown，保存后进书库的 `.pdfdesk/journal/<日期>.md`；再点回来还在。
2. **公式两种写法都收**：粘贴 `\(x\)` / `\[...\]` 保存时会归一化成 `$x$` / `$$...$$`，和阅读器、排版用的是同一套。
3. 清空后保存＝删除当天笔记；读取/保存失败会在编辑框下面说明原因。

### 二、内部与契约变化

- `src/host/journal.js`（新）：`journalDir/journalFile`（`<库根>/.pdfdesk/journal/YYYY-MM-DD.md`）、`normalizeJournal`（`\[…\]`→`$$…$$`、`\(…\)`→`$…$`、统一换行、20 000 字符上限）、`readJournal`、`writeJournal`（原子写，空内容删文件）、`listJournalDays`（按日期区间列出有笔记的日子）。
- `src/host/routes.js`：`GET /pdfdesk/journal?day=`（单日）/`?from=&to=`（区间列表），`PUT /pdfdesk/journal { day, markdown }`；PUT 校验同源，非法日期 400。
- `client.js`（`HeatmapDialog`）：选中某天后加载当日笔记、textarea 编辑、「保存」PUT；样式 `.md-heatmap-journal` / `.md-journal-input`；中英各 6 个文案键。
- 读回时去掉文件末尾那一个换行，保证“存什么读什么”。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 | **新增** `GET/PUT /pdfdesk/journal` | 不改既有路由 |
| 书库存储 | **新增** `.pdfdesk/journal/<YYYY-MM-DD>.md` | 跟书库、进备份；一天一个文件 |
| localStorage / 番茄钟记录 | 未改 | — |
| locale | 新增 6 个中英键 | — |

### 四、验证记录（命令 + 退出码）

- `node --check`：`src/host/journal.js`、`src/host/routes.js`、`client.js` → 0。
- 新增 `journal-test.mjs`（仓库外，模块 + 真实 handler）→ 0：公式归一化、CRLF、空白归一、20 000 上限、写读一致、空内容删文件、区间列表与非法文件名过滤、GET 单日/区间、PUT 归一化落盘、非法日期 400、POST 405、跨站 403。
- 新增 `journal-ui-test.mjs`（仓库外，静态）→ 0，10 条：点天加载、PUT 保存、失败提示、保存按钮门控、textarea/样式、空选中清草稿、中英文案、路由接线与同源校验。
- 回归：`check-keys` / `check-deps` / `host-test` / `ui-polish` / `t05-toolbar` / `study-clock-ui` / `article-tool` / `bookmarks` → 0。

### 五、风险 / 未覆盖

- **只有编辑，没有预览**：textarea 里是纯 Markdown，公式不渲染（渲染要接排版引擎，另开单元）。
- **未做**：胶囊快速入口、便签墙（按天并列/按书库汇总）、按月翻页、搜索。
- 没有学习时钟时热力图是空白格，但仍可点任意一天写感悟——这是有意的兜底；日期窗只显示当年。
- 输入不自动保存（明确按「保存」），避免每敲一个字都写盘。

### 六、手测清单（重启 DSH 后）

1. 主书架点热力图卡 → 年度视图里点任意一天：下方出现「当日感悟 · 日期」与输入框。
2. 写一段带公式的文字（`\(x^2\)`、`行间 \[a^2\]`），点保存 → 提示已保存；关掉再点同一天，内容还在且公式已变成 `$x^2$`、`$$a^2$$`。
3. 把内容清空再保存 → 关掉重开，编辑框为空，`.pdfdesk/journal/<日期>.md` 文件已删除。
4. 连写两天：`GET /pdfdesk/journal?from=…&to=…` 能列出两天（可用开发者工具或直接看文件）。
5. 中文/英文界面各看一次文案。

**给 CHANGELOG 的草稿**：年度热力图里点某一天，可以直接写下当天的感悟（支持公式），存进书库随书带走；再点回来还在。

---

## 2026-11-30 · T-20261130-M 感悟 v2：便签墙 + 快速入口 + Markdown 预览（工作区，未提交）

> C-03 剩下的三块：热力图里按月的便签墙、工作台头部的快速入口、笔记的 Markdown 预览。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **年度热力图里多了「感悟墙」**：本年有笔记的日子按月分组列成小胶囊（日期 + 开头一句），点一下就把那天的笔记加载到下面的编辑框；标题栏写着「本年共 N 天有感悟」。保存后这面墙立刻刷新。
2. **工作台头部多了「感悟」按钮**：不用进书库，直接写今天的笔记（弹窗里就是同一天的编辑器）。
3. **笔记可以先预览再保存**：编辑器里「预览」按 Markdown 渲染（标题、粗斜体、代码、列表、段落，公式按原样显示），再点一次回到编辑。

### 二、内部与契约变化

- `client.js`
  - 抽出共用组件 `JournalEditor({ day, onSaved })`：按天加载、编辑、预览、保存；热力图日页与快速入口共用。
  - 新增 `markdownToHtml` / `inlineMarkdown` / `escapeHtml`：一个小型 Markdown 渲染器，**全部输入先转义**，只产出标题/段落/列表/代码/强调。
  - `HeatmapDialog`：按年请求 `journal?from=…&to=…` 生成按月分组的便签墙；`noteRev` 让保存后重新拉取。
  - 工作台头部新增「感悟」按钮 + `journalOpen` 模态（标题为今天日期）。
  - 样式：`.md-journal-wall/-month/-chips/-chip/-preview`；中英各 9 个新文案键。
- `src/host/journal.js`：`listJournalDays` 的每一项多返回 `preview`（空白折叠后前 120 字），供便签墙显示摘要。
- 未改：路由形状、文件格式、番茄钟记录。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` / `src/host/journal.js` / `routes.js` → 0；`check-keys` → 0。
- `journal-test.mjs`（仓库外，模块 + 真实 handler）→ 0（原有断言 + `preview` 字段）。
- `journal-ui-test.mjs`（仓库外，静态）→ 0，19 条：共用编辑器、按天加载、PUT、保存门控、失败提示、预览切换、Markdown 渲染与转义、按年拉取、按月分组、便签点击、摘要、保存后刷新、墙/快速入口/双语文案、路由接线。
- 回归：`check-keys` / `host-test` / `ui-polish` / `study-clock-ui` / `t05-toolbar` / `bookmarks` / `article-tool` → 0。

### 四、风险 / 未覆盖

- **预览不是排版**：公式只按文本显示（不渲染 TeX），需要看排版效果用 `article_pdf` 出 PDF。
- **便签墙只显示当年**；跨年要切年份（顶部 ‹ ›）。
- **快速入口写的是“当前书库”**：多书库时按活动书库落盘。
- 90 天/一年内笔记较多时，列表限高滚动（150px），没有搜索与分页。
- 预览用 `dangerouslySetInnerHTML`，输入已全量转义；如以后接入真实 Markdown 库需重新评估。

### 五、手测清单（重启 DSH 后）

1. 打开年度热力图：下方出现「{年份} 年 · 共 N 天有感悟」与按月的胶囊；点一个胶囊，编辑框加载当天内容。
2. 写一条新笔记并保存 → 墙上立刻多出当天的胶囊。
3. 编辑器点「预览」→ 标题/列表/加粗/代码按样式渲染；再点「编辑」回到文本。
4. 工作台头部（书架页即可）点「感悟」→ 弹出今天的笔记；写、保存、关掉再打开还在。
5. 中英文界面各看一次文案；窄屏下胶囊换行不溢出。

**给 CHANGELOG 的草稿**：这一年写过感悟的日子会按月在热力图下列成一排便签，点一下就回到那天；工作台顶部随时能写今天的笔记，写完还能先预览 Markdown。

## 2026-11-30 · T-20261130-N 白纸 C-04：按章的自由书写页（工作区，未提交）

> DEC-0015 的第一项缺口：不依附 PDF 的自由书写页。用户 2026-11-30 确认按提案做（章节面板一组、A4 单页、存进书库、可删不导出）。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **每章多了一组「白纸」**：章节面板里与提取 / 答疑 / 习题并列，组头一个「＋ 白纸」；一张纸一行，点开就写，行尾 × 删除（先确认，删了不能恢复）。
2. **一张 A4 白纸**：笔、橡皮、文字、直线 / 箭头 / 矩形 / 菱形 / 椭圆，颜色与线宽跟阅读器同一套；撤销 / 重做各最多 40 步，可一键清空（也要确认）。
3. **自动保存**：停笔约 0.7 秒写进书库；关窗口前再补一次。工具条右侧显示「保存中… / 已保存 / 保存失败」。
4. **白纸随书库走**：存在 `<书库>/.pdfdesk/blanks/`，跟着备份迁移；换浏览器、清站点数据都不丢。

### 二、内部与契约变化

- 新 Host 模块 `src/host/blanks.js`
  - 文件：`<库根>/.pdfdesk/blanks/<书>/<章>.json`，`{ format: 1, book, code, blanks: [{ id, title, createdAt, updatedAt, size: { width: 794, height: 1123 }, elements: [] }] }`；一空列表就把文件删掉。
  - 元素沿用阅读器 annots 的结构（`kind: stroke | shape | text`），所以渲染器与手势都能直接复用。
  - 读取时清洗：id `b-…`、坐标夹到 0..1、线宽 1–24、字号 8–96、文本 ≤ 2000 字、单笔 ≤ 6000 点、每张 ≤ 4000 个元素、每章 ≤ 40 张、尺寸强制 A4；坏记录丢弃，坏文件读成空。
  - 写入是 temp + rename；`saveBlank` 整张替换，`deleteBlank` 少一张重写，`listBlanks` 只回卡片（不含元素）。
- 路由 `${PREFIX}/blanks`（`routes.js`）：`GET`（`?book&code` 列表；加 `?id=` 取整张）、`POST`（新建，回整张）、`PUT`（整张替换）、`DELETE`（删）；都经 `resolveChapter` 校验书与章，写操作与删除都查同源；满额 409 `blanks-full`、找不到 404 `blank-not-found`。
- `client.js`
  - `ChapterBlanks({ bookId, code })`：自取列表、新建即开、删除确认、错误条；挂在 `ChapterSessions` 的题目组后面（`h(ChapterBlanks, …)`）。
  - `BlankView({ blank, bookId, code, onClose })`：A4 单页 + 工具条 + 700 ms 防抖保存 + 卸载前 flush；撤销栈是内存里的 40 步，`endGesture` 会把「点一下笔没画成」的空步弹掉。
  - 复用而非另起：`createInkGestures`（笔/橡皮/形状）、`InkMarks`（渲染）、`NoteEditor`（文字框）、`inkPointOfFree`（坐标）、`inkEraseReach`（橡皮半径）、`penPalette` / `noteStyle`（颜色与字号来源）；**没有**第二套页状态、第二套 `annotDown/annotUp`。
  - `InkMarks` 加可选 prop `paperInvert`：白纸永远是白纸，不受「反色阅读」偏好影响；不传时行为与以前完全一致。
  - 样式：`.md-blank-modal/-body/-rail/-colors/-width/-status/-stage/-page`；纸白 `#fff` 与既有 `.md-split-page` 一致，其余全用 `--pdf-*` / `--dsw-*`。
  - 中英各 18 个新文案键。
- 未改：阅读器的页状态、`/pdfdesk/*` 既有路由、localStorage 键、番茄钟记录、`package.json` 字段。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` / `src/host/routes.js` / `src/host/blanks.js` → 0。
- `blank-test.mjs`（仓库外，真实 handler + 临时书库）→ 0：建/列/取单张、清洗（丢垃圾元素、坐标夹紧、字号夹紧）、A4 强制、手改文件修复、坏 JSON 读空、删除后文件消失、41 张回 409、跨站 403、PATCH 405、缺纸 404、`..` 书 400。
- `blank-ui-test.mjs`（仓库外，静态）→ 0，22 条：章节组与新建、卡片与删除确认、复用墨迹层与文字编辑器、无第二套页存储、`annotDown/annotUp` 仍各只有一套、路由四种方法、纸白是唯一硬编码色、双语键齐全。
- 回归 30 个脚本全 0：`check-keys` / `check-deps` / `host-test` / `tier-check` / `page-tool-test` / `text-tool-test` / `reader-history-test` / `bookmarks-test` / `bookmarks-ui-test` / `attachment-cache-test` / `seed-attachments-test` / `book-ids-test` / `article-tool-test` / `journal-test` / `journal-ui-test` / `study-clock-ui-test` / `ui-polish-test` / `t05-toolbar-test` / `ai-mode-test` / `release-guard-test` / `shortcuts-test` / `layout-test` / `env-guide-test` / `reader-ui-geometry-test` / `fit-cap-test` / `split-ui-test` / `change-record-test`。
- 无效：`ai-translate-wiring-test` 仍在用旧的 `ctx.provide` 假 ctx（本单元没碰 `index.js`）；`heatmap-gallery` 是浏览器画廊，沙箱内起不了 CDP，与本单元无关。

### 四、风险 / 未覆盖

- 白纸按「书目录名 + 章码」落盘，和书签、标注同一约定；外部改书名后白纸留在旧目录，**书 id 修复目前不迁移 blanks/**（已记进 todo 候选）。
- 删除不可恢复：没有回收站。
- 只做单页：没有多页、没有滚动续纸；没有选择/拖动/缩放已有笔迹；不做导出、打印、缩略图。
- 文字要双击编辑时得先选「手」工具（和阅读器一样，笔/橡皮选中时文字不吃点击）。
- 手感项（笔压曲线、橡皮半径、A4 在 1280 宽下是否够写）只能手测。

### 五、手测清单（重启 DSH 后）

1. 打开任意一章 → 章节面板最下面出现「白纸」组；点「＋ 白纸」→ 弹出空白 A4，卡片同时出现在列表。
2. 用笔写两笔、按橡皮划过一笔、切「文字」拖一个框并输入中文 + `$x^2$`；再画一个矩形。
3. 关掉白纸 → 重新点开同一张：笔迹、文字、矩形都在；工具条右侧显示「已保存」。
4. 撤销两次、重做一次；「清空」并确认 → 纸面清空，撤销能找回。
5. 删除卡片上的白纸 → 确认框；删完列表空，重新进章还是空。
6. 深色模式下白纸仍是白纸、笔迹颜色正常；1280 宽窗口下 A4 完整可见，页内滚动不溢出。
7. 中英文界面各看一次：组名、新建、删除确认、保存状态。

**给 CHANGELOG 的草稿**：每章可以摊一张 A4 白纸，随手写推导、抄例题、画图；笔、橡皮、文字和形状与阅读器同一套手感，写完自动存进书库，关掉再开还在，不想要就删。

## 2026-11-30 · T-20261130-O 感悟入口从工作台头部移进番茄钟胶囊（工作区，未提交）

> 用户 2026-11-30 指示：「感悟不应该放在工作台头部，而应该放进番茄钟胶囊的菜单里」，尽快。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. 工作台头部的「感悟」按钮**去掉了**，头部只留返回 / 设置 / 刷新。
2. 番茄钟胶囊点开后，按钮行左侧多了「感悟」：点它直接弹出今天的笔记（和热力图里点当天是同一份），胶囊自动收起。
3. 只装了番茄钟、没装 PDF 阅读时不会出现这个按钮（不留死入口）。

### 二、内部与契约变化

- 新增**跨插件浏览器事件契约**（两者都是 `window` 上的 `Event`，不带 payload）：
  - `study-clock:hello`：胶囊挂载时、每次展开面板时播报一次。
  - `pdfdesk:journal-ready`：PDF 阅读应答，表示本页有感悟编辑器；挂载即播报，收到 hello 再播报。
  - `pdfdesk:open-journal`：点「感悟」时派发，PDF 阅读收到就打开当天笔记。
- `client.js`
  - 删掉头部的感悟按钮；工作台页不再持有 `journalOpen` 状态与那份模态（避免出现两套入口）。
  - 新增常驻桥接 `JournalBridge`，注册进 `shell.overlay`（`id: pdfdesk-journal`，`order: 45`）：监听 `study-clock:hello` 回 `pdfdesk:journal-ready`、监听 `pdfdesk:open-journal` 打开当天笔记，挂载时先播报一次；模态标题仍是 `journalQuickTitle`，内容仍是共用 `JournalEditor`。**它是常驻的**，所以在会话页点胶囊也能写感悟，不限于工作台页面。
  - 删掉随按钮一起失去用处的 `journalQuick` / `journalQuickHint` 两个键（中英各一）。
- `packages/study-clock/client.js`
  - `Widget`：`journal` 可用态；监听 `pdfdesk:journal-ready` 置真；挂载与展开面板时派发 hello。
  - `Panel({ journal, onJournal })`：`.sc-actions` 行首加「感悟」文字按钮（有 title 提示），点击派发 `pdfdesk:open-journal` 并 `setOpen(false)`。
- 未改：journal 路由与文件格式、热力图与便签墙、番茄钟记录与设置。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` → 0；`node --check packages/study-clock/client.js` → 0。
- `journal-ui-test.mjs` → 0，20 条（含「头部不再有按钮」「胶囊经 window 事件打开」「hello/ready 握手」三条新断言；`journalQuickTitle` 双语仍在）。
- `study-clock-ui-test.mjs` → 0，25 条（新增 4 条：面板有入口且只在工作台应答后出现、先自报家门、点它只发事件并收起、工作台侧挂监听并立即播报）。
- `check-keys` → 0；`check-deps` → 0；回归同上（`ui-polish` / `shortcuts` / `layout` / `t05-toolbar` / `release-guard` / `journal-test` 全 0）。

### 四、风险 / 未覆盖

- 两个插件靠 `window` 事件名耦合：任一边改名就静默失效（表现为入口不出现，不报错）。名字已写进 DEC-0018 作为契约。
- 番茄钟单独安装时入口隐藏，这是有意的；但若 PDF 阅读挂载很晚且用户一直没有再展开面板，入口要等下一次展开才出现。
- 桥接依赖宿主的 `shell.overlay` 槽位。没有这个槽位的宿主上，桥接不会挂载：表现为胶囊里没有「感悟」，工作台头部也没有（不报错，但功能不可达）。
- 面板只有 320px 宽，三枚文字按钮（感悟 / 结束 / 跳过休息）在中文下不换行，英文界面没做（该面板本来就是中文字符串）。

### 五、手测清单（重启 DSH 后）

1. 确认工作台头部没有「感悟」了。
2. 点番茄钟胶囊展开面板 → 按钮行左侧有「感悟」；点它 → 弹出今天的笔记，胶囊收起。
3. 写一条并保存，去年度热力图点今天 → 看到同一条内容。
4. 切换中英文界面：面板本身是中文，头部不再有「感悟 / Note」按钮。

**给 CHANGELOG 的草稿**：写感悟不用再跑回工作台顶部——番茄钟胶囊展开后点「感悟」就是今天的笔记，写完胶囊自己收起；头部只留真正属于工作台的按钮。

## 2026-11-30 · T-20261130-P 附件点击预览 C-06（工作区，未提交）

> 交接 §3.2：先确认 DSH 右侧预览能否打开书库里的任意文件，能开就在会话右栏打开，不能就退回抽屉。

### 0. 技术前置（实测结论）

- 官方右栏只认 `sidebarRight.openResource('dsh-resource://file/session/<sid>/<rel>')`，地址里**必须有已挂载的会话**；`client.js` 现有的 `openPdfInSession` 也是等 `sidebar.mounted === sessionId` 才打开。
- 章节面板是插件自己的页面，没有会话；那里的附件点击拿不到 `sid`，所以官方右栏**不是**后备方案的一个可行分支。
- **结论**：按交接允许的「退回抽屉」实现——点击附件行打开插件自己的抽屉，会话有无都能用；PDF/图片/文本都能就地看，其余类型给「在浏览器打开」。
- 附件字节本来就有 `GET /pdfdesk/attachments/file`（PDF 与图片 MIME 已分好），这次只补前端，不改路由。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **点附件名就能看**：章节详情里的附件从「点开等于下载/新开一个空标签」变成打开抽屉——图片直接显示，PDF 直接翻，Markdown / txt / json 等文本直接读。
2. **其它类型不再白屏**：不在可预览范围的文件给一句说明 + 「在浏览器打开」和「关闭」两个按钮。
3. 删除附件的 × 行为不变（仍是确认后删）。

### 二、内部与契约变化

- `client.js`
  - 新增 `attachmentKindOf(name)`：image（png/jpg/jpeg/webp/gif/bmp/svg/avif）、pdf、text（md/markdown/txt/json/csv/tex/log）、other。
  - 新增 `AttachmentPreview({ name, url, onClose })`：图片 `<img>`、PDF `<iframe>`、文本 `fetch` 后 `<pre>`（截断 200 000 字）、其它给说明；页脚「在浏览器打开」（同源 `attachmentUrl`）+「关闭」。
  - `ChapterRow`：附件名从 `<a target="_blank">` 换成 `<button>`，点击 `setAttachPreview(item)`；抽屉渲染在同一行里（`key` 用文件名，换文件不残留旧内容）。
  - 样式：`.md-attach-modal/-image/-frame/-text`；`.md-attach-link` 补上按钮复位（`font: inherit; background: none; border: 0; padding: 0`）。
  - 中英各 6 个新文案键。
- 未改：`/pdfdesk/attachments*` 路由、manifest 结构、上传/删除逻辑、`sidebarRight` 的既有用法（阅读器仍照旧把章节 PDF 送进会话右栏）。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` → 0。
- `attachment-preview-test.mjs`（仓库外，静态）→ 0，10 条：扩展名分流、行改按钮、不再裸链、三种渲染分支、文本截断与失败提示、其它类型出口、不依赖 `sidebarRight`/`dsh-resource`、MIME 分支、无新硬编码色、双语文案。
- `attachments-test.mjs`（真实 handler）→ 0（上传/列表/删除/穿越/上限未受影响）。
- 回归同上（`check-keys` / `check-deps` / `host-test` 等）。

### 四、风险 / 未覆盖

- **大 PDF 走 iframe**：用的是浏览器内置查看器，不是阅读器那套笔迹/翻页；要标注仍要进阅读器。
- 文本预览只认 UTF-8，GB18030 会显示乱码（`/pdfdesk/artifact/text` 有编码探测，附件这条路没做）。
- 图片没有缩放/旋转；SVG 走 `<img>`，外部引用会被 CSP 拦（正常）。
- 「在浏览器打开」在 Electron 里可能开新窗口也可能交给系统浏览器，取决于宿主。
- 附件在阅读器右侧栏里仍然没有入口（那里的预览是章节 PDF）。

### 五、手测清单（重启 DSH 后）

1. 给一章传一张图片、一个 PDF、一个 `.md`、一个 `.zip`。
2. 依次点四个名字：图片居中显示，PDF 能在抽屉里翻页，md 显示文本，zip 显示说明 + 「在浏览器打开」。
3. 点「在浏览器打开」→ 文件在新窗口/浏览器里打开。
4. 换一个附件再点，抽屉内容是新的（不残留上一个）。
5. 删除按钮仍然先确认再删；删除后列表立刻少一行。
6. 深色模式下抽屉与文本底色正常。

**给 CHANGELOG 的草稿**：章节里的附件现在点一下就打开：图片直接看、PDF 直接翻、文本直接读，其它文件给一个「在浏览器打开」的出口，不必再下载下来才知道是什么。

## 2026-11-30 · T-20261130-Q 按书画像 C-09：概念账本 + 注入 + 「看不懂」（工作区，未提交）

> 用户 2026-11-30 拍板四项（存储/写入/按钮/位置），见 DEC-0019。目标：答疑按读者在这本书里的真实进度讲，而不是每章从零开始。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **答疑开始按你在这本书里的真实进度讲**：新会话的上下文里多一段「本章概念画像」（只有名字和状态，不解释），标「没学过」的概念当第一次讲，「看过但虚」的要用一个具体动作重新落锚；名单不会被复述到回答里。
2. **每条回答下面有「看不懂」**：点开列出这次会话讲到的概念，点哪个就把哪个记成「没学过」；只影响以后怎么讲，不改书里的内容。没有概念记录的会话不显示这个按钮。
3. **模型会自己记账**：每次讲解后它调用 `concept_mark` 记 1–3 个真正讲到的概念（默认「看过但虚」），账本落在书库里，随备份走。

### 二、内部与契约变化

- 新 Host 模块 `src/host/concepts.js`
  - 文件：`<库根>/.pdfdesk/concepts/<书>.json`，`{ format: 1, book, concepts: [{ name, chapter, state, evidence: [{ sessionId, kind, at }], updatedAt }] }`。
  - 三态 `known / shaky / unknown`；上限每书 400 个、名字 80 字、证据 20 条；原子写；坏文件读成空。
  - `markConcepts`：答案标记（`kind: answer`）默认 `shaky`，**不降级** `known` 与 `unknown`；读者表态（`kind: user`）总写到 `unknown`，且后续答案不覆盖。
  - `sessionConcepts`：按会话扫账本目录，反查书/章与最近一批概念（「看不懂」按钮只拿到 sessionId）。
- 新工具 `src/host/concept-tool.js`：`concept_mark`，参数 `concepts[1..3]`（`name` 必填、`state` 可选），`applies` 只对「有章节的会话」可见。
- 路由：`GET /pdfdesk/concepts?book&code`（读本章）、`GET /pdfdesk/concepts/session?session`（按钮用）、`POST /pdfdesk/concepts/mark`（按钮写，同源）。
- `client.js`
  - `loadChapterConcepts`：两个建会话入口（新建 / 补 seed）都把本章 ≤ 8 条画像拼进 seed。
  - `ConceptAction`：注册到 `conversation.chat.assistant-actions`（`id: pdfdesk-concepts`，`order: 60`），有记录才渲染，点外关闭，点概念即写并变 ✓。
  - 样式 `.md-concept-*`（只用 `--pdf-*` / 既有 `--dsw-*`）；中英各 9 个文案键（含 3 个 `conceptState.*`）。
- 未改：阅读器页状态与墨迹、白纸、附件、感悟、番茄钟。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` / `index.js` / `src/host/concepts.js` / `src/host/concept-tool.js` / `src/host/routes.js` → 0。
- `check-keys` → 0；`check-deps` → 0；`host-test` → 0，且打印 `tools= pdf_page(when),pdf_text(when),pdf_find(when),article_pdf(when),concept_mark(when)`。
- `concept-test.mjs`（仓库外，真实 handler + 临时书库）→ 0：新概念默认 shaky；读者 unknown 粘住不被后续答案降级；known 不降级；大小写/空格去重；名字截断、证据上限、一次最多 3 个；按章过滤；按会话扫描；坏文件读空；`..` 书与坏章码被拒；三条路由 200/400/403/405；工具的写入与 `applies`。
- `concept-ui-test.mjs`（仓库外，静态）→ 0，21 条：账本路径/上限、判定优先级、会话扫描、seed 注入与 concept_mark 提示、两个建会话入口、动作行注册、无记录不渲染、写回与变样、点外关闭、三条路由与同源、工具注册与章节门控、双语文案、无新硬编码色。

### 四、风险 / 未覆盖

- **模型是否稳定调用 `concept_mark` 未知**；不调用就没有条目，「看不懂」也不会出现（表现为画像不生效，不报错）。要在真实会话里看工具卡片确认。
- 「看不懂」只挂在**已完成**的回答上；流式中的回答没有按钮。
- 同名概念跨章合并，章保留第一次出现的那一章；没有时间衰减、没有复习计划、没有 `known` 的写入路径（只能手改 JSON）。
- `sessionConcepts` 每次调用都 readdir 整个账本目录；有前端会话缓存，但多书库、多书时仍是线性成本。
- seed 只注入 ≤ 8 个概念，按最近更新排序；极长章节会漏掉不常用的。

### 五、手测清单（重启 DSH 后）

1. 在某章开一个新的答疑会话，问一个概念；回答后看聊天里的 `concept_mark` 卡片，并打开 `<库根>/.pdfdesk/concepts/<书>.json` 确认条目。
2. 回答下方出现「看不懂」→ 点开 → 点一个概念 → 变成「✓」并提示「已记下」；文件里该概念 `state` 变 `unknown`。
3. 同章再问一次：seed 里应出现「本章概念画像」，且该概念列在「没学过」。
4. 工作台的通用会话（不属于任何章）里不应出现「看不懂」。
5. 重启 DSH 后再看账本仍在；把 JSON 改成 `known` 再问，模型应按「已会」一带而过。

**给 CHANGELOG 的草稿**：答疑不再每章从零开始——你在这本书里学过什么、哪一步还虚，会跟着书一起记；每条回答下面多一个「看不懂」，点一下就把那个概念记下来，下次自动讲浅一点。

## 2026-11-30 · T-20261130-R 书架「移入子书架」：只列子书架 + 移出原书架（工作区，未提交）

> 用户 2026-11-30 报：「在书架里点移入书架，应当只显示子书架，且现在不会在原书架里移除书本的显示，需要调整，这应当是嵌套的」。

### 一、根因（先定位后修）

两处入口对「嵌套」的语义不一致：

1. **选择框喂的是全部书架**：`ShelfPickDialog` 拿的是 `shelfGroups.shelves`，在「甲」书架里也能看到顶层书架和别的分支的 shelf。
2. **写入只加不删**：`addSelectedToShelf` 走的是 `shelfAddBooks`，它只往目标 shelf 的 `books` 里追加，从不碰当前 shelf。于是「移入」实际是「贴标签」：书同时留在原书架和目标子书架里，原书架继续列它。
3. 对照：从选中项**新建**书架走的是 `shelfCreateFromSelection`，它会（在嵌套时）把书从父书架 `books` 里过滤掉——两条入口对同一件事给出两种结果。

### 二、修法（client.js，只改这一处语义）

- 新增 `shelfChildShelves(groups, group)`：主书架返回顶层（`parent` 为空）书架，书架内返回**直接子书架**；超出这一层的 shelf 不出现。
- 新增 `shelfMoveBooks(groups, from, shelfId, ids)`：
  - 目标必须是 `from` 的直接子（主书架时必须是顶层），否则返回 `null`（也顺带杜绝环）；
  - 加进子书架（去重、保持顺序），同时从 `from` 的 `books` 里移除；`from` 为 null（主书架）时没有可移除的，只做归档；
  - 无变化（子书架已全有、父书架也没有这些书）返回 `null`，由调用方提示「已经有了」。
- `addSelectedToShelf` 改用 `shelfMoveBooks(shelfGroups, group, …)`；通知按层级分文案：主书架「已加入」，书架内「已移入」。
- `ShelfPickDialog` 收 `nested`，标题/提示/空态三处文案按层级切换；`canAddToShelf` 改为「有直接子书架」。
- 选中条按钮：书架内显示「移入子书架」（主书架仍是「加入书架」）；禁用时提示先「新建书架」（新建本来就会嵌套到当前书架）。
- 文案：中英各新增 5 键（`shelfMoveTo` / `shelfMoveToTitle` / `shelfMoveToHint` / `shelfMoveEmpty` / `shelfMovedTo`）。
- 未改：`shelfAddBooks`（拆分、书内「添加 PDF」仍用它，语义是「加入当前书架」，正确）、`shelfAddBooksTo`、`shelfCreateFromSelection`、Host 的 `shelf-groups.js` 存储结构。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` → 0；`check-keys` → 0；`check-deps` → 0。
- `shelf-add-to-test.mjs` → 0（扩充到 32 条）：原有 `shelfAddBooks` 7 条；新增 `shelfMoveBooks` 行为 7 条（进子书架、出父书架、计数、去重、拒收非直接子、无变化返回 null、子书架枚举只到直接子）；接线/文案 18 条。含两条负向对照（去掉去重、去掉「移出父书架」都会让断言失败）。
- `shelf-view-single-source-test.mjs` → 0（把「shelfAddBooks 用了 4 次」按新结构改为 3 次，并新增「shelfMoveBooks 定义一次、只有选中项用它」）。
- 回归：`shelf-nested-create-test` / `shelf-add-pdf-test` / 全套 34 个脚本 → 全 0。

### 四、风险 / 未覆盖

- 旧数据里如果一本书**已经同时**在父书架和某个子书架（历史「贴标签」行为造成），这次不会自动清理；在父书架里再移动一次它就只剩一处。没有做迁移。
- 只支持「向下一层」移动；把书从子书架移回父书架仍用「移除」（`shelfRemove`）后再从主书架归档。
- 悬空 `parent`（父 shelf 被删）的子书架本来就既不在集合卡也不在选择框里，这是既有行为，本单元没碰。

### 五、手测清单（重启 DSH 后）

1. 进「甲」书架，选中 2 本书 → 按钮显示「移入子书架」；点开只列甲的直接子书架（不再出现顶层/别的分支）。
2. 选「甲·一」→ 提示「已移入「甲·一」：2 本」；这 2 本从甲消失，甲·一的计数 +2。
3. 甲没有子书架时按钮是灰的，悬停提示先「新建书架」；新建后它出现在甲下面，书也移了过去。
4. 主书架选中书 → 按钮仍是「加入书架」，只列顶层书架；加入后书从主书架消失。
5. 往同一个子书架再移一次同一批书 → 提示「已经有这些书了」，不产生重复。

**给 CHANGELOG 的草稿**：书架现在是真正嵌套的：在书架里选书点「移入子书架」，只列出这一层的子书架，移过去之后书就从原书架移走，不会两边都出现。

### 六、补充（23:35 用户复报：父书架仍列出子书架里的书）

- **复现**：`数学分析` 下有子书架（截图里 2 本 / 9 本两张合集卡），父书架的书卡里仍然有那两本；子书架页本身正常。
- **根因**：不是刷新问题，是两层原因叠加——(1) 这类重复多半是**修复前「加入书架」只加不删**留下的数据；(2) `shelfView` 的成员只按 `shelf.books` 算，根本不知道「这本书已经归到子书架」，所以即便数据重复也照旧列出。
- **修法**：`shelfView` 在自定义书架里扣掉**任何后代书架（任意层、防环、上限 60）里已有的书**。视图层生效，**不改数据、不做迁移**，旧重复刷新后立刻不再显示；网格、空态、`members` 同源。后代收集内联在 `shelfView` 里，保持它可被测试单独 lift 出来跑。
- **顺带**：移动（§二）本来就会从原书架移除，所以「刷新后把同一批书再移一次」即可把数据也归一。
- **验证**：`shelf-view-single-source-test` 新增 2 条（父/祖父都排除后代书；`g1` 只渲染直接归档的 `b`）；`shelf-visibility-test` 2 条按新语义更新；`shelf-show-hidden-test` 保持 0；**全套 42 脚本全 0**；`node --check` / `check-keys` 0。
- **风险**：账(数)据里旧的重复条目仍在（只是不显示）；删除子书架后这些书会回到主书架；祖先/后代链断掉（父 shelf 被删）的子书架本来就不在列表里，属既有行为。

## 2026-12-01 · T-20261201-A 译文重排崩溃修复（`\Big/` 与脚注上标）+ 习题 PDF 一次成型（工作区，未提交）

> 用户 2026-11-30 报：「大文件的翻译失败」——deBruijn 第一章 20 页译文已付费翻译完，排版阶段 `py md2typst.py` 两次编译都失败（`unexpected hat`）；同一条消息里还报了物理习题出 PDF 要 30 分钟。用户 2026-12-01 指示：两个都要优化，**翻译不能降质量**，习题「修复即可」。

### 一、根因（先定位后修）

1. **致命：脚注上标没有底数**。译文里有 `$^{1)}$`（脚注号）。`latex_to_typst.parse_sequence` 对任何 `^` / `_` 都直接输出 `^(…)`，不检查前面有没有底数，于是转成 `^(1))`；Typst 数学的 `^` 必须挂在原子上，整章编译报 `error: unexpected hat`。
2. **降级：`\Big/` 被拒**。`parse_delimiter` 的白名单是 `( ) [ ] | .` 加几个具名符号，没有 `/`；素数定理那条 `\lim_{x\to\infty}\pi(x)\Big/\frac{x}{\log x}=1` 退回原始 LaTeX 等宽照排（不难看但不对）。
3. **放大器：渲染器没有数学兜底**。`md2typst` 失败后只会「去强调」重排一次，而这次坏在数学，第二次同样失败，整个 job 记 error。`__doc__` 里“坏公式只让那一行难看、不会让整章打不开”的承诺，只对**转换器明确拒绝**的公式成立，对**转成功但不是合法 Typst** 的公式不成立。
4. **习题慢的根因（实测，非模型问题）**：物理 c06 那轮 104 步 / 121 次工具调用 / 33 分钟 / 10.9M token（含缓存读）/ $0.82；其中 `crop_figs.py` 被重写 9 次、`xelatex` 跑了 6 次、`read_image` 53 次。书库 `工具\` 里没有裁图/网格工具（只有 pdfkit），模型只能自己写 PIL 脚本反复试坐标——约三分之一时间耗在这里。

### 二、修法

- `tools/latex_to_typst.py`
  - `parse_sequence`：脚本前面没有任何原子时先补一个 `""` 空底数（公式开头、`{…}` 组开头都覆盖）。例：`^{1)}` → `""^(1))`。
  - `parse_delimiter`：裸定界符白名单加 `/`（`\Big/`、`\left/` 都能过），仍带既有的 `big_size_ignored` warning。
- `tools/md2typst.py`
  - 新增模块级 `RAW_MATH`（只在 `render()` 的最后一轮打开，`finally` 复位）；`formula()` 在兜底轮把所有公式按原始 LaTeX 照排并计数。
  - `render()` 重排顺序改为：正常 → 去强调 → **去强调 + 全部公式原始 LaTeX**；第三轮成功后打一条汇总 warning（含 typst 报错尾巴），即使再坏也不会出现“打不开的 PDF”。模块 docstring 的降级清单同步。
- 习题导出（仓库外的工作区约定，不属于插件运行时）
  - 新增 `tools/pdf_grid.py`：`pdftoppm + Pillow`（与 `pdfkit.py` 同后端，工作区 python 不需要 PyMuPDF），把一页渲成带 0.0–1.0 归一化网格、边距带刻度的 PNG；中间页图写在输出旁边而不是 `%TEMP%`（沙箱不允许子进程写临时目录）。
  - 新增 `tools/crop_figure.py`：按同一套归一化坐标一次裁一张图成 PNG（默认 220 dpi），中间页图用完即删。
  - `tools/规范/03_习题解答.md`：新增「要 PDF 时（文件交付）」一节——一次渲完习题页 → 网格页图读出图框 → 同一段命令里批量裁图 → `.tex` 一次写完 → `xelatex` 只跑两次；并把「不写文件」改成「用户明确要 PDF 时例外」。
  - 两个新工具与 `03_习题解答.md` 已同步到 `D:\长期文件\数学文件拆分稿\工具\` 与 `…\规范\`（书库侧是手工复制，仓库仍是源）。

### 三、验证记录（命令 + 退出码）

- 转换器单测（`latex_to_typst.convert_latex`）：`^{1)}` → `""^(1))`、`\Big/` → `/`（warning 只报 `big_size_ignored`）、`a\Big/b` → `a / b`；产物交给 typst `compile` → 0。
- 全章回归：把 `tr-mx3f9br9.md` 的 577 次公式转换全跑一遍 → **0 失败**；把结果拼成一页 typst 编译 → **rc 0**（修复前同一步报 `unexpected hat`）。
- 真实重排：`py tools/md2typst.py <缓存译文> <out.pdf>`（`MATH_DESK_NO_TITLE=1`、书页尺寸 5.831667×8.32 in、11pt）→ **rc 0，零 warning**，20 页正文排成 38 页。
- 兜底链路单测（`math-desk/.dsh-scratch/fallbacktest.py`，mock `compile_document` 前两次失败）：三次尝试依次为 normal / plain / plain+raw_math，`RAW_MATH.count = 3`，跑完 `on` 复位为 `False`，三条 warning 文案符合预期 → 0。
- 已用修复后的代码把这一章写回 `…\分片\deBruijn渐近方法\deBruijn渐近方法_c01_…_translated.pdf`（573,390 B，38 页，419.88×599.04 pt），**没有重新调用模型**。
- 书库侧工具实测（用 `D:\长期文件\数学文件拆分稿\工具\py.cmd`，该 python 无 PyMuPDF）：`pdf_grid.py` 渲 p27 带网格 → 0；`crop_figure.py 27 0.25 0.40 0.42 0.62` → 0，产出 309×561 PNG，人工核对即「题 22-5 图」。
- **跑不了的既有测试**：仓库外 `translate-job-typst-test.mjs` 在本会话沙箱下 5 条失败（`total=0`、`spawn EPERM`、`status=error`）。失败点在**栅格化**（Host 用管道 stdio 起 python，沙箱不允许），与本单元改动无关（只改了 `md2typst` 的 render 兜底与公式转换，没有碰 `translate-job.js`）；在有完整权限的机器上应重跑一次。

### 四、风险 / 未覆盖

- **第三层兜底会让整章公式变成 LaTeX 源码**：只在“正常 + 去强调”都失败后触发，warning 里带 typst 报错尾巴；同一章的公式排版会明显变差（但 PDF 打得开）。真正的修法仍在转换器。
- `\Big/` 只保留定界符、不加高（沿用 `big_size_ignored`），书里是 `π(x)/log x` 这样的小斜线，和原书略矮一点。
- 转换器仍可能有别的“转成功但 Typst 不认”的构造；这次没有做通用校验（例如逐式 typst 探针），只修了已知两类 + 加兜底。
- 习题侧只改了**工具与规范**，没有降思考档、没有换模型、没有动插件代码；下一轮物理习题的实际步数与耗时需要再测才知道降了多少。
- 书库 `工具\`、`规范\` 是手工复制的副本，没有同步脚本；仓库更新后要手动再复制。
- 用户当前 DSH 会话启动于改动之前，但这两个修复都在 Python 工具侧，Host 不需要重启；`.py` 每次调用现读。

### 五、手测清单

1. 打开 `deBruijn渐近方法_c01_…_translated.pdf`：公式 (1.1.2) 里的 `π(x)/log x` 正常显示，正文里脚注号显示成 `¹)`，第 2 页不报错。
2. 在阅读器里对已翻译章节点「重建译文」：应直接出 PDF（`.render-version` 可能触发一次重排，零 API 成本）。
3. 再翻译一章（同一本书任意章）：完成后能自动出阅读版 PDF，stderr 不出现 `unexpected hat`。
4. 让 AI 再做一次物理习题 PDF：观察步数与耗时，重点看它是否走「pdf_grid → crop_figure → 一次 xelatex」。

**给 CHANGELOG 的草稿**：修好了译文 PDF 打不开的两个排版问题（公式开头的脚注上标、`\Big/` 斜线定界符），已经翻译完的章节可以零成本重排出来；习题导出 PDF 改成「网格页图定位 → 一次裁图 → 一次编译」，不再反复写脚本试坐标。

## 2026-12-01 · T-20261201-01 数学配图 v1：`figure_render`（平面几何 + 交换图，工作区未提交）

> 承接 `docs/todo.md` C-11 / DEC-0016 / DEC-0017 / DEC-0020，按第十六轮「下一步：配图 C-11」开工。用户 2026-12-01 指令：「看到 todo，接着开发」。

### 一、用户可感知的变化（安装后）

1. **可以让 AI 直接画图了**：问“画个图说明圆外一点的切线”“画一下这个方形交换图”，回答里会贴出一张图；同一张图再次请求直接命中缓存。
2. **图是规格画出来的，不是模型手写代码**：模型只写 JSON 规格（点、线、圆、角、节点、箭头），画法由渲染器固定，所以同一个规格每次结果一样，也不会出现“模型写坏的 TikZ”。
3. **规格写错会当场说清**：工具回一条中文错误（例如“diagram.arrows[0].to 引用了不存在的节点 “Z””），并列出该处可用字段，不会悄悄画错。
4. **没有 Typst 的机器也能用**：图照样生成 SVG 并给出路径，只是不在对话里内联显示；本机已有 Typst（阅读工具包那份）时直接出图。

### 二、内部与契约变化

- 新增独立 bundle `packages/math-figure`（Host-only，不 import `dsh-pdf-workbench` 的代码；`package.json` 只有 `dsh.bundle.patch`，无 client、无依赖）。
  - **依赖关系（用户 2026-12-01 定）**：这是「大开包」的**附加小包**——`inject = ['tools', 'pdfdesk']`，没装/没启用 `dsh-pdf-workbench` 时本包不激活，`figure_render` 也不会出现；大包不依赖它，不装画图一切照常。
  - **可选高清工具包（用户 2026-12-01 定）**：`scripts/install.mjs` 是**可选项**，不装也能画（用本机找到的任意 Typst、192 dpi）；装了固定一个校验过的 Typst 并把出图提到 288 dpi，状态记在 `~/.dsh/math-figure/toolkit.json`；`--uninstall` 退回基础模式。绝不做“没装就不让用”的硬门槛。
  - `index.js`：`inject = ['tools']`，`apply` 里注册 `figure_render`（`when` 暂为常开，见 §四）。
  - `src/spec.js`：规格 v1 校验/归一。两种类型 `geometry` / `diagram`；未知字段**拒绝**（防拼错静默失效）；限制：元素 ≤120、节点 ≤40、箭头 ≤80、画布 160–1600、坐标 |x| ≤ 1e6、网格 ±12、标签 ≤80 字。
  - 规格形状：`{ v:1, type, width?, height? }`；几何 `elements[{kind: point|segment|circle|polygon|angle|text}]` + 可选 `domain`；交换图 `nodes[{id, at:[列,行], label?, shape?}]` + `arrows[{from, to, label?, style?, bend?, labelOffset?}]`。
  - `src/geometry.js`：等比缩放（圆保持圆）、按内容自动视窗、直角框/角弧、标签偏移；`src/diagram.js`：整数网格布局、节点保留区椭圆裁剪箭头、弯曲箭头（二次曲线）、钩箭头/双箭头、箭头标签（含 `labelOffset`）。
  - `src/svg.js`：只用线/圆/路径/多边形/文字，不用 `<marker>`、`<style>`、滤镜——浏览器与 Typst 渲染一致。
  - `src/rasterize.js`：Typst 查找顺序 `MATH_FIGURE_TYPST` / `MATH_DESK_TYPST` → `%LOCALAPPDATA%\dsh-pdf-workbench\typst\` → `~/.dsh/math-figure/typst/` → `PATH`；SVG 复制进临时目录后用 `#image("figure.svg", width: 100%)` 编译成 PNG（基础 192 ppi / 装工具包后 288 ppi）；**子进程 stdout/stderr 重定向到日志文件而不是管道**（受限沙箱里 `stdio: 'pipe'` 会 `spawn EPERM`，见 2026-11-29 工具包同一教训）。
  - `src/runtime.js` + `scripts/install.mjs`：可选工具包状态与安装器（`--typst` 指定、`--uninstall` 卸载），只提高画质，不构成门槛。
  - 缓存：`~/.dsh/math-figure/cache/<sha1-16>.{svg,json,png}`，哈希含渲染器版本；同一规格第二次调用不再跑 Typst。
  - 交付：`attachments.saveImage` 得到图片引用，`output.render` 返回 text + image；无 Typst 时返回 text（含 SVG 路径），不出图。
- `locale/zh.json` / `locale/en.json`：`meta.title`「数学配图 / Math figures」、`meta.description`、`meta.detail: docs/DETAIL.md`。
- `docs/DETAIL.md`：用户向说明（两类图、规格、限制、Typst 依赖、缓存与卸载）。
- `skills/math-figure/SKILL.md`：选型（何时该画）、两类规格速查与示例、报错对照表、版式建议。**skill 不随 bundle 自动加载**，安装后需复制到 `%USERPROFILE%\.dsh\skills\` 或工作区 `skills\`。
- 新增样例：`samples/` 6 张（直角三角形、圆与切线、平行四边形对角线；方形交换图、拉回方框、弯曲/双箭头示意图）。
- **未改**：主插件 `dsh-pdf-workbench` 的任何文件；`tools/md2typst.py` / `md2tex.py` 的插图嵌入（DEC-0016 第 4 条的“PDF 矢量嵌入”仍未接）。

### 三、验证记录（命令 + 退出码）

- `node --check`：`index.js`、`src/{spec,geometry,diagram,svg,rasterize}.js` 共 6 个文件 → 0；`package.json` 解析 → 0。
- `math-figure-render-test.mjs`（仓库外）→ 0：6 张样例全部通过校验并渲成 SVG；7 个拒绝用例全部按预期报错（空 elements、坏坐标、重复 id、未知箭头端点、未知 type、v≠1、未知字段）。
- `math-figure-raster-test.mjs`（仓库外）→ 0：6 张 SVG 经 Typst 0.15.1 栅格化成 PNG（10–31 KB，192 dpi），逐张人眼核对：三角形直角框、切削线/虚线半径/直角、平行四边形对角线交点、方形交换图箭头与标签、拉回方框与钩箭头、弯曲箭头分隔——版式正确、无裁切。
- `math-figure-tool-test.mjs`（仓库外，假 ctx + 附件桩）→ 0，9 条：`figure_render` 注册成功；**未装可选工具包时照样出图**（quality=basic、有图片附件、有 PNG）；写入工具包标记后走高分辨率（quality=high、缓存与基础版分开、PNG 17 KB）；`render` 输出 text+image 且带「高清」；坏规格回「规格不合法：geometry.elements 至少需要一个元素」。
- **安装与真实调用（2026-12-01）**：`plugin_manager install_bundle` 指向 `packages/math-figure` → `application: applied`；`%USERPROFILE%\.dsh\skills\math-figure\SKILL.md` 已复制（新会话的技能目录立刻出现 math-figure）。在本会话真实调用 `figure_render`（圆外一点切线的 geometry 规格）→ 返回 `image/png` 附件并在回答里内联显示，1120×800（420×300 @192 dpi），人工核对切线、直角框与标签位置正确。

### 四、风险 / 未覆盖

- **workflow 门控未做（偏离 DEC-0020）**：`when` 暂为 `always true`，安装后 `figure_render` 会出现在所有会话的工具列表里。没找到“数学 workflow”的识别接口（`context.agent` 只给了 id）；下一刀补，或在安装前确认是否接受常开。
- **交换图未用 TikZ-cd（偏离 DEC-0016 第 2 条）**：用同一套内置 SVG 渲染，视觉等价、少一个 LaTeX 依赖；若要严格按 TikZ-cd 输出，需要额外接 LaTeX 编译链。请用户确认是否接受这一偏离，接受的话补一条 DEC。
- **栅格化依赖 Typst**（阅读插件那份或单独放）：缺 Typst 时不内联显示，只给 SVG 路径；没有自动安装入口（未做“一键装 Typst”）。
- **函数 2D（matplotlib venv）未做**：`type: "plot"` 现在直接拒绝并提示“暂未开放”；3 张样例基线也等下一刀。
- 标签是纯文本，不支持 LaTeX 数学标签（用 Unicode）；不支持自环箭头、3D、向量场、统计图。
- **已安装到当前 profile**（2026-12-01）：`dsh-math-figure@0.1.0` 以本地目录链接方式装入，`application: applied`，**无需重启**；`figure_render` 已出现在工具列表（真实调用验证见 §三）。skill 已复制到 `%USERPROFILE%\.dsh\skills\math-figure\`。卸载用 `plugin_manager remove_bundle`，缓存目录 `~/.dsh/math-figure` 可手删。
- 沙箱限制：本会话里 Node 直接 `spawn` 子进程用管道会 EPERM，因此栅格化改为日志文件重定向；在正常 Host 进程里两种方式都能跑。

### 五、手测清单（安装后，需重启 DSH）

1. 插件列表出现「数学配图 / Math figures」，有独立图标与详情页。
2. 新会话里说“画一个圆外一点的切线图”，模型调用 `figure_render`，回答里出现图片（不是路径）；同一句再说一次，应秒回（缓存）。
3. 说“画交换图 A→B、A→C、B→D、C→D”，出方形交换图，箭头标签 f/g/h/k 位置正确。
4. 故意让它画函数图象，应被拒绝并说明“暂未开放”。
5. 把 `MATH_DESK_TYPST` 指到不存在的路径（或改名 typst.exe）再画一张：应仍返回结果，但只给 SVG 路径，并提示当前环境没有 Typst。

**给 CHANGELOG 的草稿**：新增「数学配图」：可以让 AI 直接画平面几何与交换图。它只写一份 JSON 规格，图由插件确定性渲染，同一份规格每次画出来一模一样；有 Typst 时图直接贴在对话里，没有时保留 SVG 文件。

## 2026-12-01 · T-20261201-02 设置里“已失效”的功能清理（API Key 残留 + 过时环境说明）

> 用户 2026-12-01 指令：「设置菜单里已经失效的功能可以删除掉了」，并举了一处过时说明的例子（“缺少 TeX：md→PDF 不可用”）。原则：没有指向的功能和说明直接删，不补功能。

### 一、用户可感知的变化

1. **DeepSeek API Key 彻底消失**：设置里本来就没有输入框了，现在背后的读取、保存、旧文案与路由一起删掉，`apiKey` 字段不再出现在 bootstrap 与环境状态里。
2. **环境说明改成现状**：不再说“缺 TeX 就不能 md→PDF / 翻译”，改为「Python（阅读工具包）+ 排版引擎（Typst 或 TeX 任选一个）+ 支持读图的模型」。
3. **译文缺失的确认框不再要 Key**：打开双语但没有译文时，提示改成「去 设置 → AI 模型 选一个支持读图的模型」。
4. **渲染失败提示**：改为「需要 Python（阅读工具包）与排版引擎（Typst 或 TeX Live）」。

### 二、内部与契约变化

- `client.js`
  - 删代码：`apiKey` / `apiKeyNote` 两个 state、`saveApiKey()`、挂载时 `GET deepseek-key` 的 effect、`onApiKeyChange` prop、`envTools.apiKey`（SettingsDialog 与 LibrariesPage 两处默认值、Workbench 初始化、bootstrap 映射）。
  - 删文案（中英各一份）：`translateNeedsEnv`、`settingsAiComing`、`apiKeyTitle`、`apiKeyDeprecated`、`apiKeyConfigured`、`apiKeyMissing`、`apiKeySave`、`envNeedKey`、`envPromptKey`。
  - 改文案（中英）：`envMissing`、`envImpact`、`manualEnvLead`、`envHint`、`dualNeedsTranslation`、`renderFailed`——去掉“必须 TeX / 必须 API Key / 接通后启用”的旧说法。
- `src/host/routes.js`：删 `deepseekKey()`、`GET/POST /pdfdesk/deepseek-key` 路由、`libraryFree` 白名单里的该路径、bootstrap 中 `environment.apiKey` 两处。
- `src/host/config.js`：删 `deepseekApiKey` 配置项（含 `DEEPSEEK_API_KEY` 环境变量读取）。
- 未改：`~/.dsh/pdfdesk/deepseek.json` 旧文件保留在磁盘上（不再读取、不迁移）；其它 `/pdfdesk/*` 路由、存储键、locale 键结构（成对删除，中英一致）不变。

### 三、验证记录（命令 + 退出码）

- `node --check client.js` / `src/host/routes.js` / `src/host/config.js` → 0。
- `check-keys.mjs` → 0（missing zh/en 均为 none）；`check-deps.mjs` → 0；`host-test.mjs` → 0（`tools=` 仍是 `pdf_page/pdf_text/pdf_find/article_pdf/concept_mark`）。
- 全仓 grep `apiKey|API Key|deepseek-key`（client.js、index.js、src/host/*.js）→ **0 处**。
- 逐条核对了设置 8 个页签的控件接线（阅读/书库/模式/快捷键/环境/数据/AI 模型/关于）：除本单元删掉的 API Key 残留外，没有“点了没反应”的死控件；本轮只删“说明/功能已经没有指向”的部分，不顺手改行为。

### 四、风险 / 未覆盖

- **删除了受保护契约里的一条路由**（`/pdfdesk/deepseek-key`）：当前客户端已无调用点；若用户还开着旧客户端的缓存页面，调用会 404。按用户 2026-12-01 的明确指令执行。
- 删除 `config.deepseekApiKey` 后，即使部署配置里写了该字段也不再生效（它本来也不再被任何功能读取）。
- 旧 `deepseek.json` 仍占几十字节，可手动删除，插件不再碰它。
- 本轮**没有**改动其它设置项的行为；若还有用户认为过时的说明，按同一方式点名后删。

### 五、手测清单（重启 DSH 后）

1. 设置 → 环境：说明文字里不再出现 API Key / “缺少 TeX 就不可用”。
2. 打开一本没有译文的书、进双语：确认框文案是「去 设置 → AI 模型 选一个支持读图的模型」。
3. 打开开发者工具 Network，依次点开 8 个设置页签：没有 `deepseek-key` 请求、没有 404。
4. 翻译一章（可选）：仍能正常出图与排 PDF（本轮没有动翻译链路）。

## 2026-12-01 · T-20261201-03 函数图象（`plot`）追加到 math-figure

> 用户 2026-12-01「开工」。上一轮已交付几何/交换图；本轮补第三类图。

### 一、用户可感知的变化

1. **可以让 AI 画函数图象了**：说「画 sin x 和它的五阶泰勒多项式」「画 tan x 看渐近线」，图直接出现在回答里。
2. **曲线是白名单表达式算出来的**：`sin(x)/x`、`x - x^3/6 + x^5/120` 这类写法即可；不执行任意代码，写错会指出是哪个函数不认识。
3. **断点自动处理**：`tan`、`1/x`、`sqrt(-1)` 处线条自动断开，不会连出一条假线；超出 `y` 范围的部分裁到边框。
4. 图例排在坐标轴下方，不会压住曲线。

### 二、内部与契约变化

- 新增 `src/expr.js`：递归下降解析 + AST 求值。只允许数字、`x`、`pi`、`e`、`+ - * / ^`、括号与 17 个函数（`sin cos tan asin acos atan sinh cosh tanh exp log ln sqrt abs floor ceil sign`）；上限 160 字；报错点名未知函数并列出可用表。
- 新增 `src/plot.js`：采样（200–4000，默认 720）、自动 y 范围（2%–98% 分位，避开渐近线尖峰）、跳变/无定义断线、越界插值裁剪到边框、1/2/5×10ⁿ 刻度、网格、零轴、底部图例、轴名。纯 SVG，与另外两类同一套图元。
- `src/spec.js`：新增 `plot` 分支（`x` 必填、`y` 可选、`functions` 1–4、`grid`、`samples`），表达式在**校验阶段**就编译一次，错得早就报得早。
- `index.js`：`draw()` 分派 plot、类型标签「函数图象」、工具描述与参数说明补 plot；`RENDERER_VERSION` 升到 `math-figure/3`（旧缓存自动失效）。
- 样例 3 张：`plot-sin-cos`、`plot-parabola`、`plot-tan`；`docs/DETAIL.md` 与 `skills/math-figure/SKILL.md` 增加 plot 速查与报错表（已同步到 `~/.dsh/skills`）。
- **与 DEC-0016 的偏离（需确认）**：函数图象没有用 matplotlib，而是与几何/交换图同一套内置 SVG + Typst 栅格化。原因：本机 PyPI 不可达、无法验证 venv 安装；纯 SVG 已能满足刻画函数形状的需求，并保持「画图零依赖」。若以后要 matplotlib 的精修版（更细的刻度/标注），可作为可选后端接在同一 `plot` 规格后面。

### 三、验证记录（命令 + 退出码）

- `node --check src/expr.js src/plot.js src/spec.js index.js` → 0。
- `math-figure-render-test.mjs` → 0：9 张样例（6 旧 + 3 plot）全部渲成 SVG；10 条拒绝用例全部按预期报错（含 plot 的未知函数、缺 x、范围反了、`x^^2` 语法错）。
- `math-figure-raster-test.mjs` → 0：9 张 SVG 经 Typst 栅格化成 PNG；逐张人眼核对 sin/cos、抛物线+切线、tan 的渐近线断点。
- `math-figure-tool-test.mjs` → 0（9 条，含未装工具包仍出图 / 装后高清）。
- **真实调用**（本会话，`plugin_manager` 重新组合后）：`figure_render` 画「sin x 与五阶泰勒多项式」与「sin x / x 与 1−x²/6」，均返回图片、在回答里内联显示；图例、刻度、断点、裁剪正确。
- 全仓 `node --check` / `check-keys` / `check-deps` / `host-test` 未受影响（本单元只改 math-figure 包内文件）。

### 四、风险 / 未覆盖

- 只支持 `y = f(x)`：极坐标、参数曲线、隐函数、3D 不支持；需要时再开类型。
- 表达式函数表是固定 17 个；`tan` 的渐近线靠跳变检测，极端窄的窗口可能切在别处。
- 自动 y 范围用 2%–98% 分位，长尾函数（如 `exp(x)`）会被裁掉两端；需要精确时给 `y`。
- 图例只能自动排在底部，最多 4 条曲线。
- 没有 matplotlib，排版细节（对数刻度、误差带、填充）不做。
- 缓存版本已升到 `math-figure/3`；旧图会重画一次。

### 五、手测清单

1. 让 AI「画 sin x 和 cos x」，出图带网格、刻度、底部图例。
2. 让它「画 tan x，看渐近线」，曲线在 π/2 处断开、不连线。
3. 让它「画 x^2 和它的导数」，两条曲线颜色不同。
4. 故意给一个 `\sin(x)`（带反斜杠），应报「不认识的函数」，并提示改成 `sin(x)`。

## T-20261201-R1 · 重构基线：契约快照 + 测试基线（工作区，未提交）

- 入口：`scripts/arch-snapshot.mjs`（`--write` 冻结 / 默认比对 / `--report` 打印）、`test/arch/snapshot.json`、`test/shelf-tree.test.mjs`、`scripts/check-routes.mjs`。
- 原因：`client.js` 31 378 行、`src/host/routes.js` 4 331 行，拆分时"只搬不改"无法靠肉眼保证；先冻结契约、再记录一套可比对的基线，之后每一刀都用同一份快照与同一份 host 输出对照。
- 结果：路由、locale 字符串表、`localStorage` 键、客户端端点各有一份冻结快照，任何一处被顺手改动都会让 `arch-snapshot` 报错。
- 契约：无改动。快照记录现状（重构前）：**98 条精确路由 + 2 条前缀路由**（此前文档写的"78 条"是按第一段路径去重后的口径，真实路径数 98），locale zh 1 127 / en 1 125 键、`localStorage` 46 键、客户端 `/pdfdesk/*` 端点 84 个。
- 验证：
  - `node scripts/arch-snapshot.mjs` → 0（拆分后仍是 98 条，零 diff）；
  - `node .dsh-scratch/host-test.mjs` → 0，输出 134 行；
  - 59 个 host/静态脚本跑了基线，**基线红项**（与本轮无关，见 R3 风险）：`active-library-routes-test`（split 子进程 `spawn EPERM`）、`blocks-plain-check`（需 PyMuPDF/真实 PDF）、`question-crop-test`（截图）、`retention-test` 1 条、`storage-test` 2 条。
- 风险：快照冻结的是"现状"不是"应该"；若现状本身有错也会被冻结，需要单独单元修。`test/` 目录是本轮新增的持久化测试位置（见"待确认"）。
- 用户可见：无（纯内部）。

## T-20261201-R2 · 书架树语义收敛到 Host 一处（工作区，未提交）

- 入口：`src/host/domain/shelf-tree.js`（`normalizedGroups` / `analyzeGroups` / `assertAcyclic` / `childrenOf` / `descendants` / `depthOf` / `chainOf` / `addChild` / `moveBooks` / `canMoveShelf` / `moveShelf` / `removeShelf` / `subtreeBooks`），由 `src/host/shelf-groups.js` 的 `sanitizeGroups()` 调用；测试 `test/shelf-tree.test.mjs`。
- 原因：书架父子关系在 Host 只存不校验（`shelf-groups.js` 只清洗 `parent`），树语义却分散在 client 的 `shelfView` / `shelfChildShelves` / `shelfMoveBooks` 三处，父子环 `a→b→a` 没有拒绝、删父书架后子书架悬空——这正是用户说的"反复出现的嵌套问题"。
- 结果：保存书架时 Host 会修复非法嵌套：parent 指向不存在的书架 → 丢弃该 parent（书架回到根）、自己指向自己 → 丢弃、成环 → 断开闭合的那条边、链深超过 60 → 截断；其余数据一律保留。
- 契约：`/pdfdesk/shelves` 的请求/响应形状不变，`shelves.json` 结构不变（version 1）。**行为差异**：以前能写进去的非法嵌套现在会被就地修复（合法数据零变化）；修复明细只在 `analyzeGroups().repairs`，UI 尚未展示。
- 验证：`node test/shelf-tree.test.mjs` → 0（61 条，覆盖环/自指/悬空/超深/hidden 伪父/移动/删除重挂/子树/去重）；`node .dsh-scratch/host-test.mjs` → 0 且归一化后 134 行与基线逐行一致；8 个 `shelf-*` 脚本全 0。
- 风险：用户历史里的非法嵌套会在下次保存时被静默修复（不提示、不备份）；如需提示，应在 Phase 3 补一条 UI 警告。
- 用户可见：无（书架视图不变）。

## T-20261201-R3 · Host 路由表：4 331 行单个 handler → 18 个模块（工作区，未提交）

- 入口：
  - 组装与分发：`src/host/routes.js`（784 → 拆分后仍是**唯一的入口**，只保留 trust fence、`libraryFree` 的 409、翻译缓存迁移、`routeContext`、路由表注册与 404）；
  - 契约：`src/host/contracts.js`（`PREFIX`、`allows()` 的 405 文案、403/409/503 常量）；
  - 路由表：`src/host/routes/router.js`（`add` / `addPrefix` / `match` / `matchPrefix`，重复路径直接抛错）；
  - 域模块（各导出 `create<Domain>Routes(context)`）：`sessions`(11)、`storage`(13)、`environment`(7)、`bootstrap`(1)、`covers`(2)、`chapter`(5)、`translation`(11)、`notes`(9)、`annotations`(7)、`exports`(4)、`trash`(4)、`imports`(6)、`library`(7)、`attachments`(3)、`artifacts`(3)、`pdf`(5+`vendor` 前缀)、`shared`（两个纯函数）。
- 原因：78 段 `if (path === …)` 挤在同一个 4 331 行的函数里，HTTP、存储、业务互相穿插；改一条路由要在 1.6 MB 级文件里翻，且没有任何机制保证"搬走时没漏变量"。
- 契约：**无改动**——路径、方法、状态码、错误码、响应体全部不变。
- 验证：
  - `node scripts/arch-snapshot.mjs` → 0（98 条精确路径 + 2 条前缀，与重构前快照零 diff）；
  - `node scripts/check-routes.mjs` → 0（17 个模块不引用未导入/未提供的名字；每个 `create*Routes` 都已注册；每个从 context 取的名字都真实存在——这条抓出了 4 个漏传：`aiFor` / `answerAiFailure` / `readReadingToolkit` / `installReadingToolkitNow`，以及 1 处漏导入 `imageBytesOf`，均已修）；
  - `node .dsh-scratch/host-test.mjs` → 0，归一化后 134 行与基线逐行一致；
  - `node --check` 全部文件 → 0；
  - 68 个 host/静态脚本与 R1 基线红绿一致（新增红项已全部修掉并复跑）。
- 风险：
  - **两处语义等价替换**：`library` 域里 3 处 `cachedLibraryId = ''` 改为 `invalidateCatalog()`（下一次 `catalog()` 都会重扫，结果一致）；`vendor` 前缀路由从 if 链改成 `router.addPrefix`（先精确匹配、后前缀匹配，顺序与原来一致）。
  - `routes.js` 仍有约 780 行共享机制（catalog 缓存、缩略图助手、`runTool`/`toolOutput`/`mutationBody`/`engineToolEnv`/`vendorContentType`），未达到计划 §6 的 ≤300 行；下一步 move 到 `routes/context.js` 与 `domain/thumbnails.js`。
  - 14 个"读 `src/host/routes.js` 文本做断言"的旧脚本已改为读 `routes.js` + 全部域模块的合并文本（`.dsh-scratch/host-routes-source.mjs`）；另有 4 个 UI 测试的断言从 `path === ` 改为 `path: `（模块里的写法），断言语义不变。
- 用户可见：无（纯内部结构）。

## 用户已拍板（2026-12-01，三问三答）

1. **Phase 2 构建步骤：允许，先做 spike 对比**——先用 esbuild 把现有 `client.js` 打包进 `__ModuleLoader__.load` 外壳，与手写产物做字节/行为/截图对比，出可行性报告后再按功能拆 `src/client/*`。
2. **守门测试：接受，并写进 `AGENTS.md`**——已落盘：
   - `AGENTS.md` §3 的"持久化项目记忆"增加 `test/`、`scripts/arch-snapshot.mjs`、`scripts/check-routes.mjs`；
   - `AGENTS.md` §4 增加三条命令（`arch-snapshot` / `check-routes` / `test/shelf-tree.test.mjs`），并把 `node --check` 的 glob 扩到 `src\host\routes\*.js`。
3. **发布节奏：先不发，等用户手测后再说**——本轮与上一轮的全部改动继续保持未提交、不升版本、不 tag、不 push。

## T-20261201-R4 · `routes.js` 收尾：共享机制进 `routes/context.js`（工作区，未提交）

- 入口：`src/host/routes.js`（784 → **121 行**：只留 trust fence、库前 409、翻译缓存迁移、路由表注册、404）、`src/host/routes/context.js`（598 行：`createRouteContext` + `mutationBody`/`dependencyHint`/`runTool`/`toolOutput`/`engineToolEnv` + catalog 缓存 + 活动书库 + 缩略图助手）、`src/host/contracts.js`（新增 `isLibraryFreePath()`、`needsTranslationCache()`，把两串路径判断从 handler 里搬进契约）、`src/host/routes/pdf.js`（`vendorContentType` 改为本地私有，不再走 context）。
- 原因：计划 §6 要求 `routes.js ≤ 300 行`。上一轮留下的 784 行全是"每个请求都要用、但只有一处实现"的共享机制，留在组装文件里会让"改一条路由"仍要读一个大文件。
- 结果：`createHandler` 现在只有 121 行——建 context、注册 17 个域、分发；共享逻辑集中在 `routes/context.js`，两个路径谓词集中在 `contracts.js`。
- 契约：**无改动**。98 条精确路由 + 2 条前缀与重构前一致（`arch-snapshot` 零 diff）；`host-test` 归一化后 134 行逐行一致。
- 语义等价的两处小改动：`renderQuestionCrop` 去掉了多余的 `config` 参数（工厂闭包里已有 `config`）；`contextOptions.libraries` 等访问从裸变量改为 `context.*`（同一对象）。
- 验证：
  - `node scripts/arch-snapshot.mjs` → 0（98 路由 / 2 前缀）；
  - `node scripts/check-routes.mjs` → 0（18 个文件、36 个 context 名；检查器自身的 context 解析改为读 `routes/context.js` 的 `return`）；
  - `node .dsh-scratch/host-test.mjs` → 0 且输出逐行一致；
  - `node test/shelf-tree.test.mjs` → 0；`node --check` 全部 0；
  - 68 个 host/静态脚本红绿与基线一致（唯一新增红项 `translation-cache-test` 因其断言读旧 `path ===` 写法，已改为读 `contracts.js` 的 `TRANSLATION_CACHE` 列表并复跑至 0）。
- 风险：`check-routes.mjs` 的静态扫描依赖 `routes/context.js` 里 `return { … }` 的 4 空格缩进；以后改这个 return 的排版时同步改检查器的解析（脚本里有注释）。`copy-removed-test` 仍是既有红（`client.js` 里 2 处 `data-select` 来自更早未提交单元，`git show HEAD:client.js` 里没有），与本轮无关。
- 用户可见：无（纯内部）。

## T-20261201-R5 · Phase 1.3 第一批：五个存储进 `stores/`（工作区，未提交）

- 入口：`src/host/stores/{shelves,state,pending,links,bookmarks}.js`（实现从 `src/host/shelf-groups.js`、`state.js`、`pending.js`、`links.js`、`bookmarks.js` 原样迁入，旧文件已删）；导入点更新：`index.js`、`src/host/reorder.js`、`src/host/routes/{context,bootstrap,notes}.js`；新增 `test/stores.test.mjs`。
- 原因：计划 §1.3 要求存储层每个域一个模块（schema 版本 + 清洗 + 原子写），并在 Phase 4 收口成一张 `STORES` 登记表。上一轮之后这些实现散在 `src/host/` 根目录，与路由/领域代码混放。
- 结果：`stores/` 成为持久化的唯一归口；每个文件的头注释写明 on-disk schema（`state` version 4、`pending`/`links`/`shelves` version 1、`bookmarks` format 1）与"原子写 + 坏文件读作默认值"的约定；`stores/shelves.js` 只做文档落盘，树规则仍在 `domain/shelf-tree.js`（依赖方向 store → domain）。
- 契约：**无改动**。文件名、路径（`~/.dsh/pdfdesk/state.json`、`pending.json`、`links.json`、`shelves.json`、`<库>/.pdfdesk/bookmarks/<书>/<章>.json`）、字段形状、版本号全部不变；`host-test` 输出逐行一致。
- 验证：
  - `node test/stores.test.mjs` → 0，33 条（五个 store 的版本、键、原子写无残留 `.tmp`、坏文件读默认、字段清洗）；
  - `node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0；`node test/shelf-tree.test.mjs` → 0；
  - `node .dsh-scratch/host-test.mjs` → 0 且 134 行逐行一致；`node --check` 全部 0；
  - 69 个 host/静态脚本红绿与上一轮一致（仅既有沙箱红项与 `copy-removed-test`）。
- 风险：
  - 旧文件已删除，仓库外若有脚本直接 import `src/host/{state,pending,links,bookmarks,shelf-groups}.js` 会失效；本轮已改 4 个（`host-test`、`canvas-test`、`u1-reorder-test`、`bookmarks-test`），其余未发现引用。
  - 未迁的 store（questions / blanks / journal / concepts / attachments / annotations / 翻译缓存）仍在 `src/host/` 根目录，留给下一个单元。
- 用户可见：无（纯内部）。

## 提案（未落盘，等确认）

- `AGENTS.md` §4 的三条守门命令里再加一条 `node test\stores.test.mjs`（本轮新增，纯 Node、沙箱可跑）。你上次确认的是"三条"，这条是新增的第四条，所以先只写在这里。

## T-20261201-R6 · Phase 1.5：客户端保存后采用 Host 的书架树（工作区，未提交）

- 入口：`client.js` 的 `saveShelfGroups`（约 29696 行，`WorkbenchRoot` 内）。
- 原因：保存时客户端先用自己算出的 `{ hidden, shelves, main }` 更新界面、再 `POST /pdfdesk/shelves`，**但没有采用 Host 的答复**。Host 现在会修复环/悬空/超深（R2），修复结果要等下一次 bootstrap 才生效——也就是说，屏幕上那一份"树"仍然是客户端算的，语义实际上还有第二处权威。
- 结果：保存后用 `POST /shelves` 返回的 `{ hidden, shelves, main }` 覆盖本地状态。合法数据与请求完全相同（屏幕不动）；只有被 Host 修复过的非法嵌套会立刻按 Host 的结果显示。
- 契约：无改动。仍是 `POST /pdfdesk/shelves`，请求/响应字段与形状不变；只多了一次"读答复"。
- 决策：`docs/decisions.md` DEC-0021（书架树与存储单一实现）。
- 验证：
  - `node --check client.js` → 0；
  - 8 个 `shelf-*` 静态脚本全 0（`shelf-visibility-test` 的断言原来精确匹配旧实现，已改为"返回写 promise"这一语义）；
  - `node .dsh-scratch/host-test.mjs` → 0 且 134 行逐行一致（未动 Host）；
  - `node test/stores.test.mjs` → 0；`node test/shelf-tree.test.mjs` → 0；`arch-snapshot` / `check-routes` → 0。
- 风险：**客户端改动需要重启 DSH 并手测**；`request` 失败仍然静默（既有行为，未扩大）；Host 答复若缺字段不会覆盖（有 `Array.isArray` 校验）。真正的"两端共用一份树实现"要等 Phase 2 构建步骤，本轮只把权威移到 Host（见 DEC-0021 第 4 条）。
- 手测清单（重启后）：新建/重命名书架、把书"移入子书架"、隐藏与取消隐藏、拖动排序、拆分完成后自动进书架——确认书架视图、计数、面包屑不变。
- 用户可见：正常情况下无；只有历史数据里存在非法嵌套时，保存后那本书架会立刻按修复结果显示，而不是等刷新。

## T-20261201-R7 · Phase 2.1 客户端构建 spike（工作区，未提交）

- 入口：`scripts/build-client.mjs`（esbuild → CJS → 内联进 `window.__ModuleLoader__.load` 外壳，factory 返回入口的 default export）、`scripts/spike/client-entry.js`（spike 入口，import 真实的 `src/host/domain/shelf-tree.js`）、`test/client-build.test.mjs`（10 条 + 1 条沙箱 SKIP）、报告 `docs/client-build-spike-2026-12-01.md`。
- 原因：Phase 2 要拆 31 378 行的 `client.js`，前提是能把 `src/client/*` 打包回同一个经典脚本；用户 2026-12-01 批准引入 esbuild 并要求先对比。
- 结果：构建链跑通并在 Node 里验证——真实模块穿过外壳（插件描述符正确、`normalizedGroups` 在外壳内跑通）、外部 `react` 经 factory 的 `require` 解析、产物仍是经典脚本；esbuild 全量处理现有文件 **198 ms / 1 365 137 B**（源 1 604 710 B）。**没有改 `client.js`**。
- 契约：无改动。外壳的 `id`、`factory(require)` 形状与现文件一致；`client.js` 仍是手写产物。
- 顺带发现（既有 bug，未修，记在报告里）：中/英字符串表各 3 处重复键（`splitFailed`、`aiPromptTitle`、`storageAttachments`、`storageImageCache`），后者静默覆盖前者；esbuild 的 `duplicate-object-key` 警告暴露了它。
- 验证：
  - `node test/client-build.test.mjs` → 0（10 条；esbuild 那一步在沙箱里 `SKIP`，普通机器会真跑）；
  - `node --check scripts/build-client.mjs` → 0；`node --check scripts/spike/client-entry.js` → 0；
  - 手工证据：esbuild CLI 打包 spike 入口 → `wrapBundle` → Node 模拟 `window.__ModuleLoader__` 装载 → `SPIKE OK`（插件描述符 + 书架树函数都正确）；
  - 与 Host 无关，`host-test`/`arch-snapshot`/`check-routes`/两个既有 test 全部仍为 0。
- 风险：页面级截图等价与 CSP 需用户本机验证；产物体积门槛要等 `src/client/*` 拆出来才能量；`client.js` 尚未由构建生成（spike 只证明链路）。
- 用户可见：无（本轮不产出发布物）。

## T-20261201-R8 · Phase 2.2 第一刀：`client.js` 改为构建产物（工作区，未提交）

- 入口：
  - 新源文件 `src/client/entry.js`（31 376 行，`client.js` 的 factory 主体**原样**搬入：只去掉外壳、`'use strict'`、`const React = require('react')`，末尾 `return {…}` 改为 `export default {…}`；行首缩进保留，所以静态测试的 `    function name(` 与 6 空格字符串表扫描仍然有效）；
  - 构建：`scripts/build-client.mjs`（新增 `--entry` 默认取 `src/client/entry.js`、产物头部写 `sha256` 构建戳）；`package.json` 增加 `"build:client": "node scripts/build-client.mjs --out client.js"`；
  - 产物 `client.js`：1 421 234 B（原 1 604 710 B，**-11.4%**），首行即 `/* Built by scripts/build-client.mjs … Do not edit this file … */`。
- 原因：Phase 2 的拆分必须以构建产物为前提；用户 2026-12-01 看过 spike 报告后批准进入 2.2。
- 契约：**无改动**。仍是一个经典脚本，仍是 `window.__ModuleLoader__.load({ id: 'dsh-pdf-workbench', factory(require) })`，factory 仍返回 `{ name, inject: ['slots','locale'], apply }`；`require('react')` 仍由宿主模块表提供。
- 验证：
  - 产物在 Node 里按 DSH 的方式装载（假 `window.__ModuleLoader__` + React 桩）：`id` / 插件描述符 / `apply` 全部正确；
  - `node test/client-build.test.mjs` → 0（12 条，含"产物与 `src/client/entry.js` 的 sha256 一致"这条防陈旧检查；esbuild 那一步在沙箱 `SKIP`）；
  - 81 个 host/静态脚本：只剩 6 个既有红项（`active-library-routes-test` 的 `spawn EPERM`、`blocks-plain-check` 需 PyMuPDF、`question-crop-test` 截图、`retention-test` 1 条、`storage-test` 2 条、`copy-removed-test` 的 `data-select`——最后这条在重构前就红）；
  - `arch-snapshot` / `check-routes` / `test/shelf-tree` / `test/stores` / `host-test` 全部 0，host-test 134 行逐行一致。
- 配套改动：
  - 34 个静态测试改为读 `src/client/entry.js`（读行替换；`client-build-test` 仍读产物，专门守"产物是否陈旧"）；`scripts/arch-snapshot.mjs` 的 locale/`localStorage`/端点扫描也改为读源文件；
  - 产物里注释被 esbuild 去掉，`scripts/prepare-release-client.mjs` 的 `pdfdesk:dev-only-*` 标记清理因此失效（当前源里没有这类块，无实际影响；以后要保留 dev-only 机制的话，需要在构建时处理而不是发布时）。
- 风险：
  - **客户端改动，需重启 DSH 手测**：启动、书架、阅读器（单页/连续/双语/叠加）、设置、导入导出各过一遍；
  - 产物是生成的：以后手改 `client.js` 会被 `client-build-test` 的 sha256 检查抓住；改代码请改 `src/client/entry.js` 后 `npm run build:client`；
  - 沙箱不能跑 esbuild：本轮的产物是用 `node_modules/@esbuild/win32-x64/esbuild.exe` 命令行打包 + `wrapBundle` 生成，步骤与 `build:client` 等价（脚本在普通机器上可直接跑）。
- 用户可见：无（同一份界面；体积略小）。

## 协议更新（2026-12-01，用户确认）

- `AGENTS.md` §4 增加两条：① 改存储层后跑 `node test\stores.test.mjs`；② **`client.js` 是构建产物**——浏览器端改 `src/client/` 后跑 `npm run build:client`，不手改 `client.js`，改完跑 `node test/client-build.test.mjs`（sha256 抓陈旧产物）。

## T-20261201-R9 · Phase 1.3 第二批：其余六个存储进 `stores/`（工作区，未提交）

- 入口：`src/host/stores/{questions,blanks,journal,concepts,attachments,annotations}.js`（实现从 `src/host/` 原样迁入并补 schema 行；旧文件已删）；导入点更新 `src/host/concept-tool.js`、`src/host/routes/{notes,annotations,attachments}.js`；`test/stores.test.mjs` 扩到 **50 条**。
- 原因：Phase 1.3 剩余部分——持久化实现应集中在 `stores/`，Phase 4 才能做一张 `STORES` 登记表；迁完后 `src/host/` 根目录不再有存储模块。
- 契约：**无改动**。文件路径（`.pdfdesk/questions|blanks|annotations|concepts|journal|attachments`）、版本号（questions/blanks/concepts/annotations 各 `1`；journal 为每日 Markdown）、字段形状全部不变；`host-test` 输出逐行一致。
- 验证：
  - `node test/stores.test.mjs` → 0（50 条：新增 questions / blanks / concepts / journal / annotations 的写入-读回、版本号、坏文件读空）；
  - `node scripts/arch-snapshot.mjs` / `check-routes.mjs` / `test/shelf-tree` / `test/client-build` 全部 0；
  - `node .dsh-scratch/host-test.mjs` → 0 且 134 行逐行一致；`check-keys` / `check-deps` → 0；
  - 81 个 host/静态脚本红绿与上一轮一致（只剩 6 个既有红项）。
- 风险：仓库外若有脚本直接 import `src/host/{questions,blanks,journal,concepts,attachments,annotations}.js` 会失效；本轮已改 10 个测试的路径（`host/x.js` → `host/stores/x.js`），未发现其它引用。`attachments` 仍只是"文件目录 + 命名/大小约束"，没有版本号字段（设计如此，不强行加）。
- 用户可见：无（纯内部）。

## T-20261201-R10 · 拆分准备（合并源助手 + 蓝图）+ `STORES` 登记表（工作区，未提交）

- 入口：
  - `scripts/client-source.mjs`：`clientFiles()` / `clientSource()`，读整个 `src/client/**/*.js`（entry 优先）；`scripts/arch-snapshot.mjs` 改用它，所以 Phase 2.2 把一个文件拆成多文件后，契约快照仍然扫得到全部代码；
  - `.dsh-scratch` 里 34 个读源码的静态测试改为 `clientSource()`（原来硬编码 `src/client/entry.js`）；
  - `docs/client-split-plan-2026-12.md`：实测 31 377 行 / 72 个顶层组件的区域划分（共享层 ~6.7k、书架 ~6.3k、阅读器 ~8.8k、诊断+右侧预览 ~4.3k、工作台 4.4k）、目标目录、拆分顺序（shared → shelf → reader → settings → …）、每刀固定动作、已知难点；
  - `src/host/stores/registry.js`：`STORES` 登记表（11 个 store 的 id / 模块 / scope / on-disk format），`test/stores.test.mjs` 扩到 **54 条**（登记表与目录双向一致、id 唯一、scope/format 必有）。
- 原因：Phase 2.2 的第一刀还没开始（等用户手测 R8 的产物），先把"拆了会断的东西"补上：静态测试的读源方式、契约快照的扫描范围、拆分路线的落地文档；顺带把计划 Phase 4 的 `STORES` 登记表提前种下，防止以后往 `stores/` 加文件却漏登记。
- 契约：无改动。`client.js` 产物未重新生成（`entry.js` 未改），`arch-snapshot` 的 98 路由 / locale 键 / `localStorage` / 端点全部零 diff。
- 验证：
  - `node test/stores.test.mjs` → 0（54 条）；`node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0；`test/shelf-tree` / `test/client-build` → 0；
  - `node .dsh-scratch/host-test.mjs` → 0 且 134 行逐行一致；
  - 81 个 host/静态脚本：仍只剩 6 个既有红项；34 个改用合并源的客户端测试全部仍绿（说明助手与现有源等价）。
- 风险：`clientSource()` 的拼接是"按文件名排序 + entry 优先"，若以后两个模块导出同名 const，靠 `indexOf` 抓函数或按缩进扫词典的旧断言可能抓到第一个；拆分时要保持"顶层函数名唯一"（现在也是这么写的）。
- 用户可见：无（工具与文档）。

## T-20261201-B1 · PDF 包导出在符号链接目录上 EPERM（工作区，未提交）

- 入口：`src/host/library-export.js` 的 `copyIfExists()` / `copyChildrenExcept()`；`src/host/backup.js` 的同名两处；新增 `test/symlink-pack.test.mjs`。
- 原因：`fs.cp()` 默认 `dereference: false`——源目录若是**目录符号链接**（用户书库的 `分片/` 指向 `D:\各种课本\大学数学电子课本\拆分后常用课本`），cp 会在暂存目录里重建这个链接。Windows 没有 `SeCreateSymbolicLinkPrivilege` 时 `symlink()` 直接 `EPERM`，于是"PDF 打包"失败：
  `EPERM: operation not permitted, symlink 'D:\各种课本\…拆分后常用课本' -> '<用户目录>\.dsh\pdfdesk\tmp\pdf-pack-…\分片'`。
  库导出之所以成功，是因为它只复制 `.pdfdesk`/索引，不复制 `分片/`。
- 结果：复制时跟随链接（`dereference: true`），把真实 PDF 放进包里；备份走同一段代码，也一并修掉（同一根因，用户未报告但同样会失败）。
- 契约：无改动。导出/备份的包名、结构、manifest 字段都不变；有链接时现在**包含真实文件**而不是报错。
- 验证：
  - `node test/symlink-pack.test.mjs` → 0：普通目录打包 4 条（成功 / 两个区都在 / 文件数 / 产物存在）；符号链接场景在本沙箱 `SKIP`（沙箱不能创建目录符号链接，`EPERM`），在普通 Windows 配置或 CI 会真跑；
  - `library-export-test` / `backup-test` / `backup-create-test` / `backup-import-test` / `backup-stream-test` → 全 0；
  - `node .dsh-scratch/host-test.mjs` → 0 且 134 行逐行一致；`arch-snapshot` / `check-routes` / `stores` → 0；`node --check` 三个文件 → 0。
- 风险：跟随链接意味着包的大小等于链接指向的真实目录（放到 D 盘的大目录也会被完整打进包）——这是"打包"的预期语义；若用户希望跳过外链，需要另立需求。**链接场景本沙箱无法复现**，需用户本机重试一次"PDF 打包"确认。
- 用户可见：修复"PDF 打包"在把 `分片/` 指向别处（符号链接/联合目录）时的 `EPERM … symlink` 失败；Host 改动，**重启 DSH 后生效**。

## T-20261201-G1 · 构建链在开发沙箱可用 + 构建戳覆盖整棵树（工作区，未提交）

- 入口：
  - `scripts/build-client.mjs`：新增 `esbuildBinary()`、`bundleWithBinary()`、`bundle()`。JS API 先跑；若因为沙箱禁止"带管道的 spawn"而报 `spawn EPERM|EACCES`，自动改用同一份 esbuild 二进制、`stdio: 'inherit'`（沙箱允许）打包到临时文件再读回。两条路径的选项逐项对齐（`--format=cjs --platform=neutral --target=es2022 --legal-comments=none --charset=utf8 --log-level=silent`），产物同构。
  - `scripts/client-source.mjs`：新增 `clientSourceHash()`——对 `src/client/**` 每个文件的相对路径 + 内容做 sha256。
  - `test/client-build.test.mjs`：陈旧检查改用 `clientSourceHash()`（原来只哈希 `entry.js`）。
- 原因：Phase 2.2 每一刀都要重建 `client.js`，而沙箱里 `npm run build:client` 会 `spawn EPERM`，此前只能手工 CLI + `wrapBundle`。现在脚本自己回退，`npm run build:client` 在沙箱可用（约 640–700 ms）；另外拆分后改子模块不会改 `entry.js`，只哈希 entry 会让陈旧产物漏网。
- 契约：无。外壳 `id` / `factory(require)` / 插件描述符不变。
- 产物变化：`client.js` 重新生成，**1 421 234 B → 1 377 963 B（-3.0%）**。差异来自字符串转义：R8 那次是手工 CLI 用了默认 ASCII（中文写成 `\uXXXX`），脚本本来写的是 `charset: 'utf8'`。运行期字符串完全相同。
- 验证：
  - `npm run build:client`（本机用 `npm.cmd`）→ 0，输出 `wrote client.js (1345.7 KB)`；
  - `node test/client-build.test.mjs` → 0，**16 条**（原 12 条；spike 里的 esbuild 步骤不再 `SKIP`，真的跑了）；
  - `node scripts/arch-snapshot.mjs` → 0（98/2/1127/1125/46/84 全部零 diff）；
  - 59 个仓库外脚本基线 **0 delta**（`node .dsh-scratch/run-baseline.mjs`，新增的跑批脚本，见下）；
  - 产物装载探针：`.dsh-scratch/probe/load-client.mjs` → `plugin ok: name=dsh-pdf-workbench inject=["slots","locale"] requires=2xreact`。
- 风险：回退只在 `spawn EPERM|EACCES` 时触发，普通机器仍走 JS API；CLI 的 `--log-level=silent` 会连带吞掉真正的编译警告，所以字符串表的重复键警告只在 JS API 路径或手动 CLI 里看得到（那是已排期的 bug）。
- 用户可见：无（同一份界面）。

## T-20261201-S1 · Phase 2.2 第一层：`shared/` 六个模块（工作区，未提交）

- 入口（新目录 `src/client/shared/`）：
  | 模块 | 行数 | 搬过去的东西 |
  | --- | --- | --- |
  | `react.js` | 21 | `h` 与六个 hook 别名（含 `useLayoutEffect` 回退） |
  | `locale.js` | 2 312 | `zh`/`en` 词典（1 127/1 125 键，保留 6 空格键缩进）、`translate`、`localeService`、`format`、`useT`，新增 `bindLocale(service, ns)` |
  | `api.js` | 93 | `ENDPOINT`、`REQUEST_TIMEOUT_MS`、`inflightGets`、`request()`、`errorText()` |
  | `storage-keys.js` | 78 | **32 个** `localStorage` 键常量（`SESSION_TIER_PREFIX` … `TRANSLATE_TARGET`） |
  | `events.js` | 41 | **7 个** window 事件名：`WORKFLOW_EVENT` / `HIGHLIGHT_WIDTH_EVENT` / `PAPER_MODE_EVENT` / `ENHANCE_EVENT` / `HEATMAP_LABEL_EVENT` / `OPEN_JOURNAL_EVENT` / `STUDY_CLOCK_HELLO`（后三个原先在调用点是字符串字面量） |
  | `geometry.js` | 195 | `smoothStroke` / `noteBox` / `inkPointOf` / `inkPointOfFree` / `PLANE_MARGINS` / `clampInkPoint` / `inkReach` / `inkStrokeHits` / `inkHit` |
  `src/client/entry.js`：**31 377 → 28 863 行**（-2 514），顶部只剩 7 条 `import`。
- 原因：蓝图 §3 第一刀——把"被到处引用"的名字收口，后面的 feature 拆分每刀都会变小。只搬不改：函数体、文档注释、4 空格缩进全部原样（旧静态测试用 `    function name(` 抓文本，拆完仍抓得到）。
- 契约：**零 diff**。`arch-snapshot` 98 路由 / 2 前缀 / zh 1 127 / en 1 125 / `localStorage` 46 / 端点 84 与拆分前完全一致；`check-keys` 与 `check-routes` 0。
- 验证：
  - `node --check` 七个客户端文件 → 0；
  - `npm run build:client` → 0，产物 **1 377 997 B**（拆分前后基本持平：模块包装的结构开销被重复代码合并抵消）；
  - `node test/client-build.test.mjs` → 16 条 0；`node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0；`test/{shelf-tree,stores,symlink-pack}` → 0；
  - `node .dsh-scratch/check-keys.mjs` / `check-deps.mjs` → 0；
  - `node .dsh-scratch/host-test.mjs` → 0 且与基线 **134 行逐行一致**；
  - 59 个仓库外脚本：**0 delta**（含 6 个既有红项保持红）；
  - 运行时探针：① 产物按 DSH 方式装载（假 `window.__ModuleLoader__` + React 桩，含 `forwardRef`/`Component`）→ 插件描述符正确；② 用 esbuild 单独打包 `locale.js` 并调用 `bindLocale`：`format` 与**实时绑定** `translate` 都跟着换，`{name}` 插值正常，解绑后回落为键名（证明 ESM 活绑定在 CJS 产物里成立）。
- 配套测试改动（都是"文本抓取点随源码搬家"，断言不变）：
  - `journal-ui-test.mjs` / `study-clock-ui-test.mjs`：三处 `window.addEventListener('pdfdesk:…', …)` 的字面量断言改为常量名（`OPEN_JOURNAL_EVENT` / `HEATMAP_LABEL_EVENT`）；
  - `cover-recipe-cache-test.mjs`：`COVER_RECIPE_CACHE_KEY` 搬进 `storage-keys.js` 后，原"从键常量切到 `coverAverageColor` 文档"的切片会把两个文件拼错；改为"取键那一行 + 从 `COVER_RECIPE_CACHE_LIMIT` 切到同一结尾"，8 条断言全部保留。
  - 新增 `.dsh-scratch/run-baseline.mjs`：按 `baseline/exit-codes.csv` 跑 59 个脚本并只比对退出码（沙箱禁止管道式 spawn，所以 `stdio: 'ignore'`；要看输出就单独跑）。
- 已知陈旧（**不是本轮回归**，已用 C0 之前的产物复核）：`paper-invert-test`（12 红）、`highlight-pen-test`（12 红）、`paper-enhance-test`、`ink-gestures-test`（`createInkGestures({` 计数 3≠2）、`column-ink-test`（`NOTE_FONTS` 在产物里是 `var`）、`journal-ui-test`/`study-clock-ui-test` 的热图部分——这些脚本直接对 `client.js` 做逐字断言，R8 产物化后 esbuild 把单引号改成双引号、`const` 改 `var`，从那时起就红了；它们不在 59 脚本基线里。后续可批量改用 `clientSource()`（R10 已有 34 个先例）。
- 风险：
  - 业务模块统一保留 4 空格缩进（不是风格偏好）：仓库外大量测试用 `    function name(` / 6 空格键缩进抓文本，去缩进会一次性打断它们；
  - `shared/react.js` 让产物里 `require('react')` 出现两次（entry + 模块各一次），宿主模块表会缓存同一实例，无副作用；`test/client-build` 的"外部 react 经 factory 解析"断言仍绿；
  - 客户端改动，**需重启 DSH 手测**：启动、书架、阅读器（单页/连续/双语/叠加）、设置、导入导出各过一遍（本轮只搬不改，预期无差异）。
- 用户可见：无。

## T-20261201-S2 · 第二层：书架视图逻辑进 `features/shelf/view.js`（工作区，未提交）

- 入口：新建 `src/client/features/shelf/view.js`（628 行），从 `entry.js` 原样搬入 **21 个声明**：`readShelfShown` / `cleanHeatmapLabel` / `readHeatmapLabel` / `readShelfTop` / `writeShelfTop` / `readShelfFlag` / `writeShelfFlag` / `wholeBaseId` / `wholeFormKey` / `readWholeAlways` / `writeWholeAlways` / `readShelfAddPdfOff` / `writeShelfAddPdfOff` / `shelfView` / `reorderShelfGroups` / `reorderTopOrder` / `shelfChain` / `shelfAddBooks` / `shelfAddBooksTo` / `shelfChildShelves` / `shelfMoveBooks`；`entry.js` 28 863 → **28 290 行**。
- 选择依据：先用 `closure.mjs` 算过传递闭包——这 21 个声明只依赖 `window.localStorage` 与共享键表，不依赖任何组件或其它 entry 状态，所以能整块搬而不需要注入。
- 顺带：把四条悬空的"Whether the shelf shows …"注释移回 `storage-keys.js` 里它们描述的键上方（键在 C3 已搬走，注释留在原地成了孤儿）。
- 契约：零 diff（`arch-snapshot` 98/2/1127/1125/46/84）；`check-keys` / `check-deps` / `check-routes` 0。
- 验证：`node --check` 两个文件 0；`npm run build:client` 0；`test/client-build` 16 条 0；59 脚本 **0 delta**；`host-test` 与基线 134 行逐行一致。
- 风险：仓库外 `shelf-*` / `u1-*` / `split-*` 测试按 `    function name(` 抓文本，缩进保留所以全部仍绿（逐条跑过 `shelf-view-single-source` / `add-to` / `breadcrumb` / `nested-create` / `show-hidden` / `visibility` / `whole-form` / `u1-shelf-order` / `split-completion`）。
- 用户可见：无。

## T-20261201-S3 · 第二层：宿主原语桥 `shared/host-ui.js`、Kit 四组件 `shared/kit.js`、诊断环 `shared/trace.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/host-ui.js` | 94 | `hostUi` / `hostUiPromise` / `hostUiWaiters` / `hostComponent` / `notifyHostUi` / `loadHostUi` / `useHostUi`（把 `/pdfdesk/vendor/host-ui.cjs` 用本实例的 `require` 执行、注入样式） |
  | `shared/kit.js` | 273 | `KitButton` / `KitInput` / `KitModal` / `KitSelect` 与它们的纯标记回退 |
  | `shared/trace.js` | 45 | `traceRing`（40 条环形缓冲）/ `traceEnabled` / `trace` |
  `entry.js` 28 290 → **27 931 行**（三刀合计）。
- 原因：后面每个 feature 组件都要用 Kit 组件和 `format`/`trace`；先把它们从 entry 里挪出去，feature 模块才可能只依赖 `shared/`。
- 契约：零 diff；`localStorage` 的 `pdfdesk:debug` 仍以字面量出现（未进键表，保持快照不变）。
- 验证：`node --check` 0；build 0；`client-build` 16 条 0；59 脚本 0 delta；产物装载探针通过。
- **过程中出过一次真实回归（已修，值得记）**：`kit.js` 与 `host-ui.js` 里的代码用 `React.forwardRef` / `React.useState`（不是 `h`/hook 别名），首次搬完只 import 了 `react.js` 的别名，`node --check` 不报错、esbuild 也不报错，但产物的工厂函数一执行就 `ReferenceError: React is not defined`——被 `.dsh-scratch/probe/load-client.mjs` 抓住。修法：两个模块各补 `import React from 'react'`。**教训：只搬不改的刀口，`node --check` + 构建通过不算数，必须跑"按 DSH 方式装载产物"的探针**（本轮的探针脚本已留在 `.dsh-scratch/probe/load-client.mjs`）。
- 用户可见：无。

## T-20261201-S4 · 第二层：封面 `features/shelf/cover.js` + `shared/{pdfjs,books}.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/shelf/cover.js` | 1 095 | `CoverView` + 43 个封面声明（URL、缓存、两槽并发、recipe 缓存、取色/绘制、`requestCover`/`requestContentCover`、`setCoverLibrary`） |
  | `shared/pdfjs.js` | 58 | `pdfjsModule` / `loadPdfjs` / `pdfAssets` / `pdfAssetUrls` |
  | `shared/books.js` | 31 | `bookPageTotal` |
  `entry.js` 27 931 → **26 868 行**；产物 1 379 688 B（R8 产物 1 421 234 B 的 **-3.0%**）。
- 选择依据：`closure.mjs` 从 `CoverView` 出发算出 53 个声明；剔除注释/字符串里的假引用（`Diagnostics`）后，把 pdf.js 加载与 `bookPageTotal` 拆成两个 shared 模块，其余整块进 `cover.js`。
- 唯一的行为接线改动：`coverLibraryId` 原本由 entry 直接赋值（切书库时），搬走后加 `setCoverLibrary(libraryId)` 并由 entry 调用——同一行替换，语义不变（`entryReplacements` 断言只出现一次）。
- 契约：零 diff（route/locale/localStorage/端点）。
- 验证：`node --check` 0；build 0；`client-build` 16 条 0；59 脚本 **0 delta**；`cover-slot` / `cover-cache` / `cover-recipe-cache` / `document-cache` 全 0；`host-test` 134 行一致；产物装载探针通过。
- 新增工具（仓库外）：`.dsh-scratch/{cut-move,closure,uses,deps,run-baseline}.mjs`——`cut-move.mjs` 按配置文件搬一组声明并生成 import，`closure.mjs` 算传递闭包，`uses.mjs` 推导模块需要的 import，`deps.mjs` 列外部引用，`run-baseline.mjs` 跑 59 脚本比退出码。下一刀可直接复用。
- 风险：**客户端改动，需重启 DSH 手测**：书架封面（书封、合集卡、封面生成/上传）、切书库、阅读器打开。`CoverView` 的渲染依赖 `translate` 与 hooks，已显式 import；如手测发现封面空白，先看控制台是否 `translate is not defined` 一类模块级漏 import。
- 用户可见：无（预期与拆分前一致）。

## T-20261201-B2 · 用户报告 `SHELF_TOP_PREFIX is not defined`（工作区，未提交）

- 现象：用户重启后打开书架即报 `SHELF_TOP_PREFIX is not defined`（浏览器端）。
- 根因：S2 把 `readShelfTop` / `writeShelfTop` 等搬到 `features/shelf/view.js` 时，模块里漏了 `storage-keys.js` 的 import——`SHELF_TOP_PREFIX`、`SHELF_ADD_PDF_PREFIX`、`WHOLE_ALWAYS_PREFIX`、`HEATMAP_LABEL_KEY` 成了 ESM 自由变量。这类错误 `node --check`（只解析）、esbuild（不查自由变量）、以及"产物装载探针"（只跑模块初始化）都看不见，只有真正调用到函数才炸。
- 同批查出：`shared/kit.js` 的 `KitModal` / `KitSelect` 调用了 `format()`（关闭按钮文案）却没 import —— 打开任意弹窗就会 `format is not defined`，尚未被用户触发。
- 修法：
  - `features/shelf/view.js` 补 `import { HEATMAP_LABEL_KEY, SHELF_ADD_PDF_PREFIX, SHELF_TOP_PREFIX, WHOLE_ALWAYS_PREFIX } from '../../shared/storage-keys.js'`；
  - `shared/kit.js` 补 `import { format } from './locale.js'`。
- 新增守门（**这是本单元的重点**）：
  - `scripts/check-client-modules.mjs`：静态检查"某模块用了别的模块的顶层名字却没 import"（剥注释/字符串后扫标识符，只看 0/4 空格缩进的顶层声明作为归属，属性访问与局部声明会排除；另查 `React.` 无 React import）。CLI：`node scripts/check-client-modules.mjs`（0 干净，1 有发现）。
  - `test/client-modules.test.mjs`：9 条——静态检查 + **两条反向对照**（构造缺 import / 缺 React 的对子，必须被抓到）+ **运行时探针**（esbuild 打包一个直接 import `features/shelf/view.js` 的入口，调用 `shelfView` / `writeShelfTop` / `readShelfTop` / `wholeBaseId` 并断言结果；这条在修复前会抛 `SHELF_TOP_PREFIX is not defined`）。
- 验证：
  - `node scripts/check-client-modules.mjs` → 0（16 个文件，0 发现）；修复前同一命令报 view.js 三处、kit.js 三处；
  - `node test/client-modules.test.mjs` → 0（9 条）；
  - `node scripts/build-client.mjs --out client.js` → 0；`test/client-build` 16 条 0；`arch-snapshot` 零 diff；
  - 59 个仓库外脚本 **0 delta**；`host-test` 134 行逐行一致（Host 未动）；
  - `.dsh-scratch/probe/load-client.mjs` → `plugin ok`。
- 风险 / 未覆盖：
  - 检查器是启发式的：它只抓"跨模块顶层名字"，抓不到浏览器全局拼写错误（如 `documnt`）或第三方包名；
  - 运行时探针只覆盖 `features/shelf/view.js`；cover/kit 目前靠静态检查兜底，等组件搬完再加渲染级冒烟；
  - 客户端改动仍需重启 DSH 手测：书架（含顶卡顺序/whole·loose 开关）、任意弹窗（`format` 那条）。
- 用户可见：修复打开书架即报错；修复弹窗关闭按钮文案的潜在崩溃。

## T-20261201-S5 · 书架组件 + 热力卡进 `features/{shelf,heatmap}`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/shelf/shelf.js` | 772 | `Shelf` / `BookCard` / `CollectionCard` / `ShelfNameDialog` / `ShelfPickDialog` |
  | `features/heatmap/card.js` | 133 | `StudyHeatmapCard` |
  | `shared/heat.js` | 54 | `heatLevel` / `heatColor` / `heatDateKey`（卡片、年历、感悟入口共用一套刻度） |
  `entry.js` 26 868 → **25 982 行**。
- 依赖推导：`closure.mjs`（entry 顶层闭包）+ `uses2.mjs`（按 entry 的 import 反推模块需要的 import）。六个组件只依赖 `Kit*`、`format`、`CoverView`、`readShelfShown` / `readHeatmapLabel`、`bookPageTotal`、`HEATMAP_LABEL_EVENT` / `SHELF_HEATMAP_KEY`，没有闭包外状态。
- 过程中被抓到一处漏 import：`Shelf` 渲染 `StudyHeatmapCard`，而卡片被拆到另一个模块——`check-client-modules` 立刻报 `shelf.js:548 StudyHeatmapCard (declared in …)`，补 import 后清零。**这正是 B2 新增守门的价值**。
- 契约：零 diff；59 脚本 0 delta；`client-build` 16 条 0；`shelf-*` / `u1-*` 脚本全绿；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——书架网格、合集卡、拖拽、两个小弹窗、热力卡（含标签与年历打开）。
- 用户可见：无。

## T-20261201-S6 · 年历 `features/heatmap/dialog.js`（工作区，未提交）

- 入口：`features/heatmap/dialog.js`（270 行，`HeatmapDialog`：月份网格、六级图例、年份翻页、随语言切换重渲染）。`entry.js` 25 982 → **25 735 行**。
- 依赖：`request`（`/pdfdesk/heatmap`）、`heat{Color,DateKey,Level}`、`KitButton`/`KitModal`、`format`/`useT`/`en`/`zh`、hooks——全是共享模块，无闭包状态。
- 顺带：`HeatmapDialog` 里"点某天打开感悟编辑器"用到 `JournalEditor`，因此 `dialog.js` 依赖 `features/journal/journal.js`（见 S7），拆完后补了这一条 import（检查器当场抓到）。
- 验证：`check-client-modules` 0；build 0；`client-build` 16 条 0；59 脚本 0 delta。
- 用户可见：无。

## T-20261201-S7 · 感悟 `features/journal/journal.js`（工作区，未提交）

- 入口：`features/journal/journal.js`（223 行：`JournalEditor`、`JournalBridge` 座位、`markdownToHtml` / `inlineMarkdown` / `escapeHtml` 三个纯函数——它们只被编辑器使用，所以一起搬）。`entry.js` 25 735 → **25 543 行**。
- 依赖：`request`、`OPEN_JOURNAL_EVENT` / `STUDY_CLOCK_HELLO`、`heatDateKey`、`KitButton`/`KitModal`、`format`、hooks。
- 验证：`check-client-modules` 0（21 个文件）；build 0；`client-build` 16 条 0；59 脚本 0 delta；`journal-ui` / `study-clock-ui` 的断言（此前因产物格式化而红）不受影响（它们读 `client.js`）。
- 风险：感悟的打开路径（番茄钟胶囊事件、壳层座位）需重启手测一次。
- 用户可见：无。

## 本批数字（Phase 2.2 至今）

| 指标 | 起始（R8） | 现在 |
| --- | --- | --- |
| `src/client/entry.js` | 31 377 行 | **25 543 行（-18.6%）** |
| `src/client` 总行数 | 31 377 | 32 067（含 18 个模块） |
| 产物 `client.js` | 1 421 234 B | **1 378 906 B（-3.0%）** |
| `shared/` | 0 | 12 个模块 |
| `features/` | 0 | shelf(view/cover/shelf)、heatmap(card/dialog)、journal |
| 守门测试 | 5 个 | **6 个**（新增 `client-modules`） |

## T-20261201-S8 · 环境面板 + 外链 `features/env` / `shared/links`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/env/env.js` | 约 480 | `EnvGuide` / `EngineRow` / `PipPackagesRow` / `ToolkitRow` / `EnvLights` / `useEngineStatus` / `useToolkitStatus` / `toolkitProgressText` |
  | `shared/links.js` | 20 | `GITHUB_URL` / `TEXLIVE_URL` / `PYTHON_URL` |
  `entry.js` 25 543 → **25 181 行**。
- 依赖：`request`（`/pdfdesk/environment`）、Kit、`format`/`translate`、hooks——都在共享层；`TEXLIVE_URL` 之前同时被 `SettingsDialog` 使用，所以提到 `shared/links.js` 两边共用。
- 验证：`check-client-modules` 0；build 0；`client-build` 16 条 0；59 脚本 0 delta。
- 用户可见：无。

## T-20261201-S9 · 书库首页 + 拆分起点 `features/shelf/libraries.js` / `features/split/start.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/shelf/libraries.js` | 约 460 | `LibrariesPage` + 它独占的 `PixelWhale`、`formatBytes` |
  | `features/split/start.js` | 约 90 | `SplitStart` + `wholeBooksOf`（只有整本书能从这里打开） |
  `entry.js` 25 181 → **24 726 行**；产物 **1 379 249 B**。
- 为什么一起：`LibrariesPage` 依赖 `SplitStart`（"选一本整本书开始"），而 `SplitStart` 只在书库首页与 `SettingsDialog` 导入页出现，所以先把它挪成独立 feature，书库首页才能只依赖 `shared/` + `features/`。
- 验证：`check-client-modules` 0（25 个文件）；build 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`；`host-test` 134 行一致。
- 风险：客户端改动需重启手测——书库首页（引擎/工具包灯、环境引导、新建库）、导入页的"开始拆分"入口。
- 用户可见：无。

## T-20261201-S10 · 阶段小结（Phase 2.2 到这里）

| 指标 | R8 起点 | 现在 |
| --- | --- | --- |
| `entry.js` | 31 377 行 | **24 726 行（-21.2%）** |
| `src/client` 模块 | 1 | 23 个（7 432 行） |
| 产物 `client.js` | 1 421 234 B | **1 379 249 B（-3.0%）** |
| `shared/` | — | 13 个模块（react/locale/api/storage-keys/events/geometry/host-ui/kit/trace/pdfjs/books/heat/links） |
| `features/` | — | shelf(view/cover/shelf/libraries)、heatmap(card/dialog)、journal、env、split(start) |
| 仓库内守门 | 5 个 | **6 个**（+`client-modules`） |

已拆完的域：共享层、书架（视图/封面/网格/书库首页）、热力图（卡片/年历）、感悟、环境面板、拆分起点。
未拆：`ReaderView` 与阅读器相关组件（`PdfViewer`/`ContinuousView`/`SidePdfView`/`InkMarks`/`ColumnInk`/`MaskBoxes`/`PreviewPane`/`ReaderPage` 等）、`SettingsDialog`（8 页签）、`WorkbenchPage`（4.4k）、sessions / translation / artifacts / attachments / questions / blanks / concepts 各域。

## T-20261201-S11 · 纸面反色上下文、产物面板、会话类型表（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/paper.js` | 约 40 | `PaperInvertContext` / `usePaperInvert` / `PaperInvertProvider`（纸面反色是显示态，墨迹层共用） |
  | `shared/format.js` | 约 40 | `formatSize` / `formatDate`（纯格式化，不带 locale 查询） |
  | `features/artifacts/artifacts.js` | 约 370 | `ChapterArtifacts` / `PreviewPane` / `MAX_PREVIEW_LINES` / `artifactBadge` |
  | `shared/session-modes.js` | 约 50 | `MODES` / `GENERAL_MODE` / `ALL_MODES` / `SESSION_TYPES` / `sessionModesFor` / `TITLE_MODE` / `SESSION_TIERS` |
  `entry.js` 24 726 → **24 337 行**；模块 27 个 / 7 916 行；产物 1 379 589 B。
- 为什么拆这几刀：`PaperInvertContext` 被四五个墨迹组件共读，放 `shared/` 才能让后续 `features/ink` 与 `features/artifacts` 各自 import；`MODES` 被产物面板、设置页与会话面板共用；`formatSize`/`formatDate` 被会话列表与产物面板共用。
- 工具修复：`cut-move.mjs` 的"声明结束"判断从"看首行括号"改成"累计括号 + 行尾运算符 + 下一行续行符"，否则 `const X = cond ? a : b` 这种三元会被截断（本轮踩到，已修）。
- 验证：`check-client-modules` 0（29 个文件）；build 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`（11 个模块 require react）。
- 风险：客户端改动需重启手测——阅读器的纸面反色、章节产物列表与预览。
- 用户可见：无。

## T-20261201-S12 · 视图总线、注解同步、时间格式、问题域（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/viewer-bus.js` | 约 110 | `viewerBus` / `bumpViewer` / `viewLinks` / `viewLink` / `VIEW_PUBLISHED` / `readView` / `subscribeView` / `broadcastView` / `syncView` |
  | `features/reader/sync.js` | 约 190 | `bumpAnnotRev` / `mirrorPageAnnotations` / `annotationSyncs` / `ANNOT_SYNC_WINDOW_MS` / `syncChapterAnnotations` / `syncChapterAnnotationsOnce` / `mirrorTimers` / `MIRROR_DELAY_MS` / `localChapterPages` |
  | `shared/format.js` | +12 行 | 追加 `formatTime`（原有 `formatSize` / `formatDate`） |
  | `features/questions/questions.js` | 约 250 | `ChapterQuestions` / `QuestionMarks` / `loadChapterQuestions` / `questionRect` / `QUESTION_MIN_W` / `QUESTION_MIN_H` / `resizeQuestionRect` / `sortQuestions` |
  `entry.js` 24 337 → **23 731 行**；模块 30 个；产物 1 379 729 B。
- 顺序理由：`viewerBus`/`viewLink` 被阅读器、右栏预览、问题标记共用，先抽成 `shared/`；`features/reader/sync.js` 依赖它；`formatTime` 被会话与问题共用；问题域最后只依赖共享层。
- 配套测试修正（断言不变、只改抓取点）：
  - `.dsh-scratch/page-store-test.mjs`：原来从 `const VIEW_PUBLISHED = {` 切到 `function useChapterView(`；`VIEW_PUBLISHED` 搬进 `shared/viewer-bus.js` 后改为「bus 模块（去掉 import/export）+ entry 里的页写入函数 + `JUMP_WINDOW_MS` 常量」，7 条断言全过。
- **快照更新（已核对）**：`arch-snapshot` 的 `localStorageKeys` 有两条**扫描器伪项**因代码搬移而变化（`${}|${}|${}` → `${}:${}`，都是 `localStorage.getItem(key)` 这类变量实参的解析产物）；真实 `pdfdesk:*` 键 **38 条逐个一致**（脚本核对 old/new 完全相同），因此 `--write` 更新 `test/arch/snapshot.json`，其余段（routes 98 / prefix 2 / zh 1127 / en 1125 / endpoints 84）零 diff。
- 验证：`check-client-modules` 0（32 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`shelf-tree` / `stores` / `symlink-pack` / `check-routes` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——阅读器的翻页/滚动联动、右栏同步、问题标记与列表、章节产物、会话时间显示。
- 用户可见：无。

## T-20261201-S13 · 设置项存取层 `features/settings/prefs.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/settings/prefs.js` | 约 600 | 40 个设置存取声明：快捷键（读取/写入/绑定匹配/标签）、`SHORTCUT_ACTIONS` / `KEY_LABELS`、页面缓存上限、导入拆分选择、AI 模式与 AI 选择（`AI_CHOICE_KEYS` / `aiCatalogPromise` / `loadAiCatalog` / `resolvedAiModel` / `modelReadsImages`）、笔记样式提示词、`readPrefBool` / `writePrefBool` / `isPortableSetting`、小赖字体（`refreshXiaolaiFont` / `applyXiaolaiFace` / `XIAOLAI_STYLE_ID`）、纸面模式（`usePaperMode` / `readPaperMode` / `writePaperMode` / `readThemeDark` / `PAPER_MODES`）、工作流（`WORKFLOWS` / `readWorkflowMode` / `writeWorkflowMode` / `useWorkflowMode`）、`IMPORT_SPLIT_CHOICES` |
  | `shared/note-style.js` | 20 | `DEFAULT_STYLE`（笔记默认字体/字号/颜色/对齐） |
  `entry.js` 23 731 → **23 174 行**；模块 32 个；产物 1 380 262 B。
- 顺序理由：这是 `SettingsDialog` 的存取层，先独立出来，对话框本体下一刀只剩「渲染 + 页签」；`DEFAULT_STYLE` 同时被该存取层与笔记编辑器使用，提到 `shared/`。
- 契约：真实 `localStorage` 键 38 条不变（快照 local 段零 diff，其余段零 diff）。
- 验证：`check-client-modules` 0（34 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`；`host-test` 134 行一致。
- 风险：客户端改动需重启手测——设置里的快捷键、AI、纸张反色、工作流、笔记样式与字体下载状态。
- 用户可见：无。

## T-20261201-S14 · 插件上下文、会话工具、问题写入、设置对话框（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/plugin-context.js` | 25 | `clientContext` 与 `setClientContext`（`apply` 不再直接赋值，17 处读取改为共享活绑定） |
  | `features/sessions/state.js` | 约 270 | `readSessionTier` / `useSessionList` / `parseSessionTitle` / `SESSION_TITLE` / `modeOf` / `MODE_OF` / `seedQaPersona` / `personaPrompt` / `socraticEnabled` / `beginPrefill` / `sessionService` / `setSessionsService` |
  | `features/questions/questions.js` | +约 90 | 追加 `saveChapterQuestions` / `bumpQuestionRev`（写入与读取同模块） |
  | `features/settings/dialog.js` | 约 1 560 | `SettingsDialog`（8 页签） |
  | `features/ink/pressure.js` | 约 120 | `PressurePad`（设置里试笔压） |
  `entry.js` 23 174 → **21 246 行**；模块 36 个；产物 1 380 387 B。
- 顺序理由：先把设置对话框还缺的三块「跨域件」拆出来——`clientContext`（改成 setter，否则 `apply` 无法给 import 赋值）、会话工具、问题写入；搬 `SettingsDialog` 时守门抓到它还渲染 `PressurePad`，于是把试笔压也拆成 `features/ink/pressure.js`。
- 契约：真实 `localStorage` 键 38 条不变；快照零 diff。
- 验证：`check-client-modules` 0（38 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`（13 个模块 require react）；`host-test` 134 行一致。
- 风险：客户端改动需重启手测——**设置对话框 8 个页签全要过**（快捷键、阅读器、手写、AI、环境、书库、数据、关于），以及会话面板与问题列表。
- 用户可见：无。

## T-20261201-S15 · 墨迹渲染核心 `features/ink/{marks,translate}.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/ink/marks.js` | 约 1 020 | `InkMarks` / `StaticInk` / `ShapeMark`、`paperInkColor`、`NOTE_FONTS`、`readStoredList`、`sketchPaths`、`normalizeHex` / `hexLuminance`、`MONO_DARK` / `MONO_LIGHT`、`roughLib` + `setRoughLib`、`ROUGH_VW` / `ROUGH_VH` |
  | `features/ink/translate.js` | 约 40 | `translateEntry` |
  `entry.js` 21 246 → **20 825 行**；模块 38 个；产物 1 380 645 B。
- 接线改动：`roughLib` 是「懒加载 rough.js」的可变模块状态，`entry` 里还有加载函数会赋值；改成 `setRoughLib()`（entry 一行替换），否则 ESM 不允许给 import 赋值（本轮构建报 `Cannot assign to import "roughLib"`，被构建抓住）。
- 契约：零 diff（快照 98/2/1127/1125/46/84）。
- 验证：`check-client-modules` 0（40 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`（14 个模块 require react）。
- 风险：客户端改动需重启手测——**墨迹渲染全路径**：单页/连续/双语/右栏的笔迹、荧光笔、形状、文字备注、橡皮、纸面反色下的墨色。
- 用户可见：无。

## T-20261201-S16 · 纸面增强 `features/reader/enhance.js`（工作区，未提交）

- 入口：`features/reader/enhance.js`（约 430 行）：`EnhanceDefs`（SVG 滤镜）、`ENHANCE_LEVELS` / `ENHANCE_CURVES` / `ENHANCE_BLACK`、`normalizeEnhance` / `enhActive` / `enhanceTransfer`、`chapterEnhanceKey` / `readChapterEnhance` / `writeChapterEnhance` / `useChapterEnhance`（按章记忆 + `pdfdesk:enhance` 事件广播）。
- `entry.js` 20 825 → **20 654 行**；模块 41 个；产物 1 380 399 B。
- 契约：零 diff（增强级别与 `localStorage` 键形态不变）。
- 验证：`check-client-modules` 0（41 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——阅读器的纸面增强（软/清/墨四级）与「一页改了另一页跟着变」。
- 用户可见：无。

## T-20261201-S17 · 壳层小件 `features/shell/chrome.js`（工作区，未提交）

- 入口：`features/shell/chrome.js`（约 60 行）：`DeskIcon`（侧栏入口图标）、`TransientHint`（打不开对话框时的提示 toast）。
- `entry.js` 20 654 → **20 597 行**；模块 42 个；产物 1 380 739 B。
- 验证：`check-client-modules` 0；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——侧栏入口图标、提示 toast。
- 用户可见：无。

## T-20261201-S18 · 遮罩框 `features/reader/{masks,mask-handles,icons}.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/reader/masks.js` | 约 280 | `MaskBoxes`（译文页面上的遮挡框，拖动/缩放/删除） |
  | `features/reader/mask-handles.js` | 15 | `MASK_HANDLES`（八个缩放把手） |
  | `features/reader/icons.js` | 约 30 | `annotIcon`（工具条小图标） |
  `entry.js` 20 597 → **20 359 行**；模块 45 个；产物 1 380 884 B。
- 验证：`check-client-modules` 0；`client-build` 16 条 0；快照零 diff；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——译文页面上的遮罩框（新建/拖动/缩放/删除）与工具条图标。
- 用户可见：无。

## T-20261201-S19 · 译文叠加层 `features/reader/overlay.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/reader/overlay.js` | 338 | `OverlayTextLayer` + 它独占的 15 个声明：`OVERLAY_FONT` / `KATEX_BASE` / `OVERLAY_MATH` / `OVERLAY_STYLE`、`katexLoading`、`overlayMetricsContext`、`loadKatex`、`OVERLAY_ASCENT` / `OVERLAY_DESCENT`、`overlayFontMetrics`、`overlayBlockGeometry`、`overlayTextAlign`、`overlayMathNode`、`overlayBlockContent`、`overlayTextPageOk` |
  `entry.js` 20 359 → **20 053 行**；模块 46 个；产物 1 348.6 KB。
- 为什么先拆它：译文页的 DOM 文字层是一整块自洽的渲染（KaTeX 懒加载 + 按 typesetter 的 box/baseline/leading 定位 + 装不下时的描边兜底），除了 `h`/四个 hook 不依赖 entry 里任何东西；它同时被单页、连续、双语三处渲染，位置最靠底。
- 工具修复（本刀踩到）：`cut-move.mjs` 原来按字符数括号判断声明边界，把**字符串、模板字面量与正则字面量里的括号**也算了进去——`loadKatex` 里的 `css.replace(/url\(fonts\//g, \`url(${KATEX_BASE}fonts/\`)` 让边界一路吞到文件后面，`OVERLAY_MATH` 的结尾 `/` 又被当成续行运算符。新增 `.dsh-scratch/mask.mjs`（同长掩码：把字面量/注释内部换成空格、保留定界符），`cut-move.mjs` 与 `closure.mjs` 改为读掩码源码；`closure.mjs` 之前正是因为同一个问题在 entry 后半段找不到任何声明。
- 契约：零影响（无路由、无 locale 键、无 `localStorage` 键、无存储 schema 变化）；快照零 diff（98/2/1127/1125/46/84）。
- 验证：`check-client-modules` 0（46 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` 61 条 0；`stores` 54 条 0；`symlink-pack` 4 条 0；**59 脚本 0 delta**；`host-test` 与基线 **134 行逐行一致**；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——译文叠加层：缩放/翻页/拖动遮罩框时文字是否清晰、公式何时换成 KaTeX、装不下的块是否描边而不是继续缩、`¹)` 类脚注。
- 用户可见：无。

## T-20261201-S20 · 页与画布 `features/reader/{page,view}.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/reader/page.js` | 230 | `paintPageCanvas`（一页画成 JPEG data URL）、`pageHeightCache`（scale 1 页高，按文档 WeakMap）、`ReaderPage`（连续模式的页槽：进入视口才渲染、上报当前页）、`BlockOverlay`（解析块的调试层） |
  | `features/reader/view.js` | 802 | `PdfViewer`（单页舞台，含平移/缩放/指针层）、`ContinuousView`（连续列、页高预留、可见页上报）、`PlaneBounds`（纸张外的虚线边与四个 `+` 把手）、`createPlane` / `expandPlaneMargin` / `readPlaneMargins` / `writePlaneMargins` / `planeMarginListeners`、`usePlaneMargins` |
  `entry.js` 20 053 → **19 075 行**；模块 48 个；产物 1 348.7 KB。
- 顺序理由：`ReaderPage` 与 `BlockOverlay` 是 `ContinuousView` 与 `PdfViewer` 共用的底座，先落 `page.js`，`view.js` 再 import；plane（纸张边的虚线框与 `+` 把手）被阅读器与右栏预览共用，与两个视图放同一模块，`createPlane`/`PlaneBounds` 才能只依赖 `shared/geometry.js`。
- 接线改动：`usePlaneMargins` 原本留在 entry（它只被 `ReaderView` / `SidePdfView` 用），搬完两个视图后守门立刻报 entry 引用 `readPlaneMargins` / `planeMarginListeners` 却未导入——说明这个 hook 属于 plane 域，随存储与广播一起挪进 `view.js` 并导出，entry 只 import hook。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（48 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（14 个模块 require react）。
- 风险：客户端改动需重启手测——单页/连续/双语/叠加四种视图的翻页与滚动、连续模式跳页时页高预留不跳动、平面边与 `+` 把手在阅读器与右栏同步、块调试层。
- 用户可见：无。

## T-20261201-S21 · 墨迹样式控件 `features/ink/controls.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/ink/controls.js` | 769 | 调色板与常量（`NOTE_SIZES` / `NOTE_COLORS` / `PEN_COLORS` / `HIGHLIGHT_COLORS` / `HIGHLIGHT_WIDTH` / `HIGHLIGHT_WIDTH_MIN` / `HIGHLIGHT_WIDTH_MAX`、`monoInk` / `isMonoInk`、`penPalette` / `notePalette`、`clampHighlightWidth`）、`applyNote`、三个样式控件（`NoteStyleControls` / `PenStyleControls` / `NoteStyleMenu`）与两个文本入口（`NoteEditor`、双语列墨迹 `ColumnInk`）、`sameList` / `inkEraseReach` |
  `entry.js` 19 075 → **18 343 行**；模块 49 个；产物 1 348.8 KB / **1 381 125 B**。
- 顺序理由：这一组是 `ReaderView` 的"墨迹工具条 + 样式弹层"，彼此只依赖 `features/ink/marks.js` 与 `shared/`；先整组搬走，`ReaderView` 的闭包才少掉一条线（它仍引用 `ColumnInk`/`NoteEditor` 等，entry 从新模块 import 回来）。
- 契约：零影响；快照零 diff（真实 `pdfdesk:*` 键 38 条不变）。
- 验证：`check-client-modules` 0（49 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（15 个模块 require react）；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——笔记/荧光笔/钢笔的样式面板与调色板、文本备注编辑器、双语列的墨迹绘制与擦除、荧光笔粗细滑块。
- 用户可见：无。

## T-20261201-S22 · 空白纸 `features/blanks/blanks.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/blanks/blanks.js` | 742 | `BlankView`（空白纸编辑器：笔画/橡皮/撤销重做/保存）、`ChapterBlanks`（章节的空白纸列表）、`BLANK_HISTORY_LIMIT`、`readNoteFont` / `writeNoteFont` / `defaultNoteStyle`（笔记字体与默认样式）、`SHAPE_TOOLS`、`createInkGestures`（指针手势工厂） |
  `entry.js` 18 343 → **17 643 行**；模块 50 个。
- 顺序理由：空白纸是读者与工作台都用、但与阅读器状态无关的一整块；`ChapterBlanks` 被 `ChapterSessions` 依赖，先落它，会话对话框那一刀才只需 import。
- 已知异味（模块头已写明）：`createInkGestures` / `SHAPE_TOOLS` / 笔记字体存取是"为空白纸写的"但读者也在用，暂随本模块走；拆 `features/ink` 与 `shared/note-style.js` 时再归位。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（50 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——空白纸（新建/绘制/擦除/撤销/删除/翻页保留）、笔记字体切换。
- 用户可见：无。

## T-20261201-S23 · 会话对话框 `features/sessions/dialogs.js`（工作区，未提交）

- 入口：`features/sessions/dialogs.js`（567 行）：`ChapterSessions`（章节会话列表）、`SessionGroupMenu`（分组菜单）、`SessionPicker`（继续会话）、`DigestDialog`、`BookmarkDialog`、`PrintDialog`。
  `entry.js` 17 643 → **17 109 行**；模块 51 个。
- 依赖：`ChapterBlanks`（S22）、`ChapterQuestions`、`readSessionTier`、`MODES` / `SESSION_TIERS`、`request` / `errorText`。
- 契约：零影响（入口点位与标题键不变）。
- 验证：`check-client-modules` 0（51 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——会话列表/分组菜单/选择器/摘要、书签与打印对话框。
- 用户可见：无。

## T-20261201-S24 · 右栏地址空间与阅读器小件 `shared/side-panel.js` + `features/reader/chrome.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/side-panel.js` | 90 | `SIDE_TAB_ID` / `SIDE_TAB_KIND` / `SIDE_ADDRESS` / `SIDE_MENU_KIND`、`sideTabsReady` / `sideMenuReady`（+ `setSideTabsReady` / `setSideMenuReady`）、`sideMenuProviders`、`sideAddress` / `sideTarget` |
  | `features/reader/chrome.js` | 168 | `PAPER_ICON_MOON` / `PAPER_ICON_SUN`、`TOOL_LABELS`、`useDiag` / `DiagPanel`、`FallbackMenu`、`SideTitle` |
  `entry.js` 17 109 → **16 929 行**；模块 53 个。
- **构建抓住的接线问题**：`sideTabsReady` / `sideMenuReady` 是可变的模块级状态，搬走后 entry 里的 `sideTabsReady = true` 变成给 import 赋值 → esbuild 报 `Cannot assign to import "sideTabsReady"`；按 S15 的 `setRoughLib` 先例加了 `setSideTabsReady` / `setSideMenuReady`。**`check-client-modules` 抓不到这一类（它不是"未导入的名字"）——这刀是第一次由构建而不是守门脚本抓到回归**，所以每刀必须 rebuild。
- 契约：`dsh-resource://pdfdesk/chapter/` 地址格式与 `pdfdeskSide` 菜单 family 不变；快照零 diff。
- 验证：`check-client-modules` 0（53 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`（16 个模块 require react）。
- 风险：客户端改动需重启手测——右栏预览的标签页与标题、共享右键菜单里的预览动作、诊断面板、纸面图标与工具标签。
- 用户可见：无。

## T-20261201-S25 · 章节页码状态 `features/reader/state.js`（工作区，未提交）

- 入口：`features/reader/state.js`（211 行）：`readStoredPage` / `readReaderPage` / `saveReaderPage`（`pdfdesk:page:<book>:<code>`）、`createPageDraftStore`（未提交页草稿）、`JUMP_WINDOW_MS` / `clampChapterPage` / `setChapterPage` / `reportChapterPage` / `setChapterCount` / `useChapterView`。
  `entry.js` 16 929 → **16 751 行**；模块 54 个；产物 **1 381 578 B**。
- 为什么这一刀重要：这是"一页的页码"的唯一写入点——页码框、两个预览、注解键、撤销键都从 `viewLink().state` 的同一个值派生（计划 §7 的"页状态三份"）。现在它不再在 entry 里，Phase 3 统一归属模型时可以只改这个模块。
- 契约：`pdfdesk:page:*` 键与 `JUMP_WINDOW_MS` 语义不变；快照零 diff。
- 验证：`check-client-modules` 0（54 文件）；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——翻页/跳页/滚动回报、离开再回来是否记住页码、主阅读器与右栏页码是否互相同步、页草稿（未保存的笔迹）。
- 用户可见：无。

## T-20261201-S26 · 拆分域 `shared/chapter.js` + `features/split/{thumbs,dialog}.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/chapter.js` | 37 | `chapterKey`（两端共享的章节键）、`chapterPdfUrl`（阅读器/右栏/译文/拆分共用的 `pdfdesk/pdf?…` URL） |
  | `features/split/thumbs.js` | 62 | `paintSplitThumb`（按 devicePixelRatio 画一页）、`SPLIT_THUMB_WIDTH` / `SPLIT_PREVIEW_WIDTH`、`splitThumbUrl` |
  | `features/split/dialog.js` | 743 | `SplitDialog`（分页网格选切点）、`SplitPagePreview`（双击放大单页）、`SplitResultDialog` + `SPLIT_RESULT_DEFAULT` / `readSplitResultChoice` / `writeSplitResultChoice` |
  `entry.js` 16 751 → **15 970 行**；模块 57 个。
- 顺序理由：`SplitDialog` 的闭包只需要缩略图三件 + `chapterPdfUrl`，先把 `chapterPdfUrl`/`chapterKey` 提到 `shared/chapter.js`，拆分域才不依赖 entry。`chapterPdfUrl` 同时被阅读器、右栏、译文用，本来就该在 shared。
- 契约：`pdfdesk/pdf` 的查询参数（`book` / `code` / `name` / `variant` / `rev` / `retry`）与 `pdfdesk:split-result` 键形态不变；快照零 diff。
- 验证：`check-client-modules` 0（57 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——拆分对话框（网格、双击预览、切点选择）、拆分结果对话框（删不删原文件、开不开会话）。
- 用户可见：无。

## T-20261201-S27 · 导入向导与诊断 `features/split/import-wizard.js` + `features/env/diagnostics.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/split/import-wizard.js` | 256 | `BookImportWizard`（选 PDF、选目标书架、导入选项） |
  | `features/env/diagnostics.js` | 510 | `ChapterRow` / `BookSheet`（每章一行、每书一表：页数/会话/附件/产物）、`Diagnostics`（目录来源页脚）、`AttachmentPreview` + `attachmentKindOf`、`sessionCount` |
  `entry.js` 15 970 → **15 249 行**；模块 59 个。
- 顺序理由：诊断域只依赖已搬走的 `ChapterSessions` / `readStoredPage` / `ChapterArtifacts`，闭包已收敛到 4；导入向导闭包 1。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（59 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——导入向导全流程、诊断面板（章节行、附件预览、目录来源页脚）。
- 用户可见：无。

## T-20261201-S28 · 笔迹与问题编辑状态 `shared/edit-kind.js` + `features/ink/state.js` + `features/questions/history.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `shared/edit-kind.js` | 23 | `chapterEditKind` / `markEditKind`（一章最近被笔迹还是问题编辑过，两套撤销栈靠它区分） |
  | `features/ink/state.js` | 384 | `createAnnotationStore`（按页注解仓）、`pageHistory` / `HISTORY_LIMIT` / `snapshotOf` / `sameMasks` / `historyBucket` / `recordHistory` / `undoHistory` / `redoHistory` / `historyDepth`、`createInkEditing`、`useInkEditorState`（工具条读的编辑态） |
  | `features/questions/history.js` | 151 | `questionHistory` / `questionBucket` / `questionUndoDepth` / `questionRedoDepth` / `recordQuestionEdit` / `undoQuestionEdit` / `redoQuestionEdit`、`createQuestionCommitting` |
  `entry.js` 15 249 → **14 775 行**；模块 62 个。
- 为什么这一刀关键：这是阅读器里唯一"两套撤销栈 + 一个编辑标记"的地方，也是 `ReaderView` 闭包里最重的一簇（搬完 `ReaderView` 闭包 63 → 39）。
- 契约：注解与问题的存储键、撤销条数上限、`pdfdesk:annotation` 事件语义不变；快照零 diff。
- 验证：`check-client-modules` 0（62 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——笔迹撤销/重做、问题编辑撤销/重做、笔迹与问题交替编辑时撤销栈不串、荧光笔宽度与笔记草稿。
- 用户可见：无。

## T-20261201-S29 · 概念动作、拆分归属、译文事实 `features/{concepts,translation}` + `features/split/books.js`（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/translation/facts.js` | 280 | `translationFacts` 缓存与广播（`readTranslationFacts` / `subscribeTranslationFacts` / `broadcastTranslationFacts` / `writeTranslationFacts` / `refreshTranslationFacts` / `useTranslationFacts`）、`translationJobKey` / `readStoredJob` / `forgetStoredJob` / `ownsStoredJob`、`readTranslateTarget` / `writeTranslateTarget` |
  | `features/concepts/concepts.js` | 107 | `ConceptAction` + `conceptSessionCache`（选中名词→打开/续接讲解会话） |
  | `features/split/books.js` | 98 | `wholeBookByFileStem` / `splitTargetShelves` / `splitBookIds` / `fileSplitBooks`（拆分结果落到书架） |
  `entry.js` 14 775 → **14 372 行**；模块 65 个；产物 **1 382 196 B**。
- 顺序理由：译文事实那一簇原先卡在 `chapterKey` / `chapterPdfUrl` 上，S26 把两者提到 `shared/chapter.js` 后即可整簇搬走（`ReaderView` 闭包再少 6 个名字）。
- 契约：`pdfdesk:translate-target` 键、译文轮询节流与广播事件名不变；快照零 diff。
- 验证：`check-client-modules` 0（65 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（17 个模块 require react）；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——译文状态（进行中/完成/失败）在主阅读器与右栏是否一致、"翻译这一章"入口是否记住上次目标、概念动作、拆分后书的归属。
- 用户可见：无。

## T-20261201-S30 · 阅读器依赖收口（8 个小模块）（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/questions/ids.js` | 36 | `createQuestionId` / `nextQuestionNumber` |
  | `shared/documents.js` | 117 | `createDocumentCache` / `sharedDocuments`、`SHARED_DOC_LINGER_MS` / `SHARED_DOC_LIMIT`（阅读器与右栏共用的 pdf.js 文档缓存） |
  | `shared/desk.js` | 21 | `deskStatus` + `setDeskStatus`（宿主会话状态，两端共用的灯） |
  | `features/settings/shortcuts.js` | 53 | `TOOL_SHORTCUTS` / `bindingMatches` / `shortcutActionOf` |
  | `features/ink/rough.js` | 15 | `roughReady`（rough.js 懒加载，交给 `marks.js` 的 setter） |
  | `features/reader/geometry.js` | 140 | `offPageExtent` / `entryBounds` / `boxesIntersect` / `maskPageImage` / `forwardWheel` |
  | `features/reader/overlay-state.js` | 62 | `overlayReflowKey` / `readOverlayReflow` / `writeOverlayReflow` |
  | `features/settings/highlight.js` | 79 | `HIGHLIGHT_OPACITY`、`readHighlightWidth` / `writeHighlightWidth` / `useHighlightWidth` |
  `entry.js` 14 372 → **13 986 行**；模块 73 个。
- 为什么先拆这一刀：`ReaderView` 的闭包这时只剩 25 个"别处也在用的小 helper"，不先搬走就搬不动阅读器；搬完后 `ReaderView` 闭包 **= 1**（只依赖模块）。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（73 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——翻页/滚动（`offPageExtent`、`forwardWheel`）、遮罩与译文裁图、纸面增强、荧光笔宽度、快捷键匹配、rough.js 草图笔。
- 用户可见：无。

## T-20261201-S31 · 阅读器主体 `features/reader/reader.js`（工作区，未提交）

- 入口：`features/reader/reader.js`（3 606 行）：`ReaderView` 整体——单页/连续/双语/叠加四种视图、工具条、会话面板、全部标记层（墨迹、备注、问题、遮罩、译文文字层）。
  `entry.js` 13 986 → **10 436 行**；模块 74 个。
- 顺序理由：闭包此时只有它自己（所有依赖都已是模块），可以整体搬；搬之前先把页码状态、墨迹/问题状态、译文事实、纸面增强各自成模块（S19–S29），所以 `reader.js` 只 import、不碰 entry。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（74 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：**这是本窗口风险最大的一刀**，客户端改动需重启手测——阅读器全路径：四种视图、翻页/跳页/滚动联动、工具条与 Undo/Redo、会话面板、问题与墨迹、遮罩框、译文与叠加层、纸面反色/增强、快捷键。
- 用户可见：无。

## T-20261201-S32 · 宿主会话、阅读模式、问题注入（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/sessions/host.js` | 195 | `workspacesService` / `NO_IDS` / `useArchivedIds` / `openHostSession` / `requestDeskOpen` / `requestDeskSession` / `pendingDesk*` / `desk*Listeners` / `PANEL_ID` |
  | `features/settings/mode.js` | 43 | `readGlobalMode` / `writeGlobalMode`（`single` / `continuous`） |
  | `features/questions/inject.js` | 157 | `questionInjectEnabled` / `currentMainSessionId` / `injectedQuestions` / `injectQuestionLine` / `sessionSeedText` |
  `entry.js` 10 436 → **10 139 行**；模块 77 个。
- **构建再次抓到可变模块状态**：`pendingDeskOpen` / `pendingDeskSession` 是 `let`，`registerSidePreview` 里还在赋值 → `Cannot assign to import`；加 `setPendingDeskOpen` / `setPendingDeskSession`（第 3、4 个同类：`roughLib`、`sideTabsReady`/`sideMenuReady`）。
- 契约：`pdfdesk:mode` 等键与右栏 panel id 不变；快照零 diff。
- 验证：`check-client-modules` 0（77 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——右栏"在工作台打开/跳到会话"、工作台归档、阅读模式记忆、问题注入到会话。
- 用户可见：无。

## T-20261201-S33 · 右栏预览 `features/reader/side.js`（工作区，未提交）

- 入口：`features/reader/side.js`（2 263 行）：`SidePdfView`——右栏的章节预览（同一个页码状态、同一套标记与译文）。
  `entry.js` 10 139 → **7 929 行**；模块 78 个；产物 **1 383 098 B**。
- 顺序理由：`SidePdfView` 闭包在 S30/S32 之后只剩它自己；它与 `ReaderView` 共用 `features/reader/state.js` 的三个写入函数，所以两边页码永远一致。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（78 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（19 个模块 require react）；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——右栏预览的翻页/滚动、与主阅读器的页码同步、右栏里的笔迹与问题、右栏的译文与遮罩、右栏菜单动作。
- 用户可见：无。

## T-20261201-S34 · 零散 helper 收口（8 个模块）（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `features/sessions/index.js` | 435 | 会话层级、工作区目录、归档保留、共享分支、id、目录索引（`buildSessionIndex`）、重命名、`readHostSessionOptIn` |
  | `features/split/session.js` | 150 | 拆分会话记忆（已开过的会话、可续的 storyboard、宿主 opt-in） |
  | `features/reader/view-prefs.js` | 103 | `readBookScale` / `writeBookScale`、`NARROW_WIDTH` / `useNarrow`、`READER_ACTIONS` / `useDeskStatus` |
  | `features/questions/brief.js` | 81 | `questionsSeedText` / `chapterQuestionsBrief` / `writeQuestionInject` |
  | `features/reader/chapter-data.js` | 79 | 章节 sidecar 读写（书签、附件列表、概念名） |
  | `features/env/seen.js` | 41 | 环境引导是否已关过 |
  | `features/shelf/selection.js` | 44 | 从选中的书新建书架 |
  | `features/reader/blocks.js` | 125 | `parsePageBlocks`（页面文字块解析） |
  `entry.js` 7 929 → **7 045 行**；模块 86 个。
- 依赖修正：`sessions/index.js` 与 `split/session.js` 互相用到 `readHostSessionOptIn` / `sameDirectory`，改成前者拥有这两个、后者单向 import 前者，避免循环 import。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（86 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——会话目录/归档/重命名、拆分会话续接、缩放与窄屏断点、问题简报、阶段附件与概念、下一页文字块。
- 用户可见：无。

## T-20261201-S35 · 工作台页、样式、错误边界与两个说明弹窗（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `app/theme.js` | 1 719 | `CSS`：整个插件的样式表（含 Excalifont 的 `@font-face`） |
  | `app/boundary.js` | 74 | `PageBoundary`：插件里唯一的 class 组件，页面崩溃时留在面板里 |
  | `app/workbench.js` | 4 371 | `WorkbenchPage` + `WorkbenchRoot` + 三个小常量 |
  | `features/env/prompts.js` | 146 | `EnvPrompt` / `WorkspacePrompt` |
  | `features/sessions/persona.js` | 34 | `QaPersonaSeat`（每个会话的 QA 人格座位） |
  `entry.js` 7 045 → **830 行**；模块 91 个。
- 工具修复（这刀踩到两次）：
  - `cut-move.mjs` 之前不认识 `class` 声明 → 补 `class ${name} ` 模式；
  - `declarationEnd` 对**跨行模板字面量**判断错误：`const CSS = \`…\`` 有 710 行，其中的 `{}` 都被掩码掉后括号深度为 0，边界停在第一行、把 CSS 正文留在 entry 里，`node --check` 立刻报语法错。现在掩码文本保留反引号定界符，用"反引号累计奇偶"判断是否还在模板里。
- 补 import：`React`、`viewerBus` / `readView` / `syncView` / `subscribeView`、5 个 `storage-keys`、`trace`、`CSS`、`EnvPrompt` / `WorkspacePrompt`、`TRANSLATE_SKIP_ASK`（`uses2` 只按函数体扫，类与嵌套回调里用到的名字要手工补）。
- 契约：零影响；快照零 diff。
- 验证：`check-client-modules` 0（91 文件）；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——工作台全部（书架、阅读器、会话目录、设置、拆分、导入、诊断、年历、热力图）与页面崩溃兜底。
- 用户可见：无。

## T-20261201-S36 · 插件外壳 `app/plugin.js` + `entry.js` 收成 27 行（工作区，未提交）

- 入口：
  | 模块 | 行数 | 内容 |
  | --- | --- | --- |
  | `app/plugin.js` | 185 | `NS` / `apply` / `registerSidePreview`：词典、样式表注入、侧栏入口、主面板、感悟桥、概念动作、QA 人格座位、右栏章节标签页 |
  | `entry.js` | **27** | 只剩模块头注释 + `import { apply }` + `export default { name, inject: ['slots','locale'], apply }` |
  产物 **1 384 075 B**；模块 **92 个**（`shared/` 24 / 3 929 行、`features/` 61 / 22 990 行、`app/` 4 / 6 349 行）。
- **入口测试点随搬家变化**：`.dsh-scratch/check-deps.mjs` 原来从合并源里 `function WorkbenchPage()` 切到 `/* ---- plugin -- */` 标记，两段都已分散到不同模块 → 改为直接读 `src/client/app/workbench.js` 并切到下一个顶层函数；断言（依赖数组里的前向引用）不变，仍报 `declarations tracked: 575 / forward references: none`。
- 契约：`package.json` 的 `dsh` 配置、插件 id `dsh-pdf-workbench`、`inject: ['slots','locale']` 不变；快照零 diff。
- 验证：`check-client-modules` 0（92 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `stores` / `symlink-pack` 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`（21 个模块 require react）；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——插件注册本身（侧栏入口、主面板、感悟座位、概念动作、右栏标签页、样式注入）。**这是最难在沙箱里验证的一刀**：装载探针只能证明产物能被 DSH 装载，注册效果必须真机看。
- 用户可见：无。

## T-20261201-S37 · Phase 3a：书架树交给两端共用模块（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `src/client/features/shelf/view.js` | `shelfChain` / `shelfChildShelves` / `shelfMoveBooks` 改为委托 `src/host/domain/shelf-tree.js` 的 `chainOf` / `childrenOf` / `moveBooks`；`shelfView` 里"父书架不重复列出子书架的书"的 BFS 换成 `descendants()` |
  | `scripts/client-source.mjs` | 浏览器端的"源码"与 sha256 现在包含 `src/host/domain/shelf-tree.js`（它不在 `src/client` 下，但确实是产物的一部分；不纳入戳会让改树规则后的 `client.js` 看起来不过期） |
- 为什么：计划 §7 的第 1、2、4 条（父子环、删父悬空、父书架重复展示）在 Host 侧 Phase 1.4 已修，但**浏览器还在跑自己那份实现**——两份实现一天不合并，两边就会各修各的。现在"书在哪、谁的孩子、环与悬空怎么修"只有一份。
- 行为差异（都是收敛到 Host 的语义，不是新行为）：
  - 面包屑的深度上限从客户端写死的 20 变成 `MAX_DEPTH = 60`（Host 修复文档时用的同一个数）；
  - `shelfMoveBooks` 返回的 `groups` 现在保留 `main`（主架次序）并按 `bookIds()` 清洗 id——**旧实现每次移动都会把 `main` 丢掉**，这是计划 §7 第 3 条的一部分症状。
- 测试改动（断言不变，只改注入方式）：
  - `shelf-view-single-source-test` / `shelf-show-hidden-test` / `shelf-visibility-test` / `u1-shelf-order-test`：`shelfView` 现在需要 `descendants`，lift 时作为参数注入；
  - `shelf-breadcrumb-test`：`shelfChain` 注入 `chainOf`；"深度上限"改用 `MAX_DEPTH`，并把"环守卫"的负向对照改成"守卫在共享模块里、客户端只委托、自己不留副本"；
  - `shelf-add-to-test`：`shelfMoveBooks` / `shelfChildShelves` 注入 `moveBooks` / `childrenOf`；"移动会从父书架移除"的负向对照改成行为对照（`shelfAddBooks` 只归档会保留父副本，`shelfMoveBooks` 不会）。
- 契约：`shelves.json` 的 `{hidden, shelves[], main}` 结构不变；快照零 diff。
- 验证：`check-client-modules` 0（93 文件，现含共享域模块）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` 61 条 0；`stores` 54 / `symlink-pack` 4 条 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——书架面包屑（多层嵌套）、把书拖进子书架（父书架里不再重复出现）、拆分结果落到多个书架、隐藏书架与"移出"。
- 用户可见：无（深层嵌套 >20 层的面包屑现在会全部显示；移动后主架次序不再被清空）。

## T-20261201-S38 · Phase 3b：归属写入收口 `features/shelf/actions.js`（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `features/shelf/actions.js`（新增，约 200 行） | 七个别处不再手拼文档的操作：`hideBooks` / `showBooks` / `dropBooks` / `unfiledBooks` / `renamedShelf` / `deletedShelf` / `releasedHidden`；全部纯函数（不修改入参），返回 `{ groups, … }` |
  | `app/workbench.js` | 6 个按钮改为调用动作：隐藏（`hideBooks`）、取消隐藏（`showBooks`）、回收站两处（`dropBooks`）、移出书架（`unfiledBooks`）、删书架 / "删隐藏书架"（`deletedShelf` / `releasedHidden`）；`saveShelfGroups` 仍是唯一写入口 |
  | `test/shelf-actions.test.mjs`（新增，23 条） | 每个动作一条；含**纯度**（不动入参）、`main` 不丢、隐藏不重复登记、删书架连带子树、释放隐藏只放行书不动书架 |
- 为什么：计划 §7 #3「隐藏 / 移出 / 书架成员三套语义」的根源不是字段多，而是**写路径多**——`saveShelfGroups` 的 9 个调用点各自手拼 `{hidden, shelves}`，其中 4 处漏掉 `main`（主架次序被清空）、隐藏与"在书架里"可以同时成立。现在只有 `actions.js` 会生成新文档。
- **不做什么**（这一刀刻意不碰数据模型）：`shelves.json` 结构不变，没有 `version` 迁移；"隐藏后取消隐藏回到哪"仍是当前语义（书回到主架，若它同时在某书架里，那个书架也仍列出它）。要真正统一成"一本书只有一个归属"，得改 schema，是 3c。
- 行为差异：4 处 save 不再丢失 `main`（主架次序）；其余逐条对照，语义不变（`deletedShelf` 仍删整棵子树，与 Host 的 `removeShelf` 重挂子架不同，已在模块文档里写明）。
- 契约：`shelves.json` / `POST /shelves` 的请求体结构不变；快照零 diff。
- 验证：`check-client-modules` 0（94 文件）；`client-modules` 9 条 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` 61 / `shelf-actions` 23 / `stores` 54 / `symlink-pack` 4 条 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0（`declarations tracked` 575 → 572，内联的临时集合被动作取代）。
- 风险：客户端改动需重启手测——隐藏 / 取消隐藏、回收站（单本与批量）、移出书架、删除书架（含子树）、"删隐藏书架"释放、主架次序在移动后是否还在。
- 用户可见：无（除了 4 条路径不再丢主架次序）。

## T-20261201-S39 · 清理 locale 重复键（已排期 bug）（工作区，未提交）

- 入口：`src/client/shared/locale.js`（zh 2306 行、en 2306 行，各删 3 行 / 2 行重复键）。
- 删掉的都是**运行时被后者覆盖**的那一份，语义零变化：
  | 键 | 保留（生效值） | 删除（死文本） |
  | --- | --- | --- |
  | `splitFailed` | zh `'拆分失败'` / en `'Splitting failed'` | zh `'拆分工具没启动：确认库目录可写后重试'`（`workbench.js:3399` 调用的位置后面本来就拼了 `errorText(reason)`）/ en 对应长句 |
  | `aiPromptTitle` | zh `'AI 生成 Markdown'` / en `'AI-generated Markdown'` | zh `'给 AI 的拆分提示词'` / en `'Prompt for an AI splitter'` |
  | `storageAttachments` | zh `'模型附件（DSH 附件库）'` | zh 里混进来的英文 `'Model attachments (DSH library)'` |
  | `storageImageCache` | zh `'图片请求缓存'` | zh 里混进来的英文 `'Image request cache'` |
- 为什么：重复键里的后一份静默覆盖前一份，`build-client` 每次都报 `duplicate-object-key`；zh 词典里混英文说明有一处是误粘贴。**去掉后 esbuild 该警告消失**。
- 契约：`arch-snapshot` 的 locale 计数本就按去重后的键统计，**零 diff**（zh 1127 / en 1125）；`check-keys` 0。
- 验证：`check-client-modules` 0；`client-build` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：纯文案，无手测项。（若以后确实想显示"拆分工具没启动"那句，需要**新键**，不能靠重复键。）
- 用户可见：无。

## T-20261201-S40 · Phase 4：`SETTINGS_TABS` 登记表（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `features/settings/tabs.js`（新增，30 行） | `SETTINGS_TABS`（8 个 `{ id, labelKey }`，冻结）+ `DEFAULT_SETTINGS_TAB` |
  | `features/settings/dialog.js` | 原来的内联 `tabs` 数组改为 `SETTINGS_TABS.map(item => ({ id: item.id, label: format(item.labelKey) }))` |
  | `test/settings-tabs.test.mjs`（新增，23 条） | id 唯一、顺序冻结、默认页签在表内、每个页签都有 pane 分支（最后一个 `about` 是 dispatch 的兜底）、每个 `labelKey` 在 zh/en 各出现一次、"对话框画的是登记表"负向对照 |
- 为什么：计划 §5 的"要新增一个设置页签"现在有唯一登记处；加页签漏写 pane 或漏写文案会被测试挡住，不会再出现空白页。
- 契约：页签顺序与 id（`reading`/`library`/`workflow`/`keys`/`env`/`data`/`ai`/`about`）不变——它们是样式与截图测试的锚点；快照零 diff。
- 验证：`check-client-modules` 0（95 文件）；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `stores` 54 / `symlink-pack` 4 条 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——设置对话框 8 个页签的标题与切换。
- 用户可见：无。

## T-20261201-S41 · `CROSS_BUNDLE_EVENTS` 登记表（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `shared/events.js` | 新增 `JOURNAL_READY_EVENT`（`pdfdesk:journal-ready`）与冻结的 `CROSS_BUNDLE_EVENTS`（8 个名字） |
  | `features/journal/journal.js` | 唯一一处事件字面量 `new Event('pdfdesk:journal-ready')` 改为 `new Event(JOURNAL_READY_EVENT)` |
  | `test/events.test.mjs`（新增，16 条） | 名字唯一 / 带前缀 / 每个导出的常量都登记 / 登记的都是导出的常量 / 每个名字在 `events.js` 里只定义一次 / **客户端别处不得出现未登记的包间事件字面量** / 每个登记的事件确实被用到（按常量名） / 负向对照 |
- **审计修正（重要）**：上一轮记的"12 个未登记事件"其实是**11 个 localStorage 键 + 1 个事件**（`pdfdesk:journal-ready`）。同前缀的 `pdfdesk:*` 字面量里绝大多数是存储键，不是事件——先把这件事分清，登记表才有意义。
- 契约：`pdfdesk:journal-ready` 这个跨包名字不变（时辰胶囊靠它显示入口）；快照零 diff。
- 验证：`check-client-modules` 0（95 文件）；`client-build` 16 条 0；`events` 16 条 0；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：客户端改动需重启手测——感悟胶囊入口（跨包事件链：`study-clock:hello` → `pdfdesk:journal-ready` → 胶囊显示入口）。
- 用户可见：无。

## T-20261201-S42 · `localStorage` 键表收口（10 个内联键搬进 `shared/storage-keys.js`）（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `shared/storage-keys.js` | 新增 11 个键：`PREVIEW_PDF_KEY` / `DELETE_NON_PDF_KEY` / `RAIL_SIDE_KEY` / `ROUGHNESS_KEY` / `SOCRATIC_KEY` / `ENV_ONBOARDED_KEY` / `DIAG_KEY` / `SIDE_TOOLBAR_KEY` / `STORAGE_KEEP_DAYS_KEY` / `COVERS_KEY` / `DEBUG_KEY`（原来散在 8 个文件里手写）；顺手清掉之前搬家留下的 4 行重复注释 |
  | `app/workbench.js`、`features/reader/{chrome,side}.js`、`features/sessions/state.js`、`features/settings/dialog.js`、`features/shelf/cover.js`、`shared/trace.js` | 内联键换成常量（共 20 处调用点） |
- 为什么：`check-keys` / 快照 / 备份清单都以这张表为准，散落的字面量是"改键只改一处"的唯一漏洞；`pdfdesk:env-onboarded` 之前甚至没被快照扫到（经 `readPrefBool` 传参），这次一并进表。
- 快照：`localStorage=46` 数量不变（字面量搬进表内，扫描器解析常量后仍是同一批键）；**`--write` 已执行**，`localStorageKeys` 有重排（同名集合）。注意 `arch-snapshot` 的正则会命中注释里的 `localStorage.setItem(…, '1')`，写文档注释时别写成调用形状。
- 验证：`check-client-modules` 0；`client-build` 16 条 0；`arch-snapshot` 0；`check-routes` 0；`shelf-tree` / `shelf-actions` / `settings-tabs` / `events` / `stores` / `symlink-pack` 全 0；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`；`check-keys` / `check-deps` 0。
- 风险：客户端改动需重启手测——这些键对应的开关：预览 PDF 按钮、非 PDF 删除、工具条左右、笔触粗糙度、苏格拉底人格、环境引导、诊断层、右栏工具条折叠、回收站保留天数、封面缓存版本、调试日志。
- 用户可见：无。

## T-20261201-S43 · Phase 4：`TOOLS` 登记表（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `src/host/tools.js`（新增，48 行） | `TOOLS`（5 行：`pdf_page` / `pdf_text` / `pdf_find` / `article_pdf` / `concept_mark`，每行带注册标签）+ `TOOL_NAMES`；名字全部取自各工具模块自己的 `*_TOOL_NAME` 常量 |
  | `index.js` | 原来 5 段手写 `ctx.effect(() => registry.register(...))` 改成"先按名字建 Map，再遍历 `TOOLS`"；表里有、工厂没造出来时**直接抛错**（`TOOLS lists X but no such tool was created`） |
  | `test/tools.test.mjs`（新增，10 条） | 名字唯一、**名字与顺序冻结为契约**（`pdf_page,pdf_text,pdf_find,article_pdf,concept_mark`，`host-test` 打印的就是这个）、注册标签唯一、表用的是各模块的常量、"`index.js` 按表遍历"、"`index.js` 不再手写每段 effect 字符串"、负向对照 |
- 为什么：以前加一个工具要改 `index.js` 五处之一、且容易漏 `applies` 谓词；现在"新增工具 = 一行表 + 一个工厂 + Map 一行"。
- 契约：**模型看到的名字与注册顺序不变**——`host-test` 的 `tools= pdf_page(when),pdf_text(when),pdf_find(when),article_pdf(when),concept_mark(when)` 逐字一致（134 行 diff 通过）。
- 验证：`node --check index.js` / `src/host/tools.js` 0；`tools` 10 条 0；**`host-test` 134 行逐行一致**；**59 脚本 0 delta**；装载探针 `plugin ok`。
- 风险：Host 改动需重启 DSH 手测——五个工具（看页 / 取文字层 / 找词 / 排版长文 / 记概念）在真实会话里是否仍可调用。
- 用户可见：无。

## T-20261201-S44 · Phase 4：`FIGURE_TYPES` 登记表（工作区，未提交）

- 入口：
  | 文件 | 改动 |
  | --- | --- |
  | `packages/math-figure/src/types.js`（新增，51 行） | `FIGURE_TYPES`（`geometry` / `diagram` / `plot`，每行 `{ type, label, draw }`）+ `figureType()` + `FIGURE_TYPE_LABELS` / `FIGURE_TYPE_UNION`（工具描述用的两段文案由表生成） |
  | `packages/math-figure/index.js` | `draw()` 与 `typeLabel()` 的三段 if 改为查表；工具 `description` 与 `spec.description` 里的类型清单改为从表生成（生成结果与原文逐字相同） |
  | `test/figure-types.test.mjs`（新增，23 条） | 表冻结/唯一/每行有渲染函数；`normalizeSpec` 与表**双向一致**（三种类型的合法最小 spec 都能过、5 个外来类型都被拒）；工具描述确实是表生成的；负向对照 |
- 为什么：加一种图要同时改 `spec.js` 的校验分支、`index.js` 的 `draw`、`typeLabel`、工具描述里的两处文案——漏一处就是"能校验但画不出来"或"描述里没有"。现在只剩"一行表 + 校验分支 + 渲染器"。
- 契约：`figure_render` 的 `type` 取值与返回的 `type` 字段不变；描述文案逐字不变；快照零 diff。
- 验证：`figure-types` 23 条 0；包内 `node --check` 0；**59 脚本 0 delta**（含 math-figure 相关脚本）；装载探针 `plugin ok`。
- 风险：package 改动要重装/重启插件后手测——让 AI 画三种图（圆外一点切线、方形交换图、`sin x`）；缓存戳 `math-figure/3` 未变，旧图仍命中。
- 用户可见：无。

## Phase 4 完成情况（六张登记表）

| 登记表 | 状态 | 守住它的测试 |
| --- | --- | --- |
| `ROUTES` | 已有（Phase 1.2） | `arch-snapshot` 98 路由 / 2 前缀 + `check-routes` |
| `STORES` | 已有（`stores/registry.js`） | `test/stores.test.mjs` 54 条（双向校验） |
| `SETTINGS_TABS` | S40 | `test/settings-tabs.test.mjs` 23 条 |
| `CROSS_BUNDLE_EVENTS` | S41 | `test/events.test.mjs` 16 条 |
| `TOOLS` | S43 | `test/tools.test.mjs` 10 条 + `host-test` 的 `tools=` 行 |
| `FIGURE_TYPES` | S44 | `test/figure-types.test.mjs` 23 条 |

六张全部落地。剩下的是计划 §5 表格里的"新增 X 的 recipe 写进文档"（`AGENTS.md` 指针或 `docs/`）——那属于 Phase 4 的收尾，不涉及代码。

## 拆分进度（Phase 2.2，2026-12-01）

| 层 | 状态 | 入口规模 |
| --- | --- | --- |
| `shared/`（react/locale/api/storage-keys/events/geometry/host-ui/kit/trace/pdfjs/books/heat/links） | 完成 | 13 个模块，约 3 300 行 |
| `features/shelf/view.js` | 完成（视图/树逻辑） | 634 行 |
| `features/shelf/cover.js` | 完成（封面） | 1 095 行 |
| `features/shelf/shelf.js` | 完成（`Shelf` / `BookCard` / `CollectionCard` / 两个小弹窗） | 772 行 |
| `features/shelf/libraries.js` | 完成（书库首页） | 约 460 行 |
| `features/heatmap/{card,dialog}.js` | 完成（热力卡 + 年历） | 133 + 270 行 |
| `features/journal/journal.js` | 完成（感悟编辑器 + 桥） | 223 行 |
| `features/env/env.js` | 完成（环境面板与状态 hooks） | 约 480 行 |
| `features/split/start.js` | 完成（拆分起点） | 约 90 行 |
| `features/artifacts/artifacts.js` | 完成（产物列表 + 预览） | 约 370 行 |
| `shared/{paper,format,session-modes}.js` | 完成（纸面反色上下文 / 格式化 / 会话类型表） | 约 130 行 |
| `shared/viewer-bus.js` | 完成（章节共享视图状态） | 约 110 行 |
| `features/reader/sync.js` | 完成（注解镜像与修订号） | 约 190 行 |
| `features/questions/questions.js` | 完成（问题列表 + 页面标记） | 约 250 行 |
| `features/settings/prefs.js` | 完成（40 个设置存取声明） | 约 600 行 |
| `features/settings/dialog.js` | 完成（`SettingsDialog` 8 页签） | 约 1 560 行 |
| `features/sessions/state.js` | 完成（会话标题/模式/层级/宿主会话） | 约 270 行 |
| `features/ink/pressure.js` | 完成（试笔压） | 约 120 行 |
| `shared/plugin-context.js` | 完成（`clientContext` 存取器） | 25 行 |
| `shared/note-style.js` | 完成（笔记默认样式） | 20 行 |
| `features/shelf` 的 `LibrariesPage` | 完成（S9） | 460 行；env 灯与 `SplitStart` 已独立 |
| `features/reader/overlay.js` | 完成（S19，译文叠加层） | 338 行 |
| `features/reader/page.js` | 完成（S20，页画布 / 连续页槽 / 块调试层） | 230 行 |
| `features/reader/view.js` | 完成（S20，`PdfViewer` / `ContinuousView` / 平面与 `+` 把手 / `usePlaneMargins`） | 802 行 |
| `features/ink/controls.js` | 完成（S21，样式控件 + 调色板 + 文本入口） | 769 行 |
| `features/blanks/blanks.js` | 完成（S22，空白纸 + 章节空白列表；手势/字体待归位） | 742 行 |
| `features/sessions/dialogs.js` | 完成（S23，会话列表/分组/选择器/摘要/书签/打印） | 567 行 |
| `shared/side-panel.js` | 完成（S24，右栏地址与 menu family） | 90 行 |
| `features/reader/chrome.js` | 完成（S24，纸面图标/工具标签/诊断/步骤名） | 168 行 |
| `features/reader/state.js` | 完成（S25，章节页码唯一写入点） | 211 行 |
| `shared/chapter.js` | 完成（S26，章节键与阅读器 URL） | 37 行 |
| `features/split/{thumbs,dialog,import-wizard,books}.js` | 完成（S26/S27/S29，拆分域整套） | 62 + 743 + 256 + 98 |
| `features/env/diagnostics.js` | 完成（S27，章节行/书表/页脚/附件预览） | 510 行 |
| `shared/edit-kind.js` | 完成（S28，笔迹与问题共用编辑标记） | 23 行 |
| `features/ink/state.js` | 完成（S28，注解仓 + 撤销栈 + 编辑态） | 384 行 |
| `features/questions/history.js` | 完成（S28，问题撤销栈与提交） | 151 行 |
| `features/translation/facts.js` | 完成（S29，译文事实缓存与广播） | 280 行 |
| `features/concepts/concepts.js` | 完成（S29，概念动作） | 107 行 |
| `shared/{documents,desk}.js` + `features/{questions/ids, settings/shortcuts, ink/rough, reader/geometry, reader/overlay-state, settings/highlight}.js` | 完成（S30，阅读器依赖收口） | 36–140 行 / 8 个 |
| `features/reader/reader.js` | 完成（S31，`ReaderView` 整体） | 3 606 行 |
| `features/sessions/host.js` + `features/settings/mode.js` + `features/questions/inject.js` | 完成（S32，宿主会话/阅读模式/问题注入） | 195 + 43 + 157 |
| `features/reader/side.js` | 完成（S33，`SidePdfView` 整体） | 2 263 行 |
| `features/{sessions/index, split/session, reader/view-prefs, questions/brief, reader/chapter-data, env/seen, shelf/selection, reader/blocks}.js` | 完成（S34，零散 helper 收口） | 41–435 行 / 8 个 |
| `app/{theme,boundary,workbench}.js` + `features/env/prompts.js` + `features/sessions/persona.js` | 完成（S35，工作台页/样式/边界/说明弹窗/人格座位） | 1 719 + 74 + 4 371 + 146 + 34 |
| `app/plugin.js` | 完成（S36，`apply` / `registerSidePreview` / `NS`） | 185 行 |
| `entry.js` | **完成（S36，只剩外壳）** | **27 行** |
| `host-ui-entry.js` / `viewer.js` | 未开始（另一构建入口，与本重构无关） | — |

## T-20261201-S45 · 工作台拆分第一刀：会话创建域搬进 `features/sessions/create.js`（工作区，未提交）

> 用户 2026-12-01 选择「继续拆 `app/workbench.js`」。`WorkbenchPage` 仍是**单组件 4 268 行**，是计划 §6「任一功能模块 ≤ 800 行」唯一还超标的文件。本刀只搬「新建会话」这一族动词，行为零变化。

### 一、用户可感知的变化

无。纯搬家：源码文本逐行一致（581 行），构建产物重建后装载探针与 59 脚本逐条不变。

### 二、内部与契约变化

- `src/client/features/sessions/create.js`（新增，674 行）
  - `useSessionFactory(deps)`：19 个入参（页面自己的 state / setter / ref）、返回 7 个动词。
  - 搬入 14 个声明：`removePendingRecord` / `registerPending` / `restorePanel` / `archiveSessionRow` / `settlePending` / `findReusableBlank` / `findCurrentSession` / `nextContinuation` / `loadOutline` / `seedFor` / `seedExistingSession` / `sideTabAvailable` / `openPdfInSession` / `createSession`（含 `createSessionRef.current = createSession` 这行赋值）。
  - 只有 7 个被页面本身调用，其余 7 个是这族内部的互相调用，不再对外暴露。
- `src/client/app/workbench.js`：4 348 → **3 797 行**（`WorkbenchPage` 4 268 → 3 687）；原来的 581 行就地换成一次 `useSessionFactory({ … })` 调用 + 解构，调用点位置不变（所有入参都在它之前声明，所有返回的动词都在它之后使用）。
- 为什么选这一族先搬：依赖分析里它是唯一**闭包边最少的大块**——入参 19、出参 7，其余候选（阅读器 49、书架 54、导入 23 个声明）都要把半个页面的状态拖过去。
- 搬家怎么保证不漂：`.dsh-scratch/cut-s45.mjs` 按行切片、备份到 `.dsh-scratch/backup/workbench.before-s45.js`；`.dsh-scratch/verify-s45.mjs` 断言「模块里这 581 行与备份里同一段逐行相等」→ `text identical: true`。
- 入参是**超集**（含 `archivedIds`）：同名局部变量（`settlePending` / `findReusableBlank` 里的 `const archivedIds = …`、`const pending = pendingRef.current`、`catch (error)`）仍按原作用域遮蔽，语义不变。
- `AGENTS.md`（用户 2026-12-01 明确同意）：§4 加 6 条架构测试命令，§5 文档指针加 `docs/EXTENDING.md`。纯文档，不动代码。

### 三、受保护契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 / 端点 | 未改 | 搬的都是客户端函数 |
| locale 键结构 | 未改 | 快照 zh 1127 / en 1125 |
| `localStorage` 键 | 未改 | 快照 46 键 |
| `package.json` 的 `exports` / `engines` / `dsh` | 未改 | — |
| 跨包事件名 | 未改 | 快照 8 个 |
| 插件 id / `inject` | 未改 | 装载探针 `plugin ok: name=dsh-pdf-workbench inject=["slots","locale"]` |

### 四、验证记录（命令 + 退出码）

- `node scripts\build-client.mjs --out client.js` → 0（1 357.7 KB；产物是生成的，别手改）。
- `node --check client.js` → 0；`node --check index.js` → 0；`node --check src/client/app/workbench.js` → 0；`node --check src/client/features/sessions/create.js` → 0。
- `node scripts\check-client-modules.mjs` → 0（**96 个文件**，无跨模块自由变量）。
- `node scripts\arch-snapshot.mjs` → 0（零 diff：98 路由 / 2 前缀 / 1127 / 1125 / 46 / 84 端点）。
- `node scripts\check-routes.mjs` → 0（18 个域模块）。
- 仓库内架构测试 → 全 0：`client-modules` / `client-build` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `events` 16 / `figure-types` 23 / `tools` 10 / `stores` 54。
- `.dsh-scratch\run-baseline.mjs` → **59 scripts, 0 delta**。
- `.dsh-scratch\probe\load-client.mjs` → `plugin ok`（21 个模块 require react）。
- `.dsh-scratch\host-test.mjs` + `host-diff` → **134 行逐行一致**（Host 没动）。
- `.dsh-scratch\check-keys.mjs` → 0；`check-deps.mjs` → 0（声明 572 → **528**，跟着搬走的 44 个；前向引用仍为 0）。
- `.dsh-scratch\check-docs.mjs` / `change-record-test.mjs` → 0。
- `.dsh-scratch\verify-s45.mjs` → `text identical: true`（581 行逐行相等）。

### 五、未覆盖 / 风险 / 需要手测

- **必须重启 DSH**（客户端改动不能热更）。沙箱里只能证明「文本一致 + 产物可装载 + 59 脚本不变」，真机点击链没跑过。
- 本刀覆盖的用户路径（全部走这 7 个动词）：章节行「新建 / 答疑 / 提取 / 习题」、右栏「在工作台打开」、拆分结果「打开拆分会话」、空白会话的复用与续接、会话归档、`pending` 记录的增删、seed 文本（路径 / 大纲 / brief / persona / tier）。
- 需要手测（按此顺序）：① 书架首页 → 展开一章 → 「答疑」新建会话，看首条 seed 是否带书名 / 章号 / PDF 路径；② 同一章再点一次「答疑」，应复用一个空白会话而不是新建；③ 右栏预览里点「在工作台打开」，应跳到对应章节；④ 拆分完成弹窗点「打开拆分会话」；⑤ 上下文将满时新建，应生成「续 N」标题并在同一章下；⑥ 会话归档后，该会话不再被「续接」选中。
- 风险：hook 内 7 个 `useCallback` 的依赖数组仍按原样引用入参（语义与搬家前相同：入参换成新对象/新值时回调重建）；入参是页面本渲染期的值，与原来的闭包捕获完全一致。若以后有人给 `useSessionFactory` 传入**惰性**取值（getter 而非值），会改变捕获时机——已在 JSDoc 里写明「page's handles」。

### 六、版本建议与 CHANGELOG 草稿

- 版本建议：patch（1.6.2 或并入下一版 1.7.0）。本刀无用户可见变化。
- **给 CHANGELOG 的草稿**：无用户可见变化（内部重构，不进用户更新说明）。

### 七、给 ci 的审阅清单

- 本批次改到的文件：`src/client/features/sessions/create.js`（新增）、`src/client/app/workbench.js`、`client.js`（构建产物）、`AGENTS.md`（用户已同意的文档指针与命令）、`docs/changes/next.md`、`docs/todo.md`、`docs/REFACTOR-PLAN-2026-12.md`。
- 对照 `git diff` 时注意：`client.js` 只能由 `node scripts\build-client.mjs` 生成，不要手改；`docs/changes/next.md` 的 S19–S44 段落是上一窗口的记录，不要改动。
- 审阅重点：新模块的 581 行是否与备份逐行一致（`verify-s45.mjs`）、19 个入参是否覆盖了块内所有页面级名字、7 个返回是否覆盖了页面仍调用的动词。

## T-20261201-S46 · 工作台拆分第二刀：阅读器面板状态搬进 `features/reader/panel.js`（工作区，未提交）

> 承接 S45。计划里的第二刀（「阅读器面板状态」）：`openReader` / 落点重试 / 阅读历史 / 页与模式缩放 / 快捷键 / 关闭这条链，共 458 行、29 个声明（18 个 `useCallback`、3 个 `useRef`、1 个 `useState`、6 个 `useEffect`）。

### 一、用户可感知的变化

无。纯搬家：`verify-cut.mjs` 断言这 458 行与备份逐行相等 → `text identical: true`。

### 二、内部与契约变化

- `src/client/features/reader/panel.js`（新增，574 行）
  - `useReaderPanel(deps)`：21 个入参、17 个返回值。
  - 搬入的内容：`openReader`（打开文档、挂 pdf.js、首屏落点）、`fitScale` / `readerScale`（缩放换算）、`clearLanding` / `landPage` / `landKey`（单页翻页的落点重试）、`historyRef` / `historyEdge` / `historyKey` / `historyPush` / `historyGo`（一次访问的来回历史）、`readerPage` / `readerPrev` / `readerNext` / `readerVisible` / `readerMode` / `readerZoom` / `readerFit` / `readerError`、`closeReader`、`openBookmarks` / `saveBookmarks`、`readerViewKey` / `readerLinkKey`，以及跟随它们的 6 个 `useEffect`（含「读者一动就把阅读位置落盘」那条）。
  - **阅读器页码的唯一写入点没变**：仍走 `features/reader/state.js`（`readReaderPage` / `setChapterPage` / `setChapterCount` / `reportChapterPage`），这一刀只搬调用方。
- `src/client/app/workbench.js`：3 797 → **3 381 行**（`WorkbenchPage` 3 687 → 3 271）；458 行就地换成一次 `useReaderPanel({ … })`。
- 依赖边界怎么量的：`.dsh-scratch/wb-range.mjs` 报 21 个入参 / 17 个出参；`.dsh-scratch/wb-free2.mjs`（去注释去字符串后按名字取超集）确认导入侧 23 个名字来自 11 个模块。`readerLinkKey` 只是内部派生值，没有进返回表。

### 三、受保护契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/*` 路由 / 端点 | 未改 | 客户端搬家 |
| locale 键 | 未改 | 快照 zh 1127 / en 1125 |
| `localStorage` 键 | 未改 | 快照 46 |
| 阅读器页码写入点 | 未改 | 仍只有 `features/reader/state.js` |
| 跨视图同步 / 回声抑制 | 未改 | 只搬调用方，`syncView` / `subscribeView` 的用法逐行照搬 |
| 插件 id / `inject` | 未改 | `plugin ok: name=dsh-pdf-workbench inject=["slots","locale"]` |

### 四、验证记录（命令 + 退出码）

- `node scripts\build-client.mjs --out client.js` → 0（1 359.5 KB）。
- `node --check`：`client.js` / `index.js` / `src/client/app/workbench.js` / `src/client/features/reader/panel.js` → 全 0。
- `node scripts\check-client-modules.mjs` → 0（**97 个文件**）。
- `node scripts\arch-snapshot.mjs` → 0（零 diff）；`node scripts\check-routes.mjs` → 0。
- 架构测试全 0：`client-modules` / `client-build` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `events` 16 / `figure-types` 23 / `tools` 10 / `stores` 54。
- `.dsh-scratch\run-baseline.mjs` → **59 scripts, 0 delta**；`probe\load-client.mjs` → `plugin ok`。
- `host-test` + `host-diff` → **134 行逐行一致**；`check-keys` → 0；`check-deps` → 0（声明 528 → **494**，前向引用 0）。
- `.dsh-scratch\verify-cut.mjs` → `text identical: true`（458 行）。

### 五、未覆盖 / 风险 / 需要手测

- **必须重启 DSH**（客户端改动）。
- 这一刀覆盖的路径占阅读器的大半：打开章节 PDF、单页/连续/双语/叠加切换、翻页与跳页、阅读历史前进后退、缩放与适配、书签、快捷键、关闭回书架、右栏预览与主阅读器的页码/模式同步、「读者一动就落盘」。
- 需要手测（重启后）：① 打开一本书的某一章 → 翻几页 → 关掉 → 再打开，回到原位；② 单页模式连续点「下一页」，确认落点不跳；③ 连续模式用滚动条拖到远处再回来，页码与右栏一致；④ 键盘 ←/→/PageUp/PageDown、`+`/`-`、Esc；⑤ 书签增删可见；⑥ 右栏预览切页时主阅读器页码跟着走（且程序性滚动不回声）。
- 风险：hook 内 6 个 `useEffect` 的顺序与搬家前一致（原地依次调用，未重排）；`readerRef` / `readerDoc` / `readerStage` / `readerPane` 这些 ref 仍由页面创建、hook 使用，卸载/重开语义不变。

### 六、版本建议与 CHANGELOG 草稿

- 版本建议：patch（并入下一版）。无用户可见变化。
- **给 CHANGELOG 的草稿**：无用户可见变化（内部重构，不进用户更新说明）。

### 七、给 ci 的审阅清单

- 本批次改到的文件：`src/client/features/reader/panel.js`（新增）、`src/client/app/workbench.js`、`client.js`（产物）、`docs/changes/next.md`、`docs/todo.md`、`docs/REFACTOR-PLAN-2026-12.md`。
- 审阅重点：458 行是否逐行一致；21 个入参是否覆盖阅读器链用到的页面值（`reader` / `readerRef` / `preview` / `phase` / `save` / `persist` / `workRef` 等）；17 个返回是否覆盖页面仍调用的动词。

## T-20261201-S47 · 工作台拆分第三刀：导入入口搬进 `features/shelf/import.js`（工作区，未提交）

> 承接 S46。导入是「书进书架」的入口，也是最独立的一段：`importFiles`（任意文件）/ `importPdfFile`（一个 PDF，可能转去拆分向导）/ `copyAiPrompt`（复制给外部模型的拆分提示词），带各自的 doc 注释共 139 行。

### 一、用户可感知的变化

无。纯搬家：`verify-s47.mjs` 断言搬走的 135 行正文与备份逐行相等 → `text identical: true`。

### 二、内部与契约变化

- `src/client/features/shelf/import.js`（新增，206 行）
  - `useImportFlow(deps)`：15 个入参（`LARGE_PDF_BYTES` / `askLargePdf` / `catalog` / `error` / `group` / `importPdfStem` / `saveShelfGroups` / `setBookWizard` / `setImportAsk` / `setImportBusy` / `setReloadKey` / `setRememberImportSplit` / `setSplitBook` / `shelfGroups` / `showNotice`）、3 个返回值。
  - 只管动作，不持状态：`importBusy` / `importAsk` / `bookWizard` / `rememberImportSplit` / `splitBook` 仍由页面拥有，所以「什么时候关掉那个问句」还是页面决定。
- `src/client/app/workbench.js`：3 381 → **3 264 行**（`WorkbenchPage` 3 271 → 3 154）。
- 为什么这一段先搬：它只有 15 个入参、3 个出参，且不碰页面的渲染树；`importPdfFile` 里的大文件二次确认、`kind=pdf` 上传、落盘后「是否现在拆」的转交都在这一处，边界清楚。
- 契约：`/pdfdesk/imports` 的调用方式逐行照搬（`kind` 查询参数、`allowLarge`、`POST` body 为 `File`），只是搬了调用方。

### 三、受保护契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `/pdfdesk/imports` 请求形状 | 未改 | 逐行照搬 |
| 导入后「是否拆分」记忆键 | 未改 | `readImportSplitChoice` 仍只读不写，写入仍在页面 |
| locale 键 | 未改 | 快照 zh 1127 / en 1125 |
| `localStorage` 键 | 未改 | 快照 46 |
| 插件 id / `inject` | 未改 | `plugin ok` |

### 四、验证记录（命令 + 退出码）

- `node scripts\build-client.mjs --out client.js` → 0（1 360.6 KB）。
- `node --check`：`client.js` / `index.js` / `src/client/app/workbench.js` / `src/client/features/shelf/import.js` → 0。
- `node scripts\check-client-modules.mjs` → 0（**98 个文件**）。
- `node scripts\arch-snapshot.mjs` → 0（零 diff）；`check-routes.mjs` → 0。
- 架构测试全 0：`client-modules` / `client-build` / `shelf-tree` 61 / `shelf-actions` 23 / `settings-tabs` 23 / `events` 16 / `figure-types` 23 / `tools` 10 / `stores` 54。
- `.dsh-scratch\run-baseline.mjs` → **59 scripts, 0 delta**；`probe\load-client.mjs` → `plugin ok`。
- `host-test` + `host-diff` → **134 行逐行一致**；`check-keys` → 0；`check-deps` → 0（声明 494 → **476**，前向引用 0）。
- `.dsh-scratch\verify-s47.mjs` → `text identical: true`（135 行正文）。

### 五、未覆盖 / 风险 / 需要手测

- **必须重启 DSH**。
- 覆盖路径：选择文件导入（多选）、拖入 / 选择 PDF（大文件二次确认）、导入后「现在拆分 / 以后再说 / 记住这个选择」、拆分向导的打开、书架内「添加 PDF」（自动并入当前书架）、「复制 AI 拆分提示词」。
- 需要手测：① 任一书架「添加 PDF」导入一本正常 PDF → 书架出现、`整本\` 有文件、提示条数字对；② 导入一个 >64 MB 的 PDF → 两次确认，选取消则不发起请求；③ 勾「记住这个选择」选「现在拆分」→ 再导入不再问、直接开拆分面板；④ 设置 → 阅读里把记忆改回「每次询问」；⑤ 拆分结果里「复制 AI 提示词」能复制到剪贴板。
- 风险：`importPdfFile` 里对 `importPdfStem`（ref）与 `setReloadKey` 的时序照搬，没有改「先记 stem、再用刷新后的书目找整本」这条顺序。

### 六、版本建议与 CHANGELOG 草稿

- 版本建议：patch（并入下一版）。无用户可见变化。
- **给 CHANGELOG 的草稿**：无用户可见变化（内部重构，不进用户更新说明）。

### 七、给 ci 的审阅清单

- 本批次改到的文件：`src/client/features/shelf/import.js`（新增）、`src/client/app/workbench.js`、`client.js`（产物）、`docs/changes/next.md`、`docs/todo.md`、`docs/REFACTOR-PLAN-2026-12.md`、`PDF阅读插件-交接-2026-12-01-8.md`（仓库外）。
- 审阅重点：135 行正文是否逐行一致；15 个入参是否覆盖导入链用到的页面值；`/pdfdesk/imports` 的请求形状是否一字未动。

## T-20261201-S48 · 工作台拆分第四刀：更新中心搬进 `features/settings/update.js`（工作区，未提交）

- 入口：`features/settings/update.js`（新增，187 行）`useUpdateCenter(deps)`：10 个入参、2 个返回（`checkUpdates` / `installUpdate`）；搬入 `checkUpdates` / `discoverMarketUpdate` / `installUpdate` 及 doc，共 **135 行**。`app/workbench.js` 3 264 → **3 145 行**。
- 原因：计划 Phase 6 的剩余大块里，更新中心是唯一「入参 ≤ 10、出参 2、不碰渲染树」的一段；`installUpdate` 的轮询与市场端点都在这一处。
- 契约：GitHub Releases 请求、市场更新端点与轮询形状逐行照搬；`format` / `compareVersions` / `request` 来源不变。快照零 diff。
- 验证：构建 0（1 361.3 KB）；`node --check` 两文件 0；`check-client-modules` 0（**99 文件**）；`arch-snapshot` 0；`verify-cut.mjs` → `text identical: true`（135 行）；**59 脚本 0 delta**；`plugin ok`；`check-deps` 476 → **458**；`check-keys` 0。
- 风险：更新检查/市场安装的真实网络路径沙箱里跑不了，只能手测（设置 → 关于 →「检查更新」与市场安装进度）。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S49 · 工作台拆分第五刀：书库切换与样本安装搬进 `features/shelf/library-switch.js`（工作区，未提交）

- 入口：`features/shelf/library-switch.js`（新增，183 行）`useLibrarySwitch(deps)`：16 个入参、6 个返回（`activateLibrary` / `addLibrary` / `removeLibrary` / `revealLibrary` / `pickLibraryDir` / `installSample`）；搬入 `installSample` … `pickLibraryDir` 共 **113 行**。`app/workbench.js` 3 145 → **3 058 行**。
- 原因：切库是「先落盘位置 → 再换库 → 再刷新」的一条固定顺序，散在页面里最容易改乱；收进一处后顺序只有一份。
- 契约：`/pdfdesk/libraries*` 调用形状逐行照搬；`clientContext.get('uiWorkspace').pickDirectory` 的取法不变。快照零 diff。
- 验证：构建 0（1 362.5 KB）；`node --check` 两文件 0；`check-client-modules` 0（**100 文件**）；`arch-snapshot` 0；`verify-s49.mjs`（整段 113 行，不只到第一个 `}, [])`）→ `text identical: true`；**59 脚本 0 delta**；`host-test` 134 行逐行一致；`plugin ok`；`check-deps` 458 → **454**；`check-keys` 0。
- 风险：切库会先 `flushSave` 再 `persist`，搬家时顺序逐行保留；真机手测：切换书库后书架/阅读位置是否仍在、加/删/移除书库、示例书库安装。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S50 · 工作台拆分第六刀：书架面板搬进 `features/shelf/panel.js`（工作区，未提交）

- 入口：`features/shelf/panel.js`（新增，373 行）`useShelfPanel(deps)`：30 个入参、23 个返回；搬入 `saveShelfGroups` … `goShelf` 及 doc，共 **256 行**（选择、建/删书架、隐藏/取消隐藏、移出、回收站、整本固定、显示开关、唯一写入口）。`app/workbench.js` 3 058 → **2 859 行**。
- 原因：计划 §7 #3「隐藏 / 移出 / 书架成员三套语义」的根源是写路径多；S38 已把写入收口到 `features/shelf/actions.js`，这一刀再把**调用方与显示开关**收进一处，`saveShelfGroups` 仍是唯一写入口，页面只剩解构。
- 契约：`POST /shelves` 请求体、`shelves.json` 结构、五个 `localStorage` 键（`SHOW_WHOLE` / `SHOW_LOOSE` / `SHELF_HEATMAP` / `HEATMAP_LABEL` / `SHOW_HIDDEN`）都不变——只是常量改为在模块里 import。快照零 diff。
- 验证：构建 0（1 365.2 KB）；`node --check` 两文件 0；`check-client-modules` 0（**101 文件**；第一次跑报了 6 个跨模块自由变量，全是五个存储键常量，补 import 后归零）；`arch-snapshot` 0；`verify-s50.mjs`（整段 256 行）→ `text identical: true`；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`；9 条架构测试 0；`check-keys` / `check-deps` 0（声明 454 → **450**）；`check-docs` 0。
- 风险：书架的选择/建架/删架/隐藏/回收站/显示开关全部经过这 23 个动词；真机手测：选中多本 → 新建/加入书架、隐藏与取消隐藏、回收站单本与批量、移出书架、删书架（含子树）、整本固定、热力图/未命名/隐藏书架三个开关的持久化。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S51 · 工作台拆分第七刀：产物与预览搬进 `features/artifacts/panel.js`（工作区，未提交）

- 入口：`features/artifacts/panel.js`（新增，567 行）`useArtifactPanel(deps)`：58 个入参、8 个返回；搬入 `renderArtifact` / `trashArtifact` / `printArtifact` / `trashBook` / `trashSelected` / `newArtifactSession` / `chapterSessionId` / `openArtifact` / `retryPreview` 及 doc，共 **467 行**。`app/workbench.js` 2 860 → **2 464 行**。
- 两步做的，都有独立验证：
  - **S51a 挪调用点**：`useShelfPanel(...)` 从页面后部（原 1 730 行）挪到产物块之前——产物块用到 `saveShelfGroups`，而它现在由书架 hook 返回。挪完单独跑过一次构建 + 59 脚本（0 delta）。
  - **S51b 抬 `busy`**：块里用了 `const busy = phase === 'loading'`，它原本声明在 2 038 行——作为闭包捕获没问题，作为**入参**会在调用点读未初始化常量（TDZ）。把这一行抬到调用点之前，再切块。
- 原因：产物与预览是最后一块「不碰渲染树、只读写页面状态」的大块；`openArtifact`（86 行）与 `retryPreview`（255 行，加载失败重试与来源定位）是其中最绕的两段，收进一处后页面只剩解构。
- 契约：`/pdfdesk/artifacts*`、`/pdfdesk/page-image`、`/pdfdesk/trash-book` 的调用形状逐行照搬；`readGlobalMode` / `readBookScale` / `setCoverLibrary` / `dropBooks` 的来源不变。快照零 diff。
- 验证：构建 0（1 368.7 KB）；`node --check` 两文件 0；`check-client-modules` 0（**102 文件**；第一次跑报 3 个未声明名字 `trace` / `readBookScale` / `readGlobalMode`，补 import 后归零）；`arch-snapshot` 0；`verify-s51.mjs`（整段 467 行）→ `text identical: true`，并断言 `busy` 行确实被抬走；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`；9 条架构测试 0；`check-deps` 450 → **424**。
- 风险：产物列表、渲染 md→PDF、打开/删除产物、删书、预览重试、把产物发给会话全部经过这 8 个动词；真机手测：产物区渲染与删除、预览打不开时的重试、删书后的书架刷新。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S52 · 工作台拆分第八刀：会话导航搬进 `features/sessions/navigation.js`（工作区，未提交）

- 入口：`features/sessions/navigation.js`（新增，564 行）`useSessionNavigation(deps)`：47 个入参、20 个返回；搬入 `openBook` / `backToShelf` / `toggleChapter` / `openPdf` / `openQuestionRow` / `openFromSide` / `onClickRow` / `openSessionRow` / `openImport` / `closeImport` / `importSession` / `unlinkSession` / `startRename` / `renameInput` / `cancelRename` / `commitRename` / `resolveWorkspacePrompt` / `chooseWorkspace` / `ensureWorkspaceTarget` / `createWorkspace` / `pickWorkspace` / `resumeOrCreate` / `openGeneralSession`，共 **464 行**（439 行非空）。`app/workbench.js` 2 464 → **2 071 行**。
- 两次前置搬家：`refreshSessions`（4 行）与 `useSessionFactory(...)` 调用块（29 行）从块内抬到块前——前者是工厂的入参，后者是这 20 个动词的入参；抬完 `wb-tdz.mjs` 报 0 个「声明在块之后」的名字。
- 契约：`/pdfdesk/*` 调用形状逐行照搬；`openHostSession` / `deskOpenListeners` / `deskSessionListeners` / `pendingDesk*` 的用法不变。快照零 diff。
- 验证：构建 0（1 372.2 KB）；`node --check` 两文件 0；`check-client-modules` 0（**103 文件**）；`arch-snapshot` 0；`verify-s52.mjs`（把两处前置搬家从备份里剔掉后比非空行）→ `text identical: true`；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`；`check-deps` 424 → **403**。
- 风险：书/章/会话行的打开、右键菜单、会话行重命名、工作区选择与新建、导入会话、右栏「在工作台打开」「跳到会话」全部经过这 20 个动词；真机手测：章节行单击/双击、右键菜单动作、会话行打开与重命名、新建工作区。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S53 · 工作台拆分第九刀：拆分会话入口与会话清理搬进 `features/sessions/panel.js`（工作区，未提交）

- 入口：`features/sessions/panel.js`（新增，210 行）`useSessionPanel(deps)`：26 个入参、5 个返回；搬入 `startSplitSession` / `backToLibraries` / `readerNewSession` / `retryRename` / `purgeBlanks` / `reconciled` / `cleanupNow`，共 **146 行**。`app/workbench.js` 2 071 → **1 960 行**。
- 原因：这一族是「开一个拆分会话 → 回到书库 → 给当前章开新会话 → 清理空白会话」的收尾路径，散着最容易被改动漏掉；`purgeBlanks` / `reconciled` 只在这一族内部使用，不再对外暴露。
- 契约：`/pdfdesk/split-session*`、`workspacesService()` 的用法逐行照搬；`clearStoredSplitSession` / `splitSessionReusable` 的语义不变。快照零 diff。
- 验证：构建 0（1 373.9 KB）；`node --check` 两文件 0；`check-client-modules` 0（**104 文件**）；`arch-snapshot` 0；整段 146 行逐行相等（`text identical: true`）；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`；`check-deps` 403 → **390**。
- 风险：拆分会话的打开与复用、手动清理、空白会话回收、重命名重试；真机手测：拆分结果弹窗「打开拆分会话」、设置 → 数据 →「立即清理」。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S54 · 工作台拆分第十刀：章节摘要搬进 `features/sessions/digest.js`（工作区，未提交）

- 入口：`features/sessions/digest.js`（新增，约 120 行）`useDigest(deps)`：8 个入参、3 个返回；搬入 `generateDigest` / `closeDigest` / `copyDigest`，共 **48 行**。`app/workbench.js` 1 960 → **1 927 行**。
- 契约：`POST /pdfdesk/digest` 请求体与 `MODES` 过滤逐行照搬；快照零 diff。
- 验证：构建 0（1 374.6 KB）；`node --check` 两文件 0；`check-client-modules` 0（**105 文件**）；48 行逐行相等；**59 脚本 0 delta**；`plugin ok`；`check-deps` 390 → **389**。
- 风险：摘要生成与复制；真机手测：章节「摘要」生成与复制。
- 用户可见：无。
- **CHANGELOG 草稿**：无用户可见变化（内部重构）。

## T-20261201-S55 · 渲染拆分第一刀：对话框层搬进 `app/panes/dialogs.js`（工作区，未提交）

- 入口：`app/panes/dialogs.js`（新增，476 行）`DialogsPane(paneProps)`；搬入渲染里的两段对话框子树（`picker` … `bookmarkOpen` 共 168 行，`envPrompt` … `workspacePrompt` 共 176 行，合计 **344 行**）。`app/workbench.js` 1 927 → **1 685 行**。
- 做法（渲染拆分的第一次实践，用户 2026-12-01 拍板选 B）：页面渲染前构造一次 `const paneProps = { … }`（96 个键），对话框代码**逐字搬走**（缩进仍 8 空格，正好是 `return h('div', …,` 的参数层级），pane 顶部 `const { … } = paneProps` 让名字照旧解析；多兄弟节点用一个 `h('div', { style: { display: 'contents' } })` 包住——不生成盒子，布局与选择器不受影响。
- 契约：渲染结构与弹层顺序不变；快照零 diff（locale / 路由 / 存储键都没动）。
- 验证：构建 0（1 379.4 KB）；`node --check` 三文件 0；`check-client-modules` 0（**106 文件**；第一次报 33 个未声明名字，补 10 行 import 后归零）；`arch-snapshot` 0；`verify-s55.mjs` → 344 行 `text identical: true`；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`（22×react）；`check-deps` 389 → **380**。
- 风险：**这是第一刀会改变渲染树形状的搬家**（多包一层 `display: contents` 的 div）。沙箱只能证明构建与脚本；真机必须逐一看：设置、会话选择器、打印、摘要、热力图、书签名/选择、环境提示、翻译确认、拆分对话框与结果、导入向导、大文件二次确认、工作区提示的**位置与层级**。
- 用户可见：无（结构等价；若某个弹层用了 `.md-root > *` 选择器，实际会受影响——手测重点）。

## T-20261201-S56 · 渲染拆分第二、三刀：书架页与阅读器搬进 `app/panes/{shelf,reader}.js`（工作区，未提交）

- 入口：`app/panes/shelf.js`（新增）`ShelfPane` 搬入书架页 126 行；`app/panes/reader.js`（新增）`ReaderPane` 搬入阅读器面板 57 行。页面渲染只剩：`h('style')`、两个文件 input、`h(ShelfPane, paneProps)`、`h(DialogsPane, paneProps)`、`h(ReaderPane, paneProps)`。`app/workbench.js` 1 685 → **1 558 行**（其中 `paneProps` 增补 52 个键）。
- 做法：与 S55 相同（`paneProps` + `display: contents` 包裹 + 逐字搬）。两块各自的 `paneProps` 键由 `wb-scope.mjs` 量出，页面上的 `paneProps` 对象按并集补齐。
- 契约：渲染结构不变；快照零 diff。
- 验证：构建 0（1 382.8 KB）；`node --check` 三文件 0；`check-client-modules` 0（**108 文件**；补 `TransientHint` import 后归零）；`arch-snapshot` 0；`verify-s56.mjs` → 126 / 57 行都 `identical true`；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`（24×react）；`check-deps` 380 → **378**。
- 风险：书架页与阅读器整块换成了子组件；真机手测必须覆盖：书架首页/书库页/自定义书架、拖拽与右键菜单、封面与热力卡、右栏预览、阅读器打开与关闭、阅读器内全部工具条与叠加层。
- 用户可见：无。

## T-20261201-S57 · 工作台拆分第十一刀：页面状态收进容器 hook `app/use-workbench.js`（工作区，未提交）

- 入口：`app/use-workbench.js`（新增，约 1 500 行）`useWorkbench()`：把 `WorkbenchPage` 的**整个函数体**（1 443 行：全部 `useState` / `useRef` / 派生值、六个 hook 的调用与装配、`paneProps` 对象）逐字搬进去；`app/workbench.js` 只剩 **65 行**（7 行 import + `noop` + `WorkbenchPage` 渲染三件 + `WorkbenchRoot` + 导出）。
- 做法：函数体在页面里是 6 空格缩进，容器函数声明在 4 空格 → **搬过去缩进完全不变**，因此仍是逐行一致的搬家；渲染只需 7 个名字（`paneProps` / `rootRef` / `preview` / 两个文件 input 与两个处理函数），容器按这 7 个返回；`SAVE_DELAY_MS` / `NOTICE_MS` 随体搬走，页面用 `import + export` 重新导出，对外接口不变。
- 契约：页面渲染形状、`paneProps` 的键、对外导出（`noop` / `NOTICE_MS` / `SAVE_DELAY_MS` / `WorkbenchPage` / `WorkbenchRoot`）都不变；快照零 diff。
- 验证：构建 0（1 383.2 KB）；`node --check` 两文件 0；`check-client-modules` 0（**109 文件**）；`arch-snapshot` 0；`verify-s57.mjs` → 1 443 行 `identical: true`；**59 脚本 0 delta**；`host-test` 134 行一致；`plugin ok`；9 条架构测试 0；`check-keys` 0；`check-deps` 声明 378 → **7**（页面只剩 7 个声明）。
- 顺手做的清理：页面里 171 个只有容器在用的 import 名称被剪掉（`prune-s57.mjs`，按"名字是否还出现在页面正文"判断）。
- 风险：**这是最大的一次结构变化**——整页状态进了一个 hook；React 的 hook 顺序与原来完全一致（同一段代码、同一位置调用），但真机要重点看：整页首屏、书架/阅读器/对话框三条链路各点一遍。
- 用户可见：无。

## T-20261201-S57-FIX · 渲染 pane 漏了页面级名字，面板整页报 `body is not defined`（工作区，未提交）

- 现象：用户重启后打开「PDF 阅读」面板，整页报 `body is not defined`（同类还有 `bookWizard`）。
- 根因：pane 是「整段渲染子树逐字搬 + 顶部 `const { … } = paneProps` 解构」来的，**解构名单是从副本里扫出来的，漏了名字不会在构建期报错**：
  - `ShelfPane` 用 `body`（容器里 `let body` 装书架正文节点）但没解构它 → 书架一渲染就 ReferenceError；
  - `DialogsPane` 用 `bookWizard`（导入向导的状态）没解构 → 向导一出现就崩；
  - `DialogsPane` 的「环境提示 → 打开设置」回调用 `setEnvPrompt` 也没解构 → 点击才炸。
  - `check-client-modules` 抓不到这一类：这些名字不是任何模块的顶层声明，扫描器没有可对照的所有者。
- 修：两处解构名单补 `body` / `bookWizard` / `setEnvPrompt`，`paneProps` 同步补三个键（`bind-pane.mjs`）。
- 新增守门：`test/panes-render.test.mjs` —— 用假 `react` 把三个 pane 各调用一次（dummy props），任何未绑定名字会抛 `ReferenceError`；另有一条负向对照（故意不给绑定必须抛）。
- 验证：构建 0（1 383.2 KB）；`check-client-modules` 0（109 文件）；快照零 diff；`test/panes-render.test.mjs` → `PANES RENDER OK`（7 条）；`render-probe.mjs` 三个 pane 均 `ok`；**59 脚本 0 delta**；`host-test` 134 行一致；装载探针 `plugin ok`。
- 未覆盖：假 react 的渲染只走「首屏那一支」，**回调里的漏绑定**只能靠静态名单比对（`pane-binds.mjs`）与手测；已知剩余报告项（`key` / `groups` / `target` / `bookId` / `code` / `paneProps`）都是对象键或形参，已人工核对。

## T-20261201-T1 · `pdf_text` / `pdf_find` 的 `applies` 没挂到工具定义上：插件一启用，整步 `TOOL_ACTIVATION_FAILED`（工作区，未提交）

- 现象：用户启用「PDF 阅读」后，任意会话本轮运行失败，报 `cannot resolve availability of tool "pdf_text": tool.applies is not a function`，错误码 `TOOL_ACTIVATION_FAILED`；用户已临时把插件从 profile 的 `dsh.profile.bundles` 移除止损。
- 根因：`index.js` 按 `TOOLS` 登记表统一注册五个工具，传的是 `when: async context => tool.applies(context.agent.id)`。DSH 的 `tools.resolve()` 每步对**每个可见工具** `await registration.when(context)`，任何一次抛出就变成 `ToolActivationError`，于是在模型还没开始前整步失败。`createTextTools()` 返回的是 `{ text, find, applies }`——谓词挂在**外层包装对象**上，`textTools.text.applies` 与 `textTools.find.applies` 都是 `undefined`；`pdf_page` / `article_pdf` / `concept_mark` 的 `applies` 都写在工具定义里，所以只有这两个坏。`pdf_find` 同因，只是遍历时排在 `pdf_text` 后面，没轮到就整步失败了。
- 不是 1.6.1 的回归：这五个 Agent 工具是 Phase 4（未提交）新加的，`HEAD`（1.6.1）里根本不存在，接线是第一次被真跑。
- 入口：`src/host/text-tool.js:269-277`（谓词提成 `const applies`）、`:382-391`（`text` / `find` 两个工具定义各自带 `applies`，外层返回值保留同一函数给一次建两个工具的调用方）。
- 契约：工具名、参数与输出 schema、注册顺序、`when` 的接线方式都不变；没有新增或改动路由、事件名、存储键、locale、`package.json`。快照零 diff。
- 验证：
  - 复现：`.dsh-scratch/repro-tool-applies.mjs` 修前打印 `pdf_text.applies: undefined` / `pdf_find.applies: undefined`，两个 `resolve` 都抛 `tool.applies is not a function`；修后两者均为 `function`，`resolve -> false`（假 chapters 里该会话不是章节会话）。
  - `node --check index.js` 与 `src/host/**` 全部 → 0；`test/tools.test.mjs` → 0（13 条，新增 3 条：两个工具各自带谓词、谓词按会话作答且不是「恒真」）。
  - `arch-snapshot` → 0（快照零 diff）；`check-routes` → 0；9 条架构测试全 0；**59 脚本 0 delta**（31.1 s）；`host-test` 134 行逐行一致；`check-keys` / `check-deps` / `check-docs` / `change-record-test` → 0。
- 风险：`applies` 只回答「这个会话是否挂在某一章」，真实可见性仍取决于章节定位能否读到 pending / 会话书名；仓库内目前只有 `test/tools.test.mjs` 的三条新断言守着「谓词必须挂在工具定义上」这一条，其余四个工具将来同类漏挂仍无静态守卫。真机要补：在章节会话里实际调一次 `pdf_text` 与 `pdf_find`，以及扫描件（无文字层）时是否提示改用 `pdf_page`。
- 用户可见：插件可以重新启用；阅读器会话里的 `pdf_text` / `pdf_find` 恢复可用（此前只要启用插件，会话每一步都失败）。
- **CHANGELOG 草稿**：修好了「PDF 阅读」插件启用后会话一开始就失败的问题——取文字层和按词查找这两个工具没有正确声明自己的可用条件。

## T-20261201-S57-FIX2 · 域 hook 的 `deps` 漏了页面级名字：整页 `book is not defined`（工作区，未提交）

- 现象：重启后打开「PDF 阅读」面板，整页崩，错误边界/控制台是 `ReferenceError: book is not defined`。
- 根因：S45–S52 把逻辑搬进域 hook 时，**入参名单是静态扫描得出的**，漏掉的名字不会在构建期报错：
  - `useArtifactPanel` 的 deps 里没有 `book`（渲染与 handler 都用到）；
  - `useSessionNavigation` 的 deps 里没有 `refreshSessions` 与 `createSession` / `findCurrentSession` / `nextContinuation` / `openPdfInSession` / `seedExistingSession`（S52 把这两块前置代码抬回了页面，hook 的入参表却没跟着补）。
  - 这些名字**都不是任何模块的顶层声明**，`check-client-modules` 没有可对照的所有者；构建、59 脚本、装载探针都只「加载不渲染」，所以全绿也照样运行期崩。
- 复现：`.dsh-scratch/probe/deep-render.mjs` —— 临时把 `node_modules/react` 换成一个「`createElement` 会真的调用函数组件」的假 React，再调 `WorkbenchPage()`；栈直接指到 `src/client/features/artifacts/panel.js:302`（`book`），修完依次指到 `features/sessions/navigation.js:286`（`refreshSessions`）等。跑完自动还原 react（失败时用 `--restore`）。
- 修：`book` 补进 `useArtifactPanel`；上述 6 个名字补进 `useSessionNavigation`。`.dsh-scratch/bind-hook.mjs` 同时改「模块的 deps 解构」与「`use-workbench.js` 的调用对象」；`.dsh-scratch/fix-free-loop.ps1` 可自动循环到 `WorkbenchPage: ok`。
- 验证：`deep-render.mjs` → `WorkbenchPage: ok`；构建 0（1 382.8 KB）；`check-client-modules` 0（109 文件）；`arch-snapshot` 0（零 diff）；`test/panes-render.test.mjs` → `PANES RENDER OK`；9 条架构测试 0；**59 脚本 0 delta**；`plugin ok`。
- 未覆盖：**handler 路径**（deep probe 只跑首屏那一支）；静态扫尾 `.dsh-scratch/hook-binds.mjs` 只剩工具假阳性（`error` 是 catch 形参、`paneProps` 是形参、数组解构未识别）。真机要按各 hook 的按钮点一遍。
- 教训：**搬进 hook / pane 的刀，收尾必须跑 deep-render**；只跑构建 + 59 脚本抓不到这类崩。

## T-20261201-S57-FIX3 · 两个漏名字：`pdfAssetUrls` 没 import、`openBook` 没返回（工作区，未提交）

- 现象：用户重启后分别看到 —— 打开 PDF 时 `pdfAssetUrls is not defined`；书库页 `openBook is not defined`。
- 根因：
  - `features/reader/panel.js` 从 `shared/pdfjs.js` 只 import 了 `loadPdfjs`，加载文档时却用了 `pdfAssetUrls()`（S46 搬家时的 import 名单漏了一个）；
  - `useSessionNavigation` 内部声明了 `openBook`，但**没有放进返回对象**；页面在 `body = h(LibrariesPage, { onOpen: openBook, … })` 处直接引用它（S52 的返回名单少了一个）。
  - 同族问题：搬家时「import 名单 / 返回名单」与「实际使用」不一致，构建期都不报错。
- 修：`panel.js` 的 import 补 `pdfAssetUrls`；`navigation.js` 的 return 补 `openBook`。
- 验证：`node --check` 两文件 0；`check-client-modules` 0（109 文件）；构建 0（1 382.9 KB）；新增 `.dsh-scratch/probe/call-handlers.mjs` —— 用假 React 建出页面状态后**逐个调用 paneProps 里的 74 个函数**，`ReferenceErrors: 0`；`deep-render` 仍 `WorkbenchPage: ok`。
- 未覆盖：handler 内部**深层分支**（探针只调用一次、用 dummy 参数），真机仍需按实际按钮点。
- 教训：搬家后除了「渲染能过」，还要「**返回值/import 覆盖所有被引用名字**」——现在有两件探针（deep-render 管渲染、call-handlers 管入口）兜底。

## T-20261201-S57-FIX4 · 进书库仍崩 `openBook is not defined`：FIX3 只补了 hook 的返回名单，页面没解构（工作区，未提交）

- 现象：用户重启后点进书库（书架页）仍整页报 `ReferenceError: openBook is not defined`；FIX3 已宣称修过。
- 根因：FIX3 在 `features/sessions/navigation.js` 的 `return` 里补了 `openBook`，但 `app/use-workbench.js` 解构 `useSessionNavigation({…})` 返回值的名单里没有它。书架分支 `body = h(Shelf, { …, onOpen: openBook, … })` 在对象字面量求值时就抛错，所以是「一进书架就崩」，不是点某张卡才崩。
- 为什么上次「验证通过」：`deep-render.mjs` 只渲染首屏（`catalog`/`work` 仍是 null，落到加载态），永远走不到 `book === null` 的书架分支；`call-handlers.mjs` 只遍历 `paneProps` 里的 handler，不含页面主体里的自由变量；构建、`check-client-modules`、59 脚本、`load-client` 都只「加载/浅渲染」，同样看不见。
- 修：`app/use-workbench.js:842` 在 `useSessionNavigation` 的解构里补 `openBook`（一行，无其他改动）；`client.js` 重建为 1 382.9 KB。
- 守门（仓库外）：新增 `.dsh-scratch/hook-returns.mjs` —— 对 10 个域 hook 抽取末尾 `return { … }` 名单，与页面对应 `const { … } = useXxx(` 的解构名单比对，只报「hook 返回了、页面没解构、但页面确实引用了」的名字；修前输出 `navigation.js → useSessionNavigation: … openBook`，修后 `all used hook returns are destructured`。
- 验证：`node --check client.js` / `index.js` → 0；`check-client-modules` → 109 文件 0；`check-imports` → 186 模块 629 边无环；`arch-snapshot` → 98 路由零 diff；`check-routes` → 0；`test/imports.test.mjs`、`test/panes-render.test.mjs`、`test/client-build.test.mjs`（16 条）、`test/client-modules.test.mjs`（9 条）→ 0；`deep-render` → `WorkbenchPage: ok`；`call-handlers` → 74 个 handler、0 ReferenceError；`load-client` → `plugin ok`；`check-keys` / `check-deps` → 0；**59 脚本 0 delta**（32.4 s）。
- 风险 / 未覆盖：`deep-render` 仍只覆盖首屏，书架 / 书页 / 阅读器分支不在它的路径里；`use-workbench.js` 里同类「页面级自由变量」目前只有仓库外脚本能发现，是否把它做成仓库内静态守卫（新增 1 脚本 + 1 测试，触及 3 个文件）待用户拍板。真机要验：重启后进书库、点书进章节页、进阅读器、开设置。
- 用户可见：修好了「一打开书库就整页报 `openBook is not defined`、进不去书架」。
- **CHANGELOG 草稿**：修好了打开书库时整页报错、进不去书架的问题。

## T-20261201-T4 · 新增工作台绑定静态守卫：`scripts/check-hook-bindings.mjs` + `test/hook-bindings.test.mjs`（工作区，未提交）

- 背景：S57 搬家后同一类崩已出现两次（`book` / `openBook`）——域 hook 返回了某个名字、页面仍在读它、解构名单却漏了。构建、`node --check`、`check-client-modules`（只看跨文件）、`deep-render`（只渲染首屏）、59 脚本全部是绿的，只有真机点到那个分支才炸。用户拍板把它做成仓库内守卫。
- 入口：
  - `scripts/check-hook-bindings.mjs`：`pageBindings()`（页面里所有 `const { … } = useXxx(`）、`importMap()`（相对 import → 绝对路径）、`hookReturnNames()`（末尾 `return { … }` 的括号配对解析）、`checkHookBindings()`。两种 finding：`missing-binding`（hook 返回、页面读、没解构＝会崩）、`stale-binding`（页面解构了、hook 不再返回＝静默 `undefined`）。
  - `test/hook-bindings.test.mjs`：21 条断言。除真实树「0 findings」外，固定 10 个域 hook 名单并断言每个都能解析到 `export function`（防止解析器静默跳过全部而「假绿」——写这条时正好抓到一次：源码顶层缩进 4 空格，`^export` 一条都没匹配上），并回放历史回归（删掉 `openBook,` 后必须报 1 条 `missing-binding`）。
  - `AGENTS.md` §4：架构测试清单六条 → 七条，加入 `node test\hook-bindings.test.mjs`。
- 范围刻意收窄：只检查页面从**相对路径 import** 且目标文件有 `export function <hook>` 的解构（即 10 个 `features/*` 域 hook），所以 `{ t } = useT()` 这类工具解构不会被误报；返回对象含 `...spread` 时标记 dynamic 并跳过 stale 检查；属性读取（`item.beta`）、对象键（`{ beta: 1 }`）、三元值均已排除。
- 契约：零运行时改动；`src/`、`client.js`、路由、locale、存储键、`package.json` 全部未动。
- 验证：`node scripts\check-hook-bindings.mjs` → 0（`10 hooks, 95 names`）；`node test\hook-bindings.test.mjs` → 21 checks 全过；`node --check` 两文件 → 0；七条架构测试全 0；`node scripts\check-client-modules.mjs` → 0（109 文件）；`check-imports` → 0；`arch-snapshot` → 0；`check-routes` → 0；`test/client-build.test.mjs` → 16 条 0；**59 脚本 0 delta**。
- 风险 / 未覆盖：解析是「文本 + 括号配对」而非真 AST——hook 若把 return 对象挪到嵌套结构里、或返回集含 spread，守卫会降级为跳过；`pageBindings` 只认 `const { … } = useXxx(` 这一形态（重命名 `a: b` 已按绑定名处理，数组解构不认）；它只保证「名字有绑定」，不保证 handler 深层分支不报别的错，真机手测仍是最终验收。**panes 的 `paneProps` 表面仍未静态对齐**（本单元只守 hook，S57-FIX1 的 `body` / `bookWizard` 那类缺口没有新守卫；`panes-render.test.mjs` 用的是 dummy props，只能证明「不抛 TypeError」）。
- 用户可见：无（开发期守门）。
- **CHANGELOG 草稿**：无用户可见变化。

## T-20261201-T5 · 守卫扩展：`paneProps` 表面与 pane 的页面级自由变量（工作区，未提交）

- 背景：T4 只守 page → hook。page → pane 还有两条同类边：① pane 解构了 `paneProps` 没有的键（pane 拿到 `undefined`，不会抛）；② pane 直接读页面级名字（S57-FIX1 的 `body` / `bookWizard` / `setEnvPrompt`，渲染即 `ReferenceError`，而 `panes-render.test.mjs` 的 dummy props 也救不了——它只证明「不抛 TypeError」）。
- 入口（同一脚本 / 测试，不新增门禁条目）：`scripts/check-hook-bindings.mjs` 新增 `panePropsKeys()`（页面 `paneProps` 对象字面量的键）、`paneBindings()`（pane 的 `const { … } = paneProps`）、`checkPaneBindings()`；新 finding：`missing-prop`、`free-page-name`、`missing-pane-props`。CLI 汇总变成 `workbench bindings ok (10 hooks, 95 names; 3 panes, 151 props)`。
- 判定口径：`free-page-name` 只报「pane 读了、页面确实声明或 import 了这个名字、pane 自己没绑定」的三重条件，所以 pane 的局部变量与第三方名字不会误报；`paneProps` 含 `...spread` 时跳过 `missing-prop`（键集不可知）；属性读取（`item.body`）、对象键（`{ body: 1 }`）排除。没有解构的 pane 也会被扫——这正是 FIX1 的形态（写测试时先抓到 `if (!binding.found) continue` 把整块跳过，已删）。
- 测试：21 → **31 条**。新增：真实三 pane 0 findings、props 表面 >120 键、synthetic 缺键 / 自由页面名 / 属性读取与对象键 / spread 抑制，以及回放 S57-FIX1（删掉 shelf 的 `body,` 必须报 1 条 `free-page-name`）。
- 契约：零运行时改动；`src/`、`client.js`、路由、locale、存储键、`package.json` 未动；`AGENTS.md` 已有的第七条目注释补上 pane 表述。
- 验证：`node scripts\check-hook-bindings.mjs` → 0（`10 hooks, 95 names; 3 panes, 151 props`）；`node test\hook-bindings.test.mjs` → 31 checks 全过；13 个仓库测试全 0；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0；**59 脚本 0 delta**；`client.js` 未变，`test/client-build.test.mjs` 的 sha 仍过。
- 风险 / 未覆盖：仍是文本扫描——正则字面量里的单词、解构形参（`function f({ a })`）理论上可能误报（当前树没有）；`pageNames` 取的是页面**任意作用域**的声明，同名局部变量会让 pane 的误用漏报；它只保证「名字有来源」，不保证 handler 深层逻辑正确，真机手测仍是最终验收。
- 用户可见：无（开发期守门）。
- **CHANGELOG 草稿**：无用户可见变化。

## T-20261201-T6 · `figure_render` 门控：只在书库章节会话可见（工作区，未提交）

- 用户拍板口径 A：**凡是工作台从某一章开出来的会话都可见**；本会话、代码会话等普通会话不可见（DEC-0020）。
- 为什么不用 workflow：`when` 只拿到 `{ agent: { id }, modelSelection, signal }`；数学 workflow 是浏览器 `localStorage` 的开关，宿主看不到。宿主可见的稳定标记是工作台把章节会话重命名成 `[<书> cNN] <mode>`（与 `src/host/page-tool.js` 的 `CHAPTER_TITLE` 同一约定）；抽查 `~/.dsh/sessions` 里 20 条带 ` c` 的标题，16 条形如 `[Serre表示论 c01] 答疑` / `[袁荣常微分方程 c05] 习题`，四种类型（会话/提取/答疑/习题）都带这个前缀（`create.js:474` 统一拼 `[${book.id} ${code}] ${TITLE_MODE[mode]}`）。
- 入口：`packages/math-figure/index.js` 新增 `CHAPTER_TITLE` + `createVisibility(ctx)`；`apply()` 的 `when` 从 `async () => true` 改成 `visible(context?.agent)`。正命中按 sessionId 永久缓存；**不缓存否定**（新会话在首轮 `turn/start` 才由 pending 记录重命名，缓存 no 会把它挡在门外；`readTitle` 是 live-preferred 读，重复问很便宜）；任何异常返回 `false` 而不是 reject（T1 的教训：`when` 抛错整步 `TOOL_ACTIVATION_FAILED`）。
- 契约：`figure_render` 的 schema、参数、输出不变；PDF 插件、DSH 配置、`client.js` 均未动；math-figure 仍是独立 bundle（`inject: ['tools','pdfdesk']`）。
- 验证：新增 `test/figure-visibility.test.mjs` → 16 checks 全过（四种章节类型可见；普通会话 / 无标题 / 标题不带章号 / 标题服务抛错 / 无 `sessionQuery` / 无 agent id 全部 false；正命中只读一次标题；否定不缓存，标题后来出现可转 true）。`node --check packages/math-figure/index.js` → 0；14 个仓库测试全 0；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0。
- 风险 / 未覆盖：① **新会话第一轮可能看不到工具**——重命名挂在 `turn/start` 的异步回调上，`when` 与它存在竞态；否定不缓存，后续步/轮会恢复。② 纯文本匹配：用户手动把章节会话改名为自由格式后工具会消失。③ 口径 A 的取舍：普通会话即使处在数学 workflow 里也看不到（要“精确到 workflow”需把开关写进宿主，见 T4 讨论里的方案 C）。真机要验：重启后新建一个答疑会话，第一轮问“画个图”看 `figure_render` 是否出现；再在普通会话确认它不在工具列表里。
- 用户可见：`figure_render` 只在书库章节会话里出现，普通会话不再被它打扰。
- **CHANGELOG 草稿**：数学配图工具现在只在读书会话里出现；普通对话、代码会话的工具列表不再多出它。

## T-20261201-T7 · `figure_render` 新增 `polar` / `parametric` 两类曲线（工作区，未提交）

- 用户要求（§7.2）：给配图工具补极坐标 `r = f(θ)` 与参数曲线 `(x(t), y(t))`，含 spec 校验、渲染、工具文案与类型登记表的双向一致。
- 入口：
  - `packages/math-figure/src/expr.js`：`compileExpression(source, variables)` 按类型限定可用变量（`plot` 只认 `x`；`polar` 认 `t`/`theta`；`parametric` 只认 `t`），报错点名可用变量。原有「不认识的函数」文案改为「不认识的名称」（`x` 在 polar 里是名称不是函数）。
  - `packages/math-figure/src/spec.js`：新增 `polarSpec` / `parametricSpec`；抽出 `expressionAt` / `samplesAt` / `gridAt` / `colorAt`，`plotSpec` 改用同一套（`plot` 的校验行为与报错不变）。默认 `theta`/`t` = 0–2π，`x`/`y` 可选显式窗口，1–4 条曲线，样本 200–4000（默认 720），未知字段照旧拒绝。
  - `packages/math-figure/src/plot.js`：把坐标框/刻度/图例/轴名抽成 `framePrefix` / `legendBody` / `axisNames` / `boxOf`，**`plot` 的输出逐字节不变**（见下）；新增 `renderPolar` / `renderParametric`，共用自动取窗（2–98% 分位 + 8% 边距）、`equalize`（两边都自动时保持横纵同比例，圆是圆）与 Liang–Barsky 线段裁剪（`clipPolyline`，越界部分裁到边框而不是整条丢掉）。
  - `src/types.js`：登记 `polar`（极坐标图象）与 `parametric`（参数曲线），工具描述/`FIGURE_TYPE_UNION` 自动跟随；`FALLBACK_FIGURE_TYPE` 固定回 `plot`（原来取最后一行，加类型后会变成 parametric）。
  - `index.js`：spec 参数说明补两类字段；`skills/math-figure/SKILL.md` 与 `docs/DETAIL.md` 补速查与限制；samples 增加 `polar-cardioid.json`、`parametric-lissajous.json`。
- 契约：只**扩展** `figure_render` 的 spec 接受面；`geometry` / `diagram` / `plot` 的 schema、输出、缓存键不变（`RENDERER_VERSION` 未动，旧图继续命中缓存）。没有改路由、存储、locale、`package.json`。
- 验证：
  - **渲染不变**：`.dsh-scratch/plot-fingerprint.mjs before|after` —— 3 个 `plot` 样例的 SVG 长度与 sha256 逐字节一致（25985 / 26086 / 25041 B）。
  - 新增 `test/figure-plot.test.mjs` → 28 checks 全过：默认参数区间、变量白名单、拒绝用例、圆在 460×340 上 1:1、整圈闭合、显式窗口按轴缩放（197×144 px）、越界裁剪不丢线、样式/颜色/图例、退化曲线不崩。
  - `test/figure-types.test.mjs` → 29 checks（五类双向一致，registry ↔ spec.js ↔ 工具描述）。
  - 15 个仓库测试全 0；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0；**59 脚本 0 delta**。
  - 真机核对：用 Typst 把 5 张曲线图栅格化后目视（`.dsh-scratch/curve-out/`）——圆、心脏线、三叶玫瑰、李萨如、心形线形状与坐标刻度正确；`math-figure-render-test.mjs` 改为按登记表派发后 12 个样例 + 13 条拒绝全过。
- 风险 / 未覆盖：自动取窗用分位数，极端尖峰可能被裁掉（与 `plot` 同一套策略）；参数曲线若相邻两个采样点都在框外、中间穿过窗口，可能漏画一小段（720 采样下概率低）；`theta`/`t` 默认一整圈，画多圈要显式给更大区间；裁剪只做线段级，不重采样。
- 用户可见：可以让模型画极坐标曲线（心脏线、玫瑰线）与参数曲线（李萨如、心形线）。
- **CHANGELOG 草稿**：数学配图新增两类图——极坐标曲线 `r=f(θ)` 与参数曲线 `(x(t), y(t))`，心脏线、玫瑰线、李萨如这类形状现在能直接画出来。

## T-20261201-T8 · 空书库现在能打开；导入后的书一键可见（工作区，未提交）

- 用户反馈：「空书库不能打开」，要求允许打开并保证导入功能。
- 根因：`src/client/features/artifacts/panel.js` 的 bootstrap 视图判定里有一行 `const emptyLibrary = books.length === 0`，命中就把 `nextView` 强制成 `'libraries'`。于是新建或清空的库点进去只会弹回书库列表，**书架的「导入 PDF」入口根本到不了**。不是 `loadCatalog` 的问题：用空目录（没有 `分片`/`整本`）实测返回 `books:0, problem:null`、warnings 只提示「没有分片目录」，`scanWholeBooks` 把库根本身算作可读。
- 修：
  - 把判定抽成纯函数 `viewAfterBootstrap({ forced, hasLibrary, known, stored, work })`（`panel.js` 导出）：**只有没有活动书库**才回书库列表；空书库按 forced / 上次保存的视图 / 内存视图正常进书架。视图为 `book` 但书已不存在时仍回退 `shelf`。
  - `src/client/features/shelf/shelf.js`：书架「只有未识别书籍、当前被隐藏」的空态不再只有一句话，加了「整本书 (n)」「未按命名拆分 (n)」两个按钮（复用既有 `onToggleWhole` / `onToggleLoose` 与既有文案，**没有新增 locale 键**）。这样导入落到 `整本\` 后，即使把「现在拆分吗」对话框关掉，书也能一键看到。
- 导入链路验证：新脚本 `.dsh-scratch/empty-import.mjs` 用真实 PDF（`samples/test/serre_c01_p2-3.pdf`）调 `importSingle` 到**还没有 `整本\` 目录的空库** → 自动 `mkdir`、文件落盘、`report.imported=1`。前端空书架的导入按钮由 `importTile` 渲染（`onImportPdf` → 隐藏的 file input），不依赖 workspace target。
- 测试：新增 `test/bootstrap-view.test.mjs` 10 条（空库 forced shelf → shelf、无库 → libraries、内存/存储视图优先级、书不存在回退）；16 个仓库测试全 0；构建 0（1 384.2 KB）；`test/client-build.test.mjs` 16 条 0；`deep-render` / `call-handlers` / `load-client` 0；`check-client-modules`、`check-imports`、`arch-snapshot`、`check-routes` 全 0。
- 风险 / 未覆盖：空库首次打开从「书库列表」改成「空书架」（回列表走面包屑），这是有意的行为变化；活动书库目录被删/不可读时现在落到错误页（带重试）而不是自动回列表；`panes-render` 的 dummy props 覆盖不到「只有隐藏书」这个新分支，靠人工手测。真机要验：新建空文件夹 → 加为书库 → 进入 → 导入一个 PDF → 看到「整本书」提示与一键显示 → 走拆分。
- 用户可见：空书库能打开并直接导入；导入后的书不再「导入完什么都没变」。
- **CHANGELOG 草稿**：修好了空书库点不进去的问题——现在可以进入空书库直接导入 PDF；导入后的整本书在书架上有一键显示的按钮。

## T-20261201-T9 · 通用会话也带本章附件（「附件没进提示词」的真正原因）（工作区，未提交）

- 用户反馈（§6.6 的遗留项）：给某章加附件后新建会话，输入框草稿里没有附件块。
- 根因：**不是** seed 取不到列表，也**不是** `beginPrefill` 覆盖草稿——T-20261130-I 有意把通用会话排除在外：`seedExistingSession` 里写死 `const attachments = mode === GENERAL_MODE ? [] : await loadChapterAttachmentPaths(...)`，`createSession` 的 `GENERAL_MODE` 分支只拼地址段。而「会话」是默认类型，从默认入口新建就表现为「附件没进提示词」。旧记录 §五 也写着「通用会话不注入附件——如果用户想要…需要另开单元」。
- 修：
  - `src/client/features/questions/inject.js`：抽出并导出 `attachmentsSeed(attachments)`（首行「附件（本章已有，直接打开；图片用 read_image，其它文件用 read）：」+ 最多 12 条 `- 名称：绝对路径`），`sessionSeedText` 复用它。
  - `src/client/features/sessions/create.js`：`createSession` 与 `seedExistingSession` 的通用分支都先 `loadChapterAttachmentPaths` 再把 `attachmentsSeed(...)` 插进草稿；**不再按 mode 过滤附件**（概念画像仍只给非通用类型）。非通用类型的 seed 输出不变。
- 契约：只改 seed 文本（通用会话在有附件时多一段）；`/pdfdesk/attachments`、存储、locale、按钮、路由均未动。
- 测试：新增 `test/seed-attachments.test.mjs` 7 条（空/非数组 → ''、首行、名称+绝对路径、12 条上限、`sessionSeedText` 带块、两个草稿构造器都调用、旧的 `mode === GENERAL_MODE ? []` 分支消失）。17 个仓库测试全 0；构建 0（1 384.6 KB）；`test/client-build.test.mjs` 16 条 0；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0；仓库外 `seed-attachments-test.mjs` 按新语义更新后 8 条 0（它原来断言「通用会话保持裸」，已改）。
- 风险 / 未覆盖：通用会话的 seed 多几行（有附件时）；附件在会话创建后被删除/改名时旧路径失效（T-20261130-I 的既有风险不变）；`read_image` 提示对所有类型一致。真机要验：给一章加一个图片附件 → 新建「会话」→ 草稿里出现附件块 → 问「附件里那道题」看模型能否直接打开。
- 用户可见：默认「会话」也能直接看到本章附件，模型不再反问附件在哪。
- **CHANGELOG 草稿**：给某一章加过附件后，新建任何类型的会话（包括默认的「会话」）都会在提示词里带上附件地址，模型不再反问附件在哪。

## T-20261201-T10 · 空书架的导入入口改成既有「+ 导入 PDF」卡片（工作区，未提交）

- 用户要求：导入 PDF 用书架里已有的那种卡片，不要同一个功能长两样。
- 改动：`src/client/features/shelf/shelf.js` 把网格末尾的导入卡抽成 `importCard(key)`；空书架态（`empty`）不再渲染普通 `md-btn` 按钮，改为 `md-empty-cards` 容器里的同一张 `md-card md-card-add`（`+` 虚线封面 + 标题/说明）；网格末尾继续用同一函数。`src/client/app/theme.js` 加 `.md-empty-cards`（居中，上间距 14px）与卡片宽 180px 两条样式。
- 契约：DOM 只多一个 `.md-empty-cards` 容器类，卡片本身复用既有类名；文案、locale 键、事件、`paneProps` 均未变。
- 测试：新增 `test/empty-shelf.test.mjs` 8 条，用 `react-dom/server` **真渲染**：空书架有 `md-empty-cards`/`md-card-add` 与「导入 PDF」文案；没有 `onImportPdf` 时不渲染卡；只有隐藏书时出现「整本书 (1)」按钮；正常书架网格末尾仍有导入卡。18 个仓库测试全 0；构建 0（1 384.6 KB）；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0；`deep-render` / `call-handlers` / `load-client` 0。
- 风险：空态卡片宽度固定 180px（窄屏仍居中）；`.md-empty-cards` 是新增类名，主题里只有两条规则；测试用 `react-dom/server` 真渲染（本地 dev `node_modules` 已有；缺它该测试会 SKIP 而不是报红）；真机看一次空书库的观感即可。
- 用户可见：空书库的导入入口与书架里的「+ 导入 PDF」现在是同一张卡。
- **CHANGELOG 草稿**：无独立条目（并入 T8「空书库可以打开并导入」）。

## T-20261201-T11 · 「隐藏所选」是空操作：`idSet` 只认数组，页面传的是 Set（工作区，未提交）

- 用户反馈：只有一本书时「隐藏所选」没有用。
- 根因：`src/client/features/shelf/actions.js` 里的 `idSet(ids)` 只处理 `Array.isArray(ids)`，其它输入一律当空集合；而 `src/client/features/shelf/panel.js` 有三处把选中集合（`Set`）直接传进去：
  - `hideBooks(shelfGroups, selected)` ——「隐藏所选」
  - `showBooks(shelfGroups, selected)` ——「取消隐藏」
  - `unfiledBooks(shelfGroups, group, selected)` ——「移出书架」
  于是这三个动作都是空操作（请求照样发、界面照样清选择，但文档没变）。同一面板其它动作都写成 `[...selected]`，所以只有这三处坏；与书数无关，单本书库最容易发现。
- 修：`idSet` 接受任意 iterable（`Set` / 数组；单个字符串按一个 id 处理），仍做去重与空串过滤；**不改调用方**，保持单一写入口。
- 测试：`test/shelf-actions.test.mjs` 新增 3 条 Set 选择断言（hide / show / unfile → 26 条）；修前这三条必红，修后全过。
- 验证：18 个仓库测试全 0；构建 0（1 384.7 KB）；`check-client-modules` / `check-imports` / `arch-snapshot` / `check-routes` 全 0；`deep-render` / `call-handlers` / `load-client` 0；59 脚本 0 delta。
- 风险 / 未覆盖：`idSet` 现在把单个字符串当成一个 id（以前静默忽略），方向更安全；真机要验：① 单本书库选中→「隐藏所选」→ 出现隐藏卡片→进入→「取消隐藏」；② 自定义书架里选中→「移出书架」；③ 多选一次隐藏 2–3 本。
- 用户可见：「隐藏所选」「取消隐藏」「移出书架」现在真的生效。
- **CHANGELOG 草稿**：修好了「隐藏所选」「取消隐藏」「移出书架」点了没反应的问题。

## T-20261201-T12 · 感悟附加项可关闭：番茄钟入口 + 热力图笔记墙（工作区，未提交）

- 用户要求：「番茄钟、热力图的附加属性应当允许关闭」。这两处都是本插件挂在别的插件页面上的**附加物**：番茄钟胶囊里的「感悟」入口（靠 `study-clock:hello` / `pdfdesk:journal-ready` 握手）和热力图下方的按月笔记墙 + 编辑器。用户不用感悟时，它们不该一直占位置。
- 入口：
  - `shared/storage-keys.js`：新增 `JOURNAL_ON_KEY = 'pdfdesk:journal-enabled'`（缺省开；关= `'0'`）。
  - `features/journal/journal.js`：新增并导出 `journalEnabled()` / `writeJournalEnabled(next)`；`JournalBridge` 在**每次** hello / open 时检查开关——关掉后不再应答握手，胶囊的下一次挂载/刷新就不再显示「感悟」；打开请求也忽略。
  - `features/heatmap/dialog.js`：挂载时读开关；关闭时不请求 `journal?from&to`，也不渲染笔记墙与 `JournalEditor`，只剩学习分钟日历。
  - `features/settings/dialog.js`：设置 → 书库页新增一行「感悟入口与笔记墙」开关；`app/panes/dialogs.js` 与 `app/use-workbench.js` 透传 `journalOn` / `toggleJournal`（页面状态 + 写 localStorage）。
  - `shared/locale.js`：zh/en 各两条 `settingsJournal` / `settingsJournalHint`。
- 契约：新增 1 个 localStorage 键（`pdfdesk:journal-enabled`）与 2 个 locale 键；`test/arch/snapshot.json` 已用 `arch-snapshot.mjs --write` 重写（`localStorage 46→47`、`zh 1127→1129`、`en 1125→1127`），其余快照不变。笔记文件、`/pdfdesk/journal` 路由与存储格式均未动；关掉只是不显示，重新打开数据照旧。
- 测试：新增 `test/journal-toggle.test.mjs` 9 条（默认开、关=`'0'`、开=移除键、桥的 hello/open 都先查开关、热力图关时不请求不渲染、设置行与页面接线）；19 个仓库测试全 0；构建 0（1 387.2 KB）；`check-keys`（zh/en 无缺键）与 `check-deps` 0；`arch-snapshot` / `check-routes` 0；`deep-render` / `call-handlers`（75 handler） / `load-client` 0。
- 风险 / 未覆盖：番茄钟胶囊一旦收到过 ready 会记住「有感悟」，**关掉后要等胶囊重新挂载/刷新页面才消失**（不该由本插件强行改另一个 bundle 的状态）；开关按设备存（localStorage），不随书库迁移；真机要验：关掉开关→刷新→番茄钟面板无「感悟」、热力图下方无笔记墙；再打开→两处回来、笔记可编辑。
- 用户可见：不用感悟的人可以把番茄钟入口和热力图笔记墙一起关掉。
- **CHANGELOG 草稿**：设置 → 书库新增「感悟入口与笔记墙」开关；关掉后番茄钟胶囊不再显示感悟入口，热力图也只剩学习日历，笔记文件仍保留。

## T-20261201-T13 · 感悟全文搜索：跨年份、带片段、点开即编辑（工作区，未提交）

- 用户要求（先前选定 A）：感悟没有搜索。按主流做法先做**搜索**；「当年总计」口径未定，单独再做。
- 入口：
  - Host `src/host/stores/journal.js`：`listJournalDays(libraryDir, from, to, query)` 增加可选全文词 —— 大小写不敏感、返回首处匹配前后各 40 字的片段（压缩空白、两端省略号）、**不传 from/to 即跨所有年份**、结果按日期**倒序**、最多 100 天、词长上限 80 字。空词保持原行为（区间过滤 + 升序）。
  - 路由 `src/host/routes/notes.js`：`GET /pdfdesk/journal` 接受 `q` 并交给 store（路径不变、不新增端点）。
  - 客户端 `src/client/features/heatmap/dialog.js`：热力图里加搜索框（`KitInput`，250ms 防抖）；有词时用结果列表替换年度笔记墙（日期 + 片段，点一下把该天设为 `picked`，下方编辑器直接打开）；清空回到年度墙。感悟开关关闭时搜索框也隐藏、不发请求。
  - `src/client/shared/locale.js`：zh/en 各 5 条（`journalSearch` / `journalSearchPlaceholder` / `journalSearchResults` / `journalSearchEmpty` / `journalSearching`）；`src/client/app/theme.js`：搜索行与结果行样式。
- 契约：`/pdfdesk/journal` 只多一个**查询参数** `q`（路径不变，快照的 endpoint 列表不变）；新增 5 条 locale 键，`test/arch/snapshot.json` 已重写（zh 1129→**1134**、en 1127→**1132**、localStorage 仍 47）。存储格式、`.pdfdesk/journal` 目录与笔记内容未动。
- 测试：新增 `test/journal-search.test.mjs` → 11 条（中文跨年命中、倒序、片段含词与上下文、Latin 大小写、无匹配、区间列表、区间+词、超长词、空白词当空搜索）。
- 验证：20 个仓库测试全 0；构建 0（1 391.2 KB）；`check-keys`（zh/en 无缺键）/ `check-client-modules` / `check-imports` / `check-routes` 全 0；`arch-snapshot` 重写后 0；`deep-render` / `call-handlers`（75 handler）/ `load-client` 0；59 脚本 0 delta。
- 风险 / 未覆盖：搜索是每次读全库 `.md`（笔记特别多时首次会慢）；结果上限 100 天、不做高亮；客户端 250ms 防抖；热力图弹窗没有渲染级测试，需真机手测搜索与点击。
- 用户可见：热力图里能按关键词搜所有年份的感悟，结果带日期与片段，点开即编辑。
- **CHANGELOG 草稿**：感悟现在支持跨年份搜索——在热力图里输入关键词，会列出命中的日期和片段，点一下就能回到那天的笔记。

## T-20261201-T14 · 设置新增「附属功能」页：番茄钟/数学配图一键安装，感悟开关迁入（工作区，未提交）

- 用户要求：设置里给番茄钟插件一个安装按钮，单开一个「附属功能」栏。
- 入口：
  - Host `src/host/addons.js`（新）：`ADDONS` 白名单（`study-clock` / `math-figure`）+ `createAddonService({ packagesDir, pluginManager })` —— `list()` 报目录是否存在、是否已安装/启用；`install(key)` **只接受表里的 key**，解析 `packages/<key>`，检查目录与 `package.json`，再调 `pluginManager.installBundle(绝对目录)`。
  - Host `src/host/routes/addons.js`（新）：`GET /pdfdesk/addons`、`POST /pdfdesk/addons/install`（同源闸门；错误码 `unknown-addon`=400、`installer-unavailable`=503、其它=502）。
  - `src/host/routes.js` 注册；`src/host/contracts.js` 把两条路由加进「无书库也可用」；`index.js` 用 `join(pluginDir, 'packages')` 与惰性 `ctx.get('pluginManager')` 构造服务并交给 handler。
  - Client `src/client/features/settings/addons.js`（新）：`useAddons()` 拉列表、安装、刷新、发通知；页面接入并透传；`settings/tabs.js` 新增 `addons` 页签（环境之后）；`settings/dialog.js` 新增「附属功能」页（番茄钟 / 数学配图两行：状态 + 安装按钮 + 说明），并把「感悟入口与笔记墙」开关从「书库」页迁进来。
  - `shared/locale.js`：zh/en 各 15 条（页签名、页说明、两个功能的名称与说明、已安装/未安装/安装/安装中/找不到目录/无附属功能/安装失败/安装完成）。
- 契约：新增 2 条 `/pdfdesk` 路由、2 条客户端端点、15 条 locale 键；`test/arch/snapshot.json` 重写（routes 98→**100**、endpoints 84→**86**、zh 1134→**1149**、en 1132→**1147**、localStorage 仍 47）。设置页签登记表 8→9；感悟开关只换位置，行为与 `pdfdesk:journal-enabled` 键不变。
- 安全：路由只接受白名单 key，路径由 Host 解析（浏览器不传路径、不传 npm spec）；POST 走同源检查。安装能力沿用的是 DSH 的 `pluginManager` 服务，本插件不是通用安装器。
- 测试：新增 `test/addons.test.mjs` 12 条（白名单、目录与清单校验、未知 key、缺目录、缺 manager、`listBundles` 失败降级、install 实参/返回值）；`settings-tabs.test.mjs` 25 条；`hook-bindings.test.mjs` 更新为 11 个 hook（32 条）。
- 验证：21 个仓库测试全 0；构建 0（1 396.5 KB）；`check-keys` / `check-client-modules`（110 文件）/ `check-imports`（189 模块 638 边）/ `check-routes`（19 文件）全 0；`arch-snapshot` 重写后 0；`deep-render` / `call-handlers`（76 handler）/ `load-client` 0；59 脚本 0 delta。
- 风险 / 未覆盖：**运行时还没真装过**——`ctx.get('pluginManager')` 在真实 DSH 里是否可用、装完客户端 bundle 是否 HMR 生效，需要真机点一次「安装」确认；`packages/` 只存在于源码仓库，npm 安装的插件可能没有附属目录（此时按钮显示「找不到目录」，需要到「插件」页手动装）；装好后胶囊可能要刷新页面才出现（提示语已写）。
- 用户可见：设置 → 附属功能里能一键安装番茄钟 / 数学配图，也能关掉感悟。
- **CHANGELOG 草稿**：设置新增「附属功能」页：可以直接安装番茄钟和数学配图；感悟入口开关也移到这里。

## T-20261201-T2 · 导出 PDF 嵌图：`md2typst` / `md2tex` 不再丢掉 `![…](…)`（工作区，未提交）

- 用户要求：「PDF 插图嵌入要做」。现状：两个转换器都把图片**整段丢弃**（`LINK_OR_IMAGE_RE` 替换成空串，注释写着「md2tex 也丢」），所以 `article_pdf` 产出的长文 PDF 里没有配图。
- 改动：
  - `tools/md2typst.py`：新增 `IMAGE_RE` / `IMAGE_LINE_RE`；整行图片 → `#figure(image("…", width: 100%), caption: [图注])`，行内图片 → `#image("…", width: 70%)`；图片按源 md 相对路径或绝对路径解析，**拷进排版临时目录**（名字是路径哈希，同名不同内容不会串），Typst 只认相对名，避免 `--root` 问题；找不到 / http(s) / data: 一律 warning 并退回图注文字。
  - `tools/md2tex.py`：PREAMBLE 加 `\usepackage{graphicx}`；整行图片 → `figure` + `\includegraphics[width=0.9\linewidth]` + `\caption{}`，行内 → 50% 宽；SVG 先用 `rsvg-convert` / `inkscape` / `magick` 转 PDF/PNG，都没有就 warning 退回图注。
  - 两者都靠模块级 `SOURCE_DIR` / `MEDIA_DIR`：整章渲染时由 `render()`（typst）/ CLI（tex）设置；**overlay 与单块渲染留空 → 保持原来的「只排图注」行为**，不影响叠加层排版。
- 契约：默认排版行为不变（没有图就与以前逐字一致）；只在出现图片时多排 figure；`md2overlay.py` 仍 `from md2tex import convert`，走空 `MEDIA_DIR` 分支。
- 验证：
  - `py -3 -m py_compile tools/md2typst.py tools/md2tex.py tools/md2overlay.py tools/md2overlay_typst.py` → 0。
  - 新增仓库外测试 `.dsh-scratch/images-embed-test.py` → **15 条全过**：typst 的 `#figure`/图注/图片拷贝/行内 `#image`/缺图片降级/链接只留文字/overlay 模式不嵌图；tex 的 `figure` 环境/`\includegraphics`/`\caption`/`graphicx` 前导/缺图片降级/overlay 不嵌图/SVG 不崩。
  - **本机没装 typst、也没有 xelatex**，所以「真的编译出一张带图的 PDF」这一步没跑；测试只覆盖到「排版标记 + 文件拷贝」。
  - 回归：构建 0（1 382.9 KB）、`check-client-modules` 0（109 文件）、`arch-snapshot` 0、9 条架构测试 0、**59 脚本 0 delta**、`host-test` 134 行一致、`plugin ok`、`deep-render` → `WorkbenchPage: ok`。
- 风险 / 未覆盖：真机需要一张带 `figure_render` 配图的长文走 `article_pdf` 验证（本机无排版引擎）；SVG 在 LaTeX 链路上依赖外部转换工具，没装就降级成图注；图宽固定 100% / 90%，超宽图可能超出正文宽（Typst 的 `image(width: 100%)` 会按容器缩放，LaTeX 用 `\linewidth`，一般没问题）。
- 用户可见：长文导出的 PDF 里，模型插入的配图会真正出现（Typst 走矢量 SVG，LaTeX 走位图）。
- **CHANGELOG 草稿**：让 AI 写长文并导出 PDF 时，文中插入的数学配图现在会一起排进 PDF——以前图片会被静默丢掉。

## T-20261201-T3 · 新增 `scripts/check-imports.mjs`：模块 import 图不许有环（工作区，未提交）

- 用户要求：`check-imports.mjs` 要做。计划 §6 里列了它但从没实现；环在 esbuild 下能构建、能装载，只在运行期变成 TDZ（「一渲染就炸」），是现有门禁看不见的一类。
- 入口：`scripts/check-imports.mjs`（`jsFiles` / `importGraph` / `findCycles` / `findImportCycles` 可被测试复用）；`test/imports.test.mjs` 新增 5 条断言（186 个模块、图非空、无环、合成环能被报出、菱形不算环）。
- 契约：不改任何运行时代码；只新增脚本与测试。
- 验证：`node scripts\check-imports.mjs` → `imports acyclic (186 modules, 629 edges)`，退出码 0；`node test\imports.test.mjs` → `IMPORT GRAPH OK`（5 条，含两条负向对照）；9 条既有架构测试与 59 脚本基线不受影响（0 delta）。
- 风险：只解析 `from '…'` 形态的静态 import，不认动态 `import()` 与 `require()`；Host 侧 `require` 语法不在覆盖内（本仓库 Host 全部是 ESM）。
- 用户可见：无（开发期守门）。
- **CHANGELOG 草稿**：无用户可见变化。

## T-20261201-T15 · 附属功能页兜底：npm 包随包附带 `packages/`，安装按钮可用（工作区，未提交）

- 用户要求：把 T14 留下的兜底做完——「npm 安装的插件没有 `packages/`，按钮显示找不到目录」，让安装按钮真正可用。
- 原因（先定位）：npm tarball 只按 `package.json` 的 `files` 白名单打包，名单里没有 `packages/` → 装出来的插件里两个附属包目录不存在 → `GET /pdfdesk/addons` 的 `present` 为 `false` → 设置页按钮禁用并显示「找不到目录」。`build-dist.ps1` 是整目录复制、zip 分发本来就有 `packages/`，只有 npm 通道缺。
- 入口：`package.json` 的 `files` 增加 `"packages"`；`test/addons.test.mjs` 增加 5 条随包守门（`files` 必须含 `packages`；`packages/<key>/package.json` 对 `ADDONS` 两行都存在且 `name` 对得上）。运行时代码、路由、locale、存储键一律未改。
- 为什么不加「选目录安装」：那要让浏览器把本机路径交给 Host，等于把这条路由改成通用安装器，和 T14 定下的安全边界冲突；为什么不复制到 `<dataDir>/addons`：profile 的 `pnpm-workspace.yaml` 实测是 `nodeLinker: hoisted`，npm 装的插件落在固定路径 `node_modules/<包名>`（不是 `.pnpm/<包名>@版本`），升级后路径仍在，`link:` 不会悬空（见验证）。
- 契约：`package.json` 只多一个 `files` 条目（`exports` / `engines` / `dsh` / `version` 未动）；无路由、locale、localStorage、存储 schema 变化；`arch-snapshot` 零 diff。
- 验证：
  - `node test\addons.test.mjs` → 0（**17 条**，含 5 条新守门）。
  - `npm pack`（`--cache .dsh-scratch\npm-cache`）→ tarball 里 `package/packages/**` 共 38 个文件（两个附属包的 `package.json` / `index.js` / `client.js` / 源码 / locale / docs / 样例 / SKILL 都在）；压缩后 6,706,896 → **6,761,920 B**（+55 KB）。
  - 临时 profile（`nodeLinker: hoisted`，与真实 profile 同设置）装该 tarball → `node_modules/dsh-pdf-workbench` 是**真实目录**、`packages/` 存在；再从 `node_modules/dsh-pdf-workbench/packages/{study-clock,math-figure}` 各 `pnpm add` 一次 → 两个 junction 都能解析、包名正确（`dsh-study-clock@0.2.0` / `dsh-math-figure@0.1.0`，SKILL.md 在副本里）。
  - 升级演练：同一 profile 从 1.7.0 tarball 升到 1.8.0 tarball，附属包的 `link:` 规格与 junction 仍有效（pnpm 会先把旧 junction 移到 `node_modules/.ignored` 再按 `package.json` 重放，最终状态正确）。
  - 回归：`node --check test\addons.test.mjs` → 0；`arch-snapshot` → 0（routes 100 / zh 1149 / en 1147 / localStorage 47，零 diff）；`node test\client-build.test.mjs` → 0（16 条，`client.js` 未重建）；`.dsh-scratch\host-test.mjs` → 0。
- 风险 / 未覆盖：
  - **只对之后发布的新版本生效**：已经装着的旧 npm 版没有 `packages/`，仍会显示「找不到目录」，需要升级插件或到「插件」页手动安装；按钮的提示语没改（旧版用户看到的仍是这四个字）。
  - **真机按钮没点过**：当前 dev profile 两个附属包本来就是目录链接安装（已装态），点「安装」只能看到已安装；npm 场景靠上面的 tarball + pnpm 链路验证，必要时在虚拟机里用 npm 版真装一次。
  - 升级时 pnpm 会打一条 `Moving dsh-study-clock to node_modules\.ignored…` 的 warning（pnpm 对 `link:` 依赖的固有行为），随后按 `package.json` 重新链接；如果以后 DSH 改回 isolated 布局，`link:` 会指进版本目录，那时才需要「复制到稳定目录」的加固。
- 用户可见：从 npm 安装的插件，设置 → 附属功能里的「安装」按钮现在能用了；番茄钟 / 数学配图随主插件一起分发，不再依赖源码仓库目录。
- **CHANGELOG 草稿**：修好了「附属功能」页的安装按钮——从 npm 安装的 PDF 阅读插件现在自带番茄钟与数学配图的安装包，点「安装」就能装好，不再显示「找不到目录」。

## T-20261201-U1 · 概念「懂了」：回答下多一个按钮，把概念记成「会了」（工作区，未提交）

- 用户要求：概念账本的 `known` 一直只能手改 JSON（DEC-0019 的已知遗留），要能在回答下面把已经会了的概念记下来。口径：与「看不懂」并排，按概念逐个标 `known`，只用户能点。
- 入口：
  - `src/host/stores/concepts.js`：`markConcepts` 的 user 证据支持 `state`（只认 `known` / `unknown`，缺省仍是 `unknown`，兼容旧客户端）；新概念可直接以 `known` 出生；答案证据仍不降级 `known`/`unknown`。
  - `src/host/routes/notes.js`：`POST /pdfdesk/concepts/mark` 请求体新增可选 `state`，原样转给 store（路径、方法、错误码不变）。
  - `src/client/features/concepts/concepts.js`：`ConceptAction` 改成两个并排按钮「看不懂」/「懂了」，共用一个弹层；弹层按按下的按钮切换标题、提示与写入的 `state`；标记后 chip 变 `✓` 并按状态着色。
  - `src/client/shared/locale.js`：中英各 4 条（`conceptKnownButton` / `conceptKnownButtonHint` / `conceptKnownPopTitle` / `conceptKnownPopHint`）。
  - `src/client/app/theme.js`：`.md-concept-buttons`（两按钮同行）与 `[data-state="known"]` 配色。
  - `test/concepts.test.mjs`（新增，23 条）：sticky 规则（答案不降级、用户可升降）、缺省状态、非法状态、8 个上限、坏书/坏章；外加路由/客户端/双语/样式接线守卫。
- 契约：`/pdfdesk/concepts/mark` 路径不变，只增可选字段 `state`（旧调用等价于 `unknown`）；locale 新增 4 键（快照 zh 1149→**1153**、en 1147→**1151**，其余不变）；账本 schema 不变，只是 `known` 有了用户写入路径。
- 验证：
  - `node test\concepts.test.mjs` → 0（23 条）；`node --check` 五个改动文件 → 0。
  - 构建 0（1 431 678 B）；`check-client-modules` 0（110 文件）；`check-imports` 0（189 模块 638 边）；`check-hook-bindings` 0（11 hook / 99 名 / 3 pane / 157 props）；`check-routes` 0；`arch-snapshot` 重写后 0；`client-build` 16 条 0；`addons` 17 条 0。
  - `host-test` 0；`check-keys` 0（zh/en 无缺）；`check-deps` 0；`deep-render` → `WorkbenchPage: ok`；`call-handlers` → 76 handler / 0 ReferenceError；`load-client` → `plugin ok`；59 脚本 **0 delta**（32.8 s）。
- 风险 / 未覆盖：
  - 只在有概念记录的章节会话里出现（沿用 `concept_mark` 的章节门控）；普通会话没有这两个按钮。
  - 同一概念可反复点（证据累积，状态以最后一次用户裁定为准）；模型仍不能写 `known`（工具枚举没有该值）。
  - 「懂了」只影响以后讲解的起点，不会回头改已有回答；`sessionConcepts` 每次扫整个账本目录（既有成本不变）。
- 用户可见：回答下面多了「懂了」——把这一步已经会了的概念记下来，以后的讲解不再从零开始；「看不懂」照旧记成「没学过」。
- **CHANGELOG 草稿**：答疑回答下面除了「看不懂」，现在还多一个「懂了」。点开把已经掌握的概念记成「会了」，以后讲这一章时会跳过这些，不再从最基础的地方重复。

## T-20261201-U2 · 热力图加「本年累计」：笔记、字数、连续记录与涉及书章（工作区，未提交）

- 用户要求：热力图弹窗只有学习日历与每日笔记墙，没有年度汇总；口径定为五项——笔记篇数、笔记字数、学习分钟、连续记录天数、涉及书籍/章节数。
- 入口：
  - `src/host/year-stats.js`（新增）：`yearStats({ libraryDir, year, links })` 汇总一年——笔记数与字数、该年最长连续记录天数（`noteStreak` 纯函数）、`links.json` 里 `createdAt` 落在该年的书/章去重计数；`GET /pdfdesk/year-stats?year=YYYY`（非法年份 400 `invalid-year`）。
  - `src/host/stores/journal.js`：`listJournalDays` 的每行新增 `chars`（与 `readJournal` 同一口径：去掉文件末尾换行后的长度）。
  - `src/client/features/heatmap/dialog.js`：按年份取 `year-stats`，在学习摘要下面渲染一行「本年累计 · 笔记 N 篇 · M 字 · 连续记录 D 天 · 涉及 K 本书 C 章」；学习时长/学习连续天数仍由原来的学习时钟摘要行给出，不重复；感悟开关关闭时不显示笔记三项，书章照常显示。
  - `src/client/shared/locale.js`：中英各 5 条；`src/client/app/theme.js`：`.md-heatmap-totals` 与标签样式。
  - `test/year-stats.test.mjs`（新增，23 条）：五项数字、跨年过滤、缺 `createdAt` 不计、字数为 0/无效年份、笔记连续跨月/断档/乱序去重，以及路由/客户端/双语/样式接线守卫。
- 契约：新增 1 条路由 `GET /pdfdesk/year-stats`（快照 routes 100→**101**、endpoints 86→**87**）；`journal` 列表多一个 `chars` 字段（向后兼容）；locale 新增 5 键（zh 1153→**1158**、en 1151→**1156**）；存储文件结构不变。
- 验证：`node test\year-stats.test.mjs` → 0（23 条）；构建 0（1 433 839 B）；`arch-snapshot` 重写后 0；`check-routes` / `check-client-modules`（110 文件）/ `check-hook-bindings` / `check-imports`（190 模块 640 边）全 0；`client-build` 16 条、`concepts` 23 条、`addons` 17 条 0；`host-test` 0；`check-keys` / `check-deps` 0；`deep-render` / `call-handlers`（76 handler）/ `load-client` 0；59 脚本 **0 delta**（31.1 s）。
- 风险 / 未覆盖：
  - **「涉及书籍/章节」的口径是章节会话链接**（`links.json` 的 `createdAt`），不是实际阅读时长；没建过章节会话的书不计。`links.json` 没有书库 id，多书库同名书 id 会合并计数。
  - 旧链接没有 `createdAt` 时按 0 处理、不计入任何年份（宁可漏计，也不把旧记录算进今年）。
  - 「连续记录天数」是**当年内最长**的笔记连续天数，与上面学习摘要的「当前学习连续天数」不是同一个数；感悟开关关闭时笔记三项隐藏。
  - 字数按字符数（含标点、不含末尾换行），不按词；一年笔记特别多时会多读一遍当年的 Markdown（与笔记墙同量级）。
- 用户可见：热力图里能看到这一年的累计：笔记几篇、多少字、最长连续记录了几天，以及这年碰过几本书、几章。
- **CHANGELOG 草稿**：年度热力图多了一行「本年累计」：一眼看到这一年写了多少篇感悟、多少字、最长连续记录几天，以及学习涉及了几本书、几章。

## T-20261201-U3 · 父书架数据层去重：一本书只留在最深书架（工作区，未提交）

- 用户要求：父书架与子书架同时记着同一本书时，只留最深那一层；启动时自动迁移，改前备份，schema 不变。
- 原因：修复「移入」之前的「加入书架」只加不删，历史数据里父亲、祖父、子书架可能都记着同一本书。视图层（S37）早就不重复展示，但数据仍在：删掉子书架后父书架会「还回来」一本，用户看到的是书又冒出来。
- 入口：
  - `src/host/domain/shelf-tree.js`：新增 `dedupeAncestorBooks(groups)`——一本书记在某书架、又记在它的**任意后代**书架时，从祖先的 `books` 里删掉；返回 `removed` 清单。同层兄弟书架都保留（没有祖先关系，不替用户猜），`hidden` / `main` 一律不动。
  - `src/host/stores/shelves.js`：`load()` 读盘后先跑一遍树清洗，再跑去重；有变化就**先备份**到 `<dataDir>/backup/shelves-<时间>.json`，再原子写回；第二次启动不再迁移（幂等）。`put()`（普通保存）也会先去重，避免旧客户端把祖先副本写回来。
  - `test/shelf-membership.test.mjs`（新增，20 条）：祖先去重、三层链、兄弟保留、hidden/main 不动、备份内容仍是原始重复、幂等不重复备份、保存路径也清理、坏文件读空。
- 契约：`shelves.json` schema 不变（version 1），没有路由 / locale / localStorage 改动，`arch-snapshot` 零 diff；行为差异只在于磁盘上的重复副本被清掉（有备份）。
- 验证：`node test\shelf-membership.test.mjs` → 0（20 条）；`shelf-tree` 61 条、`stores` 54 条 0；`node --check` 三文件 0；`arch-snapshot` 0（routes 101 / zh 1158 / en 1156 / localStorage 47，零 diff）；`check-routes` 0；`host-test` 0；59 脚本 **0 delta**（32.1 s）。
- 风险 / 未覆盖：
  - **启动即迁移、没有 UI 提示**：用户只在备份目录里能看到原始文件；若某书其实想同时留在父书架（旧行为），迁移后需要手动再加一次。
  - 备份写失败时会保留内存里的清理结果，下次普通保存才落盘；此时备份可能缺失（磁盘满的极端情况）。
  - 同层两个兄弟书架都记着同一本书时不合并（没有依据判断用户想要哪一个），这类重复仍存在。
  - 迁移只处理 `shelves[].books`，不碰 `hidden` 与 `main`；「隐藏后又加入书架」这类语义仍是既有行为。
- 用户可见：书架数据不再偷偷存两份——一本书只留在最深的那个书架里；旧数据首次启动自动整理，并在 `~/.dsh/pdfdesk/backup/` 留一份原文件。
- **CHANGELOG 草稿**：修好了书架嵌套遗留的重复数据：同一本书不会再同时留在父书架和子书架里。升级后第一次启动会自动整理一次旧数据，并保留备份；删掉子书架时，父书架不会再把这本书「还」回来。

## T-20261201-U4 · 书 id 完整改名：书名 + 章节前缀 + 全部 per-book 数据（工作区，未提交）

- 用户要求：工作台里给书一个改名入口，**完整改名**——书名（文件夹 / 整本 PDF 名）与内部 id（catalog 从章节文件名前缀推导）一起动，标注、白纸、问题、书签、附件、翻译缓存、概念、产物、封面、插件存储与 `索引.json` 全部迁移，改前备份、失败回滚。
- 入口：
  - `src/host/book-rename.js`（新增）：`planBookRename()` 干跑出计划（校验书名、定位书、列出文件改名/目录改名/数据迁移/索引改写/存储改写）；`renameBook()` 备份 → 执行 → 失败按逆序回滚；书名规则：一段路径名、≤80 字、禁止 `\ / : * ? " < > |` 与控制字符、禁止 `_cNN` 形状、不得与现有 id 冲突、不得覆盖已有目录/文件。
  - 迁移范围：`分片/<旧>/`（目录改名）+ 章节文件与伴生 `<前缀>_*`（含 `_translated.pdf`、`_overlay.pdf`、`.bak`）；整本 PDF 连同 `_translated` / `_overlay`；`.pdfdesk/{annotations,blanks,questions,bookmarks,attachments,translation,cache}/<id>`、`concepts/<id>.json`、`产物/<id>`、`封面/<id>.<ext>` 与 `封面/生成/<id>.jpg`；`shelves.json` / `state.json` / `links.json` / `pending.json`（复用 `book-ids.js` 的 `rewriteStore`）；`索引.json`（id / title / dir / chapters[].pdf）。备份写到 `<dataDir>/backup/book-rename-<时间>/`（存储原文 + `索引.json` + `plan.json`），并写一条 `缓存/重命名记录/<时间>-<旧 id>.json` 供外部改名匹配。
  - `src/host/routes/notes.js`：`POST /pdfdesk/book-rename` 请求体 `{ bookId, title, dryRun? }`（同源；404 unknown-book / 409 conflict / 500 rename-failed / 其它 400）；成功后 `invalidateCatalog()`。
  - 客户端：`src/client/features/shelf/rename.js`（新增）`BookRenameDialog`——输入新名 →「预览」显示将改名/迁移的数量 →「确认改名」；`shelf.js` 选中单本时显示「重命名」按钮；`app/use-workbench.js` 持 `bookRename` 状态并在成功后刷新目录；`shared/locale.js` 中英各 10 条。
  - `test/book-rename.test.mjs`（新增，28 条）：真实文件布局的临时库——干跑不改盘、目录/章节/伴生文件改名、九类 per-book 数据迁移、四个存储改写、台账、重新扫描后 catalog 读到新 id/标题、整本 PDF 路径、非法/同名/占用/未知书拒绝。
- 契约：新增 1 条路由（快照 routes 101→**102**、endpoints 87→**88**）；locale 新增 10 键（zh 1158→**1168**、en 1156→**1166**）；`package.json` 未动；**会话标题里的 `[旧书 cNN]` 不改**（只是显示，章节门控按 `cNN` 仍有效，DSH 会话元数据不归插件管）。
- 验证：`node test\book-rename.test.mjs` → 0（28 条）；构建 0（1 439 460 B）；`arch-snapshot` 重写后 0；`check-routes` / `check-client-modules`（111 文件）/ `check-imports`（192 模块 648 边）/ `check-hook-bindings` 全 0；`client-build` 16、`year-stats` 23、`concepts` 23、`shelf-membership` 20 条 0；`host-test` 0；`check-keys` / `check-deps` 0；`deep-render` / `call-handlers`（76 handler）/ `load-client` 0；59 脚本 **0 delta**（30.5 s）。
- 风险 / 未覆盖：
  - **文件操作不是原子的**：失败按逆序回滚（改名与数据迁移），存储与索引有备份可恢复；Windows 上被占用的 PDF 会让改名失败并回滚。
  - **只支持能在磁盘上定位的书**：分片目录（`dir` 或 id 同名目录）或 `整本/根/分片` 里的整本 PDF；章节文件名不符合 `_cNN` 规则的书返回 `unsupported-book`。
  - 索引书库的 `chapters[].pdf` 只按 basename 前缀替换；若索引写的是绝对路径，保留原目录部分、只换文件名。
  - 同 id 重复（catalog 里 `@hash` 后缀）的书：文件前缀来自第一个章节的真实前缀，存储按 catalog id 迁移；极端混合前缀的书不处理。
  - 会话标题、DSH 会话目录名不迁移；改名后旧会话标题仍显示旧书名。
  - **这是本批唯一必须真机手测的单元**：在真实书库挑一本改名，确认标注/译文/概念还在、书架链接正常；失败时用 `<dataDir>/backup/book-rename-<时间>/` 还原。
- 用户可见：书架选中一本书 →「重命名」→ 输入新名字 → 预览要改的文件与数据 → 确认；书名和内部 id 一起换，标注、白纸、问题、书签、附件、翻译缓存、概念、产物、封面与书架记录都跟着走。
- **CHANGELOG 草稿**：书架里可以直接给一本书改名了。新名字会同时更新书名与内部标识，标注、笔记、译文缓存、概念与书架记录一起迁移；改名前列出要动的内容，并自动保留备份。

## T-20261201-U5 · 热力图外观可按书库自定义：封面标签（emoji 友好）+ 预设/色盘配色 + 可复用色盘控件（工作区，未提交）

- 用户要求（交接第十一页 §4.2/§4.3）：热力图外观**分书库**生效；既能选更多背景色，也能填 emoji；配色 = **预设 + 取色器 + RGB 色盘**，色盘控件要**可复用**；热力图/感悟弹窗标题旁显示**当前书库名**（不在别的书库里找“丢了”的感悟）。
- 入口：
  - `src/client/shared/color.js`（新增）：纯色值函数——`normalizeHex` / `hexToRgb` / `rgbToHex` / `rgbToHsv` / `hsvToRgb` / `hexToHsv` / `hsvToHex`，无 DOM、无 React。
  - `src/client/shared/color-field.js`（新增，**可复用控件**）：`ColorField`——canvas 画的 HSV 圆盘（点击/拖动取色、方向键调色相/饱和度、`role="slider"`）、亮度滑杆、hex 输入、R/G/B 数字输入、常用色块、`onClear`；只用 `KitInput`/`KitButton`，不引第三方库。
  - `src/client/features/heatmap/style.js`（新增）：`readHeatmapStyle(libraryId)` / `writeHeatmapStyle` / `changeHeatmapStyle` / `useHeatmapStyle`——分书库存储 `pdfdesk:heatmap-style:<libraryId>`（JSON `{label, palette, customColor}`），旧全局 `pdfdesk:heatmapLabel` 仅作**回退**；写入即广播 `pdfdesk:heatmap-label`（事件名不变，语义升级为 style 变更）。
  - `src/client/shared/heat.js`：`HEAT_PALETTES`（default=主题 accent / 绿 / 橙 / 紫 / 红）、`HEAT_PALETTE_IDS`、`heatPaletteId`、`heatBaseColor`、`heatColor(level, style)`。**不传 style 的输出与改动前逐字节相同**（指纹断言）。
  - `src/client/features/shelf/view.js`：`cleanHeatmapLabel` 改按 **grapheme** 截断（`Intl.Segmenter`，组合 emoji/肤色算一个），上限 4；导出 `HEATMAP_LABEL_GRAPHEMES` / `segmentGraphemes`；删掉旧的 `readHeatmapLabel`（标签并进 style）。
  - `src/client/features/heatmap/card.js`：改用 `useHeatmapStyle(props.libraryId)`，格子 `heatColor(level, style)`，卡上带 `data-palette`。
  - `src/client/features/heatmap/dialog.js`：接 `libraryId`/`libraryName`；标题 `heatmapYearTitleLibrary`（`<年> · <书库名>`）；日历格子与六档图例同源用 style；笔记墙下加一行「感悟按书库存放 · 当前书库：…」。
  - `src/client/features/settings/dialog.js`：`HeatmapStyleField`（导出，供渲染测试）——五个预设点 + 自定义 + 恢复默认，选中「自定义」时展开 `ColorField`；封面标签输入 `maxLength` 8→32 后按 4 grapheme 截断。
  - `src/client/features/shelf/panel.js`：`changeHeatmapLabel` → `updateHeatmapStyle(patch)`（写入走 style 模块，不再直接写 localStorage）。
  - `src/client/app/use-workbench.js` / `app/panes/dialogs.js`：一个 `useHeatmapStyle(activeLibraryId)` 作为唯一来源，`paneProps` 增 `activeLibraryId` / `heatmapStyle` / `onHeatmapStyle`，Shelf 增 `libraryId`。
  - `src/client/app/theme.js`：`.md-color-field` 一组（轮盘/预览/亮度/hex/RGB/色块/清除）与 `.md-heatmap-palette*`、`.md-journal-library`。
  - `src/client/shared/locale.js`：中英各 **17** 条（配色预设 6、色盘控件 6、`settingsShelfPalette*` 2、`heatmapYearTitleLibrary`、`journalWallLibrary`，并改写 `settingsShelfLabelHint` 的取值）。
  - `test/heat-style.test.mjs`（新增，58 条）：色阶指纹（0–6 逐字节）、预设/自定义/未知/坏值回退、level 0 恒定、HSV/hex 往返、grapheme 截断、分书库读写/旧键回退/清空标签不复活旧值/坏 JSON、以及三处同源的静态守卫。
  - `test/heat-style-render.test.mjs`（新增，20 条）：`react-dom/server` 真渲染 `HeatmapStyleField`（默认态 / 自定义态）、`StudyHeatmapCard`、`HeatmapDialog`——抓 ReferenceError 与没进词典的 key。
- 原因：热力图原先是**全机一套**（`--pdf-accent` + 一个全局标签），而感悟、笔记是**按书库**的；用户在“空书库”里看到空日历、以为感悟丢了。外观分书库 + 标题写库名，让“这是哪个书库的日历”一眼可见。
- 契约：
  - **localStorage 新增 1 个键**：`pdfdesk:heatmap-style:<libraryId>`（快照 localStorage 47→**48**，条目形状 `heatmapStyleKey(libraryId`，前缀常量仍在 `shared/storage-keys.js`）。
  - 旧键 `pdfdesk:heatmapLabel` 保留**只读回退**，不再写入；某库一旦写过 style（含空标签）就不再回退到旧全局标签。
  - 路由零变化（快照 routes 102 / endpoints 88）；locale 快照 zh 1168→**1185**、en 1166→**1183**；事件名 `pdfdesk:heatmap-label` 未改（保护契约），只把语义扩展为 style 变更。
  - 新导出 `HeatmapStyleField`（设置页）、`ColorField`/`COLOR_FIELD_SEED`（shared，后续配色处直接复用）。
- 验证：
  - `node test\heat-style.test.mjs` → 0（58 条）；`node test\heat-style-render.test.mjs` → 0（20 条）。
  - 构建 0（`client.js` **1 432.7 KB**）；`node test\client-build.test.mjs` → 16 条 0；仓库测试 **27 个全 0**。
  - `check-client-modules` 0（114 文件）；`check-hook-bindings` 0（11 hook / 99 名；3 pane / **158** props）；`check-imports` 0（195 模块 664 边）；`check-routes` 0；`arch-snapshot` 重写后 0；`node --check client.js` 0。
  - `host-test` 0；`check-keys` 0（zh/en 无缺）；`check-deps` 0；`deep-render` → `WorkbenchPage: ok`；`call-handlers` → 76 handler / 0 ReferenceError；`load-client` → `plugin ok`；59 脚本 **0 delta**（34.2 s）；`change-record-test` → PASS。
- 风险 / 未覆盖：
  - **色盘只做了静态/SSR 渲染检查**：canvas 真正绘盘、指针拖动、`setPointerCapture` 要看真机；SSR 不跑 effect，渲染测试只保证 DOM 结构与 key 正确。
  - **每动一次轮盘就写一次 localStorage**（同步 API），慢盘上可能微卡；当前不做防抖，先看真机手感。
  - **跨库提示只做到“当前库名 + 感悟按书库存放”**：没有统计“其它书库有 N 条感悟”并提供一键切换（交接里允许后置），真要做到需要 Host 扫各库 journal 目录与切库动作。
  - 旧全局标签只作为回退：如果用户先给 A 库设了标签，再切到从未设置过的 B 库，B 库会显示旧全局标签（迁移语义），在 B 库改一次即固定。
  - 热力图卡片仍只在主书架显示（既有行为，本次未改）。
- 用户可见：设置 → 书库 → 「热力图配色」可选主题蓝/绿/橙/紫/红，或点「自定义」用色盘、亮度、hex/RGB 调一个主色（「恢复默认」回主题蓝）；「封面标签」可以直接贴 emoji（👨‍👩‍👧‍👦 这类组合 emoji 也算一个）。两处**只对当前书库生效**；书架热力卡、年度热力图与图例同色。年度热力图标题现在带书库名，笔记墙写着「当前书库」，换书库后不会再以为感悟丢了。
- **CHANGELOG 草稿**：热力图现在可以按书库换配色——主题蓝、绿、橙、紫、红一键切换，也可以用色盘/色值/RGB 自选主色，恢复默认随时回主题色；封面角落的标签最多 4 个 emoji。年度热力图标题会写出当前书库名，笔记墙也标出「感悟按书库存放」，换书库时不会再误以为感悟丢了。



## T-20261201-U6 · 拆分补齐：任务化（进度/取消）、每页一份、手填范围、冲突三选一、结果去向与可达性（工作区，未提交）

- 用户要求（交接第十一页 §4.4 / §5 U6）：审计缺口全部补齐，且包含产品增强——每页拆分模式、手填范围输入、拆分进度 + 取消、导入取消（导入取消归 U7）；此外：至少一个拆点才能拆、文件名预览用真实书 id、>6 份给计数、重复拆分不许静默覆盖、第二次拆分不落到 `@hash`、拆完说明去向、索引书库要提示、竞态与关闭面板不丢任务、面板焦点陷阱与背景 inert。
- 入口（Host）：
  - `src/host/split-job.js`（新增）：内存任务表。`startSplitJob()` 用 `spawn`（`stdio: 'ignore'`，与沙箱兼容）启动 `split_pdf.py`，`--progress <dataDir>/split-jobs/<id>.json` 由 Python 每写完一份重写；`splitJobStatus()` 读进度并给出 `{id, bookId, libraryId, outDir, total, done, state, error, startedAt, names}`；`cancelSplitJob()` 先置 `cancelled` 并 kill，退出事件后 `cleanupCancelled()` 删掉**本次新写**的 `_cNN_` 文件与清单（运行前已存在的文件一律保留）；`latestSplitJob()` 供重开面板接上；`runningSplitJob()` 防同目录双开；完成任务保留 30 分钟。
  - `src/host/split-plan.js`（新增）：纯规则——`parseSplitRanges()`（中英文逗号/顿号/分号/空格、升序不重叠）、`rangesFromCuts()`、`splitConflicts()`（只把 `_cNN_*.pdf` 当同名文件）、`splitOutputDir()`（首拆 `分片/<整本文件名>/`；「换个目录」取 `-2`、`-3`…）、`splitFilePrefix()`（与 Python `safe_title` 同一规则）。
  - `src/host/routes/environment.js`：`POST /pdfdesk/split` 改成**建任务**（`{book, mode: 'cuts'|'pages', ranges|pages, conflict?: 'overwrite'|'suffix'}`），不再同步跑 4 分钟：输出目录用**整本 PDF 的文件名**而不是 `book.id`（这正是第二次拆到 `书名@hash/` 的根因）；已存在同名分片时先返回 `{conflict:true, conflicts, outDir}`，客户端二选一后再传 `conflict`；`overwrite` 先删旧分片再拆；`mode: 'pages'` 传 `--every-page`；`cuts` 少于两段直接 400 `need-cut`；返回 `libraryId` 与 `indexed`（库里有 `索引.json`）。新增 `GET /pdfdesk/split/status`（按 `id` 或 `book`+`libraryId`）与 `POST /pdfdesk/split/cancel`。
  - `tools/split_pdf.py`：新增 `--every-page` 与 `--progress`；`write_progress()` 原子写（temp+replace），每写完一份更新 `done/files`，成功写 `done`，参数/运行失败写 `failed`+`error`（Host 读文件，不依赖 stdout）。
- 入口（客户端）：
  - `src/client/features/split/ranges.js`（新增）：`rangesFromCuts()` / `rangesToSpec()` / `parseRangeText()`——手填范围必须**连续覆盖 1..N**（缺口/重叠/越界/格式分开报错），中文标点当分隔符。
  - `src/client/features/split/dialog.js`：新增模式切换「按拆点 / 每页一份」（每页模式忽略剪刀并禁用剪刀按钮）、手填范围框（与剪刀双向同步，非法文本行内报错并禁用开始）、真实文件名预览（`<整本文件名>_cNN_…`）与「还有 N 份…」、任务进度（`已完成/总数`、已用秒数、取消）与 `splitAttached` 续接、冲突三选一（覆盖 / 换个目录 / 取消）、关闭运行中的面板先 `confirm`、开始时若活动库变了只提示「结果在 <库> 的分片/」不写书架、面板初始焦点 + Tab 陷阱 + 兄弟节点 `inert` + 关闭还原焦点、Esc 先关大图再关面板（保留原顺序）。
  - `src/client/features/split/dialog.js` 的 `SplitResultDialog`：显示「已加入 N 个书架 / 未加入任何书架」，`索引.json` 提示，以及「显示『未命名拆分』」一键开关（`showLoose`，不刷新页面）。
  - `src/client/app/panes/dialogs.js`：`SplitDialog` 传 `libraryId`；`onDone` 判定 `result.libraryId !== activeLibraryId` 时只 `showNotice` 并打开结果弹窗（`filed: 0`），否则先 `fileSplitBooks` 再弹；结果弹窗接 `filed/group/showLoose/onShowLoose`。
  - `src/client/app/use-workbench.js`：`paneProps` 增 `showLoose` / `toggleShowLoose`。
  - `src/client/app/theme.js`：`.md-split-modes`、`.md-split-range-input`、`.md-split-conflict*`、`.md-split-progress`、`.md-split-preview-more`。
  - `src/client/shared/locale.js`：中英各 **28** 条。
  - `test/split-plan.test.mjs`（新增，52 条）：Host 范围语法/切点/冲突/输出目录/文件名前缀、客户端范围框（缺口、重叠、越界、中文标点）、路由与面板接线静态守卫，以及 `react-dom/server` 真渲染拆分面板与结果弹窗。
  - 仓库外 `.dsh-scratch/split-job-e2e.mjs`（10 条）：用真实 `split_pdf.py` 把 `samples/test/serre_c01_p2-3.pdf` 拆成 2 份，验进度/清单/进度文件清理/任务可查；再用一个“写一份就睡 20 秒”的假脚本验证取消后状态为 `cancelled` 且半成品被删。
- 原因：旧实现是一个最长 240 秒的同步请求——没有进度、没有取消、关面板请求仍在跑、第二次拆同名书会落到 `@hash` 目录、有分片时静默覆盖、拆完不说去哪。任务化把所有“看不见”的状态变成可查询、可取消、可续接。
- 契约：
  - 新增 2 条路由（快照 routes 102→**104**、endpoints 88→**90**）：`GET /pdfdesk/split/status`、`POST /pdfdesk/split/cancel`；`POST /pdfdesk/split` 的请求体新增 `mode` / `pages` / `conflict`（旧的 `{book, ranges}` 仍然可用，缺省 `mode:'cuts'`、无 `conflict`）。
  - 响应从 `{ok, outDir, output}` 变为 `{ok, started, job, outDir, libraryId, indexed}` 或 `{ok, started:false, conflict:true, conflicts, outDir, libraryId, indexed}` 或 `{ok, started:false, running:true, job, ...}`——**旧客户端不再兼容**（仓库内只有本插件客户端；已随 1.7.0 一起发布）。
  - locale 快照 zh 1185→**1213**、en 1183→**1211**；localStorage 仍 48；无存储 schema 变化、无 `cordis.patch.yml` 变化。
  - 进度文件写在 `<dataDir>/split-jobs/`，任务结束即删；任务表在 Host 重启后清空（已写出的分片仍在磁盘上）。
- 验证：
  - `node test\split-plan.test.mjs` → 0（52 条）；仓库测试 **28 个全 0**。
  - 构建 0（`client.js` **1 454.3 KB**）；`client-build` 16 条 0；`check-client-modules`（115 文件）/ `check-hook-bindings`（11 hook / 99 名；3 pane / **160** props）/ `check-imports`（198 模块 668 边）/ `check-routes` / `arch-snapshot` 全 0。
  - Host：`node --check` 全部 0；`host-test` 0；`call-handlers` **77** handler / 0 ReferenceError；`deep-render` → `WorkbenchPage: ok`；`load-client` → `plugin ok`；`check-keys` / `check-deps` 0；59 脚本 **0 delta**（29.5 s）；`change-record-test` PASS。
  - 仓库外 `.dsh-scratch/split-job-e2e.mjs` → 10 条全过（真实 Python 拆分 + 取消清理）。
- 风险 / 未覆盖：
  - **删除半成品只看名字**：取消时只删 `_cNN_` 形状、且运行前不存在的文件；若 Python 在 `part.save()` 中途被 kill，可能留下一个不完整但名字合法的文件——已在取消时删除；若删除失败（文件被占用），面板不报错，需要手动清理。
  - **任务表在内存**：Host 重启后正在拆的任务没人管（子进程会随 Host 退出？不一定），重开面板看到 `job:null`；磁盘上可能留下半套分片。没有做“启动时清理孤儿任务”。
  - **索引库只提示不重建**：`indexed:true` 时结果弹窗说明要重建索引，没实现自动重建（交接允许“至少 toast + 文档”）。
  - **跨库竞态只覆盖“完成后才切库”**：面板打开时库不能切换（背景 inert），真正可能发生的是关闭面板后在别处切库再回来；此时 `libraryId` 不匹配，只提示不写书架。
  - **每页模式没有二次确认**：500 页的书会立刻写 500 个文件，面板只显示「共 N 份」；取消可停。
  - **真机未测**：进度条、取消按钮、冲突弹窗、Tab 陷阱和 inert 都只有 SSR/静态与 Host e2e 证据，需要重启 DSH 手测一次。
- 用户可见：拆分变成后台任务——面板上能看到「正在拆分 3/12 份 · 已用 12 秒」，可以随时取消（取消会清掉这次写了一半的文件）；大书可用「每页一份」一键拆；也可以直接手填「1-10,11-20」的页码范围（和剪刀双向同步）；目标目录已有上次拆分的同名文件时，会先问「覆盖 / 换个目录 / 取消」，不再静默覆盖，第二次拆同一本书也不会再跑到 `书名@hash` 目录；拆完会说明结果进了几个书架、没进书架时给出「显示『未命名拆分』」的开关，索引书库会提醒重建索引；拆分中关闭面板会先确认，任务在后台继续，重开面板能接上进度。
- **CHANGELOG 草稿**：拆分现在是后台任务：能看到进度和已用时间，可以随时取消；一本书可以「每页一份」一键拆，也可以手填页码范围；目标目录已有旧分片时会先问覆盖还是换个目录，第二次拆同一本书不再生成 `@hash` 目录；拆完会告诉你结果去了哪、怎么在书架上看到它。

## T-20261201-U7 · 导入导出补齐：拖拽导入与取消、回收站列表还原、导入前快照还原、任务清理、警告与文案（工作区，未提交）

- 用户要求（交接第十一页 §4.4 / §5 U7）：拖拽导入；回收站列表 + 还原；导入前快照列表 + 还原；翻译任务状态清理入口；导入向导 warnings 逐条显示；迁移包导入后刷新；`dataSizeHint` 文案与实际不符要修；导入可取消（大文件/多文件 + 向导阶段）；`kind=book-zip` 确认去留。
- 入口（Host）：
  - `src/host/trash-store.js`（新增）：`toTrash()`、`listTrash()`、`restoreTrashEntry()`。每次移入回收站写同名 sidecar `<entry>.trash.json`（`from/name/kind/bucket/at`），列表据此给出「原位置」；没有 sidecar 的旧条目退回历史猜测（目录→`分片/<名>`，PDF→`整本/<名>`）。还原按记录回到原位，同名不覆盖（`-2`、`-3`…），跨盘 `EXDEV` 退回复制+删除。
  - `src/host/routes/trash.js`：四处移入回收站（整本、分片目录、译文、产物）改走 `toTrash()`（译文仍进 `回收站/译文/`）；新增 `GET /pdfdesk/trash`（列条目）与 `POST /pdfdesk/trash/restore`（`{entry}` / `{entries}`）。
  - `src/host/import-snapshots.js`（新增）：`listImportSnapshots()` 列 `backup/pre-import-*`（时间、文件数、字节、是否有原路径记录）；`restoreImportSnapshot()` 按 `targets.json` 还原，**先把当前文件复制到 `backup/restore-<时间>/`**，再写回；旧快照没有记录时以 `no-targets` 拒绝，不猜。
  - `src/host/backup.js`：`importBackup()` 覆盖前写 `pre-import-<stamp>/targets.json`（`index → 绝对路径`）。保留 3 份的规则不变；旧快照没有该文件。
  - `src/host/routes/storage.js`：新增 `GET /pdfdesk/import-snapshots` 与 `POST /pdfdesk/import-snapshots/restore`。
  - `src/host/routes/imports.js`：`kind=book-zip` 保留并注明是旧页面兼容分支（当前客户端不再发送；ZIP 走 `/imports/stage` 的向导）。
- 入口（客户端）：
  - `src/client/features/shelf/import.js`：`importFiles` 拆出 `importFileList(files)`（拖拽与选择共用），上传带 `AbortController`，新增 `cancelImport()`（中断在途请求，已导入的保留）；中断时提示「已取消导入」。
  - `src/client/app/panes/shelf.js`：书架/书库页根节点接管 `dragenter/dragover/dragleave/drop`——文件落下即导入当前书库，`data-drop` 触发布局高亮与提示条；拖入文件夹（`webkitGetAsEntry().isDirectory`）直接拒绝并提示；`importBusy` 时标题栏给「取消导入」。高亮用 DOM 属性而非 state，保持该 pane 无 hook（渲染探针直接调用它）。
  - `src/client/features/settings/dialog.js`：数据页新增「回收站」（列表、逐项还原、全部还原、刷新、原位置提示）与「导入前快照」（列表、还原、旧快照说明）；保留期那行加「清理 N 天前已完成的任务」（复用 `storage/prune target:'jobs'`，确认文案说明不动运行中的任务）；迁移包导入成功后刷新快照列表并调用 `reload()`（显示「书库已刷新」）、显示 `warnings` 与 `libraryStateMissing`；`dataSizeHint` 改为「会话记录总是包含，字体可选」，不再提不存在的开关。
  - `src/client/features/split/import-wizard.js`：warnings 改成逐条列表（最多 8 条 + 「还有 N 条」）；apply 报告的 warnings 同样显示；stage/inspect 期间给「取消上传」（AbortController），取消后显示「已取消上传」。
  - `src/client/app/use-workbench.js`：`paneProps` 增 `cancelImport` / `importBusy` / `onDropFiles`（`importFileList`）。
  - `src/client/app/theme.js`：`.md-inner[data-drop]` 描边与提示条、`.md-trash-list` 行布局。
  - `src/client/shared/locale.js`：中英各 **32** 条（回收站 12、快照 7、导入取消/拖拽 5、任务清理 2、数据 3、向导 2、`dataSizeHint` 改写）。
  - `test/trash-restore.test.mjs`（新增，21 条）：真实临时书库——sidecar 写入、列出（大小/原位置）、还原回原位、同名 `-2`、译文桶回章节目录、旧条目猜测与还原；快照——列出、还原、先备份当前文件、旧快照 `no-targets` 拒绝。
- 原因：回收站与导入快照此前都是**只进不出**（只能清空 / 只能写），一次误删或一次「覆盖」导入就没有回头路；导入没有取消，大文件传一半只能等；`dataSizeHint` 指向一个不存在的复选框，用户无从勾选。
- 契约：
  - 新增 **4 条路由**（快照 routes 104→**108**、endpoints 90→**94**）：`GET /pdfdesk/trash`、`POST /pdfdesk/trash/restore`、`GET /pdfdesk/import-snapshots`、`POST /pdfdesk/import-snapshots/restore`。
  - 垃圾回收站新增 sidecar 文件（`<entry>.trash.json`），`backup/pre-import-<stamp>/targets.json` 新增；两者都是**新增文件**，旧数据与旧条目仍可读（无 sidecar 时走猜测）。
  - `/pdfdesk/imports` 的 `kind=book-zip` 分支保留（兼容旧页面），当前客户端不可达，未删除。
  - locale 快照 zh 1213→**1245**、en 1211→**1243**；localStorage 仍 48；无存储 schema 版本变化。
- 验证：
  - `node test\trash-restore.test.mjs` → 0（21 条）；仓库测试 **29 个全 0**。
  - 构建 0（`client.js` **1 474.8 KB**）；`client-build` 16 条 0；`panes-render` 3 pane 0（拖拽高亮改成 DOM 属性后该 pane 仍无 hook）。
  - `check-client-modules`（115 文件）/ `check-hook-bindings`（11 hook / 101 名；3 pane / **163** props）/ `check-imports`（200 模块 670 边）/ `check-routes` / `arch-snapshot` 全 0；Host 全部 `node --check` 0。
  - `host-test` 0；`call-handlers` **79** handler / 0 ReferenceError；`deep-render` → `WorkbenchPage: ok`；`load-client` → `plugin ok`；`check-keys` / `check-deps` 0；59 脚本 **0 delta**（38.3 s）；`change-record-test` PASS。
  - 仓库外 `.dsh-scratch/split-job-e2e.mjs` 10 条仍全过（U6 的拆分任务未被本轮影响）。
- 风险 / 未覆盖：
  - **旧回收站条目只能猜落点**：没有 sidecar 的条目按「目录→分片、PDF→整本」还原，译文类旧条目会落在 `整本/`，需要手动移动。
  - **快照只剩最后 3 段路径**：`targets.json` 记录绝对路径，但快照内容本身按「末 3 段」存放；如果两个不同根下有同末 3 段的文件，快照内容会互相覆盖（概率很低，属既有快照布局限制）。
  - **还原不校验内容哈希**：快照内容按原样拷回，损坏的快照不会被发现。
  - **拖拽只接收文件**：拖入文件夹被拒绝；Safari 的 `webkitGetAsEntry` 为空时按文件处理，空文件夹会被当作“没有文件”拒绝。
  - **取消只中断上传本身**：已 POST 完、Host 正在写文件的那一个请求不会被取消（导入是逐文件的短请求）。
  - **真机未测**：拖拽高亮、取消按钮、回收站/快照列表与还原、向导取消都只有模块测试与构建级证据。
- 用户可见：可以把文件直接拖到书架/书库页导入；导入大文件时标题栏出现「取消导入」；设置 → 数据多了「回收站」和「导入前快照」两节——能看见删掉的书/译文去哪了并一键还原（同名自动加 -2，不覆盖），能看见迁移包覆盖前的快照并还原（还原前会再备份一次当前文件）；还能清理已结束的翻译/导出任务记录；向导的警告逐条列出，上传中可取消；迁移包导入后书库自动刷新。
- **CHANGELOG 草稿**：文件现在可以直接拖进书架导入；导入过程中可以随时取消。设置里新增「回收站」和「导入前快照」：删掉的书、译文、产物能看见原位置并一键还原（同名不会覆盖，自动加 -2），迁移包覆盖前的快照也能还原（还原前先备份当前文件）。另外可以清理已结束的任务记录，导入向导的警告会逐条列出，迁移包导入后书库会自动刷新。

## T-20261202-X1 · 习题 PDF 固定版式：新增 `规范/04`、习题默认出 PDF、无 TeX 降级（工作区，未提交）

- 用户要求（2026-12-02）：以《代数学基础》第二章 习题一 解答 为样板，把版式固定成「习题对话生成 PDF」的通用格式；习题**默认出 PDF**；有 LaTeX 用 LaTeX，没有时给建议。补充：解答仍先在对话里进行（尤其用户问「哪里不会」），生成后询问是否把不懂的点总结进解答。
- 入口：
  - `tools/规范/04_习题PDF格式.md`（新增）：版式令牌（A4 / 11pt / 页边距 / 主色 `RGB(28,52,94)` / 浅底 `RGB(244,244,241)`）、结构（题头三行 + 1.1pt 横线、题干框、证明 □、说明、补注框、要点小结表）、`\handouttitle` 五参数模板、答案版、编译命令、无 TeX 降级顺序、交付自检。
  - `tools/规范/03_习题解答.md`：改成「先对话讲、讲完默认出 PDF」；新增「你说『哪里不会』」与第 4 步出 PDF（生成后询问是否收进 PDF）；保留裁图三步与硬禁止。
  - `tools/规范/00_共同约定.md` §2：任务②③拆开——②不写文件，③默认出 PDF。
  - `tools/AGENTS.md`：意图表「做习题」加 04；硬规则 4 改为「习题在对话里讲、讲完默认出 PDF」。
  - `src/host/toolkit.js`：`TOOLKIT_FILES` 增 `规范/04_习题PDF格式.md`，新书库安装工具时一并带上。
- 原因：此前每份习题 PDF 都临场写 preamble，字号、颜色、页眉、框线各写各的，版式会漂；旧规范还写着「不写文件」，与「默认出 PDF」直接冲突。模板取自 2026-12-02 的习题一 解答（`缓存\pdfbuild\preamble.tex`），抽成 5 参数题头 + 通用环境。
- 契约：只动规范文本与工具清单；无路由、locale、存储、组件接口变化；`TOOLKIT_FILES` 多一项（安装工具时多拷一个 md）。
- 验证：
  - 把习题一 正文套进 04 的模板重编，与原 PDF **7 页逐像素 diff=0**（pdftoppm 130 dpi + PIL 比对；对照组原 `handout.tex` 重编同样逐页 diff=0）。
  - 习题二（`缓存\pdfbuild\ex2.tex`）用同一模板 + 5 参题头重编，与既有 PDF **3 页逐像素 diff=0**，证明模板不绑定某一讲。
  - 04 第 6 节两段代码块按文档拼成 `handout.tex`，xelatex 两遍退出码 0（1 页）。
  - `node --check src\host\toolkit.js` → 0；`node scripts\arch-snapshot.mjs` → 0（routes=108 / endpoints=94 / zh=1245 / en=1243 不变）；`node scripts\check-routes.mjs` → 0。
- 风险 / 未覆盖：
  - 书库侧仍是手工复制（仓库为源）：本次同步 `AGENTS.md`、`工具/AGENTS.md`、`规范/00`、`规范/03`、`规范/04` 到 `D:\长期文件\数学文件拆分稿\`。
  - 04 §8 的 TinyTeX / Tectonic 命令未在本机实跑（本机已有 TeX Live 2025）；首次真机降级时按那一节走一遍再定稿。
  - Tectonic 对中文字体名的解析不保证，文档已写明「找不到就显式指字体文件」。
- 用户可见：以后说「做习题」，解答先在对话里讲，讲完自动出一份与《代数学基础》第二章 习题一 解答 同版式的 PDF；生成后会问要不要把这轮没懂的点也写进去。没装 TeX 的机器按规范里的顺序降级（TinyTeX → Tectonic → Typst/HTML）。
- **CHANGELOG 草稿**：习题解答现在会自动生成 PDF，版式与《代数学基础》第二章 习题一 解答 完全一致（题头、题干框、证明、说明/补注、要点小结）。解答仍然先在对话里讲；出完 PDF 会问你要不要把这轮没懂的地方也收进去。没装 TeX 的机器按规范里的降级顺序处理。

## T-20261202-X2 · 习题改成 PDF-first；无 LaTeX 时走插件自带 Typst（工作区，未提交）

- 用户要求（2026-12-02，第二轮）：不要再在对话里先给答案（同一份解答出两遍），**解答直接写进 PDF**，用户说「不要 PDF」时才在对话里给；没有 LaTeX 时用 **Typst**，且要复用插件现有的东西。
- 入口：
  - `tools/规范/03_习题解答.md`：删掉「先在对话给答案」；改为「解在草稿 → 直接出 PDF → 对话只留路径」；对话只保留两种情况（用户说不要 PDF / 追问），追问答完再问要不要补进 PDF。
  - `tools/规范/04_习题PDF格式.md`：§1 改为 PDF-first；§7 增加引擎选择（xelatex 在 PATH 就用 LaTeX）；§8 重写为「用插件自带的 Typst」——查找顺序与 `src/host/engine.js` 一致（`工具\typst` → `%LOCALAPPDATA%\dsh-pdf-workbench\typst` → PATH），整段 Typst 模板照抄（页眉/页脚/题头/题干框/证明 □/说明/补注框/小结表），并列出 4 条已知差异与编译命令；TinyTeX 降为「要 100% 版式再补」。
  - `tools/规范/00_共同约定.md` §2、`tools/AGENTS.md` 规则 4：同步改成「解答直接写进 PDF，对话只留路径」。
- 原因：上一版仍要求「先在对话里讲」，同一份解答出两遍；插件已自带 Typst 一键安装与定位（`src/host/typst-install.js`、`src/host/engine.js`），没必要再让用户 winget 或另装 Tectonic。
- 契约：仍只有规范文本；`src/host/toolkit.js` 的 04 已在 X1 登记，本轮无新增代码。
- 验证：
  - 04 §8 的 Typst 模板整段抽出，用 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe`（0.15.1）编译 → 退出码 0、1 页。
  - 同一模板排「习题一」第 1 题样张：题头、题干框、证明 □、说明、补注框、页眉（首页隐藏）、页码、要点小结表均还原；数学字体与行距和 LaTeX 版有可见差异（已在 §8 写明）。
  - 书库同步后 03/04/AGENTS 与仓库哈希一致；`00` 的 §2 与仓库文本一致。
- 风险 / 未覆盖：
  - Typst 版只排了样张，没有把「习题一」整篇 7 页重排，断页与总页数未对比。
  - Typst 的公式编号粒度比 LaTeX 粗（整节），已在文档标注为已知差异。
  - 别的机器没装 Typst 时，需先点设置 → 环境的「安装 Typst」。
- 用户可见：说「做习题」时不再在对话里重复答案，直接给 PDF 路径；没装 TeX 的机器用插件自带的 Typst 也能出同款 PDF（版面九成）。
- **CHANGELOG 草稿**：习题解答不再在对话里重复一遍，直接生成 PDF；没有 LaTeX 的机器自动改用插件自带的 Typst，版式不变。

## T-20261202-X3 · 取消苏格拉底人格（苏格拉底模式）：答疑 + 导读已覆盖（工作区，未提交）

- 用户要求（2026-12-02）：取消苏格拉底模式，答疑和导读已经覆盖功能。
- 入口（删除）：
  - `src/client/features/sessions/state.js`：`socraticEnabled`、`seedQaPersona`、`personaPrompt` 及导出；`SOCRATIC_KEY`、`request`/`format` 两个随之无用的 import。
  - `src/client/features/sessions/persona.js`（整文件删除）：`QaPersonaSeat`；`src/client/app/plugin.js` 的 composer 槽位注册与 import。
  - 调用点：`create.js`（两处人格读取、`persona` 变量、`personaFailed`、`qa-persona` 标记）、`navigation.js`（续会话回填）、`side.js`（侧栏续开答疑）。
  - `inject.js`：`sessionSeedText` 的 `persona` 参数与注入。
  - 设置 UI：`features/settings/dialog.js` 的开关行；`app/panes/dialogs.js` 的 `socratic`/`onSocratic`/`SOCRATIC_KEY`；`use-workbench.js` 的 state 与返回值。
  - locale：`socraticToggle`/`socraticHint`/`personaFailed`（中英各 3 条）；`storage-keys.js`：`SOCRATIC_KEY`。
  - Host：`src/host/routes/environment.js` 删 `GET /pdfdesk/qa-persona`；`contracts.js` 的 `LIBRARY_FREE` 去该路径；模块注释同步。
- 契约变化：routes 108→**107**、endpoints 94→**93**、locale zh 1245→**1242** / en 1243→**1240**、localStorage 48→**46**（`pdfdesk:socratic` 与 `pdfdesk:qa-persona:` 前缀）。
- 保留：用户本地 `~/.dsh/pdfdesk/qa-persona.md` 不删，仍在备份清单 `PLUGIN_STATE_FILES` 里；旧会话历史里已注入的人格文本保留。
- 验证：
  - `node scripts\build-client.mjs --out client.js` → 0（**1469.0 KB**；esbuild 在沙箱里 spawn EPERM，需完整权限执行）。
  - `node --check client.js` / `index.js` → 0；`arch-snapshot`（107/93/1242/1240/46）、`check-routes`、`check-imports`（199 模块 664 边）、`client-build`、`client-modules`、`hook-bindings`、`settings-tabs`、`tools`、`events`、`figure-types` 全 0。
- 风险：浏览器端改动不能热更新，需重新打包安装并重启 DSH；旧会话的草稿里若已有「苏格拉底式」块，不会被清理（历史文本）。
- 用户可见：设置 → 阅读里不再有「答疑苏格拉底人格」开关；答疑会话不再自动注入 `qa-persona.md` 的内容。

## T-20261202-X4 · 答疑/导读规范拆分：02 重写、新增 05（文档，未提交）

- 用户要求：答疑要快、准、狠（正在读、知道卡点的人）；导读是地图和动机，独立成一项；答疑不再注入当前页；导读默认出 PDF、用习题版式。
- 入口：
  - `tools/规范/02_答疑.md` 重写：第一段即答案；五格结构；大问题先拆（条件/结论/作用）再列可接着问的小问题；封顶 500 字；只在没讲完时留展开口子；禁反问/标题堆叠/变更汇报。
  - `tools/规范/05_导读.md` 新增：入口与粒度、交付（PDF/覆盖）、结构（导语/三个入口/停靠点/边界/疑问补充）、引入标准、与答疑/习题分界、长文。
  - `tools/规范/00_共同约定.md` §2 加「任务④：导读默认出 PDF」；`tools/AGENTS.md` 分发表加「导读」一行；`src/host/toolkit.js` 增 `规范/05_导读.md`。
- 契约：文档 + 工具清单一行；不影响路由/locale/存储。
- 验证：`node --check src\host\toolkit.js` → 0；`arch-snapshot` 不变。
- 风险：「＋导读」按钮/会话类型尚未实现（属 21 条需求批次），当前 05 只是规范。
- 用户可见：答疑回答变短、直接；导读成为独立入口（入口待实现）。

## T-20261202-B1a · 阅读键位：连续模式 ←→ 只横向滚、不翻页（工作区，未提交）

- 用户要求：2026-12-02 需求批次第 1 条——↑↓ 滚动、←→ 翻页且**只单页**；连续模式 ←→ 禁掉，只留横向滚动。
- 入口：`src/client/features/reader/panel.js` 的阅读器 `keydown` effect（`onKeyDown` 的 `prevPage` / `nextPage` 分支）。
- 改动：
  - 单页模式保持原行为：`readerPrev()` / `readerNext()`。
  - 连续模式下不再翻页；`ArrowLeft` / `ArrowRight` 对 `.md-reader-stage` 调用 `scrollBy({ left: ±96, behavior: 'auto' })`。
  - 其它绑定到翻页动作的键（如 `PageUp` / `PageDown`）在连续模式保持 inert，避免跳页丢掉滚动位置。
- 原因：连续模式按页跳会丢掉正在读的滚动位置；这样同时满足「←→ 只翻单页」和「连续模式只留横向滚动」。
- 契约：只改客户端键位派发；无路由、locale、存储键、组件接口变化。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1469.4 KB**；esbuild 在沙箱 spawn EPERM，用完整权限执行）。
  - `node --check client.js` → 0。
  - `node test/client-build.test.mjs` → 16 条 0；`node test/client-modules.test.mjs` → 9 条 0；`node test/hook-bindings.test.mjs` → 32 条 0。
  - `node scripts/arch-snapshot.mjs` → 0（routes=107 / source=modules / prefix=2 / zh=1242 / en=1240 / localStorage=46 / endpoints=93）；`node scripts/check-routes.mjs` → 0（19 files / 36 context names）。
  - `.dsh-scratch/check-keys.mjs` → 0；`check-deps.mjs` → 0。
  - 仓库外 `shortcuts-test.mjs` 原脚本按手写 `const`/单引号/带括号表达式提取，构建产物是 `var`/双引号/去括号，先报 `SHORTCUT_ACTIONS not found`，后报 capture/redo 断言；**只更新了测试的提取与文本比对，未改产品行为**，更新后 `SHORTCUTS OK`。
- 风险 / 未覆盖：
  - 需重启 DSH 真机手测：单页 `←→` 正常翻页；连续模式 `←→` 横向滚、不跳页；`PageUp/PageDown` 在连续模式不翻页（有意）。
  - 横向可滚距离取决于列宽与页面宽度，窄屏可能滚不动；触控板横向滚动不受影响。
  - 需求 16 的单页滚轮钳制、手型拖拽边界**不在本单元**，仍待做。
- 用户可见：连续阅读时按 `←→` 不再跳页，改为左右挪动页面；单页翻页不变。
- **CHANGELOG 草稿**：连续模式下左右方向键改为横向滚动，不再翻页；单页模式仍用 ←→ 翻页。

## T-20261202-B1b · 右侧预览单页滚动：固定画布边界、按墨迹钳制（工作区，未提交）

- 用户要求：2026-12-02 需求批次第 16 条——右侧预览单页滚轮按「页面 + 最后一笔墨迹」的实际高度钳制，不出现大片空白；手型拖拽保留，但有边界。
- 入口：`src/client/features/reader/side.js` 的 `SidePdfView` 内 `PdfViewer` 参数。
- 根因：
  - 单页模式把 `sideBounds`（`PlaneBounds`，左右各 5 页、上下各 1 页的共享画布边）作为页面子节点渲染；它是一个绝对定位、`overflow: visible` 的盒子，会把滚动容器的可滚动区域撑到整个画布，滚轮因此能滚进大片空白。`view.js` 的 `PlaneBounds` 注释本来就写明 fixed 模式的目的就是「让上下两页空白不变成可滚动区域」，但侧栏单页没用 fixed。
  - `panNeeds` 一直传 `null`，手型工具按 `plane.clampPan` 的默认画布边（上下各一页）移动页面；即使页面上没有任何墨迹，也能把页面拖出空白。`sidePanNeeds` 已经算好，但是死代码。
- 改动：
  - 单页模式改为 `stableHost: true` + `onExpandPlane: expandSidePlane`，由 `PdfViewer` 把画布边固定在滚动容器外（与主阅读器同一套 `PlaneBounds fixed`），不再计入滚动高度；连续模式的 `overlay` 仍保留 `sideBounds`，画布边照常显示。
  - `children` 去掉 `sideBounds`，只留页面自己的 `masksLayer` / `annotLayer` / `editLayer` / `questionLayer`。
  - `panNeeds` 改为 `mode === 'single' ? sidePanNeeds : null`；手型工具在单页模式按本页墨迹的上下越界量钳制，没有墨迹时上下不动；连续模式不受影响。
- 原因：滚动区域应只包含页面和真实墨迹；画布边是交互提示，不是内容。手型工具也不该在空白处无限拖。
- 契约：只改客户端 `SidePdfView` 的 `PdfViewer` 参数；无路由/locale/存储键变化。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1470.1 KB**）。
  - `node --check client.js` → 0；`client-build` 16 条 0；`client-modules` 9 条 0；`hook-bindings` 32 条 0；`arch-snapshot`（107/93/1242/1240/46）0；`check-routes` 0。
  - 新增仓库外 `.dsh-scratch/b1b-side-scroll-test.mjs` 8 条 → 0：`panNeeds` 接 `sidePanNeeds`、`stableHost`/`onExpandPlane` 接线、`children` 不再含 `sideBounds`、连续 `overlay` 仍含 `sideBounds`、`PdfViewer` 仍画 fixed 画布边；三组反证（改回 `panNeeds: null`、把 `sideBounds` 放回 `children`、去掉 fixed）都能被抓住。
  - 仓库外 `reader-ui-geometry-test.mjs` / `side-page-drift-test.mjs` 仍红，读的是构建产物的旧文本假设：`reader-ui` 按单引号/旧类名匹配，构建产物是双引号；`side-page-drift` 用 `SidePdfView` → `SideTitle` 的顺序切段，而构建产物里 `SideTitle` 在前，切段为空。**这两条是测试提取陈旧，不是本次产品行为失败**；本次未改这两个脚本，真机手感仍需手测。
- 风险 / 未覆盖：
  - 需重启 DSH 真机手测：右栏单页滚到底/顶不出现大片空白；画布虚线框与四角「+」仍在；手型工具在有墨迹时能拖到墨迹边缘、无墨迹时上下不动；连续模式画布边与滚动不受影响。
  - 主阅读器单页原本就用 fixed 画布边 + `panNeeds`，本单元未改；如果真机主阅读器仍有空白，另开单元按同一思路查。
  - `SidePdfView` 多了 `.md-reader-stage-host` 包裹层；CSS 已有 `.md-side-body > .md-reader-stage-host` 规则，但真机仍要看右栏窄宽/工具栏隐藏两态。
- 用户可见：右侧预览单页滚到页底就停，不再滚出大片空白；手型拖动在空白处不再无限滑。
- **CHANGELOG 草稿**：右侧预览的单页滚动现在只按页面和真实笔迹的高度停住，不再出现大片空白；手型拖动也只在有内容的地方移动。

## T-20261202-B2a · 番茄钟设置页、长休息、提示音与红圈内缩（工作区，未提交）

- 用户要求：2026-12-02 需求批次第 5、13、19 条——DSH 设置新增「番茄钟」页签；提示音可关、可选音效；长休息默认 4 个番茄后 15 分钟、可改；胶囊红圈缩到离边约 3px（面板大圈不动）；番茄结束后大数字回到设置的专注时长，先提交再刷新统计。
- 入口：
  - 新增 `src/client/features/settings/clock.js` 的 `ClockPane`：专注/短休息/长休息间隔/长休息时长、提示音、音效、恢复默认、当前摘要。
  - `src/client/features/settings/tabs.js` 增 `clock` 页签；`settings/dialog.js` 的 tab 链增 `tab === 'clock' ? h(ClockPane)`；`shared/locale.js` zh/en 各 14 个文案键。
  - `packages/study-clock/client.js`：`DEFAULT_SETTINGS` / `normalizeSettings` / `readSettings` / `saveSettings` 扩成 6 字段；`chime(sound, phase)` 两种音效、专注/休息两个节点；`useEngine` 的 `plan` 改为 state，加 `roundRef`、长休息选择、休息结束轮次 +1、结束回填与 `flushQueue().then(refreshStats)`；面板加音效下拉，胶囊圈改 44×44 / r=18。
  - `src/client/shared/events.js` 增 `STUDY_CLOCK_SETTINGS_EVENT = 'study-clock:settings-changed'`；`shared/storage-keys.js` 增 `STUDY_CLOCK_SETTINGS_KEY = 'study-clock:settings'`。
  - 主插件设置页与胶囊通过同一个 localStorage 键 + 同一个 CustomEvent 双向同步；胶囊自己的 ⚙ 仍可改专注时长/提示音。
- 原因：番茄钟之前只有 `{focusMin, alert}`，长休息写死 5 分钟、`round` 写死 1、结束时数字停在 00:00；设置也没有 DSH 入口。圈贴边是 `inset:-1px` + r=21 的视觉问题。
- 契约：
  - **新增**设置页签 `clock`；`settings-tabs` 注册表从 9 项变 10 项。
  - **新增**跨包事件 `study-clock:settings-changed` 与跨包 localStorage 键 `study-clock:settings`（主插件快照从 46 变 47）。
  - locale zh 1242 → **1256** / en 1240 → **1254**（各 +14）；路由/端点不变。
  - 番茄钟记录 schema 不变：`start.plan` 仍可带旧字段，新增 `plan.long` 只是附加信息；旧记录 replay 不受影响。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1478.0 KB**）。
  - `node --check client.js` / `packages/study-clock/client.js` / `settings/clock.js` / `dialog.js` / `events.js` / `locale.js` / `tabs.js` → 0。
  - `client-build` 16 条、`settings-tabs` 27 条、`events` 17 条、`client-modules` 9 条、`hook-bindings` 32 条 → 0；`check-keys` zh/en 无缺失。
  - 新增仓库外 `.dsh-scratch/b2a-clock-test.mjs` 15 条 → 0：6 字段设置、逐字段 clamp、长休息选择、两节点音效、休息后轮次 +1、先提交后刷新、胶囊 44/r=18、页签注册与渲染、跨包键/事件、五个设置行、双语 14 键；三组反证（去掉长休息选择、去掉选中音效、改回 r=21）都能被抓住。
  - `arch-snapshot` 预期 diff：locale +14 各、localStorage +1；确认后用 `--write` 更新快照。
- 风险 / 未覆盖：
  - 需重启 DSH 真机手测：设置 → 番茄钟页签出现且能改；胶囊 ⚙ 与设置页双向同步；第 4 个番茄后进入 15 分钟长休息；休息结束回到专注时长且今日统计刷新；提示音开关/两种音效；胶囊红圈离边约 3px（面板大圈不变）。
  - 音频自动播放策略可能让第一次提示音无声；需要用户手势后才能播放，属浏览器行为，必要时再补。
  - 设置页多一个页签，窄屏下设置侧栏可能更挤；真机看 1280/1600/1920。
  - 需求 6（换书归属/选书几秒不计）与 9（净阅读算法不改只记录）**不在本单元**，B2b 做。
  - 面板 ⚙ 仍保留专注/提示音，和设置页有重叠；按交接「保留但精简」，本轮没有删，避免一次改两个界面。
- 用户可见：设置里多了「番茄钟」，能改专注/短休息/长休息、开关提示音并选音效；第 4 个番茄后会自动进入长休息；结束后数字回到专注时长，统计随即刷新；胶囊红圈不再贴边。
- **CHANGELOG 草稿**：设置新增「番茄钟」页签，可改专注时长、短休息、长休息间隔与时长，提示音可关并可选「轻提示/清脆」；番茄结束后会回到设置的专注时长并刷新统计，第 4 个番茄后进入长休息；右上角胶囊的计时圈向内收了约 3px。

## T-20261202-B2b · 换书计时归属：时间记到新书、书架几秒不记旧书（工作区，未提交）

- 用户要求：2026-12-02 需求批次第 6、9 条——换书计时不断、时间记到新书；退回书架选书的几秒不算；净阅读算法**不改**（现状少是因为停在一页超 10 分钟被记成离开，不是算法错）。
- 入口：
  - `packages/study-clock/client.js`：`closeSegment` 的 segment 事件继续带 `book`；新增「书/章变化立即切 segment」effect——`readingBookId` / `readingChapterCode` 变时先 `closeSegment(Date.now())`，再把 `segRef.current.book` 和 `kind` 换成当前书；不足 200ms 的切换不写事件，但书/kind 仍换。
  - `packages/study-clock/store.js`：`replay` 给每个 segment 记 `byBook[book.id]`（reading / away 分开），`segmentEvents` 计数；`book: null` 表示书架，不归旧书；老日志没有 `book` 字段时回退到 start 的 book。
  - `aggregate`：每日总数不变；每本书从自己的 `byBook` 累加净阅读/离开；番茄只记一次，记给阅读时间最多的主书；空会话（有 end 无 segment）仍按旧行为记给 start 的 book。
- 原因：之前 `replay` 只认 `start.book`，忽略 segment 上的 `book`；一次番茄跨两本书时，第二本书的阅读时间和番茄都被记到第一本。书架期间如果 segment 未及时关闭，几秒钟也会被记成旧书的阅读。
- 契约：
  - 记录 schema 兼容：`start.book`、`segment` 原有字段不变；新增的 `byBook` 只是 replay 内存结构，不写盘；老日志按旧规则回退。
  - 无路由/locale/localStorage/UI 变化；`client.js` 不需要重编（只改 `packages/study-clock`）。
- 验证：
  - `node --check packages/study-clock/client.js` / `store.js` → 0。
  - 新增仓库外 `.dsh-scratch/b2b-book-attribution-test.mjs` 13 条 → 0：同一番茄 A 60s + B 30s → A 60s/B 30s、番茄只记 A；书架 10s 不进书、仍计入当日 away；老日志回退 start book；空会话仍记 interrupted；静态反证（去掉 `byBook` 写入）能抓住。
  - `arch-snapshot` 不变（107/93/1256/1254/47）；B2a 15 条仍 0。
- 风险 / 未覆盖：
  - 需真机手测：专注中从 A 书切到 B 书，B 书拿到切换后的时间；回书架停留几秒再开 B，书架秒数不进 A；番茄数只加一次。
  - 番茄归属用「阅读时间最多的主书」，跨书番茄不会给两本书各加一个；如果用户希望按结束时的书计数，需再定口径。
  - 净阅读算法未改；#9 只做了「不改」的静态确认与记录，未重构 `useReading` 的 10 分钟离开判定。
  - `study-clock-ui-test.mjs` 仍按旧构建文本/旧热力图代码匹配，红 14 条；与 B2b 无关，属陈旧测试，未改。
- 用户可见：一个番茄里换书，时间会分别记到各自的书；回书架挑书的那几秒不再记到上一本书；番茄仍只算一次。
- **CHANGELOG 草稿**：番茄钟现在会把一次专注里换书前后的时间分别记到对应的书；回书架选书的几秒不再算到上一本书里；番茄数仍只计一次。

## T-20261202-B3a · 五个色板接自定义色盘（ColorField 复用，工作区未提交）

- 用户要求：2026-12-02 需求批次第 2 条——固定色板 + 自定义色盘入口（复用 `ColorField`），画笔/荧光笔/文字/形状填充/白纸都接。
- 入口：
  - `src/client/features/ink/controls.js` 新增并导出 `ColorFieldButton`：色板末尾一个「＋」，`inline` 时在下方展开共享 `ColorField`，否则用 `KitModal` 打开同一个 `ColorField`；`onChange` 直接写回。
  - 接点：`NoteStyleControls` 的文字颜色、`PenStyleControls` 的普通笔与荧光笔、`reader.js` 的笔回退色板/选中形状描边/形状填充、`blanks.js` 的白纸色板。
  - `theme.js` 增 `.md-color-custom-add` 与 `.md-color-inline`；`.md-selection-panel` / `.md-note-style-popover` 加 `max-height` + `overflow-y:auto`，避免展开色盘后超出视口。
  - `locale.js` zh/en 各 1 个 `annotCustomColor`（1256→**1257** / 1254→**1255**）。
- 原因：五个固定色板各自只有 3–5 个颜色，用户不能选自己的颜色；`ColorField` 已经在设置页存在，但只有热力图用。自定义入口统一走同一个组件，不再长第二个取色器。
- 契约：
  - 无路由/存储键/事件变化；新增 1 个 locale 键（中英成对）。
  - 色板按钮集合多了「＋」入口；原有色板与颜色值不变。
  - 形状填充仍走 `patchSelection({ fill })`；白纸颜色仍走 `setColor`；记录 schema 不变。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1480.7 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`settings-tabs` 27 条、`events` 17 条 → 0。
  - `check-keys` zh/en 无缺失；`check-deps` 0。
  - 新增仓库外 `.dsh-scratch/b3a-color-field-test.mjs` 12 条 → 0：复用 `ColorField`、inline/modal 两态、普通笔/荧光笔/文字/形状描边+填充/白纸都有入口、CSS 与双语；三组反证（移掉 `ColorFieldButton`、去掉 inline 容器、去掉白纸入口）都能抓住。
  - `arch-snapshot` 预期仅 locale +1 各；确认后 `--write`。
- 风险 / 未覆盖：
  - 需重启 DSH 真机手测：五个色板末尾都有「＋」；点开后能选颜色并立即生效；颜色保存后重开还在；窄栏/选中形状面板展开色盘不超出视口。
  - 白纸编辑器本身是宿主 Modal，自定义色盘会再开一层 Modal；若宿主不允许叠加，需要改成白纸内容区的内联面板（本轮先按可叠加做，真机确认）。
  - 右侧预览的形状选中目前没有独立的填充样式面板；本轮形状填充入口在主阅读器，右栏形状填充仍沿用原行为。
  - 荧光笔/文字的固定色仍是原值；自定义色只影响之后的新笔迹，不改已有笔迹。
- 用户可见：画笔、荧光笔、文字、形状填充和白纸的色板末尾都多了「＋」，点开是同一个色盘，可选任意颜色；选中颜色立即生效。
- **CHANGELOG 草稿**：画笔、荧光笔、文字、形状填充和白纸的固定色板末尾都加了「自定义颜色」，点开是统一的色盘，选中的颜色会立即用到之后的笔迹/文字/填充上。

## T-20261202-B3b · 「懂了吗」按概念 ✔/×，× 直接写问句（工作区未提交）

- 用户要求：2026-12-02 需求批次第 3、4 条——「懂了吗 ✔ ×」标在模型分出的每个解释块后面（复用概念标记、模型自动分块）；✔ 记「会了」变灰；× 记「不会」并直接开一个针对该概念的问句输入。
- 入口：
  - `src/client/features/concepts/concepts.js` 重做 `ConceptAction`：每个新概念一个 `md-concept-item`，自带 `✔` / `×`；点 ✔ `POST concepts/mark state=known` 并把行置灰；点 × `POST state=unknown` 后用 `beginPrefill` 把「我没跟上「概念」：能换个说法再讲一遍吗？」写进输入框。
  - 动作行按 `messageId` 做快照，并用 `conceptSeenAt` 只取上一次动作行之后的新标记；`sessionConcepts` 返回值新增 `at`，让客户端能排序/去重。
  - `src/client/features/questions/inject.js` 的 `sessionSeedText` 增加 `mode`：qa/exercise 追加「每讲完一个解释块，先用 concept_mark 标出这一块的 1 个核心概念，再写下一块；最后一块也要标」；`sessions/create.js` 两个建会话入口都把 mode 传进去。
  - `src/host/concept-tool.js` 描述改成「每个解释块调用一次」；`src/client/app/plugin.js` 的动作行 label 改为「懂了吗」。
  - `locale.js` zh/en 各 6 个新键：`conceptUnderstood` / `conceptActionHint` / `conceptKnownMark` / `conceptAsk` / `conceptQuestionLead` / `conceptAskFailed`；`theme.js` 增加行、chip、✔/× 的样式（只用 `--pdf-*` / `--dsw-*`）。
- 平台限制（必须记录）：
  - DSH 的 `conversation.chat.assistant-actions` 是**一条 finalized assistant message 一行**，不是 Markdown 的每个块一行；所以做不到「每个块后面各挂一个独立动作行」。
  - 折中：seed 强制模型每块调用一次 `concept_mark`；动作行在消息末尾按顺序列出这一轮新标记的每个概念，每个概念各有一对 ✔/×。视觉上是一行概念 chip，语义上仍是「每个概念」。
- 原因：旧 UI 是整条回答下面一个「看不懂/懂了」弹层，一对按钮只能给一个概念表态；用户要的是每个概念独立 ✔/×，并且 × 要顺手把问题写进输入框。
- 契约：
  - 无路由/存储键变化；`GET /pdfdesk/concepts/session` 的 `items[]` **新增** `at` 字段（旧字段不变）。
  - locale zh 1257→**1263** / en 1255→**1261**（各 +6）。
  - `ConceptAction` 的 slot id/位置不变；`concept_mark` 工具名、参数、schema 不变。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1483.6 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`settings-tabs` 27 条、`events` 17 条 → 0。
  - 仓库外 `concept-test.mjs` → 0（新增 `items[].at` 断言）；`concept-ui-test.mjs` 更新为新行为后 19 条 → 0：seed 每块标记、✔ known、× unknown + `beginPrefill`、新快照去重、工具仍注册、双语键、无硬编码色；旧的「点外关闭菜单」断言已随弹层移除。
  - `check-keys` zh/en 无缺失；`arch-snapshot` 预期 locale +6 各，确认后 `--write`。
- 风险 / 未覆盖：
  - **无法做到严格「每个 Markdown 块后各挂一个动作行」**，受 DSH 动作行插槽粒度限制；本轮是「每个概念 chip」的折中，是否接受要用户真机判断。
  - 快照按「上一次动作行之后的新标记」取；如果用户回看很久以前的会话后再滚动，历史动作行可能只显示首次挂载时的新标记，刷新页面后旧行可能为空。这是无 message 时间戳的已知限制。
  - 模型是否每块都调用 `concept_mark` 取决于 seed 和模型服从度；需要真实模型跑 2–3 个回答，失败则考虑再加强提示或改成整轮一组。
  - ✔/× 写入后行变灰/禁用；如果用户想改判，目前要再问一次或去别处改，暂无“撤销”按钮。
  - 视觉需真机看：多概念 chip 在窄宽度下换行、动作行与宿主点赞/复制按钮的间距。
- 用户可见：每轮回答下面出现「懂了吗」和这一轮讲到的概念 chip；每个概念都能点 ✔（记会了并变灰）或 ×（记没学过，并把针对它的问题写进输入框）。
- **CHANGELOG 草稿**：回答下面的「懂了吗」现在按概念分开：每个概念都有自己的 ✔ 和 ×；点 ✔ 记为会了并变灰，点 × 记为没学过，同时把「我没跟上这个概念，能换个说法再讲一遍吗？」写进输入框。答疑会按解释块逐个记概念。

## T-20261202-B4a · 形状旋转/Shift 等比、斜橡皮统一（工作区未提交）

- 用户要求：2026-12-02 需求批次第 7、8 条——形状 4 个角手柄 + 旋转手柄；Shift 等比；选中后就能改；「不出现曲线」=只做横竖拉伸，不做自由变形；橡皮换斜橡皮，4 处统一（子工具条/右侧工具栏/侧栏/白纸）。
- 入口：
  - `shared/geometry.js` 新增 `shapeAngle` / `shapeCenter` / `rotatePoint` / `rotateVector` / `normalizeAngle`；`inkHit` 在形状自己的坐标轴里做命中（旋转后仍能选中/擦除）。
  - `ink/marks.js` 的 `ShapeMark` 把 rect / ellipse / diamond / line 统一包一层 `rotate(angle, cx, cy)`；rough 路径也一起旋转。
  - `reader/reader.js`：
    - 选中形状时在四角手柄之外增加旋转手柄 `.md-shape-rotate`（圆形箭头，位于顶边中点外侧）；
    - 旋转拖动用鼠标相对形状中心的夹角，Shift 吸附 15°；
    - 角手柄拖动时把指针增量反旋到形状自己的坐标轴，再按横竖拉伸；Shift 保持原始宽高比，对角为锚点；
    - 选中框按角度旋转（`transform: rotate(...)`），旋转中的 live entry 由 `resizeEntry` 驱动。
  - `reader/icons.js` 新增唯一 `ERASER_ICON`（斜橡皮路径）；`reader.js` 两处、`side.js` 两处、`blanks.js` 一处全部用它（旧 Lucide 路径删除）。
  - `theme.js` 新增 `.md-shape-rotate`（含反色纸边界规则）；`locale.js` zh/en 各 1 个 `annotRotate`。
- 原因：形状只有四角缩放，没有旋转；缩放不支持等比；橡皮图标在四个入口各写一份路径，容易漂。
- 契约：
  - 形状条目新增**可选** `angle`（弧度，围绕 box 中心）；老标注没有该字段时按 0 处理，不迁移、不升 sidecar schema。
  - 无路由/locale 结构变化；locale zh 1263→**1264** / en 1261→**1262**（各 +1）。
  - 旋转只对 rect / ellipse / diamond；line/arrow 保持两端点手柄，不提供旋转（避免箭头方向与端点语义冲突）。
  - 不做自由变形/曲线；仍是横竖拉伸。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1489.7 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条 → 0。
  - 新增仓库外 `.dsh-scratch/b4a-shape-test.mjs` 20 条 → 0：角度默认/中心/旋转点/旋转向量/角度归一、旋转后命中/不命中椭圆、旋转手柄、Shift 15°、Shift 等比、旋转渲染与选中框、橡皮单一定义与旧路径删除、双语；两组反证（去掉等比、去掉旋转分支）都能抓住。
  - `check-keys` zh/en 无缺失；`arch-snapshot` 预期 locale +1 各，确认后 `--write`。
- 风险 / 未覆盖：
  - 旋转 + 缩放的组合是几何改动，需真机手测：旋转后四角/旋转手柄是否跟手；旋转后拖动角是否沿旋转轴拉伸；Shift 等比是否保持比例；旧标注角度为 0 是否完全不变。
  - 旋转手柄只在「选择」工具下出现；直线/箭头没有旋转手柄（有意）。
  - 右侧预览没有选中形状的样式面板/旋转手柄；它仍能正确显示旋转后的形状与命中。
  - 旋转后 `entryBounds` 仍是未旋转的 AABB，框选/多选边界可能略大；本轮不扩到旋转包围盒。
  - 新斜橡皮路径是视觉改动，需看 15px 小尺寸下是否清楚；四个入口的按钮尺寸/位置未变。
- 用户可见：选中矩形/椭圆/菱形后，顶边外多一个旋转手柄；按住 Shift 旋转按 15° 吸附，缩放保持原比例；四个地方的橡皮图标统一成斜橡皮。
- **CHANGELOG 草稿**：形状现在可以旋转，旋转手柄在选中框顶边外；按住 Shift 旋转会按 15° 吸附，拖角缩放会保持原比例。四个工具栏的橡皮图标统一成斜橡皮；直线/箭头仍只拉两端。

## T-20261202-B4b-1 · PDF 页白纸卡片 + 右部预览编辑（工作区未提交；导出待做）

- 用户要求：2026-12-02 需求批次第 10 条——PDF 页上贴一张白纸卡片作入口；点卡片进**右部预览**编辑。第 11 条的白纸独立导出**尚未做**，本单元只交付卡片与右栏编辑。
- 入口：
  - `src/host/stores/blanks.js`：blank 记录新增可选 `placement: { page, x, y, w, h }`（页码 + 页内比例；夹到 0.08–0.8/0.85，x/y 夹回页内）；`listBlanks` 带 placement；`saveBlank` 在 body 不带 `elements` 时保留原笔迹（支持只改位置）；`sanitizeShape` 补存 `angle`（B4a 的旋转在空白纸上此前会被 Host 丢掉）。
  - `src/client/features/blanks/blanks.js`：
    - `ChapterBlanks` 每行加「贴/撤」按钮，把当前白纸贴到 `useChapterView` 的当前页，默认 `x .62 / y .12 / w .26 / h .36`；列表行显示「第 N 页」；成功后广播 `pdfdesk:blanks-changed`。
    - 新增 `BlankCards`：按当前页渲染 `.md-blank-card` 按钮，点击优先 `sidebarRight.openResource(blankSideAddress(...))`，右栏不可用时回退到原来的 BlankView 弹窗。
    - `BlankView` 支持 `inline: true`，在右栏内复用同一个编辑器；新增 `BlankSideView` / `BlankSideTitle` 和 `BlankSideView` 的加载/错误态。
  - `src/client/shared/side-panel.js`：新增 `SIDE_BLANK_TAB_ID/KIND/ADDRESS`、`blankSideAddress`、`blankSideTarget`。
  - `src/client/app/plugin.js`：注册第二个右栏 tab 类型（不加载 PDF）、body 和 title。
  - `src/client/features/reader/reader.js`：单页 `children` 和连续 `overlay` 都挂 `BlankCards`；卡片 z-index 9，按 pointerdown/click 阻断，不落到笔迹层。
  - `src/client/shared/events.js`：新增同包事件 `pdfdesk:blanks-changed`；`locale.js` zh/en 各 6 个卡片/贴页文案；`theme.js` 增加卡片、右栏编辑器和内联布局样式。
- 原因：白纸原来只能从会话面板的列表打开弹窗；没有「在 PDF 页上出现入口」的模型，也不能在阅读时边看边写。
- 契约：
  - blank schema **新增可选** `placement`；老文件没有按未贴页处理，不迁移、不升 `BLANKS_FORMAT`。
  - 新增右栏 tab 类型 `dsh-pdf-workbench/blank`（独立 address/body/title），不占用 chapter tab。
  - 新增同包事件 `pdfdesk:blanks-changed`；locale zh 1264→**1270** / en 1262→**1268**（各 +6）。
  - 无 Host 路由/locale 结构变化；`GET /pdfdesk/blanks` 的 list `items[]` 新增 `placement`（旧字段不变）。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1500.0 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`events` 18 条、`settings-tabs` 27 条 → 0。
  - 仓库外 `blank-test.mjs` → 0：新增 placement 夹取、只改 placement 保留笔迹、取消贴页、非法 page 丢 placement、shape.angle 保存；`b4b-blank-card-test.mjs` 12 条 → 0。
  - `check-keys` zh/en 无缺失；`arch-snapshot` 预期 locale +6 各，确认后 `--write`。
  - `side-smoke.mjs` 的注册段输出 `SMOKE OK`（两个 tab 类型 + 四个 slot）；脚本后半段扫描旧构建函数名仍红，属陈旧测试，未改产品。
- 风险 / 未覆盖：
  - **导出没做**：白纸编辑器顶栏和设置菜单的独立导出入口、PDF/PNG 格式仍未实现；下一单元 B4b-2。
  - 卡片位置是固定默认位，**还不能拖动**；`placement` 已存 x/y/w/h，后续可直接接拖动。
  - 卡片只在当前页渲染；连续模式滚动到其它页不会立刻看到该页卡片（该页成为当前页后出现）。
  - 卡片点击优先开右栏；没有右栏时回退到原来的弹窗，右栏类型/标题/编辑器的真机表现要手测。
  - 卡片用 `z-index: 9` 在笔迹层上方，但选中/画笔的 stage 捕获层（z-index 20）仍会先接走指针；阅读模式（无工具）下可点，画笔模式下要先换手/选择。这是有意避免卡片抢走落笔。
  - 右栏内联 WhiteView 的高度/滚动、窄栏下工具栏换行需真机看。
- 用户可见：白纸列表每行多了「贴」按钮，可把白纸贴到当前 PDF 页；页面上出现白纸卡片，点卡片在右边栏打开同一张白纸编辑；再点「撤」可从页面拿下。白纸里的旋转角现在也会正确保存。
- **CHANGELOG 草稿**：白纸现在可以贴到当前 PDF 页上，页面上会出现一张白纸卡片；点卡片就在右侧栏里直接写，不用再开大弹窗。白纸列表可以随时把卡片从页面撤下；白纸里的旋转形状也会正确保存。

## T-20261202-B4b-2 · 白纸独立导出 PNG（工作区未提交）

- 用户要求：2026-12-02 需求批次第 11 条的后半——白纸编辑器顶栏 + 设置菜单两个入口，独立导出（PDF/PNG 待定），不合并进习题/导读导出。
- 入口：
  - 新增 `src/client/features/blanks/export.js`：`blankSvg(blank, elements)` 把白纸的 stroke / shape / text 画成独立 SVG（A4 794×1123、白底、形状角度、箭头、虚线、文字对齐/字体/粗斜体）；`exportBlankPng` 用 `Image` + canvas 2× 栅格化成 PNG 并触发下载。
  - 白纸编辑器顶栏新增「导出白纸」按钮（`BlankView` 的 rail）；白纸列表每行新增 `⤓` 导出按钮（不打开编辑器也能导）。
  - `locale.js` zh/en 各 2 个文案键：`blankExport` / `blankExportFailed`。
- 原因：白纸原来只能看/写，不能带走；用户要求两个独立入口，且不要混进习题/导读的产物导出。
- 契约：
  - 纯客户端功能；无路由、无 Host 存储变更、无新依赖。
  - 导出格式定为 **PNG**（1024/1123 比例按 blank.size 2×）；PDF 仍待后续。
  - locale zh 1270→**1272** / en 1268→**1270**（各 +2）。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1508.8 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`events` 18 条 → 0。
  - 新增仓库外 `b4b-export-test.mjs` 9 条 → 0：独立 SVG、A4 白底、stroke→polyline、角度 transform、箭头、文字转义/居中/字体栈、空纸；`b4b-blank-card-test` 12 条、`blank-test` 仍 0。
  - `check-keys` zh/en 无缺失；`arch-snapshot` 预期 locale +2 各，确认后 `--write`。
- 风险 / 未覆盖：
  - **只做 PNG**；PDF 导出未做（需要 Host 侧排版或浏览器打印链）。
  - 导出是「干净重绘」：rough.js 的手绘抖动不出现在 PNG 里，压力变宽的线段按保存宽度画一条；文字换行按 `\n` 分行，不按页面框自动折行；长文本可能超出框。导出是版式级而非像素级。
  - 「设置菜单」入口本轮落在白纸列表行（`⤓`），不是 DSH 设置页；如果用户要的是设置页里的入口，下一轮补。
  - 浏览器下载/`canvas.toBlob` 需要真机点一次；SVG 中字体依赖系统字体，和编辑器可能略有差异。
- 用户可见：白纸编辑器顶栏和白纸列表都能导出 PNG；导出的是 A4 白底，笔迹、形状（含旋转）、文字尽量按原样排；不混进习题/导读产物。
- **CHANGELOG 草稿**：白纸现在可以单独导出 PNG：编辑器顶栏有「导出白纸」，白纸列表每行也有导出按钮。导出的图片是 A4 白底，笔迹、旋转形状和文字都会保留；不会和习题/导读的导出混在一起。

## T-20261202-B5a-1 · 产物每行「打开所在文件夹」（工作区未提交）

- 用户要求：2026-12-02 需求批次第 11 条——产物每个文件行加「打开所在文件夹」按钮。
- 入口：
  - `src/host/routes/artifacts.js`：新增 `POST /pdfdesk/artifact/reveal`，body `{ book, code, name }`。
    - 用 `mutationBody` 做同源校验 + 受限 JSON 读取；
    - 用 `findChapter(await catalog(), book, code)` 校验书/章确实在目录里；
    - 用 `isFileName(name)` 校验文件名是纯文件名（不许带路径、`..`、盘符）；
    - 路径由 `chapterArtifactDir(library, book.id, chapter.code)` + 文件名重建，`stat` 确认是存在的文件；
    - 调注入的 `options.revealFile`，没注入时回退 `revealInFileManager`（`src/host/exports.js`，与备份包「打开所在文件夹」同一实现）。
  - `src/host/artifacts.js`：`isFileName` 从私有改为导出，让 listing 和 reveal 共用一份文件名规则。
  - `src/client/features/artifacts/panel.js`：新增 `revealArtifact`（`POST 'artifact/reveal'`），失败时 `showNotice` 一条错误；`useArtifactPanel` 返回值由 8 个动词变 9 个。
  - `src/client/app/use-workbench.js`：解构 `revealArtifact`，paneProps 增加 `onRevealArtifact`。
  - `src/client/features/env/diagnostics.js`：`onRevealArtifact` 透传到 `ChapterRow`，再到 `ChapterArtifacts` 的 `onReveal`。
  - `src/client/features/artifacts/artifacts.js`：每行第一个动作「打开所在文件夹」（`span.md-file-action`，与「转 PDF / 打印 / 删除」同款），`Enter`/`Space` 等效，并阻止冒泡以免触发行点击；`onReveal` 缺失时不渲染。
  - `src/client/shared/locale.js`：zh/en 各 3 个键 `revealAction` / `revealHint` / `revealFailed`。
- 原因：产物以前只能在预览/阅读器里打开，找不到它在磁盘上的位置；浏览器没有文件系统访问，所以定位必须在 Host 做。既有的 `/pdfdesk/reveal` 只能打开**备份包**（`isExportName` + `dataDir/backup`），产物用不了，因此新增一条同风格路由，而不是放宽旧路由的校验。
- 契约：
  - **新增路由** `/pdfdesk/artifact/reveal`（POST）：`routes` 107→**108**，`clientEndpoints` 93→**94**。
  - 该路由需要书库，**没有**加进 `contracts.js` 的 `LIBRARY_FREE`；没有书库时和产物列表一样 409 `no-library`。
  - `src/host/artifacts.js` 多导出 `isFileName`（Host 内部模块，不在 `package.json` 的 `exports` 里，不是对外接口）。
  - locale zh 1272→**1275** / en 1270→**1273**（各 +3）。
  - 无存储 schema 变化、无新依赖、无新 localStorage 键、无新跨包事件。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1510.5 KB**），`node --check client.js` → 0。
  - `node --check index.js` 与 `src\host\**` 全量 → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`events` 18 条、`settings-tabs` 27 条、`panes-render` → 0。
  - `check-routes` → 0（19 files / 36 context names）；`check-imports` → 0（201 modules / **679** edges，比上一轮 +1）。
  - `arch-snapshot` 预期差异确是 `routes + /pdfdesk/artifact/reveal`、`clientEndpoints + artifact/reveal`、`localeKeys zh/en + 3`，确认后 `--write` → 现在 108 / 1275 / 1273 / 47 / 94。
  - 仓库外 `check-keys.mjs` → 0（zh/en 无缺失）。
  - 新增仓库外 `.dsh-scratch/b5a-reveal-test.mjs` **14 条 → 0**：路由存在/路径、正常文件 200 且 reveal 收到重建后的绝对路径、`../x.pdf` 与 `a\b.pdf` 与缺 name 都 400 `bad-name`、未知书/未知章 404 `unknown-chapter`（不含路径穿越）、文件不存在 404 `missing-file`、跨源 POST 403、GET 405、reveal 抛错 500 `reveal-failed`。
- 风险 / 未覆盖：
  - **真机未点**：按钮会调 `explorer.exe /select`（macOS `open -R`，Linux 打开所在目录），需要在 Windows 上点一次确认资源管理器真的弹出并选中文件。
  - `explorer.exe` 的失败不回传：只有「章节不在目录里 / 文件已被删除 / 名字不合法」会在界面给 notice；系统层面拒绝执行时界面看不到。
  - 只对**本章产物这一层**生效；子文件夹里的文件本来就不在列表里，也就无处 reveal。
  - md 行现在有 4 个动作（打开所在文件夹 / 转 PDF / 打印 / 删除），1280 窄版靠文件名省略号收缩，需真机看是否挤。
  - 不新增工具条按钮，也不改产物列表的 DOM 层级；`PreviewPane` 头栏没有加这个入口。
- 用户可见：产物列表每个文件行最左边多一个「打开所在文件夹」按钮，点了会用系统文件管理器定位到那个文件；失败时列表上方给一条提示。
- **CHANGELOG 草稿**：产物列表的每一行都多了一个「打开所在文件夹」按钮，可以直接在系统文件管理器里定位到生成的 PDF / Markdown 文件，不用自己翻目录。

## T-20261202-B5a-2 · 所有提示条加 ×（工作区未提交）

- 用户要求：2026-12-02 需求批次第 12 条——所有提示条（notice/alert）都加 ×。确认范围：**只加真正的提示条**，表单内单行错误文字（`md-alert-text` 但不在 `.md-alert` bar 里）不加。
- 入口：
  - `src/client/shared/kit.js`：新增 `NoticeBar` —— 本地 `dismissed` 状态 + `resetKey` 变化时重置；渲染仍是 `div` 并保留调用方的 `className` / `role` / `inert`，末尾追加 `×`（`md-btn md-btn-small md-btn-ghost md-notice-close`，title/aria 用 `noticeClose`）。导出 `NoticeBar`。
  - 6 处 bar 改为 `h(NoticeBar, { className, role, resetKey, ... })`：
    - `src/client/app/panes/shelf.js`：书库加载错误 `md-alert`（带「重试」）、瞬时提示 `md-notice`（`resetKey` 取文案，文案换成新的会再出现）；
    - `src/client/features/artifacts/artifacts.js`：产物列表加载错误 `md-alert`（带「重试」）；
    - `src/client/features/blanks/blanks.js`：白纸列表错误 `md-alert`;
    - `src/client/features/sessions/dialogs.js`：会话错误 `md-alert`（带「重试重命名」）；
    - `src/client/features/shelf/libraries.js`：书库页错误 `md-alert`。
  - `src/client/features/reader/reader.js`：翻译/导出提示条（`.md-reader-note`）加 ×；新增 `closedNote` 状态，`translateNote === closedNote` 时整条不渲染，文案一变就重新出现。
  - `src/client/shared/locale.js`：zh/en 各 1 键 `noticeClose`（关闭提示 / Dismiss）。
  - `src/client/app/theme.js`：`.md-notice` 由 block 改 flex（`align-items: center; gap: 12px`），新增 `.md-notice-text`（`flex: 1; min-width: 0`）与 `.md-notice-close`（`flex: none`）；`.md-alert` 本来就是 flex，未动。
- 原因：提示条以前关不掉——错误条常驻、notice 靠 4–8 秒计时消失、阅读器翻译条还写进 localStorage 常驻；用户明确要求给它们统一的 ×。用一个共享组件而不是在 7 处各写一份本地状态，避免出现「第三套提示状态」。
- 契约：
  - 纯客户端改动；无路由、无 Host 存储、无 localStorage 键、无跨包事件变化。
  - locale zh 1275→**1276** / en 1273→**1274**（各 +1）。
  - `NoticeBar` 渲染的 DOM 仍是 `.md-notice` / `.md-alert` 的 `div`，所以 `.md-libraries > .md-alert`、`.md-home > .md-alert` 这类直接子元素选择器继续命中。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1512.1 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`events` 18 条、`settings-tabs` 27 条、`panes-render` → 0。
  - `check-routes` → 0（19 files / 36 context names）；`check-imports` → 0（201 modules / 679 edges，与 B5a-1 相同，`NoticeBar` 走的是已有的 kit.js 边）。
  - `arch-snapshot` 预期差异只有 `localeKeys zh/en + noticeClose`，确认后 `--write` → 108 / 1276 / 1274 / 47 / 94。
  - 仓库外 `check-keys.mjs` → 0（zh/en 无缺失）。
  - 新增仓库外 `.dsh-scratch/b5a-notice-test.mjs` **9 条 → 0**：`md-notice`/`md-alert` 的 className 与 role 原样保留、children 在前 × 在后、`inert` 透传、× 带无障碍名且用共享 small ghost 样式；点击关闭靠 `useState`，服务端渲染测不到，交真机。
- 风险 / 未覆盖：
  - **带「重试」的 alert 关掉后重试入口一起消失**；`resetKey` 保证错误文案变了会再出现，但同一错误想重试要刷新页面。本轮按「整条关闭」实现，没做「只关文字留按钮」。
  - 表单内单行错误（白纸保存失败、打印失败、附件预览失败、会话 blocked 文案）按确认**不加 ×**。
  - `TransientHint`（`md-hint`）本来点一下就能关，未动。
  - 阅读器提示条：× 只压住**当前这一条文案**；翻译进行中每次进度文案更新都会让它再出现一次，建议翻译结束后再关。它仍会写进 localStorage，换章/重进会再出现。
  - `.md-notice` 改 flex 是唯一布局变化，长文案换行/宽度需真机看 1280 窄版。
- 用户可见：书库、产物、白纸、会话、书库页的所有提示条右上角多了 ×，点了就收起；阅读器翻译/导出提示条也能关。新消息/新错误会重新出现。
- **CHANGELOG 草稿**：所有提示条都能关掉了：错误提示、操作结果提示、阅读器里的翻译/导出提示条右上角都多了一个 ×。关掉后不影响功能，出现新消息时会重新显示。

## T-20261202-B5b · 日间文字增强：加粗 + 提对比（工作区未提交）

- 用户要求：2026-12-02 需求批次第 17 条——日间用另一套增强：加粗 + 提对比，**不是**把反色那套搬过来。
- 入口：
  - `src/client/features/reader/enhance.js`：
    - 新增 `DAY_CURVES`（soft `1.5/0.75`、clear `2.2/0.78`、ink `3.2/0.80`，值为 slope/pivot）与 `dayTransfer()`：`intercept = pivot × (1 − slope)`，即**以高支点做线性对比**，墨色被压深、0.8 以上的纸和浅线保持近白，笔画边缘变陡所以看起来更粗；
    - `enhActive(level)` 不再要求反色：档位在两套纸面上都生效，**纸面开关只决定用哪一族滤镜**；
    - `EnhanceDefs()` 现在输出两族：原有反色族 `pdfdesk-enh-*`（链路完全没动）与日间族 `pdfdesk-day-*`（去饱和 → `feMorphology erode 0.3` 真正加粗笔道 → 对比曲线 → 色度遮罩，只替换近灰像素，彩色插图保留原色）。
  - `src/client/features/reader/reader.js`、`side.js`：`data-enh` 改用 `enhActive(level)`；阅读器子工具条的下拉去掉 `disabled: !inverted`，title 按纸面在 `paperEnhanceHint` / `paperEnhanceDayHint` 间切换；右栏 ⋯ 菜单的「文字增强」不再要求反色。
  - `src/client/app/theme.js`：日间族 `--pdf-enh-day`（三档变量 + 一条 `.md-reader-canvas` / `.md-mask-page-image` 的 `filter` 规则，用 `:not([data-paper="invert"])` 与反色族互斥）。
  - `src/client/shared/locale.js`：`paperEnhanceNeedsInvert`（反色后生效）**换成** `paperEnhanceDayHint`（日间把字迹加深加粗、提高对比…），zh/en 各 1 换 1。
- 原因：增强原来只在反色纸面生效，日间下拉是灰的；日间扫描件/浅印刷的字迹需要另一种处理——反色那套是「把灰纸压黑、灰字提亮」，直接搬到白纸上会把字洗白，所以日间必须重新设计曲线（高支点对比 + 轻微腐蚀）。
- 契约：
  - 无 Host 路由、无存储、无 localStorage 键、无跨包事件变化；`ENHANCE_KEY_PREFIX` 与按章记忆不变。
  - locale 键**一换一**：zh 1276→1276 / en 1274→1274（删 `paperEnhanceNeedsInvert`，加 `paperEnhanceDayHint`）。
  - 新增 SVG 滤镜 id `pdfdesk-day-soft|clear|ink` 与 CSS 变量 `--pdf-enh-day`；既有 `pdfdesk-enh-*`、`--pdf-enh`、`--pdf-invert-contrast` 语义不变。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1514.6 KB**），`node --check client.js` → 0。
  - `client-build` 16 条、`client-modules` 9 条、`hook-bindings` 32 条、`events` 18 条、`settings-tabs` 27 条、`panes-render` → 0。
  - `check-routes` → 0（19 files / 36 context names）；`check-imports` → 0（201 modules / 679 edges）。
  - `arch-snapshot`：预期 locale 一换一，`--write` 后 108 / 1276 / 1274 / 47 / 94 → 0；仓库外 `check-keys` zh/en 无缺失。
  - 仓库外 `paper-enhance-test.mjs` 更新到新契约后 **39 条 → 0**（新增：两套纸面都生效、日间族 id 与 CSS、erode 加粗、日间曲线支点/墨色变深/纸面保持白/不与反色表混用）。**顺带修好该脚本**：它原来扫 `client.js`，Phase 2 交给 esbuild 后文本已对不上（早就是红的），现在改扫 `src/client/**` 源树（`scripts/client-source.mjs`）。
  - 视觉：用 `EnhanceDefs` 的真实输出 + 合成扫描页（灰字、浅线、彩色图形）在无头 Edge 里截图 `.dsh-scratch/tester-u1/b5b-day-enhance.png`：原图 / soft / clear / ink 四联，字迹逐级加深加粗、纸面保持白、彩色图形不变；证明日间滤镜链在浏览器里真的渲染出来（不是只在文字上接线）。
- 风险 / 未覆盖：
  - 日间档位是「高支点线性对比 + 0.3px 腐蚀」，**真正加粗靠 erode**；对彩色插图靠色度遮罩保护，但高频细彩线（如彩色表格线）可能被轻微处理。
  - `feMorphology` 在超大画布（高缩放整页）上的耗时没量；一页一次重绘，预计可接受，真机若卡再降 radius 或只在 clear/ink 开。
  - 同一档位在两套纸面上用不同曲线；切纸面时档位不重置（有意，按章记忆），用户可能觉得「换了一档」——文案里已说明日间/反色各自的含义。
  - 深色主题下纸面不是纯白，日间滤镜仍会压深纸面灰点；需真机在深色模式看一眼。
  - 反色链路未动；`--pdf-invert-contrast` 仍只作用于反色。
- 用户可见：阅读器工具条和右侧预览的「文字增强」不再要求先反色；日间选柔和/清晰/黑白，字迹会变深变粗、纸面保持白，彩色插图不被染黑。
- **CHANGELOG 草稿**：文字增强现在白天也能用：不反色时选「柔和 / 清晰 / 黑白」，字迹会加深、加粗，纸面保持白，彩色插图保留原色。反色下的那套增强保持不变。

## T-20261202-B6a · 答疑去页码、＋会话悬浮层、标题带档位（工作区未提交）

- 用户要求：2026-12-02 需求批次第 14、20、21 条。
  - #14：答疑**不再注入当前页**；去掉「当前页：第 N 页」与 QA 档的当前页渲图；用户说「这页」时由模型调 `pdf_page`。
  - #20：点「＋答疑 / ＋习题」弹悬浮层，选 **继续上一个 / 另起一个 / 换档位**。
  - #21：档位名并进标题，如 `[书id cNN] 答疑·精读（续 2）`。
- 入口：
  - **#14**
    - `src/client/features/questions/inject.js`：删掉 `当前页：第 N 页` 这一行；`pdf_page` 提示改成「读者说『这页/当前页』或要看某一页时调 pdf_page（不传页码就是读者此刻那一页）」。
    - `src/client/features/sessions/create.js`：删掉创建 QA 会话时 `POST page-image` + 「图片（读者此刻在第 N 页）」那一段（扫描件也不再把当前页塞进 seed）。
  - **#20**
    - `src/client/features/sessions/dialogs.js` 的 `SessionGroupMenu` 统一成一组行：`继续上一个`（默认续接）、`另起一个`（forceNew）、答疑再多一段 `换档位 · 快答/精读/长文`（各档位必然新建，因为档位属于 seed），导入行保留；菜单高度按行数计算。
    - `src/client/features/reader/reader.js`：子工具条里三个 `＋提取/＋答疑/＋习题` 全部改成打开这个悬浮层；**删掉单独的「另起」开关**（`onForceNew` 及其状态）。
    - `src/client/app/panes/reader.js`、`src/client/app/use-workbench.js`、`src/client/features/sessions/panel.js`：移除 `readerForceNew / setReaderForceNew` 的传递与复位。
  - **#21**
    - `src/client/shared/session-modes.js`：新增 `TIER_TITLE = { quick: '快答', close: '精读', long: '长文' }`（数据，不是文案）。
    - `src/client/features/sessions/create.js`：标题改为 `[书id cNN] <模式>[·<档位>][（续 n）]`。
    - `src/client/features/sessions/navigation.js`：续会话继承被续会话的档位（`carriedTier = tier || readSessionTier(current.id)`），所以 `答疑·精读` 的续会话仍是 `答疑·精读（续 2）`。
  - `src/client/shared/locale.js`：zh/en 各 5 个键 `sessionContinue` / `sessionContinueHint` / `sessionStartNew` / `sessionStartNewHint` / `sessionSwitchTier`。
- 原因：答疑 seed 里写死当前页会让新会话一出生就钉在某一页（用户换页后反而误导），而 `pdf_page` 本来就支持「不传页码 = 当前页」；另一个入口「另起」开关只对部分 ＋ 按钮生效，改成统一的悬浮层后一个交互覆盖继续/另起/换档。
- 契约：
  - 无 Host 路由变化：`/pdfdesk/page-image` **路由仍在**，只是客户端不再调用（`clientEndpoints` 93→**93**，因为减一加零：`page-image` 移除后没有新增端点）。
  - 会话标题格式变化：仍以 `[书id cNN]` 开头、模式词在前缀，`parseSessionTitle` 的 `modeOf` 前缀匹配照常解析档位后缀（新增测试覆盖 `答疑·精读（续 2）`）。
  - 档位仍按 `sessionId` 记在 localStorage（`pdfdesk:tier:` 前缀不变）；localStorage 键数量不变（47）。
  - locale zh 1276→**1281** / en 1274→**1279**（各 +5）。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1514.1 KB**），`node --check client.js` → 0。
  - **仓库内 29 个测试全过**（`0/29` 失败）：其中修好两条**在上一批就坏掉**的守卫——`test/seed-attachments.test.mjs`（X3 删掉 persona 后调用位仍按旧签名，附件块根本进不了断言）与 `test/concepts.test.mjs`（B3b 改成 ✔/× 后守卫还在找 `conceptKnownButton`）。修的是测试对当前产品的接线，不是产品迁就测试。
  - `check-routes` → 0（19 files / 36 context names）；`check-imports` → 0（201 modules / 679 edges）；`panes-render` → 0。
  - `arch-snapshot`：预期 `locale +5 各`、`clientEndpoints −page-image`，`--write` 后 108 / 1281 / 1279 / 47 / 93 → 0；`check-keys` zh/en 无缺失。
  - 新增仓库外 `.dsh-scratch/b6a-session-test.mjs` **15 条 → 0**：档位词是数据、标题拼接、`答疑·精读（续 2）` 与 `习题（续 3）` 仍能解析回章、续会话继承档位、seed 无「当前页」且提示 pdf_page、创建不再调 page-image、菜单三行、三档位行、阅读器三个 ＋ 走同一层、`readerForceNew` 彻底移除、菜单高度按行数算、中英文案齐。
- 风险 / 未覆盖：
  - 悬浮层高度是**按行估算**（每行 45px + 分隔），真机看窄窗口下是否被窗口底边裁掉（`place()` 有上下翻转逻辑）。
  - **删掉了「另起」开关**：习惯先点「另起」再点 ＋习题的人要改用悬浮层里的「另起一个」；这是 #20 要求的一处交互替换。
  - 续会话的档位来自 localStorage；清掉浏览器存储后新建的续会话标题不再带档位词（会话内容仍正常）。
  - 去掉当前页注入后，模型必须真的去调 `pdf_page`（不传页码）才能看到「这页」；扫描件尤其依赖它，需要真机观察 2–3 个回答。
  - `page-image` 路由保留但客户端不再调用；若确认没有其它调用方，可在后续版本删除（本轮不动契约）。
  - 菜单里「继续上一个」在没有任何会话时等同于新建第一个会话（原行为），文案没有区分。
- 用户可见：点「＋答疑 / ＋习题 / ＋提取」会先浮出一层：继续上一个、另起一个；答疑还能直接换档位（快答/精读/长文）。新会话标题会带上档位，例如 `[book c01] 答疑·精读（续 2）`；新建的答疑不再自动把当前页写进提问。
- **CHANGELOG 草稿**：新建会话现在先弹一层菜单：继续上一个、另起一个；答疑还能在这里换档位。会话标题会写明档位（如「答疑·精读（续 2）」），续接也保留档位。新建答疑不再自动带上当前页，需要看「这页」时模型会自己调取。

## T-20261202-B6b · 导读作为独立会话类型（工作区未提交）

- 用户要求：2026-12-02 需求批次第 15 条——独立的「＋导读」按钮/会话类型；默认出 PDF（习题版式）；默认按章，可按点名做某个定理的引入；补充覆盖同一份 PDF。
- 入口：
  - `src/client/shared/session-modes.js`：`MODES` 增加 `guide`、`TITLE_MODE.guide = 导读`、`SESSION_TYPES` 增加 `{ id: 'guide', workflow: 'math' }`。阅读器子工具条的 ＋ 按钮、章节会话分组、右侧预览会话菜单、产物区会话计数都按 `MODES` 走，所以「＋导读」自动出现（B6a 的悬浮层同样适用于它：继续上一个 / 另起一个）。
  - `src/client/features/sessions/state.js`：`MODE_OF` 增加 `导读 → guide`，`parseSessionTitle` 能解析 `[书id cNN] 导读（续 2）`。
  - `src/client/features/questions/inject.js`：`mode === 'guide'` 时注入 `guideContract`（**不注入** `qaContract` 与档位段）。
  - `src/client/shared/locale.js`：`mode.guide`、`guideContract`（zh/en）。契约按 `tools/规范/05_导读.md` 写：导语（具体问题/数字开头）→ 三个入口（从哪来 / 为什么非这样不可 / 学完能做什么）→ 主线 3–5 个停靠点 → 边界 → 疑问/补充框；可比喻但随后给精确表述；不逐条解题、不写证明；默认出 PDF，照库里 `工具\规范\04_习题PDF格式.md` 的版式，题头第二行「第<中文数字>章　导读」，文件 `产物\<书>\<章>\<书名> 第<中文数字>章 导读.pdf`；「这里再补一段」覆盖同名 PDF，不另出续篇。
  - `src/client/features/artifacts/artifacts.js`：产物行的每档会话按钮**排除导读**（导读是章级的，不是某个产物文件的），避免一行挤到 8 个按钮。
- 原因：导读原来只能借答疑的壳（seed 是答疑房规，出来的是问答不是地图），也没有独立入口与标题；05 规范早已写好，缺的是把它接成一种会话类型。
- 契约：
  - 新增会话模式 `guide`（客户端概念，不是 Host 契约）：标题前缀 `[书id cNN] 导读`。
  - 无 Host 路由、无存储 schema、无 localStorage 键、无跨包事件变化；`localStorage=47` 不变。
  - locale zh 1281→**1283** / en 1279→**1281**（各 +2：`mode.guide`、`guideContract`）。
  - 产物行不新增导读按钮（有意）；导读会话不参与档位（tiers 只属于答疑）。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1516.6 KB**），`node --check client.js` → 0。
  - 仓库内 29 个测试全过（`0/29`）。
  - `client-build` 16、`client-modules` 9、`hook-bindings` 32、`events` 18、`settings-tabs` 27、`panes-render` → 0。
  - `check-routes` → 0（19 files / 36 context names）；`check-imports` → 0（201 modules / 679 edges）。
  - `arch-snapshot`：预期 `locale +2 各`，`--write` 后 108 / 1283 / 1281 / 47 / 93 → 0；仓库外 `check-keys` zh/en 无缺失。
  - 新增仓库外 `.dsh-scratch/b6b-guide-test.mjs` **11 条 → 0**：guide 只在 math 工作流、标题词是数据、`SESSION_TYPES` 收录、`parseSessionTitle` 认得「导读」、guide seed 只带 `guideContract`（不带 qaContract/tierSeed）、Q&A seed 不带导读契约、章地址与路径仍在、阅读器每个模式都走同一悬浮层、产物行排除导读、中英文案齐。
- 风险 / 未覆盖：
  - **导读 PDF 仍是「模型按库里 规范/04 排版」这条路**（与习题相同，插件不新增排版工具）：`article_pdf` 用的是通用长文版式，不是 04 版式，所以契约点名让模型照 04 做。若真机上模型偷懒只写 md，需要下一轮再加一个专用工具（Host 侧模板），本轮先按规范路线交付。
  - 向导契约比较长（约 400 字），会占每次建导读会话的 seed；用户若觉得啰嗦，可把契约拆到提示词包（1.8.0）。
  - 导读会话没有档位；如果以后要「短导读 / 长导读」，需要在 `tier` 概念里加一类（本轮不做）。
  - 章节会话分组从 3 组变 4 组，窄窗口下章节行会更高一些；产物行已排除导读，没有变挤。
- 用户可见：阅读器子工具条的「从这一章开始」多了「＋ 导读」；点它（或直接点开）会先浮出继续/另起；新建的导读会话标题是 `[书id cNN] 导读`，提问框里已经写好导读的写法与「默认出 PDF、照习题版式」的约定；用户点名某个定理时按那一点做引入，说「再补一段」会改同一份 PDF。
- **CHANGELOG 草稿**：新增「导读」会话类型：从阅读器直接开一个只讲这一章「在干什么」的会话，默认按章、可以点名某个定理单独引入，并且默认按习题版式出 PDF；补充内容会覆盖同一份 PDF，不会多出续篇。

## T-20261202-B7 · 应用内插件说明与市场描述（工作区未提交）

- 用户要求：2026-12-02 需求批次第 18 条——更新应用内对插件的说明。
- 入口：
  - `src/client/features/settings/dialog.js` 的「关于」页：开头新增「插件说明」小节，三段说明（做什么 / 四种会话与标注·产物能力 / 隐私边界），下面原有的仓库、反馈、更新检查不变。
  - `src/client/shared/locale.js`：zh/en 各 4 个键 `aboutIntroTitle` / `aboutIntro` / `aboutFeatures` / `aboutPrivacy`。
  - `locale/zh.json`、`locale/en.json` 的 `meta.description`（市场条目的一段介绍）：补上导读会话、白纸、产物定位、两套文字增强。
  - `README.md`：安装第 3 步与「为什么按章」的会话列表加导读；阅读与画布补日间增强、形状旋转/Shift、白纸；章节会话补四种会话、悬浮层（继续/另起/换档）、标题带档位、导读的交付方式；产物补「打开所在文件夹」。
  - `docs/features.md`：章节一行更新为四类会话 + 档位 + 继续/另起/换档，并注明导读 PDF 由模型按库内 `规范/04` 产出。
- 原因：应用内的「关于」只列链接和版本，没有一句解释这个插件是做什么的；市场描述与 README 还停在 1.4 的口径（三种会话、没有导读/白纸/日间增强）。
- 契约：
  - 纯文案 + 一段设置页渲染；无路由、无存储、无事件、无新依赖。
  - locale zh 1283→**1287** / en 1281→**1285**（各 +4）。
  - `locale/*.json` 只有 `meta.description` 的字符串值变化，`detail` 指针与结构不变。
- 验证（`math-desk` 根目录）：
  - `node scripts/build-client.mjs --out client.js` → 0（**1518.9 KB**），`node --check client.js` → 0。
  - 仓库内 29 个测试全过（`0/29`）；`settings-tabs` 27 条 → 0（关于页仍在 `about` 页签下，页签集合未变）。
  - `client-build` 16、`client-modules` 9、`hook-bindings` 32、`panes-render` → 0。
  - `arch-snapshot`：预期 locale +4 各，`--write` 后 108 / 1287 / 1285 / 47 / 93 → 0；`check-keys` zh/en 无缺失；两个 `locale/*.json` 用 `JSON.parse` 验过语法。
- 风险 / 未覆盖：
  - 关于页是三段说明文字，宽窗口下会占几行；窄窗口换行正常，未新增列表样式（沿用 `md-settings-note`）。
  - 市场描述变长了一点，商店卡片的截断由市场前端决定，本轮无法在本机验证。
  - README 的截图仍是旧图（没有导读、没有 × 提示条）；截图重拍属于发版素材，留给 ci/下一轮，不在本轮改图。
  - `docs/features.md` 头部的「当前基线 v1.4.0」没有改（它由 major 版本核对时统一更新）。
- 用户可见：设置 → 关于 顶部能看到一段「插件说明」，读完知道这个插件做什么、四种会话与标注/产物能力、以及数据都在本机；市场条目与 README 的介绍与现在的功能一致。
- **CHANGELOG 草稿**：设置里的「关于」现在有一段插件说明，讲清四种会话、标注与产物能力，以及书库和笔记都保存在本机；市场介绍和 README 也同步更新到这一版的功能。

## T-20261202-B6b-FIX1 · 新增会话类型后整页崩溃（`undefined (reading 'sort')`）

- 现象：重启 DSH 后打开「PDF 阅读」，整页报 `Cannot read properties of undefined (reading 'sort')`，工作台不可用。
- 根因：`src/client/features/sessions/index.js` 的 `buildSessionIndex` 用具名字面量初始化每章/每产物的会话桶（`{ general: [], extract: [], qa: [], exercise: [] }`），收尾却按 `ALL_MODES` 逐个 `groups[mode].sort(...)`。B6b 把 `guide` 加进 `ALL_MODES` 后，任何**有会话**的章节都没有 `guide` 桶，于是对 `undefined` 调 `.sort`，异常在页面挂载时抛出，整个工作台崩掉。
- 修复：
  - `src/client/features/sessions/index.js`：新增 `emptyGroups(modes) => Object.fromEntries(modes.map(mode => [mode, []]))`，章节桶与产物桶都由 `ALL_MODES` 派生，桶的来源与排序循环从此同一份列表；JSDoc 的返回类型改为 `Record<string, object[]>`。
  - `src/client/app/use-workbench.js`：导入候选的「这条已在章节里」判断原来只遍历 `MODES`，导读会话会被当成没挂载过而重复列出；改为遍历 `ALL_MODES`。
- 验证：
  - 新增仓库外 `.dsh-scratch/b6b-guide-test.mjs` 的 4 条运行时回归（直接调 `buildSessionIndex`）：有导读会话时不抛、五个模式都有数组桶、导读进自己的桶、桶内按 updatedAt 倒序。该组 15 条 → 0。
  - `node scripts/build-client.mjs --out client.js` → 0（**1519.0 KB**），`node --check client.js` → 0。
  - 仓库内 29 个测试全过（`0/29`）；`arch-snapshot` → 0（108 / 1287 / 1285 / 47 / 93）；`check-imports` → 0。
  - 仓库外 `b5a-reveal-test` 14、`b5a-notice-test` 9、`b6a-session-test` 15、`paper-enhance-test` 39、`check-keys` 全部 0。
- 风险 / 未覆盖：
  - 这一类坑的形状是「新增模式只改 `session-modes.js`，但别处有字面量结构」。修完后章节桶/产物桶都派生自 `ALL_MODES`，后续加模式（例如 B6b 之后再加一种会话）不需要再动 index；其它字面量（如 `dialog` 的分组标题）都按 `props.modes` 渲染，已确认无同类问题。
  - 本次崩溃发生在会话索引构建阶段，属于整页级；修复后需真机确认书架、章节、阅读器都能正常打开（合并版手测清单 §0.6 启动冒烟 + §12.2 快速回归）。
- 用户可见：插件能正常打开，不再整页报错。
- **CHANGELOG 草稿**：修复新增「导读」后插件打开时整页报错（`undefined (reading 'sort')`）的问题。

## T-20261202-B3b-FIX1 · 答疑写法回到 02 规范（工作区未提交）

- 用户反馈：答疑回答「不伦不类」、可读性差。根因是上一版（B3b）把答疑提示词写成了「杂志导语 / 视频开场 / 钩子」那一套，与 `tools/规范/02_答疑.md` 正好相反（规范要求：第一段就是答案、2–4 步、禁止小标题/表格/动机/历史）。
- 修复（纯文案通道，只改 locale 字符串值）：
  - `qaContract`（zh/en）重写：第一段就是答案（「为什么」→「因为 X」）→ 2–4 步，每步一句白话 + 式子 → 需要时一句验算 + 一句边界；格式要求：行内 `$…$`、独立式子 `$$` 单独一行、短段落、有序步骤、**不要小标题/加粗小标题/表格**、不写动机/历史/「在数学中很重要」、不写杂志导语；≤500 字，短问题三句；术语首次出现给半句白话 + 符号；比喻最多一个。
  - `tierSeed.quick|close|long` 与 `tierHint.*` 同步改成同一套形状，档位只决定长度：快答 ≤250（结论 + 2–3 步）、精读 ≤700（结论 → 为什么 → 一个最小例子 → 一句边界）、长文落 PDF（对话三行：结论 / 关键一步 / 文件）。
  - `src/client/features/questions/inject.js`：答疑会话**一律**注入 `qaContract`（以前只有选了档位的才注入），档位只追加 `tierSeed`；导读/习题不受影响。
- 契约：locale 键不变（只改值），zh 1287 / en 1285 计数不变；seed 文本只影响**新建**会话，已开的旧会话提示词不变。
- 验证：
  - `node scripts/build-client.mjs --out client.js` → 0（**1519.5 KB**），`node --check client.js` → 0。
  - 仓库内 29 个测试全过（`0/29`）；`arch-snapshot` 无变化（108 / 1287 / 1285 / 47 / 93）；`b6a-session-test` 15、`b6b-guide-test` 15、`check-keys` → 0。
- 风险 / 未覆盖：
  - 模型是否照做需要真机：**新建** 2–3 个答疑会话（旧会话不会变），看「第一段是不是答案」「有没有小标题/表格」「长度是否守住」。
  - 这套文案是「数学讲义式」；如果用户更想要「先给直觉再给式子」的顺序，只需再调 `qaContract` 的句式，不动代码。
- 用户可见：新建的答疑会话（含快答/精读/长文三档）回答会变成：第一段直接给结论，下面 2–4 步带式子，不再有杂志式开场、标题和表格。
- **CHANGELOG 草稿**：调整了答疑的回答格式：第一段直接给答案，下面 2–4 步推导，公式单独成行；去掉了标题、表格和「开场故事」，快答/精读/长文只差长度。

## T-20261202-HF1 · 手测返修第一批（工作区未提交）

- 来源：用户 2026-12-02 在合并版手测清单里写下的失败备注。
- 修复：
  - **4.6 / 4.7 白纸「贴 / 撤」找不到**：`.md-session-actions` 原来 `opacity: 0`，只在行悬停时出现，白纸列表看起来像纯文本。新增 `.md-blank-list .md-session-actions { opacity: 1 }`，贴 / 撤 / 导出常显（`theme.js`）。
  - **4.1–4.3 没有旋转手柄、四角手柄**：根因是形状的手柄只在「选择」工具下渲染，而画完形状后并没有任何东西被选中。`createInkGestures` 新增 `onShape({ index })` 回调，画完形状立刻 `setSelection({ kind: 'shape' })`；手柄的渲染条件改为「形状选中即显示」（文本仍要求选择/文本工具）。Shift 语义不变：旋转 15° 吸附、拖角保持比例。
  - **5.10 日间增强文字过粗**：`feMorphology` erode 半径 `0.3 → 0.12`；日间三档同时收小（soft 1.25/0.72、clear 1.7/0.75、ink 2.3/0.78）。
  - **2.2 胶囊面板与设置页不同步**：按用户建议，胶囊 ⚙ 在 workbench 在场时不再维护第二份表单，改为调用 workbench 暴露的 `window.pdfdeskOpenSettings('clock')` 直接打开「设置 → 番茄钟」；workbench 不在页面时仍回退到胶囊内联表单（单独装番茄钟也能用）。workbench 在 `use-workbench.js` 挂载时注册 / 卸载时清理该钩子。
- 契约：无路由 / 存储 / locale 键变化；新增一个跨 bundle 的 window 钩子 `pdfdeskOpenSettings(tab)`（与 `study-clock` 胶囊的既有握手同一层，写进两边注释）。
- 验证：`build-client` → 0（**1520.7 KB**）；`node --check client.js` / `packages/study-clock/client.js` → 0；仓库内 29 个测试全过；`arch-snapshot` 108/1287/1285/47/93；`events` 18、`hook-bindings` 32、`client-modules` 9、`client-build` 16 全 0；仓库外 `paper-enhance-test` 39 条（更新 erode 半径与「纸面保持白」断言）→ 0，`b6a`/`b6b`/`check-keys` → 0。
- 风险 / 未覆盖：
  - 形状手柄在画笔等工具下也会显示，理论上可能挡住落笔；手柄自身 `pointerdown` 已 `stopPropagation`，需真机确认手感。
  - 白纸列表动作常显后，窄栏里三颗按钮（⤓ / 贴 / 删）会更挤，需真机看。
  - 仍未做：3.1/3.3 色盘改成弹出式 + 保存色块、3.4 白纸自定义色入口不够显眼、3.5 概念 chip 不出现、4.5 橡皮光标形状与大小、6.15 会话统计口径与导读速度、8.3 每 N 页一份、10 感悟搜索按钮化。
- 用户可见：画完矩形/椭圆/菱形立刻能看到四角与旋转手柄；白纸列表的「贴 / 撤 / ⤓」一直显示；日间文字增强不再那么粗；番茄钟胶囊的 ⚙ 直接打开设置页的番茄钟页签。
- **CHANGELOG 草稿**：修好了几处手感问题：画完形状就能直接拖角/旋转，不用再切选择工具；白纸列表的「贴到本页」按钮一直可见；日间文字增强的加粗调轻了；番茄钟胶囊的齿轮改为打开设置里的番茄钟页。

## T-20261202-HF2 · 手测返修第二批：旋转、贴白纸、日间增强（工作区未提交）

- 来源：用户对手测返修第一批的真机反馈。
- 修复：
  - **旋转后变平行四边形**：`.md-annot-ink` 是 `viewBox="0 0 1 1"` + `preserveAspectRatio="none"` 的拉伸空间，在里面 `rotate(θ)` 实际是剪切。`marks.js` 改为按页面纵横比的矩阵 `M = S⁻¹·R(θ)·S`（`ratio = 高/宽`）；新画的形状把页面 `ratio` 一起存进条目，老条目回退 A4。`geometry.js` 新增 `shapeRatio / shapeToDisplay / shapeFromDisplay`，命中测试、手柄定位、旋转拖拽、拖角缩放都改用同一套换算（旋转角度改在**显示空间**里量，拖手柄跟手）。
  - **「影子层叠」**：被选中的形状同时画了两条虚线框——SVG 里的未旋转 AABB 虚线框 + 阅读器的 HTML 旋转虚线框。删掉 SVG 里那条，只保留会跟着旋转的 HTML 框。
  - **贴白纸入口**：阅读器子工具条（数学模式）新增「贴白纸」按钮：优先复用手边最新一张没贴页的白纸，没有就新建一张，然后贴到当前页并广播 `pdfdesk:blanks-changed`；页面卡片随即出现。新增 locale 键 `blankPinButton`（zh/en）。
  - **日间增强失真**：去掉 `feMorphology`（它把抗锯齿边缘吃掉，看起来「少几个像素」），只留平缓的对比曲线（soft 1.12 / clear 1.25 / ink 1.45，支点 0.80/0.82/0.85），纸面保持白、字形不再被腐蚀。
- 契约：locale zh 1287→**1288** / en 1285→**1286**（`blankPinButton`）；无路由 / 存储 / 事件名变化（贴页复用既有 `PUT /pdfdesk/blanks`）。
- 验证：`build-client` → 0（**1523.9 KB**）；`node --check` → 0；仓库 29 个测试全过；`arch-snapshot` 108/1288/1286/47/93；`client-build` 16、`hook-bindings` 32、`events` 18 全 0；`paper-enhance-test` 39（去掉 morphology 断言、放宽纸面白度阈值）→ 0；`check-keys` → 0。
- 风险 / 未覆盖：
  - 旋转与手柄的修正是几何改动，需要真机确认：画矩形→旋转→四角拉伸；旋转后的命中（点选）是否还准；连续模式里同一页的副本是否同样正确。
  - 页面纵横比按 A4 回退处理老形状；非 A4 版面里绘制的新形状会带自己的 ratio，但**老**旋转形状可能略有偏差（新功能，影响面小）。
  - 日间增强现在很轻；如果用户仍觉得不适，可以再降或直接去掉「日间」这条链路。
  - 胶囊 ⚙ 的改造只在 workbench 页生效（设置对话框属于该页）；其它页面仍回退到胶囊内联表单——用户若希望「任何页面都打开设置」，需要另定方案。
  - 仍未做：3.1/3.3 色盘弹出化与保存色块、3.5 概念 chip、4.5 橡皮光标、6.15 统计口径与导读速度、8.3 每 N 页一份、10 感悟搜索按钮化。
- **CHANGELOG 草稿**：旋转形状不再变成平行四边形，选中框也不再叠出重影；阅读器工具栏新增「贴白纸」，把白纸直接贴到当前页；日间文字增强不再吃掉笔画像素。

## T-20261202-HF3 · 白纸卡片可拖动（工作区未提交）

- 用户要求：贴在页面上的白纸卡片必须能拖动（此前位置固定为默认位）。
- 入口：`src/client/features/blanks/blanks.js` 的 `BlankCards`。
  - 卡片改为指针拖动：`pointerdown` 记录起点与页面的 `getBoundingClientRect()`，`pointermove` 把像素位移换算成页内比例并夹在页内，`pointerup` 时若移动超过 3px 就 `PUT /pdfdesk/blanks`（只带 `placement.x/y`，保留 `w/h/page`）并广播 `pdfdesk:blanks-changed`；未移动的按下仍按「打开白纸」处理（原来由 `onClick` 承担，现在合并到 `pointerup`，避免拖动后误开）。
  - 拖动中卡片带 `md-blank-card-dragging` 类，位置实时跟随；请求失败时卡片回到存储位置。
- 契约：无新路由 / 键 / 事件；复用既有 `PUT /pdfdesk/blanks` 的「只改 placement」语义。
- 验证：`build-client` → 0（**1526.5 KB**）；`node --check` → 0；仓库 29 个测试全过；`arch-snapshot` 108/1288/1286/47/93；`client-build` 16、`client-modules` 9、`hook-bindings` 32、`events` 18 → 0；`paper-enhance`/`b6a`/`b6b`/`check-keys` → 0。
- 风险：拖动与「打开」共用同一个按钮，3px 阈值需要真机确认；画笔模式下卡片仍在捕获层下，需先换手/选择；触屏拖动未测。
- 补记（同日）：第一版漏了 `const [drag, setDrag] = useState(null)` / `const dragRef = useRef(null)` 两行声明，页面在有白纸卡片时报 `drag is not defined`；已补上并重编（1526.5 KB）。esbuild 不检查未声明标识符，这类错误只能靠真机或渲染测试发现——门禁没拦住，记在这里。
- 用户可见：PDF 页上的白纸卡片可以用鼠标拖到任意位置，松手后位置会记住。
- **CHANGELOG 草稿**：白纸卡片现在可以在页面上拖动，松手后位置会保存。

## T-20261202-HF4 · 白纸卡片：拖出页外、缩放、右栏关闭（工作区未提交）

- 用户反馈：白纸「功能不全」「应当允许拖拽到 PDF 外」「关闭不自然」「不能缩放」。
- 修复（`src/client/features/blanks/blanks.js` + `app/theme.js`）：
  - **拖出页外**：移动不再夹在页内（原 `0 .. 1-w`），改为 x ∈ [-0.6, 1.4]、y ∈ [-0.4, 1.4] 的页内比例，卡片可以停在纸边/页外（批注层是 `overflow: visible` 的平面，允许越出纸张）。
  - **缩放**：卡片右下角新增 14px 缩放把手（`md-blank-card-resize`，nwse-resize），拖动实时改 `w/h`（夹在 0.06–1.6），松手时与位置一起 `PUT /pdfdesk/blanks`；拖动中卡片带 `md-blank-card-dragging`。
  - **关闭**：右栏内联白纸编辑器（`BlankSideView`）此前没有任何关闭控件；现在编辑器工具条末尾有 ×（`md-blank-close`），点了把右栏切回该章的阅读 tab（`sidebarRight.openResource(sideAddress(...))`），不留下空 tab。磁盘上的白纸与页面卡片不受影响。
- 契约：无新路由 / 键 / 事件；仍然只写既有 `placement {page,x,y,w,h}`。
- 验证：`build-client` → 0（**1528.9 KB**）；`node --check` → 0；仓库 29 个测试全过；`arch-snapshot` 108/1288/1286/47/93；`client-build` 16、`client-modules` 9、`hook-bindings` 32 → 0；`paper-enhance`/`b6a`/`b6b`/`check-keys` → 0。
- 风险：页外卡片的可见性取决于阅读器 stage 的滚动/裁剪，需真机确认能拖到纸边外并看见；缩放手柄与卡片点击的 3px 阈值共用，触屏未测；右栏关闭依赖宿主 `sidebarRight.openResource`，没有该服务时按钮不出现（`BlankSideView` 不传 `onClose`）。
- 用户可见：白纸卡片能拖到 PDF 外、右下角可拉大拉小、右栏编辑器有明确的关闭按钮。
- **CHANGELOG 草稿**：白纸卡片可以拖到纸张外、可以拖动右下角缩放；在右侧栏编辑白纸时，工具条上有明确的关闭按钮。

## T-20261202-HF6 · 白纸卡片改开编辑器弹窗（工作区未提交）

- 现象（用户截图）：点开白纸卡片之后，画面只有一张白纸 + 笔迹，没有任何工具条——看起来「白纸只有笔」。
- 定位：把真实的 `BlankView`（inline）SSR 成 HTML 再套插件 CSS，在 370px 与 1120px 两种容器里截图，工具条（9 个工具 + 颜色 + 线宽 + 撤销/重做/清空/导出/关闭）都正常渲染。也就是说布局没问题；问题是**点卡片根本没有打开编辑器**——原实现先调 `sidebarRight.openResource(blankSideAddress(...))`，右栏收起或拒绝该 tab 时既不抛错也不显示，用户看到的就是「什么都没发生」，于是只在 PDF 页上画了几笔。
- 修复：
  - `BlankCards.open()`：卡片点击**直接打开编辑器弹窗**（`GET blanks?id=` → `BlankView` 的 Modal），不再依赖右栏；右栏 tab 的注册保留给其它入口。
  - 阅读器工具栏「＋ 新建白纸」：建好之后广播新事件 `pdfdesk:edit-blank`（`detail.id`），由页面上的 `BlankCards` 收到并打开同一个弹窗——编辑器只有一份实现，不新增第二套。
  - `BlankCards` 的 `useEffect` 里同时监听 `pdfdesk:blanks-changed` 与 `pdfdesk:edit-blank`。
- 契约：新增跨包事件 `pdfdesk:edit-blank`（已登记 `shared/events.js` 的 `CROSS_BUNDLE_EVENTS`，`events` 守卫 18→**19** 条）；无路由 / 存储 / locale 变化。
- 验证：`build-client` → 0（**1530.6 KB**）；`node --check` → 0；仓库 29 个测试全过（`events` 19 条）；`arch-snapshot` 108/1288/1286/47/93；`blank-test` → `BLANKS OK`；`check-keys` → 0。
- 风险：点卡片改成弹窗后，右栏编辑路径暂时只保留给章节列表；如果用户更想要右栏编辑，需要先修「右栏拒绝/收起时如何确认」再切回去。弹窗在大窗口下占 96vw/96vh，工具条在顶部。
- 用户可见：点白纸卡片会直接弹出编辑器，顶部工具条（手/笔/橡皮/文字/直线/箭头/矩形/菱形/椭圆 + 颜色 + 线宽 + 撤销/重做/清空/导出 + 关闭）都在；「＋ 新建白纸」建好后同样直接弹出编辑器。
- **CHANGELOG 草稿**：修好了白纸卡片点开后没有工具栏的问题：现在点卡片会直接打开白纸编辑器，所有画笔、橡皮、文字、形状、颜色、撤销和导出都在顶部工具条上。

## T-20261202-HF7 · 白纸卡片被捕获层挡住点击（工作区未提交）

- 现象：HF6 之后点卡片仍然「没有区别」——不弹编辑器，只在页面上多画几笔。
- 根因：`.md-blank-card` 的 `z-index: 9`，而页面上的透明捕获层 `.md-canvas-capture` 是 `z-index: 20`；同时卡片没有 `pointer-events`，从 `.md-annot` 继承了 `none`。于是卡片看得见却点不到，**每次点击都被捕获层接走，变成在页上落笔**——这正是「点开白纸卡片之后只有笔迹」的原因。
- 修复（`app/theme.js`）：
  - `.md-blank-card` 提到 `z-index: 30`（高于捕获层）、显式 `pointer-events: auto`；
  - 边框改成强调色 45% 混合，让白纸在白页上能被一眼看见。
- 验证：用真实 CSS 搭最小页面（canvas + 捕获层 + 卡片），无头浏览器里 `document.elementFromPoint(卡片中心)` 返回 `md-blank-card-paper`（修复前是 `md-canvas-capture`），截图 `.dsh-scratch/tester-u1/blank-card-hit.png`；`build-client` → 0（**1531.0 KB**）；仓库 29 个测试全过；`events` 19 条、`client-build` 16、`client-modules` 9、`hook-bindings` 32 → 0；`arch-snapshot` 108/1288/1286/47/93。
- 风险 / 未覆盖：
  - 卡片现在压在所有页面层之上，卡片覆盖的区域不能落笔（点卡片即打开编辑器）——有意为之；若用户要在卡片上作画，需要再讨论。
  - 如果用户看不到卡片本体，那说明「贴白纸」的 pin 没成功（失败目前是静默的）；下一轮可加一条可见提示。
- 用户可见：白纸卡片能点开编辑器，且在白色页面上有一圈淡淡的强调色描边。
- **CHANGELOG 草稿**：白纸卡片现在真的能点开了（之前点击会被页面接走变成落笔）；卡片在白纸上也更容易看见。

## T-20261202-HF8 · 白纸动作改为可见反馈（工作区未提交）

- 背景：用户连续反馈「点白纸卡片没反应」，而 HF4–HF7 都没能定位。按用户要求写下第一性原理排查清单（见交接文档 §2.0），同时先把**静默失败**去掉，让下一次点击能给出证据。
- 改动（`reader.js` + locale）：
  - 「贴白纸」：成功后阅读器里显示一行「白纸已贴到第 N 页」；失败显示「贴到页面失败：<原因>」。
  - 「＋ 新建白纸」：成功显示「已新建一张白纸」，失败显示「新建白纸失败：<原因>」。
  - 都在 4 秒后自动消失，复用 `.md-reader-note` 行，不新增工具栏按钮。
  - locale 新增 `blankPinDone` / `blankNewDone`（zh/en 各 +2 → **1290 / 1288**）。
- 验证：`build-client` → 0（**1532.2 KB**）；`node --check` → 0；仓库 29 个测试全过；`arch-snapshot` 108/1290/1288/47/93；`check-keys` → 0；`client-build` 16、`hook-bindings` 32 → 0。
- 目的：下一次用户点「贴白纸」或「新建白纸」时，先看到**成功还是失败**，就能把 6 条前置条件里的第 1 条和第 3/5 条区分开，不用再猜。
- 用户可见：贴白纸/新建白纸会有一行结果提示；失败时写明原因。
- **CHANGELOG 草稿**：贴白纸和新建白纸现在会给出结果提示，失败时说明原因。

## T-20261202-HF5 · 白纸：页外驻留、右栏卡片、新建入口、缩放阻尼（工作区未提交）

- 用户反馈：缩放太快；拖出 PDF 后不能一直停在纸外；右栏预览里看不到白纸卡片；没有「新建白纸」入口。
- 修复：
  - **页外驻留**：根因在 Host——`stores/blanks.js` 的 `placementOf` 把 `x/y` 夹回页内、`w/h` 夹在 0.08–0.8/0.85，所以松手一刷新就弹回纸内。现在 `x/y` 允许 **-1..2**、`w/h` 允许 **0.06..1.6**（客户端拖动范围 -0.6..1.4 与之一致），卡片可以一直停在纸边外；尺寸放大不再被 0.8 拦。
  - **右栏卡片**：`reader/side.js` 的 `children`/`overlay` 补上 `BlankCards`，右栏单页/连续两种模式都能看到并操作页面上的白纸卡片（点开仍是右栏编辑器）。
  - **新建白纸**：阅读器子工具条新增「＋ 新建白纸」：`POST blanks` 建一张，广播 `pdfdesk:blanks-changed`，并直接在右栏打开它；旁边的「贴白纸」仍是贴到当前页。
  - **缩放阻尼**：卡片缩放改为 0.6 倍指针位移（原来 1:1，窄栏里显得太冲），仍在 0.06–1.6 内。
- 契约：`placement` 的取值域**放宽**（`x/y` -1..2、`w/h` 0.06..1.6）；老文件里的页内数据不受影响，不需要迁移。仓库外 `blank-test.mjs` 的夹取断言已按新语义更新（`x=0.7` 不再被夹成 0.5）。
- 验证：`build-client` → 0（**1530.7 KB**）；`node --check` → 0；仓库 29 个测试全过；`stores` 54 条 → 0；`arch-snapshot` 108/1288/1286/47/93；`blank-test` → `BLANKS OK`。
- 风险 / 未覆盖：
  - 页外卡片的可见性受阅读器 stage 的滚动裁剪影响，需真机确认能拖到纸外并看见、右栏也一样。
  - 白纸编辑器的工具集仍是：手 / 笔 / 橡皮 / 文字 / 直线 / 箭头 / 矩形 / 菱形 / 椭圆 + 颜色、线宽、撤销重做、清空、导出 PNG；**没有选择/移动/删除单个元素、没有荧光笔、没有页面缩放**——「功能不全」的真正缺口在这里，见下一单元。
- 用户可见：白纸卡片能停在 PDF 外、右栏也能看到卡片、工具栏能新建白纸、缩放不再一拉就飞。

## T-20261202-HF9 · 白纸编辑器弹窗比视口高，工具条被顶出屏幕（工作区未提交）

- 现象（用户两次截图，同一画面）：点开白纸后只有一张白纸 + 笔迹，没有标题、没有工具条、没有关闭按钮，看起来「白纸只有笔」。用户由此判断「点卡片没反应」「没有新建入口」。
- 根因（第一性原理，已复现）：
  - 白纸编辑器走宿主 `Modal`（`KitModal`），宿主卡片 `.Modal_dialog` 默认只给宽度、**没有高度上限**；`.md-blank-modal` 也只给了宽度。
  - 卡片内容 = 标题行 58 + 正文上边距 20 + 工具条 45 + 间距 8 + 纸面区 957 + 间距 20 + 底部 52 + 内边距 24 ≈ **1170px**，而窗口内容高 800；宿主 `.Modal_root` 是 `display:flex; align-items:center`，**超高卡片被垂直居中**，上下各溢出约 185px。
  - 于是标题行和整个工具条（y=-101..-56）落在视口上方，屏幕里只剩纸面中段——与用户截图逐像素一致（纸面 x=309、y=-36、宽 660）。
  - 点击一直是对的：卡片确实打开了编辑器，只是打开的东西看不见工具条，所以「看起来没变化」。HF4–HF7 追的点击链路不是根因。
- 修复（`app/theme.js`，仅 CSS）：按宿主 Modal 文档的约束——卡片用 `max-height: 100%` 封顶，不要自己算视口：
  - `.md-blank-modal { max-height: 100% }`；
  - 卡片到纸面区之间每一层都可收缩：`.md-blank-content { flex: 1 1 auto; min-height: 0 }`、`.md-blank-content > div:last-child`（宿主 body 槽）、`.md-blank-modal .md-modal-body`（宿主 primitives 缺失时的回退弹窗同槽）、`.md-blank-body { flex: 1 1 auto; min-height: 0 }`；
  - `.md-blank-rail { flex: none }`，工具条不被压缩；
  - 935px 的纸面改由 `.md-blank-stage` 内部滚动（`overflow:auto` + `min-height:0` 原本就有）。
- 契约：无。只改 CSS 的布局属性，不动 DOM/状态/事件/路由/locale/存储；按钮集合不变。
- 验证（本地回放：真实宿主 CSS `vendor/host-ui.css` + 真实插件 CSS + 真实 Modal DOM，1280×800）：
  - 修复前：`.Modal_dialog` y=-183 h=1166，工具条 y=-101（屏外），纸面 y=-36 —— 与用户截图一致；
  - 修复后：`.Modal_dialog` y=24 h=752，工具条 y=106，纸面 y=171，纸面区滚动 (959/545)；
  - 六张截图（1280/1600/1920 × 明暗）：`.dsh-scratch/tester-u1/blank-modal-{light,dark}-{1280,1600,1920}.png`；回退弹窗另验（工具条可见、内部滚动）；
  - 新增守门测试 `test/blank-modal-fit.test.mjs`（7 条）：拿修复前的 CSS 跑 6 条红、修复后全绿，确认这条守卫会咬人；
  - `build-client` → 0（**1532.9 KB**）；`node --check` → 0；仓库 **30/30** 测试全过；`arch-snapshot` 108/1290/1288/47/93；`check-routes` / `check-imports` → 0；`check-keys` / `check-deps` → 0；仓库外 `paper-enhance` 39、`b6a` 15、`b6b` 15、`blank-test` → 0。
- 风险 / 未覆盖：
  - 800px 高的窗口里，935px 的纸面在纸面区内滚动，用户要滚一下才看到下半张；这是「纸面固定 A4 尺寸」的取舍。要做「整页适配」得另开单元（只影响显示尺寸，笔迹是归一化坐标）。
  - 真机还没验证：客户端改动要重启 DSH 才会载入新 `client.js`。
- 用户可见：白纸编辑器打开后标题、工具条（手/笔/橡皮/文字/直线/箭头/矩形/菱形/椭圆 + 颜色 + 线宽 + 撤销/重做/清空/导出）、关闭按钮都在；纸面在工具条下方滚动。
- **CHANGELOG 草稿**：修好了白纸编辑器「只有一张白纸、没有工具条」的问题：编辑器太高时不再被弹窗居中顶到屏幕上方，标题、工具栏和关闭按钮始终可见，纸面在下方滚动。

## T-20261202-HF11 · 自定义颜色改为锚定弹出层 + 保存色块（工作区未提交）

- 用户反馈：「会产生遮挡，尤其是上方工具栏，建议新呼出一个菜单而不是悬浮菜单，且是否已自定义不明显，应当添加保存按键，将颜色保存为方块供选择」；窄栏「依然会遮挡」；白纸「白纸无按钮」（后者已由 HF9 解决）。
- 根因：`ColorFieldButton` 在 `inline: true` 的调用点把整个 `ColorField` **内联展开**在色板行里，把工具栏挤开/遮住；没有 `inline` 的白纸入口则开宿主 Modal（另一种不一致）。用户改过的颜色没有任何记录，也看不出当前色是不是自定义。
- 修复（`features/ink/controls.js` + `app/theme.js` + `shared/storage-keys.js` + `shared/locale.js`）：
  - `ColorFieldButton` 一律改为**锚定弹出层**：`createPortal` 到 `<body>`（不受 rail 的 `transform`/`overflow` 影响），`position: fixed`、宽 300、`max-height: calc(100vh - 16px)`、内部滚动；锚点居中、贴边钳制、下方放不下时自动翻到上方（实测 y=748 的锚点翻到上方且完整在视口内）。
  - 点外部 / Esc 关闭；弹层里换色保持打开，方便连续调。
  - 底部「保存」把当前色存成色块：`localStorage` 键 `pdfdesk:customColors`（JSON 数组，最新在前，最多 10 个），色块在滚轮下方直接可点，右键删除；存过之后按钮文案变「已保存」。
  - 色板行的「＋」在**当前色不是固定色**时显示成该颜色（深色上自动用浅色字形，反之亦然），一眼看出「正在用自定义色」。
  - 弹层自带 `--pdf-*` → `--dsw-*` 的 token 映射（portal 在 `.md-root` 外，与热力图/环境弹窗同一做法）。
  - 五个色板（普通笔 / 荧光笔 / 文字 / 形状描边+填充 / 白纸）走同一组件，行为一致；`inline` 参数仍被接受但不再影响布局（调用点零改动）。
- 契约：新增 localStorage 键 `pdfdesk:customColors`；locale zh/en 各 +6（`customColorSave/Saved/SaveHint/Empty/SavedHint/RemoveHint`）→ **1297 / 1295**；无路由、事件、存储结构变化；未新增依赖（`react-dom` 是宿主提供的 external，`vendor/host-ui.cjs` 早就在用）。
- 验证：真实组件（esbuild 打包 + 无头 Edge 点击）实测：`＋` 点击后弹层 300×437、3 个已存色块、按钮显示「已保存」（当前色在已存列表里）、`data-custom="true"`；锚点贴底时弹层翻到上方且完整可见；明暗两套截图 `.dsh-scratch/tester-u1/popover-{light,dark}-top.png`、翻面 `.dsh-scratch/tester-u1/popover-light-bottom.png`。`build-client` → 0（**1541.8 KB**）；`node --check` → 0；仓库 **30/30**；`arch-snapshot` 108/1297/1295/48/93；`check-routes`/`check-imports`/`check-keys`/`check-deps` → 0。
- 风险 / 未覆盖：
  - 弹层 437px 高，窗口很矮时靠内部滚动（已验证 `max-height` 生效路径，未逐一截图每种高度）。
  - 已存色块是**一套共用**的（不按笔/荧光笔/白纸分开），用户原意是「保存我常用的颜色」；要按色板分开再加 paletteId。
  - 真机未验证（需重启 DSH）。
- 用户可见：点「＋」不再挤开工具栏，而是一个浮动色盘；可把当前颜色「保存」成色块反复使用，右键删除；用自定义色时「＋」本身显示该颜色。
- **CHANGELOG 草稿**：自定义颜色改成浮出色盘，不再遮挡工具栏；可以把调好的颜色保存成色块，下次一点就用，右键删除。

## T-20261202-HF10 · 斜橡皮光标 + 橡皮大小可调（工作区未提交）

- 用户反馈：「我指的是光标，光标改成斜的更顺眼，判定点在橡皮头（橡皮也应该可以调整大小）」。
- 根因：橡皮光标是一个竖直的方盒图标、热点在盒子中部；判定半径 `inkEraseReach(每条笔画的宽度)` —— 橡皮没有自己的大小，细线比粗线难擦，界面上也调不了。
- 修复（`features/reader/reader.js` + `app/theme.js` + `shared/locale.js`）：
  - 橡皮光标换成斜握橡皮（28×28，`rotate(38)`），热点 `4 19` 落在橡皮擦头的前角；白纸编辑器与右栏预览共用同一条规则。
  - 橡皮判定改为**自己的直径**：新增 `annotEraseSize`（默认 14px，8–40），`eraseReach = inkEraseReach(annotEraseSize, 版面宽)`，与笔画宽度无关。
  - 橡皮工具的面板里新增「橡皮大小」滑杆 + `Npx` 数值（复用 `.md-note-style-row`，260px 面板内一行放得下，实测 overflow 0）。
- 契约：locale zh/en 各 +1（`annotEraseSize`）→ **1291 / 1289**（本单元后 HF11 又 +6）；无路由/事件/存储键变化（橡皮大小不持久化，跟随阅读器实例）。
- 验证：光标字形 6× 预览 `.dsh-scratch/tester-u1/eraser-cursor-preview.png`（热点红点正落在橡皮头）；面板明暗两张 `erase-panel-{light,dark}.png`；`build-client` → 0（**1534.0 KB**）；`node --check` → 0；仓库 30/30；`arch-snapshot` 当时 108/1291/1289/47/93；`check-keys` → 0。
- 风险 / 未覆盖：橡皮大小不记忆（每次进阅读器回到 14px）；真机未验证。
- 用户可见：橡皮改成斜的橡皮图标，光标热点在橡皮头；橡皮面板里可以调橡皮大小（8–40px）。
- **CHANGELOG 草稿**：橡皮换成了斜橡皮光标，热点在橡皮头上；橡皮大小可以在工具面板里调。

## T-20261202-HF13 · 白纸改为「PDF 左 + 白纸右」并排（工作区未提交）

- 背景：用户要求白纸编辑时 PDF 始终可见（PDF 左、白纸右），并排宽度可拖、记住比例；从右侧预览点开时离开对话页、切回 PDF 阅读页。
- 改动（`features/blanks/blanks.js`、`features/sessions/navigation.js`、`app/use-workbench.js`、`features/reader/reader.js`、`features/reader/view-prefs.js`、`app/theme.js`、`shared/storage-keys.js`、`shared/locale.js`）：
  - **打开链路统一**：卡片点击 / 章节「白纸 → 打开」/ 右栏白纸 tab / 「＋ 新建白纸」都走 `requestDeskOpen(bookId, code, page, blankId)`——已有机制（`layout.selectPanel('pdfdesk')` + 未挂载时重放）负责把主区域切回阅读页并打开该章该页，`openFromSide` 收到 `blankId` 后调用新的 `openBlankPane`。右栏白纸 tab 打开时同时 `layout.closeRightbar()`，避免两份编辑器。
  - **并排**：`ReaderView` 外层新增 `.md-reader-shell`；右侧 `.md-blank-pane`（宽 = `--md-blank-pane`，25–75%，默认 50%）+ 8px `.md-blank-grip`：拖动时直接改 CSS 变量（不触发 React 重渲染），松手写 `pdfdesk:blankSplit`，双击复位 50%。新增 `BlankPane`（按 id 载入白纸，渲染 `BlankView inline`），编辑器工具条/状态/× 原样复用。
  - **CSS**：`.md-blank-page` 加 `box-sizing: border-box`（窄栏里原来会因 2px 边框溢出出横向滚动条）；`.md-reader-shell[data-blank="open"] .md-reader { right: calc(var(--md-blank-pane) + 8px) }`。
  - locale 新增 `blankSplitLabel`（zh/en）；`pdfdesk:edit-blank` 事件保留登记，但当前已没有发送方。
- 契约：新增 localStorage 键 `pdfdesk:blankSplit`；locale 各 +1 → **1298 / 1296**；白纸编辑不再默认开宿主 Modal（极端情况仍可回退）。
- 验证：真实 CSS 几何回放 1200×760（`.dsh-scratch/split-page.mjs` + `split-shot.mjs`）：50% → reader 0..592 / grip 592..600 / pane 599..1200；25% → pane 301；75% → pane 901；截图 `split-{25,50,75}.png`（白纸面板不再有横向滚动条）。`build-client` → 0（**1549.5 KB**）；`node --check` → 0；仓库 **30/30**；`arch-snapshot` 108/1298/1296/49/93；`check-routes` / `check-imports` / `check-keys` / `check-deps` → 0；仓库外 `paper-enhance` / `b6a` / `b6b` / `blank` → 0。
- 风险 / 未覆盖：
  - **窄窗口还没处理**：<760px 时白纸会挤占 PDF（计划里 U3 的「白纸接管 + 返回 PDF」未做）。
  - 真机未验证；拿不到 `layout` 服务时只切插件内部状态、不切宿主主区域。
  - 白纸仍是一张 A4（无限画布是 U4/U5，未开始）。
- 用户可见：点白纸卡片 / 白纸列表「打开」/＋新建白纸，PDF 留在左边（可翻页、可标注），白纸在右边一栏；中间分隔条可拖、比例会记住、双击复位；从右侧栏的白纸 tab 打开会自动跳回 PDF 阅读页并并排。
- **CHANGELOG 草稿**：白纸改成和 PDF 并排：PDF 在左、白纸在右，中间分隔条可拖动并记住比例；从右侧预览打开白纸也会自动回到阅读页。

## T-20261202-HF12 · 白纸卡片拖出纸面闪烁（工作区未提交）

- 现象：把白纸卡片拖到 PDF 页面外时画面闪。
- 根因（实测）：卡片是页面的绝对定位子元素，页面在 `overflow:auto` 的 stage 里；拖出页面会让 stage 的可滚动区域变大 → 滚动条出现 → stage 的 clientWidth 900→885 → 居中的页面左移 7px（真机还会触发按宽度重算缩放）→ 卡片跟着页面走；而拖拽手势用的是按下瞬间缓存的版面矩形，于是每帧都在追一个移动的目标。
- 修复：`.md-reader-stage` 加 `scrollbar-gutter: stable`；`BlankCards.moveDrag` 每次移动重新读取版面矩形（不再用按下时缓存）。
- 验证：真实 CSS 回放（`.dsh-scratch/blank-drag-overflow*.mjs`）：修复前页面 x 在 240/233 之间跳，修复后恒为 233、clientWidth 恒 885；`build-client` → 0；仓库 30/30；`arch-snapshot` 不变。
- 风险 / 未覆盖：卡片仍会给 stage 制造横向可滚动区域（只是不再改宽度）；若真机还闪，就上计划里的结构修法（卡片层移到非滚动层）。
- 用户可见：白纸卡片拖到页面外不再闪。
- **CHANGELOG 草稿**：修好了把白纸卡片拖到 PDF 页面外时画面闪烁的问题。

## T-20261202-HF14 · 白纸改成无限画布（工作区未提交）

- 用户要求：「白纸应当有『添加下一张』……其实最好直接是 canvas 无限画布，这样没有下一张的问题」。
- 实现：
  - **Host**（`src/host/stores/blanks.js`）：元素坐标不再夹在 0..1 —— `coord()` 允许 **-1000..1000**、`span()` 允许 0.0005..1000（1 = 一张 A4 宽/高），因此笔迹可以落在纸外任意处；每张白纸新增 `view: { x, y, zoom }`（画布 px，zoom 0.2–4），保存时可选、缺省 `0/0/1`，只带 `view` 的 PUT 不动笔迹。
  - **Client**（`src/client/features/blanks/blanks.js`）：`BlankView` 改成 `.md-blank-viewport` + `.md-blank-world`（17×17 张 A4 的世界层，原点 -8,-8），A4 只画一张淡纸影作为参照；滚轮平移、`Ctrl/⌘ + 滚轮`以指针为锚缩放、手形工具拖动平移；工具条新增 `− 82% +`（百分比按钮 = 适应内容）；视图 600ms 防抖独立保存，拖动/缩放结束立即保存。新增 `blankBounds()` 算内容外接框用于首屏适配与「适应内容」。
  - **marks.js**：`InkMarks` 支持 `viewBox` 与 `unit { w, h, u0, v0 }`，文字框按「一张 A4 = 794×1123 px」定位（世界层里百分比会按整个画布算，必须换成 px）；不改的调用方行为不变。
  - **CSS**：新增 `.md-blank-viewport / .md-blank-world / .md-blank-paper / .md-note-editor-host`，`.md-blank-stage` 改成裁切容器（不再滚动），并把笔/橡皮/十字/抓手光标加到 viewport 上。
- 契约：白纸记录新增可选 `view` 字段；**文件仍是 `format: 1`、旧数据零迁移**。
- **与方案的偏离（有意）**：计划写的是「format 2 + 画布单位 + 迁移」，实际做成「仍是 A4 归一化分数、允许越界 + 新增 view」。理由：现有渲染、命中、旋转补偿、导出都建立在「A4 比例」上，换单位要重写这些并做一次数据迁移；现在的做法达到同样的无限画布效果，旧数据零风险。若以后要真正的画布 px 存储，可单开一个 U4b。
- 验证（真实组件回放：esbuild 打包 + 无头 Edge，`.dsh-scratch/canvas-page.mjs` / `canvas-shot.mjs`）：
  - 首屏把内容适配进 884×593（zoom 0.8235，纸面可见）；
  - `Ctrl+滚轮`缩放锚点不动（世界点 6774.8 始终映射到 442px，实测 442.1）；
  - 手形拖动 (-140,-90) → 纸面位移 (-135,-88)；
  - 4 条真实笔迹 + 1 个文字框位置一致（截图 `canvas-{1-fit,2-zoom,3-pan}.png`）。
  - `build-client` → 0（**1564.2 KB**）；`node --check` → 0；仓库 **30/30**（`blank-modal-fit` 的 stage 断言按新的裁切/滚动语义更新）；`arch-snapshot` 108/1298/1296/49/93；`check-routes` / `check-imports` → 0；仓库外 `blank-test`（含 `view` 与越界坐标断言）→ `BLANKS OK`；`stores` 54 条 → 0。
- 风险 / 未覆盖：
  - 画布可视范围 ±8 张 A4（约 ±6.3k × ±9k px），再远画不进去（世界层边界）；够用但不是数学意义的无限。
  - 真机未验证；卡片缩略图、按内容导出还没做（U6）。
  - 笔宽与橡皮尺寸仍是**屏幕像素**（缩放时视觉不变，和 PDF 墨迹一致）。
- 用户可见：白纸变成一整块可拖动/缩放的无限画布，没有「页」；A4 只留一张淡纸影；滚轮平移、Ctrl+滚轮缩放、手形拖动；工具条有 `− / 百分比 / +`，百分比按钮一键适应内容。
- **CHANGELOG 草稿**：白纸改成了无限画布：不再分页，可以自由平移和缩放，原来的 A4 只留一圈淡淡的纸影作参照。

## 待做（下一会话）：白纸草稿能力

- 选择工具：点选/框选、拖动、删除单个笔迹/形状/文字（复用 `geometry.js` 的 `inkHit` 与 reader 的选择渲染思路）。
- 荧光笔：半透明 + 宽度，复用 `markerPen` 的绘制参数。
- 页面缩放：白纸页 50%–200%，与 reader 的 `readerScale` 一致地记住。
- 卡片右键菜单：撤下 / 导出 / 删除 / 复制。
- 以上做完再谈「插入图片 / 插入 PDF 页」。

## 2026-12-02 · 晚 2 · 1.7.0 手测剩余项 + 白纸 U3/U6（工作区未提交）

> 入口：1.7.0 手测清单 §3.5 / §6.15 / §2.2 / §10 / §8.3 / §5.10；白纸方案 U3/U6。
> 本文是 2026-12-02 晚这一批的**唯一**改动记录；HF9–HF14 在上文各自小节，本节只记本轮新增/修补。

### 一、用户可感知的变化（CHANGELOG 取这一段）

1. **导读不再手工排版，速度回来了**：导读契约从「照 04 版式手写 tex → 编译 → 出预览 → 反复改版式」改成「正文写成 Markdown → 调一次 `article_pdf`」。并明确禁止 `.tex`、xelatex/typst、`pv-*.png` 预览微调，本章最多读 3 页。真机日志（Serre 第一章导读）显示旧链路 22 分钟、72 步、8 次 xelatex、20+ 次预览图读取，只为 4 页 PDF；新链路只走一次 Host 排版。
2. **概念 chip 多了一个「?」**：`懂了吗` 行现在是 `✔ / ? / ×` 三档；`?` 记成「会一些，但还不熟」（`shaky`），不再一律归到「没学过」。
3. **概念 chip 在窄栏不再竖排**：`懂了吗` 标签改成不可收缩的 `max-content` 宽度 + `word-break: keep-all`，窄栏里不会再一个字一行。
4. **模型没标概念时也有入口**：一轮回答没有任何概念标记时，回答下方出现「＋ 标记概念」；点开可点本章已有概念，或直接输入新概念。选中后照常出现 `✔ / ? / ×`，只有按下判决才写概念账本。
5. **15 Puzzle 这类长书名的会话能进章节列表了**：新建会话时立即写 `links.json`（会话 → 书/章/模式），不再只靠标题；`guide` 模式也补进了 links 白名单。宿主把会话标题截断在 80 字（15 Puzzle 的标题正好截在 `cNN] 模式` 之前）时，章节面板仍能看到这些会话。
6. **拆分可以「每 N 页一份」**：面板从「每页一份」改为「每 N 页一份」，N 默认 10、可改 1–5000；右侧预览、份数、输出文件名都按 N 页一组计算，最后一组不足 N 页也算一份。
7. **感悟搜索收紧成搜索按钮**：热力图年份栏右侧一个放大镜按钮；点开才浮出查找面板（输入框 + 结果列表，`YYYY-MM-DD` + 片段，按时间倒序，点结果跳到该日并收起）。不打开时页面只显示年度笔记墙。
8. **番茄钟胶囊 ⚙ 在任何页面都能打开设置**：先切回「PDF 阅读」主面板，再打开设置 → 番茄钟页签；不再只在阅读页生效，也不再展开胶囊里的重复表单。
9. **白纸卡片显示内容缩略图**：卡片从「白卡 + 标题」变成按内容外接框裁出的迷你 SVG；没画东西时仍是白纸。
10. **白纸导出按内容而不是按 A4**：画的笔迹在纸外（坐标 > 1 或 < 0）也会进入导出的 SVG/PNG；空内容才回退整张 A4。
11. **窄窗口（≤760px）白纸接管阅读区**：不再把 PDF 挤成一条；白纸面板顶部出现「‹ 返回 PDF」，分栏分隔条隐藏。宽窗口仍是 PDF 左 + 白纸右。
12. **旧笔迹零迁移**：白纸文件仍是 `format: 1`、A4 归一化坐标（允许越界），新增可选 `view`；旧文件没有 `view` 时按 `0/0/1` 读取，笔迹坐标原样保留。
13. **日间增强本批不改**：用户选择「重启后先看当前轻量版」；当前构建已无 `feMorphology`，日间曲线为 1.12/1.25/1.45。若重启后仍觉得文字过粗，下一单元直接删日间链路（保留反色增强）。
14. **热力图 emoji 按强度放在色块上**：不再在热力卡右上角放一个小标签；设置 → 书库 给 1–6 档各一个 emoji，书架热力卡 98 格、年度热力图 365 格和六档图例都直接把该档 emoji 叠在原来的纯色方块上；某一档留空就仍是纯色方块。只对当前书库生效，旧样式没有 emoji 时行为不变。
15. **翻译页的公式不再压住同一行的括号**：叠加文本层以前一律按排版器的「整行框」定位，`p^0 = 1/g Σ…` 这种独占一条印刷行、但墨迹只占 23% 的公式会覆盖同一行的「（g 为 G 的阶）」，并把下一段顶乱。现在**纯公式块**改用墨迹框 `dst` 的横向位置和宽度，普通文字块仍用行框换行；并加了横向溢出的缩放兜底。Serre 第一章第 4 页的真实布局已作为回归数据。
16. **答疑要「PDF + 逻辑图」不再手工排版**：`article_pdf` 的说明和答疑契约都明确“图用 `figure_render`（最多 1–2 次）→ 把返回路径写成 Markdown 图片 → 调一次 article_pdf”，不再手写 tex/xelatex/整页预览。本机实际引擎是 **Typst 0.15.1**（`%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe`），Typst 的图片嵌入本来就是好的；10 分钟是模型绕到 xelatex 手工排版造成的。另修了 `md2tex.py` 在受限 Host 里把图片拷进系统临时目录会 `PermissionError` 的根因（media work dir 改成输出文件旁边的 `<产物>.work`，只影响没有 Typst / 强制 LaTeX 的机器）。
17. **PDF 排版引擎可选，LaTeX 优先**：设置 → 环境 新增「PDF 排版引擎」——自动 / LaTeX / Typst。自动时有 xelatex 就用 LaTeX（数学与中文断行质量更好），没有 TeX 才用 Typst；`article_pdf` 的工具说明会直接写出当前引擎，模型不再自己判断或手写 tex。只影响导读 / 长文 / 带图 PDF；翻译与叠加仍用 Typst 保持速度；改后重启 DSH 生效。

### 二、内部与契约变化

- **导读**（`src/client/shared/locale.js` 的 `guideContract` zh/en）：保留「地图 + 动机」结构与 `导读.pdf`、`覆盖同名 PDF`、`不另出续篇`；新增「最多读 3 页」「不要读 05/04」「只调一次 article_pdf」「不要 tex/xelatex/typst/预览图」。
- **概念**：
  - `src/host/stores/concepts.js` 的 `userState()` 从「known 或 unknown」改为三态：`known` / `shaky` / `unknown`；`concepts/mark` 的请求形状不变，客户端多传 `state: 'shaky'`。
  - `src/client/features/concepts/concepts.js`：新增 `?` 按钮、手动选择器（`md-concept-empty` / `md-concept-manual` 面板）、标题解析兜底（`sessionService().list` + `parseSessionTitle`）。手动选中**只改本地列表**，不写账本；✔/?/× 才写。
  - `src/host/routes/notes.js` 的 `concepts/session`：没有标记但存在 `links[session]` 时，用链接回填 `book/code`，让手动入口也能知道章节。
- **会话链接**：
  - `src/host/stores/links.js`：`MODES` 加 `'guide'`。
  - `src/client/features/sessions/create.js`：`createSession()` 在 `registerPending` 前 `POST links`（best effort）；标题仍写，链接作为截断标题的兜底。
- **拆分**：
  - `src/client/features/split/ranges.js` 新增纯函数 `rangesByStep(count, step)`；`dialog.js` 新增 `pageStep`（默认 10）、N 输入、预览/份数按 N；POST body 增加 `step`。
  - `src/host/routes/environment.js`：`mode: 'pages'` 接受可选 `step`（缺省 1，保持旧行为），校验 1–5000，`total = ceil(pages / step)`，参数 `--every-page --step N`。
  - `tools/split_pdf.py`：新增 `--step`（默认 1）；`--every-page` 按 `range(1, page_count+1, step)` 分组，最后一组截断。
- **感悟搜索**（`features/heatmap/dialog.js` + `theme.js` + locale）：移除常显 `.md-journal-search*` / `.md-journal-hit*`，新增 `.md-journal-find*`；`findOpen`/`findRef`/倒序结果；结果点击 `setPicked(day) + setFindOpen(false)`。
- **胶囊桥**：新增 `src/client/app/settings-request.js`（无 React 状态的模块级 bridge：`requestDeskSettings` / `setSettingsHandler`）。`app/plugin.js` 在插件 apply 时挂 `window.pdfdeskOpenSettings`，先 `layout.selectPanel(PANEL_ID)`；`app/use-workbench.js` 挂载时注册 handler，卸载时注销，未挂载前的请求排队。
- **白纸 U6**（`features/blanks/export.js` + `blanks.js` + `theme.js`）：`blankBounds` 移到 `export.js`；新增 `blankExportBox`（内容外接框 + 24px 留白，空内容回退 A4）、`blankThumb`（同一 SVG 的 data URI）；`blankSvg` 的 `viewBox` 改成内容框，`exportBlankPng` 画布尺寸跟着内容框；卡片按 `id` 拉一次 elements 画缩略图。
- **白纸 U3**（`features/reader/reader.js` + `theme.js` + locale）：`.md-blank-pane` 里新增 `.md-blank-back-row`（默认 `display:none`）；`@container pdfdesk (max-width: 760px)` 中隐藏 `.md-reader`、白纸铺满、隐藏 grip、显示返回行；locale 新增 `blankBackToPdf`。
- **热力图档位 emoji**（`features/heatmap/style.js` + `card.js` + `dialog.js` + `settings/dialog.js` + `theme.js` + locale）：`HeatmapStyle` 新增可选 `emojis: string[6]`（每档 `cleanHeatmapLabel`，空串表示纯色）；旧样式缺省六空串，不迁移。卡片和年度格显示 `style.emojis[level-1]`；六档图例同样带 emoji；设置里用 6 个输入替代原来的单标签输入，旧 `label` 字段保留在存储里但不再渲染（老用户切回旧版仍可读）。
- **翻译叠加定位**（`features/reader/overlay.js`）：新增 `overlayMathOnly()` 与 `overlayBlockPlacement()`；纯公式块（只有一个 `$…$` / `$$…$$`）用 `dst` 的 x/宽度，竖向仍用基线 top（`$$` 用墨迹 top），文字块保持 `box`；fit pass 增加 `scrollWidth > clientWidth` 的横向缩放兜底；`data-math-only` 便于排查。纯函数由 `test/overlay-placement.test.mjs` 守住，page-004 的公式/括号块是夹具。
- **答疑 PDF + 图**（`src/client/shared/locale.js` 的 `qaContract`、`src/host/article-tool.js`、`tools/md2tex.py`、`tools/typst_runtime.py`）：答疑契约补“先 `figure_render`、路径写成 Markdown 图片、只调一次 `article_pdf`；不要手写 tex/xelatex/预览图”；`article_pdf` 描述同步。`md2tex.py` 的 media work dir 从 `tempfile.mkdtemp()` 改成 `<输出>.work`（输出目录内），修复受限 Host 下 `copy_image` 的 `PermissionError`，图片不再退化成图注。`typst_runtime.py` 的搜索顺序补上 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\`（与 `engine.js` 一致），直接跑脚本时不会再误报“找不到 typst”。
- **PDF 排版引擎偏好**（`src/host/typeset-preference.js` 新增、`src/host/engine.js` 的 `resolveArticleTypeset`、`src/host/routes/environment.js` 的 `/pdfdesk/typeset`、`src/host/article-tool.js`、`features/env/env.js` 的 `TypesetRow`、settings/locale/theme）：
  - 偏好存 `%LOCALAPPDATA%/…/typeset.json`（`{preference:'auto'|'latex'|'typst'}`），Host 启动时读；`article` 与全局翻译 `typeset` 分离。
  - `auto` = 有 xelatex 用 LaTeX，否则 Typst；强制引擎不可用时 `article_pdf` 报“排版引擎不可用”，不静默切换。
  - `article_pdf` 的 description 动态写入当前引擎（模型提示词可见）；设置里三个按钮 + 重启提示；`/engine` GET 回传 `preference/articleEngine/articleAvailable/latexAvailable`。
  - 翻译/叠加仍用全局 Typst；只有导读/长文/带图 PDF 走偏好。
- **文档**：README 按“最小可用四件事”（成就感 / 文件管理 / 数学对话 / 阅读器体验）重写，并补 v1.7.0 更新段；CHANGELOG 的 v1.7.0 段补全本批 23 条；`docs/features.md` 顶部标注仍是 v1.4.0 基线、以 README/CHANGELOG 为准。

### 三、契约核对

| 契约 | 是否改动 | 说明 |
| --- | --- | --- |
| `package.json` / `cordis.patch.yml` / 版本号 | 未改 | 仍 1.7.0，未发布、未 push |
| `/pdfdesk/*` 路由 | **新增** `/pdfdesk/typeset`（GET/POST 偏好） | 既有 `/engine` GET 只增字段；`concepts/mark` 接受 `state: shaky`；`split` 的 pages 模式接受可选 `step` |
| locale 键结构 | **新增 28 个** | zh 1326 / en 1324；中英一一对应；`check-keys` 0 |
| localStorage 键 | 未改 | 仍 49；热力图 `emojis` 存在原 `pdfdesk:heatmap-style:<lib>` 里，不新增键 |
| `links.json` 结构 | 未改字段 | 只是**写入更勤**：新建章节会话即写一条；旧文件无需迁移 |
| 白纸 schema | 未改 | `format: 1`、坐标 A4 分数、允许越界；`view` 仍可选 |
| 概念账本 schema | 未改 | `shaky` 本来就在三态里，只是「用户判决」现在也能写它 |
| 热力图样式 | **新增可选 `emojis: string[6]`** | 存在原 per-library 样式 JSON 里；旧样式缺省六个空串，不迁移、不新增 localStorage 键 |
| 翻译叠加 | 无存储/接口变化 | 只改 DOM 定位：纯公式块用 `dst`，文字块用 `box` |
| `article_pdf` | 只改描述与 media work dir | 不新增参数；Markdown 图片路径规则不变；引擎偏好存 Host 的 `typeset.json`，不进书库/备份 |
| 拆分输出 | 命名不变 | 仍是 `<id>_cNN_未命名_pXXX-XXX.pdf`；只是分组由 N 决定 |
| 新增客户端模块 | `app/settings-request.js` | 无路由、无存储、无新依赖 |

### 四、验证记录（命令 + 退出码）

- `node scripts/build-client.mjs --out client.js` → 0；**1 594.8 KB（1 633 124 B）**；`node --check client.js` → 0。
- 仓库内 `test/*.test.mjs` → **37/37 全过**（新增 `blank-export` 10、`settings-request` 6、`blank-narrow` 7、`journal-find` 9、`overlay-placement` 9、`md2tex-workdir` 6、`typeset-preference` 22；`stores` +6、`split-plan` +3、`concepts` +6、`heat-style` 66、`heat-style-render` 21）。
- `node scripts/arch-snapshot.mjs` → 0，`routes=109 source=modules prefix=2 zh=1326 en=1324 localStorage=49 endpoints=94`（已 `--write` 更新 `test/arch/snapshot.json`）。
- `node scripts/check-routes.mjs` → 0（19 files / 36 context names）。
- `node scripts/check-imports.mjs` → 0（202 modules / 689 edges）。
- 仓库外 `check-keys.mjs` → 0（missing zh/en none）；`check-deps.mjs` → 0；`blank-test.mjs` → `BLANKS OK`；`b6b-guide-test.mjs` → 15/0；`paper-enhance-test` → 39/0；`b6a-session-test` → 15/0；`split-job-e2e.mjs` → 10/0。
- Python：`python -m py_compile tools/split_pdf.py tools/md2tex.py` → 0。
- 真实 `xelatex` 图片嵌入：临时 Markdown + PNG → `tools/md2tex.py` → PDF **1 页 / 1 张图**（PyMuPDF `get_images` 计数）；修复前同一路径在受限 Host 的临时目录报 `PermissionError`，图片会退化成图注。
- 真实 Typst 图片嵌入（本机实际引擎）：同一份 Markdown + PNG → `tools/md2typst.py` → PDF **1 页 / 1 张图**；`typst_runtime.py` 不设 `MATH_DESK_TYPST` 也能从 `%LOCALAPPDATA%\dsh-pdf-workbench\typst\` 找到 0.15.1。


### 五、真机验收步骤（重启 DSH 后逐条过）

1. **导读提速**：
   - 先停掉当前正在跑的 Serre 导读（旧契约已经在运行中的会话里，改代码不会热更）。
   - 完全退出 DSH 再启动 → 新建「＋导读」→ 发「讲讲这一章」。
   - 预期：会话里只出现一次 `article_pdf` 调用；不再出现 `handout.tex`、`xelatex`、`pv-*.png`；对话只留路径 + 一句结构；PDF 在 `产物/<书>/<章>/`。
   - 若模型仍手工排版，把它的工具调用截图/日志发回，这属于契约未压住，另开单元。
2. **概念三档**：任一答疑回答下的 chip 行应看到 `✔ ? ×`；点 `?` → 账本状态 `shaky`，chip 虚线；刷新后仍是 `shaky`；点 `✔` 仍写 known，点 `×` 仍写 unknown 并预填问句。
3. **窄栏不竖排**：把对话栏拖到很窄（或窗口 ≤ 760px），`懂了吗` 仍横排一行；chip 换行但名字不竖排。
4. **模型没标概念时**：找一轮没有 chip 的回答 → 应有「＋ 标记概念」；点开 → 本章已有概念可点，或输入新概念 → 选中后出现 `✔ ? ×`；不点判决不写账本。
5. **15 Puzzle 会话分组**：重启后新建一个「答疑/导读」会话（或把旧会话拖到章节）→ 章节面板能看到；旧会话若仍未出现，用拖拽链接一次，或重新建；本次没有对旧数据做回填。
6. **拆分每 N 页**：整本卡 →「拆分为章节」→「每 N 页一份」→ N 改成 10 → 右侧显示「每 10 页一份：共 X 份」→ 开始 → 输出 `_p001-010`、`_p011-020`… 最后一组不足 10 页。
7. **感悟搜索**：热力图 → 年份栏右侧放大镜 → 浮出面板；不打开时没有输入框；输入关键词 → 结果按日期倒序、带片段；点一条 → 跳到该日并收起；Esc/× 关闭面板。
8. **胶囊 ⚙**：在任意对话页点番茄钟胶囊右上 ⚙ → 主区域切回 PDF 阅读页并打开 设置 → 番茄钟；在阅读页内点同样打开设置页签。
9. **白纸卡片缩略图**：有笔迹的白纸卡片应显示内容缩略；空白纸仍是白卡；拖出纸外后缩略图不消失。
10. **白纸按内容导出**：画到纸影外 → 导出 PNG → PNG 包含纸外笔迹；空白纸导出仍是整张 A4。
11. **窄窗口白纸**：窗口/面板 ≤ 760px 打开白纸 → 白纸占满阅读区、顶部「‹ 返回 PDF」；点返回回到 PDF；宽窗口恢复并排、分隔条还在。
12. **旧笔迹**：用真实旧数据（`卓里奇数分二/c09.json`，4 笔、无 `view`）打开 → 4 笔位置与旧版一致；拖动画布/缩放后再保存，文件仍 `format: 1`，坐标不被迁移。
13. **日间增强（待用户看）**：正常纸 → 阅读器子工具条「文字增强」→ 柔和/清晰/黑白；确认是否仍「文字过粗」。若仍不满意，回复一句「删日间」，下一单元保留反色增强、隐藏日间下拉。
14. **热力图档位 emoji**：设置 → 书库 →「档位 emoji」给 1=🔥、3=⭐、6=👑，留空闲档；回书架 → 热力卡对应颜色的小格上出现对应 emoji，没设的档仍是纯色；点热力卡 → 年度格与六档图例同样显示；刷新后保持；切到另一个书库应各自独立。
15. **翻译页 4**：打开 Serre 第一章第 4 页 → 叠加文本 → 找到 `p^0 = 1/g Σ…` 这一行；预期「（g 为 G 的阶）」不再被公式盖住，公式后面的段落不再被顶乱；再翻两页确认没有新的重叠（尤其第 14 块那种 10 行长公式）。
16. **答疑 PDF + 图**：在 Serre 答疑里发「把这条逻辑链生成一份 PDF，带一张逻辑图」→ 预期先看到 `figure_render`（最多 1–2 次），随后一次 `article_pdf`；不再出现 `handout.tex`、xelatex、整页 `pv-*.png` 预览。PDF 里应能看到图；如果只看到图注，说明图片没有嵌入，把 PDF 和 Markdown 发回。
17. **PDF 排版引擎**：设置 → 环境 →「PDF 排版引擎」应看到自动 / LaTeX / Typst 三个按钮，当前显示「自动 → LaTeX（质量优先）」（本机有 xelatex）。选「强制 Typst」→ 保存提示重启 → 重启后 `article_pdf` 的工具说明应写 Typst，生成 PDF 变快但排版退为 Typst；再切回自动或 LaTeX 重启，工具说明应写回 LaTeX。强制一个没装的环境时应显示「未检测到 …」，调用 `article_pdf` 会明确报错而不是静默换引擎。

### 六、风险 / 未覆盖

- **旧 15 Puzzle 会话不会自动回填**：本轮只保证新建会话写 links；历史会话的标题已被宿主截断，客户端无法恢复章号。旧会话要出现在章节里，需从侧栏拖到章节一次（已有能力）或重新建。要不要做「按首条消息回填」单开单元。
- **导读 PDF 版式变了**：从 04 习题版式改为 `article_pdf` 的读版式；文件仍叫「… 导读.pdf」，但题头可能不是「第X章　导读」的第二行。若用户要求严格 04 版式，需要给 `article_pdf` 加模板参数（另开单元）。
- **导读提速依赖模型照契约执行**：工具权限没变（模型仍可自己写 tex/跑 xelatex）；本轮只把契约写死。若真机仍出现手工排版，需要在 Host 侧限制 guide 会话的写文件/命令工具，属更大的权限改动。
- **`?` 的语义**：`shaky` 是「答案讲过、读者会一些但不熟」；它和「答案默认 shaky」共用同一状态，账本无法区分来源（evidence.kind 仍是 user/answer，可区分）。旧客户端读 `shaky` 会按三态正常显示。
- **感悟查找面板的 Esc**：面板自己处理 Esc；宿主 Modal 也可能监听 Esc 关闭整个热力图，真机若一次 Esc 关两层，下一轮改成捕获阶段拦截。
- **白纸缩略图请求数**：每张钉在当前页的卡片会额外 GET 一次完整白纸；一页很多卡片时会多几次小请求。若嫌多，可在 `listBlanks` 里带一个压缩 preview（另开单元）。
- **导出旋转形状**：`blankBounds` 仍按未旋转的包围盒算，旋转角很大的形状可能被裁掉一点；需要时把旋转后的四角纳入 bounds。
- **热力图 emoji 的可读性**：书架卡最小格只有约 9px，复杂 emoji 可能糊成一团；年度弹窗 16px 格更清楚。若某档 emoji 看不清，建议用单字符 emoji，或把该档留空。旧 `label` 字段仍留在 localStorage 但不渲染，切回旧版能看到旧标签。
- **翻译公式块用 `dst` 的前提**：layout 里必须有 `dst`；没有 `dst` 的老缓存仍走行框（和以前一样）。浏览器 KaTeX 的公式宽度和排版器可能差 1–2%，fit pass 只能缩到 94%，极端长公式仍可能横向溢出并被下一块遮挡；page-004 已回归，其他页要真机抽查。
- **答疑 PDF + 图仍依赖模型照契约**：工具权限没变，模型仍可能手写 tex；本轮只把契约和 `article_pdf` 说明写死。`md2tex.py` 的 work dir 改成 `<输出>.work` 后会在产物目录留下一个 `.work` 临时目录（编译产物），目前没有自动清理；不影响书库扫描，但会在产物目录里看到。
- **PDF 排版引擎是重启级设置**：偏好存 Host 的 `typeset.json`，`article_pdf` 的 description 在启动时写死；不重启 DSH 就换引擎，界面会显示已保存但实际仍按旧引擎排。LaTeX 比 Typst 慢，4 页导读可能从几秒变成十几秒；翻译/叠加仍用 Typst，不受影响。`MATH_DESK_ENGINE=latex|typst` 环境变量仍会覆盖界面设置（紧急回退用）。

- **窄窗口用容器查询**：宿主面板是 `.md-root` 容器；若以后阅读器被 portal 到 `.md-root` 之外，760px 规则不会生效。
- **日间增强本批未改**：等用户重启后判断；`DAY_CURVES` 仍是 1.12/1.25/1.45。

### 七、CHANGELOG 草稿

- 改进：导读不再手工排版——正文写完直接交给 Host 排成 PDF，不再反复生成预览图微调版式；七页的书不会再花二十分钟。
- 新增：概念「懂了吗」多了第三档「?」，标记「会一些，但还不熟」；窄栏里标签不再竖排。
- 新增：模型没标概念时，回答下方有「＋ 标记概念」，可从本章已有概念里选，也可直接输入。
- 修复：书名很长（如 15 Puzzle）时，答疑/导读会话会因标题被截断而掉出章节列表；现在会按会话链接归章。
- 新增：拆分支持「每 N 页一份」，默认 10 页，最后一组不足 N 页也算一份。
- 改进：感悟搜索收紧为年份栏的放大镜按钮，点开才是查找面板，结果按时间倒序并可预览片段。
- 改进：番茄钟胶囊的 ⚙ 在任意页面都会切回 PDF 阅读页并打开设置 → 番茄钟。
- 新增：白纸卡片显示内容缩略图；导出按内容外接框，纸外笔迹不再丢失。
- 改进：≤760px 时白纸接管阅读区，顶部「‹ 返回 PDF」；宽窗口仍并排。
- 兼容：旧白纸（无 `view`）打开时笔迹位置不变，文件仍是 `format: 1`，不需要迁移。
- 新增：热力图 1–6 档各可设一个 emoji，直接叠在灰色/彩色方块上；不再在右上角放小标签。
- 修复：翻译页里独占一行的公式会压住同一行的括号、顶乱下一段；现在按公式的墨迹框定位。
- 改进：答疑里要「PDF + 逻辑图」时，不再手工写 tex、反复编译看预览；图和正文合成一次 `article_pdf`，图片会真正嵌进 PDF。
- 新增：PDF 排版引擎可选（自动 / LaTeX / Typst）；自动优先 LaTeX 的质量，没有 TeX 才用 Typst；模型工具说明会直接写当前引擎。


### 八、给 ci 的审阅清单

- [ ] 本批 diff 主要集中在 `src/client/`、`src/host/stores/links.js`、`src/host/stores/concepts.js`、`src/host/routes/{notes,environment}.js`、`src/host/article-tool.js`、`tools/{split_pdf,md2tex}.py`、`locale` 文案、`test/` 与 `client.js`；`package.json`、`cordis.patch.yml`、版本号未动。
- [ ] 新增 `app/settings-request.js` 一个模块，无路由/存储/依赖；`window.pdfdeskOpenSettings` 仍是同一个全局名。
- [ ] 新增 locale 键 28 个（中英各 28），`check-keys` 0；`arch-snapshot` 已 `--write`，数字 109/1326/1324/49/94。
- [ ] 新增 `src/host/typeset-preference.js` 与 `/pdfdesk/typeset`；偏好存 `%LOCALAPPDATA%/…/typeset.json`，不进书库、不进备份；`MATH_DESK_ENGINE` 仍可覆盖。
- [ ] `article_pdf` 的 description 按启动时引擎动态生成；翻译/叠加的 `typeset` 未改。
- [ ] 热力图 `emojis` 是 per-library 样式 JSON 的可选字段，不新增 localStorage 键；旧 `label` 字段保留但不再渲染。
- [ ] 翻译叠加只改 DOM 定位；没有改 layout JSON / cache 结构；没有 `dst` 的旧缓存仍走行框。
- [ ] `article_pdf` 未改参数/路由；`md2tex.py` 只把 media work dir 从系统 temp 改成 `<输出>.work`，图片嵌入能力是既有设计。
- [ ] 白纸 schema 没升 `format 2`；旧笔迹零迁移；`view` 仍可选。
- [ ] `links.json` 只是写入更勤，结构未变；旧文件无需迁移。
- [ ] 概念 `shaky` 是既有状态；`concepts/mark` 请求形状未变，只是 `state` 多接受一个值。
- [ ] 拆分 `step` 是可选字段，缺省 1 保持旧行为；`split-job-e2e` 10/0。
- [ ] 未发布、未升版本、未 push；发版等用户明确指令。

## T-20261202-PY1 · 文字层工具读不懂「1, 2」+ 所有 Python 工具的 GBK 崩溃（工作区未提交）

- 现象 1（用户报）：习题/导读会话里 `pdf_text` 报 `Tool call "pdf_text": Expected double-quoted property name in JSON ... Received arguments: {"pages": 1, 2}`，整轮失败。
- 现象 2（复核时顺手发现）：`pdf_text` / `pdf_find` 一律返回「没有可用的 Python」，而 `pdf_page` 正常出图。
- 根因 A（那个 JSON 报错，**不是插件**）：
  - 会话日志 `session-feb066c3…`（2026-12-02 22:12:57）step 2 的原始参数分片是 `{"` `pages` `": ` `1` `,` ` ` `2` `}`，拼起来就是 `{"pages": 1, 2}` —— 模型自己漏了方括号。DSH 在解析阶段按 `MALFORMED_RESPONSE` 终止整轮，工具一次都没跑。
  - 全机 233 个会话日志里只此 1 次，别处都是 `[1,2]`；发出去的 schema 一直是 `array of integer`，插件侧无从拦截。
  - profile 层的处置（不在本仓库）：`~/.dsh/profiles/desktop/cordis.patch.yml` 给 `llm-pi-ai → providers.opencode-go` 的 `retryPolicy.retryableCodes` 加上 `MALFORMED_RESPONSE`（DSH 本就把该码标成 `retryChoice`，只是默认不重试），坏样本同轮自动重试；重启 DSH 生效。
  - 仓库侧的对应改动是**参数容忍**（见下），让模型写字符串也照样取到页。
- 根因 B（Python 那个，真 bug）：
  - `tools/pdf_text.py` 用 `json.dumps(..., ensure_ascii=False)` 往 stdout 打正文；子进程 Python 的 stdout 是管道时按 **Windows ANSI 代码页（本机 GBK）** 编码，正文里出现 `•`（U+2022，GBK 编不进去）就 `UnicodeEncodeError`、退出码 1。
  - `routes/context.js` 的 `toolOutput` 把任何失败都当成「换下一个解释器」继续试，试完只抛一句「没有可用的 Python」；`runTool`（`pdf_page` 用）早就改成保留真实错误，`toolOutput` 没跟上，于是真因被吞。
  - 复现证据（原章 `Serre表示论_c02`）：不设 `PYTHONIOENCODING` → exit 1，`UnicodeEncodeError: 'gbk' codec can't encode character '\u2022' in position 1278`；设 `PYTHONIOENCODING=utf-8` → exit 0、15 页、26 493 字、`•` 原样返回。
- 改动：
  - `src/host/python-install.js`：新增 `pythonEnv(extra)` = `process.env` + `PYTHONIOENCODING=utf-8` + 调用方变量；四个会读 stdout 的调用点改用它——`routes/context.js` 的 `runTool` 与 `toolOutput`、`blocks.js` 的 `runPython`、`translate-job.js` 的 `capture`。
  - `src/host/routes/context.js`：`toolOutput` 与 `runTool` 用同一套错误账——只有所有解释器都 ENOENT 才是「没有可用的 Python」，否则抛最后一次真实失败（截断 2 000 字、带 `code`）。
  - 新增 `src/host/page-spec.js`：`readPages(value, max)` + `pagesSchema({ max, what, unit })`；`text-tool.js` / `page-tool.js` 的 `normalizePages` 改成薄封装（对外名字与语义不变），两个工具的 `pages` 参数改成一个 `oneOf`（array / string / integer）。
- 契约：
  - `pdf_text` / `pdf_page` 的 `pages`：仍然首选数组，**新增**接受 `"12,13"`、`"12-14"`、`"12 - 14"`、`12`；数组分支与 `normalizePages` 对外签名不变，旧调用零影响。
  - 工具名、注册顺序、输出 schema、路由、locale、存储键、`package.json` 全部未动。
  - `pages` 用 `oneOf` 而不是 `type: [...]`，因为 DSH 的工具 schema 子集只收单个 `type` 字符串 + `oneOf`（`dsh-tools` 的 `assertSupportedJsonSchema`）；`oneOf` 不能和 `items`/`properties` 同级，所以 `items` 放在 array 分支里。
- 验证：
  - `node --check`（`client.js`、`index.js`、`src/host/*.js`、`src/host/routes/*.js`）→ 全 0。
  - 仓库内：`scripts/arch-snapshot.mjs` → 22:31 首跑 0（108/1314/1312/49/93，零 diff）；22:47 复查变红，差异**只有**另一个并行会话 22:42 加的 `/pdfdesk/typeset` 路由与 `typeset` 客户端端点——本单元不新增/不删除任何路由、locale 键、localStorage 键或端点，快照**没有 `--write`**（那份归 typeset 单元自己更新）。`scripts/check-routes.mjs` → 0；`test/shelf-tree.test.mjs` 61 条 → 0；`client-modules` / `hook-bindings` / `shelf-actions` / `settings-tabs` / `events` / `figure-types` / `tools` 七条 → 全 0。
  - 仓库外：`check-keys` → 0（missing zh/en none）、`check-deps` → 0、`host-test` → 0，`tools= pdf_page(when),pdf_text(when),pdf_find(when),article_pdf(when),concept_mark(when)` 逐字不变。
  - 新增 `.dsh-scratch/python-env-test.mjs` → 0：`pythonEnv` 形状 4 条；真实解释器 + 非 GBK 文本 → exit 0 / 合法 JSON / `•` 原样回来；**反向对照**（不设变量）→ exit 1，证明测试抓得住；真实 `pdf_text.py` 跑测试 PDF → exit 0 / 合法 JSON / 抽到正文。
  - 新增 `.dsh-scratch/verify-real-chapter.mjs` → 0：在失败的同一章上，`pythonEnv` 后 exit 0 / 15 页 / 26 493 字 / 含 `•`；不设变量则复现 `UnicodeEncodeError`。
  - `.dsh-scratch/text-tool-test.mjs`、`page-tool-test.mjs` → 全绿（新增 pages 逗号串/区间/倒序区间/带空格/中文分隔符/单整数/上限/空值 12 条与两套 schema 断言；`pdf_text` 用 `pages: '2-3'` 真取到两页）。
- 风险 / 未覆盖：
  - **并行会话**：本单元收尾时仓库里还有另一个会话在写「排版引擎选择」（`src/host/typeset-preference.js`、`src/host/engine.js`、`src/host/routes/environment.js`、`src/client/features/env/env.js`，22:25–22:43）。我没有动那几个文件；`arch-snapshot` 的红是它们造成的，等那个单元自己 `--write` 并在它的记录里说明。
  - `PYTHONIOENCODING` 只钉 **stdio**，不钉文件读写；现有工具里所有文本 `open()` 都显式写了 `encoding=`（已核 `tools/*.py`），所以够用；将来新写的脚本仍要自己带 encoding。
  - `pages` 的 `oneOf` 是模型可见契约：真机还没观察过 flash 模型对它的反应。若发现它因此更爱写字符串或更爱出错，回退成 `type: 'array'` + 仅运行时容忍即可（一行）。
  - 解释器解析顺序（`MATH_DESK_PYTHON` → 就绪工具包 → `python` → `py`）本轮未改；用户机器若 `MATH_DESK_PYTHON` 指错，会先撞那个。
  - 未做真机手测：Host 改动不热更，需要重启 DSH 后在章节会话里各调一次 `pdf_text` / `pdf_page`。
- 用户可见：习题/导读里模型要「1、2 两页」时，写 `"1,2"`、`"1-3"` 还是 `[1,2]` 都能取到文字；正文带 `•` 这类符号的章节不再报「没有可用的 Python」，真出错时也会显示真正的错误而不是那句话。
- **CHANGELOG 草稿**：修复了阅读工具报「没有可用的 Python」的问题——正文里带 `•` 这类符号的章节，文字层和翻译不再崩；页参数现在写 `[12,13]`、`"12,13"` 或 `"12-14"` 都认。

## T-20261202-BL1 · 白纸与 PDF 互不打扰：右键撤下、导入白纸、开白纸后重新适应宽度（工作区未提交）

- 用户要求（2026-12-02 23:13）：①「白纸右键应当为删除」②「打开白纸后左侧的 PDF 要适应屏幕大小」③「打开其它的 PDF 时不要出现白纸」④「点击 PDF 阅读时也不要跳回白纸」。三问三答定下：右键只**从页面撤下**（白纸保留，另加「导入白纸」从白纸堆里挑）；宽度变化只在「适应宽度」时重算，尊重手动缩放。
- 根因（都是同一批「白纸状态没人清、宽度没人重算」）：
  - 卡片（`BlankCards`）只有左键打开/拖动/右下角缩放，**没有 `onContextMenu`**，右键落到浏览器原生菜单；删除只在章节面板白纸列表的 `×` 上，且 24px 卡片上没有别的撤下入口。
  - 单页/连续页的缩放是 `props.scale`：`scale === null` 时用 `fitScale(stage.clientWidth - 48)` 算一次，绘制 effect 的依赖里**没有宽度**，`window resize` 只清缓存不重绘。白纸栏把 `.md-reader` 的 `right` 改掉后 stage 变窄，页面仍按旧宽度画 → 溢出。
  - `blankPane` 只在点 × 时清空；任何换章路径都不清，`reader.js` 也不校验它和当前章是否一致 → 换一本 PDF 时上一章的白纸还挂在旁边。
  - 面板是常驻的：从别的面板点侧栏「PDF 阅读」回来不会重置 `blankPane`，窄窗口下白纸铺满，看着就是"跳回白纸"。
- 改动：
  - `src/client/features/blanks/blanks.js`：`BlankCards` 卡片加 `onContextMenu` → `unpin(item)`（`PUT /pdfdesk/blanks` 只写 `placement: null`，广播 `BLANKS_CHANGED_EVENT`），卡片 `title` 改用新文案（左键打开/右键撤下）；`beginDrag` 加主键判断（不加的话右键的 pointerdown→pointerup 会被当成"没拖动的点击"把白纸打开）；新增 `BlankPicker`（`KitModal` + 本章白纸列表 + 逐行「贴到第 N 页」，复用列表的 `md-session*` 样式，列表自带 `max-height: 46vh` 滚动），导出。
  - `src/client/features/reader/reader.js`：工具栏「贴白纸」改名为「导入白纸」并打开 `BlankPicker`（新 `blankPick` 状态）；删掉 `pinBlankHere`（它自己挑"最新未贴的一张"、没有就新建 —— 选择不可见，也是撤下后唯一回不去的路）。
  - `src/client/features/reader/view.js`：`PdfViewer` 增对 `props.stageRef` 的 `ResizeObserver`，宽度真变化且 `fitMode` 为真时，120ms 去抖后回调 `props.onRefit()`。
  - `src/client/features/reader/panel.js`：新增 `readerFitMode` —— 用 `readBookScale(bookId)`（存的是**选择**：null = 适应宽度）判断，而不是 `reader.scale`（存的是某次适应的**数字**）；`useMemo` 依赖 bookId + scale。
  - `src/client/app/panes/reader.js`：新增「白纸与当前章不一致就关掉」的 effect（换书/换章都覆盖）；把 `fitMode` / `onRefit` 传给阅读器。
  - `src/client/app/use-workbench.js`：`paneProps` 增 `readerFitMode`；订阅 `layout.panelInfo`（`{ getSnapshot, subscribe }`，已核 `dsh-client-ui-layout` 源码），`activePanelId` 从别处变成本插件时 `setBlankPane(null)`；本插件自己 `selectPanel` 引发的切换不会误关（卡片/导入都在本插件内，不触发"从别处切回"）。
  - `src/client/shared/locale.js`：`blankPinButton` 值改「导入白纸 / Import sheet」；新增 `blankCardHint`、`blankImportHint`、`blankNotPinned`（zh/en 各 3 个，键与占位符中英一致）。
  - `client.js` 重建（**1602.2 KB**，`node test/client-build.test.mjs` 16 条 0）；`test/arch/snapshot.json` 用 `--write` 记下 3 个新 locale 键（zh 1329 / en 1327；`routes=109` 与 `endpoints=94` 来自并行会话已写入的 `/pdfdesk/typeset`，不是本轮改动）。
- 契约：路由、存储键、事件名、`package.json`、`/pdfdesk/*` 全部未动；locale 只新增 3 个键 + 改 1 个值（键集变化已随 `arch-snapshot --write` 落盘）；`blankPinButton` 沿用原键名，旧数据不受影响。
- 验证：
  - `node --check`：`src/client` 7 个改动文件 + `client.js` 全 0。
  - `node scripts/build-client.mjs --out client.js` → 0；`node test/client-build.test.mjs` → 16 条 0。
  - 仓库测试 11 条（client-modules / hook-bindings / shelf-actions / settings-tabs / events / figure-types / tools / shelf-tree / stores / split-plan / client-build）→ 全 0；其中 `hook-bindings` 当场抓到 `readerFitMode` 只被 pane 解构、没进 `paneProps`，已补齐。
  - `scripts/arch-snapshot.mjs` → 0（109/1329/1327/49/94）；`check-imports` → 0（204 modules / 696 edges）；`check-routes` → 0。
  - 仓库外 `check-keys` → 0（missing zh/en none）、`check-deps` → 0、`host-test` → 0（`tools=` 不变）。
  - **未做真机**：客户端改动需 `npm run build:client`（已跑）+ 重启 DSH 才能看到；本轮没有浏览器可驱动，鼠标右键、导入对话框、分割条拖动这三项要重启后手测。
- 风险 / 未覆盖：
  - 右键撤下没有"撤销"：白纸本身还在（笔迹不丢），可从「导入白纸」贴回，但贴回的位置是默认坐标（`x .62 / y .12 / w .26 / h .36`），不是原来拖到的地方。
  - 拖动分隔条时 PDF 不是逐帧跟随：120ms 静置后重排一次，避免每帧一次 pdf.js 渲染。
  - 手动缩放（非适应宽度）的读者，白纸开合不会改缩放 —— 这是本轮确认的行为，可能仍需要横向滚动。
  - 「点击 PDF 阅读」的复位依赖宿主提供 `layout.panelInfo.subscribe`；没有时静默降级为"只在换章时关"。
  - 同一章内关掉阅读器再打开，白纸仍按本章保留（本轮只清"换了 PDF"和"从别处切回面板"两种情形）。
- 用户可见：白纸卡片右键即从页面撤下（白纸和笔迹都还在，可以在阅读器里点「导入白纸」从白纸堆里挑回来）；打开白纸后左侧 PDF 会自动按剩下的宽度重排，不再被白纸挤出去；打开别的书/章、或者从侧栏点回「PDF 阅读」，都不会再把白纸带出来。
- **CHANGELOG 草稿**：白纸和 PDF 不再互相打扰——卡片右键直接撤下（白纸保留，可用新的「导入白纸」从白纸堆里挑回来），开白纸后左侧 PDF 自动重新适应宽度，换书换章或从侧栏回到 PDF 阅读时白纸不会跟着冒出来。

## T-20261202-PM1 · 主动结束番茄钟不再算一个番茄（工作区未提交）

- 用户要求（2026-12-02 23:39）：「主动结束番茄钟应当不增加番茄数」。
- 根因：`packages/study-clock/store.js` 的 `aggregate()` 只要 `session.outcome !== null` 就 `pomodoros += 1`（日汇总与按书汇总各一处）。而「结束」按钮走 `stop()` → `endSession('interrupted')`，于是**每次主动结束都既 +1 番茄、又 +1 中断**。`aggregate()` 是面板「今日番茄」、`GET /study-clock/days`（热力图）、`GET /study-clock/summary`（每本书）的唯一来源，所以一处口径改了全对。
- 改动（只有 `packages/study-clock/store.js` 一个文件）：
  - 日汇总：`outcome === 'completed'` 才 `pomodoros += 1`；`outcome === 'interrupted'` 只 `interrupted += 1`（不再同时进番茄数）。
  - 按书汇总同一规则，仍只归净阅读时间最多的那一本（主书）；`abandoned`/未结束的会话两个数都不加。
  - `client.js` **未改**：`stop()` 依旧写 `outcome: 'interrupted'`，日志格式不变。
- 契约：事件形状、`records.jsonl`、路由、locale、存储键全部未动；改的只是**派生聚合**。副作用要说清：历史数据会按新口径重算——以前因「主动结束」记下的番茄会从 `pomodoros` 里消失（仍算在「中断」里），不做数据迁移。
- 验证：
  - 新增 `test/study-clock-pomodoro.test.mjs` → **24 条 0**：已完成=1 番茄；主动结束/abandoned/未结束=0 番茄（主动结束 +1 中断）；混合一天 2 完成 + 2 中断 + 1 未结束 = 番茄 2 / 中断 2；按书只归主书且中断不重复计；无 `byBook` 的旧日志仍归开书那一本；休息轮不产生任何日/书条目。
  - 仓库 12 条测试（11 条既有 + 新增这条）→ 全 0；`arch-snapshot` 0（109/1329/1327/49/94，零 diff）；`check-routes` 0；`check-keys` 0；`host-test` 0。
  - **未做真机**：Host 改动需要重启 DSH；重启后按下面三步手测。
- 风险 / 未覆盖：
  - 历史口径变化（见上），如果希望「以前算过的番茄保持不动」，得改成在事件里加标记或迁移数据，本轮没做。
  - 崩溃恢复（`client.js` 的 stale lease）也写 `outcome: 'interrupted'`，所以「上次专注被异常中断，已按中断记录」这类会话同样不再进番茄数——与提示语「按中断记录」一致，但如果真机发现该轮其实跑满了会少算一个。
  - 暂停后继续跑满的轮次仍是 `completed`，照常计数。
- 用户可见：点「结束」提前收工不再增加今日番茄数，只记一次「中断」；只有真的跑满 25 分钟才算一个番茄。
- **CHANGELOG 草稿**：修好了番茄数虚高：提前点「结束」不再算一个番茄，只记一次中断；只有计时跑完才计数。

## T-20261203-GL1 · 导读 PDF 回到 04 版式（`article_pdf` 新增 `layout: "handout"`，工作区未提交）

- 用户要求（2026-12-03 11:20）：「导读不应该手写 .tex / 跑 xelatex，统一走 article_pdf」「书库规范 04/05 里『xelatex 在就用 LaTeX』要改成按设置走」「但是格式不对啊？排版和习题的排版不一样」——导读要回到 04 习题版式。拍板方案 B：模型只交 Markdown，Host 按 04 版式排（LaTeX 与 Typst 各一套）。
- 背景（会话日志实测）：v1.7.0 为提速把导读从「模型手写 04 tex + xelatex」换成 `article_pdf` 的读版式，题头 / 编号节 / 页眉随之丢失；引擎本身一直是跟着设置走的——设置 auto（无 `typeset.json`）→ LaTeX，10:57 的第三章导读是 `xdvipdfmx` 产物；唯一的 Typst 导读是 12-02 22:14 的第二章，那时还没有引擎偏好功能。
- 改动：
  - `src/host/article-tool.js`：新增可选参数 `layout`（`article` 默认 / `handout`）与 `heading`；`handout` 时传 `MATH_DESK_LAYOUT=handout` 和 `MATH_DESK_HANDOUT_BOOKLINE/HEADLINE/TITLE`（题头两行由书 + 章拼）；读版式时正文以 `# ` 开头则传 `MATH_DESK_NO_TITLE=1`——原来标题会印两遍。
  - `tools/md2tex.py`：新增 `HANDOUT_PREAMBLE`（04 §6 版式头）+ `\desktitle` 题头；`MATH_DESK_LAYOUT=handout` 时 `##`→编号 `\sect`、`###`→`\subsection*`、丢掉文首 H1。题头里的空格换成 `\ `：ctex 会吞掉两个汉字之间的空格（「第三章导读」）。
  - `tools/md2typst.py`：新增 `handout_preamble()`（04 §8：A4、页眉首页隐藏、页码、编号节、框）+ `typst_content()`（题头写进 `[...]` 内容块；字符串会带引号）；同一套层级映射与丢 H1。`build_document` / `convert` / `render_blocks` 各加一个 `layout` 参数，默认 `article`。
  - `src/client/shared/locale.js` 的 `guideContract`（zh/en）：调用 `article_pdf` 时带 `layout: "handout"`、`heading: "第<中文数字>章 导读"`。
  - `tools/规范/03_习题解答.md`、`04_习题PDF格式.md` §7、`05_导读.md`：引擎规则改为「看 设置 → 环境 → PDF 排版引擎」（自动 / LaTeX / Typst），不再按 `xelatex` 在不在 PATH 上猜；05 的交付段改成走 `article_pdf` + `handout`，不写 `.tex`；03 指向 04 §7。**书库 `D:\长期文件\数学文件拆分稿\规范\` 三份已同步（hash 一致）。**
  - `client.js` 重建：**1601.2 KB**。
- 契约：`article_pdf` 新增两个**可选**参数，不传时行为与旧版一致；输出 schema、`/pdfdesk/*` 路由、存储键、`package.json` 未动；locale 只改两个值、键集不变（`arch-snapshot` 零 diff）。`MATH_DESK_LAYOUT` / `MATH_DESK_HANDOUT_*` 是 Host→Python 的环境变量，不进用户配置。
- 验证：
  - 真实排版 `node .dsh-scratch/article-handout-e2e.mjs`（需完整权限：要起 python 子进程）→ LaTeX 30KB、Typst 26KB，都带 04 题头 + 编号节；截图 `.dsh-scratch/pdf-compare/handout-p1.png`、`handout-typst2-p1.png`。
  - `.dsh-scratch/article-tool-test.mjs`、`article-title-once-test.mjs` → 全 0；仓库 `test/*.test.mjs` 37 条 → 全 0；`arch-snapshot` 0（109/1329/1327/49/94）；`check-routes` 0；`check-keys` 0；`check-deps` 0；`py_compile md2tex/md2typst` 0；`node --check`（client/index/host/routes）全 0。
- 风险 / 未覆盖：
  - 04 版式比读版式占版面：同一份导读页数会多 0–1 页（示例 3 页 → 3 页，但字号与行距变紧）。
  - 仍依赖模型照契约传 `layout: "handout"`；忘了传就还是读版式（不报错）。
  - `**…$公式$…**` 这种加粗跨公式的写法，两个转换器仍会漏出字面 `**`（inline 管线先把公式切走）；本轮没动，属另一个单元。
  - Host 改动需重启 DSH 才生效；书库规范改动对新会话立即生效。
- 用户可见：导读 PDF 回到和习题同一套版式（题头「书名 · 第X章 章名」+「第X章 导读」+ 编号节 + 页眉页码），引擎仍按 设置 → 环境 里的 LaTeX / Typst；标题不再印两遍。
- **CHANGELOG 草稿**：导读 PDF 回到习题的版式（题头、编号节、页眉页码），排版引擎跟着设置走；顺带修掉了标题印两遍的问题。

## T-20261203-HM1 · 热力卡改看当月、方块变正方形、档位时间可在设置里调（工作区未提交）

- 用户要求（2026-12-03 11:36）：「热力图的档位的时间应该可以用户自己在设置页调，并且热力图卡的封面，应当显示当月的情况即可，方块比例需要调整现在的很不协调」；11:39 确认当月用「月历式，但不要加多余的字」。
- 根因（先定位后修）：
  - 卡片取的是「截至今天的 98 天」连续条，不是月历；7 行 × 14 列，每列 `1fr` 宽、行高只有 `minHeight: 3px`，于是每格是被拉长的细条——这就是「比例不协调」。
  - 档位写死在 `shared/heat.js` 的 10/20/30/60/120，设置里只能改 emoji 和配色。
- 改动：
  - `src/client/shared/heat.js`：新增 `HEAT_DEFAULT_LEVELS = [10,20,30,60,120]` 与 `normalizeHeatLevels()`（五条分界线、严格递增、坏值回默认）；`heatLevel(minutes, levels)` 接受自定义刻度，不传时与旧行为逐值一致。
  - `src/client/features/heatmap/style.js`：每库样式新增可选 `levels`，缺省归一到默认；旧 JSON 不用迁移。
  - `src/client/features/heatmap/card.js`：卡片改成当月月历（**7 列 = 周几、5–6 行 = 周**，首日按 `getDay()` 落位、空位补白；6 周一月多一行，不丢天），网格 `left/right 12%` + `aspect-ratio: 7 / rows`，每格正方形；标题位置与底部那行文字不变（不加新字）。
  - `src/client/features/settings/dialog.js`：新增 `HeatLevelField`（5 个数字输入，2–6 级各自起点），挂在「档位 emoji」下面；导出供渲染测试驱动。
  - `src/client/features/heatmap/dialog.js`：年度热力图用同一套 `levels` 上色。
  - `src/client/shared/locale.js`：新增 `settingsHeatLevels` / `settingsHeatLevelsHint` / `heatmapLevelStart`（zh/en 各 3）。
  - `src/client/app/theme.js`：新增 `.md-heatmap-level-*` 四个类，只用 `--pdf-*` token。
  - `client.js` 重建：**1605.5 KB**。
- 契约：`heatmap-style:<lib>` JSON 新增**可选** `levels`（旧样式按默认，零迁移）；**不新增 localStorage 键**（仍 49）；locale +6 键（zh 1332 / en 1330，`arch-snapshot --write` 已更新）；路由、事件名、`package.json` 未动。
- 验证：
  - `test/heat-style.test.mjs` 73 条（新增 8 条：默认刻度不变、自定义刻度移位、倒序被顶起、坏值回默认、自定义刻度回写）；`test/heat-style-render.test.mjs` 26 条（新增 4 条：五个输入、各自数值、2–6 级文案、缺省刻度）。
  - 仓库 38 条测试全 0；`arch-snapshot` 0（109/1332/1330/49/94）；`check-routes` 0；`check-imports` 0（204/696）；`check-keys` 0；`node --check client.js` 0。
  - 截图：`math-desk/.dsh-scratch/tester-u1/heatcard-{light,dark}-{1280,1600,1920}.png` + 2 倍放大 `heatcard-{light,dark}-zoom.png`；画廊脚本 `math-desk/.dsh-scratch/heatmap-card-gallery.mjs`（卡片 DOM + 真实 CSS；卡片数据走 useEffect，服务端渲染拿不到，所以画廊按同一套内联样式重建）。
- 风险 / 未覆盖：
  - 卡片只画当月，跨月连续性看不出来；年度视图仍在点开后的对话框里。
  - 档位按书库保存（与 emoji、配色同一份样式），不是全局设置。
  - 分界线填得比前一级小会被自动顶上去，输入框里的值会当场变——刻意如此，避免 6 档倒挂。
  - 方格 `gap: 2px` 是密集网格的既有例外，没改成 4 的倍数（改 4 后格子只剩 8–9px）。
  - 未做真机：客户端改动需重启 DSH。
- 用户可见：热力卡变成「本月月历」，方块是正方形；设置 → 书库 里可以直接改每档从多少分钟起，热力卡和年度热力图按新刻度上色。
- **CHANGELOG 草稿**：热力图更贴合当月：卡片现在是本月月历、方块方正；每档的门槛分钟数可以在设置里改，热力卡和年度热力图共用同一套刻度。

## T-20261203-GL2 · 加粗跨公式不再漏 `**` + 导读会话忘传 layout 也走 04 版式（工作区未提交）

- 用户要求（2026-12-03 11:58）：「已知残留：`**…$公式$…**` 加粗跨公式仍会漏出字面 `**`；模型如果忘传 `layout: "handout"` 会退回读版式（不报错）。修复一下」。
- 根因（先复现后修，两处，两条不同的路）：
  - `md2tex.inline()` 先按 `$…$` 把一行切成片段、再在各片段里找 `**`，所以加粗跨过一个公式时两个 `**` 被切开，谁都不匹配，原样漏出。
  - `md2typst.render_inline()` 的强调判定要求「标记内首尾都不是空白」，而模型写的是 `** 文字 **`（CommonMark 也不认），于是被当成字面记号转义成 `\*\*`。
  - `article_pdf` 的 `layout` 缺省是 `article`：导读会话忘了带参数就静默退回读版式。
- 改动：
  - `tools/md2tex.py` 的 `inline()`：**先把行内/行间公式换成占位符**（`\x00N\x00`），再做图片/链接/强调/代码替换，最后统一转义并依次还原 LaTeX 槽位与公式；强调内容改为**递归调用 `inline()`**（原来直接 `escape()`，公式进了 `\textbf{}` 会被转义坏），首尾空格留在 `\textbf{}` 外面。
  - `tools/md2typst.py` 的 `render_inline()`：`**` / `__` 允许首尾空白（`inner.strip()` 非空即可），空格留在强调外面、内容去空白后递归渲染；单个 `*` 的规则不变（`2 * 3 * 4` 不会被误判）。
  - `src/host/article-tool.js`：`layout` 未显式给时，用 `titleOf(sessionId)` 判断会话模式——标题含「导读 / Motivation note / guide」就按 `handout`；显式传参仍优先；标题读不到就退回读版式（不抛错）。工具说明补一句「导读会话即使不传 layout 也按 handout 排」。
- 契约：`article_pdf` 参数与输出 schema 未变（只多一条默认规则）；两个转换器的 Markdown 语义只放宽「标记内含空格」这一种写法；路由、存储、locale 未动。
- 验证：
  - 复现用例 `.dsh-scratch/bold-across-math-test.py` → 8 条全 0：`** 从子群…$G$…**` 在 md2tex 变成 **一个** `\textbf{…$G$…}`、在 md2typst 变成 `*…$G$…*`；`**粗 $a$ 与 \`code\`**` 里的代码照常排；普通段落无加粗时不产生多余 markup。
  - 真实文档 `.dsh-scratch/real-guide-clean-test.py`：c03 导读全文（50 行）在两个转换器的输出里都**不含** `**`。
  - `.dsh-scratch/article-layout-default-test.mjs` → 7 条全 0：导读标题不传 layout → handout；显式 `article` 仍优先；答疑仍是读版式；`titleOf` 抛错不崩；英文标题（Motivation note）也认。
  - 仓库 38 条测试全 0；`arch-snapshot` 0（109/1332/1330/49/94）；`check-routes` / `check-imports` / `check-keys` 全 0；`py_compile` 0；`node --check client.js` 0；`client.js` 重建 **1605.4 KB**。
- 风险 / 未覆盖：
  - 放宽后 `** 文字 **` 按加粗排；若有人真要字面 `**` 塞空格，会被吃掉（极罕见）。
  - 标题判定是启发式：用户手改会话标题成「导读笔记」的答疑会话也会走 04 版式；显式 `layout: "article"` 可覆盖。
  - 两个 Python 工具在 Host 侧每次调用现读，**不需要重建 client**，但 `article-tool.js` 是 Host 代码，**需重启 DSH**。
- 用户可见：导读 PDF 里不再出现字面 `**`；模型忘了带版式参数，导读也照样是 04 版式。
- **CHANGELOG 草稿**：修好了导读里「** 加粗跨公式」漏出星号的问题；导读会话现在默认就用习题那套 04 版式，不再依赖模型记得传参数。

## T-20261203-ENV1 · 环境引导与首页文案（R1–R7，工作区未提交）

- 用户要求（2026-12-03 12:16–12:42，六次追加）：
  1. 首页提示臃肿，改成「选择一个文件夹作为存放书籍的库，里面有没有 PDF 均可」；
  2. 「数学模式」标识没用，确认后删；
  3. 拆分失败只丢「退出码 9009」，应直接说缺环境并给安装按钮；
  4. 环境面板「复制命令」很烂，要有真正的一键；
  5. 翻译是能用 Typst 的；默认不该是 LaTeX，应选门槛更低的 Typst，且要讲清 LaTeX 质量更高、让用户自己选装哪个/用哪个；
  6. 这类「下载 X」统一跳环境面板；
  7. 没装番茄钟时设置里不该出现番茄钟页签，热力图里要给安装入口。
  需求文档：工作区 `PDF阅读插件-环境引导与文案-需求-2026-12-03.md`（5 条待确认已由用户拍板）。
- 根因（四条都是「说的和做的不一致」）：
  - 首页文案要求先有 `分片/整本`，但 `src/host/index-source.js:447` 的 `scanWholeBooks` 本来就扫库根，`:577` 判 `readable` 只要根目录可读 → 空文件夹能加、根目录 PDF 能列；旧文案在替代码设限。空库时同一句还会渲染两遍（`libraries.js:156` 与 `:159` 同一个键）。
  - `split-job.js` 只在子进程 `ENOENT` 时换候选；Windows 的 Python 存根是「spawn 成功、退出 9009」，候选链断在第一项。同一句失败原因又被 `dialog.js:542`（note）与 `:904`（进度块）各渲染一次。
  - `canRender = envTools.python && envTools.tex`、`prompts.js` 把 TeX 列为翻译必需，但翻译实际走 `engine.js:68 resolveTypeset`，**Typst 优先**。
  - `environment.js:42` 用 `accessSync` 判 Python，应用别名存根也算「已就绪」，与 9009 自相矛盾。
- 改动：
  - **R1 首页**：`locale.js` 的 `librariesHint`/`heroEmpty`/`libraryAddHint`/`manualStep1`（zh+en）改口径，添加卡片用用户原句；`libraries.js` 删空库重复行与书库行写死的 `modeMath` 徽标；`panes/shelf.js` 删页头 `md-mode-pill` 与未再使用的 `mathMode` 解构。`modeMath/modePill*` 键与 `.md-mode-pill` 样式保留（设置页仍在用、locale 键结构属契约）。
  - **R2 拆分缺环境**：`split-job.js` 新增 `ENV_EXIT_CODES = {9009, 127}`，退出码命中或 spawn 抛 `ENOENT` 都换下一个候选，候选耗尽才写 `code: 'env'`；`publicJob` 暴露 `code`（新增字段，旧客户端忽略即可）。`dialog.js` 失败时只出一条「缺少运行环境…」+「去安装运行环境」，并删掉 `trackJob` 里重复的 `setNote`。`dialogs.js` 传 `onOpenEnvSettings`：**先关拆分面板再开 设置 → 环境**（两个 KitModal 都是 z-index 90、设置先渲染，不关会被压住）；拆点在 `pdfdesk:split-cuts:<bookId>`，重开自动恢复。
  - **R5/R6 弹窗统一**：`prompts.js` 删掉 Python.org / TeX Live 外链按钮与 `PYTHON_URL`/`TEXLIVE_URL` 引用，只留「返回 + 去环境面板」（缺模型时去 AI 页）；`needs` 从「TeX Live（xelatex、ctex）」改为「排版引擎（Typst 约 21 MB，推荐；TeX Live 约 5 GB，质量优先）」。新增 `envNeedEngine` / `envPromptGo`。
  - **R4 默认 Typst**：`engine.js` 的 `auto` 改为 `typstReady ? 'typst' : latexReady ? 'latex' : 'latex'`（Typst 在就先 Typst，LaTeX 作回退与质量选项）；`use-workbench.js` 的 `canRender` 改为 `envTools.python && (typst || tex)`；`bootstrap.js` 两处 payload 补 `typst: findTypst(config.toolsDir) !== ''`；`EngineRow` 在两种引擎都没有时改说「两种都没装…」；设置页四条排版文案同步（自动 = Typst 优先）。
  - **R7 番茄钟**：`settings/dialog.js` 按 `props.addons` 里 `study-clock` 的 `installed`/`enabled` 过滤「番茄钟」页签（`null` 未知时保留），初始页签与后续切换都会回落到 `reading`；`heatmap/dialog.js` 在 `clockInstalled === false` 时于图例行给「安装番茄钟」，`dialogs.js` 关热力图并开 设置 → 附属功能。
  - **R3 一键装包**：`python-install.js` 新增 `pipPackagesProgress()` 与 `installPipPackages()`（候选链同工具、9009/127/ENOENT 视为存根并换下一个、`--user` 兜底全局权限失败、装完 `import fitz, PIL` 自检；进度对象与工具包的 `progress` 分开）；`routes/environment.js` 新增 `GET/POST /pdfdesk/pip-packages`（POST 后台跑、202 返回、GET 轮询）。`env.js` 重写 `PipPackagesRow`：一键「装到本机 Python（约 30 MB）」+ 进度/失败原因，原命令降级到折叠的「手动安装」里；`usePipPackages()` 供设置页与选择书库页共用。新增 `envPipInstall/Installing/Ready/Manual/ManualHint`。
  - `client.js` 重建：**1611.1 KB**。
- 契约：新增 1 条路由 `/pdfdesk/pip-packages`（endpoints 94 → 95，routes 109 → 110）；拆分 job payload 新增 `code` 字段（加法）；bootstrap 的 `environment` 新增 `typst`（加法）；locale 只增键（zh 1332 → 1343 / en 1330 → 1341，`arch-snapshot --write` 已更新）；`package.json`、`cordis.patch.yml`、存储键（仍 49）、事件名未动。
- 验证：
  - `node --check client.js / index.js / src/host/**/*.js` 全 0；`npm run build:client` 成功；`test/client-build.test.mjs` 16 条 0。
  - `scripts/arch-snapshot.mjs` 0（110 / 1343 / 1341 / 49 / 95）；`client-modules`、`hook-bindings`、`settings-tabs`、`shelf-actions`、`events`、`tools`、`figure-types`、`shelf-tree`、`stores` 全 0。
  - `node .dsh-scratch/check-keys.mjs` 0、`check-deps.mjs` 0；`pipPackagesProgress()` 动态导入冒烟通过（`installing:false, phase:'idle'`）。
- 风险 / 未覆盖：
  - **R3 的真机 pip 未跑**：本机没有可用 Python，只会走到「找不到 Python」的错误分支；需在装有 Python 的机器上点一次确认能装上。
  - `settings-tabs.test.mjs` 要求 `SETTINGS_TABS.map(...)` 单行出现且每个页签有 `tab === 'x'` 分支，所以过滤放在 `.map()` 之后、页签回落靠 state 初始化 + `useEffect`，没有改登记表。
  - 选择书库页环境卡片底部那两个外链按钮（Python.org / TeX Live）本轮未动，仍与 R6 的口径不一致；设置 → 环境 里的外链按用户决定保留。
  - 客户端与 Host 都改了，**需重启 DSH 才能看到**；VM 截图未在开发机完成。
- 用户可见：首页不再逼你建 `分片/整本`，选个空文件夹也能加；书库行不再挂「数学模式」；拆分失败不再只给一个 9009，而是说缺环境并直接送到安装处；环境面板的 PyMuPDF/Pillow 能一键装，不用复制命令；排版默认走 21 MB 的 Typst，想要质量再选 LaTeX；缺环境的弹窗只剩「去环境面板」一个出口；没装番茄钟就看不到番茄钟设置，热力图里能一键去装。
- **CHANGELOG 草稿**：环境引导整体换了口径——添加书库只要选个文件夹（有没有 PDF 都行），不再要求先建「分片/整本」；拆分失败不再甩一个「退出码 9009」，而是提示缺少运行环境并直接跳到安装；设置 → 环境里的 PyMuPDF/Pillow 改成真正的一键安装；排版引擎默认改为 21 MB 的 Typst（LaTeX 作为质量优先选项）；所有「下载环境」的弹窗统一指向环境面板；没装番茄钟时设置里不再出现那一页，热力图里给了安装入口。

## T-20261203-ENV2 · 虚拟机实测：别名存根被当成「Python 已就绪」（并入 1.7.1，工作区未提交）

- 用户回报（2026-12-03 13:44，虚拟机内点「装到本机 Python」）：`安装失败：py：Python was not found; run without arguments to install from the Microsoft Store…`。同一台机器此前在 设置 → 环境 显示「Python 3：已就绪」。
- 根因（两处，都是 v1.7.1 留下的）：
  - `environment.js` 用 `accessSync` 判 Python，只证明文件在。Windows 的 `%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` 与 `py.exe` 是应用执行别名：没装 Python 时它们照样存在，运行即退出 9009 并打印上面那句英文 → 面板「已就绪」是假的。
  - `installPipPackages()` 把「候选全是别名存根」也归进 `pip-failed`，于是把 `py` 的英文原文当成用户提示抛出来，且没有给工具包出口。
- 改动：
  - `src/host/environment.js`：`detectEnvironment().python` 改为真的跑一次 `pythonCandidates()` 里的解释器（`-c "import sys"`，4 s 超时），结果缓存 60 s；新增 `resetPythonProbe()`。`tex` 仍用路径检测（xelatex 不是别名）。
  - `src/host/python-install.js`：`installPipPackages()` 记录「是否真的跑过 pip」，全被判定为存根时抛 `no-python`（而不是 `pip-failed` 加英文原文）。
  - `src/host/routes/environment.js`：安装成功后 `resetPythonProbe()`，装完刷新页面不再读到旧的「没有 Python」缓存。
  - `src/client/features/env/env.js`：「no-python」时状态写「这台机器没有能用的 Python」，按钮就地换成「改用阅读工具包（约 63 MB）」（接 `toolkit.start`），并补一句为什么；不再显示英文 launcher 原文。
  - `src/client/features/settings/dialog.js` + `features/shelf/libraries.js`：Python 行/卡片的按钮以前复用 `envDownload`（文案是「下载 TeX Live（约 5 GB）」）却打开 python.org，改为「安装阅读工具包（约 {size}）」。
  - locale +3 键（`envPipNoPython` / `envPipNoPythonHint` / `envPipUseToolkit`）；版本 1.7.1 → **1.7.2**（package.json / package-lock / 安装示例），`client.js` 重建 **1613.2 KB**。
- 契约：无新路由、无新字段；locale 只增键（zh 1343 → 1346 / en 1341 → 1344，`arch-snapshot --write` 已更新）。
- 验证：`node --check` 全部 0；`arch-snapshot` 0（110 / 1346 / 1344 / 49 / 95）；九条仓库测试全 0；`client-build` 16 条 0；`check-keys` 0。
- 风险 / 未覆盖：
  - 探测会给首次 bootstrap 增加最多 2 次 spawn（通常几十毫秒）；结果缓存 60 s。若机器上 Python 极慢（杀软扫描），首屏可能慢几百毫秒。
  - 只认「能跑 `import sys`」；装了 Python 但 PATH 里没有、也不在 `pythonCandidates()` 的候选里，仍会被判为没有——这种情况的出口是工具包或 `MATH_DESK_PYTHON`。
  - 虚拟机里仍未实测成功的安装路径：该 VM 没有 Python，按设计会走工具包分支，需用户点一次确认。
- 用户可见：环境面板不再错报「Python 已就绪」；没有 Python 时不再出现英文报错，直接给「改用阅读工具包」；Python 行的按钮不再声称下载 TeX Live。
- **CHANGELOG 草稿**：修好了环境检测把 Windows 空壳 Python 当成已安装的问题；没有 Python 时不再显示英文报错，而是一键改用自带运行时的阅读工具包。
- **补记（并入 1.7.1，用户 13:54 问「python 不能设置下载入口吗？」）**：此前把路口收成工具包一条，确实过头了。现在 `settings/dialog.js` 的 Python 行与 `shelf/libraries.js` 的环境卡片各加一个次按钮「下载 Python（约 25 MB）」（`PYTHON_URL`，新标签打开），`envPipNoPythonHint` 改写成「两条路」并说明差别。仍不新增路由/键（复用 `envPromptDownloadPython` + `envPythonSize`），`client.js` 重建 1614.3 KB，`arch-snapshot` 零 diff。
- **文档补记（用户 14:19：「readme 里声明至少需要有安装 python 的能力，且注意版本」）**：README 的「安装与五分钟上手」下新增「### 环境要求：你得会装 Python 吗？」——两条路（工具包 / 自己的 Python）对照表 + 版本表（3.8 及以下 ❌、3.9–3.13 ✅、3.10–3.12 推荐、新版本等轮子、32 位 ❌）；`安装与分发.md` 的 Python 小节同步写上版本要求。事实核查：`tools/*.py` 无 `match` / `except*` / `tomllib` / `slots=True` 等 3.10+ 专属语法（唯一用 `X | None` 的 `latex_to_typst.py` 带 `from __future__ import annotations`），所以版本影响在轮子可用性（PyMuPDF 轮子为 `cp39-abi3-win_amd64`），不在语法。纯文档改动，版本仍 1.7.1。
- **文档补记 2（用户 14:4x：「工具包包含 python 吗」「可以补一段」）**：拆包审计确认 7.3 MB 的 zip 里**没有任何 exe/dll/whl/tar.gz**，运行时是安装时下载。README 新增一段「安装工具包时需要联网」：47 MB 便携 CPython + 15 MB wheel、SHA-256 校验、解到 `%LOCALAPPDATA%\dsh-pdf-workbench\python\`（插件目录外、卸载不删、重装秒回）、离线时只有阅读可用、失败原因在 `python-install.log`；`安装与分发.md` 同步一句。版本仍 1.7.1。





## T-20261203-PG1 路 pdf_page 低清定位档（工作区未提交）

- 用户要求（2026-12-03 19:0x）：习题会话又花了大段时间在「识别题目位置」，约 8 分钟，考虑修复；拍板走「低清定位 + 提示词收口」。
- 实测（session-35d025ee，612 s）：0–29 s `pdf_find` / `pdf_text` 两次被拒（`这一章没有文字层（扫描件）`）→ 转 `pdf_page`，拉了 10 张 1600×2180 整页图；42–154 s 112 s 空档；179–429 s 250 s 空档；429–542 s 113 s 生成 34 KB LaTeX；542–621 s 编译 + QC。PyMuPDF 复核：那本章 PDF 22 页全 0 字符，是真扫描件；分片库抽样 45 章有 18 章（40%）首 3 页无文字。
- 根因：不是「识别」慢，是扫描件没有定位索引 + `pdf_page` 只有 1600 px 一档、一次 4 页，而且这 10 张图从此常驻上下文，后续每一步都重读。
- 改动：
  - `src/host/page-tool.js`：新增 `detail: "read" | "scan"`。scan 宽 720（`SCAN_IMAGE_WIDTH`）、一次最多 8 页（`MAX_SCAN_PAGES`），缓存落 `thumbs/<key>/720/`；read 不变（1600 / 4 页）。`pageFile()` 增加 `width` 形参（缺省 1600，既有调用方不变）。工具描述与 `output.render` 都写明画质，低清结果带「（低清定位）」。
  - `src/host/page-spec.js`：`readPages` 的上限改成逐页判定。原来逗号串 `"1,2,…,8"` 绕过上限，一次能渲 8 页，与「一次最多 4 页」自相矛盾；新增 scan 档前必须先修，否则低清也压不住。
  - `src/client/features/questions/inject.js`：开场「看书」那句补一条 —— 不知道在哪几页时先用 `detail:"scan"` 低清扫、再对目标页取高清，别为找一处把整章渲成高清图。
  - `tools/规范/03_习题解答.md`：第 1 步从「页码或题号 → 渲页读图」改成「先 scan 定位 → 只对目标页 read」，写明闸门（位置没定之前不调高清）；命令行 `pdfkit.py render` 降为「读者已给确切页码、且要核对扫描件细节」时的退路。
- 契约：`pdf_page` 参数新增可选 `detail`（加字段，旧调用行为不变）；输出 schema 新增 `detail`；`PAGE_IMAGE_WIDTH` / `MAX_PAGES` 导出不变；路由、locale、存储键、`package.json`、`cordis.patch.yml` 未动。
- 验证：
  - `node --check src/host/page-tool.js` / `src/host/page-spec.js` → 0。
  - `node scripts/build-client.mjs --out client.js` → client.js **1614.5 KB**；`node --check client.js` → 0。
  - `test/client-build.test.mjs` 16 条 / `test/client-modules.test.mjs` 9 条 / `test/tools.test.mjs` 13 条 / `test/hook-bindings.test.mjs` 32 条 → 全 0。
  - `scripts/arch-snapshot.mjs` → 0（routes=110 / zh=1346 / en=1344 / localStorage=49 / endpoints=95，与改动前一致）；`scripts/check-routes.mjs` → 0。
  - 行为抽查（node）：`detail` 缺省 read、`"scan"` 生效、乱值回落 read；`"1,…,10"` read 档截到 4、scan 档截到 8；路径分别落 `thumbs/<key>/1600/p0003.jpg` 与 `thumbs/<key>/720/p0003.jpg`。
- 风险 / 未覆盖：
  - **720 px 够不够看清页眉与「习题一」这类小标题，没在真机验过**；不够就调 `SCAN_IMAGE_WIDTH` 一个常量，首次真跑要对照一次。
  - 只治「找位置」；179–429 s 那 250 s 是解题本身，本轮不动（要动就拆「先出题单、再逐题解」，属另一单元）。
  - Host 与客户端都改了，**需重启 DSH** 才生效。
  - `tools/规范/03_习题解答.md` 只改了仓库这份；书库里的副本要等下次开会话时 `installToolkit` 拷贝，或手动同步（书库在仓库外，未擅自写）。
  - 低清与高清是两份缓存，多占约 1/5 磁盘；沿用现有 `thumbs` 目录，没有新增清理逻辑。
- CHANGELOG 草稿：习题会话找题更快 —— 先用一遍低清整页（一次最多 8 页）确认位置，再只对目标页取高清；不再为了找一处把整章当成高清图读完。


## T-20261203-DV1 路 译文/叠加移入 `_产出/`，拆分不再把它们当章节（工作区未提交）

- 用户要求（2026-12-03 19:1x）：翻译件会给拆分的对话带来困惑，证据在 session-a321ac7d；拍板「换目录 + 工具侧跳过，两个都做」，并批准迁移现有文件。
- 证据：分片库 401 个 PDF 中 8 个 `_translated` + 7 个 `_overlay`；`Serre表示论` 目录 20 正文 + 7 + 7，拆分会话盘点报「34 片」；`_audit.py` 报 33 条「命名不合规则」，全部指向 `_translated.pdf`。插件自身的目录索引本来就跳过它们（`index-source.js:353`），出事的是拆分侧的工具与对话。
- 根因：译文/叠加写在章节目录里（`dirname(source)/<stem>_translated.pdf`），而拆分侧一律用 `*.pdf` 列章。
- 改动：
  - 新增 `src/host/derived.js`：`DERIVED_DIR = '_产出'`、`derivedPath` / `legacyDerivedPath` / `resolveDerived` / `resolveDerivedFor` / `ensureDerived`。读与写都先认新位置，再回退旧位置 → 旧库不用迁移也能继续更新原文件，不会多出一份。
  - `src/host/routes/translation.js`：译文与叠加的 6 个输出点改用 `ensureDerived` / `resolveDerivedFor`（翻译一章、重建叠加、重排叠加、重建译文、单页翻译、译文信息）；行间渲染改写到 `_产出/`，`translated-info` 用 `resolveDerived` 判断存在。
  - `src/host/routes/pdf.js`：`?variant=translated|overlay` 改走 `resolveDerivedFor`，旧位置仍然能找到。
  - `src/host/routes/trash.js`、`src/host/routes/exports.js`：删译文、两种导出读叠加层，都改走 `resolveDerived`。
  - `src/host/book-rename.js`：改名时同时改 `_产出/` 里的产物名（分片布局按章名前缀、整本布局按书 stem），否则改名后产物变孤儿。
  - `tools/pdfkit.py`：新增 `is_derived()`（`_产出` 在路径里、或以 `_translated.pdf` / `_overlay.pdf` / `_overlay.pdf.bak` 结尾、或点开头），用在 `resolve`、`_book_chunks`、`lookup` 两处枚举；`tools/rename_chapters.py` 同名规则跳过。
  - 迁移：`.dsh-scratch/migrate-derived.py`（dry-run 默认，`--apply` 才动），把 15 个文件挪进各自书的 `_产出/`，目标已存在则报 SKIP 不覆盖。
- 契约：**库内产物位置变了**（`分片/<书>/_产出/`），但读路径双位置兼容，旧库零迁移可用；路由路径、参数、返回形状未变；locale、存储键、`package.json`、`cordis.patch.yml` 未动。
- 验证：
  - `node --check` 六个改动文件 → 0；`python -m py_compile tools/pdfkit.py tools/rename_chapters.py` → 0。
  - `scripts/arch-snapshot.mjs` → 0（110 / 1346 / 1344 / 49 / 95，无 diff）；`scripts/check-routes.mjs` → 0；`test/tools.test.mjs`、`client-modules`、`hook-bindings` → 0。
  - 仓库测试全套 38 条中 37 条 0；`test/typeset-preference.test.mjs` 2 条红 —— **改动前就红**（v1.7.1 已把 `auto` 改成 Typst 优先，该测试仍按 LaTeX 优先断言），与本单元无关，未动。
  - `derived.js` 行为抽查：无文件时给新路径、旧文件在时读写都落旧位置并原地更新、`ensureDerived` 自动建 `_产出`、新位置文件优先。
  - 迁移：dry-run 15 个 0 冲突 → `--apply` 移动 15 个；复核「章节目录里剩余产物 0 / `_产出` 内 15 / 正文 PDF 386（401−15）」。
- 风险 / 未覆盖：
  - **Host 代码改了，需重启 DSH**；重启后要手测：翻译一章 → 产物出现在 `_产出/`；旧译文（已迁移）仍能打开；叠加、导出、删译文、改名各走一遍。
  - 书库里的 `缓存/_audit.py`、`_inventory.py` 是仓库外的临时脚本，没有改；下次跑它们之前要自己加跳过，或改用 `pdfkit.py lookup`。
  - 备份/导出/回收站按文件名走，不看目录，迁移没有影响；但第三方工具若硬编码「译文在旁边」需要同步。
  - `book-rename` 只覆盖分片与整本两种布局的产物改名，未覆盖书库根下散落的 `.pdf`。
- CHANGELOG 草稿：译文与叠加 PDF 不再堆在章节目录里，改放每本书的 `_产出/`；拆分工具与拆分会话不会再把它们数成章节（一本 20 章的书不再报 34 片）。


## T-20261203-RD1 路 阅读器顶栏收成一套尺寸（CSS-only，工作区未提交）

- 用户要求（2026-12-03 18:47 / 19:1x）：阅读界面有「粗制滥造感」，要求分析并给方案；拍板走 A → B，先做 A（只改 CSS 的一轮收敛）。
- 诊断（可量化）：顶栏与工具行同时可见 34 个控件；同一排里 36px 实心按钮 / 32px 组内按钮 / 裸文本 / 纯符号 / 数字框 / select 六种形态；圆角 6/8/10 三档；字号 11/12/13/14 四档；阅读区滚动条是原生控件（整屏最响的元素）；顶栏高度随窗口 1280→173px / 1920→123px 跳变 50px。
- 改动（只动 `src/client/app/theme.js` 的 CSS，不改 DOM / 状态 / 按钮）：
  - 统一 32px：`.md-reader-bar > .md-btn`、`.md-reader-tools > .md-btn`、`.md-reader-subbar > .md-btn`、`.md-reader-lang/.md-reader-export`、增强选择器全部 36/28 → 32。
  - 组容器去框：`.md-reader-pager` / `.md-reader-modes` / `.md-reader-drawbar` 由「1px 描边 + 4px 内边距 + 8px 圆角」改为透明底、无边框、6px 圆角 —— 之前它们 42px 高，和 36px 的散按钮凑出第三种高度。
  - 分隔线：`.md-reader-sep` 18px 高、左右 10px、用 `--pdf-border-strong`，让「模式 / 语言 / 新建 / 工具」四组看得出边界。
  - 行距：`.md-reader-subbar` gap 8 → 6，把 1600 宽下的换行点往后推。
  - 阅读区滚动条：`.md-reader-stage` 改 thin + 透明轨道 + 悬停才显示（`scrollbar-color` 与 `::-webkit-scrollbar*` 两套）。
  - 页号字号 11 → 12（`--pdf-border-strong`、`color-mix` 都用既有 token，没有新硬编码颜色）。
  - 增强选择器 `order: 3 → 2`，窄窗口时跟着工具行一起换行，不再自己独占一行。
- 量测（真实 CSS，`ui-probe/reader-gallery.html` 静态 DOM，headless Edge，整屏阅读）：
  | 宽度 | chrome 高 | 控件高度 | 溢出 | 组边框 |
  | --- | --- | --- | --- | --- |
  | 1280 | 147（改前 173） | 全部 32 | 0 | 0 |
  | 1600 | 147（改前 167） | 全部 32 | 0 | 0 |
  | 1920 | 109（改前 123） | 全部 32 | 0 | 0 |
- 截图（`.dsh-scratch/tester-u1/`）：`reader-{1280,1600,1920}-{light,dark}.png` 六张。
- 契约：只改 CSS 模板；没有新增/删除按钮、没有改 DOM 结构或状态、没有改 locale/路由/存储；`client.js` 重建成 1615.6 KB。
- 验证：`node --check client.js` → 0；`test/client-build.test.mjs` → 0；`scripts/arch-snapshot.mjs` → 0（110/1346/1344/49/95 无 diff）；`scripts/check-routes.mjs` → 0；`.dsh-scratch/check-keys.mjs`、`check-deps.mjs` → 0。
- 已知偏差 / 未覆盖：
  - **间距不再是纯 4 的倍数**：组内 gap 用 2、行 gap 用 6、分隔线左右 10 —— 为了在 1600 宽把控件压回一行，用一个 4px 栅格会让行多出 40px 换行。这是本单元唯一故意破的规矩。
  - **1600 宽下「文字增强 [关闭]」仍会单独落到第二行**（只差约 40px）；1280 下第二行是工具行 + 问句下拉 + 增强，尚可接受。彻底解决要等 B：把工具与增强收进抽屉。
  - 组容器去框之后，模式组靠「选中态描边 + 分隔线」表达分组，比原来的盒子弱一档；若真机看着散，回滚只需把三个容器的 `border/padding/background` 三行还原。
  - Unicode 符号（`⌂ ‹ ⇤ ↶ ↷ ＋ − ×`）没换 SVG —— 那要改 JSX 文本，本轮不越界；B 里一起做。
  - `dev` 侧需要重启 DSH 才能在真界面看到；截图来自静态画廊（真实 CSS + 静态 DOM），不是运行中的窗口。
- CHANGELOG 草稿：阅读器顶栏只剩一种控件高度（32px）、一种圆角，分组改用分隔线而不是层层盒子；页面可以读得更大一点（顶栏矮了 24px）；滚动条改成悬停才出现的细条。

﻿
## T-20261203-TS1 路 typeset-preference 测试跟上 v1.7.1 的 Typst 优先（工作区未提交）

- 背景：仓库测试里 `test/typeset-preference.test.mjs` 长期 2 条红，断言写的是 v1.7.1 之前的「auto 优先 LaTeX」。
- 判定：产品侧是有意改的（engine.js 注释、locale 的「自动（Typst 优先）」、v1.7.1 提交说明都一致），过期的是测试。
- 改动（只动测试）：auto 的期望改成「装了 Typst 就 Typst，否则 LaTeX」，用 `findTypst()` 现场探测而不是写死，换机器也成立；文案断言跟着改成当前 key（自动 = 有 Typst 用 Typst / Auto (Typst first)）。
- 验证：`node test/typeset-preference.test.mjs` 23 条全 0；仓库 `test/*.mjs` 全套 38 个文件 0 失败。

## T-20261203-SC1 路 专注结束不再丢事件、热力图自己追上（工作区未提交）

- 用户反馈（2026-12-03 20:0x）：开书 → 开番茄 → 10 分钟后按「结束」，番茄数不该加（对），但这 10 分钟应当记；热力图里看不到。
- 事实核对（回放 `~/.dsh/study-clock/records.jsonl`）：今天 19:48 那次专注**已经记了 11.0 分钟净阅读**，当天合计也是 11.0 分钟 —— 时间没有丢，`/study-clock/days` 会返回 `minutes: 11`（默认六档下是第 2 档）。真正缺的是两处：一是结束事件可能丢，二是热力图不会立刻重取。
- 根因：
  - `flushQueue()` 只 POST 一次，失败就留在队列里，而**没有补发**：最后一批（尾部 segment + `end`）一旦失败，这次会话就永远“开着”，只有下次攒够 20 条才会再发。
  - `pagehide` 以前只 closeSegment，不结束会话，关窗口就等于把会话挂在半开状态。
  - 书架热力图卡 `setInterval(load, 60000)`，只有挂载时和每分钟各取一次；专注结束发生在别的面板里，切回来最多要等 60 秒才变色。
- 改动：
  - `packages/study-clock/client.js`：新增每 5 秒的补发定时器（队列非空才发）；`pagehide` 改为 `endSession('abandoned')` + flush（`visibilitychange` 仍只关段，因为它在切回来时也会触发）。
  - `src/client/features/heatmap/card.js`：轮询 60s → 20s，并加 `visibilitychange` + `window.focus` 立即重取。
- 契约：事件形状、`outcome` 取值、路由、存储键都没动；新增的 `abandoned` 早就在 store 的合法集合里（`['completed','interrupted','abandoned']`），聚合按「非番茄」处理。
- 验证：`node --check packages/study-clock/client.js` → 0；`npm run build:client` 等价的 `node scripts/build-client.mjs` → client.js 1615.9 KB，`node --check` → 0；`test/client-build.test.mjs` → 0；`check-keys` → 0。
- 风险 / 未覆盖：
  - 客户端改动，**需重启 DSH**；真机要验「结束 → 回书架 → 今天那格 20 秒内变色」。
  - 仓库外两个旧脚本各有一条红（`study-clock-ui-test.mjs` 的「工作台监听」、`study-heatmap-window-test.mjs` 的「98 天窗口」），与本次改的两条路径无关，没有顺手改。
  - `abandoned` 会计入当天时长但不计入「中断」数（`interrupted` 只统计手动结束），这是有意的：关窗口不是一次判断。

## T-20261203-RD2 路 阅读器两层 chrome：顶栏一行 + 工具浮层（工作区未提交）

- 用户要求（2026-12-03 20:1x）：做 B，自己定方案，以简洁、方便为先，**不要让人找不到功能**。
- 方案（自主决定，未新增按钮、未新增状态）：
  - **顶栏常驻 7 组**：`⌂ 书架` · `‹ 返回章节` · 书名/章节 · 页码 `‹ [4]/53 ›` · 缩放 `− 适应宽度 + 148%` · **`⌄ 工具`** · 反色 · `×`。
  - **工具浮层**装原来第二行的全部 27 个控件（标注、模式、语言翻译、会话、新建、增强），用**现有** `toolsOpen` 状态开合，触发器还是原来那个 ⌃/⌄ 按钮，只是改成带文字的「⌄ 工具」并加 `aria-expanded`。
  - 关闭方式：点触发器、点浮层外、Esc。Esc 只关一层 —— 复用会话菜单那条规则。
- 改动：
  - `src/client/features/reader/reader.js`：`toolsOpen` 初始值 true → **false**（不再一进阅读器就压一层）；触发器文字/`aria-haspopup`/`aria-expanded`；新增「点外 + Esc 关闭」effect（capture，Esc 时 stopPropagation）；`--pdf-reader-rail-top` 不再累加工具行高度（浮层不占版面）。
  - `src/client/features/reader/panel.js`：Esc 的「只关一层」判断加上 `.md-reader-subbar`（浮层开着时不让 Esc 顺手把阅读器关了）。
  - `src/client/app/theme.js`：顶栏与 `.md-reader-tools` 改 `nowrap`；`.md-reader-subbar` 从「文档流第二行」改成浮层（`position: absolute; top: 52px; right: 16px; z-index: 46; width: min(780px, 100% - 32px); max-height: min(62vh, 560px); overflow: auto;` 12px 圆角 + 一档阴影）；删掉旧的第二行底色/下边框规则。
  - `src/client/shared/locale.js`：新增 `readerTools`（中「工具」/ 英「Tools」），`arch-snapshot --write` 后 zh 1347 / en 1345。
- 量测（真实 CSS + 静态画廊，整屏阅读）：
  | 宽度 | chrome 高（改前 → 改后） |
  | --- | --- |
  | 1280 | 147 → **60** |
  | 1600 | 147 → **60** |
  | 1920 | 109 → **60** |
  三档宽度顶栏高度**完全一致**，控件仍是全部 32px、无溢出（bar/sub 溢出均为 0）。
- 验证：`node --check`（reader.js / panel.js / client.js）→ 0；`build-client` → 1617.6 KB；`test/*.mjs` 38 个文件全 0；`arch-snapshot`（写入后复核）0；`check-routes` 0；`check-keys` / `check-deps` 0。
- 截图：`.dsh-scratch/tester-u1/reader-{1280,1600,1920}-{light,dark}.png`（浮层打开态；画廊 DOM 是手写的，顶栏顺序与真机一致）。
- 风险 / 未覆盖：
  - **需重启 DSH**；真机要验：工具能开合、点外/Esc 关闭、开浮层时 Esc 不关阅读器、右侧竖栏不再被顶栏高度压下去。
  - 浮层会遮住页面上部；这是 popover 的代价，Esc/点外即收。
  - 画廊是手写 DOM，与真机 DOM 有差异（真机多「工具」按钮的 aria 与 `md-tools-toggle` 类）。
  - 原来的「第二行常驻」没了：不喜欢可以只把 `toolsOpen` 初始值改回 true 试一天。
- CHANGELOG 草稿：阅读器顶栏收成一行（书架 / 返回 / 书名 / 页码 / 缩放 / 工具 / 反色 / 关闭），其余控件收进「工具」面板，一点即开、Esc 即收；页面不再因为顶栏换行而上下跳。

## T-20261203-RD3 路 工具条展开态改成整条分栏（承 RD2，工作区未提交）

- 用户反馈（2026-12-03 20:2x，三条）：工具浮层会遮挡右侧竖栏；板块不明确；「新建」四个按钮被拆到两行；另外觉得没动画、很僵。
- 方案（改方向，不是打补丁）：**展开态不再悬浮，改成横贯顶部的整条分栏**——页面顺势下移，不盖页面、不盖竖栏；收起态完全消失，顶栏仍是一行。
  - 五个分块，每块左侧一行小标题、右侧控件不换行：**标注 / 问句 / 阅读 / 新建 / 显示**。
  - 块之间 1px 竖分隔线；`新建` 块里隐藏原来的「从这一章开始：」行内前缀（块标题已说明），四个按钮落在同一行。
  - 进场用 120ms 透明度动画（只动 opacity，不动布局属性）。
- 改动：
  - `reader.js`：subbar 内容包成 5 个 `.md-reader-section`（带 `data-label`）；`--pdf-reader-rail-top` 恢复为「顶栏 + 展开条」的真实高度（收起时为 0）。
  - `theme.js`：`.md-reader-subbar` 从浮层改回文档流整条（`width: 100%`、`flex-wrap: wrap`、`gap: 8px 12px`、`md-tools-in .12s`）；新增 `.md-reader-section` / `::before` 标题（12px、`--pdf-text-sub`）、块间竖线；块内 picker 统一 32px；问句下拉收到 150–200px。
  - `locale.js`：新增 `readerSectionAnnot / Session(问句) / Read / New / View` 中英 5 对。
- 验证：`node --check`（reader.js / client.js）→ 0；`build-client` → 1620.0 KB；画廊量测：三档宽度展开态 155 / 155 / 155px（一致）、无溢出。
- 已知未完成（下一轮收尾）：
  - 1920 宽下「显示」块仍被挤到第二行（整行约差 40px）；
  - 6 个 picker（问句/导出/中文/增强）实测仍是 28px，统一到 32px 的规则没生效，需要查选择器优先级；
  - 截图来自手写 DOM 的画廊，真机需重启后看。

## T-20261203-CLK1 路 阅读心跳：番茄钟不再把「长考不动」判成离开（工作区未提交）

- 用户要求（2026-12-03 20:3x）：「右侧预览 PDF 的时候番茄钟无效」「记得有十分钟不动就关番茄钟的设定，不合理，应当取消」；随后要求 10/20/30 分钟长考提醒。
- 根因（两处，串成一条链）：
  - `index.js` 的 `READING_TTL_MS = 600_000`：`pdfdesk.reading()` 只在 `PUT /pdfdesk/state` 时刷新时间戳。阅读器停在一页不翻页时不再写 state，十分钟后 `reading()` 返回 null，study-clock 把这段时间记成 `awayVisible` —— 用户看到的「番茄钟无效」。
  - `src/client/features/reader/side.js` 只把页码写进共享视图，从不向 Host 报告。只开右侧预览时 `state.reader` 为空，番茄钟整段算离开。
- 改动：
  - `index.js`：新增 `noteReading(book, code, page)`，`/pdfdesk/reader-page` 的每次上报都刷新阅读上下文（同书/同章沿用上次标题）；`READING_TTL_MS` 600_000 → **120_000**，语义降为「窗口/预览已经停了」的兜底。
  - `src/host/routes/annotations.js`：`/pdfdesk/reader-page` 在 `setReaderPage` 之后调用 `options.onReaderPage`（try/catch，companion 监听方永不弄坏上报）。
  - `src/client/app/use-workbench.js`：阅读器页码上报加**每 60 秒心跳**、回到前台立即上报；关闭阅读器时补写一次 `reader: null` 的 state，番茄钟立刻知道人离开了，不必等 TTL。
  - `src/client/features/reader/side.js`：右侧预览翻页 600ms 防抖上报 + 可见时每 60 秒心跳；用 `checkVisibility()` 排除已切走的右栏页签（没有该 API 的浏览器退回照常上报）。
- 契约：路由路径、请求体形状、`pdfdesk.reading()` 返回形状不变；`reader: null` 的 state 写入是既有行为；TTL 由 10 分钟改 2 分钟（安全网语义变化）。
- 验证：
  - `node --check index.js` / `src/host/routes/annotations.js` / `use-workbench.js` / `side.js` → 0。
  - `node scripts/build-client.mjs --out client.js` → **1645.9 KB**；`node --check client.js` → 0。
  - `node .dsh-scratch/host-test.mjs` → 0（host 入口、5 个工具、live handler 全对）；`check-routes` → 0。
  - 全文测试 39 个文件 → 0 失败。
- 风险 / 未覆盖：
  - 右侧预览关闭后没有「清空」信号，仍靠 120 秒 TTL；最多多记 2 分钟。彻底清需要预览卸载时上报，但可能与同时开着的阅读器互相覆盖，本轮没做。
  - 心跳用 `checkVisibility()` 判断右栏页签是否激活；低版本浏览器没有该 API 时会照常上报，可能把切走的预览算成阅读。
  - 真机需重启 DSH；手测：右侧预览停留 12 分钟，番茄钟仍记阅读；关闭阅读器后 2 分钟内不再记阅读。
- 用户可见：右侧预览或停在一页长考时，番茄钟不再当成「离开」，时间会正常记进当天；关掉阅读器后很快就会停。
- CHANGELOG 草稿：修好了「停在某一页超过十分钟，番茄钟就不计时间」的问题；右侧预览里阅读也会被算作专注时间。

## T-20261203-CM1 路 番茄钟同页停留提醒 + 感悟窗与设置里的语录编辑（工作区未提交）

- 用户要求（2026-12-03 20:3x / 20:5x / 22:0x / 22:1x）：
  - 取消「十分钟不动就判死」；在 10/20/30 分钟给提示音（沿用「提醒音」开关）+ 一条类似微信的随机提醒；休息也要弹语录；语录可在设置里编辑/上传。
  - **只有停留时才触发**：翻页就不算，必须是同一页坐住。
  - 感悟检索改成设置式浮窗，**未检索时先列出感悟预览**；消息编辑不要放在浮窗里，放回设置菜单；字体/UI 收干净。
- 改动：
  - `packages/study-clock/client.js`：
    - 语录模型不变（`pdfdesk:clock-messages`，缺省四条用户原话 + 四条休息消息、随机不重复、`{分钟}` 填充）。触发改为**同一页连续停留**：`stayMsRef` 只在专注中、文档可见、阅读上下文有效时累加；页码/书/章变化、阅读上下文消失、页面隐藏、暂停、开始新一轮都会拆掉 `stayKeyRef` 并把 `stayMsRef` / `milestoneRef` 归零；10/20/30 分钟各一次，跨多个只报最新。
    - 气泡：胶囊左侧纯文字（无头像/标题/关闭按钮）、水平正向、比胶囊高 10px；两个渐小的圆点尾巴（12px + 8px）斜向连向胶囊；8 秒自动消失、点气泡收起；不再有临时预览常量。
    - `休息提醒音` → `提醒音`；休息结束仍然抽一条休息语录。
  - `src/client/features/insights/window.js`：单用途「感悟」浮窗，复用 `md-settings-modal` / `md-settings-content` 外壳。打开即拉 `GET /pdfdesk/journal`（不带范围）并按日期倒序显示最近 200 天的 `preview` + 日期；输入关键词走 `journal?q=` 只做过滤；搜索框带放大镜与清除；空态一行字 + 主操作；底部「写今天的感悟」；点行按天打开 `pdfdesk:open-journal`。
  - `src/client/features/settings/messages.js`（新）：提醒语录编辑器搬进 设置 → 番茄钟。休息/长时分段、每行 `[启用勾选][输入][×]`、添加行、格式说明 + 可展开示例、`导入 / 导出 / 恢复默认`（两击确认，只恢复当前页签）。
  - `src/client/features/settings/clock.js`：番茄钟页底部渲染 `ClockMessagesSection`；删掉旧「消息编辑」按钮与 `pdfdesk:open-insights` 派发。
  - `src/client/features/heatmap/dialog.js`：年视图搜索按钮改为 `props.onSearch()` 打开感悟窗。
  - `src/client/app/use-workbench.js` / `app/panes/dialogs.js`：`insights` → 布尔 `insightsOpen`，`openInsights` 先关设置/热力图再开窗；删除 `OPEN_INSIGHTS_EVENT` 监听。
  - `src/client/features/journal/journal.js`：`pdfdesk:open-journal` 支持 `detail.day`，感悟行点开的是那一天。
  - `src/client/shared/events.js`：只新增 `STUDY_CLOCK_MESSAGES_EVENT`（`study-clock:messages-changed`）；`storage-keys.js` 新增 `CLOCK_MESSAGES_KEY`（`pdfdesk:clock-messages`）。
  - `src/client/shared/locale.js`：净 +1 键/语言（删 `insightsTab*` / `insightsRowPrefix`，加 `insightsCount/Loading/NoNotes/ClearSearch`，`clockMessages` 改为「提醒语录」）。
  - `src/client/app/theme.js`：重写 `.md-insights-*`（内容自适应 320–560px、搜索栏、44px 分隔行、`mark` 高亮、空态、底部动作），新增 `.md-clock-msg-*`（设置里的语录块）；删掉旧的页签/消息编辑样式。
- 契约：新增 1 个 localStorage 键与 1 个跨包事件（`test/events.test.mjs` 已登记）；`pdfdesk:open-insights` 本轮新增又撤掉（未发布）；locale 键有增删（快照已更新）；路由与 `package.json` 未动；语录存本机、不进书库/备份、不上传（DEC-0023）。
- 验证：
  - `node --check` 全部改动文件 → 0；`node scripts/build-client.mjs` → **1646.4 KB**，`node --check client.js` → 0。
  - `node test/*.mjs` 39 个文件 → 0 失败；`test/journal-find.test.mjs` 重写 **13 条**（默认最近列表、搜索过滤、命中高亮、日期列、空态主操作、按天开感悟、外壳复用、编辑器已搬走）；`test/clock-messages.test.mjs` **28 条**（新增同页停留/翻页重置/设置渲染断言）；`test/journal-toggle.test.mjs` 9 条。
  - `scripts/arch-snapshot.mjs --write` → 0；复核 routes=110 / prefix=2 / zh=**1382** / en=**1380** / localStorage=**50** / endpoints=95。
  - `scripts/check-routes.mjs` → 0；`.dsh-scratch/check-keys.mjs`、`check-deps.mjs`、`host-test.mjs` → 全 0。
  - 画廊 HTML 已更新：`.dsh-scratch/ui-insights/insights-gallery.html`（最近 / 搜索 / 空态三态）与 `toast-gallery.html`（圆点尾巴版）。**无头截图本轮没有重拍**（Edge escalation 被拒），真机重启后看。
- 风险 / 未覆盖：
  - 默认列表一次拉全库的 `journal`（Host 返回每天 120 字 preview），客户端截 200 天；几百天以上的书库首次打开会略重。
  - 同页停留按 250ms tick 累加、阅读上下文 5 秒轮询；翻页检测最多晚 5 秒。
  - 隐藏页签会重置停留计时（回到前台从 0 开始），不会补弹，也不会因为冻结跨过多个里程碑而连环弹。
  - 暂停会重置停留计时（恢复后从 0 开始），这是有意的「只有停留才触发」。
  - 编辑器每敲一键写 localStorage + 广播；正文在失焦/回车提交，尾随空格不会被吃。
  - 默认语录在两处重复（`packages/study-clock/client.js` 与 `features/insights/messages.js`），跨包不能 import，改文案要成对。
  - 真机未验：宿主 Modal 的字号/间距、设置页长列表滚动、感悟窗在真实 journal 上的默认列表。
- 用户可见：番茄钟只在**同一页坐住** 10/20/30 分钟时弹一句提醒，翻页就重新计时；设置 → 番茄钟里直接编辑「提醒语录」；热力图的搜索打开「感悟」窗，未输入时就能看到最近的感悟，输入即过滤。
- CHANGELOG 草稿：番茄钟改成「同一页停留 10/20/30 分钟」才提醒，翻页就不打扰；提醒语录可以在设置 → 番茄钟里直接改、加、停用、导入导出；感悟搜索窗打开就能看到最近的感悟，边打边筛。

## T-20261203-RD4 路 阅读器顶栏去掉「关闭预览」按钮（工作区未提交）

- 用户要求（2026-12-03 22:3x）：「PDF 页右上角的关闭预览有点鸡肋，去掉」。
- 改动：`src/client/features/reader/reader.js` 的顶栏删掉最右的 `×`（`aria-label`/`title` 为 `previewClose`、`onClick: props.onBack`）。「‹ 返回章节」「⌂ 书架」、Esc 与返回路径都不动。
- 契约：只删一个按钮；不改 props、路由、存储、locale 键（`previewClose` 仍用于弹窗、选择面板与段落关闭）。
- 验证：`node --check reader.js` / `client.js` → 0；`node scripts/build-client.mjs` → **1646.2 KB**；`node test/*.mjs` 39 个文件 0 失败；`arch-snapshot` 0（110 / 2 / 1382 / 1380 / 50 / 95）。
- 风险 / 未覆盖：顶栏少一个出口，但返回章节/书架/Esc 仍在；真机重启后看一眼顶栏右端是否对齐（少一个控件后由纸张反色按钮收尾）。
- 用户可见：PDF 阅读页右上角不再有那个多余的关闭按钮。
- CHANGELOG 草稿：PDF 阅读页去掉右上角多余的「关闭预览」；返回章节和书架入口仍在。

## T-20261203-SJ1 路 右栏「跳到会话」列出本章全部会话（工作区未提交）

- 用户要求（2026-12-03 22:2x）：「反思逻辑，现在需要你选择模式，那跳到答疑怎么会有好的对应呢？」——要求列出本章全部会话让用户选；`另起` 不列草稿。
- 根因：`src/client/features/reader/side.js` 的 `findSession(mode)` 只按模式取 `updatedAt` 最新的一条；`另起` 之后同一模式有 `答疑` 与 `答疑·精读（续 2）`，一个「答疑」入口指不回用户想续的那条。
- 改动：
  - `src/client/features/reader/side.js`：`findSession(mode)` → `chapterSessions(book, code)`，遍历 `sessionListRef.current.ids`，跳过归档 / `origin === 'subagent'` / `summary.blank === true` / `parseSessionTitle` 为 null 或 mode 为 null / 书章不匹配，返回 `{ id, label, updatedAt }` 并按 `updatedAt` 倒序、标题稳定排序；标签用 `String(summary.title).replace(SESSION_TITLE, '$3')` 去掉 `[book cNN]` 前缀。菜单 children 改为「会话行 × N（点开对应会话）」+ 分隔线 + 四条 `＋ 模式` 新建；没有会话时先给一条 disabled 的「还没有对话」。章节与新建都读 `menuState.current` 的 `bookId/code`，菜单回调不会在换章后指向旧章。
  - `src/client/shared/locale.js`：新增 `sideSessionsEmpty`（中「还没有对话」/ en "No conversations yet"）。
- 契约：新增 1 个 locale 键（快照已 `--write`）；菜单 target、路由、存储键不变；`openHostSession` / `requestDeskSession` 的调用方式不变。
- 验证：`node --check side.js` → 0；`node test/side-jump.test.mjs` 14 条 → 0；`test/*.mjs` 41 个文件 0 失败；`arch-snapshot` 0（110 / 2 / 1384 / 1382 / 50 / 95）。
- 风险 / 未覆盖：一个章节对话很多时子菜单会很长（没有截断：用户要的是「全部」）；菜单是在打开时构建的，`sessionList` 在菜单打开后才变的要重新打开才看得到；草稿按 `blank` 过滤，宿主若给出无 `blank` 标记的无标题记录也会被 `parseSessionTitle` 挡掉。
- 用户可见：右栏 ⋯ →「跳到会话」现在列出这一章里的每一个对话（最新的在前），点哪条开哪条；新建仍在下一条分隔线后的「＋ 提取 / 答疑 / 习题 / 导读」。
- CHANGELOG 草稿：右侧预览的「跳到会话」会列出本章的全部对话，不再按模式猜一个；新建对话的入口还在。

## T-20261203-MS1 路 提醒语录搬进独立浮窗、字号收成 13px（工作区未提交）

- 用户要求（2026-12-03 22:2x，附截图）：「这个字号太不妥了，将来这些话越来越多，也不适合全塞设置页，建议单独给个类似感悟搜索那样的窗口来保证整洁」。
- 根因：编辑器内联在 设置 → 番茄钟，宿主 `Input` 原语的默认字号明显大于 12px 设置行，整块像表单调试页；列表只给 220px 且越长越挤。
- 改动：
  - `src/client/features/insights/messages-window.js`（新）：语录编辑器与窗口本体。复用 `md-settings-modal` / `md-settings-content` 壳，单用途标题「提醒语录」；休息/长时分段、每行 `[勾选][输入][×]`、添加行、格式说明 + 可展开示例、导入/导出/恢复默认（两击确认）；列表 `max-height: 360px` 独立滚动，窗口内容 320–560px 自适应。
  - `src/client/features/settings/messages.js`：从 230 行编辑器缩成 `ClockMessagesRow` —— 标题 + 12px 说明 + 「编辑」按钮，没有自己的状态与写入。
  - `src/client/features/settings/clock.js`：`ClockPane(props)` 渲染 `h(ClockMessagesRow, { onOpen: props.onOpenMessages })`。
  - `src/client/features/settings/dialog.js`：把 `props.onOpenMessages` 传给 `ClockPane`。
  - `src/client/app/use-workbench.js`：新增 `messagesOpen` / `openMessages()`（先关设置与热力图）/ `closeMessages`，进 `paneProps`；`covered` 把浮窗也算作遮挡。
  - `src/client/app/panes/dialogs.js`：渲染 `h(MessagesWindow, { onClose: closeMessages })`，并把 `onOpenMessages: openMessages` 传进设置。
  - `src/client/app/theme.js`：新增 `.md-clock-msg-entry*`（设置入口行）与 `.md-clock-msg-modal/content/body`（窗口壳），列表 `max-height` 220 → 360、`flex: 1 1 auto`，输入字号 13px/行高 36px（`.md-kit-input` 与内层 `input` 各一份）；只用 `--pdf-*`。
  - `src/client/shared/locale.js`：新增 `clockMessagesEdit`（中「编辑」/ en "Edit"）。
- 契约：新增 1 个 locale 键（快照已 `--write`）；存储键 `pdfdesk:clock-messages`、事件 `study-clock:messages-changed`、`features/insights/messages.js` 的模型都不动；宿主 `Input` 的 DOM 未改，只加样式。
- 验证：`node --check` 全部改动文件 → 0；`node test/clock-messages.test.mjs` 35 条 / `test/journal-find.test.mjs` 13 条 → 0；`test/*.mjs` 41 个文件 0 失败；构建 **1655.6 KB**；快照 0（110 / 2 / 1384 / 1382 / 50 / 95）；`check-routes` / `check-keys` / `check-deps` / `host-test` → 全 0。
  - 静态画廊：`.dsh-scratch/ui-insights/messages-gallery.html`（`?view=rest|long|settings&theme=dark`，真实 CSS + 手写 DOM），可本地打开对照；**无头截图未重拍**（沙箱禁止起浏览器，Edge 提权上一轮被拒）。
- 风险 / 未覆盖：宿主 `Input` 若用内联字号或更高优先级选择器，13px 可能不生效（画廊用的是同一份 CSS，但宿主 DOM 不同）——真机重启后先看这一条，必要时改成宿主变量或 `!important`；窗口内导入/导出沿旧逻辑（当前分段），两击确认 4 秒；真机未验窗口在 92vw 窄屏下的换行。
- 用户可见：设置 → 番茄钟只剩一行「提醒语录 · 编辑」；点开是独立窗口，字号和设置行一致，语录再长也在窗口里自己滚。
- CHANGELOG 草稿：提醒语录改到单独窗口里编辑，字号与设置页一致；设置页只保留一个「编辑」入口。

## T-20261203-RP1 路 右栏打开的 PDF 都计入番茄钟（工作区未提交）

- 用户要求（2026-12-03 22:3x）：「从对话进入的 PDF 右栏，不会在番茄钟里计时，但其实只要那个 PDF 打开，在当前页面，那就应该记」；随后确认口径：**右栏展开且该 PDF 是当前页签就记**。
- 根因：右侧预览的心跳只在本插件自己的页签里跑，且用 DOM `checkVisibility()` 判断可见性；右栏里由宿主 file 预览打开的同一章 PDF 没有任何本插件组件，阅读上下文永远不会刷新，2 分钟 TTL 后番茄钟把它记成离开。`checkVisibility()` 对 keep-mounted 的页签判断也不可靠（列收起 / 被别的页签挡住时是 false，但宿主已经给出契约字段）。
- 改动：
  - `src/client/features/reader/side.js`：心跳的可见性改用 `useTabInfo().tab.visible`（宿主契约：列展开 + 该页签在前），`visible` 进 effect 依赖；没有该字段的旧宿主退回原来的 `checkVisibility()`，DOM 只在每次上报时读。
  - `src/client/features/reader/presence.js`（新）：插件级守望器。每 15 秒（以及窗口重新聚焦、页面重新可见时）问 `ctx.get('sidebarRight')`：列必须 `isExpanded()`，`active()` 的 `contentId` 必须是本章 PDF —— 自家地址用 `sideTarget` 解析，宿主的 `dsh-resource://file/session/<sid>/<rel>` 用 `catalog.books[].chapters[].pdfPath` 的后缀匹配回书/章（目录索引缓存 60 秒，且只对 `.pdf` 地址才去拉）；页码取章节共享视图，未知时用本机存的上次页。服务晚到会重试 20 次（每次 500ms），不会因为注册次序丢掉整天的心跳。
  - `src/client/app/plugin.js`：`ctx.effect(() => startReadingPresence(), 'pdfdesk: reading presence')`。
- 契约：不新增路由，复用 `POST /pdfdesk/reader-page`；不新增存储键与事件；插件首次读取 `sidebarRight` 服务（此前只在创建会话时用过）。口径以宿主的 `tab.visible` 为准（DEC-0024 §阅读在场）。
- 验证：`node --check side.js / presence.js / plugin.js / client.js` → 0；`node test/reader-presence.test.mjs` 17 条 → 0（地址解析、页码后缀匹配、自家地址、看不到时不报、非 PDF 不拉索引、晚到服务重试）；`test/*.mjs` 41 个文件 0 失败；构建 **1655.6 KB**；`arch-snapshot` 0；`check-routes` / `check-keys` / `check-deps` / `host-test` → 全 0。
- 风险 / 未覆盖：
  - 右栏收起、别的页签在前、浏览器页面不可见时不记（按用户确认的口径）。
  - 浮动面板里的 PDF 不在 `active()` 的口径里，不记。
  - 关闭 PDF 后没有「清空」信号，仍靠 120 秒 TTL（DEC-0023）。
  - 宿主 file 预览的 `rel` 依赖会话工作目录与书库一致（`pdf-ref` 就是这么算的）；书库目录不在会话工作目录下时匹配不到，不会误记。
  - 15 秒一次的内存上报，只在右栏有本章 PDF 时才发；目录索引在首次命中时拉一次 `bootstrap`。
  - 真机需重启 DSH：开番茄钟 → 从阅读器「跳到对话」把 PDF 留在右栏 → 停在同页 10 分钟，今天净阅读应增长；再从对话里用官方预览打开同一章 PDF，也应继续记。
- 用户可见：只要右栏里放着这一章的 PDF（自家预览或宿主预览），番茄钟就把它算作阅读，不必翻页；右栏收起或换到别的页签就停。
- CHANGELOG 草稿：右栏里的本章 PDF 现在都会被番茄钟算作阅读，包括用 DSH 自带预览打开的那份；右栏收起或切到别的页签时不计。

## T-20261203-RM1 · README 按落地页重排（工作区未提交）

- 用户要求（2026-12-03 23:2x）：「组织一下 readme」。
- 改动（只 `README.md` 与其记录）：
  - **首屏**：H1 + 一句话定位 + 5 个 flat-square 徽章（npm / Release / DSH 版本 / MIT / 平台）+ 主截图 + 3 句定位段；7 行「致歉」长引用压成一条 `[!NOTE]`，细节指向 CHANGELOG。
  - **结构**：`安装与五分钟上手` → `快速开始`（安装命令 → 三步 → 预期结果）；`环境要求` 压成两条路表格 + 一句话版本要求（版本表、手动命令、离线兜底留在 `安装与分发.md`）；四节编号功能改成任务式标题 `读 / 问 / 管 / 记`，顺序从「番茄钟优先」改为「阅读 → 对话 → 书库 → 记录」，并加四行 `它能做什么` 作导览。
  - **去重**：删掉 `最近更新（v1.7.1）` 与 `v1.7.0` 两节（内容已在 CHANGELOG 完整保留），`更新与卸载` 里加一行版本指针；`常见问题` 去掉与「为什么按章」「排版」重复的两条，把「整本书会话贵」「没有 Typst 也能用」并进相关答案。
  - **同步**：删掉「插件整个才 7.3 MB」这个过期数字（当前打包清单约 14.5 MB 未压缩）；删掉「日间文字增强等用户确认」这类内部待办；平台徽章与 `已知限制` 都只写 Windows。
  - 行数 351 → 304，字符 15.7 KB → 12.8 KB。
- 契约：只改文档；无代码、路由、存储键、locale、`package.json` 变化。
- 验证：`readme_lint.py README.md` → OK（0 error / 0 warning）；10 条相对链接全部存在；`git diff --check` → 0。
- 风险 / 未覆盖：截图仍是旧图（文案改了、界面没变，未重拍）；未做 GitHub 渲染验收（HTML 徽章与 `[!NOTE]` 以 GitHub 渲染为准）。
- 用户可见：README 首屏能直接看到「是什么、看什么、怎么装」，功能按「读 / 问 / 管 / 记」重排，更新记录只留链接。
- CHANGELOG 草稿：（文档改动，不进 CHANGELOG）

### 2026-12-03 23:4x 修订（用户：「这是 1.7.2」）

- **版本口径**：README 的版本指针 v1.7.1 → **v1.7.2**；开头 `[!NOTE]` 拆成两段——v1.7.1 修首装交互，v1.7.2 重做阅读器顶栏 / 番茄钟 / 右栏。`CHANGELOG.md` 与 `package.json` 仍是 1.7.1，留给发布步骤（按 AGENTS 由 ci 升号并从本文件合出 v1.7.2 一节）。
- **排版引擎口径纠错**：v1.7.1 起 `auto` = Typst 优先、没有才回退 LaTeX（`src/host/engine.js` 的 `resolveArticleTypeset`），旧 README 仍写「LaTeX 优先」，`问` 章节的长文 / 带图 PDF 一条与 FAQ 一条都改了；翻译与叠加始终优先 Typst 这一点不变。
- **补 1.7.2 的用户可见变化**（均出自本批次已提交单元，非新增声明）：
  - 阅读器：顶栏收成一行、工具收进 ⌄ 分栏、Esc 只关一层、去掉右上「关闭预览」（RD1–RD4）。
  - 右栏「跳到会话」列出本章全部对话，新建留在同一菜单（SJ1）。
  - `pdf_page` 720px 低清档，约定先低清定位再取高清页（PG1）。
  - 番茄钟同一页停留 10 / 20 / 30 分钟提醒 + 语录独立窗（CLK1 / CM1 / MS1）。
  - 右栏里放着本章 PDF 就算阅读，自家预览与 DSH 自带预览都算（RP1）。
  - 译文 / 叠加落 `<分片>/<书>/_产出/`，旧位置仍可读（DV1）。
- **安装与分发.md**：平台行改为「Windows 10 / 11 (x64) 已适配并测试；macOS / Linux 未适配」（用户 23:3x 批准）。
- 验证：`readme_lint.py` → OK（0 error / 0 warning）；README 相对链接 10/10；`git diff --check` → 0。

### 2026-12-03 23:5x 文案重写（用户：朋友看不懂简介，要讲清「能做什么」）

- 用户给的定位：**核心 = PDF 阅读 + 阅读时提问（提示词已预设）**；书库 / 导入 / 拆分是**第一步**；番茄钟、热力图是**纯外接**。还说清了价值：不用截图问 AI、不受会话与产物管理钳制、按章共用前缀省钱、概念画像减少答非所问与过度延伸。
- README：
  - 一句话改成「一边读 PDF，一边就着这一章问 AI——提示词按用途预设，上下文自己带上，不用截图、不用复制粘贴」；pitch 改成「工具太碎 → 同一页」的具体对比。
  - 新的 `## 它能做什么` 分三层（核心 / 第一步 / 可选外接），再用 5 条写清省掉的事（截图、上下文、会话与产物、按章成本、画像）。
  - `## 管…` → `## 先把书放进来：书库、导入与拆分`；`## 记…` → `## 可选外接：番茄钟、感悟与热力图`（并写明来自 `dsh-study-clock`，不装不影响阅读与提问）。
  - 问的开头补一个具体例子（读到第 3 页卡住，右栏新建答疑直接问）；画像补「按书累计，跨章不重讲」。
  - 环境段写明「两条路二选一」「工具包自带 Python，装完不用碰本机 Python」「唯一需要外网手下的是 TeX Live」；FAQ 加「一定要装本机 Python 吗？」。
  - 删掉路线图式的「长期方向」段和「四件事各自闭环/骨架/完整链路」这类空话。
- 环境页文案（纯字符串值，无新键）：`envOff` 改「未安装（可选）」、`envPython` 加「（可选）」、`envPromptDownloadPython` 改「自己装 Python」、`envPipInstall` 加「可选」、`envPipHint` 改成「已有 Python 才走这条；没有就装下面的阅读工具包」、引导页 Python 行说明工具包已含 Python。
- 市场简介：`package.json` 的 `description` 与 `awesome-dsh-plugin/data/plugins/minggemofashi__dsh-pdf-workbench.yml` 的 zh / en 重写为「读 + 问 + 预设 + 上下文 + 产物」的说法（yml 在工作区另一个目录、不是 git 仓库，需用户自行提 PR）。
- 验证：`readme_lint.py` → 0/0；README 相对链接 10/10；`build-client` → **1655.7 KB**、`client-build` 16 条 0；`test/*.mjs` **41 个文件 0 失败**；`arch-snapshot` 0（键未变：110 / 2 / 1384 / 1382 / 50 / 95）；`check-keys` / `check-deps` / `host-test` 0。
- 风险 / 未覆盖：环境页的「三个安装按钮」布局没动（只改了文案），下一步可把「本机 Python」收进折叠区；真机未验新文案长度。

## T-20261204-ES1 · 环境页改成「按顺序两步 + 高级折叠」（工作区未提交）

- 用户要求（2026-12-03 23:5x 确认方案）：新用户打开 设置 → 环境 看到一排并列按钮（装工具包 / 下载 Python / 装进本机 Python / 下载 Typst / TeX 外链），「一上来就想全点」；改成**按顺序的两步**，只让第一个缺口是主按钮，其余全部收进默认收起的「高级 / 手动安装」。另明确：**翻译模型不进环境页**（它已在 设置 → AI 模型），环境页不出现它、也不给跳转按钮。效果图见工作区 `PDF阅读插件-交接-2026-12-04-环境页两步.md` §1。
- 入口：
  - `src/client/features/env/env.js`：`EnvLights` → **`EnvSteps`**（`EnvLights` 与 `lamp` 辅助函数删除，`export` 同步换名）；`EnvGuide` 改成**两行**（阅读工具包 / 排版引擎）+ 一句「只阅读不用装」，删掉 Python / TeX / AI 模型三行，行内按钮改为「打开设置」（`onOpenSettings` 仍保留），自己 `GET /toolkit` 判断工具包是否就绪。
  - `src/client/features/settings/dialog.js`：环境分支改为 `说明句 → h(EnvSteps) → 脚注 → details.md-env-advanced`；Python 行、`PipPackagesRow`、TeX 行、`EngineRow`、`TypesetRow`、`envImpact`、「重新打开环境清单」全部进折叠区；`ToolkitRow` 不再出现在环境页（它的内容就是第 ① 步）；`aiCatalog` 只在 AI 页签加载，`resolvedAiModel` 不再用于环境页。
  - `src/client/app/theme.js`：新增 `.md-env-steps / -step / -no / -done / -main / -title / -tag / -text / -progress / -note / -error` 与 `.md-details.md-manual.md-env-advanced`；删除 `.md-env-lights` / `.md-env-lamp*` / `.md-env-dot`（无引用）；顺手给 `.md-typeset-options` 选中态补 `--dsw-*` 回退（同一块界面，原规则在宿主 Modal 里解析不出 `--pdf-accent`）。
  - `src/client/shared/locale.js`：新增 zh/en 各 12 键（`envStepsHint` / `envStepToolkit{,Tag,Body}` / `envStepEngine{,Tag,Body}` / `envStepDone` / `envStepInstalling` / `envStepsFoot` / `envAdvanced` / `envGuideReadFree`），并把 `envGuideIntro` 改为「这两项…点按钮去 设置 → 环境 装」。
  - `src/client/app/panes/dialogs.js`：首次引导的 `missingIds` 去掉 `model`（环境清单不再谈模型，只有排版引擎会触发提示）；不再给 `EnvGuide` 传 `modelOk` / `modelLabel`。
  - `test/env-steps.test.mjs`（新）：37 条静态断言——只有两步、主按钮判定、折叠区内容、环境页不出现模型相关键、旧灯类名与 `EnvLights` 已清、样式带回退、中英键成对。
- 原因：环境页原来把「一次装好 63 MB」和「本机 Python / pip / TeX 外链」平铺成五个同级按钮，没有先后关系，新用户只能靠猜；而真正要按顺序做的是「先工具包、再引擎」。
- 契约：
  - locale **只增键 + 改 1 个值**（`envGuideIntro`），键结构不变；`arch-snapshot.mjs --write` 后 zh 1384 → **1396**、en 1382 → **1394**（其余路由 110 / 前缀 2 / localStorage 50 / endpoints 95 零 diff）。
  - 路由、`/pdfdesk/*`、存储键、事件名、`paneProps` 表面、`SettingsDialog` props、`package.json` 均未改；工具条按钮集合不变。
  - 未删除旧文案键（`envLamp*` / `envGuideWhyPython` / `envGuideWhyTex` / `envGuideWhyModel` / `envNeedTranslateModel`）：locale 键结构属受保护契约，删除要单独确认；它们现在无人引用，是死字符串。
- 验证（全部在仓库根 / 上一级工作区执行）：
  - `node --check`：`env.js` / `dialog.js` / `theme.js` / `locale.js` / `panes/dialogs.js` / `client.js` → 全 0。
  - `node scripts/build-client.mjs --out client.js` → 0（**1659.4 KB**）；`node test/client-build.test.mjs` → 16 条 0。
  - `node test/*.mjs` → **42 个文件全 0**（新增 `env-steps` 37 条）；其中 `hook-bindings` 32 条、`panes-render` → `PANES RENDER OK`、`typeset-preference` 仍断言 `h(TypesetRow` 存在（折叠区里）。
  - `node scripts/arch-snapshot.mjs --write` → 0，复核 → 0；`node scripts/check-routes.mjs` → 0（19 文件 / 36 context 名）。
  - `node .dsh-scratch/check-keys.mjs` → `missing zh: none` / `missing en: none`；`check-deps.mjs`、`host-test.mjs` → 0。
  - `node scripts/build-host-ui.mjs` → **沙箱 `EPERM`（esbuild spawn）**，非本轮改动引起（只动客户端源码，未动 `src/client/host-ui-entry.js` 与 vendor CSS）；普通机器上 `npm run build:host-ui` 应照常。
- 风险 / 未覆盖：
  - **需重启 DSH 手测**（客户端不能热更）：① 清掉 `%LOCALAPPDATA%\dsh-pdf-workbench\python` 后环境页只有两步、① 是主按钮、折叠默认收起；② 点 ① 按钮变「正在安装…」+ 进度、期间不可重复点、② 仍是次级；③ 装完 ① 变 ✓ + 版本串、② 自动变主按钮，工具包装完不用重启；④ 装 Typst 后 ② 显示「已安装，重启 DSH 生效」且不再给下载按钮，重启后变 ✓ + `Typst 0.15.1 · 自动（Typst 优先）`；⑤ 只有 TeX 的机器 ② 直接 ✓（不给下载按钮）；⑥ 折叠区里 Python / pip / TeX / 引擎偏好 / 重开清单都在，改引擎提示重启；⑦ 首次引导只有两行 + 一句说明。
  - 环境页在**宿主 Modal** 里（portal 到 `.md-root` 之外），新类名的颜色都写了 `var(--pdf-x, var(--dsw-…))` 双份；真机若不显示圆点边框，先查 token 回退。
  - 排版引擎下载完成后用 `GET /engine` 的 `installed` 字段判断「装了但没重启」，`MATH_DESK_ENGINE` 强制时不再这样提示（`source === 'forced'`）。
  - 三步以上的情形（如同时缺 Python 与 pip 包）仍只在折叠区处理，本轮没有再分流；`envLamp*` 等旧键留着未清理。
  - 未做截图：沙箱禁止起浏览器 / 子进程管道（交接 §6.8），只有静态画廊可看（`.dsh-scratch/ui-env/`）。
- 用户可见：设置 → 环境 不再是一排按钮，而是「① 阅读工具包 → ② 排版引擎」两步：第一个没装好的那步是蓝色主按钮，装好的那步只留一个 ✓ 和版本号；本机 Python、PyMuPDF/Pillow、TeX Live 下载、排版引擎偏好都收进「高级 / 手动安装」，默认收起。翻译模型不再出现在环境页，去 设置 → AI 模型 选。
- **CHANGELOG 草稿**：设置 → 环境 改成按顺序两步——先装「阅读工具包」，再装「排版引擎」，只有当前该做的那一步是主按钮，装好的那步只显示 ✓ 和版本；本机 Python、pip 包、TeX Live 下载与引擎偏好收进默认收起的「高级 / 手动安装」；翻译模型的入口不再放在环境页（在 设置 → AI 模型）。

## T-20261204-DOC1 · README 写法要求固化成文档 + 两处删句（工作区未提交）

- 用户要求（2026-12-04 08:0x–08:3x，逐条口述）：
  1. 开头不再用「不是……是……」先抛结论，直接写具体动作，像真实使用场景；
  2. 「会话一开始就知道」→「新建会话自动带上」，去拟人、说清机制；
  3. 「提示词」→「提问模板」；
  4. 「进门的第一步」「另装的可选件」「工具太碎」这类比喻与内部说法换成功能描述；
  5. 一句塞多个分号的拆成「痛点 / 页面能力 / 模块边界」三段（给了样稿）；
  6. 新增「理想形态」段：只留本插件认真读专业书、笔记交给别的软件；读小说名著要尽量和其它阅读器一样好，AI 非必须；
  7. 删「预期结果：翻页、划一笔……」（太啰嗦）、删「分两件事说清楚：」；
  8. 「要装 Python 吗」太啰嗦：强调不是必须要本机 Python 3 与 TeX Live，而是可选；必须的是阅读工具包与 Typst；详细展开一律加「注」；
  9. 零依赖那段不能说「框选问 AI」——框选没有环境给不到模型；
  10. 常见问题完全没有帮到人，大修。
- 改动（本轮实际落盘的）：
  - 新增 `docs/copy/readme-rules.md`：R1–R19 强制条款（开头三段、理想形态段、术语替换、句子与段落「含 R12 主文只写必须/可选、细节进注」、骨架、代码口径）、执行与验收、用户样稿、「现存待改清单」，以及 **§8.1 事实口径表**（阅读零依赖 vs 取正文/截页/框选全要本机 Python 工具、书 id 修复范围、迁移包不能当唯一备份）。
  - `README.md`：
    - 删「**预期结果**：…」「分两件事说清楚：」两行；
    - 「书库目录长这样」下方那句「改名会破坏书库与索引」按 v1.7.0 能力改写：书文件夹改名可用 设置 → 数据 →「书 id 修复」接回书架 / 上次位置 / 会话链接（认不准只报告、改前备份），`索引.json` 旧条目被忽略、书名章名退回按文件名推导；其余目录仍是插件数据、不要改名；
    - 「要装 Python 吗」整节重写：结论句「不用 + 必须只有阅读工具包与 Typst + 本机 Python / TeX Live 属可选」，删掉两条路表格与「第一/第二条路」两段，细节收进两个 `注：`；「不想要一键安装」那段删除（AGPL 说明已在 `安装与分发.md` 与「许可与致谢」）；
    - **事实更正**：`只阅读、批注、提问什么都不用装` → `读、标注、白纸` 不用装，新增一条「让模型看到书里的内容（取正文、截某页、框选一块）要装阅读工具包」；环境表里「阅读本身」的零依赖清单去掉「提问」；「零依赖首跑」删掉「框选问 AI」，改成能加书库 / 打开 / 翻页 / 标注 / 白纸 / 封面 + 拆分回退 pdf.js；
    - 「常见问题」整节重写：13 条偏定位/解释的问答 → 12 条排障向（侧栏没面板、要不要本机 Python、按钮灰、框选看不到、耗时、排版不对、缩略图慢、改名掉书、换机备份、OCR、Mac/Linux、云端），每条一句结论 + 一个可点的入口。
  - 事实核对依据：框选走 `POST /pdfdesk/question-crop` → `routes/context.js` 的 `renderQuestionCrop` → `tools/crop_question.py`（`features/reader/side.js` 的 `announceQuestionImage` 失败会被 catch 吞掉，模型只剩书名/章名/页码）；取正文与取页同样走 `text-tool.js` / `page-tool.js` 的 Python 工具；书 id 修复见 `src/host/book-ids.js`（`STORE_FILES` = shelves/state/links/pending，`SIDECAR_DIRS` = 产物 + `.pdfdesk/{questions,bookmarks,attachments,cache}`，备份到 `<dataDir>/backup/book-ids-<时间戳>`），路由 `GET/POST /pdfdesk/book-ids(/repair)`，入口在 `settings/dialog.js`。
- 第二轮（用户在同一会话点名「先改开头三段，然后改它能做什么」，已落盘）：
  - **开头三段 + 理想形态段**：先按「痛点 / 页面能力 / 模块边界 / 理想形态」四段试写，用户随后指示「开头我已经给过示例，用示例就行」——最终**逐句采用用户样稿**，只补中英文空格、把「用的顺手」改成「用得顺手」；副标题的「提示词」同步改为「提问模板」，「进门的第一步」「另装的可选件」随样稿消失。
  - **`它能做什么` 去重**：删掉「三件事，主次不同：」和「核心具体省掉了这些事」两层报幕；原来三条定位（核心 / 第一步 / 可选外接）已被开头段说完，只留五条具体动作——框选一块就能问、不用自己搬上下文、不用管会话和产物、一章只读一次、回答从画像起步，并按 R8 拆句、删掉「不只看到页码」「少答非所问、少过度延伸」这类补语。
- 第三轮（用户：「收掉」）：
  - `## 问：模型知道你在读哪一页` → `## 问：新建会话自动带上书名、章节和页码`；`### 会话自带上下文` → `### 新建会话带上的上下文`；「新建会话时自动知道」→「自动带上」；引导句「——它已经知道你在哪本书、哪一章、第几页」→「——书名、章名、页码已经在这个会话里」。
  - `设置 → 环境` 那一行按两步改写：`① 阅读工具包 → ② 排版引擎`，「PDF 排版引擎」（自动 / LaTeX / Typst）与本机 Python、pip 包、TeX Live 都在「高级 / 手动安装」折叠区；装工具包不用重启，装 Typst 或改引擎要重启。
  - 至此 `readme-rules.md` §8 待改清单清空，只留两处 R7 例外（引用设置项名「风格提示词」）。
- 第四轮（2026-12-04 08:4x，市场简介）：
  - `locale/zh.json` 的 `meta.description` 换成**用户改定稿**（读专业书 → 记书名章节页码再截图；本插件把 PDF / 批注 / 提问 / 产物放一处，新建会话自动带上书名、章节和页码，提问模板四类，长文与配图变本章 PDF；阅读与批注零依赖，设置页装「阅读工具包」（约 63 MB）与「Typst」（约 21 MB）即全部可用；番茄钟与热力图可选）。只修了错别字与写法：`Tpyst`→`Typst`、`63M`→`约 63 MB`、括号改全角、`AI` 前后补空格。
  - `locale/en.json` 的 `meta.description` 按同一结构重写成英文（289→235 字 / 832→724 chars）；`package.json` 的 `description` 去掉 `preset prompts`，改成「每章会话自带书名、章节和页码 + 四类提问模板 + 答案落本章 PDF + 阅读零依赖」。
  - 契约：只改字符串值，`meta` 键结构与 `detail` 指针不变；`arch-snapshot` 零 diff（110 / 2 / 1396 / 1394 / 50 / 95）。
  - 未改：`meta.title`（仍是「PDF 阅读 · 随时问答」/「PDF reading · ask as you read」）；社区列表 yml 在仓库外，替换文本已交给用户自己提 PR。
- 验证：`node -e` 校验两个 locale JSON 与 `package.json` 均可解析；`node scripts/arch-snapshot.mjs` → 0；`node test/*.mjs` → **42 个文件全 0**（纯字符串值改动）。
- 用户可见：插件市场条目与 npm 描述换成新文案。
- **CHANGELOG 草稿**：无用户可见功能变化（市场描述文案更新）。
