import { FileIcon, XIcon } from 'lucide-react'

import { InputGroupButton } from '@/shared/components/ui/input-group'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle
} from '@/shared/components/ui/item'
import { formatAttachmentBytes } from '@/shared/lib/attachment-files'

export type AttachmentItem = { name: string; size: number }

const CHIP_META = 'text-muted-foreground text-xs shrink-0'

export function AttachmentItems({
  attachments,
  previewUrls,
  onRemove,
  className,
  layout = 'row'
}: {
  attachments: AttachmentItem[]
  previewUrls?: Array<string | undefined>
  onRemove?: (index: number) => void
  className?: string
  layout?: 'row' | 'chip'
}) {
  if (attachments.length === 0) return null

  return (
    <ItemGroup layout={layout} className={className}>
      {attachments.map((attachment, index) => {
        const dot = attachment.name.lastIndexOf('.')
        const extension = dot > 0 ? attachment.name.slice(dot + 1).toUpperCase() : ''
        const stem = dot > 0 ? attachment.name.slice(0, dot) : attachment.name
        const size = formatAttachmentBytes(attachment.size)
        const previewUrl = previewUrls?.[index]
        return (
          <Item
            key={`${attachment.name}-${attachment.size}-${index}`}
            variant={layout === 'chip' ? 'muted' : 'default'}
            size="xs"
            className={layout === 'chip' ? 'w-fit max-w-full flex-nowrap' : undefined}
          >
            {layout === 'row' || previewUrl ? (
              previewUrl ? (
                <ItemMedia variant="image">
                  <img src={previewUrl} alt="" />
                </ItemMedia>
              ) : (
                <ItemMedia variant="icon">
                  <FileIcon />
                </ItemMedia>
              )
            ) : null}
            <ItemContent layout={layout} className="min-w-0">
              {layout === 'chip' ? (
                <>
                  {extension ? (
                    <>
                      <span className={CHIP_META}>{extension}</span>
                      <span className={CHIP_META} aria-hidden>
                        ·
                      </span>
                    </>
                  ) : null}
                  <span className="min-w-0 truncate text-xs leading-4" title={attachment.name}>
                    {stem}
                  </span>
                  <span className={CHIP_META} aria-hidden>
                    ·
                  </span>
                  <span className={CHIP_META}>{size}</span>
                </>
              ) : (
                <>
                  <ItemTitle>{attachment.name}</ItemTitle>
                  <ItemDescription>{size}</ItemDescription>
                </>
              )}
            </ItemContent>
            {onRemove ? (
              <ItemActions>
                <InputGroupButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Retirer ${attachment.name}`}
                  onClick={() => onRemove(index)}
                >
                  <XIcon />
                </InputGroupButton>
              </ItemActions>
            ) : null}
          </Item>
        )
      })}
    </ItemGroup>
  )
}
