import {
  canonicalizeCaseTags,
  normalizeCaseTagOptions,
  sameCaseTagSet
} from '@/shared/lib/activities/case-workflow-config'
import { ticketsSetup } from '@/shared/lib/instance-customization'

export function ticketTagOptions(): string[] {
  return normalizeCaseTagOptions(ticketsSetup().tags)
}

export function canonicalizeTicketTags(tags: readonly string[]): string[] {
  return canonicalizeCaseTags(tags, ticketTagOptions())
}

export function sameTicketTagSet(left: readonly string[], right: readonly string[]): boolean {
  return sameCaseTagSet(left, right, ticketTagOptions())
}

export function ticketRowTags(row: Record<string, unknown>): string[] {
  return Array.isArray(row['pierre_tags'])
    ? canonicalizeTicketTags(row['pierre_tags'].filter((t): t is string => typeof t === 'string'))
    : []
}
