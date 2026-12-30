import { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'
import * as XLSX from 'xlsx'

import { DATASTORE_TABLES } from '../../../../../../shared/core-data'
import {
  deleteKnowledgeSourceController,
  getKnowledge,
  getKnowledgeSourcePreview,
  patchKnowledgeSource,
  postKnowledgeSources,
  putKnowledgeProfileSources,
  toKnowledgeSourceDto
} from '../../../../../routes/knowledge/handlers'
import type { User } from '../../../../../utils/_schema'
import { authorizeAdministrator } from '../../../../../utils/authorize-role'
import * as markdownFormatter from '../../../../../utils/format-markdown'
import * as buildCoordinator from '../../../../../utils/knowledge/build-coordinator'
import {
  completeKnowledgeBuild,
  createKnowledgeBuild
} from '../../../../../utils/knowledge/knowledge-builds'
import { getKnowledgeCatalogSnapshot } from '../../../../../utils/knowledge/knowledge-sources'
import { datastorePaths } from '../../../../../utils/paths'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../../seed-setup'

const ADMIN: User = {
  email: 'admin@example.org',
  isAdministrator: true,
  moduleIds: [],
  profileId: null
}
const USER: User = {
  ...ADMIN,
  email: 'user@example.org',
  isAdministrator: false
}

const BASE_CORE_FILES: Record<string, string> = {
  'core.patrimoine.csv':
    'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,en_exploitation,logement,21231\n',
  'core.baux.csv':
    'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,2020-01-01\n',
  'core.communes.csv':
    'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n'
}

async function buildCoreZip(
  extra: Record<string, string>,
  options: { includeSocle?: boolean; stamp?: string } = {}
) {
  const files = options.includeSocle === false ? { ...extra } : { ...BASE_CORE_FILES, ...extra }
  const stamp = options.stamp ?? '2026-12-02T06:00:00'
  const entries: Record<string, string> = { ...files }
  if (options.includeSocle !== false && !('core.meta.json' in entries)) {
    entries['core.meta.json'] = JSON.stringify({
      version_standard: '1.0',
      fuseau_horaire_iana: 'Europe/Paris',
      extractions: Object.fromEntries(Object.keys(files).map((name) => [name, stamp]))
    })
  }
  const bytes = await new Bun.Archive(entries, { format: 'zip' }).bytes()
  return new File([bytes], 'core-data-hlm.zip')
}

function buildWorkbookBytes(sheets: Array<[string, unknown[][]]>) {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as number[])
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  const actor = c.req.header('x-test-user')
  if (actor === 'admin') c.set('user', ADMIN)
  if (actor === 'user') c.set('user', USER)
  await next()
})
app.get('/knowledge', authorizeAdministrator, getKnowledge)
app.post('/knowledge/sources', authorizeAdministrator, postKnowledgeSources)
app.get('/knowledge/sources/:id/preview', authorizeAdministrator, getKnowledgeSourcePreview)
app.patch('/knowledge/sources/:id', authorizeAdministrator, patchKnowledgeSource)
app.delete('/knowledge/sources/:id', authorizeAdministrator, deleteKnowledgeSourceController)
app.put('/knowledge/profiles/:profileId', authorizeAdministrator, putKnowledgeProfileSources)

function request(path: string, init: RequestInit = {}, actor: 'admin' | 'user' | null = 'admin') {
  const headers = new Headers(init.headers)
  if (actor && !headers.has('x-test-user')) headers.set('x-test-user', actor)
  return app.request(path, { ...init, headers })
}

withTestDatastore('admin_knowledge', {
  afterInit: async () => {
    await seedInstanceSetup()
  }
})

beforeEach(() => {
  const db = new Database(datastorePaths().database)
  db.run('DELETE FROM knowledge_records')
  db.close()
})

describe('administrator knowledge API', () => {
  it('derives Core Data bindings directly on the flat DTO', () => {
    const dto = toKnowledgeSourceDto({
      id: 'source-1',
      originalName: 'core.reclamations.csv',
      fileType: 'csv',
      sizeBytes: 1,
      contentHash: null,
      fileHash: null,
      title: 'reclamations',
      sheetName: null,
      headerRow: null,
      headerHash: null,
      profileIds: ['default'],
      createdAt: '2026-09-10T12:00:00.000Z',
      updatedAt: '2026-09-10T12:00:00.000Z'
    })

    expect(dto.coreDataTable).toBe('reclamations')
  })

  it('requires an administrator role', async () => {
    expect((await request('/knowledge', {}, 'user')).status).toBe(403)
  })

  it('never rebuilds after UI configuration changes', async () => {
    const initial = new FormData()
    initial.set('files[]', new File(['version 1'], 'Manuel.md'))
    const uploaded = (await (
      await request('/knowledge/sources', { method: 'POST', body: initial })
    ).json()) as {
      data: { sources: Array<{ source: { id: string; updatedAt: string } }> }
    }
    const source = uploaded.data.sources[0]!.source
    const requestBuild = spyOn(buildCoordinator, 'requestKnowledgeBuild').mockImplementation(
      () => null as never
    )

    try {
      const patched = await request(`/knowledge/sources/${source.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updatedAt: source.updatedAt,
          title: 'Manuel'
        })
      })
      expect(patched.status).toBe(200)

      // PATCH rejects profileIds (profile assignments live exclusively on PUT /knowledge/profiles/:id)
      const rejectedPatch = await request(`/knowledge/sources/${source.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updatedAt: source.updatedAt,
          title: 'Manuel',
          profileIds: ['default']
        })
      })
      expect(rejectedPatch.status).toBe(400)

      const replacement = new FormData()
      replacement.set('files[]', new File(['version 2'], 'Manuel.md'))
      expect(
        (
          await request('/knowledge/sources', {
            method: 'POST',
            body: replacement
          })
        ).status
      ).toBe(201)
      expect((await request(`/knowledge/sources/${source.id}`, { method: 'DELETE' })).status).toBe(
        200
      )
      expect(requestBuild).not.toHaveBeenCalled()
    } finally {
      requestBuild.mockRestore()
    }
  })

  it('reports only unpublished changes that affect build inputs', async () => {
    const form = new FormData()
    form.set('files[]', new File(['# Guide'], 'Guide.md'))
    const uploaded = (await (
      await request('/knowledge/sources', { method: 'POST', body: form })
    ).json()) as {
      data: { sources: Array<{ source: { id: string; updatedAt: string } }> }
    }
    let source = uploaded.data.sources[0]!.source
    const build = createKnowledgeBuild('manual', null)
    completeKnowledgeBuild(build.id, {
      catalogFingerprint: getKnowledgeCatalogSnapshot().fingerprint,
      diagnostics: [],
      items: [],
      coreFingerprint: null
    })

    expect(
      (
        (await (await request('/knowledge')).json()) as {
          data: { needsRebuild: boolean }
        }
      ).data.needsRebuild
    ).toBe(false)

    source = (
      (await (
        await request(`/knowledge/sources/${source.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updatedAt: source.updatedAt,
            title: 'Guide renommé'
          })
        })
      ).json()) as { data: { source: { id: string; updatedAt: string } } }
    ).data.source
    expect(
      (
        (await (await request('/knowledge')).json()) as {
          data: { needsRebuild: boolean }
        }
      ).data.needsRebuild
    ).toBe(false)

    const requestBuild = spyOn(buildCoordinator, 'requestKnowledgeBuild').mockImplementation(
      () => null as never
    )
    try {
      const assigned = await request('/knowledge/profiles/default', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceIds: [source.id] })
      })
      expect(assigned.status).toBe(200)
      expect(await assigned.json()).toEqual({
        data: {
          profileId: 'default',
          sourceIds: [source.id],
          buildTriggered: true
        }
      })
      expect(requestBuild).toHaveBeenCalledTimes(1)
    } finally {
      requestBuild.mockRestore()
    }
    expect(
      (
        (await (await request('/knowledge')).json()) as {
          data: { needsRebuild: boolean }
        }
      ).data.needsRebuild
    ).toBe(true)
  })

  it('marks an unassigned Core Data .zip upload as unpublished and rejects bare core.*.csv files', async () => {
    const build = createKnowledgeBuild('manual', null)
    completeKnowledgeBuild(build.id, {
      catalogFingerprint: getKnowledgeCatalogSnapshot().fingerprint,
      diagnostics: [],
      items: [],
      coreFingerprint: null
    })

    const bareForm = new FormData()
    bareForm.set(
      'files[]',
      new File(
        ['id_prestation,id_commande,commande_emise_le\nTRV-1-01,TRV-1,2026-11-01\n'],
        'core.prestations_travaux.csv'
      )
    )
    const bareRes = await request('/knowledge/sources', {
      method: 'POST',
      body: bareForm
    })
    expect(bareRes.status).toBe(400)
    expect(await bareRes.json()).toMatchObject({
      error: { code: 'core_zip_required' }
    })

    const zipForm = new FormData()
    zipForm.set(
      'files[]',
      await buildCoreZip({
        'core.prestations_travaux.csv':
          'id_prestation,id_commande,commande_emise_le\nTRV-1-01,TRV-1,2026-11-01\n'
      })
    )
    expect((await request('/knowledge/sources', { method: 'POST', body: zipForm })).status).toBe(
      201
    )

    expect(
      (
        (await (await request('/knowledge')).json()) as {
          data: { needsRebuild: boolean }
        }
      ).data.needsRebuild
    ).toBe(true)
  })

  it('imports Core Data from an OTTO .zip archive and accepts ordinary CSV files separately', async () => {
    const zipForm = new FormData()
    zipForm.set(
      'files[]',
      await buildCoreZip({
        'core.reclamations.csv':
          'id_reclamation,date_heure_creation,message_initial\nREQ-1,2026-12-01T08:00:00,Fuite\n'
      })
    )
    const zipRes = await request('/knowledge/sources', {
      method: 'POST',
      body: zipForm
    })
    expect(zipRes.status).toBe(201)
    const zipBody = (await zipRes.json()) as {
      data: {
        sources: Array<{
          source: {
            originalName: string
            fileType: string
            title: string
            coreDataTable: string | null
          }
        }>
      }
    }
    const recSource = zipBody.data.sources.find(
      (item) => item.source.coreDataTable === 'reclamations'
    )?.source
    expect(recSource).toMatchObject({
      originalName: 'core.reclamations.csv',
      fileType: 'csv',
      title: 'reclamations',
      coreDataTable: 'reclamations'
    })

    const ordinaryForm = new FormData()
    ordinaryForm.set('files[]', new File(['nom;valeur\nalpha;1'], 'indicateurs.csv'))
    const ordinaryRes = await request('/knowledge/sources', {
      method: 'POST',
      body: ordinaryForm
    })
    expect(ordinaryRes.status).toBe(201)
    const ordinaryBody = (await ordinaryRes.json()) as typeof zipBody
    expect(ordinaryBody.data.sources[0]?.source).toMatchObject({
      originalName: 'indicateurs.csv',
      fileType: 'csv',
      coreDataTable: null
    })
  })

  it('rejects invalid Core Data names inside .zip and keeps the previous snapshot when the new CSV cannot be read', async () => {
    const wrongName = new FormData()
    wrongName.set(
      'files[]',
      await buildCoreZip({ 'Core.reclamations.csv': 'a,b\n1,2\n' }, { includeSocle: false })
    )
    expect((await request('/knowledge/sources', { method: 'POST', body: wrongName })).status).toBe(
      400
    )

    const valid = new FormData()
    valid.set(
      'files[]',
      await buildCoreZip({
        'core.reclamations.csv': 'id_reclamation,date_heure_creation\nREQ-1,2026-12-01T08:00:00\n'
      })
    )
    const created = (await (
      await request('/knowledge/sources', { method: 'POST', body: valid })
    ).json()) as {
      data: {
        sources: Array<{ source: { contentHash: string; title: string } }>
      }
    }
    const createdRec = created.data.sources.find((s) => s.source.title === 'reclamations')!.source
    expect(createdRec.title).toBe('reclamations')

    const replacement = new FormData()
    replacement.set(
      'files[]',
      await buildCoreZip({
        'core.reclamations.csv': 'id_reclamation,date_heure_creation\nREQ-2,2026-12-01T09:00:00\n'
      })
    )
    expect(
      (
        await request('/knowledge/sources', {
          method: 'POST',
          body: replacement
        })
      ).status
    ).toBe(201)

    const listed = (await (await request('/knowledge')).json()) as {
      data: { sources: Array<{ contentHash: string; title: string }> }
    }
    const listedRec = listed.data.sources.find((s) => s.title === 'reclamations')!
    expect(listedRec.contentHash).not.toBe(createdRec.contentHash)

    const broken = new FormData()
    broken.set(
      'files[]',
      await buildCoreZip({
        'core.reclamations.csv': 'id_reclamation,date_heure_creation\n"unterminated'
      })
    )
    expect((await request('/knowledge/sources', { method: 'POST', body: broken })).status).toBe(400)
    const afterBroken = (await (await request('/knowledge')).json()) as {
      data: { sources: Array<{ contentHash: string; title: string }> }
    }
    expect(afterBroken.data.sources.find((s) => s.title === 'reclamations')?.contentHash).toBe(
      listedRec.contentHash
    )
  })

  it('rejects non UTF-8 and comma-delimited ordinary CSV files', async () => {
    const invalidEncoding = new FormData()
    invalidEncoding.set('files[]', new File([new Uint8Array([0xff, 0xfe, 0xfd])], 'encoding.csv'))
    expect(
      (
        await request('/knowledge/sources', {
          method: 'POST',
          body: invalidEncoding
        })
      ).status
    ).toBe(400)

    const comma = new FormData()
    comma.set('files[]', new File(['nom,valeur\nalpha,1'], 'virgule.csv'))
    expect((await request('/knowledge/sources', { method: 'POST', body: comma })).status).toBe(400)
  })

  it('accepts a header-only Core snapshot inside a .zip', async () => {
    const form = new FormData()
    form.set(
      'files[]',
      await buildCoreZip({
        'core.prestations_travaux.csv': 'id_prestation,id_commande,commande_emise_le\n'
      })
    )
    expect((await request('/knowledge/sources', { method: 'POST', body: form })).status).toBe(201)
  })

  it('defaults an ordinary CSV title to the filename stem and keeps an override', async () => {
    const form = new FormData()
    form.set('files[]', new File(['nom;valeur\nalpha;1'], 'Indicateurs 2024.csv'))
    const uploaded = (await (
      await request('/knowledge/sources', { method: 'POST', body: form })
    ).json()) as {
      data: {
        sources: Array<{
          source: { id: string; updatedAt: string; title: string }
        }>
      }
    }
    const source = uploaded.data.sources[0]!.source
    expect(source.title).toBe('Indicateurs 2024')

    await request(`/knowledge/sources/${source.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        updatedAt: source.updatedAt,
        title: 'Suivi des indicateurs'
      })
    })

    const again = new FormData()
    again.set('files[]', new File(['nom;valeur\nbeta;2'], 'Indicateurs 2024.csv'))
    const replaced = (await (
      await request('/knowledge/sources', { method: 'POST', body: again })
    ).json()) as {
      data: { sources: Array<{ source: { title: string } }> }
    }
    expect(replaced.data.sources[0]?.source.title).toBe('Suivi des indicateurs')
  })

  it('uploads and lists an unassigned source', async () => {
    const form = new FormData()
    form.set('files[]', new File(['# Guide'], 'Guide.md', { type: 'text/markdown' }))

    expect((await request('/knowledge/sources', { method: 'POST', body: form })).status).toBe(201)

    const listed = await request('/knowledge')
    const body = (await listed.json()) as {
      data: {
        sources: Array<{
          originalName: string
          title: string
          sheetName: string | null
        }>
        profiles: Array<{ kind: string }>
        coreDataTables: Array<{ table: string }>
      }
    }
    expect(body.data.sources).toEqual([
      expect.objectContaining({
        originalName: 'Guide.md',
        title: 'Guide',
        sheetName: null,
        profileIds: []
      })
    ])
    expect(body.data.profiles.some(({ kind }) => kind === 'skill')).toBe(true)
    expect(body.data.coreDataTables.map(({ table }) => table)).toEqual([...DATASTORE_TABLES])
  })

  it('persists unmerged Excel sheet grids on a single upload, previews via GET, reconfigures headerRow via PATCH, and degrades gracefully on header drift', async () => {
    const v1 = buildWorkbookBytes([
      ['Patrimoine', [['Extraction janvier'], ['Code', 'Nom'], ['A1', 'Résidence A']]],
      [
        'Contacts',
        [
          ['Nom', 'Téléphone'],
          ['Alice', '0600000001']
        ]
      ],
      [
        'Brouillon',
        [
          ['Col', 'col'],
          ['x', 'x']
        ]
      ]
    ])
    const uploadForm = new FormData()
    uploadForm.set('files[]', new File([v1], 'Carnet.xlsx'))
    const uploadedRes = await request('/knowledge/sources', {
      method: 'POST',
      body: uploadForm
    })
    expect(uploadedRes.status).toBe(201)

    type SheetUploadBody = {
      data: {
        sources: Array<{
          changed: boolean
          source: {
            id: string
            title: string
            sheetName: string
            headerRow: number | null
            contentHash: string
            headerHash: string | null
            profileIds: string[]
            updatedAt: string
          }
        }>
      }
    }
    const items = ((await uploadedRes.json()) as SheetUploadBody).data.sources
    expect(items).toHaveLength(3)
    const patrimoineV1 = items.find((i) => i.source.sheetName === 'Patrimoine')!.source
    const contactsV1 = items.find((i) => i.source.sheetName === 'Contacts')!.source
    const brouillonV1 = items.find((i) => i.source.sheetName === 'Brouillon')!.source
    expect(patrimoineV1.headerRow).toBe(2)
    expect(contactsV1.headerRow).toBe(1)
    expect(brouillonV1.headerRow).toBeNull()

    // Preview reads stored unmerged grid without re-uploading
    const previewRes = await request(`/knowledge/sources/${patrimoineV1.id}/preview`)
    expect(previewRes.status).toBe(200)
    expect(await previewRes.json()).toMatchObject({
      data: {
        originalName: 'Carnet.xlsx',
        sheet: { name: 'Patrimoine', totalRows: 3 }
      }
    })

    // Cannot assign an unconfigured sheet without a valid headerRow
    const badAssign = await request('/knowledge/profiles/default', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIds: [brouillonV1.id] })
    })
    expect(badAssign.status).toBe(400)
    expect(await badAssign.json()).toMatchObject({
      error: { code: 'sheet_not_configured' }
    })

    // Configure Patrimoine title via PATCH and assign to 'default' via PUT /knowledge/profiles/default
    expect(
      (
        await request(`/knowledge/sources/${patrimoineV1.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updatedAt: patrimoineV1.updatedAt,
            title: 'Patrimoine immobilier'
          })
        })
      ).status
    ).toBe(200)
    const buildSpy = spyOn(buildCoordinator, 'requestKnowledgeBuild').mockImplementation(
      () => null as never
    )
    try {
      expect(
        (
          await request('/knowledge/profiles/default', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceIds: [patrimoineV1.id] })
          })
        ).status
      ).toBe(200)
    } finally {
      buildSpy.mockRestore()
    }

    // Re-upload where Patrimoine data changed (and banner changed); Contacts untouched
    const v2 = buildWorkbookBytes([
      [
        'Patrimoine',
        [['Extraction février'], ['Code', 'Nom'], ['A1', 'Résidence A'], ['A2', 'Résidence B']]
      ],
      [
        'Contacts',
        [
          ['Nom', 'Téléphone'],
          ['Alice', '0600000001']
        ]
      ]
    ])
    const reupload = new FormData()
    reupload.set('files[]', new File([v2], 'Carnet.xlsx'))
    const reuploaded = await request('/knowledge/sources', {
      method: 'POST',
      body: reupload
    })
    expect(reuploaded.status).toBe(201)
    const reuploadBody = (await reuploaded.json()) as SheetUploadBody
    expect(reuploadBody.data.sources.find((i) => i.source.id === patrimoineV1.id)).toMatchObject({
      changed: true,
      source: {
        title: 'Patrimoine immobilier',
        headerRow: 2,
        headerHash: patrimoineV1.headerHash,
        profileIds: ['default']
      }
    })
    expect(reuploadBody.data.sources.find((i) => i.source.id === contactsV1.id)).toMatchObject({
      changed: false,
      source: { contentHash: contactsV1.contentHash }
    })

    // Re-upload where Patrimoine headers shifted down -> non-blocking (201), sheet marked unconfigured while keeping assignments
    const v3 = buildWorkbookBytes([
      [
        'Patrimoine',
        [['Nouveau bandeau 1'], ['Nouveau bandeau 2'], ['Code', 'Nom'], ['A1', 'Résidence A']]
      ],
      [
        'Contacts',
        [
          ['Nom', 'Téléphone'],
          ['Alice', '0600000001']
        ]
      ]
    ])
    const shifted = new FormData()
    shifted.set('files[]', new File([v3], 'Carnet.xlsx'))
    const shiftedRes = await request('/knowledge/sources', {
      method: 'POST',
      body: shifted
    })
    expect(shiftedRes.status).toBe(201)
    const shiftedPat = ((await shiftedRes.json()) as SheetUploadBody).data.sources.find(
      (i) => i.source.id === patrimoineV1.id
    )!.source
    expect(shiftedPat.headerRow).toBeNull()
    expect(shiftedPat.headerHash).toBeNull()
    expect(shiftedPat.profileIds).toEqual(['default'])

    // Admin reconfigures headerRow=3 via PATCH directly from stored grid (zero re-upload)
    const recovered = await request(`/knowledge/sources/${shiftedPat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        updatedAt: shiftedPat.updatedAt,
        title: 'Patrimoine immobilier',
        headerRow: 3
      })
    })
    expect(recovered.status).toBe(200)
    expect(await recovered.json()).toMatchObject({
      data: {
        source: {
          id: patrimoineV1.id,
          headerRow: 3,
          profileIds: ['default']
        }
      }
    })
  })

  it('keeps configuration when a known filename is uploaded again', async () => {
    const firstForm = new FormData()
    firstForm.set('files[]', new File(['v1'], 'Guide.md'))
    const firstResponse = await request('/knowledge/sources', {
      method: 'POST',
      body: firstForm
    })
    const firstBody = (await firstResponse.json()) as {
      data: { sources: Array<{ source: { id: string; updatedAt: string } }> }
    }
    const firstSource = firstBody.data.sources[0]!.source
    const id = firstSource.id
    await request(`/knowledge/sources/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        updatedAt: firstSource.updatedAt,
        title: 'Guide interne'
      })
    })

    const secondForm = new FormData()
    secondForm.set('files[]', new File(['version 2'], 'Guide.md'))
    await request('/knowledge/sources', { method: 'POST', body: secondForm })

    const listed = (await (await request('/knowledge')).json()) as {
      data: { sources: Array<{ id: string; title: string }> }
    }
    expect(listed.data.sources).toEqual([expect.objectContaining({ id, title: 'Guide interne' })])
  })

  it('does not mutate a source when the uploaded bytes are identical', async () => {
    const first = new FormData()
    first.set('files[]', new File(['identical'], 'Stable.md'))
    const firstBody = (await (
      await request('/knowledge/sources', { method: 'POST', body: first })
    ).json()) as {
      data: {
        sources: Array<{
          changed: boolean
          source: { contentHash: string; updatedAt: string }
        }>
      }
    }

    const second = new FormData()
    second.set('files[]', new File(['identical'], 'Stable.md'))
    const secondBody = (await (
      await request('/knowledge/sources', { method: 'POST', body: second })
    ).json()) as typeof firstBody

    expect(secondBody.data.sources[0]).toMatchObject({
      changed: false,
      source: {
        contentHash: firstBody.data.sources[0]!.source.contentHash,
        updatedAt: firstBody.data.sources[0]!.source.updatedAt
      }
    })
  })

  it('keeps distinct accented and unaccented filenames separate without artificial collisions', async () => {
    const first = new FormData()
    first.set('files[]', new File(['a'], 'Résumé.md'))
    expect((await request('/knowledge/sources', { method: 'POST', body: first })).status).toBe(201)

    const second = new FormData()
    second.set('files[]', new File(['b'], 'Resume.md'))
    expect((await request('/knowledge/sources', { method: 'POST', body: second })).status).toBe(201)
    expect(getKnowledgeCatalogSnapshot().sources).toHaveLength(2)
  })

  it('rejects a stale administrator edit', async () => {
    const form = new FormData()
    form.set('files[]', new File(['a'], 'Guide.md'))
    const uploaded = (await (
      await request('/knowledge/sources', { method: 'POST', body: form })
    ).json()) as {
      data: { sources: Array<{ source: { id: string; updatedAt: string } }> }
    }
    const source = uploaded.data.sources[0]!.source
    expect(
      (
        await request(`/knowledge/sources/${source.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Première modification',
            updatedAt: source.updatedAt
          })
        })
      ).status
    ).toBe(200)

    const stale = await request(`/knowledge/sources/${source.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Écrasement tardif',
        updatedAt: source.updatedAt
      })
    })
    expect(stale.status).toBe(409)
  })

  it('rejects unknown profile and forbids assigning Core Data to public chatbot default', async () => {
    const form = new FormData()
    form.set('files[]', await buildCoreZip({}))
    const uploaded = await request('/knowledge/sources', {
      method: 'POST',
      body: form
    })
    expect(uploaded.status).toBe(201)
    const uploadBody = (await uploaded.json()) as {
      data: {
        sources: Array<{
          source: { id: string; title: string; profileIds: string[] }
        }>
      }
    }
    const baux = uploadBody.data.sources.find((s) => s.source.title === 'baux')!.source
    expect(baux.profileIds).toEqual(['replies', 'repayment', 'relocation', 'about', 'report'])

    // Unknown profile -> 404
    const missingRes = await request('/knowledge/profiles/missing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIds: [baux.id] })
    })
    expect(missingRes.status).toBe(404)

    // Core Data on public chatbot 'default' -> 400
    const forbiddenPublic = await request('/knowledge/profiles/default', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIds: [baux.id] })
    })
    expect(forbiddenPublic.status).toBe(400)
    expect(await forbiddenPublic.json()).toMatchObject({
      error: { code: 'core_data_public_forbidden' }
    })
  })

  it('returns 400 on corrupt docx and 500 on markdown formatter failure', async () => {
    const corruptDocx = new FormData()
    corruptDocx.set('files[]', new File(['not a docx'], 'Corrompu.docx'))
    expect(
      (
        await request('/knowledge/sources', {
          method: 'POST',
          body: corruptDocx
        })
      ).status
    ).toBe(400)

    const formatSpy = spyOn(markdownFormatter, 'formatMarkdown').mockRejectedValue(
      new Error('bun fmt failed')
    )
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {})
    try {
      const md = new FormData()
      md.set('files[]', new File(['# Guide'], 'Panne.md'))
      expect((await request('/knowledge/sources', { method: 'POST', body: md })).status).toBe(500)
    } finally {
      formatSpy.mockRestore()
      errorSpy.mockRestore()
    }
  })
})
