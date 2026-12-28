import { firstListLine } from '@pierre/shared/core-data'
import {
  RELOCATION_ATTR_MILESTONES,
  RELOCATION_TECH_MILESTONES,
  type RelocationMilestoneCode,
  type RelocationRotation,
  type RelocationUiSettings,
  resolveRelocationBucket,
  workOrderTitle
} from '@pierre/shared/relocation'
import { ArrowRightLeft, FolderKanban, type LucideIcon, Tag } from 'lucide-react'
import type { ReactNode } from 'react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact as Fact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { StepPill } from '@/shared/components/table/flow-timeline'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatEuro, formatFrenchDate } from '@/shared/lib/format-fr'
import { cn } from '@/shared/lib/utils'

import {
  formatShortDayMonth,
  formatVacancyDaysParts,
  formatVacancyLossParts,
  RELOCATION_MILESTONE_ICONS,
  RELOCATION_MILESTONE_LABELS,
  RELOCATION_STATUS_LABELS,
  type VacancyMetricParts
} from '../lib/relocation-format'
import { applicationStatusSlot, VacancyMetricPill, workOrderStatusSlot } from './relocation-pills'

function StatusRow(p: {
  icon: LucideIcon
  tone?: string
  label: string
  date: string | null
  muted?: boolean
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs leading-4 tabular-nums">
      <span
        data-pill-tone={p.tone}
        className={cn(
          'inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
          p.tone
            ? 'border-transparent'
            : p.muted
              ? 'border-border text-muted-foreground/60 border-dashed'
              : 'border-border text-muted-foreground border-dashed'
        )}
      >
        <p.icon className="size-3 shrink-0" aria-hidden />
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          p.muted ? 'text-muted-foreground' : 'text-foreground'
        )}
        title={p.label}
      >
        {p.label}
      </span>
      <span className="text-muted-foreground shrink-0">
        {p.date ? formatShortDayMonth(p.date) : '—'}
      </span>
    </div>
  )
}

function Section(p: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 pt-2">
      <p className="text-muted-foreground m-0 text-xs leading-4 font-medium">{p.title}</p>
      {p.children}
    </div>
  )
}

function TextFact(p: { k: string; v?: string | null; num?: boolean }) {
  return p.v ? (
    <Fact label={p.k}>
      <span className={cn('text-foreground truncate', p.num && 'tabular-nums')} title={p.v}>
        {p.v}
      </span>
    </Fact>
  ) : null
}

function MetricFact(p: {
  k: string
  value: number | null
  parts: (n: number) => VacancyMetricParts
  thresholds: { warning: number; critical: number }
}) {
  return p.value == null ? null : (
    <Fact label={p.k}>
      <VacancyMetricPill value={p.value} parts={p.parts(p.value)} thresholds={p.thresholds} />
    </Fact>
  )
}

function MilestoneList({
  codes,
  jalons
}: {
  codes: readonly RelocationMilestoneCode[]
  jalons: RelocationRotation['jalons']
}) {
  return (
    <div className="flex flex-col gap-1">
      {codes.map((c) => {
        const s = jalons[c]
        const tone = s.etat === 'realise' ? 'emerald' : s.etat === 'planifie' ? 'cobalt' : undefined
        return (
          <StatusRow
            key={c}
            icon={RELOCATION_MILESTONE_ICONS[c]}
            tone={tone}
            label={RELOCATION_MILESTONE_LABELS[c]}
            date={s.date}
            muted={s.etat === 'absent'}
          />
        )
      })}
    </div>
  )
}

export function RelocationSnapshotCard({
  rotation: r,
  today,
  uiSettings: ui,
  buckets
}: {
  rotation: RelocationRotation
  today: string
  uiSettings: RelocationUiSettings
  buckets: readonly string[]
}) {
  const bucket = resolveRelocationBucket(r.etape, buckets)
  const hidden = new Set<string>(ui.hiddenMilestones)
  const techCodes = RELOCATION_TECH_MILESTONES.filter((c) => !hidden.has(c))
  const leaseSigned = r.bail_entrant != null || r.jalons.SIG.etat === 'realise'
  const signedDate = r.bail_entrant?.debut_bail_le ?? r.jalons.SIG.date
  const incoming = firstListLine(r.bail_entrant?.noms_titulaires) ?? r.locataire_entrant
  const manual = r.disponibilite_manuelle_le != null

  const availPill = r.disponibilite_du_logement_le && (
    <StepPill
      label={formatFrenchDate(r.disponibilite_du_logement_le)}
      tone={r.jours_conflit_entree != null ? 'crimson' : undefined}
      dashed={r.jours_conflit_entree == null && !manual}
      availabilityKind={manual ? 'manual' : 'theoretical'}
    />
  )

  const woTotal =
    r.montant_travaux_ht_en_euros != null
      ? `${formatEuro(r.montant_travaux_ht_en_euros)}${r.montant_travaux_ht_par_m2 != null ? ` (${r.montant_travaux_ht_par_m2} €/m²)` : ''}`
      : '—'

  return (
    <InspectorSnapshotCard icon={ArrowRightLeft} title={r.id_lot} copyValue={r.id_lot}>
      <MetricFact
        k="vac/j"
        value={r.jours_de_vacance}
        parts={formatVacancyDaysParts}
        thresholds={ui.vacancyThresholds.days}
      />
      <MetricFact
        k="vac/e"
        value={r.perte_vacance_en_euros}
        parts={formatVacancyLossParts}
        thresholds={ui.vacancyThresholds.lossEuros}
      />
      <TextFact k="Commune" v={r.nom_commune} />
      <TextFact k="Locataire sortant" v={r.locataire_sortant} />
      {r.bail_sortant?.id_bail && (
        <Fact label="Bail sortant">
          <CopyableId value={r.bail_sortant.id_bail} />
        </Fact>
      )}
      <TextFact k="Courriel" v={firstListLine(r.bail_sortant?.emails_titulaires)} />
      <TextFact k="Téléphone" v={firstListLine(r.bail_sortant?.telephones_titulaires)} num />
      {r.referents[0] && (
        <Fact label="Référent">
          <CollaboratorChip identity={r.referents[0]} compact />
        </Fact>
      )}

      <InspectorSnapshotPills title="Classement">
        <Badge variant="secondary" className="max-w-full" title={`Panier : ${bucket}`}>
          <FolderKanban data-icon="inline-start" aria-hidden />
          <span className="truncate">{bucket}</span>
        </Badge>
        <Badge variant="outline" className="max-w-full">
          <span className="truncate">{RELOCATION_STATUS_LABELS[r.statut]}</span>
        </Badge>
        {r.etiquettes.map((t) => (
          <Badge key={t} variant="secondary" className="max-w-full" title={`Tag : ${t}`}>
            <Tag data-icon="inline-start" aria-hidden />
            <span className="truncate">{t}</span>
          </Badge>
        ))}
      </InspectorSnapshotPills>

      <Section title="Technique">
        {r.travaux.length ? (
          <div className="flex flex-col gap-1">
            {r.travaux.map((wo) => {
              const s = workOrderStatusSlot(wo, today)
              const date =
                wo.fin_travaux_reelle_le ?? wo.fin_travaux_prevue_le ?? wo.commande_emise_le
              return (
                <StatusRow
                  key={wo.id_commande}
                  icon={s.icon}
                  tone={s.tone}
                  label={workOrderTitle(wo)}
                  date={date}
                />
              )
            })}
          </div>
        ) : (
          <span className="text-muted-foreground text-xs leading-4">Aucun bon de travaux</span>
        )}
        {techCodes.length > 0 && <MilestoneList codes={techCodes} jalons={r.jalons} />}
        <TextFact k="Travaux HT" v={woTotal} num />
        <Fact label="Disponibilité">
          {availPill ? (
            <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
              {r.jours_conflit_entree != null ? (
                <Tooltip>
                  <TooltipTrigger render={availPill} />
                  <TooltipContent>
                    +{r.jours_conflit_entree} j après entrée du{' '}
                    {formatFrenchDate(r.bail_entrant?.debut_bail_le)}
                  </TooltipContent>
                </Tooltip>
              ) : (
                availPill
              )}
              {manual && r.disponibilite_calculee_le && (
                <span className="text-muted-foreground truncate line-through">
                  {formatShortDayMonth(r.disponibilite_calculee_le)}
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </Fact>
      </Section>

      <Section title="Commercialisation">
        {leaseSigned && (
          <div className="flex min-w-0 items-center gap-1.5 text-xs leading-4">
            <StepPill
              label="BAIL"
              dateLabel={signedDate ? formatShortDayMonth(signedDate) : null}
              tone="emerald"
              signedLease
            />
            {incoming && (
              <span className="text-foreground min-w-0 flex-1 truncate" title={incoming}>
                {incoming}
              </span>
            )}
          </div>
        )}
        {r.candidatures.length ? (
          <div className="flex flex-col gap-1">
            {r.candidatures.map((c) => {
              const s = applicationStatusSlot(c, today, r.bail_entrant?.id_candidature ?? null)
              return (
                <StatusRow
                  key={c.id_candidature}
                  icon={s.icon}
                  tone={s.tone}
                  label={firstListLine(c.noms_candidats) ?? c.id_candidature}
                  date={c.proposition_emise_le}
                />
              )
            })}
          </div>
        ) : !leaseSigned ? (
          <span className="text-muted-foreground text-xs leading-4">Aucune candidature</span>
        ) : null}
        <MilestoneList codes={RELOCATION_ATTR_MILESTONES} jalons={r.jalons} />
      </Section>
    </InspectorSnapshotCard>
  )
}
