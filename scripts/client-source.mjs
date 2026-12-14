/**
 * The browser half as one string, for the scripts and tests that scan its text.
 *
 * Phase 2.2 turns `src/client/entry.js` into a tree of feature modules. The
 * static guards (the architecture snapshot, and the outside-the-repo tests that
 * lift functions out of the source) must keep working across that split, so
 * they read the **whole source tree** instead of one file:
 *
 *   - `src/client/**\/*.js`, sorted by path, joined with a blank line;
 *   - before Phase 2.2 starts, that is just `src/client/entry.js`;
 *   - before the build step existed, it was the shipped `client.js`.
 *
 * Use this instead of hard-coding `src/client/entry.js`.
 *
 * @module dsh-pdf-workbench/scripts/client-source
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The modules both halves of the plugin share, in a stable order.
 *
 * Phase 1 put the tree in `src/host/domain/shelf-tree.js`; Phase 2 added the
 * client build, so the browser can import the very same file instead of
 * re-deriving children, chains and moves. The math-delimiter normaliser moved
 * there later, for the same reason: the Host HTML renderer and the chat
 * renderer must agree on `\(…\)` / `\[…\]`. They are not under `src/client`,
 * but they are part of the browser half's source: the artifact stamp must
 * cover them, or editing one would leave a stale `client.js`.
 */
const SHARED_DOMAIN = () => [
  join(root, 'src', 'host', 'domain', 'shelf-tree.js'),
  join(root, 'src', 'host', 'domain', 'math-delimiters.js'),
]

/** Every source file of the browser half, entry first, in a stable order. */
export function clientFiles() {
  const dir = join(root, 'src', 'client')
  if (!existsSync(dir)) return [join(root, 'client.js')]
  const files = []
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((left, right) => (left.name < right.name ? -1 : 1))) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.js')) files.push(path)
    }
  }
  walk(dir)
  const entry = join(dir, 'entry.js')
  const ordered = files.includes(entry) ? [entry, ...files.filter(file => file !== entry)] : files
  const shared = SHARED_DOMAIN().filter(path => existsSync(path))
  return [...ordered, ...shared]
}

/** The browser half's source as one string. */
export function clientSource() {
  return clientFiles().map(file => readFileSync(file, 'utf8')).join('\n')
}

/**
 * sha256 over every source file of the browser half, path included.
 *
 * The artifact stamps this instead of hashing `entry.js` alone, so editing a
 * module below it still makes the shipped `client.js` look stale. Paths are
 * relative to `src/client` and use `/`, so the hash is the same on Windows and
 * in CI.
 * @returns {string} hex digest, or '' when the old single-file layout is gone.
 */
export function clientSourceHash() {
  const files = clientFiles()
  if (files.length === 0) return ''
  const hash = createHash('sha256')
  const base = join(root, 'src', 'client')
  for (const file of files) {
    hash.update(relative(base, file).replace(/\\/gu, '/'))
    hash.update('\0')
    hash.update(readFileSync(file))
    hash.update('\0')
  }
  return hash.digest('hex')
}
