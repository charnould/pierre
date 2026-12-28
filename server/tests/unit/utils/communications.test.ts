import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import type { CommunicationChannel } from '../../../../shared/activities'
import { createActivity, deleteActivity, patchActivity } from '../../../utils/activities/write'
import {
  cmWebhookAuthorized,
  communicationReference,
  findRecentThread
} from '../../../utils/communications/parsing'
import { settleDefinitiveRcsFailure } from '../../../utils/communications/rcs-sms-fallback'
import {
  claimOutboundDispatch,
  CommunicationsError,
  createInbound,
  createOutbound,
  createUnmatchedInbound
} from '../../../utils/communications/storage'
import { updateStatus } from '../../../utils/delivery-status'
import { emptyProviders, writeProviders } from '../../../utils/providers'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('communications')

describe('communications', () => {
  it('crée une activité racine distincte pour chaque communication', () => {
    const first = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-1',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Premier',
      idempotencyKey: Bun.randomUUIDv7()
    }).activity
    const second = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-1',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Second',
      idempotencyKey: Bun.randomUUIDv7()
    }).activity
    const rcs = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-1',
      channel: 'rcs',
      recipient: '06 12 34 56 78',
      body: 'RCS',
      idempotencyKey: Bun.randomUUIDv7()
    }).activity

    expect(first.id).not.toBe(second.id)
    expect(rcs.id).not.toBe(first.id)
    expect(first.threadId).toBeNull()
    expect(rcs.recipient).toBe('+33612345678')
    expect(communicationReference(first.id)).toBe(String(first.id))
  })

  it('rend un retry identique sans doublon et refuse un conflit', () => {
    const key = Bun.randomUUIDv7()
    const base = {
      actor: 'alice@example.org',
      module: 'automatisations' as const,
      targetRef: 'A-2',
      channel: 'email' as const,
      recipient: 'tenant@example.org',
      body: 'Identique',
      idempotencyKey: key
    }
    const first = createOutbound(base)
    expect(first.replayed).toBe(false)
    const replay = createOutbound(base)
    expect(replay.replayed).toBe(true)
    expect(replay.activity.id).toBe(first.activity.id)
    expect(() =>
      createOutbound({
        ...base,
        body: 'Autre'
      })
    ).toThrow(CommunicationsError)

    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const count = db
      .query<{ count: number }, [string]>(
        'SELECT COUNT(*) AS count FROM activites WHERE cle_idempotence = ?'
      )
      .get(key)?.count
    db.close()
    expect(count).toBe(1)
  })

  it('réserve le dispatch jusqu’à un événement terminal', () => {
    const { activity } = createOutbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'DISPATCH-1',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'Bonjour',
      idempotencyKey: Bun.randomUUIDv7()
    })
    expect(claimOutboundDispatch(activity.id)).toBe('claimed')
    expect(claimOutboundDispatch(activity.id)).toBe('pending')
    updateStatus({
      activity_id: activity.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })
    expect(claimOutboundDispatch(activity.id)).toBe('not_queued')
  })

  it('retrouve le SMS de fallback après une interruption', () => {
    const { activity: rcs } = createOutbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'DISPATCH-FALLBACK',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'RCS',
      smsFallback: 'SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const first = settleDefinitiveRcsFailure(rcs.id, '2030-08-26T20:00:00Z').smsFallback
    const replay = settleDefinitiveRcsFailure(rcs.id, '2030-08-26T20:00:00Z').smsFallback

    expect(first?.channel).toBe('sms')
    expect(first?.threadId).toBe(rcs.id)
    expect(first?.details.bascule_depuis).toBe('rcs')
    expect(replay?.id).toBe(first?.id)
    expect(claimOutboundDispatch(first!.id)).toBe('claimed')
    updateStatus({
      activity_id: first!.id,
      type: 'sms',
      statut: 'sent',
      occurred_at: '2030-08-26T20:01:00Z'
    })
  })

  it('ignore un échec RCS tardif après livraison', () => {
    const { activity: rcs } = createOutbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'RCS-LATE-FAILURE',
      channel: 'rcs',
      recipient: '+33687654321',
      body: 'RCS',
      smsFallback: 'SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    updateStatus({
      activity_id: rcs.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })

    const late = settleDefinitiveRcsFailure(rcs.id, '2030-08-26T20:01:00Z')
    expect(late.smsFallback).toBeNull()
    const db = new Database(paths.database, { readonly: true })
    const contact = db
      .query<{ status: string }, [string]>('SELECT status FROM contacts WHERE address = ?')
      .get('+33687654321')
    db.close()
    expect(contact?.status).not.toBe('sms_compatible')
  })

  it('mute le statut in-place, ignore un statut retardé et bloque les écritures génériques', () => {
    const { activity } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-3',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Statut',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const delivered = updateStatus({
      activity_id: activity.id,
      type: 'email',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })
    const delayed = updateStatus({
      activity_id: activity.id,
      type: 'email',
      statut: 'sent',
      occurred_at: '2029-08-26T19:59:59Z'
    })
    expect(delivered.id).toBe(activity.id)
    expect(delivered.type).toBe('message_sortant')
    expect(delivered.status).toBe('distribue')
    if (delivered.type === 'message_sortant') {
      expect(delivered.details.historique_statuts?.map((e) => e.statut)).toEqual([
        'soumis',
        'distribue'
      ])
    }
    expect(delayed.id).toBe(activity.id)
    expect(delayed.status).toBe('distribue')

    const laterFailure = updateStatus({
      activity_id: activity.id,
      type: 'email',
      statut: 'failed',
      occurred_at: '2031-08-26T20:00:00Z'
    })
    expect(laterFailure.id).toBe(activity.id)
    expect(laterFailure.status).toBe('echoue')
    const duplicate = updateStatus({
      activity_id: activity.id,
      type: 'email',
      statut: 'sent',
      occurred_at: '2029-08-26T19:59:59Z'
    })
    expect(duplicate.id).toBe(activity.id)
    expect(duplicate.status).toBe('echoue')
    expect(() =>
      patchActivity('alice@example.org', activity.id, {
        operation: 'editNote',
        content: 'x'
      })
    ).toThrow()
    expect(() => deleteActivity('alice@example.org', activity.id)).toThrow()
    expect(() =>
      createActivity('alice@example.org', {
        module: 'automatisations',
        targetRef: 'A-3',
        type: 'message_sortant' as 'note',
        content: 'x'
      })
    ).toThrow()
  })

  it('accepte les événements d’échec terminaux de tous les canaux', () => {
    const failures: Record<CommunicationChannel, string[]> = {
      rcs: ['failed'],
      sms: ['failed'],
      email: ['failed'],
      courrier_simple: ['returned', 'failed'],
      lettre_recommandee_avec_accuse_de_reception: ['refused', 'returned', 'failed'],
      envoi_recommande_electronique: ['refused', 'expired', 'failed'],
      lettre_recommandee_electronique: ['refused', 'expired', 'failed'],
      erp: ['failed']
    }
    for (const [channel, statuses] of Object.entries(failures) as Array<
      [CommunicationChannel, string[]]
    >) {
      for (const status of statuses) {
        const { activity } = createOutbound({
          actor: 'alice@example.org',
          module: 'automatisations',
          targetRef: `${channel}-${status}`,
          channel,
          recipient:
            channel === 'rcs' || channel === 'sms'
              ? '+33612345678'
              : channel === 'email' ||
                  channel === 'envoi_recommande_electronique' ||
                  channel === 'lettre_recommandee_electronique'
                ? 'tenant@example.org'
                : '1 rue de la Paix',
          body: 'Test',
          idempotencyKey: Bun.randomUUIDv7()
        })
        const failed = updateStatus({
          activity_id: activity.id,
          type: channel,
          statut: status,
          occurred_at: '2031-01-01T00:00:00Z'
        })
        expect(failed.type).toBe('message_sortant')
        expect(failed.status).toBe('echoue')
        if (failed.type === 'message_sortant') {
          expect(failed.details.motif_echec).toBeTruthy()
        }
      }
    }
  })

  it('crée les entrants dans le thread et conserve les messages non qualifiés', () => {
    const { activity: outbound } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-4',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Question',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const inbound = createInbound({
      module: 'automatisations',
      targetRef: 'A-4',
      channel: 'email',
      senderRole: 'locataire',
      senderAddress: 'tenant@example.org',
      body: 'Réponse',
      occurredAt: '2026-08-26T20:00:00Z',
      threadId: outbound.id
    })
    const unmatched = createUnmatchedInbound({
      channel: 'email',
      senderRole: 'tiers',
      senderAddress: 'unknown@example.org',
      body: 'Inconnu',
      occurredAt: '2026-08-26T20:01:00Z'
    })

    expect(inbound.threadId).toBe(outbound.id)
    expect(inbound.type).toBe('message_entrant')
    expect(unmatched.module).toBe('a_qualifier')
    expect(unmatched.id_client).toBeNull()
    expect(unmatched.id_bail).toBeNull()
    expect(unmatched.id_lot).toBeNull()
  })

  it('rattache une réponse au fil le plus récent du correspondant', () => {
    createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'HEURISTIC-1',
      channel: 'email',
      recipient: 'unique@example.org',
      body: 'Unique',
      idempotencyKey: Bun.randomUUIDv7()
    })
    expect(findRecentThread('email', 'unique@example.org')?.targetRef).toBe('HEURISTIC-1')

    for (const targetRef of ['AMBIGUOUS-1', 'AMBIGUOUS-2']) {
      createOutbound({
        actor: 'alice@example.org',
        module: 'automatisations',
        targetRef,
        channel: 'email',
        recipient: 'shared@example.org',
        body: targetRef,
        idempotencyKey: Bun.randomUUIDv7()
      })
    }
    expect(findRecentThread('email', 'shared@example.org')?.targetRef).toBe('AMBIGUOUS-2')
  })

  it('expose une ligne autosuffisante et sans payload prestataire pour le LLM', () => {
    const { activity } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'LLM-1',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'Souhaitez-vous être rappelé ?',
      choices: [{ type: 'reply', label: 'Être rappelé' }],
      idempotencyKey: Bun.randomUUIDv7()
    })
    expect(activity).toMatchObject({
      author: '@alice',
      recipient: '+33612345678',
      type: 'message_sortant',
      status: 'soumis',
      channel: 'rcs',
      content: 'Souhaitez-vous être rappelé ?'
    })
    expect(activity.occurredAt).toBeTruthy()
    expect(activity.details.choix_rcs).toEqual([{ type: 'reply', label: 'Être rappelé' }])
    const serialized = JSON.stringify(activity.details)
    expect(serialized).not.toContain('richContent')
    expect(serialized).not.toContain('messages')
  })
})

describe('cm_webhook_authorized', () => {
  it('exige un secret non vide et identique au header', async () => {
    await writeProviders(emptyProviders())
    expect(cmWebhookAuthorized('anything')).toBe(false)
    await writeProviders({ ...emptyProviders(), rcsSecret: 'secret' })
    expect(cmWebhookAuthorized(undefined)).toBe(false)
    expect(cmWebhookAuthorized('wrong')).toBe(false)
    expect(cmWebhookAuthorized('secret')).toBe(true)
  })
})
