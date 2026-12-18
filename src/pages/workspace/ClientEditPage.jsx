import { Navigate, useLocation, useParams } from 'react-router-dom'

/** Old links to /app/clients/:id/edit open the Edit window on the client page instead. */
export function ClientEditPage() {
  const { clientId } = useParams()
  const location = useLocation()
  return <Navigate replace to={`/app/clients/${encodeURIComponent(clientId)}?edit=1`} state={location.state} />
}
