import type { AuthContext } from '../../utils/authenticate-user'
import { send } from '../../utils/channels/index'
import { ChannelError } from '../../utils/channels/types'
import { normalizeEmail } from '../../utils/contacts'
import { moduleEmailFrom } from '../../utils/setup-store'

export async function sendTestEmail(c: AuthContext) {
  const user = c.get('user')
  const destinataire = normalizeEmail(user.email)
  if (destinataire.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Email invalide' } }, 400)
  }
  const from = moduleEmailFrom('tickets') ?? moduleEmailFrom('repayment')
  if (!from) {
    return c.json(
      {
        error: {
          code: 'not_configured',
          message: 'adresse d’expédition manquante'
        }
      },
      503
    )
  }
  try {
    await send({
      channel: 'email',
      from,
      to: destinataire.value,
      subject: 'Email de test',
      text: 'Ceci est un email de test.'
    })
  } catch (error) {
    if (!(error instanceof ChannelError)) console.error('[post.email.test]', error)
    const status = error instanceof ChannelError && error.status === 503 ? 503 : 502
    return c.json(
      {
        error: {
          code: error instanceof ChannelError ? error.code : 'provider_unavailable',
          message: error instanceof Error ? error.message : 'Échec de l’envoi email'
        }
      },
      status
    )
  }
  return c.json({ data: { sent: true } })
}
