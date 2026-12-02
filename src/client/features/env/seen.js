/**
 * Whether the environment guide has been dismissed once.
 * @module dsh-pdf-workbench/client/features/env/seen
 */

import { ENV_GUIDE_SEEN } from '../../shared/storage-keys.js'

    /**
     * Missing-capability ids already acknowledged with “知道了”. The checklist
     * reminds once per kind of problem: resolving an item stays silent, a new
     * kind of problem shows it once more. “不再提示” still silences everything.
     * @returns {string[]} the acknowledged ids.
     */
    function readEnvGuideSeen() {
      try {
        const raw = window.localStorage.getItem(ENV_GUIDE_SEEN)
        const parsed = raw === null ? [] : JSON.parse(raw)
        return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : []
      } catch {
        return []
      }
    }

    /**
     * @param {string[]} ids - missing ids the user just acknowledged.
     * @returns {void}
     */
    function writeEnvGuideSeen(ids) {
      try {
        const seen = new Set(readEnvGuideSeen())
        for (const id of ids) seen.add(id)
        window.localStorage.setItem(ENV_GUIDE_SEEN, JSON.stringify([...seen]))
      } catch {
        // storage unavailable
      }
    }

export {
  readEnvGuideSeen,
  writeEnvGuideSeen,
}
