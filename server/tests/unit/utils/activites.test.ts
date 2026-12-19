import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { mentionOf } from '../../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../../shared/agent-identity'
import { list_activities } from '../../../utils/activities/query'
import { latest_repayment_states } from '../../../utils/activities/repayment'
import { get_activity } from '../../../utils/activities/rows'
import { ActivitiesError, CreateActivityInput } from '../../../utils/activities/schema'
import {
  create_activity,
  create_trusted_activity,
  delete_activity,
  patch_activity
} from '../../../utils/activities/write'
import { create_inbound } from '../../../utils/communications/storage'
import {
  ADMIN,
  ALICE,
  BOB,
  CDUBOIS,
  CLAIRE,
  DATASTORE_PATH,
  insert_repayment_change,
  JEAN,
  mention,
  seed_users,
  use_activities_test_env,
  user
} from './activities-test-env'

use_activities_test_env()

describe('create_activity', () => {
  it('facette une réclamation et résout @login + destinataires vers @login', async () => {
    await seed_users(ALICE, JEAN, BOB, CLAIRE)
    const db = new Database(DATASTORE_PATH)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT, id_bail TEXT, id_lot TEXT)')
    db.run('CREATE TABLE patrimoine (id_lot TEXT, id_bail_occupant TEXT)')
    db.run('CREATE TABLE baux (id_bail TEXT, id_client TEXT, id_lot_principal TEXT)')
    db.run("INSERT INTO reclamations VALUES ('REQ-1', 'BAIL-1', 'LOT-1')")
    db.run("INSERT INTO patrimoine VALUES ('LOT-1', 'BAIL-1')")
    db.run("INSERT INTO baux VALUES ('BAIL-1', 'CLI-1', 'LOT-1')")
    db.close()

    const created = create_activity(ALICE, {
      module: 'reclamations',
      targetRef: 'REQ-1',
      type: 'note',
      recipients: ['jean.dupont', BOB],
      content: 'Point avec @claire'
    })
    expect(created).toMatchObject({
      module: 'reclamations',
      targetRef: 'REQ-1',
      author: user(ALICE),
      id_client: 'CLI-1',
      id_bail: 'BAIL-1',
      id_lot: 'LOT-1',
      id_reclamation: 'REQ-1',
      type: 'note',
      channel: null,
      content: 'Point avec @claire',
      details: null
    })
    expect(created.mentions).toEqual([mention(CLAIRE), mention(JEAN), mention(BOB)])
    expect(list_activities(JEAN, { inbox: true })).toHaveLength(1)
    expect(list_activities('jean@exemple.fr', { inbox: true })).toHaveLength(0)

    patch_activity(JEAN, created.id, { operation: 'setMentionRead', read: true })
    const after = list_activities(JEAN, { inbox: true })[0]!
    expect(after.my).toEqual(mention(JEAN))
    expect(after.read).toBe(true)
    expect(list_activities(JEAN, { inbox: true, unreadOnly: true })).toHaveLength(0)

    const unreadResult = patch_activity(JEAN, created.id, {
      operation: 'setMentionRead',
      read: false
    })
    expect(unreadResult.id).toBe(created.id)
    expect(unreadResult.type).toBe('note')
    expect(list_activities(JEAN, { inbox: true })[0]?.read).toBe(false)
    expect(list_activities(JEAN, { inbox: true, unreadOnly: true }).map((row) => row.id)).toEqual([
      created.id
    ])
  })

  it('ignore un @login inconnu et résout @pierre vers @agent', async () => {
    await seed_users(ALICE, BOB, 'pierre@exemple.fr')
    const created = create_activity(ALICE, {
      module: 'reclamations',
      targetRef: 'REQ-AGENT',
      type: 'note',
      recipients: [user(BOB), 'ghost', 'pierre'],
      content: 'Vu @inconnu et @bob et @pierre'
    })
    expect(created.mentions).toEqual([
      mention(BOB),
      { actor: DESKTOP_AGENT_ACTOR, role: 'mention' }
    ])
    expect(list_activities(DESKTOP_AGENT_ACTOR, { inbox: true })).toHaveLength(1)
    expect(list_activities('pierre@exemple.fr', { inbox: true })).toHaveLength(0)
  })

  it('conserve l’auto-mention et rejette un type non autorisé', async () => {
    await seed_users(ADMIN)
    const created = create_activity(ADMIN, {
      module: 'impayes',
      targetRef: 'LOC-2',
      type: 'note',
      content: '@admin rappel perso'
    })
    expect(created.mentions).toEqual([mention(ADMIN)])
    expect(list_activities(ADMIN, { inbox: true })[0]?.id).toBe(created.id)

    expect(
      CreateActivityInput.safeParse({
        module: 'automatisations',
        targetRef: 'auto-1',
        type: 'automatisation',
        content: '<h1>Rapport</h1>'
      }).success
    ).toBe(false)
  })

  it('valide les types fermés et les auteurs fiables', () => {
    expect(
      CreateActivityInput.safeParse({
        module: 'reclamations',
        targetRef: 'REQ-1',
        type: 'note.published',
        content: 'ancien type'
      }).success
    ).toBe(false)
    const generated = create_trusted_activity({
      module: 'reclamations',
      targetRef: 'REQ-1',
      type: 'brouillon_ia',
      subject: 'Mémo',
      content: 'Contenu',
      competence: 'reclamations.synthese',
      mission: 'synthese',
      author: '@agent'
    })
    expect(generated).toMatchObject({
      type: 'brouillon_ia',
      status: 'brouillon',
      author: '@agent',
      subject: 'Mémo',
      content: 'Contenu'
    })
  })
})

describe('latest_repayment_states', () => {
  it('projette l’étape, la dernière tâche réalisée et le référent', async () => {
    await seed_users(ALICE, CDUBOIS)
    insert_repayment_change('etape', 'LOC-1', '2026-06-10T10:00:00Z', 'non_traites', 'amiable')
    insert_repayment_change('referents', 'LOC-1', '2026-06-10T11:00:00Z', [], [user(CDUBOIS)])
    const created = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'tache',
      subject: 'Joindre le locataire',
      dueOn: '2026-06-15',
      assignees: [ALICE]
    })
    patch_activity(ALICE, created.id, {
      operation: 'completeTask',
      result: 'Locataire joint'
    })

    const db = new Database(DATASTORE_PATH)
    const states = latest_repayment_states(db, ['LOC-1'])
    db.close()
    expect(states.get('LOC-1')).toMatchObject({
      bucket: 'amiable',
      derniere_action_realisee: 'Joindre le locataire',
      gestionnaire: user(CDUBOIS),
      referents: [user(CDUBOIS)]
    })
  })

  it('gère la désassignation, le vidage des étiquettes et les événements antidatés', () => {
    insert_repayment_change('etape', 'LOC-2', '2026-06-10T10:00:00Z', null, 'amiable')
    // Antidated phase change must NOT overwrite newer phase
    insert_repayment_change('etape', 'LOC-2', '2026-01-01T10:00:00Z', null, 'contentieux')
    insert_repayment_change('referents', 'LOC-2', '2026-06-10T11:00:00Z', [], [user(CDUBOIS)])
    insert_repayment_change('referents', 'LOC-2', '2026-06-10T12:00:00Z', [user(CDUBOIS)], [])
    insert_repayment_change('etiquettes', 'LOC-2', '2026-06-10T11:00:00Z', [], ['Urgent'])
    insert_repayment_change('etiquettes', 'LOC-2', '2026-06-10T12:00:00Z', ['Urgent'], [])

    const db = new Database(DATASTORE_PATH)
    const state = latest_repayment_states(db, ['LOC-2']).get('LOC-2')
    db.close()
    expect(state).toMatchObject({
      bucket: 'amiable',
      gestionnaire: null,
      referents: [],
      tags: []
    })
  })

  it('ignore les autres modules et notifie le référent sur un entrant', async () => {
    await seed_users(CDUBOIS)
    insert_repayment_change('referents', 'LOC-5', '2026-06-10T10:00:00Z', [], [user(CDUBOIS)])
    create_trusted_activity({
      module: 'reclamations',
      targetRef: 'REQ-5',
      type: 'changement',
      field: 'referents',
      after: ['@autre'],
      occurredAt: '2099-08-26T19:00:00Z',
      author: 'systeme'
    })

    const inbound = create_inbound({
      module: 'impayes',
      targetRef: 'LOC-5',
      channel: 'email',
      senderRole: 'locataire',
      occurredAt: '2026-08-26T20:00:00Z',
      body: 'Réponse'
    })
    expect(inbound.mentions).toEqual([mention(CDUBOIS)])
  })
})

describe('in-place item mutations, boosts & deletes', () => {
  it('édite une note in-place et met à jour updatedAt / updatedBy', async () => {
    await seed_users(ALICE, BOB)
    const created = create_activity(ALICE, {
      module: 'reclamations',
      targetRef: 'REQ-EDIT',
      type: 'note',
      content: 'Salut @bob'
    })
    const updated = patch_activity(ALICE, created.id, {
      operation: 'editNote',
      content: 'Bonjour @bob'
    })
    expect(updated).toMatchObject({
      id: created.id,
      type: 'note',
      threadId: created.threadId,
      updatedBy: user(ALICE),
      content: 'Bonjour @bob'
    })
    expect(updated.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(get_activity(created.id)?.content).toBe('Bonjour @bob')
  })

  it('projette lecture, réaction multi-acteurs et inbox boost avec setBoostRead', async () => {
    await seed_users(ALICE, BOB, CLAIRE)
    const created = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-REACTION',
      type: 'note',
      recipients: [BOB],
      content: 'Relance effectuée'
    })
    patch_activity(BOB, created.id, { operation: 'setMentionRead', read: true })
    patch_activity(BOB, created.id, { operation: 'setBoost', emoji: '👍' })
    patch_activity(CLAIRE, created.id, { operation: 'setBoost', emoji: '🎉' })

    const source = list_activities(BOB, {
      module: created.module,
      targetRef: created.targetRef
    }).find((row) => row.id === created.id)!
    expect(source.read).toBe(true)
    expect(source.reaction).toBe('👍')
    expect(source.reactions).toEqual({
      [user(BOB)]: '👍',
      [user(CLAIRE)]: '🎉'
    })
    expect(mentionOf(source.mentions, user(BOB))).toEqual(mention(BOB))

    const aliceInbox = list_activities(ALICE, { inbox: true, unreadOnly: true })
    expect(aliceInbox).toHaveLength(2)
    expect(
      aliceInbox.map((row) => row.boost?.emoji ?? '').sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    ).toEqual(['🎉', '👍'])

    patch_activity(ALICE, created.id, {
      operation: 'setBoostRead',
      reactor: user(BOB),
      read: true
    })
    expect(list_activities(ALICE, { inbox: true, unreadOnly: true })).toHaveLength(1)
    expect(list_activities(ALICE, { inbox: true, unreadOnly: true })[0]?.boost?.reactor).toBe(
      user(CLAIRE)
    )
    expect(() =>
      patch_activity(BOB, created.id, {
        operation: 'setBoostRead',
        reactor: user(BOB),
        read: true
      })
    ).toThrow(ActivitiesError)
  })

  it('supprime une note physiquement et refuse un auteur étranger', () => {
    const first = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-WITHDRAW',
      type: 'note',
      content: 'Première'
    })
    const second = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-WITHDRAW',
      type: 'note',
      content: 'Privé'
    })
    expect(() => delete_activity(BOB, second.id)).toThrow(ActivitiesError)
    expect(() => patch_activity(ALICE, second.id, { operation: 'setBoost', emoji: '👍' })).toThrow(
      ActivitiesError
    )
    delete_activity(ALICE, second.id)
    const rows = list_activities(ALICE, { module: second.module, targetRef: second.targetRef })
    expect(rows.map((row) => row.id)).toEqual([first.id])
  })
})
