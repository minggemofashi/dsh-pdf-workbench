/**
 * FLUX chat design contract.
 *
 *   node test/flux-chat.test.mjs
 *
 * The paper palette, dark mapping, container query and entrance keyframes
 * stay inside the chat pane; the real-data chapter heading and message rails
 * do not bring back the prototype shell or its demo copy.
 */
import { readFileSync } from 'node:fs'

import { chatHasFileCard } from '../src/client/features/chat/message.js'
import { FLUX_CHAT_CSS } from '../src/client/features/chat/flux-style.js'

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

const root = new URL('../', import.meta.url)
const source = name => readFileSync(new URL(`src/client/${name}`, root), 'utf8')
const paneText = source('features/chat/pane.js')
const themeText = source('app/theme.js')
const {
  ChatBubble,
  chatChapterNumber,
} = await import('../src/client/features/chat/pane.js')
const { createElement } = await import('react')
const { renderToStaticMarkup } = await import('react-dom/server')

/* --------------------------------------------------------------- styles -- */
ok('FLUX light tokens are the agreed paper, ink and brand blue',
  FLUX_CHAT_CSS.includes('--flux-paper: #f4f4f1;')
  && FLUX_CHAT_CSS.includes('--flux-surface: #ffffff;')
  && FLUX_CHAT_CSS.includes('--flux-ink: #0d1015;')
  && FLUX_CHAT_CSS.includes('--flux-ink-2: #29303a;')
  && FLUX_CHAT_CSS.includes('--flux-blue: #4d6bfe;')
  && FLUX_CHAT_CSS.includes('--flux-blue-dark: #304ad7;'))
ok('dark FLUX tokens ride the host dark marker and map to the notebook night-proof palette',
  FLUX_CHAT_CSS.includes('body[data-ds-dark-theme] .md-chat-pane.md-flux {')
  && FLUX_CHAT_CSS.includes('--flux-paper: #101a15;')
  && FLUX_CHAT_CSS.includes('--flux-surface: #17241d;')
  && FLUX_CHAT_CSS.includes('--flux-ink: #f1f4e7;')
  && FLUX_CHAT_CSS.includes('--flux-ink-2: #e5ecdf;')
  && FLUX_CHAT_CSS.includes('--flux-muted: #9caea0;')
  && FLUX_CHAT_CSS.includes('--flux-blue: #dce9a0;')
  && FLUX_CHAT_CSS.includes('--flux-solid: #dce9a0;')
  && FLUX_CHAT_CSS.includes('--flux-blue-dark: #cbd9a0;')
  && FLUX_CHAT_CSS.includes('--flux-on-blue: #17231e;')
  && FLUX_CHAT_CSS.includes('--flux-user-ink: #17231e;')
  && FLUX_CHAT_CSS.includes('--flux-artifact-bg: #17241d;')
  && FLUX_CHAT_CSS.includes('--flux-artifact-type-bg: #0b130f;')
  && FLUX_CHAT_CSS.includes('--flux-danger: #ff929a;'))
const darkFlux = FLUX_CHAT_CSS.slice(
  FLUX_CHAT_CSS.indexOf('body[data-ds-dark-theme] .md-chat-pane.md-flux {'),
  FLUX_CHAT_CSS.indexOf('color-scheme: dark;', FLUX_CHAT_CSS.indexOf('body[data-ds-dark-theme] .md-chat-pane.md-flux {')),
)
ok('no old cold-blue surface or accent literal survives in the dark FLUX palette',
  !/#17181c|#1d1f24|#7c95ff|#a9bbff|#0c1222|#0b1222|#6480ea|#232730|#566275|rgba\(124,\s*149,\s*255|rgba\(77,\s*107,\s*254/u.test(darkFlux)
  && !FLUX_CHAT_CSS.includes('body[data-ds-dark-theme] .md-chat-pane.md-flux .md-flux-select option { color: #e8eaed; background: #232730; }'))
ok('light FLUX colors remain untouched while only the dark portal menus switch to ink and lime',
  FLUX_CHAT_CSS.includes('--flux-paper: #f4f4f1;')
  && FLUX_CHAT_CSS.includes('--flux-blue: #4d6bfe;')
  && FLUX_CHAT_CSS.includes('--flux-solid: #4662f0;')
  && FLUX_CHAT_CSS.includes('--flux-blue-dark: #304ad7;')
  && /body\[data-ds-dark-theme\] \.md-pane-menu\.md-flux-model-menu,\s*\nbody\[data-ds-dark-theme\] \.md-pane-menu\.md-flux-portal-menu \{\s*\n\s*border-color: #3e5644;\s*\n\s*background: #17241d;\s*\n\s*color: #f1f4e7;\s*\n\s*box-shadow: 5px 5px 0 #070d0a;/u.test(FLUX_CHAT_CSS)
  && /body\[data-ds-dark-theme\] \.md-pane-menu\.md-flux-model-menu \.md-chat-model-option:focus-visible \{ background: rgba\(220, 233, 160, \.10\); color: #dce9a0; \}/u.test(FLUX_CHAT_CSS)
  && FLUX_CHAT_CSS.includes("body[data-ds-dark-theme] .md-pane-menu.md-flux-portal-menu .md-fallback-row:hover { background: rgba(220, 233, 160, .10); }")
  && FLUX_CHAT_CSS.includes('.md-pane-menu.md-flux-portal-menu .md-fallback-row:hover { background: rgba(77, 107, 254, .10); }'))
const fluxTokens = new Map([...darkFlux.matchAll(/--flux-([a-z0-9-]+):\s*(#[0-9a-f]{6});/gu)].map(match => [match[1], match[2]]))
const channel = value => {
  const raw = Number.parseInt(value, 16) / 255
  return raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4
}
const luminance = hex => {
  const raw = hex.slice(1)
  return [0, 2, 4].map(index => channel(raw.slice(index, index + 2)))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
}
const contrast = (foreground, background) => {
  const one = luminance(foreground)
  const two = luminance(background)
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05)
}
ok('the night-proof chat tokens pass readable text and solid-control contrast',
  contrast(fluxTokens.get('ink'), fluxTokens.get('paper')) >= 7
  && contrast(fluxTokens.get('ink-2'), fluxTokens.get('paper')) >= 7
  && contrast(fluxTokens.get('muted'), fluxTokens.get('paper')) >= 4.5
  && contrast(fluxTokens.get('muted'), fluxTokens.get('surface')) >= 4.5
  && contrast(fluxTokens.get('on-blue'), fluxTokens.get('solid')) >= 4.5
  && contrast(fluxTokens.get('ink'), fluxTokens.get('artifact-bg')) >= 7
  && contrast(fluxTokens.get('artifact-type-ink'), fluxTokens.get('artifact-type-bg')) >= 7
  && contrast(fluxTokens.get('artifact-type-small'), fluxTokens.get('artifact-type-bg')) >= 4.5
  && contrast(fluxTokens.get('danger'), fluxTokens.get('paper')) >= 4.5
  && contrast(fluxTokens.get('scroll-thumb'), fluxTokens.get('paper')) >= 3
  && contrast(fluxTokens.get('answer-rule'), fluxTokens.get('paper')) >= 3,
  { tokens: Object.fromEntries(fluxTokens), solid: contrast(fluxTokens.get('on-blue'), fluxTokens.get('solid')) })
ok('the stylesheet is scoped to the FLUX chat pane',
  FLUX_CHAT_CSS.includes('.md-chat-pane.md-flux {')
  && FLUX_CHAT_CSS.includes('container-type: inline-size;')
  && FLUX_CHAT_CSS.includes('container-name: fluxchat;')
  && !FLUX_CHAT_CSS.includes('html[data-theme=')
  && !/\n\.app\s*\{/u.test(FLUX_CHAT_CSS))
ok('the stylesheet is appended to the plugin stylesheet',
  themeText.includes("import { FLUX_CHAT_CSS } from '../features/chat/flux-style.js'")
  && themeText.includes('+ FLUX_CHAT_CSS'))
ok('the real reading column caps at 900px and narrow panes use a container query',
  /max-width: 900px;[^}]*margin: 0 auto;/u.test(FLUX_CHAT_CSS)
  && FLUX_CHAT_CSS.includes('@container fluxchat (max-width: 760px)')
  && FLUX_CHAT_CSS.includes('@container fluxchat (max-width: 440px)'))
ok('FLUX entrance motion is present with the negative-inset clip and cut-corner entry',
  FLUX_CHAT_CSS.includes('@keyframes pdfdeskFluxCutIn')
  && FLUX_CHAT_CSS.includes('clip-path: inset(0 100% -30px 0)')
  && FLUX_CHAT_CSS.includes('@keyframes pdfdeskFluxShotIn')
  && FLUX_CHAT_CSS.includes('@keyframes pdfdeskFluxDoneIn')
  && FLUX_CHAT_CSS.includes('@keyframes pdfdeskFluxTyping'))
ok('reduced motion collapses animation and transition durations',
  /@media \(prefers-reduced-motion: reduce\)[\s\S]{0,600}animation-duration: \.01ms !important;/u.test(FLUX_CHAT_CSS))
ok('the old chat band, bubbles and 93px alignment are not painted by the FLUX sheet',
  !FLUX_CHAT_CSS.includes('.md-chat-band')
  && !FLUX_CHAT_CSS.includes('.md-flux-bubble {\n  max-width: 78%'))
ok('consecutive assistant paragraphs stay in one bubble and take a thin rule between them',
  FLUX_CHAT_CSS.includes('.md-chat-pane.md-flux .md-flux-msg.is-assistant .md-flux-copy > p + p {')
  && FLUX_CHAT_CSS.includes('padding-top: 12px;')
  && FLUX_CHAT_CSS.includes('border-top: 1px solid var(--flux-msg-rule);'))

/* --------------------------------------------------------------- header -- */
ok('chatChapterNumber shows the real digits of the host chapter code',
  chatChapterNumber('c18') === '18' && chatChapterNumber('c06') === '06'
  && chatChapterNumber('c5') === '5')
ok('an unnumbered chapter code never invents an ordinal',
  chatChapterNumber('preface') === '—' && chatChapterNumber('') === '—'
  && chatChapterNumber(null) === '—')
ok('the heading takes the real chapter/book title and the target still uses the real control',
  paneText.includes('const chapterTitle =')
  && paneText.includes('h(\'h1\', { className: \'md-flux-title\', title: chapterTitle }, chapterTitle)')
  && paneText.includes('const knownBookTitle = chatKey === `${props.bookId}|${props.code}`')
  && paneText.includes("format('chatTarget')"))
ok('prototype-only shell and demo copy are absent from the chat pane source',
  !/习题二|第 1 题|FLUX \/ FOURIER|重播入场|flux-theme|全部方案/u.test(paneText)
  && !/md-flux-topbar/u.test(paneText))
ok('the session control is still the real button that opens the existing panel',
  /className: 'md-flux-session-field'[\s\S]{0,260}onClick: \(\) => setSessionPanelOpen\(true\)/u.test(paneText))

/* ------------------------------------------------------------- messages -- */
const fileText = '文件：[产物](<产物/解答.html>)'
ok('a real produced-file card is the only thing that earns product-answer treatment',
  chatHasFileCard(fileText, [{ name: '解答.html' }]) === true
  && chatHasFileCard(fileText, []) === false
  && chatHasFileCard(fileText, [{ name: '别的.pdf' }]) === false
  && chatHasFileCard('一段普通回答', [{ name: '解答.html' }]) === false)
ok('the pane only marks settled assistant rows with a real card/product as answers',
  /const answer = message\.role === 'assistant' && message\.streaming !== true/u.test(paneText)
  && paneText.includes('hasCardRow || hasExerciseRow || chatHasFileCard(message.text, products)'))
ok('message numbers come from the actual rendered message order',
  paneText.includes("const messageCode = `${message.role === 'user' ? 'YOU' : 'F'} / ${String(messageIndex + 1).padStart(2, '0')}`")
  && paneText.includes('const messageDelay = fluxBootKeys !== null && fluxBootKeys.has(String(message.key))')
  && paneText.includes("? (['60ms', '210ms', '380ms', '600ms'][messageIndex] ?? '0ms')")
  && paneText.includes(": '0ms'")
  && paneText.includes('const fluxBootRef = useRef({ key: \'\', keys: null })'))
ok('only the first painted batch is staggered; later sends enter immediately',
  /if \(fluxBootRef\.current\.key !== scrollKey\) fluxBootRef\.current = \{ key: scrollKey, keys: null \}/u.test(paneText)
  && /if \(fluxBootRef\.current\.keys === null && view\.messages\.length > 0\)/u.test(paneText)
  && /messageDelay = fluxBootKeys !== null && fluxBootKeys\.has\(String\(message\.key\)\)/u.test(paneText))
ok('answer action rows share the message entrance delay instead of showing early',
  FLUX_CHAT_CSS.includes('.md-chat-pane.md-flux .md-flux-entry > .md-flux-extras')
  && FLUX_CHAT_CSS.includes('animation: pdfdeskFluxMsgReveal .14s linear var(--flux-delay, 0ms) both;'))

let userRow = ''
let assistantRow = ''
let answerRow = ''
let streamingAnswerRow = ''
try {
  userRow = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'user', text: '问', code: 'YOU / 02', delay: '210ms',
  }))
  assistantRow = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant', text: '一段普通回答', code: 'F / 03', delay: '380ms',
  }))
  answerRow = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant', text: '解答', code: 'F / 04', answer: true,
  }))
  streamingAnswerRow = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant', text: '流式中', streaming: true, answer: true,
  }))
} catch (error) {
  ok('the FLUX bubble renders for direct state checks', false, String(error))
}
ok('a user message is a filled cut-corner FLUX block with a right-side numbered rail',
  userRow.includes('class="md-flux-msg is-user is-entering"')
  && userRow.includes('class="md-flux-bubble"')
  && userRow.includes('class="md-flux-rail"')
  && userRow.includes('YOU / 02') && userRow.includes('--flux-delay:210ms')
  && userRow.indexOf('md-flux-rail') > userRow.indexOf('md-flux-body')
  && !userRow.includes('<img'), userRow)
ok('an ordinary assistant message is bubble-free, numbered and not marked as an answer',
  assistantRow.includes('class="md-flux-msg is-assistant is-entering"')
  && assistantRow.includes('F / 03') && assistantRow.includes('一段普通回答')
  && !assistantRow.includes('is-answer') && !assistantRow.includes('md-flux-done')
  && !assistantRow.includes('<img'), assistantRow)
ok('an answer backed by a real card gets the 2px rule, blue check and done animation',
  answerRow.includes('is-answer') && answerRow.includes('md-flux-done')
  && answerRow.includes('✓') && answerRow.includes('F / 04'), answerRow)
ok('a streaming row never gains the answer check, even if its caller passes answer',
  streamingAnswerRow.includes('is-streaming')
  && !streamingAnswerRow.includes('is-answer')
  && !streamingAnswerRow.includes('md-flux-done'), streamingAnswerRow)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`FLUX CHAT FAILED (${failures})`)
  process.exit(1)
}
console.log('flux chat ok')
