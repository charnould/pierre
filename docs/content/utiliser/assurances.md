---
title: 'Assurances'
description: 'Suivre les échéances d’assurance habitation, arbitrer une attestation contrôlée sur votre serveur, et relancer un locataire sans perdre le fil du dossier.'
audience: metier
sidebar:
  order: 6
  label: 'Assurances'
---

`Assurances` rassemble les baux dont l’attestation d’assurance habitation arrive à échéance, manque, ou vient d’être renouvelée. Vous y lisez l’état du dossier, ouvrez la pièce reçue, validez ou rejetez, et contactez le locataire.

Les échéances proviennent des baux livrés depuis le progiciel de gestion. Le contrôle automatique des attestations s’exécute sur votre serveur, sur le fichier PDF transmis. Les règles de relance se règlent dans [Régler les assurances](/utiliser/administrer/assurances/).

## À quoi ça sert

Tenir le renouvellement annuel sans reconstituer, bail par bail, si l’attestation est arrivée, si elle couvre le bon logement, et quelle relance est déjà partie.

**Le contrôle est automatique.** Dès qu’une attestation PDF est reçue, un modèle local — PÉPIN — vérifie la nature du document, les risques locatifs, le titulaire, l’adresse et la période de couverture. Ce contrôle est une proposition structurée : en cas d’écart, le dossier attend votre arbitrage. Son fonctionnement est documenté dans [les modèles spécialisés](/core-models-hlm/pepin/).

**Ce n’est pas un envoi de campagne.** Les relances du parcours partent selon le calendrier paramétré. Pour écrire à beaucoup de locataires hors de ce parcours, utilisez [Campagnes](/utiliser/campagnes/).

## Lire l’écran

Les dossiers sont rangés dans trois onglets.

| Onglet                          | Ce qu’il contient                                                         |
| ------------------------------- | ------------------------------------------------------------------------- |
| `Anomalies`                     | Attestations à valider, et baux dont les coordonnées empêchent la relance |
| `Workflow automatique en cours` | Baux dans la fenêtre d’échéance, relances en cours ou en pause            |
| `Récemment renouvelé`           | Attestations validées, automatiquement ou à la main                       |

La barre supérieure porte le compte de baux, `Actualiser`, et dès qu’un dossier est coché les actions de lot. Sur le tableau : `Colonnes`, `Effacer les filtres`, `Effacer les tris`. Les colonnes affichées d’abord sont le bail, le titulaire, l’adresse, la commune, l’échéance, `exp/j`, le statut, le workflow, l’assureur, la fin de couverture et la dernière activité.

| Ce que vous voyez                                 | Ce que ça veut dire                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| `exp/j`                                           | Écart en jours par rapport à l’échéance : négatif avant, positif après |
| `À valider`                                       | Une attestation attend un arbitrage                                    |
| `Coordonnées à corriger`                          | Ni courriel ni téléphone utilisable                                    |
| `En cours`                                        | Le parcours de relance suit son calendrier                             |
| `Automatique (PÉPIN)`                             | L’attestation a passé les contrôles du modèle local, sans arbitrage    |
| `Validé manuellement`                             | Un gestionnaire a validé la pièce                                      |
| `Aucun bail dans cet onglet.`                     | L’onglet est vide                                                      |
| `Aucun dossier ne correspond aux filtres actifs.` | Des dossiers existent, vos filtres sont trop étroits                   |

Cliquez une ligne pour ouvrir le dossier. Les touches `J` et `K` passent au dossier suivant ou précédent.

## Lire un dossier

Le panneau s’ouvre sur le numéro de bail. À gauche, le **contexte** : `exp/j`, titulaire, lot, adresse, échéance, workflow, référent, statut et étiquettes. Le workflow montre la dernière relance partie et la prochaine prévue, ou `PAUSE` si les relances sont suspendues.

À droite, deux onglets : `Historique` et `Document`. L’historique porte les notes, les messages, et le compte rendu du contrôle automatique — ce qui était attendu, ce qui a été lu, le motif. `Ouvrir le PDF` bascule sur la visionneuse. S’il n’y a pas encore de pièce, l’écran l’indique.

## Faire

| Action                                        | Usage                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `Valider l’attestation`                       | Confirmer assureur et période de couverture, et éventuellement notifier le locataire |
| `Rejeter et relancer`                         | Refuser la pièce avec un motif, et éventuellement relancer                           |
| `Rouvrir l’arbitrage`                         | Remettre un dossier déjà renouvelé en validation                                     |
| `Contacter le locataire`                      | Envoyer un modèle de relance ou de réponse                                           |
| `Ajouter une note`                            | Note interne ; tapez `@` pour mentionner un collègue                                 |
| `Créer une tâche`                             | Planifier un geste                                                                   |
| `Consigner une action réalisée`               | Enregistrer un geste déjà fait                                                       |
| `Mettre en pause` ou `Reprendre les relances` | Suspendre ou reprendre le parcours automatique                                       |
| `Importer un email`                           | Rattacher un échange reçu ailleurs                                                   |
| `Changer les tags`                            | Qualifier le dossier                                                                 |
| `Affecter à un référent`                      | Désigner qui suit le bail                                                            |

### Valider ou rejeter

La validation reprend l’assureur et les dates lus sur la pièce ; vous pouvez les corriger. Le rejet exige un motif, celui qui sera communiqué au locataire si vous le notifiez. Selon le paramétrage, la décision peut aussi créer une tâche, et un rejet peut reprendre un parcours mis en pause.

### Traiter plusieurs dossiers à la fois

La sélection permet d’ajouter ou retirer une étiquette, ou de **demander à l’assistant de préparer quelque chose pour chaque dossier**. L’assistant n’envoie rien et ne valide aucune attestation à votre place. Chaque résultat se relit dans l’historique du dossier.

## Bien faire

**Ouvrez le PDF avant de valider un écart.** Le compte rendu dit où le contrôle a divergé ; la pièce dit si cette divergence est réelle.

**Ne corrigez pas une coordonnée dans PIERRE.** Elle vient du progiciel. Tant qu’elle est fausse, le dossier reste dans `Coordonnées à corriger`.

**Mettez en pause plutôt que de laisser partir une relance devenue inutile.** Un locataire qui a déjà envoyé sa pièce, ou un dossier en médiation, n’a pas besoin du courrier suivant.

**Relisez le motif de rejet.** C’est ce que le locataire lira s’il est notifié.

**Actualisez après une nouvelle livraison.** Une échéance corrigée dans le progiciel n’apparaît qu’ensuite.

## Si quelque chose ne va pas

| Ce que vous constatez                                   | Cause                                                                           | Ce que vous faites                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `Aucun bail dans cet onglet.`                           | Aucun bail n’entre dans la fenêtre d’échéance, ou les baux n’ont pas été livrés | Vérifiez la livraison, ou élargissez la fenêtre dans l’administration |
| `Aucune attestation reçue pour ce bail.`                | Aucune pièce PDF n’est encore rattachée                                         | Relancez, ou importez l’échange qui la contient                       |
| Le dossier reste `À valider` après un contrôle conforme | Un écart a été relevé, ou le mode d’autonomie exige un arbitrage                | Ouvrez l’historique et le PDF, puis validez ou rejetez                |
| `Coordonnées à corriger`                                | Courriel et téléphone absents ou inutilisables                                  | Signalez la correction à qui gère le progiciel                        |
| `Impossible d’envoyer le message`                       | Le canal est indisponible                                                       | Réessayez, puis passez par un autre canal ou par le courrier          |
| La visionneuse n’affiche rien                           | La pièce n’est pas un PDF lisible                                               | Demandez une nouvelle attestation au format PDF                       |

## Qui peut y accéder

Les collaborateurs dont le compte inclut le module `Assurances`.
