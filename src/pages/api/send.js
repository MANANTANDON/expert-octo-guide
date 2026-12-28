import { getGmailAccess, isConfigured, missingEnv } from "@/lib/auth";
import { sendMessage, GmailError } from "@/lib/gmail";
import { buildMimeMessage, toBase64Url, validateSendInput } from "@/lib/mime";

// Attachments arrive base64-encoded in JSON; allow room for the 18MB
// pre-encoding cap plus encoding overhead.
export const config = {
  api: { bodyParser: { sizeLimit: "30mb" } },
};

// Send mail as the signed-in user. The From header is always the
// session identity — never client-supplied. Tokens stay server-side.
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
    input = validateSendInput(req.body, null);
  } catch (error) {
    return res.status(400).json({ error: "invalid_send", message: error.message });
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
    const raw = toBase64Url(
      buildMimeMessage({
        from: { name: access.name || "", email: access.email },
        to: input.to,
        cc: input.cc,
        subject: input.subject,
        text: input.text,
        attachments: input.attachments,
        inReplyTo: input.inReplyTo,
        references: input.references,
      })
    );
    const sent = await sendMessage(access.accessToken, raw, input.threadId);
    return res.status(200).json({ id: sent.id, threadId: sent.threadId });
  } catch (error) {
    if (error instanceof GmailError && error.status === 403 && /insufficient|scope/i.test(error.message)) {
      return res.status(403).json({
        error: "insufficient_scope",
        message:
          "MailChat doesn't have permission to send yet. Sign out and sign in again to approve the new Gmail permission.",
      });
    }
    if (error instanceof GmailError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "gmail_unauthorized" });
    }
    console.error("[/api/send]", error?.message || error);
    return res.status(502).json({
      error: "gmail_send_failed",
      message: "Gmail didn't accept the mail. Check your connection and retry.",
    });
  }
}
