/**
 * The empty note tab's preparation sheet and the empty textbook page's entry.
 * Static contract checks: the UI reuses the chat pane's prefix hook/callback,
 * never starts a note task by itself, and the exercise action only navigates.
 */
import { readFileSync } from 'node:fs'

let checks = 0
let failures = 0
function ok(name, value, detail) {
  checks += 1
  if (value === true) {
    if (process.env.VERBOSE === '1') console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}`, detail === undefined ? '' : detail)
}
const source = name => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')

const prep = source('client/features/notes/preparation.js')
const view = source('client/features/notes/view.js')
const theme = source('client/app/theme.js')
const reader = source('client/app/panes/reader.js')
const split = source('client/features/workspace/split.js')
const bridge = source('client/features/workspace/address-bridge.js')
const home = source('host/chapter-exercise-home.js')
const homeAssets = source('host/chapter-exercise-home-assets.js')

ok('the preparation sheet reuses the chat prefix hook and its action/phase helpers',
  /import \{ chatPrefixAction, chatPrefixPhase, useChatPrefix \} from '\.\.\/chat\/prefix\.js'/u.test(prep)
  && /onCreatePrefix: props\.onCreatePrefix/u.test(prep)
  && /prefix\.create\('prefix', 'qa'\)/u.test(prep))
ok('the preparation sheet names the final step “提取原文为卡片”, not “读取出习题”',
  prep.includes("'一般流程'")
  && prep.includes('打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 提取原文为卡片。')
  && !prep.includes('读取出习题'))
ok('the only started operation is the existing shared prefix/OCR creation, never a note task',
  prep.includes("prefix.create('prefix', 'qa')")
  && !/startNoteTask|beginExerciseTurn|createSession\s*\(/u.test(prep))
ok('the note stage shows preparation only for a saved empty notebook without a ready prefix',
  /import \{ NotePreparation, useNotePreparation \} from '\.\/preparation\.js'/u.test(view)
  && /onCreatePrefix: props\.onCreateNotePrefix/u.test(view)
  && /mode === 'saved' && hasCards === false && notePrefix\.status\?\.prefix !== 'ready'/u.test(view)
  && /content = h\(NotePreparation, \{ prefix: notePrefix \}\)/u.test(view))
const stageAt = view.indexOf('function NoteViewStage(props)')
const hookAt = view.indexOf('const notePrefix = useNotePreparation({')
ok('the shared-prefix hook is declared inside NoteViewStage before every notePrefix use',
  stageAt >= 0 && hookAt > stageAt
  && view.indexOf('notePrefix') >= hookAt && view.indexOf('notePrefix') < hookAt + 80
  && view.indexOf('notePrefix', hookAt + 1) > hookAt)
ok('the single-column and split note stages receive the same existing createChatPrefix callback',
  /onCreateNotePrefix: paneProps\.createChatPrefix/u.test(reader)
  && /onCreateNotePrefix: props\.onCreateChatPrefix/u.test(split))
ok('the preparation button is disabled while loading/building and retries through the same hook',
  prep.includes("const action = chatPrefixAction({")
  && /disabled: !canBuild \|\| busy/u.test(prep)
  && /prefix\.reload\(\)/u.test(prep))
ok('the chosen A sheet uses the note paper, serif heading and light-green flow callout',
  /\.md-note-prep \{[\s\S]{0,220}background: #edf0df;/u.test(theme)
  && /\.md-note-prep-title \{[^}]*font-family: "Noto Serif SC", "Songti SC", "SimSun", serif;/u.test(theme)
  && theme.includes('.md-note-prep-flowbox {') && theme.includes('background: #f4f8e9;')
  && theme.includes('border-left: 3px solid #2f6b47;'))
ok('the chosen A sheet includes a matched dark note palette and narrow-width spacing',
  theme.includes('body[data-ds-dark-theme] .md-note-prep { background: #101a15; color: #e5ecdf; }')
  && theme.includes('@media (max-width: 640px)') && theme.includes('padding: 40px 20px 64px;'))

ok('the empty exercise page shows the same preparation entry',
  home.includes('data-cx-open-note-prep') && home.includes('准备笔记：建立前缀与 OCR')
  && homeAssets.includes("action: 'open-note-prep'"))
ok('the exercise button is a chapter-level pane act with no address or chat text',
  bridge.includes("'open-note-prep'")
  && /action !== 'open-note-prep'/u.test(bridge)
  && /action: 'open-note-prep', address: '', text: ''/u.test(homeAssets))
ok('the exercise action only opens the note stage; the prefix button there remains the only starter',
  /if \(action === 'open-note-prep'\) \{\n\s+openNotebookFull\(\)\n\s+return true\n\s+\}/u.test(reader)
  && !/action === 'open-note-prep'[\s\S]{0,220}(createChatPrefix|startNoteTaskFor)/u.test(reader))

console.log(`${checks} checks`)
if (failures > 0) {
  console.log(`NOTE PREPARATION FAILED (${failures})`)
  process.exitCode = 1
} else {
  console.log('note preparation ok')
}
