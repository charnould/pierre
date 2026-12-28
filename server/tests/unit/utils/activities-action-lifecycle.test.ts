import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { listActivities } from '../../../utils/activities/query'
import { latestRepaymentStates } from '../../../utils/activities/repayment'
import { getActivity } from '../../../utils/activities/rows'
import { createActivity, deleteActivity, patchActivity } from '../../../utils/activities/write'
import {
  ALICE,
  BOB,
  CLAIRE,
  mention,
  seedUsers,
  setupActivitiesTestEnv,
  user
} from './activities-test-env'

const paths = setupActivitiesTestEnv('action_lifecycle')

function openTask(targetRef: string, assignee = BOB, dueOn = '2026-08-30') {
  return {
    module: 'impayes' as const,
    targetRef,
    type: 'tache' as const,
    subject: 'Contacter le garant',
    dueOn,
    assignees: [assignee],
    content: 'Premier contact.'
  }
}

describe('action lifecycle', () => {
  it('planifie, réalise, replanifie, ignore puis supprime une tâche in-place', async () => {
    await seedUsers(ALICE, BOB, CLAIRE)
    const created = createActivity(ALICE, openTask('LOC-ACTION'))

    expect(created).toMatchObject({
      type: 'tache',
      status: 'ouvert',
      subject: 'Contacter le garant',
      dueOn: '2026-08-30',
      content: 'Premier contact.'
    })
    expect(
      listActivities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache',
        taskStatus: 'ouvert'
      }).map((row) => row.id)
    ).toEqual([created.id])
    expect(created.mentions).toContainEqual(mention(BOB, 'assignation'))

    const completed = patchActivity(CLAIRE, created.id, {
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
    expect(latestRepaymentStates(completedDb, ['LOC-ACTION']).get('LOC-ACTION')).toMatchObject({
      derniere_action_realisee: 'Contacter le garant'
    })

    const reopened = patchActivity(ALICE, completed.id, {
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

    const ignored = patchActivity(ALICE, reopened.id, {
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
      listActivities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache'
      }).map((row) => row.id)
    ).toEqual([ignored.id])

    deleteActivity(ALICE, ignored.id)
    expect(getActivity(created.id)).toBeNull()
    expect(
      listActivities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-ACTION',
        type: 'tache'
      })
    ).toEqual([])
  })

  it('supprime une note par DELETE physique', () => {
    const message = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MESSAGE',
      type: 'note',
      content: 'Message sensible'
    })

    deleteActivity(ALICE, message.id)
    expect(getActivity(message.id)).toBeNull()
  })

  it('refuse une tâche ouverte sans échéance', async () => {
    await seedUsers(ALICE, BOB)
    expect(() =>
      createActivity(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-NO-DUE',
        type: 'tache',
        subject: 'Sans date',
        assignees: [BOB]
      })
    ).toThrow(/échéance/)
  })

  it('liste mes tâches et celles que j’ai assignées, triées par échéance', async () => {
    await seedUsers(ALICE, BOB, CLAIRE)
    const mineLater = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MINE-LATER',
      type: 'tache',
      subject: 'Plus tard',
      assignees: [ALICE],
      dueOn: '2026-09-10'
    })
    const mineSooner = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-MINE-SOONER',
      type: 'tache',
      subject: 'Plus tôt',
      assignees: [ALICE],
      dueOn: '2026-09-02'
    })
    const delegated = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-DELEGATED',
      type: 'tache',
      subject: 'Pour Bob',
      assignees: [BOB],
      dueOn: '2026-09-05'
    })
    createActivity(BOB, {
      module: 'impayes',
      targetRef: 'LOC-BOB-OWN',
      type: 'tache',
      subject: 'À Bob par Bob',
      assignees: [BOB],
      dueOn: '2026-09-01'
    })

    expect(
      listActivities(ALICE, {
        type: 'tache',
        taskStatus: 'ouvert',
        assignee: 'me',
        order: 'due_asc'
      }).map((row) => row.id)
    ).toEqual([mineSooner.id, mineLater.id])

    expect(
      listActivities(ALICE, {
        type: 'tache',
        taskStatus: 'ouvert',
        createdBy: 'me',
        assignee: 'other',
        order: 'due_asc'
      }).map((row) => row.id)
    ).toEqual([delegated.id])
  })

  it('autorise tout collaborateur à ignorer une tâche ouverte', async () => {
    await seedUsers(ALICE, BOB, CLAIRE)
    const created = createActivity(ALICE, openTask('LOC-IGNORE'))

    const ignored = patchActivity(CLAIRE, created.id, {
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
    await seedUsers(ALICE, BOB)
    const created = createActivity(ALICE, openTask('LOC-LLM'))
    const completed = patchActivity(BOB, created.id, {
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
