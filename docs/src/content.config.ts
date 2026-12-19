import { docsCollection, partialsCollection } from '@cloudflare/nimbus-docs/content'
// `z` re-exported from `astro:content` is deprecated; import it from
// `astro/zod` (the pattern nimbus-docs' own schema helpers document).
import { z } from 'astro/zod'
import { defineCollection } from 'astro:content'

const audienceField = {
  // Nimbus docs are agent-friendly by default. Set `audience: human`
  // to flag a page that's written primarily for human readers.
  audience: z.literal('human').optional()
}

export const collections = {
  docs: defineCollection(docsCollection({ schemaFields: audienceField })),
  manuel: defineCollection(docsCollection({ base: 'manuel', schemaFields: audienceField })),
  'core-data-hlm': defineCollection(
    docsCollection({ base: 'core-data-hlm', schemaFields: audienceField })
  ),
  'core-models-hlm': defineCollection(
    docsCollection({ base: 'core-models-hlm', schemaFields: audienceField })
  ),
  'core-intelligence-hlm': defineCollection(
    docsCollection({ base: 'core-intelligence-hlm', schemaFields: audienceField })
  ),
  installation: defineCollection(
    docsCollection({ base: 'installation', schemaFields: audienceField })
  ),
  articles: defineCollection(docsCollection({ base: 'articles', schemaFields: audienceField })),
  changelog: defineCollection(
    docsCollection({
      base: 'changelog',
      schemaFields: {
        date: z.coerce.date({
          error: (iss) =>
            iss.input === undefined
              ? 'Champ "date" requis dans le frontmatter du changelog (ex. 2026-11-01).'
              : '"date" doit être une date valide (ex. 2026-11-01).'
        }),
        version: z.string().optional(),
        tags: z.array(z.string()).default([])
      },
      markdownFields: ['date', 'tags']
    })
  ),
  partials: defineCollection(partialsCollection())
}
