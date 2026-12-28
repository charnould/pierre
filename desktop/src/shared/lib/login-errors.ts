import type { UserPrincipal } from '@pierre/shared/users'

export type LoginErrorCode =
  | 'invalid_credentials'
  | 'rate_limited'
  | 'session_expired'
  | 'network_error'
  | 'invalid_response'
  | 'server_error'
  | 'api_unavailable'

export type LoginResult =
  { ok: true; user: UserPrincipal } | { ok: false; message?: LoginErrorCode | (string & {}) }

export type LoginField = 'url' | 'email' | 'password'
export type LoginFieldErrors = Partial<Record<LoginField, string>>

export const LOGIN_REQUIRED_LABEL = 'Champ obligatoire.'
export const LOGIN_INVALID_URL_LABEL = 'URL invalide. Exemple : http://localhost:3000'

const ERROR_LABELS: Record<LoginErrorCode, string> = {
  invalid_credentials: 'Email ou mot de passe incorrect.',
  rate_limited: 'Trop de tentatives. Réessayez dans quelques instants.',
  session_expired: 'Votre session a expiré. Reconnectez-vous.',
  network_error: 'Impossible de joindre ce serveur.',
  invalid_response: 'Impossible de joindre ce serveur.',
  server_error: 'Impossible de joindre ce serveur.',
  api_unavailable: 'Impossible de joindre ce serveur.'
}

export function connectionFieldInvalid(field: LoginField, errors: LoginFieldErrors): boolean {
  return Boolean(errors[field])
}

export function validateLoginFields(input: {
  url: string
  email: string
  password: string
}): LoginFieldErrors {
  const url = input.url.trim()
  return {
    ...(!url
      ? { url: LOGIN_REQUIRED_LABEL }
      : !URL.canParse(url)
        ? { url: LOGIN_INVALID_URL_LABEL }
        : {}),
    ...(!input.email.trim() ? { email: LOGIN_REQUIRED_LABEL } : {}),
    ...(!input.password ? { password: LOGIN_REQUIRED_LABEL } : {})
  }
}

export function loginFieldErrorsFromCode(code?: LoginErrorCode | (string & {})): LoginFieldErrors {
  const label = loginErrorLabel(code)
  return !code || code === 'invalid_credentials' || code === 'rate_limited'
    ? { password: label }
    : { url: label }
}

export function loginErrorLabel(message?: string): string {
  if (!message) return 'Identifiant ou mot de passe incorrect.'
  return Object.hasOwn(ERROR_LABELS, message)
    ? ERROR_LABELS[message as LoginErrorCode]
    : `Erreur de connexion (${message}).`
}
