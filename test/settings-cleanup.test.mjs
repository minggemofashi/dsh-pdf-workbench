/**
 * The settings cleanup: the old math workflow is gone from the tab list and the
 * reader's ＋ menu is unconditional, the retired question-injection preference
 * no longer exists, the pressure diagnostic moved into the environment fold,
 * and the stale copy was brought in line with what the plugin does.
 *
 *   node test/settings-cleanup.test.mjs
 *
 * Plain Node: source and locale reads only. Exit 0 = all checks pass.
 * @module dsh-pdf-workbench/test/settings-cleanup
 */
import { readFileSync } from 'node:fs'

import { SETTINGS_TABS } from '../src/client/features/settings/tabs.js'
import { bindingLabel } from '../src/client/features/settings/prefs.js'
import { en, zh } from '../src/client/shared/locale.js'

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

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const dialog = read('src/client/features/settings/dialog.js')
const prefs = read('src/client/features/settings/prefs.js')
const tabs = read('src/client/features/settings/tabs.js')
const reader = read('src/client/features/reader/reader.js')
const side = read('src/client/features/reader/side.js')
const events = read('src/client/shared/events.js')
const keys = read('src/client/shared/storage-keys.js')
const inject = read('src/client/features/questions/inject.js')
const brief = read('src/client/features/questions/brief.js')
const workbench = read('src/client/app/use-workbench.js')
const locale = read('src/client/shared/locale.js')
const pressure = read('src/client/features/ink/pressure.js')

/* --------------------------------------------------------- mode/workflow -- */
ok('the settings tab registry drops the retired workflow tab and keeps the other nine',
  SETTINGS_TABS.length === 9 && !SETTINGS_TABS.some(tab => tab.id === 'workflow'),
  SETTINGS_TABS.map(tab => tab.id))
ok('the settings dialog no longer draws a workflow or math-mode pane',
  !dialog.includes("tab === 'workflow'") && !dialog.includes('WORKFLOWS')
  && !dialog.includes('activeWorkflow') && !dialog.includes('onWorkflowChange'))
ok('the workflow preference helpers and storage key are gone',
  !prefs.includes('useWorkflowMode') && !prefs.includes('writeWorkflowMode')
  && !keys.includes('pdfdesk:workflow') && !events.includes('pdfdesk:workflow')
  && !workbench.includes('useWorkflowMode') && !workbench.includes('activeWorkflow'))
ok('the reader tab strip no longer hides the ＋ menu behind a mode',
  !reader.includes('props.mathMode') && reader.includes('onNewBlank: newBlankHere')
  && !side.includes('useWorkflowMode') && !side.includes('mathMode'))
ok('both dictionaries drop the workflow tab and workflow copy',
  ['settingsTabWorkflow', 'workflowTitle', 'workflowHint', 'workflowGeneral', 'workflowMath',
    'workflowOnlyOne', 'workflowActiveHint'].every(key => zh[key] === undefined && en[key] === undefined))

/* ------------------------------------------------ old question-inject pref -- */
ok('the dead question-inject preference is gone from the client',
  !inject.includes('questionInjectEnabled') && !inject.includes('pdfdesk:question-inject')
  && !brief.includes('writeQuestionInject') && !keys.includes('pdfdesk:question-inject')
  && !workbench.includes('questionInject') && !dialog.includes('questionInject'))
ok('the explicit 加入聊天 event and action are kept',
  events.includes("QUESTION_INJECT_EVENT = 'pdfdesk:question-inject'")
  && inject.includes('addQuestionToChat') && inject.includes('QUESTION_INJECT_EVENT'))
ok('both dictionaries drop the old question-inject settings copy',
  zh.questionInjectToggle === undefined && zh.questionInjectHint === undefined
  && en.questionInjectToggle === undefined && en.questionInjectHint === undefined)

/* -------------------------------------------------- pressure diagnostic -- */
const envStart = dialog.indexOf("const env = h(React.Fragment, null")
const envEnd = dialog.indexOf('// A prefilled GitHub issue', envStart)
const envPane = envStart < 0 ? '' : dialog.slice(envStart, envEnd)
ok('the pressure diagnostic lives inside the environment fold, not a settings tab',
  envPane.includes("className: 'md-details md-manual md-env-advanced'")
  && envPane.includes('h(PressurePad, null)') && envPane.includes("format('pressureTitle')")
  && envPane.includes("format('pressureHint')") && !dialog.includes('const workflow ='))
ok('the pressure copy promises only what a stylus does and does not claim to change real ink',
  zh.pressureHint.includes('只有触控笔上报压力时线宽才会变化') && zh.pressureHint.includes('鼠标/触控固定 7px')
  && zh.pressureHint.includes('不会改变真实笔迹的笔宽') && !zh.pressureHint.includes('触控笔或鼠标在这里写字'))
ok('the advanced fold now names diagnostics too',
  zh.envAdvanced.includes('诊断') && en.envAdvanced.includes('diagnostics'))
ok('the pressure pad re-measures when the closed advanced fold is opened',
  pressure.includes('new ResizeObserver(resize)') && pressure.includes('observer.observe(node)'))

/* ---------------------------------------------------------- stale copy -- */
ok('about copy no longer promises four sessions or tier switching',
  !zh.aboutFeatures.includes('四种会话') && !zh.aboutFeatures.includes('换档位')
  && zh.aboutFeatures.includes('按例子的证明') && en.aboutFeatures.includes('worked proofs'))
ok('privacy copy says a new chapter conversation reads the chapter text',
  zh.aboutPrivacy.includes('新建章节会话') && zh.aboutPrivacy.includes('本章文本')
  && !zh.aboutPrivacy.includes('PDF 不会自动进入模型上下文')
  && en.aboutPrivacy.includes('creating a chapter conversation'))
ok('storage copy names the real cache button and the four retention buttons',
  zh.storageHint.includes('清理不重要缓存') && !zh.storageHint.includes('清除翻译缓存')
  && zh.storageRetentionHint.includes('四个按钮')
  && en.storageHint.includes('Clear unimportant caches') && en.storageRetentionHint.includes('four buttons'))
ok('AI copy says the reader-session model only affects new sessions',
  typeof zh.settingsAiSessionHint === 'string' && zh.settingsAiSessionHint.includes('已经打开的会话不会换模型')
  && dialog.includes("hintKey: 'settingsAiSessionHint'"))
ok('the self-check copy says it sends no prompt and only checks the DSH default',
  zh.settingsAiProbe.includes('隔离自检') && zh.settingsAiProbeHint.includes('不会向模型发送提问')
  && zh.settingsAiProbeHint.includes('全局默认模型没有被改动')
  && en.settingsAiProbeHint.includes('sends no prompt'))

/* ------------------------------------------------------ add-on disabled -- */
ok('an installed but disabled add-on has its own state wording',
  dialog.includes('item.enabled === false ? format(\'addonDisabled\')')
  && zh.addonDisabled.includes('已停用') && zh.addonDisabled.includes('DSH 插件页')
  && en.addonDisabled.includes('Disabled'))
ok('add-on copy points at the DSH plugins page for enabling or disabling',
  zh.settingsAddonsHint.includes('DSH 插件页') && en.settingsAddonsHint.includes('DSH plugins page'))

/* ---------------------------------------------------- shortcut labels -- */
ok('a shifted letter and the unshifted letter get different labels',
  bindingLabel([{ key: 'Q', shift: true }]) === 'Shift+Q'
  && bindingLabel([{ key: 'q' }]) === 'Q'
  && bindingLabel([{ key: 'Q', shift: true, ctrl: true }]) === 'Ctrl+Shift+Q',
  [bindingLabel([{ key: 'Q', shift: true }]), bindingLabel([{ key: 'q' }])])
ok('shifted punctuation keeps its shifted character without a redundant prefix',
  bindingLabel([{ key: '?', shift: true }]) === '?' && bindingLabel([{ key: 'ArrowUp', shift: true }]) === 'Shift+↑')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`SETTINGS CLEANUP FAILED (${failures})`)
  process.exit(1)
}
console.log('settings cleanup ok')
