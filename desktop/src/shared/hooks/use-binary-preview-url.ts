import { useEffect, useEffectEvent, useState } from 'react'

export function useBinaryPreviewUrl({
  enabled,
  cacheKey,
  mime,
  fetcher
}: {
  enabled: boolean
  cacheKey: string
  mime: string
  fetcher: () => Promise<ArrayBuffer | null>
}): string | null {
  const [state, setState] = useState<{ key: string; url: string | null }>({
    key: '',
    url: null
  })
  const fetchBinary = useEffectEvent(fetcher)

  useEffect(() => {
    if (!enabled || !cacheKey) return
    let cancelled = false
    let objectUrl: string | null = null
    void fetchBinary()
      .then((buf) => {
        if (cancelled) return
        if (!buf || buf.byteLength === 0) {
          setState({ key: cacheKey, url: null })
          return
        }
        objectUrl = URL.createObjectURL(new Blob([buf], { type: mime }))
        setState({ key: cacheKey, url: objectUrl })
      })
      .catch(() => {
        if (!cancelled) setState({ key: cacheKey, url: null })
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [enabled, cacheKey, mime])

  return enabled && state.key === cacheKey ? state.url : null
}
