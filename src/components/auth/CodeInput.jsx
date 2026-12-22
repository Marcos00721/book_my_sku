import { useId, useState } from 'react'
import { theme } from '@/crm-theme'

/**
 * A short number code shown as one box per digit. It is one real input laid
 * over the boxes, so typing, pasting, autofill and screen readers just work.
 */
export function CodeInput({ label, value, onChange, length = 6, disabled = false }) {
  const id = useId()
  const [focused, setFocused] = useState(false)
  const current = Math.min(value.length, length - 1)

  return (
    <div className="code-input">
      <label htmlFor={id} className={theme.label}>
        {label}
      </label>
      <div className="code-input-boxes">
        <input
          id={id}
          value={value}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern={`[0-9]{${length}}`}
          maxLength={length}
          required
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, length))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSelect={(event) => {
            // The text is hidden, so keep a plain cursor at the end. A
            // selection is left alone so a new code can be pasted over it.
            const input = event.currentTarget
            const end = input.value.length
            if (input.selectionStart === input.selectionEnd && input.selectionStart !== end)
              input.setSelectionRange(end, end)
          }}
        />
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className="code-input-box"
            data-current={(focused && index === current) || undefined}
          >
            {value[index]}
          </span>
        ))}
      </div>
    </div>
  )
}
