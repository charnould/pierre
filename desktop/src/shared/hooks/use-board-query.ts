import { useEffect, useEffectEvent, useRef, useState } from 'react'

const DEFAULT_STALE_TIME_MS = 15_000

export function useBoardQuery<T>({
  enabled,
  key,
  fetcher,
  errorMessage,
  staleTimeMs = DEFAULT_STALE_TIME_MS
}: {
  enabled: boolean
  key: string | undefined
  fetcher: () => Promise<T | null>
  errorMessage: string
  staleTimeMs?: number
}) {
  const [data, setData] = useState<T | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seqRef = useRef(0)
  const fetchedAtRef = useRef(0)
  const fetchedKeyRef = useRef<string | undefined>(undefined)
  const runFetch = useEffectEvent(() => fetcher())

  async function reload() {
    if (!key) return
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    try {
      const res = await fetcher()
      if (seq !== seqRef.current) return
      if (!res) setError(errorMessage)
      else {
        setData(res)
        fetchedKeyRef.current = key
        fetchedAtRef.current = Date.now()
      }
    } catch {
      if (seq === seqRef.current) setError(errorMessage)
    } finally {
      if (seq === seqRef.current) {
        setLoaded(true)
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    if (!enabled || !key) return
    if (
      fetchedKeyRef.current === key &&
      staleTimeMs > 0 &&
      Date.now() - fetchedAtRef.current < staleTimeMs
    ) {
      return
    }
    let cancelled = false
    const seq = ++seqRef.current
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null
        setLoading(true)
        setError(null)
        return runFetch()
      })
      .then((res) => {
        if (cancelled || seq !== seqRef.current) return
        if (!res) setError(errorMessage)
        else {
          setData(res)
          fetchedKeyRef.current = key
          fetchedAtRef.current = Date.now()
        }
      })
      .catch(() => {
        if (!cancelled && seq === seqRef.current) setError(errorMessage)
      })
      .finally(() => {
        if (!cancelled && seq === seqRef.current) {
          setLoaded(true)
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
      seqRef.current += 1
    }
  }, [enabled, errorMessage, key, staleTimeMs])

  return { data, setData, loaded, loading, error, reload }
}
