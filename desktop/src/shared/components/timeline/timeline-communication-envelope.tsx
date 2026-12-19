import { ArrowDownLeft, ArrowUpRight, CircleAlert, FileText, ShieldCheck } from 'lucide-react'

import { Badge } from '@/shared/components/ui/badge'
import {
  displayTimelineCommunicationBody,
  parseTimelineCommunication
} from '@/shared/lib/timeline/timeline-communication'
import { type Activity, type OutboundStatus } from '@/shared/types/activities'

import {
  TimelineEnvelope,
  TimelineEnvelopeFoot,
  TimelineEnvelopeHead,
  TimelineProse,
  TimelineSection,
  TimelineStatusPill,
  type TimelineTone
} from './timeline-envelope'

function outboundStatusMeta(status: OutboundStatus): { tone: TimelineTone; label: string } {
  switch (status) {
    case 'lu':
      return { tone: 'emerald', label: 'Lu' }
    case 'distribue':
      return { tone: 'emerald', label: 'Livré' }
    case 'envoye':
      return { tone: 'cobalt', label: 'Envoyé' }
    case 'soumis':
      return { tone: 'cobalt', label: 'En transit' }
    case 'echoue':
      return { tone: 'crimson', label: 'Échoué' }
    case 'impossible':
      return { tone: 'crimson', label: 'Impossible' }
    case 'importe':
      return { tone: 'stone', label: 'Importé' }
    case 'hors_envoi':
      return { tone: 'stone', label: 'Hors envoi' }
  }
}

export function TimelineCommunicationEnvelope({
  row,
  expandable,
  preview = false
}: {
  row: Activity
  expandable: boolean
  preview?: boolean
}) {
  const parsed = parseTimelineCommunication(row)
  if (!parsed) return null

  const cleanBody = displayTimelineCommunicationBody(parsed.body, parsed.subject).trim()
  const isOutbound = row.type === 'message_sortant'
  const isAutoReply =
    row.type === 'message_entrant' && row.details?.est_reponse_automatique === true
  const statusPill = isOutbound ? outboundStatusMeta(row.status) : null
  const failureReason =
    isOutbound && (row.status === 'echoue' || row.status === 'impossible')
      ? (row.details.motif_echec ?? null)
      : null
  const fallbackFrom = isOutbound ? (row.details.bascule_depuis ?? null) : null
  const consent = isOutbound ? (row.details.consentement ?? null) : null
  const documentName = isOutbound ? (row.details.document?.nom ?? null) : null
  const recipientDisplay = isOutbound && !parsed.imported && row.recipient ? row.recipient : null

  const showHeader = Boolean(
    parsed.subject || (!preview && recipientDisplay) || statusPill || isAutoReply || parsed.imported
  )
  const hasFooter =
    !preview &&
    Boolean(
      failureReason || fallbackFrom || consent || (documentName && documentName !== parsed.subject)
    )

  if (!showHeader && !cleanBody && (preview || parsed.choices.length === 0) && !hasFooter) {
    return null
  }

  return (
    <TimelineEnvelope surface="paper" dataSlot="timeline-communication">
      {showHeader ? (
        <TimelineEnvelopeHead
          title={
            parsed.subject ? (
              parsed.subject
            ) : (
              <span className="inline-flex items-center gap-1.5">
                {isOutbound ? (
                  <ArrowUpRight
                    className="size-3.5 shrink-0"
                    data-timeline-ink="whisper"
                    aria-hidden
                  />
                ) : (
                  <ArrowDownLeft
                    className="size-3.5 shrink-0"
                    data-timeline-ink="whisper"
                    aria-hidden
                  />
                )}
                <span>{isOutbound ? 'Message sortant' : 'Message entrant'}</span>
              </span>
            )
          }
          subtitle={!preview && recipientDisplay ? `À ${recipientDisplay}` : undefined}
          right={
            <>
              {isAutoReply ? <TimelineStatusPill tone="stone" label="Réponse auto" /> : null}
              {!isOutbound && parsed.imported ? (
                <TimelineStatusPill tone="stone" label="Importé" />
              ) : null}
              {statusPill ? (
                <TimelineStatusPill tone={statusPill.tone} label={statusPill.label} dot />
              ) : null}
            </>
          }
        />
      ) : null}

      {cleanBody || (!preview && parsed.choices.length > 0) ? (
        <TimelineSection divider={showHeader} className="flex flex-col gap-2.5">
          {cleanBody ? <TimelineProse text={cleanBody} expandable={expandable} /> : null}
          {!preview && parsed.choices.length > 0 ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Choix proposés">
              {parsed.choices.map((choice) => (
                <li key={choice} className="m-0 min-w-0">
                  <Badge variant="secondary">{choice}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </TimelineSection>
      ) : null}

      {hasFooter ? (
        <TimelineEnvelopeFoot>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {failureReason ? (
              <div className="flex min-w-0 items-start gap-1.5">
                <CircleAlert
                  data-timeline-accent="crimson"
                  className="mt-0.5 size-3.5 shrink-0"
                  aria-hidden
                />
                <span
                  data-timeline-voice="data"
                  data-timeline-ink="primary"
                  className="text-pretty"
                >
                  {failureReason}
                </span>
              </div>
            ) : null}
            {fallbackFrom ? (
              <span data-timeline-ink="meta" className="text-xs leading-4">
                Bascule automatique depuis RCS
              </span>
            ) : null}
            {documentName && documentName !== parsed.subject ? (
              <span
                data-timeline-ink="meta"
                className="inline-flex items-center gap-1.5 text-xs leading-4"
              >
                <FileText className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{documentName}</span>
              </span>
            ) : null}
            {consent ? (
              <span
                data-timeline-ink="whisper"
                className="inline-flex items-center gap-1.5 text-xs leading-4"
              >
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                <span>{`Consentement ${consent.reference} (${consent.source})`}</span>
              </span>
            ) : null}
          </div>
        </TimelineEnvelopeFoot>
      ) : null}
    </TimelineEnvelope>
  )
}
