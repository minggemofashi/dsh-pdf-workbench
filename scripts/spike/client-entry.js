/**
 * Spike entry for `scripts/build-client.mjs` (Phase 2.1).
 *
 * It is deliberately tiny and imports one real module the browser half will
 * need after the split (`domain/shelf-tree.js`), so the spike proves the whole
 * chain — esbuild bundle → loader registration → factory call — with real code
 * rather than a hello world. The real `src/client/entry.js` replaces it once
 * the split starts.
 *
 * @module dsh-pdf-workbench/scripts/spike/client-entry
 */
import { assertAcyclic, normalizedGroups } from '../../src/host/domain/shelf-tree.js'

const plugin = {
  name: 'dsh-pdf-workbench-spike',
  inject: [],
  apply() {
    // The spike never runs a real plugin lifecycle.
  },
}

// Carried on the descriptor so the spike can prove a real module ran inside the
// shell; the shipped plugin has no such field.
plugin.SPIKE = { assertAcyclic, normalizedGroups }

export default plugin
