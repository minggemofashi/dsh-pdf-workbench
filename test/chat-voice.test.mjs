/**
 * Plugin chat dictation contract.
 *
 *   node test/chat-voice.test.mjs
 *
 * The microphone uses DSH's official speech Remote and only appears when its
 * selected provider is ready. These checks pin the closed failure vocabulary,
 * WAV encoding, safe draft insertion, SSR-hidden state, locale copy and the
 * narrow composer wiring; a live microphone/transcription needs real DSH.
 */
import { readFileSync } from 'node:fs'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { FLUX_CHAT_CSS } from '../src/client/features/chat/flux-style.js'
import {
  VoiceRecordingError,
  audioBase64,
  encodeWave,
  insertDictation,
  readTranscriptResult,
  useVoiceDictation,
  voiceErrorKey,
  voiceReady,
} from '../src/client/features/chat/voice-input.js'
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

const root = new URL('../', import.meta.url)
const text = name => readFileSync(new URL(name, root), 'utf8')
const voiceText = text('src/client/features/chat/voice-input.js')
const paneText = text('src/client/features/chat/pane.js')
const entryText = text('src/client/entry.js')

/* ----------------------------------------------------------- readiness -- */
const catalogFor = phase => ({
  providers: [{ id: 'voice-1', location: 'cloud', preparation: { phase } }],
  selection: { providerId: 'voice-1', language: 'zh', mode: 'explicit' },
})
ok('official selected provider is usable only when ready, standby or waking',
  ['ready', 'standby', 'waking'].every(phase => voiceReady(catalogFor(phase), true))
  && ['unprepared', 'downloading', 'checking', 'loading', 'cancelling', 'failed', 'unavailable', 'cancelled']
    .every(phase => voiceReady(catalogFor(phase), true) === false))
ok('no readiness stream, empty catalog or missing selected provider hides the microphone',
  voiceReady(catalogFor('ready'), false) === false
  && voiceReady(null, true) === false
  && voiceReady({ providers: [], selection: { providerId: 'gone' } }, true) === false
  && voiceReady({ providers: [], selection: null }, true) === false)
const officialStream = voiceText.includes('remote.$stream({')
  && voiceText.includes('open: signal => speech.follow(signal)')
  && voiceText.includes("typeof speech.transcribe === 'function'")
ok('the module follows the official speech readiness stream and transcribes through its Remote',
  officialStream
  && entryText.includes("inject: ['slots', 'locale', 'remote']")
  && voiceText.includes("clientContext.get('remote.speech')")
  && voiceText.includes('clientContext.remote ?? clientContext.get(\'remote\')')
  && voiceText.includes('void refreshSpeechCatalog(speech)')
  && voiceText.includes('setInterval(() => { void refreshSpeechCatalog(speechClient()) }, 2000)')
  && voiceText.includes('result.ok === true ? result.value : result')
  && voiceText.includes("import { clientContext } from '../../shared/plugin-context.js'")
  && !/https?:\/\//u.test(voiceText))
const previousConsoleError = console.error
console.error = () => {}
let unavailableMarkup
try {
  unavailableMarkup = renderToStaticMarkup(createElement(function Probe() {
    const dictation = useVoiceDictation({ inputRef: { current: null }, value: '', onChange: () => {} })
    return createElement('div', null, dictation.trigger, dictation.row)
  }))
} finally {
  console.error = previousConsoleError
}
ok('unavailable voice renders no trigger or row before any effect runs', unavailableMarkup === '<div></div>')

/* -------------------------------------------------------------- capture -- */
const wave = encodeWave(new Float32Array([-1, 1, 0]))
const view = new DataView(wave.buffer, wave.byteOffset, wave.byteLength)
const tag = at => String.fromCharCode(...wave.subarray(at, at + 4))
ok('WAV is canonical 16 kHz mono PCM16 with exact 44-byte header plus samples',
  wave.byteLength === 50 && tag(0) === 'RIFF' && tag(8) === 'WAVE' && tag(12) === 'fmt '
  && view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1
  && view.getUint16(22, true) === 1 && view.getUint32(24, true) === 16000
  && view.getUint32(28, true) === 32000 && view.getUint16(32, true) === 2
  && view.getUint16(34, true) === 16 && tag(36) === 'data' && view.getUint32(40, true) === 6
  && view.getInt16(44, true) === -32768 && view.getInt16(46, true) === 32767 && view.getInt16(48, true) === 0)
ok('WAV samples clamp outside [-1, 1]',
  (() => {
    const clipped = encodeWave(new Float32Array([-3, 4]))
    const data = new DataView(clipped.buffer, clipped.byteOffset, clipped.byteLength)
    return data.getInt16(44, true) === -32768 && data.getInt16(46, true) === 32767
  })())
ok('audioBase64 sends raw WAV base64 for the Remote carrier',
  audioBase64(wave) === Buffer.from(wave).toString('base64') && audioBase64(wave).length === 68)
ok('classified capture failures map to localized feedback and cancellation stays silent',
  voiceErrorKey(new VoiceRecordingError('permission')) === 'voicePermission'
  && voiceErrorKey(new VoiceRecordingError('deviceMissing')) === 'voiceDeviceMissing'
  && voiceErrorKey(new VoiceRecordingError('interrupted')) === 'voiceInterrupted'
  && voiceErrorKey(new VoiceRecordingError('unavailable')) === 'voiceUnavailable'
  && voiceErrorKey(new VoiceRecordingError('empty')) === 'voiceEmpty'
  && voiceErrorKey(new VoiceRecordingError('tooLarge')) === 'voiceTooLarge'
  && voiceErrorKey(new VoiceRecordingError('cancelled')) === null
  && voiceErrorKey(new Error('boom')) === null)

/* ------------------------------------------------------------ insertion -- */
const atHome = insertDictation('', '你好', 0, 0)
ok('empty draft receives the transcript at its caret',
  atHome.value === '你好' && atHome.caret === 2)
const mid = insertDictation('先写一句话再说', '中间', 2, 2)
ok('transcript inserts at the captured caret without replacing surrounding text',
  mid.value === '先写中间一句话再说' && mid.caret === 4)
const replace = insertDictation('把旧词换成新词', '新的表达', 1, 3)
ok('recorded selection is replaced and the caret follows inserted text',
  replace.value === '把新的表达换成新词' && replace.caret === 5)
ok('malformed ranges clamp instead of splitting the draft',
  insertDictation('abc', 'X', -9, 99).value === 'X'
  && insertDictation('abc', 'X', 9, 2).value === 'abcX'
  && insertDictation(null, null, null, null).value === '')
ok('both Typert RemoteResult and bare transcript shapes are accepted',
  JSON.stringify(readTranscriptResult({ ok: true, value: { text: '识别结果' } })) === JSON.stringify({ ok: true, text: '识别结果' })
  && JSON.stringify(readTranscriptResult({ text: '直接文本' })) === JSON.stringify({ ok: true, text: '直接文本' })
  && readTranscriptResult({ ok: false, error: { message: '服务不可用' } }).ok === false
  && readTranscriptResult({ ok: false, error: { message: '服务不可用' } }).message === '服务不可用'
  && readTranscriptResult(null).ok === false)
ok('transcription never auto-sends and never rewrites a changed draft',
  !voiceText.includes('sendDraft') && !voiceText.includes('.prompt(')
  && voiceText.includes('if (!outcome.ok)')
  && voiceText.includes('if (outcome.text === \'\')')
  && voiceText.includes('if (live.value === current.startValue)')
  && voiceText.includes("setPending(text)")
  && voiceText.includes("format('voiceConflict')")
  && voiceText.includes('onClick: insertPending')
  && paneText.includes('onChange: value => writeDraft(activeSlot, value)'))

/* ----------------------------------------------------------- integration -- */
ok('the existing plugin chat composer owns one shared voice hook for both slots',
  paneText.includes("import { useVoiceDictation } from './voice-input.js'")
  && paneText.includes('const dictation = useVoiceDictation({')
  && paneText.includes('inputRef,')
  && paneText.includes('value: draft,')
  && paneText.includes('scopeKey: `${chatKey}|${activeSlot}`')
  && paneText.includes('dictation.row,')
  && paneText.includes('dictation.trigger,'))
ok('recording has cancel/stop, amplitude waveform, auto-stop and state cancellation',
  voiceText.includes("className: 'md-flux-voice-wave'")
  && voiceText.includes("format('voiceStop')")
  && voiceText.includes('current.maxDuration * 1000')
  && voiceText.includes('new AbortController()')
  && voiceText.includes("window.addEventListener('blur', windowBlur)")
  && voiceText.includes("document.addEventListener('visibilitychange', visibility)")
  && voiceText.includes("event.key === 'Escape'")
  && voiceText.includes('seenScope.current === scopeKey'))
ok('capture resources are released on cancel, stop, interruption and host limit',
  voiceText.includes('await this.dispose()')
  && voiceText.includes('this.lifetime.abort()')
  && voiceText.includes('track.stop()')
  && voiceText.includes('await context.close()')
  && voiceText.includes('Math.floor(duration * 16000)')
  && voiceText.includes('bytes.byteLength > current.maxAudioBytes'))
ok('microphone is exposed only by the hook state and remains hidden without readiness',
  /const trigger = usable && phase === 'idle'/.test(voiceText)
  && /const row = phase === 'idle'\s*\?\s*null/.test(voiceText)
  && !/type: 'file'[^\n]*capture/u.test(voiceText)
  && !/getUserMedia\([^\n]*video: true/u.test(voiceText))

const voiceKeys = [
  'voiceDictate', 'voiceCloudDictate', 'voiceStart', 'voiceStop', 'voiceCancel', 'voiceDiscard',
  'voiceRequesting', 'voiceRecording', 'voiceTranscribing', 'voiceWaking', 'voiceEmpty', 'voiceConflict',
  'voiceInsert', 'voiceRetry', 'voiceFailed', 'voicePermission', 'voiceDeviceMissing', 'voiceInterrupted',
  'voiceUnavailable', 'voiceTooLarge',
]
ok('all voice copy has both Chinese and English entries',
  voiceKeys.every(key => typeof zh[key] === 'string' && zh[key] !== '' && typeof en[key] === 'string' && en[key] !== ''))
const voiceCss = FLUX_CHAT_CSS.slice(
  FLUX_CHAT_CSS.indexOf('Official-parity dictation:'),
  FLUX_CHAT_CSS.indexOf('Real status data:', FLUX_CHAT_CSS.indexOf('Official-parity dictation:')),
)
ok('voice UI styles stay scoped to FLUX chat and use the existing tokens only',
  voiceCss.includes('.md-chat-pane.md-flux .md-flux-voice-mic')
  && voiceCss.includes('.md-chat-pane.md-flux .md-flux-voice-row')
  && voiceCss.includes('.md-chat-pane.md-flux .md-flux-voice-wave')
  && voiceCss.includes('.md-chat-pane.md-flux .md-flux-voice-action')
  && !/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu.test(voiceCss)
  && voiceCss.includes('var(--flux-blue)')
  && voiceCss.includes('var(--flux-surface)'))
ok('the composer textarea no longer paints the native bottom-right resize grip', /resize:\s*none;/u.test(FLUX_CHAT_CSS) && !/resize:\s*vertical;/u.test(FLUX_CHAT_CSS))
ok('the chat-log resize target draws only a thin hover hairline through its invisible drag area',
  /\.md-flux-log-resize:hover\s*\{[^}]*linear-gradient\(to bottom, transparent 3px, var\(--flux-line-strong\) 3px, var\(--flux-line-strong\) 5px, transparent 5px\)/u.test(FLUX_CHAT_CSS)
  && !/\.md-flux-log-resize:hover\s*\{[^}]*color-mix/u.test(FLUX_CHAT_CSS)
  && FLUX_CHAT_CSS.includes('.md-chat-pane.md-flux .md-flux-log-resize {')
  && FLUX_CHAT_CSS.includes('cursor: row-resize;'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT VOICE FAILED (${failures})`)
  process.exit(1)
}
console.log('chat voice ok')
