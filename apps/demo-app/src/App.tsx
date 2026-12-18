import { useEffect } from "react";
import type { ReactNode } from "react";
import { BrowserRouter, NavLink, Route, Routes } from "react-router-dom";
import { Trail, type RecordingHandle } from "4lothru";
import { useState } from "react";
import { guardOnce } from "./sdk-init";
import Dashboard from "./pages/Dashboard";
import Payments from "./pages/Payments";
import NewPayment from "./pages/NewPayment";
import PaymentSuccess from "./pages/PaymentSuccess";
import TransactionHistory from "./pages/TransactionHistory";
import AddBeneficiary from "./pages/AddBeneficiary";

function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">Demo Bank</div>
        <nav>
          <NavLink to="/" id="view-dashboard" end>
            Dashboard
          </NavLink>
          <NavLink to="/payments">Payments</NavLink>
          <NavLink to="/transactions">Transaction History</NavLink>
        </nav>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}

export default function App() {
  const recordingAllowed = new URLSearchParams(window.location.search).get("recording") === "1";
  const [recorder, setRecorder] = useState<RecordingHandle | null>(null);
  const [recordingSteps, setRecordingSteps] = useState(0);

  useEffect(() => {
    // No-op unless the page was opened with ?trail=&release= (see spec #14/#34).
    guardOnce(() => void Trail.init());
  }, []);

  function toggleRecording() {
    if (recorder) {
      const recording = recorder.stop();
      recorder.download();
      setRecorder(null);
      setRecordingSteps(recording.steps.length);
      return;
    }

    setRecorder(
      Trail.startRecording({
        id: "RECORDED-GUIDE",
        title: "Recorded demo guide",
        application: "demo-bank",
        release: "2026.08.26",
      }),
    );
    setRecordingSteps(0);
  }

  return (
    <BrowserRouter>
      <Layout>
        {recordingAllowed ? (
          <div className="recorder-bar" data-trail-recorder-ignore>
            <button type="button" className="btn" onClick={toggleRecording} data-trail-recorder-ignore>
              {recorder ? "Stop recording & download YAML" : "Start recording"}
            </button>
            {recorder ? <span>Recording {recordingSteps} steps…</span> : null}
            {!recorder && recordingSteps > 0 ? <span>Downloaded {recordingSteps} steps.</span> : null}
          </div>
        ) : null}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/payments/new" element={<NewPayment />} />
          <Route path="/payments/success" element={<PaymentSuccess />} />
          <Route path="/transactions" element={<TransactionHistory />} />
          <Route path="/beneficiaries/new" element={<AddBeneficiary />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
