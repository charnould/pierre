export type MailevaTarget = 'sandbox' | 'production'

const POSTAL_CITY = /^\d{5}\s+\S/

const HOSTS: Record<MailevaTarget, { auth: string; api: string }> = {
  sandbox: {
    auth: 'https://connexion.sandbox.maileva.net/auth/realms/services/protocol/openid-connect',
    api: 'https://api.sandbox.maileva.net'
  },
  production: {
    auth: 'https://connexion.maileva.com/auth/realms/services/protocol/openid-connect',
    api: 'https://api.maileva.com'
  }
}

export const MAILEVA_PRODUCTS = {
  courrier: '/mail/v3',
  lrar: '/registered_mail/v4',
  lre: '/electronic-qualified-registered-mail/v1',
  ere: '/secured_electronic_mail/v1'
} as const

export type MailevaProduct = keyof typeof MAILEVA_PRODUCTS

export function mailevaHosts(target: MailevaTarget): {
  auth: string
  api: string
} {
  return HOSTS[target]
}

export function mailevaApi(target: MailevaTarget, path: string): string {
  return `${HOSTS[target].api}${path}`
}

export function mailevaTarget(username: string): MailevaTarget | '' {
  const value = username.trim()
  if (!value) return ''
  return value.toLowerCase().startsWith('sandbox.') ? 'sandbox' : 'production'
}

export function mailevaLines(address: string): string[] {
  const raw = address
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
  while (raw.length < 6) raw.push('')
  const lines = raw.slice(0, 6)
  if (lines[5]) return lines
  const filled = lines.filter(Boolean)
  const last = filled.at(-1) ?? ''
  if (!POSTAL_CITY.test(last)) return lines
  return ['', filled[0] ?? '', '', filled.slice(1, -1).join(' '), '', last]
}
