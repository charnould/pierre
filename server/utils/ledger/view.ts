import { sqlFirstLine } from '../../../shared/core-data'
import {
  BAUX_TABLE,
  COMMUNES_TABLE,
  COMPUTED_LEDGER_COLUMNS,
  CONTACTS_TABLE,
  LEASE_BALANCES_TABLE,
  type LedgerColumnMeta,
  PATRIMOINE_TABLE
} from './schema'

export const non_empty_bail = `"id_bail" IS NOT NULL AND TRIM("id_bail") != ''`

const plan_dossiers_cte = (): string => `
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

const plan_ratio = `CASE
    WHEN loyer_net IS NOT NULL AND loyer_net > 0
    THEN ROUND(solde_locataire / loyer_net, 1)
    ELSE NULL
  END`

export const plan_only_ledger_sql = (): string => `
WITH ${plan_dossiers_cte()}
SELECT
  id_bail AS id_bail,
  solde_locataire AS solde_locataire,
  'client' AS statut,
  ${plan_ratio} AS ratio_dette_loyer,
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

const plan_column_value = (name: string): string => {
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

export const build_ledger_view_sql = (
  baux_column_list: LedgerColumnMeta[],
  patrimoine_column_list: LedgerColumnMeta[],
  has_contacts: boolean,
  has_communes = false,
  debt_limit?: number
): string => {
  const baux_columns = new Set(baux_column_list.map((column) => column.name))
  const patrimoine_columns = new Set(patrimoine_column_list.map((column) => column.name))

  const join_baux = baux_columns.has('id_bail')
  const join_patrimoine =
    join_baux && baux_columns.has('id_lot_principal') && patrimoine_columns.has('id_lot')
  const join_communes =
    join_patrimoine && has_communes && patrimoine_columns.has('code_commune_insee')

  const has_email = join_baux && baux_columns.has('emails_titulaires')
  const has_phone = join_baux && baux_columns.has('telephones_titulaires')
  const join_contacts = has_contacts && (has_email || has_phone)

  const statut =
    join_patrimoine && patrimoine_columns.has('id_bail_occupant')
      ? `CASE WHEN lot."id_bail_occupant" = lb."id_bail" THEN 'client' ELSE 'ex-client' END`
      : `'ex-client'`

  const rent =
    join_patrimoine && patrimoine_columns.has('loyer_mensuel_hors_charges_en_euros')
      ? patrimoine_columns.has('charges_mensuelles_en_euros')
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

  const debut_bail_le =
    join_baux && baux_columns.has('debut_bail_le') ? 'bx."debut_bail_le"' : 'NULL'
  const fin_juridique_bail_le =
    join_baux && baux_columns.has('fin_juridique_bail_le') ? 'bx."fin_juridique_bail_le"' : 'NULL'
  const liberation_physique_le =
    join_baux && baux_columns.has('liberation_physique_le') ? 'bx."liberation_physique_le"' : 'NULL'
  const nom_commune = join_communes ? 'com."nom_commune"' : 'NULL'
  const email_status = join_contacts && has_email ? 'email_c.status' : 'NULL'
  const telephone_status = join_contacts && has_phone ? 'tel_c.status' : 'NULL'

  const seen = new Set<string>(['id_bail', ...COMPUTED_LEDGER_COLUMNS])
  const extra_selects: string[] = []
  const plan_extra_selects: string[] = []
  const add_columns = (list: LedgerColumnMeta[], alias: string, active: boolean) => {
    for (const column of list) {
      if (seen.has(column.name)) continue
      seen.add(column.name)
      extra_selects.push(
        active ? `${alias}."${column.name}" AS "${column.name}"` : `NULL AS "${column.name}"`
      )
      plan_extra_selects.push(`${plan_column_value(column.name)} AS "${column.name}"`)
    }
  }
  add_columns(baux_column_list, 'bx', join_baux)
  add_columns(patrimoine_column_list, 'lot', join_patrimoine)

  let joins = ''
  if (join_baux) {
    joins += `
  LEFT JOIN "${BAUX_TABLE}" bx ON bx."id_bail" = lb."id_bail"`
  }
  if (join_patrimoine) {
    joins += `
  LEFT JOIN "${PATRIMOINE_TABLE}" lot ON lot."id_lot" = bx."id_lot_principal"`
  }
  if (join_communes) {
    joins += `
  LEFT JOIN "${COMMUNES_TABLE}" com ON com."code_commune_insee" = lot."code_commune_insee"`
  }
  if (join_contacts && has_email) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" email_c
    ON email_c.address = lower(trim(${sqlFirstLine('bx."emails_titulaires"')}))`
  }
  if (join_contacts && has_phone) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" tel_c
    ON tel_c.address = ${sqlFirstLine('bx."telephones_titulaires"')}`
  }

  const lb_source =
    debt_limit !== undefined
      ? `(SELECT id_bail, balance_cents
  FROM "${LEASE_BALANCES_TABLE}"
  WHERE balance_cents > 0
  ORDER BY balance_cents DESC, id_bail ASC
  LIMIT ${Math.max(1, Math.floor(debt_limit))}) lb`
      : `"${LEASE_BALANCES_TABLE}" lb`
  const lb_where = debt_limit !== undefined ? '' : '\nWHERE lb.balance_cents > 0'

  return `
WITH ${plan_dossiers_cte()}
SELECT
  lb."id_bail" AS id_bail,
  lb.balance_cents / 100.0 AS solde_locataire,
  ${statut} AS statut,
  ${ratio} AS ratio_dette_loyer,
  ${email_status} AS email_status,
  ${telephone_status} AS telephone_status,
  ${debut_bail_le} AS debut_bail_le,
  ${fin_juridique_bail_le} AS fin_juridique_bail_le,
  ${liberation_physique_le} AS liberation_physique_le,
  ${nom_commune} AS nom_commune${extra_selects.length > 0 ? `,\n  ${extra_selects.join(',\n  ')}` : ''}
FROM ${lb_source}${joins}${lb_where}
UNION ALL
SELECT
  p.id_bail AS id_bail,
  p.solde_locataire AS solde_locataire,
  'client' AS statut,
  ${plan_ratio} AS ratio_dette_loyer,
  NULL AS email_status,
  NULL AS telephone_status,
  p.debut_bail_le AS debut_bail_le,
  NULL AS fin_juridique_bail_le,
  NULL AS liberation_physique_le,
  p.nom_commune AS nom_commune${plan_extra_selects.length > 0 ? `,\n  ${plan_extra_selects.join(',\n  ')}` : ''}
FROM plan_dossiers p
WHERE NOT EXISTS (
  SELECT 1 FROM "${LEASE_BALANCES_TABLE}" lb
  WHERE lb."id_bail" = p.id_bail AND lb.balance_cents > 0
)`
}
