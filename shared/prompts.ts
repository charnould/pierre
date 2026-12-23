export const PROMPTS = [
  {
    id: 'about',
    label: 'Synthèses',
    access: 'about',
    autonomous: false
  },
  {
    id: 'report',
    label: 'Automatisations',
    access: 'automations',
    autonomous: true
  },
  {
    id: 'replies',
    label: 'Réclamations',
    access: 'tickets',
    autonomous: false
  },
  {
    id: 'repayment',
    label: 'Impayés',
    access: 'repayment',
    autonomous: false
  },
  {
    id: 'relocation',
    label: 'Relocation',
    access: 'relocation',
    autonomous: false
  },
  {
    id: 'insurance',
    label: 'Assurances',
    access: 'insurance',
    autonomous: false
  }
] as const

export type PromptId = (typeof PROMPTS)[number]['id']

export function promptById(id: string) {
  return PROMPTS.find((prompt) => prompt.id === id) ?? null
}

export function isPromptId(id: string): id is PromptId {
  return promptById(id) !== null
}
