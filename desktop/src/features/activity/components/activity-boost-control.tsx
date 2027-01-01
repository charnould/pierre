import type { Activity, ActivityListItem } from '@pierre/shared/activities'
import { SmilePlus } from 'lucide-react'
import { useState } from 'react'

import { canBoostActivity, currentActivityBoost } from '@/features/activity/lib/activity-boost'
import {
  ACTIVITY_BOOST_EMOJIS,
  ACTIVITY_BOOST_QUICK_EMOJIS,
  type ActivityBoostEmoji
} from '@/features/activity/lib/activity-boosts'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'

export function ActivityBoostControl(p: {
  activity: Activity | ActivityListItem
  currentUser: string
  onBoost: (emoji: ActivityBoostEmoji | null) => void | Promise<void>
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const eligible = canBoostActivity(p.activity, p.currentUser)
  const mine = currentActivityBoost('reaction' in p.activity ? p.activity.reaction : null)
  const reactions = 'reactions' in p.activity ? p.activity.reactions : {}
  const others = [...new Set(Object.values(reactions).filter(Boolean))].filter((e) => e !== mine)
  if (!eligible && !others.length && !mine) return null

  function apply(emoji: ActivityBoostEmoji | null) {
    void p.onBoost(emoji)
    setOpen(false)
  }
  function cell(emoji: ActivityBoostEmoji, pre = '') {
    return (
      <Button
        key={`${pre}${emoji}`}
        type="button"
        variant="ghost"
        size="emoji"
        aria-label={`Boost ${emoji}`}
        aria-pressed={mine === emoji}
        onClick={() => apply(mine === emoji ? null : emoji)}
      >
        {emoji}
      </Button>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {others.length ? (
        <p className="text-muted-foreground text-xs leading-4" aria-label="Boosts">
          {others.join(' ')}
        </p>
      ) : null}
      {eligible ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            disabled={p.disabled}
            aria-label={mine ? `Modifier le boost ${mine}` : 'Booster'}
            aria-pressed={Boolean(mine)}
            render={<Button type="button" variant="outline" size="xs" className="w-fit" />}
          >
            {mine ?? <SmilePlus aria-hidden />}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <div className="flex flex-wrap gap-1">
              {ACTIVITY_BOOST_QUICK_EMOJIS.map((e) => cell(e, 'q-'))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {ACTIVITY_BOOST_EMOJIS.map((e) => cell(e))}
            </div>
            {mine ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => apply(null)}
              >
                Retirer le boost
              </Button>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : mine ? (
        <p className="text-muted-foreground text-xs leading-4">{mine}</p>
      ) : null}
    </div>
  )
}
