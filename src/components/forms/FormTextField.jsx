import { useRef } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import { TextField } from '../common/TextField'

/**
 * RHF text field — uses shared TextField chrome.
 * `startHere` puts the cursor in this field when the form opens. The user did
 * not choose to be there, so leaving it empty without typing shows no error
 * (and moves nothing under the pointer) until they type or submit.
 */
export function FormTextField({
  name,
  startHere = false,
  label,
  hint,
  icon,
  prefix,
  trailingControl,
  formatValue,
  disabled,
  className = '',
  onChange,
  onBlur,
  ...inputProps
}) {
  const { control, formState } = useFormContext()
  const { field, fieldState } = useController({ name, control, disabled })
  const isDisabled = Boolean(
    field.disabled || formState.disabled || disabled || formState.isSubmitting,
  )

  const typed = useRef(false)

  const handleChange = (event) => {
    typed.current = true
    const input = event.currentTarget
    const originalValue = input.value
    const previousValue = String(field.value ?? '')
    const nextValue = formatValue ? formatValue(originalValue, previousValue) : originalValue
    // The formatter refused the typed character, so the caret goes back to where it was.
    const refused = formatValue && nextValue === previousValue && originalValue.length > previousValue.length
    const selectionStart = refused
      ? Math.max(0, input.selectionStart - (originalValue.length - previousValue.length))
      : input.selectionStart

    field.onChange(nextValue)
    onChange?.(event)

    if (formatValue && selectionStart !== null) {
      const digitsBeforeCaret = (refused ? previousValue : originalValue)
        .slice(0, selectionStart)
        .replace(/\D/g, '').length
      let nextCaret = 0
      let digitsSeen = 0
      while (nextCaret < nextValue.length && digitsSeen < digitsBeforeCaret) {
        if (/\d/.test(nextValue[nextCaret])) digitsSeen += 1
        nextCaret += 1
      }
      if (event.nativeEvent.inputType === 'deleteContentForward') {
        while (nextCaret < nextValue.length && /\D/.test(nextValue[nextCaret])) {
          nextCaret += 1
        }
      }
      requestAnimationFrame(() => {
        if (document.activeElement === input) {
          input.setSelectionRange(nextCaret, nextCaret)
        }
      })
    }
  }

  return (
    <TextField
      {...inputProps}
      {...field}
      name={name}
      label={label}
      hint={hint}
      icon={icon}
      prefix={prefix}
      trailing={trailingControl}
      error={fieldState.error?.message}
      disabled={isDisabled}
      className={className}
      autoFocus={startHere || inputProps.autoFocus}
      value={field.value ?? ''}
      onChange={handleChange}
      onBlur={(event) => {
        if (!(startHere && !typed.current && !field.value)) field.onBlur()
        onBlur?.(event)
      }}
    />
  )
}