import type { ActivityListItem } from './activities'

export type LedgerRow = Record<string, unknown>

export type LedgerMovementRow = LedgerRow & {
  exigible_le?: string | null
  variation_dette_ttc_en_euros?: number | null
  categorie_ecriture?: string | null
  mois_concerne?: string | null
}

export type LedgerColumnMeta = { name: string; type: string }

export type LedgerQueryParams = {
  url: string
  limit?: number
  offset?: number
  sort?: string
  /** Forwarded as repeated query params to `GET /ledger`. */
  filters?: Record<string, string[]>
}

export type LedgerListResponse = {
  data: LedgerRow[]
  meta: {
    total: number
    limit: number
    offset: number
    columns: LedgerColumnMeta[]
    default_sort: string
    /** True when CSV `gestionnaire` is unused — Pierre may assign. */
    gestionnaire_assignable?: boolean
  }
}

export type LedgerMetaResponse = Pick<LedgerListResponse, 'meta'>

export type RepaymentTimelineQueryParams = {
  url: string
  id_bail: string
}

export type RepaymentTimelineResponse = {
  data: {
    movements: LedgerMovementRow[]
    notifications: ActivityListItem[]
    openActionEvents: ActivityListItem[]
  }
  errors: {
    movements: boolean
    notifications: boolean
    openActions: boolean
  }
  agentBusy?: boolean
}
