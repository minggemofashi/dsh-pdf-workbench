/**
 * Exercise-bank metadata and galaxy geometry (2026-12-16).
 *
 *   node test/exercise-catalog.test.mjs
 *
 * Pure contracts behind the new exercise page: the additive `.catalog.json`
 * name/shape, the 20 fixed mystery templates, first-generation-wins merging,
 * stable galaxy seeds/count changes, 1–10 ring geometry, and 10-question
 * galaxy pagination. No network, no real library, only a tiny temp sidecar.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CATALOG_FORMAT,
  CATALOG_TAGS_MAX,
  CATALOG_TITLE_MAX,
  MYSTERY_TEMPLATES,
  MYSTERY_TEMPLATE_COUNT,
  catalogNameOf,
  createCatalog,
  ensureCatalogGalaxy,
  galaxyPagesOf,
  makeMysterySummary,
  mergeCatalog,
  mysterySummaryOf,
  normalizeCatalogItem,
  normalizeTags,
  parseCatalog,
  readCatalog,
} from '../src/host/exercise-catalog.js'
import { galaxyLayout, galaxySlotOf } from '../src/host/exercise-galaxy.js'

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
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* ---------------------------------------------------------------- naming -- */
ok('the catalog sidecar replaces .md and .markdown',
  catalogNameOf('一本书 习题一 解答.md') === '一本书 习题一 解答.catalog.json'
  && catalogNameOf('a.markdown') === 'a.catalog.json'
  && catalogNameOf('a.MD') === 'a.catalog.json')
ok('non-Markdown names have no catalog sidecar',
  catalogNameOf('a.html') === '' && catalogNameOf('') === '' && catalogNameOf(null) === '')

/* --------------------------------------------------------------- templates -- */
ok('there are exactly 20 fixed mystery templates', MYSTERY_TEMPLATE_COUNT === 20 && MYSTERY_TEMPLATES.length === 20,
  MYSTERY_TEMPLATES.length)
ok('the 20 templates are distinct one-line strings',
  new Set(MYSTERY_TEMPLATES).size === 20 && MYSTERY_TEMPLATES.every(text => !/[\r\n]/u.test(text)))
const example = mysterySummaryOf(1, ['渐近展开', '定义'])
ok('template 1 reproduces the agreed example sentence', example === '一份危险的渐近展开定义题', example)
ok('a trailing 题 on a tag is not doubled', mysterySummaryOf(1, ['证明题']) === '一份危险的证明题',
  mysterySummaryOf(1, ['证明题']))
ok('all 20 templates fill their tag slots for normal tags',
  MYSTERY_TEMPLATES.every((_, index) => {
    const summary = mysterySummaryOf(index + 1, ['渐近展开', '定义'])
    return summary !== '' && !summary.includes('{') && !summary.includes('}')
      && summary.includes('渐近展开') && !/[\r\n]/u.test(summary)
  }))
ok('missing tags or an out-of-range template produce no summary',
  mysterySummaryOf(1, []) === '' && mysterySummaryOf(1, null) === ''
  && mysterySummaryOf(0, ['极限']) === '' && mysterySummaryOf(21, ['极限']) === '')

const madeA = makeMysterySummary({ address: 'thm-exr-1', shortTitle: '渐近展开', tags: ['渐近展开', '定义'] })
const madeB = makeMysterySummary({ address: 'thm-exr-1', shortTitle: '渐近展开', tags: ['渐近展开', '定义'] })
same('script-made summary is deterministic for one problem', madeA, madeB)
ok('script-made summary picks 1–20 and contains only script wording',
  madeA.summaryTemplate >= 1 && madeA.summaryTemplate <= 20 && madeA.summary === mysterySummaryOf(madeA.summaryTemplate, ['渐近展开', '定义']))
ok('a different problem identity can choose a different template or wording',
  Array.from({ length: 8 }, (_, index) => makeMysterySummary({
    address: `thm-exr-${index + 1}`, shortTitle: `短题${index}`, tags: ['极限'],
  }).summary).some(text => text !== makeMysterySummary({ address: 'thm-exr-1', shortTitle: '短题0', tags: ['极限'] }).summary))

/* --------------------------------------------------------------- metadata -- */
same('tags are trimmed, de-duplicated and capped at three',
  normalizeTags([' 极限 ', '极限', '', '证明', '定义', '多余']), ['极限', '证明', '定义'])
ok('tag count is capped', normalizeTags(['a', 'b', 'c', 'd']).length === CATALOG_TAGS_MAX)
ok('an over-long title is clipped by code point', Array.from(normalizeCatalogItem({
  address: 'thm-exr-1', shortTitle: '题'.repeat(80),
}).shortTitle).length === CATALOG_TITLE_MAX)
ok('stars outside 1–5 and non-integers become missing (0)',
  [0, 6, 2.5, 'x', null].every(value => normalizeCatalogItem({ address: 'thm-exr-1', stars: value }).stars === 0)
  && normalizeCatalogItem({ address: 'thm-exr-1', stars: 4 }).stars === 4)
ok('an item without a P4 address is refused', normalizeCatalogItem({ shortTitle: 'x' }) === null)

/* ------------------------------------------------------------- parse/read -- */
const valid = {
  format: CATALOG_FORMAT,
  book: '书',
  code: 'c01',
  items: [
    { address: 'thm-exr-1', shortTitle: '极限', stars: 4, tags: ['极限', '证明'], summary: '一份危险的极限题', summaryTemplate: 1 },
    { address: 'bad address!', shortTitle: '不许' },
    { address: 'thm-exr-2', shortTitle: '重复地址', stars: 2, tags: ['计算'], summary: '一条已存的句子', summaryTemplate: 3 },
    { address: 'thm-exr-1', shortTitle: '第二次', stars: 1 },
  ],
  galaxy: { seed: 'abcdef0123456789', layoutCount: 2 },
}
const parsed = parseCatalog(JSON.stringify(valid), { book: '书', code: 'c01' })
ok('a valid catalog keeps usable items and drops malformed/duplicate ones',
  parsed !== null && parsed.items.length === 2 && parsed.items[0].shortTitle === '极限'
  && parsed.items[1].shortTitle === '重复地址')
ok('a foreign book/chapter, other format or bad JSON is ignored whole',
  parseCatalog(JSON.stringify(valid), { book: '别的书', code: 'c01' }) === null
  && parseCatalog(JSON.stringify({ ...valid, format: 2 }), { book: '书', code: 'c01' }) === null
  && parseCatalog('{oops', { book: '书', code: 'c01' }) === null)
ok('an invalid seed or count discards only the galaxy block',
  parseCatalog(JSON.stringify({ ...valid, galaxy: { seed: 'x', layoutCount: 2 } }), { book: '书', code: 'c01' }).galaxy === null
  && parseCatalog(JSON.stringify({ ...valid, galaxy: { seed: 'abcdef0123456789', layoutCount: -1 } }), { book: '书', code: 'c01' }).galaxy === null)

const temp = await mkdtemp(join(tmpdir(), 'pdfdesk-catalog-'))
try {
  const path = join(temp, '题.catalog.json')
  await writeFile(path, JSON.stringify(valid), 'utf8')
  const read = await readCatalog(path, { book: '书', code: 'c01' })
  ok('readCatalog loads its own sidecar and refuses a foreign/missing one',
    read !== null && read.items.length === 2
    && (await readCatalog(join(temp, '没有.json'), { book: '书', code: 'c01' })) === null
    && (await readCatalog(path, { book: '别的', code: 'c01' })) === null)
} finally {
  await rm(temp, { recursive: true, force: true })
}

/* -------------------------------------------------------------- merging -- */
let current = createCatalog('书', 'c01', 'seed00000001')
const fresh1 = [{
  address: 'thm-exr-1', shortTitle: '危险的极限', stars: 4, tags: ['极限', '证明'],
  summary: '模型越权写的摘要', summaryTemplate: 19,
}]
let merged = mergeCatalog(current, fresh1, {
  book: '书', code: 'c01', knownAddresses: ['thm-exr-1', 'thm-exr-2'], seed: 'seed00000001', count: 2,
})
ok('first merge adds metadata and records the initial galaxy seed/count',
  merged.changed && merged.catalog.items.length === 1
  && merged.catalog.items[0].shortTitle === '危险的极限'
  && merged.catalog.items[0].stars === 4
  && merged.catalog.galaxy.seed === 'seed00000001' && merged.catalog.galaxy.layoutCount === 2)
ok('the model-supplied sentence is ignored; the script builds it from tags and persists its template',
  merged.catalog.items[0].summary !== '模型越权写的摘要'
  && merged.catalog.items[0].summaryTemplate >= 1 && merged.catalog.items[0].summaryTemplate <= 20
  && merged.catalog.items[0].summary === mysterySummaryOf(merged.catalog.items[0].summaryTemplate, ['极限', '证明']))
const firstText = JSON.stringify(merged.catalog)
merged = mergeCatalog(merged.catalog, [{
  address: 'thm-exr-1', shortTitle: '另一个标题', stars: 1, tags: ['计算'],
}], { book: '书', code: 'c01', knownAddresses: ['thm-exr-1'], count: 2 })
ok('regeneration never overwrites a fixed title/stars/tags/summary',
  JSON.stringify(merged.catalog) === firstText && merged.changed === false)
merged = mergeCatalog(merged.catalog, [{
  address: 'thm-exr-2', shortTitle: '第二条', stars: 2, tags: ['计算'],
}, {
  address: 'thm-exr-99', shortTitle: '范围外', stars: 5, tags: ['多余'],
}], { book: '书', code: 'c01', knownAddresses: ['thm-exr-1', 'thm-exr-2'], count: 2 })
ok('a later merge fills a new known address, ignores an out-of-group address and keeps the old item',
  merged.changed && merged.catalog.items.length === 2
  && merged.catalog.items[0].shortTitle === '危险的极限'
  && merged.catalog.items[1].shortTitle === '第二条'
  && merged.catalog.items.every(item => item.address !== 'thm-exr-99'))

current = { ...merged.catalog, items: [{ ...merged.catalog.items[0], stars: 0 }] }
const filled = mergeCatalog(current, [{ address: 'thm-exr-1', stars: 5, shortTitle: '企图改写' }], {
  book: '书', code: 'c01', knownAddresses: ['thm-exr-1'], count: 2,
})
ok('only a missing field is filled; the existing title stays fixed',
  filled.catalog.items[0].stars === 5 && filled.catalog.items[0].shortTitle === '危险的极限')

/* --------------------------------------------------------- galaxy state -- */
const g1 = ensureCatalogGalaxy(createCatalog('书', 'c01', 'seed00000001'), 8, { book: '书', code: 'c01' })
ok('ensureCatalogGalaxy records the first count and keeps the generated seed',
  g1.catalog.galaxy.seed === 'seed00000001' && g1.catalog.galaxy.layoutCount === 8 && g1.changed)
const g2 = ensureCatalogGalaxy(g1.catalog, 8)
ok('the same count leaves the galaxy state unchanged', g2.changed === false
  && JSON.stringify(g2.catalog) === JSON.stringify(g1.catalog))
const g3 = ensureCatalogGalaxy(g2.catalog, 9)
ok('a changed question count updates only the layout count; the seed is kept forever',
  g3.changed && g3.catalog.galaxy.seed === 'seed00000001' && g3.catalog.galaxy.layoutCount === 9)
const left = mergeCatalog(createCatalog('书', 'c01', 'seed00000001'), [{ address: 'thm-exr-1', shortTitle: 'x' }], {
  book: '书', code: 'c01', count: 3, seed: 'seed00000001',
}).catalog
const right = mergeCatalog(left, [{ address: 'thm-exr-1', shortTitle: 'y' }], {
  book: '书', code: 'c01', seed: 'seed00000001', count: 4,
}).catalog
ok('mergeCatalog bumps layoutCount when the caller count changes',
  left.galaxy.layoutCount === 3 && right.galaxy.layoutCount === 4 && right.galaxy.seed === 'seed00000001')

/* ------------------------------------------------------------- pagination -- */
same('0 questions have no galaxy page', galaxyPagesOf(0), [])
same('8 questions are one page with indexes 0–7',
  galaxyPagesOf(8), [{ pageIndex: 0, start: 0, end: 8, indexes: [0, 1, 2, 3, 4, 5, 6, 7] }])
ok('10 questions stay on one page, 11 open a second',
  galaxyPagesOf(10).length === 1 && galaxyPagesOf(11).length === 2
  && galaxyPagesOf(11)[1].indexes[0] === 10 && galaxyPagesOf(11)[1].indexes.length === 1)
ok('21 questions become three pages, the last holding one',
  galaxyPagesOf(21).length === 3 && galaxyPagesOf(21)[2].indexes.length === 1
  && galaxyPagesOf(21)[2].indexes[0] === 20)
ok('the `*` slot is one-based and wraps every ten',
  galaxySlotOf(0) === 0 && galaxySlotOf(9) === 9 && galaxySlotOf(10) === 0 && galaxySlotOf(17) === 7)

/* --------------------------------------------------------------- geometry -- */
const eight = galaxyLayout('seed00000001', 8)
ok('one question means exactly one ring and one planet geometry',
  eight.rings.length === 8 && eight.rings.every((ring, index) => ring.index === index))
same('same seed and count give the exact same geometry', galaxyLayout('seed00000001', 8), eight)
ok('a different seed changes the galaxy', JSON.stringify(galaxyLayout('seed00000002', 8)) !== JSON.stringify(eight))
const nine = galaxyLayout('seed00000001', 9)
ok('a changed count re-lays the rings (not just appends)',
  nine.rings.length === 9 && JSON.stringify(nine.rings[0]) !== JSON.stringify(eight.rings[0]))
ok('rings grow from the inner to the outer edge',
  eight.rings.every((ring, index) => index === 0 || ring.rx >= eight.rings[index - 1].rx))
ok('every ring and planet fits inside the 1000×680 viewBox',
  eight.rings.every(ring => ring.x > 30 && ring.x < 970 && ring.y > 30 && ring.y < 650
    && ring.rx > 0 && ring.ry > 0 && ring.rx <= 460 && ring.ry < 300))
ok('one-ring and ten-ring pages are both valid',
  galaxyLayout('seed00000001', 1).rings.length === 1
  && galaxyLayout('seed00000001', 10).rings.length === 10
  && galaxyLayout('seed00000001', 99).rings.length === 10)
ok('the decorative star field is deterministic and varied',
  eight.stars.length === 58 && eight.stars.every(star => star.x >= 0 && star.x <= 1000 && star.y >= 0 && star.y <= 680)
  && new Set(eight.stars.map(star => star.x)).size > 25)
let tightest = Number.POSITIVE_INFINITY
for (let seedIndex = 0; seedIndex < 40; seedIndex += 1) {
  for (let count = 1; count <= 10; count += 1) {
    const rings = galaxyLayout(`separation-${seedIndex}`, count).rings
    for (let left = 0; left < rings.length; left += 1) {
      for (let right = left + 1; right < rings.length; right += 1) {
        tightest = Math.min(tightest, Math.hypot(rings[left].x - rings[right].x, rings[left].y - rings[right].y))
      }
    }
  }
}
ok('planet centres keep at least 118 viewBox units between them, so the small selection frames never overlap',
  tightest >= 118, tightest)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
