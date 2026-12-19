export type ClientStatus = 'active' | 'archived' | string

export interface Client {
  _id: string
  organizationId: string
  createdBy?: string
  name: string
  status: ClientStatus
  __v: number
  createdAt: string | null
  updatedAt?: string | null
  clientCode?: string | null
  website?: string | null
  accountLabel?: string | null
  industryId?: string | null
  notesHtml?: string
  defaultBillingAddressId?: string | null
  defaultShippingAddressId?: string | null
  normalizedName?: string
  searchVersion?: number
  /** Default terms for new quotes; invoices are due `days` after the invoice date. */
  paymentTerms?: ClientPaymentTerms | null
  taxExempt?: boolean
  /** Only on list rows. Counts are null when the viewer may not see contacts or projects. */
  summary?: ClientListSummary
}

export interface ClientPaymentTerms {
  label: string
  days: number
}

export interface ClientListSummary {
  primaryContactName: string | null
  activeContactCount: number | null
  contactsAvailability: 'available' | 'unavailable'
  openProjectCount: number | null
  projectsAvailability: 'available' | 'unavailable'
  accountManagerLabel: string | null
}

export interface ClientListResponse {
  items: Client[]
  next?: string | null
}

export type ClientListStateFilter = 'active' | 'archived' | 'all'

/** Values for add/edit client forms (RHF). */
export interface ClientFormValues {
  name: string
  accountLabel: string
  website: string
  industryId: string
  notesHtml: string
}
