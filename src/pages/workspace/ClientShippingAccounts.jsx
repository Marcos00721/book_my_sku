import { useEffect, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { Plus, Truck } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { mutate, queryPath } from '../../services/workspace'
import { carriers, shippingAccountFormSchema, shippingAccountToFormValues } from '../../schemas/clientTabFormSchemas'
import { AppFormProvider } from '../../components/forms/AppFormProvider'
import { FormCheckbox } from '../../components/forms/FormCheckbox'
import { FormSelectField } from '../../components/forms/FormSelectField'
import { FormTextField } from '../../components/forms/FormTextField'
import { useAppForm } from '../../components/forms/useAppForm'
import { Badge } from '../../components/common/Badge'
import { DefaultBadges, DefaultToggle } from '../../components/common/DefaultToggle'
import { askConfirm } from '../../components/common/confirm'
import { Action, CursorPager, Dialog, Empty, ErrorNotice, ListSkeleton, SaveFooter } from '../../components/workspace/Elements'
import { MutationRetry } from '../../components/workspace/RecordTools'

// Older servers, or workspaces still being upgraded, answer 404 or 503 here.
function unavailable(error) {
  return error && (error.status === 404 || error.code === 'SHIPPING_SCHEMA_REQUIRED')
}

function CarrierFields({ isNew, account, countries }) {
  const carrier = useWatch({ name: 'carrier' })
  return (
    <div className="form-grid">
      <FormSelectField name="carrier" label="Carrier" required>
        {carriers.map(name => <option key={name} value={name}>{name}</option>)}
        <option value="other">Other carrier</option>
      </FormSelectField>
      {carrier === 'other'
        ? <FormTextField name="otherCarrier" label="Carrier name" required maxLength={80} autoComplete="off" />
        : <span className="client-grid-spacer" aria-hidden="true" />}
      <FormTextField name="accountNumber" label="Account number" required={isNew} maxLength={64} autoComplete="off" spellCheck={false}
        placeholder={isNew ? '' : account.maskedAccountNumber}
        hint={isNew ? 'Stored securely. Only the last 4 digits are shown afterwards.' : 'Leave blank to keep the current number.'} />
      <FormTextField name="nickname" label="Account name" maxLength={80} autoComplete="off"
        placeholder="e.g. Acme’s UPS account" hint="Optional." />
      <FormTextField name="billingPostalCode" label="Billing ZIP or postal code" maxLength={20} autoComplete="off"
        hint="Optional. Some carriers ask for it." />
      <FormSelectField name="billingCountry" label="Billing country">
        <option value="">Not set</option>
        {countries.map(country => <option key={country.code} value={country.code}>{country.name}</option>)}
      </FormSelectField>
    </div>
  )
}

function ShippingAccountEditor({ ownersPath, client, owner, account, close, saved }) {
  const isNew = !account.id
  const mutation = useMutation()
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState(null)
  const countries = useResource('/reference/countries')
  const form = useAppForm(shippingAccountFormSchema({ isNew }), {
    defaultValues: shippingAccountToFormValues(account, { makeDefault: isNew && !owner?.defaultAccountId }),
  })
  const locked = mutation.pending || mutation.uncertain || preparing

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus(isNew ? 'accountNumber' : 'nickname'))
    return () => cancelAnimationFrame(frame)
  }, [form, isNew])

  async function onSubmit(values) {
    const carrier = values.carrier === 'other' ? values.otherCarrier : values.carrier
    const fields = {
      carrier,
      nickname: values.nickname || `${carrier} account`,
      billingPostalCode: values.billingPostalCode || null,
      billingCountry: values.billingCountry || null,
      ...(values.accountNumber ? { accountNumber: values.accountNumber } : {}),
    }
    // The first account for a client registers the client as an account owner.
    let current = owner
    if (!current) {
      setPreparing(true)
      setPrepareError(null)
      try {
        current = (await mutate('post', ownersPath, { kind: 'client', entityId: client._id })).owner
      } catch (error) {
        setPrepareError(error)
        return
      } finally {
        setPreparing(false)
      }
    }
    const accountsPath = `${ownersPath}/${current.id}/accounts`
    const result = isNew
      ? await mutation.run('post', accountsPath, { ...fields, expectedOwnerRevision: current.revision, makeDefault: values.makeDefault })
      : await mutation.run('patch', `${accountsPath}/${account.id}`, { ...fields, expectedOwnerRevision: current.revision, expectedRevision: account.revision })
    if (result) saved(isNew ? 'Shipping account added.' : 'Shipping account saved.')
  }

  return (
    <Dialog size="md" className="client-form-dialog" title={isNew ? 'Add shipping account' : 'Edit shipping account'}
      description={isNew ? 'The client’s own carrier account, so shipping is billed to them.' : undefined}
      close={close} locked={locked}>
      <AppFormProvider form={form} onSubmit={onSubmit} animated={false} className="client-form">
        <fieldset className="client-form-fields" disabled={locked}>
          <CarrierFields isNew={isNew} account={account} countries={countries.data?.countries || []} />
          {isNew && <FormCheckbox name="makeDefault">Use this account for this client’s shipments by default</FormCheckbox>}
        </fieldset>
        <ErrorNotice error={prepareError} />
        <SaveFooter mutation={{ ...mutation, pending: mutation.pending || preparing }} close={close} label={isNew ? 'Add account' : 'Save account'} />
      </AppFormProvider>
    </Dialog>
  )
}

/** The client's carrier accounts (UPS, FedEx…), so shipping can be billed to them. */
export function ClientShippingAccounts({ client }) {
  const workspace = useWorkspace()
  const ownersPath = `${workspace.base}/shipping-account-owners`
  const lookup = useResource(queryPath(ownersPath, { kind: 'client', entityId: client._id, limit: 1 }))
  const registered = lookup.data?.items?.[0] || null
  const [pages, setPages] = useState([])
  const accounts = useResource(registered ? queryPath(`${ownersPath}/${registered.id}/accounts`, { limit: 20, before: pages.at(-1) }) : null)
  const [editing, setEditing] = useState(null)
  const [flash, setFlash] = useState('')
  const lifecycle = useMutation()
  const owner = accounts.data?.owner || registered
  const items = accounts.data?.items || []
  const canEdit = workspace.canWrite('clients.edit') && client.status !== 'archived'
  const locked = lifecycle.pending || lifecycle.uncertain
  const loading = lookup.loading || accounts.loading
  const error = lookup.error || accounts.error

  function changed(message = '') {
    setEditing(null)
    setFlash(message)
    lookup.reload()
    accounts.reload()
  }

  async function toggleDefault(account, active) {
    if (await lifecycle.run('put', `${ownersPath}/${owner.id}/default`, {
      expectedOwnerRevision: owner.revision,
      accountId: active ? null : account.id,
    })) changed(active ? 'No default shipping account now.' : `${account.nickname} is now the default.`)
  }

  async function changeStatus(account) {
    const restoring = !account.active
    if (!restoring && !await askConfirm({
      title: 'Archive shipping account?',
      message: `Archive ${account.nickname}? It can’t be chosen for new shipments until it is restored.`,
      confirmLabel: 'Archive',
      tone: 'danger',
    })) return
    if (await lifecycle.run('post', `${ownersPath}/${owner.id}/accounts/${account.id}/${restoring ? 'restore' : 'archive'}`, {
      expectedOwnerRevision: owner.revision,
      expectedRevision: account.revision,
    })) changed(restoring ? 'Shipping account restored.' : 'Shipping account archived.')
  }

  const addButton = canEdit && (
    <Action onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add shipping account</Action>
  )

  return (
    <section className="panel client-tab-section" aria-labelledby="client-shipping-title">
      <header className="client-tab-heading">
        <div>
          <h2 id="client-shipping-title">Shipping accounts</h2>
          <p>The client’s own carrier accounts. Use one when the client pays for shipping.</p>
        </div>
        {items.length > 0 && addButton}
      </header>
      {flash && <p className="notice client-inline-flash" role="status">{flash}</p>}
      <ErrorNotice error={lifecycle.error} />
      <MutationRetry mutation={lifecycle} saved={() => changed()} />
      {unavailable(error) ? (
        <Empty title="Not available yet" icon={<Truck size={24} aria-hidden="true" />}>
          Shipping accounts aren’t switched on for this workspace yet.
        </Empty>
      ) : (
        <>
          <ErrorNotice error={error} retry={() => { lookup.reload(); accounts.reload() }} />
          {loading ? (
            <ListSkeleton label="Loading shipping accounts…" columns={['Account', 'Number', 'Default', 'Actions']} rows={2} />
          ) : !error && (items.length ? (
            <div className="table-scroll directory-table-scroll" role="region" aria-label="Shipping accounts table" tabIndex={0}>
              <table className="data-table directory-table client-contact-table client-shipping-table">
                <caption className="sr-only">Client shipping accounts</caption>
                <thead><tr><th scope="col">Account</th><th scope="col">Number</th><th scope="col">Default</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {items.map(account => {
                    const isDefault = owner?.defaultAccountId === account.id
                    return (
                      <tr key={account.id} className={account.active ? undefined : 'is-archived'}>
                        <td>
                          <div className="client-row-identity">
                            <span className="client-contact-icon" aria-hidden="true"><Truck size={17} /></span>
                            <div>
                              <span className="client-contact-name"><strong>{account.nickname}</strong>{!account.active && <Badge>Archived</Badge>}</span>
                              <small className="muted">{account.carrier}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="client-shipping-number">{account.maskedAccountNumber}</span>
                          {account.billingPostalCode && <small className="muted">Billing ZIP {account.billingPostalCode}</small>}
                        </td>
                        <td>
                          {canEdit && account.active ? (
                            <DefaultToggle label="Default" active={isDefault} disabled={locked}
                              setLabel={`Use ${account.nickname} by default`} clearLabel={`Stop using ${account.nickname} by default`}
                              onClick={() => toggleDefault(account, isDefault)} />
                          ) : isDefault ? <DefaultBadges labels={['Default']} /> : <span className="muted">—</span>}
                        </td>
                        <td>
                          {canEdit && (
                            <div className="actions">
                              {account.active && <Action variant="secondary" size="sm" aria-label={`Edit ${account.nickname}`} disabled={locked} onClick={() => setEditing(account)}>Edit</Action>}
                              <Action variant="secondary" size="sm" aria-label={`${account.active ? 'Archive' : 'Restore'} ${account.nickname}`} disabled={locked}
                                onClick={() => changeStatus(account)}>{account.active ? 'Archive' : 'Restore'}</Action>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No shipping accounts" icon={<Truck size={24} aria-hidden="true" />} action={addButton}>
              If this client ships on their own UPS, FedEx or other carrier account, add it here.
            </Empty>
          ))}
          {accounts.data && (pages.length > 0 || accounts.data.next) && (
            <CursorPager count={items.length} label="account" pages={pages} setPages={setPages} next={accounts.data.next} />
          )}
        </>
      )}
      {editing && canEdit && (
        <ShippingAccountEditor ownersPath={ownersPath} client={client} owner={owner} account={editing}
          close={() => setEditing(null)} saved={changed} />
      )}
    </section>
  )
}
