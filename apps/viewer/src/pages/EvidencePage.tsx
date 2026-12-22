import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { EvidenceRun, GuideTicket } from "@4lothru/guide-schema";
import {
  buildEvidenceBundle,
  importEvidenceBundleText,
  listEvidenceRuns,
  mergeEvidenceRuns,
  saveEvidenceRun,
} from "../evidence";
import { loadGuideCatalog, type GuideSummary } from "../catalog";
import { loadTicketLink } from "../library";
import TicketEditor from "../components/TicketEditor";
import { buildEvidenceReportHtml, downloadFile } from "../evidence-report";
import {
  loadSharedEvidenceRuns,
  screenshotFileExtension,
  shareEvidenceLink,
  shareEvidenceRuns,
  sharedEvidenceCollectionRoute,
  sharedEvidenceRoute,
} from "../shared-evidence";
import { removeEvidenceRun, renameEvidenceRun } from "../run-actions";
import { persistEvidenceRun, syncEvidenceRunsToRepo } from "../repo";
import { canAuthorLocally, getViewerRuntime, viewerBaseUrl } from "../runtime";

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
  const [sharingAll, setSharingAll] = useState(false);
  const [sharingRunId, setSharingRunId] = useState<string | null>(null);
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const location = useLocation();
  const selectedRun = new URLSearchParams(location.search).get("run");
  const canAuthor = canAuthorLocally();

  const load = useCallback(async () => {
    const [local, shared] = await Promise.all([
      listEvidenceRuns({ release, guideId }),
      loadSharedEvidenceRuns({ release, guideId }).catch(() => []),
    ]);
    const sharedIds = new Set(shared.map((run) => run.id));
    const missing = local.filter((run) => run.status !== "running" && !sharedIds.has(run.id));
    if (missing.length > 0) await shareEvidenceRuns(missing).catch(() => undefined);
    const written = await syncEvidenceRunsToRepo(local);
    if (written.length > 0) {
      setNotice(`Saved ${written.length} evidence run(s) to ${written[0]}.`);
    }
    const loaded = mergeEvidenceRuns(local, shared);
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

  const displayedRuns = useMemo(() => {
    if (!selectedRun) return runs;
    if (selectedRun === "latest") return runs.slice(0, 1);
    return runs.filter((run) => run.id === selectedRun);
  }, [runs, selectedRun]);

  const effectiveTicket = ticket ?? catalogGuide?.ticket;
  const title = guideId ? catalogGuide?.title ?? displayedRuns[0]?.title ?? guideId : "All evidence";
  const feature = displayedRuns[0]?.feature ?? catalogGuide?.feature;

  async function copySharedLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt("Copy this shared evidence link", link);
    }
    setNotice(`Link copied: ${link}`);
  }

  async function shareAllRuns() {
    if (displayedRuns.length === 0) return;
    setError("");
    setNotice("");
    setSharingAll(true);
    try {
      const route =
        selectedRun && displayedRuns.length === 1
          ? sharedEvidenceRoute(displayedRuns[0]!)
          : release && guideId
            ? sharedEvidenceCollectionRoute({ release, guideId })
            : sharedEvidenceCollectionRoute();
      const shareRoute = await shareEvidenceLink(displayedRuns, route);
      const linkBase = getViewerRuntime().embedded ? viewerBaseUrl() : window.location.origin;
      await copySharedLink(`${linkBase}${shareRoute}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share evidence.");
    } finally {
      setSharingAll(false);
    }
  }

  async function shareRun(run: EvidenceRun) {
    setError("");
    setNotice("");
    setSharingRunId(run.id);
    try {
      const route = await shareEvidenceLink([run], sharedEvidenceRoute(run));
      const linkBase = getViewerRuntime().embedded ? viewerBaseUrl() : window.location.origin;
      await copySharedLink(`${linkBase}${route}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share this evidence run.");
    } finally {
      setSharingRunId(null);
    }
  }

  function downloadBundle() {
    downloadFile(
      selectedRun && displayedRuns[0]
        ? `evidence-${displayedRuns[0].release}-${displayedRuns[0].guideId}-${displayedRuns[0].id}.json`
        : `evidence-${release ?? "all"}-${guideId ?? "all"}.json`,
      JSON.stringify(buildEvidenceBundle(displayedRuns), null, 2),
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

  function startRename(run: EvidenceRun): void {
    setError("");
    setEditingRunId(run.id);
    setDraftTitle(run.title ?? "");
  }

  async function saveRename(run: EvidenceRun): Promise<void> {
    setError("");
    try {
      await renameEvidenceRun(run, draftTitle);
      setEditingRunId(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename this run.");
    }
  }

  async function removeRun(run: EvidenceRun) {
    if (!window.confirm("Delete this evidence run and its screenshots?")) return;
    setError("");
    try {
      await removeEvidenceRun(run);
      if (editingRunId === run.id) setEditingRunId(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this evidence run.");
    }
  }

  async function handleTicketChange(next: GuideTicket | null) {
    setTicket(next ?? undefined);
    if (!release || !guideId) return;
    const updated = runs.map((run) => ({ ...run, ticket: next ?? undefined }));
    await Promise.all(updated.map((run) => saveEvidenceRun(run)));
    await shareEvidenceRuns(updated).catch(() => undefined);
    await Promise.all(updated.map((run) => persistEvidenceRun(run, { force: true }).catch(() => undefined)));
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
          <p className="hint">
            {canAuthor ? (
              <>
                Evidence files are written to{" "}
                <code>evidence/&lt;release&gt;/&lt;guideId&gt;/&lt;runId&gt;.json</code> when a repo folder or the local{" "}
                <code>4lothru</code> service is connected; otherwise runs stay in this browser&apos;s IndexedDB. Sharing
                creates a short link when the local short-link service is running.
              </>
            ) : (
              "Evidence runs from this environment are stored locally in this browser. Sharing creates a short link when the local 4lothru service is reachable, otherwise it copies a self-contained link containing the evidence."
            )}
          </p>
        </div>
        <div className="evidence-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={displayedRuns.length === 0 || sharingAll}
            title="Copies a shareable evidence link others can open."
            onClick={() => void shareAllRuns()}
          >
            {sharingAll
              ? "Sharing…"
              : selectedRun
                ? "Share run"
                : release && guideId
                  ? "Share all runs"
                  : "Share evidence"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={displayedRuns.length === 0} onClick={downloadBundle}>
            Download JSON
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={displayedRuns.length === 0}
            onClick={() => downloadReport(displayedRuns)}
          >
            Download report
          </button>
          {canAuthor ? (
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
          ) : null}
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
      {runs.length > 0 && displayedRuns.length === 0 ? (
        <p className="hint">
          That run was not found. It may have been deleted or stored in another browser.{" "}
          <Link to={`/g/${release}/${guideId}/evidence`}>View all runs</Link>.
        </p>
      ) : null}

      <div className="evidence-list">
        {displayedRuns.map((run) => {
          const highlighted = selectedRun === run.id;
          return (
            <article className={`evidence-run ${highlighted ? "evidence-run-selected" : ""}`} key={run.id}>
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
                      <small>{run.release} / {run.guideId}</small>
                    </h2>
                  )}
                  <p className="hint">
                    {new Date(run.startedAt).toLocaleString()} ·{" "}
                    <span className={`health-badge ${run.status === "passed" ? "health-passed" : run.status === "running" ? "health-running" : "health-failed"}`}>
                      {statusLabel(run.status)}
                    </span>
                    {run.feature ? ` · ${run.feature}` : ""}
                  </p>
                </div>
                <div className="evidence-run-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={sharingRunId === run.id}
                    onClick={() => void shareRun(run)}
                  >
                    {sharingRunId === run.id ? "Sharing…" : "Share run"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => startRename(run)}>
                    Rename
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => downloadReport([run])}>
                    Report
                  </button>
                  <button type="button" className="link-button" onClick={() => void removeRun(run)}>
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
          );
        })}
      </div>
    </div>
  );
}
