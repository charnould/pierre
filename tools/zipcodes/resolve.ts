import { type YesNo, type ZipcodeCsvRow } from '../../shared/zipcodes'
import {
  type CogData,
  type Commune,
  loadAbc,
  loadCog,
  loadEpci,
  loadFrr,
  loadPairs,
  loadTlv,
  loadZone123,
  type Movement
} from './loaders'

type Geography =
  | {
      kind: 'commune'
      nomCommune: string
      codeDepartement: string
      nomDepartement: string
      nomRegion: string
      comparent: string
      activeCode: string
    }
  | {
      kind: 'com'
      nomCommune: string
      codeDepartement: string
      nomDepartement: string
      nomRegion: string
    }

const compareCode = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const unique = (codes: string[]): string[] => {
  const seen = new Set<string>()
  const result: string[] = []
  for (const code of codes) {
    if (!code || seen.has(code)) continue
    seen.add(code)
    result.push(code)
  }
  return result
}

// On the latest day, the absorbing commune is the COM/ARM target with another code.
// A same-day commune déléguée is not a successor. A rétablissement can point at several communes.
export const absorbingCommunes = (moves: Movement[], code: string): string[] => {
  let latest = ''
  for (const move of moves) if (move.date > latest) latest = move.date
  return unique(
    moves
      .filter(
        (move) =>
          move.date === latest && move.next !== code && (move.type === 'COM' || move.type === 'ARM')
      )
      .map((move) => move.next)
  )
}

const buildFormers = (movements: Map<string, Movement[]>): Map<string, string[]> => {
  const formers = new Map<string, string[]>()
  for (const [code, moves] of movements) {
    for (const target of absorbingCommunes(moves, code)) {
      const list = formers.get(target)
      if (list) list.push(code)
      else formers.set(target, [code])
    }
  }
  for (const list of formers.values()) list.sort(compareCode)
  return formers
}

export const activeFromMovements = (
  movements: Map<string, Movement[]>,
  communes: Map<string, Commune>,
  code: string
): string | undefined => {
  const seen = new Set<string>()
  let current = code
  while (!communes.has(current)) {
    if (seen.has(current)) throw new Error(`movement cycle involving ${code}`)
    seen.add(current)
    const moves = movements.get(current)
    if (!moves) return undefined
    const targets = absorbingCommunes(moves, current)
    const alive = targets.filter((target) => communes.has(target))
    const singleTarget = targets[0]
    const singleAlive = alive[0]
    if (targets.length === 1 && singleTarget) current = singleTarget
    else if (alive.length === 1 && singleAlive) current = singleAlive
    else if (targets.length === 0) return undefined
    else throw new Error(`ambiguous movement for ${code}: ${targets.join(', ')}`)
  }
  return current
}

const communeGeography = (
  commune: Commune,
  activeCode: string,
  context: string,
  cog: CogData
): Geography => {
  const department = cog.departments.get(commune.dep)
  const region = cog.regions.get(commune.reg)
  if (!commune.libelle || !department || !region) {
    throw new Error(`${context} has no label, department or region`)
  }
  return {
    kind: 'commune',
    nomCommune: commune.libelle,
    codeDepartement: commune.dep,
    nomDepartement: department,
    nomRegion: region,
    comparent: commune.comparent,
    activeCode
  }
}

export const locate = (codeInsee: string, codePostal: string, cog: CogData): Geography => {
  const commune = cog.communes.get(codeInsee)
  if (commune) {
    return communeGeography(commune, codeInsee, `COG commune ${codeInsee} (${codePostal})`, cog)
  }

  const comerCommune = cog.comerCommunes.get(codeInsee)
  if (comerCommune) {
    if (!comerCommune.libelle || !comerCommune.comer || !comerCommune.comerLibelle) {
      throw new Error(`COG COM ${codeInsee} (${codePostal}) is incomplete`)
    }
    return {
      kind: 'com',
      nomCommune: comerCommune.libelle,
      codeDepartement: comerCommune.comer,
      nomDepartement: comerCommune.comerLibelle,
      nomRegion: comerCommune.comerLibelle
    }
  }

  const activeCode = activeFromMovements(cog.movements, cog.communes, codeInsee)
  const active = activeCode ? cog.communes.get(activeCode) : undefined
  if (active && activeCode) {
    return communeGeography(
      active,
      activeCode,
      `merged commune ${codeInsee} → ${activeCode} (${codePostal})`,
      cog
    )
  }

  const territoryCode = codeInsee.slice(0, 3)
  const territory = cog.comer.get(territoryCode)
  if (territory) {
    return {
      kind: 'com',
      nomCommune: territory,
      codeDepartement: territoryCode,
      nomDepartement: territory,
      nomRegion: territory
    }
  }

  throw new Error(`no INSEE commune for ${codeInsee} (${codePostal})`)
}

const firstHit = <T>(map: Map<string, T>, codes: string[]): T | undefined => {
  for (const code of codes) {
    if (map.has(code)) return map.get(code)
  }
  return undefined
}

// A merged commune missing from an older source inherits "oui" when any former commune is "oui".
export const yesNoHit = (
  map: Map<string, YesNo>,
  primary: string[],
  formers: string[]
): YesNo | undefined => {
  const direct = firstHit(map, primary)
  if (direct) return direct
  let seen = false
  let yes = false
  for (const code of formers) {
    const value = map.get(code)
    if (!value) continue
    seen = true
    if (value === 'oui') yes = true
  }
  if (!seen) return undefined
  return yes ? 'oui' : 'non'
}

export const buildRows = async (): Promise<ZipcodeCsvRow[]> => {
  const [pairs, cog, epci, abc, zone123, tendue, frr] = await Promise.all([
    loadPairs(),
    loadCog(),
    loadEpci(),
    loadAbc(),
    loadZone123(),
    loadTlv(),
    loadFrr()
  ])
  const formersByActive = buildFormers(cog.movements)

  const rows: ZipcodeCsvRow[] = pairs.map((pair) => {
    const place = locate(pair.codeInsee, pair.codePostal, cog)

    const base = {
      code_postal: pair.codePostal,
      code_insee: pair.codeInsee,
      nom_commune: place.nomCommune,
      nom_departement: place.nomDepartement,
      code_departement: place.codeDepartement,
      nom_region: place.nomRegion
    }

    if (place.kind === 'com') {
      return {
        ...base,
        nom_epci: '',
        zonage_abc: '',
        zonage_123: '',
        est_zone_tendue: '',
        est_frr_zrr: ''
      }
    }

    const primary = unique([pair.codeInsee, place.comparent, place.activeCode])
    const formers = (formersByActive.get(place.activeCode) ?? []).filter(
      (code) => !primary.includes(code)
    )
    const candidates = [...primary, ...formers]

    return {
      ...base,
      nom_epci: firstHit(epci, candidates) ?? '',
      zonage_abc: firstHit(abc, candidates) ?? 'C',
      zonage_123: firstHit(zone123, candidates) ?? '',
      est_zone_tendue: yesNoHit(tendue, primary, formers) ?? 'non',
      est_frr_zrr: yesNoHit(frr, primary, formers) ?? 'non'
    }
  })

  rows.sort(
    (left, right) =>
      compareCode(left.code_postal, right.code_postal) ||
      compareCode(left.code_insee, right.code_insee)
  )
  return rows
}
