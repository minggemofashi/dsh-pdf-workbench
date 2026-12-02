# 客户端构建 spike（Phase 2.1，2026-12-01）

> 对应计划 `docs/REFACTOR-PLAN-2026-12.md` §4 Phase 2.1 与 §9 第 1 条（用户 2026-12-01 已批准引入 esbuild，要求先做对比）。
> 本文件是**可行性报告**：结论 + 证据 + 还没证明的部分。它不改 `client.js`。

## 结论

**可以做。** 构建链已经跑通并在 Node 里验证过产物行为：

1. `client.js` 是经典脚本 + `window.__ModuleLoader__.load({ id, factory(require) })`；esbuild 以 CommonJS 打包、`react`/`react-dom` 走 external，再把 CJS 产物内联进同一个外壳，**factory 返回入口模块的 default export**。这条链用一个真实模块（`src/host/domain/shelf-tree.js`）端到端验证过。
2. 不需要 `new Function`/`eval` 承载应用代码（现有 `vendor/host-ui.cjs` 仍走 `new Function`，那是另一条独立的加载路径）。
3. esbuild 能完整吃掉现在这个 31 378 行的文件：**198 ms**，产物 1 365 137 B（源 1 604 710 B，去掉注释与空白）。
4. 剩下的"字节/行为/截图等价"里，Node 侧的行为已经能比；**页面级截图对比需要用户本机跑**（沙箱起不了浏览器）。

## 证据

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 外壳契约（静态 + 装载） | `node test/client-build.test.mjs` | 10 条通过，1 条 `SKIP`（沙箱不能 spawn esbuild） |
| 真实模块穿过外壳 | 用 esbuild CLI 打包 `scripts/spike/client-entry.js` → `wrapBundle` → 在 Node 里模拟 `window.__ModuleLoader__` 装载 | 插件描述符 `{name,inject,apply}` 正确返回；`normalizedGroups` 在外壳内跑通（`SPIKE OK`） |
| 全量文件可行性 | `esbuild client.js --bundle --format=cjs --platform=neutral --target=es2022 --external:react…` | 198 ms；1 365 137 B |
| 产物仍是经典脚本 | 见测试第 5、9 条 | 无 `import`/`export`，`id: 'dsh-pdf-workbench'` 唯一 |

沙箱限制：`node` 里调 esbuild JS API 会 `spawn EPERM`，所以测试里那一步被标成 `SKIP` 而不是通过；上面"真实模块穿过外壳"是用 `node_modules/@esbuild/win32-x64/esbuild.exe` 从命令行打包、再用 Node 装载验证的。**普通机器上 `node scripts/build-client.mjs --out <file>` 一条命令即可。**

## esbuild 顺带报的问题（既有，不是本轮引入）

全量打包时 esbuild 报 6 处 **duplicate-object-key**，都在中/英字符串表里——后一个值静默覆盖前一个：

- `splitFailed`（zh 1802 vs 2060；en 2935 vs 3194）
- `aiPromptTitle`（zh 1742 vs 2159；en 2876 vs 3293）
- `storageAttachments`（zh 2385 vs 2387）
- `storageImageCache`（zh 2386 vs 2388）

这是货真价实的 bug（用户看到的文案由后一个决定），建议单开一个单元修，不要混进重构（重构期"行为零变化"）。

## 风险与未证明

| 项 | 说明 | 处理 |
| --- | --- | --- |
| 体积 | spike 只证明 esbuild 能处理现有文件；真正产物的体积要等 `src/client/*` 拆出来再比（计划要求 ≤ +5 %） | Phase 2.2 每步记录体积 |
| 页面级等价 | 沙箱起不了浏览器，截图对比没做 | 用户本机跑一次：启动 → 书架/阅读器/设置/双语四屏 |
| CSP | 产物内联在 factory 里，没有额外 `eval`；但应用代码变大后仍需确认页面 CSP 不含 `unsafe-eval` 依赖 | 用户本机启动时看 console |
| host-ui | `vendor/host-ui.cjs` 仍按原方式 `new Function` 加载，与本构建无关 | 不动 |
| 拆分粒度 | 构建脚本已就绪，但 `src/client/entry.js` 还没建（要等 2.2 第一步把 factory 主体搬成模块） | 下一步 |
| 沙箱 | 本会话不能跑 esbuild JS API | 按 §结论第 4 条，用户本机验证 |

## 建议的下一步（Phase 2.2 第一刀）

1. 建 `src/client/entry.js`：把现有 factory 主体**原样**搬进一个模块，default export 是插件描述符；`scripts/build-client.mjs --entry src/client/entry.js --out client.js` 生成产物。
2. 用**同一份页面**做对比：先在 spike 分支上生成产物、跑四屏截图，与手写版逐像素比；一致后再开始按功能拆分（shared → shelf → reader → …）。
3. 体积门槛：产物 ≤ 源文件 +5%，超了就停下来查（多半是重复引了 React）。

## 复现命令

```powershell
# 1) 契约与装载（沙箱里会自动跳过 esbuild 那一步）
node test\client-build.test.mjs

# 2) 普通机器上完整构建（spike 入口）
node scripts\build-client.mjs --entry scripts\spike\client-entry.js --out .dsh-scratch\spike\client.bundle.js

# 3) 全量可行性（只打包现有文件，不产出可用插件）
node_modules\@esbuild\win32-x64\esbuild.exe client.js --bundle --format=cjs --platform=neutral `
  --target=es2022 --external:react --external:react-dom --outfile=.dsh-scratch\spike\client.cjs
```
