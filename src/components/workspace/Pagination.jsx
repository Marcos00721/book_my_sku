import { ChevronLeft, ChevronRight } from 'lucide-react'

/**
 * Compact previous / page / next control used by every pager in the app.
 * `page` is 1-based. `pageCount` is optional (cursor lists don't know it).
 */
export function PaginationNav({
  page,
  pageCount,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  previousLabel = 'Previous',
  nextLabel = 'Next',
  disabled = false,
  label = 'Pagination',
}) {
  return (
    <nav className="pagination-nav" aria-label={label}>
      <button
        type="button"
        className="pagination-button"
        aria-label={previousLabel}
        title={previousLabel}
        disabled={disabled || !hasPrevious}
        onClick={onPrevious}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      {page ? (
        <span className="pagination-page">
          Page <strong>{page}</strong>
          {pageCount > 0 ? ` of ${pageCount}` : ''}
        </span>
      ) : null}
      <button
        type="button"
        className="pagination-button"
        aria-label={nextLabel}
        title={nextLabel}
        disabled={disabled || !hasNext}
        onClick={onNext}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  )
}

/** List footer: a short summary on the left, the pager on the right. */
export function Pagination({ summary, className = '', ...nav }) {
  return (
    <div className={`table-bottom ${className}`.trim()}>
      <span>{summary}</span>
      <PaginationNav {...nav} />
    </div>
  )
}
