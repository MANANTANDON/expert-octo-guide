import { getGmailAccess, isConfigured, missingEnv } from "@/lib/auth";
import { fetchFullMessages, GmailError } from "@/lib/gmail";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_IDS = 100;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!isConfigured()) {
    return res.status(503).json({ error: "setup_required", missing: missingEnv() });
  }

  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS) {
    return res.status(400).json({
      error: "invalid_ids",
      message: `Expected { ids: string[] } with 1–${MAX_IDS} message IDs.`,
    });
  }
  if (!ids.every((id) => typeof id === "string" && ID_PATTERN.test(id))) {
    return res.status(400).json({ error: "invalid_ids", message: "Malformed message ID." });
  }

  let access;
  try {
    access = await getGmailAccess(req);
  } catch {
    return res.status(401).json({ error: "session_expired" });
  }
  if (!access) {
    return res.status(401).json({ error: "unauthenticated" });
  }

  try {
    const messages = await fetchFullMessages(access.accessToken, ids, access.email);
    return res.status(200).json({ messages });
  } catch (error) {
    if (error instanceof GmailError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "gmail_unauthorized" });
    }
    console.error("[/api/chat]", error?.message || error);
    return res.status(502).json({
      error: "gmail_fetch_failed",
      message: "Could not load this chat from Gmail. Please retry.",
    });
  }
}
