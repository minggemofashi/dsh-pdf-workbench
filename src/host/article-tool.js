/**
 * `article_pdf`: turn a long answer into a PDF in the chapter's products.
 *
 * The long-form tier asks for a self-contained short article, and the seed keeps
 * the chat down to three lines (hook / conclusion / file). Until now "file" had
 * no way to appear: the model could write Markdown, but nothing typeset it, so
 * the user had to copy the text out and export by hand.
 *
 * This tool is the missing half: the model hands over the article's Markdown and
 * a title, the Host typesets it with the same kernel the reader already uses
 * (Typst when installed, LaTeX otherwise) and writes `<库>/产物/<书>/<章>/<标题>.pdf`.
 * The Markdown source stays beside the PDF so the products list shows both.
 *
 * @module dsh-pdf-workbench/article-tool
 */
import { copyFile, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'

import { chapterArtifactDir, isInside } from './artifacts.js'
import { sourceIds } from './chapter-source.js'
import { isNoteAddress } from './note-cards.js'
import { createChapterLocator } from './page-tool.js'
import { readSource } from './stores/source.js'
import { recordProduct } from './stores/products.js'

/**
 * 读转换器的 warning sidecar（`<pdf>.warn`），读完删掉。
 *
 * Host 用 `stdio: 'ignore'` 起 Python（沙箱不让管道），stderr 到不了模型；
 * 转换器把同一批 warning 写进 sidecar，这里转给工具结果。
 * @param {string} path - sidecar 路径。
 * @returns {Promise<string[]>} warning 行。
 */
async function readWarnings(path) {
  try {
    const text = await readFile(path, 'utf8')
    await rm(path, { force: true }).catch(() => {})
    return text.split('\n').map(line => line.trim()).filter(line => line !== '')
  } catch {
    return []
  }
}

/**
 * 读转换器的错误 sidecar（`<pdf>.err`），读完删掉。
 *
 * 排版失败时 stderr 同样被 `stdio: 'ignore'` 吞掉；转换器把 XeLaTeX / Typst 的
 * 原话写进 `.err`，这里取出来拼进工具报错，模型才能按行号改稿（2026-12-09 P0）。
 * @param {string} path - sidecar 路径。
 * @returns {Promise<string>} 报错文本；没有 sidecar 时为空串。
 */
async function readErrorSidecar(path) {
  try {
    const text = await readFile(path, 'utf8')
    await rm(path, { force: true }).catch(() => {})
    return text.trim()
  } catch {
    return ''
  }
}

/**
 * `xelatex` 日志里报的页数。
 *
 * 模型原来的做法是排版完再调 `pdf_page` 把 PDF 渲成页面来数页数、看版式——一次
 * 交付为此多花 8 次调用（2026-12-09 真机）。日志里就有页数，直接报给模型。
 * @param {string} stagePdf - 刚编译出来的 PDF（它的 `.work` 里有 `doc.log`）。
 * @returns {Promise<number>} 页数；日志里没有这一行时返回 0。
 */
async function pageCountOf(stagePdf) {
  try {
    const log = await readFile(join(`${stagePdf}.work`, 'doc.log'), 'utf8')
    const match = /Output written on [^\n]*?\((\d+) pages?/u.exec(log)
    return match === null ? 0 : Number(match[1])
  } catch {
    return 0
  }
}

/**
 * 页数后缀：`，6 页`；Typst 日志里没有页数时返回空串。
 * @param {number} pages - 编译出来的页数。
 * @returns {string} 拼进结果文本的片段。
 */
function sizeNote(pages) {
  return typeof pages === 'number' && pages > 0 ? `，${pages} 页` : ''
}

/**
 * 对话里贴的「文件：」一行。
 *
 * 模型自己拼过两种坏格式（无反斜杠转义、带尖括号但用反斜杠），中文路径又带空格，
 * Markdown 解析不出来就是「文件链接不显示」。这里直接给一条用正斜杠、尖括号包住
 * 的标准行，模型原样贴即可（2026-12-09 真机）。
 * @param {{ name?: string, path?: string }} value - 工具结果。
 * @returns {string} 可直接贴进对话的一行；没有路径时为空串。
 */
function fileLine(value) {
  const path = String(value !== null && value !== undefined && value.path !== undefined ? value.path : '').replace(/\\/gu, '/')
  if (path === '') return ''
  const name = String(value.name === undefined || value.name === '' ? path.slice(path.lastIndexOf('/') + 1) : value.name)
  return `文件：[${name}](<${path}>)`
}

/**
 * 分页明细：读刚编译出的 PDF 书签（`tools/pdf_toc.py`），拿到每块落在第几页。
 *
 * 2026-12-09 真机：初稿 12 行表格排成 2 页，模型压到 9 行仍是 2 页，渲低清才发现
 * 根因是「callout 里的表格不能跨页」。给它分页明细，它就不用靠试排猜。
 * @param {string} stagePdf - 刚编译出来的 PDF。
 * @param {object} deps - 工具依赖（`run` 与 `config.toolsDir`）。
 * @returns {Promise<{ pages: number, blocks: Array<{ title: string, page: number }> }>} 分页。
 */
async function pdfToc(stagePdf, deps) {
  const run = deps !== null && deps !== undefined ? deps.run : undefined
  const toolsDir = deps !== null && deps !== undefined && deps.config !== undefined ? deps.config.toolsDir : ''
  if (typeof run !== 'function' || typeof toolsDir !== 'string' || toolsDir === '') return { pages: 0, blocks: [] }
  try {
    const data = JSON.parse(String(await run(join(toolsDir, 'pdf_toc.py'), [stagePdf])))
    const blocks = (Array.isArray(data.blocks) ? data.blocks : [])
      .filter(block => block !== null && typeof block === 'object' && typeof block.title === 'string')
      .map(block => ({ level: Number(block.level) || 1, title: block.title, page: Number(block.page) || 0 }))
    return { pages: Number(data.pages) || 0, blocks }
  } catch {
    return { pages: 0, blocks: [] }
  }
}

/**
 * 第 `ordinal` 个 callout 在 Markdown 里的行号（1 起）。
 *
 * 转换器按源文件顺序给每个 `> [!类型]` 写一条 `\pdfbookmark`，所以 `doc.tex`
 * 里出错块前面有几条书签，就对应 Markdown 里第几个 callout——这正是作者要改的
 * 那一行。2026-12-09 真机：`Missing { inserted` 只回两行时，作者把 2.6 万字切了
 * 七次才找到块，缺的就是这个映射。
 * @param {string} body - 产生 `doc.tex` 的 Markdown。
 * @param {number} ordinal - 第几个块（1 起）。
 * @returns {number} Markdown 行号；找不到时返回 0。
 */
function calloutLine(body, ordinal) {
  let seen = 0
  const lines = String(body ?? '').split(/\r?\n/u)
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^>\s*\[![^\]]+\]/u.test(lines[index])) continue
    seen += 1
    if (seen === ordinal) return index + 1
  }
  return 0
}

/**
 * 编译失败时定位到块：`doc.tex` 第 N 行往回找最近的 `\pdfbookmark`，知道是第几块；
 * 再按块序号回 Markdown 找对应 `> [!…]` 行。2026-12-09 真机：`\tag` 重复只报
 * LaTeX 原话，作者只能通读两百行按块找。
 * @param {string} workDir - `<pdf>.work`。
 * @param {number} lineNumber - `doc.log` 里 `l.<N>` 给出的 `doc.tex` 行号。
 * @param {string} body - 产生 `doc.tex` 的 Markdown。
 * @returns {Promise<{ ordinal: number, title: string, markdownLine: number } | null>} 出错块。
 */
async function locateErrorBlock(workDir, lineNumber, body) {
  const tex = await readFile(join(workDir, 'doc.tex'), 'utf8').catch(() => null)
  if (tex === null) return null
  const texLines = tex.split(/\r?\n/u)
  const upto = Math.min(lineNumber, texLines.length)
  let ordinal = 0
  let last = ''
  for (let index = 0; index < upto; index += 1) {
    if (texLines[index].startsWith('\\pdfbookmark')) {
      ordinal += 1
      last = texLines[index]
    }
  }
  if (ordinal === 0) return null
  const title = /\}?\\texorpdfstring\{(.*?)\}\{/u.exec(last)
  return {
    ordinal,
    title: title === null ? '' : title[1],
    markdownLine: calloutLine(body, ordinal),
  }
}

/** 证明 / 推导的书签页码是「陈述页」的回声，不推进书页顺序（规范 04 §10.7）。 */
const FOLLOW_BLOCK = /^\s*(?:证明|推导)(?:[：:\s（(]|$)/u
/** 缺口 / 出处是节末标记：缺口写本节起始页，出处列页码，都不参与降序。 */
const END_BLOCK = /(?:^|[：:\s])(?:缺口|出处)(?:[（(\s：:]|$)/u

/**
 * 块顺序检查：按标题里的书页页码判非降序。
 *
 * 章首等普通块参与；证明 / 推导（回声）与缺口 / 出处（节末）跳过降序——
 * 它们仍必须有页码，但页码小不算倒序（4.3 真机：证明写陈述页 p.121，
 * 排在 p.124 的例子后面；缺口写本节起始页 p.121）。
 * 带页码的块少于 3 个时不下结论。
 * @param {Array<{ title: string, page: number }>} blocks - 书签。
 * @returns {string[]} warning 行。
 */
function orderWarnings(blocks) {
  const page = /[pP]\.\s*(\d+)/u
  const marked = []
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const title = String(block.title ?? '')
    if (END_BLOCK.test(title) || FOLLOW_BLOCK.test(title)) continue
    const match = page.exec(title)
    if (match !== null) marked.push({ title, page: Number(match[1]) })
  }
  if (marked.length < 3) return []
  let last = null
  const problems = []
  for (const item of marked) {
    if (last !== null && item.page < last.page) problems.push(`${item.title}（p.${item.page}）排在 ${last.title}（p.${last.page}）之后`)
    last = item
  }
  if (problems.length === 0) return []
  return [`lint: 块顺序倒置 ${problems.length} 处（第一处：${problems[0]}）`]
}

/**
 * 分页示意：`p1=3 / p2=1`。块被整块推页时，一眼能看出是哪一页出了事。
 * @param {Array<{ page?: number }>} blocks - 书签。
 * @returns {string} 拼进结果文本的片段；没有分页信息时为空串。
 */
function pageMap(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return ''
  const counts = new Map()
  for (const block of blocks) {
    const page = Number(block !== null && block !== undefined ? block.page : 0) || 0
    if (page > 0) counts.set(page, (counts.get(page) ?? 0) + 1)
  }
  if (counts.size === 0) return ''
  const parts = [...counts.entries()].sort((left, right) => left[0] - right[0]).map(([page, n]) => `p${page}=${n}`)
  return `\n分页：${parts.join(' / ')}（共 ${blocks.length} 块；框里的表格不能跨页，整块被推页就出在这里）`
}

/**
 * 拼接说明：`（拼接自 4 个文件）`。一眼能看出这份产物不是新写的。
 * @param {string[] | undefined} included - 参与拼接的标题。
 * @returns {string} 拼进结果文本的片段。
 */
function stitchedNote(included) {
  return Array.isArray(included) && included.length > 0 ? `（拼接自 ${included.length} 个已发布文件）` : ''
}

/** 装框的 callout 类型：连续出现就是「一堵框」。 */
const BOXED_TYPES = new Set(['章首', '定义', '定理', '公式', '情景', '注意', '问题'])
const CALLOUT_LINE = /^>\s*\[!([^\]]+)\]/
const TABLE_ROW = /^>\s*\|.*\|\s*$/

/**
 * 发布前的机械检查：只查**能机检**的硬约束（契约里那六条）。
 *
 * 2026-12-09 真机：`**`、callout 里的表格、连续框都靠模型自查，漏一次就多一轮
 * 编译；这些是字符串层面的确定性检查，放进工具结果比写进契约可靠。
 * 段落行数、每节页数、例子长度是偏好，**不查**。
 * @param {string} body - 待排版的 Markdown。
 * @returns {string[]} warning 行。
 */
function lintArticle(body) {
  const warnings = []
  // 只查 `**`：数学里的 `*` 是乘号（`$a*b$`），机器分不清强调与乘法，别误报。
  if (/\*\*/u.test(body)) warnings.push('lint: 正文出现 `**`（契约要求不写：条件写（i）（ii），步骤写【1】【2】）')
  if (/[\u2460-\u2473]/u.test(body)) warnings.push('lint: 正文出现 ①②③（字体缺字形，改用（i）（ii）或【1】【2】）')
  const lines = body.split('\n')
  let tableInCallout = false
  let previous = ''
  let run = 0
  for (const line of lines) {
    const match = CALLOUT_LINE.exec(line)
    if (match !== null) {
      const kind = match[1].trim()
      if (BOXED_TYPES.has(kind)) {
        run = previous === kind ? run + 1 : 1
        previous = kind
        if (run === 3) warnings.push(`lint: 「${kind}」框连续 3 个（同类型连续 ≤2；书里同页连续定义可以例外）`)
      } else {
        // 例子 / 证明 / 推导是留白层：既不算是框，也会打断「同类型的框」计数。
        run = 0
        previous = ''
      }
      continue
    }
    if (TABLE_ROW.test(line)) tableInCallout = true
  }
  if (tableInCallout) warnings.push('lint: callout 里有表格（框不能跨页，整块会被推到下一页）')
  return warnings
}

/**
 * 把 warning 拼到工具结果后面；没有就返回空串。
 * @param {string[]} warnings - warning 行。
 * @returns {string} 追加文本。
 */
function warningsNote(warnings) {
  const lines = Array.isArray(warnings) ? warnings.filter(line => typeof line === 'string' && line !== '') : []
  if (lines.length === 0) return ''
  return `\n⚠ 排版告警（内容没丢，但有一段被降级，建议修标记后 reuse_last 重排）：\n- ${lines.join('\n- ')}`
}

/** The registered tool name. */
export const ARTICLE_TOOL_NAME = 'article_pdf'

/** Longer than this is not an article; refuse before a slow render. */
export const MAX_ARTICLE_CHARS = 200000

/** 习题地址 sidecar 的格式版本（受保护存储面，见 docs/PREFLIGHT.md）。 */
export const ADDRESSES_FORMAT = 1

/**
 * `article_pdf` 的交付格式。
 *
 * `pdf` 是原来的行为（转换器 + 排版引擎）；`html` 只写 Markdown，不碰任何
 * 排版引擎，HTML 由阅读器在打开产物时按需渲染（`/pdfdesk/artifact-html`），
 * 所以它可以在一台没装 TeX/Typst 的机器上交付。
 */
export const ARTICLE_FORMATS = Object.freeze(['pdf', 'html'])

/** 一次发布最多接受的地址数；和工具参数的 `maxItems` 保持一致。 */
export const MAX_ARTICLE_ADDRESSES = 500

/** Longest accepted title. */
const MAX_TITLE = 80

/**
 * Count the `##` headings of one Markdown body, in document order.
 *
 * `addresses[i]` maps to the i-th `##` heading, so this count is the upper
 * bound the tool accepts. Fenced code is skipped (a shell snippet may start
 * with `## `); `###` is not an exercise section because `^##\s` requires a
 * whitespace after exactly two hashes.
 * @param {string} markdown - the body that is about to be published.
 * @returns {number} the number of `##` headings.
 */
function headingCountOf(markdown) {
  let count = 0
  let fence = ''
  for (const line of String(markdown ?? '').split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence) fence = ''
      continue
    }
    if (fence === '' && /^##\s/u.test(line)) count += 1
  }
  return count
}

/**
 * The chapter's known P4 addresses, or null when it has no readable source.
 *
 * A sidecar may only cite an address the chapter's own source record resolves:
 * a guessed or cross-chapter address would make the HTML anchor point at
 * nothing. `sourceIds` is the same list the rest of the Host cites by.
 * @param {{ libraryDir: string } | string} library - the active library.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<Set<string> | null>} the addresses, or null without a source.
 */
async function knownAddressesOf(library, book, code) {
  const record = await readSource(library, book, code).catch(() => null)
  if (record === null) return null
  const ids = sourceIds(record)
  return new Set([
    ...ids.sections, ...ids.theorems, ...ids.proofs, ...ids.steps, ...ids.figures, ...ids.tables,
  ])
}

/**
 * Validate the model's `addresses` against the body and the chapter source.
 *
 * Indexes are positions in the model's own array, which the prompt promises to
 * keep aligned with the `##` headings; empty entries mean "this exercise has no
 * address" and are skipped without a warning. An address that fails the
 * notebook syntax or is not in the chapter source is dropped (never guessed),
 * and entries beyond the last `##` heading are ignored with one warning.
 * @param {unknown} addresses - the raw `addresses` tool argument.
 * @param {number} headings - `##` headings in the published body.
 * @param {Set<string> | null} known - the chapter's addresses, or null without a source.
 * @returns {{ items: Array<{ headingIndex: number, address: string }>, warnings: string[] }} the sidecar items and warnings.
 */
function addressItemsOf(addresses, headings, known) {
  const input = Array.isArray(addresses) ? addresses : []
  const warnings = []
  const items = []
  if (input.length > MAX_ARTICLE_ADDRESSES) {
    warnings.push(`addresses 只处理前 ${MAX_ARTICLE_ADDRESSES} 项（共 ${input.length} 项）`)
  }
  const skipped = []
  let nonEmpty = 0
  let beyond = 0
  const limit = Math.min(input.length, MAX_ARTICLE_ADDRESSES)
  for (let index = 0; index < limit; index += 1) {
    const raw = input[index]
    const address = typeof raw === 'string' ? raw.trim() : ''
    if (address === '') continue
    nonEmpty += 1
    if (!isNoteAddress(address)) {
      skipped.push(`第 ${index + 1} 项「${address.slice(0, 60)}」不是合法地址`)
      continue
    }
    if (index >= headings) {
      beyond += 1
      continue
    }
    if (known === null || !known.has(address)) {
      skipped.push(`第 ${index + 1} 项「${address}」不在本章 source 里`)
      continue
    }
    items.push({ headingIndex: index, address })
  }
  if (known === null && nonEmpty > 0) {
    // One sentence, not one per item: a chapter without a source has no
    // addresses at all, and the PDF is unaffected either way.
    warnings.push('本章还没有可解析的 source（章节地址索引），addresses 一项也没有采用；索引里没有的题传空字符串即可，地址只影响 HTML 锚点，不影响 PDF')
  } else if (skipped.length > 0) {
    const detail = skipped.slice(0, 3).join('；')
    const more = skipped.length > 3 ? `；另有 ${skipped.length - 3} 项` : ''
    warnings.push(`addresses 没采用的地址：${detail}${more}（拿不准的题传空字符串，不要猜；地址只影响 HTML 锚点，不影响 PDF）`)
  }
  if (beyond > 0) {
    warnings.push(`addresses 比正文的 ## 题节多 ${beyond} 项，多出的地址已忽略（addresses 最多 ${headings} 项；多传不会改变 PDF）`)
  }
  return { items, warnings }
}

/**
 * Write one sidecar atomically: a sibling temporary file, then a rename.
 *
 * The Markdown and PDF are already published, so a failure here is reported as
 * a warning by the caller; the temporary file is always cleaned up.
 * @param {string} path - the `<stem>.addresses.json` path.
 * @param {object} payload - the `format: 1` body.
 * @returns {Promise<void>} when the rename landed.
 */
async function writeAddressesSidecar(path, payload) {
  const temporary = `${path}.${process.pid}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * The first real TeX error, located down to the Markdown line.
 *
 * `doc.log` writes the `!` line, a `<to be read again>` line, that line's
 * continuation, and only then `l.<N>` — so the old three-line slice never saw
 * the line number (2026-12-09 真机：`! Missing { inserted. <to be read again> \`
 * 只回两行，作者把 2.6 万字切了七次才找到 callout 标题里的数学). `l.<N>` is a
 * `doc.tex` line; the nearest `\pdfbookmark` before it names the block, and the
 * block ordinal maps back to the N-th `> [!…]` line of the Markdown.
 *
 * `render.js` starts the Python tool with `stdio: 'ignore'` (the sandbox forbids
 * pipes), so this log is the only source of the TeX message.
 * @param {string} workDir - the failed build's `<pdf>.work`.
 * @param {string} body - the Markdown that produced `doc.tex`.
 * @returns {Promise<{ first: string, line: number, snippet: string, ordinal: number, title: string, markdownLine: number } | null>}
 *   the first error with its location, or null when the log has no `!`.
 */
async function firstTexError(workDir, body) {
  const log = await readFile(join(workDir, 'doc.log'), 'utf8').catch(() => null)
  if (log === null) return null
  const lines = log.split(/\r?\n/u)
  const at = lines.findIndex(line => line.startsWith('!'))
  if (at < 0) return null
  const first = lines[at].replace(/\s+/gu, ' ').trim().slice(0, 240)
  let line = 0
  let snippet = ''
  // The `l.N` line can sit far below the message: TeX repeats the offending
  // source in two halves, with the second half indented by the error position.
  for (let index = at + 1; index < Math.min(at + 30, lines.length); index += 1) {
    const match = /^l\.(\d+)(.*)$/u.exec(lines[index])
    if (match === null) continue
    line = Number(match[1])
    snippet = `${match[2]} ${lines[index + 1] ?? ''}`.replace(/\s+/gu, ' ').trim().slice(0, 240)
    break
  }
  const located = line > 0 ? await locateErrorBlock(workDir, line, body) : null
  return {
    first,
    line,
    snippet,
    ordinal: located === null ? 0 : located.ordinal,
    title: located === null ? '' : located.title,
    markdownLine: located === null ? 0 : located.markdownLine,
  }
}

/**
 * 转换器给 Typst 报错补的定位行：`定位：doc.typ 第N行；第K块「…」；md 第M行`。
 *
 * Typst 没有 `doc.log`，`firstTexError` 无从下手；`.err` 里只有 `doc.typ:12:3`
 * 的原话，模型拿到行号也对不上 Markdown。`md2typst.py` 在写 sidecar 前把行号翻
 * 成块和 md 行，这里解析成和 `firstTexError` 一样的形状，好复用同一条 `where`
 * 与 reuse_last 建议。
 * @param {string} text - `<pdf>.err` 的内容（Typst 原话 + 可选的定位行）。
 * @returns {{ line: number, ordinal: number, title: string, markdownLine: number, raw: string } | null}
 *   定位行；没有或字段不全时返回 null（走「转换器报错」旧文案）。
 */
function typstLocation(text) {
  const match = /定位：doc\.typ 第\s*(\d+)\s*行；第\s*(\d+)\s*块「(.*)」；md 第\s*(\d+)\s*行/u.exec(String(text ?? ''))
  if (match === null) return null
  const line = Number(match[1])
  const ordinal = Number(match[2])
  const markdownLine = Number(match[4])
  if (!(line > 0) || !(ordinal > 0) || !(markdownLine > 0)) return null
  return { line, ordinal, title: match[3], markdownLine, raw: match[0] }
}

/**
 * A bookmark title as plain text for the tool result: `\ ` is just the space
 * the converter escaped, not something the author typed.
 * @param {string} title - the `\texorpdfstring` first argument.
 * @returns {string} display text.
 */
function displayTitle(title) {
  return String(title).replace(/\\ /gu, ' ').replace(/\\([{}])/gu, '$1').trim()
}

/** A workbench session title: `[<book> cNN] <mode>` or `[<book> cNN] <product> · <mode>`. */
const SESSION_TITLE = /^[\[【](.+?)[\s\u3000]+(c\d{2,3})[\]】][\s\u3000]*(.+?)[\s\u3000]*$/i

/** Mode words in a title (Chinese canonical, English alias); `· 精读` etc. may follow. */
const MODE_OF = [
  ['会话', 'general'],
  ['提取', 'extract'],
  ['答疑', 'qa'],
  ['习题', 'exercise'],
  ['导读', 'guide'],
  ['general', 'general'],
  ['extract', 'extract'],
  ['qa', 'qa'],
  ['exercise', 'exercise'],
  ['guide', 'guide'],
]

/**
 * Map a title's mode text to a mode key.
 * @param {string} text - the text after the code or product.
 * @returns {string} the mode key, or '' when it names no known mode.
 */
function modeOfText(text) {
  const value = String(text).trim().toLowerCase()
  for (const [word, mode] of MODE_OF) {
    if (value.startsWith(word)) return mode
  }
  return ''
}

/**
 * The product a session title is scoped to, if any.
 *
 * An artifact-owned conversation is titled `[书 cNN] <产物名> · <模式>`; a
 * chapter conversation is `[书 cNN] <模式>`. The title is the only host-side
 * evidence (the browser parses the same shape), so this is the guard's input.
 * @param {unknown} title - durable session title.
 * @returns {string} the product stem, or '' for a chapter conversation.
 */
export function productOwnerOf(title) {
  if (typeof title !== 'string') return ''
  const match = SESSION_TITLE.exec(title)
  if (match === null) return ''
  const rest = match[3].trim()
  if (modeOfText(rest) !== '') return ''
  return splitOwner(rest).artifact
}

/**
 * The mode a session title names, for the provenance record.
 * @param {unknown} title - durable session title.
 * @returns {string} the mode key, or '' when unknown.
 */
export function modeOfTitle(title) {
  if (typeof title !== 'string') return ''
  const match = SESSION_TITLE.exec(title)
  if (match === null) return ''
  const rest = match[3].trim()
  const direct = modeOfText(rest)
  if (direct !== '') return direct
  return splitOwner(rest).mode
}

/**
 * Split `[<product> ·] <mode>`; the mode may carry a tier (`答疑·精读`), so the
 * separator is found from the right until the tail starts with a mode word.
 * @param {string} rest - the title text after `[book cNN]`.
 * @returns {{ artifact: string, mode: string }} the split.
 */
function splitOwner(rest) {
  for (let cut = rest.lastIndexOf('·'); cut > 0; cut = rest.lastIndexOf('·', cut - 1)) {
    const mode = modeOfText(rest.slice(cut + 1))
    if (mode !== '') return { artifact: rest.slice(0, cut).trim(), mode }
  }
  return { artifact: '', mode: '' }
}

/**
 * A file-name-safe title, Windows rules.
 * @param {unknown} value - proposed title.
 * @returns {string} the safe title (never empty).
 */
export function safeArticleTitle(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  const cleaned = text.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').replace(/\s+/gu, ' ').trim()
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return '长文'
  return cleaned.slice(0, MAX_TITLE)
}

/**
 * The title a `markdown_path` implies: its file name without `.md`.
 * @param {string} value - the path the model passed (any separators).
 * @returns {string} the stem; empty when the path names no file.
 */
function pathTitle(value) {
  return basename(value).replace(/\.md$/iu, '').trim()
}

/**
 * Read the Markdown one `markdown_path` argument names.
 *
 * The model already writes the article with its own file tools (`write`, then
 * `edit` on the same `.md` between calls), so sending the whole body again
 * doubles the tokens and lets the copy inside the call drift from the file the
 * user is reading. A path is also the one argument that could name anything on
 * the machine, so the fence is the library: the real file must sit in the
 * chapter's product folder, in this session's staging folder, or anywhere else
 * in the library — except `.pdfdesk/`, which is the plugin's own area; only
 * this session's staging folder is readable there. Both sides go through
 * `realpath`, so `..`, a symlink or a junction cannot climb out, and `isInside`
 * compares case-insensitively because Windows paths are.
 *
 * The body is trimmed exactly like the `markdown` argument: the same article
 * must typeset the same however it is handed over.
 * @param {string} raw - the model's argument, absolute or relative to the library.
 * @param {{ dir: string, stageDir: string, libraryDir: string }} roots - the allowed roots.
 * @returns {Promise<{ path: string, text: string }>} the real path and the body.
 */
async function readMarkdownFile(raw, roots) {
  if (raw.includes('\u0000')) throw new Error('markdown_path 不合法（含空字符）。')
  const libraryRoot = await realpath(roots.libraryDir).catch(() => null)
  if (libraryRoot === null) throw new Error('当前书库目录不可用，markdown_path 读不了。')
  const absolute = isAbsolute(raw) ? raw : join(libraryRoot, raw)
  const file = await realpath(absolute).catch(() => null)
  if (file === null) throw new Error(`markdown_path 找不到这个文件：${raw}`)
  if (!/\.md$/iu.test(file)) throw new Error(`markdown_path 只接受 .md：${basename(file)}`)
  const dir = await realpath(roots.dir).catch(() => null)
  const stageDir = await realpath(roots.stageDir).catch(() => null)
  const inside = (root, target) => root !== null && isInside(root, target)
  const inPdfdesk = isInside(join(libraryRoot, '.pdfdesk'), file)
  if (!inside(dir, file) && !inside(stageDir, file) && (!isInside(libraryRoot, file) || inPdfdesk)) {
    throw new Error(inPdfdesk
      ? `markdown_path 不能指向 .pdfdesk 里的文件（插件内部区，只认本章产物和本会话暂存稿）：${raw}`
      : `markdown_path 只能指向本章产物区、本会话暂存区或书库里的 .md：${raw}`)
  }
  const info = await stat(file).catch(() => null)
  if (info === null || !info.isFile()) throw new Error(`markdown_path 不是一个文件：${raw}`)
  // UTF-8 tops out at four bytes per character, so a file above this cannot
  // come back under the character cap; refuse before loading it into memory.
  if (info.size > MAX_ARTICLE_CHARS * 4) {
    throw new Error(`markdown_path 指向的正文太长（${info.size} 字节，上限 ${MAX_ARTICLE_CHARS} 字符）：${raw}。请精简这个文件后重试。`)
  }
  const text = await readFile(file, 'utf8').catch(() => null)
  if (text === null) throw new Error(`markdown_path 读不了这个文件：${raw}`)
  const body = text.replace(/^\uFEFF/u, '').trim()
  if (body === '') throw new Error(`markdown_path 指向的 Markdown 是空的：${raw}`)
  if (body.length > MAX_ARTICLE_CHARS) {
    throw new Error(`markdown_path 指向的正文太长（${body.length} 字符，上限 ${MAX_ARTICLE_CHARS}）：${raw}。请精简这个文件后重试。`)
  }
  return { path: file, text: body }
}

/**
 * The engine `resolveArticleTypeset` chose for article PDFs.
 * @typedef {object} ArticleTypeset
 * @property {'typst' | 'latex'} engine - the engine that will render.
 * @property {boolean} available - whether that engine is installed and usable.
 * @property {string} reason - why it is unavailable (`typst-missing` / `latex-missing` / `no-engine`), empty when usable.
 * @property {string} requested - the configured preference (`auto` / `latex` / `typst`).
 * @property {string} readingScript - the Markdown converter script.
 * @property {Record<string, string>} env - extra environment for the converter.
 * @property {string} typst - the Typst binary, empty unless Typst is in charge.
 * @property {string} typstVersion - the Typst version, empty unless Typst is in charge.
 */

/**
 * Build the tool from the services the plugin already owns.
 * @param {{
 *   config: { dataDir: string, toolsDir: string },
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 *   renderMarkdown: (script: string, mdPath: string, outPath: string, env?: Record<string, string>) => Promise<string>,
 *   typeset: ArticleTypeset,
 *   chapters?: ReturnType<typeof createChapterLocator>,
 * }} deps - injected services.
 * @returns {object} a ToolDefinition plus an `applies` predicate for registration.
 */
export function createArticleTool(deps) {
  const { renderMarkdown, typeset, titleOf } = deps
  const chapters = deps.chapters ?? createChapterLocator(deps)
  /**
   * The title each session staged last.
   *
   * `reuse_last` used to fall back to `<book> <code> 长文`, a name no stage ever
   * used, so the call failed with 「找不到暂存稿」 and the model had to resend the
   * whole article with the title it had forgotten (2026-12-09 真机). Remembering
   * the last title keeps `reuse_last: true` alone sufficient.
   */
  const lastTitle = new Map()
  const rememberTitle = (session, value) => {
    if (session === '') return
    lastTitle.delete(session)
    lastTitle.set(session, value)
    while (lastTitle.size > 100) {
      const oldest = lastTitle.keys().next()
      if (oldest.done === true) break
      lastTitle.delete(oldest.value)
    }
  }

  /**
   * Typeset the article and publish it in the chapter's products.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function execute(args, exec) {
    const input = /** @type {Record<string, unknown>} */ (args !== null && typeof args === 'object' ? args : {})
    // 交付格式：默认 pdf，行为与历史一致；html 只写 Markdown，不调用任何排版
    // 引擎（详见文件头的契约说明）。非法值直接报错，不悄悄当成 pdf。
    const format = input.format === undefined ? 'pdf' : input.format
    if (!ARTICLE_FORMATS.includes(/** @type {string} */ (format))) {
      throw new Error(`format 只接受 ${ARTICLE_FORMATS.map(item => `"${item}"`).join(' 或 ')}（收到 ${JSON.stringify(input.format)}）。`)
    }
    const html = format === 'html'
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const chapter = await chapters.chapterCached(sessionId)
    if (chapter === null) {
      throw new Error('这个会话没有关联到书库章节，article_pdf 不可用。')
    }
    const target = await chapters.chapterFile(chapter)
    if (target.ok !== true) throw new Error(target.message)
    // One title read serves both the layout fallback and the artifact fence.
    const sessionTitle = typeof titleOf === 'function'
      ? await titleOf(sessionId).catch(() => '')
      : ''
    const owner = productOwnerOf(sessionTitle)
    const markdown = typeof input.markdown === 'string' ? input.markdown : ''
    const reuseLast = input.reuse_last === true
    // `markdown_path`：正文已经写成文件（模型用 `write`/`edit` 写好的 `.md`），
    // 给路径就够。优先级：markdown > markdown_path > include > reuse_last。
    const markdownPath = typeof input.markdown_path === 'string' ? input.markdown_path.trim() : ''
    const dryRun = input.dry_run === true
    const include = Array.isArray(input.include)
      ? input.include.filter(name => typeof name === 'string' && name.trim() !== '').map(name => name.trim()).slice(0, 20)
      : []
    let included = []
    const proposed = typeof input.title === 'string' ? input.title.trim() : ''
    // A path without a title takes the file's own name: the model named the
    // draft when it wrote it. An inline `markdown` wins over the path, so it
    // keeps the derived chapter name as before.
    const pathStem = markdown === '' && markdownPath !== '' ? pathTitle(markdownPath) : ''
    // `reuse_last` without a title reuses what this session staged last; only a
    // session that never staged anything falls back to the derived name.
    const remembered = reuseLast && proposed === '' ? lastTitle.get(sessionId) ?? '' : ''
    const derived = pathStem !== '' ? pathStem : `${target.book.id} ${target.chapter.code} 长文`
    const title = proposed !== ''
      ? safeArticleTitle(proposed)
      : safeArticleTitle(remembered !== '' ? remembered : derived)
    // `format: "html"` 没有试排可做：只写 Markdown，读正文、跑引擎都无从谈起。
    // 这里在读取正文之前返回，免得 `dry_run: true` 被静默当成一次 PDF 试排，
    // 也免得没装引擎的机器先撞上「排版引擎不可用」。
    if (html && dryRun) {
      return {
        book: target.book.id,
        code: target.chapter.code,
        title,
        name: '',
        path: '',
        engine: 'html',
        chars: 0,
        dryRun: true,
        warnings: [],
      }
    }
    const wanted = typeof input.layout === 'string' ? input.layout.trim() : ''
    let layout = wanted === 'handout' ? 'handout' : 'article'
    if (wanted === '') {
      // 习题和导读都是交付型会话，默认就该出 04 版式；会话标题里已经写着
      // 模式（`[书名 cNN] 习题` / `[书名 cNN] 导读`），不需要模型记得传。
      // 显式传的 layout 仍然优先。
      const mode = modeOfTitle(sessionTitle)
      if (mode === 'guide' || mode === 'exercise' || /导读|motivation note|guide/iu.test(String(sessionTitle ?? ''))) {
        layout = 'handout'
      }
    }
    const heading = typeof input.heading === 'string'
      ? input.heading.trim()
      : ''
    // html 只写 Markdown，不要求本机装了 TeX/Typst。
    if (!html && typeset.available === false) {
      const reason = typeset.reason === 'typst-missing'
        ? '设置里选的是 Typst，但没有找到可用的 Typst（%LOCALAPPDATA%\\dsh-pdf-workbench\\typst 或 MATH_DESK_TYPST）'
        : typeset.reason === 'latex-missing'
          ? '设置里选的是 LaTeX，但没有找到 xelatex（TeX Live / MiKTeX）'
          : '没有可用的排版引擎：请安装 Typst 或 TeX Live，或在设置 → 环境 里改回自动'
      throw new Error(`排版引擎不可用：${reason}。正文没有丢失，可先保存 Markdown。`)
    }
    const dir = chapterArtifactDir({ artifactDir: target.library.artifactDir }, target.book.id, target.chapter.code)
    // The fence only applies while the product it names still exists. A renamed
    // chapter conversation may look artifact-shaped; a deleted product must not
    // block publishing a replacement.
    if (owner !== '' && title !== owner) {
      const present = await Promise.all([
        stat(join(dir, `${owner}.md`)).then(info => info.isFile(), () => false),
        stat(join(dir, `${owner}.pdf`)).then(info => info.isFile(), () => false),
      ])
      if (present[0] || present[1]) {
        throw new Error(`这个会话只修改产物「${owner}」，不能新建其它产物。新产物不会存进插件的产物区；要新产物，请回到本章另开一个会话。`)
      }
    }
    // The Markdown and the PDF are built outside the product folder. A failed
    // compile therefore cannot leave a half-product behind (the old path wrote
    // `<title>.md` first and kept it, which is how failed test runs became
    // products). The staging file is also what `reuse_last` recompiles.
    const sessionKey = String(sessionId).replace(/[^A-Za-z0-9_-]/gu, '') || 'anonymous'
    // Inside the library rather than the plugin's data dir: the conversation's
    // cwd is the library, so the model can open and `edit` the staged Markdown
    // before calling again. `.pdfdesk` is invisible to the product listing.
    const stageDir = join(target.library.libraryDir, '.pdfdesk', 'article-stage', sessionKey)
    const stageMd = join(stageDir, `${title}.md`)
    const stagePdf = join(stageDir, `${title}.pdf`)
    // 试排稿走独立文件：它只用于编译，永远不进 `reuse_last` 的可复用槽。
    // 2026-12-09 真机：同一标题下先发布过导读、又用 dry_run 试排了一段章首，
    // 试排稿覆盖暂存槽，随后 `reuse_last` 把 298 字的片段当成整篇导读发布。
    const trialMd = join(stageDir, `${title}.trial.md`)
    const trialPdf = join(stageDir, `${title}.trial.pdf`)
    const sourceMd = dryRun ? trialMd : stageMd
    const workPdf = dryRun ? trialPdf : stagePdf
    let body = markdown.trim()
    let bodyFrom = body === '' ? '' : 'markdown'
    // 正文来源按优先级排下去：markdown > markdown_path > include > reuse_last。
    // `markdown_path` 只读一个已经写好的 `.md`，不复制、不改写；失败时正文照旧
    // 暂存到本章暂存区，`reuse_last` 这条路仍然可用。
    let pathSource = ''
    if (body === '' && markdownPath !== '') {
      const file = await readMarkdownFile(markdownPath, { dir, stageDir, libraryDir: target.library.libraryDir })
      body = file.text
      pathSource = file.path
      bodyFrom = 'path'
    }
    // `include`：按标题把已发布的分节笔记原样拼起来再排（章笔记 = 章首 + 各节）。
    // 2026-12-09 真机：作者要重打 58 KB 才能拼一章，改一个符号要改两处。
    if (body === '' && include.length > 0) {
      const pieces = []
      for (const name of include) {
        const text = await readFile(join(dir, `${safeArticleTitle(name)}.md`), 'utf8').catch(() => null)
        if (text === null) {
          const available = await readdir(dir).catch(() => [])
          const names = available.filter(entry => entry.endsWith('.md')).map(entry => entry.slice(0, -3))
          throw new Error(`include 里找不到「${name}.md」。本章产物区现有的 md：${names.length === 0 ? '（没有）' : names.join('、')}`)
        }
        pieces.push(text.trim())
      }
      body = pieces.join('\n\n')
      bodyFrom = 'include'
      included = include.map(name => safeArticleTitle(name))
    }
    if (body === '' && reuseLast) {
      const fromStage = await readFile(stageMd, 'utf8').catch(() => null)
      const fromProduct = fromStage === null
        ? await readFile(join(dir, `${title}.md`), 'utf8').catch(() => null)
        : null
      body = String(fromStage ?? fromProduct ?? '').trim()
      bodyFrom = fromStage !== null ? 'stage' : fromProduct !== null ? 'product' : ''
    }
    if (body === '') {
      throw new Error(reuseLast
        ? `没有可复用的正文：找不到 ${stageMd}，也没有同名产物 Markdown。请先传 markdown，或确认 title 与上次一致。`
        : 'article_pdf 需要 markdown：长文的正文（或者用 include: [已发布的标题…] 拼接，或者用 markdown_path 指向已经写好的 .md）。')
    }
    if (body.length > MAX_ARTICLE_CHARS) {
      throw new Error(`长文太长（${body.length} 字符，上限 ${MAX_ARTICLE_CHARS}），请精简后只传正文。`)
    }
    // N6b-2：地址只在真的传了才去读 source；普通导读/长文不多付一次 JSON 读取。
    const rawAddresses = Array.isArray(input.addresses)
      ? input.addresses
      : []
    const knownAddresses = rawAddresses.length > 0
      ? await knownAddressesOf(target.library, target.book.id, target.chapter.code)
      : null
    const addressPlan = rawAddresses.length > 0
      ? addressItemsOf(rawAddresses, headingCountOf(body), knownAddresses)
      : { items: [], warnings: [] }
    await mkdir(stageDir, { recursive: true })
    await writeFile(sourceMd, body.endsWith('\n') ? body : `${body}\n`, 'utf8')
    // 只记真实稿的标题：试排标题不参与 `reuse_last` 的默认标题推断。
    if (!dryRun) rememberTitle(sessionId, title)
    const env = { ...(typeset.env ?? {}) }
    const pageStart = Number(args !== null && typeof args === 'object' ? input.page_start : 0)
    if (Number.isFinite(pageStart) && pageStart >= 2) env.MATH_DESK_PAGE_START = String(Math.floor(pageStart))
    if (layout === 'handout') {
      // 04 习题版式：题头两行由本章元数据拼出来，正文的 H1 由转换器丢掉。
      // 习题：title 是文件名也是题头大字，heading 只当小字；导读保持旧行为
      //（heading 作大字），避免这次修复顺手改掉已经验收过的导读版式。
      const line = `${target.book.id} · ${target.chapter.title}`
      const sessionMode = modeOfTitle(sessionTitle)
      env.MATH_DESK_LAYOUT = 'handout'
      env.MATH_DESK_HANDOUT_BOOKLINE = line
      env.MATH_DESK_HANDOUT_HEADLINE = sessionMode === 'exercise' && heading !== '' ? heading : line
      env.MATH_DESK_HANDOUT_TITLE = sessionMode === 'exercise'
        ? title
        : heading === '' ? title : heading
    } else if (/^#[ \t]/.test(body)) {
      // 读版：正文自带 `# 标题` 时，别再叠一个文件名标题（否则标题印两遍）。
      env.MATH_DESK_NO_TITLE = '1'
    }
    try {
      // html 只写 Markdown：不跑转换器，更不跑 TeX/Typst（见文件头的契约）。
      if (!html) await renderMarkdown(typeset.readingScript, sourceMd, workPdf, env)
    } catch (error) {
      const failure = await firstTexError(`${workPdf}.work`, body)
      // Typst 没有 doc.log：转换器把原话写进 `<pdf>.err`，这里是唯一通道。
      const converterError = await readErrorSidecar(`${workPdf}.err`)
      await rm(workPdf, { force: true }).catch(() => {})
      await rm(`${workPdf}.work`, { recursive: true, force: true }).catch(() => {})
      const raw = error !== null && error.message !== undefined ? String(error.message) : String(error)
      // Typst 没有 doc.log：转换器把原话和（能定位时）一行 `定位：…` 写进 `.err`。
      const typst = failure === null ? typstLocation(converterError) : null
      const located = failure === null ? typst : failure
      // Hundreds of log lines are useless in a tool result: keep the first TeX
      // error, its doc.tex line, the block and the Markdown line to edit.
      // 定位行由下面的 `where` 统一排版；sidecar 正文里去掉它，免得同一句话出现两遍。
      const sidecarText = typst === null ? converterError : converterError.replace(typst.raw, '')
      const sidecar = (sidecarText.trim() === '' ? converterError : sidecarText)
        .replace(/\s+/gu, ' ').trim().slice(0, 1200)
      const detail = failure === null
        ? (sidecar === '' ? raw.replace(/\s+/gu, ' ').slice(0, 500) : `转换器报错：${sidecar}`)
        : `首个错误：${failure.first}`
      // `include` 拼出来的是临时正文，行号不属于任何一份分节文件；只报块。
      const mdLine = located !== null && located.markdownLine > 0 && bodyFrom !== 'include' ? located.markdownLine : 0
      const where = located === null || located.line === 0
        ? ''
        : `（${failure === null ? 'doc.typ' : 'doc.tex'} 第 ${located.line} 行${located.ordinal === 0
          ? ''
          : `；第 ${located.ordinal} 块${located.title === '' ? '' : `「${displayTitle(located.title)}」`}${mdLine > 0 ? `；md 第 ${mdLine} 行` : ''}`}）`
      const snippet = failure === null || failure.snippet === '' ? '' : `\n出错行：${failure.snippet}`
      // 建议里的路径用正斜杠：工具两边都收，而 JSON 转义后的 `C:\\…` 读起来像多了一个反斜杠。
      const pathArg = pathSource === '' ? '' : JSON.stringify(pathSource.replace(/\\/gu, '/'))
      const advice = dryRun
        ? (bodyFrom === 'stage'
          ? `试排没有改动暂存稿 ${stageMd}；按上面的行号改完可直接 reuse_last。`
          : bodyFrom === 'path'
            ? `试排没有改动 ${pathSource}；改完那一行再调一次 article_pdf({ markdown_path: ${pathArg} })。`
            : `试排稿存为 ${trialMd}，它不会被 reuse_last 发布；改完再传一次正文（可直接排，或先再试排一次）。`)
        : bodyFrom === 'include'
          ? '按块标题回到对应的分节 md 改那一行，再重新调用 include 拼接。'
          : bodyFrom === 'path'
            ? `改 ${pathSource} 里出错的那一行，再调用 article_pdf({ markdown_path: ${pathArg} })；这份正文已经暂存，也可以用 reuse_last: true 重排。`
            : `改 ${mdLine > 0 ? `md 第 ${mdLine} 行` : '出错的那一行'}后调用 article_pdf({ title: ${JSON.stringify(title)}, reuse_last: true })，不用重发全文。`
      throw new Error(`排版失败（${typeset.engine}）：${detail}${where}${snippet}。\n${advice}`)
    }
    // 转换器的 warning 走 sidecar：Host 用 stdio:'ignore' 起 Python，stderr 拿不到。
    // html 没有这次编译，也就没有转换器 sidecar、页数和 PDF 书签。
    const converterWarnings = html ? [] : await readWarnings(`${workPdf}.warn`)
    const pages = html ? 0 : await pageCountOf(workPdf)
    const toc = html ? { pages: 0, blocks: [] } : await pdfToc(workPdf, deps)
    // 机械硬约束 + 分页顺序，和转换器的告警走同一个通道（模型已经在看 ⚠ 排版告警）。
    const warnings = [...converterWarnings, ...lintArticle(body), ...orderWarnings(toc.blocks), ...addressPlan.warnings]
    if (dryRun) {
      await rm(workPdf, { force: true }).catch(() => {})
      await rm(`${workPdf}.work`, { recursive: true, force: true }).catch(() => {})
      await rm(trialMd, { force: true }).catch(() => {})
      return {
        book: target.book.id,
        code: target.chapter.code,
        title,
        name: '',
        path: '',
        engine: typeset.engine,
        chars: body.length,
        pages,
        blocks: toc.blocks,
        included,
        dryRun: true,
        warnings,
      }
    }
    await mkdir(dir, { recursive: true })
    const mdPath = join(dir, `${title}.md`)
    const pdfPath = join(dir, `${title}.pdf`)
    const sidecarPath = join(dir, `${title}.addresses.json`)
    try {
      await copyFile(sourceMd, mdPath)
      // html 只交付 Markdown；同名旧 .pdf 是历史文件，保留不动（既不覆盖也不删）。
      if (!html) await copyFile(workPdf, pdfPath)
    } catch (error) {
      // Do not leave one format in the product folder when the other copy
      // failed: that is the same half-product the staging area exists to avoid.
      await rm(mdPath, { force: true }).catch(() => {})
      // html 从不写 PDF，失败时也不能拿历史 PDF 陪葬。
      if (!html) await rm(pdfPath, { force: true }).catch(() => {})
      // The old address sidecar describes the old Markdown; with the product
      // gone it must not survive as a stale anchor map.
      await rm(sidecarPath, { force: true }).catch(() => {})
      await rm(workPdf, { force: true }).catch(() => {})
      await rm(`${workPdf}.work`, { recursive: true, force: true }).catch(() => {})
      const detail = error !== null && error.message !== undefined ? String(error.message) : String(error)
      throw new Error(`产物写入失败（${detail}）。正文仍在暂存 ${stageMd}；可修正后 reuse_last 重试。`)
    }
    await rm(workPdf, { force: true }).catch(() => {})
    await rm(`${workPdf}.work`, { recursive: true, force: true }).catch(() => {})
    await rm(stageMd, { force: true }).catch(() => {})
    await rm(trialMd, { force: true }).catch(() => {})
    await rm(trialPdf, { force: true }).catch(() => {})
    await rm(`${trialPdf}.work`, { recursive: true, force: true }).catch(() => {})
    // N6b-2：题节地址 sidecar（`<stem>.addresses.json`）只在发布成功后写；失败
    // 只进 warning，不推翻已经发布的 md/pdf。没有可锚地址时删旧 sidecar，避免它
    // 继续描述上一版 Markdown 的 `##` 顺序。
    if (addressPlan.items.length === 0) {
      await rm(sidecarPath, { force: true }).catch(() => {})
    } else {
      const mdInfo = await stat(mdPath).catch(() => null)
      if (mdInfo === null) {
        warnings.push('地址 sidecar 没有写入：读不到刚发布的 Markdown（地址只影响 HTML 锚点，不影响 PDF）')
      } else {
        try {
          await writeAddressesSidecar(sidecarPath, {
            format: ADDRESSES_FORMAT,
            book: target.book.id,
            code: target.chapter.code,
            source: { size: mdInfo.size, mtimeMs: Math.round(mdInfo.mtimeMs) },
            items: addressPlan.items,
          })
        } catch (error) {
          const detail = error !== null && error.message !== undefined ? String(error.message) : String(error)
          warnings.push(`地址 sidecar 写入失败（${detail.slice(0, 200)}）；md/pdf 已发布，地址只影响 HTML 锚点`)
        }
      }
    }
    // The product is the user's; the provenance row is a convenience. Losing it
    // only hides "who wrote this", so a disk hiccup must not fail the call.
    await recordProduct(target.library.libraryDir, target.book.id, target.chapter.code, {
      stem: title,
      sessionId,
      title: sessionTitle,
      mode: modeOfTitle(sessionTitle),
    }).catch(() => null)
    return {
      book: target.book.id,
      code: target.chapter.code,
      title,
      name: html ? `${title}.md` : `${title}.pdf`,
      path: html ? mdPath : pdfPath,
      engine: html ? 'html' : typeset.engine,
      chars: body.length,
      // html 没有 PDF，也就没有页数：整个字段省略，别让模型把 0 当页数。
      ...(html ? {} : { pages }),
      blocks: html ? [] : toc.blocks,
      included,
      dryRun: false,
      warnings,
    }
  }

  const engineLabel = typeset.engine === 'typst'
    ? `Typst${typeset.typstVersion === '' ? '' : ` ${typeset.typstVersion}`}（快）`
    : 'LaTeX（xelatex，质量优先）'
  const engineNote = typeset.available === false
    ? '当前设置的引擎不可用：format: "pdf"（默认）会报错并提示安装；format: "html" 不需要排版引擎。'
    : `当前排版引擎（format: "pdf" 时用）：${engineLabel}；由 设置 → 环境 的「PDF 排版引擎」决定（改后重启 DSH 生效）。`
  const layoutNote = '版式：`article`（默认，读版：居中标题 + 小节）或 `handout`（04 习题版式：题头「书名 · 第X章 章名」+ 题头大字 + 编号节 + 页眉页码）。习题和导读默认 `handout`；习题会话即使不传 layout 也按 handout 排。'
  const formatNote = '交付格式：`format: "pdf"`（默认）跑排版引擎写 `<标题>.pdf`；`format: "html"` 只写 `<标题>.md`（习题地址 sidecar、产物来由照写），不跑 TeX/Typst、不写 PDF，同名旧 `.pdf` 保留不删。HTML 由阅读器在打开产物时按 `.md` 渲染，所以 html 没有页数。'
  return {
    name: ARTICLE_TOOL_NAME,
    description: `把长文正文（Markdown）交付成本章产物区里的产物：默认排版成 PDF，Markdown 图片 \`![图注](本地绝对路径)\` 会嵌进 PDF，所以带逻辑图的文章也走这一个工具。${engineNote}${layoutNote}${formatNote}排版失败时正文只暂存在本章 .pdfdesk 暂存区，不会在产物区留下半成品；报错里带 doc.tex 行号、第几块和 md 行号，改那一行后用 \`reuse_last: true\` 重排，不要重发全文。只想先验证版式/公式时用 \`dry_run: true\`（试排稿只编译，不写暂存槽，也永远不会被 reuse_last 发布）。长文档写完后调用一次；对话里只留「一句范围 + 返回里的『文件：』那一行」（那一行原样贴，正斜杠和尖括号都不要改，不要自己拼路径），不要贴全文。不要手写 tex 或反复生成预览图改版式；返回里的 \`pages\` 就是实际页数，核对篇幅用它，不要为此把 PDF 渲成页面（format: "html" 没有 PDF，也就没有 \`pages\`）。`,
    parameters: {
      type: 'object',
      properties: {
        markdown: {
          type: 'string',
          minLength: 1,
          description: '长文的完整正文（Markdown），含标题行与公式；不要包含“以下是全文”之类的前言。失败后改稿重排可省略，改用 reuse_last。',
        },
        markdown_path: {
          type: 'string',
          maxLength: 400,
          description: '正文已经写在文件里时给路径（绝对路径，或相对书库根），不必把全文再发一遍：用 `write` 写出的 `.md`，改稿就用 `edit` 改同一个文件后再调一次。只收 `.md`，且必须在本章产物区、本会话暂存区或书库目录里（`.pdfdesk` 里的其它文件不收）。同时给 markdown 时以 markdown 为准；省略 title 时用文件名（去掉 `.md`）当标题。',
        },
        title: {
          type: 'string',
          maxLength: 120,
          description: '标题，用作产物文件名，也是 handout 题头的大标题（例如「Homework 11 解答：傅里叶变换与泊松积分」）。省略时用“书名 章号 长文”。',
        },
        layout: {
          type: 'string',
          enum: ['article', 'handout'],
          description: '版式：article = 读版（默认）；handout = 04 习题版式（题头 + 编号节 + 页眉页码），习题和导读用它。',
        },
        format: {
          type: 'string',
          enum: [...ARTICLE_FORMATS],
          description: '交付格式：pdf（默认，跑排版引擎写 `<标题>.pdf`）或 html（只写 `<标题>.md`，不跑 TeX/Typst、不写 PDF；HTML 在阅读器打开产物时由 .md 渲染，没有页数，同名旧 .pdf 保留）。习题/导读等只需阅读器交付的场景用 html。',
        },
        heading: {
          type: 'string',
          maxLength: 60,
          description: '可选：handout 题头的小字（默认「书名 · 章名」），例如「第十八章 习题 解答」。大标题始终用 title，不要用 heading 顶替标题。',
        },
        reuse_last: {
          type: 'boolean',
          description: '改稿重排：不传 markdown，复用这个会话上次暂存的同名正文（也可用已发布的同名 .md；试排稿不会被复用）。正确用法：先 `read` 同名 `.md` → 只 `edit` 要改的那几行 → 再调一次本工具（reuse_last: true）；不要整篇重发。',
        },
        include: {
          type: 'array',
          maxItems: 20,
          items: { type: 'string' },
          description: '拼接：按标题把本章产物区里已发布的 `.md` 原样拼起来再排版（例如章笔记 = ["…第十八章 导读", "…第十八章 第一节 笔记", "…第二节 笔记", "…第三节 笔记"]）。给了 include 就不用传 markdown；顺序就是你给的顺序，工具不改写内容。',
        },
        addresses: {
          type: 'array',
          maxItems: 500,
          items: { type: 'string', maxLength: 200 },
          description: '可选：习题各题的 P4 地址，按正文 `##` 题节的出现顺序排列（第 1 项对第 1 个 `##`，第 2 项对第 2 个，依此类推）。只用于 HTML 题节锚点，**不改变 PDF 排版**；地址只从系统段的「习题地址索引」逐字复制，拿不准或索引里没有的题传空字符串 ""，不要猜、不要编。多出来的地址会被忽略，不在本章 source 里的地址会被跳过并告警；dry_run 不写 sidecar。',
        },
        page_start: {
          type: 'integer',
          minimum: 1,
          description: '起始页码（默认 1）。分节笔记填这一节在章节 PDF 里的首页码（如第二节填 24），页脚就接得上；拼接出来的章笔记留 1，页脚从 1 连续编。只影响页脚，不改块标题里的（p.N）。',
        },
        dry_run: {
          type: 'boolean',
          description: '只试排，不发布、也不写暂存稿：编译通过后返回结果，产物区不留 md/pdf，reuse_last 也不会复用它。适合先验证版式或公式（小片段优先用 test-xxx 这类一次性标题）。失败时试排稿留在本章 .pdfdesk 暂存区供查看；发布要把正文再传一次。试排同样会报告排版告警（被降级的 callout 类型等）。',
        },
      },
      // 正文可以来自 markdown、markdown_path、include 或 reuse_last；具体在
      // execute 里校验，这样 schema 不会把“只改一行再编译”挡在调用前。
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          book: { type: 'string' },
          code: { type: 'string' },
          title: { type: 'string' },
          name: { type: 'string' },
          path: { type: 'string' },
          engine: { type: 'string' },
          chars: { type: 'integer' },
          pages: { type: 'integer' },
          included: { type: 'array', items: { type: 'string' } },
          blocks: {
            type: 'array',
            // 调试信息，不是契约：字段只增不减，多出来的键不能让整次调用校验失败
            //（2026-12-09 真机：`level` 未声明 → 每个带 callout 的产物都报
            // `value.blocks[0].level is not a declared property`，文件其实已写盘）。
            items: {
              type: 'object',
              properties: {
                level: { type: 'integer' },
                title: { type: 'string' },
                page: { type: 'integer' },
              },
              required: ['title', 'page'],
              additionalProperties: true,
            },
          },
          dryRun: { type: 'boolean' },
          warnings: { type: 'array', items: { type: 'string' } },
        },
        required: ['book', 'code', 'title', 'name', 'path', 'engine', 'chars', 'dryRun'],
        additionalProperties: false,
      },
      render: (args, value) => {
        // html 没有 PDF：不要报页数，也不要把 PDF 的试排文案套上去。
        const html = value.engine === 'html'
        const text = value.dryRun === true
          ? (html
            ? 'HTML 不需要试排：format: "html" 只写 Markdown，不跑 TeX/Typst，也没有版式/公式可验证；去掉 dry_run 直接调用即可发布，HTML 会在阅读器打开产物时由 .md 渲染。'
            : `试排通过（${value.engine}，${value.chars} 字符${sizeNote(value.pages)}），没有写入产物区，也没有改暂存稿。要发布时把正文再传给 article_pdf（不带 dry_run）。`)
          : (html
            ? `长文已发布（html，${value.chars} 字符）：${value.name}${stitchedNote(value.included)}\n${fileLine(value)}\nHTML 在阅读器打开产物时由 .md 渲染；没有跑排版引擎，所以没有页数。把「文件：」这一行原样贴进对话（正斜杠和尖括号都不要改），再加一句范围。`
            : `长文已排版：${value.name}（${value.engine}，${value.chars} 字符${sizeNote(value.pages)}）${stitchedNote(value.included)}${pageMap(value.blocks)}\n${fileLine(value)}\n把「文件：」这一行原样贴进对话（正斜杠和尖括号都不要改），再加一句范围；不要自己拼路径。`)
        return [{ type: 'text', text: text + warningsNote(value.warnings) }]
      },
    },
    execute,
    /**
     * Whether this tool should be visible in one session.
     * @param {string} sessionId - the session.
     * @returns {Promise<boolean>} true for a chapter conversation.
     */
    applies: async sessionId => (await chapters.chapterCached(sessionId)) !== null,
  }
}
