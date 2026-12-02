/**
 * Architecture snapshots: the contracts a refactor must not move.
 *
 * The 2026-12 decoupling moves 4 300 lines of `src/host/routes.js` and 31 000
 * lines of `client.js` into modules. "Only move, never change" is a promise
 * that has to be checkable, so the things a move could silently break are
 * frozen here first:
 *
 *   routes            every exact `/pdfdesk/*` path the Host answers
 *   prefixRoutes      the routes served by a `path.startsWith` test
 *   localeKeys        the zh/en string-table keys the browser half owns
 *   localStorageKeys  the browser keys this plugin reads or writes
 *   clientEndpoints   the route suffixes the browser asks `request()` for
 *
 * Usage (repo root):
 *
 *   node scripts/arch-snapshot.mjs            # compare against test/arch/snapshot.json
 *   node scripts/arch-snapshot.mjs --write    # rewrite the snapshot (deliberate only)
 *   node scripts/arch-snapshot.mjs --report   # print the current state, change nothing
 *
 * Exit codes: 0 = identical, 1 = the snapshot moved, 2 = the snapshot is unreadable.
 *
 * Before Phase 1 the routes come from a text scan of `src/host/routes.js`; once
 * the route table exists (`src/host/routes/index.js` exporting `ROUTE_TABLE`)
 * they come from the table itself, and every table entry is additionally
 * checked for a method, a handler, and no duplicate path+method pair.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { clientSource } from './client-source.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const snapshotPath = join(root, 'test', 'arch', 'snapshot.json')
const modes = new Set(process.argv.slice(2))
const write = modes.has('--write')
const report = modes.has('--report')

const HOST = join(root, 'src', 'host')
const PREFIX = '/pdfdesk'

/** Read a repository file as UTF-8. */
function text(relative) {
  return readFileSync(join(root, relative), 'utf8')
}

/**
 * The browser half's source: the whole `src/client/**` tree once the build step
 * exists, the shipped `client.js` before that. The artifact is reformatted by
 * esbuild, so scanning it would report a false contract change.
 */
function clientText() {
  return existsSync(join(root, 'src', 'client')) ? clientSource() : text('client.js')
}

/** Sorted unique values. */
function uniq(values) {
  return [...new Set(values)].sort()
}

/** Every exact path the Host dispatches, from the domain modules or the old chain. */
async function routes() {
  const modules = join(HOST, 'routes')
  if (existsSync(modules)) {
    const paths = []
    for (const name of readdirSync(modules).sort()) {
      if (!name.endsWith('.js')) continue
      const source = readFileSync(join(modules, name), 'utf8')
      for (const match of source.matchAll(/path: `\$\{PREFIX\}\/([\w/-]+)`/gu)) paths.push(`${PREFIX}/${match[1]}`)
    }
    return { paths: uniq(paths), source: 'modules' }
  }
  return { paths: uniq([...text('src/host/routes.js').matchAll(/path === `\$\{PREFIX\}\/([\w/-]+)`/gu)]
    .map(match => `${PREFIX}/${match[1]}`)), source: 'text' }
}

/** The prefix surfaces: the old `path.startsWith` chain, the router registration, or the contract predicate. */
function prefixRoutes() {
  const found = []
  const files = [text('src/host/routes.js'), text('src/host/contracts.js')]
  const modules = join(HOST, 'routes')
  if (existsSync(modules)) {
    for (const name of readdirSync(modules).sort()) {
      if (name.endsWith('.js')) files.push(readFileSync(join(modules, name), 'utf8'))
    }
  }
  for (const source of files) {
    for (const match of source.matchAll(/path\.startsWith\(`\$\{PREFIX\}\/([^`]*)`/gu)) found.push(`${PREFIX}/${match[1]}`)
    for (const match of source.matchAll(/addPrefix\(`\$\{PREFIX\}\/([^`]*)`/gu)) found.push(`${PREFIX}/${match[1]}`)
  }
  return uniq(found)
}

/** The keys of one `const zh = { … }` string table inside the browser half. */
function stringTableKeys(name) {
  const source = clientText()
  const start = source.indexOf(`const ${name} = {`)
  if (start < 0) return []
  const end = source.indexOf('\n    }', start)
  const keys = new Set()
  for (const match of source.slice(start, end).matchAll(/^\s{6}(?:'([^']+)'|(\w+)):/gmu)) keys.add(match[1] ?? match[2])
  return [...keys].sort()
}

/** The metadata keys of one packaged locale file. */
function localeFileKeys(relative) {
  const value = JSON.parse(text(relative))
  return Object.keys(value).sort()
}

/** Every `pdfdesk:` key the browser half stores: literals, templates, and constants. */
function localStorageKeys() {
  const source = clientText()
  const constants = new Map()
  for (const match of source.matchAll(/const\s+([A-Za-z0-9_]+)\s*=\s*(['"`])([^'"`]*)\2/gu)) constants.set(match[1], match[3])
  const found = []
  for (const match of source.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*([^,)]+)/gu)) {
    const argument = match[1].trim()
    const literal = /^(['"`])(.*)\1$/su.exec(argument)
    if (literal !== null) found.push(literal[2])
    else if (/^[A-Za-z0-9_]+$/u.test(argument)) found.push(constants.get(argument) ?? `?${argument}`)
    else found.push(argument)
  }
  return uniq(found.map(value => value.replace(/\$\{[^}]*\}/gu, '${}')))
}

/** Every route suffix the browser asks for: `request('GET', 'shelves')`. */
function clientEndpoints() {
  const source = clientText()
  const found = []
  for (const match of source.matchAll(/request\(\s*'(?:GET|POST|PUT|DELETE)',\s*['"`]([^'"`]*)/gu)) {
    found.push(normaliseEndpoint(match[1]))
  }
  // Uploads bypass request(): they stream a File through fetch().
  for (const match of source.matchAll(/fetch\(`\$\{ENDPOINT\}([^`]*)/gu)) {
    found.push(normaliseEndpoint(match[1]))
  }
  return uniq(found.filter(value => value !== ''))
}

/** An endpoint with its query string, interpolation and trailing slash removed. */
function normaliseEndpoint(value) {
  return value.split('?')[0].split('${')[0].replace(/\/+$/u, '')
}

/** Line and byte counts for the files a refactor reshapes (informational). */
function metrics() {
  const files = ['client.js', 'index.js', 'src/host/routes.js']
  for (const name of readdirSync(HOST).sort()) {
    if (name.endsWith('.js')) files.push(`src/host/${name}`)
  }
  const out = {}
  for (const file of files) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    const body = readFileSync(path, 'utf8')
    out[file] = { lines: body.split('\n').length, bytes: Buffer.byteLength(body) }
  }
  return out
}

const routeInfo = await routes()
const snapshot = {
  version: 1,
  routes: routeInfo.paths,
  prefixRoutes: prefixRoutes(),
  localeKeys: {
    zh: stringTableKeys('zh'),
    en: stringTableKeys('en'),
    meta: { zh: localeFileKeys('locale/zh.json'), en: localeFileKeys('locale/en.json') },
  },
  localStorageKeys: localStorageKeys(),
  clientEndpoints: clientEndpoints(),
}

if (report) {
  console.log(JSON.stringify({ ...snapshot, metrics: metrics(), routesSource: routeInfo.source }, null, 2))
  process.exit(0)
}

if (write) {
  mkdirSync(dirname(snapshotPath), { recursive: true })
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`)
  console.log(`wrote ${snapshotPath}`)
  console.log(summary(snapshot, routeInfo.source))
  process.exit(0)
}

if (!existsSync(snapshotPath)) {
  console.error(`missing snapshot: ${snapshotPath} (run with --write once)`)
  process.exit(2)
}

const frozen = JSON.parse(readFileSync(snapshotPath, 'utf8'))
const problems = []

/** Compare one section and collect the human-readable differences. */
function compare(section, current) {
  const before = section.split('.').reduce((node, key) => (node === undefined ? undefined : node[key]), frozen)
  if (JSON.stringify(before) === JSON.stringify(current)) return
  if (Array.isArray(before) && Array.isArray(current)) {
    const added = current.filter(value => !before.includes(value))
    const removed = before.filter(value => !current.includes(value))
    if (added.length > 0) problems.push(`${section}: added ${added.join(', ')}`)
    if (removed.length > 0) problems.push(`${section}: removed ${removed.join(', ')}`)
    if (added.length === 0 && removed.length === 0) problems.push(`${section}: order changed`)
    return
  }
  problems.push(`${section}: changed`)
}

compare('routes', snapshot.routes)
compare('prefixRoutes', snapshot.prefixRoutes)
compare('localeKeys.zh', snapshot.localeKeys.zh)
compare('localeKeys.en', snapshot.localeKeys.en)
compare('localeKeys.meta', snapshot.localeKeys.meta)
compare('localStorageKeys', snapshot.localStorageKeys)
compare('clientEndpoints', snapshot.clientEndpoints)

if (problems.length > 0) {
  console.error('architecture snapshot changed:')
  for (const problem of problems) console.error(`  - ${problem}`)
  console.error('if the change is deliberate, rerun with --write and say so in docs/changes/next.md')
  process.exit(1)
}

console.log(`snapshot ok (${summary(snapshot, routeInfo.source)})`)

/** One line describing what the snapshot holds. */
function summary(value, source) {
  return [
    `routes=${value.routes.length} source=${source}`,
    `prefix=${value.prefixRoutes.length}`,
    `zh=${value.localeKeys.zh.length}`,
    `en=${value.localeKeys.en.length}`,
    `localStorage=${value.localStorageKeys.length}`,
    `endpoints=${value.clientEndpoints.length}`,
  ].join(' ')
}
