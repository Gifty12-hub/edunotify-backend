const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { hasValidWebhookSignature } = require("../services/paystack");

test("Paystack webhook signature validates the exact raw request body", () => {
  const previousKey = process.env.PAYSTACK_SECRET_KEY;
  const secret = "test-paystack-secret";
  const rawBody = Buffer.from('{"event":"charge.success","data":{"reference":"test-ref"}}');
  process.env.PAYSTACK_SECRET_KEY = secret;
  const signature = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");

  try {
    assert.equal(hasValidWebhookSignature(rawBody, signature), true);
    assert.equal(hasValidWebhookSignature(Buffer.from(`${rawBody.toString()} `), signature), false);
    assert.equal(hasValidWebhookSignature(rawBody, "not-a-signature"), false);
    assert.equal(hasValidWebhookSignature(rawBody.toString(), signature), false);
  } finally {
    if (previousKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = previousKey;
  }
});
