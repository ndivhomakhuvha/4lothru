import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { loadAudit, type AuditEntry } from "../cloud";

export default function AuditPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void loadAudit()
      .then(setEntries)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load the audit log."));
  }, []);

  if (error) return <p className="form-error">{error}</p>;

  return (
    <div className="guide-card">
      <Link className="back-link" to="/members">
        ← Back to members
      </Link>
      <h1>Audit log</h1>
      <p className="hint">Recent workspace actions. Only owners and admins can view this page.</p>

      {entries.length === 0 ? <p className="hint">No audit events yet.</p> : null}
      <div className="catalog-list">
        {entries.map((entry) => (
          <div className="catalog-item" key={entry.id}>
            <strong>{entry.action}</strong>
            <span>{entry.target ?? ""}</span>
            <span className="hint">
              {entry.userEmail ?? "system"} · {new Date(entry.createdAt).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
