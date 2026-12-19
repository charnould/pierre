import type { AutomationRunTarget } from '@/features/automations/lib/automation-runs'

/** Open an automation HTML report in the offline modal shell. */
export function openAutomationRun(target: AutomationRunTarget): void {
  const html = target.content?.trim()
  if (html) {
    void window.api?.openAutomationReport({ html })
  }
}
