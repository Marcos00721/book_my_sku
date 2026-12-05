import { Pagination } from './Pagination'

/**
 * Shared cursor pager for list and activity footers.
 */
export function CursorPager({
  count = 0,
  label = 'records',
  pages,
  setPages,
  next,
  previousLabel = 'Previous',
  nextLabel = 'Next',
}) {
  const plural =
    count === 1
      ? label
      : label.endsWith('s')
        ? label
        : `${label}s`

  return (
    <Pagination
      summary={`${count} ${plural}`}
      page={(pages?.length || 0) + 1}
      hasPrevious={Boolean(pages?.length)}
      hasNext={Boolean(next)}
      onPrevious={() => setPages((current) => current.slice(0, -1))}
      onNext={() => setPages((current) => [...current, next])}
      previousLabel={previousLabel}
      nextLabel={nextLabel}
    />
  )
}
