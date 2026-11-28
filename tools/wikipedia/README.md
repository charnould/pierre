# Wikipédia

Met à jour les articles de `server/knowledge/Wikipédia` : une page française, un fichier Markdown.

```bash
bun tools/wikipedia/build.ts
```

Les pages sont `WIKIPEDIA_PAGES` dans `build.ts`. Le script interroge l’API parse de fr.wikipedia.org avec le User-Agent `PIERRE/1.0 (contact: charnould@pierre-ia.org)`, retire l’habillage encyclopédique, écrit le Markdown, puis lance `bun fmt` sur ce dossier. Deux secondes séparent chaque requête.
