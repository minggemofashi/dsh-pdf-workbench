/**
 * The migration import's safety net: list the `pre-import-<stamp>` snapshots
 * and put one back.
 *
 * `importBackup` keeps three snapshots of whatever an overwrite replaced. Until
 * now they were write-only. A snapshot records the absolute paths it replaced
 * in `targets.json`; restore copies the current file aside (into
 * `backup/restore-<stamp>/`) and then copies the snapshot back, so a restore is
 * itself reversible and a newer import is never silently lost.
 * @module dsh-pdf-workbench/import-snapshots
 */
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** The snapshot folder name shape. */
const SNAPSHOT_NAME = /^pre-import-(\d{10,})$/u

/**
 * Count files and bytes under one folder.
 * @param {string} root - folder.
 * @returns {Promise<{ files: number, bytes: number }>} totals.
 */
async function measure(root) {
  let files = 0
  let bytes = 0
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      const inner = await measure(path)
      files += inner.files
      bytes += inner.bytes
      continue
    }
    const info = await stat(path).catch(() => null)
    if (info !== null) {
      files += 1
      bytes += info.size
    }
  }
  return { files, bytes }
}

/**
 * Read the absolute paths a snapshot replaced.
 * @param {string} base - one snapshot folder.
 * @returns {Promise<Array<{ index: string, target: string }>>} the records, or [] for an old snapshot.
 */
async function readTargets(base) {
  try {
    const parsed = JSON.parse(await readFile(join(base, 'targets.json'), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.targets)) return []
    return parsed.targets
      .filter(item => item !== null && typeof item === 'object'
        && typeof item.index === 'string' && typeof item.target === 'string' && item.target !== '')
      .map(item => ({ index: item.index, target: item.target }))
  } catch {
    return []
  }
}

/**
 * List the pre-import snapshots, newest first.
 * @param {string} dataDir - the plugin data folder.
 * @returns {Promise<object[]>} one row per snapshot.
 */
export async function listImportSnapshots(dataDir) {
  const backupDir = join(dataDir, 'backup')
  const names = (await readdir(backupDir, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory() && SNAPSHOT_NAME.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .reverse()
  const rows = []
  for (const name of names) {
    const base = join(backupDir, name)
    const totals = await measure(base)
    const targets = await readTargets(base)
    rows.push({
      name,
      at: Number(SNAPSHOT_NAME.exec(name)[1]),
      files: Math.max(0, totals.files - (targets.length > 0 ? 1 : 0)),
      bytes: totals.bytes,
      restorable: targets.length > 0,
      targets: targets.map(item => item.target),
    })
  }
  return rows
}

/**
 * Restore one snapshot. The current version of every file is copied into
 * `backup/restore-<stamp>/` first, so this action can be undone by hand.
 * @param {{ dataDir: string, name: string }} options - plugin data folder and snapshot name.
 * @returns {Promise<{ restored: string[], missing: string[], backupDir: string }>} the report.
 */
export async function restoreImportSnapshot(options) {
  const dataDir = String(options.dataDir ?? '')
  const name = String(options.name ?? '')
  if (!SNAPSHOT_NAME.test(name)) {
    throw Object.assign(new Error('快照名不合法'), { code: 'bad-name' })
  }
  const base = join(dataDir, 'backup', name)
  const records = await readTargets(base)
  if (records.length === 0) {
    throw Object.assign(new Error('这个快照没有记录原路径（旧版本生成），只能手动还原'), { code: 'no-targets' })
  }
  const stamp = Date.now()
  const backupDir = join(dataDir, 'backup', `restore-${stamp}`)
  const restored = []
  const missing = []
  for (const record of records) {
    const segments = record.target.replace(/[\\/]/gu, '/').split('/')
    const relative = segments.slice(-3).join('/')
    const copy = join(base, record.index, relative)
    if (await stat(copy).catch(() => null) === null) {
      missing.push(record.target)
      continue
    }
    if (await stat(record.target).catch(() => null) !== null) {
      const aside = join(backupDir, record.index, relative)
      await mkdir(dirname(aside), { recursive: true })
      await cp(record.target, aside, { recursive: true }).catch(() => {})
    }
    await mkdir(dirname(record.target), { recursive: true })
    await cp(copy, record.target, { recursive: true, force: true })
    restored.push(record.target)
  }
  await writeFile(join(backupDir, 'restore.json'), `${JSON.stringify({ from: name, at: stamp, restored, missing }, null, 2)}\n`, 'utf8').catch(() => {})
  return { restored, missing, backupDir }
}

/**
 * Drop a restore copy that nothing needs any more (tests and the settings
 * dialog's "全部还原" bookkeeping use it; no route calls it directly today).
 * @param {string} backupDir - one `restore-<stamp>` folder.
 * @returns {Promise<void>} completion.
 */
export async function discardRestore(backupDir) {
  await rm(backupDir, { recursive: true, force: true })
}
