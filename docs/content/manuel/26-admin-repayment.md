---
title: 'Paramétrer les impayés'
description: 'Configurer repayment.json, les messages RCS/courriel et les modèles Word (plan d’apurement, protocole, diagnostic) du module Impayés.'
sidebar:
  order: 26
  label: 'Admin · Impayés'
---

`repayment.json` règle le module « Impayés ». On le colle dans `Administration → Impayés → Configuration`. Les textes affichés sont en français ; les clés sont en anglais.

Le prompt système de l’agent se dépose séparément dans `Prompt système` (`repayment/AGENTS.md`, voir [Analyser un dossier d’impayés](/core-intelligence-hlm/prompts/analyser-un-dossier-impayes/)). Les quatre modèles Word se déposent dans `Documents` (plan d’apurement, protocole de cohésion sociale, diagnostic social et financier, courrier standard). Les messages RCS et courriel se collent dans `Messages`, avec un bouton `Vérifier` sous chaque zone avant d’enregistrer.

## Exemple minimal de `repayment.json`

```json title="repayment.json (minimal)"
{
  "phases": ["Non traités", "Clients partis"],
  "actions": {
    "dossier": ["Analyser le dossier"],
    "lot": ["Envoyer un RCS de relance"]
  },
  "tags": ["Décès"],
  "senderEmail": "loyer@bailleur.fr",
  "schedule": {
    "defaultInstallments": 6,
    "allowedDays": [1, 5, 9],
    "maxEffortPercent": 35,
    "minDailyRemainderEuros": 15,
    "confirmAfterInstallments": {
      "12": "Un échéancier de plus de 12 mensualités doit être confirmé."
    }
  }
}
```

L’exemple complet livré avec PIERRE est disponible dans [`repayment.json`](/core-intelligence-hlm/parametrages/repayment.json).

## Référence des clés

| Clé           | Obligatoire | Contenu                          | Effet                                                                                                                              |
| ------------- | ----------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `phases`      | Oui (≥ 2)   | Libellés dans l’ordre de la pile | Une rubrique par libellé. La **première** reçoit les dossiers sans phase ; la **dernière** reçoit les locataires absents des lots. |
| `actions`     | Oui         | `{ dossier, lot? }`              | `dossier` : menus « Consigner une action » et tâches. `lot` : actions proposées dans Contacter par lots.                           |
| `tags`        | Oui         | Liste d’étiquettes               | Menu « Changer les tags ».                                                                                                         |
| `senderEmail` | Non         | Adresse du domaine d’envoi       | Expéditeur des e-mails du module (absente = envoi d’e-mail refusé).                                                                |
| `schedule`    | Oui         | Règles d’échéancier              | Paramètres par défaut du prochain plan d’apurement.                                                                                |

### Clés de `schedule`

| Clé                        | Effet                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `defaultInstallments`      | Nombre d’échéances proposé à l’ouverture (entier de 1 à 36).                            |
| `allowedDays`              | Jours du mois autorisés (entiers uniques de 1 à 31, au moins un).                       |
| `maxEffortPercent`         | Taux d’effort plafond (`35` = 35 %).                                                    |
| `minDailyRemainderEuros`   | Reste-à-vivre plancher en euros par jour et par unité de consommation.                  |
| `confirmAfterInstallments` | Objet `{ "<nb>": "<phrase>" }` de confirmation au-delà d’un certain nombre d’échéances. |

Une clé inconnue, un libellé vide, un doublon ou la phase réservée `À reclasser` sont refusés à l’enregistrement.

## Messages RCS et courriels

- **RCS (JSON)** : `group`, `action`, `label`, `body`, `choices`, et `sms_fallback` s’il diffère du corps.
- **Courriel (Markdown avec frontmatter)** : `group`, `action`, `to` (`locataire` ou `caf`), `label`, `subject` (`to: caf` exige `email`).
- Le couple `group` + `label` est unique. `Vérifier` signale les champs manquants ; `Tester` envoie un RCS de test, un courriel vers l’administrateur connecté, ou ouvre le client mail pour la CAF.

## Effet d’un renommage

Le texte des phases, actions et tags est copié tel quel dans l’historique : renommer crée une valeur nouvelle sans réécrire le passé. Les dossiers qui portaient une phase supprimée ou renommée apparaissent dans `À reclasser` jusqu’à ce qu’un gestionnaire les range dans une phase active.

## Documents Word et balises

Le plan d’apurement, le protocole de cohésion sociale et le diagnostic social et financier s’exportent en Word et en PDF. PIERRE remplit le modèle `.docx` puis recalcule la mise en page PDF : évitez macros, SmartArt, objets incorporés, zones de texte portant une balise et champs Word autres que `PAGE` et `NUMPAGES`.

Le modèle doit utiliser **une seule police incorporée en quatre graisses** (romain, gras, italique, gras italique), peser au plus 5 Mo et ne contenir que des balises connues. Les balises s’écrivent `{{NOM}}` (et `{{#NOM}} ... {{/NOM}}` pour une boucle ; dans un tableau, ouverture dans la première cellule et fermeture dans la dernière). `DATE` et `EMAIL` sont renseignés automatiquement à l’export.

<details>
<summary>Consulter le catalogue complet des balises Word</summary>

| Balise                                                                                                                                                          | Définition                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ID_CLIENT`, `ID_LOCATAIRE`, `ID_LOT`                                                                                                                           | Identifiants client, locataire et logement.                                                                                                                                                                                                                                                               |
| `ADRESSE`, `CODE_POSTAL`, `VILLE`                                                                                                                               | Adresse du logement.                                                                                                                                                                                                                                                                                      |
| `{{#TITULAIRES}}`                                                                                                                                               | Titulaires actuels du bail (`PRENOM`, `NOM`, `CAF`).                                                                                                                                                                                                                                                      |
| `{{#ADULTES}}`                                                                                                                                                  | Adultes du foyer (`PRENOM`, `NOM`, `DATE_NAISSANCE`, `STATUT_PRO`, `EMPLOYEUR`, `CAF`, `TITULAIRE`, `OCCUPANT`, `SITUATION_BAIL`, `MODE_RESIDENCE`, `ADRESSE_CORRESPONDANCE`, `CODE_POSTAL_CORRESPONDANCE`, `VILLE_CORRESPONDANCE`, `DATE_RECEPTION_PREAVIS`, `DATE_EFFET_CONGE`, `DATE_FIN_SOLIDARITE`). |
| `CONGE`                                                                                                                                                         | Date d’effet du congé du premier titulaire, ou `Non déposé`.                                                                                                                                                                                                                                              |
| `{{#ENFANTS}}`                                                                                                                                                  | Enfants du foyer (`PRENOM`, `NOM`, `DATE_NAISSANCE`, `A_CHARGE`, `MODE_RESIDENCE`).                                                                                                                                                                                                                       |
| `DEBUT_BAIL`, `CONTENTIEUX_ANTERIEUR`                                                                                                                           | Prise d’effet du bail ; `Oui` ou `Non` pour un contentieux antérieur.                                                                                                                                                                                                                                     |
| `GARANT`, `GARANT_NOM`, `GARANT_COORDONNEES`                                                                                                                    | Présence, nom et coordonnées du garant.                                                                                                                                                                                                                                                                   |
| `RETRAIT_DETTES`, `RETRAIT_DETTES_MONTANT`, `RETRAIT_DETTES_REGULARISATION`                                                                                     | Effacement de dettes sur le contrat précédent.                                                                                                                                                                                                                                                            |
| `ANCIENNE_DETTE`, `SOLDE_COMPTE`, `DETTE`, `DATE_ARRETE_COMPTE`                                                                                                 | Dette antérieure, solde signé, dette positive et date d’arrêté.                                                                                                                                                                                                                                           |
| `STATUT_CONTESTATION`, `MONTANT_CONTESTE`, `{{#MOTIFS_CONTESTATION}}`                                                                                           | Contestation de la dette (`LABEL`).                                                                                                                                                                                                                                                                       |
| `PREMIER_IMPAYE`, `{{#MOTIFS_IMPAYE}}`                                                                                                                          | Date du premier impayé et motifs (`LABEL`).                                                                                                                                                                                                                                                               |
| `BANQUE_DE_FRANCE`, `DATE_FIN_MORATOIRE`                                                                                                                        | Situation Banque de France et fin du moratoire.                                                                                                                                                                                                                                                           |
| `{{#RESSOURCES}}`, `TOTAL_RESSOURCES`                                                                                                                           | Ressources mensuelles (`TYPE`, `PERSONNE`, `MONTANT`, `PREUVE`, `DATE_PREUVE`, `DATE_DEBUT`, `DATE_FIN`).                                                                                                                                                                                                 |
| `{{#RESSOURCES_PONCTUELLES}}`, `TOTAL_RESSOURCES_PONCTUELLES`                                                                                                   | Ressources ponctuelles (`TYPE`, `PERSONNE`, `MOIS`, `MONTANT`, `PREUVE`, `DATE_PREUVE`).                                                                                                                                                                                                                  |
| `{{#CHARGES}}`, `TOTAL_CHARGES`                                                                                                                                 | Charges mensuelles (`TYPE`, `PERSONNE`, `MONTANT`, `PREUVE`, `DATE_PREUVE`, `DATE_DEBUT`, `DATE_FIN`).                                                                                                                                                                                                    |
| `{{#CHARGES_PONCTUELLES}}`, `TOTAL_CHARGES_PONCTUELLES`                                                                                                         | Charges ponctuelles (`TYPE`, `PERSONNE`, `MOIS`, `MONTANT`, `PREUVE`, `DATE_PREUVE`).                                                                                                                                                                                                                     |
| `CONSENTEMENT_DSF`, `{{#VULNERABILITES}}`, `{{#RISQUES_EXPULSION}}`, `{{#AIDES}}`                                                                               | Consentement au diagnostic, vulnérabilités, risques et aides (`LABEL`).                                                                                                                                                                                                                                   |
| `TRAVAILLEUR_SOCIAL_IDENTIFIE`, `TRAVAILLEUR_SOCIAL`, `TRAVAILLEUR_SOCIAL_ORGANISME`, `TRAVAILLEUR_SOCIAL_COORDONNEES`, `TRAVAILLEUR_SOCIAL_PREMIERE_RENCONTRE` | Suivi social.                                                                                                                                                                                                                                                                                             |
| `POSITION_MENAGE`, `OBSERVATIONS_BAILLEUR`, `ORIENTATION_LOGEMENT`                                                                                              | Appréciations et orientation.                                                                                                                                                                                                                                                                             |
| `STADE`, `{{#CHRONOLOGIE}}`                                                                                                                                     | Phase actuelle et événements (`TYPE`, `EVENEMENT`, `DATE`, `COMMENTAIRE`).                                                                                                                                                                                                                                |
| `ECHEANCIER_PROPOSE`, `ECHEANCIER_INCLURE_ANCIENNE_DETTE`, `ECHEANCIER_TRAITEMENT_CONTESTATION`                                                                 | Paramètres de l’échéancier.                                                                                                                                                                                                                                                                               |
| `MONTANT_A_APURER`, `TOTAL_PLAN`, `ECART_ECHEANCIER`                                                                                                            | Synthèse financière du plan.                                                                                                                                                                                                                                                                              |
| `{{#ECHEANCES}}`                                                                                                                                                | Mensualités (`NUMERO`, `ECHEANCE`, `MONTANT`, `RESSOURCES`, `CHARGES`, `UC`, `TAUX_EFFORT_LOYER_NET`, `RAV_LOYER_NET`, `TAUX_EFFORT_GLOBAL`, `RAV_GLOBAL`).                                                                                                                                               |
| `SOUTENABILITE_ECHEANCIER`, `MOTIF_NON_SOUTENABILITE`                                                                                                           | Soutenabilité et motif éventuel.                                                                                                                                                                                                                                                                          |

</details>

Les dates sont formatées `JJ/MM/AAAA`, les mois `MM/AAAA`, les montants sur deux décimales et les taux d’effort en pourcentage.

### Incorporer la police dans Microsoft Word

#### Windows

1. Ouvrez `Fichier → Options → Enregistrement`. 2. Cochez `Incorporer les polices dans le
fichier`. 3. Décochez `Incorporer uniquement les caractères utilisés dans le document` et `Ne
pas incorporer les polices système courantes`. 4. Enregistrez en `.docx`, fermez puis rouvrez
   pour vérifier avant de déposer dans PIERRE.

#### macOS (Microsoft 365)

1. Ouvrez `Word → Préférences → Enregistrement`. 2. Sous `Incorporation des polices`, cochez
   `Incorporer les polices dans le fichier` (et incorporez tous les caractères si l’option est
   proposée). 3. Enregistrez en `.docx`, fermez puis rouvrez pour vérifier avant de déposer dans
   PIERRE.

La police doit autoriser l’incorporation éditable (c’est le cas de Times New Roman livrée avec Windows et Microsoft 365 — voir la documentation Microsoft : [Benefits of embedding custom fonts](https://support.microsoft.com/en-us/office/fonts/benefits-of-embedding-custom-fonts) et [Font redistribution FAQ](https://learn.microsoft.com/en-us/typography/fonts/font-faq)).
