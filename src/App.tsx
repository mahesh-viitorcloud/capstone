import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { useProjects } from './hooks/useWorkspace'
import { BacklogPage } from './pages/BacklogPage'
import { ClientsPage } from './pages/ClientsPage'
import { DocsPage } from './pages/DocsPage'
import { GeneratorPage } from './pages/GeneratorPage'
import { DeliveryPage, DemoPage, MilestonesPage, ScopePlanPage, TimelinePage } from './pages/PlanPages'
import { QualityPage } from './pages/QualityPage'
import { ScopeDiffPage } from './pages/ScopeDiffPage'
import { ScopePage } from './pages/ScopePage'

const home = '/c/viitorcloud/p/it-project/docs'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to={home} replace />} />
      <Route path="/clients" element={<ClientsPage />} />
      <Route path="/c/:clientId" element={<ClientHome />} />
      <Route path="/c/:clientId/p/:projectId" element={<AppShell />}>
        <Route index element={<Navigate to="docs" replace />} />
        <Route path="docs" element={<DocsPage />} />
        <Route path="technical" element={<ScopePage />} />
        <Route path="scope" element={<ScopePlanPage />} />
        <Route path="estimate" element={<GeneratorPage />} />
        <Route path="tickets" element={<BacklogPage />} />
        <Route path="timeline" element={<TimelinePage />} />
        <Route path="milestones" element={<MilestonesPage />} />
        <Route path="delivery" element={<DeliveryPage />} />
        <Route path="demo" element={<DemoPage />} />
        <Route path="diff" element={<ScopeDiffPage />} />
        <Route path="quality" element={<QualityPage />} />
      </Route>
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  )
}

function ClientHome() {
  const { clientId = '' } = useParams()
  const projects = useProjects(clientId)
  const first = projects.data?.[0]
  if (projects.isLoading) return <p className="muted clients-page">Opening the project…</p>
  if (!first) return <Navigate to="/clients" replace />
  return <Navigate to={`/c/${clientId}/p/${first.id}/docs`} replace />
}
