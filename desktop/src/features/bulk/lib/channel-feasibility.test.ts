import { describe, expect, it } from 'bun:test'

import { contactColumnKind } from '@/features/bulk/lib/channel-feasibility'

describe('contactColumnKind', () => {
  it('reconnaît email, téléphone et adresse', () => {
    expect(contactColumnKind('emails_titulaires')).toBe('email')
    expect(contactColumnKind('emails_candidats')).toBe('email')
    expect(contactColumnKind('telephones_titulaires')).toBe('telephone')
    expect(contactColumnKind('telephones_candidats')).toBe('telephone')
    expect(contactColumnKind('adresse_voie')).toBe('address')
    expect(contactColumnKind('solde')).toBeNull()
  })
})
