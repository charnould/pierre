import type * as Bulk from '@pierre/shared/bulk-operations'
import { lastBulkOperationEdit } from '@pierre/shared/bulk-operations'
import { Mails, Plus } from 'lucide-react'

import { formatBulkOperationDate } from '@/features/bulk/lib/labels'
import { DirectoryRow } from '@/shared/components/directory-list'
import { DirectoryPage } from '@/shared/components/directory-page'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'

export type BulkOperationSortKey =
  'modified_desc' | 'modified_asc' | 'last_run_desc' | 'last_run_asc' | 'name_asc'

const BULK_OPERATION_SORT_OPTIONS = [
  { value: 'modified_desc', label: 'Modification (récent)' },
  { value: 'modified_asc', label: 'Modification (ancien)' },
  { value: 'last_run_desc', label: 'Dernier run (récent)' },
  { value: 'last_run_asc', label: 'Dernier run (ancien)' },
  { value: 'name_asc', label: 'Nom (A→Z)' }
] as const

function LastEditor(p: { login: string; at: string }) {
  const avatar = useUserAvatar(p.login)
  const name = formatOrgCollaboratorLabel(p.login)
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Badge variant="outline" className="min-w-0">
        <UserAvatar photoUrl={avatar} name={name} login={p.login} size="sm" className="size-3.5!" />
        <span className="truncate">{name}</span>
      </Badge>
      <span className="text-xs whitespace-nowrap tabular-nums">
        {formatBulkOperationDate(p.at)}
      </span>
    </div>
  )
}

export function BulkOperationsList(p: {
  url: string
  bulkOperations: Bulk.BulkOperationSummary[]
  totalCount?: number
  loading?: boolean
  query: string
  normalizedQuery?: string
  onQueryChange: (query: string) => void
  sortKey: BulkOperationSortKey
  onSortKeyChange: (key: BulkOperationSortKey) => void
  selectedId?: string | null
  onSelect: (bulkOperation: Bulk.BulkOperationSummary) => void
  onOpenReports: (bulkOperation: Bulk.BulkOperationSummary) => void
  onNew: () => void
}) {
  useOrgUsers(p.url)
  const loading = p.loading ?? false
  const totalCount =
    p.totalCount ??
    (p.normalizedQuery || p.query.trim()
      ? Math.max(p.bulkOperations.length, 1)
      : p.bulkOperations.length)

  return (
    <DirectoryPage
      title="Traitements de masse"
      countLabel={
        loading
          ? null
          : `${p.bulkOperations.length} traitement${p.bulkOperations.length === 1 ? '' : 's'}`
      }
      searchLabel="Rechercher un traitement"
      query={p.query}
      onQueryChange={p.onQueryChange}
      sortKey={p.sortKey}
      sortOptions={BULK_OPERATION_SORT_OPTIONS}
      onSortKeyChange={p.onSortKeyChange}
      onNew={p.onNew}
      loading={loading}
      items={p.bulkOperations}
      totalCount={totalCount}
      emptyIcon={<Mails />}
      emptyTitle="Traitez des locataires en lot"
      emptyDescription="Enregistrez une audience et ses messages, puis appliquez. Chaque exécution écrit les activités et fait avancer les dossiers."
      emptyAction={
        <Button type="button" variant="outline" onClick={p.onNew}>
          <Plus data-icon="inline-start" />
          Créer un traitement
        </Button>
      }
      noMatchDescription={`Aucun traitement ne correspond à « ${p.query.trim()} ».`}
      renderRow={(op) => {
        const last = lastBulkOperationEdit(op.edits)
        return (
          <DirectoryRow
            key={op.id}
            selected={op.id === (p.selectedId ?? null)}
            onSelect={() => p.onSelect(op)}
            className="grid-cols-bulk-ops"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{op.name}</p>
              <p className="text-muted-foreground max-h-2lh overflow-hidden text-xs text-balance">
                {op.description || '—'}
              </p>
            </div>
            {last ? (
              <LastEditor login={last.by} at={last.at} />
            ) : (
              <span className="text-muted-foreground text-xs">—</span>
            )}
            <span className="text-xs whitespace-nowrap tabular-nums">
              {op.lastRunAt ? formatBulkOperationDate(op.lastRunAt) : '—'}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                p.onOpenReports(op)
              }}
            >
              Historique
            </Button>
          </DirectoryRow>
        )
      }}
    />
  )
}
