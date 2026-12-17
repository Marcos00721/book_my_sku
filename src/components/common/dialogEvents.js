import { askConfirm } from './confirm'

/** Native backdrop events target the dialog, just like clicks on its padding. */
export function isDialogBackdropEvent(event) {
  if (event.target !== event.currentTarget) return false
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right
    || event.clientY < top || event.clientY > bottom
}

/**
 * For a Cancel button inside a Dialog: close at once when nothing was typed,
 * otherwise ask first, the same as Escape and the close button do.
 */
export async function askBeforeClose(event, close) {
  const dirty = event.currentTarget.closest('dialog')?.dataset.dirty === 'true'
  if (
    !dirty ||
    (await askConfirm({
      title: 'Discard changes?',
      message: 'Discard unsaved changes? Choose Cancel to keep editing.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      tone: 'danger',
    }))
  ) {
    close()
  }
}
