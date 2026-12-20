import { api, ApiError } from './api'

export const sagePath = (base, suffix = '') => `${base}/sage${suffix}`
export const completionPath = (base, productId) => sagePath(base, `/products/${encodeURIComponent(productId)}/completion`)

const messages = {
  SAGE_DISABLED: 'SAGE is not enabled for this workspace yet. Contact your workspace owner or support.',
  SAGE_SCHEMA_REQUIRED: 'SAGE setup needs a backend update. Contact support.',
  SAGE_CONNECTION_REQUIRED: 'Connect your SAGE account in Workspace → Integrations before browsing the catalog.',
  SAGE_CONNECTION_CHANGED: 'The SAGE connection changed. Reload and review your selection again.',
  SAGE_ENTITLEMENT_REQUIRED: 'This action needs a SAGE login with full catalog access. Ask your workspace owner to review the connection.',
  SAGE_PREVIEW_STALE: 'This preview expired or changed. Load a fresh preview and review your selections.',
  SAGE_QUERY_BUDGET_EXHAUSTED: 'The workspace SAGE query allowance is used up. Wait before making another catalog request.',
  SAGE_ALREADY_IMPORTED: 'This SAGE product is already imported. Open the existing product to review updates.',
  SAGE_REFRESH_CONFLICT: 'Local product edits conflict with SAGE. Keep your local changes and review the comparison again.',
  SAGE_SUPPLIER_MAPPING_CONFLICT: 'This product’s supplier doesn’t match the supplier linked to SAGE. Check the product’s supplier, then try again.',
  SAGE_SUPPLIER_AMBIGUOUS: 'More than one of your suppliers has this SAGE supplier’s name. Rename the extra one in Suppliers, then import again.',
  SAGE_SUPPLIER_METADATA_REQUIRED: 'SAGE didn’t send this product’s supplier details. Preview the product again, then import.',
  SAGE_CATEGORY_METADATA_REQUIRED: 'SAGE didn’t send a category for this product. Preview the product again, then import.',
  SAGE_PREVIEW_IDENTITY_MISMATCH: 'This preview belongs to a different SAGE product. Close it and preview the product again.',
  SAGE_MEDIA_RETRY_LIMIT: 'The image recovery limit has been reached. Review the product and make a new image selection.',
  SAGE_CONFIGURATION_CONFLICT: 'The product already has a different configuration. Review it in the Variants tab.',
  SAGE_SOURCE_NOT_FOUND: 'This product has no available SAGE source. Use Browse SAGE to import a product first.',
}

// Show only allowlisted diagnostics. Credentials, tokens and provider errors never
// become messages, browser storage or URLs.
export function sageError(error) {
  return new ApiError(messages[error.code] || (error.status === 403
    ? 'Your current workspace permissions do not allow this SAGE action.'
    : 'The SAGE request could not be completed. Review your connection or try again.'), {
    code: error.code || 'SAGE_UNAVAILABLE', status: error.status || 0,
    requestId: error.requestId, retryAfterMs: error.retryAfterMs || 0,
  })
}

export async function sageRead(path, options) {
  try { return (await api.get(path, options)).data }
  catch (error) { throw sageError(error) }
}

export function sageProductLink(productId, providerProductId, operationId) {
  const query = new URLSearchParams({ tab: 'sage' })
  if (providerProductId) query.set('sageProduct', providerProductId)
  if (operationId) query.set('sageOperation', operationId)
  return `/app/products/${encodeURIComponent(productId)}?${query}`
}

export function sageCapabilities(workspace) {
  const view = workspace.can('products.view') && workspace.can('sage.view')
  return {
    view,
    browse: view && workspace.writesAllowed,
    import: view && workspace.canViewCosts && workspace.canWrite('sage.add') && workspace.canWrite('products.add'),
    refresh: view && workspace.canViewCosts && workspace.canWrite('sage.edit') && workspace.canWrite('products.edit'),
    complete: view && workspace.canWrite('sage.add') && workspace.canWrite('products.edit'),
  }
}
