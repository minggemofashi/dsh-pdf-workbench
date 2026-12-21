# CB-45 · 章首无编号“练习题”被并进 6.1，界面少一组（H67）

- **状态**：已修（`PARSER_VERSION 13`）；真实 c06 OCR 只读重解析/官方 index builder 验证为 **4 组 37 题**；待重启 DSH 打开章节习题手测。未改真实缓存/PDF。
- **关联**：[章节习题](../features/exercises.md) · [CB-40 习题抬头噪声与复习题](CB-40-exercise-heading-noise-and-review-sections.md) · [CB-34 抬头变体](CB-34-ocr-exercise-heading-variants.md)

## 现场

- 用户截图（《概率论习题集》第六章 c06 的「章节习题」总览）：显示 `03 GROUPS / 37 EXERCISES / 01 PAGES`；三个星系分别为
  - 01 习题一 · 分布函数的弱收敛
  - 02 习题二 · 弱收敛的等价条件
  - 03 习题三 · 第六章复习题
- 用户反馈「练习题未识别」。
- 只读核对：
  - c06 OCR 正常（21:13:58、8776 字节）；`buildSourceRecord` 只读重解析原有 37 个 `exr` 记录，题数没有丢。
  - 源里实际有 4 段 `练习题`：章首「知识要点」后 6 题、6.1 后 5 题、6.2 后 6 题、6.3 复习题 20 题，合计 37。
  - 当前持久化 `.pdfdesk/exercises/概率论习题集/c06/index.json` 只有 3 组；首组 `s-6.1` 有 **11** 个地址：`thm-exr-1..6`（章首）+ `thm-exr-1-s6.1..5`（6.1），被合并。章首 6 道 `theorems` 的 `sectionId` 为 undefined。
- 所以不是 OCR 漏题，而是**分组归属错误**：章首那组无编号练习题没有自己的 owner，展示层按页归到第一个编号节 s-6.1，UI 少一个组。

## 根因

1. `chapter-source.js::startExerciseBlock` 遇到章首 `练习题`（此时还没有任何节）时，`named = null`、`state.section = null`，于是 `state.exerciseSection = null`；6 道题的记录没有 `sectionId`。
2. `note-projection.js::exerciseSectionOf` / `exerciseSectionIdsOf` 对无 hint 的习题按页/后续节推断，页1上同时存在章首练习题和6.1，于是章首题被分到 `s-6.1`；`exerciseGroupsOf` 用同一映射，自然变成一组 11 题。
3. `startSection` 只为已见的节建 section；章首的通用 `练习题` 抬头（`isExerciseHeadingText`，不带节号）只开 exerciseMode，没有建立自己的归属节。历史上没有断言章首无节习题应独立，所以一直潜伏。

## 修复与防回归

- `chapter-source.js`
  - `PARSER_VERSION 12→13`，导出稳定常量 `OPENING_EXERCISE_SECTION_ID = 's-opening-exercises'`。
  - `startExerciseBlock(state, number='', page=1, heading='')`：当 `named === null`、`printed === ''` 且 `state.section === null`（即还没有任何节）时，调用 `startSection(state,'', cleanTitle(heading)||'练习题', page, idHint)` 建一个无编号的章首练习题 section，并用该 section 作为整组 `exerciseSection`；heading 保留原书印刷抬头（这里是「练习题」），page 正确透传。其他 chapter/节内习题、带节号 `习题 6.1` 的既有归属不变。
  - `startSection` 支持可选 `idHint`，普通无编号节仍用 `s-pN-n`；`startExerciseBlock` 的 `page/heading` 参数与调用点同步补齐。
- `note-projection.js::skeletonExerciseLabelOf`：`section.id === OPENING_EXERCISE_SECTION_ID` 时返回 `章首练习`（仍借用同一 label 函数，笔记页/总览/按节页/动作数量同源）；其它有编号节仍 `习题一/二/三`，不把 6.1 重编号。
- `exercise-page.js::exerciseLabelFromStem`：识别 `章首练习` 产物 stem，避免这个非数字标签无法和真实产物配对。
- 无新 schema/路由/存储键/客户端变化。持久化 index 的自动重建由 parser v13 触发：`readSource` 发现 generation 12 会重建，再由 `buildChapterQuizIndex` 生成 4 组。
- 测试：
  - `test/chapter-source.test.mjs` 新增 parser v13 fixture：章首 `知识要点 → 练习题 → 6.1`；断言产生 `s-opening-exercises` + `s-6.1`，分组为 `章首练习(1,2)` + `习题一(1,2)`，前两题 sectionId 为 opening、后两题为 s-6.1；原有版本断言 12→13。
  - `test/exercise-page.test.mjs` 新增 `exerciseLabelFromStem('… 章首练习 解答') === '章首练习'`。
  - **通过**：`chapter-source.test` **174/174**；`exercise-page.test` **125**；`exercise-quiz.test` **101**；`note-projection.test` **343/343**；`chapter-exercise-bank.test` **35**；`chapter-exercise-route.test` **50**；`chapter-source-route.test` **48/48**。未跑全量。
- 真实 c06 只读验证（未写缓存）：
  - 重新解析 sections = `s-opening-exercises|6.1|6.2|6.3`；
  - `buildChapterQuizIndex` 生成 **4 groups / 37 questions**：
    - 章首练习 / s-opening-exercises / 练习题 / 6
    - 习题一 / s-6.1 / 分布函数的弱收敛 / 5
    - 习题二 / s-6.2 / 弱收敛的等价条件 / 6
    - 习题三 / s-6.3 / 第六章复习题 / 20

## 风险/未覆盖

- 需重启 DSH 载入 Host 新解析器；打开 c06 章节习题后旧 source/index 按 v13 自动重建，预计显示 `04 GROUPS / 37 EXERCISES`，首组为「章首练习」。
- 由 parser 建的合成章节 `s-opening-exercises` 会进入 source 的 section 列表；只读重解析确认了它位于 6.1 前，但目前未在真实 UI 看笔记页/按节页的完整显示效果，重启后需顺带核对。
- 只有“章首、尚无任何 section、无书签节号”的习题抬头会走新规则；其它无 section 场景不扩到带节号的 `习题 6.1`（仍按旧逻辑由后续节/页归属），以免制造错误 owner。
- 历史其它书若也有类似章首组，会在 parser v13 重建后统一受益；未逐本全库重跑/未改旧 OCR/PDF。
- `章首练习` 是应用标签，不是原书印刷的「习题N」编号；原书该处只印「练习题」。
