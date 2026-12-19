import { isKnowledgeSourceConfigured } from '@pierre/shared/knowledge'
import { useCallback, useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type { KnowledgeData, KnowledgeSource } from '@/shared/types/knowledge'

export function useKnowledgeCatalog(url: string) {
  const [data, setData] = useState<KnowledgeData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [buildStatus, setBuildStatus] = useState<string | null>(null)
  const seenBuild = useRef<{ id?: string; status?: string }>({})
  const pollInFlight = useRef(false)

  const applyResponse = (response: Awaited<ReturnType<typeof serverApi.getAdminKnowledge>>) => {
    if (!response) {
      setLoadError('Impossible de joindre le serveur.')
      return
    }
    if ('error' in response) {
      setLoadError(response.error.message)
      return
    }
    setData(response.data)
    setLoadError('')
    const status = response.data.lastBuild?.status ?? null
    setBuildStatus(status)
    seenBuild.current = { id: response.data.lastBuild?.id, status: status ?? undefined }
  }

  const load = useCallback(async () => {
    applyResponse(await serverApi.getAdminKnowledge({ url }))
  }, [url])

  useEffect(() => {
    let cancelled = false
    void (serverApi.getAdminKnowledge({ url }) ?? Promise.resolve(null)).then((response) => {
      if (cancelled) return
      // Remote catalog snapshot — this effect is the sync boundary.
      applyResponse(response)
    })
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(() => {
    if (buildStatus !== 'queued' && buildStatus !== 'running') return
    let cancelled = false
    const timer = window.setInterval(() => {
      if (pollInFlight.current) return
      pollInFlight.current = true
      void (async () => {
        try {
          const response = await serverApi.getKnowledgeBuilds({ url })
          if (cancelled || !response || 'error' in response) return
          const lastBuild = response.data.builds[0] ?? null
          if (
            lastBuild?.id === seenBuild.current.id &&
            lastBuild?.status === seenBuild.current.status
          ) {
            return
          }
          await load()
        } catch (error) {
          warnRenderer('useKnowledgeCatalog.poll', error)
        } finally {
          pollInFlight.current = false
        }
      })()
    }, 1_500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [buildStatus, load, url])

  const replaceSource = (source: KnowledgeSource) => {
    setData((current) =>
      current
        ? {
            ...current,
            sources: current.sources.map((item) => (item.id === source.id ? source : item))
          }
        : current
    )
    void load()
  }

  const upload = async (): Promise<KnowledgeSource | null> => {
    const picked = await window.api?.pickKnowledgeFiles()
    if (!picked || picked.length === 0) return null

    setUploading(true)
    try {
      const response = await window.api?.uploadKnowledgeFiles({
        url,
        filePaths: picked.map((file) => file.path)
      })
      if (!response) {
        toast.add({ title: 'Impossible de joindre le serveur.', type: 'error' })
        return null
      }
      if ('error' in response) {
        toast.add({ title: response.error.message, type: 'error' })
        return null
      }

      await load()
      const changed = response.data.sources
        .filter((item) => item.changed)
        .map((item) => item.source)
      toast.add({
        title: changed.length > 0 ? 'Sources mises à jour' : 'Fichiers inchangés',
        type: 'success'
      })
      return changed.find((source) => !isKnowledgeSourceConfigured(source)) ?? changed[0] ?? null
    } finally {
      setUploading(false)
    }
  }

  const rebuild = async () => {
    const response = await serverApi.rebuildKnowledge({ url })
    if (!response) return
    if ('error' in response) {
      toast.add({ title: response.error.message, type: 'error' })
      return
    }
    await load()
  }

  const removeSource = async (source: KnowledgeSource): Promise<boolean> => {
    const deleted = await serverApi.deleteKnowledgeSource({ url, id: source.id })
    if (!deleted) {
      toast.add({ title: 'Impossible de supprimer la source.', type: 'error' })
      return false
    }
    await load()
    toast.add({
      title: source.fileType === 'xlsx' ? 'Onglet retiré' : 'Fichier supprimé',
      type: 'success'
    })
    return true
  }

  return {
    data,
    loadError,
    uploading,
    load,
    replaceSource,
    upload,
    rebuild,
    removeSource
  }
}
