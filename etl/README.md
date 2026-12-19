# OTTO

Outil ETL autonome, audit, schéma et benchmark pour Core Data HLM.

| Commande                                         | Sortie                                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bun run --cwd etl otto audit <source>`          | Audit en lecture seule d’un dossier, `.zip` ou `.sqlite` (`--strict`, `--no-pii`, `--json`)                                                            |
| `bun run --cwd etl otto build <source> <sortie>` | Transformation ETL + auto-audit atomique vers dossier, `.zip` ou `.sqlite` (`--no-pii`, `--json`)                                                      |
| `bun run --cwd etl otto push <source> <url>`     | Audit local + envoi HTTPS dédupliqué SHA-256 / Zstd (`--strict`, `--no-pii`, `--json`, `OTTO_TOKEN[_FILE]`)                                            |
| `bun run --cwd etl otto demo [sortie]`           | Parc fictif Habitat Côte-d’Or (`./core-data-hlm.zip` par défaut, ou dossier / `.zip` / `.sqlite`, `--date`)                                            |
| `bun run --cwd etl otto schema [cible]`          | `core` (défaut), `datapackage` ou DDL SQL (`sqlite`, `postgres`, `duckdb`, `sqlserver`, `oracle`, `db2`, `mysql`)                                      |
| `bun run --cwd etl otto bench [source]`          | OTTO-bench : 50 questions IA via Pi (`--model`, `--thinking`, `--format csv\|sqlite`, `--question`, `--json`, ou toute projection d’Habitat Côte-d’Or) |
| `bun run --cwd etl bench:campaign [filtre...]`   | Campagne multi-modèles OTTO-bench (éditer `CAMPAIGN_MODELS` dans `etl/bench-campaign.ts` ou passer un slug `provider/id`)                              |
| `bun run --cwd etl otto update [--check]`        | Vérification / mise à jour SHA-256 de l’exécutable autonome                                                                                            |
| `bun run --cwd etl communes`                     | Régénération manuelle de `etl/communes.csv` et `etl/former-cog.csv` (INSEE, DGCL, zonages)                                                             |

Exemples :

```bash
bun run --cwd etl otto demo core-data-hlm.zip
bun run --cwd etl otto audit core-data-hlm.zip --strict
bun run --cwd etl otto build ./export-brut/ ./export-propre.sqlite
OTTO_TOKEN=... bun run --cwd etl otto push ./export-propre.sqlite https://agent.bailleur.fr/api/core-data
bun run --cwd etl otto schema postgres > /tmp/core_data_hlm.sql
bun run --cwd etl otto schema datapackage > /tmp/datapackage.json
bun run --cwd etl otto bench --format sqlite --model claude-sonnet-4-6 --thinking medium
bun build --compile --no-compile-autoload-dotenv etl/cli.ts --outfile /tmp/otto
```

Installeurs autonomes (sans Git ni Bun) : [install.sh](install.sh) et [install.ps1](install.ps1).
