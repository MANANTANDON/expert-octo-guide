import { test } from "node:test";
import assert from "node:assert/strict";
import {
  groupMessagesIntoChats,
  parseAddressList,
  normaliseEmail,
  isSelfEmail,
} from "../src/lib/grouping.js";

const SELF = "me@example.com";

function msg(id, { from, to, cc, subject = "", snippet = "", labels = ["INBOX"], date = 1000, listUnsubscribe } = {}) {
  const headers = { from, to, subject };
  if (cc) headers.cc = cc;
  if (listUnsubscribe) headers["list-unsubscribe"] = listUnsubscribe;
  return { id, threadId: `t-${id}`, snippet, labelIds: labels, internalDate: date, headers };
}

test("parseAddressList handles names, quotes and bare emails", () => {
  const parsed = parseAddressList('"Sharma, Priya" <Priya@Example.com>, rahul@example.com');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, "Sharma, Priya");
  assert.equal(parsed[0].email, "priya@example.com");
  assert.equal(parsed[1].email, "rahul@example.com");
});

test("plus-tags and googlemail count as self", () => {
  assert.equal(normaliseEmail("Me+shopping@googlemail.com"), "me@gmail.com");
  assert.ok(isSelfEmail("me+alerts@example.com", SELF));
  assert.ok(!isSelfEmail("other@example.com", SELF));
});

test("all mail from one person is one chat, whatever the subject", () => {
  const chats = groupMessagesIntoChats(
    [
      msg("1", { from: "Priya <priya@example.com>", to: SELF, subject: "Dinner?", date: 1000 }),
      msg("2", { from: SELF, to: "priya@example.com", subject: "Re: Dinner?", labels: ["SENT"], date: 2000 }),
      msg("3", { from: "Priya <priya@example.com>", to: SELF, subject: "Completely new topic", date: 3000 }),
    ],
    SELF
  );
  assert.equal(chats.length, 1);
  assert.equal(chats[0].title, "Priya");
  assert.equal(chats[0].messageCount, 3);
  assert.equal(chats[0].isGroup, false);
  assert.equal(chats[0].category, "People");
  assert.equal(chats[0].lastMessage.subject, "Completely new topic");
});

test("CC makes a group chat, separate from the 1:1 chat", () => {
  const chats = groupMessagesIntoChats(
    [
      msg("1", { from: "Priya <priya@example.com>", to: SELF, date: 1000 }),
      msg("2", {
        from: "Priya <priya@example.com>",
        to: SELF,
        cc: "Rahul <rahul@example.com>",
        subject: "Design review",
        date: 2000,
      }),
      msg("3", {
        from: "Rahul <rahul@example.com>",
        to: "priya@example.com",
        cc: SELF,
        subject: "Re: Design review",
        date: 3000,
      }),
    ],
    SELF
  );
  assert.equal(chats.length, 2);
  const group = chats.find((c) => c.isGroup);
  assert.ok(group);
  assert.equal(group.participants.length, 2);
  assert.equal(group.messageCount, 2);
  assert.equal(group.category, "People");
});

test("unread counts incoming UNREAD only; archived needs incoming non-inbox mail", () => {
  const chats = groupMessagesIntoChats(
    [
      msg("1", { from: "Bank <alerts@bank.example>", to: SELF, labels: ["UNREAD"], subject: "Statement", date: 1000 }),
      msg("2", { from: SELF, to: "friend@example.com", labels: ["SENT"], date: 2000 }),
    ],
    SELF
  );
  const bank = chats.find((c) => c.participants[0].email.includes("bank"));
  assert.equal(bank.unreadCount, 1);
  assert.equal(bank.archived, true);
  const sentOnly = chats.find((c) => c.participants[0].email.includes("friend"));
  assert.equal(sentOnly.archived, false);
});

test("name fallback is the email address; initials avatar always exists", () => {
  const chats = groupMessagesIntoChats(
    [msg("1", { from: "someone@startup.example", to: SELF, date: 1000 })],
    SELF
  );
  assert.equal(chats[0].title, "someone@startup.example");
  assert.ok(chats[0].avatar.initials.length >= 1);
  assert.ok(chats[0].avatar.colour.startsWith("#"));
});

test("chats sort newest first", () => {
  const chats = groupMessagesIntoChats(
    [
      msg("1", { from: "a@example.com", to: SELF, date: 1000 }),
      msg("2", { from: "b@example.com", to: SELF, date: 5000 }),
      msg("3", { from: "c@example.com", to: SELF, date: 3000 }),
    ],
    SELF
  );
  assert.deepEqual(
    chats.map((c) => c.participants[0].email),
    ["b@example.com", "c@example.com", "a@example.com"]
  );
});

test("trashed mail groups into a trashed chat, not archived", () => {
  const chats = groupMessagesIntoChats(
    [
      msg("1", { from: "a@example.com", to: SELF, labels: ["TRASH"], date: 1000 }),
      msg("2", { from: SELF, to: "a@example.com", labels: ["TRASH", "SENT"], date: 2000 }),
      msg("3", { from: "b@example.com", to: SELF, labels: ["INBOX"], date: 3000 }),
    ],
    SELF
  );
  const trashed = chats.find((c) => c.participants[0].email === "a@example.com");
  assert.equal(trashed.trashed, true);
  assert.equal(trashed.archived, false);
  assert.deepEqual(trashed.trashedMessageIds, ["1", "2"]);
  const inbox = chats.find((c) => c.participants[0].email === "b@example.com");
  assert.equal(inbox.trashed, false);
  assert.deepEqual(inbox.trashedMessageIds, []);
});
