/**
 * Put the published npm tarball on the GitHub Release.
 *
 * The plugin-market catalog (`awesome-dsh-plugin`) does not accept an npm URL
 * in `tarball:` — `generate-readme` refuses anything that is not a GitHub
 * release asset, and a rejected entry leaves the catalog's generated README
 * stale after the merge. So every release needs the exact tarball that npm
 * serves for this version, sitting on the release next to the zip.
 *
 * Idempotent: when the asset already exists with the same byte count, nothing
 * is uploaded and the script still prints the URL to paste into the market
 * entry.
 *
 * Usage (repo root):
 *
 *   $env:GITHUB_TOKEN = '<token with repo scope>'   # never printed by this script
 *   node scripts/upload-release-tgz.mjs
 *   node scripts/upload-release-tgz.mjs --tag v1.8.0 --repo owner/repo
 *
 * Exit codes: 0 = asset in place, 1 = failed, 2 = usage/configuration.
 */
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const option = name => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : ''
}

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const name = String(pkg.name ?? '')
const version = String(pkg.version ?? '')
const tag = option('tag') !== '' ? option('tag') : `v${version}`
const repo = option('repo') !== ''
  ? option('repo')
  : String(pkg.repository?.url ?? pkg.homepage ?? '')
    .replace(/^git\+/u, '')
    .replace(/^https:\/\/github\.com\//u, '')
    .replace(/\.git$/u, '')
    .replace(/\/$/u, '')
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? ''

/** One clear failure; never echo the token. */
function fail(code, message) {
  console.error(message)
  process.exit(code)
}

if (name === '' || version === '') fail(2, 'package.json 里缺 name / version')
if (!/^v\d+\.\d+\.\d+$/u.test(tag)) fail(2, `tag 不像 vX.Y.Z：${tag}`)
if (tag !== `v${version}`) fail(2, `tag ${tag} 与 package.json 的 ${version} 不一致`)
if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) fail(2, `认不出仓库：${repo || '(空)'}（用 --repo owner/name）`)
if (token === '') fail(2, '缺 token：设置 GITHUB_TOKEN（repo scope）后重跑；不要写进仓库或对话')

const api = 'https://api.github.com'
const headers = {
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'user-agent': `${name}-release`,
  'x-github-api-version': '2022-11-28',
}

/** JSON request; throws with the status so callers can tell 404 from a real failure. */
async function json(url, options) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options?.headers ?? {}) } })
  const text = await response.text()
  if (!response.ok) {
    throw Object.assign(new Error(`HTTP ${response.status}: ${text.slice(0, 240)}`), { status: response.status })
  }
  return text === '' ? null : JSON.parse(text)
}

const assetName = `${name}-${version}.tgz`

let release = null
try {
  release = await json(`${api}/repos/${repo}/releases/tags/${tag}`)
} catch (error) {
  if (error.status === 404) fail(1, `找不到 release ${tag}；先创建 Release 再跑本脚本`)
  fail(1, `读取 release 失败：${error.message}`)
}
console.log(`release: ${release.html_url}`)

const tarballUrl = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`
const download = await fetch(tarballUrl, { headers: { 'user-agent': `${name}-release` } })
if (!download.ok) fail(1, `下载 npm 包失败：HTTP ${download.status}（npm 上还没有 ${version}？）`)
const bytes = new Uint8Array(await download.arrayBuffer())
console.log(`npm tarball: ${bytes.byteLength} bytes`)

const existing = (release.assets ?? []).find(item => item.name === assetName)
if (existing !== undefined && existing.size === bytes.byteLength) {
  console.log(`asset already in place: ${existing.browser_download_url}`)
  console.log(`market tarball: ${existing.browser_download_url}`)
  process.exit(0)
}
if (existing !== undefined) {
  await json(`${api}/repos/${repo}/releases/assets/${existing.id}`, { method: 'DELETE' })
  console.log(`replaced stale asset (${existing.size} -> ${bytes.byteLength} bytes)`)
}

const uploaded = await json(
  `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`,
  { method: 'POST', headers: { 'content-type': 'application/gzip' }, body: bytes },
)
if (uploaded === null || typeof uploaded.browser_download_url !== 'string') fail(1, '上传后没有拿到资产地址')
console.log(`asset: ${uploaded.browser_download_url} (${uploaded.size} bytes)`)
console.log(`market tarball: ${uploaded.browser_download_url}`)

// The catalog's validator wants a live asset, so prove it before telling anyone.
const probe = await fetch(uploaded.browser_download_url, { redirect: 'follow', headers: { 'user-agent': `${name}-release` } })
console.log(`asset probe: HTTP ${probe.status}${probe.ok ? '' : '（未通过，先别改市场条目）'}`)
if (!probe.ok) process.exit(1)
