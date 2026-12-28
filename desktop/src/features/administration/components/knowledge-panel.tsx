import type { KnowledgeSource } from '@pierre/shared/knowledge'
import { ArrowLeft, BookOpen, CircleAlert, ClipboardPen, KeyRound, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { DirectoryList, DirectoryListLoading } from '@/shared/components/directory-list'
import { Button } from '@/shared/components/ui/button'
import { Spinner } from '@/shared/components/ui/spinner'

import { useKnowledgeCatalog } from '../hooks/use-knowledge-catalog'
import { AdminEmpty, SearchInput, SectionHeader } from './admin-document-layout'
import { buildKnowledgeBuckets } from './knowledge-model'
import { KnowledgeRow } from './knowledge-row'
import { KnowledgeSourceDialog } from './knowledge-source-dialog'
import { OttoTokensDialog } from './otto-tokens-dialog'

export function KnowledgePanel({ url, onBack }: { url: string; onBack: () => void }) {
  const catalog = useKnowledgeCatalog(url)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<KnowledgeSource | null>(null)
  const [deleting, setDeleting] = useState<KnowledgeSource | null>(null)
  const [ottoOpen, setOttoOpen] = useState(false)

  const buckets = useMemo(
    () =>
      buildKnowledgeBuckets(catalog.data?.sources ?? [], catalog.data?.coreDataTables ?? [], query),
    [catalog.data?.coreDataTables, catalog.data?.sources, query]
  )
  const itemCount =
    buckets.coreData.filter(({ source }) => source !== null).length +
    buckets.intakes.length +
    buckets.other.length
  const shared = {
    onOpen: setEditing,
    onDelete: setDeleting
  }

  async function handleUpload() {
    const next = await catalog.upload()
    if (next) setEditing(next)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="border-border bg-background flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <Button type="button" variant="outline" size="icon-sm" aria-label="Retour" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <SearchInput value={query} label="Rechercher une source" onChange={setQuery} />
        <div className="min-w-0 flex-1" />
        <Button type="button" variant="outline" size="sm" onClick={() => setOttoOpen(true)}>
          <KeyRound data-icon="inline-start" />
          Jetons OTTO
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={catalog.uploading}
          onClick={() => void handleUpload()}
        >
          {catalog.uploading ? <Spinner /> : <Plus data-icon="inline-start" />}
          Ajouter des fichiers
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        {!catalog.data && !catalog.loadError ? (
          <DirectoryListLoading />
        ) : catalog.loadError ? (
          <AdminEmpty
            icon={CircleAlert}
            title="Encyclopédie indisponible"
            description={catalog.loadError}
          >
            <Button type="button" variant="outline" onClick={() => void catalog.load()}>
              Réessayer
            </Button>
          </AdminEmpty>
        ) : (
          <div className="flex min-w-0 flex-col">
            <section>
              <SectionHeader title="Core Data HLM" count={buckets.coreData.length} />
              <DirectoryList>
                {buckets.coreData.map(({ contract, source }) => (
                  <KnowledgeRow
                    key={contract.table}
                    source={source}
                    coreData={contract}
                    extractedAt={catalog.data?.coreMeta?.extractions[contract.filename] ?? null}
                    {...shared}
                  />
                ))}
              </DirectoryList>
            </section>
            <section>
              <SectionHeader title="Collectes" count={buckets.intakes.length} />
              {buckets.intakes.length > 0 ? (
                <DirectoryList>
                  {buckets.intakes.map((s) => (
                    <KnowledgeRow key={s.id} source={s} {...shared} />
                  ))}
                </DirectoryList>
              ) : !query.trim() ? (
                <AdminEmpty
                  icon={ClipboardPen}
                  title="Aucune collecte publiée"
                  description="Activez « Rejoindre l’encyclopédie » sur une collecte publiée pour la voir apparaître ici."
                />
              ) : null}
            </section>
            <section>
              <SectionHeader title="Autres sources" count={buckets.other.length} />
              {buckets.other.length > 0 ? (
                <DirectoryList>
                  {buckets.other.map((s) => (
                    <KnowledgeRow key={s.id} source={s} {...shared} />
                  ))}
                </DirectoryList>
              ) : itemCount === 0 ? (
                <AdminEmpty
                  icon={BookOpen}
                  title="Aucune autre source"
                  description="Ajoutez les premiers documents de cette organisation."
                />
              ) : null}
            </section>
          </div>
        )}
      </div>

      {editing && catalog.data ? (
        <KnowledgeSourceDialog
          key={editing.id}
          url={url}
          source={editing}
          onClose={() => setEditing(null)}
          onSaved={catalog.replaceSource}
        />
      ) : null}
      {ottoOpen ? <OttoTokensDialog url={url} onClose={() => setOttoOpen(false)} /> : null}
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
        onConfirm={async () => {
          if (deleting && (await catalog.removeSource(deleting))) setDeleting(null)
        }}
      />
    </div>
  )
}
