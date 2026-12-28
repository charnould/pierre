import type { Activity, InboundMessageActivity } from '@pierre/shared/activities'
import type { TicketRow } from '@pierre/shared/tickets'

import { getTicketCellText } from '@/shared/lib/ticket-row'

export type TicketTimelineItem = {
  source: 'activity' | 'initial-reception'
  id: string
  date: string
  row: Activity
}

export function buildTicketTimeline(
  activities: Activity[],
  ticket?: TicketRow | null
): TicketTimelineItem[] {
  const items: TicketTimelineItem[] = activities.map((row) => ({
    source: 'activity',
    id: `activity:${row.id}`,
    date: row.occurredAt,
    row
  }))
  if (ticket) {
    const activeTicket = ticket
    function txt(k: string) {
      return getTicketCellText(activeTicket, k)
    }
    const id = txt('id_reclamation')
    const date = txt('date_heure_creation')
    const row: InboundMessageActivity = {
      id: -1,
      threadId: null,
      module: 'reclamations',
      type: 'message_entrant',
      targetRef: id,
      id_bail: txt('id_bail') || null,
      id_lot: txt('id_lot') || null,
      id_reclamation: id || null,
      id_client: txt('id_client_declarant') || null,
      occurredAt: date,
      updatedAt: null,
      author: 'locataire',
      updatedBy: null,
      dueOn: null,
      channel: 'email',
      recipient: null,
      status: null,
      subject: `Réclamation ${id}`,
      content: txt('message_initial'),
      details: {},
      mentions: [],
      idempotencyKey: null,
      externalId: null
    }
    items.push({
      source: 'initial-reception',
      id: `initial-reception:${id}`,
      date,
      row
    })
  }
  return items.toSorted((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
}
