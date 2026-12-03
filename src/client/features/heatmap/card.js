/**
 * The shelf's heat-map tile.
 *
 * A square card that summarises the chosen year and opens the plugin's own
 * year dialog; it wears the library's short preference label and colour scale
 * (`features/heatmap/style`) and follows changes broadcast on
 * `pdfdesk:heatmap-label`.
 * @module dsh-pdf-workbench/client/features/heatmap/card
 */

import { format } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'
import { SHELF_HEATMAP_KEY } from '../../shared/storage-keys.js'
import { heatColor, heatDateKey, heatLevel } from '../../shared/heat.js'
import { readShelfShown } from '../shelf/view.js'
import { useHeatmapStyle } from './style.js'

    /**
     * The study clock's year heat map, shown in the shelf grid as its own tile.
     * Data comes from the optional companion plugin; without it the tile stays
     * empty instead of failing the shelf.
     * @param {{ onOpen?: Function, dragging?: boolean, libraryId?: string }} props - opens the year dialog; the library whose style it wears.
     * @returns {import('react').ReactElement} the tile.
     */
    function StudyHeatmapCard(props) {
      const [days, setDays] = useState({})
      const [streak, setStreak] = useState(0)
      // A label and scale the settings tab can change without remounting the shelf.
      const style = useHeatmapStyle(typeof props.libraryId === 'string' ? props.libraryId : '')
      useEffect(() => {
        let alive = true
        const load = () => {
          fetch('/study-clock/days', { headers: { accept: 'application/json' } })
            .then(response => (response.ok ? response.json() : null))
            .then(data => {
              if (!alive || data === null || data.ok !== true) return
              setDays(data.days ?? {})
              setStreak(Number(data.streakDays) || 0)
            })
            .catch(() => {})
        }
        load()
        // A focus round ends in another pane (the timer panel or the reader), so
        // the tile has to catch up on its own: every 20 s while the shelf is up,
        // and immediately when the window regains focus.
        const timer = setInterval(load, 20000)
        const refresh = () => {
          if (document.visibilityState !== 'hidden') load()
        }
        document.addEventListener('visibilitychange', refresh)
        window.addEventListener('focus', refresh)
        return () => {
          alive = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', refresh)
          window.removeEventListener('focus', refresh)
        }
      }, [])

      // The shelf settings tab can hide this tile without touching any data.
      if (!readShelfShown(SHELF_HEATMAP_KEY)) return null

      const cells = []
      const now = new Date()
      const year = now.getFullYear()
      const yearMinutes = Object.entries(days).reduce((sum, [key, value]) => (
        key.startsWith(`${year}-`) ? sum + (Number(value?.minutes) || 0) : sum
      ), 0)
      // The tile shows the current month as a calendar: 7 columns are the
      // weekdays (Sunday first, like the year dialog) and one row is a week.
      // Five rows cover most months; a month that spans six weeks gets one
      // more row instead of dropping days.
      const first = new Date(year, now.getMonth(), 1)
      const lead = first.getDay()
      const daysInMonth = new Date(year, now.getMonth() + 1, 0).getDate()
      const rows = Math.max(5, Math.ceil((lead + daysInMonth) / 7))
      for (let index = 0; index < rows * 7; index += 1) {
        const day = index - lead + 1
        if (day < 1 || day > daysInMonth) {
          cells.push({ key: `blank-${index}`, blank: true, minutes: 0, level: 0 })
          continue
        }
        const key = heatDateKey(new Date(year, now.getMonth(), day))
        const entry = days[key]
        const minutes = entry === undefined ? 0 : Number(entry.minutes) || 0
        cells.push({ key, minutes, level: heatLevel(minutes, style.levels) })
      }
      const hours = yearMinutes < 600 ? (yearMinutes / 60).toFixed(1) : String(Math.round(yearMinutes / 60))
      const open = () => {
        if (typeof props.onOpen === 'function') props.onOpen()
      }
      return h('div', {
        className: 'md-card md-heat-card',
        'data-top-id': 'heatmap',
        'data-palette': style.palette,
        'data-top-dragging': props.dragging === true ? 'true' : undefined,
        title: `${format('heatmapYearTitle', { year })} · ${format('heatmapOpen')}`,
        role: 'button',
        tabIndex: 0,
        'aria-label': format('heatmapYearTitle', { year }),
        onClick: open,
        onKeyDown: event => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          open()
        },
      },
        h('span', { className: 'md-cover' },
          h('span', { className: 'md-cover-rule' }),
          h('span', {
            style: {
              position: 'absolute', left: '12%', top: '14%', right: '12%',
              fontFamily: 'ui-serif, "Songti SC", "SimSun", serif', fontSize: '15px', lineHeight: 1.35,
              color: 'var(--pdf-text)',
            },
          }, format('heatmapCardTitle')),
          h('div', {
            style: {
              position: 'absolute', left: '12%', right: '12%', bottom: '14%',
              // 7 wide × 5-6 tall: the width is the cover's inner width and the
              // height follows from the row count, so every cell stays square.
              aspectRatio: `7 / ${rows}`,
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gridTemplateRows: `repeat(${rows}, 1fr)`,
              gap: '2px',
            },
          }, cells.map(cell => {
            if (cell.blank === true) return h('span', { key: cell.key, 'aria-hidden': true })
            // The library's own emoji for this intensity sits on the solid
            // square; a level without an emoji keeps the plain colour.
            const emoji = cell.level > 0 && Array.isArray(style.emojis) ? style.emojis[cell.level - 1] ?? '' : ''
            return h('span', {
              key: cell.key,
              title: cell.minutes > 0 ? format('heatmapDay', { date: cell.key, minutes: cell.minutes }) : cell.key,
              style: {
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                minWidth: 0, minHeight: 0, borderRadius: '2px', overflow: 'hidden',
                fontSize: '9px', lineHeight: 1,
                background: heatColor(cell.level, style),
              },
            }, emoji)
          }))),
        h('span', { style: { display: 'block', marginTop: '8px', fontSize: '12px', color: 'var(--pdf-text-sub)' } },
          streak > 0
            ? `${format('heatmapCardStreak', { n: streak })} · ${format('heatmapCardYearTotal', { hours })}`
            : format('heatmapCardEmpty')))
    }

export {
  StudyHeatmapCard,
}
