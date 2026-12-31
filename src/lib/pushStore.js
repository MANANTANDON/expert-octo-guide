// Tiny key-value store for Gmail Pub/Sub push events.
// Uses Upstash Redis REST when configured (free tier is plenty);
// falls back to in-memory (works until the serverless instance recycles,
// and the 10s poll remains the safety net either way).
const memory = new Map();

function upstash() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

export function pushConfigured() {
  return Boolean(process.env.GMAIL_PUBSUB_TOPIC && upstash());
}

export async function storePushEvent(email, historyId) {
  const key = `mailchat:push:${email.toLowerCase()}`;
  const value = JSON.stringify({
    historyId: String(historyId),
    at: Date.now(),
  });
  const redis = upstash();
  if (!redis) {
    memory.set(key, value);
    return;
  }
  await fetch(
    `${redis.url}/set/${encodeURIComponent(key)}/${encodeURIComponent(value)}/EX/604800`,
    {
      headers: { Authorization: `Bearer ${redis.token}` },
    },
  );
}

export async function readPushEvent(email) {
  const key = `mailchat:push:${email.toLowerCase()}`;
  const redis = upstash();
  if (!redis) {
    const raw = memory.get(key);
    return raw ? JSON.parse(raw) : null;
  }
  const response = await fetch(`${redis.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${redis.token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!data.result) return null;
  try {
    return JSON.parse(data.result);
  } catch {
    return null;
  }
}
