import { firstListLine } from '@pierre/shared/core-data'
import {
  RELOCATION_ATTR_MILESTONES,
  RELOCATION_TECH_MILESTONES,
  type RelocationMilestoneCode,
  type RelocationMilestoneState,
  type RelocationRotation,
  type RelocationUiSettings,
  workOrderTitle
} from '@pierre/shared/relocation'
import { formatTimelineDate, type TimelineDateFormat } from '@pierre/shared/timeline-date-format'
import type { ColumnDef } from '@tanstack/react-table'
import { CalendarCheck, CircleAlert, CircleCheck, PenLine } from 'lucide-react'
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
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'

import {
  collectRelocationFacetValues,
  RELOCATION_DEFAULT_COLUMN_SIZING
} from '../hooks/use-relocation-table-preferences'
import {
  formatEuros,
  formatFrenchDate,
  formatScalarCell,
  formatShortDayMonth,
  formatVacancyDaysParts,
  formatVacancyLossParts,
  RELOCATION_MILESTONE_ICONS,
  RELOCATION_MILESTONE_LABELS,
  RELOCATION_MILESTONE_SHORT_LABELS
} from '../lib/relocation-format'
import {
  applicationStatusSlot,
  ItemStatusStrip,
  VacancyMetricPill,
  workOrderStatusSlot
} from './relocation-pills'

const LOCKED_COLUMNS = new Set<string>(['selection'])

const NUMERIC_COLUMNS = new Set<string>([
  'nombre_de_pieces',
  'jours_de_vacance',
  'perte_vacance_en_euros',
  'montant_travaux_ht_en_euros',
  'montant_travaux_ht_par_m2',
  'duree_travaux_en_jours',
  'numero_etage',
  'surface_en_m2',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'annee_construction'
])

const NON_COLORIZABLE_COLUMNS = new Set<string>([
  'selection',
  'commercialisation',
  'travaux',
  'disponibilite_du_logement_le',
  'referents',
  'etiquettes',
  'jours_de_vacance',
  'perte_vacance_en_euros',
  'montant_travaux_ht_en_euros',
  'montant_travaux_ht_par_m2',
  'duree_travaux_en_jours',
  'surface_en_m2',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'derniere_activite',
  'debut_bail_le',
  'dpe_realise_le'
])

export function relocationHeaderLabel(columnId: string): string {
  if (columnId === 'jours_de_vacance') return 'vac/j'
  if (columnId === 'perte_vacance_en_euros') return 'vac/e'
  return columnId
}

function MilestoneTooltipRows({
  rotation,
  codes
}: {
  rotation: RelocationRotation
  codes: readonly RelocationMilestoneCode[]
}) {
  return (
    <>
      {codes.map((code) => {
        const state = rotation.jalons[code]
        const Icon = RELOCATION_MILESTONE_ICONS[code]
        const statusText =
          state.etat === 'realise'
            ? state.date
              ? `réalisé le ${formatFrenchDate(state.date)}`
              : 'réalisé'
            : state.etat === 'planifie'
              ? state.date
                ? `prévu le ${formatFrenchDate(state.date)}`
                : 'planifié'
              : 'à faire'
        return (
          <div key={code} className="flex items-center gap-1.5 tabular-nums">
            <Icon className="size-3 shrink-0 opacity-85" aria-hidden />
            <span>
              <span className="font-medium">{RELOCATION_MILESTONE_LABELS[code]}</span> :{' '}
              {statusText}
            </span>
          </div>
        )
      })}
    </>
  )
}

function nextPendingMilestone(
  rotation: RelocationRotation,
  codes: readonly RelocationMilestoneCode[]
): { code: RelocationMilestoneCode; state: RelocationMilestoneState } | null {
  const planned = codes.find((code) => rotation.jalons[code].etat === 'planifie')
  if (planned) return { code: planned, state: rotation.jalons[planned] }
  const absent = codes.find((code) => rotation.jalons[code].etat === 'absent')
  if (absent) return { code: absent, state: rotation.jalons[absent] }
  return null
}

function renderMilestoneStep(
  code: RelocationMilestoneCode,
  state: RelocationMilestoneState,
  dateFormat: TimelineDateFormat
) {
  const shortLabel = RELOCATION_MILESTONE_SHORT_LABELS[code]
  const fullLabel = RELOCATION_MILESTONE_LABELS[code]

  if (state.etat === 'realise') {
    const dateLabel = formatTimelineDate(state.date, dateFormat)
    return (
      <StepPill
        label={shortLabel}
        dateLabel={dateLabel}
        tone="emerald"
        milestoneCode={code}
        ariaLabel={dateLabel ? `${fullLabel} réalisé le ${dateLabel}` : `${fullLabel} réalisé`}
      />
    )
  }

  if (state.etat === 'planifie') {
    const dateLabel = formatTimelineDate(state.date, dateFormat)
    return (
      <StepPill
        label={shortLabel}
        dateLabel={dateLabel}
        tone="cobalt"
        milestoneCode={code}
        ariaLabel={dateLabel ? `${fullLabel} prévu le ${dateLabel}` : `${fullLabel} planifié`}
      />
    )
  }

  return (
    <StepPill label={shortLabel} dashed milestoneCode={code} ariaLabel={`${fullLabel} à faire`} />
  )
}

export function CommercialisationCell({
  rotation,
  today,
  timelineDateFormat = 'dd/mm'
}: {
  rotation: RelocationRotation
  today: string
  timelineDateFormat?: TimelineDateFormat
}) {
  const inCandId = rotation.bail_entrant?.id_candidature ?? null
  const slots = rotation.candidatures.map((cand) => applicationStatusSlot(cand, today, inCandId))
  const leaseSigned = rotation.bail_entrant != null || rotation.jalons.SIG.etat === 'realise'
  const hasCommercialisationActivity = slots.length > 0 || leaseSigned

  if (!hasCommercialisationActivity) {
    return <EmptyCell />
  }

  const signedDate = rotation.bail_entrant?.debut_bail_le ?? rotation.jalons.SIG.date
  const nextTag = leaseSigned ? null : nextPendingMilestone(rotation, RELOCATION_ATTR_MILESTONES)
  const incomingTenant =
    firstListLine(rotation.bail_entrant?.noms_titulaires) ?? rotation.locataire_entrant

  const timelineItems: Array<{ key: string; node: ReactNode }> = []
  if (slots.length > 0) {
    timelineItems.push({
      key: 'candidatures',
      node: (
        <ItemStatusStrip
          slots={slots}
          ariaLabel={`${rotation.candidatures.length} candidature${rotation.candidatures.length > 1 ? 's' : ''}`}
        />
      )
    })
  }
  if (leaseSigned) {
    const dateLabel = formatTimelineDate(signedDate, timelineDateFormat)
    timelineItems.push({
      key: 'signed-lease',
      node: (
        <StepPill
          label="BAIL"
          dateLabel={dateLabel}
          tone="emerald"
          signedLease
          ariaLabel={dateLabel ? `Bail signé — entrée le ${dateLabel}` : 'Bail signé'}
        />
      )
    })
  } else if (nextTag) {
    timelineItems.push({
      key: `milestone-${nextTag.code}`,
      node: renderMilestoneStep(nextTag.code, nextTag.state, timelineDateFormat)
    })
  }

  return (
    <Tooltip>
      <TooltipTrigger render={<FlowTimeline items={timelineItems} />} />
      <TooltipContent>
        <div className="flex flex-col gap-1 text-xs">
          {rotation.candidatures.map((cand, index) => {
            const Icon = slots[index].icon
            const name = firstListLine(cand.noms_candidats) ?? cand.id_candidature
            const meta = [
              `prop. ${formatShortDayMonth(cand.proposition_emise_le)}`,
              cand.visite_logement_realisee_le
                ? `visite ${formatShortDayMonth(cand.visite_logement_realisee_le)}`
                : null,
              cand.decision_caleol ? cand.decision_caleol : null,
              cand.refus_candidat_le ? `refus ${formatShortDayMonth(cand.refus_candidat_le)}` : null
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={cand.id_candidature} className="flex items-center gap-1.5 tabular-nums">
                <Icon className="size-3 shrink-0 opacity-85" aria-hidden />
                <span>
                  <span className="font-medium">{name}</span>
                  {meta ? <span className="opacity-80"> — {meta}</span> : null}
                </span>
              </div>
            )
          })}
          <div
            className={
              rotation.candidatures.length > 0
                ? 'border-background/15 mt-0.5 flex flex-col gap-1 border-t pt-1'
                : 'flex flex-col gap-1'
            }
          >
            <MilestoneTooltipRows rotation={rotation} codes={RELOCATION_ATTR_MILESTONES} />
            {rotation.bail_entrant ? (
              <div className="flex items-center gap-1.5 tabular-nums">
                <CircleCheck className="size-3 shrink-0 opacity-85" aria-hidden />
                <span>
                  <span className="font-medium">Bail signé</span> : entrée prévue le{' '}
                  {formatFrenchDate(rotation.bail_entrant.debut_bail_le)}
                  {incomingTenant ? <span className="opacity-80"> ({incomingTenant})</span> : null}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

export function WorkOrdersCell({
  rotation,
  today,
  hiddenMilestones,
  timelineDateFormat = 'dd/mm'
}: {
  rotation: RelocationRotation
  today: string
  hiddenMilestones: readonly string[]
  timelineDateFormat?: TimelineDateFormat
}) {
  const hiddenSet = new Set(hiddenMilestones)
  const techCodes = RELOCATION_TECH_MILESTONES.filter((code) => !hiddenSet.has(code))
  const hasExitChain =
    rotation.bail_sortant != null ||
    rotation.jalons.VCO.etat !== 'absent' ||
    rotation.jalons.ELS.etat !== 'absent'
  const slots = rotation.travaux.map((wo) => workOrderStatusSlot(wo, today))
  const availDate = rotation.disponibilite_du_logement_le
  const hasConflict = rotation.jours_conflit_entree != null
  const isManualAvail = rotation.disponibilite_manuelle_le != null
  const showAvail =
    availDate != null &&
    (slots.length > 0 ||
      hasConflict ||
      isManualAvail ||
      !hasExitChain ||
      rotation.jalons.ELS.etat !== 'planifie')

  const timelineItems: Array<{ key: string; node: ReactNode }> = []
  if (hasExitChain) {
    for (const code of techCodes) {
      timelineItems.push({
        key: `milestone-${code}`,
        node: renderMilestoneStep(code, rotation.jalons[code], timelineDateFormat)
      })
    }
  }
  if (slots.length > 0) {
    timelineItems.push({
      key: 'work-orders',
      node: (
        <ItemStatusStrip
          slots={slots}
          ariaLabel={`${rotation.travaux.length} bon${rotation.travaux.length > 1 ? 's' : ''} de commande travaux`}
        />
      )
    })
  }
  if (showAvail) {
    const availDateLabel = formatTimelineDate(availDate, timelineDateFormat)
    timelineItems.push({
      key: 'availability',
      node: (
        <StepPill
          label="DISPO"
          dateLabel={availDateLabel}
          tone={hasConflict ? 'crimson' : undefined}
          dashed={!hasConflict && !isManualAvail}
          availabilityKind={isManualAvail ? 'manual' : 'theoretical'}
          ariaLabel={`${isManualAvail ? 'Disponibilité remaniée' : 'Disponibilité théorique'} : ${formatFrenchDate(availDate)}`}
        />
      )
    })
  }

  if (timelineItems.length === 0) {
    return <EmptyCell />
  }

  return (
    <Tooltip>
      <TooltipTrigger render={<FlowTimeline items={timelineItems} />} />
      <TooltipContent>
        <div className="flex flex-col gap-1 text-xs tabular-nums">
          {rotation.travaux.map((wo, index) => {
            const Icon = slots[index].icon
            const amount = wo.montant_facture_ht_en_euros ?? wo.montant_engage_ht_en_euros
            const parts = [
              wo.fin_travaux_reelle_le
                ? `terminé ${formatShortDayMonth(wo.fin_travaux_reelle_le)}`
                : wo.fin_travaux_prevue_le
                  ? `fin prévue ${formatShortDayMonth(wo.fin_travaux_prevue_le)}`
                  : `émis ${formatShortDayMonth(wo.bon_emis_le)}`,
              amount != null ? `${formatEuros(Math.floor(amount))} HT` : null
            ].filter(Boolean)
            return (
              <div key={wo.id_bon_travaux} className="flex items-center gap-1.5">
                <Icon className="size-3 shrink-0 opacity-85" aria-hidden />
                <span>
                  <span className="font-medium">{workOrderTitle(wo)}</span>
                  {parts.length > 0 ? (
                    <span className="opacity-80"> — {parts.join(' · ')}</span>
                  ) : null}
                </span>
              </div>
            )
          })}
          {techCodes.length > 0 || availDate ? (
            <div
              className={
                rotation.travaux.length > 0
                  ? 'border-background/15 mt-0.5 flex flex-col gap-1 border-t pt-1'
                  : 'flex flex-col gap-1'
              }
            >
              {techCodes.length > 0 ? (
                <MilestoneTooltipRows rotation={rotation} codes={techCodes} />
              ) : null}
              {availDate ? (
                <div className="flex items-center gap-1.5">
                  {hasConflict ? (
                    <CircleAlert className="size-3 shrink-0 opacity-85" aria-hidden />
                  ) : isManualAvail ? (
                    <PenLine className="size-3 shrink-0 opacity-85" aria-hidden />
                  ) : (
                    <CalendarCheck className="size-3 shrink-0 opacity-85" aria-hidden />
                  )}
                  <span>
                    <span className="font-medium">
                      {isManualAvail ? 'Disponibilité remaniée' : 'Disponibilité théorique'}
                    </span>{' '}
                    : {formatFrenchDate(availDate)}
                    {hasConflict && rotation.bail_entrant ? (
                      <span className="opacity-80">
                        {' '}
                        — +{rotation.jours_conflit_entree} j après entrée du{' '}
                        {formatFrenchDate(rotation.bail_entrant.debut_bail_le)}
                      </span>
                    ) : null}
                    {isManualAvail && rotation.disponibilite_calculee_le ? (
                      <span className="opacity-80">
                        {' '}
                        (théorique :{' '}
                        <span className="line-through">
                          {formatFrenchDate(rotation.disponibilite_calculee_le)}
                        </span>
                        )
                      </span>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

function AvailabilityCell({
  rotation,
  timelineDateFormat
}: {
  rotation: RelocationRotation
  timelineDateFormat: TimelineDateFormat
}) {
  const date = rotation.disponibilite_du_logement_le
  if (!date) return <EmptyCell />

  const hasConflict = rotation.jours_conflit_entree != null
  const isManual = rotation.disponibilite_manuelle_le != null
  const label =
    timelineDateFormat === 'dd/mm/yy'
      ? (formatTimelineDate(date, 'dd/mm/yy') ?? formatShortDayMonth(date))
      : formatShortDayMonth(date)

  const content = (
    <StepPill
      label={label}
      tone={hasConflict ? 'crimson' : undefined}
      dashed={!hasConflict && !isManual}
      availabilityKind={isManual ? 'manual' : 'theoretical'}
    />
  )

  return (
    <Tooltip>
      <TooltipTrigger render={content} />
      <TooltipContent>
        <div className="flex flex-col gap-0.5 text-xs tabular-nums">
          <div>
            <span className="font-medium">
              {isManual ? 'Disponibilité remaniée' : 'Disponibilité théorique'}
            </span>{' '}
            : {formatFrenchDate(date)}
          </div>
          {hasConflict && rotation.bail_entrant ? (
            <div>
              +{rotation.jours_conflit_entree} j après entrée du{' '}
              {formatFrenchDate(rotation.bail_entrant.debut_bail_le)}
            </div>
          ) : null}
          {isManual && rotation.disponibilite_calculee_le ? (
            <div>
              Théorique :{' '}
              <span className="line-through">
                {formatFrenchDate(rotation.disponibilite_calculee_le)}
              </span>
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

export type BuildRelocationColumnsOptions = {
  allRows: readonly RelocationRotation[]
  allDataColumnIds: readonly string[]
  visibleRowIds: readonly string[]
  today: string
  uiSettings: RelocationUiSettings
  unreadCaseIds: ReadonlySet<string>
  columnFilters: ColumnFilters
  onColumnFiltersChange: (filters: ColumnFilters) => void
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
}

export function buildRelocationColumns(
  options: BuildRelocationColumnsOptions
): ColumnDef<PierreTableFeatures, RelocationRotation>[] {
  const {
    allRows,
    allDataColumnIds,
    visibleRowIds,
    today,
    uiSettings,
    unreadCaseIds,
    columnFilters,
    onColumnFiltersChange,
    columnValues,
    onColumnValuesChange
  } = options

  const makeHeader =
    (columnId: string) =>
    ({ column, table }: { column: AnyPierreColumn; table: AnyPierreTable }) => (
      <ClientColumnHeader
        column={column}
        table={table}
        columnId={columnId}
        title={relocationHeaderLabel(columnId)}
        lockedColumnIds={LOCKED_COLUMNS}
        columnFilters={columnFilters}
        onColumnFiltersChange={onColumnFiltersChange}
        collectFacets={() => collectRelocationFacetValues(allRows, columnId)}
        isCollaborator={columnId === 'referents'}
        enableColorize={!NON_COLORIZABLE_COLUMNS.has(columnId)}
        columnValues={columnValues}
        onColumnValuesChange={onColumnValuesChange}
      />
    )

  const selectionColumn: ColumnDef<PierreTableFeatures, RelocationRotation> = {
    id: 'selection',
    header: () => <BoardSelectionHeaderCell visibleIds={visibleRowIds} />,
    cell: ({ row }) => {
      const rotation = row.original
      return (
        <BoardSelectionCell
          id={rotation.id_dossier}
          label={`Sélectionner le lot ${rotation.id_lot}`}
          unread={unreadCaseIds.has(rotation.id_dossier)}
        />
      )
    },
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    enablePinning: false,
    minSize: 44,
    maxSize: 44,
    size: 44
  }

  const dataColumns: ColumnDef<PierreTableFeatures, RelocationRotation>[] = allDataColumnIds.map(
    (columnId) => {
      const size = RELOCATION_DEFAULT_COLUMN_SIZING[columnId] ?? 136

      if (columnId === 'jours_de_vacance') {
        return {
          id: columnId,
          accessorKey: columnId,
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => {
            const val = row.original.jours_de_vacance
            if (val == null) return <EmptyCell />
            return (
              <VacancyMetricPill
                value={val}
                parts={formatVacancyDaysParts(val)}
                thresholds={uiSettings.vacancyThresholds.days}
              />
            )
          },
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size
        }
      }

      if (columnId === 'perte_vacance_en_euros') {
        return {
          id: columnId,
          accessorKey: columnId,
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => {
            const val = row.original.perte_vacance_en_euros
            if (val == null) return <EmptyCell />
            return (
              <VacancyMetricPill
                value={val}
                parts={formatVacancyLossParts(val)}
                thresholds={uiSettings.vacancyThresholds.lossEuros}
              />
            )
          },
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size
        }
      }

      if (columnId === 'commercialisation') {
        return {
          id: columnId,
          accessorFn: (row) =>
            (row.bail_entrant != null || row.jalons.SIG.etat === 'realise' ? 1000 : 0) +
            row.candidatures.length,
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => (
            <CommercialisationCell
              rotation={row.original}
              today={today}
              timelineDateFormat={uiSettings.timelineDateFormat}
            />
          ),
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size
        }
      }

      if (columnId === 'travaux') {
        return {
          id: columnId,
          accessorFn: (row) => row.travaux.length,
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => (
            <WorkOrdersCell
              rotation={row.original}
              today={today}
              hiddenMilestones={uiSettings.hiddenMilestones}
              timelineDateFormat={uiSettings.timelineDateFormat}
            />
          ),
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size
        }
      }

      if (columnId === 'disponibilite_du_logement_le') {
        return {
          id: columnId,
          accessorKey: columnId,
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => (
            <AvailabilityCell
              rotation={row.original}
              timelineDateFormat={uiSettings.timelineDateFormat}
            />
          ),
          enableSorting: true,
          enablePinning: true,
          sortFn: 'alphanumeric',
          size
        }
      }

      if (columnId === 'referents') {
        return {
          id: columnId,
          accessorFn: (row) =>
            row.referents.map((entry) => formatOrgCollaboratorLabel(entry)).join(', '),
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => {
            const list = row.original.referents
            if (list.length === 0) return <EmptyCell />
            return (
              <div className="flex min-w-0 items-center gap-1 overflow-hidden">
                {list.map((identity) => (
                  <CollaboratorChip key={identity} identity={identity} className="max-w-full" />
                ))}
              </div>
            )
          },
          enableSorting: true,
          enablePinning: true,
          sortFn: 'alphanumeric',
          size: 160
        }
      }

      if (columnId === 'etiquettes') {
        return {
          id: columnId,
          accessorFn: (row) => row.etiquettes.join(', '),
          header: ({ column, table }) =>
            makeHeader(columnId)({
              column: column as AnyPierreColumn,
              table: table as AnyPierreTable
            }),
          cell: ({ row }) => {
            const list = row.original.etiquettes
            if (list.length === 0) return <EmptyCell />
            return (
              <div className="flex min-w-0 items-center gap-1 overflow-hidden">
                {list.map((tag) => (
                  <Badge key={tag} variant="secondary" className="max-w-full">
                    <span className="truncate">{tag}</span>
                  </Badge>
                ))}
              </div>
            )
          },
          enableSorting: true,
          enablePinning: true,
          sortFn: 'alphanumeric',
          size: 160
        }
      }

      const numeric = NUMERIC_COLUMNS.has(columnId)
      return {
        id: columnId,
        accessorKey: columnId,
        header: ({ column, table }) =>
          makeHeader(columnId)({
            column: column as AnyPierreColumn,
            table: table as AnyPierreTable
          }),
        cell: ({ getValue }) => {
          const raw = getValue()
          const formatted = formatScalarCell(columnId, raw)
          const display = resolveTicketValueDisplay(columnId, formatted || null, columnValues)
          return (
            <TableCellValue
              display={display}
              numeric={numeric}
              className={numeric ? 'block' : undefined}
            />
          )
        },
        enableSorting: true,
        enablePinning: true,
        sortFn: numeric ? 'basic' : 'alphanumeric',
        size
      }
    }
  )

  return [selectionColumn, ...dataColumns]
}
