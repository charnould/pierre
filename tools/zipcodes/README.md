# Codes postaux

Construit le référentiel lu par PIERRE (`server/knowledge/Connaissances générales/Géographie/zipcodes.csv`) : une ligne par couple `(code_postal, code_insee)`, à partir des dernières sources ouvertes (La Poste, INSEE, DGCL, zonages logement). Le fichier n’est remplacé qu’après validation.

```bash
bun tools/zipcodes/build.ts           # retélécharge les sources, valide, puis écrit le CSV
bun tools/zipcodes/build.ts --offline # relit tools/zipcodes/sources/ sans réseau, puis écrit
```

Les bruts restent dans `sources/`, ignorés par le `.gitignore` racine. Le CSV est en UTF-8 avec BOM, séparateur `;`, libellés NFC, fin de ligne `\n`. Monaco (`980xx`, `99138`) est exclu. Les lieux-dits La Poste sont dédupliqués.

## Colonnes

`code_postal`, `code_insee`, `nom_commune`, `nom_epci`, `nom_departement`, `code_departement`, `nom_region`, `zonage_abc`, `zonage_123`, `est_zone_tendue`, `est_frr_zrr`.

`nom_commune` est le libellé INSEE, pas le libellé d’acheminement. `zonage_abc` vaut `A bis`, `A`, `B1`, `B2` ou `C` (métropole et DOM ; `C` si la commune n’est pas dans les listes A/B). `zonage_123` vaut `1`, `1 bis`, `2`, `3`, ou vide hors champ. `est_zone_tendue` et `est_frr_zrr` valent `oui`, `non`, ou vide pour les COM. Les arrondissements de Paris, Lyon et Marseille gardent leur code HEXASMAL ; l’EPCI et les zonages viennent de la commune parente.

## Sources

| Fichier                    | Origine                                                         |
| -------------------------- | --------------------------------------------------------------- |
| `sources/hexasmal.csv`     | La Poste HEXASMAL, toujours la dernière extraction              |
| `sources/cog_ensemble.zip` | INSEE COG, dernier millésime publié sur la page permanente      |
| `sources/epcicom.xlsx`     | DGCL, millésime `epcicom` le plus récent                        |
| `sources/zonage-abc.csv`   | data.gouv.fr, liste complète des communes                       |
| `sources/zone123.json`     | DILA, `Zone123.json` (branche `master`)                         |
| `sources/zonage-tlv.csv`   | data.gouv.fr, zonage TLV le plus récent                         |
| `sources/frr.csv`          | Observatoire des territoires, `codefrr` communal le plus récent |
