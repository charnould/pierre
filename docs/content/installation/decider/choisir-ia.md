---
title: 'Choisir & brancher son IA'
description: 'Choisir le bon modèle de langage pour PIERRE (BYOK cloud européen, cloud international ou IA 100 % locale avec Ollama, llama.cpp ou vLLM) et vérifier les prérequis techniques.'
sidebar:
  order: 4
  label: 'Choisir & brancher son IA'
---

PIERRE fonctionne en **BYOK** (_Bring Your Own Key_) : vous choisissez librement le modèle de langage qui raisonne sur vos dossiers, vous payez directement votre fournisseur (ou 0 € par token en IA locale), et vous pouvez en changer à tout moment dans `Administration → Prestataires`.

Rappel essentiel : quelle que soit l’option choisie ci-dessous, **les 8 colonnes PII sont physiquement exclues** avant tout appel au LLM (`shared/pii.ts`), et **trois modèles IA tournent déjà 100 % localement sur le CPU de votre serveur** ([CARL](/core-models-hlm/carl/), [PÉPIN](/core-models-hlm/pepin/) et [MORSE](/core-models-hlm/morse/)).

## Comparer les trois options en un coup d’œil

| Option                       | Exemples                                                         | Qualité sur dossiers complexes ([OTTO-bench](/core-data-hlm/otto-bench/)) | Flux réseau                         |          Matériel GPU requis           | Budget indicatif (10 000 logts)   |
| ---------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------- | :------------------------------------: | --------------------------------- |
| **Cloud européen**           | Mistral AI (Mistral 5 / Large) ou hébergeur UE compatible OpenAI | Excellente (jusqu’à 49/50, 5/5 en abstention sur Mistral 5)               | UE uniquement, **sans PII**         |                 Aucun                  | ~8 € à 50 € / mois                |
| **Cloud international**      | Anthropic (Claude Sonnet / Opus), OpenAI (GPT)                   | Excellente (49/50, 5/5 en abstention)                                     | Hors UE (DPA API pro), **sans PII** |                 Aucun                  | ~120 € à 240 € / mois             |
| **IA 100 % locale sur site** | Ollama, `llama.cpp`, vLLM, SGLang sur serveur GPU interne        | Bonne à très bonne selon la taille du modèle (≥ 32 B)                     | **Zéro flux sortant**               | **Oui** (serveur GPU interne ou dédié) | 0 € / token (+ coût matériel GPU) |

## Prérequis techniques obligatoires pour un modèle PIERRE

Les agents PIERRE ne font pas que discuter : ils appellent des outils structurés dans la micro-VM (`sqlite3`, `bash`, `timeline`, `document-extract`, `carl`). Pour obtenir des réponses fiables et rapides :

1. **Support fiable des appels d’outils (_tool calling_)** : indispensable pour que l’agent interroge correctement SQLite et `/timeline` sans tourner en boucle.
2. **Fenêtre de contexte d’au moins `32 768` tokens** : nécessaire pour absorber le schéma de la base, une chronologie locataire complète (`timeline`) et d’éventuelles pièces jointes.
3. **Niveau de raisonnement adapté** : en mode cloud comme en local, les modèles les plus fiables sont ceux qui savent **s’abstenir** lorsqu’une donnée n’existe pas (critère mesuré par les questions `Q46–Q50` d’[OTTO-bench](/core-data-hlm/otto-bench/)).

> [!TIP]
> **Évaluer objectivement un modèle avant de le déployer** — Avant de valider un modèle local ou cloud auprès de votre direction, testez-le en quelques minutes sur les 50 questions métier HLM d’[OTTO-bench](/core-data-hlm/otto-bench/) avec `otto bench --model <id>`. Vous connaîtrez immédiatement son score réel, son taux d’abstention anti-hallucination, sa vitesse et son coût moyen.

## Brancher votre modèle dans PIERRE

Tout le paramétrage se fait depuis l’application Desktop dans `Administration → Prestataires → Langage` (aucun fichier serveur à éditer). Avant d’enregistrer, PIERRE sonde automatiquement l’API (`/models`) : une adresse injoignable ou une clé refusée n’écrase jamais la configuration qui fonctionne.

### Anthropic / OpenAI (Cloud)

1. Créez une clé API professionnelle sur la console [Anthropic](https://console.anthropic.com/) ou [OpenAI](https://platform.openai.com/) (API développeur/entreprise, distincte d’un abonnement grand public).
2. Dans `Administration → Prestataires → Langage`, sélectionnez **`Anthropic`** ou **`OpenAI`**.
3. Laissez l’URL par défaut (`https://api.anthropic.com` ou `https://api.openai.com/v1`), saisissez le nom du modèle (ex. `claude-sonnet-5-6`), le niveau d’effort (`medium` recommandé) et votre clé API, puis enregistrez.

### Mistral / Cloud européen (OpenAI-compatible)

1. Récupérez une clé API sur [La Plateforme Mistral](https://console.mistral.ai/) (ou auprès de votre hébergeur souverain exposant `/v1/chat/completions`).
2. Dans `Administration → Prestataires → Langage`, sélectionnez **`OpenAI-compatible`**.
3. Renseignez l’URL HTTPS de l’API (ex. `https://api.mistral.ai/v1`), le nom exact du modèle (ex. `mistral-5-flash` ou `mistral-large-latest`), le niveau d’effort et votre clé API, puis enregistrez.

### IA 100 % locale (Ollama, llama.cpp, serveur GPU)

Sélectionnez le type **`OpenAI-compatible`** dans `Administration → Prestataires → Langage`, laissez la clé API vide si votre serveur local n’exige pas d’authentification, et renseignez l’adresse locale ou LAN :

| Moteur local                        | Adresse à saisir dans PIERRE              | Remarque d’exploitation                                                                                                                               |
| ----------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ollama** (sur le serveur PIERRE)  | `http://127.0.0.1:11434/v1`               | Ollama reste lié sur `127.0.0.1` uniquement (aucun port exposé) ; PIERRE route automatiquement la micro-VM via `host.docker.internal` (`100.96.0.1`). |
| **`llama.cpp`** (`llama-server`)    | `http://127.0.0.1:8080/v1`                | Lancer avec `--host 127.0.0.1 --port 8080 --jinja -c 32768 -m <modele.gguf>`.                                                                         |
| **Serveur GPU interne (LAN privé)** | `http://10.x.x.x:8080/v1` (ou `https://`) | Compatible vLLM, SGLang, Ollama ou `llama-server` sur votre réseau privé RFC 1918 (`10.x`, `172.16–31.x`, `192.168.x`).                               |

**Modèles open-weight recommandés pour démarrer en local** : privilégiez des modèles d’au moins **24 à 32 milliards de paramètres** dotés d’un tool calling solide (ex. Qwen 3 / Qwen 2.5 ≥ 32 B, Mistral Small 24 B, GPT-OSS 20 B / 120 B) avec une fenêtre configurée à `32 768` tokens minimum.

## Ordres de grandeur matériel pour l’IA 100 % locale

Pour un bailleur qui souhaite héberger son LLM sur site plutôt que d’utiliser une API cloud :

| Profil d’usage                                                 | Taille de modèle visée        | VRAM GPU recommandée                                              | Cas d’usage adapté                                                 |
| -------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Pilote / petit bailleur** (quelques utilisateurs simultanés) | 24 B – 32 B quantifié (Q4/Q8) | **24 à 48 Gio VRAM** (1× RTX 4090 / A100 40 Go / L40S)            | Chatbot interne, synthèses et réponses sur dossiers courants       |
| **Production multi-équipes** (concurrence régulière)           | 32 B – 70 B+ ou MoE 120 B     | **80 à 160 Gio VRAM** (1 à 2× A100/H100 80 Go ou équivalent vLLM) | Confort de latence proche du cloud sur tout le parc collaborateurs |

> [!NOTE]
> **Bascule sans coupure pour les collaborateurs** — Lorsque vous changez de modèle dans `Administration → Prestataires`, toute réponse déjà en cours se termine proprement avec l’ancien réglage ; les micro-VMs sont ensuite recyclées automatiquement afin que la question suivante utilise immédiatement le nouveau modèle sans perdre l’historique de conversation.
