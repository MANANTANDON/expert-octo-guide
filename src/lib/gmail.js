// Gmail API client (fetch-based).
//
// Phase 2 is still stateless: each /api/chats request lists recent
// messages, fetches metadata with bounded concurrency, and groups them
// in memory; sends and label changes go straight to the Gmail API.
// A later phase replaces this with Postgres + historyId incremental
// sync + Pub/Sub push (see README) — grouping/classification stay as-is.

import {
  parseAddressList,
  decodeHeaderValue,
  decodeHtmlEntities,
  isSelfEmail,
} from "./grouping.js";

const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class GmailError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function gmailFetch(accessToken, path, params, options = {}) {
  const url = new URL(`${GMAIL_BASE}${path}`);
  if (params) {
    for (const [key, value] of params.entries()) url.searchParams.append(key, value);
  }
  const { method = "GET", body = null, retry = true } = options;
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.ok) {
      // batchModify answers 204 No Content — parsing that as JSON throws,
      // which used to surface as a 502 even though Gmail applied the change.
      if (response.status === 204) return {};
      const text = await response.text();
      return text ? JSON.parse(text) : {};
    }
    const errorBody = await response.json().catch(() => ({}));
    const message =
      errorBody?.error?.message || `Gmail API error (${response.status})`;
    lastError = new GmailError(response.status, message);
    // Retry rate limits and transient server errors with backoff.
    // Sends opt out: a retried send could deliver the mail twice.
    if (retry && (response.status === 429 || response.status >= 500)) {
      await sleep(400 * 2 ** attempt);
      continue;
    }
    throw lastError;
  }
  throw lastError;
}

/** Run async fn over items with bounded concurrency, preserving order. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
}

export async function getProfile(accessToken) {
  const profile = await gmailFetch(accessToken, "/profile");
  return {
    email: profile.emailAddress,
    messagesTotal: profile.messagesTotal,
    historyId: profile.historyId,
  };
}

const METADATA_HEADERS = [
  "From",
  "To",
  "Cc",
  "Subject",
  "Date",
  "List-Unsubscribe",
  "List-Id",
];

function normaliseMetadata(raw) {
  const headers = {};
  for (const header of raw.payload?.headers || []) {
    headers[header.name.toLowerCase()] = header.value;
  }
  return {
    id: raw.id,
    threadId: raw.threadId,
    snippet: raw.snippet || "",
    labelIds: raw.labelIds || [],
    internalDate: Number(raw.internalDate) || 0,
    headers,
  };
}

/**
 * List message IDs with the given list params, then fetch metadata for
 * each with bounded concurrency. Shared by the main chat list and Trash.
 */
async function fetchMessageMetadata(accessToken, { maxMessages, listParams, startPageToken = null }) {
  const ids = [];
  let pageToken = startPageToken;
  while (ids.length < maxMessages) {
    const params = new URLSearchParams({
      ...listParams,
      maxResults: String(Math.min(100, maxMessages - ids.length)),
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await gmailFetch(accessToken, "/messages", params);
    for (const message of page.messages || []) ids.push(message.id);
    pageToken = page.nextPageToken || null;
    if (!pageToken) break;
  }

  const messages = await mapLimit(ids, 10, async (id) => {
    const params = new URLSearchParams({ format: "metadata" });
    for (const header of METADATA_HEADERS) params.append("metadataHeaders", header);
    const raw = await gmailFetch(accessToken, `/messages/${encodeURIComponent(id)}`, params);
    return normaliseMetadata(raw);
  });

  return { messages, truncated: Boolean(pageToken), nextPageToken: pageToken };
}

/**
 * Fetch metadata for the most recent messages (up to 300 per page;
 * pass pageToken to continue into older mail). Spam/Trash excluded.
 */
export async function fetchRecentMessageMetadata(
  accessToken,
  { maxMessages = 300, query = "-in:spam -in:trash", pageToken = null } = {}
) {
  return fetchMessageMetadata(accessToken, {
    maxMessages,
    listParams: { q: query },
    startPageToken: pageToken,
  });
}

/**
 * Fetch metadata for trashed messages only (up to 300), for the Trash
 * view. Gmail hides Trash from normal listing, so this needs
 * labelIds=TRASH plus includeSpamTrash=true. Restore is untrash;
 * permanent deletion is intentionally not offered (gmail.modify
 * cannot do it, and MailChat does not request full-access scope).
 */
export async function fetchTrashMessageMetadata(
  accessToken,
  { maxMessages = 300, pageToken = null } = {}
) {
  return fetchMessageMetadata(accessToken, {
    maxMessages,
    listParams: { labelIds: "TRASH", includeSpamTrash: "true" },
    startPageToken: pageToken,
  });
}

function decodeBase64Url(data = "") {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(base64, "base64").toString("utf-8");
}

/** Recursively walk a MIME payload collecting text, html and attachments. */
export function parseMimePayload(payload, out = { text: "", html: "", attachments: [] }) {
  if (!payload) return out;
  const mimeType = (payload.mimeType || "").toLowerCase();
  const filename = payload.filename || "";
  const body = payload.body || {};

  if (filename && body.attachmentId) {
    out.attachments.push({
      filename,
      mimeType: mimeType || "application/octet-stream",
      size: body.size || 0,
      attachmentId: body.attachmentId,
    });
  } else if (mimeType === "text/plain" && body.data && !out.text) {
    out.text = decodeBase64Url(body.data);
  } else if (mimeType === "text/html" && body.data && !out.html) {
    out.html = decodeBase64Url(body.data);
  }

  for (const part of payload.parts || []) parseMimePayload(part, out);
  return out;
}

const MAX_HTML_CHARS = 600_000;

/** Fetch full messages by ID and return structured, UI-ready objects. */
export async function fetchFullMessages(accessToken, ids, selfEmail) {
  const messages = await mapLimit(ids, 10, async (id) => {
    const params = new URLSearchParams({ format: "full" });
    const raw = await gmailFetch(
      accessToken,
      `/messages/${encodeURIComponent(id)}`,
      params
    );
    const headers = {};
    for (const header of raw.payload?.headers || []) {
      headers[header.name.toLowerCase()] = header.value;
    }
    const parsed = parseMimePayload(raw.payload);
    const from = parseAddressList(headers.from || "")[0] || { name: "", email: "" };
    return {
      id: raw.id,
      threadId: raw.threadId,
      snippet: decodeHtmlEntities(raw.snippet || ""),
      labelIds: raw.labelIds || [],
      internalDate: Number(raw.internalDate) || 0,
      from,
      fromSelf: isSelfEmail(from.email, selfEmail),
      to: parseAddressList(headers.to || ""),
      cc: parseAddressList(headers.cc || ""),
      subject: decodeHtmlEntities(decodeHeaderValue(headers.subject || "")),
      // RFC 822 threading headers, so replies thread correctly in Gmail.
      rfcMessageId: (headers["message-id"] || "").trim(),
      references: (headers.references || "").trim(),
      text: parsed.text,
      html: parsed.html ? parsed.html.slice(0, MAX_HTML_CHARS) : "",
      attachments: parsed.attachments,
    };
  });
  messages.sort((a, b) => a.internalDate - b.internalDate);
  return messages;
}

/**
 * Send a raw RFC 822 message (base64url). Returns { id, threadId }.
 * Never auto-retried: if the request fails ambiguously the UI offers a
 * manual retry, so a mail can't silently go out twice.
 */
export async function sendMessage(accessToken, raw, threadId = null) {
  const sent = await gmailFetch(accessToken, "/messages/send", null, {
    method: "POST",
    body: threadId ? { raw, threadId } : { raw },
    retry: false,
  });
  return { id: sent.id, threadId: sent.threadId };
}

/** Add/remove labels on many messages at once (read, archive, star…). */
export async function batchModify(accessToken, { ids, addLabelIds, removeLabelIds }) {
  // Gmail accepts up to 1000 ids per call; our window is ≤300, but chunk
  // anyway so this stays correct if the window grows.
  for (let i = 0; i < ids.length; i += 1000) {
    await gmailFetch(accessToken, "/messages/batchModify", null, {
      method: "POST",
      body: { ids: ids.slice(i, i + 1000), addLabelIds, removeLabelIds },
    });
  }
}

/** Move messages to Trash (recoverable for 30 days, never permanent). */
export async function trashMessages(accessToken, ids) {
  await mapLimit(ids, 5, (id) =>
    gmailFetch(accessToken, `/messages/${encodeURIComponent(id)}/trash`, null, {
      method: "POST",
      body: {},
    })
  );
}

/** Undo a trash: messages return to their previous labels. */
export async function untrashMessages(accessToken, ids) {
  await mapLimit(ids, 5, (id) =>
    gmailFetch(accessToken, `/messages/${encodeURIComponent(id)}/untrash`, null, {
      method: "POST",
      body: {},
    })
  );
}

export async function fetchAttachment(accessToken, messageId, attachmentId) {
  const data = await gmailFetch(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
  );
  const base64 = (data.data || "").replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(base64, "base64");
}
