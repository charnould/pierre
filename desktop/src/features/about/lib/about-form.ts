import { formatNumericRangeLabel, normalizeNumericRange } from '@/shared/lib/range-slider'

export const ABOUT_SUBJECTS = ['locataire', 'client', 'lot', 'batiment'] as const
export type AboutSubject = (typeof ABOUT_SUBJECTS)[number]

export const ABOUT_YEAR_START = 2000
export const ABOUT_YEAR_END = 2029

export const ABOUT_SUBJECTS_CONFIG: Record<
  AboutSubject,
  {
    title: string
    lower: string
    entityLabel: string
    placeholder: string
    payloadKey: string
  }
> = {
  locataire: {
    title: 'Locataire',
    lower: 'locataire',
    entityLabel: 'Numéro du locataire',
    placeholder: '18732',
    payloadKey: 'id_bail'
  },
  client: {
    title: 'Client',
    lower: 'client',
    entityLabel: 'Numéro du client',
    placeholder: 'CLI-4521',
    payloadKey: 'id_client'
  },
  lot: {
    title: 'Lot',
    lower: 'lot',
    entityLabel: 'Numéro du lot',
    placeholder: '00297-00099',
    payloadKey: 'id_lot'
  },
  batiment: {
    title: 'Bâtiment',
    lower: 'bâtiment',
    entityLabel: 'Numéro du bâtiment',
    placeholder: '00297',
    payloadKey: 'batiment'
  }
}

export const ABOUT_OUTPUT_EMPTY = {
  title: 'Aucune synthèse',
  description: 'Complétez le formulaire à gauche, puis générez la synthèse.'
} as const

export function isValidAboutSubject(value: string): value is AboutSubject {
  return (ABOUT_SUBJECTS as readonly string[]).includes(value)
}

export function normalizeAboutYears(values: readonly number[]): [number, number] {
  return normalizeNumericRange(values, ABOUT_YEAR_START, ABOUT_YEAR_END)
}

export function aboutOutputHeaderTitle(subject: AboutSubject, entityId: string): string {
  const id = entityId.trim()
  const label = ABOUT_SUBJECTS_CONFIG[subject].lower
  return id ? `Synthèse ${label} · ${id}` : `Synthèse ${label}`
}

export function aboutOutputHeaderMeta(yearFrom: number, yearTo: number): string | null {
  if (yearFrom < ABOUT_YEAR_START || yearTo > ABOUT_YEAR_END || yearFrom > yearTo) return null
  return formatNumericRangeLabel(yearFrom, yearTo)
}

export function buildSummaryPayload(p: {
  about_subject: AboutSubject
  identifiant: string
  year_from: number
  year_to: number
  context: string
}): Record<string, string | number> {
  const context = p.context.trim()
  return {
    year_from: p.year_from,
    year_to: p.year_to,
    ...(context ? { context } : {}),
    [ABOUT_SUBJECTS_CONFIG[p.about_subject].payloadKey]: p.identifiant.trim()
  }
}
