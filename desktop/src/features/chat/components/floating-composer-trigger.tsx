import { Search } from 'lucide-react'

import { Button } from '@/shared/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

const LABEL = 'Rechercher ou demander'

/** Bouton de la barre de titre. Le point signale une réponse reçue barre refermée. */
export function FloatingComposerTrigger(p: {
  isOpen: boolean
  hasUnread: boolean
  onToggle: () => void
}) {
  return (
    <span className="no-drag flex" data-composer-trigger="">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="relative"
              aria-label={p.hasUnread ? `${LABEL}, réponse non lue` : LABEL}
              aria-expanded={p.isOpen}
              onClick={p.onToggle}
            />
          }
        >
          <Search />
          {p.hasUnread && (
            <span
              data-unread-dot=""
              className="bg-primary pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full"
            />
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom">{LABEL}</TooltipContent>
      </Tooltip>
    </span>
  )
}
