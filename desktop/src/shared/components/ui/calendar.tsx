import { cn } from 'cn'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import * as React from 'react'
import { useEffect, useRef } from 'react'
import { type DayButton, DayPicker, getDefaultClassNames, type Locale } from 'react-day-picker'

import { Button, buttonVariants } from './button'

function CalendarDayButton({
  className,
  day,
  modifiers,
  locale,
  ...props
}: React.ComponentProps<typeof DayButton> & { locale?: Partial<Locale> }) {
  const ref = useRef<HTMLButtonElement>(null)
  const isFocused = Boolean(modifiers['focused'])
  useEffect(() => {
    if (isFocused) ref.current?.focus()
  }, [isFocused])

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-day={day.date.toLocaleDateString(locale?.code)}
      data-selected-single={modifiers['selected']}
      className={cn(
        'group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-ring/40 data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-1 [&>span]:text-xs [&>span]:opacity-70',
        getDefaultClassNames().day,
        className
      )}
      {...props}
    />
  )
}

function CalendarRoot({
  className,
  rootRef,
  ...rootProps
}: React.ComponentProps<'div'> & { rootRef?: React.Ref<HTMLDivElement> }) {
  return <div data-slot="calendar" ref={rootRef} className={cn(className)} {...rootProps} />
}

function CalendarChevron({
  className,
  orientation,
  ...iconProps
}: {
  className?: string
  orientation?: 'left' | 'right' | 'up' | 'down'
}) {
  if (orientation === 'left')
    return <ChevronLeftIcon className={cn('size-4', className)} {...iconProps} />
  if (orientation === 'right')
    return <ChevronRightIcon className={cn('size-4', className)} {...iconProps} />
  return <ChevronDownIcon className={cn('size-4', className)} {...iconProps} />
}

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = 'label',
  buttonVariant = 'ghost',
  locale,
  formatters,
  components,
  ...props
}: React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: React.ComponentProps<typeof Button>['variant']
}) {
  const defaults = getDefaultClassNames()
  const navBtn = cn(
    buttonVariants({ variant: buttonVariant }),
    'size-(--cell-size) p-0 select-none aria-disabled:opacity-50'
  )

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn(
        'group/calendar bg-background p-2 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(7)] in-data-[slot=card-content]:bg-transparent in-data-[slot=popover-content]:bg-transparent',
        className
      )}
      captionLayout={captionLayout}
      locale={locale}
      formatters={{
        formatMonthDropdown: (date) => date.toLocaleString(locale?.code, { month: 'short' }),
        ...formatters
      }}
      classNames={{
        root: cn('w-fit', defaults.root),
        months: cn('relative flex flex-col gap-4 md:flex-row', defaults.months),
        month: cn('flex w-full flex-col gap-4', defaults.month),
        nav: cn(
          'absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1',
          defaults.nav
        ),
        button_previous: cn(navBtn, defaults.button_previous),
        button_next: cn(navBtn, defaults.button_next),
        month_caption: cn(
          'flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)',
          defaults.month_caption
        ),
        dropdowns: cn(
          'flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium',
          defaults.dropdowns
        ),
        dropdown_root: cn('relative rounded-(--cell-radius)', defaults.dropdown_root),
        dropdown: cn('bg-popover absolute inset-0 opacity-0', defaults.dropdown),
        caption_label: cn(
          'text-sm font-medium select-none',
          captionLayout !== 'label' &&
            '[&>svg]:text-muted-foreground flex items-center gap-1 rounded-(--cell-radius) [&>svg]:size-3.5',
          defaults.caption_label
        ),
        month_grid: cn('w-full border-collapse', defaults.month_grid),
        weekdays: cn('flex', defaults.weekdays),
        weekday: cn(
          'text-table text-muted-foreground flex-1 rounded-(--cell-radius) font-normal select-none',
          defaults.weekday
        ),
        week: cn('mt-2 flex w-full', defaults.week),
        day: cn(
          'group/day relative aspect-square h-full w-full rounded-(--cell-radius) p-0 text-center select-none',
          defaults.day
        ),
        today: cn(
          'bg-muted text-foreground rounded-(--cell-radius) data-[selected=true]:rounded-none',
          defaults.today
        ),
        outside: cn('text-muted-foreground aria-selected:text-muted-foreground', defaults.outside),
        disabled: cn('text-muted-foreground opacity-50', defaults.disabled),
        hidden: cn('invisible', defaults.hidden),
        ...classNames
      }}
      components={{
        Root: CalendarRoot,
        Chevron: CalendarChevron,
        DayButton: CalendarDayButton,
        ...components
      }}
      {...props}
    />
  )
}

export { Calendar }
