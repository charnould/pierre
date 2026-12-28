---
title: 'Installer et exploiter PIERRE'
description: 'Provisionner le serveur, diffuser l’application, brancher le progiciel de gestion et les canaux, puis exploiter l’instance au quotidien.'
audience: technique
sidebar:
  order: 0
  label: "Vue d'ensemble"
---

Une instance PIERRE tient sur **un seul serveur Linux**, sans carte graphique obligatoire, sans base distribuée et sans orchestrateur. L’installation se fait en une commande, l’exploitation courante tient dans une commande unique sur le serveur, et le paramétrage métier se fait ensuite depuis l’application, sans ouvrir de session distante.

Cette section suppose le feu vert du comité et du délégué à la protection des données ([Décider](/decider/)).

> [!WARNING]
> **Statut pré-production.** PIERRE est en version alpha. L’installation et l’exploitation décrites ici fonctionnent, mais le produit n’est pas prêt pour un déploiement auprès de l’ensemble de vos équipes. Les conditions de sortie d’alpha sont publiées dans [l’état du projet](/comprendre/etat-du-projet/).

## Checklist avant de commencer

Vérifier ces cinq points avant de lancer l’installation vous évitera l’essentiel des blocages.

|  #  | Prérequis                                                          | Vérification                                                                                                                    |
| :-: | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
|  1  | **Serveur Linux avec virtualisation matérielle**                   | Ubuntu ou Debian `x86_64`, 64 Gio de mémoire recommandés, `/dev/kvm` présent (`ls -l /dev/kvm`), aucune carte graphique requise |
|  2  | **Nom de domaine en résolution directe**                           | Un enregistrement `A` pointant vers l’IP publique du serveur (`dig +short ia.bailleur.fr`), sans proxy intermédiaire            |
|  3  | **Ports `80` et `443` ouverts**                                    | Indispensables à la délivrance automatique du certificat HTTPS                                                                  |
|  4  | **Postes utilisateurs vers le port `443`**                         | C’est le seul flux réseau nécessaire depuis les postes                                                                          |
|  5  | **Sous-domaine de messagerie dédié** _(si le courriel est activé)_ | Un sous-domaine distinct, par exemple `courrier.bailleur.fr`, pour ne jamais toucher à votre messagerie d’entreprise            |

Prévoyez par ailleurs le délai de commande du serveur et celui de propagation du nom de domaine, qui s’étalent de quelques heures à quelques jours selon les prestataires, ainsi que la **sauvegarde hors-bande de la clé maître** exigée juste après l’installation.

## Les cinq étapes

1. **[Serveur Linux](/installer/serveur/)** — Installer le proxy, le serveur, les modèles locaux et l’isolation par micro-VM en une seule commande.
2. **[Application de bureau](/installer/desktop/)** — Diffuser le client Windows et macOS sur un groupe pilote ou sur tout le parc ; aucune donnée métier n’est stockée sur les postes.
3. **[Prestataires et fournisseurs](/installer/prestataires/)** — Brancher le modèle de langage, les canaux de contact et le jeton d’alimentation.
4. **[Échanges avec le progiciel de gestion](/installer/erp-otto/)** — Planifier la livraison quotidienne des données et la reprise des réponses.
5. **[Canaux de communication](/installer/canaux/)** — Ouvrir la messagerie enrichie, le courriel transactionnel, le courrier postal et la signature électronique.

> [!TIP]
> **Vous ne souhaitez pas exploiter de serveur Linux ?** L’instance peut être déployée et maintenue clé en main sur un serveur dédié chez l’hébergeur de votre choix. Cette prestation n’a pas de tarif public et se chiffre au cas par cas : écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org). Votre direction informatique n’a alors plus qu’à diffuser l’application et à planifier la livraison des données.

## Exploiter au quotidien

Toutes les opérations courantes passent par une commande unique sur le serveur.

| Commande                            | Effet                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `pierre`                            | Affiche l’état de santé des services et les mises à jour disponibles                          |
| `pierre install --host DOMAINE`     | Installe les services et délivre le certificat HTTPS                                          |
| `pierre update`                     | Met à jour le serveur, la commande et les modèles locaux sans perte de données                |
| `pierre restart`                    | Redémarre les services                                                                        |
| `pierre backup`                     | Crée une copie horodatée et cohérente de la base                                              |
| `pierre restore [FICHIER]`          | Restaure une sauvegarde après vérification d’intégrité, avec retour arrière automatique       |
| `pierre reset`                      | Réinitialise sélectivement certaines tables, ou toute la base, sans toucher aux services      |
| `pierre logs`                       | Affiche les journaux en temps réel                                                            |
| `pierre env`                        | Affiche le domaine, le dimensionnement des micro-VMs et l’identifiant de la clé maître active |
| `pierre rotate-key [--revoke-otto]` | Renouvelle la clé maître en quatre étapes atomiques et révoque les sessions actives           |
| `pierre remove`                     | Désinstalle proprement PIERRE et le proxy, et supprime les données                            |

### Routine recommandée

**Chaque jour, automatisé** : la livraison des données depuis votre progiciel de gestion, et une sauvegarde externalisée.

**Chaque mois, cinq minutes** : lancer `pierre` pour contrôler l’état de santé et la disponibilité d’une mise à jour, et vérifier qu’une sauvegarde récente existe bien.

**Chaque année, ou après incident** : tester une restauration réelle, vérifier la copie hors-bande de la clé maître, et envisager une rotation préventive.

## Comprendre et surveiller

- **[Sauvegardes, mises à jour et reprise d’activité](/installer/sauvegardes-pra/)** — Stratégie du coffre et de la clé, planification, migration de serveur, rotation et dépannage.
- **[Architecture technique](/installer/architecture/)** — Pile logicielle, isolation par micro-VM, cloisonnement des accès, frontière des données personnelles et cryptographie. C’est la page qui donne, pour chaque garantie annoncée au délégué à la protection des données, le fichier qui l’implémente.
- **[Télémétrie](/installer/telemetrie/)** — Ce qui est envoyé à l’éditeur, ce qui ne l’est jamais, et comment s’y opposer.
- **[SQLite et un harnais suffisent](/installer/sqlite-et-harnais/)** — Le retour d’ingénierie qui justifie la sobriété de cette architecture (en anglais).
