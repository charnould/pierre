import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { list_activities } from '../../../utils/activities/query'
import { latest_repayment_states } from '../../../utils/activities/repayment'
import { get_activity } from '../../../utils/activities/rows'
import { create_activity, delete_activity, patch_activity } from '../../../utils/activities/write'
import {
  ALICE,
  BOB,
  CLAIRE,
  mention,
  seed_users,
  use_activities_test_env,
  user
} from './activities-test-env'

const paths = use_activities_test_env('action_lifecycle')

const openTask = (targetRef: string, assignee = BOB, dueOn = '2026-08-30') => ({
  module: 'impayes' as const,
  targetRef,
  type: 'tache' as const,
  subject: 'Contacter le garant',
  dueOn,
  assignees: [assignee],
  content: 'Premier contact.'
})

describe('action lifecycle', () => {
  it('planifie, réalise, replanifie, ignore puis supprime une tâche in-place', async () => {
    await seed_users(ALICE, BOB, CLAIRE)
    const created = create_activity(ALICE, openTask('LOC-ACTION'))

    expect(created).toMatchObject({
      type: 'tache',
      status: 'ouvert',
      subject: 'Contacter le garant',
      dueOn: '2026-08-30',
      content: 'Premier contact.'
    })
    expect(
      list_activities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache',
        taskStatus: 'ouvert'
      }).map((row) => row.id)
    ).toEqual([created.id])
    expect(created.mentions).toContainEqual(mention(BOB, 'assignation'))

    const completed = patch_activity(CLAIRE, created.id, {
      operation: 'completeTask',
      result: 'Garant joint.'
    })
    expect(completed.id).toBe(created.id)
    expect(completed.updatedBy).toBe(user(CLAIRE))
    expect(completed).toMatchObject({
      type: 'tache',
      status: 'termine',
      details: {
        assignes: [user(BOB)],
        resultat: 'Garant joint.'
      }
    })
    if (completed.type === 'tache') {
      expect(completed.details.historique_statuts?.map((entry) => entry.statut)).toEqual([
        'ouvert',
        'termine'
      ])
    }
    using completedDb = new Database(paths.database, { readonly: true })
    expect(latest_repayment_states(completedDb, ['LOC-ACTION']).get('LOC-ACTION')).toMatchObject({
      derniere_action_realisee: 'Contacter le garant'
    })

    const reopened = patch_activity(ALICE, completed.id, {
      operation: 'reopenTask',
      assignees: [BOB],
      dueOn: '2026-09-02'
    })
    expect(reopened.id).toBe(created.id)
    expect(reopened).toMatchObject({
      type: 'tache',
      status: 'ouvert',
      dueOn: '2026-09-02',
      details: { assignes: [user(BOB)] }
    })

    const ignored = patch_activity(ALICE, reopened.id, {
      operation: 'ignoreTask',
      reason: 'Sans objet.'
    })
    expect(ignored.id).toBe(created.id)
    expect(ignored.updatedBy).toBe(user(ALICE))
    expect(ignored).toMatchObject({
      type: 'tache',
      status: 'ignore',
      details: { motif: 'Sans objet.' }
    })
    expect(
      list_activities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache'
      }).map((row) => row.id)
    ).toEqual([ignored.id])

    delete_activity(ALICE, ignored.id)
    expect(get_activity(created.id)).toBeNull()
    expect(
      list_activities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache'
      })
    ).toEqual([])
  })

  it('supprime une note par DELETE physique', () => {
    const message = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MESSAGE',
      type: 'note',
      content: 'Message sensible'
    })

    delete_activity(ALICE, message.id)
    expect(get_activity(message.id)).toBeNull()
  })

  it('refuse une tâche ouverte sans échéance', async () => {
    await seed_users(ALICE, BOB)
    expect(() =>
      create_activity(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-NO-DUE',
        type: 'tache',
        subject: 'Sans date',
        assignees: [BOB]
      })
    ).toThrow(/échéance/)
  })

  it('liste mes tâches et celles que j’ai assignées, triées par échéance', async () => {
    await seed_users(ALICE, BOB, CLAIRE)
    const mineLater = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MINE-LATER',
      type: 'tache',
      subject: 'Plus tard',
      assignees: [ALICE],
      dueOn: '2026-09-10'
    })
    const mineSooner = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MINE-SOONER',
      type: 'tache',
      subject: 'Plus tôt',
      assignees: [ALICE],
      dueOn: '2026-09-02'
    })
    const delegated = create_activity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-DELEGATED',
      type: 'tache',
      subject: 'Pour Bob',
      assignees: [BOB],
      dueOn: '2026-09-05'
    })
    create_activity(BOB, {
      module: 'impayes',
      targetRef: 'LOC-BOB-OWN',
      type: 'tache',
      subject: 'À Bob par Bob',
      assignees: [BOB],
      dueOn: '2026-09-01'
    })

    expect(
      list_activities(ALICE, {
        type: 'tache',
        taskStatus: 'ouvert',
        assignee: 'me',
        order: 'due_asc'
      }).map((row) => row.id)
    ).toEqual([mineSooner.id, mineLater.id])

    expect(
      list_activities(ALICE, {
        type: 'tache',
        taskStatus: 'ouvert',
        createdBy: 'me',
        assignee: 'other',
        order: 'due_asc'
      }).map((row) => row.id)
    ).toEqual([delegated.id])
  })

  it('autorise tout collaborateur à ignorer une tâche ouverte', async () => {
    await seed_users(ALICE, BOB, CLAIRE)
    const created = create_activity(ALICE, openTask('LOC-IGNORE'))

    const ignored = patch_activity(CLAIRE, created.id, {
      operation: 'ignoreTask',
      reason: 'Plus nécessaire.'
    })

    expect(ignored).toMatchObject({
      id: created.id,
      updatedBy: user(CLAIRE),
      type: 'tache',
      status: 'ignore',
      details: { motif: 'Plus nécessaire.' }
    })
  })

  it('stocke les colonnes métier 0-PII autosuffisantes pour un LLM', async () => {
    await seed_users(ALICE, BOB)
    const created = create_activity(ALICE, openTask('LOC-LLM'))
    const completed = patch_activity(BOB, created.id, {
      operation: 'completeTask',
      result: 'Promesse confirmée.'
    })
    const db = new Database(paths.database)
    const rows = db
      .query<{ activity: string }, [string]>(
        `SELECT json_object(
           'id_activite', id_activite,
           'date_heure', date_heure,
           'auteur', auteur,
           'type', type,
           'statut', statut,
           'objet', objet,
           'details', json(details)
         ) AS activity
         FROM activites
         WHERE module = 'impayes' AND id_dossier = ?
         ORDER BY date_heure ASC, id_activite ASC`
      )
      .all('LOC-LLM')
      .map((row) => JSON.parse(row.activity) as Record<string, unknown>)
    db.close()

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id_activite: created.id,
      auteur: user(ALICE),
      type: 'tache',
      statut: 'termine',
      objet: 'Contacter le garant',
      details: {
        assignes: [user(BOB)],
        resultat: 'Promesse confirmée.'
      }
    })
    expect(completed.id).toBe(created.id)
  })
})
