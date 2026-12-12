/**
 * B1: the host's right column is retired as a place this plugin draws in
 * (2026-12-13).
 *
 *   node test/side-retire.test.mjs
 *
 * The boss' call: this bundle registers no tab type and no pane body in the
 * host's right column any more, so the column shows the host's own file
 * preview; what stays is the one shared contribution both the column and a
 * split pane open their ⋯ / right-click menu with (「文字增强」and friends).
 * No browser is available here, so the pins are static source checks plus the
 * one pure runtime the shared menu resolves through.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/side-retire
 */
import { readFileSync } from 'node:fs'

import { SIDE_MENU_KIND, sideMenuProviderOf, sideMenuProviders } from '../src/client/shared/side-panel.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** One browser-half module, as text. */
function source(rel) {
  return readFileSync(new URL(`../src/client/${rel}`, import.meta.url), 'utf8')
}

/** Drop block and line comments: a comment may still name what was retired. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^[ \t]*\/\/.*$/gmu, '')
}

const pluginText = source('app/plugin.js')
const sideText = source('features/reader/side.js')
const splitText = source('features/workspace/split.js')
const createText = source('features/sessions/create.js')
const blanksText = source('features/blanks/blanks.js')
const chromeText = source('features/reader/chrome.js')
const panelText = source('shared/side-panel.js')
const localeText = source('shared/locale.js')

/* ------------------------------------------------- the tab preview is gone -- */
// `sidebarRightTabs` / `sidebar.right.pane.tab` are the host's tab registry and
// its pane body slot: after this slice nothing of ours may claim either.
ok('the plugin registers nothing in the host right column',
  !stripComments(pluginText).includes('sidebar.right.pane.tab')
  && !pluginText.includes('sidebarRightTabs'), pluginText.slice(0, 200))
const fnAt = pluginText.indexOf('function registerSidePreview(ctx)')
const fnBody = fnAt < 0 ? '' : pluginText.slice(fnAt, pluginText.indexOf('\n    }', fnAt))
ok('the registration contributes the menu and nothing else',
  fnAt > 0 && !fnBody.includes('tabs') && !fnBody.includes('slots') && fnBody.includes('contextMenus'),
  fnBody.slice(0, 200))
ok('the retired bodies and chip titles are not imported',
  !/BlankSideView|BlankSideTitle|SidePdfView|SideTitle\b/u.test(pluginText), true)
ok('the plugin no longer tracks a side-tab readiness flag',
  !pluginText.includes('sideTabsReady') && !pluginText.includes('setSideTabsReady'), true)

/* ---------------------------------------- the shared menu contribution stays -- */
// The column's ⋯ and a pane's right-click both resolve through this one
// registration; losing it would silently empty every pane menu.
ok('the plugin still contributes the shared context menu',
  pluginText.includes("ctx.inject(['contextMenus']")
  && pluginText.includes('target: SIDE_MENU_KIND')
  && pluginText.includes("id: 'math-desk-side'"), pluginText.slice(0, 200))
ok('the menu resolver still asks the target key before the chapter',
  pluginText.includes('sideMenuProviderOf(target)')
  && /provider === null \? \[\] : provider\(\)/u.test(pluginText)
  && /import \{[^}]*sideMenuProviderOf[^}]*\} from '\.\.\/shared\/side-panel\.js'/u.test(pluginText), true)
ok('the plugin body still calls the registration',
  /\n\s+registerSidePreview\(ctx\)\n/u.test(pluginText), true)
ok('the menu kind the panes open is the one the plugin contributes to',
  SIDE_MENU_KIND === 'pdfdeskSide' && /target: SIDE_MENU_KIND/u.test(pluginText), SIDE_MENU_KIND)
ok('reading presence still starts from the plugin body',
  pluginText.includes("ctx.effect(() => startReadingPresence(), 'pdfdesk: reading presence')"), true)

// Runtime: the map the contribution forwards to, with a pane key and a chapter.
const chapterRows = () => [{ id: 'chapter' }]
const paneRows = () => [{ id: 'pane' }]
sideMenuProviders.set('b:c', chapterRows)
sideMenuProviders.set('b:c:pane:0', paneRows)
ok('a pane target resolves its own rows',
  JSON.stringify(sideMenuProviderOf({ bookId: 'b', code: 'c', key: 'b:c:pane:0' })()) === '[{"id":"pane"}]', true)
ok('a keyless target still falls back to the chapter provider',
  JSON.stringify(sideMenuProviderOf({ bookId: 'b', code: 'c' })()) === '[{"id":"chapter"}]', true)
ok('an unmounted chapter resolves nothing', sideMenuProviderOf({ bookId: 'x', code: 'y' }) === null, true)
sideMenuProviders.clear()

/* ---------------------------------------- the ⋯ menu keeps its 文字增强 row -- */
ok('a pane still passes its own menu key',
  /menuKey: `\$\{props\.bookId\}:\$\{props\.code\}:pane:\$\{props\.index\}`/u.test(splitText), true)
ok('a pane still mounts the preview body', /h\(SidePdfView, \{/u.test(splitText), true)
ok('a pane registers its provider under its menu key',
  /sideMenuProviders\.set\(menuKey, provider\)/u.test(sideText), true)
ok('the shared menu still offers 文字增强',
  /id: 'enhance',/u.test(sideText) && /format\('paperEnhance'\)/u.test(sideText)
  && /\[\['off', 'paperEnhanceOff'\]/u.test(sideText), true)
ok('the host-menu fallback survives in the reader chrome',
  /function FallbackMenu\(props\)/u.test(chromeText) && /^ {2}FallbackMenu,$/mu.test(chromeText), true)

/* ------------------------------- the session column uses the host's viewer -- */
const openAt = createText.indexOf('const openPdfInSession = useCallback(')
const openBody = openAt < 0 ? '' : createText.slice(openAt, createText.indexOf('}, [showNotice])', openAt))
ok('the column opens the host file-preview address',
  openAt >= 0 && /const address = `dsh-resource:\/\/file\/session\/\$\{sessionId\}\/\$\{rel\}`/u.test(openBody),
  openBody.slice(0, 200))
ok('the column open always asks for the sidebar destination',
  /sidebar\.openResource\(address, \{ destination: 'sidebar' \}\)/u.test(openBody), openBody.slice(0, 200))
ok('no tab-type address or page parameters of ours remain in the open',
  openBody !== '' && !openBody.includes('sideAddress') && !openBody.includes('params:')
  && !openBody.includes('chapterRow'), openBody.slice(0, 200))
ok('the session path no longer probes the tab registry',
  !createText.includes('sideTabsReady') && !createText.includes('sidebarRightTabs')
  && !createText.includes('sideTabAvailable') && !createText.includes('sideAddress('), true)

/* ---------------------------------------------- the dead components are gone -- */
ok('the blank right-column editor and its chip are gone',
  !/function BlankSideView\s*\(/u.test(blanksText) && !/function BlankSideTitle\s*\(/u.test(blanksText)
  && !blanksText.includes('BlankSideView') && !blanksText.includes('BlankSideTitle'), true)
ok('nothing in the blank module still imports the side address space',
  !blanksText.includes('shared/side-panel.js') && !blanksText.includes('clientContext'), true)
ok('the sheet editor the modal and a pane share survives',
  /function BlankView\(props\)/u.test(blanksText) && /function BlankPane\(props\)/u.test(blanksText)
  && /function ChapterBlanks\(props\)/u.test(blanksText), true)
ok('the reader chrome drops the tab chip title',
  !/function SideTitle\s*\(/u.test(chromeText) && !/^ {2}SideTitle,$/mu.test(chromeText), true)
ok('no module still names the removed right-column components',
  !/BlankSideView|BlankSideTitle/u.test(splitText + sideText + pluginText + chromeText + blanksText)
  && !/\bSideTitle\b/u.test(splitText + sideText + pluginText + blanksText), true)

/* ------------------------------------------------------------- what is kept -- */
// The address space and the tab-kind constants stay in `shared/side-panel.js`:
// the docs and the splits still describe them, and only the registration move
// is this slice's business.
ok('the address space is kept in the shared module',
  /const SIDE_TAB_ID = 'dsh-pdf-workbench\/pdf'/u.test(panelText)
  && /const SIDE_TAB_KIND = 'pdfdesk-pdf'/u.test(panelText)
  && /const SIDE_MENU_KIND = 'pdfdeskSide'/u.test(panelText)
  && /function sideMenuProviderOf\(target\)/u.test(panelText), true)
ok('the retired locale keys are kept (deleting them is a contract change)',
  localeText.includes("sideTabTitle:")
  && localeText.includes("sideOpenInDesk:")
  && localeText.includes("blankTitle:")
  && localeText.includes("sideForeign:"), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SIDE RETIRE FAILED (${failures})`)
  process.exit(1)
}
console.log('side retire ok')
