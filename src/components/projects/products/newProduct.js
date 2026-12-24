// "New product", inside a project and on the Products page: one short form that saves the
// product, its colors and sizes, and its price, and makes it ready to sell. SAGE products
// use the same form, filled in from the SAGE catalog.

import { customProductPaths } from '../../../services/customProductApi'
import { uploadProductImage } from '../../../services/productImageUpload'
import { sageError, sagePath } from '../../../services/sage'
import { mutate, readData } from '../../../services/workspace'
import { buildPriceTables } from '../../../utils/priceTable'
import { buildCatalog } from './newProductForm'
import { QuoteProblem } from './quoteSaving'

/**
 * Save everything on the form, one step after another:
 *   the product → its colors and sizes → its photo, if any → its price → ready to sell.
 * `work` remembers the steps that are done, so "Try again" continues where it stopped
 * instead of creating the product twice.
 *   sage  the SAGE preview this product comes from, or null
 *   projectReference  the project it is made for, if any: making it ready then counts for that project
 */
export async function saveNewProduct({ base, values, sage, work, onProgress, projectReference = null }) {
  const catalog = buildCatalog(values)
  if (!work.productId) {
    onProgress('Saving the product…')
    work.productId = sage ? await importFromSage(base, sage)
      : (await mutate('post', customProductPaths.collection(base), {
        name: values.name.trim(), supplierId: values.supplierId, supplierItemCode: values.itemCode.trim() || null, catalog,
      })).id
  }

  const path = customProductPaths.detail(base, work.productId)
  let product = await readData(path)
  if (product.configuration?.mode === 'unresolved') {
    onProgress('Saving colors and sizes…')
    await mutate('patch', path, { expectedRevision: product.revision, catalog })
    product = await readData(path)
  }

  // The uploaded photo is remembered, so "Try again" only has to make it the cover.
  if (values.photo && !work.photoSaved) {
    onProgress('Saving the photo…')
    work.photoId ||= await uploadProductImage(path, values.photo)
    await mutate('post', `${path}/media/association`, { expectedRevision: (await readData(path)).revision, assetId: work.photoId })
    work.photoSaved = true
  }

  if (!work.priced) {
    onProgress('Saving the price…')
    const pricing = await readData(`${path}/pricing/tables`)
    const result = await mutate('post', `${path}/pricing/tables`, {
      productRevision: pricing.productRevision,
      source: pricing.source,
      tables: buildPriceTables([{ name: 'Standard', mode: 'all', breaks: values.prices }], pricing.eligibleVariantIds),
    })
    if (result.blockers?.length) throw new QuoteProblem('The price isn’t complete yet. Check what you pay and what you charge, then try again.')
    work.priced = true
  }

  if (product.status !== 'active') {
    onProgress('Almost done…')
    await mutate('post', `${path}/activate`, {
      expectedRevision: (await readData(path)).revision,
      ...(projectReference ? { projectReference } : {}),
    })
  }
  return { id: work.productId, name: product.name }
}

// With its first picture, so the product has a photo. The server finds or adds the
// supplier and category from the SAGE product, so neither is chosen on the form.
async function importFromSage(base, sage) {
  try {
    const result = await mutate('post', sagePath(base, '/import'), {
      token: sage.token, providerProductId: sage.candidate.providerProductId,
      images: (sage.candidate.pictures || []).slice(0, 1).map(picture => picture.index),
    })
    return result.productId
  } catch (error) {
    throw sageError(error)
  }
}
