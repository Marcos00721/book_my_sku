import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowDownWideNarrow, ArrowLeft, Download, RefreshCw, SearchX } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { SelectField } from '../../components/common/SelectField'
import { TextLink } from '../../components/common/TextLink'
import { StatusPills } from '../../components/workspace/StatusPills'
import {
  Action, CursorPager, Empty, EntityDataTable, ErrorNotice, ListSkeleton, PageHeader,
} from '../../components/workspace/Elements'
import { findReport, reportHref, reports } from '../../components/reports/reportCatalog'
import { activeFilterCount, useReportQuery } from '../../components/reports/useReportQuery'
import { collectReportRows, DOWNLOAD_LIMIT, saveReportCsv } from '../../components/reports/reportDownload'
import { formatCount } from '../../components/reports/reportFormat'
import { ReportFilters } from '../../components/reports/ReportFilters'
import { ReportProblem } from '../../components/reports/ReportProblem'
import { ReportSummary } from '../../components/reports/ReportSummary'
import '../../styles/reports.css'

export function ReportDetailPage() {
  const { reportId } = useParams()
  const workspace = useWorkspace()
  const report = findReport(reportId)
  if (!report) return <Navigate to="/app/reports" replace />
  // A new workspace or report starts with fresh pages and downloads.
  return <ReportView key={`${workspace.base}:${report.id}`} report={report} />
}

function ReportView({ report }) {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const reportState = useReportQuery(report, workspace.base)
  const { state, resource, pages, update, dateError } = reportState
  const data = resource.data
  const items = data?.items || []
  const columns = report.columns(state.tab, { drill: update })
  const tiles = report.summary(data?.summary ? data : { summary: {}, items: [] }, state.tab)
  const filtered = activeFilterCount(state) > 0
  const plural = `${report.noun}s`
  // Reports without a Sort field say how rows are ordered.
  const order = typeof report.order === 'function' ? report.order(state.tab) : report.order
  const others = reports.filter((other) => workspace.canVisit(reportHref(other.id)))
  const download = useCsvDownload(report, reportState, columns)

  return (
    <div className="report-page">
      <TextLink to="/app/reports" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All reports
      </TextLink>
      <PageHeader
        title={report.title}
        description={report.description}
        actions={<>
          {others.length > 1 && (
            <SelectField
              aria-label={`${report.title} report. Open another report`}
              className="report-switcher"
              searchable={false}
              maxPanelHeight={480}
              value={report.id}
              options={others.map((other) => ({ value: other.id, label: other.title }))}
              onChange={(event) => navigate(reportHref(event.target.value))}
            />
          )}
          <Action
            variant="secondary"
            onClick={download.start}
            disabled={download.busy || resource.loading || Boolean(resource.error || dateError) || !items.length}
            title={`Download this report as a spreadsheet (CSV), up to ${formatCount(DOWNLOAD_LIMIT)} rows.`}
          >
            <Download size={16} aria-hidden="true" />
            {download.busy ? `Preparing… ${formatCount(download.count)}` : 'Download CSV'}
          </Action>
        </>}
      />
      {download.message && <p className="notice report-download-note" role="status">{download.message}</p>}
      <ErrorNotice error={download.error} />

      <section className="panel report-panel" aria-label={`${report.title} report`}>
        <ReportFilters
          report={report}
          state={state}
          update={update}
          clearFilters={reportState.clearFilters}
          dateError={dateError}
          drillLabel={(drill) => (data ? drill.label(items) : '')}
        />
        <div className="report-results-heading">
          {report.tabs
            ? <StatusPills label={report.tabs.label} options={report.tabs.options} value={state.tab}
                onChange={(value) => update({ [report.tabs.param]: value })} />
            : <span />}
          <div className="report-results-actions">
            {order && <span className="report-order"><ArrowDownWideNarrow size={14} aria-hidden="true" />{order}</span>}
            <Action variant="secondary" aria-label={`Refresh ${report.title.toLowerCase()}`} onClick={resource.reload} disabled={Boolean(dateError)}>
              <RefreshCw size={15} aria-hidden="true" />
              Refresh
            </Action>
          </div>
        </div>
        <div className="report-results">
          {!dateError && !resource.error && (
            <ReportSummary tiles={tiles} scope={data?.summary?.scope} loading={resource.loading} />
          )}
          {dateError ? (
            <Empty title="Check the dates" icon={<SearchX size={24} aria-hidden="true" />}>
              The end date is before the start date. Pick an end date on or after the start date.
            </Empty>
          ) : resource.error ? (
            <ReportProblem
              error={resource.error}
              retry={resource.reload}
              restart={pages.length ? reportState.restart : resource.reload}
              clearFilters={reportState.clearFilters}
            />
          ) : resource.loading ? (
            <ListSkeleton label={`Loading ${report.title.toLowerCase()}…`} columns={columns.map((column) => (column.srOnly ? '' : column.label))} />
          ) : items.length ? (
            <EntityDataTable columns={columns} rows={items} rowKey={(row) => report.rowKey(row, state.tab)} />
          ) : (
            <Empty
              title="Nothing to show"
              icon={<report.Icon size={24} aria-hidden="true" />}
              action={filtered && <Action variant="secondary" onClick={reportState.clearFilters}>Clear filters</Action>}
            >
              {filtered
                ? 'Nothing matches these filters. Try other filters, or clear them to see everything.'
                : `There are no ${plural} in this view yet.`}
            </Empty>
          )}
          {!resource.loading && !resource.error && !dateError && (items.length > 0 || pages.length > 0) && (
            <CursorPager count={items.length} label={report.noun} pages={pages} setPages={reportState.setPages} next={data?.next} />
          )}
        </div>
      </section>
    </div>
  )
}

// Collects every page of the current filters (up to the limit) and saves a CSV.
function useCsvDownload(report, reportState, columns) {
  const [status, setStatus] = useState({ busy: false, count: 0, message: '', error: null })
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function start() {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setStatus({ busy: true, count: 0, message: '', error: null })
    try {
      const { rows, capped } = await collectReportRows({
        path: reportState.path,
        query: reportState.query,
        signal: current.signal,
        onProgress: (count) => setStatus((previous) => ({ ...previous, count })),
      })
      saveReportCsv({ report, tab: reportState.state.tab, columns, rows })
      setStatus({
        busy: false,
        count: rows.length,
        error: null,
        message: capped
          ? `Downloaded the first ${formatCount(rows.length)} rows. Narrow the filters to get the rest.`
          : `Downloaded ${formatCount(rows.length)} ${rows.length === 1 ? report.noun : `${report.noun}s`}.`,
      })
    } catch (error) {
      if (!current.signal.aborted) setStatus({ busy: false, count: 0, message: '', error })
    }
  }

  return { ...status, start }
}
