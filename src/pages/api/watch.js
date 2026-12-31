import { getGmailAccess, isConfigured } from "@/lib/auth";
import { pushConfigured } from "@/lib/pushStore";

// Registers (or renews) the Gmail watch so Google pushes mailbox changes
// to our Pub/Sub topic. Watches expire after 7 days; the client calls
// this once per session, which keeps it renewed for active users.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST")
    return res.status(405).json({ error: "method_not_allowed" });
  if (!isConfigured() || !pushConfigured()) {
    return res.status(200).json({ configured: false });
  }
  let access;
  try {
    access = await getGmailAccess(req);
  } catch {
    access = null;
  }
  if (!access) return res.status(401).json({ error: "unauthenticated" });

  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/watch",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        topicName: process.env.GMAIL_PUBSUB_TOPIC,
        labelIds: ["INBOX"],
        labelFilterBehavior: "include",
      }),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("[/api/watch]", response.status, detail.slice(0, 300));
    return res.status(502).json({ configured: true, error: "watch_failed" });
  }
  const data = await response.json().catch(() => ({}));
  return res
    .status(200)
    .json({ configured: true, expiration: data.expiration || null });
}
