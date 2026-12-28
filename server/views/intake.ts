import { html, raw } from 'hono/html'

import type { IntakePublicBoot, IntakeRecord } from '../../shared/intakes'
import { INTAKE_CSS, INTAKE_JS } from './assets'
import { htmlPage } from './document'

export function intakePage(params: {
  organizationName: string
  intake: Pick<IntakeRecord, 'config' | 'logoVersion'>
  token: string
  locked: boolean
  speechEnabled: boolean
  initialSubmissionId: string
}) {
  const { organizationName, intake, token, locked, speechEnabled, initialSubmissionId } = params
  const { form } = intake.config
  const actionUrl = `/repondre/${encodeURIComponent(token)}`
  const unlockUrl = `${actionUrl}/unlock`
  const logoUrl = intake.logoVersion ? `${actionUrl}/logo?v=${intake.logoVersion}` : null

  const boot: IntakePublicBoot = locked
    ? {
        title: form.title,
        logoUrl,
        actionUrl,
        unlockUrl,
        locked: true
      }
    : {
        title: form.title,
        logoUrl,
        actionUrl,
        unlockUrl,
        locked: false,
        form,
        speechUrl: speechEnabled ? `${actionUrl}/speech` : null,
        initialSubmissionId
      }
  const bootJson = JSON.stringify(boot).replace(/</g, '\\u003c')

  return htmlPage({
    title: `${form.title} — ${organizationName}`,
    stylesheet: INTAKE_CSS,
    bodyClass: 'bg-background text-foreground',
    head: html`<meta name="robots" content="noindex, nofollow" />
      <script type="module" src="${INTAKE_JS}"></script>`,
    body: html`<script type="application/json" id="intake-data">
        ${raw(bootJson)}
      </script>
      <div id="root"></div>`
  })
}
