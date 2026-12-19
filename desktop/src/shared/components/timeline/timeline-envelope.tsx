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
import type { TaskStatus } from '@/shared/types/activities'

import { actorDisplayName, TimelineActorAvatar } from './timeline-actor-avatar'

export type TimelineTone = 'emerald' | 'cobalt' | 'amber' | 'crimson' | 'stone'
export type TimelineSurface = 'paper' | 'note' | 'ai' | 'muted' | 'overdue' | 'delegated'
export type TimelineWeight = 'line' | 'voice' | 'envelope'

export type TimelineDossierRef = {
  moduleLabel?: string
  refCode?: string | null
  hoverAction?: boolean
}

/**
 * Root container for any Swiss Editorial timeline stream.
 * Pass `compact` in narrow 24rem drawers (Activity / Home) to stack dates inline.
 */
export function TimelineStream({
  children,
  compact = false,
  register = 'default',
  className
}: {
  children: ReactNode
  compact?: boolean
  register?: 'default' | 'quiet'
  className?: string
}) {
  return (
    <div
      data-timeline-stream={compact ? 'compact' : 'full'}
      data-timeline-register={register === 'quiet' ? 'quiet' : undefined}
      className={cn('flex min-w-0 flex-col', className)}
    >
      {children}
    </div>
  )
}

/**
 * Swiss 2-column ledger row:
 * - Left (64px): right-aligned chronological gutter (`30 nov.` shown once per calendar day + optional clock `15h12`)
 * - Right (1fr): razor-aligned narrative column
 * Automatically collapses into a single column when inside `<TimelineStream compact>`.
 */
export function TimelineSwissRow({
  dateTime,
  dateLabel,
  gutterDayLabel,
  gutterTone = 'default',
  weight = 'envelope',
  showDay = true,
  newDay = false,
  highlight = false,
  compact = false,
  onActivate,
  className,
  dataTimelineId,
  dataActivityId,
  children
}: {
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
  className?: string
  dataTimelineId?: string
  dataActivityId?: string | number
  children: ReactNode
}) {
  const gutter = formatTimelineGutterDate(dateTime)
  const spacingClass =
    weight === 'envelope'
      ? 'pb-4 last:pb-0'
      : weight === 'voice'
        ? 'pb-3.5 last:pb-0'
        : 'pb-1.5 last:pb-0'

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!onActivate) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onActivate()
  }

  return (
    <div
      data-timeline-row=""
      data-timeline-weight={weight}
      data-timeline-new-day={newDay ? 'true' : undefined}
      data-timeline-highlight={highlight ? 'true' : undefined}
      data-timeline-id={dataTimelineId}
      data-activity-id={dataActivityId}
      role={onActivate ? 'button' : undefined}
      tabIndex={onActivate ? 0 : undefined}
      onClick={onActivate}
      onKeyDown={onActivate ? handleKeyDown : undefined}
      className={cn(
        'group relative min-w-0',
        newDay && 'pt-2.5',
        spacingClass,
        onActivate && 'cursor-pointer',
        className
      )}
    >
      {!compact ? (
        <time
          data-timeline-gutter=""
          dateTime={dateTime}
          title={dateLabel ?? gutter.full}
          className="flex shrink-0 flex-col select-none"
        >
          {showDay ? (
            <span
              data-timeline-ink={
                gutterTone === 'today' ? 'primary' : gutterTone === 'default' ? 'meta' : undefined
              }
              data-timeline-accent={gutterTone === 'overdue' ? 'crimson' : undefined}
              className={cn(
                'text-xs leading-5',
                gutterTone === 'default' ? 'font-medium' : 'font-semibold'
              )}
            >
              {gutterDayLabel ?? gutter.day}
            </span>
          ) : null}
          {gutter.time ? (
            <span data-timeline-ink="whisper" className="text-xs leading-4">
              {gutter.time}
            </span>
          ) : null}
        </time>
      ) : null}
      <div className="flex min-w-0 flex-col">{children}</div>
    </div>
  )
}

function TimelineFlowActor({ actor }: { actor: ParsedActivityAuthor }) {
  if (actor.kind === 'user' || actor.kind === 'agent') {
    return <CollaboratorChip identity={actor.kind === 'agent' ? '@agent' : actor.id} compact />
  }
  return <Badge variant="secondary">{actorDisplayName(actor)}</Badge>
}

function TimelineDossierLabel({ dossier }: { dossier: TimelineDossierRef }) {
  const label = [dossier.moduleLabel, dossier.refCode].filter(Boolean)
  if (label.length === 0) return null

  return (
    <span className="inline-flex shrink-0 items-center">
      <span
        data-timeline-ink="meta"
        className={cn(
          'inline-flex items-center gap-1 text-xs leading-4 whitespace-nowrap',
          dossier.hoverAction && 'group-hover:hidden'
        )}
      >
        {dossier.moduleLabel ? <span>{dossier.moduleLabel}</span> : null}
        {dossier.moduleLabel && dossier.refCode ? <span>·</span> : null}
        {dossier.refCode ? (
          <span data-timeline-voice="code" data-timeline-ink="prose">
            {dossier.refCode}
          </span>
        ) : null}
        <ArrowUpRight className="size-3 shrink-0" aria-hidden />
      </span>
      {dossier.hoverAction ? (
        <span className="bg-foreground text-background hidden items-center gap-1 rounded-sm px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap group-hover:inline-flex">
          <span>Ouvrir</span>
          {dossier.refCode ? <span data-timeline-voice="code">{dossier.refCode}</span> : null}
          <ArrowRight className="size-3 shrink-0" aria-hidden />
        </span>
      ) : null}
    </span>
  )
}

/**
 * Single-line narrative actor header for human / AI activities.
 * Keeps actor identity crisp (`Ink 1` medium) and action verb calm (`Ink 3` regular).
 */
export function TimelineActorHeader({
  actor,
  verb,
  to,
  unread = false,
  onMarkUnread,
  dossier,
  provenance,
  inlineDate,
  right,
  className
}: {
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
  const actorName = actorDisplayName(actor)
  const recipientActor = typeof to === 'string' ? parseActivityAuthor(to) : (to ?? null)

  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      {unread ? (
        <span aria-label="Non lu" className="bg-primary size-1.5 shrink-0 rounded-full" />
      ) : null}
      {recipientActor ? (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1">
            <TimelineFlowActor actor={actor} />
            <ArrowRight data-timeline-ink="whisper" className="size-3 shrink-0" aria-hidden />
            <TimelineFlowActor actor={recipientActor} />
          </span>
          {verb ? (
            <span data-timeline-ink="meta" className="min-w-0 truncate text-xs leading-5">
              {verb}
            </span>
          ) : null}
        </div>
      ) : (
        <>
          <TimelineActorAvatar actor={actor} size="xs" />
          <p className="min-w-0 flex-1 truncate text-xs leading-5">
            <span data-timeline-ink="primary" className="font-medium">
              {actorName}
            </span>
            {verb ? (
              <span data-timeline-ink="meta" className="ms-1 font-normal">
                {verb}
              </span>
            ) : null}
          </p>
        </>
      )}
      {!unread && onMarkUnread ? (
        <span className="ease-pierre-out shrink-0 opacity-0 transition-opacity duration-160 focus-within:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="Marquer comme non lue"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onMarkUnread()
            }}
          >
            Non lu
          </Button>
        </span>
      ) : null}
      {dossier ? <TimelineDossierLabel dossier={dossier} /> : null}
      {provenance ? (
        <span data-timeline-ink="whisper" className="shrink-0 truncate text-xs leading-4">
          {provenance}
        </span>
      ) : null}
      {inlineDate ? (
        <span data-timeline-ink="whisper" className="shrink-0 text-xs leading-4 tabular-nums">
          {inlineDate}
        </span>
      ) : null}
      {right}
    </div>
  )
}

/**
 * Bijective OKLCH status capsule (`emerald` / `cobalt` / `amber` / `crimson` / `stone`).
 */
export function TimelineStatusPill({
  tone,
  label,
  dot = false
}: {
  tone: TimelineTone
  label: string
  dot?: boolean
}) {
  return (
    <Badge data-pill-tone={tone}>
      {dot ? (
        <span
          aria-hidden
          data-timeline-dot={tone}
          className="inline-block size-1.5 shrink-0 rounded-full"
        />
      ) : null}
      <span className="truncate">{label}</span>
    </Badge>
  )
}

/**
 * Canonical surface container for Poids 2 (`note` / `ai`) and Poids 3 (`paper` / `muted` / `overdue` / `delegated`).
 */
export function TimelineEnvelope({
  surface = 'paper',
  dataSlot,
  className,
  children
}: {
  surface?: TimelineSurface
  dataSlot?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      data-slot={dataSlot}
      data-timeline-surface={surface}
      className={cn('flex min-w-0 flex-col', className)}
    >
      {children}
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

/**
 * Single visual rendering for a task across the entire app:
 * - HomeView / ActivityPanel (`Mon fil`),
 * - OpenActionsCard (all 4 right Inspectors · À faire),
 * - ActivityTimelineEvent (`case 'tache'`).
 */
export function TimelineTaskSurface({
  title,
  author,
  assignees = [],
  dueLabel,
  note,
  status = 'ouvert',
  result,
  reason,
  isDelegated = false,
  overdueDays = 0,
  surface = 'auto',
  dossier,
  completeEnabled = false,
  saving = false,
  onComplete,
  trailing,
  footer,
  expandable = false
}: TimelineTaskSurfaceProps) {
  const isOpen = status === 'ouvert'
  const isOverdue = isOpen && overdueDays > 0
  const authorId = author?.trim() || null
  const primaryAssignee = assignees[0]?.trim() || null
  const proseBlocks = [note, result, reason].filter((text): text is string =>
    Boolean(text && text.trim())
  )

  const resolvedSurface: TimelineSurface | 'plain' =
    surface === 'plain'
      ? 'plain'
      : isOverdue
        ? 'overdue'
        : isOpen && isDelegated
          ? 'delegated'
          : surface === 'paper' || !isOpen
            ? 'paper'
            : 'plain'

  const content = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {isOpen && isDelegated ? (
            <span
              aria-hidden
              data-timeline-pill="delegated"
              className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-sm"
            >
              <ArrowUpRight className="size-3" />
            </span>
          ) : isOpen && completeEnabled ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={saving || !onComplete}
              aria-label="Action à faire"
              className="mt-0.5 size-4 shrink-0"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onComplete?.()
              }}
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
          )}

          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            {isOpen && isDelegated ? (
              <span
                data-timeline-pill="delegated"
                className="inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs leading-4 font-medium"
              >
                Déléguée
              </span>
            ) : null}
            <p
              data-timeline-ink={isDelegated ? 'prose' : 'primary'}
              className={cn(
                'm-0 min-w-0 flex-1 text-sm leading-5 break-words whitespace-pre-wrap',
                isDelegated ? 'font-medium' : 'font-semibold'
              )}
            >
              {title}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isOverdue ? (
            <TimelineStatusPill tone="crimson" label={`En retard · ${overdueDays} j`} />
          ) : status === 'termine' ? (
            <TimelineStatusPill tone="emerald" label="Réalisée" dot />
          ) : status === 'ignore' ? (
            <TimelineStatusPill tone="stone" label="Ignorée" dot />
          ) : null}
          {dossier ? <TimelineDossierLabel dossier={dossier} /> : null}
          {trailing}
        </div>
      </div>

      {authorId || primaryAssignee || dueLabel || proseBlocks.length > 0 || footer ? (
        <div className="flex min-w-0 flex-col gap-1.5 ps-6">
          {authorId || primaryAssignee || dueLabel ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-4">
              {authorId || primaryAssignee ? (
                <span className="inline-flex flex-wrap items-center gap-1">
                  {authorId ? <CollaboratorChip identity={authorId} compact /> : null}
                  {authorId && primaryAssignee ? (
                    <ArrowRight
                      data-timeline-ink="whisper"
                      className="size-3 shrink-0"
                      aria-hidden
                    />
                  ) : null}
                  {assignees.map((assignee) => (
                    <CollaboratorChip key={assignee} identity={assignee} compact />
                  ))}
                </span>
              ) : null}
              {dueLabel ? (
                <Badge variant="secondary">
                  <Calendar data-icon="inline-start" aria-hidden />
                  <span className="tabular-nums">{dueLabel}</span>
                </Badge>
              ) : null}
            </div>
          ) : null}

          {proseBlocks.map((text, index) => (
            <TimelineProse key={index} text={text} expandable={expandable} />
          ))}

          {footer}
        </div>
      ) : null}
    </div>
  )

  if (resolvedSurface === 'plain') {
    return <div className="min-w-0 px-0.5 py-0.5">{content}</div>
  }

  return (
    <TimelineEnvelope
      surface={resolvedSurface}
      dataSlot="timeline-task"
      className={resolvedSurface === 'delegated' ? 'px-3.5 py-2' : 'px-3.5 py-2.5'}
    >
      {content}
    </TimelineEnvelope>
  )
}

/**
 * Inverted-pyramid verdict banner (`L ~ 0.97` semantic wash + optional 5-segment micro-gauge).
 */
export function TimelineVerdictBanner({
  tone,
  label,
  segments,
  meta
}: {
  tone: TimelineTone
  label: string
  segments?: readonly TimelineTone[]
  meta?: ReactNode
}) {
  return (
    <div
      data-timeline-wash={tone}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          data-timeline-dot={tone}
          className="inline-block size-2 shrink-0 rounded-full"
        />
        <span className="text-xs leading-4 font-semibold tracking-wide uppercase">{label}</span>
        {segments && segments.length > 0 ? (
          <span className="ms-1 inline-flex items-center gap-0.5" aria-hidden>
            {segments.map((segTone, index) => (
              <span
                key={index}
                data-timeline-dot={segTone}
                className="inline-block h-1 w-2.5 rounded-full"
              />
            ))}
          </span>
        ) : null}
      </div>
      {meta ? (
        <span className="shrink-0 text-xs leading-4 font-medium tabular-nums opacity-80">
          {meta}
        </span>
      ) : null}
    </div>
  )
}

/** Primary headline band inside a paper envelope. */
export function TimelineEnvelopeHead({
  title,
  subtitle,
  code,
  right,
  divider = false
}: {
  title: ReactNode
  subtitle?: ReactNode
  code?: string | null
  right?: ReactNode
  divider?: boolean
}) {
  const showCode = Boolean(code && (typeof title !== 'string' || code !== title))
  return (
    <div
      data-timeline-divider={divider ? '' : undefined}
      className="flex min-w-0 items-start justify-between gap-3 px-4 py-2.5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span data-timeline-voice="title" className="min-w-0 break-words">
            {title}
          </span>
          {showCode ? (
            <span data-timeline-voice="code" data-timeline-ink="whisper" className="shrink-0">
              {code}
            </span>
          ) : null}
        </div>
        {subtitle ? (
          <span data-timeline-ink="meta" className="min-w-0 text-xs leading-4 break-words">
            {subtitle}
          </span>
        ) : null}
      </div>
      {right ? <div className="flex shrink-0 items-center gap-1.5">{right}</div> : null}
    </div>
  )
}

/** Internal envelope section with subtle hairline separation. */
export function TimelineSection({
  divider = false,
  dashed = false,
  className,
  children
}: {
  divider?: boolean
  dashed?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      data-timeline-divider={divider ? (dashed ? 'dashed' : '') : undefined}
      className={cn('px-4 py-3', className)}
    >
      {children}
    </div>
  )
}

/** Subtle footer band for primary artifact actions (left) and supporting metadata (right). */
export function TimelineEnvelopeFoot({
  left,
  right,
  children
}: {
  left?: ReactNode
  right?: ReactNode
  children?: ReactNode
}) {
  return (
    <div
      data-timeline-footer=""
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
    >
      {children ?? (
        <>
          <div className="flex min-w-0 items-center gap-2">{left}</div>
          {right ? (
            <span data-timeline-ink="whisper" className="shrink-0 text-xs leading-4 tabular-nums">
              {right}
            </span>
          ) : null}
        </>
      )}
    </div>
  )
}

export type TimelineFactItem = {
  label: string
  value: ReactNode
  tone?: TimelineTone
  mono?: boolean
}

/** Kicker-above-value structured fact grid (for Collecte / Campagne). */
export function TimelineFactGrid({
  items,
  columns = 2,
  divider = false
}: {
  items: readonly TimelineFactItem[]
  columns?: 2 | 3 | 4
  divider?: boolean
}) {
  if (items.length === 0) return null
  const gridClass = columns === 4 ? 'grid-cols-4' : columns === 3 ? 'grid-cols-3' : 'grid-cols-2'

  return (
    <dl
      data-timeline-divider={divider ? '' : undefined}
      className={cn('m-0 grid gap-x-4 gap-y-2.5 px-4 py-3', gridClass)}
    >
      {items.map((item) => (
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

/**
 * Human speech & message prose in Geist Serif (`15px / 23px`, warm `Ink 2`).
 * Collapses cleanly past 240 chars with a real shadcn Button (zero raw `<button>`).
 */
export function TimelineProse({
  text,
  expandable = true,
  className
}: {
  text: string
  expandable?: boolean
  className?: string
}) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const allParagraphs = communicationBodyParagraphs(text)
  if (allParagraphs.length === 0) return null

  const preview = previewTimelineCommunicationParagraphs(allParagraphs)
  const paragraphs = expanded || !preview.truncated ? allParagraphs : preview.paragraphs
  const canToggle = expandable && preview.truncated
  const showEllipsis = !expandable && preview.truncated

  return (
    <div
      id={canToggle ? bodyId : undefined}
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
    >
      {paragraphs.map((paragraph, index) => {
        const last = index === paragraphs.length - 1
        return (
          <p
            key={`${index}-${paragraph.slice(0, 16)}`}
            data-timeline-voice="prose"
            className="m-0 min-w-0 break-words"
          >
            <MentionText text={paragraph} inline className="text-pretty" />
            {last && showEllipsis ? '…' : null}
          </p>
        )
      })}
      {canToggle ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mt-0.5 w-fit"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={(event) => {
            event.stopPropagation()
            setExpanded((open) => !open)
          }}
        >
          {expanded ? 'Réduire' : 'Afficher la suite'}
        </Button>
      ) : null}
    </div>
  )
}

/** Tactile PDF/document attachment strip inside an envelope. */
export function TimelineAttachmentTile({
  label,
  meta,
  actionLabel = 'Ouvrir le PDF',
  onOpen
}: {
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
          <span
            data-timeline-voice="data"
            data-timeline-ink="primary"
            className="truncate font-medium"
          >
            {label}
          </span>
          {meta ? (
            <span data-timeline-ink="whisper" className="truncate text-xs leading-4">
              {meta}
            </span>
          ) : null}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="shrink-0"
        onClick={(event) => {
          event.stopPropagation()
          onOpen()
        }}
      >
        {actionLabel}
      </Button>
    </div>
  )
}
