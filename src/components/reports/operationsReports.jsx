// Projects, purchase orders and deliveries. Field names follow the backend
// report contracts (project-reports, po-commitments, fulfillment-exceptions).
import { FolderKanban, PackageCheck, Truck } from 'lucide-react'
import { calendarDateLabel, dateLabel } from '../../utils/format'
import { blockerText, choices as any, formatCount, labels, responsible } from './reportFormat'
import { Blockers, Person, ProjectCell, Stack, StateBadge } from './ReportCells'

const problemStates = ['open', 'reconciliation_required']
const supplierRole = { param: 'role', label: 'Supplier type', options: any('Any type', labels.supplierRole) }
const issued = { label: 'Issued', from: 'from', to: 'beforeDate', kind: 'instant' }

function poCell(row) {
  return <ProjectCell project={row.project} step="approval" title={row.documentNumber} />
}
function supplierCell(row) {
  return <Stack main={row.supplier?.name} sub={labels.supplierRole[row.supplier?.role]} />
}
const supplierText = (row) => [row.supplier?.name, labels.supplierRole[row.supplier?.role]].filter(Boolean).join(' · ')
// Counts the server returns only for the rows on this page.
function pageCounts(data) {
  const items = data.items || []
  return {
    open: items.filter((row) => row.closureState === 'open').length,
    problems: items.filter((row) => problemStates.includes(row.exceptionState)).length,
  }
}

function stageText(row) {
  if (row.assessment?.availability !== 'available') return 'Can’t check'
  return row.assessment.stage?.label || '—'
}
function neededBy(row) {
  const date = row.deadline?.date
  if (!date) return 'Not given'
  const late = row.lifecycle === 'open' && ['elapsed', 'today'].includes(row.deadline.status)
  return late ? `${calendarDateLabel(date)} · ${labels.deadline[row.deadline.status].label}` : calendarDateLabel(date)
}

export const projectsReport = {
  id: 'projects',
  group: 'Operations',
  Icon: FolderKanban,
  title: 'Projects',
  short: 'Stuck projects, needed-by dates and work that needs a look.',
  description: 'Every project with its stage, the date the client needs it, and anything holding it up.',
  noun: 'project',
  order: 'Newest first',
  timezone: true,
  tabs: {
    param: 'view',
    label: 'Project view',
    options: [
      { value: 'overview', label: 'All projects' },
      { value: 'blockers', label: 'Blocked' },
      { value: 'attention', label: 'Needs attention' },
    ],
  },
  search: { param: 'search', label: 'Search projects', placeholder: 'Project name or reference' },
  selects: [
    { param: 'lifecycle', label: 'Status', options: any('Any status', labels.lifecycle) },
    { param: 'domain', label: 'Problem area', options: any('Any area', labels.area) },
    {
      param: 'deadlineStatus',
      label: 'Deadline',
      options: [
        { value: '', label: 'Any deadline' },
        { value: 'elapsed', label: 'Date passed' },
        { value: 'today', label: 'Due today' },
        { value: 'upcoming', label: 'Upcoming' },
        { value: 'missing', label: 'No date' },
      ],
    },
  ],
  dates: { label: 'Needed by', from: 'from', to: 'to', kind: 'date' },
  summary: ({ summary }) => [
    { label: 'Projects', value: summary.projects },
    { label: 'Blocked', value: summary.projectsWithBlockers },
    { label: 'Need attention', value: summary.attentionRequired },
    { label: 'Needed-by date passed', value: summary.elapsedRequestedDateWhileOpen },
  ],
  rowKey: (row) => row.project.id,
  columns: () => [
    { key: 'project', label: 'Project', render: (row) => <ProjectCell project={row.project} />, csv: (row) => `${row.project.name} (${row.project.reference})` },
    { key: 'stage', label: 'Stage', render: stageText, csv: stageText },
    { key: 'status', label: 'Status', render: (row) => <StateBadge map={labels.lifecycle} value={row.lifecycle} />, csv: (row) => labels.lifecycle[row.lifecycle]?.label || 'Unknown' },
    { key: 'needed', label: 'Needed by', render: neededBy, csv: neededBy },
    {
      key: 'blockers',
      label: 'Holding it up',
      render: (row) => row.assessment?.availability === 'available' ? <Blockers items={row.assessment.blockers} /> : <span className="muted">Can’t check</span>,
      csv: (row) => row.assessment?.availability === 'available' ? blockerText(row.assessment.blockers) : 'Can’t check',
    },
    { key: 'owner', label: 'Owner', render: (row) => <Person name={responsible(row, 'ownerId')} />, csv: (row) => responsible(row, 'ownerId') },
  ],
}

export const purchaseOrdersReport = {
  id: 'purchase-orders',
  group: 'Operations',
  Icon: PackageCheck,
  title: 'Purchase orders',
  short: 'Orders sent to suppliers and how far along they are.',
  description: 'Every purchase order with its supplier, progress and anything that needs a look.',
  noun: 'purchase order',
  tabs: { param: 'operational', label: 'Progress', options: any('All', labels.progress) },
  search: { param: 'search', label: 'Search purchase orders', placeholder: 'Project, reference or PO number' },
  selects: [supplierRole, { param: 'closure', label: 'Open or closed', options: any('Open and closed', labels.closure) }],
  // "See purchase orders" on a supplier opens this report for that supplier.
  drills: [{ param: 'supplier', api: 'supplierId', name: 'Supplier', label: (items) => items[0]?.supplier?.name }],
  dates: issued,
  sorts: [
    { value: 'issued_desc', label: 'Newest first' },
    { value: 'issued_asc', label: 'Oldest first' },
  ],
  summary: (data) => [
    { label: 'Purchase orders', value: data.summary.rows },
    { label: 'Need attention', value: data.summary.attentionRequired },
    { label: 'Open', value: pageCounts(data).open },
    { label: 'Problems', value: pageCounts(data).problems },
  ],
  rowKey: (row) => row.poId,
  columns: () => [
    { key: 'po', label: 'PO', render: poCell, csv: (row) => `${row.documentNumber} (${row.project?.reference || ''})` },
    { key: 'supplier', label: 'Supplier', render: supplierCell, csv: supplierText },
    { key: 'progress', label: 'Progress', render: (row) => <StateBadge map={labels.progress} value={row.operationalState} />, csv: (row) => labels.progress[row.operationalState]?.label || 'Unknown' },
    { key: 'closure', label: 'Open or closed', render: (row) => <StateBadge map={labels.closure} value={row.closureState} />, csv: (row) => labels.closure[row.closureState]?.label || 'Unknown' },
    { key: 'sent', label: 'Sent to supplier', render: (row) => labels.sent[row.communication?.state] || '—', csv: (row) => labels.sent[row.communication?.state] || '' },
    { key: 'issued', label: 'Issued', render: (row) => dateLabel(row.dates?.issuedAt), csv: (row) => row.dates?.issuedAt?.slice(0, 10) || '' },
    { key: 'requested', label: 'Requested by', render: (row) => calendarDateLabel(row.dates?.requested?.date), csv: (row) => row.dates?.requested?.date || '' },
  ],
}

export const fulfillmentReport = {
  id: 'fulfillment',
  group: 'Operations',
  Icon: Truck,
  title: 'Deliveries',
  short: 'Purchase order lines with delivery or production problems.',
  description: 'Each purchase order line: what was ordered, what has arrived, and what is holding it up.',
  noun: 'line',
  tabs: {
    param: 'view',
    label: 'Delivery view',
    options: [
      { value: 'attention', label: 'Needs attention' },
      { value: 'all', label: 'All lines' },
    ],
  },
  search: { param: 'search', label: 'Search deliveries', placeholder: 'Project, reference or PO number' },
  selects: [{ param: 'stage', label: 'Problem stage', options: any('Any stage', labels.stage) }, supplierRole],
  dates: issued,
  sorts: [
    { value: 'actual_desc', label: 'Latest update first' },
    { value: 'actual_asc', label: 'Oldest update first' },
    { value: 'issued_desc', label: 'Newest PO first' },
    { value: 'issued_asc', label: 'Oldest PO first' },
  ],
  summary: (data) => [
    { label: 'Lines', value: data.summary.rows },
    { label: 'Need attention', value: data.summary.attentionRequired },
    { label: 'Open', value: pageCounts(data).open },
    { label: 'Problems', value: pageCounts(data).problems },
  ],
  rowKey: (row) => [row.poId, row.lineId, row.stepId, row.shipmentId].join(':'),
  columns: () => [
    { key: 'po', label: 'PO', render: poCell, csv: (row) => `${row.documentNumber} (${row.project?.reference || ''})` },
    { key: 'supplier', label: 'Supplier', render: supplierCell, csv: supplierText },
    { key: 'ordered', label: 'Ordered', className: 'report-number', render: (row) => formatCount(row.handoff?.orderedEach), csv: (row) => row.handoff?.orderedEach ?? '' },
    { key: 'arrived', label: 'Arrived OK', className: 'report-number', render: (row) => formatCount(row.progress?.usableEach), csv: (row) => row.progress?.usableEach ?? '' },
    { key: 'left', label: 'Still to come', className: 'report-number', render: (row) => formatCount(row.progress?.outstandingUsableEach), csv: (row) => row.progress?.outstandingUsableEach ?? '' },
    { key: 'blockers', label: 'Holding it up', render: (row) => <Blockers items={row.blockers} none="Nothing" />, csv: (row) => blockerText(row.blockers) },
    { key: 'updated', label: 'Last update', render: (row) => row.dates?.latestActual?.at ? dateLabel(row.dates.latestActual.at) : <span className="muted">No updates</span>, csv: (row) => row.dates?.latestActual?.at?.slice(0, 10) || '' },
  ],
}
