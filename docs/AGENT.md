# Documentation PIERRE (générateur statique pur Bun)

Site statique **100 % pur Bun** (zéro Astro, zéro Nimbus, zéro MDX). Toutes les pages vivent en Markdown standard (`.md`) directement lisible et éditable sur GitHub.

## Structure

````text
docs/
├── content/                 # Toutes les pages en pur `.md`
│   ├── installation/
│   ├── core-data-hlm/
│   ├── core-models-hlm/
│   ├── core-intelligence-hlm/
│   ├── manuel/
│   ├── articles/
│   └── changelog.md
├── public/                  # Assets copiés tels quels dans `dist/` (images, JSON, paramétrages)
└── site/                    # Moteur statique Bun (~8 fichiers)
    ├── build.ts             # Build HTML + index.md + llms.txt + llms-full.txt + search.json + sitemap
    ├── dev.ts               # Serveur local Bun.serve() + watch auto
    ├── lint.ts              # Validation des .md (frontmatter, H1, hiérarchie, liens, images)
    ├── markdown.ts          # Bun.YAML.parse + Bun.markdown.html + HTMLRewriter + Shiki (alertes GFM, Mermaid, figures)
    ├── layout.ts            # Shell 3 colonnes (header, sidebar, TOC, pagination, ModelBench)
    ├── home.ts              # Page d’accueil vitrine + planches photoniques
    ├── plates/              # Planches animées de la home (.html + .ts) — grammaire dans brand/PLATES.md
    ├── client.ts            # Thème clair/sombre, recherche ⌘K, copie code/page, ModelBench
    ├── mermaid-client.ts    # Rendu client lazy des blocs ```mermaid
    └── style.css            # Thème PIERRE Docs (#fff / #0b0d12, #0000ee, Geist + Merriweather + Geist Mono)
````

## Rédiger une page

Créer un fichier `.md` dans `docs/content/<section>/<slug>.md` :

```markdown
---
title: Titre de la page
description: Résumé en une ligne.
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
- **Diagrammes** : blocs standard ` ```mermaid `.
- **Banc de test live (`CARL`)** : ajouter `bench: 'carl'` dans le frontmatter.

## Commandes

Depuis la racine du monorepo :

```bash
bun run docs                      # serveur de dev avec watch
bun run docs:build                # build statique vers docs/dist/
bun check                         # typecheck unifié du monorepo (dont docs/site/)
bun run --cwd docs lint:docs      # validation des .md
```
