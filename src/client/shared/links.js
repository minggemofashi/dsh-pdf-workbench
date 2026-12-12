/**
 * Outbound links the settings and environment surfaces show.
 *
 * One table so a moved project page or a new Python download page is a one-line
 * change, and so a test can check them without rendering.
 * @module dsh-pdf-workbench/client/shared/links
 */

    /** The project's GitHub page. @type {string} */
    const GITHUB_URL = 'https://github.com/minggemofashi/dsh-pdf-workbench'

    /** The TeX Live download instructions. @type {string} */
    const TEXLIVE_URL = 'https://tug.org/texlive/acquire.html'

    /** Python for Windows downloads. @type {string} */
    const PYTHON_URL = 'https://www.python.org/downloads/windows/'

export {
  GITHUB_URL,
  TEXLIVE_URL,
  PYTHON_URL,
}
