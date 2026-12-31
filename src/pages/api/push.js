import { storePushEvent } from "@/lib/pushStore";

// Gmail Pub/Sub push webhook. Google POSTs { message: { data: base64 } }
// where data decodes to { emailAddress, historyId }. We only record the
// event; clients pick it up via /api/push-check within ~3s.
// Protect with ?token= matching PUSH_WEBHOOK_SECRET when set.
export default async function handler(req, res) {
  if (req.method !== "POST")
    return res.status(405).json({ error: "method_not_allowed" });
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  if (secret && req.query.token !== secret) {
    return res.status(401).json({ error: "bad_token" });
  }
  try {
    const data = req.body?.message?.data;
    if (data) {
      const decoded = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
      if (decoded.emailAddress && decoded.historyId) {
        await storePushEvent(decoded.emailAddress, decoded.historyId);
      }
    }
  } catch (error) {
    console.error("[/api/push]", error?.message || error);
  }
  // Always ack so Pub/Sub does not retry-storm us.
  return res.status(200).json({ ok: true });
}
