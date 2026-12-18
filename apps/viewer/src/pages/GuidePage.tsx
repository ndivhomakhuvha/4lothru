import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { parseGuideJson, type Guide, type GuideTicket, type GuideValidationIssue } from "@4lothru/guide-schema";
import { healthDetail, healthKey, loadGuideHealth, type GuideHealth } from "../health";
import { GuideHealthBadge, GuideStatusBadge } from "../components/GuideBadges";
import TicketEditor from "../components/TicketEditor";
import { loadSettings } from "../settings";
import { getLocalGuide, guideDataUrl, loadTicketLink } from "../library";

type LoadState = "loading" | "found" | "not-found" | "network-error" | "server-error" | "invalid";

export default function GuidePage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const [state, setState] = useState<LoadState>("loading");
  const [guide, setGuide] = useState<Guide | null>(null);
  const [issues, setIssues] = useState<GuideValidationIssue[]>([]);
  const [health, setHealth] = useState<GuideHealth | undefined>();
  const [starting, setStarting] = useState(false);
  const [opened, setOpened] = useState(false);
  const [ticket, setTicket] = useState<GuideTicket | undefined>();

  useEffect(() => {
    void loadGuideHealth().then((entries) => {
      const key = healthKey(release ?? "", guideId ?? "");
      setHealth(entries.find((entry) => healthKey(entry.release, entry.guideId) === key));
    });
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
        response = await fetch(`/guides/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`);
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

  function handleStart() {
    if (!guide || !release) return;
    setStarting(true);
    const url = new URL(guide.start.url);
    url.searchParams.set("trail", guide.id);
    url.searchParams.set("release", release);
    url.searchParams.set("evidence", "1");
    url.searchParams.set("viewer", window.location.origin);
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
      <Link className="back-link" to={`/releases/${release}`}>← Back to release</Link>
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
      <TicketEditor
        release={release ?? ""}
        guideId={guideId ?? ""}
        ticket={effectiveTicket}
        onChange={(next) => setTicket(next ?? undefined)}
      />
      <p className="step-count">{g.steps.length} test steps</p>
      <div className="guide-health-summary">
        <GuideHealthBadge health={health} />
        <span className="hint">{healthDetail(health)}</span>
      </div>
      <div className="detail-links">
        <Link className="back-link" to={`/g/${release}/${guideId}/evidence`}>View evidence &amp; screenshots</Link>
        <Link className="back-link" to={`/editor/${encodeURIComponent(release ?? "")}/${encodeURIComponent(guideId ?? "")}`}>
          Edit / export YAML
        </Link>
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
