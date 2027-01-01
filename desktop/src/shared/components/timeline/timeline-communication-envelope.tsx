import type { Activity } from '@pierre/shared/activities'
import { ArrowDownLeft, ArrowUpRight, CircleAlert, FileText, ShieldCheck } from 'lucide-react'

import { Badge } from '@/shared/components/ui/badge'
import {
  displayTimelineCommunicationBody,
  OUTBOUND_STATUS_META,
  parseTimelineCommunication
} from '@/shared/lib/timeline/timeline-communication'

import {
  TimelineEnvelope,
  TimelineEnvelopeFoot,
  TimelineEnvelopeHead,
  TimelineInk,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill
} from './timeline-envelope'

export function TimelineCommunicationEnvelope(p: {
  row: Activity
  expandable: boolean
  preview?: boolean
}) {
  const { row, expandable, preview = false } = p
  const parsed = parseTimelineCommunication(row)
  if (!parsed) return null

  const cleanBody = displayTimelineCommunicationBody(parsed.body, parsed.subject).trim()
  const isOut = row.type === 'message_sortant'
  const isAutoReply =
    row.type === 'message_entrant' && row.details?.est_reponse_automatique === true
  const statusMeta = isOut ? OUTBOUND_STATUS_META[row.status] : null
  const fail = statusMeta?.[3] && isOut ? (row.details.motif_echec ?? null) : null
  const fallback = isOut ? (row.details.bascule_depuis ?? null) : null
  const consent = isOut ? (row.details.consentement ?? null) : null
  const docName = isOut ? (row.details.document?.nom ?? null) : null
  const extraDoc = docName && docName !== parsed.subject ? docName : null
  const recipient = isOut && !parsed.imported && row.recipient ? row.recipient : null

  const showHeader = Boolean(
    parsed.subject || (!preview && recipient) || statusMeta || isAutoReply || parsed.imported
  )
  const hasFooter = !preview && Boolean(fail || fallback || consent || extraDoc)
  const showChoices = !preview && parsed.choices.length > 0
  if (!showHeader && !cleanBody && !showChoices && !hasFooter) return null

  const DirIcon = isOut ? ArrowUpRight : ArrowDownLeft
  return (
    <TimelineEnvelope surface="paper" dataSlot="timeline-communication">
      {showHeader && (
        <TimelineEnvelopeHead
          title={
            parsed.subject ?? (
              <span className="inline-flex items-center gap-1.5">
                <DirIcon className="size-3.5 shrink-0" data-timeline-ink="whisper" aria-hidden />
                <span>{isOut ? 'Message sortant' : 'Message entrant'}</span>
              </span>
            )
          }
          subtitle={!preview && recipient ? `À ${recipient}` : undefined}
          right={
            <>
              {isAutoReply && <TimelineStatusPill tone="stone" label="Réponse auto" />}
              {!isOut && parsed.imported && <TimelineStatusPill tone="stone" label="Importé" />}
              {statusMeta && <TimelineStatusPill tone={statusMeta[2]} label={statusMeta[1]} dot />}
            </>
          }
        />
      )}
      {(cleanBody || showChoices) && (
        <TimelineSection divider={showHeader} className="flex flex-col gap-2.5">
          {cleanBody && <TimelineProse text={cleanBody} expandable={expandable} />}
          {showChoices && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Choix proposés">
              {parsed.choices.map((c) => (
                <li key={c} className="m-0 min-w-0">
                  <Badge variant="secondary">{c}</Badge>
                </li>
              ))}
            </ul>
          )}
        </TimelineSection>
      )}
      {hasFooter && (
        <TimelineEnvelopeFoot>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {fail && (
              <div className="flex min-w-0 items-start gap-1.5">
                <CircleAlert
                  data-timeline-accent="crimson"
                  className="mt-0.5 size-3.5 shrink-0"
                  aria-hidden
                />
                <TimelineInk voice="data" ink="primary" className="text-pretty">
                  {fail}
                </TimelineInk>
              </div>
            )}
            {fallback && (
              <TimelineInk ink="meta" className="text-xs leading-4">
                Bascule automatique depuis RCS
              </TimelineInk>
            )}
            {extraDoc && (
              <TimelineInk
                ink="meta"
                className="inline-flex items-center gap-1.5 text-xs leading-4"
              >
                <FileText className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{extraDoc}</span>
              </TimelineInk>
            )}
            {consent && (
              <TimelineInk
                ink="whisper"
                className="inline-flex items-center gap-1.5 text-xs leading-4"
              >
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                <span>{`Consentement ${consent.reference} (${consent.source})`}</span>
              </TimelineInk>
            )}
          </div>
        </TimelineEnvelopeFoot>
      )}
    </TimelineEnvelope>
  )
}
