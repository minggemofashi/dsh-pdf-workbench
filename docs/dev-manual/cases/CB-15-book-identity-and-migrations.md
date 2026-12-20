# CB-15 · 书身份、目录与旧数据迁移

- **状态**：历史已修多轮；改存储/改名仍是高风险；关联 [书库与备份](../features/library-import-backup.md) · [架构](../features/architecture-build.md)

## 现场

- 删一本 `拓扑学白皮书`，同名前缀的 `拓扑学` 也进回收站；或恢复时认错书。
- 整本 PDF 与同名分片同时入库，出现同 id，启动/拆章在 `shortHash(undefined)` 崩。
- 改书名/章文件名/换章号后，书架看不到、上次阅读位置丢、会话关联/书签/笔记/批注找不到旧书；手工改名/工具拆分后尤其明显。
- 修复书 id 后，有些数据跟回来了、有些（白纸、译文、notebook）没跟，用户以为全部恢复。

## 根因/修复原则

1. **前缀匹配太宽**：旧删除冲突匹配只按名字前缀，`拓扑学白皮书` 与 `拓扑学` 撞；`pickBookName(names,book)` 改为精确同名优先，否则只接受分隔符边界（`_`/`-`）且候选唯一的匹配，歧义返回空、不猜（T-20261204-N7b / `0325f00`；`test/book-match.test.mjs` 10 checks）。
2. **身份不唯一**：整本身份默认 PDF stem，分片身份是目录名；同名时用 `assignUniqueIds`（`dir→title→id` 回退键短 hash，`<id>@<hash>`，分片裸 id 优先）。`chapter-index`/`shortHash` 必须处理 undefined，新导入/拆分都走统一分配（T-20261212-105 / `8ed9e78`；`chapter-index.test.mjs` 18）。不要另写“用文件名当 id”的捷径。
3. **改名/迁移覆盖面**要列全：外部改名修复只认账本 `缓存/重命名记录/*.json` 且“旧 id 已不在、新 id 在、候选唯一”，只迁四个 store + `.pdfdesk/{questions,bookmarks,attachments,cache,exercises}` + `产物/`，备份到 `backup/book-ids-<时间>/`；**不迁 blanks/translation/concepts/notebook/source/products/cover，旧会话标题不变**。工作台内 `book-rename.js` 覆盖更广（annotations/blanks/questions/bookmarks/attachments/translation/cache/products/exercises/concepts/产物/封面/索引/stores），有预览/备份/失败逆序回滚/账本；仍不支持非 `_cNN` 书和 DSH 会话标题。
4. **旧数据格式**：白纸 `format:1` 无 view 直接默认视口、坐标不重写；annotations/疑问/question `format:1`、notebook/run logs、旧 `pdfdesk:note-size/note-font/highlight-width` 只读迁移兜底；旧 localStorage 在领域首次加载时迁到 Host 时应备份且幂等，不能新 schema 漏旧字段、不能“看见旧数据就清空”。旧 `guide-derivation`/旧习题卡不保证被新 UI 展示，清理需先备份试跑。
5. **未知/暂缺 ≠ 删除**：v2.1.0 通用工作区记忆曾因异步列表初始 `[]` 被当“已删除”并 removeItem（T-20261218-03）。书库/书架/工作区/文件扫描的异步空值同理：空列表不等于可删除用户数据，只可报告/等待/回填。
6. **备份边界**：改数据目录/身份时，必须同步迁移白名单、单库导出、整机包、缓存清理与导入恢复；见 [CB-16](CB-16-library-import-backup-gaps.md)。

## 防回归 / 测试

`book-match`10、`chapter-index`18、`book-ids`/`book-rename`相关、`stores`139、`shelf-tree`68、`shelf-actions`、`migration-backup`55、`general-backup`15、`chapter-source`等。改 ID/迁移在临时库跑端到端并核对旧文件保留/新文件/旧数据可读；对“未迁移的域”写进交付并告知用户，不要用“已恢复”概括。

## 边界

- DSH 原生会话标题被宿主截断的超长书名历史会话不会自动回填，需用户手动拖回/重开；`links.json` 只影响新会话归属，不改宿主日志。书 id 修复不是万能恢复：旧 id 和新 id 需账本/唯一证据，不猜。
- 改名/删除后，旧 `blanks/translation/notebook/...` 是否随动取决于具体路径/功能；当前已明确列缺口。未知数据域不要假设自动跟随。
