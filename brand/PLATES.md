# Voix des planches photoniques PIERRE

Ce document fixe la grammaire visuelle, typographique, chromatique, cinétique et technique des **planches animées** de la documentation PIERRE ([`docs/site/plates/`](../docs/site/plates/)).

Il complète les deux autres voix du dépôt sans les mélanger :

- l’application Desktop obéit à [`desktop/DESIGN.md`](../desktop/DESIGN.md) ;
- les affiches LinkedIn obéissent à [`brand/README.md`](./README.md) et [`brand/SKILL.md`](./SKILL.md) (papier calcaire, Bleu encre + Mandarine) ;
- les **planches documentaires** obéissent à ce fichier.

**Référence canonique** : [`docs/site/plates/otto-plasma-plate.html`](../docs/site/plates/otto-plasma-plate.html) et [`docs/site/plates/otto-plasma-plate.ts`](../docs/site/plates/otto-plasma-plate.ts).

---

## 1. Intention — l’instrument, jamais la décoration

Une planche PIERRE se regarde comme un **banc d’essai optique** ou un **oscilloscope de laboratoire**, jamais comme une infographie marketing.

- **Un circuit réel, de gauche à droite.** Chaque colonne correspond à une étape vérifiable du produit : entrées brutes ou contexte métier, traitement local, contrat canonique, livraison ou preuve mesurée. Le nombre de colonnes suit le circuit (`3` ou `4` selon les étapes) ; la planche Core Data HLM en `4` colonnes reste la référence de voix, pas un gabarit obligatoire.
- **Des artefacts authentiques.** Montrer de vrais noms de fichiers (`PAT_UG_26.CSV`, `ecritures_locataires.csv`), de vraies normalisations (`1 234,50 € → 1234.50`, `21000 DIJON → 21231`), de vraies commandes (`otto build`, `otto push`, `otto pull`, `GET /otto`) et un score mesuré (`OTTO-bench 49/50`), jamais de boîtes génériques « IA », « Cloud » ou « Magie ».
- **Calme analytique.** La scène est sombre, précise, aérée et lisible d’un seul regard sur grand écran. La hauteur suit le contenu : elle n’est pas figée. Une planche plus courte est légitime dès que le circuit tient sans vide décoratif. La lumière indique où circule l’information à l’instant `t` ; elle ne sert jamais de papier peint néon.
- **Ne pas préjuger l’usage.** Si plusieurs accès ouvrent le même contrat (`GET /otto`, `otto pull`), les montrer comme disponibles. Un prisme vers le SI signifie que tout destinataire peut s’en servir ; il ne câble pas un outil à un seul mode.
- **Zéro cliché visuel de l’IA.** Ni cerveau lumineux, ni robot, ni réseau de neurones abstrait, ni liseré arc-en-ciel collé en haut du cadre.

---

## 2. Scène, surfaces et profondeur (Obsidienne spectrale)

La planche est une **fenêtre sombre autonome**, identique quel que soit le thème clair ou sombre de la page hôte.

| Token              | Valeur                      | Rôle                                                      |
| ------------------ | --------------------------- | --------------------------------------------------------- |
| `--op-bg`          | `#03050c`                   | Fond obsidienne principal (jamais `#000000` ni gris plat) |
| `--op-surface-hi`  | `#0d142a`                   | Haut du dégradé vertical des cartes                       |
| `--op-surface`     | `#070b18`                   | Bas du dégradé vertical des cartes                        |
| `--op-well`        | `#040711`                   | Puits interne (rangées de règles ou de données)           |
| `--op-dot`         | `rgba(154, 182, 255, 0.14)` | Micro-grille `1 px` tous les `16 × 16 px`                 |
| `--op-border`      | `rgba(146, 174, 255, 0.30)` | Bordure extérieure de la planche                          |
| `--op-line`        | `rgba(138, 168, 255, 0.18)` | Séparateurs internes discrets                             |
| `--op-rail`        | `rgba(148, 178, 255, 0.28)` | Fibres SVG et jonctions verticales au repos               |
| `--op-line-strong` | `rgba(176, 202, 255, 0.48)` | Prises, pointes, chevrons et prisme au repos              |

### Règles de matière

1. **Nappe spectrale retenue.** Sous la micro-grille `16 × 16 px`, placer un halo radial très doux (`9–15 %` d’opacité, `320–420 px`) derrière chaque zone chromatique pour ancrer les cartes dans la scène sans jamais voiler le contraste.
2. **Reflet spéculaire supérieur.** Chaque carte porte un filet lumineux intérieur (`0 1px 0 inset color-mix(in srgb, var(--op-c) 24%, #ffffff 12%)`), qui se renforce à l’activation (`48% / 52%`). **Jamais** de bande prismatique ou de bordure multicolore sur le cadre externe de la planche.
3. **Rayons emboîtés.** Planche en `--radius-xl`, cartes principales en `--radius-lg`, pièces internes en `--radius`, lignes en `--radius-sm`.
4. **Deux états de carte, pas davantage.** Repos (`border-color` à `36 %` de `--op-c`) et sous tension `.is-hot` / `.is-on` (`border-color` à `94 %` + halo externe `0 0 38px -7px` à `76 %`).

---

## 3. Grammaire chromatique (la couleur est sémantique)

Aucune couleur n’est décorative : elle désigne un **rôle** dans la chaîne de traitement.

### Encres

| Token        | Valeur    | Usage                                                         |
| ------------ | --------- | ------------------------------------------------------------- |
| `--op-ink`   | `#f8faff` | Titres de colonnes, commandes, noms de fichiers et acteurs    |
| `--op-ink-2` | `#d4e0fa` | Métadonnées, listes au repos                                  |
| `--op-muted` | `#869bc8` | Verbes d’action (`normalise`, `envoie`), sous-titres, flèches |

### Spectre de flux

| Famille                | Teintes                                     | Rôle métier dans la planche                                                     |
| ---------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| **Magma**              | `#ff6b2b` (`#ff9c6e`), `#ff2e93`, `#ffd426` | Données brutes hétérogènes, exports ERP, bruit avant normalisation              |
| **Cyan laser**         | `#00f0ff` (`#d4fcff`)                       | Outillage local, commandes CLI (`otto build`, `otto push`, `otto pull`), `auto` |
| **Ultraviolet iris**   | `#b478ff`                                   | Standard canonique, schéma pivot (`Core Data HLM`), contrat propre              |
| **Corail**             | `#ff3d7f`                                   | PIERRE (destinataire principal)                                                 |
| **Azur**               | `#38bdf8`                                   | Modèles et assistants généralistes (`Claude · ChatGPT · Mistral`)               |
| **Or solaire**         | `#ffbe2e`                                   | Écosystèmes et agents ouverts (`OpenClaw · Hermes · Pi`)                        |
| **Émeraude quantique** | `#00ff9d` (`#26ffb0`, `#f2fffa` en vague)   | Preuve empirique, validation, score de benchmark (`49/50`)                      |

### Règle DRY des couleurs

Chaque composant déclare sa couleur par une **variable locale CSS** (`--op-c` pour une carte, un en-tête ou un acteur ; `--op-fc` pour un élément de série ; `--op-from` / `--op-to` pour une jonction verticale). Bordures, reflets, fonds dégradés et halos d’icônes se dérivent avec `color-mix(in srgb, var(--op-c) …, transparent)`. Ne pas dupliquer de triplets `rgba(…)` par variante.

---

## 4. Typographie — 100 % monospace, 0 gras

C’est la signature la plus immédiatement reconnaissable de la voix.

- **Famille unique** : `var(--font-mono)` partout dans la planche, sans exception.
- **Graisse unique** : `font-weight: 400` absolu. **Aucun `<strong>`, aucun `<b>`, aucune graisse `500`, `600` ou `700`.** La hiérarchie visuelle vient uniquement de la taille, de la luminosité d’encre (`--op-ink` → `--op-ink-2` → `--op-muted`), de la couleur sémantique et du cadrage.
- **Reset `<code>` unique** : `.op-plate code { padding: 0; border: 0; background: none; font: inherit; color: inherit; }`.

### Échelle typographique

| Taille    | Usage                                                                         |
| --------- | ----------------------------------------------------------------------------- |
| `13 px`   | Score de preuve (`49/50`), `font-variant-numeric: tabular-nums`               |
| `12 px`   | En-têtes de colonnes, noms de commandes (`otto build`), titre de benchmark    |
| `11.5 px` | Fichiers canoniques (`patrimoine.csv`), noms de destinataires                 |
| `11 px`   | Fichiers bruts ERP, verbes d’action (`normalise`, `envoie`)                   |
| `10.5 px` | Règles `avant → après`, métadonnées (`CSV · UTF-8 · Local`), étiquette `auto` |
| `10 px`   | Sous-titres courts (`open code`, `« Zéro doc »`)                              |

### Voix éditoriale dans la planche

- **Zéro phrase complète.** Une planche se lit par substantifs, commandes et transformations, pas par paragraphes.
- **Motif commande** : `<code>commande</code> <span>verbe</span>` sur la première ligne (`otto build normalise`, `otto push envoie`), puis une ligne de métadonnées séparées par des points médians `·` (`HTTPS · API · Full · Delta`).
- **Ne pas remplir le vide.** Si le nom d’une carte suffit (`Claude · ChatGPT · Mistral`, `OpenClaw · Hermes · Pi`), ne pas ajouter de sous-titre redondant.
- **Même vocabulaire que la documentation** : `open code` pour PIERRE, `open source` pour OTTO, `open-weight` pour les modèles, français exact avec accents et guillemets typographiques (`« Zéro doc »`).

---

## 5. Composition, mascottes et symétrie

### Grille et gouttières

- Disposer les étapes en **colonnes flexibles séparées par des gouttières fixes** (`28 px` à `50 px` selon qu’elles accueillent des fibres droites ou un prisme de bifurcation) dans une `grid-template-columns` explicite. Trois colonnes conviennent quand le contrat et son client tiennent dans la même étape (`/otto` + `otto pull`) ; quatre colonnes conviennent quand le circuit a une preuve ou un relais distinct.
- Les colonnes s’étirent à la même hauteur (`align-items: stretch`). Quand une colonne empile plusieurs blocs (ex. schéma + jonction verticale + relais, API + `otto pull`, ou destinataires + jonction + preuve), un conteneur `.op-stack` partage l’espace et la jonction verticale `.op-vdrop` (`flex: 1 1 auto`) absorbe naturellement la hauteur restante.

### Motifs récurrents

- **En-tête de colonne** : un losange optique `6 × 6 px` pivoté à `45°` (`border-radius: 1px`, halo `0 0 10px var(--op-c)`) + libellé en une ligne (`height: 18px`, `margin-bottom: 8px`).
- **Entrées brutes (désordre maîtrisé)** : bordure `dashed`, largeurs légèrement variées (`90–96 %`), faibles rotations (`-1.2°` à `+1°`). À l’émission (`.is-fire`), la bordure passe en `solid`, l’élément se redresse (`translateX(3px) rotate(0deg)`) et s’illumine dans sa teinte `--op-fc`.
- **Mascottes pixel art** : toujours utiliser les sprites maîtres (`./brand/otto.svg`, `./brand/pierre.svg`, etc.) en taille fixe `32 × 32 px` (multiple entier de la grille `16 × 16`), avec une classe unique `.op-sprite` (`image-rendering: pixelated`). Le halo `drop-shadow(0 0 12px color-mix(in srgb, var(--op-c) 90%, transparent))` n’apparaît qu’à l’état `.is-hot` / `.is-on` — jamais de flou permanent sur les pixels au repos.
- **Symétrie entre étapes sœurs** : si un même outil apparaît deux fois dans le flux (`otto build` en Col 2, `otto push` en Col 3, `otto pull` sous `/otto`), son en-tête (sprite `28 × 28`, ligne `commande verbe`, ligne `métadonnées ·`) suit exactement la même géométrie.
- **Table de transformations** : grille 3 colonnes `minmax(0, 1fr) auto minmax(0, 1fr)` (source en teinte chaude alignée à gauche, flèche `→` centrée, cible normalisée en cyan alignée à droite), avec ellipsis sécurisée.
- **Preuve matricielle** : grille de micro-cases carrées (`aspect-ratio: 1`, `border-radius: 1px`, `gap: 3px`) avec paliers d’intensité discrets, case manquante en contour pointillé (`.is-miss`), et vague diagonale lumineuse à la fin du cycle.

### Responsive

- `≤ 1080 px` : grille `2 colonnes` (`gap: 16px`), `.op-rails` et `.op-gap` en `display: none`.
- `≤ 640 px` : `1 colonne`, padding réduit (`16px 14px 18px`).
- Le script détecte l’état mobile **exclusivement** via `getComputedStyle(svg).display === 'none'` — jamais de constante de largeur dupliquée en TypeScript.

---

## 6. Connecteurs photoniques (SVG & jonctions verticales)

### Calque SVG unique

Un seul `<svg aria-hidden="true">` en position absolue (`inset: 0`, `z-index: 3`, `pointer-events: none`, `overflow: visible`) calcule ses tracés sur la géométrie DOM réelle (`getBoundingClientRect` relatif à la scène) et se reconstruit sur `ResizeObserver` ainsi qu’après `document.fonts.ready`.

- **Précision demi-pixel** : aligner les sommets sur `Math.round(v) + 0.5`.
- **Chanfreins à `45°`** (`bevel = 7 px`, plafonné à `36 %` du segment adjacent) : tout coude orthogonal est biseauté façon circuit RF / fibre optique — ni angle dur à `90°`, ni courbe de Bézier molle.
- **4 couches superposées par fibre** :
  1. `op-rail-base` (`1.5 px`, `--op-rail`) — trace permanente au repos ;
  2. `op-rail-glow` (`2 px`, couleur ou gradient `userSpaceOnUse` source → cible) — mise sous tension ;
  3. `op-rail-bloom` (`8.5 px`, filtre `feGaussianBlur stdDeviation="3.8"`) — halo du paquet lumineux ;
  4. `op-rail-flow` (`2.5 px`) — cœur net du paquet lumineux (`stroke-dasharray` / `stroke-dashoffset` partagés avec `bloom`).
- **Comète photonique** : deux cercles blancs `#ffffff` floutés (`stdDeviation="2.8"`), tête `r = 2.3` + traîne `r = 1.3` décalée de `min(12, len * 0.25) px`, déplacés le long de la polyligne chanfreinée (`pointAlong`).
- **Identifiants `<defs>` scopés par instance** (`plateSequence`) pour que plusieurs planches sur une même page ne partagent jamais un même `#id` de filtre ou de gradient.

### Terminaisons typées

Les connecteurs doivent rendre le sens du flux évident **même sur une capture fixe** :

- **Prise émettrice (`portA`)** : anneau `r = 3.4` (`fill: var(--op-bg)`) + broche `r = 1.4`. À l’activation : anneau en couleur source, broche `#ffffff`.
- **Pointe réceptrice (`portB`)** : triangle directionnel `▶` (`6.8 × 6.8 px`, fin contour `--op-bg`). À l’activation : remplissage en couleur cible + **onde circulaire d’accostage** (`r: 3.5 → 12.5`) sur le dernier quart du trajet (`flowT > 0.74`).
- **Prisme de bifurcation `◇`** : losange à double cœur (`r = 7.2` + `r = 2.8`) placé sur tout nœud `1 → N`, déclenchant à l’arrivée du signal une **double onde concentrique** (losange blanc interne `7.5 → 16.5` + cercle teinté externe `8.5 → 20.5`).

### Jonctions verticales intra-colonne (`.op-vdrop`)

Quand un bloc alimente un bloc situé juste en dessous dans la même colonne, ne pas dérouter le SVG à l’extérieur : poser un `.op-vdrop` CSS (`1.5 px` de rail, chevron `7 × 7 px` à `45°`, perle blanche `5 × 5 px` qui descend en fondu sinusoïdal du ton `--op-from` vers `--op-to`).

---

## 7. Chorégraphie, rythme et accessibilité

- **Cycle lent et lisible (`~9–10 s`)** : une seule variable normalisée `u ∈ [0, 1[` pilote toute la scène (`easeInOut` cubique). Les phases se chevauchent de `3–8 %` pour donner la continuité d’un pipeline réel sans jamais allumer toute la planche en même temps.
- **Gel d’inspection au survol** : sur pointeur fin uniquement (`(hover: hover) and (pointer: fine)`), survoler une colonne fige `u` sur la phase démonstrative de cette colonne (`HOVER_PHASES`, une entrée par colonne).
- **Sobriété énergétique** :
  - `IntersectionObserver` (`threshold: 0.04`) suspend la progression hors écran ;
  - `visibilitychange` réinitialise `lastTs` quand l’onglet passe en arrière-plan ;
  - le pas par frame est plafonné à `50 ms` pour éviter tout saut après une mise en veille.
- **`prefers-reduced-motion: reduce`** : aucun `requestAnimationFrame`, aucune comète ni onde ; un rendu statique dédié (`renderReduced()`) laisse les rails à `0.58`, le prisme et les jonctions actifs, et les destinataires immédiatement lisibles. Le score n’apparaît que lorsqu’une preuve mesurée existe.

---

## 8. Discipline de code & contrôle qualité

- **Autonomie totale** : deux fichiers par planche dans `docs/site/plates/<slug>.html` (HTML + `<style>` avec un préfixe CSS propre court de 2–3 lettres) et `docs/site/plates/<slug>.ts` (enregistré dans `docs/site/plates/index.ts`). Zéro librairie d’animation externe.
- **Lean, DRY, zéro legacy** :
  - exprimer en CSS pur tout état qui découle déjà d’un ancêtre actif (ex. `.op-card--otto.is-hot .op-act-build` plutôt qu’un attribut `data-*` et une classe JS redondants) ;
  - ne pas conserver de fonction de teardown morte ni d’attributs numérotés inutilisés sur une page statique ;
  - pré-filtrer une seule fois les collections statiques (ex. exclure la case manquante de la boucle 60 fps).
- **Contrôle obligatoire avant livraison** :
  1. `bun run docs:build` ;
  2. captures réelles via `Bun.WebView` à `1440 px` (plusieurs phases du cycle), `1100 px` et `390 px`, avec vérification DOM automatisée (`boldCount === 0`, `clippedCount === 0`, `svgPaths > 0` sur desktop et `0` sur mobile) et inspection visuelle des PNG ;
  3. portes qualité du monorepo : `bun fmt --check`, `bun lint --report-unused-disable-directives --max-warnings 0`, `bun check`, `bun run --cwd docs lint:docs`, `bun knip`.
