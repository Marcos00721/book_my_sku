// Plain helpers for the simple purchasing planner (no React here).
//
// The backend models a full delivery route. Our simple form covers the usual case:
//   supplier makes the product → each decorator decorates it → it ships to ONE client address.
// We turn that into the backend's steps / shipments / allocations, and keep every
// generated ID stable between edits (the backend requires that).

// ---------- stable IDs ----------
// Each route piece gets a readable key; `ids` maps key -> UUID.
const goodsKey = selectionId => `goods:${selectionId}`
const decorationKey = (selectionId, decoratorId) => `decoration:${selectionId}:${decoratorId}`
const allocationKey = selectionId => `delivery:${selectionId}`
const shipmentKey = (fromKey, toKey) => `ship:${fromKey}>${toKey}`

function idFor(ids, key) {
  if (!ids[key]) ids[key] = crypto.randomUUID()
  return ids[key]
}

// Rebuild the key -> UUID map from a saved plan so edits reuse the same IDs.
// `retired`: draft IDs of withdrawn orders. Their lines need new IDs to be ordered again.
export function idsFromSavedPlan(plan, retired = new Set()) {
  const ids = {}
  if (!plan) return ids
  const stepKeys = {}
  for (const step of plan.intent.steps || []) {
    const key = step.kind === 'goods' ? goodsKey(step.selectionId) : decorationKey(step.selectionId, step.supplier.id)
    ids[key] = step.id
    stepKeys[step.id] = key
  }
  const allocationKeys = {}
  for (const allocation of plan.intent.allocations || []) {
    ids[allocationKey(allocation.selectionId)] = allocation.id
    allocationKeys[allocation.id] = allocationKey(allocation.selectionId)
  }
  for (const shipment of plan.intent.shipments || []) {
    const toKey = shipment.toStepId ? stepKeys[shipment.toStepId] : allocationKeys[shipment.allocationId]
    if (stepKeys[shipment.fromStepId] && toKey) ids[shipmentKey(stepKeys[shipment.fromStepId], toKey)] = shipment.id
  }
  for (const draft of plan.drafts || []) {
    if (retired.has(draft.id)) continue
    for (const line of draft.lines) ids[`line:${line.shipmentId}`] = line.id
  }
  return ids
}

// Read the simple form values back out of a saved plan.
export function formFromSavedPlan(plan) {
  const form = { addressId: '', supplierShipDate: '', decoratorShipDate: '', arrivalDate: '', timezone: '', receiving: {} }
  if (!plan) return form
  const intent = plan.intent
  const firstDelivery = intent.allocations?.[0]
  form.addressId = firstDelivery?.receiver?.location?.id || ''
  form.arrivalDate = firstDelivery?.arrivalDate || ''
  const stepKind = Object.fromEntries((intent.steps || []).map(step => [step.id, step.kind]))
  for (const shipment of intent.shipments || []) {
    if (shipment.method !== 'ship') continue
    if (stepKind[shipment.fromStepId] === 'goods' && !form.supplierShipDate) form.supplierShipDate = shipment.date || ''
    if (stepKind[shipment.fromStepId] === 'decoration' && !form.decoratorShipDate) form.decoratorShipDate = shipment.date || ''
    if (!form.timezone) form.timezone = shipment.timezone || ''
  }
  for (const step of intent.steps || []) {
    if (step.kind === 'decoration' && step.receivingLocation) form.receiving[step.supplier.id] = step.receivingLocation.id
  }
  return form
}

// ---------- building the route ----------

/** Every business that works on this order: goods suppliers and decorators. */
export function vendorIds(source) {
  const ids = new Set(source.selections.map(selection => selection.supplier.id))
  for (const placement of source.placements) ids.add(placement.decorator.id)
  return [...ids]
}

export function decoratorIds(source) {
  return [...new Set(source.placements.map(placement => placement.decorator.id))]
}

/**
 * Build the backend "intent" from the simple form.
 * vendors: { [id]: { name, revision } } (current supplier records)
 * address: the chosen client shipping address { id, revision }
 * receiving: { [decoratorId]: { id, revision } } decorator receiving addresses
 */
export function buildIntent({ order, source, form, vendors, address, receiving, ids }) {
  const allocations = []
  const steps = []
  const shipments = []
  const timezone = form.timezone

  for (const selection of source.selections) {
    const quantityEach = selection.quantityEach
    const supplierId = selection.supplier.id
    const goods = {
      id: idFor(ids, goodsKey(selection.selectionId)),
      kind: 'goods',
      selectionId: selection.selectionId,
      quantityEach,
      supplier: { id: supplierId, revision: vendors[supplierId]?.revision ?? selection.supplier.revision },
    }
    const chain = [{ step: goods, key: goodsKey(selection.selectionId) }]

    // One decoration step per decorator, covering all its placements for this product option.
    const placements = source.placements.filter(placement => placement.selectionIds.includes(selection.selectionId))
    for (const decoratorId of [...new Set(placements.map(placement => placement.decorator.id))]) {
      const key = decorationKey(selection.selectionId, decoratorId)
      const step = {
        id: idFor(ids, key),
        kind: 'decoration',
        selectionId: selection.selectionId,
        quantityEach,
        supplier: { id: decoratorId, revision: vendors[decoratorId]?.revision ?? placements.find(item => item.decorator.id === decoratorId).decorator.revision },
        placementIds: placements.filter(placement => placement.decorator.id === decoratorId).map(placement => placement.id),
      }
      if (receiving[decoratorId]) {
        step.receivingLocation = { kind: 'supplier_address', supplierId: decoratorId, id: receiving[decoratorId].id, revision: receiving[decoratorId].revision }
      }
      chain.push({ step, key })
    }

    const delivery = {
      id: idFor(ids, allocationKey(selection.selectionId)),
      selectionId: selection.selectionId,
      quantityEach,
      receiver: { kind: 'client', location: { kind: 'client_address', id: address.id, revision: address.revision } },
    }
    if (form.arrivalDate) {
      delivery.arrivalDate = form.arrivalDate
      delivery.arrivalTimezone = timezone
    }
    allocations.push(delivery)
    steps.push(...chain.map(item => item.step))

    // Connect the chain: supplier → decorator(s) → client.
    chain.forEach((from, index) => {
      const to = chain[index + 1]
      const toKey = to ? to.key : allocationKey(selection.selectionId)
      const shipment = {
        id: idFor(ids, shipmentKey(from.key, toKey)),
        fromStepId: from.step.id,
        quantityEach,
      }
      if (to) shipment.toStepId = to.step.id
      else shipment.allocationId = delivery.id
      // Same business doing the next step: an internal hand-off, nothing ships.
      if (to && to.step.supplier.id === from.step.supplier.id) {
        shipment.method = 'internal'
      } else {
        shipment.method = 'ship'
        const date = from.step.kind === 'goods' ? form.supplierShipDate : form.decoratorShipDate
        if (date) {
          shipment.date = date
          shipment.timezone = timezone
        }
      }
      shipments.push(shipment)
    })
  }

  return {
    orderRevisionId: order.orderRevisionId,
    expectedDocumentHash: order.documentHash,
    allocations, steps, shipments, groups: [], additionalItems: [],
  }
}

/**
 * Turn the backend's suggested groups into purchase-order drafts.
 * Saved drafts keep their IDs and names; drafts that no longer match are sent empty
 * (the backend requires every saved draft to be sent back). A withdrawn order (`retired`)
 * can't be placed again, so its work moves to a new draft.
 */
export function composeDrafts({ groups, savedDrafts = [], ids, vendorName, retired = new Set() }) {
  const savedDraftByShipment = {}
  for (const draft of savedDrafts) {
    if (retired.has(draft.id)) continue
    for (const line of draft.lines) savedDraftByShipment[line.shipmentId] = draft
  }
  const used = new Set()

  const drafts = groups.filter(group => group.lines?.length).map(group => {
    const saved = group.lines.map(line => savedDraftByShipment[line.shipmentId]).find(draft => draft && !used.has(draft.id))
    const id = saved?.id || idFor(ids, `draft:${group.id}`)
    used.add(id)
    return {
      id,
      label: saved?.label || cleanLabel(`${vendorName(group.vendorId)} · ${groupWork(group)}${group.date ? ` · ${group.date}` : ''}`),
      lines: group.lines.map(line => ({ id: idFor(ids, `line:${line.shipmentId}`), shipmentId: line.shipmentId, quantityEach: line.quantityEach })),
    }
  })
  for (const draft of savedDrafts) {
    if (!used.has(draft.id)) drafts.push({ id: draft.id, label: draft.label, lines: [] })
  }
  return drafts
}

// What a group is for. Newer servers can put products and decoration on one order (`roles`).
function groupWork(group) {
  const roles = group.roles || [group.role]
  if (roles.includes('goods') && roles.includes('decoration')) return 'Products and decoration'
  return roles.includes('goods') ? 'Products' : 'Decoration'
}

/** The saved plan with a withdrawn order's lines moved to a new draft, so it can be placed again. */
export function reorderEnvelope(envelope, draftId) {
  const old = envelope.drafts.find(draft => draft.id === draftId)
  return {
    ...envelope,
    drafts: [
      ...envelope.drafts.map(draft => (draft.id === draftId ? { ...draft, lines: [] } : draft)),
      { id: crypto.randomUUID(), label: old.label, lines: old.lines.map(line => ({ ...line, id: crypto.randomUUID() })) },
    ],
  }
}

function cleanLabel(text) {
  return text.replace(/[<>]/g, '').trim() || 'Purchase order'
}

// ---------- plain-language blockers ----------

const blockerText = {
  FINAL_QUANTITY_MISMATCH: 'Not all of a product is being delivered.',
  PURCHASE_QUANTITY_MISMATCH: 'Not all of a product is being bought.',
  DECORATION_QUANTITY_MISMATCH: 'Some decoration has not been planned.',
  FINAL_RECEIVER_REQUIRED: 'The client or delivery receiver is not active.',
  SUPPLIER_REVIEW_REQUIRED: 'A supplier is inactive, changed, or can’t do this work. Check the supplier.',
  SUPPLIER_SUBSTITUTION_REVIEW_REQUIRED: 'A different supplier from the quote was chosen.',
  DECORATOR_SUBSTITUTION_REVIEW_REQUIRED: 'A different decorator from the quote was chosen.',
  SHIPMENT_DATE_REQUIRED: 'A ship date is missing.',
  SHIPMENT_LOCATION_REQUIRED: 'A delivery address is missing (for example the decorator’s receiving address).',
  ARRIVAL_TIMING_REVIEW_REQUIRED: 'Check the in-hands date and time zone.',
  SHIP_AFTER_REQUIRED_ARRIVAL: 'A ship date is after the in-hands date.',
  ROUTE_DATE_SEQUENCE_CONFLICT: 'The decorator ships before the products arrive. Check the dates.',
  ORIGINAL_CLIENT_INACTIVE: 'The client is no longer active.',
  CATALOG_SOURCE_REVIEW_REQUIRED: 'A product or option is no longer available in the catalog.',
  PROCUREMENT_OVERALLOCATED: 'More is planned than the order allows.',
  PO_GROUP_INCOMPATIBLE: 'A purchase order mixes items that can’t go together.',
  PO_GROUP_SPLIT: 'Items that belong on one purchase order are on two. Open the delivery details and save again.',
  PO_GROUPING_EVIDENCE_REQUIRED: 'An item has no complete delivery details.',
  RECEIVER_ADDRESS_REVIEW_REQUIRED: 'A delivery address is out of date. Choose it again.',
  EMPTY_GROUP: 'A purchase order is empty.',
}

export function planBlockerMessage(blocker) {
  return blockerText[blocker.code] || blocker.code.replaceAll('_', ' ').toLowerCase()
}

// Unique, readable list of problems (several products can share the same problem).
export function planBlockerMessages(blockers = []) {
  return [...new Set(blockers.map(planBlockerMessage))]
}
