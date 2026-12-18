import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { EvidenceRun, GuideTicket } from "@4lothru/guide-schema";
import {
  buildEvidenceBundle,
  deleteEvidenceRun,
  importEvidenceBundleText,
  listEvidenceRuns,
  saveEvidenceRun,
} from "../evidence";
import { loadGuideCatalog, type GuideSummary } from "../catalog";
import { loadTicketLink } from "../library";
import TicketEditor from "../components/TicketEditor";
import { buildEvidenceReportHtml, downloadFile } from "../evidence-report";

function statusLabel(status: string): string {
  if (status === "passed") return "Passed";
  if (status === "running") return "In progress";
  return "Failed";
}

export default function EvidencePage() {
  const { release, guideId } = useParams<{ release?: string; guideId?: string }>();
  const [runs, setRuns] = useState<EvidenceRun[]>([]);
  const [catalog, setCatalog] = useState<GuideSummary[]>([]);
  const [ticket, setTicket] = useState<GuideTicket | undefined>();
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const selectedRun = new URLSearchParams(window.location.search).get("run");

  const load = useCallback(async () => {
    const loaded = await listEvidenceRuns({ release, guideId });
    setRuns(loaded);
    const storedTicket = release && guideId ? loadTicketLink(release, guideId) : null;
    if (storedTicket) setTicket(storedTicket);
    else {
      const withTicket = loaded.find((run) => run.ticket)?.ticket;
      setTicket(withTicket);
    }
  }, [release, guideId]);

  useEffect(() => {
    void load();
    void loadGuideCatalog().then(setCatalog).catch(() => setCatalog([]));
    const refresh = () => void load();
    window.addEventListener("4lothru:evidence-updated", refresh);
    return () => window.removeEventListener("4lothru:evidence-updated", refresh);
  }, [load]);

  const catalogGuide = useMemo(
    () => (release && guideId ? catalog.find((entry) => entry.release === release && entry.id === guideId) : undefined),
    [catalog, release, guideId],
  );

  const effectiveTicket = ticket ?? catalogGuide?.ticket;
  const title = guideId ? catalogGuide?.title ?? runs[0]?.title ?? guideId : "All evidence";
  const feature = runs[0]?.feature ?? catalogGuide?.feature;
  const evidenceLink = `${window.location.origin}${window.location.pathname}${window.location.search}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(evidenceLink);
    } catch {
      // Clipboard API may be unavailable on plain http; fall back to a prompt.
      window.prompt("Copy this evidence link", evidenceLink);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  function downloadBundle() {
    downloadFile(
      `evidence-${release ?? "all"}-${guideId ?? "all"}.json`,
      JSON.stringify(buildEvidenceBundle(runs), null, 2),
      "application/json",
    );
  }

  function downloadReport(selected: EvidenceRun[]) {
    if (selected.length === 0) return;
    downloadFile(
      `evidence-report-${release ?? "all"}-${guideId ?? "all"}.html`,
      buildEvidenceReportHtml(selected),
      "text/html",
    );
  }

  async function importBundle(file: File) {
    setError("");
    setNotice("");
    try {
      const count = await importEvidenceBundleText(await file.text());
      setNotice(`Imported ${count} evidence run(s).`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import the evidence file.");
    }
  }

  async function removeRun(id: string) {
    if (!window.confirm("Delete this evidence run and its screenshots?")) return;
    await deleteEvidenceRun(id);
    await load();
  }

  async function handleTicketChange(next: GuideTicket | null) {
    setTicket(next ?? undefined);
    if (!release || !guideId) return;
    const updated = runs.map((run) => ({ ...run, ticket: next ?? undefined }));
    await Promise.all(updated.map((run) => saveEvidenceRun(run)));
    await load();
  }

  return (
    <div className="catalog-page evidence-page">
      <Link className="back-link" to={release && guideId ? `/g/${release}/${guideId}` : "/"}>
        ← {release && guideId ? "Back to guide" : "All releases"}
      </Link>
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Test evidence</p>
          <h1>{title}</h1>
          <p className="hint">
            {release && guideId ? `${release} / ${guideId}` : "Every guide run recorded in this browser"}
            {feature ? ` · feature: ${feature}` : ""}
          </p>
        </div>
        <div className="evidence-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void copyLink()}>
            {copied ? "Link copied" : "Copy evidence link"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={runs.length === 0} onClick={downloadBundle}>
            Download JSON
          </button>
          <button type="button" className="btn btn-secondary" disabled={runs.length === 0} onClick={() => downloadReport(runs)}>
            Download report
          </button>
          <label className="btn btn-secondary file-button">
            Import evidence
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importBundle(file);
                event.target.value = "";
              }}
            />
          </label>
        </div>
      </header>

      {release && guideId ? (
        <div className="ticket-card">
          <TicketEditor release={release} guideId={guideId} ticket={effectiveTicket} onChange={(next) => void handleTicketChange(next)} />
        </div>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      {runs.length === 0 ? (
        <p className="hint">
          No evidence runs yet. Start a guide and screenshots will be captured automatically for each step.
          {release && guideId ? (
            <>
              {" "}
              <Link to={`/g/${release}/${guideId}`}>Open {guideId}</Link>.
            </>
          ) : null}
        </p>
      ) : null}

      <div className="evidence-list">
        {runs.map((run) => {
          const highlighted = selectedRun === run.id;
          return (
            <article className={`evidence-run ${highlighted ? "evidence-run-selected" : ""}`} key={run.id}>
              <header className="evidence-run-header">
                <div>
                  <h2>
                    {run.title ?? run.guideId}{" "}
                    <small>{run.release} / {run.guideId}</small>
                  </h2>
                  <p className="hint">
                    {new Date(run.startedAt).toLocaleString()} ·{" "}
                    <span className={`health-badge ${run.status === "passed" ? "health-passed" : run.status === "running" ? "health-running" : "health-failed"}`}>
                      {statusLabel(run.status)}
                    </span>
                    {run.feature ? ` · ${run.feature}` : ""}
                  </p>
                </div>
                <div className="evidence-run-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => downloadReport([run])}>
                    Report
                  </button>
                  <button type="button" className="link-button" onClick={() => void removeRun(run.id)}>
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
                      <strong>{step.stepIndex + 1}. {step.stepId}</strong>
                      <span className={`health-badge ${step.status === "passed" ? "health-passed" : step.status === "running" ? "health-running" : step.status === "skipped" ? "health-none" : "health-failed"}`}>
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
                          download={`${run.id}-${step.stepIndex + 1}-${step.stepId}.jpg`}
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
            </article>
          );
        })}
      </div>
    </div>
  );
}
