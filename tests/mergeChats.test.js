import test from "node:test";
import assert from "node:assert/strict";
import { mergeChats } from "../src/lib/mergeChats.js";

const chat = (id, ids, lastActivity, extra = {}) => ({
  id,
  messageIds: ids,
  unreadMessageIds: [],
  inboxMessageIds: ids,
  incomingMessageIds: ids,
  starredMessageIds: [],
  trashedMessageIds: [],
  messageCount: ids.length,
  unreadCount: 0,
  starred: false,
  trashed: false,
  archived: false,
  lastActivity,
  lastMessage: { id: ids[ids.length - 1], internalDate: lastActivity },
  searchText: id,
  ...extra,
});

test("older page merges into same chat and sorts by activity", () => {
  const merged = mergeChats(
    [chat("a", ["m3"], 300), chat("b", ["m2"], 200)],
    [chat("a", ["m1"], 100), chat("c", ["m0"], 50)]
  );
  assert.deepEqual(merged.map((c) => c.id), ["a", "b", "c"]);
  assert.deepEqual(merged[0].messageIds.sort(), ["m1", "m3"]);
  assert.equal(merged[0].messageCount, 2);
  assert.equal(merged[0].lastMessage.id, "m3");
});
