import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { createRequestSequencer } from '@/shared/lib/request-sequencer'
import {
  type ColumnFilters,
  filtersToQueryParams,
  RECLAMATIONS_PAGE_SIZE
} from '@/shared/lib/ui-settings/tickets-table'
import type { TicketRow, TicketsColumnMeta, TicketsListResponse } from '@/shared/types'

export type UseTicketsOptions = {
  bucket?: string
  columnFilters?: ColumnFilters
  sort?: string
  /** Increment to refetch the current page (e.g. after saving a draft). */
  refreshNonce?: number
}

export function ticketsListScopeChanged(
  page: { filtersKey: string; url?: string; bucket?: string; sort?: string },
  next: { filtersKey: string; url?: string; bucket?: string; sort?: string }
): boolean {
  return (
    page.filtersKey !== next.filtersKey ||
    page.url !== next.url ||
    page.bucket !== next.bucket ||
    page.sort !== next.sort
  )
}

type TicketsSnapshot = {
  queryKey: string
  data: TicketRow[]
  columns: TicketsColumnMeta[]
  meta: TicketsListResponse['meta'] | null
  error: string | null
}

export function useTickets(
  url: string | undefined,
  hidden: boolean,
  options: UseTicketsOptions = {}
) {
  const columnFilters = options.columnFilters
  const bucket = options.bucket
  const refreshNonce = options.refreshNonce
  const sort = options.sort
  const filtersKey = useMemo(() => JSON.stringify(columnFilters ?? {}), [columnFilters])

  const [page, setPage] = useState({ filtersKey, url, bucket, sort, offset: 0 })
  const scopeChanged = ticketsListScopeChanged(page, { filtersKey, url, bucket, sort })
  if (scopeChanged) {
    setPage({ filtersKey, url, bucket, sort, offset: 0 })
  }
  const offset = scopeChanged ? 0 : page.offset
  const queryKey = `${url ?? ''}\0${bucket ?? ''}\0${filtersKey}\0${sort ?? ''}\0${offset}\0${refreshNonce ?? 0}`

  const [snapshot, setSnapshot] = useState<TicketsSnapshot>({
    queryKey: '',
    data: [],
    columns: [],
    meta: null,
    error: null
  })
  const [refreshing, setRefreshing] = useState(false)
  const sequencerRef = useRef(createRequestSequencer())
  const redirectOutOfRangePage = useCallback(
    (res: TicketsListResponse, capturedOffset: number): boolean => {
      if (capturedOffset === 0 || capturedOffset < res.meta.total) return false
      const pageSize = Math.max(1, res.meta.limit || RECLAMATIONS_PAGE_SIZE)
      const nextOffset =
        res.meta.total === 0 ? 0 : Math.floor((res.meta.total - 1) / pageSize) * pageSize
      setPage((current) =>
        current.offset === nextOffset ? current : { ...current, offset: nextOffset }
      )
      return true
    },
    []
  )

  const fetchPage = useCallback(async () => {
    if (!url || !serverApi.getTickets) return
    const token = sequencerRef.current.begin()
    const capturedKey = queryKey
    const capturedOffset = offset
    try {
      const filters = filtersToQueryParams(columnFilters)
      const hasFilters = Object.keys(filters).length > 0
      let res = await serverApi.getTickets({
        url,
        limit: RECLAMATIONS_PAGE_SIZE,
        offset: capturedOffset,
        bucket,
        sort,
        filters
      })
      if (
        hasFilters &&
        (!res || !Array.isArray(res.meta?.columns) || res.meta.columns.length === 0)
      ) {
        res = await serverApi.getTickets({
          url,
          limit: RECLAMATIONS_PAGE_SIZE,
          offset: capturedOffset,
          bucket,
          sort,
          filters: {}
        })
      }
      if (!sequencerRef.current.isCurrent(token)) return
      if (!res || !Array.isArray(res.meta?.columns) || res.meta.columns.length === 0) {
        throw new Error('missing_schema')
      }
      if (redirectOutOfRangePage(res, capturedOffset)) return
      setSnapshot({
        queryKey: capturedKey,
        data: Array.isArray(res.data) ? res.data : [],
        columns: res.meta.columns,
        meta: res.meta,
        error: null
      })
    } catch (error) {
      if (!sequencerRef.current.isCurrent(token)) return
      warnRenderer('useTickets.reload', error)
      setSnapshot({
        queryKey: capturedKey,
        data: [],
        columns: [],
        meta: null,
        error: 'Impossible de charger les réclamations.'
      })
    }
  }, [bucket, columnFilters, offset, queryKey, redirectOutOfRangePage, sort, url])

  useEffect(() => {
    if (hidden || !url || !serverApi.getTickets) return
    const token = sequencerRef.current.begin()
    const capturedKey = queryKey
    const capturedOffset = offset
    const filters = filtersToQueryParams(columnFilters)
    const hasFilters = Object.keys(filters).length > 0
    void serverApi
      .getTickets({
        url,
        limit: RECLAMATIONS_PAGE_SIZE,
        offset: capturedOffset,
        bucket,
        sort,
        filters
      })
      .then(async (first) => {
        let res = first
        if (
          hasFilters &&
          (!res || !Array.isArray(res.meta?.columns) || res.meta.columns.length === 0)
        ) {
          res = await serverApi.getTickets({
            url,
            limit: RECLAMATIONS_PAGE_SIZE,
            offset: capturedOffset,
            bucket,
            sort,
            filters: {}
          })
        }
        return res
      })
      .then((res) => {
        if (!sequencerRef.current.isCurrent(token)) return
        if (!res || !Array.isArray(res.meta?.columns) || res.meta.columns.length === 0) {
          throw new Error('missing_schema')
        }
        if (redirectOutOfRangePage(res, capturedOffset)) return
        setSnapshot({
          queryKey: capturedKey,
          data: Array.isArray(res.data) ? res.data : [],
          columns: res.meta.columns,
          meta: res.meta,
          error: null
        })
      })
      .catch((error) => {
        if (!sequencerRef.current.isCurrent(token)) return
        warnRenderer('useTickets.reload', error)
        setSnapshot({
          queryKey: capturedKey,
          data: [],
          columns: [],
          meta: null,
          error: 'Impossible de charger les réclamations.'
        })
      })
  }, [bucket, columnFilters, hidden, offset, queryKey, redirectOutOfRangePage, sort, url])

  const reload = useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchPage()
    } finally {
      setRefreshing(false)
    }
  }, [fetchPage])

  const loading = Boolean(url) && !hidden && (snapshot.queryKey !== queryKey || refreshing)
  const data = snapshot.data
  const columns = snapshot.columns
  const meta = snapshot.meta
  const error = snapshot.queryKey === queryKey ? snapshot.error : null

  const total = meta?.total ?? 0
  const canPrevPage = offset > 0
  const canNextPage = offset + data.length < total

  const prevPage = useCallback(() => {
    setPage((current) => ({
      ...current,
      offset: Math.max(0, current.offset - RECLAMATIONS_PAGE_SIZE)
    }))
  }, [])

  const nextPage = useCallback(() => {
    setPage((current) => ({
      ...current,
      offset: current.offset + RECLAMATIONS_PAGE_SIZE
    }))
  }, [])

  return {
    data,
    columns,
    meta,
    loading,
    error,
    offset,
    reload,
    prevPage,
    nextPage,
    canPrevPage,
    canNextPage
  }
}
