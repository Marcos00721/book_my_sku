import { useState } from 'react'
import { RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react'
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback'
import { Action, Field } from '../workspace/Elements'
import { activeFilterCount, sortOptions } from './useReportQuery'

/**
 * Search, selects, a date range and sort for one report, laid out on an even grid.
 * Every change goes to the address through `update`; typing in search waits 400ms.
 */
export function ReportFilters({ report, state, update, clearFilters, dateError, drillLabel }) {
  const [draft, setDraft] = useState(state.search)
  const [synced, setSynced] = useState(state.search)
  // The address changed from outside (Back, a drill-down): show its search.
  if (synced !== state.search) {
    setSynced(state.search)
    if (draft.trim() !== state.search) setDraft(state.search)
  }
  const pushSearch = useDebouncedCallback((value) => update({ q: value.trim().slice(0, 80) }), 400)
  const sorts = sortOptions(report, state.tab)
  const active = activeFilterCount({ ...state, search: draft.trim() })
  const drills = (report.drills || []).filter((drill) => state.drills[drill.param])
  const singles = (report.selects || []).length + (sorts.length ? 1 : 0)
  const dateTracks = report.dates ? 2 : 0

  function clear() {
    pushSearch.cancel()
    setDraft('')
    clearFilters()
  }

  return (
    <div className="report-filters" role="search" aria-label={`Filter ${report.title.toLowerCase()}`}>
      <div className="report-filters-heading">
        <div className="report-filters-title">
          <SlidersHorizontal size={16} aria-hidden="true" />
          <h2>Filters</h2>
          {active > 0 && <span className="report-filter-count">{active} active</span>}
        </div>
        <Action variant="text-button" disabled={!active} onClick={clear}>
          <RotateCcw size={14} aria-hidden="true" />
          Clear filters
        </Action>
      </div>
      {drills.length > 0 && (
        <ul className="report-chips" aria-label="Narrowed to">
          {drills.map((drill) => (
            <li key={drill.param} className="report-chip">
              <span>{drill.name}: <strong>{drillLabel(drill) || `selected ${drill.name.toLowerCase()}`}</strong></span>
              <button type="button" aria-label={`Show every ${drill.name.toLowerCase()}`} onClick={() => update({ [drill.param]: '' })}>
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {report.search && (
        <Field
          className="report-search"
          type="search"
          label={report.search.label}
          icon={<Search size={17} aria-hidden="true" />}
          placeholder={report.search.placeholder}
          maxLength={80}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            pushSearch(event.target.value)
          }}
        />
      )}
      {/* One even row of equal columns: each select, then sort, then the date pair (two columns). */}
      {singles + dateTracks > 0 && (
        <div
          className={`report-filter-controls${singles % 2 ? ' report-filter-controls--odd' : ''}`}
          style={{ '--report-filter-tracks': singles + dateTracks }}
        >
          {(report.selects || []).map((select) => (
            <Field
              key={select.param}
              label={select.label}
              value={state.selects[select.param]}
              onChange={(event) => update({ [select.param]: event.target.value })}
            >
              {select.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Field>
          ))}
          {sorts.length > 0 && (
            <Field label="Sort by" value={state.sort} onChange={(event) => update({ sort: event.target.value })}>
              {sorts.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Field>
          )}
          {report.dates && (
            <div className="report-date-range">
              <Field
                type="date"
                label={`${report.dates.label} from`}
                value={state.from}
                max={state.to || undefined}
                onChange={(event) => update({ from: event.target.value })}
              />
              <Field
                type="date"
                label={`${report.dates.label} to`}
                value={state.to}
                min={state.from || undefined}
                error={dateError || undefined}
                onChange={(event) => update({ to: event.target.value })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
