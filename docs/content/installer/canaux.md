---
title: 'Canaux de communication'
description: 'Choisir, ouvrir et paramétrer les canaux natifs de PIERRE en mode BYOP (Bring Your Own Provider) : RCS/SMS, email transactionnel (CM.com, MailPace…), courrier postal, LRAR, LRE/ERE (Maileva…) et signature électronique.'
audience: technique
sidebar:
  order: 5
  label: 'Canaux de communication'
---

PIERRE fonctionne en **BYOP** (_Bring Your Own Provider_) pour ses canaux de communication, comme en **BYOK** pour son modèle de langage : l’application parle à un contrat de canal universel, et chaque organisme choisit le prestataire qui lui convient pour chaque famille (**RCS/SMS**, **Email**, **Courrier**). Tous les canaux sont **optionnels** : vous n’ouvrez que ceux dont votre organisme a besoin, et vous contractualisez directement avec chaque prestataire (voir [Coûts & budget](/decider/couts/)).

## Quel canal pour quel usage HLM ?

| Canal                      | Prestataires disponibles  | Valeur juridique                                       |       Le locataire peut répondre ?       | Prérequis DSI principal                                 |
| -------------------------- | ------------------------- | ------------------------------------------------------ | :--------------------------------------: | ------------------------------------------------------- |
| **RCS** (+ repli **SMS**)  | CM.com (BYOP extensible)  | Notification / relance courante                        |  **Oui en RCS** (non en SMS de secours)  | Renseigner le webhook `https://<DOMAINE>/webhooks/rcs`  |
| **Email transactionnel**   | CM.com, **MailPace**…     | Notification / relance / pièces jointes                | **Oui** (réponses remontées dans PIERRE) | Sous-domaine dédié + DNS + webhook `/webhooks/email`    |
| **Courrier postal simple** | Maileva (BYOP extensible) | Courrier papier distribué en boîte aux lettres         |         Par courrier / téléphone         | Identifiants API dans PIERRE                            |
| **LRAR**                   | Maileva                   | **Opposable** (mise en demeure, congé, précontentieux) |       Accusé de réception physique       | Identifiants API dans PIERRE                            |
| **LRE qualifiée (LREQ)**   | Maileva                   | **Équivalent légal du LRAR** (eIDAS, art. L.100 CPCE)  |      Preuve électronique qualifiée       | `Sender ID` + clé OTP Base32 + consentement particulier |
| **ERE**                    | Maileva                   | Preuve horodatée de dépôt et réception (simple)        |        Preuve électronique simple        | `Sender ID` Maileva                                     |
| **Signature électronique** | Intégration en cours      | Simple, avancée ou qualifiée (eIDAS)                   | Signature à distance (plans, protocoles) | À venir                                                 |

> [!TIP]
> **Vous avez déjà un autre prestataire ?** — L’architecture BYOP isole chaque fournisseur derrière un connecteur dédié (`server/utils/channels/`). Un nouveau connecteur email, RCS ou courrier se développe sans modifier ni l’application Desktop ni les dossiers.

## RCS (+ repli SMS)

Le canal mobile associe **RCS** (messages longs, boutons d’action, accusés de lecture, réponses locataires remontées dans le dossier) et **repli automatique en SMS**. Le premier prestataire disponible est **CM.com**.

### Comment fonctionne le repli automatique RCS → SMS ?

- **RCS (Rich Communication Services)** est le successeur moderne du SMS, natif dans l’application Messages des iPhone (dès iOS 18) et des téléphones Android (Google Messages / Samsung Messages), sans aucune application à installer. Il permet des messages longs, des boutons d’action, des accusés de lecture et des pièces jointes, avec une compatibilité dépassant **85 % en France** (août 2026).
- Si le téléphone du locataire n’est pas compatible RCS ou si CM.com signale un échec de livraison, PIERRE déclenche automatiquement un **SMS de secours**.

```mermaid
flowchart LR
  Pierre["PIERRE (relance / info)"] --> CM["CM.com"]
  CM -->|"Téléphone compatible (> 85 %)"| RCS["Message RCS riche<br/>(boutons, accusé de lecture)"]
  RCS -->|"Réponse locataire"| WH["POST /webhooks/rcs<br/>(remontée dans le dossier)"]
  CM -->|"Échec ou incompatible"| SMS["SMS de secours automatique<br/>(mono-directionnel)"]
```

> [!WARNING]
> **Important : un locataire ne peut pas répondre à un SMS de secours** — Les réponses fonctionnent en **RCS** et par **email**, mais un **SMS de secours** avec nom d’expéditeur alphanumérique est **mono-directionnel**. Indiquez-le toujours clairement dans le texte de votre `sms_fallback` (par exemple : _« Ce SMS ne permet pas de réponse ; contactez votre agence au 03… »_).

### Paramétrer CM.com étape par étape

#### 1. Ouverture commerciale

Demandez à CM.com l’ouverture d’un canal **RCS avec repli SMS** et d’un canal **courriel transactionnel**. Pour être mis en relation avec l’interlocuteur qui connaît déjà l’architecture de PIERRE, écrivez à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org) : l’ouverture s’en trouve sensiblement accélérée.

Deux points à demander dès l’ouverture :

- **SMS de notification sans mention `STOP`** : par défaut, CM.com ajoute `STOP 00xxxxxxxxxxx` à
  la fin des SMS commerciaux ; demandez la désactivation pour les notifications transactionnelles
  HLM.
- **Webhook des messages entrants RCS** : transmettez votre URL exacte
  **`https://<DOMAINE>/webhooks/rcs`** (par exemple `https://ia.bailleur.fr/webhooks/rcs`) en
  méthode `POST`.

#### 2. Copier l’URL et le secret générés par PIERRE

Dans l’application, ouvrez `Administration → Prestataires`. PIERRE affiche les URLs
exactes de vos points de rappel (`/webhooks/rcs` et `/webhooks/email`) ainsi que votre secret RCS
généré automatiquement.

#### 3. Activer les accusés de réception dans CM.com

Dans la console CM.com, ouvrez `Channels → API Access and Settings → Business Messaging
        settings → Delivery Status Report`, activez **Enable Delivery Status Reports** et renseignez :

| Champ           | Valeur                                                                             |
| --------------- | ---------------------------------------------------------------------------------- |
| `HTTP endpoint` | `https://<DOMAINE>/webhooks/rcs` (ex. `https://ia.bailleur.fr/webhooks/rcs`)       |
| `HTTP method`   | `POST`                                                                             |
| `Encoding`      | `json`                                                                             |
| `HTTP Header`   | Clé `Webhook-Secret`, valeur = secret affiché dans `Administration → Prestataires` |

#### 4. Enregistrer le nom d’expéditeur et le jeton produit

De retour dans `Administration → Prestataires → RCS`, saisissez le nom d’expéditeur et le
`Product Token` CM.com, puis cliquez sur `Enregistrer`.

**Comment on sait que ça a marché :** envoyez un message de test vers un numéro que vous contrôlez, puis vérifiez que son accusé de réception remonte dans le dossier.

### Brancher le courriel transactionnel via CM.com

> [!TIP]
> **Conseil clé DSI : utilisez un sous-domaine dédié**
>
> Pour ne **jamais toucher à la messagerie corporate** de vos collaborateurs (Microsoft 365 /
> Exchange sur `@bailleur.fr`), déclarez un **sous-domaine dédié** pour les envois PIERRE, par
> exemple `courrier.bailleur.fr` ou `relation.bailleur.fr`. Les enregistrements DNS (`CNAME` et
> `MX`) de ce sous-domaine resteront totalement indépendants de vos adresses collaborateurs.

Les étapes ci-dessous se déroulent dans l’application **Email Gateway** de CM.com.

#### 1. Déclarer et authentifier le sous-domaine d’envoi

Ajoutez votre sous-domaine d’envoi (ex. `courrier.bailleur.fr`) et publiez dans votre zone
DNS les enregistrements `CNAME` d’authentification (SPF/DKIM) demandés par CM.com.

#### 2. Activer la réception des réponses (MX) et le suivi

Publiez l’enregistrement `MX` pointant vers `mx.email.cm.com` sur ce sous-domaine pour
recevoir les réponses locataires dans PIERRE. Activez le **suivi d’ouverture** et laissez le
**suivi des clics désactivé**.

#### 3. Brancher les webhooks email

Dans `Paramètres de l'email → Integration`, copiez le `Product Token`, l’`ID de compte`
(UUID) et le `Webhook Secret`. Dans `Webhooks`, enregistrez l’URL exacte
**`https://<DOMAINE>/webhooks/email`** affichée par PIERRE pour les événements et, si le
champ est distinct, pour la réception.

#### 4. Finaliser et tester depuis PIERRE

Dans `Administration → Prestataires → Email`, sélectionnez **`CM.com`**, renseignez domaine, jeton, identifiant de
compte et secret du webhook, déposez votre logo PNG transparent et votre gabarit HTML, puis
vérifiez immédiatement avec le bouton `Email de test`.

**Comment on sait que ça a marché :** le courriel de test arrive avec son logo et sa mise en forme, et une réponse à ce courriel remonte dans le dossier correspondant.

### Email transactionnel via MailPace

**MailPace** est un fournisseur européen d’e-mails transactionnels avec webhooks signés en **Ed25519** et réception entrante sur sous-domaine CNAME.

#### 1. Vérifier votre sous-domaine d’envoi (DKIM)

Déclarez un sous-domaine dédié (ex. `courrier.bailleur.fr`) dans la console MailPace et publiez les enregistrements DNS (`DKIM` / `SPF`) demandés.

#### 2. Activer la réception des réponses (`inbound.<domaine>`)

Dans `Inbound Emails`, créez l’enregistrement DNS **CNAME** `inbound.<votre-sous-domaine>` pointant vers **`inbound.mailpace.com`**, puis renseignez l’URL de webhook **`https://<DOMAINE>/webhooks/email`**. PIERRE place automatiquement l’adresse `Reply-To` vers `<id_activite>@inbound.<domaine>` pour rattacher chaque réponse locataire au bon dossier.

#### 3. Activer les webhooks de livraison et copier la clé publique

Dans `Webhooks`, ajoutez **`https://<DOMAINE>/webhooks/email`** pour les événements de livraison (`email.delivered`, `email.bounced`, `email.spam`) et copiez la **clé publique Ed25519** (`Public Key Verification`) ainsi que le **jeton serveur** (`MailPace-Server-Token`).

#### 4. Enregistrer et tester dans PIERRE

Dans `Administration → Prestataires → Email`, sélectionnez **`MailPace`**, renseignez domaine, jeton serveur et clé publique Ed25519, déposez logo et gabarit HTML, puis vérifiez avec `Email de test`.

> [!NOTE]
> **Cohérence des adresses d’expédition par module**
>
> Les adresses d’envoi configurées dans chaque module (`email_from` en Réclamations,
> `senderEmail` en Impayés — ex. `loyer@courrier.bailleur.fr`) doivent obligatoirement
> appartenir au domaine déclaré ci-dessus. Les réponses locataires et les rejets (_bounces_)
> remontent automatiquement dans le fil du dossier.

## Courrier postal, LRAR et recommandés électroniques (`La Poste / Maileva`)

Le courrier postal simple, le `LRAR`, la `LRE qualifiée (LREQ)` et l’`ERE` s’appuient sur le **Groupe La Poste** et ses filiales **Docaposte** et **Maileva**. Les infrastructures et les données sont hébergées en France, certifiées ISO 9001, ISO 14001 et ISO 45001, conformes au RGPD et au règlement européen **eIDAS** (n° 910/2014).

### Paramétrage La Poste / Maileva

#### 1. Ouvrir le compte Maileva

Demandez à Maileva l’ouverture des services de courrier et de recommandé. Comme pour les autres canaux, une mise en relation avec l’interlocuteur déjà familier de PIERRE s’obtient en écrivant à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

#### 2. Renseigner les identifiants dans PIERRE

Dans l’application Desktop, ouvrez `Administration → Prestataires → Courrier`, sélectionnez **`Maileva`** et
saisissez `Client ID`, `Client Secret`, `Username` et `Password`. PIERRE détecte automatiquement
l’environnement **Sandbox** si votre `Username` commence par `sandbox.`, et bascule en
**Production** sinon.

#### 3. Configurer l’expéditeur postal et électronique

- **Courrier simple et LRAR** : complétez `Nom / Société`, `Adresse`, `Code postal` et `Ville`.
- **ERE et LREQ** : renseignez le `Sender ID`, l’identifiant renvoyé par `POST /electronic_mail_emitter/v1/senders`.
- **LREQ uniquement** : saisissez la **clé à usage unique permanente, au format Base32**, remise par Maileva — et non un code temporaire à six chiffres. PIERRE la conserve chiffrée en `AES-256-GCM` et génère les codes à la volée. Tous les envois partent sous cet expéditeur commun, tandis que le journal des activités trace nommément le collaborateur ayant validé chaque envoi.

> [!NOTE]
> **Suivi automatique et consentement LREQ** — Une LREQ adressée à un particulier exige la référence d’une preuve de consentement préalablement recueillie (art. L.100 CPCE). PIERRE interroge automatiquement Maileva **toutes les 15 minutes** pour mettre à jour les statuts de distribution de vos courriers, LRAR, ERE et LREQ.

## Signature électronique (`Docaposte / La Poste`)

La signature électronique — plans d’apurement, protocoles de cohésion sociale, avenants — s’appuie également sur l’infrastructure qualifiée **Docaposte / Groupe La Poste**, conforme au règlement européen **eIDAS** pour les signatures simple, avancée et qualifiée, et hébergée en France. L’ouverture s’effectue auprès du même interlocuteur que le courrier.

> [!NOTE]
> **Transparence sur notre intérêt.** Lorsque vous ouvrez un canal en vous recommandant du projet, PIERRE peut percevoir une rémunération d’apporteur d’affaires de la part du prestataire. Vous restez libre de contractualiser avec n’importe quel autre prestataire, y compris un que nous ne connaissons pas. Ce point est également exposé dans la page [Coûts et budget](/decider/couts/), à l’intention de la direction financière qui arbitre.
