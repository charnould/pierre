// Test anti-dérive : garantit l’alignement exact entre `docs/public/core-data-hlm/core-data-hlm.json`
// (source unique de vérité machine-readable) et les 10 pages Markdown de la spécification.

import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import {
  CONTRACT_BY_TABLE,
  CORE_DATA_CONTRACT,
  CORE_DATA_RAW,
  CORE_DATA_SPEC_RELEASE,
  CORE_META_FILENAME,
  type DatastoreTable,
  RECOMMENDED_ECRITURE_SIGNS
} from '../shared/core-data'

const SPEC_DIR = join(import.meta.dir, '../docs/content/core-data-hlm')

const ERP_TABLE_DOCS = [
  ['patrimoine', 'tables/patrimoine.md'],
  ['baux', 'tables/baux.md'],
  ['ecritures_locataires', 'tables/ecritures-locataires.md'],
  ['reclamations', 'tables/reclamations.md'],
  ['candidatures', 'tables/candidatures.md'],
  ['prestations_travaux', 'tables/prestations-travaux.md']
] as const

function readSpec(name: string): Promise<string> {
  return Bun.file(join(SPEC_DIR, name)).text()
}

function stripTicks(cell: string): string {
  return cell.trim().replace(/^`|`$/gu, '')
}

function parseMarkdownTable(section: string): string[][] {
  const rows: string[][] = []
  let inTable = false
  for (const rawLine of section.split('\n')) {
    const line = rawLine.trim()
    if (!line.startsWith('|')) {
      if (inTable) break
      continue
    }
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim())
    if (cells.every((cell) => /^:?-+:?$/u.test(cell))) {
      inTable = true
      continue
    }
    if (inTable) rows.push(cells)
  }
  return rows
}

function sectionAfter(md: string, headingPrefix: string): string {
  const idx = md.indexOf(headingPrefix)
  if (idx === -1) throw new Error(`Section introuvable : ${headingPrefix}`)
  const level = /^#+/u.exec(headingPrefix)?.[0].length ?? 2
  const start = md.indexOf('\n', idx) + 1
  const rest = md.slice(start)
  const nextMatch = new RegExp(`\\n#{1,${level}} `, 'u').exec(rest)
  return nextMatch ? rest.slice(0, nextMatch.index) : rest
}

function extractBackticks(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/gu)].map((match) => match[1]!)
}

function colSignature(col: { name: string; type: string; required: boolean }): string {
  return `${col.name}:${col.type}:${col.required}`
}

function assertTableColumns(
  tableName: DatastoreTable,
  section: string,
  headingPrefix: '##' | '####'
): number {
  const schema = CONTRACT_BY_TABLE.get(tableName)!
  const colsHeading = new RegExp(`${headingPrefix} Colonnes \\((\\d+)\\)`, 'u').exec(section)
  expect(colsHeading).not.toBeNull()

  const rows = parseMarkdownTable(sectionAfter(section, colsHeading![0]))
  expect(rows).toHaveLength(Number(colsHeading![1]))

  const parsedCols = rows.map((cells) => {
    const badge = cells[2]!
    expect(['**Requis**', 'Optionnel']).toContain(badge)
    return {
      name: stripTicks(cells[0]!),
      type: stripTicks(cells[1]!),
      required: badge === '**Requis**',
      definition: cells[3] ?? ''
    }
  })

  expect(parsedCols.map(colSignature)).toEqual(schema.columns.map(colSignature))

  for (const parsed of parsedCols) {
    const col = schema.columns.find((c) => c.name === parsed.name)!
    if (!col.enum) continue
    const afterColon = parsed.definition.split(':').slice(1).join(':')
    const docValues = extractBackticks(afterColon)
    expect(docValues).toEqual([...col.enum])
  }

  return parsedCols.length
}

describe('synchronisation core-data-hlm.json ↔ spécification Markdown', () => {
  it('aligne la table d’architecture, la version et les comptes de index.md', async () => {
    expect(CORE_DATA_SPEC_RELEASE).toBe('1.0.0-beta.7')
    const md = await readSpec('index.md')
    expect(md).toContain(`v${CORE_DATA_SPEC_RELEASE}`)

    const conventionsMd = await readSpec('conventions.md')
    expect(conventionsMd).toContain(`v${CORE_DATA_SPEC_RELEASE}`)

    const rows = parseMarkdownTable(
      sectionAfter(md, '## Architecture en 7 tables CSV + 1 manifeste JSON')
    )
    expect(rows).toHaveLength(CORE_DATA_CONTRACT.length)
    expect(md).toContain(`\`${CORE_META_FILENAME}\``)

    for (const [index, table] of CORE_DATA_CONTRACT.entries()) {
      const cells = rows[index]!
      expect(cells[0]).toContain(`\`${table.filename}\``)
      expect(cells[1]).toBe(table.required ? '**Requis**' : 'Optionnel')
      expect(cells[2]).toBe(table.table === 'communes' ? 'Généré (`otto`)' : 'ERP')
      expect(stripTicks(cells[4]!)).toBe(table.primaryKey)
      expect(Number(cells[5])).toBe(table.columns.length)
    }

    // 2 fichiers à extraire de l’ERP par la DSI (patrimoine + baux) = 9 colonnes strictement non nulles
    const erpRequiredCount = CORE_DATA_CONTRACT.filter(
      (t) => t.table === 'patrimoine' || t.table === 'baux'
    )
      .flatMap((t) => t.columns)
      .filter((c) => c.required).length
    expect(erpRequiredCount).toBe(9)
    expect(md).toContain(`**${erpRequiredCount} colonnes strictement non nulles**`)
  })

  it('aligne le manifeste core.meta.json, les 7 tables métier (124 colonnes), 5 énumérations et 17 signes recommandés avec les tables .md', async () => {
    const modeleMd = await readSpec('modele.md')
    expect(modeleMd).toContain(`v${CORE_DATA_SPEC_RELEASE}`)

    const metaSection = sectionAfter(modeleMd, `### ${CORE_META_FILENAME}`)
    const metaRows = parseMarkdownTable(sectionAfter(metaSection, '#### Champs requis (3)'))
    expect(metaRows.map((cells) => stripTicks(cells[0]!))).toEqual(
      Object.keys(CORE_DATA_RAW.manifest.fields)
    )

    let totalColumns = assertTableColumns(
      'communes',
      sectionAfter(modeleMd, '### core.communes.csv'),
      '####'
    )

    for (const [tableName, docFile] of ERP_TABLE_DOCS) {
      const schema = CONTRACT_BY_TABLE.get(tableName)!
      const md = await readSpec(docFile)

      expect(md).toContain(`title: '${schema.filename}'`)
      expect(md).toContain(`v${CORE_DATA_SPEC_RELEASE}`)
      totalColumns += assertTableColumns(tableName, md, '##')
    }

    expect(totalColumns).toBe(124)
    expect(CORE_DATA_CONTRACT).toHaveLength(7)
    expect(CORE_META_FILENAME).toBe('core.meta.json')

    const ecrituresMd = await readSpec('tables/ecritures-locataires.md')
    const catRows = parseMarkdownTable(
      sectionAfter(ecrituresMd, '## Catégories recommandées pour `categorie_ecriture`')
    )
    const docSigns: Record<string, 1 | -1> = {}
    for (const cells of catRows) {
      const cat = stripTicks(cells[0]!)
      const signCell = cells[1]!
      if (signCell === '`+`') docSigns[cat] = 1
      else if (signCell === '`-`') docSigns[cat] = -1
    }
    expect(Object.keys(RECOMMENDED_ECRITURE_SIGNS)).toHaveLength(17)
    expect(docSigns).toEqual(RECOMMENDED_ECRITURE_SIGNS)
  })

  it('aligne les 17 dates observées de modele.md, les 3 FK critiques, les 5 enums, les 8 référentiels ouverts et otto.md', async () => {
    const modeleMd = await readSpec('modele.md')
    expect(modeleMd).toContain(`v${CORE_DATA_SPEC_RELEASE}`)
    const dateSection = modeleMd.slice(modeleMd.indexOf('### Classement des colonnes `DATE`'))
    const dateRows = parseMarkdownTable(dateSection)
    expect(dateRows).toHaveLength(2)

    const observedTokens = extractBackticks(dateRows[0]![1]!)
    const scheduledTokens = extractBackticks(dateRows[1]![1]!).filter(
      (token) => token !== 'solde_initial' && token !== '<= date_ref' && token !== 'ERROR'
    )

    const schemaObserved = CORE_DATA_CONTRACT.flatMap((t) =>
      t.columns.filter((c) => c.type === 'DATE' && c.dateClass === 'observed').map((c) => c.name)
    )
    const schemaScheduled = CORE_DATA_CONTRACT.flatMap((t) =>
      t.columns.filter((c) => c.type === 'DATE' && c.dateClass === 'scheduled').map((c) => c.name)
    )

    expect(schemaObserved).toHaveLength(17)
    expect(schemaScheduled).toHaveLength(12)
    const observedSet = new Set(observedTokens.map((t) => t.split('.').at(-1)!))
    expect([...observedSet].toSorted()).toEqual([...new Set(schemaObserved)].toSorted())

    const scheduledSet = new Set(scheduledTokens.map((t) => t.split('.').at(-1)!))
    expect([...scheduledSet].toSorted()).toEqual([...new Set(schemaScheduled)].toSorted())

    const openRefs = CORE_DATA_CONTRACT.flatMap((t) =>
      t.columns.filter((c) => c.openReference).map((c) => `${t.table}.${c.name}`)
    )
    expect(openRefs).toEqual([
      'patrimoine.accessibilite',
      'patrimoine.mode_financement',
      'baux.type_titulaire',
      'baux.motif_fin_bail',
      'ecritures_locataires.categorie_ecriture',
      'reclamations.canal_entree',
      'candidatures.contingent_reservataire',
      'prestations_travaux.unite'
    ])

    const criticalFks: string[] = []
    for (const table of CORE_DATA_CONTRACT) {
      expect(table.columns.some((c) => c.name === table.primaryKey)).toBe(true)
      for (const col of table.columns) {
        if (col.pii) expect(col.required).toBe(false)
        if (col.foreignKey) {
          const target = CONTRACT_BY_TABLE.get(col.foreignKey.table)
          expect(target).toBeDefined()
          expect(target!.columns.some((c) => c.name === col.foreignKey!.column)).toBe(true)
          if (col.foreignKey.severity === 'ERROR') {
            criticalFks.push(`${table.table}.${col.name}`)
          }
        }
      }
    }
    expect(criticalFks).toEqual([
      'patrimoine.id_bail_occupant',
      'patrimoine.code_commune_insee',
      'ecritures_locataires.id_bail'
    ])

    const closedEnums = Object.entries(CORE_DATA_RAW.enums)
      .filter(([, def]) => !def.extensible)
      .map(([name]) => name)
      .toSorted()
    const extensibleEnums = Object.entries(CORE_DATA_RAW.enums)
      .filter(([, def]) => def.extensible)
      .map(([name]) => name)
      .toSorted()
    expect(closedEnums).toEqual(['classe_dpe', 'decision_caleol', 'statut_patrimonial'])
    expect(extensibleEnums).toEqual(['contexte_intervention', 'nature_du_lot'])

    const ottoMd = await readSpec('otto.md')
    expect(ottoMd).toContain(`v${CORE_DATA_SPEC_RELEASE}`)
    expect(ottoMd).toContain('install.sh')
    expect(ottoMd).toContain('install.ps1')
    expect(ottoMd).toContain('otto audit')
    expect(ottoMd).toContain('otto build')
    expect(ottoMd).toContain('otto push')
    expect(ottoMd).toContain('otto demo')
    expect(ottoMd).toContain('otto schema datapackage')
    expect(ottoMd).toContain('otto bench')
    expect(ottoMd).toContain('otto update')
    expect(ottoMd).toContain('--no-pii')
    expect(ottoMd).not.toContain('--anonymize')
    for (const dialect of ['sqlite', 'postgres', 'duckdb', 'sqlserver', 'oracle', 'db2', 'mysql']) {
      expect(ottoMd).toContain(`otto schema ${dialect}`)
    }

    const indexMd = await readSpec('index.md')
    expect(indexMd).toContain('--no-pii')
    expect(indexMd).not.toContain('--anonymize')

    const conventionsMd = await readSpec('conventions.md')
    expect(conventionsMd).toContain('ne doit jamais contenir de PII')

    const dpoMd = await Bun.file(join(SPEC_DIR, '../installation/decider/securite-rgpd.md')).text()
    expect(dpoMd).toContain('<!-- pii-matrix -->')
    expect(dpoMd).toContain('--no-pii')
    for (const table of CORE_DATA_CONTRACT) {
      for (const col of table.columns) {
        if (col.pii) {
          expect(dpoMd).toMatch(new RegExp(`\`${table.table}\`\\s*\\|\\s*\`${col.name}\``, 'u'))
        }
      }
    }
  })
})
