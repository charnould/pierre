import { useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { Skeleton } from '@/shared/components/ui/skeleton'

type PdfJsModule = typeof import('pdfjs-dist')
type PdfDocumentProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>

let pdfjsPromise: Promise<PdfJsModule> | null = null

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      if (typeof window !== 'undefined' && mod.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = new URL(
          './assets/pdf.worker.mjs',
          window.location.href
        ).toString()
      }
      return mod
    })
  }
  return pdfjsPromise
}

function PdfPageCanvas({
  doc,
  pageNumber,
  containerWidth
}: {
  doc: PdfDocumentProxy
  pageNumber: number
  containerWidth: number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || containerWidth <= 0) return

    let cancelled = false
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null

    void doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return
        const unscaled = page.getViewport({ scale: 1 })
        const cssScale = containerWidth / unscaled.width
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const viewport = page.getViewport({ scale: cssScale * dpr })

        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        canvas.style.width = `${Math.floor(unscaled.width * cssScale)}px`
        canvas.style.height = `${Math.floor(unscaled.height * cssScale)}px`

        const ctx = canvas.getContext('2d')
        if (!ctx) return
        renderTask = page.render({ canvas, canvasContext: ctx, viewport })
        return renderTask.promise
      })
      .catch(() => {
        // Ignore cancelled render tasks during resize or unmount
      })

    return () => {
      cancelled = true
      renderTask?.cancel()
    }
  }, [containerWidth, doc, pageNumber])

  return (
    <canvas
      ref={canvasRef}
      aria-label={`Page ${pageNumber}`}
      className="border-border/60 bg-background block w-full rounded-sm border"
    />
  )
}

type ViewerState = {
  key: string
  doc: PdfDocumentProxy | null
  pageCount: number
  error: string | null
}

type InsuranceDocumentViewerProps = {
  url: string | undefined
  pieceId: string | null
  onPageCount?: (count: number) => void
}

export function InsuranceDocumentViewer({
  url,
  pieceId,
  onPageCount
}: InsuranceDocumentViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const loadKey = url && pieceId ? `${url}\u0000${pieceId}` : ''
  const [state, setState] = useState<ViewerState>({
    key: '',
    doc: null,
    pageCount: 0,
    error: null
  })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateWidth = () => {
      const next = Math.floor(el.clientWidth)
      if (next > 0) setContainerWidth(next)
    }
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!loadKey || !url || !pieceId || !serverApi.getInsuranceDocument) {
      onPageCount?.(0)
      return
    }

    let cancelled = false
    let loadingTask: ReturnType<PdfJsModule['getDocument']> | null = null
    onPageCount?.(0)

    void (async () => {
      try {
        const buffer = await serverApi.getInsuranceDocument({ url, id: pieceId })
        if (cancelled) return
        if (!buffer || buffer.byteLength === 0) {
          setState({ key: loadKey, doc: null, pageCount: 0, error: 'Document introuvable.' })
          return
        }
        const pdfjs = await loadPdfJs()
        if (cancelled) return
        const task = pdfjs.getDocument({ data: new Uint8Array(buffer) })
        loadingTask = task
        const nextDoc = await task.promise
        if (cancelled) {
          void task.destroy()
          return
        }
        setState({ key: loadKey, doc: nextDoc, pageCount: nextDoc.numPages, error: null })
        onPageCount?.(nextDoc.numPages)
      } catch {
        if (!cancelled) {
          setState({
            key: loadKey,
            doc: null,
            pageCount: 0,
            error: 'Impossible d’afficher ce document PDF.'
          })
        }
      }
    })()

    return () => {
      cancelled = true
      if (loadingTask) void loadingTask.destroy()
    }
  }, [loadKey, onPageCount, pieceId, url])

  if (!pieceId) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center py-12 text-xs">
        Aucune attestation reçue pour ce bail.
      </div>
    )
  }

  const settled = state.key === loadKey
  const loading = Boolean(loadKey && !settled)

  return (
    <div ref={containerRef} data-insurance-pdf-viewer="" className="flex min-w-0 flex-col gap-3">
      {loading ? (
        <>
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </>
      ) : state.error ? (
        <p className="text-muted-foreground py-8 text-center text-xs">{state.error}</p>
      ) : state.doc && containerWidth > 0 ? (
        Array.from({ length: state.pageCount }, (_, idx) => (
          <PdfPageCanvas
            key={`${pieceId}:${idx + 1}`}
            doc={state.doc!}
            pageNumber={idx + 1}
            containerWidth={containerWidth}
          />
        ))
      ) : null}
    </div>
  )
}
