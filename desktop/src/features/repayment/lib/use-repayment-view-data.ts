import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { serverApi } from '@/shared/api'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type { LedgerListResponse } from '@/shared/types/ledger'

import type { TenantRepaymentRow } from './classify-tenants'
import { mapLedgerRowToTenantRepaymentRow } from './map-ledger-row'
import { isRepaymentActionId } from './repayment-action'
import {
  buildRepaymentAdvancementOperations,
  buildRepaymentAssignmentActivity,
  buildRepaymentTagChangeOperations,
  executeRepaymentAdvancementOperations,
  executeRepaymentTagChangeOperations,
  type RepaymentAdvancementContext,
  resolveAdvancementTenant
} from './repayment-activity-mutations'
import type { RepaymentBucketId } from './repayment-bucket'
import { isDepartedTenantRow, resolveBucketForTenantRow } from './repayment-bucket'
import type { TenantLastAction } from './repayment-last-action'
import { unreadRepaymentTenantKey } from './repayment-row-signal'
import { ledgerColumnIdsFromMeta } from './repayment-table-columns'
import { type RepaymentMessageResult, sendRepaymentNote } from './send-repayment-message'
import { useRepaymentTenantBucket } from './use-repayment-tenant-bucket'

const LEDGER_FETCH_LIMIT = 10_000
const EMPTY_TENANT_ROWS: TenantRepaymentRow[] = []
const UNREAD_ROW_SIGNAL = { hasUnread: true } as const
const READ_ROW_SIGNAL = { hasUnread: false } as const

type LedgerSnapshot = {
  key: string
  rows: TenantRepaymentRow[]
  ledgerColumnIds: string[]
  snapshotDate: string
  gestionnaireAssignable: boolean
  error: string | null
}

function emptyLedgerSnapshot(key: string, error: string | null = null): LedgerSnapshot {
  return {
    key,
    rows: [],
    ledgerColumnIds: ledgerColumnIdsFromMeta(undefined),
    snapshotDate: '',
    gestionnaireAssignable: false,
    error
  }
}

function snapshotFromLedgerResponse(key: string, res: LedgerListResponse): LedgerSnapshot {
  return {
    key,
    rows: res.data.map(mapLedgerRowToTenantRepaymentRow),
    ledgerColumnIds: ledgerColumnIdsFromMeta(res.meta.columns),
    snapshotDate: res.meta.snapshot_date ?? '',
    gestionnaireAssignable: res.meta.gestionnaire_assignable === true,
    error: null
  }
}

export type RepaymentViewDataDeps = {
  notifications: NotificationsApi
  userLogin: string
}

type RepaymentAdvancementChangeOptions = Partial<RepaymentAdvancementContext>

export function useRepaymentViewData(
  url: string | undefined,
  hidden: boolean,
  deps: RepaymentViewDataDeps
) {
  const [inspector, setInspector] = useState<{
    url: string
    tenantId: string
    activityId?: number
    fallbackTenant?: TenantRepaymentRow
    composeMode?: 'note'
  } | null>(null)
  const [sheetOpenToken, setSheetOpenToken] = useState(0)
  const ledgerRequestIdRef = useRef(0)
  const ledgerKey = url ?? ''
  const visibleInspector = inspector?.url === url ? inspector : null
  const sheetOpen = visibleInspector !== null
  const activityNoteId = visibleInspector?.activityId
  const setSheetOpen = useCallback((open: boolean) => {
    if (!open) setInspector(null)
  }, [])
  const [inspectorUrl, setInspectorUrl] = useState(url)
  if (inspectorUrl !== url) {
    setInspectorUrl(url)
    setInspector(null)
  }
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(() => emptyLedgerSnapshot(''))
  const [refreshing, setRefreshing] = useState(false)

  const apiRows = snapshot.key === ledgerKey ? snapshot.rows : EMPTY_TENANT_ROWS
  const ledgerColumnIds =
    snapshot.key === ledgerKey ? snapshot.ledgerColumnIds : ledgerColumnIdsFromMeta(undefined)
  const snapshotDate = snapshot.key === ledgerKey ? snapshot.snapshotDate : ''
  const gestionnaireAssignable =
    snapshot.key === ledgerKey ? snapshot.gestionnaireAssignable : false
  const error = snapshot.key === ledgerKey ? snapshot.error : null
  const loading = Boolean(url) && !hidden && (snapshot.key !== ledgerKey || refreshing)

  const { clearBucket, getBucket, setBucket } = useRepaymentTenantBucket(apiRows)

  const loadLedger = useCallback(async (): Promise<boolean> => {
    const requestId = ++ledgerRequestIdRef.current
    if (!url || !serverApi.getLedger) return false

    setRefreshing(true)

    try {
      const res = await serverApi.getLedger({ url, limit: LEDGER_FETCH_LIMIT })
      if (requestId !== ledgerRequestIdRef.current) return false
      if (!res || !Array.isArray(res.data)) {
        throw new Error('missing_ledger')
      }
      setSnapshot(snapshotFromLedgerResponse(url, res))
      return true
    } catch (err) {
      if (requestId !== ledgerRequestIdRef.current) return false
      warnRenderer('useRepaymentViewData.loadLedger', err)
      setSnapshot(emptyLedgerSnapshot(url, 'Impossible de charger les soldes locataires.'))
      return false
    } finally {
      if (requestId === ledgerRequestIdRef.current) setRefreshing(false)
    }
  }, [url])

  useEffect(() => {
    if (hidden || !url || !serverApi.getLedger) return
    const requestId = ++ledgerRequestIdRef.current
    const capturedUrl = url
    void serverApi
      .getLedger({ url: capturedUrl, limit: LEDGER_FETCH_LIMIT })
      .then((res) => {
        if (requestId !== ledgerRequestIdRef.current) return
        if (!res || !Array.isArray(res.data)) {
          throw new Error('missing_ledger')
        }
        setSnapshot(snapshotFromLedgerResponse(capturedUrl, res))
      })
      .catch((err) => {
        if (requestId !== ledgerRequestIdRef.current) return
        warnRenderer('useRepaymentViewData.loadLedger', err)
        setSnapshot(
          emptyLedgerSnapshot(capturedUrl, 'Impossible de charger les soldes locataires.')
        )
      })
    return () => {
      ledgerRequestIdRef.current += 1
    }
  }, [hidden, url])

  const reload = useCallback(() => {
    void loadLedger()
  }, [loadLedger])

  const allRows = apiRows
  const selected = useMemo(() => {
    if (!visibleInspector) return null
    return (
      allRows.find((row) => row.id_locataire === visibleInspector.tenantId) ??
      visibleInspector.fallbackTenant ??
      null
    )
  }, [allRows, visibleInspector])

  const getBucketForRow = useCallback(
    (row: TenantRepaymentRow) => resolveBucketForTenantRow(row, getBucket(row.id_locataire)),
    [getBucket]
  )

  const getLastAction = useCallback((row: TenantRepaymentRow): TenantLastAction | null => {
    const action = row['derniere_action_realisee']
    const date = row['date_derniere_action_realisee']
    if (
      typeof action !== 'string' ||
      !isRepaymentActionId(action) ||
      typeof date !== 'string' ||
      !date
    )
      return null
    return { action, date }
  }, [])

  const unreadTenantKey = useMemo(
    () => unreadRepaymentTenantKey(deps.notifications.rows),
    [deps.notifications.rows]
  )
  const unreadTenants = useMemo(
    () => new Set(unreadTenantKey === '' ? [] : unreadTenantKey.split('\0')),
    [unreadTenantKey]
  )
  const getRowSignal = useCallback(
    (row: TenantRepaymentRow) =>
      unreadTenants.has(row.id_locataire) ? UNREAD_ROW_SIGNAL : READ_ROW_SIGNAL,
    [unreadTenants]
  )

  const openTenantSheet = useCallback(
    (
      tenantId: string,
      options?: {
        activityId?: number
        markRead?: boolean
        fallbackTenant?: TenantRepaymentRow
        composeMode?: 'note'
      }
    ) => {
      const row =
        allRows.find((entry) => entry.id_locataire === tenantId) ??
        (options?.fallbackTenant?.id_locataire === tenantId ? options.fallbackTenant : undefined)
      if (!row) return

      if (options?.markRead !== false) {
        const markRead = () => {
          void deps.notifications.markAllReadForRef('repayment', tenantId)
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(markRead)
        else queueMicrotask(markRead)
      }

      if (!url) return
      setInspector({
        url,
        tenantId: row.id_locataire,
        activityId: options?.activityId,
        fallbackTenant: options?.fallbackTenant,
        composeMode: options?.composeMode
      })
      setSheetOpenToken((token) => token + 1)
    },
    [allRows, deps.notifications, url]
  )

  const handleAddNote = useCallback(
    async (comment: string): Promise<RepaymentMessageResult> => {
      if (!selected) return { ok: false }
      return sendRepaymentNote({
        tenantId: selected.id_locataire,
        comment,
        createActivity: (activity) => deps.notifications.createActivity(activity)
      })
    },
    [selected, deps.notifications]
  )

  const handleAssignGestionnaire = useCallback(
    async (
      user: { login: string; email: string },
      previousEmail: string | null,
      comment?: string
    ): Promise<boolean> => {
      if (!selected) return false
      const activity = buildRepaymentAssignmentActivity(
        selected.id_locataire,
        user,
        previousEmail,
        'manual',
        comment
      )
      if (!activity) return false
      const res = await deps.notifications.createActivity(activity)
      if (res) void loadLedger()
      return res != null
    },
    [selected, deps.notifications, loadLedger]
  )

  const handleAdvancementChange = useCallback(
    async (
      bucket: RepaymentBucketId | null,
      comment: string,
      options?: RepaymentAdvancementChangeOptions
    ): Promise<boolean> => {
      const target = resolveAdvancementTenant(allRows, selected, options?.id_locataire)
      if (!target) return false

      const currentBucket =
        options?.previousBucket !== undefined
          ? options.previousBucket
          : target.row
            ? getBucketForRow(target.row)
            : null
      const nextBucket = target.row && isDepartedTenantRow(target.row) ? null : bucket
      const operations = buildRepaymentAdvancementOperations({
        ref: target.id_locataire,
        bucket: nextBucket,
        comment,
        previousBucket: currentBucket
      })
      if (operations.length === 0) return true

      const { allSucceeded, anySucceeded } = await executeRepaymentAdvancementOperations({
        operations,
        createActivity: (activity) => deps.notifications.createActivity(activity),
        onBucketStart:
          nextBucket != null ? () => setBucket(target.id_locataire, nextBucket) : undefined,
        onBucketFail:
          nextBucket != null ? () => clearBucket(target.id_locataire, nextBucket) : undefined,
        onError: (err) => warnRenderer('useRepaymentViewData.handleAdvancementChange', err)
      })

      if (anySucceeded) await loadLedger()
      return allSucceeded
    },
    [allRows, selected, getBucketForRow, setBucket, deps.notifications, loadLedger, clearBucket]
  )

  const handleTagsChange = useCallback(
    async (tags: string[], previousTags: string[], comment?: string): Promise<boolean> => {
      if (!selected) return false
      const operations = buildRepaymentTagChangeOperations({
        ref: selected.id_locataire,
        tags,
        previousTags,
        comment: comment ?? ''
      })
      if (operations.length === 0) return true
      return executeRepaymentTagChangeOperations({
        operations,
        createActivity: (activity) => deps.notifications.createActivity(activity)
      })
    },
    [selected, deps.notifications]
  )

  const handleRowClick = useCallback(
    (row: TenantRepaymentRow) => {
      openTenantSheet(row.id_locataire)
    },
    [openTenantSheet]
  )

  const activityTarget = useMemo(() => {
    if (!visibleInspector || !selected) return undefined
    return {
      view: 'repayment' as const,
      tenantId: selected.id_locataire,
      activityId: visibleInspector.activityId
    }
  }, [selected, visibleInspector])

  return {
    snapshotDate,
    gestionnaireAssignable,
    ledgerColumnIds,
    allRows,
    loading,
    error,
    selected,
    sheetOpen,
    setSheetOpen,
    sheetOpenToken,
    getBucketForRow,
    setBucket,
    clearBucket,
    getLastAction,
    getRowSignal,
    handleAddNote,
    handleAssignGestionnaire,
    handleAdvancementChange,
    handleTagsChange,
    handleRowClick,
    openTenantSheet,
    activityTarget,
    activityNoteId,
    composeMode: visibleInspector?.composeMode,
    reload
  }
}
