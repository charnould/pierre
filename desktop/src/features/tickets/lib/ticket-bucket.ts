import {
  type CaseBucketOption,
  normalizeCaseBucketOptions
} from '@/shared/lib/activities/case-workflow-config'
import { ticketsSetup } from '@/shared/lib/instance-customization'

const NON_TRAITEES_TICKET_BUCKET_ID = 'non_traitees'
export type TicketBucketId = string

export function ticketBucketOptions(): CaseBucketOption[] {
  return normalizeCaseBucketOptions(ticketsSetup().buckets)
}

export function ticketBucketIds(): TicketBucketId[] {
  return ticketBucketOptions().map((o) => o.id)
}

export function isTicketBucketId(value: string): value is TicketBucketId {
  return ticketBucketOptions().some((o) => o.id === value)
}

export function getTicketBucketMeta(id: TicketBucketId): CaseBucketOption {
  return ticketBucketOptions().find((o) => o.id === id) ?? { id, label: id }
}

export function resolveTicketBucket(value: string | null | undefined): TicketBucketId {
  return value && isTicketBucketId(value) ? value : NON_TRAITEES_TICKET_BUCKET_ID
}
