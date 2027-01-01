import { useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { Skeleton } from '@/shared/components/ui/skeleton'

type PdfJs = typeof import('pdfjs-dist')
type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>
type ViewerState = {
  key: string
  doc: PdfDoc | null
  pages: number
  error: string | null
}

let pdfjsPromise: Promise<PdfJs> | null = null
function loadPdfJs() {
  return (pdfjsPromise ??= import('pdfjs-dist').then((mod) => {
    if (typeof window !== 'undefined' && mod.GlobalWorkerOptions) {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        './assets/pdf.worker.mjs',
        window.location.href
      ).toString()
    }
    return mod
  }))
}

function PdfPageCanvas({
  doc,
  pageNumber,
  width
}: {
  doc: PdfDoc
  pageNumber: number
  width: number
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || width <= 0) return
    let cancelled = false
    let task: { cancel: () => void; promise: Promise<void> } | null = null
    void doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const scale = width / base.width
        const vp = page.getViewport({
          scale: scale * Math.min(window.devicePixelRatio || 1, 2)
        })
        c.width = Math.max(1, Math.floor(vp.width))
        c.height = Math.max(1, Math.floor(vp.height))
        c.style.width = `${Math.floor(base.width * scale)}px`
        c.style.height = `${Math.floor(base.height * scale)}px`
        const ctx = c.getContext('2d')
        if (!ctx) return
        task = page.render({ canvas: c, canvasContext: ctx, viewport: vp })
        return task.promise
      })
      .catch(() => {})
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, pageNumber, width])

  return (
    <canvas
      ref={ref}
      aria-label={`Page ${pageNumber}`}
      className="border-border/60 bg-background block w-full rounded-sm border"
    />
  )
}

const EMPTY: ViewerState = { key: '', doc: null, pages: 0, error: null }

export function InsuranceDocumentViewer({
  url,
  documentId,
  onPageCount
}: {
  url: string | undefined
  documentId: string | null
  onPageCount?: (count: number) => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [state, setState] = useState<ViewerState>(EMPTY)
  const key = url && documentId ? `${url}\u0000${documentId}` : ''

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const target = el
    function sync() {
      return target.clientWidth > 0 && setWidth(Math.floor(target.clientWidth))
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    onPageCount?.(0)
    if (!key || !url || !documentId || !serverApi.getDocumentContent) return
    let cancelled = false
    let task: ReturnType<PdfJs['getDocument']> | null = null
    function fail(error: string) {
      return !cancelled && setState({ key, doc: null, pages: 0, error })
    }

    void (async () => {
      try {
        const buf = await serverApi.getDocumentContent({ url, id: documentId })
        if (cancelled) return
        if (!buf?.byteLength) {
          fail('Document introuvable.')
          return
        }
        const pdfjs = await loadPdfJs()
        if (cancelled) return
        task = pdfjs.getDocument({ data: new Uint8Array(buf) })
        const doc = await task.promise
        if (cancelled) {
          void task.destroy()
          return
        }
        setState({ key, doc, pages: doc.numPages, error: null })
        onPageCount?.(doc.numPages)
      } catch {
        fail('Impossible d’afficher ce document PDF.')
      }
    })()

    return () => {
      cancelled = true
      if (task) void task.destroy()
    }
  }, [documentId, key, onPageCount, url])

  if (!documentId) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center py-12 text-xs">
        Aucune attestation reçue pour ce bail.
      </div>
    )
  }

  return (
    <div ref={ref} data-insurance-pdf-viewer="" className="flex min-w-0 flex-col gap-3">
      {key && state.key !== key ? (
        <>
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </>
      ) : state.error ? (
        <p className="text-muted-foreground py-8 text-center text-xs">{state.error}</p>
      ) : state.doc && width > 0 ? (
        Array.from({ length: state.pages }, (_, i) => (
          <PdfPageCanvas
            key={`${documentId}:${i + 1}`}
            doc={state.doc!}
            pageNumber={i + 1}
            width={width}
          />
        ))
      ) : null}
    </div>
  )
}
