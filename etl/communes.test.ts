import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import { parseCsvText } from '../shared/csv'
import {
  buildCommunesRows,
  buildCommunesTuples,
  inferTimeZoneFromDepartments,
  lookupCommune,
  majorityDepartment,
  resolveFormerCog
} from './communes'

describe('communes : recherche dichotomique O(log N) sur COG embarqué', () => {
  it('retrouve bornes extrêmes, Corse 2A/2B, PLM + arrondissements, DOM et COM', () => {
    expect(lookupCommune('01001')?.nom_commune).toBe("L'Abergement-Clémenciat")
    expect(lookupCommune('21231')).toMatchObject({
      code_commune_insee: '21231',
      nom_commune: 'Dijon',
      code_departement: '21'
    })
    expect(lookupCommune('2A004')?.nom_commune).toBe('Ajaccio')
    expect(lookupCommune('2B033')?.nom_commune).toBe('Bastia')
    expect(lookupCommune('75056')?.nom_commune).toBe('Paris')
    expect(lookupCommune('75101')?.nom_commune).toBe('Paris 1er Arrondissement')
    expect(lookupCommune('69123')?.nom_commune).toBe('Lyon')
    expect(lookupCommune('13055')?.nom_commune).toBe('Marseille')
    expect(lookupCommune('97411')?.code_departement).toBe('974')
    expect(lookupCommune('97701')?.code_departement).toBe('977')
    expect(lookupCommune('98818')?.code_departement).toBe('988')

    expect(lookupCommune('')).toBeUndefined()
    expect(lookupCommune('00000')).toBeUndefined()
    expect(lookupCommune('99999')).toBeUndefined()
    expect(lookupCommune('2123')).toBeUndefined()
    expect(lookupCommune('212310')).toBeUndefined()
  })

  it('coïncide exactement avec le fichier communes.csv sur les bornes et un échantillon réparti', async () => {
    const parsed = await parseCsvText(await Bun.file(join(import.meta.dir, 'communes.csv')).text())
    const rows = parsed.rows
    expect(rows.length).toBeGreaterThan(34_000)

    const indices = [
      0,
      1,
      2,
      Math.floor(rows.length * 0.25),
      Math.floor(rows.length * 0.5),
      Math.floor(rows.length * 0.75),
      rows.length - 3,
      rows.length - 2,
      rows.length - 1
    ]
    for (const idx of indices) {
      const expected = rows[idx]!
      const found = lookupCommune(expected['code_commune_insee']!)
      expect(found).toEqual(expected as never)
    }
  })

  it('résout les anciens codes COG et renvoie undefined pour actifs ou inconnus', () => {
    expect(resolveFormerCog('01003')).toBe('01165')
    expect(resolveFormerCog('21231')).toBeUndefined()
    expect(resolveFormerCog('99999')).toBeUndefined()
    expect(resolveFormerCog('')).toBeUndefined()
  })

  it('déduit le département majoritaire, les 11 fuseaux DROM/COM et génère les tables communes triées', () => {
    expect(majorityDepartment([])).toBe('')
    expect(majorityDepartment(['', '21', '75', '21'])).toBe('21')
    // Égalité : départage lexicographique déterministe
    expect(majorityDepartment(['974', '971'])).toBe('971')

    expect(inferTimeZoneFromDepartments(['21', '75'])).toBe('Europe/Paris')
    expect(inferTimeZoneFromDepartments(['971'])).toBe('America/Guadeloupe')
    expect(inferTimeZoneFromDepartments(['972'])).toBe('America/Martinique')
    expect(inferTimeZoneFromDepartments(['973'])).toBe('America/Cayenne')
    expect(inferTimeZoneFromDepartments(['974'])).toBe('Indian/Reunion')
    expect(inferTimeZoneFromDepartments(['975'])).toBe('America/Miquelon')
    expect(inferTimeZoneFromDepartments(['976'])).toBe('Indian/Mayotte')
    expect(inferTimeZoneFromDepartments(['977'])).toBe('America/St_Barthelemy')
    expect(inferTimeZoneFromDepartments(['978'])).toBe('America/Marigot')
    expect(inferTimeZoneFromDepartments(['986'])).toBe('Pacific/Wallis')
    expect(inferTimeZoneFromDepartments(['987'])).toBe('Pacific/Tahiti')
    expect(inferTimeZoneFromDepartments(['988'])).toBe('Pacific/Noumea')

    const rows = buildCommunesRows(['75056', '21231', '75056', '99999', ''])
    expect(rows.map((r) => r['code_commune_insee'])).toEqual(['21231', '75056'])

    const tuples = buildCommunesTuples(['75056', '21231', '75056'])
    expect(tuples.map((t) => t[0])).toEqual(['21231', '75056'])
    expect(tuples[0]!.length).toBe(10)
  })
})
