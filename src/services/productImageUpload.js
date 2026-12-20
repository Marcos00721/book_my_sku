import { uploadBytes } from './api'
import { mutate, readData } from './workspace'

const BUSY_RETRIES = 5

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    }, { once: true })
  })
}

/**
 * Send an image's bytes to its reserved asset. Several images can be sent at once;
 * when the server is busy with others (429) it says how long to wait, and the same
 * bytes go to the same asset again, so nothing is reserved twice.
 */
export async function sendImageBytes(path, bytes, type, signal, onProgress) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await uploadBytes(path, bytes, type, signal, onProgress)
    } catch (failure) {
      if (failure?.status !== 429 || attempt >= BUSY_RETRIES || signal?.aborted) throw failure
      await wait(Math.max(1000, failure.retryAfterMs || 0), signal)
    }
  }
}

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
  await sendImageBytes(`${productPath}/media/${intent.id}/content`, bytes, blob.type, signal)
  return intent.id
}
