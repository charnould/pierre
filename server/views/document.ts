import { html } from 'hono/html'

import { CHAT_CSS } from './assets'

const VIEWPORT =
  'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover'

export function htmlPage(params: {
  title: string
  stylesheet?: string
  bodyClass?: string
  head?: ReturnType<typeof html>
  body: ReturnType<typeof html>
}) {
  return html`<!doctype html>
    <html lang="fr" class="scroll-smooth antialiased">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="${VIEWPORT}" />
        <link rel="icon" href="/branding/icons/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/branding/icons/apple-touch-icon.png" />
        <link rel="stylesheet" href="${params.stylesheet ?? CHAT_CSS}" />
        ${params.head ?? html``}
        <title>${params.title}</title>
      </head>
      <body class="${params.bodyClass ?? ''}">
        ${params.body}
      </body>
    </html>`
}
