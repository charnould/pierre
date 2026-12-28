import {
  type RepaymentCaseFile,
  showsCorrespondenceAddress
} from '@pierre/shared/repayment-case-file'

function normalizeNode(value: unknown, key?: string): unknown {
  if (value == null) return value
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'number') {
    if (!key?.endsWith('_en_euros')) return value
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : null
  }
  if (Array.isArray(value)) {
    return value.every((item): item is string => typeof item === 'string')
      ? value.map((item) => item.trim()).filter(Boolean)
      : value.map((item) => normalizeNode(item))
  }
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeNode(v, k)]))
  }
  return value
}

export function normalizeCaseFile(caseFile: RepaymentCaseFile): RepaymentCaseFile {
  const common = normalizeNode(caseFile.donnees_communes) as RepaymentCaseFile['donnees_communes']
  const diagnosis = normalizeNode(caseFile.diagnostic) as RepaymentCaseFile['diagnostic']
  const schedule =
    caseFile.echeancier == null
      ? null
      : (normalizeNode(caseFile.echeancier) as RepaymentCaseFile['echeancier'])

  if (common.bail.situation_banque_de_france !== 'moratoire') common.bail.date_fin_moratoire = null
  for (const adult of common.foyer.adultes) {
    const mail = adult.adresse_correspondance
    if (
      !showsCorrespondenceAddress(adult.mode_residence) ||
      (mail && !mail.adresse && !mail.code_postal && !mail.commune)
    ) {
      adult.adresse_correspondance = null
    }
  }
  const account = common.compte_locataire
  if (account.statut_contestation !== 'conteste') {
    account.montant_conteste_en_euros = account.statut_contestation === 'non_conteste' ? 0 : null
    account.motifs_contestation = []
  }
  if (diagnosis.appreciation_echeancier !== 'non_soutenable') {
    diagnosis.motif_non_soutenabilite = null
  }

  return {
    donnees_communes: common,
    diagnostic: diagnosis,
    echeancier: schedule,
    chronologie: caseFile.chronologie
  }
}
