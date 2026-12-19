import type { ReactNode } from 'react'

import { Drawer, DrawerContent, DrawerTitle } from '@/shared/components/ui/drawer'

export function InspectorDrawerShell({
  title,
  open,
  embedded = false,
  onOpenChange,
  onOpenChangeComplete,
  body,
  dialogs
}: {
  title: string
  open: boolean
  embedded?: boolean
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  body: ReactNode
  dialogs?: ReactNode
}) {
  const srTitle = <DrawerTitle className="sr-only">{title}</DrawerTitle>

  if (embedded) {
    return (
      <>
        {srTitle}
        {body}
        {dialogs}
      </>
    )
  }

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={onOpenChangeComplete}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector">
          {srTitle}
          {body}
        </DrawerContent>
      </Drawer>
      {dialogs}
    </>
  )
}
