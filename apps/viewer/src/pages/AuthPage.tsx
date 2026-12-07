import { useEffect, useState, type FormEvent } from "react";
import { login, signup } from "../cloud";

export default function AuthPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState<{ configured: boolean; name: string }>({ configured: false, name: "SSO" });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("sso") === "error") {
      setError("SSO sign-in failed. Try again or use email and password.");
    }
    void fetch("/api/auth/sso/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((value: { configured?: boolean; name?: string } | null) => {
        if (value) setSso({ configured: value.configured === true, name: value.name ?? "SSO" });
      })
      .catch(() => undefined);
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await signup({ email, password, name: name || undefined, workspaceName: workspaceName || undefined });
      }
      onAuthenticated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="guide-card auth-card">
        <p className="eyebrow">4lothru cloud</p>
        <h1>{mode === "login" ? "Sign in" : "Create your workspace"}</h1>
        <p className="hint">
          {mode === "login"
            ? "Use your team account to open the shared guide library."
            : "Start with a free workspace. Upgrade when you need shared history and scheduled checks."}
        </p>

        {sso.configured ? (
          <>
            <button
              type="button"
              className="btn btn-secondary sso-button"
              onClick={() => {
                window.location.href = "/api/auth/sso/start";
              }}
            >
              Continue with {sso.name}
            </button>
            <p className="auth-divider">or use email</p>
          </>
        ) : null}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "signup" ? (
            <>
              <label>
                Name
                <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
              </label>
              <label>
                Workspace
                <input
                  value={workspaceName}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                  placeholder="Acme QA"
                />
              </label>
            </>
          ) : null}

          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </label>

          {error ? <p className="form-error">{error}</p> : null}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Working…" : mode === "login" ? "Sign in" : "Create workspace"}
          </button>
        </form>

        <button
          type="button"
          className="link-button"
          onClick={() => {
            setMode(mode === "login" ? "signup" : "login");
            setError("");
          }}
        >
          {mode === "login" ? "Need an account? Create one" : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
