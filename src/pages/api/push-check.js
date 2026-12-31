import { getGmailAccess, isConfigured } from "@/lib/auth";
import { pushConfigured, readPushEvent } from "@/lib/pushStore";

// Cheap client poll target: has a push event landed for this account?
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET")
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
  if (!access?.email) return res.status(401).json({ error: "unauthenticated" });
  const event = await readPushEvent(access.email);
  return res.status(200).json({
    configured: true,
    historyId: event?.historyId || null,
    at: event?.at || null,
  });
}
