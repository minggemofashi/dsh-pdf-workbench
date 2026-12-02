/**
 * Static guard: the browser half and the Host half must not have import cycles.
 *
 * esbuild tolerates a cycle, so a bad one only shows up at run time as a
 * `Cannot access 'X' before initialization` (TDZ) — exactly the kind of failure
 * the other gates cannot see.
 *
 * usage:
 *   node scripts/check-imports.mjs            # report cycles, exit 1 if any
 *   node scripts/check-imports.mjs --verbose  # also print the edge count
 * exit: 0 = acyclic, 1 = at least one cycle
 * @module dsh-pdf-workbench/scripts/check-imports
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every `.js` file under a directory, recursively. */
export function jsFiles(directory) {
  const out = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) out.push(...jsFiles(full))
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

/**
 * Resolve one import specifier to a file in this tree, or `null` when it points
 * outside it (a package, or a file we do not ship).
 * @param {string} from - absolute path of the importing file.
 * @param {string} specifier - the `from '…'` text.
 * @returns {string|null} absolute path of the target file.
 */
function resolveImport(from, specifier) {
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(from), specifier)
  const candidates = [base, `${base}.js`, join(base, 'index.js')]
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // not this one
    }
  }
  return null
}

/**
 * Build the import graph for a set of files.
 * @param {string[]} files - absolute paths.
 * @returns {Map<string, string[]>} file → files it imports.
 */
export function importGraph(files) {
  const known = new Set(files)
  const graph = new Map()
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const edges = []
    for (const match of text.matchAll(/^\s*(?:import|export)\s[^'"\n]*?from\s+['"]([^'"]+)['"]/gmu)) {
      const target = resolveImport(file, match[1])
      if (target !== null && known.has(target)) edges.push(target)
    }
    graph.set(file, [...new Set(edges)])
  }
  return graph
}

/**
 * Every cycle in a directed graph, as a list of node chains.
 * @param {Map<string, string[]>} graph - adjacency.
 * @returns {string[][]} one entry per cycle (first node repeated at the end not included).
 */
export function findCycles(graph) {
  const colour = new Map() // 0 = unvisited, 1 = on stack, 2 = done
  const stack = []
  const cycles = []
  const seen = new Set()

  const visit = node => {
    colour.set(node, 1)
    stack.push(node)
    for (const next of graph.get(node) ?? []) {
      const state = colour.get(next) ?? 0
      if (state === 1) {
        const start = stack.indexOf(next)
        const cycle = stack.slice(start)
        const key = [...cycle].sort().join('>')
        if (!seen.has(key)) {
          seen.add(key)
          cycles.push(cycle)
        }
      } else if (state === 0) {
        visit(next)
      }
    }
    stack.pop()
    colour.set(node, 2)
  }

  for (const node of graph.keys()) if ((colour.get(node) ?? 0) === 0) visit(node)
  return cycles
}

/** Read the two source halves and return the cycles among them. */
export function findImportCycles() {
  const files = [...jsFiles(join(root, 'src/client')), ...jsFiles(join(root, 'src/host'))]
  const graph = importGraph(files)
  return { files, graph, cycles: findCycles(graph) }
}

/* ------------------------------------------------------------------- cli -- */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { files, graph, cycles } = findImportCycles()
  const verbose = process.argv.includes('--verbose')
  const edges = [...graph.values()].reduce((total, list) => total + list.length, 0)
  if (verbose) console.log(`modules: ${files.length}, edges: ${edges}`)
  if (cycles.length > 0) {
    for (const cycle of cycles) {
      console.log(`cycle: ${cycle.map(file => relative(root, file).replace(/\\/gu, '/')).join(' → ')} → ${relative(root, cycle[0]).replace(/\\/gu, '/')}`)
    }
    console.log(`${cycles.length} import cycle(s) in ${files.length} modules`)
    process.exitCode = 1
  } else {
    console.log(`imports acyclic (${files.length} modules, ${edges} edges)`)
  }
}
