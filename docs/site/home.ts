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
    title: 'Répondre aux réclamations',
    href: '/manuel/11-reclamations/',
    description: () =>
      'Traitement par paniers, qualification locale par CARL, tiroir dossier, rédaction assistée et actions en lot.'
  },
  {
    title: 'Piloter les impayés',
    href: '/manuel/12-impayes/',
    description: () =>
      'Suivi par phase, détection des coupures d’APL, relances graduées, diagnostic social et plans d’apurement.'
  },
  {
    title: 'Piloter la relocation',
    description: () =>
      'Coordination des départs, des bons de travaux et de la remise en état jusqu’à la prochaine entrée.'
  },
  {
    title: 'Renouveler les assurances',
    description: (href) =>
      `Suivi des échéances, audit automatique des attestations PDF par <a href="${href('/core-models-hlm/pepin/')}">PÉPIN</a> en 50 ms et relances graduées.`
  },
  {
    title: 'Obtenir une synthèse 360°',
    href: '/manuel/15-synthese/',
    description: () =>
      'Briefing consolidé avant rendez-vous ou appel sur un bail, un locataire, un lot ou un bâtiment.'
  },
  {
    title: 'Agents conversationnels',
    href: '/manuel/10-discuter/',
    description: (href) =>
      `Assistants internes spécialisés et <a href="${href('/manuel/23-admin-chatbot/')}">chatbot public</a> pour les locataires, adossés à votre encyclopédie.`
  },
  {
    title: 'Contacter par lots',
    href: '/manuel/14-contacter-par-lots/',
    description: () =>
      'Campagnes multicanal avec repli automatique (RCS → SMS → email → courrier ou recommandé) et aperçu par dossier.'
  },
  {
    title: 'Créer des automatisations',
    href: '/manuel/13-automatisations/',
    description: () =>
      'Contrôles et rapports périodiques exécutés par l’agent et diffusés en notification aux équipes concernées.'
  },
  {
    title: 'Collecter des données',
    description: () =>
      'Formulaires publics sécurisés (<code>/repondre</code>) pour recueillir réponses et justificatifs locataires sans portail lourd.'
  }
]

const HOME_UPCOMING_MODULES: readonly HomeModule[] = [
  {
    title: 'Piloter les attributions',
    tag: 'À venir',
    description: () =>
      'Instruction des candidatures, visites, préparation des séances CALEOL et suivi des décisions.'
  },
  {
    title: 'Piloter les ventes',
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
    label: 'de licence logicielle pour un bailleur social (open code, sans coût par utilisateur)'
  },
  {
    value: '0,18–0,46 €',
    label: 'par logement et par an tout compris (serveur, IA et canaux sur 10 000 logements)'
  },
  {
    value: '33–50 ms',
    label: 'pour qualifier un message ou auditer une attestation PDF en local sur CPU, sans GPU'
  },
  {
    value: '49/50',
    label: 'au benchmark open source OTTO-bench en « Zéro documentation » sur Core Data HLM'
  }
] as const

const HOME_CARDS = [
  {
    title: 'Manuel utilisateur',
    href: '/manuel/',
    description:
      'Prendre en main l’application Desktop : réclamations, impayés, synthèses, automatisations et administration.'
  },
  {
    title: 'Core Data HLM',
    href: '/core-data-hlm/',
    description:
      'Le standard ouvert de 7 tables CSV + manifeste JSON, l’outil ETL otto et le benchmark OTTO-bench.'
  },
  {
    title: 'Core Models HLM',
    href: '/core-models-hlm/',
    description:
      'Modèles open-weight, frugaux et sans GPU : CARL (réclamations & travaux, 33 ms), PÉPIN (assurances PDF, 50 ms) et MORSE (transcription vocale locale).'
  },
  {
    title: 'Core Intelligence HLM',
    href: '/core-intelligence-hlm/',
    description:
      'Savoir métier mutualisé : prompts procéduraux, modèles Word/RCS/email, paramétrages et base de connaissances HLM.'
  },
  {
    title: 'Déployer & Exploiter',
    href: '/installation/',
    description:
      'Dossier comité de direction, déploiement serveur en 15 min, canaux BYOP, micro-VMs smolVM et conformité DPO/RGPD.'
  },
  {
    title: 'Manifeste & Articles',
    href: '/articles/',
    description:
      'Manifeste du commun numérique HLM, estimation économique (300 M€/an) et choix d’ingénierie (SQLite et un harnais suffisent).'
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
      <p class="home-kicker">Alpha · Open code</p>
      <h1>Tous les métiers HLM réunis dans une application IA&#8209;First, open code et gratuite.</h1>
      <p>PIERRE rassemble les équipes HLM au sein d’une même interface et place l’intelligence artificielle aux côtés des collaborateurs. Open code, auditable et auto-hébergeable, le logiciel est <strong>gratuit pour tous les bailleurs sociaux</strong> — sans licence ni coût par utilisateur.</p>
      <div class="home-cta">
        <a class="btn btn-primary" href="${href('/installation/')}">Déployer PIERRE →</a>
        <a class="btn btn-secondary" href="${href('/core-models-hlm/carl/')}">Tester CARL en direct</a>
        <a class="home-cta-link" href="${href('/manuel/')}">Ouvrir le manuel utilisateur</a>
      </div>
    </div>

    <figure class="doc-figure home-hero-figure">
      <img src="${href('/images/home.png')}" alt="Écran d’accueil de l’application Desktop PIERRE (version alpha)" />
      <figcaption>Le point de départ de PIERRE (alpha) — portes métier et suivi quotidien.</figcaption>
    </figure>

    <article class="prose home-prose home-intro">
      <h2>Une seule application, tous les métiers</h2>
      <p>On ne greffe pas un chatbot sur vingt logiciels accumulés depuis vingt ans. PIERRE réunit les métiers du bailleur dans un même poste de travail, sur un principe constant : <strong>« Human + IA : side-by-side »</strong>. L’agent instruit les dossiers, croise les faits et prépare les réponses selon vos règles ; le collaborateur relit, arbitre et valide.</p>
      <p><strong>L’évident y est intégré nativement</strong> : collaboration, mentions, tâches, MORSE (transcription vocale locale), SMS/RCS, emails, courriers postaux (avec ou sans recommandé) et signature électronique fonctionnent de concert dès le premier jour, sans module payant ni ressaisie — voir le <a href="${href('/manuel/')}">manuel utilisateur</a> et les <a href="${href('/installation/deployer/canaux/')}">canaux BYOP</a>.</p>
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
      <h2>De votre ERP à tout votre SI : quatre briques ouvertes</h2>
      <p class="home-section-lead">L’application repose sur une boucle complète et réversible : normaliser vos exports ERP, qualifier textes et pièces sur CPU, exécuter vos procédures métier sous contrôle humain, puis rendre toutes les données enrichies au reste de votre système d’information.</p>

      <h3>1. Des exports ERP bruts à un langage commun</h3>
      <p>L’IA HLM ne commence pas par des modèles plus intelligents, mais par de meilleures données. <a href="${href('/core-data-hlm/')}"><strong>Core Data HLM</strong></a> réduit les réalités d’un bailleur à sept fichiers CSV en français explicite, intelligibles sans dictionnaire caché par un collaborateur comme par n’importe quel agent — une capacité mesurée à <strong>49/50</strong> sur <a href="${href('/core-data-hlm/otto-bench/')}"><code>OTTO-bench</code></a> en « Zéro documentation ».</p>
      <p><img class="inline-mascot" src="${href('/brand/otto.svg')}" width="16" height="16" alt="" aria-hidden="true" /><a href="${href('/core-data-hlm/otto/')}"><strong><code>OTTO</code></strong></a>, outil ETL open source exécuté intégralement en local, audite (<code>otto audit</code>), normalise (<code>otto build</code>) et livre (<code>otto push</code>) vos exports hétérogènes vers PIERRE ou tout autre environnement agentique. Deux fichiers suffisent pour démarrer (<a href="${href('/core-data-hlm/premier-export/')}"><code>patrimoine</code> et <code>baux</code></a>), avec l’option <code>--no-pii</code> pour tester sans aucune donnée nominative.</p>
    </article>

    <div class="home-plate">${ottoPlate}</div>

    <article class="prose home-prose">
      <h3>2. Des modèles spécialisés sur CPU, à coût nul</h3>
      <p>Solliciter une IA-frontière pour classer des dizaines de milliers de réclamations, de bons de travaux ou d’attestations PDF serait lent, onéreux et instable d’un jour à l’autre. <a href="${href('/core-models-hlm/')}"><strong>Core Models HLM</strong></a> privilégie des modèles open-weight, compacts et souverains, exécutés localement sur le processeur de votre serveur, sans GPU ni appel externe.</p>
      <p><img class="inline-mascot" src="${href('/brand/carl.svg')}" width="16" height="16" alt="" aria-hidden="true" /><a href="${href('/core-models-hlm/carl/')}"><strong>CARL</strong></a> qualifie messages entrants et prestations travaux en 33 ms dans un contrat unifié à 11 clés ; <img class="inline-mascot" src="${href('/brand/pepin.svg')}" width="16" height="16" alt="" aria-hidden="true" /><a href="${href('/core-models-hlm/pepin/')}"><strong>PÉPIN</strong></a> audite les attestations d’assurance habitation PDF en 50 ms sur 5 contrôles ; <img class="inline-mascot" src="${href('/brand/morse.svg')}" width="16" height="16" alt="" aria-hidden="true" /><a href="${href('/core-models-hlm/morse/')}"><strong>MORSE</strong></a> transcrit les notes vocales en mémoire sans aucun flux audio sortant.</p>
    </article>

    <div class="home-plate">${modelsPlate}</div>

    <article class="prose home-prose">
      <h3>3. Le savoir-faire HLM, adaptable sans code</h3>
      <p>Les faits et les signaux ne suffisent pas : une IA utile doit connaître les procédures, les vérifications et le ton de votre organisme. <a href="${href('/core-intelligence-hlm/')}"><strong>Core Intelligence HLM</strong></a> mutualise sous licence ouverte (CC BY 4.0) ce savoir-faire opérationnel afin de guider l’agent dans chaque dossier, en s’en tenant aux faits constatés et sans jamais rien inventer.</p>
      <p>Une <a href="${href('/core-intelligence-hlm/ressources/base-connaissances/')}">base réglementaire partagée</a>, des <a href="${href('/core-intelligence-hlm/prompts/')}">prompts procéduraux</a> en français contrôlé (synthèse 360°, impayés, réclamations), des <a href="${href('/core-intelligence-hlm/ressources/modeles-documents/')}">modèles Word, RCS et email</a> et des <a href="${href('/core-intelligence-hlm/ressources/parametrages/')}">paramétrages de démarrage</a> sont prêts dès le premier jour et s’ajustent en français ordinaire, sans développement informatique, avec relecture humaine systématique avant toute exécution.</p>
    </article>

    <div class="home-plate">${intelPlate}</div>

    <article class="prose home-prose">
      <h3>4. Zéro silo : tout ressort vers votre SI</h3>
      <p>PIERRE ne substitue pas un nouveau verrou à l’ancien : il déverrouille votre ERP historique pour tout le reste de votre système d’information. Tout ce que vos équipes et les modèles enrichissent et valident au quotidien — baux, qualifications CARL, journal des activités, courriers et pièces — reste immédiatement consommable librement.</p>
      <p><img class="inline-mascot" src="${href('/brand/otto.svg')}" width="16" height="16" alt="" aria-hidden="true" />En miroir d’<code>otto push</code>, l’<strong>API ouverte <code>/otto</code></strong> (JSON, CSV, PDF streamés) et le client <a href="${href('/core-data-hlm/otto/')}"><strong><code>otto pull</code></strong></a> (miroir <code>.sqlite</code> ou dossier CSV incrémental) alimentent Power BI, GED, portails, automatisations et ERP historique sur la même réalité à jour, sans connecteur propriétaire (<a href="${href('/installation/deployer/erp-otto/')}">voir l’intégration ERP</a>).</p>
    </article>

    <div class="home-plate">${pullPlate}</div>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>Sobriété d’ingénierie et souveraineté par conception</h2>
    </article>

    <div class="home-facts">${factsHtml}</div>

    <article class="prose home-prose">
      <p><strong>Un seul serveur Linux suffit.</strong> Rapportés à l’échelle d’un organisme HLM, les volumes et la latence ne justifient ni infrastructure distribuée, ni base vectorielle, ni GPU obligatoire : un fichier SQLite et un harnais agentique offrent davantage de robustesse, d’auditabilité et de maîtrise budgétaire (<a href="${href('/articles/2026-05-27-rag-sqlite/')}">lire le retour d’ingénierie</a>).</p>
      <p><strong>Souveraineté graduée jusqu’au 100 % local.</strong> Chaque bailleur choisit son hébergement et son modèle d’IA en mode BYOK — cloud européen (Mistral), cloud international ou inférence 100 % locale sur GPU interne (<a href="${href('/installation/decider/souverainete/')}">quatre paliers de souveraineté</a>). Les 8 colonnes directement identifiantes sont physiquement exclues avant tout appel IA (<code>shared/pii.ts</code>), chaque conversation tourne dans une micro-VM jetable (<code>smolVM</code>), les échanges imposent TLS 1.3 hybride post-quantique, et l’architecture a fait l’objet d’une <strong>AIPD conduite avec <a href="https://www.granddijonhabitat.fr/" target="_blank" rel="noopener">Grand Dijon Habitat</a></strong> (<a href="${href('/installation/decider/couts/')}">coûts &amp; budget</a> · <a href="${href('/installation/decider/securite-rgpd/')}">sécurité, DPO &amp; RGPD</a>).</p>
    </article>
  </section>

  <section class="home-section">
    <article class="prose home-prose">
      <h2>Construire un commun numérique pour le mouvement HLM</h2>
      <p>Le mouvement HLM consacre chaque année près de <strong>300 millions d’euros</strong> à ses applications métier — six milliards sur vingt ans au rythme actuel (<a href="${href('/articles/2026-08-19-300m-for-it/')}">voir l’estimation sourcée</a>) — sans satisfaire ni les locataires, ni les équipes de terrain, ni les directions informatiques. Depuis 1853, le mouvement bâtit des communs immobiliers ; il peut désormais bâtir ses communs numériques et faire du logiciel un actif partagé plutôt qu’une dépendance éditeur.</p>
      <p>Publié en open code, gratuit pour tous les bailleurs sociaux, financé par contributions libres et ouvert à une gouvernance collective à inventer avec le secteur, PIERRE se co-construit aujourd’hui avec <a href="https://www.granddijonhabitat.fr/" target="_blank" rel="noopener">Grand Dijon Habitat</a>. Parce que l’époque est au <em>build</em>.</p>
      <p class="home-more-link"><a href="${href('/articles/commun-numerique/')}">Lire le manifeste complet : Construire un commun numérique pour le mouvement HLM →</a></p>
    </article>
  </section>

  <section id="co-construction" class="home-section">
    <article class="prose home-prose">
      <h2>Éprouver PIERRE dès aujourd’hui</h2>

      <aside class="alert alert-caution">
        <p class="alert-title">Statut pré-production</p>
        <p>PIERRE est actuellement en version alpha et n’est pas encore prêt pour un déploiement en production ; la mise en production est prévue dans quelques semaines.</p>
      </aside>
    </article>

    <div class="home-paths">
      <div class="home-path">
        <span class="home-path-step">5 minutes · Sans ERP</span>
        <h3 class="home-path-title">Tester immédiatement</h3>
        <p class="home-path-desc">Générez le bailleur fictif <em>Habitat Côte-d’Or</em> avec <code>otto demo</code> (<a href="${href('/core-data-hlm/')}">Core Data HLM</a>) ou qualifiez vos propres messages dans le <a href="${href('/core-models-hlm/carl/')}">banc de test CARL</a>.</p>
      </div>
      <div class="home-path">
        <span class="home-path-step">1 à 2 semaines · Pilote</span>
        <h3 class="home-path-title">Déployer chez vous</h3>
        <p class="home-path-desc">Préparez le comité avec le <a href="${href('/installation/decider/')}">dossier de décision</a>, installez le <a href="${href('/installation/deployer/serveur/')}">serveur Linux</a> en 15 minutes et chargez deux CSV (<code>patrimoine</code> + <code>baux</code>, option <code>--no-pii</code>).</p>
      </div>
      <div class="home-path">
        <span class="home-path-step">Co-construction</span>
        <h3 class="home-path-title">Rejoindre le commun</h3>
        <p class="home-path-desc">Démonstration, cadrage, hébergement, paramétrage, formation ou contribution au socle ouvert avec votre organisme : <a href="mailto:charnould@pierre-ia.org">charnould@pierre-ia.org</a>.</p>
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
