'use client'

import { cn } from 'cn'
import * as React from 'react'

function Table({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<'table'> & { containerClassName?: string }) {
  return (
    <div
      data-slot="table-container"
      className={cn('relative w-full overflow-x-auto bg-transparent', containerClassName)}
    >
      <table
        data-slot="table"
        className={cn('text-table w-full caption-bottom tabular-nums', className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={className} {...props} />
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={className} {...props} />
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('bg-muted/50 border-t font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  )
}

function TableRow({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'tr'> & {
  variant?: 'default' | 'board'
}) {
  return (
    <tr
      data-slot="table-row"
      data-variant={variant === 'board' ? 'board' : undefined}
      className={cn(
        'hover:bg-muted/50 has-aria-expanded:bg-muted data-[state=selected]:bg-muted transition-colors',
        variant === 'board' &&
          'group/row border-border/60 focus-visible:ring-ring/20 hover:bg-muted/40 data-checked:bg-muted/60 cursor-pointer border-b focus-visible:ring-2 focus-visible:outline-none',
        className
      )}
      {...props}
    />
  )
}

function TableHead({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'th'> & {
  variant?: 'default' | 'board'
}) {
  return (
    <th
      scope="col"
      data-slot="table-head"
      data-variant={variant === 'board' ? 'board' : undefined}
      className={cn(
        'text-muted-foreground text-left align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0',
        variant === 'board'
          ? 'border-border/40 bg-background h-9 border-r px-3 font-mono text-xs leading-4 font-medium last:border-r-0 data-[flush=true]:px-0 data-[pinned=start]:sticky data-[pinned=start]:z-30'
          : 'h-7 px-2 text-[12px] leading-4 font-semibold',
        className
      )}
      {...props}
    />
  )
}

function TableCell({
  className,
  variant = 'default',
  flush = false,
  ...props
}: React.ComponentProps<'td'> & {
  variant?: 'default' | 'board'
  flush?: boolean
}) {
  return (
    <td
      data-slot="table-cell"
      data-variant={variant === 'board' ? 'board' : undefined}
      className={cn(
        'align-middle [&_[data-slot=date-field]]:justify-self-start [&_[data-slot=input-group]]:justify-self-start [&_[data-slot=select-trigger]]:justify-self-start [&:has([role=checkbox])]:pr-0',
        variant === 'board'
          ? 'border-border/40 data-[pinned=start]:bg-background group-hover/row:data-[pinned=start]:bg-muted group-data-checked/row:data-[pinned=start]:bg-muted group-data-[state=selected]/row:data-[pinned=start]:bg-muted h-9 border-r px-3 py-0 font-sans text-[13px] leading-5 whitespace-nowrap last:border-r-0 data-[flush=true]:px-0 data-[mono=true]:font-mono data-[pinned=start]:sticky data-[pinned=start]:z-10'
          : 'h-10 px-2 py-1 whitespace-normal',
        flush && 'p-0',
        className
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('text-muted-foreground mt-4 text-xs leading-4', className)}
      {...props}
    />
  )
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
