---
name: activite
description: Publie une note ou planifie une tâche dans la frise du dossier courant depuis une session @Pierre autorisée.
---

# Agir dans la frise du dossier courant

Utilise la commande `activite` via `bash` :

- Publier une note courte : `activite note "Texte de la note"`
- Publier une note multiligne via stdin :
  ```sh
  activite note <<'EOF'
  @login Voici les éléments constatés sur le dossier.
  EOF
  ```
- Planifier une tâche (uniquement si une suite concrète s'impose et strictement dans la liste d'actions autorisées fournie) :
  `activite tache --action "<verbe>" --echeance YYYY-MM-DD [--assigne @login[,@login2]] [--note "<texte>"|-]`

## Règles

- Le dossier, le module et l'auteur (`@agent`) sont imposés par le serveur.
- Une seule note et au plus 5 tâches sont autorisées par intervention.
- `--action` doit reprendre mot pour mot un libellé de la liste d'actions autorisées ; si le serveur renvoie une erreur avec la liste exacte, corrige et réessaie.
- Si `--assigne` est omis, le serveur assigne automatiquement le collaborateur qui t'a sollicité.
- Si `activite` échoue, ne jamais inventer de confirmation : signale l'échec.
