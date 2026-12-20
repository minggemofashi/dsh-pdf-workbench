# CB-14 · 笔记生成、草稿恢复、复盘与反思

- **状态**：当前实现；历史多轮修复；关联 [笔记](../features/notes.md)

## 现场

- 笔记/生成任务在空态或旧 done 后一直转圈；界面显“已完成”却没有卡片；打开笔记/切页时生成过程丢或闪动。
- 生成失败/停止后已收到的草稿清空，只能重头付费重来；复盘在后台自动调用或写进笔记；任务重挂后模型选择丢了。
- 我的感悟编辑后跑到另一个锚点；删除/恢复/打印丢失；长内容/公式错位。
- H7 一上线整个工作台 `notePrefix is not defined`；准备页/生成页引用错 hook。

## 根因/修复

1. **状态与任务**：done 不代表内容成功；旧完成/空/生成中要区分，stale done 不可永久转动；`note-task.js` 统一 waiting/running/done/failed/cancelled，超时 15 分钟、完成态 TTL≈30 分钟；失败/取消留 `stagedCards` + `task.draft`；`resumeFrom` 从同进程或已写日志取草稿，按最新 source/范围重校验并过滤已存在卡，只补剩余。失败/停止不自动写 notebook，最终成功才写。
2. **模型选择漏带**（T-20261215-04 / `24a3593`）：`startNoteTask` 的 agent options 曾漏传 session model choice，用户选的高推理/模型被默认替代；修在任务起点带 choice 快照。**调研提示：当前 pin 可能只修到 generate，absorb/locate 的静默任务未必都带 choice**；动手改模型选择前全链 grep `choice`、写测试。
3. **复盘必须点击**（`note-review.js`）：结束后的 `POST /pdfdesk/note-task {action:'review',taskId,question}` 用有界阶段/工具/事件/思考记录，只读、不写笔记、不改任务状态、结果仅内存、刷新丢；运行中/无 process 旧任务 409。测试覆盖晚到 summary 不清 status、cooldown/失败不影响生成等（`note-task.test.mjs` 382 checks）。
4. **`note_cards_put` 小批草稿**：当前主路径是运行中分批收卡（1–8 张/次）+校验进 Host 草稿；旧整批 JSONL 只留兜底；`stagedCards`/`resumeFrom` 是保证；文件头仍写旧整批口径已过时，读源码要连同实现分支。
5. **复盘之外**：AI 的生成过程/复盘、`notebook.reflections[]` 的“我的感悟”、`study-clock` 的每日感悟是三种不同东西；`notes/review.js` 旧 1/3/7/30 天复习仍在文件但不在当前 UI import 链，不要重新挂上当作现行。
6. **反思锚漂移**（T-20261218-37 / `2f1064a`）：`saveReflection` 对 existing 也应用新 `input.anchor`；修：existing 保持原 `id/anchor/position/createdAt`，新建才生成 id；before/after/end 投影、未知锚降级同节末/文末；删除写墓碑，恢复走原 id；打印保留正文，编辑接缝只在添加模式显，URL 去重，空内容不显。
7. **H7 作用域**（`296a824`）：`useNotePreparation` 插在兄弟组件，实际引用在 `NoteViewStage`；旧静态 grep 假绿；修：hook 移到 Stage 顶层并加结构断言、`panes-render`、`note-preparation.test`（H9 扩样式/窄屏/深色）。通用的“字符串存在 ≠ 可执行”见 CB-06。
8. **进入/准备/桥**：空笔记点生成不可直接调模型；前缀/OCR 未就绪进 `NotePreparation`，复用 `useChatPrefix`（H7）；生成空白骨架/按源索引零令牌；`fillEmpty` 只补无导读未剪枝地址且空集合 Host 先拒绝；旧 `guide-derivation`/旧卡不一定被新投影显示，不静默清除。`note-live-tab`/`note-card-jump` 覆盖切节滚动与跳转。

## 防回归 / 测试

`note-task.test.mjs`（382）、`note-task-client.test.mjs`（257）、`note-html`/`note-reader`/`note-projection`/`note-cards`/`note-card-reload`/`note-card-jump`/`note-live-tab`/`note-preparation`/`note-preview`/`note-review`/`notebook`/`notebook-block-prune`/`reflection-notes`/`notes-review`/`definition-guide-completeness`/`note-absorb`。测试用 fake agent/临时库，不能证明真实模型质量、真实 DSH 重载/过程窗或真实 OCR；H7/H9/H10 等仍应标手测。

## 边界

- Host 任务注册表只内存；DSH 重启丢等待/运行中任务；已写日志的终态可回放/取草稿，运行中崩溃不保证续跑；`resumeFrom` 最终仍需模型补完并成功写 notebook。
- 复盘文本不落盘；过程日志含模型原文，仅本机支持目录，不随书库迁移包。
