import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { actorToken } from '../../../../shared/activities'
import {
  blankAdult,
  blankChild,
  blankInstallment,
  blankSchedule,
  emptyRepaymentCaseFile,
  type RepaymentCaseFile,
  type RepaymentChronologyAction
} from '../../../../shared/repayment-case-file'
import { createActivity as postActivity } from '../../../routes/activities'
import type { User } from '../../../utils/_schema'
import { listActivities } from '../../../utils/activities/query'
import { latestRepaymentStates, repaymentActionHistory } from '../../../utils/activities/repayment'
import { createActivity, deleteActivity, patchActivity } from '../../../utils/activities/write'
import { importRows } from '../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('dossier_impayes_activities', {
  scope: 'each'
})
const DATABASE = paths.database
const ALICE = 'alice@example.org'
const BOB = 'bob@example.org'

function caseFileFixture(
  adults = 1,
  overrides: {
    id_client?: string
    id_bail?: string
    id_lot?: string | null
    chronologie?: RepaymentChronologyAction[]
  } = {}
): RepaymentCaseFile {
  const forms = emptyRepaymentCaseFile()
  forms.donnees_communes.identification.id_client = overrides.id_client ?? 'CLI-1'
  forms.donnees_communes.identification.id_bail = overrides.id_bail ?? 'LOC-1'
  forms.donnees_communes.identification.id_lot = overrides.id_lot ?? null
  forms.donnees_communes.foyer.adultes = Array.from({ length: adults }, (_, index) => ({
    ...blankAdult(`personne_${index + 1}`),
    prenom: 'Alice',
    nom: 'Martin'
  }))
  forms.donnees_communes.foyer.enfants = [
    { ...blankChild('enfant_1'), prenom: 'Lina', nom: 'Martin' }
  ]
  forms.echeancier = blankSchedule()
  forms.echeancier.echeances = [blankInstallment('2026-11-05', 150)]
  forms.chronologie = overrides.chronologie ?? []
  return forms
}

describe('repayment case file activity lifecycle', () => {
  it('updates a single row in place, separates 0-PII details from technique.formulaire, and tracks updatedBy', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture(1, { id_lot: 'LOT-1' })
    })
    expect(created.type).toBe('dossier_impayes')
    expect(created.status).toBe('brouillon')
    expect(created.author).toBe(actorToken(ALICE))
    expect(
      listActivities(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-1',
        type: 'dossier_impayes'
      })
    ).toHaveLength(1)

    // Verify zero PII in public `details` column
    using checkDb = new Database(DATABASE, { readonly: true })
    const raw = checkDb
      .query<{ details: string; technique: string }, [number]>(
        'SELECT details, technique FROM activites WHERE id_activite = ?'
      )
      .get(created.id)!
    expect(raw.details).not.toContain('Martin')
    expect(raw.details).not.toContain('Alice')
    expect(raw.technique).toContain('Martin')

    const firstEdit = patchActivity(ALICE, created.id, {
      operation: 'saveRepaymentCaseFile',
      caseFile: caseFileFixture(2, { id_lot: 'LOT-1' })
    })
    expect(firstEdit.id).toBe(created.id)
    expect(firstEdit.occurredAt).toBe(created.occurredAt)
    expect(firstEdit.author).toBe(created.author)
    expect(firstEdit.updatedBy).toBe(actorToken(ALICE))
    expect(firstEdit.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(firstEdit.id_client).toBe(created.id_client)
    expect(firstEdit.id_bail).toBe(created.id_bail)
    expect(firstEdit.id_lot).toBe(created.id_lot)
    expect(firstEdit.type).toBe('dossier_impayes')
    if (firstEdit.type === 'dossier_impayes') {
      expect(firstEdit.caseFile.donnees_communes.foyer).toMatchObject({
        adultes: [{ prenom: 'Alice' }, { prenom: 'Alice' }],
        enfants: [{ prenom: 'Lina' }]
      })
    }

    const secondEdit = patchActivity(BOB, created.id, {
      operation: 'saveRepaymentCaseFile',
      caseFile: caseFileFixture(3, { id_lot: 'LOT-1' })
    })
    expect(secondEdit.id).toBe(created.id)
    expect(secondEdit.occurredAt).toBe(created.occurredAt)
    expect(secondEdit.author).toBe(actorToken(ALICE))
    expect(secondEdit.updatedBy).toBe(actorToken(BOB))
    if (secondEdit.type === 'dossier_impayes') {
      expect(secondEdit.caseFile.donnees_communes.foyer.adultes).toHaveLength(3)
    }
  })

  it('rejects changing id_client or id_lot on save', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture(1, { id_client: 'CLI-1', id_lot: 'LOT-1' })
    })

    expect(() =>
      patchActivity(ALICE, created.id, {
        operation: 'saveRepaymentCaseFile',
        caseFile: caseFileFixture(1, { id_client: 'CLI-2', id_lot: 'LOT-1' })
      })
    ).toThrow(/identifiants du dossier/)

    expect(() =>
      patchActivity(ALICE, created.id, {
        operation: 'saveRepaymentCaseFile',
        caseFile: caseFileFixture(1, { id_client: 'CLI-1', id_lot: 'LOT-2' })
      })
    ).toThrow(/identifiants du dossier/)
  })

  it('enforces one active case file per lease in SQLite via partial unique index', () => {
    createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture()
    })
    using db = new Database(DATABASE)
    expect(() =>
      db.run(
        `INSERT INTO activites (
           module, type, id_dossier, id_bail, date_heure, modifie_le, auteur, statut
         ) VALUES ('impayes', 'dossier_impayes', 'LOC-1', 'LOC-1', '2026-09-10T10:00:00Z', '2026-09-10T10:00:00Z', '@alice', 'brouillon')`
      )
    ).toThrow(/UNIQUE/)
  })

  it('transitions brouillon -> finalise -> cloture, forbids editing non-drafts, and unlocks new dossier after closure', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture()
    })
    const finalized = patchActivity(ALICE, created.id, {
      operation: 'transitionRepaymentCaseFile',
      status: 'finalise'
    })
    expect(finalized.status).toBe('finalise')
    if (finalized.type === 'dossier_impayes') {
      expect(finalized.details.historique_statuts?.map((e) => e.statut)).toEqual([
        'brouillon',
        'finalise'
      ])
    }

    expect(() =>
      patchActivity(ALICE, created.id, {
        operation: 'saveRepaymentCaseFile',
        caseFile: caseFileFixture(2)
      })
    ).toThrow(/brouillon/)

    const closed = patchActivity(BOB, created.id, {
      operation: 'transitionRepaymentCaseFile',
      status: 'cloture'
    })
    expect(closed.status).toBe('cloture')
    expect(() =>
      patchActivity(ALICE, created.id, {
        operation: 'transitionRepaymentCaseFile',
        status: 'finalise'
      })
    ).toThrow(/immuable/)

    // A new active dossier can now be created for the same lease
    const replacement = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture()
    })
    expect(replacement.id).not.toBe(created.id)
    expect(replacement.status).toBe('brouillon')
    expect(() => deleteActivity(ALICE, replacement.id)).toThrow(/Forbidden/)
  })

  it('requires the client and lease identifiers and keeps them on the activity', () => {
    const missing = emptyRepaymentCaseFile()
    missing.donnees_communes.identification.id_bail = 'LOC-1'
    expect(() =>
      createActivity(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-1',
        type: 'dossier_impayes',
        caseFile: missing
      })
    ).toThrow(/identifiants client et bail/)

    const mismatched = emptyRepaymentCaseFile()
    mismatched.donnees_communes.identification.id_client = 'CLI-1'
    mismatched.donnees_communes.identification.id_bail = 'LOC-2'
    expect(() =>
      createActivity(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-1',
        type: 'dossier_impayes',
        caseFile: mismatched
      })
    ).toThrow(/ne correspond pas/)

    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_client = 'CLI-9'
    forms.donnees_communes.identification.id_bail = 'LOC-9'
    forms.donnees_communes.identification.id_lot = 'LOT-9'
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-9',
      type: 'dossier_impayes',
      caseFile: forms
    })
    expect(created).toMatchObject({
      id_client: 'CLI-9',
      id_bail: 'LOC-9',
      id_lot: 'LOT-9',
      module: 'impayes',
      targetRef: 'LOC-9'
    })
  })

  it('keeps the typed client when the tenant is absent from the housing stock', async () => {
    const db = new Database(DATABASE)
    await importRows(db, 'baux', [{ id_client: 'OTHER', id_bail: 'OTHER', id_lot: 'LOT-OTHER' }])
    db.close()
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_client = 'CLI-8'
    forms.donnees_communes.identification.id_bail = 'LOC-8'
    forms.donnees_communes.identification.id_lot = 'LOT-8'
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-8',
      type: 'dossier_impayes',
      caseFile: forms
    })
    expect(created).toMatchObject({
      id_client: 'CLI-8',
      id_bail: 'LOC-8',
      id_lot: 'LOT-8'
    })
  })

  it('returns 400 JSON for invalid case file content via HTTP POST /activities', async () => {
    const app = new Hono<{ Variables: { user: User } }>()
    app.use('*', async (context, next) => {
      context.set('user', {
        email: ALICE,
        isAdministrator: false,
        moduleIds: ['repayment'],
        profileId: null
      })
      await next()
    })
    app.post('/activities', postActivity)
    const response = await app.request('/activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'impayes',
        targetRef: 'LOC-1',
        type: 'dossier_impayes',
        caseFile: { version: 1, titre: "Plan d'apurement" }
      })
    })
    expect(response.status).toBe(400)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_body' }
    })
  })
})

describe('repayment case file chronology & historical stages', () => {
  it('stores chronology actions on the case file and projects them into repayment state & history', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture(1, {
        chronologie: [
          {
            realisee_le: '2024-03-01',
            libelle_action: 'Visiter à domicile',
            commentaire: 'Porte close'
          }
        ]
      })
    })

    const updated = patchActivity(ALICE, created.id, {
      operation: 'saveRepaymentCaseFile',
      caseFile: caseFileFixture(1, {
        chronologie: [
          {
            realisee_le: '2024-05-02',
            libelle_action: 'Saisir la CTESI',
            commentaire: null
          }
        ]
      })
    })
    expect(updated.id).toBe(created.id)

    using db = new Database(DATABASE, { readonly: true })
    expect(latestRepaymentStates(db, ['LOC-1']).get('LOC-1')).toMatchObject({
      derniere_action_realisee: 'Saisir la CTESI',
      date_derniere_action_realisee: '2024-05-02T00:00:00Z'
    })
    expect([...(repaymentActionHistory(db, ['LOC-1']).get('LOC-1') ?? [])]).toEqual([
      'Saisir la CTESI'
    ])

    patchActivity(ALICE, updated.id, {
      operation: 'saveRepaymentCaseFile',
      caseFile: caseFileFixture(1, { chronologie: [] })
    })
    expect(
      latestRepaymentStates(db, ['LOC-1']).get('LOC-1')?.derniere_action_realisee ?? null
    ).toBeNull()
    expect(repaymentActionHistory(db, ['LOC-1']).get('LOC-1')).toBeUndefined()
  })

  it('records historicalStages as dated changement rows on create and save', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture(),
      historicalStages: [{ etape: 'Amiable', date: '2024-04-01', note: 'Accord oral' }]
    })

    function stageRows() {
      using db = new Database(DATABASE, { readonly: true })
      return db
        .query<
          {
            date_heure: string
            objet: string
            contenu: string | null
            details: string
          },
          []
        >(
          `SELECT date_heure, objet, contenu, details
           FROM activites
           WHERE type = 'changement' AND objet = 'etape'
           ORDER BY date_heure ASC, id_activite ASC`
        )
        .all()
        .map((row) => ({ ...row, details: JSON.parse(row.details) }))
    }

    expect(stageRows()).toEqual([
      {
        date_heure: '2024-04-01T00:00:00Z',
        objet: 'etape',
        contenu: 'Accord oral',
        details: { avant: null, apres: 'Amiable' }
      }
    ])

    patchActivity(ALICE, created.id, {
      operation: 'saveRepaymentCaseFile',
      caseFile: caseFileFixture(),
      historicalStages: [{ etape: 'Pré-contentieux', date: '2024-06-01' }]
    })
    expect(stageRows()).toHaveLength(2)
    expect(stageRows()[1]).toEqual({
      date_heure: '2024-06-01T00:00:00Z',
      objet: 'etape',
      contenu: null,
      details: { avant: 'Amiable', apres: 'Pré-contentieux' }
    })
  })
})
