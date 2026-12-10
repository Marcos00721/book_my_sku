import { uploadBytes } from './api'
import { mutate, readData } from './workspace'

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

/**
 * Add a finished image (e.g. a mockup) to a product's image library, using the
 * same three-step contract as the Images tab: reserve → upload bytes. The image
 * is processed by the server and appears in the library when ready.
 * `productPath` is `/organizations/<id>/products/<productId>`.
 */
export async function uploadProductImage(productPath, blob, { signal } = {}) {
  const bytes = await blob.arrayBuffer()
  const sha256 = await sha256Hex(bytes)
  const media = await readData(`${productPath}/media`, { signal })
  const intent = await mutate('post', `${productPath}/media/intents`, {
    expectedRevision: media.revision,
    sha256,
    type: blob.type,
  })
  await uploadBytes(`${productPath}/media/${intent.id}/content`, bytes, blob.type, signal)
  return intent.id
}
