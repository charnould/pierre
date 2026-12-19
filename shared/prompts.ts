export const PROMPTS = [
  {
    id: 'about',
    label: 'Générer une synthèse',
    access: 'about'
  },
  {
    id: 'report',
    label: 'Générer un rapport',
    access: 'automations'
  },
  {
    id: 'replies',
    label: 'Répondre à une réclamation',
    access: 'tickets'
  },
  {
    id: 'repayment',
    label: 'Assister sur un dossier d’impayés',
    access: 'repayment'
  }
] as const

export type PromptId = (typeof PROMPTS)[number]['id']

export function promptById(id: string) {
  return PROMPTS.find((prompt) => prompt.id === id) ?? null
}

export function isPromptId(id: string): id is PromptId {
  return promptById(id) !== null
}
