/**
 * "向作者反馈" links: one prefilled GitHub issue builder shared by the
 * library home's top utility row and Settings → 关于.
 *
 * The issue carries the plugin version and the browser string only; it never
 * sends files or local paths. The user still reviews and submits it on GitHub.
 * @module dsh-pdf-workbench/client/shared/feedback
 */
import { format } from './locale.js'
import { GITHUB_URL } from './links.js'

    /**
     * Build the prefilled `issues/new` URL for one plugin version.
     * @param {string} version - plugin version shown in the issue.
     * @returns {string} the absolute GitHub issue URL.
     */
    function feedbackIssueUrl(version) {
      const body = [
        `### ${format('feedbackBodyVersion')}`,
        typeof version === 'string' ? version : '',
        '',
        `### ${format('feedbackBodyEnv')}`,
        typeof navigator === 'object' && navigator !== null ? String(navigator.userAgent ?? '') : '',
        '',
        `### ${format('feedbackBodyDesc')}`,
        '',
        '',
        `### ${format('feedbackBodySteps')}`,
        '1. ',
        '',
        `> ${format('feedbackBodyNote')}`,
      ].join('\n')
      return `${GITHUB_URL}/issues/new?title=${encodeURIComponent(format('feedbackTitle'))}&body=${encodeURIComponent(body)}`
    }

    /**
     * Open an absolute external URL in the default browser with one anchor
     * click. A `window.open(..., 'noopener')` always returns null (even when it
     * succeeded), so using its null return to fall back to an anchor would fire
     * every link twice; one direct `<a target="_blank">` click is enough in a
     * browser tab and is routed to the system browser by the Electron host's
     * `setWindowOpenHandler`.
     * @param {string} url - absolute http(s) URL.
     * @returns {void}
     */
    function openExternalLink(url) {
      try {
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.target = '_blank'
        anchor.rel = 'noopener noreferrer'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
      } catch {
        // no window: nothing else to try
      }
    }

    /**
     * Open this plugin version's prefilled GitHub issue.
     * @param {string} version - plugin version.
     * @returns {void}
     */
    function openFeedbackIssue(version) {
      openExternalLink(feedbackIssueUrl(version))
    }

export {
  feedbackIssueUrl,
  openExternalLink,
  openFeedbackIssue,
}
