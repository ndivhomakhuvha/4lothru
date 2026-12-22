import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { GuideSummary } from "../catalog";
import { groupGuidesByFeature, loadGuideCatalog } from "../catalog";
import { healthKey, healthMap, loadGuideHealth, type GuideHealth } from "../health";
import { GuideHealthBadge, GuideStatusBadge } from "../components/GuideBadges";

export default function FeaturePage() {
  const { release, feature } = useParams<{ release: string; feature: string }>();
  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [health, setHealth] = useState<Map<string, GuideHealth>>(new Map());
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

  const featureGuides = useMemo(() => {
    if (!release || !feature) return [];
    const grouped = groupGuidesByFeature(guides.filter((guide) => guide.release === release));
    return grouped.find((group) => group.name === feature)?.guides ?? [];
  }, [guides, release, feature]);

  if (state === "loading") return <p className="hint">Loading scenarios&hellip;</p>;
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
          <Link className="back-link" to={`/releases/${encodeURIComponent(release ?? "")}`}>← Back to release</Link>
          <p className="eyebrow">Feature</p>
          <h1>{feature}</h1>
          <p className="hint">
            {release} · {featureGuides.length} scenario{featureGuides.length === 1 ? "" : "s"}
          </p>
        </div>
      </header>

      {featureGuides.length === 0 ? <p className="hint">No scenarios are available in this feature.</p> : null}
      <div className="guide-list">
        {featureGuides.map((guide) => (
          <Link className="guide-list-item" to={`/g/${guide.release}/${guide.id}`} key={guide.id}>
            <div>
              <h2>{guide.title}</h2>
              <p className="guide-meta">
                <span>
                  {guide.id} · {guide.application}
                  {guide.local ? " · imported" : ""}
                </span>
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
