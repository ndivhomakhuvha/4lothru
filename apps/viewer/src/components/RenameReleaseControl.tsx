import { useState } from "react";

export default function RenameReleaseControl({
  release,
  onRename,
  compact = false,
}: {
  release: string;
  onRename: (newRelease: string) => Promise<void>;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(release);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setError("");
    setSaving(true);
    try {
      await onRename(draft);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename this release.");
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        className={compact ? "link-button" : "btn btn-secondary"}
        onClick={() => {
          setDraft(release);
          setError("");
          setEditing(true);
        }}
      >
        Rename release
      </button>
    );
  }

  return (
    <form
      className={`release-rename-form${compact ? " release-rename-form-compact" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        aria-label="Release name"
        autoFocus
        disabled={saving}
      />
      <button type="submit" className="btn btn-secondary" disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={saving}
        onClick={() => {
          setEditing(false);
          setError("");
        }}
      >
        Cancel
      </button>
      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}
