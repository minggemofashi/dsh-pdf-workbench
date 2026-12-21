# CB-38 · 原生文字层损坏未提示，章节习题空态窄屏重叠（H57）

## 现场

- 在《概率论习题集》`c07`（导出 6 页）打开笔记或「章节习题」时，原生文字层实际读出 `1ÔÙ / VÇ4•½n / Úk'\x1bÂñ5Ÿ…` 一类乱码；页面却把它当正常 `text` 源，不提示文字层有问题。笔记/封面标题跟着变乱码；章节习题索引为空，只显示「本章暂无习题」和准备按钮，看不出是 PDF 自带文字层已损坏。
- 同一章节习题空态在真实分栏/窄视口（≈604×680 CSS）下排版重叠：空态卡的说明文字与 intro/stats 或页脚 `点击星系进入分节星图 · 点 ⊛ 直达 →` 叠在一起，页脚还在让用户点一个不存在的星系。

## 数据来源与复现证据

- 书库 `概率论习题集`，章 `c07`；`source/概率论习题集/c07.json` 是旧的 derived `ChapterSource`（provider `text`、parser 11、quality.warnings `[]`），无 `.notebook`、无 `ocr.json` sidecar。
- `cache/概率论习题集/c07/text.md` 6850 字节、6 个页头；旧 `.meta.json` 写 `chars:5047, quality:"ok"`。正文可见字符 3868 个：C0/C1 控制符 **226 个（5.84%）**、private-use **0**、U+FFFD 0、CJK 0、Latin-1/Extended 字母 16.4%、常规标点/符号 4.3%。`source` 的节标题即是 `ÕášÓ©ÙS\x0f ∗`、`1ÔÙESK`。
- 同库其余 47 个 `cache/**/text.md` 正常章的控制符最多 0.02%（典型 0），说明不是正常公式/中文标点；本轮只读真实数据未写任何书库文件。
- 只读调用 `readNotePreviewSource`（修复后）返回 `{ok:false,status:409,code:'no-ocr',message:'这一章的原生文字层已损坏，直接读出的是乱码而非正文…'}`。
- 布局用真实生成页同源 CSS 复现：旧 `exercises/概率论习题集/c07/chapter.html` 在无头 Edge 604×680 CSS 下，`.cx-empty-state` 为 `position:absolute`，`top:300 bottom:476`，`.cx-intro` `0–313`、`.cx-stats` `281–313`、`.cx-home-foot` `331–352`，空态卡同时压住 intro/stats 与页脚；见 `.dsh-scratch/h57-chapter-empty-before-604x680.png`。604×840 时不重叠，所以是短分栏高度触发，不是内容伪造。

## 根因

1. `src/host/chapter-text.js::textQualityOf` 只把 private-use >0.5%、扫描占位页 >60%、或每页不足 10 字符判 `low`。该 PDF 的坏 ToUnicode 映射输出 Latin-1 乱码+C0/C1 控制符而不是 PUA，于是通过质量门；`chooseNoteText` 返回可用的原生 `text`，旧 source/index 也被当正常结果。
2. `src/host/routes/notes.js` 的 `/chapter-exercises` 虽在 `prepared.code==='no-ocr'` 分支准备缺口页，却要求 `ocrGateReport(...) !== null`。该函数仅从 OCR sidecar 报告页数/覆盖率/待复核页；损坏章没有 sidecar 时返回 null，于是不渲染提示，继续走 `ensureChapterQuizFor` 读旧 source/index，最终是空索引的普通「暂无习题」或旧残缺索引。
3. `src/host/chapter-exercise-assets.js` 的空态卡是绝对定位 `top:57%; transform:translate(-50%,-50%)`。≤860px 的移动布局已把 `.cx-intro` 改回 relative 文档流、`.cx-home-foot` 改回 relative，但没改 `.cx-empty-state`；短视口下它仍悬在中间，压住已入流的元素。

## 修法（可回退）

- `chapter-text.js`：新增 `BROKEN_CONTROLS`（C0/C1 除 \t\n\r 及 U+FFFD）与导出 `textLayerDamagedOf(text)`；去页头/扫描占位后，PUA+破损控制符/替换符占可见字符 >0.5% 判损坏。`textQualityOf` 复用该判定并保持原 `'ok' | 'low'` 返回；不写缓存、不改 schema、不触发 OCR。
- `note-task.js::chooseNoteText`：缓存文字非空且损坏导致 `no-ocr` 时用明确「原生文字层已损坏…需要 OCR」说明；真正空白扫描仍用原「这是扫描章…」文案，`code/status` 不变。
- `routes/notes.js` `/chapter-exercises`：只要 `prepared.code==='no-ocr'` 必渲染 200 同主题缺口页；`ocrGateReport===null` 时读缓存文字，用 `textLayerDamagedOf` 标记 `nativeTextBroken` 的 fallback report，不再要求已有 OCR sidecar 才拦。原生损坏显示「原生文字层已损坏，本章习题暂时无法提取」与「准备笔记：建立前缀与 OCR」按钮，复用既有 `data-cx-open-note-prep`→`open-note-prep`；空白扫描/低质量 OCR 仍走现有 OCR 提示并补上准备入口。**不自动 OCR、不计费、无新动作或路由。**
- `chapter-exercise-home.js` + `chapter-exercise-home-assets.js`：`ocrBlocked` 支持内部 `nativeTextBroken` 显示说明、缺口页脚改为真实提示；空态页脚不再引导点星系；≤860px `.cx-empty-state` 改 relative/left:auto/top:auto/transform:none/`margin:8px auto 0`，成为 intro→empty→footer 正常流。只动已有 `cx-*` 卡片，无新颜色/依赖。`CHAPTER_BANK_RENDERER_VERSION 15→16` 自动换掉旧缓存；`HTML_RENDERER_VERSION` 仍 36，未改共享渲染器或客户端。
- `README.md`、功能卡 `notes/exercises/html-artifacts/scaffold-task/translation-ocr`、`CB-07` 当前版本同步到 H57/16。

## 防回归与验证

- 新增 `test/native-text-quality-gate.test.mjs` **7/7**：真实 c07 控制符乱码通过 `textLayerDamagedOf`/`textQualityOf=low`；旧 `meta quality:"ok"` 不影响重算；`readNotePreviewSource` 返回 `no-ocr` 且说明「原生文字层已损坏」；无 sidecar 的 `/chapter-exercises` 返回原生损坏提示+准备按钮、不出现旧星系/「本章暂无习题」、暗色主题跟随；纯扫描占位页不误报原生损坏且仍被缺口页拦住。
- `test/branch-brief.test.mjs` **94**（新增控制符损坏/扫描占位不算损坏断言）、`chapter-exercise-bank.test.mjs` **35**（当前版本 16、≤860px 空态进流规则、空态页脚不许再提示点星系）、`chapter-exercise-ocr-gate.test.mjs` **4/4**、`chapter-exercise-route.test.mjs` **50**、`note-html.test.mjs` **127/127** 全 exit 0。
- `node scripts/build-host-ui.mjs` exit 0（host-ui.cjs 151713 bytes / host-ui.css 18804 bytes）；本轮未改 `src/client/**` 与 `client.js`。
- 真实数据只读核对：c07 `textQualityOf=low,textLayerDamagedOf=true`、预览拒绝为 `no-ocr`。当前渲染器生成空态/原生损坏提示两页，无头 Edge 604×680 各 12 项几何检查 PASS（intro/stats/footer 不交叠、无横向溢出、按钮在卡内）；截图 `.dsh-scratch/h57-chapter-empty-after-empty-604x680.png`、`.dsh-scratch/h57-chapter-empty-after-broken-604x680.png`。未跑全量、未调用真实模型/OCR/翻译。

## 风险与未覆盖

- 需重启/重载 DSH 加载新 Host 才会在真实窗口看到提示与新布局；本轮未重启真实 DSH 手测、未自动点击准备页按钮（复用既有 `open-note-prep` 路由与已测 reader 处理）。
- 真实 c07 的损坏 `text.md`/旧 `source.json`/旧 `chapter.html` 仍在派生缓存里，未手删、未重写；新 Host 在笔记/习题质量门处直接拒绝，旧缓存失效由版本 16/现场拒绝保证。用户若要做 OCR，应通过准备页的显式按钮确认后开始；OCR 成功后由既有版本/刷新链重建。
- 检测是保守启发式：只识别 PUA、异常 C0/C1/替换符占比 >0.5%；若坏字体只映射成无可疑控制符的纯拉丁乱码而无这些标记，仍可能漏检，未扩自然语言检测以免误伤英文书。真实扫描纯空白页按扫描而非「原生损坏」提示。
- 旧 c07 笔记封面/阅读缓存若仍在当前 DSH 客户端内存，未重启前可能继续显示旧乱码；重启或重开后从 `/note-html` 现场拒绝。
