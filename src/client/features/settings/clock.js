/**
 * The pomodoro settings tab.
 *
 * The study-clock bundle owns the timer, but the user asked for the settings
 * to live in the workbench's DSH settings dialog. Both sides therefore share
 * one localStorage key and one window event: this pane writes the key and
 * announces it, and the capsule listens for the announcement.
 *
 * @module dsh-pdf-workbench/client/features/settings/clock
 */

import React from 'react'
import { STUDY_CLOCK_SETTINGS_EVENT } from '../../shared/events.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'
import { KitButton } from '../../shared/kit.js'
import { STUDY_CLOCK_SETTINGS_KEY } from '../../shared/storage-keys.js'
import { ClockMessagesRow } from './messages.js'

    /** Cross-bundle key owned by `@dsh-study-clock`; the constant lives in storage-keys. */

    /** The same defaults the capsule uses when the key is missing. */
    const DEFAULTS = Object.freeze({
      focusMin: 25,
      restMin: 5,
      longRestEvery: 4,
      longRestMin: 15,
      alert: false,
      sound: 'soft',
    })

    /**
     * Clamp one stored settings object into the shape both bundles understand.
     * Older stores only had `focusMin` and `alert`; the rest inherit defaults.
     * @param {unknown} value - stored or partial settings.
     * @returns {{ focusMin: number, restMin: number, longRestEvery: number, longRestMin: number, alert: boolean, sound: string }} normalized settings.
     */
    function normalizeSettings(value) {
      // Stored JSON is untyped; the cast names only the fields read below and
      // leaves each one `unknown` until the checks there prove what it is.
      const source = value !== null && typeof value === 'object'
        ? /** @type {{ focusMin?: unknown, restMin?: unknown, longRestEvery?: unknown, longRestMin?: unknown, alert?: unknown, sound?: unknown }} */ (value)
        : {}
      const number = (input, min, max, fallback) => (input !== null && input !== undefined
        && Number.isFinite(Number(input))
        ? Math.min(max, Math.max(min, Math.round(Number(input))))
        : fallback)
      return {
        focusMin: number(source.focusMin, 1, 180, DEFAULTS.focusMin),
        restMin: number(source.restMin, 1, 60, DEFAULTS.restMin),
        longRestEvery: number(source.longRestEvery, 1, 12, DEFAULTS.longRestEvery),
        longRestMin: number(source.longRestMin, 1, 120, DEFAULTS.longRestMin),
        alert: source.alert === true,
        sound: source.sound === 'bright' ? 'bright' : 'soft',
      }
    }

    /**
     * @returns {object} the stored settings, normalized.
     */
    function readSettings() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(STUDY_CLOCK_SETTINGS_KEY) ?? 'null')
        if (parsed !== null && typeof parsed === 'object') return normalizeSettings(parsed)
      } catch {
        // Corrupt settings fall back to the defaults.
      }
      return normalizeSettings(DEFAULTS)
    }

    /**
     * Persist one settings object and announce it to the capsule.
     * @param {object} value - the next settings.
     * @returns {void}
     */
    function writeSettings(value) {
      const next = normalizeSettings(value)
      try {
        window.localStorage.setItem(STUDY_CLOCK_SETTINGS_KEY, JSON.stringify(next))
      } catch {
        // A lost preference is cosmetic; the in-memory value still applies.
      }
      window.dispatchEvent(new CustomEvent(STUDY_CLOCK_SETTINGS_EVENT, { detail: next }))
    }

    /**
     * One labelled number row.
     * @param {{ label: string, value: number, min: number, max: number, onChange: Function }} props - the row.
     * @returns {import('react').ReactElement} the row.
     */
    function NumberRow(props) {
      return h('div', { className: 'md-settings-row' },
        h('span', null, props.label),
        h('input', {
          className: 'md-settings-input',
          type: 'number',
          min: props.min,
          max: props.max,
          value: props.value,
          'aria-label': props.label,
          onChange: event => {
            const next = Number(event.target.value)
            if (!Number.isFinite(next)) return
            props.onChange(next)
          },
        }))
    }

    /**
     * The 番茄钟 pane.
     * @param {{ onOpenMessages?: Function }} props - opens the reminder-quote window.
     * @returns {import('react').ReactElement} the settings section.
     */
    export function ClockPane(props) {
      const [settings, setSettings] = useState(readSettings)
      useEffect(() => {
        const sync = () => setSettings(readSettings())
        window.addEventListener(STUDY_CLOCK_SETTINGS_EVENT, sync)
        window.addEventListener('storage', sync)
        return () => {
          window.removeEventListener(STUDY_CLOCK_SETTINGS_EVENT, sync)
          window.removeEventListener('storage', sync)
        }
      }, [])
      const update = patch => {
        const next = normalizeSettings({ ...settings, ...patch })
        setSettings(next)
        writeSettings(next)
      }
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('clockSettingsHeading')),
          h('p', { className: 'md-shelf-sub' }, format('clockSettingsHint')),
          h(NumberRow, {
            label: format('clockFocus'), value: settings.focusMin, min: 1, max: 180,
            onChange: value => update({ focusMin: value }),
          }),
          h(NumberRow, {
            label: format('clockRest'), value: settings.restMin, min: 1, max: 60,
            onChange: value => update({ restMin: value }),
          }),
          h(NumberRow, {
            label: format('clockLongRestEvery'), value: settings.longRestEvery, min: 1, max: 12,
            onChange: value => update({ longRestEvery: value }),
          }),
          h(NumberRow, {
            label: format('clockLongRest'), value: settings.longRestMin, min: 1, max: 120,
            onChange: value => update({ longRestMin: value }),
          }),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('clockAlert')),
            h('input', {
              type: 'checkbox',
              checked: settings.alert,
              'aria-label': format('clockAlert'),
              onChange: event => update({ alert: event.target.checked }),
            })),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('clockSound')),
            h('select', {
              className: 'md-settings-input',
              value: settings.sound,
              disabled: !settings.alert,
              'aria-label': format('clockSound'),
              onChange: event => update({ sound: event.target.value === 'bright' ? 'bright' : 'soft' }),
            },
              h('option', { value: 'soft' }, format('clockSoundSoft')),
              h('option', { value: 'bright' }, format('clockSoundBright')))),
          h('p', { className: 'md-settings-note' },
            format('clockSummary', {
              focus: settings.focusMin,
              rest: settings.restMin,
              every: settings.longRestEvery,
              long: settings.longRestMin,
            })),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small',
              onClick: () => {
                setSettings(normalizeSettings(DEFAULTS))
                writeSettings(DEFAULTS)
              },
            }, format('clockReset')))),
        h(ClockMessagesRow, { onOpen: props.onOpenMessages }),
        h('p', { className: 'md-settings-note' }, format('clockPanelHint')))
    }
