import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyLocalReadState,
  clearReadStateIds,
  effectiveUnreadIds,
  emptyReadState,
  markChatRead,
  markChatUnread,
  markMessagesRead,
  pruneReadState,
  reconcileReadState,
  sanitiseReadState,
} from "../src/lib/readState.js";
import { decodeHtmlEntities, groupMessagesIntoChats } from "../src/lib/grouping.js";

function chat(id, messageIds, unreadMessageIds, extra = {}) {
  return {
    id,
    messageIds,
    unreadMessageIds,
    unreadCount: unreadMessageIds.length,
    lastIncomingId: messageIds[messageIds.length - 1] || null,
    ...extra,
  };
}

test("opening a chat clears its badge; other chats untouched", () => {
  const a = chat("a", ["m1", "m2"], ["m1", "m2"]);
  const b = chat("b", ["m3"], ["m3"]);
  const state = markChatRead(emptyReadState(), a);
  const [nextA, nextB] = applyLocalReadState([a, b], state);
  assert.equal(nextA.unreadCount, 0);
  assert.equal(nextB.unreadCount, 1);
  assert.equal(nextB, b); // identity preserved when unchanged
});

test("new message in a previously-read chat shows unread again", () => {
  const before = chat("a", ["m1"], ["m1"]);
  const state = markChatRead(emptyReadState(), before);
  // Auto-refresh brings m2 (Gmail-unread, not in the local read set).
  const after = chat("a", ["m1", "m2"], ["m1", "m2"]);
  assert.deepEqual(effectiveUnreadIds(after, state), ["m2"]);
  assert.equal(applyLocalReadState([after], state)[0].unreadCount, 1);
});

test("mark unread brings the badge back, even if Gmail says read", () => {
  const a = chat("a", ["m1", "m2"], ["m1", "m2"]);
  let state = markChatRead(emptyReadState(), a);
  assert.equal(applyLocalReadState([a], state)[0].unreadCount, 0);
  state = markChatUnread(state, a);
  assert.equal(applyLocalReadState([a], state)[0].unreadCount, 2);

  // Chat Gmail already considers read: forced-unread still shows a badge.
  const gmailRead = chat("c", ["m9"], []);
  const forced = markChatUnread(emptyReadState(), gmailRead);
  assert.equal(applyLocalReadState([gmailRead], forced)[0].unreadCount, 1);
  // Opening it clears the forced badge again.
  const cleared = markChatRead(forced, gmailRead);
  assert.equal(applyLocalReadState([gmailRead], cleared)[0].unreadCount, 0);
});

test("markMessagesRead only clears the seen IDs", () => {
  const a = chat("a", ["m1", "m2", "m3"], ["m1", "m2", "m3"]);
  const state = markMessagesRead(emptyReadState(), ["m3"]);
  assert.deepEqual(effectiveUnreadIds(a, state), ["m1", "m2"]);
});

test("prune drops IDs outside the fetch window and caps size", () => {
  const a = chat("a", ["m1", "m2"], ["m1"]);
  const state = { read: ["gone1", "m1", "gone2", "m2"], forcedUnread: ["gone3"] };
  assert.deepEqual(pruneReadState(state, [a]), {
    read: ["m1", "m2"],
    forcedUnread: [],
  });
  const many = chat("b", ["a", "b", "c", "d"], []);
  const capped = pruneReadState(
    { read: ["a", "b", "c", "d"], forcedUnread: [] },
    [many],
    2
  );
  assert.deepEqual(capped.read, ["c", "d"]); // most recent kept
});

test("sanitise tolerates junk from storage", () => {
  assert.deepEqual(sanitiseReadState(null), emptyReadState());
  assert.deepEqual(sanitiseReadState("nope"), emptyReadState());
  assert.deepEqual(sanitiseReadState({ read: ["m1", "m1", 42, ""] }), {
    read: ["m1"],
    forcedUnread: [],
  });
});

test("decodeHtmlEntities handles numeric, hex and named entities", () => {
  assert.equal(decodeHtmlEntities("Prudential&#39;s purpose"), "Prudential's purpose");
  assert.equal(decodeHtmlEntities("Fish &amp; Chips &lt;3"), "Fish & Chips <3");
  assert.equal(decodeHtmlEntities("It&#x2019;s &quot;fine&quot;"), "It’s \"fine\"");
  assert.equal(decodeHtmlEntities("a&nbsp;b"), "a b");
  assert.equal(decodeHtmlEntities("plain text"), "plain text");
  assert.equal(decodeHtmlEntities("&unknownentity; stays"), "&unknownentity; stays");
});

test("grouping decodes entities in snippet and subject, exposes unread IDs", () => {
  const chats = groupMessagesIntoChats(
    [
      {
        id: "m1",
        threadId: "t1",
        snippet: "Prudential&#39;s purpose &amp; plans",
        labelIds: ["INBOX", "UNREAD"],
        internalDate: 1000,
        headers: {
          from: "Jobs <jobs@example.com>",
          to: "me@example.com",
          subject: "Your &#39;match&#39; is here",
        },
      },
    ],
    "me@example.com"
  );
  assert.equal(chats.length, 1);
  assert.equal(chats[0].lastMessage.snippet, "Prudential's purpose & plans");
  assert.equal(chats[0].lastMessage.subject, "Your 'match' is here");
  assert.deepEqual(chats[0].unreadMessageIds, ["m1"]);
  assert.equal(chats[0].lastIncomingId, "m1");
  assert.ok(!chats[0].searchText.includes("&#39;"));
});

test("reconcile: Gmail is source of truth once it catches up", () => {
  // Opened in MailChat, sync in flight: Gmail still says UNREAD, local
  // entry kept so the badge stays cleared.
  const inFlight = chat("a", ["m1", "m2"], ["m1", "m2"]);
  let state = markChatRead(emptyReadState(), inFlight);
  state = reconcileReadState(state, [inFlight]);
  assert.equal(applyLocalReadState([inFlight], state)[0].unreadCount, 0);
  assert.deepEqual(state.read.sort(), ["m1", "m2"]);

  // Gmail confirms read: local entries dropped…
  const confirmed = chat("a", ["m1", "m2"], []);
  state = reconcileReadState(state, [confirmed]);
  assert.deepEqual(state, emptyReadState());

  // …so marking unread in Gmail itself later brings the badge back.
  const remarked = chat("a", ["m1", "m2"], ["m2"]);
  assert.equal(applyLocalReadState([remarked], state)[0].unreadCount, 1);
});

test("reconcile: forced-unread hands over to the server label", () => {
  const gmailRead = chat("a", ["m1"], []);
  let state = markChatUnread(emptyReadState(), gmailRead);
  state = reconcileReadState(state, [gmailRead]);
  assert.deepEqual(state.forcedUnread, ["m1"]); // sync not confirmed yet
  const gmailUnread = chat("a", ["m1"], ["m1"]);
  state = reconcileReadState(state, [gmailUnread]);
  assert.deepEqual(state, emptyReadState()); // server label carries it now
  assert.equal(applyLocalReadState([gmailUnread], state)[0].unreadCount, 1);
});

test("clearReadStateIds rolls back a failed sync", () => {
  const a = chat("a", ["m1", "m2"], ["m1", "m2"]);
  const state = markChatRead(emptyReadState(), a);
  const rolledBack = clearReadStateIds(state, ["m1", "m2"]);
  assert.equal(applyLocalReadState([a], rolledBack)[0].unreadCount, 2);
});
