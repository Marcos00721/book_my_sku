import { formatCount, formatMoney } from './reportFormat'

// The server says what its counts cover. Most reports only count the rows on
// the page they return; never present those as workspace totals.
const scopes = {
  returned_page: 'These numbers count the rows on this page only.',
  all_filtered_inquiries: 'These numbers count every lead that matches your filters.',
  all_filtered_agreements: 'These numbers count every order that matches your filters.',
}

/** Equal-width number tiles above a report's table. */
export function ReportSummary({ tiles, scope, loading }) {
  return (
    <section className="report-summary" aria-label="Summary" aria-busy={loading || undefined}>
      <dl className="report-metrics" style={{ '--report-metric-count': tiles.length }}>
        {tiles.map((tile) => (
          <div key={tile.label} className="metric report-metric">
            <dt>{tile.label}</dt>
            <dd>
              {loading
                ? <span className="report-metric-placeholder" aria-hidden="true" />
                : tile.money ? formatMoney(tile.value) : formatCount(tile.value)}
            </dd>
          </div>
        ))}
      </dl>
      {!loading && scopes[scope] && <p className="report-scope">{scopes[scope]}</p>}
    </section>
  )
}
