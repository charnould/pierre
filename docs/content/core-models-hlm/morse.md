---
title: 'MORSE'
description: 'Modèle de transcription vocale 100 % local embarqué dans le serveur PIERRE (GGUF sur CPU via libtranscribe) : zéro GPU, zéro flux audio sortant et installation automatique.'
audience: technique
sidebar:
  order: 3
  label: 'MORSE'
  badge:
    text: 'Local CPU'
    variant: 'info'
---

`morse-1.0.0` · `GGUF · CPU · 100 % local` · `0 € · Zéro audio sortant`

En complément de [CARL](/core-models-hlm/carl/) et de [PÉPIN](/core-models-hlm/pepin/), chaque serveur PIERRE embarque nativement **MORSE**, le modèle de **transcription vocale locale** permettant aux collaborateurs (chargés de clientèle, de recouvrement, gardiens, référents sociaux) — ainsi qu’aux locataires sur les formulaires `/repondre` — de dicter un message, une note de suivi ou un compte-rendu d’appel directement dans PIERRE.

MORSE est un hommage à [Samuel Morse](https://fr.wikipedia.org/wiki/Samuel_Morse), qui a posé le premier pont universel entre un signal sonore et le texte écrit.

> [!NOTE]
> **Distinction avec CARL et PÉPIN** — [CARL](/core-models-hlm/carl/) et [PÉPIN](/core-models-hlm/pepin/) sont des modèles spécialisés conçus pour les besoins métier du mouvement HLM. **MORSE** conditionne et exécute localement un modèle de transcription open-weight au format GGUF via `libtranscribe` : il partage exactement la même philosophie de sobriété (CPU sans GPU, 0 € par appel, souveraineté totale).

## Pourquoi c’est essentiel pour un bailleur social

Dans le logement social, un compte-rendu d’appel téléphonique ou de visite à domicile contient presque toujours des informations hautement personnelles (situation familiale, santé, difficultés financières, coordonnées).

Avec la plupart des outils du marché, la transcription vocale envoie l’enregistrement audio vers une API cloud externe. **Dans PIERRE, l’audio ne quitte jamais le serveur de votre organisme** :

- **Zéro flux audio sortant** : l’enregistrement est transcrit en mémoire sur votre serveur Linux, puis supprimé — aucun fichier audio n’est transmis à un sous-traitant tiers ni conservé en base.
- **Zéro GPU et zéro coût marginal** : le moteur natif `libtranscribe` (ggml) fonctionne directement sur le processeur (CPU) du serveur PIERRE standard (64 Gio RAM).
- **Installation et mises à jour transparentes** : `pierre install` et `pierre update` téléchargent automatiquement le fichier `model.gguf` (avec vérification d’empreinte SHA-256) dans `/var/lib/pierre/models/morse/`.

## Fonctionnement et fiche technique

```mermaid
flowchart LR
  Mic["Microphone poste collaborateur<br/>(Application Desktop)"] -->|"HTTPS TLS 1.3 Post-Quantique"| Server["Serveur PIERRE<br/>POST /morse"]
  Server --> Engine["libtranscribe (ggml)<br/>+ /var/lib/pierre/models/morse/model.gguf<br/>(CPU local uniquement)"]
  Engine -->|"Texte transcrit uniquement"| Mic
```

| Caractéristique           | Détail                                                                                                                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Version**               | `morse-1.0.0`                                                                                                                                                                                   |
| **Modèle amont**          | [Moondream Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) (post-entraînement de [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), CC-BY-4.0) |
| **Format du modèle**      | Fichier unique `model.gguf` (Q8_0, ~740 Mo) stocké dans `/var/lib/pierre/models/morse/`                                                                                                         |
| **Moteur d’inférence**    | `libtranscribe` ([`transcribe.cpp`](https://github.com/handy-computer/transcribe.cpp) — `libtranscribe.so` sur Linux x64 CPU, `libtranscribe.dylib` sur macOS arm64)                            |
| **Vérification de santé** | Contrôlée automatiquement par la commande `pierre` sur la sonde interne `GET /morse`                                                                                                            |
| **Conservation audio**    | Aucune persistance de l’audio ; seul le texte validé par l’utilisateur est enregistré                                                                                                           |
| **Impact RGPD**           | Aucun sous-traitant Art. 28 requis pour MORSE ([Sécurité, DPO & RGPD](/decider/securite-rgpd/))                                                                                                 |

## Attribution du modèle de base

MORSE s’appuie sur les poids GGUF Q8_0 de [Moondream Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) ([`handy-computer/parakeet-ultra-gguf`](https://huggingface.co/handy-computer/parakeet-ultra-gguf)), dérivé de [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) (licence CC-BY-4.0), exécuté par [`transcribe.cpp`](https://github.com/handy-computer/transcribe.cpp).
