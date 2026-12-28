---
title: 'Ce que la licence autorise'
description: 'Savoir précisément ce qu’un bailleur social peut faire gratuitement avec PIERRE, dans quels cas une licence commerciale devient nécessaire, et ce qu’il advient du code si l’éditeur disparaît.'
audience: decideur
sidebar:
  order: 3
  label: 'Licence'
---

**Un organisme de logement social qui installe PIERRE pour sa propre activité ne paie rien, ne signe rien et ne compte pas ses utilisateurs.** C’est le cas qui concerne la quasi-totalité des lecteurs de cette page, et il est réglé en une phrase.

Le reste de cette page existe parce qu’une direction financière ou un conseil d’administration a le droit de savoir ce qu’il y a dans la licence avant de s’engager, et parce qu’une formule comme « gratuit, sans engagement éditeur » mérite d’être précisée plutôt que répétée. La licence complète, courte et en français, se lit sur [le dépôt du projet](https://github.com/charnould/pierre/blob/master/LICENSE.md).

## Ce que vous pouvez faire sans rien demander

La licence accorde gratuitement, sans exclusivité et dans le monde entier, le droit d’utiliser, copier, étudier, modifier, distribuer et mettre à disposition le code de PIERRE, ses exécutables et les poids des modèles spécialisés.

Concrètement, pour un bailleur :

- installer l’application sur son serveur et l’ouvrir à tous ses collaborateurs, sans coût par utilisateur ni plafond de postes ;
- l’utiliser pour instruire ses dossiers, préparer ses courriers, répondre à ses locataires et alimenter son pilotage interne ;
- lire, auditer et modifier le code, y compris pour l’adapter à ses propres règles ;
- faire installer, configurer ou maintenir son instance par un prestataire de son choix.

Ces usages relèvent de ce que la licence appelle l’usage interne, et l’usage interne ne déclenche aucune condition financière.

## Le seul cas où une licence commerciale devient nécessaire

La licence pose une **condition de revenus** : les droits accordés valent tant que vous ne tirez pas plus de 1 000 € hors taxes par année civile du fait de **fournir PIERRE à un tiers**, ou de fournir un produit ou un service dont le fonctionnement repose sur PIERRE. Au-delà, les droits cessent jusqu’à la signature d’une licence commerciale écrite.

Le mot important est « fournir à un tiers ». Ne comptent pas dans ce seuil :

- l’usage interne, quel qu’en soit le volume ;
- un travail réalisé avec PIERRE, relu par une personne et dont vous répondez, tant que le tiers ne peut pas lui-même interroger l’outil ;
- une prestation d’installation, de configuration ou de support sur une instance que le client exploite lui-même ;
- la fourniture d’un hébergement brut, sans PIERRE préinstallé ni géré.

Autrement dit, les loyers que perçoit un bailleur ne sont pas des revenus PIERRE, et le fait d’ouvrir un assistant à ses locataires n’en crée pas davantage : aucune contrepartie n’est reçue pour fournir l’outil.

> [!IMPORTANT]
> **Le cas qui mérite un examen : le groupement qui exploite l’instance pour ses membres.** Un groupement d’intérêt économique informatique, une union d’économie sociale ou une société de coordination qui hébergerait et exploiterait une instance pour le compte d’organismes membres, avec refacturation, sort probablement des exclusions ci-dessus : il fournit alors un service reposant sur PIERRE à des tiers, contre contrepartie. Si votre organisation ressemble à ce schéma, la question se pose avant le déploiement, pas après. Elle se règle par un courriel à [charnould@pierre-ia.org](mailto:charnould@pierre-ia.org).

## La clause de vérification, que nous préférons énoncer

Au plus une fois par année civile et sur demande écrite, le concédant peut vous demander d’attester sur l’honneur, sous trente jours, vos revenus PIERRE de l’année écoulée et de l’année en cours, justificatifs à l’appui, que vous conservez cinq ans. En cas de doute sérieux, un tiers indépendant tenu à la confidentialité peut procéder à la vérification, à la charge du concédant sauf si le seuil est effectivement dépassé.

Cette clause existe pour que la gratuité faite aux bailleurs ne soit pas détournée en produit revendu. Un organisme qui utilise PIERRE pour son activité n’a rien à craindre d’une demande d’attestation : il lui suffit de répondre que ses revenus PIERRE sont nuls. Mais il vaut mieux le lire ici que le découvrir après un comité.

## Ce qu’il advient si l’éditeur disparaît

C’est la question que pose tout conseil d’administration, et la réponse est inhabituellement favorable.

Si les droits sont repris par un successeur — fusion, absorption, apport, cession —, **ce successeur devient le concédant et la licence continue de s’appliquer telle quelle**. Vous ne perdez donc rien, mais votre interlocuteur change, ce qu’il serait malhonnête de présenter comme une indépendance totale à l’égard d’un éditeur.

En revanche, si le concédant est dissous et sa liquidation clôturée **sans qu’aucun successeur ne détienne ses droits**, le code, les exécutables et les poids des modèles basculent automatiquement, à la date de clôture, sous `CC0 1.0 Universel` — c’est-à-dire dans le domaine public, sans condition de revenus ni aucune autre. Le scénario du logiciel orphelin, verrouillé et inexploitable, est donc écarté par la licence elle-même.

## Les briques qui ne sont pas sous cette licence

Les trois [communs ouverts](/communs/) relèvent de licences plus permissives, sans condition de revenus : Creative Commons BY 4.0 pour le standard de données, le savoir-faire métier, les taxonomies de qualification et cette documentation ; Apache 2.0 pour le schéma déclaratif et l’outillage d’extraction. Un éditeur concurrent peut s’y conformer sans rien demander, ce qui est la condition pour que ce soit un commun et non un produit d’appel.

Les composants tiers conservent leurs licences propres, notamment les articles importés de Wikipédia, sous Creative Commons BY-SA 4.0.

## Ce qu’il faut retenir en comité

| Question posée                                             | Réponse                                                                                                                                |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Combien coûte la licence pour notre organisme ?            | Rien, et il n’y a rien à signer                                                                                                        |
| Y a-t-il un coût par utilisateur ou un plafond de postes ? | Non                                                                                                                                    |
| Sommes-nous liés à l’éditeur ?                             | Non, vous pourriez, si vous le souhaitiez, faire évoluer l'applicatif seul                                                             |
| Pouvons-nous faire auditer ou modifier le code ?           | Oui, y compris par un tiers de votre choix                                                                                             |
| Dans quel cas devons-nous payer ?                          | Si votre organisation tire plus de 1 000 € hors taxes par an du fait de fournir PIERRE, ou un service reposant sur PIERRE, à des tiers |
| Qui décide ?                                               | La direction générale, après avis de la direction financière sur le seul point du seuil de revenus                                     |
