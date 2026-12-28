---
title: 'Serveur Linux (15 min)'
description: 'Choisir entre hébergement managé et auto-hébergement Linux KVM, vérifier les prérequis et installer PIERRE en 15 minutes via la CLI pierre.'
sidebar:
  order: 1
  label: 'Serveur Linux (15 min)'
---

PIERRE fonctionne sur **un seul serveur Linux**, sans GPU et sans cluster à administrer. Vous choisissez librement entre **auto-héberger l’instance** (installation guidée en 15 minutes ci-dessous) ou **déléguer l’infrastructure en hébergement managé**.

## Modes d’hébergement

### Auto-hébergement (15 min)

Vous déployez PIERRE sur votre propre serveur Linux dédié (Ubuntu ou Debian `x86_64` disposant de
`/dev/kvm`), chez l’hébergeur français/européen de votre choix ou dans votre datacenter :

- Maîtrise complète de la localisation des données, du réseau et des sauvegardes.
- Une seule commande (`pierre install`) installe et configure automatiquement Caddy (HTTPS TLS
  1.3 post-quantique), le serveur PIERRE, les modèles locaux CPU (**CARL**, **PÉPIN** et
  **MORSE**) ainsi que le runtime micro-VM (`smolVM`).

### Hébergement managé

Si votre organisme ne souhaite pas administrer de serveur Linux, le projet PIERRE propose une
**offre d’hébergement managé** :

- Déploiement et paramétrage clé en main sur serveur dédié exclusif à votre organisme ;
- Mises à jour automatiques et suivi d’exploitation inclus ;
- Hébergement en France (Scaleway) ou en Allemagne (Hetzner), ou chez l’hébergeur de votre
  choix ;
- Aucune compétence système requise côté bailleur.

Pour en savoir plus, écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## Prérequis (auto-hébergement)

| Prérequis                | Ce qu’il faut                                                                                                                                                                      | Pourquoi                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Serveur Linux**        | Ubuntu ou Debian, `x86_64`, avec **`/dev/kvm`** (64 Gio RAM recommandés, type [Hetzner EX44](https://www.hetzner.com/dedicated-rootserver/ex44) ou équivalent OVHcloud / Scaleway) | `/dev/kvm` assure l’isolation matérielle de chaque conversation en micro-VM ; **aucun GPU n’est requis** (sauf si vous hébergez aussi un LLM local sur cette même machine). |
| **Ports réseau**         | Ports TCP **`80`** (HTTP) et **`443`** (HTTPS) ouverts                                                                                                                             | Indispensables pour délivrer et renouveler automatiquement le certificat HTTPS Let’s Encrypt via Caddy.                                                                     |
| **Nom de domaine (DNS)** | Enregistrement **`A`** pointant directement vers l’IP publique du serveur, **sans proxy**                                                                                          | Un proxy frontal (type nuage orange Cloudflare) bloque la terminaison TLS directe par Caddy.                                                                                |
| **Accès SSH**            | Connexion `root` (clé SSH ou mot de passe)                                                                                                                                         | Nécessaire pour installer les services systemd et générer `/etc/pierre.key`.                                                                                                |

> [!TIP]
> **Contrôle express avant de lancer l’installation**
>
> Connecté en SSH sur la machine, vérifiez en une fois l’architecture, la virtualisation KVM et votre DNS :
>
> ```bash title="Serveur (root)"
> uname -m && ls -l /dev/kvm
> dig +short ia.bailleur.fr
> ```
>
> Vous devez obtenir `x86_64`, la présence de `/dev/kvm` et l’adresse IP publique exacte du serveur. Si `/dev/kvm` est absent, il s’agit généralement d’une VM cloud sans virtualisation imbriquée : privilégiez un serveur dédié physique (_bare metal_). Une seule instance de PIERRE se déploie par serveur.

## Installer PIERRE en 4 étapes

![Sortie de la commande pierre sur le serveur](/images/cli.png 'Tableau de bord de la CLI pierre affichant l’état de l’instance et des modèles CPU locaux.')

### 1. Choisir le domaine et créer l’enregistrement DNS

Choisissez un sous-domaine dédié (ex. `ia.bailleur.fr` ou `pierre.bailleur.fr`). Il sert à la
fois aux collaborateurs dans l’application Desktop et aux éventuels agents conversationnels
publics. Chez votre registrar, créez un enregistrement `A` pointant directement vers l’IP du
serveur, sans redirection et sans proxy.

### 2. Installer la CLI pierre

Connecté en `root` sur le serveur, installez l’outil d’administration `pierre` :

```bash title="Serveur (root)"
curl -fsSL https://github.com/charnould/pierre/releases/download/channels/cli-install.sh | sh
```

Si votre hébergeur utilise un port SSH différent de `22`, utilisez `ssh -p <PORT>` et `scp -P <PORT>`.

### 3. Lancer l’installation complète

Remplacez `ia.bailleur.fr` par votre domaine :

```bash title="Serveur (root)"
pierre install --host ia.bailleur.fr
```

La CLI installe automatiquement les paquets système, `smolVM`, Caddy (TLS 1.3 hybride
post-quantique), le serveur PIERRE, la clé maître `/etc/pierre.key` et les modèles CPU locaux
(**CARL**, **PÉPIN** et **MORSE**).

À la fin, la console affiche le **mot de passe administrateur initial** du compte
`admin@pierre-ia.org` : enregistrez-le immédiatement dans votre gestionnaire de mots de passe.

### 4. Vérifier que tous les voyants sont au vert

```bash title="Serveur (root)"
pierre
```

Le domaine HTTPS, le serveur, `carl` et `morse` doivent tous apparaître au vert.

## Étapes suivantes

1. **Sauvegarder immédiatement `/etc/pierre.key`** dans le coffre-fort de votre DSI (voir [Sauvegardes, mises à jour & PRA](/installation/exploiter/maintenance-pra/)).
2. **Installer l’[application Desktop](/installation/deployer/desktop/)** sur votre poste et ouvrir la première session avec `admin@pierre-ia.org`.
3. **Brancher votre modèle d’IA** dans `Administration → Prestataires` ([Choisir & brancher son IA](/installation/decider/choisir-ia/)).
4. **Automatiser l’envoi quotidien de vos données ERP** via [Alimentation ERP (`otto push`)](/installation/deployer/erp-otto/).
