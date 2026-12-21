import { useState } from "react";
import { createRelease } from "../guide-admin";

export default function CreateReleaseControl({
  onCreated,
}: {
  onCreated: (release: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError("");
    setSaving(true);
    try {
      const release = await createRelease(draft);
      setCreating(false);
      setDraft("");
      onCreated(release);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this release.");
    } finally {
      setSaving(false);
    }
  }

  if (!creating) {
    return (
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          setDraft("");
          setError("");
          setCreating(true);
        }}
      >
        Create release
      </button>
    );
  }

  return (
    <form
      className="release-rename-form create-release-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="e.g. 2026.10.01"
        aria-label="Release name"
        autoFocus
        disabled={saving}
      />
      <button type="submit" className="btn btn-secondary" disabled={saving}>
        {saving ? "Creating…" : "Create"}
      </button>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={saving}
        onClick={() => {
          setCreating(false);
          setError("");
        }}
      >
        Cancel
      </button>
      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}
