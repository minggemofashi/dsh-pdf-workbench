/**
 * T-20261211-05: the chat chrome renovation (boss 2026-12-11 08:1x–08:3x).
 *
 *   node test/chat-chrome.test.mjs
 *
 * Four user-visible decisions are pinned here, all server-side:
 *   1. the model chip is a button + self-drawn menu (no native <select> popup),
 *      with the catalogue rows and the selected-row rule;
 *   2. the status bar moved below the textarea, onto the composer's bottom line,
 *      beside the send/stop action; 另起 sits on the tool row with the mode
 *      picker and the two chips (boss 2026-12-11 11:5x moved it back there);
 *   3. the message list is a bordered `.md-chat-log` region whose lower hairline
 *      is a drag handle; the clamp is a pure function and nothing is persisted;
 *   4. the assistant avatar is a neutral 39px tile (the vendored PNGs remain
 *      an opt-in skin, still served with the `image/png` vendor type); the
 *      user avatar is the account picture, or the 39px 「我」 tile.
 *
 * Plus the boss 2026-12-11 09:2x hand-test fixes: the model menu now portals to
 * <body> as fixed chrome (the chat pane has no .md-reader ancestor, so the old
 * reader portal never mounted), the two message hairlines keep 10px clear of
 * the first and last bubble, and the assistant avatar matches a one-line
 * bubble's height (39px) with an 8px corner instead of the unreadable 20px full
 * circle.
 *
 * T-20261211-14 adds the per-mode faces: 会话 / 答疑 / 习题 each have their own
 * vendored picture, the old assistant picture stays the guide/extract fallback
 * and 答疑 is the default; the 39px/8px marker styling is shared by all faces.
 *
 * T-20261211-15 (boss 2026-12-11 11:5x) moves 另起 from the bottom line back to
 * the composer's tool row (after the chips) and adds the pending generating row
 * that counts the seconds until the first stream/message.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-chrome
 */
import { readFileSync } from 'node:fs'

import {
  CHAT_AVATAR_SOURCES,
  ChatAvatar,
  ChatPane,
  ChatPendingBubble,
  chatAvatarSrc,
  chatLogBounds,
  chatLogDragHeight,
  chatModelMenuRows,
  chatModelOptions,
} from '../src/client/features/chat/pane.js'
import { bindLocale, en, zh } from '../src/client/shared/locale.js'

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

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const paneText = source('features/chat/pane.js')
const themeText = source('app/theme.js')
const pdfText = readFileSync(new URL('../src/host/routes/pdf.js', import.meta.url), 'utf8')

/* ------------------------------------------- 1. model rows / menu state -- */
const followOnly = chatModelOptions(null)
ok('no catalogue still leaves exactly the follow row',
  followOnly.length === 1 && followOnly[0].value === 'follow', followOnly)
ok('the follow label reuses the existing settings key',
  followOnly[0].label === 'settingsAiFollow', followOnly[0])

const catalog = {
  providers: [
    { id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model One' }, { id: '', name: 'gap' }] },
    { id: 'p2', models: [{ id: 'm2' }, { name: 'no id' }] },
    null,
  ],
}
const options = chatModelOptions(catalog)
ok('the catalogue becomes follow + provider/model rows, malformed rows skipped',
  options.length === 3 && options.map(option => option.value).join(',') === 'follow,p1|m1,p2|m2', options)
ok('one row is labelled "provider / model"',
  options[1].label === 'Provider One / Model One', options[1])
ok('a missing name falls back to the id',
  options[2].label === 'p2 / m2', options[2])
ok('a junk catalogue degrades to the follow row instead of throwing',
  chatModelOptions({ providers: 'nope' }).length === 1)

const rows = chatModelMenuRows(options, 'p1|m1')
ok('the menu marks the current pinned row', rows.filter(row => row.selected).length === 1
  && rows[1].selected === true, rows)
ok('the menu marks follow when the value is follow',
  chatModelMenuRows(options, 'follow')[0].selected === true)
ok('a value outside the catalogue marks nothing',
  chatModelMenuRows(options, 'gone|away').every(row => row.selected === false))
ok('menu rows are a copy: the options are left untouched',
  options.every(option => option.selected === undefined))

/* --------------------------------------------- 2. message-region clamp -- */
ok('a drag below the minimum stops at 80px', chatLogBounds(600, 10) === 80, chatLogBounds(600, 10))
ok('a drag above the maximum stops at containerHeight - 140',
  chatLogBounds(600, 9999) === 460, chatLogBounds(600, 9999))
ok('a drag inside the range keeps the wanted height', chatLogBounds(600, 300) === 300)
ok('a fractional drag height is rounded', chatLogBounds(600, 300.6) === 301)
ok('a non-finite wanted height falls back to the maximum', chatLogBounds(600, Number.NaN) === 460)
ok('a pane shorter than the minimums still leaves the minimum',
  chatLogBounds(150, 300) === 80 && chatLogBounds(0, 200) === 80,
  [chatLogBounds(150, 300), chatLogBounds(0, 200)])
ok('FLUX may drag back to the full measured free height without a second composer reserve',
  chatLogBounds(480, 9999, 0) === 480 && chatLogBounds(480, 480, 0) === 480
  && chatLogBounds(480, 100, 0) === 100 && chatLogBounds(60, 300, 0) === 80
  && chatLogBounds(480, 100) === 100)
ok('both FLUX drag paths pass zero reserve after measuring the real composer height',
  paneText.includes('setLogHeight(chatLogBounds(available, box.height, 0))')
  && paneText.includes('chatLogDragHeight(drag.startHeight, drag.startY, event.clientY), 0))'))
// boss 2026-12-11 08:2x: the region's height follows the bottom hairline, so
// dragging it down grows the messages and dragging it up shrinks them.
ok('dragging the bottom hairline down grows the message region',
  chatLogDragHeight(300, 400, 460) === 360, chatLogDragHeight(300, 400, 460))
ok('dragging the bottom hairline up shrinks the message region',
  chatLogDragHeight(300, 400, 340) === 240, chatLogDragHeight(300, 400, 340))

/* ---------------------------------------------------- 3. assistant mark -- */
// T-20261211-14: one chat character per mode. N7b merged 会话(general) into
// 答疑, so the merged slot keeps the 会话 picture: general and qa both answer
// general.png, 习题 keeps its own, and the old assistant picture is the fallback
// for the legacy guide/extract slots (a missing mode reads as 答疑).
const AVATAR_PATHS = {
  general: '/pdfdesk/vendor/chat/general.png',
  qa: '/pdfdesk/vendor/chat/qa.png',
  exercise: '/pdfdesk/vendor/chat/exercise.png',
}
const LEGACY_AVATAR_SRC = '/pdfdesk/vendor/chat/assistant.png'
ok('the mode table holds the three mode faces and their vendor paths',
  JSON.stringify(Object.keys(CHAT_AVATAR_SOURCES).sort()) === '["exercise","general","qa"]'
  && Object.entries(CHAT_AVATAR_SOURCES).every(([mode, src]) => AVATAR_PATHS[mode] === src), CHAT_AVATAR_SOURCES)
ok('every face is a PNG under the /pdfdesk/vendor/chat route',
  Object.values(CHAT_AVATAR_SOURCES).every(src => /^\/pdfdesk\/vendor\/chat\/[a-z]+\.png$/u.test(src)), CHAT_AVATAR_SOURCES)
ok('the lookup answers general/qa/exercise, defaults to qa and falls back to assistant',
  chatAvatarSrc('general') === AVATAR_PATHS.general
  && chatAvatarSrc('qa') === AVATAR_PATHS.qa
  && chatAvatarSrc('exercise') === AVATAR_PATHS.exercise
  && chatAvatarSrc() === AVATAR_PATHS.qa && chatAvatarSrc('') === AVATAR_PATHS.qa
  && chatAvatarSrc('guide') === LEGACY_AVATAR_SRC
  && chatAvatarSrc('extract') === LEGACY_AVATAR_SRC,
  [chatAvatarSrc('general'), chatAvatarSrc('qa'), chatAvatarSrc('exercise'), chatAvatarSrc(), chatAvatarSrc('guide')])

let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the render checks are skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  // The marker text is localized; bind zh for this block and unbind afterwards.
  bindLocale({ bind: () => key => zh[key] ?? key }, 'chat-chrome-avatar')
  try {
    const avatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant' }))
    const userAvatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'user' }))
    // boss 2026-12-13: the assistant face is the slot's picture again (答疑 asks,
    // 习题 writes); a picture that fails to load falls back to the neutral tile.
    ok('the assistant marker at the merged qa slot is the qa face',
      avatar.startsWith('<img') && avatar.includes('src="/pdfdesk/vendor/chat/qa.png"')
      && avatar.includes('title="AI"'), avatar)
    ok('the assistant picture is 39px with the shared 8px corner',
      avatar.includes('width:39px') && avatar.includes('height:39px')
      && avatar.includes('border-radius:8px') && avatar.includes('object-fit:cover')
      // The fallback tile (a broken picture) still derives its edge from the
      // secondary ink so it cannot render as an invisible box.
      && avatar.includes('border:1px solid color-mix(in srgb, var(--pdf-text-sub'), avatar)
    ok('the assistant picture stays decorative but titled',
      avatar.includes('aria-hidden="true"') && avatar.includes('title="AI"')
      && avatar.includes('alt=""'), avatar)
    for (const [mode, initial] of Object.entries({ qa: '答', exercise: '习', general: '问' })) {
      const face = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode }))
      ok(`the ${mode} mode renders its own face with the shared 39px/8px mark`,
        face.startsWith('<img') && face.includes(`/pdfdesk/vendor/chat/${mode === 'general' ? 'general' : mode}.png`)
        && face.includes('width:39px') && face.includes('height:39px')
        && face.includes('border-radius:8px'), face)
    }
    const legacyFace = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode: 'extract' }))
    ok('the extract slot falls back to the legacy picture',
      legacyFace.includes('/pdfdesk/vendor/chat/assistant.png'), legacyFace)
    ok('the user avatar is the 39px 「我」 tile with the shared 8px corner',
      userAvatar.startsWith('<span') && !userAvatar.includes('<img')
      && userAvatar.includes('width:39px') && userAvatar.includes('height:39px')
      && userAvatar.includes('border-radius:8px')
      && userAvatar.includes('aria-hidden="true"') && userAvatar.includes('title="我"')
      && userAvatar.includes('background:var(--pdf-text-sub, var(--dsw-alias-label-secondary))')
      && userAvatar.includes('>我</span>'), userAvatar)
    const userFace = renderToStaticMarkup(createElement(ChatAvatar, { role: 'user', mode: 'general' }))
    ok('a mode never reaches the user marker: it stays the same tile',
      userFace.startsWith('<span') && !userFace.includes('<img')
      && !userFace.includes('/pdfdesk/vendor/chat/')
      && userFace.includes('width:39px') && userFace.includes('border-radius:8px'), userFace)
    // ChatAvatar owns one piece of state (a picture that failed to load), so it
    // has to go through the renderer rather than be called as a plain function.
    const picture = renderToStaticMarkup(createElement(ChatAvatar, {
      role: 'user',
      avatarUrl: 'https://example.com/me.png',
      onAvatarError: () => {},
    }))
    ok('an account picture replaces the tile with a 39px/8px no-referrer image',
      picture.startsWith('<img') && picture.includes('src="https://example.com/me.png"')
      && /referrerpolicy="no-referrer"/iu.test(picture)
      && picture.includes('width:39px') && picture.includes('border-radius:8px'), picture)
    // Both fallbacks live in the component: the account picture reports its URL
    // (the pane drops it) and the slot face flips to the neutral initial.
    ok('a broken picture falls back instead of leaving a hole',
      paneText.includes("props.onAvatarError(picture)")
      && paneText.includes('setBrokenSource(face)'), paneText.slice(0, 0))
  } finally {
    bindLocale(null, 'chat-chrome-avatar')
  }

  /* ------------------------- 3b. pending generating row (boss 11:5x) -- */
  // boss 2026-12-11 11:5x: the stopwatch is a real assistant row (same avatar
  // and bubble) appended to the list; only the locale copy and the count are new.
  bindLocale({ bind: () => key => zh[key] ?? key }, 'chat-chrome-test')
  try {
    const pending = renderToStaticMarkup(createElement(ChatPendingBubble, { seconds: 7, mode: 'qa' }))
    ok('the generating stopwatch is a FLUX pending row with dots and the real seconds copy',
      pending.startsWith('<li class="md-flux-entry" data-pending="true" data-role="assistant">')
      && pending.includes('md-flux-typing')
      && (pending.match(/md-flux-typing-dot/gu) ?? []).length === 3
      && pending.includes('正在奋笔疾书，耗时 7 秒')
      && !pending.includes('<img') && !pending.includes('<p>'), pending)
    ok('a missing or negative seconds value falls back to zero',
      renderToStaticMarkup(createElement(ChatPendingBubble, { seconds: -3, mode: 'qa' }))
        .includes('耗时 0 秒')
      && renderToStaticMarkup(createElement(ChatPendingBubble, { mode: 'qa' }))
        .includes('耗时 0 秒'))
  } finally {
    bindLocale(null, 'chat-chrome-test')
  }

  /* ------------------------------------------------- 4. pane first paint -- */
  const originalWindow = globalThis.window
  globalThis.window = {}
  try {
    const html = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [],
    }))
    ok('the chat pane still renders with nothing configured',
      html.includes('class="md-chat-pane md-flux"'), html.slice(0, 200))
    ok('the model chip is a button, never a native select',
      /<div class="md-chat-model-wrap"><button[^>]*aria-label="chatModel"/u.test(html)
      && !/<select[^>]*aria-label="chatModel"/u.test(html), html.slice(0, 1200))
    ok('with no catalogue the model chip is disabled and reads 模型…',
      /<button[^>]*aria-label="chatModel"[^>]*disabled=""/u.test(html)
      && html.includes('md-chat-chip-value') && html.includes('chatModel…'), html.slice(0, 1400))
    ok('the message list is wrapped in one .md-chat-log region',
      /<div class="md-chat-log md-flux-log"[^>]*><ul class="md-flux-stream"/u.test(html), html.slice(0, 600))
    ok('the conversation is the FLUX ledger stream, not a boxed message region',
      html.includes('md-flux-entry md-flux-empty') && !html.includes('md-chat-band'), html.slice(0, 1200))
    ok('the lower hairline carries the resize hot zone',
      /class="md-chat-log-resize md-flux-log-resize"[^>]*cursor:row-resize[^>]*touch-action:none/u.test(html)
      || /class="md-chat-log-resize md-flux-log-resize"[^>]*touch-action:none[^>]*cursor:row-resize/u.test(html),
      html.slice(0, 1600))
    ok('the handle comes after the scrolling list, inside the region',
      html.indexOf('</ul>') < html.lastIndexOf('md-chat-log-resize'),
      [html.indexOf('</ul>'), html.lastIndexOf('md-chat-log-resize')])
    ok('the status bar now sits after the textarea and after the message region',
      html.indexOf('</textarea>') < html.indexOf('md-chat-status')
      && html.indexOf('md-chat-log') < html.indexOf('md-chat-status'),
      [html.indexOf('</textarea>'), html.indexOf('md-chat-log'), html.indexOf('md-chat-status')])
    ok('the status bar keeps its three blocks and the counts/usage labels',
      html.includes('data-block="steps"') && html.includes('data-block="tokens"')
      && html.includes('data-block="context"') && html.includes('chatStatusCounts')
      && html.includes('chatStatusTokens') && html.includes('chatStatusCache')
      && html.includes('chatStatusContext'), html.slice(0, 1400))
    ok('the mode picker is still above the textarea and the bottom line',
      html.indexOf('aria-label="chatChooseMode"') < html.indexOf('<textarea')
      && html.indexOf('<textarea') < html.indexOf('md-chat-status'),
      [html.indexOf('aria-label="chatChooseMode"'), html.indexOf('<textarea')])
    ok('另起 and the workspace chip are not offered before they apply',
      !html.includes('chatNewSession') && !html.includes('chatChooseWorkspace'), html.slice(0, 900))
  } finally {
    globalThis.window = originalWindow
  }
}

/* ------------------------------------------- 5. source / asset guards -- */
ok('the composer tool row keeps the mode picker, 另起 and both chips',
  /const slotSwitch = h\('div', \{ className: 'md-flux-tools' \},[\s\S]{0,1000}newSessionButton,\s*modelChip,\s*workspaceChip\)/u.test(paneText))
ok('the composer places the send/stop slot inside the box and the real telemetry beneath it, without 另起',
  /const composer = h\('div', \{[\s\S]{0,220}className: 'md-flux-composer'[\s\S]{0,1100}h\('div', \{ className: 'md-flux-box' \},[\s\S]{0,1800}sendAction\),\s*status\)/u.test(paneText)
  && !/md-flux-box[\s\S]{0,2000}newSessionButton/u.test(paneText)
  // T-64 added the composer's attachment menu between `composer` and the
  // session panel, so the three children are no longer adjacent; the claim is
  // still "chat log, then composer, then session panel, in that order".
  && /chatLog,[\s\S]{0,240}?composer,[\s\S]{0,240}?sessionPanel\)/u.test(paneText))
ok('the drag captures the pointer, freezes text selection and restores it',
  paneText.includes('setPointerCapture(event.pointerId)')
  && paneText.includes("document.body.style.userSelect = 'none'")
  && paneText.includes('restoreBodyUserSelect(drag)'), paneText.slice(0, 200))
ok('the drag only updates local height state', /setLogHeight\(chatLogBounds\(/u.test(paneText))
ok('the model chip block contains no native select and no storage write',
  !/h\('select'/u.test(paneText.slice(paneText.indexOf('function ChatModelChip'), paneText.indexOf('function ChatPane(')))
  && !/localStorage|sessionStorage|writeAiChoice|readAiChoice/u.test(paneText))
ok('the pane asks only for locale keys both dictionaries already carry',
  (() => {
    const keys = [...new Set([...paneText.matchAll(/format\('([A-Za-z0-9_.]+)'/gu)].map(match => match[1]))]
    const missing = keys.filter(key => typeof zh[key] !== 'string' || typeof en[key] !== 'string')
    return missing.length === 0
  })())
ok('the model menu and its selected row are styled with the sheet tokens',
  themeText.includes('.md-chat-model-menu {') && themeText.includes(".md-chat-model-option[aria-selected='true']")
  && themeText.includes('.md-chat-log-resize:hover'))
ok('the vendor route maps the chat PNG to image/png',
  pdfText.includes("if (/^chat\\/[A-Za-z0-9._-]+\\.png$/.test(name)) return 'image/png'"))
const image = readFileSync(new URL('../vendor/chat/assistant.png', import.meta.url))
ok('the assistant picture is a real PNG',
  image.length > 0 && image[0] === 0x89 && image[1] === 0x50 && image[2] === 0x4e && image[3] === 0x47, image.length)
ok('the assistant picture is 128x128',
  image.readUInt32BE(16) === 128 && image.readUInt32BE(20) === 128,
  [image.readUInt32BE(16), image.readUInt32BE(20)])
// T-20261211-14: the three per-mode faces must exist as real PNGs. They are an
// opt-in skin now (T-20261213-avatar), so the files stay shipped even though the
// default marker does not load them.
ok('every mode face on the table is a real vendored PNG',
  Object.keys(AVATAR_PATHS).every(mode => {
    const bytes = readFileSync(new URL(`../vendor/chat/${mode}.png`, import.meta.url))
    return bytes.length > 0 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  }), Object.keys(AVATAR_PATHS))

/* ------------- 6. boss 2026-12-11 09:2x: three hand-test fixes ---------- */
// The chat lives only in the split pane, whose `.md-reader-area` has no
// `.md-reader` ancestor; the old reader lookup returned null and the menu never
// rendered. It now portals to <body> and is positioned against the viewport.
ok('boss 09:2x: the model menu portals to <body> with position:fixed',
  /createPortal\([\s\S]{0,2400}, document\.body\)/u.test(paneText)
  && /md-chat-model-menu[\s\S]{0,800}position: 'fixed'/u.test(paneText)
  && !/closest\('\.md-reader'\)/u.test(paneText), paneText.slice(0, 200))
ok('boss 09:2x: the menu opens above the chip, clamps left and caps its height',
  /window\.innerWidth - menuWidth/u.test(paneText)
  && /Math\.max\(8, Math\.min\(box\.left, maxLeft\)\)/u.test(paneText)
  && /window\.innerHeight - box\.top \+ 4/u.test(paneText)
  && /maxHeight: Math\.round\(Math\.max\(120, box\.top - 12\)\)/u.test(paneText)
  && /overflowY: 'auto'/u.test(paneText),
  paneText.slice(paneText.indexOf('const toggleMenu'), paneText.indexOf('const current = modelReady')))
ok('boss 09:2x: the theme pins the body-portaled menu above the pane layers',
  /\.md-chat-model-menu \{[^}]*position: fixed;[^}]*z-index: 90;/u.test(themeText)
  && /\.md-chat-model-menu \{[^}]*--pdf-surface: var\(--dsw-alias-bg-layer-2\)/u.test(themeText))
ok('boss 09:2x: the message region keeps 10px between both hairlines and the bubbles',
  /const LOG_STYLE = \{[\s\S]{0,500}borderTop: '1px solid var\(--pdf-border\)'[\s\S]{0,140}borderBottom: '1px solid var\(--pdf-border\)'/u.test(paneText)
  && /const LOG_STYLE = \{[\s\S]{0,500}padding: '10px 2px'/u.test(paneText))
ok('boss 2026-12-13: both markers are 39px/8px and share the avatar box',
  /const AVATAR_STYLE = \{[\s\S]{0,160}width: '39px'[\s\S]{0,100}height: '39px'[\s\S]{0,100}borderRadius: '8px'/u.test(paneText)
  && /const AVATAR_USER_STYLE = \{\s*\.\.\.AVATAR_STYLE,\s*background: AVATAR_INK/u.test(paneText)
  && /const AVATAR_INK = 'var\(--pdf-text-sub, var\(--dsw-alias-label-secondary\)\)'/u.test(paneText)
  && !/borderRadius: '50%'/u.test(paneText))
// FLUX: a real-data index rail and chapter heading above the stream. The old
// 93px host-toolbar alignment belonged to the two-row avatar/chip band and is
// deliberately gone.
ok('the FLUX context rail and real chapter heading replace the old 93px chat band',
  /const contextBar = h\('div', \{ className: 'md-flux-context' \}/u.test(paneText)
  && /const threadHead = h\('div', \{ className: 'md-flux-thread' \}/u.test(paneText)
  && /return h\('div', \{ className: 'md-chat-pane md-flux', 'data-slot': activeSlot \},\s*contextBar,\s*threadHead,/.test(paneText)
  && !/const chatBand =/u.test(paneText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CHROME FAILED (${failures})`)
  process.exit(1)
}
console.log('chat chrome ok')
