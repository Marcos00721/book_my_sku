import { useFormContext, useWatch } from 'react-hook-form'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { supplierTagOptionsPath, supplierTags } from '../../services/suppliers'
import { Badge } from '../common/Badge'
import { SelectField } from '../common/SelectField'
import { TextLink } from '../common/TextLink'

/** The supplier's tags as small labels. Archived tags stay, marked as such. */
export function SupplierTagList({ supplier, empty = null }) {
  const tags = supplierTags(supplier)
  if (!tags.length) return empty
  return (
    <span className="supplier-tags">
      {tags.map(tag => (
        <Badge key={tag.id} tone={tag.unavailable ? 'warning' : 'default'}
          title={tag.unavailable ? 'This tag is no longer available.' : tag.archived ? 'This tag is archived. It stays until you remove it.' : undefined}>
          {tag.label}{tag.archived ? ' (archived)' : ''}
        </Badge>
      ))}
    </span>
  )
}

/**
 * Choose tags in the supplier form. Only active tags can be added; a tag already on the supplier
 * stays listed (even when archived) so it is never dropped without the person removing it.
 */
export function SupplierTagField({ supplier, disabled = false }) {
  const workspace = useWorkspace()
  const { setValue, formState: { errors } } = useFormContext()
  const tagIds = useWatch({ name: 'tagIds' }) || []
  const options = useResource(supplierTagOptionsPath(workspace.base))
  const active = options.data?.items || []
  const current = supplierTags(supplier)
  const choices = [
    ...active.map(tag => ({ value: tag.id, label: tag.label })),
    ...current.filter(tag => !active.some(item => item.id === tag.id))
      .map(tag => ({ value: tag.id, label: `${tag.label}${tag.archived ? ' (archived)' : ''}` })),
    ...tagIds.filter(id => !active.some(tag => tag.id === id) && !current.some(tag => tag.id === id))
      .map(id => ({ value: id, label: 'Other tag' })),
  ]
  const canManage = workspace.owner || workspace.can('master_data.edit')

  if (options.loading && !options.data) return null
  if (!choices.length) {
    return (
      <p className="supplier-form-hint muted">
        Tags group suppliers, like “Apparel” or “Local”.{' '}
        {canManage
          ? <>Add tags in <TextLink to="/app/master-data?category=supplier_tag" target="_blank" rel="noreferrer noopener">Reference lists</TextLink> first.</>
          : 'Ask your workspace owner to add some in Reference lists.'}
      </p>
    )
  }
  return (
    <SelectField
      name="tagIds"
      label="Tags"
      multiple
      value={tagIds}
      options={choices}
      placeholder="Choose tags"
      searchPlaceholder="Search tags"
      hint="Group suppliers, like “Apparel” or “Local”. You can filter the list by tag."
      error={errors.tagIds?.message || (options.error ? 'Tags couldn’t be loaded. You can still save.' : undefined)}
      disabled={disabled}
      onChange={(event) => setValue('tagIds', [...event.target.value].sort(), { shouldDirty: true, shouldTouch: true, shouldValidate: true })}
    />
  )
}
