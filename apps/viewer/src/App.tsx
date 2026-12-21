import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { EvidenceRunSchema } from "@4lothru/guide-schema";
import { saveEvidenceRun } from "./evidence";
import { shareEvidenceRun } from "./shared-evidence";
import HomePage from "./pages/HomePage";
import GuidePage from "./pages/GuidePage";
import ReleasePage from "./pages/ReleasePage";
import EditorPage from "./pages/EditorPage";
import EvidencePage from "./pages/EvidencePage";
import SharedEvidencePage from "./pages/SharedEvidencePage";
import RecordPage from "./pages/RecordPage";

function ViewerRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/releases/:release" element={<ReleasePage />} />
      <Route path="/g/:release/:guideId" element={<GuidePage />} />
      <Route path="/g/:release/:guideId/evidence" element={<EvidencePage />} />
      <Route path="/evidence" element={<EvidencePage />} />
      <Route path="/shared-evidence" element={<SharedEvidencePage />} />
      <Route path="/shared-evidence/:release/:guideId" element={<SharedEvidencePage />} />
      <Route path="/shared-evidence/:release/:guideId/:runId" element={<SharedEvidencePage />} />
      <Route path="/record" element={<RecordPage />} />
      <Route path="/editor" element={<EditorPage />} />
      <Route path="/editor/:release/:guideId" element={<EditorPage />} />
    </Routes>
  );
}

export default function App() {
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
          await shareEvidenceRun(parsed.data).catch(() => undefined);
        }
        window.dispatchEvent(new Event("4lothru:evidence-updated"));
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <BrowserRouter>
      <div className="page">
        <ViewerRoutes />
      </div>
    </BrowserRouter>
  );
}
