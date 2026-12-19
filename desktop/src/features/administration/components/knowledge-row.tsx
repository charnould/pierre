import { FileText, Pencil, Table2, Trash2 } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'

import { DirectoryRow } from '@/shared/components/directory-list'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { FieldDescription } from '@/shared/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'
import type { KnowledgeBuild, KnowledgeProfile, KnowledgeSource } from '@/shared/types/knowledge'

import {
  type KnowledgeAssignmentSummary,
  knowledgeAssignmentSummary,
  knowledgeFileKind,
  type KnowledgeItemState,
  knowledgeItemState,
  knowledgeRowDescription,
  knowledgeRowTitle
} from './knowledge-model'

const stateLabel: Record<KnowledgeItemState, string> = {
  absent: 'Absent',
  unconfigured: 'À configurer',
  unassigned: 'Non affecté',
  pending: 'À construire',
  running: 'En cours',
  succeeded: 'OK',
  failed: 'KO'
}

const stateTooltip: Record<KnowledgeItemState, string> = {
  absent: 'Aucune source ne fournit cette table.',
  unconfigured: 'Choisissez la ligne d’en-tête de cet onglet Excel.',
  unassigned: 'Cette entrée n’est affectée à aucun profil.',
  pending: 'Cette entrée n’a pas encore été construite.',
  running: 'Reconstruction en cours.',
  succeeded: 'Dernière reconstruction réussie.',
  failed: 'Dernière tentative échouée — version précédente conservée.'
}

const stateBadgeVariant: Record<
  KnowledgeItemState,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  absent: 'outline',
  unconfigured: 'secondary',
  unassigned: 'outline',
  pending: 'secondary',
  running: 'secondary',
  succeeded: 'default',
  failed: 'destructive'
}

const assignmentGroups = (assignment: KnowledgeAssignmentSummary) =>
  [
    {
      key: 'chatbots',
      title: 'Chatbots',
      singular: 'chatbot',
      plural: 'chatbots',
      items: assignment.chatbots
    },
    {
      key: 'modules',
      title: 'Modules',
      singular: 'module',
      plural: 'modules',
      items: assignment.modules
    },
    {
      key: 'other',
      title: 'Inactifs',
      singular: 'inactif',
      plural: 'inactifs',
      items: assignment.other
    }
  ].filter((group) => group.items.length > 0)

function KnowledgeAssignmentMeta({ assignment }: { assignment: KnowledgeAssignmentSummary }) {
  const groups = assignmentGroups(assignment)
  if (groups.length === 0) return null
  const label = groups
    .map(
      (group) => `${group.items.length} ${group.items.length === 1 ? group.singular : group.plural}`
    )
    .join(' · ')
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        render={
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground m-0 inline h-auto border-0 bg-transparent p-0 text-xs font-normal"
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-72">
        {groups.map((group) => (
          <div key={group.key}>
            <div className="text-sm font-medium">{group.title}</div>
            <ul className="mt-0.5 flex flex-col text-xs">
              {group.items.map((name, index) => (
                <li key={`${group.key}:${index}`}>{name}</li>
              ))}
            </ul>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function IconAction({
  label,
  'aria-label': ariaLabel,
  onClick,
  children
}: {
  label: string
  'aria-label': string
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={ariaLabel}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

function KindIcon({ kind, state }: { kind: 'table' | 'document'; state: KnowledgeItemState }) {
  const Icon = kind === 'table' ? Table2 : FileText
  const color =
    state === 'failed'
      ? 'text-destructive'
      : state === 'succeeded'
        ? 'text-primary'
        : 'text-muted-foreground'
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={stateTooltip[state]}
            className={cn(
              'flex h-5 w-4 shrink-0 items-center justify-center [&_svg]:size-4',
              color
            )}
          />
        }
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent side="top">{stateTooltip[state]}</TooltipContent>
    </Tooltip>
  )
}

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(new Date(value))

export function KnowledgeRow({
  source,
  coreData,
  extractedAt,
  lastBuild,
  needsRebuild,
  profiles,
  onOpen,
  onDelete
}: {
  source: KnowledgeSource | null
  coreData?: { table: string; filename: string; label: string }
  extractedAt?: string | null
  lastBuild: KnowledgeBuild | null
  needsRebuild: boolean
  profiles: KnowledgeProfile[]
  onOpen: (source: KnowledgeSource) => void
  onDelete: (source: KnowledgeSource) => void
}) {
  const state = knowledgeItemState(source, lastBuild, needsRebuild)
  const title = knowledgeRowTitle(source, coreData)
  const description = knowledgeRowDescription(source, coreData)
  const assignment = source
    ? knowledgeAssignmentSummary(source, profiles)
    : { chatbots: [], modules: [], other: [] }
  const displayedTimestamp = source ? (extractedAt ?? source.updatedAt) : null

  return (
    <DirectoryRow onSelect={source ? () => onOpen(source) : undefined}>
      <div className="flex min-w-0 items-start gap-2 overflow-hidden">
        <KindIcon kind={knowledgeFileKind(source?.fileType)} state={state} />
        <div className="flex min-w-0 flex-1 flex-col items-start overflow-hidden">
          <div
            className={cn(
              'block w-full min-w-0 truncate text-sm leading-5 font-medium',
              coreData && 'font-mono'
            )}
          >
            {title}
          </div>
          {source?.fileType === 'intake' ? (
            <span className="text-muted-foreground truncate font-mono text-xs leading-4">
              {description}
            </span>
          ) : (
            <FieldDescription>{description}</FieldDescription>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-start">
        <Badge variant={stateBadgeVariant[state]}>{stateLabel[state]}</Badge>
        <KnowledgeAssignmentMeta assignment={assignment} />
      </div>
      <div className="text-muted-foreground text-start text-xs tabular-nums">
        {displayedTimestamp ? formatDate(displayedTimestamp) : '—'}
      </div>
      <div className="flex items-center gap-1 text-start">
        {source ? (
          <>
            <IconAction
              label="Modifier"
              aria-label={`Modifier ${title}`}
              onClick={(event) => {
                event.stopPropagation()
                onOpen(source)
              }}
            >
              <Pencil />
            </IconAction>
            {source.fileType !== 'intake' ? (
              <IconAction
                label={source.fileType === 'xlsx' ? 'Retirer' : 'Supprimer'}
                aria-label={
                  source.fileType === 'xlsx'
                    ? `Retirer ${source.sheetName ?? title}`
                    : `Supprimer ${source.originalName}`
                }
                onClick={(event) => {
                  event.stopPropagation()
                  onDelete(source)
                }}
              >
                <Trash2 />
              </IconAction>
            ) : null}
          </>
        ) : null}
      </div>
    </DirectoryRow>
  )
}
