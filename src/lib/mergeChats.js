// Merge two chat lists (e.g. recent page + older page fetched on scroll).
// Same chat id = same participant set, so its mails combine: ID lists
// union, counts add (pages never overlap — Gmail page tokens are
// sequential), newest message wins for the preview.
const ID_LISTS = [
  "messageIds",
  "unreadMessageIds",
  "inboxMessageIds",
  "incomingMessageIds",
  "starredMessageIds",
  "trashedMessageIds",
];

export function mergeChats(existing, incoming) {
  const byId = new Map();
  for (const chat of existing || []) byId.set(chat.id, { ...chat });
  for (const chat of incoming || []) {
    const prev = byId.get(chat.id);
    if (!prev) {
      byId.set(chat.id, { ...chat });
      continue;
    }
    const merged = { ...prev, ...chat };
    for (const key of ID_LISTS) {
      merged[key] = [...new Set([...(prev[key] || []), ...(chat[key] || [])])];
    }
    merged.messageCount = merged.messageIds.length;
    merged.unreadCount = merged.unreadMessageIds.length;
    merged.starred = prev.starred || chat.starred;
    merged.trashed = prev.trashed && chat.trashed;
    merged.archived = prev.archived && chat.archived;
    const newer = (chat.lastActivity || 0) >= (prev.lastActivity || 0) ? chat : prev;
    merged.lastActivity = newer.lastActivity;
    merged.lastMessage = newer.lastMessage;
    merged.lastIncomingId = newer.lastIncomingId || prev.lastIncomingId;
    merged.searchText = `${prev.searchText || ""} ${chat.searchText || ""}`.slice(0, 4000);
    byId.set(chat.id, merged);
  }
  return [...byId.values()].sort((a, b) => b.lastActivity - a.lastActivity);
}
