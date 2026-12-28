import { useEffect, useState } from 'react'

import { fetchUpdateMarkdown } from '@/features/updates/lib/github-updates'

export function useUpdateArticle(slug: string | null) {
  const [snap, setSnap] = useState<{
    slug: string
    md: string | null
    err: string | null
  } | null>(null)
  const [token, setToken] = useState(0)
  useEffect(() => {
    if (!slug) return
    let live = true
    void fetchUpdateMarkdown(slug).then(
      (md) => live && setSnap({ slug, md, err: null }),
      () => live && setSnap({ slug, md: null, err: "Impossible de charger l'article." })
    )
    return () => void (live = false)
  }, [slug, token])
  const cur = slug && snap?.slug === slug ? snap : null
  return {
    markdown: cur?.md ?? null,
    loading: Boolean(slug) && !cur,
    error: cur?.err ?? null,
    retry: () => setToken((n) => n + 1)
  }
}
