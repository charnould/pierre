import type { Activity } from '@pierre/shared/activities'
import { useEffect, useState } from 'react'

import { useNavigateTab } from '@/contexts/tab-navigation-context'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { serverApi } from '@/shared/api'

import { useRepaymentColumnValues } from '../hooks/use-repayment-table-preferences'
import type { ChronologyEntry } from '../lib/case-file-chronology'
import { type CaseFileEditorRequest, requestCaseFileEditor } from '../lib/case-file-editor-intent'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { parseRepaymentCaseFile } from '../lib/repayment-advancement'
import { mapLedgerRowToTenantRepaymentRow } from '../lib/repayment-table-columns'
import { RepaymentTenantDrawer } from './repayment-tenant-drawer'

export function RepaymentInspector(p: {
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
  tenantId: string
  clientId?: string | null
  notificationId?: number
  sheetOpenToken: number
  embedded?: boolean
  onClose: () => void
}) {
  const { url, tenantId, clientId, onClose } = p
  const { columnValues } = useRepaymentColumnValues()
  const navigateTab = useNavigateTab()
  const key = `${url ?? ''}\0${tenantId}\0${clientId ?? ''}`
  const [loaded, setLoaded] = useState<{
    key: string
    client: string
    tenant: TenantRepaymentRow | null
    assignable: boolean
  }>({ key, client: clientId ?? '', tenant: null, assignable: false })

  useEffect(() => {
    if (!url || !tenantId.trim()) return
    let cancelled = false
    const ledgerP = serverApi
      .getLedger?.({ url, limit: 1, filters: { id_bail: [tenantId.trim()] } })
      .catch(() => null)
    const clientP =
      clientId != null
        ? Promise.resolve(clientId)
        : serverApi
            .getActivities?.({ url, module: 'impayes', targetRef: tenantId })
            .then((r) => r?.data?.find((row) => row.id_client)?.id_client ?? '')
            .catch(() => '')
    void Promise.all([ledgerP, clientP]).then(([res, client]) => {
      if (cancelled) return
      const row = res?.data?.[0]
      setLoaded({
        key,
        client: client ?? '',
        tenant: row ? mapLedgerRowToTenantRepaymentRow(row) : null,
        assignable: res?.meta?.gestionnaireAssignable === true
      })
    })
    return () => {
      cancelled = true
    }
  }, [clientId, key, tenantId, url])

  const st =
    loaded.key === key ? loaded : { client: clientId ?? '', tenant: null, assignable: false }
  const tenant: TenantRepaymentRow = st.tenant
    ? {
        ...st.tenant,
        id_bail: tenantId,
        id_client: st.tenant.id_client || st.client
      }
    : { id_bail: tenantId, id_client: st.client, solde_locataire: 0 }

  function openEditor(req: CaseFileEditorRequest) {
    onClose()
    requestCaseFileEditor(req)
    navigateTab('repayment')
  }

  return (
    <RepaymentTenantDrawer
      url={url}
      userLogin={p.userLogin}
      open
      onOpenChange={(next) => !next && onClose()}
      sheetOpenToken={p.sheetOpenToken}
      embedded={p.embedded ?? true}
      tenant={tenant}
      columnValues={columnValues}
      highlightActivityId={p.notificationId}
      gestionnaireAssignable={st.assignable}
      onCreateCaseFile={(row, chronology: ChronologyEntry[]) =>
        openEditor({ tenant: row, chronology })
      }
      onEditCaseFile={(row, act: Activity, chronology: ChronologyEntry[]) => {
        const caseFile = parseRepaymentCaseFile(act)
        if (caseFile) openEditor({ tenant: row, activityId: act.id, caseFile, chronology })
      }}
    />
  )
}
