import Icon from "@/components/Icon";
import { useMemo, useState } from "react";
import {
  extractOtp,
  extractPayment,
  htmlMailDocument,
  htmlToText,
  formatBytes,
} from "@/lib/parse";
import { formatBubbleTime } from "@/lib/format";
import { avatarColour } from "@/lib/grouping";

function OtpCard({ code }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="otp-card">
      <span className="otp-label">One-time code</span>
      <span className="otp-code">{code}</span>
      <button
        className="otp-copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied ✓" : "Copy code"}
      </button>
    </div>
  );
}

function HtmlCard({ html, summary }) {
  const [expanded, setExpanded] = useState(false);
  const srcDoc = useMemo(
    () => (expanded ? htmlMailDocument(html, { showImages: true }) : ""),
    [expanded, html],
  );
  return (
    <div className="html-card">
      {summary ? <p className="bubble-text">{summary}</p> : null}
      <div className="html-card-actions">
        <button className="text-button" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Hide original mail" : "View original mail"}
        </button>
      </div>
      {expanded ? (
        <iframe
          className="html-frame"
          title="Original email"
          sandbox=""
          srcDoc={srcDoc}
        />
      ) : null}
    </div>
  );
}

export default function MessageBubble({
  message,
  isGroup,
  showTopic,
  onForward,
  onRetrySend,
  onDeleteDraft,
}) {
  const text = message.text?.trim() || "";
  const html = message.html?.trim() || "";
  const fallbackText = !text && html ? htmlToText(html).slice(0, 600) : "";
  const displayText = text || fallbackText;
  const isRichMail = Boolean(html) && (html.length > 1200 || !text);
  const otp = useMemo(
    () => extractOtp(`${message.subject} ${displayText} ${message.snippet}`),
    [message.subject, displayText, message.snippet],
  );
  const payment = useMemo(
    () => (!otp ? extractPayment(`${message.subject} ${displayText}`) : null),
    [otp, message.subject, displayText],
  );

  return (
    <div
      className={`bubble-row ${message.fromSelf ? "bubble-row-out" : "bubble-row-in"}`}
    >
      <div
        className={`bubble ${message.fromSelf ? "bubble-out" : "bubble-in"}`}
      >
        {isGroup && !message.fromSelf ? (
          <div
            className="bubble-sender"
            style={{ color: avatarColour(message.from.email) }}
          >
            {message.from.name || message.from.email}
          </div>
        ) : null}
        {showTopic && message.subject ? (
          <div className="bubble-topic">{message.subject}</div>
        ) : null}

        {otp ? <OtpCard code={otp} /> : null}
        {payment ? (
          <div className="payment-card">
            <span className="payment-amount">
              {payment.currency}
              {payment.amount}
            </span>
            <span className="payment-label">
              {message.subject || "Payment"}
            </span>
          </div>
        ) : null}

        {isRichMail ? (
          <HtmlCard html={html} summary={displayText.slice(0, 320)} />
        ) : displayText ? (
          <p className="bubble-text">{displayText}</p>
        ) : (
          <p className="bubble-text bubble-text-muted">
            {message.snippet || "(empty mail)"}
          </p>
        )}

        {message.attachments?.length ? (
          <div className="attachments">
            {message.attachments.map((attachment, index) =>
              attachment.attachmentId ? (
                <a
                  key={attachment.attachmentId}
                  className="attachment-chip"
                  href={`/api/attachment?messageId=${encodeURIComponent(message.id)}&attachmentId=${encodeURIComponent(attachment.attachmentId)}&filename=${encodeURIComponent(attachment.filename)}&mime=${encodeURIComponent(attachment.mimeType)}`}
                  download={attachment.filename}
                >
                  <Icon name="attach" size={14} />
                  <span className="attachment-name">{attachment.filename}</span>
                  <span className="attachment-size">
                    {formatBytes(attachment.size)}
                  </span>
                </a>
              ) : (
                <span
                  key={`${attachment.filename}-${index}`}
                  className="attachment-chip"
                >
                  <Icon name="attach" size={14} />
                  <span className="attachment-name">{attachment.filename}</span>
                  <span className="attachment-size">
                    {formatBytes(attachment.size)}
                  </span>
                </span>
              ),
            )}
          </div>
        ) : null}

        <div className="bubble-meta">
          {!message.optimistic && onForward ? (
            <button
              type="button"
              className="bubble-forward"
              onClick={() => onForward(message)}
              title="Forward this mail"
            >
              <Icon name="forward" size={12} /> Forward
            </button>
          ) : null}
          <span>{formatBubbleTime(message.internalDate)}</span>
          {message.fromSelf ? (
            message.status === "sending" ? (
              <span
                className="tick tick-pending"
                title="Sending…"
                aria-label="sending"
              >
                ◷
              </span>
            ) : message.status === "failed" ? (
              <span
                className="tick tick-failed"
                title="Not sent"
                aria-label="not sent"
              >
                ⚠
              </span>
            ) : (
              <span className="tick" title="Sent" aria-label="sent">
                ✓
              </span>
            )
          ) : null}
        </div>
        {message.status === "failed" ? (
          <div className="bubble-failed">
            <span>{message.error || "Couldn't send."}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => onRetrySend?.(message)}
            >
              Retry
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => onDeleteDraft?.(message)}
            >
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
