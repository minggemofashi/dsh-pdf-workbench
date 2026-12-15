/**
 * The environment tab is two ordered steps, not a row of parallel buttons.
 *
 *   node test/env-steps.test.mjs
 *
 * A first run used to see five buttons at once (toolkit / Python / pip / Typst /
 * TeX) and a newcomer clicked all of them. The page now shows the reading
 * toolkit, then the typesetting engine; only the first unfinished step is the
 * primary button, a finished one keeps its ✓, and every manual path lives in a
 * folded block. The translate model left the page entirely: it is chosen on the
 * AI tab, so the environment copy must not mention it again.
 *
 * Static on purpose: the dialog renders inside a Host Modal and the sandbox has
 * no browser, so the shape of the source is the checkable part.
 */
import { readFileSync } from 'node:fs'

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

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8')
const env = read('../src/client/features/env/env.js')
const settings = read('../src/client/features/settings/dialog.js')
const theme = read('../src/client/app/theme.js')
const locale = read('../src/client/shared/locale.js')
const dialogs = read('../src/client/app/panes/dialogs.js')

/** The source between two markers, so a scan cannot wander into a neighbour. */
function between(text, start, end) {
  const at = text.indexOf(start)
  if (at < 0) return ''
  const stop = text.indexOf(end, at + start.length)
  return stop < 0 ? text.slice(at) : text.slice(at, stop)
}

/* --------------------------------------------------------------- two steps -- */
ok('EnvSteps replaces EnvLights', env.includes('function EnvSteps(') && !env.includes('function EnvLights('))
ok('EnvLights is gone from every module', !settings.includes('EnvLights') && !env.includes('EnvLights'))
ok('the steps render an ordered list', env.includes("h('ol', { className: 'md-env-steps' }"))
ok('exactly two steps are drawn', (between(env, 'return h(\'ol\', { className: \'md-env-steps\' }', 'function').match(/step\(\{/gu) ?? []).length === 2)
ok('step 1 is the reading toolkit, step 2 the engine',
  env.includes("title: format('envStepToolkit')") && env.includes("title: format('envStepEngine')"))

/* -------------------------------------------------------- primary button law -- */
ok('the first step is always the primary button',
  env.includes("className: 'md-btn md-btn-small md-btn-primary'"))
ok('the second step is primary only after the first is done',
  env.includes("className: `md-btn md-btn-small${toolkitDone ? ' md-btn-primary' : ''}`"))
ok('a finished step draws no action',
  env.includes('const toolkitAction = toolkitDone') && env.includes('const engineAction = engineDone || restartNeeded'))
ok('completion is toolkit.ready and typst-or-TeX',
  env.includes('const toolkitDone = toolkit !== null && toolkit.ready === true')
  && env.includes('const engineDone = typst || tex'))
ok('an install in flight disables the button and shows progress',
  env.includes('disabled: toolkit === null || toolkit.busy === true || installing')
  && env.includes('format(\'envStepInstalling\')') && env.includes('toolkitProgressText(toolkit)'))

/* ---------------------------------------------------------------- the fold -- */
const fold = between(settings, "{ className: 'md-details md-manual md-env-advanced' }", 'const about')
ok('the manual paths sit in one folded block', fold.includes("format('envAdvanced')"))
ok('the fold carries Python, pip, TeX and the engine preference',
  fold.includes('PYTHON_URL') && fold.includes('PipPackagesRow')
  && fold.includes('TEXLIVE_URL') && fold.includes('EngineRow') && fold.includes('TypesetRow'))
ok('the fold carries the restart note and the guide link',
  fold.includes("format('envImpact')") && fold.includes("format('envGuideReopen')"))
ok('the fold carries the pen-pressure diagnostic instead of a settings tab',
  fold.includes('h(PressurePad, null)') && fold.includes("format('pressureTitle')")
  && fold.includes("format('pressureHint')"))
ok('the top of the page is hint, steps, foot', settings.includes("format('envStepsHint')")
  && settings.includes('h(EnvSteps, { envTools, toolkit, engine })') && settings.includes("format('envStepsFoot')"))
ok('the old toolkit row no longer doubles step 1', !fold.includes('h(ToolkitRow'))

/* ------------------------------------------------------- the model is gone -- */
const envTab = between(settings, 'const env = h(React.Fragment, null', 'A prefilled GitHub issue')
ok('the environment tab never mentions the translate model',
  !/aiModel|envNeedTranslateModel|envLampPickModel|translate/i.test(envTab), envTab.slice(0, 200))
ok('the settings dialog no longer resolves a model for the environment tab',
  !settings.includes('resolvedAiModel'))
ok('the AI inventory loads for the AI tab alone',
  settings.includes("if (tab !== 'ai' || aiCatalog !== null) return"))
ok('the first-run guide is two rows and one read-only line',
  env.includes("format('envGuideReadFree')") && !env.includes("format('aiModels')"))
ok('the guide reminders no longer fire for a missing model',
  !dialogs.includes("missingIds.push('model')") && dialogs.includes("missingIds.push('render')"))

/* ------------------------------------------------------------------ styles -- */
ok('the steps have their own classes', theme.includes('.md-env-steps {') && theme.includes('.md-env-step-main {'))
ok('the old lamp styles are gone', !theme.includes('.md-env-lights') && !theme.includes('.md-env-lamp') && !theme.includes('.md-env-dot'))
ok('the folded block carries the modal fallbacks',
  theme.includes('.md-details.md-manual.md-env-advanced {') && theme.includes('var(--pdf-hairline, var(--dsw-alias-border-l2))'))
ok('step colours keep a --dsw-* fallback (Host Modal has no --pdf-*)',
  !/\.md-env-step[^}]*var\(--pdf-(?:accent|text|text-sub|border-strong|danger|hairline)\)/u.test(theme))

/* ------------------------------------------------------------------- copy -- */
const zh = between(locale, "envStepsHint: '", "envNeedTranslateModel")
for (const key of ['envStepsHint', 'envStepToolkit', 'envStepToolkitTag', 'envStepToolkitBody', 'envStepEngine',
  'envStepEngineTag', 'envStepEngineBody', 'envStepDone', 'envStepInstalling', 'envStepsFoot', 'envAdvanced',
  'envGuideReadFree']) {
  const occurrences = locale.match(new RegExp(`^\\s+${key}: `, 'gmu')) ?? []
  ok(`both languages carry ${key}`, occurrences.length === 2, occurrences.length)
}
ok('the guide intro points at Settings instead of promising one-click installs',
  locale.includes("envGuideIntro: '这两项决定拆分、翻译、导出与导读能不能用")
  && locale.includes("envGuideIntro: 'These two decide whether split, translation, export and guides work"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ENV STEPS FAILED (${failures})`)
  process.exit(1)
}
console.log('env steps ok')
