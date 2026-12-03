/**
 * The heat map's appearance (T-20261201-U5): per-library label + colour scale.
 *
 *   node test/heat-style.test.mjs
 *
 * Two halves, like the other unit tests:
 *
 *   - the pure scale (`shared/heat.js`) and colour maths (`shared/color.js`):
 *     the default output must stay byte-identical to the old `heatColor(level)`,
 *     presets/custom must mix from the right base, and an unknown or broken
 *     style must fall back to the theme accent;
 *   - the per-library store (`features/heatmap/style.js`): the legacy global
 *     label is only a fallback, a cleared label is stored as empty (never
 *     resurrecting the old global), and the label counts graphemes so an emoji
 *     is never cut;
 *
 * plus static guards that the three surfaces read the one source and that the
 * Settings row offers presets, a custom colour field and a reset.
 */
import { readFileSync } from 'node:fs'

const React = {
  createElement: () => null,
  useState: value => [typeof value === 'function' ? value() : value, () => {}],
  useEffect() {},
  useCallback: fn => fn,
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useLayoutEffect() {},
  useContext: () => false,
  createContext: () => ({ Provider: null, Consumer: null }),
  forwardRef: render => render,
  memo: component => component,
  Fragment: null,
  version: '18.0.0',
}
globalThis.require = name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}
const store = new Map()
let events = 0
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { events += 1 },
}

const { HEAT_DEFAULT_LEVELS, HEAT_PALETTES, HEAT_PALETTE_IDS, heatBaseColor, heatColor, heatLevel, heatPaletteId, normalizeHeatLevels } = await import(new URL('../src/client/shared/heat.js', import.meta.url).href)
const { hexToHsv, hexToRgb, hsvToHex, hsvToRgb, normalizeHex, rgbToHsv, rgbToHex } = await import(new URL('../src/client/shared/color.js', import.meta.url).href)
const { cleanHeatmapLabel, segmentGraphemes } = await import(new URL('../src/client/features/shelf/view.js', import.meta.url).href)
const {
  DEFAULT_HEATMAP_STYLE,
  changeHeatmapStyle,
  heatmapStyleKey,
  readHeatmapStyle,
  resolveHeatmapStyle,
  writeHeatmapStyle,
} = await import(new URL('../src/client/features/heatmap/style.js', import.meta.url).href)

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

/* ------------------------------------------------------------------ scale -- */

const FINGERPRINT = [
  'color-mix(in srgb, var(--pdf-text) 8%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 26%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 40%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 54%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 68%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 82%, transparent)',
  'color-mix(in srgb, var(--pdf-accent) 96%, transparent)',
]
same('heatColor(level) is byte-identical to the pre-U5 scale', FINGERPRINT, [0, 1, 2, 3, 4, 5, 6].map(level => heatColor(level)))
same('an absent style means the theme accent', FINGERPRINT, [0, 1, 2, 3, 4, 5, 6].map(level => heatColor(level, undefined)))
same('the default palette means the theme accent too', FINGERPRINT, [0, 1, 2, 3, 4, 5, 6].map(level => heatColor(level, { palette: 'default' })))
ok('level 0 stays the weak text wash for every palette', HEAT_PALETTE_IDS.every(id => heatColor(0, { palette: id }) === FINGERPRINT[0]))
ok('a preset mixes from its own colour', heatColor(3, { palette: 'green' }) === 'color-mix(in srgb, #3f9c5a 54%, transparent)', heatColor(3, { palette: 'green' }))
ok('a custom colour is normalised to lower-case hex', heatColor(2, { palette: 'custom', customColor: '#ABCDEF' }) === 'color-mix(in srgb, #abcdef 40%, transparent)', heatColor(2, { palette: 'custom', customColor: '#ABCDEF' }))
ok('levels are clamped to 0..6', heatColor(99, { palette: 'red' }) === heatColor(6, { palette: 'red' }) && heatColor(-3, { palette: 'red' }) === heatColor(0))
ok('an unknown palette falls back to the accent', heatBaseColor({ palette: 'chartreuse' }) === 'var(--pdf-accent)')
ok('custom without a usable colour falls back to the accent', heatBaseColor({ palette: 'custom', customColor: 'nope' }) === 'var(--pdf-accent)')
ok('a broken style object still paints', heatBaseColor(null) === 'var(--pdf-accent)' && heatBaseColor('green') === 'var(--pdf-accent)')
ok('every preset reaches the scale', HEAT_PALETTE_IDS.every(id => HEAT_PALETTES[id] !== undefined))
ok('heatPaletteId resolves custom only with a colour', heatPaletteId({ palette: 'custom', customColor: '#112233' }) === 'custom' && heatPaletteId({ palette: 'custom' }) === 'default')

/* ---------------------------------------------------------------- colours -- */

ok('hex shorthand and longhand normalise', normalizeHex('#abc') === '#aabbcc' && normalizeHex('AABBCC') === '#aabbcc' && normalizeHex(' #123456 ') === '#123456')
ok('a non-hex value normalises to empty', normalizeHex('rgb(1,2,3)') === '' && normalizeHex(undefined) === '' && normalizeHex('#12') === '')
same('hex to rgb', hexToRgb('#0f8'), { r: 0, g: 255, b: 136 })
ok('rgb to hex clamps and pads', rgbToHex(0, 255, 136) === '#00ff88' && rgbToHex(-5, 300, 0) === '#00ff00')
const sample = { r: 59, g: 130, b: 246 }
const hsv = rgbToHsv(sample.r, sample.g, sample.b)
ok('rgb to hsv is sane', Math.abs(hsv.h - 217) < 1 && Math.abs(hsv.s - 0.7601) < 0.01 && Math.abs(hsv.v - 0.9647) < 0.01, hsv)
same('hsv to rgb round-trips', hsvToRgb(hsv.h, hsv.s, hsv.v), sample)
ok('hex to hsv to hex round-trips', hexToHsv('#3b82f6') !== null && hsvToHex(hexToHsv('#3b82f6').h, hexToHsv('#3b82f6').s, hexToHsv('#3b82f6').v) === '#3b82f6')
ok('hue wraps instead of clamping', hsvToHex(360, 1, 1) === hsvToHex(0, 1, 1) && hsvToHex(-90, 1, 1) === hsvToHex(270, 1, 1))

/* ----------------------------------------------------------------- labels -- */

ok('a label is capped at four graphemes', cleanHeatmapLabel('abcde') === 'abcd')
ok('a composed emoji counts as one grapheme', [...segmentGraphemes('👨‍👩‍👧‍👦ab')].length === 3 && cleanHeatmapLabel('👨‍👩‍👧‍👦abcd') === '👨‍👩‍👧‍👦abc', cleanHeatmapLabel('👨‍👩‍👧‍👦abcd'))
ok('a skin-toned emoji is one grapheme', cleanHeatmapLabel('👍🏽👍🏽👍🏽👍🏽👍🏽') === '👍🏽👍🏽👍🏽👍🏽')
ok('a label is trimmed', cleanHeatmapLabel('  🍅🍅  ') === '🍅🍅')
ok('a non-string label is empty', cleanHeatmapLabel(null) === '' && cleanHeatmapLabel(42) === '')

/* ------------------------------------------------------- per-library store -- */

ok('the key is per library', heatmapStyleKey('lib-a') === 'pdfdesk:heatmap-style:lib-a' && heatmapStyleKey(undefined) === 'pdfdesk:heatmap-style:')
same('nothing stored means the defaults', readHeatmapStyle('lib-a'), DEFAULT_HEATMAP_STYLE)

writeHeatmapStyle('lib-a', { label: '📚', palette: 'green' })
same('a style round-trips', readHeatmapStyle('lib-a'), { label: '📚', palette: 'green', customColor: '', emojis: ['', '', '', '', '', ''], levels: [...HEAT_DEFAULT_LEVELS] })
ok('the style is stored as JSON on the library key', store.has('pdfdesk:heatmap-style:lib-a') && JSON.parse(store.get('pdfdesk:heatmap-style:lib-a')).palette === 'green')
ok('a write broadcasts the change', events > 0)

store.set('pdfdesk:heatmapLabel', '旧')
ok('the legacy global label is the fallback for an untouched library', readHeatmapStyle('lib-b').label === '旧')
ok('a styled library ignores the legacy label', readHeatmapStyle('lib-a').label === '📚')
writeHeatmapStyle('lib-b', { label: '' })
ok('clearing a label does not resurrect the legacy one', readHeatmapStyle('lib-b').label === '')
ok('clearing writes an explicit empty label', JSON.parse(store.get('pdfdesk:heatmap-style:lib-b')).label === '')

writeHeatmapStyle('lib-c', { palette: 'custom', customColor: '#12AB34' })
ok('a custom colour is kept in canonical form', readHeatmapStyle('lib-c').customColor === '#12ab34' && readHeatmapStyle('lib-c').palette === 'custom')
writeHeatmapStyle('lib-d', { palette: 'custom', customColor: 'not-a-colour' })
ok('custom without a colour stores default', readHeatmapStyle('lib-d').palette === 'default' && readHeatmapStyle('lib-d').customColor === '')

writeHeatmapStyle('lib-g', { emojis: ['🔥', '', '⭐', '', '', '👑', 'extra'] })
same('six level emojis round-trip and extra slots drop', readHeatmapStyle('lib-g').emojis, ['🔥', '', '⭐', '', '', '👑'])
ok('a level emoji is grapheme-capped', resolveHeatmapStyle({ emojis: ['👨‍👩‍👧‍👦abc'] }, '').emojis[0] === '👨‍👩‍👧‍👦abc')
ok('a broken emoji list still yields six slots', resolveHeatmapStyle({ emojis: '🔥' }, '').emojis.length === 6)

/* --------------------------------------------------- editable level scale -- */
same('the default scale is the historical one', [...HEAT_DEFAULT_LEVELS], [10, 20, 30, 60, 120])
ok('the default bands are unchanged', [0, 1, 9, 10, 19, 20, 29, 30, 59, 60, 119, 120, 999].map(n => heatLevel(n)).join(',') === '0,1,1,2,2,3,3,4,4,5,5,6,6')
ok('a custom scale moves the bands', heatLevel(4, [5, 30, 60, 120, 240]) === 1 && heatLevel(5, [5, 30, 60, 120, 240]) === 2 && heatLevel(30, [5, 30, 60, 120, 240]) === 3 && heatLevel(1000, [5, 30, 60, 120, 240]) === 6)
ok('a descending scale is pushed up instead of inverting', JSON.stringify(normalizeHeatLevels([60, 20, 10, 5, 1])) === JSON.stringify([60, 61, 62, 63, 64]), JSON.stringify(normalizeHeatLevels([60, 20, 10, 5, 1])))
ok('blank and bad slots fall back', JSON.stringify(normalizeHeatLevels(['', 0, 'x', 90])) === JSON.stringify([10, 20, 30, 90, 120]), JSON.stringify(normalizeHeatLevels(['', 0, 'x', 90])))
writeHeatmapStyle('lib-h', { levels: [5, 15, 45, 90, 180] })
same('a custom scale round-trips through the library style', readHeatmapStyle('lib-h').levels, [5, 15, 45, 90, 180])
writeHeatmapStyle('lib-i', { levels: [3, 2, 1] })
same('a short scale keeps the defaults behind it', readHeatmapStyle('lib-i').levels, [3, 4, 5, 60, 120])


changeHeatmapStyle('lib-a', { palette: 'purple' })
same('a patch keeps the other keys', readHeatmapStyle('lib-a'), { label: '📚', palette: 'purple', customColor: '', emojis: ['', '', '', '', '', ''], levels: [...HEAT_DEFAULT_LEVELS] })
changeHeatmapStyle('lib-a', { label: '👨‍👩‍👧‍👦xyz' })
ok('a patched label is grapheme-capped', readHeatmapStyle('lib-a').label === '👨‍👩‍👧‍👦xyz' && cleanHeatmapLabel('👨‍👩‍👧‍👦xyzw') === '👨‍👩‍👧‍👦xyz', readHeatmapStyle('lib-a').label)
ok('a non-object patch changes nothing', changeHeatmapStyle('lib-e', null).palette === 'default' && readHeatmapStyle('lib-e').palette === 'default')
same('resolve keeps a stored unknown palette on default', resolveHeatmapStyle({ palette: 'nope', label: 'x' }, ''), { label: 'x', palette: 'default', customColor: '', emojis: ['', '', '', '', '', ''], levels: [...HEAT_DEFAULT_LEVELS] })
ok('broken JSON falls back instead of throwing', (() => {
  store.set('pdfdesk:heatmap-style:lib-f', '{oops')
  const style = readHeatmapStyle('lib-f')
  return style.palette === 'default' && style.label === '旧'
})())

/* --------------------------------------------------------------- surfaces -- */

const settings = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
ok('Settings draws the palette row', settings.includes('md-heatmap-palette') && settings.includes('HEAT_PALETTE_IDS.map'))
ok('Settings offers presets, custom and reset', settings.includes('HeatmapStyleField') && settings.includes('heatmapPaletteCustom') && settings.includes('heatmapPaletteReset') && settings.includes('props.onChange'))
ok('Settings renders the reusable colour field', settings.includes('h(ColorField') && settings.includes('from \'../../shared/color-field.js\''))
ok('the label input is grapheme sized, not 8 code units', settings.includes('maxLength: 32') && !settings.includes('maxLength: 8'))
ok('Settings offers one emoji input per level', settings.includes('settingsShelfEmojis') && settings.includes('heatmapEmojiLevel')
  && settings.includes('[1, 2, 3, 4, 5, 6].map(level') && settings.includes('setHeatmapEmoji'))
ok('Settings no longer edits the old single cover label', !settings.includes('props.onHeatmapStyle({ label: value })'))

const card = readFileSync(new URL('../src/client/features/heatmap/card.js', import.meta.url), 'utf8')
ok('the shelf card reads the library style', card.includes('useHeatmapStyle') && card.includes("props.libraryId"))
ok('the shelf card paints with the style', card.includes('heatColor(cell.level, style)'))
ok('the shelf card puts the level emoji on the square', card.includes('style.emojis[cell.level - 1]') && card.includes('fontSize: \'9px\''))
ok('the old top-right cover label is gone', !card.includes('style.label') && !card.includes("right: '10%'"))

const dialog = readFileSync(new URL('../src/client/features/heatmap/dialog.js', import.meta.url), 'utf8')
ok('the year dialog paints with the style', dialog.includes('heatColor(cell.level, style)') && dialog.includes('heatColor(item, style)'))
ok('the year dialog puts the level emoji on the square and legend', dialog.includes('md-heatmap-emoji') && dialog.includes('style.emojis[cell.level - 1]') && dialog.includes('style.emojis[item - 1]'))
ok('the year dialog title names the library', dialog.includes('heatmapYearTitleLibrary') && dialog.includes('library: libraryName'))
ok('the note wall says notes are per library', dialog.includes('journalWallLibrary'))

const page = readFileSync(new URL('../src/client/app/use-workbench.js', import.meta.url), 'utf8')
ok('the page owns one style value', page.includes('useHeatmapStyle(activeLibraryId)') && page.includes('heatmapStyle,'))
ok('the shelf gets the library id', page.includes('libraryId: activeLibraryId'))
const dialogs = readFileSync(new URL('../src/client/app/panes/dialogs.js', import.meta.url), 'utf8')
ok('the dialog layer receives the style and the library', dialogs.includes('heatmapStyle,') && dialogs.includes('onHeatmapStyle,') && dialogs.includes('libraryId: activeLibraryId'))
const panel = readFileSync(new URL('../src/client/features/shelf/panel.js', import.meta.url), 'utf8')
ok('every write goes through the heat-map style module', panel.includes('changeHeatmapStyle(activeLibraryId, patch)'))
ok('the old machine-wide label writer is gone', !panel.includes('HEATMAP_LABEL_KEY'))

const colorField = readFileSync(new URL('../src/client/shared/color-field.js', import.meta.url), 'utf8')
ok('the colour field is a reusable component', colorField.includes('function ColorField(props)') && colorField.includes('export'))
ok('the wheel is a canvas with a keyboard path', colorField.includes("role: 'slider'") && colorField.includes('ArrowLeft') && colorField.includes('paintColorWheel'))
ok('the field takes presets and a clear callback', colorField.includes('props.presets') && colorField.includes('props.onClear'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HEAT STYLE FAILED (${failures})`)
  process.exit(1)
}
console.log('heat style ok')
