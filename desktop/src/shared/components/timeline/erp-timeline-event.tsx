import { formatMarioValue } from '@pierre/shared/mario-labels'
import type { TimelineEvent } from '@pierre/shared/timeline'
import { CheckCircle2, KeyRound, type LucideIcon, UserCheck, Wrench } from 'lucide-react'
import { memo, type ReactNode } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import {
  CARL_FIELD_LABELS,
  carlBadgeTone,
  type CarlField,
  carlFieldIcon,
  formatCarlValue
} from '@/shared/lib/carl-format'
import { extractMarioPills } from '@/shared/lib/mario-format'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import type { WorkOrderMeta } from '@/shared/lib/timeline/group-timeline-episodes'
import {
  parseActivityAuthor,
  type ParsedActivityAuthor
} from '@/shared/lib/timeline/parse-activity-author'
import { resolveTicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'

import { TimelineChips } from './timeline-bodies'
import {
  TimelineActorHeader,
  TimelineEnvelope,
  TimelineEnvelopeHead,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill,
  TimelineSwissRow,
  type TimelineTone,
  TimelineVerdictBanner,
  type TimelineWeight
} from './timeline-envelope'

const EURO_FORMATTER = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR'
})

const SIGNED_EURO_FORMATTER = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  signDisplay: 'exceptZero'
})

const LEASE_EVENT_LABELS: Record<
  string,
  { label: string; pill?: { tone: TimelineTone; text: string } }
> = {
  'bail.signe': { label: 'Bail signé', pill: { tone: 'emerald', text: 'Signé' } },
  'bail.debut': { label: 'Prise d’effet du bail', pill: { tone: 'emerald', text: 'Actif' } },
  'bail.etat_des_lieux_entree': { label: 'État des lieux entrant' },
  'bail.conge_recu': { label: 'Congé reçu', pill: { tone: 'amber', text: 'Préavis' } },
  'bail.pre_etat_des_lieux_sortie': { label: 'Pré-état des lieux sortant' },
  'bail.etat_des_lieux_sortie': { label: 'État des lieux sortant' },
  'bail.fin_juridique': { label: 'Fin de bail', pill: { tone: 'stone', text: 'Terminé' } },
  'bail.liberation_physique': {
    label: 'Libération physique',
    pill: { tone: 'stone', text: 'Libéré' }
  }
}

const LEASE_END_REASON_LABELS: Record<string, string> = {
  conge_locataire: 'Congé locataire',
  conge_bailleur: 'Congé bailleur',
  resiliation_judiciaire: 'Résiliation judiciaire',
  resiliation_amiable: 'Résiliation amiable',
  deces: 'Décès',
  mutation: 'Mutation interne',
  echange: 'Échange',
  expulsion: 'Expulsion',
  non_renouvellement: 'Non-renouvellement',
  abandon: 'Abandon de logement'
}

const LEDGER_EVENT_LABELS: Record<string, string> = {
  'compte.rejet_paiement': 'Rejet de paiement',
  'compte.frais': 'Frais facturés',
  'compte.regularisation_charges': 'Régularisation de charges',
  'compte.reparation_locative': 'Réparation locative facturée',
  'compte.depot_de_garantie': 'Dépôt de garantie',
  'compte.effacement_dette': 'Effacement de dette',
  'compte.assurance_pour_compte': 'Assurance pour compte',
  'compte.remboursement_locataire': 'Remboursement locataire',
  'compte.solde_initial': 'Solde initial'
}

const APPLICATION_EVENT_LABELS: Record<string, string> = {
  'candidature.proposition_emise': 'Proposition émise au candidat',
  'candidature.visite_realisee': 'Visite du logement réalisée',
  'candidature.acceptee_candidat': 'Offre acceptée par le candidat',
  'candidature.refusee_candidat': 'Offre refusée par le candidat',
  'candidature.inscrite_caleol': 'Candidature inscrite en CALEOL',
  'candidature.decision_caleol': 'Décision CALEOL'
}

const WORK_ORDER_LABELS: Record<string, string> = {
  'bon_travaux.emis': 'Bon de commande émis',
  'bon_travaux.demarre': 'Travaux démarrés',
  'bon_travaux.termine': 'Bon de commande terminé',
  'bon_travaux.solde': 'Bon de commande soldé'
}

const ACTIVITY_VERB_LABELS: Record<string, string> = {
  note: 'a laissé une note',
  'tache.termine': 'a terminé une tâche',
  'tache.ignore': 'a ignoré une tâche',
  message_sortant: 'a envoyé un message',
  message_entrant: 'a répondu',
  changement: 'a modifié le dossier',
  'dossier_impayes.action': 'a consigné une action du plan',
  'dossier_impayes.cloture': 'a clôturé le plan d’apurement',
  collecte: 'a soumis une collecte',
  campagne: 'a lancé une campagne',
  automatisation: 'a publié un rapport',
  attestation_assurance: 'a enregistré une décision d’assurance'
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return null
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => asText(item)).filter(Boolean)
}

function formatIsoDate(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return value
  return `${match[3]}/${match[2]}/${match[1]}`
}

function humanizeCode(raw: string, overrides?: Readonly<Record<string, string>>): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const mapped = overrides?.[trimmed.toLowerCase()]
  if (mapped) return mapped
  if (trimmed.includes('_')) return formatCarlValue(trimmed)
  return trimmed
}

function isFlatErpMilestone(event: TimelineEvent): boolean {
  if (event.type.startsWith('bail.')) return true
  if (event.type.startsWith('candidature.')) return true
  if (event.type === 'reclamation.cloturee') return true
  if (
    event.type === 'bon_travaux.demarre' ||
    event.type === 'bon_travaux.termine' ||
    event.type === 'bon_travaux.solde'
  ) {
    return true
  }
  if (event.type === 'bon_travaux.emis') {
    return extractMarioPills(event).length === 0
  }
  return false
}

function weightForEvent(event: TimelineEvent): TimelineWeight {
  if (isFlatErpMilestone(event) || event.type === 'changement') return 'line'
  if (event.type === 'note') return 'voice'
  return 'envelope'
}

/** Pure 1-line horizontal ERP milestone (zero actor spam, zero orphan 2nd line). */
function ErpMilestoneLine({
  icon: Icon,
  label,
  code,
  meta,
  right
}: {
  icon: LucideIcon
  label: string
  code?: string
  meta?: string
  right?: ReactNode
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 py-0.5">
      <div className="flex min-w-0 flex-1 items-baseline gap-2 truncate">
        <Icon
          data-timeline-ink="whisper"
          className="relative top-0.5 size-3.5 shrink-0"
          aria-hidden
        />
        <span
          data-timeline-voice="data"
          data-timeline-ink="primary"
          className="shrink-0 font-medium"
        >
          {label}
        </span>
        {code ? (
          <span data-timeline-voice="code" data-timeline-ink="whisper" className="shrink-0">
            {code}
          </span>
        ) : null}
        {meta ? (
          <span data-timeline-ink="meta" className="min-w-0 truncate text-xs leading-4">
            {meta}
          </span>
        ) : null}
      </div>
      {right ? <div className="flex shrink-0 items-center gap-1.5">{right}</div> : null}
    </div>
  )
}

function FlatErpEvent({
  event,
  workOrderMeta
}: {
  event: TimelineEvent
  workOrderMeta?: WorkOrderMeta
}) {
  if (event.type.startsWith('bail.')) {
    const entry = LEASE_EVENT_LABELS[event.type]
    const label = entry?.label ?? formatCarlValue(event.type.slice('bail.'.length))
    const lot = asText(event['id_lot_principal'])
    const motif = humanizeCode(asText(event['motif_fin_bail']), LEASE_END_REASON_LABELS)
    return (
      <ErpMilestoneLine
        icon={KeyRound}
        label={label}
        code={lot || undefined}
        meta={motif || undefined}
        right={
          entry?.pill ? (
            <TimelineStatusPill tone={entry.pill.tone} label={entry.pill.text} />
          ) : undefined
        }
      />
    )
  }

  if (event.type.startsWith('candidature.')) {
    const label = APPLICATION_EVENT_LABELS[event.type] ?? formatCarlValue(event.type)
    const lot = asText(event['id_lot'])
    const contingent = humanizeCode(asText(event['contingent_reservataire']))
    const decision = asText(event['decision_caleol'])
    const rang = asNumber(event['rang_caleol'])
    const motifs = asStringList(event['motifs_refus_candidat']).map((m) => humanizeCode(m))
    const decisionTone: TimelineTone | undefined = decision
      ? decision.toLowerCase().includes('attrib') || decision.toLowerCase().includes('accept')
        ? 'emerald'
        : decision.toLowerCase().includes('refus') || decision.toLowerCase().includes('rejet')
          ? 'stone'
          : 'cobalt'
      : undefined
    const meta = [contingent, rang != null ? `Rang ${rang}` : '', motifs.join(', ')]
      .filter(Boolean)
      .join(' · ')

    return (
      <ErpMilestoneLine
        icon={UserCheck}
        label={label}
        code={lot || undefined}
        meta={meta || undefined}
        right={
          decision && decisionTone ? (
            <TimelineStatusPill tone={decisionTone} label={humanizeCode(decision)} />
          ) : undefined
        }
      />
    )
  }

  if (event.type === 'reclamation.cloturee') {
    return (
      <ErpMilestoneLine
        icon={CheckCircle2}
        label="Réclamation clôturée"
        code={event.ref || undefined}
        right={<TimelineStatusPill tone="stone" label="Clôturée" />}
      />
    )
  }

  // Work order 1-line milestones (`emis` without MARIO, `demarre`, `termine`, `solde`)
  const label = WORK_ORDER_LABELS[event.type] ?? 'Bon de commande'
  const trades = (workOrderMeta?.corps_etat ?? []).map(formatMarioValue).filter(Boolean).join(', ')
  const prestataire = asText(event['nom_prestataire']) || workOrderMeta?.prestataire || ''
  const contexte = humanizeCode(
    asText(event['contexte_intervention']) || workOrderMeta?.contexte || ''
  )
  const amount =
    asNumber(event['montant_facture_ht_en_euros']) ?? asNumber(event['montant_engage_ht_en_euros'])
  const meta = [trades, prestataire, !trades ? contexte : ''].filter(Boolean).join(' · ')

  return (
    <ErpMilestoneLine
      icon={Wrench}
      label={label}
      code={event.ref || undefined}
      meta={meta || undefined}
      right={
        amount != null ? (
          <span
            data-timeline-voice="data"
            data-timeline-ink="primary"
            className="font-semibold tabular-nums"
          >
            {`${EURO_FORMATTER.format(amount)} HT`}
          </span>
        ) : undefined
      }
    />
  )
}

function RichErpBody({ event }: { event: TimelineEvent }) {
  const settings = useResolvedUiSettings()

  if (event.type === 'reclamation.creee') {
    const message = asText(event['message_initial'])
    const canal = humanizeCode(asText(event['canal_entree']))
    const service = asText(event['service_en_charge_hierarchie'])
    const physicalThreat = asText(event['integrite_physique']).toLowerCase() === 'menacee'
    const tableSettings = settings.tickets?.table
    const columnValues = tableSettings?.columnValues
    const carlEntries: Array<{ field: CarlField; raw: string; alertOnly?: boolean }> = [
      { field: 'domaine', raw: asText(event['domaine']) },
      { field: 'sous_domaine', raw: asText(event['sous_domaine']) },
      { field: 'motif', raw: asText(event['motif']) },
      { field: 'integrite_physique', raw: asText(event['integrite_physique']), alertOnly: true },
      { field: 'ton', raw: asText(event['ton']), alertOnly: true }
    ]
    const pills = carlEntries.filter(({ field, raw, alertOnly }) => {
      if (!raw || raw.toLowerCase() === 'sans_objet') return false
      if (alertOnly) return carlBadgeTone(field, raw) !== null
      return true
    })

    return (
      <TimelineEnvelope surface="paper">
        {physicalThreat ? (
          <TimelineVerdictBanner tone="crimson" label="Intégrité physique menacée" />
        ) : null}
        <TimelineEnvelopeHead
          title="Réclamation reçue"
          code={event.ref || null}
          subtitle={[canal, service].filter(Boolean).join(' · ') || undefined}
        />
        {pills.length > 0 ? (
          <TimelineSection divider className="flex flex-wrap items-center gap-1.5 py-2.5">
            {pills.map(({ field, raw }) => {
              const formatted = formatCarlValue(raw)
              const Icon = carlFieldIcon(field, raw)
              const tableDisplay = resolveTicketValueDisplay(
                field,
                raw,
                columnValues,
                tableSettings?.columnValueBadge
              )
              const tone = carlBadgeTone(field, raw)
              const tooltip = `${CARL_FIELD_LABELS[field]} : ${formatted}`

              return (
                <Tooltip key={field}>
                  <TooltipTrigger
                    render={
                      <span className="inline-flex max-w-full min-w-0">
                        {tableDisplay.badgeStyle ? (
                          <TableCellValue
                            display={{ ...tableDisplay, text: formatted }}
                            icon={<Icon data-icon="inline-start" aria-hidden />}
                            className="max-w-full"
                          />
                        ) : (
                          <Badge variant={tone ?? 'secondary'} className="max-w-full">
                            <Icon data-icon="inline-start" aria-hidden />
                            <span className="truncate">{formatted}</span>
                          </Badge>
                        )}
                      </span>
                    }
                  />
                  <TooltipContent>{tooltip}</TooltipContent>
                </Tooltip>
              )
            })}
          </TimelineSection>
        ) : null}
        {message ? (
          <TimelineSection divider>
            <TimelineProse text={message} expandable />
          </TimelineSection>
        ) : null}
      </TimelineEnvelope>
    )
  }

  if (event.type === 'bon_travaux.emis') {
    const contexte = humanizeCode(asText(event['contexte_intervention']))
    const prestataire = asText(event['nom_prestataire'])
    const amount =
      asNumber(event['montant_facture_ht_en_euros']) ??
      asNumber(event['montant_engage_ht_en_euros'])
    const marioPills = extractMarioPills(event)
    const subtitle = [prestataire, contexte].filter(Boolean).join(' · ') || undefined

    return (
      <TimelineEnvelope surface="paper">
        <TimelineEnvelopeHead
          title="Bon de commande émis"
          code={event.ref || null}
          subtitle={subtitle}
          right={
            amount != null ? (
              <span data-timeline-voice="hero" data-timeline-ink="primary">
                {`${EURO_FORMATTER.format(amount)} HT`}
              </span>
            ) : undefined
          }
        />
        <TimelineSection divider className="flex flex-wrap items-center gap-1.5 py-2.5">
          {marioPills.map((pill) => {
            const Icon = pill.icon
            return (
              <Tooltip key={pill.key}>
                <TooltipTrigger
                  render={
                    <span className="inline-flex max-w-full min-w-0">
                      {pill.tone ? (
                        <Badge data-pill-tone={pill.tone} className="max-w-full">
                          <Icon data-icon="inline-start" aria-hidden />
                          <span className="truncate">{pill.label}</span>
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="max-w-full">
                          <Icon data-icon="inline-start" aria-hidden />
                          <span className="truncate">{pill.label}</span>
                        </Badge>
                      )}
                    </span>
                  }
                />
                <TooltipContent>{pill.tooltip}</TooltipContent>
              </Tooltip>
            )
          })}
        </TimelineSection>
      </TimelineEnvelope>
    )
  }

  if (event.type.startsWith('compte.')) {
    const amount = asNumber(event['variation_dette_ttc_en_euros'])
    const libelle = asText(event['libelle_ecriture'])
    const mois = asText(event['mois_concerne'])
    const travaux = asText(event['id_bon_travaux'])
    const label = LEDGER_EVENT_LABELS[event.type] ?? 'Écriture comptable'
    const amountTone: TimelineTone | undefined =
      amount == null ? undefined : amount > 0 ? 'crimson' : amount < 0 ? 'emerald' : undefined

    return (
      <TimelineEnvelope surface="paper">
        <div className="flex min-w-0 items-baseline justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span data-timeline-voice="title" className="truncate">
                {mois ? `${label} · ${mois}` : label}
              </span>
              {travaux ? (
                <span data-timeline-voice="code" data-timeline-ink="whisper">
                  {travaux}
                </span>
              ) : null}
            </div>
            {libelle ? (
              <span data-timeline-ink="meta" className="truncate text-xs leading-4">
                {libelle}
              </span>
            ) : null}
          </div>
          {amount != null ? (
            <span
              data-timeline-voice="hero"
              data-timeline-accent={amountTone}
              data-timeline-ink={amountTone ? undefined : 'primary'}
              className="shrink-0"
            >
              {SIGNED_EURO_FORMATTER.format(amount)}
            </span>
          ) : null}
        </div>
      </TimelineEnvelope>
    )
  }

  // Cross-case / cross-module human or AI activities projected by GET /timeline
  if (event.type === 'note') {
    const text = asText(event['contenu'])
    if (!text) return null
    return (
      <TimelineEnvelope surface="note">
        <TimelineSection className="py-2.5">
          <TimelineProse text={text} expandable />
        </TimelineSection>
      </TimelineEnvelope>
    )
  }

  if (event.type === 'tache.termine' || event.type === 'tache.ignore') {
    const title = asText(event['objet']) || 'Tâche'
    const due = asText(event['echeance_le'])
    const note = asText(event['resultat']) || asText(event['motif']) || asText(event['contenu'])
    return (
      <TimelineEnvelope surface="paper">
        <TimelineEnvelopeHead
          title={title}
          subtitle={due ? `Échéance ${formatIsoDate(due)}` : undefined}
          right={
            <TimelineStatusPill
              tone={event.type === 'tache.termine' ? 'emerald' : 'stone'}
              label={event.type === 'tache.termine' ? 'Réalisée' : 'Ignorée'}
              dot
            />
          }
        />
        {note ? (
          <TimelineSection divider>
            <TimelineProse text={note} expandable />
          </TimelineSection>
        ) : null}
      </TimelineEnvelope>
    )
  }

  if (event.type === 'dossier_impayes.action' || event.type === 'dossier_impayes.cloture') {
    const title = asText(event['action']) || 'Plan d’apurement'
    const commentaire = asText(event['commentaire'])
    return (
      <TimelineEnvelope surface="paper">
        <TimelineEnvelopeHead
          title={title}
          right={
            event.type === 'dossier_impayes.cloture' ? (
              <TimelineStatusPill tone="emerald" label="Clôturé" dot />
            ) : undefined
          }
        />
        {commentaire ? (
          <TimelineSection divider>
            <TimelineProse text={commentaire} expandable />
          </TimelineSection>
        ) : null}
      </TimelineEnvelope>
    )
  }

  if (event.type === 'attestation_assurance') {
    const title = asText(event['assureur']) || asText(event['objet']) || 'Attestation d’assurance'
    const debut = asText(event['couverture_debut_le'])
    const fin = asText(event['couverture_fin_le'])
    const statut = asText(event['statut'])
    const note = asText(event['contenu'])
    const period = [debut ? formatIsoDate(debut) : '', fin ? formatIsoDate(fin) : '']
      .filter(Boolean)
      .join(' → ')
    const pillTone: TimelineTone =
      statut === 'valide' ? 'emerald' : statut === 'rejete' ? 'crimson' : 'amber'
    const pillLabel =
      statut === 'valide' ? 'Validée' : statut === 'rejete' ? 'Rejetée' : 'À vérifier'

    return (
      <TimelineEnvelope surface="paper">
        <TimelineEnvelopeHead
          title={title}
          subtitle={period || undefined}
          right={statut ? <TimelineStatusPill tone={pillTone} label={pillLabel} dot /> : undefined}
        />
        {note ? (
          <TimelineSection divider>
            <TimelineProse text={note} expandable />
          </TimelineSection>
        ) : null}
      </TimelineEnvelope>
    )
  }

  if (event.type === 'message_sortant' || event.type === 'message_entrant') {
    const subject = asText(event['objet'])
    const body = asText(event['contenu'])
    const channel = asText(event['canal'])
    const statut = asText(event['statut'])
    const tone: TimelineTone =
      statut === 'lu' || statut === 'distribue'
        ? 'emerald'
        : statut === 'echoue' || statut === 'impossible'
          ? 'crimson'
          : statut === 'importe' || statut === 'hors_envoi'
            ? 'stone'
            : 'cobalt'

    return (
      <TimelineEnvelope surface="paper">
        {subject || statut ? (
          <TimelineEnvelopeHead
            title={subject || `Message ${channel ? `(${channel})` : ''}`}
            right={
              statut ? (
                <TimelineStatusPill tone={tone} label={formatCarlValue(statut)} dot />
              ) : undefined
            }
          />
        ) : null}
        {body ? (
          <TimelineSection divider={Boolean(subject || statut)}>
            <TimelineProse text={body} expandable />
          </TimelineSection>
        ) : null}
      </TimelineEnvelope>
    )
  }

  if (event.type === 'changement' && asText(event['objet']) === 'etiquettes') {
    return <TimelineChips values={asStringList(event['apres'])} />
  }

  const note = asText(event['contenu'])
  return note ? <TimelineProse text={note} expandable /> : null
}

export const ErpTimelineEvent = memo(function ErpTimelineEvent({
  event,
  provenance,
  showDay = true,
  newDay = false,
  workOrderMeta,
  dataTimelineId
}: {
  event: TimelineEvent
  provenance?: string
  showDay?: boolean
  newDay?: boolean
  workOrderMeta?: WorkOrderMeta
  dataTimelineId?: string
}) {
  const isErp = event.acteur === 'erp'
  const weight = weightForEvent(event)

  // Flat ERP milestones render on ONE crisp horizontal line without "Base de données"
  if (isErp && isFlatErpMilestone(event)) {
    return (
      <TimelineSwissRow
        dateTime={event.date}
        dateLabel={formatInspectorTimelineDateline(event.date)}
        weight="line"
        showDay={showDay}
        newDay={newDay}
        dataTimelineId={dataTimelineId}
      >
        <FlatErpEvent event={event} workOrderMeta={workOrderMeta} />
      </TimelineSwissRow>
    )
  }

  // Rich ERP objects (reclamation.creee, bon_travaux.emis w/ prestations, compte.*) stand directly as clean paper envelopes
  if (isErp) {
    return (
      <TimelineSwissRow
        dateTime={event.date}
        dateLabel={formatInspectorTimelineDateline(event.date)}
        weight={weight}
        showDay={showDay}
        newDay={newDay}
        dataTimelineId={dataTimelineId}
      >
        <RichErpBody event={event} />
      </TimelineSwissRow>
    )
  }

  // Cross-module human/AI activities keep their real actor header
  const actor: ParsedActivityAuthor = parseActivityAuthor(event.acteur)
  const verb = ACTIVITY_VERB_LABELS[event.type] ?? 'a publié une activité'

  return (
    <TimelineSwissRow
      dateTime={event.date}
      dateLabel={formatInspectorTimelineDateline(event.date)}
      weight={weight}
      showDay={showDay}
      newDay={newDay}
      dataTimelineId={dataTimelineId}
    >
      <TimelineActorHeader actor={actor} verb={verb} provenance={provenance} />
      <div className="mt-1.5">
        <RichErpBody event={event} />
      </div>
    </TimelineSwissRow>
  )
})
