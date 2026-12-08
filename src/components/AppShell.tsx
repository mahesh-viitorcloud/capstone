import { CalendarRange, FileText, Flag, GitCompare, LayoutList, ListChecks, MessagesSquare, PackageCheck, Presentation, Scale, Sparkles } from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { DraftBar } from './DraftBar'
import { ActiveClientProvider, useActiveClient } from '../context/ActiveClientContext'
import { DraftProvider } from '../context/DraftContext'

const GROUPS = [
  {
    label: 'From the client',
    links: [
      { to: 'docs', label: 'Requirement', icon: FileText },
      { to: 'technical', label: 'Technical Q&A', icon: MessagesSquare },
      { to: 'scope', label: 'Scope', icon: ListChecks },
      { to: 'estimate', label: 'Estimation', icon: Sparkles },
      { to: 'diff', label: 'SOW diff', icon: GitCompare },
    ],
  },
  {
    label: 'Delivery',
    links: [
      { to: 'tickets', label: 'Work tickets', icon: LayoutList },
      { to: 'timeline', label: 'Timeline', icon: CalendarRange },
      { to: 'milestones', label: 'Milestones', icon: Flag },
      { to: 'delivery', label: 'Delivery', icon: PackageCheck },
      { to: 'demo', label: 'Demo', icon: Presentation },
      { to: 'quality', label: 'Quality', icon: Scale },
    ],
  },
]

const REQUIREMENT_SECTIONS = new Set(['docs', 'technical', 'scope', 'estimate', 'diff'])

export function AppShell() {
  return (
    <ActiveClientProvider>
      <DraftProvider>
        <ShellFrame />
      </DraftProvider>
    </ActiveClientProvider>
  )
}

function ShellFrame() {
  const { client, project, clients, projects, clientId, projectId, loading } = useActiveClient()
  const navigate = useNavigate()
  const location = useLocation()
  const section = location.pathname.split('/').filter(Boolean)[4] ?? 'docs'

  useEffect(() => {
    document.title = project ? `${project.key} · ViitorCloud Technology` : 'ViitorCloud Technology'
  }, [project])

  function go(nextClientId: string, nextProjectId: string) {
    navigate(`/c/${nextClientId}/p/${nextProjectId}/${section}`)
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">ViitorCloud Technology</div>
        <label>
          <span className="sr-only">Company</span>
          <select value={clientId} onChange={(event) => navigate(`/c/${event.target.value}`)}>
            {clients.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Project</span>
          <select value={projectId} onChange={(event) => go(clientId, event.target.value)}>
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {project ? <span className="project-key">{project.key}</span> : null}
        <nav className="mode-switch" aria-label="Workspace mode">
          <NavLink to="docs" className={() => (REQUIREMENT_SECTIONS.has(section) ? 'mode on' : 'mode')}>
            Requirements
          </NavLink>
          <NavLink to="tickets" className={() => (REQUIREMENT_SECTIONS.has(section) ? 'mode' : 'mode on')}>
            Tickets & delivery
          </NavLink>
        </nav>
      </header>
      <div className="frame">
        <aside className="sidenav">
          {GROUPS.map((group) => (
            <div key={group.label} className="nav-group">
              <p className="nav-label">{group.label}</p>
              {group.links.map((link) => (
                <NavLink key={link.to} to={link.to} className={({ isActive }) => (isActive ? 'nav-link on' : 'nav-link')}>
                  <link.icon size={16} />
                  {link.label}
                </NavLink>
              ))}
            </div>
          ))}
          <p className="nav-note">Approved tickets are pushed through the ticketing MCP server onto the local mock board. Atlassian is not called.</p>
        </aside>
        <main className="workspace" key={projectId}>
          {loading ? (
            <p className="muted">Loading this project…</p>
          ) : client && project ? (
            <>
              <DraftBar />
              <Outlet />
            </>
          ) : (
            <p className="muted">That project is not on this session.</p>
          )}
        </main>
      </div>
    </div>
  )
}
