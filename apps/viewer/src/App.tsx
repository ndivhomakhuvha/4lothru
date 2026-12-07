import { BrowserRouter, Route, Routes } from "react-router-dom";
import CloudShell from "./CloudShell";
import { CLOUD_MODE } from "./cloud";
import BillingPage from "./pages/BillingPage";
import HomePage from "./pages/HomePage";
import GuidePage from "./pages/GuidePage";
import ReleasePage from "./pages/ReleasePage";
import RunsPage from "./pages/RunsPage";
import RunPage from "./pages/RunPage";
import MembersPage from "./pages/MembersPage";
import AuditPage from "./pages/AuditPage";
import InvitePage from "./pages/InvitePage";
import EditorPage from "./pages/EditorPage";
import SettingsPage from "./pages/SettingsPage";

function ViewerRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/releases/:release" element={<ReleasePage />} />
      <Route path="/g/:release/:guideId" element={<GuidePage />} />
      <Route path="/g/:release/:guideId/runs" element={<RunsPage />} />
      <Route path="/runs/:runId" element={<RunPage />} />
      <Route path="/billing" element={<BillingPage />} />
      <Route path="/members" element={<MembersPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/audit" element={<AuditPage />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/editor" element={<EditorPage />} />
      <Route path="/editor/:release/:guideId" element={<EditorPage />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="page">{CLOUD_MODE ? <CloudShell><ViewerRoutes /></CloudShell> : <ViewerRoutes />}</div>
    </BrowserRouter>
  );
}
