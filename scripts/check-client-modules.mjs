/**
 * Static guard: a browser-half module must not use a name that lives in
 * another module without importing it.
 *
 * The build cannot see this: `src/client` is ESM, so an undeclared name is a
 * free variable, esbuild leaves it alone, and it only fails when the code runs
 * (`SHELF_TOP_PREFIX is not defined`). The same gap hid a missing
 * `import React` after the kit move. This checker closes it by collecting what
 * each file imports or declares, then reporting identifiers that are declared
 * somewhere else in `src/client` but not in this file.
 *
 * usage: node scripts/check-client-modules.mjs
 * exit: 0 = clean, 1 = findings
 * @module dsh-pdf-workbench/scripts/check-client-modules
 */
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { clientFiles } from './client-source.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** JavaScript keywords that are never references. */
const KEYWORDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else',
  'export', 'extends', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new',
  'return', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
  'async', 'await', 'of', 'static', 'get', 'set', 'from', 'as', 'true', 'false', 'null', 'undefined',
])

/** Globals every browser-half module may use without importing anything. */
const GLOBALS = new Set([
  'Array', 'ArrayBuffer', 'Blob', 'Boolean', 'Date', 'Error', 'Event', 'File', 'FileReader', 'Intl',
  'JSON', 'Map', 'Math', 'Number', 'Object', 'Promise', 'Proxy', 'Reflect', 'RegExp', 'ResizeObserver',
  'Set', 'String', 'Symbol', 'TextDecoder', 'TextEncoder', 'URL', 'URLSearchParams', 'Uint8Array',
  'AbortController', 'Image', 'CustomEvent', 'MutationObserver', 'IntersectionObserver', 'DOMParser',
  'XMLSerializer', 'console', 'document', 'window', 'navigator', 'localStorage', 'fetch', 'require',
  'module', 'exports', 'process', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'atob', 'btoa', 'performance',
  'structuredClone', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'NaN', 'Infinity', 'globalThis', 'queueMicrotask',
  'crypto', 'CanvasRenderingContext2D', 'OffscreenCanvas', 'createImageBitmap', 'matchMedia',
  'HTMLElement', 'Node', 'Element', 'Headers', 'Request', 'Response', 'FormData', 'Path2D',
])

/**
 * Blank out comments and string literals, keeping newlines so line numbers hold.
 * Template literals keep their `${ … }` expressions: those are code.
 * @param {string} text - one source file.
 * @returns {string} the same length, with comment/string bytes replaced by spaces.
 */
export function stripCommentsAndStrings(text) {
  const out = [...text]
  const blank = index => { if (out[index] !== '\n' && out[index] !== '\r') out[index] = ' ' }
  let index = 0
  while (index < text.length) {
    const character = text[index]
    const next = text[index + 1]
    if (character === '/' && next === '/') {
      while (index < text.length && text[index] !== '\n') { blank(index); index += 1 }
      continue
    }
    if (character === '/' && next === '*') {
      blank(index); blank(index + 1); index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) { blank(index); index += 1 }
      blank(index); blank(index + 1); index += 2
      continue
    }
    if (character === '\'' || character === '"') {
      const quote = character
      blank(index); index += 1
      while (index < text.length) {
        const current = text[index]
        if (current === '\\') { blank(index); blank(index + 1); index += 2; continue }
        blank(index); index += 1
        if (current === quote) break
      }
      continue
    }
    if (character === '`') {
      blank(index); index += 1
      let depth = 0
      while (index < text.length) {
        const current = text[index]
        if (current === '\\') { blank(index); blank(index + 1); index += 2; continue }
        if (depth === 0 && current === '`') { blank(index); index += 1; break }
        if (depth === 0 && current === '$' && text[index + 1] === '{') {
          // Keep `${` and `}` so the expression inside is scanned as code.
          index += 2
          depth = 1
          continue
        }
        if (depth > 0) {
          if (current === '{') depth += 1
          else if (current === '}') {
            depth -= 1
            index += 1
            continue
          }
          index += 1
          continue
        }
        blank(index)
        index += 1
      }
      continue
    }
    index += 1
  }
  return out.join('')
}

/** Names a file imports. Runs on the raw text: stripping would eat the quotes. */
function importedNames(code) {
  const names = new Set()
  // Anchored at the line start: every import statement starts there, and a
  // lazy scan that could start at any `import(` in the body is quadratic on a
  // 1.3 MB file.
  for (const match of code.matchAll(/^import\s+([\s\S]*?)\s+from\s+['"][^'"\r\n]+['"]/gmu)) {
    const clause = match[1]
    const defaultMatch = /^([A-Za-z_$][\w$]*)/u.exec(clause)
    if (defaultMatch !== null) names.add(defaultMatch[1])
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
 * Names a file declares at its top level (0 or 4 spaces, the two layouts this
 * tree uses). Used to decide who *owns* a name across modules.
 */
export function topLevelNames(code) {
  const names = new Set()
  for (const match of code.matchAll(/^(?: {4})?(?:export\s+)?(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gmu)) {
    names.add(match[1])
  }
  for (const match of code.matchAll(/^(?: {4})?(?:export\s+)?(?:const|let|var)\s*\{([^}]*)\}/gmu)) {
    for (const part of match[1].split(',')) {
      const name = part.split(':').pop().split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  for (const match of code.matchAll(/^(?: {4})?(?:export\s+)?(?:const|let|var)\s*\[([^\]]*)\]/gmu)) {
    for (const part of match[1].split(',')) {
      const name = part.split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  return names
}

/**
 * Every name a file binds, nested locals included. Used only to suppress
 * findings: a local `const h = entry.height` is not a missing import.
 * @param {string} code - stripped source.
 * @returns {Set<string>} bound names.
 */
export function declaredNames(code) {
  const names = topLevelNames(code)
  for (const match of code.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gu)) names.add(match[1])
  for (const match of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.split(':').pop().split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  for (const match of code.matchAll(/\b(?:const|let|var)\s*\[([^\]]*)\]/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  for (const match of code.matchAll(/function\s*[A-Za-z_$\w]*\s*\(([^)]*)\)/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.split('=')[0].trim().replace(/^\.\.\./u, '')
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  for (const match of code.matchAll(/\(([^()]*)\)\s*=>/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  for (const match of code.matchAll(/(?:^|[^\w$])([A-Za-z_$][\w$]*)\s*=>/gu)) names.add(match[1])
  for (const match of code.matchAll(/catch\s*\(([^)]*)\)/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.trim()
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  return names
}

/**
 * Report identifiers a file uses that live in another client file.
 * @param {{ path: string, text: string }[]} files - the browser half's modules.
 * @returns {{ file: string, line: number, name: string, definedIn: string[] }[]} findings.
 */
export function findUndeclared(files) {
  const declaredBy = new Map()
  const perFile = []
  for (const file of files) {
    const stripped = stripCommentsAndStrings(file.text)
    const imports = importedNames(file.text)
    const owners = new Set([...imports, ...topLevelNames(stripped)])
    const bound = new Set([...imports, ...declaredNames(stripped)])
    perFile.push({ path: file.path, stripped, bound })
    for (const name of owners) {
      const list = declaredBy.get(name) ?? []
      list.push(file.path)
      declaredBy.set(name, list)
    }
  }

  const findings = []
  for (const file of perFile) {
    // React is a package import, not a name declared in this tree, so the
    // cross-module scan cannot see it; a module that writes `React.` without
    // importing it fails the same way (`React is not defined`).
    if (/React\s*\./u.test(file.stripped) && !/^import\s+React\b/mu.test(file.stripped) && !/^import\s+\*\s+as\s+React\b/mu.test(file.stripped)) {
      const line = file.stripped.split('\n').findIndex(text => /React\s*\./u.test(text)) + 1
      findings.push({
        file: relative(root, file.path).replace(/\\/gu, '/'),
        line,
        name: 'React',
        definedIn: ['react (package)'],
      })
    }
    const lines = file.stripped.split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      for (const match of lines[index].matchAll(/\b([A-Za-z_$][\w$]*)\b/gu)) {
        const name = match[1]
        if (KEYWORDS.has(name) || GLOBALS.has(name) || file.bound.has(name)) continue
        // `box.h` is a property, not a reference to the module's `h`.
        const before = lines[index].slice(0, match.index).trimEnd()
        if (before.endsWith('.')) continue
        const owners = declaredBy.get(name)
        if (owners === undefined) continue
        const others = owners.filter(owner => owner !== file.path)
        if (others.length === 0) continue
        findings.push({
          file: relative(root, file.path).replace(/\\/gu, '/'),
          line: index + 1,
          name,
          definedIn: [...new Set(others.map(owner => relative(root, owner).replace(/\\/gu, '/')))],
        })
      }
    }
  }
  return findings
}

/** Read the browser half from disk. */
function readFiles() {
  return clientFiles().map(file => ({ path: file, text: readFileSync(file, 'utf8') }))
}

/* ------------------------------------------------------------------- cli -- */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const findings = findUndeclared(readFiles())
  const byFile = new Map()
  for (const finding of findings) {
    const list = byFile.get(finding.file) ?? []
    list.push(finding)
    byFile.set(finding.file, list)
  }
  for (const [file, list] of byFile) {
    for (const finding of list) {
      console.log(`${file}:${finding.line}  ${finding.name}  (declared in ${finding.definedIn.join(', ')})`)
    }
  }
  console.log(findings.length === 0
    ? `client modules ok (${readFiles().length} files, no cross-module free variables)`
    : `${findings.length} undeclared cross-module reference(s) in ${byFile.size} file(s)`)
  process.exit(findings.length === 0 ? 0 : 1)
}
