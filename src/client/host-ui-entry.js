/**
 * The subset of the host primitives used by the workbench.
 *
 * The package root is the Host-side empty `apply`, and its `/client` export is
 * a browser module-loader bundle, so the build imports the four components
 * from the package's exposed `src/` path. DSH 0.4 moved these files under
 * `src/client/`; keep the paths in step with the running DSH release.
 */
export { Button } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Button.tsx'
export { Input } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Input.tsx'
export { Modal } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.tsx'
export { Menu } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.tsx'
