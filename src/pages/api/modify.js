import { getGmailAccess, isConfigured, missingEnv } from "@/lib/auth";
import { batchModify, trashMessages, untrashMessages, GmailError } from "@/lib/gmail";
import { validateModifyInput } from "@/lib/mime";

// Label actions synced to Gmail: read/unread, archive/unarchive,
// star/unstar via batchModify; trash/untrash via per-message endpoints.
// Actions are an allowlist (src/lib/mime.js) — clients can never set
// arbitrary labels. Trash is always recoverable; there is no permanent
// delete anywhere in MailChat.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!isConfigured()) {
    return res.status(503).json({ error: "setup_required", missing: missingEnv() });
  }

  let input;
  try {
    input = validateModifyInput(req.body);
  } catch (error) {
    return res.status(400).json({ error: "invalid_modify", message: error.message });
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
    if (input.action === "trash") {
      await trashMessages(access.accessToken, input.ids);
    } else if (input.action === "untrash") {
      await untrashMessages(access.accessToken, input.ids);
    } else {
      await batchModify(access.accessToken, input.payload);
    }
    return res.status(200).json({ ok: true, action: input.action, count: input.ids.length });
  } catch (error) {
    if (error instanceof GmailError && error.status === 403 && /insufficient|scope/i.test(error.message)) {
      return res.status(403).json({
        error: "insufficient_scope",
        message:
          "MailChat doesn't have permission to organise mail yet. Sign out and sign in again to approve the new Gmail permission.",
      });
    }
    if (error instanceof GmailError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "gmail_unauthorized" });
    }
    console.error("[/api/modify]", error?.message || error);
    return res.status(502).json({
      error: "gmail_modify_failed",
      message: "Gmail didn't accept the change. Please retry.",
    });
  }
}
