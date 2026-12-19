import { createPanelSplit } from './panel-split'

export const WORKFLOW_SPLIT_DEFAULT_CONTEXTE = 28
export const WORKFLOW_PANEL_CONTEXTE = 'contexte'
export const WORKFLOW_PANEL_OUTPUT = 'output'

export type WorkflowTicketsOutputSplit = {
  contextePercent?: number
}

export type WorkflowOutputSplit = WorkflowTicketsOutputSplit
export type WorkflowOutputSplitKey = 'ticketsOutputSplit' | 'aboutOutputSplit'

export type WorkflowSettingsLike = {
  ticketsOutputSplit?: WorkflowOutputSplit
  aboutOutputSplit?: WorkflowOutputSplit
}

const helpers = createPanelSplit({
  key: 'contextePercent',
  min: 20,
  max: 80,
  defaultPercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE,
  primaryPanel: WORKFLOW_PANEL_CONTEXTE,
  secondaryPanel: WORKFLOW_PANEL_OUTPUT
})

export const parseWorkflowTicketsOutputSplit = helpers.parseSplit
export const defaultWorkflowPanelLayout = helpers.defaultLayout
export const contextePercentFromLayout = helpers.percentFromLayout
export const splitFromLayout = helpers.splitFromLayout

export const resolveWorkflowOutputSplit = (
  workflow: WorkflowSettingsLike | undefined,
  key: WorkflowOutputSplitKey
): WorkflowOutputSplit =>
  parseWorkflowTicketsOutputSplit(workflow?.[key]) ?? {
    contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE
  }
