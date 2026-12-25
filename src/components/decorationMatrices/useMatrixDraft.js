import { useCallback, useMemo, useState } from 'react'
import { useMutation } from '../../hooks/useMutation'
import { blankContent, contentText, forProject, formProblems, projectProblems, publishProblems, toContent, toForm } from './matrixForm'

/**
 * The state behind the matrix form: what is typed, what is wrong with it, and saving.
 * The pop-up editor and the matrix page both use it, so they behave the same.
 *   forProjects   opened from a project: saving also publishes, and every price is needed
 */
export function useMatrixDraft({ base, matrix, forProjects = false }) {
  const saving = useMutation()
  const publishing = useMutation()
  const [initial] = useState(() => {
    const start = toForm(matrix?.content || blankContent)
    return { saved: matrix ? contentText(start) : null, form: forProjects ? forProject(start) : start }
  })
  // `notice` says what the last big change did and keeps the form from before it, for Undo.
  const [state, setState] = useState({ form: initial.form, notice: null })
  const [target, setTarget] = useState(matrix ? { id: matrix.id, revision: matrix.revision } : null)
  const [savedText, setSavedText] = useState(initial.saved) // what the server holds as the draft
  const [checked, setChecked] = useState(null) // 'save' or 'publish' once the user has tried to save
  const [failed, setFailed] = useState(0) // goes up each time a save is stopped by a problem
  const { form, notice } = state

  const change = useCallback(patch => setState(current => ({ ...current, form: { ...current.form, ...patch } })), [])
  const changeCharge = useCallback((key, update) => setState(current => ({
    ...current,
    form: { ...current.form, charges: current.form.charges.map(charge => (charge.key === key ? update(charge) : charge)) },
  })), [])
  /** A change that is easy to make by mistake: it says what happened and can be undone. */
  const act = useCallback((text, update) => setState(current => ({ form: update(current.form), notice: { text, undo: current.form } })), [])
  const undo = useCallback(() => setState(current => (current.notice ? { form: current.notice.undo, notice: null } : current)), [])

  const check = useCallback((value, publish) => {
    const found = formProblems(value)
    if (found.length || !publish) return found
    return forProjects ? projectProblems(value) : publishProblems(value)
  }, [forProjects])

  const text = useMemo(() => contentText(form), [form])
  const dirty = useMemo(() => text !== contentText(initial.form), [text, initial])
  const found = useMemo(() => (checked ? check(form, checked === 'publish') : []), [check, checked, form])
  // The first problem at a place is the one shown there.
  const problems = useMemo(() => new Map([...found].reverse().map(item => [item.target, item.message])), [found])

  /**
   * Saves the draft, and publishes it when asked. Returns the saved matrix, or null when it did not go through.
   * `confirm` is asked once the form is sound and before anything is sent.
   */
  async function save({ publish = forProjects, confirm } = {}) {
    setChecked(publish ? 'publish' : 'save')
    setState(current => ({ ...current, notice: null }))
    if (check(form, publish).length) {
      setFailed(value => value + 1)
      return null
    }
    if (confirm && !(await confirm())) return null
    let draft = target
    // When only publishing failed, trying again continues there.
    if (!draft || savedText !== text) {
      const content = toContent(form)
      const result = draft
        ? await saving.run('patch', `${base}/${draft.id}`, { expectedRevision: draft.revision, content })
        : await saving.run('post', base, { content })
      if (!result) return null
      draft = result.data
      setSavedText(text)
      setTarget({ id: draft.id, revision: draft.revision })
    }
    if (!publish) return { ...draft, published: false }
    const result = await publishing.run('post', `${base}/${draft.id}/publish`, { expectedRevision: draft.revision })
    if (!result) return null
    setTarget({ id: result.data.id, revision: result.data.revision })
    return { ...result.data, published: true }
  }

  return {
    form, change, changeCharge, act, undo, notice, save, dirty, target, problems,
    problemCount: found.length,
    failed,
    mutation: saving.pending || saving.error ? saving : publishing,
    locked: [saving, publishing].some(item => item.pending || item.uncertain),
    reset() {
      setState({ form: initial.form, notice: null })
      setChecked(null)
    },
    /** After someone else changed the matrix: keep what is typed and save over the newest copy. */
    review(current) {
      setSavedText(null)
      setTarget({ id: target.id, revision: current.revision })
    },
  }
}
