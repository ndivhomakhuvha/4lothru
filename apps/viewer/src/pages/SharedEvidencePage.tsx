import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { EvidenceRun } from "@4lothru/guide-schema";
import { saveEvidenceRun } from "../evidence";
import { buildEvidenceReportHtml, downloadFile } from "../evidence-report";
import {
  decodeEvidenceShareHash,
  loadSharedEvidenceRuns,
  loadShortLinkRuns,
  screenshotFileExtension,
  sharedEvidenceCollectionRoute,
} from "../shared-evidence";
import { removeEvidenceRun, renameEvidenceRun } from "../run-actions";

function statusLabel(status: string): string {
  if (status === "passed") return "Passed";
  if (status === "running") return "In progress";
  return "Failed";
}

export default function SharedEvidencePage() {
  const { release, guideId, runId, shortId } = useParams<{
    release?: string;
    guideId?: string;
    runId?: string;
    shortId?: string;
  }>();
  const location = useLocation();
  const [runs, setRuns] = useState<EvidenceRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setNotice("");
    void (async () => {
      try {
        let loaded: EvidenceRun[];
        if (shortId) {
          loaded = await loadShortLinkRuns(shortId);
        } else {
          const fromHash = location.hash ? await decodeEvidenceShareHash(location.hash) : null;
          if (fromHash) {
            loaded = fromHash.filter(
              (run) =>
                (!release || run.release === release) &&
                (!guideId || run.guideId === guideId) &&
                (!runId || run.id === runId),
            );
            if (loaded.length === 0) {
              throw new Error("This shared evidence link does not contain evidence for this guide.");
            }
          } else {
            loaded = await loadSharedEvidenceRuns({ release, guideId, runId });
          }
        }
        if (cancelled) return;
        setRuns(loaded);
        setLoading(false);
      } catch (cause: unknown) {
        if (cancelled) return;
        setRuns([]);
        setError(cause instanceof Error ? cause.message : "Could not load this shared evidence.");
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [release, guideId, runId, shortId, location.hash]);

  const title = useMemo(() => {
    if (shortId) return runs[0]?.title ?? runs[0]?.guideId ?? "Shared evidence";
    if (runId) return runs[0]?.title ?? runs[0]?.guideId ?? runId;
    if (guideId) return runs[0]?.title ?? guideId;
    return "Shared evidence";
  }, [guideId, runId, runs]);

  const feature = runs[0]?.feature;
  const collectionRoute = release && guideId ? sharedEvidenceCollectionRoute({ release, guideId }) : "/shared-evidence";
  const backRelease = release ?? runs[0]?.release;
  const backGuideId = guideId ?? runs[0]?.guideId;

  async function saveToBrowser() {
    if (runs.length === 0) return;
    await Promise.all(runs.map((run) => saveEvidenceRun(run)));
    window.dispatchEvent(new Event("4lothru:evidence-updated"));
    setNotice(`Saved ${runs.length} run(s) to this browser’s evidence.`);
  }

  function downloadReport(selected: EvidenceRun[]) {
    if (selected.length === 0) return;
    const first = selected[0];
    downloadFile(
      `evidence-report-${first?.release ?? release ?? "all"}-${first?.guideId ?? guideId ?? "all"}.html`,
      buildEvidenceReportHtml(selected),
      "text/html",
    );
  }

  function startRename(run: EvidenceRun): void {
    setError("");
    setEditingRunId(run.id);
    setDraftTitle(run.title ?? "");
  }

  async function saveRename(run: EvidenceRun): Promise<void> {
    setError("");
    try {
      const updated = await renameEvidenceRun(run, draftTitle);
      setRuns((current) => current.map((entry) => (entry.id === run.id ? updated : entry)));
      setEditingRunId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename this run.");
    }
  }

  async function deleteRun(run: EvidenceRun): Promise<void> {
    if (!window.confirm("Delete this run and its evidence?")) return;
    setError("");
    try {
      await removeEvidenceRun(run);
      setRuns((current) => current.filter((entry) => entry.id !== run.id));
      if (editingRunId === run.id) setEditingRunId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this run.");
    }
  }

  return (
    <div className="catalog-page evidence-page">
      <Link className="back-link" to={backRelease && backGuideId ? `/g/${backRelease}/${backGuideId}` : "/"}>
        ← {backRelease && backGuideId ? "Back to guide" : "All releases"}
      </Link>

      {loading ? <p className="hint">Loading shared evidence&hellip;</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      {!loading && !error ? (
        <>
          <header className="catalog-header">
            <div>
              <p className="eyebrow">Shared test evidence</p>
              <h1>{title}</h1>
              <p className="hint">
                {release && guideId
                  ? `${release} / ${guideId}`
                  : runs[0]
                    ? `${runs[0].release} / ${runs[0].guideId}`
                    : "Every shared guide run"}
                {feature ? ` · feature: ${feature}` : ""}
                {runs.length > 0 ? ` · ${runs.length} run(s)` : ""}
              </p>
            </div>
            <div className="evidence-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={runs.length === 0}
                onClick={() => downloadReport(runs)}
              >
                Download report
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={runs.length === 0}
                onClick={() => void saveToBrowser()}
              >
                Save to my evidence
              </button>
            </div>
          </header>

          {runId && release && guideId ? (
            <p className="hint">
              <Link to={collectionRoute}>View all shared runs for this guide</Link>
            </p>
          ) : null}

          {runs.length === 0 ? (
            <p className="hint">No shared evidence runs found in this folder yet.</p>
          ) : (
            <div className="evidence-list">
              {runs.map((run) => (
                <article className="evidence-run" key={run.id}>
                  <header className="evidence-run-header">
                    <div>
                      {editingRunId === run.id ? (
                        <form
                          className="run-rename-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void saveRename(run);
                          }}
                        >
                          <input
                            value={draftTitle}
                            onChange={(event) => setDraftTitle(event.target.value)}
                            placeholder={run.guideId}
                            aria-label={`Run name for ${run.id}`}
                            autoFocus
                          />
                          <button type="submit" className="btn btn-secondary">
                            Save
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => setEditingRunId(null)}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <h2>
                          {run.title ?? run.guideId}{" "}
                          <small>
                            {run.release} / {run.guideId}
                          </small>
                        </h2>
                      )}
                      <p className="hint">
                        {new Date(run.startedAt).toLocaleString()} ·{" "}
                        <span
                          className={`health-badge ${run.status === "passed" ? "health-passed" : run.status === "running" ? "health-running" : "health-failed"}`}
                        >
                          {statusLabel(run.status)}
                        </span>
                        {run.feature ? ` · ${run.feature}` : ""}
                      </p>
                    </div>
                    <div className="evidence-run-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startRename(run)}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => downloadReport([run])}
                      >
                        Report
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => void deleteRun(run)}
                      >
                        Delete
                      </button>
                    </div>
                  </header>

                  {run.ticket?.url || run.ticket?.id ? (
                    <p className="ticket-link-line">
                      Ticket:{" "}
                      {run.ticket.url ? (
                        <a href={run.ticket.url} target="_blank" rel="noreferrer">
                          {run.ticket.label || run.ticket.id || run.ticket.url}
                        </a>
                      ) : (
                        run.ticket.id
                      )}
                    </p>
                  ) : null}

                  <div className="evidence-steps">
                    {run.steps.map((step) => (
                      <div className="evidence-step" key={`${step.stepId}-${step.stepIndex}`}>
                        <div className="evidence-step-header">
                          <strong>
                            {step.stepIndex + 1}. {step.stepId}
                          </strong>
                          <span
                            className={`health-badge ${step.status === "passed" ? "health-passed" : step.status === "running" ? "health-running" : step.status === "skipped" ? "health-none" : "health-failed"}`}
                          >
                            {step.status}
                          </span>
                          {step.setup ? <span className="status-badge status-archived">setup</span> : null}
                          {step.healed ? <span className="status-badge status-superseded">self-healed</span> : null}
                        </div>
                        {step.detail ? <p className="hint">{step.detail}</p> : null}
                        {step.healedTarget ? (
                          <details>
                            <summary>Adapted target</summary>
                            <pre>{JSON.stringify(step.healedTarget, null, 2)}</pre>
                          </details>
                        ) : null}
                        {step.screenshot ? (
                          <div className="screenshot-wrap">
                            <img src={step.screenshot} alt={`Screenshot for ${step.stepId}`} />
                            <a
                              href={step.screenshot}
                              download={`${run.id}-${step.stepIndex + 1}-${step.stepId}.${screenshotFileExtension(step.screenshot)}`}
                            >
                              Download screenshot
                            </a>
                          </div>
                        ) : (
                          <p className="hint">No screenshot captured for this step.</p>
                        )}
                      </div>
                    ))}
                  </div>
                  {run.completionScreenshot ? (
                    <div className="evidence-completion">
                      <div className="evidence-step-header">
                        <strong>Completion</strong>
                        <span className="health-badge health-passed">passed</span>
                      </div>
                      <div className="screenshot-wrap">
                        <img
                          src={run.completionScreenshot}
                          alt={`Completion screen for ${run.title ?? run.guideId}`}
                        />
                        <a
                          href={run.completionScreenshot}
                          download={`${run.id}-completion.${screenshotFileExtension(run.completionScreenshot)}`}
                        >
                          Download screenshot
                        </a>
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
