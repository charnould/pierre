import { describe, expect, test } from 'bun:test'

import { emptyRepaymentCaseFile, splitRepaymentCaseFile } from '@pierre/shared/repayment-case-file'

import type {
  Activity,
  AiDraftActivity,
  AutomationActivity,
  CampaignActivity,
  ChangeActivity,
  CommunicationChannel,
  InboundMessageActivity,
  NoteActivity,
  OutboundMessageActivity,
  RepaymentCaseFileActivity,
  TaskActivity
} from '@/shared/types/activities'

import {
  formatTimelineActivityTitle,
  TIMELINE_MOVEMENT_TITLE,
  timelineActivityActionVerb
} from './timeline-action-label'

const BASE = {
  id: 1,
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: 'LOT-1',
  id_reclamation: null,
  id_client: 'CLI-1',
  occurredAt: '2026-06-10T14:00:00Z',
  updatedAt: null,
  author: '@cdubois',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  mentions: [],
  idempotencyKey: null,
  externalId: null
}

function note(overrides: Partial<NoteActivity> = {}): NoteActivity {
  return {
    ...BASE,
    type: 'note',
    status: null,
    subject: null,
    content: 'Relance',
    details: null,
    ...overrides
  }
}

function sent(
  channel: CommunicationChannel,
  overrides: Partial<OutboundMessageActivity> = {}
): OutboundMessageActivity {
  return {
    ...BASE,
    type: 'message_sortant',
    status: 'envoye',
    channel,
    recipient: 'locataire@exemple.fr',
    subject: null,
    content: 'Bonjour',
    details: { destinataire: 'locataire' },
    ...overrides
  }
}

function received(
  channel: CommunicationChannel,
  overrides: Partial<InboundMessageActivity> = {}
): InboundMessageActivity {
  return {
    ...BASE,
    author: 'locataire',
    type: 'message_entrant',
    status: null,
    channel,
    subject: null,
    content: 'Bonjour',
    details: null,
    ...overrides
  }
}

function change(
  subject: string,
  details: ChangeActivity['details'],
  overrides: Partial<ChangeActivity> = {}
): ChangeActivity {
  return {
    ...BASE,
    type: 'changement',
    status: null,
    subject,
    content: null,
    details,
    ...overrides
  }
}

function task(status: TaskActivity['status'], overrides: Partial<TaskActivity> = {}): TaskActivity {
  return {
    ...BASE,
    type: 'tache',
    status,
    dueOn: '2026-06-15',
    subject: 'Relancer',
    content: null,
    details: { assignes: ['@cdubois'] },
    ...overrides
  }
}

describe('timelineActivityActionVerb', () => {
  test('maps notes, channels, campaigns and plans', () => {
    expect(timelineActivityActionVerb(note())).toBe('a laissé une note')
    expect(timelineActivityActionVerb(sent('rcs'))).toBe('a envoyé un RCS')
    expect(timelineActivityActionVerb(sent('email'))).toBe('a envoyé un courriel')
    expect(timelineActivityActionVerb(sent('email', { status: 'importe' }))).toBe(
      'a importé un courriel'
    )
    expect(timelineActivityActionVerb(sent('courrier_simple'))).toBe(
      'a envoyé un courrier postal simple'
    )
    const campaign: CampaignActivity = {
      ...BASE,
      module: 'campagnes',
      type: 'campagne',
      status: 'reussi',
      subject: 'Relance',
      content: null,
      details: { source: 'ecritures_locataires', mode: 'envoi', totaux: { total: 10 } }
    }
    expect(timelineActivityActionVerb(campaign)).toBe('a exécuté un traitement de masse')
    expect(timelineActivityActionVerb(received('rcs'))).toBe('a répondu par RCS')
    expect(timelineActivityActionVerb(received('email'))).toBe('a répondu par Courriel')
    const caseFile = emptyRepaymentCaseFile()
    const plan: RepaymentCaseFileActivity = {
      ...BASE,
      type: 'dossier_impayes',
      status: 'brouillon',
      subject: null,
      content: null,
      details: splitRepaymentCaseFile(caseFile).details,
      caseFile
    }
    expect(timelineActivityActionVerb(plan)).toBe('a créé un plan d’apurement')
  })

  test('maps case changes and task states', () => {
    expect(
      timelineActivityActionVerb(change('etape', { avant: 'phase_1', apres: 'phase_2' }))
    ).toBe('a changé la phase')
    expect(
      timelineActivityActionVerb(
        change('etape', { avant: 'non_traitees', apres: 'en_cours' }, { module: 'reclamations' })
      )
    ).toBe('a déplacé le dossier de panier')
    expect(timelineActivityActionVerb(change('referents', { avant: [], apres: ['@alice'] }))).toBe(
      'a affecté le dossier'
    )
    expect(timelineActivityActionVerb(change('etiquettes', { avant: [], apres: ['Urgent'] }))).toBe(
      'a mis à jour les tags'
    )
    expect(timelineActivityActionVerb(task('ouvert'))).toBe('a créé une tâche')
    expect(timelineActivityActionVerb(task('termine'))).toBe('a réalisé une tâche')
    expect(timelineActivityActionVerb(task('ignore'))).toBe('a ignoré une tâche')
  })

  test('maps automations, AI drafts and custom field changes', () => {
    const automation: AutomationActivity = {
      ...BASE,
      module: 'automatisations',
      type: 'automatisation',
      author: 'automatisation',
      status: null,
      subject: 'Veille',
      content: '<p>Rapport</p>',
      details: null
    }
    expect(timelineActivityActionVerb(automation)).toBe('a publié un rapport')

    const draft: AiDraftActivity = {
      ...BASE,
      module: 'reclamations',
      type: 'brouillon_ia',
      author: '@agent',
      status: 'brouillon',
      subject: 'Synthèse',
      content: 'Texte généré',
      details: { competence: 'replies', mission: 'synthese' }
    }
    expect(timelineActivityActionVerb(draft)).toBe('a généré un document')

    expect(
      timelineActivityActionVerb(
        change('statut', { avant: 'ouvert', apres: 'clos' }, { module: 'reclamations' })
      )
    ).toBe('a modifié statut')
  })

  test('ajoute l’action métier au courriel', () => {
    expect(
      timelineActivityActionVerb(
        sent('email', {
          details: {
            destinataire: 'caf',
            action: 'Contacter la CAF'
          }
        })
      )
    ).toBe('a envoyé un courriel · Contacter la CAF')
  })
})

describe('formatTimelineActivityTitle', () => {
  test('joins actor name and verb', () => {
    const row: Activity = note()
    expect(formatTimelineActivityTitle('Charles-H. Arnould', row)).toBe(
      'Charles-H. Arnould a laissé une note'
    )
  })

  test('falls back when name is blank', () => {
    expect(formatTimelineActivityTitle('  ', note())).toBe('Inconnu a laissé une note')
  })
})

describe('TIMELINE_MOVEMENT_TITLE', () => {
  test('is fixed ledger label', () => {
    expect(TIMELINE_MOVEMENT_TITLE).toBe('Mouvement comptable')
  })
})
