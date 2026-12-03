/**
 * The year heat map: a month grid of study minutes with a level legend, a
 * year pager and localized month/weekday labels.
 *
 * Reads `/pdfdesk/heatmap`, shares the scale with the shelf card
 * (`shared/heat.js`) and re-renders on locale switches (`useT`).
 * @module dsh-pdf-workbench/client/features/heatmap/dialog
 */

import React from 'react'
import { request } from '../../shared/api.js'
import { heatColor, heatDateKey, heatLevel } from '../../shared/heat.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { en, format, useT, zh } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { JournalEditor, journalEnabled } from '../journal/journal.js'
import { useHeatmapStyle } from './style.js'

    /**
     * The year view behind the shelf's heat-map cover: a GitHub-style calendar
     * for the current year, with month/weekday labels, a six-step legend and
     * one selected day. The six legend dots are buttons: clicking one dims the
     * other levels and reports that level's days and hours.
     *
     * The title names the library, and the note wall names it too: notes and
     * the colour scale are per library, so an empty calendar here may simply be
     * another library's year.
     * @param {{ onClose: Function, libraryId?: string, libraryName?: string }} props - closes the dialog; the library whose calendar it shows.
     * @returns {import('react').ReactElement} the dialog.
     */
    function HeatmapDialog(props) {
      useT()
      const style = useHeatmapStyle(typeof props.libraryId === 'string' ? props.libraryId : '')
      const libraryName = typeof props.libraryName === 'string' ? props.libraryName : ''
      const [days, setDays] = useState({})
      const [streak, setStreak] = useState(0)
      const [state, setState] = useState('loading')
      const [level, setLevel] = useState(0)
      const [picked, setPicked] = useState('')
      // Days with a note in the shown year: the note wall under the calendar.
      const [noteDays, setNoteDays] = useState([])
      const [noteRev, setNoteRev] = useState(0)
      // The note wall and its editor are an add-on to the study clock's heat
      // map; a reader who keeps notes elsewhere can switch them off in Settings.
      const [journalOn] = useState(() => journalEnabled())
      // Full-text search across every year's notes (fed by `journal?q=`). The
      // input is hidden behind the year bar's search button, like the browser's
      // find bar, instead of occupying a row in the page.
      const [query, setQuery] = useState('')
      const [hits, setHits] = useState([])
      const [searching, setSearching] = useState(false)
      const [findOpen, setFindOpen] = useState(false)
      const findRef = useRef(null)
      // The year's totals: notes/chars/streak from the journal, books/chapters
      // from the session links. Study minutes stay with the study-clock block.
      const [totals, setTotals] = useState(null)
      const currentYear = new Date().getFullYear()
      const [year, setYear] = useState(currentYear)
      useEffect(() => {
        let alive = true
        fetch('/study-clock/days', { headers: { accept: 'application/json' } })
          .then(response => (response.ok ? response.json() : null))
          .then(data => {
            if (!alive) return
            if (data === null || data.ok !== true) {
              setState('missing')
              return
            }
            setDays(data.days ?? {})
            setStreak(Number(data.streakDays) || 0)
            setState('ready')
          })
          .catch(() => { if (alive) setState('missing') })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        let alive = true
        if (!journalOn) {
          setNoteDays([])
          return undefined
        }
        request('GET', `journal?from=${year}-01-01&to=${year}-12-31`)
          .then(payload => {
            if (alive) setNoteDays(payload !== null && payload !== undefined && Array.isArray(payload.days) ? payload.days : [])
          })
          .catch(() => {
            if (alive) setNoteDays([])
          })
        return () => { alive = false }
      }, [year, noteRev, journalOn])

      // Totals follow the shown year; a failed request simply hides the line.
      useEffect(() => {
        let alive = true
        request('GET', `year-stats?year=${year}`)
          .then(payload => {
            if (alive) setTotals(payload !== null && typeof payload === 'object' ? payload : null)
          })
          .catch(() => {
            if (alive) setTotals(null)
          })
        return () => { alive = false }
      }, [year])

      // A typed term searches all years (no range), debounced so a fast typist
      // sends one request; an empty box falls back to the year wall.
      useEffect(() => {
        if (!journalOn) {
          setHits([])
          setSearching(false)
          return undefined
        }
        const term = query.trim()
        if (term === '') {
          setHits([])
          setSearching(false)
          return undefined
        }
        let alive = true
        setSearching(true)
        const timer = window.setTimeout(() => {
          request('GET', `journal?q=${encodeURIComponent(term)}`)
            .then(payload => {
              if (alive) {
                const found = payload !== null && payload !== undefined && Array.isArray(payload.days) ? payload.days : []
                setHits(found.slice().sort((left, right) => String(right.day).localeCompare(String(left.day))))
              }
            })
            .catch(() => {
              if (alive) setHits([])
            })
            .finally(() => {
              if (alive) setSearching(false)
            })
        }, 250)
        return () => {
          alive = false
          window.clearTimeout(timer)
        }
      }, [query, journalOn])

      // Focus the box when the find panel opens; the panel is the only place the
      // query is shown now.
      useEffect(() => {
        if (!findOpen) return
        const node = findRef.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') {
          window.setTimeout(() => node.focus(), 0)
        }
      }, [findOpen])

      // Month/weekday names follow the document language; the surrounding copy
      // goes through the plugin's zh/en dictionaries.
      const locale = typeof document !== 'undefined' && typeof document.documentElement.lang === 'string'
        && document.documentElement.lang !== ''
        ? document.documentElement.lang
        : 'zh-CN'
      const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short' })
      const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })

      const first = new Date(year, 0, 1)
      const last = new Date(year, 11, 31)
      const start = new Date(first)
      start.setDate(first.getDate() - first.getDay())
      const dayIndex = date => Math.round((date.getTime() - start.getTime()) / 86400000)
      const weekCount = Math.floor(dayIndex(last) / 7) + 1
      const monthLabels = []
      for (let month = 0; month < 12; month += 1) {
        const date = new Date(year, month, 1)
        const week = Math.floor(dayIndex(date) / 7)
        monthLabels.push({
          month,
          label: monthFormat.format(date),
          week,
          span: Math.max(1, Math.min(4, weekCount - week)),
        })
      }
      const weekdays = [0, 1, 2, 3, 4, 5, 6].map(index => weekdayFormat.format(new Date(2024, 0, 7 + index)))

      const cells = []
      let totalMinutes = 0
      let activeDays = 0
      for (const date = new Date(first); date <= last; date.setDate(date.getDate() + 1)) {
        const key = heatDateKey(date)
        const entry = days[key]
        const minutes = entry === undefined ? 0 : Number(entry.minutes) || 0
        const cellLevel = heatLevel(minutes, style.levels)
        if (minutes > 0) activeDays += 1
        totalMinutes += minutes
        cells.push({
          key,
          minutes,
          level: cellLevel,
          pomodoros: entry === undefined ? 0 : Number(entry.pomodoros) || 0,
          week: Math.floor(dayIndex(date) / 7),
          day: date.getDay(),
        })
      }
      const hoursText = totalMinutes < 600
        ? (totalMinutes / 60).toFixed(1)
        : String(Math.round(totalMinutes / 60))
      const levelCells = level === 0 ? [] : cells.filter(cell => cell.level === level)
      const levelMinutes = levelCells.reduce((sum, cell) => sum + cell.minutes, 0)
      const levelHoursText = levelMinutes < 600
        ? (levelMinutes / 60).toFixed(1)
        : String(Math.round(levelMinutes / 60))
      const pickedCell = picked === '' ? null : cells.find(cell => cell.key === picked) ?? null
      // The wall groups the year's notes by month, oldest first.
      const noteMonths = []
      for (const item of noteDays) {
        const month = String(item.day ?? '').slice(0, 7)
        const last = noteMonths[noteMonths.length - 1]
        if (last !== undefined && last.month === month) last.items.push(item)
        else noteMonths.push({ month, items: [item] })
      }
      const changeYear = next => {
        setYear(next)
        setLevel(0)
        setPicked('')
      }
      const totalsParts = []
      if (totals !== null) {
        const notes = Number(totals.notes) || 0
        const chars = Number(totals.chars) || 0
        const noteRun = Number(totals.noteStreak) || 0
        const books = Number(totals.books) || 0
        const chapters = Number(totals.chapters) || 0
        if (journalOn && notes > 0) totalsParts.push(format('heatmapTotalsNotes', { n: notes }))
        if (journalOn && chars > 0) totalsParts.push(format('heatmapTotalsChars', { n: chars }))
        if (journalOn && noteRun > 0) totalsParts.push(format('heatmapTotalsStreak', { n: noteRun }))
        if (books > 0) totalsParts.push(format('heatmapTotalsBooks', { books, chapters }))
      }

      return h(KitModal, {
        title: libraryName === '' ? format('heatmapYearTitle', { year }) : format('heatmapYearTitleLibrary', { year, library: libraryName }),
        onClose: props.onClose,
        className: 'md-heatmap-modal',
        contentClassName: 'md-heatmap-content',
        children: h(React.Fragment, null,
          h('div', { className: 'md-heatmap-yearbar' },
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              title: format('heatmapPrevYear'),
              'aria-label': format('heatmapPrevYear'),
              onClick: () => changeYear(year - 1),
            }, '‹'),
            h('span', { className: 'md-heatmap-year' }, String(year)),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              title: format('heatmapNextYear'),
              'aria-label': format('heatmapNextYear'),
              disabled: year >= currentYear,
              onClick: () => changeYear(year + 1),
            }, '›'),
            journalOn
              ? h('button', {
                type: 'button',
                className: 'md-journal-find-btn',
                title: format('journalSearch'),
                'aria-label': format('journalSearch'),
                'aria-expanded': findOpen ? 'true' : 'false',
                onClick: () => setFindOpen(value => !value),
              }, h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false' },
                h('circle', { cx: 11, cy: 11, r: 7, fill: 'none', stroke: 'currentColor', strokeWidth: 2 }),
                h('path', { d: 'M16.5 16.5 21 21', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' })))
              : null,
            findOpen
              ? h('div', {
                className: 'md-journal-find',
                role: 'dialog',
                'aria-label': format('journalSearch'),
                onKeyDown: event => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    setFindOpen(false)
                  }
                },
              },
                h('div', { className: 'md-journal-find-row' },
                  h(KitInput, {
                    ref: findRef,
                    className: 'md-settings-input md-journal-find-input',
                    value: query,
                    placeholder: format('journalSearchPlaceholder'),
                    'aria-label': format('journalSearch'),
                    maxLength: 80,
                    onChange: value => setQuery(value),
                  }),
                  h('button', {
                    type: 'button',
                    className: 'md-journal-find-close',
                    title: format('journalSearchClose'),
                    'aria-label': format('journalSearchClose'),
                    onClick: () => setFindOpen(false),
                  }, '×')),
                h('p', { className: 'md-journal-find-meta', role: 'status' },
                  searching
                    ? format('journalSearching')
                    : query.trim() === ''
                      ? format('journalSearchHint')
                      : format('journalSearchResults', { n: hits.length })),
                query.trim() === ''
                  ? null
                  : searching
                    ? null
                    : hits.length === 0
                      ? h('p', { className: 'md-settings-note' }, format('journalSearchEmpty'))
                      : h('div', { className: 'md-journal-find-list' }, hits.map(item => h('button', {
                        key: item.day,
                        type: 'button',
                        className: 'md-journal-find-hit',
                        title: item.day,
                        onClick: () => {
                          setLevel(0)
                          setPicked(item.day)
                          setFindOpen(false)
                        },
                      },
                        h('span', { className: 'md-journal-find-day' }, item.day),
                        h('span', { className: 'md-journal-find-text' }, item.snippet === undefined || item.snippet === '' ? item.preview ?? '' : item.snippet)))))
              : null),
          state === 'loading' ? h('p', { className: 'md-shelf-sub' }, format('heatmapLoading')) : null,
          state === 'missing' ? h('p', { className: 'md-shelf-sub' }, format('heatmapNoPlugin')) : null,
          state === 'ready' && activeDays > 0
            ? h('p', { className: 'md-heatmap-summary' },
              format(year === currentYear ? 'heatmapSummary' : 'heatmapSummaryPast', { days: activeDays, hours: hoursText, streak }))
            : null,
          state === 'ready' && activeDays === 0
            ? h('p', { className: 'md-shelf-sub' }, format('heatmapEmpty'))
            : null,
          totalsParts.length === 0
            ? null
            : h('p', { className: 'md-heatmap-totals' },
              h('span', { className: 'md-heatmap-totals-label' }, format('heatmapTotalsLabel')),
              totalsParts.join(' · ')),
          h('div', { className: 'md-heatmap-scroll' },
            h('div', {
              className: 'md-heatmap-chart',
              role: 'group',
              'aria-label': format('heatmapYearTitle', { year }),
              style: { gridTemplateColumns: `28px repeat(${weekCount}, 16px)` },
            },
              monthLabels.map(item => h('span', {
                key: `month-${item.month}`,
                className: 'md-heatmap-month',
                style: { gridColumn: `${item.week + 2} / span ${item.span}`, gridRow: 1 },
              }, item.label)),
              weekdays.map((label, index) => h('span', {
                key: `weekday-${index}`,
                className: 'md-heatmap-weekday',
                style: { gridColumn: 1, gridRow: index + 2 },
              }, label)),
              cells.map(cell => {
                const emoji = cell.level > 0 && Array.isArray(style.emojis) ? style.emojis[cell.level - 1] ?? '' : ''
                return h('button', {
                  key: cell.key,
                  type: 'button',
                  className: 'md-heatmap-cell',
                  'data-level': cell.level,
                  'data-dim': level > 0 && cell.level !== level ? 'true' : undefined,
                  'data-selected': picked === cell.key ? 'true' : undefined,
                  'aria-label': format('heatmapDay', { date: cell.key, minutes: cell.minutes }),
                  title: format('heatmapDay', { date: cell.key, minutes: cell.minutes }),
                  tabIndex: -1,
                  style: {
                    background: heatColor(cell.level, style),
                    gridColumn: cell.week + 2,
                    gridRow: cell.day + 2,
                  },
                  onClick: () => {
                    setLevel(0)
                    setPicked(cell.key)
                  },
                }, emoji === '' ? null : h('span', { className: 'md-heatmap-emoji', 'aria-hidden': true }, emoji))
              })
            )
          ),
          journalOn
            ? h('div', { className: 'md-journal-wall' },
              h('p', { className: 'md-shelf-sub' }, format('journalWallTitle', { year, n: noteDays.length })),
              libraryName === ''
                ? null
                : h('p', { className: 'md-journal-library' }, format('journalWallLibrary', { library: libraryName })),
              noteDays.length === 0
                ? h('p', { className: 'md-settings-note' }, format('journalWallEmpty'))
                : h('div', { className: 'md-journal-months' }, noteMonths.map(group => h('div', {
                  key: group.month,
                  className: 'md-journal-month',
                },
                  h('span', { className: 'md-journal-month-label' }, format('journalMonth', { month: Number(group.month.slice(5)) })),
                  h('div', { className: 'md-journal-chips' }, group.items.map(item => h('button', {
                    key: item.day,
                    type: 'button',
                    className: 'md-journal-chip',
                    title: item.preview === undefined || item.preview === '' ? item.day : `${item.day} ${item.preview}`,
                    onClick: () => {
                      setLevel(0)
                      setPicked(item.day)
                    },
                  },
                    h('span', { className: 'md-journal-chip-day' }, String(item.day).slice(5)),
                    h('span', { className: 'md-journal-chip-preview' }, item.preview ?? '')
                  )))
                ))))
            : null,
          journalOn && picked !== ''
            ? h(JournalEditor, { day: picked, onSaved: () => setNoteRev(value => value + 1) })
            : null,
          h('div', { className: 'md-heatmap-foot' },
            h('div', { className: 'md-heatmap-legend' },
              h('span', null, format('heatmapLess')),
              [1, 2, 3, 4, 5, 6].map(item => h('button', {
                key: item,
                type: 'button',
                className: 'md-heatmap-dot',
                'data-level': item,
                'aria-label': format('heatmapLevelAria', { n: item }),
                'aria-pressed': level === item ? 'true' : 'false',
                title: format('heatmapLevelAria', { n: item }),
                style: { background: heatColor(item, style) },
                onClick: () => {
                  setLevel(current => (current === item ? 0 : item))
                  setPicked('')
                },
              }, Array.isArray(style.emojis) && style.emojis[item - 1] !== undefined && style.emojis[item - 1] !== ''
                ? h('span', { className: 'md-heatmap-emoji', 'aria-hidden': true }, style.emojis[item - 1])
                : null)),
              h('span', null, format('heatmapMore'))
            ),
            level > 0
              ? h('span', { className: 'md-heatmap-detail' },
                format('heatmapLevelCount', { days: levelCells.length, hours: levelHoursText }))
              : pickedCell === null
                ? null
                : h('span', { className: 'md-heatmap-detail' },
                  format('heatmapDay', { date: pickedCell.key, minutes: pickedCell.minutes }),
                  pickedCell.pomodoros > 0 ? ` · ${format('heatmapPomodoros', { n: pickedCell.pomodoros })}` : ''),
            // The pomodoro bundle is what writes the pomodoro part of this map;
            // without it the row is only reading minutes, so offer the install.
            props.clockInstalled === false && typeof props.onInstallClock === 'function'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onInstallClock,
              }, format('heatmapInstallClock'))
              : null
          )
        ),
      })
    }

export {
  HeatmapDialog,
}
