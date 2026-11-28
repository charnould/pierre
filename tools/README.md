# Outils

Scripts autonomes utilisés pour régénérer les référentiels versionnés dans `server/knowledge/` (sans import applicatif).

| Outil                               | Commande                                  | Sortie                                                             |
| ----------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| [Codes postaux](zipcodes/README.md) | `bun tools/zipcodes/build.ts [--offline]` | `server/knowledge/Connaissances générales/Géographie/zipcodes.csv` |
| [Wikipédia](wikipedia/README.md)    | `bun tools/wikipedia/build.ts`            | `server/knowledge/Wikipédia/*.md`                                  |
