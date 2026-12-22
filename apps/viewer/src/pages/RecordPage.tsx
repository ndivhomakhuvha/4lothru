import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GuideSchema, stringifyGuideYaml, type Guide } from "@4lothru/guide-schema";
import { persistGuide } from "../repo";
import { downloadFile } from "../evidence-report";
import { loadGuideCatalog } from "../catalog";
import { listCatalogReleases } from "../guide-admin";
import { loadViewerAppConfig } from "../app-config";
import { viewerBaseUrl } from "../runtime";

interface RecordedTarget {
  testId?: string;
  role?: string;
  name?: string;
  label?: string;
  text?: string;
  selector?: string;
}

interface RecordedStep {
  id: string;
  action: string;
  target?: RecordedTarget;
  value?: string;
  instruction: string;
}

interface RecordingPayload {
  id: string;
  title: string;
  application: string;
  release: string;
  feature?: string;
  ticket?: { id?: string; url?: string; label?: string; system?: string };
  start: { url: string };
  steps: RecordedStep[];
}

function targetSummary(target?: RecordedTarget): string {
  if (!target) return "";
  if (target.testId) return `testId: ${target.testId}`;
  if (target.label) return `label: ${target.label}`;
  if (target.role && target.name) return `${target.role}: ${target.name}`;
  if (target.text) return `text: ${target.text}`;
  if (target.selector) return target.selector;
  return "";
}

export default function RecordPage() {
  const [startUrl, setStartUrl] = useState("");
  const [id, setId] = useState("RECORDED-GUIDE");
  const [title, setTitle] = useState("Recorded guide");
  const [application, setApplication] = useState("");
  const [release, setRelease] = useState("");
  const [releases, setReleases] = useState<string[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [feature, setFeature] = useState("Payments");
  const [ticketId, setTicketId] = useState("");
  const [ticketUrl, setTicketUrl] = useState("");
  const [readyFirst, setReadyFirst] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recorderState, setRecorderState] = useState<"recording" | "paused" | "stopped">("recording");
  const [connected, setConnected] = useState(false);
  const [popup, setPopup] = useState<Window | null>(null);
  const [draft, setDraft] = useState<RecordingPayload | null>(null);
  const [saved, setSaved] = useState<Guide | null>(null);
  const [error, setError] = useState("");
  const [connectionHint, setConnectionHint] = useState("");
  const [injectCopied, setInjectCopied] = useState(false);
  const [notice, setNotice] = useState("");

  const targetOriginRef = useRef("");
  const draftRef = useRef<RecordingPayload | null>(null);
  const savedRef = useRef<Guide | null>(null);
  const savedSignatureRef = useRef("");
  const popupRef = useRef<Window | null>(null);

  savedRef.current = saved;
  draftRef.current = draft;
  popupRef.current = popup;

  useEffect(() => {
    let cancelled = false;
    void loadViewerAppConfig().then((config) => {
      if (cancelled) return;
      setApplication(config.application);
      setStartUrl(config.baseUrl);
      setConfigLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadReleases = async () => {
      const [guides, catalogReleases] = await Promise.all([
        loadGuideCatalog().catch(() => []),
        listCatalogReleases().catch(() => []),
      ]);
      if (cancelled) return;
      const names = new Set<string>();
      for (const name of catalogReleases) {
        if (name.trim()) names.add(name.trim());
      }
      for (const guide of guides) {
        if (guide.release.trim()) names.add(guide.release.trim());
      }
      const sorted = [...names].sort((a, b) => b.localeCompare(a));
      setReleases(sorted);
      setRelease((current) => (current && sorted.includes(current) ? current : sorted[0] ?? ""));
      setLoadingReleases(false);
    };
    void loadReleases();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveRecording = useCallback((incoming: RecordingPayload) => {
    const signature = JSON.stringify(incoming);
    if (savedSignatureRef.current === signature) return;
    const parsed = GuideSchema.safeParse({ ...incoming, feature: incoming.feature || undefined, status: "active" });
    if (!parsed.success) {
      setError(
        `The recording could not be saved as a guide:\n${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("\n")}`,
      );
      return;
    }
    savedSignatureRef.current = signature;
    setSaved(parsed.data);
    setRecording(false);
    setPopup(null);
    void persistGuide(parsed.data).then((result) => {
      setNotice(result.notice);
    });
  }, []);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (targetOriginRef.current && event.origin !== targetOriginRef.current) return;
      const data = event.data as { type?: unknown; state?: unknown; recording?: unknown } | null;
      if (!data || data.type !== "4lothru:recording") return;
      if (!data.recording || typeof data.recording !== "object") return;
      const incoming = data.recording as RecordingPayload;
      setConnected(true);
      setConnectionHint("");
      setDraft(incoming);
      if (data.state === "recording" || data.state === "paused" || data.state === "stopped") {
        setRecorderState(data.state);
      }
      if (data.state === "stopped") {
        saveRecording(incoming);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [saveRecording]);

  useEffect(() => {
    if (!recording || connected) return;
    const timer = window.setTimeout(() => {
      if (savedRef.current || !popupRef.current || popupRef.current.closed) return;
      setConnectionHint(
        "The application opened, but 4lothru did not start recording there. " +
          "The target app must load the 4lothru SDK and call Trail.init() at startup. " +
          "For the bundled demo app use http://localhost:3001/payments/new and restart pnpm dev after rebuilding. " +
          "If your app redirects to another origin, open that exact application origin instead.",
      );
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [recording, connected]);

  useEffect(() => {
    if (!popup) return;
    const timer = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(timer);
      setPopup(null);
      setRecording(false);
      setConnected(false);
      const latest = draftRef.current;
      if (latest && !savedRef.current && latest.steps.length > 0) {
        saveRecording(latest);
      }
    }, 400);
    return () => window.clearInterval(timer);
  }, [popup, saveRecording]);

  function openRecorder() {
    setError("");
    setNotice("");
    setConnectionHint("");
    setConnected(false);
    setSaved(null);
    savedSignatureRef.current = "";

    let start: URL;
    try {
      start = new URL(startUrl.trim());
    } catch {
      setError("Enter a valid application URL (for example http://localhost:3001/payments/new).");
      return;
    }
    if (start.protocol !== "http:" && start.protocol !== "https:") {
      setError("The application URL must start with http:// or https://.");
      return;
    }
    if (!id.trim() || !title.trim() || !application.trim()) {
      setError("Guide id, title, and application are required.");
      return;
    }
    if (releases.length === 0 || !release.trim()) {
      setError("No releases are available yet. Create a release first, then record a guide.");
      return;
    }

    const recordUrl = new URL(start.toString());
    recordUrl.searchParams.set("record", "1");
    recordUrl.searchParams.set("recordId", id.trim());
    recordUrl.searchParams.set("recordTitle", title.trim());
    recordUrl.searchParams.set("recordApplication", application.trim());
    recordUrl.searchParams.set("recordRelease", release.trim());
    if (feature.trim()) recordUrl.searchParams.set("recordFeature", feature.trim());
    if (ticketId.trim()) recordUrl.searchParams.set("recordTicketId", ticketId.trim());
    if (ticketUrl.trim()) {
      if (!/^https?:\/\//i.test(ticketUrl.trim())) {
        setError("The ticket link must start with http:// or https://.");
        return;
      }
      recordUrl.searchParams.set("recordTicketUrl", ticketUrl.trim());
    }
    if (readyFirst) recordUrl.searchParams.set("recordReady", "1");
    recordUrl.searchParams.set("recordStart", start.toString());
    recordUrl.searchParams.set("viewer", viewerBaseUrl());

    targetOriginRef.current = start.origin;
    const opened = window.open(recordUrl.toString(), "_blank");
    if (!opened) {
      setError("The browser blocked the new tab. Allow popups for the viewer and try again.");
      return;
    }
    setPopup(opened);
    setDraft(null);
    setRecording(true);
    setConnected(false);
    setRecorderState(readyFirst ? "paused" : "recording");
  }

  function requestStart() {
    popupRef.current?.postMessage({ type: "4lothru:record-start" }, targetOriginRef.current || "*");
  }

  function requestStop() {
    popupRef.current?.postMessage({ type: "4lothru:record-stop" }, targetOriginRef.current || "*");
  }

  function downloadSaved() {
    if (!saved) return;
    downloadFile(`${saved.id}.yaml`, stringifyGuideYaml(saved), "text/yaml");
  }

  function recorderOptionsForInjection() {
    const ticket =
      ticketId.trim() || ticketUrl.trim()
        ? {
            ...(ticketId.trim() ? { id: ticketId.trim() } : {}),
            ...(ticketUrl.trim() ? { url: ticketUrl.trim() } : {}),
          }
        : undefined;
    return {
      id: id.trim() || "RECORDED-GUIDE",
      title: title.trim() || "Recorded guide",
      application: application.trim() || "my-app",
      release: release.trim() || "recorded",
      ...(feature.trim() ? { feature: feature.trim() } : {}),
      ...(ticket ? { ticket } : {}),
      startUrl: startUrl.trim() || window.location.href,
      viewerOrigin: window.location.origin,
      startPaused: true,
    };
  }

  function injectionScript(): string {
    const options = JSON.stringify(recorderOptionsForInjection());
    const scriptUrl = `${window.location.origin}/sdk.global.js`;
    return `(function(){var opts=${options};function run(){if(!window.TrailSDK){alert("4lothru SDK did not load");return;}if(window.__trailRecordingSession){alert("4lothru recording is already active");return;}window.__trailRecordingSession=window.TrailSDK.startRecordingSession(opts);}if(window.TrailSDK){run();return;}var s=document.createElement("script");s.src=${JSON.stringify(scriptUrl)};s.onload=run;s.onerror=function(){alert("Could not load the 4lothru recorder from ${scriptUrl}");};document.head.appendChild(s);})();`;
  }

  async function copyInjectionScript() {
    const script = injectionScript();
    try {
      await navigator.clipboard.writeText(script);
    } catch {
      window.prompt("Copy this script and run it in your application tab's DevTools console", script);
    }
    setInjectCopied(true);
    window.setTimeout(() => setInjectCopied(false), 2000);
  }

  const stepCount = draft?.steps.length ?? 0;
  const bookmarkletHref = `javascript:${encodeURIComponent(injectionScript())}`;

  return (
    <div className="catalog-page record-page">
      <Link className="back-link" to="/">← All releases</Link>
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Recorder</p>
          <h1>Record a guide in your application</h1>
          <p className="hint">
            Tell us where the application lives, open it, and perform the steps for the feature. Every click,
            input, and select is captured automatically and saved as a guide in your browser library — no manual
            authoring. The application must include <code>Trail.init()</code> from the 4lothru SDK.
          </p>
        </div>
      </header>

      {!loadingReleases && releases.length === 0 ? (
        <div className="notice notice-superseded">
          No releases are available yet. <Link to="/">Create a release</Link> first, then come back to record a
          guide.
        </div>
      ) : null}

      <div className="record-form">
        <label className="record-field record-field-wide">
          Application start URL
          <input
            type="url"
            value={startUrl}
            onChange={(event) => setStartUrl(event.target.value)}
            disabled={recording}
            placeholder="http://localhost:3001/payments/new"
          />
        </label>
        <label className="record-field">
          Guide ID
          <input value={id} onChange={(event) => setId(event.target.value)} disabled={recording} />
        </label>
        <label className="record-field">
          Title
          <input value={title} onChange={(event) => setTitle(event.target.value)} disabled={recording} />
        </label>
        <label className="record-field">
          Application name
          <input value={application} onChange={(event) => setApplication(event.target.value)} disabled={recording} />
        </label>
        <label className="record-field">
          Release
          <select
            value={release}
            onChange={(event) => setRelease(event.target.value)}
            disabled={recording || loadingReleases || releases.length === 0}
          >
            {loadingReleases ? <option value="">Loading releases…</option> : null}
            {!loadingReleases && releases.length === 0 ? <option value="">No releases available</option> : null}
            {releases.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="record-field">
          Feature (optional)
          <input value={feature} onChange={(event) => setFeature(event.target.value)} disabled={recording} />
        </label>
        <label className="record-field">
          Ticket ID (optional)
          <input value={ticketId} onChange={(event) => setTicketId(event.target.value)} disabled={recording} />
        </label>
        <label className="record-field record-field-wide">
          Ticket link (optional)
          <input
            type="url"
            value={ticketUrl}
            onChange={(event) => setTicketUrl(event.target.value)}
            disabled={recording}
            placeholder="https://jira.example.com/browse/PAY-1245"
          />
        </label>
        <label className="record-checkbox record-field-wide">
          <input
            type="checkbox"
            checked={readyFirst}
            onChange={(event) => setReadyFirst(event.target.checked)}
            disabled={recording}
          />
          <span>
            Let me log in / set up first — open the app ready to record and only capture steps after I press
            <strong> Start recording</strong> in the app bar (the guide will start at the page where recording begins).
          </span>
        </label>
      </div>

      <div className="editor-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={openRecorder}
          disabled={recording || loadingReleases || !configLoaded || releases.length === 0}
        >
          {recording ? "Recording in application…" : saved ? "Record another guide" : "Open application & record"}
        </button>
        {recording ? (
          <>
            {connected && recorderState === "paused" ? (
              <button type="button" className="btn btn-primary" onClick={requestStart}>
                Start recording
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary" onClick={requestStop}>
              Stop &amp; save
            </button>
          </>
        ) : null}
        {saved ? (
          <>
            <Link className="btn btn-secondary" to={`/g/${encodeURIComponent(saved.release)}/${encodeURIComponent(saved.id)}`}>
              Open saved guide
            </Link>
            <Link
              className="btn btn-secondary"
              to={`/editor/${encodeURIComponent(saved.release)}/${encodeURIComponent(saved.id)}`}
            >
              Edit YAML
            </Link>
            <button type="button" className="btn btn-secondary" onClick={downloadSaved}>
              Download YAML
            </button>
          </>
        ) : null}
      </div>

      {error ? <p className="form-error">{error}</p> : null}
      {connectionHint ? (
        <div className="notice notice-archived">
          <strong>Recorder not detected in the application tab.</strong>
          <p>{connectionHint}</p>
          <p>
            <strong>Option A — install the SDK in your app:</strong>
          </p>
          <pre className="command-block"><code>{`import { Trail } from "4lothru";\n\nTrail.init();`}</code></pre>
          <p>
            <strong>Option B — inject the recorder without changing your app:</strong> switch to the application
            tab, open the browser DevTools console, and paste the copied recorder script. Or drag this bookmarklet
            to your bookmarks bar and click it on the application tab:
          </p>
          <div className="editor-actions">
            <button type="button" className="btn btn-secondary" onClick={() => void copyInjectionScript()}>
              {injectCopied ? "Recorder script copied" : "Copy recorder script"}
            </button>
            <a
              className="btn btn-secondary"
              href={bookmarkletHref}
              draggable
              onClick={(event) => event.preventDefault()}
              title="Drag this to your bookmarks bar, then click it in the application tab"
            >
              Record this app (bookmarklet)
            </a>
          </div>
          <p className="hint">
            The script loads the 4lothru SDK bundle from <code>{window.location.origin}/sdk.global.js</code> and
            starts the same floating recorder bar. Some sites with a strict Content-Security-Policy may block
            bookmarklets — use Option A there.
          </p>
        </div>
      ) : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      {recording || draft ? (
        <section className="record-live">
          <div className="record-live-header">
            <div>
              <h2>Live recording</h2>
              <p className="hint">
                {recording
                  ? connected
                    ? recorderState === "paused"
                      ? "Recorder ready. Log in or navigate in the application tab, then press Start recording in the app bar (or here)."
                      : "Recorder connected. Perform the steps in the application tab — they appear here as you work."
                    : "Waiting for the recorder inside the application…"
                  : "Recording finished."}
                {draft?.id ? ` Guide: ${draft.id} · ${stepCount} step(s).` : ""}
              </p>
            </div>
            {recording ? (
              <span className={`health-badge ${connected ? "health-running" : "health-none"}`}>
                {!connected ? "Waiting for app" : recorderState === "paused" ? "Ready to record" : "Recording"}
              </span>
            ) : null}
          </div>
          {stepCount === 0 ? (
            <p className="hint">No steps recorded yet — click, type, or choose an option in the application.</p>
          ) : (
            <div className="record-steps">
              {draft!.steps.map((step, index) => (
                <div className="record-step" key={`${step.id}-${index}`}>
                  <div className="record-step-title">
                    <strong>{index + 1}. {step.action}</strong>
                    <code>{step.id}</code>
                  </div>
                  <p>{step.instruction}</p>
                  {step.target ? <p className="hint">Target: {targetSummary(step.target)}</p> : null}
                  {step.value ? <p className="hint">Value: {step.value}</p> : null}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
