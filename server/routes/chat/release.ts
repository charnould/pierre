import { staffOwnerKey } from '../../../shared/access'
import { assertCanonicalConversationId, AttachmentRequestError } from '../../utils/ai-attachments'
import type { AuthContext } from '../../utils/authenticate-user'
import { destroyVm, vmOwnerKey } from '../../utils/vm-registry'

export function createReleaseChatSession(
  destroy: typeof destroyVm = destroyVm,
  ownerOf: typeof vmOwnerKey = vmOwnerKey
) {
  return async (c: AuthContext) => {
    const conversationId = c.req.param('conversationId')?.trim() ?? ''
    if (!conversationId) {
      return c.json({ error: { code: 'invalid_body', message: 'conversationId required' } }, 400)
    }

    let canonicalConversationId: string
    try {
      canonicalConversationId = assertCanonicalConversationId(conversationId)
    } catch (error) {
      if (error instanceof AttachmentRequestError) {
        return c.json({ error: { code: error.code, message: error.message } }, error.status)
      }
      throw error
    }

    const user = c.get('user')
    const owner = ownerOf(canonicalConversationId)
    if (owner !== undefined && !user.isAdministrator && owner !== staffOwnerKey(user.email)) {
      return c.json({ error: { code: 'forbidden', message: 'Forbidden conversation' } }, 403)
    }

    await destroy(canonicalConversationId)
    return c.body(null, 204)
  }
}

export const releaseChatSession = createReleaseChatSession()
