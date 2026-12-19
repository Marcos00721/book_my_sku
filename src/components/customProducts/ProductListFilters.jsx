import { RefreshCw, RotateCcw, Search } from 'lucide-react'
import { Action, Field } from '../workspace/Elements'
import { StatusPills } from '../workspace/StatusPills'
import { STATUSES } from './productFilters'

/**
 * Search, supplier and category on one row; the status pills, each with its count, under it.
 *   filters   { search, status, supplier, category }
 *   change    (partial filters) => void
 *   counts    how many products each status tab would show
 */
export function ProductListFilters({ filters, change, reset, suppliers, categories, counts, refreshing, refresh }) {
  const narrowed = Boolean(filters.search || filters.supplier || filters.category)
  return (
    <div className="product-filters">
      <div className="product-filterbar" role="search" aria-label="Filter products">
        <Field
          className="product-search"
          type="search"
          aria-label="Search products"
          icon={<Search size={16} aria-hidden="true" />}
          placeholder="Search by name, code or supplier"
          maxLength={80}
          autoComplete="off"
          value={filters.search}
          onChange={(event) => change({ search: event.target.value })}
        />
        <Field
          className="product-filter"
          aria-label="Supplier"
          searchPlaceholder="Find a supplier…"
          value={filters.supplier}
          onChange={(event) => change({ supplier: event.target.value })}
        >
          <option value="">All suppliers</option>
          {suppliers.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </Field>
        <Field
          className="product-filter"
          aria-label="Category"
          searchPlaceholder="Find a category…"
          value={filters.category}
          onChange={(event) => change({ category: event.target.value })}
        >
          <option value="">All categories</option>
          {categories.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </Field>
        {narrowed && (
          <Action variant="text-button" className="product-reset" onClick={reset}>
            <RotateCcw size={15} aria-hidden="true" />Clear
          </Action>
        )}
      </div>
      <div className="product-statusbar">
        <StatusPills
          label="Product status"
          options={STATUSES.map(({ value, label }) => ({ value, label, count: counts[value] ?? 0 }))}
          value={filters.status}
          onChange={(status) => change({ status })}
        />
        <Action variant="icon-button" aria-label="Refresh products" title="Refresh" disabled={refreshing} onClick={refresh}>
          <RefreshCw size={16} aria-hidden="true" className={refreshing ? 'spin' : undefined} />
        </Action>
      </div>
    </div>
  )
}
