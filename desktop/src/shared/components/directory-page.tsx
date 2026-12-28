import { Search } from 'lucide-react'
import type { ReactNode } from 'react'

import { DirectoryList, DirectoryListLoading } from '@/shared/components/directory-list'
import { DirectoryListChrome } from '@/shared/components/directory-list-chrome'
import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'

export function DirectoryPage<T, SortKey extends string>({
  title,
  countLabel,
  searchLabel,
  query,
  onQueryChange,
  sortKey,
  sortOptions,
  onSortKeyChange,
  onNew,
  newLabel,
  loading,
  items,
  totalCount,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyAction,
  noMatchTitle = 'Aucun résultat',
  noMatchDescription = 'Aucun élément ne correspond à votre recherche.',
  renderRow
}: {
  title: string
  countLabel: string | null
  searchLabel: string
  query: string
  onQueryChange: (query: string) => void
  sortKey: SortKey
  sortOptions: readonly { readonly value: SortKey; readonly label: string }[]
  onSortKeyChange: (key: SortKey) => void
  onNew: () => void
  newLabel?: string
  loading: boolean
  items: readonly T[]
  totalCount: number
  emptyIcon: ReactNode
  emptyTitle: string
  emptyDescription: string
  emptyAction?: ReactNode
  noMatchTitle?: string
  noMatchDescription?: string
  renderRow: (item: T) => ReactNode
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <DirectoryListChrome
        title={title}
        countLabel={countLabel}
        searchLabel={searchLabel}
        query={query}
        onQueryChange={onQueryChange}
        sortKey={sortKey}
        sortOptions={sortOptions}
        onSortKeyChange={onSortKeyChange}
        onNew={onNew}
        newLabel={newLabel}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {loading ? (
          <DirectoryListLoading />
        ) : totalCount === 0 ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">{emptyIcon}</EmptyMedia>
                <EmptyTitle>{emptyTitle}</EmptyTitle>
                <EmptyDescription>{emptyDescription}</EmptyDescription>
              </EmptyHeader>
              {emptyAction ? <EmptyContent>{emptyAction}</EmptyContent> : null}
            </Empty>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Search />
                </EmptyMedia>
                <EmptyTitle>{noMatchTitle}</EmptyTitle>
                <EmptyDescription>{noMatchDescription}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" size="sm" onClick={() => onQueryChange('')}>
                  Effacer la recherche
                </Button>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <DirectoryList>{items.map(renderRow)}</DirectoryList>
        )}
      </div>
    </div>
  )
}
