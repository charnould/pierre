import { describe, expect, it } from 'bun:test'

import { contactColumnKind } from '@/features/bulk/lib/channel-feasibility'

describe('contactColumnKind', () => {
  it('reconnaît email, téléphone et adresse', () => {
    expect(contactColumnKind('email_locataire')).toBe('email')
    expect(contactColumnKind('email_candidat')).toBe('email')
    expect(contactColumnKind('telephone_locataire')).toBe('telephone')
    expect(contactColumnKind('telephone_candidat')).toBe('telephone')
    expect(contactColumnKind('adresse')).toBe('address')
    expect(contactColumnKind('solde')).toBeNull()
  })
})
