# 待发布批次（自 v2.1.0 起）

> 本文件记录 v2.1.0 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.1.0.md（2026-12-18）。

## T-20261218-12 · 教材习题页补齐「导出 PDF」，与通用会话题库一致

- 用户可感知：教材习题页右上角的打印按钮组里出现「导出 PDF」，位置紧跟「打印本页」，与通用会话题库的导出入口一致；点击后按钮显示「正在生成 PDF…」，由本机无头 Edge/Chrome 生成带文本层的 PDF 并下载。导出的是静态整份打印页：全部题目和完整解答，不包含星图首页、按钮或交互脚本，也不改变「打印全部／打印本页」的原行为。「打印全部」本来只打印完整解答，导出也不额外加入同逻辑／按逻辑拆解。
- 入口：
  - 页面按钮：`src/host/exercise-bank.js` 的 `renderExerciseBankHtml`，沿用 `.bank-printbtns` 与现有两个打印按钮同组、同字号、同交互；不是另起一行，主栏与分栏共用同一份页面和响应式布局。
  - 按钮脚本：`src/host/exercise-bank-assets.js` 的 `BANK_SCRIPT`：按钮发 `pdfdesk:artifact-export-pdf`，只等父级回 `pdfdesk:artifact-export-pdf-result`，并恢复按钮状态／标题；共用题库脚本里的新变量与函数只服务带 `data-bank-export-pdf` 的按钮。
  - Host：`src/host/routes/artifacts.js` 新增 `POST /pdfdesk/artifact-pdf`；`renderArtifactHtml(...,{print:'all'})` 生成无阅读脚本的静态打印页；仅 `kind:'bank'` 允许导出，普通 Markdown 产物 422 `not-exercises`；实际打印复用现有 `htmlToPdf`（90 秒上限，503 no-browser／504 timeout）。
  - 客户端：`src/client/shared/api.js` 的 `downloadArtifactPdf` 负责同源 POST、解析 Content-Disposition 文件名并触发下载；`src/client/features/workspace/split.js` 的 `ArtifactHtmlStage` 只接受本 iframe 的导出请求，按当前 `bookId/code/name` 调用，不信任子页传来的路径；完成后向本 iframe 回结果。无新存储、无新 locale、无新依赖。
- 原因：用户指出教材习题页只有「打印全部／打印本页」，而通用会话题库已有 Chromium 导出；两者应走同一条路径，避免系统打印把字形转成矢量轮廓导致 PDF 体积过大且没有可检索文本层。用户同时要求新增入口融入已有分组，不另起一行，主栏与分栏效果一致。
- 契约：新增路由 `/pdfdesk/artifact-pdf` 并登记到 `test/arch/snapshot.json`（routes 143→144，clientEndpoints 121→122）；新增两条 `postMessage` 类型；`HTML_RENDERER_VERSION` 24→25，使旧习题缓存页下次打开自动重渲（旧 .html 不被原地修改）；均经用户先确认切片后实施。
- 验证：
  - `node test/exercise-bank.test.mjs` → 退出码 0，56 条（新增按钮顺序、同组样式、脚本消息、静态打印页 3 条）。
  - `node test/artifact-html.test.mjs` → 退出码 0，123 条（新增导出路由 POST-only／bad-name／非习题 422／未知章节 404、Host 静态导出页生成五条；版本断言更新为 25）。
  - `node test/workspace-split.test.mjs` → 退出码 0，358 条（新增 iframe 来源校验与下载调用 1 条）；`node test/html-tab.test.mjs` 69 条；`node test/chrome-autohide.test.mjs` 94 条；`node test/client-build.test.mjs` 16 条。
  - `node scripts/build-client.mjs --out client.js` → 退出码 0，3040.6 KB；`node scripts/arch-snapshot.mjs` → 0（144/3/1797/1797/53/122）；`node scripts/check-routes.mjs` → 0（33 files）；全仓 `test/*.test.mjs` → **205/205 文件通过**。
  - 真实无头 Edge 夹具（仓库外 `.dsh-scratch/exercise-bank-dev/export-check.mjs`）→ 退出码 0：静态页输出真实 PDF `print-all-chromium.pdf`，PyMuPDF 读得 **3 页／169011 字节／339 字符**，包含第 1–3 题、完整解答与待生成占位，确认有文本层；这是独立夹具，不是真实 DSH 窗口。
  - 截图（`.dsh-scratch/exercise-bank-dev/export-ui-*.png`）：1280/1600/1920 × 明暗 6 张，加 820 浅色与 760 深色窄宽度，共 8 张已人工查看；三档桌面宽度工具栏保持单行；窄宽度仍只有原有的两行响应式工具区，第三按钮留在原有按钮组内，无溢出重叠；深浅色正常。
- 风险／未覆盖：① 未重启真实 DSH，未点真实 DSH 分栏 iframe 中的下载按钮；结果消息、Blob 下载、no-browser 提示的浏览器交互只做静态断言与独立页面夹具，真机手测待用户。② 仅教材题库（`kind:'bank'`）可走新路由；普通 Markdown 文章不提供该入口。③ 导出页与现有「打印全部」一致只显示完整答案，不导出拆解／同逻辑／按逻辑面板。④ 无浏览器或超时由既有 Chromium 导出返回可读错误；子页只在按钮 title／临时文案显示失败，不设额外横幅。
- 给 CHANGELOG 的草稿：教材习题页多了一个「导出 PDF」按钮。它和查阅其它习题集一样，用本机浏览器生成紧凑、可搜索的 PDF，整份题目和解答一次带走；原有「打印全部」「打印本页」照旧。

## T-20261218-13 · 已付费 OCR 追加内嵌进 PDF：清缓存/重新导入后不再重复调用

- 用户可感知：OCR 成功后，结果除临时缓存外，还会写进该章 PDF 自带的附件 `pdfdesk-ocr.json`。页面、版式、书签和原有内容都不动；清掉 `.pdfdesk/cache/`、改书名/章名或重新导入同一份 PDF 后再检查 OCR，会直接读回已付费结果，不再次请求 OCR。已有的 `ocr.json`／`ocr.md` 在正常 OCR 检查或启动时免费迁入 PDF，不要求用户重新识别。新发起的 OCR 默认改为 rich layout（同价、较慢），一次保存文字及块坐标，后续做可搜索文字层不需二次购买。
- 入口：`src/host/ocr-vault.js`（新包格式、锚验证、Python 桥）、`tools/pdf_ocr_embed.py`（读/追加内嵌附件）、`src/host/ocr.js`（`loadOcrDurable`／`hydrateOcrFromVault`／`embedOcrCopy`，`createOcrService` 在 API 成功后写 PDF 并刷新缓存身份；旧缓存命中时补写内嵌包；默认模式改 rich）、`src/host/routes/ocr.js`（status/accept/start 读取优先走 durable，写入失败保留错误态）、`index.js`（注入 vault）。
- 原因：用户要求不浪费 OCR 费用；原结果只在可清空、且被迁移备份排除的 cache 里，按 PDF size+mtime 失效，重导入会把已付费页面再识别一次。用户已拍板接受追加写原 PDF、先内嵌复用旧纯文本、新 OCR 首次就用较慢的 rich layout。
- 契约：新增 PDF 内嵌附件名 `pdfdesk-ocr.json`（`format:1,kind:'pdfdesk-ocr',anchor:{bytes,sha256},data`；`sha256` 绑定追加前原始 PDF 的完整字节前缀；后续更新保留同一锚）；OCR 缓存 sidecar 加法增加 `embedded:{format:1,anchor}`，version 仍为 1，旧读取器忽略；任务快照加法增加 `embedError`；无新路由、无 locale、无 package 依赖、无新客户端构建。
- 写入边界：Python 工具先拒绝加密/带签名/只读 PDF；在源 PDF 同目录临时副本上 `embfile_add` + `saveIncr()`，验证原始字节前缀逐字节未变、页数不变、附件读回一致后才 `os.replace` 替换源文件。失败不改源文件；`embedOcrCopy` 在成功后才按新 stat 重写 sidecar。API 成功先写 cache，再写 PDF；写 PDF 失败时任务报 `embed-failed`（含已保存说明），下次 start 仍命中 cache、不再次计费。
- 验证：
  - `node test/ocr-vault.test.mjs` → 0，17 条：包格式/版本/锚拒绝；追加后 stat 身份刷新；普通命中不重写；删 cache 后读回；篡改源前缀拒绝；首跑只请求一次且 purpose=`rich_layout_recognition`；清缓存后再次 start 为 cached 且请求数仍 1；写 PDF 失败保留结果、下次不二次扣费。
  - 既有 `test/ocr.test.mjs` 63、`ocr-route.test.mjs` 30、`ocr-prefix.test.mjs` 38，全仓 `test/*.test.mjs` → **206/206 文件通过**（新文件计入）；`node scripts/check-routes.mjs`、`arch-snapshot.mjs` 通过。
  - 真实 Python/PyMuPDF 冒烟（仓库外 `.dsh-scratch/ocr-vault-smoke.mjs`，不联网）→ 0：样例两页 PDF 181628 → 182662 字节，原前缀保留，中文 rich 页文本/块框写入、更新后读回正确，锚稳定。`.dsh-scratch/ocr-e2e-smoke.mjs` 用假 OCR 传输跑真实 `createOcrService` + Python 工具 → 0：首跑 `calls=1`、`mode=rich_layout_recognition`、附件标记存在；删 cache 后 `cached:true` 且 `calls` 仍 1；旧 sidecar 迁移 `calls=0`、写入包且身份刷新。
- 风险／未覆盖：① **未发真实 OCR 请求**，rich layout 返回的块框是否够逐行对齐、真实服务耗时/限额需下一片付费小样验证；② 目前只有 OCR 路由/服务读取链会主动从 PDF 补水；其它直接调用 `loadOcr` 的文本工具在缓存刚被清且尚未经过 OCR 检查时仍可能回到旧来源，不会触发重复计费，但尚未统一接入；③ 锚绑定完整原始字节前缀，任何非追加式的整 PDF 重存/优化会使旧包失效（安全拒绝，不误用）；页级内容指纹与整书/分章同步尚未做；④ 未生成隐藏文字层、未改索引/书签 UI；⑤ 加密/签名/只读三种拒绝分支只按工具代码审阅，未在真实加密/签名样本上实测；⑥ 未重启真实 DSH、未提交发布。
- 给 CHANGELOG 的草稿：OCR 结果现在会保存进 PDF 本身。清理缓存或搬动书库后，插件直接读回已有识别结果，不再为同一批页面重复付费；已有的识别结果也会自动迁入，新识别一次获取文字和位置，为之后可搜索的 OCR PDF 做准备。

## T-20261218-14 · rich layout 真实块格式修正 + 不可见文字层 + 其它读取链恢复内嵌 OCR

- 用户可感知：新跑出的 rich OCR 成功后，PDF 自己就带上一层不可见文字——在普通阅读器里可以搜索、选中、复制中文正文，扫描图的外观不变，不需要额外点击或再调用模型。原文里的「定义」「附注 9」「命题 2」等不再被洗掉，也不会混入 `text`／`image` 这类布局类型名。清缓存后，`pdf_text`／`pdf_find`、通用书库只读工具、章节前缀/来源读取也会从 PDF 内嵌 OCR 恢复，不再只有 OCR 按钮那条链认得。
- 入口：`src/host/ocr.js` 的 `parseOcrPage`（识别真实 `<｜ref｜>text<｜/ref｜><｜box｜>…` 块：标签是块类型、后面才是正文；保留旧标签样本兼容；`image` 不进正文；`image_caption` 去 `<center>`）、`embedOcrCopy`（把工具写的 `layer` 元数据带回 sidecar）；`tools/pdf_ocr_embed.py` 的 `add_invisible_text_layer`（对 `text/title/equation/image_caption` 等块按归一化框插入 `china-s` 字形、render_mode=3，字号 11→4 收缩到放得下；跳过无法放置的块并记数；`layer:{format,pages,blocks,chars,skipped}` 随包保存）；新 OCR 写包时同一增量修订里写文字层；已有 layer 不重复叠加，后续重识别/补页把旧 layer 标 `stale:true`。
- 读取链：`createTextTools`、`createGeneralLibraryTool` 接收 `vault`，改用 `loadOcrDurable`；`routes/chapter.js`（`scanOcrText`、`chapter-prefix`）和 `routes/translation.js`（`ocrTranslationReference`，新参数可选、旧调用不变）也走 durable；`index.js` 向三个工厂注入同一个 `ocrVault`。`loadOcr` 仍是纯缓存读取器，供测试和已确认缓存路径使用。
- 原因：接上 2026-12-18 的真实 rich 输出样张后才发现真实格式是“类型在 ref、正文在其后”，旧解析器会把每块类型名当成正文；只把包嵌进去而不恢复读取链也会让清缓存后的文本工具看不到已付费结果。用户要求继续做。
- 契约：无新路由／无 locale；OCR sidecar 在 `embedded` 之外加法带 `layer`；内嵌包的 `data.layer` 也是加法字段；`ocrTranslationReference` 末尾两个可选参数向后兼容；`createTextTools`/`createGeneralLibraryTool` 的 `vault` 依赖可选；无 package 变化、无客户端变化。
- 验证：
  - `node test/ocr.test.mjs` 63→65 条（新增真实 rich 块 kind／正文分离／图片块不进正文 2 条）；`node test/ocr-vault.test.mjs` 17 条；`ocr-route` 30、`ocr-prefix` 38、`chapter-prefix`、`chapter-source-route`、`translate-ocr-reference`、`general-library-tool`、`tools` 均 exit 0；全仓 `test/*.test.mjs` → **206/206 文件通过**，`arch-snapshot`、`check-routes`、`py_compile` 均 exit 0。
  - 历史真实 rich 样张离线验证（仓库外 `.dsh-scratch/ocr-rich-layer-smoke.mjs`，假传输返回 `.dsh-scratch/ocr-probe/out-pdf-rich.json`，不发起付费请求）→ exit 0：样张解析为 10 块（`text,image,image_caption,equation`），正文不含类型名；写入后 `layer.pages=[1]`、`blocks=9`、`chars=1207`、`skipped=0`；PyMuPDF 从 PDF 抽取 **1761 字符**，可搜到「一致连续性」「附注 9」「命题 2」「傅里叶级数的积分运算」，无原始 `<｜ref｜>` 标记；PDF 72dpi 渲染前后完全相同，原字节前缀保留，页数 1；真实 `createOcrService`+Python 工具链路只调用一次 OCR。
  - 早先 `.dsh-scratch/ocr-e2e-smoke.mjs` 在加入文字层后再跑仍 exit 0：首跑 calls=1、mode=rich；删缓存 start=cached 且 calls=1；旧 sidecar 迁移 calls=0。
- 风险／未覆盖：① **仍未真实调用付费 OCR**；用于验证的是 2026-12-14 留存的真实 rich 输出样张，当前 paid API 的耗时/返回可能变化，需真机跑一页；② 文字层由 `china-s` 标块坐标插入，搜索/复制中文正文已证；公式是 LaTeX 源码近似放入，贴出不是排版公式，块内高亮粒度与框精度仍未真机确认；③ 已带文字层的旧 PDF 上重跑整章 OCR 或补页不会重写旧文字层，只标 `stale:true`，搜索文本可能还是上一版；④ 纯文本旧 OCR 没有坐标，不生成文字层，只内嵌复用；⑤ 无 OCR 的 `notes.js`／`note-task.js` 仍是直接读缓存 sidecar 的边角（不会触发计费），未统一接入；⑥ 索引、书签 UI、整书/分章页级同步未做；⑦ 本轮是本地提交，未重启真实 DSH。
- 给 CHANGELOG 的草稿：新的扫描章节识别完成后，PDF 里会自带一层看不见的文字，普通阅读器也能搜索和复制；识别结果、恢复和文字层放在同一次写入里。清缓存后，问答和阅读工具也会直接读回 PDF 里的 OCR，不会让已付费的结果“消失”。

## T-20261218-15 · 真实 rich OCR 请求基准 + 隐藏文字层复制为连续 LaTeX

- 用户可感知：在带 OCR 文字层的 PDF 上选中、复制数学文字时，拉丁字母和公式命令不再被逐字拆开（旧层会得到 `\ p i` 之类）；内联 `\(...\)`、行间 `\[...\]` 或 `$...$`/`$$...$$` 保留 LaTeX 定界符，中文正文仍可搜索、复制。页眉、页码、脚注也进入可搜索层；扫描页外观不变。
- 真实请求（用户明确授权，**仅此一次、仅一页**）：2026-12-18 用 `.dsh-scratch/ocr-probe/p38.pdf` 对 `https://api.deepseek.com/v1/tools/ocr` 发起一次 `rich_layout_recognition`。HTTP 200，**耗时 2619 ms**；请求 id `ocr-fb1929a8-0fe9-4b67-a174-3f0e896da69e`；`page_count:1`，`finish_reason:stop`，`usage:{input_tokens:335, output_tokens:1130, total_tokens:1465}`；按项目记录的 ¥1.5/1000 页估算本次约 **¥0.0015**。原始返回仅保存在仓库外 `.dsh-scratch/ocr-probe/out-real-20261218-rich.json`，未把密钥写入任何文件或日志。
- 真实返回分析：21 块＝`page_number:1`、`header:1`、`text:6`、`image:4`、`image_caption:5`、`equation:1`、`list:1`（空容器）、`page_footnote:2`；`parseOcrPage` 取到 1502 个正文/公式字符，所有类型名已剥离。`list` 容器无正文，后续正文块独立存在，不丢文；图片块 4 个按设计不入字层；其余 16 块全部进入文字层，1 个空 `list` 记入 skipped。
- 入口：`tools/pdf_ocr_embed.py`：`LAYER_MATH` 纳入 `\(...\)` 与 `\[...\]`；`layer_tokens` 以“非 ASCII/中文用内建 `china-s`，ASCII/LaTeX 用内建 `helv`”拆分绘制，数学定界符内部不换行；`layer_placements` 用 `get_text_length` 排在同一基线并用框宽高决定字号（11→4）。没有引入系统字体／fontTools，不把 PDF 撑大；层元数据 `font:'china-s+helv'`、`blocks`、`chars`、`skipped`。此前 T-14 的 `china-s` 全量绘制已被本单元取代。
- 验证：
  - 用刚取得的真实返回、**假传输不再次调用 API** 跑 `createOcrService` + 真实 Python 工具 + 原 p38 PDF（`.dsh-scratch/ocr-rich-layer-smoke.mjs`，被改成读取 `out-real-20261218-rich.json`）→ exit 0：服务 `state:done`、calls=1（脚本内假传输）、`embedError:''`；字节前缀保留；`layer.pages:[1], blocks:16, chars:1487, skipped:1, font:'china-s+helv'`。
  - PyMuPDF 从成品抽出 **1541 字符**；「一致连续性」「命题2」「傅里叶级数的积分运算」「克雷洛夫」均可搜；无原始 `<｜ref｜>`；`hasFragmentedLatex:false`、`hasLatexDelimiter:true`、`hasContiguousCommand:true`（`\\int_` 或 `\\int _` 连续）；72dpi 前后渲染像素完全相同、页数 1。
  - `python -m py_compile tools\pdf_ocr_embed.py` → 0；全仓 `test/*.test.mjs` → 206/206；未改路由/快照。
- 风险／未覆盖：① 仅做了一次真实请求、单页 `finish_reason:stop`，不能代表全书各版式；返回真值可作为后续金样本。实测 2.6 秒/页，现有 10 页/批与 200 秒超时余量充足，但真实长章节未测。② 复制内容是 OCR 返回的 LaTeX 源码（`\(...\)`/`\[...\]`），不是排版后 Unicode 数学符号；用户需开启 Markdown/LaTeX 粘贴环境才能 render。③ 只保证阅读器文本抽取（PyMuPDF）与选中文本流；不同阅读器复制行为可能略有差异，未做真实阅读器鼠标拖选 E2E。④ 旧版 `china-s` 文字层（若已生成）不会自动重写；当前测试用新输出从空白 PDF 生成。⑤ 未解决 stale 层替换、笔记门禁直接读缓存、整书/分章同步、索引和书签 UI。
- 给 CHANGELOG 的草稿：扫描 PDF 识别后，复制其中的公式得到的是连续可用的 LaTeX 源码，不再是拆开的字母和反斜杠；页码、页眉和脚注也能搜到，页面看起来完全没变。

## T-20261218-16 · 隐藏文字层可刷新 + 笔记门禁/任务读取内嵌 OCR

- 用户可感知：同一份 PDF 重新识别、补页或重试后，搜索/复制会使用新一版 OCR 文字，旧版隐藏文字被停用，不会新旧两份同时出现；若遇到无法安全拆卸的旧文字层，则保留旧层并明确标 `stale`，不会暗中叠加。清掉缓存后，笔记页的「为什么不能生成」提示、笔记预览/开始任务的门禁，也可从 PDF 内嵌存档恢复已付费 OCR。
- 入口：
  - `tools/pdf_ocr_embed.py`：`strip_previous_layer()` 按 `layer.streams` 记录的内容流 xref，只从各页 `/Contents` 数组移除本插件上一次加的流；先验证所有旧流仍存在，否则不动；`add_invisible_text_layer()` 记录新流；重写时走“移除旧层→按最新 OCR 包重建”，成功后 `layer.stale` 不再标记。无法证明归属的旧层（无 `streams`）不强行拆，继续标 `stale:true`。同字体同一基线的连续文本合并为一次 `insert_text`，一层内容流从约 791 降到约 192。
  - `src/host/note-task.js`：`readOcrCandidate()`/`chooseNoteText()` 增加可选 `vault,source`，缓存缺失时调用 `loadOcrDurable` 并重算质量门；`readNotePreviewSource()` 接受 `vault` 与 `chapterPdf`（可解析原文路径）；absorb/answer/locate 三个内部预检也透传。
  - `src/host/routes/notes.js`：`ocrGateReport()` 走 durable 读取并接受 `vault/source`；5 处 `readNotePreviewSource` 调用及 `startNoteTask` 调用传入 `chapterPdf`、`options.ocrVault`。旧测试不提供 `chapterPdf`/vault 时保持原行为。
- 原因：T-14/15 已标出两个收尾缺口；用户要求继续。刷新文字层必须处理 PDF 追加历史里旧文字仍可提取的问题；笔记链路直接读缓存会让“清缓存不丢 OCR”在笔记页出现空窗。
- 契约：无新路由/locale/依赖。内嵌 `data.layer` 加法有 `streams`；sidecar `layer` 继续是派生元数据；`startNoteTask` 输入与内部 `readNotePreviewSource` 调用增加可选 `vault`，旧调用不变。
- 验证：
  - `node ..\.dsh-scratch\ocr-layer-refresh-smoke.mjs`（真实 `out-real-20261218-rich.json`，假嵌入重跑不联网）→ exit 0：首次 layer blocks=16/chars=1487；替换文字后第二次 `stale:false`；PyMuPDF 抽取 `一致连续性` 已消失、新短语出现且**仅 1 次**、新公式标记存在、`int_` 连续、原页面 72dpi 渲染不变、原字节前缀保留；旧层记录的全部流被成功停用，新一层使用 192 条内容流。
  - 同脚本分组后一层内容流 791→约 192，`ocr-rich-layer-smoke.mjs` 的首次写入、中文搜索、LaTeX 连续性、渲染不变仍 exit 0。
  - `node test/note-html.test.mjs` → 123/123；`note-task.test.mjs` → **381/381**（全套首跑曾遇到一次 Windows 临时文件 `rename EPERM`，单独重跑及再跑全套均通过）；**全仓 `test/*.test.mjs` 复跑 206/206 文件通过**。`ocr.test` 65、`ocr-vault.test` 17、`ocr-route` 30、`ocr-prefix` 38 均过；`py_compile`、`check-routes`、`arch-snapshot` 通过。
- 风险／未覆盖：① 重写会在 PDF 里保留不再被页引用的旧字体/旧流历史，文件随每次重识别增长（首次追加例 335KB→约 458KB；第二次约 581KB，未做垃圾回收）；② 没有 `streams` 的旧版文字层无法安全拆卸，只标 `stale`，需新生成一次或另做重写工具；③ 仍无真实阅读器鼠标拖选 E2E；④ 真实 DSH 重启与旧 OCR 真数据手测未做；⑤ 整书/分章页级同步、索引/书签 UI 仍未做。
- 给 CHANGELOG 的草稿：重新识别一页后，PDF 里能搜到的也是新文字，不会同时翻出旧版本；清理缓存后打开笔记页，也能从 PDF 内部的 OCR 存档恢复判断和预览，不用再付一次钱。

## T-20261218-17 · 拆分时子章节继承原书已有 OCR 包与隐藏文字层（父→子）

- 用户可感知：原书已经 OCR 过再拆章，拆出的每个章节 PDF 自带对应页的 OCR 数据与可搜索/复制文字层，打开章节就能搜，不需要再为这些页付一次钱；拆分动作本身不调用 OCR、不联网。
- 入口：`tools/pdf_ocr_embed.py` 新增 `inherit_to_part(source_path,target_path,start,end)`：读父包，取 `start..end` 页并重编号为 1..N，按子集重算 quality.coverage/needsReview；父 `layer` 去掉不可复用的 xref `streams`、标 `inherited:true`，避免在子文件里重复写层；新 anchor 绑定刚拆出的子 PDF 字节。`tools/split_pdf.py` 的 `write_parts()` 在 `part.save()`+close 后对每个生成文件调用一次；没有父 OCR 包或包损坏时静默跳过，不影响拆分。
- 原因：整书与分章共用 OCR 是用户原始要求之一；整书先识别、后拆章是目前代码能明确拿到页码范围的方向，先落这一半。
- 契约：无新路由、locale、存储键或客户端变化。子 PDF 内嵌包仍是 `format:1,kind:'pdfdesk-ocr'`，`data.layer` 加法包含 `inherited:true` 与空 streams；OCR 包页码相对子 PDF（1..N），原书依旧保留自己的页码。
- 验证：仓库外 `.dsh-scratch/split-inherit-probe.py`（真实 PyMuPDF、仓库样例 PDF、写入两页合成 OCR 后调用真实 `split_pdf.write_parts`，再拆成 1-1 与 2-2）→ exit 0：两个子包各只有 1 页且重编号为 [1]，文本分别「第一页继承」「第二页继承」，`layerInherited:true`、`streams:{}`；PyMuPDF 从两份子 PDF 都能搜到对应继承文字。`py_compile` 两个 Python 工具通过；无 JS 改动，Node 全仓前一轮基线 206/206。
- 风险／未覆盖：① 本轮只做 **原书→拆分件**；先拆章再 OCR 时回写原书、以及更新到其它同页拆分件（子→父/同级）尚未做；② 继承的文字层没有可拆卸流记录（`streams:{}`），若子章重识别会走已有 `stale` 保护、不会重复叠加，但不能自动替换掉继承层；③ 仅 `split_pdf.py` 拆出的 PDF 会自动继承；其它外部工具已生成的拆分件需靠后续“扫描匹配/同步”补；④ 继承依赖拆分时父 PDF 已有 OCR 包，父无 OCR 时无内容可传；⑤ 未重启真机。
- 给 CHANGELOG 的草稿：先认出原书的文字后再拆章，拆出的章节会直接带上对应的 OCR 结果和可搜索文字；拆书本身不产生新的识别费用。

## T-20261218-18 · 整书/分章双向 OCR 同步：章节识别回写原书与同页拆分件

- 用户可感知：先拆章再分别识别时，每一章识别成功后，对应页会按原书页码自动合并回原书 PDF，并同步给其它包含同页的拆分件；以后打开原书也能搜到这些页。反过来，整本识别成功后，已有拆分件会收到各自页码范围的那部分 OCR 与文字层。拆分范围外没有识别过的页不会凭空生成 OCR。同步都是本机写入，**不额外调用 OCR**。
- 入口：`src/host/ocr.js` 新增纯函数 `mergeLinkedOcrSidecar()`（子页 n 以 from-1 偏移合并为原书页、重算 coverage/needsReview）、`sliceLinkedOcrSidecar()`（把原书页切回子 1..N；无页返回 null）、`propagateLinkedOcr()`（读 `<书库>/分片/<书>/拆分清单.json`；源是 part 时合并回 `manifest.input` 原书并向其它 parts 写子集；源是原书时向每个 part 写子集）。`createOcrService` 在本章自身 `embedOcrCopy` 成功后调用它，失败仅记 `job.linkedError`，不回滚已写入的 OCR；快照加法 `linkedError`。`tools/split_pdf.py` 清单加法 `page_count`，为 coverage 提供全书页数。
- 原因：上一片只完成原书→拆分的继承；本章 OCR 回写原书和同页拆分件是用户“数据不止在章节，还要在原书”的核心要求，也是按页去重付费的最后一环。
- 契约：无新路由/locale/客户端变化。OCR 任务快照加法 `linkedError`；拆分清单加法 `page_count`（旧清单无此字段时以已有原书包/最高页码兜底）；内嵌包仍为 `format:1,kind:'pdfdesk-ocr'`。源章节包维持自己的页码；合并到原书时使用原书物理页；同步给兄弟件时重编号为各自 1..N。传给关联 PDF 的 sidecar 不带源文件的 `embedded`/`layer`，由目标文件重新建立自己的存档/文字层。
- 验证：
  - `node test/ocr-vault.test.mjs` 17→**20/20**（新增原书合并页映射/拆分重编号/空页集不造结果 3 条）。
  - 仓库外 `.dsh-scratch/ocr-link-smoke.mjs`（真实样例两页 PDF、真实 `split_pdf.py` 拆成 1-1 和 2-2、真实 Python 包读写、假 OCR 传输不联网）→ exit 0：
    - 拆章情形：识别 c00（第 1 页）后原书包只有 `[1, 第一章识别]`；再识别 c01（第 2 页）后原书包为 `[1, 第一章识别]`、`[2, 第二章识别]`，calls=2（各页只请求一次），`linkedError` 均空；PyMuPDF 从原书文本层抽出两段识别文字。
    - 整本情形：先拆两章、再对原书做 2 页假 OCR，calls=1；两个已有拆分件分别拿到重编号 `[1, 原书一页]`、`[1, 原书二页]`，`linkedError` 空。
  - `py_compile` 两个 Python 工具、`node --check src/host/ocr.js`、`check-routes`、`arch-snapshot` 通过；无新路由/语言键，快照不变。
- 风险／未覆盖：① 只按 `split_pdf.py` 写出的 `拆分清单.json` 关联，外部工具或手工移动/改名后的拆分 PDF 不能自动同步；后续页内容指纹扫描可补；② 合并到原书会重写整包及重建原书已有层，文件继续累积增量（未 GC）；③ 章节更新同步给兄弟件时，若兄弟件已有不可拆的继承层，文字层会被标 stale、OCR 包是新版；④ 原书被外部修改导致 anchor 失配时同步失败，任务仅记 `linkedError`，已付费源章结果仍安全；⑤ 未重启真机；索引/书签 UI 未改。
- 给 CHANGELOG 的草稿：同一本书先识别哪一章都一样：先拆后认，结果会回到原书并同步到含同页的章节；先认原书，已有章节也会自动得到对应页的文字。只有真正未识别的页才会请求 OCR。

## T-20261218-19 · 按页面内容指纹识别同页已付费 OCR（不依赖文件名或清单）

- 用户可感知：即使章节是外部工具拆的、改过名，或清单已经丢了，只要其中某份 PDF 的页面已经被 OCR，再次对另一份含同样页面的 PDF 检查 OCR 时，会直接采用原书/其它拆分件的已付费结果并生成文字层，不调用 OCR。真实整书/拆章样张测试里调用次数为 **0**。
- 入口：`tools/pdf_ocr_embed.py` 新增 `page_fingerprint()`（72dpi 灰度渲染像素的 SHA-256，不受不可见文字层影响）、`ensure_fingerprints()`（写包时为缺指纹的页补上并存入页记录）、`match_packages()` 与 CLI `match <target> <candidate...>`；`src/host/ocr-vault.js` 的 `match()` 封装。`src/host/ocr.js` 新增 `peerOcrCandidates()`（同书 `整本/`、`分片/<书>/`、拆分清单 input 里的 PDF）、`matchedOcrSidecar()`（只有覆盖目标全部页才构造可采用的 sidecar，按页号排序、cost=0）和 `createOcrService.start()` 的预检：本章无已有 OCR 且非 force 时，先按内容匹配，全页命中就用 `embedOcrCopy` 写入目标（包+隐藏文字层），返回 `cached:true,reused:true`；匹配失败或仅部分命中则照原流程请求 OCR，错误绝不阻断正常 OCR。
- 原因：上一片用拆分清单完成有清单的双向同步；用户目标还要求不依赖拆分来源也能按页共享。页内容指纹直接回答“这两页是不是同一页”，并把新包与目标 PDF 自己重新绑定（不是复制来源锚）。
- 契约：无新路由/locale；`createOcrService` 返回值快照加法 `reused`（仅采用时）；内嵌包每页加法 `fingerprint` 字段（旧页可缺，读取时按当前渲染补）；`embedOcrCopy` 的 sidecar 页记录保留包内新写的 fingerprint。无客户端/存储键变化。
- 验证：
  - `node test/ocr-vault.test.mjs` 20→**22/22**（新增全页 adopted 排序/cost0/coverage 与部分命中不冒充完整 OCR）。
  - 仓库外 `.dsh-scratch/ocr-match-smoke.mjs`（真实样例 PDF、真实 `split_pdf.py` 与 Python 工具、假 OCR 传输不联网）→ exit 0：先拆出两章（此时无包），再给原书写入含两页的 OCR 包（指纹自动写入），对拆出的第 1 章启动 OCR服务：`matchProbe` 用内容指纹找到原书第 1 页；返回 `state:done, cached:true, reused:true, calls:0`；子章包得到 `[1, 匹配第一页]`、带新文字层，PyMuPDF 抽取子页有「匹配第一页」、无「匹配第二页」。没有按文件名或清单继承（清单存在但子件是在父包写入前拆出的，不共享包）。
  - `py_compile`、`node --check` 通过；改动了 Node 源码，需跑全仓测试（见下条）。
- 风险／未覆盖：① 仅当匹配覆盖目标**全部页**才自动采用；部分页命中仍走整章 OCR，尚未做只识别缺页的增量合流；② 候选扫描范围限同一本书的整本与分片目录（+清单 input），跨书库/跨目录匹配未做；③ 指纹是 72dpi 灰度像素哈希，只对视觉相同页可靠；页面被重压/带不同水印会视作不同，宁可漏配不会错配；④ 旧包无 fingerprint 的候选页在 match 时现算；⑤ 没有改索引/书签 UI，也未重启真机。
- 给 CHANGELOG 的草稿：同一页内容不管来自原书还是重新拆出的章节，只会被 OCR 一次；即使章节文件被别的工具拆出或改过名字，插件也能认出它认识的那一页，直接带上文字层。

## T-20261218-20 · 部分页已有 OCR 时只识别缺页，失败或重启后续跑不重复计费

- 用户可感知：两页里只有一页在别的 PDF 中识别过时，插件会先保留那一页的现成结果，只上传并识别缺的那一页；进度和本次费用也只算缺页。中途失败、取消或 Host 重启后再次开始，仍只补缺页，不把半成品当成“已完成缓存”，也不会通过笔记的 OCR 门禁。
- 入口：`src/host/ocr.js` 的 `matchedOcrSidecar()` 现在对至少命中一页的情况返回局部 sidecar（只含有结果页，`quality.coverage = 有文本页数 / 目标总页数`，并把缺页并入 `quality.needsReview`）；新增导出 `missingOcrPages()`；`mergeOcrPages()` 合并时按目标总页数重算 review 并清除旧 `embedded/layer` 元数据，再由 `embedOcrCopy()` 写回完整包与重建后的文字层；`createOcrService().start()` 把缺页作为待识别列表，先缓存/尝试内嵌已匹配页，再复用分批切页、缺页重试、`mergeOcrPages` 路径（费用只记本次 `billed` 页），遇到不齐全的缓存不再直接返回 `cached:true`；整页内容匹配但写 PDF 失败时返回 `error` 并保留缓存，不再落入付费 OCR。`src/host/routes/ocr.js` 的 `status` 只有页号齐全的 sidecar 才回答 `done/cached`，局部 sidecar 返回 `native:'low'` 让客户端继续发起补齐。
- 原因：上一提交只在“全部页命中”时采用免费结果，部分命中直接回退整章 OCR，已匹配页因此被重复上传计费（仓库外复现：旧版上传 `two-pages.pdf`、billed 2 页、¥0.003；修复后上传 `p2-2.pdf`、billed 1 页、¥0.0015）。另外，旧合并在新包中保留上一版 `layer`，会让 Python 认为层已生成而跳过重绘；局部页先落盘时更会留下半页文字层，因此合并后必须去掉临时元数据，让工具按 PDF 内旧流记录剥离并生成全量文字层。
- 契约：无新路由、locale、存储键或包格式，无客户端改动。`ocr.js` 新增导出 `missingOcrPages`（加法）；`matchedOcrSidecar` 对部分命中的返回值由 `null` 改为局部 sidecar；既有 `quality.needsReview` 字段加入“尚未识别的缺页号”，完整旧 sidecar 行为不变。部分命中会先写一次局部增量修订、完成后再写一次最终修订（未 GC，沿用现有追加式方案）。
- 验证：
  - 复现脚本 `.dsh-scratch/ocr-partial-repro.mjs`：修复前 `uploads:["two-pages.pdf"], billedPages:2, cny:0.003`；修复后 `uploads:["p2-2.pdf"], billedPages:1, cny:0.0015`，两页文本均为正确来源。
  - `node test/ocr-vault.test.mjs` → exit 0，**33/33**：局部覆盖按总页数（1/2=0.5）、缺页入 review、9/10 命中（coverage 0.9）仍不能过门禁、合并后覆盖率/费用/旧层元数据清理、只上传缺失页、先局部后最终写两次、完整命中的写入失败不调用 OCR、失败后重启只补 1 页且只计 1 页。
  - `node test/ocr-route.test.mjs` → exit 0，**31/31**：新增“Host 重启后局部 sidecar 不报 done/cached，且仍报扫描 `native:'low'`”。
  - `node test/ocr.test.mjs` → exit 0，**65/65**（既有整章/补页/重试图层路径未回归）。
  - 语法与契约：`node --check index.js` 和全部 `src/host/*.js`、`src/host/routes/*.js` 通过；`node scripts/arch-snapshot.mjs` → `snapshot ok (routes=144 source=modules prefix=3 zh=1797 en=1797 localStorage=53 endpoints=122)`；`node scripts/check-routes.mjs`、shelf-tree/client-modules/hook-bindings/shelf-actions/settings-tabs/events/figure-types/tools 架构测试均 exit 0。
  - 全仓 `test/*.test.mjs`：**206/206 文件通过**，exit 0。
  - 真实 Python/PyMuPDF、假传输不联网的仓库外冒烟 `.dsh-scratch/ocr-partial-smoke.mjs` → exit 0：真实两页样张复制一份作为带第 1 页包的候选，另一份只命中第 1 页；`slice [2,2]`、上传 `p2-2.pdf`、OCR 调用 1 次、任务 `done/total=1/cny=0.0015`；最终包页 `[1,2]`、coverage 1、cost pages 1、layer pages `[1,2]`、blocks 2、stale false、文字层逐页各出现 1 次，且 72dpi 渲染与原件相同。既有 `ocr-rich-layer-smoke`、`ocr-layer-refresh-smoke`、`ocr-link-smoke`、`ocr-match-smoke` 同时复跑均 exit 0。本单元未发起任何真实 OCR 网络请求。
  - 仓库外 `check-keys.mjs`（missing zh/en: none）、`check-deps.mjs`（declarations tracked: 9、forward references: none）exit 0；`host-test.mjs` 在其自建 scratch 夹具的备份恢复步骤 `rename` 到 `讲义.pdf` 处三次均报 Windows `EPERM`（即使 danger-full-access；单独对该文件做 rename 探测成功，栈只经过未改动的 `backup.js`/scratch 夹具，不涉及本单元 diff），**该脚本不判通过**，未据此放行本单元。
- 风险／未覆盖：① 部分命中的目标会追加两次增量修订（局部→最终）并累积旧流对象，文件体积增长沿用既有未 GC 限制；② 复用的匹配页若原本被标为 `finish !== 'stop'` 会保留原标记并被门禁拦住，本次只识别缺页，不会顺手重买这些页；③ 自动续跑依赖客户端在 `status` 看到 `state!=done` 且 `native:'low'` 后调用 `start`，未重启真实 DSH 做浏览器手测；④ 仅按同书既有候选扫描，跨书库/索引未做；⑤ 单章或整本缺页数超过对应 OCR 上限仍按原上限拒绝，未调整上限。
- 给 CHANGELOG 的草稿：一章节里有些页以前 OCR 过、有些还没有时，现在只识别尚未识别的页并只收这些页的费用；中途失败或重启后会继续补缺页，已付费的页不会重复扣费。

## T-20261218-21 · 译文按页面内容指纹跨原书/拆章复用，不再重复调用翻译模型

- 用户可感知：同一书库内，原书某一页已经翻译过，再翻译含同一页的拆分章节时直接复用该页译文和逐块对应，不再上传页面图或调用翻译模型；模型、目标语言、提示词版本或 OCR 页文本改变时该页自动失效，不会误用旧译文。换字体/重排仍只读已保存译文，不重译。
- 入口：`tools/pdf_ocr_embed.py` 新增 `fingerprints <pdf>`（复用 72dpi 灰度页面指纹，不要求 OCR）；`src/host/ocr-vault.js` 新增 `fingerprints()` 封装。新增 `src/host/translation-pages.js`：`translationIdentity()` 生成页面指纹＋目标语言＋模型＋提示词版本＋OCR 文本 hash＋归一化源块 hash 的键，`makeTranslationPageRecord()` / `applyTranslationPage()` 存可移植译文并在本地块上重建 md，`readTranslationPage()` / `writeTranslationPage()` 原子读写并复查身份。`src/host/translate-job.js` 的 `startChapterJob()` 在创建页面图/调用模型前查询共享页缓存，命中则写本地 `page-NNN.blocks.json` 并跳过该页 AI；成功后写共享记录，写缓存失败不影响本章本地结果，整页回退也可共享但明确 `blocks:null`。`src/host/routes/translation.js` 的 `/translate-chapter` 传入真实页面指纹与 `<库>/.pdfdesk/translation/.pages` 根；`state.translationCacheHits` 为加法观测字段。
- 原因：旧缓存只有 `<书>/<章>/page-NNN.md` 页码键，原书与拆分件同页各花一次模型调用；页码也会在拆分后重排。新键改用页面内容，并把书签式的块 id/本地页码从共享记录中剥离，读取时按本地块重新绑定。
- 契约：无新路由/locale/包格式；新增库内派生缓存目录 `<库>/.pdfdesk/translation/.pages/`（可删，进入现有清译文缓存范围）；`createOcrVault` 新增 `fingerprints` 方法（加法）；`startChapterJob` 新增可选 `sharedCacheRoot` / `pageFingerprints` 与 job 加法字段 `translationCacheHits`，不传时行为不变。未改字体设置或客户端。
- 验证：
  - 新增 `node test/translation-pages.test.mjs` → exit 0，**14/14**：原书/拆章键一致、源 id 忽略、模型/目标/OCR 文本/源块/指纹任一变化失效、路径只收定长摘要、记录往返、本地块重新绑定、源块变化不误配、损坏/异身份记录当 miss、整页回退记录、vault 指纹封装。
  - `node test/translate-ocr-reference.test.mjs`（exit 0）、`node test/ocr-vault.test.mjs`（33/33）、`node --check` 改动的 Host 文件通过。
  - 仓库外 `.dsh-scratch/translate-shared-cache-test.mjs`（真实示例 PDF、真实 `split_pdf.py`/PyMuPDF/TeX、假模型、不联网）→ exit 0：先翻译原书 2 页（2 次模型调用、2 张图、命中 0）；再翻译拆分出的原第 2 页副本（**0 次调用、0 张图、命中 1**），两处 Markdown 相同、两处块译文相同，本地块 id 从 `b-0002-01` 正确重绑为 `b-0001-01`。既有 `.dsh-scratch/translate-job-test.mjs` → `TRANSLATE JOB OK`（17 块基线/5 项对齐与最低字号断言全过）。
- 风险／未覆盖：① 共享缓存只覆盖同书库同页且指纹/源块完全一致；页面被重压导致像素变化仍会 miss，宁可多译不误用；② 命中会跳过 `ai.image()`，若旧环境把附件缺失当作问题需留意，但正常本地 `page-NNN.blocks.json` 与旧缓存路径一致；③ 跨副本共享只到译文文本/块对应，overlay 版式仍由副本本地生成；④ 未做真实模型 A/B，不改变任何提示词/默认发送图片行为；⑤ 尚未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：同一页在原书或拆分章节里翻译过一次，另一处就直接复用译文，不再重复调用模型；换字体只重新排版，不重译内容。

## T-20261218-22 · OCR 结构化块成为翻译主文本源（保留页面图做校验）

- 用户可感知：OCR 通过质量门的扫描章，翻译不再把扫描层乱码块喂给模型，而是把 rich OCR 的正文／标题／图注／脚注等块按原顺序结构化后作为主文本，页面图仍一并发送供模型核对公式与版式。页眉、页脚、页码、图片占位不进提示词；行间公式以 `[formula]` 标记交给模型“不翻译、仅原样返回或最小修复 OCR 的 TeX 语法错误”，不把 OCR 的损坏 LaTeX 直接灌进译文 PDF。未过门禁或没有 rich 块的页仍走原“原文字块＋页面图＋OCR 参考”路径。
- 入口：新增 `src/host/ocr-translation-source.js`（`ocrTranslationBlocks()` 归一化 bbox、过滤噪声与非法框、以页面指纹前缀生成稳定 id；`mergeOcrTranslationBlocks()` 按阅读序合回并保留缺失标记）。`src/host/translate-blocks.js` 的 `promptFor()` 新增 `ocrSource` 分支，仅 OCR 主路径加结构化说明与 `[formula]` 指引，普通路径 prompt 保持逐字节不变。`src/host/routes/translation.js` 抽取可信 OCR 页读取，新增导出 `ocrTranslationPages()` 返回通过质量门的 rich 块源；`/translate-chapter` 传入 `ocrStructuredPages`。`src/host/translate-job.js` 对有结构化源的页跳过 `pdf_blocks.py`，用 OCR 块翻译、把每块译文写回本地 `.blocks.json`，并在 job 中记录加法计数 `ocrStructuredPages`；公式/图注等块保留原文框供实验性覆盖层使用。
- 原因：旧翻译链每次仍从原 PDF 抽文字块；扫描页的原文字块常为私用区乱码或与 OCR 参考不对应，模型需要在两套互相冲突的输入间猜。rich OCR 已有干净的块类型与坐标，可直接做主源，同时保留页面图，先争取质量提升而不是先砍图省钱。
- 契约：无新路由/locale/包格式；`translate-blocks` 新增可选 `ocrSource` 入参（省略时旧行为逐字节不变）；`startChapterJob` 新增可选 `ocrStructuredPages` Map 与 job 加法字段 `ocrStructuredPages`；`routes/translation.js` 新增导出 `ocrTranslationPages`。**重要事实校正**：真实 rich 样页第 16 块 OCR 方程为 `\sum_{-\infty}^{\infty}^{\prime}`，原样送 XeLaTeX 会报 `Double superscript` 导致整份译文 PDF 失败；故没有按讨论稿“完全不送给模型”硬嵌原始公式，而是将公式单独标记、要求模型不翻译且仅在 TeX 明显坏时最小修复，原始公式仍留在 OCR 包不改。未做真实模型调用，质量是否提升尚待授权后 A/B。
- 验证：
  - 新增 `node test/ocr-translation-source.test.mjs` → exit 0，**12/12**：噪声/空块/坏框过滤、0..1000→归一化框、指纹前缀 id、公式分类、提示词保留页面图且仅带 OCR 结构化说明与 `[formula]`、不重复附加 OCR reference、按序合回与缺失不串位、仅公式页也能返回；质量门外的 flagged/纯文本页不进入结构化源。
  - `node test/translate-ocr-reference.test.mjs` → exit 0，19 checks（旧 prompt 逐字节兼容与门禁回归）；`node test/translation-pages.test.mjs` → 14/14。
  - 全仓 `test/*.test.mjs`：**208/208 文件通过**，exit 0。
  - 仓库外真实工具假模型冒烟：`.dsh-scratch/ocr-translation-source-smoke.mjs` → exit 0：用真实 rich 样页 21 块解析出 14 个待译块（含 1 公式），`ocrStructuredPages=1`、页面图仍发送 1 次、提示词含 `[formula]` 与原始公式、不含页眉“第十八章…”/页码“· 446 ·”、无重复 OCR REFERENCE，14 块全部落盘，真实 XeLaTeX 渲染任务 `status=done`。`.dsh-scratch/translate-job-test.mjs` 与 `.dsh-scratch/translate-shared-cache-test.mjs` 复跑均 exit 0。
- 风险／未覆盖：① 结构化 OCR 仍可能有错字/错公式；当前只靠页面图同发与提示词，没有真实模型质量对照，不能宣称质量已提升；真实 A/B 待用户授权后跑；② 公式标记交给模型可能被模型擅改（提示已要求只做最小修复），须在真实样本里人工核对；③ OCR 块只有框，没有印刷基线/行距，实验性覆盖层如用这些块可能不如原 `pdf_blocks` 精准；段落对读新 UI 已暂缓；④ 旧 PDF 文本层/无 rich 块页未走新路径；⑤ 未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：扫描章的翻译现在优先使用已识别好的结构化文字，并继续把原页面图交给模型核对，减少乱码块造成的误译；原书页眉页码等噪声不再干扰翻译，公式仍保持为 LaTeX。

## T-20261218-23 · 拆分继承层记录子件真实流 xref，重新识别时可安全替换旧文字层

- 用户可感知：从已 OCR 原书拆出的章节，重新识别该章后，搜索和复制会得到新的识别文字，不再停留在继承来的旧文字；不会把新文字层叠在旧隐藏文字层上（同一短语只出现一次），原书和其他拆分件不受影响。
- 入口：`tools/pdf_ocr_embed.py` 新增 `remap_inherited_layer_streams()`；`inherit_to_part()` 不再把 `layer.streams` 固定清空，而是用父包记录的隐藏层流字节，在 `split_pdf.py` 新保存的子 PDF 活动 `/Contents` 中找回收到的 xref（`insert_pdf` 会复制流但重编号）。只有父层记录了流且当前拆分范围涉及的每一页都能完整匹配时才写入映射，否则回退空表（保守 `stale`，不会把一半旧层当可拆）。`strip_previous_layer()` 与 `add_invisible_text_layer()` 本身未改。
- 原因：此前 `inherit_to_part` 把 streams 设为 `{}`，而子页物理上带着父页复制来的隐藏文字；再次识别时 `strip_previous_layer` 因没有 xref 可验证而返回 False，只标记 `stale:true`，不生成新层，旧文字继续可搜。实测父层 xref `36/37` 在子件各自变为 `4`，按流字节匹配可准确找回。
- 契约：无新路由/locale/包格式；继承层 `layer.streams` 从历史空对象改为子件实际内容流 xref 列表，`inherited:true` 仍保留；旧已拆子件的空 streams 不受影响，仍按原保守 stale 行为。
- 验证：
  - `python -m py_compile tools/pdf_ocr_embed.py tools/split_pdf.py` → exit 0。
  - 仓库外 `.dsh-scratch/split-inherit-probe.py` → exit 0：父层 `streams={"1":[36],"2":[37]}`，拆出子件分别继承 `{"1":[4]}` 且 `inherited:true`，页面里仍有继承文字。
  - 仓库外 `.dsh-scratch/inherit-layer-refresh-smoke.mjs`（真实样张、真实 `split_pdf.py`/包工具、假 OCR 传输、不联网）→ exit 0：子件拆出时 `streams {"1":[4]}`；以 `force:true` 重新识别 1 次后任务 `done`，`embedError/linkedError` 空，最终层 `stale:false`、`blocks:1`、新流 `[26]`；PyMuPDF 抽取旧短语 0 次、新短语 1 次（未叠层）。
  - 改动仅 Python 工具，无 JS 改动；已有 Node 侧 208 测试基线不受影响，将在下一个收尾批次复跑全仓。
- 风险／未覆盖：① 仅修复由 `split_pdf.py` 走 `inherit_to_part` 生成的继承层；升级前已拆出、包内 streams 为空的老子件不会自动修复，仍需重新拆或单独迁移；② 完全绕过本插件继承记录的外部工具重拆不在本修复内；若其物理复制了隐藏层但没带包，匹配写包时仍可能叠层；③ 只记录可完整匹配的层，部分匹配则保守回退旧行为；④ 未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：拆分出来的章节重新 OCR 后会正确更新可搜索文字，旧识别文字被替换且不会重复；继承了父书文字层的章节也能安全刷新。

## T-20261218-24 · 本地页指纹索引：同书 OCR 内容匹配不再每次重渲染，旧包缺指纹只补算一次

- 用户可感知：同一本书反复检查 OCR、拆分后补缺页或启动翻译缓存时，不再每次把整本 PDF 重新渲染一遍来算页指纹；已算过的页在当前进程和重启后都可复用。文件被外部改动后指纹自动失效并重算，绝不拿旧指纹错配页面。
- 入口：`src/host/ocr-vault.js` 的 `createOcrVault()` 新增可选 `indexFile`（插件数据目录下的派生 JSON）；内部 `fingerprints()` 先按 `path+size+mtimeMs` 查内存/磁盘索引，未命中才调用本地 Python `fingerprints`，写成 `{format:1, files:{<规范化路径>:{size,mtimeMs,pages:[sha256…]}}}` 并按顺序原子落盘；`match()` 改为在 JS 中用 `fingerprints()` 取得目标与缺指纹旧候选页的缓存摘要、再读候选已内嵌包建立 `fingerprint→{pdf路径,页}`，不再每次调用会重渲染的 Python `match`。`embed()` 成功后按新 stat 刷新索引，沿用旧页指纹并叠加包内新写的 fingerprint（只追加不改像素）；损坏/缺失索引当冷缓存重新建立。`index.js` 传入 `join(config.dataDir,'ocr-page-index.json')`。`peerOcrCandidates()` 仍只扫同书 `整本/`、`分片/<书>/` 与清单 input，不扩到跨书库。
- 原因：上一切换到按内容复用后，每次 OCR 预匹配都要重新渲染目标所有页并遍历候选；翻译指纹复用也会重复渲染。页像素指纹只与页面内容有关，适合作为可删派生缓存，但原书嵌入 OCR 后文件 stat 会变，必须识别“我们自己的追加”并延续原指纹。
- 契约：无新路由/locale/包格式；`createOcrVault` 可选 `indexFile`（省略时仅内存索引，行为兼容），插件数据目录新增可删派生文件 `ocr-page-index.json`。`match()` 返回形状保持 `{targetPages,matches:[{n,from,page}]}`，候选页对象仍带目标 `n` 与匹配到的 `fingerprint`。未改客户端。
- 验证：
  - 新增 `node test/ocr-vault-index.test.mjs` → exit 0，**10/10**：首次算指纹、内存命中、JSON 仅含路径与摘要、旧候选缺指纹补算一次、已带指纹候选不补算、重复匹配不再渲染目标/候选、新 vault 复用磁盘索引、embed 后新 stat 延续页指纹、外部改动失效重算、损坏索引可重建。
  - `node test/ocr-vault.test.mjs`（33/33）、`node test/translation-pages.test.mjs`（14/14）、`node test/ocr-translation-source.test.mjs`（12/12）均 exit 0。
  - 仓库外真实工具 `.dsh-scratch/ocr-match-smoke.mjs`、`.dsh-scratch/ocr-partial-smoke.mjs` 复跑均 exit 0（真实 PDF/PyMuPDF、假传输不联网）：内容指纹命中与部分缺页复用结果不变。
- 风险／未覆盖：① 索引是派生可删数据，不参与备份；删除或损坏最多重算一次；② 候选包仍需逐个读，没有做跨目录/跨书库扫描或全库内容索引，保持同书边界；③ 外部进程若在极短时间内写入等长内容且 mtime 四舍五入相同，理论上可能命中旧指纹（常规文件改动会变 size/mtime）；④ `index.js` 的依赖接线未单独测试，但实际插件加载与既有单测待最终全仓复跑；⑤ 未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：插件会记住已算过的页面内容指纹，同一本书再次复用 OCR 或翻译缓存时更快，不会反复渲染整本书；文件被改动后会重新校验，不会用错页。

## T-20261218-25 · 书签按页面内容身份在原书/拆章间共享，旧书签只读兼容、墓碑防复活

- 用户可感知：同一本书的原书和拆分章节里，某一页加的书签会在另一副本的对应页出现，页码显示为当前 PDF 的本地页码；在两个不同副本书里都能看到同一书签。书签改名/删除跨副本同步；在旧副本书签文件中已删除的书签不会下次重新冒出来。其他章节或别的书不会混入。
- 入口：新增 `src/host/page-bookmarks.js`：`fingerprintSequenceKeys()` 生成 `指纹:出现序号`（解决同一本书空白页/模板页指纹相同），`canonicalPageKeys()` 按拆分清单把子页映射回父书序列并用父序列计数出现序号，父/子指纹不符时给不可共享的私有键；`readSharedPageBookmarks()`/`writeSharedPageBookmarks()` 原子读写 `<库>/.pdfdesk/bookmarks/<书>/_shared.json`；`visibleChapterBookmarks()` 合并旧分章书签与共享书签、按 id 去重、墓碑过滤、换成本地页码；`applyChapterBookmarkList()` 把整表保存转为页身份写入，缺席的可见书签入墓碑，旧 id 不可复活。`src/host/routes/bookmarks.js` 的 `GET/PUT /pdfdesk/bookmarks` 在可用 OCR vault 指纹时走新共享流程，旧 `/bookmarks` 请求/响应形状不变；未提供指纹时保留原分章整表读写。
- 原因：旧书签只存在 `.pdfdesk/bookmarks/<书>/<章>.json`，原书与拆章页码不同、副本各自加书签会分裂；删除仅删当前文件，旧副本文件仍留着旧书签，直接并入会复活。新存储复用现有 bookmarks 目录（书重命名迁移已覆盖该目录），旧分章文件永不改写。
- 契约：无新路由/locale/包格式；既有 `/pdfdesk/bookmarks` GET/PUT 语义扩展为共享页身份结果与整表写入，返回 bookmarks 仍是 `{id,title,page,createdAt}` 并按本地 page 排序；新增派生/可迁移的共享存储 `_shared.json`（format 1；旧 `cNN.json` 原样保留）。未改客户端 UI（下一步抽屉会用同一 API）。
- 验证：
  - 新增 `node test/page-bookmarks.test.mjs` → exit 0，**17/17**：指纹出现序号、子件按父序列算出现序号、父/子不匹配私有键、无清单用本地序列；旧书签＋共享并集/同 id 去重/墓碑过滤/按本地页映射；保存晋升旧书签、缺席项墓碑；旧 id 不能通过 stale 列表复活；共享文件原子往返与坏文件读空；路由集成：原书两个同指纹页只对应正确 occurrence、子章只看到匹配项且页号换为 2、子章新增在原书看到、删除写墓碑、旧分章文件物理保留但已墓碑的 id 不再显示/不能因旧文件或重复提交复活。
  - `node --check` 新模块与改动的 `routes/bookmarks.js` 通过；全仓测试在本轮末统一复跑。
- 风险／未覆盖：① 只按同书拆分清单建立父子映射；无清单、跨书副本不共享（宁可不共享）；② 旧书签首次在本章再次保存时才可能被晋升为共享，纯打开不改写旧文件；③ 同一页在两边分别新建的旧书签因 id 不同会并存显示，按计划仅相同 id 去重；④ 书级共享上限 1000、墓碑最多 2000；⑤ 新抽屉 UI 尚未接线，旧居中弹窗仍可用新后端；⑥ 未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：同一本书的原书和拆分章节现在共用书签：在一处加、改名或删除，另一处对应页会同步出现或消失，旧分章书签继续可读且删掉后不会再冒出来。

## T-20261218-26 · 阅读位置按页面内容身份跨原书/拆章共享，最近一次阅读为准

- 用户可感知：在原书读到第 3 页，切到包含该页的拆分章节会落到该章的本地对应页；在拆分章节又往后读，回到原书会落在最新的对应页。不同副本书不会串位置；不包含该页的章节不会乱跳。原来每章各自的本地页码记忆照旧保留，共享位置不可用或读写失败时阅读不受影响。
- 入口：`src/host/page-bookmarks.js` 新增 `readingPositionFile()`、`readSharedReadingPosition()`、`writeSharedReadingPosition()`（`<库>/.pdfdesk/bookmarks/<书>/_position.json`，format 1，最新时间戳 wins，旧的延迟请求不能把位置移回去），并把页身份映射抽为 `chapterPageKeys()` 供书签与位置共用。新增路由 `src/host/routes/page-position.js`（`GET/PUT /pdfdesk/page-position`，GET 返回本章解析后的 `page` 或 null，PUT 校验本地页码后写规范化页键），在 `src/host/routes.js` 注册。客户端 `src/client/features/reader/chapter-data.js` 新增 `loadSharedReadingPosition()`/`saveSharedReadingPosition()`；`src/client/features/reader/panel.js` 的 `openReader()` 仅在无显式跳页目标、无产物名、非译文副本时异步恢复共享位置（带 token，任何用户翻页/滚动/关闭会取消，避免抢走刚做的跳转）；`readerPage()` 与 `readerVisible()` 在用户翻页/连续滚动时报告位置，读取/恢复程序跳转不回写；译文副本不参与。
- 原因：旧阅读位置只有 localStorage `pdfdesk:page:<书>:<章>` 分章键，原书与拆分件页码互不相通。新共享位置用与书签相同的指纹＋出现序号映射到同书系；写用服务器时间戳，避免旧请求覆盖新位置。
- 契约：新增 `/pdfdesk/page-position` 路由（GET/PUT，同源 PUT 校验，错误码 `bad-page`/`unknown-chapter` 等）；架构快照已按流程更新：`routes=145`、`clientEndpoints=123`，prefix=3、zh=en=1797、localStorage=53 不变，并已在本条说明。新增可迁移派生存储 `_position.json` 与书签共用目录。`client.js` 已重建（`npm.cmd run build:client`，3043.0 KB）。无 locale 新增。
- 验证：
  - 新增 `node test/page-position.test.mjs` → exit 0，**11/11**：无记录为 null、旧时间戳不倒退、坏文件读空；路由：原书第 3 页→子章本地第 2 页、不含该页的子章返回 null、子章后读第 1 页→原书第 2 页、子章读第 2 页（第二个同指纹出现）→原书第 3 页不误配第 1 页、越界页 400 且不移位、无 vault 时 `shared:false` 安全降级。
  - `node test/page-bookmarks.test.mjs` 17/17 仍通过；`node test/client-build.test.mjs` 16 checks、`client build ok`；`node --check client.js`、`node --check index.js` 等通过。
  - `node scripts/arch-snapshot.mjs` → `routes=145 … endpoints=123` 与更新后的 deliberate snapshot 一致；`check-routes` 通过。
- 风险／未覆盖：① 共享的是章级页码，不含页内滚动像素/段落偏移；同一页内滚到哪仍由本机浏览器原有行为管理；② 首次打开无显式目标时会先显示本地页码，再异步跳到共享页（通常很快，期间如用户主动操作则取消恢复）；③ 没有时间戳的旧 local page 与共享位置冲突时以服务器最新共享记录为准，可能覆盖本机更早的分章位置；④ 仅主阅读器单页/连续通过 `readerPage`/`readerVisible` 上报，独立分栏/特殊跳转入口未逐一实测；⑤ 未重启真实 DSH 手测。
- 给 CHANGELOG 的草稿：同一本书在原书和拆分章节之间会记住并共享最近读到的对应页：在原书看到哪一页，打开拆出的那一章会自动落在对应位置，反过来也一样。

## T-20261218-27 · 阅读器索引抽屉：一个 SVG 图标合并目录/书签/本地搜索，旧下拉与居中弹窗退役

- 用户可感知：主栏顶栏和每个分栏阅读区都只有一个索引图标入口（替换旧「定理1」下拉和「书签」文字按钮，不新增工具条行）。点开后在自己的阅读区左侧覆盖式展开抽屉，不挤窄 PDF 页宽；顶部搜索框，下方「目录 / 我的书签」两页，输入后显示聚合结果区。目录按节分组、当前所在节自动展开并高亮；单击只选中或折叠展开，不跳页；双击或按 Enter 才跳，跳后抽屉保持打开。书签页可直接加当前页、改名、删除，并沿用刚才的跨副本共享书签 API。搜索同时匹配目录、书签和已有正文，标注「目录／书签／正文」来源；点击结果跳页，全部本地、不调模型、不启动 OCR。
- 入口：新增 `src/client/features/reader/index-drawer.js`（`IndexDrawer`、`groupIndexRows`、`currentSectionOf`，portal 到所属 `.md-reader/.md-side` 根）；`src/client/features/reader/reader.js` 用 `IndexDrawer` 替换 `AddressChip` 并删除旧书签按钮；`side.js` 的旧定理 group box 换成同一 `IndexDrawer`，保留 side/pane 跳页写入；`src/client/app/panes/dialogs.js` 不再挂载旧 `BookmarkDialog`。`src/client/features/reader/chapter-data.js` 新增 `searchChapterText()`；新增只读路由 `src/host/routes/reader-search.js`（`GET /pdfdesk/reader-search?book&code&q=`，质量门通过的 OCR 文本优先，缺失时读缓存原生文字层，调用现有 `findInPages`，不联网/不扣费），在 `routes.js` 注册。`src/client/shared/locale.js` 中英各 +19 个索引 UI 文案；`theme.js` 增 `.md-index-*` 样式，只用既有 `--pdf-*`/`--dsw-*` 令牌，字号 12/13/15，间距 4 的倍数，1px 描边、最多一档阴影，无渐变/动画，无新硬编码颜色。`client.js` 已重建。
- 原因：旧 AddressChip 是平铺菜单、单击直接跳且只占主栏；书签是居中弹窗，两个入口割裂；阅读器内无全文搜索 UI（原 `pdf_find` 只供模型调用）。本次按用户确认的方案将三者合成一个覆盖式抽屉，并复用现有章节 source、书签 API、OCR 门禁与文本缓存。
- 契约：新增路由 `/pdfdesk/reader-search`（只读 GET）；`arch-snapshot` 已按流程 deliberate 更新：`routes=146`、`zh=en=1816`、`endpoints=124`、prefix=3、localStorage=53；新增 locale 键仅在 `index*` 前缀下；旧 `address*`/`bookmark*` 键保留以兼容旧缓存/测试；旧 AddressChip 函数仍导出供地址解析测试/旧引用但阅读器不再挂载，旧 BookmarkDialog 组件定义仍在 sessions/dialogs.js 暂未删除但无挂载入口。未改存储格式（书签/搜索均走已有 API）。
- 验证：
  - 新增 `node test/index-drawer.test.mjs` → exit 0，**13/13**：分组与当前节归属、孤立定理、静态渲染图标/可访问名/未打开不挂抽屉、主栏和分栏共用同一组件且无旧挂载、旧标题下拉/书签按钮/居中模态已退役、单击/双击/Enter 规则、书签添加/改名/删除绑定、搜索标签与 API、portal 到各自根、CSS 仅 `--pdf-*` 无新硬编码颜色、19 个新键 zh/en 双全。
  - 新增 `node test/reader-search.test.mjs` → exit 0，**7/7**：OCR 优先且页码来自 OCR 页标记、OCR 可用时不同时搜原生、清 OCR 后原生回退两页命中、空查询、超长 400、POST 405。
  - 更新 `test/address.test.mjs`、`test/workspace-split.test.mjs` 对新索引入口/五分组/旧弹窗退役的断言；全仓 **213/213 文件通过**，`arch-snapshot`、`check-routes`、`client-build` 16 checks、`node --check client.js/index.js` 通过。
  - UI 硬检查：`check-keys` missing zh/en none、`check-deps` declarations 9 no forward refs、`release-guard-test` 全 PASS。
  - 静态画廊（真实 `IndexDrawer` + 模拟 fetch，仅本地 file://，无头 Edge 独立 profile；非真实 DSH 整页）1280/1600/1920 × light/dark 六张截图均在 `.dsh-scratch/tester-u1/`：`index-drawer-1280-light.png`、`index-drawer-1600-light.png`、`index-drawer-1920-light.png`、`index-drawer-1280-dark.png`、`index-drawer-1600-dark.png`、`index-drawer-1920-dark.png`；另 `index-drawer-bookmarks-1280-light.png`、`index-drawer-search-1280-light.png`。探针：六档抽屉 `rect {x:0,y:0,w:340,h:900}` 都在视口内、`scrollWidth<=innerWidth`、打开前后 `.md-reader-stage` 与模拟纸面 x/w 完全一致（不挤窄）；`sections=3,groups=3,visible items=2` 当前节自动展开；单击定理跳页计数 0、双击跳第 2 页且仍打开、Enter 再跳且仍打开；书签页 3 行、1 个添加输入；搜索「一致」返回 5 条：目录 2、书签 1、正文 2，标签为中文且切换页签隐藏；截图经查看浅色/暗色文字与对比正常。
  - 自检：只使用既有 `--pdf-*`/`--dsw-*` 令牌（新增 CSS 段无 hex/rgb）；字号 12/13/15 共 3 档；间距 4 的倍数（列表 gap 2→4 已修正）；阴影仅 `--pdf-shadow` 一档；抽屉内部滚动；按钮按已确认方案是一个索引图标替换旧两入口，未另起工具条行；`node --check client.js`、`check-keys`、`check-deps`、`release-guard-test` 均退出 0。
- 风险／未覆盖：① **块级命中高亮尚未实现**：搜索结果点击目前准确跳页，并把命中片段传给现有 `onAddress`/跳页 writer，但未在原页画命中框；② Ctrl+F / Cmd+F 快捷键未接入，只能点索引图标后输入；③ 静态画廊只验证主栏形态，分栏窄宽和真实 DSH 重启手测未做；④ 目录的笔记/习题/待复习标记未做（原计划“首期只在数据可直接取得时展示”，本次未接）；⑤ 搜索只搜当前章节已有的门禁 OCR 或缓存原生文本，未识别的扫描页不会自动 OCR、不跨章节；⑥ 旧 BookmarkDialog/AddressChip 组件定义未删，只确认阅读器无挂载；⑦ 未调用真实模型或真实 OCR。
- 给 CHANGELOG 的草稿：阅读器右上角现在只有一个索引图标：点开左侧抽屉就能看分层目录、管理书签，或直接搜索本章正文、目录与书签；单击只选中/展开，双击或按 Enter 才跳页，抽屉覆盖展开不会挤窄 PDF。

## T-20261218-28 · 真实模型 A/B/C 对照暴露裸 LaTeX JSON 转义问题并修复；质量优先结构化 OCR 路径获单页证据

- 用户可感知：真实翻译模型按块返回译文时，常把 OCR 里的 `\(f\)`、`\pi` 直接以一个反斜杠写进 JSON 字符串（JSON 不合法）；修复后插件会只补齐无效转义并保留 LaTeX 原文，不再因此把整页误判失败、额外再调一次模型。质量优先路径保留页面图并阻止页眉、页码混入译文；纯 OCR 文本候选暂不设为默认。
- 入口：`src/host/translate-blocks.js` 新增内部 `repairJsonStringEscapes()`，`parseJson()` 先尝试标准 JSON.parse，失败后只对字符串内非法 JSON 转义补成双反斜杠（合法 `\\`、`\"`、`\n`、`\uXXXX` 不动），再解析。`test/ocr-translation-source.test.mjs` 增真实 B 回复形态回归断言（13/13）。
- 原因：真实 OpenCode Go `deepseek-v4.1-flash` 单页 B 输出含 `\(f\)` 等裸反斜杠，旧 `JSON.parse` 报 `Bad escaped character`；若不修，`startChapterJob` 会记录块失败并额外发起整页模型调用，既多花钱又丢块对齐。A 首试还暴露高 reasoning 预算可能吞光 completion 导致空正文，因此正式对照统一 `reasoning_effort=low`、max_tokens 8192。
- 真实对照（用户明确授权最多 4 次；实际 4 次 HTTP 200，均走 OpenCode Go `deepseek-v4.1-flash`；未调用真实 OCR；明文证据见 `docs/changes/translate-ab-20261218.md`、仓库外 `.dsh-scratch/translate-ab/comparison.md`）：
  - A 现状（p38 `pdf_blocks.py` 实际返回 [] → 整页图+OCR参考）：首试 48.8s/4096 completion 全为 reasoning/空正文；重试 43.9s、completion 4099（reasoning 3376）、总 5930、list_cost 0.00273405、正文 2984 字。输出含页眉“Chapter 18…”与页码“·446·”，无块对应。
  - B 质量优先（14 个 rich OCR 结构化块+页面图）：70.8s、prompt 2117、completion 6149（reasoning 5296）、总 8266、list_cost 0.00400695、14/14 块、2930 字。无页眉/页码；行内 `\(` 38 对、行间 `\[` 1 对；公式坏双上标已最小修正。原始回复有非法 JSON 转义，修复后 14 块全部解析。
  - C 成本候选（同 14 块、无图）：31.9s、prompt 1279、completion 2837（reasoning 1844）、总 4116、list_cost 0.00189405、14/14 块、3029 字；无页眉/页码，公式标记 38 对+1 对。该页可与 A/B 对齐，输入比 A 少约30%/B约40%，list_cost 比 A 低约31%/B约53%。**仅 1 页证据，不足以改默认**。
  - 四次 HTTP 200 list_cost 合计 0.01136730；可评估 A重试+B+C 合计 0.00863505。未到达模型的本地传输失败、DeepSeek直连401、OpenCode缺session头400不计成功调用。
- 契约：无路由/存储/locale变化；`translatePageBlocks` 解析更宽松但输出形状不变。真实对照脚本与密钥使用均在仓库外 scratch，不提交 key、不设置自动测试真实调用。
- 验证：`node test/ocr-translation-source.test.mjs` → exit 0，**13/13**（新增真实裸反斜杠 JSON 修复用例）；`node test/translate-ocr-reference.test.mjs` 旧 prompt 兼容仍通过；全仓最终复跑见下条/收尾。
- 风险／未覆盖：① 真实质量对照仅 p38 单页中译英，无第二页/反向/不同模型人工评分，不宣称统计显著；② C 未接入生产路径，仍为候选；③ 公式修复与 JSON 修复仍需更多真实页验证；④ 首次 A 空正文是新发现但已用重试规避，实际产品翻译通道走 `aiTranslate` 的 fast reasoning/不同预算，结果不等同 DSH 内全链路；⑤ 未做真实 DSH 重启手测。
- 给 CHANGELOG 的草稿：翻译模型偶尔把公式里的反斜杠原样写进 JSON 时，插件现在能自动修复并继续使用，不会丢掉整页分块结果；真实样页里，优先使用结构化 OCR 文本与页面图能去掉页眉页码干扰。

## T-20261218-29 · 外部工具重拆但未带包时剥离复制隐藏层防重影；Ctrl/Cmd+F 打开阅读器搜索

- 用户可感知：① 用别的工具重拆已 OCR 原书时，子 PDF 可能物理复制了原书的隐藏文字层但没有继承我们的 OCR 包；再次识别/按内容指纹复用这些页时，不再把新文字层直接叠在旧隐藏层上导致同一句话搜到两遍，最终新层只保留一份可搜索文字。② 阅读器里按 Ctrl+F（Mac Cmd+F）直接打开索引抽屉并聚焦/全选搜索框；焦点在其它区域时不会抢浏览器自己的 Ctrl+F。
- 入口：`tools/pdf_ocr_embed.py` 新增 `strip_copied_layer(document, candidate_paths)`：从匹配 peer 的 OCR 包 `layer.streams` 读回其隐藏流字节，只剥离目标页活动 `/Contents` 中与这些字节**完全相等**的流（不按字体/渲染模式猜，不改普通内容流；若会删空某页全部内容则放弃）；`write_package(path, package_path, strip_from=None)` 在目标尚无内嵌层且提供匹配来源时先调用它，再生成新层；CLI `write <pdf> <pkg> [peer…]` 支持额外来源。`src/host/ocr-vault.js` `embed(source, sidecar, options?)` 把 `options.stripFrom` 作为额外 CLI 参数转发（不写入包数据）；`src/host/ocr.js` `embedOcrCopy(..., embedOptions?)` 透传，`createOcrService.start()` 从 `vault.match()` 的 `from` 去重建 `stripFrom`，在全页采用/部分采用/最终合并的 embed 均带上。
- 原因：此前只修了 `split_pdf.py` 继承记录的来源；外部工具若只复制内容流不带 attachment，目标 `prior_layer=None`，writer 会再添加一层，旧复制层仍活动。peer 包记录了哪些流是隐藏层，按字节匹配可精确回收所有权且保守失败不误删。
- 验证：新增仓库外 `.dsh-scratch/external-resplit-refresh-smoke.mjs`（真实 PyMuPDF：原书含两页 OCR 包，`insert_pdf` 只复制第 1 页到新 PDF——不带包、初始 `get_text` 旧短语 1 次；真实 vault/service 匹配采用，假 OCR 0 次调用）→ exit 0：任务 `done/reused`，最终 `layer.blocks=1`、`stale:false`，PyMuPDF 抽取旧短语仍**恰好 1 次**（若未剥离会是2），证明重建不重影。`node test/ocr-vault-index.test.mjs` 新增 `stripFrom` 以第4个 CLI 参数转发断言 → **11/11**。
- 快捷键：`src/client/features/reader/index-drawer.js` `IndexDrawer` 新增 document `keydown` 监听：仅当焦点在该 `.md-reader`/`.md-side` 根内（无焦点时仅主阅读器）且 Ctrl/Cmd+F、无 Alt/Shift 时 preventDefault，打开该抽屉并聚焦/select `.md-index-search-input`；`test/index-drawer.test.mjs` 加静态断言，重打包静态画廊后新增探针 `Ctrl+F -> open:true, focused:md-index-input md-index-search-input`，旧单击/双击/Enter/书签/搜索探针继续全过（截图重拍同文件名）。
- 契约：无新公开路由/存储/包字段；`write` CLI 增加可选来源参数，`embedOcrCopy`/vault.embed 新增可选 options（旧调用兼容）；`client.js` 重建（3063.9 KB）。
- 风险／未覆盖：① 外部工具若重压缩/改写隐藏流字节则无法精确匹配，保守不剥离（可能仍重影，需后续内容模式识别）；② 仅剥离与 peer 包记录的隐藏流完全同字节的流，不处理旧坏缓存已写入的重复层；③ Ctrl/Cmd+F 在多个分栏中只作用于当前拥有焦点的那个；④ 块级命中高亮与真实 DSH 重启手测仍未做。
- 给 CHANGELOG 的草稿：即使章节是用别的工具重新拆出来的，插件也能认出并替换旧的可搜索文字层，不会让同一段文字出现两遍；阅读时按 Ctrl+F（Mac 上 Cmd+F）即可从左侧索引抽屉直接搜索本章正文、目录和书签。

## T-20261218-30 · 定义卡正文以权威原文补齐：旧卡显示时只读补齐，新卡写入前补齐

- 用户可感知：定义卡的模型抄录漏掉后面的“如果…”等段落时，屏幕笔记、预览和打印不再显示半截定义，而是按书中已提取的完整原文补齐；完整抄录的卡片保有自己的加粗、空行与标点。新生成、重载或填补空卡得到的定义正文也会在保存前补齐；旧的半截卡不改写磁盘上的 notebook。
- 入口：`src/host/note-cards.js` 新增内部比较与补齐函数 `definitionCoverageText()`、`authoritativeDefinitionStatement()`，以及可复用导出 `repairDefinitionGuideBlock(block, entry)` / `repairDefinitionGuideCard(card, entry)`；`validateNoteCards()`、`toNotebookCards()` 在读取/校验指南块后调用补齐，因此 generation、fill-empty、note-card-reload 的新正文都会在写入前补齐；`src/host/note-projection.js` 的 `projectNoteDocument()` 对投影用的 `cards` 生成只读修复副本，所以 saved note-html、live preview、cover/目录与打印共用同一结果。新增 `test/definition-guide-completeness.test.mjs`。
- 原因：c17 `def-s1-n1` 的权威 `source.statement` 有 614 字且完整包含两个“如果”，但旧 notebook 的 `guide-card.text` 只抄了 170 字；旧校验只查形状和长度，不比对原文。模型复述有遗漏时，半截卡会直接落盘并显示。本单元只修卡片正文与已有权威 `statement` 的完整性，不改段落定义发现的范围合并、旧 `def-prose-*` 升级、缓存版本或 `source` 数据。
- 契约：无新路由、locale、存储键、sidecar、notebook schema、包字段或客户端代码；`repairDefinitionGuideBlock` / `repairDefinitionGuideCard` 是 `note-cards.js` 的内部加法导出。比较用归一化忽略空白、Markdown `**`/`__` 强调符号、BOM 和常见全半角标点；公式本身不归一化。仅处理定义地址且已有非空 `text` 的 `guide-card`：已覆盖则原样保留，缺段则以 `source.statement.trim()` 整段替换正文并保留 `fields.name` 等其它属性；旧式只有字段、没有 `text` 的定义卡不改，非定义卡不改，无 `statement` 的定义不改。
- 验证：
  - 新增 `node test/definition-guide-completeness.test.mjs` → exit 0，**16/16**：c17 等价夹具（首段+两个“如果”+后文）经 `validateNoteCards` / `toNotebookCards` / `validateReloadReply` 均在写入前补齐且保留短名、不改输入；完整加粗版式原样保留；非定义定理、旧字段卡、无权威 statement 的定义不做改写；投影旧半截卡显示后两段“如果”和结论、不改内存输入、不回写磁盘；完整卡在投影中保留自身加粗。
  - 仓库外只读核验用户 c17 原始数据（未写入、未把书籍原文或个人路径写进仓库）：修复前存储正文 170 字，source.statement 614 字；修复后投影包含两段“如果…”和“这当然仅仅是术语上的一些约定”，输入 notebook 的正文仍为 170 字（仅显示副本补齐）。
  - 目标回归：`node test/note-cards.test.mjs` → exit 0（271/271）；`node test/note-projection.test.mjs` → exit 0（343/343）；`node test/definition-discovery.test.mjs` → exit 0（30/30）；`node test/note-card-reload.test.mjs` → exit 0（100 checks）；`node test/note-preview.test.mjs` → exit 0（44/44）。
  - 全仓 `test/*.test.mjs`：**214/214 文件通过**，exit 0。
  - 语法与契约：`node --check client.js`、`node --check index.js`、全部 `src/host/*.js` 与 `src/host/routes/*.js` → exit 0；`node scripts/arch-snapshot.mjs` → `snapshot ok (routes=146 source=modules prefix=3 zh=1816 en=1816 localStorage=53 endpoints=124)`；`node scripts/check-routes.mjs` → `route modules ok (35 files, 37 context names)`；shelf-tree/client-modules/hook-bindings/shelf-actions/settings-tabs/events/figure-types/tools 架构测试均 exit 0。未改客户端，不需重建 `client.js`。
  - 仓库外 `check-keys.mjs`（missing zh/en: none）、`check-deps.mjs`（declarations tracked: 9，forward references: none）exit 0；`host-test.mjs` exit 1，仍是既有的 Windows `EPERM: rename ...\.tmp -> 讲义.pdf`，栈只经过未改动的 `backup.js` 与 scratch 夹具，**该脚本不判通过**，不作为本单元回归。
- 风险／未覆盖：① 旧卡是显示时只读补齐，直接读磁盘 notebook JSON 的其它消费者仍会看到旧半截正文，直到该卡经生成/重载/填补空卡等写路径保存；这是按确认选择的低风险策略；② 完整判断是归一化覆盖而非数学等价证明，模型改成等价但不同 TeX 写法或改写标点时，可能被权威原文整段替换，从而丢掉该卡的加粗版式；③ 旧式只有 `condition`/`conclusion` 字段、没有 `text` 的定义卡保持原样，不会自动改成原文卡；④ 不改段落定义发现：旧 `def-prose-*` 若 source 自己只有半截 statement，不会被本单元凭卡内文字反推扩容；⑤ 未做真实 DSH 重启手测，没有新的模型或 OCR 调用。
- 给 CHANGELOG 的草稿：定义卡如果漏抄了后面的“如果…”等原文段落，现在显示时会直接按书中已提取的完整定义补齐，新生成或重载的卡也会在保存前补齐；已经完整抄录的卡片仍保留原有的加粗与分段。

## T-20261218-31 · 习题入口统一为一张组摘要卡，停止读取/生成时自动写逐题卡

- 用户可感知：一份已生成的习题不再把每道题铺成一张独立卡片；无论旧 notebook 里是否已有那些逐题 `exercise` 块，屏幕、预览和打印都只显示一张组摘要卡，例如「习题二 · 第 16 页 / 本节有 11 道习题 · 打开《习题二 解答》」。封面按组只计一张，目录只有一条习题入口；用户自己在覆盖题地址写下的答疑、卡点仍照常显示。
- 入口：`src/host/note-projection.js` 的 `renderExerciseNode()` 不再按“每题已有链接块”自动展开，`exerciseGroupMarkdown()` 在正文加入题数（`group.addresses.length`）；删除只为自动展开服务的 `exerciseCardsReady()` / `isExerciseProductBlock()`。`chapterCoverOf()` 接收 exercise plan：跳过被产品覆盖的旧逐题卡，每个组计且只计一张汇总卡。`src/host/routes/notes.js` 移除 `GET /pdfdesk/note-html`、写习题页与 `solutions` 收尾的三处 `syncExerciseNoteCards()` 调用；`src/host/routes/artifacts.js` 移除 `artifact-html` 写成后的同步调用与导入。
- 原因：习题 HTML 就绪时旧入口会自动为每题写一张 `exercise` 卡，投影再据此把一张组卡换成逐题卡；读取 `GET /note-html` 也因此会改写 notebook，打印前的一次读取就可能把卡片变多。自动逐题卡不再属于产品口径，投影必须始终从组计划派生一张汇总，读取必须保持只读。
- 契约：无新路由、locale、存储键、sidecar、notebook schema 或客户端代码；旧逐题 `exercise` 块不迁移、不删除，继续保留在 notebook 文件中，只是投影忽略它们并保留同卡的用户 `qa`/`guide-gap` 等块。`src/host/exercise-note-cards.js` 暂留作无生产调用的旧实现（本单元未删除，后续可单独清理）；`exercises` 选项仍决定哪些组以摘要卡出现。封面计数语义有意调整：覆盖组取代逐题卡，每组计一张。
- 验证：
  - 重写 `node test/exercise-note-cards.test.mjs` → exit 0，**12 checks**：两个旧逐题链接卡只投影一张组摘要（标题+题数+产品链接），逐题标题不打印、旧 `exercise` 块仍在输入 notebook 且对象字节未变，`qa`/`guide-gap` 保留；目录一条入口且无逐题 anchor；封面只计指南卡+1 张摘要；即使没有存储卡也由组数据派生摘要；渲染 HTML（同一份供打印）只有一张 `pdfdesk-co--exercise`，带 `open-exercise` 链接且无逐题 `exercise-solve`；静态确认 notes/artifacts 路由不再引用自动同步。
  - 更新 `node test/note-projection.test.mjs` → exit 0（343/343），覆盖组文案断言带题数；更新 `node test/note-section-index.test.mjs` → exit 0（36/36），11 张旧习题卡收成 §6.2 一张摘要、§6.1 无混入，封面 4/9/1 共 14、旧卡在/不在两种 notebook 计数与摘要一致；扩展 `node test/note-html.test.mjs` → exit 0（125/125），在习题 HTML 就绪（c05）后 `GET note-html` 前后 notebook 文件字节完全相同且页面仍为一张带题数摘要。
  - 真实 c06 只读核验（不写用户数据、不提交原文/路径）：旧 notebook 28 张卡（17 张指南 + 11 张逐题 exercise），新投影 §6.2 只有一条 `> [!习题] 习题二 · 第 16 页 / 本节有 11 道习题 · 打开《习题二 解答》`、逐题标题 0 条、目录习题入口 1 条、封面总卡 18（6.1=12，6.2=6，6.3=0），输入 notebook 未改变。
  - 全仓 `test/*.test.mjs`：**214/214 文件通过**，exit 0。
  - 语法与契约：`node --check client.js`、`node --check index.js`、改动的三个 Host 文件 → exit 0；`node scripts/arch-snapshot.mjs` → `snapshot ok (routes=146 source=modules prefix=3 zh=1816 en=1816 localStorage=53 endpoints=124)`；`node scripts/check-routes.mjs` → `route modules ok (35 files, 37 context names)`；shelf-tree/client-modules/hook-bindings/shelf-actions/settings-tabs/events/figure-types/tools 架构测试均 exit 0；仓库外 `check-keys.mjs`、`check-deps.mjs` exit 0。未改客户端，不需重建 `client.js`。
- 风险／未覆盖：① 旧自动逐题块留在 notebook 文件中，原始 API 仍可读到它们，未做数据迁移或清理；② 当前只保证自动逐题块被忽略，用户若在覆盖题地址手工写了普通 `exercise` 块也会被组摘要代替（用户自己的 `qa`/`guide-gap` 等保留）；③ 汇总文案用“本节有 N 道习题”，N 来自产品组覆盖的地址数，跨节异常组仍按组计划标题显示；④ `exercise-note-cards.js` 与旧同步函数暂留在仓库但无生产调用，独立删除/清理不在本单元；⑤ 未重启真实 DSH 或在浏览器里实际点“打印/生成解答”手测，只读核验了真实 c06 数据与单元/路由测试；没有模型或 OCR 调用。
- 给 CHANGELOG 的草稿：生成过解答的习题在笔记里固定收成一张汇总卡（如“本节有 11 道习题 · 打开《习题二 解答》”），屏幕和打印一致，封面和目录也只算这一组一张；以前逐题写出的笔记仍保留，但阅读笔记不再改动它们，也不会再自动生成逐题卡片。

## T-20261218-32 · 分栏焦点 pane 的页码进入统一 reader 状态，重挂不再被旧 /state 快照拉回

- 用户可感知：分栏里翻到第 3 页后点击左侧原生会话再回来，仍停在第 3 页，不再被旧的 `/state` 快照拉回第 2 页；焦点是原章节 PDF 或译文 pane 时都同步该页码。原章节页码继续更新章节共享阅读位置；译文 pane 的页码只回写 workbench reader 与本机重挂定位，不污染原章节的共享位置。纯 100% 阅读、已产生 PDF 和分栏内未聚焦 pane 的原有优先规则不变。
- 入口：`src/client/features/workspace/split.js` 的 `rememberPage()` 在现有 `writeThroughPageOf()` 接受翻页并同步写 localStorage 后，新增通过 `exitNow.current.onReaderPage(bookId, code, tab.kind, page)` 通知外层；`src/client/app/panes/reader.js` 把 `useReaderPanel` 返回的 `readerSplitPage` 接到 `SplitWorkspace.onReaderPage`，`src/client/app/use-workbench.js` 透传该内部回调。`src/client/features/reader/panel.js` 新增 `readerSplitPage(bookId, code, kind, page)`：clamp 后对所有焦点章内 PDF/译文更新 `reader.page`（译文同时把 `reader.variant` 设为 `translated`）；仅 `kind === 'reader'` 调用 `setChapterPage(...'reader'...)` 与 `saveSharedReadingPosition()`。`src/client/features/reader/state.js` 新增并导出 `restoredReaderPage(storedReader, localPage)` 与 `restoredReaderVariant(chapterLayout)`；`src/client/features/artifacts/panel.js` 的 bootstrap 恢复 `storedReader` 时，原章文档用同步的 `readStoredPage(book, code)` 覆盖可能滞后的 `/state` page，并从已保存的 workspace layout 聚焦 pane 恢复 `variant`。`client.js` 已重建（3066.6 KB）。
- 原因：分栏页码此前只在 `SplitWorkspace.pages` ref 与同步 localStorage `pdfdesk:page:<book>:<code>` 中，`reader.page` 从未更新，导致 `/state` 始终是旧页；点击原生会话卸载后 bootstrap 把旧 `reader.page=2` 写回，而重挂的 `pages` 为空，`paneStartPage()` 先读 `reader.page` 再读 localStorage，于是 2 赢过 localStorage 的 3。现在翻页当刻就回写统一 reader 状态并进入既有 save/`/state` 持久化，同时重挂这一处用同步本地页校正旧快照。
- 契约：未新增或修改路由、locale、localStorage key、notebook/sidecar schema、`/state` 请求/存储字段（按用户确认的最小修复，不加 state 版本号）；`restoredReaderPage` / `restoredReaderVariant` 为 `reader/state.js` 内部加法导出，`readerSplitPage` 为 hook 的加法返回项，`onReaderPage` 为内部组件 prop。bootstrap 恢复的 `reader` 现在会带已有 `variant` 字段（`'translated'` 仅在 workspace layout 为 split 且焦点 pane 的活动页是译文时）。`client.js` 为构建产物，`client.js` 外无额外存储写入。
- 验证：
  - `node test/split-page-memory.test.mjs` → exit 0，**21 checks**（原 10 + 新增 11）：重演聚焦原章 pane 初始页 2 → 翻 3 → 报告给 workbench（`['book','c10','reader',3]`）并写同步 key → 未聚焦 pane 不提升 → 卸载重挂用 `restoredReaderPage({name:'',page:2}, readStoredPage)` 得 3 → 新实例 `pageOf(0, readerTab) === 3`；聚焦译文 pane 翻 5 → 报告 `kind:'translated'` → 本机页 5 → `restoredReaderVariant` 得 `translated` → 新实例聚焦译文 pane 从 5 起，而非旧的第 1 页规则。
  - `node test/workspace-split.test.mjs` → exit 0，**360 checks**（新增 2 条）：`readerSplitPage` 的源码语义（仅原章走 `setChapterPage`/共享位置，译文只改 reader page）与 `useReaderPanel → useWorkbench → ReaderPaneBody → SplitWorkspace` 的 `onReaderPage` 接线；原有 `paneStartPage`（remembered > live reader > local page）和退出交接断言全部保留。`node test/workspace-chapters.test.mjs` → exit 0（59 checks），`node test/bootstrap-view.test.mjs`、`breadcrumb-persist`、`hook-bindings`、`client-modules` 等均 exit 0。
  - `npm.cmd run build:client` → exit 0：`wrote client.js (3066.6 KB)`；`node test/client-build.test.mjs` → exit 0，16 checks，`client build ok`。`npm.cmd run build:host-ui` 在 workspace-write 下 esbuild spawn EPERM，按沙箱提示用一次性 wider access 重跑 → exit 0：`host-ui.cjs: 151713 bytes`、`host-ui.css: 18804 bytes`。
  - 全仓 `test/*.test.mjs`：**214/214 文件通过**，exit 0。
  - 语法与契约：修改的 6 个 client 文件、`client.js`、`index.js` 的 `node --check` → exit 0；`node scripts/arch-snapshot.mjs` → `snapshot ok (routes=146 source=modules prefix=3 zh=1816 en=1816 localStorage=53 endpoints=124)`；`node scripts/check-routes.mjs` → `route modules ok (35 files, 37 context names)`；shelf-tree/client-modules/hook-bindings/shelf-actions/settings-tabs/events/figure-types/tools 架构测试均 exit 0；仓库外 `check-keys.mjs`、`check-deps.mjs` exit 0。
- 风险／未覆盖：① `/state` 仍未加客户端版本/序号比较，非分章 localStorage 覆盖的旧写-新写竞态理论上仍存在（按用户选择不扩本单元协议）；本次具体 2→3→返回路径由同步 localStorage 校正覆盖。② `restoredReaderPage` 对原章（`name === ''`）在 localStorage 有合法值时优先它，若浏览器禁用/写满 localStorage 才回退 stored snapshot；produced PDF（非空 name）不读该章 key。③ 译文 pane 仍沿用既有行为写本机 `pdfdesk:page` 供重挂，但不调用 `setChapterPage`/`saveSharedReadingPosition`；若用户只看译文，原章共享 page-position 不更新（有意隔离）。④ 索引抽屉显式跳页/旧 right-column side 的共享位置上报本次未统一；只改了分栏焦点 PDF/译文回调。⑤ 未重启真实 DSH 做浏览器手测，复现由真实 `SplitWorkspace` + fake hooks 的 21 条回归与静态接线断言覆盖；未做真实模型/OCR 调用。
- 给 CHANGELOG 的草稿：在分栏里翻到哪一页，切到左侧会话再回来仍停在那一页，不再退回上一次的位置；翻原文时章节共享位置也会更新，译文分栏的页码不会覆盖原文共读位置。

## T-20261218-33 · 聊天等待/空流/工具步骤/最终回答共用一行与稳定 key，不再整条气泡重挂闪烁

- 用户可感知：发送答疑后，等待中的提示、空的流式尝试、工具多步、出现正文、最终回答现在是同一张「本轮回答」行：左侧编号 rail 和气泡外壳不再从无到有或换位置，气泡不会在「正在生成 → 流式 → 完成」时整条重挂并重播入场动画、上下跳动；计时器继续正常走，最终答案保留同一行并在完成后显示收入/卡片等原有操作。
- 入口：`src/client/features/chat/pane.js` 新增纯规划函数 `chatTurnRowPlan(view, baseline)`（加法 export）和组件内 `turnAliasesRef`、`pendingRowKeyRef`、`turnAwaitingFinalRef`。`sendDraft` 记录稳定的 `turn:<chatKey>|<slot>|<session>|<开始时刻>` 行 key，运行中重挂 adoption 用同一公式重建；渲染前把当前 pending 的 live/最终 `msg:<seq>` 来源 key 映射到该行 key，隐藏被折叠的其他新 live 尝试；最终 durable 回答到达后 `clearPending(true)` 只停表、保留轮次身份/基线让晚到的最终消息仍复用该 key（真正失败/停止/切换仍完整清理）。消息行和 pending host `<li>` 现在放进同一个 `messageRows` keyed 数组（不再把 pending 作为另一个兄弟数组外的子节点），`ChatPendingBubble` 接收 `rowKey` 与 `code`，pending 也使用带编号 rail 的 `is-assistant` 网格，不再走 `is-cue` 的 display:block。最终消息映射在 conversation 切换时清空。
- 原因：旧实现的 pending 是消息数组外最后一个独立 `<li>`，live 用 `live:<attemptId>`、最终用 `msg:<seq>`；状态每变化一次 React 都换 key/节点类型，`.md-flux-msg.is-entering` 的 cut-in/shot-in 入场动画就会整条重播，且 pending 的 `is-cue` 与 assistant 的 58px rail grid 布局不同造成高度跳。仅改 CSS 不能解决 DOM 重挂，本单元让同一轮从第一帧到最终消息共用同一 React key/节点。
- 契约：无新路由、locale、存储键、notebook/sidecar schema 或客户端外部事件；`chatTurnRowPlan` 与内部 refs/回调均为加法，历史消息 key 和 reducer 的 `msg:seq`/`live:*` 输出不变。`ChatPendingBubble` 新增可选 `code` / `rowKey` 参数（旧调用仍可用，无 code 的 guard/preset cue 仍保持 `is-cue`）。`client.js` 已重建（3070.5 KB）。
- 验证：
  - `node test/chat-pane.test.mjs` → exit 0，**424 checks**（较上批 414 +10）：新增 `chatTurnRowPlan` 对 empty pending、空 live、有正文 live、多 attempt 工具步骤、空工具步骤回落占位、最终 durable、旧历史不清空的规划断言；`ChatPendingBubble` 带 `rowKey`/`code` 时生成同一 assistant rail 结构且不带 `is-cue`；静态确认 alias 两处 row-key 赋值、`turnAliases.set`、`renderKey`、hidden live、`clearPending(true)` 与 awaiting 生命周期；旧的「独立最后一个 pending child」断言按新同数组模型更新而非放宽。
  - `node test/flux-chat.test.mjs` → exit 0，**25 checks**（既有布局/编号 rail/进入动画载体断言保持）。
  - 无头 Edge 临时探针（仓库外 `.dsh-scratch/chat-flicker-probe/`，用真实 `ChatBubble`/`ChatPendingBubble`/`chatTurnRowPlan` 的 keyed 列表，不启动服务器）→ 5 个状态（等待 → 空 live → 有正文 live → 空工具步骤 → 最终消息）逐次比较 DOM 引用：每一步 `liSame:true`、`msgSame:true`；class 仅在正文流式时增加 `is-streaming`，最后移除；证明同一 DOM 节点复用而非重挂（非完整 ChatPane/真实模型链路，仅 Row 机制）。
  - `node test/client-build.test.mjs` → exit 0（16 checks）；全仓 `test/*.test.mjs`：**214/214 文件通过**，exit 0。`npm.cmd run build:client` → exit 0（3070.5 KB）；`npm.cmd run build:host-ui`（wider access 启动 esbuild）→ exit 0（host-ui.cjs 151713 bytes / host-ui.css 18804 bytes）；修改 client 文件、`client.js`、`index.js` 的 `node --check` 与仓库外 check-keys/check-deps 均 exit 0。
- 风险／未覆盖：① 临时无头探针只验证真实 bubble/pending 函数与同一 keyed 列表的 DOM 复用，不代替真实 DSH 会话里的完整 ChatPane 手测（未调用真实模型，未重启 DSH）；② 当前「一轮」按发送基线后新出现的 assistant 行折叠，极端情况（同轮多个含正文的 durable assistant 行）只显示最后完成的为主行，先前中间文本在该轮结束后恢复为原历史 key；③ 动画 class 仍保留给节点首次挂载，若浏览器或 React 因整面板切换/重载重建节点，首次入场仍会播放一次；④ 最终映射只按当前挂载/会话生命周期存在，完整刷新后历史用原 `msg:seq` 重新入场，符合历史首次出现语义；⑤ 既有 reducer 的 live key 语义不变，其他消费者不受影响。
- 给 CHANGELOG 的草稿：AI 回答从“正在生成”到流式正文再到最终完成，现在始终是同一张气泡，不会在过程里整条重画或上下闪动；编号和布局从等待第一刻就稳定，工具多步时也只保留一个进行中提示。

## T-20261218-34 · 答疑首句固定“你问的是……”独立成泡，其余正文合在第二泡

- 用户可感知：新版答疑回答的`你问的是……`引导句单独成为第一张助手气泡，段后真正空一行；其余所有说明、公式、列表/表格、多段正文完整留在第二张气泡。只有答疑槽中已经完成的助手消息才这样拆，流式阶段仍是一泡；没有这句固定开头的老消息继续一泡，不改写原文。两张气泡沿用同一助手编号，卡片、收入笔记、「懂了吗」、绿勾等原有操作只挂在第二泡，原 message key 与操作状态不变。
- 入口：新增纯模块 `src/client/features/chat/qa-lead.js` 的 `splitQaLead(text)`：先用 `stripCardFence()` 去协议围栏，只读不改，从首个非空段开始，只在遇到受保护的顶层（围栏代码块/多行 `$$` 公式之外）空行且首段以「你问的是」开头、正文非空时返回 `[lead, body]`；否则返回 `[visible]`。`src/client/features/chat/pane.js` 的渲染循环只在 `role === 'assistant' && streaming !== true && activeSlot === QA_SLOT` 调用它；拆时渲染两个 `<li>`（`${renderKey}:lead` / `${renderKey}:body`，`data-qa-segment`），第一泡 `answer:false` 无 extras，第二泡保留 `answer` 和原 `extras`（`cardRow`/`incomeRow`/`conceptRow`，仍由原 `message.key` 派生）；未拆/非答疑/流式/用户消息仍按 T-33 的原单行 key 渲染。QA 提示统一：`src/client/shared/locale.js` 中英 `qaContract` 与六个 `tierSeed.*`，`src/client/features/chat/pane.js` 的 `FENCE_REMINDER_TEXT`、`QA_STYLE_HINTS[0]`，`src/client/features/chat/longform.js` 的脉络/细节隐藏提示，及 `src/client/features/questions/inject.js` 注释。首句固定只写「你问的是……」，用一句话复述问题（允许行内公式、不改数学内容），独立第一段、段后真正空行；正文仍按数学笔记口吻、开头固定句之外用「我们」；变体只变正文起句/衔接/句长/公式排布/可选加粗。
- 原因：用户要求答疑开头用「你问的是……」而非旧的「我们在问 / 先问一个更基本的问题」，且现有单泡把引导句与正文挤在一起，流式阶段若按句号/换行硬拆会闪或破坏公式/表格。提示词层面旧 `qaContract`、冷启动 seed、冻结旧会话提醒和 longform 仍沿用旧口径，多路冲突；本单元同时收口提示与展示层。
- 契约：无新路由、locale key 结构、存储键或 schema；`qaContract`/`tierSeed` 仅改值（中英各保持原 key 数）；`splitQaLead`/`qa-lead.js` 为新增内部模块；`ChatBubble` 仍被同样的 props 使用，`message.text`/`message.key` 不变。答疑最终若拆两泡，客户端展示派生 key 为原稳定 turn/消息 key 的 `:lead`、`:body`（不改 reducer 的 `msg:<seq>` key）。`client.js` 已重建（3075.8 KB）。
- 验证：
  - 新增 `node test/qa-lead-bubble.test.mjs` → exit 0，**17/17**：标准「固定首句 + 空行 + 正文」恰好两段且正文含多段保持完整；句号/行内公式不误切；无空行、无正文、无固定开头的老消息保持单泡；CRLF/BOM；显示公式块与 fenced code 内空行不误当段界；列表/表格/代码完整留在第二泡；协议卡围栏先剥离不泄漏；不修改输入原文。
  - `node test/chat-pane.test.mjs` → exit 0，**428 checks**：中英 `qaContract` 必须包含固定开头句/独立段/真正空行且删掉旧的「第一句先写清我们在问什么」「Open by saying what we are asking」；所有 QA 提醒/风格提示/tierSeed/长文提示均带固定句；静态确认只有已 settle 的 QA 消息调用 `splitQaLead`、两泡派生 key、extras 只挂第二泡且首泡无 answer 绿勾；T-33 单行 key 稳定性断言仍通过（流式仍单泡）。`node test/chat-card.test.mjs` → exit 0（338 checks），`chat-concepts.test.mjs` → exit 0（41 checks，extras 位置断言按新 bubbleProps/extras 结构更新）。
  - `node test/client-build.test.mjs` → exit 0（16 checks）；`npm.cmd run build:client` → exit 0（3075.8 KB）；`npm.cmd run build:host-ui` 最终重跑 exit 0；全仓 `test/*.test.mjs`：**215/215 文件通过**（新增 `qa-lead-bubble.test.mjs`），exit 0；`node --check` 改动 JS、`arch-snapshot`（routes=146/zh=en=1816/localStorage=53/endpoints=124）、`check-routes`、client-modules/hook-bindings、仓库外 check-keys/check-deps 均 exit 0。
- 风险／未覆盖：① 没有真实模型验证回答是否遵守新提示；旧会话 system seed 冻结，但仍由每轮 `FENCE_REMINDER_TEXT` 覆盖首句规则，模型是否稳定输出「你问的是……」需用户手测；② 仅识别首段精确以「你问的是」开头（英文回答也由提示要求使用这一固定中文引导句）；模型若换成英文开头或漏写真正空行，会保持单泡，不硬拆；③ 为保留流式稳定，QA 最终需双泡时在 settle 那一下由单流式泡换成 `:lead`/`:body` 两泡（不再同一 T-33 最终节点），这是交接要求的折中；非 QA 与旧单泡消息保持 T-33 单行；④ 没有真实 DSH 浏览器手测/截图；渲染断言来自纯函数、静态渲染接线与 server 单测。
- 给 CHANGELOG 的草稿：答疑回答现在会先说一句独立的「你问的是……」，再用第二张气泡完整讲答案；新会话与旧会话的提示都按这个开头，只有新版答疑会自动拆成两泡，旧消息和流式过程保持原样。

## T-20261218-36 · PDF 选择文字 MVP：透明 TextLayer、复制原文、引用到聊天（带全文 excerpt）

- 用户可感知：原文 PDF 的标注栏与分栏工具栏多了一个独立「选择文字」工具（不是旧的「选择」标注对象工具）。启用后当前挂载页覆盖 PDF.js 透明文字层，可用鼠标拖动或键盘原生选字、Ctrl+C；选区上浮出「复制原文」「引用到聊天」两个按钮，复制后可粘贴到任意笔记输入处；点「引用到聊天」把选区作为引用 chip 放入本章答疑草稿，模型收到的隐藏附件 JSON 里包含选区全文 `payload.excerpt`、物理页码、book/code 与来源 `pdf`。不启用时 canvas 阅读、笔、橡皮、提问、文字框与手形平移不变；选字不生成任何永久高亮或批注。
- 入口：新增 `src/client/features/reader/text-select.js` 的 `PdfTextSelectLayer`：用 `page.getTextContent()` + vendored `new lib.TextLayer({ textContentSource, container, viewport })` 建层，`render()` 后解除 loading，卸载/分页取消并 `replaceChildren()`；`document mouseup/keyup` 检查选区是否在层内，浮条固定定位。`src/client/features/reader/reader.js` 新增 `annotTool==='readtext'` 与工具栏/竖栏 `readerDrawTool/railTool('readtext','textSelect',…)`，`canSelectText = chapterDocument`（仅原章节 PDF，不用于译文/产物），并从 `inkTool`/`annotDown` 排除，不建 canvas 捕获层；单页 `children` 与连续模式 `overlay` 都挂载图层。`src/client/features/reader/side.js` 同一按钮/菜单项及同一 `PdfTextSelectLayer`，用于分栏 pane（`canSelectText = !paneReadOnly && docVariant !== 'translated'`），`editLayer` 让位于 TextLayer。`src/client/app/theme.js` 增加 `.md-pdf-text-select` / `.md-pdf-text-layer` 透明可选样式（`user-select:text`、token 选区色，无新硬编码色）。`src/client/features/chat/attachment-model.js` 的 `quoteAttachmentOf()` 仅在显式 `excerpt:true` 时把全文、`source:'pdf'`、bookId/code 放进 payload，普通 DOM 引用仍只发 address/page；`attachmentContextText()` 向模型说明可直接阅读 `payload.excerpt`。`src/client/features/workspace/address-bridge.js` 的 `addQuoteToChat()` 为 excerpt 选区补上 book/code。`src/client/shared/locale.js` 新增中英各 5 个 label 键并更新 `test/arch/snapshot.json`（方案已获确认）。
- 原因：原 PDF 只有 canvas，没有可选择 DOM 文本；已有 `select` 工具只移动/拖动标注对象，不能复制原文。手打公式/符号容易出错；原引用附件只记 address/page 不带选区全文，PDF 空白地址时模型也读不到选中的原文。
- 契约：新增 locale key `textSelect/textSelectCopy/textSelectQuote/textSelectCopied/textSelectQuoted`（中英各 5，已运行 `arch-snapshot --write` 更新 snapshot；zh=en=1821）；普通引用 payload/schema/locale 旧键、路由、存储键均不变；`quoteAttachmentOf` 的 excerpt 字段为 opt-in 加法，旧引用和消息渲染不变。`client.js` 已重建（3087.0 KB）。没有新增持久化选区/批注数据。
- 验证：
  - 新增 `node test/pdf-text-select.test.mjs` → exit 0，**13/13**：PDF 选区 quote 携带全文 excerpt/page/book/code/source，普通 DOM quote payload 仍为 `{address,page}` 且不出现 excerpt/source；隐藏 prompt 对 excerpt 直接阅读、普通 quote 仍提示不要复述选区正文；reader 与 side 的工具/图层接线、只可用原章/非译文、single children+continuous overlay、PDF.js TextLayer API/取消清理、复制/引用按钮与 clipboard fallback；CSS 使用主题 token；中英 UI 文案均有值。
  - 目标回归：`node test/attachments.test.mjs` → exit 0（83 checks）；`node test/address-bridge.test.mjs` → exit 0（95 checks）；`node test/workspace-split.test.mjs` → exit 0（360 checks，静态工具栏数按新增第 7 个工具更新并保留页面层断言）；`reader-note`/`reader-polish`/`reader-presence`/`side-retire`/`side-jump`、client-modules、hook-bindings 均 exit 0。
  - `npm.cmd run build:client` → exit 0（3087.0 KB）；`node test/client-build.test.mjs` → exit 0（16 checks）；全仓 `test/*.test.mjs`：**216/216 文件通过**，exit 0。`node scripts/arch-snapshot.mjs` 初次报告 locale 新增 5 个键，按流程 `--write` 后重新校验 exit 0（routes=146/zh=en=1821/localStorage=53/endpoints=124）；`node scripts/check-routes.mjs` exit 0；`node --check` 所有改动 JS + `client.js`/`index.js` exit 0；仓库外 check-keys/check-deps exit 0。
- 风险／未覆盖：① **没有真实浏览器/真实 PDF 交互手测**：透明 TextLayer 的 span 对齐、中文字体、选区几何和浮动条位置都依赖实际 PDF.js 渲染，需要用真实扫描/文字版 PDF 手测；坐标按父容器宽度测量，1px 边框/缩放可能有轻微偏差。② MVP 只保证一页内选择；跨页拖选、双栏/表格精确阅读顺序、旋转页、旧坏 OCR 隐藏层/重复文字层不处理；`canSelectText` 排除了译文/产物，其他页面回退不变。③ TextLayer 选中的通常是 PDF 内嵌 Unicode 文字层，**不一定能保留 LaTeX**；扫描页隐藏 OCR 层也没有“OCR 近似选区”标记/质量提示，复杂公式选字可能错位，需后续处理。④ 未实现一键“引用到笔记/我的感悟”，目前路径是「复制原文」再粘贴（聊天引用已带 excerpt；笔记自动插入留到 T-37/后续）；⑤ 没有新增页面级回归 GUI 截图；构建与单测仅证明静态接线和纯数据。
- 给 CHANGELOG 的草稿：阅读原文 PDF 时可以打开新的「选择文字」工具，直接拖选并复制页面里的字母、公式和段落，也可把选区引用到答疑；引用会一并把选中的原文交给 AI，不再只靠页码查找。

## T-20261218-35 · “按例子的证明”改为真实例子锚定的连续教材式证明正文

- 用户可感知（已完成部分）：新生成的“按例子的证明”不再被要求切成 3–5 个编号步骤/折叠小框，也不硬压 200 字；提示词要求围绕给定真实例子写一段连续的教材式证明，讲清动机、关键转折、估计与一般结论。渲染层接受新的 `{"proof":"连续 Markdown 证明"}` 围栏并作为单层正文输出；旧 `steps` JSON 仍按旧步骤框兼容显示。
- 入口：`src/host/note-task.js` 的 `answerTaskPrompt()` walk 文案与 schema；`src/host/html-render.js` 的 `renderWalkFence()`（优先读取 `proof`，不满足长度/形状时回落旧 `parseWalkSteps`）。`test/note-task.test.mjs` 中 5 组旧步骤 schema/200 字提示断言按已确认 after 方向更新。
- 原因：旧提示词同时要求“完整证明、不跳步、3–5 个带标题步骤、≤200 字、口语短句”，渲染又给每步一个 `<details>` 小框，实际变成与例子脱节的电报式清单；用户已确认 after 样张（真实例 3 锚点＋连续叙述）。
- 契约：`pdfdesk-walk` 围栏新增 `proof` 字段（加法，旧 `steps` 保留兼容）；对外路由/locale/存储键未动。`client.js` 未改。
- 验证（阶段）：`node test/note-task.test.mjs` → exit 0（382/382，新增候选真实例子与 `exampleId` 断言）；`node test/html-render.test.mjs` → exit 0（568）；新增 `node test/walk-proof.test.mjs` → exit 0（4/4：新 proof 单层正文、无步骤框、旧 steps 兼容、损坏围栏安全回落）；全仓 `test/*.test.mjs` 在新增该测试前 **216/216** 文件通过；`node --check` 两个 Host 文件 exit 0。
- 例子锚定：`startAnswer()` 现在从 `prepared.source.theorems` 的真实 `kind:'ex'` 记录中取最多 8 个候选（按目标页距离排序，传 id/label/page/原文前 900 字）到 `task.examples`，`answerTaskPrompt()` 列出候选并要求新 `proof` JSON 含 `exampleId` 且只能从候选选；`runAnswerTask` 对**新 proof 格式**强制校验 `exampleId ∈ task.examples`（旧 steps/纯文本 legacy 测试数据保持兼容，不因缺少新字段被拒）。所选 exampleId 随 `walk.text` 的 proof JSON 原样保存，可追溯。
- 风险／未覆盖：① 未调用真实模型验证它对候选的选择与连续 proof 写作质量，也未在真实 DSH 重启后进行屏幕/打印手测；只读 c17 的 before/after 样张已给用户确认（`.dsh-scratch/t35-proof-sample/`），不提交书籍原文；② 旧已保存的 steps walk 不改写、不重生成，继续按旧步骤折叠显示；只有新生成/重做的 proof 用新连续正文；③ 新 proof 最大宽度 `WALK_BODY_LIMIT * 4`，超出回落旧解析/坏围栏；模型若输出 steps JSON 仍被当作 legacy 接受，未强制拒绝；④ 生产 prompt 是否总能输出有效 exampleId 需用户真实重做一张卡手测；⑤ 不改历史测试 fixture 的旧答案语义。
- 给 CHANGELOG 的草稿：“按例子的证明”不再写成编号步骤小清单：现在会先用本章真实例子定位定理，再用连续的教材式叙述讲清证明的关键转折与估计，只保留一层主折叠；旧的证明仍可正常阅读。

## T-20261218-37 · notebook 顶层 reflections /「我的感悟」：数据模型、写入原语、路由动作、投影与页面交互

- 状态：**已完成（待用户验收）**；从 `6936ad6` 继续沿用已确认的顶层 `notebook.reflections[]` 方案，没有改回 block/card 方案。首轮本地提交 `2f1064a` 后，按用户两轮反馈修正了「我的感悟」的极简虚线 + 模式与定义卡分段；仅本地提交，未升版、未 push、未发布。
- 用户可感知：
  - 默认阅读时笔记页保持干净，**不显示也没有可点的接缝**；顶栏「我的感悟」是「添加我的感悟卡片」开关（悬停提示「添加我的感悟卡片：显示可点击的虚线接缝」，按下态有高亮）。打开后，每张卡片前和每节末尾出现一条细虚线，线正中间只有一个极简的 `+`（无文字、无胶囊边框），悬停/聚焦有说明 tip；再按顶栏按钮收起并失去交互。点击 `+` 在页内编辑器写 Markdown/LaTeX，保存后留在锚定卡片的上方/下方；不占卡片 address，不改任何 AI 块，AI 重新生成或清空笔记也不会覆盖它。
  - 感悟卡标题固定「我的感悟」；卡片底部是与其他卡片动作同款的低对比文字按钮 编辑 / 删除（无边框底块）；删除写入墓碑，全量视图显示「已剪枝」和「恢复」，节选视图隐藏，恢复后回到原锚点。编辑器浮层 560px 宽、文本域 200px 高、1px 描边 + 一档阴影，明暗主题和 1280/1600/1920 三档宽度都不溢出；新建时不显示 删除，编辑时才出现。编辑器挂在阅读根节点内，继承 V3 纸本/夜校样的 --note-* 与 --type-* tokens：米白卡面、宋体「悟」字戳标题、深绿主按钮、同色聚焦描边，明暗主题一致。
  - 打印时接缝、编辑行、恢复按钮和编辑器全部隐藏，感悟正文照常打印。
  - **定义卡分段修正**：T-30 补齐的 c17 `def-s1-n1` 等定义原文只有单换行，之前被 Markdown 合并成一大段；首版按每个源换行拆成 7 段又显得太碎。现在 `pushDefinitionText` 把同一句里的公式/续行留在同一段，并在累计约 170 字的句末才另起一段；c17 该定义显示为 3 个自然段，短定义保持紧凑一段，既不糊成一大块也不切成碎纸条。
- 入口（阶段 1–2，既有提交）：`src/host/stores/notebook.js` 的 `normalizeNotebook` / `emptyNotebook` / `saveReflection` / `deleteReflection`；`src/host/routes/notes.js` 的 `NOTEBOOK_ACTIONS` 与 POST `/pdfdesk/notebook` 的 `save-reflection`、`delete-reflection`。首轮修正：`saveReflection` 编辑已有记录时保留原 anchor（此前只保留了 position），与已确认契约「编辑只更新 markdown/updatedAt，不改锚点」一致。
- 入口（阶段 3–4 投影/渲染，首轮 + 第二轮）：
  - `src/host/note-projection.js`：新增 `reflectionFallbackSection()` / `placeReflectionCallouts()`，`projectNoteDocument()` 按 anchor `before`/`after` 移到锚点卡首/末个 callout 旁，锚点卡在当前视图没渲染时降级到所属节末尾，未知地址降级文档末尾，同名锚点同位置保持存储顺序，`callouts` 描述符同步重排并带 `reflection:{id,anchor,position,deleted,markdown}`，无 reflections 时字节不变；新增 `pushDefinitionText()` / `DEFINITION_PARAGRAPH_TARGET = 170`，`entryCallouts()` 对 `sourceKind === 'def'` 的引用正文做自然段分组（显示层只读，不改 source/notebook）。
  - `src/host/html-render.js`：`reflectionOf()` / `reflectionSeamHtml()` / `reflectionActionHtml()` 与 `calloutAnchorAttributes()` / `renderBlockquoteOpen()` / `renderBlockquoteClose()` 渲染 `pdfdesk-co--reflection` 卡、固定标题、无边框编辑/删除/恢复按钮、隐藏源码 textarea；接缝改为整行细虚线按钮 + 居中 `+`（`pdfdesk-reflection-plus`，带 aria-label / data-tip），打印样式去掉接缝、操作行和编辑器。
  - `src/host/note-reader.js`：`decorateNoteReader()` 顶栏按钮改为 `data-reader-action="reflection-add-mode" aria-pressed="false"`，root 带 `data-reflection-add="off"`，节末 `after` 接缝（无可见卡片的节用节 address 兜底）；`NOTE_READER_CSS` 默认隐藏接缝、`[data-reflection-add="on"]` 才显示、按下态高亮，编辑器浮层样式改成 body 级独立选择器（修复此前 input/删除按钮隐藏规则被 `.pdfdesk-has-reader` 作用域挡住的问题）；`NOTE_READER_SCRIPT` 新增 `setReflectionAddMode()` 与开合逻辑（去掉旧的直接开编辑器 `openNewReflectionAtSection`），保留编辑器里的保存/删除/恢复/Escape 与 `pdfdesk:reflection` 消息。
- 入口（阶段 4 客户端）：`src/client/features/workspace/address-bridge.js` 新增 `readReflectionMessage()`（`pdfdesk:reflection` 独立消息门禁：来源必须是已注册 note/html frame，op 只许 save/delete，id 必须 `ref-…`，markdown 1–20000 字，anchor ≤200 字）；`src/client/app/panes/reader.js` 新增 `submitReflection()`，收到后把 save/delete 交给既有 `POST /pdfdesk/notebook` 的 `save-reflection` / `delete-reflection`（恢复也用 save，带原 id），成功或失败都 `forgetNoteHtml` + `setNotePageRevision` 重读当前章节页面。
- 原因：先前阶段只落了存储、路由和章末兜底投影，用户还没有办法在笔记里写/改/删自己的感悟，也无法把它放到相应卡片旁；首轮补齐交互闭环并修编辑改 anchor 的偏差。随后用户指出接缝像「按钮」太丑、顶栏按钮应切「添加模式」、定义卡被 T-30 补齐后变成一大段又一度分成太多段；第二轮据此调整视觉、交互与定义分段，并把 `真实 DSH 窗口` 里发现的编辑器作用域/隐藏按钮 CSS 缺陷修掉。
- 契约：顶层 `reflections[]` 字段/上限与已确认 schema 不变（`{id, anchor, position:'before'|'after', markdown, createdAt, updatedAt, deletedAt}`，≤200 条，markdown ≤20000）；无新路由、无新 locale 键、无新 localStorage 键、无新存储文件；`pdfdesk:reflection` 为内部页面消息类型；`saveReflection`/`deleteReflection`/`readReflectionMessage` 为内部导出，`package.json` exports 未动。`client.js` 已重建（3090.5 KB）；`vendor/host-ui.*` 重建后无内容 diff。`pushDefinitionText` 只作用于定义卡的显示投影（notebook/source 磁盘内容不改）。
- 验证：
  - `node test/reflection-notes.test.mjs` → exit 0，**64/64**：纯 store 的新建/编辑保锚点/墓碑/恢复/拒绝坏记录/200 上限；projection 的 before/after/同锚点顺序/同节末尾与文档末尾降级/full 墓碑 vs polished 隐藏/描述符重排/reflections-only/无 reflection 零变化；渲染的固定标题、编辑删除恢复、隐藏源码转义、细虚线 + 接缝、顶栏开关与默认隐藏/按下显示、hover 文案、打印隐藏、bridge 门禁、reader pane 接线、真实 `createHandler` 路由端到端 save→update→delete→GET 回读→bad-reflection 400→持久文件含 `reflections[]`。
  - `node test/definition-guide-completeness.test.mjs` → exit 0，**18/18**（含新增：短定义保持紧凑一段；长定义里公式/续行仍在同段，句末累计够长才分段）。
  - `node test/note-projection.test.mjs` → 343/343；`test/notebook.test.mjs` → 261/261；`test/routes-notes.test.mjs` → 152/152；`test/note-reader.test.mjs` → 65/65；`test/note-html.test.mjs` → 125/125；`test/html-render.test.mjs` → 568；`test/stores.test.mjs` → 139/139；`test/workspace-split.test.mjs` → 360/360。
  - **真实 DSH 窗口（重载插件 + 刷新后）**：打开 c17 §1 笔记页确认顶栏「我的感悟」出现、悬停提示为「添加我的感悟卡片：显示可点击的虚线接缝」、定义卡按 3 段显示；点顶栏后按钮高亮且卡片上下出现细虚线 + 居中 `+`；点 `+` 打开页内编辑器（200px 高文本域，只有取消/保存，无删除按钮）；粘贴 Markdown 点保存后页面自动重读，页面上方出现「我的感悟」卡和 编辑/删除；直接读取真实 c17 notebook JSON 确认 `ref-mxt73xj4-0`、`anchor: def-s1-n1`、`position: before`、markdown、createdAt/updatedAt 已写入。测试后已用测试前备份恢复 c17 notebook（hash 一致，`reflections` 回到 undefined，卡片 85 张），无测试数据残留。编辑→删除→恢复这一整链未能在真实窗口内完成（用户在此期间切入对话视图操作），由真实路由 Node 端到端测试、消息门禁测试与无头 Edge 编辑态覆盖。在此过程中还发现并修复了编辑器文本域过矮/新建态删除按钮漏出的 CSS 作用域问题。
  - **无头 Edge（真实 c17 source/notebook 只读投影 + 内存加 2 条样例感悟，不写用户数据）**：`.dsh-scratch/t37-ui-shots.mjs` → 明暗各 1280/1600/1920 截图 `t37-{light,dark}-{1280,1600,1920}.png` + 无接缝态 `*-rest.png` + 编辑器/编辑态/感悟卡截图；断言默认 `aria-pressed=false` 且 seam 宽 0，按下后 `aria-pressed=true` 且 seam 宽 760、`+` 文本、无旧文字胶囊、三档 `overflowX=0`、编辑器 560px/输入 200px/无删除按钮、编辑态删除按钮显示；截图已人工查看明暗与极简虚线样式。
  - 全仓 `test/*.test.mjs`：**218/218 文件通过**，exit 0（首轮曾出现一次既有 `note-task.test.mjs` 临时目录 rename EPERM，重跑通过；第二轮最终整轮全过）。
  - `node --check client.js`、`index.js`、全部 `src/host/*.js` / `routes/*.js` / `stores/*.js` 与改动客户端文件 exit 0；`NOTE_READER_SCRIPT` 抽取语法检查 exit 0。
  - `node scripts/arch-snapshot.mjs` → exit 0（`routes=146 source=modules prefix=3 zh=en=1821 localStorage=53 endpoints=124`）；`node scripts/check-routes.mjs` → exit 0；仓库外 `node .dsh-scratch/check-keys.mjs`、`check-deps.mjs` exit 0。
  - `npm.cmd run build:client` → exit 0（3090.5 KB）；`npm.cmd run build:host-ui` → exit 0（host-ui.cjs 151713 bytes / host-ui.css 18804 bytes，需 danger-full-access 因为 esbuild 在 workspace-write 下 spawn EPERM；产物无 diff）。
- 风险／未覆盖：
  1. **真实 DSH 窗口只完成了保存链路的手测**；编辑→删除→恢复全链未在真实窗口点完（窗口被用户切入对话视图），由真实路由端到端 Node 测试、消息门禁测试、静态渲染断言与无头 Edge 编辑态覆盖，仍需真实重启/刷新后手测一次（client 改动不热更新；改完需重启/刷新）。
  2. 页内编辑器在 sandboxed iframe 中通过 `postMessage` 交给父页面；写入失败时父页面会提示并重读页面，正在编辑但未保存的 textarea 文本会丢（与既有笔记卡动作的失败重读一致）。
  3. 「同节末尾」降级依赖 source index 的节归属；源里完全没有的锚点地址会降级到文档末尾而不是猜测节。节末接缝锚定到最后一张可见卡片 address（position after）；没有可见卡片的节用节 address 兜底。
  4. `pushDefinitionText` 是显示层启发式（约 170 字的句末目标，显示数学块/续行保持同段），不是语义段落识别；不同书籍可能仍有更理想的断段，需要用户按真实书页手测后再调阈值或规则。它只影响定义卡投影，不改存储/source。
  5. 全量测试里既有 `note-task.test.mjs` 的 temp rename EPERM 偶发仍在；未运行需真实环境的 `host-test.mjs`；未升版本、未更新 README/CHANGELOG 版本号、未发布。
- 给 CHANGELOG 的草稿：
  - 笔记页可以添加「我的感悟」了：顶栏「我的感悟」打开添加模式后，卡片之间会出现细细的虚线，点中间的 `+` 就能写自己的 Markdown/公式；再点收起。写好的感悟留在对应卡片旁，不会被 AI 重写或清空，可以编辑、删除并从「全部」视图恢复；打印只保留正文与感悟本身。
  - 补齐后的定义卡不再挤成一大段，也不会被切得太碎：同一句里的公式留在同一段，句子凑够一段长度再分段，读起来更接近书里的停顿。


## T-20261219-01 · 「选择文字」在无 PDF 文字层的扫描页回退 OCR 文本

- 用户可感知：在扫描版 PDF 上点「选择文字」不再无反应：该页若有 OCR 结果，会在页内显示可原生选中、复制原文、引用到聊天的 OCR 文本面板；尚未 OCR 的页会明确提示「这一页没有可选择的文字层（扫描页尚未 OCR）」。PDF 自带文字层时仍使用原 PDF.js 透明 TextLayer 覆盖与拖选。
- 原因：T-36 MVP 只挂 PDF.js TextLayer；用户手测的卓里奇数分二 c17 是纯扫描 PDF（PyMuPDF 读取首 0 字符、只有 image），`page.getTextContent()` 返回空 items，TextLayer 无 span 可拖选且没有任何提示。无头 Edge + 有文字层样张 PDF 隔离验证 TextLayer 可正常拖选（得到「1.1 定义」），排除 CSS/拖选逻辑问题。
- 入口：`src/host/routes/ocr.js` 的 `/pdfdesk/chapter-ocr` 新增只读动作 `page-text`（读取 durable OCR sidecar 的指定页 `pages[].text`，不调模型、不扣费）；`src/client/features/reader/text-select.js` 在 `getTextContent()` 的 items 为空时调用该动作，渲染 `.md-pdf-text-fallback` 可选中面板或空态提示；`src/client/app/theme.js` 增加 fallback 面板样式（全部使用带 `--dsw-*` 回退的 `--pdf-*` tokens）；`src/client/shared/locale.js` 中英各 +2 个键（`textSelectNoText`、`textSelectOcrFallback`），`test/arch/snapshot.json` 更新为 zh=en=1823。`test/pdf-text-select.test.mjs` 扩为 15/15。
- 验证：`node test/pdf-text-select.test.mjs` 15/15；`test/ocr-route.test.mjs` 31/31；`test/ocr.test.mjs` 65/65；`test/theme-scope.test.mjs` 17 checks；`test/note-reader.test.mjs` 65/65；`test/client-modules.test.mjs` 9；`test/client-build.test.mjs` 16；全仓 `test/*.test.mjs` **218/218 通过**；`arch-snapshot` 通过（routes=146/zh=en=1823/localStorage=53/endpoints=124）；`check-routes` 通过；`npm run build:client` 重建 **3093.7 KB**；`npm run build:host-ui` 通过（产物无 diff）。
- 风险／未覆盖：回退面板使用 OCR sidecar 的 page text（含 Markdown/LaTeX），按页级显示、不是原版面坐标对齐；没有 OCR sidecar 的扫描页只能看到空态提示；本次未再次在真实 DSH 窗口手测 c17 的回退面板，需刷新/重启后确认。新增 locale 键已同步快照，仅本地提交、未 push/未发布。
- 给 CHANGELOG 的草稿：扫描版 PDF 现在也能用「选择文字」选中该页已识别的 OCR 文本，复制或引用到聊天；还没有 OCR 的页面会明确告诉你原因，不再点了没反应。


## T-20261219-02 · 「选择文字」复制/引用按钮可点 + 选区不越界

- 用户可感知：在带 PDF 文字层的页面上选中文字后，浮出的「复制原文 / 引用到聊天」按钮现在可以点击（之前 `pointer-events:none` 从 `.md-pdf-text-select` 继承导致按钮点不下去，Ctrl+C 仍然有效）；拖选不再轻易扩到整页/大量无关文字，选区限制在本页文字层内，复制与引用只取实际选中的文字。
- 原因：动作条是 `.md-pdf-text-select { pointer-events:none }` 的子元素，原先没有恢复 `pointer-events:auto`；选区越界来自直接使用裸 `TextLayer` 而缺少 PDF.js `TextLayerBuilder` 的 `endOfContent` 选中边界保护，且 `.markedContent` 被当作绝对定位空盒而非 `display:contents`。
- 入口：`src/client/features/reader/text-select.js` 给动作条 inline style 加 `pointerEvents:'auto'`；挂载后追加 `.endOfContent` 并在 mousedown 加 `.selecting`、pointerup/pointercancel/blur 移除；`src/client/app/theme.js` 把 `.md-pdf-text-layer .markedContent` 改为 `display: contents`，并加 `.endOfContent` / `.selecting .endOfContent { top:0 }` 规则；`test/pdf-text-select.test.mjs` 扩为 18/18。用真实 Serre 第九章带文字层 PDF 的无头 Edge 隔离复现：同行拖选只得到 `CHAPTER9`，双击也只选中 `CHAPTER9`。
- 验证：`pdf-text-select.test.mjs` 18/18；`theme-scope.test.mjs` 17 checks；`client-build.test.mjs` 16；`npm run build:client` 重建 3094.8 KB；全仓 `test/*.test.mjs` 218/218 通过；`arch-snapshot` 通过。仅本地提交，未 push/未发布。
- 风险：未在真实 DSH 窗口重新手测按钮点击和再次拖选（用户将手测）；OCR 回退面板为页级文本面板，不在原版面坐标。用户需刷新/重开 DSH 生效。
- 给 CHANGELOG 的草稿：PDF 选字后的「复制原文 / 引用到聊天」按钮现在能正常点击，拖选不会再把整页内容一起带进来。


## T-20261219-03 · Serre c09 译文公式恢复排版、页数回到 6 页、叠加 layout 补齐

- 状态：**已完成（待用户验收）**；仅本地提交，未 push、未升版、未发布。
- 用户可感知：Serre 表示论 c09 的 `_translated.pdf` 与 `_overlay.pdf` 已用逐页译文缓存重排（**没有调用翻译模型**）：两份都是 **6 页**，与原文页数相等，第 7 页不再被「原/译页数必须相等」挡住。译文 PDF 不再出现「原始 LaTeX 照排」：warn 从 815 字节变为 0 字节，279 处公式按 Typst 数学排版，包括 `${}^sH=sHs^{-1}$` 这种左肩标。第 4、5 页的 `page-004.layout.json` / `page-005.layout.json` 已生成，叠加层 6 页全有 layout，块数与 blocks.json 一致、无 overflow。其它被旧渲染标记占着的已翻译章节，在 Host 重载新代码后首次打开双语/叠加会从已付费的逐页缓存自动重排一次（新的 `.render-version` 修订号 `r2`），之后按新标记跳过。
- 根因（两个独立问题叠加）：
  1. `tools/latex_to_typst.py` 的 `Converter.parse_sequence` 对 `^`/`_` 的空底数保护用了 `if not any(piece.strip() for piece in out)`——只要前面出现过**任何**非空片段就不补空原子。`{}^sH` 在公式开头时侥幸通过（输出 `""^(s) H`，经 Typst 0.15.1 实际编译确认合法），但在 `R({}^sH)` 里 `out` 已有 `R`、`(`，空组 `{}` 产出空串后 `^` 直接挂在 `(` 后面，生成 **`R(^(s) H)`**，Typst 报 `error: unexpected hat`（全章 doc.typ 253:100）。首次编译失败 → 去强调纯文本仍失败 → 全章 279 处公式退回原始 LaTeX 照排；overlay 第 4、5 页同因失败并回退整页重排（`tr-mxtthre1.json` 记录 `overlayReflowPages:[4,5]`、`page-004/005.layout.json` 缺失）。**交接 §28 猜测的 `""^(s)` 本身并不非法**；已用 Typst 0.15.1 直接编译 `$""^(s) H = s H s^(- 1)$` 退出码 0，并用负对照确认 `$R(^(s) H)$` 才报 `unexpected hat`。修复：改为检查紧挨在脚本前面那一段 `if not out or not out[-1].strip(): out.append('""')`；`\chi-{}^s\chi` 也由挂在减号上的 `-^(s)` 变为 `- ""^(s)`（语义更接近 LaTeX 的 `-{}^s\chi`）。
  2. `POST /pdfdesk/rebuild-translated`（`src/host/routes/translation.js`）重排时只传 `MATH_DESK_NO_TITLE` / `MATH_DESK_PAPER`，漏传了翻译任务（`src/host/translate-job.js`）渲染时用的 `MATH_DESK_FONTSIZE`。翻译任务按原书正文 9.7857pt 取 `9pt` 类；客户端打开双语时会自动调用 rebuild-translated，路由用默认 11pt 重排并覆盖了任务产物——所以即使只修转换器，重排后仍是 **7 页**（page-004 末尾两行溢出到第 5 页，随后整体错位）。修复：`fontClassOf` 从 `src/host/translate-job.js` 导出，路由读 `pdf_fontsize.py` 并传 `MATH_DESK_FONTSIZE`（与任务同一映射），重排后回到 **6 页**。
  - 为让旧的 `2.1.0-typst` 缓存标记失效，`renderTag` 追加修订号：`${PLUGIN_VERSION}-${engine}-${TRANSLATED_RENDER_REVISION}`（当前 `2.1.0-typst-r2` / `2.1.0-latex-r2`），相关草稿文件名同键。实际书库缓存的 `.render-version` **暂保留旧值 `2.1.0-typst`**：若正在运行的 Host 还没重载新路由，旧代码看到旧标记会跳过，不会把已修好的 6 页译文用 11pt 覆盖回 7 页；Host 重载后新代码会按 `r2` 与新字号自动重排一次并写新标记。本轮手动重排的产物已等于新代码预期产物（9pt、无警告、6 页）。
- 入口：
  - `tools/latex_to_typst.py` `Converter.parse_sequence`（空底数脚本保护条件）。
  - `src/host/translate-job.js` `fontClassOf`（改为 `export`，逻辑不变）。
  - `src/host/routes/translation.js` `TRANSLATED_RENDER_REVISION = 'r2'`、`rebuild-translated` 处理器的 renderTag、`pdf_fontsize.py` / `MATH_DESK_FONTSIZE`。
  - `test/latex-to-typst.test.mjs`（新增，22 checks：静态守卫、真实 Python 转换 10 例、fontClassOf 映射、Typst 编译正/负对照；没有 Python / Typst 的机器会明确 SKIP 执行项，静态项仍通过，退出码 0）。
  - `docs/TRANSLATION.md` 缓存说明同步「版本 + 引擎 + 渲染修订号」与字号类。
  - 验证产物（书库 `_产出`，不进 git）：`Serre表示论_c09_第九章_ArtinsTheorem_p075-080_translated.pdf`（6 页，245,807 bytes，SHA-256 `194B090602241891DCBF6C153148CBAC54BE7CA127E48C42BD709207B5CBB5CD`）、同名 `.warn`（0 字节）、`..._overlay.pdf`（6 页，483,381 bytes，SHA-256 `3A2220ADEE5E67A417765FD30FC7DC870B5A28BEB2EE88C66F6043EACC730AA7`）、缓存 `page-001..006.layout.json`。重排前备份在 `.dsh-scratch/typst-fix-serre/backup-before/`（不进 git）。
- 契约：无新路由、新 locale 键、新存储、新 schema、无 `package.json` 改动、无客户端改动（`client.js` 未重建，3,169,053 bytes / SHA-256 `69B7EA298E6B97179D7DDC0E7ACDB920C1EC7975DB73F31F10F869DB0C68F9B7`）。`.render-version` 缓存标记值格式增加渲染修订后缀（cache-only，不属用户数据）；`fontClassOf` 增加内部导出（package exports 未动）。arch snapshot 不变：`routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - `node test/latex-to-typst.test.mjs` → exit 0，22 checks（含 Python 真实转换与 Typst 编译）；负对照 `R(^(s) H)` 确实被 Typst 以 `unexpected hat` 拒绝。
  - 全仓 `test/*.test.mjs` → **219/219 文件 exit 0**（旧 218 + 新 1；逐文件运行汇总 TOTAL files=219 failed=0）。
  - `node scripts/check-routes.mjs` exit 0；`node scripts/arch-snapshot.mjs` exit 0 无 diff；`node --check src/host/routes/translation.js`、`node --check src/host/translate-job.js` exit 0；`python -m py_compile tools/latex_to_typst.py` exit 0。
  - 临时真实路由集成测试 `.dsh-scratch/typst-fix-serre/rebuild-route-test.mjs`（`danger-full-access` 起 Python 子进程）→ **9 checks, 0 failures**：旧 r1 标记不跳过 → 重排 200；输出 PDF 正文字号中位约 10pt（不是默认 11pt）；warn 为空（未退回 LaTeX）；标记写为 `2.1.0-typst-r2`；第二次调用 skipped=true；夹具 1 页。
  - 真实 c09 重排（书库缓存 → 书库 `_产出`，零模型调用）：translated 6 页 439.4×666.2，warn 0 字节（之前 815 字节、279 处公式照排）；overlay 6 页；layout 1–6 全部存在，块数 10/21/20/18/20/12 与 blocks.json 一致，6 页 `overflow>0` 全为 0、`scale<1` 全为 0。转图人工查看 translated p3/p4/p5 与 overlay p4/p5：`{}^sH=sHs^{-1}`、`{}^s\chi`、`R({}^sH)` 等按公式排版，第 4 页在 9pt 下完整落在单页，p5 的总和/分段公式正常；overlay p4 全 18 块、p5 全 20 块都在，无缺页无整页重排。
  - 临时既有测试：`translate-job-typst-test.mjs` exit 0（TRANSLATE JOB OK）；`translate-ai-route-test.mjs` exit 0（TRANSLATE AI ROUTE OK）；`typeset-route-test.mjs` exit 0。`translation-cache-test.mjs` exit 1 仅卡在既有陈旧断言「五个缓存读写点用新助手」（它期望 routes 源码里 `chapterCacheDir(` 出现 5 次，实际 `HEAD` 已是 6 次，本改动前后都是 6 次，与本单元无关）。`host-test.mjs` 本轮未跑。
- 风险／未覆盖：
  1. **真实 DSH 窗口未手测**；Host 需重载新路由代码。重载前打开 c09 因标记仍是旧值旧路由会跳过重排，看到的是已修好的磁盘产物；重载后首次打开会用新逻辑重排一次并写 r2 标记。
  2. 其它旧标记的已翻译章节在 Host 重载后首次打开双语/叠加会各自动重排一次（typst 与 latex 引擎均如此；只用逐页缓存，不再调翻译模型；latex 引擎会多花一次 XeLaTeX 编译时间）；从未打开双语的旧缓存保持原样直到打开。
  3. 只对 Serre c09 做了真实产物重排与转图人工查看；其余章节未逐个验证。PDF 中已有的小瑕疵（个别标题在 overlay 中换行、`#box` 行内公式两端略宽的间距）不在本单元范围，未改。
  4. 新增测试在无 Python 的机器上只跑 9 条静态检查并 SKIP 执行项；Typst 不在时再 SKIP 编译项。本机 Python 3.10.8 与 Typst 0.15.1 下 22 条全过。
  5. 翻译慢/良品率还受模型与提示词影响，本轮未改提示词或模型调用量。仅本地提交，未 push/未升版/未发布。
- 给 CHANGELOG 的草稿：修复了部分译本公式全部退回 LaTeX 原码、页数变多以及叠加层缺页的问题：这类译本现在会按公式正确排版、页数与原文一致，叠加译文逐块贴合原页；已缓存的译本第一次打开时会自动重排一次，不会重新请求翻译。


## T-20261219-04 · 双语/覆盖翻译标题加粗（沿用框选视图标题层级）+ 框选翻译跨页/重复拖框加固

- 状态：**已完成并本地提交（待用户验收）**；未 push、未升版、未发布。
- 用户可感知：
  - **双语对照和覆盖翻译**所用的 `_translated.pdf` 现在与框选翻译共用同一套标题判定：标题块按层级用加粗的 `#` / `##` / `###` 排版。Serre c09 实测：`第9章`、`阿廷定理` 为一级标题，`9.1 环 R(G)`、`9.2 Artin 定理的陈述`、`9.3 第一个证明`、`9.4 (i)⇒(ii) 的第二种证明` 为二级标题，`对 (i)⇒(ii) 证明的应用` 为三级标题（1.28em / 1.14em / 1.04em，粗体）。重排后仍为 6 页、warn 0。其它已翻译章节在 Host 重载 r3 代码后首次打开双语/覆盖会自动重排一次（只读逐页缓存，零模型调用）。
  - **框选翻译（主阅读器）**：针对反馈「换页后拖拽出现禁止标识、一页里只能拖一个框」做了加固——拖框草稿改由 ref 与 state 同步持有，`pointerup` 在 `setMaskDraft` 的 updater **之外**读取草稿并提交 masks（旧的 `savePageMasks(...)` 写在 state updater 里，属于渲染阶段副作用，会和 `masksRef` 快照竞态）；`pointerdown` 只接受主键并调用 `preventDefault()`，避免拖拽被浏览器接管成原生文字/图片拖选（禁止光标）；`pointercancel` 也走收尾；换页/换章节丢弃未完成草稿。**但该症状没能在本地真实 `ReaderView` 无头夹具中复现**（真实 c09 原 PDF/叠加 PDF/布局、位图路径与文本层路径都试过，单页可连续拖多框、翻页后第一页与第二页均可拖多框，11 条相关检查全过），所以这部分是根因加固/假设，**仍需用户在真实 DSH 窗口复核**；若仍出现，需要用户截图并留意控制台报错。
- 入口：
  - 新增 `tools/translation_headings.py`：把 `md2overlay_typst.py` 里原有的 `heading_of` / `numbered_level` / `running_head` 及标题阈值常量原样迁出（单一判定来源）；新增 `mark_translated_blocks(blocks)`（把缓存块 md 拼成页面文案，并按块的大小/编号/显式 `#` 加标题标记）、`marked_block_md`、`cache_markdown(cache_dir)` 及 CLI `python translation_headings.py <cache-dir>`。
  - `tools/md2overlay_typst.py` 改为 `from translation_headings import (...)`，删掉本地重复定义；渲染结果与 r2 产物一致（真实 c09 叠加重排到 scratch → 6 页，SHA-256 `19DF297FE780D7442E09501DA01C4618815B8176785A39DF465E1F941276A99F`，与当前实际 `_overlay.pdf` 相同）。
  - `src/host/routes/translation.js`：`TRANSLATED_RENDER_REVISION = 'r3'`；`rebuild-translated` 先尝试 `toolOutput(translation_headings.py, [cacheDir])` 生成带标题标记的 draft，失败或无块缓存则回落原 plain chunks。
  - `src/host/translate-job.js`：翻译任务首次渲染 reading PDF 前同样调用 `capture(translation_headings.py, [cacheDir])` 生成 `markdown`。
  - `src/client/features/reader/reader.js`：新增 `maskDraftRef`；`maskDown`/`maskMove` 同步更新 ref 与 state；`maskUp` 在 ref 上读草稿、先 `setMaskDraft(null)` 再 `savePageMasks([...masksRef.current, draft])`；`masksLayer` 增 `onPointerCancel: maskUp`；新增 `useEffect` 在 `[reader.page, reader.bookId, reader.code]` 变化时清空 `overlayStart`/`maskDraftRef`/`maskDraft`。
  - 测试：新增 `test/translation-headings.test.mjs`（14 checks：静态接线 + Python 真实判定/CLI）、新增 `test/mask-draft.test.mjs`（8 checks 静态守卫）；`test/latex-to-typst.test.mjs` 的渲染修订断言由固定 r2 放宽为 r2+（22 checks 仍全过）。
  - 验证产物：书库 `_产出` 的 `..._c09_..._translated.pdf` 已按带标题稿重排为 6 页（260,974 bytes，SHA-256 `97227BC2121A43F6A0FC198E7E3E6FE8C639278E9983AD7D4957FAE4DC8B7751`，warn 0 字节）；`..._overlay.pdf` 6 页 483,364 bytes。当前缓存 `.render-version` 为 `2.1.0-typst-r2`（未手动改成 r3）：仍在跑的 r2 Host 会跳过、保留这份带标题的译文；Host 重载 r3 后首次打开会自动重排一次并写 `r3` 标记。
  - 构建：`node scripts/build-client.mjs --out client.js` → `client.js` 3,169,633 bytes / 3,095.3 KB，SHA-256 `F8203EFB9BD91DA5C3D6C285AB67AC9DEF5D60A23E874E186E207DA95C07E5A8`；`node scripts/build-host-ui.mjs` 成功（host-ui.cjs 151713 / host-ui.css 18804，无 diff）。
- 契约：无新路由、locale 键、存储键、schema、`package.json` 改动；`.render-version` 修订号 r2→r3（cache-only）；新增 Host 工具脚本 `tools/translation_headings.py`（内部 Python 模块，不改 package exports）；`src/client/features/reader/reader.js` 行为加固。arch snapshot 不变：`routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - `node test/translation-headings.test.mjs` → exit 0，**14 checks**（含 Python 真跑：`第9章`→`#`、`9.1 环 $R(G)$`→`##`、大小更大的短行→`###`、正文/带句号短行不变、已显式 `#` 原样保留、cache 仅对块缓存页加标记、CLI exit 0）。
  - `node test/mask-draft.test.mjs` → exit 0，**8 checks**（ref 草稿、主键+preventDefault、maskUp 不在 updater 内保存、pointercancel、翻页清理）。
  - `node test/latex-to-typst.test.mjs` → exit 0，22 checks；全仓 `test/*.test.mjs` → **221/221 文件 exit 0**；`check-routes`、`arch-snapshot`、`check-keys`、`check-deps`、`node --check client.js`/reader.js/translation.js/translate-job.js、`python -m py_compile` 两工具均 exit 0。
  - 真实 c09 标题稿（`translation_headings.py <cache>` → md2typst 9pt）：6 页，warn 0；转图人工看 headed p1/p6：第9章/阿廷定理/9.1 明显加粗分级，p6 `对 (i)⇒(ii) 证明的应用` 三级加粗，正文不加粗、排版不溢出。
  - 无头 Chrome 真实 `ReaderView` 夹具（`.dsh-scratch/mask-bug/`，真实 c09 PDF/overlay + 实际 layout/块数据、mock Host JSON）：主机/翻译下拉/轨道工具真实 DOM，CDP 真实鼠标拖拽；改动前后 p1 连续拖出 2 个框、点真实“下一页”后 p2 连续拖出 2 个框；位图路径与（夹具里人为带 md 的）文本层路径都通过。**这是复现尝试而非 bug 复现**：原报的“换页后不能拖/一页一个框”未在该夹具出现。
  - 临时路由集成 `.dsh-scratch/typst-fix-serre/rebuild-route-test.mjs` 更新 r3 后 **9/9** 通过（r2 旧标记不跳过→重排→写 r3→二次 skipped，字号 10pt、warn 空）；`translate-job-typst-test.mjs` exit 0（TRANSLATE JOB OK）。
- 风险／未覆盖：
  1. **框选翻译的拖拽症状未稳定复现**：上述加固修正了代码层真实存在的渲染阶段副作用与原生拖拽风险，但不能证明就是用户环境的根因；需用户在真实 DSH 窗口刷新/重载后复测。若仍失败，请提供触发的章节/页、是否主栏或右栏预览、操作系统输入设备（鼠标/触控笔）及控制台报错。
  2. 标题加粗依赖 `page-NNN.blocks.json`；整页回退（没有块缓存）的页保持纯正文排版。标题判定沿用 overlay 的启发式，因此 `9.4：…`（全角冒号）或 `习题` 等与原框选视图一样不会被判成标题——两视图现在一致，但启发式本身仍可能漏判/误判。
  3. 真实 DSH 窗口未手测；r3 是缓存修订号，旧章节首次打开可能会重排一次（不调模型，拉丁/西里尔等非中文标题判定不受影响）。
  4. 只对 Serre c09 做了真实产物转图人工查看；其他章节未逐个验证。仅本地提交，未 push/未升版/未发布。
- 给 CHANGELOG 的草稿：双语对照和覆盖翻译里的章节标题现在会像框选翻译一样加粗分级，长文章的结构一眼能看出来；框选翻译的拖框也做了加固，避免浏览器把拖拽当成原生拖选，并让翻页/拖动后的每一页都能连续拖出多个取词框。


## T-20261219-05 · 索引 SVG 按钮移入「标注」工具条（主栏、分栏/右栏预览都改）

- 状态：**已完成并本地提交（待用户验收）**；未 push、未升版、未发布。
- 用户可感知：主栏阅读器顶栏（页码/缩放那一排）里原来的索引 SVG 按钮不再出现在顶栏，移到展开的工具条里的「标注」分组末尾，排在撤销/重做图标之后；右栏预览与分栏 PDF 面板的同一索引 SVG 按钮也从会折叠的顶栏行移到了下方「标注」标注工具行，排在疑问工具之后、笔记入口之前。按钮的图标、`aria-label`（索引）、`aria-expanded`、打开目录/书签/搜索、Ctrl/Cmd+F、点击跳转的行为都不变。
- 入口：
  - `src/client/features/reader/reader.js`：把 `h(IndexDrawer, { … origin: 'reader' … })` 从 `.md-reader-bar` 的页码下一项位置移到 `readerSectionAnnot` 的 `.md-reader-drawbar` 中、重做（redo）图标之后。
  - `src/client/features/reader/side.js`：顶行 `md-side-row-top` 去掉 `indexEntry,`，改放到 `.md-side-row-annot` 的 `md-side-section[data-label=标注]` 内、疑问工具之后、`notesRow` 之前（分栏的两个 PDF 面板与右栏预览共用 `SidePdfView`，因此一并生效）。
  - `src/client/app/theme.js`：索引触发器尺寸/颜色规则从 `.md-reader .md-reader-bar .md-index-trigger` 改到 `.md-reader .md-reader-drawbar .md-index-trigger`（右栏的 `.md-side .md-index-trigger` 不变）。
  - 测试：`test/index-drawer.test.mjs` 新增两条位置断言（主栏 in drawbar & not topbar；分栏/右栏 indexEntry 在 annot row 之后），共 16/16；`test/workspace-split.test.mjs` 把旧的「顶行含 indexEntry」断言改为「顶行不再含 indexEntry、标注行含 indexEntry」，360 checks 仍过。
  - 重建：`client.js` 3,170,006 bytes / 3,095.7 KB，SHA-256 `DB3A08D580D783F785FDF409D557044F4C209F44B138AB3BF44F4D5427608019`；`build-host-ui` 无 diff。
- 契约：无新路由、locale 键、存储键、schema、`package.json` 改动；仅调整现有组件的摆放位置与对应 CSS 选择器。arch snapshot 不变：`routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - 全仓 `test/*.test.mjs` → **221/221 文件 exit 0**；`test/index-drawer.test.mjs` 16/16；`test/workspace-split.test.mjs` 360 checks；`node --check` reader.js/side.js/client.js exit 0；`check-routes`、`arch-snapshot` exit 0。
  - 无头真实 `ReaderView` 夹具（`.dsh-scratch/mask-bug/verify-mask.mjs`，真实 c09 + mock Host JSON，真实 DOM 点击 `.md-tools-toggle` 展开工具条）：`.md-index-trigger` 的 `closest('.md-reader-drawbar')` 为真、`closest('.md-reader-bar')` 为假、顶栏 `.md-reader-bar .md-index-trigger` 不存在；展开后触发器 32×32、位置 x=1399/y=72，位于 `drawbar`（x=1104/y=72/w=327/h=32）之内，label=索引、含 `<svg>`；截图 `shots/01b-tools-open.png` 已人工查看：标注组末尾可见索引图标，顶栏页码/缩放区域不再有它、无重叠裁切。
  - 分栏/右栏位置由 `index-drawer.test.mjs`/`workspace-split.test.mjs` 静态断言 + 同一 `SidePdfView` 组件覆盖（未单独做右栏浏览器截图）。
- 风险／未覆盖：真实 DSH 窗口未手测（需刷新/重启加载新 client）；右栏/分栏的按钮位于 `md-side-section[data-label=标注]` 内，其 32px 方框沿用既有 `.md-side .md-index-trigger` 规则，未单独做窄栏截图验证换行。抽屉门户仍通过 `triggerRef.current.closest('.md-reader, .md-side')` 找根节点，移动后触发器的祖先仍是同一根，Ctrl/Cmd+F 与门户定位不变。仅本地提交，未 push/未升版/未发布。
- 给 CHANGELOG 的草稿：索引图标从阅读顶栏挪进了「标注」工具组里，主栏、分栏和右栏预览保持一致；打开目录/书签/搜索的用法不变。


## T-20261219-06 · 译文标题缩字号并拉开大/小标题层级 + 「选中文字」拖选复制失效修复

- 状态：**已完成并本地提交（待用户验收）**；未 push、未升版、未发布。
- 用户可感知：
  1. **双语对照 / 覆盖翻译的标题不再巨大，且大标题与小标题有清楚的字号差**：9pt 正文下，一级（章标题：`第9章`、`阿廷定理`）**12.60pt**、二级（节标题：`9.1 环 R(G)`、`9.2`、`9.3`、`9.4`）**10.80pt**、三级（`对 (i)⇒(ii) 证明的应用`）**9.72pt**，均加粗；旧产物一级与二级都是 16.13pt、三级 12.31pt（Typst 默认标题字号再乘 em 的结果）。Serre c09 已重排为 6 页、warn 0。
  2. **「选中文字」恢复拖选、复制、引用**：在无头 Chrome 143 + 真实 `ReaderView` + 真实 Serre c09 文本层里，修复前真实鼠标拖选得到 `getSelection()==''`、操作条不出现（复制当然不可用）；修复后同样拖选得到 `CHAPTER9 … The ring R(G) …` 选区，浮出「复制原文 / 引用到聊天」，点击「复制原文」显示「已复制」，`navigator.clipboard.readText()` 返回与选区一致的文本；`引用到聊天` 的按钮路径未改。OCR 回退面板未受影响。
- 根因：
  1. `tools/md2typst.py`（所有 reading PDF 共用）把 markdown `#` 与 `##` 都折叠成 Typst heading level 1（`level = min(max(marks - 1, 1), 3)`），且标题尺寸 `text(size: 1.28em/1.14em/1.04em)` 是相对 Typst 自带 heading 字号（约 1.4em/1.2em）再乘，9pt 正文下实测既过大又把一、二级压成同一字号（16.13pt / 16.13pt / 12.31pt）。译文稿因此虽然已打 `#`/`##`/`###`，一/二级看起来一样大且过粗大。
  2. `7759fb2` 给 PDF 文本层加的选区守卫：在文本层 `mousedown` 时加 `.selecting` 并把 `.endOfContent` 从页面下方扩到 `top:0` 盖住整个文本；在当前 Chromium 里一旦它盖住文字，拖选就不再延伸，锚点停在被按下的文本节点 offset 0，`getSelection()` 为空 → 没有选区、不弹操作条、复制失效。真实夹具中临时用样式把 `.selecting .endOfContent { top: 100% !important }` 后，同一鼠标拖拽立刻能选出多行文本，确认即此根因。
- 修复 / 入口：
  - `tools/md2typst.py`：新增 `MATH_DESK_TRANSLATED_READING=1` 分支（仅译文读版流程传，其余 reading PDF 维持原版式）：`preamble()` 用绝对字号 `size*1.40 / size*1.20 / size*1.08` 覆盖一/二/三级标题；`convert` 的 heading 分支在此分支把 `#`/`##`/`###` 映射为 Typst level 1/2/3（不再折叠 # 与 ##）。
  - `src/host/routes/translation.js`：`rebuild-translated` 的 render env 加 `MATH_DESK_TRANSLATED_READING: '1'`；`TRANSLATED_RENDER_REVISION` r3→**r4**（旧 `.render-version` 让该章首次打开自动重排一次）。
  - `src/host/translate-job.js`：翻译任务最终 reading PDF 的 render env 同样加 `MATH_DESK_TRANSLATED_READING: '1'`。
  - `src/client/features/reader/text-select.js`：删除 `beginSelection`/`endSelection` 与 `.selecting` class 的 mousedown/pointerup/pointercancel/blur 监听和清理（保留 `endOfContent` 放在页面下方作边界，保留 `markedContent { display: contents }` 与按钮 `pointerEvents:'auto'`）；`src/client/app/theme.js`：删除 `.md-pdf-text-layer.selecting .endOfContent { top: 0; }`。
  - 测试：`test/translation-headings.test.mjs` 增 3 条（14→17 checks：route/job 的 env、md2typst 分支，以及 Python 真跑 preamble 得到 12.60/10.80/9.72pt 且不再是 1.28em；`#/##/###` 生成 `= / == / ===`）；`test/pdf-text-select.test.mjs` 更新原 endOfContent 守卫断言（18/18，改为断言不再加 `.selecting`/不再有 top:0 规则，保留 endOfContent 与 markedContent 修复）；`latex-to-typst.test.mjs` 的 revision 正则持 r[2-9]（22 checks）。
- 构建 / 产物：`client.js` 重建 **3,169,176 bytes / 3,094.9 KB，SHA-256 `72E7557EBA45ECD69A818E986C1760C9F24CE24A0B84D88F0AA1073F435EC676`**；`build:host-ui` 无 diff。真实 c09 `_translated.pdf` 已按新规则重排：6 页，260,994 bytes，SHA-256 `A993AC67091C274BA84C5E5250A1802A3C0745AF5E3D5AFBEAF13DE5DE6FC827`，warn 0；PyMuPDF 实测正文字号 9.0pt、一级标题粗体 12.60pt、二级 10.80pt、三级 9.72pt；转图人工看 p1（`第9章`/`阿廷定理` 明显小于之前且大于 9.1）、p6（三级标题略大于正文且更小）。当前缓存 `.render-version` 仍为 `2.1.0-typst-r3`：在跑的 r3 Host 会跳过、保留这份新译文；重载 r4 后首次打开会自动再重排一次并写 r4。
- 契约：无新路由、locale 键、存储键、schema、`package.json` 改动；`.render-version` 修订号 r3→r4（cache-only）；新增内部 env `MATH_DESK_TRANSLATED_READING=1`（md2typst 不传时行为不变）；arch snapshot 不变 `routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - `test/translation-headings.test.mjs` 17/17 exit 0；`test/pdf-text-select.test.mjs` 18/18 exit 0；`test/latex-to-typst.test.mjs` 22/22 exit 0；`check-routes`/`arch-snapshot` exit 0。
  - 无头 Chrome 真实 ReaderView 夹具 `.dsh-scratch/mask-bug/verify-text-select.mjs`（真实 c09 文本层 126 spans，mock Host JSON）最终 run7：真实鼠标拖选 -> `AFTER DRAG` selection `"CHAPTER9\nArtin's theorem\n9.1 The ring R(G)\nLet G be a finite group and let x1 , ••• ,"`，`.md-pdf-text-actions` 出现（`复制原文`/`引用到聊天` 可点）；点击复制后 `AFTER COPY` status 含 `已复制`，`navigator.clipboard.readText()` 返回 `"CHAPTER9\r\nArtin's theorem\r\n9.1 The ring R(G)\r\n..."`，check PASS；截图 `shots/ts-02-selected.png` 已人工查看（多行选区高亮 + 操作条）。修复前同一夹具 ts-run1/3 选择为空、bar=false；临时禁用 `.selecting` top:0 后 ts-run6 选区恢复，完成根因对照。
  - 全仓 `test/*.test.mjs`：首轮 221 文件中 `ocr.test.mjs` 一次中间态偶发失败（单跑 65/65 通过）；第二次完整重跑 **221/221 全过**。
- 风险／未覆盖：
  1. 真实 DSH 窗口未手测，需刷新/重开 DSH 加载新 client；r4 reading 版式会额外缩小标题（若还需调整 1.40/1.20/1.08 比例可直接改这三个数并再 bump revision）。
  2. 移除 `.selecting` 扩展后，拖拽指针离开页面底部时依靠留在页面下方的 `endOfContent` 作边界；若旧“拖选扩到整页”在极端拖出页面场景重现，需要另做不改覆盖文本的边界方案（不要恢复 top:0）。
  3. 其它 reading PDF 不走 `MATH_DESK_TRANSLATED_READING`，标题版式不变；双语/覆盖共用同一 reading PDF，所以两处都受新字号。OCR 回退面板、引用到聊天按钮路径未改（后者本轮未单独点击，仅确认按钮可点）。
  4. 仅 Serre c09 做了真实产物转图人工查看；其它章节首次打开 r4 自动重排一次，不调模型。仅本地提交，未 push/未升版/未发布。
- 给 CHANGELOG 的草稿：双语对照/覆盖翻译的章节标题字号收小并拉开区别（章标题 12.6pt、节标题 10.8pt、三级标题 9.72pt，正文 9pt）；「选中文字」又能正常拖选并在浮出的操作条里复制原文/引用到聊天了。

## T-20261219-07 · 连续模式打开后页码不更新（待用户验收）

- 状态：**待用户验收**；仅本地提交，未 push、未升版、未发布。
- 用户可感知：主阅读器记住为「连续」模式后，重新打开/重载章节（先显示加载态再出现 PDF）时，直接滚动整章会实时更新工具栏页码输入框；打开「选择文字」后拖选或继续滚动，页码仍随当前页更新。此前只有再切一次单页/连续或手动点一次翻页，页码才恢复跟踪。问题与「选择文字」本身无关，选字只是暴露它的入口。
- 根因：`src/client/features/reader/reader.js` 的连续滚动上报 effect 读取 `props.stageRef.current` 并在为空时直接 `return`，但依赖只有 `[reader.mode, reader.page, props.stageRef]`。加载中的 `ReaderView` 只渲染加载态、没有 `.md-reader-stage`；若打开章节时全局记住的模式已经是 `continuous`，从 `phase='loading'` 到 `'ready'` 期间 `reader.mode` 与 `reader.page` 都不变，该 effect 不会重跑，滚动监听便从未挂到新出现的 stage 上。于是 `readerVisible` 一直不触发，页码停在初始值。只有在就绪后手动切模式、翻页等改变 mode/page 的操作才碰巧重新挂上。
- 修复 / 入口：
  - `src/client/features/reader/reader.js`：连续滚动上报 effect 的依赖数组加入 `reader.phase`，并补注释说明 stage 在加载完成后才挂载，必须随 `loading -> ready` 重新执行并绑定滚动监听。不改滚动判定、去抖时长、冒泡/回声抑制、共享页状态协议或其他视图。
  - `client.js`：`node scripts/build-client.mjs --out client.js` 重建，**3,169,190 bytes**，SHA-256 `41D075C12B5A64F8F99BC25C300BF01CBA3401613CB36012A95C760DDC6D1848`。`build:host-ui` exit 0 且无 diff。
  - 测试：新增 `test/reader-continuous-scroll.test.mjs`（3 checks）：连续滚动 effect 在 stage 未挂载时会提前返回、依赖含 `reader.phase`、仍只上报与当前页不同的页码。
- 契约：无新路由、locale 键、存储键、schema、`package.json` 或跨模块事件改动；arch snapshot 不变：`routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - 修复前（`.dsh-scratch/continuous-probe/before-fix-browser.log`，run4）：无头浏览器真实挂载 `useReaderPanel + ReaderView` 和真实 Serre c09 原 PDF（mock Host JSON），预置记住的 `continuous` 模式，加载完从第 1 页滚动到第 4、第 5、第 6 页；工具栏输入框与 `reader.page`、共享 `view.page` 全停在 1（`cause:'sync'`），页可视区已滚到第 2/4/5/6 页。说明不是单选字导致。
  - 修复后（`.dsh-scratch/continuous-probe/verify-fixed.log`，`CONTINUOUS PROBE OK (0 failures)`，4 PASS）：同一夹具初始连续模式第 1 页；滚到第 4 页后 DOM 页码=`4`、`reader.page=4`、`view.page=4`（`cause:'report'`）；打开「选择文字」挂上文本层后滚到第 5 页→`5`，再滚到第 6 页→`6`，文本层保持挂载。截图 `shots/c08-text-p6.png` 显示 `6 / 6`。
  - `node test/reader-continuous-scroll.test.mjs` → exit 0（3/3）；`node test/pdf-text-select.test.mjs` → exit 0（18/18）；`node test/client-build.test.mjs` → exit 0（16 checks）。
  - `node --check src/client/features/reader/reader.js`、`node --check client.js` → exit 0；`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs`、`node test/client-modules.test.mjs`（9 checks）、`node test/hook-bindings.test.mjs`（33 checks）→ 均 exit 0；`node scripts/build-host-ui.mjs` → exit 0 且无 diff。
  - 仓库全量 `node test/*.test.mjs` → **222/222 文件 exit 0**。
- 风险／未覆盖：① 无头夹具是一个真实源 PDF + mock Host JSON 页面；真实 DSH 桌面窗口仍需用户刷新/重启加载新 `client.js` 后手测，尤其确认重开连续模式章节时页码立即跟随，以及切到「选择文字」后继续滚动。② 仅验证连续模式（含打开选择文字）的上报；单页、译文/双语、分屏路径未改也不受本依赖数组影响。③ 连续滚动仍沿用既有 180ms 去抖 + `jumpUntil` 程序滚动窗口；本次没改这些时序，快速跳页后的短时间不发布是原有设计。
- 给 CHANGELOG 的草稿：连续模式下滚动整章时，顶部页码会正常跟随当前页更新了；即使重新打开章节直接进入连续模式，或打开「选择文字」复制原文，页码也不会再卡在旧的一页。

## T-20261219-08 · 所有绘制样式改为一次修改、全局实时记忆（待用户验收）

- 状态：**待用户验收**；仅本地提交，未 push、未升版、未发布。
- 用户可感知：工具栏/白纸里改一次就全局记住，不必每个面板、每页、每本书重设。覆盖普通笔的**墨色、粗细**，荧光笔的**形态、颜色、大小**，橡皮的**大小**，以及文字框的**完整样式（字号、字体、颜色、粗体/斜体、对齐）**。主阅读器、右侧预览、白纸、切页/切章、关闭再打开、刷新/重启都使用同一份记录；一个已打开的面板改动后，其他已挂载面板立即同步。改一个字段不会重置其他字段；改字号后，除非再改字号，新文字框一直使用上次字号（字号已在文字工具和已有文字框的选中样式面板中都记忆）。旧的 `pdfdesk:note-size`、`pdfdesk:note-font`、`pdfdesk:highlight-width` 会作为升级回退读取，不会丢原有偏好。
- 根因：此前只有 `penWidth` 与 `eraseSize` 在一个全局 hook 里；笔色、荧光笔形态/笔色是各组件各自的 `useState('#1f1f1f')` / `useState(false)`，重挂即回到默认，主栏/右栏/白纸互不相认。文字样式则由 `useInkEditorState` 每个实例各自 `useState(defaultNoteStyle())` 保存，font/size 只写不带订阅的旧键，其他字段（颜色、粗体、斜体、对齐）从未持久化；因此在一个面板改了字号，另一个已挂载面板仍拿旧值，下一次新文字框就“变回上次之前的字号”。而右键选中已有文字框改字号走 `patchSelection` 只改该对象，从未写入全局记录。
- 修复 / 入口：
  - `src/client/features/settings/ink-style.js`：把原 `pdfdesk:ink-style` JSON 兼容扩展为单一 `InkStyle` 记录：`penWidth, eraseSize, penColor, highlight, highlightColor, highlightWidth, noteStyle{fontSize,fontFamily,color,textAlign,fontWeight,fontStyle}`。新增颜色/枚举/范围归一化、嵌套 `noteStyle` 合并、深比较；`readInkStyle()` 只读旧键兜底迁移、`writeInkStyle(patch)` 合并写整条并通知同窗口全部订阅者；原 `useInkStyle` 继续为唯一 hook。`clampNoteSize/defaultNoteStyle` 也移入该模块统一默认值。
  - `src/client/features/settings/highlight.js`：旧宽度读写/`useHighlightWidth` 改为代理共享记录；保留 `HIGHLIGHT_WIDTH_EVENT` 派发给外部旧监听，内置面板直接订阅同一记录。
  - `src/client/features/ink/state.js`：`useInkEditorState` 的 `noteStyle` 不再本地复制，直接取 `useInkStyle().noteStyle`；`setNoteStyle(patch)` 写回全局记录，主栏/右栏/白纸的新文字框实时一致。
  - `src/client/features/reader/reader.js` 与 `reader/side.js`：删除笔色/荧光笔形态/荧光笔色的本地 state 与旧 `useHighlightWidth`；墨色、粗细、橡皮、荧光笔全部从同一个 `inkStyle` 派生，所有 setter 都走 `setInkStyle`；`changeNoteStyle(patch)` 写全局；`patchSelection` 调整已有文字框时也过滤样式字段写入全局 `noteStyle`（字号/字体/颜色/粗斜体/对齐）。
  - `src/client/features/blanks/blanks.js`：白纸的 `color`/`width`/`noteStyle` 改用同一个 `useInkStyle`；改字号、笔色、粗细都会同步其他面板和持久记录；旧 `readNoteFont/writeNoteFont/readNoteSize/writeNoteSize/defaultNoteStyle` 保留为委托兼容包装。
  - 测试：重写 `test/ink-style.test.mjs` → **56 checks**（全字段默认/往返、嵌套合并、颜色/范围归一化、损坏值回退、跨面板订阅、reload/remount、旧键迁移、源码接线）；更新 `test/note-size-memory.test.mjs` → **20 checks**（统一记录读写、旧 `pdfdesk:note-size` 迁移、blocked storage、三方 noteStyle 接线）。
- 契约：无新存储键、路由、locale 键、依赖、包导出或跨模块事件；已有 `pdfdesk:ink-style` 的 JSON 值**向后兼容地新增字段**（旧读取仍可忽略新字段；旧 build 若再写此键会只保留旧字段，属降级回滚已知限制）；旧的 `pdfdesk:note-font`、`pdfdesk:note-size`、`pdfdesk:highlight-width` 保留为只读迁移来源，不删除不重写；arch snapshot 零 diff：`routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`。
- 验证：
  - `node test/ink-style.test.mjs` → exit 0，56/56；`node test/note-size-memory.test.mjs` → exit 0，20/20；`node test/events.test.mjs` → exit 0，23/23。
  - `node test/client-build.test.mjs` → exit 0（16 checks）；`node scripts/build-client.mjs --out client.js` → client.js **3,172,923 bytes**，SHA-256 `C7D0AD4BE5A466797FC86D700FA17007CBAEE961429D2C0FDF46082C69B078C8`；`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs`、`node test/client-modules.test.mjs`（9）、`node test/hook-bindings.test.mjs`（33）、`node scripts/build-host-ui.mjs`（无 diff）、全部改动 JS 的 `node --check` 均 exit 0。
  - 仓库全量 `node test/*.test.mjs`：首轮发现 `events.test.mjs` 因 `HIGHLIGHT_WIDTH_EVENT` 被删；恢复旧事件派发后重跑 → **222/222 文件 exit 0**。
  - 无头真实 `ReaderView` + 真实 Serre c09 夹具 `.dsh-scratch/continuous-probe/verify-style-ui.mjs`（真实鼠标 hover 右栏、真实 DOM 改 slider/点色块/点荧光笔/点文本框/点粗体，再 `location.reload()`）：改笔宽 7、蓝色 `#2f6df6`、荧光笔开、高亮宽 30/蓝 `#79b8f3`、字号 31、粗体；重载后打开笔面板仍为荧光笔形态宽 30 蓝墨，切回普通笔仍宽 7 蓝墨，文本框仍 31px 粗体 → **27/27 PASS**，无页面错误。
  - 无头多面板夹具 `.dsh-scratch/ink-memory-probe/probe.mjs`（两个独立 `useInkStyle` 面板 + 真实 `useInkEditorState`）：一次修改全部面板即时一致；只改字号保留其他字段；编辑器改字号两个面板跟到；重载后完整保留 → **6/6 PASS**。
  - 连续模式/选字回归夹具 `.dsh-scratch/continuous-probe/probe.mjs` 在改动后重跑 → 4 PASS `CONTINUOUS PROBE OK`，无控制台错误。
- 风险／未覆盖：① 需刷新/重启真实 DSH 加载新 `client.js` 后由用户手测主栏、右侧预览、白纸与重启后的持久性；无头夹具是真实源 PDF + mock Host JSON，未操控真实 DSH 桌面窗口。② 本次记忆的是“下一次绘制所用样式”与文字框完整样式；已绘制对象仍保留自己的属性，选中形状时的填充/线型/逐对象 opacity 没有纳入全局默认（不改变原语义）。③ 旧的三个单用途键不会清理；若用户回滚到旧 build 并再次保存，旧 build 写 `pdfdesk:ink-style` 时会丢掉新字段，需要重新设置一次再升级回来。④ 没有做跨浏览器窗口的 storage 并发写压力测试；同窗口多面板已通过真实 hook 夹具覆盖。
- 给 CHANGELOG 的草稿：笔的颜色/粗细、荧光笔的形态/颜色/大小、橡皮大小和文字框的字体/字号/颜色/粗斜体/对齐现在改一次就全局记住，主阅读器、右侧预览、白纸和重启后都保持你的选择；调字号后不会再自己变回旧字号。
