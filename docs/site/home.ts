import { join } from 'node:path'

import { renderHtmlShell, SITE } from './layout'
import { withBase } from './markdown'

const PLATES_DIR = join(import.meta.dir, 'plates')

type HomeModule = {
  title: string
  href?: string
  tag?: string
  description: (href: (path: string) => string) => string
}

const HOME_ALPHA_MODULES: readonly HomeModule[] = [
  {
    title: 'Réclamations',
    href: '/utiliser/reclamations/',
    description: () =>
      'Traitement par paniers, qualification automatique du message entrant, dossier complet du locataire, rédaction assistée et actions en lot.'
  },
  {
    title: 'Impayés',
    href: '/utiliser/impayes/',
    description: () =>
      'Suivi par phase, détection des coupures d’aide au logement, relances graduées, diagnostic social et plans d’apurement.'
  },
  {
    title: 'Relocation',
    href: '/utiliser/relocation/',
    description: () =>
      'Coordination des départs, des bons de travaux et de la remise en état jusqu’à la prochaine entrée.'
  },
  {
    title: 'Assurances',
    href: '/utiliser/assurances/',
    description: () =>
      'Suivi des échéances, contrôle automatique des attestations sur votre serveur et relances graduées.'
  },
  {
    title: 'Dossiers',
    href: '/utiliser/dossiers/',
    description: () =>
      'Point consolidé avant un rendez-vous ou un appel, sur un bail, un locataire, un lot ou un bâtiment.'
  },
  {
    title: 'Discuter avec un assistant',
    href: '/utiliser/discuter/',
    description: (href) =>
      `Assistants internes spécialisés et <a href="${href('/utiliser/administrer/agents/')}">assistant public pour les locataires</a>, adossés à vos propres procédures.`
  },
  {
    title: 'Campagnes',
    href: '/utiliser/campagnes/',
    description: () =>
      'Campagnes multicanal avec repli automatique d’un canal sur l’autre, et aperçu dossier par dossier avant envoi.'
  },
  {
    title: 'Rapports',
    href: '/utiliser/rapports/',
    description: () =>
      'Contrôles et rapports périodiques exécutés seuls, puis diffusés en notification aux équipes concernées.'
  },
  {
    title: 'Formulaires',
    description: () =>
      'Formulaires publics sécurisés pour recueillir réponses et justificatifs des locataires, candidats, prestataires et tiers, sans portail lourd.'
  }
]

const HOME_UPCOMING_MODULES: readonly HomeModule[] = [
  {
    title: 'Attributions',
    tag: 'À venir',
    description: () =>
      'Instruction des candidatures, visites, préparation des séances d’attribution et suivi des décisions.'
  },
  {
    title: 'Ventes',
    tag: 'À venir',
    description: () =>
      'Suivi des dossiers d’accession sociale et de vente HLM, de la mise en vente jusqu’à la signature.'
  },
  {
    title: 'La suite, en co-construction',
    tag: 'Commun',
    description: () =>
      'Les prochains modules sont priorisés et construits avec les bailleurs contributeurs (<a href="#co-construction">rejoindre la co-construction</a>).'
  }
]

const HOME_FACTS = [
  {
    value: '0 €',
    label:
      'pour un organisme qui installe PIERRE pour sa propre activité, sans coût par utilisateur'
  },
  {
    value: '~0,40 €',
    label:
      'par logement et par an pour PIERRE — serveur et intelligence artificielle — sur 10 000 logements'
  },
  {
    value: '20 ms',
    label:
      'pour la première recherche universelle d’un locataire, index compris, mesurée le 1ᵉʳ janvier 2027 sur Pierre Habitat (510 logements)'
  },
  {
    value: '2 ms',
    label:
      'médiane des recherches suivantes, une fois l’index en mémoire, sur le même parc fictif de 510 logements'
  },
  {
    value: '30–50 ms',
    label:
      'pour qualifier un message ou contrôler une attestation sur le processeur du serveur, sans carte graphique'
  },
  {
    value: '48–50/50',
    label: 'au banc d’essai ouvert OTTO-bench, selon le modèle et la documentation fournie'
  },
  {
    value: '15 min',
    label: 'pour installer le serveur Linux en auto-hébergement, hors commande de la machine'
  },
  {
    value: '1',
    label:
      'fichier SQLite pour tout l’état opérationnel de l’instance, sauvegarde et restauration comprises'
  }
] as const

const HOME_CARDS = [
  {
    title: 'Comprendre',
    href: '/comprendre/',
    description:
      'Ce que PIERRE change au travail des équipes, ce qu’il ne fait pas, le manifeste et ce que la licence autorise.'
  },
  {
    title: 'Décider',
    href: '/decider/',
    description:
      'Le dossier de comité : souveraineté, budget complet, sécurité et RGPD, choix du modèle d’intelligence artificielle.'
  },
  {
    title: 'Installer',
    href: '/installer/',
    description:
      'Serveur Linux, application de bureau, échanges avec votre progiciel, canaux locataires, sauvegardes et exploitation.'
  },
  {
    title: 'Utiliser',
    href: '/utiliser/',
    description:
      'Le manuel des équipes : réclamations, impayés, synthèses, campagnes, rapports et administration fonctionnelle.'
  },
  {
    title: 'Les communs',
    href: '/communs/',
    description:
      'Le standard de données, les modèles spécialisés et le savoir-faire métier mutualisé, publiés sous licences ouvertes.'
  }
] as const

export async function renderHomePage(): Promise<string> {
  function href(path: string) {
    return withBase(path, SITE.base)
  }
  const [ottoPlate, modelsPlate, intelPlate, pullPlate] = await Promise.all([
    Bun.file(join(PLATES_DIR, 'otto-plasma-plate.html')).text(),
    Bun.file(join(PLATES_DIR, 'core-models-plasma-plate.html')).text(),
    Bun.file(join(PLATES_DIR, 'core-intelligence-plasma-plate.html')).text(),
    Bun.file(join(PLATES_DIR, 'otto-pull-plate.html')).text()
  ])

  function renderModules(items: readonly HomeModule[]): string {
    return items
      .map((item) => {
        const titleHtml = item.href
          ? `<a class="home-module-link" href="${href(item.href)}">${item.title}</a>`
          : `<span>${item.title}</span>`
        const tagHtml = item.tag ? `<span class="home-module-tag">${item.tag}</span>` : ''
        return `<div class="home-module">
      <div class="home-module-head">
        <span class="home-module-title">${titleHtml}</span>${tagHtml}
      </div>
      <p class="home-module-desc">${item.description(href)}</p>
    </div>`
      })
      .join('')
  }

  const alphaModulesHtml = renderModules(HOME_ALPHA_MODULES)
  const upcomingModulesHtml = renderModules(HOME_UPCOMING_MODULES)

  const factsHtml = HOME_FACTS.map(
    (fact) => `<div class="home-fact">
      <span class="home-fact-value">${fact.value}</span>
      <span class="home-fact-label">${fact.label}</span>
    </div>`
  ).join('')

  const cardsHtml = HOME_CARDS.map(
    (card) => `<a class="home-card" href="${href(card.href)}">
      <span class="home-card-title">${card.title}</span>
      <span class="home-card-desc">${card.description}</span>
    </a>`
  ).join('')

  return renderHtmlShell({
    title: `${SITE.title} — Documentation`,
    description: SITE.description,
    canonical: `${SITE.url}${href('/')}`,
    markdownHref: href('/llms.txt'),
    currentUrl: '/',
    showMenu: false,
    extraScripts: ['/assets/home.js'],
    body: `<main id="main-content" class="home-main">
  <section class="home-hero">
    <div class="home-hero-copy">
      <p class="home-kicker">Alpha · Code ouvert et auditable</p>
      <h1>Tous les métiers HLM réunis dans seule application IA-First, open code et gratuite.</h1>
      <p>PIERRE rassemble les équipes d’un bailleur dans une même interface et place l’intelligence artificielle à côté du collaborateur : elle instruit les dossiers et prépare les réponses, il relit, arbitre et valide. Le code est auditable et l’application s’héberge chez vous — <strong>sans licence ni coût par utilisateur</strong>.</p>
      <div class="home-cta">
        <a class="btn btn-primary" href="${href('/comprendre/')}">Comprendre PIERRE →</a>
        <a class="home-cta-link" href="${href('/decider/')}">Ouvrir le dossier de comité</a>
      </div>
    </div>

    <figure class="doc-figure home-hero-figure">
      <img src="${href('/images/home.png')}" alt="Écran d’accueil de l’application PIERRE (version alpha)" />
    </figure>

    <article class="prose home-prose home-intro">
      <h2>Une seule application, tous les métiers</h2>
      <p>On ne greffe une intelligence artificielle sur vingt logiciels accumulés depuis vingt ans. PIERRE réunit les métiers du mouvement HLM dans un même poste de travail, où l’IA instruit les dossiers, croise les faits et prépare les réponses selon vos règles, sous validation humaine systématique.</p>
      <p><strong>L’évident y est intégré nativement</strong> : collaboration, mentions, tâches, notes vocales transcrites sur votre serveur, RCS/SMS, courriels, courriers postaux avec ou sans recommandé et signature électronique fonctionnent de concert dès le premier jour, sans module payant ni ressaisie.</p>
      <p class="home-more-link"><a href="${href('/comprendre/')}">Ce que PIERRE change, et ce qu’il ne fait pas →</a></p>
    </article>

    <div class="home-modules-group">
      <p class="home-modules-label">En cours · Version alpha</p>
      <div class="home-modules">${alphaModulesHtml}</div>
    </div>

    <div class="home-modules-group home-modules-group--upcoming">
      <p class="home-modules-label">À venir</p>
      <div class="home-modules home-modules--upcoming">${upcomingModulesHtml}</div>
    </div>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>De votre progiciel à tout votre système d’information</h2>
      <p class="home-section-lead">L’application repose sur une boucle complète et réversible : normaliser vos exports, qualifier textes et pièces sur votre propre serveur, exécuter vos procédures métier sous contrôle humain, puis rendre toutes les données enrichies au reste de votre système d’information. Trois de ces quatre briques sont des <a href="${href('/communs/')}">communs ouverts</a>, réutilisables sans PIERRE.</p>

      <h3>1. D'un export brut à un langage commun</h3>
      <p>L’IA HLM ne commence pas par des modèles plus intelligents, mais par de meilleures données. <a href="${href('/core-data-hlm/')}"><strong>Core Data HLM</strong></a> réduit les réalités d’un bailleur à sept fichiers en français explicite, intelligibles sans dictionnaire caché par un collaborateur comme par n’importe quel agent — une lisibilité mesurée sur <a href="${href('/core-data-hlm/otto-bench/')}">un banc d’essai ouvert de 50 questions métier</a>.</p>
      <p>L’outil d’extraction (OTTO) qui l’accompagne s’exécute intégralement chez vous : il audite, normalise et livre vos exports hétérogènes vers PIERRE ou vers tout autre environnement. <a href="${href('/core-data-hlm/premier-export/')}">Deux fichiers suffisent pour démarrer</a>, avec une option pour tester sans aucune donnée nominative.</p>
    </article>

    <div class="home-plate">${ottoPlate}</div>

    <article class="prose home-prose">
      <h3>2. Des modèles spécialisés sur votre serveur</h3>
      <p>Solliciter un LLM-frontière pour classer des dizaines de milliers de réclamations, de bons de travaux ou d’attestations serait lent, onéreux et instable d’un jour à l’autre. <a href="${href('/core-models-hlm/')}"><strong>Core Models HLM</strong></a> privilégie des modèles compacts et spécialisés, exécutés localement sur le processeur de votre serveur, sans carte graphique ni appel externe.</p>
      <p>Ils qualifient les messages entrants et les prestations de travaux, contrôlent les attestations d’assurance habitation et transcrivent les notes vocales sans qu’aucun flux audio ne sorte. Le modèle de langage que vous choisissez intervient ensuite, pour raisonner sur le dossier et rédiger.</p>
    </article>

    <div class="home-plate">${modelsPlate}</div>

    <article class="prose home-prose">
      <h3>3. Le savoir-faire HLM, adaptable sans code</h3>
      <p>Les faits et les signaux ne suffisent pas : une IA utile doit connaître les procédures, les vérifications et le ton de votre organisme. <a href="${href('/core-intelligence-hlm/')}"><strong>Core Intelligence HLM</strong></a> mutualise ce savoir-faire opérationnel afin de guider l’agent dans chaque dossier, en s’en tenant aux faits constatés.</p>
      <p>Une base réglementaire partagée, des méthodes d’instruction rédigées en français, des modèles de courriers et de messages et des paramétrages de démarrage sont prêts dès le premier jour et s’ajustent sans développement informatique, avec relecture humaine systématique avant toute exécution.</p>
    </article>

    <div class="home-plate">${intelPlate}</div>

    <article class="prose home-prose">
      <h3>4. Zéro silo : tout ressort vers votre système d’information</h3>
      <p>PIERRE ne substitue pas un nouveau verrou à l’ancien : il déverrouille votre progiciel historique pour tout le reste de votre système d’information. Baux, qualifications, journal des activités, courriers et pièces restent immédiatement consommables, sans connecteur propriétaire.</p>
      <p>Une interface de programmation ouverte et un client de récupération alimentent outils de pilotage, gestion documentaire, portails et rapports sur la même réalité à jour, et acquittent les réponses renvoyées à votre progiciel pour qu’elles ne repartent pas deux fois (<a href="${href('/installer/erp-otto/')}">voir l’intégration</a>).</p>
    </article>

    <div class="home-plate">${pullPlate}</div>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>Sobriété d’ingénierie et souveraineté par conception</h2>
    </article>

    <div class="home-facts">${factsHtml}</div>

    <article class="prose home-prose">
      <p><strong>Un seul serveur Linux suffit.</strong> Rapportés à l’échelle d’un organisme HLM, les volumes et la latence ne justifient ni infrastructure distribuée, ni base vectorielle, ni carte graphique obligatoire : une base SQLite et un harnais agentique offrent davantage de robustesse, d’auditabilité et de maîtrise budgétaire (<a href="${href('/installer/sqlite-et-harnais/')}">lire le retour d’ingénierie</a>).</p>
      <p><strong>Souveraineté graduée jusqu’au 100 % local.</strong> Chaque bailleur choisit son hébergement et son fournisseur d’intelligence artificielle, du cloud européen à une inférence entièrement hébergée sur son propre matériel, sans aucun flux sortant (<a href="${href('/decider/souverainete/')}">quatre paliers de souveraineté</a>). Les informations qui identifient directement un locataire sont retirées du dossier avant tout appel au modèle, chaque session de travail s’exécute dans un environnement isolé et jeté après usage, et les échanges imposent un chiffrement résistant aux futurs ordinateurs quantiques (<a href="${href('/decider/couts/')}">coûts &amp; budget</a> · <a href="${href('/decider/securite-rgpd/')}">sécurité, DPO &amp; RGPD</a>).</p>
    </article>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>Construire un commun numérique pour le mouvement HLM</h2>
      <p>Le mouvement HLM consacre chaque année environ <strong>300 millions d’euros</strong> à ses applications métier — plus de cinq milliards sur les vingt dernières années (<a href="${href('/comprendre/300-millions/')}">voir l’estimation sourcée</a>) — sans que les locataires, les équipes de terrain, les directions informatiques ou les directions générales s’en déclarent satisfaits. Le mouvement bâtit des communs immobiliers depuis plus d’un siècle et demi ; il peut désormais bâtir ses communs numériques et faire du logiciel un actif partagé plutôt qu’une dépendance.</p>
      <p>Publié en code ouvert, gratuit pour les bailleurs sociaux qui l’utilisent pour leur propre activité, financé par contributions libres et ouvert à une gouvernance collective à inventer avec le mouvement HLM, PIERRE se co-construit aujourd’hui avec <a href="https://www.granddijonhabitat.fr/" target="_blank" rel="noopener">Grand Dijon Habitat</a>.</p>
      <p class="home-more-link"><a href="${href('/comprendre/manifeste/')}">Lire le manifeste complet : construire un commun numérique pour le mouvement HLM →</a></p>
    </article>
  </section>

  <section id="co-construction" class="home-section">
    <article class="prose home-prose">
      <h2>Éprouver PIERRE dès aujourd’hui</h2>

      <aside class="alert alert-caution">
        <p class="alert-title">Statut pré-production</p>
        <p>PIERRE est en version alpha : l’application fonctionne et se déploie. L’ensemble des modules ouverts est en cours de test, y compris sur le terrain. L’avancement module par module est publié dans <a href="${href('/comprendre/etat-du-projet/')}">l’état du projet</a>.</p>
      </aside>
    </article>

    <div class="home-paths">
      <div class="home-path">
        <span class="home-path-step">5 minutes · Sans votre progiciel</span>
        <h3 class="home-path-title">Tester immédiatement</h3>
        <p class="home-path-desc">Générez le bailleur fictif <em>Pierre Habitat</em> et interrogez-le (<a href="${href('/core-data-hlm/')}">Core Data HLM</a>), ou qualifiez vos propres messages dans le <a href="${href('/core-models-hlm/carl/')}">banc de test en direct</a>.</p>
      </div>
      <div class="home-path">
        <span class="home-path-step">1 à 2 semaines · Pilote</span>
        <h3 class="home-path-title">Déployer chez vous</h3>
        <p class="home-path-desc">Préparez le comité avec le <a href="${href('/decider/')}">dossier de décision</a>, installez le <a href="${href('/installer/serveur/')}">serveur Linux</a> puis chargez un premier export, au besoin sans aucune donnée nominative.</p>
      </div>
      <div class="home-path">
        <span class="home-path-step">Co-construction</span>
        <h3 class="home-path-title">Rejoindre le commun</h3>
        <p class="home-path-desc">Démonstration, cadrage, hébergement, paramétrage, formation ou contribution aux communs ouverts avec votre organisme : <a href="mailto:charnould@pierre-ia.org">charnould@pierre-ia.org</a>.</p>
      </div>
    </div>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>Explorer la documentation</h2>
    </article>
    <div class="home-cards">${cardsHtml}</div>
  </section>
</main>`
  })
}
