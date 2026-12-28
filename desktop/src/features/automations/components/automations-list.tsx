import type { AutomationRecord } from '@pierre/shared/automations'
import { Pin, Plus, Square, Workflow } from 'lucide-react'

import { AutomationRunsMenu } from '@/features/automations/components/automation-runs-menu'
import {
  formatGenerationDate,
  runOutcomeDisplay
} from '@/features/automations/lib/automation-list-display'
import { CollaboratorAccessAvatars } from '@/shared/components/collaborator-access-avatars'
import { DirectoryRow } from '@/shared/components/directory-list'
import { DirectoryPage } from '@/shared/components/directory-page'
import { IconTooltipButton } from '@/shared/components/form-fields'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Spinner } from '@/shared/components/ui/spinner'
import { useDirectoryFilterSort } from '@/shared/hooks/use-directory-filter-sort'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import { compareLocale, timeOrFallback } from '@/shared/lib/sort-directory'

const SORT_OPTIONS = [
  { value: 'last_run_desc', label: 'Dernière génération (récent)' },
  { value: 'last_run_asc', label: 'Dernière génération (ancien)' },
  { value: 'next_run_asc', label: 'Prochaine exécution' },
  { value: 'owner_asc', label: 'Propriétaire (A→Z)' },
  { value: 'name_asc', label: 'Nom (A→Z)' }
] as const

type SortKey = (typeof SORT_OPTIONS)[number]['value']

const SORTERS: Record<SortKey, (a: AutomationRecord, b: AutomationRecord) => number> = {
  last_run_desc: (a, b) =>
    timeOrFallback(b.lastRunAt, -Infinity) - timeOrFallback(a.lastRunAt, -Infinity),
  last_run_asc: (a, b) =>
    timeOrFallback(a.lastRunAt, Infinity) - timeOrFallback(b.lastRunAt, Infinity),
  next_run_asc: (a, b) =>
    timeOrFallback(a.nextRunAt, Infinity) - timeOrFallback(b.nextRunAt, Infinity),
  owner_asc: (a, b) => compareLocale(a.owner, b.owner),
  name_asc: () => 0
}

export function AutomationsList({
  automations,
  loading = false,
  url,
  agentName,
  canManage,
  selectedId = null,
  onSelect,
  onTogglePin,
  onStopRun,
  onNew
}: {
  automations: AutomationRecord[]
  loading?: boolean
  url?: string
  agentName: string
  canManage: (a: AutomationRecord) => boolean
  selectedId?: string | null
  onSelect: (a: AutomationRecord) => void
  onTogglePin: (a: AutomationRecord) => void
  onStopRun: (a: AutomationRecord) => void
  onNew: () => void
}) {
  useOrgUsers(url)
  const { items, query, setQuery, sortKey, setSortKey } = useDirectoryFilterSort<
    AutomationRecord,
    SortKey
  >({
    items: automations,
    defaultSort: 'last_run_desc',
    matchesQuery: (a, q) =>
      [a.name, a.owner, a.description, ...a.mentions].join(' ').toLowerCase().includes(q),
    compare: (a, b, key) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      SORTERS[key](a, b) ||
      compareLocale(a.name, b.name)
  })

  return (
    <DirectoryPage
      title="Automatisations"
      countLabel={loading ? null : `${items.length} automatisation${items.length === 1 ? '' : 's'}`}
      searchLabel="Rechercher une automatisation"
      query={query}
      onQueryChange={setQuery}
      sortKey={sortKey}
      sortOptions={SORT_OPTIONS}
      onSortKeyChange={setSortKey}
      onNew={onNew}
      loading={loading}
      items={items}
      totalCount={automations.length}
      emptyIcon={<Workflow />}
      emptyTitle="Commencez à automatiser vos tâches"
      emptyDescription={`Créez votre première automatisation pour laisser ${agentName} travailler à votre place. Rapports, analyses, réponses… chaque exécution vous est notifiée automatiquement.`}
      emptyAction={
        <Button type="button" variant="outline" onClick={onNew}>
          <Plus data-icon="inline-start" />
          Créer une automatisation
        </Button>
      }
      noMatchDescription={`Aucune automatisation ne correspond à « ${query.trim()} ».`}
      renderRow={(a) => {
        const outcome = runOutcomeDisplay(a)
        const pinned = Boolean(a.pinned)
        return (
          <DirectoryRow key={a.id} selected={a.id === selectedId} onSelect={() => onSelect(a)}>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{a.name}</p>
              <p className="text-muted-foreground max-h-2lh overflow-hidden text-xs text-balance">
                {a.description || '—'}
              </p>
            </div>
            <CollaboratorAccessAvatars owner={a.owner} mentions={a.mentions} />
            <span className="flex items-center gap-1 text-xs whitespace-nowrap">
              {a.status === 'running' ? (
                <>
                  <Badge variant="secondary">
                    <Spinner data-icon="inline-start" />
                    En cours
                  </Badge>
                  {canManage(a) ? (
                    <IconTooltipButton
                      label="Interrompre la génération"
                      size="icon-xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        onStopRun(a)
                      }}
                    >
                      <Square />
                    </IconTooltipButton>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="tabular-nums">{formatGenerationDate(a.lastRunAt)}</span>
                  {outcome ? <TableCellValue display={outcome} /> : null}
                  <span className="text-muted-foreground" aria-hidden>
                    →
                  </span>
                  <span className="tabular-nums">{formatGenerationDate(a.nextRunAt)}</span>
                </>
              )}
            </span>
            <div className="flex items-center gap-1">
              <AutomationRunsMenu automation={a} url={url} />
              <IconTooltipButton
                label={pinned ? 'Désépingler' : 'Épingler'}
                size="icon-xs"
                aria-pressed={pinned}
                revealOnGroupHover={!pinned}
                onClick={(e) => {
                  e.stopPropagation()
                  onTogglePin(a)
                }}
              >
                <Pin className={pinned ? 'fill-current' : undefined} />
              </IconTooltipButton>
            </div>
          </DirectoryRow>
        )
      }}
    />
  )
}
