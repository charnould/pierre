import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import type { BinaryDownloadResult } from '@/shared/types/window-api'

async function runDownload(
  invoke: () => Promise<BinaryDownloadResult | null> | undefined,
  err: string,
  ok: string
) {
  const res = await invoke()
  if (!res || 'error' in res) {
    toast.add({
      title: (res && 'error' in res ? res.error.message : '') || err,
      type: 'error'
    })
  } else if ('saved' in res) {
    toast.add({ title: ok, type: 'success' })
  }
}

export function exportIntakeZipWithToast(p: Parameters<typeof serverApi.exportIntakeZip>[0]) {
  return runDownload(
    () => serverApi.exportIntakeZip(p),
    'Impossible d’exporter l’archive ZIP.',
    'Archive ZIP enregistrée'
  )
}

export function downloadIntakeFileWithToast(p: Parameters<typeof serverApi.downloadIntakeFile>[0]) {
  return runDownload(
    () => serverApi.downloadIntakeFile(p),
    'Impossible de télécharger le fichier.',
    'Fichier enregistré'
  )
}
