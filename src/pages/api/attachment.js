import { getGmailAccess, isConfigured } from "@/lib/auth";
import { fetchAttachment } from "@/lib/gmail";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MIME_PATTERN = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;

// Read-only attachment download, streamed from Gmail on demand.
// Nothing is stored on this server.
export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!isConfigured()) {
    return res.status(503).json({ error: "setup_required" });
  }
  const { messageId, attachmentId, filename, mime } = req.query;
  if (
    !ID_PATTERN.test(String(messageId || "")) ||
    !ID_PATTERN.test(String(attachmentId || ""))
  ) {
    return res.status(400).json({ error: "invalid_ids" });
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
    const buffer = await fetchAttachment(access.accessToken, messageId, attachmentId);
    const safeName = String(filename || "attachment").replace(/[^\w.\- ]+/g, "_").slice(0, 120);
    const contentType = MIME_PATTERN.test(String(mime || ""))
      ? String(mime)
      : "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(buffer);
  } catch (error) {
    console.error("[/api/attachment]", error?.message || error);
    return res.status(502).json({ error: "gmail_fetch_failed" });
  }
}
