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
import { CalendarCheck, CircleAlert, CircleCheck, type LucideIcon, PenLine } from 'lucide-react'
import type { ReactNode } from 'react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import {
  type BoardColumnOverride,
  buildBoardColumns
} from '@/shared/components/table/build-board-columns'
import { EmptyCell, FlowTimeline, StepPill } from '@/shared/components/table/flow-timeline'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatEuro, formatFrenchDate } from '@/shared/lib/format-fr'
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
  type ItemStatusSlot,
  ItemStatusStrip,
  VacancyMetricPill,
  workOrderStatusSlot
} from './relocation-pills'

const LOCKED = new Set(['selection'])
const NUMERIC_COLS = new Set(
  'nombre_de_pieces jours_de_vacance perte_vacance_en_euros montant_travaux_ht_en_euros montant_travaux_ht_par_m2 duree_travaux_en_jours numero_etage surface_en_m2 loyer_mensuel_hors_charges_en_euros charges_mensuelles_en_euros annee_construction'.split(
    ' '
  )
)
const NON_COLORIZABLE = new Set(
  'selection commercialisation travaux disponibilite_du_logement_le referents etiquettes jours_de_vacance perte_vacance_en_euros montant_travaux_ht_en_euros montant_travaux_ht_par_m2 duree_travaux_en_jours surface_en_m2 loyer_mensuel_hors_charges_en_euros charges_mensuelles_en_euros derniere_activite debut_bail_le dpe_realise_le'.split(
    ' '
  )
)

export function relocationHeaderLabel(col: string) {
  return col === 'jours_de_vacance' ? 'vac/j' : col === 'perte_vacance_en_euros' ? 'vac/e' : col
}

function TipRow(p: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 tabular-nums">
      <p.icon className="size-3 shrink-0 opacity-85" aria-hidden />
      <span>
        <span className="font-medium">{p.title}</span>
        {p.children}
      </span>
    </div>
  )
}

function FlowTooltipCell(p: {
  items: Array<{ key: string; node: ReactNode }>
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<FlowTimeline items={p.items} />} />
      <TooltipContent>
        <div className="flex flex-col gap-1 text-xs tabular-nums">{p.children}</div>
      </TooltipContent>
    </Tooltip>
  )
}

function TipDivider(p: { hasTop: boolean; children: ReactNode }) {
  return (
    <div
      className={
        p.hasTop
          ? 'border-background/15 mt-0.5 flex flex-col gap-1 border-t pt-1'
          : 'flex flex-col gap-1'
      }
    >
      {p.children}
    </div>
  )
}

function stripItem(key: string, slots: ItemStatusSlot[], singular: string, plural: string) {
  return {
    key,
    node: (
      <ItemStatusStrip
        slots={slots}
        ariaLabel={`${slots.length} ${slots.length > 1 ? plural : singular}`}
      />
    )
  }
}

function MilestoneTips({
  r,
  codes
}: {
  r: RelocationRotation
  codes: readonly RelocationMilestoneCode[]
}) {
  return codes.map((c) => {
    const s = r.jalons[c]
    const status =
      s.etat === 'realise'
        ? `réalisé${s.date ? ` le ${formatFrenchDate(s.date)}` : ''}`
        : s.etat === 'planifie'
          ? s.date
            ? `prévu le ${formatFrenchDate(s.date)}`
            : 'planifié'
          : 'à faire'
    return (
      <TipRow key={c} icon={RELOCATION_MILESTONE_ICONS[c]} title={RELOCATION_MILESTONE_LABELS[c]}>
        {` : ${status}`}
      </TipRow>
    )
  })
}

function AvailabilityTip({ r }: { r: RelocationRotation }) {
  const date = r.disponibilite_du_logement_le
  if (!date) return null
  const conflict = r.jours_conflit_entree != null
  const manual = r.disponibilite_manuelle_le != null
  return (
    <TipRow
      icon={conflict ? CircleAlert : manual ? PenLine : CalendarCheck}
      title={manual ? 'Disponibilité remaniée' : 'Disponibilité théorique'}
    >
      {` : ${formatFrenchDate(date)}`}
      {conflict && r.bail_entrant && (
        <span className="opacity-80">{` — +${r.jours_conflit_entree} j après entrée du ${formatFrenchDate(r.bail_entrant.debut_bail_le)}`}</span>
      )}
      {manual && r.disponibilite_calculee_le && (
        <span className="opacity-80">
          {' (théorique : '}
          <span className="line-through">{formatFrenchDate(r.disponibilite_calculee_le)}</span>
          {')'}
        </span>
      )}
    </TipRow>
  )
}

function AvailPill({
  r,
  label,
  dateLabel
}: {
  r: RelocationRotation
  label: string
  dateLabel?: string | null
}) {
  const conflict = r.jours_conflit_entree != null
  const manual = r.disponibilite_manuelle_le != null
  const aria = `${manual ? 'Disponibilité remaniée' : 'Disponibilité théorique'} : ${formatFrenchDate(r.disponibilite_du_logement_le)}`
  return (
    <StepPill
      label={label}
      dateLabel={dateLabel}
      tone={conflict ? 'crimson' : undefined}
      dashed={!conflict && !manual}
      availabilityKind={manual ? 'manual' : 'theoretical'}
      ariaLabel={aria}
    />
  )
}

function milestoneStep(
  c: RelocationMilestoneCode,
  s: RelocationMilestoneState,
  fmt: TimelineDateFormat
) {
  const d = s.etat === 'absent' ? null : formatTimelineDate(s.date, fmt)
  const full = RELOCATION_MILESTONE_LABELS[c]
  const tone = s.etat === 'realise' ? 'emerald' : s.etat === 'planifie' ? 'cobalt' : undefined
  const aria =
    s.etat === 'realise'
      ? `${full} réalisé${d ? ` le ${d}` : ''}`
      : s.etat === 'planifie'
        ? `${full} ${d ? `prévu le ${d}` : 'planifié'}`
        : `${full} à faire`
  return (
    <StepPill
      label={RELOCATION_MILESTONE_SHORT_LABELS[c]}
      dateLabel={d}
      tone={tone}
      dashed={s.etat === 'absent'}
      milestoneCode={c}
      ariaLabel={aria}
    />
  )
}

export function CommercialisationCell({
  rotation: r,
  today,
  timelineDateFormat: fmt = 'dd/mm'
}: {
  rotation: RelocationRotation
  today: string
  timelineDateFormat?: TimelineDateFormat
}) {
  const slots = r.candidatures.map((c) =>
    applicationStatusSlot(c, today, r.bail_entrant?.id_candidature ?? null)
  )
  const signed = r.bail_entrant != null || r.jalons.SIG.etat === 'realise'
  if (!slots.length && !signed) return <EmptyCell />

  const nextCode = signed
    ? undefined
    : (RELOCATION_ATTR_MILESTONES.find((c) => r.jalons[c].etat === 'planifie') ??
      RELOCATION_ATTR_MILESTONES.find((c) => r.jalons[c].etat === 'absent'))
  const incoming = firstListLine(r.bail_entrant?.noms_titulaires) ?? r.locataire_entrant
  const items: Array<{ key: string; node: ReactNode }> = []
  if (slots.length) items.push(stripItem('c', slots, 'candidature', 'candidatures'))
  if (signed) {
    const d = formatTimelineDate(r.bail_entrant?.debut_bail_le ?? r.jalons.SIG.date, fmt)
    items.push({
      key: 'b',
      node: (
        <StepPill
          label="BAIL"
          dateLabel={d}
          tone="emerald"
          signedLease
          ariaLabel={d ? `Bail signé — entrée le ${d}` : 'Bail signé'}
        />
      )
    })
  } else if (nextCode)
    items.push({
      key: nextCode,
      node: milestoneStep(nextCode, r.jalons[nextCode], fmt)
    })

  return (
    <FlowTooltipCell items={items}>
      {r.candidatures.map((c, i) => {
        const meta = [
          `prop. ${formatShortDayMonth(c.proposition_emise_le)}`,
          c.visite_logement_realisee_le &&
            `visite ${formatShortDayMonth(c.visite_logement_realisee_le)}`,
          c.decision_caleol,
          c.refus_candidat_le && `refus ${formatShortDayMonth(c.refus_candidat_le)}`
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <TipRow
            key={c.id_candidature}
            icon={slots[i]!.icon}
            title={firstListLine(c.noms_candidats) ?? c.id_candidature}
          >
            {meta && <span className="opacity-80"> — {meta}</span>}
          </TipRow>
        )
      })}
      <TipDivider hasTop={slots.length > 0}>
        <MilestoneTips r={r} codes={RELOCATION_ATTR_MILESTONES} />
        {r.bail_entrant && (
          <TipRow icon={CircleCheck} title="Bail signé">
            {` : entrée prévue le ${formatFrenchDate(r.bail_entrant.debut_bail_le)}`}
            {incoming && <span className="opacity-80"> ({incoming})</span>}
          </TipRow>
        )}
      </TipDivider>
    </FlowTooltipCell>
  )
}

export function WorkOrdersCell({
  rotation: r,
  today,
  hiddenMilestones,
  timelineDateFormat: fmt = 'dd/mm'
}: {
  rotation: RelocationRotation
  today: string
  hiddenMilestones: readonly string[]
  timelineDateFormat?: TimelineDateFormat
}) {
  const hidden = new Set(hiddenMilestones)
  const techCodes = RELOCATION_TECH_MILESTONES.filter((c) => !hidden.has(c))
  const hasExit =
    r.bail_sortant != null || r.jalons.VCO.etat !== 'absent' || r.jalons.ELS.etat !== 'absent'
  const slots = r.travaux.map((wo) => workOrderStatusSlot(wo, today))
  const avail = r.disponibilite_du_logement_le
  const showAvail =
    avail != null &&
    (slots.length > 0 ||
      r.jours_conflit_entree != null ||
      r.disponibilite_manuelle_le != null ||
      !hasExit ||
      r.jalons.ELS.etat !== 'planifie')

  const items: Array<{ key: string; node: ReactNode }> = []
  if (hasExit)
    for (const c of techCodes) items.push({ key: c, node: milestoneStep(c, r.jalons[c], fmt) })
  if (slots.length)
    items.push(stripItem('w', slots, 'bon de commande travaux', 'bons de commande travaux'))
  if (showAvail)
    items.push({
      key: 'a',
      node: <AvailPill r={r} label="DISPO" dateLabel={formatTimelineDate(avail, fmt)} />
    })
  if (!items.length) return <EmptyCell />

  return (
    <FlowTooltipCell items={items}>
      {r.travaux.map((wo, i) => {
        const amt = wo.montant_facture_ht_en_euros ?? wo.montant_engage_ht_en_euros
        const parts = [
          wo.fin_travaux_reelle_le
            ? `terminé ${formatShortDayMonth(wo.fin_travaux_reelle_le)}`
            : wo.fin_travaux_prevue_le
              ? `fin prévue ${formatShortDayMonth(wo.fin_travaux_prevue_le)}`
              : `émis ${formatShortDayMonth(wo.commande_emise_le)}`,
          amt != null && `${formatEuro(Math.floor(amt))} HT`
        ].filter(Boolean)
        return (
          <TipRow key={wo.id_commande} icon={slots[i]!.icon} title={workOrderTitle(wo)}>
            {parts.length > 0 && <span className="opacity-80"> — {parts.join(' · ')}</span>}
          </TipRow>
        )
      })}
      {(techCodes.length > 0 || avail) && (
        <TipDivider hasTop={slots.length > 0}>
          {techCodes.length > 0 && <MilestoneTips r={r} codes={techCodes} />}
          <AvailabilityTip r={r} />
        </TipDivider>
      )}
    </FlowTooltipCell>
  )
}

function AvailabilityCell({ r, fmt }: { r: RelocationRotation; fmt: TimelineDateFormat }) {
  const date = r.disponibilite_du_logement_le
  if (!date) return <EmptyCell />
  const label =
    fmt === 'dd/mm/yy'
      ? (formatTimelineDate(date, 'dd/mm/yy') ?? formatShortDayMonth(date))
      : formatShortDayMonth(date)
  return (
    <Tooltip>
      <TooltipTrigger render={<AvailPill r={r} label={label} />} />
      <TooltipContent>
        <div className="text-xs">
          <AvailabilityTip r={r} />
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

function Strip({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 items-center gap-1 overflow-hidden">{children}</div>
}

export function buildRelocationColumns(o: {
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
    u: ColumnValuesConfig | ((p: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
}): ColumnDef<PierreTableFeatures, RelocationRotation>[] {
  const { uiSettings: ui, today, columnValues } = o
  function vacancyCol(
    title: string,
    get: (r: RelocationRotation) => number | null,
    parts: (n: number) => ReturnType<typeof formatVacancyDaysParts>,
    thresholds: { warning: number; critical: number }
  ): BoardColumnOverride<RelocationRotation> {
    return {
      title,
      numeric: true,
      cell: (r) => {
        const v = get(r)
        return v == null ? (
          <EmptyCell />
        ) : (
          <VacancyMetricPill value={v} parts={parts(v)} thresholds={thresholds} />
        )
      }
    }
  }

  const overrides: Record<string, BoardColumnOverride<RelocationRotation>> = {
    jours_de_vacance: vacancyCol(
      'vac/j',
      (r) => r.jours_de_vacance,
      formatVacancyDaysParts,
      ui.vacancyThresholds.days
    ),
    perte_vacance_en_euros: vacancyCol(
      'vac/e',
      (r) => r.perte_vacance_en_euros,
      formatVacancyLossParts,
      ui.vacancyThresholds.lossEuros
    ),
    commercialisation: {
      accessorFn: (r) =>
        (r.bail_entrant != null || r.jalons.SIG.etat === 'realise' ? 1000 : 0) +
        r.candidatures.length,
      cell: (r) => (
        <CommercialisationCell
          rotation={r}
          today={today}
          timelineDateFormat={ui.timelineDateFormat}
        />
      )
    },
    travaux: {
      accessorFn: (r) => r.travaux.length,
      cell: (r) => (
        <WorkOrdersCell
          rotation={r}
          today={today}
          hiddenMilestones={ui.hiddenMilestones}
          timelineDateFormat={ui.timelineDateFormat}
        />
      )
    },
    disponibilite_du_logement_le: {
      cell: (r) => <AvailabilityCell r={r} fmt={ui.timelineDateFormat} />
    },
    referents: {
      isCollaborator: true,
      accessorFn: (r) => r.referents.map((id) => formatOrgCollaboratorLabel(id)).join(', '),
      cell: (r) =>
        r.referents.length ? (
          <Strip>
            {r.referents.map((id) => (
              <CollaboratorChip key={id} identity={id} className="max-w-full" />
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
    }
  }

  for (const col of o.allDataColumnIds) {
    if (overrides[col]) continue
    const numeric = NUMERIC_COLS.has(col)
    overrides[col] = {
      title: relocationHeaderLabel(col),
      numeric,
      cell: (r) => (
        <TableCellValue
          display={resolveTicketValueDisplay(
            col,
            formatScalarCell(col, r[col as keyof RelocationRotation]) || null,
            columnValues
          )}
          numeric={numeric}
          className={numeric ? 'block' : undefined}
        />
      )
    }
  }

  return buildBoardColumns<RelocationRotation>({
    columnIds: o.allDataColumnIds,
    visibleIds: o.visibleRowIds,
    getRowId: (r) => r.id_dossier,
    selectionLabel: (r) => `Sélectionner le lot ${r.id_lot}`,
    unreadIds: o.unreadCaseIds,
    defaultSizing: RELOCATION_DEFAULT_COLUMN_SIZING,
    lockedColumnIds: LOCKED,
    columnFilters: o.columnFilters,
    onColumnFiltersChange: o.onColumnFiltersChange,
    columnValues,
    onColumnValuesChange: o.onColumnValuesChange,
    collectFacets: (col) => collectRelocationFacetValues(o.allRows, col),
    overrides,
    nonColorizable: NON_COLORIZABLE
  })
}
