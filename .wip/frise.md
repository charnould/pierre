# FRISE — Parcours locatif, frise 2-swimlanes, ECG financier et synthèse

Spécification produit, design et technique **autoporteuse et directement implémentable** pour faire du module **`about`** (« Retracer une histoire ») un instrument clinique de lecture du parcours client / locataire, et pour ouvrir la frise complète du bail dans les Inspectors des boards métiers.

Cette révision **v2** tire directement les leçons de la première implémentation v1 (capture `BECQUEREL Henri · CLI-0138`) : elle introduit une **grammaire chromatique sémantique calibrée en OKLCH** (dérivée des pigments PIERRE), remplace le rail surchargé par **deux swimlanes synchronisées** (**Vie du bail** + **ECG du solde locataire**), corrige les défauts visuels observés (collisions de règle, chenille d’anneaux ouverts, casse brute, coupe du 3e rail, journal sur-aéré), tout en conservant intact le socle serveur/RBAC/Inspectors déjà livré.

---

## 0. Diagnostic de la v1 (autopsie de la capture `BECQUEREL Henri`)

Sept défauts concrets ont rendu la v1 illisible malgré une base technique solide :

1. **Monochromie excessive (« tout est noir/gris »)** : réclamations, bons de commande, jalons du bail, frais et anneaux ouverts partagent tous la même encre neutre. Impossible d’identifier la nature d’un événement sans promener la souris sur chaque point.
2. **Surcharge dans un seul rail et sparkline écrasée** : la courbe de dette de `14 px` se retrouve coincée sous des points noirs qui la recouvrent, sans ligne de zéro, sans échelle et avec seulement 6 points mensuels.
3. **Collisions sur la règle temporelle haute** : les étiquettes de coupure `// 3 ans`, `// 8 mois`, `// 9 mois` chevauchent les millésimes `Geist Serif` (`2020`, `2022`, `2025`, `2026`) sur la même bande `h-7`.
4. **Chenille d’anneaux ouverts (`OOOO`) contre `Aujourd’hui`** : les objets ouverts s’empilent en billes blanches anonymes sans montrer leur nature ni depuis combien de temps ils traînent.
5. **Coupure du 3e rail et double scroll vertical désynchronisé** : la colonne sticky gauche (`w-56`) et le SVG droit défilent indépendamment, et `max-h-60` tranche le 3e bail (`LOT-0197`) en deux.
6. **Casse brute issue des exports CSV** : `becquerel henri`, `mutation interne`, `plomberie et sanitaires`, `thermic est`, `garage` s’affichent en minuscules brutes.
7. **Journal trop massif** : `ErpTimelineEvent` étire ses cartes `TimelineObject` sur toute la largeur (`1 100 px`) avec un fait par ligne en `text-base`, n’affichant que 2 événements visibles à l’écran.

---

## 1. Vision produit et périmètre

### Le problème métier

En logement social, préparer un appel, une visite ou une commission impose de comprendre en **5 secondes** deux réalités indissociables :

- **Ce qui s’est passé dans la vie du ménage et du logement** (mutations, préavis, réclamations, travaux, échanges PIERRE),
- **Comment le compte locataire a réagi au même moment** (le locataire a-t-il cessé de payer après une fuite non traitée ? la dette est-elle un accident isolé ou une pente continue ?).

### Les deux surfaces livrées

1. **Porte d’entrée `about` — « Retracer une histoire »** (même ID module `about`, même pigment céladon `home-about`, zéro migration RBAC) :
   - Recherche humaine unifiée (**nom du locataire, `id_locataire`, `id_client`, ou `id_lot`** qui renvoie vers l’occupant actuel).
   - **Moniteur clinique à 2 swimlanes synchronisées sur le même axe X** :
     - **Swimlane 1 — Vie du bail** : rails contractuels (mono ou multi-baux avec courbes de mutation), réclamations (garance), travaux (ambre), activités PIERRE (bleu), barres de durée pour les objets encore ouverts, arcs causaux et micro-étiquettes anti-collision.
     - **Swimlane 2 — Solde locataire (ECG)** : courbe continue en escalier / ECG du solde cumulé issue de `comptes`, ancrée sur une ligne de zéro nette (vert de gris quand `<= 0 €`, vermillon + wash `/12` au-dessus de `0 €`), avec épingles sur les incidents comptables (`rejet_paiement`, `frais`, `travaux`, `regularisation_charges`) et **curseur vertical commun** traversant les 2 swimlanes.
   - **Journal `Work feed` antéchronologique compact** (`max-w-3xl` centré quand la synthèse est fermée), synchronisé avec la frise et doté d’actions inline complètes sur `module === 'lease'`.
   - Consignation directe d’un fait (`note` antidatable, `task`, import `.eml`) via `Dialog max-w-2xl`.
   - **Synthèse IA en 1 clic** dans un panneau droit `Resizable`, calée sur le bail/client affiché et la période éventuellement sélectionnée sur la règle.
2. **Inspectors métiers (`RepaymentTenantDrawer`, `TicketReclamationDrawer`)** :
   - Basculeur compact `h-7` **`Ce module` / `Tout le bail`** + lien **`Ouvrir la frise ↗`** en tête de la colonne Historique (`36 rem`), strictement borné à `id_locataire` (RGPD).

### Hors périmètre (tranché)

- Frise multi-locataires d’un `id_lot` ou d’un `id_batiment` _(v2 ultérieure ; taper un `id_lot` propose son occupant actuel)_.
- Refonte `envelop.md` des payloads `activities` _(indépendant)_.
- Rebuild `smolVM` et modification de `GET /timeline` _(inchangé, mono-bail, strictement zéro-PII pour le LLM)_.

---

## 2. Design & UX — Calibré pour la lisibilité immédiate (conforme `desktop/DESIGN.md`)

> **Cap visuel** : _Instrument clinique Apple Premium · Light-only · Stone & palette sémantique mesurée_. Ni monochrome muet, ni sapin de Noël GitKraken : **chaque famille métier a une teinte OKLCH calme, calibrée AA sur `stone-50`, et une forme dédiée**.

### 2.1 Palette sémantique Chronicle (OKLCH, dérivée des pigments PIERRE)

Déclarée en tokens CSS dans `desktop/src/globals.css` (uniquement utilisée dans la surface Chronicle et les pastilles de rappel du journal) :

- **Bail & structure (`--chronicle-lease`)** : `var(--foreground)` (`stone-950`) actif, `var(--muted-foreground)` terminé — rail horizontal, nœuds ronds pleins (`r = 4`), losanges pointillés pour les échéances futures.
- **Réclamations (`--chronicle-claim`)** : `oklch(0.56 0.19 25)` (garance soutenu, filiation `--home-tickets` H 25°) · wash `/12` — pastille ronde garance (`r = 5`) ; si ouverte, **barre de durée garance** de `cree_le` jusqu’à `Aujourd’hui` ; si `integrite_physique === 'menacee'`, double anneau vermillon.
- **Travaux / BDC (`--chronicle-work`)** : `oklch(0.58 0.145 62)` (ambre chaud, filiation `--home-intake` H 55°) · wash `/12` — losange ambre ; si récent ouvert (`< 180 j` ou rattaché à une `claim` ouverte), **barre de durée ambre** jusqu’à `Aujourd’hui` (**jamais** vermillon : règle anti-faux-positifs ERP sur `fin_reelle_le` absente).
- **Activités PIERRE (`--chronicle-activity`)** : `var(--primary)` (`blue-700`, H 255°) · wash `/12` — carré arrondi bleu (notes, tâches, courriels, RCS, plans) ; tâche en retard (`due_date < as_of`) = contour vermillon.
- **ECG Solde sain (`--chronicle-balance-ok`)** : `oklch(0.52 0.125 158)` (vert de gris soutenu, filiation `--home-repayment` H 155°) · wash `/10` — segment de courbe ECG lorsque `balance_eur <= 0`.
- **ECG Dette & signaux haute confiance (`var(--destructive)`)** : `red-700` · wash `/12` — segment de courbe ECG + remplissage sous la courbe au-dessus de `0 €`, rejets de prélèvement (`ledger.payment_rejected`), frais contentieux (`ledger.fee`), OSDT (`still_occupying`), `communication.sent` en échec (`delivery_status === 'failed'`).

**Contraste & accessibilité** : toutes les teintes d’encre sémantiques ont une clarté OKLCH `L ∈ [0.50 ; 0.58]` (contraste `>= 4.5:1` sur `stone-50`), et chaque famille combine **couleur + forme géométrique distincte** (accessibilité daltonisme). Les filtres de la micro-barre portent chacun une pastille `size-2` de leur couleur : **la barre de filtres fait office de légende** sans boîte supplémentaire.

### 2.2 Architecture 2 Swimlanes (simplification radicale)

Finies les 3 micro-pistes tassées et la micro-sparkline recouverte par des points. La strate cartographique se compose de **2 swimlanes alignées sur le même axe X** et d’une **règle temporelle dédiée** :

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ BARRE HAUTE (h-9, border-b border-border/60, px-4)                                       │
│ [ Henri Becquerel · CLI-0138 · 3 baux  ▾ ]                [ + Événement ]  [ ★ Synthèse ]│
├─────────────────────────┬────────────────────────────────────────────────────────────────┤
│ RÈGLE (h-7, sans texte  │  2020          2022             2025          2026     ┆ 2027  │
│ de coupure dessus !)    │  (Geist Serif 16–18px, écart min 72 px garanti)        ┆       │
├─────────────────────────┼────────────────────────────────────────────────────────┼───────┤
│ SWIMLANE 1 — VIE DU BAIL (un seul scroll vertical commun gauche+droite si > 3 baux)      │
│                         │                                                        ┆       │
│ LOT-0066 · T3           │ ●━━●──[ // 3 ans ]──●━◆━━●─╮                           ┆       │
│ LOC-0673 · Terminé      │       (sur le rail)        ╰─ Mutation interne         ┆       │
│ ─────────────────────── │ ──────────────────────────╭─────────────────────────── ┼ ───── │
│ LOT-0186 · T3      [●]  │                           ●━━●━━━●━◆━━━■━━━[●══════════┆]┄┄◇   │
│ LOC-0138 · En préavis   │                                  │         Fuite cuis. ┆Fin    │
│ 2 ouv.                  │                                  │         [◆══════════┆]23/01 │
│ ─────────────────────── │ ─────────────────────────────────┼──────────────────── ┼ ───── │
│ LOT-0197 · Garage       │                                  │   ●━━━━━━━━●━━━━━━━ ┆       │
│ LOC-0139 · Actif        │                                  │   Serrure box       ┆       │
├─────────────────────────┼──────────────────────────────────┼─────────────────────┼───────┤
│ SWIMLANE 2 — SOLDE (ECG)│  2 400 €                         │             ╭──●────┆       │
│ Solde · LOC-0138        │                                  │         ╭───╯Rejet  ┆       │
│ 2 331,99 €  ↗           │  1 200 €                         ▼   ╭─────╯           ┆       │
│ (suit le bail en focus) │                                 +308€╯  [wash red /12] ┆       │
│                         │      0 € ─●───●───●───●───●───●──┴─────────────────────┼────── │
├─────────────────────────┴────────────────────────────────────────────────────────┴───────┤
│ HUD CURSEUR (h-6, visible au survol) : 15/10/2026 · Solde exigible 1 680,50 € · +308,09 €│
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ MICRO-BARRE (h-7, border-y border-border/60, px-4)                                       │
│ [Tous] [Ouverts (2)] [● Bail] [● Réclamations] [◆ Travaux] [■ Activités]                 │
│                                                  [ Compact | Chronologique ] [ Auj. ]    │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ STRATE BASSE — Journal Work feed compact (max-w-3xl centré) | Panneau Synthèse 1 clic    │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Règles précises des 2 swimlanes

1. **Hauteurs intrinsèques calibrées pour `1100 × 720` (jamais de rail coupé !)**
   - **Règle temporelle** : `28 px` (`h-7`).
   - **Swimlane 1 (Vie du bail)** :
     - 1 bail : `88 px`.
     - 2 baux : `2 × 68 px = 136 px`.
     - 3 baux : `3 × 62 px = 186 px` (**les 3 baux tiennent intégralement sans scroll ni coupure !**).
     - 4 baux et plus : plafonnée à `216 px` dans **un seul conteneur `overflow-y-auto` partagé** entre les cartouches `w-56` et les rails SVG (synchronisation verticale 100 % verrouillée, zéro dérive).
   - **Swimlane 2 (ECG Solde locataire)** — affichée uniquement si `can_view_ledger === true` :
     - Hauteur fixe `84 px` (dont `12 px` marge haute, `56 px` zone ECG avec ligne `0 €` nette, `16 px` marge basse).
     - **Cible de l’ECG** : suit le **bail en focus** (`focusedLeaseId`), ou par défaut le **bail actif principal** (logement actif le plus récent) quand tous les baux sont affichés. Cliquer un autre cartouche de bail bascule instantanément l’ECG sur ce bail et met en évidence son rail.
     - **Tracé ECG en escalier (`step-after`)** : fidèle à la réalité comptable (le solde saute au jour exact d’exigibilité du loyer, redescend au jour exact du paiement/APL, remonte brutalement sur un `rejet_paiement` ou une `travaux` refacturée).
     - **Bicolore sur la ligne `0 €`** : segment et wash en `--chronicle-balance-ok` (`<= 0 €`), segment et wash `destructive/12` dès que `balance_eur > 0 €`.
     - **Échelle Y sobre** dans la zone gauche de l’ECG (`max €`, `0 €`, et `min €` si créditeur), plus montant courant + flèche de tendance (`MoveUpRight` / `MoveDownRight` / `Minus`).
     - **Épingles financières directement sur l’ECG** : `rejet_paiement` (point vermillon + label court), `travaux` (point ambre/vermillon `+308 €`), `frais` (`+145 €`), `regularisation_charges` (`+88 €`).
   - **Micro-barre** : `28 px` (`h-7`).
   - Total sur 1 bail = `28 + 88 + 84 + 28 = 228 px` (sur 3 baux = `326 px`), laissant toujours **50 à 65 % de la hauteur utile** au journal et à la synthèse.

2. **Fin des collisions : 4 règles géométriques strictes**
   - **Règle temporelle pure** : aucun texte `// X mois` n’est rendu dans la règle `h-7`. Seuls les millésimes (`Geist Serif`, `16 px` regular, `muted-foreground/60`) y figurent, filtrés par un écart horizontal minimum strict `MIN_YEAR_TICK_GAP = 72 px` (et complétés par les mois abrégés `Jan`, `Avr`, `Juil`, `Oct` lorsque l’échelle offre `>= 56 px` par trimestre).
   - **Coupures de silence sur le rail** : en mode `Compact`, chaque coupure `> 90 jours` est matérialisée par une **pill centrée directement sur la ligne du rail** (`// 3 ans`, `10 px`, fond `bg-background`, filet `border-border/60`) — zéro chevauchement avec la règle.
   - **Équilibre visuel du mode `Compact`** : chaque intervalle actif reçoit une largeur bornée `[16 px ; 96 px]` proportionnelle à sa durée plafonnée, garantissant de l’air autour d’`Aujourd’hui` et des événements récents.
   - **Barres de durée pour les objets ouverts (fin de la chenille `OOOO`)** :
     - Une `claim` ouverte se place à sa vraie date `cree_le` et prolonge un **ruban actif garance** (`height = 6 px`, `rx = 3`, wash `/20` + bordure garance + point final contre `Aujourd’hui`). Si plusieurs objets ouverts coexistent sur le même rail, ils s’empilent sur 2 sous-lignes propres (`y - 18` et `y - 8`) — **zéro chevauchement**.
     - Un `work_order` récent ouvert (`< 180 j` ou rattaché à une `claim` ouverte) trace son **ruban actif ambre** de `cree_le` jusqu’à `Aujourd’hui` (jamais vermillon).
     - Une `task` ouverte trace un trait pointillé bleu de sa création jusqu’à `due_date` (contour vermillon si en retard).
     - **Règle d’intégrité bail terminé** : un bail `ended` (non OSDT) n’affiche jamais d’anneau ouvert fantôme pour une `deadline` ou un vieux `work_order` sans `fin_reelle_le` (> 180 j).

3. **Micro-étiquettes directes + Arcs causaux inter-swimlanes + Curseur clinique**
   - **Étiquettes directes anti-collision** : un algorithme glouton (`greedy X-interval placement`, marge `12 px`) affiche automatiquement un label court (`10–11 px`) sur les événements les plus informatifs (priorité : alerte critique > objet ouvert > mutation > incident financier > réclamation > travaux > activité), sans jamais superposer deux textes.
   - **Arcs causaux qui relient les 2 swimlanes** :
     - `claim (garance)` → `work_order (ambre)` : arc courbe dans la Swimlane 1.
     - `work_order (ambre, Swimlane 1)` → `ledger.tenant_repair_charge (marche ECG, Swimlane 2)` : **lien vertical pointillé qui descend de la Swimlane 1 jusqu’au saut exact sur la courbe ECG** ! Au survol d’un des 3 nœuds, toute la chaîne causale s’illumine ensemble.
   - **Curseur vertical unifié (crosshair)** : au survol de la cartographie (Swimlane 1 ou Swimlane 2), un fin filet vertical traverse les deux swimlanes et met à jour un **bandeau de lecture instantanée** (`h-6`, fixe, zéro tooltip flottant qui masque les nœuds) : `JJ/MM/AAAA · Événement (si survolé) · Solde exigible à cette date : X XXX,XX €`.

4. **Normalisation typographique de la donnée ERP (fin de la casse brute)**
   - Helper pur `formatHumanEntityLabel()` appliqué à l’affichage (sans modifier les IDs ni les données stockées) :
     - Noms propres (`nom_locataire`, `nom_prestataire`) : Title Case respectant particules/tirets (`becquerel henri` → `Becquerel Henri`, `thermic est` → `Thermic Est`).
     - Libellés métier (`motif_fin_bail`, `libelle_corps_etat`, `nature_du_lot`, `prestations`) : majuscule initiale (`mutation interne` → `Mutation interne`, `plomberie et sanitaires` → `Plomberie et sanitaires`, `garage` → `Garage`).

5. **Journal `Work feed` compact, scannable et relié par la couleur**
   - **Colonne de lecture bornée** : `max-w-3xl` centré (`mx-auto w-full max-w-3xl`) lorsque la synthèse est fermée, pleine largeur de pane lorsque le split `55 / 45` est ouvert. Plus de boîte blanche étirée à 1 200 px.
   - **Densité maîtrisée dans `ErpTimelineEvent`** :
     - En-tête : date `tabular-nums` + pastille couleur `size-2` de la famille (`garance` Réclamations, `ambre` Travaux, `encre` Bail, `vert/vermillon` Compte, `bleu` Activités) + `Domaine · Réf`.
     - Corps compact : métadonnées ERP regroupées en **ligne synthétique `flex-wrap` séparée par `·`** (ex. `Thermic Est · 420,00 € HT · 06/12 → 13/12/2026 · REC-2026-0243`) au lieu d’une pile verticale de 6 paragraphes `text-base`, réservant `TimelineQuote` aux vrais messages humains (`claim.message`, notes, courriels). On lit ainsi **6 à 8 entrées sans scroller**.
   - **Synchronisation calme** : survol d’une ligne du journal → place le curseur vertical unifié sur la frise (sans scroll forcé) ; clic sur la date → centre la frise sur le nœud ; clic sur un nœud/barre/épingle ECG → scrolle le journal jusqu’à l’entrée correspondante avec highlight `Work feed` (`bg-muted`).

---

### 2.3 Anatomie des autres états (inchangés dans leur contrat)

- **État vide (`ChronicleSearchEmpty`)** : invite Geist Serif `text-2xl` centrée + `InputGroup` `max-w-lg` (debounce 150 ms, `↑`/`↓`/`Entrée`) + alerte tables manquantes + 5 derniers dossiers consultés.
- **Barre haute (`h-9`)** : identité cliquable (Title Case, Popover recherche rapide + `more_leases`) à gauche ; `+ Événement` (`outline`) + `Synthèse` (unique primaire, ou `Synthétiser la plage` / `Masquer la synthèse`) à droite.
- **Micro-barre (`h-7`)** :
  - Gauche : `[Tous]` · `[Ouverts (N)]` (si `N > 0`) · `[● Bail]` · `[● Réclamations]` · `[◆ Travaux]` · `[■ Activités]` (chaque bouton porte sa pastille colorée de 8 px) + chip effaçable de plage sélectionnée (`01/2025 → 06/2026 ×`).
  - Droite : `[Compact | Chronologique]` + `[Aujourd’hui]`.
- **Action « Ajouter un événement » (`Dialog max-w-2xl`)** : 3 onglets (`Note` antidatable avec `@mentions`, `Tâche`, `Importer un courriel (.eml)`), sélecteur de bail si `> 1` bail.
- **Panneau Synthèse IA (1 clic)** : split `Resizable` droit (`45 %` par défaut, persisté dans `uiSettings.workflow.aboutOutputSplit`), stream immédiat sur le périmètre affiché, disclosure repliée `Affiner` (`Date début` / `Date fin` synchronisées avec la règle, `Contexte additionnel`, `Pièces jointes`, `Regénérer`), `AgentWorkTrace` + `GeneratedMarkdown` + `Copier`.

### 2.4 Mises à jour dans `desktop/DESIGN.md`

- Mettre à jour `§ 2 Chronicle` pour documenter l’architecture à **2 swimlanes synchronisées** (Vie du bail + ECG Solde locataire) et la **colonne de lecture `max-w-3xl`** du journal.
- Mettre à jour `§ 12 Cartographie Chronicle` pour autoriser explicitement les **4 tokens sémantiques Chronicle en OKLCH** (`--chronicle-claim`, `--chronicle-work`, `--chronicle-activity`, `--chronicle-balance-ok`) déclarés dans `desktop/src/globals.css` (dérivés des pigments métiers existants, contraste AA sur `stone-50`, couplés à des formes distinctes).

---

## 3. Inspectors (`Ce module` / `Tout le bail`)

Contrat inchangé et livré :

- Barre sobre `h-7` en tête de la colonne Historique (`36 rem`, strictement hors header) dans `RepaymentTenantDrawer` (`Impayés` / `Tout le bail`) et `TicketReclamationDrawer` (`Cette réclamation` / `Tout le bail`, masquée si `id_locataire` absent), accompagnée de `Ouvrir la frise ↗`.
- Mémorisation par module dans `uiSettings.inspectorTimelineScope` (défaut `module`).
- Déduplication exacte par `activity_id` (et `id_ecriture` en Impayés), préservant les activités PIERRE des autres réclamations du même locataire.
- RGPD : strictement borné à `id_locataire`, jamais `id_lot`.

---

## 4. Architecture technique & Contrats exacts

### 4.1 Séparation stricte LLM (`GET /timeline`) vs Desktop (`GET /timeline/search`, `GET /timeline/view`)

```
smolVM (Bearer token) ──▶ GET /timeline?id_locataire=<id>[&ledger=0|1]
                            └─ STRICTEMENT zéro-PII, mono-bail, inchangé

Desktop (session cookie) ─▶ GET /timeline/search?q=<texte>
                         ─▶ GET /timeline/view?id_locataire=<id> | ?id_client=<id>
                            └─ 1 transaction WAL : getTimeline() + nom_locataire + patrimoine
                               + { module, activity_id } + balance_series (ECG complet)
```

### 4.2 Ajout Desktop pour l’ECG financier : `balance_series` sur `DesktopLeaseTimeline`

Dans [`shared/timeline.ts`](shared/timeline.ts) et [`server/utils/timeline-desktop.ts`](server/utils/timeline-desktop.ts) (strictement hors `GET /timeline` LLM) :

```ts
export type BalanceSeriesMarker = {
  type:
    | 'ledger.payment_rejected'
    | 'ledger.fee'
    | 'ledger.charges_regularization'
    | 'ledger.tenant_repair_charge'
    | 'ledger.deposit_settlement'
  ref: string
  amount_eur: number
  id_travaux?: string
  sous_categorie?: string
}

export type BalanceSeriesPoint = {
  date: string // YYYY-MM-DD (exigible_le)
  balance_eur: number // solde cumulé exact (calculé en centimes entiers) à fin de journée
  delta_eur: number // variation nette du jour
  markers?: BalanceSeriesMarker[] // présents uniquement les jours d’événements saillants
}

export type DesktopLeaseTimeline = Omit<TimelineResult, 'events'> & {
  nom_locataire?: string
  type_titulaire?: string
  balance_series?: BalanceSeriesPoint[] // présent uniquement si can_view_ledger === true
  events: DesktopTimelineEvent[]
}
```

**Requête SQL unique par bail (index `idx_comptes_locataire_date`, < 0.2 ms)** :

- Lit `(exigible_le, amount_cents, categorie, id_ecriture, id_travaux, sous_categorie)` pour `id_locataire = ? AND exigible_le > '' AND exigible_le <= ?` trié par `exigible_le ASC, id_ecriture ASC`.
- Agrège en mémoire par date civile `YYYY-MM-DD` en centimes entiers (`runningCents += cents`), attache `markers` sur les 5 catégories saillantes, et renvoie `balance_series`.
- **Résultat** : la courbe ECG reflète au centime près et au jour près chaque quittancement, chaque paiement, chaque APL, chaque rejet, chaque frais et chaque refacturation travaux, avec un solde final rigoureusement égal à `lease.balance_due_eur`.

### 4.3 Contrats déjà livrés et conservés

- **`GET /timeline/search?q=<texte>`** : recherche unifiée (`id_locataire`, `id_client`, `nom_locataire`, `id_lot` → occupant actuel, `adresse`/`nom_residence`), 10 résultats max, `available_tables`.
- **`GET /timeline/view`** : 1 transaction WAL `BEGIN DEFERRED`, `MAX_CLIENT_LEASES = 10` + `more_leases`, enrichissement `patrimoine`, RBAC `repayment` et `activityContextsForUser`.
- **Contexte `'lease'` & antidatage** : `'lease'` dans `ACTIVITY_CONTEXTS`, lecture/interaction pour tout utilisateur authentifié, création réservée à `about | repayment | tickets`, `occurredAt <= now` uniquement sur `type === 'note'`.
- **Routage `ActivityTarget`** : `{ view: 'about', id_locataire, activityId? }` depuis Accueil, Inbox et Tâches.
- **Contrat Synthèse IA** : `({ id_locataire } | { id_client }) & { date_from?, date_to?, context? }` (`YYYY-MM-DD`, `date_from <= date_to`).

---

## 5. Moteur de projection 2-swimlanes pur (`project-chronicle.ts`)

Module pur sans React ni DOM (`desktop/src/features/about/lib/project-chronicle.ts`), couvert par tests unitaires :

1. **Axe X commun aux 2 swimlanes (`compact` vs `chronological`)** :
   - Collecte les dates de tous les événements affichés, de la `balance_series` du bail ECG actif, d’`as_of`, et des échéances futures.
   - En mode **`compact`** : tout silence `> 90 jours` sans événement de Swimlane 1 se replie en un segment fixe (`48 px`) portant `{ kind: 'gap', days, label }`. Les intervalles actifs utilisent une largeur bornée `[16 px ; 96 px]` pour préserver la lisibilité autour d’`Aujourd’hui`.
   - En mode **`chronological`** : échelle linéaire proportionnelle continue (`28 px/mois`, ou `110 px/mois` si parcours `< 6 mois`).
   - Fonctions pures `xForDate(iso)` et `dateForX(x)` strictement partagées par la règle, la Swimlane 1 et la Swimlane 2.
2. **Règle temporelle sans collision (`yearTicks` + `monthTicks`)** :
   - Filtre les repères pour garantir `tick[i].x - tick[i-1].x >= 72 px`.
   - N’injecte **aucun** label `// X mois` dans la règle (les coupures sont projetées sur les rails de la Swimlane 1).
3. **Swimlane 1 — Vie du bail (`rails`, `nodes`, `openBars`, `transitions`, `inlineLabels`)** :
   - **Catégories colorées & formes** : `lease` (encre, cercle), `claim` (garance, cercle `r=5`), `work_order` (ambre, losange), `activity` (bleu PIERRE, carré arrondi), `critical` (vermillon : `integrite_physique = menacee`, échec d’envoi, tâche en retard, OSDT).
   - **Barres de durée ouvertes (`openBars`)** : chaque `claim` ouverte ou `work_order` récent ouvert (`< 180 j` ou rattaché à une `claim` ouverte) génère une barre `[startX, asOfX]` sur une piste anti-collision (piste haute `y - 18` puis `y - 8`), éliminant la chenille `OOOO`. Un bail `ended` non OSDT filtre tout faux ouvert résiduel.
   - **Transitions Git-Tree HLM** : courbe Bézier cubique entre deux baux consécutifs sur lots distincts si `|B.debut - A.fin| <= 90 j` ou motif `/mutat|relog|echang|transfert/i` ; rails parallèles indépendants sinon.
   - **Clustering journalier** : fusion `< 10 px` sur même rail et même famille (ou cluster mixte portant le compteur `N` et la teinte prioritaire).
   - **Micro-étiquettes gloutonnes (`inlineLabels`)** : attribue des libellés courts (max 18 car.) aux nœuds prioritaires si l’intervalle `[x - w/2, x + w/2]` est libre avec une marge de `12 px`.
4. **Swimlane 2 — ECG financier (`ecg`)** :
   - Projetée pour le bail ECG actif (`focusedLeaseId ?? bail actif principal`).
   - Calcule `minEur` (`<= 0`), `maxEur` (`>= 0`), `zeroY`, le chemin en escalier `step-after` découpé en **segments sains (`<= 0 €`, `--chronicle-balance-ok`)** et **segments débiteurs (`> 0 €`, `destructive` + polygone de wash `destructive/12` jusqu’à `zeroY`)**, les graduations Y (`max`, `0 €`, `min` si `< 0`), les épingles d’incidents financiers (`markers`) et la fonction pure `balanceAtDate(iso)` pour le curseur vertical unifié.
5. **Arcs causaux intra- et inter-swimlanes (`causalLinks`)** :
   - `claim → work_order` : courbe dans Swimlane 1.
   - `work_order (Swimlane 1) → marker ledger.tenant_repair_charge (Swimlane 2 ECG)` : connecteur vertical inter-swimlanes qui descend du bon de commande jusqu’au saut exact sur la courbe ECG.

---

## 6. Plan d’implémentation vérifiable (évolution v1 → v2)

1. **Données ECG serveur (`shared/timeline.ts`, `server/utils/timeline-desktop.ts`)**
   - Ajouter `BalanceSeriesPoint` / `BalanceSeriesMarker` et la requête SQL unique `queryLeaseBalanceSeries()` dans `getDesktopTimelineView()` (uniquement si `includeLedger === true`, zéro impact sur `GET /timeline`).
   - → **verify** : `bun test --cwd server tests/unit/routes/timeline-desktop.test.ts tests/unit/routes/timeline.test.ts`.
2. **Tokens sémantiques & Design System (`desktop/src/globals.css`, `desktop/DESIGN.md`)**
   - Ajouter les 4 tokens OKLCH `--chronicle-claim`, `--chronicle-work`, `--chronicle-activity`, `--chronicle-balance-ok` dans `globals.css` (+ `@theme inline`).
   - Mettre à jour `desktop/DESIGN.md` (§ 2 `Chronicle` 2-swimlanes + § 12 exception `Cartographie Chronicle`).
   - → **verify** : `bun test config/checks/design-system-primitives.test.ts` + `bun oxlint`.
3. **Moteur pur 2-swimlanes & formatage humain (`project-chronicle.ts`, `erp-event-format.ts`)**
   - Implémenter `formatHumanEntityLabel()` (Title Case noms propres / prestataires, majuscule initiale libellés).
   - Refondre `project-chronicle.ts` : règle anti-collision (`>= 72 px`), coupures sur rail, barres de durée ouvertes (`openBars`), étiquettes gloutonnes (`inlineLabels`), projection ECG `step-after` bicolore + `balanceAtDate()`, arcs causaux inter-swimlanes.
   - → **verify** : `bun test --cwd desktop src/features/about/lib/project-chronicle.test.ts`.
4. **Rendu 2-swimlanes & Journal compact (`ChronicleMap.tsx`, `ErpTimelineEvent.tsx`, `ChronicleJournal.tsx`, `AboutView.tsx`)**
   - Refondre `ChronicleMap.tsx` : 1 seul conteneur vertical synchronisé gauche/droite (3 baux visibles sans coupe), Swimlane 1 colorée + barres ouvertes + étiquettes directes, Swimlane 2 ECG complète avec ligne `0 €` + échelle Y + épingles, curseur vertical unifié + bandeau HUD `h-6`, micro-barre avec pastilles colorées (`Bail`, `Réclamations`, `Travaux`, `Activités`).
   - Compacter `ErpTimelineEvent.tsx` (ligne de métadonnées dense + pastille couleur domaine + casse normalisée) et borner le journal à `max-w-3xl` centré quand la synthèse est fermée.
   - → **verify** : `bun fmt --check && bun oxlint && bun check && bun knip && bun run test:desktop && bun run test:server`.
