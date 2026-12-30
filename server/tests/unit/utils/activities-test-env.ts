import { Database } from 'bun:sqlite'

import { actorToken } from '../../../../shared/activities'
import { insertActiviteRow } from '../../../utils/activities/rows'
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

export function user(email: string) {
  return actorToken(email)
}

export function mention(email: string, role: 'mention' | 'assignation' = 'mention') {
  return {
    actor: user(email),
    role
  }
}

export async function seedUsers(...emails: string[]): Promise<void> {
  for (const email of emails) {
    await createTestUser({
      email,
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    })
  }
}

export function insertRepaymentChange(
  field: 'etape' | 'referents' | 'etiquettes',
  leaseId: string,
  occurredAt: string,
  before: string | string[] | null,
  after: string | string[] | null,
  content: string | null = null
) {
  const db = new Database(datastorePaths().database)
  try {
    insertActiviteRow(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: leaseId,
      facets: {
        id_client: null,
        id_bail: leaseId,
        id_lot: null,
        id_reclamation: null
      },
      date_heure: occurredAt,
      auteur: user(ALICE),
      objet: field,
      contenu: content,
      details: { avant: before, apres: after }
    })
  } finally {
    db.close()
  }
}

export function setupActivitiesTestEnv(label = 'activites') {
  return withTestDatastore(label, { scope: 'each' })
}
