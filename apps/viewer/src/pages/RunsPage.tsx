import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { apiFetch } from "../cloud";

type Run = {
  id: string;
  guideId: string;
  release: string;
  status: string;
  startedAt: string;
  completedAt?: string;
};

export default function RunsPage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const [runs, setRuns] = useState<Run[]>([]);

  useEffect(() => {
    void loadRuns();
  }, [release, guideId]);

  async function loadRuns() {
    try {
      const response = await apiFetch(`/api/guides/${release}/${guideId}/runs`);
      setRuns(await response.json());
    } catch {
      setRuns([]);
    }
  }

  async function deleteRun(runId: string) {
    if (!window.confirm("Delete this test run and its screenshots?")) return;
    await apiFetch(`/api/runs/${runId}`, { method: "DELETE" });
    await loadRuns();
  }

  return (
    <div className="guide-card">
      <Link className="back-link" to={`/g/${release}/${guideId}`}>← Back to guide</Link>
      <h1>Guide runs</h1>
      <p className="hint">{guideId}</p>
      {runs.length === 0 ? <p className="hint">No runs recorded yet.</p> : (
        <div className="catalog-list">
          {runs.map((run) => (
            <div className="catalog-item" key={run.id}>
              <Link to={`/runs/${run.id}`}>
                <strong>
                  {run.status === "passed" ? "Passed" : run.status === "running" ? "In progress" : "Failed"}
                </strong>
                <span>{new Date(run.startedAt).toLocaleString()}</span>
              </Link>
              <button type="button" onClick={() => void deleteRun(run.id)}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
