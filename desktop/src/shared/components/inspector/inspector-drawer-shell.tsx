import type { ReactNode } from 'react'

import { Drawer, DrawerContent, DrawerTitle } from '@/shared/components/ui/drawer'

export function InspectorDrawerShell(p: {
  title: string
  open: boolean
  embedded?: boolean
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  body: ReactNode
  dialogs?: ReactNode
}) {
  const srTitle = <DrawerTitle className="sr-only">{p.title}</DrawerTitle>
  return p.embedded ? (
    <>
      {srTitle}
      {p.body}
      {p.dialogs}
    </>
  ) : (
    <>
      <Drawer
        open={p.open}
        onOpenChange={p.onOpenChange}
        onOpenChangeComplete={p.onOpenChangeComplete}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector">
          {srTitle}
          {p.body}
        </DrawerContent>
      </Drawer>
      {p.dialogs}
    </>
  )
}
