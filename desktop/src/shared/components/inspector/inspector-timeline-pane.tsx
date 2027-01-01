import {
  type Activity,
  type InboundMessageActivity,
  loginFromEmail
} from '@pierre/shared/activities'
import { DESKTOP_AGENT_ACTOR } from '@pierre/shared/agent-identity'
import type { RelatedLease, TimelineAlert } from '@pierre/shared/timeline'
import { ChevronDown, ChevronRight, MessageSquareText } from 'lucide-react'
import { type Dispatch, type ReactNode, type RefObject, type SetStateAction, useState } from 'react'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { ActivityBoostControl } from '@/features/activity/components/activity-boost-control'
import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { ListSentinel } from '@/shared/components/list-sentinel'
import { SelectItems } from '@/shared/components/select-items'
import { ActivityTimelineEvent } from '@/shared/components/timeline/activity-timeline-event'
import { ErpTimelineEvent } from '@/shared/components/timeline/erp-timeline-event'
import {
  TimelineActorHeader,
  TimelineEnvelope,
  TimelineStatusPill,
  TimelineStream,
  TimelineSwissRow,
  type TimelineTone
} from '@/shared/components/timeline/timeline-envelope'
import { TimelineEventActions } from '@/shared/components/timeline/timeline-event-actions'
import { Button } from '@/shared/components/ui/button'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Spinner } from '@/shared/components/ui/spinner'
import { parseActionActivity } from '@/shared/lib/activities/action-activity'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import {
  groupTimelineEpisodes,
  indexWorkOrderMeta,
  type TimelineEpisode,
  type WorkOrderMeta
} from '@/shared/lib/timeline/group-timeline-episodes'
import {
  countTimelineDomains,
  filterInspectorTimeline,
  type InspectorTimelineEntry,
  type InspectorTimelineFilter,
  TIMELINE_DOMAIN_LABELS,
  TIMELINE_DOMAINS,
  toggleTimelineDomainFilter
} from '@/shared/lib/timeline/inspector-timeline'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'

const INITIAL_VISIBLE = 30

export const LEASE_STATUS_LABELS: Record<RelatedLease['statut'], string> = {
  actif: 'Actif',
  en_preavis: 'En préavis',
  occupant_sans_droit_ni_titre: 'Sans droit ni titre',
  a_venir: 'À venir',
  termine: 'Terminé'
}

const ALERT_META: Record<TimelineAlert['code'], readonly [string, boolean]> = {
  occupant_sans_droit_ni_titre: ['Occupant sans droit ni titre', true],
  assurance_expiree: ['Assurance habitation expirée', true],
  assurance_a_renouveler: ['Assurance à renouveler', false],
  integrite_menacee: ['Intégrité physique menacée', true],
  jalon_depasse: ['Jalon dépassé', false],
  commande_en_retard: ['Commande travaux en retard', false],
  tache_en_retard: ['Tâche en retard', false],
  communication_echouee: ['Envoi échoué non résolu', true],
  message_locataire_sans_reponse: ['Message locataire sans réponse', false],
  apl_non_percue_recemment: ['APL non perçue récemment', false],
  rejet_paiement_recent: ['Rejet de paiement récent', true],
  moratoire_bdf_proche_ou_echu: ['Moratoire BdF proche ou échu', false]
}

const OUTBOUND_PILLS: Partial<Record<string, readonly [TimelineTone, string]>> = {
  lu: ['emerald', 'Lu'],
  distribue: ['emerald', 'Livré'],
  echoue: ['crimson', 'Échoué'],
  impossible: ['crimson', 'Échoué']
}

export type TimelineRenderMeta = {
  showDay?: boolean
  newDay?: boolean
  weldedInbound?: InboundMessageActivity | null
  workOrderMeta?: WorkOrderMeta
}

type RenderEntryFn = (
  entry: InspectorTimelineEntry,
  index: number,
  meta?: TimelineRenderMeta
) => ReactNode

function TimelineRadarStrip({ alerts }: { alerts?: readonly TimelineAlert[] }) {
  if (!alerts?.length) return null
  const unique = new Map<TimelineAlert['code'], number>()
  for (const a of alerts) unique.set(a.code, (unique.get(a.code) ?? 0) + 1)
  const items = [...unique.entries()]
  const critical = items.some(([code]) => ALERT_META[code]?.[1])
  const extra = items.length - 3
  const summary = items
    .slice(0, 3)
    .map(([code, n]) => `${ALERT_META[code]?.[0] ?? code}${n > 1 ? ` (${n})` : ''}`)
    .join(' · ')
  return (
    <div
      data-timeline-radar={critical ? 'critical' : ''}
      role="status"
      className="mb-4 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 text-xs leading-4"
    >
      <span
        aria-hidden
        data-timeline-dot={critical ? 'crimson' : 'amber'}
        className="inline-block size-2 shrink-0 rounded-full"
      />
      <span className="font-semibold tracking-wide uppercase">À surveiller</span>
      <span aria-hidden className="opacity-40">
        ·
      </span>
      <span className="min-w-0 flex-1 font-medium">
        {summary}
        {extra > 0 ? ` · +${extra}` : ''}
      </span>
    </div>
  )
}

/** Les autres baux du même client. Rien s’il n’y en a pas. */
export function LeaseSelect(p: {
  activeLeaseId?: string | null
  relatedLeases?: readonly RelatedLease[]
  onSelectLease?: (leaseId: string) => void
}) {
  const others = (p.relatedLeases ?? []).filter((l) => l.id_bail !== p.activeLeaseId)
  if (!p.activeLeaseId || !others.length || !p.onSelectLease) return null
  const items = [
    { value: p.activeLeaseId, label: p.activeLeaseId },
    ...others.map((l) => ({
      value: l.id_bail,
      label: `${l.id_bail} · ${LEASE_STATUS_LABELS[l.statut]}`
    }))
  ]
  return (
    <div className="shrink-0">
      <Select
        items={items}
        value={p.activeLeaseId}
        onValueChange={(v) => v && p.onSelectLease?.(v)}
      >
        <SelectTrigger size="sm" aria-label="Changer de bail du client">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          <SelectItems items={items} />
        </SelectContent>
      </Select>
    </div>
  )
}

export function InspectorTimelineFilterBar(p: {
  entries: readonly InspectorTimelineEntry[]
  filter: InspectorTimelineFilter
  onFilterChange: Dispatch<SetStateAction<InspectorTimelineFilter>>
  caseLabel?: string
  activeLeaseId?: string | null
  relatedLeases?: readonly RelatedLease[]
  onSelectLease?: (leaseId: string) => void
}) {
  const counts = countTimelineDomains(p.entries)
  const visibleDomains = TIMELINE_DOMAINS.filter((d) => counts[d] > 0)
  const caseCount = p.entries.filter((e) => e.isCurrentCase).length
  const showCase =
    p.caseLabel && (!p.entries.length || caseCount !== p.entries.length || p.filter.mode === 'case')

  function chip(key: string, label: string, count: number, active: boolean, onClick: () => void) {
    return (
      <Button
        key={key}
        type="button"
        size="sm"
        variant={active ? 'secondary' : 'ghost'}
        className="shrink-0"
        aria-pressed={active}
        onClick={onClick}
      >
        <span>{label}</span>
        <span className="text-muted-foreground text-xs tabular-nums">{count}</span>
      </Button>
    )
  }

  return (
    <div
      data-inspector-timeline-filters=""
      className="flex min-w-0 items-center justify-between gap-2"
    >
      <div
        className="flex min-w-0 flex-1 scrollbar-none flex-nowrap items-center gap-1 overflow-x-auto"
        role="group"
        aria-label="Filtrer l’historique"
      >
        {chip('all', 'Tout', p.entries.length, p.filter.mode === 'all', () =>
          p.onFilterChange({ mode: 'all' })
        )}
        {showCase &&
          chip('case', p.caseLabel ?? '', caseCount, p.filter.mode === 'case', () =>
            p.onFilterChange({ mode: 'case' })
          )}
        {visibleDomains.length > 0 && (
          <span aria-hidden className="bg-border/60 mx-1 h-4 w-px shrink-0" />
        )}
        {visibleDomains.map((d) =>
          chip(
            d,
            TIMELINE_DOMAIN_LABELS[d],
            counts[d],
            p.filter.mode === 'domains' && p.filter.domains.has(d),
            () => p.onFilterChange((prev) => toggleTimelineDomainFilter(prev, d))
          )
        )}
      </div>
      <LeaseSelect
        activeLeaseId={p.activeLeaseId}
        relatedLeases={p.relatedLeases}
        onSelectLease={p.onSelectLease}
      />
    </div>
  )
}

function CollapsibleEpisode(p: {
  episode: Extract<TimelineEpisode, { kind: 'mutation_cluster' | 'thread_bundle' }>
  workOrderMetaByRef: ReadonlyMap<string, WorkOrderMeta>
  renderEntry: RenderEntryFn
}) {
  const ep = p.episode
  const isCluster = ep.kind === 'mutation_cluster'
  const [expanded, setExpanded] = useState(isCluster ? ep.defaultExpanded : !ep.defaultCollapsed)

  if (expanded) {
    return (
      <div className="flex min-w-0 flex-col">
        {!isCluster && ep.defaultCollapsed && (
          <div data-timeline-row="" className="pb-1">
            <span aria-hidden />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-expanded={true}
                onClick={() => setExpanded(false)}
              >
                <ChevronDown data-icon="inline-start" aria-hidden />
                Replier le fil
              </Button>
            </div>
          </div>
        )}
        {ep.entries.map((entry, idx) =>
          p.renderEntry(entry, idx, {
            showDay: idx === 0 && ep.showDay,
            newDay: idx === 0 && ep.newDay,
            workOrderMeta: entry.ref ? p.workOrderMetaByRef.get(entry.ref) : undefined
          })
        )}
      </div>
    )
  }

  const latest = ep.entries[0]
  if (!latest) return null
  const pill =
    latest.kind !== 'activity'
      ? null
      : latest.row.type === 'message_entrant'
        ? (['cobalt', 'Réponse reçue'] as const)
        : latest.row.type === 'message_sortant'
          ? (OUTBOUND_PILLS[latest.row.status] ?? (['cobalt', 'En cours'] as const))
          : null
  const subject =
    latest.kind === 'activity'
      ? (latest.row.subject ?? 'Fil d’échange')
      : latest.kind === 'timeline' && typeof latest.event['objet'] === 'string'
        ? latest.event['objet']
        : 'Fil d’échange'

  return (
    <TimelineSwissRow
      dateTime={ep.date}
      weight={isCluster ? 'line' : 'envelope'}
      showDay={ep.showDay}
      newDay={ep.newDay}
    >
      {isCluster ? (
        <TimelineActorHeader
          actor={parseActivityAuthor(ep.actor)}
          verb={`· ${ep.entries.length} ajustements de suivi`}
          right={
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-expanded={false}
              onClick={() => setExpanded(true)}
            >
              <ChevronRight data-icon="inline-start" aria-hidden />
              Détails
            </Button>
          }
        />
      ) : (
        <TimelineEnvelope surface="paper">
          <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <MessageSquareText className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
              <span
                data-timeline-voice="data"
                data-timeline-ink="primary"
                className="truncate font-medium"
              >
                {subject}
              </span>
              <span data-timeline-ink="whisper" className="shrink-0 text-xs leading-4 tabular-nums">
                {`${ep.entries.length} échanges`}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {pill && <TimelineStatusPill tone={pill[0]} label={pill[1]} dot />}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Déplier le fil d’échange"
                aria-expanded={false}
                onClick={() => setExpanded(true)}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        </TimelineEnvelope>
      )}
    </TimelineSwissRow>
  )
}

export function InspectorTimelineList({
  scrollRootRef,
  ...p
}: {
  entries: readonly InspectorTimelineEntry[]
  filter: InspectorTimelineFilter
  scrollRootRef: RefObject<HTMLDivElement | null>
  highlightActivityId?: number
  agentBusy?: boolean
  alerts?: readonly TimelineAlert[]
  renderEntry: RenderEntryFn
}) {
  const agent = useAgentIdentity()
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE)
  const workOrderMetaByRef = indexWorkOrderMeta(p.entries)
  const filtered = filterInspectorTimeline(p.entries, p.filter)
  const hiIdx =
    p.highlightActivityId == null
      ? -1
      : filtered.findIndex((e) => e.kind === 'activity' && e.row.id === p.highlightActivityId)
  const visible = filtered.slice(0, Math.min(filtered.length, Math.max(visibleCount, hiIdx + 1)))
  const episodes = groupTimelineEpisodes(visible, {
    highlightActivityId: p.highlightActivityId
  })

  return (
    <>
      <TimelineRadarStrip alerts={p.alerts} />
      {p.agentBusy && (
        <div
          role="status"
          aria-live="polite"
          className="text-muted-foreground mb-3 flex items-center gap-2 text-xs leading-4"
        >
          <Spinner />
          <span>{`${agent.name} rédige une réponse…`}</span>
        </div>
      )}
      {filtered.length === 0 ? (
        p.entries.length > 0 && (
          <p className="text-muted-foreground py-6 text-center text-xs leading-4">
            Aucun événement pour ce filtre.
          </p>
        )
      ) : (
        <>
          <TimelineStream>
            {episodes.map((ep, index) => {
              if (ep.kind === 'mutation_cluster' || ep.kind === 'thread_bundle') {
                return (
                  <CollapsibleEpisode
                    key={ep.id}
                    episode={ep}
                    workOrderMetaByRef={workOrderMetaByRef}
                    renderEntry={p.renderEntry}
                  />
                )
              }
              const day = { showDay: ep.showDay, newDay: ep.newDay }
              if (ep.kind === 'attestation_bundle') {
                const inbound =
                  ep.inbound.kind === 'activity' && ep.inbound.row.type === 'message_entrant'
                    ? ep.inbound.row
                    : null
                const weld =
                  ep.attestation.kind === 'activity' &&
                  ep.attestation.row.type === 'attestation_assurance' &&
                  inbound != null
                return (
                  <div key={ep.id} className="contents">
                    {p.renderEntry(ep.attestation, index, {
                      ...day,
                      ...(weld ? { weldedInbound: inbound } : {})
                    })}
                    {!weld &&
                      p.renderEntry(ep.inbound, index + 1, {
                        showDay: false,
                        newDay: false
                      })}
                  </div>
                )
              }
              return (
                <div key={ep.id} className="contents">
                  {p.renderEntry(ep.entry, index, {
                    ...day,
                    workOrderMeta: ep.entry.ref ? workOrderMetaByRef.get(ep.entry.ref) : undefined
                  })}
                </div>
              )
            })}
          </TimelineStream>
          <ListSentinel
            enabled={visible.length < filtered.length}
            rootRef={scrollRootRef}
            onVisible={() =>
              setVisibleCount((c) =>
                Math.min(filtered.length, Math.max(c, visible.length) + INITIAL_VISIBLE)
              )
            }
          />
        </>
      )}
    </>
  )
}

export function InspectorTimelineEntryItem(p: {
  entry: InspectorTimelineEntry
  index?: number
  userLogin: string
  highlightActivityId?: number
  savingAction?: boolean
  showDay?: boolean
  newDay?: boolean
  weldedInbound?: InboundMessageActivity | null
  workOrderMeta?: WorkOrderMeta
  onBoost: (activityId: number, emoji: ActivityBoostEmoji | null) => void | Promise<unknown>
  onReply: (row: Activity) => void
  onEditNote: (row: Activity) => void
  onDeleteActivity: (activityId: number) => void
  onReportAiNote: (activityId: number, reason?: string) => Promise<boolean>
  onReopenAction: (activityId: number, assignee: string, dueOn: string) => void
  onEditCaseFile?: (row: Activity) => void
  onOpenDocument?: (pieceId: string) => void
  allowReplyToPlan?: boolean
  allowDeleteTodo?: boolean
}) {
  const day = { showDay: p.showDay ?? true, newDay: p.newDay ?? false }
  if (p.entry.kind === 'timeline') {
    return (
      <ErpTimelineEvent
        event={p.entry.event}
        provenance={p.entry.provenance}
        {...day}
        workOrderMeta={p.workOrderMeta}
        dataTimelineId={p.entry.id}
      />
    )
  }
  if (p.entry.kind !== 'activity') return null

  const row = p.entry.row
  const actor = parseActivityAuthor(row.author)
  const login = loginFromEmail(p.userLogin)
  const persisted = row.id > 0
  const isNote = row.type === 'note'
  const canReply = isNote || (Boolean(p.allowReplyToPlan) && row.type === 'dossier_impayes')
  const isAuthor = isNote && persisted && loginFromEmail(actor.id) === login
  const canReport =
    isNote && persisted && row.author === DESKTOP_AGENT_ACTOR && row.status !== 'signale'
  const isTodoCreator =
    Boolean(p.allowDeleteTodo) &&
    login !== '' &&
    parseActionActivity(row)?.createdBy === `@${login}`

  return (
    <ActivityTimelineEvent
      row={row}
      actor={actor}
      currentUserLogin={p.userLogin}
      dateTime={p.entry.date}
      dateLabel={p.entry.date ? formatInspectorTimelineDateline(p.entry.date) : '—'}
      dossier={p.entry.provenance ? { moduleLabel: p.entry.provenance } : undefined}
      {...day}
      highlight={
        p.highlightActivityId != null &&
        (p.highlightActivityId === row.id || p.highlightActivityId === p.weldedInbound?.id)
      }
      weldedInbound={p.weldedInbound ?? null}
      className={(isNote && canReply) || isTodoCreator ? 'group/note' : undefined}
      dataTimelineId={p.entry.id}
      dataActivityId={persisted ? row.id : undefined}
      expandable
      onEditCaseFile={p.onEditCaseFile}
      onOpenDocument={p.onOpenDocument}
      savingAction={p.savingAction}
      onReopenAction={p.onReopenAction}
      currentActionEvent={row.type === 'tache'}
    >
      {persisted && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <ActivityBoostControl
            activity={row}
            currentUser={p.userLogin}
            onBoost={(emoji) => void p.onBoost(row.id, emoji)}
          />
          {canReply ? (
            <TimelineEventActions
              className="mt-0"
              onStartReply={() => p.onReply(row)}
              onEdit={isAuthor ? () => p.onEditNote(row) : undefined}
              onDelete={isAuthor ? () => p.onDeleteActivity(row.id) : undefined}
              onReport={canReport ? (reason) => p.onReportAiNote(row.id, reason) : undefined}
            />
          ) : isTodoCreator ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="w-fit"
              onClick={() => p.onDeleteActivity(row.id)}
            >
              Supprimer la tâche
            </Button>
          ) : null}
        </div>
      )}
    </ActivityTimelineEvent>
  )
}

export function InspectorDeleteActivityDialog(p: {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      open={p.open}
      title="Supprimer définitivement"
      description="Cette action est irréversible. Tout le fil disparaîtra de l’historique."
      confirmLabel="Supprimer"
      confirmVariant="destructive"
      onCancel={p.onCancel}
      onConfirm={p.onConfirm}
    />
  )
}
