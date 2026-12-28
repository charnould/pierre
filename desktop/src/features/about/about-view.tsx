import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import {
  AboutContextColumn,
  type AboutFormState
} from '@/features/about/components/about-context-column'
import { AboutOutputPanel } from '@/features/about/components/about-output-panel'
import {
  ABOUT_YEAR_END,
  ABOUT_YEAR_START,
  aboutOutputHeaderMeta,
  aboutOutputHeaderTitle,
  type AboutSubject,
  buildSummaryPayload
} from '@/features/about/lib/about-form'
import { KNOWLEDGE_SKILL } from '@/features/tickets/lib/knowledge-skills'
import { ModuleGate } from '@/shared/components/module-gate'
import { Button } from '@/shared/components/ui/button'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup
} from '@/shared/components/ui/resizable'
import { useDebouncedPatch } from '@/shared/hooks/use-debounced-patch'
import { useWorkflowGeneration } from '@/shared/hooks/use-workflow-generation'
import { mergeAttachmentFiles } from '@/shared/lib/attachment-files'
import { isTypingInField } from '@/shared/lib/dom-utils'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'
import type { Tab } from '@/shared/lib/tab-registry'
import {
  defaultWorkflowPanelLayout,
  resolveWorkflowOutputSplit,
  splitFromLayout,
  WORKFLOW_PANEL_CONTEXTE,
  WORKFLOW_PANEL_OUTPUT,
  WORKFLOW_SPLIT_DEFAULT_CONTEXTE
} from '@/shared/lib/ui-settings/workflow-output'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'

const DEFAULT_FORM: AboutFormState = {
  subject: 'locataire',
  entityId: '',
  years: [ABOUT_YEAR_START, ABOUT_YEAR_END],
  context: ''
}

export function AboutView({
  hidden,
  settings,
  onNavigate,
  agentName
}: {
  hidden: boolean
  settings: Settings
  onNavigate: (tab: Tab) => void
  agentName: string
}) {
  const { settings: uiSettings, loading, patchWorkflow: commitWorkflow } = useUiSettings()
  const { patch: patchWorkflow, cancel: cancelWorkflowPatch } = useDebouncedPatch({
    delayMs: 400,
    commit: commitWorkflow
  })

  const [form, setForm] = useState<AboutFormState>(DEFAULT_FORM)
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [fileErrors, setFileErrors] = useState<string[]>([])
  const [submitted, setSubmitted] = useState<{
    subject: AboutSubject
    entityId: string
    years: [number, number]
  } | null>(null)
  const prevSubjectRef = useRef<AboutSubject>(form.subject)
  const wasHiddenRef = useRef(hidden)

  const outputSplit = resolveWorkflowOutputSplit(uiSettings.workflow, 'aboutOutputSplit')
  const lastPatchedSplitRef = useRef<number | null>(null)
  useEffect(() => {
    if (loading) cancelWorkflowPatch()
  }, [loading, cancelWorkflowPatch])

  const { state, convId, generate, cancel, clearOutput, resetConvId } = useWorkflowGeneration({
    url: settings.url,
    captureReasoning: true
  })
  const { output, workParts, reasoningDuration, isStreaming, isReasoningPhase, errMsg } = state
  const hasOutputText = !!output.trim()
  const canSubmit = form.entityId.trim().length > 0 && form.years[0] <= form.years[1]

  useEffect(() => {
    if (!wasHiddenRef.current && hidden) {
      cancel()
      releaseConversationVm(settings.url, convId.current)
    }
    wasHiddenRef.current = hidden
  }, [hidden, cancel, convId, settings.url])

  useEffect(() => {
    if (prevSubjectRef.current !== form.subject && !isStreaming) {
      clearOutput()
      setSubmitted(null)
      resetConvId()
    }
    prevSubjectRef.current = form.subject
  }, [form.subject, isStreaming, clearOutput, resetConvId])

  async function runGenerate() {
    const url = settings.url
    if (!url || !canSubmit || isStreaming) return
    const payload = buildSummaryPayload({
      about_subject: form.subject,
      identifiant: form.entityId,
      year_from: form.years[0],
      year_to: form.years[1],
      context: form.context
    })
    setSubmitted({
      subject: form.subject,
      entityId: form.entityId.trim(),
      years: form.years
    })
    await generate({
      url,
      conv_id: convId.current,
      payload: JSON.stringify(payload),
      id_skill: KNOWLEDGE_SKILL.aboutSummary,
      files: pendingFiles,
      captureReasoning: true
    })
  }

  const onWindowKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (isStreaming) {
        e.preventDefault()
        cancel()
      } else if (!isTypingInField(e.target)) {
        e.preventDefault()
        cancel()
        clearOutput()
        setForm(DEFAULT_FORM)
        setPendingFiles([])
        setFileErrors([])
        setSubmitted(null)
        resetConvId()
        onNavigate('home')
      }
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit && !isStreaming) {
      e.preventDefault()
      void runGenerate()
    }
  })

  useEffect(() => {
    if (hidden) return
    function onKeyDown(e: KeyboardEvent) {
      return onWindowKeyDown(e)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hidden])

  async function copyText(text: string, setCopied: (v: boolean) => void) {
    try {
      await window.api.writeClipboard(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch (err) {
      console.error('[copy] Failed to write clipboard:', err)
    }
  }

  const panelReady = !loading && !hidden
  const shown = submitted ?? form

  return (
    <ModuleGate entry="about" hidden={hidden}>
      <div
        data-tab-panel
        className={cn(
          'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          hidden ? 'hidden' : 'flex'
        )}
      >
        {panelReady ? (
          <ResizablePanelGroup
            key={`aboutOutputSplit-${outputSplit.contextePercent ?? WORKFLOW_SPLIT_DEFAULT_CONTEXTE}`}
            id="about-view"
            orientation="horizontal"
            defaultLayout={defaultWorkflowPanelLayout(outputSplit)}
            onLayoutChanged={(layout) => {
              const nextSplit = splitFromLayout(layout)
              if (
                nextSplit.contextePercent === outputSplit.contextePercent ||
                lastPatchedSplitRef.current === nextSplit.contextePercent
              ) {
                return
              }
              lastPatchedSplitRef.current = nextSplit.contextePercent ?? null
              patchWorkflow({ aboutOutputSplit: nextSplit })
            }}
            className="min-h-0 flex-1"
          >
            <ResizablePanel
              id={WORKFLOW_PANEL_CONTEXTE}
              minSize="20%"
              maxSize="45%"
              className="flex min-h-0 min-w-0 flex-col overflow-hidden"
            >
              <AboutContextColumn
                agentName={agentName}
                form={form}
                onPatch={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
                files={pendingFiles}
                fileErrors={fileErrors}
                onAddFiles={(incoming) =>
                  setPendingFiles((current) => {
                    const result = mergeAttachmentFiles(current, incoming)
                    setFileErrors(result.errors)
                    return result.files
                  })
                }
                onRemoveFile={(index) => {
                  setPendingFiles((current) => current.filter((_, i) => i !== index))
                  setFileErrors([])
                }}
                isStreaming={isStreaming}
                primaryAction={
                  <Button
                    type="button"
                    className="w-full"
                    disabled={!canSubmit || isStreaming}
                    onClick={() => {
                      if (hasOutputText) clearOutput()
                      void runGenerate()
                    }}
                  >
                    {hasOutputText ? 'Regénérer la synthèse' : 'Générer la synthèse'}
                  </Button>
                }
                errMsg={errMsg}
              />
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel
              id={WORKFLOW_PANEL_OUTPUT}
              minSize="40%"
              className="flex min-h-0 min-w-0 flex-col overflow-hidden"
            >
              <AboutOutputPanel
                url={settings.url}
                reasoningDisplay="expanded"
                workParts={workParts}
                reasoningDuration={reasoningDuration}
                isStreaming={isStreaming}
                isReasoningPhase={isReasoningPhase}
                hasOutput={hasOutputText}
                output={output}
                title={aboutOutputHeaderTitle(shown.subject, shown.entityId)}
                meta={aboutOutputHeaderMeta(shown.years[0], shown.years[1])}
                onCopy={copyText}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : null}
      </div>
    </ModuleGate>
  )
}
