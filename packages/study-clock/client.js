/**
 * dsh-study-clock · Client half.
 *
 * A frame-wide floating capsule (no layout space) with an expandable panel.
 * The timer is anchored to monotonic time, so UI stalls and system clock
 * changes cannot stretch it; wall-clock timestamps are for records only.
 *
 * Records are posted to the Host in small batches and survive a failed request
 * in a memory queue. Segments carry the book they happened in, so switching
 * books mid-session still attributes time correctly.
 */
window.__ModuleLoader__.load({
  id: 'dsh-study-clock',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback } = React

    const DEFAULT_SETTINGS = Object.freeze({
      focusMin: 25,
      restMin: 5,
      longRestEvery: 4,
      longRestMin: 15,
      alert: false,
      sound: 'soft',
    })
    const TICK_MS = 250
    const SEGMENT_MAX_MS = 60_000
    const READ_POLL_MS = 5_000
    /** The workbench's settings tab writes the same key and announces changes. */
    const SETTINGS_EVENT = 'study-clock:settings-changed'

    const CSS = `
.sc-root {
  --sc-bg: var(--dsw-alias-bg-layer-2);
  --sc-border: var(--dsw-alias-border-l2);
  --sc-border-strong: var(--dsw-alias-border-l3);
  --sc-text: var(--dsw-alias-label-primary);
  --sc-text-sub: var(--dsw-alias-label-secondary);
  --sc-accent: var(--dsw-static-blue-600, #2563eb);
  --sc-fg: #ffffff;
  --sc-shadow: var(--dsw-elevation-soft);
  --sc-radius: 12px;
}
.sc-layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; }
.sc-stack { position: absolute; display: flex; flex-direction: column; align-items: flex-end; gap: 10px; touch-action: none; }
/* The reminder sits to the left of the capsule (or the open panel): the row
   grows leftward from the fixed right edge, so the timer never jumps. The
   bubble rides slightly above the capsule so the dot tail can fall toward it. */
.sc-row { display: flex; align-items: flex-start; gap: 30px; max-width: calc(100vw - 24px); }
.sc-row > .sc-capsule, .sc-row > .sc-panel { flex: 0 0 auto; }
.sc-head, .sc-capsule { cursor: grab; }
.sc-head:active, .sc-capsule:active { cursor: grabbing; }
.sc-panel, .sc-capsule { animation: sc-in 160ms ease-out; }
@keyframes sc-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .sc-panel, .sc-capsule { animation: none; }
  .sc-capsule { transition: none; }
}
.sc-capsule {
  pointer-events: auto; position: relative; width: 44px; height: 44px; display: grid; place-items: center;
  padding: 0; border: 1px solid var(--sc-border); border-radius: 50%;
  background: var(--sc-bg); color: var(--dsw-alias-state-success-primary, #16a34a);
  box-shadow: var(--sc-shadow); font: 13px/1 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  cursor: grab; transition: opacity 160ms ease-out, border-color 160ms ease-out, color 160ms ease-out;
}
.sc-capsule[data-state="focus"] { color: var(--dsw-alias-state-error-primary, #dc2626); }
.sc-capsule[data-state="paused"] { color: var(--dsw-alias-state-warn-primary, #d97706); }
.sc-capsule[data-dim="1"] { opacity: .4; }
.sc-capsule:hover { border-color: var(--sc-border-strong); }
.sc-capsule svg { display: block; }
.sc-ring { position: absolute; inset: 0; transform: rotate(-90deg); pointer-events: none; }
.sc-ring circle { fill: none; stroke: currentColor; }
.sc-ring-bg { opacity: .18; }
.sc-panel {
  pointer-events: auto; width: 300px; padding: 14px 16px 10px; border: 1px solid var(--sc-border);
  border-radius: var(--sc-radius); background: var(--sc-bg); color: var(--sc-text);
  box-shadow: var(--sc-shadow); font: 13px/1.5 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
}
.sc-head { display: flex; align-items: center; gap: 8px; }
.sc-status { flex: 1; font-size: 12px; color: var(--sc-text-sub); }
.sc-btn { width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--sc-text-sub); font: inherit; }
.sc-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); }
.sc-setting { min-height: 36px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sc-setting > span { color: var(--sc-text-sub); }
.sc-presets { display: flex; gap: 4px; align-items: center; }
.sc-chip { height: 24px; padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 6px; background: transparent; color: var(--sc-text); font: 12px/1 inherit; font-family: inherit; }
.sc-chip[data-on="1"] { border-color: var(--sc-accent); color: var(--sc-accent); }
.sc-chip:hover { border-color: var(--sc-border-strong); }
.sc-input { width: 52px; height: 24px; padding: 0 6px; border: 1px solid var(--sc-border); border-radius: 6px; background: transparent; color: var(--sc-text); font: 12px/1 inherit; font-family: inherit; }
.sc-select { width: 84px; padding: 0 4px; }
.sc-grip { display: grid; grid-template-columns: repeat(2, 3px); gap: 3px; }
.sc-grip i { width: 3px; height: 3px; border-radius: 50%; background: var(--sc-text-sub); opacity: .55; }
.sc-ring-wrap { position: relative; width: 112px; height: 112px; margin: 14px auto 6px; }
.sc-ring-wrap svg { transform: rotate(-90deg); display: block; }
.sc-ring-track { stroke: var(--sc-border); }
.sc-ring-bar { stroke: var(--sc-accent); }
.sc-ring-center { position: absolute; inset: 0; display: grid; place-items: center; font-size: 28px; font-weight: 600; letter-spacing: .5px; }
.sc-plan { text-align: center; font-size: 12px; color: var(--sc-text-sub); margin-bottom: 6px; }
.sc-context { text-align: center; font-size: 12px; color: var(--sc-text-sub); margin: 0 0 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-primary { width: 100%; height: 40px; border: 1px solid transparent; border-radius: 6px; background: var(--sc-accent); color: var(--sc-fg); font: 600 13px/1 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif; }
.sc-primary[disabled] { opacity: .55; }
.sc-actions { display: flex; justify-content: space-between; padding: 8px 2px 10px; }
.sc-text-btn { border: 0; background: transparent; color: var(--sc-text-sub); font: inherit; padding: 2px 0; }
.sc-text-btn[disabled] { opacity: .5; }
.sc-stats { border-top: 1px solid var(--sc-border); }
.sc-stat { height: 36px; display: flex; align-items: center; justify-content: space-between; }
.sc-stat span:first-child { color: var(--sc-text-sub); }
.sc-foot { display: flex; justify-content: flex-end; border-top: 1px solid var(--sc-border); padding-top: 6px; }
.sc-banner { margin: 0 0 10px; padding: 8px 10px; border: 1px solid var(--sc-border); border-radius: 6px; background: var(--dsw-alias-bg-layer-1, transparent); color: var(--sc-text-sub); font-size: 12px; }
.sc-banner[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary, #d97706); }
.sc-toast {
  pointer-events: auto; position: relative; flex: 0 1 auto; width: max-content; max-width: min(400px, 100%); min-width: 0; box-sizing: border-box;
  padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 10px; background: var(--sc-bg);
  color: var(--sc-text); box-shadow: var(--sc-shadow); cursor: pointer;
  font: 13px/1.5 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  margin-top: -10px;
  animation: sc-toast-in 160ms ease-out;
}
/* With the panel open the bubble starts level with it instead of above it. */
.sc-row[data-open="true"] .sc-toast { margin-top: 0; }
@keyframes sc-toast-in { from { opacity: 0; transform: translateX(8px); } to { opacity: 1; transform: none; } }
/* Two shrinking dots bridge the bubble to the capsule: a speech-bubble tail
   without a triangle, angled down toward the capsule's middle. */
.sc-toast::before,
.sc-toast::after {
  content: ""; position: absolute; box-sizing: border-box; border-radius: 50%;
  background: var(--sc-bg); border: 1px solid var(--sc-border);
}
.sc-toast::before { width: 12px; height: 12px; right: -16px; top: calc(50% + 2px); }
.sc-toast::after { width: 8px; height: 8px; right: -28px; top: calc(50% + 12px); }
@media (prefers-reduced-motion: reduce) {
  .sc-toast { animation: none; }
}
.sc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`

    function two(value) {
      return String(value).padStart(2, '0')
    }

    function clock(ms) {
      const total = Math.max(0, Math.ceil(ms / 1000))
      return `${two(Math.floor(total / 60))}:${two(total % 60)}`
    }

    function duration(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0) return '—'
      const total = Math.round(seconds)
      const hours = Math.floor(total / 3600)
      const minutes = Math.round((total % 3600) / 60)
      if (hours > 0) return `${hours}h ${two(minutes)}m`
      return `${minutes}m`
    }

    function newId() {
      return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    }

    const SETTINGS_KEY = 'study-clock:settings'

    /**
     * One settings shape for the capsule, the panel and the workbench tab.
     * Older stores only had `focusMin`/`alert`; missing fields inherit the
     * defaults instead of making the timer unusable.
     * @param {unknown} value - stored or partial settings.
     * @returns {{ focusMin: number, restMin: number, longRestEvery: number, longRestMin: number, alert: boolean, sound: string }} normalized settings.
     */
    function normalizeSettings(value) {
      const source = value !== null && typeof value === 'object' ? value : {}
      const number = (input, min, max, fallback) => (input !== null && input !== undefined
        && Number.isFinite(Number(input))
        ? Math.min(max, Math.max(min, Math.round(Number(input))))
        : fallback)
      return {
        focusMin: number(source.focusMin, 1, 180, DEFAULT_SETTINGS.focusMin),
        restMin: number(source.restMin, 1, 60, DEFAULT_SETTINGS.restMin),
        longRestEvery: number(source.longRestEvery, 1, 12, DEFAULT_SETTINGS.longRestEvery),
        longRestMin: number(source.longRestMin, 1, 120, DEFAULT_SETTINGS.longRestMin),
        alert: source.alert === true,
        sound: source.sound === 'bright' ? 'bright' : 'soft',
      }
    }

    function readSettings() {
      try {
        const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
        if (parsed !== null && typeof parsed === 'object') return normalizeSettings(parsed)
      } catch {
        // Corrupt settings fall back to the defaults.
      }
      return normalizeSettings(DEFAULT_SETTINGS)
    }

    function saveSettings(settings) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)))
      } catch {
        // A lost preference is cosmetic; the current session still works.
      }
    }

    /**
     * The reminder messages the workbench's 「消息编辑」 window writes. This
     * bundle only reads them; the defaults below are the same list that editor
     * offers when the key is missing, so keep the two copies in step
     * (`src/client/features/insights/messages.js`).
     */
    const MESSAGES_KEY = 'pdfdesk:clock-messages'
    const MESSAGES_EVENT = 'study-clock:messages-changed'
    const MESSAGE_MAX_CHARS = 300
    const MESSAGE_MAX_ITEMS = 80
    /** Focus minutes that earn a long-session reminder, in order. */
    const MILESTONES = [10, 20, 30]
    const DEFAULT_MESSAGES = Object.freeze({
      long: [
        { text: '已长考 {分钟} 分钟了，注意时间分配', on: true },
        { text: '思考 {分钟} 分钟也很棒了，我们看看下一页吧', on: true },
        { text: '不愧是你，居然已经长考 {分钟} 分钟了吗？', on: true },
        { text: '我的天哪机器人大人，启动了 {分钟} 分钟', on: true },
      ],
      rest: [
        { text: '休息结束，回到书里吧', on: true },
        { text: '眼睛放松好了吗？下一页在等你', on: true },
        { text: '休息完了，继续刚才的思路', on: true },
        { text: '机器人大人，休息好了，开工吧', on: true },
      ],
    })

    /**
     * One stored message list into the shape both bundles understand. Strings
     * are accepted as enabled entries, so an older or hand-written value still
     * works.
     * @param {unknown} value - stored or partial messages.
     * @returns {{ long: object[], rest: object[] }} normalized lists.
     */
    function normalizeMessages(value) {
      const source = value !== null && typeof value === 'object' ? value : {}
      const list = input => (Array.isArray(input) ? input : [])
        .map(item => {
          if (typeof item === 'string') {
            const text = item.trim().slice(0, MESSAGE_MAX_CHARS)
            return text === '' ? null : { text, on: true }
          }
          if (item !== null && typeof item === 'object') {
            const text = String(item.text ?? '').trim().slice(0, MESSAGE_MAX_CHARS)
            return text === '' ? null : { text, on: item.on !== false }
          }
          return null
        })
        .filter(item => item !== null)
        .slice(0, MESSAGE_MAX_ITEMS)
      return { long: list(source.long), rest: list(source.rest) }
    }

    /**
     * @returns {{ long: object[], rest: object[] }} the messages to use now.
     */
    function readMessages() {
      try {
        const raw = localStorage.getItem(MESSAGES_KEY)
        // A missing key means "never edited": the built-in quotes apply. An
        // empty list in a stored value is deliberate (the user removed them).
        if (raw === null || raw === '') return normalizeMessages(DEFAULT_MESSAGES)
        return normalizeMessages(JSON.parse(raw))
      } catch {
        return normalizeMessages(DEFAULT_MESSAGES)
      }
    }

    /**
     * One random enabled message, avoiding an immediate repeat.
     * @param {object[]} list - normalized messages.
     * @param {string} previous - the text shown last.
     * @returns {string} the message, or '' when the list has none enabled.
     */
    function pickMessage(list, previous) {
      const texts = (Array.isArray(list) ? list : [])
        .filter(item => item !== null && typeof item === 'object' && item.text !== '' && item.on !== false)
        .map(item => item.text)
      if (texts.length === 0) return ''
      if (texts.length === 1) return texts[0]
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const choice = texts[Math.floor(Math.random() * texts.length)]
        if (choice !== previous) return choice
      }
      return texts[0]
    }

    /**
     * @param {string} text - one message.
     * @param {number} minutes - the minute count for this reminder.
     * @returns {string} the message with its placeholder filled.
     */
    function fillMinutes(text, minutes) {
      return text.split('{分钟}').join(String(minutes))
    }

    /**
     * One short cue at a session boundary. `phase` picks the interval (focus
     * end vs rest end) and `sound` picks the two-note "bright" variant.
     * @param {'soft' | 'bright'} sound - selected timbre.
     * @param {'focus' | 'rest'} phase - which boundary just finished.
     * @returns {void}
     */
    function chime(sound, phase) {
      try {
        const AudioCtx = window.AudioContext ?? window.webkitAudioContext
        if (AudioCtx === undefined) return
        const context = new AudioCtx()
        const notes = phase === 'rest'
          ? [{ frequency: 587.33, at: 0, duration: 0.22 }, { frequency: 440, at: 0.24, duration: 0.35 }]
          : sound === 'bright'
            ? [{ frequency: 880, at: 0, duration: 0.18 }, { frequency: 1174.66, at: 0.2, duration: 0.3 }]
            : [{ frequency: 880, at: 0, duration: 0.35 }]
        let last = 0
        for (const note of notes) {
          const oscillator = context.createOscillator()
          const gain = context.createGain()
          oscillator.type = 'sine'
          oscillator.frequency.value = note.frequency
          gain.gain.setValueAtTime(0.0001, context.currentTime + note.at)
          gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + note.at + 0.02)
          gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + note.at + note.duration)
          oscillator.connect(gain).connect(context.destination)
          oscillator.start(context.currentTime + note.at)
          oscillator.stop(context.currentTime + note.at + note.duration + 0.02)
          last = Math.max(last, note.at + note.duration + 0.05)
        }
        window.setTimeout(() => { void context.close().catch(() => {}) }, (last + 0.1) * 1000)
      } catch {
        // Audio is optional.
      }
    }

    function download(name, text, type) {
      const blob = new Blob([text], { type })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }

    function minutes(ms) {
      return Math.round((Number(ms) || 0) / 60000)
    }

    function toMarkdown(data) {
      const days = Object.entries(data.days ?? {}).sort((left, right) => right[0].localeCompare(left[0]))
      const books = Object.entries(data.books ?? {}).sort((left, right) => right[1].netReadingMs - left[1].netReadingMs)
      const lines = ['# 学习计时导出', '']
      for (const [day, value] of days) {
        lines.push(`- ${day} · 净阅读 ${minutes(value.netReadingMs)} 分钟 · 番茄 ${value.pomodoros}（中断 ${value.interrupted}）`)
      }
      if (books.length > 0) {
        lines.push('', '## 按书')
        for (const [id, value] of books) {
          lines.push(`- ${id} · 净阅读 ${minutes(value.netReadingMs)} 分钟 · 离开 ${minutes(value.awayMs)} 分钟 · 番茄 ${value.pomodoros}`)
        }
      }
      return `${lines.join('\n')}\n`
    }

    async function exportRecords(format) {
      const response = await fetch('/study-clock/export', { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      if (format === 'json') {
        download('study-clock.json', await response.text(), 'application/json')
        return
      }
      const data = await response.json()
      download('study-clock.md', toMarkdown(data), 'text/markdown')
    }

    async function post(path, payload) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    function useReading(running) {
      const [reading, setReading] = useState(null)
      const [, force] = useState(0)
      useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const response = await fetch('/study-clock/reading', { headers: { accept: 'application/json' } })
            if (!response.ok) return
            const data = await response.json()
            if (alive) setReading(data.reading ?? null)
          } catch {
            // The reader plugin may not be installed; keep the last value.
          }
        }
        load()
        const timer = setInterval(load, running ? READ_POLL_MS : 15000)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [running])
      return reading
    }

    function Ring({ remaining, total }) {
      const radius = 50
      const circumference = 2 * Math.PI * radius
      const ratio = total > 0 ? Math.min(1, Math.max(0, (total - remaining) / total)) : 0
      return h('div', { className: 'sc-ring-wrap' },
        h('svg', { width: 112, height: 112, viewBox: '0 0 112 112', 'aria-hidden': true },
          h('circle', { className: 'sc-ring-track', cx: 56, cy: 56, r: radius, fill: 'none', strokeWidth: 6 }),
          h('circle', {
            className: 'sc-ring-bar', cx: 56, cy: 56, r: radius, fill: 'none', strokeWidth: 6,
            strokeLinecap: 'round', strokeDasharray: circumference,
            strokeDashoffset: circumference * (1 - ratio),
          })),
        h('div', { className: 'sc-ring-center' }, clock(remaining)))
    }

    /** A small line-drawn tomato; the capsule tints it red while timing. */
    function Tomato() {
      return h('svg', {
        width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M12 8.4c-3.1 0-5.5 2.2-5.5 5.1 0 3 2.4 5.3 5.5 5.3s5.5-2.3 5.5-5.3c0-2.9-2.4-5.1-5.5-5.1Z' }),
        h('path', { d: 'M12 8.4c.4-1.4 1.3-2.4 2.6-3M12 8.4c-.4-1.4-1.3-2.4-2.6-3M12 8.4V6.7M9.9 6.1l2.1.5 2.1-.5' }))
    }

    function Panel({ engine, reading, onGrab, settings, onSettings, journal, onJournal }) {
      const [showSettings, setShowSettings] = useState(false)
      const { mode, remaining, plan, stats, banner, leaseDenied, start, pause, resume, stop, skipRest } = engine
      const total = mode === 'rest' ? plan.restMin * 60000 : plan.focusMin * 60000
      const context = reading !== null && reading.book !== null
        ? `《${reading.book.title}》· ${reading.chapter === null ? '—' : reading.chapter.title} · P.${reading.page}`
        : '未在阅读'
      const status = mode === 'focus' ? '专注中' : mode === 'rest' ? '休息中' : mode === 'paused' ? '已暂停' : '准备开始'
      const primary = mode === 'idle'
        ? { label: '开始', onClick: start }
        : mode === 'rest'
          ? { label: '休息中', onClick: null }
          : mode === 'paused'
            ? { label: '继续', onClick: resume }
            : { label: '暂停', onClick: pause }
      const statsBlock = h('div', { className: 'sc-stats' },
        h('div', { className: 'sc-stat' }, h('span', null, '今日净阅读'), h('b', null, duration(stats.netReadingSec))),
        h('div', { className: 'sc-stat' }, h('span', null, '今日番茄'), h('b', null, stats.pomodoros > 0 ? String(stats.pomodoros) : '—')),
        h('div', { className: 'sc-stat' }, h('span', null, '今日专注'), h('b', null, duration(stats.netReadingSec + stats.awaySec))),
        h('div', { className: 'sc-stat' }, h('span', null, '连续'), h('b', null, stats.streakDays > 0 ? `${stats.streakDays} 天` : '—')))
      const settingsBlock = h('div', { className: 'sc-stats' },
        h('div', { className: 'sc-setting' },
          h('span', null, '专注时长'),
          h('div', { className: 'sc-presets' },
            [25, 45, 60].map(value => h('button', {
              key: value, className: 'sc-chip', type: 'button',
              'data-on': settings.focusMin === value ? '1' : '0',
              onClick: () => onSettings({ ...settings, focusMin: value }),
            }, String(value))),
            h('input', {
              className: 'sc-input', type: 'number', min: 1, max: 180, value: settings.focusMin,
              'aria-label': '自定义专注分钟数',
              onChange: event => {
                const next = Number(event.target.value)
                if (!Number.isFinite(next)) return
                onSettings({ ...settings, focusMin: Math.min(180, Math.max(1, Math.round(next))) })
              },
            }))),
        h('div', { className: 'sc-setting' },
          h('span', null, '提醒音'),
          h('input', {
            type: 'checkbox', checked: settings.alert,
            onChange: event => onSettings({ ...settings, alert: event.target.checked }),
          })),
        h('div', { className: 'sc-setting' },
          h('span', null, '音效'),
          h('select', {
            className: 'sc-input sc-select', value: settings.sound, disabled: !settings.alert,
            'aria-label': '提示音效',
            onChange: event => onSettings({ ...settings, sound: event.target.value === 'bright' ? 'bright' : 'soft' }),
          },
            h('option', { value: 'soft' }, '轻提示'),
            h('option', { value: 'bright' }, '清脆'))),
        h('div', { className: 'sc-setting' },
          h('span', null, '导出'),
          h('div', { className: 'sc-presets' },
            h('button', { className: 'sc-chip', type: 'button', onClick: () => { void exportRecords('json').catch(() => {}) } }, 'JSON'),
            h('button', { className: 'sc-chip', type: 'button', onClick: () => { void exportRecords('md').catch(() => {}) } }, 'Markdown'))))
      return h('div', { className: 'sc-panel', role: 'dialog', 'aria-label': '学习计时' },
        h('div', { className: 'sc-head', onPointerDown: onGrab },
          h('span', { className: 'sc-status' }, status),
          h('div', { className: 'sc-grip', 'aria-hidden': true }, h('i'), h('i'), h('i'), h('i'), h('i'), h('i')),
          h('button', {
            className: 'sc-btn', type: 'button', title: '收起', 'aria-label': '收起',
            onClick: () => window.dispatchEvent(new CustomEvent('study-clock:collapse')),
          }, '⌄')),
        banner === '' ? null : h('div', { className: 'sc-banner', 'data-tone': leaseDenied ? 'warn' : '' }, banner),
        h(Ring, { remaining, total }),
        h('div', { className: 'sc-plan' }, mode === 'rest'
          ? `${plan.long ? '长休息' : '短休息'} ${plan.restMin} 分钟 · 第 ${plan.round} 个番茄后`
          : `${plan.focusMin} 分钟 · 第 ${plan.round} 个番茄`),
        h('div', { className: 'sc-context' }, context),
        h('button', {
          className: 'sc-primary', type: 'button',
          disabled: primary.onClick === null, onClick: primary.onClick ?? undefined,
        }, primary.label),
        h('div', { className: 'sc-actions' },
          journal
            ? h('button', {
              className: 'sc-text-btn', type: 'button',
              title: '记下今天读到、想通的东西（存进当前书库）',
              onClick: onJournal,
            }, '感悟')
            : null,
          h('button', { className: 'sc-text-btn', type: 'button', disabled: mode === 'idle' || mode === 'rest', onClick: stop }, '结束'),
          h('button', { className: 'sc-text-btn', type: 'button', disabled: mode !== 'rest', onClick: skipRest }, '跳过休息')),
        showSettings ? settingsBlock : statsBlock,
        h('div', { className: 'sc-foot' },
          h('button', {
            className: 'sc-btn', type: 'button', title: showSettings ? '完成' : '设置',
            'aria-label': showSettings ? '完成' : '设置', 'aria-pressed': showSettings,
            onClick: () => {
              // When the PDF workbench is on this page it owns the settings
              // page, so open that instead of a second copy of the form;
              // without it the compact inline form below is the only place.
              const open = window.pdfdeskOpenSettings
              if (typeof open === 'function' && !showSettings) {
                open('clock')
                return
              }
              setShowSettings(value => !value)
            },
          }, showSettings ? '✓' : '⚙')))
    }

    function useEngine(reading, setRunning, settings, messages) {
      const [mode, setMode] = useState('idle')
      const [remaining, setRemaining] = useState(() => settings.focusMin * 60000)
      const roundRef = useRef(1)
      const [plan, setPlan] = useState(() => ({
        focusMin: settings.focusMin,
        restMin: settings.restMin,
        round: 1,
        long: false,
      }))
      const [stats, setStats] = useState({ netReadingSec: 0, awaySec: 0, pomodoros: 0, streakDays: 0 })
      const [banner, setBanner] = useState('')
      const [leaseDenied, setLeaseDenied] = useState(false)
      // One WeChat-style reminder card at a time; a newer one replaces it.
      const [notice, setNotice] = useState(null)
      const noticeTimer = useRef(null)

      const ownerRef = useRef('')
      const sessionRef = useRef(null)
      const segRef = useRef(null)
      const queueRef = useRef([])
      const modeRef = useRef('idle')
      const remainingRef = useRef(settings.focusMin * 60000)
      const lastPerfRef = useRef(0)
      const readingRef = useRef(null)
      const deniedRef = useRef(false)
      const settingsRef = useRef(settings)
      const messagesRef = useRef(messages)
      // Same-page stay clock: milliseconds spent on the page currently open,
      // the key that page is identified by, and how many milestones have fired
      // on it. A page turn, another book, leaving the reader or a pause resets
      // all three — the quote is for a page you are sitting on, not for total
      // focus time.
      const milestoneRef = useRef(0)
      const stayMsRef = useRef(0)
      const stayKeyRef = useRef('')
      const restTotalRef = useRef(settings.restMin * 60000)
      const lastLongRef = useRef('')
      const lastRestRef = useRef('')

      readingRef.current = reading
      modeRef.current = mode
      settingsRef.current = settings
      messagesRef.current = messages

      useEffect(() => () => {
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
      }, [])

      /**
       * Show one reminder card. A hidden tab misses it on purpose: a stale
       * quote appearing ten minutes later says nothing useful.
       * @param {string} text - the message.
       * @returns {void}
       */
      const notify = useCallback(text => {
        if (text === '') return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        setNotice({ text, key: Date.now() })
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => {
          noticeTimer.current = null
          setNotice(null)
        }, 8000)
      }, [])

      const dismissNotice = useCallback(() => {
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
        noticeTimer.current = null
        setNotice(null)
      }, [])

      // A hidden tab is not "staying": drop the page clock when the document
      // hides, so the frozen gap cannot turn into a milestone on return.
      useEffect(() => {
        const onHide = () => {
          if (document.visibilityState !== 'hidden') return
          stayMsRef.current = 0
          stayKeyRef.current = ''
          milestoneRef.current = 0
        }
        document.addEventListener('visibilitychange', onHide)
        return () => document.removeEventListener('visibilitychange', onHide)
      }, [])

      // The panel polls faster while a session runs; keep the parent's flag in
      // sync after render rather than during it.
      useEffect(() => {
        setRunning(mode !== 'idle')
      }, [mode, setRunning])

      if (ownerRef.current === '') {
        try {
          const stored = sessionStorage.getItem('study-clock:owner')
          ownerRef.current = stored !== null && stored !== '' ? stored : `w-${Math.random().toString(36).slice(2, 8)}`
          sessionStorage.setItem('study-clock:owner', ownerRef.current)
        } catch {
          ownerRef.current = `w-${Math.random().toString(36).slice(2, 8)}`
        }
      }

      // Keep the idle display in step with the chosen focus/rest lengths.
      useEffect(() => {
        if (modeRef.current !== 'idle') return
        setRemaining(settings.focusMin * 60000)
        setPlan({
          focusMin: settings.focusMin,
          restMin: settings.restMin,
          round: roundRef.current,
          long: false,
        })
      }, [settings.focusMin, settings.restMin])

      const flushQueue = useCallback(async () => {
        if (queueRef.current.length === 0) return
        const batch = queueRef.current.slice(0, 100)
        try {
          await post('/study-clock/events', { events: batch })
          queueRef.current = queueRef.current.slice(batch.length)
        } catch {
          // Keep them; the next flush retries.
        }
      }, [])

      const pushEvent = useCallback(event => {
        queueRef.current.push(event)
        if (queueRef.current.length >= 20) void flushQueue()
      }, [flushQueue])

      // A batch that fails to post must not rot in the queue: the tail segment
      // and the `end` event of the round just finished are exactly what is lost
      // when the post fails once, and the day would silently keep neither.
      useEffect(() => {
        const timer = setInterval(() => {
          if (queueRef.current.length > 0) void flushQueue()
        }, 5000)
        return () => clearInterval(timer)
      }, [flushQueue])

      const refreshStats = useCallback(async () => {
        try {
          const response = await fetch('/study-clock/state', { headers: { accept: 'application/json' } })
          if (!response.ok) return
          const data = await response.json()
          if (data.ok) setStats({
            netReadingSec: Number(data.today?.netReadingSec) || 0,
            awaySec: Number(data.today?.awaySec) || 0,
            pomodoros: Number(data.today?.pomodoros) || 0,
            streakDays: Number(data.streakDays) || 0,
          })
        } catch {
          // Records are local; a failed read just leaves the last numbers.
        }
      }, [])

      const segmentKind = useCallback(() => {
        if (modeRef.current === 'paused') return 'paused'
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 'awayHidden'
        return readingRef.current !== null && readingRef.current.book !== null ? 'reading' : 'awayVisible'
      }, [])

      const closeSegment = useCallback((at) => {
        const seg = segRef.current
        if (seg === null || sessionRef.current === null) return
        const to = at ?? Date.now()
        if (to - seg.from < 200) {
          seg.from = to
          return
        }
        const kindMap = { reading: 'reading', awayVisible: 'awayVisible', awayHidden: 'awayHidden', paused: 'paused' }
        pushEvent({
          type: 'segment',
          id: sessionRef.current.id,
          at: to,
          kind: kindMap[seg.kind] ?? 'reading',
          from: seg.from,
          to,
          book: seg.book ?? null,
        })
        segRef.current = { kind: seg.kind, from: to, book: readingRef.current?.book ?? null }
        void flushQueue()
      }, [pushEvent, flushQueue])

      // Switching books (or going back to the shelf) starts a new segment in
      // the new context immediately, instead of waiting up to 60 s for the
      // periodic segment close and attributing those seconds to the old book.
      const readingBookId = reading !== null && reading !== undefined && reading.book !== null ? reading.book.id : ''
      const readingChapterCode = reading !== null && reading !== undefined && reading.chapter !== null ? reading.chapter.code : ''
      useEffect(() => {
        if (modeRef.current !== 'focus') return
        const seg = segRef.current
        if (seg === null) return
        const nextBook = readingRef.current !== null && readingRef.current.book !== null
          ? readingRef.current.book
          : null
        const previousId = seg.book !== null && seg.book !== undefined && typeof seg.book.id === 'string' ? seg.book.id : ''
        const nextId = nextBook !== null && typeof nextBook.id === 'string' ? nextBook.id : ''
        if (previousId === nextId) return
        closeSegment(Date.now())
        if (segRef.current !== null) {
          // A sub-200ms switch is folded into the next segment; move the book
          // and kind even when no event was written.
          segRef.current.book = nextBook
          segRef.current.kind = segmentKind()
        }
      }, [readingBookId, readingChapterCode, closeSegment, segmentKind])

      const endSession = useCallback((outcome) => {
        const session = sessionRef.current
        if (session === null) return
        closeSegment(Date.now())
        pushEvent({ type: 'end', id: session.id, at: Date.now(), outcome })
        sessionRef.current = null
        segRef.current = null
      }, [closeSegment, pushEvent])

      const start = useCallback(async () => {
        if (deniedRef.current) {
          setBanner('已在另一个窗口计时')
          return
        }
        const current = readingRef.current
        if (current === null || current.book === null) {
          setBanner('先打开一本书再开始专注')
          return
        }
        setBanner('')
        const nextPlan = {
          focusMin: settings.focusMin,
          restMin: settings.restMin,
          round: roundRef.current,
          long: false,
        }
        const session = {
          id: newId(),
          kind: 'focus',
          startedAt: Date.now(),
          plan: nextPlan,
          book: current.book,
          chapter: current.chapter,
        }
        setPlan(nextPlan)
        pushEvent({ type: 'start', id: session.id, at: session.startedAt, kind: 'focus', plan: session.plan, book: session.book, chapter: session.chapter })
        sessionRef.current = session
        segRef.current = { kind: segmentKind(), from: Date.now(), book: current.book }
        remainingRef.current = settings.focusMin * 60000
        milestoneRef.current = 0
        stayMsRef.current = 0
        stayKeyRef.current = ''
        lastPerfRef.current = performance.now()
        setMode('focus')
        modeRef.current = 'focus'
        setRemaining(remainingRef.current)
      }, [pushEvent, segmentKind, settings.focusMin, settings.restMin])

      const pause = useCallback(() => {
        if (modeRef.current !== 'focus') return
        closeSegment(Date.now())
        segRef.current = { kind: 'paused', from: Date.now(), book: readingRef.current?.book ?? null }
        // A pause breaks the stay; resuming starts a fresh count on the page.
        milestoneRef.current = 0
        stayMsRef.current = 0
        stayKeyRef.current = ''
        modeRef.current = 'paused'
        setMode('paused')
      }, [closeSegment])

      const resume = useCallback(() => {
        if (modeRef.current !== 'paused') return
        closeSegment(Date.now())
        segRef.current = { kind: segmentKind(), from: Date.now(), book: readingRef.current?.book ?? null }
        lastPerfRef.current = performance.now()
        modeRef.current = 'focus'
        setMode('focus')
      }, [closeSegment, segmentKind])

      const stop = useCallback(() => {
        if (modeRef.current === 'idle') return
        endSession('interrupted')
        roundRef.current = 1
        setPlan({
          focusMin: settings.focusMin,
          restMin: settings.restMin,
          round: 1,
          long: false,
        })
        modeRef.current = 'idle'
        setMode('idle')
        setRemaining(settings.focusMin * 60000)
        void flushQueue().then(() => refreshStats())
      }, [endSession, flushQueue, refreshStats, settings.focusMin, settings.restMin])

      const skipRest = useCallback(() => {
        if (modeRef.current !== 'rest') return
        endSession('completed')
        roundRef.current += 1
        setPlan({
          focusMin: settings.focusMin,
          restMin: settings.restMin,
          round: roundRef.current,
          long: false,
        })
        modeRef.current = 'idle'
        setMode('idle')
        setRemaining(settings.focusMin * 60000)
        void flushQueue().then(() => refreshStats())
      }, [endSession, flushQueue, refreshStats, settings.focusMin, settings.restMin])

      const complete = useCallback(() => {
        const wasFocus = modeRef.current === 'focus'
        const round = roundRef.current
        endSession('completed')
        if (wasFocus) {
          if (settings.alert) chime(settings.sound, 'focus')
          // Every longRestEvery-th focus ends with the long rest; the plan is
          // kept on state so the ring and the copy use the same number.
          const long = round % settings.longRestEvery === 0
          const restMin = long ? settings.longRestMin : settings.restMin
          const restPlan = {
            focusMin: settings.focusMin,
            restMin,
            round,
            long,
          }
          setPlan(restPlan)
          const session = { id: newId(), kind: 'rest', startedAt: Date.now() }
          pushEvent({
            type: 'start', id: session.id, at: session.startedAt, kind: 'rest',
            plan: restPlan,
          })
          sessionRef.current = session
          segRef.current = null
          remainingRef.current = restMin * 60000
          restTotalRef.current = restMin * 60000
          lastPerfRef.current = performance.now()
          modeRef.current = 'rest'
          setMode('rest')
          setRemaining(remainingRef.current)
        } else {
          if (settings.alert) chime(settings.sound, 'rest')
          // The rest is over; one quote sends the reader back to the page.
          const text = pickMessage(messagesRef.current.rest, lastRestRef.current)
          if (text !== '') {
            lastRestRef.current = text
            notify(fillMinutes(text, Math.round(restTotalRef.current / 60000)))
          }
          roundRef.current = round + 1
          setPlan({
            focusMin: settings.focusMin,
            restMin: settings.restMin,
            round: roundRef.current,
            long: false,
          })
          modeRef.current = 'idle'
          setMode('idle')
          setRemaining(settings.focusMin * 60000)
        }
        // #19: the numbers must be committed before the stats are read.
        void flushQueue().then(() => refreshStats())
      }, [endSession, flushQueue, pushEvent, refreshStats, settings.focusMin, settings.restMin,
        settings.longRestEvery, settings.longRestMin, settings.alert, settings.sound, notify])

      // The engine tick: monotonic deltas, segment closes every 60 seconds.
      useEffect(() => {
        const timer = setInterval(() => {
          const active = modeRef.current === 'focus' || modeRef.current === 'rest'
          if (!active) return
          const now = performance.now()
          const delta = Math.max(0, now - lastPerfRef.current)
          lastPerfRef.current = now
          remainingRef.current = Math.max(0, remainingRef.current - delta)
          setRemaining(remainingRef.current)
          const seg = segRef.current
          if (seg !== null && Date.now() - seg.from >= SEGMENT_MAX_MS) closeSegment(Date.now())
          // Same-page reminders at 10 / 20 / 30 minutes of continuous stay.
          // The stay clock only ticks while the document is visible, so time
          // spent in another app or on another tab does not count; a page turn,
          // a different book, leaving the reader or a pause resets it. If the
          // tab was frozen past several milestones, only the newest one speaks.
          if (modeRef.current === 'focus') {
            const context = readingRef.current
            const page = context !== null && context.book !== null ? Math.round(Number(context.page)) : 0
            const key = context !== null && context.book !== null && page > 0
              ? `${context.book.id}\u0000${context.chapter === null ? '' : context.chapter.code}\u0000${page}`
              : ''
            if (key === '' || key !== stayKeyRef.current) {
              stayKeyRef.current = key
              stayMsRef.current = 0
              milestoneRef.current = 0
            } else if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
              stayMsRef.current += delta
              let crossed = -1
              for (let index = MILESTONES.length - 1; index >= 0; index -= 1) {
                if (stayMsRef.current >= MILESTONES[index] * 60000 && index >= milestoneRef.current) {
                  crossed = index
                  break
                }
              }
              if (crossed >= 0) {
                milestoneRef.current = crossed + 1
                const text = pickMessage(messagesRef.current.long, lastLongRef.current)
                if (text !== '') {
                  lastLongRef.current = text
                  notify(fillMinutes(text, MILESTONES[crossed]))
                  if (settingsRef.current.alert) chime(settingsRef.current.sound, 'focus')
                }
              }
            }
          }
          if (remainingRef.current <= 0) complete()
        }, TICK_MS)
        return () => clearInterval(timer)
      }, [closeSegment, complete, notify])

      // Segment kind follows visibility and the reading context.
      useEffect(() => {
        if (modeRef.current !== 'focus') return undefined
        const settle = () => {
          const seg = segRef.current
          if (seg === null) return
          const kind = segmentKind()
          if (kind !== seg.kind) closeSegment(Date.now())
        }
        document.addEventListener('visibilitychange', settle)
        return () => document.removeEventListener('visibilitychange', settle)
      }, [mode, closeSegment, segmentKind])

      // Lease: acquire on mount, renew while running, release on unmount.
      useEffect(() => {
        let disposed = false
        const acquire = async () => {
          try {
            const data = await post('/study-clock/lease', { owner: ownerRef.current, action: 'acquire', id: sessionRef.current?.id ?? '' })
            if (!disposed && data.ok && data.granted === false) {
              deniedRef.current = true
              setLeaseDenied(true)
              setBanner('已在另一个窗口计时')
            }
            if (!disposed && data.ok && data.granted) {
              deniedRef.current = false
              setLeaseDenied(false)
            }
          } catch {
            // A missing route only means the Host half is not active yet.
          }
        }
        void acquire()
        const timer = setInterval(() => {
          const active = modeRef.current === 'focus' || modeRef.current === 'rest'
          if (!active) return
          void post('/study-clock/lease', { owner: ownerRef.current, action: 'renew', id: sessionRef.current?.id ?? '' }).catch(() => {})
        }, 5000)
        return () => {
          disposed = true
          clearInterval(timer)
          void post('/study-clock/lease', { owner: ownerRef.current, action: 'release' }).catch(() => {})
        }
      }, [])

      // Crash recovery: a stale lease with an open session is reported once.
      useEffect(() => {
        let cancelled = false
        const recover = async () => {
          try {
            const response = await fetch('/study-clock/state', { headers: { accept: 'application/json' } })
            if (!response.ok) return
            const data = await response.json()
            if (cancelled || !data.ok) return
            const lease = data.lease
            if (lease !== null && lease.id !== '' && lease.owner !== ownerRef.current && Date.now() - lease.at > 15000) {
              setBanner('上次专注被异常中断，已按中断记录')
              pushEvent({ type: 'end', id: lease.id, at: lease.at, outcome: 'interrupted' })
              void flushQueue()
            }
          } catch {
            // Nothing to recover when the Host is not active.
          }
        }
        void recover()
        void refreshStats()
        return () => {
          cancelled = true
        }
      }, [flushQueue, pushEvent])

      // Persist the tail when the page is closed. `visibilitychange` also fires
      // on the way back, so it only closes the open segment; `pagehide` is the
      // real goodbye and ends the session, because nobody will press 结束 after
      // the window is gone and an open session would keep the day's entry open.
      useEffect(() => {
        const onHide = () => {
          if (sessionRef.current === null) return
          closeSegment(Date.now())
          void flushQueue()
        }
        const onLeave = () => {
          if (sessionRef.current === null) return
          endSession('abandoned')
          void flushQueue()
        }
        document.addEventListener('visibilitychange', onHide)
        window.addEventListener('pagehide', onLeave)
        return () => {
          document.removeEventListener('visibilitychange', onHide)
          window.removeEventListener('pagehide', onLeave)
        }
      }, [closeSegment, endSession, flushQueue])

      return { mode, remaining, plan, stats, banner, leaseDenied, start, pause, resume, stop, skipRest, notice, dismissNotice }
    }

    /**
     * A render error inside the widget must not make it vanish: the slot entry
     * stays, shows a minimal capsule, and logs the cause once.
     */
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      static getDerivedStateFromError() {
        return { failed: true }
      }

      componentDidCatch(error) {
        try {
          console.error('study-clock: widget crashed', error)
        } catch {
          // logging is best effort
        }
      }

      render() {
        if (!this.state.failed) return this.props.children
        return h('div', { className: 'sc-root sc-layer' },
          h('style', null, CSS),
          h('div', { className: 'sc-stack' },
            h('div', { className: 'sc-capsule', 'data-state': 'idle', title: '学习计时出错，详情见控制台' },
              h('span', { className: 'sc-dot' }),
              h('span', { className: 'sc-idle' }, '计时器出错'))))
      }
    }

    function Root() {
      return h(Boundary, null, h(Widget))
    }

    const POS_KEY = 'study-clock:pos'

    function readPos() {
      try {
        const parsed = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null')
        if (parsed !== null && typeof parsed === 'object' && Number.isFinite(parsed.right) && Number.isFinite(parsed.top)) {
          return clampPos({ right: parsed.right, top: parsed.top })
        }
      } catch {
        // Ignore a corrupt position and fall back to the default corner.
      }
      return { right: 16, top: 60 }
    }

    function clampPos(pos) {
      const width = window.innerWidth
      const height = window.innerHeight
      return {
        right: Math.min(Math.max(8, pos.right), Math.max(8, width - 40)),
        top: Math.min(Math.max(8, pos.top), Math.max(8, height - 56)),
      }
    }

    function Widget() {
      const [open, setOpen] = useState(false)
      const [running, setRunning] = useState(false)
      const [settings, setSettings] = useState(readSettings)
      // The reminder quotes live in the workbench's localStorage so its
      // 「消息编辑」 window can own them; this bundle re-reads on its event and
      // on a cross-tab storage change.
      const [messages, setMessages] = useState(readMessages)
      // The 感悟 entry belongs to the PDF workbench (it owns the journal files),
      // so the capsule offers it only while that plugin answers on the window.
      const [journal, setJournal] = useState(false)
      const [pos, setPos] = useState(readPos)
      const posRef = useRef(pos)
      const stackRef = useRef(null)
      const dragRef = useRef(null)
      const draggedRef = useRef(false)
      // Poll the reading context faster while the panel is open or a session
      // runs; the collapsed idle capsule costs one request every 15 seconds.
      const reading = useReading(running || open)
      const engine = useEngine(reading, setRunning, settings, messages)

      useEffect(() => {
        const sync = () => setMessages(readMessages())
        const onStorage = event => {
          if (event.key === MESSAGES_KEY || event.key === null) sync()
        }
        window.addEventListener(MESSAGES_EVENT, sync)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(MESSAGES_EVENT, sync)
          window.removeEventListener('storage', onStorage)
        }
      }, [])

      const changeSettings = useCallback(next => {
        const normalized = normalizeSettings(next)
        setSettings(normalized)
        saveSettings(normalized)
        // The workbench's settings tab may be the writer on the other side.
        window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: normalized }))
      }, [])

      useEffect(() => {
        const sync = event => {
          setSettings(normalizeSettings(event !== null && event.detail !== undefined ? event.detail : readSettings()))
        }
        const onStorage = event => {
          if (event.key === SETTINGS_KEY) setSettings(readSettings())
        }
        window.addEventListener(SETTINGS_EVENT, sync)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(SETTINGS_EVENT, sync)
          window.removeEventListener('storage', onStorage)
        }
      }, [])

      posRef.current = pos

      /**
       * Start dragging from the capsule or the panel header. A click without
       * movement still toggles the panel: the 3px threshold separates the two.
       */
      const onGrab = useCallback(event => {
        if (event.button !== 0) return
        // Controls inside the header (the collapse button) must get their own
        // click: capturing the pointer on the header would swallow it.
        const target = event.target
        if (target !== null && target !== undefined && typeof target.closest === 'function'
          && target.closest('button, input, select, textarea, a') !== null) return
        const node = stackRef.current
        if (node === null) return
        const rect = node.getBoundingClientRect()
        dragRef.current = {
          px: event.clientX,
          py: event.clientY,
          right: Math.round(window.innerWidth - rect.right),
          top: Math.round(rect.top),
          moved: false,
        }
        draggedRef.current = false
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is best effort.
        }
      }, [])

      const onMove = useCallback(event => {
        const drag = dragRef.current
        if (drag === null) return
        const dx = event.clientX - drag.px
        const dy = event.clientY - drag.py
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          drag.moved = true
          draggedRef.current = true
        }
        setPos(clampPos({ right: drag.right - dx, top: drag.top + dy }))
      }, [])

      const onRelease = useCallback(event => {
        const drag = dragRef.current
        if (drag === null) return
        dragRef.current = null
        try {
          event.currentTarget.releasePointerCapture(event.pointerId)
        } catch {
          // Already released.
        }
        if (!drag.moved) return
        // Snap to the edge only when the drop is close to it.
        const width = window.innerWidth
        const height = window.innerHeight
        const next = clampPos({
          right: posRef.current.right <= 48 ? 16 : posRef.current.right >= width - 80 ? Math.max(8, width - (open ? 320 : 60)) : posRef.current.right,
          top: posRef.current.top <= 48 ? 16 : posRef.current.top,
        })
        next.top = Math.min(next.top, height - 56)
        setPos(next)
        try {
          localStorage.setItem(POS_KEY, JSON.stringify(next))
        } catch {
          // A lost position is cosmetic.
        }
      }, [open])

      useEffect(() => {
        const onResize = () => setPos(current => clampPos(current))
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [])

      useEffect(() => {
        const collapse = () => setOpen(false)
        window.addEventListener('study-clock:collapse', collapse)
        return () => window.removeEventListener('study-clock:collapse', collapse)
      }, [])

      // Two-step handshake with the PDF workbench: this capsule says hello, that
      // plugin answers `pdfdesk:journal-ready`, and only then is the 感悟 row
      // offered. Saying hello again when the panel opens covers a workbench that
      // mounted after this bundle. Switching the journal off in Settings sends
      // `pdfdesk:journal-disabled`, so the row leaves at once instead of waiting
      // for a reload; switching it on re-sends hello and brings it back.
      useEffect(() => {
        const hear = () => setJournal(true)
        const drop = () => setJournal(false)
        window.addEventListener('pdfdesk:journal-ready', hear)
        window.addEventListener('pdfdesk:journal-disabled', drop)
        window.dispatchEvent(new Event('study-clock:hello'))
        return () => {
          window.removeEventListener('pdfdesk:journal-ready', hear)
          window.removeEventListener('pdfdesk:journal-disabled', drop)
        }
      }, [])

      useEffect(() => {
        if (open) window.dispatchEvent(new Event('study-clock:hello'))
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        const onKey = event => {
          if (event.key === 'Escape') setOpen(false)
        }
        // The panel floats over the page; a press anywhere outside it puts the
        // timer back to its capsule instead of leaving a card on top of the
        // text. Capture phase, so a stage that swallows pointerdown cannot
        // keep the panel open.
        const onDown = event => {
          const stack = stackRef.current
          if (stack !== null && stack !== undefined && typeof stack.contains === 'function' && stack.contains(event.target)) return
          setOpen(false)
        }
        window.addEventListener('keydown', onKey)
        window.addEventListener('pointerdown', onDown, true)
        return () => {
          window.removeEventListener('keydown', onKey)
          window.removeEventListener('pointerdown', onDown, true)
        }
      }, [open])

      const toggle = useCallback(() => setOpen(value => !value), [])
      const mode = engine.mode
      const dim = mode === 'focus' ? '1' : '0'
      const label = mode === 'idle' ? null : clock(engine.remaining)
      const restMode = mode === 'rest'
      const totalMs = (restMode ? engine.plan.restMin : engine.plan.focusMin) * 60000
      const ringRatio = Math.max(0, Math.min(1, engine.remaining / totalMs))
      const stateText = mode === 'focus' ? `专注中，剩余 ${label}` : mode === 'paused' ? `已暂停，剩余 ${label}` : mode === 'rest' ? `休息中，剩余 ${label}` : '学习计时，开始专注'

      return h('div', { className: 'sc-root sc-layer' },
        h('style', null, CSS),
        h('div', {
          className: 'sc-stack',
          ref: stackRef,
          style: { top: `${pos.top}px`, right: `${pos.right}px` },
          onPointerMove: onMove,
          onPointerUp: onRelease,
          onPointerCancel: onRelease,
        },
          h('div', { className: 'sc-row', 'data-open': open ? 'true' : undefined },
            engine.notice === null
              ? null
              : h('div', {
                className: 'sc-toast', role: 'status', 'aria-live': 'polite',
                onClick: engine.dismissNotice,
              }, engine.notice.text),
            open
              ? h(Panel, {
                engine,
                reading,
                onGrab,
                settings,
                onSettings: changeSettings,
                journal,
                onJournal: () => {
                  window.dispatchEvent(new Event('pdfdesk:open-journal'))
                  setOpen(false)
                },
              })
              : h('div', {
                className: 'sc-capsule', 'data-state': mode, 'data-dim': dim,
                role: 'button', tabIndex: 0, 'aria-expanded': false, 'aria-label': stateText, title: stateText,
                onPointerDown: onGrab,
                onClick: () => {
                  if (draggedRef.current) {
                    draggedRef.current = false
                    return
                  }
                  toggle()
                },
                onKeyDown: event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    toggle()
                  }
                },
              },
              h(Tomato),
              mode === 'idle' || mode === 'rest' ? null : h('svg', {
                // 44×44 inside the 44px capsule; r=18 leaves ~3px between the
                // ring and the capsule edge. The panel's larger ring is untouched.
                className: 'sc-ring', width: 44, height: 44, viewBox: '0 0 44 44', 'aria-hidden': true,
              },
              h('circle', { className: 'sc-ring-bg', cx: 22, cy: 22, r: 18, strokeWidth: 2 }),
              h('circle', {
                className: 'sc-ring-bar', cx: 22, cy: 22, r: 18, strokeWidth: 2,
                strokeDasharray: 113.1, strokeDashoffset: 113.1 * (1 - ringRatio),
              })))),
          h('span', { className: 'sc-sr', 'aria-live': 'polite' }, open ? '' : mode === 'focus' ? '专注中' : '')))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'study-clock',
          order: 50,
        }, Root))
      },
    }
  },
})








