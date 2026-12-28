import { describe, expect, test } from 'bun:test'

import type { ActivityListItem, TaskActivity } from '@pierre/shared/activities'

import type { FeedEntry } from '@/features/activity/lib/feed-entry'

import {
  buildTeamFeedData,
  buildWorkFeedData,
  buildWorkFeedStatement,
  cleanWorkFeedNote,
  filterDelegatedTasksByCollaborator,
  formatWorkFeedCivilDate,
  workFeedDossierRef
} from './work-feed-model'

function baseFields(id: number, overrides: Partial<ActivityListItem> = {}) {
  return {
    id,
    threadId: null,
    module: 'impayes' as const,
    targetRef: `LOC-${id}`,
    id_bail: `LOC-${id}`,
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-12-26T09:00:00Z',
    updatedAt: null,
    author: '@claire',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [],
    my: null,
    read: false,
    reaction: null,
    reactions: {},
    ...overrides
  }
}

function task(
  id: number,
  subject: string,
  dueOn: string | null,
  overrides: Partial<TaskActivity> = {}
): TaskActivity {
  return {
    id,
    threadId: null,
    module: 'impayes',
    targetRef: `LOC-${id}`,
    id_bail: `LOC-${id}`,
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-12-20T08:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [{ actor: '@alice', role: 'assignation' }],
    type: 'tache',
    status: 'ouvert',
    subject,
    content: null,
    details: { assignes: ['@alice'] },
    ...overrides
  }
}

function activityEntry(row: ActivityListItem): FeedEntry {
  return { kind: 'activity', row }
}

function phraseText(entry: FeedEntry, context: 'notification' | 'team', viewerLogin?: string) {
  const statement = buildWorkFeedStatement(entry, { context, viewerLogin })
  const rendered = statement.parts
    .map((part) => {
      if (part.kind === 'text') return part.text
      if (part.kind === 'item') {
        const suffix = part.strike ? ':strike' : part.error ? ':err' : ''
        return `[${part.label}${suffix}]`
      }
      if (part.kind === 'person') return `@${part.actor.id}`
      return part.emoji
    })
    .join(' ')
  return {
    actor: statement.actor.id,
    rendered,
    dossier: statement.dossier,
    note: statement.note,
    isError: statement.isError
  }
}

describe('work-feed-model', () => {
  const today = '2026-12-26'

  test('formats exact French civil dates without relative shortcuts and appends different years', () => {
    expect(formatWorkFeedCivilDate('2026-12-26', today)).toEqual({
      dayKey: '2026-12-26',
      label: 'Samedi 26 décembre'
    })
    expect(formatWorkFeedCivilDate('2026-12-25', today)).toEqual({
      dayKey: '2026-12-25',
      label: 'Vendredi 25 décembre'
    })
    expect(formatWorkFeedCivilDate('2027-01-03', today)).toEqual({
      dayKey: '2027-01-03',
      label: 'Dimanche 3 janvier 2027'
    })
    expect(formatWorkFeedCivilDate(null, today)).toBeNull()
  })

  test('groups tasks by civil due date ascending with overdue flags and filters delegated collaborators', () => {
    const overdueOldest = task(1, 'Contacter la CAF', '2026-12-14')
    const overdueRecent = task(2, 'Proposer un plan', '2026-12-18')
    const dueToday = task(3, 'Réaliser une visite', '2026-12-26')
    const upcoming = task(4, 'Transmettre un dossier FSL', '2026-12-29')
    const undated = task(5, 'Classer le dossier', null)

    const delegatedOverdue = task(6, 'Relancer chauffagiste', '2026-12-21', {
      author: '@alice',
      details: { assignes: ['@claire'] }
    })
    const delegatedActiveClaire = task(7, 'Planifier EDL', '2026-12-30', {
      author: '@alice',
      details: { assignes: ['@claire'] }
    })
    const delegatedActiveBob = task(8, 'Envoyer courrier', '2026-12-26', {
      author: '@alice',
      details: { assignes: ['@bob'] }
    })

    const taskNotif = activityEntry({
      ...overdueOldest,
      my: { actor: '@alice', role: 'assignation' },
      read: false,
      reaction: null,
      reactions: {}
    })
    const unreadNote = activityEntry({
      ...baseFields(10, {
        module: 'reclamations',
        targetRef: 'REC-10',
        id_bail: null,
        id_reclamation: 'REC-10',
        occurredAt: '2026-12-26T08:14:00Z',
        author: '@marie',
        my: { actor: '@alice', role: 'mention' },
        read: false
      }),
      type: 'note',
      status: null,
      subject: null,
      content: 'Note 10',
      details: null
    })
    const readNote = activityEntry({
      ...baseFields(11, {
        module: 'reclamations',
        targetRef: 'REC-11',
        id_bail: null,
        id_reclamation: 'REC-11',
        occurredAt: '2026-12-25T07:00:00Z',
        author: '@marie',
        my: { actor: '@alice', role: 'mention' },
        read: true
      }),
      type: 'note',
      status: null,
      subject: null,
      content: 'Note 11',
      details: null
    })

    const data = buildWorkFeedData({
      notifications: [taskNotif, unreadNote, readNote],
      tasksMine: [undated, upcoming, overdueRecent, dueToday, overdueOldest],
      tasksDelegated: [delegatedActiveBob, delegatedActiveClaire, delegatedOverdue],
      todayIso: today,
      includeRead: false
    })

    expect(data.mine.hasOverdue).toBe(true)
    expect(data.mine.totalCount).toBe(5)
    expect(data.mine.days.map((day) => [day.dayKey, day.isOverdue, day.isToday])).toEqual([
      ['2026-12-14', true, false],
      ['2026-12-18', true, false],
      ['2026-12-26', false, true],
      ['2026-12-29', false, false],
      ['__undated__', false, false]
    ])
    expect(data.mine.days[0]?.items[0]?.unreadEntry).toBe(taskNotif)

    expect(data.delegatedCollaborators.map((c) => [c.key, c.totalCount, c.overdueCount])).toEqual([
      ['user:claire', 2, 1],
      ['user:bob', 1, 0]
    ])

    const claireOnly = filterDelegatedTasksByCollaborator(data.delegatedItems, 'user:claire', today)
    expect(claireOnly.days.map((day) => day.items.map((item) => item.row.id))).toEqual([[6], [7]])

    expect(data.unreadNotificationCount).toBe(2)
    expect(data.notificationDays.map((day) => day.dayKey)).toEqual(['2026-12-26', '2026-12-20'])
  })

  test('includes read notifications when includeRead is true', () => {
    const unread = activityEntry({
      ...baseFields(10, { read: false, occurredAt: '2026-12-26T08:00:00Z' }),
      type: 'note',
      status: null,
      subject: null,
      content: 'Non lue',
      details: null
    })
    const read = activityEntry({
      ...baseFields(11, { read: true, occurredAt: '2026-12-25T08:00:00Z' }),
      type: 'note',
      status: null,
      subject: null,
      content: 'Lue',
      details: null
    })

    const data = buildWorkFeedData({
      notifications: [unread, read],
      tasksMine: [],
      tasksDelegated: [],
      todayIso: today,
      includeRead: true
    })

    expect(data.notificationDays).toHaveLength(2)
    expect(data.unreadNotificationCount).toBe(1)
  })

  test('resolves dossier refs: hides UUIDs, strips rotation suffix, keeps solo modules without ref', () => {
    expect(
      workFeedDossierRef({
        module: 'automatisations',
        id_lot: null,
        id_bail: null,
        id_reclamation: null,
        targetRef: '01a2a66-e889-740f-b662-782327b5ad9b'
      })
    ).toEqual({
      modKey: 'automations',
      moduleLabel: 'Automatisations',
      refCode: null
    })

    expect(
      workFeedDossierRef({
        module: 'collectes',
        id_lot: null,
        id_bail: null,
        id_reclamation: null,
        targetRef: 'sls-2026'
      })
    ).toEqual({ modKey: 'intake', moduleLabel: 'Collectes', refCode: null })

    expect(
      workFeedDossierRef({
        module: 'relocation',
        id_lot: null,
        id_bail: null,
        id_reclamation: null,
        targetRef: 'LOT-0027::initial'
      })
    ).toEqual({
      modKey: 'relocation',
      moduleLabel: 'Relocation',
      refCode: 'LOT-0027'
    })
  })

  test('strips leading self @mention in notes while preserving other @mentions for inline chips', () => {
    expect(
      cleanWorkFeedNote('@alice diagnostic conforme, prévenir @thomas lundi.', 'alice@exemple.fr')
    ).toBe('Diagnostic conforme, prévenir @thomas lundi.')
    expect(cleanWorkFeedNote('@thomas vérifier la peinture', 'alice@exemple.fr')).toBe(
      '@thomas vérifier la peinture'
    )
  })

  test('maps 100% of the 11 ACTIVITY_TYPES + boost + update into single-sentence statements without guillemets', () => {
    // 1. update
    const updateStmt = phraseText(
      {
        kind: 'update',
        entry: {
          slug: 'desktop-0-41',
          title: 'Desktop 0.41',
          date: '2026-12-20'
        },
        isRead: false
      },
      'notification'
    )
    expect(updateStmt.rendered).toBe('a publié [Desktop 0.41] dans')
    expect(updateStmt.dossier).toEqual({
      modKey: 'updates',
      moduleLabel: 'Mises à jour',
      refCode: null
    })

    // 2. boost
    const boostStmt = phraseText(
      activityEntry({
        ...baseFields(1, {
          module: 'reclamations',
          id_bail: null,
          id_reclamation: 'LOT-0158',
          targetRef: 'LOT-0158',
          boost: {
            reactor: '@sophie',
            emoji: '👍',
            reactedAt: '2026-12-23T09:00:00Z'
          }
        }),
        type: 'note',
        status: null,
        subject: null,
        content: 'Dossier priorisé.',
        details: null
      }),
      'notification'
    )
    expect(boostStmt.actor).toBe('sophie')
    expect(boostStmt.rendered).toBe('a réagi 👍 à votre note dans')
    expect(boostStmt.rendered).not.toContain('«')

    // 3. note variants (created, edited, mention, AI synthesis, reported)
    expect(
      phraseText(
        activityEntry({
          ...baseFields(2, { author: '@thomas' }),
          type: 'note',
          status: null,
          subject: null,
          content: 'Appel gardien confirmé.',
          details: null
        }),
        'team'
      ).rendered
    ).toBe('A laissé une note dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(3, {
            author: '@claire',
            updatedAt: '2026-12-26T10:00:00Z'
          }),
          type: 'note',
          status: null,
          subject: null,
          content: 'Mise à jour.',
          details: null
        }),
        'team'
      ).rendered
    ).toBe('A modifié une note dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(4, {
            author: '@thomas',
            my: { actor: '@alice', role: 'mention' }
          }),
          type: 'note',
          status: null,
          subject: null,
          content: '@alice prêt CALEOL.',
          details: null
        }),
        'notification',
        'alice'
      )
    ).toMatchObject({
      rendered: 'vous a mentionné dans',
      note: 'Prêt CALEOL.'
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(5, { author: '@agent' }),
          type: 'note',
          status: null,
          subject: null,
          content: 'Beaune, T1 de 34 m².',
          details: null
        }),
        'team'
      ).rendered
    ).toBe('A publié une synthèse dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(6, { author: '@agent' }),
          type: 'note',
          status: 'signale',
          report: {
            by: '@thomas',
            at: '2026-12-22T10:00:00Z',
            reason: 'Numéro obsolète.'
          },
          subject: null,
          content: 'Réponse IA',
          details: null
        }),
        'team'
      )
    ).toMatchObject({
      actor: 'thomas',
      rendered: 'A signalé une réponse IA dans',
      note: 'Numéro obsolète.',
      isError: true
    })

    // 4. tache variants (assigned, self-created, completed, ignored, notification assigned)
    expect(
      phraseText(
        activityEntry({
          ...baseFields(7, { author: '@claire' }),
          type: 'tache',
          status: 'ouvert',
          subject: 'Contacter la CAF',
          content: null,
          details: { assignes: ['@julien'] }
        }),
        'team'
      ).rendered
    ).toBe('A affecté [Contacter la CAF] à @julien dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(8, { author: '@karim' }),
          type: 'tache',
          status: 'ouvert',
          subject: 'Proposer un plan',
          content: null,
          details: { assignes: ['@karim'] }
        }),
        'team'
      ).rendered
    ).toBe('A créé [Proposer un plan] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(9, { author: '@claire' }),
          type: 'tache',
          status: 'termine',
          subject: 'Contacter la CAF',
          content: null,
          details: {
            assignes: ['@claire'],
            resultat: 'Versement APL réactivé.'
          }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A terminé [Contacter la CAF] dans',
      note: 'Versement APL réactivé.'
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(10, { author: '@julien' }),
          type: 'tache',
          status: 'ignore',
          subject: 'Relance téléphonique',
          content: null,
          details: { assignes: ['@julien'], motif: 'Doublon syndic.' }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A ignoré [Relance téléphonique:strike] dans',
      note: 'Doublon syndic.'
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(11, {
            author: '@claire',
            my: { actor: '@alice', role: 'assignation' }
          }),
          type: 'tache',
          status: 'ouvert',
          subject: 'Contacter la CAF',
          content: 'Relancer Mme Martin',
          details: { assignes: ['@alice'] }
        }),
        'notification',
        'alice'
      ).rendered
    ).toBe('vous a affecté [Contacter la CAF] dans')

    // 5. message_sortant variants (lu, echoue, email, importe, postal, lrar, ere, lre, hors_envoi, impossible)
    expect(
      phraseText(
        activityEntry({
          ...baseFields(12, { channel: 'rcs' }),
          type: 'message_sortant',
          status: 'lu',
          subject: null,
          content: 'Bonjour',
          details: { destinataire: 'locataire' }
        }),
        'team'
      ).rendered
    ).toBe('A envoyé un RCS (lu) dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(13, { channel: 'sms' }),
          type: 'message_sortant',
          status: 'echoue',
          subject: null,
          content: 'Bonjour',
          details: {
            destinataire: 'locataire',
            motif_echec: 'Numéro invalide.'
          }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'N’a pas pu envoyer un SMS dans',
      note: 'Numéro invalide.',
      isError: true
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(14, { channel: 'email' }),
          type: 'message_sortant',
          status: 'importe',
          subject: 'Objet',
          content: 'Corps',
          details: { destinataire: 'locataire' }
        }),
        'team'
      ).rendered
    ).toBe('A importé un courriel dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(15, {
            channel: 'lettre_recommandee_avec_accuse_de_reception'
          }),
          type: 'message_sortant',
          status: 'envoye',
          subject: null,
          content: null,
          details: { destinataire: 'locataire' }
        }),
        'team'
      ).rendered
    ).toBe('A envoyé une LRAR dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(16, { channel: 'courrier_simple' }),
          type: 'message_sortant',
          status: 'hors_envoi',
          subject: null,
          content: null,
          details: { destinataire: 'locataire' }
        }),
        'team'
      ).rendered
    ).toBe('A consigné un courrier dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(17, { author: '@agent', channel: null }),
          type: 'message_sortant',
          status: 'impossible',
          subject: null,
          content: null,
          details: { destinataire: 'locataire' }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'N’a trouvé aucun canal joignable dans',
      isError: true
    })

    // 6. message_entrant variants (reply, imported, auto-reply)
    expect(
      phraseText(
        activityEntry({
          ...baseFields(18, { author: 'locataire', channel: 'email' }),
          type: 'message_entrant',
          status: null,
          channel: 'email',
          subject: 'Attestation',
          content: 'Voici mon attestation.',
          details: null
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A répondu par courriel dans',
      note: 'Voici mon attestation.'
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(19, { author: 'locataire', channel: 'email' }),
          type: 'message_entrant',
          status: null,
          channel: 'email',
          subject: null,
          content: 'Le chauffagiste est passé.',
          details: { importe_par: '@julien' }
        }),
        'team'
      )
    ).toMatchObject({
      actor: 'julien',
      rendered: 'A importé une réponse locataire dans',
      note: 'Le chauffagiste est passé.'
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(20, { author: 'locataire', channel: 'email' }),
          type: 'message_entrant',
          status: null,
          channel: 'email',
          subject: 'Absence',
          content: 'Je suis absent.',
          details: { est_reponse_automatique: true }
        }),
        'team'
      ).rendered
    ).toBe('A envoyé une réponse automatique dans')

    // 7. changement variants (phase, panier, referents, tags, pause, dispo, EDLS)
    expect(
      phraseText(
        activityEntry({
          ...baseFields(21, { module: 'impayes' }),
          type: 'changement',
          status: null,
          subject: 'etape',
          content: null,
          details: { avant: 'Relance', apres: 'Précontentieux' }
        }),
        'team'
      ).rendered
    ).toBe('A passé en [Précontentieux] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(22, {
            module: 'relocation',
            id_lot: 'LOT-0026',
            id_bail: null
          }),
          type: 'changement',
          status: null,
          subject: 'etape',
          content: null,
          details: { avant: 'En cours', apres: 'Prêt CALEOL' }
        }),
        'team'
      ).rendered
    ).toBe('A déplacé vers [Prêt CALEOL] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(23),
          type: 'changement',
          status: null,
          subject: 'referents',
          content: null,
          details: { avant: [], apres: ['@karim'] }
        }),
        'team'
      ).rendered
    ).toBe('A affecté le dossier à @karim dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(24),
          type: 'changement',
          status: null,
          subject: 'etiquettes',
          content: null,
          details: { avant: [], apres: ['+65 ans', 'Redémarrage APL'] }
        }),
        'team'
      ).rendered
    ).toBe('A mis à jour les tags [+65 ans] [Redémarrage APL] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(25, { module: 'assurances' }),
          type: 'changement',
          status: null,
          subject: 'pause',
          content: null,
          details: { avant: 'non', apres: 'oui' }
        }),
        'team'
      ).rendered
    ).toBe('A mis les relances en pause dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(26, { module: 'relocation' }),
          type: 'changement',
          status: null,
          subject: 'disponibilite_du_logement_le',
          content: null,
          details: { avant: null, apres: '2027-01-14' }
        }),
        'team'
      ).rendered
    ).toBe('A fixé la disponibilité au 14 janv. dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(27, { module: 'relocation' }),
          type: 'changement',
          status: null,
          subject: 'etat_des_lieux_sortie_realise_le',
          content: null,
          details: { avant: null, apres: '2026-12-22' }
        }),
        'team'
      ).rendered
    ).toBe('A enregistré l’état des lieux de sortie (22 déc.) dans')

    // 8. attestation_assurance variants
    expect(
      phraseText(
        activityEntry({
          ...baseFields(28, { module: 'assurances', author: '@agent' }),
          type: 'attestation_assurance',
          status: 'a_valider',
          subject: null,
          content: null,
          details: {
            source: 'pepin',
            assureur: 'MAIF',
            controles: [
              { cle: 'adresse', libelle: 'Adresse', statut: 'fail' },
              { cle: 'dates', libelle: 'Dates', statut: 'fail' }
            ]
          }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A détecté 2 anomalies sur l’attestation MAIF dans',
      isError: true
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(29, { module: 'assurances' }),
          type: 'attestation_assurance',
          status: 'rejete',
          subject: null,
          content: null,
          details: { source: 'humain', assureur: 'Allianz', controles: [] },
          attestation: { motif: 'Adresse non conforme.' }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A rejeté l’attestation Allianz dans',
      note: 'Adresse non conforme.',
      isError: true
    })

    expect(
      phraseText(
        activityEntry({
          ...baseFields(30, { module: 'assurances' }),
          type: 'attestation_assurance',
          status: 'valide',
          subject: null,
          content: null,
          details: { source: 'humain', assureur: 'MAIF', controles: [] }
        }),
        'team'
      ).rendered
    ).toBe('A validé l’attestation MAIF dans')

    // 9. dossier_impayes
    expect(
      phraseText(
        activityEntry({
          ...baseFields(31),
          type: 'dossier_impayes',
          status: 'finalise',
          subject: null,
          content: null,
          details: {} as never,
          caseFile: {} as never
        }),
        'team'
      ).rendered
    ).toBe('A finalisé le plan d’apurement dans')

    // 10. campagne
    expect(
      phraseText(
        activityEntry({
          ...baseFields(32, {
            module: 'campagnes',
            id_bail: null,
            targetRef: 'camp-1'
          }),
          type: 'campagne',
          status: 'en_cours',
          subject: 'Relance RCS impayés',
          content: null,
          details: {
            source: 'board',
            mode: 'envoi',
            totaux: { total: 45, reussis: 18 }
          }
        }),
        'team'
      ).rendered
    ).toBe('A lancé [Relance RCS impayés] (18/45) dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(33, {
            module: 'campagnes',
            id_bail: null,
            targetRef: 'camp-2'
          }),
          type: 'campagne',
          status: 'echoue',
          subject: 'Envoi LRAR lot B',
          content: null,
          details: {
            source: 'board',
            mode: 'envoi',
            totaux: { total: 10, echecs: 10 }
          }
        }),
        'team'
      )
    ).toMatchObject({
      rendered: 'A échoué sur [Envoi LRAR lot B:err] dans',
      isError: true
    })

    // 11. automatisation, collecte, brouillon_ia
    expect(
      phraseText(
        activityEntry({
          ...baseFields(34, {
            module: 'automatisations',
            author: 'automatisation',
            id_bail: null,
            targetRef: '01a2a66-e889-740f-b662-782327b5ad9b'
          }),
          type: 'automatisation',
          status: null,
          subject: 'Rapport flash d’astreinte',
          content: '<h1>Rapport</h1>',
          details: null
        }),
        'notification'
      ).rendered
    ).toBe('a généré [Rapport flash d’astreinte] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(35, {
            module: 'collectes',
            author: 'locataire',
            id_bail: null,
            targetRef: 'intake-1'
          }),
          type: 'collecte',
          status: null,
          subject: 'Enquête SLS 2026',
          content: null,
          details: null
        }),
        'team'
      ).rendered
    ).toBe('A répondu à [Enquête SLS 2026] dans')

    expect(
      phraseText(
        activityEntry({
          ...baseFields(36),
          type: 'brouillon_ia',
          status: 'finalise',
          subject: 'Synthèse commission impayés',
          content: 'Contenu',
          details: {
            competence: 'impayes',
            mission: 'synthese',
            evaluation: {
              note: 5,
              par: '@claire',
              le: '2026-12-22T10:00:00Z'
            }
          }
        }),
        'team'
      )
    ).toMatchObject({
      actor: 'claire',
      rendered: 'A noté 5/5 [Synthèse commission impayés] dans'
    })
  })

  test('groups team feed by civil day then actor in stable order (followed → Pierre → external)', () => {
    const entries: FeedEntry[] = [
      activityEntry({
        ...baseFields(1, {
          author: 'locataire',
          occurredAt: '2026-12-26T12:00:00Z',
          channel: 'rcs'
        }),
        type: 'message_entrant',
        status: null,
        channel: 'rcs',
        subject: null,
        content: 'Virement effectué',
        details: null
      }),
      activityEntry({
        ...baseFields(2, {
          author: '@agent',
          occurredAt: '2026-12-26T11:00:00Z'
        }),
        type: 'note',
        status: null,
        subject: null,
        content: 'Synthèse',
        details: null
      }),
      activityEntry({
        ...baseFields(3, {
          author: '@thomas',
          occurredAt: '2026-12-26T10:00:00Z'
        }),
        type: 'note',
        status: null,
        subject: null,
        content: 'Note Thomas',
        details: null
      }),
      activityEntry({
        ...baseFields(4, {
          author: '@claire',
          occurredAt: '2026-12-26T09:00:00Z'
        }),
        type: 'note',
        status: null,
        subject: null,
        content: 'Note Claire',
        details: null
      })
    ]

    const team = buildTeamFeedData({
      entries,
      todayIso: today,
      followedAuthors: ['@claire', '@thomas']
    })

    expect(team.filterActors.map((actor) => actor.key)).toEqual([
      'user:claire',
      'user:thomas',
      '__pierre__',
      'ext:tenant:locataire'
    ])
    expect(team.days).toHaveLength(1)
    expect(team.days[0]?.label).toBe('Samedi 26 décembre')
    expect(team.days[0]?.blocks.map((block) => block.actorKey)).toEqual([
      'user:claire',
      'user:thomas',
      '__pierre__',
      'ext:tenant:locataire'
    ])

    const filtered = buildTeamFeedData({
      entries,
      todayIso: today,
      followedAuthors: ['@claire', '@thomas'],
      selectedActorKey: 'user:thomas'
    })
    expect(filtered.days[0]?.items).toHaveLength(1)
    expect(filtered.days[0]?.blocks.map((b) => b.actorKey)).toEqual(['user:thomas'])
  })
})
