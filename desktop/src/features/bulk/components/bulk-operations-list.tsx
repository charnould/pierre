import { Mails, Plus, Search } from 'lucide-react'

import { formatBulkOperationDate } from '@/features/bulk/lib/labels'
import {
  BULK_OPERATION_SORT_OPTIONS,
  type BulkOperationSortKey
} from '@/features/bulk/lib/sort-bulk-operations'
import {
  DirectoryList,
  DirectoryListLoading,
  DirectoryRow
} from '@/shared/components/directory-list'
import { DirectoryListChrome } from '@/shared/components/directory-list-chrome'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'
import { type BulkOperationSummary, lastBulkOperationEdit } from '@/shared/types/bulk-operations'

type BulkOperationsListProps = {
  url: string
  bulkOperations: BulkOperationSummary[]
  loading?: boolean
  query: string
  normalizedQuery: string
  onQueryChange: (query: string) => void
  sortKey: BulkOperationSortKey
  onSortKeyChange: (key: BulkOperationSortKey) => void
  selectedId?: string | null
  onSelect: (bulkOperation: BulkOperationSummary) => void
  onOpenReports: (bulkOperation: BulkOperationSummary) => void
  onNew: () => void
}

function LastEditor({ login, at }: { login: string; at: string }) {
  const avatar = useUserAvatar(login)
  const name = formatOrgCollaboratorLabel(login)
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Badge variant="outline" className="min-w-0">
        <UserAvatar photoUrl={avatar} name={name} login={login} size="sm" className="size-3.5!" />
        <span className="truncate">{name}</span>
      </Badge>
      <span className="text-xs whitespace-nowrap tabular-nums">{formatBulkOperationDate(at)}</span>
    </div>
  )
}

export function BulkOperationsList({
  url,
  bulkOperations,
  loading = false,
  query,
  normalizedQuery,
  onQueryChange,
  sortKey,
  onSortKeyChange,
  selectedId = null,
  onSelect,
  onOpenReports,
  onNew
}: BulkOperationsListProps) {
  useOrgUsers(url)

  const countLabel = loading
    ? null
    : `${bulkOperations.length} traitement${bulkOperations.length === 1 ? '' : 's'}`

  return (
    <section className="bg-background flex w-full min-w-0 flex-col [&:first-child>header]:border-t-0">
      <DirectoryListChrome
        title="Traitements de masse"
        countLabel={countLabel}
        searchLabel="Rechercher un traitement"
        query={query}
        onQueryChange={onQueryChange}
        sortKey={sortKey}
        sortOptions={BULK_OPERATION_SORT_OPTIONS}
        onSortKeyChange={onSortKeyChange}
        onNew={onNew}
      />
      <div className="bg-background w-full min-w-0">
        {loading ? (
          <DirectoryListLoading />
        ) : bulkOperations.length === 0 && normalizedQuery ? (
          <Empty className="min-h-60">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Search />
              </EmptyMedia>
              <EmptyTitle>Aucun résultat</EmptyTitle>
              <EmptyDescription>
                Aucun traitement ne correspond à « {query.trim()} ».
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : bulkOperations.length === 0 ? (
          <Empty className="min-h-60">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Mails />
              </EmptyMedia>
              <EmptyTitle>Traitez des locataires en lot</EmptyTitle>
              <EmptyDescription>
                Enregistrez une audience et ses messages, puis appliquez. Chaque exécution écrit les
                activités et fait avancer les dossiers.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" variant="outline" onClick={onNew}>
                <Plus data-icon="inline-start" />
                Créer un traitement
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <DirectoryList>
            {bulkOperations.map((bulkOperation) => {
              const last = lastBulkOperationEdit(bulkOperation.edits)
              return (
                <DirectoryRow
                  key={bulkOperation.id}
                  selected={bulkOperation.id === selectedId}
                  onSelect={() => onSelect(bulkOperation)}
                  className="grid-cols-[minmax(0,1fr)_minmax(12rem,auto)_8rem_7.5rem]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{bulkOperation.name}</p>
                    <p className="text-muted-foreground max-h-[2lh] overflow-hidden text-xs text-balance">
                      {bulkOperation.description || '—'}
                    </p>
                  </div>
                  {last ? (
                    <LastEditor login={last.by} at={last.at} />
                  ) : (
                    <span className="text-muted-foreground text-xs">—</span>
                  )}
                  <span className="text-xs whitespace-nowrap tabular-nums">
                    {bulkOperation.lastRunAt
                      ? formatBulkOperationDate(bulkOperation.lastRunAt)
                      : '—'}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenReports(bulkOperation)
                    }}
                  >
                    Historique
                  </Button>
                </DirectoryRow>
              )
            })}
          </DirectoryList>
        )}
      </div>
    </section>
  )
}
