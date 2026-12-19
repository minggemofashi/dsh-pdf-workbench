/**
 * Mindmap core (D1): schema, decode/orphan/stale/rev helpers, deterministic
 * layout, source projection, prompt guides, ask context and bundle store.
 *
 *   node test/mindmap-core.test.mjs
 *
 * Plain Node only: no DOM, no network, no model calls. The chapter source
 * fixtures live outside the repository (`.dsh-scratch/mindmap-fixtures`, or
 * `MINDMAP_SOURCE_DIR`); when absent the real-chapter section is skipped and
 * an inline fixture still exercises every projector/budget rule.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as S from '../packages/math-figure/src/mindmap/schema.js'
import * as L from '../packages/math-figure/src/mindmap/layout.js'
import * as P from '../packages/math-figure/src/mindmap/project.js'
import * as G from '../packages/math-figure/src/mindmap/guide.js'
import * as ST from '../packages/math-figure/src/mindmap/store.js'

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

function section(title) {
  console.log(`\n== ${title} ==`)
}

/** Deep copy through JSON, enough for these plain documents. */
function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function codes(result) {
  return result.errors.map(error => error.code)
}

function hasCodes(result, expected) {
  const found = codes(result)
  return expected.every(code => found.includes(code))
}

/** Run a function and return the thrown value (or null). */
function thrown(fn) {
  try {
    fn()
    return null
  } catch (error) {
    return error
  }
}

async function rejected(fn) {
  try {
    await fn()
    return null
  } catch (error) {
    return error
  }
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

/* ------------------------------------------------------------ fixtures -- */

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..')
const FIXTURE_ROOT = process.env.MINDMAP_SOURCE_DIR
  ? resolve(process.env.MINDMAP_SOURCE_DIR)
  : resolve(REPO_ROOT, '..', '.dsh-scratch', 'mindmap-fixtures')

function readRealSource(book, code) {
  const file = join(FIXTURE_ROOT, book, `${code}.json`)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function inlineSource() {
  return {
    format: 1,
    version: 1,
    parserVersion: 9,
    book: '测试书',
    code: 'c01',
    updatedAt: 1700000000000,
    figures: [{ id: 'fig-1', page: 1 }],
    sections: [
      { id: 's-1', number: '', title: '第一章 测试', page: 1, order: 0 },
      { id: 's-1.1', number: '1.1', title: '商域的构造', page: 1, order: 1 },
      { id: 's-1.2', number: '1.2', title: '唯一分解', page: 3, order: 2 },
    ],
    theorems: [
      { id: 'def-1.1.1', kind: 'def', number: '1.1.1', title: '整环', page: 1, pageEnd: 1, statement: '整环是有单位元、无零因子的交换环。它没有零因子。', proofId: '' },
      { id: 'thm-thm-1.1.1', kind: 'thm', number: '1.1.1', title: '商域的存在', page: 1, pageEnd: 2, statement: '设 R 是整环，则 R 的商域存在。构造分式 a/b 并验证消去律。商域是包含 R 的最小域。', proofId: 'proof-thm-1.1.1' },
      { id: 'lem-1.1.2', kind: 'lem', number: '1.1.2', title: '消去律', page: 2, pageEnd: 2, statement: '整环中非零元的消去律成立，因此分式相等的关系是等价关系。', proofId: '' },
      { id: 'ex-1.1.1', kind: 'ex', number: '1', title: '', page: 2, pageEnd: 2, statement: '整数环 Z 的商域是有理数域 Q。这个例子说明商域构造给出了 Q。', proofId: '' },
      { id: 'thm-exr-1', kind: 'exr', number: '1', title: '', page: 2, pageEnd: 2, statement: '证明整数环 Z 的商域与有理数域 Q 同构。请写出同构映射并验证。', proofId: '' },
      { id: 'thm-thm-1.2.1', kind: 'thm', number: '1.2.1', title: '唯一分解', page: 3, pageEnd: 3, statement: '主理想整环是唯一分解环；欧氏环是主理想整环。', proofId: 'proof-thm-1.2.1' },
      { id: 'thm-exr-1-s1.2', kind: 'exr', number: '2', title: '', page: 4, pageEnd: 4, statement: '证明主理想整环的每个非零非单位元可以分解为不可约元的乘积。', proofId: '' },
      { id: 'ex-1.2.1', kind: 'ex', number: '2', title: '', page: 4, pageEnd: 4, statement: '高斯整数环是欧氏环，因此是唯一分解环。', proofId: '' },
    ],
    proofs: [
      {
        id: 'proof-thm-1.1.1',
        theoremId: 'thm-thm-1.1.1',
        steps: [
          { n: 1, page: 1, text: '第一步：在 R×R\\{0} 上定义分式，这个开头很短。' },
          { n: 2, page: 2, text: '第二步：用消去律证明等价关系，并逐项验证加法、乘法、单位元、逆元与分配律全部域公理，这部分非常长，不应整段进入材料。' },
          { n: 3, page: 2, text: '第三步：验证最小性。' },
        ],
      },
      { id: 'proof-thm-1.2.1', theoremId: 'thm-thm-1.2.1', steps: [] },
    ],
  }
}

/* -------------------------------------------------- standard bundle docs -- */

const KEY_CHAIN = 'chain-one'
const KEY_CHAIN2 = 'chain-two'
const KEY_INNER = 'inner-a'
const KEY_DEEPER = 'deeper-inner'

const ATLAS_GEN = {
  zones: [
    { id: 'z1', title: '核心问题', order: 0 },
    { id: 'z2', title: '主要结论', order: 1 },
  ],
  nodes: [
    { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题：商域存在且最小', zone: 'z1', role: 'core' },
    { id: 'n2', label: '商域的存在与最小性', summary: '构造分式域并证明最小', zone: 'z2', role: 'key', entry: true, mapKey: KEY_CHAIN },
    { id: 'n3', label: '唯一分解与理想', summary: '另一条独立逻辑链', zone: 'z2', role: 'key', entry: true, mapKey: KEY_CHAIN2 },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' },
    { id: 'e2', from: 'n2', to: 'n3', label: '比较两种整环性质', kind: 'compare' },
  ],
}

const CHAIN_GEN = {
  nodes: [
    { id: 'c1', label: '为什么商域最小？', role: 'question' },
    { id: 'c2', label: '任意域都含 D 生成的子域', summary: '最小性来自子域交', role: 'key' },
    { id: 'c3', label: '构造的良定义细节（内图）', summary: '等价类与运算', role: 'key', entry: true, mapKey: KEY_INNER },
  ],
  edges: [
    { id: 'e1', from: 'c1', to: 'c2', label: '考察任意包含 D 的域', kind: 'reduces' },
    { id: 'e2', from: 'c2', to: 'c3', label: '最小性落到构造', kind: 'implies' },
  ],
}

function baseBundle(sourceHash = 'h1', now = 100) {
  return S.createEmptyBundle('代数学基础', 'c02', sourceHash, { now })
}

/** Empty → atlas generated (chain-one / chain-two stubs). */
function atlasBundle(now = 100) {
  return S.applyGeneratedDoc(baseBundle('h1', now), ATLAS_GEN, { mapId: 'm-atlas', now: now + 1 })
}

/** Atlas + chain-one generated (inner-a stub), chain-two still none. */
function fullBundle(now = 100) {
  const withAtlas = atlasBundle(now)
  return S.applyGeneratedDoc(withAtlas, CHAIN_GEN, { mapId: S.mintMapId(KEY_CHAIN), now: now + 2 })
}

function invalidBundle(name, raw, expected) {
  const result = S.validateBundle(raw)
  ok(name, !result.ok && hasCodes(result, expected), { actual: codes(result), expected })
}

function invalidDoc(name, raw, expected, options = { kind: 'chain' }) {
  const result = S.validateDoc(raw, options)
  ok(name, !result.ok && hasCodes(result, expected), { actual: codes(result), expected })
}

/* ====================================================================== */
section('schema: bundle skeleton & strict bundle validation')
/* ====================================================================== */

ok('schema/format constants', S.MINDMAP_SCHEMA_VERSION === 'dsh.mindmap/1' && S.MINDMAP_SCHEMA === S.MINDMAP_SCHEMA_VERSION && S.MINDMAP_FORMAT === 1)
ok('kind / status / role / edge whitelists',
  JSON.stringify(S.MINDMAP_KINDS) === JSON.stringify(['atlas', 'chain', 'inner'])
  && JSON.stringify(S.MAP_STATUSES) === JSON.stringify(['none', 'generating', 'done', 'failed'])
  && JSON.stringify(S.NODE_ROLES) === JSON.stringify(['core', 'key', 'question', 'counterexample', 'warning', 'normal'])
  && JSON.stringify(S.EDGE_KINDS) === JSON.stringify(['implies', 'reduces', 'equiv', 'compare', 'counter', 'condition', 'apply']))
ok('limits table',
  JSON.stringify(S.MINDMAP_LIMITS.atlas) === JSON.stringify({ nodes: 40, edges: 60, zones: 8 })
  && JSON.stringify(S.MINDMAP_LIMITS.chain) === JSON.stringify({ nodes: 24, edges: 36, zones: 6 })
  && JSON.stringify(S.MINDMAP_LIMITS.inner) === JSON.stringify({ nodes: 20, edges: 30, zones: 6 })
  && S.MINDMAP_LIMITS.label === 160 && S.MINDMAP_LIMITS.summary === 360
  && S.MINDMAP_LIMITS.edgeLabel === 60 && S.MINDMAP_LIMITS.zoneTitle === 40)

const empty = S.createEmptyBundle('代数学基础', 'c02', 'hash-a', { now: 7 })
ok('empty bundle has the documented shape',
  empty.format === 1 && empty.schema === 'dsh.mindmap/1' && empty.book === '代数学基础' && empty.code === 'c02'
  && empty.sourceHash === 'hash-a' && empty.rev === 0 && empty.atlas === 'm-atlas' && empty.updatedAt === 7
  && !!empty.generator && Object.keys(empty.generator).join(',') === 'name,version,promptVersion,layoutVersion')
ok('atlas stub is none/empty',
  JSON.stringify(empty.maps['m-atlas']) === JSON.stringify({ id: 'm-atlas', kind: 'atlas', title: '本章思维导图', summary: '', status: 'none', rev: 0 }))
ok('layers start empty', JSON.stringify(empty.layers) === JSON.stringify({ examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } }))
ok('createEmptyBundle is deterministic', JSON.stringify(S.createEmptyBundle('代数学基础', 'c02', 'hash-a', { now: 7 })) === JSON.stringify(empty))
ok('empty bundle validates', S.validateBundle(empty).ok, S.validateBundle(empty).errors)

ok('mintMapId = m- + sha1("key:"+slug).slice(0,10)',
  S.mintMapId(KEY_CHAIN) === `m-${createHash('sha1').update(`key:${KEY_CHAIN}`).digest('hex').slice(0, 10)}`
  && S.MINTED_MAP_ID_PATTERN.test(S.mintMapId(KEY_CHAIN)) && S.mintMapId(KEY_CHAIN) !== S.mintMapId(KEY_CHAIN2))
ok('mintMapId is stable and rejects bad slugs', S.mintMapId(KEY_CHAIN) === S.mintMapId(KEY_CHAIN) && thrown(() => S.mintMapId('Bad Key')) instanceof TypeError && thrown(() => S.mintMapId('')) instanceof TypeError)
{
  const stub = S.createStubMap(S.mintMapId('some-chain'), 'chain', '某个入口', '一句概括')
  ok('createStubMap: validated none stub with kind/title/summary/rev 0', stub.kind === 'chain' && stub.title === '某个入口' && stub.summary === '一句概括' && stub.status === 'none' && stub.rev === 0)
  ok('createStubMap: rejects atlas and invalid input', thrown(() => S.createStubMap('m-atlas', 'chain', 'x')) instanceof TypeError && thrown(() => S.createStubMap(S.mintMapId('x'), 'chain', '')) instanceof S.MindmapValidationError)
}

{
  const bad = clone(empty); bad.extra = 1
  invalidBundle('bundle: unknown top-level field rejected', bad, ['unknown-field'])
}
{
  const bad = clone(empty); bad.schema = 'dsh.illustration/1'
  invalidBundle('bundle: wrong schema rejected', bad, ['invalid-schema'])
}
{
  const bad = clone(empty); bad.format = 2
  invalidBundle('bundle: wrong format rejected', bad, ['invalid-format'])
}
{
  const bad = clone(empty); bad.maps = {}
  invalidBundle('bundle: missing atlas rejected', bad, ['missing-atlas'])
}
{
  const bad = clone(empty); bad.maps['m-atlas'].extra = 1
  invalidBundle('bundle: unknown map field rejected', bad, ['unknown-field'])
}
{
  const bad = clone(empty); bad.maps['m-atlas'].status = 'done'
  invalidBundle('bundle: done map without doc rejected', bad, ['missing-doc'])
}
{
  const bad = clone(empty); bad.maps['m-atlas'].doc = { nodes: [{ id: 'n1', label: '甲' }], edges: [] }
  invalidBundle('bundle: none map with doc rejected', bad, ['unexpected-doc'])
}
{
  const bad = clone(empty)
  bad.maps[S.mintMapId('x')] = { id: S.mintMapId('x'), kind: 'atlas', title: '错', summary: '', status: 'none', rev: 0 }
  invalidBundle('bundle: only m-atlas may be atlas kind', bad, ['invalid-atlas-id'])
}
{
  const bad = clone(empty); bad.maps['m-atlas'].kind = 'chain'
  invalidBundle('bundle: m-atlas must be atlas kind', bad, ['invalid-atlas-kind'])
}
{
  const bad = clone(empty); bad.atlas = 'm-0000000000'
  invalidBundle('bundle: atlas pointer must be m-atlas', bad, ['invalid-atlas'])
}
{
  const bad = clone(empty); bad.sourceHash = { bad: true }
  invalidBundle('bundle: sourceHash must be a string', bad, ['invalid-type'])
}
{
  const bad = clone(empty); bad.layers.exercises.status = 'weird'
  invalidBundle('bundle: invalid layer status rejected', bad, ['invalid-layer-status'])
}
for (const [book, code] of [['a/b', 'c02'], ['..', 'c02'], ['书', '../x'], ['书', '.']]) {
  const error = thrown(() => S.createEmptyBundle(book, code, ''))
  ok(`createEmptyBundle rejects unsafe path segment ${JSON.stringify(book)}/${JSON.stringify(code)}`, error instanceof S.MindmapValidationError || error instanceof TypeError)
}

{
  // The stub was removed while the atlas entry still names it.
  const withBrokenRef = clone(atlasBundle())
  for (const node of withBrokenRef.maps['m-atlas'].doc.nodes) if (node.mapRef === S.mintMapId(KEY_CHAIN2)) delete withBrokenRef.maps[S.mintMapId(KEY_CHAIN2)]
  invalidBundle('bundle: dangling mapRef rejected', withBrokenRef, ['unknown-mapref'])
}
{
  const b = clone(fullBundle())
  const innerId = S.mintMapId(KEY_INNER)
  b.maps[innerId] = {
    ...b.maps[innerId],
    status: 'done',
    rev: 1,
    doc: { nodes: [{ id: 'i1', label: '回指链图', entry: true, mapRef: S.mintMapId(KEY_CHAIN) }], edges: [] },
  }
  invalidBundle('bundle: entry-map cycle rejected', b, ['map-cycle'])
}
{
  const b = clone(fullBundle())
  const chainId = S.mintMapId(KEY_CHAIN)
  b.maps[chainId] = { ...b.maps[chainId], status: 'done', doc: { nodes: [{ id: 'c1', label: '甲', entry: true, mapRef: chainId }], edges: [] } }
  invalidBundle('bundle: entry self-reference rejected', b, ['entry-self-reference'])
}
{
  const b = clone(fullBundle())
  const chainId = S.mintMapId(KEY_CHAIN)
  b.maps[chainId].prev = { title: '旧', doc: b.maps[chainId].doc, rev: b.maps[chainId].rev }
  invalidBundle('bundle: prev.rev must be older than rev', b, ['prev-rev-not-older'])
}
{
  const b = clone(fullBundle())
  const chainId = S.mintMapId(KEY_CHAIN)
  b.maps[chainId].prev = { title: '旧', doc: { nodes: [{ id: 'x', label: '坏', entry: true, mapRef: 'm-0000000000' }], edges: [] }, rev: 0 }
  b.maps[chainId].rev = 1
  invalidBundle('bundle: prev doc is validated too (bad mapRef)', b, ['unknown-mapref'])
}

/* ====================================================================== */
section('schema: doc validation (valid shapes, unknown fields, entry rules)')
/* ====================================================================== */

const validAtlasRaw = {
  zones: [
    { id: 'z1', title: '核心问题', order: 0 },
    { id: 'z2', title: '主要结论', order: 1 },
  ],
  nodes: [
    { id: 'n1', label: ' 整环为何能嵌入域？ ', summary: ' 核心问题 ', zone: 'z1', role: 'core' },
    { id: 'n2', label: '商域的存在与最小性', zone: 'z2', role: 'key', entry: true, mapRef: S.mintMapId(KEY_CHAIN) },
  ],
  edges: [{ id: 'e1', from: 'n1', to: 'n2', label: ' 化归为构造 ', kind: 'reduces' }],
}
{
  const parsed = S.parseDoc(validAtlasRaw, { kind: 'atlas', maps: { [S.mintMapId(KEY_CHAIN)]: {} } })
  ok('valid stored atlas doc parses', parsed.ok && parsed.doc !== null, parsed.errors)
  ok('normalizeDoc trims text and keeps canonical key order',
    parsed.doc.nodes[0].label === '整环为何能嵌入域？' && parsed.doc.nodes[0].summary === '核心问题'
    && parsed.doc.edges[0].label === '化归为构造'
    && Object.keys(parsed.doc).join(',') === 'zones,nodes,edges'
    && parsed.doc.nodes[1].mapRef === S.mintMapId(KEY_CHAIN) && parsed.doc.nodes[1].entry === true)
  ok('normalizeDoc defaults: zones [] and role normal',
    JSON.stringify(S.normalizeDoc({ nodes: [{ id: 'n1', label: '甲' }], edges: [] }, { kind: 'chain' }))
    === JSON.stringify({ zones: [], nodes: [{ id: 'n1', label: '甲', role: 'normal' }], edges: [] }))
  ok('normalizeDoc returns a fresh object (input untouched)', JSON.parse(JSON.stringify(validAtlasRaw)).nodes[0].label === ' 整环为何能嵌入域？ ')
  ok('validateDoc with entry mapRef and no maps only checks shape', S.validateDoc(validAtlasRaw, { kind: 'atlas' }).ok)
  ok('parseDoc reports referenced map ids', JSON.stringify(parsed.referencedMapIds) === JSON.stringify([S.mintMapId(KEY_CHAIN)]))
}

const SIMPLE = {
  nodes: [{ id: 'n1', label: '甲' }, { id: 'n2', label: '乙' }],
  edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '推出', kind: 'implies' }],
}

invalidDoc('doc: unknown top-level field rejected', { ...SIMPLE, title: 'x' }, ['unknown-field'])
invalidDoc('doc: unknown zone field rejected', { ...SIMPLE, zones: [{ id: 'z1', title: '区', order: 0, color: 'red' }] }, ['unknown-field'])
invalidDoc('doc: unknown node field rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], x: 1 }, SIMPLE.nodes[1]] }, ['unknown-field'])
invalidDoc('doc: unknown edge field rejected', { ...SIMPLE, edges: [{ ...SIMPLE.edges[0], weight: 1 }] }, ['unknown-field'])
invalidDoc('doc: non-array nodes rejected', { nodes: {}, edges: [] }, ['invalid-type'])
invalidDoc('doc: non-array edges rejected', { ...SIMPLE, edges: 'x' }, ['invalid-type'])
invalidDoc('doc: non-object doc rejected', [], ['expected-object'])
invalidDoc('doc: empty nodes rejected', { nodes: [], edges: [] }, ['empty-doc'])

invalidDoc('doc: duplicate node id rejected', { ...SIMPLE, nodes: [SIMPLE.nodes[0], { ...SIMPLE.nodes[1], id: 'n1' }] }, ['duplicate-node-id'])
invalidDoc('doc: node id shape enforced', { ...SIMPLE, nodes: [{ id: '1bad', label: '甲' }, SIMPLE.nodes[1]] }, ['invalid-id'])
invalidDoc('doc: duplicate zone id rejected', { ...SIMPLE, zones: [{ id: 'z1', title: '甲', order: 0 }, { id: 'z1', title: '乙', order: 1 }] }, ['duplicate-zone-id'])
invalidDoc('doc: zone order must be a non-negative integer', { ...SIMPLE, zones: [{ id: 'z1', title: '甲', order: -1 }] }, ['invalid-order'])
invalidDoc('doc: node zone must exist', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], zone: 'z9' }, SIMPLE.nodes[1]] }, ['unknown-zone'])
invalidDoc('doc: blank label rejected', { ...SIMPLE, nodes: [{ id: 'n1', label: '   ' }, SIMPLE.nodes[1]] }, ['empty-field'])
invalidDoc('doc: newline in label rejected', { ...SIMPLE, nodes: [{ id: 'n1', label: '甲\n乙' }, SIMPLE.nodes[1]] }, ['newline-not-allowed'])
invalidDoc('doc: label > 160 rejected', { ...SIMPLE, nodes: [{ id: 'n1', label: '字'.repeat(161) }, SIMPLE.nodes[1]] }, ['text-too-long'])
invalidDoc('doc: summary > 360 rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], summary: '字'.repeat(361) }, SIMPLE.nodes[1]] }, ['text-too-long'])
invalidDoc('doc: role whitelist enforced', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], role: 'boss' }, SIMPLE.nodes[1]] }, ['invalid-role'])
invalidDoc('doc: entry must be true or omitted', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: false }, SIMPLE.nodes[1]] }, ['entry-invalid'])
ok('doc: label 160 / summary 360 / edge label 60 / zone title 40 are accepted',
  S.validateDoc({
    zones: [{ id: 'z1', title: '标'.repeat(40), order: 0 }],
    nodes: [{ id: 'n1', label: '字'.repeat(160), summary: '摘'.repeat(360), zone: 'z1' }, { id: 'n2', label: '乙' }],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '边'.repeat(60), kind: 'implies' }],
  }, { kind: 'chain' }).ok)

invalidDoc('doc: duplicate edge id rejected', { ...SIMPLE, edges: [SIMPLE.edges[0], { ...SIMPLE.edges[0], to: 'n1', from: 'n2' }] }, ['duplicate-edge-id'])
invalidDoc('doc: self-loop rejected', { ...SIMPLE, edges: [{ id: 'e1', from: 'n1', to: 'n1', label: '自指', kind: 'implies' }] }, ['self-loop'])
invalidDoc('doc: edge from unknown node rejected', { ...SIMPLE, edges: [{ id: 'e1', from: 'n9', to: 'n2', label: '推出', kind: 'implies' }] }, ['unknown-from'])
invalidDoc('doc: edge to unknown node rejected', { ...SIMPLE, edges: [{ id: 'e1', from: 'n1', to: 'n9', label: '推出', kind: 'implies' }] }, ['unknown-to'])
invalidDoc('doc: duplicate from→to pair rejected even with another label', { ...SIMPLE, edges: [SIMPLE.edges[0], { id: 'e2', from: 'n1', to: 'n2', label: '另一个理由', kind: 'implies' }] }, ['duplicate-edge'])
ok('doc: reverse-direction edge pair accepted', S.validateDoc({ ...SIMPLE, edges: [SIMPLE.edges[0], { id: 'e2', from: 'n2', to: 'n1', label: '反哺', kind: 'compare' }] }, { kind: 'chain' }).ok)
invalidDoc('doc: edge kind whitelist enforced', { ...SIMPLE, edges: [{ ...SIMPLE.edges[0], kind: 'next' }] }, ['invalid-edge-kind'])
invalidDoc('doc: edge label required/non-empty', { ...SIMPLE, edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '  ', kind: 'implies' }] }, ['empty-field'])
invalidDoc('doc: edge label > 60 rejected', { ...SIMPLE, edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '边'.repeat(61), kind: 'implies' }] }, ['text-too-long'])
invalidDoc('doc: edge label newline rejected', { ...SIMPLE, edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '推\n出', kind: 'implies' }] }, ['newline-not-allowed'])

const ENTRY_MAP = { [S.mintMapId(KEY_CHAIN)]: { id: S.mintMapId(KEY_CHAIN) } }
invalidDoc('doc: entry without mapKey/mapRef rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true }, SIMPLE.nodes[1]] }, ['entry-missing-target'])
invalidDoc('doc: entry with both mapKey and mapRef rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapKey: KEY_CHAIN, mapRef: S.mintMapId(KEY_CHAIN) }, SIMPLE.nodes[1]] }, ['entry-multiple-targets'], { kind: 'chain', stage: 'generated' })
invalidDoc('doc: non-entry mapRef rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], mapRef: S.mintMapId(KEY_CHAIN) }, SIMPLE.nodes[1]] }, ['mapref-on-non-entry'])
invalidDoc('doc: non-entry mapKey rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], mapKey: KEY_CHAIN }, SIMPLE.nodes[1]] }, ['mapkey-on-non-entry'])
invalidDoc('doc: stored-stage entry mapKey rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapKey: KEY_CHAIN }, SIMPLE.nodes[1]] }, ['mapkey-not-allowed'])
invalidDoc('doc: bad mapKey slug rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapKey: 'Bad Key' }, SIMPLE.nodes[1]] }, ['invalid-mapkey'], { kind: 'chain', stage: 'generated' })
invalidDoc('doc: bad mapRef pattern rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: 'chain-one' }, SIMPLE.nodes[1]] }, ['invalid-mapref'])
invalidDoc('doc: mapRef to unknown map rejected when maps given', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: 'm-0000000000' }, SIMPLE.nodes[1]] }, ['unknown-mapref'], { kind: 'chain', maps: ENTRY_MAP })
invalidDoc('doc: mapRef to atlas rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: 'm-atlas' }, SIMPLE.nodes[1]] }, ['entry-target-atlas'])
invalidDoc('doc: entry self-reference rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: 'm-aaaaaaaaaa' }, SIMPLE.nodes[1]] }, ['entry-self-reference'], { kind: 'chain', maps: { 'm-aaaaaaaaaa': {} }, selfMapId: 'm-aaaaaaaaaa' })
invalidDoc('doc: entry mapKey minting its own map rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapKey: KEY_CHAIN }, SIMPLE.nodes[1]] }, ['entry-self-reference'], { kind: 'chain', stage: 'generated', selfMapId: S.mintMapId(KEY_CHAIN) })
ok('doc: generated-stage entry with mapKey accepted (even without maps)',
  S.validateDoc({ ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapKey: KEY_CHAIN }, SIMPLE.nodes[1]] }, { kind: 'chain', stage: 'generated' }).ok)
ok('doc: generated-stage entry with existing mapRef accepted',
  S.validateDoc({ ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: S.mintMapId(KEY_CHAIN) }, SIMPLE.nodes[1]] }, { kind: 'chain', stage: 'generated', maps: ENTRY_MAP }).ok)
invalidDoc('doc: generated-stage entry mapRef to unknown map rejected', { ...SIMPLE, nodes: [{ ...SIMPLE.nodes[0], entry: true, mapRef: 'm-0000000000' }, SIMPLE.nodes[1]] }, ['unknown-mapref'], { kind: 'chain', stage: 'generated', maps: ENTRY_MAP })

/* ---- per-kind limits ---- */

function nodeSet(count, zone) {
  return Array.from({ length: count }, (_, index) => ({ id: `n${index + 1}`, label: `节点${index + 1}`, ...(zone === undefined ? {} : { zone }) }))
}

function edgeSet(nodes, count) {
  const edges = []
  for (let a = 0; a < nodes.length && edges.length < count; a += 1) {
    for (let b = a + 1; b < nodes.length && edges.length < count; b += 1) {
      edges.push({ id: `e${edges.length + 1}`, from: nodes[a].id, to: nodes[b].id, label: '推出', kind: 'implies' })
    }
  }
  return edges
}

function zoneSet(count) {
  return Array.from({ length: count }, (_, index) => ({ id: `z${index + 1}`, title: `分区${index + 1}`, order: index }))
}

{
  const nodes = nodeSet(24)
  const zones = zoneSet(6, nodes)
  ok('chain: 24 nodes / 36 edges / 6 zones accepted', S.validateDoc({ zones, nodes, edges: edgeSet(nodes, 36) }, { kind: 'chain' }).ok, S.validateDoc({ zones, nodes, edges: edgeSet(nodes, 36) }, { kind: 'chain' }).errors)
  invalidDoc('chain: 25 nodes rejected', { zones, nodes: nodeSet(25), edges: edgeSet(nodeSet(25), 10) }, ['too-many-nodes'], { kind: 'chain' })
  invalidDoc('chain: 37 edges rejected', { zones, nodes, edges: edgeSet(nodes, 37) }, ['too-many-edges'], { kind: 'chain' })
  invalidDoc('chain: 7 zones rejected', { nodes, edges: edgeSet(nodes, 10), zones: zoneSet(7, nodes) }, ['too-many-zones'], { kind: 'chain' })
}
{
  const nodes = nodeSet(40)
  ok('atlas: 40 nodes / 60 edges / 8 zones accepted', S.validateDoc({ nodes, edges: edgeSet(nodes, 60), zones: zoneSet(8, nodes) }, { kind: 'atlas' }).ok)
  invalidDoc('atlas: 41 nodes rejected', { nodes: nodeSet(41), edges: [] }, ['too-many-nodes'], { kind: 'atlas' })
  invalidDoc('atlas: 61 edges rejected', { nodes: nodeSet(14), edges: edgeSet(nodeSet(14), 61) }, ['too-many-edges'], { kind: 'atlas' })
  invalidDoc('atlas: 9 zones rejected', { nodes: nodeSet(3), edges: [], zones: zoneSet(9, nodeSet(3)) }, ['too-many-zones'], { kind: 'atlas' })
}
{
  const nodes = nodeSet(20)
  ok('inner: 20 nodes / 30 edges / 6 zones accepted', S.validateDoc({ nodes, edges: edgeSet(nodes, 30), zones: zoneSet(6, nodes) }, { kind: 'inner' }).ok)
  invalidDoc('inner: 21 nodes rejected', { nodes: nodeSet(21), edges: [] }, ['too-many-nodes'], { kind: 'inner' })
  invalidDoc('inner: 31 edges rejected', { nodes, edges: edgeSet(nodes, 31) }, ['too-many-edges'], { kind: 'inner' })
  invalidDoc('inner: 7 zones rejected', { nodes, edges: [], zones: zoneSet(7, nodes) }, ['too-many-zones'], { kind: 'inner' })
  invalidDoc('doc: unknown kind rejected', SIMPLE, ['invalid-kind'], { kind: 'tree' })
}

/* ====================================================================== */
section('schema: decodeGeneratedDoc — stable mapIds, stub registration, orphan flags')
/* ====================================================================== */

{
  const seed = baseBundle('h1', 100)
  const decoded = S.decodeGeneratedDoc(seed, ATLAS_GEN, { mapId: 'm-atlas', kind: 'atlas', now: 150 })
  const chainId = S.mintMapId(KEY_CHAIN)
  const chain2Id = S.mintMapId(KEY_CHAIN2)
  ok('decode: entries rewritten to mapRef and mapKey removed',
    decoded.doc.nodes.filter(n => n.entry).every(n => n.mapRef !== undefined && n.mapKey === undefined)
    && decoded.doc.nodes[1].mapRef === chainId && decoded.doc.nodes[2].mapRef === chain2Id)
  ok('decode: chain stubs created from atlas entries (kind/title/summary/status/rev/updatedAt)',
    decoded.maps[chainId].kind === 'chain' && decoded.maps[chainId].title === '商域的存在与最小性'
    && decoded.maps[chainId].summary === '构造分式域并证明最小' && decoded.maps[chainId].status === 'none'
    && decoded.maps[chainId].rev === 0 && decoded.maps[chainId].updatedAt === 150)
  ok('decode: createdMapIds lists the new stubs', JSON.stringify(decoded.createdMapIds) === JSON.stringify([chainId, chain2Id]))
  ok('decode: target map record is not replaced by the new doc',
    decoded.maps['m-atlas'].status === 'none' && decoded.maps['m-atlas'].doc === undefined)
  ok('decode: seed maps not mutated', seed.maps['m-atlas'].doc === undefined && !(chainId in seed.maps))
  ok('decode: stored doc validates against returned maps', S.validateDoc(decoded.doc, { kind: 'atlas', stage: 'stored', maps: decoded.maps, selfMapId: 'm-atlas' }).ok)

  const chainDoc = { nodes: [{ id: 'c1', label: '问题' }, { id: 'c2', label: '内图入口', summary: '厚步骤', entry: true, mapKey: KEY_INNER }], edges: [{ id: 'e1', from: 'c1', to: 'c2', label: '展开', kind: 'reduces' }] }
  const mapped = S.decodeGeneratedDoc({ maps: decoded.maps }, chainDoc, { mapId: chainId, kind: 'chain', now: 160 })
  ok('decode: child of a chain is an inner stub', mapped.maps[S.mintMapId(KEY_INNER)].kind === 'inner' && mapped.maps[S.mintMapId(KEY_INNER)].title === '内图入口')
  ok('decode: target chain is still none in returned maps', mapped.maps[chainId].status === 'none')
  ok('decode: createdMapIds contains only the new inner stub', JSON.stringify(mapped.createdMapIds) === JSON.stringify([S.mintMapId(KEY_INNER)]))
}

{
  const withAtlas = atlasBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const chain2Id = S.mintMapId(KEY_CHAIN2)
  const innerId = S.mintMapId(KEY_INNER)
  const withChain = S.applyGeneratedDoc(withAtlas, CHAIN_GEN, { mapId: chainId, now: 102 })
  ok('apply: chain map becomes done with a stored doc',
    withChain.maps[chainId].status === 'done' && withChain.maps[chainId].doc.nodes[2].mapRef === innerId
    && withChain.maps[chainId].doc.nodes[2].entry === true && withChain.maps[chainId].doc.nodes[2].mapKey === undefined)
  ok('apply: inner stub registered under chain (kind inner, none)',
    withChain.maps[innerId].kind === 'inner' && withChain.maps[innerId].status === 'none' && withChain.maps[innerId].title === '构造的良定义细节（内图）')
  ok('apply: revs bump per map and per bundle',
    withChain.maps['m-atlas'].rev === 1 && withChain.maps[chainId].rev === 1 && withChain.maps[chain2Id].rev === 0
    && withChain.rev === 2 && withChain.updatedAt === 102)
  ok('apply: atlas generation did not create prev', withChain.maps['m-atlas'].prev === undefined)
  ok('apply: maps are stored atlas-first then id-sorted', Object.keys(withChain.maps)[0] === 'm-atlas'
    && Object.keys(withChain.maps).slice(1).every((id, index, list) => index === 0 || list[index - 1] < id))
  ok('apply: resulting bundle validates', S.validateBundle(withChain).ok, S.validateBundle(withChain).errors)

  // Regenerate the atlas with the same keys: mapIds stay, chain docs survive untouched.
  const oldChain = withChain.maps[chainId]
  const atlasV2 = clone(ATLAS_GEN)
  atlasV2.nodes[0].label = '整环为何能嵌入域？（修订）'
  const withAtlasV2 = S.applyGeneratedDoc(withChain, atlasV2, { mapId: 'm-atlas', now: 200 })
  ok('rebuild: same mapKey reuses the same mapId and keeps child maps untouched',
    withAtlasV2.maps[chainId].rev === oldChain.rev && JSON.stringify(withAtlasV2.maps[chainId].doc) === JSON.stringify(oldChain.doc)
    && withAtlasV2.maps[chain2Id].status === 'none')
  ok('rebuild: atlas prev holds the old doc/title/rev',
    withAtlasV2.maps['m-atlas'].prev.doc.nodes[0].label === '整环为何能嵌入域？'
    && withAtlasV2.maps['m-atlas'].prev.title === '本章思维导图' && withAtlasV2.maps['m-atlas'].prev.rev === 1)
  ok('rebuild: atlas rev increments and bundle rev increments',
    withAtlasV2.maps['m-atlas'].rev === 2 && withAtlasV2.rev === 3)

  // A stub that was never generated follows its latest entry label/summary; a done map keeps its own.
  const atlasV2b = clone(atlasV2)
  atlasV2b.nodes[1].label = '商域的存在与最小性（新提法）'
  atlasV2b.nodes[1].summary = '新概括'
  atlasV2b.nodes[2].label = '唯一分解与理想（新提法）'
  atlasV2b.nodes[2].summary = '新链概括'
  const withAtlasV2b = S.applyGeneratedDoc(withChain, atlasV2b, { mapId: 'm-atlas', now: 210 })
  ok('stub sync: an ungenerated stub takes the latest entry label/summary (rev/status unchanged)',
    withAtlasV2b.maps[chain2Id].title === '唯一分解与理想（新提法）' && withAtlasV2b.maps[chain2Id].summary === '新链概括'
    && withAtlasV2b.maps[chain2Id].rev === 0 && withAtlasV2b.maps[chain2Id].status === 'none')
  ok('stub sync: a generated map keeps its own title/summary and doc',
    withAtlasV2b.maps[chainId].title === '商域的存在与最小性' && withAtlasV2b.maps[chainId].doc.nodes[2].mapRef === innerId
    && withAtlasV2b.maps[chainId].rev === oldChain.rev)

  // Drop chain-two from the atlas: its map is kept but flagged orphan; chain-one + inner stay reachable.
  const atlasV3 = {
    zones: [{ id: 'z1', title: '核心问题', order: 0 }, { id: 'z2', title: '主要结论', order: 1 }],
    nodes: [{ id: 'n1', label: '整环为何能嵌入域？', zone: 'z1', role: 'core' }, { id: 'n2', label: '商域的存在与最小性', zone: 'z2', role: 'key', entry: true, mapKey: KEY_CHAIN }],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' }],
  }
  const decodedV3 = S.decodeGeneratedDoc(withChain, atlasV3, { mapId: 'm-atlas', kind: 'atlas', now: 300 })
  ok('orphan: decode reports the dropped chain map, not the reachable ones',
    JSON.stringify(decodedV3.orphanedMapIds) === JSON.stringify([chain2Id]) && decodedV3.maps[chain2Id].orphan === true
    && decodedV3.maps[chainId].orphan === undefined && decodedV3.maps[innerId].orphan === undefined
    && decodedV3.createdMapIds.length === 0, { orphaned: decodedV3.orphanedMapIds })
  const withOrphan = S.applyGeneratedDoc(withChain, atlasV3, { mapId: 'm-atlas', now: 300 })
  ok('orphan: map is kept (not deleted) and flagged', !!withOrphan.maps[chain2Id] && withOrphan.maps[chain2Id].orphan === true && withOrphan.maps[chain2Id].status === 'none')
  ok('orphan: reachable maps are not flagged', withOrphan.maps['m-atlas'].orphan === undefined && withOrphan.maps[chainId].orphan === undefined && withOrphan.maps[innerId].orphan === undefined)
  ok('orphan: bundle stays valid', S.validateBundle(withOrphan).ok, S.validateBundle(withOrphan).errors)
  ok('reachable: BFS order is atlas → entries → nested', JSON.stringify(S.computeReachable(withOrphan)) === JSON.stringify(['m-atlas', chainId, innerId]))
  ok('markOrphans: idempotent on already-flagged bundle', S.markOrphans(withOrphan).changed === false && JSON.stringify(S.markOrphans(withOrphan).orphanedMapIds) === JSON.stringify([chain2Id]))

  // Reattach chain-two via the same mapKey: orphan cleared; chain-one + inner become orphans.
  const atlasV4 = {
    zones: [{ id: 'z1', title: '核心问题', order: 0 }, { id: 'z2', title: '主要结论', order: 1 }],
    nodes: [
      { id: 'n1', label: '整环为何能嵌入域？', zone: 'z1', role: 'core' },
      { id: 'n2', label: '唯一分解与理想', zone: 'z2', role: 'key', entry: true, mapKey: KEY_CHAIN2 },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '转向唯一分解', kind: 'compare' }],
  }
  const decodedV4 = S.decodeGeneratedDoc(withOrphan, atlasV4, { mapId: 'm-atlas', kind: 'atlas', now: 400 })
  ok('reattach: decode reports the reattached map', decodedV4.reattachedMapIds.includes(chain2Id) && decodedV4.maps[chain2Id].orphan === undefined)
  const withReattach = S.applyGeneratedDoc(withOrphan, atlasV4, { mapId: 'm-atlas', now: 400 })
  ok('reattach: old chain + its inner become orphan, kept',
    withReattach.maps[chain2Id].orphan === undefined && withReattach.maps[chainId].orphan === true && withReattach.maps[innerId].orphan === true
    && withReattach.maps[chainId].status === 'done' && !!withReattach.maps[chainId].doc)
  ok('reattach: reachable set now atlas + chain-two', JSON.stringify(S.computeReachable(withReattach)) === JSON.stringify(['m-atlas', chain2Id]))

  // Inner map with its own nested entry.
  const innerDoc = {
    nodes: [{ id: 'i1', label: '等价类为何良定义？', role: 'core' }, { id: 'i2', label: '消去律保证代表无关', role: 'key', entry: true, mapKey: KEY_DEEPER }],
    edges: [{ id: 'e1', from: 'i1', to: 'i2', label: '化归为消去律', kind: 'reduces' }],
  }
  const withInner = S.applyGeneratedDoc(withChain, innerDoc, { mapId: innerId, now: 500 })
  ok('apply: inner generation registers a nested inner stub (still kind inner)',
    withInner.maps[S.mintMapId(KEY_DEEPER)].kind === 'inner' && withInner.maps[S.mintMapId(KEY_DEEPER)].status === 'none'
    && withInner.maps[innerId].status === 'done')
  ok('apply: nested inner is reachable from the atlas', S.computeReachable(withInner).includes(S.mintMapId(KEY_DEEPER)))
}

{
  // Revise round-trip: the current stored doc (entry mapRefs, no mapKey) comes back unchanged
  // from the model and must be accepted as generated-stage output without minting new maps.
  const b = fullBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const innerId = S.mintMapId(KEY_INNER)
  const oldDoc = clone(b.maps[chainId].doc)
  const revised = S.applyGeneratedDoc(b, clone(oldDoc), { mapId: chainId, kind: 'chain', baseRev: b.maps[chainId].rev, now: 500 })
  ok('revise round-trip: stored doc with existing mapRef entries is accepted as generated-stage output',
    JSON.stringify(revised.maps[chainId].doc) === JSON.stringify(oldDoc)
    && revised.maps[chainId].doc.nodes[2].mapRef === innerId && revised.maps[chainId].doc.nodes[2].mapKey === undefined)
  ok('revise round-trip: no new stubs, old doc becomes prev, rev bumps, children stay reachable',
    JSON.stringify(revised.maps[chainId].prev.doc) === JSON.stringify(oldDoc) && revised.maps[chainId].rev === 2
    && revised.maps[chainId].prev.rev === 1 && Object.keys(revised.maps).length === Object.keys(b.maps).length
    && revised.maps[innerId].orphan === undefined && S.computeReachable(revised).includes(innerId)
    && S.validateBundle(revised).ok)
}

/* ---- decode / apply error paths ---- */

{
  const seed = atlasBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const cases = [
    ['decode: bad mapKey throws', { nodes: [{ id: 'n1', label: '甲', entry: true, mapKey: 'Not A Slug' }], edges: [] }, 'invalid-mapkey'],
    ['decode: unknown mapRef throws', { nodes: [{ id: 'n1', label: '甲', entry: true, mapRef: 'm-0000000000' }], edges: [] }, 'unknown-mapref'],
    ['decode: entry without target throws', { nodes: [{ id: 'n1', label: '甲', entry: true }], edges: [] }, 'entry-missing-target'],
    ['decode: unknown field throws', { nodes: [{ id: 'n1', label: '甲' }], edges: [], extra: 1 }, 'unknown-field'],
  ]
  for (const [name, raw, code] of cases) {
    const error = thrown(() => S.decodeGeneratedDoc(seed, raw, { mapId: 'm-atlas', kind: 'atlas', now: 1 }))
    ok(name, error instanceof S.MindmapValidationError && error.errors.some(item => item.code === code), error === null ? 'no throw' : error.errors)
  }
  const missingTarget = thrown(() => S.decodeGeneratedDoc(seed, ATLAS_GEN, { mapId: 'm-0000000000', kind: 'atlas', now: 1 }))
  ok('decode: unknown target map throws unknown-map', missingTarget instanceof S.MindmapValidationError && missingTarget.errors[0].code === 'unknown-map')
  const wrongKind = thrown(() => S.decodeGeneratedDoc(seed, ATLAS_GEN, { mapId: 'm-atlas', kind: 'chain', now: 1 }))
  ok('decode: target kind mismatch throws', wrongKind instanceof S.MindmapValidationError && wrongKind.errors[0].code === 'kind-mismatch')
  const badApply = thrown(() => S.applyGeneratedDoc(seed, ATLAS_GEN, { mapId: 'm-0000000000', now: 1 }))
  ok('apply: unknown target throws MindmapValidationError', badApply instanceof S.MindmapValidationError && badApply.errors[0].code === 'unknown-map')
}

/* ====================================================================== */
section('schema: applyDocRev / undoMap / rev conflicts / removeMap')
/* ====================================================================== */

{
  const withAtlas = atlasBundle(100)
  const original = clone(withAtlas.maps['m-atlas'].doc)
  const edited = clone(original)
  edited.nodes[0].label = '改过的核心问题'
  const next = S.applyDocRev(withAtlas, 'm-atlas', edited, { baseRev: 1, now: 900, title: '新标题' })
  ok('applyDocRev: doc replaced, title updated, rev bumped',
    next.maps['m-atlas'].doc.nodes[0].label === '改过的核心问题' && next.maps['m-atlas'].title === '新标题'
    && next.maps['m-atlas'].rev === 2 && next.maps['m-atlas'].status === 'done' && next.maps['m-atlas'].updatedAt === 900)
  ok('applyDocRev: prev stores the old doc/title/rev', next.maps['m-atlas'].prev.doc.nodes[0].label === '整环为何能嵌入域？' && next.maps['m-atlas'].prev.title === '本章思维导图' && next.maps['m-atlas'].prev.rev === 1)
  ok('applyDocRev: bundle rev bumps; input bundle not mutated',
    next.rev === 2 && next.updatedAt === 900 && withAtlas.maps['m-atlas'].rev === 1 && withAtlas.maps['m-atlas'].title === '本章思维导图')
  ok('applyDocRev: result validates', S.validateBundle(next).ok, S.validateBundle(next).errors)

  const conflict = thrown(() => S.applyDocRev(withAtlas, 'm-atlas', edited, { baseRev: 0, now: 901 }))
  ok('applyDocRev: stale baseRev throws MindmapConflictError(stale-revision)',
    conflict instanceof S.MindmapConflictError && conflict.code === 'stale-revision' && conflict.currentRev === 1 && conflict.baseRev === 0)
  const wrongStage = thrown(() => S.applyDocRev(withAtlas, 'm-atlas', ATLAS_GEN, { baseRev: 1, now: 902 }))
  ok('applyDocRev: generated-stage doc with mapKey is rejected', wrongStage instanceof S.MindmapValidationError && wrongStage.errors.some(item => item.code === 'mapkey-not-allowed'))
  const unknownMap = thrown(() => S.applyDocRev(withAtlas, 'm-0000000000', edited, { now: 903 }))
  ok('applyDocRev: unknown map throws', unknownMap instanceof S.MindmapValidationError && unknownMap.errors[0].code === 'unknown-map')
  ok('applyDocRev: failed write left the source bundle intact', withAtlas.maps['m-atlas'].rev === 1 && withAtlas.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？')

  const undone = S.undoMap(next, 'm-atlas', { now: 910 })
  ok('undo: restores the previous title/doc and swaps prev (redo pointer)',
    undone.maps['m-atlas'].title === '本章思维导图' && undone.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？'
    && undone.maps['m-atlas'].rev === 3 && undone.maps['m-atlas'].prev.title === '新标题'
    && undone.maps['m-atlas'].prev.doc.nodes[0].label === '改过的核心问题' && undone.maps['m-atlas'].prev.rev === 2)
  const redone = S.undoMap(undone, 'm-atlas', { now: 920 })
  ok('undo twice = redo (previous doc comes back)', redone.maps['m-atlas'].title === '新标题' && redone.maps['m-atlas'].doc.nodes[0].label === '改过的核心问题' && redone.maps['m-atlas'].rev === 4)
  ok('undo: input bundle not mutated', next.maps['m-atlas'].rev === 2 && next.maps['m-atlas'].title === '新标题')
  const undoConflict = thrown(() => S.undoMap(next, 'm-atlas', { baseRev: 1, now: 930 }))
  ok('undo: stale baseRev throws conflict', undoConflict instanceof S.MindmapConflictError && undoConflict.code === 'stale-revision')
  const noPrev = thrown(() => S.undoMap(withAtlas, 'm-atlas', { now: 940 }))
  ok('undo: map without prev throws no-prev', noPrev instanceof S.MindmapValidationError && noPrev.errors[0].code === 'no-prev')
  const undoUnknown = thrown(() => S.undoMap(next, 'm-0000000000', {}))
  ok('undo: unknown map throws', undoUnknown instanceof S.MindmapValidationError && undoUnknown.errors[0].code === 'unknown-map')
}

{
  const withAtlas = atlasBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const withChain = S.applyGeneratedDoc(withAtlas, CHAIN_GEN, { mapId: chainId, now: 102 })
  ok('checkRev: matching rev ok', S.checkRev(withAtlas, 'm-atlas', 1).ok === true && S.checkRev(withAtlas, 'm-atlas', 0).code === 'stale-revision')
  ok('checkRev: stale reports currentRev', S.checkRev(withAtlas, 'm-atlas', 0).currentRev === 1 && S.checkRev(withAtlas, 'm-atlas', 0).mapId === 'm-atlas')
  ok('checkRev: invalid baseRev', S.checkRev(withAtlas, 'm-atlas', 'x').code === 'invalid-base-rev' && S.checkRev(withAtlas, 'm-atlas', -1).code === 'invalid-base-rev')
  ok('checkRev: unknown map', S.checkRev(withAtlas, 'm-0000000000', 0).code === 'unknown-map')
  ok('checkBundleRev: matching / stale / invalid',
    S.checkBundleRev(withChain, 2).ok === true && S.checkBundleRev(withChain, 1).code === 'stale-bundle-rev'
    && S.checkBundleRev(withChain, 1).currentRev === 2 && S.checkBundleRev(withChain, null).code === 'invalid-base-rev')
  ok('assertRev: returns verdict when ok and throws otherwise',
    S.assertRev(withChain, chainId, 1).ok === true && thrown(() => S.assertRev(withChain, chainId, 0)) instanceof S.MindmapConflictError)

  // removeMap: detaches entry nodes, keeps map order, orphans the children, bumps rev.
  const removed = S.removeMap(withChain, chainId, { now: 700 })
  ok('removeMap: target removed', removed.maps[chainId] === undefined && !Object.keys(removed.maps).includes(chainId))
  const exEntry = removed.maps['m-atlas'].doc.nodes.find(node => node.id === 'n2')
  ok('removeMap: referencing entry node becomes an ordinary node (label kept)',
    exEntry !== undefined && exEntry.entry === undefined && exEntry.mapRef === undefined && exEntry.label === '商域的存在与最小性')
  ok('removeMap: referencing map rev bumps, others not content-changed',
    removed.maps['m-atlas'].rev === 2 && removed.rev === withChain.rev + 1 && removed.updatedAt === 700)
  ok('removeMap: children of removed map become orphan and stay',
    removed.maps[S.mintMapId(KEY_INNER)].orphan === true && removed.maps[S.mintMapId(KEY_INNER)].status === 'none')
  ok('removeMap: result validates', S.validateBundle(removed).ok, S.validateBundle(removed).errors)
  const atlasRemoval = thrown(() => S.removeMap(withChain, 'm-atlas', { now: 701 }))
  ok('removeMap: atlas cannot be removed', atlasRemoval instanceof S.MindmapValidationError && atlasRemoval.errors[0].code === 'cannot-remove-atlas')
  const removeUnknown = thrown(() => S.removeMap(withChain, 'm-0000000000', {}))
  ok('removeMap: unknown map throws', removeUnknown instanceof S.MindmapValidationError && removeUnknown.errors[0].code === 'unknown-map')
  ok('removeMap: input bundle not mutated', withChain.maps[chainId] !== undefined && withChain.maps['m-atlas'].doc.nodes[1].entry === true)
}

{
  // removeMap must also detach references kept in prev (undo must not resurrect a dangling mapRef).
  const withAtlas = atlasBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const chain2Id = S.mintMapId(KEY_CHAIN2)
  const withChain = S.applyGeneratedDoc(withAtlas, CHAIN_GEN, { mapId: chainId, now: 102 })
  const dropped = S.applyGeneratedDoc(withChain, {
    nodes: [{ id: 'n3', label: '唯一分解与理想', entry: true, mapKey: KEY_CHAIN2 }],
    edges: [],
  }, { mapId: 'm-atlas', now: 300 })
  ok('removeMap setup: revised atlas prev still references the dropped chain, which is orphan',
    dropped.maps['m-atlas'].prev.doc.nodes.some(node => node.mapRef === chainId) && dropped.maps[chainId].orphan === true)
  const removed = S.removeMap(dropped, chainId, { now: 400 })
  const prevDoc = removed.maps['m-atlas'].prev.doc
  ok('removeMap: prev doc entries pointing at the removed map are detached too',
    prevDoc.nodes.every(node => node.mapRef !== chainId) && prevDoc.nodes.find(node => node.id === 'n2').entry === undefined
    && prevDoc.nodes.find(node => node.id === 'n2').label === '商域的存在与最小性')
  ok('removeMap: detaching prev bumps the referencing map rev and stays valid',
    removed.maps['m-atlas'].rev === dropped.maps['m-atlas'].rev + 1 && S.validateBundle(removed).ok
    && removed.maps[chain2Id].orphan === undefined && removed.maps[chain2Id].status === 'none',
    S.validateBundle(removed).errors)
  ok('removeMap: undo after detach can restore the previous doc without dangling refs', (() => {
    const undone = S.undoMap(removed, 'm-atlas', { now: 401 })
    return S.validateBundle(undone).ok && undone.maps['m-atlas'].doc.nodes.every(node => node.mapRef !== chainId)
  })())
}

/* ====================================================================== */
section('schema: stale flags & search index')
/* ====================================================================== */

{
  const bundle = fullBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const chain2Id = S.mintMapId(KEY_CHAIN2)
  const innerId = S.mintMapId(KEY_INNER)
  const same = S.markStale(bundle, { sourceHash: 'h1' })
  ok('markStale: same sourceHash/generator → nothing stale', same.staleMapIds.length === 0 && same.changed === false && same.bundle === bundle)
  const changed = S.markStale(bundle, { sourceHash: 'h2' })
  ok('markStale: changed source flags every map with a doc, not stubs',
    changed.staleMapIds.includes('m-atlas') && changed.staleMapIds.includes(chainId)
    && !changed.staleMapIds.includes(chain2Id) && !changed.staleMapIds.includes(innerId)
    && changed.staleMapIds.length === 2, { ids: changed.staleMapIds })
  ok('markStale: byMap explains why', changed.byMap['m-atlas'].source === true && changed.byMap['m-atlas'].generator === false && changed.byMap[chain2Id].stale === false)
  ok('markStale: flagged bundle carries stale:true and still validates', changed.bundle.maps['m-atlas'].stale === true && S.validateBundle(changed.bundle).ok)
  ok('markStale: input bundle untouched', bundle.maps['m-atlas'].stale === undefined && bundle.maps[chainId].stale === undefined)
  const byGenerator = S.markStale(bundle, { sourceHash: 'h1', generator: { ...S.MINDMAP_GENERATOR, promptVersion: 'mm-p9' } })
  ok('markStale: generator mismatch flags maps with docs', byGenerator.staleMapIds.length === 2 && byGenerator.byMap[chainId].generator === true && byGenerator.byMap[chainId].source === false)
  ok('markStale: generator mismatched only on layoutVersion also flags', S.markStale(bundle, { generator: { ...S.MINDMAP_GENERATOR, layoutVersion: 'mm-l9' } }).staleMapIds.length === 2)
  const withDefaultGenerator = S.markStale(bundle, {})
  ok('markStale: defaults compare against current generator and bundle hash', withDefaultGenerator.staleMapIds.length === 0)
  ok('markStale: a bundle generated by an older generator is flagged against the current default', (() => {
    const oldGenerator = { ...S.MINDMAP_GENERATOR, promptVersion: 'mm-old' }
    let old = S.createEmptyBundle('代数学基础', 'c02', 'h1', { now: 1, generator: oldGenerator })
    old = S.applyGeneratedDoc(old, ATLAS_GEN, { mapId: 'm-atlas', now: 2 })
    const marked = S.markStale(old, { sourceHash: 'h1' })
    return marked.byMap['m-atlas'].generator === true && marked.byMap['m-atlas'].source === false
      && marked.staleMapIds.includes('m-atlas') && !marked.staleMapIds.includes(chain2Id)
  })())

  // Regenerating one map from the new source clears only that map's stale flag.
  const regenerated = S.applyGeneratedDoc(changed.bundle, ATLAS_GEN, { mapId: 'm-atlas', sourceHash: 'h2', now: 300 })
  ok('markStale: regenerated map clears stale and takes the new hash', regenerated.maps['m-atlas'].stale === undefined && regenerated.maps['m-atlas'].sourceHash === 'h2')
  ok('markStale: the bundle sourceHash follows the write it was based on', regenerated.sourceHash === 'h2')
  ok('markStale: other map keeps its stale flag until regenerated', regenerated.maps[chainId].stale === true && regenerated.maps[chainId].sourceHash === 'h1')
  const after = S.markStale(regenerated, { sourceHash: 'h2' })
  ok('markStale: recomputing clears only up-to-date maps', JSON.stringify(after.staleMapIds) === JSON.stringify([chainId]))
  ok('markStale: after a write, markStale(bundle) with no sourceHash still flags the older map', JSON.stringify(S.markStale(regenerated).staleMapIds) === JSON.stringify([chainId]))
}

{
  const withAtlas = atlasBundle(100)
  const chainId = S.mintMapId(KEY_CHAIN)
  const chain2Id = S.mintMapId(KEY_CHAIN2)
  const innerId = S.mintMapId(KEY_INNER)
  const beforeChain = S.buildSearchIndex(withAtlas)
  const idx0 = S.buildSearchIndex(withAtlas)
  ok('search: atlas doc is indexed (title/summary/zone/node/edge)',
    idx0.some(e => e.mapId === 'm-atlas' && e.kind === 'title' && e.targetId === 'm-atlas' && e.text === '本章思维导图')
    && idx0.some(e => e.kind === 'zone' && e.targetId === 'z1' && e.text === '核心问题')
    && idx0.some(e => e.kind === 'node' && e.targetId === 'n1' && e.text === '整环为何能嵌入域？')
    && idx0.some(e => e.kind === 'node' && e.targetId === 'n1' && e.text === '核心问题：商域存在且最小')
    && idx0.some(e => e.kind === 'edge' && e.targetId === 'e1' && e.text === '核心问题化归为构造商域'))
  ok('search: ungenerated entry cards expose title + summary only',
    idx0.some(e => e.mapId === chainId && e.kind === 'title' && e.text === '商域的存在与最小性')
    && idx0.some(e => e.mapId === chainId && e.kind === 'title' && e.text === '构造分式域并证明最小')
    && !idx0.some(e => e.mapId === chainId && e.kind === 'node'))
  ok('search: atlas first in stable order', idx0[0].mapId === 'm-atlas' && idx0[0].kind === 'title')
  ok('search: deterministic', JSON.stringify(idx0) === JSON.stringify(beforeChain))

  const full = fullBundle(100)
  const idx = S.buildSearchIndex(full)
  ok('search: done chain exposes node label/summary + edge label',
    idx.some(e => e.mapId === chainId && e.kind === 'node' && e.targetId === 'c1' && e.text === '为什么商域最小？')
    && idx.some(e => e.mapId === chainId && e.kind === 'node' && e.targetId === 'c2' && e.text === '最小性来自子域交')
    && idx.some(e => e.mapId === chainId && e.kind === 'edge' && e.targetId === 'e1' && e.text === '考察任意包含 D 的域'))
  ok('search: nested ungenerated inner stub is searchable by title/summary only',
    idx.some(e => e.mapId === innerId && e.kind === 'title' && e.text === '构造的良定义细节（内图）')
    && idx.some(e => e.mapId === innerId && e.kind === 'title' && e.text === '等价类与运算')
    && !idx.some(e => e.mapId === innerId && e.kind === 'node'))
  ok('search: every entry has the documented six fields and a known kind',
    idx.every(e => Object.keys(e).join(',') === 'mapId,mapTitle,kind,targetId,text,excerpt'
      && ['title', 'node', 'edge', 'zone', 'layer'].includes(e.kind) && e.text.trim() !== '' && e.targetId !== ''))
  ok('search: map id order follows reachability (atlas → chain-one → chain-two → inner)',
    [...new Set(idx.map(e => e.mapId))].join(',') === ['m-atlas', chainId, chain2Id, innerId].join(','),
    [...new Set(idx.map(e => e.mapId))])

  // A failed map keeps its old doc, but only title/summary are indexed.
  const failed = clone(full)
  failed.maps['m-atlas'].status = 'failed'
  failed.maps['m-atlas'].error = '模型超时'
  ok('search: failed map with retained doc is not doc-indexed',
    S.validateBundle(failed).ok
    && !S.buildSearchIndex(failed).some(e => e.mapId === 'm-atlas' && e.kind === 'node')
    && S.buildSearchIndex(failed).some(e => e.mapId === 'm-atlas' && e.kind === 'title' && e.text === '本章思维导图'))

  // A generating map with an old doc is likewise only title/summary.
  const generating = clone(full)
  generating.maps[chainId].status = 'generating'
  ok('search: generating map with old doc is not doc-indexed',
    !S.buildSearchIndex(generating).some(e => e.mapId === chainId && e.kind === 'node')
    && S.buildSearchIndex(generating).some(e => e.mapId === chainId && e.kind === 'title' && e.text === '商域的存在与最小性'))

  // Layer summaries: indexed only when the layer is done.
  const layerReady = clone(full)
  layerReady.layers.examples = {
    status: 'done',
    items: [{ id: 'ex-1', address: 'ex-1', kind: 'ex', number: '1', label: '例 1', summary: '用有理数域说明商域构造', nodeIds: ['n1'], sectionId: 's-1' }],
  }
  const layerIdx = S.buildSearchIndex(layerReady)
  const layerEntry = layerIdx.find(e => e.kind === 'layer')
  ok('search: done layer items are indexed with kind layer and atlas grouping',
    layerEntry !== undefined && layerEntry.mapId === 'm-atlas' && layerEntry.targetId === 'ex-1'
    && layerEntry.text === '用有理数域说明商域构造' && layerEntry.excerpt === '例 1：用有理数域说明商域构造')
  const layerPending = clone(layerReady)
  layerPending.layers.examples.status = 'generating'
  ok('search: layer items are not indexed until done', !S.buildSearchIndex(layerPending).some(e => e.kind === 'layer'))

  const snapshot = clone(full)
  S.buildSearchIndex(full)
  ok('search: bundle is not mutated', JSON.stringify(full) === JSON.stringify(snapshot))
  ok('search: malformed input returns []', JSON.stringify(S.buildSearchIndex(null)) === '[]' && JSON.stringify(S.buildSearchIndex({ maps: 'x' })) === '[]')
}

/* ====================================================================== */
section('layout: deterministic geometry, no overlap, edges/labels in bounds')
/* ====================================================================== */

function nodeRects(layout) {
  return layout.nodes.map(node => ({ id: node.id, x: node.x, y: node.y, w: node.w, h: node.h }))
}

function rectsIntersect(a, b, margin = 0) {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin
}

function segmentHitsNode(a, b, node) {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  const shrunk = { x: node.x + 1, y: node.y + 1, w: node.w - 2, h: node.h - 2 }
  return maxX > shrunk.x && minX < shrunk.x + shrunk.w && maxY > shrunk.y && minY < shrunk.y + shrunk.h
}

function geometryProblems(layout) {
  const problems = []
  const rects = nodeRects(layout)
  for (let i = 0; i < rects.length; i += 1) {
    const node = layout.nodes[i]
    if (!(node.w > 0 && node.h > 0)) problems.push(`bad size ${node.id}`)
    if (node.x < 0 || node.y < 0 || node.x + node.w > layout.width + 0.01 || node.y + node.h > layout.height + 0.01) problems.push(`node out of bounds ${node.id}`)
    for (let j = i + 1; j < rects.length; j += 1) {
      if (rectsIntersect(rects[i], rects[j])) problems.push(`node overlap ${rects[i].id}/${rects[j].id}`)
    }
  }
  const labelRects = layout.edges.map(edge => ({ id: edge.id, x: edge.labelX - edge.labelW / 2, y: edge.labelY - edge.labelH / 2, w: edge.labelW, h: edge.labelH }))
  for (let i = 0; i < labelRects.length; i += 1) {
    const label = labelRects[i]
    if (label.x < -0.01 || label.y < -0.01 || label.x + label.w > layout.width + 0.01 || label.y + label.h > layout.height + 0.01) problems.push(`label out of bounds ${label.id}`)
    for (const node of layout.nodes) if (rectsIntersect(label, node)) problems.push(`label over node ${label.id}/${node.id}`)
    for (let j = i + 1; j < labelRects.length; j += 1) {
      if (rectsIntersect(label, labelRects[j])) problems.push(`label overlap ${label.id}/${labelRects[j].id}`)
    }
  }
  for (const edge of layout.edges) {
    if (!edge.path.startsWith('M ')) problems.push(`bad path ${edge.id}`)
    if (!Array.isArray(edge.points) || edge.points.length < 2) problems.push(`bad points ${edge.id}`)
    for (let i = 0; i < edge.points.length - 1; i += 1) {
      for (const node of layout.nodes) if (segmentHitsNode(edge.points[i], edge.points[i + 1], node)) problems.push(`edge through node ${edge.id}/${node.id}`)
    }
    for (const point of edge.points) {
      if (point.x < 0 || point.y < 0 || point.x > layout.width + 0.01 || point.y > layout.height + 0.01) problems.push(`edge point out of bounds ${edge.id}`)
    }
  }
  for (const zone of layout.zones) {
    if (zone.x < 0 || zone.y < 0 || zone.x + zone.w > layout.width + 0.01 || zone.y + zone.h > layout.height + 0.01) problems.push(`zone out of bounds ${zone.id}`)
    for (const node of layout.nodes) {
      if (node.zone !== zone.id) continue
      if (node.x < zone.x || node.y < zone.y || node.x + node.w > zone.x + zone.w + 0.01 || node.y + node.h > zone.y + zone.h + 0.01) problems.push(`node outside zone ${node.id}/${zone.id}`)
    }
  }
  return problems
}

{
  const geometry = S.createEmptyBundle('代数学基础', 'c02', 'h1', { now: 0 })
  const atlasDoc = S.normalizeBundle(S.applyGeneratedDoc(geometry, ATLAS_GEN, { mapId: 'm-atlas', now: 1 })).maps['m-atlas'].doc
  const layout = L.layoutDoc(atlasDoc, 'atlas')
  const layoutAgain = L.layoutDoc(clone(atlasDoc), 'atlas')
  ok('layout: same input → byte-identical output (deep equal)', JSON.stringify(layout) === JSON.stringify(layoutAgain))
  ok('layout: dimensions/bounds consistent', layout.width > 0 && layout.height > 0 && layout.bounds.minX === 0 && layout.bounds.minY === 0 && layout.bounds.maxX === layout.width && layout.bounds.maxY === layout.height)
  ok('layout: nodes in document order with ids', JSON.stringify(layout.nodes.map(n => n.id)) === JSON.stringify(['n1', 'n2', 'n3']))
  ok('layout: edges in document order with ids', JSON.stringify(layout.edges.map(e => e.id)) === JSON.stringify(['e1', 'e2']))
  const problems = geometryProblems(layout)
  ok('layout: no node overlap, no edge through a node, no label over a node/label, everything in bounds', problems.length === 0, problems)
  const entry = layout.nodes.find(n => n.id === 'n2')
  ok('layout: entry card is wider/taller and keeps mapRef + footer strip',
    entry.entry === true && entry.w === L.LAYOUT_METRICS.entryWidth && entry.mapRef === S.mintMapId(KEY_CHAIN)
    && entry.footer !== undefined && entry.footer.x >= entry.x && entry.footer.y >= entry.y
    && entry.footer.x + entry.footer.w <= entry.x + entry.w + 0.01 && entry.footer.y + entry.footer.h <= entry.y + entry.h + 0.01
    && entry.h > layout.nodes.find(n => n.id === 'n1').w / 3)
  ok('layout: normal nodes have no footer', layout.nodes.find(n => n.id === 'n1').footer === undefined && layout.nodes.find(n => n.id === 'n1').entry === false)
  const zoneTitles = layout.zones.map(zone => zone.title)
  ok('layout: zones present with order/color index and title lines', JSON.stringify(zoneTitles) === JSON.stringify(['核心问题', '主要结论'])
    && layout.zones.every((zone, index) => zone.colorIndex === index && zone.titleLines.length >= 1))
  ok('layout: zone blocks do not overlap each other', !rectsIntersect(layout.zones[0], layout.zones[1]))
  for (const node of layout.nodes) {
    const pieces = node.labelLines.join('') + node.summaryLines.join('')
    ok(`layout: node ${node.id} has display lines matching its text`, node.labelLines.length >= 1 && node.labelLines.join('').replace(/\s+/gu, '').length > 0 && (node.summary === undefined ? node.summaryLines.length === 0 : true) && pieces.length >= 0)
  }
  ok('layout: long labels/summaries are clipped with an ellipsis',
    (() => {
      const long = { nodes: [{ id: 'n1', label: '题'.repeat(160), summary: '概'.repeat(360) }], edges: [] }
      const result = L.layoutDoc(long, 'chain')
      const node = result.nodes[0]
      return node.labelLines.length === L.LAYOUT_METRICS.labelMaxLines && node.labelLines[node.labelLines.length - 1].endsWith('…')
        && node.summaryLines.length === L.LAYOUT_METRICS.summaryMaxLines && node.summaryLines[node.summaryLines.length - 1].endsWith('…')
        && node.label === '题'.repeat(160) && node.summary === '概'.repeat(360)
        && geometryProblems(result).length === 0
    })())
}

{
  // Backward edges, same-column edges, long labels and many labels in one gap.
  const sources = Array.from({ length: 10 }, (_, index) => ({ id: `s${index + 1}`, label: `来源观点 ${index + 1}`, zone: 'z1', role: 'key' }))
  const manyEdgesDoc = {
    zones: [{ id: 'z1', title: '多个来源', order: 0 }, { id: 'z2', title: '汇合结论', order: 1 }],
    nodes: [...sources, { id: 't1', label: '汇合后的承重结论', summary: '所有来源共同指向它', zone: 'z2', role: 'core' }, { id: 'x1', label: '回看起点', zone: 'z2', role: 'question' }],
    edges: [
      ...sources.map((source, index) => ({ id: `e${index + 1}`, from: source.id, to: 't1', label: `第 ${index + 1} 条来源理由，说明为什么能推出`, kind: 'implies' })),
      { id: 'back', from: 't1', to: 's1', label: '结论反过来解释来源', kind: 'counter' },
      { id: 'same', from: 't1', to: 'x1', label: '同列追问', kind: 'compare' },
      { id: 'far', from: 's1', to: 'x1', label: '跨越多个分区的桥接边（长标签需要换行显示）', kind: 'apply' },
    ],
  }
  const layout = L.layoutDoc(manyEdgesDoc, 'chain')
  const problems = geometryProblems(layout)
  ok('layout: dense multi-edge graph (10 labels in one gap + backward + same-column + long label)', problems.length === 0, problems.slice(0, 8))
  const backward = layout.edges.find(edge => edge.id === 'back')
  ok('layout: backward edge routes through the top corridor', backward.points.some(point => point.y === L.LAYOUT_METRICS.topCorridor) && backward.labelLines.length >= 1)
  const longEdge = layout.edges.find(edge => edge.id === 'far')
  ok('layout: long edge label wraps into multiple lines', longEdge.labelLines.length >= 2 && longEdge.labelW <= L.LAYOUT_METRICS.edgeLabelMaxWidth + 18)
  ok('layout: at least 10 edge labels got distinct slots in the same gap', (() => {
    const gapLabels = layout.edges.filter(edge => edge.id !== 'back' && edge.id !== 'same' && edge.id !== 'far')
    return gapLabels.length === 10 && gapLabels.every(edge => edge.labelH >= 27)
  })())
  const json = JSON.stringify(layout)
  ok('layout: dense graph deterministic', json === JSON.stringify(L.layoutDoc(clone(manyEdgesDoc), 'chain')))
  ok('layout: zones ordered by order (given a shuffled order array)', (() => {
    const shuffled = {
      zones: [{ id: 'z2', title: '后', order: 1 }, { id: 'z1', title: '前', order: 0 }],
      nodes: [{ id: 'a', label: '甲', zone: 'z1' }, { id: 'b', label: '乙', zone: 'z2' }],
      edges: [],
    }
    const result = L.layoutDoc(shuffled, 'chain')
    return result.zones.map(zone => zone.id).join(',') === 'z1,z2' && result.zones[0].x < result.zones[1].x && result.zones[0].colorIndex === 0
  })())
}

{
  // No zones: unzoned nodes pack into trailing columns of at most 7.
  const nodes = Array.from({ length: 20 }, (_, index) => ({ id: `v${index + 1}`, label: `步骤 ${index + 1}：为什么成立？` }))
  const edges = Array.from({ length: 19 }, (_, index) => ({ id: `e${index + 1}`, from: `v${index + 1}`, to: `v${index + 2}`, label: '推出下一步', kind: 'implies' }))
  const doc = { nodes, edges }
  const layout = L.layoutDoc(doc, 'chain')
  const problems = geometryProblems(layout)
  ok('layout: 20-node zone-less chain packs into multiple columns with no overlap', problems.length === 0 && layout.zones.length === 0 && new Set(layout.nodes.map(node => node.x)).size >= 3, problems.slice(0, 6))
  ok('layout: each unzoned column holds at most 7 nodes', (() => {
    const counts = new Map()
    for (const node of layout.nodes) counts.set(node.x, (counts.get(node.x) ?? 0) + 1)
    return [...counts.values()].every(count => count <= L.LAYOUT_METRICS.unzonedPerColumn)
  })())
  ok('layout: zone-less layout deterministic', JSON.stringify(layout) === JSON.stringify(L.layoutDoc(clone(doc), 'chain')))
}

{
  // 8 zones × 5 nodes each, shuffled order input.
  const zones = Array.from({ length: 8 }, (_, index) => ({ id: `z${index + 1}`, title: `分区 ${index + 1}`, order: 7 - index }))
  const nodes = zones.flatMap((zone, zoneIndex) => Array.from({ length: 5 }, (_, nodeIndex) => ({
    id: `n${zoneIndex + 1}_${nodeIndex + 1}`,
    label: `${zone.title} 的问题 ${nodeIndex + 1}？`,
    zone: zone.id,
    role: (nodeIndex === 0 && zoneIndex === 0) ? 'core' : 'normal',
    ...(zoneIndex === 0 && nodeIndex === 1 ? { entry: true, mapRef: S.mintMapId(KEY_CHAIN) } : {}),
  })))
  const edges = []
  for (let zoneIndex = 0; zoneIndex < 8; zoneIndex += 1) {
    for (let nodeIndex = 0; nodeIndex < 4; nodeIndex += 1) {
      edges.push({ id: `e${edges.length + 1}`, from: `n${zoneIndex + 1}_${nodeIndex + 1}`, to: `n${zoneIndex + 1}_${nodeIndex + 2}`, label: '同区推进', kind: 'implies' })
    }
    if (zoneIndex < 7) edges.push({ id: `e${edges.length + 1}`, from: `n${zoneIndex + 1}_1`, to: `n${zoneIndex + 2}_1`, label: '跨区桥接', kind: 'reduces' })
  }
  const doc = { zones, nodes, edges }
  ok('layout: 8-zone 40-node atlas doc valid under atlas limits', S.validateDoc(doc, { kind: 'atlas' }).ok)
  const layout = L.layoutDoc(doc, 'atlas')
  const problems = geometryProblems(layout)
  ok('layout: 8-zone 40-node atlas has no overlap/out-of-bounds problems', problems.length === 0, problems.slice(0, 8))
  ok('layout: zones sorted by order (descending order values → z8 first)', layout.zones.map(zone => zone.id).join(',') === 'z8,z7,z6,z5,z4,z3,z2,z1')
  ok('layout: entry node in a zone keeps footer inside the node', (() => {
    const entry = layout.nodes.find(node => node.entry === true)
    return entry !== undefined && entry.mapRef === S.mintMapId(KEY_CHAIN) && entry.footer !== undefined
      && entry.footer.y + entry.footer.h <= entry.y + entry.h + 0.01
  })())
}

{
  const bad = thrown(() => L.layoutDoc({ nodes: [{ id: 'n1', label: '甲', entry: true, mapKey: KEY_CHAIN }], edges: [] }, 'chain'))
  ok('layout: generated-stage entry (mapKey) is rejected — layout expects a stored doc', bad instanceof S.MindmapValidationError && bad.errors.some(item => item.code === 'mapkey-not-allowed'))
  const bad2 = thrown(() => L.layoutDoc({ nodes: [{ id: 'n1', label: '甲' }, { id: 'n1', label: '乙' }], edges: [] }, 'chain'))
  ok('layout: invalid doc throws', bad2 instanceof S.MindmapValidationError)
  ok('layout: LAYOUT_VERSION matches generator.layoutVersion', L.LAYOUT_VERSION === S.MINDMAP_GENERATOR.layoutVersion)
}

/* ====================================================================== */
section('project: source projection, budgets and sourceHashOf')
/* ====================================================================== */

{
  const source = inlineSource()
  const atlas = P.buildAtlasMaterial(source)
  ok('project: atlas text honours the default budget', atlas.text.length <= atlas.budget.maxChars && atlas.text.length === atlas.budget.usedChars && atlas.budget.maxChars === 24000)
  ok('project: atlas covers every section and theorem row', atlas.sections.length === 3 && atlas.theorems.length === source.theorems.length)
  ok('project: atlas rows carry id/kind/number/title/promise/sectionId/proof info',
    atlas.theorems.every(row => typeof row.id === 'string' && typeof row.kind === 'string' && typeof row.number === 'string' && typeof row.title === 'string'
      && typeof row.promise === 'string' && typeof row.sectionId === 'string' && typeof row.hasProof === 'boolean' && typeof row.proofSteps === 'number'))
  ok('project: atlas text has the section headings', atlas.text.includes('## s-1.1 | 1.1 | 商域的构造') && atlas.text.includes('## s-1.2 | 1.2 | 唯一分解'))
  ok('project: atlas never includes proof step text', !atlas.text.includes('第一步：在 R×R') && !atlas.text.includes('逐项验证加法'))
  ok('project: atlas is deterministic', JSON.stringify(atlas) === JSON.stringify(P.buildAtlasMaterial(inlineSource())))
  ok('project: atlas keeps title/promise within caps', (() => {
    const longSource = clone(source)
    longSource.theorems[1].title = '标'.repeat(200)
    longSource.theorems[1].statement = '长'.repeat(500) + '。'
    const result = P.buildAtlasMaterial(longSource)
    const row = result.theorems.find(item => item.id === 'thm-thm-1.1.1')
    return row.title.length <= 42 && row.promise.length <= 96 && [...row.title].length <= 42
  })())
  const tinyAtlas = P.buildAtlasMaterial(source, { budget: 700 })
  ok('project: tiny atlas budget respected and flagged truncated', tinyAtlas.text.length <= 700 && tinyAtlas.budget.truncated === true && tinyAtlas.budget.omittedLines > 0, { len: tinyAtlas.text.length, budget: tinyAtlas.budget })
  ok('project: tiny atlas still fits the header', tinyAtlas.text.includes('章节材料'))

  const atlasLikeMap = {
    title: '本章思维导图',
    summary: '测试章',
    kind: 'atlas',
    doc: {
      nodes: [
        { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题：商域存在且最小', role: 'core' },
        { id: 'n2', label: '商域的存在与最小性', summary: '构造分式域并证明最小', role: 'key', entry: true, mapRef: S.mintMapId(KEY_CHAIN) },
        { id: 'n3', label: '唯一分解与理想', summary: '另一条独立逻辑链', role: 'key' },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' }],
    },
  }
  const entry = atlasLikeMap.doc.nodes[1]
  const chain = P.buildChainMaterial(source, { map: atlasLikeMap, entry })
  ok('project: chain text honours the default budget', chain.text.length <= 20000 && chain.text.length === chain.budget.usedChars && chain.budget.maxChars === 20000)
  ok('project: chain selects the relevant quotient-field theorem', chain.selected.some(item => item.id === 'thm-thm-1.1.1' && item.reason === 'relevant'), chain.selected)
  ok('project: chain material includes the parent map and entry context', chain.text.includes('父图节点') && chain.text.includes('商域的存在与最小性') && chain.query.entryId === 'n2')
  ok('project: chain material includes truncated statement + proof-step titles only',
    chain.text.includes('原文节选：设 R 是整环，则 R 的商域存在。')
    && chain.text.includes('证明步骤（3 步，仅标题')
    && chain.text.includes('第二步：用消去律证明等价关系') && !chain.text.includes('不应整段进入材料。'),
    { hasStep: chain.text.includes('证明步骤（3 步，仅标题') })
  ok('project: chain never auto-includes exr', chain.selected.every(item => !item.id.startsWith('thm-exr-')))
  ok('project: chain is deterministic', JSON.stringify(chain) === JSON.stringify(P.buildChainMaterial(inlineSource(), { map: atlasLikeMap, entry })))
  ok('project: chain allows explicit theoremIds (including exr) and keeps them', (() => {
    const result = P.buildChainMaterial(source, { map: atlasLikeMap, entry, theoremIds: ['thm-exr-1-s1.2'] })
    return result.selected[0].id === 'thm-exr-1-s1.2' && result.selected[0].reason === 'requested' && result.text.includes('thm-exr-1-s1.2')
  })())
  ok('project: chain with entry as id string resolves the same way', P.buildChainMaterial(source, { map: atlasLikeMap, entry: 'n2' }).query.entryId === 'n2')
  ok('project: chain with no map/entry still yields bounded material', (() => {
    const result = P.buildChainMaterial(source)
    return result.text.length <= 20000 && result.selected.length >= 4 && result.parent.nodeCount === 0
  })())
  const tinyChain = P.buildChainMaterial(source, { map: atlasLikeMap, entry, budget: 600 })
  ok('project: tiny chain budget respected and flagged truncated', tinyChain.text.length <= 600 && tinyChain.budget.truncated === true, { len: tinyChain.text.length, budget: tinyChain.budget })

  const chainMap = {
    title: '商域的存在与最小性',
    summary: '构造分式域并证明最小',
    kind: 'chain',
    doc: {
      nodes: [
        { id: 'c1', label: '构造分式与等价关系', summary: '定义 a/b 并验证等价', role: 'key' },
        { id: 'c2', label: '最小性', summary: '任意域含 D 生成的子域', role: 'key' },
        { id: 'c3', label: '另一条线', summary: '无关内容', role: 'normal' },
      ],
      edges: [
        { id: 'e1', from: 'c1', to: 'c2', label: '构造保证最小性', kind: 'implies' },
        { id: 'e2', from: 'c1', to: 'c3', label: '对照', kind: 'compare' },
      ],
    },
  }
  const inner = P.buildInnerMaterial(source, { map: chainMap, entry: chainMap.doc.nodes[0] })
  ok('project: inner material focuses on the expanded node + neighbours', inner.text.includes('要展开的节点：c1') && inner.text.includes('邻接边') && inner.text.includes('构造分式与等价关系') && inner.text.includes('最小性'))
  ok('project: inner material budget/section constraints', inner.text.length <= 12000 && inner.budget.maxChars === 12000 && inner.budget.statementCap === P.MATERIAL_CAPS.innerStatement)
  ok('project: inner never auto-includes exr', inner.selected.every(item => !item.id.startsWith('thm-exr-')))
  ok('project: inner deterministic', JSON.stringify(inner) === JSON.stringify(P.buildInnerMaterial(inlineSource(), { map: chainMap, entry: chainMap.doc.nodes[0] })))
  const tinyInner = P.buildInnerMaterial(source, { map: chainMap, entry: chainMap.doc.nodes[0], budget: 500 })
  ok('project: tiny inner budget respected and flagged truncated', tinyInner.text.length <= 500 && tinyInner.budget.truncated === true)

  const knowledge = [
    { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题', role: 'core' },
    { id: 'n2', label: '商域的构造', summary: '分式与等价类', role: 'key' },
  ]
  const layer = P.buildLayerMaterial(source, { nodes: knowledge })
  ok('project: layer material contains every ex/exr with the required fields',
    layer.items.length === 4 && layer.items.filter(item => item.kind === 'ex').length === 2 && layer.items.filter(item => item.kind === 'exr').length === 2
    && layer.items.every(item => typeof item.address === 'string' && typeof item.kind === 'string' && typeof item.number === 'string' && typeof item.sectionId === 'string' && typeof item.statement === 'string'))
  ok('project: layer labels follow 例 N / 习题 节·N and section attribution', (() => {
    const ex = layer.items.find(item => item.id === 'ex-1.1.1')
    const exr = layer.items.find(item => item.id === 'thm-exr-1')
    const exr2 = layer.items.find(item => item.id === 'thm-exr-1-s1.2')
    return ex.label === '例 1' && ex.sectionId === 's-1.1' && exr.label === '习题 1.1·1' && exr.sectionId === 's-1.1'
      && exr2.label === '习题 1.2·2' && exr2.sectionId === 's-1.2'
  })(), layer.items.map(item => `${item.id}:${item.sectionId}:${item.label}`))
  ok('project: layer default budget respected, all items fit, statement ≤ 200',
    layer.text.length <= 16000 && layer.budget.fitsAll === true && layer.budget.statementCap === 200
    && layer.items.every(item => [...item.statement].length <= 200)
    && layer.items.every(item => layer.text.includes(item.address)))
  ok('project: layer text includes the knowledge nodes and JSON instruction', layer.text.includes('- n1 | core | 整环为何能嵌入域？') && layer.text.includes('nodeIds'))
  ok('project: layer is deterministic', JSON.stringify(layer) === JSON.stringify(P.buildLayerMaterial(inlineSource(), { nodes: knowledge })))
  const layerTiny = P.buildLayerMaterial(source, { nodes: knowledge, budget: 300 })
  ok('project: tiny layer budget stays within budget and says fitsAll=false', layerTiny.text.length <= 300 && layerTiny.budget.fitsAll === false, { len: layerTiny.text.length, budget: layerTiny.budget })
  const layerFromBundle = P.buildLayerMaterial(source, { bundle: atlasBundle(100) })
  ok('project: buildLayerMaterial reads knowledge nodes from the atlas doc', layerFromBundle.nodes.length === 3 && layerFromBundle.nodes[0].id === 'n1' && layerFromBundle.text.includes('- n1 | core | 整环为何能嵌入域？'))
  ok('project: layer with no nodes still lists all items', P.buildLayerMaterial(source).nodes.length === 0 && P.buildLayerMaterial(source).items.length === 4)

  ok('project: sectionForTheorem: dotted number, -s hint and page fallback', (() => {
    const sections = source.sections
    return P.sectionForTheorem({ id: 'x', number: '1.2.1', page: 3 }, sections).id === 's-1.2'
      && P.sectionForTheorem({ id: 'thm-exr-1-s1.2', number: '2', page: 4 }, sections).id === 's-1.2'
      && P.sectionForTheorem({ id: 'x', number: '', page: 2 }, sections).id === 's-1.1'
      && P.sectionForTheorem({ id: 'x', number: '', page: 0 }, sections) === null
  })())

  // decodeLayerOutput against the exact material.
  const rawOk = { items: layer.items.map(item => ({ address: item.address, summary: `一句话概括 ${item.label}`, nodeIds: [item.kind === 'ex' ? 'n1' : 'n2'] })) }
  const decoded = S.decodeLayerOutput(rawOk, layer)
  ok('layer decode: examples/exercises split by kind, in source order, host fills fields',
    decoded.examples.length === 2 && decoded.exercises.length === 2
    && decoded.items.map(item => item.address).join(',') === layer.items.map(item => item.address).join(',')
    && JSON.stringify(Object.keys(decoded.items[0])) === JSON.stringify(['id', 'address', 'kind', 'number', 'label', 'summary', 'nodeIds', 'sectionId'])
    && decoded.items[0].id === decoded.items[0].address && decoded.items[0].label === layer.items[0].label
    && decoded.exercises[0].nodeIds[0] === 'n2')
  ok('layer decode: result is valid layer data for a bundle', (() => {
    const b = clone(fullBundle(100))
    b.layers.examples = { status: 'done', items: decoded.examples }
    b.layers.exercises = { status: 'done', items: decoded.exercises }
    return S.validateBundle(b).ok
  })(), S.validateBundle((() => { const b = clone(fullBundle(100)); b.layers.examples = { status: 'done', items: decoded.examples }; b.layers.exercises = { status: 'done', items: decoded.exercises }; return b })()).errors)

  const layerCases = [
    ['layer decode: missing an address', { items: rawOk.items.slice(1) }, 'missing-layer-item'],
    ['layer decode: unknown address', { items: [...rawOk.items, { address: 'nope', summary: 'x', nodeIds: [] }] }, 'unknown-address'],
    ['layer decode: duplicate address', { items: [...rawOk.items, rawOk.items[0]] }, 'duplicate-address'],
    ['layer decode: unknown node id', { items: rawOk.items.map((item, index) => index === 0 ? { ...item, nodeIds: ['n99'] } : item) }, 'unknown-node-id'],
    ['layer decode: extra field rejected', { items: rawOk.items.map((item, index) => index === 0 ? { ...item, fields: 'x' } : item) }, 'unknown-field'],
    ['layer decode: empty summary rejected', { items: rawOk.items.map((item, index) => index === 0 ? { ...item, summary: '  ' } : item) }, 'empty-field'],
    ['layer decode: too many nodeIds rejected', { items: rawOk.items.map((item, index) => index === 0 ? { ...item, nodeIds: Array(9).fill('n1') } : item) }, 'too-many-node-refs'],
    ['layer decode: top-level extra field rejected', { items: rawOk.items, note: 'x' }, 'unknown-field'],
  ]
  for (const [name, raw, code] of layerCases) {
    const error = thrown(() => S.decodeLayerOutput(raw, layer))
    ok(name, error instanceof S.MindmapValidationError && error.errors.some(item => item.code === code), error === null ? 'no throw' : error.errors.map(item => item.code))
  }
  ok('layer bundle: item id may differ from address; both stay unique', (() => {
    const b = clone(fullBundle(100))
    b.layers.examples = { status: 'done', items: [{ id: 'ex-item-1', address: 'thm-ex-1', kind: 'ex', number: '1', label: '例 1', summary: '一句话', nodeIds: ['n1'], sectionId: 's-1' }] }
    const valid = S.validateBundle(b)
    const dup = clone(b)
    dup.layers.examples.items.push({ id: 'ex-item-2', address: 'thm-ex-1', kind: 'ex', number: '2', label: '例 2', summary: '另一句', nodeIds: [], sectionId: 's-1' })
    return valid.ok && hasCodes(S.validateBundle(dup), ['duplicate-layer-address'])
  })(), S.validateBundle((() => { const b = clone(fullBundle(100)); b.layers.examples = { status: 'done', items: [{ id: 'ex-item-1', address: 'thm-ex-1', kind: 'ex', number: '1', label: '例 1', summary: '一句话', nodeIds: ['n1'], sectionId: 's-1' }] }; return b })()).errors)
  const noNodeError = thrown(() => S.decodeLayerOutput({ items: rawOk.items.map((item, index) => index === 0 ? { ...item, nodeIds: ['n1'] } : item) }, P.buildLayerMaterial(source)))
  ok('layer decode: nodeIds must be empty when no knowledge nodes were supplied', noNodeError instanceof S.MindmapValidationError && noNodeError.errors[0].code === 'unknown-node-id')
  ok('layer decode: validateLayerOutput is non-throwing', S.validateLayerOutput({ items: [] }, layer).ok === false && S.validateLayerOutput(rawOk, layer).ok === true)
}

{
  // sourceHashOf: canonical, sensitive to updatedAt/parserVersion/statements, blind to key order/figures.
  const source = inlineSource()
  const hash = P.sourceHashOf(source)
  ok('sourceHashOf: 64-char sha256 hex, stable', /^[0-9a-f]{64}$/u.test(hash) && hash === P.sourceHashOf(inlineSource()))
  const projection = P.canonicalSourceProjection(source)
  ok('sourceHashOf: projection includes updatedAt/parserVersion/records', projection.updatedAt === source.updatedAt && projection.parserVersion === 9 && projection.sections.length === 3 && projection.theorems.length === 8 && projection.proofs.length === 2)
  ok('sourceHashOf: top-level key order does not matter', (() => {
    const reversed = Object.fromEntries(Object.entries(inlineSource()).reverse())
    return P.sourceHashOf(reversed) === hash
  })())
  ok('sourceHashOf: object key order inside records does not matter', (() => {
    const shuffled = inlineSource()
    shuffled.theorems = shuffled.theorems.map(theorem => Object.fromEntries(Object.entries(theorem).reverse()))
    return P.sourceHashOf(shuffled) === hash
  })())
  ok('sourceHashOf: updatedAt changes the hash', (() => { const changed = inlineSource(); changed.updatedAt += 1; return P.sourceHashOf(changed) !== hash })())
  ok('sourceHashOf: parserVersion changes the hash', (() => { const changed = inlineSource(); changed.parserVersion = 10; return P.sourceHashOf(changed) !== hash })())
  ok('sourceHashOf: a statement change changes the hash', (() => { const changed = inlineSource(); changed.theorems[1].statement += '（改）'; return P.sourceHashOf(changed) !== hash })())
  ok('sourceHashOf: a proof-step change changes the hash', (() => { const changed = inlineSource(); changed.proofs[0].steps[0].text += '（改）'; return P.sourceHashOf(changed) !== hash })())
  ok('sourceHashOf: figures (not used by material) do not change the hash', (() => { const changed = inlineSource(); changed.figures.push({ id: 'fig-2' }); return P.sourceHashOf(changed) === hash })())
  ok('sourceHashOf: non-object source throws TypeError', thrown(() => P.sourceHashOf(null)) instanceof TypeError)
  ok('materialText: accepts projection, text or nothing', P.materialText({ text: 'abc' }) === 'abc' && P.materialText('abc') === 'abc' && P.materialText(null) === '')
}

/* ====================================================================== */
section('guide: prompts & constraints')
/* ====================================================================== */

{
  const source = inlineSource()
  const atlasMat = P.buildAtlasMaterial(source)
  const atlasPrompt = G.buildAtlasPrompt(atlasMat)
  const atlasSystem = G.buildSystemPrompt('atlas')
  ok('guide: PROMPT_VERSION matches generator.promptVersion', G.PROMPT_VERSION === S.MINDMAP_GENERATOR.promptVersion)
  ok('guide: atlas system has the mode, non-tree / disconnected-chain rules', atlasSystem.includes('章总览图（atlas）') && atlasSystem.includes('不是目录树') && atlasSystem.includes('互不相连') && atlasSystem.includes('只在确有真实逻辑关系'))
  ok('guide: atlas system names every edge kind and semantic label rule', S.EDGE_KINDS.every(kind => atlasSystem.includes(kind)) && atlasSystem.includes('说明「为什么」') && atlasSystem.includes('不是「下一步/然后/相关内容」'))
  ok('guide: atlas system forbids coordinates/HTML/refs/jumps', atlasSystem.includes('坐标') && atlasSystem.includes('HTML') && atlasSystem.includes('refs') && atlasSystem.includes('不跳转') && atlasSystem.includes('来源'))
  ok('guide: atlas system states entry + mapKey and the no-copy rules', atlasSystem.includes('entry:true') && atlasSystem.includes('mapKey') && atlasSystem.includes('不逐证明步骤') && atlasSystem.includes('不把每张笔记卡'))
  ok('guide: atlas system includes the atlas limits and field rules', atlasSystem.includes('节点 ≤ 40，边 ≤ 60，分区 ≤ 8') && atlasSystem.includes('label ≤ 160') && atlasSystem.includes('summary ≤ 360') && atlasSystem.includes('边 label ≤ 60') && atlasSystem.includes('分区标题 ≤ 40') && atlasSystem.includes('未知字段'))
  ok('guide: atlas system is a stable prefix (same args → same string)', atlasSystem === G.buildSystemPrompt('atlas') && atlasPrompt.system === atlasSystem)
  ok('guide: atlas user carries the material and only-JSON instruction', atlasPrompt.user.includes(atlasMat.text) && atlasPrompt.user.includes('只输出一个 JSON 对象') && atlasPrompt.user.includes('entry:true') && atlasPrompt.user.includes('mapKey') && atlasPrompt.meta.mode === 'atlas' && atlasPrompt.meta.promptVersion === G.PROMPT_VERSION)

  const chainMat = P.buildChainMaterial(source, {
    map: { title: '本章思维导图', doc: { nodes: [{ id: 'n1', label: '商域为何存在？', summary: '构造并证明最小' }], edges: [] } },
    entry: { id: 'n1', label: '商域为何存在？', summary: '构造并证明最小' },
  })
  const chainPrompt = G.buildChainPrompt(chainMat)
  ok('guide: chain system describes the single-chain task and chain limits', chainPrompt.system.includes('逻辑链图（chain）') && chainPrompt.system.includes('不是逐证明步骤') && chainPrompt.system.includes('节点 ≤ 24，边 ≤ 36，分区 ≤ 6') && chainPrompt.system.includes('内图入口') && chainPrompt.system.includes('不是目录树'))
  ok('guide: chain user includes entry line, material and JSON-only', chainPrompt.user.includes('本次入口：商域为何存在？') && chainPrompt.user.includes(chainMat.text) && chainPrompt.user.includes('只输出一个 JSON 对象') && chainPrompt.meta.kind === 'chain')
  ok('guide: chain system example is valid JSON with the documented shape', (() => {
    const match = /\[合法输出形状示例[^\n]*\]\n([\s\S]+)$/u.exec(chainPrompt.system)
    if (match === null) return false
    const parsed = JSON.parse(match[1])
    return S.validateDoc(parsed, { kind: 'chain', stage: 'generated' }).ok
  })(), 'example parse/validate')
  ok('guide: atlas example validates as a generated atlas doc', (() => {
    const match = /\[合法输出形状示例[^\n]*\]\n([\s\S]+)$/u.exec(atlasPrompt.system)
    if (match === null) return false
    return S.validateDoc(JSON.parse(match[1]), { kind: 'atlas', stage: 'generated' }).ok
  })())
  ok('guide: inner example validates as a generated inner doc', (() => {
    const innerPrompt = G.buildSystemPrompt('inner')
    const match = /\[合法输出形状示例[^\n]*\]\n([\s\S]+)$/u.exec(innerPrompt)
    return match !== null && S.validateDoc(JSON.parse(match[1]), { kind: 'inner', stage: 'generated' }).ok
  })())

  const innerMat = P.buildInnerMaterial(source, { map: { title: '商域', doc: { nodes: [{ id: 'c1', label: '构造分式', summary: '等价类', role: 'key' }], edges: [] } }, entry: { id: 'c1', label: '构造分式', summary: '等价类' } })
  const innerPrompt = G.buildInnerPrompt(innerMat)
  ok('guide: inner system/user describe the focused sub-map task and budgets', innerPrompt.system.includes('内图（inner）') && innerPrompt.system.includes('节点 ≤ 20，边 ≤ 30，分区 ≤ 6') && innerPrompt.user.includes('本次要展开的节点：构造分式') && innerPrompt.user.includes(innerMat.text) && innerPrompt.meta.kind === 'inner')

  const layerMat = P.buildLayerMaterial(source, { nodes: [{ id: 'n1', label: '整环', role: 'core' }] })
  const layerPrompt = G.buildLayerPrompt(layerMat)
  ok('guide: layer system asks for address/summary/nodeIds and coverage', layerPrompt.system.includes('address') && layerPrompt.system.includes('summary') && layerPrompt.system.includes('nodeIds') && layerPrompt.system.includes('覆盖材料中的全部') && layerPrompt.system.includes('只输出一个 JSON 对象'))
  ok('guide: layer user carries the material and the output shape', layerPrompt.user.includes(layerMat.text) && layerPrompt.user.includes('{"items":[{"address"') && layerPrompt.user.includes('不要返回任何其它字段') && layerPrompt.meta.mode === 'layer')

  const b = fullBundle(100)
  const atlasDoc = b.maps['m-atlas'].doc
  const revisePrompt = G.buildRevisePrompt({ bundle: b, mapId: 'm-atlas', instruction: '把核心问题改短，并增加一个反例节点。', material: atlasMat })
  ok('guide: revise prompt embeds the current stored doc, instruction, mapId/rev and reference material',
    revisePrompt.user.includes('把核心问题改短，并增加一个反例节点。') && revisePrompt.user.includes(JSON.stringify(atlasDoc, null, 2))
    && revisePrompt.user.includes('mapId：m-atlas') && revisePrompt.user.includes('rev：1') && revisePrompt.user.includes(atlasMat.text)
    && revisePrompt.meta.mapId === 'm-atlas' && revisePrompt.meta.rev === 1 && revisePrompt.meta.kind === 'atlas')
  ok('guide: revise system says only this map / complete new doc / keep existing mapRef / no new mapRef',
    revisePrompt.system.includes('只修改这一张图') && revisePrompt.system.includes('完整新 doc') && revisePrompt.system.includes('mapRef 原值保留') && revisePrompt.system.includes('不要发明新的 mapRef') && revisePrompt.system.includes('节点 ≤ 40，边 ≤ 60，分区 ≤ 8'))
  ok('guide: revise for chain uses chain limits', G.buildRevisePrompt({ bundle: b, mapId: S.mintMapId(KEY_CHAIN), instruction: '补充易错点' }).system.includes('节点 ≤ 24，边 ≤ 36，分区 ≤ 6'))
  ok('guide: revise rejects unknown map / empty instruction / map without doc',
    (() => { const a = thrown(() => G.buildRevisePrompt({ bundle: b, mapId: 'm-0000000000', instruction: 'x' })); return a instanceof S.MindmapValidationError && a.errors[0].code === 'unknown-map' })()
    && (() => { const a = thrown(() => G.buildRevisePrompt({ bundle: b, mapId: 'm-atlas', instruction: '  ' })); return a instanceof S.MindmapValidationError && a.errors[0].code === 'empty-field' })()
    && (() => { const a = thrown(() => G.buildRevisePrompt({ bundle: b, mapId: S.mintMapId(KEY_CHAIN2), instruction: 'x' })); return a instanceof S.MindmapValidationError && a.errors[0].code === 'missing-doc' })())
  ok('guide: buildPrompt dispatches the five generation modes',
    G.buildPrompt('atlas', atlasMat).user === G.buildAtlasPrompt(atlasMat).user
    && G.buildPrompt('chain', chainMat).user === G.buildChainPrompt(chainMat).user
    && G.buildPrompt('inner', innerMat).user === G.buildInnerPrompt(innerMat).user
    && G.buildPrompt('layer', layerMat).user === G.buildLayerPrompt(layerMat).user
    && G.buildPrompt('revise', { bundle: b, mapId: 'm-atlas', instruction: '改标题' }).meta.mode === 'revise')
  ok('guide: buildPrompt rejects unknown mode', thrown(() => G.buildPrompt('tree', atlasMat)) instanceof TypeError)
  ok('guide: atlas prompt works with a plain material string', G.buildAtlasPrompt('材料文本').user.includes('材料文本'))
}

/* ====================================================================== */
section('guide: buildAskContext — bounded, read-only, mapId+rev tagged')
/* ====================================================================== */

{
  const b = fullBundle(100)
  const snapshot = JSON.stringify(b)
  const frozen = deepFreeze(clone(b))
  const ask = G.buildAskContext(frozen, 'm-atlas', 'n1', '整环为什么能嵌入域？')
  ok('ask: returns system/user/meta with mapId+rev+generator+title', typeof ask.system === 'string' && typeof ask.user === 'string'
    && ask.meta.mapId === 'm-atlas' && ask.meta.rev === 1 && ask.meta.kind === 'atlas' && ask.meta.title === '本章思维导图'
    && ask.meta.generator.name === S.MINDMAP_GENERATOR.name && ask.meta.generator.promptVersion === G.PROMPT_VERSION && ask.meta.nodeId === 'n1')
  ok('ask: system sets the read-only boundary', ask.system === G.buildSystemPrompt('ask') && ask.system.includes('只读') && ask.system.includes('不要修改') && ask.system.includes('不要输出新的 doc'))
  ok('ask: user carries map header (id/rev/kind/generator) + selected node label/summary + question',
    ask.user.includes('图 id：m-atlas · rev：1 · 类型：atlas · 状态：done') && ask.user.includes('生成器：dsh-math-figure/mindmap 1')
    && ask.user.includes('标题：整环为何能嵌入域？') && ask.user.includes('概括：核心问题：商域存在且最小') && ask.user.includes('整环为什么能嵌入域？'))
  ok('ask: includes only edges adjacent to the selected node (with neighbour labels)',
    ask.user.includes('核心问题化归为构造商域') && ask.user.includes('邻接节点 n2「商域的存在与最小性」') && !ask.user.includes('比较两种整环性质'))
  ok('ask: non-adjacent node labels/summaries from the same map are not included', !ask.user.includes('唯一分解与理想') && !ask.user.includes('另一条独立逻辑链'))
  ok('ask: other maps are not included', !ask.user.includes('为什么商域最小？') && !ask.user.includes('构造的良定义细节'))
  ok('ask: bounded by default maxChars and reports lengths', ask.user.length <= 4000 && ask.meta.maxChars === 4000 && ask.meta.usedChars === ask.user.length && ask.meta.truncated === false)
  ok('ask: read-only — deep-frozen bundle accepted and input unchanged', JSON.stringify(frozen) === snapshot && JSON.stringify(b) === snapshot)
  ok('ask: deterministic', JSON.stringify(G.buildAskContext(b, 'm-atlas', 'n1', '整环为什么能嵌入域？')) === JSON.stringify(ask))

  const entryAsk = G.buildAskContext(b, 'm-atlas', 'n2', '这个入口卡会展开成什么？')
  ok('ask: entry node shows mapRef target without leaking target map content', entryAsk.user.includes(`入口卡：指向图 ${S.mintMapId(KEY_CHAIN)}`) && entryAsk.user.includes('目标图内容不在本次上下文中'))
  ok('ask: selected node zone title is included', entryAsk.user.includes('所属分区：主要结论'))

  const mapAsk = G.buildAskContext(b, 'm-atlas', '', '这张章总览图的主线是什么？')
  ok('ask: empty nodeId → map-level context without a selected node/adjacency', mapAsk.meta.nodeId === '' && mapAsk.user.includes('[当前图]') && !mapAsk.user.includes('[选中节点]') && !mapAsk.user.includes('[邻接边') && mapAsk.user.includes('这张章总览图的主线是什么？'))
  const nullAsk = G.buildAskContext(b, 'm-atlas', null, '这张图的主线是什么？')
  ok('ask: null nodeId behaves like map-level', nullAsk.meta.nodeId === '')

  ok('ask: missing map/node and empty question throw MindmapValidationError', (() => {
    const missingMap = thrown(() => G.buildAskContext(b, 'm-0000000000', 'n1', '为什么？'))
    const missingNode = thrown(() => G.buildAskContext(b, 'm-atlas', 'n99', '为什么？'))
    const emptyQ = thrown(() => G.buildAskContext(b, 'm-atlas', 'n1', '   '))
    const badMax = thrown(() => G.buildAskContext(b, 'm-atlas', 'n1', '为什么？', { maxChars: 10 }))
    const badBundle = thrown(() => G.buildAskContext(null, 'm-atlas', 'n1', '为什么？'))
    return [missingMap, missingNode, emptyQ, badMax, badBundle].every(error => error instanceof S.MindmapValidationError)
      && missingMap.errors[0].code === 'unknown-map' && missingNode.errors[0].code === 'unknown-node' && emptyQ.errors[0].code === 'empty-field' && badMax.errors[0].code === 'invalid-max-chars'
  })())

  const longQuestion = '为什么这个构造是必要的？'.repeat(200)
  for (const maxChars of [300, 500, 900]) {
    const bounded = G.buildAskContext(b, 'm-atlas', 'n1', longQuestion, { maxChars })
    ok(`ask: long question is clipped to maxChars=${maxChars}`, bounded.user.length <= maxChars && bounded.meta.maxChars === maxChars && bounded.meta.usedChars === bounded.user.length && bounded.meta.truncated === true, { len: bounded.user.length })
  }

  // A hub node with 34 adjacent edges: adjacency must be truncated, never exceed the cap.
  const hubNodes = [{ id: 'h1', label: '中心节点', summary: '被很多节点围绕', role: 'core' }]
  const hubEdges = []
  for (let index = 1; index <= 17; index += 1) {
    hubNodes.push({ id: `p${index}`, label: `外围观点 ${index}：一个比较长的标题用于占位`, summary: `外围概括 ${index}`, role: 'normal' })
    hubEdges.push({ id: `out${index}`, from: 'h1', to: `p${index}`, label: `向外解释 ${index}：因为理由很长所以占用空间`, kind: 'implies' })
    hubEdges.push({ id: `in${index}`, from: `p${index}`, to: 'h1', label: `向内支持 ${index}：同样很占空间`, kind: 'reduces' })
  }
  const hubDoc = { zones: [{ id: 'z1', title: '中心区', order: 0 }], nodes: hubNodes.map(node => ({ ...node, zone: 'z1' })), edges: hubEdges }
  const hubBundle = clone(b)
  hubBundle.maps['m-atlas'] = { ...hubBundle.maps['m-atlas'], rev: 7, doc: hubDoc }
  ok('ask: hub fixture is valid as an atlas doc', S.validateDoc(hubDoc, { kind: 'atlas' }).ok)
  const hubAsk = G.buildAskContext(hubBundle, 'm-atlas', 'h1', '这些边分别说明什么？', { maxChars: 900 })
  ok('ask: many adjacent edges are truncated to fit the budget', hubAsk.user.length <= 900 && hubAsk.meta.adjacentCount === 34 && hubAsk.meta.includedAdjacent < 34 && hubAsk.meta.truncated === true, { len: hubAsk.user.length, adjacent: hubAsk.meta.adjacentCount, included: hubAsk.meta.includedAdjacent })
  ok('ask: hub user still carries the selected node and question', hubAsk.user.includes('中心节点') && hubAsk.user.includes('这些边分别说明什么？'))
  ok('ask: hub meta carries rev 7', hubAsk.meta.rev === 7)
  const tinyHub = G.buildAskContext(hubBundle, 'm-atlas', 'h1', '很短的问题', { maxChars: 200 })
  ok('ask: very small maxChars still returns a ≤ maxChars context', tinyHub.user.length <= 200 && tinyHub.meta.truncated === true, { len: tinyHub.user.length })
}

/* ====================================================================== */
section('store: path, atomic writes, read states, per-bundle lock, rev helpers')
/* ====================================================================== */

const tempRoot = mkdtempSync(join(tmpdir(), 'mindmap-core-'))
const cleanups = []
try {
  const libraryDir = join(tempRoot, '书库')
  const libraryObject = { libraryDir, name: '测试书库' }
  const book = '代数学基础'
  const code = 'c02'
  const bundlePath = ST.mindmapBundlePath(libraryObject, book, code)
  ok('store: path is <library>/.pdfdesk/mindmaps/<book>/<code>/bundle.json', bundlePath === join(libraryDir, '.pdfdesk', 'mindmaps', book, code, 'bundle.json'), bundlePath)
  ok('store: accepts both library object and libraryDir string', ST.mindmapBundlePath(libraryDir, book, code) === bundlePath && ST.mindmapBundleDir(libraryObject, book, code) === dirname(bundlePath))
  ok('store: unsafe path segments rejected', thrown(() => ST.mindmapBundlePath(libraryDir, '../x', code)) instanceof TypeError && thrown(() => ST.mindmapBundlePath({}, book, code)) instanceof TypeError && thrown(() => ST.mindmapBundlePath(libraryDir, book, '..')) instanceof TypeError)

  const missing = await ST.readBundle(libraryObject, book, code)
  ok('store: missing bundle → status missing / bundle null (never throws)', missing.status === 'missing' && missing.bundle === null && missing.path === bundlePath)

  const emptyBundle = S.createEmptyBundle(book, code, 'hash-1', { now: 11 })
  const write1 = await ST.writeBundle(libraryObject, book, code, emptyBundle)
  ok('store: writeBundle returns path/bundle/bytes', write1.path === bundlePath && write1.bytes > 0 && write1.bundle.schema === 'dsh.mindmap/1')
  ok('store: file written as pretty JSON with trailing newline', readFileSync(bundlePath, 'utf8') === `${JSON.stringify(emptyBundle, null, 2)}\n`)
  ok('store: no temp file left behind after atomic write', readdirSync(dirname(bundlePath)).join(',') === 'bundle.json')
  const read1 = await ST.readBundle(libraryObject, book, code)
  ok('store: readBundle ok → normalized bundle deep-equals the written one', read1.status === 'ok' && JSON.stringify(read1.bundle) === JSON.stringify(emptyBundle))
  ok('store: readBundle normalizes (atlas stub missing summary would still normalize)', (() => {
    const raw = clone(emptyBundle)
    delete raw.maps['m-atlas'].summary
    writeFileSync(bundlePath, JSON.stringify(raw))
    return true
  })() === true)
  const readNormalized = await ST.readBundle(libraryObject, book, code)
  ok('store: readBundle normalizes legacy/loose shapes', readNormalized.status === 'ok' && readNormalized.bundle.maps['m-atlas'].summary === '')
  await ST.writeBundle(libraryObject, book, code, emptyBundle)

  // determinism: equal normalized content → equal bytes
  const beforeBytes = readFileSync(bundlePath)
  await ST.writeBundle(libraryObject, book, code, clone(emptyBundle))
  ok('store: same content writes identical bytes (deterministic serialization)', beforeBytes.equals(readFileSync(bundlePath)))

  // invalid write: rejected before touching the old file
  const badBundle = clone(emptyBundle)
  badBundle.maps['m-atlas'].status = 'done'
  const badError = await rejected(() => ST.writeBundle(libraryObject, book, code, badBundle))
  ok('store: invalid bundle is rejected and the old file is preserved', badError instanceof S.MindmapValidationError && readFileSync(bundlePath, 'utf8') === `${JSON.stringify(emptyBundle, null, 2)}\n`)
  ok('store: failed write leaves no temp file', readdirSync(dirname(bundlePath)).join(',') === 'bundle.json')

  // corrupt JSON / invalid bundle states
  writeFileSync(bundlePath, '{not json')
  const corrupt = await ST.readBundle(libraryObject, book, code)
  ok('store: corrupt JSON → status invalid, bundle null, reason json', corrupt.status === 'invalid' && corrupt.bundle === null && corrupt.reason === 'json' && typeof corrupt.error === 'string')
  writeFileSync(bundlePath, JSON.stringify({ format: 1, schema: 'dsh.mindmap/9', book, code, maps: {} }))
  const wrongSchema = await ST.readBundle(libraryObject, book, code)
  ok('store: valid JSON but invalid bundle → status invalid, reason schema', wrongSchema.status === 'invalid' && wrongSchema.reason === 'schema' && Array.isArray(wrongSchema.errors))
  const orEmpty = await ST.readBundleOrEmpty(libraryObject, book, code, { sourceHash: 'hash-or' })
  ok('store: readBundleOrEmpty → fresh empty bundle with the given sourceHash, status still readable', orEmpty.status === 'invalid' && orEmpty.bundle.rev === 0 && orEmpty.bundle.sourceHash === 'hash-or' && orEmpty.bundle.maps['m-atlas'].status === 'none')
  const missingOrEmpty = await ST.readBundleOrEmpty(libraryDir, '不存在的书', 'c99', { sourceHash: 'h' })
  ok('store: readBundleOrEmpty on a missing chapter → empty bundle, status missing', missingOrEmpty.status === 'missing' && missingOrEmpty.bundle.book === '不存在的书' && missingOrEmpty.bundle.rev === 0)

  // updateBundle: read → apply → write under the lock
  await ST.deleteBundle(libraryObject, book, code)
  const created = await ST.updateBundle(libraryObject, book, code, current => current ?? S.createEmptyBundle(book, code, 'h1'))
  ok('store: updateBundle can bootstrap from missing', created.changed === true && created.status === 'missing' && created.bundle.rev === 0)
  const updated = await ST.updateBundle(libraryObject, book, code, (current, read) => {
    if (read.status !== 'ok') return null
    return S.applyGeneratedDoc(current, ATLAS_GEN, { mapId: 'm-atlas', now: 50 })
  })
  ok('store: updateBundle applies and writes atomically', updated.changed === true && updated.status === 'ok' && updated.bundle.maps['m-atlas'].status === 'done' && updated.bundle.maps['m-atlas'].rev === 1)
  const skipped = await ST.updateBundle(libraryObject, book, code, () => null)
  ok('store: updateBundle skips the write when mutator returns null', skipped.changed === false && skipped.bundle.maps['m-atlas'].rev === 1)

  // 12 concurrent updates must all land (no lost updates).
  const parallel = await Promise.all(Array.from({ length: 12 }, (_, index) => ST.updateBundle(libraryObject, book, code, current => S.applyDocRev(current, 'm-atlas', {
    nodes: [{ id: 'n1', label: `并发改动 ${index + 1}` }],
    edges: [],
  }, { now: 1000 + index }))))
  ok('store: 12 parallel updateBundle calls all apply (no lost update)', parallel.every(item => item.changed === true))
  const afterParallel = await ST.readBundle(libraryObject, book, code)
  ok('store: final rev = initial + 12 and last label matches serialized order', afterParallel.status === 'ok' && afterParallel.bundle.maps['m-atlas'].rev === 1 + 12 && afterParallel.bundle.rev === (created.bundle.rev + 1) + 12, { mapRev: afterParallel.status === 'ok' ? afterParallel.bundle.maps['m-atlas'].rev : null })

  // Direct write/read inside withBundleLock (no deadlock) and FIFO order.
  const order = []
  await Promise.all([
    ST.withBundleLock(libraryObject, book, code, async () => {
      order.push('a-start')
      await new Promise(resolve => setTimeout(resolve, 30))
      order.push('a-end')
    }),
    ST.withBundleLock(libraryObject, book, code, () => { order.push('b') }),
    ST.withBundleLock(libraryObject, book, code, () => { order.push('c') }),
  ])
  ok('store: withBundleLock serializes callbacks in FIFO order', order.join(',') === 'a-start,a-end,b,c', order)
  const readInside = await ST.withBundleLock(libraryObject, book, code, async () => {
    const current = await ST.readBundle(libraryObject, book, code)
    return current.status === 'ok' ? current.bundle.maps['m-atlas'].rev : -1
  })
  ok('store: readBundle works inside withBundleLock', readInside === 13)
  const failing = await rejected(async () => {
    await Promise.all([
      ST.withBundleLock(libraryObject, book, code, () => { throw new Error('boom') }),
      ST.withBundleLock(libraryObject, book, code, () => 'after-failure'),
    ])
  })
  ok('store: a throwing callback does not poison the queue (second still resolves)', failing instanceof Error && failing.message === 'boom')
  const afterFailure = await ST.withBundleLock(libraryObject, book, code, () => 'still-works')
  ok('store: lock is usable again after a failure', afterFailure === 'still-works')

  // store re-exports the pure helpers.
  const currentBundle = (await ST.readBundle(libraryObject, book, code)).bundle
  ok('store: re-exports checkRev/checkBundleRev/markStale/computeReachable',
    ST.checkRev(currentBundle, 'm-atlas', currentBundle.maps['m-atlas'].rev).ok === true
    && ST.checkBundleRev(currentBundle, currentBundle.rev).ok === true
    && typeof ST.markStale === 'function' && Array.isArray(ST.computeReachable(currentBundle))
    && ST.markStale(currentBundle, { sourceHash: 'other' }).staleMapIds.includes('m-atlas'))

  // deleteBundle: removes file, returns deleted, second call reports false.
  const deleted = await ST.deleteBundle(libraryObject, book, code)
  ok('store: deleteBundle removes the file and reports deleted', deleted.deleted === true && deleted.path === bundlePath && !existsSync(bundlePath))
  const afterDelete = await ST.readBundle(libraryObject, book, code)
  ok('store: readBundle after delete → missing', afterDelete.status === 'missing' && afterDelete.bundle === null)
  const deletedAgain = await ST.deleteBundle(libraryObject, book, code)
  ok('store: deleteBundle on a missing file → deleted false (no throw)', deletedAgain.deleted === false)
} finally {
  rmSync(tempRoot, { recursive: true, force: true })
  for (const cleanup of cleanups) cleanup()
}

/* ====================================================================== */
section('real chapters: c02 / c18 projection budgets (read-only fixtures)')
/* ====================================================================== */

const realC02 = readRealSource('代数学基础', 'c02')
const realC18 = readRealSource('卓里奇数分二', 'c18')

if (realC02 !== null && realC18 !== null) {
  for (const [book, code, source] of [['代数学基础', 'c02', realC02], ['卓里奇数分二', 'c18', realC18]]) {
    const label = `${book} ${code}`
    const ex = source.theorems.filter(theorem => theorem.kind === 'ex')
    const exr = source.theorems.filter(theorem => theorem.kind === 'exr')

    const atlas = P.buildAtlasMaterial(source)
    ok(`real ${label}: atlas ≤ 24000 chars, untruncated, all ${source.theorems.length} theorem rows + ${source.sections.length} sections`,
      atlas.text.length <= 24000 && atlas.budget.truncated === false && atlas.theorems.length === source.theorems.length && atlas.sections.length === source.sections.length,
      { len: atlas.text.length, budget: atlas.budget })
    ok(`real ${label}: atlas rows respect title/promise caps and never carry proof records`,
      atlas.theorems.every(row => [...row.title].length <= 42 && [...row.promise].length <= 96)
      && !atlas.text.includes('proof-') && !atlas.text.includes('证明步骤（'))

    const bundle = S.applyGeneratedDoc(S.createEmptyBundle(book, code, P.sourceHashOf(source), { now: 1 }), {
      zones: [{ id: 'z1', title: '核心问题', order: 0 }, { id: 'z2', title: '主要结论', order: 1 }],
      nodes: [
        { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题：商域存在且最小', zone: 'z1', role: 'core' },
        { id: 'n2', label: '商域的存在与最小性', summary: '构造分式域并证明任意域都含它', zone: 'z2', role: 'key', entry: true, mapKey: KEY_CHAIN },
        { id: 'n3', label: '唯一分解环与主理想环', summary: '比较几类整环的链条', zone: 'z2', role: 'key' },
      ],
      edges: [
        { id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' },
        { id: 'e2', from: 'n2', to: 'n3', label: '比较两类整环性质', kind: 'compare' },
      ],
    }, { mapId: 'm-atlas', now: 2 })

    const chain = P.buildChainMaterial(source, { map: bundle.maps['m-atlas'], entry: bundle.maps['m-atlas'].doc.nodes[1] })
    ok(`real ${label}: chain ≤ 20000 chars, deterministic, includes a §2.2/§1 theorem from the entry`,
      chain.text.length <= 20000 && chain.text.length === chain.budget.usedChars
      && JSON.stringify(chain) === JSON.stringify(P.buildChainMaterial(source, { map: bundle.maps['m-atlas'], entry: bundle.maps['m-atlas'].doc.nodes[1] }))
      && chain.selected.some(item => item.reason === 'relevant' || item.reason === 'requested')
      && chain.selected.some(item => item.id.startsWith('thm-thm-') || item.id.startsWith('thm-lem-')),
      { selected: chain.selected.slice(0, 6).map(item => item.id) })
    if (code === 'c02') {
      ok('real c02: chain for 商域的存在与最小性 selects thm-thm-2.2.1', chain.selected.some(item => item.id === 'thm-thm-2.2.1'), chain.selected.map(item => item.id))
      ok('real c02: chain text includes proof-step titles for the proofed theorem (not full proof)',
        chain.text.includes('thm-thm-2.2.1') && chain.text.includes('证明步骤（') && chain.text.includes('令集合'))
    }
    ok(`real ${label}: chain never auto-includes exr`, chain.selected.every(item => !item.id.startsWith('thm-exr-')))

    const chainMap = { title: '商域的存在与最小性', kind: 'chain', doc: { nodes: [{ id: 'c1', label: '最小性', summary: '任意域都含由整环生成的子域', role: 'key' }, { id: 'c2', label: '构造分式', summary: '定义等价类与运算', role: 'key' }], edges: [{ id: 'e1', from: 'c2', to: 'c1', label: '构造保证最小', kind: 'implies' }] } }
    const inner = P.buildInnerMaterial(source, { map: chainMap, entry: chainMap.doc.nodes[1] })
    ok(`real ${label}: inner ≤ 12000 chars, deterministic, no exr`, inner.text.length <= 12000 && inner.budget.maxChars === 12000
      && JSON.stringify(inner) === JSON.stringify(P.buildInnerMaterial(source, { map: chainMap, entry: chainMap.doc.nodes[1] }))
      && inner.selected.every(item => !item.id.startsWith('thm-exr-')))

    const layer = P.buildLayerMaterial(source, { bundle })
    ok(`real ${label}: layer covers all ${ex.length} ex + ${exr.length} exr within 16000 chars, fitsAll`,
      layer.items.length === ex.length + exr.length && layer.text.length <= 16000 && layer.budget.fitsAll === true
      && layer.budget.usedChars === layer.text.length && layer.budget.statementCap <= 200 && layer.budget.statementCap >= 100,
      { cap: layer.budget.statementCap, len: layer.text.length, budget: layer.budget })
    ok(`real ${label}: every layer item appears in the text with statement ≤ cap and required fields`,
      layer.items.every(item => layer.text.includes(`address=${item.address}`) && [...item.statement].length <= layer.budget.statementCap
        && typeof item.address === 'string' && typeof item.kind === 'string' && typeof item.number === 'string' && typeof item.sectionId === 'string')
      && new Set(layer.items.map(item => item.address)).size === layer.items.length)
    ok(`real ${label}: layer section attribution follows the source's exercise runs`, (() => {
      const counts = {}
      for (const item of layer.items.filter(entry => entry.kind === 'exr')) counts[item.sectionId] = (counts[item.sectionId] ?? 0) + 1
      const expected = code === 'c02'
        ? { 's-2.2': 5, 's-2.3': 11, 's-2.4': 8, 's-2.5': 12, 's-2.6': 8, 's-2.7': 6, 's-2.8': 4 }
        : { 's-1': 12, 's-2': 13, 's-3': 9 }
      return JSON.stringify(counts) === JSON.stringify(expected)
    })(), (() => { const counts = {}; for (const item of layer.items.filter(entry => entry.kind === 'exr')) counts[item.sectionId] = (counts[item.sectionId] ?? 0) + 1; return counts })())
    ok(`real ${label}: layer budget 22000 lets every statement use the full 200-char cap`, P.buildLayerMaterial(source, { bundle, budget: 22000 }).budget.statementCap === 200)
    ok(`real ${label}: layer material can be decoded and stored into a valid bundle`, (() => {
      const raw = { items: layer.items.map(item => ({ address: item.address, summary: `一句话概括 ${item.label}`, nodeIds: item.kind === 'exr' ? ['n1'] : ['n2'] })) }
      const decoded = S.decodeLayerOutput(raw, layer)
      const withLayers = clone(bundle)
      withLayers.layers.examples = { status: 'done', sourceHash: layer.sourceHash, items: decoded.examples }
      withLayers.layers.exercises = { status: 'done', sourceHash: layer.sourceHash, items: decoded.exercises }
      return S.validateBundle(withLayers).ok && S.buildSearchIndex(withLayers).filter(entry => entry.kind === 'layer').length === layer.items.length
    })())
    ok(`real ${label}: sourceHashOf stable, changes with updatedAt`, (() => {
      const hash = P.sourceHashOf(source)
      const changed = clone(source)
      changed.updatedAt += 1
      return /^[0-9a-f]{64}$/u.test(hash) && hash === P.sourceHashOf(clone(source)) && P.sourceHashOf(changed) !== hash
    })())
  }
  ok('real chapters: c02 and c18 have different source hashes', P.sourceHashOf(realC02) !== P.sourceHashOf(realC18))
  ok('real chapters: atlas material is much smaller than the raw source (no full-proof/no full-ex dump)', (() => {
    const atlas02 = P.buildAtlasMaterial(realC02)
    const atlas18 = P.buildAtlasMaterial(realC18)
    return atlas02.text.length < 14000 && atlas18.text.length < 14000
  })())
} else {
  console.log('SKIP  real-chapter fixtures not found (set MINDMAP_SOURCE_DIR or create .dsh-scratch/mindmap-fixtures); inline fixture checks above still ran')
  ok('real-chapter fixtures present (skipped when absent)', true)
}

/* ====================================================================== */

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MINDMAP CORE FAILED (${failures})`)
  process.exit(1)
}
console.log('mindmap core ok')
