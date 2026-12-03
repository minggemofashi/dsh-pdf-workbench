/**
 * The generated-PDF engine preference (Locked at v1.7.1: Typst first, LaTeX as
 * the quality option).
 *
 *   node test/typeset-preference.test.mjs
 *
 * The overlay/translation keep their resolved engine; only article/guide PDFs
 * follow this preference. `auto` must prefer Typst when it is installed (a 21 MB
 * download against TeX Live's 5 GB), fall back to LaTeX when only TeX exists, and
 * a forced engine that is not installed must be reported as unavailable instead
 * of silently falling back.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

import { findTypst, resolveArticleTypeset } from '../src/host/engine.js'
import {
  normalizeTypesetPreference,
  readTypesetPreferenceSync,
  TYPESET_PREFERENCES,
  typesetPreferenceFile,
  writeTypesetPreference,
} from '../src/host/typeset-preference.js'

const toolsDir = fileURLToPath(new URL('../tools', import.meta.url))

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

same('auto is the default', normalizeTypesetPreference(undefined), 'auto')
same('a bad value falls back to auto', normalizeTypesetPreference('weird'), 'auto')
same('all three preferences are accepted', TYPESET_PREFERENCES, ['auto', 'latex', 'typst'])

function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* ------------------------------------------------------------ preference file -- */
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-typeset-pref-'))
try {
  const dataDir = join(work, 'data')
  await mkdir(dataDir, { recursive: true })
  same('a missing file means auto', readTypesetPreferenceSync(dataDir), 'auto')
  same('a bad value is normalized on write', await writeTypesetPreference(dataDir, 'nope'), 'auto')
  same('the file holds auto', JSON.parse(await readFile(typesetPreferenceFile(dataDir), 'utf8')).preference, 'auto')
  await writeTypesetPreference(dataDir, 'latex')
  same('the file holds latex', readTypesetPreferenceSync(dataDir), 'latex')
  await writeFile(typesetPreferenceFile(dataDir), '{oops', 'utf8')
  same('a damaged file means auto', readTypesetPreferenceSync(dataDir), 'auto')
} finally {
  await rm(work, { recursive: true, force: true })
}

/* ------------------------------------------------------------ engine resolve -- */
const latex = resolveArticleTypeset(toolsDir, 'latex', true)
same('forced LaTeX uses the TeX script', [latex.engine, latex.available], ['latex', true])
ok('forced LaTeX has no Typst env', JSON.stringify(latex.env) === '{}')
ok('the TeX script exists', latex.readingScript.endsWith('md2tex.py'))

const noTex = resolveArticleTypeset(toolsDir, 'latex', false)
same('forced LaTeX without xelatex is unavailable', [noTex.engine, noTex.available, noTex.reason], ['latex', false, 'latex-missing'])

const autoTex = resolveArticleTypeset(toolsDir, 'auto', true)
// Machine-independent: `auto` follows what is actually installed, so the
// expectation is derived from the same probe the resolver uses.
const typstReady = findTypst(toolsDir) !== ''
ok('auto prefers Typst when it is installed, LaTeX otherwise', autoTex.engine === (typstReady ? 'typst' : 'latex'),
  { typstReady, autoTex })
same('auto echoes the preference it was asked for', autoTex.requested, 'auto')

const autoNoTex = resolveArticleTypeset(toolsDir, 'auto', false)
ok('auto without TeX chooses Typst when Typst exists', autoNoTex.engine === 'typst' && autoNoTex.available === true,
  autoNoTex)
ok('auto without any engine reports no-engine', autoNoTex.available || autoNoTex.reason === 'no-engine', autoNoTex)

const typst = resolveArticleTypeset(toolsDir, 'typst', true)
ok('forced Typst uses Typst when installed', typst.available ? typst.engine === 'typst' && typst.readingScript.endsWith('md2typst.py') : typst.reason === 'typst-missing',
  typst)

/* --------------------------------------------------------------- wiring -- */
const settings = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
const env = readFileSync(new URL('../src/client/features/env/env.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
const routes = readFileSync(new URL('../src/host/routes/environment.js', import.meta.url), 'utf8')
const article = readFileSync(new URL('../src/host/article-tool.js', import.meta.url), 'utf8')
ok('Settings renders the PDF engine row', settings.includes('TypesetRow') && settings.includes('h(TypesetRow'))
ok('the row offers auto / latex / typst', env.includes("settingsTypesetAuto") && env.includes("settingsTypesetLatex") && env.includes("settingsTypesetTypst"))
ok('the row POSTs the preference', env.includes("request('POST', 'typeset'") && env.includes('setPreference'))
ok('the route exists and validates values', routes.includes('`${PREFIX}/typeset`') && routes.includes('TYPESET_PREFERENCES.includes'))
ok('the article description names the current engine', article.includes('当前排版引擎') && article.includes('LaTeX（xelatex，质量优先）'))
ok('both languages have the new copy', locale.includes("settingsTypesetEngine: 'PDF 排版引擎'")
  && locale.includes("settingsTypesetEngine: 'PDF typesetting engine'")
  && locale.includes("settingsTypesetAuto: '自动（Typst 优先）'")
  && locale.includes("settingsTypesetAuto: 'Auto (Typst first)'")
  && locale.includes("settingsTypesetHint: '自动 = 有 Typst 用 Typst"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`TYPESET PREFERENCE FAILED (${failures})`)
  process.exit(1)
}
console.log('typeset preference ok')
