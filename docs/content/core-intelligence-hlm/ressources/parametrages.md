---
title: 'Paramétrages de PIERRE'
description: 'Reprendre les fichiers de démarrage de chaque module et connaître la référence exacte de leurs clés et des champs des modèles de courriers.'
audience: technique
sidebar:
  order: 2
  label: 'Paramétrages de PIERRE'
---

Pour éviter à chaque organisme de configurer son instance depuis zéro, un jeu complet de fichiers de démarrage est publié dans le [dossier `parametrages` sur GitHub](https://github.com/charnould/pierre/tree/master/docs/public/core-intelligence-hlm/parametrages).

Cette page est la référence technique de ces fichiers. Les décisions métier qu’ils portent — phases de recouvrement, seuils de soutenabilité, ton des messages — se prennent dans les écrans d’administration et sont expliquées dans [Fixer les règles d’apurement](/utiliser/administrer/impayes/) et [Régler les assistants](/utiliser/administrer/agents/).

## Arborescence des fichiers publiés

- parametrages/
  - **synthese.md** (consignes facultatives du module « Dossiers »)
  - **reclamations.json** (paramétrage du module « Réclamations »)
  - **impayes.json** (paramétrage du module « Impayés »)
  - **relocation.json** (paramétrage du module « Relocation »)
  - logo.png (logo PNG transparent bord à bord pour les courriels transactionnels)
  - email.html (gabarit HTML de courriel transactionnel)
  - Agents conversationnels/
    - Agent public.json
    - Agent public.md
    - Agent public.svg
    - Agent interne spécialisé.json
    - Agent interne spécialisé.md

## Rôle de chaque fichier et où le charger

| Fichier                     | Où le charger                              | Ce qu’il règle                                                           |
| --------------------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| `synthese.md`               | `Administration → Dossiers`                | Consignes métier facultatives, ajoutées à la méthode intégrée            |
| `reclamations.json`         | `Administration → Réclamations`            | Paniers, règles de filtrage, adresse d’expédition et application externe |
| `impayes.json`              | `Administration → Impayés`                 | Phases de recouvrement, gestes, étiquettes et seuils d’échéancier        |
| `relocation.json`           | `Administration → Relocation`              | Colonnes de dates pilotées et règles de suivi de remise en location      |
| `email.html` et `logo.png`  | `Administration → Prestataires → Email`    | Habillage visuel des courriels envoyés aux locataires                    |
| `Agents conversationnels/*` | `Administration → Agents conversationnels` | Profil, prompt système et icône d’un assistant public ou interne         |

> [!TIP]
> **Tout se pilote depuis l’application.** Aucun de ces fichiers n’a besoin d’être déposé en SSH sur le serveur : chaque écran d’administration permet de les coller, de les valider et de les appliquer instantanément à tous les postes connectés.

## Référence de `impayes.json`

```json title="impayes.json (minimal)"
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

L’exemple complet livré avec PIERRE est disponible dans [`impayes.json`](/core-intelligence-hlm/parametrages/impayes.json).

| Clé           | Obligatoire | Contenu                          | Effet                                                                                                                             |
| ------------- | ----------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `phases`      | Oui (≥ 2)   | Libellés dans l’ordre de la pile | Une rubrique par libellé. La **première** reçoit les dossiers sans phase ; la **dernière** reçoit les locataires absents des lots |
| `actions`     | Oui         | `{ dossier, lot? }`              | `dossier` alimente « Consigner une action » et les tâches ; `lot` les actions de Campagnes                                        |
| `tags`        | Oui         | Liste d’étiquettes               | Menu « Changer les tags »                                                                                                         |
| `senderEmail` | Non         | Adresse du domaine d’envoi       | Expéditeur des courriels du module ; absente, l’envoi est refusé                                                                  |
| `schedule`    | Oui         | Règles d’échéancier              | Paramètres par défaut du prochain plan d’apurement                                                                                |

### Clés de `schedule`

| Clé                        | Effet                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| `defaultInstallments`      | Nombre d’échéances proposé à l’ouverture (entier de 1 à 36)                    |
| `allowedDays`              | Jours du mois autorisés (entiers uniques de 1 à 31, au moins un)               |
| `maxEffortPercent`         | Taux d’effort plafond (`35` = 35 %)                                            |
| `minDailyRemainderEuros`   | Reste-à-vivre plancher en euros par jour et par unité de consommation          |
| `confirmAfterInstallments` | Objet `{ "<nb>": "<phrase>" }` de confirmation au-delà d’un nombre d’échéances |

Une clé inconnue, un libellé vide, un doublon ou l’usage du libellé réservé `À reclasser` sont refusés à l’enregistrement. Le libellé des phases, gestes et étiquettes est recopié tel quel dans l’historique : renommer crée une valeur nouvelle sans réécrire le passé, et les dossiers concernés basculent dans `À reclasser`.

## Messages du module Impayés

- **Messagerie enrichie (JSON)** : `group`, `action`, `label`, `body`, `choices`, et `sms_fallback` s’il diffère du corps.
- **Courriel (Markdown avec frontmatter)** : `group`, `action`, `to` (`locataire` ou `caf`), `label`, `subject` — `to: caf` exige `email`.

Le couple `group` + `label` est unique. `Vérifier` signale les champs manquants ; `Tester` envoie un message réel, un courriel à l’administrateur connecté, ou ouvre le client de messagerie pour un partenaire.

## Modèles de courriers et catalogue des balises

Le plan d’apurement, le protocole de cohésion sociale et le diagnostic social et financier s’exportent en Word et en PDF. PIERRE remplit le modèle `.docx` puis recalcule la mise en page PDF : évitez macros, SmartArt, objets incorporés, zones de texte portant une balise et champs Word autres que `PAGE` et `NUMPAGES`.

Le modèle doit utiliser **une seule police incorporée en quatre graisses** (romain, gras, italique, gras italique), peser au plus 5 Mo et ne contenir que des balises connues. Les balises s’écrivent `{{NOM}}`, et `{{#NOM}} … {{/NOM}}` pour une boucle — dans un tableau, ouverture dans la première cellule et fermeture dans la dernière. `DATE` et `EMAIL` sont renseignés automatiquement à l’export. Les dates sont formatées `JJ/MM/AAAA`, les mois `MM/AAAA`, les montants sur deux décimales et les taux d’effort en pourcentage.

<details>
<summary>Consulter le catalogue complet des balises</summary>

| Balise                                                                                                                                                          | Définition                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ID_CLIENT`, `ID_LOCATAIRE`, `ID_LOT`                                                                                                                           | Identifiants client, locataire et logement                                                                                                                                                                                                                                                               |
| `ADRESSE`, `CODE_POSTAL`, `VILLE`                                                                                                                               | Adresse du logement                                                                                                                                                                                                                                                                                      |
| `{{#TITULAIRES}}`                                                                                                                                               | Titulaires actuels du bail (`PRENOM`, `NOM`, `CAF`)                                                                                                                                                                                                                                                      |
| `{{#ADULTES}}`                                                                                                                                                  | Adultes du foyer (`PRENOM`, `NOM`, `DATE_NAISSANCE`, `STATUT_PRO`, `EMPLOYEUR`, `CAF`, `TITULAIRE`, `OCCUPANT`, `SITUATION_BAIL`, `MODE_RESIDENCE`, `ADRESSE_CORRESPONDANCE`, `CODE_POSTAL_CORRESPONDANCE`, `VILLE_CORRESPONDANCE`, `DATE_RECEPTION_PREAVIS`, `DATE_EFFET_CONGE`, `DATE_FIN_SOLIDARITE`) |
| `CONGE`                                                                                                                                                         | Date d’effet du congé du premier titulaire, ou `Non déposé`                                                                                                                                                                                                                                              |
| `{{#ENFANTS}}`                                                                                                                                                  | Enfants du foyer (`PRENOM`, `NOM`, `DATE_NAISSANCE`, `A_CHARGE`, `MODE_RESIDENCE`)                                                                                                                                                                                                                       |
| `DEBUT_BAIL`, `CONTENTIEUX_ANTERIEUR`                                                                                                                           | Prise d’effet du bail ; `Oui` ou `Non` pour un contentieux antérieur                                                                                                                                                                                                                                     |
| `GARANT`, `GARANT_NOM`, `GARANT_COORDONNEES`                                                                                                                    | Présence, nom et coordonnées du garant                                                                                                                                                                                                                                                                   |
| `RETRAIT_DETTES`, `RETRAIT_DETTES_MONTANT`, `RETRAIT_DETTES_REGULARISATION`                                                                                     | Effacement de dettes sur le contrat précédent                                                                                                                                                                                                                                                            |
| `ANCIENNE_DETTE`, `SOLDE_COMPTE`, `DETTE`, `DATE_ARRETE_COMPTE`                                                                                                 | Dette antérieure, solde signé, dette positive et date d’arrêté                                                                                                                                                                                                                                           |
| `STATUT_CONTESTATION`, `MONTANT_CONTESTE`, `{{#MOTIFS_CONTESTATION}}`                                                                                           | Contestation de la dette (`LABEL`)                                                                                                                                                                                                                                                                       |
| `PREMIER_IMPAYE`, `{{#MOTIFS_IMPAYE}}`                                                                                                                          | Date du premier impayé et motifs (`LABEL`)                                                                                                                                                                                                                                                               |
| `BANQUE_DE_FRANCE`, `DATE_FIN_MORATOIRE`                                                                                                                        | Situation Banque de France et fin du moratoire                                                                                                                                                                                                                                                           |
| `{{#RESSOURCES}}`, `TOTAL_RESSOURCES`                                                                                                                           | Ressources mensuelles (`TYPE`, `PERSONNE`, `MONTANT`, `PREUVE`, `DATE_PREUVE`, `DATE_DEBUT`, `DATE_FIN`)                                                                                                                                                                                                 |
| `{{#RESSOURCES_PONCTUELLES}}`, `TOTAL_RESSOURCES_PONCTUELLES`                                                                                                   | Ressources ponctuelles (`TYPE`, `PERSONNE`, `MOIS`, `MONTANT`, `PREUVE`, `DATE_PREUVE`)                                                                                                                                                                                                                  |
| `{{#CHARGES}}`, `TOTAL_CHARGES`                                                                                                                                 | Charges mensuelles (`TYPE`, `PERSONNE`, `MONTANT`, `PREUVE`, `DATE_PREUVE`, `DATE_DEBUT`, `DATE_FIN`)                                                                                                                                                                                                    |
| `{{#CHARGES_PONCTUELLES}}`, `TOTAL_CHARGES_PONCTUELLES`                                                                                                         | Charges ponctuelles (`TYPE`, `PERSONNE`, `MOIS`, `MONTANT`, `PREUVE`, `DATE_PREUVE`)                                                                                                                                                                                                                     |
| `CONSENTEMENT_DSF`, `{{#VULNERABILITES}}`, `{{#RISQUES_EXPULSION}}`, `{{#AIDES}}`                                                                               | Consentement au diagnostic, vulnérabilités, risques et aides (`LABEL`)                                                                                                                                                                                                                                   |
| `TRAVAILLEUR_SOCIAL_IDENTIFIE`, `TRAVAILLEUR_SOCIAL`, `TRAVAILLEUR_SOCIAL_ORGANISME`, `TRAVAILLEUR_SOCIAL_COORDONNEES`, `TRAVAILLEUR_SOCIAL_PREMIERE_RENCONTRE` | Suivi social                                                                                                                                                                                                                                                                                             |
| `POSITION_MENAGE`, `OBSERVATIONS_BAILLEUR`, `ORIENTATION_LOGEMENT`                                                                                              | Appréciations et orientation                                                                                                                                                                                                                                                                             |
| `STADE`, `{{#CHRONOLOGIE}}`                                                                                                                                     | Phase actuelle et événements (`TYPE`, `EVENEMENT`, `DATE`, `COMMENTAIRE`)                                                                                                                                                                                                                                |
| `ECHEANCIER_PROPOSE`, `ECHEANCIER_INCLURE_ANCIENNE_DETTE`, `ECHEANCIER_TRAITEMENT_CONTESTATION`                                                                 | Paramètres de l’échéancier                                                                                                                                                                                                                                                                               |
| `MONTANT_A_APURER`, `TOTAL_PLAN`, `ECART_ECHEANCIER`                                                                                                            | Synthèse financière du plan                                                                                                                                                                                                                                                                              |
| `{{#ECHEANCES}}`                                                                                                                                                | Mensualités (`NUMERO`, `ECHEANCE`, `MONTANT`, `RESSOURCES`, `CHARGES`, `UC`, `TAUX_EFFORT_LOYER_NET`, `RAV_LOYER_NET`, `TAUX_EFFORT_GLOBAL`, `RAV_GLOBAL`)                                                                                                                                               |
| `SOUTENABILITE_ECHEANCIER`, `MOTIF_NON_SOUTENABILITE`                                                                                                           | Soutenabilité et motif éventuel                                                                                                                                                                                                                                                                          |

</details>

### Incorporer la police dans Microsoft Word

**Sous Windows :**

1. Ouvrez `Fichier → Options → Enregistrement`.
2. Cochez `Incorporer les polices dans le fichier`.
3. Décochez `Incorporer uniquement les caractères utilisés dans le document` et `Ne pas incorporer les polices système courantes`.
4. Enregistrez en `.docx`, fermez puis rouvrez pour vérifier avant de déposer dans PIERRE.

**Sous macOS (Microsoft 365) :**

1. Ouvrez `Word → Préférences → Enregistrement`.
2. Sous `Incorporation des polices`, cochez `Incorporer les polices dans le fichier`, et incorporez tous les caractères si l’option est proposée.
3. Enregistrez en `.docx`, fermez puis rouvrez pour vérifier avant de déposer dans PIERRE.

La police doit autoriser l’incorporation éditable, ce qui est le cas de Times New Roman livrée avec Windows et Microsoft 365 — voir [Benefits of embedding custom fonts](https://support.microsoft.com/en-us/office/fonts/benefits-of-embedding-custom-fonts) et la [foire aux questions sur la redistribution des polices](https://learn.microsoft.com/en-us/typography/fonts/font-faq).
