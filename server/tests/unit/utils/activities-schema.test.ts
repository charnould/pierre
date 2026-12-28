import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { actorToken } from '../../../../shared/activities'
import {
  emptyRepaymentCaseFile,
  type RepaymentCaseFile
} from '../../../../shared/repayment-case-file'
import { insertActiviteRow } from '../../../utils/activities/rows'
import { createActivity, deleteActivity, patchActivity } from '../../../utils/activities/write'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('activities_schema', { scope: 'each' })
const DATASTORE_PATH = paths.database
const ALICE = 'alice@exemple.fr'
function user(email: string) {
  return actorToken(email)
}

function caseFileFixture(): RepaymentCaseFile {
  const forms = emptyRepaymentCaseFile()
  forms.donnees_communes.identification.id_client = 'CLI-1'
  forms.donnees_communes.identification.id_bail = 'LOC-1'
  return forms
}

describe('activites schema', () => {
  it('crée un id entier autoincrement et un timestamp ISO sans millisecondes', () => {
    const created = createActivity(ALICE, {
      module: 'reclamations',
      targetRef: 'REQ-1',
      type: 'note',
      content: 'Bonjour'
    })
    expect(typeof created.id).toBe('number')
    expect(Number.isInteger(created.id)).toBe(true)
    expect(created.id).toBeGreaterThan(0)
    expect(created.type).toBe('note')
    expect(created.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(created.author).toBe(user(ALICE))
    expect(created.mentions).toEqual([])
    expect(created.threadId).toBeNull()
  })

  it('interdit l’édition et la suppression d’une communication côté serveur', () => {
    const db = new Database(DATASTORE_PATH)
    const inserted = insertActiviteRow(db, {
      date_heure: '2026-01-01T00:00:00Z',
      module: 'impayes',
      id_dossier: 'LOC-1',
      auteur: user(ALICE),
      facets: {
        id_client: null,
        id_bail: 'LOC-1',
        id_lot: null,
        id_reclamation: null
      },
      type: 'message_sortant',
      canal: 'email',
      statut: 'soumis',
      contenu: 'Hi',
      details: { destinataire: 'locataire' }
    })
    db.close()

    expect(() =>
      patchActivity(ALICE, inserted.id_activite, {
        operation: 'editNote',
        content: 'Modifié'
      })
    ).toThrow(/immutable/)
    expect(() => deleteActivity(ALICE, inserted.id_activite)).toThrow(/Forbidden/)
  })

  it('impose l’unicité d’un dossier d’impayés actif par bail et interdit sa suppression', () => {
    const created = createActivity(ALICE, {
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'dossier_impayes',
      caseFile: caseFileFixture()
    })
    expect(() =>
      createActivity(ALICE, {
        module: 'impayes',
        targetRef: 'LOC-1',
        type: 'dossier_impayes',
        caseFile: caseFileFixture()
      })
    ).toThrow(/existe déjà/)
    expect(() => deleteActivity(ALICE, created.id)).toThrow(/Forbidden/)
  })

  it('indexe les 8 parcours chauds de la table activites et le login unique users', () => {
    const db = new Database(DATASTORE_PATH)
    const indexes = db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all()
      .map((row) => row.name)
    db.close()
    expect(indexes).toContain('idx_activites_dossier')
    expect(indexes).toContain('idx_activites_changements')
    expect(indexes).toContain('idx_activites_bail')
    expect(indexes).toContain('idx_activites_lot')
    expect(indexes).toContain('idx_activites_ouvertes')
    expect(indexes).toContain('idx_activites_dossier_impayes_actif')
    expect(indexes).toContain('idx_activites_fournisseur')
    expect(indexes).toContain('idx_activites_idempotence')
    expect(indexes).toContain('idx_users_login')
  })

  it('rejette un JSON non objet ou un auteur préfixé à la frontière SQLite CHECK', () => {
    using db = new Database(DATASTORE_PATH)
    expect(() =>
      db.run(
        `INSERT INTO activites (
           module, type, id_dossier, date_heure, modifie_le, auteur, details
         ) VALUES ('reclamations', 'note', 'REQ-1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', ?, '[]')`,
        [user(ALICE)]
      )
    ).toThrow(/CHECK/)
    expect(() =>
      db.run(
        `INSERT INTO activites (
           module, type, id_dossier, date_heure, modifie_le, auteur
         ) VALUES ('reclamations', 'note', 'REQ-1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'user:alice@exemple.fr')`
      )
    ).toThrow(/CHECK/)
  })
})
