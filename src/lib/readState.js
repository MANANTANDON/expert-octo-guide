// Optimistic read state (Phase 2).
//
// Opening a chat marks it read in Gmail for real (gmail.modify), but the
// badge must clear instantly, before the API round-trip — and must not
// resurrect if a poll lands before Gmail's labels catch up. So MailChat
// keeps a thin local layer in localStorage: effective unread for a chat =
//   (Gmail-UNREAD ids ∪ locally forced-unread ids) − locally-read ids.
// Gmail is the source of truth: reconcileReadState() drops local entries
// as soon as a fresh fetch shows Gmail has caught up, so marking mail
// unread in Gmail itself brings the badge back here too.
//
// Pure functions only — storage lives in the page component.

export const READ_STATE_CAP = 5000;

export function emptyReadState() {
  return { read: [], forcedUnread: [] };
}

function unique(ids) {
  return [...new Set(ids.filter((id) => typeof id === "string" && id))];
}

/** Normalise anything found in storage into a valid read state. */
export function sanitiseReadState(value) {
  if (!value || typeof value !== "object") return emptyReadState();
  return {
    read: unique(Array.isArray(value.read) ? value.read : []),
    forcedUnread: unique(
      Array.isArray(value.forcedUnread) ? value.forcedUnread : []
    ),
  };
}

/** Effective unread message IDs for one chat under local read state. */
export function effectiveUnreadIds(chat, state) {
  const read = new Set(state.read);
  const ids = new Set(chat.unreadMessageIds || []);
  for (const id of state.forcedUnread) {
    if ((chat.messageIds || []).includes(id)) ids.add(id);
  }
  return [...ids].filter((id) => !read.has(id));
}

/**
 * Return chats with unreadCount recomputed under local read state.
 * Chats whose count is unchanged keep their object identity.
 */
export function applyLocalReadState(chats, state) {
  if (!state.read.length && !state.forcedUnread.length) return chats;
  return chats.map((chat) => {
    const count = effectiveUnreadIds(chat, state).length;
    return count === chat.unreadCount ? chat : { ...chat, unreadCount: count };
  });
}

/** Mark a chat read locally: all its messages read, forced-unread cleared. */
export function markChatRead(state, chat) {
  const chatIds = new Set(chat.messageIds || []);
  return {
    read: unique([...state.read, ...(chat.messageIds || [])]),
    forcedUnread: state.forcedUnread.filter((id) => !chatIds.has(id)),
  };
}

/** Mark specific message IDs read locally (e.g. new mail seen in open chat). */
export function markMessagesRead(state, ids) {
  const idSet = new Set(ids);
  return {
    read: unique([...state.read, ...ids]),
    forcedUnread: state.forcedUnread.filter((id) => !idSet.has(id)),
  };
}

/**
 * Mark a chat unread locally: its IDs leave the read set, and its latest
 * incoming message is forced unread so the badge returns even if Gmail
 * already considers the mail read.
 */
export function markChatUnread(state, chat) {
  const chatIds = new Set(chat.messageIds || []);
  const latest =
    chat.lastIncomingId ||
    (chat.unreadMessageIds || [])[(chat.unreadMessageIds || []).length - 1] ||
    (chat.messageIds || [])[(chat.messageIds || []).length - 1];
  return {
    read: state.read.filter((id) => !chatIds.has(id)),
    forcedUnread: unique([
      ...state.forcedUnread.filter((id) => !chatIds.has(id)),
      ...(latest ? [latest] : []),
    ]),
  };
}

/** Remove IDs from both sets (rollback when a Gmail sync fails). */
export function clearReadStateIds(state, ids) {
  const idSet = new Set(ids);
  return {
    read: state.read.filter((id) => !idSet.has(id)),
    forcedUnread: state.forcedUnread.filter((id) => !idSet.has(id)),
  };
}

/**
 * Reconcile the local layer against a fresh server fetch. Gmail wins:
 * - a locally-read ID stays only while Gmail still calls it UNREAD
 *   (sync in flight / eventual consistency); once Gmail confirms read,
 *   the local entry is dropped, so a later mark-unread in Gmail itself
 *   shows a badge again instead of being suppressed forever.
 * - a forced-unread ID stays only while Gmail does NOT call it UNREAD;
 *   once Gmail confirms unread, the server label carries the badge.
 * IDs outside the fetch window are pruned either way.
 */
export function reconcileReadState(state, chats, cap = READ_STATE_CAP) {
  const known = new Set();
  const serverUnread = new Set();
  for (const chat of chats || []) {
    for (const id of chat.messageIds || []) known.add(id);
    for (const id of chat.unreadMessageIds || []) serverUnread.add(id);
  }
  const capList = (ids) => (ids.length > cap ? ids.slice(ids.length - cap) : ids);
  return {
    read: capList(state.read.filter((id) => known.has(id) && serverUnread.has(id))),
    forcedUnread: capList(
      state.forcedUnread.filter((id) => known.has(id) && !serverUnread.has(id))
    ),
  };
}

/**
 * Drop IDs outside the current fetch window and cap the stored size
 * (keeping the most recently added) so localStorage can't grow forever.
 */
export function pruneReadState(state, chats, cap = READ_STATE_CAP) {
  const known = new Set((chats || []).flatMap((chat) => chat.messageIds || []));
  const prune = (ids) => {
    const kept = ids.filter((id) => known.has(id));
    return kept.length > cap ? kept.slice(kept.length - cap) : kept;
  };
  return { read: prune(state.read), forcedUnread: prune(state.forcedUnread) };
}
