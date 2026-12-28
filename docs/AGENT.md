# Documentation PIERRE (générateur statique pur Bun)

Site statique **100 % pur Bun** (zéro Astro, zéro Nimbus, zéro MDX). Toutes les pages vivent en Markdown standard (`.md`) directement lisible et éditable sur GitHub.

## Structure

La documentation est organisée **par intention de lecteur**, pas par artefact du projet. Les cinq premiers onglets suivent le parcours réel d’un organisme ; le cinquième est un nom et non un verbe, parce qu’il désigne la seule section qui ne sert pas le projet mais le mouvement. Le sixième, **Changelog**, est le journal des versions.

````text
docs/
├── content/
│   ├── comprendre/          1 · Pourquoi PIERRE existe — DG, CA, USH
│   ├── decider/             2 · Le dossier de comité — DG, DAF, DPO, RSSI
│   ├── installer/           3 · Mettre en service et exploiter — DSI
│   ├── utiliser/            4 · Le manuel des équipes — métiers
│   │   └── administrer/         Administration fonctionnelle
│   ├── communs/             5 · Porte des trois communs ouverts
│   ├── changelog/           6 · Journal des versions (blog lu par le desktop)
│   ├── core-data-hlm/           Le standard de données (sous l’onglet « Les communs »)
│   ├── core-models-hlm/         Les modèles spécialisés
│   ├── core-intelligence-hlm/   Le savoir-faire mutualisé
│   └── brand.md                 Logos (pied de page)
├── public/                  # Assets copiés tels quels dans `dist/` (images, JSON, paramétrages)
└── site/                    # Moteur statique Bun
    ├── build.ts             # Build HTML + index.md + changelog.json + changelog/{slug}.md + llms.txt + search.json + sitemap
    ├── dev.ts               # Serveur local Bun.serve() + watch auto
    ├── lint.ts              # Validation des .md (frontmatter, audience, H1, hiérarchie, liens, images)
    ├── markdown.ts          # Bun.YAML.parse + Bun.markdown.html + HTMLRewriter + Shiki (alertes GFM, Mermaid, figures)
    ├── layout.ts            # Shell 3 colonnes (header, sidebar, TOC, pagination, ModelBench)
    ├── home.ts              # Page d’accueil vitrine + planches photoniques
    ├── plates/              # Planches animées de la home (.html + .ts) — grammaire dans brand/PLATES.md
    ├── client.ts            # Thème clair/sombre, recherche ⌘K, copie code/page, ModelBench
    ├── mermaid-client.ts    # Rendu client lazy des blocs ```mermaid
    └── style.css            # Thème PIERRE Docs (#fff / #0b0d12, #0000ee, Geist + Merriweather + Geist Mono)
````

Deux rattachements sont déclaratifs et non codés en dur : `NAV_SECTIONS.match` dans `layout.ts` rattache les trois socles à l’onglet « Les communs », et `SIDEBAR_UNIONS` dans `build.ts` leur donne une barre latérale commune.

## Les cinq principes

**1 · Un lecteur par page.** Chaque page déclare son `audience` et s’y tient du premier au dernier mot. Le champ est obligatoire et contrôlé par `lint:docs`.

| `audience`  | Lecteur                           | Ce qui est permis                                                                          |
| ----------- | --------------------------------- | ------------------------------------------------------------------------------------------ |
| `decideur`  | DG, CA, DAF, DPO/RSSI             | Prose argumentée, chiffres sourcés, aucun bloc de code exécutable, aucun chemin de fichier |
| `metier`    | Chargé de clientèle, admin PIERRE | Vocabulaire d’écran en français, noms de code glosés à leur première occurrence            |
| `technique` | DSI, intégrateur, éditeur         | Aucune restriction                                                                         |

L’`audience` se déclare par page et non par section : `core-intelligence-hlm/` vit chez les communs tout en étant `metier`, et ses prompts, copies littérales d’artefacts de configuration, se déclarent `technique` tandis que leur guide d’adaptation reste `metier`.

**2 · Un fait, une page.** C’est « une seule source de vérité » appliquée à la prose. Chaque fait reçoit une page propriétaire ; ailleurs, on lie. Répéter un argument d’une page à l’autre ne fait pas de la pédagogie : cela donne l’impression d’un argumentaire qui n’a qu’un seul argument.

**3 · Un chiffre, une source.** Tout nombre publié porte sa source ou son hypothèse dans la même phrase. Un nombre que l’on ne peut ni sourcer ni qualifier d’hypothèse est retiré, pas arrondi. Un fait périssable porte sa date, ou il sort. L’étalon est `comprendre/300-millions.md`, qui énonce ses limites à chaque étape et publie jusqu’aux sources écartées.

**4 · Un titre, une tâche — et une `description` qui promet.** Le titre nomme ce que le lecteur vient faire ou la question qu’il se pose, jamais l’objet technique décrit. La `description` est la chaîne la plus réemployée du système : rendue sous le H1, indexée dans `search.json`, publiée dans `llms.txt` et servie en `og:description`. Elle dit en une phrase ce que le lecteur saura faire ou décider après lecture, jamais la table des matières de la page.

**5 · Une preuve, un étage.** Une preuve technique reste citable devant un décideur à condition d’être dite en français ; sa forme vérifiable vit un étage plus bas, dans un dépliable ou sur la page `technique` liée.

> **Exemple de calibrage**
> À proscrire : « Les noms et coordonnées locataires sont physiquement exclus avant d’atteindre l’IA via une frontière centralisée (`shared/pii.ts`). »
> À écrire : « L’intelligence artificielle ne voit jamais le nom, l’adresse ni le téléphone d’un locataire : ces informations sont retirées du dossier avant qu’il ne parte vers le modèle. Ce qu’il en reste — une situation, des dates, des montants — suffit à raisonner sur le cas sans permettre d’identifier qui que ce soit. Le filtre qui opère ce retrait est unique, et votre DSI peut le lire ligne à ligne. »

Deux règles de forme en découlent. Un nom de code — `CARL`, `PÉPIN`, `MORSE`, `OTTO` — ne paraît jamais avant la fonction qu’il remplit. Et la construction `- **Libellé** — contenu` est réservée aux énumérations d’éléments réellement parallèles : une puce n’a pas besoin de démonstration, une phrase si, et c’est par ce tic que des assertions non étayées passent pour des faits.

## Les trois contrats de page

Une structure annoncée et non tenue est pire que pas de structure : le lecteur cherche une rubrique qui n’existe pas. Ces trois plans se tiennent sans exception.

- **`decideur`** — la promesse en une phrase ; la démonstration en prose ; les chiffres avec leur source ; **l’objection la plus dure, nommée et traitée** ; la décision à prendre et par qui.
- **`metier`** — à quoi sert cet écran, et ce qu’il n’est pas ; lire l’écran ; faire ; bien faire, c’est-à-dire le raisonnement métier et non la répétition des boutons ; si ça coince, en tableau panne / cause / geste ; qui y a accès.
- **`technique`** — le cycle en français en trois phrases avant toute commande ; les prérequis ; la procédure ; **comment on sait que ça a marché** ; les pannes.

## Rédiger une page

Créer un fichier `.md` dans `docs/content/<section>/<slug>.md` :

```markdown
---
title: Titre de la page
description: Ce que le lecteur saura faire ou décider après l’avoir lue.
audience: decideur
sidebar:
  order: 1
---

Contenu en Markdown standard. Le H1 vient de `title` — ne pas ajouter `# Titre` dans le corps.

## Sous-section

> [!TIP]
> **Conseil** — Les alertes GitHub (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) fonctionnent sur le site et sur GitHub.
```

Conventions :

- **Pur `.md`** : listes, tableaux, sous-titres, `<details><summary>` pour les blocs dépliables.
- **Images légendées** : `![Texte alternatif](/images/exemple.png "Légende optionnelle")`.
- **Logos** : les pages n’affichent les logos que sur `/brand/` et dans les planches photoniques.
- **Diagrammes** : blocs standard ` ```mermaid `.
- **Banc de test live (`CARL`)** : ajouter `bench: 'carl'` dans le frontmatter.
- **Index de sous-répertoire** : un sous-dossier n’a de libellé de groupe dans la barre latérale que s’il porte un `index.md` ; sans lui, le groupe s’intitule du nom brut du dossier.

## Ce que `lint:docs` vérifie

Deux invariants structurels seulement, stables et sans faux positif. La discipline de vocabulaire, elle, n’est pas outillée : elle vit dans les principes ci-dessus. Une liste noire de termes figerait les fautes d’hier dans le code et ne saurait pas distinguer un anglicisme d’une citation.

- Sur `decideur` et `metier`, **aucun bloc de code exécutable** (`bash`, `sh`, `shell`, `powershell`, `sql`, `json`, `yaml`, `ts`, `tsx`, `typescript`, `javascript`).
- Sur `decideur` et `metier`, **aucun chemin de fichier** cité en code en ligne, ni chemin système.

Il n’existe pas d’échappatoire par commentaire : si la règle gêne, c’est que l’`audience` de la page est mal déclarée. S’y ajoutent les contrôles préexistants — frontmatter, H1 interdit dans le corps, hiérarchie des titres, titres en doublon, bloc de code sans langage, liens internes et images.

## Commandes

Depuis la racine du monorepo :

```bash
bun run docs                      # serveur de dev avec watch
bun run docs:build                # build statique vers docs/dist/
bun check                         # typecheck unifié du monorepo (dont docs/site/)
bun run --cwd docs lint:docs      # validation des .md
```

## Dépendances hors `docs/`

Deux workspaces pointent vers cette documentation et cassent si une adresse bouge :

- `desktop/` ouvre le manuel depuis la barre de titre et l’écran d’installation (plus leurs tests) ;
- `desktop/` lit aussi le changelog publié : `changelog.json` (`{ slug, title, date }[]`) et `changelog/{slug}.md` (Markdown brut du billet, nom de fichier `YYYY-MM-DD-….md`) ;
- `etl/spec-sync.test.ts` lit `decider/securite-rgpd.md` et exige le marqueur `<!-- pii-matrix -->` suivi d’une ligne par colonne identifiante, au format `` `table` | `colonne` ``.
