# 功能卡 · 书库、书架、导入拆分、备份与书身份

- **状态**：2026-12-21（H65）；覆盖书页上次阅读定位、拆书预检/Host 侧拆分工具、扫描书章号 label、书身份与备份修复及平台调研。
- **先看入口**：[功能实现路径](../feature-paths.md)；事故卡 [CB-15](../cases/CB-15-book-identity-and-migrations.md) / [CB-16](../cases/CB-16-library-import-backup-gaps.md)

## 1. 用户能做什么 / 正确效果

### 书库与书架

- 多书库（最多 24 个）：`设置 → 数据` 可添加/切换/移除（移除只是忘记登记，不删磁盘）。一个书库目录含：`分片/<书id>/`、`整本/`（也兼容库根 PDF）、`产物/`、`封面/`、`.pdfdesk/`、`回收站/`、`工具/`、`索引.json`。没有书也能启动到空书库页，可加示例书《中国剩余定理》。
- 主书架 + 自定义书架（可嵌套、可拖书移动/排序、隐藏书、封面、回收站、年度热力图卡）。隐藏只记 `hidden` 列表，不动文件；回收站恢复不丢元数据。没有自动章界识别，章节由拆分工具/会话写入 `索引.json`。
- 书身份：分片书 id = `分片/` 下目录名；整本书默认 = PDF 文件名 stem。整本与同名分片同 id 时用 `assignUniqueIds` 追加短 hash（`<id>@<hash>`），分片裸 id 优先。存在 `书 id 修复`（设置→数据）与工作台内完整改名：
  - 外部改名修复读 `缓存/重命名记录/*.json` 账本，只在“旧 id 已不在、新 id 现在存在、候选唯一”时改四个 store（shelves/state/links/pending）及 `.pdfdesk/{questions,bookmarks,attachments,cache,exercises}/<旧id>`、`产物/<旧id>`；改前备份 `~/.dsh/pdfdesk/backup/book-ids-<时间>/`；**不迁 blanks/translation/concepts/notebook/source/products/cover**，旧会话标题不变——不要宣称完整改名。
  - 工作台内完整改名（`book-rename.js`）覆盖面更大：预览→备份→失败逆序回滚→写账本，覆盖批注/白纸/疑问/书签/附件/翻译/缓存/产物/习题/概念/封面/索引与 stores；仍不支持非 `_cNN` 书和 DSH 会话标题。
- 书架树规则唯一权威在 Host 的 `src/host/domain/shelf-tree.js`（`normalizedGroups/assertAcyclic/addChild/moveBooks/removeShelf/subtreeBooks/dedupeAncestorBooks`），`stores/shelves.js` 的 `sanitizeGroups()` 保存时修复父不存在/自引用/成环/链深>60；后代去重保留最深，保存前备份重复数据。客户端 `features/shelf/view.js` 只做展示/乐观更新；保存后必须采用 Host `POST /pdfdesk/shelves` 的答复。
- 书页上次阅读定位（H59，用户确认）：`BookSheet` 的标题行右侧有 32px 发丝描边内联 SVG 定位按钮；进入书页与点击按钮都把最近一次**实际打开过 PDF 的章节**滚到视野中间、聚焦章节行并短暂高亮 1.2 秒，不展开章节、不打开 PDF、不改页码。无记录禁用并提示「还没有阅读记录」，记录指向已不存在的章节则禁用并提示已不在本书中。
  - 数据：`state.json` 保持 version 4，新增可选 `lastReadByBook: Record<bookId, chapterCode>`（旧状态无该字段读成 `{}`；不改 `.pdfdesk/` 原始资料）。只有 `use-workbench.js` 的 `reader` 状态出现且 `reader.name === ''`（原章 PDF，含译本视图；旁边单独打开的生产 PDF 不算）才按 `reader.bookId` 写 `reader.code`；展开/选择章节行不算。`commit` 的局部导航必须保留该 map，`persist` 与 pagehide flush 都发送；`artifacts/panel.js` 从 bootstrap 还原；`host/book-ids.js` 的发现与重写也要迁移它的 key。无旧史可追溯，更新后首次实际打开才建立记录。
  - 定位：`diagnostics.js::BookSheet` 按 `lastReadChapter` 查章节；目标在 40 行渲染窗口之外时先扩窗再定位。自动定位只在进入/切换书页时发起，高亮计时不反复抢滚动；父层 `activeChapter` 回退只在没有 `lastReadByBook` 记录时运行，以免抢回旧章。验证：`test/book-last-read.test.mjs` 23/23、真实 React + 主题 CSS 的无头 Edge 夹具 `.dsh-scratch/book-locate/` 13/13（9/60 行，明暗，自动/手动/无记录/失效记录，不展开不打开）。

### 导入、拆分

- 导入 PDF / 包；按页拆分、每 N 页、拆分会话并行、`book_intake.py` 书签/卷册识别；整本→分片写 `索引.json`；可配置覆盖/跳过/合并；`设置 → 数据 → 导入向导`。
- 拆分面板缩略图：有阅读工具包走 Host Python 缩略图；没有时退回浏览器 pdf.js（慢但可用）；缓存按路径+大小+修改时间，暂不自动清理，可在设置→数据清可重建缓存。
- 拆书预检与工作区范围（H61/H62/H63/H64，[CB-41](../cases/CB-41-split-doctor-runtime-and-workspace-scope.md) / [CB-42](../cases/CB-42-split-workspace-boundary-and-shadowed-function.md)）：`tools/book_intake.py::doctor` 只探**当前书库自己会写**的 `分片\`、`整本\`、`缓存\`；旧 `书库\` 只供 `whole_candidates`/`whole_from_manifest` 查整本来源，是只读参考，不探写、不要求把它的整个父目录加进工作区。写权限 row 的 `detail` 永远是可整段复制的真实路径；`linked`/`via`/`error` 分开。`TOOLKIT_WRAPPERS` 每个用户生成自身 `py.cmd`/`node.cmd`，优先插件持久阅读工具包，不让 DSH runtime 升级清掉 PyMuPDF。**H62 更正**：DSH 的 `workspace-write` 只认当前会话工作区根（Windows 子进程也不吃 `additionalWritableRoots`）；给另一个目录新登记工作区不会扩大已有拆书会话的权限，已撤销该做法。`pending_whole_books` 由原第二个 `whole_candidates` 重命名而来，避免覆盖三参数 `whole_candidates` 导致 `--plan`/单本 `--json` TypeError（CB-42）。**H63 解决**：拆书会话的 `book_intake.py` 调用改走模型工具 `pdfdesk_split`（`src/host/split-tool.js`，只在拆书会话可见），由 Host 进程执行并自动传当前 `--library`；输入路径只允许当前库目录/分片真实目录，`--library` 不可覆盖，输出保留 exitCode/截断标记。不再需要新建工作区、搬目录或切完全权限；会话系统工具继续读资源，写操作由当前库授权的 Host 工具完成。`tools/split-role.md` 与客户端拆书首条 prompt（中/英 locale 值）已改用工具，`index.js` 注册 `pdfdesk_split`（`TOOLS` 契约冻结列表同步）。**H64 串库复审**：相对路径校验后以 canonical 绝对路径传子进程，且 child cwd=当前会话库；不取全局 active library，按当前 session cwd 与登记库的 canonical exact match；其他已登记库、嵌套/共享目录、多登记匹配 fail closed；并发两库测试通过。`split-tool.test` 19/19。
- 拆书 map 标签与章号（H65，[CB-43](../cases/CB-43-split-map-label-drops-chapter-ordinal.md)）：自动书签路径早由 `chapter_label()` 保留 `第X章`，但扫描图 `--map` 分支原样写 label，且 `split-role.md` 曾明确要求不带前缀，导致最近两本扫描书的 map/章表/文件名全部丢“第一章…第七章”。已把角色卡改为**原书有章号必须写进 label**（后记/参考书目等无章号原样），`book_intake.py` 的 map label 统一走 `chapter_label()`（接受 `第X章_` 幂等分隔）。按对照图核实并纠正了 `概率论习题集`、`马克思主义基本原理【数字版】` 两本的 map、章表和磁盘 PDF 文件名，备份 map 并留有重命名记录；`split-toolkit` 14/14。不能按 code 自动补章号，避免把“后记 c08”误写成第八章；扫描图语义仍靠模型正确读图。
- 拆分后书归属当前书架/整本所在书架；拆分成功回当前书架；重复 PDF 报告、导入记录、回收站、清缓存等在设置→数据。
- **当前限制/冲突**：DEC-0014 写“拒绝 `.lnk`”，但 `src/host/imports.js` 实际会解析 `.lnk` 并复制目标本地 PDF（当前缺少专属导入安全测试）；单库导出/导入向导不能跟随自定义 `artifactDir/coverDir/indexPath`、不能完整恢复封面/全部笔记/来源/产物；换机请用整机迁移包并自留书籍 PDF 和原件。这些差异要写进用户告知，不能当已修复。

### 备份、迁移、导出（三套通道）

| 通道 | 包含 | 不包含 / 限制 |
| --- | --- | --- |
| 整机迁移包（最广） | 会话、笔记、`产物/` 的 md/html/pdf 与索引、通用会话问题/答案/附件、书库元数据/来源等（按白名单） | **不含教材 PDF**（分片/整本）；不含 API Key/凭据；迁移后通用会话附件落默认根，不还原旧机器自定义根；运行中任务/日志不在；不是全盘镜像 |
| 单书库导出/导入向导 | 某书库的部分数据（annotations/questions/attachments 等）、可带产物 | **不完整**：不跟随自定义产物/封面/索引路径，不能完整恢复封面/笔记/来源/产物；当前 `.pdfdesk` 导出只排除 translation，仍会包含 cache；不要当唯一备份 |
| PDF 包 | PDF 文件集合 | 数据/笔记/批注不会因此单独恢复；用于 PDF 搬迁/教材打包 |

- 数据位置固定：书库数据在 `<库>/.pdfdesk/`，插件全局状态在 `~/.dsh/pdfdesk/`；写文件统一原子临时+rename；备份先校验 manifest/校验和再导入，避免半写。`backup.js` 白名单需随新数据域更新；当前调研提示旧 `.solutions.json` 未必在整机白名单，重要旧解答请保留原文件并检查测试/实现。
- 关键文件：`src/host/libraries.js` `LibrariesStore`、`src/host/routes/{bootstrap,covers,imports,backup}.js`、`src/host/imports.js`、`src/host/book-ids.js`、`src/host/book-rename.js`、`src/host/domain/shelf-tree.js`、`src/host/stores/{shelves,state,links,pending,...}.js`、`src/client/features/shelf/**`、`features/settings/data-*.js`（以实际文件为准）。
- 测试：`test/shelf-tree.test.mjs` 68、`stores.test.mjs` 139、`migration-backup.test.mjs` 55、`general-backup.test.mjs` 15、`book-ids.test.mjs`、`book-match.test.mjs` 10、`chapter-index.test.mjs` 18、`shelf-actions`, `shelf-tree` 等；数据迁移/备份改动跑 `docs/PREFLIGHT.md` 清单。

## 2. 历史坑（详见事故卡）

- 删除 `拓扑学白皮书` 误把同前缀 `拓扑学` 移回收站 → 精确/分隔符边界/唯一候选匹配（CB-16）。
- 整机迁移把 `libraries.list()` 的 `{items,activeId}` 当数组导致整个书库数据漏包 → 表单形状与真实返回一致 + `migration-backup` 回归（CB-16）。
- 整本与同名分片同 id 导致 `shortHash(undefined)` 崩 → `assignUniqueIds` 唯一 id（CB-15）。
- 书 id 改动/迁移漏更新某 store/目录；新书 id 命名、旧数据兼容 → 先列身份/路径表（CB-15）。
- 单库导出不完整、通用会话附件/文档漏迁移、备份白名单漏 sidecar → 改数据面先看 `PREFLIGHT.md`，不要按“目录存在”想当然。

## 3. 如何安全修改

1. 先确定改的是“书身份/目录/存储形状”还是“纯 UI 展示”；前者是高风险，必须先出计划并得到用户确认。
2. 改目录/ID 的每一处引用列出：shelves/state/links/pending、annotations、questions、bookmarks、attachments、cache、exercises、translation、concepts、notebook、source、products、cover、blank、session title……能迁的列、明确不能迁的。
3. 为旧数据加可读兼容/只读回退（旧 localStorage、旧 schema、旧 sidecar），不要静默清空或用新格式重写旧文件。
4. 至少跑：存储/树/备份相关测试 + `arch-snapshot` + `check-routes`；涉及写盘用临时库端到端并核对文件字节/清单。
