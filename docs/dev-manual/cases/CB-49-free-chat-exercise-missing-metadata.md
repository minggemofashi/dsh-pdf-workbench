# CB-49 · 自由聊天解题后星级和题目信息没有生成（H71）

- **状态**：已修（H71）；当前 c04 已解 17 题信息已补，未解 40 题按用户裁定保持待生成。需重启 DSH 后**另起/新建习题会话**才会在以后解题时要求元数据。未调用真实模型/OCR，未做真实 UI 点击验收。
- **关联**：[章节习题](../features/exercises.md) · [CB-47 自由聊天写回](CB-47-freeform-exercise-solve-created-standalone-html.md)

## 现场

- 用户截图/报错：c04 第四章解答 17 题后，章节习题页的题目信息位置显示 `题目信息待生成 / 暂无星级`；用户问“星级和题目信息怎么都没有？”
- 只读取证：
  - `.pdfdesk/exercises/概率论习题集/c04/index.json`：`answers=17`、`meta=0`；17 个答案地址全部有 body，但无任何短标题/星级/标签。
  - 会话 `session-a3451792-…` 的最终 assistant 消息长 47770 字，包含 `pdfdesk-solutions`，但完全不含 `pdfdesk-exercise-meta`；模型是被“如要附”措辞放过了。
  - `exercise-bank.js` 的缺省路径：无 shortTitle/stars/summary 时分别显示 `题目信息待生成 / 暂无星级 / 题目信息待生成`，所以答案已写回但星图和悬赏单空。
  - c05 的 H69 手工导入是另一种情况：已有 `meta=12`，不在本次问题范围。
- 当前 c04 索引中只有本次 17 题有答案；未解 40 题本来就没有生成元数据。

## 根因

- H69 的 `exerciseContract` 对自由聊天写了“如要附 `pdfdesk-exercise-meta`，只覆盖本次实际解答的地址”，只约束范围、没有强制产出。
- 选题面板的 `pane.js::exerciseSolveRequirement` 有独立要求：必须在解答围栏后再出 metadata 围栏，并覆盖整组地址。自由聊天没有这条要求，模型只输出了解答。
- 客户端 `extractExerciseMetaFence`、`postCanonicalSolutionsForAnswer` 和 Host `/chapter-exercises/answers` 的 catalog 合并链本来就可用；这次缺的是模型侧的强制要求，不是解析/写回 bug。
- 附带问题：H69 没有数据回补，因而 c04 的 17 个已解答案留在无 meta 状态。

## 修复与防回归

- `src/client/shared/locale.js` 中/英 `exerciseContract`：
  - 自由聊天（不走 HTML 流程）的 `pdfdesk-exercise-meta` 改为**必出**，放在解答围栏之后，独立 JSON 数组围栏，每个本次实际解答的地址一项；
  - 字段形状 `{address, shortTitle, stars, tags}`；shortTitle ≤20 汉字、stars 1–5、tags 1–3 个且每个 ≤12 字；不写摘要（Host 按 tags 生成）；
  - 不覆盖没解的题，不编造列表外地址，不为元数据多解别的题；
  - 若消息另有 picker 的「这次元数据要覆盖整组的全部地址：…」清单，以该清单为准，不改变 picker 行为。
- 用户裁定（2026-12-22 问答）：以后自由聊天仍只覆盖本次实际解答的地址；当前只补 c04 本次已解 17 题，未解 40 题不补。验收按这个范围，不扩到全章。
- 当前 c04 用官方 `writeChapterQuiz` 写入 17 条 metadata；`normalizeCatalogItem` 按 tags 生成神秘摘要。备份：`E:\插件开发\.dsh-scratch\h71-c04-index-before-1797870871204.json`（补前 meta=0）。结果：`answers=17 / meta=17`，17/17 已解地址有 shortTitle/stars/tags/summary；40 题保持无 meta。未改 `answers`、路由或存储结构。
- 补入 17 条的短标题/星级（tags、summary 见索引；标签只用 1–3 个）：
  - 4.2-2 泊松分布的递推刻画 ★3；4.2-3 两个独立正态的最大值期望 ★3；4.2-4 随机车牌号的最大值期望 ★3；
  - 4.3-1 有放回与不放回抽样的和 ★3；4.3-2 偶密度的不相关与不独立 ★4；4.3-3 三角形密度下的协方差 ★3；4.3-4 重叠和的协方差与相关系数 ★3；
  - 4.4-4 随机和的方差分解 ★4；4.5-1 复合泊松总人数的母函数 ★3；
  - 4.6-2 泊松分布的阶乘矩 ★2；4.6-12 空盒数的期望 ★2；4.6-17 线性组合的最小方差权重 ★3；4.6-18 对帽人数的期望与方差 ★3；4.6-21 正态阈值指示量的相关 ★3；4.6-23 随机白球数下的抽球概率 ★2；4.6-30 随机开花数下的结果数 ★3；4.6-33 首张红券与集齐颜色 ★4。
- 回归测试：`test/chat-card.test.mjs` 新增两条——free-chat 必须给每个已解地址 metadata；picker 的整组清单优先。`client.js` 重建后必须能通过 `client-build`。
- 真实数据只读验证：c04 section s-4.2 重渲染能读到“泊松分布的递推刻画”和摘要文本；c04 17 个答案 17 个 meta（stars 1–5、tags、summary 均非空）。

## 验证与边界

- 通过：`chat-card` **342**、`chat-pane` **432**、`article-exercise-default` **57**、`client-build` **16**、`node --check locale.js/client.js`、`build-client`（3208.7 KB）/`build-host-ui`；真实 c04 索引读写回检查。
- 未覆盖：没有调用真实模型确认它会遵守新的必出元数据要求；需要在重启 DSH 后新开/另起 c04 习题会话，解 1–2 道题，检查 `pdfdesk-exercise-meta` 是否出现且 17 题现有 meta 未被异常覆盖。旧 c04 分支的系统段仍是 H69 的“如要附”，不能作为验收依据。
- 边界：只覆盖实际解答地址，是用户明确选择；不接受为凑齐星图而自动解未选题。若模型仍漏输出，页面会诚实保留“待生成”，不会造星。
