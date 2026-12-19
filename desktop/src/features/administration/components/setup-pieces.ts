import { type InsuranceWorkflowStep, postalWorkflowSteps } from '@pierre/shared/insurance'

export type SetupPiece = {
  id: string
  done: boolean
  label: string
}

export type ModuleDocumentSpec = {
  id: string
  fieldId: string
  label: string
  description: string
}

export const REPAYMENT_DOCUMENTS: readonly ModuleDocumentSpec[] = [
  {
    id: 'repayment/plan.docx',
    fieldId: 'setup-document-plan',
    label: 'Plan d’apurement',
    description: 'Modèle Word du plan d’apurement.'
  },
  {
    id: 'repayment/protocole.docx',
    fieldId: 'setup-document-protocole',
    label: 'Protocole de cohésion sociale',
    description: 'Modèle Word du protocole de cohésion sociale.'
  },
  {
    id: 'repayment/diagnostic.docx',
    fieldId: 'setup-document-diagnostic',
    label: 'Diagnostic social et financier',
    description: 'Modèle Word du diagnostic social et financier.'
  },
  {
    id: 'repayment/courrier.docx',
    fieldId: 'setup-document-courrier',
    label: 'Courrier standard',
    description: 'Modèle Word du courrier postal du dossier.'
  }
]

export function insuranceDocumentsFromWorkflow(
  workflow: readonly InsuranceWorkflowStep[]
): ModuleDocumentSpec[] {
  return postalWorkflowSteps(workflow).map((step) => ({
    id: `insurance/letters/${step.id}.docx`,
    fieldId: `setup-document-insurance-${step.id}`,
    label: step.label,
    description:
      step.channel === 'lrar'
        ? 'Modèle Word de la mise en demeure LRAR.'
        : 'Modèle Word du courrier postal de relance.'
  }))
}

export function recordedPhrase(label: string): string {
  if (label === 'Messages') return 'Messages, enregistrés'
  if (
    label.startsWith('Courrier') ||
    label.startsWith('Modèle ') ||
    label === 'Plan d’apurement' ||
    label === 'Protocole de cohésion sociale' ||
    label === 'Diagnostic social et financier' ||
    label === 'Prompt système'
  ) {
    return `${label}, enregistré`
  }
  return `${label}, enregistrée`
}

function stored(texts: Record<string, string | null>, id: string): boolean {
  const value = texts[id]
  return typeof value === 'string' && value.trim().length > 0
}

function piece(id: string, done: boolean, label: string): SetupPiece {
  return { id, done, label }
}

function configuration(id: string, texts: Record<string, string | null>): SetupPiece {
  return piece(id, stored(texts, id), 'Configuration')
}

function consigne(id: string, texts: Record<string, string | null>): SetupPiece {
  return piece(id, stored(texts, id), 'Prompt système')
}

function binary(id: string, binaries: readonly string[], label: string): SetupPiece {
  return piece(id, binaries.includes(id), label)
}

export function setupPieces(
  entry: string,
  texts: Record<string, string | null>,
  binaries: readonly string[],
  chatbotId = 'default'
): SetupPiece[] {
  if (entry === 'chatbots/default') {
    const id = chatbotId.trim() || 'default'
    return [configuration(`chatbots/${id}`, texts), consigne(`chatbots/${id}/AGENTS.md`, texts)]
  }
  if (entry === 'tickets') {
    return [configuration('tickets', texts), binary('tickets/letter.docx', binaries, 'Courrier')]
  }
  if (entry === 'repayment') {
    return [
      configuration('repayment', texts),
      ...REPAYMENT_DOCUMENTS.map((document) => binary(document.id, binaries, document.label)),
      piece('repayment/messages', stored(texts, 'repayment/messages'), 'Messages')
    ]
  }
  if (entry === 'relocation') {
    return [
      configuration('relocation', texts),
      piece('relocation/messages', stored(texts, 'relocation/messages'), 'Messages')
    ]
  }
  if (entry === 'insurance') {
    return [
      configuration('insurance', texts),
      piece('insurance/messages', stored(texts, 'insurance/messages'), 'Messages')
    ]
  }
  if (entry === 'about/AGENTS.md' || entry === 'report/AGENTS.md') return []
  return []
}
