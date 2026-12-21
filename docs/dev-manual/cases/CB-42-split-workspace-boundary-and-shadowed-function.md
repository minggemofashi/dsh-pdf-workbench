# CB-42 · 拆书不需要再建工作区；`whole_candidates` 被覆盖；改由 Host 工具执行（H62/H63）

- **状态**：H62 的 `whole_candidates` 覆盖已修；H63 新增 `pdfdesk_split` 后，真实书库 Host 侧 doctor exit0、`--plan` failed=0；不再需要新建工作区、搬目录或切完全权限。**待重启 DSH 后从新拆书会话手测模型工具可见性与实际拆书。**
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

## H63：由 Host 侧 `pdfdesk_split` 执行（用户确认采用，不搬目录/不改权限）

- **用户裁决**：拒绝迁移真实目录的方案（“1 也太粗糙，书库本来就是工作区”），要求另寻办法且不新增工作区。最终确认实现前述 Host 侧工具方案。
- **入口**：`src/host/split-tool.js` 新增 `createPdfdeskSplitTool` / `SPLIT_TOOL_NAME='pdfdesk_split'`；`src/host/tools.js` 注册冻结名；`index.js` 从 `createSplitRoleSection` 取得同一判定，`splitSessionOf` 从 live Agent 取 session、`appliesToSplit` 只放行符合 cwd/library + 首条拆书 prompt 的会话，然后把工具注入 `TOOLS` 的创建表。客户端拆书首条 prompt（`src/client/shared/locale.js` zh/en 值）也改成调用该工具；`client.js` 重建。
- **执行边界**：工具只接受 `args: string[]`。`--library` 由 Host 自动设为当前会话所属书库，模型传入即拒绝；只接受当前书库根或 `fragmentDir` junction 真实目标的已存在路径，拒绝库外 positional/`--map`/`--whole`、未知参数、多 positional。它不提供通用 shell/file API，只调用 `config.toolsDir/book_intake.py`；Python 用 `pythonCandidates()`（持久阅读工具包优先），15 分钟上限、stdout/stderr 和退出码原样返回，exit2 不吞 stdout，超长标 truncated。工具只在 `appliesToSplit` 为 true 的拆书会话可见/可执行，读取当前会话 cwd 对应的登记书库，不采用全局 active library。
- **语义对齐**：书库仍以既有 `数学文件拆分稿` workspace 打开，cwd 不变；写也仍只落在当前库的 `分片/整本/缓存`，不新增工作区、不移动 PDF、不改变 ACL、不把会话切完全权限。拆书流程里的 `book_intake.py` 命令（doctor/pending/plan/run/map/heads/probe/拆卷/拆章）统一走 `pdfdesk_split`；读图、普通 `read` 等仍由会话工具完成，`工具\split-role.md` 已同步。
- **验证**：`test/split-tool.test.mjs` **19/19**（自动注入 library、合法书目录/整本/map、相对路径绝对化、拒绝 `--library`/库外路径/另一库/嵌套或共享登记库/未知参数/多 positional、只在拆书会话执行、不从 active library 兜底、保留 exit2/stdout、并发两库不交叉、真实默认 Host runner 执行 `book_intake.py --pending --json`）；`test/tools.test.mjs` **16 checks**（冻结列表新增 `pdfdesk_split`）、`split-role` 9、`split-toolkit` 13、`arch-snapshot`/`check-routes`、`client-build` 16、`node --check` 全 0。对本机真实书库用新工具（Host 无沙箱写入）跑 `--doctor --json` exit0、`--plan --json` failed0、`writeProblems=[]`；此前受限会话同一 doctor 的 `write 分片` MISS 不再阻塞本工具。`README`/功能卡/本卡同步；未跑全量、未开跑 `--run/--apply`、未修改 PDF。
- **H64 串库复审**：用户追问“工具会不会窜”后，发现并修了两个真实缺口：① 相对 positional/`--map`/`--whole` 虽然按会话 cwd 校验，第一版却把原相对串交给 Host cwd 的 Python；现在传给 Python 的已校验路径一律为 realpath 后的绝对路径，并给 child 固定 `cwd=session library`。② 书库匹配改为 realpath 后 exact match，多登记匹配拒绝；路径归属在全部已登记库根/`fragmentDir` 真目标中取最长前缀，嵌套或并列共享时 fail closed，不使用全局 `libraries.active()`。两书库并发 stub 测试各自只拿自己的 `--library`。真实两库 `libraries.json` 下只读 doctor/plan 均 exit0。同一库内选错书仍靠 role/用户确认，不是本工具能判断的语义。
- **风险/未覆盖**：工具需重启 DSH 并新开拆书会话才会加载；模型工具可见性依赖 `createAgentToolVisibility` 在首条用户消息后刷新（用了与角色卡相同的 `createSplitRoleSection` 判定），还没在真实 UI 手测首轮工具出现。工具是 Host 侧执行，具有插件进程对当前用户可写文件的权限，安全边界依靠会话判定 + 参数/路径白名单；没有给通用 shell 或任意库。15 分钟超时可截断长批次，失败仍可由模型分批重跑。没有迁移 `分片` junction，未改 ACL/工作区；其他用户只需升级插件并按 role 卡用 `pdfdesk_split`，旧拆书会话需新开。
