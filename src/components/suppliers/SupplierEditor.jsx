import { useEffect, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { useMutation } from '../../hooks/useMutation'
import { useSuppliers } from '../../hooks/useSuppliers'
import {
  buildSupplierPayload,
  supplierFormSchema,
  supplierToFormValues,
} from '../../schemas/supplierFormSchema'
import { AppFormProvider } from '../forms/AppFormProvider'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview } from '../workspace/RecordTools'
import { Dialog, SaveFooter } from '../workspace/Elements'
import { SupplierFormFields } from './SupplierFormFields'
import '../../styles/suppliers.css'

const FIELD_NAMES = [
  'name',
  'capabilities',
  'website',
  'email',
  'phone',
  'accountNumber',
  'notesHtml',
]
// Server errors on saved fields that the form shows under another name.
const ERROR_FIELDS = {
  ...Object.fromEntries(FIELD_NAMES.map(name => [name, name])),
  tagIds: 'tagIds',
  'paymentTerms.label': 'paymentTermsLabel',
  'paymentTerms.days': 'paymentTermsDays',
  paymentTerms: 'paymentTermsChoice',
  orderTerms: 'orderTerms',
  supportsProofHold: 'supportsProofHold',
  fobPoint: 'fobPoint',
  preferredCarrierService: 'preferredCarrierService',
  portalUrl: 'portalUrl',
  portalUsername: 'portalUsername',
}

function SupplierConflictReview({ error, path, onReview }) {
  const [name, capabilities, website, email, phone, accountNumber, notesHtml] = useWatch({
    name: FIELD_NAMES,
  })
  return (
    <ConflictReview
      error={error}
      path={path}
      values={{
        name: name || '',
        capabilities: capabilities || [],
        website: website || '',
        email: email || '',
        phone: phone || '',
        accountNumber: accountNumber || '',
        notesHtml: notesHtml || '',
      }}
      onReview={onReview}
    />
  )
}

/**
 * Add a supplier, or edit one (`supplier`). The saved supplier also goes into the supplier list,
 * so a supplier added from a product form shows up there straight away.
 * `initialName` fills in the name, for example with what the person searched for.
 */
export function SupplierEditor({
  path,
  supplier,
  close,
  saved,
  requiredCapability,
  initialName = '',
}) {
  const mutation = useMutation()
  const { saveSupplier } = useSuppliers({ autoFetch: false })
  const [revision, setRevision] = useState(supplier?.revision)
  const locked = mutation.pending || mutation.uncertain

  const form = useAppForm(supplierFormSchema, {
    defaultValues: supplierToFormValues(supplier, { name: initialName }),
  })

  useEffect(() => {
    if (mutation.error?.code === 'SUPPLIER_TAG_NOT_SELECTABLE') {
      form.setError('tagIds', { type: 'server', message: 'A tag you added was just archived or removed. Choose the tags again.' })
    }
    const fields = mutation.error?.fields
    if (!Array.isArray(fields)) return
    for (const field of fields) {
      const name = ERROR_FIELDS[field?.field]
      if (
        name &&
        typeof field.message === 'string' &&
        field.message.trim()
      ) {
        form.setError(name, {
          type: 'server',
          message: field.message.trim(),
        })
      }
    }
  }, [form, mutation.error])

  function finish(data) {
    if (data?._id) saveSupplier(supplier ? { ...supplier, ...data } : data)
    saved(data)
  }

  async function onSubmit(values) {
    if (mutation.uncertain) {
      const result = await mutation.run()
      if (result) finish(result.data)
      return
    }
    const payload = buildSupplierPayload(values, {
      supplier,
      dirtyFields: form.formState.dirtyFields,
    })

    // Nothing changed: there is nothing to save.
    if (supplier && !Object.keys(payload).length) {
      close()
      return
    }

    const result = await mutation.run(supplier ? 'patch' : 'post', path, {
      ...payload,
      ...(supplier ? { expectedRevision: revision } : {}),
    })
    if (result) finish(result.data)
  }

  return (
    <Dialog
      size="lg"
      className="supplier-form-dialog"
      title={supplier ? 'Edit supplier' : 'Add supplier'}
      close={close}
      locked={locked}
    >
      <AppFormProvider
        form={form}
        onSubmit={onSubmit}
        animated={false}
        className="supplier-form"
      >
        <SupplierFormFields
          disabled={locked}
          autoFocusName
          excludeId={supplier?._id}
          requiredCapability={requiredCapability}
          supplier={supplier}
        />

        <SupplierConflictReview
          error={mutation.error}
          path={supplier ? path : null}
          onReview={(current) => setRevision(current.revision)}
        />
        <SaveFooter
          mutation={mutation}
          close={close}
          label={supplier ? 'Save' : 'Add supplier'}
        />
      </AppFormProvider>
    </Dialog>
  )
}
