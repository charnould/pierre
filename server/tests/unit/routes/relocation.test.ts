import { beforeEach, describe, expect, it } from 'bun:test'

import { createApp } from '../../../app'
import { closeReadonlyDatastore, openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { deleteAllUsers } from '../../../utils/handle-user'
import { writeSetup } from '../../../utils/setup-store'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const app = createApp()

async function signInCookie(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

withTestDatastore('relocation_routes', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

let relocCookie = ''
let noAccessCookie = ''

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
  using db = openDatastore()
  for (const table of ['patrimoine', 'communes', 'baux', 'candidatures', 'prestations_travaux']) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  db.run('DELETE FROM activites')
  db.run("DELETE FROM settings WHERE key IN ('relocation', 'relocation/AGENTS.md')")

  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY,
    id_bail_occupant TEXT,
    statut_patrimonial TEXT,
    nature_du_lot TEXT,
    code_commune_insee TEXT,
    loyer_mensuel_hors_charges_en_euros REAL
  )`)
  db.run(`CREATE TABLE communes (code_commune_insee TEXT PRIMARY KEY, nom_commune TEXT)`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY,
    id_client TEXT,
    id_lot_principal TEXT,
    debut_bail_le TEXT,
    fin_juridique_bail_le TEXT,
    liberation_physique_le TEXT
  )`)
  ensureDatastoreIndexes(db)

  db.run(`INSERT INTO communes VALUES ('21231', 'Dijon')`)
  db.run(
    `INSERT INTO patrimoine VALUES ('LOT-1', NULL, 'en_exploitation', 'logement', '21231', 500)`
  )
  db.run(
    `INSERT INTO baux VALUES ('BAIL-1', 'CLI-1', 'LOT-1', '2022-01-01', '2026-01-01', '2026-01-01')`
  )

  await createTestUser({
    email: 'reloc@example.org',
    isAdministrator: false,
    moduleIds: ['relocation'],
    profileId: null
  })
  await createTestUser({
    email: 'tickets@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    profileId: null
  })
  relocCookie = await signInCookie('reloc@example.org')
  noAccessCookie = await signInCookie('tickets@example.org')
})

describe('relocation routes, RBAC & change-policy', () => {
  it('enforces RBAC on GET /relocation and works out of the box without settings["relocation"]', async () => {
    const denied = await app.request('/relocation', {
      headers: { Cookie: noAccessCookie }
    })
    expect(denied.status).toBe(403)

    const ok = await app.request('/relocation', {
      headers: { Cookie: relocCookie }
    })
    expect(ok.status).toBe(200)
    const body = (await ok.json()) as {
      data: {
        today: string
        missingTables: string[]
        rotations: Array<{ id_dossier: string }>
      }
    }
    expect(body.data.missingTables).toEqual([])
    expect(body.data.rotations).toHaveLength(1)
    expect(body.data.rotations[0]?.id_dossier).toBe('LOT-1::BAIL-1')
  })

  it('validates targetRef format, dateSources, buckets (etape), and facets on POST /activities', async () => {
    // 403 without relocation module
    const forbidden = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: noAccessCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'note',
        content: 'test'
      })
    })
    expect(forbidden.status).toBe(403)

    // 400 on invalid targetRef format (missing ::)
    const badRef = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1',
        type: 'note',
        content: 'test'
      })
    })
    expect(badRef.status).toBe(400)

    // Valid note attaches id_lot ONLY (no leak to b_out)
    const noteRes = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'note',
        content: 'Vérifier les clés'
      })
    })
    expect(noteRes.status).toBe(201)
    const noteData = (
      (await noteRes.json()) as {
        data: { id_lot: string; id_bail: string | null }
      }
    ).data
    expect(noteData.id_lot).toBe('LOT-1')
    expect(noteData.id_bail).toBeNull()

    // 400 on ERP-managed date
    const erpDateRes = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etat_des_lieux_sortie_prevu_le',
        after: '2026-06-20'
      })
    })
    expect(erpDateRes.status).toBe(400)

    // Enable pierre dateSources -> outgoing date attaches b_out, incoming before b_in attaches null
    await writeSetup(
      'relocation',
      new TextEncoder().encode(
        JSON.stringify({
          dateSources: {
            etat_des_lieux_sortie_prevu_le: 'pierre',
            signature_bail_le: 'pierre'
          }
        })
      )
    )
    const outDateRes = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etat_des_lieux_sortie_prevu_le',
        after: '2026-06-20'
      })
    })
    expect(outDateRes.status).toBe(201)
    const outDateData = (
      (await outDateRes.json()) as {
        data: {
          id_bail: string | null
          id_client: string | null
          details: { avant: unknown; apres: unknown }
        }
      }
    ).data
    expect(outDateData.id_bail).toBe('BAIL-1')
    expect(outDateData.id_client).toBe('CLI-1')
    expect(outDateData.details).toEqual({ avant: null, apres: '2026-06-20' })

    // Incoming date before b_in exists in ERP -> allowed, id_bail = null
    const inDateRes = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'signature_bail_le',
        after: '2026-06-25'
      })
    })
    expect(inDateRes.status).toBe(201)
    const inDateData = ((await inDateRes.json()) as { data: { id_bail: string | null } }).data
    expect(inDateData.id_bail).toBeNull()

    // etape change rejected when no buckets are configured (default [])
    const noBucketsRes = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etape',
        after: 'En cours'
      })
    })
    expect(noBucketsRes.status).toBe(400)

    // Configure additional buckets -> invalid bucket rejected, configured bucket and return to En cours accepted
    await writeSetup(
      'relocation',
      new TextEncoder().encode(
        JSON.stringify({
          dateSources: {
            etat_des_lieux_sortie_prevu_le: 'pierre',
            signature_bail_le: 'pierre'
          },
          buckets: ['Travaux lourds', 'Écartés']
        })
      )
    )

    const badBucket = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etape',
        after: 'Panier inexistant'
      })
    })
    expect(badBucket.status).toBe(400)

    const goodBucket = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etape',
        after: 'Travaux lourds'
      })
    })
    expect(goodBucket.status).toBe(201)

    const backToDefault = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'etape',
        after: 'En cours'
      })
    })
    expect(backToDefault.status).toBe(201)

    const restoreAvail = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: relocCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'relocation',
        targetRef: 'LOT-1::BAIL-1',
        type: 'changement',
        field: 'disponibilite_du_logement_le',
        after: null
      })
    })
    expect(restoreAvail.status).toBe(201)
    const availData = (
      (await restoreAvail.json()) as {
        data: { details: { avant: unknown; apres: unknown } }
      }
    ).data
    expect(availData.details).toEqual({ avant: null, apres: null })
  })
})
