import { Download, FileArchive, Paperclip } from 'lucide-react'
import { useState } from 'react'

import { useActivityRailActions } from '@/features/activity/lib/activity-rail-context'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import {
  downloadDocumentWithToast,
  exportIntakeZipWithToast
} from '@/features/intakes/lib/intake-downloads'
import { UpdateArticleBody } from '@/features/updates/components/update-article-body'
import { UpdatesEntryMeta } from '@/features/updates/components/updates-entry-meta'
import { useUpdateArticle } from '@/features/updates/hooks/use-update-article'
import { DocumentPageShell } from '@/shared/components/document-layout'
import { formatActivityValue } from '@/shared/components/timeline/timeline-bodies'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Spinner } from '@/shared/components/ui/spinner'
import { formatAttachmentBytes } from '@/shared/lib/attachment-files'
import { instanceTimezone } from '@/shared/lib/instance-customization'

function fmtDate(iso: string) {
  return Number.isNaN(Date.parse(iso))
    ? iso
    : new Intl.DateTimeFormat('fr-FR', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: instanceTimezone()
      }).format(new Date(iso))
}

function IntakeBody({
  target,
  url
}: {
  target: Extract<ReaderTarget, { kind: 'intake' }>
  url?: string
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const { content } = target
  const values = Object.entries(content.values ?? {})
  const files = content.files ?? []

  function download(documentId: string, filename: string) {
    if (!url) return
    setBusy(documentId)
    void downloadDocumentWithToast({
      url,
      id: documentId,
      filename
    }).finally(() => setBusy(null))
  }

  return (
    <>
      <p className="text-muted-foreground text-xs tabular-nums">{fmtDate(target.date)}</p>
      {content.note ? <p className="text-sm leading-relaxed">{content.note}</p> : null}
      {values.length > 0 ? (
        <dl className="grid grid-cols-1 gap-3 border-t pt-4">
          {values.map(([label, val]) => (
            <div key={label} className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
              <dd className="text-sm break-words whitespace-pre-wrap">
                {formatActivityValue(val)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {files.length > 0 && url ? (
        <div className="flex flex-col gap-2 border-t pt-4">
          <p className="text-muted-foreground text-xs font-medium">Pièces jointes</p>
          <div className="flex flex-wrap gap-2">
            {files.map((f) => (
              <Button
                key={f.id_document}
                type="button"
                variant="outline"
                size="sm"
                disabled={busy === f.id_document}
                onClick={() => download(f.id_document, f.nom_fichier)}
              >
                {busy === f.id_document ? (
                  <Spinner />
                ) : (
                  <Paperclip data-icon="inline-start" aria-hidden />
                )}
                <span>{f.nom_fichier}</span>
                <span className="text-muted-foreground text-xs tabular-nums">
                  ({formatAttachmentBytes(f.taille_octets)})
                </span>
                <Download data-icon="inline-end" aria-hidden />
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

export function ActivityReaderOverlay({ target, url }: { target: ReaderTarget; url?: string }) {
  const { closeReader } = useActivityRailActions()
  const [exporting, setExporting] = useState(false)
  const { markdown, loading, error } = useUpdateArticle(
    target.kind === 'update' ? target.slug : null
  )
  function onExport() {
    if (target.kind !== 'intake' || !url) return
    setExporting(true)
    void exportIntakeZipWithToast({ url, id: target.intakeId }).finally(() => setExporting(false))
  }
  const action =
    target.kind === 'intake' && url ? (
      <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={onExport}>
        {exporting ? <Spinner /> : <FileArchive data-icon="inline-start" />}
        Exporter en ZIP
      </Button>
    ) : undefined

  return (
    <div
      data-tab-panel
      className="bg-background absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden"
    >
      <DocumentPageShell title={target.title} onBack={closeReader} headerAction={action}>
        <Card>
          <CardContent>
            <div className="flex flex-col gap-4">
              {target.kind === 'intake' ? (
                <IntakeBody
                  key={`${target.intakeId}:${target.content.submissionId ?? target.date}`}
                  target={target}
                  url={url}
                />
              ) : (
                <>
                  <UpdatesEntryMeta date={target.date} />
                  {loading ? (
                    <p className="text-muted-foreground flex items-center gap-2 text-sm">
                      <Spinner className="size-4" />
                      Chargement…
                    </p>
                  ) : error ? (
                    <p className="text-destructive text-sm">{error}</p>
                  ) : markdown ? (
                    <UpdateArticleBody markdown={markdown} />
                  ) : null}
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </DocumentPageShell>
    </div>
  )
}
