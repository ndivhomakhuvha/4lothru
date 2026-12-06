import { BrowserRouter, Route, Routes } from "react-router-dom";
import HomePage from "./pages/HomePage";
import GuidePage from "./pages/GuidePage";
import ReleasePage from "./pages/ReleasePage";
import RunsPage from "./pages/RunsPage";
import RunPage from "./pages/RunPage";

export default function App() {
  return (
    <BrowserRouter>
      <div className="page">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/releases/:release" element={<ReleasePage />} />
          <Route path="/g/:release/:guideId" element={<GuidePage />} />
          <Route path="/g/:release/:guideId/runs" element={<RunsPage />} />
          <Route path="/runs/:runId" element={<RunPage />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
