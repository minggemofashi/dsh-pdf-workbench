/**
 * Static guard: a page must destructure every name its domain hook returns and
 * the page actually reads.
 *
 * Why this exists. The S57 refactor moved the page's logic into ten domain
 * hooks, and each move can fail in a way no existing guard sees: the hook
 * returns a name, the page still reads it, but the `const { … } = useHook(…)`
 * list does not take it. ESM sees a free variable, esbuild leaves it alone,
 * `node --check` only parses, and the whole panel dies the first time that
 * branch of `useWorkbench` runs — exactly how `openBook is not defined` (the
 * shelf page) shipped twice. `deep-render.mjs` renders only the first screen
 * (catalogue still null), so it never reaches the shelf branch; the cross-module
 * checker only reports names owned by *another* file, and `openBook` is a local
 * inside `navigation.js`.
 *
 * Two findings:
 *   1. `missing-binding` — the hook returns `name`, the page reads `name`, the
 *      destructure list omits it. This is the crash.
 *   2. `stale-binding` — the page destructures `name` but the hook no longer
 *      returns it. This is a silent `undefined`.
 *
 * The same edge exists between the page and its three panes, so the script also
 * checks that surface:
 *   3. `missing-prop` — a pane destructures a name `paneProps` does not carry
 *      (the pane sees `undefined`).
 *   4. `free-page-name` — a pane reads a name that lives in the page's scope but
 *      never destructured it from `paneProps`. This is the S57-FIX1 class
 *      (`body` / `bookWizard` / `setEnvPrompt`), a `ReferenceError` on render.
 *
 * Deliberately narrow: only hooks imported from a relative module that exports
 * `export function <hook>` (the ten `features/*` domain hooks) are checked, so
 * shared utilities and future non-hook destructures cannot produce noise. Pane
 * names are only flagged when the page actually declares or imports the same
 * name, so ordinary pane locals are never reported.
 *
 * usage: node scripts/check-hook-bindings.mjs
 * exit: 0 = clean, 1 = findings
 * @module dsh-pdf-workbench/scripts/check-hook-bindings
 */
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { clientFiles } from './client-source.mjs'
import { declaredNames, stripCommentsAndStrings } from './check-client-modules.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE = join(root, 'src', 'client', 'app', 'use-workbench.js')

/**
 * Split on commas that sit at bracket depth zero. The hook return objects are
 * shallow, but a value may be a call or a conditional.
 * @param {string} text - object body without the outer braces.
 * @returns {string[]} the top-level parts.
 */
function splitTopLevel(text) {
  const parts = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '(' || character === '[' || character === '{') depth += 1
    else if (character === ')' || character === ']' || character === '}') depth -= 1
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

/**
 * The names a hook's final `return { … }` block hands back.
 * @param {string} text - one hook module.
 * @returns {{ names: string[], dynamic: boolean, found: boolean, line: number }}
 *   `dynamic` is true when a spread makes the returned set unknowable.
 */
export function hookReturnNames(text) {
  const code = stripCommentsAndStrings(text)
  const at = code.lastIndexOf('return {')
  if (at < 0) return { names: [], dynamic: false, found: false, line: 0 }
  const open = code.indexOf('{', at)
  let depth = 0
  let end = -1
  for (let index = open; index < code.length; index += 1) {
    if (code[index] === '{') depth += 1
    else if (code[index] === '}') {
      depth -= 1
      if (depth === 0) { end = index; break }
    }
  }
  if (end < 0) return { names: [], dynamic: false, found: false, line: 0 }
  const names = []
  let dynamic = false
  for (const part of splitTopLevel(code.slice(open + 1, end))) {
    const entry = part.trim()
    if (entry === '') continue
    if (entry.startsWith('...')) { dynamic = true; continue }
    const key = entry.split(':')[0].split('=')[0].trim()
    if (/^[A-Za-z_$][\w$]*$/u.test(key)) names.push(key)
  }
  return { names, dynamic, found: true, line: code.slice(0, at).split('\n').length }
}

/**
 * Resolve the page's relative imports: local name → absolute module path.
 * @param {string} pageText - the page source.
 * @param {string} pagePath - absolute path of the page, for `resolve`.
 * @returns {Map<string, string>} binding name → absolute module path.
 */
export function importMap(pageText, pagePath) {
  const map = new Map()
  for (const match of pageText.matchAll(/^import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\*\s+as\s+([A-Za-z_$][\w$]*)|(\{[\s\S]*?\}))?\s*from\s+['"]([^'"\r\n]+)['"]/gmu)) {
    const source = match[4]
    if (!source.startsWith('.')) continue
    const target = resolve(dirname(pagePath), source)
    if (match[1] !== undefined) map.set(match[1], target)
    if (match[2] !== undefined) map.set(match[2], target)
    if (match[3] !== undefined) {
      for (const part of match[3].slice(1, -1).split(',')) {
        const pieces = part.trim().split(/\s+as\s+/u)
        const name = (pieces[1] ?? pieces[0]).trim()
        if (/^[A-Za-z_$][\w$]*$/u.test(name)) map.set(name, target)
      }
    }
  }
  return map
}

/**
 * Every `const { … } = useXxx(…)` in the page.
 * @param {string} pageText - `app/use-workbench.js`.
 * @returns {{ hook: string, names: string[], line: number }[]} the bindings.
 */
export function pageBindings(pageText) {
  const bindings = []
  for (const match of pageText.matchAll(/\bconst\s*\{([\s\S]*?)\}\s*=\s*(use[A-Z][\w$]*)\s*\(/gu)) {
    const names = []
    for (const part of match[1].split(',')) {
      const head = part.trim().split('=')[0].trim()
      const name = head.includes(':') ? head.split(':').pop().trim() : head
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.push(name)
    }
    bindings.push({ hook: match[2], names, line: pageText.slice(0, match.index).split('\n').length })
  }
  return bindings
}

/** First line where each identifier is read as a value (not a key/property). */
function usageIndex(code) {
  const index = new Map()
  const lines = code.split('\n')
  for (let line = 0; line < lines.length; line += 1) {
    for (const match of lines[line].matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)/gu)) {
      const after = lines[line].slice(match.index + match[1].length).trimStart()
      if (after.startsWith(':')) continue
      if (!index.has(match[1])) index.set(match[1], line + 1)
    }
  }
  return index
}

/**
 * Check one page against the hook modules it imports.
 * @param {{ pageText: string, pagePath?: string, modules: Map<string, string> }} input
 *   `modules` maps an absolute path to that module's text.
 * @returns {{ kind: string, hook: string, name?: string, line: number, file: string, definedIn?: string }[]} findings.
 */
export function checkHookBindings({ pageText, pagePath = PAGE, modules }) {
  const findings = []
  const imports = importMap(pageText, pagePath)
  const code = stripCommentsAndStrings(pageText)
  const bound = new Set([...imports.keys(), ...declaredNames(code)])
  const used = usageIndex(code)
  for (const binding of pageBindings(pageText)) {
    const target = imports.get(binding.hook)
    if (target === undefined) continue
    const text = modules.get(target)
    if (text === undefined) continue
    if (!new RegExp(`^[ ]{0,4}export\\s+function\\s+${binding.hook}\\b`, 'mu').test(text)) continue
    const returned = hookReturnNames(text)
    if (!returned.found) continue
    const names = new Set(binding.names)
    const definedIn = relative(root, target).replace(/\\/gu, '/')
    for (const name of returned.names) {
      if (names.has(name)) continue
      if (bound.has(name)) continue
      const line = used.get(name)
      if (line === undefined) continue
      findings.push({ kind: 'missing-binding', hook: binding.hook, name, line, file: relative(root, pagePath).replace(/\\/gu, '/'), definedIn })
    }
    if (!returned.dynamic) {
      for (const name of names) {
        if (returned.names.includes(name)) continue
        findings.push({ kind: 'stale-binding', hook: binding.hook, name, line: binding.line, file: relative(root, pagePath).replace(/\\/gu, '/'), definedIn })
      }
    }
  }
  return findings
}

/** Names a module imports, regardless of where they come from. */
export function importedNames(text) {
  const names = new Set()
  for (const match of text.matchAll(/^import\s+([\s\S]*?)\s+from\s+['"][^'"\r\n]+['"]/gmu)) {
    const clause = match[1]
    const at = /^([A-Za-z_$][\w$]*)/u.exec(clause)
    if (at !== null) names.add(at[1])
    const namespace = /\*\s+as\s+([A-Za-z_$][\w$]*)/u.exec(clause)
    if (namespace !== null) names.add(namespace[1])
    const braces = /\{([\s\S]*)\}/u.exec(clause)
    if (braces !== null) {
      for (const part of braces[1].split(',')) {
        const pieces = part.trim().split(/\s+as\s+/u)
        const name = (pieces[1] ?? pieces[0]).trim()
        if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
      }
    }
  }
  return names
}

/**
 * The keys the page's `paneProps` object literal carries.
 * @param {string} pageText - `app/use-workbench.js`.
 * @returns {{ keys: Set<string>, dynamic: boolean, found: boolean }} the surface.
 */
export function panePropsKeys(pageText) {
  const marker = pageText.indexOf('const paneProps = {')
  if (marker < 0) return { keys: new Set(), dynamic: false, found: false }
  const code = stripCommentsAndStrings(pageText)
  const open = code.indexOf('{', marker)
  let depth = 0
  let end = -1
  for (let index = open; index < code.length; index += 1) {
    if (code[index] === '{') depth += 1
    else if (code[index] === '}') {
      depth -= 1
      if (depth === 0) { end = index; break }
    }
  }
  if (end < 0) return { keys: new Set(), dynamic: false, found: false }
  const keys = new Set()
  let dynamic = false
  for (const part of splitTopLevel(code.slice(open + 1, end))) {
    const entry = part.trim()
    if (entry === '') continue
    if (entry.startsWith('...')) { dynamic = true; continue }
    const key = entry.split(':')[0].trim()
    if (/^[A-Za-z_$][\w$]*$/u.test(key)) keys.add(key)
  }
  return { keys, dynamic, found: true }
}

/**
 * The names a pane destructures from its `paneProps` parameter.
 * @param {string} text - one `app/panes/*.js` module.
 * @returns {{ names: string[], line: number, found: boolean }} the binding.
 */
export function paneBindings(text) {
  const end = text.indexOf('} = paneProps')
  if (end < 0) return { names: [], line: 0, found: false }
  const start = text.lastIndexOf('const {', end)
  if (start < 0) return { names: [], line: 0, found: false }
  const names = []
  for (const part of text.slice(start + 'const {'.length, end).split(',')) {
    const head = part.trim().split('=')[0].trim()
    const name = head.includes(':') ? head.split(':').pop().trim() : head
    if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.push(name)
  }
  return { names, line: text.slice(0, start).split('\n').length, found: true }
}

/**
 * Check the page → pane edge: the props surface and page-scope free variables.
 * @param {{ pageText: string, panes: Map<string, string> }} input - pane path → text.
 * @returns {{ kind: string, name?: string, line: number, file: string }[]} findings.
 */
export function checkPaneBindings({ pageText, panes }) {
  const findings = []
  const props = panePropsKeys(pageText)
  const pageCode = stripCommentsAndStrings(pageText)
  const pageNames = new Set([...importedNames(pageText), ...declaredNames(pageCode)])
  for (const [path, text] of panes) {
    const file = relative(root, path).replace(/\\/gu, '/')
    if (!props.found) {
      findings.push({ kind: 'missing-pane-props', line: 0, file })
      continue
    }
    const binding = paneBindings(text)
    const code = stripCommentsAndStrings(text)
    // A pane without a destructure is unusual but must still be scanned for
    // page-scope names: that is exactly the S57-FIX1 shape.
    const bound = new Set([...importedNames(text), ...declaredNames(code), ...binding.names, 'paneProps'])
    for (const name of binding.names) {
      if (props.dynamic || props.keys.has(name)) continue
      findings.push({ kind: 'missing-prop', name, line: binding.line, file })
    }
    for (const [name, line] of usageIndex(code)) {
      if (!pageNames.has(name) || bound.has(name)) continue
      findings.push({ kind: 'free-page-name', name, line, file })
    }
  }
  return findings
}

/** Read the page and every client module from disk. */
function readInput() {
  const pageText = readFileSync(PAGE, 'utf8')
  const modules = new Map()
  for (const path of clientFiles()) modules.set(path, readFileSync(path, 'utf8'))
  return { pageText, pagePath: PAGE, modules }
}

/* ------------------------------------------------------------------- cli -- */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { pageText, pagePath, modules } = readInput()
  const findings = checkHookBindings({ pageText, pagePath, modules })
  for (const finding of findings) {
    if (finding.kind === 'missing-binding') {
      console.log(`${finding.file}:${finding.line}  ${finding.name}  (returned by ${finding.hook}, not destructured — ${finding.definedIn})`)
    } else {
      console.log(`${finding.file}:${finding.line}  ${finding.name}  (destructured from ${finding.hook} but it no longer returns the name — ${finding.definedIn})`)
    }
  }
  const paneFiles = [...modules.keys()].filter(path => /[\\/]app[\\/]panes[\\/][^\\/]+\.js$/u.test(path))
  const paneFindings = checkPaneBindings({ pageText, panes: new Map(paneFiles.map(path => [path, modules.get(path)])) })
  for (const finding of paneFindings) {
    if (finding.kind === 'missing-prop') {
      console.log(`${finding.file}:${finding.line}  ${finding.name}  (pane destructures it but paneProps has no such key)`)
    } else if (finding.kind === 'free-page-name') {
      console.log(`${finding.file}:${finding.line}  ${finding.name}  (page-scope name read without destructuring it from paneProps)`)
    } else {
      console.log(`${finding.file}  (the page has no \`const paneProps = { … }\`)`)
    }
  }
  const bindings = pageBindings(pageText)
  const total = findings.length + paneFindings.length
  const props = panePropsKeys(pageText)
  console.log(total === 0
    ? `workbench bindings ok (${bindings.length} hooks, ${bindings.reduce((sum, item) => sum + item.names.length, 0)} names; ${paneFiles.length} panes, ${props.keys.size} props)`
    : `${total} unbound name(s)`)
  process.exit(total === 0 ? 0 : 1)
}
