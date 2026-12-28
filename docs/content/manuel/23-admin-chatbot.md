---
title: 'Administration · Agents conversationnels'
description: 'Configurer le chatbot public (default) et les agents internes spécialisés dans PIERRE : JSON, prompt système, icône SVG, trace et documents.'
sidebar:
  order: 23
  label: 'Admin · Chatbots'
---

L’écran `Agents conversationnels` règle les assistants de l’organisme : l’**agent public** (`default`), accessible aux collaborateurs et aux tiers externes, et les **agents internes**, réservés aux collaborateurs auxquels on les attribue.

L’agent public comporte un JSON, un prompt système et une icône SVG. Chaque agent interne comporte un JSON et un prompt système. Les droits d’accès aux agents internes se règlent dans [Utilisateurs](/manuel/21-admin-utilisateurs/), les documents dans [Encyclopédie](/manuel/20-admin-encyclopedie/) et le modèle de langage dans [Prestataires](/manuel/22-admin-prestataires/).

## Mise en route complète

1. **Configurer l’agent public** — Dans `Administration → Agents conversationnels`, sur l’onglet `Agent public`, collez le JSON, rédigez le prompt système, déposez l’icône SVG, puis cliquez sur `Enregistrer`.
2. **Créer les agents internes** — Ouvrez l’onglet `Nouvel agent` (`+`), collez un JSON portant un `id` libre (ex. `cadre-astreinte`), rédigez son prompt système, puis cliquez sur `Enregistrer`.
3. **Affecter les documents et reconstruire** — Dans [Administration · Encyclopédie](/manuel/20-admin-encyclopedie/), cochez chaque agent sur les sources qu’il peut lire, puis cliquez sur `Reconstruire`.
4. **Ouvrir les accès aux équipes** — Dans [Administration · Utilisateurs](/manuel/21-admin-utilisateurs/), cochez chaque agent interne sur les profils concernés, puis vérifiez le site public et l’écran [Discuter](/manuel/10-discuter/).

### Distinguer les trois noms

| Nom                     | Où vous l’écrivez                                                 | Où les utilisateurs le voient                                                         |
| ----------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Identifiant (`id`)      | Clé `id` du JSON                                                  | Onglet de cette page (`Agent public` pour `default`, sinon `cadre-astreinte`…).       |
| Nom affiché (`display`) | Clé `display` du JSON                                             | Menu `Profil` dans Discuter, cases `Chatbots` des comptes, profils de l’encyclopédie. |
| Nom de l’organisme      | [Prestataires](/manuel/22-admin-prestataires/), carte `Organisme` | Porte `Discuter avec {nom}`, nom sous l’icône mobile, expéditeur des e-mails.         |

## Modèles JSON prêts à coller

L’identifiant `id` fait de 1 à 64 caractères (minuscules, chiffres, `-`, `_` ; `default` et `icons` sont réservés). Il ne se renomme pas : pour en changer, créez un nouvel agent puis supprimez l’ancien.

### Agent public (default)

```json title="Configuration Agent public"
{
  "id": "default",
  "display": "PIERRE",
  "community_knowledge": true,
  "trace": "none",
  "attachments": false,
  "greetings": [
    "Bonjour, je peux vous aider sur votre logement.",
    "Bonsoir, une question sur votre dossier ?"
  ],
  "examples": [
    "Comment déposer mon préavis ?",
    "Où payer mon loyer ?",
    "Que faire en cas de trouble de voisinage ?"
  ],
  "disclaimer": "Cette réponse est indicative. Pour une décision, contactez votre agence."
}
```

### Agent interne — Astreinte

```json title="Configuration cadre-astreinte"
{
  "id": "cadre-astreinte",
  "display": "Cadre d'astreinte",
  "community_knowledge": true,
  "trace": "collapsed",
  "attachments": true,
  "greetings": ["Que s'est-il passé ?"],
  "examples": [
    "Quelle est la procédure en cas de fuite d'eau la nuit ?",
    "Qui déclencher pour une mise en sécurité ?"
  ],
  "disclaimer": "Vérifiez la procédure avant d'engager une dépense."
}
```

### Agent interne — Recouvrement

```json title="Configuration recouvrement"
{
  "id": "recouvrement",
  "display": "Recouvrement",
  "community_knowledge": false,
  "trace": "tools",
  "attachments": true,
  "greetings": ["Quel dossier voulez-vous éclairer ?"],
  "examples": ["Quelle est la procédure de plan d'apurement ?"],
  "disclaimer": "Cette réponse ne remplace pas la décision du chargé de recouvrement."
}
```

## Référence des clés du JSON

Toutes les clés ci-dessous sont obligatoires :

| Clé                   | Valeurs                                  | Effet                                                                                           |
| --------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `id`                  | Identifiant de l’agent                   | `default` pour l’agent public ; libre (minuscules, chiffres, `-`, `_`) pour un interne.         |
| `display`             | Chaîne non vide                          | Libellé humain dans `Discuter`, `Utilisateurs` et `Encyclopédie`.                               |
| `community_knowledge` | `true` / `false`                         | `true` ajoute la [base HLM partagée](/core-intelligence-hlm/) aux documents de votre organisme. |
| `trace`               | `none`, `tools`, `collapsed`, `expanded` | Niveau de détail affiché du raisonnement et des outils utilisés (`none` conseillé en public).   |
| `attachments`         | `true` / `false`                         | Active ou masque le dépôt de pièces jointes (5 fichiers, 10 Mo/fichier, 20 Mo max).             |
| `greetings`           | Liste non vide                           | Une phrase tirée au sort sur l’écran vide (site public et Discuter).                            |
| `examples`            | Liste non vide                           | Questions cliquables affichées sur le site public tant que le fil est vide.                     |
| `disclaimer`          | Chaîne non vide                          | Mention affichée sous la saisie du site public dès le premier message.                          |

> [!WARNING]
> **Clés refusées ou ignorées** — Ne placez jamais `instructions`, `prompt`, `custom_data`, `enabled` (sur un interne) ni aucune clé inconnue (`model`, `name`…) dans le JSON. `reasoning_effort` est ignorée : le modèle et l’effort se règlent globalement dans [Prestataires](/manuel/22-admin-prestataires/).

## Le prompt système (`AGENTS.md`)

Le champ accepte le Markdown. Un prompt vide est refusé (`AGENTS.md vide.`). Conservez la balise `{{knowledge-schema}}` afin que PIERRE y injecte automatiquement la carte DDL SQLite annotée de l’agent :

```markdown title="Exemple minimal de prompt système"
Tu es l'assistant des locataires de cet organisme.

Tu vouvoies. Tu réponds en français, en peu de phrases. Tu t'appuies sur les documents de la base. Si la base ne contient pas la réponse, tu le dis, et tu n'inventes rien.

{{knowledge-schema}}
```

PIERRE ajoute automatiquement la date et l’heure courantes dans le fuseau de `core.meta.json`, sinon `Europe/Paris`. Un exemple complet de prompt système pour chatbot public est disponible dans [`Agent public.md`](/core-intelligence-hlm/parametrages/Agents%20conversationnels/Agent%20public.md).

## Icône, fermeture et suppression

- **Icône SVG (agent public uniquement)** : un seul fichier `.svg` simple ; PIERRE génère les icônes mobiles lors du dépôt.
- **Fermer le site public** : cliquez sur `Désactiver` sur la carte `Agent public` (le site affiche alors `Accès réservé`).
- **Supprimer un agent interne** : `Supprimer` retire l’agent des onglets, de `Discuter` et des cases à cocher. Si vous recréez plus tard un agent portant le même `id`, il retrouve ses affectations antérieures après reconstruction.

## Effet d’un enregistrement

| Ce que vous modifiez                           | Conséquence immédiate                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| La dernière pièce manquante d’un agent         | PIERRE construit la base de l’agent avant de répondre (attendez le toast `Enregistré`).     |
| Le prompt système seul                         | Mis à jour pour toutes les nouvelles conversations, sans reconstruire toute l’encyclopédie. |
| `community_knowledge`                          | Reconstruit la base de l’agent pour ajouter ou retirer la base partagée.                    |
| `display`, `greetings`, `trace`, `attachments` | Aucune reconstruction ; rouvrez `Discuter` ou le site pour voir l’effet.                    |
| Une affectation dans l’encyclopédie            | Cliquez sur `Reconstruire` dans l’[Encyclopédie](/manuel/20-admin-encyclopedie/).           |

## Si quelque chose ne va pas

| Message ou symptôme                             | Suite                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `JSON invalide.` / `JSON objet requis.`         | Vérifiez guillemets doubles, virgules et absence de virgule finale ou commentaire.           |
| `id incohérent.` / `Identifiant invalide`       | Minuscules, chiffres, `-`, `_` ; `default` et `icons` sont réservés.                         |
| `prompt système hors du JSON.`                  | Retirez `instructions` / `prompt` du JSON et collez le texte dans `Prompt système`.          |
| `L’icône doit être un SVG` / `icône illisible.` | Déposez un fichier `.svg` propre et simplifié.                                               |
| Le site dit `Accès réservé`                     | Il manque une des trois pièces (JSON, prompt, icône) ou une clé inconnue bloque l’ouverture. |
| Le locataire ne voit pas vos procédures         | Affectez les documents à cet agent dans l’Encyclopédie, puis `Reconstruire`.                 |
