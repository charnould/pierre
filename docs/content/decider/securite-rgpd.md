---
title: 'Sécurité, DPO et RGPD'
description: 'Répondre aux quatre questions d’un délégué à la protection des données : où vivent les données, qui y accède, ce qui part chez un fournisseur d’IA, et qui répond d’une erreur de l’assistant.'
audience: decideur
sidebar:
  order: 3
  label: 'Sécurité, DPO et RGPD'
---

Un organisme de logement social confie à son système d’information des données sensibles : coordonnées des locataires, situations financières, réclamations, attributions, dossiers sociaux. Avant de déployer une intelligence artificielle, un délégué à la protection des données, une direction générale et une direction informatique posent quatre questions. Cette page y répond dans l’ordre, puis nomme les limites connues du dispositif.

## L’essentiel, en deux minutes

**Où sont nos données ?** Sur votre serveur, dans une base SQLite, et nulle part ailleurs. PIERRE est un logiciel que vous installez ; il n’existe aucun service central, aucune base mutualisée entre bailleurs. Vos données, vos documents et l’historique des échanges restent sur votre instance. Les fichiers d’origine importés ne sont pas conservés à part : seul leur contenu utile est enregistré.

**Qui y accède ?** Vos collaborateurs, selon les droits que vous leur attribuez, et eux seuls. Chaque assistant travaille dans le périmètre croisé de ce que l’assistant a le droit de faire et de ce que le collaborateur qui l’appelle a le droit de voir — jamais l’un sans l’autre. Un collaborateur sans habilitation au recouvrement ne peut pas faire lire un dossier social par un assistant, même en le lui demandant.

**Les noms des locataires partent-ils chez un fournisseur d’intelligence artificielle ?** Non. Les informations qui identifient directement une personne — nom, adresse, courriel, téléphone, numéro de demande de logement — sont retirées du dossier avant qu’il ne soit transmis au modèle. Elles ne sont pas masquées : elles sont physiquement absentes de ce que l’assistant peut lire, de sorte qu’aucune requête, même mal intentionnée, ne peut les atteindre. Et si vous choisissez d’héberger le modèle sur votre propre matériel, plus rien ne sort du tout.

**Le dispositif résiste-t-il à un audit ?** Le code est public et vérifiable, y compris le mécanisme de retrait des données personnelles et les tests automatisés qui le contrôlent à chaque modification. Nous n’avons en revanche **pas fait réaliser d’audit de sécurité par un tiers indépendant, ni de test d’intrusion** : les affirmations de cette page sont vérifiables dans le code, mais elles ne sont pas certifiées par un cabinet externe. Un responsable de la sécurité doit le savoir avant de se prononcer.

## Où vivent vos données, et ce que traverse chaque flux

```mermaid
flowchart LR
  ERP["Votre progiciel<br/>de gestion locative"] -->|"Livraison chiffrée"| Store["Votre serveur PIERRE<br/>base SQLite complète, locale"]
  Store -->|"Interface métier"| UI["Application de bureau<br/>noms et contacts visibles"]
  Store -->|"Copie d'échange<br/>sans secrets ni pièces"| Otto["Miroir pour votre<br/>système d'information"]
  Store -->|"Retrait des données identifiantes<br/>+ croisement des droits"| KB["Base de travail isolée<br/>de l'assistant"]
  KB -->|"Lecture seule"| VM["Environnement isolé,<br/>détruit après usage"]
  VM -->|"Contexte utile uniquement"| LLM["Le fournisseur d'IA<br/>que vous avez choisi"]
```

| Catégorie de données                                                                  | Où elle est stockée                                         | Transmise au fournisseur d’IA ?                                                          | Durée de vie                                                                             |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Données métier** (logements, baux, loyers, réclamations, travaux)                   | Sur votre serveur                                           | Uniquement le sous-ensemble nécessaire à la question, sans les colonnes identifiantes    | Remplacée à chaque livraison de votre progiciel                                          |
| **Identités et contacts** (noms, adresses, courriels, téléphones, numéros de demande) | Sur votre serveur uniquement                                | **Jamais**                                                                               | Visibles des seuls collaborateurs habilités, et de votre système d’information           |
| **Miroir d’échange vers votre système d’information**                                 | Sur votre serveur, fichier protégé                          | **Jamais** : il n’est jamais monté dans l’environnement de l’assistant                   | Régénéré à la demande, sans secret ni pièce jointe                                       |
| **Textes libres** (message du locataire, libellé de prestation, motifs de refus)      | Sur votre serveur et dans la base de travail de l’assistant | **Oui**, si la question porte sur ces dossiers — sauf si le modèle est hébergé chez vous | Peut contenir une mention nominative saisie par un tiers : voir l’avertissement plus bas |
| **Pièces jointes d’une conversation** (documents, images)                             | Espace temporaire sur votre serveur                         | **Oui** pour analyse, sauf modèle hébergé chez vous. Jamais réindexées                   | Supprimées avec la conversation                                                          |
| **Notes vocales**                                                                     | Traitées en mémoire sur votre serveur                       | **Jamais** : la transcription est entièrement locale                                     | Non conservées                                                                           |
| **Qualifications et contrôles automatiques**                                          | Calculés sur le processeur de votre serveur                 | **Jamais**                                                                               | Enregistrés dans votre base SQLite locale                                                |
| **Historique des conversations**                                                      | Sur votre serveur                                           | Non, hors échange en cours                                                               | Accessible aux seuls administrateurs de votre instance                                   |

## Ce qui est retiré avant d’atteindre l’intelligence artificielle

Dans beaucoup d’outils, le filtrage des données personnelles est recopié à plusieurs endroits du code, avec le risque qu’un nouvel écran ou un nouvel export laisse passer un champ par oubli. Ici, la liste des données sensibles est définie **en un point unique**, alimenté par le schéma ouvert du standard de données et contrôlé par des tests automatisés. Votre direction informatique peut le lire ligne à ligne et en vérifier l’application dans [la page d’architecture](/installer/architecture/).

Ce point unique s’impose à deux frontières.

**Avant même d’entrer dans PIERRE, si vous le souhaitez.** Pour un pilote, une étude de faisabilité ou un audit externe sans importer la moindre donnée nominative, l’outil d’extraction propose un mode `--no-pii` qui vide les colonnes identifiantes avant de produire l’archive, vérifie en lecture seule qu’aucune valeur ne subsiste, et bloque tout transfert réseau dès la première cellule détectée. C’est la façon recommandée de commencer.

**Avant chaque sollicitation de l’assistant, systématiquement et sans possibilité de désactivation.** Vos collaborateurs ont besoin de voir le nom et le téléphone du locataire pour l’appeler : ces informations restent donc dans votre base. Mais la base de travail constituée pour l’assistant ne les contient physiquement pas, pas plus que les colonnes techniques portant les coordonnées d’expédition, les brouillons non validés et les éléments signalés.

> [!NOTE]
> **Qualification juridique : minimisation et pseudonymisation, pas anonymisation.** Retirer les colonnes directement identifiantes tout en conservant les identifiants internes de dossier, qui restent rapprochables de votre progiciel, correspond à de la minimisation (article 5.1.c) et à de la pseudonymisation (article 4.5), et non à une anonymisation irréversible. Votre registre des traitements doit le qualifier ainsi. Si le modèle est hébergé sur votre matériel, la question ne se pose de toute façon pas : rien ne sort.

### Matrice des colonnes filtrées

<!-- pii-matrix -->

| Table          | Colonne (`pii: true`)   | Datastore local       | Base IA (`knowledge` / `timeline`) | `otto build --no-pii` |
| -------------- | ----------------------- | --------------------- | ---------------------------------- | --------------------- |
| `patrimoine`   | `adresse_voie`          | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `noms_titulaires`       | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `emails_titulaires`     | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `baux`         | `telephones_titulaires` | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `numero_demande_sne`    | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `noms_candidats`        | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `emails_candidats`      | Conservée (UI métier) | **Exclue**                         | **Vidée**             |
| `candidatures` | `telephones_candidats`  | Conservée (UI métier) | **Exclue**                         | **Vidée**             |

> [!WARNING]
> **Trois colonnes de texte libre échappent à ce filtrage, par nécessité.** Le message initial d’une réclamation, les motifs de refus d’un candidat et le libellé d’une prestation de travaux sont conservés, parce qu’ils sont le sujet même de la question posée. Ils peuvent contenir une mention nominative saisie par un locataire ou un prestataire — « mon voisin M. Dupont fait du bruit ». C’est la principale limite du dispositif, et la seule façon de la supprimer entièrement est d’héberger le modèle sur votre propre matériel.

<!-- pii-matrixstop -->

**Deux responsabilités vous reviennent.** Les colonnes libres que vous ajoutez au standard de données enrichissent vos analyses, mais ne doivent jamais contenir de données personnelles : l’outil d’audit les liste nominalement dans son bilan pour faciliter votre contrôle. Et les documents que vous déposez dans l’encyclopédie sont indexés tels quels pour les profils auxquels vous les affectez : n’y placez pas un annuaire nominatif sur un profil accessible à l’assistant public.

## Qui répond quand l’assistant se trompe ?

C’est l’objection numéro un d’une direction générale, et elle mérite une réponse d’architecture plutôt qu’une assurance.

**L’assistant produit des brouillons, jamais des actes.** Une qualification de réclamation est une proposition modifiable d’un clic. Une réponse préparée s’affiche pour relecture avant tout envoi. Un plan d’apurement est un document que le gestionnaire vérifie, ajuste et valide. Le logiciel est construit pour qu’aucune de ces productions ne devienne un fait pour le locataire sans qu’une personne l’ait décidé.

**Tout est tracé.** Ce qui a été proposé, par qui cela a été modifié, ce qui a été envoyé, quand et par quel canal : l’ensemble est enregistré au dossier. En cas de contestation, vous savez reconstituer la chaîne de décision, ce qui est précisément ce qu’un assistant opaque ne permet pas.

**La responsabilité reste celle de l’organisme.** PIERRE ne prend aucune décision administrative et ne saurait en porter la responsabilité. Le collaborateur qui valide engage son organisme, exactement comme lorsqu’il rédige lui-même.

> [!IMPORTANT]
> **Une exception à la validation humaine, que nous nommons plutôt que de la taire.** Les rapports que vous planifiez vous-même — un contrôle périodique, un rapport hebdomadaire — s’exécutent sans collaborateur devant l’écran. Elles sont par conception limitées à produire des analyses et des notifications internes, et leurs droits sont revérifiés à chaque exécution contre ceux de leur propriétaire. Mais la phrase « PIERRE n’envoie jamais rien sans validation » serait inexacte, et nous ne l’écrivons donc pas. Le détail figure dans la page des [rapports](/utiliser/rapports/).

Ce qui reste à votre charge, et que nous n’enjolivons pas : former les équipes à relire plutôt qu’à accepter, et consacrer les premières semaines à [relire les conversations](/utiliser/administrer/conversations/) pour corriger les sources et les instructions. Un assistant mal nourri produit des réponses plausibles et fausses, ce qui est plus dangereux qu’un assistant muet.

## Les limites connues du dispositif

Les nommer est plus utile que les laisser découvrir.

| Limite                                                                       | État actuel                                                                                                        | Conséquence pour vous                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pas de raccordement à votre annuaire d’entreprise, pas de second facteur** | Les comptes sont gérés par PIERRE, avec un mot de passe remis par un administrateur                                | Votre politique d’authentification ne s’applique pas à cet outil. C’est la première question d’un responsable de la sécurité équipé d’une suite bureautique d’entreprise.                                                                                                             |
| **Télémétrie d’usage non désactivable**                                      | Des compteurs techniques sont envoyés à l’éditeur, accompagnés du nom d’hôte de votre instance                     | Le nom d’hôte identifie votre organisme, même en l’absence de toute donnée personnelle. Aucun réglage ne permet de l’arrêter : la seule façon de s’y opposer est une règle de pare-feu sortant, et l’application continue alors de fonctionner ([télémétrie](/installer/telemetrie/)) |
| **Aucun audit de sécurité externe**                                          | Les mécanismes sont vérifiables dans le code et couverts par des tests, mais aucun cabinet tiers ne les a éprouvés | Votre responsable de la sécurité doit fonder son avis sur sa propre revue, pas sur une certification                                                                                                                                                                                  |
| **Trois colonnes de texte libre transmises au modèle**                       | Nécessaire au fonctionnement, voir l’avertissement ci-dessus                                                       | Risque résiduel de mention nominative incidente, supprimé uniquement par un modèle hébergé chez vous                                                                                                                                                                                  |
| **Chiffrement du disque non géré par PIERRE**                                | Relève du système d’exploitation                                                                                   | À traiter par votre hébergeur ou votre direction informatique                                                                                                                                                                                                                         |

## Le règlement européen sur l’intelligence artificielle

Le règlement européen sur l’intelligence artificielle s’applique à votre organisme en tant que **déployeur** d’un système, et non à PIERRE en tant qu’outil. Nous ne procédons donc pas ici à une qualification de vos usages : la classification des traitements que vous mettrez en œuvre, et les obligations qui en découlent — notamment en matière de formation des personnes qui utilisent l’outil — relèvent de votre délégué à la protection des données et de votre direction juridique.

Ce que nous pouvons vous fournir pour cet examen : la cartographie des flux ci-dessus, la liste des sous-traitants, le fait que l’assistant ne prend aucune décision automatisée au sens du règlement puisqu’un humain valide chaque production destinée à un locataire, et l’accès intégral au code.

## Sous-traitants, pour votre registre

Ne retenez que les lignes effectivement activées par votre organisme.

| Brique                                                    | Acteur                              |                               Sous-traitant ?                                | Données concernées                                                                              | Localisation                                     |
| --------------------------------------------------------- | ----------------------------------- | :--------------------------------------------------------------------------: | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| **Serveur d’application**                                 | Votre hébergeur, ou un serveur géré |                               Oui, si externe                                | L’ensemble de votre base SQLite locale                                                          | France, Union européenne, ou votre salle serveur |
| **Modèle de langage hébergé chez vous**                   | Votre infrastructure                |                                   **Non**                                    | Aucun flux sortant                                                                              | Votre serveur                                    |
| **Modèle de langage en ligne**                            | Le fournisseur que vous choisissez  |                         **Oui**, par contrat direct                          | Contexte métier sans les colonnes identifiantes, textes libres et pièces jointes le cas échéant | Selon le fournisseur                             |
| **Qualification, contrôle d’attestations, transcription** | Exécutés sur votre serveur          |                                   **Non**                                    | Aucun flux sortant                                                                              | Votre serveur                                    |
| **Messages, SMS et courriels**                            | Le prestataire que vous choisissez  |                              **Oui**, si activé                              | Numéro, courriel et contenu du message                                                          | Selon le prestataire                             |
| **Courrier et recommandés**                               | Le prestataire que vous choisissez  |                              **Oui**, si activé                              | Identité, adresse postale et contenu                                                            | France, Union européenne                         |
| **Télémétrie d’usage**                                    | Collecteur de l’éditeur             | **Non**, aucune donnée personnelle, mais le nom d’hôte identifie l’organisme | Nom d’hôte et compteurs techniques                                                              | Union européenne                                 |

## Ce qui relève de vous, ce qui relève de PIERRE

| Couche                                      | Pris en charge par PIERRE                                                         | Relève de votre direction informatique                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Chiffrement des échanges réseau**         | Oui, configuré automatiquement, résistant aux futurs ordinateurs quantiques       | Nom de domaine pointant vers le serveur, ports ouverts                          |
| **Protection des accès à vos prestataires** | Oui, chiffrés par une clé maître que vous seul détenez                            | Sauvegarde de cette clé, séparée des sauvegardes de données                     |
| **Authentification des collaborateurs**     | Mots de passe robustement hachés, limitation des tentatives, révocation immédiate | **Raccordement à votre annuaire et second facteur : non disponibles à ce jour** |
| **Chiffrement du disque au repos**          | Non, relève du système                                                            | Chiffrement du disque serveur, ou stockage chiffré de l’hébergeur               |
| **Sauvegardes et reprise d’activité**       | Outils intégrés                                                                   | Planification et externalisation chiffrée                                       |
| **Gouvernance des habilitations**           | Droits par module, révocation instantanée                                         | Gestion des arrivées et des départs, revue périodique des droits                |

## Pour approfondir

Le détail technique de chacun de ces mécanismes — isolation des sessions, construction des bases de travail, croisement des droits, dérivation des clés, rotation — est documenté à l’intention de votre direction informatique dans [l’architecture technique](/installer/architecture/), avec le nom du fichier de code qui implémente chaque garantie.
