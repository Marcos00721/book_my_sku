import { useState } from 'react'
import { useMutation } from '../../hooks/useMutation'
import {
  archiveRestoreFormSchema,
  managementFormSchema,
} from '../../schemas/clientTabFormSchemas'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview, ReferenceSelect } from '../workspace/RecordTools'
import { Dialog, SaveFooter } from '../workspace/Elements'
import { managerNote, relationships } from './clientText'
import '../../styles/clients.css'

const copy = {
  management: {
    title: 'Change relationship',
    description: 'Where this client stands with you, and who looks after them.',
    reasonLabel: 'Why the change?',
    reasonHint: 'Optional. Saved in the activity history, e.g. “First order placed”.',
    reasonOptional: true,
    save: 'Save',
  },
  archive: {
    title: 'Archive client',
    description: 'Archive a client you no longer work with. Their projects, quotes and history stay. Nobody can change the client until it is restored, and its default contacts and addresses are cleared.',
    reasonLabel: 'Why archive?',
    reasonHint: 'Saved in the activity history, e.g. “Company closed”.',
    save: 'Archive client',
  },
  restore: {
    title: 'Restore client',
    description: 'The client can be changed and used for new projects again. Default contacts and addresses are not brought back; choose them again on the client page.',
    reasonLabel: 'Why restore?',
    reasonHint: 'Saved in the activity history, e.g. “New order coming”.',
    save: 'Restore client',
  },
}

/** Change the relationship and account manager, or archive or restore the client. */
export function ManagementEditor({
  command,
  path,
  client,
  management,
  close,
  saved,
}) {
  const mutation = useMutation()
  const [version, setVersion] = useState(management.clientVersion)
  const [accountManagerId, setManager] = useState(management.accountManagerId || '')
  const locked = mutation.pending || mutation.uncertain
  const isManagement = command === 'management'
  const text = copy[command]
  const note = isManagement ? managerNote(management.assignmentState) : ''
  const form = useAppForm(
    isManagement ? managementFormSchema : archiveRestoreFormSchema,
    {
      defaultValues: isManagement
        ? {
            relationshipStatus: management.relationshipStatus || 'prospect',
            accountManagerId: management.accountManagerId || '',
            reason: '',
          }
        : { reason: '' },
    },
  )

  async function onSubmit(values) {
    const reason = values.reason.trim()
    const result = await mutation.run(
      isManagement ? 'patch' : 'post',
      `${path}/${command}`,
      {
        expectedVersion: version,
        ...(reason || !isManagement ? { reason } : {}),
        ...(isManagement
          ? {
              relationshipStatus: values.relationshipStatus,
              accountManagerId: accountManagerId || null,
            }
          : {}),
      },
    )
    if (!result) return
    const updated = result.data
    if (updated && typeof updated === 'object' && updated._id) {
      saved(updated)
      return
    }
    if (command === 'archive' || command === 'restore') {
      saved({
        ...client,
        status: command === 'archive' ? 'archived' : 'active',
        __v: (client.__v || 0) + 1,
      })
      return
    }
    saved(null)
  }

  return (
    <Dialog
      className="client-form-dialog"
      title={text.title}
      description={text.description}
      close={close}
      locked={locked}
    >
      <AppFormProvider
        form={form}
        onSubmit={onSubmit}
        animated={false}
        className="client-form"
      >
        <div className="client-form-fields">
          {isManagement ? (
            <div className="form-grid">
              <FormSelectField name="relationshipStatus" label="Relationship" disabled={locked}>
                {Object.entries(relationships).map(([value, { label, help }]) => (
                  <option key={value} value={value}>{`${label} · ${help}`}</option>
                ))}
              </FormSelectField>
              <div>
                <ReferenceSelect
                  path={`${path}/manager-options`}
                  label="Account manager"
                  emptyLabel="Not assigned"
                  value={accountManagerId}
                  selectedLabel={management.accountManager?.label}
                  labelFor={(item) => item.actor?.label || 'Former team member'}
                  disabled={locked}
                  onChange={(value) => {
                    setManager(value)
                    form.setValue('accountManagerId', value, { shouldDirty: true })
                  }}
                />
                {note && accountManagerId === (management.accountManagerId || '') && (
                  <p className="client-fact-warning">{note}</p>
                )}
              </div>
            </div>
          ) : null}
          <FormTextField
            name="reason"
            label={text.reasonLabel}
            hint={text.reasonHint}
            required={!text.reasonOptional}
            maxLength={250}
            disabled={locked}
          />
        </div>
        <ConflictReview
          error={mutation.error}
          path={`${path}/management`}
          values={{
            relationshipStatus: form.getValues('relationshipStatus'),
            accountManagerId,
          }}
          onReview={(current) => setVersion(current.clientVersion)}
        />
        <SaveFooter
          mutation={mutation}
          close={close}
          label={text.save}
          onClear={() => setManager(management.accountManagerId || '')}
        />
      </AppFormProvider>
    </Dialog>
  )
}
