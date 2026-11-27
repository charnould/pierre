##### [PIERRE](../index.md) ∕ CORE DATA HLM

# CORE DATA HLM

> [!NOTE]
> v1.0.0-beta2

L’IA HLM ne commence pas avec plus de données, **elle commence avec de meilleures données.** Un système agentique ne peut comprendre, raisonner et agir sur les problématiques quotidiennes des bailleurs sociaux que si les données qui lui sont exposées sont **claires, structurées et prévisibles**.

Les **Core Data HLM** ne sont pas une copie du SI : c’est un langage commun pour les humains et les machines, un **socle minimal, auto-explicatif et extensible**, conçu pour couvrir l’essentiel des processus métier et des cas d’usage agentiques du mouvement HLM.

**Six fichiers. Six clés primaires strictes. Un vocabulaire commun.**

Les Core Data HLM s’injectent dans tout environnement agentique (**PIERRE, Hermes, Pi, Claude Cowork, Codex…**) ou dans un entrepôt SQL classique. Le référentiel est né des travaux menés à l’été 2026 avec [Grand Dijon Habitat](http://granddijonhabitat.fr).

Vous souhaitez contribuer ou partager vos requêtes d’extraction (IKOS, ULIS, ACG, Aravis, Prem’Habitat…) ? [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Six fichiers, six clés primaires

Chaque fichier répond à un rôle unique et porte une clé primaire stricte (`NOT NULL`, unique) :

| Fichier                                         | Entité (`1 ligne =`)                    | Clé primaire     | Rôle                                                           | Version        |
| ----------------------------------------------- | --------------------------------------- | ---------------- | -------------------------------------------------------------- | -------------- |
| [`core.patrimoine.csv`](./03-patrimoine.md)     | 1 lot physique du patrimoine en gestion | `id_lot`         | Patrimoine, champs RPLS, loyer HC/charges, pointeur occupant   | `v1.0.0-beta2` |
| [`core.baux.csv`](./04-baux.md)                 | 1 bail / dossier locataire              | `id_locataire`   | Pivot des baux (passés, actifs, préavis, OSDT, futurs signés)  | `v1.0.0-beta2` |
| [`core.comptes.csv`](./05-comptes.md)           | 1 écriture du compte locataire 411      | `id_ecriture`    | Mouvements financiers signés pour reconstituer les soldes      | `v1.0.0-beta2` |
| [`core.reclamations.csv`](./06-reclamations.md) | 1 affaire relation-client               | `id_reclamation` | Tickets, demandes, délais et trajectoire des dossiers          | `v1.0.0-beta2` |
| [`core.candidatures.csv`](./07-candidatures.md) | 1 candidature / proposition sur un lot  | `id_candidature` | Parcours attribution : propositions, visites, refus, CALEOL    | `v1.0.0-beta2` |
| [`core.travaux.csv`](./08-travaux.md)           | 1 bon de commande de travaux            | `id_travaux`     | Relocation, entretien courant, diagnostics et parties communes | `v1.0.0-beta2` |

### Pourquoi six fichiers ?

Ces fichiers incarnent un compromis : le moins de fichiers pour couvrir le plus de cas d'usage-métiers à l'ère agentique.

- **Simplicité** — patrimoine, occupation, mouvements financiers, relation-client, travaux et candidatures couvrent l’essentiel avec un nombre minimal d’exports.
- **Jointures prévisibles** — le socle normatif partagé sur les six tables permet à tout agent IA d’écrire du SQL stable en toute autonomie et de procéder à des agrégations sans jointure excessive.

Le croisement des six fichiers ouvre un très large champ de cas d’usage. Les possibilités d’enrichissement ou d'extension — colonnes libres ou tables additionnelles — sont détaillées plus bas.

## Chaque fichier contient la vérité complète à l’instant T

Chaque export est **systématiquement complet** — jamais de deltas :

- **Pour la DSI** : exports complets et autosuffisants, avec une même `date_extraction` synchronisée sur les six fichiers.
- **Pour l’agent IA** : chaque nouvel export remplace le précédent, sans fusion d’historiques ni déduplication inter-exports.

## Pourquoi des fichiers plats en français explicite ?

Les SI HLM savent tous produire des exports CSV : c’est le plus petit dénominateur commun pour déployer vite sans dépendre des API éditeurs. Les noms de fichiers et de colonnes utilisent le **vocabulaire métier français explicite** (`surface_en_m2` plutôt que `sm2`) afin que les équipes, les DSI et les agents IA comprennent les données sans dictionnaire caché. Les règles techniques sont détaillées dans les [conventions](./01-conventions.md).

## Extension

Le socle est ouvert à l’extension pour tout agent (**PIERRE, Hermes, Pi, Claude Cowork, Codex…**) :

- **Intra-fichier** — enrichir l’un des six exports avec des colonnes libres explicites, conformes aux [conventions](./01-conventions.md) et sans doublon avec le normatif.
- **Inter-fichiers** — exposer d’autres CSV métier (enquête de satisfaction, contrats d’entretien, suivi anti-nuisibles…) reprenant les clés du [socle normatif](./02-socle.md) pour permettre des jointures automatiques.

## Licence

Un bailleur social peut utiliser PIERRE gratuitement pour son activité. Pour les autres cas d’usage, les conditions sont exposées dans la [licence](https://github.com/charnould/pierre/blob/master/LICENSE.md). Core Data HLM, Core Intelligence HLM, la taxonomie de CARL et la documentation sont sous licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr). Les bibliothèques et ressources tierces restent sous leur licence propre.

Copyright © 2024-aujourd’hui · [Charles-Henri Arnould](mailto:charnould@pierre-ia.org) / BECKREL SAS et les contributeurs.

<div style="display: flex; justify-content: space-between; margin-top:50px"><p>&nbsp;</p><p><a href="./01-conventions.md">Conventions</a> →</p></div>
