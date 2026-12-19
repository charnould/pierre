import { Database } from 'bun:sqlite'

import { actorToken } from '../../../../shared/activities'
import { insert_activite_row } from '../../../utils/activities/rows'
import { datastorePaths, testDatastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { createTestUser } from '../../test-user'

const TEST_PATHS = testDatastorePaths('activites')
export const DATASTORE_PATH = TEST_PATHS.database

export const ALICE = 'alice@exemple.fr'
export const BOB = 'bob@exemple.fr'
export const CLAIRE = 'claire@exemple.fr'
export const JEAN = 'jean.dupont@exemple.fr'
export const ADMIN = 'admin@exemple.fr'
export const CDUBOIS = 'cdubois@example.org'

export const user = (email: string) => actorToken(email)

export const mention = (email: string, role: 'mention' | 'assignation' = 'mention') => ({
  actor: user(email),
  role
})

export const seed_users = async (...emails: string[]): Promise<void> => {
  for (const email of emails) {
    await createTestUser({
      email,
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: []
    })
  }
}

export const insert_repayment_change = (
  field: 'etape' | 'referents' | 'etiquettes',
  id_bail: string,
  occurred_at: string,
  before: string | string[] | null,
  after: string | string[] | null,
  content: string | null = null
) => {
  const db = new Database(datastorePaths().database)
  try {
    insert_activite_row(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: id_bail,
      facets: { id_client: null, id_bail, id_lot: null, id_reclamation: null },
      date_heure: occurred_at,
      auteur: user(ALICE),
      objet: field,
      contenu: content,
      details: { avant: before, apres: after }
    })
  } finally {
    db.close()
  }
}

export function use_activities_test_env(label = 'activites') {
  return withTestDatastore(label, { scope: 'each' })
}
