---
name: carl
description: Qualifie des messages bruts de réclamations (registre reclamation) ou des libellés unitaires de prestations travaux HLM (registre travaux) avec le modèle CARL v2 (11 clés canoniques). À charger uniquement pour qualifier des textes bruts ; ne pas charger pour des questions générales, des notes internes ou des lignes déjà qualifiées dans /knowledge/db.sqlite.
---

# Qualifier avec CARL

Utilise la commande `carl` via `bash` pour qualifier un texte brut avec le classifieur local CARL v2 :

- Réclamation (registre `reclamation` par défaut) : `carl "Bonjour, mon volet roulant est bloqué"`
- Prestation de travaux (registre `travaux`) : `carl --registre travaux "Dépose et pose revêtement de sol PVC séjour"`
- Texte long ou multiligne (stdin) :
  ```bash
  carl <<'EOF'
  Bonjour,
  mon volet roulant est bloqué depuis mardi.
  EOF
  ```
- Lot de textes : `carl --batch [--registre travaux] fichier.txt` (1 texte par ligne, ou tableau JSON de chaînes pour des textes multilignes ; lit stdin si aucun fichier n'est fourni). Écrit 1 ligne NDJSON par texte (`{"texte":...,"output":...}` ou `{"texte":...,"error":...}`).

## Sortie et règles

- **Registre `reclamation`** (10 clés) : scalaires `domaine`, `motif`, `integrite`, `ton` (`string | null`) + tableaux `metiers`, `ouvrages`, `lieux`, `espaces`, `imputations`, `signaux` (`string[]`).
- **Registre `travaux`** (7 clés) : tableaux `actes`, `metiers`, `ouvrages`, `lieux`, `espaces`, `imputations`, `signaux` (`string[]`).
- Absence = `null` (scalaire) ou `[]` (tableau). `inexploitable` et `hors_perimetre` vivent uniquement dans `signaux`.
- Dans `/knowledge/db.sqlite`, les colonnes tableaux JSON s'interrogent directement via `json_each`.
- Si `carl` échoue (modèle absent ou serveur injoignable), ne jamais inventer une qualification : signaler l'erreur à l'utilisateur.
