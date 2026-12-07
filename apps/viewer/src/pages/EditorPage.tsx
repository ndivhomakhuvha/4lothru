import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { GuideSchema } from "@4lothru/guide-schema";
import { apiFetch } from "../cloud";

const NEW_GUIDE = {
  id: "NEW-GUIDE",
  title: "New guide",
  application: "demo-bank",
  release: "2026.08.26",
  start: { url: "http://localhost:3001/" },
  steps: [
    {
      id: "verify",
      action: "verify",
      target: { text: "Ready" },
      instruction: "Verify that the page is ready.",
    },
  ],
};

export default function EditorPage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const navigate = useNavigate();
  const [text, setText] = useState(JSON.stringify(NEW_GUIDE, null, 2));
  const [visibility, setVisibility] = useState<"workspace" | "private">("workspace");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!release || !guideId) return;
    setBusy(true);
    Promise.all([
      apiFetch(`/api/guides/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}`),
      apiFetch("/api/guides"),
    ])
      .then(async ([guideResponse, catalogResponse]) => {
        if (!guideResponse.ok) throw new Error(`Guide load failed with ${guideResponse.status}.`);
        const guide = await guideResponse.json();
        setText(JSON.stringify(guide, null, 2));
        if (catalogResponse.ok) {
          const catalog = (await catalogResponse.json()) as Array<{ id: string; release: string; visibility?: string }>;
          const entry = catalog.find((item) => item.id === guideId && item.release === release);
          if (entry?.visibility === "private") setVisibility("private");
        }
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load the guide."))
      .finally(() => setBusy(false));
  }, [release, guideId]);

  async function save() {
    setError("");
    setNotice("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("The guide must be valid JSON.");
      return;
    }

    const result = GuideSchema.safeParse(parsed);
    if (!result.success) {
      setError(result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"));
      return;
    }

    setBusy(true);
    try {
      const response = await apiFetch(
        `/api/guides/${encodeURIComponent(result.data.release)}/${encodeURIComponent(result.data.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guide: result.data, visibility }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Save failed with ${response.status}.`);
      }
      setNotice("Guide saved.");
      navigate(`/g/${encodeURIComponent(result.data.release)}/${encodeURIComponent(result.data.id)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the guide.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!release || !guideId || !window.confirm("Delete this hosted guide?")) return;
    setBusy(true);
    try {
      const response = await apiFetch(
        `/api/guides/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}`,
        { method: "DELETE" },
      );
      if (!response.ok && response.status !== 204) throw new Error(`Delete failed with ${response.status}.`);
      navigate(`/releases/${encodeURIComponent(release)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the guide.");
      setBusy(false);
    }
  }

  return (
    <div className="guide-card editor-card">
      <Link className="back-link" to={release ? `/releases/${release}` : "/"}>
        ← Back
      </Link>
      <h1>{guideId ? "Edit guide" : "New guide"}</h1>
      <p className="hint">
        Edit the guide JSON, choose who can see it, and save. The server validates the schema before storing it.
      </p>

      <label className="editor-label">
        Visibility
        <select
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as "workspace" | "private")}
        >
          <option value="workspace">Everyone in the workspace</option>
          <option value="private">Only me and workspace admins</option>
        </select>
      </label>

      <textarea
        className="editor-textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
      />

      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      <div className="editor-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save guide"}
        </button>
        {guideId ? (
          <button type="button" className="link-button" disabled={busy} onClick={() => void remove()}>
            Delete guide
          </button>
        ) : null}
      </div>
    </div>
  );
}
