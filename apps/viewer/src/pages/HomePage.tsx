import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { loadGuideCatalog } from "../catalog";
import { healthKey, healthMap, loadGuideHealth, type GuideHealth } from "../health";
import CreateReleaseControl from "../components/CreateReleaseControl";
import RenameReleaseControl from "../components/RenameReleaseControl";
import { deleteRelease, listCatalogReleases, renameRelease } from "../guide-admin";
import { connectRepoFolder, useRepoStatus } from "../repo";
import { canAuthorLocally, markViewerReady, setViewerNotice } from "../runtime";
import { loadSettings, saveSettings } from "../settings";

export default function HomePage() {
  const navigate = useNavigate();
  const canAuthor = canAuthorLocally();
  const repoStatus = useRepoStatus();
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [catalogReleases, setCatalogReleases] = useState<string[]>([]);
  const [health, setHealth] = useState<Map<string, GuideHealth>>(new Map());
  const [recordingEnabled, setRecordingEnabled] = useState(() => loadSettings().recordingEnabled);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [actionError, setActionError] = useState("");
  const [connectingRepo, setConnectingRepo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refreshHealth = () =>
      void loadGuideHealth()
        .then((entries) => {
          if (!cancelled) setHealth(healthMap(entries));
        })
        .catch(() => undefined);
    const load = async () => {
      try {
        const loaded = await loadGuideCatalog();
        if (cancelled) return;
        setGuides(loaded);
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
      try {
        const releases = await listCatalogReleases();
        if (!cancelled) setCatalogReleases(releases);
      } catch {
        // Local releases are optional when the catalog is unavailable.
      }
      await refreshHealth();
      if (!cancelled) setInitialLoaded(true);
    };
    void load();
    const refresh = () => void refreshHealth();
    window.addEventListener("4lothru:evidence-updated", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("4lothru:evidence-updated", refresh);
    };
  }, []);

  useEffect(() => {
    if (initialLoaded) markViewerReady();
  }, [initialLoaded]);

  function toggleRecording(enabled: boolean) {
    setRecordingEnabled(enabled);
    saveSettings({ recordingEnabled: enabled });
  }

  async function handleRenameRelease(oldRelease: string, nextRelease: string) {
    setActionError("");
    await renameRelease(oldRelease, nextRelease, {
      renameCatalog: guides.some((guide) => guide.release === oldRelease && !guide.local),
    });
    const [loaded, loadedReleases] = await Promise.all([
      loadGuideCatalog().catch(() => null),
      listCatalogReleases(),
    ]);
    if (loaded) setGuides(loaded);
    setCatalogReleases(loadedReleases);
  }

  async function handleDeleteRelease(release: string) {
    const hasCatalog =
      guides.some((guide) => guide.release === release && !guide.local) ||
      catalogReleases.includes(release) ||
      (await listCatalogReleases()).includes(release);
    const message = hasCatalog
      ? `Delete release "${release}" and every guide in guides/releases/${release}? This cannot be undone.`
      : `Delete release "${release}" and its locally imported guides from your browser library?`;
    if (!window.confirm(message)) return;
    setActionError("");
    try {
      await deleteRelease(release, { deleteCatalog: hasCatalog });
      const [loaded, loadedReleases] = await Promise.all([
        loadGuideCatalog().catch(() => null),
        listCatalogReleases(),
      ]);
      if (loaded) setGuides(loaded);
      setCatalogReleases(loadedReleases);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not delete this release.");
    }
  }

  async function handleConnectRepo() {
    setConnectingRepo(true);
    try {
      setViewerNotice(await connectRepoFolder());
    } finally {
      setConnectingRepo(false);
    }
  }

  const releaseGroups = guides.reduce((groups, guide) => {
    const current = groups.get(guide.release) ?? [];
    current.push(guide);
    groups.set(guide.release, current);
    return groups;
  }, new Map<string, GuideSummary[]>());
  for (const release of catalogReleases) {
    if (!releaseGroups.has(release)) releaseGroups.set(release, []);
  }
  const releases = Array.from(releaseGroups).sort(([a], [b]) => b.localeCompare(a));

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
          {canAuthor ? (
            <CreateReleaseControl
              onCreated={(release) => navigate(`/releases/${encodeURIComponent(release)}`)}
            />
          ) : null}
          {canAuthor ? (
            <Link className="btn btn-primary" to="/record">
              ● Record a guide
            </Link>
          ) : null}
          {canAuthor ? (
            <Link className="btn btn-secondary" to="/editor">
              Import YAML
            </Link>
          ) : null}
          <Link className="btn btn-secondary" to="/evidence">
            Evidence
          </Link>
          <Link className="btn btn-secondary" to="/license">
            License
          </Link>
          {canAuthor ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={connectingRepo}
              onClick={() => void handleConnectRepo()}
            >
              {connectingRepo
                ? "Connecting…"
                : repoStatus.connected
                  ? "Change repo folder"
                  : "Connect repo folder"}
            </button>
          ) : null}
          {canAuthor ? (
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={recordingEnabled}
                onChange={(event) => toggleRecording(event.target.checked)}
              />
              <span>Allow recording</span>
            </label>
          ) : null}
        </div>
      </header>

      {actionError ? <p className="form-error">{actionError}</p> : null}
      {state === "loading" ? <p className="hint">Loading guides&hellip;</p> : null}
      {state === "error" ? (
        <div className="error-card">
          <h2>Unable to load guides</h2>
          <p>
            Check that the guide catalog is available at <code>/guides/index.json</code>
            {canAuthor ? ", or import a guide YAML." : "."}
          </p>
        </div>
      ) : null}
      {state === "ready" && releases.length === 0 ? (
        <p className="hint">
          {canAuthor ? (
            <>
              No guides are available. <Link to="/editor">Import a recorded YAML guide</Link> to get started.
            </>
          ) : (
            "No guides are available for this environment."
          )}
        </p>
      ) : null}
      <div className="guide-list">
        {releases.map(([release, releaseGuides]) => {
          const failing = releaseGuides.filter(
            (guide) => health.get(healthKey(guide.release, guide.id))?.lastStatus === "failed",
          ).length;
          return (
            <div className="guide-list-row" key={release}>
              <Link className="guide-list-item" to={`/releases/${release}`}>
                <div>
                  <h2>{release}</h2>
                  <p>
                    {releaseGuides.length} guides · {new Set(releaseGuides.map((guide) => guide.application)).size} applications
                    {failing > 0 ? ` · ${failing} failing` : ""}
                  </p>
                </div>
                <span>View guides →</span>
              </Link>
              {canAuthor ? (
                <>
                  <RenameReleaseControl
                    release={release}
                    compact
                    onRename={(nextRelease) => handleRenameRelease(release, nextRelease)}
                  />
                  <button
                    type="button"
                    className="link-button run-action-danger"
                    onClick={() => void handleDeleteRelease(release)}
                  >
                    Delete release
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
