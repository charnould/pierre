import type { InsuranceCaseDetail, InsuranceResponse } from '@pierre/shared/insurance'
import type { MessageModule, ModuleMessage } from '@pierre/shared/module-messages'
import type { CreateOttoTokenResponse, OttoTokenSummary } from '@pierre/shared/otto-tokens'
import type { RcsChoice } from '@pierre/shared/rcs-message'
import type { RelocationResponse } from '@pierre/shared/relocation'
import type { DocumentChronologyRow } from '@pierre/shared/repayment-document-fields'
import type { TimelineResponse } from '@pierre/shared/timeline'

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
} from '@/shared/types/activities'
import type {
  AdminError,
  AdminStatisticsResponse,
  AdminStatisticsRunResponse,
  AdminStatisticsRunsResponse,
  ConversationDetailResponse,
  ConversationListResponse,
  GetAdminConversationParams,
  GetAdminStatisticsParams,
  GetAdminStatisticsRunParams,
  ListAdminConversationsParams,
  ListAdminStatisticsRunsParams,
  SaveAdminConversationReviewParams
} from '@/shared/types/admin-insights'
import type {
  AutomationRecord,
  AutomationsListResponse,
  CreateAutomationPayload,
  DeleteAutomationPayload,
  ListAutomationsParams,
  PatchAutomationPayload,
  PinAutomationPayload,
  RunAutomationPayload
} from '@/shared/types/automations'
import type {
  BulkOperationExecuteResponse,
  BulkOperationPreviewMessageResponse,
  BulkOperationPreviewQueryResponse,
  BulkOperationReportsResponse,
  BulkOperationResponse,
  BulkOperationsListResponse,
  CreateBulkOperationPayload,
  DeleteBulkOperationPayload,
  ExecuteBulkOperationPayload,
  GetBulkOperationParams,
  ListBulkOperationReportsParams,
  ListBulkOperationsParams,
  PatchBulkOperationPayload,
  PreviewBulkOperationMessagePayload,
  PreviewBulkOperationQueryPayload
} from '@/shared/types/bulk-operations'
import type { DatastoreTablesResponse } from '@/shared/types/datastore-tables'
import {
  type CreateIntakePayload,
  type DownloadIntakeFilePayload,
  type ExportIntakeZipPayload,
  type GetIntakeLogoPayload,
  INTAKE_LIFECYCLE_ACTIONS,
  type IntakeActionPayload,
  type IntakeRecord,
  type ListIntakesParams,
  type PatchIntakePayload,
  type RunIntakeActionPayload
} from '@/shared/types/intakes'
import type {
  BinaryDownloadResult,
  HttpRequestParams,
  HttpResponse,
  IpcApiError,
  IpcDataResult
} from '@/shared/types/ipc'
import type {
  KnowledgeBuildResponse,
  KnowledgeBuildsResponse,
  KnowledgeProfileSourcesResponse,
  KnowledgeResponse,
  KnowledgeSourcePreviewResponse,
  KnowledgeSourceResponse
} from '@/shared/types/knowledge'
import type {
  LedgerListResponse,
  LedgerMetaResponse,
  LedgerQueryParams,
  RepaymentTimelineQueryParams,
  RepaymentTimelineResponse
} from '@/shared/types/ledger'
import type {
  TicketsFacetsResponse,
  TicketsListResponse,
  TicketsQueryParams
} from '@/shared/types/tickets'
import type {
  AdminUserMutationResponse,
  AdminUserProfileMutationResponse,
  AdminUsersResponse,
  DeleteAdminUserProfileResponse,
  DeleteAdminUserResponse,
  GetAvatarPayload,
  PatchAdminUserPayload,
  PatchAdminUserProfilePayload,
  PatchMyPreferencesPayload,
  PatchMyPreferencesResponse,
  SaveAdminUserPayload,
  SaveAdminUserProfilePayload,
  UsersListResponse
} from '@/shared/types/users'

const INTAKE_ACTION_SET = new Set<string>(INTAKE_LIFECYCLE_ACTIONS)

const enc = (value: string | number) => encodeURIComponent(String(value))
const encPath = (id: string) => id.split('/').map(enc).join('/')

const qs = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') search.set(k, String(v))
  }
  return search.toString()
}

export function activityQueryString(params: GetActivitiesParams): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (key === 'url' || value === undefined || value === false) continue
    search.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  return search.toString()
}

function ticketSearch(params: TicketsQueryParams): string {
  const { filters, filter_rules, limit, offset, sort, bucket } = params
  const search = new URLSearchParams()
  if (limit !== undefined) search.set('limit', String(limit))
  if (offset !== undefined) search.set('offset', String(offset))
  if (sort) search.set('sort', sort)
  if (bucket) search.set('bucket', bucket)
  if (filters) {
    for (const [key, values] of Object.entries(filters)) {
      for (const value of values) {
        if (value !== undefined && value !== null && value !== '') search.append(key, String(value))
      }
    }
  }
  if (filter_rules && filter_rules.length > 0) search.set('rules', JSON.stringify(filter_rules))
  return search.toString()
}

function ledgerSearch(params: LedgerQueryParams): string {
  const { limit, offset, sort, filters } = params
  const search = new URLSearchParams()
  if (limit !== undefined) search.set('limit', String(limit))
  if (offset !== undefined) search.set('offset', String(offset))
  if (sort) search.set('sort', sort)
  if (filters) {
    for (const [key, values] of Object.entries(filters)) {
      for (const value of values) {
        const trimmed = value.trim()
        if (trimmed) search.append(key, trimmed)
      }
    }
  }
  return search.toString()
}

const inflightGetRequests = new Map<string, Promise<HttpResponse>>()

function parseJsonResponse(res: HttpResponse): HttpResponse {
  if (!res || res.data !== undefined || !res.text) return res
  try {
    return { ...res, data: JSON.parse(res.text) }
  } catch {
    // Non-JSON payload; caller inspects `text` or `contentType`.
    return res
  }
}

function getRequestDedupKey(params: HttpRequestParams): string | null {
  if (params.method && params.method !== 'GET') return null
  if (params.responseType && params.responseType !== 'json') return null
  const headerKeys = params.headers ? Object.keys(params.headers) : []
  const headerSig =
    headerKeys.length === 0
      ? ''
      : headerKeys
          .toSorted()
          .map((k) => `${k}:${params.headers![k] ?? ''}`)
          .join('\0')
  return `${params.baseUrl}\0${params.path}\0${params.query ?? ''}\0${headerSig}`
}

const raw = (params: HttpRequestParams): Promise<HttpResponse> => {
  const send = window.api?.httpRequest
  if (!send) return Promise.resolve(null)

  const dedupKey = getRequestDedupKey(params)
  if (dedupKey) {
    const existing = inflightGetRequests.get(dedupKey)
    if (existing) return existing
  }

  const shouldParseJson = !params.responseType || params.responseType === 'json'
  const promise = send(params)
    .then((res) => (shouldParseJson ? parseJsonResponse(res) : res))
    .finally(() => {
      if (dedupKey) inflightGetRequests.delete(dedupKey)
    })

  if (dedupKey) inflightGetRequests.set(dedupKey, promise)
  return promise
}

const isJson = (res: HttpResponse) =>
  Boolean(res?.contentType?.toLowerCase().includes('application/json'))

const apiError = (res: HttpResponse): IpcApiError | null => {
  const err = (res?.data as { error?: { code?: unknown; message?: unknown } } | undefined)?.error
  const message = typeof err?.message === 'string' ? err.message.trim() : ''
  const code = typeof err?.code === 'string' ? err.code : 'error'
  return message ? { error: { code, message } } : null
}

/** Returns parsed JSON when HTTP 2xx, otherwise `null`. */
async function okJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res?.ok && res.data !== undefined ? (res.data as T) : null
}

/** Returns parsed JSON when HTTP 2xx and response Content-Type is JSON, otherwise `null`. */
async function okStrictJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res?.ok && isJson(res) && res.data !== undefined ? (res.data as T) : null
}

/** Returns parsed JSON regardless of status code (for endpoints returning structured error JSON). */
async function anyJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res && res.data !== undefined ? (res.data as T) : null
}

/** Returns parsed JSON on 2xx or `{ error }` on non-2xx. */
async function dataOrError<T>(params: HttpRequestParams): Promise<IpcDataResult<T>> {
  const res = await raw(params)
  if (!res) return null
  if (!res.ok) return apiError(res)
  return res.data !== undefined ? (res.data as { data: T }) : null
}

async function arrayBuffer(params: HttpRequestParams): Promise<ArrayBuffer | null> {
  const res = await raw({ ...params, responseType: 'arrayBuffer' })
  return res?.ok && res.data instanceof ArrayBuffer ? res.data : null
}

export type AdminProvidersResponse = {
  data: {
    ai: {
      configured: boolean
      hasKey?: boolean
      type: string
      baseUrl: string
      model: string
      effort: string
    }
    rcs: { configured: boolean; from: string; secret: string }
    email: { configured: boolean; domain: string; account: string }
    maileva: {
      configured: boolean
      clientId: string
      username: string
      senderId: string
      address: string
      target: '' | 'sandbox' | 'production'
      postalReady: boolean
      electronicReady: boolean
    }
    webhooks: { rcs: string; email: string }
  }
}

export type AdminSetupResponse = {
  texts: Record<string, string | null>
  binaries: string[]
  ready: Record<string, boolean>
}

export const serverApi = {
  // Tickets
  getTickets: (p: TicketsQueryParams) =>
    okJson<TicketsListResponse>({ baseUrl: p.url, path: '/tickets', query: ticketSearch(p) }),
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

  // Ledger & Repayment
  getTimeline: (p: {
    url: string
    id_bail?: string
    id_reclamation?: string
    id_lot?: string
    id_client?: string
    comptes?: '0' | '1'
    depuis?: string
  }) =>
    okJson<TimelineResponse>({
      baseUrl: p.url,
      path: '/timeline',
      query: qs({
        id_bail: p.id_bail,
        id_reclamation: p.id_reclamation,
        id_lot: p.id_lot,
        id_client: p.id_client,
        comptes: p.comptes,
        depuis: p.depuis
      })
    }),
  getLedger: (p: LedgerQueryParams) =>
    okJson<LedgerListResponse>({ baseUrl: p.url, path: '/ledger', query: ledgerSearch(p) }),
  getLedgerMeta: (p: LedgerQueryParams) =>
    okJson<LedgerMetaResponse>({ baseUrl: p.url, path: '/ledger/meta', query: ledgerSearch(p) }),
  getRelocation: (p: { url: string }) =>
    okJson<{ data: RelocationResponse }>({ baseUrl: p.url, path: '/relocation' }),
  getInsurance: (p: { url: string }) =>
    okJson<{ data: InsuranceResponse }>({ baseUrl: p.url, path: '/insurance' }),
  getInsuranceCase: (p: { url: string; id_bail: string }) =>
    okJson<{ data: InsuranceCaseDetail }>({
      baseUrl: p.url,
      path: `/insurance/${encodeURIComponent(p.id_bail)}`
    }),
  getInsuranceDocument: (p: { url: string; id: string }) =>
    arrayBuffer({
      baseUrl: p.url,
      path: `/insurance/documents/${encodeURIComponent(p.id)}`
    }),
  postInsuranceDecision: async (p: {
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
  }): Promise<{ data?: InsuranceCaseDetail; error?: { message: string } } | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: `/insurance/${encodeURIComponent(p.id_bail)}/decision`,
      method: 'POST',
      body: p.body
    })
    return (res?.data as { data?: InsuranceCaseDetail; error?: { message: string } } | null) ?? null
  },
  postInsuranceContact: async (p: {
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
  }): Promise<{
    data?: { activity: Activity; caseDetail: InsuranceCaseDetail }
    error?: { message: string }
  } | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: `/insurance/${encodeURIComponent(p.id_bail)}/contact`,
      method: 'POST',
      body: p.body
    })
    return (
      (res?.data as {
        data?: { activity: Activity; caseDetail: InsuranceCaseDetail }
        error?: { message: string }
      } | null) ?? null
    )
  },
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
  }): Promise<BinaryDownloadResult | null> =>
    window.api?.downloadBinary
      ? window.api.downloadBinary({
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
        })
      : Promise.resolve(null),

  // Datastore
  getDatastoreTables: (p: { url: string }) =>
    okJson<DatastoreTablesResponse>({ baseUrl: p.url, path: '/datastore' }),

  // Setup & Providers
  getSetup: (p: { url: string }) => okJson<unknown>({ baseUrl: p.url, path: '/setup' }),
  getSetupFile: (p: { url: string; id: string }) =>
    arrayBuffer({ baseUrl: p.url, path: `/setup/${encPath(p.id)}` }),
  getAdminProviders: (p: { url: string }) =>
    okJson<AdminProvidersResponse>({ baseUrl: p.url, path: '/admin/providers' }),
  putAdminProviders: async (p: {
    url: string
    body: Record<string, unknown>
  }): Promise<{
    data?: { rcsSecret?: string; warning?: string }
    error?: { message: string }
  } | null> => {
    const res = await raw({
      baseUrl: p.url,
      path: '/admin/providers',
      method: 'PUT',
      body: p.body
    })
    if (!res || res.data === undefined) return null
    const payload = res.data as {
      data?: { rcsSecret?: string; warning?: string }
      error?: { message?: string }
    }
    if (!res.ok) {
      return { error: { message: payload.error?.message?.trim() || 'Enregistrement refusé' } }
    }
    return payload as { data?: { rcsSecret?: string; warning?: string } }
  },
  getAdminSetup: (p: { url: string }) =>
    okJson<AdminSetupResponse>({ baseUrl: p.url, path: '/admin/setup' }),
  putAdminSetup: async (p: {
    url: string
    id: string
    body?: string
    bytes?: Uint8Array
  }): Promise<{ data?: { id: string }; error?: { message: string } } | null> => {
    const binary = p.bytes != null && p.bytes.byteLength > 0
    const res = await raw({
      baseUrl: p.url,
      path: `/admin/setup/${encPath(p.id)}`,
      method: 'PUT',
      ...(binary ? { binaryBody: p.bytes } : { rawBody: p.body ?? '' })
    })
    if (!res) return null
    if (!res.ok) {
      const detail = (
        res.data as { error?: { message?: string } } | undefined
      )?.error?.message?.trim()
      return { error: { message: detail || 'Enregistrement refusé' } }
    }
    return (res.data as { data?: { id: string } } | undefined) ?? null
  },
  postEmailTest: async (p: {
    url: string
  }): Promise<{ data?: { sent: true }; error?: { message: string } } | null> => {
    const res = await raw({ baseUrl: p.url, path: '/admin/providers/email/test', method: 'POST' })
    if (!res || res.data === undefined) return null
    const body = res.data as { data?: { sent: true }; error?: { message: string } }
    if (!res.ok) return body.error ? body : { error: { message: 'Envoi impossible' } }
    return body
  },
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
  getAdminConversations: (p: ListAdminConversationsParams) =>
    anyJson<ConversationListResponse | AdminError>({
      baseUrl: p.url,
      path: '/admin/conversations',
      query: qs({
        q: p.q,
        reviewStatus: p.reviewStatus,
        audience: p.audience,
        chatbot: p.chatbot,
        offset: p.offset
      })
    }),
  getAdminConversation: (p: GetAdminConversationParams) =>
    anyJson<ConversationDetailResponse | AdminError>({
      baseUrl: p.url,
      path: `/admin/conversations/${enc(p.convId)}`
    }),
  saveAdminConversationReview: ({ url, convId, ...body }: SaveAdminConversationReviewParams) =>
    anyJson<ConversationDetailResponse | AdminError>({
      baseUrl: url,
      path: `/admin/conversations/${enc(convId)}/review`,
      method: 'PUT',
      body
    }),
  getAdminStatistics: (p: GetAdminStatisticsParams) =>
    anyJson<AdminStatisticsResponse | AdminError>({
      baseUrl: p.url,
      path: '/admin/statistics',
      query: qs({ period: p.period })
    }),
  getAdminStatisticsRuns: (p: ListAdminStatisticsRunsParams) =>
    anyJson<AdminStatisticsRunsResponse | AdminError>({
      baseUrl: p.url,
      path: '/admin/statistics/runs',
      query: qs({ period: p.period, offset: p.offset })
    }),
  getAdminStatisticsRun: (p: GetAdminStatisticsRunParams) =>
    anyJson<AdminStatisticsRunResponse | AdminError>({
      baseUrl: p.url,
      path: `/admin/statistics/runs/${enc(p.id)}`
    }),

  // Users
  getUsers: (p: { url: string }) => okJson<UsersListResponse>({ baseUrl: p.url, path: '/users' }),
  getAdminUsers: (p: { url: string }) =>
    anyJson<AdminUsersResponse>({ baseUrl: p.url, path: '/admin/users' }),
  createAdminUser: ({ url, ...body }: SaveAdminUserPayload) =>
    anyJson<AdminUserMutationResponse>({
      baseUrl: url,
      path: '/admin/users',
      method: 'POST',
      body
    }),
  patchAdminUser: ({ url, email, ...body }: PatchAdminUserPayload) =>
    anyJson<AdminUserMutationResponse>({
      baseUrl: url,
      path: `/admin/users/${enc(email)}`,
      method: 'PATCH',
      body
    }),
  deleteAdminUser: (p: { url: string; email: string }) =>
    anyJson<DeleteAdminUserResponse>({
      baseUrl: p.url,
      path: `/admin/users/${enc(p.email)}`,
      method: 'DELETE'
    }),
  createAdminUserProfile: ({ url, ...body }: SaveAdminUserProfilePayload) =>
    anyJson<AdminUserProfileMutationResponse>({
      baseUrl: url,
      path: '/admin/users/profiles',
      method: 'POST',
      body
    }),
  patchAdminUserProfile: ({ url, id, ...body }: PatchAdminUserProfilePayload) =>
    anyJson<AdminUserProfileMutationResponse>({
      baseUrl: url,
      path: `/admin/users/profiles/${enc(id)}`,
      method: 'PATCH',
      body
    }),
  deleteAdminUserProfile: (p: { url: string; id: string }) =>
    anyJson<DeleteAdminUserProfileResponse>({
      baseUrl: p.url,
      path: `/admin/users/profiles/${enc(p.id)}`,
      method: 'DELETE'
    }),
  patchMyPreferences: ({ url, ...body }: PatchMyPreferencesPayload) =>
    okJson<PatchMyPreferencesResponse>({
      baseUrl: url,
      path: '/me/preferences',
      method: 'PATCH',
      body
    }),
  getAvatar: (p: GetAvatarPayload) =>
    arrayBuffer({ baseUrl: p.url, path: `/avatars/${enc(p.email)}` }),

  // Knowledge
  getAdminKnowledge: (p: { url: string }) =>
    anyJson<KnowledgeResponse>({ baseUrl: p.url, path: '/knowledge' }),
  getKnowledgeSourcePreview: (p: { url: string; id: string; maxRows?: number }) =>
    anyJson<KnowledgeSourcePreviewResponse>({
      baseUrl: p.url,
      path: `/knowledge/sources/${enc(p.id)}/preview`,
      query: p.maxRows !== undefined ? `maxRows=${p.maxRows}` : undefined
    }),
  patchKnowledgeSource: (p: {
    url: string
    id: string
    title: string
    headerRow?: number
    updatedAt: string
  }) =>
    anyJson<KnowledgeSourceResponse>({
      baseUrl: p.url,
      path: `/knowledge/sources/${enc(p.id)}`,
      method: 'PATCH',
      body: {
        title: p.title,
        ...(p.headerRow !== undefined ? { headerRow: p.headerRow } : {}),
        updatedAt: p.updatedAt
      }
    }),
  putKnowledgeProfile: (p: { url: string; profileId: string; sourceIds: string[] }) =>
    anyJson<KnowledgeProfileSourcesResponse>({
      baseUrl: p.url,
      path: `/knowledge/profiles/${enc(p.profileId)}`,
      method: 'PUT',
      body: { sourceIds: p.sourceIds }
    }),
  deleteKnowledgeSource: async (p: { url: string; id: string }): Promise<boolean> => {
    const res = await raw({
      baseUrl: p.url,
      path: `/knowledge/sources/${enc(p.id)}`,
      method: 'DELETE',
      responseType: 'none'
    })
    return Boolean(res?.ok)
  },
  getKnowledgeBuilds: (p: { url: string }) =>
    anyJson<KnowledgeBuildsResponse>({ baseUrl: p.url, path: '/knowledge/builds' }),
  rebuildKnowledge: (p: { url: string }) =>
    anyJson<KnowledgeBuildResponse>({
      baseUrl: p.url,
      path: '/knowledge/builds',
      method: 'POST'
    }),
  listOttoTokens: (p: { url: string }) =>
    anyJson<{ data: OttoTokenSummary[] } | { error: { code: string; message: string } }>({
      baseUrl: p.url,
      path: '/admin/otto-tokens'
    }),
  createOttoToken: (p: { url: string; name: string }) =>
    anyJson<{ data: CreateOttoTokenResponse } | { error: { code: string; message: string } }>({
      baseUrl: p.url,
      path: '/admin/otto-tokens',
      method: 'POST',
      body: { name: p.name }
    }),
  revokeOttoToken: async (p: { url: string; id: string }): Promise<boolean> => {
    const res = await raw({
      baseUrl: p.url,
      path: `/admin/otto-tokens/${enc(p.id)}`,
      method: 'DELETE',
      responseType: 'none'
    })
    return Boolean(res?.ok)
  },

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
    return { notModified: false, etag, data: (res.data as { data: ActivityFeedSyncData }).data }
  },
  createActivity: ({ url, ...body }: CreateActivityPayload) =>
    okStrictJson<ActivityResponse>({ baseUrl: url, path: '/activities', method: 'POST', body }),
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
    const route =
      channel === 'courrier_simple'
        ? 'courrier'
        : channel === 'lettre_recommandee_avec_accuse_de_reception'
          ? 'lrar'
          : channel === 'envoi_recommande_electronique'
            ? 'ere'
            : channel === 'lettre_recommandee_electronique'
              ? 'lre'
              : channel
    const res = await raw({
      baseUrl: url,
      path: `/communications/${route}`,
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
  getAutomations: (p: ListAutomationsParams) =>
    okJson<AutomationsListResponse>({ baseUrl: p.url, path: '/automations' }),
  createAutomation: ({ url, ...body }: CreateAutomationPayload) =>
    dataOrError<AutomationRecord>({ baseUrl: url, path: '/automations', method: 'POST', body }),
  patchAutomation: (p: PatchAutomationPayload) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteAutomation: (p: DeleteAutomationPayload) =>
    dataOrError<{ deleted: true }>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}`,
      method: 'DELETE'
    }),
  runAutomation: (p: RunAutomationPayload) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/run`,
      method: 'POST'
    }),
  stopAutomationRun: (p: RunAutomationPayload) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/run`,
      method: 'DELETE'
    }),
  pinAutomation: (p: PinAutomationPayload) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/pin`,
      method: 'POST'
    }),
  unpinAutomation: (p: PinAutomationPayload) =>
    dataOrError<AutomationRecord>({
      baseUrl: p.url,
      path: `/automations/${enc(p.id)}/pin`,
      method: 'DELETE'
    }),

  // Intakes
  getIntakes: (p: ListIntakesParams) =>
    okJson<{ data: IntakeRecord[] }>({ baseUrl: p.url, path: '/intakes' }),
  createIntake: ({ url, ...body }: CreateIntakePayload) =>
    dataOrError<IntakeRecord>({ baseUrl: url, path: '/intakes', method: 'POST', body }),
  patchIntake: (p: PatchIntakePayload) =>
    dataOrError<IntakeRecord>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteIntake: (p: IntakeActionPayload) =>
    dataOrError<{ deleted: true }>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}`,
      method: 'DELETE'
    }),
  runIntakeAction: async (p: RunIntakeActionPayload): Promise<IpcDataResult<IntakeRecord>> => {
    if (!INTAKE_ACTION_SET.has(p.action)) {
      return { error: { code: 'invalid_action', message: 'Action de collecte inconnue' } }
    }
    return dataOrError<IntakeRecord>({
      baseUrl: p.url,
      path: `/intakes/${enc(p.id)}/${p.action}`,
      method: 'POST'
    })
  },
  getIntakeLogo: (p: GetIntakeLogoPayload) =>
    arrayBuffer({ baseUrl: p.url, path: `/intakes/${enc(p.id)}/logo` }),
  exportIntakeZip: (p: ExportIntakeZipPayload): Promise<BinaryDownloadResult | null> =>
    window.api?.downloadBinary
      ? window.api.downloadBinary({
          baseUrl: p.url,
          path: `/intakes/${enc(p.id)}/export.zip`,
          fallbackFilename: p.suggestedFilename ?? 'collecte.zip',
          fallbackError: 'Téléchargement impossible',
          label: 'export-intake-zip'
        })
      : Promise.resolve(null),
  downloadIntakeFile: (p: DownloadIntakeFilePayload): Promise<BinaryDownloadResult | null> =>
    window.api?.downloadBinary
      ? window.api.downloadBinary({
          baseUrl: p.url,
          path: `/intakes/${enc(p.id)}/submissions/${enc(p.submissionId)}/files/${enc(p.filename)}`,
          fallbackFilename: p.filename,
          fallbackError: 'Téléchargement impossible',
          label: 'download-intake-file'
        })
      : Promise.resolve(null),

  // Bulk operations
  getBulkOperations: (p: ListBulkOperationsParams) =>
    okJson<BulkOperationsListResponse>({ baseUrl: p.url, path: '/bulk' }),
  getBulkOperation: (p: GetBulkOperationParams) =>
    okJson<BulkOperationResponse>({ baseUrl: p.url, path: `/bulk/${enc(p.id)}` }),
  createBulkOperation: ({ url, ...body }: CreateBulkOperationPayload) =>
    okJson<BulkOperationResponse>({ baseUrl: url, path: '/bulk', method: 'POST', body }),
  patchBulkOperation: (p: PatchBulkOperationPayload) =>
    okJson<BulkOperationResponse>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}`,
      method: 'PATCH',
      body: p.patch
    }),
  deleteBulkOperation: (p: DeleteBulkOperationPayload) =>
    okJson<BulkOperationResponse>({ baseUrl: p.url, path: `/bulk/${enc(p.id)}`, method: 'DELETE' }),
  executeBulkOperation: (p: ExecuteBulkOperationPayload) =>
    okJson<BulkOperationExecuteResponse>({
      baseUrl: p.url,
      path: `/bulk/${enc(p.id)}/execute`,
      method: 'POST',
      body: { mode: p.mode, clientCommandId: p.clientCommandId }
    }),
  getBulkOperationReports: (p: ListBulkOperationReportsParams) =>
    okJson<BulkOperationReportsResponse>({ baseUrl: p.url, path: `/bulk/${enc(p.id)}/reports` }),
  previewBulkOperationQuery: ({ url, ...body }: PreviewBulkOperationQueryPayload) =>
    okJson<BulkOperationPreviewQueryResponse>({
      baseUrl: url,
      path: '/bulk/preview/query',
      method: 'POST',
      body
    }),
  previewBulkOperationMessage: ({ url, ...body }: PreviewBulkOperationMessagePayload) =>
    okJson<BulkOperationPreviewMessageResponse>({
      baseUrl: url,
      path: '/bulk/preview/message',
      method: 'POST',
      body
    })
}
