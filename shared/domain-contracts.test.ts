import { describe, expect, test } from 'bun:test'

import {
  ACTIVITY_DETAILS_SCHEMAS,
  actorToken,
  isHumanActor,
  isValidActor,
  isValidUserLogin
} from './activities'
import { type BulkDelivery, bulkDeliveryError } from './bulk-operations'
import {
  isNotificationDeliveryStatus,
  type NotificationDeliveryStatus,
  notificationDeliveryStatusBadgeVariant,
  notificationDeliveryStatusLabel
} from './notification-delivery'
import {
  DEFAULT_AUTOMATION_SCHEDULE,
  formatScheduleSummary,
  switchScheduleFrequency
} from './schedule'

describe('bulk delivery contracts', () => {
  test('rejects an empty fallback received from an untyped boundary', () => {
    const delivery = { kind: 'fallback', steps: [] } as unknown as BulkDelivery
    expect(bulkDeliveryError(delivery)).toBe('Au moins une étape de livraison est requise.')
  })
})

describe('schedule contracts', () => {
  test('switches frequencies while preserving time/day and formats French summaries', () => {
    const switched = switchScheduleFrequency(
      { frequency: 'monthly', dayOfMonth: 15, hour: 9, minute: 30 },
      'months'
    )
    expect(switched).toEqual({
      frequency: 'months',
      months: [1],
      dayOfMonth: 15,
      hour: 9,
      minute: 30
    })
    expect(formatScheduleSummary(DEFAULT_AUTOMATION_SCHEDULE)).toBe('Les lundis à 08:00')
    expect(
      formatScheduleSummary({
        frequency: 'months',
        months: [3, 6, 9, 12],
        dayOfMonth: 15,
        hour: 9,
        minute: 0
      })
    ).toBe('Le 15 de mars, juin, sept. et déc. à 09:00')
  })
})

describe('notification delivery contracts', () => {
  test('maps every provider delivery status to its canonical French label', () => {
    const labels: Record<NotificationDeliveryStatus, string> = {
      queued: 'En file d’attente',
      sent: 'Envoyé',
      delivered: 'Délivré',
      read: 'Lu',
      opened: 'Ouvert',
      received: 'Reçu',
      failed: 'Échec',
      undelivered: 'Non délivré',
      rejected: 'Rejeté',
      bounced: 'Rebond',
      returned: 'Retourné',
      signed: 'Signé',
      refused: 'Refusé',
      unclaimed: 'Non réclamé',
      expired: 'Expiré'
    }

    for (const [status, label] of Object.entries(labels)) {
      expect(notificationDeliveryStatusLabel(status as NotificationDeliveryStatus)).toBe(label)
    }
  })

  test('recognizes terminal provider failures as delivery statuses', () => {
    for (const status of ['undelivered', 'rejected', 'bounced', 'unclaimed'] as const) {
      expect(isNotificationDeliveryStatus(status)).toBe(true)
      expect(notificationDeliveryStatusBadgeVariant(status)).toBe('danger')
    }
  })
})

describe('activities Zod contracts & actor tokens', () => {
  test('validates prefix-free actor tokens strictly', () => {
    expect(actorToken('Alice.Martin@bailleur.fr')).toBe('@alice.martin')
    expect(isValidUserLogin('alice.martin')).toBe(true)
    expect(isValidUserLogin('agent')).toBe(false)
    expect(isValidUserLogin('alice+tag')).toBe(false)
    expect(isHumanActor('@alice')).toBe(true)
    expect(isHumanActor('@agent')).toBe(false)
    expect(isValidActor('locataire')).toBe(true)
    expect(isValidActor('erp')).toBe(true)
    expect(isValidActor('campagne')).toBe(true)
    expect(isValidActor('user:alice@bailleur.fr')).toBe(false)
  })

  test('enforces strict Zod details schemas with zero legacy keys', () => {
    expect(
      ACTIVITY_DETAILS_SCHEMAS.message_sortant.safeParse({
        destinataire: 'locataire',
        choix_rcs: [{ type: 'reply', label: 'Être rappelé' }]
      }).success
    ).toBe(true)
    expect(
      ACTIVITY_DETAILS_SCHEMAS.message_sortant.safeParse({
        destinataire: 'locataire',
        version: 1
      }).success
    ).toBe(false)
    expect(
      ACTIVITY_DETAILS_SCHEMAS.tache.safeParse({
        assignes: ['@charnould']
      }).success
    ).toBe(true)
    expect(
      ACTIVITY_DETAILS_SCHEMAS.tache.safeParse({
        assignes: []
      }).success
    ).toBe(true)
    expect(
      ACTIVITY_DETAILS_SCHEMAS.tache.safeParse({
        assignes: ['user:charnould']
      }).success
    ).toBe(false)
    expect(ACTIVITY_DETAILS_SCHEMAS.note.safeParse(null).success).toBe(true)
    expect(ACTIVITY_DETAILS_SCHEMAS.note.safeParse({ texte: 'non' }).success).toBe(false)
  })
})
