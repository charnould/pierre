import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'

import { importCoreDataSnapshot } from '../../../utils/knowledge/core-import'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('core_import_reclamation_activities', { scope: 'each' })

type Activity = {
  module: string
  type: string
  id_dossier: string
  auteur: string
  objet: string | null
  id_client: string | null
  id_bail: string | null
  id_lot: string | null
  id_reclamation: string | null
  details: string | null
}

function enc(text: string) {
  return new TextEncoder().encode(text)
}

function readActivities() {
  const db = new Database(datastorePaths().database, { readonly: true })
  try {
    return db
      .query<Activity, []>(
        'SELECT module, type, id_dossier, auteur, objet, id_client, id_bail, id_lot, id_reclamation, details FROM activites ORDER BY date_heure, id_activite'
      )
      .all()
  } finally {
    db.close()
  }
}

async function pushSnapshot(reclamationsCsv: string, stamp = '2026-07-01T06:00:00') {
  const meta = JSON.stringify({
    version_standard: '1.0',
    fuseau_horaire_iana: 'Europe/Paris',
    extractions: {
      'core.patrimoine.csv': stamp,
      'core.baux.csv': stamp,
      'core.communes.csv': stamp,
      'core.reclamations.csv': stamp
    }
  })
  await importCoreDataSnapshot({
    delivered: [
      {
        name: 'core.patrimoine.csv',
        bytes: enc(
          'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,en_exploitation,logement,21231\n'
        )
      },
      {
        name: 'core.baux.csv',
        bytes: enc(
          'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,2020-01-01\n'
        )
      },
      {
        name: 'core.communes.csv',
        bytes: enc(
          'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n'
        )
      },
      { name: 'core.reclamations.csv', bytes: enc(reclamationsCsv) }
    ],
    expectedCoreFilenames: new Set([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.reclamations.csv'
    ]),
    manifestBytes: enc(meta),
    validProfileIds: new Set(['default']),
    autoBuild: false
  })
}

describe('reclamations streaming SQL diff activity history', () => {
  test('emits one activity per changed historized field after the first import', async () => {
    await pushSnapshot(
      'id_reclamation,date_heure_creation,date_heure_cloture,service_en_charge_hierarchie,id_client_declarant,id_bail,id_lot,message_initial\n' +
        'REQ-1,2026-07-01T08:00:00,,direction > agence_mansart,CLI-1,BAIL-1,LOT-1,Fuite\n'
    )
    expect(readActivities()).toHaveLength(0)

    await pushSnapshot(
      'id_reclamation,date_heure_creation,date_heure_cloture,service_en_charge_hierarchie,id_client_declarant,id_bail,id_lot,message_initial\n' +
        'REQ-1,2026-07-01T08:00:00,2026-07-02T17:00:00,direction > agence_becquerel,CLI-1,BAIL-1,LOT-1,Fuite\n',
      '2026-07-02T06:00:00'
    )

    // First closure (null -> date) is skipped because reclamations.date_heure_cloture already carries it.
    let rows = readActivities()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      module: 'reclamations',
      type: 'changement',
      id_dossier: 'REQ-1',
      auteur: 'erp',
      objet: 'reclamations.service_en_charge_hierarchie',
      id_client: 'CLI-1',
      id_bail: 'BAIL-1',
      id_lot: 'LOT-1',
      id_reclamation: 'REQ-1'
    })
    expect(JSON.parse(rows[0]!.details!)).toEqual({
      avant: 'direction > agence_mansart',
      apres: 'direction > agence_becquerel'
    })

    // A subsequent change on date_heure_cloture (reopening) IS recorded.
    await pushSnapshot(
      'id_reclamation,date_heure_creation,date_heure_cloture,service_en_charge_hierarchie,id_client_declarant,id_bail,id_lot,message_initial\n' +
        'REQ-1,2026-07-01T08:00:00,,direction > agence_becquerel,CLI-1,BAIL-1,LOT-1,Fuite\n',
      '2026-07-03T06:00:00'
    )

    rows = readActivities()
    expect(rows).toHaveLength(2)
    expect(rows[1]!.objet).toBe('reclamations.date_heure_cloture')
    expect(JSON.parse(rows[1]!.details!)).toEqual({
      avant: '2026-07-02T17:00:00',
      apres: null
    })
  })

  test('does not emit changes for identical rows or non-historized fields', async () => {
    const csv1 =
      'id_reclamation,date_heure_creation,service_en_charge_hierarchie,message_initial\n' +
      'REQ-1,2026-07-01T08:00:00,direction > agence_mansart,Fuite\n'
    const csv2 =
      'id_reclamation,date_heure_creation,service_en_charge_hierarchie,message_initial\n' +
      'REQ-1,2026-07-01T08:00:00,direction > agence_mansart,Fuite corrigée\n'

    await pushSnapshot(csv1)
    await pushSnapshot(csv1, '2026-07-02T06:00:00')
    await pushSnapshot(csv2, '2026-07-03T06:00:00')

    expect(readActivities()).toHaveLength(0)
  })
})
