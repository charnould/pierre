---
title: 'Feuille de route d’installation'
description: 'Checklist pré-vol DSI en 5 points et ordre optimal pour installer le serveur PIERRE, diffuser Desktop, automatiser l’ERP via OTTO et ouvrir les canaux.'
sidebar:
  order: 2
  label: 'Feuille de route'
  group:
    label: 'Installer & brancher'
    icon: 'ph:rocket-launch'
---

Une fois le feu vert comité / DPO obtenu ([Décider & valider](/installation/decider/)), l’installation technique par la DSI suit **quatre étapes indépendantes**, réalisables progressivement sans bloquer vos équipes.

## Checklist pré-vol DSI (avant de lancer le chrono)

Vérifiez ces 5 points avant de démarrer l’installation — vous éviterez 95 % des blocages courants :

|  #  | Prérequis                                       | Vérification rapide                                                                                                   |
| :-: | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
|  1  | **Serveur Linux KVM**                           | Ubuntu ou Debian `x86_64`, 64 Gio RAM recommandés, `/dev/kvm` présent (`ls -l /dev/kvm`), aucun GPU requis            |
|  2  | **DNS direct sans proxy**                       | Enregistrement `A` pointant vers l’IP publique du serveur (`dig +short ia.bailleur.fr`), pas de proxy Cloudflare      |
|  3  | **Ports `80` et `443` ouverts**                 | Indispensables pour le certificat HTTPS Let’s Encrypt automatique via Caddy                                           |
|  4  | **Postes utilisateurs → `443`**                 | Les postes Windows/macOS peuvent joindre `https://ia.bailleur.fr` sur le port `443` (seul flux réseau nécessaire)     |
|  5  | **Sous-domaine mail dédié** _(si email activé)_ | Choisir un sous-domaine distinct (ex. `courrier.bailleur.fr`) pour ne jamais toucher à votre messagerie Exchange/M365 |

## Les quatre étapes d’installation

- **[1. Serveur Linux en 15 min](/installation/deployer/serveur/)** — Installer Caddy (TLS 1.3 post-quantique), le serveur PIERRE, CARL, PÉPIN, MORSE et `smolVM` en une seule commande.
- **[2. Application Desktop](/installation/deployer/desktop/)** — Installer le client Windows/macOS sur un groupe pilote ou sur tout le parc via Intune, Jamf ou SCCM — zéro donnée métier sur le poste.
- **[3. Alimentation ERP (otto push)](/installation/deployer/erp-otto/)** — Créer un jeton d’ingestion révocable et planifier l’envoi quotidien sécurisé de vos exports Core Data HLM et documents Word/Excel.
- **[4. Canaux locataires (optionnel)](/installation/deployer/canaux/)** — Ouvrir RCS/SMS et email transactionnel (CM.com), courrier postal, LRAR, LRE/ERE et signature électronique (La Poste / Maileva).

> [!TIP]
> **Vous ne souhaitez pas gérer de serveur Linux ?** — Passez directement par l’[offre d’hébergement managé](/installation/deployer/serveur/) : l’instance est déployée et maintenue clé en main sur un serveur dédié chez l’hébergeur de votre choix, et votre DSI n’a plus qu’à diffuser Desktop et planifier `otto push`.
