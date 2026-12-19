import type { TicketsColumnMeta } from '@/shared/types/tickets'

export const SKELETON_TICKET_COLUMNS: TicketsColumnMeta[] = [
  { name: 'id_reclamation', type: 'TEXT' },
  { name: 'id_bail', type: 'TEXT' },
  { name: 'id_lot', type: 'TEXT' },
  { name: 'motif', type: 'TEXT' },
  { name: 'domaine', type: 'TEXT' }
]
