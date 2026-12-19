import { firstListLine } from '@pierre/shared/core-data'
import {
  INSURANCE_STATUS_LABELS,
  INSURANCE_STATUS_PRIORITY,
  type InsuranceCaseRow,
  type InsuranceStatus,
  type InsuranceUiSettings,
  type InsuranceWorkflowProgress
} from '@pierre/shared/insurance'
import { formatTimelineDate, type TimelineDateFormat } from '@pierre/shared/timeline-date-format'
import type { ColumnDef } from '@tanstack/react-table'
import type { ReactNode } from 'react'

import {
  BoardSelectionCell,
  BoardSelectionHeaderCell
} from '@/shared/components/board/board-selection'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { ClientColumnHeader } from '@/shared/components/table/client-column-header'
import type {
  AnyPierreColumn,
  AnyPierreTable
} from '@/shared/components/table/column-header-popover'
import { EmptyCell, FlowTimeline, StepPill } from '@/shared/components/table/flow-timeline'
import {
  formatSignedDaysParts,
  SignedMetricPill
} from '@/shared/components/table/signed-metric-pill'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'

import {
  collectInsuranceFacetValues,
  INSURANCE_DEFAULT_COLUMN_SIZING
} from '../hooks/use-insurance-table-preferences'

const INSURANCE_STATUS_BADGE_STYLES: Record<
  InsuranceStatus,
  { background: string; color: string }
> = {
  a_valider: { background: '#fef3c7', color: '#92400e' },
  coordonnees_a_corriger: { background: '#ffe4e6', color: '#9f1239' },
  en_cours: { background: '#dbeafe', color: '#1e40af' },
  renouvele_auto: { background: '#d1fae5', color: '#065f46' },
  renouvele_humain: { background: '#e0e7ff', color: '#3730a3' }
}

const LOCKED_COLUMNS = new Set<string>(['selection'])
const NON_COLORIZABLE_COLUMNS = new Set<string>([
  'selection',
  'statut',
  'workflow',
  'referents',
  'etiquettes',
  'jours_expiration',
  'echeance_assurance_habitation_le',
  'couverture_fin_le',
  'derniere_activite'
])

function insuranceHeaderLabel(columnId: string): string {
  if (columnId === 'jours_expiration') return 'exp/j'
  return columnId
}

export function formatInsuranceDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso
}

export function InsuranceStatusPill({ status }: { status: InsuranceStatus }) {
  return (
    <TableCellValue
      display={{
        text: INSURANCE_STATUS_LABELS[status],
        badgeStyle: INSURANCE_STATUS_BADGE_STYLES[status]
      }}
    />
  )
}

export function InsuranceWorkflowFlow({
  workflow,
  statut,
  timelineDateFormat = 'dd/mm'
}: {
  workflow: InsuranceWorkflowProgress
  statut: InsuranceStatus
  timelineDateFormat?: TimelineDateFormat
}) {
  const showPause = workflow.en_pause && statut === 'en_cours'
  const items: Array<{ key: string; node: ReactNode }> = []

  if (workflow.derniere) {
    const dateLabel = formatTimelineDate(workflow.derniere.date, timelineDateFormat)
    items.push({
      key: `last-${workflow.derniere.id}`,
      node: (
        <StepPill
          label={workflow.derniere.code}
          dateLabel={dateLabel}
          tone="emerald"
          ariaLabel={
            dateLabel
              ? `${workflow.derniere.label} envoyée le ${dateLabel}`
              : `${workflow.derniere.label} envoyée`
          }
        />
      )
    })
  }

  if (showPause) {
    items.push({
      key: 'pause',
      node: <StepPill label="PAUSE" tone="amber" ariaLabel="Relances en pause" />
    })
  } else if (workflow.prochaine) {
    const dateLabel = formatTimelineDate(workflow.prochaine.date, timelineDateFormat)
    items.push({
      key: `next-${workflow.prochaine.id}`,
      node: (
        <StepPill
          label={workflow.prochaine.code}
          dateLabel={dateLabel}
          dashed
          ariaLabel={
            dateLabel
              ? `Prochaine étape : ${workflow.prochaine.label} prévue le ${dateLabel}`
              : `Prochaine étape : ${workflow.prochaine.label}`
          }
        />
      )
    })
  }

  if (items.length === 0) return <EmptyCell />

  return (
    <Tooltip>
      <TooltipTrigger render={<FlowTimeline items={items} />} />
      <TooltipContent>
        <div className="flex flex-col gap-0.5 text-xs tabular-nums">
          {workflow.derniere ? (
            <div>
              <span className="font-medium">Effectuée</span> : {workflow.derniere.label}
              {workflow.derniere.date ? ` (${formatInsuranceDate(workflow.derniere.date)})` : ''}
            </div>
          ) : null}
          {showPause ? (
            <div>
              <span className="font-medium">Relances</span> : En pause
            </div>
          ) : workflow.prochaine ? (
            <div>
              <span className="font-medium">Prochaine</span> : {workflow.prochaine.label}
              {workflow.prochaine.date
                ? ` (prévue le ${formatInsuranceDate(workflow.prochaine.date)})`
                : ''}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

export function buildInsuranceColumns(options: {
  allRows: readonly InsuranceCaseRow[]
  allDataColumnIds: readonly string[]
  visibleRowIds: readonly string[]
  uiSettings: InsuranceUiSettings
  unreadCaseIds: ReadonlySet<string>
  columnFilters: ColumnFilters
  onColumnFiltersChange: (next: ColumnFilters) => void
  columnValues: ColumnValuesConfig | undefined
  onColumnValuesChange: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
}): ColumnDef<PierreTableFeatures, InsuranceCaseRow, unknown>[] {
  const {
    allRows,
    allDataColumnIds,
    visibleRowIds,
    uiSettings,
    unreadCaseIds,
    columnFilters,
    onColumnFiltersChange,
    columnValues,
    onColumnValuesChange
  } = options

  const selectionColumn: ColumnDef<PierreTableFeatures, InsuranceCaseRow, unknown> = {
    id: 'selection',
    size: 44,
    minSize: 44,
    maxSize: 44,
    enableSorting: false,
    enableResizing: false,
    enableHiding: false,
    enablePinning: false,
    header: () => <BoardSelectionHeaderCell visibleIds={visibleRowIds} />,
    cell: ({ row }) => {
      const id = row.original.id_bail
      return (
        <BoardSelectionCell
          id={id}
          label={`Sélectionner le bail ${id}`}
          unread={unreadCaseIds.has(id)}
        />
      )
    }
  }

  const dataColumns = allDataColumnIds.map(
    (columnId): ColumnDef<PierreTableFeatures, InsuranceCaseRow, unknown> => {
      const isDateColumn =
        columnId === 'echeance_assurance_habitation_le' ||
        columnId === 'couverture_fin_le' ||
        columnId === 'derniere_activite'

      return {
        id: columnId,
        size: INSURANCE_DEFAULT_COLUMN_SIZING[columnId] ?? 140,
        minSize: 72,
        maxSize: 420,
        enableSorting: true,
        enableResizing: true,
        enablePinning: true,
        enableHiding: !LOCKED_COLUMNS.has(columnId),
        accessorFn: (row) => {
          if (columnId === 'statut') return INSURANCE_STATUS_PRIORITY[row.statut]
          if (columnId === 'workflow') {
            return (
              row.workflow.derniere?.label ??
              (row.workflow.en_pause ? 'En pause' : (row.workflow.prochaine?.label ?? ''))
            )
          }
          if (columnId === 'referents') return row.referents.join(', ')
          if (columnId === 'etiquettes') return row.etiquettes.join(', ')
          if (columnId === 'noms_titulaires') return firstListLine(row.noms_titulaires) ?? ''
          return row[columnId as keyof InsuranceCaseRow] ?? null
        },
        header: ({ column, table }) => (
          <ClientColumnHeader
            column={column as AnyPierreColumn}
            table={table as AnyPierreTable}
            columnId={columnId}
            title={insuranceHeaderLabel(columnId)}
            lockedColumnIds={LOCKED_COLUMNS}
            columnFilters={columnFilters}
            onColumnFiltersChange={onColumnFiltersChange}
            collectFacets={() => collectInsuranceFacetValues(allRows, columnId)}
            isCollaborator={columnId === 'referents'}
            enableColorize={!NON_COLORIZABLE_COLUMNS.has(columnId)}
            columnValues={columnValues}
            onColumnValuesChange={onColumnValuesChange}
          />
        ),
        cell: ({ row }) => {
          const item = row.original

          if (columnId === 'statut') {
            return <InsuranceStatusPill status={item.statut} />
          }

          if (columnId === 'workflow') {
            return (
              <InsuranceWorkflowFlow
                workflow={item.workflow}
                statut={item.statut}
                timelineDateFormat={uiSettings.timelineDateFormat}
              />
            )
          }

          if (columnId === 'jours_expiration') {
            if (item.jours_expiration === null) return <EmptyCell />
            return (
              <SignedMetricPill
                value={item.jours_expiration}
                parts={formatSignedDaysParts(item.jours_expiration)}
                thresholds={uiSettings.expiryThresholds}
              />
            )
          }

          if (isDateColumn) {
            return (
              <span className="tabular-nums">
                {formatInsuranceDate(item[columnId as keyof InsuranceCaseRow] as string | null)}
              </span>
            )
          }

          if (columnId === 'referents') {
            if (item.referents.length === 0) return <EmptyCell />
            return (
              <div className="flex min-w-0 items-center gap-1 overflow-hidden">
                {item.referents.slice(0, 2).map((ref) => (
                  <CollaboratorChip key={ref} identity={ref} compact />
                ))}
              </div>
            )
          }

          if (columnId === 'etiquettes') {
            if (item.etiquettes.length === 0) return <EmptyCell />
            return (
              <div className="flex min-w-0 items-center gap-1 overflow-hidden">
                {item.etiquettes.map((tag) => (
                  <Badge key={tag} variant="secondary" className="max-w-full">
                    <span className="truncate">{tag}</span>
                  </Badge>
                ))}
              </div>
            )
          }

          if (columnId === 'noms_titulaires') {
            const first = firstListLine(item.noms_titulaires)
            return first ? (
              <span className="block truncate" title={item.noms_titulaires ?? first}>
                {first}
              </span>
            ) : (
              <EmptyCell />
            )
          }

          const rawValue = item[columnId as keyof InsuranceCaseRow]
          const textValue =
            typeof rawValue === 'string'
              ? rawValue || null
              : typeof rawValue === 'number' || typeof rawValue === 'boolean'
                ? String(rawValue)
                : null

          if (!textValue) return <EmptyCell />

          const display = !NON_COLORIZABLE_COLUMNS.has(columnId)
            ? resolveTicketValueDisplay(columnId, textValue, columnValues)
            : { text: textValue }

          return <TableCellValue display={display} />
        }
      }
    }
  )

  return [selectionColumn, ...dataColumns]
}
