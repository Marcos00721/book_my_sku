import { Suspense, useRef, useState } from 'react'
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import {
  ArrowUpRight,
  Building2,
  Boxes,
  ChartColumn,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  ListTree,
  Paintbrush,
  Plug,
  Shield,
  UserRoundSearch,
  Users,
  Truck,
} from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { getAuthClient } from '../../services/auth'
import { GlassSidebar } from '../common/GlassSidebar'
import { AppTopbar } from '../common/AppTopbar'
import { GlobalSearch } from '../search/GlobalSearch'
import { QuickCreate } from './QuickCreate'
import { SettingsMenu } from './SettingsMenu'
import { Action, ErrorNotice, ListSkeleton, Loading, PermissionDenied } from './Elements'

export function WorkspaceLayout() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const drawer = useRef(null)
  const menuButton = useRef(null)
  const content = useRef(null)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState(null)
  const isListRoute = /^\/app\/(leads|projects|clients|suppliers|products|master-data|decoration-matrices|team|roles)\/?$/.test(location.pathname)
  const loadingVariant = location.pathname.endsWith('/edit')
    ? 'form'
    : /^\/app\/(leads|projects|clients|suppliers|products|decoration-matrices)\/.+/.test(location.pathname)
      ? 'detail'
      : 'page'
  const links = [
    { to: '/app', label: 'Overview', Icon: LayoutDashboard, end: true },
    { to: '/app/leads', label: 'Leads', Icon: UserRoundSearch },
    // Stripe Checkout returns to /app/invoice-payments for a project invoice.
    { to: '/app/projects', label: 'Projects', Icon: FolderKanban, alsoActive: ['/app/invoice-payments'] },
    { to: '/app/clients', label: 'Clients', Icon: Building2 },
    { to: '/app/suppliers', label: 'Suppliers', Icon: Truck },
    { to: '/app/products', label: 'Products', Icon: Boxes },
    { to: '/app/decoration-matrices', label: 'Decoration matrices', Icon: Paintbrush },
    { to: '/app/reports', label: 'Reports', Icon: ChartColumn },
    { to: '/app/master-data', label: 'Reference lists', description: 'Dropdown values used across records', Icon: ListTree },
    { to: '/app/team', label: 'Team', description: 'Invite and manage teammates', Icon: Users },
    { to: '/app/roles', label: 'Roles & permissions', description: 'Control who can see and do what', Icon: Shield },
    { to: '/app/billing', label: 'Billing', description: 'Plan, invoices and payment details', Icon: CreditCard },
    { to: '/app/integrations', label: 'Integrations', description: workspace.owner ? 'Connect SAGE, Stripe, Outlook and other services' : 'Connect Outlook or SMTP email', Icon: Plug },
  ].filter((link) => workspace.canVisit(link.to))
  const activeLinks = links.map((link) => ({
    ...link,
    active: link.end
      ? location.pathname === link.to
      : [link.to, ...(link.alsoActive || [])].some((to) => location.pathname === to || location.pathname.startsWith(to + '/')),
  }))
  const groups = [
    { label: 'Overview', paths: ['/app'] },
    { label: 'Relationships', paths: ['/app/leads', '/app/projects', '/app/clients', '/app/suppliers'] },
    { label: 'Catalog', paths: ['/app/products', '/app/decoration-matrices'] },
    { label: 'Insights', paths: ['/app/reports'] },
  ].map(({ label, paths }) => ({ label, items: activeLinks.filter((link) => paths.includes(link.to)) }))
  // Administration pages live in the topbar Settings menu instead of the sidebar.
  const settingsSections = [
    { label: 'Workspace', paths: ['/app/master-data', '/app/team', '/app/roles'] },
    { label: 'Account', paths: ['/app/billing', '/app/integrations'] },
  ].map(({ label, paths }) => ({ label, items: activeLinks.filter((link) => paths.includes(link.to)) }))
  async function signOut() {
    setSigningOut(true)
    setError(null)
    try {
      const { error } = await getAuthClient().auth.signOut()
      if (error) throw error
      navigate('/login', { replace: true })
    } catch (failure) {
      setError(failure)
    } finally {
      setSigningOut(false)
    }
  }
  return (
    <div className="workspace-shell has-glass-sidebar">
      <a className="skip-link" href="#workspace-main">
        Skip to content
      </a>
      <GlassSidebar
        groups={groups}
        pageSearch={false}
        brandTo="/app"
        email={workspace.session.user.email || ''}
        role={workspace.owner ? 'Owner' : workspace.permissions?.role?.name || 'Team member'}
        signOut={signOut}
        signingOut={signingOut}
        drawerRef={drawer}
        menuButtonRef={menuButton}
        mainRef={content}
      >
        {workspace.nextOrganization && (
          <Action variant="text-button" disabled={workspace.loadingOrganizations} onClick={workspace.loadOrganizations}>
            Load more workspaces
          </Action>
        )}
        <ErrorNotice error={workspace.organizationError} />
      </GlassSidebar>
      <div className="workspace-body">
        <AppTopbar
          scope={workspace.organization.name}
          pageLabel={activeLinks.find((link) => link.active)?.label || 'Workspace'}
          Icon={activeLinks.find((link) => link.active)?.Icon || LayoutDashboard}
          menuButtonRef={menuButton}
          onOpenNavigation={() => drawer.current.showModal()}
          actions={<>
            {workspace.organizations.length > 1 && <select
              aria-label="Switch workspace"
              value={workspace.organization.id}
              onChange={(event) => { void workspace.selectOrganization(event.target.value) }}
            >
              {workspace.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
            </select>}
            <GlobalSearch pages={activeLinks} mainRef={content} />
            <QuickCreate key={`${workspace.base}:${location.key}`} />
            <SettingsMenu key={location.key} sections={settingsSections} scope={workspace.organization.name} />
          </>}
        />
        <main id="workspace-main" ref={content} tabIndex={-1} className="workspace-main">
          <ErrorNotice error={error} />
          {!workspace.writesAllowed && (
            <div className="notice billing-notice">
              <CreditCard size={19} aria-hidden="true" />
              <p>
                Workspace changes are paused.{' '}
                {workspace.owner
                  ? 'Review billing to restore access.'
                  : 'Contact your workspace owner for help.'}
              </p>
              {workspace.owner && (
                <Link to="/app/billing">
                  Review billing <ArrowUpRight size={15} />
                </Link>
              )}
            </div>
          )}
          <Suspense
            fallback={
              isListRoute
                ? <ListSkeleton label="Loading list…" />
                : <Loading variant={loadingVariant} />
            }
          >
            {workspace.canVisit(location.pathname) ? <Outlet /> : <PermissionDenied />}
          </Suspense>
        </main>
        <footer className="workspace-footer">
          <span>BookMySku</span>
        </footer>
      </div>
    </div>
  )
}
