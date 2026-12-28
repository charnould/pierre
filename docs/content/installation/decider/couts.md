---
title: 'Coûts & budget'
description: "Budget complet d'une instance PIERRE en auto-hébergement : 0 € de licence bailleur, serveur dédié, IA (BYOK cloud ou locale), canaux BYOP (CM.com, MailPace, Maileva…) et budget par logement."
sidebar:
  order: 2
  label: 'Coûts & budget'
---

> [!TIP]
> **À retenir en 10 secondes**
>
> - **0 € de licence logicielle** pour un bailleur social utilisant PIERRE pour son activité ([licence](https://github.com/charnould/pierre/blob/master/LICENSE.md)).
> - **0,18 € à 0,46 € par logement et par an** tout compris (serveur + IA + RCS/SMS + email) pour un parc de 10 000 logements — à comparer aux ~51 € par lot et par an consacrés en moyenne aux applications métier du secteur ([voir l’étude chiffrée](/articles/2026-08-19-300m-for-it/)).
> - Vous payez directement vos fournisseurs, sans marge intermédiaire ni engagement caché.

Cette page détaille le budget d’une instance en **auto-hébergement** (serveur dédié, modèle de langage choisi et canaux optionnels). Les canaux fonctionnent en **BYOP** (_Bring Your Own Provider_) et se contractualisent directement auprès du prestataire choisi par votre organisme — les lignes CM.com et Maileva ci-dessous sont données à titre de référence (d’autres prestataires, tels que MailPace pour l’email transactionnel, se branchent sur le même contrat).

## Grille des postes (fixes, variables et ouverture)

| Poste                                    | Nature          | Facturé par                 | Montant                               | Temps DSI            |
| ---------------------------------------- | --------------- | --------------------------- | ------------------------------------- | -------------------- |
| **Serveur dédié (64 Gio RAM, sans GPU)** | Fixe mensuel    | Hébergeur                   | ~45 € / mois                          | ~15 min              |
| **Modèle de langage (LLM)**              | Variable ou GPU | Fournisseur IA (ou interne) | Voir comparatif ci-dessous            | ~10 min              |
| **Ouverture RCS**                        | Frais unique    | CM.com                      | 499 € une fois (tarif public : 599 €) | ~2 h                 |
| **RCS — message _basic_**                | Variable        | CM.com                      | 0,045 € / message                     | —                    |
| **RCS — message _single_**               | Variable        | CM.com                      | 0,055 € / message                     | —                    |
| **RCS — _conversation_ (24 h)**          | Variable        | CM.com                      | 0,11 € / fenêtre 24 h                 | —                    |
| **SMS de secours envoyé**                | Variable        | CM.com                      | 0,06 € / SMS                          | Inclus dans le RCS   |
| **Email — forfait 100 000 / mois**       | Fixe mensuel    | CM.com                      | 52,50 € / mois                        | ~1 h (DNS + webhook) |
| **Email — forfait 250 000 / mois**       | Fixe mensuel    | CM.com                      | 126 € / mois                          | —                    |
| **Email — forfait 500 000 / mois**       | Fixe mensuel    | CM.com                      | 251 € / mois                          | —                    |
| **Courrier, LRAR, LRE, ERE, signature**  | Variable        | La Poste / Maileva          | Sur devis selon volume                | ~30 min              |

Le serveur de référence est celui de l’[auto-hébergement](/installation/deployer/serveur/) : équivalent [Hetzner EX44](https://www.hetzner.com/dedicated-rootserver/ex44), 64 Gio de RAM, sans GPU, une instance par machine.

<details>
<summary>Comprendre les trois unités de facturation RCS (CM.com)</summary>

Les trois unités sont définies par [CM.com](https://developers.cm.com/messaging/docs/rcs) :

- **Basic (`0,045 €`)** — texte seul de 160 caractères au plus, sans image ni bouton, lorsque le locataire ne répond pas sous 24 heures.
- **Single (`0,055 €`)** — message plus long, avec image ou boutons d’action (cas d’une relance PIERRE), lorsque le locataire ne répond pas sous 24 heures.
- **Conversation (`0,11 €`)** — dès que le locataire répond dans les 24 heures, l’ensemble de l’échange sur cette fenêtre coûte `0,11 €`, à la place du _basic_ ou du _single_ (soit `+0,055 €` par rapport à un _single_).

Un RCS non délivré bascule automatiquement en SMS (`0,06 €` par SMS envoyé). SMS et email n’ont pas de frais d’ouverture. Le paramétrage est détaillé dans [Canaux de communication](/installation/deployer/canaux/).

</details>

## Modèle de langage : comparer Cloud BYOK et IA 100 % locale

### Cloud BYOK (paiement à l'usage)

PIERRE supporte nativement **Anthropic**, **OpenAI** et tout fournisseur **OpenAI-compatible**
(dont **Mistral AI**). Vous ne payez que les tokens réellement consommés, au tarif public
officiel du fournisseur :

- [Tarifs Claude (Anthropic)](https://platform.claude.com/docs/en/about-claude/pricing)
- [Tarifs OpenAI](https://developers.openai.com/api/docs/pricing)
- [Tarifs Mistral](https://docs.mistral.ai/inference/pricing)

**Avantages clés** : aucun investissement GPU initial, mise en route en 5 minutes, accès
immédiat aux meilleurs modèles de raisonnement (voir [Choisir & brancher son
IA](/installation/decider/choisir-ia/)).

### IA 100 % locale sur site (Ollama / llama.cpp / vLLM)

En mode local, le coût marginal par question est **nul** (0 € par token) et **aucune donnée ne
quitte votre réseau** (voir [Souveraineté numérique](/installation/decider/souverainete/) et
[Sécurité, DPO & RGPD](/installation/decider/securite-rgpd/)).

En contrepartie, votre organisme porte le coût d’un **serveur GPU** dimensionné pour le modèle
choisi (location dédiée ou matériel amorti dans votre datacenter, typiquement de l’ordre de
quelques centaines d’euros par mois selon la taille du modèle et la concurrence souhaitée). Ce
choix devient particulièrement pertinent dès qu’un organisme souhaite une souveraineté réseau
totale ou mutualise le serveur GPU pour plusieurs usages internes.

## Scénarios chiffrés : combien cela coûte-t-il par logement et par an ?

Hypothèses mensuelles représentatives pour un **parc de 10 000 logements** (grilles lues en octobre 2026, `1 $ = 0,92 €`, hors courrier postal et hors frais unique d’ouverture RCS de `499 €` la première année) :

- **1 000 générations IA par mois** (40 000 tokens d’entrée et 5 000 tokens de sortie chacune) ;
- **800 relances RCS _single_**, dont 15 % basculent en SMS de secours (compatibilité RCS > 85 %) ;
- **forfait email 100 000 / mois** (largement suffisant pour les relances et échanges courants).

| Poste mensuel (parc de 10 000 logements)           | Montant mensuel |
| -------------------------------------------------- | --------------: |
| Serveur dédié (64 Gio RAM, sans GPU)               |         45,00 € |
| 680 messages _single_ × 0,055 € + 120 SMS × 0,06 € |         44,60 € |
| Email, forfait 100 000 / mois                      |         52,50 € |
| **Sous-total socle (hors LLM)**                    |    **142,10 €** |
| + Modèle — Mistral Small 4 (`0,15 $` / `0,60 $`)   |         +8,00 € |
| + Modèle — Claude Sonnet 5.5 (`2 $` / `10 $`)      |       +120,00 € |
| + Modèle — Claude Opus 5.5 (`4 $` / `20 $`)        |       +240,00 € |

### Total selon le modèle retenu (parc de 10 000 logements)

| Modèle retenu         | Total mensuel | Total annuel | Coût par logement et par an |
| --------------------- | ------------: | -----------: | --------------------------: |
| **Mistral Small 4**   |        ~150 € |     ~1 800 € |                  **0,18 €** |
| **Claude Sonnet 5.5** |        ~260 € |     ~3 120 € |                  **0,31 €** |
| **Claude Opus 5.5**   |        ~380 € |     ~4 560 € |                  **0,46 €** |

> [!NOTE]
> **Détail du calcul et repère pour d’autres tailles de parc**
>
> Exemple pour Claude Sonnet 5.5 : `(40 000 × 2 $ + 5 000 × 10 $) / 1 000 000 = 0,13 $` par génération, soit `130 $ × 0,92 ≈ 120 €` pour 1 000 générations.
>
> Les postes fixes (serveur + forfait email = `97,50 €/mois`) ne changent quasiment pas entre un organisme de **3 000 logements** et un organisme de **25 000 logements** ; seule la part variable (tokens IA + RCS/SMS) évolue proportionnellement au volume de dossiers traités.
