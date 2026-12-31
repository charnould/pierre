// Référentiel géographique COG embarqué (communes actives + 3 PLM + table de passage anciens COG).
// Recherche dichotomique O(log N) directe sur les CSV triés embarqués + cache paresseux :
// démarrage quasi instantané (< 0,1 ms) et mémoire O(communes consultées).

import { type Row } from '../shared/csv'
import communesCsvRaw from './communes.csv' with { type: 'text' }
import formerCogCsvRaw from './former-cog.csv' with { type: 'text' }

function unixCsv(csv: string): string {
  return csv.includes('\r') ? csv.replaceAll('\r\n', '\n').replaceAll('\r', '\n') : csv
}

const COMMUNES_CSV = unixCsv(communesCsvRaw)
const FORMER_COG_CSV = unixCsv(formerCogCsvRaw)

export type CommuneRecord = {
  code_commune_insee: string
  nom_commune: string
  nom_epci: string
  code_departement: string
  nom_departement: string
  nom_region: string
  zonage_abc: string
  zonage_123: string
  est_zone_tendue: string
  est_frr_zrr: string
}

function dataBoundsOf(csv: string): [start: number, end: number] {
  const nl = csv.indexOf('\n')
  if (nl === -1) return [0, -1]
  const start = nl + 1
  const end = csv.endsWith('\n') ? csv.length - 1 : csv.length
  return [start, end]
}

const [COMMUNES_START, COMMUNES_END] = dataBoundsOf(COMMUNES_CSV)
const [FORMER_START, FORMER_END] = dataBoundsOf(FORMER_COG_CSV)

/** Recherche dichotomique directe sur un CSV trié ascendant par sa 1re colonne (séparateur `,`, LF). */
function binarySearchCsvLine(
  csv: string,
  dataStart: number,
  dataEnd: number,
  target: string
): string | null {
  if (!target || dataStart >= dataEnd) return null
  let lo = dataStart
  let hi = dataEnd - 1

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    let lineStart = mid <= dataStart ? dataStart : csv.lastIndexOf('\n', mid - 1) + 1
    if (lineStart < dataStart) lineStart = dataStart
    let lineEnd = csv.indexOf('\n', lineStart)
    if (lineEnd === -1 || lineEnd > dataEnd) lineEnd = dataEnd

    const comma = csv.indexOf(',', lineStart)
    if (comma === -1 || comma > lineEnd) return null
    const key = csv.slice(lineStart, comma)

    if (key === target) return csv.slice(lineStart, lineEnd)
    if (key < target) lo = lineEnd + 1
    else hi = lineStart - 1
  }
  return null
}

function parseCommaLine(line: string): string[] {
  if (!line.includes('"')) return line.split(',')
  const fields: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
    } else if (ch === ',') {
      fields.push(field)
      field = ''
    } else if (ch === '"' && field === '') {
      quoted = true
    } else {
      field += ch
    }
  }
  fields.push(field)
  return fields
}

const communeCache = new Map<string, CommuneRecord | null>()
const formerCogCache = new Map<string, string | null>()

export function lookupCommune(codeInsee: string): CommuneRecord | undefined {
  if (!codeInsee) return undefined
  const cached = communeCache.get(codeInsee)
  if (cached !== undefined) return cached ?? undefined

  const line = binarySearchCsvLine(COMMUNES_CSV, COMMUNES_START, COMMUNES_END, codeInsee)
  if (line === null) {
    communeCache.set(codeInsee, null)
    return undefined
  }
  const cols = parseCommaLine(line)
  const record: CommuneRecord = {
    code_commune_insee: cols[0] ?? '',
    nom_commune: cols[1] ?? '',
    nom_epci: cols[2] ?? '',
    code_departement: cols[3] ?? '',
    nom_departement: cols[4] ?? '',
    nom_region: cols[5] ?? '',
    zonage_abc: cols[6] ?? '',
    zonage_123: cols[7] ?? '',
    est_zone_tendue: cols[8] ?? '',
    est_frr_zrr: cols[9] ?? ''
  }
  communeCache.set(codeInsee, record)
  return record
}

export function resolveFormerCog(codeInsee: string): string | undefined {
  if (!codeInsee) return undefined
  const cached = formerCogCache.get(codeInsee)
  if (cached !== undefined) return cached ?? undefined

  const line = binarySearchCsvLine(FORMER_COG_CSV, FORMER_START, FORMER_END, codeInsee)
  if (line === null) {
    formerCogCache.set(codeInsee, null)
    return undefined
  }
  const comma = line.indexOf(',')
  const actual = comma === -1 ? '' : line.slice(comma + 1)
  formerCogCache.set(codeInsee, actual || null)
  return actual || undefined
}

const DEPARTMENT_TIMEZONES: Readonly<Record<string, string>> = {
  '971': 'America/Guadeloupe',
  '972': 'America/Martinique',
  '973': 'America/Cayenne',
  '974': 'Indian/Reunion',
  '975': 'America/Miquelon',
  '976': 'Indian/Mayotte',
  '977': 'America/St_Barthelemy',
  '978': 'America/Marigot',
  '986': 'Pacific/Wallis',
  '987': 'Pacific/Tahiti',
  '988': 'Pacific/Noumea'
}

export function majorityDepartment(departments: Iterable<string>): string {
  const counts = new Map<string, number>()
  for (const dep of departments) {
    if (!dep) continue
    counts.set(dep, (counts.get(dep) ?? 0) + 1)
  }
  let best = ''
  let bestCount = 0
  for (const [dep, count] of counts) {
    if (count > bestCount || (count === bestCount && dep < best)) {
      best = dep
      bestCount = count
    }
  }
  return best
}

export function inferTimeZoneFromDepartments(departments: Iterable<string>): string {
  return DEPARTMENT_TIMEZONES[majorityDepartment(departments)] ?? 'Europe/Paris'
}

function collectSortedCommunes(inseeCodes: Iterable<string>): CommuneRecord[] {
  const uniqueCodes = new Set<string>()
  for (const code of inseeCodes) {
    if (code && lookupCommune(code)) uniqueCodes.add(code)
  }
  return [...uniqueCodes]
    .toSorted((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .map((code) => lookupCommune(code)!)
}

export function buildCommunesRows(inseeCodes: Iterable<string>): Row[] {
  return collectSortedCommunes(inseeCodes).map((record) => ({ ...record }))
}

export function buildCommunesTuples(inseeCodes: Iterable<string>): string[][] {
  return collectSortedCommunes(inseeCodes).map((r) => [
    r.code_commune_insee,
    r.nom_commune,
    r.nom_epci,
    r.code_departement,
    r.nom_departement,
    r.nom_region,
    r.zonage_abc,
    r.zonage_123,
    r.est_zone_tendue,
    r.est_frr_zrr
  ])
}
