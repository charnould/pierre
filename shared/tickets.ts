/**
 * Dynamic row returned by `/tickets`.
 *
 * `id_reclamation` is the stable ticket identifier used for row selection and deep links.
 */
export type TicketRow = {
  id_reclamation?: string | number | null
  pierre_bucket?: string
  [key: string]: unknown
}

export type TicketsColumnMeta = { name: string; type: string }

export type TicketsFacetsResponse = {
  column: string
  values: string[]
  /** Full-table COUNT(DISTINCT column), independent of search `q`. */
  total: number
  filterable: boolean
}

type TicketFilterRule =
  | { kind: 'values'; column: string; values: string[] }
  | {
      kind: 'compare'
      column: string
      operator: 'gt' | 'gte' | 'lt' | 'lte'
      value: string
    }

export type TicketsQueryParams = {
  url: string
  limit?: number
  offset?: number
  sort?: string
  bucket?: string
  filters?: Record<string, string[]>
  filter_rules?: TicketFilterRule[]
}

export type TicketsListResponse = {
  data: TicketRow[]
  meta: {
    total: number
    limit: number
    offset: number
    columns: TicketsColumnMeta[]
    defaultSort: string
    bucket_counts?: Record<string, number>
  }
}
