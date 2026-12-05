import { Pagination } from './Pagination'

/**
 * Shared page-number pager for client/supplier directory lists.
 */
export function OffsetPager({
  total,
  page,
  pageCount,
  onPageChange,
  label = 'records',
  matchingLabel = '',
}) {
  const plural =
    total === 1 ? label : label.endsWith('s') ? label : `${label}s`

  return (
    <Pagination
      summary={<>{total} {plural}{matchingLabel}</>}
      page={page + 1}
      pageCount={Math.max(1, pageCount)}
      hasPrevious={page > 0}
      hasNext={page < pageCount - 1}
      onPrevious={() => onPageChange(Math.max(0, page - 1))}
      onNext={() => onPageChange(Math.min(pageCount - 1, page + 1))}
    />
  )
}
