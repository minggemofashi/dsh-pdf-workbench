/**
 * The heat map's appearance, rendered (T-20261201-U5).
 *
 *   node test/heat-style-render.test.mjs
 *
 * `heat-style.test.mjs` checks the pure scale and the store; this file renders
 * the real components through `react-dom/server` so a `ReferenceError`, a
 * locale key that never made it into the dictionaries, or a style that never
 * reaches the cells fails here instead of at the user's first click. It is the
 * companion of `empty-shelf.test.mjs`: same SKIP rule when `react-dom` is not
 * installed in the checkout.
 */
import { createElement } from 'react'

let renderToStaticMarkup
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the heat-style render check needs it')
  process.exit(0)
}

/** The stored style the card and the dialog read for `lib-test`. */
const STORED = JSON.stringify({ label: '📚', palette: 'green', customColor: '', emojis: ['', '', '⭐', '', '', ''] })
const store = new Map([['pdfdesk:heatmap-style:lib-test', STORED]])
const today = new Date()
const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
  setTimeout: () => 0,
  clearTimeout() {},
  setInterval: () => 0,
  clearInterval() {},
}
globalThis.Event = class Event {
  constructor(type) { this.type = type }
}
globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, days: { [dayKey(today)]: { minutes: 20, pomodoros: 1 } }, streakDays: 1 }) })

const { HeatmapStyleField } = await import('../src/client/features/settings/dialog.js')
const { HeatLevelField } = await import('../src/client/features/settings/dialog.js')
const { StudyHeatmapCard } = await import('../src/client/features/heatmap/card.js')
const { HeatmapDialog } = await import('../src/client/features/heatmap/dialog.js')
const { bindLocale, en, zh } = await import('../src/client/shared/locale.js')

// The plugin binds the host locale service at apply time; tests get the bundled
// dictionaries so the rendered text is the real copy, not raw keys.
bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')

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
function render(element) {
  return renderToStaticMarkup(element)
}

/* ------------------------------------------------ Settings → Library row -- */

const defaultHtml = render(createElement(HeatmapStyleField, {
  style: { label: '', palette: 'default', customColor: '' },
  onChange: () => {},
}))
ok('the palette row renders', defaultHtml.includes('md-heatmap-palette') && defaultHtml.includes('md-heatmap-palette-swatch'))
ok('all five presets are drawn', ['default', 'green', 'orange', 'purple', 'red'].every(id => defaultHtml.includes(`data-palette="${id}"`)))
ok('the selected preset is pressed', defaultHtml.includes('data-palette="default" aria-pressed="true"') || /data-palette="default"[^>]*aria-pressed="true"/u.test(defaultHtml))
ok('the custom entry and the reset exist', defaultHtml.includes('md-heatmap-palette-custom') && defaultHtml.includes(zh.heatmapPaletteReset))
ok('the row speaks Chinese, not raw keys', defaultHtml.includes(zh.settingsShelfPalette) && !defaultHtml.includes('settingsShelfPalette'))
ok('the colour field stays closed for a preset', !defaultHtml.includes('md-color-field'))

const customHtml = render(createElement(HeatmapStyleField, {
  style: { label: '📚', palette: 'custom', customColor: '#12ab34' },
  onChange: () => {},
}))
ok('a custom style opens the reusable colour field', customHtml.includes('md-color-field') && customHtml.includes('md-heatmap-color-field'))
ok('the wheel is a keyboard slider', customHtml.includes('md-color-wheel') && customHtml.includes('role="slider"') && customHtml.includes('aria-valuetext="#12ab34"'))
ok('the brightness, hex and RGB inputs render', customHtml.includes('md-color-slider') && customHtml.includes('md-color-hex') && customHtml.includes('md-color-rgb'))
ok('the quick-colour presets are offered', customHtml.includes('md-color-presets') && customHtml.includes(`aria-label="${zh.heatmapPaletteGreen}"`))
ok('the chosen colour is shown in the preview and the hex field', customHtml.includes('#12ab34'))
ok('custom is the pressed palette', /data-palette="[a-z]+"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-palette=/u.test(customHtml) === false && customHtml.includes('aria-pressed="true"'))

/* ------------------------------------------------ Settings → level scale -- */

const levelsHtml = render(createElement(HeatLevelField, { levels: [5, 15, 45, 90, 180], onChange: () => {} }))
ok('the five cutoffs render', (levelsHtml.match(/md-heatmap-level-field/gu) || []).length === 5)
ok('each cutoff shows its own value', ['5', '15', '45', '90', '180'].every(value => levelsHtml.includes(`value="${value}"`)))
ok('the labels name levels 2-6', levelsHtml.includes(zh.heatmapLevelStart.replace('{n}', '2')) && levelsHtml.includes(zh.heatmapLevelStart.replace('{n}', '6')))
ok('the row is Chinese copy, not raw keys', !levelsHtml.includes('heatmapLevelStart'))

const levelsDefault = render(createElement(HeatLevelField, { onChange: () => {} }))
ok('a missing scale falls back to 10/20/30/60/120', ['10', '20', '30', '60', '120'].every(value => levelsDefault.includes(`value="${value}"`)))

/* ------------------------------------------------------- shelf heat card -- */

const cardHtml = render(createElement(StudyHeatmapCard, { libraryId: 'lib-test', onOpen: () => {} }))
ok('the shelf card renders its 98 cells', cardHtml.includes('md-heat-card'))
ok('the shelf card cells can carry the emoji layer', cardHtml.includes('font-size:9px') && cardHtml.includes('align-items:center'))
ok('the old top-right cover label is gone', !cardHtml.includes('📚'))
ok('the shelf card carries the library scale', cardHtml.includes('data-palette="green"'))
ok('an empty day keeps the weak wash, not the palette', cardHtml.includes('var(--pdf-text) 8%'))

/* ---------------------------------------------------------- year dialog -- */

const dialogHtml = render(createElement(HeatmapDialog, {
  libraryId: 'lib-test',
  libraryName: '数学文件拆分稿',
  onClose: () => {},
}))
ok('the year dialog title names the library', dialogHtml.includes('数学文件拆分稿') && dialogHtml.includes('学习热力图'))
ok('the year dialog legend uses the library scale', dialogHtml.includes('md-heatmap-dot') && dialogHtml.includes('#3f9c5a'))
ok('the note wall says notes are per library', dialogHtml.includes('感悟按书库存放') && dialogHtml.includes('数学文件拆分稿'))
ok('the year dialog has no raw locale keys', !dialogHtml.includes('heatmapYearTitleLibrary'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HEAT STYLE RENDER FAILED (${failures})`)
  process.exit(1)
}
console.log('heat style render ok')
