import { staffOwnerKey } from '../../../../shared/access'
import type { AuthContext } from '../../../utils/authenticate-user'
import { abortAutomationRun } from '../../../utils/automations/run'
import { deleteUserAsAdministrator } from '../../../utils/handle-user'
import { destroyVmsForOwner } from '../../../utils/vm-registry'

export async function deleteUser(c: AuthContext) {
  const email = (c.req.param('email') ?? '').trim().toLowerCase()
  const actor = c.get('user')
  const deleted = await deleteUserAsAdministrator(actor.email, email)
  if (!deleted.ok) {
    const messages = {
      user_not_found: 'Utilisateur introuvable.',
      cannot_demote_self: 'Vous ne pouvez pas retirer votre propre accès administrateur.',
      cannot_delete_self: 'Vous ne pouvez pas supprimer votre propre compte.',
      last_administrator: 'Le dernier administrateur ne peut pas être supprimé.'
    }
    return c.json(
      { error: { code: deleted.code, message: messages[deleted.code] } },
      deleted.code === 'user_not_found' ? 404 : 409
    )
  }
  for (const id of deleted.runningAutomationIds) {
    abortAutomationRun(id)
  }
  await destroyVmsForOwner(staffOwnerKey(email))
  return c.json({ data: { email } })
}
