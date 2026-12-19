const PHONE_COLUMNS = ['telephones_titulaires', 'telephones_candidats'] as const
const EMAIL_COLUMNS = ['emails_titulaires', 'emails_candidats'] as const
const ADDRESS_COLUMNS = ['adresse_voie'] as const

export function contactColumnKind(column: string): 'email' | 'telephone' | 'address' | null {
  if ((EMAIL_COLUMNS as readonly string[]).includes(column)) return 'email'
  if ((PHONE_COLUMNS as readonly string[]).includes(column)) return 'telephone'
  if ((ADDRESS_COLUMNS as readonly string[]).includes(column)) return 'address'
  return null
}
