/**
 * The desk session's status, as the host reports it (`idle`, `working`, …),
 * shared by the reader toolbar and the workbench so both show the same lamp.
 * @module dsh-pdf-workbench/client/shared/desk
 */

    /**
     * The lamp state shared by the reader toolbar and the workbench.
     * @type {{ value: 'idle'|'busy'|'done'|'error', job: string, listeners: Set<Function> }}
     */
    const deskStatus = { value: 'idle', job: '', listeners: new Set() }

    /**
     * Publish the plugin's busy/done state to the sidebar icon.
     * @param {'idle'|'busy'|'done'|'error'} next - the new state.
     * @returns {void}
     */
    function setDeskStatus(next) {
      deskStatus.value = next
    }

export {
  deskStatus,
  setDeskStatus,
}
