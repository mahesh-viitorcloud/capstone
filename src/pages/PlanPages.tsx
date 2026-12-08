import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useBrief, usePlan } from '../hooks/useWorkspace'

export function ScopePlanPage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const brief = useBrief(projectId, documentId || undefined)
  const data = brief.data

  return (
    <section>
      <header className="page-intro">
        <h1>Scope</h1>
        <p>Scope is taken from the client requirement. Items under out of scope are not estimated or turned into work tickets.</p>
      </header>
      <article className="brief">
        <h2>From the requirement</h2>
        <p>{data?.summary}</p>
        <BriefList title="In scope" items={data?.inScope ?? []} />
        <BriefList title="Out of scope" items={data?.outOfScope ?? []} />
        <BriefList title="Assumptions" items={data?.assumptions ?? []} />
        <BriefList title="Open questions" items={data?.openQuestions ?? []} />
      </article>
    </section>
  )
}

export function TimelinePage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const plan = usePlan(projectId, documentId || undefined)
  const timeline = plan.data?.timeline ?? []

  return (
    <section>
      <header className="page-intro">
        <h1>Estimation timeline</h1>
        <p>
          Work starts 1 Dec 2026. Each point is 6 hours, and the dates skip weekends.
          {plan.data ? ` Total estimate: ${plan.data.totalHours} hours.` : ''}
        </p>
      </header>
      {timeline.length === 0 ? (
        <p className="muted">Generate work tickets to build the timeline.</p>
      ) : (
        <table className="plan-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Work</th>
              <th>Estimate</th>
              <th>Window</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {timeline.map((item) => (
              <tr key={item.issueKey}>
                <td className="key-cell">{item.issueKey}</td>
                <td>{item.title}</td>
                <td>{item.hours} h</td>
                <td>
                  {item.start === item.end ? item.start : `${item.start} – ${item.end}`}
                </td>
                <td className={`plan-status ${item.status}`}>{item.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function MilestonesPage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const plan = usePlan(projectId, documentId || undefined)

  return (
    <section>
      <header className="page-intro">
        <h1>Milestones</h1>
        <p>From the client requirement through technical Q&A, scope, estimation, tickets, delivery, and the demo.</p>
      </header>
      <ol className="milestone-list">
        {(plan.data?.milestones ?? []).map((item) => (
          <li key={item.name} className={`milestone ${item.status}`}>
            <div>
              <strong>{item.name}</strong>
              <p>{item.detail}</p>
            </div>
            <span>
              {item.date}
              <em>{item.status}</em>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function DeliveryPage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const plan = usePlan(projectId, documentId || undefined)

  return (
    <section>
      <header className="page-intro">
        <h1>Delivery</h1>
        <p>What ViitorCloud Technology hands to the client when the estimated tickets are complete.</p>
      </header>
      <ul className="delivery-list">
        {(plan.data?.delivery ?? []).map((item) => (
          <li key={item.name}>
            <strong>{item.name}</strong>
            <span className={`plan-status ${item.status}`}>{item.status}</span>
            <p>{item.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DemoPage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const plan = usePlan(projectId, documentId || undefined)
  const demo = plan.data?.demo

  return (
    <section>
      <header className="page-intro">
        <h1>Demo</h1>
        <p>The client demo after delivery. The walkthrough stays inside the agreed scope.</p>
      </header>
      {demo ? (
        <article className="brief">
          <p>
            <strong>{demo.date}</strong>
          </p>
          <p>{demo.audience}</p>
          <h2>Agenda</h2>
          <ul>
            {demo.agenda.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>{demo.notes}</p>
        </article>
      ) : (
        <p className="muted">Loading the demo plan…</p>
      )}
    </section>
  )
}

function BriefList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <section>
      <h3>{title}</h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  )
}
