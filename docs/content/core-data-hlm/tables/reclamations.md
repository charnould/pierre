---
title: 'core.reclamations.csv'
description: 'Spécification du module optionnel core.reclamations.csv (13 colonnes) : affaires relation client, message initial, lieu, déclarant et dates.'
audience: technique
sidebar:
  order: 4
  label: 'reclamations'
  badge:
    text: 'Optionnel'
    variant: 'default'
---

`v1.0.0-beta.8` · `Module optionnel`

Affaires relation-client entrantes (réclamations, demandes techniques ou administratives) : message initial, lieu, déclarant, service en charge et ouverture/clôture. Les échanges et relances vivent en aval dans l’outil consommateur.

- **Clé primaire** : `id_reclamation` (`1 ligne = 1 affaire`).
- **Périmètre** : idéalement l’historique complet (hors reclamations annulés ou doublons) ; a minima toutes les affaires ouvertes, les affaires référencées par `core.prestations_travaux.csv` et une fenêtre historique (24 à 36 mois recommandée).
- **Fraîcheur** : jusqu’à horaire pour l’astreinte (ré-exporter `patrimoine` et `baux` en parallèle).

> [!TIP]
> **Repère DSI : gardez le message brut, CARL s’occupe de la qualification** — Seules **`id_reclamation`** et **`date_heure_creation`** sont strictement obligatoires. Vous n’avez pas besoin de recoder vos motifs de GRC dans une nomenclature complexe : exportez le texte brut dans `message_initial` (en concaténant objet + description si votre ERP les sépare) et le modèle local **[CARL](/core-models-hlm/carl/)** qualifiera automatiquement chaque affaire en 33 ms sur votre serveur.

## Exemple CSV

```csv title="core.reclamations.csv (extrait illustratif)"
id_reclamation,date_heure_creation,date_heure_cloture,canal_entree,service_en_charge_hierarchie,message_initial,id_client_declarant,id_bail,id_lot,numero_etage,entree,batiment,residence
REC-2026-0142,2026-11-29T09:15:00,,portail_locataire,direction_relation_client > agence_dijon,"Fuite sous évier cuisine
Bonjour, le siphon sous l'évier goutte depuis hier soir.",CLI-0084,BAIL-0118,LOT-0042,,,,
REC-2026-0143,2026-11-30T18:40:00,2026-12-01T11:20:00,telephone,direction_patrimoine > astreinte,"Panne d'éclairage dans la cage d'escalier au 2e étage.",CLI-0084,BAIL-0118,,2,A,Les Lilas - Bâtiment A,Résidence Les Lilas
```

## Cycle de vie des horodatages

1. `date_heure_creation` — instant local observé, au plus tard `meta.extractions["core.reclamations.csv"]`
2. `date_heure_cloture` — vide tant que l’affaire est ouverte ; sinon entre la création et l’extraction

Un recul apparent jusqu’à 60 minutes est toléré au passage à l’heure d’hiver.

## Colonnes (13)

| Champ                          | Type       |  Exigence  | Définition                                                                                                                          |
| ------------------------------ | ---------- | :--------: | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id_reclamation`               | `TEXT`     | **Requis** | **PK** : identifiant unique et stable de l’affaire dans le SI.                                                                      |
| `date_heure_creation`          | `DATETIME` | **Requis** | Instant ISO local de création (`YYYY-MM-DDTHH:MM:SS` ; repli `YYYY-MM-DD`).                                                         |
| `date_heure_cloture`           | `DATETIME` | Optionnel  | Instant ISO local de clôture (`null` = affaire ouverte).                                                                            |
| `canal_entree`                 | `TEXT`     | Optionnel  | **Référentiel ouvert bailleur** : canal d’entrée de l’affaire (téléphone, portail, email, agence…).                                 |
| `service_en_charge_hierarchie` | `TEXT`     | Optionnel  | Chemin hiérarchique du service en charge séparé par `>`.                                                                            |
| `message_initial`              | `TEXT`     | Optionnel  | Message initial intégral (si l’ERP sépare `objet` et `description`, concaténer `objet` + `\n` + `description` ; `WARNING` si vide). |
| `id_client_declarant`          | `TEXT`     | Optionnel  | Clé de corrélation de la personne déclarante en priorité (y compris en parties communes).                                           |
| `id_bail`                      | `TEXT`     | Optionnel  | Clé vers [`core.baux.csv`](/core-data-hlm/tables/baux/) : bail du déclarant en priorité (ou bail concerné).                         |
| `id_lot`                       | `TEXT`     | Optionnel  | Lieu de l’incident : clé vers [`core.patrimoine.csv`](/core-data-hlm/tables/patrimoine/) (`null` si parties communes ou hors lot).  |
| `numero_etage`                 | `INTEGER`  | Optionnel  | Niveau concerné (`0` = RDC, `-1` = sous-sol, `1` = 1er étage…), utile sur palier commun.                                            |
| `entree`                       | `TEXT`     | Optionnel  | Cage d’escalier ou hall local au bâtiment (requiert `batiment`).                                                                    |
| `batiment`                     | `TEXT`     | Optionnel  | Bâtiment ou immeuble (parties communes si `id_lot` est `null`).                                                                     |
| `residence`                    | `TEXT`     | Optionnel  | Résidence ou ensemble immobilier (parties communes si `id_lot` est `null`).                                                         |

## Règles métier

- **Lieu vs déclarant** : les clés spatiales (`id_lot`, `numero_etage`, `entree`, `batiment`, `residence`) décrivent **où** se situe l’incident ; `id_client_declarant` et `id_bail` désignent **en priorité le déclarant**. `id_lot != baux.id_lot_principal` et `id_client_declarant != baux.id_client` sont donc valides (voisin, parties communes, annexe).
- **Ancrage minimal** : au moins une clé spatiale ou personne (`id_lot`, `batiment`, `residence`, `id_bail`, `id_client_declarant`) **DEVRAIT** être renseignée (`WARNING` sinon), et `entree` requiert `batiment` (`WARNING` sinon).
- **Clôtures et exclusions** : exclure les reclamations annulés ou doublons dès l’extraction. Comme `date_heure_cloture IS NULL` définit les affaires ouvertes, renseigner obligatoirement `date_heure_cloture` sur toute affaire close dans l’ERP (repli sur la date de dernière modification si l’instant de clôture manque).
