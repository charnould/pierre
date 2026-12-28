import type { KnowledgeVisibility } from '@pierre/shared/access'
import type { KnowledgeSource } from '@pierre/shared/knowledge'
import { FileText, Pencil, Table2, Trash2 } from 'lucide-react'

import { DirectoryRow } from '@/shared/components/directory-list'
import { IconTooltipButton } from '@/shared/components/form-fields'
import { Badge } from '@/shared/components/ui/badge'
import { FieldDescription } from '@/shared/components/ui/field'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatDateTime } from '@/shared/lib/format-fr'
import { cn } from '@/shared/lib/utils'

import {
  knowledgeFileKind,
  type KnowledgeItemState,
  knowledgeItemState,
  knowledgeRowDescription,
  knowledgeRowTitle
} from './knowledge-model'

const STATE_META: Record<
  KnowledgeItemState,
  readonly [string, string, 'default' | 'secondary' | 'outline']
> = {
  absent: ['Absent', 'Aucune source ne fournit cette table.', 'outline'],
  unconfigured: ['À configurer', 'Choisissez la ligne d’en-tête de cet onglet Excel.', 'secondary'],
  ready: ['Prêt', 'Disponible dans les projections SQLite.', 'default']
}

const VISIBILITY_LABEL: Record<KnowledgeVisibility, string> = {
  public: 'Public',
  internal: 'Interne',
  restricted: 'Restreint'
}

export function KnowledgeRow(p: {
  source: KnowledgeSource | null
  coreData?: { table: string; filename: string; label: string }
  extractedAt?: string | null
  onOpen: (source: KnowledgeSource) => void
  onDelete: (source: KnowledgeSource) => void
}) {
  const state = knowledgeItemState(p.source)
  const [label, tooltip, variant] = STATE_META[state]
  const title = knowledgeRowTitle(p.source, p.coreData)
  const desc = knowledgeRowDescription(p.source, p.coreData)
  const ts = p.source ? (p.extractedAt ?? p.source.updatedAt) : null
  const Icon = knowledgeFileKind(p.source?.fileType) === 'table' ? Table2 : FileText
  const color = state === 'ready' ? 'text-primary' : 'text-muted-foreground'

  const canEdit = p.source !== null && !p.coreData

  return (
    <DirectoryRow onSelect={canEdit && p.source ? () => p.onOpen(p.source!) : undefined}>
      <div className="flex min-w-0 items-start gap-2 overflow-hidden">
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                tabIndex={0}
                aria-label={tooltip}
                className={cn(
                  'flex h-5 w-4 shrink-0 items-center justify-center [&_svg]:size-4',
                  color
                )}
              />
            }
          >
            <Icon />
          </TooltipTrigger>
          <TooltipContent side="top">{tooltip}</TooltipContent>
        </Tooltip>
        <div className="flex min-w-0 flex-1 flex-col items-start overflow-hidden">
          <div
            className={cn(
              'block w-full min-w-0 truncate text-sm leading-5 font-medium',
              p.coreData && 'font-mono'
            )}
          >
            {title}
          </div>
          {p.source?.fileType === 'intake' ? (
            <span className="text-muted-foreground truncate font-mono text-xs leading-4">
              {desc}
            </span>
          ) : (
            <FieldDescription>{desc}</FieldDescription>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-start">
        <Badge variant={variant}>{label}</Badge>
        {p.source && !p.coreData ? (
          <Badge variant="outline">{VISIBILITY_LABEL[p.source.visibility]}</Badge>
        ) : null}
      </div>
      <div className="text-muted-foreground text-start text-xs tabular-nums">
        {ts ? formatDateTime(ts) : '—'}
      </div>
      <div className="flex items-center gap-1 text-start">
        {p.source ? (
          <>
            {canEdit ? (
              <IconTooltipButton
                label={`Modifier ${title}`}
                tooltip="Modifier"
                onClick={(e) => {
                  e.stopPropagation()
                  p.onOpen(p.source!)
                }}
              >
                <Pencil />
              </IconTooltipButton>
            ) : null}
            {p.source.fileType !== 'intake' ? (
              <IconTooltipButton
                label={
                  p.source.fileType === 'xlsx'
                    ? `Retirer ${p.source.sheetName ?? title}`
                    : `Supprimer ${p.source.originalName}`
                }
                tooltip={p.source.fileType === 'xlsx' ? 'Retirer' : 'Supprimer'}
                onClick={(e) => {
                  e.stopPropagation()
                  p.onDelete(p.source!)
                }}
              >
                <Trash2 />
              </IconTooltipButton>
            ) : null}
          </>
        ) : null}
      </div>
    </DirectoryRow>
  )
}
