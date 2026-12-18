/**
 * The library deck: two "slides" instead of one long page.
 *
 * Page 1 is the library itself — every library you have, and the form that
 * adds one. Page 2 is everything you can do with a library: split a whole PDF
 * into chapters, import files, load the sample book, check the environment,
 * and read the manual. A page turns up or down, and the bottom bar is the way
 * between them.
 *
 * The component owns one piece of state (which page) and one piece of pure
 * view state (which card or which tab is in front); every library verb stays a
 * `props.on*` call, exactly like the page it replaces.
 * @module dsh-pdf-workbench/client/features/shelf/deck
 */

import React from 'react'
import { EngineRow, PipPackagesRow, ToolkitRow, useEngineStatus, usePipPackages, useToolkitStatus } from '../env/env.js'
import { KitButton, KitInput, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { PYTHON_URL, TEXLIVE_URL } from '../../shared/links.js'
import { PixelWhale } from './libraries.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { SplitStart } from '../split/start.js'

    /** The five things a library can do, left to right. */
    const TABS = [
      { id: 'split', no: '01', label: 'deckSplit' },
      { id: 'import', no: '02', label: 'importToolTitle' },
      { id: 'sample', no: '03', label: 'sampleTitle' },
      { id: 'env', no: '04', label: 'deckEnv' },
      { id: 'manual', no: '05', label: 'deckManual' },
    ]

    /**
     * Four things the workbench does for a reader; the copy lives in locale.
     * A copy may wrap words in [[…]] to make them bold links to page 2's split tab.
     */
    const CAPS = [
      { title: 'deckCapSplitTitle', text: 'deckCapSplitText' },
      { title: 'deckCapAskTitle', text: 'deckCapAskText' },
      { title: 'deckCapAnswersTitle', text: 'deckCapAnswersText' },
      { title: 'deckCapNotesTitle', text: 'deckCapNotesText' },
    ]

    /**
     * Present a byte count for the sample book line.
     * @param {number} bytes - the size.
     * @returns {string} a short human-readable size.
     */
    function sizeText(bytes) {
      const value = Number(bytes)
      if (!Number.isFinite(value) || value <= 0) return '0 KB'
      if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
      return `${Math.max(1, Math.round(value / 1024))} KB`
    }

    /** A long chevron for the bottom bar. */
    function Chevron(props) {
      return h('svg', {
        width: '11', height: '7', viewBox: '0 0 11 7', 'aria-hidden': 'true',
        style: props.up === true ? { transform: 'rotate(180deg)' } : undefined,
      }, h('path', {
        d: 'M1 1l4.5 4.5L10 1', fill: 'none', stroke: 'currentColor',
        'stroke-width': '1.2', 'stroke-linecap': 'round',
      }))
    }

    /**
     * The reading blueprint behind the whale: a 60px grid, a scale along the
     * bottom edge, two range rings and a crosshair. Purely decorative; the
     * lines take the page palette through currentColor.
     * @returns {import('react').ReactElement} the blueprint layer.
     */
    function DeckBlueprint() {
      const columns = []
      for (let x = 60; x < 960; x += 60) columns.push(h('line', { key: 'v' + x, x1: x, y1: 0, x2: x, y2: 480 }))
      const rows = []
      for (let y = 60; y < 480; y += 60) rows.push(h('line', { key: 'h' + y, x1: 0, y1: y, x2: 960, y2: y }))
      const ticks = []
      for (let x = 0; x <= 960; x += 20) ticks.push(h('line', { key: 't' + x, x1: x, y1: 480, x2: x, y2: 480 - (x % 60 === 0 ? 12 : 6) }))
      return h('svg', {
        className: 'md-deck-blueprint',
        viewBox: '0 0 960 480',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': '1' },
          h('rect', { x: 0.5, y: 0.5, width: 959, height: 479 }),
          columns, rows,
          h('circle', { cx: 480, cy: 240, r: 168 }),
          h('circle', { cx: 480, cy: 240, r: 216, 'stroke-dasharray': '2 8' }),
          h('path', { d: 'M480 24V456M216 240H744', opacity: '0.6' })),
        h('g', { stroke: 'currentColor', 'stroke-width': '1' }, ticks))
    }

    /**
     * Turn one localized capability copy into children: plain text stays text
     * and [[words]] becomes a bold link button that opens page 2's split tab.
     * @param {string} raw - the localized copy.
     * @param {(tab: string) => void} openTab - opens page 2 at a tab.
     * @returns {Array<string | import('react').ReactElement>} the children.
     */
    function capCopy(raw, openTab) {
      const out = []
      const re = /\[\[([^\]]+)\]\]/g
      let last = 0
      let hit
      while ((hit = re.exec(raw)) !== null) {
        if (hit.index > last) out.push(raw.slice(last, hit.index))
        out.push(h('button', {
          key: `cap-link-${hit.index}`,
          type: 'button',
          className: 'md-deck-cap-link',
          onClick: () => openTab('split'),
        }, hit[1]))
        last = hit.index + hit[0].length
      }
      if (last < raw.length) out.push(raw.slice(last))
      return out
    }

    /**
     * The two-page deck that replaces the library page.
     *
     * @param {object} props - the same bag the library page takes: the stored
     *   libraries, the active id, the busy flag, the error line, and the verbs
     *   (use / remove / reveal / add / pick / split / import / sample / env).
     * @returns {import('react').ReactElement} the deck.
     */
    function LibrariesDeck(props) {
      const libraries = Array.isArray(props.libraries) ? props.libraries : []
      const empty = libraries.length === 0
      const busy = props.busy === true
      const [page, setPage] = useState(1)
      const [card, setCard] = useState(0)
      const [tab, setTab] = useState('split')
      // Which capability tile is open on page 1 (-1 = none: ghost index reads 00). Pure view state.
      const [cap, setCap] = useState(-1)
      // The add form is local: it is typed in, never stored until submitted.
      const [dir, setDir] = useState('')
      const [name, setName] = useState('')
      const deckRef = useRef(null)
      const engine = useEngineStatus()
      const toolkit = useToolkitStatus(props.onToolkitReady)
      const pipPackages = usePipPackages(props.onToolkitReady)
      const active = libraries.find(item => item.id === props.activeId) ?? libraries[0] ?? null

      /**
       * Turn to a page. Page 2 can be asked for a specific tab, which is how
       * the three links at the bottom of page 1 open the part they name.
       * @param {number} next - 1 or 2.
       * @param {string} [at] - the tab to show when page 2 opens.
       * @returns {void}
       */
      const turn = (next, at) => {
        if (typeof at === 'string') setTab(at)
        setPage(next === 2 ? 2 : 1)
        const node = deckRef.current
        if (node !== null && typeof node.scrollIntoView === 'function') {
          node.scrollIntoView({ block: 'nearest' })
        }
      }

      // Arrow keys page the deck, but never while a field has the focus: the
      // add form is the one place on this screen that takes typing.
      useEffect(() => {
        const onKey = event => {
          const target = event.target
          const typing = target !== null && target !== undefined
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)
          if (typing) return
          if (event.key === 'ArrowDown' || event.key === 'PageDown') {
            event.preventDefault()
            setPage(2)
            setCard(1)
          }
          if (event.key === 'ArrowUp' || event.key === 'PageUp') {
            event.preventDefault()
            setPage(1)
            setCard(0)
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [])

      const pick = () => {
        void props.onPick().then(picked => {
          if (typeof picked !== 'string' || picked === '') return
          setDir(picked)
          if (name.trim() === '') {
            const base = picked.split(/[\\/]/).filter(Boolean).pop()
            if (base !== undefined) setName(base)
          }
        })
      }

      const libraryRows = libraries.map(item => {
        const current = item.id === props.activeId
        return h('li', {
          key: item.id,
          className: `md-deck-row${current ? ' is-current' : ''}`,
        },
          h('button', {
            type: 'button',
            className: 'md-deck-rowpick',
            title: item.libraryDir,
            disabled: busy,
            onClick: () => { if (!current) props.onUse(item.id, { enter: false }) },
            onDoubleClick: () => props.onUse(item.id, { enter: true }),
          },
            h('span', { className: 'md-deck-rowname' }, item.name),
            current ? h('span', { className: 'md-deck-current' }, format('libraryActive')) : null),
          h('span', { className: 'md-deck-rowacts' },
            h('button', {
              type: 'button', className: 'md-deck-icon',
              title: format('libraryFolder'), 'aria-label': format('libraryFolder'),
              disabled: busy || typeof props.onReveal !== 'function',
              onClick: () => props.onReveal(item.id),
            }, '📂'),
            h('button', {
              type: 'button', className: 'md-deck-icon',
              title: format('libraryRemove'), 'aria-label': format('libraryRemove'),
              disabled: busy,
              onClick: () => {
                if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                  && !window.confirm(format('libraryRemoveConfirm'))) return
                props.onRemove(item.id)
              },
            }, '🗑')))
      })

      const addForm = h('div', { className: 'md-deck-form', onClick: event => event.stopPropagation() },
        h(KitInput, {
          className: 'md-input', value: dir, disabled: busy,
          placeholder: format('addPathPlaceholder'),
          'aria-label': format('libraryPath'),
          onChange: value => setDir(value),
        }),
        h('div', { className: 'md-deck-formrow' },
          h(KitButton, { type: 'button', className: 'md-btn md-btn-small', disabled: busy, onClick: pick }, format('libraryPick')),
          h(KitInput, {
            className: 'md-input', value: name, disabled: busy,
            placeholder: format('addNamePlaceholder'),
            'aria-label': format('libraryName'),
            onChange: value => setName(value),
          })),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-primary md-deck-submit',
          disabled: busy || dir.trim() === '',
          onClick: () => props.onAdd(dir, name),
        }, format('libraryAdd')))

      const emptyCard = h('div', { className: 'md-deck-empty md-rise', style: { '--i': 2 } },
        h('div', { className: 'md-deck-emptycard' },
          h('p', { className: 'md-deck-emptylabel' }, format('deckEmptyTitle')),
          h('p', { className: 'md-deck-emptyhint' }, format('deckEmptyHint')),
          addForm))

      const stack = [
        h('article', {
          key: 'libraries',
          className: 'md-deck-card',
          'data-on': card === 0 ? 'true' : 'false',
          onClick: () => setCard(0),
        },
          h('header', { className: 'md-deck-cardhead' },
            h('span', null, format('deckLibraries')),
            h('em', null, String(libraries.length).padStart(2, '0'))),
          h('ul', { className: 'md-deck-rows' }, libraryRows),
          h('div', { className: 'md-deck-cardfoot' },
            h('span', { className: 'md-deck-path', title: active === null ? '' : active.libraryDir },
              active === null ? '' : active.libraryDir),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-primary',
              disabled: busy || active === null,
              onClick: () => { if (active !== null) props.onUse(active.id, { enter: true }) },
            }, format('libraryEnter')))),
        h('article', {
          key: 'add',
          className: 'md-deck-card md-deck-add',
          'data-on': card === 1 ? 'true' : 'false',
          onClick: () => setCard(1),
        },
          h('span', { className: 'md-deck-plus', 'aria-hidden': 'true' }, '+'),
          h('h2', { className: 'md-deck-addtitle' }, format('deckAddTitle')),
          h('p', { className: 'md-deck-addhint' }, format('libraryAddHint')),
          addForm),
      ]

      // The oversized background index follows the open capability: 00 when none.
      const capNo = String(cap < 0 ? 0 : cap + 1).padStart(2, '0')

      const pageOne = h('section', {
        key: 'p1',
        className: 'md-deck-page md-deck-page-one',
        'data-active': page === 1 ? 'true' : 'false',
        inert: page === 1 ? undefined : '',
        'aria-label': format('deckLibraries'),
      },
        h('div', { className: 'md-deck-top md-rise', style: { '--i': 0 } },
          typeof props.onSettings === 'function'
            ? h('button', { type: 'button', className: 'md-deck-topbtn', onClick: props.onSettings }, format('settings'))
            : null,
          typeof props.onReload === 'function'
            ? h('button', { type: 'button', className: 'md-deck-topbtn', onClick: props.onReload }, format('refresh'))
            : null,
          typeof props.onFeedback === 'function'
            ? h('button', {
              type: 'button', className: 'md-deck-topbtn',
              title: format('feedbackHint'),
              onClick: props.onFeedback,
            }, format('feedbackHome'))
            : null,
          h('span', { className: 'md-deck-meta' },
            h('span', { className: 'md-deck-meta-name' }, format('librariesTitle')),
            h('span', { className: 'md-deck-meta-no' }, '01 / 02'))),
        h('div', { className: 'md-deck-home-grid' },
          h('div', { className: 'md-deck-home-main', 'data-cap': capNo },
            h('span', { key: capNo, className: 'md-deck-home-index', 'aria-hidden': 'true' }, capNo),
            h('header', { className: 'md-deck-head md-rise', style: { '--i': 1 } },
              h('p', { className: 'md-deck-kicker' }, format('deckKicker')),
              h('h1', { className: 'md-deck-title' }, format('title')),
              h('p', { className: 'md-deck-lead' }, format('deckTagline'))),
            h('section', { className: 'md-deck-caps md-rise', style: { '--i': 2 }, 'aria-label': format('deckCapHeading') },
              h('div', { className: 'md-deck-caps-head' },
                h('h2', { className: 'md-deck-caps-title' }, format('deckCapHeading'))),
              h('div', { className: 'md-deck-caps-row' },
                CAPS.map((item, index) => h('button', {
                  key: item.title,
                  type: 'button',
                  className: 'md-deck-cap',
                  'data-on': cap === index ? 'true' : 'false',
                  'aria-expanded': cap === index ? 'true' : 'false',
                  'aria-controls': 'md-deck-cap-panel',
                  onClick: () => setCap(current => current === index ? -1 : index),
                },
                  h('span', { className: 'md-deck-cap-no', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
                  h('span', { className: 'md-deck-cap-title' }, format(item.title))))),
              h('div', {
                id: 'md-deck-cap-panel',
                className: 'md-deck-cap-panel',
                'data-idle': cap < 0 ? 'true' : 'false',
                'aria-live': 'polite',
              },
                cap < 0
                  ? h('p', { className: 'md-deck-cap-idle' }, format('deckCapHint'))
                  : h('p', { className: 'md-deck-cap-detail', key: cap },
                    capCopy(format(CAPS[cap].text), at => turn(2, at)))))),
          empty
            ? h('div', { className: 'md-deck-home-empty' }, emptyCard)
            : h('div', { className: 'md-deck-home-side' },
              h('div', { className: 'md-deck-stack md-rise', style: { '--i': 3 } }, stack),
              h('div', { className: 'md-deck-ctl md-rise', style: { '--i': 4 } },
                h('button', {
                  type: 'button', className: 'md-deck-arrow', 'aria-label': format('deckLibraries'),
                  onClick: () => setCard(0),
                }, '←'),
                h('span', { className: 'md-deck-dots', 'aria-hidden': 'true' },
                  h('i', { className: card === 0 ? 'on' : undefined }),
                  h('i', { className: card === 1 ? 'on' : undefined })),
                h('button', {
                  type: 'button', className: 'md-deck-arrow', 'aria-label': format('deckAddTitle'),
                  onClick: () => setCard(1),
                }, '→')))),
        props.error === '' || props.error === undefined
          ? null
          : h(NoticeBar, { className: 'md-alert md-deck-error', role: 'alert', resetKey: props.error },
            h('span', { className: 'md-alert-text' }, props.error)),
        h('button', {
          type: 'button',
          className: 'md-deck-bar',
          'aria-label': `${format('deckHint')}：${format('deckFunctions')}`,
          onClick: event => {
            const hit = event.target !== null && typeof event.target.closest === 'function'
              ? event.target.closest('[data-tab]')
              : null
            turn(2, hit === null ? 'split' : hit.getAttribute('data-tab'))
          },
        },
          h('span', { className: 'md-deck-jumps' },
            TABS.map(item => h('span', {
              key: item.id,
              className: 'md-deck-jump',
              'data-tab': item.id,
            }, h('em', null, item.no), format(item.label)))),
          h('span', { className: 'md-deck-barright' },
            h('span', { className: 'md-deck-keys' }, format('deckKeysHint')),
            h('span', { className: 'md-deck-count' }, '01 / 02'),
            h('span', { className: 'md-deck-cue' }, format('deckFunctions'), h(Chevron, null)))))

      const panels = {
        split: h(React.Fragment, null,
          h('p', { className: 'md-panel-body' }, format('wholePdfCardHint')),
          h(SplitStart, {
            books: props.books, busy, importBusy: props.importBusy,
            onStart: props.onSplitBook, onImport: props.onImportPdf,
          }),
          h('p', { className: 'md-panel-label' }, format('splitToolTitle')),
          h('p', { className: 'md-panel-body' }, format('splitToolCardHint')),
          h('div', { className: 'md-panel-line' },
            h('span', null, `${format('splitWorkspace')}：${props.workspaceLabel !== '' ? props.workspaceLabel : format('workspaceNotChosen')}`),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: busy, onClick: props.onChooseWorkspace,
            }, props.workspaceLabel !== '' ? format('workspaceChange') : format('workspaceChoose'))),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-primary',
            disabled: busy, onClick: props.onSplit,
          }, busy ? format('libraryBusy') : format('splitToolStart'))),
        import: h(React.Fragment, null,
          h('p', { className: 'md-panel-body' }, format('importFilesHint')),
          h('div', { className: 'md-panel-acts' },
            h(KitButton, {
              type: 'button', className: 'md-btn', disabled: busy || props.importBusy,
              onClick: props.onImportPdf,
            }, format('wholePdfCardTitle')),
            h(KitButton, {
              type: 'button', className: 'md-btn', disabled: busy || props.importBusy,
              onClick: props.onImport,
            }, props.importBusy ? format('importBusy') : format('importStart')))),
        sample: h(React.Fragment, null,
          props.sample === null
            ? h('p', { className: 'md-panel-body' }, format('sampleLoading'))
            : props.sample.book === null || props.sample.book === undefined
              ? h('p', { className: 'md-panel-body' }, format('sampleEmpty'))
              : h(React.Fragment, null,
                h('p', { className: 'md-panel-strong' }, props.sample.book.title),
                h('p', { className: 'md-panel-body' },
                  format('sampleMeta', {
                    chapters: props.sample.book.chapters,
                    size: sizeText(props.sample.book.bytes),
                  })),
                h('p', { className: 'md-panel-body' }, format('sampleHint'))),
          h(KitButton, {
            type: 'button', className: 'md-btn',
            disabled: props.sampleBusy || busy || props.sample === null || props.sample.book == null,
            onClick: props.onLoadSample,
          }, props.sampleBusy ? format('sampleBusy') : format('sampleLoad'))),
        env: h(React.Fragment, null,
          h('p', { className: 'md-panel-body' },
            `${format('envPython')}：${props.envTools.python === true ? format('envOn') : format('envOff')} · ${format('envTex')}：${props.envTools.tex === true ? format('envOn') : format('envOff')}`),
          h(ToolkitRow, { state: toolkit, compact: true }),
          h(PipPackagesRow, { state: pipPackages, onInstallToolkit: toolkit.start }),
          h(EngineRow, { state: engine }),
          h('div', { className: 'md-panel-acts' },
            props.envTools.python === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: toolkit.busy === true || toolkit.installing === true,
              onClick: toolkit.start,
            }, format('envToolkitInstallSize', {
              size: toolkit.info !== null && typeof toolkit.info === 'object' && typeof toolkit.info.size === 'string' && toolkit.info.size !== ''
                ? toolkit.info.size : '63 MB',
            })),
            props.envTools.tex === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: () => {
                try { window.open(TEXLIVE_URL, '_blank', 'noopener') } catch { /* popup blocked */ }
              },
            }, `${format('envTex')}（${format('envTexSize')}）`),
            props.envTools.python === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              onClick: () => {
                try { window.open(PYTHON_URL, '_blank', 'noopener') } catch { /* popup blocked */ }
              },
            }, `${format('envPromptDownloadPython')}（${format('envPythonSize')}）`))),
        manual: h(React.Fragment, null,
          h('p', { className: 'md-panel-label' }, format('tipsTitle')),
          h('p', { className: 'md-panel-body' }, format('tipsLeftClick')),
          h('p', { className: 'md-panel-body' }, format('tipsRightClick')),
          h('p', { className: 'md-panel-body' }, format('tipsDelete')),
          h('p', { className: 'md-panel-label' }, format('manualStructureTitle')),
          h('pre', { className: 'md-panel-tree' }, format('manualTree', { root: props.libraryDir || '<库根>' })),
          h('p', { className: 'md-panel-label' }, format('manualNamingTitle')),
          h('ul', { className: 'md-panel-list' },
            h('li', null, format('manualNaming1')),
            h('li', null, format('manualNaming2')),
            h('li', null, format('manualNaming3'))),
          h('p', { className: 'md-panel-label' }, format('manualSourceTitle')),
          h('code', { className: 'md-panel-path' }, props.libraryDir)),
      }

      const currentTab = TABS.find(item => item.id === tab) ?? TABS[0]
      const pageTwo = h('section', {
        key: 'p2',
        className: 'md-deck-page md-deck-page-two',
        'data-active': page === 2 ? 'true' : 'false',
        inert: page === 2 ? undefined : '',
        'aria-label': format('deckFunctions'),
      },
        h('div', { className: 'md-deck-top md-rise', style: { '--i': 0 } },
          h('span', { className: 'md-deck-meta' },
            h('span', { className: 'md-deck-meta-name' }, format('deckFunctions')),
            h('span', { className: 'md-deck-meta-no' }, '02 / 02'))),
        h('header', { className: 'md-deck-head md-rise', style: { '--i': 1 } },
          h('p', { className: 'md-deck-kicker' }, format('homeToolsHint')),
          h('h1', { className: 'md-deck-title md-deck-title-small' }, format('deckFunctions')),
          h('p', { className: 'md-deck-lead' }, format('heroLead'))),
        h('div', { className: 'md-deck-cols md-rise', style: { '--i': 2 } },
          h('div', { className: 'md-fan' },
            TABS.map(item => h('button', {
              key: item.id,
              type: 'button',
              className: 'md-blade',
              'data-on': item.id === tab ? 'true' : 'false',
            'aria-pressed': item.id === tab ? 'true' : 'false',
            onClick: () => setTab(item.id),
            },
              h('span', { className: 'md-blade-no' }, item.no),
              h('span', { className: 'md-blade-name' }, format(item.label))))),
          h('div', { className: 'md-panel', key: tab },
            h('p', { className: 'md-panel-idx' }, `${currentTab.no} — ${format(currentTab.label)}`),
            h('h2', { className: 'md-panel-title' }, format(currentTab.label)),
            panels[tab] ?? null,
            h('span', { className: 'md-panel-ghost', 'aria-hidden': 'true' }, currentTab.no))),
        h('button', {
          type: 'button', className: 'md-deck-bar', onClick: () => turn(1),
          'aria-label': format('deckBack'),
        },
          h('span', { className: 'md-deck-jumps' },
            h('span', { className: 'md-deck-jump' }, h(Chevron, { up: true }), format('deckBack'))),
          h('span', { className: 'md-deck-barright' },
            h('span', { className: 'md-deck-keys' }, format('deckKeysHint')),
            h('span', { className: 'md-deck-count' }, '02 / 02'))))

      return h('div', {
        className: 'md-deck',
        ref: deckRef,
        'data-page': String(page),
        'data-empty': empty ? 'true' : 'false',
      },
        h(DeckBlueprint),
        h(PixelWhale),
        h('div', { className: 'md-deck-track' }, pageOne, pageTwo))
    }

export {
  LibrariesDeck,
  TABS,
}
