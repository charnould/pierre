import { describe, expect, test } from 'bun:test'

import type { RcsContenu } from '@pierre/shared/rcs-message'

import { mockServerApi } from '../../../../test/dom-harness'
import {
  recordRepaymentEmail,
  repaymentFallbackDestinataire,
  sendRepaymentNote,
  sendRepaymentRcs
} from './send-repayment-message'

const rcs: RcsContenu = {
  body: 'Relance',
  sms_fallback: 'SMS Relance',
  choices: [{ type: 'reply', label: 'Je vous rappelle' }]
}

const tenant = {
  emails_titulaires: 'loc@exemple.fr\ncotitulaire@exemple.fr',
  telephones_titulaires: '+33600000000\n+33611111111',
  adresse_voie: '1 rue Test'
}

describe('repaymentFallbackDestinataire', () => {
  test('picks email, phone, or postal address by channel', () => {
    expect(repaymentFallbackDestinataire(tenant, 'email')).toBe('loc@exemple.fr')
    expect(repaymentFallbackDestinataire(tenant, 'rcs')).toBe('+33600000000')
    expect(repaymentFallbackDestinataire(tenant, 'courrier')).toBe('1 rue Test')
    expect(repaymentFallbackDestinataire({}, 'email')).toBe('')
  })
})

describe('sendRepaymentRcs', () => {
  test('sends the compose payload plus action, without a subject', async () => {
    let sent: unknown
    const restore = mockServerApi({
      sendCommunication: async (payload) => {
        sent = payload
        return { data: { id: 1 } } as never
      }
    })
    try {
      await expect(
        sendRepaymentRcs({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: '+33600000000',
          content: { ...rcs, action: 'relance' }
        })
      ).resolves.toEqual({ ok: true })
      expect(sent).toMatchObject({
        channel: 'rcs',
        module: 'impayes',
        targetRef: 'LOC-1',
        recipient: '+33600000000',
        content: {
          action: 'relance',
          body: 'Relance',
          sms_fallback: 'SMS Relance',
          choices: [{ type: 'reply', label: 'Je vous rappelle' }]
        }
      })
      expect((sent as { content: Record<string, unknown> }).content).not.toHaveProperty('subject')
    } finally {
      restore()
    }
  })

  test('preserves a structured provider failure and its persisted activity', async () => {
    const restore = mockServerApi({
      sendCommunication: async () =>
        ({
          error: { code: 'cm_rejected', message: 'Message rejeté par le prestataire' },
          data: { id: 7, type: 'message_sortant', status: 'echoue' }
        }) as never
    })
    try {
      await expect(
        sendRepaymentRcs({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: '+33600000000',
          content: rcs
        })
      ).resolves.toMatchObject({
        ok: false,
        message: 'Message rejeté par le prestataire',
        activity: { id: 7, type: 'message_sortant', status: 'echoue' }
      })
    } finally {
      restore()
    }
  })

  test('keeps transport failures distinct from server errors', async () => {
    const restore = mockServerApi({ sendCommunication: async () => null })
    try {
      await expect(
        sendRepaymentRcs({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: '+33600000000',
          content: rcs
        })
      ).resolves.toEqual({ ok: false })
    } finally {
      restore()
    }
  })

  test('refuses outbound send without destinataire', async () => {
    let calls = 0
    const restore = mockServerApi({
      sendCommunication: async () => {
        calls += 1
        return { data: { id: 1 } } as never
      }
    })
    try {
      await expect(
        sendRepaymentRcs({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: '',
          content: rcs
        })
      ).resolves.toEqual({ ok: false })
      expect(calls).toBe(0)
    } finally {
      restore()
    }
  })
})

describe('recordRepaymentEmail', () => {
  test('records an externally sent email without calling sendCommunication', async () => {
    let recorded: unknown
    const restore = mockServerApi({
      recordExternalCommunication: async (payload) => {
        recorded = payload
        return { data: { id: 1 } } as never
      },
      sendCommunication: async () => {
        throw new Error('must not send')
      }
    })
    try {
      await expect(
        recordRepaymentEmail({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: 'loc@exemple.fr',
          subject: 'Impayé',
          body: 'Relance',
          action: 'relance'
        })
      ).resolves.toEqual({ ok: true })
      expect(recorded).toMatchObject({
        channel: 'email',
        direction: 'sortante',
        module: 'impayes',
        targetRef: 'LOC-1',
        recipient: 'loc@exemple.fr',
        content: { action: 'relance', subject: 'Impayé', body: 'Relance' }
      })
    } finally {
      restore()
    }
  })

  test('refuses journal without destinataire', async () => {
    let calls = 0
    const restore = mockServerApi({
      recordExternalCommunication: async () => {
        calls += 1
        return { data: { id: 1 } } as never
      }
    })
    try {
      await expect(
        recordRepaymentEmail({
          url: 'https://pierre.test',
          tenantId: 'LOC-1',
          recipient: '',
          body: 'Relance',
          action: 'relance'
        })
      ).resolves.toEqual({ ok: false })
      expect(calls).toBe(0)
    } finally {
      restore()
    }
  })
})

describe('sendRepaymentNote', () => {
  test('records a note via createActivity', async () => {
    let created: unknown
    await expect(
      sendRepaymentNote({
        tenantId: 'LOC-1',
        comment: 'Vu',
        createActivity: async (body) => {
          created = body
          return { data: { id: 2 } }
        }
      })
    ).resolves.toEqual({ ok: true })
    expect(created).toMatchObject({
      module: 'impayes',
      type: 'note',
      targetRef: 'LOC-1',
      content: 'Vu'
    })
  })
})
