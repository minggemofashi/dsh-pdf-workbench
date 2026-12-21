# CB-41 · 拆书预检误报 PyMuPDF 没装，并把只读来源父目录当成可写工作区（H61）

- **状态**：PyMuPDF 误报与只读 `书库` 写检查已修（H61）；**H62 更正：新增工作区并不能扩大已有拆书会话权限，该做法已撤销，改见 [CB-42](CB-42-split-workspace-boundary-and-shadowed-function.md)**。拆章尚未开跑。
- **关联功能卡**：[设置、环境](../features/settings-environment.md) · [书库、导入与拆分](../features/library-import-backup.md) · [CB-34 抬头变体](CB-34-ocr-exercise-heading-variants.md)

## 现场

- 2026-12-21 用户报告拆章环境预检老是说 PyMuPDF 没装；同时给出预检提示：要补装 PyMuPDF，并把 `D:\各种课本\大学数学电子课本\拆分后常用课本（链接）`、`D:\各种课本\大学数学电子课本（链接）` 加进工作区或改权限，修好前不能开跑。
- 真实按拆书会话的命令运行 doctor：
  - `工具\py.cmd` 实际启动 `~\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`（3.12.14），其 `site-packages` 只有 pip/pypdf/Pillow，**没有 fitz/pymupdf**；返回 2「环境不齐」。
  - 插件设置页的便携工具包 `%LOCALAPPDATA%\dsh-pdf-workbench\python\python.exe`（3.12.16）有 PyMuPDF 1.24.14、Pillow 10.4.0、pypdf 7.2.0，`import fitz,PIL,pypdf` 正常。
  - DSH runtime 目录文件时间为 2026-12-18；此前 v1.7.4 的修法是「把 PyMuPDF 安装进这个 DSH runtime」，DSH 升级替换它后包就丢了。书库和仓库里的 `工具\py.cmd`（被 gitignore，两者哈希相同）却仍把 11 月 18 日的 DSH runtime 绝对路径写死。
- 真实书库根是 `D:\长期文件\数学文件拆分稿`。`分片` 是指向 `D:\各种课本\大学数学电子课本\拆分后常用课本` 的 junction（46 个书目录，正是书库自己的分片），`书库` 则是旧布局指向 `D:\各种课本\大学数学电子课本` 的 junction：22 个条目、递归约 759 份原始 PDF，包括大量并未进入当前书库的素材。doctor 把 `书库` 也当写入点要求授权，用户若照办就把整个来源父目录暴露给拆书会话。
- doctor 输出还把「（链接）」直接拼在真实路径后；用户复制该字符串作为路径会得到「文件夹名无效」。这是显示字段与路径混用，不是目录真叫这个名字。

## 根因

1. **拆书工具和插件用了两个 Python**：插件正文/缩略图/导出认持久的阅读工具包 Python，拆书 wrapper 却硬编码 DSH 内置 Python。DSH 升级会替换内置 runtime，之前临时 `pip install pymupdf` 的结果就没了，所以问题反复。
2. **修复只在被忽略的本机文件里**：`tools/py.cmd`/`node.cmd` 不进 git，发布打包也刻意排除。`src/host/toolkit.js::TOOLKIT_FILES` 仍试图从包内复制它们，发布用户实际拿不到可用 wrapper（或沿用了开发者机器上的绝对路径），所以其他用户会踩到同类坑，不能靠本机改两个 `.cmd` 算修复。
3. **预检权限范围错**：全局搜索 `book_intake.py`/其他拆书工具，`书库` 只在 `whole_from_manifest` / `whole_candidates` 被读来核对同名整本来源，**没有任何写入**；真正写的是当前书库的 `分片`（输出）、`整本`（移动整本）、`缓存`（章表/标记）和库根。doctor 却检查 `write 书库`，逼用户把整个来源父目录加入工作区。`preflight()` 本来只探库根/分片/整本/缓存，也不探书库——两处口径不一致。

## 修复与防回归

- `src/host/toolkit.js`：删除 `TOOLKIT_FILES` 里两个机器专用 cmd；新增导出 `TOOLKIT_WRAPPERS`，`installToolkit` 每次都按当前用户环境写 `py.cmd` / `node.cmd`。Python 顺序：`MATH_DESK_PYTHON` 显式覆盖 → `%LOCALAPPDATA%\dsh-pdf-workbench\python\python.exe` 插件持久工具包 → `%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe` DSH runtime → PATH `python`。Node wrapper 同理找 DSH runtime 后回退 PATH。路径全部是 `%…%` 可移植变量，不再写死用户名。开拆书会话本来就在 `startSplitSession` 先 POST `toolkit/install`，旧用户新开一次拆书即可拿到新 wrapper，无需重装插件或新配置。
- `tools/book_intake.py::doctor`：写权限循环只保留当前书库自己的 `分片`、`整本`、`缓存`；`书库` 只读参考完全不参与写检查。`detail` 只放可复制的真实路径，`linked`/`via` 与可选的 `error` 分开，错误不再粘进路径。`preflight()` 的范围本来就对，未改。
- `tools/split-role.md`：H61 当时要求只把 doctor 报的**当前书库可写真实路径**加入工作区；旧 `书库` 只是只读来源。**H62 发现这条在已有拆书会话里不生效，已改成不要求新建工作区，见 CB-42。** 仓库与真实书库 `工具/` 的 `book_intake.py`/`split-role.md`/两个 wrapper 已同步。
- `test/split-toolkit.test.mjs`（新增）：**10/10**——发布包不含机器 wrapper、安装时生成两份并计数、wrapper 无开发者绝对路径且优先持久工具包；真实调用 `book_intake.py --doctor --json` 的临时库：只出现 `write 分片/整本/缓存`、绝无 `write 书库`；junction 的 `detail` 是干净真实路径、`linked:true`/`via` 分字段，stdout 无「（链接）」。`test/split-role.test.mjs` 9/9、`arch-snapshot`、`check-routes`、`node --check src/host/toolkit.js`、`python -m py_compile tools/book_intake.py` 全部 exit 0；真实书库用更新后的 `工具\py.cmd` 跑 doctor exit0：Python 3.12.16、PyMuPDF 1.24.14、pypdf7.2.0、Pillow10.4.0、pdftocairo，`write 分片/整本/缓存` 全 OK，且不再输出 `书库` 写行。
- 本机权限收窄：H61 曾只增加 `D:\各种课本\大学数学电子课本\拆分后常用课本` 一个工作区（未登记父目录）并备份；**H62 已从 workspace 存储移除该条目**（备份 `workspace.json.bak-1797850131596-remove-extra-workspace`）。实际拆书会话仍以 `D:\长期文件\数学文件拆分稿` 为根，这个额外条目并不生效，详见 CB-42。

## 风险/未覆盖

- 定向修复未在受限拆书会话里通过写 `分片` 验证；**不要再按 H61 的建议新增工作区，它不解决已有会话权限**。当前 Windows 沙箱对 `workspace-write` 只授予当前会话根与私有临时区；真实 `分片` 目录在书库工作区外时，必须由用户决定把目录放回书库工作区，或明确把该会话切完全权限。见 CB-42。
- 已存在的拆书会话不会重新生成 wrapper（新开拆书会话每次才 POST `toolkit/install`）；但真实书库的四个工具文件本轮已手工同步，命令行 doctor 即时通过。其他发布用户需升级到含 H61 的版本并新开一次拆书会话；若尚未安装阅读工具包，doctor 仍会如实报 PyMuPDF MISS，到 设置→环境 安装即可，这是缺少依赖不是误报。
- wrapper 的回退顺序假定插件工具包用默认 `%LOCALAPPDATA%`（`python-install.js::desktopRoot` 也是此默认；改过该根的自定义环境可用 `MATH_DESK_PYTHON` 覆盖）。Node wrapper 沿用 DSH runtime 路径，不能解决所有自定义运行时布局，但不是 PyMuPDF 问题的条件。
- doctor 只探当前书库 `分片` 链接背后的 46 个书目录，不探来源父目录的 759 份 PDF；这仍只是**逻辑检查**，不会扩大 DSH 进程实际可写范围。`书库` 作为来源参考仍会被 Python 读取同名整本，不在本轮禁止读范围。
