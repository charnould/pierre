import type { LeaseStatus } from './timeline'

export type LeaseStatusDates = {
  debut_bail_le?: string | null
  conge_recu_le?: string | null
  fin_juridique_bail_le?: string | null
  liberation_physique_le?: string | null
}

/** Calcule le statut canonique d’un bail (5 états exclusifs) à une date civile donnée. */
export const computeLeaseStatus = (
  row: LeaseStatusDates,
  asOfDate: string,
  isOccupantInPatrimoine = false
): LeaseStatus => {
  const debut = row.debut_bail_le?.slice(0, 10)
  const conge = row.conge_recu_le?.slice(0, 10)
  const finJuridique = row.fin_juridique_bail_le?.slice(0, 10)
  const liberation = row.liberation_physique_le?.slice(0, 10)

  if (debut && debut > asOfDate) return 'a_venir'
  if (
    finJuridique &&
    finJuridique < asOfDate &&
    (!liberation || liberation > asOfDate || isOccupantInPatrimoine)
  ) {
    return 'occupant_sans_droit_ni_titre'
  }
  if ((liberation && liberation <= asOfDate) || (finJuridique && finJuridique < asOfDate)) {
    return 'termine'
  }
  if ((conge && conge <= asOfDate) || (finJuridique && finJuridique >= asOfDate)) {
    return 'en_preavis'
  }
  return 'actif'
}
