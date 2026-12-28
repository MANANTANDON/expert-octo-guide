// Rule-based category classification for MailChat chats.
//
// Pure functions only — no I/O — so this is unit-testable and can later be
// swapped for (or augmented with) a learned classifier without touching the
// rest of the app. Categories are views, not folders: a chat has one home
// category, search still finds everything.

export const CATEGORIES = [
  "People",
  "Payments",
  "Subscriptions",
  "Orders",
  "Jobs",
  "Security",
  "Promotions",
  "Social",
  "Updates",
];

const AUTOMATED_LOCAL_PARTS = [
  "no-reply",
  "noreply",
  "no_reply",
  "donotreply",
  "do-not-reply",
  "notifications",
  "notification",
  "notify",
  "alerts",
  "alert",
  "updates",
  "update",
  "newsletter",
  "newsletters",
  "mailer",
  "mailing",
  "automated",
  "auto",
  "system",
  "bounce",
  "postmaster",
  "support",
  "help",
  "info",
  "hello",
  "team",
  "marketing",
  "offers",
  "promo",
  "news",
  "digest",
  "billing",
  "receipts",
  "orders",
  "shipping",
  "careers",
  "jobs",
  "recruiting",
  "security",
  "verify",
  "verification",
  "otp",
];

// Domains whose mail is almost never a human writing to you personally.
const AUTOMATED_DOMAINS = [
  "linkedin.com",
  "facebookmail.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "naukri.com",
  "indeed.com",
  "internshala.com",
  "wellfound.com",
  "glassdoor.com",
  "amazon.in",
  "amazon.com",
  "flipkart.com",
  "myntra.com",
  "swiggy.in",
  "zomato.com",
  "netflix.com",
  "spotify.com",
  "paytm.com",
  "phonepe.com",
  "razorpay.com",
  "stripe.com",
  "paypal.com",
  "google.com",
  "accounts.google.com",
  "github.com",
  "vercel.com",
  "medium.com",
  "substack.com",
];

const SOCIAL_DOMAINS = [
  "facebookmail.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "reddit.com",
  "pinterest.com",
  "snapchat.com",
  "threads.net",
];

const JOB_DOMAINS = [
  "linkedin.com",
  "naukri.com",
  "indeed.com",
  "internshala.com",
  "wellfound.com",
  "glassdoor.com",
  "foundit.in",
  "shine.com",
  "angel.co",
  "greenhouse.io",
  "lever.co",
  "workday.com",
  "smartrecruiters.com",
];

function domainOf(email = "") {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase();
}

function localOf(email = "") {
  const at = email.lastIndexOf("@");
  return at === -1 ? email.toLowerCase() : email.slice(0, at).toLowerCase();
}

function domainMatches(email, domains) {
  const domain = domainOf(email);
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Is this sender a machine rather than a person?
 * Automated senders are never categorised as People.
 */
export function isAutomatedSender(email = "") {
  if (!email) return true;
  const local = localOf(email).replace(/[._-]+/g, "-");
  if (AUTOMATED_LOCAL_PARTS.some((p) => local === p || local.startsWith(`${p}-`) || local.endsWith(`-${p}`))) {
    return true;
  }
  // e.g. alerts@, hdfcbank-alerts@, notifications-noreply@
  if (/(no-?reply|notification|alert|mailer|newsletter)/.test(local)) return true;
  if (domainMatches(email, AUTOMATED_DOMAINS)) return true;
  // Long random-looking local parts are almost always machines.
  if (/^[a-z0-9]{24,}$/.test(local.replace(/[-_.]/g, ""))) return true;
  return false;
}

const RULES = [
  {
    category: "Security",
    test: ({ text, email }) =>
      /\b(otp|one[- ]time (password|code|pin)|verification code|security code|sign[- ]in (alert|attempt|code)|login (alert|attempt|code)|password reset|reset your password|two[- ]factor|2fa|authentication code|confirm your (identity|email)|verify your (account|email|identity))\b/.test(
        text
      ) || domainOf(email) === "accounts.google.com",
  },
  {
    category: "Payments",
    test: ({ text, email }) =>
      /\b(payment|paid|receipt|invoice|transaction|debited|credited|upi|refund|refunded|bank statement|e-statement|amount (due|paid|received)|bill (generated|due|payment)|your bill|emi|loan statement|credit card statement|wallet|added to your (account|wallet)|money (sent|received)|transfer (successful|complete))\b/.test(
        text
      ) ||
      domainMatches(email, ["paytm.com", "phonepe.com", "razorpay.com", "stripe.com", "paypal.com", "billdesk.com", "ccavenue.com"]),
  },
  {
    category: "Subscriptions",
    test: ({ text, email }) =>
      /\b(subscription|renewal|renew(s|ed|ing)?|auto[- ]renew|membership|your plan|plan (expires|expiring|renewal|upgrade|downgrade)|trial (ends|ending|expires|period)|premium (expires|renewal)|recurring)\b/.test(
        text
      ) || domainMatches(email, ["netflix.com", "spotify.com", "hotstar.com", "primevideo.com"]),
  },
  {
    category: "Orders",
    test: ({ text }) =>
      /\b(order (confirmed|confirmation|placed|shipped|delivered|dispatched|out for delivery|cancelled|update|#)|your order|shipment|shipped|delivered|out for delivery|tracking (id|number)|dispatch|delivery (expected|attempt|update)|arriving (today|tomorrow|by))\b/.test(
        text
      ),
  },
  {
    category: "Jobs",
    test: ({ text, email }) =>
      domainMatches(email, JOB_DOMAINS) ||
      /\b(job (alert|application|opening|opportunity|match)|application (received|submitted|status|update)|interview (invitation|scheduled|round|call)|your application|applied (for|to)|shortlisted|hiring|career(s)? (opportunity|page)|resume (viewed|shortlisted))\b/.test(
        text
      ),
  },
  {
    category: "Social",
    test: ({ labels, email }) =>
      labels.has("CATEGORY_SOCIAL") || domainMatches(email, SOCIAL_DOMAINS),
  },
  {
    category: "Promotions",
    test: ({ text, labels, hasListUnsubscribe }) =>
      labels.has("CATEGORY_PROMOTIONS") ||
      (hasListUnsubscribe &&
        /\b(offer|sale|discount|% off|deal|shop now|limited (time|period)|newsletter|weekly digest|unsubscribe|promo|coupon|free shipping|new arrivals|collection)\b/.test(
          text
        )),
  },
];

/**
 * Classify one chat.
 *
 * @param {object} input
 * @param {string} input.email - the other party's email (1:1 chats)
 * @param {boolean} input.isGroup
 * @param {string} input.text - subjects + snippets, lower-cased by caller or here
 * @param {string[]} input.labels - union of Gmail labelIds across the chat
 * @param {boolean} input.hasListUnsubscribe
 * @returns {string} one of CATEGORIES
 */
export function classifyChat({ email = "", isGroup = false, text = "", labels = [], hasListUnsubscribe = false } = {}) {
  const ctx = {
    email: email.toLowerCase(),
    text: ` ${String(text).toLowerCase()} `,
    labels: new Set(labels),
    hasListUnsubscribe,
  };

  // Group chats with real participants are conversations, unless the content
  // is unambiguously transactional (rare). Keep groups in People.
  if (isGroup) return "People";

  for (const rule of RULES) {
    if (rule.test(ctx)) return rule.category;
  }

  if (ctx.labels.has("CATEGORY_UPDATES") || ctx.labels.has("CATEGORY_FORUMS")) {
    return "Updates";
  }
  if (hasListUnsubscribe) return "Promotions";
  if (isAutomatedSender(ctx.email)) return "Updates";
  return "People";
}
