/**
 * The import wizard: pick the PDFs, confirm the destination shelf and the
 * options the Host needs before a book is copied into the library.
 * @module dsh-pdf-workbench/client/features/split/import-wizard
 */

import { ENDPOINT, request } from '../../shared/api.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

    /**
     * 书库「+」与 设置 → 数据 共用的导入向导：选 PDF 包（ZIP）与可选笔记包，
     * Host 解析成逐本书；已有相同 PDF 的书自动勾选并置灰（PDF 不重复导入），
     * 笔记按每本选择合并/覆盖/跳过，只导入勾选项。
     * @param {{ initialPdf?: File | null, onClose: Function, onImported: Function }} props - entry file and callbacks.
     * @returns {import('react').ReactElement} the dialog.
     */
    function BookImportWizard(props) {
      const initial = props.initialPdf === undefined ? null : props.initialPdf
      const [pdfFile, setPdfFile] = useState(initial)
      const [notesFile, setNotesFile] = useState(null)
      const [pdfToken, setPdfToken] = useState('')
      const [notesToken, setNotesToken] = useState('')
      const [inspection, setInspection] = useState(null)
      const [selection, setSelection] = useState({})
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [report, setReport] = useState(null)
      const pdfInput = useRef(null)
      const notesInput = useRef(null)
      const alive = useRef(true)
      // One staging upload at a time; "取消上传" aborts the request body that is
      // still in flight. The Host's 2-hour stage cleanup covers the token.
      const abortRef = useRef(null)
      const [aborted, setAborted] = useState(false)
      useEffect(() => () => { alive.current = false }, [])

      const stage = async file => {
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        abortRef.current = controller
        try {
          const response = await fetch(`${ENDPOINT}imports/stage?name=${encodeURIComponent(file.name)}`, {
            method: 'POST',
            body: file,
            ...(controller === null ? {} : { signal: controller.signal }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload === null || payload.ok !== true) {
            throw new Error(payload !== null && payload.error !== undefined ? payload.error.message : `HTTP ${response.status}`)
          }
          return String(payload.token ?? '')
        } finally {
          if (abortRef.current === controller) abortRef.current = null
        }
      }

      const abortUpload = () => {
        if (abortRef.current !== null) abortRef.current.abort()
        setAborted(true)
        setBusy('')
      }

      const inspect = async (nextPdf, nextNotes) => {
        if (nextPdf === '') return
        setBusy('inspect')
        setError('')
        try {
          const payload = await request('POST', 'book-import/inspect', {
            pdf: nextPdf,
            ...(nextNotes === '' ? {} : { notes: nextNotes }),
          })
          if (!alive.current) return
          const books = Array.isArray(payload.books) ? payload.books : []
          setInspection({ books, warnings: Array.isArray(payload.warnings) ? payload.warnings : [], notes: payload.notes === true })
          setSelection(Object.fromEntries(books.map(book => [book.id, { include: true, notes: 'merge' }])))
        } catch (reason) {
          if (alive.current) setError(String(reason && reason.message ? reason.message : reason))
        } finally {
          if (alive.current) setBusy('')
        }
      }

      const load = async (file, kind) => {
        if (file === undefined || file === null) return
        setBusy('stage')
        setError('')
        try {
          const token = await stage(file)
          if (!alive.current) return
          if (kind === 'pdf') {
            setPdfFile(file)
            setPdfToken(token)
            await inspect(token, notesToken)
          } else {
            setNotesFile(file)
            setNotesToken(token)
            await inspect(pdfToken, token)
          }
        } catch (reason) {
          if (!alive.current) return
          const abortedNow = reason !== null && reason !== undefined && reason.name === 'AbortError'
          setError(abortedNow ? format('bookWizardAborted') : String(reason && reason.message ? reason.message : reason))
          setBusy('')
        }
      }

      useEffect(() => {
        if (initial !== null) void load(initial, 'pdf')
        // The initial file is consumed once, when the dialog opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      const startImport = async () => {
        if (pdfToken === '') return
        setBusy('apply')
        setError('')
        try {
          const books = Object.entries(selection)
            .filter(([, value]) => value.include)
            .map(([id, value]) => ({ id, include: true, notes: value.notes }))
          const payload = await request('POST', 'book-import/apply', {
            pdf: pdfToken,
            ...(notesToken === '' ? {} : { notes: notesToken }),
            books,
          })
          setReport(payload)
          setPdfToken('')
          setNotesToken('')
          props.onImported()
        } catch (reason) {
          setError(String(reason && reason.message ? reason.message : reason))
        } finally {
          if (alive.current) setBusy('')
        }
      }

      const books = inspection === null ? [] : inspection.books
      const chosen = Object.values(selection).filter(value => value.include).length
      return h('div', {
        className: 'md-wizard-backdrop',
        role: 'presentation',
        onMouseDown: event => { if (event.target === event.currentTarget) props.onClose() },
      },
        h('div', {
          className: 'md-wizard-panel',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': format('bookWizardTitle'),
        },
          h('div', { className: 'md-wizard-head' },
            h('h3', { className: 'md-env-title' }, format('bookWizardTitle')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              'aria-label': format('modalClose'), title: format('modalClose'),
              onClick: props.onClose,
            }, '×')),
          h('div', { className: 'md-wizard-body' },
            h('div', { className: 'md-wizard' },
          h('input', {
            type: 'file', accept: '.zip,application/zip', style: { display: 'none' }, ref: pdfInput,
            onChange: event => {
              const file = Array.from(event.target.files ?? [])[0]
              event.target.value = ''
              void load(file, 'pdf')
            },
          }),
          h('input', {
            type: 'file', accept: '.zip,application/zip', style: { display: 'none' }, ref: notesInput,
            onChange: event => {
              const file = Array.from(event.target.files ?? [])[0]
              event.target.value = ''
              void load(file, 'notes')
            },
          }),
          busy === 'stage' || busy === 'inspect'
            ? h('p', { className: 'md-shelf-sub', role: 'status' },
              `${format('bookWizardReading')} `,
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                onClick: abortUpload,
              }, format('bookWizardAbort')))
            : null,
          aborted ? h('p', { className: 'md-settings-note', role: 'status' }, format('bookWizardAborted')) : null,
          h('div', { className: 'md-wizard-step' },
            h('div', { className: 'md-wizard-step-title' }, format('bookWizardStepPdf')),
            h('p', { className: 'md-shelf-sub' }, format('bookWizardPdfHint')),
            h('div', {
              className: pdfFile === null ? 'md-wizard-drop' : 'md-wizard-drop md-wizard-drop-filled',
              onDragOver: event => { event.preventDefault() },
              onDrop: event => {
                event.preventDefault()
                void load(Array.from(event.dataTransfer?.files ?? [])[0], 'pdf')
              },
            },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: busy !== '',
                onClick: () => { if (pdfInput.current !== null) pdfInput.current.click() },
              }, pdfFile === null ? format('bookWizardChoose') : format('bookWizardRechoose')),
              pdfFile === null
                ? h('span', { className: 'md-wizard-file' }, format('bookWizardDropHere'))
                : h('span', { className: 'md-wizard-file' }, `${pdfFile.name} · ${(Number(pdfFile.size) / 1048576).toFixed(1)} MB`))),
          h('div', { className: 'md-wizard-step' },
            h('div', { className: 'md-wizard-step-title' }, format('bookWizardStepNotes')),
            h('p', { className: 'md-shelf-sub' }, format('bookWizardNotesHint')),
            h('div', {
              className: notesFile === null ? 'md-wizard-drop' : 'md-wizard-drop md-wizard-drop-filled',
              onDragOver: event => { event.preventDefault() },
              onDrop: event => {
                event.preventDefault()
                void load(Array.from(event.dataTransfer?.files ?? [])[0], 'notes')
              },
            },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: busy !== '' || pdfToken === '',
                onClick: () => { if (notesInput.current !== null) notesInput.current.click() },
              }, notesFile === null ? format('bookWizardChoose') : format('bookWizardRechoose')),
              notesFile === null
                ? h('span', { className: 'md-wizard-file' }, format('bookWizardDropHere'))
                : h('span', { className: 'md-wizard-file' }, `${notesFile.name} · ${(Number(notesFile.size) / 1048576).toFixed(1)} MB`))),
          error === '' ? null : h('p', { className: 'md-settings-note', role: 'alert' }, `${format('bookWizardFailed')}${error}`),
          report !== null
            ? h('p', { className: 'md-settings-note', role: 'status' }, format('bookWizardReport', {
              imported: report.books.reduce((sum, row) => sum + (Array.isArray(row.imported) ? row.imported.length : 0), 0),
              duplicates: report.books.reduce((sum, row) => sum + (Array.isArray(row.duplicates) ? row.duplicates.length : 0), 0),
              skipped: report.books.filter(row => row.skipped === true).length,
            }))
            : null,
          report !== null && Array.isArray(report.warnings) && report.warnings.length > 0
            ? h('div', { className: 'md-settings-note', role: 'status' },
              h('span', null, format('bookWizardWarnings')),
              h('ul', { className: 'md-split-preview' },
                report.warnings.slice(0, 8).map((warning, index) => h('li', { key: index }, warning))))
            : null,
          report === null && inspection !== null
            ? h('div', { className: 'md-wizard-step' },
              h('div', { className: 'md-wizard-step-title' }, format('bookWizardStepBooks')),
              h('p', { className: 'md-shelf-sub' },
                `${format('bookWizardBooks', { n: books.length })} · ${inspection.notes ? format('bookWizardHasNotes') : format('bookWizardNoNotes')}`),
              Array.isArray(inspection.warnings) && inspection.warnings.length > 0
                ? h('div', { className: 'md-settings-note' },
                  h('span', null, `${format('bookWizardWarnings')}`),
                  h('ul', { className: 'md-split-preview' },
                    inspection.warnings.slice(0, 8).map((warning, index) => h('li', { key: index }, warning))),
                  inspection.warnings.length > 8
                    ? h('span', { className: 'md-shelf-sub' }, format('splitPreviewMore', { n: inspection.warnings.length - 8 }))
                    : null)
                : null,
              h('div', { className: 'md-wizard-books' },
                books.map(book => h('div', { className: 'md-settings-row', key: book.id },
                h('label', null,
                  h('input', {
                    type: 'checkbox',
                    checked: selection[book.id]?.include === true,
                    disabled: book.existing === true,
                    onChange: event => setSelection(current => ({
                      ...current,
                      [book.id]: { ...(current[book.id] ?? { notes: 'merge' }), include: event.target.checked },
                    })),
                  }),
                  ` ${book.id} · ${book.kind === 'split'
                    ? format('bookWizardSplit', { n: book.files.length })
                    : format('bookWizardWhole')} · ${(Number(book.totalBytes) / 1048576).toFixed(1)} MB${book.existing ? ` · ${format('bookWizardExisting')}` : ''}`),
                book.notes !== null && Number(book.notes.files) > 0
                  ? h('select', {
                    className: 'md-settings-input',
                    value: selection[book.id]?.notes ?? 'merge',
                    disabled: selection[book.id]?.include !== true,
                    onChange: event => setSelection(current => ({
                      ...current,
                      [book.id]: { ...(current[book.id] ?? { include: true }), notes: event.target.value },
                    })),
                  },
                    h('option', { value: 'merge' }, format('bookWizardMerge')),
                    h('option', { value: 'overwrite' }, format('bookWizardOverwrite')),
                    h('option', { value: 'skip' }, format('bookWizardSkip')))
                  : null
                )))
            )
            : null
            )),
          h('div', { className: 'md-wizard-foot' },
            h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: props.onClose }, format(report === null ? 'bookWizardCancel' : 'bookWizardDone')),
            report === null
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-primary',
                disabled: busy !== '' || pdfToken === '' || chosen === 0,
                onClick: startImport,
              }, busy === 'apply' ? format('bookWizardProgress') : format('bookWizardStart'))
              : null)
        ))
    }

export {
  BookImportWizard,
}
