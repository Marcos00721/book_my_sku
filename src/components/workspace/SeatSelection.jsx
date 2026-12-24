import { Minus, Plus } from 'lucide-react'
import { MAX_SEATS, MIN_SEATS } from '../../hooks/useSeatQuote'
import { ErrorNotice, Field } from './Elements'

function seatHint(quantity) {
  if (quantity == null) return 'Include yourself in the total.'
  const teammates = quantity - 1
  const who = teammates === 0
    ? 'Just you.'
    : `You and ${teammates} teammate${teammates === 1 ? '' : 's'}.`
  return `${who} You pay for every seat, even before you invite anyone.`
}

/** Number box with − and + buttons. Enter never submits the payment form. */
export function SeatStepper({ seats, disabled = false, onChange }) {
  const numeric = Number(seats.input)
  const base = String(seats.input).trim() !== '' && Number.isFinite(numeric)
    ? Math.min(MAX_SEATS, Math.max(MIN_SEATS, Math.trunc(numeric)))
    : seats.quote?.initialQuantity ?? MIN_SEATS
  function set(value) {
    seats.setInput(String(value))
    onChange?.()
  }
  return (
    <div className="seat-stepper">
      <Field
        label="Number of seats"
        type="number"
        inputMode="numeric"
        min={MIN_SEATS}
        max={MAX_SEATS}
        step="1"
        required
        value={seats.input}
        disabled={disabled}
        onChange={(event) => set(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
        error={seats.fieldError ?? undefined}
        hint={seatHint(seats.quantity)}
        trailing={
          <div className="seat-stepper-buttons">
            <button
              type="button"
              aria-label="Remove a seat"
              disabled={disabled || base <= MIN_SEATS}
              onClick={() => set(base - 1)}
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Add a seat"
              disabled={disabled || base >= MAX_SEATS}
              onClick={() => set(base + 1)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>
        }
      />
      <p className="seat-stepper-status" aria-live="polite">
        {seats.updating ? (seats.quote ? 'Updating your total…' : 'Loading prices…') : ''}
      </p>
      <ErrorNotice error={seats.error} retry={seats.error ? seats.retry : undefined} />
    </div>
  )
}

/** Shown only until the first price arrives (or when it cannot load). */
export function SeatPicker({ seats }) {
  return (
    <div className="space-y-md">
      <h3>How many seats do you need?</h3>
      <SeatStepper seats={seats} />
    </div>
  )
}
