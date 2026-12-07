import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { inviteMember, loadMembers, removeMember, type CloudInvite, type CloudMember } from "../cloud";

export default function MembersPage() {
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [invites, setInvites] = useState<CloudInvite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const result = await loadMembers();
      setMembers(result.members);
      setInvites(result.invites);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load members.");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleInvite(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await inviteMember(email, role);
      if (result.kind === "member") {
        setNotice(`${result.member.email} was added directly.`);
      } else if (result.emailSent) {
        setNotice(`Invite email sent to ${result.invite.email}.`);
      } else {
        setNotice(
          `Invite created for ${result.invite.email}. Share this link: ${window.location.origin}/invite/${result.invite.token}`,
        );
      }
      setEmail("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not invite that member.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(member: CloudMember) {
    if (!window.confirm(`Remove ${member.email} from this workspace?`)) return;
    try {
      await removeMember(member.userId);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove that member.");
    }
  }

  return (
    <div className="guide-card">
      <Link className="back-link" to="/">
        ← Back to releases
      </Link>
      <h1>Members</h1>
      <p className="hint">Invite teammates to share guides, runs, and health checks.</p>

      <form className="auth-form" onSubmit={handleInvite}>
        <label>
          Email
          <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value as "admin" | "member")}>
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Inviting…" : "Invite member"}
        </button>
      </form>

      {notice ? <div className="notice notice-superseded">{notice}</div> : null}
      {error ? <p className="form-error">{error}</p> : null}

      <div className="catalog-list">
        {members.map((member) => (
          <div className="catalog-item" key={member.userId}>
            <strong>{member.email}</strong>
            <span>{member.role}</span>
            {member.role === "owner" ? null : (
              <button type="button" className="link-button" onClick={() => void handleRemove(member)}>
                Remove
              </button>
            )}
          </div>
        ))}
      </div>

      {invites.length > 0 ? (
        <>
          <h2>Pending invites</h2>
          <div className="catalog-list">
            {invites.map((invite) => (
              <div className="catalog-item" key={invite.id}>
                <strong>{invite.email}</strong>
                <span>{invite.role}</span>
                <span className="hint">expires {new Date(invite.expiresAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <Link className="back-link" to="/audit">
        View audit log
      </Link>
    </div>
  );
}
