import { type DragEvent, useEffect, useEffectEvent, useRef, useState } from 'react'

import {
  filesFromDataTransfer,
  hasDraggedFiles,
  mergeAttachmentFiles
} from '@/shared/lib/attachment-files'

type PendingItem = { file: File; previewUrl?: string }

function revokeUrls(items: PendingItem[]) {
  return items.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl))
}

/** Fichiers joints au prochain message, choisis ou déposés. Rien tant que `isEnabled` est faux. */
export function useChatAttachments(p: {
  isEnabled: boolean
  isGenerating: boolean
  usage: { files: number; bytes: number }
}) {
  const dragDepthRef = useRef(0)
  const [pending, setPending] = useState<PendingItem[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [isDropActive, setIsDropActive] = useState(false)

  const revokePendingUrls = useEffectEvent(() => revokeUrls(pending))
  useEffect(() => () => revokePendingUrls(), [])

  function add(incoming: File[]) {
    const res = mergeAttachmentFiles(
      pending.map((x) => x.file),
      incoming,
      p.usage
    )
    setPending(
      res.files.map(
        (file) =>
          pending.find((x) => x.file === file) ?? {
            file,
            previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
          }
      )
    )
    setErrors(res.errors)
  }
  function remove(index: number) {
    revokeUrls(pending.slice(index, index + 1))
    setPending(pending.filter((_, i) => i !== index))
    setErrors([])
  }
  function clear() {
    revokeUrls(pending)
    setPending([])
    setErrors([])
  }
  function onDrag(e: DragEvent<HTMLElement>, fn: () => void) {
    if (!hasDraggedFiles(e.dataTransfer)) return
    e.preventDefault()
    fn()
  }
  const dropHandlers = {
    onDragEnter: (e: DragEvent<HTMLElement>) =>
      onDrag(e, () => !p.isGenerating && ++dragDepthRef.current === 1 && setIsDropActive(true)),
    onDragOver: (e: DragEvent<HTMLElement>) =>
      onDrag(e, () => (e.dataTransfer.dropEffect = p.isGenerating ? 'none' : 'copy')),
    onDragLeave: () => {
      if (dragDepthRef.current > 0 && --dragDepthRef.current === 0) setIsDropActive(false)
    },
    onDrop: (e: DragEvent<HTMLElement>) =>
      onDrag(e, () => {
        dragDepthRef.current = 0
        setIsDropActive(false)
        if (!p.isGenerating) add(filesFromDataTransfer(e.dataTransfer))
      })
  }

  const items = p.isEnabled ? pending : []
  return {
    files: items.map((x) => x.file),
    previewUrls: items.map((x) => x.previewUrl),
    errors: p.isEnabled ? errors : [],
    isDropActive: p.isEnabled && isDropActive,
    dropHandlers: p.isEnabled ? dropHandlers : undefined,
    add,
    remove,
    clear
  }
}
