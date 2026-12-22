// "Download CSV": the backend has no export, so this follows the report's own
// pages (50 rows each) and builds the file in the browser. It stops at 1,000
// rows so one click never turns into hundreds of server requests.
import { queryPath, readData } from '../../services/workspace'
import { csvCell, downloadText } from '../clients/clientText'

export const DOWNLOAD_LIMIT = 1000

export async function collectReportRows({ path, query, signal, onProgress }) {
  const rows = []
  let before = null
  do {
    const data = await readData(queryPath(path, {
      ...query,
      limit: 50,
      before: before ? JSON.stringify(before) : undefined,
    }), { signal })
    rows.push(...(data.items || []))
    before = data.next || null
    onProgress?.(rows.length)
  } while (before && rows.length < DOWNLOAD_LIMIT)
  return { rows: rows.slice(0, DOWNLOAD_LIMIT), capped: Boolean(before) || rows.length > DOWNLOAD_LIMIT }
}

// Columns with a csv() reader become spreadsheet columns, with the same headings as the table.
export function reportCsv(columns, rows) {
  const exported = columns.filter((column) => column.csv)
  const lines = [
    exported.map((column) => column.label),
    ...rows.map((row) => exported.map((column) => column.csv(row))),
  ]
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n')
}

export function saveReportCsv({ report, tab, columns, rows }) {
  const day = new Date().toISOString().slice(0, 10)
  const name = [report.id, tab, day].filter(Boolean).join('-')
  downloadText(`${name}.csv`, reportCsv(columns, rows))
}
