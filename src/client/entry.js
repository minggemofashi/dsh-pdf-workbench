/**
 * Browser half of dsh-pdf-workbench: the plugin descriptor.
 *
 * This is the source the build turns into `client.js` (see
 * `scripts/build-client.mjs`): the default export is what the DSH loader
 * expects — a plugin name, its injected services and one `apply`.
 *
 * The 2026-12 Phase 2 refactor moved the whole body out by domain:
 * `shared/` (react bridge, locale, storage keys, geometry, …), `features/`
 * (shelf, reader, ink, sessions, translation, split, …) and `app/`
 * (the workbench page, its error boundary, the stylesheet and this plugin
 * body). What is left here is only the shell, so the artifact stays one
 * classic script while the source is a tree of small modules.
 *
 * No Harness Client package is imported; React comes from the module table,
 * every colour comes from a `--dsw-*` token, and layout adapts to the panel's
 * own width (container query), not the window's.
 *
 * @module dsh-pdf-workbench/client/entry
 */
import { apply } from './app/plugin.js'

export default {
  name: 'dsh-pdf-workbench',
  // `remote` is the same optional RPC face the native plugins use for speech
  // readiness and transcription. Declaring it here makes the lazy
  // `clientContext.get('remote')` lookup reliable before any chat mounts.
  inject: ['slots', 'locale', 'remote'],
  apply,
}
