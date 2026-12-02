/**
 * Route-module hygiene: every name a domain module uses must be imported there
 * or received from the route context — a moved `if (path === …)` block cannot
 * quietly reach back into `routes.js`.
 *
 *   node scripts/check-routes.mjs
 *
 * Exit codes: 0 = clean, 1 = a module uses a name it does not have.
 *
 * The check exists because a pure text move is easy to verify syntactically and
 * hard to verify semantically: `node --check` cannot see that `backupSummary`
 * is now one file away, and the end-to-end tests only cover the routes they
 * happen to call.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const routesFile = join(root, 'src', 'host', 'routes.js')
const routesDir = join(root, 'src', 'host', 'routes')

/** Names one `import { … } from '…'` statement brings into a module. */
function importNames(source) {
  const names = new Map()
  for (const match of source.matchAll(/^import \{([^}]+)\} from '([^']+)'/gmu)) {
    const sourcePath = match[2]
    for (const part of match[1].split(',')) {
      const trimmed = part.trim()
      if (trimmed === '') continue
      const alias = trimmed.split(/\s+as\s+/u)
      names.set(alias[alias.length - 1].trim(), sourcePath)
    }
  }
  return names
}

/** Names declared at the top level of a module (imports excluded). */
function localNames(source) {
  return scopedNames(source, /^(?:export\s+)?/gmu)
}

/** Names declared anywhere in a module, including inside a handler. */
function declaredNames(source) {
  return scopedNames(source, /^\s*(?:export\s+)?/gmu)
}

/** Declarations matching a line prefix pattern. */
function scopedNames(source, prefix) {
  const names = new Set()
  const pattern = new RegExp(`${prefix.source}(?:async\\s+)?function\\s+([A-Za-z_$][\\w$]*)`, 'gmu')
  for (const match of source.matchAll(pattern)) names.add(match[1])
  const constPattern = new RegExp(`${prefix.source}(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)`, 'gmu')
  for (const match of source.matchAll(constPattern)) names.add(match[1])
  const classPattern = new RegExp(`${prefix.source}class\\s+([A-Za-z_$][\\w$]*)`, 'gmu')
  for (const match of source.matchAll(classPattern)) names.add(match[1])
  // Destructuring: `const { a, b: c } = context`.
  const destructure = new RegExp(`${prefix.source}(?:const|let)\\s*\\{([^}]+)\\}\\s*=`, 'gmu')
  for (const match of source.matchAll(destructure)) {
    for (const part of match[1].split(',')) {
      const trimmed = part.trim()
      if (trimmed === '') continue
      names.add(trimmed.split(':').pop().trim())
    }
  }
  return names
}

/** Names bound by a function (or arrow) parameter list anywhere in a module. */
function parameterNames(source) {
  const names = new Set()
  const lists = [
    ...source.matchAll(/function\s*[A-Za-z_$]*\s*\(([^)]*)\)/gu),
    ...source.matchAll(/\(([^)]*)\)\s*=>/gu),
  ]
  for (const match of lists) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/[:=]/u)[0].trim().replace(/^\.\.\./u, '')
      if (/^[A-Za-z_$][\w$]*$/u.test(name)) names.add(name)
    }
  }
  return names
}

/** The keys returned by `createRouteContext` in `routes/context.js`. */
function contextNames() {
  const file = join(routesDir, 'context.js')
  const source = readFileSync(file, 'utf8')
  const start = source.lastIndexOf('\n  return {')
  if (start < 0) return new Set()
  const end = source.indexOf('\n  }', start)
  const body = source.slice(start, end)
  const names = new Set()
  for (const match of body.matchAll(/^\s{4}([A-Za-z_$][\w$]*),?$/gmu)) names.add(match[1])
  return names
}

const routesSource = readFileSync(routesFile, 'utf8')
const hostImports = importNames(routesSource)
const hostModules = new Set([...hostImports.keys()])
const hostLocals = localNames(routesSource)
const context = contextNames()

const files = readdirSync(routesDir).filter(name => name.endsWith('.js') && name !== 'router.js')
const exports = new Map()
const sources = new Map()
const declared = new Set()
for (const file of files) {
  const source = readFileSync(join(routesDir, file), 'utf8')
  sources.set(file, source)
  for (const match of source.matchAll(/^\s*export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][\w$]*)/gmu)) {
    exports.set(match[1], file)
  }
  // Every top-level declaration of any module counts as "this name exists in
  // the Host"; using it without importing it is still a bug, even when the
  // module that declares it does not export it.
  for (const name of localNames(source)) declared.add(name)
}

/** Source with block comments and whole-line comments removed. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '')
}

const problems = []
for (const file of files) {
  const source = sources.get(file)
  const code = withoutComments(source)
  const own = new Set([...importNames(source).keys(), ...declaredNames(source), ...parameterNames(source)])
  const known = new Set([...hostModules, ...hostLocals, ...context, ...declared])
  for (const name of known) {
    if (own.has(name)) continue
    if (!new RegExp(`\\b${name}\\b`, 'u').test(code)) continue
    const definedIn = exports.get(name)
    problems.push(`${file}: uses \`${name}\`${definedIn === undefined ? '' : ` (defined in routes/${definedIn})`} without importing it or taking it from the context`)
  }
}

/* A name a module takes from the context must actually be provided there. */
for (const file of files) {
  const match = /const \{([^}]+)\} = context/u.exec(sources.get(file))
  if (match === null) continue
  for (const part of match[1].split(',')) {
    const name = part.trim()
    if (name !== '' && !context.has(name)) problems.push(`${file}: takes \`${name}\` from the context, but routes.js does not provide it`)
  }
}

/* Every domain factory must be registered with the router. */
for (const [name, file] of exports) {
  if (!/^create[A-Z]\w*Routes$/u.test(name)) continue
  if (!new RegExp(`router\\.add\\(${name}\\(context\\)\\)`, 'u').test(routesSource)) {
    problems.push(`${file}: ${name} is not registered in routes.js`)
  }
}

if (problems.length > 0) {
  console.error(`route modules use ${problems.length} name(s) they do not have:`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log(`route modules ok (${files.length} files, ${context.size} context names)`)
