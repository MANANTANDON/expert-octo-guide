import { getGmailAccess, isConfigured, missingEnv } from "@/lib/auth";
import { getProfile, GmailError } from "@/lib/gmail";

// Lightweight change check for auto-refresh polling: one Gmail profile
// call returns the mailbox historyId, which changes whenever anything in
// the mailbox changes. The client only re-fetches the full chat list
// when this value moves, so a 30s poll costs one cheap API call.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!isConfigured()) {
    return res.status(503).json({ error: "setup_required", missing: missingEnv() });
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
    const profile = await getProfile(access.accessToken);
    return res.status(200).json({
      historyId: profile.historyId,
      email: profile.email,
    });
  } catch (error) {
    if (error instanceof GmailError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "gmail_unauthorized" });
    }
    console.error("[/api/check]", error?.message || error);
    return res.status(502).json({ error: "gmail_check_failed" });
  }
}
