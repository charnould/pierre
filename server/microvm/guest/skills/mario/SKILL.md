---
name: mario
description: Qualifie un ou plusieurs textes bruts de prestations de bons de commande de travaux HLM avec le modèle MARIO (corps d'état, acte, lieu, espaces, signaux et projection sous_domaines_carl). À charger uniquement pour qualifier des bons bruts ; ne pas charger pour des questions générales ou des bons déjà qualifiés dans /knowledge/db.sqlite.
---

# Qualifier avec MARIO

Utilise la commande `mario` via `bash` pour qualifier un bon de commande de travaux brut avec le classifieur local MARIO :

- Bon court : `mario "Salle bain - Remplacement mitigeur douche"`
- Bon long ou BPU multi-lignes (stdin) :
  ```bash
  mario <<'EOF'
  Plafonds Peinture 2 couches
  Dépose faïence existante
  Remplacement mitigeur évier cuisine
  EOF
  ```
- Lot de bons : `mario --batch fichier.txt` (1 bon par ligne, ou tableau JSON de chaînes pour des bons multi-lignes ; lit stdin si aucun fichier n'est fourni). Écrit 1 ligne NDJSON par bon (`{"texte":...,"output":...}` ou `{"texte":...,"error":...}`).

## Sortie et règles

- Chaque qualification retourne 6 tableaux de chaînes (multi-label) : `corps_etat`, `acte`, `lieu`, `espaces`, `signaux`, `sous_domaines_carl`.
- MARIO est nativement multi-label : un bon TCE active plusieurs corps d'état et espaces ; si le texte est vide ou opaque, `signaux` vaut `["inexploitable"]` et les autres têtes sont vides.
- `lieu` et `sous_domaines_carl` assurent la jointure directe avec les qualifications CARL de `reclamations`.
- Si `mario` échoue (modèle absent ou serveur injoignable), ne jamais inventer une qualification : signaler l'erreur à l'utilisateur.
