import { useEffect, useState } from "react";
import {
  apiFetch,
  chooseWorkspace,
  connectWorkspaceDatabase,
  loadMe,
  loadWorkspaceDatabase,
  testWorkspaceDatabase,
  type CloudWorkspace,
  type WorkspaceDatabaseStatus,
} from "../cloud";

export default function SettingsPage() {
  const [workspace, setWorkspace] = useState<CloudWorkspace | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [database, setDatabase] = useState<WorkspaceDatabaseStatus | null>(null);
  const [databaseUrl, setDatabaseUrl] = useState("");
  const [databaseBusy, setDatabaseBusy] = useState("");
  const [databaseError, setDatabaseError] = useState("");
  const [databaseNotice, setDatabaseNotice] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const me = await loadMe();
        if (!me) throw new Error("Sign in to view workspace settings.");
        const current = chooseWorkspace(me);
        if (!current) throw new Error("Create a workspace before continuing.");
        if (!cancelled) setWorkspace(current);

        const response = await apiFetch(`/api/workspaces/${encodeURIComponent(current.id)}/key`);
        const body = (await response.json().catch(() => ({}))) as { apiKey?: string; error?: string };
        if (!response.ok) {
          throw new Error(body.error ?? `Could not load the API key (${response.status}).`);
        }
        if (!cancelled) setApiKey(body.apiKey ?? "");

        const databaseStatus = await loadWorkspaceDatabase(current.id);
        if (!cancelled) setDatabase(databaseStatus);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load workspace settings.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function copyKey() {
    setNotice("");
    try {
      await navigator.clipboard.writeText(apiKey);
      setNotice("API key copied.");
    } catch {
      setNotice("Copy failed. Reveal the key and copy it manually.");
    }
  }

  async function testDatabase() {
    if (!workspace) return;
    setDatabaseBusy("test");
    setDatabaseError("");
    setDatabaseNotice("");
    try {
      await testWorkspaceDatabase(workspace.id, databaseUrl);
      setDatabaseNotice("Connection successful. No data has been moved yet.");
    } catch (cause) {
      setDatabaseError(cause instanceof Error ? cause.message : "Could not connect to the database.");
    } finally {
      setDatabaseBusy("");
    }
  }

  async function connectDatabase() {
    if (!workspace) return;
    setDatabaseBusy("connect");
    setDatabaseError("");
    setDatabaseNotice("");
    try {
      const status = await connectWorkspaceDatabase(workspace.id, databaseUrl);
      setDatabase(status);
      setDatabaseUrl("");
      setDatabaseNotice("Database connected. Existing guides and runs were copied and removed from the control database.");
    } catch (cause) {
      setDatabaseError(cause instanceof Error ? cause.message : "Could not connect the database.");
    } finally {
      setDatabaseBusy("");
    }
  }

  if (loading) return <p className="hint">Loading workspace settings…</p>;

  if (error) {
    return (
      <div className="guide-card error-card">
        <h1>Unable to load settings</h1>
        <p>{error}</p>
      </div>
    );
  }

  if (!workspace) return null;

  const apiUrl = import.meta.env.VITE_CLOUD_API_URL || window.location.origin;

  return (
    <div className="settings-page">
      <div className="catalog-header">
        <div>
          <p className="eyebrow">Workspace settings</p>
          <h1>{workspace.name}</h1>
          <p className="hint">
            {workspace.plan} plan · {workspace.role}
          </p>
        </div>
      </div>

      <div className="guide-card">
        <h2>API key</h2>
        <p className="hint">
          Use this key with the CLI or CI to publish guides to this workspace. Only workspace owners and admins can
          see it.
        </p>

        <div className="key-row">
          <code className="key-value">{revealed ? apiKey : `4l_${"•".repeat(28)}`}</code>
          <button type="button" className="btn btn-secondary" onClick={() => setRevealed((value) => !value)}>
            {revealed ? "Hide" : "Reveal"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void copyKey()} disabled={!apiKey}>
            Copy
          </button>
        </div>
        {notice ? <p className="hint">{notice}</p> : null}

        <h2>Publish from a repository</h2>
        <p className="hint">
          Add the key to your environment, then publish every guide under <code>guides/releases/</code>.
        </p>
        <pre className="command-block">
          <code>{`GUIDE_CLOUD_API_URL=${apiUrl} \\
GUIDE_CLOUD_API_KEY=${revealed ? apiKey : "4l_..."} \\
npx 4lothru publish`}</code>
        </pre>

        <h2>Publish from CI</h2>
        <p className="hint">
          Add <code>GUIDE_CLOUD_API_KEY</code> as a GitHub Actions repository secret. The generated{" "}
          <code>.github/workflows/publish-guides.yml</code> publishes when <code>guides/releases/</code> changes on{" "}
          <code>main</code>.
        </p>
      </div>

      <div className="guide-card">
        <h2>Workspace database</h2>
        <p className="hint">
          Guides, runs, screenshots, and health data are stored in your own PostgreSQL database. The control plane
          keeps only accounts, teams, memberships, API keys, audit metadata, and an encrypted copy of this connection.
        </p>

        {database?.configured ? (
          <div className="database-status">
            <p>
              Status: <strong>{database.status}</strong>
            </p>
            <p className="hint">
              Schema: <code>{database.schemaName}</code>
              {database.lastCheckedAt ? ` · checked ${new Date(database.lastCheckedAt).toLocaleString()}` : ""}
            </p>
            {database.lastError ? <p className="form-error">{database.lastError}</p> : null}
          </div>
        ) : (
          <div className="database-form">
            <label className="editor-label">
              PostgreSQL connection string
              <input
                type="password"
                value={databaseUrl}
                onChange={(event) => setDatabaseUrl(event.target.value)}
                placeholder="postgres://user:password@host:5432/database"
                autoComplete="off"
              />
            </label>
            <div className="editor-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!databaseUrl || databaseBusy !== ""}
                onClick={() => void testDatabase()}
              >
                {databaseBusy === "test" ? "Testing…" : "Test connection"}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!databaseUrl || databaseBusy !== ""}
                onClick={() => void connectDatabase()}
              >
                {databaseBusy === "connect" ? "Connecting…" : "Connect database"}
              </button>
            </div>
            <p className="hint">
              The connection string is encrypted at rest and is never returned by the API. The database user needs
              permission to create a schema and tables.
            </p>
          </div>
        )}

        {databaseError ? <p className="form-error">{databaseError}</p> : null}
        {databaseNotice ? <div className="notice notice-superseded">{databaseNotice}</div> : null}
      </div>
    </div>
  );
}
