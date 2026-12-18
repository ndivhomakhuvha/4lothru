import { useEffect, useState } from "react";
import type { GuideTicket } from "@4lothru/guide-schema";
import { saveTicketLink } from "../library";

interface TicketEditorProps {
  release: string;
  guideId: string;
  ticket?: GuideTicket;
  onChange?: (ticket: GuideTicket | null) => void;
}

export default function TicketEditor({ release, guideId, ticket, onChange }: TicketEditorProps) {
  const [url, setUrl] = useState(ticket?.url ?? "");
  const [label, setLabel] = useState(ticket?.label ?? ticket?.id ?? "");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setUrl(ticket?.url ?? "");
    setLabel(ticket?.label ?? ticket?.id ?? "");
  }, [ticket?.url, ticket?.label, ticket?.id]);

  function save() {
    const trimmed = url.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      window.alert("Enter a full ticket URL starting with http:// or https://");
      return;
    }
    const next: GuideTicket | null = trimmed
      ? { url: trimmed, ...(label.trim() ? { label: label.trim() } : {}) }
      : label.trim()
        ? { id: label.trim() }
        : null;
    saveTicketLink(release, guideId, next);
    onChange?.(next);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  }

  return (
    <div className="ticket-editor">
      {ticket?.url ? (
        <p className="ticket-link-line">
          Ticket:{" "}
          <a href={ticket.url} target="_blank" rel="noreferrer">
            {ticket.label || ticket.id || ticket.url}
          </a>
        </p>
      ) : ticket?.id ? (
        <p className="ticket-link-line">Ticket: {ticket.id}</p>
      ) : (
        <p className="hint">No ticket linked yet.</p>
      )}
      <div className="ticket-fields">
        <input
          type="url"
          placeholder="https://jira.example.com/browse/PAY-1245"
          aria-label="Ticket link URL"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <input
          type="text"
          placeholder="Ticket label (optional)"
          aria-label="Ticket label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <button type="button" className="btn btn-secondary" onClick={save}>
          {saved ? "Saved" : "Link ticket"}
        </button>
      </div>
    </div>
  );
}
