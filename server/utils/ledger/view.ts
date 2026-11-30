import { sql_date_key, sql_money_cents } from '../sql-normalization'
import {
  BAUX_TABLE,
  COMPTES_TABLE,
  COMPUTED_LEDGER_COLUMNS,
  CONTACTS_TABLE,
  type LedgerColumnMeta,
  PATRIMOINE_TABLE
} from './schema'

export const non_empty_locataire = `"id_locataire" IS NOT NULL AND TRIM(CAST("id_locataire" AS TEXT)) != ''`

const PLAN_SNAPSHOT_TYPES = [
  'repayment_plan.created',
  'repayment_plan.updated',
  'repayment_plan.finalized'
] as const

const plan_dossiers_ctes = (): string => `
plan_snapshots AS (
  SELECT
    id_locataire,
    id_client AS facet_client,
    contenu,
    ROW_NUMBER() OVER (PARTITION BY id_locataire ORDER BY id DESC) AS rn
  FROM activites
  WHERE type IN (${PLAN_SNAPSHOT_TYPES.map((type) => `'${type}'`).join(', ')})
    AND json_type(contenu, '$.donnees_communes') = 'object'
    AND id_locataire IS NOT NULL
    AND TRIM(id_locataire) != ''
),
plan_dossiers AS (
  SELECT
    id_locataire,
    COALESCE(
      NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.identification.id_client')), ''),
      facet_client
    ) AS id_client,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.identification.id_lot')), '') AS id_lot,
    COALESCE(
      CAST(json_extract(contenu, '$.donnees_communes.compte_locataire.solde_compte_en_euros') AS REAL),
      0
    ) AS solde_locataire,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.bail.debut_bail')), '') AS debut_bail,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.logement.adresse')), '') AS adresse,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.logement.code_postal')), '') AS code_postal,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.logement.commune')), '') AS commune,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.foyer.adultes[0].prenom')), '') AS prenom,
    NULLIF(TRIM(json_extract(contenu, '$.donnees_communes.foyer.adultes[0].nom')), '') AS nom,
    (
      SELECT CAST(json_extract(charge.value, '$.montant_en_euros') AS REAL)
      FROM json_each(json_extract(contenu, '$.donnees_communes.budget.charges_mensuelles')) AS charge
      WHERE json_extract(charge.value, '$.type') = 'cout_logement_net'
      LIMIT 1
    ) AS loyer_net
  FROM plan_snapshots
  WHERE rn = 1
)`

const plan_ratio = `CASE
    WHEN loyer_net IS NOT NULL AND loyer_net > 0
    THEN ROUND(solde_locataire / loyer_net, 1)
    ELSE NULL
  END`

export const plan_only_ledger_sql = (): string => `
WITH ${plan_dossiers_ctes()}
SELECT
  id_locataire AS id_locataire,
  solde_locataire AS solde_locataire,
  'client' AS statut,
  ${plan_ratio} AS ratio_dette_loyer,
  NULL AS email_status,
  NULL AS telephone_status,
  debut_bail AS debut_bail,
  NULL AS fin_bail,
  id_client AS id_client,
  id_lot AS id_lot,
  NULL AS gestionnaire,
  prenom AS prenom,
  nom AS nom
FROM plan_dossiers`

const plan_column_value = (name: string): string => {
  switch (name) {
    case 'id_client':
      return 'p.id_client'
    case 'id_lot':
      return 'p.id_lot'
    case 'adresse':
      return 'p.adresse'
    case 'code_postal':
      return 'p.code_postal'
    case 'commune':
      return 'p.commune'
    case 'prenom':
      return 'p.prenom'
    case 'nom':
      return 'p.nom'
    case 'nom_locataire':
      return `NULLIF(TRIM(COALESCE(p.nom, '') || CASE WHEN p.nom IS NOT NULL AND p.prenom IS NOT NULL THEN ' ' ELSE '' END || COALESCE(p.prenom, '')), '')`
    default:
      return 'NULL'
  }
}

const build_latest_movement_cte = (movement_column_list: LedgerColumnMeta[]): string => {
  const names = movement_column_list.map((column) => column.name)
  const selected = names.map((name) => `m."${name}"`).join(',\n    ')

  return `
ranked_movements AS (
  SELECT
    ${selected},
    ROW_NUMBER() OVER (
      PARTITION BY m."id_locataire"
      ORDER BY ${sql_date_key('m."date_exigibilite"')} DESC, m.rowid DESC
    ) AS rn
  FROM "${COMPTES_TABLE}" m
  WHERE ${non_empty_locataire}
    AND m."id_locataire" IN (SELECT "id_locataire" FROM balances)
),
latest_movement AS (
  SELECT ${names.map((name) => `"${name}"`).join(', ')}
  FROM ranked_movements
  WHERE rn = 1
)`
}

export const build_ledger_view_sql = (
  movement_column_list: LedgerColumnMeta[],
  baux_column_list: LedgerColumnMeta[],
  patrimoine_column_list: LedgerColumnMeta[],
  has_contacts: boolean
): string => {
  const movement_columns = new Set(movement_column_list.map((column) => column.name))
  const baux_columns = new Set(baux_column_list.map((column) => column.name))
  const patrimoine_columns = new Set(patrimoine_column_list.map((column) => column.name))

  const join_baux = baux_columns.has('id_locataire')
  const lot_key_expr =
    join_baux && baux_columns.has('id_lot') && movement_columns.has('id_lot')
      ? 'COALESCE(bx."id_lot", lm."id_lot")'
      : join_baux && baux_columns.has('id_lot')
        ? 'bx."id_lot"'
        : movement_columns.has('id_lot')
          ? 'lm."id_lot"'
          : null
  const join_patrimoine = patrimoine_columns.has('id_lot') && lot_key_expr !== null

  const has_email = join_baux && baux_columns.has('email_locataire')
  const has_phone = join_baux && baux_columns.has('telephone_locataire')
  const join_contacts = has_contacts && (has_email || has_phone)

  const ctes = [
    `balances AS (
  SELECT
    "id_locataire",
    SUM(${sql_money_cents('"montant_en_euros"')}) / 100.0 AS solde_locataire
  FROM "${COMPTES_TABLE}"
  WHERE ${non_empty_locataire}
    AND ${sql_date_key('"date_exigibilite"')} <= ${sql_date_key('"date_extraction"')}
  GROUP BY "id_locataire"
  HAVING SUM(${sql_money_cents('"montant_en_euros"')}) > 0
)`,
    build_latest_movement_cte(movement_column_list),
    plan_dossiers_ctes()
  ]

  const statut =
    join_patrimoine && patrimoine_columns.has('id_locataire')
      ? `CASE WHEN lot."id_locataire" = b."id_locataire" THEN 'client' ELSE 'ex-client' END`
      : `'ex-client'`

  const rent_cents =
    join_patrimoine && patrimoine_columns.has('loyer_mensuel_hors_charges_en_euros')
      ? patrimoine_columns.has('charges_mensuelles_en_euros')
        ? `(${sql_money_cents('lot."loyer_mensuel_hors_charges_en_euros"')} + COALESCE(${sql_money_cents('lot."charges_mensuelles_en_euros"')}, 0))`
        : sql_money_cents('lot."loyer_mensuel_hors_charges_en_euros"')
      : null
  const rent = rent_cents ? `(${rent_cents} / 100.0)` : 'NULL'
  const ratio = rent_cents
    ? `CASE
    WHEN ${rent} IS NOT NULL AND ${rent} > 0
    THEN ROUND(b.solde_locataire / ${rent}, 1)
    ELSE NULL
  END`
    : 'NULL'

  const debut_bail = join_baux && baux_columns.has('debut_bail') ? 'bx."debut_bail"' : 'NULL'
  const fin_bail = join_baux && baux_columns.has('fin_bail') ? 'bx."fin_bail"' : 'NULL'
  const email_status = join_contacts && has_email ? 'email_c.status' : 'NULL'
  const telephone_status = join_contacts && has_phone ? 'tel_c.status' : 'NULL'

  const seen = new Set<string>(['id_locataire', ...COMPUTED_LEDGER_COLUMNS])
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
  add_columns(movement_column_list, 'lm', true)
  add_columns(baux_column_list, 'bx', join_baux)
  add_columns(patrimoine_column_list, 'lot', join_patrimoine)

  let joins = `
  LEFT JOIN latest_movement lm ON lm."id_locataire" = b."id_locataire"`
  if (join_baux) {
    joins += `
  LEFT JOIN "${BAUX_TABLE}" bx ON bx."id_locataire" = b."id_locataire"`
  }
  if (join_patrimoine) {
    joins += `
  LEFT JOIN "${PATRIMOINE_TABLE}" lot ON lot."id_lot" = ${lot_key_expr}`
  }
  if (join_contacts && has_email) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" email_c
    ON email_c.value = lower(trim(bx."email_locataire"))`
  }
  if (join_contacts && has_phone) {
    joins += `
  LEFT JOIN "${CONTACTS_TABLE}" tel_c ON tel_c.value = bx."telephone_locataire"`
  }

  return `
WITH ${ctes.join(',\n')}
SELECT
  b."id_locataire" AS id_locataire,
  b.solde_locataire AS solde_locataire,
  ${statut} AS statut,
  ${ratio} AS ratio_dette_loyer,
  ${email_status} AS email_status,
  ${telephone_status} AS telephone_status,
  ${debut_bail} AS debut_bail,
  ${fin_bail} AS fin_bail${extra_selects.length > 0 ? `,\n  ${extra_selects.join(',\n  ')}` : ''}
FROM balances b${joins}
UNION ALL
SELECT
  p.id_locataire AS id_locataire,
  p.solde_locataire AS solde_locataire,
  'client' AS statut,
  ${plan_ratio} AS ratio_dette_loyer,
  NULL AS email_status,
  NULL AS telephone_status,
  p.debut_bail AS debut_bail,
  NULL AS fin_bail${plan_extra_selects.length > 0 ? `,\n  ${plan_extra_selects.join(',\n  ')}` : ''}
FROM plan_dossiers p
WHERE NOT EXISTS (
  SELECT 1 FROM balances b WHERE b."id_locataire" = p.id_locataire
)`
}
