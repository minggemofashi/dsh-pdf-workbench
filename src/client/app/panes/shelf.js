/**
 * The shelf page: the workbench header, the libraries home, the shelf grid and
 * the right-column preview on narrow screens.
 * @module dsh-pdf-workbench/client/app/panes/shelf
 */

import React from 'react'
import { Diagnostics } from '../../features/env/diagnostics.js'
import { LibrariesPage } from '../../features/shelf/libraries.js'
import { PreviewPane } from '../../features/artifacts/artifacts.js'
import { Shelf } from '../../features/shelf/shelf.js'
import { KitButton, NoticeBar } from '../../shared/kit.js'
import { TransientHint } from '../../features/shell/chrome.js'
import { format } from '../../shared/locale.js'
import { h } from '../../shared/react.js'

    /**
     * Render the shelf half of the page.
     *
     * @param {object} paneProps - the page's state, setters and verbs.
     * @returns {import('react').ReactElement} the shelf node.
     */
    export function ShelfPane(paneProps) {
      const {
        backToLibraries,
        backToShelf,
        blockingError,
        body,
        bodyRef,
        book,
        books,
        busy,
        cancelImport,
        catalog,
        closePreview,
        covered,
        crumbChain,
        goShelf,
        group,
        importBusy,
        inlineError,
        librariesView,
        libraryName,
        mathMode,
        narrow,
        notice,
        onDropFiles,
        openGroup,
        partialFiles,
        preview,
        previewBody,
        previewPane,
        reload,
        retryPreview,
        sessionIndex,
        setSettingsOpen,
        settingsOpen,
        shelfAddPdfOn,
        showNotice,
        toggleShelfAddPdf,
        work,
      } = paneProps

      // Drag-and-drop import: dropping files anywhere on the shelf or the
      // libraries page runs the same pipeline as the picker. A folder is refused
      // (the browser does not hand over its files, and the Host import expects
      // files). The highlight is a DOM attribute, not state: the pane holds no
      // hooks of its own (it is also the render probe's hook-free surface).
      const fileDrag = event => {
        const types = event.dataTransfer === null || event.dataTransfer === undefined
          ? []
          : Array.from(event.dataTransfer.types ?? [])
        return types.includes('Files')
      }
      const onDragEnter = event => {
        if (!fileDrag(event)) return
        event.preventDefault()
        const node = event.currentTarget
        node.__pdfDropDepth = (node.__pdfDropDepth ?? 0) + 1
        node.setAttribute('data-drop', 'true')
      }
      const onDragOver = event => {
        if (!fileDrag(event)) return
        event.preventDefault()
        if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'copy'
      }
      const onDragLeave = event => {
        if (!fileDrag(event)) return
        const node = event.currentTarget
        node.__pdfDropDepth = Math.max(0, (node.__pdfDropDepth ?? 1) - 1)
        if (node.__pdfDropDepth === 0) node.removeAttribute('data-drop')
      }
      const onDrop = event => {
        if (!fileDrag(event)) return
        event.preventDefault()
        event.currentTarget.removeAttribute('data-drop')
        event.currentTarget.__pdfDropDepth = 0
        const transfer = event.dataTransfer
        const items = transfer === null || transfer === undefined ? [] : Array.from(transfer.items ?? [])
        const entries = items.map(item => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
        if (entries.some(entry => entry !== null && entry.isDirectory === true)) {
          showNotice(format('importFolderRejected'))
          return
        }
        const files = transfer === null || transfer === undefined ? [] : Array.from(transfer.files ?? [])
        if (files.length === 0) {
          showNotice(format('importFolderRejected'))
          return
        }
        void onDropFiles(files)
      }

      return h(React.Fragment, null,
        h('div', {
          className: 'md-inner',
          onDragEnter,
          onDragOver,
          onDragLeave,
          onDrop,
        },
          h('div', { className: 'md-drop-hint', 'aria-hidden': true }, format('importDropHint')),
          h('header', { className: 'md-head', inert: covered ? '' : undefined },
            h('div', {
              className: 'md-head-titles',
              title: format('librariesTitleHint'),
              onDoubleClick: () => backToLibraries(),
            },
              h('h1', { className: 'md-title' }, format('title')),
              h('p', { className: 'md-subtitle' }, format('subtitle')),
              h('span', {
                className: 'md-mode-pill',
                'data-mode': mathMode ? 'math' : 'general',
                title: format('workflowHint'),
              }, format(mathMode ? 'modePillMath' : 'modePillGeneral'))
            ),
            h('div', { className: 'md-head-actions' },
              book === null ? null : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-ghost', onClick: backToShelf,
              }, `‹ ${format('back')}`),
              h('div', { className: 'md-settings' },
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-ghost',
                  'aria-haspopup': 'dialog', 'aria-expanded': settingsOpen ? 'true' : 'false',
                  onClick: () => setSettingsOpen(value => !value),
                }, format('settings'))
              ),
              h(KitButton, {
                type: 'button', className: 'md-btn', disabled: busy,
                onClick: reload,
              }, busy ? format('refreshing') : format('refresh')),
              importBusy === true
                ? h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                  title: format('importCancelHint'),
                  onClick: cancelImport,
                }, format('importCancel'))
                : null
            )
          ),
          h('nav', { className: 'md-crumbs', 'aria-label': format('crumbsLabel'), inert: covered ? '' : undefined },
            h(KitButton, {
              type: 'button',
              className: librariesView ? 'md-crumb-current' : 'md-crumb',
              disabled: librariesView,
              onClick: backToLibraries,
            }, format('libraries')),
            librariesView ? null : h('span', { className: 'md-crumb-sep', 'aria-hidden': true }, '/'),
            librariesView
              ? null
              : book === null && crumbChain.length === 0
                ? h('span', { className: 'md-crumb-current', 'aria-current': 'page' }, libraryName)
                : h(KitButton, {
                  type: 'button', className: 'md-crumb',
                  onClick: goShelf,
                }, libraryName),
            // Every shelf above the open one is a way back; the open shelf is
            // the current crumb (or a link while a book page is open).
            librariesView ? null : crumbChain.map((item, index) => {
              const last = index === crumbChain.length - 1
              const here = last && book === null
              return h(React.Fragment, { key: `crumb-${item.id}` },
                h('span', { className: 'md-crumb-sep', 'aria-hidden': true }, '/'),
                here
                  ? h('span', { className: 'md-crumb-current', 'aria-current': 'page' }, item.name)
                  : h(KitButton, {
                    type: 'button', className: 'md-crumb md-crumb-ancestor',
                    title: item.name,
                    onClick: () => openGroup(item.id),
                  }, item.name))
            }),
            book === null || librariesView ? null : h('span', { className: 'md-crumb-sep', 'aria-hidden': true }, '/'),
            book === null || librariesView ? null : h('span', { className: 'md-crumb-current', 'aria-current': 'page' }, book.title),
            // Inside one custom shelf: the add-PDF card's own switch, remembered
            // per shelf. The main shelf always offers the card.
            book === null && group !== null && group !== 'hidden'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-crumbs-toggle',
                'aria-pressed': shelfAddPdfOn ? 'true' : 'false',
                title: shelfAddPdfOn ? format('shelfAddPdfOnHint') : format('shelfAddPdfOffHint'),
                onClick: toggleShelfAddPdf,
              }, `${format('shelfAddPdf')}${shelfAddPdfOn ? format('shelfAddPdfOn') : format('shelfAddPdfOff')}`)
              : null
          ),
          inlineError === '' ? null : h(NoticeBar, {
            className: 'md-alert', role: 'alert', inert: covered ? '' : undefined, resetKey: inlineError,
          },
            h('span', { className: 'md-alert-text' }, inlineError),
            h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: reload }, format('retry'))
          ),
          notice === '' ? null : h(NoticeBar, {
            className: 'md-notice', role: 'status', inert: covered ? '' : undefined, resetKey: notice,
          }, h('span', { className: 'md-notice-text' }, notice)),
          catalog === null || blockingError !== '' || partialFiles === 0
            ? null
            : h(TransientHint, {
              text: format('partialHint', { files: partialFiles }),
              inert: covered ? '' : undefined,
            }),
          h('div', { className: 'md-content' },
            h('div', {
              className: 'md-body',
              ref: bodyRef,
              inert: covered ? '' : undefined,
              onScroll: event => {
                const node = event.currentTarget
                node.classList.add('md-scrolling')
                window.clearTimeout(node.__mdScrollbarTimer)
                node.__mdScrollbarTimer = window.setTimeout(() => node.classList.remove('md-scrolling'), 420)
              },
            },
              body,
              work === null || (work.view !== 'shelf' && work.view !== 'book') ? null : h('details', { className: 'md-details md-tips' },
                h('summary', { className: 'md-details-summary' }, format('tipsTitle')),
                h('div', { className: 'md-tips-line' }, format('tipsLeftClick')),
                h('div', { className: 'md-tips-line' }, format('tipsRightClick')),
                h('div', { className: 'md-tips-line' }, format('tipsDelete')),
                h('div', { className: 'md-tips-line' }, format('tipsCopyright'))
              ),
              catalog === null || blockingError !== '' || work === null || work.view === 'libraries' ? null : h('details', { className: 'md-details', style: { order: 4 } },
                h('summary', { className: 'md-details-summary' }, format('diagnosticsTitle')),
                h(Diagnostics, { catalog, books, unresolved: sessionIndex.unresolved })
              )
            ),
            preview === null
              ? null
              : h(PreviewPane, {
                preview,
                paneRef: previewPane,
                bodyRef: previewBody,
                onClose: closePreview,
                onRetry: retryPreview,
              }),
            preview !== null && narrow
              ? h('div', { className: 'md-preview-backdrop', 'aria-hidden': true, onClick: closePreview })
              : null
          )
        ),
      )
    }
