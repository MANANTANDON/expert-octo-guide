import Icon from "@/components/Icon";
import { useEffect, useRef, useState } from "react";
import { parseRecipientInput } from "@/lib/mime";
import { AttachmentChips, filesToAttachments } from "@/components/attachments";

// New-chat compose. To + Cc together define the chat: one person is a
// 1:1 chat, several people (via Cc) make a group chat — same rule as
// grouping. Also used for forwards (prefilled subject/body).
function RecipientField({ label, people, onChange, autoFocus }) {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState([]);

  const commit = (value) => {
    const { valid, invalid: bad } = parseRecipientInput(value);
    if (valid.length) {
      const merged = [...people];
      for (const person of valid) {
        if (!merged.some((entry) => entry.email === person.email)) merged.push(person);
      }
      onChange(merged);
    }
    setInvalid(bad);
    setInput(bad.join(", "));
    return bad.length === 0;
  };

  return (
    <div className="compose-field">
      <span className="compose-label">{label}</span>
      <div className={`recipient-box ${invalid.length ? "recipient-box-invalid" : ""}`}>
        {people.map((person) => (
          <span className="recipient-chip" key={person.email}>
            {person.name || person.email}
            <button
              type="button"
              aria-label={`Remove ${person.email}`}
              onClick={() => onChange(people.filter((entry) => entry.email !== person.email))}
            >
              <Icon name="x" size={13} />
            </button>
          </span>
        ))}
        <input
          className="recipient-input"
          type="text"
          value={input}
          autoFocus={autoFocus}
          placeholder={people.length ? "" : "name@example.com"}
          aria-label={`${label} recipients`}
          onChange={(event) => {
            const value = event.target.value;
            if (value.endsWith(",") || value.endsWith(";")) commit(value);
            else setInput(value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Tab") {
              if (input.trim()) {
                event.preventDefault();
                commit(input);
              }
            } else if (event.key === "Backspace" && !input && people.length) {
              onChange(people.slice(0, -1));
            }
          }}
          onBlur={() => input.trim() && commit(input)}
        />
      </div>
      {invalid.length ? (
        <p className="compose-error">Not a valid email: {invalid.join(", ")}</p>
      ) : null}
    </div>
  );
}

export default function ComposeModal({ initial, onClose, onSend }) {
  const [to, setTo] = useState(initial?.to || []);
  const [cc, setCc] = useState(initial?.cc || []);
  const [showCc, setShowCc] = useState(Boolean(initial?.cc?.length));
  const [subject, setSubject] = useState(initial?.subject || "");
  const [body, setBody] = useState(initial?.body || "");
  const [attachments, setAttachments] = useState([]);
  const [error, setError] = useState(null);
  const [warning, setWarning] = useState(null);
  const [sending, setSending] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && !sending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const handleFiles = async (event) => {
    const result = await filesToAttachments(event.target.files, attachments);
    setAttachments(result.attachments);
    setError(result.error);
    setWarning(result.warning);
    event.target.value = "";
  };

  const handleSend = async () => {
    if (!to.length) return setError("Add at least one recipient in To.");
    if (!body.trim() && !attachments.length) return setError("Write a message first.");
    setError(null);
    setSending(true);
    const ok = await onSend({ to, cc, subject: subject.trim(), text: body, attachments });
    setSending(false);
    if (ok) onClose();
    // On failure onSend surfaces a toast; keep the draft open here.
    return undefined;
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="New chat">
      <div className="modal-card modal-card-compose">
        <header className="modal-header">
          <h3>{initial?.title || "New chat"}</h3>
          <button className="icon-button" onClick={onClose} aria-label="Close compose" disabled={sending}>
            <Icon name="x" size={13} />
          </button>
        </header>

        <RecipientField label="To" people={to} onChange={setTo} autoFocus />
        {showCc ? (
          <RecipientField label="Cc" people={cc} onChange={setCc} />
        ) : (
          <button type="button" className="text-button compose-cc-toggle" onClick={() => setShowCc(true)}>
            Add Cc (makes it a group chat)
          </button>
        )}

        <div className="compose-field">
          <span className="compose-label">Subject</span>
          <input
            className="compose-input"
            type="text"
            value={subject}
            placeholder="Topic"
            aria-label="Subject"
            onChange={(event) => setSubject(event.target.value)}
          />
        </div>

        <textarea
          className="compose-body"
          value={body}
          placeholder="Message"
          aria-label="Message"
          rows={8}
          onChange={(event) => setBody(event.target.value)}
        />

        <AttachmentChips
          attachments={attachments}
          onRemove={(index) => setAttachments(attachments.filter((_, i) => i !== index))}
        />
        {warning ? <p className="compose-warning">{warning}</p> : null}
        {error ? (
          <p className="compose-error" role="alert">
            {error}
          </p>
        ) : null}

        <footer className="modal-footer">
          <button
            type="button"
            className="icon-button"
            aria-label="Attach files"
            title="Attach files"
            onClick={() => fileRef.current?.click()}
          >
            <Icon name="attach" size={19} />
          </button>
          <input ref={fileRef} type="file" multiple hidden onChange={handleFiles} />
          <span className="modal-footer-spacer" />
          <button type="button" className="secondary-button" onClick={onClose} disabled={sending}>
            Discard
          </button>
          <button type="button" className="primary-button" onClick={handleSend} disabled={sending}>
            {sending ? "Sending…" : "Send"}
          </button>
        </footer>
      </div>
    </div>
  );
}
