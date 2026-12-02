/**
 * Chapter artifacts: the list of files a chapter produced, and the preview
 * pane that reads one text file without leaving the workbench.
 *
 * Both are read-only: the Host owns the files, `chapterPdfUrl`-style routes
 * serve them, and the preview truncates at `MAX_PREVIEW_LINES` so a huge
 * Markdown file cannot freeze the panel.
 * @module dsh-pdf-workbench/client/features/artifacts/artifacts
 */

import React from 'react'
import { formatSize, formatDate } from '../../shared/format.js'
import { KitButton, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { MODES } from '../../shared/session-modes.js'
import { usePaperInvert } from '../../shared/paper.js'
import { h, useState } from '../../shared/react.js'

    /** Lines the preview renders before it says the view is cut. */
    const MAX_PREVIEW_LINES = 4000

    /**
     * The badge a produced file's row shows.
     * @param {object} artifact - `{ name, kind }`.
     * @returns {string} `MD`, `PDF`, … or `FILE`.
     */
    function artifactBadge(artifact) {
      const match = /\.([^.\\/]+)$/.exec(String(artifact.name))
      if (match === null) return 'FILE'
      const extension = match[1].toUpperCase()
      return extension.length > 4 ? extension.slice(0, 4) : extension
    }

    /**
     * The produced files a chapter's sessions wrote, listed under its sessions.
     * @param {{ bookId: string, bookTitle: string, code: string, state: object | undefined, counts: object | undefined, onOpen: Function, onRetry: Function, onReload: Function, onCopyPath: Function, onReveal?: Function, registerRef: Function }} props - book and chapter, the chapter's listing state and counts, open/retry/reveal handlers, row focus refs.
     * @returns {import('react').ReactElement} the block.
     */
    function ChapterArtifacts(props) {
      const state = props.state
      const phase = state === undefined ? 'loading' : state.phase
      const items = state !== undefined && Array.isArray(state.items) ? state.items : []
      const truncated = state !== undefined && state.truncated === true
      // Long chapters get a lot of products; collapse long lists by default.
      const [collapsed, setCollapsed] = useState(true)
      const [openArtifacts, setOpenArtifacts] = useState(() => new Set())
      const rowKey = item => `${props.bookId}|${props.code}|${item.name}`
      const artifactStem = item => String(item.name).replace(/\.(md|pdf)$/i, '')
      const row = (item, index) => {
        const groups = item.kind === 'pdf' && props.sessionIndex !== undefined && props.sessionIndex.byArtifact !== undefined
          ? props.sessionIndex.byArtifact.get(`${props.bookId}|${props.code}|${artifactStem(item)}`)
          : undefined
        return h('li', {
          key: `${index}:${item.name}`,
          className: String(item.name).includes('__') ? 'md-artifact-item md-artifact-child' : 'md-artifact-item',
        },
          h(KitButton, {
            type: 'button',
            className: 'md-file',
          onContextMenu: event => {
            if (/\.md$/i.test(item.name)) {
              event.preventDefault()
              if (props.canRender === true) props.onRender(item, props.code)
              else if (typeof props.onEnvRequired === 'function') props.onEnvRequired('render')
              return
            }
            if (item.kind === 'pdf') {
              event.preventDefault()
              props.onTrashArtifact(item, props.code)
            }
          },
          'data-kind': item.kind,
          title: [
            item.name,
            formatSize(item.size),
            formatDate(item.mtime),
            item.kind === 'pdf' ? format('openPdf') : item.kind === 'text' ? '' : format('previewUnsupported'),
          ].filter(Boolean).join(' · '),
          'aria-label': `${item.name}（${artifactBadge(item)}）`,
          ref: node => props.registerRef(rowKey(item), node),
          onClick: () => props.onOpen(item),
        },
          h('span', { className: 'md-file-kind', 'aria-hidden': true }, artifactBadge(item)),
          h('span', { className: 'md-file-name' }, item.name),
          h('span', { className: 'md-file-meta', 'aria-hidden': true },
            [formatSize(item.size), formatDate(item.mtime)].filter(Boolean).join(' · ')),
          typeof props.onReveal === 'function'
            ? h('span', {
              className: 'md-file-action', role: 'button', tabIndex: 0,
              title: format('revealHint'),
              onClick: event => {
                event.stopPropagation()
                props.onReveal(item, props.code)
              },
              onKeyDown: event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                props.onReveal(item, props.code)
              },
            }, format('revealAction'))
            : null,
          /\.md$/i.test(item.name)
            ? h('span', {
              className: 'md-file-action', role: 'button', tabIndex: 0,
              title: format('renderActionHint'),
              onClick: event => {
                event.stopPropagation()
                if (props.canRender === true) props.onRender(item, props.code)
                else if (typeof props.onEnvRequired === 'function') props.onEnvRequired('render')
              },
              onKeyDown: event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                if (props.canRender === true) props.onRender(item, props.code)
                else if (typeof props.onEnvRequired === 'function') props.onEnvRequired('render')
              },
            }, format('renderAction'))
            : null
          ),
          /\.md$/i.test(item.name) && typeof props.onPrint === 'function'
            ? h('span', {
              className: 'md-file-action', role: 'button', tabIndex: 0,
              title: format('printHint'),
              onClick: event => {
                event.stopPropagation()
                props.onPrint(item, props.code)
              },
              onKeyDown: event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                props.onPrint(item, props.code)
              },
            }, format('printAction'))
            : null,
          (item.kind === 'pdf' || props.allowNonPdfDelete === true || /_export\.annots\.json$/i.test(String(item.name ?? '')))
            ? h('span', {
              className: 'md-file-action', role: 'button', tabIndex: 0,
              title: format('trashFileHint'),
              onClick: event => {
                event.stopPropagation()
                props.onTrashArtifact(item, props.code)
              },
            }, format('trashAction'))
            : null,
          props.mathMode === true ? h('div', { className: 'md-artifact-modes' },
            // A guide is chapter-level, not file-level: it has no row here.
            MODES.filter(mode => mode !== 'guide').map(mode => h(React.Fragment, { key: mode },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-ghost md-artifact-mode',
                onClick: event => {
                  event.stopPropagation()
                  const rows = groups === undefined ? [] : (Array.isArray(groups[mode]) ? groups[mode] : [])
                  if (rows.length > 0) {
                    props.onOpenSession(rows[0])
                    return
                  }
                  props.onArtifactSession(props.chapter, item, mode, 0)
                },
              }, format(`mode.${mode}`)),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-ghost md-artifact-mode',
                title: format('forceNewHint'),
                onClick: event => {
                  event.stopPropagation()
                  props.onArtifactSession(props.chapter, item, mode, 0)
                },
              }, `+ ${format('forceNew')}`)
            ))
          ) : null,
          props.mathMode === true && groups !== undefined
            ? h(React.Fragment, null,
              h(KitButton, {
                type: 'button', className: 'md-artifact-session-toggle',
                onClick: event => {
                  event.stopPropagation()
                  setOpenArtifacts(previous => {
                    const next = new Set(previous)
                    if (next.has(item.name)) next.delete(item.name)
                    else next.add(item.name)
                    return next
                  })
                },
              }, `${format('sessionsTitle')} ${MODES.reduce((sum, mode) => sum + (Array.isArray(groups[mode]) ? groups[mode].length : 0), 0)} · ${openArtifacts.has(item.name) ? format('artifactsCollapse') : format('artifactsExpand')}`),
              openArtifacts.has(item.name)
                ? h('ul', { className: 'md-session-list md-artifact-sessions' },
                  MODES.flatMap(mode => (Array.isArray(groups[mode]) ? groups[mode] : []).map(entry => h('li', {
                    key: entry.id, className: 'md-session-row',
                  },
                    h(KitButton, {
                      type: 'button', className: 'md-session',
                      onClick: () => props.onOpenSession(entry),
                    }, h('span', { className: 'md-session-name' }, entry.title === '' ? entry.displayTitle : entry.title))
                  ))))
                : null
            )
            : null
        )
      }
      const ordered = [...items].sort((left, right) => {
        // `<parent>__<name>.md` groups under `<parent>` so derived files stay
        // right below the artifact their session started from.
        const base = entry => String(entry.name).replace(/\.(md|pdf)$/i, '').split('__')[0]
        const delta = base(left).localeCompare(base(right))
        if (delta !== 0) return delta
        const isChild = entry => String(entry.name).includes('__')
        if (isChild(left) !== isChild(right)) return isChild(left) ? 1 : -1
        const rank = entry => (/\.md$/i.test(entry.name) ? 0 : /\.pdf$/i.test(entry.name) ? 1 : 2)
        const byRank = rank(left) - rank(right)
        return byRank !== 0 ? byRank : left.name.localeCompare(right.name)
      })
      let body
      if (phase === 'error') {
        const failed = state.error === '' ? format('artifactsFailed') : state.error
        body = h(NoticeBar, { className: 'md-alert md-alert-inline', role: 'alert', resetKey: failed },
          h('span', { className: 'md-alert-text' }, failed),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            'aria-label': format('artifactsReloadAria'),
            onClick: () => props.onRetry(props.code),
          }, format('artifactsRetry'))
        )
      } else if (phase !== 'ready') {
        body = h('div', { className: 'md-session-state', role: 'status' }, format('artifactsLoading'))
      } else if (items.length === 0) {
        body = h('div', { className: 'md-artifacts-empty' },
          h('span', null, state.missing === true ? format('artifactsMissing') : format('artifactsEmpty')),
          h('span', { className: 'md-artifacts-hint' }, format('artifactsEmptyHint')),
          h('code', { className: 'md-path' }, state.dir),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => props.onCopyPath(state.dir),
          }, format('copyPath')),
          props.bookTitle !== '' && props.bookTitle !== props.bookId
            ? h('span', { className: 'md-artifacts-hint' }, format('artifactsBookId', { id: props.bookId }))
            : null,
          h('span', { className: 'md-artifacts-hint' }, format('artifactsScope'))
        )
      } else {
        body = h('ul', { className: 'md-file-list', 'aria-label': `${format('artifactsTitle')} · ${props.code}` }, ordered.map(row))
      }
      return h('section', {
        className: 'md-artifacts',
        'aria-label': `${props.code} ${format('artifactsTitle')}`,
        'aria-busy': phase === 'loading' ? 'true' : undefined,
      },
        h('div', { className: 'md-artifacts-head' },
          h('span', { className: 'md-artifacts-title' }, format('artifactsTitle')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => setCollapsed(value => !value),
          }, collapsed ? format('artifactsExpand') : format('artifactsCollapse')),
          phase === 'ready' && items.length > 0 && !truncated
            ? h('span', { className: 'md-session-count' }, format('filesCount', { n: items.length }))
            : null,
          phase === 'ready' && truncated
            ? h('span', { className: 'md-session-count' }, format('filesTruncated', { n: items.length }))
            : null,
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            'aria-label': format('artifactsReloadAria'),
            title: format('artifactsReloadAria'),
            onClick: () => props.onReload(props.code),
          }, format('artifactsReload'))
        ),
        collapsed ? null : body
      )
    }

    /**
     * The page's own preview of one produced file: text with line numbers, fed
     * by the Host because the browser has no filesystem access. PDFs and other
     * binaries get the same drawer, with the note instead of the text, so a
     * click always answers where it happened.
     * @param {{ preview: object, paneRef: Function, bodyRef: Function, onClose: Function, onRetry: Function }} props - the open preview and its handlers.
     * @returns {import('react').ReactElement} the pane.
     */
    function PreviewPane(props) {
      const preview = props.preview
      const ready = preview.phase === 'ready'
      const text = ready ? String(preview.text ?? '') : ''
      const lines = ready ? text.split('\n') : []
      const shown = lines.slice(0, MAX_PREVIEW_LINES)
      const cut = lines.length > shown.length
      const gutter = shown.map((line, index) => String(index + 1)).join('\n')
      const context = preview.chapterTitle === undefined || preview.chapterTitle === ''
        ? ''
        : format('previewContext', { code: preview.code, title: preview.chapterTitle })
      const notes = []
      if (ready && preview.truncated === true) notes.push(format('previewTruncatedBytes'))
      if (ready && cut) notes.push(format('previewTruncatedLines', { n: shown.length }))
      if (ready && preview.encoding !== undefined && preview.encoding !== 'utf-8') {
        notes.push(format('previewEncoding', { encoding: preview.encoding }))
      }
      let body
      if (preview.phase === 'error') {
        body = h('div', { className: 'md-preview-state md-state-error', role: 'alert' },
          h('div', null, preview.error === '' ? format('previewFailed') : preview.error),
          preview.errorCode === 'not-found' ? h('div', null, format('previewGone')) : null,
          h('div', { className: 'md-state-actions' },
            h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: props.onRetry }, format('previewRetry'))
          )
        )
      } else if (preview.phase === 'unsupported') {
        body = h('div', { className: 'md-preview-state', role: 'note' }, format('previewUnsupported'))
      } else if (!ready) {
        body = h('div', { className: 'md-preview-state', role: 'status' }, format('previewLoading'))
      } else {
        body = h('div', {
          className: 'md-preview-body',
          tabIndex: 0,
          role: 'document',
          'aria-label': preview.name,
          ref: props.bodyRef,
          key: `${preview.code}|${preview.name}`,
        },
          text === ''
            ? h('div', { className: 'md-preview-state' }, format('previewEmptyFile', { size: formatSize(preview.size) }))
            : h('div', { className: 'md-code-block' },
              h('pre', { className: 'md-code-gutter', 'aria-hidden': true }, gutter),
              h('pre', { className: 'md-code-text' }, shown.join('\n'))
            )
        )
      }
      return h('aside', {
        className: 'md-preview',
        'aria-label': `${format('previewTitle')}：${preview.name}`,
        'data-kind': preview.kind,
        tabIndex: -1,
        ref: props.paneRef,
      },
        h('div', { className: 'md-preview-head' },
          h('span', { className: 'md-file-kind', 'aria-hidden': true }, artifactBadge(preview)),
          h('div', { className: 'md-preview-titles' },
            h('div', { className: 'md-preview-name', title: preview.name }, preview.name),
            context === '' ? null : h('div', { className: 'md-preview-context' }, context),
            h('div', { className: 'md-preview-meta' },
              [formatSize(preview.size), formatDate(preview.mtime)].filter(Boolean).join(' · '))
          ),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            'aria-label': format('previewClose'),
            title: format('previewClose'),
            onClick: props.onClose,
          }, '×')
        ),
        notes.length === 0
          ? null
          : h('div', { className: 'md-preview-notices' },
            notes.map((note, index) => h('span', { key: index, className: 'md-preview-note' }, note))),
        body
      )
    }

export {
  ChapterArtifacts,
  PreviewPane,
}
