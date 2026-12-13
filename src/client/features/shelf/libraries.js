/**
 * The library home: pick a library, create one, see its health (engine, pip,
 * toolkit, Python/TeX availability) and the first-run guidance.
 *
 * This is the page shown before any shelf is open; the shelf itself lives in
 * `shelf.js`.
 * @module dsh-pdf-workbench/client/features/shelf/libraries
 */

import React from 'react'
import { EngineRow, PipPackagesRow, ToolkitRow, useEngineStatus, usePipPackages, useToolkitStatus } from '../env/env.js'
import { KitButton, KitInput, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { PYTHON_URL, TEXLIVE_URL } from '../../shared/links.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { trace } from '../../shared/trace.js'
import { SplitStart } from '../split/start.js'

    /**
     * Present a byte count for the sample book line.
     * @param {number} bytes - the size.
     * @returns {string} a short human-readable size.
     */
    function formatBytes(bytes) {
      const value = Number(bytes)
      if (!Number.isFinite(value) || value <= 0) return '0 KB'
      if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
      return `${Math.max(1, Math.round(value / 1024))} KB`
    }

    /**
     * The library page: choose/add/switch libraries, read the format manual, and
     * start a split conversation with the toolkit already in the library.
     * @param {{ libraries: object[], activeId: string, busy: boolean, error: string, libraryDir: string, sample: object | null, sampleBusy: boolean, onUse: Function, onRemove: Function, onAdd: Function, onPick: Function, onSplit: Function, onSplitNew: Function, onLoadSample: Function }} props - libraries and handlers.
     * @returns {import('react').ReactElement} the page.
     */
    /**
     * The pixel whale in the library hero. A few blocky cells are enough to read
     * as the DeepSeek whale; it drifts slowly and never takes pointer events.
     * @returns {import('react').ReactElement} the background whale.
     */
    function PixelWhale() {
      const cells = [
        [4, 8, 2, 3], [6, 7, 3, 5], [9, 6, 9, 6], [18, 6, 4, 5], [22, 7, 2, 4],
        [24, 8, 2, 2], [26, 5, 2, 5], [28, 3, 2, 4], [28, 12, 2, 3],
        [6, 4, 1, 2], [5, 2, 1, 2], [7, 3, 1, 1],
        [12, 12, 4, 1], [14, 13, 2, 1],
        [2, 14, 1, 1], [9, 15, 1, 1], [20, 15, 1, 1], [27, 15, 1, 1],
      ]
      return h('svg', {
        className: 'md-hero-whale',
        viewBox: '0 0 32 18',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('g', { fill: 'currentColor' },
          cells.map((cell, index) => h('rect', {
            key: index,
            x: cell[0],
            y: cell[1],
            width: cell[2] ?? 1,
            height: cell[3] ?? 1,
          }))))
    }

    function LibrariesPage(props) {
      const envTools = props.envTools ?? { python: false, tex: false }
      // Same shared installers as Settings → 环境, with their own poll each.
      const engine = useEngineStatus()
      const toolkit = useToolkitStatus(props.onToolkitReady)
      const pipPackages = usePipPackages(props.onToolkitReady)
      const [dir, setDir] = useState('')
      const [name, setName] = useState('')
      const [confirmId, setConfirmId] = useState('')
      const [showLocalPath, setShowLocalPath] = useState(false)
      const clickTimer = useRef(null)
      const busy = props.busy
      // An empty label is the only "no workspace" signal the page gets; the card
      // says why and offers the picker instead of greying the split button out.
      const workspaceChosen = props.workspaceLabel !== ''
      const sectionRef = useRef(null)
      const addRef = useRef(null)
      const manualRef = useRef(null)
      const [stuck, setStuck] = useState(false)
      const [manualOpen, setManualOpen] = useState(false)
      useEffect(() => {
        const section = sectionRef.current
        const scroller = section === null ? null : section.closest('.md-body')
        if (scroller === null) return undefined
        const onScroll = () => setStuck(scroller.scrollTop > 140)
        scroller.addEventListener('scroll', onScroll, { passive: true })
        onScroll()
        return () => scroller.removeEventListener('scroll', onScroll)
      }, [])
      const scrollToAdd = () => {
        setManualOpen(false)
        addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      const scrollToManual = () => {
        setManualOpen(true)
        window.setTimeout(() => manualRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30)
      }
      // A single click switches the library; a double click enters its shelf. The
      // switch waits briefly so the second click can cancel it instead of racing it.
      const scheduleSwitch = id => {
        trace('row click', id)
        if (clickTimer.current !== null) window.clearTimeout(clickTimer.current)
        clickTimer.current = window.setTimeout(() => {
          clickTimer.current = null
          props.onUse(id, { enter: false })
        }, 220)
      }
      const enterNow = id => {
        trace('row dblclick', id)
        if (clickTimer.current !== null) {
          window.clearTimeout(clickTimer.current)
          clickTimer.current = null
        }
        props.onUse(id, { enter: true })
      }
      useEffect(() => () => {
        if (clickTimer.current !== null) window.clearTimeout(clickTimer.current)
      }, [])
      return h('section', { className: 'md-libraries md-home', ref: sectionRef, 'aria-label': format('librariesTitle') },
        h(PixelWhale),
        h('div', { className: `md-home-toolbar${stuck ? ' is-stuck' : ''}` },
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-primary', disabled: busy,
            onClick: scrollToAdd,
          }, format('libraryAddTitle')),
          h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: scrollToManual }, format('manualTitle')),
          h('span', { className: 'md-home-toolbar-count' }, format('heroMeta', { n: props.libraries.length }))
        ),
        h('header', { className: 'md-hero' },
          h('p', { className: 'md-hero-eyebrow' }, format('heroEyebrow')),
          h('h1', { className: 'md-hero-title' }, format('heroTitle')),
          h('p', { className: 'md-hero-lead' }, format('heroLead')),
          h('div', { className: 'md-hero-actions' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-primary', disabled: busy,
              onClick: scrollToAdd,
            }, format('libraryAddTitle')),
            props.libraries.length === 0
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-btn',
                disabled: props.sampleBusy || busy || props.sample?.book == null,
                onClick: props.onLoadSample,
              }, props.sampleBusy ? format('sampleBusy') : format('sampleLoad')),
            h(KitButton, { type: 'button', className: 'md-btn md-btn-ghost', onClick: scrollToManual }, format('manualTitle'))
          ),
          stuck
            ? null
            : h('p', { className: 'md-hero-meta' }, props.libraries.length === 0
              ? format('heroEmpty')
              : format('heroMeta', { n: props.libraries.length }))
        ),
        h('div', { className: 'md-shelf-head' },
          h('h2', { className: 'md-heading' }, format('librariesTitle')),
          h('p', { className: 'md-shelf-sub' }, format('librariesHint'))
        ),
        props.libraries.length === 0
          ? null
          : h('ul', { className: 'md-library-list' },
            props.libraries.map(item => h('li', {
              key: item.id,
              className: item.id === props.activeId ? 'md-library md-library-active' : 'md-library',
              onClick: () => {
                if (item.id !== props.activeId) scheduleSwitch(item.id)
              },
              onDoubleClick: () => enterNow(item.id),
            },
              h('div', { className: 'md-library-head' },
                h('span', { className: 'md-library-name' }, item.name),
                item.id === props.activeId ? h('span', { className: 'md-badge' }, format('libraryActive')) : null
              ),
              h('code', { className: 'md-path' }, item.libraryDir),
              h('div', { className: 'md-library-actions' },
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: busy,
                  onClick: () => enterNow(item.id),
                }, format('libraryEnter')),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-icon-btn',
                  disabled: busy,
                  title: format('libraryFolder'),
                  'aria-label': format('libraryFolder'),
                  onClick: () => { if (typeof props.onReveal === 'function') props.onReveal(item.id) },
                }, '📂'),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-icon-btn',
                  disabled: busy,
                  title: format('libraryRemove'),
                  'aria-label': format('libraryRemove'),
                  onClick: () => {
                    if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                      && !window.confirm(format('libraryRemoveConfirm'))) return
                    props.onRemove(item.id)
                  },
                }, '🗑')
              )
            ))
          ),
        h('div', { className: 'md-library-add', ref: addRef },
          h('div', { className: 'md-add-head' },
            h('h3', { className: 'md-subheading' }, format('libraryAddTitle')),
            h('p', { className: 'md-shelf-sub' }, format('libraryAddHint'))
          ),
          h('div', { className: 'md-add-row' },
            h(KitInput, {
              className: 'md-input md-add-path', value: dir, disabled: busy,
              placeholder: format('addPathPlaceholder'),
              'aria-label': format('libraryPath'),
              onChange: value => setDir(value),
            }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small', disabled: busy,
              onClick: () => {
                void props.onPick().then(picked => {
                  if (typeof picked === 'string' && picked !== '') {
                    setDir(picked)
                    if (name.trim() === '') {
                      const base = picked.split(/[\\/]/).filter(Boolean).pop()
                      if (base !== undefined) setName(base)
                    }
                  }
                })
              },
            }, format('libraryPick')),
            h(KitInput, {
              className: 'md-input md-add-name', value: name, disabled: busy,
              placeholder: format('addNamePlaceholder'),
              'aria-label': format('libraryName'),
              onChange: value => setName(value),
            }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-primary md-add-submit',
              disabled: busy || dir.trim() === '',
              onClick: () => props.onAdd(dir, name),
            }, format('libraryAdd'))
          )
        ),
        props.error === '' ? null : h(NoticeBar, { className: 'md-alert', role: 'alert', resetKey: props.error },
          h('span', { className: 'md-alert-text' }, props.error)
        ),
        h('details', {
          className: 'md-details md-manual', ref: manualRef, open: manualOpen,
          onToggle: event => setManualOpen(event.currentTarget.open),
          style: { order: 7 },
        },
          h('summary', { className: 'md-manual-summary' },
            h('span', { className: 'md-manual-summary-main' },
              h('span', { className: 'md-manual-title' }, format('manualTitle')),
              h('span', { className: 'md-manual-sub' }, format('manualSummary'))
            ),
            h('span', { className: 'md-manual-chevron', 'aria-hidden': true }, '⌄')
          ),
          h('div', { className: 'md-manual-body' },
            h('p', { className: 'md-manual-lead' }, format('manualLead')),
            h('ol', { className: 'md-manual-steps' },
              h('li', null, format('manualStep1')),
              h('li', null, format('manualStep2')),
              h('li', null, format('manualStep3'))
            ),
            h('section', { className: 'md-manual-block' },
              h('h4', { className: 'md-manual-heading' }, format('manualStructureTitle')),
              h('pre', { className: 'md-manual-tree' }, format('manualTree', { root: props.libraryDir || '<库根>' }))
            ),
            h('section', { className: 'md-manual-block' },
              h('h4', { className: 'md-manual-heading' }, format('manualNamingTitle')),
              h('ul', { className: 'md-manual-list' },
                h('li', null, format('manualNaming1')),
                h('li', null, format('manualNaming2')),
                h('li', null, format('manualNaming3')),
                h('li', null, format('splitStaysWhole')),
                h('li', null, format('manualSessionLine'))
              )
            ),
            h('section', { className: 'md-manual-block' },
              h('h4', { className: 'md-manual-heading' }, format('manualEnvTitle')),
              h('p', { className: 'md-manual-text' }, format('manualEnvLead')),
              h('p', { className: 'md-manual-text' }, `${format('envTitle')}：${props.canRender ? format('envReady') : format('envMissing')}`),
              h('div', { className: 'md-manual-actions' },
                props.canRender ? null : h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  onClick: () => {
                    try {
                      window.open('https://tug.org/texlive/acquire.html', '_blank', 'noopener')
                    } catch {
                      // popup blocked
                    }
                  },
                }, format('envDownload')),
                h('span', { className: 'md-manual-text' }, format('envHint'))
              ),
              h('details', { className: 'md-manual-sub' },
                h('summary', { className: 'md-manual-sub-summary' }, format('aiPromptTitle')),
                h('p', { className: 'md-manual-text' }, format('aiPromptHint')),
                h('code', { className: 'md-manual-code' }, format('aiPromptText')),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  onClick: props.onCopyPrompt,
                }, format('aiPromptCopy'))
              )
            ),
            h('section', { className: 'md-manual-block' },
              h('h4', { className: 'md-manual-heading' }, format('manualSourceTitle')),
              h('div', { className: 'md-manual-path' },
                h('span', { className: 'md-manual-label' }, format('libraryPath')),
                h('code', { className: 'md-path' }, props.libraryDir)
              ),
              h('p', { className: 'md-manual-text' }, format('manualSourceHint'))
            )
          )
        ),
        h('div', { className: 'md-home-tools-head' },
          h('h2', { className: 'md-heading' }, format('homeTools')),
          h('p', { className: 'md-shelf-sub' }, format('homeToolsHint'))
        ),
        h('div', { className: 'md-library-toolcell' },
        h('div', {
          className: 'md-library-toolscroll',
          onScroll: event => {
            const node = event.currentTarget
            node.classList.add('md-scrolling')
            window.clearTimeout(node.__mdScrollTimer)
            node.__mdScrollTimer = window.setTimeout(() => node.classList.remove('md-scrolling'), 350)
          },
        },
        h('h3', { className: 'md-subheading' }, format('toolbarTitle')),
        props.libraries.length === 0
          ? null
          : h('div', { className: 'md-library-samples md-tool-card' },
            h('h3', { className: 'md-subheading' }, format('sampleTitle')),
            props.sample === null
              ? h('p', { className: 'md-shelf-sub' }, format('sampleLoading'))
              : props.sample.book === null || props.sample.book === undefined
                ? h('p', { className: 'md-shelf-sub' }, format('sampleEmpty'))
                : h(React.Fragment, null,
                  h('p', { className: 'md-shelf-sub' },
                    `${props.sample.book.title} · ${format('sampleMeta', {
                      chapters: props.sample.book.chapters,
                      size: formatBytes(props.sample.book.bytes),
                    })}`),
                  h('p', { className: 'md-shelf-sub' }, format('sampleHint')),
                  h(KitButton, {
                    type: 'button', className: 'md-btn',
                    disabled: props.sampleBusy || props.busy,
                    onClick: props.onLoadSample,
                  }, props.sampleBusy ? format('sampleBusy') : format('sampleLoad'))
                )
          ),
        h('div', { className: 'md-tool-card' },
          h('h3', { className: 'md-subheading' }, format('wholePdfCardTitle')),
          h('p', { className: 'md-shelf-sub' }, format('wholePdfCardHint')),
          h(SplitStart, {
            books: props.books,
            busy,
            importBusy: props.importBusy,
            onStart: props.onSplitBook,
            onImport: props.onImportPdf,
          })
        ),
        h('div', { className: 'md-tool-card' },
          h('h3', { className: 'md-subheading' }, format('splitToolTitle')),
          h('p', { className: 'md-shelf-sub' }, format('splitToolCardHint')),
          h('p', { className: 'md-shelf-sub' }, format('splitStaysWhole')),
          h('div', { className: workspaceChosen ? 'md-workspace-line' : 'md-workspace-line md-workspace-missing' },
            h('span', { className: 'md-workspace-name' },
              `${format('splitWorkspace')}：${workspaceChosen ? props.workspaceLabel : format('workspaceNotChosen')}`),
            // The picker sits next to the label it changes: "更改" alone never said
            // what it changed, and an undiscovered workspace left the card dead.
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-workspace-button',
              disabled: busy,
              onClick: props.onChooseWorkspace,
            }, workspaceChosen ? format('workspaceChange') : format('workspaceChoose')),
            workspaceChosen ? null : h('span', { className: 'md-workspace-hint' }, format('workspaceMissingHint'))
          ),
          h('div', { className: 'md-library-tools' },
            // 拆分会话是一次性的：一个入口就够，不再区分「打开上一条 / 新建」。
            // 没有工作区时不再禁用：点开的就是工作区选择器，取消后再给一句提示。
            h(KitButton, {
              type: 'button', className: 'md-btn',
              disabled: busy,
              onClick: props.onSplit,
            }, busy ? format('libraryBusy') : format('splitToolStart'))
          )
        ),
        h('div', { className: 'md-tool-card' },
          h('h3', { className: 'md-subheading' }, format('importToolTitle')),
          h('p', { className: 'md-shelf-sub' }, format('importFilesHint')),
          h(KitButton, {
            type: 'button', className: 'md-btn', disabled: busy || props.importBusy,
            onClick: props.onImport,
          }, props.importBusy ? format('importBusy') : format('importStart'))
        ),
        h('div', { className: 'md-tool-card', id: 'md-env-card' },
          h('h3', { className: 'md-subheading' }, format('envTitle')),
          h('p', { className: 'md-shelf-sub' }, `${format('envPython')}：${envTools.python ? format('envOn') : format('envOff')} · ${format('envTex')}：${envTools.tex ? format('envOn') : format('envOff')}`),
          // Everything that has to be installed, with its channel, on the page a
          // new user lands on: the one-click toolkit, the manual pip packages,
          // and the typesetter.
          h(ToolkitRow, { state: toolkit, compact: true }),
          h(PipPackagesRow, { state: pipPackages, onInstallToolkit: toolkit.start }),
          h(EngineRow, { state: engine }),
          h('div', { className: 'md-library-tools' },
            // No Python means no interpreter at all: the toolkit is the one
            // action that fixes it here, not a python.org download.
            envTools.python ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: toolkit.busy === true || toolkit.installing === true,
              onClick: toolkit.start,
            }, format('envToolkitInstallSize', {
              size: toolkit.info !== null && typeof toolkit.info === 'object' && typeof toolkit.info.size === 'string' && toolkit.info.size !== ''
                ? toolkit.info.size
                : '63 MB',
            })),
            envTools.python ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              onClick: () => {
                try {
                  window.open(PYTHON_URL, '_blank', 'noopener')
                } catch {
                  // popup blocked
                }
              },
            }, `${format('envPromptDownloadPython')}（${format('envPythonSize')}）`),
            envTools.tex ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: () => {
                try {
                  window.open(TEXLIVE_URL, '_blank', 'noopener')
                } catch {
                  // popup blocked
                }
              },
            }, `${format('envTex')}（${format('envTexSize')}）`)
          )
        )
        )
        )
      )
    }

export {
  LibrariesPage,
  PixelWhale,
}
