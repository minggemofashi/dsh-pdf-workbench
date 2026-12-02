/**
 * Shortcut matching: which action a key press means for the reader, and the
 * tool shortcuts that are fixed rather than user-bound.
 * @module dsh-pdf-workbench/client/features/settings/shortcuts
 */

import { SHORTCUT_ACTIONS, readShortcutBindings } from './prefs.js'

    /** Tool action → the rail tool it picks. */
    const TOOL_SHORTCUTS = {
      handTool: 'hand',
      penTool: 'pen',
      eraseTool: 'erase',
      textTool: 'text',
      questionTool: 'question',
    }

    /**
     * Whether one event triggers one binding. Shift is only compared for letters,
     * because punctuation that needs shift (`+`) reports the shifted character.
     * @param {object} binding - the binding.
     * @param {KeyboardEvent} event - the pressed key.
     * @returns {boolean} match.
     */
    function bindingMatches(binding, event) {
      if (binding === null || binding === undefined || typeof binding.key !== 'string') return false
      const expected = binding.key.length === 1 ? binding.key.toLowerCase() : binding.key
      const actual = event.key.length === 1 ? event.key.toLowerCase() : event.key
      if (expected !== actual) return false
      if (Boolean(binding.ctrl) !== event.ctrlKey) return false
      if (Boolean(binding.alt) !== event.altKey) return false
      if (Boolean(binding.meta) !== event.metaKey) return false
      if (/^[a-z]$/i.test(binding.key) && Boolean(binding.shift) !== event.shiftKey) return false
      return true
    }

    /**
     * @param {KeyboardEvent} event - the pressed key.
     * @returns {string} the action id it triggers, or ''.
     */
    function shortcutActionOf(event) {
      const bindings = readShortcutBindings()
      for (const action of SHORTCUT_ACTIONS) {
        if (bindings[action.id].some(binding => bindingMatches(binding, event))) return action.id
      }
      return ''
    }

export {
  TOOL_SHORTCUTS,
  bindingMatches,
  shortcutActionOf,
}
