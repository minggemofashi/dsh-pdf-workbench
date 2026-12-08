# 待发布批次（自 v1.7.5 起）

> 本文件记录 v1.7.5 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.7.5.md（2026-12-06）。

## T-20261208-08 · OCR 文本标注来源、分批报进度、OCR 行独立转圈

- 入口：`src/host/ocr.js`（`OCR_BATCH_PAGES = 10`，按批切片调用、每批更新 `job.done`、`mergeOcrBodies` 合并页码、临时目录清理）、`tools/pdf_range.py`（新增：按页段切 PDF）、`index.js`（给 OCR 服务注入 `slice`）、`src/host/text-tool.js`（`pdf_text`/`pdf_find` 输出新增 `source: native | ocr`，渲染里明写「OCR 识别文本（这本是扫描件，不是原生文字层）」；`findInPages` 改为同一段只回一条）、`src/client/features/ocr/progress.js`（自带转圈/✓/!，行首 `OCR ·` 标签）、`src/client/app/panes/dialogs.js`（前缀行加 `前缀 ·` 标签）、`src/client/shared/locale.js`、`client.js`（重建）。
- 原因：真机验收（40 页扫描章）暴露三件事：①OCR 完成后模型把这一章当原生文字层，得出「这本不需要 OCR」的错误结论——工具没有交代文字来源；②`pdf_find`「伽罗瓦」在一个自然段里返回 3 条，limit 被同段占满，看不到第 2 页以后；③进度只显示 `0/40` 直到结束（单请求无法分页上报），OCR 行没有转圈，且和前缀提示没有区分。
- 行为：>10 页的章按 10 页一批识别（40 页 = 4 个请求），每批回来更新 `done` 与累计费用，取消在批间生效；≤10 页仍直接传原文件。工具结果里的 `source` 与渲染标签让模型知道「这些字是 OCR 来的」。`pdf_find` 每段只列一条命中，limit 还能继续找别的段和别的页。前缀弹窗里两行各自转圈：`前缀 · …`（主转圈）与 `OCR · 识别中：20/40 页（12 秒）`（自己的转圈），完成显示 ✓，失败显示 !。整本的页数按 PDF 身份（路径 + size + mtime）缓存在路由里，进度轮询不再每 900 ms 起一次 PyMuPDF。
- 契约：`pdf_text` / `pdf_find` 的输出 schema 新增 `source`（`native` | `ocr`，required）；locale zh **1466→1468** / en **1464→1466**（`prefixLineLabel` / `ocrLineLabel`）；routes 113 / endpoints 97 / localStorage 51 不变；新增 python 工具 `tools/pdf_range.py`。
- 验证：`node test\ocr.test.mjs` → 0（41 checks：25 页分 3 个请求、合并后 1..25 页有序且 `job.requests=3`、`pdf_text`/`pdf_find` 的 `source === 'ocr'`、同一段只回一条、limit 仍生效）；`node test\ocr-route.test.mjs` → 0（15）；`node scripts\build-client.mjs --out client.js` → 0（1739.3 KB）；`client-build` / `client-modules` / `hook-bindings` / `panes-render` / `theme-scope` / `settings-tabs` / `tools` → 均 0；`arch-snapshot` → 0（zh=1468 / en=1466）；`check-routes` → 0。`tools\pdf_range.py` 实测：15 Puzzle 取 2–4 页 → 输出 3 页、首行正文正确。
- 风险：进度以「批」为单位（40 页 4 步），不是逐页；每批 200 秒超时，中途失败不写 sidecar（重跑整章）；分批依赖 PyMuPDF，缺工具包时切片失败会以 `slice-unavailable`/工具错误呈现；**本轮改动未重启真机**，分批在真实接口上的上传/合并只有单测覆盖（`pdf_range.py` 单独实测过），40 页的端到端要等下一次重启。
- 用户可见：OCR 后的 `pdf_text`/`pdf_find` 会写明「OCR 识别文本（扫描件）」，模型不会再把它当原生文字层；`pdf_find` 不再被同一段刷屏；识别进度会按 10 页一档往前走，OCR 行有自己的转圈和 `OCR` 标签，与 `前缀` 行区分。
- **CHANGELOG 草稿**：OCR 结果现在会标注来源（扫描件识别 vs 原生文字层），检索不再被同一自然段的重复命中占满；识别进度按批推进（每 10 页一档），前缀与 OCR 两行分开显示、各自转圈。

## T-20261208-07 · 前缀缓存命中时，用 notice 报 OCR 的起止

- 入口：`src/client/features/sessions/create.js`（`waitShown` 标记；前缀弹窗没出现时用 notice 报起止）、`src/client/features/ocr/client.js`（新增 `watchOcr`：2 秒一次、最多 60 次的有界轮询）、`src/client/shared/locale.js`（`ocrNoticeRunning` / `ocrNoticeDone` / `ocrNoticeFailed`）、`client.js`（重建）。
- 原因：OCR 进度只画在前缀弹窗里；某一章前缀已缓存时 `ensureSharedBranch` 常在 350 ms 内返回，弹窗根本不出现，用户看不到「识别中/完成」。用户 2026-12-08 要求补一个小提示。
- 行为：仅当 `ocrTarget !== null && waitShown === false` —— 开始时一条 notice「OCR 已在后台识别这一章（N 页），完成后 pdf_text / pdf_find 可用」，结束后再来一条「OCR 完成（N 页）」或「OCR 失败：原因」。弹窗里已经显示过进度的，不重复提示。
- 契约：locale zh **1463→1466** / en **1461→1464**；localStorage 51 / routes 113 / endpoints 97 均不变；无新路由。
- 验证：`node scripts\build-client.mjs --out client.js` → 0（1738.7 KB）；`client-build` → 0（16）；`client-modules` → 0（9）；`hook-bindings` → 0（33）；`panes-render` / `theme-scope` / `settings-tabs` → 均 0；`arch-snapshot` → 0（zh=1466 / en=1464）；`check-routes` → 0；`ocr` 35 / `ocr-route` 15 全 0。
- 风险：`watchOcr` 只轮询约 2 分钟，超长任务之后不再提示完成（结果仍在，问答时自动用上）；notice 是瞬时提示，错过就看不到；只在创建会话那一次发起，之后不再补提示。
- 用户可见：前缀已缓存时，开始会话后会看到「OCR 已在后台识别这一章（N 页）…」，识别完成/失败再来一条提示。
- **CHANGELOG 草稿**：前缀秒开的情况下，OCR 的「已开始 / 已完成 / 失败」会以小提示的形式出现，不再只有进度弹窗一条路。

## T-20261208-06 · OCR 询问改到建前缀之前，三选项；进度并入前缀弹窗

- 入口：`src/client/features/ocr/dialog.js`（重写：建前缀前问一次，[进行] / [仅建立前缀] / [取消本次行动]）、`src/client/features/ocr/progress.js`（新增：前缀弹窗里的第二行，轮询 `/chapter-ocr` status）、`src/client/app/panes/dialogs.js`（`PrefixWaitDialog` 接 `wait.ocr` 渲染进度行）、`src/client/features/sessions/create.js`（建前缀前先查状态并询问；`ocrTarget` 传进前缀弹窗；选「取消」直接中止本次创建）、`src/client/features/ocr/client.js`（删 `ocrAsked` / `markOcrAsked`）、`src/client/shared/storage-keys.js`（删 `OCR_ASKED_PREFIX`）、`src/client/shared/locale.js`、`client.js`（重建）。**取代 T-20261208-02 的「建完会话再问」流程。**
- 原因：用户 2026-12-08 要求——询问挪到「建立前缀」的通知之前，并写明「将与前缀同步进行；没有 OCR 或此前失败的章每次都会弹」，选项为「进行 / 仅建立前缀 / 取消本次行动」。这样旧章（这条功能之前建的）和失败过的章都会被补上；去掉了「只问一次」的 localStorage 标记，也就不需要手动重开的入口。
- 行为：建章会话（带跳转）时先 `status`——`done/cached` 不问；`running` 不问、前缀弹窗里直接显示进度；其余弹三选项。「进行」先 `start`（Host 立即返回）再照常建前缀，失败只 toast、不拦会话；「仅建立前缀」不 OCR，下次再问；「取消本次行动」不建会话、不留 pending，`finally` 清掉创建状态。前建完之后，done 态与进度行同在一个弹窗里，2 分钟不再单独提示（前缀本身有自己的等待预估）。
- 契约：locale zh **1459→1463** / en **1457→1461**（新增 `ocrAskCancel`/`ocrAskCredential*`/`ocrAskEveryTime`/`ocrStartFailed` 等，删 `ocrClose`/`ocrRetry`/`ocrLate`/`ocrRunningHint`/`ocrAskStartNoCount`）；localStorage **52→51**（`pdfdesk:ocr-asked:*` 删除）；路由 113 / 端点 97 不变，`/pdfdesk/chapter-ocr` 未改。
- 验证：`node scripts\build-client.mjs --out client.js` → 0（1736.9 KB）；`node test\client-build.test.mjs` → 0（16 checks）；`client-modules` → 0（9）；`hook-bindings` → 0（33）；`panes-render` / `settings-tabs` / `theme-scope` / `tools` / `events` / `shelf-tree` → 均 0；`node scripts\arch-snapshot.mjs` → 0（zh=1463 / en=1461 / localStorage=51 / routes=113 / endpoints=97）；`check-routes` → 0；`node test\ocr.test.mjs` → 0（35）；`node test\ocr-route.test.mjs` → 0（15）。
- 风险：前缀已缓存且 350 ms 内返回时，前缀弹窗可能根本不出现，OCR 进度就看不到（识别仍在后台，下一次问答会用上）；「取消本次行动」只中止这次创建，不改已有会话；询问前多一次 `status` 请求（~几十毫秒，状态里带页数/费用/凭据/上限）。**未真机点过**：本轮只过了构建与架构测试。
- 用户可见：点开始会话时先弹「要先 OCR 这一章吗？」——写清页数、约多少钱（从 DeepSeek 账号余额扣）、连接状态，以及「没做过或上次失败的章每次都会问」；选「进行」后 OCR 与章节前缀同时跑，进度显示在前缀弹窗里；选「仅建立前缀」只建前缀；选「取消本次行动」什么都不建。
- **CHANGELOG 草稿**：建章节会话时会先问要不要顺带 OCR（三个选项：进行 / 仅建立前缀 / 取消），并写明按页计费、从 DeepSeek 账号余额扣；选进行后识别与章节前缀同时进行，进度和前缀在同一个弹窗里；没做过或失败过的章每次都会问。

## T-20261208-05 · 设置 → AI 模型 里声明「章节 OCR 花的是 DeepSeek 账号的钱」

- 入口：`index.js`（新增 `ocrConfigured`：用 `deepseekAuth.candidates()` 的 `configured()` 判断「有没有凭据」，**不读取** key）、`src/host/routes/ocr.js`（新增 `action: 'info'`，不需要书/章，返回 `{configured, priceCnyPerPage, maxWholePages, maxChapterPages}`）、`src/client/features/ocr/client.js`（`ocrInfo`）、`src/client/features/settings/dialog.js`（AI 页签底部新增「章节 OCR（DeepSeek 官方接口）」一段）、`src/client/shared/locale.js`、`client.js`（重建）。
- 原因：用户 2026-12-08 要求——AI 模型设置里要有一处**明确声明** OCR 用的是原本 DeepSeek 账号的钱：接口是 DeepSeek 官方的 `/v1/tools/ocr`，按成功页计费，从 DeepSeek 账号余额扣，与上面选的聊天模型 provider 无关。只在弹窗里问一次不够，设置里要能随时查到。
- 契约：`POST /pdfdesk/chapter-ocr` 新增 `info` 动作（唯一不需要 book/code 的动作，只读）；locale zh **1446→1459** / en **1444→1457**（+13/+13）；路由数、端点快照、localStorage 不变（routes=113 / endpoints=97 / localStorage=52）。
- 验证：`node test\ocr-route.test.mjs` → 0（15 checks：`info` 无章返回 `api-key` + ¥0.0015/页 + 100/260 上限；凭据探测抛错时返回 `configured:null` 而不是让设置页失败）；`node scripts\build-client.mjs --out client.js` → 0（1736.7 KB）；`client-build` / `client-modules` / `hook-bindings` / `panes-render` / `settings-tabs` / `theme-scope` → 均 0；`node scripts\arch-snapshot.mjs` → 0（zh=1459 / en=1457）；`node scripts\check-routes.mjs` → 0；`node test\ocr.test.mjs` → 0（35 checks）。
- 风险：`configured()` 只回答「有没有凭据」，不回答「余额够不够」——额度不足要真跑一次才由 402 报出来；设置页每次打开 AI 页签查一次，不轮询；`info` 不触发任何网络请求到 DeepSeek。
- 用户可见：设置 → AI 模型 最下面多出「章节 OCR（DeepSeek 官方接口）」：写明 **¥1.5 / 1000 页、从 DeepSeek 账号余额直接扣、与聊天模型无关**；显示凭据是「已连接：API Key / 账号」还是「未连接」；显示整本 100 页、单章 260 页上限；并说明默认关、失败不扣费。
- **CHANGELOG 草稿**：设置 → AI 模型 新增章节 OCR 说明区：标明它走 DeepSeek 官方 OCR 接口、按页从 DeepSeek 账号余额计费（与聊天模型无关），并显示当前凭据状态和页数上限。

## T-20261208-04 · OCR 路由补同源校验；删除读凭据的 PoC 探针

- 入口：`src/host/routes/ocr.js`（`readJson` → `mutationBody`，与其它花钱/写盘的 mutation 同一道同源闸门）；`.dsh-scratch/ocr-poc/ocr.mjs`、`host-run.mjs` 删除（一次性探针，直读过 `~/.dsh/.credentials.yaml`）；`test/ocr-route.test.mjs` 补 `mutationBody` stub。
- 原因：OCR 是唯一「一次请求就花钱」的接口，跨站 POST 应在解析前拒绝；PoC 之后不该再留一条读凭据文件的路径。插件本身从不读凭据文件：只向 `ctx.get('deepseekAuth')` 要一次请求头，请求头发给 `api.deepseek.com` 后即丢弃，不进客户端、不进日志、不进 sidecar。
- 契约：无（`/pdfdesk/chapter-ocr` 的请求/响应与快照 routes=113 / endpoints=97 不变）；仓库内不存在读取 `credentials.yaml` 的代码。
- 验证：`node test\ocr-route.test.mjs` → 0（13 checks）；`node scripts\check-routes.mjs` → 0（21 文件 / 36 context 名，`mutationBody` 已登记）；`node scripts\arch-snapshot.mjs` → 0；`grep -r "credentials" src/ index.js` 只剩备份模块的注释。
- 风险：无新增。仍要提醒：页面会以用户的一次点击为前提上传**这一章的 PDF** 到 DeepSeek，这是计划里已接受的隐私边界；不做后台自动上传。
- 用户可见：无。
- **CHANGELOG 草稿**：（不发版，内部加固）

## T-20261208-03 · 整本超过 100 页直接拒绝 OCR（不做分批）

- 入口：`src/host/ocr.js`（新增 `OCR_MAX_WHOLE_PAGES = 100`，`start({ whole })` 按整本/章选上限并给出不同措辞）、`src/host/routes/ocr.js`（响应新增 `maxPages` / `tooMany`，`start` 透传 `whole`）、`src/client/features/ocr/dialog.js`（`tooMany` 时只显示原因 + 关闭，不给「做 OCR」按钮）、`src/client/shared/locale.js`（`ocrTooMany`）、`client.js`（重建）。
- 原因：用户 2026-12-08 决定——**整本 >100 页直接拒绝，不做分批**。理由是 OCR 是「按章学习」的配套，整本一次跑既没有阅读场景，也把 180 秒上限和费用押在一口气上。章的上限仍是 260 页（API 单请求 180 s 的兜底），本次不改。
- 契约：`POST /pdfdesk/chapter-ocr` 的响应新增 `maxPages`（整本 100 / 章 260）与 `tooMany`；`pages` 仍是本章/本 PDF 的页数。locale zh **1445→1446** / en **1443→1444**；快照 routes=113 / endpoints=97 / localStorage=52 不变；未改存储与工具。
- 验证：`node test\ocr.test.mjs` → 0（35 checks：新增整本 101 页拒绝、整本 100 页仍放行）；`node test\ocr-route.test.mjs` → 0（13 checks：整本 120 页 `tooMany:true`、8 页 `tooMany:false`、start 被拒 422 + 文案含「整本」、拆分章 `maxPages:260`）；`node scripts\build-client.mjs --out client.js` → 0（1732.2 KB）；`node test\client-build.test.mjs` / `client-modules` / `hook-bindings` / `panes-render` / `theme-scope` → 均 0；`node scripts\arch-snapshot.mjs` → 0（zh=1446 / en=1444）；`node scripts\check-routes.mjs` → 0。
- 风险：100 页是产品上限、不是接口上限（接口本身 1000 页 / 180 s）；用户若真要整本识别，只能先拆分；`tooMany` 依赖页数，整本页数由 Host 调 `pdf_pagesizes.py` 数出来，数不出来时按 0 处理（会显示「按页计费」而不是拒绝，start 时再由 API 兜底）。
- 用户可见：整本超过 100 页时，弹窗直接说明「超过 100 页上限，先拆分」，没有「做 OCR」按钮；100 页以内的整本、260 页以内的章照常可做。
- **CHANGELOG 草稿**：整本 OCR 上限 100 页，超过就直接提示先拆分，不再尝试分批识别；按章 OCR 上限仍是 260 页。

## T-20261208-02 · 章级 OCR 的入口：建完会话问一次，进度可关、不阻塞

- 入口：新增 `src/client/features/ocr/client.js`（`ocrStatus`/`ocrStart`/`ocrAsked`/`markOcrAsked`）、`src/client/features/ocr/dialog.js`（`OcrDialog`）；`src/client/app/panes/dialogs.js`（渲染 + `ocrAsk` 入参）、`src/client/features/sessions/create.js`（建完成章会话后问一次）、`src/client/app/use-workbench.js`（`ocrAsk` 状态与 `setOcrAsk` 注入）、`src/client/shared/locale.js`、`src/client/shared/storage-keys.js`（`OCR_ASKED_PREFIX`）、`client.js`（重建）。
- 原因：T-20261208-01 只有 Host 路由，用户没有入口；计划 1.8.0 要求「默认关、建前缀时问一次约 ¥x、不阻塞、失败只提示」。
- 契约：locale zh **1430→1445** / en **1428→1443**；localStorage **51→52**（`pdfdesk:ocr-asked:<书>:<章>`，问过一次的标记）；未新增路由、工具、页面；复用 `POST /pdfdesk/chapter-ocr`。弹窗只做「问 + 进度」：关闭不取消后台识别，2 分钟后提示可先进入；识别完成后工具在下一次问答自动读到文本。
- 验证：`node scripts\build-client.mjs --out client.js` → 0（1731.4 KB）；`node test\client-build.test.mjs` → 0（16 checks）；`node test\client-modules.test.mjs` → 0（9 checks）；`node test\hook-bindings.test.mjs` → 0（33 checks）；`node test\panes-render.test.mjs` / `theme-scope` / `settings-tabs` / `tools` / `events` / `shelf-tree` / `shelf-actions` / `stores` → 均 0；`node scripts\arch-snapshot.mjs` → 0（routes=113 / zh=1445 / en=1443 / localStorage=52 / endpoints=97）；`node scripts\check-routes.mjs` → 0；仓库外 `check-keys.mjs` → 0（missing zh/en: none）、`check-deps.mjs` → 0、`host-test.mjs` → 0（inject/routes/effects/tools 列表不变，另有新路由 `/pdfdesk/chapter-ocr` 由快照守住）。
- 风险：**没有真机点过**——Host 改动要重启 DSH 才挂上路由，客户端要重建后才生效；`ctx.deepseekAuth` 走 DSH 账号/API Key 取凭据这条链路只在 PoC 里用同一个 key 验过，真机第一跑要确认不是 401；弹窗只问一次（localStorage，换浏览器/清站点会再问）；关闭弹窗不取消识别，也没有完成通知；整本（未拆分）书首次建会话时页数由 Host 调 `pdf_pagesizes.py` 数，慢约 100–300 ms。
- 用户可见：第一次给某一章建会话后会弹一次「这一章要顺便 OCR 吗？约 ¥0.01（7 页）」；点「做 OCR」显示识别进度，随时可关，完成后这一章的 `pdf_text` / `pdf_find` 读识别文本（公式是 LaTeX）；点「不用」以后不再问；不点也能照常阅读。
- **CHANGELOG 草稿**：章节会话建好后会问一次是否 OCR 这一章（按页计费，默认不做）；做了以后这一章的原文检索（`pdf_text` / `pdf_find`）读识别结果，扫描件的公式以 LaTeX 保存；不做或失败都不影响阅读与页图问答。

## T-20261208-01 · 章级 OCR 侧车：DeepSeek OCR 写进章节缓存，`pdf_text`/`pdf_find` 读它

- 入口：新增 `src/host/ocr.js`（接口调用、token 解析、sidecar 读写、一章一个任务）、`src/host/routes/ocr.js` 并在 `src/host/routes.js` 注册（`POST /pdfdesk/chapter-ocr`）、`index.js`（`ctx.get('deepseekAuth')` 取 DeepSeek 凭据，插件不存 key）、`src/host/text-tool.js`（有 sidecar 时优先读 OCR）、`src/host/chapter-text.js`（新增 `chapterCacheDir`，与 `chapterTextPath` 同源）。
- 原因：扫描章没有可用文字层，`pdf_text`/`pdf_find` 只能让模型翻页图，「哪里定义 / 第几页讲到」问不了。计划 1.8.0 要求按章、按需 OCR，结果只给工具检索，`pdf_page` 仍是视觉核对。引擎选型先做了插件外 PoC（`.dsh-scratch/ocr-poc/`）：DeepSeek OCR 官方接口 8 页 4.48 s、560 ms/页、¥0.012，公式出 LaTeX（`$PGL_2(\mathbb{Z}/5\mathbb{Z})$`、`$\langle(1,2,\ldots,n-1)\rangle$`），原生文字层同位置是 `n :?: 3`/`A w` 这类乱码。
- 契约：新增路由 `/pdfdesk/chapter-ocr`（只收 POST，body `{ action: 'start'|'status'|'cancel', book, code, force? }`，返回 `{ ok, state, done, total, elapsedMs, cny, error, pages, estimateCny, cached? }`）；新增 sidecar `<库>/.pdfdesk/cache/<书>/<章>/ocr.json` + `ocr.md`（`version:1`、`engine.id:'deepseek-ocr'`、按 PDF `size`+`mtimeMs` 失效，`ocr.md` 用 `## 第 N 页` 供现有解析器读）；`arch-snapshot` routes **112→113**、endpoints **96→97**（只用 `--write` 更新这一项）。未改现有路由、存储键、locale、工具名；`text-tool.js` 只在有 sidecar 时改数据来源，没有 sidecar 的章节行为与 1.7.5 完全一致。
- 验证：`node test\ocr.test.mjs` → 退出码 0（33 checks：ref/box 两种竖线都剥离、页号/finish_reason/计费、过期 sidecar 读 null、坏 JSON 不抛、multipart 的 `purpose`+`file`、start→done→cached、无凭据/402/取消/超页数四种失败、`pdf_text` 读到 OCR 文本、`pdf_find` 命中、过期 sidecar 退回原生路径）；`node test\ocr-route.test.mjs` → 0（9 checks：start 返回 running+cost、status 返回 done+cny、二次 start cached、未知书 404、GET 405、未知动作 400、章节 PDF 未被改写）；`node scripts\arch-snapshot.mjs` → 0（routes=113 / endpoints=97）；`node scripts\check-routes.mjs` → 0（21 文件、36 个 context 名）；`node test\tools.test.mjs`、`test\events.test.mjs`、`test\shelf-tree.test.mjs`、`test\client-modules.test.mjs` → 均 0；`node --check index.js` 与 `src\host\*.js`、`src\host\routes\*.js` → 0。真实探针（插件外脚本直接调 `createOcrService` + `loadOcr`）：15 Puzzle 8 页 → `state:"done"`、4593 ms、¥0.012、`parsePageText` 解出 8 页、`pdf_find` 语义的 `PGL`→第 8 页、`3-cycles`→第 5/6 页；二次 start 返回 `cached:true` 且不再请求。
- 风险：任务只在内存（Host 重启丢任务；已完成的结果走 sidecar，重跑一次即可）；凭据走 DSH 账号，没连 DeepSeek / 余额不足 / 服务繁忙都在 `error` 里给中文原因，不写半成品缓存；单次请求上限 260 页（官方 180 s、1000 页），更厚的章要求先拆分；`rich_layout_recognition` 只留了常量与解析，未接 UI（2.0 的 `source.json` 才需要块坐标）；`pdf_text` 一旦有 sidecar 就优先 OCR（用户付过费才产生），若 OCR 质量差需手动删 `<库>/.pdfdesk/cache/<书>/<章>/ocr.json` 回退。**本单元还没有浏览器入口**：UI（成本询问、两行进度、2 分钟超时）是下一单元，重启 DSH 后路由才可用。
- 用户可见：暂无按钮；`POST /pdfdesk/chapter-ocr` 可用，章节 OCR 完成后会话里的 `pdf_text`/`pdf_find` 会返回识别文本（含公式的 LaTeX），`pdf_page` 不变。
- **CHANGELOG 草稿**：扫描章节可按章调用 DeepSeek OCR，识别结果写进章节缓存；`pdf_text` / `pdf_find` 能查到 OCR 文本（公式以 LaTeX 保存，可搜索），原生文字层章节行为不变。OCR 只按成功页计费（¥1.5/1000 页），失败不留缓存。

## T-20261207-01 · 产物 PDF 的笔迹不再串到章节 PDF

- 入口：阅读器打开产物 PDF（`src/client/features/reader/reader.js:544`）；笔迹/框的存储键（`src/client/features/ink/state.js:133-138`）。
- 原因：笔迹键只有 `书:章:页`，打开产物 PDF 时虽然换了文件（`reader.name`），键仍落在同一章；同一章所有 PDF 共用一套笔迹，镜像也写回章节。现在产物 PDF 的键多一维文档名，章节旧键原样保留；产物不写章节镜像、不参与章节同步。
- 契约：新增局部键形态 `pdfdesk:{annots|masks}:<书>:<章>:<页>:doc:<产物文件名>` 与对应的 `pdfdesk:history:...:doc:...`；章节旧键不变，旧笔迹无需迁移；新键只在本机 localStorage，不写 Host 镜像（产物笔迹暂不跨机器）。用户已确认本单元。
- 验证：`node test\ink-document-scope.test.mjs` → 退出码 0（10 checks，含章节旧键不变、产物初始为空、保存不串键、reader 传文档名）；`node test\client-build.test.mjs` → 0；`node test\client-modules.test.mjs` → 0；`node test\hook-bindings.test.mjs` → 0；`node test\theme-scope.test.mjs` / `reader-note` / `reader-presence` / `side-jump` / `session-artifact` / `panes-render` → 0；`node scripts\arch-snapshot.mjs` → 0（localStorage=51，键模板未被静态快照捕获）；`node --check client.js/index.js/src\host\*.js` → 0。
- 风险：产物笔迹只在当前浏览器保存，换机器或清站点数据会丢；同一产物改名后旧笔迹不再关联。阅读器仍会把产物 PDF 的“最后页码”写进章节位置（本轮未改，属另一问题）。
- 用户可见：在习题/导读产物 PDF 上画的笔迹只留在那份 PDF 上，回到章节 PDF 不会串页；章节原有笔迹原样保留。
- **CHANGELOG 草稿**：产物 PDF 的笔迹现在跟着文件走，打开任何产物都不会再显示当前章节的勾画；章节原有笔迹保持不变。

## T-20261207-02 · 习题会话默认出 PDF，handout 不再重复编号

- 入口：习题会话种子（`src/client/features/questions/inject.js:174`）；`article_pdf` 的默认版式与题头（`src/host/article-tool.js:167`）；两个 handout 转换器（`tools/md2tex.py`、`tools/md2typst.py`）。
- 原因：习题模式此前没有自己的写法契约（只有 qa/guide 有），模型会先把解答写进对话；`article_pdf` 只有导读会自动选 `handout`。进到 handout 后又叠了三个 bug：`\sect`/`heading(numbering:"1")` 给手写编号再加一层（`1 0. 约定`）；`md2tex` 用 `utf-8` 读，BOM 让 `# 标题` 原样印出；`sanitize_display_math` 把 `\\[2mm]` 当成 `\[` 替换，直接破坏 `cases/array`，也是上一轮三次编译失败里两次的根因。`title` 还被 `heading` 顶掉，产物标题不显示。
- 契约：locale 新增 `exerciseContract`（zh/en，快照 zh=1429 / en=1427）；`article_pdf` 对 `习题` 会话默认 `layout:"handout"`；习题 handout 的 `title` 固定为题头大字、`heading` 只作小字（导读保持原行为）；未改路由/存储键。用户已确认本单元。
- 验证：`node test\article-exercise-default.test.mjs` → 0（19 checks：习题/导读默认 handout、title/heading 分离、导读 headings 不变、失败不落产物、reuse_last、dry_run）；`node test\handout-format.test.mjs` → 0（4 checks）；真实探针：`python tools\md2tex.py` 排 `## 0. 约定` + BOM 稿 → 退出码 0，文本为 `0. 约定`/`1. 第二节`，无 `#` 标题；`\\[2mm]` 的 cases 稿 → 0；`python tools\md2typst.py` 同两稿 → 0，文本同样无重复编号；`node scripts\arch-snapshot.mjs` → 0；`node --check client.js/index.js/src\host\*.js` → 0；`check-keys` → 0。
- 风险：Markdown 的 handout 只保证题头/编号节/页眉页码，04 的 `stmt`/`prf`/`aside` 题框仍需模型走 `.tex` 模板；`md2typst` 的题头线间距从 -1pt 调到 10pt，肉眼已不压字，但未做 04 样板的逐像素对比；`article_pdf` 的默认版式变化只影响之后新建/未显式传 layout 的会话。
- 用户可见：说「做习题」时解答直接出 PDF（04 题头与编号节），对话只留路径；手写 `## 0. 约定` 不会再变成 `1 0. 约定`；产物大标题用会话标题，`heading` 只作小字；`cases` 里的 `\\[2mm]` 不会再让编译失败。
- **CHANGELOG 草稿**：习题解答现在默认直接生成 PDF，并按 04 习题版式排；小节标题已有手写编号时不再重复加号，产物标题不会再被小标题顶掉。带 `\\[2mm]` 的 `cases/array` 和带 BOM 的 Markdown 也能正常编译。

## T-20261207-03 · 新建章节前缀时提示 token，点「确定」后才进会话

- 入口：base 回合的 usage 汇总（`src/host/base-session.js` 的 `sumSessionUsage`）、`/pdfdesk/base-session` 响应（`src/host/routes/chapter.js`）、`ensureSharedBranch`（`src/client/features/sessions/index.js:361`）、创建流程（`src/client/features/sessions/create.js:610`）、前缀弹窗（`src/client/app/panes/dialogs.js` 的 `PrefixWaitDialog`）、文案与样式（`src/client/shared/locale.js`、`src/client/app/theme.js`）。
- 原因：等待弹窗只说「每章一次、可以省钱」，没有说会消耗 token；`ensureSharedBranch` 只返回 branch.created，分不清“这一章第一次建 base”与“已有 base、只是新建该模式分支”；base 一建成客户端就自动 `openHostSession`，用户来不及看成本。
- 契约：`ensureBaseSession` 汇总 base 回合每一步 `assistant/message` 的 usage（`input/output/total/cacheRead`）；`/pdfdesk/base-session` 的 `base` 多返回 `usage`；`ensureSharedBranch` 把 `baseCreated` 与 `usage` 一起交给创建流程；locale 新增 `prefixDoneBodyUnknown`；`.md-modal-quiet` 只隐藏宿主关闭按钮，不再隐藏弹窗自己的「确定」。未改存储键。用户已确认本单元。
- 验证：`node test\prefix-confirm.test.mjs` → 0（12 checks：base.created、base.usage 汇总、路由返回、客户端透传、done 状态、确定动作、token 文案、quiet 弹窗按钮）；`node test\base-usage.test.mjs` → 0（5 checks：多步求和、输入/输出/缓存分项、无 usage 回 null、非 assistant 事件忽略）；`client-build`、`theme-scope`、`hook-bindings`、`panes-render` → 0；`check-keys` → 0；`arch-snapshot` → 0（zh=1430 / en=1428 / localStorage=51）。
- 风险：`total` 是各步 `totalTokens` 之和，含缓存命中，适合回答“这一次花了多少 token”，不是账单金额；provider 没回 usage 时显示“未能统计出具体数量”；仍没有「取消」按钮；只有 `base.created === true` 才出现，旧缓存 base 不重算。另一个实现坑：`KitButton` 在真实宿主下会渲染 host Button 并丢掉 `md-btn` 类，quiet 弹窗的按钮选择器必须落到 `button` 元素，不能写 `.md-btn`（已由 prefix-confirm 测试守住）。
- 用户可见：第一次建某一章的前缀时，等待弹窗会说明会消耗 token；建完后显示**本次实际 token 总数**，并出现「确定」按钮，点它才进入会话；之后同一章再开别的模式不再弹。
- **CHANGELOG 草稿**：新建章节会话前缀时会显示本次实际消耗的 token 数，并在建完后点「确定」才进入会话；同一章只建一次，后续模式直接复用。

## T-20261207-04 · article_pdf 失败不再污染产物区，可只改稿重排

- 入口：`article_pdf` 的 `execute`、工具参数与输出（`src/host/article-tool.js`）。
- 原因：旧流程先把 `<标题>.md` 写进产物目录再编译，失败时保留 md。一次失败的测试就留下一个只有 md 的“产物”（上一轮 c18 的 `cases-test2.md` 就是这样来的），也让用户以为产物区出现了莫名其妙的文件；每次失败还必须重发全文。`article_pdf` 也没有“只试排”的入口。
- 契约：`article_pdf` 新增可选参数 `reuse_last`、`dry_run`，输出新增 `dryRun`；正文/PDF 先写到 `<库>/.pdfdesk/article-stage/<session>/<标题>.{md,pdf}`，编译成功才复制进 `<库>/产物/...`；失败只留暂存 md，并提示用 `article_pdf({ title, reuse_last: true })` 重排；LaTeX 失败时从 `doc.log` 取第一条 `!` 错误回给模型；未改路由/存储 schema。用户已确认本单元。
- 验证：`node test\article-exercise-default.test.mjs` → 0（19 checks，含失败不落产物、暂存 md、首条 TeX 错误、reuse_last 发布、dry_run 不发布、dry_run 保留暂存）；`node --check src\host\article-tool.js` → 0；`node test\tools.test.mjs` → 0；`host-test` → 0；`git diff --check` → 0。
- 风险：`reuse_last` 要求 title 与上次一致；暂存目录不会自动清理已放弃的会话（在 `.pdfdesk` 下，产物列表不可见，后续可加清理）；`markdown_path` 未实现（当前 `reuse_last` 已覆盖“改稿再编译”路径）；`render.js` 仍用 `stdio:ignore`，LaTeX 只回 `doc.log` 的第一条错误，Typst 的完整 stderr 仍未结构化。
- 用户可见：排版失败时产物区不会再多出半成品；错误提示会先给第一条 TeX 错误和暂存 Markdown 路径，改完那一行再调一次 `article_pdf`（`reuse_last: true`）即可，不用重发全文；想先验证版式/公式可用 `dry_run: true`。
- **CHANGELOG 草稿**：PDF 排版失败时不再往产物区塞一个只有 Markdown 的半成品；正文会暂存，改完那一行再重排即可，不用整篇重发。新增「只试排」参数，验证版式不会留下产物。

## T-20261207-05 · 步骤编号改浅灰，和题号/小节号分开

- 入口：handout/读版的列表与段落渲染（`tools/md2tex.py`、`tools/md2typst.py`）。
- 原因：`（1）（2）` 这类步骤标记和题号、小节号、正文同色，长解答里难一眼区分；04 的节标题是主色，步骤只是过程标记，应该退到次要层。
- 契约：无路由/存储/locale 变化，只改生成的 PDF 版式。LaTeX 的 `enumerate` 标签改为小号 `dk` 灰（读版用 45% 灰）；Typst 的 `enum` 用同样的小号灰 `（1）`；正文行首手写的 `（1）` 也单独染色，行内引用不动。
- 验证：`node test\handout-format.test.mjs` → 0（8 checks，含灰 label、正文手写标记、Typst 手动标题不被当 enum）；真实探针：handout 的 `steps.md`（`（1）` + `1.` 列表）LaTeX/Typst 均退出码 0，PyMuPDF span 显示步骤为 `0x5a5a5a`/`0x595a59`，小节号仍为主色 `0x1c345e`；读版 `steps.md` LaTeX/Typst 均 0，步骤为 `0x858585`/`0x727372`；BOM 稿、`\\[2mm]` cases 稿仍 0。`node --check` 两转换器 0。
- 风险：只影响新生成的 PDF，已出 PDF 不重排；正文中段引用的 `（1）` 不染色（只认行首），避免误伤普通引用；所有有序列表（不只步骤）都会变灰，如果某篇把有序列表当正文编号会略淡。
- 用户可见：PDF 里的 `（1）（2）` 步骤号变成浅灰、略小；题号和小节标题仍是深色主色，层次更清楚。
- **CHANGELOG 草稿**：生成的 PDF 里，步骤编号 `（1）（2）` 改为浅灰小字，和题号、小节标题分开，长解答更好扫读。

## 附：本批之后仍待做

- 拆卷在真实库的端到端复跑：`--split-volumes` 已能带书签裁剪，但还缺一次「整库 9 本整本 → 逐卷拆章」的完整验收。
- 市场 PR #21278 合入后，确认上游 `Sync READMEs from data/plugins` 为 success。
- `article_pdf` 的 `markdown_path`（让模型直接指一个已写好的 `.md`）尚未实现；当前 `reuse_last` 覆盖了“失败后改暂存稿再排”，但没有任意路径入口。
- 编译错误的结构化摘要：LaTeX 已从 `doc.log` 回第一条 `!` 错误；Typst 的 stderr 仍受沙箱 `stdio:'ignore'` 限制，需要让 Python 工具写 `.err` sidecar 才能对齐。
- 全局「默认输出 chat / pdf / both」设置尚未做；本轮只把习题/导读会话默认成 PDF。
- Markdown 版 handout 还排不出 04 的 `stmt`/`prf`/`aside` 题框，需要模型走 `.tex` 模板；若要让 `article_pdf` 全包，需要给 Markdown 增加题干/证明约定。
- 扫描件页面缓存/OCR（反馈里的 P1 可选项）未做；当前扫描页仍按需渲染。
