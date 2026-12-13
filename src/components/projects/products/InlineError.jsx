/** What went wrong, next to the button to try again. A pop-up message would cover that button. */
export function InlineError({ error }) {
  if (!error) return null
  const fields = (Array.isArray(error.fields) ? error.fields : []).map(field => field.message).filter(Boolean)
  return <p className="field-error inline-error" role="alert">
    {[error.message, ...fields].join(' ')}
    {error.requestId && <small> Support reference: {error.requestId}</small>}
  </p>
}
