import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Plus, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { customProductPaths } from '../../../services/customProductApi'
import { priceTableValues } from '../../../utils/priceTable'
import { readAllVariants as readAllPages } from '../../customProducts/variantHelpers'
import { PhotoPicker } from '../../customProducts/PhotoPicker'
import { SupplierEditor } from '../../suppliers/SupplierEditor'
import { SageThumbnail } from '../../sage/SageShared'
import { askBeforeClose } from '../../common/dialogEvents'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { InlineError } from './InlineError'
import { saveNewProduct } from './newProduct'
import { checkProduct, emptyPrice, emptyProduct, productFromSage, splitValues } from './newProductForm'
// Imported here, not by the project page: the Products page and Quick create open this form too.
import '../../../styles/new-product.css'

/**
 * Create a product without leaving the project. Everything it needs is on one form,
 * and one button saves it all.
 *   name         what the user searched for, as a first name
 *   sage         a SAGE preview to fill the form from, or null
 *   withPhoto    offer an optional photo (the Products page does)
 *   description  and submitLabel replace the project wording
 *   saved({ id, name })
 */
export function NewProductDialog({ name = '', sage = null, withPhoto = false, description, submitLabel = 'Add to project', close, saved }) {
  const workspace = useWorkspace()
  const { base } = workspace
  const [fromSage] = useState(() => sage && productFromSage(sage.candidate))
  const [values, setValues] = useState(() => fromSage ? { ...fromSage.values, supplierId: rememberedSupplier(base, sage) } : emptyProduct(name))
  const [errors, setErrors] = useState({})
  const [progress, setProgress] = useState('')
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(false) // the product itself is saved; a later step failed
  const [newSupplier, setNewSupplier] = useState(null)
  const [addingSupplier, setAddingSupplier] = useState(false)
  const work = useRef({})
  const form = useRef(null)
  const suppliers = useResource(customProductPaths.supplierOptions(base), { load: readAllPages })
  const supplierList = suppliers.data?.items || []
  const supplierId = item => item.id || item._id
  const busy = Boolean(progress)
  const combinations = Math.max(1, splitValues(values.colors).length) * Math.max(1, splitValues(values.sizes).length)

  // After a failed check, go to the first field that needs attention.
  const [checks, setChecks] = useState(0)
  useEffect(() => {
    if (checks) form.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [checks])

  function change(field, value, errorKey = field) {
    setValues(current => ({ ...current, [field]: value }))
    setErrors(current => current[errorKey] ? { ...current, [errorKey]: undefined } : current)
  }

  function changePrice(index, field, value) {
    change('prices', values.prices.map((row, position) => position === index ? { ...row, [field]: value } : row), `${field}-${index}`)
  }

  function removePrice(row) {
    change('prices', values.prices.filter(item => item !== row))
    setErrors({})
  }

  async function submit(event) {
    event.preventDefault()
    const found = checkProduct(values)
    setErrors(found)
    if (Object.keys(found).length) return setChecks(value => value + 1)
    setError(null)
    setProgress('Saving…')
    try {
      const product = await saveNewProduct({ base, values, sage, work: work.current, onProgress: setProgress })
      if (sage) rememberSupplier(base, sage, values.supplierId)
      saved(product)
    } catch (failure) {
      setCreated(Boolean(work.current.productId))
      setError(failure)
      setProgress('')
    }
    return undefined
  }

  const money = { inputMode: 'decimal', autoComplete: 'off', placeholder: '0.00', maxLength: 16, prefix: '$', disabled: busy }
  return <Dialog title={sage ? 'Add this product' : 'New product'} size="lg" className="new-product-dialog" close={close} locked={busy}
    description={description || (sage ? 'We filled this in from SAGE. Check it, then add it to the project.' : 'It is saved in your product list too, so you can use it again.')}>
    <form ref={form} className="new-product" onSubmit={submit} noValidate aria-busy={busy}>
      <div className="new-product-body">
        <fieldset className="new-product-section">
          <legend>Product details</legend>
          <div className="new-product-grid">
            {sage && <div className="new-product-photo"><SageThumbnail src={sage.candidate.thumbnailUrl || sage.thumbnailUrl} size="lg" /></div>}
            {withPhoto && !sage && <div className="new-product-photo">
              {/* Still open after a failed save, so the photo can be taken away to finish without it. */}
              <PhotoPicker file={values.photo || null} disabled={busy} onChange={file => change('photo', file)} />
            </div>}
            <Field label="Name" required maxLength={160} autoFocus={!sage} value={values.name} error={errors.name} disabled={busy || created || Boolean(sage)} placeholder="e.g. Classic polo"
              hint={sage ? 'From SAGE.' : undefined} onChange={event => change('name', event.target.value)} />
            <div className="new-product-supplier">
              <Field label="Who do you buy it from?" required value={values.supplierId} error={errors.supplierId} disabled={busy || created || suppliers.loading}
                hint={sage ? 'We remember this for other products from the same SAGE supplier.' : undefined}
                onChange={event => change('supplierId', event.target.value)}>
                <option value="">{suppliers.loading ? 'Loading suppliers…' : 'Choose a supplier'}</option>
                {newSupplier && !supplierList.some(item => supplierId(item) === newSupplier._id) && <option value={newSupplier._id}>{newSupplier.name}</option>}
                {supplierList.map(item => <option key={supplierId(item)} value={supplierId(item)}>{item.name}</option>)}
              </Field>
              {workspace.canWrite('suppliers.add') && !created && <Action variant="text-button" className="new-product-add-supplier" disabled={busy} onClick={() => setAddingSupplier(true)}>
                <Plus size={14} aria-hidden="true" />New supplier
              </Action>}
            </div>
            <Field label="Supplier’s item number" hint={sage ? 'From SAGE.' : 'Optional'} maxLength={120} value={values.itemCode} disabled={busy || created || Boolean(sage)} placeholder="e.g. G5000"
              onChange={event => change('itemCode', event.target.value)} />
          </div>
          <ErrorNotice error={suppliers.error} retry={suppliers.reload} />
        </fieldset>

        <fieldset className="new-product-section" disabled={busy || created}>
          <legend>Colors and sizes</legend>
          <div className="new-product-grid">
            <Field label="Colors" maxLength={2000} value={values.colors} error={errors.colors} placeholder="e.g. Red, Navy, White" hint="Put a comma between each one. Leave empty if there is only one."
              onChange={event => change('colors', event.target.value)} />
            <Field label="Sizes" maxLength={1000} value={values.sizes} error={errors.sizes} placeholder="e.g. S, M, L, XL" hint="Leave empty if there is only one."
              onChange={event => change('sizes', event.target.value)} />
          </div>
          {combinations > 1 && <p className="muted new-product-note">You can order {combinations} different ones.</p>}
        </fieldset>

        <fieldset className="new-product-section" disabled={busy}>
          <legend>Price for one piece</legend>
          {sage && <p className="product-message">{fromSage.pricesMissing
            ? 'SAGE has no price for one piece. Type what you pay and what you charge.'
            : 'These prices come from SAGE. Change what you charge if you like.'}</p>}
          <ol className="new-product-prices">
            {values.prices.map((row, index) => {
              const profit = priceTableValues(row)
              return <li key={row.key}>
                <Field label="From qty" inputMode="numeric" autoComplete="off" maxLength={7} value={row.from} error={errors[`from-${index}`]}
                  onChange={event => changePrice(index, 'from', event.target.value.replace(/\D/g, ''))} />
                <Field label="You pay" {...money} value={row.cost} error={errors[`cost-${index}`]} onChange={event => changePrice(index, 'cost', event.target.value.trim())} />
                <Field label="You charge" {...money} value={row.value} error={errors[`value-${index}`]} onChange={event => changePrice(index, 'value', event.target.value.trim())} />
                <span className={profit.marginAmount.startsWith('-') ? 'new-product-profit is-loss' : 'new-product-profit'}>
                  {profit.marginAmount && (profit.marginAmount.startsWith('-')
                    ? `You lose ${formatMoney(profit.marginAmount.slice(1))} a piece` : `You earn ${formatMoney(profit.marginAmount)} a piece`)}
                </span>
                {values.prices.length > 1 && <Action variant="icon-button" aria-label={`Remove price ${index + 1}`} title="Remove"
                  onClick={() => removePrice(row)}><Trash2 size={16} aria-hidden="true" /></Action>}
              </li>
            })}
          </ol>
          <Action variant="text-button" className="new-product-add-price"
            onClick={() => change('prices', [...values.prices, emptyPrice('')])}><Plus size={15} aria-hidden="true" />Add a price for bigger orders</Action>
        </fieldset>
      </div>

      {/* Outside the scrolling fields, so it stays next to "Try again" however far down the user is. */}
      {error && <div className="new-product-error">
        <InlineError error={error} />
        {created && <p className="muted">“{values.name}” is already in your product list as a draft. Press “Try again” to finish it.</p>}
      </div>}
      <div className="dialog-footer">
        <Action variant="secondary" disabled={busy} onClick={event => created ? close() : askBeforeClose(event, close)}>{created ? 'Finish later' : 'Cancel'}</Action>
        <Action type="submit" disabled={busy}>
          {busy && <LoaderCircle aria-hidden="true" className="size-icon motion-safe:animate-spin" />}
          <span aria-live="polite">{progress || (created ? 'Try again' : submitLabel)}</span>
        </Action>
      </div>
    </form>

    {addingSupplier && <SupplierEditor requiredCapability="supplier" path={`${base}/suppliers`} close={() => setAddingSupplier(false)}
      saved={supplier => {
        setNewSupplier(supplier)
        change('supplierId', supplier._id)
        setAddingSupplier(false)
      }} />}
  </Dialog>
}

// SAGE knows its own supplier numbers, not our suppliers. The choice is kept in this
// browser (ids only), so the user answers it once per SAGE supplier.
const memoryKey = base => `sage-suppliers:${base}`

function readMemory(base) {
  try {
    return JSON.parse(localStorage.getItem(memoryKey(base))) || {}
  } catch {
    return {}
  }
}

function rememberedSupplier(base, sage) {
  return readMemory(base)[sage.candidate.providerSupplierId] || ''
}

function rememberSupplier(base, sage, supplierId) {
  try {
    localStorage.setItem(memoryKey(base), JSON.stringify({ ...readMemory(base), [sage.candidate.providerSupplierId]: supplierId }))
  } catch {
    // Private browsing can block storage; the user then simply chooses again.
  }
}
