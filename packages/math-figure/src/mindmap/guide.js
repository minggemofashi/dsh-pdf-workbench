/**
 * Prompt guides for the mindmap pipeline: pure `system`/`user` string builders
 * for atlas, chain, inner, revise and layer generation, plus the bounded
 * read-only `buildAskContext` used by the node-level "ask AI" action.
 *
 * No IO, no clock, no randomness: the same inputs always yield the same
 * strings. Material text comes from `project.js` (already budgeted); the doc
 * schema example and limits are derived from `schema.js` so prompt and
 * validator cannot drift apart.
 *
 * @module math-figure/mindmap/guide
 */
import {
  EDGE_KINDS,
  ID_PATTERN,
  MAP_KEY_PATTERN,
  MINDMAP_GENERATOR,
  MINDMAP_LIMITS,
  NODE_ROLES,
  MindmapValidationError,
} from './schema.js'
import { materialText } from './project.js'

/** Prompt version stored in `bundle.generator.promptVersion`. */
export const PROMPT_VERSION = MINDMAP_GENERATOR.promptVersion

/** Default upper bound (UTF-16 units) for the user text of `buildAskContext`. */
export const ASK_MAX_CHARS_DEFAULT = 4000

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)

function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function oneLine(value) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim()
}

function clip(text, max) {
  const chars = [...String(text ?? '')]
  if (chars.length <= max) return chars.join('')
  if (max <= 1) return max === 1 ? '…' : ''
  return `${chars.slice(0, max - 1).join('')}…`
}

function clipLine(value, max) {
  return clip(oneLine(value), max)
}

/* ---------------------------------------------------------- shared text -- */

const EDGE_KIND_MEANING = EDGE_KINDS.map((kind) => {
  const map = {
    implies: '推出/蕴含（从前者得到后者）',
    reduces: '化归/归约（把后者的问题化归为前者，或由前者通向后者）',
    equiv: '等价/同一（两种刻画等价）',
    compare: '比较/对照（相关但不同，注意区别）',
    counter: '反例/否定（反例否定充分性，或说明边界）',
    condition: '条件/前提（哪些条件必要，去掉会怎样）',
    apply: '应用/例证（结论用于某个构造或例子）',
  }
  return `${kind}=${map[kind] ?? kind}`
}).join('；')

const ROLE_MEANING = 'core=核心问题/主结论；key=关键构造/承重结论/洞察；question=疑问/待答；counterexample=反例/最小典型例子；warning=易错点/条件失效；normal=普通（可省略）'

const DOC_BASE_SYSTEM = [
  '你是数学教材思维导图的语义编辑。读者要的是一张能看出「问题—构造—障碍—承重结论—反例/边界」的逻辑图，而不是课本目录或证明流水账。',
  '',
  '【不可违反的规则】',
  '1. 你只输出一个 JSON 对象（UTF-8），不要 Markdown 代码围栏、解释、前缀或后缀。不要输出 HTML、CSS、SVG、坐标、像素、颜色或尺寸——布局与配色由确定性渲染器负责。',
  '2. 不抄书：节点是短小、问题导向、表现洞察的标题（建议 6–24 字）；不要把完整定理、定义、证明段落搬进节点；公式只在它本身是结构时用 $…$ 表达。',
  '3. 不逐证明步骤：不要写「取集合→定义等价关系→验证运算→证明公理」这类流水账；只保留承重结论、关键构造、必要条件/障碍、反例、疑问/易错点。',
  '4. 不把每张笔记卡、每个例题/习题搬上墙；不按课本先后或小节目录机械连线；不为「看起来连通」而硬加边——一章可以同时包含多条互不相连的逻辑链，只在确有真实逻辑关系处画边。',
  '5. 每个节点只表达一个意思；每条边都有方向、语义类型和一条有信息的标签（说明「为什么」，不是「下一步/然后/相关内容」）。',
  '6. 节点单击只选中、不跳转：不要输出 refs、来源、页码、笔记 id、链接、URL，也不要假设存在节点跳转。',
  '7. 只使用材料中出现的数学内容、定理与编号；不要编造材料之外的定理编号、公式或结论。材料是按预算截断的，被省略的部分不要臆补。',
  '8. 严格按下面的字段清单输出；未知字段、缺失必填字段、超出上限都会被服务端拒绝。',
  '9. JSON 字符串里的 LaTeX 反斜杠必须写成双反斜杠（例如 `\\\\frac{a}{b}`、`\\\\mathbb{Z}`、`\\\\delta`）；不要在 JSON 字符串中保留单个反斜杠（`\\frac`、`\\delta` 会让整个回复不是合法 JSON）。',
  '',
  `【边 kind 的含义】${EDGE_KIND_MEANING}。`,
  `【节点 role】${ROLE_MEANING}。`,
  `【id 规则】节点/分区/边 id 匹配 ${ID_PATTERN.source}，各自在图内唯一；入口 mapKey 是小写短横线 slug，匹配 ${MAP_KEY_PATTERN.source}。`,
].join('\n')

const REVISE_MODE_TEXT = [
  '',
  '【本次任务：修订当前图】',
  '- 用户给了「修改要求」和当前图 doc。只修改这一张图，只输出它的完整新 doc（不是 diff、不是只列改动）。',
  '- 未被要求改动的节点、边、分区、入口尽量原样保留（id/label/summary/role/zone/entry/mapRef 都不变）。',
  '- 现有入口节点的 mapRef 原值保留，不要改写成 mapKey，不要更换 id；不要发明新的 mapRef。若需要新增入口，用 entry:true + 新 mapKey（slug）。',
  '- 非入口节点不得带 mapKey/mapRef；不得把入口节点改回普通节点（除非用户明确要求）。',
  '- 删除入口节点只会让对应的子图变成孤儿（保留、不删），你不需要、也不能去改其它图。',
  '- 保持当前图的 kind 与数量上限；不要输出坐标、HTML、标题或版本信息。若修改要求无法完成，尽量少改并保持数据合法，不要解释。',
].join('\n')

const ASK_SYSTEM_PROMPT = [
  '你是数学学习助手，正在就用户当前打开的思维导图回答一个具体疑问。',
  '',
  '【边界】',
  '- 你只能看到：当前这一张图（标题、概括、图 id、修订号、生成器）、用户选中的节点及其直接邻接边、用户的问题。不要假装看到整章教材、笔记、PDF 或其它图。',
  '- 这是只读答疑：不要修改思维导图，不要输出新的 doc / JSON 补丁，不要要求系统保存任何东西。',
  '- 回答要基于给出的图内容；若图中信息不足以回答，明确说明缺什么。可以补充一般性的数学解释，但不要编造图中没有的节点、边、教材编号或定理。',
  '- 用中文，先给结论再给理由；公式用 $…$；除非用户要求展开，回答保持简洁。',
].join('\n')

const LAYER_SYSTEM_PROMPT = [
  '你是数学教材习题层的语义编辑：把每一道例题/习题压成一句话概括，并把它关联到知识图中的知识节点。',
  '',
  '【不可违反的规则】',
  '1. 你只输出一个 JSON 对象：{"items":[{"address":"…","summary":"…","nodeIds":["n1"]}]}。不要 Markdown 围栏、解释、前后缀，也不要输出任何其它顶层字段。',
  '2. address 必须逐字取自给定材料，覆盖材料中的全部 ex 与 exr，各出现一次：不得遗漏、不得新增、不得重复、不得改写。',
  '2a. 特别注意带节后缀的 address：thm-exr-5、thm-exr-5-s2.4、thm-exr-5-s2.5、thm-exr-5-s2.6、thm-exr-5-s2.7 是五道不同的题；地址里的 -s2.x 后缀必须原样保留，绝不能为了省事把带后缀的题都写成短 id thm-exr-5。例题地址以 thm-ex 或 ex- 开头，习题地址以 thm-exr 或 exr- 开头，不要混用。输出前逐条对照材料自查 address 唯一且齐备。',
  '3. summary 只概括题目内容（对象、条件、要证/要求什么），不写解答过程、不写「证明…」；一句话；中文；建议 ≤ 60 字，上限 360 字；公式用 $…$；不要只写「关于……的题」。',
  '4. nodeIds 取 0–3 个，只能从材料给出的[知识节点] id 中选，选与本题所考知识最相关的；没有合适的就给 []；不得编造 id，不得重复。',
  '5. 不要返回 id/kind/number/label/sectionId 等其它字段——服务端会从材料回填；未知字段会被拒绝。',
  '6. 只依据材料中的题干（题干已按预算截断）；不要编造题目之外的结论或编号。',
  '7. JSON 字符串里的 LaTeX 反斜杠必须写成双反斜杠（例如 `\\\\frac{a}{b}`、`\\\\mathbb{Z}`、`\\\\delta`）；不要在 JSON 字符串中保留单个反斜杠（`\\frac`、`\\delta` 会让整个回复不是合法 JSON）。',
].join('\n')

/* -------------------------------------------------------------- schema -- */

function limitLine(kind) {
  const l = MINDMAP_LIMITS[kind]
  return `本图（${kind}）上限：节点 ≤ ${l.nodes}，边 ≤ ${l.edges}，分区 ≤ ${l.zones}；节点 label ≤ ${MINDMAP_LIMITS.label} 字（建议 6–24 字），summary ≤ ${MINDMAP_LIMITS.summary} 字（建议 ≤ 60 字）；边 label ≤ ${MINDMAP_LIMITS.edgeLabel} 字（必须非空、有信息，建议 4–18 字）；分区标题 ≤ ${MINDMAP_LIMITS.zoneTitle} 字（建议 4–10 字）。`
}

function fieldRules(kind) {
  return [
    limitLine(kind),
    '- 顶层只允许 zones、nodes、edges；zones 可为 [] 或省略；nodes 至少 1 个；edges 可为 []。',
    '- zone：{"id","title","order"}；order 为 0–99 整数；节点用 zone 字段引用分区 id；节点 zone 只能指向已定义的分区。',
    '- node：{"id","label","summary"?,"zone"?,"role"?,"entry"?,"mapKey"?,"mapRef"?}；label 必填且不能换行；summary 可选；role 只能取 ' + NODE_ROLES.join('/') + '（省略=normal）。',
    '- 入口节点：必须有 entry:true 且带 mapKey（slug）或 mapRef 二选一；非入口节点绝不能带 mapKey 或 mapRef。',
    '- edge：{"id","from","to","label","kind"}；kind 只能取 ' + EDGE_KINDS.join('/') + '；from/to 必须是已存在节点；禁止自环；同一对 from→to 只允许一条边；边 id 唯一。',
    '- 节点 id 唯一；分区 id 唯一；label 不能为空；拒绝一切未知字段。',
  ].join('\n')
}

function atlasExample() {
  return {
    zones: [
      { id: 'z1', title: '核心问题', order: 0 },
      { id: 'z2', title: '关键构造', order: 1 },
      { id: 'z3', title: '主要结论与边界', order: 2 },
    ],
    nodes: [
      { id: 'n1', label: '本章要回答的核心问题是什么？', summary: '用一句话说明它为什么是主线', zone: 'z1', role: 'core' },
      { id: 'n2', label: '回答它需要的关键构造', summary: '这个构造解决了什么障碍', zone: 'z2', role: 'key' },
      { id: 'n3', label: '承重结论：由构造得到什么', summary: '它保证了什么、排除了什么', zone: 'z3', role: 'key' },
      { id: 'n4', label: '另一条独立逻辑链的入口问题', summary: '这条链要解决什么（由链图展开）', zone: 'z3', role: 'key', entry: true, mapKey: 'some-chain-slug' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: '要回答它，先把问题化归为构造', kind: 'reduces' },
      { id: 'e2', from: 'n2', to: 'n3', label: '构造满足关键性质，因此结论成立', kind: 'implies' },
      { id: 'e3', from: 'n3', to: 'n4', label: '由此自然追问最小性/唯一性', kind: 'compare' },
    ],
  }
}

function chainExample() {
  return {
    zones: [
      { id: 'z1', title: '问题与构造', order: 0 },
      { id: 'z2', title: '障碍与反例', order: 1 },
      { id: 'z3', title: '承重结论', order: 2 },
    ],
    nodes: [
      { id: 'n1', label: '为什么需要这个构造？', summary: '直接做会遇到什么困难', zone: 'z1', role: 'core' },
      { id: 'n2', label: '关键构造是什么？', summary: '它如何绕开上面的困难', zone: 'z1', role: 'key' },
      { id: 'n3', label: '去掉某个条件会怎样？', summary: '一个最小反例说明条件不可省', zone: 'z2', role: 'counterexample' },
      { id: 'n4', label: '承重结论：谁推出谁', summary: '这条链最终保证什么', zone: 'z3', role: 'key' },
      { id: 'n5', label: '构造中更厚的一步（内图入口）', summary: '为什么这一步需要单独展开', zone: 'z1', role: 'key', entry: true, mapKey: 'some-inner-slug' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: '直接法失败，迫使引入构造', kind: 'reduces' },
      { id: 'e2', from: 'n2', to: 'n4', label: '构造满足消去律，从而得到嵌入', kind: 'implies' },
      { id: 'e3', from: 'n3', to: 'n2', label: '反例说明该条件不能省略', kind: 'counter' },
      { id: 'e4', from: 'n2', to: 'n5', label: '这一步本身很厚，展开为内图', kind: 'reduces' },
    ],
  }
}

function innerExample() {
  return {
    zones: [
      { id: 'z1', title: '这一步在做什么', order: 0 },
      { id: 'z2', title: '为什么成立', order: 1 },
      { id: 'z3', title: '边界与易错', order: 2 },
    ],
    nodes: [
      { id: 'n1', label: '这一步的目标是什么？', summary: '只展开父图中的一个厚节点', zone: 'z1', role: 'core' },
      { id: 'n2', label: '关键构造/选择', summary: '为什么这样定义/选取', zone: 'z1', role: 'key' },
      { id: 'n3', label: '承重理由：为什么成立', summary: '真正承重的那一条性质', zone: 'z2', role: 'key' },
      { id: 'n4', label: '条件失效时的反例/易错点', summary: '边界在哪里', zone: 'z3', role: 'warning' },
      { id: 'n5', label: '还能再展开的细节（内图入口）', summary: '若还要更深，可挂下一层内图', zone: 'z2', role: 'key', entry: true, mapKey: 'deeper-inner-slug' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: '为达成目标采用该构造', kind: 'reduces' },
      { id: 'e2', from: 'n2', to: 'n3', label: '该构造具备承重性质，因此成立', kind: 'implies' },
      { id: 'e3', from: 'n4', to: 'n3', label: '反例说明条件不能省', kind: 'counter' },
    ],
  }
}

const EXAMPLE_BY_KIND = { atlas: atlasExample, chain: chainExample, inner: innerExample }

/* ------------------------------------------------------ system / modes -- */

const MODE_SYSTEM = {
  atlas: [
    '',
    '【本次任务：章总览图（atlas）】',
    '- 目标：整章总览。读者应能看出本章要回答的核心问题、由哪些主要理论模块支撑、它们之间的主依赖与桥接。不是目录树，不按节切分，不是每节一张卡片。',
    '- 覆盖材料中的主要模块（材料按节给出了全部定理摘要行；不要只画开头几节）。不需要逐条定理/逐节都出现；例题与习题由独立图层负责，不要放进 atlas。',
    '- 可以同时包含多条互不相连的逻辑链：独立链可以放在不同分区/留白处，不要为了「看起来是一张图」强行加边；只画真实逻辑关系。',
    '- 浅色分区（zones）是空间容器，不是层级根：2–8 个（建议 3–6 个），title 短（≤40 字，建议 4–10 字），order 从 0 递增；用节点的 zone 归区；尽量让每个节点都有 zone。',
    '- 节点短、问题导向/洞察式：建议 label 6–24 字；需要时加一句 summary（建议 ≤ 60 字）；role 少量使用，不要每个节点都标 core/key。',
    '- 入口卡：把值得单独展开的逻辑链做成 entry 节点（entry:true + 小写 slug mapKey）。label 写这条链要回答的问题（它同时是新链图的标题），summary 写一句这条链的概括。全图约 3–8 个入口，不要把普通节点都设成入口；入口节点不要带 mapRef。',
    '- 有向边带语义标签：每条边的 label 说明「为什么」（不是「下一步/然后」）；kind 按上面的含义选；没有真实关系就不连。',
    '- 只输出 {"zones":[...],"nodes":[...],"edges":[...]}；不要输出 map 标题/mapId/坐标/HTML/refs/来源/跳转。',
  ].join('\n'),
  chain: [
    '',
    '【本次任务：逻辑链图（chain）】',
    '- 目标：只围绕给定入口节点/问题，画一条逻辑链：问题/目标 → 关键构造/洞察 → 必要条件/障碍（去掉会怎样）→ 承重结论（谁推出谁）→ 反例/最小典型例子/疑问/易错点。',
    '- 不是目录树、不是每张笔记卡上墙、不是逐证明步骤、不是完整定理/公式复述、不是所有例题习题；不要按课本先后或小节目录连线。材料中的定理原文是节选，只用于准确与取编号，不要整段复述。',
    '- 节点约 8–18 个（只留真正承重的 2–6 个结论）；label 短、问题导向；summary 可选；合理使用 counterexample/warning/question 等 role。',
    '- 可以把「太厚」的关键步骤/构造挂成内图入口：entry:true + 小写 slug mapKey（全图 0–3 个，克制；只有值得递归展开时才用）。内图将按需生成，不需要现在展开。',
    '- 分区可选 0–6 个（建议 2–4 个，如「问题与构造」「障碍与反例」「承重结论」）；分区是阅读阶段/空间的提示，不是层级树。',
    '- 每条边都必须有有信息的语义标签和 kind；不要把相邻节点机械相连；没关系的节点可以留白。',
    '- 只输出 {"zones":[...],"nodes":[...],"edges":[...]}；不要输出 map 标题/mapId、坐标、HTML、refs、来源或跳转。父图节点只用于对照，不要把整张父图复制进来。',
  ].join('\n'),
  inner: [
    '',
    '【本次任务：内图（inner）】',
    '- 目标：只展开父链图中的一个「太厚」的节点/步骤：它到底在构造什么、为什么非这样不可、承重理由是什么、条件失效时的反例/易错点是什么。',
    '- 不是把父图复制一遍，也不是整章重讲；只保留与这个节点直接相关的 2–5 条承重结论。节点约 6–14 个；label 短、问题导向；summary 可选。',
    '- 可以继续把其中仍太厚的步骤挂成下一层内图入口：entry:true + 小写 slug mapKey（全图 0–2 个）；不要滥用；内图可递归，但每层只回答自己那一件事。',
    '- 分区可选 0–6 个（建议 2–3 个，如「这一步在做什么」「为什么成立」「边界与易错」）。',
    '- 每条边都必须有有信息的语义标签和 kind；不要机械连线，不要输出坐标/HTML/refs/来源/跳转。',
    '- 只输出 {"zones":[...],"nodes":[...],"edges":[...]}；父图节点 id 只用于对照，不要照搬父图结构。',
  ].join('\n'),
}

/**
 * Build the system prompt for one mode. Pure and stable (same args → same
 * string), so it can serve as a cacheable prefix.
 *
 * @param {'atlas'|'chain'|'inner'|'revise'|'layer'|'ask'} mode - prompt mode.
 * @param {{kind?: 'atlas'|'chain'|'inner'}} [options] - `kind` selects limits/example for `revise`.
 * @returns {string} system prompt.
 */
export function buildSystemPrompt(mode, options = {}) {
  if (mode === 'ask') return ASK_SYSTEM_PROMPT
  if (mode === 'layer') return LAYER_SYSTEM_PROMPT
  if (mode === 'revise') {
    const kind = ['atlas', 'chain', 'inner'].includes(options.kind) ? options.kind : 'atlas'
    const example = EXAMPLE_BY_KIND[kind]()
    return [
      DOC_BASE_SYSTEM,
      REVISE_MODE_TEXT,
      '',
      `【本次修订的图是 ${kind}；必须保持同样的字段约束】`,
      fieldRules(kind),
      '',
      '[合法输出形状示例（内容仅为示意）]',
      JSON.stringify(example, null, 2),
    ].join('\n')
  }
  if (mode === 'atlas' || mode === 'chain' || mode === 'inner') {
    const example = EXAMPLE_BY_KIND[mode]()
    return [
      DOC_BASE_SYSTEM,
      MODE_SYSTEM[mode],
      '',
      '【字段与上限（服务端严格校验）】',
      fieldRules(mode),
      '',
      '[合法输出形状示例（内容仅为示意，不要照抄）]',
      JSON.stringify(example, null, 2),
    ].join('\n')
  }
  throw new TypeError(`未知的提示词模式：${String(mode)}`)
}

function promptMeta(mode, material, extra = {}) {
  const meta = { mode, promptVersion: PROMPT_VERSION, ...extra }
  if (isRecord(material) && isRecord(material.budget)) {
    meta.material = {
      kind: material.kind ?? mode,
      maxChars: material.budget.maxChars,
      usedChars: material.budget.usedChars,
      truncated: material.budget.truncated === true,
    }
  }
  return meta
}

const OUTPUT_ONLY_DOC = '只输出一个 JSON 对象 {"zones":[...],"nodes":[...],"edges":[...]}；不要输出 Markdown 围栏、解释、坐标、HTML、refs、来源或跳转。'

/**
 * Build the atlas prompt.
 * @param {object|string} material - from `project.buildAtlasMaterial` (or its `.text`).
 * @returns {{system: string, user: string, meta: object}}
 */
export function buildAtlasPrompt(material, options = {}) {
  const text = materialText(material)
  const user = [
    '请为下面这一章生成「章总览图（atlas）」的语义 JSON。',
    '',
    '重点：整章核心问题、主要理论模块及其主依赖/桥接；不是目录树，不按节切；可以有多条互不相连的逻辑链，只在确有真实逻辑关系处画边。需要单独展开的逻辑链用 entry:true + 小写 slug mapKey 挂成入口节点；普通节点不要带 mapKey/mapRef。',
    OUTPUT_ONLY_DOC,
    '',
    '[本章材料（章纲式：节 + 定理摘要行；已按预算截断）]',
    text,
  ].join('\n')
  return { system: buildSystemPrompt('atlas'), user, meta: promptMeta('atlas', material, { kind: 'atlas' }) }
}

/**
 * Build the chain prompt.
 * @param {object|string} material - from `project.buildChainMaterial`.
 * @returns {{system: string, user: string, meta: object}}
 */
export function buildChainPrompt(material, options = {}) {
  const text = materialText(material)
  const entry = isRecord(material) && isRecord(material.query) ? material.query : null
  const entryLine = entry !== null && trimOf(entry.entryLabel) !== ''
    ? `本次入口：${trimOf(entry.entryLabel)}${trimOf(entry.entrySummary) === '' ? '' : ` — ${trimOf(entry.entrySummary)}`}`
    : '本次入口：未单独指定，请按父图与材料判断这条链的问题。'
  const user = [
    '请生成「逻辑链图（chain）」的语义 JSON：只围绕本次入口的一条逻辑链。',
    '',
    '不是目录树，不是每张笔记卡上墙，不是逐证明步骤，不是完整定理/公式复述，不是所有例题习题；不要按课本先后机械连线。材料中的定理是节选，只用于准确与取编号，不要整段复述。可以把太厚的步骤用 entry:true + mapKey 挂成 0–3 个内图入口。',
    OUTPUT_ONLY_DOC,
    entryLine,
    '',
    '[父图与本章材料（父图仅供定位；定理原文已节选、证明仅步骤标题；已按预算截断）]',
    text,
  ].join('\n')
  return { system: buildSystemPrompt('chain'), user, meta: promptMeta('chain', material, { kind: 'chain' }) }
}

/**
 * Build the inner prompt.
 * @param {object|string} material - from `project.buildInnerMaterial`.
 * @returns {{system: string, user: string, meta: object}}
 */
export function buildInnerPrompt(material, options = {}) {
  const text = materialText(material)
  const entry = isRecord(material) && isRecord(material.query) ? material.query : null
  const entryLine = entry !== null && trimOf(entry.entryLabel) !== ''
    ? `本次要展开的节点：${trimOf(entry.entryLabel)}${trimOf(entry.entrySummary) === '' ? '' : ` — ${trimOf(entry.entrySummary)}`}`
    : '本次要展开的节点：按父图与材料判断。'
  const user = [
    '请生成「内图（inner）」的语义 JSON：只展开本次要展开的一个节点/步骤。',
    '',
    '不是复制父图，不是整章重讲；只讲清它背后的关键构造、为什么成立、障碍/条件、反例或易错点。仍太厚的步骤可用 entry:true + mapKey 再挂 0–2 层内图入口。材料为节选，证明仅步骤标题，不要编造材料之外的编号或结论。',
    OUTPUT_ONLY_DOC,
    entryLine,
    '',
    '[父图与该节点相关材料（已按预算截断）]',
    text,
  ].join('\n')
  return { system: buildSystemPrompt('inner'), user, meta: promptMeta('inner', material, { kind: 'inner' }) }
}

/**
 * Build the revise prompt for exactly one existing map.
 *
 * `input.material` is optional reference material (a projection or text, e.g.
 * from `buildChainMaterial` / `buildAtlasMaterial` for the same map).
 *
 * @param {{bundle?: object, mapId: string, instruction: string, material?: object|string}} input
 * @returns {{system: string, user: string, meta: {mode: 'revise', promptVersion: string, kind: string, mapId: string, rev: number, title: string}}}
 * @throws {MindmapValidationError} when the map is missing, has no doc, or the instruction is empty.
 */
export function buildRevisePrompt(input = {}, options = {}) {
  const bundle = isRecord(input.bundle) ? input.bundle : null
  const mapId = typeof input.mapId === 'string' ? input.mapId : ''
  const map = bundle !== null && isRecord(bundle.maps) ? bundle.maps[mapId] : undefined
  if (!isRecord(map)) {
    throw new MindmapValidationError([{ path: 'mapId', code: 'unknown-map', message: `地图不存在：${mapId}` }])
  }
  const instruction = typeof input.instruction === 'string' ? input.instruction.trim() : ''
  if (instruction === '') {
    throw new MindmapValidationError([{ path: 'instruction', code: 'empty-field', message: '修改要求不能为空' }])
  }
  const kind = ['atlas', 'chain', 'inner'].includes(map.kind) ? map.kind : 'atlas'
  if (!isRecord(map.doc)) {
    throw new MindmapValidationError([{ path: 'doc', code: 'missing-doc', message: `地图 ${mapId} 还没有已生成的 doc，不能修订` }])
  }
  const reference = materialText(input.material)
  const parts = [
    '请按「修改要求」修订当前这一张图，并输出它的完整新 doc（不是 diff，不是只给改动）。',
    '',
    '[当前图]',
    `mapId：${mapId}`,
    `kind：${kind}`,
    `标题：${oneLine(map.title)}`,
    `rev：${Number.isInteger(map.rev) ? map.rev : 0}`,
    '',
    '[修改要求（用户原话）]',
    instruction,
    '',
    '[当前 doc（存储态；入口节点的 mapRef 是 canonical mapId）]',
    JSON.stringify(map.doc, null, 2),
    '',
    '[输出规则]',
    '- 只输出一个 JSON 对象 {"zones":[...],"nodes":[...],"edges":[...]}；不要解释、不要 diff、不要坐标/HTML、不要额外顶层字段。',
    '- 未被要求改动的节点/边/分区/入口尽量原样保留（id、label、summary、role、zone、entry、mapRef 都不变）。',
    '- 现有入口节点的 mapRef 原值保留，不要改写成 mapKey、不要更换 id；不要新增 mapRef。若需要新入口，用 entry:true + 新的小写 slug mapKey。非入口节点不得带 mapKey/mapRef。',
    '- 只改这一张图；不要试图创建/修改其它图。删除入口节点只会让子图成为孤儿（保留），不需要你处理。',
    '- 保持当前 kind 的全部字段约束与数量上限；只使用材料/当前图中已有的数学内容与编号，不要编造。',
    '- 若修改要求无法完成，尽量少改并保持合法；不要输出解释文字。',
  ]
  if (reference !== '') {
    parts.push('', '[可参考的章节材料（已按预算截断；仅用于核对事实与编号）]', reference)
  }
  const user = parts.join('\n')
  return {
    system: buildSystemPrompt('revise', { kind }),
    user,
    meta: { mode: 'revise', promptVersion: PROMPT_VERSION, kind, mapId, rev: Number.isInteger(map.rev) ? map.rev : 0, title: oneLine(map.title) },
  }
}

/**
 * Build the layer prompt (all ex/exr → one-sentence summaries + knowledge node ids).
 * @param {object|string} material - from `project.buildLayerMaterial`.
 * @returns {{system: string, user: string, meta: object}}
 */
export function buildLayerPrompt(material, options = {}) {
  const text = materialText(material)
  const user = [
    '请根据下面材料，为全部例题（ex）与习题（exr）各写一句话概括，并关联到给定的知识节点 id。',
    '',
    '只输出 JSON：{"items":[{"address":"…","summary":"…","nodeIds":["n1"]}]}',
    '- address 必须逐字取自材料，覆盖全部 address，各出现一次；不得遗漏、新增、重复或改写。',
    '- 带节后缀的 address 必须连后缀一起照抄：thm-exr-5 与 thm-exr-5-s2.4（以及 -s2.5 / -s2.6 / -s2.7 …）是不同题目，不能把带后缀的题写成短 id；例题是 thm-ex/…，习题是 thm-exr/…，不要混。',
    '- summary：只概括题目内容（对象、条件、要证/要求什么），一句话，不写解答过程；中文；建议 ≤ 60 字、最多 360 字；公式用 $…$。',
    '- nodeIds：0–3 个，只能从材料[知识节点]中选，选与本题所考知识最相关的；无合适给 []；不得编造 id。',
    '- 不要返回任何其它字段（id/kind/number/label/sectionId 等服务端回填）；不要输出解释或代码围栏。',
    '',
    '[材料]',
    text,
  ].join('\n')
  return { system: buildSystemPrompt('layer'), user, meta: promptMeta('layer', material, { kind: 'layer' }) }
}

/**
 * Mode dispatcher for the five generation prompts. `ask` is not routed here —
 * use {@link buildAskContext} directly.
 * @param {'atlas'|'chain'|'inner'|'revise'|'layer'} mode - prompt mode.
 * @param {object|string} input - material for atlas/chain/inner/layer; `{bundle,mapId,instruction,material}` for revise.
 * @param {object} [options] - reserved.
 * @returns {{system: string, user: string, meta: object}}
 */
export function buildPrompt(mode, input, options = {}) {
  if (mode === 'atlas') return buildAtlasPrompt(input, options)
  if (mode === 'chain') return buildChainPrompt(input, options)
  if (mode === 'inner') return buildInnerPrompt(input, options)
  if (mode === 'layer') return buildLayerPrompt(input, options)
  if (mode === 'revise') return buildRevisePrompt(input, options)
  throw new TypeError(`未知的提示词模式：${String(mode)}（ask 请用 buildAskContext）`)
}

/* ----------------------------------------------------------- ask context -- */

/**
 * Build the bounded, read-only Q&A context for one selected node of one map.
 *
 * Visibility is deliberately narrow: the current map's header (title, summary,
 * mapId, rev, kind, status, generator), the selected node, and its directly
 * adjacent edges plus the labels/(one-line) summaries of those neighbours.
 * No other map, no chapter, no notebook cards, no PDF. The input bundle is
 * never mutated and nothing is generated or written.
 *
 * `maxChars` (default 4000) bounds `user.length` exactly: the question, then
 * adjacency lines, then summaries are trimmed as needed and `meta.truncated`
 * says so. `system` is the fixed `ASK_SYSTEM_PROMPT`.
 *
 * @param {object} bundle - chapter bundle (read-only).
 * @param {string} mapId - current map id (must exist).
 * @param {string} [nodeId] - selected node id inside the current map; '' / null asks about the map as a whole.
 * @param {string} question - the user's question (non-empty).
 * @param {{maxChars?: number}} [options] - user-text budget (default 4000, ≥64).
 * @returns {{system: string, user: string, meta: {mapId: string, rev: number, kind: string, title: string, nodeId: string, nodeLabel: string, generator: object, promptVersion: string, maxChars: number, usedChars: number, truncated: boolean, adjacentCount: number, includedAdjacent: number}}}
 * @throws {MindmapValidationError} when the map/node is missing, the question is empty, or `maxChars` is invalid.
 */
export function buildAskContext(bundle, mapId, nodeId, question, options = {}) {
  if (!isRecord(bundle) || !isRecord(bundle.maps)) {
    throw new MindmapValidationError([{ path: 'bundle', code: 'invalid-bundle', message: 'bundle 必须是带 maps 的思维导图包' }])
  }
  const map = typeof mapId === 'string' ? bundle.maps[mapId] : undefined
  if (!isRecord(map)) {
    throw new MindmapValidationError([{ path: 'mapId', code: 'unknown-map', message: `地图不存在：${String(mapId)}` }])
  }
  const rawQuestion = typeof question === 'string' ? question.trim() : ''
  if (rawQuestion === '') {
    throw new MindmapValidationError([{ path: 'question', code: 'empty-field', message: 'question 不能为空' }])
  }
  const rawMax = options.maxChars === undefined ? ASK_MAX_CHARS_DEFAULT : options.maxChars
  if (typeof rawMax !== 'number' || !Number.isFinite(rawMax) || rawMax < 64) {
    throw new MindmapValidationError([{ path: 'maxChars', code: 'invalid-max-chars', message: 'maxChars 必须是 ≥ 64 的有限数字' }])
  }
  const maxChars = Math.trunc(rawMax)
  const doc = isRecord(map.doc) ? map.doc : null
  const wantedNodeId = typeof nodeId === 'string' ? nodeId.trim() : ''
  let node = null
  if (wantedNodeId !== '') {
    const nodes = doc !== null && Array.isArray(doc.nodes) ? doc.nodes.filter(isRecord) : []
    node = nodes.find(candidate => candidate.id === wantedNodeId) ?? null
    if (node === null) {
      throw new MindmapValidationError([{ path: 'nodeId', code: 'unknown-node', message: `当前图中没有节点：${wantedNodeId}` }])
    }
  }

  const generator = isRecord(bundle.generator) ? bundle.generator : MINDMAP_GENERATOR
  let truncated = false

  const mapSummaryFull = typeof map.summary === 'string' ? map.summary.trim() : ''
  let mapSummary = clip(mapSummaryFull, 360)
  if (mapSummary !== mapSummaryFull) truncated = true
  const headerLines = [
    '以下是你可见的全部图上下文（只读快照）；除此之外没有整章原文、笔记或其它图。',
    '',
    '[当前图]',
    `标题：${clipLine(map.title, 160)}`,
    `图 id：${mapId} · rev：${Number.isInteger(map.rev) ? map.rev : 0} · 类型：${map.kind} · 状态：${map.status}`,
    `生成器：${trimOf(generator.name)} ${trimOf(generator.version)} · prompt ${trimOf(generator.promptVersion)} · layout ${trimOf(generator.layoutVersion)}`,
  ]
  if (mapSummary !== '') headerLines.push(`概括：${mapSummary}`)

  const zoneTitleOf = () => {
    if (node === null || doc === null || node.zone === undefined) return ''
    const zones = Array.isArray(doc.zones) ? doc.zones : []
    const zone = zones.find(candidate => isRecord(candidate) && candidate.id === node.zone)
    return isRecord(zone) && typeof zone.title === 'string' ? zone.title : ''
  }
  const nodeSummaryFull = node !== null && typeof node.summary === 'string' ? node.summary.trim() : ''
  let nodeSummary = clip(nodeSummaryFull, 360)
  if (nodeSummary !== nodeSummaryFull) truncated = true

  const buildNodeLines = (withSummary) => {
    if (node === null) return []
    const lines = ['[选中节点]', `id：${node.id} · 角色：${node.role ?? 'normal'}`, `标题：${clipLine(node.label, 160)}`]
    if (withSummary && nodeSummary !== '') lines.push(`概括：${nodeSummary}`)
    if (node.entry === true) lines.push(`入口卡：指向图 ${node.mapRef ?? '（未知）'}（目标图内容不在本次上下文中）`)
    const zoneTitle = zoneTitleOf()
    if (zoneTitle !== '') lines.push(`所属分区：${zoneTitle}`)
    return lines
  }
  let nodeLines = buildNodeLines(true)

  // Directly adjacent edges of the selected node (current map only), in doc order.
  const adjacency = []
  if (node !== null && doc !== null && Array.isArray(doc.edges)) {
    const nodes = Array.isArray(doc.nodes) ? doc.nodes.filter(isRecord) : []
    const nodeById = new Map(nodes.map(candidate => [candidate.id, candidate]))
    for (const edge of doc.edges) {
      if (!isRecord(edge) || edge.from === edge.to) continue
      if (edge.from !== node.id && edge.to !== node.id) continue
      const outgoing = edge.from === node.id
      const otherId = outgoing ? edge.to : edge.from
      const other = nodeById.get(otherId) ?? null
      const otherLabel = other !== null ? clipLine(other.label, 64) : '（未找到邻接节点）'
      let line = `- ${outgoing ? '出边' : '入边'}：${edge.from} → ${edge.to} | ${edge.kind} | ${clipLine(edge.label, 60)} ｜ 邻接节点 ${otherId}「${otherLabel}」`
      const otherSummary = other !== null && typeof other.summary === 'string' ? clipLine(other.summary, 60) : ''
      if (otherSummary !== '') line += `：${otherSummary}`
      adjacency.push(line)
    }
  }

  const footer = '[回答要求]\n只读：不要修改图，不要输出新的 doc 或 JSON 补丁。只依据上面这张图（选中节点及其邻接边）回答；信息不足时直接说明缺什么，不要编造图中没有的节点、边或教材编号。用中文，公式用 $…$。'
  const questionCap = 1200
  let questionText = clip(rawQuestion, questionCap)
  let questionClipped = questionText !== rawQuestion

  const assemble = (adjBlock) => {
    const parts = []
    parts.push(headerLines.join('\n'))
    if (nodeLines.length > 0) parts.push(nodeLines.join('\n'))
    if (adjBlock !== '') parts.push(adjBlock)
    parts.push(`[问题]\n${questionText}`)
    parts.push(footer)
    return parts.join('\n\n')
  }

  // 1) Fit header + node + question + footer without adjacency first.
  let base = assemble('')
  let guard = 0
  while (base.length > maxChars && guard < 400) {
    guard += 1
    const over = base.length - maxChars
    const qChars = [...questionText].length
    if (qChars > 16) {
      const nextCap = Math.max(12, qChars - Math.max(1, over))
      const next = clip(questionText, nextCap)
      if (next !== questionText) {
        questionText = next
        questionClipped = true
        base = assemble('')
        continue
      }
    }
    if (nodeLines.length > 2 && nodeSummary !== '') {
      // Drop the selected node's summary, keep its identity/role/title.
      nodeSummary = ''
      truncated = true
      nodeLines = buildNodeLines(false)
      base = assemble('')
      continue
    }
    if (mapSummary !== '') {
      mapSummary = ''
      const index = headerLines.findIndex(line => line.startsWith('概括：'))
      if (index >= 0) headerLines.splice(index, 1)
      truncated = true
      base = assemble('')
      continue
    }
    break
  }
  if (base.length > maxChars) {
    questionText = clip(questionText, Math.max(1, maxChars - 24))
    const minimal = assemble('')
    base = minimal.length > maxChars ? clip(minimal, Math.max(1, maxChars)) : minimal
    truncated = true
  }

  // 2) Spend what is left on adjacency lines.
  let adjacencyBlock = ''
  let includedAdjacent = 0
  if (node !== null) {
    const adjacencyHeader = '[邻接边（仅当前图，与选中节点直接相连）]'
    const tail = `[问题]\n${questionText}\n\n${footer}`
    const head = [headerLines.join('\n'), nodeLines.join('\n')].filter(part => part !== '').join('\n\n')
    const room = maxChars - head.length - tail.length - 4
    if (adjacency.length === 0) {
      const note = `${adjacencyHeader}\n（选中节点在当前图中没有邻接边）`
      if (room >= note.length) adjacencyBlock = note
      else if (room > 8) adjacencyBlock = clip(note, Math.max(1, room))
    } else if (room > adjacencyHeader.length + 12) {
      const lines = []
      let used = adjacencyHeader.length
      for (const line of adjacency) {
        const cost = line.length + 1
        if (used + cost > room) break
        lines.push(line)
        used += cost
        includedAdjacent += 1
      }
      if (lines.length > 0) {
        adjacencyBlock = [adjacencyHeader, ...lines].join('\n')
      } else {
        adjacencyBlock = clip(`${adjacencyHeader}\n（邻接边因预算未列出）`, Math.max(1, room))
      }
      if (includedAdjacent < adjacency.length) truncated = true
    } else {
      truncated = true
    }
  }

  let user = assemble(adjacencyBlock)
  if (user.length > maxChars) {
    user = clip(user, Math.max(1, maxChars))
    truncated = true
  }
  if (questionClipped) truncated = true

  return {
    system: ASK_SYSTEM_PROMPT,
    user,
    meta: {
      mapId,
      rev: Number.isInteger(map.rev) ? map.rev : 0,
      kind: map.kind,
      title: oneLine(map.title),
      nodeId: node === null ? '' : node.id,
      nodeLabel: node === null ? '' : oneLine(node.label),
      generator: {
        name: trimOf(generator.name),
        version: trimOf(generator.version),
        promptVersion: trimOf(generator.promptVersion),
        layoutVersion: trimOf(generator.layoutVersion),
      },
      promptVersion: PROMPT_VERSION,
      maxChars,
      usedChars: user.length,
      truncated,
      adjacentCount: adjacency.length,
      includedAdjacent,
    },
  }
}

/** Internal helpers exported for tests only. */
export const __test = Object.freeze({ clip, clipLine, oneLine, limitLine, fieldRules, EXAMPLE_BY_KIND })
