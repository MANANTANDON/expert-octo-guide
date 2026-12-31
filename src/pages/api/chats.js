import { getGmailAccess, isConfigured, missingEnv } from "@/lib/auth";
import {
  getProfile,
  fetchRecentMessageMetadata,
  fetchTrashMessageMetadata,
  GmailError,
} from "@/lib/gmail";
import { groupMessagesIntoChats } from "@/lib/grouping";

// GET /api/chats           → main chat list (Trash excluded)
// GET /api/chats?view=trash → trashed mail grouped into chats (restore only)
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed" });
  }
  const view = req.query.view || "chats";
  const cursor =
    typeof req.query.cursor === "string" && req.query.cursor.length <= 512
      ? req.query.cursor
      : null;
  const limit = Math.min(
    300,
    Math.max(10, parseInt(req.query.limit, 10) || 300),
  );
  if (view !== "chats" && view !== "trash") {
    return res.status(400).json({ error: "invalid_view" });
  }
  if (!isConfigured()) {
    return res
      .status(503)
      .json({ error: "setup_required", missing: missingEnv() });
  }

  let access;
  try {
    access = await getGmailAccess(req);
  } catch {
    return res.status(401).json({
      error: "session_expired",
      message: "Your Google session expired. Please sign in again.",
    });
  }
  if (!access) {
    return res.status(401).json({ error: "unauthenticated" });
  }

  try {
    const profile = await getProfile(access.accessToken);
    const { messages, truncated, nextPageToken } =
      view === "trash"
        ? await fetchTrashMessageMetadata(access.accessToken, {
            pageToken: cursor,
            maxMessages: limit,
          })
        : await fetchRecentMessageMetadata(access.accessToken, {
            pageToken: cursor,
            maxMessages: limit,
          });
    const chats = groupMessagesIntoChats(messages, profile.email);
    return res.status(200).json({
      self: { email: profile.email, name: access.name || null },
      view,
      chats,
      totalMessages: messages.length,
      truncated,
      nextCursor: nextPageToken || null,
      oldestInternalDate: messages.length
        ? Math.min(...messages.map((m) => m.internalDate || Infinity))
        : null,
      historyId: profile.historyId,
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (
      error instanceof GmailError &&
      (error.status === 401 || error.status === 403)
    ) {
      return res.status(401).json({
        error: "gmail_unauthorized",
        message: "Gmail access was revoked or expired. Please sign in again.",
      });
    }
    console.error("[/api/chats]", error?.message || error);
    return res.status(502).json({
      error: "gmail_fetch_failed",
      message: `Could not load your mail from Gmail (${error?.status || "error"}: ${error?.message || "unknown"}). Please retry.`,
    });
  }
}
