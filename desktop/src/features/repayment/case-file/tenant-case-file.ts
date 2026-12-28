import {
  emptyRepaymentCaseFile,
  HOUSING_COST,
  type RepaymentCaseFile
} from '@pierre/shared/repayment-case-file'

import type { TenantRepaymentRow } from '../lib/classify-tenants'

function round2(v: number) {
  return Math.round(v * 100) / 100
}
function text(t: TenantRepaymentRow, k: string): string | null {
  const v = t[k]
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() || null : null
}

export function caseFileFromTenant(t: TenantRepaymentRow): RepaymentCaseFile {
  const cf = emptyRepaymentCaseFile()
  const c = cf.donnees_communes
  const ratio = t.ratio_dette_loyer
  const rent =
    ratio != null && ratio > 0 && t.solde_locataire > 0 ? round2(t.solde_locataire / ratio) : null
  return {
    ...cf,
    donnees_communes: {
      ...c,
      identification: {
        id_bail: t.id_bail || null,
        id_client: t.id_client || null,
        id_lot: text(t, 'id_lot_principal')
      },
      logement: {
        adresse: text(t, 'adresse_voie'),
        code_postal: text(t, 'code_postal'),
        commune: text(t, 'nom_commune')
      },
      bail: { ...c.bail, debut_bail_le: text(t, 'debut_bail_le') },
      compte_locataire: {
        ...c.compte_locataire,
        solde_compte_en_euros: Number.isFinite(t.solde_locataire) ? round2(t.solde_locataire) : null
      },
      budget: {
        ...c.budget,
        charges_mensuelles: c.budget.charges_mensuelles.map((l) =>
          l.type === HOUSING_COST && rent != null ? { ...l, montant_en_euros: rent } : l
        )
      }
    }
  }
}

/** Board row for a case file that is not yet, or not only, a ledger balance. */
export function tenantFromCaseFile(cf: RepaymentCaseFile): TenantRepaymentRow {
  const {
    identification: id,
    logement: h,
    bail,
    foyer,
    compte_locataire: a,
    budget
  } = cf.donnees_communes
  const balance = a.solde_compte_en_euros ?? 0
  const rent = budget.charges_mensuelles.find((l) => l.type === HOUSING_COST)?.montant_en_euros
  const fullName = [foyer.adultes[0]?.prenom, foyer.adultes[0]?.nom].filter(Boolean).join(' ')
  return {
    id_bail: id.id_bail ?? '',
    id_client: id.id_client ?? '',
    solde_locataire: balance,
    ratio_dette_loyer: rent != null && rent > 0 ? Math.round((balance / rent) * 10) / 10 : null,
    id_lot_principal: id.id_lot,
    adresse_voie: h.adresse,
    code_postal: h.code_postal,
    nom_commune: h.commune,
    debut_bail_le: bail.debut_bail_le,
    ...(fullName ? { noms_titulaires: fullName } : {}),
    statut: 'client'
  }
}
