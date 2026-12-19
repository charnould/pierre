import type { AboutSubject } from '@/shared/lib/navigation-model'

type SummaryBase = {
  year_from: number
  year_to: number
  context?: string
}

export type SummaryPayload = SummaryBase &
  ({ id_bail: string } | { id_client: string } | { id_lot: string } | { batiment: string })

export function buildSummaryPayload(p: {
  about_subject: AboutSubject
  identifiant: string
  year_from: number
  year_to: number
  context: string
}): SummaryPayload {
  const context = p.context.trim()
  const id = p.identifiant.trim()
  const base = {
    year_from: p.year_from,
    year_to: p.year_to,
    ...(context ? { context } : {})
  }
  switch (p.about_subject) {
    case 'locataire':
      return { ...base, id_bail: id }
    case 'client':
      return { ...base, id_client: id }
    case 'lot':
      return { ...base, id_lot: id }
    case 'batiment':
      return { ...base, batiment: id }
  }
}

export function serializeWorkflowPayload(payload: SummaryPayload): string {
  return JSON.stringify(payload)
}
