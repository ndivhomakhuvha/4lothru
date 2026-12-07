import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  activeWorkspaceId,
  chooseWorkspace,
  loadMe,
  logout,
  setActiveWorkspaceId,
  type Me,
} from "./cloud";
import AuthPage from "./pages/AuthPage";

export default function CloudShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setMe(await loadMe());
      setError("");
    } catch (cause) {
      setMe(null);
      setError(cause instanceof Error ? cause.message : "Could not load your account.");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!me || me.workspaces.length === 0) return;
    const current = chooseWorkspace(me);
    if (current && activeWorkspaceId() !== current.id) setActiveWorkspaceId(current.id);
  }, [me]);

  if (me === undefined) return <p className="hint">Loading your workspace…</p>;
  if (me === null) {
    return (
      <>
        {error ? <p className="form-error">{error}</p> : null}
        <AuthPage onAuthenticated={() => void refresh()} />
      </>
    );
  }

  const workspace = chooseWorkspace(me);

  return (
    <div className="cloud-shell">
      <header className="cloud-header">
        <Link className="cloud-brand" to="/">
          4lothru
        </Link>
        <div className="cloud-header-actions">
          {me.workspaces.length > 0 ? (
            <select
              aria-label="Workspace"
              value={workspace?.id ?? ""}
              onChange={(event) => {
                setActiveWorkspaceId(event.target.value);
                window.location.reload();
              }}
            >
              {me.workspaces.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} ({entry.plan})
                </option>
              ))}
            </select>
          ) : null}
          <Link className="back-link" to="/editor">
            Editor
          </Link>
          <Link className="back-link" to="/billing">
            Billing
          </Link>
          {workspace && (workspace.role === "owner" || workspace.role === "admin") ? (
            <>
              <Link className="back-link" to="/members">
                Members
              </Link>
              <Link className="back-link" to="/settings">
                Settings
              </Link>
            </>
          ) : null}
          <span className="hint">{me.user.email}</span>
          <button
            type="button"
            className="link-button"
            onClick={() => {
              void logout().then(() => setMe(null));
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      {workspace ? null : <p className="hint">Create a workspace to get started.</p>}
      {children}
    </div>
  );
}
