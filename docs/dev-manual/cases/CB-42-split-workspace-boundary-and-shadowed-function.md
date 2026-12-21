# CB-42 · 拆书为何不需要再建工作区；`whole_candidates` 被覆盖导致 `--plan`/单本 `--json` 崩（H62）

- **状态**：`whole_candidates` 覆盖已修并验证；多余工作区已从存储撤销。**拆书写入权限未解**，需用户选择把真实分片目录放回书库工作区，或把该拆书会话切完全权限；未开跑。**待用户确认数据布局/权限方式。**
- **关联**：[CB-41](CB-41-split-doctor-runtime-and-workspace-scope.md) · [书库与导入拆分](../features/library-import-backup.md) · [设置、环境](../features/settings-environment.md)

## 现场

- 用户收到拆书会话的阻塞：doctor 要求把 `D:\各种课本\大学数学电子课本\拆分后常用课本` 加进工作区，`--plan` 和单本 `--json` 同时报 `TypeError: whole_candidates() takes 1 positional argument but 3 were given`。用户质疑：“只读写书库内的书，怎么会需要为书库新建一个工作区？荒谬”。
- 用户是对的，要分两层看：
  1. **业务范围**本来就只有当前书库的 `分片`/`整本`/`缓存`；拆书脚本不碰库外书。doctor 只检查这三个位置，是 H61 已修的部分。
  2. **物理写入权限**：该库 `分片` 是 junction，真实目标 `D:\各种课本\大学数学电子课本\拆分后常用课本` 在书库会话的 DSH 工作区根 `D:\长期文件\数学文件拆分稿` 之外。DSH 的 `workspace-write` 限制的是物理目录；二者不是同一个层面的“范围”。
- 2026-12-21 18:40 新会话 `7c721ae8-…` 的日志：`PyMuPDF 1.24.14` 已 OK，但 `write 分片` MISS（Errno 13/EACCES）；这是**新增工作区条目已写入 workspace.json 且重启后**的结果，证明额外登记一个工作区没有给该拆书会话扩权。18:40 的 `--plan` 仍 `failed=2`，两条都是 `whole_candidates() takes 1 positional argument but 3 were given`。

## 根因

### A. 为什么新建工作区没有道理，也不生效

- **DSH 语义**：`workspace-write` 的可写集合是**当前会话自己的 workspace root + 私有临时目录**（`dsh-fs-sandbox`/`dsh-sandbox-policy` 文档）。额外 `additionalWritableRoots` 在 Windows 只对 harness 的 `write`/`edit` 文件工具生效，**不授予 PowerShell/子进程**（`dsh-sandbox-local/README.md`）。当前拆书是 PowerShell 里启动 Python 子进程写文件。
- **额外工作区只是另一个 workspace 条目**：它不会改变已有拆书会话的 cwd/workspace root，更不会把它的 write SID（`S-1-4-*`）授予拆书会话；相反，若为了生效而把拆书会话的 cwd 改到另一个工作区，又会丢失对原书库 `缓存`/`整本` 的写入。因此“为书库再新建一个工作区”在逻辑和机制上都是错的；H61 的 split-role 提示已撤销。
- 本机硬证据：`workspace.json` H61 曾有第 6 个条目 `拆分后常用课本`，重启后会话仍是 `workspace-write`、cwd=`D:\长期文件\数学文件拆分稿`，doctor 仍 `write 分片` MISS。H62 已从存储移除该条目，保留 `workspace.json.bak-1797850131596-remove-extra-workspace`。当前 DSH 进程可能仍持有启动时的内存列表，需重启后 UI 才消失；该条目从未生效，不影响拆书结果。
- 现有书库布局确实有外部链接：`分片` → `拆分后常用课本`（46 个书目录），`书库` → 大学数学电子课本父目录（只读来源，22 个条目/约 759 PDF）。前者是本库自己的书，但**物理不在工作区内**；书库逻辑范围正确，DSH 按物理路径判定，所以拒绝子进程写入。这不是“多读别的书”，也不是应当用新工作区解决的事。
- 在**不新建工作区**前提下，能成立的办法只有：① 把当前库实际可写的书籍目录放进书库自己的工作区（书库自包含，推荐）；② 由用户明确把该拆书会话切为完全权限（只作为临时手段，安全边界变宽）；③ 插件把写操作移到 Host 侧工具（需要新接口与授权设计，非本轮最小修复）。不能靠把路径另登记为工作区、也不能靠给普通用户 ACL 自动绕过沙箱。

### B. `whole_candidates` 被同名函数覆盖

- `tools/book_intake.py` 第 762 行 `whole_candidates(book_dir, library, max_page)` 负责“从分片反查可能的整本来源”，`intake()` 第 1936 行用三参数调用。
- 第 1597 行又定义了 `whole_candidates(library)`，用于“整本里还没处理的书”，`batch_report()`/`--pending` 用一参数调用。Python 后定义覆盖前者，于是 `--plan` 和单本 `--json` 在 `intake()` 里抛 `TypeError`。`--pending` 看起来正常，所以这个坑只在真正进入单本分析时暴露。
- 这是纯工具代码缺陷，不是拆书角色应当“只报告不修”的源码改动范围争议；由 programmer 修。

## 修复与防回归

- `tools/book_intake.py`：把第二个函数重命名 `pending_whole_books(library)`，更新 `batch_report()` 和 `--pending` 两处调用；三参数查找器保持原名。未改任何分析/输出语义。doctor 尾句改为**不要求新建工作区**：写权限 MISS 且真实目录在会话工作区外时，提示把真实目录放回书库工作区，或由用户调整该会话权限。
- `tools/split-role.md`：撤销 H61“把真实路径加进工作区”要求；明确额外工作区不扩大已有会话、Windows 子进程不读额外可写根；只报告“物理目录在会话工作区外”，由用户选择处理，不自行提权。仓库与真实书库 `工具/book_intake.py`、`工具/split-role.md` 已同步。
- 真实复现修复前：`--plan --json` `books=0 failed=2`（两条同一 TypeError）；单本 `--json` 同样报错。修复后 `--plan --json` `books=2 failed=0`（两本都是 scan-read 的扫描件，9 片），单本 `--json` exit2（缺章名/需看图，不再是 TypeError）；`pending`/`wholeCandidates` 不回归。
- `test/split-toolkit.test.mjs` 新增 AST 顶层重名函数检查、真实 `--plan` 最小库（2 个伪 PDF，验证到达三参数查找器且不再 TypeError）、单本 `--json` 回归；现 **13/13**；`node --check src/host/toolkit.js`、`index.js`、`python -m py_compile tools/book_intake.py`、`split-role` 9/9、`arch-snapshot`、`check-routes`、`dev-manual`、README lint 均 0（本轮 README 也有 H62 说明）。真实 doctor 的 PyMuPDF 仍为 1.24.14 OK，但 `write 分片` 在受限拆书会话中仍 MISS，尚未验证写成功。
- 撤权备份：`~\.dsh\storages\workspace.json.bak-1797850131596-remove-extra-workspace`（H61 原备份 `.bak-1797849280603-before-scoped-fragment` 也保留）。真实书库未移动/改名任何 PDF，没有开跑 `--run`/`--apply`。

## 待用户裁决/下一步

- **推荐**：将真实分片目录（当前 `拆分后常用课本` 的 46 个书目录）移入书库工作区 `D:\长期文件\数学文件拆分稿\分片`，原外部路径可保留为指向新位置的反向 junction 以兼容其它引用；迁移前需确认同盘移动、是否有其它程序写这个外部目录、以及书库侧 ACL/索引可见性。这会移动 615 份 PDF，属数据迁移，须用户明确同意后做，未执行。
- **临时替代**：把拆书会话权限切为「完全权限」重跑 doctor；这是会话级放宽，不会创建新工作区，但 DSH 不再以目录级沙箱挡住写入，角色卡逻辑仍需靠 agent 自觉。只建议用户明确同意时用。
- 不要把工作区登记当成扩权办法；不要手改 ACL/写 SID 绕过沙箱。若用户选择 Host 侧工具方案，需单独立项（新接口、只在拆书会话可见、仅限当前库）。
