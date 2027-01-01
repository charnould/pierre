import type { BusinessModuleId } from '@pierre/shared/modules'
import {
  Activity,
  ArrowRightLeft,
  ClipboardList,
  ClipboardPen,
  Handshake,
  House,
  Mails,
  MessageSquareReply,
  PiggyBank,
  ShieldCheck,
  SlidersHorizontal,
  SquareTerminal,
  Workflow
} from 'lucide-react'
import type { ComponentType } from 'react'

export type PanelIdentity = {
  icon: ComponentType<{
    className?: string
    size?: number
    strokeWidth?: number
  }>
  label: string
}

type TabDefinition = {
  id: string
  identity: PanelIdentity
  guestAccessible?: boolean
  moduleId?: BusinessModuleId
  administratorOnly?: boolean
}

function panelTab<const Id extends BusinessModuleId>(
  id: Id,
  icon: PanelIdentity['icon'],
  label: string
) {
  return {
    id,
    identity: { icon, label },
    moduleId: id
  } as const
}

export const TAB_REGISTRY = [
  { id: 'home', identity: { icon: House, label: 'Accueil' } },
  panelTab('tickets', MessageSquareReply, 'Réclamations'),
  panelTab('automations', Workflow, 'Rapports'),
  panelTab('intake', ClipboardPen, 'Formulaires'),
  panelTab('bulk', Mails, 'Campagnes'),
  panelTab('about', Activity, 'Dossiers'),
  panelTab('repayment', PiggyBank, 'Impayés'),
  panelTab('insurance', ShieldCheck, 'Assurances'),
  panelTab('relocation', ArrowRightLeft, 'Relocation'),
  panelTab('attributions', ClipboardList, 'Attributions'),
  panelTab('ventes', Handshake, 'Ventes'),
  {
    id: 'administration',
    identity: { icon: SquareTerminal, label: 'Administration' },
    administratorOnly: true
  },
  {
    id: 'settings',
    identity: { icon: SlidersHorizontal, label: 'Paramètres' },
    guestAccessible: true
  }
] as const satisfies readonly TabDefinition[]

export type Tab = (typeof TAB_REGISTRY)[number]['id']

const registryById = Object.fromEntries(TAB_REGISTRY.map((entry) => [entry.id, entry])) as Record<
  Tab,
  (typeof TAB_REGISTRY)[number]
>

/** Modules annoncés dont l’écran n’existe pas encore. */
export const PANEL_FLAGS: Partial<Record<Tab, boolean>> = { attributions: false, ventes: false }

export const PANEL_IDENTITY = Object.fromEntries(
  TAB_REGISTRY.map((e) => [e.id, e.identity])
) as Record<Tab, PanelIdentity>
export function isTab(value: string): value is Tab {
  return Object.hasOwn(registryById, value)
}
export function isGuestAccessibleTab(tab: Tab): boolean {
  const entry: TabDefinition = registryById[tab]
  return entry.guestAccessible ?? false
}
export function canAccessTab(
  tab: Tab,
  user: {
    isAdministrator: boolean
    moduleIds: readonly BusinessModuleId[]
  } | null
): boolean {
  if (isGuestAccessibleTab(tab)) return true
  if (!user) return false
  const { administratorOnly, moduleId }: TabDefinition = registryById[tab]
  if (administratorOnly) return user.isAdministrator
  return !moduleId || (PANEL_FLAGS[tab] !== false && user.moduleIds.includes(moduleId))
}

let tabPreloader: ((tab: Tab) => void) | null = null

export function registerTabPreloader(preloader: (tab: Tab) => void): void {
  tabPreloader = preloader
}

export function preloadTab(tab: Tab): void {
  tabPreloader?.(tab)
}
