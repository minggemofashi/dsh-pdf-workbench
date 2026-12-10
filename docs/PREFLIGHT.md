# 更新前自检（programmer 在收到「要更新 / 发版 / 加了什么」时跑一遍）

这份清单只回答一件事：**这一轮新加的东西，用户的备份带得走吗、插件自带的环境跑得起来吗。**
它不进 CI（机器分不清「有意不备份」和「忘了备份」），由 programmer 在动手前逐条过，结论写进 `docs/changes/next.md` 的「风险」与「验证」两段。

## 1 数据面：新加的落盘位置，备份够不够

三条通路，逐条问「这个文件进不进得去」：

| 通路 | 覆盖什么 | 代码位置 |
| --- | --- | --- |
| 迁移备份（整机搬家） | 会话、`~/.dsh/pdfdesk/` 白名单、**每个库的 `.pdfdesk/`（translation / cache 除外）**、封面、**`产物/` 下的 `.md` 与 `.pdf`**、库根 `索引.json` | `src/host/backup.js` 的 `PLUGIN_STATE_FILES` / `collectBackup` |
| 库导出（单库搬运） | `索引.json`、`.pdfdesk/`（translation 除外）、可选 `产物/` | `src/host/library-export.js` 的 `exportLibrary` |
| 不备份（有意） | 凭据、可重建缓存、教材 PDF | 见下表 |

**当前覆盖情况**（2026-12-06 核过一遍，2026-12-10 P2.4 补过一遍）：

| 数据 | 位置 | 迁移备份 | 库导出 | 备注 |
| --- | --- | --- | --- | --- |
| 标注 / 白纸 / 提问 / 概念 / 附件 / 日记 | `<库>/.pdfdesk/…` | ✓ | ✓ | translation 与 cache 除外（可重建） |
| **产物来由** `products/<书>/<章>.json` | `<库>/.pdfdesk/products/` | ✓ | ✓ | T-20261206-03 加的，随 `.pdfdesk/` 整体复制 |
| **产物笔记 / PDF** `产物/<书>/<章>/*.md`、`*.pdf` | `<库>/产物/` | ✓ | ✓（可选产物） | T-20261210-04 起进迁移包；迁移包只收 `<书>/<cNN>/` 顶层的 md+PDF，图片 / office / `*.pdf.work` / `_PDF附件` 不进 |
| **库索引** `索引.json` | `<库>/索引.json` | ✓ | ✓ | T-20261210-04 起进迁移包；扫描可重建，但会丢手改过的名字 |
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

**每轮要做的**：新功能写盘时，先判断它属于上面哪一类；属于前四行的，确认真的随目录/白名单走；属于「不备份」的，在 `next.md` 的「风险」里写明理由。

## 2 环境面：新命令的依赖，插件自带环境有没有

插件能替用户装的环境只有两样：**阅读工具包**（便携 CPython 3.12 + PyMuPDF + Pillow）与 **Typst**。poppler 与 TeX **不在其中**，只能靠用户自己装。

| 命令 | 依赖 | 自带环境 | 现状 |
| --- | --- | --- | --- |
| `pdfkit info` / `index` | Python + pypdf 或 PyMuPDF | ✓ | 可用 |
| `pdfkit text` / `find` | `pdftotext`，**没有就用 PyMuPDF** | ✓ | 可用 |
| `pdfkit render` / `sheet` / `crop` | `pdftoppm`，**没有就用 PyMuPDF** | ✓ | 可用 |
| `pdfkit build` | **`xelatex`**（无替代）；文字检查在无 poppler 时走 PyMuPDF | ✗ | 缺 TeX 时按 04 §7/§8 停或换 Typst |
| 插件内 `pdf_page` | PyMuPDF + Pillow（`tools/pdf_thumbs.py`） | ✓ | 可用 |

2026-12-06 补的兜底：`render_page_image()` 与 `_text_with_fitz()` 在找不到 poppler 时改用 PyMuPDF（插件「阅读工具包」自带），`info/text/find/render/sheet/crop` 与 `build` 的 □ 数、页底孤儿标题检查都随之可在纯插件环境跑；`build` 仍必须有 TeX，这是唯一跨不过去的依赖。

**TeX 的定位（2026-12-06 用户确认）**：一键安装包**不装 TeX**，也不承诺装。没有 TeX 时习题/导读走 Typst 档（04 §8），整条链路可用；TeX 只把输出质量再提高一档，**不是使用前提**。`build` 的「必须有 `xelatex`」只针对 LaTeX 档，不影响「没装 TeX 也能用」这个总承诺。

**每轮要做的**：新命令/新子命令列进上表，或在脚本里给出可执行的报错（`需要 X：装法…` / `改用 Y`），不能只抛 traceback。

## 3 契约面：改动会不会让旧数据/旧客户端坏

- 存储 schema（`format` 版本、字段增删）→ 读旧文件要能降级，`test/stores.test.mjs` 跑一遍；
- 路由 / locale / localStorage 键 / 端点 → `node scripts/arch-snapshot.mjs` 必须无 diff 或显式 `--write` 并说明；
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
