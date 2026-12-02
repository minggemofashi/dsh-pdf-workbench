/**
 * The settings dialog's tabs, in the order they are drawn.
 *
 * This is the registry Phase 4 asks for (`SETTINGS_TABS`): adding a tab means
 * adding one row here and one pane branch in `dialog.js`. The ids are also the
 * `data-on` markers the stylesheet and the smoke tests look for, so they are
 * part of the contract — rename a tab and every screenshot test notices.
 *
 * @module dsh-pdf-workbench/client/features/settings/tabs
 */

/**
 * @type {ReadonlyArray<{ id: string, labelKey: string }>}
 */
export const SETTINGS_TABS = Object.freeze([
  Object.freeze({ id: 'reading', labelKey: 'settingsTabReading' }),
  Object.freeze({ id: 'library', labelKey: 'settingsTabLibrary' }),
  Object.freeze({ id: 'clock', labelKey: 'settingsTabClock' }),
  Object.freeze({ id: 'workflow', labelKey: 'settingsTabWorkflow' }),
  Object.freeze({ id: 'keys', labelKey: 'settingsTabKeys' }),
  Object.freeze({ id: 'env', labelKey: 'settingsTabEnv' }),
  Object.freeze({ id: 'addons', labelKey: 'settingsTabAddons' }),
  Object.freeze({ id: 'data', labelKey: 'settingsTabData' }),
  Object.freeze({ id: 'ai', labelKey: 'settingsTabAi' }),
  Object.freeze({ id: 'about', labelKey: 'settingsTabAbout' }),
])

/** The tab the dialog opens on when the caller asks for nothing. */
export const DEFAULT_SETTINGS_TAB = 'reading'
