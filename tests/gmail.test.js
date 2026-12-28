import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getProfile,
  batchModify,
  fetchRecentMessageMetadata,
  fetchTrashMessageMetadata,
  GmailError,
} from "../src/lib/gmail.js";

// Regression: gmailFetch destructured `body` from options and later declared
// `const body` for the error payload, so every live Gmail call threw
// "Cannot access 'body' before initialization" (TDZ). These tests exercise
// the real fetch path with a mocked global fetch.

function mockFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = original;
  };
}

test("getProfile succeeds through gmailFetch (no TDZ on body)", async () => {
  const restore = mockFetch(async () => ({
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        emailAddress: "me@example.com",
        messagesTotal: 42,
        historyId: "123",
      }),
  }));
  try {
    const profile = await getProfile("token");
    assert.equal(profile.email, "me@example.com");
    assert.equal(profile.historyId, "123");
  } finally {
    restore();
  }
});

test("batchModify sends a JSON body and succeeds", async () => {
  let seen = null;
  const restore = mockFetch(async (url, init) => {
    seen = { url: String(url), init };
    return { ok: true, status: 200, text: async () => "{}" };
  });
  try {
    await batchModify("token", { ids: ["a", "b"], removeLabelIds: ["UNREAD"] });
    assert.match(seen.url, /batchModify/);
    assert.equal(seen.init.method, "POST");
    assert.deepEqual(JSON.parse(seen.init.body).ids, ["a", "b"]);
  } finally {
    restore();
  }
});

test("Gmail error payload surfaces its message", async () => {
  const restore = mockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: { message: "Insufficient Permission" } }),
  }));
  try {
    await assert.rejects(getProfile("token"), (err) => {
      assert.ok(err instanceof GmailError);
      assert.equal(err.status, 403);
      assert.equal(err.message, "Insufficient Permission");
      return true;
    });
  } finally {
    restore();
  }
});

test("batchModify handles Gmail's 204 No Content response", async () => {
  const restore = mockFetch(async () => ({
    ok: true,
    status: 204,
    text: async () => "",
    json: async () => {
      throw new SyntaxError("Unexpected end of JSON input");
    },
  }));
  try {
    await batchModify("token", { ids: ["a"], removeLabelIds: ["UNREAD"] });
  } finally {
    restore();
  }
});

test("trash fetch lists labelIds=TRASH with includeSpamTrash, main list excludes trash", async () => {
  const urls = [];
  const restore = mockFetch(async (url) => {
    urls.push(String(url));
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ messages: [] }),
    };
  });
  try {
    await fetchTrashMessageMetadata("token");
    const trashUrl = new URL(urls[0]);
    assert.equal(trashUrl.searchParams.get("labelIds"), "TRASH");
    assert.equal(trashUrl.searchParams.get("includeSpamTrash"), "true");

    urls.length = 0;
    await fetchRecentMessageMetadata("token");
    const mainUrl = new URL(urls[0]);
    assert.match(mainUrl.searchParams.get("q"), /-in:trash/);
    assert.equal(mainUrl.searchParams.get("includeSpamTrash"), null);
  } finally {
    restore();
  }
});
