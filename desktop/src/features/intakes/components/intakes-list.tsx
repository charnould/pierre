import type { IntakeRecord } from '@pierre/shared/intakes'
import {
  BookOpen,
  ClipboardPen,
  Copy,
  Eraser,
  Eye,
  FileArchive,
  Globe,
  Link2Off,
  Lock,
  LockOpen,
  type LucideIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2
} from 'lucide-react'

import {
  compareIntakes,
  INTAKE_SORT_OPTIONS,
  INTAKE_STATUS_META,
  type IntakeMenuAction,
  type IntakeSortKey,
  matchesIntakeQuery
} from '@/features/intakes/lib/intake-ui'
import { CollaboratorAccessAvatars } from '@/shared/components/collaborator-access-avatars'
import { DirectoryRow } from '@/shared/components/directory-list'
import { DirectoryPage } from '@/shared/components/directory-page'
import { IconTooltipButton } from '@/shared/components/form-fields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import { useDirectoryFilterSort } from '@/shared/hooks/use-directory-filter-sort'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import { canManageCollaboratorResource } from '@/shared/lib/collaborator-access'
import { formatDateTime } from '@/shared/lib/format-fr'
import { requestSetup } from '@/shared/lib/open-setup'

type MenuSpec = [boolean, string, LucideIcon, () => void, boolean?]

function renderMenu(specs: MenuSpec[]) {
  return specs
    .filter(([show]) => show)
    .map(([, label, Icon, onClick, destructive]) => (
      <DropdownMenuItem
        key={label}
        variant={destructive ? 'destructive' : undefined}
        onClick={onClick}
      >
        <Icon />
        {label}
      </DropdownMenuItem>
    ))
}

export function IntakesList({
  intakes,
  loading = false,
  url,
  userLogin,
  isAdministrator,
  selectedId,
  onSelect,
  onNew,
  onPreview,
  onCopyLink,
  onExportZip,
  onAction
}: {
  intakes: IntakeRecord[]
  loading?: boolean
  url: string | undefined
  userLogin: string
  isAdministrator: boolean
  selectedId: string | null
  onSelect: (intake: IntakeRecord) => void
  onNew: () => void
  onPreview: (intake: IntakeRecord) => void
  onCopyLink: (intake: IntakeRecord) => void
  onExportZip: (intake: IntakeRecord) => void
  onAction: (action: IntakeMenuAction, intake: IntakeRecord) => void
}) {
  useOrgUsers(url)
  const { items, query, setQuery, sortKey, setSortKey } = useDirectoryFilterSort<
    IntakeRecord,
    IntakeSortKey
  >({
    items: intakes,
    defaultSort: 'recent',
    matchesQuery: matchesIntakeQuery,
    compare: compareIntakes
  })

  return (
    <DirectoryPage
      title="Formulaires"
      countLabel={loading ? null : `${items.length} formulaire${items.length === 1 ? '' : 's'}`}
      searchLabel="Rechercher un formulaire"
      query={query}
      onQueryChange={setQuery}
      sortKey={sortKey}
      sortOptions={INTAKE_SORT_OPTIONS}
      onSortKeyChange={setSortKey}
      onNew={onNew}
      loading={loading}
      items={items}
      totalCount={intakes.length}
      emptyIcon={<ClipboardPen />}
      emptyTitle="Créez votre premier formulaire"
      emptyDescription="Concevez un formulaire public pour recueillir des réponses, des pièces jointes et les exploiter dans l’encyclopédie ou en archive ZIP."
      emptyAction={
        <Button type="button" variant="outline" onClick={onNew}>
          <Plus data-icon="inline-start" />
          Créer un formulaire
        </Button>
      }
      noMatchDescription={`Aucun formulaire ne correspond à « ${query.trim()} ».`}
      renderRow={(intake) => {
        const manageable = canManageCollaboratorResource(intake.owner, userLogin, isAdministrator)
        const hasLink = intake.status === 'published' && Boolean(intake.token)
        const status = INTAKE_STATUS_META[intake.status]
        function act(kind: IntakeMenuAction) {
          return () => onAction(kind, intake)
        }
        const primary: MenuSpec[] = [
          [manageable, 'Modifier', Pencil, () => onSelect(intake)],
          [true, 'Prévisualiser', Eye, () => onPreview(intake)],
          [hasLink, 'Copier le lien public', Copy, () => onCopyLink(intake)],
          [Boolean(intake.publishedAt), 'Exporter en ZIP', FileArchive, () => onExportZip(intake)],
          [
            intake.publishToKnowledge && isAdministrator,
            'Ouvrir l’Encyclopédie',
            BookOpen,
            () => requestSetup('knowledge')
          ]
        ]
        const manage: MenuSpec[] = manageable
          ? [
              [intake.status === 'draft', 'Publier', Globe, act('publish')],
              [
                intake.status === 'published',
                'Révoquer et régénérer le lien',
                Link2Off,
                act('revoke')
              ],
              [intake.status === 'published', 'Clôturer', Lock, act('close')],
              [intake.status === 'closed', 'Rouvrir', LockOpen, act('reopen')],
              [Boolean(intake.publishedAt), 'Purger les réponses', Eraser, act('purge'), true],
              [true, 'Supprimer', Trash2, act('delete'), true]
            ]
          : []

        return (
          <DirectoryRow
            key={intake.id}
            selected={intake.id === selectedId}
            onSelect={() => onSelect(intake)}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium">{intake.name}</p>
                {intake.publishToKnowledge ? <Badge variant="outline">Encyclopédie</Badge> : null}
              </div>
              <p className="text-muted-foreground max-h-2lh overflow-hidden text-xs text-balance">
                {intake.description || '—'}
              </p>
            </div>
            <CollaboratorAccessAvatars owner={intake.owner} mentions={intake.mentions} />
            <div className="flex items-center gap-2 text-xs whitespace-nowrap">
              <Badge variant={status.variant}>{status.label}</Badge>
              <span className="tabular-nums">
                {intake.submissionCount} réponse
                {intake.submissionCount === 1 ? '' : 's'}
              </span>
              {intake.lastSubmissionAt ? (
                <>
                  <span className="text-muted-foreground" aria-hidden>
                    ·
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {formatDateTime(intake.lastSubmissionAt)}
                  </span>
                </>
              ) : null}
            </div>
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              {hasLink ? (
                <IconTooltipButton
                  label="Copier le lien public"
                  size="icon-xs"
                  onClick={() => onCopyLink(intake)}
                >
                  <Copy />
                </IconTooltipButton>
              ) : null}
              <IconTooltipButton
                label="Prévisualiser"
                size="icon-xs"
                onClick={() => onPreview(intake)}
              >
                <Eye />
              </IconTooltipButton>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Actions du formulaire"
                    />
                  }
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {renderMenu(primary)}
                  {manage.length > 0 ? <DropdownMenuSeparator /> : null}
                  {renderMenu(manage)}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </DirectoryRow>
        )
      }}
    />
  )
}
