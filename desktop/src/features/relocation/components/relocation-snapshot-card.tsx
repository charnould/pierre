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
import { ArrowRightLeft, FolderKanban, Tag } from 'lucide-react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { StepPill } from '@/shared/components/table/flow-timeline'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'

import {
  formatEuros,
  formatFrenchDate,
  formatShortDayMonth,
  formatVacancyDaysParts,
  formatVacancyLossParts,
  RELOCATION_MILESTONE_ICONS,
  RELOCATION_MILESTONE_LABELS,
  RELOCATION_STATUS_LABELS
} from '../lib/relocation-format'
import { applicationStatusSlot, VacancyMetricPill, workOrderStatusSlot } from './relocation-pills'

type RelocationSnapshotCardProps = {
  rotation: RelocationRotation
  today: string
  uiSettings: RelocationUiSettings
  buckets: readonly string[]
}

export function RelocationSnapshotCard({
  rotation,
  today,
  uiSettings,
  buckets
}: RelocationSnapshotCardProps) {
  const currentBucket = resolveRelocationBucket(rotation.etape, buckets)
  const email = firstListLine(rotation.bail_sortant?.emails_titulaires)
  const phone = firstListLine(rotation.bail_sortant?.telephones_titulaires)
  const primaryReferent = rotation.referents[0] ?? null
  const hiddenSet = new Set<string>(uiSettings.hiddenMilestones)
  const techMilestones = RELOCATION_TECH_MILESTONES.filter((code) => !hiddenSet.has(code))
  const inCandId = rotation.bail_entrant?.id_candidature ?? null
  const leaseSigned = rotation.bail_entrant != null || rotation.jalons.SIG.etat === 'realise'
  const signedDate = rotation.bail_entrant?.debut_bail_le ?? rotation.jalons.SIG.date
  const incomingTenant =
    firstListLine(rotation.bail_entrant?.noms_titulaires) ?? rotation.locataire_entrant

  const renderMilestoneList = (codes: readonly RelocationMilestoneCode[]) => (
    <div className="flex flex-col gap-1 text-xs leading-4 tabular-nums">
      {codes.map((code) => {
        const state = rotation.jalons[code]
        const Icon = RELOCATION_MILESTONE_ICONS[code]
        const label = RELOCATION_MILESTONE_LABELS[code]
        const tone =
          state.etat === 'realise' ? 'emerald' : state.etat === 'planifie' ? 'cobalt' : undefined
        return (
          <div key={code} className="flex min-w-0 items-center gap-1.5">
            <span
              data-pill-tone={tone}
              className={cn(
                'inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
                tone ? 'border-transparent' : 'border-border text-muted-foreground/60 border-dashed'
              )}
            >
              <Icon className="size-3 shrink-0" aria-hidden />
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 truncate',
                state.etat === 'absent' ? 'text-muted-foreground' : 'text-foreground'
              )}
              title={label}
            >
              {label}
            </span>
            <span className="text-muted-foreground shrink-0">
              {state.date ? formatShortDayMonth(state.date) : '—'}
            </span>
          </div>
        )
      })}
    </div>
  )

  return (
    <InspectorSnapshotCard
      icon={ArrowRightLeft}
      title={rotation.id_lot}
      copyValue={rotation.id_lot}
    >
      {rotation.jours_de_vacance != null ? (
        <InspectorSnapshotFact label="vac/j">
          <VacancyMetricPill
            value={rotation.jours_de_vacance}
            parts={formatVacancyDaysParts(rotation.jours_de_vacance)}
            thresholds={uiSettings.vacancyThresholds.days}
          />
        </InspectorSnapshotFact>
      ) : null}

      {rotation.perte_vacance_en_euros != null ? (
        <InspectorSnapshotFact label="vac/e">
          <VacancyMetricPill
            value={rotation.perte_vacance_en_euros}
            parts={formatVacancyLossParts(rotation.perte_vacance_en_euros)}
            thresholds={uiSettings.vacancyThresholds.lossEuros}
          />
        </InspectorSnapshotFact>
      ) : null}

      {rotation.nom_commune ? (
        <InspectorSnapshotFact label="Commune">
          <span className="text-foreground truncate" title={rotation.nom_commune}>
            {rotation.nom_commune}
          </span>
        </InspectorSnapshotFact>
      ) : null}

      {rotation.locataire_sortant ? (
        <InspectorSnapshotFact label="Locataire sortant">
          <span className="text-foreground truncate" title={rotation.locataire_sortant}>
            {rotation.locataire_sortant}
          </span>
        </InspectorSnapshotFact>
      ) : null}

      {rotation.bail_sortant?.id_bail ? (
        <InspectorSnapshotFact label="Bail sortant">
          <CopyableId value={rotation.bail_sortant.id_bail} />
        </InspectorSnapshotFact>
      ) : null}

      {email ? (
        <InspectorSnapshotFact label="Courriel">
          <span className="text-foreground truncate" title={email}>
            {email}
          </span>
        </InspectorSnapshotFact>
      ) : null}

      {phone ? (
        <InspectorSnapshotFact label="Téléphone">
          <span className="text-foreground truncate tabular-nums" title={phone}>
            {phone}
          </span>
        </InspectorSnapshotFact>
      ) : null}

      {primaryReferent ? (
        <InspectorSnapshotFact label="Référent">
          <CollaboratorChip identity={primaryReferent} compact />
        </InspectorSnapshotFact>
      ) : null}

      <InspectorSnapshotPills title="Classement">
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="inline-flex max-w-full min-w-0">
                <Badge variant="secondary" className="max-w-full">
                  <FolderKanban data-icon="inline-start" aria-hidden />
                  <span className="truncate">{currentBucket}</span>
                </Badge>
              </span>
            }
          />
          <TooltipContent>{`Panier : ${currentBucket}`}</TooltipContent>
        </Tooltip>
        <Badge variant="outline" className="max-w-full">
          <span className="truncate">{RELOCATION_STATUS_LABELS[rotation.statut]}</span>
        </Badge>
        {rotation.etiquettes.map((tag) => (
          <Tooltip key={tag}>
            <TooltipTrigger
              render={
                <span className="inline-flex max-w-full min-w-0">
                  <Badge variant="secondary" className="max-w-full">
                    <Tag data-icon="inline-start" aria-hidden />
                    <span className="truncate">{tag}</span>
                  </Badge>
                </span>
              }
            />
            <TooltipContent>{`Tag : ${tag}`}</TooltipContent>
          </Tooltip>
        ))}
      </InspectorSnapshotPills>

      <div className="flex min-w-0 flex-col gap-1.5 pt-2">
        <p className="text-muted-foreground m-0 text-xs leading-4 font-medium">Technique</p>
        {rotation.travaux.length > 0 ? (
          <div className="flex flex-col gap-1 text-xs leading-4 tabular-nums">
            {rotation.travaux.map((wo) => {
              const slot = workOrderStatusSlot(wo, today)
              const Icon = slot.icon
              const title = workOrderTitle(wo)
              const date = wo.fin_travaux_reelle_le ?? wo.fin_travaux_prevue_le ?? wo.bon_emis_le
              return (
                <div key={wo.id_bon_travaux} className="flex min-w-0 items-center gap-1.5">
                  <span
                    data-pill-tone={slot.tone}
                    className={cn(
                      'inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
                      slot.tone
                        ? 'border-transparent'
                        : 'border-border text-muted-foreground border-dashed'
                    )}
                  >
                    <Icon className="size-3 shrink-0" aria-hidden />
                  </span>
                  <span className="text-foreground min-w-0 flex-1 truncate" title={title}>
                    {title}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {formatShortDayMonth(date)}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <span className="text-muted-foreground text-xs leading-4">Aucun bon de travaux</span>
        )}
        {techMilestones.length > 0 ? renderMilestoneList(techMilestones) : null}

        <InspectorSnapshotFact label="Travaux HT">
          <span className="text-foreground truncate tabular-nums">
            {rotation.montant_travaux_ht_en_euros != null
              ? `${formatEuros(rotation.montant_travaux_ht_en_euros)}${rotation.montant_travaux_ht_par_m2 != null ? ` (${rotation.montant_travaux_ht_par_m2} €/m²)` : ''}`
              : '—'}
          </span>
        </InspectorSnapshotFact>

        <InspectorSnapshotFact label="Disponibilité">
          {rotation.disponibilite_du_logement_le ? (
            <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
              {rotation.jours_conflit_entree != null ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <StepPill
                        label={formatFrenchDate(rotation.disponibilite_du_logement_le)}
                        tone="crimson"
                        availabilityKind={
                          rotation.disponibilite_manuelle_le != null ? 'manual' : 'theoretical'
                        }
                      />
                    }
                  />
                  <TooltipContent>
                    +{rotation.jours_conflit_entree} j après entrée du{' '}
                    {rotation.bail_entrant
                      ? formatFrenchDate(rotation.bail_entrant.debut_bail_le)
                      : ''}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <StepPill
                  label={formatFrenchDate(rotation.disponibilite_du_logement_le)}
                  dashed={rotation.disponibilite_manuelle_le == null}
                  availabilityKind={
                    rotation.disponibilite_manuelle_le != null ? 'manual' : 'theoretical'
                  }
                />
              )}
              {rotation.disponibilite_manuelle_le && rotation.disponibilite_calculee_le ? (
                <span className="text-muted-foreground truncate line-through">
                  {formatShortDayMonth(rotation.disponibilite_calculee_le)}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </InspectorSnapshotFact>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5 pt-2">
        <p className="text-muted-foreground m-0 text-xs leading-4 font-medium">Commercialisation</p>
        {leaseSigned ? (
          <div className="flex min-w-0 items-center gap-1.5 text-xs leading-4">
            <StepPill
              label="BAIL"
              dateLabel={signedDate ? formatShortDayMonth(signedDate) : null}
              tone="emerald"
              signedLease
            />
            {incomingTenant ? (
              <span className="text-foreground min-w-0 flex-1 truncate" title={incomingTenant}>
                {incomingTenant}
              </span>
            ) : null}
          </div>
        ) : null}
        {rotation.candidatures.length > 0 ? (
          <div className="flex flex-col gap-1 text-xs leading-4 tabular-nums">
            {rotation.candidatures.map((cand) => {
              const slot = applicationStatusSlot(cand, today, inCandId)
              const Icon = slot.icon
              const name = firstListLine(cand.noms_candidats) ?? cand.id_candidature
              return (
                <div key={cand.id_candidature} className="flex min-w-0 items-center gap-1.5">
                  <span
                    data-pill-tone={slot.tone}
                    className={cn(
                      'inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
                      slot.tone
                        ? 'border-transparent'
                        : 'border-border text-muted-foreground border-dashed'
                    )}
                  >
                    <Icon className="size-3 shrink-0" aria-hidden />
                  </span>
                  <span className="text-foreground min-w-0 flex-1 truncate" title={name}>
                    {name}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {formatShortDayMonth(cand.proposition_emise_le)}
                  </span>
                </div>
              )
            })}
          </div>
        ) : !leaseSigned ? (
          <span className="text-muted-foreground text-xs leading-4">Aucune candidature</span>
        ) : null}
        {renderMilestoneList(RELOCATION_ATTR_MILESTONES)}
      </div>
    </InspectorSnapshotCard>
  )
}
