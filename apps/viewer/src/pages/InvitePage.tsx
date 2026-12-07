import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { acceptInvite, setActiveWorkspaceId } from "../cloud";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<"loading" | "accepted" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!token) {
      setState("error");
      setMessage("Invite token is missing.");
      return;
    }

    void acceptInvite(token)
      .then((result) => {
        setActiveWorkspaceId(result.workspaceId);
        setState("accepted");
      })
      .catch((cause) => {
        setState("error");
        setMessage(cause instanceof Error ? cause.message : "Could not accept this invite.");
      });
  }, [token]);

  return (
    <div className="guide-card">
      <p className="eyebrow">Workspace invite</p>
      {state === "loading" ? <p className="hint">Accepting invite…</p> : null}
      {state === "accepted" ? (
        <>
          <h1>You joined the workspace</h1>
          <p className="hint">Your account now has access to this workspace's guides and run history.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.assign("/")}>
            Open workspace
          </button>
        </>
      ) : null}
      {state === "error" ? (
        <>
          <h1>Invite could not be accepted</h1>
          <p className="form-error">{message}</p>
          <Link className="back-link" to="/">
            ← Back to releases
          </Link>
        </>
      ) : null}
    </div>
  );
}
