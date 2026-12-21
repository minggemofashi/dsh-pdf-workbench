/**
 * Regression: a qa card whose fields carry bare math renders as formulas.
 *
 *   node test/qa-card-math.test.mjs
 *
 * The reported card (卓里奇数分二 c19, thm-def-1, blk-130) was stored with
 * `answer: "…依次对应 f=O(g)（x∈X）…"` and `stuck: "…X…B…"`: no `$…$`
 * delimiters. The note projection printed those fields as Markdown, so the
 * renderer never invoked KaTeX and they read as plain text. The prompt now
 * asks for delimited fields (`answerCardPrompt`); these tests pin the
 * display-layer repair that also fixes cards already stored that way
 * (`wrapBareQaMath`), without rewriting the notebook or weakening escaping.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/qa-card-math
 */
import { answerCardPrompt } from '../src/host/answer-card.js'
import { renderMarkdownFragment } from '../src/host/html-render.js'
import { projectNoteMarkdown, wrapBareQaMath } from '../src/host/note-projection.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** The exact fields stored in c19.json blk-130 (read-only fixture, not rewritten). */
const STORED_FIELDS = Object.freeze({
  position: '定义1中 |f(x)|=α(x)|g(x)| 的实函数 α 有哪三类',
  stuck: '混淆在 X 上有界、在基 B 上最终有界和沿基为无穷小的控制范围',
  answer: '三类分别是 X 上的有界函数、基 B 上的最终有界函数、基 B 上的无穷小函数，依次对应 f=O(g)（x∈X）、f=O(g)（在 B 上）、f=o(g)（在 B 上）。',
  check: '能说出每类 α 在哪个范围受哪个界控制，并区分最终有界与趋于零。',
})

const SOURCE = {
  book: '卓里奇数分二',
  code: 'c19',
  sections: [{ id: 's-1', number: '1', title: '渐近展开式', page: 1, order: 0 }],
  theorems: [{ id: 'thm-def-1', kind: 'def', number: '1', title: '', page: 3 }],
  proofs: [],
  figures: [],
  tables: [],
}

/** The reported card: 定义 1 · 渐近记号 · 第 3 页 with the stored bare-math qa block. */
function reportedNotebook(fields = STORED_FIELDS) {
  return {
    cards: [{
      id: 'card-thm-def-1',
      address: 'thm-def-1',
      kind: 'definition',
      blocks: [
        { id: 'blk-1', type: 'guide-card', fields: { name: '渐近记号' }, text: '设 $f:X\\to Y$ 是函数。' },
        { id: 'blk-130', type: 'qa', fields },
      ],
    }],
  }
}

/** Render one projected note and return its HTML body. */
async function renderNote(notebook) {
  const markdown = projectNoteMarkdown(notebook, SOURCE)
  const page = await renderMarkdownFragment(markdown, { title: '笔记' })
  return { markdown, body: page.body }
}

/* ----------------------------------------------------- the reported card -- */
{
  const before = JSON.stringify(STORED_FIELDS)
  const { markdown, body } = await renderNote(reportedNotebook())
  ok('the card still prints the reported title: 定义 1 渐近记号 · 第 3 页',
    markdown.includes('> [!答疑] 定义 1 渐近记号 · 第 3 页\n'), markdown.slice(0, 500))
  ok('问题在哪 wraps the bare variables X and B',
    markdown.includes('> **问题在哪**：混淆在 $X$ 上有界、在基 $B$ 上最终有界和沿基为无穷小的控制范围'),
    markdown)
  ok('要点 wraps every formula of the reported sentence',
    markdown.includes('> **要点**：三类分别是 $X$ 上的有界函数、基 $B$ 上的最终有界函数、基 $B$ 上的无穷小函数，依次对应 $f=O(g)$（$x∈X$）、$f=O(g)$（在 $B$ 上）、$f=o(g)$（在 $B$ 上）。'),
    markdown)
  ok('the stored notebook fields are not rewritten by the projection',
    JSON.stringify(STORED_FIELDS) === before
    && JSON.stringify(reportedNotebook().cards[0].blocks[1].fields) === before)
  const katexCount = (body.match(/class="katex"/gu) ?? []).length
  ok('the rendered card now contains KaTeX output for the formulas',
    katexCount >= 11, { katexCount, body: body.slice(0, 900) })
  ok('no formula falls into a KaTeX error', !body.includes('katex-error'))
  ok('the reported raw sentence no longer appears as visible plain text',
    !body.includes('依次对应 f=O(g)（x∈X）'))
  ok('the two qa labels still print', body.includes('<strong>问题在哪</strong>：')
    && body.includes('<strong>要点</strong>：'))
}

/* ------------------------------------------------------ title and legacy -- */
{
  const titleFields = { question: '为什么 f=O(g) 成立？', stuck: '没看出原因', answer: '由定义直接得到。' }
  const markdown = projectNoteMarkdown(reportedNotebook(titleFields), SOURCE)
  ok('a bare formula in the qa question is wrapped in the card title',
    markdown.includes('> [!答疑] 问题：为什么 $f=O(g)$ 成立？\n'), markdown.slice(0, 400))
  const titlePage = await renderMarkdownFragment(markdown, { title: '笔记' })
  ok('the title formula reaches KaTeX with no error',
    titlePage.body.includes('class="katex"') && !titlePage.body.includes('katex-error'),
    titlePage.body.slice(0, 700))

  const legacy = { stuck: '卡在 f(x) 的极限', answer: '因为 |f(x)|≤M。' }
  const legacyMarkdown = projectNoteMarkdown(reportedNotebook(legacy), SOURCE)
  ok('a legacy qa block with only stuck/answer gets the same repair',
    legacyMarkdown.includes('**问题在哪**：卡在 $f(x)$ 的极限')
    && legacyMarkdown.includes('**要点**：因为 $|f(x)|≤M$。'), legacyMarkdown)
}

/* --------------------------------------------------------------- repair -- */
{
  const wrapped = wrapBareQaMath(STORED_FIELDS.answer)
  ok('the repair keeps all the prose and punctuation around the formulas',
    wrapped === '三类分别是 $X$ 上的有界函数、基 $B$ 上的最终有界函数、基 $B$ 上的无穷小函数，依次对应 $f=O(g)$（$x∈X$）、$f=O(g)$（在 $B$ 上）、$f=o(g)$（在 $B$ 上）。', wrapped)
  ok('the repair is idempotent', wrapBareQaMath(wrapped) === wrapped)
  ok('every repaired field is idempotent',
    Object.values(STORED_FIELDS).every(value => wrapBareQaMath(wrapBareQaMath(value)) === wrapBareQaMath(value)))
  ok('existing $…$ math is preserved while bare math beside it is still wrapped',
    wrapBareQaMath('若 $f=O(g)$ 已有定界符，x∈X 也不动。') === '若 $f=O(g)$ 已有定界符，$x∈X$ 也不动。')
  ok('an inline code span stays code while bare math outside it is wrapped',
    wrapBareQaMath('用 `x^2` 表示代码，f(x) 也不动。') === '用 `x^2` 表示代码，$f(x)$ 也不动。')
  ok('a field using LaTeX delimiters is left exactly as written',
    wrapBareQaMath('设 \\(x∈X\\) 成立。') === '设 \\(x∈X\\) 成立。'
    && wrapBareQaMath('见 \\[f(x)\\]。') === '见 \\[f(x)\\]。')
  ok('non-string and empty values pass through',
    wrapBareQaMath(null) === null && wrapBareQaMath(undefined) === undefined
    && wrapBareQaMath(7) === 7 && wrapBareQaMath('') === '')
  ok('bare TeX commands and operators become inline math',
    wrapBareQaMath('设 \\alpha \\in X，则 f(x) = \\frac{1}{2}。')
      === '设 $\\alpha \\in X$，则 $f(x) = \\frac{1}{2}$。')
  ok('Greek letters and scripts in Chinese prose are wrapped',
    wrapBareQaMath('能说出每类 α 在哪个范围受哪个界控制，且 a_n≥1。')
      === '能说出每类 $α$ 在哪个范围受哪个界控制，且 $a_n≥1$。')
  ok('line breaks, list spacing and trailing punctuation are preserved',
    wrapBareQaMath('- 列表项 α∈X\n1. 编号项 f(x)。')
      === '- 列表项 $α∈X$\n1. 编号项 $f(x)$。')
  ok('English words, URLs, dates and addresses are not turned into math',
    wrapBareQaMath('正常的中文句子，没有公式。') === '正常的中文句子，没有公式。'
    && wrapBareQaMath('见 PDF 第 3 页，A4 纸，2026-12-16，s-1.1。') === '见 PDF 第 3 页，A4 纸，2026-12-16，s-1.1。'
    && wrapBareQaMath('访问 https://example.com/a=b 即可。') === '访问 https://example.com/a=b 即可。'
    && wrapBareQaMath('英语 well-known result 不应被包起来。') === '英语 well-known result 不应被包起来。')
  ok('prose comparisons are wrapped but a lone hyphenated identifier is not',
    wrapBareQaMath('比较 x<y 和 x≤y；A⊆B。') === '比较 $x<y$ 和 $x≤y$；$A⊆B$。'
    && wrapBareQaMath('见 x-y 与 and/or。') === '见 x-y 与 and/or。')
  const asymptotic = '例6将求和与积分比较，面积积分给出主项 n ln n，较小误差并入 O(n)。例7由积分上限处被积函数的指数增长识别出端点值 x^(-n)e^x 作为比较函数。例8对 ∫_1^x e^t/t^m dt 反复分部积分，每次乘上 m，边界项依次产生 e^x/x、e^x/x^2、2e^x/x^3 等，系数为 0!,1!,2!,...，下限常数与剩余积分成为余项。'
  const asymptoticMath = wrapBareQaMath(asymptotic)
  ok('function products, caret groups and factorial lists are wrapped as real TeX',
    asymptoticMath.includes('面积积分给出主项 $n \\ln n$，较小误差并入 $O(n)$。')
    && asymptoticMath.includes('端点值 $x^{-n}e^x$ 作为比较函数')
    && asymptoticMath.includes('系数为 $0!$,$1!$,$2!$,...，'), asymptoticMath)
  ok('factorials and fullwidth exclamation become math without swallowing prose punctuation',
    wrapBareQaMath('系数为 n! 与 (n-1)!，其中 0！也成立。')
      === '系数为 $n!$ 与 $(n-1)!$，其中 $0!$也成立。'
    && wrapBareQaMath(asymptoticMath) === asymptoticMath, wrapBareQaMath('系数为 n! 与 (n-1)!，其中 0！也成立。'))
  {
    const wrappedAsymptotic = await renderMarkdownFragment(wrapBareQaMath(asymptotic), { title: '例8' })
    ok('the wrapped asymptotic summary reaches KaTeX with zero parse errors',
      wrappedAsymptotic.body.includes('class="katex"') && !wrappedAsymptotic.body.includes('katex-error')
      && !wrappedAsymptotic.body.includes('主项 n ln n')
      && !wrappedAsymptotic.body.includes('系数为 0!,1!,2!'), wrappedAsymptotic.body.slice(0, 900))
  }
  ok('Markdown emphasis around a formula keeps its markers outside the math span',
    wrapBareQaMath('强调 _x_ 与 __f(x)__。') === '强调 _$x$_ 与 __$f(x)$__。')
  {
    const wrapPage = await renderMarkdownFragment(wrapBareQaMath('强调 _x_ 与 __f(x)__。'), { title: '笔记' })
    ok('underscore emphasis around a wrapped formula renders with no KaTeX double-subscript error',
      wrapPage.body.includes('<em><span class="katex">')
      && wrapPage.body.includes('<strong><span class="katex">')
      && !wrapPage.body.includes('katex-error'), wrapPage.body)
  }
}

/* ------------------------------------------------- bare guide-card text -- */
{
  const definitionSource = {
    ...SOURCE,
    theorems: [{ id: 'thm-def-2', kind: 'def', number: '2', title: '', page: 6 }],
  }
  const definitionNotebook = {
    cards: [{
      id: 'card-thm-def-2',
      address: 'thm-def-2',
      kind: 'definition',
      blocks: [{
        id: 'blk-def-2',
        type: 'guide-card',
        text: '设 f(x) 是定义在集合 X 上的函数, B 是集合 X 中的基. 我们把在基 B 上成立的渐近公式序列',
        fields: { name: '渐近展开式' },
      }],
    }],
  }
  const markdown = projectNoteMarkdown(definitionNotebook, definitionSource)
  ok('bare variables in quoted guide-card text are wrapped, including after ASCII punctuation',
    markdown.includes('设 $f(x)$ 是定义在集合 $X$ 上的函数, $B$ 是集合 $X$ 中的基. 我们把在基 $B$ 上成立的渐近公式序列'),
    markdown)
  const rendered = await renderMarkdownFragment(markdown, { title: '定义 2' })
  ok('the quoted definition renders its letters as KaTeX with no error',
    rendered.body.includes('class="katex"') && !rendered.body.includes('katex-error')
    && !rendered.body.includes('设 f(x) 是定义在集合 X'), rendered.body.slice(0, 1000))
}

/* ------------------------------------------------------------- security -- */
{
  const attack = '<img src=x onerror=alert(1)> 与 <script>alert(1)</script>'
  const fields = { stuck: '混淆在 X 上', answer: `令 x∈X，${attack}` }
  const { markdown, body } = await renderNote(reportedNotebook(fields))
  ok('an HTML-like payload is left verbatim and never opens a real tag in the markdown',
    markdown.includes(attack) && !markdown.includes('&lt;'), markdown)
  ok('the renderer still escapes the payload; normalization never creates HTML',
    !body.includes('<img ') && !body.includes('<script>alert')
    && body.includes('&lt;img src=x onerror=alert(1)&gt;')
    && body.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), body)
  ok('the neighboring valid formula in the same field still renders',
    body.includes('class="katex"') && !body.includes('katex-error'))

  const quote = wrapBareQaMath('"><svg onload=alert(1)> α')
  ok('a quote/tag payload stays literal while the following bare Greek variable still becomes math',
    quote === '"><svg onload=alert(1)> $α$', quote)
}

/* ------------------------------------------------------- answerCardPrompt -- */
{
  const prompt = answerCardPrompt({ address: 'thm-def-1', text: STORED_FIELDS.answer }).prompt
  ok('the answer-card prompt now requires $…$ math inside the JSON fields, letters included',
    prompt.includes('fields 里的公式和字母也用 $…$ 包住。'), prompt)
  ok('the answer-card prompt still carries its original envelope and field contract',
    prompt.includes('pdfdesk-card') && prompt.includes('question / stuck / answer')
    && prompt.includes('不要 position / check') && prompt.includes('只用一个 qa 块'), prompt)
}

/* ------------------------------------------------------------------ end -- */
console.log('')
console.log(`${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
