/**
 * The 提醒语录 window: the pomodoro's rest and long-session quotes.
 *
 * The settings page used to hold the editor inline. The list grows with every
 * quote the user writes, and the host's Input primitive drew at its own size, so
 * the page turned into a form-debugging screen. The window is single-purpose —
 * one list at a time, a quiet tool row — and the settings page keeps one line
 * that opens it.
 *
 * Data is unchanged: `pdfdesk:clock-messages` through the shared model, which
 * announces every write on `study-clock:messages-changed`.
 * @module dsh-pdf-workbench/client/features/insights/messages-window
 */

import React from 'react'

import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { format, useT } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import {
  CLOCK_MESSAGE_DEFAULTS,
  MESSAGE_MAX_CHARS,
  MESSAGE_MAX_ITEMS,
  downloadText,
  clockMessagesJson,
  mergeClockMessages,
  parseMessageFile,
  readClockMessages,
  writeClockMessages,
} from './messages.js'

    /** How long the reset button stays armed. */
    const RESET_ARM_MS = 4000

    /**
     * One editable message. The text stays local until blur so a trailing space
     * is not trimmed on every keystroke; Enter commits like blur.
     * @param {{ value: string, disabled: boolean, onCommit: Function, onToggle: Function, onRemove: Function }} props - the row.
     * @returns {import('react').ReactElement} the row.
     */
    function MessageRow(props) {
      const [draft, setDraft] = useState(props.value)
      useEffect(() => setDraft(props.value), [props.value])
      return h('div', { className: 'md-clock-msg-row', 'data-off': props.disabled ? 'true' : undefined },
        h('input', {
          className: 'md-clock-msg-toggle',
          type: 'checkbox',
          checked: !props.disabled,
          title: props.disabled ? format('insightsMessageOn') : format('insightsMessageOff'),
          'aria-label': props.disabled ? format('insightsMessageOn') : format('insightsMessageOff'),
          onChange: props.onToggle,
        }),
        h(KitInput, {
          className: 'md-settings-input md-clock-msg-input',
          value: draft,
          maxLength: MESSAGE_MAX_CHARS,
          'aria-label': props.value,
          onChange: value => setDraft(value),
          onBlur: () => props.onCommit(draft),
          onKeyDown: event => {
            if (event.key === 'Enter') event.currentTarget.blur()
          },
        }),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-clock-msg-remove',
          title: format('insightsDelete'),
          'aria-label': format('insightsDelete'),
          onClick: props.onRemove,
        }, '×'))
    }

    /**
     * The editor body: one category's list, the add row, and the quiet tools.
     * @returns {import('react').ReactElement} the body.
     */
    function MessagesEditor() {
      useT()
      const [messages, setMessages] = useState(readClockMessages)
      const [category, setCategory] = useState('rest')
      const [draft, setDraft] = useState('')
      const [note, setNote] = useState('')
      const [armed, setArmed] = useState(false)
      const fileRef = useRef(null)
      const armTimer = useRef(null)

      useEffect(() => () => {
        if (armTimer.current !== null) window.clearTimeout(armTimer.current)
      }, [])

      const update = next => {
        setMessages(writeClockMessages(next))
      }
      const edit = (index, text) => {
        const list = messages[category].map((item, at) => (at === index ? { ...item, text } : item))
        // An emptied row is a deletion, not a blank message.
        update({ ...messages, [category]: list.filter(item => String(item.text).trim() !== '') })
      }
      const toggle = index => {
        update({
          ...messages,
          [category]: messages[category].map((item, at) => (at === index ? { ...item, on: item.on === false } : item)),
        })
      }
      const remove = index => {
        update({ ...messages, [category]: messages[category].filter((item, at) => at !== index) })
      }
      const add = () => {
        const text = draft.trim()
        if (text === '') return
        if (messages[category].length >= MESSAGE_MAX_ITEMS) {
          setNote(format('insightsMessagesFull', { n: MESSAGE_MAX_ITEMS }))
          return
        }
        if (messages[category].some(item => item.text === text)) {
          setDraft('')
          return
        }
        update({ ...messages, [category]: [...messages[category], { text, on: true }] })
        setDraft('')
        setNote('')
      }
      const importFile = async file => {
        if (file === null || file === undefined) return
        try {
          const text = await file.text()
          const parsed = parseMessageFile(text, file.name)
          const result = mergeClockMessages(messages, parsed, category)
          update(result.messages)
          setNote(format('insightsImported', { n: result.added }))
        } catch (error) {
          setNote(format('insightsImportFailed', { reason: error !== null && error !== undefined && error.message !== '' ? error.message : format('insightsImportBadFile') }))
        }
      }
      const exportAll = () => {
        downloadText('clock-messages.json', clockMessagesJson(messages), 'application/json')
      }
      const reset = () => {
        if (!armed) {
          setArmed(true)
          if (armTimer.current !== null) window.clearTimeout(armTimer.current)
          armTimer.current = window.setTimeout(() => {
            armTimer.current = null
            setArmed(false)
          }, RESET_ARM_MS)
          return
        }
        if (armTimer.current !== null) window.clearTimeout(armTimer.current)
        armTimer.current = null
        setArmed(false)
        update({
          ...messages,
          [category]: CLOCK_MESSAGE_DEFAULTS[category].map(item => ({ ...item })),
        })
        setNote(format('insightsResetDone'))
      }

      const list = messages[category]
      return h('div', { className: 'md-clock-msg md-clock-msg-body' },
        h('div', { className: 'md-clock-msg-tabs', role: 'tablist', 'aria-label': format('clockMessages') },
          [['rest', 'insightsMessagesRest'], ['long', 'insightsMessagesLong']].map(([id, key]) => h(KitButton, {
            key: id,
            type: 'button',
            role: 'tab',
            className: 'md-btn md-btn-small md-tab-btn',
            'data-on': category === id ? 'true' : 'false',
            'aria-selected': category === id ? 'true' : 'false',
            onClick: () => setCategory(id),
          }, format(key)))),
        h('p', { className: 'md-clock-msg-hint' }, format('insightsMessagesHint')),
        h('details', { className: 'md-clock-msg-example' },
          h('summary', null, format('insightsMessagesExampleToggle')),
          h('p', null, format('insightsMessagesExample'))),
        list.length === 0
          ? h('p', { className: 'md-settings-note' }, format('insightsNoMessages'))
          : h('div', { className: 'md-clock-msg-list' }, list.map((item, index) => h(MessageRow, {
            key: `${category}-${index}`,
            value: item.text,
            disabled: item.on === false,
            onCommit: text => edit(index, text),
            onToggle: () => toggle(index),
            onRemove: () => remove(index),
          }))),
        h('div', { className: 'md-clock-msg-add' },
          h(KitInput, {
            className: 'md-settings-input md-clock-msg-add-input',
            value: draft,
            maxLength: MESSAGE_MAX_CHARS,
            placeholder: format('insightsAddPlaceholder'),
            'aria-label': format('insightsAddPlaceholder'),
            onChange: value => setDraft(value),
            onKeyDown: event => {
              if (event.key === 'Enter') add()
            },
          }),
          h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: add }, format('insightsAdd'))),
        h('div', { className: 'md-clock-msg-tools' },
          h('input', {
            ref: fileRef,
            className: 'md-clock-msg-file',
            type: 'file',
            accept: '.txt,.json,text/plain,application/json',
            onChange: event => {
              const file = event.target.files !== null && event.target.files.length > 0 ? event.target.files[0] : null
              void importFile(file)
              event.target.value = ''
            },
          }),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => {
              const node = fileRef.current
              if (node !== null && node !== undefined && typeof node.click === 'function') node.click()
            },
          }, format('insightsImport')),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: exportAll,
          }, format('insightsExport')),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: reset,
          }, armed ? format('insightsResetConfirm') : format('insightsReset')),
          note === '' ? null : h('span', { className: 'md-clock-msg-note', role: 'status' }, note)))
    }

    /**
     * @param {{ onClose: Function }} props - closes the window.
     * @returns {import('react').ReactElement} the reminder-quote window.
     */
    function MessagesWindow(props) {
      useT()
      return h(KitModal, {
        title: format('clockMessages'),
        onClose: props.onClose,
        className: 'md-settings-modal md-clock-msg-modal',
        contentClassName: 'md-settings-content md-clock-msg-content',
        children: h(MessagesEditor, null),
      })
    }

export {
  MessagesWindow,
  MessagesEditor,
  MessageRow,
}
