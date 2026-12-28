import { cn } from 'cn'
import * as React from 'react'

function Skeleton({
  className,
  shape = 'default',
  ...props
}: React.ComponentProps<'div'> & { shape?: 'default' | 'circle' }) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        'bg-muted animate-pulse rounded-md motion-reduce:animate-none',
        shape === 'circle' && 'rounded-full',
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
