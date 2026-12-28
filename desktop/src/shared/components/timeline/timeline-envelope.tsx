import type { TaskStatus } from '@pierre/shared/activities'
import { ArrowRight, ArrowUpRight, Calendar, FileText, Square } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { MentionText } from '@/shared/components/inspector/mention-text'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { formatTimelineGutterDate } from '@/shared/lib/timeline/activity-notification-date'
import {
  parseActivityAuthor,
  type ParsedActivityAuthor
} from '@/shared/lib/timeline/parse-activity-author'
import {
  communicationBodyParagraphs,
  previewTimelineCommunicationParagraphs
} from '@/shared/lib/timeline/timeline-communication'
import { cn } from '@/shared/lib/utils'

import { actorDisplayName, TimelineActorAvatar } from './timeline-actor-avatar'

export type TimelineTone = 'emerald' | 'cobalt' | 'amber' | 'crimson' | 'stone'
export type TimelineSurface = 'paper' | 'note' | 'ai' | 'muted' | 'overdue' | 'delegated'
export type TimelineWeight = 'line' | 'voice' | 'envelope'
export type TimelineDossierRef = {
  moduleLabel?: string
  refCode?: string | null
  hoverAction?: boolean
}
export type TimelineFactItem = {
  label: string
  value: ReactNode
  tone?: TimelineTone
  mono?: boolean
}

type Box = { className?: string; children: ReactNode }

export type TimelineSwissRowProps = Box & {
  dateTime: string
  dateLabel?: string
  gutterDayLabel?: string
  gutterTone?: 'default' | 'overdue' | 'today'
  weight?: TimelineWeight
  showDay?: boolean
  newDay?: boolean
  highlight?: boolean
  compact?: boolean
  onActivate?: () => void
  dataTimelineId?: string
  dataActivityId?: string | number
}

export function stopProp(fn?: () => void) {
  return (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    fn?.()
  }
}

export function TimelineInk(p: {
  ink?: 'primary' | 'prose' | 'meta' | 'whisper'
  voice?: 'title' | 'kicker' | 'data' | 'code' | 'prose' | 'hero'
  accent?: TimelineTone
  className?: string
  children?: ReactNode
}) {
  return (
    <span
      data-timeline-voice={p.voice}
      data-timeline-ink={p.ink}
      data-timeline-accent={p.accent}
      className={p.className}
    >
      {p.children}
    </span>
  )
}

export function TimelineStream({ children, compact, className }: Box & { compact?: boolean }) {
  return (
    <div
      data-timeline-stream={compact ? 'compact' : 'full'}
      className={cn('flex min-w-0 flex-col', className)}
    >
      {children}
    </div>
  )
}

export function TimelineSwissRow(p: TimelineSwissRowProps) {
  const { weight = 'envelope', gutterTone = 'default', showDay = true, newDay = false } = p
  const gutter = formatTimelineGutterDate(p.dateTime)
  const spacing =
    weight === 'envelope'
      ? 'pb-4 last:pb-0'
      : weight === 'voice'
        ? 'pb-3.5 last:pb-0'
        : 'pb-1.5 last:pb-0'
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (p.onActivate && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      p.onActivate()
    }
  }
  return (
    <div
      data-timeline-row=""
      data-timeline-weight={weight}
      data-timeline-new-day={newDay ? 'true' : undefined}
      data-timeline-highlight={p.highlight ? 'true' : undefined}
      data-timeline-id={p.dataTimelineId}
      data-activity-id={p.dataActivityId}
      role={p.onActivate ? 'button' : undefined}
      tabIndex={p.onActivate ? 0 : undefined}
      onClick={p.onActivate}
      onKeyDown={p.onActivate ? onKeyDown : undefined}
      className={cn(
        'group relative min-w-0',
        newDay && 'pt-2.5',
        spacing,
        p.onActivate && 'cursor-pointer',
        p.className
      )}
    >
      {!p.compact && (
        <time
          data-timeline-gutter=""
          dateTime={p.dateTime}
          title={p.dateLabel ?? gutter.full}
          className="flex shrink-0 flex-col select-none"
        >
          {showDay && (
            <TimelineInk
              ink={
                gutterTone === 'today' ? 'primary' : gutterTone === 'default' ? 'meta' : undefined
              }
              accent={gutterTone === 'overdue' ? 'crimson' : undefined}
              className={cn(
                'text-xs leading-5',
                gutterTone === 'default' ? 'font-medium' : 'font-semibold'
              )}
            >
              {p.gutterDayLabel ?? gutter.day}
            </TimelineInk>
          )}
          {gutter.time && (
            <TimelineInk ink="whisper" className="text-xs leading-4">
              {gutter.time}
            </TimelineInk>
          )}
        </time>
      )}
      <div className="flex min-w-0 flex-col">{p.children}</div>
    </div>
  )
}

function FlowActor({ actor }: { actor: ParsedActivityAuthor }) {
  return actor.kind === 'user' || actor.kind === 'agent' ? (
    <CollaboratorChip identity={actor.kind === 'agent' ? '@agent' : actor.id} compact />
  ) : (
    <Badge variant="secondary">{actorDisplayName(actor)}</Badge>
  )
}

function DossierLabel({ dossier: d }: { dossier: TimelineDossierRef }) {
  if (!d.moduleLabel && !d.refCode) return null
  return (
    <span className="inline-flex shrink-0 items-center">
      <TimelineInk
        ink="meta"
        className={cn(
          'inline-flex items-center gap-1 text-xs leading-4 whitespace-nowrap',
          d.hoverAction && 'group-hover:hidden'
        )}
      >
        {d.moduleLabel && <span>{d.moduleLabel}</span>}
        {d.moduleLabel && d.refCode && <span>·</span>}
        {d.refCode && (
          <TimelineInk voice="code" ink="prose">
            {d.refCode}
          </TimelineInk>
        )}
        <ArrowUpRight className="size-3 shrink-0" aria-hidden />
      </TimelineInk>
      {d.hoverAction && (
        <span className="bg-foreground text-background hidden items-center gap-1 rounded-sm px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap group-hover:inline-flex">
          <span>Ouvrir</span>
          {d.refCode && <TimelineInk voice="code">{d.refCode}</TimelineInk>}
          <ArrowRight className="size-3 shrink-0" aria-hidden />
        </span>
      )}
    </span>
  )
}

export function TimelineActorHeader(p: {
  actor: ParsedActivityAuthor
  verb: string
  to?: ParsedActivityAuthor | string | null
  currentUserLogin?: string
  unread?: boolean
  onMarkUnread?: () => void
  dossier?: TimelineDossierRef
  provenance?: ReactNode
  inlineDate?: string
  right?: ReactNode
  className?: string
}) {
  const recipient = typeof p.to === 'string' ? parseActivityAuthor(p.to) : (p.to ?? null)
  return (
    <div className={cn('flex min-w-0 items-center gap-2', p.className)}>
      {p.unread && (
        <span aria-label="Non lu" className="bg-primary size-1.5 shrink-0 rounded-full" />
      )}
      {recipient ? (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1">
            <FlowActor actor={p.actor} />
            <ArrowRight data-timeline-ink="whisper" className="size-3 shrink-0" aria-hidden />
            <FlowActor actor={recipient} />
          </span>
          {p.verb && (
            <TimelineInk ink="meta" className="min-w-0 truncate text-xs leading-5">
              {p.verb}
            </TimelineInk>
          )}
        </div>
      ) : (
        <>
          <TimelineActorAvatar actor={p.actor} size="xs" />
          <p className="min-w-0 flex-1 truncate text-xs leading-5">
            <TimelineInk ink="primary" className="font-medium">
              {actorDisplayName(p.actor)}
            </TimelineInk>
            {p.verb && (
              <TimelineInk ink="meta" className="ms-1 font-normal">
                {p.verb}
              </TimelineInk>
            )}
          </p>
        </>
      )}
      {!p.unread && p.onMarkUnread && (
        <span className="ease-pierre-out shrink-0 opacity-0 transition-opacity duration-160 focus-within:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="Marquer comme non lue"
            onPointerDown={stopProp()}
            onClick={stopProp(p.onMarkUnread)}
          >
            Non lu
          </Button>
        </span>
      )}
      {p.dossier && <DossierLabel dossier={p.dossier} />}
      {p.provenance && (
        <TimelineInk ink="whisper" className="shrink-0 truncate text-xs leading-4">
          {p.provenance}
        </TimelineInk>
      )}
      {p.inlineDate && (
        <TimelineInk ink="whisper" className="shrink-0 text-xs leading-4 tabular-nums">
          {p.inlineDate}
        </TimelineInk>
      )}
      {p.right}
    </div>
  )
}

export function TimelineStatusPill(p: { tone: TimelineTone; label: string; dot?: boolean }) {
  return (
    <Badge data-pill-tone={p.tone}>
      {p.dot && (
        <span
          aria-hidden
          data-timeline-dot={p.tone}
          className="inline-block size-1.5 shrink-0 rounded-full"
        />
      )}
      <span className="truncate">{p.label}</span>
    </Badge>
  )
}

export function TimelineEnvelope(p: Box & { surface?: TimelineSurface; dataSlot?: string }) {
  return (
    <div
      data-slot={p.dataSlot}
      data-timeline-surface={p.surface ?? 'paper'}
      className={cn('flex min-w-0 flex-col', p.className)}
    >
      {p.children}
    </div>
  )
}

export type TimelineTaskSurfaceProps = {
  title: string
  author?: string | null
  assignees?: readonly string[]
  dueLabel?: string | null
  note?: string | null
  status?: TaskStatus
  result?: string | null
  reason?: string | null
  isDelegated?: boolean
  overdueDays?: number
  surface?: 'auto' | 'paper' | 'plain'
  dossier?: TimelineDossierRef
  completeEnabled?: boolean
  saving?: boolean
  onComplete?: () => void
  trailing?: ReactNode
  footer?: ReactNode
  expandable?: boolean
}

export function TimelineTaskSurface(p: TimelineTaskSurfaceProps) {
  const {
    assignees = [],
    status = 'ouvert',
    isDelegated = false,
    overdueDays = 0,
    surface = 'auto'
  } = p
  const isOpen = status === 'ouvert'
  const isOverdue = isOpen && overdueDays > 0
  const authorId = p.author?.trim() || null
  const hasAssignee = Boolean(assignees[0]?.trim())
  const prose = [p.note, p.result, p.reason].filter((t): t is string => Boolean(t?.trim()))
  const resolved: TimelineSurface | 'plain' =
    surface === 'plain'
      ? 'plain'
      : isOverdue
        ? 'overdue'
        : isOpen && isDelegated
          ? 'delegated'
          : surface === 'paper' || !isOpen
            ? 'paper'
            : 'plain'

  const lead =
    isOpen && isDelegated ? (
      <span
        aria-hidden
        data-timeline-pill="delegated"
        className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-sm"
      >
        <ArrowUpRight className="size-3" />
      </span>
    ) : isOpen && p.completeEnabled ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={p.saving || !p.onComplete}
        aria-label="Action à faire"
        className="mt-0.5 size-4 shrink-0"
        onPointerDown={stopProp()}
        onClick={stopProp(p.onComplete)}
      >
        <Square
          aria-hidden
          data-timeline-accent={isOverdue ? 'crimson' : undefined}
          className="size-4"
        />
      </Button>
    ) : (
      <span
        aria-hidden
        className="text-muted-foreground mt-0.5 inline-flex size-4 shrink-0 items-center justify-center"
      >
        <Square className="size-4" />
      </span>
    )

  const pill: readonly [TimelineTone, string, boolean] | null = isOverdue
    ? ['crimson', `En retard · ${overdueDays} j`, false]
    : status === 'termine'
      ? ['emerald', 'Réalisée', true]
      : status === 'ignore'
        ? ['stone', 'Ignorée', true]
        : null

  const content = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {lead}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            {isOpen && isDelegated && (
              <span
                data-timeline-pill="delegated"
                className="inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs leading-4 font-medium"
              >
                Déléguée
              </span>
            )}
            <p
              data-timeline-ink={isDelegated ? 'prose' : 'primary'}
              className={cn(
                'm-0 min-w-0 flex-1 text-sm leading-5 break-words whitespace-pre-wrap',
                isDelegated ? 'font-medium' : 'font-semibold'
              )}
            >
              {p.title}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {pill && <TimelineStatusPill tone={pill[0]} label={pill[1]} dot={pill[2]} />}
          {p.dossier && <DossierLabel dossier={p.dossier} />}
          {p.trailing}
        </div>
      </div>

      {(authorId || hasAssignee || p.dueLabel || prose.length > 0 || p.footer) && (
        <div className="flex min-w-0 flex-col gap-1.5 ps-6">
          {(authorId || hasAssignee || p.dueLabel) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-4">
              {(authorId || hasAssignee) && (
                <span className="inline-flex flex-wrap items-center gap-1">
                  {authorId && <CollaboratorChip identity={authorId} compact />}
                  {authorId && hasAssignee && (
                    <ArrowRight
                      data-timeline-ink="whisper"
                      className="size-3 shrink-0"
                      aria-hidden
                    />
                  )}
                  {assignees.map((a) => (
                    <CollaboratorChip key={a} identity={a} compact />
                  ))}
                </span>
              )}
              {p.dueLabel && (
                <Badge variant="secondary">
                  <Calendar data-icon="inline-start" aria-hidden />
                  <span className="tabular-nums">{p.dueLabel}</span>
                </Badge>
              )}
            </div>
          )}
          {prose.map((text, i) => (
            <TimelineProse key={i} text={text} expandable={p.expandable ?? false} />
          ))}
          {p.footer}
        </div>
      )}
    </div>
  )

  return resolved === 'plain' ? (
    <div className="min-w-0 px-0.5 py-0.5">{content}</div>
  ) : (
    <TimelineEnvelope
      surface={resolved}
      dataSlot="timeline-task"
      className={resolved === 'delegated' ? 'px-3.5 py-2' : 'px-3.5 py-2.5'}
    >
      {content}
    </TimelineEnvelope>
  )
}

export function TimelineVerdictBanner(p: {
  tone: TimelineTone
  label: string
  segments?: readonly TimelineTone[]
  meta?: ReactNode
}) {
  return (
    <div
      data-timeline-wash={p.tone}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          data-timeline-dot={p.tone}
          className="inline-block size-2 shrink-0 rounded-full"
        />
        <span className="text-xs leading-4 font-semibold tracking-wide uppercase">{p.label}</span>
        {p.segments && p.segments.length > 0 && (
          <span className="ms-1 inline-flex items-center gap-0.5" aria-hidden>
            {p.segments.map((t, i) => (
              <span key={i} data-timeline-dot={t} className="inline-block h-1 w-2.5 rounded-full" />
            ))}
          </span>
        )}
      </div>
      {p.meta && (
        <span className="shrink-0 text-xs leading-4 font-medium tabular-nums opacity-80">
          {p.meta}
        </span>
      )}
    </div>
  )
}

export function TimelineEnvelopeHead(p: {
  title: ReactNode
  subtitle?: ReactNode
  code?: string | null
  right?: ReactNode
  divider?: boolean
}) {
  return (
    <div
      data-timeline-divider={p.divider ? '' : undefined}
      className="flex min-w-0 items-start justify-between gap-3 px-4 py-2.5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <TimelineInk voice="title" className="min-w-0 break-words">
            {p.title}
          </TimelineInk>
          {p.code && (typeof p.title !== 'string' || p.code !== p.title) && (
            <TimelineInk voice="code" ink="whisper" className="shrink-0">
              {p.code}
            </TimelineInk>
          )}
        </div>
        {p.subtitle && (
          <TimelineInk ink="meta" className="min-w-0 text-xs leading-4 break-words">
            {p.subtitle}
          </TimelineInk>
        )}
      </div>
      {p.right && <div className="flex shrink-0 items-center gap-1.5">{p.right}</div>}
    </div>
  )
}

export function TimelineSection(p: Box & { divider?: boolean; dashed?: boolean }) {
  return (
    <div
      data-timeline-divider={p.divider ? (p.dashed ? 'dashed' : '') : undefined}
      className={cn('px-4 py-3', p.className)}
    >
      {p.children}
    </div>
  )
}

export function TimelineEnvelopeFoot(p: {
  left?: ReactNode
  right?: ReactNode
  children?: ReactNode
}) {
  return (
    <div
      data-timeline-footer=""
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
    >
      {p.children ?? (
        <>
          <div className="flex min-w-0 items-center gap-2">{p.left}</div>
          {p.right && (
            <TimelineInk ink="whisper" className="shrink-0 text-xs leading-4 tabular-nums">
              {p.right}
            </TimelineInk>
          )}
        </>
      )}
    </div>
  )
}

export function TimelinePaperCard(p: {
  surface?: TimelineSurface
  banner?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  code?: string | null
  right?: ReactNode
  showHead?: boolean
  extra?: ReactNode
  body?: string | null
  expandable?: boolean
  foot?: ReactNode
}) {
  return (
    <TimelineEnvelope surface={p.surface ?? 'paper'}>
      {p.banner}
      {(p.showHead ?? true) && (
        <TimelineEnvelopeHead title={p.title} subtitle={p.subtitle} code={p.code} right={p.right} />
      )}
      {p.extra}
      {p.body && (
        <TimelineSection divider={p.showHead ?? true}>
          <TimelineProse text={p.body} expandable={p.expandable ?? true} />
        </TimelineSection>
      )}
      {p.foot}
    </TimelineEnvelope>
  )
}

export function TimelineFactGrid(p: {
  items: readonly TimelineFactItem[]
  columns?: 2 | 3 | 4
  divider?: boolean
}) {
  if (p.items.length === 0) return null
  const cols = p.columns === 4 ? 'grid-cols-4' : p.columns === 3 ? 'grid-cols-3' : 'grid-cols-2'
  return (
    <dl
      data-timeline-divider={p.divider ? '' : undefined}
      className={cn('m-0 grid gap-x-4 gap-y-2.5 px-4 py-3', cols)}
    >
      {p.items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-col gap-0.5">
          <dt data-timeline-voice="kicker" className="m-0">
            {item.label}
          </dt>
          <dd
            data-timeline-voice={item.mono ? 'code' : 'data'}
            data-timeline-ink={item.tone ? undefined : 'primary'}
            data-timeline-accent={item.tone}
            className="m-0 min-w-0 font-medium break-words"
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function TimelineProse(p: { text: string; expandable?: boolean; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const expandable = p.expandable ?? true
  const all = communicationBodyParagraphs(p.text)
  if (all.length === 0) return null
  const preview = previewTimelineCommunicationParagraphs(all)
  const paragraphs = expanded || !preview.truncated ? all : preview.paragraphs
  const canToggle = expandable && preview.truncated
  return (
    <div
      id={canToggle ? bodyId : undefined}
      className={cn('flex min-w-0 flex-col gap-1.5', p.className)}
    >
      {paragraphs.map((paragraph, i) => (
        <p
          key={`${i}-${paragraph.slice(0, 16)}`}
          data-timeline-voice="prose"
          className="m-0 min-w-0 break-words"
        >
          <MentionText text={paragraph} inline className="text-pretty" />
          {i === paragraphs.length - 1 && !expandable && preview.truncated ? '…' : null}
        </p>
      ))}
      {canToggle && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mt-0.5 w-fit"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={stopProp(() => setExpanded((o) => !o))}
        >
          {expanded ? 'Réduire' : 'Afficher la suite'}
        </Button>
      )}
    </div>
  )
}

export function TimelineAttachmentTile(p: {
  label: string
  meta?: string
  actionLabel?: string
  onOpen: () => void
}) {
  return (
    <div
      data-timeline-attachment=""
      className="flex min-w-0 items-center justify-between gap-3 px-3 py-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-col">
          <TimelineInk voice="data" ink="primary" className="truncate font-medium">
            {p.label}
          </TimelineInk>
          {p.meta && (
            <TimelineInk ink="whisper" className="truncate text-xs leading-4">
              {p.meta}
            </TimelineInk>
          )}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="shrink-0"
        onClick={stopProp(p.onOpen)}
      >
        {p.actionLabel ?? 'Ouvrir le PDF'}
      </Button>
    </div>
  )
}
