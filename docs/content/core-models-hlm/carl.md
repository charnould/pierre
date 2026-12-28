---
title: 'CARL'
description: 'Modèle unifié open-weight ModernBERT (ONNX CPU, 33 ms) qui qualifie les réclamations et les prestations unitaires de travaux HLM dans un contrat unique de 11 clés.'
audience: technique
sidebar:
  order: 1
  label: 'CARL'
  badge:
    text: '33 ms'
    variant: 'success'
bench: 'carl'
---

`carl-2.0.0` · `ONNX · CPU · 33 ms` · `11 clés unifiées · 0 GPU · 0 €`

**CARL** est le modèle unifié de perception patrimoniale, juridique et financière de **Core Models HLM**. En **33 millisecondes** (médiane CPU), directement sur le processeur de votre serveur et sans GPU, il lit et structure deux registres complémentaires dans **un seul et même langage**, sur l’ensemble du patrimoine (**collectif, pavillons, annexes, parties communes, enveloppe et abords**) :

- la **symptomatologie entrante** (`reclamations.message_initial` : locataire, candidat, voisin, gardien) ;
- la **prescription travaux** (`prestations_travaux.libelle_prestation` : prestation unitaire BPU, `1 ligne = 1 prestation`).

Volontairement **aveugle à l’ERP** — jamais de prix, de prestataire, de SIREN, de code marché, de compte comptable, de dates ni d’attributs patrimoine en entrée — CARL ne lit que le texte brut afin de pouvoir **auditer l’ERP** en toute neutralité.

CARL est le premier modèle de **Core Models HLM** : une [famille](/core-models-hlm/) de modèles open-weight, auto-hébergeables, frugaux et souverains, conçus pour le logement social français. La taxonomie et les données d’entraînement ont été enrichies grâce à la contribution de [Grand Dijon Habitat](https://www.granddijonhabitat.fr/) et de cinq bailleurs sociaux sur le corpus travaux. CARL est un hommage à [Carl von Linné](https://fr.wikipedia.org/wiki/Carl_von_Linn%C3%A9), le « grand nomenclateur », qui a posé les bases de la nomenclature binominale moderne.

Vous souhaitez proposer une amélioration à l’ontologie ou contribuer des messages ou des bons de travaux anonymisés pour améliorer CARL ? Écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Cinq invariants de conception

1. **Cécité absolue à l’ERP** — aucune métadonnée financière, fournisseur ou comptable en entrée : la lecture reste purement factuelle.
2. **Une loi de nommage unique** — **1 mot français ASCII sans underscore par clé** ; singulier = scalaire (`string | null`), pluriel = tableau (`string[]`) ; même clé = même type, même vocabulaire, même sens sur les réclamations comme sur les travaux.
3. **Zéro sentinelle, zéro pont** — aucun `sans_objet`, `indetermine` ni table de correspondance intermédiaire : l’absence vaut `null` (scalaire) ou `[]` (tableau).
4. **Symétrie fractale à 2 niveaux** — axe technique **`metiers` ← `ouvrages`** et axe spatial **`lieux` ← `espaces`**, tous deux gouvernés par la même règle probabiliste ascendante.
5. **Un seul tronc neuronal partagé** — un unique encodeur `mmBERT-base-fra-32768` FP32 (**135 M paramètres**, **`524 Mo`**) sans préfixe textuel artificiel : le registre (`reclamation` ou `travaux`) pilote uniquement le profil de normalisation et les têtes ONNX évaluées autour des **6 têtes du socle commun** (`79` sigmoïdes partagées).

## Deux registres, un seul langage : exemples concrets

### 1. Message entrant (registre `reclamation` — 10 clés)

> _« L’eau passe par le toit et coule au plafond de ma salle de bain. »_

```json title="Sortie JSON de CARL (registre reclamation)"
{
  "domaine": "technique",
  "motif": "toiture_infiltration",
  "integrite": "intacte",
  "ton": "neutre",
  "metiers": ["platrerie", "enveloppe"],
  "ouvrages": [],
  "lieux": ["logement", "toit_facade"],
  "espaces": ["salle_de_bain", "toiture"],
  "imputations": ["bailleur"],
  "signaux": ["sinistre"]
}
```

### 2. Prestation unitaire de travaux (registre `travaux` — 7 clés)

> _« Dépose et pose revêtement de sol PVC séjour »_

```json title="Sortie JSON de CARL (registre travaux)"
{
  "actes": ["remplacement"],
  "metiers": ["sol"],
  "ouvrages": [],
  "lieux": ["logement"],
  "espaces": ["sejour"],
  "imputations": [],
  "signaux": ["amiante"]
}
```

> [!NOTE]
> **Abstention, frais annexes et texte opaque** — Sur la prestation ci-dessus, CARL laisse `imputations: []` car déterminer si la réfection du sol relève du bailleur ou du locataire exige l’état des lieux et la vétusté, tout en levant `signaux: ["amiante"]` (geste physique invasif SS4 sur support potentiellement amianté). Les lignes de frais commerciaux ou de chantier sans ouvrage propre (« Forfait déplacement », « Prise en charge », « Remise commerciale », « Forfait amiante niveau 0 ») sont classées en **`actes: ["frais"]`** avec `metiers: []`. En cas de texte véritablement vide ou inexploitable, CARL active `signaux: ["inexploitable"]` et vide toutes les autres clés (`null` ou `[]`, en conservant `ton` sur une réclamation).

## Contrat de sortie unifié (11 clés)

| Axe            | Clé           | Type             | Réclamation | Travaux | Rôle                                                                                                        |
| -------------- | ------------- | ---------------- | :---------: | :-----: | ----------------------------------------------------------------------------------------------------------- |
| **Technique**  | `metiers`     | `string[]`       |      ●      |    ●    | 20 métiers HLM canoniques                                                                                   |
| **Technique**  | `ouvrages`    | `string[]`       |      ●      |    ●    | 22 ouvrages et équipements (19 sous les 7 métiers composites + 3 transverses)                               |
| **Spatial**    | `lieux`       | `string[]`       |      ●      |    ●    | 5 lieux patrimoniaux (+ 2 relationnels en réclamation)                                                      |
| **Spatial**    | `espaces`     | `string[]`       |      ●      |    ●    | 19 espaces patrimoniaux (collectif et pavillons : `jardin_privatif`, `garage_box`, `toiture`, `facade`…)    |
| **Économique** | `imputations` | `string[]`       |      ●      |    ●    | 3 régimes légaux : `bailleur`, `locataire`, `recuperable` (`[]` si vétusté / EDL requis)                    |
| **Économique** | `actes`       | `string[]`       |      —      |    ●    | 7 gestes : `entretien`, `remplacement`, `diagnostic`, `fourniture`, `securisation`, `desamiantage`, `frais` |
| **Enjeux**     | `signaux`     | `string[]`       |      ●      |    ●    | 6 signaux communs + `amiante` (travaux) + `hors_perimetre` (réclamation)                                    |
| **GRC**        | `domaine`     | `string \| null` |      ●      |    —    | `technique`, `administratif`, `tranquillite`, `assistance`                                                  |
| **GRC**        | `motif`       | `string \| null` |      ●      |    —    | Arbre GRC à 2 niveaux `domaine.motif` (**267 codes** : 265 motifs + `inexploitable` + `hors_perimetre`)     |
| **GRC**        | `integrite`   | `string \| null` |      ●      |    —    | Personnes uniquement : `intacte`, `menacee`, `atteinte`                                                     |
| **GRC**        | `ton`         | `string \| null` |      ●      |    —    | Posture envers le bailleur : `neutre`, `insatisfait`, `agressif`                                            |

## Ce que cette unification débloque pour un bailleur

Parce que les réclamations et les prestations de travaux partagent exactement les mêmes 6 clés (`metiers`, `ouvrages`, `lieux`, `espaces`, `imputations`, `signaux`) — accompagnées de probabilités calibrées par _temperature scaling_ hors entraînement — PIERRE exécute en pur SQL (`json_each`), sans aucun coût LLM, les principaux contrôles de gestion et de sécurité HLM :

- **Alertes immédiates et routage** — isoler dès réception les messages où `integrite` vaut `menacee` ou `atteinte` (fuite de gaz, fil électrique dangereux, détresse sociale, incendie), les tons `agressif` et les sécurisations provisoires non suivies d’un bon définitif.
- **Imputations légales et charges récupérables** — détecter les réparations locatives (décret n° 87-712) non refacturées, les sur-imputations ou sous-imputations de charges récupérables (décret n° 87-713, y compris en pavillon sur `jardin_privatif` vs abords collectifs) et les hors-forfaits P2 / multiservices.
- **Conformité comptable, fiscale et réglementaire** — repérer les anomalies de TVA (5,5 % / 10 % / 20 %), les composants M31 / GER passés en entretien courant, les garanties construction encore actives (GPA, biennale, décennale) et les gestes invasifs amiante SS4 sur patrimoine construit avant 1997 sans diagnostic récent.
- **Recours, abattements et subventions** — repérer les sinistres hors contexte IRSI, les interventions sûreté en QPV éligibles à l’abattement TFPB, les adaptations PMR / RPLS et les travaux énergétiques sur passoires DPE (`E`, `F`, `G`).
- **Pilotage qualité & reprises prestataires** — croiser directement réclamations et prestations de travaux sur les mêmes `metiers`, `ouvrages` et `espaces` pour mesurer les reprises après chantier, sans table de transcodage.

## Résultats mesurés (`carl-2.0.0`)

`carl-2.0.0` a été entraîné en FP32 strict sur **90 003 exemples** (**22 026** prestations travaux + **67 977** vues réclamations couvrant **11 046** situations et **267 / 267** codes GRC), annotés par double-LLM avec arbitrage humain (**98,8 %** micro-F1 sur `prompt_dev.jsonl`) et calibrés par _temperature scaling_ sur **19 489** prédictions hors entraînement (OOF), sans jamais toucher aux jeux gelés.

> [!NOTE]
> **Les poids sont publiés, le corpus d’entraînement ne peut pas l’être.** Ces 90 003 exemples sont des messages réels de locataires et des libellés réels de bons de travaux, fournis par Grand Dijon Habitat et cinq autres bailleurs. Les publier reviendrait à diffuser des données personnelles, ce qui est exclu. Les chiffres de cette section sont donc **reproductibles par les bailleurs contributeurs, mais pas vérifiables par un tiers** — contrairement à [OTTO-bench](/core-data-hlm/otto-bench/), dont le jeu de données et le protocole sont entièrement publics. Ce qui est vérifiable publiquement : la taxonomie, les poids du modèle et la parité entre l’implémentation d’entraînement et l’export exécuté sur votre serveur.

| Évaluation                                     | Travaux (macro / micro F1)                                              | Réclamations                                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Validation `final`** (3 306 lignes)          | **0,925** / **0,953** (`imputations` 0,898)                             | `code` **0,864** · communes **0,824** / **0,872** · `integrite` **0,971** · `ton` **0,981** |
| **`gold.jsonl`** (500 travaux + 500 GDH réels) | **0,825** / **0,924** (`actes` 0,961 · `lieux` 0,944 · `espaces` 0,926) | `code` **0,634** · communes **0,685** / **0,783** · `integrite` 0,897 · `ton` 0,920         |
| **`traps.jsonl`** (100 cas frontières)         | **0,927** / **0,938** (`metiers` et `ouvrages` **95 %**)                | `code` **0,925** (`37/40`) · macro **0,927** · `integrite` **0,947**                        |
| **LOLO 5 bailleurs** (bailleur jamais vu)      | **0,618** / **0,837** (classes transférables, `0,768` à `0,869` micro)  | —                                                                                           |

> [!TIP]
> **Lire `code_acc = 0,634` sur `gold.jsonl` réel** — Sur ces 500 messages bruts de locataires Grand Dijon Habitat (multi-sujets, fautes, récits longs), deux LLM frontières de référence n’atteignaient eux-mêmes que **45,6 %** d’accord exact entre eux sur l’arbre à 267 codes avant arbitrage. Sur l’export ONNX FP32 final (`524 Mo`), la parité PyTorch ≡ ONNX affiche un écart maximal de **`1,91e-05`** (`16/16` sorties `legalize` identiques bit à bit) pour une latence CPU médiane mesurée à **`33,31 ms`**.

## Fiche technique

| Caractéristique          | Valeur                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Version**              | `carl-2.0.0`                                                                                                       |
| **Architecture**         | ModernBERT / LAAT-Gated multi-tâches (`79` sigmoïdes communes + `7` actes + `267` codes GRC + `integrite` + `ton`) |
| **Modèle de base**       | [mmBERT-base-fra-32768](https://huggingface.co/alphaedge-ai/mmBERT-base-fra-32768) (MIT)                           |
| **Longueur maximale**    | `512` tokens (`max_tokens = 512`)                                                                                  |
| **Poids**                | ONNX · FP32 · opset 18 (Dynamo, zéro poids externe) · **`524 Mo`** (**135 M** paramètres)                          |
| **Exécution**            | CPU standard (**`33,31 ms`** p50, `<= 40 ms`, parité ONNX `1,91e-05`, 0 GPU, 100 % local)                          |
| **Corpus & calibration** | 90 003 exemples (267/267 codes) · _temperature scaling_ OOF sur 19 489 prédictions (seuils `0,5`)                  |
| **Validation**           | _Leave-One-Landlord-Out_ (LOLO) sur 5 bailleurs + `gold.jsonl` (1 000) + `traps.jsonl` (100 pièges)                |

## Comment utiliser CARL ?

1. **Automatiquement dans PIERRE** : `pierre install` et `pierre update` déploient CARL localement ; chaque ligne chargée via [`core.reclamations.csv`](/core-data-hlm/tables/reclamations/) et [`core.prestations_travaux.csv`](/core-data-hlm/tables/prestations-travaux/) est qualifiée automatiquement et injectée dans la base IA.
2. **En test autonome** : téléchargez l’archive depuis la dernière release `carl-*` sur les [releases GitHub](https://github.com/charnould/pierre/releases), décompressez le dossier et exécutez le classifieur CPU local (`classify.py --registre reclamation|travaux` ou le module TypeScript zéro dépendance inclus).
3. **Dans votre propre applicatif** : selon les conditions de la [licence](https://github.com/charnould/pierre/blob/master/LICENSE.md).

## Ontologie partagée et garde-fous métier

<details>
<summary>Normalisation préalable et règles déterministes (<code>legalize</code> L1→L5)</summary>

Avant l’inférence, deux profils de normalisation stricts (parité bit-à-bit Python ≡ TypeScript, scellée par `contract_hash`) nettoient le texte brut sans altérer le signal utile :

- **Profil `reclamation` (`S1→S2`)** : assainissement CP1252, `NFKC`, réparation `U+FFFD`, retrait des coordonnées PII (email, téléphone, IBAN) et normalisation des espaces, tout en **préservant les accents, la ponctuation et la casse** (indispensables pour détecter `ton`).
- **Profil `travaux` (`S1→S7`)** : découpe et assainit les prestations unitaires (`###`, lignes annulées `Qté:0`, codes articles ERP, unités collées, PII) tout en préservant les acronymes techniques (`NFC 15-100`, `DAAF`, `VMC`, `RAAT`, `PMR`, `IRVE`).

En sortie, `legalize` applique cinq règles déterministes sur les probabilités calibrées (parité Python ≡ TypeScript) :

1. **`L1` — Cohérence ascendante probabiliste** : chaque `espace` remonte sur son `lieu_parent`, chaque `ouvrage` remonte sur son `metier_parent`, les 3 ouvrages transverses (`ecs`, `porte_entree`, `boite_lettres`) arbitrent leurs parents candidats, `enveloppe` remonte sur `toit_facade`, et en réclamation chaque `motif` force son `motif_metier` / `motif_ouvrage` défini dans l’ontologie.
2. **`L2` — Seuillage calibré** : application du _temperature scaling_ OOF puis des seuils fixes `0,5` sur les têtes sigmoïdes, et argmax sur `code` (`domaine.motif`), `integrite` et `ton`.
3. **`L3` — Arbitrage `inexploitable` / `hors_perimetre`** : un texte opaque vide les autres têtes (sauf `ton` en réclamation), sans jamais écraser un métier ou un acte identifié avec certitude (`>= 0,80`).
4. **`L4` — Cohérence `amiante`** : `amiante` (geste physique invasif SS4 sur support potentiellement amianté) est purgé sur `diagnostic` seul, `fourniture` seule ou `desamiantage` SS3 dédié ; une mention « niveau 0 » ou « non amianté » ne l’active jamais.
5. **`L5` — Invariants statutaires `imputations`** : cohérence avec les décrets 87-712 / 87-713 sur collectif **et pavillons** (ex. jamais `recuperable` sur un espace privatif, `jardin_privatif`, `garage_box`, `cave_dependance` ou `toit_facade`, hors contrat collectif P2 ; `bailleur` garanti sur `desamiantage` et `pmr` ; abstention `[]` lorsque la vétusté ou l’état des lieux est nécessaire).

</details>

<details>
<summary>Consulter l’ontologie partagée complète de CARL v2</summary>

```yaml title="carl-ontology.yaml"
metiers: # 20 métiers HLM canoniques (7 composites + 13 atomiques)
  # Finitions (4)
  - peinture
  - sol
  - faience
  - platrerie
  # Fluides & énergie (6)
  - plomberie
  - assainissement
  - electricite
  - chauffage
  - gaz
  - ventilation
  # Fermetures & métallerie (2)
  - menuiserie
  - serrurerie
  # Propreté & hygiène (2)
  - proprete
  - nuisibles
  # Sécurité, collectif, enveloppe, structure, extérieurs (6)
  - securite_incendie
  - exterieurs
  - ascenseur
  - enveloppe
  - structure
  - acces

ouvrages: # 22 ouvrages (19 sous les 7 métiers composites + 3 transverses)
  plomberie: [wc, robinetterie, sanitaire, canalisation]
  chauffage: [chaudiere, radiateur]
  electricite: [tableau, appareillage, courants_faibles]
  menuiserie: [fenetre, volet, porte_interieure]
  acces: [interphonie, portail_porte]
  securite_incendie: [daaf, securite_collective]
  exterieurs: [espaces_verts, cloture, voirie]
  transverses: [ecs, porte_entree, boite_lettres]

lieux:
  communs: [logement, annexe, parties_communes, toit_facade, abords]
  reclamation_uniquement: [chez_voisin, plusieurs_logements]

espaces: # 19 espaces patrimoniaux (collectif et pavillons), groupés par lieu_parent
  logement:
    - cuisine
    - salle_de_bain
    - wc
    - sejour
    - chambre
    - entree_couloir
    - rangement_buanderie
    - balcon_terrasse
    - logement_entier
  annexe: [cave_dependance, garage_box]
  parties_communes: [circulations_communes, locaux_communs, locaux_techniques]
  toit_facade: [toiture, facade]
  abords: [jardin_privatif, voirie_espaces_verts]
  transverse: [parking] # collectif : souterrain -> parties_communes, aérien -> abords

actes: # 7 gestes travaux
  - entretien
  - remplacement
  - diagnostic
  - fourniture
  - securisation
  - desamiantage
  - frais

imputations: # 3 régimes légaux (abstention [] si EDL / vétusté requis)
  - bailleur # Loi 89-462 art. 6
  - locataire # Décret 87-712 & dégradations
  - recuperable # Décret 87-713

signaux:
  communs: [sinistre, surete, degradation, pmr, energie, inexploitable]
  travaux_uniquement: [amiante]
  reclamation_uniquement: [hors_perimetre]

grc: # Clés scalaires réclamation (arbre à 2 niveaux : 265 motifs + 2 codes spéciaux = 267 codes)
  domaine: [technique, administratif, tranquillite, assistance]
  integrite: [intacte, menacee, atteinte]
  ton: [neutre, insatisfait, agressif]
```

</details>

## Attribution du modèle de base

CARL est un modèle fine-tuné à partir de [alphaedge-ai/mmBERT-base-fra-32768](https://huggingface.co/alphaedge-ai/mmBERT-base-fra-32768) (MIT).
