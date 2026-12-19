import { useEffect, useState } from 'react'

import { serverApi } from '@/shared/api'
import { bytesToDataUri } from '@/shared/lib/avatar/data-uri'

const MAX_CACHE_ENTRIES = 64
const logoCache = new Map<string, string>()
const inflightRequests = new Map<string, Promise<string | null>>()
let cacheGeneration = 0

export function clearIntakeLogoCache(): void {
  cacheGeneration += 1
  logoCache.clear()
  inflightRequests.clear()
}

function setCachedLogo(key: string, dataUrl: string): void {
  if (logoCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = logoCache.keys().next().value
    if (oldest !== undefined) logoCache.delete(oldest)
  }
  logoCache.set(key, dataUrl)
}

function loadIntakeLogo(key: string, url: string, intakeId: string): Promise<string | null> {
  const existing = inflightRequests.get(key)
  if (existing) return existing
  const getter = serverApi.getIntakeLogo
  if (!getter) return Promise.resolve(null)

  const generation = cacheGeneration
  const request = getter({ url, id: intakeId })
    .then((buffer) => {
      if (!buffer || generation !== cacheGeneration) return null
      const dataUrl = bytesToDataUri(buffer, 'image/png')
      setCachedLogo(key, dataUrl)
      return dataUrl
    })
    .catch(() => null)
    .finally(() => {
      if (inflightRequests.get(key) === request) {
        inflightRequests.delete(key)
      }
    })

  inflightRequests.set(key, request)
  return request
}

export function useIntakeLogo(
  url: string | undefined,
  intakeId: string | undefined,
  version: string | null | undefined,
  enabled = true
): string | null {
  const cacheKey = enabled && url && intakeId && version ? `${url}::${intakeId}::${version}` : null
  const cached = cacheKey ? (logoCache.get(cacheKey) ?? null) : null
  const [loaded, setLoaded] = useState<{ key: string; dataUrl: string } | null>(null)

  useEffect(() => {
    if (!cacheKey || cached || !url || !intakeId) return
    let cancelled = false
    void loadIntakeLogo(cacheKey, url, intakeId).then((dataUrl) => {
      if (cancelled || !dataUrl) return
      setLoaded({ key: cacheKey, dataUrl })
    })
    return () => {
      cancelled = true
    }
  }, [cacheKey, cached, intakeId, url])

  if (!cacheKey) return null
  return cached ?? (loaded?.key === cacheKey ? loaded.dataUrl : null)
}
