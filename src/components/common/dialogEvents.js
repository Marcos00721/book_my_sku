/** Native backdrop events target the dialog, just like clicks on its padding. */
export function isDialogBackdropEvent(event) {
  if (event.target !== event.currentTarget) return false
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right
    || event.clientY < top || event.clientY > bottom
}
