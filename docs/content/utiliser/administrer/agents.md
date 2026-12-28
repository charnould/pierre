---
title: 'Régler les assistants'
description: 'Définir ce que chaque assistant sait faire, à qui il s’adresse et sur quelles sources il s’appuie, pour l’assistant ouvert aux locataires comme pour les assistants internes.'
audience: metier
sidebar:
  order: 6
  label: 'Régler les assistants'
---

Votre organisme peut proposer deux sortes d’assistants. **L’assistant public** est accessible à tout le monde, y compris aux locataires depuis un site ouvert. **Les assistants internes** sont réservés aux collaborateurs à qui vous les attribuez, et peuvent être spécialisés par métier : un assistant d’astreinte, un assistant recouvrement.

Régler un assistant, c’est décider trois choses : **à qui il parle**, **ce qu’il a le droit de lire**, et **comment il se comporte quand il ne sait pas**. La troisième est la plus importante.

## À quoi ça sert

Un assistant sans réglage répond à tout, sur tous les sujets, avec un aplomb égal. Cet écran lui donne un périmètre, un ton et une prudence. Il ne lui donne pas ses connaissances : celles-ci viennent des sources que vous affectez dans [Donner ses sources](/utiliser/administrer/encyclopedie/).

## La mise en route, dans l’ordre

1. **Régler l’assistant public.** Sur son onglet, renseignez son profil, rédigez ses instructions, déposez son icône, puis enregistrez.
2. **Créer les assistants internes.** Ouvrez l’onglet `Nouvel agent`, donnez-lui un identifiant, rédigez ses instructions, enregistrez.
3. **Affecter les sources, puis reconstruire.** Dans [Donner ses sources](/utiliser/administrer/encyclopedie/), cochez chaque assistant sur les documents qu’il peut lire, puis `Reconstruire`. Sans cette étape, l’assistant est muet.
4. **Ouvrir les accès.** Dans [Ouvrir les accès](/utiliser/administrer/utilisateurs/), cochez chaque assistant interne sur les profils concernés.

> [!IMPORTANT]
> **L’ordre compte.** Un assistant admirablement réglé qui n’a reçu aucune source répondra poliment qu’il ne sait pas. Commencez toujours par les sources.

## Distinguer les trois noms

C’est la confusion la plus fréquente de cet écran.

| Nom                   | Ce que c’est                                                                                 | Où on le voit                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| L’identifiant         | Le nom technique de l’assistant, que vous choisissez à la création et qui ne se renomme plus | Uniquement sur les onglets de cet écran                                                        |
| Le nom affiché        | Le nom humain de l’assistant                                                                 | Dans le choix du profil de [Discuter](/utiliser/discuter/), sur les comptes et sur les sources |
| Le nom de l’organisme | Le nom de votre bailleur                                                                     | Sur la ligne « Demander à… » de la barre de recherche, et comme expéditeur des courriels       |

L’identifiant ne se renomme pas. Pour en changer, créez un nouvel assistant et supprimez l’ancien.

## Ce que vous réglez pour chaque assistant

| Réglage                           | Ce qu’il décide                                                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Le nom affiché                    | Comment les utilisateurs désignent l’assistant                                                                       |
| La base de connaissances partagée | S’il s’appuie, en plus de vos propres documents, sur le [fonds réglementaire HLM mutualisé](/core-intelligence-hlm/) |
| Le détail du raisonnement affiché | S’il montre, et à quel point, les étapes par lesquelles il est passé                                                 |
| Les pièces jointes                | Si l’utilisateur peut lui soumettre un document                                                                      |
| Les phrases d’accueil             | Ce qu’il dit sur un écran vide                                                                                       |
| Les exemples de questions         | Les questions cliquables proposées sur le site public                                                                |
| L’avertissement                   | La mention affichée sous la saisie, qui rappelle la portée de la réponse                                             |

**Pour l’assistant public, n’affichez pas le détail du raisonnement** : un locataire n’a rien à faire des étapes internes, et elles peuvent révéler la structure de vos données.

**Soignez l’avertissement.** C’est la seule phrase que lira un locataire pressé. « Cette réponse est indicative ; pour une décision, contactez votre agence » vaut mieux qu’une formule juridique.

La référence exacte des réglages et des profils prêts à coller figure dans les [paramétrages](/core-intelligence-hlm/ressources/parametrages/), avec des exemples complets pour un assistant public, un assistant d’astreinte et un assistant recouvrement.

## Rédiger les instructions de l’assistant

C’est la partie la plus déterminante, et la plus difficile. Les instructions disent à l’assistant qui il est, à qui il parle, et ce qu’il fait quand il ne sait pas.

Un exemple minimal, pour un assistant ouvert aux locataires :

> Tu es l’assistant des locataires de cet organisme.
>
> Tu vouvoies. Tu réponds en français, en peu de phrases. Tu t’appuies uniquement sur les documents de la base. Si la base ne contient pas la réponse, tu le dis clairement et tu invites la personne à contacter son agence. Tu n’inventes jamais un montant, une date ni une procédure.
>
> Tu ne donnes jamais d’information sur un autre logement que celui de la personne, ni sur un autre locataire.

Quatre principes se dégagent de l’expérience.

**Dites ce qu’il doit faire quand il ne sait pas.** C’est la consigne qui évite le plus de dégâts. Sans elle, un assistant comble les silences.

**Interdisez explicitement d’inventer des montants, des dates et des procédures.** Ce sont les trois catégories où une erreur coûte le plus cher à un locataire.

**Fixez le registre, pas seulement le sujet.** Vouvoiement, longueur, niveau de langue : un assistant qui tutoie un locataire âgé fait un dégât d’image que personne n’avait anticipé.

**Restez court.** Des instructions de dix lignes claires valent mieux que deux pages. Ce qui relève de la connaissance va dans les sources, pas ici.

> [!NOTE]
> **Une balise à ne pas supprimer.** Les instructions contiennent une balise `{{knowledge-schema}}` qui n’a l’air de rien. Elle indique l’endroit où PIERRE insère automatiquement la description des données auxquelles l’assistant a accès — sans elle, l’assistant ignore de quoi il dispose. Conservez-la, même si vous réécrivez tout le reste. La date et l’heure courantes sont également ajoutées automatiquement.

Un exemple complet d’instructions pour un assistant public est disponible dans [`Agent public.md`](/core-intelligence-hlm/parametrages/Agents%20conversationnels/Agent%20public.md).

## Icône, fermeture et suppression

L’**icône** ne concerne que l’assistant public : déposez un fichier vectoriel simple, PIERRE en dérive les formats mobiles.

**Fermer le site public** se fait par `Désactiver` sur la carte de l’assistant public. Le site affiche alors « Accès réservé ».

**Supprimer un assistant interne** le retire des onglets, de l’écran de discussion et des comptes. Si vous recréez plus tard un assistant portant le même identifiant, il retrouve ses affectations de sources après reconstruction.

## Ce qui prend effet immédiatement, et ce qui demande une reconstruction

| Ce que vous modifiez                                     | Conséquence                                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Les instructions seules                                  | Prises en compte pour toutes les nouvelles conversations, sans reconstruction                  |
| Le nom affiché, l’accueil, les exemples, l’avertissement | Effet immédiat ; rouvrez l’écran de discussion pour le voir                                    |
| Le recours à la base partagée                            | Reconstruction de la base de l’assistant, automatique                                          |
| Une affectation de source                                | **Demande un `Reconstruire`** depuis [Donner ses sources](/utiliser/administrer/encyclopedie/) |

## Bien faire

**Ouvrez l’assistant public en dernier.** Réglez et éprouvez d’abord les assistants internes : vos collègues signaleront les réponses insuffisantes, pas vos locataires.

**Relisez les premières conversations.** C’est dans [Relire les conversations](/utiliser/administrer/conversations/) que vous verrez si vos instructions tiennent face aux vraies questions.

**Un assistant par métier, pas un assistant pour tout.** Un assistant d’astreinte et un assistant recouvrement donnent de meilleures réponses que l’un des deux chargé des deux sujets, parce que leurs instructions et leurs sources sont resserrées.

## Si quelque chose ne va pas

| Message ou symptôme                        | Cause                                               | Ce que vous faites                                                                        |
| ------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Le profil est refusé comme invalide        | Une erreur de syntaxe, souvent une virgule en trop  | Repartez d’un exemple des [paramétrages](/core-intelligence-hlm/ressources/parametrages/) |
| `Identifiant invalide`                     | Caractère interdit, ou identifiant réservé          | Utilisez minuscules, chiffres, tiret et tiret bas                                         |
| Les instructions sont refusées comme vides | Le champ d’instructions est vide                    | Rédigez au moins les quelques lignes de l’exemple ci-dessus                               |
| L’icône est refusée                        | Le fichier n’est pas un vectoriel exploitable       | Déposez un fichier vectoriel simplifié                                                    |
| Le site public dit « Accès réservé »       | Il manque une pièce : profil, instructions ou icône | Complétez les trois, puis enregistrez                                                     |
| Le locataire ne trouve pas vos procédures  | Les sources ne sont pas affectées à cet assistant   | Cochez-les puis `Reconstruire`                                                            |
| L’assistant répond à côté                  | Son périmètre est trop large                        | Resserrez ses instructions, et vérifiez quelles sources il peut lire                      |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. Le modèle de langage utilisé par tous les assistants se règle par ailleurs dans [Prestataires et fournisseurs](/installer/prestataires/).
