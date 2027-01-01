import type { UserPrincipal } from '@pierre/shared/users'
import { CircleQuestionMark, CircleUserRound, LayoutDashboard, Settings } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { PANEL_IDENTITY, preloadTab } from '@/shared/lib/tab-registry'
import type { Tab } from '@/shared/lib/tab-registry'
import { cn } from '@/shared/lib/utils'

const USER_MANUAL_URL = 'https://charnould.github.io/pierre/utiliser/'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.platform)

const TITLE_BAR_ICONS = {
  home: LayoutDashboard,
  administration: Settings,
  settings: CircleUserRound
} as const

type TitleBarProps = {
  activeTab: Tab
  user: UserPrincipal | null
  notifications: ReactNode
  composer: ReactNode
  onTabChange: (tab: Tab) => void
}

function TitleBarTabButton({
  tab,
  active,
  onTabChange
}: {
  tab: 'home' | 'administration' | 'settings'
  active: boolean
  onTabChange: (tab: Tab) => void
}) {
  const identity = PANEL_IDENTITY[tab]
  const Icon = TITLE_BAR_ICONS[tab]

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={identity.label}
            aria-current={active ? 'page' : undefined}
            onPointerEnter={() => preloadTab(tab)}
            onClick={() => onTabChange(tab)}
          />
        }
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent side="bottom">{identity.label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * One cluster, opposite native window controls (trailing on mac, leading elsewhere).
 */
export function TitleBar({ activeTab, user, notifications, composer, onTabChange }: TitleBarProps) {
  return (
    <header
      className="drag bg-background relative z-20 flex h-(--titlebar-height) w-full shrink-0 items-center"
      data-pierre-titlebar=""
    >
      {user ? (
        <div className={cn('no-drag flex shrink-0 items-center gap-0.5', IS_MAC && 'ms-auto')}>
          <TitleBarTabButton tab="home" active={activeTab === 'home'} onTabChange={onTabChange} />
          {notifications}
          {composer}
          <TitleBarTabButton
            tab="settings"
            active={activeTab === 'settings'}
            onTabChange={onTabChange}
          />
          {user.isAdministrator ? (
            <TitleBarTabButton
              tab="administration"
              active={activeTab === 'administration'}
              onTabChange={onTabChange}
            />
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Manuel"
                  onClick={() => void window.api.openExternal(USER_MANUAL_URL)}
                />
              }
            >
              <CircleQuestionMark />
            </TooltipTrigger>
            <TooltipContent side="bottom">Manuel</TooltipContent>
          </Tooltip>
        </div>
      ) : null}
    </header>
  )
}
