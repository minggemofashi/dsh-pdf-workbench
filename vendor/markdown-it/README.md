# markdown-it（vendored）

一份用于 Host 端 Markdown→HTML 渲染的单文件构建；只供本插件内部加载，不随浏览器
bundle 下发，不经过 npm / `node_modules`。

| 项 | 值 |
| --- | --- |
| 版本 | **14.3.3** |
| 上游 | <https://github.com/markdown-it/markdown-it> |
| 下载源 | <https://cdn.jsdelivr.net/npm/markdown-it@14.3.3/dist/markdown-it.min.js> |
| 许可 | MIT（见同目录 `LICENSE`） |
| 文件 | `markdown-it.min.js`，**125,847 B** |
| SHA-384 | `sha384-LBg3cu/4PwcPBsol9jWL9Urcnre7UF0sm8zsSI3GeaqIeBt8Pb/EFybhfnkqzEF8` |
| LICENSE | 上游同版本 `LICENSE`，**1,073 B** |
| LICENSE SHA-384 | `sha384-t0cv6SAoYzUC7Ly8yPLsSi3qgDg6xQEx9Z6FtXIGjek6cb9jv4lBXhn4Yr7sLRrU` |

> 说明：jsDelivr 的压缩传输体积约 38 KB，落盘的是解压后的原始文件 125,847 B；
> 与切片 spec「约 126KB」一致。

## 加载方式

`src/host/html-render.js` 用 Node 的 `vm` 在一个空上下文里执行本文件，再把
`sandbox.markdownit` 取出来；`self` 同时指向 `sandbox`，避免 UMD 的浏览器分支
向 `globalThis` 写东西。**不要**在 `type: "module"` 的包里直接 `require`/`import`
这个 UMD 文件：它会判断 `exports` 后返回一个空对象。

## 安全配置

加载后统一使用：

```js
markdownit({ html: false, linkify: false, typographer: false })
```

`html: false` 是关键：笔记里的原始 HTML 一律转义，产物不能注入 `<script>`、
事件属性或外部 iframe。`src/host/html-render.js` 只额外放两段**固定**脚本：
打印脚本（`beforeprint` 展开折叠、`afterprint` 还原）总是在；iframe 桥脚本只在
`bridge: true` 的笔记/习题文档里出现（打印页不带），只做 `#addr-…` 点击上报与
父级聚焦滚动。`fragment` 输出不带任何 script。

## 更新步骤

1. 从同版本 npm 包的 `dist/markdown-it.min.js` 与 `LICENSE` 重新下载；
2. 更新本文件的字节数与 SHA-384；
3. 跑 `node test/html-render.test.mjs`（含 vm 加载、raw HTML 转义与真实产物抽样）。
