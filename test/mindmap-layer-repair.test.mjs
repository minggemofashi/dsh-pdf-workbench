/**
 * Real-model hardening (2026-12-19): the layer prompt's one observed failure.
 *
 * On the real c02 run the model dropped the `-s2.x` suffix of some exercise
 * addresses and wrote the bare id for every question of that number, e.g.
 * `thm-exr-5` four times instead of `thm-exr-5-s2.4` … `thm-exr-5-s2.7`.
 * `parseLayerOutput` now repairs that ONLY when the mapping is provably
 * lossless (same item count, same multiset of bases, every surplus occurrence
 * matched to a missing suffixed address); every other duplicate/missing shape
 * must still be rejected exactly as before.
 *
 *   node test/mindmap-layer-repair.test.mjs
 *
 * @module dsh-pdf-workbench/test/mindmap-layer-repair
 */
import * as S from '../packages/math-figure/src/mindmap/schema.js'
import * as G from '../packages/math-figure/src/mindmap/guide.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** A tiny material shaped like the real c02 layers (32 ex + 54 exr -> 5 items here). */
const material = {
  kind: 'layer',
  items: [
    { address: 'thm-exr-5', kind: 'exr', number: '5', label: '习题 2.2 · 5', sectionId: 's-2.2', statement: 'a', summary: '' },
    { address: 'thm-exr-5-s2.4', kind: 'exr', number: '5', label: '习题 2.4 · 5', sectionId: 's-2.4', statement: 'b', summary: '' },
    { address: 'thm-exr-5-s2.5', kind: 'exr', number: '5', label: '习题 2.5 · 5', sectionId: 's-2.5', statement: 'c', summary: '' },
    { address: 'thm-exr-5-s2.6', kind: 'exr', number: '5', label: '习题 2.6 · 5', sectionId: 's-2.6', statement: 'd', summary: '' },
    { address: 'thm-exr-5-s2.7', kind: 'exr', number: '5', label: '习题 2.7 · 5', sectionId: 's-2.7', statement: 'e', summary: '' },
  ],
  nodes: [],
}

const baseRaw = () => ({
  items: [
    { address: 'thm-exr-5', summary: 'A：短 id 的第一处（真正的 2.2 题）', nodeIds: [] },
    { address: 'thm-exr-5', summary: 'B：2.4 的题', nodeIds: [] },
    { address: 'thm-exr-5', summary: 'C：2.5 的题', nodeIds: [] },
    { address: 'thm-exr-5', summary: 'D：2.6 的题', nodeIds: [] },
    { address: 'thm-exr-5', summary: 'E：2.7 的题', nodeIds: [] },
  ],
})

/* ---------------------------------------------------- the lossless repair -- */

{
  const parsed = S.validateLayerOutput(baseRaw(), material)
  ok('the observed real-model shape (one bare id reused for all section variants) is repaired',
    parsed.ok === true && parsed.items.length === 5, { errors: parsed.errors })
  ok('the repair is surfaced as one warning, not silent',
    parsed.warnings.length === 1 && parsed.warnings[0].code === 'repaired-address' && /4/.test(parsed.warnings[0].message), parsed.warnings)
  const byAddress = new Map(parsed.items.map(item => [item.address, item]))
  ok('the first occurrence keeps the bare address; the repeats take the missing suffixed addresses in material (section) order',
    byAddress.get('thm-exr-5')?.summary.startsWith('A：')
    && byAddress.get('thm-exr-5-s2.4')?.summary.startsWith('B：')
    && byAddress.get('thm-exr-5-s2.5')?.summary.startsWith('C：')
    && byAddress.get('thm-exr-5-s2.6')?.summary.startsWith('D：')
    && byAddress.get('thm-exr-5-s2.7')?.summary.startsWith('E：'),
    [...byAddress.values()].map(item => `${item.address}=${item.summary.slice(0, 1)}`))
  ok('repaired items take kind/label/section from the material slot they were mapped onto',
    byAddress.get('thm-exr-5-s2.6')?.kind === 'exr' && byAddress.get('thm-exr-5-s2.6')?.sectionId === 's-2.6'
    && byAddress.get('thm-exr-5-s2.6')?.label === '习题 2.6 · 5'
    && byAddress.get('thm-exr-5-s2.6')?.id === 'thm-exr-5-s2.6',
    byAddress.get('thm-exr-5-s2.6'))
  ok('decoded items are sorted back into material order and split by kind',
    parsed.items.map(item => item.address).join(',') === 'thm-exr-5,thm-exr-5-s2.4,thm-exr-5-s2.5,thm-exr-5-s2.6,thm-exr-5-s2.7'
    && parsed.examples.length === 0 && parsed.exercises.length === 5,
    parsed.items.map(item => item.address))
  ok('the throwing wrapper also returns the repaired items', (() => {
    try {
      const decoded = S.decodeLayerOutput(baseRaw(), material)
      return decoded.items.length === 5 && decoded.items[1].address === 'thm-exr-5-s2.4'
    } catch { return false }
  })())
}

/* ------------------------------------- the opposite real mistake (added suffix) -- */

{
  // Second real c02 layer reply: the model wrote thm-exr-8-s2.3 / thm-exr-9-s2.3
  // for the material's bare thm-exr-8 / thm-exr-9 (which sit in section s-2.3).
  const material3 = {
    kind: 'layer',
    items: [
      { address: 'thm-exr-8', kind: 'exr', number: '8', label: '习题 2.3 · 8', sectionId: 's-2.3', statement: 'a' },
      { address: 'thm-exr-9', kind: 'exr', number: '9', label: '习题 2.3 · 9', sectionId: 's-2.3', statement: 'b' },
      { address: 'thm-exr-1-s2.3', kind: 'exr', number: '1', label: '习题 2.3 · 1', sectionId: 's-2.3', statement: 'c' },
    ],
    nodes: [],
  }
  const raw = {
    items: [
      { address: 'thm-exr-8-s2.3', summary: 'A', nodeIds: [] },
      { address: 'thm-exr-9-s2.3', summary: 'B', nodeIds: [] },
      { address: 'thm-exr-1-s2.3', summary: 'C', nodeIds: [] },
    ],
  }
  const parsed = S.validateLayerOutput(raw, material3)
  ok('a suffix ADDED to a bare address (thm-exr-8-s2.3 -> thm-exr-8) is repaired when the bare address is missing',
    parsed.ok === true && parsed.items.length === 3
    && parsed.items[0].address === 'thm-exr-8' && parsed.items[0].summary === 'A'
    && parsed.items[1].address === 'thm-exr-9' && parsed.items[1].summary === 'B'
    && parsed.items[2].address === 'thm-exr-1-s2.3' && parsed.items[2].summary === 'C'
    && parsed.warnings.some(w => w.code === 'repaired-address'),
    { errors: parsed.errors, items: parsed.items.map(i => i.address), warnings: parsed.warnings })

  const conflict = {
    items: [
      { address: 'thm-exr-8-s2.3', summary: 'stray', nodeIds: [] },
      { address: 'thm-exr-8', summary: 'A', nodeIds: [] },
      { address: 'thm-exr-9', summary: 'B', nodeIds: [] },
    ],
  }
  const conflictParsed = S.validateLayerOutput(conflict, material3)
  ok('an added suffix whose bare form is already present is NOT merged (unknown-address stays)',
    conflictParsed.ok === false && conflictParsed.errors.some(e => e.code === 'unknown-address')
    && conflictParsed.errors.some(e => e.code === 'missing-layer-item'), conflictParsed.errors.map(e => e.code))
}

/* ------------------------------------------- shapes that must NOT repair -- */

{
  // Two bases, each with one suffixed sibling. The raw answer repeats the bare
  // 5 three times (surplus 2) while only ONE 5-suffixed address is missing; the
  // 6-suffixed address is missing too but has no duplicate. Not lossless ->
  // must be rejected, never guessed.
  const material2 = {
    kind: 'layer',
    items: [
      { address: 'thm-exr-5', kind: 'exr', number: '5', label: 'A', sectionId: 's-2.2', statement: 'a' },
      { address: 'thm-exr-5-s2.4', kind: 'exr', number: '5', label: 'B', sectionId: 's-2.4', statement: 'b' },
      { address: 'thm-exr-6', kind: 'exr', number: '6', label: 'C', sectionId: 's-2.2', statement: 'c' },
      { address: 'thm-exr-6-s2.4', kind: 'exr', number: '6', label: 'D', sectionId: 's-2.4', statement: 'd' },
    ],
    nodes: [],
  }
  const surplusMismatch = {
    items: [
      { address: 'thm-exr-5', summary: 'A', nodeIds: [] },
      { address: 'thm-exr-5', summary: 'B', nodeIds: [] },
      { address: 'thm-exr-5', summary: 'C', nodeIds: [] },
      { address: 'thm-exr-6', summary: 'D', nodeIds: [] },
    ],
  }
  const parsed = S.validateLayerOutput(surplusMismatch, material2)
  ok('a duplicate whose surplus does not equal the missing suffixes is still rejected',
    parsed.ok === false && parsed.errors.some(e => e.code === 'duplicate-address')
    && parsed.errors.some(e => e.code === 'missing-layer-item'),
    parsed.errors.map(e => `${e.path}:${e.code}`))

  const wrongBase = baseRaw()
  wrongBase.items[4] = { address: 'thm-exr-6', summary: 'x', nodeIds: [] }
  const p2 = S.validateLayerOutput(wrongBase, material)
  ok('an unknown address is never repaired (the normal unknown-address error stays)',
    p2.ok === false && p2.errors.some(e => e.code === 'unknown-address'), p2.errors.map(e => e.code))

  const missingUnrelated = {
    items: [
      { address: 'thm-exr-5', summary: 'A', nodeIds: [] },
      { address: 'thm-exr-5', summary: 'B', nodeIds: [] },
      { address: 'thm-exr-5', summary: 'C', nodeIds: [] },
      { address: 'thm-exr-6-s2.4', summary: 'D', nodeIds: [] },
    ],
  }
  const p3 = S.validateLayerOutput(missingUnrelated, material2)
  ok('when the missing suffix set does not match the repeated bases it is still rejected',
    p3.ok === false && p3.errors.some(e => e.code === 'duplicate-address')
    && p3.errors.some(e => e.code === 'missing-layer-item'), p3.errors.map(e => e.code))

  const extra = baseRaw()
  extra.items.push({ address: 'thm-exr-5-s2.4', summary: 'extra', nodeIds: [] })
  const p4 = S.validateLayerOutput(extra, material)
  ok('an extra item (wrong count) is not repaired', p4.ok === false, p4.errors.map(e => e.code))

  // A completely clean output keeps zero warnings.
  const clean = S.validateLayerOutput({
    items: material.items.map(item => ({ address: item.address, summary: 'ok', nodeIds: [] })),
  }, material)
  ok('a correct answer is untouched and carries no repair warning', clean.ok === true && clean.warnings.length === 0, clean.warnings)
}

/* ------------------------------------------------------- prompt guardrail -- */

{
  const prompt = G.buildLayerPrompt(material)
  ok('the layer prompt names the suffix trap explicitly (both system and user)',
    prompt.system.includes('thm-exr-5-s2.4') && prompt.system.includes('不得') && prompt.user.includes('thm-exr-5-s2.4')
    && prompt.user.includes('带节后缀') && prompt.user.includes('照抄'),
    { systemHas: prompt.system.includes('thm-exr-5-s2.4'), userHas: prompt.user.includes('thm-exr-5-s2.4') })
  ok('the generator prompt version moved past mm-p1 (a prompt change must mark old bundles stale)',
    S.MINDMAP_GENERATOR.promptVersion !== 'mm-p1' && G.PROMPT_VERSION === S.MINDMAP_GENERATOR.promptVersion,
    { generator: S.MINDMAP_GENERATOR.promptVersion, guide: G.PROMPT_VERSION })
  ok('nodeIds still cannot point at a non-provided node after a repair',
    (() => {
      const bad = baseRaw()
      bad.items[1].nodeIds = ['n1']
      return S.validateLayerOutput(bad, material).ok === false
    })())
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MINDMAP LAYER REPAIR FAILED (${failures})`)
  process.exit(1)
}
console.log('mindmap layer repair ok')
