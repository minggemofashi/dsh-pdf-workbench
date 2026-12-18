/**
 * The reactive view of the Host's general-conversation registry.
 *
 * Loading is one read per mount; `remember` merges a freshly registered or
 * first-sent Session immediately so the list updates without waiting for a
 * second round-trip. The native Session list still supplies all display data.
 *
 * @module dsh-pdf-workbench/client/features/general/registry
 */
import { useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { loadGeneralSessions } from './model.js'

    /**
     * @returns {{ entries: Array<object>, status: 'loading' | 'ready' | 'error', error: string, refresh: Function, remember: Function }} registry view.
     */
    function useGeneralRegistry() {
      const [entries, setEntries] = useState([])
      const [status, setStatus] = useState('loading')
      const [error, setError] = useState('')
      const generation = useRef(0)

      const refresh = useCallback(async () => {
        const run = ++generation.current
        setStatus('loading')
        setError('')
        try {
          const loaded = await loadGeneralSessions()
          if (run !== generation.current) return
          setEntries(loaded)
          setStatus('ready')
        } catch (reason) {
          if (run !== generation.current) return
          setError(reason !== null && reason !== undefined && typeof reason.message === 'string'
            ? reason.message
            : String(reason))
          setStatus('error')
        }
      }, [])

      useEffect(() => {
        void refresh()
        return () => { generation.current += 1 }
      }, [refresh])

      const remember = useCallback(entry => {
        if (entry === null || typeof entry !== 'object' || typeof entry.sessionId !== 'string' || entry.sessionId === '') return
        setEntries(previous => {
          const index = previous.findIndex(item => item.sessionId === entry.sessionId)
          if (index < 0) return [...previous, entry]
          const next = previous.slice()
          next[index] = { ...previous[index], ...entry }
          return next
        })
      }, [])

      return { entries, status, error, refresh, remember }
    }

export { useGeneralRegistry }
