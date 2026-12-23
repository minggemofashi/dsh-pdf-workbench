# 功能卡 · 设置、快捷键、主题/外壳、环境与可选外接

- **状态**：2026-12-23 H94 后；当前设置页 9 个页签（`docs/TESTING.md` 的 4 页签等内容已过时，以源码/测试为准）。
- **先看入口**：[功能实现路径](../feature-paths.md)；相关事故：[CB-17](../cases/CB-17-theme-dom-and-layout-scope.md) / [CB-20](../cases/CB-20-release-build-contract-drift.md)

## 1. 设置页签（`features/settings/tabs.js::SETTINGS_TABS`）

固定顺序：`reading / library / clock / keys / env / addons / data / ai / about`；默认 `reading`。未安装/未启用 `study-clock` 时 `clock` 隐藏；未知状态仍保留。设置页是客户端弹窗 `features/settings/dialog.js::SettingsDialog`。**旧 AI「思考模式 / 风格提示词 / 其它 AI 调用」已删除**（若只是删 UI 不清 prefs/seed，会留下无效设置；T-20261214-129 教训）。

| 页签 | 当前内容（用户可见） | 关键文件/键（改前核对 `storage-keys.js`） |
| --- | --- | --- |
| 阅读 | 输出默认（chat/html/both）、页面位图缓存 2–8（默认 5）、反色模式、顶部工具栏自动收起、手绘强度/手写字体、思维导图样式（聚焦/轨道）等 | `features/settings/prefs.js`、`features/settings/*`, `shared/storage-keys.js`；`pdfdesk:output`, `pdfdesk:page-cache-limit`, `pdfdesk:paper-mode`, `pdfdesk:chrome-auto-hide`, `pdfdesk:ink-*`, `pdfdesk:mindmap-style` |
| 书库 | 热力图显示、隐藏书入口、热力图配色/6 档 emoji 等 | `pdfdesk:shelfHeatmap`, `showHidden`, `heatmap-style:<lib>` 等本机偏好 |
| 番茄钟（可选） | 专注/休息间隔、提示音/音效、提醒语录编辑、摘要 | `packages/study-clock` 独立插件；不装则隐藏本页签 |
| 快捷键 | 18 个动作（阅读/滚动/缩放/模式/跳页/各工具/提问跳转/关阅读器），录制/清除/恢复默认/全部清空；Esc 取消录制 | `prefs.js::SHORTCUT_ACTIONS`, `readShortcutBindings`, `shortcutActionOf`; `pdfdesk:shortcuts` `{version:1,bindings}`；捕获阶段处理，输入框/编辑器/浮层优先；重复键无冲突提示、先匹配生效（设计局限） |
| 环境 | 顺序：① 阅读工具包（便携 Python + PyMuPDF/Pillow，约 63MB，不用重启）→② 排版引擎（Typst 默认，TeX Live 回退；改引擎需重启）；高级/诊断含本机 Python/pip/TeX、PDF 排版引擎、笔压测试 | `features/env/**`, `routes/env*.js`, `tools/`；无工具包也能看 HTML/标注，读正文/拆分缩略图/翻译/生成笔记才需要。WindowsApps Python 假就绪是历史坑（CB-20） |
| 附属功能 | 安装/启用状态提示：`study-clock`、数学配图；已安装但停用提示去 DSH 插件页启用；感悟开关 | 不安装不影响核心阅读/答疑/笔记；装了 math-figure 才多「绘图」模型行 |
| 数据 | 数据位置/占用、清理、重复 PDF 报告、三种包与打包记录、导入向导、书 id 修复、回收站、清缓存、通用会话附件库根 | `routes/backup.js`/`imports.js`/`book-ids.js`、`general-store`；只读数据位置不可改库根；三套包区别见 [书库与备份](library-import-backup.md) |
| AI 模型 | 当前 DSH 默认；翻译/阅读器会话模型选择（follow/pinned）；数学配图启用时「绘图」行；隔离自检（只核对默认不变，不发提问）；章节 OCR 凭据与计费说明 | `shared/model-choice`/`features/settings/ai-*`；模型选择通过 DSH 官方 config/preset；旧会话档位解析保留但旧 AI 设置不复活 |
| 关于 | 版本、GitHub、反馈、更新检查、插件说明、版权 | `features/settings/about*.js`、`shared/feedback.js`、更新检查走 Host 代理；`window.open` 由 Electron 主窗交系统浏览器 |

## 2. 主题、反色、自动收起与外壳

- **DSH 主题**：`shared/theme.js` `useThemeDark()` 优先 `ctx.get('theme').getTheme().active.colorScheme`，否则 `body[data-ds-dark-theme]`/`html[data-ds-theme-source]` 回退；`theme/change` + MutationObserver 订阅。`src/client/app/theme.js` 的 `.md-root` 是插件样式范围；只把 `--pdf-*` 等映射到 DSH `--dsw-alias-*`，别在共享 `.md-*` 规则硬编码白/黑或污染其它界面。
- **反色阅读**：按钮三态 `auto → on → off → auto`（`pdfdesk:paper-mode=auto|on|off`，缺省 auto），只反转纸面/近灰像素、保留彩色插图色相；不会把 UI/设置/打印一起变白。旧两态实现会静默覆盖 auto（CB-17）。
- **顶部工具栏自动收起**：`chrome-autohide.js`（不是 `reader/chrome.js`）；`pdfdesk:chrome-auto-hide='0'` 才关（缺省开）；向下滚标题/标签/工具条成组收起。**H89 起主栏与左右分栏同一规则**：折叠后只有当前滚动区的真实上滑到逻辑顶部（主栏/分栏 PDF 走滚轮；iframe 内滚动/触屏由 `pdfdesk-inner-scroll` 上报；连续模式扣页首 pad；iframe top<=4）或白纸滚轮上滑才展开；轻微上滑、程序滚动、滚动条拖拽、布局补偿都不召回（`recallHold` 固定已收起状态）。分栏仍要求两栏都离开顶部才收起；顶部 26px 热区/DSH 原生标题栏/打开菜单仍强制召回，移开 600ms 缓冲；拖中缝不召回。`onWheel` 忽略 Ctrl/Meta/Shift，只认 tracked region/blank（mark 工具 capture 层映射到同 host stage）；程序滚动经 `scroll-intent.js` 标记（160ms），`lastWheelDirection` 让拖滚动条/反向滚动不能借用 300ms 窗口；标签行只横向滚动（`overflow-y:hidden`）。Chromium iframe 内滚动不冒泡到父页，用 `pdfdesk-inner-scroll` 专门消息；顶部召回意图单独上报。H87：正常态顶栏行补 `min-height: 0`，`data-chrome-collapsed` 的切换延到下一 rAF，避免悬停展开首帧整屏闪；无头 Edge 夹具首帧纸面偏差 ~83px→~1.3px，`maxTimerDeviation` 0.4375px。H92 复测连续缩放仍跳/抖后，另修三处（分栏 `jump` 返回值、`.md-reader-stage` `overflow-anchor:none`、主栏 Fit pad+scale 双补偿；`zoom-gesture` 87），见 [CB-60](../cases/CB-60-continuous-zoom-jump-and-fit-double-compensation.md)；自动收起本身规则未回退。规则见 CB-17/CB-35/CB-54/[CB-56](../cases/CB-56-main-autohide-and-zoom-flash.md)。
- **工作区外壳**：`features/workspace/{layout,tabs,split,html-view,addon-registry,address-bridge}.js`；各舞台规则见 [阅读器与工作台](reading-workspace.md)。PDF 右栏工具条只在 PDF 舞台显示；反色/自动隐藏/舞台数据属性与浮层处理不要互相越界。
- **文件打开/外部链接**：GitHub/反馈等 http(s) 链接用 `<a target=_blank>` 由 Electron `setWindowOpenHandler` 交系统浏览器；**不要拿 target=_blank 做应用内功能弹窗**（见 CB-05）。内部 iframe 下载需要 sandbox `allow-downloads`；文件下载/导出见各功能卡。

## 3. 环境、模型与可选外接

- **阅读工具包**：便携 Python + PyMuPDF + Pillow；用于读正文/缩略图/整章翻译/笔记生成/导出打印版 PDF/OCR 相关流程。`src/runtime/python` 等路径与设置页状态由 `routes/env` 暴露。**不是阅读/看 HTML 的前置**。
- **拆书 `工具\py.cmd` 不能再跟随 DSH 内置 Python**：DSH 升级会整目录替换 `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python`，装进去的 PyMuPDF 会丢；本机曾因此 doctor 报 MISS 而插件阅读工具包明明已就绪（[CB-41](../cases/CB-41-split-doctor-runtime-and-workspace-scope.md)）。`src/host/toolkit.js::TOOLKIT_WRAPPERS` 在每次开拆书会话的 `toolkit/install` 时按用户环境生成 `py.cmd`/`node.cmd`，优先 `MATH_DESK_PYTHON`，其次 `%LOCALAPPDATA%\dsh-pdf-workbench\python\python.exe`，再到 DSH runtime / PATH fallback；发布包不再依赖开发机上被忽略且写死用户名的两个 `.cmd`。固定路径的旧 wrapper 只当本机遗留，不要重新提交。**H62 更正**：不要再为拆书额外登记工作区来“扩权”；DSH 的 `workspace-write` 只认当前会话根，Windows 子进程不读取 `additionalWritableRoots`，新工作区条目更不能扩大已有会话（[CB-42](../cases/CB-42-split-workspace-boundary-and-shadowed-function.md)）。**H63**：拆书专用 `pdfdesk_split`（`src/host/split-tool.js`）在 Host 执行 `book_intake.py`，所以读取工具包/写书库与 `workspace-write` 子进程无关；工具只在拆书会话可见，`--library` 与可访问路径均由当前会话书库推导。
- **Typst / TeX**：排版引擎自动（有 Typst 用 Typst）/LaTeX/Typst 可选；Typst 可由设置页下载安装（`~/.dsh` toolkit 标记），TeX Live 可选回退；分块翻译修复（v2.1.1）在 Typst 生成上踩过空底数上下标、字体 fallback 等（CB-12）。
- **AI 模型选择**：`features/chat/pane.js` / `settings` 的 model choice；章节会话默认跟随 DSH 默认，也可固定 provider/model；翻译/阅读会话/绘图/OCR 各有入口；切换只影响后续调用，不自作主张改全局默认。**生成笔记任务、答案/吸收/locate 的静默 note-task 也要带对 `choice`**（历史上曾漏传，CB-14/CB-20 范围）。
- **OCR 确认口径（H94）**：书页标题行定位按钮旁的「全书 OCR」先做只读 `book-plan`，用户勾选章节并在弹窗确认后才 `book-start {confirm:true}`；共享前缀默认关、模型 token 另计；失败停止不自动重试、取消不自动恢复、DSH 启动只续跑 state=`running` 的剩余页；见 [翻译与 OCR](translation-ocr.md)。打开扫描章/开始需要 OCR 的会话前也先弹 `ocrConfirm` 费用确认（`sessions/create.js` → `ocr/auto-confirm.js::resolveAutoOcr` → 真实 `PrefixWaitDialog`），拒绝不扣费、只带计划 `onlyPages`、同页已确认不重复问。**残留例外**：`reader/address.js` 对原生文字层 `label-loss` 的后台自动 OCR 修复未改，仍不弹费用确认；不能表述成“所有自动 OCR 都已确认”，待用户裁决。
- **可选外接 `dsh-study-clock`**：独立 bundle，读插件报的“正在读哪本书/页”，提供番茄钟（专注/短休/长休、语录独立窗、胶囊、记录）与“每日感悟/热力图”（日记写 `<库>/.pdfdesk/journal/`；热力图/配色/emoji 设置在本机）。它自己的 `~/.dsh/study-clock/records.jsonl` 与 `<...>:settings` **不在 pdfdesk 整机备份白名单**；不要宣传随书库迁移。没装不影响阅读、提问、笔记；热力图卡片显示未开启。
- **可选外接 `dsh-math-figure`**：旧插图工作台/旧图库 + 新思维导图；必须依赖主插件与 `pdfdesk`/`tools`，不装时笔记的图库/思维导图入口不出现；旧已插入的 figure 块仍按 callout 显示。详见 [数学插图](math-figures.md) 与 [思维导图](mindmap.md)。

## 4. 关键测试/验证

- `settings-tabs.test.mjs`（25 checks：页签登记/默认/clock 分支）、`settings-cleanup.test.mjs`（21）、`shortcuts`/`split-shortcuts`（22）、`chrome-autohide`（108）、`zoom-gesture`（87）、`continuous-wheel-bounds`（7）、`paper-mode`（24）、`theme-scope`（25）、`env-steps`（UI 顺序/折叠，不测 WindowsApps 假就绪）、`model-choice`（27）、`settings` 相关路由 smoke；H94 自动确认由 `book-ocr-ui` 17 与真实无头 Edge 40/40 覆盖，`address-label-loss` 25 守住残留路径。
- 改主题/外壳：`npm.cmd run build:client` + `build:host-ui` + 真浏览器（明暗/三宽度/自动隐藏/自动收回） + `theme-scope`/`chrome-autohide`/`workspace-split`。H89 真实无头 Edge：`probe-main-recall-v2` 7/7、`probe-split-recall` 6/6、`probe-autohide-paint` maxTimerDeviation 0.4375px；旧 `probe-single-recall` 的“单栏轻上滑立即召回”断言已被新口径取代。H92 连续缩放真实数据见 [CB-60](../cases/CB-60-continuous-zoom-jump-and-fit-double-compensation.md) / 仓库外 `scratch/task13/EVIDENCE.md`（未重启 DSH，单页未单独复测）；H94 全书 OCR/自动确认真实组件+无头 Edge 40/40（`.dsh-scratch/book-ocr-ui/evidence.md`，file:// 夹具 + fetch mock，不是真实 DSH 页面）。无头 Edge 真实点击 fixture 见 `.dsh-scratch/*`（仓库外）；真实 DSH 需重启手测。
- 改设置页：注意“删除 UI 同时也清/迁移偏好/seed”的历史教训；不要留下不生效的保留 prefs；`storage-keys` 与 `arch-snapshot` 需同步。
