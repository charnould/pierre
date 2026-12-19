import type {
  ConversationDetail,
  ConversationListQuery,
  ConversationSummary,
  SaveConversationReview
} from '@pierre/shared/admin-conversations'
import type { LlmRun, LlmRunSummary, UsagePeriod } from '@pierre/shared/llm-usage'
import type { AdminStatistics } from '@pierre/shared/telemetry'

export type {
  ConversationDetail,
  ConversationSummary,
  ReviewCategory,
  ReviewStatus
} from '@pierre/shared/admin-conversations'
export {
  REVIEW_CATEGORIES,
  REVIEW_CATEGORY_LABELS,
  REVIEW_STATUSES,
  REVIEW_STATUS_LABELS
} from '@pierre/shared/admin-conversations'
export type { LlmRun, LlmRunSummary, UsagePeriod } from '@pierre/shared/llm-usage'
export {
  LLM_OPERATION_LABELS,
  LLM_RUN_STATUS_LABELS,
  USAGE_PERIOD_LABELS,
  USAGE_PERIODS,
  usdToEur
} from '@pierre/shared/llm-usage'
export type { AdminStatistics } from '@pierre/shared/telemetry'

export type AdminError = { error: { code?: string; message: string } }
export type ConversationListResponse = {
  data: { conversations: ConversationSummary[]; total: number; chatbots: string[] }
}
export type ConversationDetailResponse = { data: ConversationDetail }
export type AdminStatisticsResponse = { data: AdminStatistics }
export type AdminStatisticsRunsResponse = { data: { runs: LlmRunSummary[]; total: number } }
export type AdminStatisticsRunResponse = { data: LlmRun }

export type ListAdminConversationsParams = { url: string } & ConversationListQuery
export type GetAdminConversationParams = { url: string; convId: string }
export type SaveAdminConversationReviewParams = {
  url: string
  convId: string
} & SaveConversationReview
export type GetAdminStatisticsParams = { url: string; period: UsagePeriod }
export type ListAdminStatisticsRunsParams = { url: string; period: UsagePeriod; offset?: number }
export type GetAdminStatisticsRunParams = { url: string; id: string }
