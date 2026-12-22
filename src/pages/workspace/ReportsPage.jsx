import { ArrowUpRight, ChartColumn } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { Badge } from '../../components/common/Badge'
import { Empty, PageHeader } from '../../components/workspace/Elements'
import { reportHref, reports } from '../../components/reports/reportCatalog'
import '../../styles/reports.css'

const tones = { Sales: 'teal', Money: 'amber', Operations: 'blue' }

/** Every report the person's role can open, as one even grid of cards. */
export function ReportsPage() {
  const workspace = useWorkspace()
  const available = reports.filter((report) => workspace.canVisit(reportHref(report.id)))

  return (
    <div className="reports-page">
      <PageHeader
        title="Reports"
        description="See how your sales, payments and deliveries are going. Open a report to filter it or download it."
      />
      {available.length ? (
        <ul className="reports-grid" aria-label="Reports">
          {available.map(({ id, title, short, group, Icon }) => (
            <li key={id}>
              <Link
                to={reportHref(id)}
                className={`report-card report-card--${tones[group] || 'blue'}`}
                aria-label={`${title} report`}
                aria-describedby={`report-card-${id}`}
              >
                <span className="report-card-top">
                  <span className="report-card-icon"><Icon size={22} aria-hidden="true" /></span>
                  <Badge className="report-card-group">{group}</Badge>
                </span>
                <span className="report-card-title">{title}</span>
                <span className="report-card-text" id={`report-card-${id}`}>{short}</span>
                <span className="report-card-open" aria-hidden="true">
                  Open report <ArrowUpRight size={16} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No reports for your role" icon={<ChartColumn size={24} aria-hidden="true" />}>
          Reports need view access to the records they show. Ask your workspace owner for access.
        </Empty>
      )}
    </div>
  )
}
