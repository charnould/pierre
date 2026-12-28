---
title: 'Souveraineté numérique'
description: 'Les cinq piliers de souveraineté de PIERRE pour un bailleur social : code ouvert, données réversibles Core Data HLM, hébergement maîtrisé, IA jusqu’au 100 % local et cryptographie post-quantique.'
sidebar:
  order: 1
  label: 'Souveraineté numérique'
  badge:
    text: 'Souverain'
    variant: 'info'
---

`Open Code · Auto-hébergeable` · `Réversibilité 100 %` · `IA jusqu’au 100 % local`

Dans le logement social, la question de la souveraineté numérique ne se réduit pas à la seule conformité RGPD. Elle touche à une réalité stratégique bien connue des directions générales, des conseils d’administration et des DSI : **comment intégrer l’intelligence artificielle sans recréer une dépendance éditeur, sans céder ses données métier et sans exposer les informations des locataires à des lois extraterritoriales ?**

PIERRE apporte une réponse d’architecture concrète, fondée sur **cinq piliers d’indépendance** et un **curseur de souveraineté gradué** que chaque organisme place librement selon sa doctrine.

## Les cinq piliers de souveraineté de PIERRE

- **1. Souveraineté logicielle (Open Code)** — Le code source complet (serveur, application Desktop, CLI, ETL OTTO, schéma) est ouvert et auditable sur GitHub. Un bailleur social l’utilise gratuitement, sans licence par utilisateur, sans verrouillage commercial (_vendor lock-in_) et sans dépendre de la survie ou du rachat d’un éditeur.
- **2. Souveraineté des données (Réversibilité totale)** — Toutes vos données vivent dans une unique base SQLite standard sur votre serveur et suivent le standard ouvert [Core Data HLM](/core-data-hlm/). Si vous quittez PIERRE demain, vous repartez avec 100 % de vos données, de vos activités et de vos documents en clair, réutilisables immédiatement dans n’importe quel autre outil.
- **3. Souveraineté de l’hébergement** — Il n’existe aucun cloud central PIERRE et aucune base mutualisée entre bailleurs. Votre instance tourne sur un serveur dédié qui vous appartient : dans votre propre datacenter, chez un hébergeur français (Scaleway, OVHcloud…) ou européen (Hetzner).
- **4. Souveraineté de l’IA et des canaux (BYOK & BYOP)** — Vous choisissez librement votre modèle de langage (cloud européen, cloud international, ou **inférence 100 % locale** sur votre serveur GPU) et vos prestataires de communication (email, RCS/SMS, courrier) sans verrouillage commercial. Trois modèles locaux (CARL, PÉPIN et MORSE) tournent déjà 100 % localement sur CPU.

### 5. Souveraineté cryptographique et protection face au temps long

Une donnée de bailleur social (dossier locatif, patrimoine, contentieux) garde sa sensibilité pendant des décennies. PIERRE protège dès aujourd’hui cette souveraineté dans la durée :

- **Résistance post-quantique en transit** : tous les échanges HTTPS imposent **TLS 1.3** avec échange de clés hybride **`X25519MLKEM768`** (standard NIST FIPS 203), protégeant vos flux contre la menace _« capturer aujourd’hui, déchiffrer demain »_ ;
- **Maîtrise exclusive de la clé maître** : l’unique clé maître de 512 bits (`/etc/pierre.key`) reste exclusivement entre les mains de votre organisme. Même si vous stockez vos sauvegardes SQLite sur un espace externe, personne ne peut lire vos clés prestataires chiffrées (`AES-256-GCM`) sans votre clé maître.

## Placer votre curseur : les quatre paliers de souveraineté

Chaque bailleur social a sa propre sensibilité politique, juridique et budgétaire. PIERRE ne vous enferme pas dans un choix figé : vous pouvez démarrer au palier 1 et monter vers le palier 3 ou 4 en quelques minutes, sans migrer aucune donnée.

| Palier                               | Hébergement                                             | Modèle de langage (LLM)                                                                       | Flux sortants IA                                                         | Exposition Cloud Act / hors UE                               | Usage recommandé                                                                                |
| ------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| **Palier 1 · Maîtrisé & performant** | Serveur UE dédié (Scaleway / OVH / Hetzner)             | Cloud international BYOK (Anthropic / OpenAI) avec exclusion physique PII (`shared/pii.ts`)   | Contexte métier **sans les 8 colonnes PII**                              | Encadrée par DPA / clauses types + pseudonymisation physique | Organismes recherchant le meilleur raisonnement dès le Jour 1 sans GPU                          |
| **Palier 2 · 100 % européen**        | Serveur en France (Scaleway / OVH / datacenter interne) | Cloud européen BYOK (ex. **Mistral AI** ou hébergeur souverain compatible OpenAI)             | Contexte métier **sans les 8 colonnes PII**, en UE uniquement            | **Aucune**                                                   | Organismes exigeant un traitement strictement européen sans gérer de GPU                        |
| **Palier 3 · 100 % local IA**        | Votre datacenter ou serveur dédié en France             | **IA locale sur site** (Ollama, `llama.cpp`, vLLM sur serveur GPU interne)                    | **Zéro flux sortant IA**                                                 | **Aucune** (zéro sous-traitant IA)                           | Organismes à forte exigence de confidentialité (textes libres et pièces jointes 100 % internes) |
| **Palier 4 · Confinement maximal**   | Datacenter interne (pare-feu sortant bloqué)            | **IA locale sur site** + modèles CPU locaux (CARL, PÉPIN, MORSE) + sans canaux cloud externes | **Zéro flux sortant** (télémétrie non bloquante ignorée silencieusement) | **Aucune**                                                   | Environnements ultra-sensibles ou réseaux fortement cloisonnés                                  |

```mermaid
flowchart LR
  P1["Palier 1<br/>Serveur UE + LLM Cloud BYOK<br/>(PII exclues physiquement)"] --> P2["Palier 2<br/>Serveur FR + LLM Européen<br/>(ex. Mistral AI)"]
  P2 --> P3["Palier 3<br/>Serveur FR + IA 100 % locale<br/>(Ollama / llama.cpp / GPU)"]
  P3 --> P4["Palier 4<br/>Datacenter interne confiné<br/>(0 flux sortant)"]
```

> [!TIP]
> **Un changement de palier prend 2 minutes** — Passer d’un fournisseur cloud européen à une IA 100 % locale sur site (ou l’inverse) se fait en un seul écran (`Administration → Prestataires`) : aucune donnée n’est à convertir, aucun collaborateur n’est dérangé, et l’ensemble de l’historique reste intact.

## Indépendance vis-à-vis des éditeurs et des standards

| Question fréquente en Conseil d’Administration                                | Réponse concrète avec PIERRE                                                                                                                                                                                             |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Que se passe-t-il si le projet PIERRE s’arrête ou change de gouvernance ?** | Votre instance continue de fonctionner de manière totalement autonome sur votre serveur : le code est ouvert, aucune licence distante n’est vérifiée au démarrage et aucun serveur central n’est requis pour travailler. |
| **Nos données sont-elles utilisées pour entraîner un modèle tiers ?**         | **Jamais** par PIERRE, jamais par les modèles locaux (CARL, PÉPIN, MORSE, IA locale), et jamais en mode cloud BYOK avec les API professionnelles (Anthropic, OpenAI, Mistral).                                           |
| **Pouvons-nous auditer le code avec notre RSSI ou un cabinet externe ?**      | Oui : l’intégralité du code source (y compris `shared/pii.ts`, `shared/crypto.ts` et les tests automatisés) est librement consultable et reproductible.                                                                  |
| **La réversibilité est-elle garantie si nous changeons d’outil ?**            | Totale : votre ERP produit du [Core Data HLM](/core-data-hlm/) ouvert et votre base locale `datastore.sqlite` est un fichier SQLite standard lisible par n’importe quel outil du marché.                                 |

## Pour approfondir

- Évaluer le coût de chaque palier : [Coûts & budget](/installation/decider/couts/)
- Consulter les preuves juridiques et cryptographiques (AIPD / Art. 28) : [Sécurité, DPO & RGPD](/installation/decider/securite-rgpd/)
- Choisir et brancher votre modèle d’IA (cloud ou local) : [Choisir & brancher son IA](/installation/decider/choisir-ia/)
