import { X } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/shared/components/ui/drawer'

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
  const handleClose = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onOpenChange(false)
  }

  const header = (
    <DrawerHeader variant="chrome" className="justify-between">
      <div className="min-w-0 flex-1">
        <DrawerTitle variant="inspector-id" title={title}>
          {title}
        </DrawerTitle>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="no-drag"
        aria-label="Fermer le dossier"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={handleClose}
      >
        <X aria-hidden />
      </Button>
    </DrawerHeader>
  )

  if (embedded) {
    return (
      <>
        {header}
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
          {header}
          {body}
        </DrawerContent>
      </Drawer>
      {dialogs}
    </>
  )
}
