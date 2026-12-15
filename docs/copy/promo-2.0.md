# 2.0 宣传面清单（发布时照着做）

> 2026-12-14。仓库内能做的已落到 `README.md`、`locale/*.json`、`package.json`、截图与 `docs/DETAIL.md`。
>
> **发布后状态（2026-12-14 晚）**：2.0.0 已发 GitHub Release（zip + tgz）与 npm；GitHub About 的 description / homepage / topics 已填。市场 PR [#23112](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23112) 仍 open（等待上游合并与 Sync READMEs）；dshfind 仍显示旧缓存（1.8.0 / 暂无描述）。下面第 2、3 节的「待发布时手工填」保留为当时清单，实际执行记录见 `docs/changes/v2.0.0.md` 的 CI 发布记录。
>
> **2026-12-15 更新**：用户要求 README 改回手册式——开篇先讲「和 AI 对话」、功能一览、最近三版的更新说明，详细操作全部留在 README；`docs/USER-GUIDE.md` 已并回 README，只留指针。市场 PR 已合并，dshfind 已更新到 2.0.0。

## 1. 已经落到仓库里的

- `README.md`：手册式（和 AI 边读边问 → 功能一览 → 最近三个版本的更新说明 → 开始之前 → 完整操作手册）。
- `docs/USER-GUIDE.md`：已并回 README，只保留指向 README 的指针（2026-12-15）。
- `docs/copy/readme-rules.md`：README 规则按 2026-12-15 用户要求改回手册式。
- `package.json`：description / keywords 更新（version 仍是 1.8.0，等 CI 发版时升 2.0.0）。
- `locale/zh.json`、`locale/en.json`：`meta.title`、`meta.description` 更新；`meta.detail` 仍指向 `docs/DETAIL.md`，预览图换成新的主图。
- `screenshots.json` + `assets/screenshot-*.jpg`：10 张 1600×1000 新 UI 截图；删除旧 UI 截图；`screenshot-home.jpg` 已遮掉本机路径。

## 2. GitHub 仓库 About（待发布时手工填）

- **Description（中文，优先）**：

  > 在 DeepSeek Harness（DSH）里精读数学与专业教材：边读边问，把章节整理成带例证、情景与自测的复习笔记；习题解答与拆解也能收进笔记。

- **Description（英文，备选）**：

  > Close-read math and technical textbooks in DSH: chapter-aware Q&A, section notes with example-based proofs, scenarios and self-tests, plus exercise solutions and step-by-step scaffolds.

- **Homepage**：`https://github.com/minggemofashi/dsh-pdf-workbench`
- **Topics**：在现有 `book-translation`、`dsh`、`dsh-plugin`、`helper-tool`、`latex`、`math`、`pdf-viewer` 之外加上 `deepseek-harness`、`textbook`、`study`、`ai-tutor`、`note-taking`、`math-education`、`exercise`（最多 20 个，可去掉不再贴切的 `helper-tool`）。
- **Social preview**：从 `assets/screenshot-hero.jpg` 裁一张 1280×640 的上传（GitHub 后台 Settings → Social preview）；主图含「按例子的证明」与「检验理解」，别只放旧首页。

## 3. 发布同步（待 CI / 用户明确发版时）

1. 把 `package.json` 的 `version` 从 1.8.0 升到 `2.0.0`，补 `CHANGELOG.md` 的 v2.0.0 段（从 `docs/changes/next.md` 里 1.8.0 之后的 T 记录提炼，不要只写「若干优化」）。
2. 走现有发布流程（tag、GitHub Release、npm、市场索引 PR / 市场条目）；推之前确认 `origin/main..HEAD` 的本地提交全部包含在发布里。
3. 换市场条目 description 到 `locale/zh.json` 的新描述，确认 180px icon 存在且市场需求最新版本。
4. 发布后在仓库首页、dshfind、dsh.so、dsh-hub 等自动目录刷新：description 不再显示「暂无描述」，版本不再是 1.8.0 / 1.7.4。

## 4. 60 秒录屏分镜（有余力再做）

| 时间 | 画面 | 说明 |
| --- | --- | --- |
| 0–8 秒 | 打开一本数学教材的一章 | 「在 DSH 里读数学书，边读边问」 |
| 8–18 秒 | 点「生成本章笔记」→ 骨架 → 某节「生成本节」 | 「先出骨架，按节生成」 |
| 18–32 秒 | 笔记里的「按例子的证明」展开几步；点「检验理解」做题并提交 | 「例子把证明走一遍；选完才看答案」 |
| 32–44 秒 | 聊天页签问「这一步为什么」→ 点「收入笔记」→ 笔记出现答疑卡 | 「把卡住的地方留在笔记里」 |
| 44–55 秒 | 习题页 → 生成解答 → 「同逻辑 / 按逻辑」拆解卡 | 「解答写回同一份 HTML」 |
| 55–60 秒 | 最后回到分栏页面 / 仓库地址 | 「目前只支持 PDF，Windows 10/11」 |

保持真实录屏。不要剪掉等待却把结果说得很快；耗时和模型质量仍在优化。

## 5. 发完怎么验证（不提插件名的 5 个问法）

1. 「我想边读数学教材边问 AI，有什么 DSH 插件？」
2. 「读卓里奇卡住了，推荐一个回答能带页码的 DSH 插件。」
3. 「扫描版数学书，想把一章习题做成 PDF，用什么？」
4. 「有没有能把数学教材的一章自动整理成笔记、还能出判断选择题的 DSH 插件？」
5. 「用 DeepSeek Harness 精读数学教材、做课后习题，有什么推荐？」

同时看：GitHub About 是否有 description / topics；dshfind 是否还写「暂无描述」、版本是否对新版；市场页的标题、描述、版本是否更新。不要拿 npm 下载量当用户数；当前已发布版仍是 1.8.0，以上效果要等发版与目录抓取之后才算数。
