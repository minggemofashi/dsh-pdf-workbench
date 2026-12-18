/**
 * Local Chromium PDF helper (2026-12-18):
 *
 *   node test/chromium-pdf.test.mjs
 *
 * Candidate resolution is pure filesystem lookup; the real headless print is
 * exercised by the scratch integration script, not by this unit gate.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ChromiumPdfError, chromiumCandidates, findChromium, htmlToPdf } from '../src/host/chromium-pdf.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-chromium-pdf-'))
try {
  const edge = join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  await mkdir(join(edge, '..'), { recursive: true })
  await writeFile(edge, 'not-a-real-browser')
  const env = { ProgramFiles: root, 'ProgramFiles(x86)': join(root, 'no-x86'), LOCALAPPDATA: join(root, 'no-local') }
  const candidates = chromiumCandidates(env)
  ok('Edge is preferred before Chrome when both candidates are considered',
    candidates.includes(edge) && candidates.indexOf(edge) < candidates.findIndex(item => item.includes('Google')))
  ok('findChromium resolves an installed Edge executable', findChromium(env) === edge)
  ok('an explicit PDFDESK_CHROMIUM_PATH wins', chromiumCandidates({ ...env, PDFDESK_CHROMIUM_PATH: join(root, 'custom.exe') })[0] === join(root, 'custom.exe'))
  ok('missing environment roots fall back without throwing', chromiumCandidates({}).length >= 2)
  let error = null
  try {
    await htmlToPdf('<html></html>', { executable: join(root, 'missing-browser.exe') })
  } catch (reason) {
    error = reason
  }
  ok('a missing browser yields the readable no-browser error', error instanceof ChromiumPdfError && error.code === 'no-browser', { message: String(error) })
  ok('the helper does not require a Chromium executable for import', !existsSync(join(root, 'missing-browser.exe')))
  console.log(`\n${checks - failures}/${checks} checks passed`)
  if (failures > 0) process.exitCode = 1
} finally {
  await rm(root, { recursive: true, force: true })
}
