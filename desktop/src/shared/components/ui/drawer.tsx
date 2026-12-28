import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import { cn } from 'cn'
import * as React from 'react'
import { use } from 'react'

const DrawerModalContext = React.createContext<DrawerPrimitive.Root.Props['modal']>(true)

function Drawer({ modal = true, swipeDirection = 'right', ...props }: DrawerPrimitive.Root.Props) {
  return (
    <DrawerModalContext value={modal}>
      <DrawerPrimitive.Root
        data-slot="drawer"
        modal={modal}
        swipeDirection={swipeDirection}
        {...props}
      />
    </DrawerModalContext>
  )
}

function DrawerContent({
  className,
  children,
  variant = 'default',
  ...props
}: DrawerPrimitive.Popup.Props & {
  variant?: 'default' | 'inspector' | 'activity'
}) {
  const modal = use(DrawerModalContext)

  return (
    <DrawerPrimitive.Portal data-slot="drawer-portal">
      {modal === true && (
        <DrawerPrimitive.Backdrop
          data-slot="drawer-overlay"
          className={cn(
            'ease-pierre-drawer bg-foreground/10 fixed inset-x-0 top-(--titlebar-height) bottom-0 z-50 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-450 select-none data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] data-starting-style:opacity-0 data-swiping:duration-0 supports-backdrop-filter:backdrop-blur-xs',
            (variant === 'activity' || variant === 'inspector') &&
              'bg-foreground/8 supports-backdrop-filter:backdrop-blur-none'
          )}
        />
      )}
      <DrawerPrimitive.Viewport
        data-slot="drawer-viewport"
        data-modal={modal}
        className="pointer-events-none fixed inset-x-0 top-(--titlebar-height) bottom-0 z-50 select-none data-[modal=true]:pointer-events-auto"
      >
        <DrawerPrimitive.Popup
          data-slot="drawer-popup"
          data-swipe-axis="x"
          data-drawer-variant={variant}
          className={cn(
            'group/drawer-popup bg-popover text-popover-foreground pointer-events-auto fixed top-(--titlebar-height) bottom-0 z-50 m-(--drawer-inset,0px) flex h-(--drawer-height,auto) min-h-0 w-(--drawer-content-width,75%) transform-[translate3d(var(--translate-x,0px),0,0)] flex-row text-sm transition-transform duration-450 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform outline-none select-none',
            'data-[swipe-direction=left]:left-0 data-[swipe-direction=left]:origin-left data-[swipe-direction=left]:border-r data-[swipe-direction=left]:[--closed-transform:translate3d(calc(-100%-var(--drawer-inset,0px)-2px),0,0)] data-[swipe-direction=left]:[--translate-x:var(--drawer-swipe-movement-x)]',
            'data-[swipe-direction=right]:right-0 data-[swipe-direction=right]:origin-right data-[swipe-direction=right]:border-l data-[swipe-direction=right]:[--closed-transform:translate3d(calc(100%+var(--drawer-inset,0px)+2px),0,0)] data-[swipe-direction=right]:[--translate-x:var(--drawer-swipe-movement-x)]',
            'data-ending-style:transform-(--closed-transform) data-ending-style:opacity-[0.9999] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] data-starting-style:transform-(--closed-transform) data-swiping:duration-0',
            variant === 'default' &&
              'data-[swipe-direction=left]:rounded-r-xl data-[swipe-direction=right]:rounded-l-xl sm:[--drawer-content-width:24rem]',
            variant === 'inspector' &&
              'bg-background ease-pierre-drawer rounded-md border shadow-md transition-[transform,opacity] [--drawer-inset:1rem] sm:[--drawer-content-width:60rem]',
            variant === 'activity' &&
              'bg-background ease-pierre-drawer rounded-md border shadow-md transition-[transform,opacity] [--drawer-content-width:var(--work-column-width)] [--drawer-inset:1rem] data-[swipe-direction=left]:rounded-md data-[swipe-direction=left]:border',
            className
          )}
          {...props}
        >
          <DrawerPrimitive.Content
            data-slot="drawer-content"
            className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain rounded-[inherit] select-text group-data-swiping/drawer-popup:select-none"
          >
            {children}
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPrimitive.Portal>
  )
}

function DrawerHeader({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & { variant?: 'default' | 'chrome' }) {
  return (
    <div
      data-slot="drawer-header"
      data-variant={variant}
      className={cn(
        'no-drag flex shrink-0 flex-row items-center gap-2 text-start data-[variant=chrome]:px-4 data-[variant=chrome]:pt-3.5 data-[variant=chrome]:pb-2.5 data-[variant=default]:px-6 data-[variant=default]:pt-4 data-[variant=default]:pb-4',
        className
      )}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  variant = 'default',
  ...props
}: DrawerPrimitive.Title.Props & { variant?: 'default' | 'inspector-id' }) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      data-variant={variant}
      className={cn(
        'font-heading text-foreground text-base font-medium data-[variant=inspector-id]:truncate data-[variant=inspector-id]:font-sans data-[variant=inspector-id]:text-sm data-[variant=inspector-id]:leading-5 data-[variant=inspector-id]:whitespace-nowrap data-[variant=inspector-id]:tabular-nums',
        className
      )}
      {...props}
    />
  )
}

export { Drawer, DrawerContent, DrawerHeader, DrawerTitle }
