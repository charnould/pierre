---
title: 'Paramétrages de PIERRE'
description: 'Fichiers de démarrage prêts à l’emploi pour configurer rapidement les modules Réclamations, Impayés, Relocation et les agents conversationnels dans PIERRE.'
sidebar:
  order: 2
  label: 'Paramétrages de PIERRE'
---

Pour éviter à chaque organisme de configurer son instance depuis zéro, un jeu complet de fichiers de démarrage est publié dans le [dossier `parametrages` sur GitHub](https://github.com/charnould/pierre/tree/master/docs/public/core-intelligence-hlm/parametrages).

## Arborescence des fichiers publiés

- parametrages/
  - **synthese.md** (prompt système complet du module « Obtenir une synthèse »)
  - **tickets.json** (paramétrage du module « Réclamations »)
  - **repayment.json** (paramétrage du module « Impayés »)
  - **relocation.json** (paramétrage du module « Relocation »)
  - logo.png (logo PNG transparent bord à bord pour les emails transactionnels)
  - email.html (gabarit HTML d’email transactionnel)
  - Agents conversationnels/
    - Agent public.json
    - Agent public.md
    - Agent public.svg
    - Agent interne spécialisé.json
    - Agent interne spécialisé.md

## Rôle de chaque fichier et où le charger dans PIERRE

| Fichier                     | Où le charger dans l’application Desktop      | Ce qu’il règle                                                                                                                 |
| --------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `synthese.md`               | `Administration → Synthèses → Prompt système` | Instructions de synthèse 360° (bail, client, logement, bâtiment)                                                               |
| `tickets.json`              | `Administration → Réclamations`               | Paniers, règles de filtrage, adresse `email_from` et option `external_application`                                             |
| `repayment.json`            | `Administration → Impayés`                    | Phases de recouvrement, seuils d’alerte, `senderEmail` ([guide détaillé](/manuel/26-admin-repayment/))                         |
| `relocation.json`           | `Administration → Relocation`                 | Colonnes de dates pilotées et règles de suivi de remise en location                                                            |
| `email.html` + `logo.png`   | `Administration → Prestataires → Email`       | Habillage visuel des courriels envoyés aux locataires                                                                          |
| `Agents conversationnels/*` | `Administration → Agents conversationnels`    | Profil JSON, prompt système Markdown et icône SVG d’un chatbot public ou interne ([guide détaillé](/manuel/23-admin-chatbot/)) |

> [!TIP]
> **Tout se pilote depuis l’interface Desktop** — Vous n’avez jamais besoin de déposer ces fichiers en SSH sur votre serveur : chaque écran d’`Administration` permet de les coller, les valider et les appliquer instantanément à tous les postes connectés ([Application Desktop](/installation/deployer/desktop/)).
