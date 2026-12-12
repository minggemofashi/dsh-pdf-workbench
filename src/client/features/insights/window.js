/**
 * The 感悟 floating window: a settings-style search over every year's notes.
 *
 * On open it lists the most recent notes (preview + date) so the window is
 * useful before anything is typed; a query narrows the same list through the
 * journal search route. Picking a row opens that day's note.
 * @module dsh-pdf-workbench/client/features/insights/window
 */

import React from 'react'

import { errorText, request } from '../../shared/api.js'
import { OPEN_JOURNAL_EVENT } from '../../shared/events.js'
import { heatDateKey } from '../../shared/heat.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { format, useT } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

    /** Day keys the journal store accepts. */
    const DAY = /^\d{4}-\d{2}-\d{2}$/u
    /** Search debounce, matching the old find bar. */
    const SEARCH_DELAY_MS = 250
    /** How many recent notes the default list shows. */
    const RECENT_LIMIT = 200

    /**
     * Wrap every occurrence of the term in a highlight element.
     * @param {string} text - the snippet.
     * @param {string} term - the search term.
     * @returns {Array<string | object> | string} text and `<mark>` children; the plain snippet when there is no term.
     */
    function highlightSnippet(text, term) {
      const value = String(text ?? '')
      const needle = term.trim()
      if (needle === '') return value
      const lower = value.toLowerCase()
      const target = needle.toLowerCase()
      const parts = []
      let cursor = 0
      let index = 0
      while (cursor < value.length) {
        const at = lower.indexOf(target, cursor)
        if (at < 0) {
          parts.push(value.slice(cursor))
          break
        }
        if (at > cursor) parts.push(value.slice(cursor, at))
        parts.push(h('mark', { key: `hit-${index}`, className: 'md-insights-hit' }, value.slice(at, at + target.length)))
        index += 1
        cursor = at + target.length
      }
      return parts
    }

    /**
     * The window body: search bar, status line, recent/repository list and an
     * empty state with the one primary action.
     * @param {{ onOpenDay: Function }} props - opens one day's note.
     * @returns {import('react').ReactElement} the body.
     */
    function SearchTab(props) {
      useT()
      const [query, setQuery] = useState('')
      const [notes, setNotes] = useState([])
      const [notesLoading, setNotesLoading] = useState(true)
      const [hits, setHits] = useState([])
      const [searching, setSearching] = useState(false)
      const [note, setNote] = useState('')
      const inputRef = useRef(null)
      const today = heatDateKey(new Date())

      // The default list is every note, newest first. The store returns a 120
      // character preview per day, so a few years of notes stays small.
      useEffect(() => {
        let alive = true
        request('GET', 'journal')
          .then(payload => {
            if (!alive) return
            const rows = Array.isArray(payload.days) ? payload.days.slice() : []
            rows.sort((left, right) => String(right.day).localeCompare(String(left.day)))
            setNotes(rows.slice(0, RECENT_LIMIT))
          })
          .catch(error => { if (alive) setNote(errorText(error)) })
          .finally(() => { if (alive) setNotesLoading(false) })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        const node = inputRef.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') {
          window.setTimeout(() => node.focus(), 0)
        }
      }, [])

      // A typed term searches every year (the journal route spans all years when
      // no range is sent); clearing it falls back to the recent list.
      useEffect(() => {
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
              if (alive) setHits(Array.isArray(payload.days) ? payload.days : [])
            })
            .catch(error => {
              if (!alive) return
              setHits([])
              setNote(errorText(error))
            })
            .finally(() => {
              if (alive) setSearching(false)
            })
        }, SEARCH_DELAY_MS)
        return () => {
          alive = false
          window.clearTimeout(timer)
        }
      }, [query])

      const term = query.trim()
      const active = term === '' ? notes : hits
      const loading = term === '' ? notesLoading : searching
      const empty = !loading && active.length === 0
      const status = searching
        ? format('journalSearching')
        : term === ''
          ? notes.length > 0 ? format('insightsCount', { n: notes.length }) : ''
          : format('journalSearchResults', { n: hits.length })

      return h(React.Fragment, null,
        h('div', { className: 'md-insights-searchbar' },
          h('span', { className: 'md-insights-search-icon', 'aria-hidden': true },
            h('svg', {
              width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
              strokeWidth: 2, strokeLinecap: 'round', focusable: 'false',
            },
            h('circle', { cx: 11, cy: 11, r: 7 }),
            h('path', { d: 'M16.5 16.5 21 21' }))),
          h(KitInput, {
            ref: inputRef,
            className: 'md-settings-input md-insights-input',
            value: query,
            placeholder: format('insightsSearchPlaceholder'),
            'aria-label': format('insightsSearchPlaceholder'),
            maxLength: 80,
            onChange: value => setQuery(value),
          }),
          term === ''
            ? null
            : h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost md-insights-clear',
              title: format('insightsClearSearch'),
              'aria-label': format('insightsClearSearch'),
              onClick: () => {
                setQuery('')
                const node = inputRef.current
                if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
              },
            }, '×')),
        status === '' ? null : h('p', { className: 'md-insights-meta', role: 'status' }, status),
        loading
          ? h('div', { className: 'md-insights-empty' },
            h('p', { className: 'md-insights-empty-text' }, format('insightsLoading')))
          : empty
            ? h('div', { className: 'md-insights-empty' },
              h('p', { className: 'md-insights-empty-text' },
                note !== '' ? note : term === '' ? format('insightsNoNotes') : format('journalSearchEmpty')),
              h(KitButton, {
                type: 'button',
                variant: 'primary',
                className: 'md-btn md-btn-primary md-btn-small',
                onClick: () => props.onOpenDay(today),
              }, format('insightsOpenToday')))
            : h('div', { className: 'md-insights-list', role: 'list' }, active.map(item => h('button', {
              key: item.day,
              type: 'button',
              role: 'listitem',
              className: 'md-insights-row',
              title: item.day,
              onClick: () => props.onOpenDay(item.day),
            },
              h('span', { className: 'md-insights-row-text' },
                highlightSnippet(item.snippet === undefined || item.snippet === '' ? item.preview ?? '' : item.snippet, term)),
              h('span', { className: 'md-insights-row-date' }, item.day)))),
        empty || term !== '' ? null : h('div', { className: 'md-insights-foot' },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => props.onOpenDay(today),
          }, format('insightsOpenToday'))))
    }

    /**
     * @param {{ onClose: Function }} props - closes the window.
     * @returns {import('react').ReactElement} the floating window.
     */
    function InsightsWindow(props) {
      useT()
      const openDay = day => {
        const value = typeof day === 'string' && DAY.test(day) ? day : heatDateKey(new Date())
        props.onClose()
        window.dispatchEvent(new CustomEvent(OPEN_JOURNAL_EVENT, { detail: { day: value } }))
      }
      return h(KitModal, {
        title: format('insightsTitle'),
        onClose: props.onClose,
        className: 'md-settings-modal md-insights-modal',
        contentClassName: 'md-settings-content md-insights-content',
        children: h(SearchTab, { onOpenDay: openDay }),
      })
    }

export {
  InsightsWindow,
  SearchTab,
  highlightSnippet,
}
