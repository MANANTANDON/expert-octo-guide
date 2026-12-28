// Chat grouping — the heart of MailChat.
//
// A chat is identified by its participant set (everyone except you), not by
// subject or Gmail thread ID. One person = one chat forever; adding a CC
// makes a different (group) chat, exactly like WhatsApp groups.
//
// Pure functions only: input is normalised message metadata, output is chats.

import { classifyChat } from "./classify.js";

const HTML_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Decode HTML entities Gmail leaves in snippets/subjects
 * (e.g. "Prudential&#39;s" → "Prudential's"). Handles named entities
 * we care about plus decimal/hex numeric references.
 */
export function decodeHtmlEntities(value = "") {
  return String(value).replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (match, entity) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? safeFromCodePoint(code, match) : match;
      }
      if (entity.startsWith("#")) {
        const code = parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? safeFromCodePoint(code, match) : match;
      }
      return HTML_ENTITIES[entity.toLowerCase()] ?? match;
    }
  );
}

function safeFromCodePoint(code, fallback) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

/** Decode RFC 2047 encoded-words (=?UTF-8?B?...?=) found in headers. */
export function decodeHeaderValue(value = "") {
  return String(value).replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (match, charset, encoding, data) => {
    try {
      if (encoding.toLowerCase() === "b") {
        const binary = atob(data);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        return new TextDecoder(charset).decode(bytes);
      }
      const qp = data.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      );
      const bytes = Uint8Array.from(qp, (c) => c.charCodeAt(0));
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return match;
    }
  });
}

/**
 * Parse an address header ("Name <a@b.com>, c@d.com") into
 * [{ name, email }] with lower-cased emails. Handles quoted names with commas.
 */
export function parseAddressList(header = "") {
  if (!header) return [];
  const parts = [];
  let current = "";
  let inQuotes = false;
  for (const ch of String(header)) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === "," && !inQuotes) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current);

  const results = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const angle = trimmed.match(/^(.*?)<([^>]+)>$/);
    if (angle) {
      const name = decodeHeaderValue(angle[1].trim().replace(/^"|"$/g, ""));
      const email = angle[2].trim().toLowerCase();
      if (email.includes("@")) results.push({ name, email });
    } else if (trimmed.includes("@")) {
      results.push({ name: "", email: trimmed.replace(/^"|"$/g, "").toLowerCase() });
    }
  }
  return results;
}

/** Normalise an email for identity comparison (plus-tags, googlemail). */
export function normaliseEmail(email = "") {
  const lower = String(email).trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  if (at === -1) return lower;
  let local = lower.slice(0, at);
  let domain = lower.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") {
    local = local.split("+")[0].replace(/\./g, "");
  } else {
    local = local.split("+")[0];
  }
  return `${local}@${domain}`;
}

export function isSelfEmail(email, selfEmail) {
  if (!email || !selfEmail) return false;
  return normaliseEmail(email) === normaliseEmail(selfEmail);
}

// Muted, professional tones — avatars identify, they don't shout.
const AVATAR_COLOURS = [
  "#c94f6d",
  "#5b8db8",
  "#c49a3f",
  "#b85c8a",
  "#7d6fb8",
  "#c4704f",
  "#4f96a8",
  "#c97b8e",
  "#a85d5d",
  "#8a8f6a",
  "#6a7ba2",
  "#9a6bb5",
];

export function avatarColour(seed = "") {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLOURS[hash % AVATAR_COLOURS.length];
}

export function initialsFor(name = "", email = "") {
  const source = (name || "").trim();
  if (source) {
    const words = source.split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return source.slice(0, 2).toUpperCase();
  }
  const local = (email.split("@")[0] || "?").replace(/[^a-zA-Z]/g, "");
  return (local.slice(0, 2) || "?").toUpperCase();
}

function hashId(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

/**
 * Group normalised messages into chats.
 *
 * @param {Array} messages - [{ id, snippet, labelIds, internalDate,
 *   headers: { from, to, cc, subject, 'list-unsubscribe' } }]
 * @param {string} selfEmail
 * @returns {Array} chats sorted by latest activity, newest first.
 */
export function groupMessagesIntoChats(messages, selfEmail) {
  const byKey = new Map();

  for (const message of messages) {
    const headers = message.headers || {};
    const from = parseAddressList(headers.from || "")[0] || { name: "", email: "" };
    const to = parseAddressList(headers.to || "");
    const cc = parseAddressList(headers.cc || "");
    const fromSelf = isSelfEmail(from.email, selfEmail);

    // Participant set = everyone except you.
    const participantMap = new Map();
    for (const person of [from, ...to, ...cc]) {
      if (!person.email) continue;
      if (isSelfEmail(person.email, selfEmail)) continue;
      const existing = participantMap.get(person.email);
      if (!existing || (!existing.name && person.name)) {
        participantMap.set(person.email, person);
      }
    }
    const participants = [...participantMap.values()].sort((a, b) =>
      a.email.localeCompare(b.email)
    );
    const isSelfChat = participants.length === 0;
    const key = isSelfChat ? "__self__" : participants.map((p) => p.email).join("|");

    let chat = byKey.get(key);
    if (!chat) {
      chat = {
        id: `c_${hashId(key)}`,
        key,
        participants,
        isGroup: participants.length > 1,
        isSelfChat,
        messages: [],
      };
      byKey.set(key, chat);
    } else {
      // Fill in display names we may have missed in earlier messages.
      for (const person of participants) {
        const existing = chat.participants.find((p) => p.email === person.email);
        if (existing && !existing.name && person.name) existing.name = person.name;
      }
    }

    chat.messages.push({
      id: message.id,
      threadId: message.threadId || null,
      snippet: decodeHtmlEntities(message.snippet || ""),
      subject: decodeHtmlEntities(decodeHeaderValue(headers.subject || "")),
      labelIds: message.labelIds || [],
      internalDate: Number(message.internalDate) || 0,
      from,
      fromSelf,
      hasListUnsubscribe: Boolean(headers["list-unsubscribe"]),
    });
  }

  const chats = [];
  for (const chat of byKey.values()) {
    chat.messages.sort((a, b) => a.internalDate - b.internalDate);
    const last = chat.messages[chat.messages.length - 1];
    const labelUnion = [...new Set(chat.messages.flatMap((m) => m.labelIds))];
    const hasIncoming = chat.messages.some((m) => !m.fromSelf);
    const hasInbox = labelUnion.includes("INBOX");

    const title = chat.isSelfChat
      ? "Notes to self"
      : chat.isGroup
        ? chat.participants.map((p) => p.name || p.email).join(", ")
        : chat.participants[0].name || chat.participants[0].email;

    const classifyText = chat.messages
      .slice(-12)
      .map((m) => `${m.subject} ${m.snippet}`)
      .join(" ");

    const category = chat.isSelfChat
      ? "People"
      : classifyChat({
          email: chat.isGroup ? "" : chat.participants[0].email,
          isGroup: chat.isGroup,
          text: classifyText,
          labels: labelUnion,
          hasListUnsubscribe: chat.messages.some((m) => m.hasListUnsubscribe),
        });

    chats.push({
      id: chat.id,
      title,
      participants: chat.participants,
      isGroup: chat.isGroup,
      isSelfChat: chat.isSelfChat,
      category,
      avatar: {
        initials: initialsFor(
          chat.participants[0]?.name || title,
          chat.participants[0]?.email || selfEmail
        ),
        colour: avatarColour(chat.key),
      },
      messageIds: chat.messages.map((m) => m.id),
      messageCount: chat.messages.length,
      unreadCount: chat.messages.filter(
        (m) => !m.fromSelf && m.labelIds.includes("UNREAD")
      ).length,
      // IDs behind the badge, so the client can apply device-local read
      // state while the Gmail sync is in flight.
      unreadMessageIds: chat.messages
        .filter((m) => !m.fromSelf && m.labelIds.includes("UNREAD"))
        .map((m) => m.id),
      // Label-action targets for Phase 2 sync: archive removes INBOX from
      // inbox mail only; unarchive re-adds it to incoming mail only (never
      // to your own sent copies); unstar clears every starred mail.
      inboxMessageIds: chat.messages
        .filter((m) => m.labelIds.includes("INBOX"))
        .map((m) => m.id),
      incomingMessageIds: chat.messages.filter((m) => !m.fromSelf).map((m) => m.id),
      starredMessageIds: chat.messages
        .filter((m) => m.labelIds.includes("STARRED"))
        .map((m) => m.id),
      lastIncomingId:
        [...chat.messages].reverse().find((m) => !m.fromSelf)?.id || null,
      starred: labelUnion.includes("STARRED"),
      // Trashed = every loaded mail in the chat is in Gmail Trash (the
      // Trash view fetches only trashed mail, so its chats are all-trashed).
      trashed: chat.messages.every((m) => m.labelIds.includes("TRASH")),
      trashedMessageIds: chat.messages
        .filter((m) => m.labelIds.includes("TRASH"))
        .map((m) => m.id),
      // Archived = mail exists, none of it is in the Inbox, and at least one
      // message was incoming (a sent-only chat is not "archived").
      // A trashed chat is in Trash, not Archived.
      archived:
        !chat.messages.every((m) => m.labelIds.includes("TRASH")) &&
        !hasInbox &&
        hasIncoming,
      lastActivity: last.internalDate,
      lastMessage: {
        id: last.id,
        snippet: last.snippet,
        subject: last.subject,
        fromSelf: last.fromSelf,
        fromName: last.from.name || last.from.email,
        internalDate: last.internalDate,
      },
      searchText: [
        title,
        ...chat.participants.flatMap((p) => [p.name, p.email]),
        ...chat.messages.slice(-20).flatMap((m) => [m.subject, m.snippet]),
      ]
        .join(" ")
        .toLowerCase()
        .slice(0, 4000),
    });
  }

  chats.sort((a, b) => b.lastActivity - a.lastActivity);
  return chats;
}
