'use client'

import {
  Autocomplete as AutocompletePrimitive,
  Combobox as ComboboxPrimitive
} from '@base-ui/react'
import { cn } from 'cn'
import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import * as React from 'react'
import { useRef } from 'react'

import { POPUP_MOTION, POPUP_SURFACE } from './_overlay'
import { Button } from './button'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea
} from './input-group'

const Combobox = ComboboxPrimitive.Root

/** Texte libre avec suggestions. Se compose avec les mêmes pièces que `Combobox`. */
const Autocomplete = AutocompletePrimitive.Root

function ComboboxValue(props: ComboboxPrimitive.Value.Props) {
  return <ComboboxPrimitive.Value data-slot="combobox-value" {...props} />
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  ...props
}: ComboboxPrimitive.Input.Props & {
  showTrigger?: boolean
  showClear?: boolean
}) {
  return (
    <InputGroup className={cn('w-auto', className)}>
      <ComboboxPrimitive.Input render={<InputGroupInput disabled={disabled} />} {...props} />
      {showTrigger || showClear ? (
        <InputGroupAddon align="inline-end">
          {showTrigger ? (
            <InputGroupButton
              size="icon-xs"
              variant="ghost"
              render={
                <ComboboxPrimitive.Trigger
                  data-slot="combobox-trigger"
                  className="[&_svg:not([class*='size-'])]:size-4"
                >
                  <ChevronDownIcon className="text-muted-foreground pointer-events-none size-4" />
                </ComboboxPrimitive.Trigger>
              }
              data-slot="input-group-button"
              className="group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent"
              disabled={disabled}
            />
          ) : null}
          {showClear ? (
            <ComboboxPrimitive.Clear
              data-slot="combobox-clear"
              render={<InputGroupButton variant="ghost" size="icon-xs" />}
              disabled={disabled}
            >
              <XIcon className="pointer-events-none" />
            </ComboboxPrimitive.Clear>
          ) : null}
        </InputGroupAddon>
      ) : null}
      {children}
    </InputGroup>
  )
}

/** Champ d’`Autocomplete` : une ligne, qui grandit avec le texte. À placer dans un `InputGroup`. */
function ComboboxTextarea({
  className,
  ref,
  ...props
}: Omit<ComboboxPrimitive.Input.Props, 'className' | 'ref'> & {
  className?: string
  ref?: React.Ref<HTMLTextAreaElement>
}) {
  return (
    <ComboboxPrimitive.Input
      render={
        <InputGroupTextarea
          ref={ref}
          rows={1}
          className={cn(
            'max-h-40 min-h-16 py-5 pr-0 pl-3 text-base leading-6 placeholder:whitespace-nowrap md:text-base',
            className
          )}
        />
      }
      {...props}
    />
  )
}

function ComboboxContent({
  className,
  side = 'bottom',
  sideOffset = 6,
  align = 'start',
  alignOffset = 0,
  anchor,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<
    ComboboxPrimitive.Positioner.Props,
    'side' | 'align' | 'sideOffset' | 'alignOffset' | 'anchor'
  >) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        className="isolate z-[70]"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          data-chips={!!anchor}
          className={cn(
            'group/combobox-content *:data-[slot=input-group]:border-input *:data-[slot=input-group]:bg-control relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) min-w-[calc(var(--anchor-width)+--spacing(7))] overflow-hidden data-[chips=true]:min-w-(--anchor-width) *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:h-8 *:data-[slot=input-group]:shadow-none',
            POPUP_SURFACE,
            POPUP_MOTION,
            className
          )}
          {...props}
        />
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

function ComboboxList({ className, ...props }: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn(
        'no-scrollbar max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0',
        className
      )}
      {...props}
    />
  )
}

function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator
        render={
          <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center" />
        }
      >
        <CheckIcon className="pointer-events-none" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  )
}

function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={cn(
        'text-muted-foreground hidden w-full justify-center py-2 text-center text-sm group-data-empty/combobox-content:flex',
        className
      )}
      {...props}
    />
  )
}

function ComboboxChips({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof ComboboxPrimitive.Chips> & ComboboxPrimitive.Chips.Props) {
  return (
    <ComboboxPrimitive.Chips
      data-slot="combobox-chips"
      className={cn(
        'border-input bg-control hover:border-foreground/30 focus-within:border-ring focus-within:ring-ring/20 has-aria-invalid:border-destructive has-aria-invalid:ring-destructive/20 flex min-h-8 flex-wrap items-center gap-1 rounded-md border bg-clip-padding px-2.5 py-1 text-sm transition-colors focus-within:ring-2 has-aria-invalid:ring-2 has-data-[slot=combobox-chip]:px-1',
        className
      )}
      {...props}
    />
  )
}

function ComboboxChip({
  className,
  children,
  showRemove = true,
  ...props
}: ComboboxPrimitive.Chip.Props & { showRemove?: boolean }) {
  return (
    <ComboboxPrimitive.Chip
      data-slot="combobox-chip"
      className={cn(
        'border-foreground/10 bg-secondary text-foreground flex h-5 w-fit items-center justify-center gap-1 rounded-full border px-1.5 text-xs leading-4 font-medium whitespace-nowrap has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50 has-data-[slot=combobox-chip-remove]:pr-0',
        className
      )}
      {...props}
    >
      {children}
      {showRemove && (
        <ComboboxPrimitive.ChipRemove
          render={<Button variant="ghost" size="icon-xs" />}
          className="-ml-1 opacity-50 hover:opacity-100"
          data-slot="combobox-chip-remove"
          aria-label={
            typeof children === 'string' || typeof children === 'number'
              ? `Retirer ${children}`
              : 'Retirer'
          }
        >
          <XIcon className="pointer-events-none" />
        </ComboboxPrimitive.ChipRemove>
      )}
    </ComboboxPrimitive.Chip>
  )
}

function ComboboxChipsInput({ className, ...props }: ComboboxPrimitive.Input.Props) {
  return (
    <ComboboxPrimitive.Input
      data-slot="combobox-chip-input"
      className={cn('min-w-16 flex-1 outline-none', className)}
      {...props}
    />
  )
}

function useComboboxAnchor() {
  return useRef<HTMLDivElement | null>(null)
}

export {
  Autocomplete,
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTextarea,
  ComboboxValue,
  useComboboxAnchor
}
