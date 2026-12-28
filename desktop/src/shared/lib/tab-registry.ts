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
  navGroup: 'home' | 'panel' | 'footer'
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
    navGroup: 'panel',
    identity: { icon, label },
    moduleId: id
  } as const
}

export const TAB_REGISTRY = [
  { id: 'home', navGroup: 'home', identity: { icon: House, label: 'Accueil' } },
  panelTab('tickets', MessageSquareReply, 'Répondre aux réclamations'),
  panelTab('automations', Workflow, 'Créer des automatisations'),
  panelTab('intake', ClipboardPen, 'Collecter des données'),
  panelTab('bulk', Mails, 'Contacter par lots'),
  panelTab('about', Activity, 'Obtenir une synthèse'),
  panelTab('repayment', PiggyBank, 'Piloter les impayés'),
  panelTab('insurance', ShieldCheck, 'Renouveler les assurances'),
  panelTab('relocation', ArrowRightLeft, 'Piloter la relocation'),
  panelTab('attributions', ClipboardList, 'Piloter les attributions'),
  panelTab('ventes', Handshake, 'Piloter les ventes'),
  {
    id: 'administration',
    navGroup: 'footer',
    identity: { icon: SquareTerminal, label: 'Administration' },
    administratorOnly: true
  },
  {
    id: 'settings',
    navGroup: 'footer',
    identity: { icon: SlidersHorizontal, label: 'Paramètres' },
    guestAccessible: true
  }
] as const satisfies readonly TabDefinition[]

export type Tab = (typeof TAB_REGISTRY)[number]['id']

const registryById = Object.fromEntries(TAB_REGISTRY.map((entry) => [entry.id, entry])) as Record<
  Tab,
  (typeof TAB_REGISTRY)[number]
>

export const PANEL_FLAGS = {
  attributions: false,
  ventes: false
} as const satisfies Partial<Record<Tab, boolean>>
export function isPanelTabVisible(tab: Tab): boolean {
  return (PANEL_FLAGS as Partial<Record<Tab, boolean>>)[tab] ?? true
}
export const TABS = TAB_REGISTRY.map((entry) => entry.id)
export const PANEL_NAV_TABS = TAB_REGISTRY.filter(
  (e) => e.navGroup === 'panel' && isPanelTabVisible(e.id)
).map<Tab>((e) => e.id)
export const GUEST_ACCESSIBLE_TABS = TAB_REGISTRY.filter(
  (e) => 'guestAccessible' in e && e.guestAccessible
).map<Tab>((e) => e.id)
export const PANEL_IDENTITY = Object.fromEntries(
  TAB_REGISTRY.map((e) => [e.id, e.identity])
) as Record<Tab, PanelIdentity>
export function isTab(value: string): value is Tab {
  return Object.hasOwn(registryById, value)
}
export function isGuestAccessibleTab(tab: Tab): boolean {
  const entry = registryById[tab]
  return entry && 'guestAccessible' in entry && entry.guestAccessible
}
export function moduleIdForTab(tab: Tab): BusinessModuleId | null {
  const entry = registryById[tab]
  return entry && 'moduleId' in entry ? entry.moduleId : null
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
  const entry = registryById[tab]
  if ('administratorOnly' in entry && entry.administratorOnly) return user.isAdministrator
  const moduleId = moduleIdForTab(tab)
  return !moduleId || (isPanelTabVisible(tab) && user.moduleIds.includes(moduleId))
}

let tabPreloader: ((tab: Tab) => void) | null = null

export function registerTabPreloader(preloader: (tab: Tab) => void): void {
  tabPreloader = preloader
}

export function preloadTab(tab: Tab): void {
  tabPreloader?.(tab)
}
