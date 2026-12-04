// Small display helpers for project product lines.

// "Red / Large · PC-123", or "Standard option" when there is nothing to show.
export function selectionLabel(selection) {
  const options = (selection.display?.tuple || []).map(entry => entry.valueLabel).join(' / ')
  return [options || 'Standard option', selection.display?.partCode].filter(Boolean).join(' · ')
}

// Friendly text for the warnings the API returns on each line.
const blockerText = {
  NO_SELECTIONS: 'No options chosen',
  DEMAND_INCOMPLETE: 'Quantity missing',
  CATALOG_UNITS_UNCONFIRMED: 'Packaging not confirmed',
}

export function lineWarnings(line) {
  return (line.blockers || []).map(code => blockerText[code] || code.replaceAll('_', ' ').toLowerCase())
}

export function formatQuantity(value) {
  return value == null ? '—' : Number(value).toLocaleString()
}
