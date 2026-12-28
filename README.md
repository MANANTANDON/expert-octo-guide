# MailChat

**Your Gmail inbox, as chats.** Every person (or group of people) you email is
one ongoing chat — like WhatsApp — instead of a pile of separate mails.
Payments, subscriptions, orders, jobs and OTPs get their own categories
instead of clogging your Primary tab.

This is a real product in the making, built in phases:

| Phase | What | Status |
|---|---|---|
| 0 | Clickable prototype with dummy data | Done (separate space) |
| 1 | Real Gmail, read-only | Done |
| **2** | **Full client: send + sync** | **This codebase** |
| 3 | Public launch: Google verification + CASA assessment | Planned |

Phase 2 requests the **`gmail.modify`** scope: MailChat can read, send and
organise your mail in sync with Gmail. It deliberately never requests the
full-access scope, so nothing can be permanently deleted bypassing Trash.

---

## Upgrading from Phase 1

1. Unzip Phase 2 over your existing copy (your `.env.local` is preserved;
   no new env vars, no new dependencies — `npm install` isn't needed).
2. Restart `npm run dev` and hard-refresh the tab.
3. **Sign out and sign in again.** Your Phase 1 sign-in only granted
   read-only access; Google needs you to approve the new permission
   (read, send and organise) before sending/syncing will work. Same
   Google Cloud project, nothing to change there. If you skip this,
   MailChat will tell you to re-sign-in the first time you try to send
   or organise mail.

## Run it locally (fresh setup)

### 1. Install

```bash
npm install
```

### 2. Create your Google OAuth client (one-time, ~5 minutes)

MailChat talks to Gmail using **your own** Google Cloud project, so your mail
never passes through anyone else's credentials.

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create
   a new project (e.g. `mailchat-dev`).
2. **Enable the Gmail API:** APIs & Services → Library → search
   "Gmail API" → Enable.
3. **OAuth consent screen:** APIs & Services → OAuth consent screen →
   User type **External** → fill in app name (`MailChat`) and your email →
   Save. On the **Test users** step, add your own Gmail address.
   (While the app is in "Testing", only test users can sign in — that's
   exactly what we want for now. No Google review is needed.)
4. **Create credentials:** APIs & Services → Credentials → Create
   credentials → OAuth client ID → Application type **Web application**.
5. Under **Authorised redirect URIs**, add exactly:

   ```
   http://localhost:3000/api/auth/callback/google
   ```

6. Copy the **Client ID** and **Client secret**.

### 3. Configure environment

```bash
cp .env.example .env.local
```

Fill in `.env.local`:

```bash
GOOGLE_CLIENT_ID=<your client id>
GOOGLE_CLIENT_SECRET=<your client secret>
NEXTAUTH_SECRET=<output of: openssl rand -base64 32>
NEXTAUTH_URL=http://localhost:3000
```

### 4. Start

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click
**Continue with Google**, and approve Gmail access (read, send and
organise). Your most recent mail (most recent 300 messages per page, older mail loads on scroll)
loads as chats.

> If env vars are missing, the app still boots and shows a setup screen
> listing exactly what's missing — it won't crash.

### Tests & production build

```bash
npm test        # unit tests: grouping, classification, read state, MIME
npm run build   # production build
npm start       # serve the production build
```

### 2-minute live test

1. Open an unread chat → check Gmail itself now shows that mail as read.
2. Send yourself a message from the "Notes to self" chat (or compose to
   your own address) → it should appear with a single tick, land in
   Gmail's Sent, and arrive in your inbox within ~30 seconds without
   refreshing.
3. Archive a chat → it leaves the list; check Gmail (mail out of Inbox,
   still in All Mail). Undo from the toast.
4. Delete a throwaway chat → confirmation shows the mail count; mails
   land in Gmail Trash. Undo from the toast — or open **Trash** in the
   left pane, open the chat, and hit **Restore**.

---

## What Phase 2 does

- **Read state syncs.** Opening a chat (or Mark as read) removes the
  UNREAD label in Gmail; Mark as unread adds it back to the chat's latest
  incoming mail. Badges clear instantly via a thin local layer, then
  reconcile against Gmail — Gmail is the source of truth, so marking mail
  unread in Gmail itself brings the badge back here.
- **Sending.** Reply from the composer (Enter sends, Shift+Enter for a
  new line). 1:1 chats mail that person; group chats mail the latest
  sender in To and everyone else in Cc. The subject defaults to
  `Re: <latest topic>` — tap the Topic line to change it and start a new
  topic (fresh thread) with the same people. Replies carry proper
  In-Reply-To/References threading headers.
- **Honest ticks.** ◷ while sending, a single ✓ once Gmail accepts the
  mail. Email has no reliable delivered/read receipts, so MailChat never
  shows fake double/blue ticks. A failed send stays in the chat with
  Retry / Delete.
- **New chats.** The pink + button opens compose (To, Cc, subject,
  message, attachments). Cc-ing several people creates a group chat.
  After sending, the chat opens at the top of the list.
- **Attachments.** Paperclip in the composer and compose, up to 10 files.
  Gmail caps a mail at 25MB; MailChat warns past 10MB of files and blocks
  past 18MB (encoding inflates them). Receiving/preview works as before.
- **Archive / unarchive** from the row menu or chat header menu, synced
  to Gmail (INBOX label), with Undo. Unarchive returns incoming mail to
  the Inbox (never your sent copies).
- **Delete chat** asks first, states the exact mail count, offers
  Archive as the softer option, and moves the mails to Gmail Trash
  (recoverable for 30 days) with an Undo toast. No permanent delete.
- **Trash view** in the left pane lists your trashed mail grouped into
  chats. Open one to read it (replying is disabled there) and restore it
  from the banner, row menu or chat menu — restoring moves its mail out
  of Trash and back into your chats. There is deliberately no
  permanent-delete button: the `gmail.modify` permission can't do it,
  and MailChat doesn't request Google's full-access scope. Gmail deletes
  trash automatically after 30 days.
- **Categories** are chips on a single scrollable row (All, People,
  Payments, …) with a small dot when a category has unread mail — no
  numbers on chips, and no separate Unread tab; unread badges and dots
  carry that signal.
- **Star/unstar** a chat (stars its latest mail; unstar clears all
  starred mail in the chat), synced to Gmail.
- **Forward** any mail (hover/tap ↪ Forward) into a prefilled compose.
  Text only for now — attachments aren't carried over.
- **Auto-refresh** (from Phase 1): 30-second `historyId` polling while
  the tab is visible, instant refresh on focus, no flicker, scroll and
  drafts preserved, optimistic sends reconcile with Gmail's copy without
  duplicates.

### Still local / honest limitations

- **Pin and mute** are saved in `localStorage` on this device only
  (labelled in the UI) until the database phase.
- **Stateless**: no database yet. Each load re-fetches recent mail
  (300 messages per page, older mail loads on scroll) and groups it in memory; chat detail loads
  the latest 100 mails in a chat. Search covers loaded mail. A later
  phase adds Postgres + `historyId` incremental sync + Pub/Sub push for
  full history and true real-time updates.
- **Avatars** are coloured initials for now (photo/logo chain is a later
  polish step).
- **BCC** stays honest: blind-copied recipients are invisible to others
  by design, so they see a normal chat — MailChat can't and won't reveal
  who was BCC'd.

## How it works

```
Browser ── NextAuth (Google OAuth, gmail.modify) ── encrypted session cookie
   │                                                        (tokens server-side only)
   ├── GET  /api/chats       → list recent mail → metadata → group into chats
   ├── POST /api/chat        → full messages for one chat (MIME parsed)
   ├── POST /api/send        → build RFC 822 MIME → Gmail messages.send
   ├── POST /api/modify      → read/unread/archive/star (batchModify),
   │                           trash/untrash (per-message endpoints)
   ├── GET  /api/check       → light historyId check for auto-refresh
   └── GET  /api/attachment  → stream one attachment from Gmail on demand
```

- **Grouping** (`src/lib/grouping.js`): a chat is identified by its
  participant set (From + To + Cc, minus you), not by subject or thread.
  One person = one chat; adding a CC makes a group chat. Plus-tags and
  googlemail aliases count as you.
- **Categories** (`src/lib/classify.js`): rule-based — People, Payments,
  Subscriptions, Orders, Jobs, Security, Promotions, Social, Updates.
  Automated senders (`no-reply@`, `notifications@`, …) are never People.
  Category chips are a single-row scroll carousel with **no numbers** —
  just a highlighted dot when a category has unread mail.
- **Outgoing MIME** (`src/lib/mime.js`, pure + tested): UTF-8
  subjects/bodies/names, header-injection sanitisation, reply To/Cc
  splitting, threading headers, multipart attachments, and the
  action→label mapping for `/api/modify` (an allowlist — clients can
  never set arbitrary labels). Sends are never auto-retried, so a mail
  can't silently go out twice.
- **Rich mail**: plain text renders as a bubble; HTML mail becomes an
  expandable card rendered in a sandboxed iframe with scripts stripped and
  remote images (tracking pixels) blocked until you tap "Show images".
  OTP codes get a copyable card; payment amounts get a payment card.
- **Auth** (`src/lib/auth.js`): NextAuth v4, Google provider, offline
  access + consent prompt so a refresh token is issued; access tokens are
  refreshed server-side when they expire. Tokens are never sent to the
  browser — the session exposes identity only. The From header on sent
  mail always comes from the session, never from the client.

## Production backlog

- **Real DPs/avatars** (deferred to production): Gmail's API returns no
  sender photos. Plan: Google Contacts photos via People API
  (`contacts.readonly`), company logos by domain, Gravatar, initials as
  the final fallback.

## Security & the road to public launch

- Scope is `gmail.modify` — read, send, organise, trash. Never the
  full-access scope: permanent deletion bypassing Trash is not a feature.
- HTML mail: sandboxed iframe (`sandbox=""`), active content stripped,
  remote images blocked by default.
- Gmail read/modify scopes are **restricted scopes**. Personal use and
  test users need no review. Public sign-up requires Google OAuth
  verification plus an annual **CASA security assessment** because mail
  data passes through the server. That's a planned, budgeted Phase 3 gate —
  the architecture (server-side tokens, no mail storage yet, deletion
  story) is being kept assessment-ready from the start.

## Project structure

```
src/
  pages/
    index.js                 App shell + state + optimistic sync handlers
    api/
      auth/[...nextauth].js  Google sign-in
      chats.js               Grouped chat list (?view=trash for Trash)
      check.js               Light historyId check for auto-refresh polling
      chat.js                Full messages for one chat
      send.js                Send mail (MIME built server-side)
      modify.js              Read/archive/star/trash label actions
      attachment.js          Attachment download (streamed)
      setup.js               Env/setup status (names only)
  components/
    ChatList.js              Sidebar + chat list + category chip carousel
    Conversation.js          Conversation pane, composer, info slide-over
    ComposeModal.js          New-chat / forward compose
    MessageBubble.js         Bubbles, OTP/payment/HTML cards, attachments
    attachments.js           Attachment picking/reading for sending
    Screens.js               Sign-in / setup / loading screens
    Avatar.js
    Icon.js                  Quiet line icons (no emoji glyphs)
  lib/
    auth.js                  NextAuth config + token refresh
    gmail.js                 Gmail API client (fetch, retry, MIME parse)
    grouping.js              Participant-set chat grouping (pure, tested)
    mime.js                  Outgoing MIME + modify payloads (pure, tested)
    readState.js             Optimistic read state + reconciliation (tested)
    classify.js              Rule-based categories (pure, tested)
    parse.js                 OTP/payment parsers, HTML hardening (tested)
    format.js                Time/date formatting
  styles/globals.css         WhatsApp-desktop-style UI, dark + light, #FA2B4E
tests/                       node --test unit tests (fictional fixtures only)
```

Conventions: JSX (no TypeScript), `@/` import alias, `src/` structure.
