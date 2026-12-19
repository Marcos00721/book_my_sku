// What each kind of supplier address is for, in plain words.
// `field` is the address's slot in the supplier's defaults (GET/PUT `/defaults`).
export const addressPurposeList = [
  { key: 'ordering', label: 'Ordering', field: 'orderingAddressId', help: 'Printed on purchase orders as the supplier’s address.' },
  { key: 'ship_from', label: 'Ship from', field: 'shipFromAddressId', help: 'Where the supplier ships orders from.' },
  { key: 'returns', label: 'Returns', field: 'returnsAddressId', help: 'Where you send goods back.' },
  { key: 'receiving', label: 'Receiving', field: 'receivingAddressId', help: 'Where blank goods are delivered for decorating.' },
]

export const addressPurposes = Object.fromEntries(addressPurposeList.map(purpose => [purpose.key, purpose.label]))

export function addressPurpose(key) {
  return addressPurposeList.find(purpose => purpose.key === key)
}

export const contactPurposes = [
  'sales_account',
  'ordering',
  'artwork_proofs',
  'production',
  'accounting',
  'general_support',
]

export function purposeLabel(value) {
  if (value === 'primaryContact') return 'Primary contact'
  if (addressPurposes[value]) return addressPurposes[value]
  return String(value || '')
    .replaceAll(/([A-Z])/g, ' $1')
    .replaceAll('_', ' ')
    .trim()
    .replace(/^\w/, (char) => char.toUpperCase())
}
