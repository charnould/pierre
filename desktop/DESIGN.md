# PIERRE — Design system

Apple Premium. Cubique dans l’outil. Accueil : métiers, travail personnel.

PIERRE n’est pas un dashboard SaaS. C’est un outil de travail intelligent. shadcn/ui est une collection de primitives techniques, pas une direction artistique. Si un écran est seulement _propre_, il n’est pas fini.

```
Tokens → Primitives (ui/* owned) → Patterns → Page types → Pages
```

**PAGE TYPE → PATTERNS → PRIMITIVES. Jamais l’inverse.**

Une page n’invente ni couleur, ni radius, ni hauteur de contrôle. Si ça manque : token, ou édition de la primitive. Jamais un wrapper. Jamais une variante de plus. Si un cas ne rentre pas dans ce contrat : s’arrêter et le signaler.

### Delta registre shadcn

`src/shared/components/ui/*` suit le registre shadcn `base-nova`. Après un `shadcn add --diff`,
la version du registre est la base ; aucun ancien fichier n’est restauré en bloc.

Le delta Pierre autorisé est limité à : light-only, contrôles `h-8` et chrome `h-7`, géométrie
Electron sous la TitleBar, Drawers Inspector/Activity, Empty Lucide 32 sans wash, Field
12/16, avatars Inspector `xs`, labels accessibles des Sliders et DatePicker local
`YYYY-MM-DD`, et surfaces d’export limitées aux usages réels de l’application. Toute autre
divergence doit être justifiée dans ce document ou supprimée.

### Contrat nominal des primitives

Une feature peut positionner une primitive (`layout`) mais ne redéfinit pas son apparence. Couleur,
espacement interne, typographie, radius, bord, ombre et états visuels utilisent d’abord l’API
générique du registre. Un seul caller ne crée ni taille, ni variante, ni prop comportementale.

`Button` et `Badge` sont les primitives du formulaire structuré (`prototypes/plan-apurement`).
`Badge` n’a pas de taille dédiée ni de couleur de donnée. La palette des initiales d’avatar vit
uniquement en CSS ; TypeScript ne calcule que son index déterministe.

Les exceptions exactes de `bunfig.toml` (`[[lint.overrides]]`) couvrent seulement une géométrie locale hors
échelle ou une dimension calculée à l’exécution. Elles autorisent la déclaration Tailwind ou
`style` au caller ; elles ne sont ni des tokens, ni un précédent pour étendre une primitive.
`bun lint` refuse aussi les couleurs hors thème, y compris `white` et `black`.
`config/checks/design-system-primitives.test.ts` refuse un import direct de Base UI hors de
`shared/components/ui` et `shared/components/reui`, et un contrôle HTML brut hors des cas nommés
à la section 12.

---

## 1. Philosophie

Loi : **cubique** dans l’outil. 90°. Une matière. Joints 1 px. Radius 8 px (`rounded-md`). Pas une scène. Pas une tuile.

Premium = réduction, cohérence, densité maîtrisée, absence de bruit. Pas luxe. Pas glass. Pas vitrine.

- Hiérarchie plutôt que décoration
- Whitespace plutôt que filets répétés
- Typographie plutôt que couleur
- Surfaces sémantiques plutôt que fonds arbitraires
- Cards pour un domaine, pas pour décorer
- Divulgation progressive plutôt que tout montrer
- Les contrôles disparaissent jusqu’au besoin

Hiérarchie, dans cet ordre : typographie → espacement → surface → densité → position → contraste. Ensuite seulement : filet, couleur, ombre.

---

## 2. Page types

Chaque vue React appartient à **exactement un** type. Les overlays ne sont pas des page types.

| Vue            | Type        |
| -------------- | ----------- |
| Accueil        | Home        |
| Réclamations   | Board       |
| Impayés        | Board       |
| Rapports       | Directory   |
| Formulaires    | Directory   |
| Campagnes      | Directory   |
| Dossiers       | Split       |
| Paramètres     | Document    |
| Administration | Document    |
| Login          | Login       |
| Assurances     | Board       |
| Relocation     | Board       |
| Attributions   | Placeholder |
| Ventes         | Placeholder |

### Home

L’accueil ouvre les métiers et montre le travail personnel. On fait dans l’Inspector ou le board. Pas un Board, pas un Document. Pas de h1, pas de compagnon. Canvas : `bg-background`, `px-8 py-6 xl:px-12`, contenu `max-w-7xl` centré, rythme `gap-6`, ancré en haut.

**Bande 1 — Salut.** Une seule lecture, de haut en bas : salut (Geist Serif 48), puis question « Que souhaitez-vous faire {moment} ? » (Geist Serif 30, `text-muted-foreground`). Les deux lignes sont tirées à l’ouverture, jamais selon l’heure, et tronquées si besoin. Ni date, ni compteur, ni champ : la réponse se donne dans le composer flottant, toujours visible ici, à 16 du bas. Le contenu garde 96 libres en bas pour ne rien laisser dessous.

**Bande 2 — Portes métiers.** Une par module du compte, sans `about`, ouvert par le composer flottant. Aucune porte, aucune `nav`. `nav` « Métiers » (`grid-cols-4 gap-3`). `HomeDoor` : format paysage compact (`min-h-28 px-4 py-3 rounded-md gap-1`), icône 20 (`size-5`) au-dessus alignée à gauche, puis `PANEL_IDENTITY[entry].label` (Geist Sans 16/24 medium), puis bénéfice concret Geist Serif 14/20 (`line-clamp-3`) dessous. Même dégradé `160deg`, seule la teinte change ; une encre sombre et des pigments pop. Le survol suit le pattern « Porte métier » de la section Animations.

**Bande 3 — Espace de travail (`HomeWorkColumns`).** Deux cadres bordés côte à côte (`grid-cols-1 lg:grid-cols-2 gap-4 items-start`, chacun `bg-background border border-border rounded-md` sans ombre, en-tête `h-11 border-b border-border px-3`), duo `Inter + Merriweather` cantonné à `[data-work-feed]`. Cadre gauche (actionnable) : trois onglets pleins `TabsList variant="default"` sans compteur de retard — **`Notifications`** (`Tout lu` ghost en en-tête, `Tout lu` par jour au survol, `✓ Lu` ghost par ligne) | **`Todos`** (groupées par date civile d’échéance, Horizon Line `• ──── Aujourd’hui` si retard, coche carrée 16 px 1 clic + section repliable `Terminées`) | **`Todos déléguées`** (même grammaire, checkbox muette, `PersonChip` délégataire après `DossierChip`, barre de filtre collaborateur unifiée). Cadre droit (flux calme permanent) : **`Équipe`** sans onglets (`Équipe` + `<ActivityScopeControls>`), groupée par date civile puis par acteur avec tiret demi-cadratin `–`, reculée par un voile papier uniforme `stone-50` (`[data-wf-ambient]` `::after` à 53 % `--background`, levé sur `:hover` / `:focus-within`). Le vide utilise `Empty` canonique (« Tout est à jour. »).

### Board

Réclamations (baseline canonique), Impayés, Relocation et Assurances uniquement. Flush. Une seule barre haute `h-10` hors du scroll : à gauche, onglets horizontaux par panier ou phase avec compteurs (`Tabs`, onglet actif en pill `bg-muted text-foreground`, inactifs `text-muted-foreground` ; sur Relocation, l’onglet par défaut `En cours` s’affiche toujours en premier suivi des éventuels `buckets` configurés ; sur Assurances, trois onglets : `Anomalies` (`a_valider` + `coordonnees_a_corriger`), `Workflow automatique en cours` (`en_cours`), et `Récemment renouvelé` (`renouvele_auto` + `renouvele_humain`)) ; à droite, l’indicateur de contexte (`1–150 / 244` + `<` `>` sur Réclamations, `N dossiers · X €` sur Impayés, `N lots · X €` sur Relocation, `N baux` sur Assurances), puis les actions unifiées (`Effacer les filtres` uniquement si actif, `Effacer les tris` uniquement si tri manuel actif, `Colonnes`, `Actualiser`, et `+ Créer un dossier` sur Impayés). Un seul tableau plein cadre occupe toute la hauteur restante jusqu’en bas de fenêtre, sans barre inférieure. Au chargement initial, un `BoardTableSkeleton` partagé (primitives `Table` + `Skeleton`) remplace tout texte « Chargement… ». Pas de Card shell. Pas de h1 de page. Pas de KPI cards.

Le Board occupe toute la largeur et toute la hauteur sous la TitleBar. Un seul scroll vertical, borné par ce canvas. La DualTable remplit au minimum cette largeur : les colonnes gardent leur largeur configurée, s’étirent quand la fenêtre est plus large, et défilent horizontalement dans la table quand elle est plus étroite. Le thead colle en haut du scroll. Un formulaire structuré ne reprend pas cette surface : il reste dans son propre scroll, centré en `max-w-document` (68 rem).

Les quatre Boards (Réclamations, Impayés, Relocation et Assurances) partagent une unique colonne `Checkbox` verrouillée et épinglée à gauche (`44 px`), avec case d’en-tête (`indeterminate` / `checked` sur la vue courante), sélection de plage par `Shift+Clic`, et pastille non-lue intégrée dans sa marge gauche (`[•  ☐]`). Cocher sélectionne la ligne ; cliquer le reste de la ligne ouvre l’Inspector, même pendant une sélection. La sélection est manuelle et traverse les onglets et la pagination. Dès qu’une ligne est cochée, un dock flottant sombre bas-centre (`FloatingSelectionDock`, `bg-foreground text-background rounded-xl shadow-float`, séparateur `<Separator orientation="vertical" />`, la barre haute restant immobile) affiche le compteur, `×` pour désélectionner et les accès directs aux actions de masse (`Panier` / `Phase` — masqué sur Assurances et sur Relocation tant qu’aucun panier supplémentaire n’est configuré —, `Tags`, `Demander pour chaque dossier`), qui ouvrent le Dialog `max-w-2xl` pré-positionné. Les en-têtes de colonnes affichent le nom brut en base de données (`snake_case`, aux seules exceptions documentées §12 : `vac/j` et `vac/e` sur Relocation, `exp/j` sur Assurances). Un écran de relecture collective resterait un canvas plein.

**Ne pas étendre DualTable** à Rapports, Utilisateurs, Encyclopédie ou à d’autres collections Directory.

### Split

Dossiers. Un dossier en pleine page, en lecture seule. Trois colonnes, bornées à 96 rem : fiche (`w-80`, fixe) | historique | agent. La limite entre les deux dernières se déplace.

### Document

Paramètres, Administration et le paramétrage. Login n’en est pas. Paramètres, session ouverte, a une carte `MORSE` : activation, microphone, confidentialité du système, test de deux secondes, raccourci et appuyer pour parler. Le modèle n’est pas choisi ici. Si l’utilisateur a accès au module Relocation, Paramètres propose également une carte `Relocation` (étape masquable Visite-conseil, affichage et format des dates dans les frises `JJ/MM` ou `JJ/MM/AA`, et seuils personnels d’alerte `vac/j` et `vac/e`). Si l’utilisateur a accès au module Assurances, Paramètres propose une carte `Assurances` (affichage et format des dates dans la frise `workflow` `JJ/MM` ou `JJ/MM/AA` via `TimelineDateFormatFields` partagé, et seuils personnels d’alerte `exp/j`).

### Formulaire structuré

Contrat des pages de saisie denses : plan d’apurement, diagnostic, protocole, préférences, paramétrage. Il remplace toute phrase contradictoire de ce document.

Une page Document ouvre par le même `h1`, le nom de l’écran, sans sous-titre : `font-serif text-4xl leading-tight font-normal`. Geist Serif Regular. `font-heading` reste le sans des titres d’interface. Le titre défile avec le formulaire. Un formulaire niché dans un Board ou un Inspector ne devient pas une page. Une section égale un domaine, rendu par une Card plate (`card`, filet, radius `md`, sans ombre). `CardTitle` nomme le domaine (18/24, medium), pas la page. Pas de seconde Card imbriquée : `FieldSet`, `FieldGroup`, `Separator` ou Table.

Canvas : `bg-background`. Le défilement et son padding vivent sur le même bloc (`<main>`, `overflow-y-auto px-4 py-8` : 16 sur les côtés, 32 en haut et en bas) — jamais dans un wrapper `flex-col overflow-y-auto` qui écrase le padding bas quand le contenu dépasse la fenêtre. La colonne est `mx-auto w-full max-w-document` (68 rem), sans padding. Les sections restent espacées de 16 px. Défilement vertical, footer compris.

Rangée de champ, dès `md` : lecture `minmax(16rem, 1fr)`, contrôle 24 rem, gouttière 24 px. Aide de champ en Geist Serif 14/19, poids 350, `text-balance`, `text-muted-foreground`. Les détails conditionnels n’existent que lorsque leur condition est active. Les collections s’éditent dans leur table : ajout après le tableau, retrait par icône, au moins une ligne quand le métier l’exige.

Collection de personnes du foyer : Adultes et Enfants sont deux tables, une personne par ligne. Les champs principaux restent visibles pour le scan et la saisie comparée. Le formulaire secondaire de chaque adulte vit dans un Popover compact ouvert par l’icône Détails depuis sa ligne : `PopoverHeader`, puis un `FieldGroup`. Occupation a sa description. Adresse de correspondance, avec code postal et ville sur une ligne et sans libellé visible, n’existe que si l’occupation est occasionnelle ou non-occupante. Les trois dates de préavis et de solidarité, chacune avec sa description et un contrôle à la largeur de la date, n’existent que pour un titulaire actuel ou un ancien titulaire. La fin de solidarité est saisie. Modifications immédiates, sans footer ni bouton Enregistrer. Détails et Retirer partagent la dernière cellule. Ajout après chaque table, retrait dans cette cellule, au moins un adulte.

Chronologie : une table, deux ajouts après le tableau — une action, un changement de phase. Une ligne déjà enregistrée se lit ; elle ne se réédite pas.

Table de ce formulaire : 14/20, en-tête 12/16 semibold. Nombres en `tabular-nums`. STIX seulement dans une formule MathML.

Footer dans le flux, pas sticky, sans filet ajouté sous la dernière carte (le `gap-4` de la colonne et les 32 px de `py-8` suffisent, symétriques à `Retour` en haut) : à gauche enregistrer et l’état `aria-live`, à droite les secondaires `outline` puis une seule primaire. Une action destructive n’emprunte pas le primaire.

Focus des contrôles : filet `ring` et anneau 2 px à 20 %. Pression du bouton : translation de 1 px, pas de scale. Couleurs uniquement par rôle : stone et bleu, `control` pour le fond des contrôles, `destructive` pour l’erreur. `warning` seulement s’il est déjà porté par `Badge`.

Hors de cette famille, Board, Directory, Inspector, Conversation, Home et le chrome Electron gardent leur agencement. Ils utilisent les mêmes tokens. Les pigments d’accueil n’en font pas partie : ils n’entrent pas dans cette famille.

### Directory

Rapports, Formulaires et Campagnes. Collection d’objets — ni Board ni Document. Flush. **Une rubrique par onglet** — même chrome que DualTable : `bg-background`, titre Geist Sans `text-xl` + · + compte, CTA outline + une primaire. **Interdit :** fusionner les buckets. Liste paper (`DirectoryList`). Lignes **identité empilée** (nom + description, 2 lignes max) + **métadonnées en colonnes alignées à gauche** (`text-start` partout, y compris actions). Séparateur `border-border/60` **ou** whitespace, jamais les deux. Hover / selected = `bg-muted`. Recherche `InputGroup`. Rapports : formulaire = Dialog `max-w-2xl`. Campagnes : éditeur **plein cadre**, corps centré `max-w-4xl px-6` (requête / résultats / envoi), pas de Dialog de formulaire. Historique d’une campagne = pile de rubriques flush (même chrome DualTable : Geist Sans `text-xl` + · + méta), table Geist Sans 13 / thead 11, un scroll, pas DualTable, pas Document ; clic ligne = même Inspector Impayés. Le corps **peut** grouper les champs par `FieldSet` + `FieldLegend` (16/24). Pas de Card comme shell. Pas de filet « un bloc = un paramètre » (Document). Pas de DualTable.

### Administration

Ordre de l’index : trois cartes titrées Accès et suivi, Prestataires, Modules. Accès et suivi : Utilisateurs, Encyclopédie, Conversations, Statistiques. Prestataires : Prestataires. Modules : Agents conversationnels, Réclamations, Impayés, Assurances, Relocation, Dossiers, Rapports. Le h1 nomme l’écran, sans sous-titre. Trois niveaux, les mêmes que Prestataires : page en Geist Serif 36 regular, domaine en `CardTitle` 18/24, ligne en nom sans 14/20 et description serif 14/19. Chaque carte a un `CardTitle` de domaine. Les portes sont un `FieldGroup` `rows` : filet `border-border/60` entre les rangs, sans gap. Le nom de la porte est un `FieldLabel`, sa phrase une `FieldDescription`. La ligne entière n’est pas le clic. À droite, un `Button` `outline` : `Gérer` pour Utilisateurs et Encyclopédie, `Consulter` pour Conversations et Statistiques, `Paramétrer` pour Prestataires et les sept modules. Le nom accessible inclut la destination. Pour ces sept modules seulement, une fois l’état serveur lu : la pastille `StoredMark` à gauche de `Paramétrer` si c’est prêt, un `Circle` muted s’il ne l’est pas. Avant la lecture, rien. Pas de Badge, pas de couleur d’état, pas de compte, pas d’animation.

`Retour` est un `Button` `outline` `icon-sm`, nom accessible « Retour ». Le filet et le fond sont ceux d’`outline` (`border-border`, `bg-control`) : le même contrôle secondaire que le reste de l’outil, pas un ghost, pas un primaire. Pas de taille nouvelle, pas de variante nouvelle, pas de `className` sur le bouton. Sur une page à `h1`, il est sur la même ligne et défile avec le titre. Sur une liste, il est à gauche du titre d’en-tête, qui ne défile pas. Pas de bandeau. Depuis le détail d’une conversation, il revient d’abord à la liste. Le plan d’apurement le garde en premier élément de la colonne. L’index Administration et Paramètres, session ouverte, ramènent à l’accueil. La connexion n’en a pas. Les Boards n’en ont pas. Utilisateurs, Encyclopédie et Conversations restent des listes. Leur titre de rubrique a la taille du `CardTitle`, le compte est muted 14, et la seconde ligne d’identité est une `FieldDescription`. Le chrome Directory `text-xl` ne s’y applique pas. Les colonnes de méta restent en 12. Le détail d’une conversation est un Document : Cards Contexte et Qualification, fil read-only centré `max-w-3xl`, sans composer. Statistiques est un Document à trois Cards : Activité, Consommation IA puis Journal des traitements IA. Les graphiques d’Activité et de Consommation IA sont la seule surface `chart` : encre, méta et filet existants, au plus deux séries, `prefers-reduced-motion` respecté. Prestataires : cartes Organisme, OTTO, Intelligence artificielle (LLM), RCS, Email, Courrier (via La Poste), Signature électronique (via La Poste). La carte OTTO porte le point d’accès `https://<host>/otto` (`CopyableInput`), la table des jetons actifs (`Nom`, Accès `Badge`, préfixe, dates `tabular-nums`, révocation `Trash2` + `ConfirmDialog`), puis la création par nom et portée affichant le jeton complet une seule fois (`CopyableInput`). Création et révocation sont immédiates. Courrier configure Maileva : environnement détecté depuis l’utilisateur, identifiants, adresse expéditeur et clé TOTP. Signature électronique indique seulement « Intégration en cours ». La carte Email comprend le canal, le logo, puis le gabarit. Le gabarit est la même exception que le fichier d’interface : `Field` vertical, `Textarea` pleine largeur, `max-h-96`. Chaque carte active a son `Enregistrer` à gauche et son état `aria-live`. OTTO et Signature électronique n’en ont pas. Pas de carte Avancement.

Agents conversationnels, Réclamations, Impayés, Assurances, Relocation, Dossiers et Rapports : pas de carte Avancement. JSON et consignes reprennent l’exception du gabarit. La pièce enregistrée est la pastille `StoredMark` (`bg-primary`, `Check` blanc), à droite : `CardAction` sur une carte, à gauche du dépôt ou de `Supprimer` sur un rang. Rien sinon. L’état non enregistré, une fois connu, est un `Circle` muted de la même taille, au même endroit. Avant la lecture, rien. Pas de `CircleCheck` encre, pas de Badge, pas de compte. Le nom accessible est « {nom}, enregistrée », « {nom}, enregistré » ou « Messages, enregistrés ». Un champ vide ou blanc ne compte pas. Les six modules métier (Réclamations, Impayés, Assurances, Relocation, Dossiers, Rapports) portent une Card `Consignes métier` facultative (sans pastille bloquante, la plomberie technique étant intégrée au serveur) et une Card `Connaissances` (cases à cocher directes `Core Data HLM`, `Formulaires`, `Documents et tableurs`) sauvegardée par le bouton unique `Enregistrer` en bas de page. Relocation et Assurances fonctionnent immédiatement sans `ModuleGate` (valeurs par défaut si la configuration est vide) et partagent `ModuleMessagesFieldSet` avec Impayés. Assurances porte quatre Cards : Configuration (JSON `workflow[]` + `ModuleMessagesFieldSet` Email Markdown & RCS JSON pré-remplis par défaut), Documents (rangées `.docx` dérivées en direct des étapes `courrier` et `lrar` du `workflow[]`), Consignes métier et Connaissances. Agents conversationnels : sous le h1, dans le flux, pas collant, des `Tabs` `default`, liste à la largeur de ses libellés. `Agent public` en premier, puis le `{display}` des autres agents, dans l’ordre alphabétique des identifiants, puis un onglet icône `Plus`, nom accessible `Nouvel agent`. Un seul agent est ouvert : une Card. Agent public, phrase « accessible aux collaborateurs et aux tiers externes » : Icône en rangée horizontale, Configuration, Prompt système et `FieldSet` Connaissances (sans `Core Data HLM`, interdit au public) en `Field` verticaux. Autres agents, onglet = `{display}`, titre = `Agent « {display} »`, phrase « réservé aux collaborateurs auxquels il est attribué » : Configuration, Prompt système et `FieldSet` Connaissances ; `Supprimer` est le `CardAction` `outline`. L’onglet `Plus` ouvre la Card `Nouvel agent` : Configuration et Prompt système. La description de Configuration dit que `id` nomme l’agent, qu’il est unique, et qu’il ne se renomme pas. Pas de champ Identifiant, pas de bouton Ajouter. L’icône publique n’a pas de signe : l’aperçu affiche l’icône enregistrée ou l’icône PIERRE par défaut. Le cadenas ou la pastille est dans le `CardAction` du titre Agent public, selon la configuration et le prompt système. Configuration : `Textarea` `mono`, 3 lignes si vide, puis la hauteur du JSON, sans plafond. Prompt système : éditeur markdown, 3 lignes si vide, puis la hauteur du texte, sans plafond. Refusé : Cards imbriquées, rail collant. Réclamations, Dossiers et Rapports : Configuration (si présente), Consignes métier, Connaissances et le Courrier des réclamations, la pastille est dans le `CardAction` des pièces obligatoires. Impayés, quatre Cards : Configuration (le JSON est un `Field` vertical, exception du gabarit, sans second titre ; puis un `FieldSet` `ModuleMessagesFieldSet` : `FieldLegend` Messages, sa description, et le `FieldGroup` `rows` des zones seulement ; `Ajouter` après ce groupe), Documents (quatre rangs : Plan d’apurement, Protocole de cohésion sociale, Diagnostic social et financier, Courrier standard), Consignes métier, Connaissances. La pastille de Configuration est dans le `CardAction`. Chaque document l’a à gauche du dépôt, chaque message à gauche de `Supprimer`. Une `Textarea` `mono` par message, hauteur du texte. Le JSON Impayés a la même hauteur. Le filet `border-border/60` sépare les zones de message entre elles. Il ne passe ni sous la légende, ni sous sa description, ni entre le JSON et Messages. Aucun message enregistré : aucune zone, pas de `FieldGroup`, seul `Ajouter`. Chaque zone affiche `Vérifier`, `Tester` et `Supprimer` sur une seule ligne, toujours visibles. `Tester` est inactif tant que le texte affiché n’est pas vérifié, ou pendant l’envoi. Il ouvre un Dialog `max-w-md` : téléphone pour un RCS, email pour un courriel. `Envoyer` passe par les routes de communication, avec un `ref` `test-…` et les placeholders résolus sur des valeurs fictives. L’activité n’est pas un dossier locataire. Le dialog dit que les réponses, webhooks et statuts ne sont pas affichés ici. Pas de téléphone ni de statut sous la zone. `Vérifier` interroge le serveur sans écrire. Une vérification seule ne coche pas.

Utilisateurs est l’exception à deux rubriques : `Profils` puis `Utilisateurs`, sans fusion.
Chaque rubrique a son chrome Directory (titre · compte, CTA). La rubrique `Utilisateurs` inclut une recherche `InputGroup` (`w-56`, même composition que `Encyclopédie`) filtrant nom d’usage, e-mail, profil et rôle. Créer / éditer un profil =
Dialog `max-w-2xl` (nom, modules, chatbots). Le dialog utilisateur assigne un profil ou
`Personnalisé` ; les cases modules / chatbots sont `disabled` si un profil est choisi.
Administrateur reste hors profil. Libellé **Chatbots**. Identité profil = Avatar + `IdCard` +
nom. Les lignes utilisateurs portent une checkbox (avec sélection en plage `Shift+Clic`) ; dès qu’une case est cochée, un dock flottant sombre bas-centre (`FloatingSelectionDock`, barre haute immobile) ouvre le menu **Affecter un profil**. Pas de tout sélectionner. Chargement initial via `DirectoryListLoading`.

Encyclopédie est l’exception Directory à trois buckets : `Core Data HLM`, `Formulaires` puis
`Autres sources`, sans fusion. Core Data affiche toujours le catalogue théorique complet, y compris
les tables absentes ; ses identités sont les sept noms réservés `core.*.csv` en Geist Mono (L1) et le label
métier (L2). Formulaires réunit les formulaires publiés ayant rejoint l’encyclopédie (L1 = nom du
formulaire, L2 = nom de table `snake_case` en Geist Mono, sans suppression depuis l’encyclopédie). Chargement initial via `DirectoryListLoading`. Autres sources réunit toutes
les entrées CSV/DOCX/Markdown/Excel non Core Data, affectées ou non.
Une ligne représente un fichier CSV/DOCX/Markdown ou un onglet Excel. Autres sources : L1 = titre
encyclopédie tel quel (14 medium), L2 = nom de fichier uploadé avec extension. Les profils ne
vivent pas dans l’identité. Icône à gauche alignée sur L1 (`h-5` / `size-4`) : `Table2` pour
CSV/Excel, `FileText` pour DOCX/MD ; sa couleur reprend l’état (`muted` / `primary` si OK /
`destructive` si KO). Une seule toolbar globale porte recherche, statut de reconstruction et
actions. Les lignes partagent quatre colonnes : identité, Badge d’état + comptes d’affectation,
dernière modification, actions. Tous les états (Absent, À configurer, Non affecté, À construire, En cours, OK, KO)
sont des `Badge` existants ; les affectations s’affichent en méta 12 muted (`2 chatbots · 1 module`,
et `K inactif(s)` uniquement si un profil supprimé reste attaché).
Le détail des noms s’ouvre au survol dans un Popover existant (blocs Chatbots puis Modules, et
Inactifs si présent, titres 14 medium, listes 12), en lecture seule. Les actions icône ont un Tooltip. `Non affecté`
n’est jamais une rubrique. L’affectation des sources aux modules et chatbots se règle dans la Card `Connaissances` de chaque page de paramétrage (jamais dans les dialogs d’Encyclopédie). Suppression fichier ou onglet depuis la ligne
(`Trash2` + `ConfirmDialog`), jamais depuis le dialog. Le titre d’une source ordinaire est le nom
de fichier ou d’onglet, overridable ; le vider restaure ce titre officiel. Une ligne d’aide montre
le `snake_case` agent. Un titre Core
est le stem sans `core.` et n’est pas éditable. Le dialog `Configurer` d’un document ordinaire n’a
ni URL, ni preview, ni affectation, ni supprimer. Pour un onglet Excel (déposé depuis Desktop ou poussé par `otto push`),
chaque onglet non vide est défusionné en une passe et sa grille brute est conservée : le dialog
`Configurer` (`max-w-2xl`) affiche son aperçu `Table` numéroté, la ligne d’en-tête pré-détectée et
cliquable dans le tableau, et le titre au même endroit. Les colonnes avec données
sans titre ou en doublon sont refusées avec leurs lettres exactes. Pas de téléchargement :
l’original n’est pas conservé.
`Reconstructions` n’a ni CTA ni Dialog ; le polling du dernier build suffit.
L’UI configure : upload (base `.sqlite` OTTO pour Core Data, documents directs pour les autres sources),
affectation et suppression ne publient qu’au clic sur `Reconstruire`.
`otto push` livre : un lot Core Data ou un fichier affecté dont les octets changent déclenche la publication. Tant que le
catalogue diffère du dernier build réussi, la toolbar rappelle de reconstruire et les lignes
affectées sont `À construire`. Pendant un build global, elles sont `En cours` et le bouton est
disabled. Aucun overlay global : l’encyclopédie précédente reste publiée jusqu’au swap atomique.

### Conversation

Deux empty states, un `ChatPanel`. Rien qui n’est pas un message n’entre dans le fil.

Trois surfaces : le composer flottant (section 4), le fil de dossier et le public. Les deux dernières
partagent `ChatPanel`. Seul le public prend greeting, exemples et disclaimer depuis la config
(`greetings` / `examples` / `disclaimer`). Absents ou vides : rien. Greeting serif, une
salutation tirée au hasard — pas une question (l’invitation est le placeholder du composer).
`arrival` depuis ChatWebApp : greeting `text-4xl` / 450 (embed : `text-2xl`). Emoji de config
conservé. Exemples : liste filetée
`rounded-xl` `divide-y`, Geist Sans 14, des deux côtés. Clic = envoi. Survol ou focus d’un
exemple : le placeholder du composer reprend le texte (pas le draft). Encre alignée (`px-3`).
Tant qu’il n’y a pas de message, l’invitation (greeting éventuel + composer + exemples) est centrée
dans le canvas — deux spacers `flex-1`. Au premier message,
greeting et éventuels exemples disparaissent, le composer se pinne en bas ; sur public uniquement,
le disclaimer (s’il existe) apparaît alors sous le composer, 10/16 muted centré (`mt-2`). Pas de
disclaimer à l’empty. Scroll fenêtre sur `/` (pas de
MessageScroller). Scroll interne sur `/embed` et dans le Desktop. Chrome public : `public-chrome.css`
(papier blanc `1 0 0`, encre `0.20` H 260 chroma faible), bundle chat-web seulement. Desktop :
`globals.css` stone. ChatPanel ne porte aucune couleur.
Pas d’icône dans le fil. Web : filet au focus du composer, pas de halo. Fil de dossier : anneau
du formulaire structuré. Curseur dans le champ sur `/`, pas sur `/embed` ni à l’ouverture d’un dossier.

Fil, empty et dock partagent `max-w-3xl px-6`. User bubble `muted` Geist Sans 14/20, assistant sans
bulle. Anatomie : message → travail de l’agent → réponse → état. Raisonnement et outils sont une
preuve secondaire. Le Questionnaire prend la priorité dans le dock sans recouvrir le fil.

Réponses assistant (`typeset-reply`) : Geist Serif, 16/23, graisse 450, optical size, tracking 0,
flow 14. Listes : 0.5em, marqueurs encre, `ol` tabular-nums. Greeting empty : même voix, `px-3`,
salutation issue de `greetings[]`, `text-4xl` / 450 (embed : `text-2xl`). Chrome, exemples,
bulle user, composer et traces : Geist Sans `text-xs`. Sortie d’outil : `CodeBlock` mono. Exemples : liste
filetée Geist Sans 14, pas de pastille. Méta
12/16.

### Login

Exception de **coquille**, pas de pattern. Petite fenêtre centrée, non resizable, taille non persistée (`LOGIN_WINDOW_BOUNDS`, 400×543). TitleBar native, pas de sidebar. Paper `bg-background`. Pas de Card, pas d’ombre, pas de gradient.

Pile intrinsèque (pas `flex-1`). `px-6 py-6`. Rythme 16 (`gap-4`).

Titre : `h1.sr-only` « Connexion ». Marque : `ServerNas` × `MailCheck` × `KeyRound` × `SquareCheck` = `LockKeyholeOpen` × `ShieldCheck`, encre, 32 px (`size-8`, trait 1.5), sur la largeur des champs, `aria-hidden`. Les signes `×` et `=` sont du texte, même écart partout.

Champs : `FieldLabel` → `Input` `h-8` → `FieldError` sous **ce** champ. Pas de `FieldDescription` sur serveur / email / mot de passe (placeholders = exemples). Pas de slot d’erreur réservé.

| Champ        | Erreurs                                     |
| ------------ | ------------------------------------------- |
| Serveur      | URL invalide, réseau, API, cookie, 500      |
| Email        | vide                                        |
| Mot de passe | vide, `invalid_credentials`, `rate_limited` |
| Acceptations | la case ; `FieldError` sous le **bloc**     |

Acceptations : une `Checkbox` + `FieldContent` (`FieldLabel` titre, deux `FieldDescription` serif **12/16**, poids 350). Le 14/19 d’aide de champ ne tient pas dans la coquille. Interdit : `FieldLabel` restylé en `text-xs`.

Une primaire intrinsèque (`w-fit`, pas `w-full`). Jamais `disabled` pour le légal — seulement `loading`. `overflow-hidden` — jamais de scrollbar. Loading : `Spinner` dans le bouton.

Bounds = TitleBar + `px-6 py-6` + pile **au repos**. Un micro-saut 1–2 lignes `FieldError` est licite. Jamais un `max-w-2xl`.

### Formulaire public

Page `/repondre`, hors Document. Papier continu `bg-background` (comme Login), sans `Card` enveloppante. Colonne centrée `max-w-lg` (512 px), `px-4 py-8`, rythme 24 (`gap-6`). `h1` `sr-only` : le titre du formulaire. Pas de nom d’organisme. En-tête empilé (`flex flex-col gap-4`) au-dessus d’un `Separator` horizontal (omis sans en-tête) : logo PNG transparent optionnel à hauteur fixe `h-10` (40 px) et courte description publique optionnelle en 16/24 Geist Serif atténué (`font-serif text-base leading-6 text-muted-foreground`). Lorsque des mots de passe sont configurés, un écran mot de passe préalable affiche le logo seul (si présent), un `Separator`, le champ mot de passe sur le papier et `Accéder` ; le formulaire déverrouillé n’affiche pas de champ mot de passe (ré-authentification inline si la session expire, erreur globale dans la `Card` d’anomalies `data-invalid`). Les champs empilés (`gap-4`), les titres de section (`FieldLegend`) et les mentions libres (`FieldDescription` serif 12/16) partagent un seul rail d’encre ; `Envoyer` suit en fin de formulaire. La confirmation conserve le logo (si présent) et son `Separator`, affiche « Réponse enregistrée », le message, la référence de dépôt, un bouton `Retour` outline et un décompte automatique de 5 s.

Refusé : `max-w-document`, bandeau visible, titre « Accès », `Card` enveloppant le formulaire ou les blocs, une taille de texte nouvelle.

### Placeholder

Attributions, Ventes. Uniquement Empty canonique. Pas de `p-8` / `text-lg` inventés. Pas d’illustration custom.

---

## 3. Application chrome

Le chrome global reste responsable **uniquement** du chrome global.

| Surface                                       | Règle                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TitleBar                                      | `h-8` drag, sans filet. Une grappe opposée aux contrôles natifs (`gap-0.5`) : Accueil · Notifications (`Inbox`, ouvre `Notifications` · `Todos` · `Todos déléguées` · `Équipe`) · Rechercher ou demander (`Search`) · Paramètres · Admin si admin · Manuel. Contrôles `.no-drag`, actif ou ouvert = `bg-muted`, reste = drag. Gouttière 8 après le chrome natif ; Windows/Linux ajoutent `env(titlebar-area-*)` avant les captions. Aucun padding de canvas. |
| Canvas                                        | `App.tsx` **ne décide plus** du padding par tab. Le page type compose sa surface. Un seul composant responsable du padding d’une surface.                                                                                                                                                                                                                                                                                                                    |
| Activity                                      | Unique drawer gauche `--work-column-width` (`39.5 rem` max, largeur exacte d’une colonne Accueil, `Notifications` · `Todos` · `Todos déléguées` · `Équipe`). Trigger = `Inbox` TitleBar. Non-lus = point `badgeColor` (pastille compagnon) `start-full`, pas de compte. Grammaire : flux suisse unifié (`PersonalStream` & `ActivityTimelineList`).                                                                                                          |
| Composer flottant                             | Seule discussion générale du Desktop, et recherche d’un dossier (`FloatingComposer`, section 4). Trigger = `Search` TitleBar (« Rechercher ou demander »). Réponse reçue pendant qu’il est fermé = point `primary` sur ce bouton.                                                                                                                                                                                                                            |
| Find-in-page                                  | Overlay flottant, `fixed`, `rounded-md`, `shadow-md`, `h-7`, `InputGroup`                                                                                                                                                                                                                                                                                                                                                                                    |
| Reports HTML / application externe / mascotte | Hors arbre React. Ne pas les « shadcn-iser ».                                                                                                                                                                                                                                                                                                                                                                                                                |

La fenêtre conserve les contrôles natifs et un titre visible vide. Drawers horizontaux et overlay
s’arrêtent sous `--titlebar-height` : feux macOS et captions Windows restent hors canvas.
Pas de sidebar : les métiers ne s’ouvrent que depuis l’accueil.

---

## 4. Overlays

| Niveau                  | Usage                           | Chrome                                                                                                                                                                                                  |
| ----------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transient               | Tooltip / Menu / Popover        | `rounded-md` `shadow-sm`                                                                                                                                                                                |
| Confirm / petit éditeur | `ConfirmDialog`                 | Dialog `max-w-md` `rounded-lg` `shadow-md`                                                                                                                                                              |
| Formulaire objet        | AutomationForm, etc.            | Dialog `max-w-2xl` `rounded-lg` `shadow-md`. Pas de Card interne.                                                                                                                                       |
| Inspector               | Dossier locataire / réclamation | Drawer fixe `60 rem`, présent `w-80` (20 rem) + historique flottant `flex-1` (`border rounded-md`), papier `bg-background`, `shadow-md`.                                                                |
| Workspace               | Plan d’apurement                | Plein canvas. Ne pas le réduire en Drawer ni en Document.                                                                                                                                               |
| Inbox / suivi           | ActivityPanel                   | Unique drawer gauche `--work-column-width` (`39.5 rem` max, largeur exacte d’une colonne Accueil, `Notifications` · `Todos` · `Todos déléguées` · `Équipe`), `shadow-md`. Lecture : flux suisse unifié. |
| Composer flottant       | FloatingComposer                | Papier sans bordure, `rounded-xl`, `shadow-float`, bas-centre, déplaçable. 672 (agrandi 768), 64 replié.                                                                                                |

Une seule discussion générale (1 `convId` / 1 VM) pendant la session connectée ; le fil de
dossier de Dossiers est l’autre (voir Exceptions). Replier, naviguer, déplacer ou agrandir ne remonte
pas le fil et ne libère pas sa VM.

**Composer flottant** (`FloatingComposer`) — un seul objet de papier, `bg-background`, `rounded-xl`,
`shadow-float`, sans bordure : le filet est la première couche de l’ombre. 672 de large, 64 de haut replié,
jusqu’à 576 déplié. Il trouve un dossier, pose une question, et s’allonge vers le haut en conversation.

- **Présence** — toujours affiché sur l’Accueil, replié, à 16 du bas. Ailleurs, le bouton de la TitleBar
  l’ouvre à 64 du bas, au-dessus du dock de sélection. Replier une conversation ailleurs la cache.
- **Plan** — ouvert, il survole le canvas, les drawers et l’Inspector (`z-60`) ; fermé sur l’Accueil, il
  passe sous les drawers et leur voile (`z-40`). Dialog, Menu, Select et Combobox restent devant
  (`z-[70]`) ; toast au sommet.
- **Grille** — marge 16, icône PIERRE 32 (`crispEdges`), écart 12 : le texte commence toujours à 60, et les
  contrôles de 32 s’alignent à droite de l’en-tête à la saisie, espacés de 4. Saisie 16/24, de 64 à 160 de
  haut. Ordre : profil, MORSE, trombone, envoyer. L’invite tient toujours entière ; un nom de profil se
  tronque au-delà de 160.
- **Déplié** — en-tête de 48 (`Nouvelle discussion`, agrandir, replier), fil en retrait de 60, filet
  `border-border`. Agrandi : 768, centré, toute la hauteur, non déplaçable.
- **Dossiers** — avec le module `about`, l’invite est « Un nom, une adresse, une question… » et les lignes
  `UnitOption` s’affichent au-dessus de la saisie, sans popover. Sans lui, « Comment puis-je vous aider ? »
  et aucune recherche. Déplié : « Répondre… ».
- **Retour à un fil replié** — champ vide, un bouton remplace le profil, MORSE et le trombone :
  « Réponse en cours », « Lire la réponse » en primaire, ou « Reprendre la discussion ». Une dictée lancée au
  clavier les ramène.

| Au moment d’`Entrée`                  | Effet                                               |
| ------------------------------------- | --------------------------------------------------- |
| Moins de 3 caractères, ou sans module | Envoi à l’agent                                     |
| 1 à 8 dossiers, replié                | Ouvre le dossier surligné, ou demande à l’agent     |
| 1 à 8 dossiers, déplié                | Répond ; un dossier se choisit aux flèches          |
| Plus de 8, replié                     | Rien : « 42 résultats. Continuez à saisir. »        |
| Aucun dossier, ou recherche en échec  | Envoi à l’agent                                     |
| Recherche en attente                  | Attend la réponse, puis envoie ou montre les lignes |

Le bouton envoie toujours à l’agent. « Aucun résultat. » et l’échec de recherche ne s’affichent pas ici : ce
serait du bruit pendant une question. `Échap` ferme les lignes, puis le composer ; replié sur l’Accueil, il
vide le texte. Hors Accueil, un clic dehors ferme le composer replié.

**Déplacer** — par l’icône, l’en-tête, la poignée, ou partout tant que le champ est vide, au-delà de 4. Lâché à
moins de 32 de sa place, il y revient ; double-clic pour le remettre. La poignée (32 × 4, visible au survol et
au focus) se déplace aux flèches par pas de 16. Il reste à 8 des bords et garde 360 au-dessus de son bord bas.
Position et taille ne sont pas persistées.

Inspector ≠ Inbox / suivi ≠ Workspace. Inbox à gauche (`--work-column-width`, largeur exacte d’une colonne Accueil, `39.5 rem` max), dossier à droite
(60 rem). Frères : aucun effet nested de réduction ou d’assombrissement du parent.
Les deux drawers Pierre partagent `bg-background`, filet, `rounded-md`, `shadow-md`, inset 16 et
voile `bg-foreground/8` sans flou. Si l’Inspector est superposé à un drawer gauche, il est non modal :
le voile du drawer gauche reste l’unique voile.

Sheet : pas un pattern métier.

`window.confirm` est interdit. Utiliser `ConfirmDialog`.

---

## 5. Patterns

### Field

Une seule anatomie de champ :

```
Label → FieldDescription si elle informe → Control → FieldError
```

Regroupement des formulaires longs (éditeur Directory, Workspace) — pas une nouvelle primitive :

```
FieldSet
  FieldLegend (16)
  FieldGroup
    Field : Label → Description → Control → Error
```

- `FieldLegend` `variant="legend"` = titre de section 16/24 medium. `variant="label"` = 14, pour un FieldSet d’un seul cluster
- Pas de `FieldDescription` de section sauf si elle informe
- Portée : formulaire structuré, éditeur Directory, Workspace. Pas Board, pas Inspector
- Placeholder ≠ description
- MORSE : un `Button` `ghost` `icon-xs` en bas à droite d’un `Textarea` éditable qui n’est ni `mono`, ni littéral (`spellCheck={false}`), ni le champ du composer. Visible au survol ou au focus, épinglé pendant l’enregistrement MORSE de ce champ. Au repos : `Mic`. En écoute : `AudioLines`, chaque barre suit la voix, puis un `Button` `outline` `icon-sm` `Square`, qui envoie la prise. En transcription : `Spinner`. Le compositeur desktop a la même rangée, à côté du trombone. Le chat public n’en a pas. La TitleBar n’en a pas.
- Ne pas utiliser `text-xs` à la place de `FieldDescription`
- Ne pas utiliser `text-xs` pour les labels, **sauf** Inspector compose (`InspectorComposeField`, 12 medium)
- Ne pas utiliser `text-sm` pour les descriptions
- `FieldDescription` : `text-balance` (toutes les descriptions de label)
- `Field` est la seule primitive de formulaire Directory / Workspace. Inspector compose = `InspectorComposeField`. Ne pas créer un troisième système.
- Instructions d’automation (rapport) : contrôle markdown Lexical dans le chrome Textarea (`rounded-lg border-input`, `min-h-78`) + toolbar `h-7` ghost `icon-sm`. Quand le parent borne la hauteur, la barre reste et le corps défile à l’intérieur du cadre. Contenu Geist Sans 14, pas `typeset`. Features : gras, italique, titres, listes, tableaux, citations, code. Persisté en markdown formaté, jamais en JSON Lexical.

### Identité collègue

Deux anatomies, pas une.

**Liste de sélection** (suggestions `@`, affectation gestionnaire, combobox collaborateurs, facettes Gestionnaire) : `OrgUserListItem` — avatar + nom (L1 : displayName custom, sinon login) + login (L2 muted `text-xs`). Toujours les deux lignes, même si le nom retombe sur le login. L2 = le login réel, pas la racine d’email, pas `@login`. Fichier : `src/shared/components/org-user-list-item.tsx`.

**Chip / cellule / mention dans un texte** : avatar + nom (displayName org, sinon login), chip `Badge` `h-5` comme colorize — pas `@login`. Même anatomie dans le snapshot et l’événement d’assignation.

### ChoiceTile

Une primitive pour tous les choix tuilés.

Fichier : `src/shared/components/choice-tile.tsx`.

Anatomie : outline, `rounded-md`, titre 14 medium, caption 12 muted si utile, icône 16, selected = `bg-muted`, pas de ring coloré hors focus.

Aliases minces autorisés : `SettingsFieldOptionTile`, `AutomationTypeCards`, `AutomationReplyFormatCards`. Pas trois systèmes visuels. L’accueil n’en est pas un : `HomeDoor` navigue, il ne sélectionne pas.

### DirectoryList

Fichier : `src/shared/components/directory-list.tsx`.

Paper. `border-b border-border/60`. Hover / selected = `bg-muted` sur **toute** la ligne. `py-2` — plus de `h-8`. Jamais Card autour.

Une ligne = **grille partagée** (`DIRECTORY_ROW_COLUMNS` sur chaque `li`, pas `display: contents`) : identité empilée + métadonnées alignées + colonne actions **toujours réservée**. Entre colonnes : `gap-15` (60). La phrase génération reste `gap-1`. Ce n’est **pas** un DualTable : pas de `<table>`, pas de header sticky, pas de `colgroup`, pas de filtres par colonne.

```
[ nom 14 medium          ] [owner + viewers] ........ [dernière + statut → prochaine] [actions]
[ description 12 muted   ]
```

Hiérarchie dans la ligne :

| Zone        | Traitement                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Nom         | 14 medium, première colonne, ligne 1                                                                                                       |
| Description | 12 muted, `text-balance`, 2 lignes max (`max-h-[2lh]`) — pas de `line-clamp` (casse le balance)                                            |
| Accès       | Une colonne left-aligned : owner `sm` + `+` + `AvatarGroup` viewers (`-space-x-1`) ; `+N` au-delà de 10. L’espace libre est après le bloc. |
| Génération  | Phrase : date + pill colorize (`TableCellValue`, hex green/red) + `→` + date. `gap-1`.                                                     |
| Actions     | Colonne réservée (même vide), **left-aligned** (`text-start`) — Historique / Pin tombent au même x. Jamais `justify-end` / `text-end`.     |

Ne pas cacher ces informations dans le formulaire si elles servent au scan de la collection.

### Inspector

Overlay de dossier. Même famille : `RepaymentTenantDrawer`, `TicketReclamationDrawer`, `RelocationLotDrawer`, `InsuranceCaseDrawer`. Pas un page type. Pas un Rail. Pas un Workspace. Pas un Document.

Un Inspector inspecte **un** objet sélectionné sur un Board et permet d’agir sans quitter la liste. Depuis le centre Activity : le même Inspector (`embedded`) dans un Drawer droit frère, pas un troisième chrome.

```
Drawer fixe 60 rem — padding p-4, gap-4, sans topbar ni bouton × (`DrawerTitle` sr-only)
┌──────────────────────────┐  ┌────────────────────────────────────────────────┐
│ Gauche (w-80 / 20 rem)   │  │ Historique flottant (border rounded-md)        │
│ flex-col gap-3           │  │                                                │
│ ┌──────────────────────┐ │  │ ┌────────────────────────────────────────────┐ │
│ │ [Icône] REC-…   [⧉] │ │  │ │ Barre de filtres (1 ligne)                 │ │ ← h-10
│ ├──────────────────────┤ │  │ ├────────────────────────────────────────────┤ │ ← filet y = 57 px
│ │ Locataire   LOC-… ⧉ │ │  │ │ Rail chronologique (px-4 py-3, avatar 24,  │ │
│ │ [CARL inline pills]  │ │  │ │ plus récent en haut, GET /timeline)        │ │
│ │ [Tags inline pills]  │ │  │ │                                            │ │
│ └──────────────────────┘ │  │ │                                            │ │
│ ┌──────────────────────┐ │  │ │                                            │ │
│ │ Card À faire         │ │  │ │                                            │ │
│ └──────────────────────┘ │  │ │                                            │ │
│ Pile verticale w-full    │  │ │                                            │ │
│ (ou Composeur h-10)      │  │ └────────────────────────────────────────────┘ │
└──────────────────────────┘  └────────────────────────────────────────────────┘
```

Deux colonnes sur papier continu `bg-background` espacées de 16 px (`gap-4 p-4`), **sans topbar, sans bouton `×`, ni séparateur plein cadre** : présent à largeur fixe à gauche (`w-80 shrink-0` = 20 rem, rythme `gap-3`) et historique flottant dans sa propre surface `border border-border rounded-md` à droite (`flex-1`), dans un Drawer fixe **`60 rem`** (non responsive). Les deux bandeaux hauts (`Contexte` et `Historique`) partagent la même hauteur **`h-10`** (`40 px`, comme les Boards) et le même filet **`border-b border-border/60`**, formant une ligne d’horizon unique à `y = 57 px`.

Ne pas réécrire la logique métier pour unifier le chrome. Unifier **cette** grammaire afin que chaque utilisateur non-expert retrouve exactement la même disposition et les mêmes gestes sur chaque module.

#### Principes

- Hiérarchie fixe : identité → état courant → action | historique
- Alignement optique strict à gauche : l’icône de la card du haut (`PANEL_IDENTITY[module].icon`), les libellés de Contexte (`px-3`), `Square` (À faire) et les icônes de verbes partagent la **même colonne verticale (`x = 29 px`)** ; les deux bandeaux hauts `h-10` partagent la **même ligne d’horizon (`y = 57 px`)**
- Colonne gauche strictement invariante : largeur `w-80` (`320 px`) partagée par `Contexte`, `À faire`, chaque bouton verbe (`w-full`) et `InspectorComposeShell`, colonne de libellés fixe `w-28 truncate`, et troncature `truncate` (`title` complet) sur toutes les valeurs simples et les libellés de verbes
- Le présent n’est pas un événement. L’historique n’est pas un dashboard
- Divulgation progressive : pile verticale `w-full` (un rang = un verbe, hauteur `h-8`, légers filets `border-border/60`, `rounded-md`) ; le brouillon **remplace** la pile
- Une filled maximum, et seulement si un prochain geste domine **cet** objet **dans cet** état. Sinon : tout outline
- Si un formulaire ne tient pas dans le rail gauche, c’est le mauvais overlay (sortie Workspace pour le plan d’apurement)
- Échelle typographique unique `12/16` (labels, dates, méta) + `14/20` (titres, acteurs, verbes, corps, tâches). Pas de `16/24` dans l’Inspector. Pas de padding Document

#### En-tête fusionné & fermeture

Pas de topbar pleine largeur dédiée ni de bouton `×` :

- Accessibilité : `<DrawerTitle className="sr-only">{title}</DrawerTitle>` dans `InspectorDrawerShell`.
- Identité visible : bandeau `h-10 px-3 border-b border-border/60` en tête de la card du haut à gauche (`PANEL_IDENTITY[module].icon` `size-4 text-muted-foreground` + identifiant `14/20 medium tabular-nums truncate` + `CopyIdButton` discret).
- Fermeture : clic hors du Drawer ou touche `Échap` (gérés nativement par `Drawer`).
- Interdit dans l’en-tête : bouton `×`, verbes métier, badges de phase, dette, toolbar d’icônes.

#### Corps — le contexte

Hors du rail historique. Pas d’acteur, pas de date d’activité, pas un événement.

Une seule surface paper (`rounded-md`, filet `border-border`, `overflow-hidden`) structurée en deux zones : bandeau haut `h-10 px-3 border-b border-border/60` portant l’icône du module + l’identifiant du dossier (`REC-…` sur Réclamations, `CLI-… · LOC-…` sur Impayés) + `CopyIdButton` ; corps `px-3 py-2.5 flex flex-col gap-1` **sans séparateur interne**. Rangées méta scalaires à colonne libellé fixe `w-28 shrink-0 truncate` (`12/16 muted`, alignée à `px-3`) et valeur `min-w-0 flex-1` (`min-h-6` uniforme, `gap-2`, `truncate`). Les identifiants clés (`Locataire`, `Client`, `Lot`) sont copiables en 1 clic via `CopyableId` et masqués s’ils sont absents. Pas d’icônes Lucide en tête de ligne méta scalaire. Pas de bouton d’édition dans la card.

Sous les lignes scalaires, les ensembles de pastilles s’affichent en **nuages inline pleine largeur titrés** (`InspectorSnapshotPills`, titre `12/16 medium muted`, pastilles `flex-wrap gap-1.5`) :

- **Classement (Réclamations et Impayés)** : nuage inline titré **`Classement`** regroupant le **Panier** (ou la **Phase** sur Impayés, `CaseBucketBadge` / `RepaymentBucketBadge` avec icône `FolderKanban` + Tooltip) et les **Tags** manuels (`Badge variant="secondary"` avec icône `Tag` + Tooltip).
- **Qualification CARL (Réclamations)** : nuage inline titré **`Qualification CARL`** (`Domaine`, `Intégrité physique`, `Ton`, `Métier`, `Ouvrage`, `Lieu`, `Espace`, `Imputation`, `Signal` — sans `Motif`, une pastille par valeur atomique, absences omises). Chaque pastille porte son icône Lucide sémantique (`Layers`, `ShieldCheck`/`ShieldAlert`, `Smile`/`Meh`/`Angry`, `Wrench`, `Box`, `MapPin`, `DoorOpen`, `Scale`, `AlertTriangle`/`Accessibility`/`Zap`, `Tag` pour `Motif`) partagée partout où une valeur CARL s’affiche en pastille (Board Réclamations sur les colonnes colorisées, Contexte Inspector et `reclamation.creee` / `commande.emise` dans l’historique), le libellé français formaté (`formatCarlValue`), et un Tooltip `« {Dimension} : {Valeur} »`.

**Réclamations** — tout vit dans cette unique card **Contexte** (pas de message : le contenu vit dans l’historique `claim.created` ; ni `Unité`, ni `Canal`, ni `Motif`) : lignes scalaires (`Locataire` · `Client` · `Lot` · `Reçue le` · `Clôturée le` · `Référent`), puis bloc **`Classement`** (`Panier` + `Tags`), puis bloc **`Qualification CARL`**.

**Impayés** — même card **Contexte** : lignes scalaires (`Dette` + flèche `DebtTrendIcon` · `Client` · `Locataire` · `Lot` · `Courriel` · `Téléphone` · `Référent` · `Dernière action`), puis bloc **`Classement`** (`Phase` + `Tags`). Pas de date de bail (elle vit dans l’historique `core.baux`).

**Relocation** — même card **Contexte** (`ArrowRightLeft` + `id_lot` + `CopyIdButton`) : lignes scalaires (`vac/j` signé `−`/`+`, `vac/e` sans signe, `Badge variant="outline"` sous le seuil d’alerte puis pastilles `TableCellValue` sur alerte/critique, `Commune`, `Locataire sortant`, `Bail sortant`, `Courriel`, `Téléphone`, `Référent`), bloc **`Classement`** (panier courant `FolderKanban` — `En cours` par défaut —, statut ERP + `Tags`), puis **Présent de la rotation** en deux blocs miroirs (**Technique** : liste des bons de travaux en jetons circulaires 4 états + étapes Visite-conseil `Eye` / EDL sortie `LogOut` datées, travaux HT et disponibilité (`StepPill` : liseré pointillé si théorique, filet plein `outline` si remaniée, `crimson` si conflit) ; **Commercialisation** : `StepPill` `emerald` (`BAIL JJ/MM` + locataire entrant si bail signé), liste des candidatures en jetons circulaires (`emerald` / `cobalt` / `border-dashed` / `stone`) + étapes Inscription `ClipboardList` / CALEOL `Gavel` / Signature `PenLine` datées (`emerald` / `cobalt` / `border-dashed`) — jamais d’état des lieux d’entrée). Pile verticale de verbes : `Ajouter une note`, `Créer une tâche`, `Consigner une action réalisée`, `Modifier la disponibilité` / `Enregistrer une date`, `Contacter` (envoi direct Email ou RCS/SMS sans `mailto:`, masqué sans modèle), `Changer de panier` (masqué tant qu’aucun panier supplémentaire n’est configuré), `Importer un email`, `Changer les tags`, `Affecter / Réaffecter à un référent`. Filtre d’historique : `Tout` · `Cette rotation` · domaines (`Relocation`, `Réclamations`, `Comptes`, `Baux`, `Travaux`, `Candidatures`).

**Assurances (`InsuranceCaseDrawer`)** — même card **Contexte** (`ShieldCheck` + `id_bail` + `CopyIdButton`) : lignes scalaires (`exp/j` signé `−`/`+` via `SignedMetricPill`, `Titulaire`, `Lot`, `Adresse`, `Échéance`, `Workflow` en frise `FlowTimeline` `StepPill` `emerald` → `dashed` / `amber` `PAUSE` miroir du Board, `Référent`) et bloc **`Classement`** (`Statut` + `Tags`) — aucun bloc d’analyse PÉPIN dans la colonne gauche. Sous `OpenActionsCard`, pile verticale de verbes : sur `a_valider`, **`Valider l’attestation`** (unique `filled`) et **`Rejeter et relancer`** ; sur `renouvele_auto` / `renouvele_humain`, `Rouvrir l’arbitrage` ; puis `Contacter le locataire`, `Ajouter une note`, `Créer une tâche`, `Consigner une action réalisée`, `Mettre en pause / Reprendre`, `Importer un email`, `Changer les tags`, `Affecter à un référent`. Panneau droit (`flex-1 border rounded-md`) : bandeau haut `h-10` avec bascule **`Historique | Document`** (**toujours ouvert sur `Historique` par défaut**) et méta discrète `N pages` (`text-xs text-muted-foreground tabular-nums`) sur `Document`. Dans l’historique, chaque événement `attestation_assurance` s’affiche dans une enveloppe dédiée `TimelineAttestationEnvelope` (même grammaire que `TimelineCommunicationEnvelope` : comparatif pleine largeur `Attendu (ERP)` vs `Lu (PÉPIN)`, contrôles `pass` / `warn` / `fail`, signaux d’alerte en `text-destructive`, et bouton `Ouvrir le PDF` basculant directement l’onglet `Document` sur le `piece_id` de cet événement). L’onglet `Document` rend les pages PDF en `<canvas>` haute densité (`pdfjs-dist`, largeur adaptée via `ResizeObserver`) sur papier `bg-muted/30` (`p-4 gap-3`, léger filet `border border-border/60 rounded-sm bg-background`), sans aucune barre d’outils PDF ni zoom/rotation (`Skeleton` au chargement). Validation et rejet d’un dossier `a_valider` avancent automatiquement vers le dossier `a_valider` suivant ; raccourcis clavier `J` / `K`.

#### Corps — à faire

Seconde surface paper (`bg-background border-border rounded-md px-3 py-2.5`) sous Contexte, hors rail. Masquée s’il n’y a aucune action `a_faire`. Elle affiche uniquement le dernier snapshot ouvert de chaque tâche et délègue sa face lecture à `TimelineTaskSurface` (`surface="plain"`), partagée à l’identique avec `Mon fil` et l’historique : ancre `Button` `ghost` `icon-xs` `Square` (`aria-label="Action à faire"`, clic = réaliser), titre `14/20 semibold`, pastille `En retard · X j` si en retard, flux `Émetteur → Destinataire` (`CollaboratorChip`), badge échéance, note optionnelle en Geist Serif, et actions `EyeOff`, `Pencil`, `Trash2` `size-4 text-muted-foreground` avec Tooltip (`Ignorer` / `Modifier` / `Supprimer`). Édition = swap statique du rang entier ; formulaire : Assigné à (`CollaboratorPopoverPicker`) · Échéance (`DatePicker` `sm`) · Note (`MentionTextarea`) · Annuler / Enregistrer. Chaque création, modification, réalisation, ignorance ou réouverture produit en parallèle une entrée distincte dans la timeline.

#### Corps — le présent

Colonne gauche, sous Contexte / À faire. Pas un événement : pas d’avatar, pas de date, pas de « peut agir ». Pile verticale de verbes `outline` pleine colonne (`flex w-full flex-col gap-1`, `TimelineActionRow`) : chaque rang épouse la largeur exacte (`w-80`) des cards `Contexte` et `À faire`. Filet léger `border-border/60`, `rounded-md`, hover `bg-accent`. Bord gauche aligné sur les cards (`px-3`), icônes `size-4` `text-muted-foreground` sur la **même colonne** que l’icône du haut et `Square`. Le brouillon **remplace** la pile.

- **Réclamations** : `Répondre au locataire` · `Ajouter une note` · `Créer une tâche` · `Consigner une action réalisée` · `Changer de panier` · `Importer un email` · `Changer les tags` · `Affecter à un référent`.
- **Impayés** : `Ajouter une note` · `Créer une tâche` · `Consigner une action réalisée` · `Contacter un tiers` (menu groupé) · `Créer / Modifier le plan d’apurement` (sortie Workspace) · `Importer un email` · `Changer la phase` · `Changer les tags` · `Affecter / Réaffecter à un référent`.

**Composer** — une seule surface (`border-border bg-background w-full overflow-hidden rounded-md border`), rendue par `InspectorComposeShell`, partageant le même bandeau **`h-10 px-3 border-b border-border/60`** (icône 16 muted + titre `14/20 medium`) et un corps `p-3 flex flex-col gap-3`. Au repos : la pile. Actif : le shell remplace la pile. Labels visibles `InspectorComposeField` `12/16 medium` ; contrôles `14/20` ; principaux `h-8`, DatePicker / actions compactes `h-7`. Footer : `Annuler` outline + **une** primaire sémantique (`Ajouter` · `Planifier` · `Consigner` · `Enregistrer` · `Affecter` · `Envoyer`). Date = `DatePicker` partagé locale `YYYY-MM-DD`. Collaborateur = `CollaboratorPopoverPicker`.

États : `idle` · `submitting` (champs et actions disabled, `aria-busy`) · `success` (reset + pile) · `error` (toast existant, brouillon intact). Reset **uniquement** si la soumission renvoie `true`. Focus : premier champ à l’ouverture ; restauration après Annuler / succès.

`Répondre au locataire` (Réclamations) ouvre un composeur unique : Format (`name` de l’application configurée si complète · `ERP` si `erpOutboundReady` · `SMS / RCS` · `Courriel` · `Via la poste`) → Objet sauf SMS / RCS et format externe → Message (hauteur flexible) ; Footer : `Exporter en DOCX` pour le postal · `Annuler` · une seule primaire (`name` externe, `Transmettre à l’ERP` ou `Envoyer`). La confirmation « Avez-vous envoyé cette réponse ? » passe par `ConfirmDialog`.

`Contacter un tiers` (Impayés) : menu groupé par `group`, `channel: rcs` (Téléphone · Message RCS · Actions proposées · SMS de secours), `channel: email`, `channel: mailto` puis `ConfirmDialog`. `Importer un email` = sélecteur `.eml` uniquement, parse immédiat, pas de preview ni de Dialog.

Pas de `DrawerFooter`. Pas de nested drawer. Dialog : `ConfirmDialog` partout (irréversible, « e-mail envoyé ? »). Un travail canvas (plan d’apurement) **quitte** l’Inspector vers Workspace.

#### Corps — l’historique

Panneau droit (`flex-1`), structuré en **deux étages** partagés à l’identique par tous les modules (`Réclamations`, `Impayés`, `Relocation`, `Assurances` et futurs modules) :

1. **Barre de filtres épinglée hors scroll** (`h-10 border-b border-border/60 bg-background px-3`) :
   - **Par défaut à l’ouverture** : `Tout` actif (tout le `GET /timeline` du bail courant `id_bail`, ou fallback `id_client` / `id_lot`).
   - **Raccourci exclusif** : `Ce dossier` / `Cette réclamation` / `Cette rotation`.
   - **Filtres de domaines multi-sélection avec compteurs** (`tabular-nums`, masqués si 0) : `Assurances`, `Relocation`, `Réclamations`, `Comptes`, `Baux`, `Travaux`, `Candidatures`, `Autres`. Chaque activité suit son `module`.
   - **Sélecteur de bail** (`Select` `h-7`) affiché uniquement si le client possède d’autres baux (`related_leases`).
2. **Flux éditorial suisse** (`[data-timeline-canvas]`, toile chaude `oklch(0.976 0.004 75)`, `px-5 py-4`, ordre descendant, expansion progressive par tranches de 30 via `IntersectionObserver`, précédé d’un bandeau radar `[data-timeline-radar]` si `GET /timeline` remonte des `alertes[]`) :

- **Grille Suisse (`TimelineSwissRow`)** : marge chronologique fixe de `64 px` alignée à droite (`30 nov.`, avec année courte `14 oct. 25` uniquement hors année courante, sans filet vertical ni bandeau de mois), affichée **une seule fois par journée** avec léger souffle vertical entre deux journées distinctes (`newDay`) + gouttière `16 px` + colonne narrative plein cadre (`1fr`). En mode étroit (`<TimelineStream compact>`), la date se replie en bout de ligne d’acteur.
- **Épisodes causaux (`groupTimelineEpisodes`)** : soude une `attestation_assurance` avec le `message_entrant` locataire qui a transmis la pièce (liasse unique à séparateur pointillé), regroupe les fils multi-étapes partageant un même `threadId`/`fil`, et condense les rafales de `changement` du même auteur sous 15 min (`N ajustements de suivi ▸`). Aucun repliage individuel de carte.
- **Épistémologie par la police & 4 encres (`--tl-ink-1..4`)** : **Geist Sans** pour les faits, titres (`14.5 px`), verdicts, chiffres (`Hero 16 px tnum`) et kickers (`10.5 px uppercase`) ; **Geist Serif** (`15/23`, encre prose `--tl-ink-2`) pour toute parole humaine (messages, réclamations, notes) ; **Geist Mono** (`11.5 px`) pour les identifiants opposables (`Police …`, `REC-…`, `BDC-…`).
- **3 matières (`[data-timeline-surface]`)** :
  - **Ligne plate sur la toile (Poids 1 — jalon ERP / mutation)** : 1 seule rangée horizontale sans boîte ni préfixe « Base de données » (micro-icône métier `14 px` + fait métier humanisé + méta inline à gauche, montant ou pastille à droite) pour `bail.*`, `candidature.*`, `reclamation.cloturee`, `commande.demarree` / `terminee` / `soldee`, `commande.emise` sans prestations, et `changement`.
  - **Aparté doux (Poids 2 — voix interne)** : surface stone sans bordure (`note` humaine) ou wash cobalt + filet gauche (`note` `@agent` ; `muted` replié si `signale`).
  - **Feuille papier blanc `#FFFFFF` (Poids 3 — enveloppe métier `TimelineEnvelope`)** : réservée aux seuls objets riches (`attestation_assurance`, `message_sortant`, `message_entrant`, `tache`, `dossier_impayes`, `reclamation.creee`, `commande.emise` avec prestations, `compte.*` / `movement`, `collecte`, `campagne`, `automatisation`, `brouillon_ia`).
- **5 teintes bijectives OKLCH × 3 intensités** : `emerald` (conforme/validé/livré/lu/crédit), `cobalt` (actif/en cours/en transit), `amber` (à vérifier/vigilance/pause/brouillon), `crimson` (non conforme/échec/rejet/retard/dette+), `stone` (clos/ignoré/importé/auto) déclinées en wash de verdict (`[data-timeline-wash]`, `L ~ 0.97`), pastille (`[data-pill-tone]`) et accent ponctuel (`[data-timeline-accent]` / `[data-timeline-dot]`). Aucun rail d’icônes muettes, aucun mur de texte rouge.
- **Unification `/activities` et `/timeline`** : `ActivityTimelineEvent`, `ErpTimelineEvent`, `TimelineCommunicationEnvelope`, `TimelineAttestationEnvelope` et `RepaymentTimelineMovementRow` composent les mêmes primitives (`timeline-envelope.tsx`). Les activités interactives du dossier courant priment toujours (déduplication par `id_activite`).
- **Actions de l’événement** : hors enveloppe (`mt-1.5`), `outline` `xs` (`Boost`, `Répondre`, `Modifier`, `Supprimer`, `Signaler`). Highlight depuis Activity : `[data-timeline-highlight="true"]` pleine largeur.

#### Densité

Chrome compact — `h-7` / `h-8`, pas Document. Toile historique : `px-5 py-4`, marge temps `64 px` + gouttière `16 px`. Un seul padding responsable.

#### États

| État                | Traitement                                               |
| ------------------- | -------------------------------------------------------- |
| Loading initial     | Skeleton présent à gauche, 2 rangs d’historique à droite |
| Loading incrémental | Le chrome déjà à l’écran suffit                          |
| Historique vide     | Le présent reste. Message discret si un filtre est vide  |
| Erreur d’action     | toast error ; le brouillon compose reste ouvert          |
| Erreur irréversible | `ConfirmDialog`                                          |

Interdit : « Chargement… » comme titre ou faux écran ; Spinner centré qui remplace le chrome ; Empty page-like alors que le présent est déjà là.

#### Superposition (depuis Activity)

Même Inspector. Même header. Même corps. Sa fermeture révèle l’inbox (`--work-column-width`) restée à gauche.
Le Drawer droit est un frère, pas un Drawer nested. Ne pas substituer une liste `Item` / un troisième chrome.

Motion Inspector : le shell entre depuis la droite avec la primitive Drawer. Aucun second moteur de motion sur le header ou le split. Tous les Inspectors utilisent `DrawerContent variant="inspector"` ; pas d’override métier local.

#### Variations autorisées

- Contenu du snapshot Contexte
- Ensemble et ordre des verbes / liens dans la pile verticale
- Renderers de corps d’événement
- Sortie Workspace
- Actions locales par type d’événement
- `embedded` (hôte Drawer droit frère fourni par Activity)

#### Anti-patterns Inspector

- Footer sticky / `DrawerFooter`
- Toolbar d’actions dans le header
- Deux filled
- `h1`, `text-xl` comme titre de page dans le corps
- Card comme shell du body, ou plusieurs Cards autour du contexte
- `rounded-lg` à l’intérieur
- DualTable ou copie des colonnes Board
- Pagination écran, KPI, padding Document
- Empty pleine surface pour un historique vide
- Compose avancement, note, tâche ou action dans un Dialog. Brouillons = `InspectorComposeShell`, Annuler outline + une filled
- Sheet métier (`TicketsActivityDrawer` et équivalents)
- Troisième chrome « lecture seule » à côté de l’Inspector
- Nested drawer dans l’Inspector
- Highlight d’événement en Card paddé (`bg-muted` + `rounded-*` + `px-*`) ou voile limité au contenu (avatar dehors)

### Split

La grammaire de l’Inspector, en pleine page : `InspectorPresentPane`, `InspectorHistoryPane`, puis la même
surface `border rounded-md` et le même bandeau `h-10` pour l’agent, à son nom. Gouttières et padding 16.
Ni h1, ni footer, ni onglet de colonne. L’écran n’existe qu’avec un dossier, choisi depuis l’Accueil.

- **Fiche** : `UnitSearch`, puis `Tabs` `Locataire | Logement` et `LeaseSelect`, puis deux
  `InspectorSnapshotCard` au plus, Contexte et En cours. Une valeur absente n’a pas de ligne.
- **Retour** : la croix du champ, « Fermer le dossier », ramène à l’Accueil. Elle est toujours visible.
  Modifier ou effacer le texte ne ferme rien, `Échap` non plus : fermer efface le fil.
- **Agent** : le fil est lié au dossier ouvert et disparaît avec lui.
- **`ResizableHandle`** : gouttière de 16 sans filet, pastille centrale 4 × 32 `border`,
  `muted-foreground` au survol, au focus et pendant le geste. 20 rem minimum par colonne. Une seule par
  écran. Le réglage reste sur le poste (`localStorage`).

### UnitSearch

`src/shared/components/unit-search.tsx`. Recherche d’un locataire ou d’un logement.
`Combobox` sans chevron, recherche à chaque frappe dès 3 caractères, sans bouton ni spinner. Liste à la
largeur du champ. Ligne :
première valeur 14 medium, les autres 12 muted, `Badge` `secondary` si le bail n’est pas en place.
`ComboboxEmpty` porte « Aucun résultat. », « 42 résultats. Continuez à saisir. » et l’échec.

Sa ligne, `UnitOption`, sert aussi au composer flottant. Une saisie sans chiffre et sans résultat
n’est plus cherchée quand on l’allonge.

### Conversation

Composition `shadcn-ui/chatbot-template`, adaptée au desktop Pierre. Le composer
flottant a sa propre coquille ; le fil de dossier et le public partagent `ChatPanel`.
`public-chrome.css` sur `/` et `/embed`, `globals.css` stone dans le Desktop. Fil, empty et
dock de `ChatPanel` partagent `max-w-3xl px-6`. Rythme fermé : 24 entre tours, 16 entre travail et réponse, 8 à
l’intérieur d’un bloc. Le sélecteur de profil est un `InputGroupButton` `ghost` `sm`,
à gauche des contrôles de la saisie. Le nom a la voix du placeholder : 14 regular muted,
pas le medium d’un libellé de bouton. Un `ChevronDown` muted suit le nom. Il ouvre un `DropdownMenu` radio.
Profil, micro et trombone sont `ghost`, encre muted. Seul Envoyer garde un filet `outline` au repos, sans atténuation ; il devient le primaire rempli seulement quand l’envoi est possible.

Dès l’envoi, la ligne assistant affiche Réflexion + spinner dans le fil. Elle reste jusqu’au
premier contenu visible de la trace — pas de trou, pas de second indicateur dans le dock.

Le travail de l’agent regroupe chaque suite contiguë de raisonnement et d’outils dans une seule
divulgation. `trace` a quatre modes : `none` ne montre rien une fois le contenu arrivé ; `tools`
montre seulement les outils ; `collapsed` reste fermée ; `expanded` reste ouverte, y compris après
la fin du tour. Une fois terminé, son résumé porte durée et nombre d’outils. Les détails sont
chronologiques : résumé, ligne d’outil et raisonnement en Geist Sans `text-xs`. Icône Lucide dans
`TraceIcon`. La ligne d’outil ouvre la sortie. `CodeBlock` `sm`, sans titre, copier au survol,
mono, `whitespace-pre`, pas de wrap, pas de coloration. Fermé tant que la ligne n’est pas ouverte,
y compris pendant le stream. Les réponses `ask_user` restent inline. Erreur ou interruption reste
visible sous une réponse partielle, sans seconde alerte.

Le dock public contient le Questionnaire prioritaire, puis le greeting empty, le composer, puis les
exemples (liste filetée). Le fil de dossier garde composer et exemples, sans greeting ni disclaimer.
Empty : l’invitation est centrée
(spacers `flex-1`), sans disclaimer. `/` :
`min-h-dvh`, scroll fenêtre si l’invitation dépasse. `/embed` et fil de dossier : le stage empty scrolle.
Au premier message, plus de spacers : fil + dock bas (fixe sur `/`) ; sur public, disclaimer sous
le composer s’il est configuré. Rythme empty : 16 entre greeting et composer sur public
(`arrival`), puis 16 jusqu’aux exemples. Encre
`px-3`. Placeholder du composer : invitation par défaut, encre à 50 % (`public-chrome.css` /
`globals.css`) ; au survol ou focus d’un exemple, le placeholder devient cet exemple (65 %), le
draft ne change pas, le clic envoie. La bulle utilisateur et le Questionnaire gardent `rounded-xl`.
Le composer web aussi : `rounded-xl`, `shadow-sm`, barre `h-10`, focus filet sans anneau, dépôt `ring-1`,
papier blanc. Celui du fil de dossier reprend le contrôle du formulaire structuré : `rounded-md`,
`bg-control`, sans ombre, barre à hauteur de contrôle, focus et dépôt sur l'anneau `ring-2` à 20 %.
Composer : colonne. Texte 3 lignes, `block` `text-start` (pas `flex` : le placeholder Chromium se centre).
Trombone / envoyer à droite.

Le dépôt de pièces jointes cible tout le canvas mais désigne le composer : `dropActive` = ring du
`InputGroup`, pas de voile plein écran. Le survol reste neutre car Electron ne garantit pas
l’extension avant le drop. Trombone (`input type="file"`) si `attachments`. Après validation, les
fichiers sont des `Attachment` `sm` (nom, méta extension · taille, miniature image éventuelle),
`FieldError` inline et retrait sur la pastille. Aucun Dropzone, Card, Dialog, dashed ou
toast. `dragover` ne déclenche aucun rendu ; les octets ne sont lus qu’à l’envoi. Dans le fil, les
mêmes chips sont read-only sous la bulle utilisateur.

Pendant le stream, les nouveaux mots reprennent le reveal partagé (opacity + translate, 200 ms,
stagger 40 ms, backlog borné à 24 mots) et le dernier bloc textuel porte un caret `▋`. Outils et
questionnaire ne sont jamais différés. `prefers-reduced-motion` supprime le reveal et le blink.

### Contenu généré

Tout Markdown généré converti en HTML utilise `typeset` (`src/typeset.css`). Ne pas recréer un
rythme de prose avec des variants locaux et ne pas ajouter `@tailwindcss/typography`. Utiliser
`not-typeset` pour exclure un sous-arbre et `.typeset-scroll` autour des tables GFM larges.
Le Desktop utilise `react-markdown` + `remark-gfm` dans `typeset`, sans Streamdown.
Le renderer partagé de contenu généré porte également ce reveal et le caret
`.generated-stream-caret` ; ces comportements ne sont pas propres au type Conversation.

### Workspace

Plan d’apurement. Plein canvas. Formulaire structuré. Une primaire. Secondaires outline.

### Charts

La tendance de dette du tiroir Impayés est une flèche Lucide (`MoveUpRight` / `MoveDownRight` /
`Minus`) dans une boîte `size-4` `rounded-md` `bg-muted`. Pas de
fill saturé. Les rapports HTML restent hors React et utilisent ECharts.

### Work feed

Deux surfaces dédiées, chacune avec sa propre grammaire :

- **Accueil (`HomeWorkColumns`) & Drawer gauche unique (`ActivityPanel`)** — grammaire narrative unifiée en duo **Inter Variable + Merriweather Variable** cantonné à `[data-work-feed]` (`work-feed.tsx` + `work-feed-row.tsx` + `work-feed-model.ts`) : échelle optique 3 crans (`Inter 13 px` chrome/titres todos · `Merriweather 12.5 px` phrases / `12 px` notes · `Inter 11.5 px` chips, dates civiles, filtres et actions) alignée sur une hauteur unique `--h-chip: 20 px` et un rail gauche unique `16 px`. Zéro `divide-y`, zéro pastille bleue non-lue, zéro `Auj.` / `Hier` / `X j retard`, zéro compteur d’actions par jour, zéro UUID brut. Trois primitives objets `20 px` : `PersonChip` (pilule `rounded-full` avatar `16 px` + nom complet, variante `18 px` pour `@mentions` dans les notes, `Pierre` pour agent/rapport), `DossierChip` (cartouche cubique `rounded-sm` à rayon concentrique : mot du module en pastel OKLCH issu de `--home-*` + référence humaine, ou module seul pour `Rapports`, `Formulaires`, `Campagnes`, `Mises à jour`), et `ItemChip` (`Inter` + filet `1 px solid var(--border)` `rounded-sm`, remplaçant 100 % des guillemets `« … »`). Loi de phrase unique sur les 11 `ACTIVITY_TYPES` + `boost` + `update` : ligne 1 en verbe court `Merriweather` + `ItemChip` (+ `PersonChip` si affectation) + `dans` + `DossierChip` toujours en clôture (`--destructive` réservé aux vrais échecs/anomalies) ; ligne 2 optionnelle en prose `Merriweather` sans boîte ni barre verticale (intégrale dans `Todos` / `Todos déléguées`, clampée à 2 lignes dans `Notifications` / `Équipe`). Sur l’Accueil, la colonne droite `Équipe` porte le voile papier `stone-50` (`[data-wf-ambient]`) et `Notifications` n’affiche que les non lues ; dans `ActivityPanel` (`compact`, sans voile ambiant), `showReadToggle`, `Non lu` sur les lues, `ListSentinel` et `ActivityFollowEmpty` restent propres au tiroir.
- **4 Drawers droits (Inspectors)** — grammaire suisse éditoriale complète (`timeline-envelope.tsx` + `activity-timeline-event.tsx`) pour la lecture approfondie de l’historique d’un dossier (corps de courriels complets, pièces PDF, matrices PÉPIN, qualifications CARL).

Drawer Activity unique, largeur dynamique `--work-column-width` calée sur une colonne `HomeWorkColumns` de l’Accueil (`39.5 rem` / `632 px` dès `1376 px`, fluide jusqu’à `510 px` à `1100 px`), sous la TitleBar, écart 16. Papier `bg-background`, filet, radius `md`, `shadow-md`. Voile `bg-foreground/8`, sans flou. `Tabs` default (`Notifications` / `Todos` / `Todos déléguées` / `Équipe`), fermer `icon-sm` collé au bout. Titre `sr-only` « Notifications, todos et équipe ». En-tête `px-6 pt-4 pb-4`. Personne suivie sur `Équipe` : `FieldSet` « Qui suivre » et `FieldDescription`. Clic → Inspector droit frère. Le drawer gauche reste ouvert.

Motion : la cloche ne sonne jamais en boucle. Une hausse du compteur déclenche un unique burst court ; ouvrir le centre ne le rejoue pas. Le shell entre avec la primitive Drawer. Le changement d’onglet est celui de `Tabs`. Chaque pattern porte son propre contrat `prefers-reduced-motion`.

### Empty / Loading / Error

**Empty** — unique primitive `Empty` canonique pour toute surface vide (accueil, pages, listes, drawers), sauf l’historique Inspector (le présent suffit).

| Contexte                   | Titre                                              | Icône                             |
| -------------------------- | -------------------------------------------------- | --------------------------------- |
| Toute surface vide         | `EmptyTitle` 24/32 (`text-2xl`), description 16/24 | Lucide 32, trait 1.5, pas de wash |
| Inspector, historique vide | _(pas d’Empty — le présent suffit)_                | —                                 |

CTA outline dans `EmptyContent`. Pas de dashed. Pas de variante `sm` ni de seconde famille Empty.

**Loading** — Spinner ou Skeleton dans le chrome existant. Jamais une page de cards vides. Jamais « Chargement… » comme faux écran de page.

**Error**

| Kind         | Pattern                                      |
| ------------ | -------------------------------------------- |
| Champ        | `FieldError`                                 |
| Action       | `toast.add({ type: 'error' })` + retry ghost |
| Page         | Empty + description + action outline         |
| Irréversible | `ConfirmDialog`                              |

---

## 6. Tokens

### Couleur

Light only. Pas de `.dark`. Thème stone et bleu.

| Token              | Rôle                             | Tailwind                       |
| ------------------ | -------------------------------- | ------------------------------ |
| `background`       | page, card, popover, titlebar    | `bg-background`                |
| `foreground`       | encre                            | `text-foreground`              |
| `muted`            | hover, selected                  | `bg-muted`                     |
| `muted-foreground` | méta, descriptions, placeholders | `text-muted-foreground`        |
| `border`           | joints structurels               | `border-border`                |
| `input`            | contrôles                        | `border-input`                 |
| `primary`          | actions filled                   | `bg-primary`                   |
| `destructive`      | erreur                           | `text-destructive`, wash `/10` |
| `ring`             | focus only                       | `ring-2 ring-ring/20`          |
| `control`          | fond des contrôles               | `bg-control`                   |

**Interdit :** `gray-*`, `slate-*`, couleurs arbitraires de chrome, `bg-gradient-*` / `from-*`, couleur pour créer une hiérarchie.

### Pigments d’accueil

Réservés aux tuiles métiers, qui en sont intégralement couvertes. Ils identifient. Ils ne classent pas, ne colorent pas l’espace personnel, et ne sortent pas de l’accueil — en particulier pas d’un formulaire structuré. Valeurs dans `globals.css`. Une encre sombre (`home-ink`). Pigments pop, une clarté. Garance, indigo, paille, vert, azur, outremer et magenta portent la chroma ; vert de gris reste plus gris. Le dégradé est le même pour chaque métier : un pas plus clair et un peu moins chromatique vers le pigment, angle unique. Le départ reste coloré. Seule la teinte change. Pas d’utilitaire `from-*`. Un métier sans ligne retombe sur `muted` / `foreground`.

Survol : voile d’encre à 8 % par-dessus le dégradé. Pression : 14 %. L’encre conserve un contraste
AA avec chaque pigment dans ces trois états ; les pigments restent dans le gamut sRGB.

| Métier       | Sol                 | Sens                 |
| ------------ | ------------------- | -------------------- |
| tickets      | `home-tickets`      | réclamation, garance |
| repayment    | `home-repayment`    | compte, vert de gris |
| automations  | `home-automations`  | système, indigo      |
| intake       | `home-intake`       | collecte, ambre      |
| bulk         | `home-bulk`         | courrier, paille     |
| insurance    | `home-insurance`    | assurance, magenta   |
| relocation   | `home-relocation`   | mouvement, vert      |
| attributions | `home-attributions` | demande, outremer    |
| ventes       | `home-ventes`       | cession, azur        |

### Typographie

Geist Sans + Geist Serif + Geist Mono + STIX Two Math, et le duo **Inter Variable + Merriweather Variable** (`@fontsource-variable/inter`, `@fontsource-variable/merriweather` Latin + Latin-Ext uniquement, `--font-feed` / `--font-feed-serif`) exclusivement cantonné au flux d’Accueil et au tiroir `ActivityPanel` (`[data-work-feed]` : Inter pour chrome, dates civiles, titres de todos, filtres et chips ; Merriweather pour phrases narratives et notes humaines). Geist Mono pour le littéral (JSON, code), les en-têtes de colonnes Board (`snake_case`), les valeurs des colonnes identifiants `id_*` dans les Boards (`TableCell variant="board" data-mono="true"`), et les noms techniques réservés dans Encyclopédie (`core.*.csv`, tables `snake_case`). Geist Sans pour l’interface, les valeurs, les tables, les actions, la frise et les tâches, avec `tabular-nums` sur les chiffres. Geist Serif pour le `h1` d’une page Document (36, regular), l’aide de champ (14/19, 350), toutes les `EmptyDescription` (16/24, 350), le sous-titre des portes métiers (14/19, 350, même voix que la description vide), et le corps des réponses de Conversation. STIX seulement dans une formule MathML. La question d’accueil est en Geist Serif, `font-serif`. Le reste de l’accueil (hors Bande 3 `[data-work-feed]` en Inter + Merriweather) est en Geist Sans. `font-heading` reste sans : cartes, dialogues, vides, portes.

Geist Serif v1 ne fournit que la graisse Regular 400 et aucun italique. Jusqu’à la publication de la famille complète, les demandes 350/450 se résolvent sur Regular et l’italique est synthétique. Cette limite est acceptée pour conserver une seule famille Geist sur toutes les surfaces.

| Rôle                    | Taille             | Poids                | Classe / primitive                                   |
| ----------------------- | ------------------ | -------------------- | ---------------------------------------------------- |
| Titre de page Document  | 36 / leading-tight | regular, Geist Serif | `h1` `font-serif text-4xl leading-tight font-normal` |
| Empty title             | 24/32              | medium               | `EmptyTitle` `text-2xl`                              |
| Empty description       | 16/24 Geist Serif  | 350, muted           | `EmptyDescription` `text-base`                       |
| Board phase             | 18/24              | medium               | rubrique Geist Sans `text-lg leading-6 font-medium`  |
| Board phase meta        | 14/20              | regular, muted       | `text-sm leading-5 tabular-nums`                     |
| Form section            | 18/24              | medium               | `CardTitle`                                          |
| Corps de lecture        | 16/24 Geist Sans   | regular              | frise, tâches                                        |
| Message de notification | 14/19 Geist Serif  | 350, muted           | `ActivityNotificationRow`, deux lignes max           |
| Provenance notification | 12/16 Geist Sans   | regular muted        | `text-xs tabular-nums`, accueil et tiroir            |
| Encre / label / nom     | 15/20              | medium               | `FieldLabel`                                         |
| Valeur                  | 15/20              | regular              | body                                                 |
| Méta de feed            | 14/20 Geist Sans   | regular muted        | `text-sm leading-5`                                  |
| Aide de champ           | 14/19              | 350, Geist Serif     | `FieldDescription` (`text-balance`)                  |
| Erreur de champ         | 13/16              | regular destructive  | `FieldError`                                         |
| Table                   | 14/20 Geist Sans   | regular              | `text-table` + `tabular-nums`                        |
| Table header            | 12/16 Geist Sans   | semibold             | en-tête de table, hors Board                         |
| Board column header     | 12/16 Geist Mono   | medium               | `TableHead variant="board"`                          |
| Board cell              | 13/20 Geist Sans   | regular              | `TableCell variant="board"`                          |
| Board cell (`id_*`)     | 13/20 Geist Mono   | regular              | `TableCell variant="board" data-mono="true"`         |
| Méta dense              | 12/16              | regular muted        | snapshot, chrome, `text-xs`                          |
| Dette                   | 20/24 Geist Sans   | medium               | `text-xl font-medium tabular-nums`                   |

**Tables** : Geist Sans 14/20, `tabular-nums`, hors Board. **En-têtes** : Geist Sans 12/16 semibold, muted. **Board** : en-tête de colonnes Geist Mono 12/16 medium (`h-9`, `36 px`), cellules Geist Sans 13/20 (Geist Mono 13/20 `tabular-nums` sur les colonnes `id_*` via `data-mono="true"`), lignes `h-9` (`36 px`). **Alignement** : `text-start` partout, y compris les montants. Le plafond `max-h-[2lh]` de l’annuaire reste lié à `text-balance` ; la notification utilise `line-clamp-2`.

Hiérarchie par poids, contraste, position, taille — pas uniquement par couleur.

### Spacing

Échelle fermée de rythme de page : **4 / 8 / 16 / 24**.

Ne pas introduire comme rythme de page : 12, 20, 32, 48.

| Usage                                                   | Valeur                    |
| ------------------------------------------------------- | ------------------------- |
| Anatomie champ (label → desc → control)                 | 8 (`gap-2`)               |
| Entre champs                                            | 16 (`FieldGroup` `gap-4`) |
| Padding flush (Board, Split, Directory, Home, Document) | 16                        |
| Gouttière TitleBar                                      | 8 (`px-2`)                |

Ne pas empiler App + vue + enfant.

### Heights

| Surface                                                 | Hauteur    |
| ------------------------------------------------------- | ---------- |
| Contrôles                                               | 32 (`h-8`) |
| Composer flottant, replié                               | 64         |
| Chrome compact / toolbar / table header / drawer chrome | 28 (`h-7`) |
| Lignes DualTable                                        | 36 (`h-9`) |
| Lignes Directory                                        | ~48–56     |
| TitleBar                                                | 32         |
| Empty icon                                              | 32         |
| Avatar Inspector cards (euro / checkbox)                | 16 (`xs`)  |
| Avatar Inspector rail                                   | 24 (`sm`)  |
| Avatar Activity                                         | 24 (`sm`)  |

`h-7` uniquement dans les patterns nommés « sm » : toolbar / table / drawer / chrome.

### Widths

| Surface                               | Largeur                                                        |
| ------------------------------------- | -------------------------------------------------------------- |
| Document (formulaire structuré)       | `max-w-document` (68 rem)                                      |
| Formulaire public `/repondre`         | `max-w-lg`                                                     |
| Home                                  | `max-w-7xl` centré                                             |
| Composer flottant                     | 672, agrandi 768                                               |
| Login                                 | coquille (`LOGIN_WINDOW_BOUNDS`)                               |
| Fenêtre connectée minimale            | 1100 × 720                                                     |
| Confirm                               | `max-w-md`                                                     |
| Form dialog                           | `max-w-2xl`                                                    |
| Inspector                             | `60 rem` (fixe)                                                |
| Inbox / suivi                         | `--work-column-width` (`39.5 rem` max, parité colonne Accueil) |
| Card bornée                           | `max-w-sm`                                                     |
| Dossiers                              | `max-w-384` (96 rem) centré                                    |
| Canvas Board, Directory, Conversation | 100 %                                                          |

### Radius

| Contexte       | Token          | px  |
| -------------- | -------------- | --- |
| Contrôle, Card | `rounded-md`   | 8   |
| Petit contrôle | `rounded-sm`   | 6   |
| Overlay        | `rounded-lg`   | 10  |
| Grand overlay  | `rounded-xl`   | 12  |
| Badge / avatar | `rounded-full` | —   |

Interdit : une ombre sur le canvas ou une Card. `rounded-lg` et `rounded-xl` sont des overlays, pas le canvas.

### Borders / shadows

| Border             | Usage                                                               |
| ------------------ | ------------------------------------------------------------------- |
| `border-border`    | joints structurels, shell, split, footer, table                     |
| `border-input`     | contrôles                                                           |
| `border-border/60` | lignes de liste **ou** whitespace — jamais les deux + grand padding |

| Shadow         | Usage                                           |
| -------------- | ----------------------------------------------- |
| aucune         | page                                            |
| `shadow-sm`    | menu, tooltip, dock Conversation (composer web) |
| `shadow-md`    | dialog, drawer, find-in-page                    |
| `shadow-float` | composer flottant, dock de sélection            |

`shadow-float` : un filet translucide de 1, puis cinq couches dont le flou double avec le décalage. Elle est
réservée à ce qui flotte seul, sans voile, au-dessus d’un écran actif.

### States

| État              | Traitement                                     |
| ----------------- | ---------------------------------------------- |
| Hover             | `bg-muted`. Porte métier : Pigments d’accueil. |
| Focus             | `ring-2 ring-ring/20`                          |
| Selected / active | `bg-muted`                                     |
| Disabled          | `opacity-50`                                   |
| Invalid           | `border-destructive` + ring `/20`              |
| Destructive       | texte + wash `/10`, pas de pavé rouge          |
| Active press      | translation de 1 px                            |

### Icons

Lucide partout (canvas / nav : 16. Porte métier : 20. Chrome sm : 14. Empty : 32. Trait 1.5). Cloche Notifications : stroke only. Pas de wash sur un vide.

---

## 7. Animations

La motion explique, confirme ou maintient une continuité spatiale. Elle ne décore pas. Sans objectif
nommable, l’état change instantanément.

### Décision

| Fréquence                                  | Traitement                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| Navigation / raccourci, 100+ fois par jour | Aucun mouvement. Changement instantané.                                      |
| Liste / hover, dizaines de fois par jour   | Couleur ou opacity 100–160 ms ; mouvement supprimé sauf nécessité explicite. |
| Overlay occasionnel                        | Motion standard de la primitive, 200–300 ms.                                 |
| Geste piloté                               | La primitive suit le geste ; Drawer peut aller jusqu’à 500 ms au relâcher.   |
| Signal rare                                | Un burst fini, jamais une boucle.                                            |

Objectifs autorisés : feedback, indication d’état, continuité spatiale, prévention d’un saut
visuel. « Faire joli » n’est pas un objectif.

### Outil minimal

1. Drawer, Dialog, Popover, Tooltip, Menu, Collapsible et Toast gardent la motion Base UI.
2. Hover, press, couleur et état piloté par attribut : transition CSS ciblée.
3. Entrée d’un contenu monté : CSS `@starting-style`.
4. Séquence prédéterminée : animation CSS.
5. Contrôle programmatique et interruptible : WAAPI `element.animate()`.
6. rAF métier : mascotte uniquement.

Pas de dépendance d’animation, de wrapper autour d’une primitive, de View Transition pour un état
local ou de moteur d’exit React.

### Propriétés

`transform` et `opacity` uniquement. `clip-path` est admis pour une révélation masquée. `height`
n’est admis que dans les primitives Collapsible et Toast Base UI, quand la taille mesurée constitue
leur comportement ; jamais dans un wrapper feature. Interdits : `transition: all`, animation de
`display`, `width`, `grid-template-*`, margin, padding, top ou left, filter animé sur une série
d’éléments, et variable CSS sur un parent pour piloter le transform d’enfants.

Hover avec mouvement : uniquement sous `@media (hover: hover) and (pointer: fine)`. Un press
utilise la translation de 1 px portée par `Button`. La porte métier est l’exception nommée
ci-dessous ; un seul sélecteur possède son `transform`.

### Courbes et budgets

| Usage                      | Durée      | Courbe                            |
| -------------------------- | ---------- | --------------------------------- |
| Press / feedback           | 100–160 ms | `cubic-bezier(0.23, 1, 0.32, 1)`  |
| Tooltip / petit popover    | 125–200 ms | `cubic-bezier(0.23, 1, 0.32, 1)`  |
| Dropdown / Select          | 150–250 ms | `cubic-bezier(0.23, 1, 0.32, 1)`  |
| Reveal Composer            | 160 ms     | `cubic-bezier(0.23, 1, 0.32, 1)`  |
| Mouvement à l’écran        | ≤ 300 ms   | `cubic-bezier(0.77, 0, 0.175, 1)` |
| Drawer piloté par un geste | 200–500 ms | `cubic-bezier(0.32, 0.72, 0, 1)`  |

Jamais `ease-in`. Une animation d’UI hors Drawer gestuel ne dépasse pas 300 ms.
Les utilitaires Tailwind v4 correspondants sont `ease-pierre-out`, `ease-pierre-in-out` et
`ease-pierre-drawer`, définis dans `globals.css`. Pas de cubic-bezier local si l’un des trois
s’applique.

### Patterns nommés

- **Navigation globale et pages** — instantanée, y compris Accueil. Les surfaces sœurs ne
  crossfadent pas.
- **Porte métier** — unique delight de l’accueil, déclenché par un pointeur fin. Survol :
  porte `translateY(-2px) scale(1.006)` en 180 ms et icône
  `translate3d(3px, -2px, 0) rotate(2deg)` en 220 ms, `ease-pierre-out`. Pression :
  `translateY(1px) scale(0.99)` en 100 ms, icône ramenée vers sa position. Transitions CSS
  interruptibles, transform uniquement. Aucun montage, stagger, suivi de pointeur, JS ou ombre.
- **Drawer / Inspector** — motion de la primitive seulement. Le variant default conserve snap et
  nested upstream ; `activity` et `inspector` limitent leur transition à transform + opacity. Aucun
  reveal du header ou du split.
- **Composer flottant** — le dépliage se révèle vers le haut par `clip-path`, 220 ms, `ease-pierre-out` ;
  lâché près de sa place, il y revient par `translate`, 220 ms. Replié, il apparaît
  instantanément ; il se replie de même, et suit le pointeur sans transition.
- **Composer Inspector** — la pile initiale est statique ; seul le shell entrant utilise
  `@starting-style`, opacity + translateY(8 px), 160 ms. Annuler restaure la pile immédiatement.
- **Notifications** — hausse du compteur uniquement : un burst WAAPI interruptible, ≤ 300 ms.
  Montage, ouverture et baisse ne rejouent rien.
- **Work feed** — aucun stagger. Les contrôles secondaires peuvent apparaître par opacity 160 ms,
  avec hover fin et focus clavier.
- **À faire** — lecture et édition se remplacent instantanément. Aucune animation.
- **Toast** — transform + opacity interruptibles. La hauteur mesurée du stack Base UI est
  l’exception primitive ; aucune feature ne la recopie.
- **Contenu généré** — règle partagée par `globals.css` et le chat public : opacity +
  translateY(2 px), 200 ms, stagger 40 ms, backlog 24. Aucun `display` ou filter animé. Caret
  opacity, outils et questionnaires immédiats.
- **Mascotte** — seule surface vivante en rAF. `prefers-reduced-motion` fige respiration, regard,
  orbite et pastille.
- **MORSE** — les six barres de `[data-morse-wave]` suivent la voix par `scaleY`, 90 ms,
  `ease-pierre-out`. `prefers-reduced-motion` laisse le glyphe immobile.
- **DirectoryListLoading** — chargement initial des listes Directory (Rapports, Formulaires,
  Campagnes) : délai 150 ms avant affichage du `Spinner`, entrée `opacity` 150 ms
  `ease-pierre-out` via `@starting-style`, sortie immédiate à l’arrivée des données, swap immédiat
  sous `prefers-reduced-motion`.

### Reduced motion

Chaque pattern porte son media query ou son garde natif. Le fallback global à 0,01 ms est un filet
de sécurité, pas une implémentation. Les déplacements disparaissent ; une opacity courte peut
rester si elle aide à comprendre. Le composer flottant se déplie et revient en place sans transition. Le Composer reste un swap immédiat, le burst Notifications ne
se joue pas, la porte métier garde son pigment sans mouvement, les barres MORSE restent le glyphe et la mascotte devient statique.

### Vérification

Tester à vitesse normale puis 5× dans DevTools, interrompre à mi-course, vérifier le point
d’origine, émuler `prefers-reduced-motion`, et profiler les surfaces répétées. Une motion
impossible à juger dans le code se valide frame par frame ; elle n’est pas approuvée par défaut.

---

## 8. Tables et listes

### DualTable — Boards uniquement

Paper continu. Pas de Card. Deux
`<table className="min-w-full table-fixed font-sans tabular-nums">` + deux
`colgroup` terminés par une colonne tampon libre (`<col data-col-filler="" />`) afin que chaque colonne de données garde exactement sa largeur en pixels et s’élargisse sans comprimer ses voisines jusqu’au défilement horizontal. En-tête fixe `shrink-0` en haut (`h-9`, filet inférieur `border-b`) et corps `flex-1 overflow-auto` portant directement les deux barres de défilement (la barre horizontale reste toujours accessible en bas de fenêtre, synchronisée avec l’en-tête). `DataColumnHeader` hérite de
`TableHead variant="board"` : Geist Mono 12/16 medium, nom brut en base de données (`snake_case`, seule exception §12 : `vac/j` et `vac/e`). Épinglage gauche natif (`columnPinning`, `position: sticky`) sur la colonne `selection` (`44 px`), une colonne d’ancrage par défaut détachable (`id_reclamation`, `id_bail`, `nom_commune`) et toute colonne choisie par l’utilisateur, avec fonds opaques synchronisés et ombre douce de bord uniquement au scroll horizontal (`data-scrolled-x="true"`). Pas de DnD.
Lignes `h-9` (`36 px`, `memo(BoardTableDataRow)`), filet horizontal `border-b border-border/60`, filets verticaux subtils `border-r border-border/40`, activables au clavier, `hover:bg-muted/40`. Cellules = `TableCell variant="board"`,
Geist Sans 13/20 (`data-mono="true"` → Geist Mono 13/20 sur toute colonne `id_*` via la primitive `ui/table.tsx`), `tabular-nums`, **`text-start`**, padding `px-3`. Chargement initial = `BoardTableSkeleton` partagé (primitives `Table` + `Skeleton`, zéro « Chargement… »). Virtualisation sur le corps. L’en-tête cliquable (sans boutons permanents `↑↓` ni entonnoir) affiche uniquement les indicateurs actifs (flèche de tri, point de filtre, icône `Pin`) et ouvre un unique `Popover` shadcn (`w-64`, actions de colonne + colorisation + `Command` de facettes). Le redimensionnement est instantané (drag pointer-captured en DOM direct dans `requestAnimationFrame` sur `<colgroup>`, `<table>` et `left` des colonnes épinglées — zéro re-render React pendant le mouvement, `Escape` annule, un seul commit `onCommitColumnSize` au relâchement), avec cible invisible alignée sur le filet droit qui se révèle au survol ou au drag.

Une seule barre haute `h-10` hors du scroll porte les onglets paniers/phases/statuts à gauche et les actions (`Effacer les filtres` si actif, `Effacer les tris` si tri manuel, `Colonnes`, `Actualiser`, `+ Créer un dossier` sur Impayés) à droite ; elle ne saute pas lors de la sélection, qui affiche un dock flottant bas-centre (`FloatingSelectionDock` / `BoardSelectionDock`, `bg-foreground text-background rounded-xl shadow-float`, séparateur `Separator` vertical). Thead et lignes = `bg-background`. Hiérarchie par filets fins et typographie. Colonne `selection` (`44 px`) toujours visible, épinglée à gauche, portant la pastille non-lue dans sa marge gauche (`[•  ☐]`) et la sélection de plage `Shift+Clic`. Ligne cochée `data-checked:bg-muted/60`. Cellules scalaires et colorisées = `TableCellValue` (valeur vide `—`, pills `Badge` pastel OKLCH `--cell-bg`/`--cell-fg` sans bordure, texte seul par défaut ou icône Lucide explicite quand elle porte un sens métier comme CARL / `FolderKanban`). Colonnes spécialisées partagées : collaborateurs (`CollaboratorChip` en cellule + `OrgUserListItem` en facettes), étiquettes (`Badge variant="secondary"`), micro-indicateurs Relocation unifiés en capsules `h-5 rounded-full` sur les ancres OKLCH (`vac/j` signé `−`/`+` et `vac/e` sans signe en `tabular-nums`, unité `opacity-70` : `Badge variant="outline"` sous le seuil d’alerte puis `TableCellValue` `amber`/`crimson` ; deux frises temporelles horizontales gauche → droite reliées par `ArrowRight` (`FlowTimeline`, primitives partagées `relocation-pills.tsx`, états vides homogènes `EmptyCell`) : les collections d’objets (`ItemStatusStrip`) portent les icônes circulaires pures (bons de travaux, candidatures), tandis que toutes les étapes de frise partagent une unique pastille texte sans icône `StepPill` en majuscules calibrées optiquement à `11/16` (`[data-step-pill]`, `tracking 0.025em`, date `[data-step-pill-date]` sans tracking) (`travaux` : `VC` → `EDLS` → bons → `DISPO` ; `commercialisation` : candidatures → `INSCR` / `CAL` / `BAIL`, sans jamais afficher d’état des lieux d’entrée) — grammaire bijective : `emerald` accompli/signé (`CircleCheck`), `cobalt` actif/planifié (`Clock`), `stone` clos sans suite (`CircleX`), `amber` vigilance vacance, `crimson` alerte critique / retard (`CircleAlert`) / conflit d’entrée, filet plein `outline` établi/remanié (`vac/j` normal, `DISPO` remaniée), et liseré pointillé `border-dashed border-border text-muted-foreground` pour toute tâche en attente (`CircleDashed`) ou date théorique ; l’affichage des dates sur toutes les étapes datées (`VC`, `EDLS`, `DISPO`, `CAL`, `BAIL`) suit la préférence personnelle `timelineDateFormat` (`none` / `dd/mm` / `dd/mm/yy`), avec tooltips au gabarit unique et blocs miroirs dans l’Inspector). **Interdit :** mélanger les lignes de plusieurs phases, KPI cards, DualTable hors Board, lavage de chrome, `text-end` en cellule ou en-tête.

### Directory

Paper. Hover / selected `bg-muted`. Séparateur `/60` ou whitespace. Jamais Card autour. IDs = Geist Sans `tabular-nums`. Dates / horodatages = Geist Sans `tabular-nums`, jamais Geist Mono. **Alignement = `text-start` partout** (identité, accès, génération, actions) — jamais `text-end` / `justify-end` dans la ligne. Directory = une rubrique par onglet (Rapports, Campagnes) — identité empilée (nom + description, 2 lignes max) + métadonnées en colonnes alignées, grille partagée, colonne actions réservée. Historique d’une campagne = pile de rubriques + table Geist Sans 13, pas `DirectoryList`, pas DualTable. Interdit de fusionner les buckets. Notifications, activités et tâches : **Work feed**, pas cette liste.

### Toolbars

`h-7`, buttons `sm`, ghost / outline, une seule barre. Search = `InputGroup`, une instance visible. Board : exception `h-9` pour donner 4 px autour des boutons `sm`, hors du scroll (`Actualiser`, ou la sélection) ; filtres dans le menu de colonne de chaque phase. Find-in-page = overlay distinct.

---

## 9. Accessibilité

Focus visible (`ring-2 ring-ring/20`). Contraste AA body. `prefers-reduced-motion` honoré (`globals.css`). Contrôles nommés. Pas d’interaction souris-only. `prefers-contrast: more` → muted-foreground = ink.

---

## 10. Responsive Electron

Fenêtre desktop, pas un site. Pas de breakpoint mobile comme cible. Largeur utile : table + Inspector 60 rem ; inbox `--work-column-width` (`39.5 rem` max, parité colonne Accueil) à gauche. TitleBar drag ; contrôles `.no-drag`.

---

## 11. Anti-patterns

Ne pas introduire / supprimer :

- gap hors 4/8/16/24 comme rythme de page
- `text-xs` pour les labels (sauf Inspector compose)
- `text-sm` pour les descriptions
- `text-xs` à la place de `FieldDescription`
- override local des primitives
- nouvelle variante Button / Badge / Input
- Card comme page shell, form shell, ou Directory shell
- padding conditionnel par tab dans `App.tsx`
- `p-6` sur un enfant déjà paddé
- h1 sur Board / Conversation / dossier ouvert d’un Split
- `rounded-lg` / `xl` / `2xl` sur canvas
- ombre de page
- deux primaires visuelles sur une même surface
- `size="lg"` comme défaut
- Empty bricolé
- `window.confirm`
- DualTable hors Board
- KPI cards
- `text-end` / `justify-end` dans un DualTable ou une ligne Directory
- couleur de chrome pour hiérarchiser
- pigments d’accueil hors Home
- nouvelle famille de police
- ChoiceTile local
- Sheet métier
- pixel-perfect d’un écran contre le contrat
- préfixe « DEMONSTRATION - » comme chrome
- `text-xl` comme titre de section dans le corps d’un formulaire
- `FieldTitle` 14 comme faux titre de section dans l’éditeur Directory
- Login étiré en Document (`max-w-2xl`, `overflow-y-auto`)
- `DrawerFooter` / footer sticky dans un Inspector
- Toolbar métier dans un header de Drawer
- Troisième chrome de dossier à côté de l’Inspector (`ItemGroup`, Sheet)
- Empty pleine surface dans un Inspector dont le présent est déjà rendu

---

## 12. Exceptions volontairement conservées

| Exception                                                  | Pourquoi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hex des statuts                                            | Données métier, pas chrome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Reports HTML                                               | Hors React                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Mascotte                                                   | Hors React                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| DualTable                                                  | Boards uniquement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Composer flottant (`FloatingComposer`)                     | 64 de haut et texte 16 au lieu d’un contrôle de 32, ombre `shadow-float` au lieu de `shadow-md`, icône PIERRE en couleurs : c’est le seul objet posé sur tous les écrans, il doit se voir sans voile ni bordure. Sa grille (16 / 32 / 12, retrait 60) tient le texte sur un seul axe, replié ou déplié. Refusé : un champ sur l’Accueil et une fenêtre de discussion, deux entrées pour un même geste ; un fond noir, réservé au dock de sélection ; un redimensionnement libre ; un popover de résultats ; une détection d’intention par IA ; des dossiers récents, qui montreraient des noms devant un autre locataire.                                                                                                                                         |
| Fil de dossier dans Dossiers                               | Second `ChatPanel`, avec demandes proposées et copie des réponses. Il est lié au dossier ouvert et disparaît avec lui. Refusé : passer par le composer flottant, qui suit l’utilisateur d’un écran à l’autre et mélangerait deux locataires ; un composeur propre à Dossiers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Conversation                                               | Famille propre (`max-w-3xl`). Composer web : `rounded-xl` sur papier blanc. Composer du fil de dossier : contrôle du formulaire structuré.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Workspace                                                  | Famille propre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Drawer Base UI default                                     | Snap points et nested upstream conservent height/filter. Les variants Pierre les neutralisent et restent transform + opacity.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Burst Notifications WAAPI                                  | L’API `KeyframeEffect` reçoit la courbe canonique en valeur littérale ; elle ne résout pas les variables CSS du thème.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Login coquille compacte                                    | Première surface : fenêtre calée sur la pile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Login, deux phrases légales                                | Serif 12/16 au lieu du 14/19 d’aide. La coquille ne tient pas ce corps. Refusé : une taille de `FieldDescription`, un `text-xs` sur le titre.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Formulaire public                                          | Colonne `max-w-lg` sur papier continu `bg-background` sans `Card` enveloppante (hors `Card` d’anomalies `data-invalid`) : en-tête empilé optionnel logo PNG transparent `h-10` + courte description publique 16/24 Geist Serif atténué (`font-serif text-base leading-6 text-muted-foreground`), séparé du contenu par `Separator` (`gap-6`) ; écran mot de passe préalable logo seul + `Separator` + champ mot de passe ; champs et mentions 12/16 sur le même rail d’encre ; `Envoyer` en fin de formulaire ; confirmation sans `Card` avec bouton `Retour` et décompte 5 s ; `h1` `sr-only`. Le répondant externe n’est pas une page Document. Refusé : `max-w-document`, bandeau visible, titre « Accès », `Card` enveloppante, une nouvelle taille de texte. |
| Prestataires, champs                                       | Adresses, modèles, clés, UUID, HTML et JSON se lisent en Geist Mono via `mono` sur `Input`, `InputGroupInput` ou `Textarea`. Refusé : `font-mono` au caller, Geist Sans sur ces champs, mono sur le reste de l’administration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Contrôles HTML bruts                                       | HomeDoor, exemples Conversation, cible `render={<button />}` et input fichier `sr-only`. La mascotte reste hors React. Refusé : un autre `<button>`, `<input>`, `<textarea>`, `<select>` ou `<dialog>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Lecteur de note                                            | `Retour` seul en tête de colonne, le `h1` de l’article en dessous. Le titre est long : le coller au bouton le coupe. Refusé : la même ligne que les pages à `h1`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Card d’anomalies                                           | Filet `border-destructive` sur `Card` via `data-invalid` lorsque la carte regroupe des champs manquants bloquants (« À compléter »). Le filet `border-border` la confond avec une section de saisie ordinaire. Refusé : un fond `bg-destructive/10` sur toute la carte, une variante dédiée sur `Card`, ou un `className` au caller.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| En-têtes `vac/j`, `vac/e` et `exp/j`                       | Boards Relocation et Assurances : les colonnes `jours_de_vacance`, `perte_vacance_en_euros` et `jours_expiration` surchargent leur libellé d’en-tête affiché en `vac/j`, `vac/e` et `exp/j` (en Geist Mono minuscules, `columnId` inchangé en `snake_case`) pour maintenir la densité horizontale des colonnes par défaut. Refusé : renommer les clés JSON ou créer un dictionnaire de libellés généralisé sur tous les Boards.                                                                                                                                                                                                                                                                                                                                   |
| Pastilles `StepPill` 11/16                                 | Boards & Inspectors Relocation et Assurances : `[data-step-pill]` applique une calibration optique `11 px / 16 px` (`0.6875rem`) + `letter-spacing: 0.025em` sur les étapes en majuscules (`VC`, `EDLS`, `DISPO`, `INSCR`, `CAL`, `BAIL`, `EMAIL 1`, `RCS 1`, `COURRIER`, `LRAR`, `PAUSE`) afin que leur hauteur de capitale s’équilibre face aux chiffres `12/16` de `vac/j` / `vac/e` / `exp/j` et aux icônes `12 px` d’`ItemStatusStrip` (`[data-step-pill-date]` réinitialise le tracking à `0`). Refusé : `text-[11px]` arbitraire au caller ou majuscules `12 px` optiquement surdimensionnées.                                                                                                                                                             |
| Duo `Inter + Merriweather` (`[data-work-feed]`)            | Bande 3 Accueil et tiroir `ActivityPanel` : `Inter Variable` (`13 px` / `11.5 px`) pour chrome, dates civiles, titres de todos et chips `20 px`, associé à `Merriweather Variable` (`12.5 px` / `12 px`, sous-ensembles Latin + Latin-Ext uniquement) pour les phrases narratives et les notes humaines. La distinction sans/serif sépare instantanément les objets structurés de la narration sans filet `divide-y` ni boîte. Refusé : étendre `Inter` ou `Merriweather` hors `[data-work-feed]`, charger les sous-ensembles cyrillique/vietnamien, ou revenir à Geist Serif Regular sans contraste optique à `12 px`.                                                                                                                                           |
| `DossierChip` OKLCH métier (`[data-work-feed]`)            | Bande 3 Accueil et tiroir `ActivityPanel` : `[data-wf-dossier]` dérive ses pastels OKLCH (`L 0.91 / C 0.055`, encre `L 0.28 / C 0.11`) depuis les variables `--home-*` existantes dans un cartouche cubique `rounded-sm` sans icône, afin d’identifier le métier d’un dossier en clôture de phrase dans la continuité des Portes Métiers. Refusé : palette hors `--home-*`, icônes Lucide dans la chip, ou pigments d’accueil hors Home et Work feed.                                                                                                                                                                                                                                                                                                             |
| Voile papier `stone-50` sur `Équipe` (`[data-wf-ambient]`) | Colonne droite `Équipe` de l’Accueil : un voile `::after` uniforme à `53 %` de `--background` (`pointer-events: none`, levé sur `:hover`, `:focus-within` et popover ouvert, respectant `prefers-reduced-motion`) fait reculer le flux calme derrière la colonne actionnable de gauche sans dupliquer les composants ni délaver les couleurs. Refusé : variantes de composants « atténuées », `opacity` directe sur les textes, ou voile dans le tiroir `ActivityPanel`.                                                                                                                                                                                                                                                                                          |

---

## 13. Règle de décision

Pour chaque problème UI :

1. Quelle est la page type ?
2. Quels patterns sont nécessaires ?
3. Quelle primitive existante doit être utilisée ?
4. Peut-on résoudre le problème sans nouvelle règle ?
5. Si non : **STOP** et vérifier si cette nouvelle règle mérite d’entrer dans ce document.

Ne jamais résoudre un problème par un override local simplement parce que c’est plus rapide.

---

## 14. The Pierre Visual Test

1. Cet écran est-il Apple Premium, ou seulement du shadcn propre ?
2. Fonctionnerait-il sans borders ?
3. Ai-je créé une Card alors qu’une surface suffirait ?
4. Ai-je utilisé une couleur uniquement pour la hiérarchie ?
5. Les contrôles sont-ils inutilement grands (`h-10`) ?
6. Y a-t-il plus d’un niveau de radius sans raison ?
7. Les infos importantes sont-elles hiérarchisées par la typo ?
8. L’écran est-il un outil, ou un dashboard SaaS ?
9. Puis-je supprimer 20 % du chrome sans perdre d’information ?
10. Plus d’un `Button` filled ?
11. Ombre sur la page ?
12. `App.tsx` connaît-il encore le padding de cette tab ?
13. Ce cas invente-t-il une règle locale au lieu d’utiliser un pattern ?
14. Cet Inspector est-il une page miniature (footer, KPI, DualTable, Document) ?
