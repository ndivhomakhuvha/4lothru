import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { loadGuideCatalog } from "../catalog";
import { healthKey, healthMap, loadGuideHealth, type GuideHealth } from "../health";
import { CLOUD_MODE } from "../cloud";
import { GuideHealthBadge, GuideStatusBadge } from "../components/GuideBadges";
import { loadSettings, saveSettings } from "../settings";

export default function ReleasePage() {
  const { release } = useParams<{ release: string }>();
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [health, setHealth] = useState<Map<string, GuideHealth>>(new Map());
  const [recordingEnabled, setRecordingEnabled] = useState(() => loadSettings().recordingEnabled);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    void loadGuideCatalog()
      .then((loaded) => {
        setGuides(loaded);
        setState("ready");
      })
      .catch(() => setState("error"));
    void loadGuideHealth().then((entries) => setHealth(healthMap(entries)));
  }, []);

  const releaseGuides = useMemo(
    () => guides.filter((guide) => guide.release === release),
    [guides, release],
  );

  function toggleRecording(enabled: boolean) {
    setRecordingEnabled(enabled);
    saveSettings({ recordingEnabled: enabled });
  }

  if (state === "loading") return <p className="hint">Loading guides&hellip;</p>;
  if (state === "error") {
    return (
      <div className="error-card">
        <h1>Unable to load guides</h1>
        {CLOUD_MODE ? (
          <p>
            Check the cloud API, or connect a workspace database in <Link to="/settings">Settings</Link>.
          </p>
        ) : (
          <p>Check that the guide catalog is available at <code>/guides/index.json</code>.</p>
        )}
      </div>
    );
  }

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <div>
          <Link className="back-link" to="/">← All releases</Link>
          {CLOUD_MODE ? (
            <Link className="back-link" to="/editor">+ New guide</Link>
          ) : null}
          <p className="eyebrow">Release</p>
          <h1>{release}</h1>
          <p className="hint">Select a guide to open the application and start testing.</p>
        </div>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={recordingEnabled}
            onChange={(event) => toggleRecording(event.target.checked)}
          />
          <span>Allow recording</span>
        </label>
      </header>

      {releaseGuides.length === 0 ? <p className="hint">No guides are available in this release.</p> : null}
      <div className="guide-list">
        {releaseGuides.map((guide) => (
          <Link className="guide-list-item" to={`/g/${guide.release}/${guide.id}`} key={guide.id}>
            <div>
              <h2>{guide.title}</h2>
              <p className="guide-meta">
                <span>{guide.id} · {guide.application}</span>
                <GuideStatusBadge status={guide.status} />
                <GuideHealthBadge health={health.get(healthKey(guide.release, guide.id))} />
              </p>
            </div>
            <span>{guide.stepCount} steps →</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
