import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { loadGuideCatalog } from "../catalog";
import { healthKey, healthMap, loadGuideHealth, type GuideHealth } from "../health";
import { loadSettings, saveSettings } from "../settings";

export default function HomePage() {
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
    const refresh = () => void loadGuideHealth().then((entries) => setHealth(healthMap(entries)));
    window.addEventListener("4lothru:evidence-updated", refresh);
    return () => window.removeEventListener("4lothru:evidence-updated", refresh);
  }, []);

  function toggleRecording(enabled: boolean) {
    setRecordingEnabled(enabled);
    saveSettings({ recordingEnabled: enabled });
  }

  const releases = Array.from(
    guides.reduce((groups, guide) => {
      const current = groups.get(guide.release) ?? [];
      current.push(guide);
      groups.set(guide.release, current);
      return groups;
    }, new Map<string, GuideSummary[]>()),
  ).sort(([a], [b]) => b.localeCompare(a));

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">4lothru · interactive guides</p>
          <h1>Releases</h1>
          <p className="hint">
            Select a release to open a guide inside the app and capture feature evidence automatically.
          </p>
        </div>
        <div className="header-actions">
          <Link className="btn btn-primary" to="/record">
            ● Record a guide
          </Link>
          <Link className="btn btn-secondary" to="/editor">
            Import YAML
          </Link>
          <Link className="btn btn-secondary" to="/evidence">
            Evidence
          </Link>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={recordingEnabled}
              onChange={(event) => toggleRecording(event.target.checked)}
            />
            <span>Allow recording</span>
          </label>
        </div>
      </header>

      {state === "loading" ? <p className="hint">Loading guides&hellip;</p> : null}
      {state === "error" ? (
        <div className="error-card">
          <h2>Unable to load guides</h2>
          <p>Check that the guide catalog is available at <code>/guides/index.json</code>, or import a guide YAML.</p>
        </div>
      ) : null}
      {state === "ready" && releases.length === 0 ? (
        <p className="hint">
          No guides are available. <Link to="/editor">Import a recorded YAML guide</Link> to get started.
        </p>
      ) : null}
      <div className="guide-list">
        {releases.map(([release, releaseGuides]) => {
          const failing = releaseGuides.filter(
            (guide) => health.get(healthKey(guide.release, guide.id))?.lastStatus === "failed",
          ).length;
          return (
            <Link className="guide-list-item" to={`/releases/${release}`} key={release}>
              <div>
                <h2>{release}</h2>
                <p>
                  {releaseGuides.length} guides · {new Set(releaseGuides.map((guide) => guide.application)).size} applications
                  {failing > 0 ? ` · ${failing} failing` : ""}
                </p>
              </div>
              <span>View guides →</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
