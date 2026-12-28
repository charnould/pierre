import { sqlFirstLine } from '../../../shared/core-data'
import type { LedgerColumnMeta } from '../../../shared/ledger'
import {
  BAUX_TABLE,
  COMMUNES_TABLE,
  COMPUTED_LEDGER_COLUMNS,
  CONTACTS_TABLE,
  LEASE_BALANCES_TABLE,
  PATRIMOINE_TABLE
} from './schema'

export const NON_EMPTY_BAIL = `"id_bail" IS NOT NULL AND TRIM("id_bail") != ''`

function planDossiersCte(): string {
  return `
plan_dossiers AS (
  SELECT
    id_bail,
    COALESCE(
      NULLIF(TRIM(json_extract(technique, '$.formulaire.identification.id_client')), ''),
      id_client
    ) AS id_client,
    COALESCE(
      NULLIF(TRIM(json_extract(technique, '$.formulaire.identification.id_lot')), ''),
      id_lot
    ) AS id_lot_principal,
    COALESCE(
      CAST(json_extract(details, '$.compte_locataire.solde_compte_en_euros') AS REAL),
      0
    ) AS solde_locataire,
    NULLIF(TRIM(json_extract(details, '$.bail.debut_bail_le')), '') AS debut_bail_le,
    NULLIF(TRIM(json_extract(technique, '$.formulaire.logement.adresse')), '') AS adresse_voie,
    NULLIF(TRIM(json_extract(technique, '$.formulaire.logement.commune')), '') AS nom_commune,
    NULLIF(TRIM(json_extract(technique, '$.formulaire.foyer.adultes[0].prenom')), '') AS prenom,
    NULLIF(TRIM(json_extract(technique, '$.formulaire.foyer.adultes[0].nom')), '') AS nom,
    (
      SELECT CAST(json_extract(charge.value, '$.montant_en_euros') AS REAL)
      FROM json_each(json_extract(technique, '$.formulaire.budget.charges_mensuelles')) AS charge
      WHERE json_extract(charge.value, '$.type') = 'cout_logement_net'
      LIMIT 1
    ) AS loyer_net
  FROM activites
  WHERE type = 'dossier_impayes'
    AND statut IN ('brouillon', 'finalise')
    AND id_bail IS NOT NULL
    AND TRIM(id_bail) != ''
)`
}

const PLAN_RATIO = `CASE
    WHEN loyer_net IS NOT NULL AND loyer_net > 0
    THEN ROUND(solde_locataire / loyer_net, 1)
    ELSE NULL
  END`

export function planOnlyLedgerSql(): string {
  return `
WITH ${planDossiersCte()}
SELECT
  id_bail AS id_bail,
  solde_locataire AS solde_locataire,
  'client' AS statut,
  ${PLAN_RATIO} AS ratio_dette_loyer,
  NULL AS email_status,
  NULL AS telephone_status,
  debut_bail_le AS debut_bail_le,
  NULL AS fin_juridique_bail_le,
  NULL AS liberation_physique_le,
  nom_commune AS nom_commune,
  id_client AS id_client,
  id_lot_principal AS id_lot_principal,
  NULL AS gestionnaire,
  NULLIF(TRIM(COALESCE(nom, '') || CASE WHEN nom IS NOT NULL AND prenom IS NOT NULL THEN ' ' ELSE '' END || COALESCE(prenom, '')), '') AS noms_titulaires,
  adresse_voie AS adresse_voie
FROM plan_dossiers`
}

function planColumnValue(name: string): string {
  switch (name) {
    case 'id_client':
      return 'p.id_client'
    case 'id_lot_principal':
      return 'p.id_lot_principal'
    case 'adresse_voie':
      return 'p.adresse_voie'
    case 'noms_titulaires':
      return `NULLIF(TRIM(COALESCE(p.nom, '') || CASE WHEN p.nom IS NOT NULL AND p.prenom IS NOT NULL THEN ' ' ELSE '' END || COALESCE(p.prenom, '')), '')`
    default:
      return 'NULL'
  }
}

export function buildLedgerViewSql(
  bauxColumnList: LedgerColumnMeta[],
  patrimoineColumnList: LedgerColumnMeta[],
  hasContacts: boolean,
  hasCommunes = false,
  debtLimit?: number
): string {
  const bauxColumns = new Set(bauxColumnList.map((column) => column.name))
  const patrimoineColumns = new Set(patrimoineColumnList.map((column) => column.name))

  const joinBaux = bauxColumns.has('id_bail')
  const joinPatrimoine =
    joinBaux && bauxColumns.has('id_lot_principal') && patrimoineColumns.has('id_lot')
  const joinCommunes = joinPatrimoine && hasCommunes && patrimoineColumns.has('code_commune_insee')

  const hasEmail = joinBaux && bauxColumns.has('emails_titulaires')
  const hasPhone = joinBaux && bauxColumns.has('telephones_titulaires')
  const joinContacts = hasContacts && (hasEmail || hasPhone)

  const statut =
    joinPatrimoine && patrimoineColumns.has('id_bail_occupant')
      ? `CASE WHEN lot."id_bail_occupant" = lb."id_bail" THEN 'client' ELSE 'ex-client' END`
      : `'ex-client'`

  const rent =
    joinPatrimoine && patrimoineColumns.has('loyer_mensuel_hors_charges_en_euros')
      ? patrimoineColumns.has('charges_mensuelles_en_euros')
        ? `(lot."loyer_mensuel_hors_charges_en_euros" + COALESCE(lot."charges_mensuelles_en_euros", 0))`
        : 'lot."loyer_mensuel_hors_charges_en_euros"'
      : null
  const ratio = rent
    ? `CASE
    WHEN ${rent} IS NOT NULL AND ${rent} > 0
    THEN ROUND((lb.balance_cents / 100.0) / ${rent}, 1)
    ELSE NULL
  END`
    : 'NULL'

  const leaseStartExpr =
    joinBaux && bauxColumns.has('debut_bail_le') ? 'bx."debut_bail_le"' : 'NULL'
  const legalEndExpr =
    joinBaux && bauxColumns.has('fin_juridique_bail_le') ? 'bx."fin_juridique_bail_le"' : 'NULL'
  const releaseExpr =
    joinBaux && bauxColumns.has('liberation_physique_le') ? 'bx."liberation_physique_le"' : 'NULL'
  const communeExpr = joinCommunes ? 'com."nom_commune"' : 'NULL'
  const emailStatusExpr = joinContacts && hasEmail ? 'email_c.status' : 'NULL'
  const telephoneStatusExpr = joinContacts && hasPhone ? 'tel_c.status' : 'NULL'

  const seen = new Set<string>(['id_bail', ...COMPUTED_LEDGER_COLUMNS])
  const extraSelects: string[] = []
  const planExtraSelects: string[] = []
  function addColumns(list: LedgerColumnMeta[], alias: string, active: boolean) {
    for (const column of list) {
      if (seen.has(column.name)) continue
      seen.add(column.name)
      extraSelects.push(
        active ? `${alias}."${column.name}" AS "${column.name}"` : `NULL AS "${column.name}"`
      )
      planExtraSelects.push(`${planColumnValue(column.name)} AS "${column.name}"`)
    }
  }
  addColumns(bauxColumnList, 'bx', joinBaux)
  addColumns(patrimoineColumnList, 'lot', joinPatrimoine)

  let joins = ''
  if (joinBaux) {
    joins += `
  LEFT JOIN "${BAUX_TABLE}" bx ON bx."id_bail" = lb."id_bail"`
  }
  if (joinPatrimoine) {
    joins += `
  LEFT JOIN "${PATRIMOINE_TABLE}" lot ON lot."id_lot" = bx."id_lot_principal"`
  }
  if (joinCommunes) {
    joins += `
  LEFT JOIN "${COMMUNES_TABLE}" com ON com."code_commune_insee" = lot."code_commune_insee"`
  }
  if (joinContacts && hasEmail) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" email_c
    ON email_c.address = lower(trim(${sqlFirstLine('bx."emails_titulaires"')}))`
  }
  if (joinContacts && hasPhone) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" tel_c
    ON tel_c.address = ${sqlFirstLine('bx."telephones_titulaires"')}`
  }

  const lbSource =
    debtLimit !== undefined
      ? `(SELECT id_bail, balance_cents
  FROM "${LEASE_BALANCES_TABLE}"
  WHERE balance_cents > 0
  ORDER BY balance_cents DESC, id_bail ASC
  LIMIT ${Math.max(1, Math.floor(debtLimit))}) lb`
      : `"${LEASE_BALANCES_TABLE}" lb`
  const lbWhere = debtLimit !== undefined ? '' : '\nWHERE lb.balance_cents > 0'

  return `
WITH ${planDossiersCte()}
SELECT
  lb."id_bail" AS id_bail,
  lb.balance_cents / 100.0 AS solde_locataire,
  ${statut} AS statut,
  ${ratio} AS ratio_dette_loyer,
  ${emailStatusExpr} AS email_status,
  ${telephoneStatusExpr} AS telephone_status,
  ${leaseStartExpr} AS debut_bail_le,
  ${legalEndExpr} AS fin_juridique_bail_le,
  ${releaseExpr} AS liberation_physique_le,
  ${communeExpr} AS nom_commune${extraSelects.length > 0 ? `,\n  ${extraSelects.join(',\n  ')}` : ''}
FROM ${lbSource}${joins}${lbWhere}
UNION ALL
SELECT
  p.id_bail AS id_bail,
  p.solde_locataire AS solde_locataire,
  'client' AS statut,
  ${PLAN_RATIO} AS ratio_dette_loyer,
  NULL AS email_status,
  NULL AS telephone_status,
  p.debut_bail_le AS debut_bail_le,
  NULL AS fin_juridique_bail_le,
  NULL AS liberation_physique_le,
  p.nom_commune AS nom_commune${planExtraSelects.length > 0 ? `,\n  ${planExtraSelects.join(',\n  ')}` : ''}
FROM plan_dossiers p
WHERE NOT EXISTS (
  SELECT 1 FROM "${LEASE_BALANCES_TABLE}" lb
  WHERE lb."id_bail" = p.id_bail AND lb.balance_cents > 0
)`
}
