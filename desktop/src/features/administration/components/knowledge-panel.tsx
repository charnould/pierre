import { BookOpen, CircleAlert, ClipboardPen } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'

import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { DirectoryList, DirectoryListLoading } from '@/shared/components/directory-list'
import { Button } from '@/shared/components/ui/button'
import { CardTitle } from '@/shared/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import type { KnowledgeSource } from '@/shared/types/knowledge'

import { useKnowledgeCatalog } from '../hooks/use-knowledge-catalog'
import { buildKnowledgeBuckets } from './knowledge-model'
import { KnowledgeRow } from './knowledge-row'
import { KnowledgeSourceDialog } from './knowledge-source-dialog'
import { KnowledgeToolbar } from './knowledge-toolbar'
import { KnowledgeWorkbookImportDialog } from './knowledge-workbook-import-dialog'
import { OttoTokensDialog } from './otto-tokens-dialog'

type KnowledgePanelProps = {
  url: string
  onBack: () => void
}

function KnowledgeBucketSection({
  title,
  count,
  children
}: {
  title: string
  count: number
  children: ReactNode
}) {
  return (
    <section>
      <header className="border-border bg-background flex items-baseline gap-2 border-b px-4 py-2">
        <CardTitle className="m-0">{title}</CardTitle>
        <span className="text-muted-foreground text-sm leading-5">·</span>
        <span className="text-muted-foreground text-sm leading-5 tabular-nums">{count}</span>
      </header>
      {children}
    </section>
  )
}

export function KnowledgePanel({ url, onBack }: KnowledgePanelProps) {
  const catalog = useKnowledgeCatalog(url)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<KnowledgeSource | null>(null)
  const [deleting, setDeleting] = useState<KnowledgeSource | null>(null)
  const [ottoTokensOpen, setOttoTokensOpen] = useState(false)

  const buckets = useMemo(
    () =>
      buildKnowledgeBuckets(catalog.data?.sources ?? [], catalog.data?.coreDataTables ?? [], query),
    [catalog.data?.coreDataTables, catalog.data?.sources, query]
  )
  const itemCount =
    buckets.coreData.filter(({ source }) => source !== null).length +
    buckets.intakes.length +
    buckets.other.length
  const buildActive =
    catalog.data?.lastBuild?.status === 'queued' || catalog.data?.lastBuild?.status === 'running'

  async function confirmDelete() {
    if (!deleting) return
    const removed = await catalog.removeSource(deleting)
    if (removed) setDeleting(null)
  }

  async function upload() {
    const nextToEdit = await catalog.upload()
    if (nextToEdit) setEditing(nextToEdit)
  }

  const rowSharedProps = {
    lastBuild: catalog.data?.lastBuild ?? null,
    needsRebuild: catalog.data?.needsRebuild ?? false,
    profiles: catalog.data?.profiles ?? [],
    onOpen: setEditing,
    onDelete: setDeleting
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <KnowledgeToolbar
        query={query}
        lastBuild={catalog.data?.lastBuild ?? null}
        needsRebuild={catalog.data?.needsRebuild ?? false}
        buildActive={buildActive}
        uploading={catalog.uploading}
        onBack={onBack}
        onQueryChange={setQuery}
        onOpenOttoTokens={() => setOttoTokensOpen(true)}
        onRebuild={() => void catalog.rebuild()}
        onUpload={() => void upload()}
      />

      <div className="min-h-0 flex-1 overflow-auto">
        {!catalog.data && !catalog.loadError ? (
          <DirectoryListLoading />
        ) : catalog.loadError ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleAlert />
              </EmptyMedia>
              <EmptyTitle>Encyclopédie indisponible</EmptyTitle>
              <EmptyDescription>{catalog.loadError}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" variant="outline" onClick={() => void catalog.load()}>
                Réessayer
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="flex min-w-0 flex-col">
            <KnowledgeBucketSection title="Core Data HLM" count={buckets.coreData.length}>
              <DirectoryList>
                {buckets.coreData.map(({ contract, source }) => (
                  <KnowledgeRow
                    key={contract.table}
                    source={source}
                    coreData={contract}
                    extractedAt={catalog.data?.coreMeta?.extractions[contract.filename] ?? null}
                    {...rowSharedProps}
                  />
                ))}
              </DirectoryList>
            </KnowledgeBucketSection>

            <KnowledgeBucketSection title="Collectes" count={buckets.intakes.length}>
              {buckets.intakes.length > 0 ? (
                <DirectoryList>
                  {buckets.intakes.map((source) => (
                    <KnowledgeRow key={source.id} source={source} {...rowSharedProps} />
                  ))}
                </DirectoryList>
              ) : !query.trim() ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ClipboardPen />
                    </EmptyMedia>
                    <EmptyTitle>Aucune collecte publiée</EmptyTitle>
                    <EmptyDescription>
                      Activez « Rejoindre l’encyclopédie » sur une collecte publiée pour la voir
                      apparaître ici.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : null}
            </KnowledgeBucketSection>

            <KnowledgeBucketSection title="Autres sources" count={buckets.other.length}>
              {buckets.other.length > 0 ? (
                <DirectoryList>
                  {buckets.other.map((source) => (
                    <KnowledgeRow key={source.id} source={source} {...rowSharedProps} />
                  ))}
                </DirectoryList>
              ) : itemCount === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <BookOpen />
                    </EmptyMedia>
                    <EmptyTitle>Aucune autre source</EmptyTitle>
                    <EmptyDescription>
                      Ajoutez les premiers documents de cette organisation.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : null}
            </KnowledgeBucketSection>
          </div>
        )}
      </div>

      {editing && catalog.data ? (
        editing.fileType === 'xlsx' ? (
          <KnowledgeWorkbookImportDialog
            key={editing.id}
            url={url}
            source={editing}
            onClose={() => setEditing(null)}
            onSaved={catalog.replaceSource}
          />
        ) : (
          <KnowledgeSourceDialog
            key={editing.id}
            url={url}
            source={editing}
            onClose={() => setEditing(null)}
            onSaved={catalog.replaceSource}
          />
        )
      ) : null}

      {ottoTokensOpen ? (
        <OttoTokensDialog url={url} onClose={() => setOttoTokensOpen(false)} />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.fileType === 'xlsx' ? 'Retirer l’onglet' : 'Supprimer le fichier'}
        description={
          deleting?.fileType === 'xlsx'
            ? `L’onglet ${deleting.sheetName ?? deleting.title} de ${deleting.originalName} sera retiré de l’encyclopédie.`
            : deleting
              ? `${deleting.originalName} sera supprimé définitivement.`
              : 'Ce fichier sera supprimé définitivement.'
        }
        confirmLabel={deleting?.fileType === 'xlsx' ? 'Retirer' : 'Supprimer'}
        confirmVariant="destructive"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
