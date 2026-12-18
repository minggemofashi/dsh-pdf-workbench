# 更新前自检（programmer 在收到「要更新 / 发版 / 加了什么」时跑一遍）

这份清单只回答一件事：**这一轮新加的东西，用户的备份带得走吗、插件自带的环境跑得起来吗。**
它不进 CI（机器分不清「有意不备份」和「忘了备份」），由 programmer 在动手前逐条过，结论写进 `docs/changes/next.md` 的「风险」与「验证」两段。

## 1 数据面：新加的落盘位置，备份够不够

三条通路，逐条问「这个文件进不进得去」：

| 通路 | 覆盖什么 | 代码位置 |
| --- | --- | --- |
| 迁移备份（整机搬家） | 会话、`~/.dsh/pdfdesk/` 白名单（含通用会话文档、会话注册表、通用附件库）、**每个库的 `.pdfdesk/`（translation / cache 除外）**、封面、**`产物/` 下的 `.md`、`.html`、`.pdf` 与 `.html.meta.json` 生成标记**、库根 `索引.json` | `src/host/backup.js` 的 `PLUGIN_STATE_FILES` / `collectBackup` |
| 库导出（单库搬运） | `索引.json`、`.pdfdesk/`（translation 除外）、可选 `产物/` | `src/host/library-export.js` 的 `exportLibrary` |
| 不备份（有意） | 凭据、可重建缓存、教材 PDF | 见下表 |

**当前覆盖情况**（2026-12-06 核过一遍，2026-12-10 P2.4 补过一遍，2026-12-11 补 HTML/S2）：

| 数据 | 位置 | 迁移备份 | 库导出 | 备注 |
| --- | --- | --- | --- | --- |
| 标注 / 白纸 / 提问 / 概念 / 附件 / 日记 | `<库>/.pdfdesk/…` | ✓ | ✓ | translation 与 cache 除外（可重建） |
| **产物来由** `products/<书>/<章>.json` | `<库>/.pdfdesk/products/` | ✓ | ✓ | T-20261206-03 加的，随 `.pdfdesk/` 整体复制 |
| **笔记卡 / 章节地址** `notebook/<书>/<章>.json`、`source/<书>/<章>.json` | `<库>/.pdfdesk/` | ✓ | ✓ | N 系列（2026-12-11）新增；随 `.pdfdesk/` 整体复制。地址可从原文重建，笔记卡（含剪枝 tombstone）是用户成果，丢了不能重建 |
| **产物笔记 / HTML / PDF** `产物/<书>/<章>/*.md`、`*.html`、`*.pdf`、`*.html.meta.json`、`*.addresses.json` | `<库>/产物/` | ✓ | ✓（可选产物） | T-20261210-04 起进迁移包；迁移包只收 `<书>/<cNN>/` 顶层的 md / html / PDF、`.html.meta.json` 与 `.addresses.json`，图片 / office / `*.pdf.work` / `_PDF附件` / 其它 `.json` 不进 |
| **库索引** `索引.json` | `<库>/索引.json` | ✓ | ✓ | T-20261210-04 起进迁移包；扫描可重建，但会丢手改过的名字 |
| **通用会话文档 / 会话注册表** | `~/.dsh/pdfdesk/general/documents.json`、`sessions.json` | ✓ | — | T-20261218-09 补进 `PLUGIN_STATE_FILES`；对话内容/题目答案是权威数据，生成 HTML 只是可重建视图；通用数据是全局的，不属于某个书库，故库导出不含 |
| **通用附件库 / 问题 HTML 生成文件** | 当前生效的附件根（默认 `~/.dsh/pdfdesk/general/attachments/<sessionId>/`；可在设置改到任意绝对目录） | ✓ | — | T-20261218-09 起备份当前生效 root 的整目录，恢复时落到默认 `general/attachments/`；上传原件不可重建，生成 HTML 的 `.pdfdesk-question-html.json` manifest 随目录一起备份 |
| **通用附件根目录设置** | `~/.dsh/pdfdesk/general/attachment-settings.json` | ✗ | — | **有意不还原**：记录的是旧机器绝对路径；恢复的文件一律放默认 root，换机/新 root 下仍能列出，设置回落默认即可 |
| **教材 PDF** `分片/`、`整本/` | `<库>/分片/`、`<库>/整本/` | ✗ | ✗ | **有意**：版权（DEC-0014），任何包都不含 |
| 阅读位置 / 展开状态 | `state.json` | ✓ | — | 白名单 |
| 书架 / 链接 / 待办 / 压力 | `shelves.json` / `links.json` / `pending.json` / `pressure.json` | ✓ | — | 白名单 |
| **排版引擎偏好** | `typeset.json` | ✓ | — | T-20261206-11 补进白名单（此前会丢，迁移后引擎回落默认） |
| 书库列表 / 画像 | `libraries.json` / `qa-persona.md` | ✓ | — | 白名单 |
| `.pdfdesk/translation`、`.pdfdesk/cache` | `<库>/.pdfdesk/…` | ✗ | ✗ | **有意**：译文 / 渲染缓存可重建，T-20261210-04 显式跳过 |
| 最近错误 | `notices.json` | ✗ | ✗ | **有意**：不重要缓存，设置里可清 |
| API 凭据 | `deepseek.json` | ✗ | ✗ | **有意**：绝不进备份 |
| 关掉的提示记忆 | 浏览器 `localStorage: pdfdesk:note-closed:*` | ✗ | ✗ | 跟浏览器 profile 走，不跟库走 |
| 渲染图 / `_idx` 索引 / `pdfbuild` | `<库>/缓存/…` | ✗ | ✗ | 可重建 |

**每轮要做的**：新功能写盘时，先判断它属于上面哪一类；属于上表 ✓ 的，确认真的随目录/白名单走；属于「不备份」的，在 `next.md` 的「风险」里写明理由。

**通用数据（2026-12-18 补，T-20261218-09）**：迁移包会带 `plugin-state/general/documents.json`、`general/sessions.json` 和当前附件根下的全部会话附件（含生成的 `<标题>.html` 与 `.pdfdesk-question-html.json`）。`attachment-settings.json` 不进包：恢复后附件回到默认 root，避免把旧机器绝对路径带到新机器。通用会话不属于单本书库，**导出书库包不包含通用数据**；整体搬家应使用「打包数据 / 迁移包」。

**HTML 产物与 sidecar（2026-12-11 补，S2）**：

- `GET /pdfdesk/artifact-html` 是**唯一**会把 `.html` 写进 `产物/` 的入口：有 `.md` / `.markdown` 源、还没有当前版 `.html` 时懒生成，**不改原 Markdown**；同名的、没有 sidecar 的 `.html` 视为用户自己放的文件，原样返回，永不覆盖。
- 生成的页旁边写 `<stem>.html.meta.json`（`format`、`source` 的 size + mtime、`renderer` 版本、`generatedAt`）。迁移包与库导出随 `产物/` 一起带走它——**丢了它，换机后自渲染页会被当成手写文件**；sidecar 版本旧或源 `.md` 已改动时，下次打开重写一次 HTML。
- `.html.meta.json` 的扩展名是 `.json`，**不在产物可见列表里**（列表只认 `.pdf` / `.md` / `.markdown` / `.html` / office / 图片）；文件仍在磁盘上，别手删，否则生成页失去来源标记。
- 单个 HTML 产物上限 **16MB**：Markdown 源、已存在的 `.html`、新生成的页面都按这个上限拒绝（413）。
- `GET /pdfdesk/note-html?book&code&view=full|polished` **只读**：把 `notebook/<书>/<章>.json` 投影成 Markdown 再渲染，不写 notebook、也不写 HTML 文件；没有 notebook 时返回固定空态（200），页面同样 16MB 上限。

**习题地址 sidecar（2026-12-11 补，N6b-2）**：

- 习题产物旁的 `<stem>.addresses.json`（`format:1`，`book` / `code` / `source` 的 size + mtimeMs / `items:[{headingIndex,address}]`）是 HTML 题节锚点的**唯一来源**；它不改 Markdown、不改 PDF，也没有可见列表项（产物列表只认 md/pdf/html/office/图片）。
- `source` 指向写出的 `<stem>.md`。源 md 被手改过（size/mtime 不符）、sidecar 丢失或 `format` 不认识时，只是没有题节锚点，阅读与 PDF 不受影响；Host 不猜地址。
- 迁移包随 `产物/` 一起带走 `.addresses.json`（`copyArtifactSources` 白名单，大小写不敏感）；其它 `.json` 仍不进包。库导出整目录复制 `产物/`，同样会带上。

## 2 环境面：新命令的依赖，插件自带环境有没有

插件能替用户装的环境只有两样：**阅读工具包**（便携 CPython 3.12 + PyMuPDF + Pillow）与 **Typst**。poppler 与 TeX **不在其中**，只能靠用户自己装。

另有一类**零依赖**能力：Markdown 产物的 HTML 屏幕版（`artifact-html`）与本章笔记页（`note-html`）由 Host 的 `src/host/html-render.js` 自己渲染（markdown-it + KaTeX 随包、字体内嵌、无网络），**不调用 Python、Typst 或 TeX**，也不进环境门控；只有「导出打印版 PDF」才走阅读工具包 + 引擎。新增依赖文档时别把这条零依赖口径写丢。

通用会话的「问题 HTML」系统打印由 Chromium 自己渲染（`window.print()` + 打印 CSS），不调用 Python、Typst 或 TeX；打印到系统「Microsoft Print to PDF」时字形会转成矢量路径，文件偏大且无文本层，属打印机行为，不是新依赖。新增的「导出 PDF」调用本机已安装的 Microsoft Edge 或 Google Chrome 的无头 `--print-to-pdf`（Windows 10/11 自带 Edge，插件不打包浏览器；可用 `PDFDESK_CHROMIUM_PATH` 指定）；找不到浏览器时给出可读提示，不回落 Python/Typst。

| 命令 | 依赖 | 自带环境 | 现状 |
| --- | --- | --- | --- |
| `pdfkit info` / `index` | Python + pypdf 或 PyMuPDF | ✓ | 可用 |
| `pdfkit text` / `find` | `pdftotext`，**没有就用 PyMuPDF** | ✓ | 可用 |
| `pdfkit render` / `sheet` / `crop` | `pdftoppm`，**没有就用 PyMuPDF** | ✓ | 可用 |
| `pdfkit build` | **`xelatex`**（无替代）；文字检查在无 poppler 时走 PyMuPDF | ✗ | 缺 TeX 时按 04 §7/§8 停或换 Typst |
| 插件内 `pdf_page` | PyMuPDF + Pillow（`tools/pdf_thumbs.py`） | ✓ | 可用 |
| 通用问题「导出 PDF」 | Microsoft Edge 或 Google Chrome（无头 `--print-to-pdf`） | ✗（Windows 自带 Edge；可用 `PDFDESK_CHROMIUM_PATH` 指定） | 可用；找不到浏览器时给可读错误 |

2026-12-06 补的兜底：`render_page_image()` 与 `_text_with_fitz()` 在找不到 poppler 时改用 PyMuPDF（插件「阅读工具包」自带），`info/text/find/render/sheet/crop` 与 `build` 的 □ 数、页底孤儿标题检查都随之可在纯插件环境跑；`build` 仍必须有 TeX，这是唯一跨不过去的依赖。

**TeX 的定位（2026-12-06 用户确认）**：一键安装包**不装 TeX**，也不承诺装。没有 TeX 时习题/导读走 Typst 档（04 §8），整条链路可用；TeX 只把输出质量再提高一档，**不是使用前提**。`build` 的「必须有 `xelatex`」只针对 LaTeX 档，不影响「没装 TeX 也能用」这个总承诺。

**每轮要做的**：新命令/新子命令列进上表，或在脚本里给出可执行的报错（`需要 X：装法…` / `改用 Y`），不能只抛 traceback。

## 3 契约面：改动会不会让旧数据/旧客户端坏

- 存储 schema（`format` 版本、字段增删）→ 读旧文件要能降级，`test/stores.test.mjs` 跑一遍；
- 路由 / locale / localStorage 键 / 端点 → `node scripts/arch-snapshot.mjs` 必须无 diff 或显式 `--write` 并说明；
- HTML 文档面：`artifact-html` / `note-html` 的响应（`text/html`、自包含 CSP、16MB 上限）与 `<stem>.html.meta.json` 的 `format` / `source` / `renderer` 字段；改渲染器要 bump `HTML_RENDERER_VERSION`（旧 sidecar 视为过期、按需重渲），别让旧页面被错当手写文件；
- 工具入参与输出 schema → 新增参数一律可选，旧调用照常；
- 打包/快照有 diff 的，在 `next.md` 的「契约」段写清是**新增**还是**改义**。

## 4 一键自查（30 秒）

```powershell
# 环境：装了什么
where.exe xelatex pdftotext pdftoppm 2>$null
& "$根\工具\py.cmd" -c "import fitz, PIL, pypdf; print('pymupdf/pillow/pypdf ok')"

# 契约：改了吗
cd <仓库>; node scripts\arch-snapshot.mjs; node test\stores.test.mjs

# 数据：备份里到底装了什么（拿真实库跑一次导出，看 zip 里的 manifest）
#   设置 → 数据 → 导出书库数据；或看 src/host/library-export.js 的 included 字段
```
