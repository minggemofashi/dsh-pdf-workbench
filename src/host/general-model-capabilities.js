/**
 * Read one exact model's declared input modalities from the Host's public LLM
 * service. Advisory only: optional adapter metadata that is absent or fails
 * stays unknown, so callers can keep conservative attachment warnings.
 *
 * @module dsh-pdf-workbench/host/general-model-capabilities
 */

/**
 * @param {object | null | undefined} llm - Host `llm` service (`ctx.get('llm')`).
 * @param {string} provider - provider route id.
 * @param {string} model - exact model id.
 * @returns {Promise<{ known: boolean, inputModalities: string[] | null }>} normalized capability.
 */
async function generalModelCapabilities(llm, provider, model) {
  if (llm === undefined || llm === null || typeof llm.resolveModelInfo !== 'function'
    || typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') {
    return { known: false, inputModalities: null }
  }
  try {
    const info = await llm.resolveModelInfo(provider, model)
    if (!Array.isArray(info?.inputModalities)) return { known: false, inputModalities: null }
    return {
      known: true,
      inputModalities: [...new Set(info.inputModalities.filter(value => value === 'text' || value === 'image'))],
    }
  } catch {
    return { known: false, inputModalities: null }
  }
}

export { generalModelCapabilities }
