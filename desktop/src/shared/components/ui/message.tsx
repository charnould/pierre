import { cn } from 'cn'
import * as React from 'react'

function Message({
  className,
  align = 'start',
  ...props
}: React.ComponentProps<'div'> & { align?: 'start' | 'end' }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn(
        'group/message relative flex w-full min-w-0 gap-2 text-sm data-[align=end]:flex-row-reverse',
        className
      )}
      {...props}
    />
  )
}

function MessageContent({
  className,
  streaming = false,
  ...props
}: React.ComponentProps<'div'> & { streaming?: boolean }) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        'flex w-full min-w-0 flex-col gap-2.5 wrap-break-word group-data-[align=end]/message:*:data-slot:self-end',
        streaming && 'generated-stream-caret',
        className
      )}
      {...props}
    />
  )
}

function Bubble({
  variant = 'muted',
  align = 'end',
  className,
  ...props
}: React.ComponentProps<'div'> & {
  variant?: 'muted'
  align?: 'start' | 'end'
}) {
  return (
    <div
      data-slot="bubble"
      data-variant={variant}
      data-align={align}
      className={cn(
        'group/bubble *:data-[slot=bubble-content]:bg-muted relative flex w-fit max-w-[80%] min-w-0 flex-col gap-1 group-data-[align=end]/message:self-end data-[align=end]:self-end',
        className
      )}
      {...props}
    />
  )
}

function BubbleContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="bubble-content"
      className={cn(
        'w-fit max-w-full min-w-0 overflow-hidden rounded-xl border border-transparent px-3 py-2 text-sm leading-5 wrap-break-word group-data-[align=end]/bubble:self-end',
        className
      )}
      {...props}
    />
  )
}

export { Bubble, BubbleContent, Message, MessageContent }
