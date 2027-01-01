import { useEffect, useState } from 'react'

import { serverApi } from '@/shared/api'
import { bytesToDataUri } from '@/shared/lib/avatar/data-uri'

const MAX_CACHE = 64
const cache = new Map<string, string>()
const inflight = new Map<string, Promise<string | null>>()
let gen = 0

export function clearIntakeLogoCache(): void {
  gen += 1
  cache.clear()
  inflight.clear()
}

function loadLogo(key: string, url: string, id: string): Promise<string | null> {
  const existing = inflight.get(key)
  if (existing) return existing
  const getter = serverApi.getIntakeLogo
  if (!getter) return Promise.resolve(null)
  const snapshot = gen
  const req = getter({ url, id })
    .then((buf) => {
      if (!buf || snapshot !== gen) return null
      const dataUrl = bytesToDataUri(buf, 'image/png')
      if (cache.size >= MAX_CACHE) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
      }
      cache.set(key, dataUrl)
      return dataUrl
    })
    .catch(() => null)
    .finally(() => {
      if (inflight.get(key) === req) inflight.delete(key)
    })
  inflight.set(key, req)
  return req
}

export function useIntakeLogo(
  url: string | undefined,
  intakeId: string | undefined,
  version: string | null | undefined,
  enabled = true
): string | null {
  const key = enabled && url && intakeId && version ? `${url}::${intakeId}::${version}` : null
  const cached = key ? (cache.get(key) ?? null) : null
  const [loaded, setLoaded] = useState<{ key: string; dataUrl: string } | null>(null)

  useEffect(() => {
    if (!key || cached || !url || !intakeId) return
    let dead = false
    void loadLogo(key, url, intakeId).then(
      (dataUrl) => !dead && dataUrl && setLoaded({ key, dataUrl })
    )
    return () => {
      dead = true
    }
  }, [key, cached, intakeId, url])

  return key ? (cached ?? (loaded?.key === key ? loaded.dataUrl : null)) : null
}
