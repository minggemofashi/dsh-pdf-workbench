/**
 * Concise Chinese prompt guides for the three illustration kinds.
 *
 * Hosts can append one guide to a model prompt to get JSON that validates
 * without a second clarification round. The guides share the validator's
 * limits. Labels and rules accept short Chinese text with standard KaTeX:
 * `$…$` inline and `$$…$$` display formulas; the host validates every formula
 * with KaTeX at its field path before rendering. `title` stays plain text.
 *
 * @module math-figure/illustration/guide
 */
import { ILLUSTRATION_LIMITS, ILLUSTRATION_SCHEMA_VERSION } from './schema.js'

const COMMON = [
  '你是数学笔记插图规格生成器。只输出一个 JSON 对象：不要 Markdown 代码围栏、解释、注释或 JSON 之外的文字。',
  '标签（label）和推理依据（rule）可以写短中文，并鼓励把真正的数学式写成标准 KaTeX：行内公式用 $…$（如 "设 $f:P\\to\\mathbb{R}$"），独立公式用 $$…$$（如 "$$F(y)=\\int_a^b f(x,y)\\,dx$$"）。上下标必须用花括号（$x^{2}$、$\\int_c^{\\tilde{\\omega}}$），不要用 Unicode 字符拼凑上下标或积分限。不要把裸 TeX（没有 $ 包裹的反斜杠命令）写进文字；字面美元符号写 \\$。数学式要能被 KaTeX 解析，非法公式会按字段路径报错；始终以 trust:false 渲染，禁止 \\href、\\url、\\includegraphics、\\htmlClass、\\htmlId、\\htmlStyle、\\htmlData 等需要信任的命令，也不要写 Markdown、HTML、自定义宏或 \\begin{document}。每个标签最多 120 字，尽量简短，不要写换行；公式过长就拆成多个标签。title 用纯文本，不要放 $…$。',
  '不要编造书里没有的命题、步骤、引理、证据或笔记块号；输入没有提供块号或页码就不要写 evidence/refs。所有 id 必须以字母开头，只能包含字母、数字、下划线和连字符，且同一文档内不要重复。未知字段会被拒绝。',
  '若宿主明确指定了 id、kind、scope、book、chapter 或 address，必须原样使用宿主给出的值；下面的 JSON 只是结构示例。',
]

/**
 * Prompt guide for an `argument` document.
 * @returns {string} Chinese prompt guide.
 */
function argumentGuide() {
  const limits = ILLUSTRATION_LIMITS.argument
  const example = {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'argument',
    id: 'arg-1',
    title: '结论标题',
    scope: { level: 'card', book: 'book-id', chapter: 'c01', address: 'thm-thm-1.1' },
    target: 'goal',
    statements: [
      { id: 'g1', kind: 'given', label: '已知 $f:P\\to\\mathbb{R}$' },
      { id: 'goal', kind: 'goal', label: '目标：$$F(y)=\\int_a^b f(x,y)\\,dx$$ 连续' },
    ],
    steps: [
      { id: 's1', kind: 'infer', premises: ['g1'], conclusion: 'goal', rule: '由 $\\varepsilon$–$\\delta$ 语言' },
    ],
    layout: { rankdir: 'TB' },
  }
  return [
    ...COMMON,
    '任务：把笔记卡片中的一个主论证整理成 argument 图。',
    `顶层字段：schema="${ILLUSTRATION_SCHEMA_VERSION}"、kind="argument"、id、title、scope、target、statements、steps、layout（可省）。scope 必须是 {"level":"card","book":"…","chapter":"cNN","address":"thm-…"}，照抄来源给出的字段，不要自造。`,
    `statements：1–${limits.statements} 个，每个 {"id","kind","label"}；kind 只能是 given（已知）/ assumption（临时假设）/ claim（中间结论）/ goal（目标）。label 是短中文 + 可选 KaTeX 片段（$…$ 行内、$$…$$ 独立公式）；例如 "设 $f:P\\to\\mathbb{R}$"、"$$\\tilde{\\omega}\\in U$$"。恰好一个 goal，target 必须等于它的 id。`,
    `steps：1–${limits.steps} 个，每个 {"id","kind","premises","conclusion","rule"}；kind 可取 infer（可省，默认）、case、contradiction、discharge。premises 是 1–${limits.premisesPerStep} 个已有 statement id，多个 premises 表示一个推理超边；conclusion 是 claim 或 goal 的 id；rule 写这一小步的依据。`,
    '硬规则：只表达一个主论证；每个 claim/goal 都必须由某个 step 推出，不能有循环；不要跳过必要步骤或编造依据。case 至少两个 premises；discharge 必须用 discharges 列出被释放的 assumption；只有输入明确给出 block/页码时才写 evidence：[{"kind":"note-block","block":"blk-12"}] 或 [{"kind":"pdf-page","page":57}]。rule 也是短中文 + 可选 KaTeX 片段，不要写长段落。',
    'layout 只接受 {"rankdir":"TB"} 或 {"rankdir":"LR"}（默认 TB）；没有其他布局字段。',
    '严格按下面的 JSON 结构输出（把示例值替换成真实内容）：',
    JSON.stringify(example, null, 2),
  ].join('\n')
}

/**
 * Prompt guide for a `commutative` document.
 * @returns {string} Chinese prompt guide.
 */
function commutativeGuide() {
  const limits = ILLUSTRATION_LIMITS.commutative
  const example = {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'commutative',
    id: 'comm-1',
    title: '拉回方块',
    scope: { level: 'card', book: 'book-id', chapter: 'c01', address: 'thm-def-1.1' },
    objects: [
      { id: 'P', label: '$P=A\\times_C B$' },
      { id: 'B', label: '$B$' },
      { id: 'A', label: '$A$' },
      { id: 'C', label: '$C$' },
    ],
    morphisms: [
      { id: 'pA', source: 'P', target: 'A', label: '$p_A$' },
      { id: 'pB', source: 'P', target: 'B', label: '$p_B$' },
      { id: 'f', source: 'A', target: 'C', label: '$f$' },
      { id: 'g', source: 'B', target: 'C', label: '$g$' },
    ],
    cells: [
      {
        id: 'pb',
        kind: 'pullback',
        corners: ['P', 'B', 'A', 'C'],
        equations: [{ left: ['pA', 'f'], right: ['pB', 'g'] }],
      },
    ],
    layout: { template: 'pullback' },
  }
  return [
    ...COMMON,
    '任务：把笔记卡片中的交换图整理成 commutative 图。',
    `顶层字段：schema="${ILLUSTRATION_SCHEMA_VERSION}"、kind="commutative"、id、title、scope、objects、morphisms、cells（可省）、layout（可省）。scope 必须是 {"level":"card","book":"…","chapter":"cNN","address":"thm-…"}。morphisms 是规范字段；arrows 可作为输入别名，但不要同时写两个。`,
    `objects：1–${limits.objects} 个，每个 {"id","label","shape","at"}；label 必填，是短中文/符号 + 可选 KaTeX 片段（$…$，如 "$A\\otimes B$"、"$\\mathbb{R}^n$"）；shape 可省（plain 仅标签 / box 带圆角框）；at 可省，写成 [列,行] 的整数，范围 ±${limits.grid}。`,
    `morphisms：1–${limits.morphisms} 条，每条 {"id","source","target","label","line","head","bend"}；source/target 是 object id，v1 不支持自环；label 可省，可含 $…$ 公式（如 "$\\pi_1$"、"$\\int_c^{\\tilde{\\omega}}$"）；line 是 solid（默认）或 dashed；head 是 to（默认）/ hook（↪）/ twohead（↠）/ none；bend 是 auto（默认，平行箭头自动分开）/ left / right。`,
    'layout.template 可选 custom / square / pullback / pushout。所有 object 都写了 at 时可省略（即 custom）。template 为 square/pullback/pushout 时，若有 cells[0]，按它的 corners 顺序放到左上、右上、左下、右下；否则按 objects 的前四个顺序放。显式 at 优先，模板外的对象必须写 at。template 只负责排布，不会声明语义！',
    `cells 可选，0–${limits.cells} 个：{"id","kind","corners","equations"}；kind 是 commutes / pullback / pushout；corners 依次是 [左上,右上,左下,右下] 四个 object id。equations 可省；若写，则是 [{"left":["箭头id",…],"right":["箭头id",…]}]，两边都要能依次首尾相接且有相同起终点。只有数学上确实是拉回/推出时才写 pullback/pushout，并按“左上→右上、左上→左下、右上→右下、左下→右下”给出四条直接箭头；不要只靠模板名声称拉回。`,
    '一张图只表达一个交换图；不要写坐标像素、颜色或布局库语法。严格按下面的 JSON 结构输出（把示例值替换成真实内容）：',
    JSON.stringify(example, null, 2),
  ].join('\n')
}

/**
 * Prompt guide for a `mindmap` document.
 * @returns {string} Chinese prompt guide.
 */
function mindmapGuide() {
  const limits = ILLUSTRATION_LIMITS.mindmap
  const example = {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'mindmap',
    id: 'map-1',
    title: '章节导图',
    scope: { level: 'chapter', book: 'book-id', chapter: 'c01' },
    root: 'root',
    nodes: [
      { id: 'root', parent: null, kind: 'chapter', label: '含参积分 $I(y)=\\int_a^b f(x,y)\\,dx$' },
      { id: 'n1', parent: 'root', kind: 'concept', label: '连续性：$F(y)\\to F(y_0)$' },
      { id: 'n2', parent: 'n1', kind: 'method', label: '用一致连续性控制 $|f(x,y)-f(x,y_0)|$' },
    ],
  }
  return [
    ...COMMON,
    '任务：把一章笔记的层级整理成章节思维导图 mindmap。只画层级，不画跨分支的额外连线。',
    `顶层字段：schema="${ILLUSTRATION_SCHEMA_VERSION}"、kind="mindmap"、id、title、scope、root、nodes。scope 必须是 {"level":"chapter","book":"…","chapter":"cNN"}，没有 address。`,
    `nodes：1–${limits.nodes} 个，扁平数组；每个 {"id","parent","kind","label","refs"}。root 是根节点 id。恰好一个节点 parent 为 null，而且它必须就是 root、kind 必须是 chapter；其余节点的 parent 必须是已有节点 id。节点按 nodes 数组顺序排列，同一父节点下的兄弟也按数组中的先后顺序显示。`,
    'kind 只能是 chapter（仅根）、section、concept、definition、theorem、lemma、method、example、pitfall。最多 6 层（根算第 0 层）；不能有环或孤立节点。label 是短中文 + 可选 KaTeX 片段（$…$ 行内、$$…$$ 独立公式）；节点要短，长证明不要塞进 label。',
    'refs 可选，只在宿主明确给出本章 block id 时填写：[{"kind":"note-block","block":"blk-12"}]；没有给出就省略 refs，禁止编造 block id。不要复制笔记正文进节点。不要写 layout 或跨分支连线字段。',
    '严格按下面的 JSON 结构输出（把示例值替换成真实内容）：',
    JSON.stringify(example, null, 2),
  ].join('\n')
}

/**
 * Return the concise Chinese prompt guide for one illustration kind.
 * @param {'argument'|'commutative'|'mindmap'} kind - illustration kind.
 * @returns {string} prompt guide.
 */
export function illustrationPromptGuide(kind) {
  if (kind === 'argument') return argumentGuide()
  if (kind === 'commutative') return commutativeGuide()
  if (kind === 'mindmap') return mindmapGuide()
  throw new RangeError(`未知的插图类型：${String(kind)}（可用：argument、commutative、mindmap）`)
}
