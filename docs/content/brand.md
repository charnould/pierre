---
title: Identité visuelle
description: Ressources officielles de marque PIERRE — mascottes pixel art 16×16 (Bernard-l’Hermite, Caméléon OTTO, Homard CARL, Flamant Rose PÉPIN et Morse MORSE) en SVG et PNG transparents.
sidebar:
  order: 0
  label: 'Identité visuelle'
---

Les ressources ci-dessous sont fournies en **SVG vectoriel** (`width="512" height="512"`, `viewBox="0 0 16 16"`, un `<path>` par couleur) et en **PNG 512 × 512 px à fond transparent**, toutes générées depuis la même **grille canonique `16 × 16` plein cadre** (`shape-rendering="crispEdges"`, **profil tourné vers la droite**, **lumière haut-gauche**, **sans contour noir** et **encre sombre unifiée `#111827`** pour l’œil `1 × 1`).

## La mascotte PIERRE

Dans la nature, les bernard-l’hermite organisent de véritables **chaînes de relocation collectives** (_vacancy chains_) : dès qu’un abri plus grand se libère, ils s’alignent du plus grand au plus petit pour échanger leur coquille afin que chacun dispose d’un logement adapté à sa taille. C’est l’emblème de **PIERRE** — un commun numérique pensé pour le mouvement HLM français.

| Aperçu                                        | Variante             | Fichiers                                                   | Usage                                                          |
| --------------------------------------------- | -------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| ![Mascotte PIERRE couleur](/brand/pierre.svg) | **PIERRE (couleur)** | [SVG](/brand/pierre.svg) · [PNG 512 px](/brand/pierre.png) | Usage principal sur fond clair, calcaire (`#f8f1e5`) ou sombre |

## La famille OTTO, CARL, PÉPIN et MORSE

Chaque outil et modèle de l’écosystème dispose de sa propre **mascotte animale** dessinée sur la même grille **`16 × 16`** transparente, avec **sa propre signature chromatique** :

| Aperçu                                                | Outil / Modèle                       | Mascotte & rôle                                                                                                                          | Fichiers                                                 |
| ----------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| ![Mascotte OTTO — Le Caméléon](/brand/otto.svg)       | **[OTTO](/core-data-hlm/otto/)**     | **Le Caméléon** — s’adapte à tous les ERP et voit à 360° (`otto audit`, 7 tables CSV Core Data HLM)                                      | [SVG](/brand/otto.svg) · [PNG 512 px](/brand/otto.png)   |
| ![Mascotte CARL — Le Homard](/brand/carl.svg)         | **[CARL](/core-models-hlm/carl/)**   | **Le Homard** — grosses pinces-outils, qualifie réclamations et prestations travaux en 33 ms (contrat unifié à 11 clés)                  | [SVG](/brand/carl.svg) · [PNG 512 px](/brand/carl.png)   |
| ![Mascotte PÉPIN — Le Flamant Rose](/brand/pepin.svg) | **[PÉPIN](/core-models-hlm/pepin/)** | **Le Flamant Rose** — équilibre parfait du risque et vigilance sereine pour auditer les attestations d’assurance habitation PDF en 50 ms | [SVG](/brand/pepin.svg) · [PNG 512 px](/brand/pepin.png) |
| ![Mascotte MORSE — Le Morse](/brand/morse.svg)        | **[MORSE](/core-models-hlm/morse/)** | **Le Morse** — voix claire du Grand Nord, transcrit les dictées vocales 100 % localement sur CPU sans aucun flux audio sortant           | [SVG](/brand/morse.svg) · [PNG 512 px](/brand/morse.png) |

## Palette PIERRE (Bauhaus Électrique)

La mascotte principale utilise neuf teintes franches, conçues pour rester lisibles sans flou ni contour noir jusqu’en favicon `16 × 16 px` :

| Rôle              | Code hex  | Usage dans le sprite                                              |
| ----------------- | --------- | ----------------------------------------------------------------- |
| Menthe acide      | `#52F2A8` | Crête lumineuse de la coquille                                    |
| Émeraude          | `#18C785` | Bandes hautes de la coquille                                      |
| Bleu électrique   | `#1A5CFF` | Corps central de la coquille                                      |
| Cobalt profond    | `#102A78` | Ombre et structure de la coquille                                 |
| Cyan spirale      | `#47D6FF` | Reflet intérieur de la spirale                                    |
| Jaune cadmium     | `#FFE66D` | Collerette / ouverture de la coquille                             |
| Mandarine         | `#FF7D54` | Pince levée et rehauts de l’habitant                              |
| Corail-magenta    | `#FF2E63` | Corps principal de l’habitant                                     |
| Carmin profond    | `#9E113A` | Pattes et ombre basse                                             |
| Tuile macOS / iOS | `#F8F1E5` | Fond pierre calcaire uniforme (`.icns` et `apple-touch-icon.png`) |

## Règles d’usage

- **Conserver la grille nette** : préserver `shape-rendering="crispEdges"` sur les SVG, afficher uniquement à un **multiple entier de `16 px`** (`16`, `32`, `48`, `64 px`…) pour éviter toute irrégularité de grille, et éviter tout flou, ombre néon ou arrondi ajouté sur les pixels.
- **Respecter la grammaire plein cadre `16 × 16`** : tous les sprites remplissent exactement le repère `0..16 × 0..16` (profil tourné vers la droite, lumière haut-gauche, encre œil `#111827`) ; ne pas étirer, pivoter ni recadrer les sprites.
- **Porter la marge côté conteneur** : les SVG maîtres n’embarquent aucune marge interne ; laisser la marge autour du dessin dans le conteneur ou la tuile (ex. tuile macOS `640 / 824 px`, `apple-touch-icon` `144 / 180 px`, ou espacement CSS).
- **Privilégier le fond transparent** : sur un OS qui impose une tuile pleine (macOS Tahoe `.icns`, iOS `apple-touch-icon.png`), utiliser le fond pierre calcaire `#F8F1E5` ou blanc `#FFFFFF`.
