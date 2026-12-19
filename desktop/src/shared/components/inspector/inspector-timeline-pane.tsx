import { DESKTOP_AGENT_ACTOR } from '@pierre/shared/agent-identity'
import type { RelatedLease, TimelineAlert } from '@pierre/shared/timeline'
import { ChevronDown, ChevronRight, MessageSquareText } from 'lucide-react'
import {
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { ActivityBoostControl } from '@/features/activity/components/activity-boost-control'
import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/shared/components/ui/select'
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
import {
  type Activity,
  type InboundMessageActivity,
  loginFromEmail
} from '@/shared/types/activities'

const INITIAL_VISIBLE = 30

const LEASE_STATUS_LABELS: Record<RelatedLease['statut'], string> = {
  actif: 'Actif',
  en_preavis: 'En préavis',
  occupant_sans_droit_ni_titre: 'Sans droit ni titre',
  a_venir: 'À venir',
  termine: 'Terminé'
}

const ALERT_META: Record<TimelineAlert['code'], { label: string; critical: boolean }> = {
  occupant_sans_droit_ni_titre: { label: 'Occupant sans droit ni titre', critical: true },
  assurance_expiree: { label: 'Assurance habitation expirée', critical: true },
  assurance_a_renouveler: { label: 'Assurance à renouveler', critical: false },
  integrite_physique_menacee: { label: 'Intégrité physique menacée', critical: true },
  jalon_depasse: { label: 'Jalon dépassé', critical: false },
  bon_travaux_en_retard: { label: 'Bon de travaux en retard', critical: false },
  tache_en_retard: { label: 'Tâche en retard', critical: false },
  communication_echouee: { label: 'Envoi échoué non résolu', critical: true },
  message_locataire_sans_reponse: { label: 'Message locataire sans réponse', critical: false },
  apl_non_percue_recemment: { label: 'APL non perçue récemment', critical: false },
  rejet_paiement_recent: { label: 'Rejet de paiement récent', critical: true },
  moratoire_bdf_proche_ou_echu: { label: 'Moratoire BdF proche ou échu', critical: false }
}

function TimelineRadarStrip({ alerts }: { alerts?: readonly TimelineAlert[] }) {
  if (!alerts || alerts.length === 0) return null
  const unique = new Map<TimelineAlert['code'], number>()
  for (const alert of alerts) {
    unique.set(alert.code, (unique.get(alert.code) ?? 0) + 1)
  }
  const items = [...unique.entries()]
  const hasCritical = items.some(([code]) => ALERT_META[code]?.critical)
  const visible = items.slice(0, 3)
  const extra = items.length - visible.length

  return (
    <div
      data-timeline-radar={hasCritical ? 'critical' : ''}
      role="status"
      className="mb-4 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 text-xs leading-4"
    >
      <span
        aria-hidden
        data-timeline-dot={hasCritical ? 'crimson' : 'amber'}
        className="inline-block size-2 shrink-0 rounded-full"
      />
      <span className="font-semibold tracking-wide uppercase">À surveiller</span>
      <span aria-hidden className="opacity-40">
        ·
      </span>
      <span className="min-w-0 flex-1 font-medium">
        {visible
          .map(([code, count]) => {
            const label = ALERT_META[code]?.label ?? code
            return count > 1 ? `${label} (${count})` : label
          })
          .join(' · ')}
        {extra > 0 ? ` · +${extra}` : ''}
      </span>
    </div>
  )
}

export function InspectorTimelineFilterBar({
  entries,
  filter,
  onFilterChange,
  caseLabel,
  activeLeaseId,
  relatedLeases,
  onSelectLease
}: {
  entries: readonly InspectorTimelineEntry[]
  filter: InspectorTimelineFilter
  onFilterChange: Dispatch<SetStateAction<InspectorTimelineFilter>>
  caseLabel: string
  activeLeaseId?: string | null
  relatedLeases?: readonly RelatedLease[]
  onSelectLease?: (leaseId: string) => void
}) {
  const counts = useMemo(() => countTimelineDomains(entries), [entries])
  const visibleDomains = useMemo(
    () => TIMELINE_DOMAINS.filter((domain) => counts[domain] > 0),
    [counts]
  )
  const caseCount = useMemo(() => entries.filter((entry) => entry.isCurrentCase).length, [entries])
  const showCaseFilter =
    entries.length === 0 || caseCount !== entries.length || filter.mode === 'case'

  const leaseOptions = useMemo(() => {
    if (!activeLeaseId || !relatedLeases || relatedLeases.length === 0) return []
    const all: Array<{ id: string; label: string }> = [{ id: activeLeaseId, label: activeLeaseId }]
    for (const lease of relatedLeases) {
      if (lease.id_bail === activeLeaseId) continue
      all.push({
        id: lease.id_bail,
        label: `${lease.id_bail} · ${LEASE_STATUS_LABELS[lease.statut]}`
      })
    }
    return all
  }, [activeLeaseId, relatedLeases])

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
        <Button
          type="button"
          size="sm"
          variant={filter.mode === 'all' ? 'secondary' : 'ghost'}
          className="shrink-0"
          aria-pressed={filter.mode === 'all'}
          onClick={() => onFilterChange({ mode: 'all' })}
        >
          <span>Tout</span>
          <span className="text-muted-foreground text-xs tabular-nums">{entries.length}</span>
        </Button>

        {showCaseFilter ? (
          <Button
            type="button"
            size="sm"
            variant={filter.mode === 'case' ? 'secondary' : 'ghost'}
            className="shrink-0"
            aria-pressed={filter.mode === 'case'}
            onClick={() => onFilterChange({ mode: 'case' })}
          >
            <span>{caseLabel}</span>
            <span className="text-muted-foreground text-xs tabular-nums">{caseCount}</span>
          </Button>
        ) : null}

        {visibleDomains.length > 0 ? (
          <span aria-hidden className="bg-border/60 mx-1 h-4 w-px shrink-0" />
        ) : null}

        {visibleDomains.map((domain) => {
          const active = filter.mode === 'domains' && filter.domains.has(domain)
          return (
            <Button
              key={domain}
              type="button"
              size="sm"
              variant={active ? 'secondary' : 'ghost'}
              className="shrink-0"
              aria-pressed={active}
              onClick={() => onFilterChange((prev) => toggleTimelineDomainFilter(prev, domain))}
            >
              <span>{TIMELINE_DOMAIN_LABELS[domain]}</span>
              <span className="text-muted-foreground text-xs tabular-nums">{counts[domain]}</span>
            </Button>
          )
        })}
      </div>

      {leaseOptions.length > 1 && activeLeaseId && onSelectLease ? (
        <div className="shrink-0">
          <Select
            value={activeLeaseId}
            onValueChange={(value) => {
              if (value) onSelectLease(value)
            }}
          >
            <SelectTrigger size="sm" aria-label="Changer de bail du client">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectGroup>
                {leaseOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </div>
  )
}

export type TimelineRenderMeta = {
  showDay?: boolean
  newDay?: boolean
  weldedInbound?: InboundMessageActivity | null
  workOrderMeta?: WorkOrderMeta
}

function MutationClusterRow({
  episode,
  workOrderMetaByRef,
  renderEntry
}: {
  episode: Extract<TimelineEpisode, { kind: 'mutation_cluster' }>
  workOrderMetaByRef: ReadonlyMap<string, WorkOrderMeta>
  renderEntry: (
    entry: InspectorTimelineEntry,
    index: number,
    meta?: TimelineRenderMeta
  ) => ReactNode
}) {
  const [expanded, setExpanded] = useState(episode.defaultExpanded)
  const actor = parseActivityAuthor(episode.actor)

  if (expanded) {
    return (
      <div className="flex min-w-0 flex-col">
        {episode.entries.map((entry, idx) =>
          renderEntry(entry, idx, {
            showDay: idx === 0 ? episode.showDay : false,
            newDay: idx === 0 ? episode.newDay : false,
            workOrderMeta: entry.ref ? workOrderMetaByRef.get(entry.ref) : undefined
          })
        )}
      </div>
    )
  }

  return (
    <TimelineSwissRow
      dateTime={episode.date}
      weight="line"
      showDay={episode.showDay}
      newDay={episode.newDay}
    >
      <TimelineActorHeader
        actor={actor}
        verb={`· ${episode.entries.length} ajustements de suivi`}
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
    </TimelineSwissRow>
  )
}

function threadSummaryPill(
  entry: InspectorTimelineEntry
): { tone: TimelineTone; label: string } | null {
  if (entry.kind === 'activity') {
    if (entry.row.type === 'message_entrant') return { tone: 'cobalt', label: 'Réponse reçue' }
    if (entry.row.type === 'message_sortant') {
      if (entry.row.status === 'lu') return { tone: 'emerald', label: 'Lu' }
      if (entry.row.status === 'distribue') return { tone: 'emerald', label: 'Livré' }
      if (entry.row.status === 'echoue' || entry.row.status === 'impossible') {
        return { tone: 'crimson', label: 'Échoué' }
      }
      return { tone: 'cobalt', label: 'En cours' }
    }
  }
  return null
}

function ThreadBundleRow({
  episode,
  workOrderMetaByRef,
  renderEntry
}: {
  episode: Extract<TimelineEpisode, { kind: 'thread_bundle' }>
  workOrderMetaByRef: ReadonlyMap<string, WorkOrderMeta>
  renderEntry: (
    entry: InspectorTimelineEntry,
    index: number,
    meta?: TimelineRenderMeta
  ) => ReactNode
}) {
  const [expanded, setExpanded] = useState(!episode.defaultCollapsed)
  const latest = episode.entries[0]
  const pill = threadSummaryPill(latest)
  const subject =
    latest.kind === 'activity'
      ? (latest.row.subject ?? 'Fil d’échange')
      : latest.kind === 'timeline' && typeof latest.event['objet'] === 'string'
        ? latest.event['objet']
        : 'Fil d’échange'

  if (!expanded) {
    return (
      <TimelineSwissRow
        dateTime={episode.date}
        weight="envelope"
        showDay={episode.showDay}
        newDay={episode.newDay}
      >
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
                {`${episode.entries.length} échanges`}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {pill ? <TimelineStatusPill tone={pill.tone} label={pill.label} dot /> : null}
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
      </TimelineSwissRow>
    )
  }

  return (
    <div className="flex min-w-0 flex-col">
      {episode.defaultCollapsed ? (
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
      ) : null}
      {episode.entries.map((entry, idx) =>
        renderEntry(entry, idx, {
          showDay: idx === 0 ? episode.showDay : false,
          newDay: idx === 0 ? episode.newDay : false,
          workOrderMeta: entry.ref ? workOrderMetaByRef.get(entry.ref) : undefined
        })
      )}
    </div>
  )
}

export function InspectorTimelineList({
  entries,
  filter,
  scrollRootRef,
  highlightActivityId,
  agentBusy = false,
  alerts,
  renderEntry
}: {
  entries: readonly InspectorTimelineEntry[]
  filter: InspectorTimelineFilter
  scrollRootRef: RefObject<HTMLDivElement | null>
  highlightActivityId?: number
  agentBusy?: boolean
  alerts?: readonly TimelineAlert[]
  renderEntry: (
    entry: InspectorTimelineEntry,
    index: number,
    meta?: TimelineRenderMeta
  ) => ReactNode
}) {
  const agent = useAgentIdentity()
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const workOrderMetaByRef = useMemo(() => indexWorkOrderMeta(entries), [entries])
  const filtered = useMemo(() => filterInspectorTimeline(entries, filter), [entries, filter])

  const highlightedIndex = useMemo(() => {
    if (highlightActivityId == null) return -1
    return filtered.findIndex(
      (entry) => entry.kind === 'activity' && entry.row.id === highlightActivityId
    )
  }, [filtered, highlightActivityId])

  const visibleEntries = useMemo(() => {
    const required = highlightedIndex >= 0 ? highlightedIndex + 1 : 0
    const count = Math.min(filtered.length, Math.max(visibleCount, required))
    return filtered.slice(0, count)
  }, [filtered, highlightedIndex, visibleCount])

  const episodes = useMemo(
    () => groupTimelineEpisodes(visibleEntries, { highlightActivityId }),
    [highlightActivityId, visibleEntries]
  )

  useEffect(() => {
    const root = scrollRootRef.current
    const sentinel = sentinelRef.current
    if (!root || !sentinel || typeof IntersectionObserver !== 'function') return
    const total = filtered.length
    const floor = visibleEntries.length
    const observer = new IntersectionObserver(
      (observed) => {
        if (!observed.some((entry) => entry.isIntersecting)) return
        setVisibleCount((count) => Math.min(total, Math.max(count, floor) + INITIAL_VISIBLE))
      },
      { root, rootMargin: '128px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [filtered.length, scrollRootRef, visibleEntries.length])

  const busyBanner = agentBusy ? (
    <div
      role="status"
      aria-live="polite"
      className="text-muted-foreground mb-3 flex items-center gap-2 text-xs leading-4"
    >
      <Spinner />
      <span>{`${agent.name} rédige une réponse…`}</span>
    </div>
  ) : null

  if (filtered.length === 0) {
    if (entries.length === 0) {
      return (
        <>
          <TimelineRadarStrip alerts={alerts} />
          {busyBanner}
        </>
      )
    }
    return (
      <>
        <TimelineRadarStrip alerts={alerts} />
        {busyBanner}
        <p className="text-muted-foreground py-6 text-center text-xs leading-4">
          Aucun événement pour ce filtre.
        </p>
      </>
    )
  }

  return (
    <>
      <TimelineRadarStrip alerts={alerts} />
      {busyBanner}
      <TimelineStream>
        {episodes.map((episode, index) => {
          switch (episode.kind) {
            case 'mutation_cluster':
              return (
                <MutationClusterRow
                  key={episode.id}
                  episode={episode}
                  workOrderMetaByRef={workOrderMetaByRef}
                  renderEntry={renderEntry}
                />
              )
            case 'thread_bundle':
              return (
                <ThreadBundleRow
                  key={episode.id}
                  episode={episode}
                  workOrderMetaByRef={workOrderMetaByRef}
                  renderEntry={renderEntry}
                />
              )
            case 'attestation_bundle': {
              const inboundRow =
                episode.inbound.kind === 'activity' &&
                episode.inbound.row.type === 'message_entrant'
                  ? episode.inbound.row
                  : null
              if (
                episode.attestation.kind === 'activity' &&
                episode.attestation.row.type === 'attestation_assurance' &&
                inboundRow
              ) {
                return (
                  <div key={episode.id} className="contents">
                    {renderEntry(episode.attestation, index, {
                      showDay: episode.showDay,
                      newDay: episode.newDay,
                      weldedInbound: inboundRow
                    })}
                  </div>
                )
              }
              return (
                <div key={episode.id} className="contents">
                  {renderEntry(episode.attestation, index, {
                    showDay: episode.showDay,
                    newDay: episode.newDay
                  })}
                  {renderEntry(episode.inbound, index + 1, {
                    showDay: false,
                    newDay: false
                  })}
                </div>
              )
            }
            case 'entry':
              return (
                <div key={episode.id} className="contents">
                  {renderEntry(episode.entry, index, {
                    showDay: episode.showDay,
                    newDay: episode.newDay,
                    workOrderMeta: episode.entry.ref
                      ? workOrderMetaByRef.get(episode.entry.ref)
                      : undefined
                  })}
                </div>
              )
          }
        })}
      </TimelineStream>
      {visibleEntries.length < filtered.length ? (
        <div ref={sentinelRef} aria-hidden className="h-px" />
      ) : null}
    </>
  )
}

export function InspectorTimelineEntryItem({
  entry,
  userLogin,
  highlightActivityId,
  savingAction,
  showDay = true,
  newDay = false,
  weldedInbound = null,
  workOrderMeta,
  onBoost,
  onReply,
  onEditNote,
  onDeleteActivity,
  onReportAiNote,
  onReopenAction,
  onEditCaseFile,
  onOpenDocument,
  allowReplyToPlan = false,
  allowDeleteTodo = false
}: {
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
  if (entry.kind === 'timeline') {
    return (
      <ErpTimelineEvent
        event={entry.event}
        provenance={entry.provenance}
        showDay={showDay}
        newDay={newDay}
        workOrderMeta={workOrderMeta}
        dataTimelineId={entry.id}
      />
    )
  }
  if (entry.kind !== 'activity') return null

  const actor = parseActivityAuthor(entry.row.author)
  const currentLogin = loginFromEmail(userLogin)
  const currentActor = currentLogin ? `@${currentLogin}` : ''
  const isPersisted = entry.row.id > 0
  const isNote = entry.row.type === 'note'
  const isPlan = entry.row.type === 'dossier_impayes'
  const canReply = isNote || (allowReplyToPlan && isPlan)
  const authorLogin = actor.id.split('@')[0]?.toLowerCase()
  const isAuthor = isNote && isPersisted && authorLogin === currentLogin
  const canReportAiNote =
    isNote &&
    isPersisted &&
    entry.row.author === DESKTOP_AGENT_ACTOR &&
    entry.row.status !== 'signale'
  const todo = allowDeleteTodo ? parseActionActivity(entry.row) : null
  const isTodoCreator = todo != null && todo.createdBy === currentActor
  const isHighlighted =
    highlightActivityId != null &&
    (highlightActivityId === entry.row.id || highlightActivityId === weldedInbound?.id)

  return (
    <ActivityTimelineEvent
      row={entry.row}
      actor={actor}
      currentUserLogin={userLogin}
      dateTime={entry.date}
      dateLabel={entry.date ? formatInspectorTimelineDateline(entry.date) : '—'}
      dossier={entry.provenance ? { moduleLabel: entry.provenance } : undefined}
      showDay={showDay}
      newDay={newDay}
      highlight={isHighlighted}
      weldedInbound={weldedInbound}
      className={(isNote && canReply) || isTodoCreator ? 'group/note' : undefined}
      dataTimelineId={entry.id}
      dataActivityId={isPersisted ? entry.row.id : undefined}
      expandable
      onEditCaseFile={onEditCaseFile}
      onOpenDocument={onOpenDocument}
      savingAction={savingAction}
      onReopenAction={onReopenAction}
      currentActionEvent={entry.row.type === 'tache'}
    >
      {isPersisted ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <ActivityBoostControl
            activity={entry.row}
            currentUser={userLogin}
            onBoost={(emoji) => void onBoost(entry.row.id, emoji)}
          />
          {canReply ? (
            <TimelineEventActions
              className="mt-0"
              onStartReply={() => onReply(entry.row)}
              onEdit={isAuthor ? () => onEditNote(entry.row) : undefined}
              onDelete={isAuthor ? () => onDeleteActivity(entry.row.id) : undefined}
              onReport={
                canReportAiNote ? (reason) => onReportAiNote(entry.row.id, reason) : undefined
              }
            />
          ) : isTodoCreator ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="w-fit"
              onClick={() => onDeleteActivity(entry.row.id)}
            >
              Supprimer la tâche
            </Button>
          ) : null}
        </div>
      ) : null}
    </ActivityTimelineEvent>
  )
}

export function InspectorDeleteActivityDialog({
  open,
  onCancel,
  onConfirm
}: {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Supprimer définitivement"
      description="Cette action est irréversible. Tout le fil disparaîtra de l’historique."
      confirmLabel="Supprimer"
      confirmVariant="destructive"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
