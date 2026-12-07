import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { parseGuideJson, type Guide, type GuideValidationIssue } from "@4lothru/guide-schema";
import { CLOUD_MODE, apiFetch, loadGuideShareUrl, loadWorkspaceApiKey } from "../cloud";
import { healthDetail, healthKey, loadGuideHealth, type GuideHealth } from "../health";
import { GuideHealthBadge, GuideStatusBadge } from "../components/GuideBadges";
import { loadSettings } from "../settings";

type LoadState = "loading" | "found" | "not-found" | "network-error" | "server-error" | "invalid";

export default function GuidePage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const [state, setState] = useState<LoadState>("loading");
  const [guide, setGuide] = useState<Guide | null>(null);
  const [issues, setIssues] = useState<GuideValidationIssue[]>([]);
  const [health, setHealth] = useState<GuideHealth | undefined>();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");

  useEffect(() => {
    void loadGuideHealth().then((entries) => {
      const key = healthKey(release ?? "", guideId ?? "");
      setHealth(entries.find((entry) => healthKey(entry.release, entry.guideId) === key));
    });
  }, [release, guideId]);

  useEffect(() => {
    let cancelled = false;
    setState("loading");

    async function load() {
      let response: Response;
      try {
        if (CLOUD_MODE) {
          response = await apiFetch(
            `/api/guides/${encodeURIComponent(release ?? "")}/${encodeURIComponent(guideId ?? "")}`,
          );
        } else {
          response = await fetch(`/guides/releases/${release}/${guideId}.json`);
        }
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
      setState("found");
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [release, guideId]);

  async function handleStart() {
    if (!guide || !release) return;
    setStarting(true);
    setStartError("");
    const url = new URL(guide.start.url);
    url.searchParams.set("trail", guide.id);
    url.searchParams.set("release", release);
    if (loadSettings().recordingEnabled) url.searchParams.set("recording", "1");

    if (CLOUD_MODE) {
      try {
        const [apiKey, shareUrl] = await Promise.all([
          loadWorkspaceApiKey(),
          loadGuideShareUrl(release, guide.id),
        ]);
        if (!shareUrl) {
          setStartError("Could not create a hosted guide link. Publish this guide to the workspace first.");
          setStarting(false);
          return;
        }
        url.searchParams.set("guide", shareUrl);
        if (apiKey) {
          url.searchParams.set("key", apiKey);
          url.searchParams.set("api", `${window.location.origin}/api`);
          url.searchParams.set("viewer", window.location.origin);
        }
      } catch {
        setStartError("Could not load the workspace guide link; run history may be unavailable.");
        setStarting(false);
        return;
      }
    }

    window.location.href = url.toString();
  }

  if (state === "loading") {
    return <p className="hint">Loading guide&hellip;</p>;
  }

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
  return (
    <div className="guide-card">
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
      </dl>
      <p className="step-count">{g.steps.length} test steps</p>
      <div className="guide-health-summary">
        <GuideHealthBadge health={health} />
        <span className="hint">{healthDetail(health)}</span>
      </div>
      <Link className="back-link" to={`/g/${release}/${guideId}/runs`}>View test runs</Link>
      {CLOUD_MODE ? (
        <Link className="back-link" to={`/editor/${encodeURIComponent(release ?? "")}/${encodeURIComponent(guideId ?? "")}`}>
          Edit guide
        </Link>
      ) : null}
      {startError ? <p className="form-error">{startError}</p> : null}
      <button type="button" className="btn btn-primary" onClick={() => void handleStart()} disabled={starting}>
        {starting ? "Opening application…" : "Start Test"}
      </button>
    </div>
  );
}
