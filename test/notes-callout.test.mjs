/**
 * 笔记 callout（导读 / 章笔记）：两个转换器必须实现同一套语义。
 *
 *   node test/notes-callout.test.mjs
 *
 * 契约见 `tools/规范/04_习题PDF格式.md` 第 10 节与
 * 《PDF阅读插件-笔记版式规范-v1-2026-12-08.md》。这里只钉住源码里的结构性事实：
 * 十种类型、分割线、书签、荧光、表格列宽、Typst 的隐藏书签标题。
 */
import { readFileSync } from 'node:fs'

const tex = readFileSync(new URL('../tools/md2tex.py', import.meta.url), 'utf8')
const typst = readFileSync(new URL('../tools/md2typst.py', import.meta.url), 'utf8')
const spec = readFileSync(new URL('../tools/规范/04_习题PDF格式.md', import.meta.url), 'utf8')

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

for (const [label, source] of [['md2tex', tex], ['md2typst', typst]]) {
  ok(`${label} parses the callout tag`, source.includes('CALLOUT_TAG_RE'))
  for (const kind of ['章首', '定义', '定理', '引理', '推论', '公式', '情景', '注意', '问题']) {
    ok(`${label} has a slot for ${kind}`, source.includes(`"${kind}":`), kind)
  }
  ok(`${label} treats 证明 / 推导 as proof blocks`, source.includes('"证明", "推导"'))
  ok(`${label} puts 例子 on the blank layer`, source.includes('CALLOUT_PLAIN = ("例子",)'))
  ok(`${label} accepts 命题 as 定理 and 例 as 例子`,
    source.includes('"命题": "定理"') && source.includes('"例": "例子"'))
  ok(`${label} adds the type prefix to the title`, source.includes('"定义": "定义："'))
}

// 分割线：只在定理 / 公式之前（第一个块除外）。
ok('md2tex draws the divider only before 定理/公式', tex.includes('in ("定理", "公式")')
  && tex.includes('callout_count > 0'))
ok('md2typst draws the divider only before 定理/公式', typst.includes('in ("定理", "公式")')
  && typst.includes('state["callouts"] > 0'))

// 相邻两个块之间没有空 `>` 行时也要分开。
ok('md2tex starts a new block on the next tag line', tex.includes('if quote and CALLOUT_TAG_RE.match(lines[i])'))
ok('md2typst splits one quote token into several blocks', typst.includes('segments.append((match, []))'))

// 荧光两种形态。
ok('md2tex has both highlight forms', tex.includes('HIGHLIGHT_RE') && tex.includes('hlblock')
  && tex.includes('\\colorbox{hl}'))
ok('md2typst has both highlight forms', typst.includes('#highlight(fill: hl)')
  && typst.includes('hl-band'))
// 按引擎特性：LaTeX 的 colorbox 不能断行，超过阈值的行内荧光改排成色带；
// Typst 的 highlight 能断行，保持行内。
ok('LaTeX re-sets a long inline highlight as a band',
  tex.includes('HIGHLIGHT_INLINE_MAX') && tex.includes('plain_text(match.group(1))'))
ok('Typst keeps long inline highlights inline',
  !typst.includes('HIGHLIGHT_INLINE_MAX') && typst.includes('#highlight(fill: hl)'))

// 读版（article）也要能排 callout：定义抽成共用常量，写文件时插到正文之前。
ok('the callout definitions are one shared constant',
  tex.includes('CALLOUT_PREAMBLE = r"""') && tex.includes('""" + CALLOUT_PREAMBLE + r"""'))
ok('the article preamble loads tcolorbox', tex.includes('\\usepackage[most]{tcolorbox}'))
ok('the article writer injects the callout definitions',
  tex.includes('CALLOUT_PREAMBLE + "\\\\begin{document}"'))

// `$$` 不再截断 callout：sanitize 必须保住 `>` 前缀（S2 真机 4.1/4.3 的定义块）。
ok('display math keeps its blockquote prefix', tex.includes('def _quote_prefix')
  && tex.includes('_quote_prefix(head)'))
ok('rebuilt display math lines carry the prefix',
  tex.includes('marker + line for line in ["$$"]'))

// 书签。
ok('md2tex bookmarks every block before its box', tex.includes('\\pdfbookmark')
  && tex.includes('\\texorpdfstring'))
ok('md2tex numbers anchors in ASCII', tex.includes('{bkmk%d}'))
const bookmarkLevel = /def bookmark_level\(kind\):([\s\S]*?)\ndef callout\(/u.exec(tex)?.[1] ?? ''
ok('md2tex gives the bookmark a level by block type',
  bookmarkLevel.includes('return 0') && bookmarkLevel.includes('return 2')
  && bookmarkLevel.includes('CALLOUT_PROOF') && bookmarkLevel.includes('CALLOUT_PLAIN')
  && tex.includes('bookmark_level(kind)'))
ok('md2typst bookmarks three levels (章首 1 / 框 2 / 留白 3)',
  typst.includes('level = 1 if kind == "章首" else (3 if kind in CALLOUT_PROOF or kind in CALLOUT_PLAIN else 2)'))
ok('md2typst keeps the bookmark heading out of the layout',
  typst.includes('#place(hide[#heading(') && typst.includes('bookmarked: true')
  && typst.includes('numbering: none'))
// 2026-12-09 真机：标题里的 `$U(-\sqrt k,\sqrt k)$` 被“空格→`\ `”改写弄成
// `\sqrt\ k`，xelatex 报 `Missing { inserted`（同一串在正文里没事）。标题里的
// 数学必须先占位、改写完再还原。
const titleText = /def title_text\(text\):([\s\S]*?)\ndef callout\(/u.exec(tex)?.[1] ?? ''
ok('md2tex stashes callout-title math before rewriting spaces',
  titleText.includes('MATH.sub(stash, text)') && !titleText.includes('inline(text).replace'))
ok('md2tex restores callout-title math after the rewrite',
  titleText.includes('rendered.replace("\\x03%d\\x03" % index, raw)'))

// 表格：最长列独占剩余宽度。
ok('md2tex gives only the longest column X', tex.includes('def table_column_spec')
  && tex.includes('"X" if index == longest else "c"'))
ok('md2tex tables are small with 1.25 row height', tex.includes('arraystretch}{1.25}')
  && tex.includes('\\\\small\\\\renewcommand'))
ok('md2typst gives only the longest column 1fr', typst.includes('def cell_plain')
  && typst.includes('"1fr" if column == longest else "auto"'))
// 2026-12-09 真机：单元格里的 `$a|b$` 被竖线切开，`_R` 掉出数学模式、编译失败。
// 两侧切分器都必须跳过数学模式里的竖线。
ok('md2tex keeps a `|` inside math in one table cell', tex.includes('def split_table_row')
  && tex.includes('in_math'))
ok('md2tex splits table rows through the math-aware helper', tex.includes('cells = split_table_row(lines[i])'))
ok('md2typst keeps a `|` inside math in one table cell', typst.includes('def split_cells')
  && typst.includes('in_math') && typst.includes('text.startswith("$$", index)'))

// 十种框的定义（LaTeX 侧）：装框的类型 + 荧光 + 留白层不再有框。
for (const env of ['boxA', 'boxB', 'boxD', 'boxE', 'boxZ', 'boxF', 'boxG', 'hlblock']) {
  ok(`HANDOUT_PREAMBLE defines ${env}`, tex.includes(`\\newtcolorbox{${env}}`), env)
}
ok('the blank layer has no box', !tex.includes('\\newtcolorbox{boxC}')
  && !tex.includes('\\newtcolorbox{prfbox}'))
ok('the blank layer keeps the 8pt rhythm', tex.includes('\\\\par\\\\vspace{8pt}'))
for (const name of ['note-box', 'chapter-box', 'formula-box', 'plain-layer', 'hl-band']) {
  ok(`Typst preamble defines ${name}`, typst.includes(`#let ${name}(`), name)
}
ok('Typst boxes reset the first-line indent',
  (typst.match(/first-line-indent: 0em/g) ?? []).length >= 4)

// 旧环境保留，习题版式不受影响。
ok('the exercise layouts are untouched', tex.includes('\\newtcolorbox{stmt}')
  && tex.includes('\\newtcolorbox{aside}') && tex.includes('\\newenvironment{prf}'))

// 04 规范里要有一节能被模型查到。
ok('04 spec documents the callouts', spec.includes('## 10 笔记 callout')
  && spec.includes('章首') && spec.includes('书签'))

// P10–P13：不许静默丢内容、编号行成段、warning 能被工具结果看到。
ok('md2tex breaks numbered lines into their own paragraph', tex.includes('NUMBERED_LINE_RE'))
ok('md2typst breaks numbered lines into their own paragraph', typst.includes('NUMBERED_LINE_RE'))
ok('md2tex warns on an unknown callout type', tex.includes('unknown callout type'))
ok('md2typst warns on an unknown callout type', typst.includes('unknown callout type'))
ok('md2tex maps circled digits to a glyph that exists', tex.includes('CIRCLED_DIGITS')
  && tex.includes('circled_digit'))
ok('both converters write a warning sidecar', tex.includes('WARN_PATH') && typst.includes('WARN_PATH'))
ok('both converters write an error sidecar on failure',
  tex.includes('ERR_PATH') && typst.includes('ERR_PATH')
  && tex.includes('write_error(error)') && typst.includes('write_error(error)'))
const article = readFileSync(new URL('../src/host/article-tool.js', import.meta.url), 'utf8')
ok('article_pdf reports the sidecar warnings', article.includes('readWarnings')
  && article.includes('warningsNote') && article.includes('.warn'))
ok('article_pdf reports the error sidecar', article.includes('readErrorSidecar')
  && article.includes('.err') && article.includes('转换器报错'))
// 证明 / 推导是陈述页的回声，缺口 / 出处是节末标记：article_pdf 的顺序 lint 也必须跳过，
// 否则合规的 4.1 / 4.3 会被自己的工具报「块顺序倒置」。
ok('article_pdf skips proof and end blocks in the order lint',
  article.includes('FOLLOW_BLOCK') && article.includes('END_BLOCK')
  && article.includes('if (END_BLOCK.test(title) || FOLLOW_BLOCK.test(title)) continue'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTES CALLOUT FAILED (${failures})`)
  process.exit(1)
}
console.log('notes callout ok')
