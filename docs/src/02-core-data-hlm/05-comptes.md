##### [PIERRE](../index.md) ∕ [CORE DATA HLM](index.md) ∕ COMPTES

# core.comptes.csv

> [!NOTE]
> v1.0.0-beta2

## Objectif

Exposer le **compte courant locataire (compte 411) par écritures** afin de reconstituer exactement le solde exigible et le solde comptable par simple somme — jamais de colonne `solde` pré-calculée.

- **Clé primaire** : **`id_ecriture`** (`NOT NULL`, unique) — `1 ligne = 1 écriture comptable du compte 411`.
- **Périmètre** : historique cumulé des locataires en place et des ex-locataires partis avec dette. Si l’historique intégral n’est pas exportable, insérer **au plus 1 ligne `solde_initial` par `id_locataire`**, datée strictement avant les écritures détaillées.
- **Fraîcheur recommandée** : **export quotidien** (voire matin et soir).
- **Indissociable de [`core.baux.csv`](./04-baux.md)** : 100 % des `id_locataire` présents ici doivent exister dans `core.baux.csv` avec le même `id_client` (aucune coordonnée ni adresse n’est répétée dans ce fichier).

> [!IMPORTANT]
> **Compte 411 uniquement — jamais le compte 165** — Pour `depot_de_garantie`, n’exporter que les mouvements passés sur le compte courant locataire (appel initial `> 0`, restitution ou compensation sur solde de tout compte en sortie `< 0`), **jamais** le solde créditeur consigné en compte `165` en cours de bail (qui masquerait un mois d’impayé sur tout le parc).

## Convention de signe

- `montant_en_euros > 0` → **augmente la dette** (appel de loyer, charges, SLS, frais, rejet bancaire, remboursement d’un trop-perçu).
- `montant_en_euros < 0` → **diminue la dette** (encaissement, CAF/APL, RLS, avoir, restitution de dépôt de garantie en sortie).
- **Solde `> 0`** = impayé dû au bailleur ; **Solde `< 0`** = crédit locataire (trop-perçu) ; **Solde `= 0`** = équilibré.

## Colonnes normatives

En plus des 11 colonnes du [socle patrimonial](./02-socle.md#a-socle-patrimonial-et-temporel-11-colonnes) (`id_lot` `NOT NULL`), ajouter les **8 colonnes** ci-dessous :

| Champ              | Type   | Nullable | Définition                                                                                                            |
| ------------------ | ------ | :------: | --------------------------------------------------------------------------------------------------------------------- |
| `id_ecriture`      | `TEXT` |   Non    | **Clé primaire** : identifiant unique et stable de l’écriture dans le SI (ex. `ECR-2026-00981245`, ou `piece-ligne`). |
| `id_locataire`     | `TEXT` |   Non    | Clé vers [`core.baux.csv`](./04-baux.md) : bail / dossier locataire facturé (actif ou parti).                         |
| `id_client`        | `TEXT` |   Non    | Identifiant de la personne physique ou morale facturée (identique à `baux.id_client`).                                |
| `id_travaux`       | `TEXT` |   Oui    | Jointure optionnelle vers [`core.travaux.csv`](./08-travaux.md) (réparation locative récupérable).                    |
| `mois_concerne`    | `TEXT` |   Oui    | Mois locatif au format `YYYY-MM` (ex. `2026-06`) ; `null` si mouvement non imputé à un mois précis (frais, rejet…).   |
| `date_exigibilite` | `TEXT` |   Non    | Date ISO **civile stricte (`YYYY-MM-DD`)** d’exigibilité au grand livre — **référence unique du solde exigible**.     |
| `montant_en_euros` | `REAL` |   Non    | Montant signé **TTC** en euros (décimale `.`) : `> 0` augmente la dette, `< 0` la diminue.                            |
| `categorie`        | `TEXT` |   Non    | Nature métier du mouvement (extensible ; codes canoniques ci-dessous).                                                |

## Codes canoniques pour `categorie`

| Catégorie                 | Signe usuel | Usage                                                                                                         |
| ------------------------- | :---------: | ------------------------------------------------------------------------------------------------------------- |
| `loyer_principal`         |     `+`     | Appel de loyer principal du logement (hors annexes)                                                           |
| `loyer_annexe`            |     `+`     | Appel de loyer d’annexe (garage, parking, box, cave)                                                          |
| `charges`                 |     `+`     | Appel ou provisions mensuelles de charges récupérables                                                        |
| `regularisation_charges`  |  `+` / `-`  | Régularisation de charges (`+` complément dû, `-` trop-perçu)                                                 |
| `sls`                     |     `+`     | Supplément de Loyer de Solidarité                                                                             |
| `rls`                     |     `-`     | Réduction de Loyer de Solidarité                                                                              |
| `caf_apl`                 |     `-`     | Versement tiers payeur CAF / MSA / APL (**seule preuve fiable de perception d’APL**, pas un mode de paiement) |
| `depot_de_garantie`       |  `+` / `-`  | Compte 411 uniquement : appel initial (`+`) ou restitution/compensation en sortie (`-`)                       |
| `assurance_pour_compte`   |     `+`     | Prime d’assurance souscrite d’office par le bailleur                                                          |
| `apurement`               |  `+` / `-`  | Échéance ou mouvement lié à un plan d’apurement                                                               |
| `frais`                   |     `+`     | Frais administratifs ou contentieux (relance, commandement de payer, commissaire de justice)                  |
| `travaux`                 |     `+`     | Réparations locatives récupérables (relier à `id_travaux` si disponible)                                      |
| `materiel`                |     `+`     | Matériel récupérable (badges, clés, télécommandes)                                                            |
| `encaissement_locataire`  |     `-`     | Paiement du locataire (valeur de repli lorsque le SI ne ventile pas par rubrique)                             |
| `remboursement_locataire` |     `+`     | Remboursement d’un trop-perçu au locataire (réduit un solde créditeur → positif)                              |
| `rejet_paiement`          |     `+`     | Rejet bancaire d’un encaissement déjà comptabilisé (prélèvement rejeté, chèque impayé)                        |
| `annulation`              |  `+` / `-`  | Contrepassation d’une écriture antérieure erronée (signe opposé)                                              |
| `solde_initial`           |  `+` / `-`  | Reprise unique de solde si l’historique intégral n’est pas exporté (au plus 1 par `id_locataire`)             |

## Contrôle de solde (DSI)

Un quittancement émis en fin de mois pour le 1er ou le 5 du mois suivant porte `date_exigibilite > date_extraction`. Le référentiel distingue donc deux soldes (toujours arrondis avec `ROUND(..., 2)` contre les résidus flottants SQL) :

- **Solde exigible** _(impayés, relances, ratio dette/loyer)_ : `date_exigibilite <= date_extraction`
- **Solde comptable** _(toutes écritures exportées)_ : toutes lignes confondues

```sql
-- 1. Vérification des soldes par bail (doit recouper exactement l’ERP)
SELECT
  id_locataire,
  ROUND(
    SUM(CASE WHEN date_exigibilite <= date_extraction THEN montant_en_euros ELSE 0 END),
    2
  ) AS solde_exigible_en_euros,
  ROUND(SUM(montant_en_euros), 2) AS solde_comptable_en_euros
FROM comptes
GROUP BY id_locataire;

-- 2. Rebouclage sur les ex-locataires partis avec dette exigible
SELECT
  c.id_locataire,
  b.id_client,
  b.nom_locataire,
  b.fin_bail,
  p.adresse AS adresse_ancien_lot,
  ROUND(
    SUM(CASE WHEN c.date_exigibilite <= c.date_extraction THEN c.montant_en_euros ELSE 0 END),
    2
  ) AS solde_exigible_en_euros
FROM comptes c
JOIN baux b ON b.id_locataire = c.id_locataire
LEFT JOIN patrimoine p ON p.id_lot = b.id_lot
WHERE COALESCE(p.id_locataire, '') != b.id_locataire
  AND b.debut_bail <= b.date_extraction
GROUP BY c.id_locataire
HAVING solde_exigible_en_euros > 0;
```

## Exemples de colonnes libres

- `sous_categorie` : `frais_relance`, `commandement_payer`, `reparation_locative`
- `mode_de_paiement` : `prelevement`, `virement`, `cheque`, `especes`, `carte`
- `numero_piece` : numéro de pièce comptable ERP
- `date_comptable` : date ISO (`YYYY-MM-DD`) d’enregistrement comptable si distincte de `date_exigibilite`

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>← <a href="./04-baux.md">core.baux.csv</a></p><p><a href="./06-reclamations.md">core.reclamations.csv</a> →</p></div>
