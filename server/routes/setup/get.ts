import type { AuthContext } from '../../utils/authenticate-user'
import { hasOttoPullToken } from '../../utils/otto-tokens'
import { repaymentDocumentTags } from '../../utils/repayment-documents'
import {
  aboutReady,
  anyChatbotReady,
  insuranceConfig,
  insuranceMessages,
  moduleEmailFrom,
  moduleInstructions,
  name,
  readSetupBytes,
  relocationConfig,
  relocationMessages,
  repaymentGaps,
  repaymentMessages,
  repaymentReady,
  ticketsReady,
  timezone
} from '../../utils/setup-store'

function documentTags() {
  return {
    diagnostic: tagsOf('repayment/diagnostic.docx'),
    plan: tagsOf('repayment/plan.docx'),
    protocole: tagsOf('repayment/protocole.docx')
  }
}

function tagsOf(id: string): string[] | null {
  const bytes = readSetupBytes(id)
  return bytes ? repaymentDocumentTags(bytes) : null
}

export function getSetup(c: AuthContext) {
  const tickets = ticketsReady()
  const repayment = repaymentReady()
  return c.json({
    data: {
      name: name(),
      timezone: timezone(),
      tickets,
      repayments: repayment
        ? {
            ...repayment,
            messages: repaymentMessages(),
            documentTags: documentTags()
          }
        : null,
      repaymentGaps: repayment ? [] : repaymentGaps(),
      relocation: {
        config: relocationConfig(),
        messages: relocationMessages(),
        instructions: moduleInstructions('relocation') ?? '',
        senderEmail: moduleEmailFrom('relocation')
      },
      insurance: {
        config: insuranceConfig(),
        messages: insuranceMessages(),
        instructions: moduleInstructions('assurances') ?? '',
        senderEmail: moduleEmailFrom('insurance')
      },
      docxSkillIds: tickets ? ['replies'] : [],
      about: aboutReady(),
      chatbot: anyChatbotReady(),
      erpOutboundReady: hasOttoPullToken()
    }
  })
}
