---
title: 'Administration · Prestataires'
description: "Configurer l'organisme, le modèle de langage (BYOK) et les prestataires de canaux (BYOP : RCS/SMS, email, courrier) dans PIERRE."
sidebar:
  order: 22
  label: 'Admin · Prestataires'
---

L’écran `Prestataires` règle le nom de l’organisme, les jetons OTTO, le modèle de langage qui répond et les canaux RCS et email. Une valeur enregistrée affiche une coche ; un secret enregistré affiche un masque, jamais la clé en clair.

> [!NOTE]
> **Clé maître et dimensionnement serveur** — Le domaine public et les capacités des micro-VMs résident dans `/etc/pierre.env` (zéro secret). La clé maître 512 bits `/etc/pierre.key` chiffre les prestataires en `AES-256-GCM` ([Serveur Linux](/installation/deployer/serveur/)). Les jetons OTTO se créent et se révoquent dans la carte `OTTO` de cet écran.

## Qui peut y accéder

Uniquement les **administrateurs**, depuis `Administration → Prestataires`. L’écran se compose de quatre cartes (`Organisme`, `Langage`, `RCS`, `Email`) et d’un bouton unique `Enregistrer` en bas à gauche. Laisser un champ secret vide conserve la valeur déjà enregistrée.

## Organisme

- **Nom** : affiché sur la porte `Discuter avec {nom}`, dans les e-mails et sous l’icône PWA installée sur mobile.

## OTTO

La carte `OTTO` ouvre l’accès machine à `/otto` pour `otto push`, `otto pull`, `otto ack` et l’API HTTP. Copiez le point d’accès `https://<hôte>/otto`, puis créez un jeton nommé avec la portée adaptée (`push`, `pull` ou `all`). Le secret complet n’apparaît qu’une seule fois : enregistrez-le dans un fichier restreint (`OTTO_TOKEN_FILE`) avant de quitter la page. Seule l’empreinte SHA-512 reste côté serveur. La table liste les jetons actifs ; la corbeille les révoque immédiatement. Un jeton n’autorise jamais l’administration. Le détail des échanges ERP est décrit dans [Échanges ERP & API ouverte](/installation/deployer/erp-otto/).

## Langage (BYOK — cloud ou local)

- **Type** : `Anthropic` (`https://api.anthropic.com`), `OpenAI` (`https://api.openai.com/v1`) ou `OpenAI-compatible` (Mistral, Ollama, `llama.cpp`, vLLM, serveur GPU interne…).
- **Adresse de l’API** : `https://` pour tout fournisseur externe ; `http://` autorisé uniquement en local (`127.0.0.1`, `localhost`, `[::1]`) ou sur réseau privé interne RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
- **Modèle et effort** : texte libre (par défaut `claude-sonnet-5-6` et `medium` ; autres exemples : `gpt-6.3-astra`, `mistral-5-flash`, `qwen3:32b`).
- **Clé API** : obligatoire pour `Anthropic` et `OpenAI`, **facultative** pour un serveur `OpenAI-compatible` local sans authentification. PIERRE sonde `/models` avant d’enregistrer ; une adresse injoignable ou une clé refusée ne remplace jamais la configuration précédente.

Un tour déjà en cours se termine avec l’ancienne configuration ; les sessions ouvertes sont ensuite recyclées et le tour suivant utilise immédiatement le nouveau modèle tout en conservant l’historique visible.

### Brancher un LLM local (Ollama, `llama.cpp` ou serveur GPU interne)

Sélectionnez le type **`OpenAI-compatible`**, laissez la clé API vide si votre serveur local n’exige pas d’authentification, puis renseignez l’adresse et le nom exact du modèle :

| Moteur local                                     | Adresse de l’API à saisir                 | Remarque                                                                                                               |
| ------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Ollama** (même machine)                        | `http://127.0.0.1:11434/v1`               | Ollama reste lié sur `127.0.0.1` ; PIERRE route automatiquement la micro-VM via `host.docker.internal` (`100.96.0.1`). |
| **`llama.cpp`** (`llama serve` / `llama-server`) | `http://127.0.0.1:8080/v1`                | Démarrer `llama serve --host 127.0.0.1 --port 8080 --jinja -c 32768 -m <modele.gguf>`.                                 |
| **Serveur GPU interne (LAN)**                    | `http://10.x.x.x:8080/v1` (ou `https://`) | Compatible vLLM, SGLang, Ollama ou `llama-server` sur un serveur GPU dédié du SI.                                      |

> [!NOTE]
> **Prérequis modèle pour les agents PIERRE** — Les agents PIERRE exécutent des outils locaux (`sqlite3`, `bash`, `document-extract`, `carl`, `timeline`, `activite`). Retenez un modèle local doté d’un **tool calling fiable** et d’une **fenêtre de contexte d’au moins 32 768 tokens** (ex. Qwen 3 / Qwen 2.5 ≥ 32 B, Mistral Small 24 B, GPT-OSS 20 B/120 B). Les implications RGPD sont détaillées dans le [guide Sécurité, DPO & RGPD](/installation/decider/securite-rgpd/).

## Canaux (BYOP — Bring Your Own Provider)

Chaque famille (**RCS/SMS**, **Email**, **Courrier**) propose un sélecteur de prestataire suivi de ses champs propres. Copiez les adresses `Webhook RCS` (`/webhooks/rcs`) et `Webhook email` (`/webhooks/email`) dans la console du prestataire choisi (procédure détaillée dans [Canaux de communication](/installation/deployer/canaux/)).

- **RCS/SMS** (`CM.com`) : nom d’expéditeur, Product Token, URL de webhook et secret partagé (`Nouveau secret` permet de le régénérer).
- **Email** (`CM.com` ou `MailPace`) : domaine d’envoi, identifiants et secret/clé de signature du prestataire choisi, logo PNG transparent et gabarit HTML (conserver impérativement `{{ logo_inline_cid }}` et `{{ message }}`). Le bouton `Email de test` s’active dès que le gabarit et le logo sont enregistrés.
- **Courrier** (`Maileva`) : identifiants API, adresse postale expéditeur, et pour l’électronique `Sender ID` + clé OTP Base32 permanente.

## Si quelque chose ne va pas

| Message                                                           | Suite                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------ |
| `La clé a été refusée.`                                           | Vérifiez la clé auprès du fournisseur. Rien n’a été modifié. |
| `Le prestataire est injoignable.`                                 | Vérifiez l’adresse API. Rien n’a été modifié.                |
| `Le modèle est obligatoire.` / `L’effort est obligatoire.`        | Complétez les deux champs puis enregistrez.                  |
| `Le RCS exige le jeton et le nom d’expéditeur.`                   | Renseignez les deux champs puis enregistrez.                 |
| `L’email exige le domaine, le jeton, l’identifiant et le secret.` | Renseignez les quatre champs puis enregistrez.               |
