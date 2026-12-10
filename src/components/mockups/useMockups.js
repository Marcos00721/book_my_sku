import { useCallback, useEffect, useState } from 'react'
import { deleteMockup, listMockups, saveMockup } from '../../services/mockupStore'

function withPreviewUrls(items) {
  return items.map((item) => ({
    ...item,
    previewUrl: item.preview ? URL.createObjectURL(item.preview) : '',
  }))
}

/** Saved mockups for one product or project, newest first. */
export function useMockups(scope) {
  const [version, setVersion] = useState(0)
  const [state, setState] = useState({ scope: null, items: [], error: null })

  useEffect(() => {
    if (!scope) return
    let live = true
    listMockups(scope)
      .then((items) => live && setState({ scope, items: withPreviewUrls(items), error: null }))
      .catch((error) => live && setState({ scope, items: [], error }))
    return () => {
      live = false
    }
  }, [scope, version])

  // Release the preview URLs of a list once it is replaced or the view closes.
  useEffect(() => () => {
    state.items.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl))
  }, [state.items])

  const reload = useCallback(() => setVersion((value) => value + 1), [])
  const save = useCallback(async (record) => {
    await saveMockup(record)
    reload()
    return record
  }, [reload])
  const remove = useCallback(async (id) => {
    await deleteMockup(id)
    reload()
  }, [reload])

  const current = state.scope === scope
  return {
    items: current ? state.items : [],
    error: current ? state.error : null,
    loading: Boolean(scope) && !current,
    save,
    remove,
    reload,
  }
}
