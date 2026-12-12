// Open a project and move to one of its guided steps using the step bar.
export async function openProjectStep(page, reference, label) {
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('navigation', { name: 'Project progress' }).getByRole('button', { name: new RegExp(`^Step \\d: ${label} \\(`) }).click()
}
