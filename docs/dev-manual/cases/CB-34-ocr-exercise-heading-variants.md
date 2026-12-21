# CB-34 · OCR 习题抬头变体让整组习题消失（粗体+空格「习 题」与「练习题」）

- **状态**：已修（H53，`PARSER_VERSION 11`）；真实 c19 OCR 只读重解析 25 题、概率论 c06 16 题。**待用户重启 DSH 后打开章节习题手测**。
- **关联功能卡**：[章节习题](../features/exercises.md) · [CB-29 旧习题分组问题](CB-29-ocr-exercise-groups-and-stale-index.md)

## 现场

用户指出卓里奇《数学分析》第二卷第十九章《渐近展开式》的习题只读到 §1 的 8 题，§2 后面的第 1–17 题完全不在索引里；《概率论》第六章有三组「练习题」，索引里却一道也没有。

真实数据核对：`.pdfdesk/cache/卓里奇数分二/c19/ocr.md` 第 1509 行的 §2 抬头是 `**习 题**`（粗体包住、两个字之间还有一个空格），而 §1 的抬头是 `## 习题`；`.pdfdesk/cache/概率论/c06/ocr.md` 的三处抬头是普通的 `练习题`。旧 parser 对真实 c19 OCR 的 `parseChapterSource` 只产出 8 条 `exr`，概率论 c06 产出 0 条。

## 根因

`src/host/chapter-source.js` 的 `parseLine` 先用原串做 `labelText = text.replace(/^习[ \t\u3000]{1,3}题/u, '习题')`。对 `**习 题**` 来说开头是 `**` 而不是「习」，替换根本没有发生；`matchLabel` 虽会调用 `stripDecoration`，但剥完只剩「习 题**」，中间的 OCR 空格仍在，标签匹配失败。于是这一行没打开 exerciseMode，后面的 1–17 号题全被当成普通正文。概率论用「练习题」作抬头，旧逻辑只认「习题」或定理式 `习题 N`，同样从未打开习题块。

## 修复与防回归

- `parseLine` 先 `stripDecoration(text)`，再做「习 题→习题」规范化，并去掉标签尾部的 `*`/`_`；整章判定看的是规范化后的 `labelText`，不改写存储的原文。
- 习题块入口接受 `练习题` 与 `习题` 两种抬头（`/^(?:练习题|习题)/u`）。
- `PARSER_VERSION 10→11`：旧 source/index 下次读取时自动重建；无 schema、路由、locale、renderer、OCR 流程变化。
- `test/chapter-source.test.mjs` 新增两个回归夹具：粗体+空格的第二个 `**习 题**` 块（两组题号与 sectionId），以及两节各自的 `练习题` 块。真实 c19 OCR 只读重解析 `exr=25`（`习题一:s-1:8 | 习题二:s-2:17`），真实概率论 c06 OCR `exr=16`（`习题一:s-6.1:6 | 习题二:s-6.2:5 | 习题三:s-6.3:5`）。

## 未覆盖/风险

- 未跑全量、未重启真实 DSH、未重写真实书库 source/index；重启后按 parser v11 自动重建再手测。
- §2 题间的小标题（如「高维情形的拉普拉斯方法.」）仍会粘在上一题题干末尾，是另一个小的题干噪声，本次未改。
