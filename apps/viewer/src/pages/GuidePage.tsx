import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  parseGuideJson,
  type EvidenceRun,
  type Guide,
  type GuideTicket,
  type GuideValidationIssue,
} from "@4lothru/guide-schema";
import { healthDetail, healthKey, loadGuideHealth, type GuideHealth } from "../health";
import { guideFeatureName, guideResourceUrl } from "../catalog";
import { GuideHealthBadge, GuideStatusBadge } from "../components/GuideBadges";
import TicketEditor from "../components/TicketEditor";
import { loadSettings } from "../settings";
import { getLocalGuide, guideDataUrl, loadTicketLink } from "../library";
import { deleteGuide } from "../guide-admin";
import { canAuthorLocally, resolveGuideStartUrl, viewerBaseUrl } from "../runtime";
import { listEvidenceRuns, mergeEvidenceRuns } from "../evidence";
import { loadSharedEvidenceRuns, shareEvidenceRuns } from "../shared-evidence";
import { removeEvidenceRun, renameEvidenceRun } from "../run-actions";
import { syncEvidenceRunsToRepo } from "../repo";

type LoadState = "loading" | "found" | "not-found" | "network-error" | "server-error" | "invalid";

export default function GuidePage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const navigate = useNavigate();
  const canAuthor = canAuthorLocally();
  const [state, setState] = useState<LoadState>("loading");
  const [guide, setGuide] = useState<Guide | null>(null);
  const [issues, setIssues] = useState<GuideValidationIssue[]>([]);
  const [health, setHealth] = useState<GuideHealth | undefined>();
  const [runs, setRuns] = useState<EvidenceRun[]>([]);
  const [starting, setStarting] = useState(false);
  const [opened, setOpened] = useState(false);
  const [ticket, setTicket] = useState<GuideTicket | undefined>();
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [runError, setRunError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const refreshHealth = () =>
      void loadGuideHealth().then((entries) => {
        if (cancelled) return;
        const key = healthKey(release ?? "", guideId ?? "");
        setHealth(entries.find((entry) => healthKey(entry.release, entry.guideId) === key));
      });
    const refreshRuns = () => {
      if (!release || !guideId) {
        setRuns([]);
        return;
      }
      void Promise.all([
        listEvidenceRuns({ release, guideId }),
        loadSharedEvidenceRuns({ release, guideId }).catch(() => []),
      ]).then(async ([local, shared]) => {
        const sharedIds = new Set(shared.map((run) => run.id));
        const missing = local.filter((run) => run.status !== "running" && !sharedIds.has(run.id));
        if (missing.length > 0) await shareEvidenceRuns(missing).catch(() => undefined);
        await syncEvidenceRunsToRepo(local).catch(() => undefined);
        if (!cancelled) setRuns(mergeEvidenceRuns(local, shared));
      });
    };
    const refresh = () => {
      refreshHealth();
      refreshRuns();
    };
    refreshHealth();
    refreshRuns();
    window.addEventListener("4lothru:evidence-updated", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("4lothru:evidence-updated", refresh);
    };
  }, [release, guideId]);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setTicket(loadTicketLink(release ?? "", guideId ?? "") ?? undefined);

    async function load() {
      if (!release || !guideId) {
        setState("not-found");
        return;
      }

      const local = getLocalGuide(release, guideId);
      if (local) {
        if (cancelled) return;
        setGuide(local);
        setTicket(loadTicketLink(release, guideId) ?? local.ticket);
        setState("found");
        return;
      }

      let response: Response;
      try {
        response = await fetch(guideResourceUrl(release, guideId));
      } catch {
        if (!cancelled) setState("network-error");
        return;
      }
      if (cancelled) return;

      if (!response.ok) {
        setState(response.status === 404 ? "not-found" : "server-error");
        return;
      }

      const text = await response.text();
      const result = parseGuideJson(text);
      if (cancelled) return;

      if (!result.success) {
        setIssues(result.issues);
        setState("invalid");
        return;
      }

      setGuide(result.guide);
      setTicket(loadTicketLink(release, guideId) ?? result.guide.ticket);
      setState("found");
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [release, guideId]);

  function startRename(run: EvidenceRun): void {
    setRunError("");
    setEditingRunId(run.id);
    setDraftTitle(run.title ?? "");
  }

  async function saveRename(run: EvidenceRun): Promise<void> {
    setRunError("");
    try {
      await renameEvidenceRun(run, draftTitle);
      setEditingRunId(null);
    } catch (cause) {
      setRunError(cause instanceof Error ? cause.message : "Could not rename this run.");
    }
  }

  async function deleteRun(run: EvidenceRun): Promise<void> {
    if (!window.confirm("Delete this run and its evidence?")) return;
    setRunError("");
    try {
      await removeEvidenceRun(run);
      if (editingRunId === run.id) setEditingRunId(null);
    } catch (cause) {
      setRunError(cause instanceof Error ? cause.message : "Could not delete this run.");
    }
  }

  async function handleDeleteGuide(): Promise<void> {
    if (!release || !guideId) return;
    const isLocal = Boolean(getLocalGuide(release, guideId));
    const message = isLocal
      ? `Delete "${guide?.title ?? guideId}" from your browser library?`
      : `Delete "${guide?.title ?? guideId}" from the guide catalog? This removes its YAML file and cannot be undone.`;
    if (!window.confirm(message)) return;
    setDeleteError("");
    setDeleting(true);
    try {
      await deleteGuide(release, guideId);
      navigate(`/releases/${encodeURIComponent(release)}`);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete this guide.");
      setDeleting(false);
    }
  }

  function handleStart() {
    if (!guide || !release) return;
    setStarting(true);
    const url = resolveGuideStartUrl(guide.start.url);
    url.searchParams.set("trail", guide.id);
    url.searchParams.set("release", release);
    url.searchParams.set("evidence", "1");
    url.searchParams.set("viewer", viewerBaseUrl());
    if (loadSettings().recordingEnabled) url.searchParams.set("recording", "1");
    if (ticket?.url) url.searchParams.set("ticket", ticket.url);

    const local = getLocalGuide(release, guide.id);
    if (local) url.searchParams.set("guide", guideDataUrl(local));

    const popup = window.open(url.toString(), "_blank");
    if (!popup) {
      // Popups can be blocked; run in the current tab as a fallback.
      window.location.href = url.toString();
      return;
    }
    setStarting(false);
    setOpened(true);
  }

  if (state === "loading") return <p className="hint">Loading guide&hellip;</p>;

  if (state === "not-found") {
    return (
      <div className="guide-card error-card">
        <h1>4lothru Guide Not Found</h1>
        <p>{guideId}</p>
        <p>Release {release}</p>
      </div>
    );
  }

  if (state === "network-error") {
    return (
      <div className="guide-card error-card">
        <h1>Unable to Load 4lothru Guide</h1>
        <p>A network error prevented this guide from loading. Check your connection and try again.</p>
      </div>
    );
  }

  if (state === "server-error") {
    return (
      <div className="guide-card error-card">
        <h1>Unable to Load 4lothru Guide</h1>
        <p>The guide server returned an error. Try again later.</p>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className="guide-card error-card">
        <h1>Invalid 4lothru Guide</h1>
        <p>{guideId} failed validation.</p>
        <ul className="issue-list">
          {issues.map((issue, i) => (
            <li key={i}>
              <code>{issue.path}</code>: {issue.message}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const g = guide!;
  const effectiveTicket = ticket ?? g.ticket;
  return (
    <div className="guide-card guide-detail-card">
      <Link
        className="back-link"
        to={`/releases/${encodeURIComponent(release ?? "")}/features/${encodeURIComponent(guideFeatureName(g))}`}
      >
        ← Back to feature
      </Link>
      <div className="guide-title-row">
        <h1>{g.title}</h1>
        <GuideStatusBadge status={g.status} />
      </div>
      {g.status === "superseded" && g.supersededBy ? (
        <div className="notice notice-superseded">
          This guide is superseded by{" "}
          <Link to={`/g/${g.supersededBy.release}/${g.supersededBy.id}`}>{g.supersededBy.id}</Link>.
        </div>
      ) : null}
      {g.status === "archived" ? (
        <div className="notice notice-archived">
          This guide is archived and may no longer match the application.
        </div>
      ) : null}
      <dl className="meta-list">
        <dt>Release</dt>
        <dd>{release}</dd>
        <dt>Application</dt>
        <dd>{g.application}</dd>
        <dt>Feature</dt>
        <dd>{g.feature ?? g.title}</dd>
      </dl>
      {canAuthor ? (
        <TicketEditor
          release={release ?? ""}
          guideId={guideId ?? ""}
          ticket={effectiveTicket}
          onChange={(next) => setTicket(next ?? undefined)}
        />
      ) : effectiveTicket?.url || effectiveTicket?.id ? (
        <p className="ticket-link-line">
          Ticket:{" "}
          {effectiveTicket.url ? (
            <a href={effectiveTicket.url} target="_blank" rel="noreferrer">
              {effectiveTicket.label || effectiveTicket.id || effectiveTicket.url}
            </a>
          ) : (
            effectiveTicket.id
          )}
        </p>
      ) : null}
      <p className="step-count">{g.steps.length} test steps</p>
      <div className="guide-health-summary">
        <GuideHealthBadge health={health} />
        <span className="hint">{healthDetail(health)}</span>
      </div>
      <section className="run-history">
        <h2>Runs ({runs.length})</h2>
        {runError ? <p className="form-error">{runError}</p> : null}
        {runs.length === 0 ? (
          <p className="hint">No runs recorded for this guide yet.</p>
        ) : (
          <ul className="run-history-list">
            {runs.map((run) => {
              const screenshots =
                run.steps.filter((step) => step.screenshot).length + (run.completionScreenshot ? 1 : 0);
              const passedSteps = run.steps.filter((step) => step.status === "passed").length;
              const editing = editingRunId === run.id;
              return (
                <li className="run-history-item" key={run.id}>
                  {editing ? (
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
                        aria-label="Run name"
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
                    <div className="run-history-main">
                      <strong>{run.title ?? run.guideId}</strong>
                      <div>
                        <span
                          className={`health-badge ${run.status === "passed" ? "health-passed" : run.status === "running" ? "health-running" : "health-failed"}`}
                        >
                          {run.status === "passed" ? "Passed" : run.status === "running" ? "In progress" : "Failed"}
                        </span>{" "}
                        <span>{new Date(run.startedAt).toLocaleString()}</span>
                        <span className="hint">
                          {" "}
                          · {passedSteps}/{run.steps.length} steps · {screenshots} screenshot(s)
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="run-history-actions">
                    <Link to={`/g/${release}/${guideId}/evidence?run=${encodeURIComponent(run.id)}`}>
                      View evidence
                    </Link>
                    {!editing ? (
                      <button type="button" className="run-action-button" onClick={() => startRename(run)}>
                        Rename
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="run-action-button run-action-danger"
                      onClick={() => void deleteRun(run)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {deleteError ? <p className="form-error">{deleteError}</p> : null}
      <div className="detail-links">
        <Link className="back-link" to={`/g/${release}/${guideId}/evidence`}>View evidence &amp; screenshots</Link>
        {canAuthor ? (
          <>
            <Link
              className="back-link"
              to={`/editor/${encodeURIComponent(release ?? "")}/${encodeURIComponent(guideId ?? "")}`}
            >
              Edit / export YAML
            </Link>
            <button
              type="button"
              className="link-button run-action-danger"
              onClick={() => void handleDeleteGuide()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete guide"}
            </button>
          </>
        ) : null}
      </div>
      {opened ? (
        <div className="notice notice-superseded">
          Opened in a new tab. Screenshots are captured automatically as evidence and streamed back to this viewer.
        </div>
      ) : null}
      <button type="button" className="btn btn-primary" onClick={handleStart} disabled={starting}>
        {starting ? "Opening application…" : "Start Test"}
      </button>
    </div>
  );
}
