import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";

type Step = { stepId: string; status: string; detail?: string; screenshot?: string };
type Run = { id: string; guideId: string; release: string; status: string; startedAt: string; steps: Step[] };

export default function RunPage() {
  const { runId } = useParams<{ runId: string }>();
  const [run, setRun] = useState<Run | null>(null);

  useEffect(() => {
    fetch(`/api/runs/${runId}`).then((response) => response.json()).then(setRun).catch(() => setRun(null));
  }, [runId]);

  if (!run) return <div className="guide-card"><p className="hint">Loading run…</p></div>;

  return (
    <div className="guide-card">
      <Link className="back-link" to={`/g/${run.release}/${run.guideId}`}>← Back to guide</Link>
      <h1>Run {run.status}</h1>
      <p className="hint">{new Date(run.startedAt).toLocaleString()}</p>
      <div className="catalog-list">
        {run.steps.map((step) => (
          <div className="catalog-item" key={`${step.stepId}-${step.status}`}>
            <strong>{step.stepId}</strong>
            <span>{step.status}{step.detail ? ` — ${step.detail}` : ""}</span>
            {step.screenshot ? (
              <>
                <img src={step.screenshot} alt={`Screenshot for ${step.stepId}`} style={{ maxWidth: "100%" }} />
                <a href={step.screenshot} download={`${run.id}-${step.stepId}.jpg`}>Download screenshot</a>
              </>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
