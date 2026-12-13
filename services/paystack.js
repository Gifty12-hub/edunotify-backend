const crypto = require("crypto");

const API_URL = "https://api.paystack.co";

function getSecretKey() {
  if (!process.env.PAYSTACK_SECRET_KEY) {
    throw new Error("PAYSTACK_SECRET_KEY is not configured");
  }
  return process.env.PAYSTACK_SECRET_KEY;
}

async function request(path, options = {}) {
  const secretKey = getSecretKey();
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        ...options.headers,
      },
    });
  } catch {
    throw new Error("Could not reach Paystack. Please try again.");
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.status) {
    throw new Error(payload?.message || "Paystack could not complete the request");
  }
  return payload.data;
}

function initializeTransaction({ email, amount, reference, callbackUrl, metadata }) {
  return request("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email,
      amount,
      currency: "GHS",
      reference,
      callback_url: callbackUrl,
      metadata,
    }),
  });
}

function verifyTransaction(reference) {
  return request(`/transaction/verify/${encodeURIComponent(reference)}`);
}

function hasValidWebhookSignature(rawBody, signature) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== "string") return false;
  const expected = Buffer.from(
    crypto.createHmac("sha512", getSecretKey()).update(rawBody).digest("hex"),
    "hex"
  );
  let received;
  try {
    received = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

module.exports = { initializeTransaction, verifyTransaction, hasValidWebhookSignature, getSecretKey };
