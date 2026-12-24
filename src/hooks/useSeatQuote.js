import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'

export const MIN_SEATS = 1
export const MAX_SEATS = 1000
const RANGE_MESSAGE = `Enter a whole number from ${MIN_SEATS} to ${MAX_SEATS}.`
// Wait for a short pause in typing or clicking before asking for a new price.
const QUOTE_DELAY_MS = 350

function parseSeats(input) {
  const text = String(input ?? '').trim()
  if (!text) return { error: 'Enter the number of seats.' }
  if (!/^\d+$/.test(text)) return { error: RANGE_MESSAGE }
  const value = Number(text)
  if (value < MIN_SEATS || value > MAX_SEATS) return { error: RANGE_MESSAGE }
  return { value }
}

// Only a server quote for exactly this seat count may be shown as payable.
function isQuoteFor(data, quantity) {
  return data?.state === 'available' &&
    data.checkoutMode === 'subscription' &&
    data.initialQuantity === quantity &&
    data.firstCharge?.quantity === quantity &&
    Number.isSafeInteger(data.firstCharge?.amountMinor) &&
    data.firstCharge.amountMinor >= 0 &&
    data.firstCharge.currency === data.offer?.currency &&
    Array.isArray(data.offer?.phases) &&
    data.offer.phases.length > 0 &&
    data.offer.phases.every(phase =>
      Number.isSafeInteger(phase.unitAmountMinor) &&
      phase.unitAmountMinor >= 0 &&
      Number.isSafeInteger(phase.unitAmountMinor * quantity))
}

/**
 * Seat count plus the server's price for it. The price updates by itself
 * after the user stops typing; `ready` is true only when the shown price is
 * the server's quote for the seat count in the box.
 */
export function useSeatQuote(path, preview) {
  const startQuantity = preview.initialQuantity ?? MIN_SEATS
  const [input, setInput] = useState(String(startQuantity))
  const [quote, setQuote] = useState(() =>
    isQuoteFor(preview, startQuantity) ? preview : null)
  const [failure, setFailure] = useState(null)
  const parsed = parseSeats(input)
  const quantity = parsed.value ?? null
  const ready = quote != null && quantity != null && quote.initialQuantity === quantity
  const failed = failure != null && failure.quantity === quantity
  const updating = quantity != null && !ready && !failed
  const delay = quote ? QUOTE_DELAY_MS : 0
  const allowed = preview.checkoutAllowed
  useEffect(() => {
    if (!updating) return undefined
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`${path}/offer?quantity=${quantity}`)
        if (stale) return
        if (!isQuoteFor(data, quantity))
          throw new Error('Seat pricing could not be confirmed. Refresh your billing details and try again.')
        setQuote({ ...data, checkoutAllowed: allowed && data.checkoutAllowed })
      } catch (error) {
        if (!stale) setFailure({ quantity, error })
      }
    }, delay)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [updating, quantity, path, delay, allowed])
  const retry = useCallback(() => setFailure(null), [])
  return {
    input,
    setInput,
    quantity,
    fieldError: parsed.error ?? null,
    quote,
    ready,
    updating,
    error: failed ? failure.error : null,
    retry,
  }
}
