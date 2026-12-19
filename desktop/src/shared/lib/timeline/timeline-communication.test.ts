import { describe, expect, test } from 'bun:test'

import type {
  CommunicationChannel,
  InboundMessageActivity,
  NoteActivity,
  OutboundMessageActivity
} from '@/shared/types/activities'

import {
  communicationBodyParagraphs,
  displayTimelineCommunicationBody,
  formatTimelineCommunicationPlain,
  isTimelineCommunicationType,
  parseTimelineCommunication,
  previewTimelineCommunicationBody,
  TIMELINE_COMMUNICATION_PREVIEW_LIMIT
} from './timeline-communication'

const CHANNELS: CommunicationChannel[] = [
  'rcs',
  'sms',
  'email',
  'courrier_simple',
  'lettre_recommandee_avec_accuse_de_reception',
  'envoi_recommande_electronique',
  'lettre_recommandee_electronique'
]

function outbound(partial: Partial<OutboundMessageActivity> = {}): OutboundMessageActivity {
  return {
    id: 1,
    threadId: null,
    module: 'impayes',
    type: 'message_sortant',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-06-10T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: 'bob@locataire.fr',
    status: 'soumis',
    subject: null,
    content: 'Bonjour',
    details: { destinataire: 'locataire' },
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

function inbound(partial: Partial<InboundMessageActivity> = {}): InboundMessageActivity {
  return {
    id: 2,
    threadId: null,
    module: 'impayes',
    type: 'message_entrant',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-06-10T11:00:00Z',
    updatedAt: null,
    author: 'locataire',
    updatedBy: null,
    dueOn: null,
    channel: 'rcs',
    recipient: null,
    status: null,
    subject: null,
    content: 'Oui',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

describe('isTimelineCommunicationType', () => {
  test('reconnaît seulement les messages sortants et entrants', () => {
    expect(isTimelineCommunicationType('message_sortant')).toBe(true)
    expect(isTimelineCommunicationType('message_entrant')).toBe(true)
    expect(isTimelineCommunicationType('note')).toBe(false)
    expect(isTimelineCommunicationType('tache')).toBe(false)
  })
})

describe('parseTimelineCommunication', () => {
  test('couvre chaque canal sortant', () => {
    for (const channel of CHANNELS) {
      const parsed = parseTimelineCommunication(
        outbound({
          channel,
          subject: 'Titre',
          content: 'Corps'
        })
      )
      expect(parsed?.channel).toBe(channel)
      expect(parsed?.direction).toBe('outbound')
      expect(parsed?.imported).toBe(false)
      expect(parsed?.from).toBe('alice')
      expect(parsed?.to).toBe('bob@locataire.fr')
      expect(parsed?.subject).toBe(channel === 'rcs' || channel === 'sms' ? null : 'Titre')
      expect(parsed?.body).toBe('Corps')
    }
  })

  test('ignores subjects outside email and document channels', () => {
    const rcs = parseTimelineCommunication(
      outbound({
        channel: 'rcs',
        subject: 'Objet interdit',
        content: 'Bonjour'
      })
    )
    expect(rcs?.subject).toBeNull()
  })

  test('lit un message entrant et les choix RCS sortants', () => {
    const received = parseTimelineCommunication(
      inbound({
        channel: 'rcs',
        content: 'Oui'
      })
    )
    expect(received).toMatchObject({
      channel: 'rcs',
      direction: 'inbound',
      from: 'Locataire',
      to: null,
      body: 'Oui',
      statusLine: null
    })

    const sentWithChoices = parseTimelineCommunication(
      outbound({
        channel: 'rcs',
        content: 'Confirmez-vous ?',
        details: {
          destinataire: 'locataire',
          choix_rcs: [
            { type: 'reply', label: 'Oui' },
            { type: 'reply', label: 'Non' }
          ]
        }
      })
    )
    expect(sentWithChoices?.choices).toEqual(['Oui', 'Non'])
  })

  test('garde un import honnêtement inconnu', () => {
    const parsed = parseTimelineCommunication(
      outbound({
        status: 'importe',
        channel: 'email',
        subject: 'Relance loyer',
        content: 'Merci de régulariser.'
      })
    )
    expect(parsed).toMatchObject({
      channel: 'email',
      direction: 'unknown',
      imported: true,
      from: 'alice',
      to: null,
      statusLine: 'Importé'
    })
  })

  test('rejette un type hors communication', () => {
    const note: NoteActivity = {
      id: 3,
      threadId: null,
      module: 'impayes',
      type: 'note',
      targetRef: 'LOC-1',
      id_bail: 'LOC-1',
      id_lot: null,
      id_reclamation: null,
      id_client: null,
      occurredAt: '2026-06-10T10:00:00Z',
      updatedAt: null,
      author: '@alice',
      updatedBy: null,
      dueOn: null,
      channel: null,
      recipient: null,
      status: null,
      subject: null,
      content: 'Note',
      details: null,
      mentions: [],
      idempotencyKey: null,
      externalId: null
    }
    expect(parseTimelineCommunication(note)).toBeNull()
  })

  test('expose le statut réussi ou échoué porté par le message sortant', () => {
    expect(parseTimelineCommunication(outbound({ status: 'soumis' }))?.statusLine).toBeNull()
    expect(parseTimelineCommunication(outbound({ status: 'envoye' }))?.statusLine).toBe('Envoyé')
    expect(parseTimelineCommunication(outbound({ status: 'distribue' }))?.statusLine).toBe(
      'Réussi · Livré'
    )
    expect(parseTimelineCommunication(outbound({ status: 'lu' }))?.statusLine).toBe('Réussi · Lu')
    expect(
      parseTimelineCommunication(
        outbound({
          status: 'echoue',
          details: { destinataire: 'locataire', motif_echec: 'Rebond' }
        })
      )
    ).toMatchObject({
      statusFailed: true,
      statusLine: 'Échoué · Rebond'
    })
    expect(
      parseTimelineCommunication(
        outbound({
          status: 'echoue',
          details: { destinataire: 'locataire' }
        })
      )
    ).toMatchObject({
      statusFailed: true,
      statusLine: 'Échoué'
    })
  })
})

describe('previewTimelineCommunicationBody', () => {
  test('garde 239 et 240 caractères intacts', () => {
    expect(previewTimelineCommunicationBody('é'.repeat(239))).toEqual({
      text: 'é'.repeat(239),
      truncated: false
    })
    expect(previewTimelineCommunicationBody('é'.repeat(240))).toEqual({
      text: 'é'.repeat(240),
      truncated: false
    })
  })

  test('coupe au dernier mot avant 240, ou à 240 s’il n’y a pas de frontière', () => {
    const word = 'bonjour '
    const rest = 'x'.repeat(TIMELINE_COMMUNICATION_PREVIEW_LIMIT)
    expect(previewTimelineCommunicationBody(`${word}${rest}`)).toEqual({
      text: 'bonjour',
      truncated: true
    })
    expect(previewTimelineCommunicationBody('a'.repeat(241))).toEqual({
      text: 'a'.repeat(240),
      truncated: true
    })
  })

  test('coupe au dernier paragraphe qui tient dans 240', () => {
    const greeting = 'Madame, Monsieur,'
    const paragraph =
      'En réponse à votre demande, vous trouverez ci-joint les quittances [Mois/Année].'
    const leftover = `Ces documents sont ${'x'.repeat(TIMELINE_COMMUNICATION_PREVIEW_LIMIT)}`
    expect(previewTimelineCommunicationBody(`${greeting}\n\n${paragraph}\n\n${leftover}`)).toEqual({
      text: `${greeting}\n\n${paragraph}`,
      truncated: true
    })
  })

  test('applique la limite aux paragraphes reflowés', () => {
    const leftover = `Suite ${'x'.repeat(TIMELINE_COMMUNICATION_PREVIEW_LIMIT)}`
    expect(
      previewTimelineCommunicationBody(`Bonjour,\ncomment allez-vous ?\n\n${leftover}`)
    ).toEqual({
      text: 'Bonjour, comment allez-vous ?',
      truncated: true
    })
  })
})

describe('communicationBodyParagraphs', () => {
  test('reflowe les sauts simples et ignore les lignes vides', () => {
    expect(communicationBodyParagraphs('Bonjour,\n\nParagraphe\n\nSuite')).toEqual([
      'Bonjour,',
      'Paragraphe',
      'Suite'
    ])
    expect(communicationBodyParagraphs('Ligne une\nligne deux')).toEqual(['Ligne une ligne deux'])
  })
})

describe('displayTimelineCommunicationBody', () => {
  test('retire une ligne Objet déjà affichée en méta', () => {
    expect(displayTimelineCommunicationBody('Objet :\n\nMadame, Monsieur,', 'Dossier APL')).toBe(
      'Madame, Monsieur,'
    )
    expect(displayTimelineCommunicationBody('Objet : Dossier APL\n\nCorps', 'Dossier APL')).toBe(
      'Corps'
    )
    expect(displayTimelineCommunicationBody('Madame, Monsieur,', 'Dossier APL')).toBe(
      'Madame, Monsieur,'
    )
  })
})

describe('formatTimelineCommunicationPlain', () => {
  test('formate objet et corps', () => {
    expect(
      formatTimelineCommunicationPlain(
        outbound({
          subject: 'Sujet',
          content: 'Corps'
        })
      )
    ).toBe('Objet : Sujet\n\nCorps')
  })
})
