import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import type { CommunicationChannel } from '../../../../shared/activities'
import { create_activity, delete_activity, patch_activity } from '../../../utils/activities/write'
import {
  cm_webhook_authorized,
  communication_reference,
  find_recent_thread
} from '../../../utils/communications/parsing'
import { settle_definitive_rcs_failure } from '../../../utils/communications/rcs-sms-fallback'
import {
  claim_outbound_dispatch,
  CommunicationsError,
  create_inbound,
  create_outbound,
  create_unmatched_inbound
} from '../../../utils/communications/storage'
import { update_status } from '../../../utils/delivery-status'
import { emptyProviders, writeProviders } from '../../../utils/providers'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('communications')

describe('communications', () => {
  it('crée une activité racine distincte pour chaque communication', () => {
    const first = create_outbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-1',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Premier',
      idempotencyKey: Bun.randomUUIDv7()
    }).activity
    const second = create_outbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-1',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Second',
      idempotencyKey: Bun.randomUUIDv7()
    }).activity
    const rcs = create_outbound({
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
    expect(communication_reference(first.id)).toBe(String(first.id))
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
    const first = create_outbound(base)
    expect(first.replayed).toBe(false)
    const replay = create_outbound(base)
    expect(replay.replayed).toBe(true)
    expect(replay.activity.id).toBe(first.activity.id)
    expect(() =>
      create_outbound({
        ...base,
        body: 'Autre'
      })
    ).toThrow(CommunicationsError)

    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
    const count = db
      .query<{ count: number }, [string]>(
        'SELECT COUNT(*) AS count FROM activites WHERE cle_idempotence = ?'
      )
      .get(key)?.count
    db.close()
    expect(count).toBe(1)
  })

  it('réserve le dispatch jusqu’à un événement terminal', () => {
    const { activity } = create_outbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'DISPATCH-1',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'Bonjour',
      idempotencyKey: Bun.randomUUIDv7()
    })
    expect(claim_outbound_dispatch(activity.id)).toBe('claimed')
    expect(claim_outbound_dispatch(activity.id)).toBe('pending')
    update_status({
      activity_id: activity.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })
    expect(claim_outbound_dispatch(activity.id)).toBe('not_queued')
  })

  it('retrouve le SMS de fallback après une interruption', () => {
    const { activity: rcs } = create_outbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'DISPATCH-FALLBACK',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'RCS',
      smsFallback: 'SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const first = settle_definitive_rcs_failure(rcs.id, '2030-08-26T20:00:00Z').smsFallback
    const replay = settle_definitive_rcs_failure(rcs.id, '2030-08-26T20:00:00Z').smsFallback

    expect(first?.channel).toBe('sms')
    expect(first?.threadId).toBe(rcs.id)
    expect(first?.details.bascule_depuis).toBe('rcs')
    expect(replay?.id).toBe(first?.id)
    expect(claim_outbound_dispatch(first!.id)).toBe('claimed')
    update_status({
      activity_id: first!.id,
      type: 'sms',
      statut: 'sent',
      occurred_at: '2030-08-26T20:01:00Z'
    })
  })

  it('ignore un échec RCS tardif après livraison', () => {
    const { activity: rcs } = create_outbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: 'RCS-LATE-FAILURE',
      channel: 'rcs',
      recipient: '+33687654321',
      body: 'RCS',
      smsFallback: 'SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    update_status({
      activity_id: rcs.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })

    const late = settle_definitive_rcs_failure(rcs.id, '2030-08-26T20:01:00Z')
    expect(late.smsFallback).toBeNull()
    const db = new Database(paths.database, { readonly: true })
    const contact = db
      .query<{ status: string }, [string]>('SELECT status FROM contacts WHERE address = ?')
      .get('+33687654321')
    db.close()
    expect(contact?.status).not.toBe('sms_compatible')
  })

  it('mute le statut in-place, ignore un statut retardé et bloque les écritures génériques', () => {
    const { activity } = create_outbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-3',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Statut',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const delivered = update_status({
      activity_id: activity.id,
      type: 'email',
      statut: 'delivered',
      occurred_at: '2030-08-26T20:00:00Z'
    })
    const delayed = update_status({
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

    const laterFailure = update_status({
      activity_id: activity.id,
      type: 'email',
      statut: 'failed',
      occurred_at: '2031-08-26T20:00:00Z'
    })
    expect(laterFailure.id).toBe(activity.id)
    expect(laterFailure.status).toBe('echoue')
    const duplicate = update_status({
      activity_id: activity.id,
      type: 'email',
      statut: 'sent',
      occurred_at: '2029-08-26T19:59:59Z'
    })
    expect(duplicate.id).toBe(activity.id)
    expect(duplicate.status).toBe('echoue')
    expect(() =>
      patch_activity('alice@example.org', activity.id, {
        operation: 'editNote',
        content: 'x'
      })
    ).toThrow()
    expect(() => delete_activity('alice@example.org', activity.id)).toThrow()
    expect(() =>
      create_activity('alice@example.org', {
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
      lettre_recommandee_electronique: ['refused', 'expired', 'failed']
    }
    for (const [channel, statuses] of Object.entries(failures) as Array<
      [CommunicationChannel, string[]]
    >) {
      for (const status of statuses) {
        const { activity } = create_outbound({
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
        const failed = update_status({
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
    const { activity: outbound } = create_outbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'A-4',
      channel: 'email',
      recipient: 'tenant@example.org',
      body: 'Question',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const inbound = create_inbound({
      module: 'automatisations',
      targetRef: 'A-4',
      channel: 'email',
      senderRole: 'locataire',
      senderAddress: 'tenant@example.org',
      body: 'Réponse',
      occurredAt: '2026-08-26T20:00:00Z',
      threadId: outbound.id
    })
    const unmatched = create_unmatched_inbound({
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
    create_outbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'HEURISTIC-1',
      channel: 'email',
      recipient: 'unique@example.org',
      body: 'Unique',
      idempotencyKey: Bun.randomUUIDv7()
    })
    expect(find_recent_thread('email', 'unique@example.org')?.targetRef).toBe('HEURISTIC-1')

    for (const targetRef of ['AMBIGUOUS-1', 'AMBIGUOUS-2']) {
      create_outbound({
        actor: 'alice@example.org',
        module: 'automatisations',
        targetRef,
        channel: 'email',
        recipient: 'shared@example.org',
        body: targetRef,
        idempotencyKey: Bun.randomUUIDv7()
      })
    }
    expect(find_recent_thread('email', 'shared@example.org')?.targetRef).toBe('AMBIGUOUS-2')
  })

  it('expose une ligne autosuffisante et sans payload prestataire pour le LLM', () => {
    const { activity } = create_outbound({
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
    expect(cm_webhook_authorized('anything')).toBe(false)
    await writeProviders({ ...emptyProviders(), rcsSecret: 'secret' })
    expect(cm_webhook_authorized(undefined)).toBe(false)
    expect(cm_webhook_authorized('wrong')).toBe(false)
    expect(cm_webhook_authorized('secret')).toBe(true)
  })
})
