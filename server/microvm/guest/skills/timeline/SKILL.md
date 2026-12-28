---
name: timeline
description: Lit la synthèse complète et la chronologie causale d'un bail, d'une réclamation ou d'un lot (alertes factuelles, état présent, objets en cours, activités PIERRE, faits Core Data HLM et, si autorisé, finances).
---

# Lire la chronologie d'un dossier

Utilise la commande `timeline` via `bash` :

- Bail (sans données financières) : `timeline bail <id_bail>`
- Bail (avec finances, si droit Impayés) : `timeline bail <id_bail> --comptes`
- Réclamation (privative ou parties communes) : `timeline reclamation <id_reclamation>`
- Lot (patrimoine, occupant, candidatures, travaux) : `timeline lot <id_lot>`
- Fenêtre sur `evenements[]` uniquement : ajouter `--depuis YYYY-MM-DD`

## Structure en 3 couches

1. **Radar** : `a_la_date`, `cible`, `donnees_erp_au`, `tables_absentes`, `couverture` (si tronqué ou filtré), `alertes` (100 % factuelles).
2. **État présent** : `lot`, `bail` (`statut`, `finances`, `suivi`), `autres_baux`, `en_cours` (`echeances`, `communications`, `reclamations`, `commandes_travaux`, `taches`, `candidatures`). Les dates prévues (`*_prevu_le`, échéances futures) vivent uniquement dans `en_cours.echeances`, jamais dans `evenements`.
3. **Chronologie** : `evenements` (faits constatés uniquement, triés par date croissante, avec `fil` pour les échanges multi-messages).

- Les finances ne sont présentes que si `--comptes` est passé et que l'utilisateur dispose du module Impayés (`finances: null` = 0 écriture datée, distinct de `0`).
- Si `timeline` échoue (404 cible inconnue, accès non autorisé ou serveur injoignable), ne jamais inventer de chronologie : signaler l'erreur.
