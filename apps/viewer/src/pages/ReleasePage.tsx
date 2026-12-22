import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { groupGuidesByFeature, loadGuideCatalog } from "../catalog";
import { healthKey, healthMap, loadGuideHealth, type GuideHealth } from "../health";
import { GuideStatusBadge } from "../components/GuideBadges";
import RenameReleaseControl from "../components/RenameReleaseControl";
import { deleteRelease, listCatalogReleases, renameRelease } from "../guide-admin";
import { loadSettings, saveSettings } from "../settings";
import { canAuthorLocally } from "../runtime";

export default function ReleasePage() {
  const { release } = useParams<{ release: string }>();
  const navigate = useNavigate();
  const canAuthor = canAuthorLocally();
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [catalogReleases, setCatalogReleases] = useState<string[]>([]);
  const [health, setHealth] = useState<Map<string, GuideHealth>>(new Map());
  const [recordingEnabled, setRecordingEnabled] = useState(() => loadSettings().recordingEnabled);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [deletingRelease, setDeletingRelease] = useState(false);
  const [releaseActionError, setReleaseActionError] = useState("");

  useEffect(() => {
    void loadGuideCatalog()
      .then((loaded) => {
        setGuides(loaded);
        setState("ready");
      })
      .catch(() => setState("error"));
    void listCatalogReleases().then(setCatalogReleases);
    void loadGuideHealth().then((entries) => setHealth(healthMap(entries)));
  }, []);

  const releaseGuides = useMemo(
    () => guides.filter((guide) => guide.release === release),
    [guides, release],
  );
  const features = useMemo(() => groupGuidesByFeature(releaseGuides), [releaseGuides]);

  function toggleRecording(enabled: boolean) {
    setRecordingEnabled(enabled);
    saveSettings({ recordingEnabled: enabled });
  }

  async function handleRenameRelease(nextRelease: string) {
    if (!release) return;
    setReleaseActionError("");
    await renameRelease(release, nextRelease, {
      renameCatalog:
        releaseGuides.some((guide) => !guide.local) || catalogReleases.includes(release),
    });
    const [loaded, loadedReleases] = await Promise.all([
      loadGuideCatalog().catch(() => null),
      listCatalogReleases(),
    ]);
    if (loaded) setGuides(loaded);
    setCatalogReleases(loadedReleases);
    navigate(`/releases/${encodeURIComponent(nextRelease.trim())}`, { replace: true });
  }

  async function handleDeleteRelease() {
    if (!release) return;
    const hasCatalog =
      releaseGuides.some((guide) => !guide.local) ||
      catalogReleases.includes(release) ||
      (await listCatalogReleases()).includes(release);
    const message = hasCatalog
      ? `Delete release "${release}" and every guide in guides/releases/${release}? This cannot be undone.`
      : `Delete release "${release}" and its locally imported guides from your browser library?`;
    if (!window.confirm(message)) return;
    setReleaseActionError("");
    setDeletingRelease(true);
    try {
      await deleteRelease(release, { deleteCatalog: hasCatalog });
      navigate("/");
    } catch (cause) {
      setReleaseActionError(cause instanceof Error ? cause.message : "Could not delete this release.");
      setDeletingRelease(false);
    }
  }

  if (state === "loading") return <p className="hint">Loading guides&hellip;</p>;
  if (state === "error") {
    return (
      <div className="error-card">
        <h1>Unable to load guides</h1>
        <p>Check that the guide catalog is available at <code>/guides/index.json</code>.</p>
      </div>
    );
  }

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <div>
          <Link className="back-link" to="/">← All releases</Link>
          {canAuthor ? (
            <>
              <Link className="back-link" to="/record">● Record a guide</Link>
              <Link className="back-link" to="/editor">Import YAML</Link>
            </>
          ) : null}
          <p className="eyebrow">Release</p>
          <h1>{release}</h1>
          <p className="hint">Select a feature to open its testing scenarios.</p>
          {release && canAuthor ? (
            <div className="release-admin-actions">
              <RenameReleaseControl release={release} onRename={handleRenameRelease} />
              <button
                type="button"
                className="btn btn-secondary release-delete-button"
                onClick={() => void handleDeleteRelease()}
                disabled={deletingRelease}
              >
                {deletingRelease ? "Deleting…" : "Delete release"}
              </button>
              {releaseActionError ? <p className="form-error">{releaseActionError}</p> : null}
            </div>
          ) : null}
        </div>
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
      </header>

      {features.length === 0 ? <p className="hint">No features are available in this release.</p> : null}
      <div className="guide-list">
        {features.map((feature) => {
          const failing = feature.guides.filter(
            (guide) => health.get(healthKey(guide.release, guide.id))?.lastStatus === "failed",
          ).length;
          return (
            <Link
              className="guide-list-item"
              to={`/releases/${encodeURIComponent(release ?? "")}/features/${encodeURIComponent(feature.name)}`}
              key={feature.name}
            >
              <div>
                <h2>{feature.name}</h2>
                <p className="guide-meta">
                  <span>
                    {feature.guides.length} scenario{feature.guides.length === 1 ? "" : "s"}
                    {failing > 0 ? ` · ${failing} failing` : ""}
                  </span>
                  <GuideStatusBadge status={feature.guides[0]?.status ?? "active"} />
                </p>
              </div>
              <span>View scenarios →</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
