import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { loadGuideCatalog } from "../catalog";
import { loadSettings, saveSettings } from "../settings";

export default function HomePage() {
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [recordingEnabled, setRecordingEnabled] = useState(() => loadSettings().recordingEnabled);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    void loadGuideCatalog()
      .then((loaded) => {
        setGuides(loaded);
        setState("ready");
      })
      .catch(() => setState("error"));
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
          <p className="eyebrow">4lothru</p>
          <h1>Releases</h1>
          <p className="hint">Select a release to browse its test guides.</p>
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

      {state === "loading" ? <p className="hint">Loading guides&hellip;</p> : null}
      {state === "error" ? (
        <div className="error-card">
          <h2>Unable to load guides</h2>
          <p>Check that the guide catalog is available at <code>/guides/index.json</code>.</p>
        </div>
      ) : null}
      {state === "ready" && releases.length === 0 ? <p className="hint">No releases are available.</p> : null}
      <div className="guide-list">
        {releases.map(([release, releaseGuides]) => (
          <Link className="guide-list-item" to={`/releases/${release}`} key={release}>
            <div>
              <h2>{release}</h2>
              <p>{releaseGuides.length} guides · {new Set(releaseGuides.map((guide) => guide.application)).size} applications</p>
            </div>
            <span>View guides →</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
