import { getTicketCellText } from '@/shared/lib/ticket-row'
import type { Activity, InboundMessageActivity } from '@/shared/types/activities'
import type { TicketRow } from '@/shared/types/tickets'

export type TicketTimelineItem = {
  source: 'activity' | 'initial-reception'
  id: string
  date: string
  row: Activity
}

function mapActivityToEntry(row: Activity): TicketTimelineItem {
  return {
    source: 'activity',
    id: `activity:${row.id}`,
    date: row.occurredAt,
    row
  }
}

function initialReception(ticket: TicketRow): TicketTimelineItem {
  const id = getTicketCellText(ticket, 'id_reclamation')
  const leaseId = getTicketCellText(ticket, 'id_bail')
  const message = getTicketCellText(ticket, 'message_initial')
  const date = getTicketCellText(ticket, 'date_heure_creation')
  const row: InboundMessageActivity = {
    id: -1,
    threadId: null,
    module: 'reclamations',
    type: 'message_entrant',
    targetRef: id,
    id_bail: leaseId || null,
    id_lot: getTicketCellText(ticket, 'id_lot') || null,
    id_reclamation: id || null,
    id_client: getTicketCellText(ticket, 'id_client_declarant') || null,
    occurredAt: date,
    updatedAt: null,
    author: 'locataire',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: null,
    status: null,
    subject: `Réclamation ${id}`,
    content: message,
    details: {},
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
  return {
    source: 'initial-reception',
    id: `initial-reception:${id}`,
    date,
    row
  }
}

export function buildTicketTimeline(
  activities: Activity[],
  ticket?: TicketRow | null
): TicketTimelineItem[] {
  const items = activities.map(mapActivityToEntry)
  if (ticket) items.push(initialReception(ticket))
  return items.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date)
    if (dateCmp !== 0) return dateCmp
    return b.id.localeCompare(a.id)
  })
}
