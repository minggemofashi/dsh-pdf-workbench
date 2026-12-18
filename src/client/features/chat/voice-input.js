/**
 * Official-parity speech dictation for the plugin's own chat composers.
 *
 * The native DSH voice bundle contributes its microphone only to the native
 * composer. Its speech Remote, however, is shared: this module follows the
 * same readiness catalog, captures one microphone recording as 16 kHz mono
 * PCM16 WAV, asks `remote.speech.transcribe` for the text, and inserts the
 * editable transcript into this plugin's draft. Nothing is sent automatically.
 *
 * When the official voice bundle is absent, disabled, signed out or still
 * preparing its recognizer, the hook renders no microphone at all.
 *
 * @module dsh-pdf-workbench/client/features/chat/voice-input
 */

import { format } from '../../shared/locale.js'
import { clientContext } from '../../shared/plugin-context.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

    /** The native speech selection accepts a recording in these preparation phases. */
    const VOICE_READY_PHASES = new Set(['ready', 'standby', 'waking'])

    /** One classified capture failure, mirroring the official voice input's cases. */
    class VoiceRecordingError extends Error {
      /**
       * @param {'unavailable' | 'permission' | 'empty' | 'cancelled' | 'interrupted' | 'deviceMissing' | 'tooLarge'} kind - failure class.
       */
      constructor(kind) {
        super(kind)
        this.name = 'VoiceRecordingError'
        this.kind = kind
      }
    }

    /**
     * Encode mono floating-point samples as the canonical PCM16 WAV accepted by
     * the Host speech controller.
     * @param {Float32Array} samples - native-resampled 16 kHz mono samples.
     * @returns {Uint8Array} complete little-endian WAV bytes.
     */
    function encodeWave(samples) {
      const bytes = new Uint8Array(44 + samples.length * 2)
      const view = new DataView(bytes.buffer)
      const text = (at, value) => {
        for (let index = 0; index < value.length; index += 1) bytes[at + index] = value.charCodeAt(index)
      }
      text(0, 'RIFF')
      view.setUint32(4, bytes.length - 8, true)
      text(8, 'WAVE')
      text(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, 16000, true)
      view.setUint32(28, 32000, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      text(36, 'data')
      view.setUint32(40, samples.length * 2, true)
      for (let index = 0; index < samples.length; index += 1) {
        const sample = Math.max(-1, Math.min(1, samples[index]))
        view.setInt16(44 + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true)
      }
      return bytes
    }

    /**
     * Encode WAV bytes for the existing JSON Remote carrier.
     * @param {Uint8Array} bytes - complete recording.
     * @returns {string} base64 with no data URL prefix.
     */
    function audioBase64(bytes) {
      let text = ''
      for (let index = 0; index < bytes.length; index += 8192) {
        text += String.fromCharCode(...bytes.subarray(index, index + 8192))
      }
      return btoa(text)
    }

    /**
     * Convert an unknown capture exception to the closed failure vocabulary.
     * @param {*} error - exception raised by getUserMedia.
     * @returns {VoiceRecordingError} the classified failure.
     */
    function captureFailureOf(error) {
      if (error instanceof VoiceRecordingError) return error
      const name = error !== null && typeof error === 'object' ? error.name : ''
      if (name === 'NotAllowedError' || name === 'SecurityError') return new VoiceRecordingError('permission')
      if (name === 'NotFoundError' || name === 'OverconstrainedError') return new VoiceRecordingError('deviceMissing')
      return new VoiceRecordingError('unavailable')
    }

    /**
     * One browser microphone recording: MediaRecorder captures audio, Web
     * Audio measures the live level, and stop() resamples to the Host's
     * 16 kHz mono PCM16 WAV. Cancellation and resource release are shared.
     */
    class VoiceRecording {
      constructor() {
        this.stream = undefined
        this.recorder = undefined
        this.context = undefined
        this.analyser = undefined
        this.samples = new Float32Array(256)
        this.chunks = []
        this.lifetime = new AbortController()
        this.disposal = undefined
        this.onError = undefined
      }

      /**
       * Acquire the default microphone and begin recording.
       * @param {(failure: VoiceRecordingError) => void} [onError] - late device interruption callback.
       * @returns {Promise<void>} after MediaRecorder has started.
       */
      async start(onError) {
        this.onError = typeof onError === 'function' ? onError : undefined
        if (typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined'
          || typeof OfflineAudioContext === 'undefined') {
          throw new VoiceRecordingError('unavailable')
        }
        const devices = typeof navigator !== 'undefined' && navigator !== null ? navigator.mediaDevices : undefined
        if (devices === undefined || devices === null || typeof devices.getUserMedia !== 'function') {
          throw new VoiceRecordingError('unavailable')
        }
        let stream
        try {
          stream = await devices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
          })
        } catch (error) {
          throw captureFailureOf(error)
        }
        if (this.lifetime.signal.aborted) {
          stream.getTracks().forEach(track => { track.stop() })
          throw new VoiceRecordingError('cancelled')
        }
        this.stream = stream
        try {
          this.context = new AudioContext()
          this.analyser = this.context.createAnalyser()
          this.analyser.fftSize = this.samples.length
          this.context.createMediaStreamSource(stream).connect(this.analyser)
          for (const track of stream.getTracks()) {
            track.addEventListener('ended', () => { this.interrupted() })
          }
          this.recorder = new MediaRecorder(stream)
          this.recorder.ondataavailable = event => {
            if (!this.lifetime.signal.aborted && event.data !== undefined && event.data.size > 0) this.chunks.push(event.data)
          }
          this.recorder.onerror = () => { this.interrupted() }
          this.recorder.start()
        } catch (error) {
          await this.dispose()
          throw captureFailureOf(error)
        }
      }

      /** Invalidate a live recording when its device disappears. */
      interrupted() {
        if (this.lifetime.signal.aborted) return
        const notify = this.onError
        this.onError = undefined
        void this.dispose()
        try {
          if (notify !== undefined) notify(new VoiceRecordingError('interrupted'))
        } catch {
          /* A disposed consumer must not be called back into. */
        }
      }

      /**
       * Read the live microphone signal.
       * @returns {number} the measured RMS level, or zero outside capture.
       */
      amplitude() {
        if (this.analyser === undefined) return 0
        this.analyser.getFloatTimeDomainData(this.samples)
        let sum = 0
        for (const sample of this.samples) sum += sample * sample
        return Math.sqrt(sum / this.samples.length)
      }

      /**
       * Finish capture, resample to 16 kHz mono and return canonical WAV.
       * @param {number} maxDurationSeconds - truncate timer overshoot to the Host limit.
       * @returns {Promise<Uint8Array>} the WAV bytes.
       */
      async stop(maxDurationSeconds) {
        const recorder = this.recorder
        const context = this.context
        if (recorder === undefined || context === undefined || recorder.state !== 'recording') {
          await this.dispose()
          throw new VoiceRecordingError('empty')
        }
        try {
          await new Promise((resolve, reject) => {
            recorder.onstop = () => { resolve() }
            recorder.onerror = () => { reject(new VoiceRecordingError('empty')) }
            recorder.stop()
          })
          if (this.stream !== undefined) this.stream.getTracks().forEach(track => { track.stop() })
          if (this.lifetime.signal.aborted) throw new VoiceRecordingError('cancelled')
          const blob = new Blob(this.chunks, { type: recorder.mimeType })
          if (blob.size === 0) throw new VoiceRecordingError('empty')
          const decoded = await context.decodeAudioData(await blob.arrayBuffer())
          if (this.lifetime.signal.aborted) throw new VoiceRecordingError('cancelled')
          const requested = Number(maxDurationSeconds)
          const duration = Number.isFinite(requested) && requested > 0 ? Math.min(decoded.duration, requested) : decoded.duration
          const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(duration * 16000)), 16000)
          const source = offline.createBufferSource()
          source.buffer = decoded
          source.connect(offline.destination)
          source.start()
          const resampled = await offline.startRendering()
          if (this.lifetime.signal.aborted) throw new VoiceRecordingError('cancelled')
          return encodeWave(resampled.getChannelData(0))
        } finally {
          await this.dispose()
        }
      }

      /**
       * Release the recorder, microphone tracks and AudioContext once.
       * @returns {Promise<void>} after all owned resources are released.
       */
      dispose() {
        if (this.disposal === undefined) {
          this.disposal = this.release().catch(() => undefined)
        }
        return this.disposal
      }

      /** @returns {Promise<void>} the single resource release. */
      async release() {
        this.lifetime.abort()
        this.onError = undefined
        const recorder = this.recorder
        this.recorder = undefined
        if (recorder !== undefined && recorder.state === 'recording') {
          try { recorder.stop() } catch { /* already stopped by the browser */ }
        }
        if (this.stream !== undefined) {
          this.stream.getTracks().forEach(track => { track.stop() })
          this.stream = undefined
        }
        const context = this.context
        this.context = undefined
        this.analyser = undefined
        this.chunks = []
        try {
          if (context !== undefined && context.state !== 'closed') await context.close()
        } finally {
          /* settled */
        }
      }
    }

    /* ---------------------------------------------------------- readiness -- */

    /** @type {{ catalog: object | null, connected: boolean, error: string | null }} */
    let speechReadiness = { catalog: null, connected: false, error: null }
    const speechListeners = new Set()
    let speechObservation = null

    /** Publish one immutable readiness snapshot to every mounted composer. */
    function publishSpeech(next) {
      speechReadiness = next
      for (const listener of [...speechListeners]) {
        try { listener() } catch { /* one mounted consumer must not hide another */ }
      }
    }

    /** @returns {*} the official speech Remote namespace, when mounted. */
    function speechClient() {
      try {
        if (clientContext === null || clientContext === undefined) return null
        // DSH mounts each generated Remote namespace as its own Cordis service
        // (`remote.speech`), not as a property of the root `remote` service.
        // The native voice plugin reaches it as `ctx.remote.speech`, which
        // Cordis resolves through this dotted service key.
        const speech = typeof clientContext.get === 'function' ? clientContext.get('remote.speech') : null
        if (speech !== null && speech !== undefined && typeof speech.follow === 'function'
          && typeof speech.transcribe === 'function') return speech
        const remote = clientContext.remote ?? (typeof clientContext.get === 'function' ? clientContext.get('remote') : null)
        const nested = remote !== null && remote !== undefined ? remote.speech : null
        return nested !== null && nested !== undefined && typeof nested.follow === 'function'
          && typeof nested.transcribe === 'function' ? nested : null
      } catch {
        return null
      }
    }

    /** Follow the official Host readiness stream once for the whole plugin. */
    function ensureSpeechObservation() {
      if (speechObservation !== null) return
      let remote = null
      let speech = null
      try {
        remote = clientContext === null ? null : (clientContext.remote ?? clientContext.get('remote'))
        speech = speechClient()
      } catch {
        return
      }
      if (remote === null || remote === undefined || typeof remote.$stream !== 'function' || speech === null) return
      // The official UI consumes a reconnecting stream. Also take the
      // controller's one-shot catalog immediately: it seeds a usable snapshot
      // even if the stream is still opening (or the host exposes only catalog
      // through this proxy). Follow remains the live authority afterwards.
      void refreshSpeechCatalog(speech)
      const fail = error => {
        publishSpeech({
          ...speechReadiness,
          connected: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      try {
        const stream = remote.$stream({
          name: 'PDF desk speech readiness',
          open: signal => speech.follow(signal),
          ended: () => new Error('Speech readiness stream ended'),
          carrierFailed: fail,
        })
        speechObservation = stream
        ;(async () => {
          try {
            for await (const item of stream) {
              publishSpeech({ catalog: item.value, connected: true, error: null })
              item.accept()
            }
            publishSpeech({
              ...speechReadiness,
              connected: false,
              error: 'Speech readiness stream ended',
            })
          } catch (error) {
            fail(error)
          }
        })()
      } catch (error) {
        fail(error)
      }
    }

    /**
     * Pull the official controller's complete one-shot catalog. This seeds the
     * live stream's first frame and is also the periodic fallback when a
     * particular transport proxy does not surface `$stream` frames.
     * @param {*} speech - the official speech Remote namespace.
     * @returns {Promise<void>} completion; failures only leave the trigger hidden.
     */
    async function refreshSpeechCatalog(speech) {
      if (speech === null || speech === undefined || typeof speech.catalog !== 'function') return
      try {
        const result = await speech.catalog()
        if (result !== null && result !== undefined && result.ok === false) return
        const catalog = result !== null && result !== undefined && result.ok === true ? result.value : result
        if (catalog !== null && catalog !== undefined && typeof catalog === 'object' && Array.isArray(catalog.providers)) {
          publishSpeech({ catalog, connected: true, error: null })
        }
      } catch {
        /* Keep the last known snapshot; the live stream owns disconnect notices. */
      }
    }

    /**
     * Whether the official speech selection can start a recording right now.
     * @param {*} catalog - latest official speech catalog, or null.
     * @param {boolean} connected - whether its readiness stream is live.
     * @returns {boolean} true only for a ready/waking selected provider.
     */
    function voiceReady(catalog, connected) {
      if (connected !== true || catalog === null || catalog === undefined || typeof catalog !== 'object') return false
      const selection = catalog.selection
      const providers = Array.isArray(catalog.providers) ? catalog.providers : []
      const provider = selection !== null && selection !== undefined && typeof selection === 'object'
        ? providers.find(item => item !== null && item !== undefined && item.id === selection.providerId)
        : undefined
      const phase = provider !== null && provider !== undefined && provider.preparation !== null
        && provider.preparation !== undefined ? provider.preparation.phase : ''
      return VOICE_READY_PHASES.has(phase)
    }

    /** Subscribe this composer to the shared official readiness snapshot. */
    function useVoiceReadiness() {
      const [snapshot, setSnapshot] = useState(speechReadiness)
      useEffect(() => {
        let alive = true
        const listener = () => { if (alive) setSnapshot(speechReadiness) }
        speechListeners.add(listener)
        ensureSpeechObservation()
        setSnapshot(speechReadiness)
        const poll = setInterval(() => { void refreshSpeechCatalog(speechClient()) }, 2000)
        return () => {
          alive = false
          clearInterval(poll)
          speechListeners.delete(listener)
        }
      }, [])
      return snapshot
    }

    /* ----------------------------------------------------------- transcript -- */

    /**
     * Read either a Typert RemoteResult or a bare transcript safely.
     * @param {*} result - speech.transcribe settlement.
     * @returns {{ ok: true, text: string } | { ok: false, message: string }} normalized outcome.
     */
    function readTranscriptResult(result) {
      if (result !== null && result !== undefined && typeof result === 'object') {
        if (result.ok === true) {
          const value = result.value
          return { ok: true, text: value !== null && value !== undefined && typeof value.text === 'string' ? value.text : '' }
        }
        if (result.ok === false) {
          const error = result.error
          const message = error !== null && error !== undefined && typeof error.message === 'string'
            ? error.message : 'unexpected response'
          return { ok: false, message }
        }
        if (typeof result.text === 'string') return { ok: true, text: result.text }
      }
      return { ok: false, message: 'unexpected response' }
    }

    /**
     * Insert editable transcript text into the captured draft range.
     * @param {string} value - current draft text.
     * @param {string} text - recognized text.
     * @param {number} start - captured selection start.
     * @param {number} end - captured selection end.
     * @returns {{ value: string, caret: number }} next draft and its caret position.
     */
    function insertDictation(value, text, start, end) {
      const source = typeof value === 'string' ? value : ''
      const words = typeof text === 'string' ? text : ''
      const from = Number.isInteger(start) ? Math.max(0, Math.min(source.length, start)) : source.length
      const to = Number.isInteger(end) ? Math.max(from, Math.min(source.length, end)) : from
      return {
        value: source.slice(0, from) + words + source.slice(to),
        caret: from + words.length,
      }
    }

    /**
     * Locale key for a classified capture error; null means use the generic prefix.
     * @param {*} failure - thrown value.
     * @returns {string | null} a pdfDesk locale key, or null.
     */
    function voiceErrorKey(failure) {
      if (!(failure instanceof VoiceRecordingError)) return null
      if (failure.kind === 'permission') return 'voicePermission'
      if (failure.kind === 'deviceMissing') return 'voiceDeviceMissing'
      if (failure.kind === 'interrupted') return 'voiceInterrupted'
      if (failure.kind === 'empty') return 'voiceEmpty'
      if (failure.kind === 'tooLarge') return 'voiceTooLarge'
      if (failure.kind === 'unavailable') return 'voiceUnavailable'
      return null
    }

    /**
     * The sentence shown in the capture row for one failed capture/transcribe.
     * @param {*} failure - thrown value.
     * @returns {string} localized feedback; '' for a cancelled capture.
     */
    function voiceFailureMessage(failure) {
      if (failure instanceof VoiceRecordingError && failure.kind === 'cancelled') return ''
      const key = voiceErrorKey(failure)
      if (key !== null) return format(key)
      const message = failure instanceof Error ? failure.message
        : (failure !== null && failure !== undefined && typeof failure.message === 'string' ? failure.message : String(failure))
      return format('voiceFailed', { message })
    }

    /* ------------------------------------------------------------- capture UI -- */

    /** Outline microphone trigger, 18 px inside the square button. */
    function MicrophoneGlyph() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3Z' }),
        h('path', { d: 'M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7' }))
    }

    /** Small filled stop square. */
    function StopGlyph() {
      return h('svg', { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'currentColor', 'aria-hidden': 'true', focusable: 'false' },
        h('rect', { x: 7, y: 7, width: 10, height: 10, rx: 1.5 }))
    }

    /** Small cross for cancel/discard. */
    function CloseGlyph() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M7 7l10 10M17 7 7 17' }))
    }

    /** Live amplitude history; SVG geometry changes without React render churn. */
    function VoiceWaveform({ recording, label }) {
      const svg = useRef(null)
      useEffect(() => {
        const node = svg.current
        if (node === null || node === undefined || typeof node.querySelectorAll !== 'function') return undefined
        const bars = Array.from(node.querySelectorAll('line')).reverse().map(element => ({ element, level: 0 }))
        let frame = 0
        let previous = -Infinity
        const draw = now => {
          if (now - previous >= 50) {
            previous = now
            let next = recording !== null && recording !== undefined ? recording.amplitude() : 0
            for (const bar of bars) {
              const old = bar.level
              bar.level = next
              next = old
              const height = 1 + Math.min(1, bar.level * 5) * 17
              bar.element.setAttribute('y1', String(20 - height))
              bar.element.setAttribute('y2', String(20 + height))
            }
          }
          frame = requestAnimationFrame(draw)
        }
        frame = requestAnimationFrame(draw)
        return () => { cancelAnimationFrame(frame) }
      }, [recording])
      return h('svg', {
        ref: svg, className: 'md-flux-voice-wave', viewBox: '0 0 640 40', preserveAspectRatio: 'none',
        role: 'img', 'aria-label': label,
      }, Array.from({ length: 80 }, (_, index) => h('line', {
        key: index, x1: index * 8 + 4, x2: index * 8 + 4, y1: 19, y2: 21,
        stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.25 + index / 120,
      })))
    }

    /**
     * Dictation state and the two nodes a composer places in its own chrome:
     * `trigger` beside Send while idle, and `row` above the input while a
     * recording/transcription/feedback is active. The draft is never submitted.
     *
     * @param {{ inputRef: { current: HTMLTextAreaElement | null }, value: string, onChange: (next: string) => void, scopeKey?: string }} options
     *   controlled draft, its textarea ref and the draft identity (chapter|slot).
     * @returns {{ trigger: object | null, row: object | null }} render nodes.
     */
    function useVoiceDictation(options) {
      const inputRef = options.inputRef
      const value = typeof options.value === 'string' ? options.value : ''
      const onChange = typeof options.onChange === 'function' ? options.onChange : () => {}
      const scopeKey = typeof options.scopeKey === 'string' ? options.scopeKey : ''
      const readiness = useVoiceReadiness()
      const usable = voiceReady(readiness.catalog, readiness.connected)
      const [phase, setPhase] = useState('idle')
      const [message, setMessage] = useState('')
      const [pending, setPending] = useState('')
      const active = useRef(null)
      const generation = useRef(0)
      const caret = useRef(null)
      const latest = useRef(null)
      latest.current = { value, onChange, inputRef, usable, readiness }

      // Place the caret only after React has committed the inserted draft.
      useEffect(() => {
        const at = caret.current
        if (at === null) return
        caret.current = null
        const input = inputRef !== null && inputRef !== undefined ? inputRef.current : null
        if (input === null || input === undefined) return
        if (typeof input.focus === 'function') input.focus()
        if (typeof input.setSelectionRange === 'function') input.setSelectionRange(at, at)
      }, [value, inputRef])

      /** Stop the current capture and invalidate any late settlement. */
      const discardCurrent = () => {
        generation.current += 1
        const current = active.current
        active.current = null
        if (current !== null && current !== undefined) {
          if (current.timer !== undefined && current.timer !== null) clearTimeout(current.timer)
          if (typeof current.abort?.abort === 'function') current.abort.abort()
          void current.capture.dispose()
        }
      }

      /** Forget the current capture and clear its transient UI. */
      const abandon = () => {
        discardCurrent()
        setPending('')
        setMessage('')
        setPhase('idle')
      }

      /** Start one capture at the textarea's current selection. */
      const startRecording = async () => {
        const live = latest.current
        if (!voiceReady(live.readiness.catalog, live.readiness.connected) || active.current !== null) return
        const catalog = live.readiness.catalog
        const selection = catalog.selection
        if (selection === null || selection === undefined || typeof selection.providerId !== 'string') return
        const input = live.inputRef !== null && live.inputRef !== undefined ? live.inputRef.current : null
        const start = input !== null && input !== undefined && Number.isInteger(input.selectionStart)
          ? input.selectionStart : live.value.length
        const end = input !== null && input !== undefined && Number.isInteger(input.selectionEnd)
          ? input.selectionEnd : start
        const capture = new VoiceRecording()
        const controller = new AbortController()
        const current = {
          capture,
          abort: controller,
          start,
          end,
          startValue: live.value,
          providerId: selection.providerId,
          language: typeof selection.language === 'string' ? selection.language : 'auto',
          maxDuration: Number(catalog.maxDurationSeconds) > 0 ? Number(catalog.maxDurationSeconds) : undefined,
          maxAudioBytes: Number(catalog.maxAudioBytes) > 0 ? Number(catalog.maxAudioBytes) : undefined,
          phase: 'requesting',
          timer: undefined,
        }
        const run = ++generation.current
        active.current = current
        setPending('')
        setMessage('')
        setPhase('requesting')
        try {
          await capture.start(failure => {
            if (run !== generation.current || active.current !== current || current.phase === 'transcribing') return
            active.current = null
            controller.abort()
            void capture.dispose()
            setPending('')
            setMessage(voiceFailureMessage(failure))
            setPhase('feedback')
          })
          if (run !== generation.current || active.current !== current) return
          current.phase = 'recording'
          setPhase('recording')
          if (current.maxDuration !== undefined) {
            current.timer = setTimeout(() => {
              if (run === generation.current && active.current === current) void finishRecording(run)
            }, current.maxDuration * 1000)
          }
        } catch (failure) {
          if (run !== generation.current || active.current !== current) return
          active.current = null
          await capture.dispose()
          if (failure instanceof VoiceRecordingError && failure.kind === 'cancelled') {
            setPhase('idle')
            return
          }
          setPending('')
          setMessage(voiceFailureMessage(failure))
          setPhase('feedback')
        }
      }

      /** Write a successful transcript at its captured span, or keep it pending on a conflict. */
      const placeTranscript = (text, current) => {
        const live = latest.current
        if (live.value === current.startValue) {
          const next = insertDictation(live.value, text, current.start, current.end)
          caret.current = next.caret
          live.onChange(next.value)
          setPending('')
          setMessage('')
          setPhase('idle')
          return
        }
        setPending(text)
        setMessage(format('voiceConflict'))
        setPhase('feedback')
      }

      /** Stop capture, transcribe through the official speech Remote, then insert editable text. */
      const finishRecording = async expectedRun => {
        const current = active.current
        if (current === null || current === undefined || current.phase !== 'recording') return
        const run = generation.current
        if (expectedRun !== undefined && expectedRun !== run) return
        current.phase = 'transcribing'
        if (current.timer !== undefined && current.timer !== null) clearTimeout(current.timer)
        setPhase('transcribing')
        try {
          const bytes = await current.capture.stop(current.maxDuration)
          if (run !== generation.current) return
          if (current.maxAudioBytes !== undefined && bytes.byteLength > current.maxAudioBytes) {
            throw new VoiceRecordingError('tooLarge')
          }
          const speech = speechClient()
          if (speech === null) throw new Error(format('voiceUnavailable'))
          const result = await speech.transcribe({
            audioBase64: audioBase64(bytes),
            providerId: current.providerId,
            language: current.language,
          }, current.abort.signal)
          if (run !== generation.current) return
          active.current = null
          const outcome = readTranscriptResult(result)
          if (!outcome.ok) {
            setPending('')
            setMessage(format('voiceFailed', { message: outcome.message }))
            setPhase('feedback')
            return
          }
          if (outcome.text === '') {
            setPending('')
            setMessage(format('voiceEmpty'))
            setPhase('feedback')
            return
          }
          placeTranscript(outcome.text, current)
        } catch (failure) {
          if (run !== generation.current) return
          active.current = null
          if (failure instanceof VoiceRecordingError && failure.kind === 'cancelled') {
            setPhase('idle')
            return
          }
          setPending('')
          setMessage(voiceFailureMessage(failure))
          setPhase('feedback')
        }
      }

      /** Explicitly insert recognized text that was held after a draft edit. */
      const insertPending = () => {
        if (pending === '') return
        const live = latest.current
        const input = live.inputRef !== null && live.inputRef !== undefined ? live.inputRef.current : null
        const start = input !== null && input !== undefined && Number.isInteger(input.selectionStart)
          ? input.selectionStart : live.value.length
        const end = input !== null && input !== undefined && Number.isInteger(input.selectionEnd) ? input.selectionEnd : start
        const next = insertDictation(live.value, pending, start, end)
        caret.current = next.caret
        live.onChange(next.value)
        setPending('')
        setMessage('')
        setPhase('idle')
      }

      // A draft belongs to one chapter+slot. Switching those drops a late result;
      // leaving the pane stops the microphone and the in-flight transcription.
      const seenScope = useRef(scopeKey)
      useEffect(() => {
        if (seenScope.current === scopeKey) return
        seenScope.current = scopeKey
        abandon()
      }, [scopeKey])
      useEffect(() => () => { discardCurrent() }, [])

      // Official recording safety: losing the window or hiding the page cancels
      // a live capture; Escape cancels any pending capture/transcription.
      useEffect(() => {
        if (phase !== 'recording') return undefined
        const windowBlur = () => { abandon() }
        const visibility = () => { if (document.hidden === true) abandon() }
        window.addEventListener('blur', windowBlur)
        document.addEventListener('visibilitychange', visibility)
        return () => {
          window.removeEventListener('blur', windowBlur)
          document.removeEventListener('visibilitychange', visibility)
        }
      }, [phase])
      useEffect(() => {
        const onKeyDown = event => {
          if (event.key === 'Escape' && active.current !== null) abandon()
        }
        document.addEventListener('keydown', onKeyDown)
        return () => { document.removeEventListener('keydown', onKeyDown) }
      }, [])

      const current = active.current
      const providers = readiness.catalog !== null && readiness.catalog !== undefined
        && Array.isArray(readiness.catalog.providers) ? readiness.catalog.providers : []
      const selected = readiness.catalog !== null && readiness.catalog !== undefined
        && readiness.catalog.selection !== null && readiness.catalog.selection !== undefined
        ? providers.find(item => item !== null && item !== undefined && item.id === readiness.catalog.selection.providerId)
        : undefined
      const activeProvider = current !== null && current !== undefined
        ? providers.find(item => item !== null && item !== undefined && item.id === current.providerId)
        : undefined
      const provider = activeProvider !== undefined ? activeProvider : selected
      const dictationLabel = provider !== null && provider !== undefined && provider.location === 'cloud'
        ? format('voiceCloudDictate') : format('voiceDictate')
      const trigger = usable && phase === 'idle'
        ? h('button', {
          type: 'button',
          className: 'md-flux-voice-mic',
          title: dictationLabel,
          'aria-label': format('voiceStart'),
          onMouseDown: event => { event.preventDefault() },
          onClick: () => { void startRecording() },
        }, h(MicrophoneGlyph))
        : null

      let statusText = message
      if (phase === 'requesting') statusText = format('voiceRequesting')
      else if (phase === 'transcribing') {
        statusText = provider !== null && provider !== undefined && provider.preparation !== null
          && provider.preparation !== undefined && provider.preparation.phase === 'waking'
          ? format('voiceWaking')
          : format('voiceTranscribing')
      }
      const row = phase === 'idle'
        ? null
        : h('div', {
          className: 'md-flux-voice-row',
          role: 'group',
          'aria-label': dictationLabel,
          'data-voice-phase': phase,
        },
          h('button', {
            type: 'button',
            className: 'md-flux-voice-round',
            title: pending !== '' ? format('voiceDiscard') : format('voiceCancel'),
            'aria-label': pending !== '' ? format('voiceDiscard') : format('voiceCancel'),
            onClick: abandon,
          }, h(CloseGlyph)),
          phase === 'recording'
            ? h(VoiceWaveform, { recording: current !== null && current !== undefined ? current.capture : null, label: format('voiceRecording') })
            : h('span', {
              className: 'md-flux-voice-status',
              role: 'status',
              title: pending !== '' ? pending : statusText,
            }, statusText),
          phase === 'recording'
            ? h('button', {
              type: 'button',
              className: 'md-flux-voice-round md-flux-voice-stop',
              title: format('voiceStop'),
              'aria-label': format('voiceStop'),
              onClick: () => { void finishRecording() },
            }, h(StopGlyph))
            : null,
          phase === 'feedback' && pending !== ''
            ? h('button', {
              type: 'button',
              className: 'md-flux-voice-action',
              title: format('voiceInsert'),
              onClick: insertPending,
            }, format('voiceInsert'))
            : null,
          phase === 'feedback' && pending === '' && usable
            ? h('button', {
              type: 'button',
              className: 'md-flux-voice-round',
              title: format('voiceRetry'),
              'aria-label': format('voiceRetry'),
              onClick: () => { void startRecording() },
            }, h(MicrophoneGlyph))
            : null)

      return { trigger, row }
    }

export {
  VoiceRecordingError,
  VoiceRecording,
  audioBase64,
  encodeWave,
  insertDictation,
  readTranscriptResult,
  useVoiceDictation,
  voiceErrorKey,
  voiceFailureMessage,
  voiceReady,
}
