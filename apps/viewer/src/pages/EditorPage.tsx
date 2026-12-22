import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { parseGuideJson, parseGuideYaml, stringifyGuideYaml, type Guide } from "@4lothru/guide-schema";
import { getLocalGuide } from "../library";
import { guideResourceUrl } from "../catalog";
import { deleteGuide } from "../guide-admin";
import { persistGuide } from "../repo";
import { setViewerNotice } from "../runtime";

const NEW_GUIDE: Guide = {
  id: "NEW-GUIDE",
  title: "New guide",
  application: "demo-bank",
  release: "2026.08.26",
  feature: "New feature",
  ticket: { id: "PAY-0000", url: "https://jira.example.com/browse/PAY-0000" },
  status: "active",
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

function parseGuideText(text: string): ReturnType<typeof parseGuideYaml> {
  return text.trim().startsWith("{") ? parseGuideJson(text) : parseGuideYaml(text);
}

export default function EditorPage() {
  const { release, guideId } = useParams<{ release: string; guideId: string }>();
  const navigate = useNavigate();
  const [text, setText] = useState(() => stringifyGuideYaml(NEW_GUIDE));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!release || !guideId) {
      return;
    }
    const local = getLocalGuide(release, guideId);
    if (local) {
      setText(stringifyGuideYaml(local));
      return;
    }
    setBusy(true);
    fetch(guideResourceUrl(release, guideId))
      .then(async (response) => {
        if (!response.ok) throw new Error("Guide not found in the static catalog.");
        const result = parseGuideJson(await response.text());
        if (!result.success) throw new Error("The catalog guide is invalid.");
        setText(stringifyGuideYaml(result.guide));
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load the guide."))
      .finally(() => setBusy(false));
  }, [release, guideId]);

  function parseEditorText(): Guide | null {
    setError("");
    setNotice("");
    const trimmed = text.trim();
    const result = parseGuideText(text);
    if (!result.success) {
      setError(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      return null;
    }
    return result.guide;
  }

  function validate() {
    const guide = parseEditorText();
    if (guide) setNotice(`Valid guide: ${guide.id} (${guide.steps.length} steps).`);
  }

  function importFile(file: File) {
    setError("");
    setNotice("");
    void file.text().then((content) => {
      setText(content);
      const result = parseGuideText(content);
      if (!result.success) {
        setError(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      } else {
        setNotice(`Loaded ${result.guide.id} — ${result.guide.title}.`);
      }
    });
  }

  async function save() {
    const guide = parseEditorText();
    if (!guide) return;
    const result = await persistGuide(guide);
    navigate(`/g/${encodeURIComponent(guide.release)}/${encodeURIComponent(guide.id)}`);
    // The guide page does not render this page's local notice, so expose the
    // save message on the global viewer notice bar.
    setViewerNotice(result.notice);
  }

  function download() {
    const guide = parseEditorText();
    if (!guide) return;
    const blob = new Blob([stringifyGuideYaml(guide)], { type: "text/yaml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${guide.id}.yaml`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`Downloaded ${guide.id}.yaml — share it with anyone to recreate this guide.`);
  }

  async function remove() {
    if (!release || !guideId) return;
    const isLocal = Boolean(getLocalGuide(release, guideId));
    const message = isLocal
      ? "Delete this imported guide from your browser library?"
      : "Delete this guide from the guide catalog? This removes its YAML file and cannot be undone.";
    if (!window.confirm(message)) return;
    setError("");
    setNotice("");
    try {
      await deleteGuide(release, guideId);
      navigate(`/releases/${encodeURIComponent(release)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the guide.");
    }
  }

  return (
    <div className="guide-card editor-card">
      <Link className="back-link" to={release ? `/releases/${release}` : "/"}>
        ← Back
      </Link>
      <h1>{guideId ? "Edit / export guide" : "Import or record a guide"}</h1>
      <p className="hint">
        Paste a YAML/JSON guide (for example one downloaded from the SDK recorder), or import a YAML file.
        Guides are validated with the schema and kept in this browser&apos;s local library — no server or
        database is required. Download the YAML to share it with anyone else.
      </p>

      <div className="editor-actions">
        <label className="btn btn-secondary file-button">
          Import YAML / JSON
          <input
            type="file"
            accept=".yaml,.yml,.json,application/json,text/yaml"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) importFile(file);
              event.target.value = "";
            }}
          />
        </label>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={validate}>
          Validate
        </button>
      </div>

      <textarea
        className="editor-textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
        aria-label="Guide YAML or JSON"
      />

      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      <div className="editor-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
          Save to browser library
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={download}>
          Download YAML
        </button>
        {release && guideId ? (
          <button
            type="button"
            className="link-button run-action-danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            Delete guide
          </button>
        ) : null}
      </div>
    </div>
  );
}
