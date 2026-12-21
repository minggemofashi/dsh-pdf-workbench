/**
 * The split-toolkit installer.
 *
 * A new computer has no splitting tools, so the workbench ships the same scripts
 * the math library was built with. Starting a split conversation copies them into
 * the library as `<libraryDir>/工具/`, so the conversation can run them from its
 * own workspace.
 *
 * @module dsh-pdf-workbench/toolkit
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * Per-machine launchers written by the installer instead of shipped in the
 * package. The old checked-in copies hard-coded one developer's DSH runtime;
 * a DSH update could replace that runtime without PyMuPDF. Prefer the
 * plugin-owned reading toolkit, whose path is stable across DSH upgrades.
 */
export const TOOLKIT_WRAPPERS = {
  'py.cmd': [
    '@echo off',
    'setlocal',
    'if defined MATH_DESK_PYTHON (',
    '  "%MATH_DESK_PYTHON%" %*',
    '  exit /b %ERRORLEVEL%',
    ')',
    'set "DSH_PDF_PYTHON=%LOCALAPPDATA%\\dsh-pdf-workbench\\python\\python.exe"',
    'if exist "%DSH_PDF_PYTHON%" goto run',
    'set "DSH_PDF_PYTHON=%USERPROFILE%\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe"',
    'if exist "%DSH_PDF_PYTHON%" goto run',
    'set "DSH_PDF_PYTHON=python"',
    ':run',
    '"%DSH_PDF_PYTHON%" %*',
    'exit /b %ERRORLEVEL%',
    '',
  ].join('\r\n'),
  'node.cmd': [
    '@echo off',
    'setlocal',
    'set "DSH_PDF_NODE=%USERPROFILE%\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\node\\bin\\node.exe"',
    'if exist "%DSH_PDF_NODE%" goto run',
    'set "DSH_PDF_NODE=node"',
    ':run',
    '"%DSH_PDF_NODE%" %*',
    'exit /b %ERRORLEVEL%',
    '',
  ].join('\r\n'),
}

/** Files installed under `<libraryDir>/工具/`. */
export const TOOLKIT_FILES = [
  'README.md',
  'AGENTS.md',
  'split-role.md',
  'pdfkit.py',
  'book_intake.py',
  'auto_chapters.py',
  'rename_chapters.py',
  'dsfile.mjs',
  '规范/00_共同约定.md',
  '规范/01_文本提取.md',
  '规范/02_答疑.md',
  '规范/03_习题解答.md',
  '规范/04_习题PDF格式.md',
  '规范/05_导读.md',
  '规范/api提示词_提取.md',
]

/**
 * Copy the toolkit into one library as `<libraryDir>/工具/`, so a split
 * conversation can run the scripts from its own workspace.
 * @param {string} toolsDir - the package's `tools/` directory.
 * @param {string} libraryDir - the library root.
 * @returns {Promise<{ dir: string, copied: number }>} where they went and how many landed.
 */
export async function installToolkit(toolsDir, libraryDir) {
  const target = join(libraryDir, '工具')
  let copied = 0
  for (const relative of TOOLKIT_FILES) {
    const from = join(toolsDir, ...relative.split('/'))
    const to = join(target, ...relative.split('/'))
    try {
      await mkdir(dirname(to), { recursive: true })
      await copyFile(from, to)
      copied += 1
    } catch {
      // An optional file missing from the package is skipped.
    }
  }
  // The wrappers are generated here because their paths belong to this
  // machine, not to the release archive. They must still exist for a packaged
  // install: the split prompt and the user's tools\*.cmd both name them.
  for (const [name, content] of Object.entries(TOOLKIT_WRAPPERS)) {
    try {
      await mkdir(target, { recursive: true })
      await writeFile(join(target, name), content, 'utf8')
      copied += 1
    } catch {
      // A later file may still succeed; copied === 0 reports total failure.
    }
  }
  if (copied === 0) throw new Error('工具文件缺失，请重新安装插件')
  return { dir: target, copied }
}
