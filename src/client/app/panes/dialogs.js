/**
 * The workbench's dialog layer: session picker, digest, print, heat-map,
 * settings, shelf name and pick, bookmarks, the env prompt, the translate
 * confirmation, the setup checklist, the split dialogs, the import wizard, the
 * large-PDF prompts and the workspace prompt.
 * @module dsh-pdf-workbench/client/app/panes/dialogs
 */

import { BookImportWizard } from '../../features/split/import-wizard.js'
import { DigestDialog, PrintDialog, SessionPicker } from '../../features/sessions/dialogs.js'
import { EnvPrompt, WorkspacePrompt } from '../../features/env/prompts.js'
import { HeatmapDialog } from '../../features/heatmap/dialog.js'
import { OcrProgressLine } from '../../features/ocr/progress.js'
import { InsightsWindow } from '../../features/insights/window.js'
import { MessagesWindow } from '../../features/insights/messages-window.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { SettingsDialog } from '../../features/settings/dialog.js'
import { ShelfNameDialog, ShelfPickDialog } from '../../features/shelf/shelf.js'
import { SplitDialog, SplitResultDialog } from '../../features/split/dialog.js'
import { format, translate } from '../../shared/locale.js'
import { h } from '../../shared/react.js'
import React from 'react'
import { DELETE_NON_PDF_KEY, ENV_ONBOARDED_KEY, PREVIEW_PDF_KEY, RAIL_SIDE_KEY, ROUGHNESS_KEY, TRANSLATE_SKIP_ASK } from '../../shared/storage-keys.js'
import { EnvGuide } from '../../features/env/env.js'
import { errorText, request } from '../../shared/api.js'
import { fileSplitBooks } from '../../features/split/books.js'
import { readEnvGuideSeen, writeEnvGuideSeen } from '../../features/env/seen.js'
import { readPrefBool, writeImportSplitChoice, writePrefBool } from '../../features/settings/prefs.js'
import { shelfChildShelves } from '../../features/shelf/view.js'

    /**
     * The shared-prefix wait: a spinner while the base reads the chapter, then
     * a done state with the token note and one 确定 action. The done state is
     * why the reader does not jump away before the user has read the cost.
     * @param {{
     *   wait: {
     *     pages: number,
     *     seconds: number,
     *     done?: boolean,
     *     usage?: { total?: number, input?: number, output?: number } | null,
     *     ocr?: { book: string, code: string } | null,
     *     onConfirm?: Function,
     *     ocrConfirm?: { code: string, title?: string, pages: number, cny: string } | null,
     *     onOcrConfirm?: Function,
     *     onOcrCancel?: Function,
     *   }
     * }} props - the wait record.
     * @returns {import('react').ReactElement} the modal.
     */
    export function PrefixWaitDialog(props) {
      const wait = props.wait
      // Auto-OCR on opening a scanned chapter: the same fee/benefit/rules copy
      // as the whole-book plan, but condensed to one chapter and one decision.
      // Declining is not a failure — the session still builds from page images.
      if (wait.ocrConfirm !== null && typeof wait.ocrConfirm === 'object') {
        const confirm = wait.ocrConfirm
        const cancel = () => {
          if (typeof wait.onOcrCancel === 'function') wait.onOcrCancel()
        }
        return h(KitModal, {
          title: format('ocrConfirmTitle'),
          onClose: cancel,
          className: 'md-book-ocr-modal',
          children: h('div', { className: 'md-book-ocr-dialog' },
            h('p', { className: 'md-book-ocr-intro' }, format('ocrConfirmLead', {
              code: confirm.code,
              title: typeof confirm.title === 'string' && confirm.title !== '' ? confirm.title : confirm.code,
              pages: Number(confirm.pages) || 0,
              cny: typeof confirm.cny === 'string' ? confirm.cny : String(confirm.cny ?? 0),
            })),
            h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanPriceNote')),
            h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanBenefit')),
            h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanRules')),
            h('div', { className: 'md-book-ocr-actions' },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                onClick: cancel,
              }, format('ocrConfirmSkip')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-primary',
                onClick: () => {
                  if (typeof wait.onOcrConfirm === 'function') wait.onOcrConfirm()
                },
              }, format('ocrConfirmStart'))))
        })
      }
      const done = wait.done === true
      const usage = done && wait.usage !== null && typeof wait.usage === 'object' ? wait.usage : null
      const used = usage === null
        ? 0
        : Number(usage.total) || (Number(usage.input) || 0) + (Number(usage.output) || 0)
      const hint = done
        ? used > 0
          ? format('prefixDoneBody', { tokens: used.toLocaleString() })
          : format('prefixDoneBodyUnknown')
        : wait.pages > 0
          ? `${format('prefixWaitEstimate', { pages: wait.pages, seconds: wait.seconds })}${format('prefixWaitHint')}`
          : format('prefixWaitHint')
      // Both jobs can be in flight at once; labeling the lines is what keeps
      // "still reading the chapter" and "still recognising it" apart.
      const prefixLine = `${format('prefixLineLabel')} · ${hint}`
      return h(KitModal, {
        // Deliberately no onClose: while building it cannot be cancelled;
        // after a new prefix it waits for 确定 before the reader jumps.
        title: format(done ? 'prefixDoneTitle' : 'prefixWaitTitle'),
        children: h('div', { className: 'md-prefix-wait', role: 'status', 'aria-live': 'polite' },
          done
            ? h('span', { className: 'md-prefix-check', 'aria-hidden': true }, '✓')
            : h('span', { className: 'md-prefix-wait-spin', 'aria-hidden': true }),
          h('div', { className: 'md-prefix-copy' },
            h('p', { className: 'md-prefix-wait-hint' }, prefixLine),
            // OCR runs alongside the prefix, so its progress is the second line
            // of this same modal (a failed recognition never blocks the entry).
            wait.ocr === null || wait.ocr === undefined ? null : h(OcrProgressLine, { target: wait.ocr }),
            done
              ? h('div', { className: 'md-prefix-actions' },
                h(KitButton, {
                  type: 'button',
                  className: 'md-btn md-btn-primary',
                  onClick: () => {
                    if (typeof wait.onConfirm === 'function') wait.onConfirm()
                  },
                }, format('prefixDoneConfirm')))
              : null)),
      })
    }

    /**
     * Render every dialog the page can open over the shelf or the reader.
     *
     * `display: contents` keeps this wrapper out of layout: its children sit
     * exactly where they used to sit as direct children of `.md-root`.
     *
     * @param {object} paneProps - the page's state, setters and verbs.
     * @returns {import('react').ReactElement} the dialog layer.
     */
    export function DialogsPane(paneProps) {
      const {
        activeLibraryId,
        addSelectedToShelf,
        allowNonPdfDelete,
        answerLargePdf,
        askSkipTick,
        books,
        bookWizard,
        busy,
        canRender,
        catalog,
        checkUpdates,
        cleanupNow,
        closeDigest,
        closeImport,
        copyDigest,
        createShelf,
        createWorkspace,
        digest,
        envPrompt,
        envTools,
        error,
        group,
        guideClosed,
        guideForced,
        heatmapOpen,
        heatmapStyle,
        insightsOpen,
        closeInsights,
        openInsights,
        closeMessages,
        messagesOpen,
        openMessages,
        importAsk,
        importSession,
        installUpdate,
        largeAsk,
        libraryName,
        libs,
        marketUpdate,
        onHeatmapStyle,
        picker,
        pickerCandidates,
        pickWorkspace,
        prefixWait,
        previewPdf,
        printPage,
        railSide,
        reader,
        readerPage,
        refreshAiCatalog,
        reload,
        rememberImportSplit,
        reopenEnvGuide,
        resolveWorkspacePrompt,
        roughness,
        saveShelfGroups,
        selected,
        setAllowNonPdfDelete,
        setAskSkipTick,
        setBookWizard,
        setEnvPrompt,
        setEnvTools,
        setGuideClosed,
        setGuideForced,
        setHeatmapOpen,
        setImportAsk,
        setPreviewPdf,
        setPrintPage,
        setRailSide,
        setRememberImportSplit,
        setRoughness,
        setSettingsOpen,
        setSettingsTab,
        setShelfName,
        setShelfPick,
        setSplitBook,
        setSplitResult,
        settingsOpen,
        settingsTab,
        setTranslateAsk,
        addonBusy,
        addonError,
        addons,
        installAddon,
        journalOn,
        shelfGroups,
        shelfHeatmap,
        shelfName,
        shelfPick,
        showHiddenShelf,
        showLoose,
        showNotice,
        splitBook,
        splitResult,
        startSplitSession,
        toggleJournal,
        toggleShelfHeatmap,
        toggleShowHiddenShelf,
        toggleShowLoose,
        translateAsk,
        translateModel,
        updateBusy,
        updateInfo,
        updateOperation,
        workspacePrompt,
        workspaces,
      } = paneProps

      // `undefined` means "unknown" (the add-on list has not loaded, or the
      // plugin manager is unavailable): only a known-false hides or offers.
      const clockRow = Array.isArray(addons) ? addons.find(item => item.key === 'study-clock') : undefined
      const clockInstalled = clockRow === undefined
        ? undefined
        : clockRow.installed !== false && clockRow.enabled !== false

      return h('div', { style: { display: 'contents' } },
        picker === null
          ? null
          : h(SessionPicker, {
            target: picker,
            candidates: pickerCandidates,
            onPick: importSession,
            onClose: closeImport,
          }),
        digest === null
          ? null
          : h(DigestDialog, {
            digest,
            onClose: closeDigest,
            onCopy: copyDigest,
          }),
        printPage === null
          ? null
          : h(PrintDialog, {
            name: printPage.name,
            html: printPage.html,
            busy: printPage.busy,
            error: printPage.error,
            onClose: () => setPrintPage(null),
          }),
        heatmapOpen
          ? h(HeatmapDialog, {
            libraryId: activeLibraryId,
            libraryName,
            // The pomodoro rows of the map come from the dsh-study-clock bundle;
            // when it is absent the dialog offers the install instead.
            clockInstalled,
            onInstallClock: () => {
              setHeatmapOpen(false)
              setSettingsTab('addons')
              setSettingsOpen(true)
            },
            onSearch: () => openInsights(),
            onClose: () => setHeatmapOpen(false),
          })
          : null,
        insightsOpen
          ? h(InsightsWindow, { onClose: closeInsights })
          : null,
        messagesOpen
          ? h(MessagesWindow, { onClose: closeMessages })
          : null,
        settingsOpen
          ? h(SettingsDialog, {
            version: catalog === null ? '' : catalog.version,
            envTools,
            // The toolkit install turns Python on for this session without a reload.
            onToolkitReady: () => setEnvTools(current => ({ ...current, python: true })),
            libraries: libs.items,
            libraryDir: catalog === null ? '' : catalog.libraryDir,
            dataDir: catalog === null ? '' : catalog.dataDir,
            initialTab: settingsTab,
            shelfHeatmap,
            showHiddenShelf,
            heatmapStyle,
            journalOn,
            addons,
            addonBusy,
            addonError,
            installAddon,
            onShelfHeatmap: toggleShelfHeatmap,
            onShowHiddenShelf: toggleShowHiddenShelf,
            onHeatmapStyle,
            onJournalToggle: toggleJournal,
            onBooksRepaired: () => { void reload() },
            // The reminder-quote editor is its own window; the dialog closes first.
            onOpenMessages: openMessages,
            // The split panel is a modal of the app, not of Settings: closing the
            // dialog first keeps the two layers from stacking.
            books,
            onSplitBook: book => {
              setSettingsOpen(false)
              setSplitBook(book)
            },
            onOpenEnvGuide: reopenEnvGuide,
            onCleanupBlanks: cleanupNow,
            onOpenBookWizard: () => {
              setSettingsOpen(false)
              setBookWizard({ initialPdf: null })
            },
            updateBusy,
            updateInfo,
            marketUpdate,
            updateOperation,
            onInstallUpdate: installUpdate,
            onCheckUpdate: checkUpdates,
            previewPdf,
            allowNonPdfDelete,
            railSide,
            onRailSide: () => setRailSide(value => {
              const next = value === 'right' ? 'left' : 'right'
              try {
                window.localStorage.setItem(RAIL_SIDE_KEY, next)
              } catch {
                // storage unavailable
              }
              return next
            }),
            roughness,
            onRoughness: value => {
              const next = Math.max(0, Math.min(2, Number(value) || 0))
              setRoughness(next)
              try {
                window.localStorage.setItem(ROUGHNESS_KEY, String(next))
              } catch {
                // storage unavailable
              }
            },
            onClearSharedPrefix: () => {
              if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                && !window.confirm(format('sharedPrefixClearHint'))) return
              void (async () => {
                try {
                  const result = await request('POST', 'shared-prefix', { action: 'clear' })
                  const removed = Number(result === null || result === undefined ? 0 : result.removed)
                  showNotice(format('sharedPrefixCleared', { n: Number.isFinite(removed) ? removed : 0 }))
                } catch (reason) {
                  showNotice(`${format('sharedPrefixFailed')} (${errorText(reason)})`)
                }
              })()
            },
            onPreview: () => setPreviewPdf(value => {
              const next = !value
              try {
                window.localStorage.setItem(PREVIEW_PDF_KEY, next ? '1' : '0')
              } catch {
                // storage unavailable
              }
              return next
            }),
            onNonPdf: () => setAllowNonPdfDelete(value => {
              const next = !value
              try {
                window.localStorage.setItem(DELETE_NON_PDF_KEY, next ? '1' : '0')
              } catch {
                // storage unavailable
              }
              return next
            }),
            onClose: () => setSettingsOpen(false),
            onAiChange: refreshAiCatalog,
          })
          : null,
        shelfName === null
          ? null
          : h(ShelfNameDialog, {
            name: shelfName,
            error: '',
            onChange: setShelfName,
            onConfirm: createShelf,
            onClose: () => setShelfName(null),
          }),
        shelfPick
          ? h(ShelfPickDialog, {
            shelves: shelfChildShelves(shelfGroups, group),
            nested: group !== null,
            count: selected.size,
            onPick: addSelectedToShelf,
            onClose: () => setShelfPick(false),
          })
          : null,
        envPrompt === ''
          ? null
          : h(EnvPrompt, {
            kind: envPrompt,
            envTools,
            onClose: () => setEnvPrompt(''),
            onOpenSettings: () => {
              setEnvPrompt('')
              setSettingsTab(envPrompt === 'translate-model' ? 'ai' : 'env')
              setSettingsOpen(true)
            },
          }),
        prefixWait
          ? h(PrefixWaitDialog, { wait: prefixWait })
          : null,
        translateAsk === null
          ? null
          : h(KitModal, {
            title: format('translateChapterAction'),
            onClose: () => setTranslateAsk(null),
            children: h(React.Fragment, null,
              h('p', { className: 'md-env-body', style: { whiteSpace: 'pre-line' } }, translateAsk.body),
              h('div', { className: 'md-settings-row' },
                h('label', null,
                  h('input', {
                    key: String(askSkipTick),
                    type: 'checkbox',
                    checked: readPrefBool(TRANSLATE_SKIP_ASK, false),
                    onChange: event => {
                      writePrefBool(TRANSLATE_SKIP_ASK, event.target.checked)
                      setAskSkipTick(value => value + 1)
                    },
                  }),
                  ` ${format('translateAskSkip')}`),
                h('span', { className: 'md-shelf-sub' }, format('translateAskSkipHint')))),
            footer: [
              h(KitButton, {
                key: 'cancel', variant: 'outline',
                onClick: () => setTranslateAsk(null),
              }, format('close')),
              h(KitButton, {
                key: 'go', variant: 'primary',
                onClick: () => {
                  const run = translateAsk.run
                  setTranslateAsk(null)
                  run()
                },
              }, format('translateChapterAction')),
            ],
          }),
        (() => {
          const missingIds = []
          // One reminder kind: the typesetting engine, the only step a first run
          // cannot finish quietly. The translate model is chosen on the AI tab
          // and no longer appears in the environment checklist.
          if (canRender !== true) missingIds.push('render')
          const missing = missingIds.length > 0
          if (guideClosed && !guideForced) return null
          // The checklist reminds once per kind of missing capability, plus
          // whenever the user asks for it in Settings → 环境.
          if (!guideForced && !missing) return null
          if (!guideForced && readPrefBool(ENV_ONBOARDED_KEY, false)) return null
          const seenIds = readEnvGuideSeen()
          if (!guideForced && missingIds.every(id => seenIds.includes(id))) return null
          const closeGuide = () => {
            setGuideForced(false)
            setGuideClosed(true)
          }
          return h(EnvGuide, {
            envTools,
            onClose: () => {
              // “知道了” counts as acknowledged: the same set of problems stays
              // silent on the next launch instead of nagging again.
              if (missingIds.length > 0) writeEnvGuideSeen(missingIds)
              closeGuide()
            },
            onNever: () => {
              writePrefBool(ENV_ONBOARDED_KEY, true)
              closeGuide()
            },
            onOpenSettings: () => {
              closeGuide()
              setSettingsTab('env')
              setSettingsOpen(true)
            },
          })
        })(),
        splitBook === null
          ? null
          : h(SplitDialog, {
            book: splitBook,
            libraryId: activeLibraryId,
            onClose: () => setSplitBook(null),
            // Both dialogs are KitModal backdrops at z-index 90 and settings is
            // rendered earlier, so the split panel has to close first or it
            // would cover the page it just sent the user to. The cut plan lives
            // in localStorage and comes back when the panel is reopened.
            onOpenEnvSettings: () => {
              setSplitBook(null)
              setSettingsTab('env')
              setSettingsOpen(true)
            },
            onDone: async result => {
              const doneBook = splitBook
              // The split may have finished after the user switched libraries:
              // filing the new books against the *current* catalog would put
              // them nowhere (or in the wrong shelf), so say where they are.
              const finishedElsewhere = typeof result.libraryId === 'string' && result.libraryId !== ''
                && result.libraryId !== activeLibraryId
              setSplitBook(null)
              if (finishedElsewhere) {
                const listed = Array.isArray(libs.items) ? libs.items.find(item => item.id === result.libraryId) : undefined
                showNotice(format('splitOtherLibrary', {
                  library: listed !== undefined && typeof listed.name === 'string' ? listed.name : result.libraryId,
                  dir: typeof result.outDir === 'string' ? result.outDir : '',
                }))
                setSplitResult({ book: doneBook, result, filed: 0 })
                return
              }
              // A split started from a custom shelf belongs in that shelf right
              // away; `fileSplitBooks` waits for the refresh, matches the folder
              // and files the new books before the result dialog opens.
              const filing = await fileSplitBooks({ book: doneBook, group, groups: shelfGroups, reload, saveShelfGroups })
              setSplitResult({ book: doneBook, result, filed: filing.added })
            },
          }),
        splitResult === null
          ? null
          : h(SplitResultDialog, {
            book: splitResult.book,
            result: splitResult.result,
            filed: splitResult.filed,
            group,
            showLoose,
            onShowLoose: () => {
              if (showLoose !== true) toggleShowLoose()
            },
            onClose: () => setSplitResult(null),
            onRemoved: () => reload(),
            onOpenConversation: () => startSplitSession(),
          }),
        // Asked right after a PDF lands in 整本\: the file is already imported, so
        // "later" costs nothing and the answer is never a blocking dialog.
        importAsk === null
          ? null
          : h(KitModal, {
            title: format('importSplitAskTitle'),
            onClose: () => setImportAsk(null),
            children: h(React.Fragment, null,
              h('p', { className: 'md-env-body' }, format('importSplitAsk', { title: importAsk.title })),
              h('label', { className: 'md-settings-row' },
                h('input', {
                  type: 'checkbox',
                  checked: rememberImportSplit,
                  onChange: event => setRememberImportSplit(event.target.checked),
                }),
                h('span', null, format('importSplitRemember')))),
            footer: [
              h(KitButton, {
                key: 'later', variant: 'ghost',
                onClick: () => {
                  if (rememberImportSplit) writeImportSplitChoice('later')
                  setImportAsk(null)
                },
              }, format('importSplitLater')),
              h(KitButton, {
                key: 'split', variant: 'primary',
                onClick: () => {
                  if (rememberImportSplit) writeImportSplitChoice('split')
                  const book = importAsk
                  setImportAsk(null)
                  setSplitBook(book)
                },
              }, format('importSplitNow')),
            ],
          }),
        bookWizard === null
          ? null
          : h(BookImportWizard, {
            initialPdf: bookWizard.initialPdf === undefined ? null : bookWizard.initialPdf,
            onClose: () => setBookWizard(null),
            onImported: () => { void reload() },
          }),
        largeAsk === null
          ? null
          : h(KitModal, {
            title: format('bigFileTitle'),
            onClose: () => answerLargePdf(false),
            children: h('p', { className: 'md-env-body' },
              format(largeAsk.step === 1 ? 'bigFileStep1' : 'bigFileStep2', { name: largeAsk.name, mb: largeAsk.mb })),
            footer: [
              h(KitButton, { key: 'cancel', variant: 'ghost', onClick: () => answerLargePdf(false) }, format('bigFileCancel')),
              h(KitButton, {
                key: 'go',
                variant: 'primary',
                onClick: () => answerLargePdf(true),
              }, format(largeAsk.step === 1 ? 'bigFileContinue' : 'bigFileConfirm')),
            ],
          }),
        workspacePrompt === null
          ? null
          : h(WorkspacePrompt, {
            workspaces,
            defaultPath: catalog === null ? '' : catalog.libraryDir,
            onPick: pickWorkspace,
            onCreate: createWorkspace,
            onCancel: () => resolveWorkspacePrompt(null),
          })
      )
    }
