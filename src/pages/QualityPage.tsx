import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useQuality } from '../hooks/useWorkspace'

export function QualityPage() {
  const { client, projectId } = useActiveClient()
  const { documentId, document } = useDraft()
  const quality = useQuality(projectId, documentId || undefined)
  const report = quality.data

  return (
    <section className="stack">
      <header>
        <p className="eyebrow">{client?.name} · {document?.name ?? 'Scope and AI quality'}</p>
        <h1>Story quality, estimate variance, and scope accuracy</h1>
      </header>
      {quality.isLoading ? <p className="muted">Scoring the current stories and answers…</p> : null}
      {quality.isError ? <p className="form-error">{(quality.error as Error).message}</p> : null}
      {report ? (
        <>
          <div className="kpi-row">
            <article className="kpi">
              <p>Story quality vs PM stories</p>
              <strong>{report.avgStoryQualityScore}%</strong>
              <span>{report.totalEvaluatedStories} stories compared with a PM reference</span>
            </article>
            <article className="kpi">
              <p>Estimate variance</p>
              <strong>
                {report.avgEstimateDeltaPoints > 0 ? `+${report.avgEstimateDeltaPoints}` : report.avgEstimateDeltaPoints} pts
              </strong>
              <span>{report.maeStoryPoints} mean absolute error. Positive means the draft estimate was higher than the PM’s.</span>
            </article>
            <article className="kpi">
              <p>In-scope answer accuracy</p>
              <strong>{report.inScopeAccuracyPct}%</strong>
              <span>{report.totalEvaluatedQuestions} labeled questions, checked against this client’s documents</span>
            </article>
          </div>
          <div className="split">
            <div>
              <h2>Estimate variance</h2>
              <table className="plan-table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Story</th>
                    <th>AI</th>
                    <th>PM</th>
                    <th>Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {report.estimates.map((row) => (
                    <tr key={row.storyKey}>
                      <td className="key">{row.storyKey}</td>
                      <td>{row.title}</td>
                      <td>{row.aiPoints}</td>
                      <td>{row.pmPoints}</td>
                      <td>{row.deltaPoints > 0 ? `+${row.deltaPoints}` : row.deltaPoints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="quality-notes">
                {report.stories.map((story) => (
                  <li key={story.storyKey}>
                    <strong>{story.storyKey}</strong> {story.rubricScore}% · {story.notes}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2>Scope answers</h2>
              <ul className="diff-list">
                {report.answers.map((answer) => (
                  <li key={answer.question} className="diff-card">
                    <div className="diff-head">
                      <strong>{answer.question}</strong>
                      <span className={`scope-badge ${answer.isAccurate ? 'in_scope' : 'out_of_scope'}`}>
                        {answer.isAccurate ? 'Match' : 'Mismatch'}
                      </span>
                    </div>
                    <p>
                      Expected {answer.expectedLabel}. Got {answer.predictedLabel}. {answer.citationCount} citation(s).
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      ) : null}
    </section>
  )
}
