// Best-effort parsers for structured mail content (OTP codes, payment
// amounts) plus HTML-mail hardening for the sandboxed iframe renderer.
// Pure string functions — safe on server and client.

/**
 * Extract a one-time code from mail text. Only fires when a 4–8 digit code
 * appears near OTP-ish keywords, to avoid grabbing amounts/order numbers.
 */
export function extractOtp(text = "") {
  if (!text) return null;
  const clean = String(text).replace(/\s+/g, " ");
  const keyword =
    "(?:otp|one[- ]time (?:password|code|pin)|verification code|security code|authentication code|login code|sign[- ]in code|your code|code is|passcode)";
  const patterns = [
    new RegExp(`${keyword}[^0-9]{0,40}(\\d{4,8})\\b`, "i"),
    new RegExp(`\\b(\\d{4,8})\\b[^.]{0,40}${keyword}`, "i"),
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match) return match[1];
  }
  return null;
}

/**
 * Extract a payment amount (₹ / Rs / INR / $) from mail text.
 * Returns { amount: "1,299.00", currency: "₹", raw } or null.
 */
export function extractPayment(text = "") {
  if (!text) return null;
  const clean = String(text).replace(/\s+/g, " ");
  const match = clean.match(/(₹|Rs\.?|INR|\$)\s?([\d,]+(?:\.\d{1,2})?)/i);
  if (!match) return null;
  const symbol = /^(rs|inr)/i.test(match[1]) ? "₹" : match[1];
  return { currency: symbol, amount: match[2], raw: match[0].trim() };
}

export function decodeEntities(text = "") {
  return String(text)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    );
}

/** Very small HTML → text fallback for bubbles when no text/plain part. */
export function htmlToText(html = "") {
  return decodeEntities(
    String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Harden HTML mail before it goes into a sandboxed iframe (srcDoc,
 * sandbox="" — no scripts, no same-origin). Defence in depth:
 * strip active content, event handlers, javascript: URLs, and block remote
 * images (tracking pixels) unless the user explicitly shows images.
 */
export function sanitiseHtmlMail(html = "", { showImages = false } = {}) {
  let out = String(html);
  // Paired elements: remove tag + content. Void elements: remove the tag.
  out = out.replace(
    /<(script|iframe|object|form|title|noscript|template)\b[\s\S]*?<\/\1\s*>/gi,
    "",
  );
  out = out.replace(
    /<\/?(script|iframe|object|embed|form|link|meta|base|title)\b[^>]*>/gi,
    "",
  );
  out = out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(
    /(href|src|action)\s*=\s*(["'])\s*javascript:[^"']*\2/gi,
    '$1="#"',
  );
  if (!showImages) {
    out = out.replace(
      /<img\b([^>]*?)\ssrc\s*=\s*(["'])(.*?)\2([^>]*)>/gi,
      '<img$1 data-blocked-src="$3"$4 alt="[image blocked]">',
    );
    out = out.replace(/url\(\s*(["']?)(https?:[^)"']+)\1\s*\)/gi, "none");
  }
  return out;
}

/** Wrap sanitised HTML mail in a minimal document for the iframe. */
export function htmlMailDocument(html = "", options = {}) {
  const body = sanitiseHtmlMail(html, options);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    *{box-sizing:border-box}
    html,body{overflow-x:hidden}
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.5;color:#111;background:#fff;margin:0;padding:12px;word-break:break-word;overflow-wrap:anywhere}
    img{max-width:100%!important;height:auto!important}
    table,td,th,div,p,span,center{max-width:100%!important}
    table{width:auto!important} a{color:#027eb5}
  </style></head><body>${body}</body></html>`;
}

/** Extract http(s) links from plain text (for the info panel). */
export function extractLinks(text = "") {
  const matches = String(text).match(/https?:\/\/[^\s<>"')]+/g) || [];
  return [...new Set(matches)].slice(0, 20);
}

export function formatBytes(bytes = 0) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
