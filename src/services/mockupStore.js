// Mockup storage. Until the backend has a mockups API, records are kept in this
// browser's IndexedDB. Keep every read and write in this file so switching to
// server storage later only changes this module.
//
// Record shape:
// {
//   id, scope, name, mode: 'photo' | '3d', createdAt, updatedAt,
//   surface: { width, height },
//   base: { blob, name, assetId? } | null,      // photo mode
//   product: { shape, color } | null,           // 3D mode
//   layers: [...],                              // see components/mockups/mockupModel.js
//   preview: Blob,                              // the rendered mockup image
//   link?: { designKey, placementId, lineId }   // project decoration this belongs to
// }

const DB_NAME = 'bookmysku-mockups'
const STORE = 'mockups'

let opening = null

function openDatabase() {
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('This browser cannot store mockups. Use a current version of Chrome, Edge, Safari or Firefox.'))
  }
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('scope', 'scope')
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        opening = null
        reject(new Error('Saved mockups could not be opened in this browser.'))
      }
    })
  }
  return opening
}

function run(mode, work) {
  return openDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode)
    const request = work(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request?.result)
    transaction.onerror = () => reject(transaction.error || new Error('The mockup could not be saved.'))
    transaction.onabort = () => reject(transaction.error || new Error('The mockup could not be saved. The browser may be out of storage space.'))
  }))
}

/** One list of mockups per organization + product, or organization + project. */
export function mockupScope(base, kind, key) {
  return `${base}|${kind}|${key}`
}

export async function listMockups(scope) {
  const items = await run('readonly', (store) => store.index('scope').getAll(scope))
  return (items || []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function saveMockup(record) {
  return run('readwrite', (store) => store.put(record)).then(() => record)
}

export function deleteMockup(id) {
  return run('readwrite', (store) => store.delete(id))
}
