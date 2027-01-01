import type { TicketRow, TicketsColumnMeta, TicketsListResponse } from '@pierre/shared/tickets'
import { useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { createRequestSequencer } from '@/shared/lib/request-sequencer'
import * as ticketTable from '@/shared/lib/ui-settings/tickets-table'

export type UseTicketsOptions = {
  bucket?: string
  columnFilters?: ticketTable.ColumnFilters
  sort?: string
  refreshNonce?: number
}
type Scope = {
  filtersKey: string
  url?: string
  bucket?: string
  sort?: string
}
export function ticketsListScopeChanged(a: Scope, b: Scope): boolean {
  return (
    a.filtersKey !== b.filtersKey || a.url !== b.url || a.bucket !== b.bucket || a.sort !== b.sort
  )
}

type Snapshot = {
  queryKey: string
  data: TicketRow[]
  columns: TicketsColumnMeta[]
  meta: TicketsListResponse['meta'] | null
  error: string | null
}
const EMPTY: Snapshot = {
  queryKey: '',
  data: [],
  columns: [],
  meta: null,
  error: null
}
const PAGE_SIZE = ticketTable.TICKETS_PAGE_SIZE

export function useTickets(url: string | undefined, hidden: boolean, opts: UseTicketsOptions = {}) {
  const { columnFilters, bucket, refreshNonce, sort } = opts
  const filtersKey = JSON.stringify(columnFilters ?? {})
  const [page, setPage] = useState({
    filtersKey,
    url,
    bucket,
    sort,
    offset: 0
  })
  const [nonce, setNonce] = useState(0)
  const scopeChanged = ticketsListScopeChanged(page, {
    filtersKey,
    url,
    bucket,
    sort
  })
  if (scopeChanged) setPage({ filtersKey, url, bucket, sort, offset: 0 })
  const offset = scopeChanged ? 0 : page.offset
  const queryKey = `${url ?? ''}\0${bucket ?? ''}\0${filtersKey}\0${sort ?? ''}\0${offset}\0${refreshNonce ?? 0}\0${nonce}`
  const [snapshot, setSnapshot] = useState(EMPTY)
  const seqRef = useRef(createRequestSequencer())

  useEffect(() => {
    if (hidden || !url || !serverApi.getTickets) return
    const token = seqRef.current.begin()
    const filters = ticketTable.filtersToQueryParams(columnFilters)
    const base = { url, limit: PAGE_SIZE, offset, bucket, sort }
    void (async () => {
      let res = await serverApi.getTickets({ ...base, filters })
      if (Object.keys(filters).length > 0 && !res?.meta?.columns?.length)
        res = await serverApi.getTickets({ ...base, filters: {} })
      if (!res?.meta?.columns?.length) throw new Error('missing_schema')
      if (!seqRef.current.isCurrent(token)) return
      if (offset > 0 && offset >= res.meta.total) {
        const size = Math.max(1, res.meta.limit || PAGE_SIZE)
        const next = res.meta.total === 0 ? 0 : Math.floor((res.meta.total - 1) / size) * size
        return setPage((c) => (c.offset === next ? c : { ...c, offset: next }))
      }
      setSnapshot({
        queryKey,
        data: Array.isArray(res.data) ? res.data : [],
        columns: res.meta.columns,
        meta: res.meta,
        error: null
      })
    })().catch((err) => {
      if (!seqRef.current.isCurrent(token)) return
      warnRenderer('useTickets.reload', err)
      setSnapshot({
        ...EMPTY,
        queryKey,
        error: 'Impossible de charger les réclamations.'
      })
    })
  }, [bucket, columnFilters, hidden, offset, queryKey, sort, url])

  return {
    ...snapshot,
    loading: Boolean(url) && !hidden && snapshot.queryKey !== queryKey,
    error: snapshot.queryKey === queryKey ? snapshot.error : null,
    offset,
    reload: () => setNonce((n) => n + 1),
    prevPage: () => setPage((c) => ({ ...c, offset: Math.max(0, c.offset - PAGE_SIZE) })),
    nextPage: () => setPage((c) => ({ ...c, offset: c.offset + PAGE_SIZE })),
    canPrevPage: offset > 0,
    canNextPage: offset + snapshot.data.length < (snapshot.meta?.total ?? 0)
  }
}
