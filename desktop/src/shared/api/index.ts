import type { KnowledgeVisibility } from '@pierre/shared/access'
import type {
  ActivitiesListResponse,
  Activity,
  ActivityFeedSyncData,
  ActivityFeedSyncResult,
  ActivityResponse,
  AiDraftActivity,
  CreateActivityPayload,
  DeleteActivityPayload,
  DeleteActivityResponse,
  GetActivitiesParams,
  GetActivityFeedSyncParams,
  PatchActivityPayload,
  RecordExternalCommunicationPayload,
  SendCommunicationPayload,
  SendCommunicationResponse
} from '@pierre/shared/activities'
import type {
  ConversationDetail,
  ConversationListQuery,
  ConversationSummary,
  SaveConversationReview
} from '@pierre/shared/admin-conversations'
import type { AdminProvidersResponse, AdminSetupResponse } from '@pierre/shared/admin-providers'
import type {
  AutomationRecord,
  CreateAutomationBody,
  PatchAutomationBody
} from '@pierre/shared/automations'
import type {
  BulkOperationDefinition,
  BulkOperationExecuteResult,
  BulkOperationRecord,
  BulkOperationSummary,
  BulkReportDetail,
  CreateBulkOperationBody,
  PatchBulkOperationBody,
  PreviewMessageResult,
  PreviewQueryResult
} from '@pierre/shared/bulk-operations'
import type { InsuranceCaseDetail, InsuranceResponse } from '@pierre/shared/insurance'
import {
  type CreateIntakeBody,
  INTAKE_LIFECYCLE_ACTIONS,
  type IntakeLifecycleAction,
  type IntakeRecord,
  type PatchIntakeBody
} from '@pierre/shared/intakes'
import type {
  KnowledgeResponse,
  KnowledgeSourcePreviewResponse,
  KnowledgeSourceResponse
} from '@pierre/shared/knowledge'
import type {
  LedgerListResponse,
  LedgerMetaResponse,
  LedgerQueryParams,
  RepaymentTimelineQueryParams,
  RepaymentTimelineResponse
} from '@pierre/shared/ledger'
import type { LlmRun, LlmRunSummary, UsagePeriod } from '@pierre/shared/llm-usage'
import type { MessageModule, ModuleMessage } from '@pierre/shared/module-messages'
import type { BusinessModuleId } from '@pierre/shared/modules'
import type { CreateOttoTokenResponse, OttoTokenSummary } from '@pierre/shared/otto-tokens'
import type { RcsChoice } from '@pierre/shared/rcs-message'
import type { RelocationResponse } from '@pierre/shared/relocation'
import type { DocumentChronologyRow } from '@pierre/shared/repayment-document-fields'
import type { AdminStatistics } from '@pierre/shared/telemetry'
import type {
  TicketsFacetsResponse,
  TicketsListResponse,
  TicketsQueryParams
} from '@pierre/shared/tickets'
import type { TimelineResponse } from '@pierre/shared/timeline'
import type {
  AdminApiError,
  AdminUser,
  AdminUserProfile,
  AdminUsersData,
  OrgUser
} from '@pierre/shared/users'

import type { IpcDataResult } from '@/shared/types/window-api'

import {
  anyJson,
  arrayBuffer,
  boardSearch,
  dataOrError,
  delOk,
  download,
  enc,
  encPath,
  isJson,
  okJson,
  okStrictJson,
  qs,
  raw
} from './transport'

const INTAKE_ACTION_SET = new Set<string>(INTAKE_LIFECYCLE_ACTIONS)

const COMM_ROUTE: Record<string, string> = {
  courrier_simple: 'courrier',
  lettre_recommandee_avec_accuse_de_reception: 'lrar',
  envoi_recommande_electronique: 'ere',
  lettre_recommandee_electronique: 'lre'
}

export function activityQueryString(params: GetActivitiesParams): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (key === 'url' || value === undefined || value === false) continue
    search.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  return search.toString()
}

type AdminError = { error: { code?: string; message: string } }

export const serverApi = {
  // Documents store & ERP channel
  getDocumentContent: (p: { url: string; id: string }) =>
    arrayBuffer(p.url, `/documents/${enc(p.id)}/content`),
  sendErpCommunication: async (p: {
    url: string
    module: string
    targetRef: string
    id_bail?: string
    destinataire?: string
    subject?: string
    body: string
    action?: string
    idempotencyKey?: string
  }): Promise<SendCommunicationResponse | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: '/communications/erp',
      method: 'POST',
      headers: p.idempotencyKey ? { 'Idempotency-Key': p.idempotencyKey } : undefined,
      body: {
        module: p.module,
        targetRef: p.targetRef,
        ...(p.id_bail ? { id_bail: p.id_bail } : {}),
        ...(p.destinataire ? { destinataire: p.destinataire } : {}),
        ...(p.subject ? { subject: p.subject } : {}),
        body: p.body,
        ...(p.action ? { action: p.action } : {})
      }
    })
    return (res?.data as SendCommunicationResponse | undefined) ?? null
  },

  // Tickets
  getTickets: (p: TicketsQueryParams) =>
    okJson<TicketsListResponse>({
      baseUrl: p.url,
      path: '/tickets',
      query: boardSearch(p)
    }),
  getTicketFacets: (p: { url: string; column: string; q?: string }) =>
    okJson<TicketsFacetsResponse>({
      baseUrl: p.url,
      path: '/tickets/facets',
      query: qs({ column: p.column, q: p.q })
    }),
  getTicketDraft: async (p: {
    url: string
    id_reclamation: string
    id_skill?: string
  }): Promise<{ data: AiDraftActivity | AiDraftActivity[] | null } | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: '/activities',
      query: qs({
        module: 'reclamations',
        targetRef: p.id_reclamation,
        type: 'brouillon_ia',
        limit: 100
      })
    })
    if (!res) return null
    const list = res.ok
      ? ((res.data as { data?: Activity[] } | undefined)?.data ?? []).filter(
          (row): row is AiDraftActivity => row.type === 'brouillon_ia'
        )
      : []
    return {
      data: p.id_skill ? (list.find((d) => d.details.competence === p.id_skill) ?? null) : list
    }
  },

  // Boards, Timeline & Datastore
  getTimeline: ({
    url,
    ...query
  }: {
    url: string
    id_bail?: string
    id_reclamation?: string
    id_lot?: string
    id_client?: string
    comptes?: '0' | '1'
    depuis?: string
  }) =>
    okJson<TimelineResponse>({
      baseUrl: url,
      path: '/timeline',
      query: qs(query)
    }),
  getLedger: (p: LedgerQueryParams) =>
    okJson<LedgerListResponse>({
      baseUrl: p.url,
      path: '/ledger',
      query: boardSearch(p, true)
    }),
  getLedgerMeta: (p: LedgerQueryParams) =>
    okJson<LedgerMetaResponse>({
      baseUrl: p.url,
      path: '/ledger/meta',
      query: boardSearch(p, true)
    }),
  getRelocation: (p: { url: string }) =>
    okJson<{ data: RelocationResponse }>({
      baseUrl: p.url,
      path: '/relocation'
    }),
  getInsurance: (p: { url: string }) =>
    okJson<{ data: InsuranceResponse }>({ baseUrl: p.url, path: '/insurance' }),
  getInsuranceCase: (p: { url: string; id_bail: string }) =>
    okJson<{ data: InsuranceCaseDetail }>({
      baseUrl: p.url,
      path: `/insurance/${enc(p.id_bail)}`
    }),
  getInsuranceDocument: (p: { url: string; id: string }) =>
    arrayBuffer(p.url, `/insurance/documents/${enc(p.id)}`),
  postInsuranceDecision: (p: {
    url: string
    id_bail: string
    body: {
      decision: 'valide' | 'rejete' | 'rouvert'
      assureur?: string | null
      couverture_debut_le?: string | null
      couverture_fin_le?: string | null
      motif?: string | null
      notifyTenant?: boolean
    }
  }) =>
    anyJson<{ data?: InsuranceCaseDetail; error?: { message: string } }>({
      baseUrl: p.url,
      path: `/insurance/${enc(p.id_bail)}/decision`,
      method: 'POST',
      body: p.body
    }),
  postInsuranceContact: (p: {
    url: string
    id_bail: string
    body: {
      channel: 'email' | 'rcs'
      action: string
      recipient?: string
      subject?: string
      body: string
      sms_fallback?: string
      choices?: RcsChoice[]
    }
  }) =>
    anyJson<{
      data?: { activity: Activity; caseDetail: InsuranceCaseDetail }
      error?: { message: string }
    }>({
      baseUrl: p.url,
      path: `/insurance/${enc(p.id_bail)}/contact`,
      method: 'POST',
      body: p.body
    }),
  getRepaymentTimeline: (p: RepaymentTimelineQueryParams) =>
    okJson<RepaymentTimelineResponse>({
      baseUrl: p.url,
      path: '/repayment',
      query: qs({ id_bail: p.id_bail })
    }),
  exportRepaymentDocument: (p: {
    url: string
    document: 'diagnostic' | 'plan' | 'protocole'
    format: 'docx' | 'pdf'
    dossier: unknown
    chronologie?: DocumentChronologyRow[]
  }) =>
    download({
      baseUrl: p.url,
      path: '/repayment/documents',
      method: 'POST',
      body: {
        document: p.document,
        format: p.format,
        dossier: p.dossier,
        ...(p.chronologie ? { chronologie: p.chronologie } : {})
      },
      fallbackFilename: `document.${p.format}`,
      fallbackError: 'Export impossible',
      label: 'export-repayment-document',
      filters: [{ name: p.format === 'pdf' ? 'PDF' : 'Word', extensions: [p.format] }]
    }),
  getDatastoreTables: (p: { url: string }) =>
    okJson<{ data: { tables: Array<{ name: string; exists: boolean }> } }>({
      baseUrl: p.url,
      path: '/datastore'
    }),

  // Setup & Providers
  getSetup: (p: { url: string }) => okJson<unknown>({ baseUrl: p.url, path: '/setup' }),
  getSetupFile: (p: { url: string; id: string }) => arrayBuffer(p.url, `/setup/${encPath(p.id)}`),
  getAdminProviders: (p: { url: string }) =>
    okJson<AdminProvidersResponse>({
      baseUrl: p.url,
      path: '/admin/providers'
    }),
  putAdminProviders: (p: { url: string; body: Record<string, unknown> }) =>
    dataOrError<{ secret?: string; warning?: string }>(
      { baseUrl: p.url, path: '/admin/providers', method: 'PUT', body: p.body },
      'Enregistrement refusé'
    ),
  getAdminSetup: (p: { url: string }) =>
    okJson<AdminSetupResponse>({ baseUrl: p.url, path: '/admin/setup' }),
  putAdminSetup: (p: { url: string; id: string; body?: string; bytes?: Uint8Array }) =>
    dataOrError<{ id: string }>(
      {
        baseUrl: p.url,
        path: `/admin/setup/${encPath(p.id)}`,
        method: 'PUT',
        ...(p.bytes != null && p.bytes.byteLength > 0
          ? { binaryBody: p.bytes }
          : { rawBody: p.body ?? '' })
      },
      'Enregistrement refusé'
    ),
  postEmailTest: (p: { url: string }) =>
    dataOrError<{ sent: true }>(
      { baseUrl: p.url, path: '/admin/providers/email/test', method: 'POST' },
      'Envoi impossible'
    ),
  verifyModuleMessage: (p: { url: string; text: string; module?: MessageModule }) =>
    anyJson<{ data?: ModuleMessage; error?: { message: string } }>({
      baseUrl: p.url,
      path: '/admin/setup/messages/verify',
      method: 'POST',
      body: { text: p.text, ...(p.module ? { module: p.module } : {}) }
    }),
  deleteAdminChatbot: (p: { url: string; id: string }) =>
    okJson<{ data: { id: string } }>({
      baseUrl: p.url,
      path: `/admin/setup/chatbots/${enc(p.id)}`,
      method: 'DELETE'
    }),

  // Admin insights
  getAdminConversations: ({ url, ...query }: { url: string } & ConversationListQuery) =>
    anyJson<
      | {
          data: {
            conversations: ConversationSummary[]
            total: number
            chatbots: string[]
          }
        }
      | AdminError
    >({ baseUrl: url, path: '/admin/conversations', query: qs(query) }),
  getAdminConversation: (p: { url: string; convId: string }) =>
    anyJson<{ data: ConversationDetail } | AdminError>({
      baseUrl: p.url,
      path: `/admin/conversations/${enc(p.convId)}`
    }),
  saveAdminConversationReview: ({
    url,
    convId,
    ...body
  }: { url: string; convId: string } & SaveConversationReview) =>
    anyJson<{ data: ConversationDetail } | AdminError>({
      baseUrl: url,
      path: `/admin/conversations/${enc(convId)}/review`,
      method: 'PUT',
      body
    }),
  getAdminStatistics: (p: { url: string; period: UsagePeriod }) =>
    anyJson<{ data: AdminStatistics } | AdminError>({
      baseUrl: p.url,
      path: '/admin/statistics',
      query: qs({ period: p.period })
    }),
  getAdminStatisticsRuns: (p: { url: string; period: UsagePeriod; offset?: number }) =>
    anyJson<{ data: { runs: LlmRunSummary[]; total: number } } | AdminError>({
      baseUrl: p.url,
      path: '/admin/statistics/runs',
      query: qs({ period: p.period, offset: p.offset })
    }),
  getAdminStatisticsRun: (p: { url: string; id: string }) =>
    anyJson<{ data: LlmRun } | AdminError>({
      baseUrl: p.url,
      path: `/admin/statistics/runs/${enc(p.id)}`
    }),

  // Users
  getUsers: (p: { url: string }) => okJson<{ data: OrgUser[] }>({ baseUrl: p.url, path: '/users' }),
  getAdminUsers: (p: { url: string }) =>
    anyJson<{ data: AdminUsersData } | AdminApiError>({
      baseUrl: p.url,
      path: '/admin/users'
    }),
  createAdminUser: ({
    url,
    ...body
  }: {
    url: string
    email: string
    isAdministrator: boolean
    moduleIds: BusinessModuleId[]
    profileId: string | null
    password: string
  }) =>
    anyJson<{ data: { user: AdminUser } } | AdminApiError>({
      baseUrl: url,
      path: '/admin/users',
      method: 'POST',
      body
    }),
  patchAdminUser: ({
    url,
    email,
    ...body
  }: {
    url: string
    email: string
    isAdministrator?: boolean
    moduleIds?: BusinessModuleId[]
    profileId?: string | null
    password?: string
  }) =>
    anyJson<{ data: { user: AdminUser } } | AdminApiError>({
      baseUrl: url,
      path: `/admin/users/${enc(email)}`,
      method: 'PATCH',
      body
    }),
  deleteAdminUser: (p: { url: string; email: string }) =>
    anyJson<{ data: { email: string } } | AdminApiError>({
      baseUrl: p.url,
      path: `/admin/users/${enc(p.email)}`,
      method: 'DELETE'
    }),
  createAdminUserProfile: ({
    url,
    ...body
  }: {
    url: string
    name: string
    moduleIds: BusinessModuleId[]
  }) =>
    anyJson<{ data: { profile: AdminUserProfile } } | AdminApiError>({
      baseUrl: url,
      path: '/admin/users/profiles',
      method: 'POST',
      body
    }),
  patchAdminUserProfile: ({
    url,
    id,
    ...body
  }: {
    url: string
    id: string
    name?: string
    moduleIds?: BusinessModuleId[]
  }) =>
    anyJson<{ data: { profile: AdminUserProfile } } | AdminApiError>({
      baseUrl: url,
      path: `/admin/users/profiles/${enc(id)}`,
      method: 'PATCH',
      body
    }),
  deleteAdminUserProfile: (p: { url: string; id: string }) =>
    anyJson<{ data: { id: string } } | AdminApiError>({
      baseUrl: p.url,
      path: `/admin/users/profiles/${enc(p.id)}`,
      method: 'DELETE'
    }),
  patchMyPreferences: ({
    url,
    ...body
  }: {
    url: string
    avatar?: null
    displayName?: string | null
    preferredName?: string | null
  }) =>
    okJson<{
      data: {
        hasAvatar: boolean
        displayName: string
        preferredName: string | null
      }
    }>({
      baseUrl: url,
      path: '/me/preferences',
      method: 'PATCH',
      body
    }),
  getAvatar: (p: { url: string; email: string }) => arrayBuffer(p.url, `/avatars/${enc(p.email)}`),

  // Knowledge & Otto tokens
  getAdminKnowledge: (p: { url: string }) =>
    anyJson<KnowledgeResponse>({ baseUrl: p.url, path: '/knowledge' }),
  getKnowledgeSourcePreview: (p: { url: string; id: string; maxRows?: number }) =>
    anyJson<KnowledgeSourcePreviewResponse>({
      baseUrl: p.url,
      path: `/knowledge/sources/${enc(p.id)}/preview`,
      query: qs({ maxRows: p.maxRows })
    }),
  patchKnowledgeSource: (p: {
    url: string
    id: string
    title?: string
    visibility?: KnowledgeVisibility
    headerRow?: number
    updatedAt: string
  }) =>
    anyJson<KnowledgeSourceResponse>({
      baseUrl: p.url,
      path: `/knowledge/sources/${enc(p.id)}`,
      method: 'PATCH',
      body: {
        ...(p.title !== undefined ? { title: p.title } : {}),
        ...(p.visibility !== undefined ? { visibility: p.visibility } : {}),
        ...(p.headerRow !== undefined ? { headerRow: p.headerRow } : {}),
        updatedAt: p.updatedAt
      }
    }),
  deleteKnowledgeSource: (p: { url: string; id: string }) =>
    delOk(p.url, `/knowledge/sources/${enc(p.id)}`),
  listOttoTokens: (p: { url: string }) =>
    anyJson<{ data: OttoTokenSummary[] } | AdminApiError>({
      baseUrl: p.url,
      path: '/admin/otto-tokens'
    }),
  createOttoToken: (p: { url: string; name: string }) =>
    anyJson<{ data: CreateOttoTokenResponse } | AdminApiError>({
      baseUrl: p.url,
      path: '/admin/otto-tokens',
      method: 'POST',
      body: { name: p.name }
    }),
  revokeOttoToken: (p: { url: string; id: string }) =>
    delOk(p.url, `/admin/otto-tokens/${enc(p.id)}`),

  // Activities & Communications
  getActivities: (p: GetActivitiesParams) =>
    okJson<ActivitiesListResponse>({
      baseUrl: p.url,
      path: '/activities',
      query: activityQueryString(p)
    }),
  syncActivityFeed: async (
    p: GetActivityFeedSyncParams
  ): Promise<ActivityFeedSyncResult | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: '/activities/feed',
      query: qs({
        authors: p.authors.join(','),
        unreadOnly: String(p.unreadOnly),
        inboxLimit: p.inboxLimit,
        authoredLimit: p.authoredLimit,
        tasksLimit: p.tasksLimit
      }),
      headers: p.etag ? { 'If-None-Match': p.etag } : undefined
    })
    if (!res) return null
    const etag = res.etag ?? ''
    if (res.status === 304) return { notModified: true, etag: etag || p.etag || '' }
    if (!res.ok || res.data === undefined) return null
    return {
      notModified: false,
      etag,
      data: (res.data as { data: ActivityFeedSyncData }).data
    }
  },
  createActivity: ({ url, ...body }: CreateActivityPayload) =>
    okStrictJson<ActivityResponse>({
      baseUrl: url,
      path: '/activities',
      method: 'POST',
      body
    }),
  recordExternalCommunication: ({
    url,
    idempotencyKey,
    ...body
  }: RecordExternalCommunicationPayload) =>
    okStrictJson<ActivityResponse>({
      baseUrl: url,
      path: '/communications/external',
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body
    }),
  sendCommunication: async ({
    url,
    idempotencyKey,
    channel,
    ...body
  }: SendCommunicationPayload): Promise<SendCommunicationResponse | null> => {
    const res = await raw({
      baseUrl: url,
      path: `/communications/${COMM_ROUTE[channel] ?? channel}`,
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body
    })
    return res && isJson(res) && res.data !== undefined
      ? (res.data as SendCommunicationResponse)
      : null
  },
  patchActivity: (p: PatchActivityPayload) =>
    okStrictJson<ActivityResponse>({
      baseUrl: p.url,
      path: `/activities/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteActivity: (p: DeleteActivityPayload) =>
    okStrictJson<DeleteActivityResponse>({
      baseUrl: p.url,
      path: `/activities/${enc(p.id)}`,
      method: 'DELETE'
    }),

  // Automations
  getAutomations: (p: { url: string }) =>
    okJson<{ data: AutomationRecord[] }>({
      baseUrl: p.url,
      path: '/automations'
    }),
  createAutomation: ({ url, ...body }: { url: string } & CreateAutomationBody) =>
    dataOrError<AutomationRecord>({
      baseUrl: url,
      path: '/automations',
      method: 'POST',
      body
    }),
  patchAutomation: (p: { url: string; id: string; patch: PatchAutomationBody }) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteAutomation: (p: { url: string; id: string }) =>
    dataOrError<{ deleted: true }>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}`,
      method: 'DELETE'
    }),
  runAutomation: (p: { url: string; id: string }) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/run`,
      method: 'POST'
    }),
  stopAutomationRun: (p: { url: string; id: string }) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/run`,
      method: 'DELETE'
    }),
  pinAutomation: (p: { url: string; id: string }) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/pin`,
      method: 'POST'
    }),
  unpinAutomation: (p: { url: string; id: string }) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/pin`,
      method: 'DELETE'
    }),

  // Intakes
  getIntakes: (p: { url: string }) =>
    okJson<{ data: IntakeRecord[] }>({ baseUrl: p.url, path: '/intakes' }),
  createIntake: ({ url, ...body }: { url: string } & CreateIntakeBody) =>
    dataOrError<IntakeRecord>({
      baseUrl: url,
      path: '/intakes',
      method: 'POST',
      body
    }),
  patchIntake: (p: { url: string; id: string; patch: PatchIntakeBody }) =>
    dataOrError<IntakeRecord>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteIntake: (p: { url: string; id: string }) =>
    dataOrError<{ deleted: true }>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}`,
      method: 'DELETE'
    }),
  runIntakeAction: async (p: {
    url: string
    id: string
    action: IntakeLifecycleAction
  }): Promise<IpcDataResult<IntakeRecord>> => {
    if (!INTAKE_ACTION_SET.has(p.action)) {
      return {
        error: {
          code: 'invalid_action',
          message: 'Action de collecte inconnue'
        }
      }
    }
    return dataOrError<IntakeRecord>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}/${p.action}`,
      method: 'POST'
    })
  },
  getIntakeLogo: (p: { url: string; id: string }) =>
    arrayBuffer(p.url, `/intakes/${enc(p.id)}/logo`),
  exportIntakeZip: (p: { url: string; id: string; suggestedFilename?: string }) =>
    download({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}/export.zip`,
      fallbackFilename: p.suggestedFilename ?? 'collecte.zip',
      fallbackError: 'Téléchargement impossible',
      label: 'export-intake-zip'
    }),
  downloadIntakeFile: (p: { url: string; id: string; submissionId: string; filename: string }) =>
    download({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}/submissions/${enc(p.submissionId)}/files/${enc(p.filename)}`,
      fallbackFilename: p.filename,
      fallbackError: 'Téléchargement impossible',
      label: 'download-intake-file'
    }),

  // Bulk operations
  getBulkOperations: (p: { url: string }) =>
    okJson<{ data: BulkOperationSummary[] }>({ baseUrl: p.url, path: '/bulk' }),
  getBulkOperation: (p: { url: string; id: string }) =>
    okJson<{ data: BulkOperationRecord }>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}`
    }),
  createBulkOperation: ({ url, ...body }: { url: string } & CreateBulkOperationBody) =>
    okJson<{ data: BulkOperationRecord }>({
      baseUrl: url,
      path: '/bulk',
      method: 'POST',
      body
    }),
  patchBulkOperation: (p: { url: string; id: string; patch: PatchBulkOperationBody }) =>
    okJson<{ data: BulkOperationRecord }>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteBulkOperation: (p: { url: string; id: string }) =>
    okJson<{ data: BulkOperationRecord }>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}`,
      method: 'DELETE'
    }),
  executeBulkOperation: (p: {
    url: string
    id: string
    mode: 'send' | 'apply_without_send'
    clientCommandId: string
  }) =>
    okJson<{ data: BulkOperationExecuteResult }>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}/execute`,
      method: 'POST',
      body: { mode: p.mode, clientCommandId: p.clientCommandId }
    }),
  getBulkOperationReports: (p: { url: string; id: string }) =>
    okJson<{ data: BulkReportDetail[] }>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}/reports`
    }),
  previewBulkOperationQuery: ({
    url,
    ...body
  }: {
    url: string
    definition: BulkOperationDefinition
    bulkOperationId?: string
    offset?: number
  }) =>
    okJson<{ data: PreviewQueryResult }>({
      baseUrl: url,
      path: '/bulk/preview/query',
      method: 'POST',
      body
    }),
  previewBulkOperationMessage: ({
    url,
    ...body
  }: {
    url: string
    definition: BulkOperationDefinition
    bulkOperationId?: string
    offset?: number
    id_bail: string
    nodeId?: string
  }) =>
    okJson<{ data: PreviewMessageResult }>({
      baseUrl: url,
      path: '/bulk/preview/message',
      method: 'POST',
      body
    }),

  // MORSE
  transcribeMorse: (p: { url: string; pcm: Uint8Array }) =>
    dataOrError<{ text: string }>(
      {
        baseUrl: p.url,
        path: '/morse',
        method: 'POST',
        binaryBody: p.pcm,
        timeoutMs: 90_000
      },
      'La transcription MORSE a échoué.'
    )
}
