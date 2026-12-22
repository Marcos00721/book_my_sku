// Sent invoices, balances and payments. Field names follow the backend's
// invoice-reports contract. Amounts are exact strings; there are no money
// totals because the server only counts the rows on each page.
import { Receipt } from 'lucide-react'
import { calendarDateLabel } from '../../utils/format'
import { choices, formatMoney, labels, responsible } from './reportFormat'
import { Person, ProjectCell, Stack, StateBadge } from './ReportCells'

const stillDue = ['unpaid', 'partially_paid']
const pastDue = (row) => stillDue.includes(row.status) && row.dueTiming === 'past_due_date'

export const invoicesReport = {
  id: 'invoices',
  group: 'Money',
  Icon: Receipt,
  title: 'Invoices',
  short: 'What clients owe, what is past due, and what needs checking.',
  description: 'Every sent invoice with its balance, due date and payment status.',
  noun: 'invoice',
  timezone: true,
  tabs: {
    param: 'view',
    label: 'Invoice view',
    options: [
      { value: 'register', label: 'All invoices' },
      { value: 'collections', label: 'To collect' },
      { value: 'exceptions', label: 'Needs review' },
    ],
  },
  search: { param: 'search', label: 'Search invoices', placeholder: 'Project name or reference' },
  selects: [
    { param: 'status', label: 'Payment status', options: choices('Any status', labels.invoice) },
    {
      param: 'dueTiming',
      label: 'Due',
      options: [
        { value: '', label: 'Any due date' },
        { value: 'past_due_date', label: 'Past due' },
        { value: 'due_today', label: 'Due today' },
        { value: 'future', label: 'Not due yet' },
      ],
    },
  ],
  dates: { label: 'Due', from: 'dueFrom', to: 'dueTo', kind: 'date' },
  sorts: [
    { value: 'due_asc', label: 'Due soonest' },
    { value: 'due_desc', label: 'Due latest' },
    { value: 'invoice_desc', label: 'Newest invoice' },
    { value: 'invoice_asc', label: 'Oldest invoice' },
    { value: 'outstanding_desc', label: 'Highest balance' },
    { value: 'outstanding_asc', label: 'Lowest balance' },
  ],
  summary: ({ summary, items = [] }) => [
    { label: 'Invoices', value: summary.invoices },
    { label: 'Still to collect', value: items.filter((row) => stillDue.includes(row.status)).length },
    { label: 'Past due', value: summary.canonicalDuePastDate },
    { label: 'Need review', value: summary.requiresReview },
  ],
  rowKey: (row) => row.invoice.id,
  columns: () => [
    {
      key: 'invoice', label: 'Invoice',
      render: (row) => <ProjectCell project={row.project} step="invoice" title={row.invoice.number} />,
      csv: (row) => `${row.invoice.number} (${row.project?.reference || ''})`,
    },
    { key: 'status', label: 'Status', render: (row) => <StateBadge map={labels.invoice} value={row.status} />, csv: (row) => labels.invoice[row.status]?.label },
    { key: 'date', label: 'Invoice date', render: (row) => calendarDateLabel(row.invoice.invoiceDate), csv: (row) => row.invoice.invoiceDate },
    {
      key: 'due', label: 'Due',
      render: (row) => <Stack main={calendarDateLabel(row.invoice.dueDate)} sub={pastDue(row) && <span className="report-late">Past due</span>} />,
      csv: (row) => row.invoice.dueDate,
    },
    { key: 'total', label: 'Total', className: 'report-number', render: (row) => formatMoney(row.amounts?.issuedTotal), csv: (row) => row.amounts?.issuedTotal },
    { key: 'balance', label: 'Balance', className: 'report-number', render: (row) => formatMoney(row.amounts?.outstanding), csv: (row) => row.amounts?.outstanding },
    { key: 'owner', label: 'Owner', render: (row) => <Person name={responsible(row, 'ownerId')} />, csv: (row) => responsible(row, 'ownerId') },
  ],
}
