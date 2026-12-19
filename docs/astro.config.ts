import nimbus, { defineConfig as defineNimbusConfig } from '@cloudflare/nimbus-docs'
import { tableScroll } from '@cloudflare/nimbus-docs/markdown'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

const nimbusConfig = defineNimbusConfig({
  site: 'https://charnould.github.io',
  title: 'PIERRE',
  description:
    'PIERRE — application IA-First open code pour le logement social français, Core Data HLM, Core Models HLM (CARL, MARIO) et Core Intelligence HLM.',
  locale: 'fr',
  github: 'https://github.com/charnould/pierre',
  editPattern: 'https://github.com/charnould/pierre/edit/master/docs/{path}',
  socialImageAlt: 'Documentation PIERRE',
  agents: {
    discovery: false
  },
  sidebar: {
    items: [
      { label: 'Déployer', autogenerate: { collection: 'installation' } },
      { label: 'Core Data HLM', autogenerate: { collection: 'core-data-hlm' } },
      { label: 'Core Models HLM', autogenerate: { collection: 'core-models-hlm' } },
      { label: 'Core Intelligence HLM', autogenerate: { collection: 'core-intelligence-hlm' } },
      { label: 'Manuel utilisateur', autogenerate: { collection: 'manuel' } },
      { label: 'Articles', autogenerate: { collection: 'articles' } }
    ]
  }
})

export default defineConfig({
  base: '/pierre',
  // nimbus:adapter
  output: 'static',
  // Tailwind v4 via its Vite plugin (the integration Astro recommends for
  // Tailwind v4 — replaces the PostCSS plugin, which doesn't build under
  // Astro 7's Vite 8 bundler).
  vite: {
    plugins: [tailwindcss()]
  },
  // Hover-prefetch link targets so full-page navigations feel instant without
  // a client-side router.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover'
  },
  integrations: [
    nimbus(nimbusConfig, {
      rules: {
        'nimbus/frontmatter-shape': 'error',
        'nimbus/internal-link': [
          'error',
          {
            components: [
              { name: 'Card', attr: 'href' },
              { name: 'LinkCard', attr: 'href' },
              { name: 'LinkButton', attr: 'href' }
            ]
          }
        ],
        'nimbus/single-h1': 'error',
        'nimbus/description-required': 'error',
        'nimbus/heading-hierarchy': 'error',
        'nimbus/code-block-lang': 'error',
        'nimbus/duplicate-heading-text': 'error',
        'nimbus/image-ref': 'error',
        'nimbus/bare-url': 'error',
        'nimbus/no-self-host-url': 'error'
      },
      markdown: {
        // Wrap wide tables so they scroll instead of overflowing the page
        // (styled by `.nb-table-scroll` in src/styles/prose.css).
        hastPlugins: [tableScroll()],
        // `## Install {#install}` gives a heading a fixed id. A heading that
        // ends in other `{…}` text, such as `{account_id}` in a .md file, is
        // read as attributes too; remove this to keep it as text.
        features: { headingAttributes: true }
      }
    })
  ]
})
