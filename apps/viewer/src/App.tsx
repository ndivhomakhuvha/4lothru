import { useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { EvidenceRunSchema } from "@4lothru/guide-schema";
import { saveEvidenceRun } from "./evidence";
import { shareEvidenceRun } from "./shared-evidence";
import {
  canAuthorLocally,
  getViewerRuntime,
  markViewerReady,
  setViewerNotice,
  subscribeViewerNotice,
} from "./runtime";
import { initializeRepoConnection, persistEvidenceRun } from "./repo";
import HomePage from "./pages/HomePage";
import GuidePage from "./pages/GuidePage";
import ReleasePage from "./pages/ReleasePage";
import FeaturePage from "./pages/FeaturePage";
import EditorPage from "./pages/EditorPage";
import EvidencePage from "./pages/EvidencePage";
import SharedEvidencePage from "./pages/SharedEvidencePage";
import RecordPage from "./pages/RecordPage";
import LicensePage from "./pages/LicensePage";

function LocalOnly({ children }: { children: ReactNode }) {
  if (canAuthorLocally()) return <>{children}</>;
  return (
    <div className="catalog-page">
      <Link className="back-link" to="/">← All releases</Link>
      <div className="notice notice-superseded">
        Recording and importing guides is only available in local development. This deployed viewer is read-only.
      </div>
    </div>
  );
}

function ViewerRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/releases/:release" element={<ReleasePage />} />
      <Route path="/releases/:release/features/:feature" element={<FeaturePage />} />
      <Route path="/g/:release/:guideId" element={<GuidePage />} />
      <Route path="/g/:release/:guideId/evidence" element={<EvidencePage />} />
      <Route path="/evidence" element={<EvidencePage />} />
      <Route path="/shared-evidence" element={<SharedEvidencePage />} />
      <Route path="/shared-evidence/:release/:guideId" element={<SharedEvidencePage />} />
      <Route path="/shared-evidence/:release/:guideId/:runId" element={<SharedEvidencePage />} />
      <Route path="/s/:shortId" element={<SharedEvidencePage />} />
      <Route path="/license" element={<LicensePage />} />
      <Route path="/record" element={<LocalOnly><RecordPage /></LocalOnly>} />
      <Route path="/editor" element={<LocalOnly><EditorPage /></LocalOnly>} />
      <Route path="/editor/:release/:guideId" element={<LocalOnly><EditorPage /></LocalOnly>} />
    </Routes>
  );
}

function ViewerNotice() {
  const [notice, setNotice] = useState("");
  useEffect(() => subscribeViewerNotice(setNotice), []);
  if (!notice) return null;
  return (
    <div className="notice notice-superseded viewer-notice" role="status">
      {notice}
    </div>
  );
}

export function ViewerShell() {
  const location = useLocation();

  useEffect(() => {
    void initializeRepoConnection();
    if (location.pathname !== "/") markViewerReady();
  }, []);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const data = event.data as { type?: unknown; run?: unknown } | null;
      if (!data || data.type !== "4lothru:evidence") return;
      const raw =
        data.run && typeof data.run === "object"
          ? { ...(data.run as Record<string, unknown>), sourceOrigin: event.origin }
          : data.run;
      const parsed = EvidenceRunSchema.safeParse(raw);
      if (!parsed.success) return;
      void saveEvidenceRun(parsed.data).then(async () => {
        // Persist completed runs into the local shared-evidence folder too, so
        // copied run/guide evidence links keep working in a private window or
        // another browser without the original browser's IndexedDB.
        if (parsed.data.status !== "running") {
          const persisted = await persistEvidenceRun(parsed.data);
          if (!getViewerRuntime().embedded) {
            await shareEvidenceRun(parsed.data).catch(() => undefined);
          }
          if (persisted.writtenPath) setViewerNotice(persisted.notice);
          else if (persisted.notice && getViewerRuntime().embedded) setViewerNotice(persisted.notice);
        }
        window.dispatchEvent(new Event("4lothru:evidence-updated"));
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="page">
      <ViewerNotice />
      <ViewerRoutes />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ViewerShell />
    </BrowserRouter>
  );
}
