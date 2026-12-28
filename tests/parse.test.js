import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractOtp,
  extractPayment,
  sanitiseHtmlMail,
  htmlToText,
} from "../src/lib/parse.js";

test("extractOtp finds codes near OTP keywords", () => {
  assert.equal(extractOtp("Your OTP is 482913. Valid for 10 minutes."), "482913");
  assert.equal(extractOtp("Use verification code 7712 to continue"), "7712");
  assert.equal(extractOtp("482913 is your one-time password"), "482913");
});

test("extractOtp ignores unrelated numbers", () => {
  assert.equal(extractOtp("Your order 12345678 has shipped"), null);
  assert.equal(extractOtp("Invoice total 1299 due tomorrow"), null);
  assert.equal(extractOtp(""), null);
});

test("extractPayment finds rupee amounts", () => {
  assert.deepEqual(extractPayment("Rs.1,299.00 debited from your account"), {
    currency: "₹",
    amount: "1,299.00",
    raw: "Rs.1,299.00",
  });
  assert.equal(extractPayment("You paid ₹499 to the store").amount, "499");
  assert.equal(extractPayment("No money here"), null);
});

test("sanitiseHtmlMail strips scripts, handlers and remote images by default", () => {
  const dirty =
    '<p onclick="evil()">Hi</p><script>alert(1)</script>' +
    '<img src="https://tracker.example/pixel.gif">' +
    '<a href="javascript:evil()">click</a>';
  const clean = sanitiseHtmlMail(dirty);
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(!clean.includes(' src="https://tracker.example'));
  assert.ok(clean.includes("data-blocked-src"));

  const withImages = sanitiseHtmlMail(dirty, { showImages: true });
  assert.ok(withImages.includes('src="https://tracker.example/pixel.gif"'));
  assert.ok(!withImages.includes("<script"));
});

test("htmlToText produces readable fallback text", () => {
  assert.equal(
    htmlToText("<p>Hello <b>world</b></p><p>Second &amp; line</p>"),
    "Hello world\nSecond & line"
  );
});
