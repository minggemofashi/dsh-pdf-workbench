# 新增一种东西的固定步骤（Phase 4 recipe）

> 本文件是 `docs/REFACTOR-PLAN-2026-12.md` §5 自查表的落地版：**每种"新增 X"都只该动一处登记点**，其余是它自带的测试。
> 登记表都带架构测试；**跑测试比读文档快**，写完先跑下面"守住它的测试"那一列。

## 0. 六张登记表在哪

| 要新增 | 登记点 | 必须同步 | 守住它的测试 |
| --- | --- | --- | --- |
| 一个 Host 接口 | `src/host/routes.js` 的 `ROUTES` + `src/host/routes/<域>.js` | `src/host/contracts.js` 的 `PREFIX` / `allows()`、客户端 `shared/api.js` 的 `ENDPOINT` | `node scripts/arch-snapshot.mjs`（路由 115 / 前缀 2 冻结，2026-12-11 实测；旧文写的 98 已过期）、`node scripts/check-routes.mjs` |
| 一个设置页签 | `src/client/features/settings/tabs.js` 的 `SETTINGS_TABS` | `settings/dialog.js` 里加一个 pane 分支（最后一个 `about` 是兜底）、zh/en 各一条 `settingsTabX` 文案 | `node test/settings-tabs.test.mjs` |
| 一个存储域 | `src/host/stores/registry.js` 的 `STORES` + `src/host/stores/<域>.js` | 备份清单、`docs/decisions.md`、host 侧的读写路由 | `node test/stores.test.mjs`（双向校验） |
| 一个工具 | `src/host/tools.js` 的 `TOOLS` + 工具模块导出自己的 `*_TOOL_NAME` | `index.js` 里 `created` Map 加一行；`applies` 谓词 | `node test/tools.test.mjs` + `node .dsh-scratch/host-test.mjs` 的 `tools=` 行 |
| 一种图 | `packages/math-figure/src/types.js` 的 `FIGURE_TYPES` | `packages/math-figure/src/spec.js` 的校验分支、`src/<类型>.js` 的渲染器 | `node test/figure-types.test.mjs` |
| 一个跨包事件 | `src/client/shared/events.js` 的 `CROSS_BUNDLE_EVENTS` + 常量 | 另一端 bundle 的监听、`docs/decisions.md` 记一句 | `node test/events.test.mjs` |
| 一个 `localStorage` 键 | `src/client/shared/storage-keys.js` | 读/写都走常量，不要在调用点写字面量 | `node scripts/arch-snapshot.mjs`（`localStorageKeys`）、`node .dsh-scratch/check-keys.mjs` |

## 1. 一个 Host 接口

1. 在 `src/host/routes/<域>.js` 的域工厂返回的数组里加一条 `{ path: \`${PREFIX}/xxx\`, handler }`（`PREFIX` 统一拼）；新域的工厂还要在 `src/host/routes.js` 里 `router.add(create<X>Routes(context))` 注册。现有域（如 `routes/artifacts.js`）加路由不需要改 `routes.js`。
2. 客户端通过 `request('GET', 'xxx')` 调（`shared/api.js` 的 `request` 会拼前缀）。
3. 只读接口不需要登记权限；写接口在 `contracts.js` 的 `allows()` 里确认方法/来源。
4. 跑 `arch-snapshot`：路由快照会因为你多加一条而 diff——**那正是要你确认的地方**，确认后用 `--write` 并写进 `docs/changes/next.md`。

> 2026-12-11 S2a：`GET /pdfdesk/artifact-html` 加在 `routes/artifacts.js`（域工厂此前已在 `routes.js` 注册），路由快照 114→115；该路由返回 `text/html` 文档字节而不是 JSON，是本表"一个 Host 接口"里第一个非 JSON 的读接口。

## 2. 一个设置页签

1. `features/settings/tabs.js` 加一行 `{ id, labelKey }`。
2. `settings/dialog.js` 的 tab 三元链加一个 `tab === '<id>' ? <pane>` 分支（最后一个页签是兜底，不写分支）。
3. `shared/locale.js` 的 zh/en 各加 `settingsTab<X>`（键名成对）。
4. 跑 `node test/settings-tabs.test.mjs`、`node .dsh-scratch/check-keys.mjs`。

## 3. 一个存储域

1. `src/host/stores/<域>.js` 导出 `FORMAT` / `VERSION`、`read` / `write` / `sanitize`，写文件走原子写（参考 `shelves.js`）。
2. `stores/registry.js` 加一行（id / 模块 / scope / 格式）。
3. `test/stores.test.mjs` 会自动要求：注册表里的文件存在、schema 版本正确、坏文件读默认。
4. 若涉及浏览器端，键进 `shared/storage-keys.js`。

5. 已登记的存储域位置 / 格式 / 写者（新增时补一行）：

| 域 | 位置 | 格式 | 写者 |
| --- | --- | --- | --- |
| `source` | `<库根>/.pdfdesk/source/<书>/<章>.json`（2026-12-11 P4a；**不放 `cache/`**，`clearSharedPrefixCache` 会清掉 cache 整棵树） | `format: 1`：`{ book, code, provider, quality, sections, theorems, proofs, figures, tables, updatedAt }` | `src/host/chapter-source.js` 的 `buildSourceRecord`（经 `src/host/stores/source.js` 原子写；P4a 只有 store，没有路由） |


## 4. 一个工具

1. 工具模块导出 `create<X>Tool(deps)` 并导出 `export const X_TOOL_NAME = 'xxx'`。
2. `src/host/tools.js` 的 `TOOLS` 加一行 `{ name: X_TOOL_NAME, effect: 'pdfdesk: xxx tool' }`。
3. `index.js` 的 `created` Map 加一行 `[xTool.name, xTool]`；`when: tool.applies(...)` 由循环统一加。
4. 跑 `node test/tools.test.mjs` 与 `host-test`（`tools=` 行会变，确认后更新基线并写进 `docs/changes/next.md`）。

## 5. 一种图

1. `packages/math-figure/src/<类型>.js` 导出 `render<Type>(spec)`。
2. `src/types.js` 的 `FIGURE_TYPES` 加一行 `{ type, label, draw }`（描述文案自动跟着变）。
3. `src/spec.js` 的 `normalizeSpec` 加校验分支 + 一个 `onlyKeys` 白名单。
4. 跑 `node test/figure-types.test.mjs`；样例与拒绝用例见 skill `math-figure`。

## 6. 一个跨包事件

1. `shared/events.js` 加常量并加进 `CROSS_BUNDLE_EVENTS`（名字要带 `pdfdesk:` 或 `study-clock:` 前缀）。
2. 调用点**只用常量**，不要在别处写字符串字面量——`test/events.test.mjs` 会扫出来。
3. 两个 bundle 的握手要写进 `docs/decisions.md`（跨包事件是契约）。

## 7. 一个面板 / 弹窗

**暂未单独登记**（计划 §5 里写的 `app/dialogs.js` 还没建）。现状：面板是 `app/workbench.js` 里的视图状态，弹窗都用 `shared/kit.js` 的 `KitModal`（它自己管 Esc 与遮罩）。要加新面板时先看 `features/shell/chrome.js` 的 `TransientHint` 与 `KitModal` 的用法，别另起层。

## 8. 每次改完都要跑的（见 `AGENTS.md` §4）

```powershell
cd math-desk
node --check client.js; node --check index.js
node scripts\arch-snapshot.mjs
node scripts\check-routes.mjs
node test\shelf-tree.test.mjs; node test\shelf-actions.test.mjs
node test\settings-tabs.test.mjs; node test\events.test.mjs
node test\figure-types.test.mjs; node test\tools.test.mjs
node test\stores.test.mjs; node test\client-build.test.mjs; node test\client-modules.test.mjs
cd ..
node .dsh-scratch\run-baseline.mjs        # 59 脚本，必须 0 delta
node .dsh-scratch\probe\load-client.mjs   # 产物按 DSH 方式装载，必须 plugin ok
```
