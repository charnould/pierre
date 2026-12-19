import { DESKTOP_AGENT_ACTOR } from '@pierre/shared/agent-identity'
import { FileText, Star } from 'lucide-react'
import { type ReactNode, useState } from 'react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { Button } from '@/shared/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@/shared/components/ui/collapsible'
import { formatAttachmentBytes } from '@/shared/lib/attachment-files'
import { overdueDays as computeOverdueDays } from '@/shared/lib/timeline/activity-notification-date'
import type { ParsedActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'
import { timelineActivityVerb } from '@/shared/lib/timeline/timeline-verb'
import type { Activity, ActivityListItem, InboundMessageActivity } from '@/shared/types/activities'

import { TimelineAttestationEnvelope } from './timeline-attestation-envelope'
import { formatActivityValue, TimelineChips, TimelineDeltaInline } from './timeline-bodies'
import { TimelineCommunicationEnvelope } from './timeline-communication-envelope'
import {
  TimelineActorHeader,
  type TimelineDossierRef,
  TimelineEnvelope,
  TimelineEnvelopeFoot,
  TimelineEnvelopeHead,
  TimelineFactGrid,
  type TimelineFactItem,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill,
  TimelineSwissRow,
  TimelineTaskSurface,
  type TimelineTone,
  type TimelineWeight
} from './timeline-envelope'

export type ActivityTimelineEventProps = {
  row: Activity & { boost?: ActivityListItem['boost'] }
  actor: ParsedActivityAuthor
  to?: ParsedActivityAuthor | string | null
  currentUserLogin?: string
  dateTime: string
  dateLabel?: string
  gutterDayLabel?: string
  gutterTone?: 'default' | 'overdue' | 'today'
  dossier?: TimelineDossierRef
  unread?: boolean
  onMarkUnread?: () => void
  isDelegated?: boolean
  overdueDays?: number
  completeEnabled?: boolean
  onComplete?: () => void
  showDay?: boolean
  newDay?: boolean
  highlight?: boolean
  compact?: boolean
  weldedInbound?: InboundMessageActivity | null
  className?: string
  dataTimelineId?: string
  dataActivityId?: string | number
  onActivate?: () => void
  onEditCaseFile?: (row: Activity) => void
  onOpenDocument?: (pieceId: string) => void
  savingAction?: boolean
  onReopenAction?: (id: number, assignee: string, dueOn: string) => void
  currentActionEvent?: boolean
  expandable?: boolean
  preview?: boolean
  children?: ReactNode
}

function formatFrenchDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso
}

function weightForActivity(row: Activity): TimelineWeight {
  if (row.type === 'changement') return 'line'
  if (row.type === 'note') return 'voice'
  return 'envelope'
}

function ReportedAiNoteBody({ row }: { row: Extract<Activity, { type: 'note' }> }) {
  const [open, setOpen] = useState(false)
  const reporter = row.report?.by ?? ''
  const reason = row.report?.reason ?? null
  const summary = reporter
    ? `Réponse signalée par ${reporter}${reason ? ` · ${reason}` : ''}`
    : reason
      ? `Réponse signalée · ${reason}`
      : 'Réponse signalée'

  return (
    <TimelineEnvelope surface="muted">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <TimelineStatusPill tone="stone" label="Signalée" />
            <span data-timeline-ink="meta" className="truncate text-xs leading-4">
              {summary}
            </span>
          </div>
          <CollapsibleTrigger
            render={<Button type="button" variant="outline" size="xs" className="w-fit" />}
          >
            {open ? 'Masquer' : 'Afficher'}
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          {row.content ? (
            <TimelineSection divider className="py-2.5">
              <TimelineProse text={row.content} expandable />
            </TimelineSection>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </TimelineEnvelope>
  )
}

function CollecteBody({
  row,
  expandable,
  preview
}: {
  row: Extract<Activity, { type: 'collecte' }>
  expandable: boolean
  preview: boolean
}) {
  const [showAll, setShowAll] = useState(false)
  const entries = Object.entries(row.details?.valeurs ?? {})
  const files = row.details?.fichiers ?? []
  const visible = showAll ? entries : entries.slice(0, 6)
  const remaining = entries.length - visible.length

  const facts: TimelineFactItem[] = visible.map(([label, value]) => ({
    label,
    value: formatActivityValue(value)
  }))

  return (
    <TimelineEnvelope surface="paper">
      <TimelineEnvelopeHead title={row.subject} code={row.details?.id_soumission ?? null} />
      {!preview && facts.length > 0 ? <TimelineFactGrid items={facts} columns={2} divider /> : null}
      {!preview && remaining > 0 ? (
        <div data-timeline-divider="" className="px-4 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={(event) => {
              event.stopPropagation()
              setShowAll(true)
            }}
          >
            {`Afficher ${remaining} ${remaining === 1 ? 'champ supplémentaire' : 'champs supplémentaires'}`}
          </Button>
        </div>
      ) : null}
      {row.content ? (
        <TimelineSection divider>
          <TimelineProse text={row.content} expandable={expandable} />
        </TimelineSection>
      ) : null}
      {!preview && files.length > 0 ? (
        <TimelineEnvelopeFoot>
          <div className="flex flex-wrap items-center gap-2">
            {files.map((file) => (
              <span
                key={`${file.champ}:${file.nom_fichier}`}
                data-timeline-voice="code"
                data-timeline-ink="meta"
                className="inline-flex items-center gap-1"
              >
                <FileText className="size-3.5 shrink-0" aria-hidden />
                <span>{file.nom_fichier}</span>
                <span data-timeline-ink="whisper">{`(${formatAttachmentBytes(file.taille_octets)})`}</span>
              </span>
            ))}
          </div>
        </TimelineEnvelopeFoot>
      ) : null}
    </TimelineEnvelope>
  )
}

function ChangeInlineValue({ row }: { row: Extract<Activity, { type: 'changement' }> }) {
  if (row.subject === 'etiquettes') {
    return <TimelineChips values={Array.isArray(row.details.apres) ? row.details.apres : []} />
  }
  if (row.subject === 'pause') {
    return (
      <TimelineStatusPill
        tone={row.details.apres === 'oui' ? 'amber' : 'emerald'}
        label={row.details.apres === 'oui' ? 'Relances en pause' : 'Relances reprises'}
        dot
      />
    )
  }
  if (row.subject === 'referents') {
    return Array.isArray(row.details.apres) && row.details.apres.length > 0 ? (
      <span className="inline-flex flex-wrap items-center gap-1">
        {row.details.apres.map((handle) => (
          <CollaboratorChip key={handle} identity={handle} compact />
        ))}
      </span>
    ) : (
      <span data-timeline-ink="whisper" className="text-xs leading-4">
        Aucun référent
      </span>
    )
  }
  return <TimelineDeltaInline before={row.details.avant} after={row.details.apres} />
}

function renderActivityBody({
  row,
  expandable,
  preview,
  dossier,
  isDelegated,
  overdueDays,
  completeEnabled,
  onComplete,
  savingAction,
  onReopenAction,
  currentActionEvent,
  onEditCaseFile,
  onOpenDocument,
  weldedInbound
}: Pick<
  ActivityTimelineEventProps,
  | 'row'
  | 'expandable'
  | 'preview'
  | 'dossier'
  | 'isDelegated'
  | 'overdueDays'
  | 'completeEnabled'
  | 'onComplete'
  | 'savingAction'
  | 'onReopenAction'
  | 'currentActionEvent'
  | 'onEditCaseFile'
  | 'onOpenDocument'
  | 'weldedInbound'
>): ReactNode {
  const canExpand = expandable === true && preview !== true

  switch (row.type) {
    case 'message_sortant':
    case 'message_entrant':
      return (
        <TimelineCommunicationEnvelope
          row={row}
          expandable={canExpand}
          preview={preview === true}
        />
      )

    case 'note': {
      if (row.status === 'signale') return <ReportedAiNoteBody row={row} />
      if (!row.content) return null
      const isAi = row.author === DESKTOP_AGENT_ACTOR
      return (
        <TimelineEnvelope surface={isAi ? 'ai' : 'note'}>
          <TimelineSection className="py-2.5">
            <TimelineProse text={row.content} expandable={canExpand} />
          </TimelineSection>
        </TimelineEnvelope>
      )
    }

    case 'tache': {
      const firstAssignee = row.details.assignes[0]
      const daysOverdue =
        overdueDays ?? (row.status === 'ouvert' ? computeOverdueDays(row.dueOn) : 0)
      const canReopen =
        (row.status === 'termine' || row.status === 'ignore') &&
        currentActionEvent === true &&
        onReopenAction != null &&
        Boolean(firstAssignee) &&
        Boolean(row.dueOn)
      const dueLabel =
        row.dueOn && (!preview || row.status !== 'ouvert')
          ? `Échéance ${formatFrenchDate(row.dueOn)}`
          : null

      return (
        <TimelineTaskSurface
          title={row.subject}
          author={row.author}
          assignees={row.details.assignes}
          dueLabel={dueLabel}
          note={row.content}
          status={row.status}
          result={row.details.resultat ?? null}
          reason={row.details.motif ?? null}
          isDelegated={isDelegated}
          overdueDays={daysOverdue}
          surface={preview ? 'auto' : 'paper'}
          dossier={row.status === 'ouvert' ? dossier : undefined}
          completeEnabled={completeEnabled}
          saving={savingAction}
          onComplete={onComplete}
          expandable={canExpand}
          footer={
            canReopen && firstAssignee ? (
              <div className="pt-0.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={savingAction}
                  onClick={(event) => {
                    event.stopPropagation()
                    onReopenAction?.(row.id, firstAssignee, row.dueOn ?? '')
                  }}
                >
                  Rouvrir la tâche
                </Button>
              </div>
            ) : null
          }
        />
      )
    }

    case 'changement':
      return row.content ? <TimelineProse text={row.content} expandable={canExpand} /> : null

    case 'dossier_impayes': {
      const pill: { tone: TimelineTone; label: string } =
        row.status === 'cloture'
          ? { tone: 'emerald', label: 'Clôturé' }
          : row.status === 'finalise'
            ? { tone: 'cobalt', label: 'Finalisé' }
            : { tone: 'amber', label: 'Brouillon' }

      return (
        <TimelineEnvelope surface="paper">
          <TimelineEnvelopeHead
            title={row.subject ?? 'Plan d’apurement'}
            right={<TimelineStatusPill tone={pill.tone} label={pill.label} dot />}
          />
          {row.content ? (
            <TimelineSection divider>
              <TimelineProse text={row.content} expandable={canExpand} />
            </TimelineSection>
          ) : null}
          {onEditCaseFile && row.status !== 'cloture' ? (
            <TimelineEnvelopeFoot
              left={
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={(event) => {
                    event.stopPropagation()
                    onEditCaseFile(row)
                  }}
                >
                  Ouvrir le plan
                </Button>
              }
            />
          ) : null}
        </TimelineEnvelope>
      )
    }

    case 'collecte':
      return <CollecteBody row={row} expandable={canExpand} preview={preview === true} />

    case 'automatisation':
      return (
        <TimelineEnvelope surface="paper">
          <TimelineEnvelopeHead
            title={row.subject}
            right={<TimelineStatusPill tone="cobalt" label="Rapport" />}
          />
          {!preview && row.content ? (
            <TimelineSection divider>
              <TimelineProse text={row.content} expandable={canExpand} />
            </TimelineSection>
          ) : null}
        </TimelineEnvelope>
      )

    case 'campagne': {
      const statusMeta: { tone: TimelineTone; label: string } =
        row.status === 'reussi'
          ? { tone: 'emerald', label: 'Réussie' }
          : row.status === 'echoue'
            ? { tone: 'crimson', label: 'Échouée' }
            : row.status === 'partiel'
              ? { tone: 'amber', label: 'Partielle' }
              : { tone: 'cobalt', label: 'En cours' }

      const facts: TimelineFactItem[] = [{ label: 'Total', value: row.details.totaux.total }]
      if (row.details.totaux.reussis !== undefined) {
        facts.push({ label: 'Réussis', value: row.details.totaux.reussis, tone: 'emerald' })
      }
      if (row.details.totaux.echecs !== undefined) {
        facts.push({
          label: 'Échecs',
          value: row.details.totaux.echecs,
          tone: row.details.totaux.echecs > 0 ? 'crimson' : undefined
        })
      }
      if (row.details.totaux.sans_canal !== undefined && row.details.totaux.sans_canal > 0) {
        facts.push({ label: 'Sans canal', value: row.details.totaux.sans_canal, tone: 'amber' })
      }

      return (
        <TimelineEnvelope surface="paper">
          <TimelineEnvelopeHead
            title={row.subject}
            subtitle={row.details.mode === 'hors_envoi' ? 'Hors envoi' : 'Envoi'}
            right={<TimelineStatusPill tone={statusMeta.tone} label={statusMeta.label} dot />}
          />
          {!preview ? (
            <TimelineFactGrid
              items={facts}
              columns={facts.length >= 4 ? 4 : facts.length === 3 ? 3 : 2}
              divider
            />
          ) : null}
        </TimelineEnvelope>
      )
    }

    case 'brouillon_ia': {
      const pill: { tone: TimelineTone; label: string } =
        row.status === 'finalise'
          ? { tone: 'emerald', label: 'Finalisé' }
          : { tone: 'amber', label: 'Brouillon IA' }
      const evaluation = row.details.evaluation

      return (
        <TimelineEnvelope surface="ai">
          <TimelineEnvelopeHead
            title={row.subject}
            subtitle={row.details.competence}
            right={<TimelineStatusPill tone={pill.tone} label={pill.label} />}
          />
          {row.content ? (
            <TimelineSection divider>
              <TimelineProse text={row.content} expandable={canExpand} />
            </TimelineSection>
          ) : null}
          {evaluation?.note != null ? (
            <TimelineEnvelopeFoot
              left={
                <span
                  data-timeline-ink="meta"
                  className="inline-flex items-center gap-1 text-xs leading-4"
                >
                  <Star data-timeline-accent="amber" className="size-3.5 shrink-0" aria-hidden />
                  <span>{`${evaluation.note}/5`}</span>
                  {evaluation.commentaire ? <span>{`· ${evaluation.commentaire}`}</span> : null}
                </span>
              }
            />
          ) : null}
        </TimelineEnvelope>
      )
    }

    case 'attestation_assurance':
      return (
        <TimelineAttestationEnvelope
          row={row}
          onOpenDocument={onOpenDocument}
          weldedInbound={weldedInbound}
          preview={preview === true}
        />
      )
  }
}

export function ActivityTimelineEvent({
  row,
  actor,
  to,
  currentUserLogin,
  dateTime,
  dateLabel,
  gutterDayLabel,
  gutterTone,
  dossier,
  unread,
  onMarkUnread,
  isDelegated,
  overdueDays,
  completeEnabled,
  onComplete,
  showDay = true,
  newDay = false,
  highlight = false,
  compact = false,
  weldedInbound,
  className,
  dataTimelineId,
  dataActivityId,
  onActivate,
  savingAction,
  onReopenAction,
  currentActionEvent,
  onEditCaseFile,
  onOpenDocument,
  expandable = false,
  preview = false,
  children
}: ActivityTimelineEventProps) {
  const isOpenTask = row.type === 'tache' && row.status === 'ouvert' && !row.boost
  const weight: TimelineWeight =
    isOpenTask && preview && !(overdueDays && overdueDays > 0) && !isDelegated
      ? 'line'
      : weightForActivity(row)

  const body = renderActivityBody({
    row,
    expandable,
    preview,
    dossier,
    isDelegated,
    overdueDays,
    completeEnabled,
    onComplete,
    savingAction,
    onReopenAction,
    currentActionEvent,
    onEditCaseFile,
    onOpenDocument,
    weldedInbound
  })

  const verb = weldedInbound ? 'a reçu et pré-analysé une attestation' : timelineActivityVerb(row)

  return (
    <TimelineSwissRow
      dateTime={dateTime}
      dateLabel={dateLabel}
      gutterDayLabel={gutterDayLabel}
      gutterTone={gutterTone}
      weight={weight}
      showDay={showDay}
      newDay={newDay}
      highlight={highlight}
      compact={compact}
      onActivate={onActivate}
      className={className}
      dataTimelineId={dataTimelineId}
      dataActivityId={dataActivityId}
    >
      {!isOpenTask ? (
        <TimelineActorHeader
          actor={actor}
          verb={verb}
          to={to}
          currentUserLogin={currentUserLogin}
          unread={unread}
          onMarkUnread={onMarkUnread}
          dossier={dossier}
          inlineDate={compact ? dateLabel : undefined}
          right={row.type === 'changement' ? <ChangeInlineValue row={row} /> : undefined}
        />
      ) : null}
      {body ? <div className={isOpenTask ? undefined : 'mt-1.5'}>{body}</div> : null}
      {children}
    </TimelineSwissRow>
  )
}
