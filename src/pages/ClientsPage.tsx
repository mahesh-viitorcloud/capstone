import { Link } from 'react-router-dom'
import { useClients, useSession } from '../hooks/useWorkspace'
import { useProjects } from '../hooks/useWorkspace'

export function ClientsPage() {
  const session = useSession()
  const clients = useClients()

  return (
    <div className="clients-page">
      <header className="page-intro">
        <p className="eyebrow">ViitorCloud Technology</p>
        <h1>IT Project</h1>
        <p>Signed in as {session.data?.pmName ?? '…'}. The client requirement, technical answers, scope, estimates, and tickets stay on this project.</p>
      </header>
      <div className="client-cards">
        {(clients.data ?? []).map((client) => (
          <ClientCard key={client.id} clientId={client.id} name={client.name} scale={client.estimationScale} />
        ))}
      </div>
    </div>
  )
}

function ClientCard({ clientId, name, scale }: { clientId: string; name: string; scale: string }) {
  const projects = useProjects(clientId)
  return (
    <section className="client-card">
      <h2>{name}</h2>
      <p className="muted">Estimates in {scale}</p>
      <ul>
        {(projects.data ?? []).map((project) => (
          <li key={project.id}>
            <Link to={`/c/${clientId}/p/${project.id}/docs`}>
              <span className="project-key">{project.key}</span>
              {project.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
