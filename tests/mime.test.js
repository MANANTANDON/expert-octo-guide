import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMimeMessage,
  chatParticipantKey,
  encodeHeaderText,
  formatAddress,
  forwardSubject,
  isValidEmail,
  parseRecipientInput,
  participantKey,
  replyRecipients,
  replySubject,
  sanitiseHeaderValue,
  toBase64Url,
  validateModifyInput,
  validateSendInput,
} from "../src/lib/mime.js";

const ME = "me@example.com";
const FIXED_DATE = new Date("2026-12-28T10:00:00Z");

function decodeBase64Url(raw) {
  return Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf-8");
}

test("isValidEmail accepts real addresses, rejects junk", () => {
  assert.ok(isValidEmail("priya.sharma+work@example.co.in"));
  assert.ok(!isValidEmail("not-an-email"));
  assert.ok(!isValidEmail("a@b"));
  assert.ok(!isValidEmail("a b@c.com"));
  assert.ok(!isValidEmail("a@c.com\r\nBcc: evil@example.com"));
  assert.ok(!isValidEmail(""));
});

test("header sanitisation strips injection attempts", () => {
  assert.equal(
    sanitiseHeaderValue("Hello\r\nBcc: evil@example.com"),
    "Hello Bcc: evil@example.com"
  );
  const mime = buildMimeMessage({
    from: { name: "Me\r\nX-Injected: 1", email: ME },
    to: [{ name: "", email: "priya@example.com" }],
    subject: "Hi\r\nBcc: evil@example.com",
    text: "body",
    date: FIXED_DATE,
  });
  const headerBlock = mime.split("\r\n\r\n")[0];
  assert.ok(!/^Bcc:/m.test(headerBlock));
  assert.ok(!/^X-Injected:/m.test(headerBlock));
});

test("UTF-8 subject and body survive MIME encoding", () => {
  const mime = buildMimeMessage({
    from: { name: "मनन", email: ME },
    to: [{ name: "Priya 🎉", email: "priya@example.com" }],
    subject: "कल मिलते हैं — café ☕",
    text: "पहली line\nsecond line ✓",
    date: FIXED_DATE,
  });
  assert.match(mime, /Subject: =\?UTF-8\?B\?/);
  // Decode the subject encoded-words back.
  const subjectLine = mime.match(/Subject: ((?:=\?UTF-8\?B\?[^?]+\?=(?:\r\n )?)+)/)[1];
  const decoded = subjectLine
    .split(/\r\n /)
    .map((word) => Buffer.from(word.match(/\?B\?([^?]+)\?=/)[1], "base64").toString("utf-8"))
    .join("");
  assert.equal(decoded, "कल मिलते हैं — café ☕");
  const bodyBase64 = mime.split("\r\n\r\n")[1].replace(/\r\n/g, "");
  assert.equal(
    Buffer.from(bodyBase64, "base64").toString("utf-8"),
    "पहली line\r\nsecond line ✓"
  );
});

test("plain ASCII headers pass through; names are quoted when needed", () => {
  assert.equal(encodeHeaderText("Weekly update"), "Weekly update");
  assert.equal(formatAddress({ name: "Priya Sharma", email: "p@example.com" }), "Priya Sharma <p@example.com>");
  assert.equal(formatAddress({ name: "Sharma, Priya", email: "p@example.com" }), '"Sharma, Priya" <p@example.com>');
  assert.equal(formatAddress({ name: "", email: "p@example.com" }), "p@example.com");
});

test("reply/forward subjects don't stack prefixes", () => {
  assert.equal(replySubject("Invoice #42"), "Re: Invoice #42");
  assert.equal(replySubject("Re: Re: Invoice #42"), "Re: Invoice #42");
  assert.equal(replySubject("Fwd: Hello"), "Re: Hello");
  assert.equal(replySubject(""), "Re: (no subject)");
  assert.equal(forwardSubject("Re: Hello"), "Fwd: Hello");
});

test("reply recipients: 1:1, group To/CC split, self chat", () => {
  const one = { participants: [{ name: "Priya", email: "priya@example.com" }] };
  assert.deepEqual(replyRecipients(one, null, ME), {
    to: [{ name: "Priya", email: "priya@example.com" }],
    cc: [],
  });

  const group = {
    participants: [
      { name: "Asha", email: "asha@example.com" },
      { name: "Rohan", email: "rohan@example.com" },
      { name: "Priya", email: "priya@example.com" },
    ],
  };
  const latestIncoming = {
    fromSelf: false,
    from: { name: "Rohan", email: "rohan@example.com" },
    to: [{ name: "", email: ME }],
    cc: [],
  };
  const split = replyRecipients(group, latestIncoming, ME);
  assert.deepEqual(split.to.map((p) => p.email), ["rohan@example.com"]);
  assert.deepEqual(split.cc.map((p) => p.email).sort(), ["asha@example.com", "priya@example.com"]);

  const latestMine = {
    fromSelf: true,
    from: { name: "", email: ME },
    to: [{ name: "Priya", email: "priya@example.com" }],
    cc: [{ name: "Asha", email: "asha@example.com" }],
  };
  const mineSplit = replyRecipients(group, latestMine, ME);
  assert.deepEqual(mineSplit.to.map((p) => p.email), ["priya@example.com"]);
  assert.equal(mineSplit.cc.length, 2);

  assert.deepEqual(replyRecipients({ participants: [] }, null, ME), {
    to: [{ name: "", email: ME }],
    cc: [],
  });
});

test("participant keys match chat identity, self excluded", () => {
  assert.equal(
    participantKey(["priya@example.com", ME, "asha@example.com"], ME),
    "asha@example.com|priya@example.com"
  );
  assert.equal(participantKey([ME], ME), "__self__");
  assert.equal(
    chatParticipantKey({ participants: [{ email: "priya@example.com" }] }, ME),
    "priya@example.com"
  );
});

test("parseRecipientInput handles commas, names, dupes and junk", () => {
  const { valid, invalid } = parseRecipientInput(
    "priya@example.com, Asha <asha@example.com>; priya@example.com, nope"
  );
  assert.deepEqual(valid.map((p) => p.email), ["priya@example.com", "asha@example.com"]);
  assert.equal(valid[1].name, "Asha");
  assert.deepEqual(invalid, ["nope"]);
});

test("threading headers are included and validated", () => {
  const mime = buildMimeMessage({
    from: { name: "", email: ME },
    to: [{ name: "", email: "priya@example.com" }],
    subject: "Re: Hello",
    text: "hi",
    inReplyTo: "<abc123@mail.example.com>",
    references: "<root@mail.example.com>",
    date: FIXED_DATE,
  });
  assert.match(mime, /In-Reply-To: <abc123@mail\.example\.com>/);
  assert.match(mime, /References: <root@mail\.example\.com> <abc123@mail\.example\.com>/);

  const junk = buildMimeMessage({
    from: { name: "", email: ME },
    to: [{ name: "", email: "priya@example.com" }],
    subject: "Hi",
    text: "hi",
    inReplyTo: "not-a-message-id\r\nBcc: evil@example.com",
    date: FIXED_DATE,
  });
  assert.ok(!/In-Reply-To:/.test(junk));
});

test("attachments produce multipart/mixed with encoded filename", () => {
  const data = Buffer.from("hello attachment").toString("base64");
  const mime = buildMimeMessage({
    from: { name: "", email: ME },
    to: [{ name: "", email: "priya@example.com" }],
    subject: "File",
    text: "attached",
    attachments: [{ filename: "रिपोर्ट final.pdf", mimeType: "application/pdf", data }],
    date: FIXED_DATE,
    boundary: "TESTBOUNDARY",
  });
  assert.match(mime, /Content-Type: multipart\/mixed; boundary="TESTBOUNDARY"/);
  assert.match(mime, /--TESTBOUNDARY--/);
  assert.match(mime, /Content-Disposition: attachment; filename="[^"]*"; filename\*=UTF-8''/);
  assert.ok(mime.includes(data));
  // Text part still present and decodable.
  assert.match(mime, /Content-Type: text\/plain; charset="UTF-8"/);
});

test("toBase64Url round-trips UTF-8", () => {
  const raw = "Subject: café\r\n\r\nbody ✓\r\n";
  const encoded = toBase64Url(raw);
  assert.ok(!/[+/=]/.test(encoded));
  assert.equal(decodeBase64Url(encoded), raw);
});

test("validateSendInput normalises and rejects bad payloads", () => {
  const ok = validateSendInput(
    {
      to: ["Priya@Example.com"],
      cc: [{ name: "Asha", email: "asha@example.com" }, "priya@example.com"],
      subject: "Hi",
      text: "hello",
      threadId: "thread_1",
    },
    ME
  );
  assert.deepEqual(ok.to, [{ name: "", email: "priya@example.com" }]);
  assert.deepEqual(ok.cc.map((p) => p.email), ["asha@example.com"]); // dupe of To dropped
  assert.equal(ok.threadId, "thread_1");

  assert.throws(() => validateSendInput({ to: [], text: "x" }, ME), /recipient/);
  assert.throws(() => validateSendInput({ to: ["junk"], text: "x" }, ME), /Invalid email/);
  assert.throws(() => validateSendInput({ to: ["a@example.com"], text: "  " }, ME), /Write a message/);
  assert.throws(
    () =>
      validateSendInput(
        { to: ["a@example.com"], text: "x", attachments: [{ filename: "a.bin", data: "!!!" }] },
        ME
      ),
    /attachment/
  );
  const badThread = validateSendInput(
    { to: ["a@example.com"], text: "x", threadId: "../../etc" },
    ME
  );
  assert.equal(badThread.threadId, null);
});

test("validateModifyInput maps actions to batchModify payloads", () => {
  assert.deepEqual(validateModifyInput({ action: "read", ids: ["m1", "m1", "m2"] }), {
    action: "read",
    ids: ["m1", "m2"],
    payload: { ids: ["m1", "m2"], addLabelIds: [], removeLabelIds: ["UNREAD"] },
  });
  assert.deepEqual(validateModifyInput({ action: "archive", ids: ["m1"] }).payload, {
    ids: ["m1"],
    addLabelIds: [],
    removeLabelIds: ["INBOX"],
  });
  assert.deepEqual(validateModifyInput({ action: "unarchive", ids: ["m1"] }).payload.addLabelIds, ["INBOX"]);
  assert.equal(validateModifyInput({ action: "trash", ids: ["m1"] }).payload, null);
  assert.throws(() => validateModifyInput({ action: "delete-forever", ids: ["m1"] }), /Unknown action/);
  assert.throws(() => validateModifyInput({ action: "read", ids: [] }), /message IDs/);
  assert.throws(() => validateModifyInput({ action: "read", ids: ["../x"] }), /Malformed/);
});
