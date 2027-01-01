import type { OutboundStatus } from '@pierre/shared/activities'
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
  extractCarlWorkPills,
  formatCarlValue,
  readCarlFieldValues
} from '@/shared/lib/carl-format'
import { formatEuro, formatFrenchDate, formatSignedEuro } from '@/shared/lib/format-fr'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import type { WorkOrderMeta } from '@/shared/lib/timeline/group-timeline-episodes'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'
import { OUTBOUND_STATUS_META } from '@/shared/lib/timeline/timeline-communication'
import { resolveTicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'

import { TimelineChips } from './timeline-bodies'
import {
  TimelineActorHeader,
  TimelineEnvelope,
  TimelineInk,
  TimelinePaperCard,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill,
  TimelineSwissRow,
  type TimelineTone,
  TimelineVerdictBanner,
  type TimelineWeight
} from './timeline-envelope'

const LEASE_EVENTS: Record<string, readonly [string, TimelineTone?, string?]> = {
  'bail.signe': ['Bail signé', 'emerald', 'Signé'],
  'bail.debut': ['Prise d’effet du bail', 'emerald', 'Actif'],
  'bail.etat_des_lieux_entree': ['État des lieux entrant'],
  'bail.conge_recu': ['Congé reçu', 'amber', 'Préavis'],
  'bail.pre_etat_des_lieux_sortie': ['Pré-état des lieux sortant'],
  'bail.etat_des_lieux_sortie': ['État des lieux sortant'],
  'bail.fin_juridique': ['Fin de bail', 'stone', 'Terminé'],
  'bail.liberation_physique': ['Libération physique', 'stone', 'Libéré']
}

const LEASE_REASONS: Record<string, string> = {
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

const LEDGER_LABELS: Record<string, string> = {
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

const APP_LABELS: Record<string, string> = {
  'candidature.proposition_emise': 'Proposition émise au candidat',
  'candidature.visite_realisee': 'Visite du logement réalisée',
  'candidature.acceptee_candidat': 'Offre acceptée par le candidat',
  'candidature.refusee_candidat': 'Offre refusée par le candidat',
  'candidature.inscrite_caleol': 'Candidature inscrite en CALEOL',
  'candidature.decision_caleol': 'Décision CALEOL'
}

const WO_LABELS: Record<string, string> = {
  'commande.emise': 'Bon de commande émis',
  'commande.demarree': 'Travaux démarrés',
  'commande.terminee': 'Bon de commande terminé',
  'commande.soldee': 'Bon de commande soldé'
}

const VERBS: Record<string, string> = {
  note: 'a laissé une note',
  'tache.termine': 'a terminé une tâche',
  'tache.ignore': 'a ignoré une tâche',
  message_sortant: 'a envoyé un message',
  message_entrant: 'a répondu',
  changement: 'a modifié le dossier',
  'dossier_impayes.action': 'a consigné une action du plan',
  'dossier_impayes.cloture': 'a clôturé le plan d’apurement',
  collecte: 'a soumis un formulaire',
  campagne: 'a lancé une campagne',
  automatisation: 'a publié un rapport',
  attestation_assurance: 'a enregistré une décision d’assurance'
}

const CARL_FIELDS: ReadonlyArray<readonly [CarlField, boolean]> = [
  ['domaine', false],
  ['motif', false],
  ['metiers', false],
  ['ouvrages', false],
  ['lieux', false],
  ['espaces', false],
  ['imputations', false],
  ['signaux', false],
  ['integrite', true],
  ['ton', true]
]

function txt(v: unknown) {
  return typeof v === 'string'
    ? v.trim()
    : typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : ''
}
function num(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
function list(v: unknown) {
  return Array.isArray(v) ? v.map(txt).filter(Boolean) : []
}
function humanize(raw: string, map?: Readonly<Record<string, string>>) {
  const t = raw.trim()
  return !t ? '' : (map?.[t.toLowerCase()] ?? (t.includes('_') ? formatCarlValue(t) : t))
}
function isFlat(e: TimelineEvent) {
  return (
    e.type.startsWith('bail.') ||
    e.type.startsWith('candidature.') ||
    e.type === 'reclamation.cloturee' ||
    e.type === 'commande.demarree' ||
    e.type === 'commande.terminee' ||
    e.type === 'commande.soldee' ||
    (e.type === 'commande.emise' && extractCarlWorkPills(e).length === 0)
  )
}

function PillTooltip(p: { tooltip: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="inline-flex max-w-full min-w-0">{p.children}</span>}
      />
      <TooltipContent>{p.tooltip}</TooltipContent>
    </Tooltip>
  )
}

function flatSpec(
  e: TimelineEvent,
  wo?: WorkOrderMeta
): {
  icon: LucideIcon
  label: string
  code?: string
  meta?: string
  right?: ReactNode
} {
  if (e.type.startsWith('bail.')) {
    const hit = LEASE_EVENTS[e.type]
    return {
      icon: KeyRound,
      label: hit?.[0] ?? formatCarlValue(e.type.slice(5)),
      code: txt(e['id_lot_principal']) || undefined,
      meta: humanize(txt(e['motif_fin_bail']), LEASE_REASONS) || undefined,
      right: hit?.[1] && hit[2] ? <TimelineStatusPill tone={hit[1]} label={hit[2]} /> : undefined
    }
  }
  if (e.type.startsWith('candidature.')) {
    const dec = txt(e['decision_caleol'])
    const tone: TimelineTone = /attrib|accept/i.test(dec)
      ? 'emerald'
      : /refus|rejet/i.test(dec)
        ? 'stone'
        : 'cobalt'
    const rang = num(e['rang_caleol'])
    const meta = [
      humanize(txt(e['contingent_reservataire'])),
      rang != null ? `Rang ${rang}` : '',
      list(e['motifs_refus_candidat'])
        .map((m) => humanize(m))
        .join(', ')
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      icon: UserCheck,
      label: APP_LABELS[e.type] ?? formatCarlValue(e.type),
      code: txt(e['id_lot']) || undefined,
      meta: meta || undefined,
      right: dec ? <TimelineStatusPill tone={tone} label={humanize(dec)} /> : undefined
    }
  }
  if (e.type === 'reclamation.cloturee') {
    return {
      icon: CheckCircle2,
      label: 'Réclamation clôturée',
      code: e.ref || undefined,
      right: <TimelineStatusPill tone="stone" label="Clôturée" />
    }
  }
  const trades = (wo?.metiers ?? []).map(formatCarlValue).filter(Boolean).join(', ')
  const prest = txt(e['nom_prestataire']) || wo?.prestataire || ''
  const ctx = humanize(txt(e['contexte_intervention']) || wo?.contexte || '')
  const amount = num(e['montant_facture_ht_en_euros']) ?? num(e['montant_engage_ht_en_euros'])
  return {
    icon: Wrench,
    label: WO_LABELS[e.type] ?? 'Bon de commande',
    code: e.ref || undefined,
    meta: [trades, prest, !trades ? ctx : ''].filter(Boolean).join(' · ') || undefined,
    right:
      amount != null ? (
        <TimelineInk
          voice="data"
          ink="primary"
          className="font-semibold tabular-nums"
        >{`${formatEuro(amount, true)} HT`}</TimelineInk>
      ) : undefined
  }
}

function FlatErpEvent({
  event,
  workOrderMeta
}: {
  event: TimelineEvent
  workOrderMeta?: WorkOrderMeta
}) {
  const { icon: Icon, label, code, meta, right } = flatSpec(event, workOrderMeta)
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 py-0.5">
      <div className="flex min-w-0 flex-1 items-baseline gap-2 truncate">
        <Icon
          data-timeline-ink="whisper"
          className="relative top-0.5 size-3.5 shrink-0"
          aria-hidden
        />
        <TimelineInk voice="data" ink="primary" className="shrink-0 font-medium">
          {label}
        </TimelineInk>
        {code && (
          <TimelineInk voice="code" ink="whisper" className="shrink-0">
            {code}
          </TimelineInk>
        )}
        {meta && (
          <TimelineInk ink="meta" className="min-w-0 truncate text-xs leading-4">
            {meta}
          </TimelineInk>
        )}
      </div>
      {right && <div className="flex shrink-0 items-center gap-1.5">{right}</div>}
    </div>
  )
}

function projectedCard(e: TimelineEvent): {
  title: string
  subtitle?: string
  code?: string | null
  right?: ReactNode
  body?: string | null
  showHead?: boolean
} | null {
  if (e.type.startsWith('compte.')) {
    const amount = num(e['variation_dette_ttc_en_euros'])
    const label = LEDGER_LABELS[e.type] ?? 'Écriture comptable'
    const mois = txt(e['mois_concerne'])
    const tone: TimelineTone | undefined =
      amount == null ? undefined : amount > 0 ? 'crimson' : amount < 0 ? 'emerald' : undefined
    return {
      title: mois ? `${label} · ${mois}` : label,
      code: txt(e['id_commande']) || null,
      subtitle: txt(e['libelle_ecriture']) || undefined,
      right:
        amount != null ? (
          <TimelineInk
            voice="hero"
            accent={tone}
            ink={tone ? undefined : 'primary'}
            className="shrink-0"
          >
            {formatSignedEuro(amount, true)}
          </TimelineInk>
        ) : undefined
    }
  }
  if (e.type === 'tache.termine' || e.type === 'tache.ignore') {
    const due = txt(e['echeance_le'])
    const done = e.type === 'tache.termine'
    return {
      title: txt(e['objet']) || 'Tâche',
      subtitle: due ? `Échéance ${formatFrenchDate(due)}` : undefined,
      right: (
        <TimelineStatusPill
          tone={done ? 'emerald' : 'stone'}
          label={done ? 'Réalisée' : 'Ignorée'}
          dot
        />
      ),
      body: txt(e['resultat']) || txt(e['motif']) || txt(e['contenu']) || null
    }
  }
  if (e.type === 'dossier_impayes.action' || e.type === 'dossier_impayes.cloture') {
    return {
      title: txt(e['action']) || 'Plan d’apurement',
      right:
        e.type === 'dossier_impayes.cloture' ? (
          <TimelineStatusPill tone="emerald" label="Clôturé" dot />
        ) : undefined,
      body: txt(e['commentaire']) || null
    }
  }
  if (e.type === 'attestation_assurance') {
    const st = txt(e['statut'])
    const pill: readonly [TimelineTone, string] =
      st === 'valide'
        ? ['emerald', 'Validée']
        : st === 'rejete'
          ? ['crimson', 'Rejetée']
          : ['amber', 'À vérifier']
    return {
      title: txt(e['assureur']) || txt(e['objet']) || 'Attestation d’assurance',
      subtitle:
        [txt(e['couverture_debut_le']), txt(e['couverture_fin_le'])]
          .filter(Boolean)
          .map(formatFrenchDate)
          .join(' → ') || undefined,
      right: st ? <TimelineStatusPill tone={pill[0]} label={pill[1]} dot /> : undefined,
      body: txt(e['contenu']) || null
    }
  }
  if (e.type === 'message_sortant' || e.type === 'message_entrant') {
    const subject = txt(e['objet'])
    const channel = txt(e['canal'])
    const st = txt(e['statut'])
    const tone: TimelineTone = OUTBOUND_STATUS_META[st as OutboundStatus]?.[2] ?? 'cobalt'
    return {
      showHead: Boolean(subject || st),
      title: subject || `Message ${channel ? `(${channel})` : ''}`,
      right: st ? <TimelineStatusPill tone={tone} label={formatCarlValue(st)} dot /> : undefined,
      body: txt(e['contenu']) || null
    }
  }
  return null
}

function RichErpBody({ event: e }: { event: TimelineEvent }) {
  const table = useResolvedUiSettings().tickets?.table

  if (e.type === 'reclamation.creee') {
    const pills = CARL_FIELDS.flatMap(([field, alertOnly]) =>
      readCarlFieldValues(e, field)
        .filter((raw) => !alertOnly || Boolean(carlBadgeTone(field, raw)))
        .map((raw) => ({ field, raw }))
    )
    const integrite = txt(e['integrite']).toLowerCase()
    const bannerLabel =
      integrite === 'atteinte'
        ? 'Intégrité physique atteinte'
        : integrite === 'menacee'
          ? 'Intégrité physique menacée'
          : null
    return (
      <TimelinePaperCard
        banner={bannerLabel ? <TimelineVerdictBanner tone="crimson" label={bannerLabel} /> : null}
        title="Réclamation reçue"
        code={e.ref || null}
        subtitle={
          [humanize(txt(e['canal_entree'])), txt(e['service_en_charge_hierarchie'])]
            .filter(Boolean)
            .join(' · ') || undefined
        }
        extra={
          pills.length > 0 ? (
            <TimelineSection divider className="flex flex-wrap items-center gap-1.5 py-2.5">
              {pills.map(({ field, raw }) => {
                const formatted = formatCarlValue(raw)
                const Icon = carlFieldIcon(field, raw)
                const display = resolveTicketValueDisplay(
                  field,
                  raw,
                  table?.columnValues,
                  table?.columnValueBadge
                )
                return (
                  <PillTooltip
                    key={`${field}:${raw}`}
                    tooltip={`${CARL_FIELD_LABELS[field]} : ${formatted}`}
                  >
                    {display.badgeStyle ? (
                      <TableCellValue
                        display={{ ...display, text: formatted }}
                        icon={<Icon data-icon="inline-start" aria-hidden />}
                        className="max-w-full"
                      />
                    ) : (
                      <Badge
                        variant={carlBadgeTone(field, raw) ?? 'secondary'}
                        className="max-w-full"
                      >
                        <Icon data-icon="inline-start" aria-hidden />
                        <span className="truncate">{formatted}</span>
                      </Badge>
                    )}
                  </PillTooltip>
                )
              })}
            </TimelineSection>
          ) : null
        }
        body={txt(e['message_initial']) || null}
      />
    )
  }

  if (e.type === 'commande.emise') {
    const amount = num(e['montant_facture_ht_en_euros']) ?? num(e['montant_engage_ht_en_euros'])
    return (
      <TimelinePaperCard
        title="Bon de commande émis"
        code={e.ref || null}
        subtitle={
          [txt(e['nom_prestataire']), humanize(txt(e['contexte_intervention']))]
            .filter(Boolean)
            .join(' · ') || undefined
        }
        right={
          amount != null ? (
            <TimelineInk voice="hero" ink="primary">{`${formatEuro(amount, true)} HT`}</TimelineInk>
          ) : undefined
        }
        extra={
          <TimelineSection divider className="flex flex-wrap items-center gap-1.5 py-2.5">
            {extractCarlWorkPills(e).map(({ key, icon: Icon, tone, label, tooltip }) => (
              <PillTooltip key={key} tooltip={tooltip}>
                <Badge
                  variant={tone ? undefined : 'secondary'}
                  data-pill-tone={tone ?? undefined}
                  className="max-w-full"
                >
                  <Icon data-icon="inline-start" aria-hidden />
                  <span className="truncate">{label}</span>
                </Badge>
              </PillTooltip>
            ))}
          </TimelineSection>
        }
      />
    )
  }

  const card = projectedCard(e)
  if (card) return <TimelinePaperCard {...card} />
  if (e.type === 'note') {
    const text = txt(e['contenu'])
    return text ? (
      <TimelineEnvelope surface="note">
        <TimelineSection className="py-2.5">
          <TimelineProse text={text} expandable />
        </TimelineSection>
      </TimelineEnvelope>
    ) : null
  }
  if (e.type === 'changement' && txt(e['objet']) === 'etiquettes')
    return <TimelineChips values={list(e['apres'])} />
  const note = txt(e['contenu'])
  return note ? <TimelineProse text={note} expandable /> : null
}

export const ErpTimelineEvent = memo(function ErpTimelineEventInner(p: {
  event: TimelineEvent
  provenance?: string
  showDay?: boolean
  newDay?: boolean
  workOrderMeta?: WorkOrderMeta
  dataTimelineId?: string
}) {
  const isErp = p.event.acteur === 'erp'
  const flat = isErp && isFlat(p.event)
  const weight: TimelineWeight =
    flat || p.event.type === 'changement' ? 'line' : p.event.type === 'note' ? 'voice' : 'envelope'
  return (
    <TimelineSwissRow
      dateTime={p.event.date}
      dateLabel={formatInspectorTimelineDateline(p.event.date)}
      weight={weight}
      showDay={p.showDay}
      newDay={p.newDay}
      dataTimelineId={p.dataTimelineId}
    >
      {flat ? (
        <FlatErpEvent event={p.event} workOrderMeta={p.workOrderMeta} />
      ) : isErp ? (
        <RichErpBody event={p.event} />
      ) : (
        <>
          <TimelineActorHeader
            actor={parseActivityAuthor(p.event.acteur)}
            verb={VERBS[p.event.type] ?? 'a publié une activité'}
            provenance={p.provenance}
          />
          <div className="mt-1.5">
            <RichErpBody event={p.event} />
          </div>
        </>
      )}
    </TimelineSwissRow>
  )
})
