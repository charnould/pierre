---
name: activite
description: Publie une note ou planifie une tâche dans la frise d'un dossier depuis une session PIERRE autorisée.
---

# Agir dans la frise d'un dossier

Utilise la commande `activite` via `bash` :

- Publier une note courte (dossier courant en mode ancré) :
  `activite note "Texte de la note"`
- Publier une note ciblée (mode ouvert, hors dossier ancré) :
  `activite note --module <module> --dossier <ref> "Texte de la note"`
- Publier une note multiligne via stdin :
  ```sh
  activite note [--module <module> --dossier <ref>] <<'EOF'
  @login Voici les éléments constatés sur le dossier.
  EOF
  ```
- Planifier une tâche (uniquement si une suite concrète s'impose et strictement dans la liste d'actions autorisées du module) :
  `activite tache [--module <module> --dossier <ref>] --action "<verbe>" --echeance YYYY-MM-DD [--assigne @login[,@login2]] [--note "<texte>"|-]`

## Règles

- `--module` et `--dossier` doivent être fournis ensemble (en mode ouvert) ou omis ensemble (en mode ancré sur le dossier courant, où le serveur impose le module et le dossier).
- L'auteur (`@agent`) et la provenance sont toujours imposés par le serveur.
- Quotas par tour : mode ancré (`@agent`) = 1 note / 5 tâches ; mode ouvert = 5 notes / 10 tâches.
- `--action` doit reprendre mot pour mot un libellé de la liste d'actions autorisées du module ; si le serveur renvoie une erreur avec la liste exacte, corrige et réessaie.
- Si `--assigne` est omis, le serveur assigne automatiquement le collaborateur qui t'a sollicité (`@agent` ne peut jamais être assigné).
- Si `activite` échoue, ne jamais inventer de confirmation : signale l'échec.
