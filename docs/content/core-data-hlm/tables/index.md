---
title: 'Tables ERP'
description: 'Panorama des 6 fichiers CSV à extraire de votre ERP HLM (2 tables socles requises et 4 modules optionnels), cadences recommandées et ordre d’implémentation.'
audience: technique
sidebar:
  order: 6
  label: 'Vue des 6 tables'
  group:
    label: 'Tables ERP'
    icon: 'ph:table'
---

Core Data HLM repose sur **6 fichiers CSV à extraire de votre ERP** — les 2 autres fichiers normatifs (`core.communes.csv` et `core.meta.json`) étant générés automatiquement par [`otto build`](/core-data-hlm/otto/).

## Les 2 tables socles (requises dès le Jour 1)

- **[core.patrimoine.csv](/core-data-hlm/tables/patrimoine/)** — 1 ligne = 1 lot physique (`id_lot`). 23 colonnes dont **4 obligatoires** : topologie, géographie INSEE, organigramme, RPLS, vacance et loyer cible.
- **[core.baux.csv](/core-data-hlm/tables/baux/)** — 1 ligne = 1 contrat locatif (`id_bail`). 22 colonnes dont **5 obligatoires** : lot principal, annexes, jalons entrée/sortie, OSDT, assurance habitation et contacts.

## Les 4 modules métier (optionnels, activables un à un)

- **[core.ecritures_locataires.csv](/core-data-hlm/tables/ecritures-locataires/)** — Comptes locataires classe 4 (`id_ecriture`, 9 colonnes dont **4 obligatoires**) : reconstitution exacte du solde exigible, du solde comptable et détection des coupures d’APL.
- **[core.reclamations.csv](/core-data-hlm/tables/reclamations/)** — Affaires relation client (`id_reclamation`, 13 colonnes dont **2 obligatoires**) : message brut qualifié automatiquement par [CARL](/core-models-hlm/carl/), lieu et parties communes.
- **[core.candidatures.csv](/core-data-hlm/tables/candidatures/)** — Parcours d’attribution (`id_candidature`, 20 colonnes dont **3 obligatoires**) : réservataires en gestion en flux, visites, motifs de refus et décisions CALEOL.
- **[core.prestations_travaux.csv](/core-data-hlm/tables/prestations-travaux/)** — Prestations unitaires de commandes travaux, diagnostics et fournitures (`id_prestation`, regroupées par `id_commande`, 27 colonnes dont **3 obligatoires**) : qualification par [CARL](/core-models-hlm/carl/), quantités, imputation comptable, TVA, engagé, facturé et solde.

> [!TIP]
> **Besoin d’un pas-à-pas concret pour sortir vos 2 premiers fichiers ?** — Suivez le guide [Premier export ERP en 1 heure](/core-data-hlm/premier-export/) avant de plonger dans le détail colonne par colonne.
