---
title: 'Télémétrie'
description: 'Savoir exactement ce qu’une instance PIERRE envoie à l’éditeur, ce qu’elle n’envoie jamais, et comment s’y opposer.'
audience: technique
sidebar:
  order: 7
  label: 'Télémétrie'
---

PIERRE enregistre un compteur à chaque action métier, dans deux buts. Le premier est local et vous sert : ces compteurs alimentent l’écran de [suivi de la consommation](/utiliser/administrer/statistiques/) de votre instance, qui vous dit quels modules vos équipes utilisent réellement. Le second bénéficie à l’éditeur : un agrégat est transmis pour savoir quelles fonctions aident les organismes et lesquelles restent inutilisées.

> [!IMPORTANT]
> **Trois choses à savoir avant de lire la suite.** L’envoi est **actif par défaut**. Il n’existe **aucun réglage permettant de le désactiver** : la seule façon de s’y opposer est une règle de pare-feu sortant, décrite plus bas. Et si aucune donnée personnelle n’est transmise, le champ `host` **identifie votre organisme**, ce qui en fait une donnée d’entreprise.

## Ce qui est envoyé, et ce qui ne l’est jamais

Les événements sont regroupés en mémoire puis transmis par lots vers `https://agent.pierre-ia.org/telemetry`. Chaque événement contient un code et son horodatage, rien d’autre.

```json title="POST https://agent.pierre-ia.org/telemetry"
{
  "host": "ia.bailleur.fr",
  "events": [
    { "event": "ia.discussion", "createdAt": "2026-12-20T10:14:02Z" },
    { "event": "canal.rcs", "createdAt": "2026-12-20T10:14:03Z" }
  ]
}
```

| Envoyé au formulaireur, trois champs seulement                                     | Jamais envoyé                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `host` : le nom d’hôte public de votre instance — **il identifie votre organisme** | Aucun nom, prénom, adresse, courriel, téléphone ni identifiant de collaborateur                        |
| `event` : un code `famille.brique`, parmi les seize listés ci-dessous              | Aucun identifiant de dossier, aucun message, aucune pièce jointe, aucune question ni réponse du modèle |
| `createdAt` : un horodatage UTC à la seconde                                       | Aucune donnée financière, aucun volume de jetons, aucun contenu de vos sources                         |

### Les seize codes émis

| Famille     | Codes                                                        |
| ----------- | ------------------------------------------------------------ |
| `ia`        | `ia.discussion`, `ia.generation`, `ia.mention`, `ia.rapport` |
| `activite`  | `activite.note`, `activite.tache`                            |
| `canal`     | `canal.rcs`, `canal.sms`, `canal.email`, `canal.courrier`    |
| `operation` | `operation.campagne`, `operation.formulaire`                 |
| `modele`    | `modele.carl`, `modele.morse`                                |
| `donnees`   | `donnees.otto_entrant`                                       |

## Comment cela fonctionne

À chaque action mesurée, le serveur effectue deux opérations légères (`server/utils/telemetry.ts`).

**Une écriture locale** insère l’événement dans la table `telemetry` de votre base — identifiant, horodatage, hôte, code —, immédiatement visible dans l’application.

**Un envoi non bloquant** empile les événements en mémoire puis les transmet par lots de 200 au plus, toutes les deux secondes ou dès que le lot est plein, avec un délai d’attente de cinq secondes. Les hôtes non publics — `localhost`, adresses IP, domaines en `.local`, `.internal`, `.lan`, `.home`, `.test`, `.invalid`, et `example.*` — ainsi que le formulaireur lui-même ne déclenchent **aucun appel réseau**. Une instance de test ou de développement n’émet donc rien.

## Vérifier ce qui est réellement enregistré

Votre direction informatique peut inspecter le contenu exact par une requête en lecture seule :

```bash title="Les 20 derniers événements enregistrés sur votre serveur"
sqlite3 -readonly /var/lib/pierre/datastore.sqlite \
  "SELECT created_at, host, event FROM telemetry ORDER BY id DESC LIMIT 20;"
```

Ce que vous lisez là est exactement ce qui part : il n’existe pas d’autre source d’envoi.

## S’y opposer

La seule façon de bloquer ces envois est **une règle de pare-feu interdisant les flux sortants vers `agent.pierre-ia.org`**.

L’envoi étant strictement non bloquant et silencieux en cas d’échec, l’instance continue alors de fonctionner normalement : aucun ralentissement, aucun message d’erreur pour les utilisateurs, et les compteurs locaux restent disponibles dans l’application. C’est également la situation du palier de souveraineté le plus confiné décrit dans [Souveraineté numérique](/decider/souverainete/).

## Comment on sait que ça a marché

Après avoir posé la règle de pare-feu, vérifiez que les compteurs locaux continuent de s’incrémenter — la requête ci-dessus doit montrer des événements récents — et que les journaux du serveur ne signalent aucune erreur bloquante. Les deux conditions réunies confirment que le blocage est effectif et sans effet de bord.
