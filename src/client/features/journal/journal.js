/**
 * Today's 感悟: the editor (a day's Markdown note) and the bridge seat that
 * lets the pomodoro capsule open it from any page.
 *
 * The note is one Markdown file per day under `.pdfdesk/journal`, read and
 * written through `/pdfdesk/notes`; the tiny renderer here turns the note into
 * the preview HTML, so the editor needs no Markdown dependency.
 * @module dsh-pdf-workbench/client/features/journal/journal
 */

import { request } from '../../shared/api.js'
import { JOURNAL_DISABLED_EVENT, JOURNAL_READY_EVENT, OPEN_JOURNAL_EVENT, STUDY_CLOCK_HELLO } from '../../shared/events.js'
import { heatDateKey } from '../../shared/heat.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'
import { JOURNAL_ON_KEY } from '../../shared/storage-keys.js'

    /**
     * Whether the journal add-on is offered at all.
     *
     * Both surfaces are attachments to another plugin's pages — the pomodoro
     * capsule's 感悟 entry and the note wall inside the heat map — so a reader
     * who keeps notes elsewhere can switch them off. Files on disk stay untouched;
     * turning it back on brings the entry and the wall back.
     * @returns {boolean} the preference (missing means on).
     */
    function journalEnabled() {
      try {
        return window.localStorage.getItem(JOURNAL_ON_KEY) !== '0'
      } catch {
        return true
      }
    }

    /**
     * Persist the journal switch and tell the capsule right away. On removes the
     * key (the default) and re-sends the hello so the entry returns; off stores
     * `'0'` and announces that the entry should be dropped without a reload.
     * @param {boolean} next - whether the add-on is offered.
     * @returns {void}
     */
    function writeJournalEnabled(next) {
      try {
        if (next === true) window.localStorage.removeItem(JOURNAL_ON_KEY)
        else window.localStorage.setItem(JOURNAL_ON_KEY, '0')
      } catch {
        // Storage unavailable: the switch simply does not persist.
      }
      if (typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event(next === true ? STUDY_CLOCK_HELLO : JOURNAL_DISABLED_EVENT))
      }
    }

    /**
     * Escape the characters that would be read as HTML.
     * @param {unknown} text - raw text.
     * @returns {string} escaped text.
     */
    function escapeHtml(text) {
      return String(text ?? '').replace(/[&<>"']/gu, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[ch])
    }

    /**
     * Inline Markdown: code first, then bold, then italic.
     * @param {string} text - one line.
     * @returns {string} HTML.
     */
    function inlineMarkdown(text) {
      return escapeHtml(text)
        .replace(/`([^`]+)`/gu, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/gu, '$1<em>$2</em>')
    }

    /**
     * A deliberately small Markdown renderer for the journal preview: headings,
     * emphasis, inline code, fenced code, bullet lists and paragraphs. Formulas
     * stay plain text — they only get typeset when the note becomes a PDF.
     * @param {unknown} markdown - the note.
     * @returns {string} HTML (all input escaped).
     */
    function markdownToHtml(markdown) {
      const html = []
      let paragraph = []
      let list = []
      let code = null
      const flushParagraph = () => {
        if (paragraph.length === 0) return
        html.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`)
        paragraph = []
      }
      const flushList = () => {
        if (list.length === 0) return
        html.push(`<ul>${list.map(item => `<li>${inlineMarkdown(item)}</li>`).join('')}</ul>`)
        list = []
      }
      for (const line of String(markdown ?? '').split(/\r?\n/u)) {
        if (/^```/u.test(line)) {
          if (code === null) {
            flushParagraph()
            flushList()
            code = []
          } else {
            html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
            code = null
          }
          continue
        }
        if (code !== null) {
          code.push(line)
          continue
        }
        const heading = /^(#{1,6})\s+(.*)$/u.exec(line)
        if (heading !== null) {
          flushParagraph()
          flushList()
          const level = heading[1].length
          html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`)
          continue
        }
        const item = /^\s*[-*+]\s+(.*)$/u.exec(line)
        if (item !== null) {
          flushParagraph()
          list.push(item[1])
          continue
        }
        if (line.trim() === '') {
          flushParagraph()
          flushList()
          continue
        }
        flushList()
        paragraph.push(line)
      }
      flushParagraph()
      flushList()
      if (code !== null) html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
      return html.join('')
    }

    /**
     * One day's note editor: load, edit, preview, save. Shared by the heat-map
     * day page and the quick-entry dialog.
     * @param {{ day: string, onSaved?: Function }} props - the day and a save hook.
     * @returns {import('react').ReactElement} the editor.
     */
    function JournalEditor(props) {
      const day = props.day
      const [note, setNote] = useState('')
      const [loadedDay, setLoadedDay] = useState('')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [preview, setPreview] = useState(false)
      useEffect(() => {
        let alive = true
        setNote('')
        setLoadedDay('')
        setMsg('')
        setPreview(false)
        if (day === '') return undefined
        request('GET', `journal?day=${encodeURIComponent(day)}`)
          .then(payload => {
            if (!alive) return
            setNote(typeof payload.markdown === 'string' ? payload.markdown : '')
            setLoadedDay(day)
          })
          .catch(() => {
            if (alive) setMsg(format('journalLoadFailed'))
          })
        return () => { alive = false }
      }, [day])
      const save = async () => {
        if (busy || loadedDay === '') return
        setBusy(true)
        setMsg('')
        try {
          const payload = await request('PUT', 'journal', { day: loadedDay, markdown: note })
          setNote(typeof payload.markdown === 'string' ? payload.markdown : note)
          setMsg(format('journalSaved'))
          if (typeof props.onSaved === 'function') props.onSaved(loadedDay)
        } catch (error) {
          setMsg(`${format('journalSaveFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setBusy(false)
        }
      }
      return h('div', { className: 'md-journal-editor' },
        h('div', { className: 'md-settings-row' },
          h('span', null, format('journalTitle', { day })),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            'aria-pressed': preview ? 'true' : 'false',
            onClick: () => setPreview(value => !value),
          }, format(preview ? 'journalEdit' : 'journalPreview')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            disabled: busy || loadedDay !== day,
            onClick: () => { void save() },
          }, format('journalSave'))),
        preview
          ? h('div', {
            className: 'md-journal-preview',
            dangerouslySetInnerHTML: { __html: markdownToHtml(note) },
          })
          : h('textarea', {
            className: 'md-settings-input md-journal-input',
            value: note,
            rows: 5,
            placeholder: format('journalPlaceholder'),
            'aria-label': format('journalTitle', { day }),
            onChange: event => setNote(event.target.value),
          }),
        msg === '' ? null : h('p', { className: 'md-settings-note', role: 'status' }, msg))
    }

    /**
     * Today's 感悟 from anywhere. The pomodoro capsule is a separate bundle and
     * asks on `pdfdesk:open-journal`; this seat lives in the shell overlay, so it
     * exists on every page — the capsule's entry works from a conversation, not
     * only from the workbench. It also answers `study-clock:hello` with
     * `pdfdesk:journal-ready`, which is what makes the capsule show the entry.
     * @returns {import('react').ReactElement | null} the editor, when open.
     */
    function JournalBridge() {
      const [open, setOpen] = useState(false)
      // Which day the editor shows: today by default, or the day named by the
      // 感悟 window's request (`{ day }` in the event detail).
      const [day, setDay] = useState('')
      useEffect(() => {
        // The capsule asks on every mount and on every panel open, so checking the
        // switch here (instead of at module load) makes a toggle take effect on the
        // next mount without a restart.
        const answer = () => {
          if (journalEnabled()) window.dispatchEvent(new Event(JOURNAL_READY_EVENT))
        }
        const openJournal = event => {
          if (!journalEnabled()) return
          const wanted = event !== null && event.detail !== null && typeof event.detail === 'object' && typeof event.detail.day === 'string'
            ? event.detail.day
            : ''
          setDay(/^\d{4}-\d{2}-\d{2}$/u.test(wanted) ? wanted : heatDateKey(new Date()))
          setOpen(true)
        }
        window.addEventListener(STUDY_CLOCK_HELLO, answer)
        window.addEventListener(OPEN_JOURNAL_EVENT, openJournal)
        answer()
        return () => {
          window.removeEventListener(STUDY_CLOCK_HELLO, answer)
          window.removeEventListener(OPEN_JOURNAL_EVENT, openJournal)
        }
      }, [])
      if (!open) return null
      const shown = day === '' ? heatDateKey(new Date()) : day
      const close = () => {
        setOpen(false)
        setDay('')
      }
      return h(KitModal, {
        title: format('journalQuickTitle', { day: shown }),
        onClose: close,
        children: h(JournalEditor, { key: shown, day: shown }),
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: close }, format('previewClose'))],
      })
    }

export {
  JournalEditor,
  JournalBridge,
  journalEnabled,
  writeJournalEnabled,
  markdownToHtml,
  inlineMarkdown,
  escapeHtml,
}
