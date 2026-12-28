// Outgoing mail construction (Phase 2) — pure functions, unit-tested.
//
// Builds RFC 822 messages for the Gmail API `messages.send` raw field:
// UTF-8 subjects/bodies, header-injection sanitisation, reply threading
// headers, group To/CC splitting and multipart attachments. Also holds
// the label-action payloads for messages.batchModify so the mapping from
// UI action → Gmail labels is tested in one place.

import { isSelfEmail, normaliseEmail } from "./grouping.js";

export const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024; // total, pre-encoding
export const WARN_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
export const MAX_BODY_CHARS = 200_000;
export const MAX_SUBJECT_CHARS = 500;
export const MAX_RECIPIENTS = 50;

const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function isValidEmail(email) {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    EMAIL_PATTERN.test(email.trim())
  );
}

/** Strip CR/LF (and other controls) so a value can never inject headers. */
export function sanitiseHeaderValue(value = "") {
  return String(value)
    .replace(/[\r\n]+/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_ALPHABET[a >> 2];
    out += BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 63] : "=";
  }
  return out;
}

function wrapBase64(base64) {
  return base64.replace(/(.{76})/g, "$1\r\n").trimEnd();
}

function utf8Base64(text) {
  return bytesToBase64(new TextEncoder().encode(text));
}

/**
 * RFC 2047 encoded-word for non-ASCII header text, chunked so no line
 * exceeds limits and no multi-byte character is split. Plain ASCII
 * passes through unchanged.
 */
export function encodeHeaderText(value = "") {
  const clean = sanitiseHeaderValue(value);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const words = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const ch of clean) {
    const len = new TextEncoder().encode(ch).length;
    if (chunkBytes + len > 45 && chunk) {
      words.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += len;
  }
  if (chunk) words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${utf8Base64(word)}?=`).join("\r\n ");
}

/** "Name <a@b.com>" with the name quoted/encoded as needed. */
export function formatAddress(person) {
  const email = sanitiseHeaderValue(person?.email || "").toLowerCase();
  const name = sanitiseHeaderValue(person?.name || "");
  if (!name) return email;
  if (/^[\x20-\x7e]*$/.test(name)) {
    const needsQuotes = /["(),:;<>@[\]\\]/.test(name);
    return needsQuotes
      ? `"${name.replace(/(["\\])/g, "\\$1")}" <${email}>`
      : `${name} <${email}>`;
  }
  return `${encodeHeaderText(name)} <${email}>`;
}

function formatAddressList(people) {
  return (people || []).map(formatAddress).join(", ");
}

/**
 * Parse free-form recipient input ("a@b.com, Name <c@d.com>; e@f.com")
 * into [{ name, email }], de-duplicated. Invalid entries are returned
 * separately so the UI can flag them instead of silently dropping.
 */
export function parseRecipientInput(input = "") {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  const parts = String(input)
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const angle = part.match(/^(.*?)<([^>]+)>$/);
    const email = (angle ? angle[2] : part).trim().toLowerCase();
    const name = angle ? angle[1].trim().replace(/^"|"$/g, "") : "";
    if (!isValidEmail(email)) {
      invalid.push(part);
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    valid.push({ name, email });
  }
  return { valid, invalid };
}

/** Normalise API recipient input (strings or {name,email}) or throw. */
export function normaliseRecipients(input, field = "to") {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > MAX_RECIPIENTS) {
    throw new Error(`Invalid ${field} recipients.`);
  }
  const seen = new Set();
  const out = [];
  for (const entry of input) {
    const person =
      typeof entry === "string" ? { name: "", email: entry } : entry || {};
    const email = sanitiseHeaderValue(person.email || "").toLowerCase();
    if (!isValidEmail(email)) throw new Error(`Invalid email address in ${field}.`);
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({ name: sanitiseHeaderValue(person.name || "").slice(0, 120), email });
  }
  return out;
}

/** "Re: <subject>" without stacking Re:/Fwd: prefixes. */
export function replySubject(subject = "") {
  const base = sanitiseHeaderValue(subject)
    .replace(/^(\s*(re|fwd?)\s*:\s*)+/i, "")
    .trim();
  return base ? `Re: ${base}` : "Re: (no subject)";
}

export function forwardSubject(subject = "") {
  const base = sanitiseHeaderValue(subject)
    .replace(/^(\s*(re|fwd?)\s*:\s*)+/i, "")
    .trim();
  return base ? `Fwd: ${base}` : "Fwd: (no subject)";
}

/**
 * Who a reply in this chat goes to. 1:1 → that person. Group → the
 * latest incoming sender in To, everyone else in Cc (self excluded).
 * If the latest mail was yours, reply to its original To/Cc split.
 * A notes-to-self chat mails yourself.
 */
export function replyRecipients(chat, latestMessage, selfEmail) {
  const participants = (chat?.participants || []).filter(
    (person) => person.email && !isSelfEmail(person.email, selfEmail)
  );
  if (!participants.length) {
    return { to: [{ name: "", email: selfEmail }], cc: [] };
  }
  if (participants.length === 1) return { to: [participants[0]], cc: [] };

  const byEmail = new Map(participants.map((p) => [p.email.toLowerCase(), p]));
  let primary = null;
  if (latestMessage && !latestMessage.fromSelf && latestMessage.from?.email) {
    primary = byEmail.get(latestMessage.from.email.toLowerCase()) || null;
  }
  if (!primary && latestMessage?.fromSelf) {
    const originalTo = (latestMessage.to || []).find(
      (person) => person.email && !isSelfEmail(person.email, selfEmail)
    );
    if (originalTo) primary = byEmail.get(originalTo.email.toLowerCase()) || null;
  }
  if (!primary) primary = participants[0];
  return {
    to: [primary],
    cc: participants.filter((person) => person.email !== primary.email),
  };
}

/** Stable participant-set key, matching grouping.js chat identity. */
export function participantKey(emails, selfEmail) {
  const others = [
    ...new Set(
      (emails || [])
        .map((email) => String(email || "").trim().toLowerCase())
        .filter((email) => email && !isSelfEmail(email, selfEmail))
    ),
  ].sort();
  return others.length ? others.join("|") : "__self__";
}

export function chatParticipantKey(chat, selfEmail) {
  return participantKey(
    (chat?.participants || []).map((person) => person.email),
    selfEmail
  );
}

function contentDispositionFilename(filename) {
  const clean = sanitiseHeaderValue(filename || "attachment");
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const encoded = encodeURIComponent(clean).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const MIME_PATTERN = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;

/**
 * Build an RFC 822 message. Attachments carry base64 `data`.
 * Returns a CRLF string; pass through toBase64Url for Gmail's raw field.
 */
export function buildMimeMessage({
  from,
  to,
  cc = [],
  subject = "",
  text = "",
  attachments = [],
  inReplyTo = "",
  references = "",
  date = new Date(),
  boundary = `mailchat_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`,
}) {
  const headers = [
    `From: ${formatAddress(from)}`,
    `To: ${formatAddressList(to)}`,
  ];
  if (cc.length) headers.push(`Cc: ${formatAddressList(cc)}`);
  headers.push(`Subject: ${encodeHeaderText(subject)}`);
  headers.push(`Date: ${date.toUTCString()}`);
  headers.push("MIME-Version: 1.0");
  const cleanInReplyTo = sanitiseHeaderValue(inReplyTo);
  if (/^<[^<>\s]+>$/.test(cleanInReplyTo)) {
    headers.push(`In-Reply-To: ${cleanInReplyTo}`);
    const refs = sanitiseHeaderValue(references)
      .split(/\s+/)
      .filter((ref) => /^<[^<>\s]+>$/.test(ref));
    if (!refs.includes(cleanInReplyTo)) refs.push(cleanInReplyTo);
    headers.push(`References: ${refs.join(" ")}`);
  }

  const bodyText = String(text).replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  const textPart = [
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(utf8Base64(bodyText)),
  ].join("\r\n");

  if (!attachments.length) {
    return [...headers, ...textPart.split("\r\n")].join("\r\n") + "\r\n";
  }

  const parts = [textPart];
  for (const attachment of attachments) {
    const mimeType = MIME_PATTERN.test(attachment.mimeType || "")
      ? attachment.mimeType
      : "application/octet-stream";
    parts.push(
      [
        `Content-Type: ${mimeType}; name="${sanitiseHeaderValue(attachment.filename || "attachment").replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'")}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; ${contentDispositionFilename(attachment.filename)}`,
        "",
        wrapBase64(String(attachment.data || "").replace(/\s+/g, "")),
      ].join("\r\n")
    );
  }

  return (
    [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      ...parts.flatMap((part) => [`--${boundary}`, part]),
      `--${boundary}--`,
    ].join("\r\n") + "\r\n"
  );
}

/** Gmail API raw field: base64url without padding. */
export function toBase64Url(raw) {
  return utf8Base64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Validate a /api/send payload. Returns normalised fields or throws. */
export function validateSendInput(body, selfEmail) {
  if (!body || typeof body !== "object") throw new Error("Invalid request body.");
  const to = normaliseRecipients(body.to, "to");
  const cc = normaliseRecipients(body.cc, "cc").filter(
    (person) => !to.some((entry) => entry.email === person.email)
  );
  if (!to.length) throw new Error("Add at least one recipient.");
  if (to.length + cc.length > MAX_RECIPIENTS) {
    throw new Error(`Too many recipients (max ${MAX_RECIPIENTS}).`);
  }

  const subject = sanitiseHeaderValue(body.subject || "");
  if (subject.length > MAX_SUBJECT_CHARS) throw new Error("Subject is too long.");

  const text = typeof body.text === "string" ? body.text : "";
  if (text.length > MAX_BODY_CHARS) throw new Error("Message is too long.");
  if (!text.trim() && !(body.attachments || []).length) {
    throw new Error("Write a message first.");
  }

  const attachments = body.attachments || [];
  if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS) {
    throw new Error(`Attach at most ${MAX_ATTACHMENTS} files.`);
  }
  let totalBytes = 0;
  const cleanAttachments = attachments.map((attachment) => {
    const data = String(attachment?.data || "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || !data) {
      throw new Error("An attachment could not be read. Remove it and try again.");
    }
    const bytes = Math.floor((data.length * 3) / 4);
    totalBytes += bytes;
    return {
      filename: sanitiseHeaderValue(attachment.filename || "attachment").slice(0, 200),
      mimeType: sanitiseHeaderValue(attachment.mimeType || "application/octet-stream"),
      data,
      size: bytes,
    };
  });
  if (totalBytes > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      "Attachments are too large together (Gmail limit is 25MB per mail; MailChat caps files at 18MB before encoding)."
    );
  }

  const threadId =
    typeof body.threadId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(body.threadId)
      ? body.threadId
      : null;

  return {
    to,
    cc,
    subject,
    text,
    attachments: cleanAttachments,
    threadId,
    inReplyTo: sanitiseHeaderValue(body.inReplyTo || ""),
    references: sanitiseHeaderValue(body.references || ""),
    selfEmail: normaliseEmail(selfEmail || ""),
  };
}

// --- Label actions (messages.batchModify + trash endpoints) -------------

export const MODIFY_ACTIONS = {
  read: { addLabelIds: [], removeLabelIds: ["UNREAD"] },
  unread: { addLabelIds: ["UNREAD"], removeLabelIds: [] },
  archive: { addLabelIds: [], removeLabelIds: ["INBOX"] },
  unarchive: { addLabelIds: ["INBOX"], removeLabelIds: [] },
  star: { addLabelIds: ["STARRED"], removeLabelIds: [] },
  unstar: { addLabelIds: [], removeLabelIds: ["STARRED"] },
  // Trash/untrash use dedicated per-message endpoints, not batchModify.
  trash: null,
  untrash: null,
};

const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_MODIFY_IDS = 300;

/** Validate a /api/modify payload. Returns { action, ids, payload }. */
export function validateModifyInput(body) {
  const action = body?.action;
  if (!Object.prototype.hasOwnProperty.call(MODIFY_ACTIONS, action)) {
    throw new Error("Unknown action.");
  }
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_MODIFY_IDS) {
    throw new Error(`Expected 1–${MAX_MODIFY_IDS} message IDs.`);
  }
  if (!ids.every((id) => typeof id === "string" && MESSAGE_ID_PATTERN.test(id))) {
    throw new Error("Malformed message ID.");
  }
  const uniqueIds = [...new Set(ids)];
  const labels = MODIFY_ACTIONS[action];
  return {
    action,
    ids: uniqueIds,
    payload: labels
      ? { ids: uniqueIds, addLabelIds: labels.addLabelIds, removeLabelIds: labels.removeLabelIds }
      : null,
  };
}
