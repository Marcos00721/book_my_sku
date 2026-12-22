// Every report, in the order the Reports page shows them: from first lead to
// final payment, then the delivery side. Each definition says which API fields
// it sends and how its rows look; ReportDetailPage does the rest.
import { reportRequirements } from '../../services/permissions'
import { fulfillmentReport, projectsReport, purchaseOrdersReport } from './operationsReports'
import { invoicesReport } from './invoicesReport'
import { clientSalesReport, inquiriesReport, productSalesReport, quotesReport, salesOrdersReport } from './salesReports'

export const reports = [
  inquiriesReport,
  quotesReport,
  salesOrdersReport,
  clientSalesReport,
  productSalesReport,
  invoicesReport,
  projectsReport,
  purchaseOrdersReport,
  fulfillmentReport,
].filter((report) => Object.hasOwn(reportRequirements, report.id))

export function findReport(id) {
  return reports.find((report) => report.id === id) || null
}

export function reportHref(id) {
  return `/app/reports/${id}`
}
