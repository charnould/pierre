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

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import {
  type BoardColumnOverride,
  buildBoardColumns
} from '@/shared/components/table/build-board-columns'
import { EmptyCell, FlowTimeline, StepPill } from '@/shared/components/table/flow-timeline'
import {
  formatSignedDaysParts,
  SignedMetricPill
} from '@/shared/components/table/signed-metric-pill'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatFrenchDate } from '@/shared/lib/format-fr'
import type { ColumnFilters, ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import {
  collectInsuranceFacetValues,
  INSURANCE_DEFAULT_COLUMN_SIZING
} from '../hooks/use-insurance-table-preferences'

const STATUS_STYLES: Record<InsuranceStatus, { background: string; color: string }> = {
  a_valider: { background: '#fef3c7', color: '#92400e' },
  coordonnees_a_corriger: { background: '#ffe4e6', color: '#9f1239' },
  en_cours: { background: '#dbeafe', color: '#1e40af' },
  renouvele_auto: { background: '#d1fae5', color: '#065f46' },
  renouvele_humain: { background: '#e0e7ff', color: '#3730a3' }
}

const LOCKED = new Set(['selection'])
const DATE_COLS = [
  'echeance_assurance_habitation_le',
  'couverture_fin_le',
  'derniere_activite'
] as const
const NON_COLORIZABLE = new Set([
  'selection',
  'statut',
  'workflow',
  'referents',
  'etiquettes',
  'jours_expiration',
  ...DATE_COLS
])

export function formatInsuranceDate(iso: string | null | undefined) {
  return formatFrenchDate(iso) || '—'
}

export function InsuranceStatusPill({ status }: { status: InsuranceStatus }) {
  return (
    <TableCellValue
      display={{
        text: INSURANCE_STATUS_LABELS[status],
        badgeStyle: STATUS_STYLES[status]
      }}
    />
  )
}

export function InsuranceWorkflowFlow({
  workflow: w,
  statut,
  timelineDateFormat: fmt = 'dd/mm'
}: {
  workflow: InsuranceWorkflowProgress
  statut: InsuranceStatus
  timelineDateFormat?: TimelineDateFormat
}) {
  const paused = w.en_pause && statut === 'en_cours'
  const items: Array<{ key: string; node: ReactNode }> = []
  const tips: Array<[string, string]> = []
  function pushStep(
    key: string,
    s: NonNullable<InsuranceWorkflowProgress['derniere']>,
    last: boolean
  ) {
    const d = formatTimelineDate(s.date, fmt)
    const aria = last
      ? `${s.label} envoyée${d ? ` le ${d}` : ''}`
      : `Prochaine étape : ${s.label}${d ? ` prévue le ${d}` : ''}`
    items.push({
      key,
      node: (
        <StepPill
          label={s.code}
          dateLabel={d}
          tone={last ? 'emerald' : undefined}
          dashed={!last}
          ariaLabel={aria}
        />
      )
    })
    tips.push([
      last ? 'Effectuée' : 'Prochaine',
      `${s.label}${s.date ? ` (${last ? '' : 'prévue le '}${formatInsuranceDate(s.date)})` : ''}`
    ])
  }

  if (w.derniere) pushStep(`l-${w.derniere.id}`, w.derniere, true)
  if (paused) {
    items.push({
      key: 'p',
      node: <StepPill label="PAUSE" tone="amber" ariaLabel="Relances en pause" />
    })
    tips.push(['Relances', 'En pause'])
  } else if (w.prochaine) pushStep(`n-${w.prochaine.id}`, w.prochaine, false)
  if (!items.length) return <EmptyCell />

  return (
    <Tooltip>
      <TooltipTrigger render={<FlowTimeline items={items} />} />
      <TooltipContent>
        <div className="flex flex-col gap-0.5 text-xs tabular-nums">
          {tips.map(([k, v]) => (
            <div key={k}>
              <span className="font-medium">{k}</span> : {v}
            </div>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

function Strip({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 items-center gap-1 overflow-hidden">{children}</div>
}

export function buildInsuranceColumns(o: {
  allRows: readonly InsuranceCaseRow[]
  allDataColumnIds: readonly string[]
  visibleRowIds: readonly string[]
  uiSettings: InsuranceUiSettings
  unreadCaseIds: ReadonlySet<string>
  columnFilters: ColumnFilters
  onColumnFiltersChange: (next: ColumnFilters) => void
  columnValues: ColumnValuesConfig | undefined
  onColumnValuesChange: (
    u: ColumnValuesConfig | ((p: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
}): ColumnDef<PierreTableFeatures, InsuranceCaseRow>[] {
  const { timelineDateFormat: fmt, expiryThresholds } = o.uiSettings
  const overrides: Record<string, BoardColumnOverride<InsuranceCaseRow>> = {
    statut: {
      accessorFn: (r) => INSURANCE_STATUS_PRIORITY[r.statut],
      cell: (r) => <InsuranceStatusPill status={r.statut} />
    },
    workflow: {
      accessorFn: (r) =>
        r.workflow.derniere?.label ??
        (r.workflow.en_pause ? 'En pause' : (r.workflow.prochaine?.label ?? '')),
      cell: (r) => (
        <InsuranceWorkflowFlow workflow={r.workflow} statut={r.statut} timelineDateFormat={fmt} />
      )
    },
    jours_expiration: {
      title: 'exp/j',
      cell: (r) =>
        r.jours_expiration === null ? (
          <EmptyCell />
        ) : (
          <SignedMetricPill
            value={r.jours_expiration}
            parts={formatSignedDaysParts(r.jours_expiration)}
            thresholds={expiryThresholds}
          />
        )
    },
    referents: {
      isCollaborator: true,
      accessorFn: (r) => r.referents.join(', '),
      cell: (r) =>
        r.referents.length ? (
          <Strip>
            {r.referents.slice(0, 2).map((id) => (
              <CollaboratorChip key={id} identity={id} compact />
            ))}
          </Strip>
        ) : (
          <EmptyCell />
        )
    },
    etiquettes: {
      accessorFn: (r) => r.etiquettes.join(', '),
      cell: (r) =>
        r.etiquettes.length ? (
          <Strip>
            {r.etiquettes.map((t) => (
              <Badge key={t} variant="secondary" className="max-w-full">
                <span className="truncate">{t}</span>
              </Badge>
            ))}
          </Strip>
        ) : (
          <EmptyCell />
        )
    },
    noms_titulaires: {
      accessorFn: (r) => firstListLine(r.noms_titulaires) ?? '',
      cell: (r) => {
        const first = firstListLine(r.noms_titulaires)
        return first ? (
          <span className="block truncate" title={r.noms_titulaires ?? first}>
            {first}
          </span>
        ) : (
          <EmptyCell />
        )
      }
    }
  }
  for (const col of DATE_COLS) {
    overrides[col] = {
      cell: (r) => <span className="tabular-nums">{formatInsuranceDate(r[col])}</span>
    }
  }
  return buildBoardColumns<InsuranceCaseRow>({
    columnIds: o.allDataColumnIds,
    visibleIds: o.visibleRowIds,
    getRowId: (r) => r.id_bail,
    selectionLabel: (r) => `Sélectionner le bail ${r.id_bail}`,
    unreadIds: o.unreadCaseIds,
    defaultSizing: INSURANCE_DEFAULT_COLUMN_SIZING,
    lockedColumnIds: LOCKED,
    columnFilters: o.columnFilters,
    onColumnFiltersChange: o.onColumnFiltersChange,
    columnValues: o.columnValues,
    onColumnValuesChange: o.onColumnValuesChange,
    collectFacets: (col) => collectInsuranceFacetValues(o.allRows, col),
    overrides,
    nonColorizable: NON_COLORIZABLE
  })
}
