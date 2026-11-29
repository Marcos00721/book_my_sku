import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import { theme } from '@/crm-theme'
import { FieldFrame } from './FieldFrame'
import { Tooltip } from './Tooltip'
import { inputValidationMessage } from '../../utils/inputValidation'

/**
 * App-wide text input. Same size/chrome as SelectField.
 * One bordered control; icons sit inside as overlays.
 * Use spacing token `none` (not `0`) — this theme has no numeric zero scale.
 */
export const TextField = forwardRef(function TextField(
  {
    label,
    hint,
    error,
    required = false,
    icon,
    prefix,
    trailing,
    id,
    className = '',
    controlClassName = '',
    disabled,
    title,
    onChange,
    onInvalid,
    ...props
  },
  ref,
) {
  const inputRef = useRef(null)
  const [nativeError, setNativeError] = useState(null)
  const attachInput = useCallback((node) => {
    inputRef.current = node
    if (typeof ref === 'function') return ref(node)
    if (ref) ref.current = node
  }, [ref])
  // Recheck controlled values and form resets, including pasted or autofilled values.
  useEffect(() => {
    const input = inputRef.current
    if (input && !input.form?.noValidate) input.setCustomValidity(inputValidationMessage(input))
  })
  useEffect(() => {
    const form = inputRef.current?.form
    const clearError = () => setNativeError(null)
    form?.addEventListener('reset', clearError)
    return () => form?.removeEventListener('reset', clearError)
  }, [])
  const visibleNativeError = nativeError &&
    (props.value === undefined || String(props.value) === nativeError.value)
    ? nativeError.message : ''
  const hasLeading = Boolean(icon || prefix)
  const hasBothLeading = Boolean(icon && prefix)

  return (
    <FieldFrame
      id={id}
      label={label}
      required={required}
      hint={hint}
      error={error || visibleNativeError}
      className={className}
    >
      {({ id: fieldId, describedBy, invalid }) => (
        <div className="relative">
          {hasLeading ? (
            <span
              aria-hidden="true"
              className={theme.cx(
                'form-control-leading pointer-events-none absolute inset-y-none left-none z-10 flex items-center text-text-muted',
                hasBothLeading
                  ? 'gap-xs pl-md pr-xs'
                  : 'w-[calc(var(--size-control)-var(--space-xs))] justify-center',
                '[&>svg]:size-icon [&>svg]:shrink-0',
              )}
            >
              {icon}
              {prefix ? (
                <span className="text-sm leading-none">{prefix}</span>
              ) : null}
            </span>
          ) : null}
          <Tooltip content={title}>
            <input
              {...props}
              ref={attachInput}
              onChange={(event) => {
                const input = event.currentTarget
                if (!input.form?.noValidate) {
                  const message = inputValidationMessage(input)
                  input.setCustomValidity(message)
                  if (nativeError) setNativeError({ value: input.value, message })
                }
                onChange?.(event)
              }}
              onInvalid={(event) => {
                const input = event.currentTarget
                if (!input.form?.noValidate) setNativeError({ value: input.value, message: input.validationMessage })
                onInvalid?.(event)
              }}
              id={fieldId}
              required={required}
              disabled={disabled}
              aria-invalid={invalid}
              aria-describedby={describedBy}
              className={theme.cx(
                theme.input,
                invalid && theme.inputInvalid,
                hasBothLeading
                  ? 'pl-[calc(var(--size-control)+var(--space-xl))]'
                  : hasLeading
                    ? 'pl-control'
                    : 'pl-md',
                trailing ? 'pr-control' : 'pr-md',
                controlClassName,
              )}
            />
          </Tooltip>
          {trailing}
        </div>
      )}
    </FieldFrame>
  )
})
