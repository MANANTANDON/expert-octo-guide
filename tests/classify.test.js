import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyChat, isAutomatedSender } from "../src/lib/classify.js";

test("OTP mail is Security", () => {
  assert.equal(
    classifyChat({
      email: "no-reply@bank.example",
      text: "Your OTP is 482913. Do not share it.",
    }),
    "Security"
  );
});

test("receipts and bank alerts are Payments, not People", () => {
  assert.equal(
    classifyChat({
      email: "alerts@hdfcbank.example",
      text: "Rs.1,299 debited from your account via UPI. Transaction successful.",
    }),
    "Payments"
  );
});

test("renewals are Subscriptions", () => {
  assert.equal(
    classifyChat({
      email: "info@streaming.example",
      text: "Your subscription renews on 1 Jan. Your plan will auto-renew.",
    }),
    "Subscriptions"
  );
});

test("shipping mail is Orders", () => {
  assert.equal(
    classifyChat({
      email: "ship@store.example",
      text: "Your order has shipped and is out for delivery. Tracking ID 123.",
    }),
    "Orders"
  );
});

test("job platforms and application mail are Jobs", () => {
  assert.equal(
    classifyChat({ email: "jobs-noreply@linkedin.com", text: "New job alert for you" }),
    "Jobs"
  );
  assert.equal(
    classifyChat({
      email: "careers@startup.example",
      text: "Your application was received. Interview invitation to follow.",
    }),
    "Jobs"
  );
});

test("Gmail promotion label and list mail are Promotions", () => {
  assert.equal(
    classifyChat({
      email: "offers@shop.example",
      text: "Big sale, 50% off today",
      labels: ["CATEGORY_PROMOTIONS"],
      hasListUnsubscribe: true,
    }),
    "Promotions"
  );
});

test("a real human is People; automated senders never are", () => {
  assert.equal(
    classifyChat({ email: "priya.sharma@example.com", text: "Are we still on for dinner?" }),
    "People"
  );
  assert.ok(isAutomatedSender("no-reply@anything.example"));
  assert.ok(isAutomatedSender("notifications@anything.example"));
  assert.ok(!isAutomatedSender("priya.sharma@example.com"));
  assert.equal(
    classifyChat({ email: "notifications@random.example", text: "Something happened" }),
    "Updates"
  );
});

test("group chats stay in People", () => {
  assert.equal(
    classifyChat({ isGroup: true, text: "payment receipt attached lol" }),
    "People"
  );
});
