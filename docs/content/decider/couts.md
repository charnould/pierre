---
title: 'Coûts et budget'
description: 'Chiffrer ce que coûte une instance PIERRE — un serveur et un fournisseur d’intelligence artificielle — et savoir ce que cette grille n’inclut pas.'
audience: decideur
sidebar:
  order: 2
  label: 'Coûts et budget'
---

**Pour un parc de 10 000 logements, une instance PIERRE revient à environ 0,40 € par logement et par an** : un serveur et un fournisseur d’intelligence artificielle, payés directement par votre organisme, sans marge intermédiaire. Il n’y a rien d’autre à acheter pour faire fonctionner PIERRE.

Ce chiffre n’a de sens qu’accompagné de deux précisions, que nous préférons poser d’emblée plutôt que les laisser découvrir.

> [!IMPORTANT]
> **Ce coût s’ajoute au vôtre, il ne s’y substitue pas.** PIERRE ne remplace pas votre progiciel de gestion locative : il le lit et l’enrichit. Comparer ces 0,40 € aux [~57 € par lot et par an](/comprendre/300-millions/) que le secteur consacre à ses applications métier serait donc trompeur — ces 57 € couvrent l’ensemble du portefeuille applicatif, progiciel de gestion compris, et notre chiffre ne couvre que PIERRE. La comparaison utile n’est pas « 0,40 € contre 57 € », mais « que nous apporte cette dépense supplémentaire ».
>
> **Cette grille ne chiffre que des coûts externes.** Elle n’inclut ni le temps de vos équipes, ni la formation, ni l’hébergement géré. Ces postes sont explicités plus bas, sans montant, parce que nous ne savons pas les chiffrer pour votre organisme — et qu’un budget qui omet le poste le plus cher d’un projet informatique n’en est pas un.

## Ce que coûte PIERRE

Deux postes, et deux seulement.

| Poste                                                      | Nature       | Facturé par            | Montant                |
| ---------------------------------------------------------- | ------------ | ---------------------- | ---------------------- |
| **Serveur dédié, 64 Gio de mémoire, sans carte graphique** | Fixe mensuel | Hébergeur              | ~45 € / mois           |
| **Génération d’intelligence artificielle**                 | Variable     | Votre fournisseur d’IA | ~0,03 € par génération |

Le serveur de référence est celui décrit dans la page [Serveur](/installer/serveur/) : 64 Gio de mémoire vive, sans carte graphique, une instance par machine.

Le coût d’une génération vient de notre propre banc d’essai, [OTTO-bench](/core-data-hlm/otto-bench/), dont la campagne du 29 décembre 2026 mesure 0,0345 $ par question pour un modèle intermédiaire de grande diffusion, soit 0,032 €. Ces questions sont des analyses croisées volontairement difficiles, nettement plus lourdes que le travail quotidien de PIERRE — rédiger un commentaire de dossier, proposer une action à une équipe, préparer une relance. Retenir 3 centimes est donc une hypothèse majorante, et vous pouvez rejouer ce banc vous-même sur le modèle de votre choix.

Les tâches répétitives et massives — qualifier des dizaines de milliers de messages, contrôler des attestations, transcrire des notes vocales — ne sont pas comptées ici : elles sont traitées par des [modèles exécutés sur votre serveur](/core-models-hlm/), dont le coût par sollicitation est nul.

### Scénario chiffré pour 10 000 logements

L’hypothèse de volume ci-dessous est une **hypothèse d’adoption large**, pas un volume observé chez un organisme : nous n’avons pas encore assez de recul pour publier des moyennes. Nous retenons **10 000 générations par mois**, soit une cinquantaine de collaborateurs sollicitant PIERRE une dizaine de fois par jour ouvré. Ajustez-la à votre activité réelle, la part variable évolue proportionnellement.

| Poste                               |      Mensuel |      Annuel |
| ----------------------------------- | -----------: | ----------: |
| Serveur dédié, sans carte graphique |      45,00 € |       540 € |
| 10 000 générations à 0,03 €         |     300,00 € |     3 600 € |
| **Total**                           | **345,00 €** | **4 140 €** |

Soit **0,41 € par logement et par an**, converti à 1 $ pour 0,92 € — le taux qu’applique également l’écran de suivi de la consommation.

<details>
<summary>Repère pour d’autres tailles de parc</summary>

Seul le serveur est un coût fixe : ses 45 € par mois ne changent quasiment pas entre un organisme de 3 000 logements et un organisme de 25 000 logements. Toute la part restante suit le nombre de générations, donc le nombre de collaborateurs équipés et l’intensité de leur usage, et non la taille du parc.

Autrement dit, un petit organisme paiera proportionnellement plus cher son serveur, et un grand organisme verra son budget piloté presque entièrement par l’adoption de l’outil. C’est cette adoption, et non le nombre de logements, qu’il faut estimer pour construire votre propre chiffrage.

</details>

### Payer à l’usage ou investir dans du matériel

**À l’usage**, vous ne payez que ce que vous consommez, au tarif public du fournisseur, et la mise en route prend quelques minutes sans aucun investissement. Les tarifs se consultent directement chez [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), [OpenAI](https://developers.openai.com/api/docs/pricing) et [Mistral](https://docs.mistral.ai/inference/pricing).

**Sur votre propre matériel**, le coût par génération devient nul et aucune donnée ne quitte votre réseau. En contrepartie, votre organisme porte le coût d’un serveur doté de cartes graphiques, dimensionné pour le modèle choisi. Nous ne donnons pas d’ordre de grandeur ici : il dépend entièrement du modèle retenu et du nombre d’utilisateurs simultanés, et la page [Choisir son intelligence artificielle](/decider/intelligence-artificielle/) donne les prérequis matériels qui permettent de demander un devis. Ce choix devient pertinent dès lors qu’un organisme vise une souveraineté réseau totale, ou qu’il mutualise ce serveur pour plusieurs usages internes.

## Les canaux de communication sont un budget à part

Envoyer un message enrichi, un SMS, un courriel, un courrier ou un recommandé coûte de l’argent. Ce coût s’ajoute au précédent et dépend entièrement de vos volumes d’envoi — mais il est facturé par votre prestataire, et non par PIERRE, qui ne revend aucun canal et n’encaisse rien au passage. Vous contractualisez en direct, et vous restez maître du robinet.

PIERRE fonctionne en **apportez votre propre prestataire** (_Bring Your Own Provider_) : l’application parle à un contrat de canal universel, derrière lequel n’importe quel opérateur se branche — ceux que nous avons déjà intégrés comme n’importe quel autre, y compris celui avec lequel votre organisme travaille déjà. Tous les canaux sont par ailleurs optionnels : PIERRE fonctionne sans aucun d’eux. Le détail de chaque famille et de son paramétrage est dans [Canaux de communication](/installer/canaux/).

> [!NOTE]
> **Transparence sur notre intérêt.** Lorsque votre organisme ouvre un canal de contact en se recommandant du projet, PIERRE peut percevoir une rémunération d’apporteur d’affaires de la part du prestataire. Vous restez libre de contractualiser avec n’importe quel prestataire, y compris un que nous ne connaissons pas.

## Ce que cette grille ne chiffre pas

| Poste                                            | Pourquoi il n’est pas chiffré                                                                                                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Temps interne d’administration fonctionnelle** | Dépôt des procédures, création des comptes, réglage des assistants, relecture des conversations des premières semaines. Variable selon la taille de l’organisme et l’ambition du déploiement. |
| **Formation et accompagnement du changement**    | C’est le poste le plus déterminant pour la réussite, et le seul que nous ne savons pas estimer à votre place.                                                                                 |
| **Hébergement géré**                             | Si vous ne souhaitez pas exploiter de serveur Linux, l’instance peut être déployée et maintenue clé en main. Cette prestation n’a pas de tarif public : elle se chiffre au cas par cas.       |
| **Temps de votre direction informatique**        | L’installation initiale se compte en heures, mais la commande du serveur, la propagation du nom de domaine et l’ouverture des canaux s’étalent sur plusieurs jours.                           |

## L’objection la plus dure : « et si la consommation explose ? »

C’est le risque réel de tout projet facturé à l’usage.

Premier élément de réponse : le chiffre publié plus haut **est déjà celui d’un usage intensif**, pas d’un pilote confidentiel. Dix mille générations par mois supposent que l’outil est entre les mains d’une cinquantaine de collaborateurs qui s’en servent tous les jours. Un démarrage sur une équipe pilote coûte une fraction de ce montant, et un dépassement suppose donc une adoption supérieure à celle que nous avons retenue.

Deuxième élément : les tâches les plus volumineuses ne coûtent rien. Qualifier des dizaines de milliers de messages, contrôler des attestations, transcrire des notes vocales — tout cela est traité par des modèles exécutés sur votre serveur, dont le coût marginal est nul. Seules les générations de texte sollicitent le fournisseur payant.

Troisième élément : vous mesurez au lieu d’estimer. L’écran de [suivi de la consommation](/utiliser/administrer/statistiques/) affiche le volume et le coût réels. Et le passage à un modèle hébergé en interne, s’il devient plus économique à votre volume, ne demande aucune migration de données.

Ce qui reste à votre charge : regarder cet écran une fois par mois pendant les premiers mois, et encadrer la fréquence des rapports, qui sont le moyen le plus simple de consommer beaucoup sans s’en apercevoir.
