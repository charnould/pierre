import type { Activity, ActivityListItem, InboundMessageActivity } from '@pierre/shared/activities'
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
import { formatFrenchDate } from '@/shared/lib/format-fr'
import { overdueDays as computeOverdueDays } from '@/shared/lib/timeline/activity-notification-date'
import type { ParsedActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'
import { timelineActivityVerb } from '@/shared/lib/timeline/timeline-verb'

import { TimelineAttestationEnvelope } from './timeline-attestation-envelope'
import { formatActivityValue, TimelineChips, TimelineDeltaInline } from './timeline-bodies'
import { TimelineCommunicationEnvelope } from './timeline-communication-envelope'
import {
  stopProp,
  TimelineActorHeader,
  type TimelineDossierRef,
  TimelineEnvelope,
  TimelineEnvelopeFoot,
  TimelineFactGrid,
  type TimelineFactItem,
  TimelineInk,
  TimelinePaperCard,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill,
  TimelineSwissRow,
  type TimelineSwissRowProps,
  TimelineTaskSurface,
  type TimelineTone,
  type TimelineWeight
} from './timeline-envelope'

export type ActivityTimelineEventProps = Omit<TimelineSwissRowProps, 'weight' | 'children'> & {
  row: Activity & { boost?: ActivityListItem['boost'] }
  actor: ParsedActivityAuthor
  to?: ParsedActivityAuthor | string | null
  currentUserLogin?: string
  dossier?: TimelineDossierRef
  unread?: boolean
  onMarkUnread?: () => void
  isDelegated?: boolean
  overdueDays?: number
  completeEnabled?: boolean
  onComplete?: () => void
  weldedInbound?: InboundMessageActivity | null
  onEditCaseFile?: (row: Activity) => void
  onOpenDocument?: (documentId: string) => void
  savingAction?: boolean
  onReopenAction?: (id: number, assignee: string, dueOn: string) => void
  currentActionEvent?: boolean
  expandable?: boolean
  preview?: boolean
  children?: ReactNode
}

const CASE_PILL: Record<string, readonly [TimelineTone, string]> = {
  cloture: ['emerald', 'Clôturé'],
  finalise: ['cobalt', 'Finalisé'],
  brouillon: ['amber', 'Brouillon']
}

const CAMP_PILL: Record<string, readonly [TimelineTone, string]> = {
  reussi: ['emerald', 'Réussie'],
  echoue: ['crimson', 'Échouée'],
  partiel: ['amber', 'Partielle']
}

function ReportedAiNoteBody({ row }: { row: Extract<Activity, { type: 'note' }> }) {
  const [open, setOpen] = useState(false)
  const { by = '', reason = null } = row.report ?? {}
  const summary = [by ? `Réponse signalée par ${by}` : 'Réponse signalée', reason]
    .filter(Boolean)
    .join(' · ')
  return (
    <TimelineEnvelope surface="muted">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <TimelineStatusPill tone="stone" label="Signalée" />
            <TimelineInk ink="meta" className="truncate text-xs leading-4">
              {summary}
            </TimelineInk>
          </div>
          <CollapsibleTrigger
            render={<Button type="button" variant="outline" size="xs" className="w-fit" />}
          >
            {open ? 'Masquer' : 'Afficher'}
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          {row.content && (
            <TimelineSection divider className="py-2.5">
              <TimelineProse text={row.content} expandable />
            </TimelineSection>
          )}
        </CollapsibleContent>
      </Collapsible>
    </TimelineEnvelope>
  )
}

function CollecteBody(p: {
  row: Extract<Activity, { type: 'collecte' }>
  expandable: boolean
  preview: boolean
}) {
  const [showAll, setShowAll] = useState(false)
  const entries = Object.entries(p.row.details?.valeurs ?? {})
  const files = p.row.details?.fichiers ?? []
  const visible = showAll ? entries : entries.slice(0, 6)
  const remaining = entries.length - visible.length
  return (
    <TimelinePaperCard
      title={p.row.subject}
      code={p.row.details?.id_soumission ?? null}
      body={p.row.content}
      expandable={p.expandable}
      extra={
        !p.preview ? (
          <>
            <TimelineFactGrid
              items={visible.map(([label, v]) => ({
                label,
                value: formatActivityValue(v)
              }))}
              columns={2}
              divider
            />
            {remaining > 0 && (
              <div data-timeline-divider="" className="px-4 py-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={stopProp(() => setShowAll(true))}
                >
                  {`Afficher ${remaining} ${remaining === 1 ? 'champ supplémentaire' : 'champs supplémentaires'}`}
                </Button>
              </div>
            )}
          </>
        ) : null
      }
      foot={
        !p.preview && files.length > 0 ? (
          <TimelineEnvelopeFoot>
            <div className="flex flex-wrap items-center gap-2">
              {files.map((f) => (
                <TimelineInk
                  key={`${f.champ}:${f.nom_fichier}`}
                  voice="code"
                  ink="meta"
                  className="inline-flex items-center gap-1"
                >
                  <FileText className="size-3.5 shrink-0" aria-hidden />
                  <span>{f.nom_fichier}</span>
                  <TimelineInk ink="whisper">{`(${formatAttachmentBytes(f.taille_octets)})`}</TimelineInk>
                </TimelineInk>
              ))}
            </div>
          </TimelineEnvelopeFoot>
        ) : null
      }
    />
  )
}

function ChangeInlineValue({ row }: { row: Extract<Activity, { type: 'changement' }> }) {
  if (row.subject === 'etiquettes')
    return <TimelineChips values={Array.isArray(row.details.apres) ? row.details.apres : []} />
  if (row.subject === 'pause') {
    const paused = row.details.apres === 'oui'
    return (
      <TimelineStatusPill
        tone={paused ? 'amber' : 'emerald'}
        label={paused ? 'Relances en pause' : 'Relances reprises'}
        dot
      />
    )
  }
  if (row.subject === 'referents') {
    return Array.isArray(row.details.apres) && row.details.apres.length > 0 ? (
      <span className="inline-flex flex-wrap items-center gap-1">
        {row.details.apres.map((h) => (
          <CollaboratorChip key={h} identity={h} compact />
        ))}
      </span>
    ) : (
      <TimelineInk ink="whisper" className="text-xs leading-4">
        Aucun référent
      </TimelineInk>
    )
  }
  return <TimelineDeltaInline before={row.details.avant} after={row.details.apres} />
}

function renderActivityBody(p: ActivityTimelineEventProps): ReactNode {
  const { row, preview = false } = p
  const canExpand = p.expandable === true && !preview

  switch (row.type) {
    case 'message_sortant':
    case 'message_entrant':
      return <TimelineCommunicationEnvelope row={row} expandable={canExpand} preview={preview} />
    case 'note':
      return row.status === 'signale' ? (
        <ReportedAiNoteBody row={row} />
      ) : row.content ? (
        <TimelineEnvelope surface={row.author === DESKTOP_AGENT_ACTOR ? 'ai' : 'note'}>
          <TimelineSection className="py-2.5">
            <TimelineProse text={row.content} expandable={canExpand} />
          </TimelineSection>
        </TimelineEnvelope>
      ) : null
    case 'tache': {
      const first = row.details.assignes[0]
      const canReopen =
        (row.status === 'termine' || row.status === 'ignore') &&
        p.currentActionEvent === true &&
        Boolean(p.onReopenAction && first && row.dueOn)
      return (
        <TimelineTaskSurface
          title={row.subject}
          author={row.author}
          assignees={row.details.assignes}
          dueLabel={
            row.dueOn && (!preview || row.status !== 'ouvert')
              ? `Échéance ${formatFrenchDate(row.dueOn) || '—'}`
              : null
          }
          note={row.content}
          status={row.status}
          result={row.details.resultat ?? null}
          reason={row.details.motif ?? null}
          isDelegated={p.isDelegated}
          overdueDays={
            p.overdueDays ?? (row.status === 'ouvert' ? computeOverdueDays(row.dueOn) : 0)
          }
          surface={preview ? 'auto' : 'paper'}
          dossier={row.status === 'ouvert' ? p.dossier : undefined}
          completeEnabled={p.completeEnabled}
          saving={p.savingAction}
          onComplete={p.onComplete}
          expandable={canExpand}
          footer={
            canReopen && first ? (
              <div className="pt-0.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={p.savingAction}
                  onClick={stopProp(() => p.onReopenAction?.(row.id, first, row.dueOn ?? ''))}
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
      const [tone, label] = CASE_PILL[row.status] ?? CASE_PILL['brouillon']!
      return (
        <TimelinePaperCard
          title={row.subject ?? 'Plan d’apurement'}
          right={<TimelineStatusPill tone={tone} label={label} dot />}
          body={row.content}
          expandable={canExpand}
          foot={
            p.onEditCaseFile && row.status !== 'cloture' ? (
              <TimelineEnvelopeFoot
                left={
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={stopProp(() => p.onEditCaseFile?.(row))}
                  >
                    Ouvrir le plan
                  </Button>
                }
              />
            ) : null
          }
        />
      )
    }
    case 'collecte':
      return <CollecteBody row={row} expandable={canExpand} preview={preview} />
    case 'automatisation':
      return (
        <TimelinePaperCard
          title={row.subject}
          right={<TimelineStatusPill tone="cobalt" label="Rapport" />}
          body={!preview ? row.content : null}
          expandable={canExpand}
        />
      )
    case 'campagne': {
      const [tone, label] = CAMP_PILL[row.status] ?? (['cobalt', 'En cours'] as const)
      const { total, reussis, echecs, sans_canal: withoutChannel } = row.details.totaux
      const facts: TimelineFactItem[] = [{ label: 'Total', value: total }]
      if (reussis !== undefined) facts.push({ label: 'Réussis', value: reussis, tone: 'emerald' })
      if (echecs !== undefined)
        facts.push({
          label: 'Échecs',
          value: echecs,
          tone: echecs > 0 ? 'crimson' : undefined
        })
      if (withoutChannel)
        facts.push({
          label: 'Sans canal',
          value: withoutChannel,
          tone: 'amber'
        })
      return (
        <TimelinePaperCard
          title={row.subject}
          subtitle={row.details.mode === 'hors_envoi' ? 'Hors envoi' : 'Envoi'}
          right={<TimelineStatusPill tone={tone} label={label} dot />}
          extra={
            !preview ? (
              <TimelineFactGrid
                items={facts}
                columns={facts.length >= 4 ? 4 : facts.length === 3 ? 3 : 2}
                divider
              />
            ) : null
          }
        />
      )
    }
    case 'brouillon_ia': {
      const ev = row.details.evaluation
      return (
        <TimelinePaperCard
          surface="ai"
          title={row.subject}
          subtitle={row.details.competence}
          right={
            <TimelineStatusPill
              tone={row.status === 'finalise' ? 'emerald' : 'amber'}
              label={row.status === 'finalise' ? 'Finalisé' : 'Brouillon IA'}
            />
          }
          body={row.content}
          expandable={canExpand}
          foot={
            ev?.note != null ? (
              <TimelineEnvelopeFoot
                left={
                  <TimelineInk
                    ink="meta"
                    className="inline-flex items-center gap-1 text-xs leading-4"
                  >
                    <Star data-timeline-accent="amber" className="size-3.5 shrink-0" aria-hidden />
                    <span>{`${ev.note}/5`}</span>
                    {ev.commentaire && <span>{`· ${ev.commentaire}`}</span>}
                  </TimelineInk>
                }
              />
            ) : null
          }
        />
      )
    }
    case 'attestation_assurance':
      return (
        <TimelineAttestationEnvelope
          row={row}
          onOpenDocument={p.onOpenDocument}
          weldedInbound={p.weldedInbound}
          preview={preview}
        />
      )
  }
}

export function ActivityTimelineEvent(p: ActivityTimelineEventProps) {
  const { row, preview = false, compact = false } = p
  const isOpenTask = row.type === 'tache' && row.status === 'ouvert' && !row.boost
  const weight: TimelineWeight =
    isOpenTask && preview && !(p.overdueDays && p.overdueDays > 0) && !p.isDelegated
      ? 'line'
      : row.type === 'changement'
        ? 'line'
        : row.type === 'note'
          ? 'voice'
          : 'envelope'
  const body = renderActivityBody(p)

  return (
    <TimelineSwissRow
      dateTime={p.dateTime}
      dateLabel={p.dateLabel}
      gutterDayLabel={p.gutterDayLabel}
      gutterTone={p.gutterTone}
      weight={weight}
      showDay={p.showDay}
      newDay={p.newDay}
      highlight={p.highlight}
      compact={compact}
      onActivate={p.onActivate}
      className={p.className}
      dataTimelineId={p.dataTimelineId}
      dataActivityId={p.dataActivityId}
    >
      {!isOpenTask && (
        <TimelineActorHeader
          actor={p.actor}
          verb={
            p.weldedInbound ? 'a reçu et pré-analysé une attestation' : timelineActivityVerb(row)
          }
          to={p.to}
          currentUserLogin={p.currentUserLogin}
          unread={p.unread}
          onMarkUnread={p.onMarkUnread}
          dossier={p.dossier}
          inlineDate={compact ? p.dateLabel : undefined}
          right={row.type === 'changement' ? <ChangeInlineValue row={row} /> : undefined}
        />
      )}
      {body && <div className={isOpenTask ? undefined : 'mt-1.5'}>{body}</div>}
      {p.children}
    </TimelineSwissRow>
  )
}
