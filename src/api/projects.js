// All Project module API calls live here.
// `base` is the organization URL from the workspace, e.g. `/organizations/<id>`.
// Reads return plain paths for `useResource(path)`; writes call `mutate`,
// which adds the Idempotency-Key header and safely retries uncertain saves.
import { mutate, queryPath, readData } from '../services/workspace'

// ---------- Projects ----------

export function projectListPath(base, filters) {
  return queryPath(`${base}/projects`, { limit: 25, ...filters })
}

export function projectPath(base, reference) {
  return `${base}/projects/${reference}`
}

export function projectActivityPath(base, reference, beforeRevision) {
  return queryPath(`${projectPath(base, reference)}/activity`, { limit: 25, beforeRevision })
}

// People who can be assigned as owner / representatives.
export function assignmentOptionsPath(base, clientId) {
  return queryPath(`${base}/assignment-options`, { purpose: 'project', clientId, limit: 50 })
}

// Used with useMutation().run(...) so the dialog can show "Retry same request".
export function createProjectRequest(base, payload) {
  return ['post', `${base}/projects`, payload]
}

export function updateProjectRequest(base, reference, payload) {
  return ['patch', projectPath(base, reference), payload]
}

// ---------- Project products (line items) ----------

function linesPath(base, reference) {
  return `${projectPath(base, reference)}/lines`
}

export function projectLinesPath(base, reference) {
  return linesPath(base, reference)
}

// A project can hold up to 100 lines and the API pages 50 at a time,
// so we read every page and return one combined list.
export async function loadAllLines(path, { signal } = {}) {
  let before
  let items = []
  let data
  do {
    data = await readData(queryPath(path, { limit: 50, before }), { signal })
    items = items.concat(data.items || [])
    before = data.next || undefined
  } while (before)
  return { ...data, items, next: null }
}

export function addLineRequest(base, reference, payload) {
  return ['post', linesPath(base, reference), payload]
}

export function editLineRequest(base, reference, lineId, payload) {
  return ['patch', `${linesPath(base, reference)}/${lineId}`, payload]
}

export function removeLine(base, reference, line, setRevision) {
  return mutate('delete', `${linesPath(base, reference)}/${line._id}`, {
    expectedSetRevision: setRevision,
    expectedLineRevision: line.revision,
  })
}

export function reorderLines(base, reference, lineIds, setRevision) {
  return mutate('put', `${linesPath(base, reference)}/order`, {
    expectedSetRevision: setRevision,
    lineIds,
  })
}

// ---------- Catalog reads used by the product picker ----------

export function productPath(base, productId) {
  return `${base}/products/${productId}`
}

export function productVariantsPath(base, productId) {
  return queryPath(`${productPath(base, productId)}/variants`, { status: 'selectable' })
}

// Variants come 50 per page; read them all so the user sees every option.
export async function loadAllVariants(path, { signal } = {}) {
  let after
  let items = []
  let data
  do {
    data = await readData(queryPath(path, { limit: 50, after }), { signal })
    items = items.concat(data.items || [])
    after = data.next || undefined
  } while (after)
  return { ...data, items, next: null }
}
