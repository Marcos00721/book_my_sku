// One report's filters, request and pages.
// Filters live in the address (?q=, ?from=, a tab, each select), so refresh,
// Back and shared links keep them. Page cursors stay in memory: the server binds
// each cursor to the exact filters, so any filter change starts again at page 1.
import { useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { browserTimezone, localDayStart } from './reportFormat'

const isoDate = /^\d{4}-\d{2}-\d{2}$/
const objectId = /^[a-f\d]{24}$/i
export const PAGE_SIZE = 25

const pick = (value, options) =>
  options.some((option) => option.value === value) ? value : options[0].value

export function sortOptions(report, tab) {
  return typeof report.sorts === 'function' ? report.sorts(tab) : report.sorts || []
}

export function readReportState(report, params) {
  const tab = report.tabs ? pick(params.get(report.tabs.param) || '', report.tabs.options) : ''
  const sorts = sortOptions(report, tab)
  const date = (key) => (isoDate.test(params.get(key) || '') ? params.get(key) : '')
  return {
    tab,
    search: (params.get('q') || '').trim().slice(0, 80),
    selects: Object.fromEntries((report.selects || []).map((select) => [select.param, pick(params.get(select.param) || '', select.options)])),
    from: date('from'),
    to: date('to'),
    sort: sorts.length ? pick(params.get('sort') || '', sorts) : '',
    drills: Object.fromEntries((report.drills || []).map((drill) => {
      const value = params.get(drill.param) || ''
      return [drill.param, objectId.test(value) ? value.toLowerCase() : '']
    })),
  }
}

// The API fields for these filters. Each report sends only fields its backend
// contract accepts: the server rejects anything else.
export function reportQuery(report, state) {
  const query = { limit: PAGE_SIZE }
  if (report.tabs && state.tab) query[report.tabs.param] = state.tab
  if (report.search && state.search) query[report.search.param] = state.search
  for (const [param, value] of Object.entries(state.selects)) if (value) query[param] = value
  if (report.dates) {
    const { from, to, kind } = report.dates
    // Calendar days become exact instants in the person's own time zone: [start of from, start of the day after to).
    if (state.from) query[from] = kind === 'instant' ? localDayStart(state.from) : state.from
    if (state.to) query[to] = kind === 'instant' ? localDayStart(state.to, 1) : state.to
  }
  if (state.sort) query.sort = state.sort
  if (report.timezone) query.timezone = browserTimezone()
  for (const drill of report.drills || []) if (state.drills[drill.param]) query[drill.api] = state.drills[drill.param]
  return query
}

export function activeFilterCount(state) {
  return [state.search, state.from, state.to, ...Object.values(state.selects), ...Object.values(state.drills)].filter(Boolean).length
}

export function useReportQuery(report, base) {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const state = readReportState(report, params)
  const query = reportQuery(report, state)
  const dateError = state.from && state.to && state.from > state.to
    ? 'The end date is before the start date.'
    : ''
  const filterKey = JSON.stringify(query)
  const [pagination, setPagination] = useState({ filterKey, pages: [] })
  const pages = pagination.filterKey === filterKey ? pagination.pages : []
  const before = pages.at(-1)
  const path = `${base}/reports/${report.id}`
  const resource = useResource(dateError ? null : queryPath(path, {
    ...query,
    before: before ? JSON.stringify(before) : undefined,
  }))

  function update(changes) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      return next
    }, { replace: true, state: location.state })
  }

  function clearFilters() {
    update(Object.fromEntries([
      'q', 'from', 'to', 'sort',
      ...(report.selects || []).map((select) => select.param),
      ...(report.drills || []).map((drill) => drill.param),
    ].map((key) => [key, ''])))
  }

  return {
    state,
    query,
    path,
    dateError,
    resource,
    pages,
    setPages: (change) => setPagination({ filterKey, pages: change(pages) }),
    restart: () => setPagination({ filterKey, pages: [] }),
    update,
    clearFilters,
  }
}
