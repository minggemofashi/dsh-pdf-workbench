/**
 * Resolved plugin paths.
 *
 * Everything the plugin reads or writes is named here once, so the routes and
 * the state store never assemble paths themselves. `libraryDir` comes from the
 * bundle patch (or the user's patch layer); the rest derives from it.
 *
 * @module dsh-pdf-workbench/config
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** This module's folder, so the shipped vendor files resolve in a link install. */
const HERE = dirname(fileURLToPath(import.meta.url))

/** The package version, read once for the update check. */
export const PLUGIN_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version ?? '0.0.0')
  } catch {
    return '0.0.0'
  }
})()

/** Default split-library root when the bundle patch names none (a fresh install). */
export const DEFAULT_LIBRARY_DIR = join(homedir(), '数学书库')

/** Folder under the library root that holds the chapter-split PDFs. */
const FRAGMENT_FOLDER = '分片'

/** Folder under the library root that holds the per-chapter produced files. */
const ARTIFACT_FOLDER = '产物'

/** Folder under the library root where the user drops book cover images. */
const COVER_FOLDER = '封面'

/** Index file name under the library root. */
const INDEX_FILE = '索引.json'

/** Plugin data folder name under `$DSH_HOME`. */
const DATA_FOLDER = 'pdfdesk'

/** Share of a session's context window at which "New" starts a continuation. */
export const DEFAULT_RESUME_RATIO = 0.85

/**
 * Expand a leading `~` to the user's home directory.
 * @param {string} value - user-supplied path.
 * @returns {string} the expanded path.
 */
function expandHome(value) {
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
  return value
}

/**
 * Read one optional string config field.
 * @param {Record<string, unknown>} source - raw config mapping.
 * @param {string} key - field name.
 * @returns {string | undefined} the trimmed value, or undefined when absent.
 */
function textField(source, key) {
  const value = source[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * Every path and setting {@link resolveConfig} returns.
 * @typedef {object} ResolvedConfig
 * @property {string} libraryDir - the split-library root.
 * @property {string} fragmentDir - folder holding the chapter-split PDFs.
 * @property {string} artifactDir - folder holding the per-chapter produced files.
 * @property {string} coverDir - folder the user drops book covers into.
 * @property {string} indexPath - the library index file.
 * @property {string} dataDir - this plugin's data folder under `$DSH_HOME`.
 * @property {string} vendorDir - the shipped pdf.js build.
 * @property {string} toolsDir - the shipped toolkit folder.
 * @property {string} samplesDir - the shipped samples folder.
 * @property {number} resumeRatio - context share at which "New" continues.
 * @property {string} [updateProxy] - proxy for the update check, when configured.
 * @property {string} statePath - `state.json`.
 * @property {string} pendingPath - `pending.json`.
 * @property {string} linksPath - `links.json`.
 * @property {string} pressurePath - `pressure.json`.
 * @property {string} shelvesPath - `shelves.json`.
 * @property {string} librariesPath - `libraries.json`.
 * @property {string} generalPath - `general/sessions.json` (plugin-owned general conversations).
 * @property {string} generalAttachmentsDir - per-Session files under `general/attachments/`.
 * @property {string} generalAttachmentSettingsPath - `general/attachment-settings.json` (shared attachment root).
 * @property {string} generalDocumentsPath - `general/documents.json` (question-HTML documents and per-Session mode).
 */

/**
 * Resolve every path the plugin uses.
 * @param {unknown} rawConfig - the Loader row's `config` value.
 * @returns {ResolvedConfig} resolved paths.
 */
export function resolveConfig(rawConfig) {
  const source = /** @type {Record<string, unknown>} */ (
    rawConfig !== null && typeof rawConfig === 'object' ? rawConfig : {}
  )
  const libraryDir = resolve(expandHome(textField(source, 'libraryDir') ?? DEFAULT_LIBRARY_DIR))
  const fragmentDir = resolve(expandHome(textField(source, 'fragmentDir') ?? join(libraryDir, FRAGMENT_FOLDER)))
  const artifactDir = resolve(expandHome(textField(source, 'artifactDir') ?? join(libraryDir, ARTIFACT_FOLDER)))
  const coverDir = resolve(expandHome(textField(source, 'coverDir') ?? join(libraryDir, COVER_FOLDER)))
  const indexPath = resolve(expandHome(textField(source, 'indexPath') ?? join(libraryDir, INDEX_FILE)))
  const dshHome = textField(source, 'dshHome') ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const dataDir = resolve(expandHome(textField(source, 'dataDir') ?? join(dshHome, DATA_FOLDER)))
  // The reader's pdf.js build ships inside this package, next to `src/`.
  const vendorDir = resolve(expandHome(textField(source, 'vendorDir') ?? join(HERE, '..', '..', 'vendor')))
  const toolsDir = resolve(expandHome(textField(source, 'toolsDir') ?? join(HERE, '..', '..', 'tools')))
  const samplesDir = resolve(expandHome(textField(source, 'samplesDir') ?? join(HERE, '..', '..', 'samples')))
  const ratio = Number(source.resumeRatio)
  const resumeRatio = Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : DEFAULT_RESUME_RATIO
  return {
    libraryDir,
    fragmentDir,
    artifactDir,
    coverDir,
    indexPath,
    dataDir,
    vendorDir,
    toolsDir,
    samplesDir,
    resumeRatio,
    updateProxy: textField(source, 'updateProxy'),
    statePath: join(dataDir, 'state.json'),
    pendingPath: join(dataDir, 'pending.json'),
    linksPath: join(dataDir, 'links.json'),
    pressurePath: join(dataDir, 'pressure.json'),
    shelvesPath: join(dataDir, 'shelves.json'),
    librariesPath: join(dataDir, 'libraries.json'),
    generalPath: join(dataDir, 'general', 'sessions.json'),
    generalAttachmentsDir: join(dataDir, 'general', 'attachments'),
    generalAttachmentSettingsPath: join(dataDir, 'general', 'attachment-settings.json'),
    generalDocumentsPath: join(dataDir, 'general', 'documents.json'),
  }
}
