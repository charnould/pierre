const EMAIL_COLUMNS = new Set(['emails_titulaires', 'emails_candidats'])
const PHONE_COLUMNS = new Set(['telephones_titulaires', 'telephones_candidats'])

export function contactColumnKind(column: string): 'email' | 'telephone' | 'address' | null {
  return EMAIL_COLUMNS.has(column)
    ? 'email'
    : PHONE_COLUMNS.has(column)
      ? 'telephone'
      : column === 'adresse_voie'
        ? 'address'
        : null
}
