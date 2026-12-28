---
title: 'Prestataires et fournisseurs'
description: 'Brancher le modèle de langage, les jetons d’échange avec le progiciel de gestion et les prestataires de canaux, et vérifier que chaque raccordement fonctionne.'
audience: technique
sidebar:
  order: 3
  label: 'Prestataires'
---

**Le cycle tient en trois phrases.** Cet écran déclare à PIERRE avec qui il travaille : quel modèle de langage raisonne sur les dossiers, quel prestataire achemine les messages, et quels jetons autorisent votre progiciel de gestion à livrer ses données. Les secrets saisis ici sont chiffrés par la clé maître du serveur et ne sont jamais réaffichés en clair : une valeur enregistrée se signale par une coche, un secret par un masque. Laisser un champ secret vide conserve la valeur déjà enregistrée.

L’écran se compose de quatre cartes et d’un unique bouton d’enregistrement. Le domaine public et le dimensionnement mémoire des micro-VMs vivent à part, dans `/etc/pierre.env`, sans aucun secret ; la clé maître `/etc/pierre.key` chiffre les prestataires en `AES-256-GCM` ([Serveur Linux](/installer/serveur/)).

## Organisme

Le **nom** de votre organisme, affiché sur la porte d’accès à l’assistant, dans les courriels sortants et sous l’icône de l’application installée sur mobile.

## Jetons d’échange avec le progiciel de gestion

Cette carte ouvre l’accès machine à l’espace `/otto`, qu’utilisent les commandes de livraison, de récupération et d’acquittement, ainsi que l’interface de programmation.

1. Copiez le point d’accès `https://<hôte>/otto`.
2. Créez un jeton nommé, avec la portée adaptée : `push` pour livrer, `pull` pour récupérer, `all` pour les deux.
3. **Le secret complet n’apparaît qu’une seule fois.** Enregistrez-le immédiatement dans un fichier à droits restreints, que votre planificateur lira par la variable `OTTO_TOKEN_FILE`. Seule son empreinte `SHA-512` reste côté serveur.

La table liste les jetons actifs, et la corbeille les révoque immédiatement. Un jeton n’autorise jamais l’administration, et les portées sont étanches : un jeton `push` ne peut pas lire, un jeton `pull` ne peut pas écrire. Le détail des échanges est décrit dans [Échanges avec le progiciel de gestion](/installer/erp-otto/).

**Comment on sait que ça a marché :** depuis le poste qui livrera les données, une requête `HEAD` authentifiée sur `/otto/core` doit répondre sans erreur d’autorisation.

## Modèle de langage

Vous apportez votre propre accès : PIERRE ne s’interpose jamais entre votre organisme et le fournisseur. L’arbitrage entre cloud et inférence interne se fait en comité ([Choisir son intelligence artificielle](/decider/intelligence-artificielle/)) ; cette carte en assure la mise en œuvre.

| Champ                | Valeur attendue                                                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Type**             | `Anthropic`, `OpenAI`, ou `OpenAI-compatible` pour Mistral, un hébergeur souverain ou un moteur interne                                                                                                           |
| **Adresse de l’API** | `https://` pour tout fournisseur externe. `http://` n’est autorisé que vers la boucle locale (`127.0.0.1`, `localhost`, `[::1]`) ou une plage privée `RFC 1918` (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) |
| **Modèle et effort** | Texte libre ; par défaut `claude-sonnet-5-6` et `medium`. Autres exemples : `gpt-6.3-astra`, `mistral-5-flash`, `qwen3:32b`                                                                                       |
| **Clé d’accès**      | Obligatoire pour `Anthropic` et `OpenAI`, facultative pour un moteur local sans authentification                                                                                                                  |

**Comment on sait que ça a marché :** PIERRE interroge `/models` avant d’enregistrer. Une adresse injoignable ou une clé refusée ne remplace jamais la configuration précédente — l’échec est donc sûr.

Un échange déjà en cours se termine avec l’ancienne configuration. Les micro-VMs ouvertes sont ensuite recyclées, et la question suivante utilise immédiatement le nouveau modèle, sans que l’historique visible par les collaborateurs soit affecté.

### Brancher un moteur d’inférence interne

Sélectionnez le type `OpenAI-compatible`, laissez la clé vide si votre moteur n’exige pas d’authentification, puis renseignez l’adresse et le nom exact du modèle.

| Moteur                         | Adresse à saisir                        | Remarque                                                                                                                                                             |
| ------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ollama**, même machine       | `http://127.0.0.1:11434/v1`             | Ollama reste lié à `127.0.0.1` ; PIERRE route la micro-VM via l’alias privé `host.docker.internal` (`100.96.0.1`) sans affaiblir la vérification de l’en-tête `Host` |
| **`llama.cpp`**                | `http://127.0.0.1:8080/v1`              | Démarrer avec `llama serve --host 127.0.0.1 --port 8080 --jinja -c 32768 -m <modele.gguf>`                                                                           |
| **Serveur d’inférence séparé** | `http://10.x.x.x:8080/v1` ou `https://` | Compatible vLLM, SGLang, Ollama ou `llama-server` sur une plage privée du réseau interne                                                                             |

**Prérequis du modèle.** Les agents exécutent des outils — requêtes en lecture seule, extraction de documents, lecture de chronologie, qualification. Retenez donc un modèle doté d’un **appel d’outils fiable** et d’une **fenêtre de contexte d’au moins 32 768 unités**, par exemple Qwen 3 ou Qwen 2.5 à partir de 32 milliards de paramètres, Mistral Small 24 B, ou GPT-OSS 20 B et 120 B.

**Prérequis matériel.** Les ordres de grandeur ci-dessous permettent de demander un devis ; ils varient fortement avec le nombre d’utilisateurs simultanés.

| Profil d’usage                                                  | Taille de modèle visée                     | Mémoire graphique |
| --------------------------------------------------------------- | ------------------------------------------ | ----------------- |
| **Pilote ou petit organisme**, quelques utilisateurs simultanés | 24 à 32 milliards de paramètres, quantifié | 24 à 48 Gio       |
| **Production multi-équipes**, concurrence régulière             | 32 à 70 milliards, ou modèle à experts     | 80 à 160 Gio      |

Les poids du modèle se téléchargent une seule fois à la mise en service. Aucun modèle librement téléchargeable n’a à ce jour été évalué sur notre banc d’essai : éprouvez le vôtre avant de commander le serveur.

## Canaux de communication

Chaque famille — messagerie enrichie et SMS, courriel, courrier — propose un sélecteur de prestataire suivi de ses champs propres. Vous apportez votre propre contrat : PIERRE n’achète rien en votre nom.

- **Messagerie enrichie et SMS** : nom d’expéditeur, jeton produit, adresse de rappel et secret partagé, régénérable.
- **Courriel** : domaine d’envoi, identifiants, secret de signature, logo transparent et gabarit HTML. **Conservez impérativement les balises `{{ logo_inline_cid }}` et `{{ message }}`**, sans lesquelles le gabarit ne peut pas être rempli. Le bouton d’envoi de test s’active dès que le gabarit et le logo sont enregistrés.
- **Courrier** : identifiants, adresse postale d’expédition, et pour le recommandé électronique un identifiant d’expéditeur et une clé à usage unique.

Les adresses de rappel à reporter dans la console du prestataire, ainsi que la procédure complète, figurent dans [Canaux de communication](/installer/canaux/).

**Comment on sait que ça a marché :** envoyez un message de test sur chaque canal activé, vers un numéro et une adresse que vous contrôlez, puis vérifiez que l’accusé de réception remonte bien dans l’application.

## Si quelque chose ne va pas

| Message                                                           | Cause                                        | Suite                                                             |
| ----------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `La clé a été refusée.`                                           | Clé invalide ou révoquée chez le fournisseur | Vérifiez-la chez lui ; rien n’a été modifié ici                   |
| `Le prestataire est injoignable.`                                 | Adresse erronée, ou réseau bloqué            | Vérifiez l’adresse et les règles de sortie ; rien n’a été modifié |
| `Le modèle est obligatoire.` ou `L’effort est obligatoire.`       | Un des deux champs est vide                  | Complétez les deux, puis enregistrez                              |
| `Le RCS exige le jeton et le nom d’expéditeur.`                   | Configuration partielle                      | Renseignez les deux champs                                        |
| `L’email exige le domaine, le jeton, l’identifiant et le secret.` | Configuration partielle                      | Renseignez les quatre champs                                      |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. Les implications en matière de protection des données du choix de fournisseur sont détaillées dans [Sécurité, DPO et RGPD](/decider/securite-rgpd/).
