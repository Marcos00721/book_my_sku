// Leads, quotes, approved orders, sales by client and product sales. Field names
// follow the backend contracts (inquiry, quote, accepted SO, client commercial
// and product/decoration reports).
import { Boxes, Building2, ClipboardCheck, FileText, UserRoundSearch } from 'lucide-react'
import { dateLabel } from '../../utils/format'
import { leadSourceLabel, leadSources, leadStages } from '../../services/leads'
import { Action } from '../workspace/Elements'
import { TextLink } from '../common/TextLink'
import { choices, formatCount, formatMoney, labels, moneyOrNote, responsible } from './reportFormat'
import { Person, ProjectCell, Stack, StateBadge } from './ReportCells'

const approved = { label: 'Approved', from: 'from', to: 'beforeDate', kind: 'instant' }
const approvalSorts = [
  { value: 'accepted_desc', label: 'Newest approval' },
  { value: 'accepted_asc', label: 'Oldest approval' },
  { value: 'changed_desc', label: 'Recently changed' },
  { value: 'changed_asc', label: 'Least recently changed' },
]
const orderStatus = { param: 'status', label: 'Order status', options: choices('Any status', labels.order) }

// One approved order: what the client approved, and what stands after changes.
const currentValue = (row) => row.currentAgreement?.status === 'cancelled'
  ? 'Cancelled'
  : moneyOrNote(row.currentAgreement?.scope?.acceptedChargesTotal)
const orderColumns = [
  { key: 'order', label: 'Order', render: (row) => <ProjectCell project={row.project} step="approval" title={row.orderNumber} />, csv: (row) => `${row.orderNumber} (${row.project?.reference || ''})` },
  { key: 'client', label: 'Client', render: (row) => row.client?.name || '—', csv: (row) => row.client?.name },
  { key: 'status', label: 'Status', render: (row) => <StateBadge map={labels.order} value={row.currentAgreement?.status} />, csv: (row) => labels.order[row.currentAgreement?.status]?.label || '' },
  { key: 'approved', label: 'Approved', render: (row) => <Stack main={dateLabel(row.acceptance?.recordedAt)} sub={row.acceptance?.actor?.label && `by ${row.acceptance.actor.label}`} />, csv: (row) => row.acceptance?.recordedAt?.slice(0, 10) || '' },
  { key: 'approvedValue', label: 'Approved value', className: 'report-number', render: (row) => moneyOrNote(row.acceptance?.scope?.acceptedChargesTotal), csv: (row) => moneyOrNote(row.acceptance?.scope?.acceptedChargesTotal) },
  { key: 'currentValue', label: 'Value now', className: 'report-number', render: currentValue, csv: currentValue },
  { key: 'holds', label: 'Holds', className: 'report-number', render: (row) => row.holds?.length ? formatCount(row.holds.length) : <span className="muted">None</span>, csv: (row) => row.holds?.length || 0 },
]

export const inquiriesReport = {
  id: 'inquiries',
  group: 'Sales',
  Icon: UserRoundSearch,
  title: 'Leads',
  short: 'How many leads are at each stage, and who owns them.',
  description: 'Your leads by stage, and how many each person is working on.',
  noun: 'lead',
  // The by-owner view is grouped by person, not by date.
  order: (tab) => (tab === 'workload' ? '' : 'Newest first'),
  tabs: {
    param: 'view',
    label: 'Lead view',
    options: [
      { value: 'pipeline', label: 'All leads' },
      { value: 'workload', label: 'By owner' },
    ],
  },
  search: { param: 'search', label: 'Search leads', placeholder: 'Company name' },
  selects: [
    { param: 'stage', label: 'Stage', options: choices('Any stage', leadStages) },
    { param: 'source', label: 'How it came in', options: choices('Any way', leadSources) },
  ],
  dates: { label: 'Added', from: 'createdFrom', to: 'createdBefore', kind: 'instant' },
  drills: [{ param: 'owner', api: 'ownerId', name: 'Owner', label: (items) => items.find((row) => row.owner)?.owner?.label }],
  summary: ({ summary }) => [
    { label: 'Leads', value: summary.total },
    { label: 'Open', value: summary.active },
    { label: 'Converted', value: summary.byStage?.converted },
    { label: 'Closed', value: summary.byStage?.closed },
  ],
  rowKey: (row, tab) => tab === 'workload' ? row.drillDown?.ownerId || row.owner?.id : row.id,
  columns: (tab, { drill }) => tab === 'workload' ? [
    { key: 'owner', label: 'Owner', render: (row) => <Person name={row.owner?.label} />, csv: (row) => row.owner?.label },
    ...['total', 'active'].map((key) => ({
      key, label: key === 'total' ? 'Leads' : 'Open', className: 'report-number',
      render: (row) => formatCount(row[key]), csv: (row) => row[key],
    })),
    ...['qualified', 'converted', 'closed'].map((stage) => ({
      key: stage, label: leadStages[stage].label, className: 'report-number',
      render: (row) => formatCount(row.byStage?.[stage]), csv: (row) => row.byStage?.[stage],
    })),
    {
      key: 'actions', label: 'Actions', srOnly: true,
      render: (row) => (
        <Action variant="text-button" onClick={() => drill({ view: 'pipeline', owner: row.drillDown?.ownerId })}>
          See leads
        </Action>
      ),
    },
  ] : [
    {
      key: 'company', label: 'Company',
      render: (row) => <TextLink to={`/app/leads/${row.id}`} className="entity-link">{row.companyName || 'Unnamed company'}</TextLink>,
      csv: (row) => row.companyName,
    },
    { key: 'stage', label: 'Stage', render: (row) => <StateBadge map={leadStages} value={row.stage} />, csv: (row) => leadStages[row.stage]?.label },
    { key: 'source', label: 'How it came in', render: (row) => leadSourceLabel(row.source), csv: (row) => leadSourceLabel(row.source) },
    { key: 'owner', label: 'Owner', render: (row) => <Person name={row.owner?.label} />, csv: (row) => row.owner?.label },
    { key: 'added', label: 'Added', render: (row) => dateLabel(row.createdAt), csv: (row) => row.createdAt?.slice(0, 10) },
  ],
}

export const quotesReport = {
  id: 'quotes',
  group: 'Sales',
  Icon: FileText,
  title: 'Quotes',
  short: 'Which quotes are active, expiring or not sent yet.',
  description: 'The latest quote on each project, with its status and expiry date.',
  noun: 'quote',
  tabs: { param: 'status', label: 'Quote status', options: choices('All', labels.quote) },
  search: { param: 'search', label: 'Search quotes', placeholder: 'Project name or reference' },
  dates: { label: 'Expires', from: 'expiryFrom', to: 'expiryBefore', kind: 'instant' },
  sorts: [
    { value: 'expiry_asc', label: 'Expires soonest' },
    { value: 'expiry_desc', label: 'Expires latest' },
    { value: 'updated_desc', label: 'Recently changed' },
    { value: 'updated_asc', label: 'Least recently changed' },
  ],
  summary: ({ summary }) => [
    { label: 'Quotes', value: summary.total },
    { label: 'Active', value: summary.byStatus?.active },
    { label: 'Expired', value: summary.byStatus?.expired },
    { label: 'Not sent yet', value: summary.byStatus?.unissued },
  ],
  rowKey: (row) => row.quote?.id || row.project.id,
  columns: () => [
    {
      key: 'quote', label: 'Quote',
      render: (row) => <ProjectCell project={row.project} step="quote" title={row.quote?.number || 'Not sent yet'} />,
      csv: (row) => `${row.quote?.number || 'Not sent yet'} (${row.project.reference})`,
    },
    { key: 'status', label: 'Status', render: (row) => <StateBadge map={labels.quote} value={row.quote?.status} />, csv: (row) => labels.quote[row.quote?.status]?.label },
    { key: 'expires', label: 'Expires', render: (row) => dateLabel(row.quote?.effectiveValidity?.validUntil), csv: (row) => row.quote?.effectiveValidity?.validUntil?.slice(0, 10) },
    { key: 'owner', label: 'Owner', render: (row) => <Person name={responsible(row, 'ownerId')} />, csv: (row) => responsible(row, 'ownerId') },
    { key: 'rep', label: 'Order rep', render: (row) => <Person name={responsible(row, 'orderRepId')} />, csv: (row) => responsible(row, 'orderRepId') },
  ],
}

export const salesOrdersReport = {
  id: 'sales-orders',
  group: 'Sales',
  Icon: ClipboardCheck,
  title: 'Sales orders',
  short: 'Orders your clients approved, with changes and holds.',
  description: 'Every order a client approved: what they approved, what stands now, and any holds.',
  noun: 'order',
  tabs: { ...orderStatus, options: choices('All', labels.order) },
  search: { param: 'search', label: 'Search orders', placeholder: 'Project, reference or order number' },
  selects: [{
    param: 'holds',
    label: 'Holds',
    options: [{ value: '', label: 'Any' }, { value: 'open', label: 'On hold' }, { value: 'none', label: 'No holds' }],
  }],
  dates: approved,
  sorts: approvalSorts,
  summary: ({ summary, items = [] }) => [
    { label: 'Orders', value: summary.rows },
    { label: 'On hold', value: summary.attentionRequired },
    { label: 'Active', value: items.filter((row) => row.currentAgreement?.status === 'active').length },
    { label: 'Cancelled', value: items.filter((row) => row.currentAgreement?.status === 'cancelled').length },
  ],
  rowKey: (row) => row.orderId,
  columns: () => orderColumns,
}

const groupValue = (group) => group?.scopeAvailability === 'not_applicable_cancelled'
  ? 'All cancelled'
  : moneyOrNote(group?.chargesTotal)

export const clientSalesReport = {
  id: 'client-commercial',
  group: 'Sales',
  Icon: Building2,
  title: 'Sales by client',
  short: 'Approved order value for each client.',
  description: 'What each client has approved so far, and what stands after changes and cancellations.',
  noun: 'client',
  tabs: {
    param: 'view',
    label: 'Sales view',
    options: [
      { value: 'clients', label: 'By client' },
      { value: 'agreements', label: 'By order' },
    ],
  },
  search: { param: 'clientSearch', label: 'Search clients', placeholder: 'Client name' },
  selects: [orderStatus],
  dates: approved,
  sorts: (tab) => tab === 'agreements' ? approvalSorts : [
    ...approvalSorts.slice(0, 2),
    { value: 'client_asc', label: 'Client A–Z' },
    { value: 'client_desc', label: 'Client Z–A' },
  ],
  drills: [{ param: 'client', api: 'clientId', name: 'Client', label: (items) => items[0]?.client?.name }],
  summary: ({ summary }) => [
    { label: 'Orders', value: summary.agreements },
    { label: 'Clients', value: summary.clientCurrencyGroups },
  ],
  rowKey: (row, tab) => tab === 'agreements' ? row.orderId : `${row.client?.id}:${row.currency}`,
  columns: (tab, { drill }) => tab === 'agreements' ? orderColumns : [
    { key: 'client', label: 'Client', render: (row) => row.client?.name || '—', csv: (row) => row.client?.name },
    { key: 'orders', label: 'Orders', className: 'report-number', render: (row) => formatCount(row.original?.agreements), csv: (row) => row.original?.agreements },
    { key: 'approved', label: 'Approved value', className: 'report-number', render: (row) => groupValue(row.original), csv: (row) => groupValue(row.original) },
    { key: 'current', label: 'Value now', className: 'report-number', render: (row) => groupValue(row.current), csv: (row) => groupValue(row.current) },
    { key: 'cancelled', label: 'Cancelled', className: 'report-number', render: (row) => formatCount(row.cancelledAgreements), csv: (row) => row.cancelledAgreements },
    { key: 'last', label: 'Last approval', render: (row) => dateLabel(row.latestAcceptedAt), csv: (row) => row.latestAcceptedAt?.slice(0, 10) },
    {
      key: 'actions', label: 'Actions', srOnly: true,
      render: (row) => (
        <Action variant="text-button" onClick={() => drill({ view: 'agreements', client: row.client?.id, sort: '' })}>
          See orders
        </Action>
      ),
    },
  ],
}

const itemType = (row) => row.kind === 'decoration' && labels.decorationType[row.decorationType]
  ? `${labels.itemKind.decoration} · ${labels.decorationType[row.decorationType]}`
  : labels.itemKind[row.kind] || 'Unknown'
const itemQuantity = (row) => row.quantityEach ?? row.serviceQuantity ?? null

export const productSalesReport = {
  id: 'product-decoration-sales',
  group: 'Sales',
  Icon: Boxes,
  title: 'Product sales',
  short: 'Which products and decorations clients approved, and for how much.',
  description: 'Each product and decoration on approved orders, with its quantity and price.',
  noun: 'item',
  tabs: {
    param: 'kind',
    label: 'Item type',
    options: [{ value: '', label: 'All items' }, { value: 'goods', label: 'Products' }, { value: 'decoration', label: 'Decoration' }],
  },
  search: { param: 'componentSearch', label: 'Search items', placeholder: 'Product name or part code' },
  selects: [{
    param: 'lens',
    label: 'Show orders',
    options: [{ value: '', label: 'As they stand now' }, { value: 'original', label: 'As first approved' }],
  }],
  dates: approved,
  sorts: approvalSorts,
  summary: ({ summary }) => [
    { label: 'Product lines', value: summary.goods?.rows },
    { label: 'Units', value: summary.goods?.quantityEach },
    { label: 'Product sales', value: summary.goods?.selectionSaleAmount, money: true },
    { label: 'Decoration charges', value: summary.decoration?.additionalChargeAmount, money: true },
  ],
  rowKey: (row) => `${row.source?.orderId}:${row.lens}:${row.id}`,
  columns: () => [
    { key: 'item', label: 'Item', render: (row) => <Stack main={row.description || (row.kind === 'cancelled_scope' ? 'Order cancelled' : '—')} sub={row.partCode} />, csv: (row) => row.description },
    { key: 'type', label: 'Type', render: itemType, csv: itemType },
    { key: 'quantity', label: 'Quantity', className: 'report-number', render: (row) => formatCount(itemQuantity(row)), csv: itemQuantity },
    { key: 'amount', label: 'Amount', className: 'report-number', render: (row) => formatMoney(row.charges?.amount), csv: (row) => row.charges?.amount },
    { key: 'order', label: 'Order', render: (row) => <ProjectCell project={row.project} step="approval" title={row.source?.orderNumber} />, csv: (row) => row.source?.orderNumber },
    { key: 'client', label: 'Client', render: (row) => row.client?.name || '—', csv: (row) => row.client?.name },
    { key: 'approved', label: 'Approved', render: (row) => dateLabel(row.source?.originalAcceptedAt), csv: (row) => row.source?.originalAcceptedAt?.slice(0, 10) },
  ],
}
