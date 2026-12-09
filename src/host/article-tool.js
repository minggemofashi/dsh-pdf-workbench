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
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { chapterArtifactDir } from './artifacts.js'
import { createChapterLocator } from './page-tool.js'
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
 * 编译失败时定位到块：日志里 `!` 后面的 `l.<N>` 是 `doc.tex` 行号；往回找最近的
 * `\pdfbookmark` 就知道是第几个块。2026-12-09 真机：`\tag` 重复只报 LaTeX 原话，
 * 作者只能通读两百行按块找。
 * @param {string} workDir - `<pdf>.work`。
 * @returns {Promise<{ ordinal: number, title: string, line: number } | null>} 出错块。
 */
async function locateErrorBlock(workDir) {
  const log = await readFile(join(workDir, 'doc.log'), 'utf8').catch(() => null)
  const tex = await readFile(join(workDir, 'doc.tex'), 'utf8').catch(() => null)
  if (log === null || tex === null) return null
  const lines = log.split(/\r?\n/u)
  const at = lines.findIndex(line => line.startsWith('!'))
  if (at < 0) return null
  let lineNumber = 0
  for (const line of lines.slice(at, at + 12)) {
    const match = /^l\.(\d+)/u.exec(line)
    if (match !== null) {
      lineNumber = Number(match[1])
      break
    }
  }
  if (lineNumber <= 0) return null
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
  return { ordinal, title: title === null ? '' : title[1], line: lineNumber }
}

/**
 * 块顺序检查：按标题里的书页页码判非降序，只看带页码的块。
 *
 * 章首 / 笔记的节末块没有页码，不计；带页码的块少于 3 个时不下结论。
 * @param {Array<{ title: string, page: number }>} blocks - 书签。
 * @returns {string[]} warning 行。
 */
function orderWarnings(blocks) {
  const page = /[pP]\.\s*(\d+)/u
  const marked = []
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const match = page.exec(String(block.title ?? ''))
    if (match !== null) marked.push({ title: String(block.title), page: Number(match[1]) })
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

/** Longest accepted title. */
const MAX_TITLE = 80

/**
 * The first real TeX error line from a failed build's log.
 *
 * `render.js` runs the Python tool with `stdio: 'ignore'` (the sandbox forbids
 * pipes), so the Host never sees xelatex's stdout. The LaTeX tool leaves
 * `<out>.work/doc.log`, which is enough to answer "what line, what error"
 * without pasting hundreds of lines into the tool result.
 * @param {string} workDir - the failed build's work directory.
 * @returns {Promise<string>} a short first error, or ''.
 */
async function firstTexError(workDir) {
  const log = await readFile(join(workDir, 'doc.log'), 'utf8').catch(() => null)
  if (log === null) return ''
  const lines = log.split(/\r?\n/u)
  const at = lines.findIndex(line => line.startsWith('!'))
  if (at < 0) return ''
  return lines.slice(at, at + 3).join(' ').replace(/\s+/gu, ' ').trim().slice(0, 300)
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
 * Build the tool from the services the plugin already owns.
 * @param {{
 *   config: { dataDir: string, toolsDir: string },
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 *   renderMarkdown: (script: string, mdPath: string, outPath: string, env?: Record<string, string>) => Promise<string>,
 *   typeset: { engine: string, readingScript: string, env?: Record<string, string> },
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
    const markdown = args !== null && typeof args === 'object' && typeof args.markdown === 'string' ? args.markdown : ''
    const reuseLast = args !== null && typeof args === 'object' && args.reuse_last === true
    const dryRun = args !== null && typeof args === 'object' && args.dry_run === true
    const include = args !== null && typeof args === 'object' && Array.isArray(args.include)
      ? args.include.filter(name => typeof name === 'string' && name.trim() !== '').map(name => name.trim()).slice(0, 20)
      : []
    let included = []
    const proposed = args !== null && typeof args === 'object' && typeof args.title === 'string' ? args.title.trim() : ''
    // `reuse_last` without a title reuses what this session staged last; only a
    // session that never staged anything falls back to the derived name.
    const remembered = reuseLast && proposed === '' ? lastTitle.get(sessionId) ?? '' : ''
    const title = proposed !== ''
      ? safeArticleTitle(proposed)
      : safeArticleTitle(remembered !== '' ? remembered : `${target.book.id} ${target.chapter.code} 长文`)
    const wanted = args !== null && typeof args === 'object' && typeof args.layout === 'string' ? args.layout.trim() : ''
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
    const heading = args !== null && typeof args === 'object' && typeof args.heading === 'string'
      ? args.heading.trim()
      : ''
    if (typeset.available === false) {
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
    let body = markdown.trim()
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
      included = include.map(name => safeArticleTitle(name))
    }
    if (body === '' && reuseLast) {
      const fromStage = await readFile(stageMd, 'utf8').catch(() => null)
      const fromProduct = fromStage === null
        ? await readFile(join(dir, `${title}.md`), 'utf8').catch(() => null)
        : null
      body = String(fromStage ?? fromProduct ?? '').trim()
    }
    if (body === '') {
      throw new Error(reuseLast
        ? `没有可复用的正文：找不到 ${stageMd}，也没有同名产物 Markdown。请先传 markdown，或确认 title 与上次一致。`
        : 'article_pdf 需要 markdown：长文的正文（或者用 include: [已发布的标题…] 拼接）。')
    }
    if (body.length > MAX_ARTICLE_CHARS) {
      throw new Error(`长文太长（${body.length} 字符，上限 ${MAX_ARTICLE_CHARS}），请精简后只传正文。`)
    }
    await mkdir(stageDir, { recursive: true })
    await writeFile(stageMd, body.endsWith('\n') ? body : `${body}\n`, 'utf8')
    rememberTitle(sessionId, title)
    const env = { ...(typeset.env ?? {}) }
    const pageStart = Number(args !== null && typeof args === 'object' ? args.page_start : 0)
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
      await renderMarkdown(typeset.readingScript, stageMd, stagePdf, env)
    } catch (error) {
      const first = await firstTexError(`${stagePdf}.work`)
      await rm(stagePdf, { force: true }).catch(() => {})
      await rm(`${stagePdf}.work`, { recursive: true, force: true }).catch(() => {})
      const raw = error !== null && error.message !== undefined ? String(error.message) : String(error)
      // Hundreds of log lines are useless in a tool result: keep one headline,
      // then the first real TeX error when the work log has one.
      const detail = first === '' ? raw.replace(/\s+/gu, ' ').slice(0, 500) : '命令退出码非 0'
      const focus = first === '' ? '' : `；首个错误：${first}`
      const located = await locateErrorBlock(`${stagePdf}.work`)
      const where = located === null
        ? ''
        : `；出错处最近的块：第 ${located.ordinal} 块${located.title === '' ? '' : `「${located.title}」`}（doc.tex 第 ${located.line} 行）`
      throw new Error(`排版失败（${typeset.engine}）：${detail}${focus}${where}。正文已存为 ${stageMd}；按块数到出错的块改那一行，再调用 article_pdf({ title: ${JSON.stringify(title)}, reuse_last: true })，不用重发全文。`)
    }
    // 转换器的 warning 走 sidecar：Host 用 stdio:'ignore' 起 Python，stderr 拿不到。
    const converterWarnings = await readWarnings(`${stagePdf}.warn`)
    const pages = await pageCountOf(stagePdf)
    const toc = await pdfToc(stagePdf, deps)
    // 机械硬约束 + 分页顺序，和转换器的告警走同一个通道（模型已经在看 ⚠ 排版告警）。
    const warnings = [...converterWarnings, ...lintArticle(body), ...orderWarnings(toc.blocks)]
    if (dryRun) {
      await rm(stagePdf, { force: true }).catch(() => {})
      await rm(`${stagePdf}.work`, { recursive: true, force: true }).catch(() => {})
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
    try {
      await copyFile(stageMd, mdPath)
      await copyFile(stagePdf, pdfPath)
    } catch (error) {
      // Do not leave one format in the product folder when the other copy
      // failed: that is the same half-product the staging area exists to avoid.
      await rm(mdPath, { force: true }).catch(() => {})
      await rm(pdfPath, { force: true }).catch(() => {})
      await rm(stagePdf, { force: true }).catch(() => {})
      await rm(`${stagePdf}.work`, { recursive: true, force: true }).catch(() => {})
      const detail = error !== null && error.message !== undefined ? String(error.message) : String(error)
      throw new Error(`产物写入失败（${detail}）。正文仍在暂存 ${stageMd}；可修正后 reuse_last 重试。`)
    }
    await rm(stagePdf, { force: true }).catch(() => {})
    await rm(`${stagePdf}.work`, { recursive: true, force: true }).catch(() => {})
    await rm(stageMd, { force: true }).catch(() => {})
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
      name: `${title}.pdf`,
      path: pdfPath,
      engine: typeset.engine,
      chars: body.length,
      pages,
      blocks: toc.blocks,
      included,
      dryRun: false,
      warnings,
    }
  }

  const engineLabel = typeset.engine === 'typst'
    ? `Typst${typeset.typstVersion === '' ? '' : ` ${typeset.typstVersion}`}（快）`
    : 'LaTeX（xelatex，质量优先）'
  const engineNote = typeset.available === false
    ? '当前设置的引擎不可用，调用会报错并提示安装。'
    : `当前排版引擎：${engineLabel}；由 设置 → 环境 的「PDF 排版引擎」决定（改后重启 DSH 生效）。`
  const layoutNote = '版式：`article`（默认，读版：居中标题 + 小节）或 `handout`（04 习题版式：题头「书名 · 第X章 章名」+ 题头大字 + 编号节 + 页眉页码）。习题和导读默认 `handout`；习题会话即使不传 layout 也按 handout 排。'
  return {
    name: ARTICLE_TOOL_NAME,
    description: `把长文正文（Markdown）排版成本章产物区里的 PDF；Markdown 图片 \`![图注](本地绝对路径)\` 会嵌进 PDF，所以带逻辑图的文章也走这一个工具。${engineNote}${layoutNote}排版失败时正文只暂存在本章 .pdfdesk 暂存区，不会在产物区留下半成品；改完那一行后用 \`reuse_last: true\` 重排，不要重发全文。只想先验证版式/公式时用 \`dry_run: true\`。长文档写完后调用一次；对话里只留「一句范围 + 返回里的『文件：』那一行」（那一行原样贴，正斜杠和尖括号都不要改，不要自己拼路径），不要贴全文。不要手写 tex 或反复生成预览图改版式；返回里的 \`pages\` 就是实际页数，核对篇幅用它，不要为此把 PDF 渲成页面。`,
    parameters: {
      type: 'object',
      properties: {
        markdown: {
          type: 'string',
          minLength: 1,
          description: '长文的完整正文（Markdown），含标题行与公式；不要包含“以下是全文”之类的前言。失败后改稿重排可省略，改用 reuse_last。',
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
        heading: {
          type: 'string',
          maxLength: 60,
          description: '可选：handout 题头的小字（默认「书名 · 章名」），例如「第十八章 习题 解答」。大标题始终用 title，不要用 heading 顶替标题。',
        },
        reuse_last: {
          type: 'boolean',
          description: '改稿重排：不传 markdown，复用这个会话上次暂存的同名正文（也可用已发布的同名 .md）。正确用法：先 `read` 同名 `.md` → 只 `edit` 要改的那几行 → 再调一次本工具（reuse_last: true）；不要整篇重发。',
        },
        include: {
          type: 'array',
          maxItems: 20,
          items: { type: 'string' },
          description: '拼接：按标题把本章产物区里已发布的 `.md` 原样拼起来再排版（例如章笔记 = ["…第十八章 导读", "…第十八章 第一节 笔记", "…第二节 笔记", "…第三节 笔记"]）。给了 include 就不用传 markdown；顺序就是你给的顺序，工具不改写内容。',
        },
        page_start: {
          type: 'integer',
          minimum: 1,
          description: '起始页码（默认 1）。分节笔记填这一节在章节 PDF 里的首页码（如第二节填 24），页脚就接得上；拼接出来的章笔记留 1，页脚从 1 连续编。只影响页脚，不改块标题里的（p.N）。',
        },
        dry_run: {
          type: 'boolean',
          description: '只试排，不发布：编译通过后返回结果但不在产物区留下 md/pdf；适合先验证版式或公式。失败时正文仍暂存，可 reuse_last 重试。试排同样会报告排版告警（被降级的 callout 类型等）。',
        },
      },
      // 正文可以来自 markdown，也可以来自 reuse_last；具体在 execute 里校验，
      // 这样 schema 不会把“只改一行再编译”挡在调用前。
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
      render: (args, value) => [{
        type: 'text',
        text: (value.dryRun === true
          ? `试排通过（${value.engine}，${value.chars} 字符${sizeNote(value.pages)}），没有写入产物区。需要发布时再调一次；可复用上次正文（reuse_last: true）。`
          : `长文已排版：${value.name}（${value.engine}，${value.chars} 字符${sizeNote(value.pages)}）${stitchedNote(value.included)}${pageMap(value.blocks)}\n${fileLine(value)}\n把「文件：」这一行原样贴进对话（正斜杠和尖括号都不要改），再加一句范围；不要自己拼路径。`)
          + warningsNote(value.warnings),
      }],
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
