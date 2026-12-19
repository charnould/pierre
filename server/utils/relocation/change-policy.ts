import type { Database } from 'bun:sqlite'

import { type ActivityChangeField, isCivilDate } from '../../../shared/activities'
import {
  effectiveRelocationBuckets,
  isRelocationDateColumn,
  parseRelocationTargetRef,
  type RelocationConfig,
  type RelocationDateColumn
} from '../../../shared/relocation'
import { ActivitiesError } from '../activities/schema'
import { queryFutureLeases, tableColumns } from './sql'

const RELOCATION_DATE_SCOPE: Record<RelocationDateColumn, 'outgoing' | 'incoming'> = {
  pre_etat_des_lieux_sortie_prevu_le: 'outgoing',
  pre_etat_des_lieux_sortie_realise_le: 'outgoing',
  etat_des_lieux_sortie_prevu_le: 'outgoing',
  etat_des_lieux_sortie_realise_le: 'outgoing',
  signature_bail_le: 'incoming',
  etat_des_lieux_entree_prevu_le: 'incoming',
  etat_des_lieux_entree_realise_le: 'incoming'
}

export const isRelocationOnlyChangeField = (field: ActivityChangeField): boolean =>
  field === 'disponibilite_du_logement_le' || isRelocationDateColumn(field)

export const validateRelocationTargetRef = (
  targetRef: string
): { id_lot: string; suffix: string } => {
  const parsed = parseRelocationTargetRef(targetRef)
  if (!parsed) {
    throw new ActivitiesError(
      'targetRef relocation invalide : format attendu "<id_lot>::<id_bail|initial>"'
    )
  }
  return parsed
}

export const currentCivilDate = (timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())

const resolveClientFromBail = (db: Database, idBail: string): string | null => {
  const cols = tableColumns(db, 'baux')
  if (!cols.has('id_bail') || !cols.has('id_client')) return null
  const row = db
    .query<{ id_client: string | null }, [string]>(
      'SELECT "id_client" FROM "baux" WHERE "id_bail" = ? LIMIT 1'
    )
    .get(idBail)
  return row?.id_client ? String(row.id_client) : null
}

const resolveIncomingLeaseFacet = (
  db: Database,
  idLot: string,
  today: string
): { id_bail: string | null; id_client: string | null } => {
  const bauxCols = tableColumns(db, 'baux')
  if (
    !bauxCols.has('id_bail') ||
    !bauxCols.has('id_lot_principal') ||
    !bauxCols.has('debut_bail_le')
  ) {
    return { id_bail: null, id_client: null }
  }

  const incoming = queryFutureLeases(db, [idLot], today, bauxCols).get(idLot) ?? null
  if (!incoming) return { id_bail: null, id_client: null }
  return {
    id_bail: incoming.id_bail,
    id_client: incoming.id_client
  }
}

const normalizeNullableCivilDate = (
  value: string | string[] | null,
  label: string
): string | null => {
  if (Array.isArray(value)) {
    throw new ActivitiesError(`${label} doit être une date YYYY-MM-DD ou null`)
  }
  if (value === null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!isCivilDate(trimmed)) {
    throw new ActivitiesError(`${label} : date civile invalide (YYYY-MM-DD attendu)`)
  }
  return trimmed
}

export type RelocationChangeResolution = {
  normalizedAfter: string | null
  facetOverride?: { id_bail: string | null; id_client: string | null }
}

export const resolveRelocationChange = (
  db: Database,
  input: {
    targetRef: string
    field: ActivityChangeField
    after: string | string[] | null
    config: RelocationConfig
    today: string
  }
): RelocationChangeResolution => {
  const { id_lot, suffix } = validateRelocationTargetRef(input.targetRef)
  const { field, after, config, today } = input

  if (field === 'etape') {
    if (Array.isArray(after)) {
      throw new ActivitiesError('etape doit être une chaîne ou null')
    }
    const allowed = effectiveRelocationBuckets(config.buckets)
    if (allowed.length <= 1) {
      throw new ActivitiesError(
        'Aucun panier supplémentaire n’est configuré pour le module relocation'
      )
    }
    const bucket = typeof after === 'string' && after.trim() ? after.trim() : null
    if (bucket !== null && !allowed.includes(bucket)) {
      throw new ActivitiesError(`Panier relocation non autorisé : ${bucket}`)
    }
    return { normalizedAfter: bucket }
  }

  if (field === 'disponibilite_du_logement_le') {
    return {
      normalizedAfter: normalizeNullableCivilDate(after, 'disponibilite_du_logement_le')
    }
  }

  if (isRelocationDateColumn(field)) {
    if (config.dateSources[field] !== 'pierre') {
      throw new ActivitiesError(
        `La date ${field} est gérée par l’ERP et ne peut pas être saisie manuellement`
      )
    }
    const normalizedAfter = normalizeNullableCivilDate(after, field)
    const scope = RELOCATION_DATE_SCOPE[field]
    const facetOverride =
      scope === 'outgoing'
        ? suffix === 'initial'
          ? { id_bail: null, id_client: null }
          : { id_bail: suffix, id_client: resolveClientFromBail(db, suffix) }
        : resolveIncomingLeaseFacet(db, id_lot, today)
    return { normalizedAfter, facetOverride }
  }

  throw new ActivitiesError(`Champ de changement non pris en charge en relocation : ${field}`)
}
