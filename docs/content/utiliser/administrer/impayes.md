---
title: 'Fixer les règles d’apurement'
description: 'Arrêter les phases de recouvrement, les seuils de soutenabilité d’un plan d’apurement et les modèles de courriers du module Impayés.'
audience: metier
sidebar:
  order: 3
  label: 'Fixer les règles d’apurement'
---

Cet écran ne règle pas un logiciel : **il écrit la politique de recouvrement de votre organisme.** Les phases que vous y déclarez deviennent le parcours de tous les dossiers, et les deux seuils de soutenabilité décident si un ménage en difficulté se verra proposer un échéancier tenable ou se l’entendra refuser.

Il ne se remplit donc pas seul devant un écran. Il s’arrête avec la direction du recouvrement, et au regard de la charte départementale de prévention des expulsions lorsqu’il en existe une dans votre département.

## À quoi ça sert

Quatre décisions, que vous déposez dans quatre onglets.

| Onglet           | Ce que vous y décidez                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Configuration`  | Les phases du parcours, les gestes consignables, les étiquettes de situation et **les seuils de soutenabilité**                      |
| `Prompt système` | La méthode que suit l’assistant lorsqu’il instruit un dossier                                                                        |
| `Messages`       | Les modèles de messages et de courriels adressés au locataire ou à un partenaire                                                     |
| `Documents`      | Les quatre modèles de courriers : plan d’apurement, protocole de cohésion sociale, diagnostic social et financier, courrier standard |

## Les deux seuils qui décident de tout

Ce sont les deux valeurs les plus importantes de l’écran, et les seules qui engagent votre organisme vis-à-vis d’un ménage.

**Le taux d’effort plafond** borne la part des ressources du foyer consacrée au logement, une fois les aides déduites. Au-delà, l’échéancier n’est pas tenable et le plan se rompra. L’usage du secteur retient fréquemment un ordre de grandeur de 30 à 35 %, mais **c’est votre organisme qui arrête la valeur**, au besoin différenciée selon le type de dossier.

**Le reste-à-vivre plancher** est le montant minimum qui doit demeurer chaque jour au foyer, par unité de consommation, une fois le logement et l’échéance du plan payés. L’unité de consommation permet de comparer des foyers de tailles différentes : le premier adulte compte pour une unité, les autres personnes de plus de quatorze ans pour une demie, les enfants plus jeunes pour trois dixièmes. Un couple avec deux jeunes enfants représente donc 2,1 unités.

Ces deux seuils ne bloquent pas la saisie : ils qualifient le plan comme soutenable ou non, et cette appréciation figure dans le document remis au ménage. C’est donc une aide à la décision du gestionnaire, pas un verrou — raison de plus pour que les valeurs soient justes.

Vous réglez également le **nombre d’échéances proposé par défaut**, les **jours du mois** auxquels un prélèvement peut tomber, et un **message de confirmation** qui s’affiche au-delà d’un certain nombre de mensualités, afin qu’un échéancier très long fasse l’objet d’un geste délibéré.

## Les phases du parcours

Vous déclarez les phases dans l’ordre où elles s’empilent à l’écran, et il en faut au moins deux. Deux positions ont un rôle particulier : **la première phase reçoit les dossiers qui n’en ont aucune**, et **la dernière reçoit les locataires qui ne figurent plus dans le patrimoine** — les partis.

Vous déclarez aussi les **gestes consignables** sur un dossier, qui alimentent le menu « Consigner une action réalisée » et les tâches, ainsi que les gestes proposés dans [Campagnes](/utiliser/campagnes/). Enfin, les **étiquettes de situation** — décès, plus de 65 ans, reprise d’aide au logement, suivi social en cours — alimentent le menu « Changer les tags ».

> [!WARNING]
> **Renommer une phase ne réécrit pas le passé.** Le libellé d’une phase, d’un geste ou d’une étiquette est recopié tel quel dans l’historique des dossiers au moment où il est appliqué. Renommer crée donc une valeur nouvelle sans corriger les traces anciennes, et les dossiers qui portaient l’ancien libellé basculent dans `À reclasser` jusqu’à ce qu’un gestionnaire les range. Réfléchissez aux libellés avant d’ouvrir le module, pas après.

## Les messages et les courriers

Les modèles de messages se collent dans l’onglet `Messages`. Chacun déclare à qui il s’adresse — le locataire ou un partenaire comme la caisse d’allocations familiales —, son libellé dans le menu, son objet et son corps. Un bouton `Vérifier` signale les champs manquants avant enregistrement, et `Tester` envoie un exemplaire réel à l’administrateur connecté.

Les quatre modèles de courriers se déposent dans l’onglet `Documents`. PIERRE remplit le modèle puis recalcule une version PDF, ce qui impose quelques contraintes de fabrication : pas de macros, pas de diagrammes automatiques, pas d’objets incorporés, une seule police incorporée au document en quatre graisses, et un poids maximal de cinq mégaoctets.

Les champs que PIERRE remplit dans ces modèles — identité du foyer, composition, budget, échéancier, indicateurs de soutenabilité — sont catalogués dans la [référence technique des paramétrages](/core-intelligence-hlm/ressources/parametrages/), avec la procédure d’incorporation de police. Votre organisme peut repartir des modèles fournis plutôt que des siens.

## Bien faire

**Arrêtez les seuils avec la direction du recouvrement, et écrivez pourquoi.** Dans deux ans, personne ne se souviendra de la raison d’un plafond à 33 %. Une note de service qui l’explique vaut mieux qu’une valeur orpheline dans un écran.

**Fixez les libellés avant l’ouverture du module.** C’est le seul moment où les renommer ne coûte rien.

**Testez chaque modèle de message avant de l’ouvrir aux équipes.** Le bouton `Tester` envoie un exemplaire réel : lisez-le sur un téléphone, pas seulement à l’écran.

**Reprenez les modèles de courriers fournis** plutôt que de repartir de ceux de votre organisme. Ils respectent déjà les contraintes de fabrication, et vous n’aurez qu’à poser votre logo et votre pied de page.

## Si quelque chose ne va pas

| Ce que vous constatez                           | Cause                                                                                  | Ce que vous faites                                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| La configuration est refusée à l’enregistrement | Libellé vide, doublon, moins de deux phases, ou usage du libellé réservé `À reclasser` | Corrigez le libellé fautif, signalé dans le message                                                                       |
| Des dossiers apparaissent dans `À reclasser`    | Une phase a été renommée ou supprimée                                                  | Rangez ces dossiers dans une phase actuelle depuis leur fiche                                                             |
| L’envoi de courriel est refusé                  | Aucune adresse d’expédition n’est déclarée                                             | Renseignez l’adresse d’expédition du module, sur un domaine autorisé                                                      |
| Un modèle de courrier est refusé                | Police non incorporée, poids excessif, ou élément non supporté                         | Reportez-vous aux contraintes de fabrication de la [référence technique](/core-intelligence-hlm/ressources/parametrages/) |
| Un champ reste vide dans le document produit    | Le champ n’existe pas dans le catalogue, ou la donnée est absente du dossier           | Vérifiez le nom du champ, et complétez le dossier avant l’export                                                          |

## Qui peut y accéder

Les seuls comptes disposant du statut administrateur. L’usage quotidien du module se fait dans [Impayés](/utiliser/impayes/).
