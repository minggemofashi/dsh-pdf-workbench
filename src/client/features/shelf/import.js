/**
 * The workbench's import entries: the file picker, the PDF picker (which may
 * hand off to the split wizard) and the "copy the AI split prompt" shortcut.
 * They talk to `/pdfdesk/imports`, report one summary line, and file what
 * landed into the shelf being shown.
 * @module dsh-pdf-workbench/client/features/shelf/import
 */

import { readImportSplitChoice } from '../settings/prefs.js'
import { wholeBookByFileStem } from '../split/books.js'
import { ENDPOINT } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback, useEffect, useRef } from '../../shared/react.js'
import { shelfAddBooks } from './view.js'

    /**
     * The import verbs, bound to the page's handle object.
     *
     * Nothing here owns state: the busy flag, the "split it now?" question and
     * the wizard are the page's, so the page keeps deciding when they close.
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.LARGE_PDF_BYTES - the size above which a whole PDF asks twice before importing.
     * @param {*} deps.askLargePdf - the two-step "this PDF is big" confirmation.
     * @param {*} deps.catalog - the active library (ids and paths).
     * @param {*} deps.error - the page's error line.
     * @param {*} deps.group - the shelf being shown (`null` = main shelf).
     * @param {*} deps.importPdfStem - the stem of the PDF just imported (to find its book).
     * @param {*} deps.saveShelfGroups - the single writer of the shelf document.
     * @param {*} deps.setBookWizard - opens the import wizard for a package.
     * @param {*} deps.setImportAsk - the "split it now?" question after a PDF lands.
     * @param {*} deps.setImportBusy - the import progress flag.
     * @param {*} deps.setReloadKey - re-reads the catalog.
     * @param {*} deps.setRememberImportSplit - the dialog's "remember this" box.
     * @param {*} deps.setSplitBook - the whole book a split would open.
     * @param {*} deps.shelfGroups - the shelf document the imported book joins.
     * @param {*} deps.showNotice - the transient notice line.
     * @returns {object} `importFiles` (any files), `importPdfFile` (one PDF) and
     *   `copyAiPrompt` (the split prompt for an external model).
     */
    export function useImportFlow(deps) {
      const {
        LARGE_PDF_BYTES,
        askLargePdf,
        catalog,
        error,
        group,
        importPdfStem,
        saveShelfGroups,
        setBookWizard,
        setImportAsk,
        setImportBusy,
        setReloadKey,
        setRememberImportSplit,
        setSplitBook,
        shelfGroups,
        showNotice,
      } = deps

      /**
       * Upload browser-selected files through the unified import pipeline and
       * report one summary: new, duplicate, renamed, rejected (with reasons).
       */
      // One upload batch at a time; the abort controller lets "取消导入" stop the
      // file that is in flight instead of only lying about being busy.
      const abortRef = useRef(null)

      const importFileList = useCallback(async list => {
        const files = Array.isArray(list) ? list : []
        if (files.length === 0) return
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        abortRef.current = controller
        setImportBusy(true)
        const totals = { imported: 0, duplicates: 0, renamed: 0, rejected: 0 }
        const reasons = []
        const countOf = (report, key) => (Array.isArray(report[key]) ? report[key].length : 0)
        let cancelled = false
        try {
          for (const file of files) {
            const extension = file.name.toLowerCase().split('.').pop()
            const kind = extension === 'md' || extension === 'markdown' || extension === 'txt' ? 'md' : 'pdf'
            const oversized = kind === 'pdf' && file.size > LARGE_PDF_BYTES
            if (oversized) {
              const proceed = await askLargePdf(file)
              if (!proceed) {
                reasons.push(`${file.name}：${format('bigFileCancelled')}`)
                continue
              }
            }
            try {
              const allowLarge = oversized ? '&allowLarge=1' : ''
              const response = await fetch(`${ENDPOINT}imports?kind=${kind}&name=${encodeURIComponent(file.name)}${allowLarge}`, {
                method: 'POST',
                body: file,
                ...(controller === null ? {} : { signal: controller.signal }),
              })
              const payload = await response.json().catch(() => null)
              const report = payload !== null && payload.report !== undefined && payload.report !== null ? payload.report : null
              if (report === null) {
                reasons.push(`${file.name}：${payload !== null && payload.error !== undefined ? payload.error.message : `HTTP ${response.status}`}`)
                continue
              }
              totals.imported += countOf(report, 'imported')
              totals.duplicates += countOf(report, 'duplicates')
              totals.renamed += countOf(report, 'renamed')
              totals.rejected += countOf(report, 'rejected')
              for (const entry of Array.isArray(report.rejected) ? report.rejected : []) {
                reasons.push(`${entry.name}：${entry.reason}`)
              }
            } catch (error) {
              if (error !== null && error !== undefined && error.name === 'AbortError') {
                cancelled = true
                break
              }
              // A failed file is skipped; the notice reports how many landed.
              reasons.push(`${file.name}：${String(error && error.message ? error.message : error)}`)
            }
          }
        } finally {
          if (abortRef.current === controller) abortRef.current = null
          setImportBusy(false)
        }
        const summary = cancelled ? format('importCancelled') : format('importFilesDone', totals)
        showNotice(reasons.length === 0 ? summary : `${summary}（${reasons.slice(0, 3).join('；')}）`)
        if (cancelled) return
        setReloadKey(key => key + 1)
      }, [askLargePdf, setImportBusy, setReloadKey, showNotice])

      const importFiles = useCallback(async event => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        await importFileList(files)
      }, [importFileList])

      /** Stop the batch that is uploading: the in-flight request is aborted. */
      const cancelImport = useCallback(() => {
        if (abortRef.current !== null) abortRef.current.abort()
      }, [])

      /**
       * Import one PDF through the unified pipeline and offer to split it. The
       * Host decides the stored name (a duplicate keeps the existing one), so the
       * split offer is matched to the book by that name after the reload.
       */
      const importPdfFile = useCallback(async event => {
        const file = Array.from(event.target.files ?? [])[0]
        event.target.value = ''
        if (file === undefined) return
        // A ZIP opens the import wizard (packages with split books, whole books
        // or both); a single PDF keeps the quick path below.
        if (/\.zip$/i.test(file.name)) {
          setBookWizard({ initialPdf: file })
          return
        }
        const oversized = file.size > LARGE_PDF_BYTES
        if (oversized && !(await askLargePdf(file))) return
        setImportBusy(true)
        try {
          const allowLarge = oversized ? '&allowLarge=1' : ''
          const response = await fetch(`${ENDPOINT}imports?kind=pdf&name=${encodeURIComponent(file.name)}${allowLarge}`, { method: 'POST', body: file })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload === null || payload.ok !== true) {
            const reason = payload !== null && payload.error !== undefined ? payload.error.message : `HTTP ${response.status}`
            showNotice(`${format('importPdfFailed')}：${reason}`)
            return
          }
          const report = payload.report !== undefined && payload.report !== null ? payload.report : null
          const imported = report !== null && Array.isArray(report.imported) && report.imported.length > 0 ? report.imported[0] : null
          const duplicate = report !== null && Array.isArray(report.duplicates) && report.duplicates.length > 0 ? report.duplicates[0] : null
          if (imported === null && duplicate === null) {
            const reason = report !== null && Array.isArray(report.rejected) && report.rejected.length > 0
              ? report.rejected[0].reason
              : format('importRejected')
            showNotice(`${format('importPdfFailed')}：${reason}`)
            return
          }
          const name = imported !== null ? String(imported.name) : String(duplicate.existing)
          const stem = name.replace(/\.pdf$/i, '')
          // Imported from inside a shelf: the book joins that shelf right away, so
          // it lands where the user is looking (the file still goes to 整本\).
          if (group !== null && group !== 'hidden') {
            const filed = shelfAddBooks(shelfGroups, group, [stem])
            if (filed !== null) saveShelfGroups(filed.groups)
          }
          if (imported === null) {
            showNotice(format('importDuplicate', { name }))
            return
          }
          importPdfStem.current = stem
          showNotice(format('importPdfDone', { name }))
          setReloadKey(key => key + 1)
        } catch (error) {
          showNotice(`${format('importPdfFailed')}：${String(error && error.message ? error.message : error)}`)
        } finally {
          setImportBusy(false)
        }
      }, [group, saveShelfGroups, shelfGroups, showNotice])

      // Ask "split it now?" once the imported PDF shows up as a whole book. A miss
      // keeps the stem: the next catalog reload may still list it. A remembered
      // answer replaces the question: "split" opens the panel, "later" says
      // nothing. The dialog's checkbox writes the same value.
      useEffect(() => {
        const stem = importPdfStem.current
        if (stem === '' || catalog === null) return
        const found = wholeBookByFileStem(catalog.books, stem)
        if (found === null) return
        importPdfStem.current = ''
        const choice = readImportSplitChoice()
        if (choice === 'later') return
        if (choice === 'split') {
          setSplitBook(found)
          return
        }
        setRememberImportSplit(false)
        setImportAsk(found)
      }, [catalog])

      /** Copy the AI prompt to the clipboard (falls back to showing it). */
      const copyAiPrompt = useCallback(async () => {
        const text = format('aiPromptText')
        try {
          await navigator.clipboard.writeText(text)
          showNotice(format('aiPromptCopied'))
        } catch {
          showNotice(text)
        }
      }, [showNotice])

      return {
        cancelImport,
        copyAiPrompt,
        importFileList,
        importFiles,
        importPdfFile,
      }
    }
