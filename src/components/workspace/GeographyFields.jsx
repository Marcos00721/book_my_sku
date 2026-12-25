import { useResource } from '../../hooks/useResource'
import { ErrorNotice, Field, Loading } from './Elements'

export function GeographyFields({
  values,
  change,
  errors = {},
  requireState = false,
  // A country list the caller already loads; without it this loads its own.
  countries: sharedCountries = null,
  // 'country' or 'state' draws that one field alone, so a form can place the
  // two apart (for example City, State, Postal code on one line).
  part = null,
}) {
  const ownCountries = useResource(sharedCountries ? null : '/reference/countries')
  const countries = sharedCountries || ownCountries
  const states = useResource(
    values.country && part !== 'country'
      ? `/reference/countries/${encodeURIComponent(values.country)}/states`
      : null,
  )
  const catalog = countries.data?.countries || []
  const country = catalog.find((item) => item.code === values.country)
  const choices = states.data?.states || []
  if (countries.loading)
    return part === 'state' ? null : <Loading variant="field" label="Loading countries…" />
  const countryField = (
    <>
      <ErrorNotice error={countries.error} retry={countries.reload} />
      <Field
        name="country"
        label="Country"
        required
        error={errors.country}
        value={values.country}
        onChange={(event) =>
          change({ country: event.target.value, stateCode: '', region: '' })
        }
      >
        <option value="">Choose a country</option>
        {values.country && !country && (
          <option value={values.country}>
            Saved country: {values.country}
          </option>
        )}
        {catalog.map((item) => (
          <option key={item.code} value={item.code}>
            {item.name}
          </option>
        ))}
      </Field>
    </>
  )
  const stateField = values.country ? (
        <>
          <ErrorNotice error={states.error} retry={states.reload} />
          <Field
            name="stateCode"
            label={country?.stateLabel || 'State / region'}
            required={
              requireState && country?.stateRequirement !== 'not_applicable'
            }
            error={errors.stateCode}
            value={values.stateCode}
            disabled={
              states.loading ||
              Boolean(states.error) ||
              country?.stateRequirement === 'not_applicable'
            }
            onChange={(event) => change({ stateCode: event.target.value })}
          >
            <option value="">
              {states.loading
                ? 'Loading states…'
                : country?.stateRequirement === 'not_applicable'
                  ? 'Not applicable'
                  : 'Choose a state'}
            </option>
            {values.stateCode &&
              !choices.some((item) => item.code === values.stateCode) && (
                <option value={values.stateCode}>
                  Saved state: {values.stateCode}
                </option>
              )}
            {choices.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </Field>
          {!values.stateCode && values.region ? (
            <p className="muted">
              Saved region: {values.region}. Select its state to complete this
              address.
            </p>
          ) : null}
        </>
  ) : null
  // Alone, a part is one block so it sits in one cell of the caller's grid.
  if (part === 'country') return <div>{countryField}</div>
  if (part === 'state') return stateField ? <div>{stateField}</div> : null
  return (
    <>
      {countryField}
      {stateField}
    </>
  )
}
