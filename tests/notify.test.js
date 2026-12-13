const test = require("node:test");
const assert = require("node:assert/strict");
const notify = require("../services/notify");

function setEnv(values) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test("Africa's Talking sandbox SMS uses the sandbox API and accepts queued messages", async () => {
  const restoreEnv = setEnv({
    SMS_PROVIDER: "africastalking",
    AT_API_KEY: "test-key",
    AT_USERNAME: "sandbox",
    AT_SENDER_ID: undefined,
    MNOTIFY_API_KEY: undefined,
    MNOTIFY_SENDER_ID: undefined,
  });
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      SMSMessageData: {
        Recipients: [{ statusCode: 100, status: "Sent", messageId: "test-id" }],
      },
    }), { status: 201, headers: { "Content-Type": "application/json" } });
  };

  try {
    const result = await notify.sendSms({ phone: "0244000000", message: "Test" });
    assert.equal(result.providerId, "test-id");
    assert.equal(request.url, "https://api.sandbox.africastalking.com/version1/messaging");
    assert.equal(request.options.headers.apiKey, "test-key");
    assert.equal(
      request.options.body.toString(),
      "username=sandbox&to=%2B233244000000&message=Test"
    );
  } finally {
    global.fetch = originalFetch;
    restoreEnv();
  }
});

test("Africa's Talking SMS reports provider rejection", async () => {
  const restoreEnv = setEnv({
    SMS_PROVIDER: "africastalking",
    AT_API_KEY: "test-key",
    AT_USERNAME: "sandbox",
    MNOTIFY_API_KEY: undefined,
    MNOTIFY_SENDER_ID: undefined,
  });
  const originalFetch = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({
    SMSMessageData: {
      Recipients: [{ statusCode: 401, status: "Invalid Sender" }],
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  try {
    await assert.rejects(
      notify.sendSms({ phone: "0244000000", message: "Test" }),
      /SMS failed: Invalid Sender/
    );
  } finally {
    global.fetch = originalFetch;
    restoreEnv();
  }
});

test("mNotify remains the default when its existing credentials are configured", () => {
  const restoreEnv = setEnv({
    SMS_PROVIDER: undefined,
    MNOTIFY_API_KEY: "configured",
    MNOTIFY_SENDER_ID: "EduNotify",
  });
  try {
    assert.equal(notify.smsProvider(), "mnotify");
  } finally {
    restoreEnv();
  }
});

test("Meta Cloud API is used for WhatsApp when selected", async () => {
  const restoreEnv = setEnv({
    WHATSAPP_PROVIDER: "meta",
    META_WA_TOKEN: "test-meta-token",
    META_WA_PHONE_ID: "test-phone-id",
    META_WA_TEMPLATE_NAME: undefined,
    TWILIO_ACCOUNT_SID: "twilio-account",
    TWILIO_AUTH_TOKEN: "twilio-token",
    TWILIO_WHATSAPP_FROM: "+14155238886",
  });
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ messages: [{ id: "wamid.test" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await notify.sendWhatsApp({ phone: "0244000000", message: "Test" });
    assert.equal(result.providerId, "wamid.test");
    assert.equal(request.url, "https://graph.facebook.com/v23.0/test-phone-id/messages");
    assert.equal(request.options.headers.Authorization, "Bearer test-meta-token");
    assert.deepEqual(JSON.parse(request.options.body), {
      messaging_product: "whatsapp",
      to: "233244000000",
      type: "text",
      text: { body: "Test" },
    });
  } finally {
    global.fetch = originalFetch;
    restoreEnv();
  }
});

test("SMS-preferred notifications fall back to WhatsApp after SMS failure", async () => {
  const restoreEnv = setEnv({
    SMS_PROVIDER: "mnotify",
    MNOTIFY_API_KEY: "test-mnotify-key",
    MNOTIFY_SENDER_ID: "EduNotify",
    WHATSAPP_PROVIDER: "meta",
    META_WA_TOKEN: "test-meta-token",
    META_WA_PHONE_ID: "test-phone-id",
    META_WA_TEMPLATE_NAME: undefined,
  });
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push(url);
    if (url.startsWith("https://api.mnotify.com/")) {
      return new Response(JSON.stringify({ message: "insufficient balance" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ messages: [{ id: "wamid.test" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await notify.deliverToParent(
      { preferredChannel: "sms", phone: "0244000000" },
      { message: "Test" }
    );
    assert.equal(result.channel, "whatsapp");
    assert.match(result.note, /insufficient balance/);
    assert.deepEqual(requests, [
      "https://api.mnotify.com/api/sms/quick?key=test-mnotify-key",
      "https://graph.facebook.com/v23.0/test-phone-id/messages",
    ]);
  } finally {
    global.fetch = originalFetch;
    restoreEnv();
  }
});

test("Meta WhatsApp uploads and sends a PDF report-card document template", async () => {
  const restoreEnv = setEnv({
    WHATSAPP_PROVIDER: "meta",
    META_WA_TOKEN: "test-meta-token",
    META_WA_PHONE_ID: "test-phone-id",
    META_WA_REPORT_TEMPLATE_NAME: "student_report_card",
    META_WA_REPORT_TEMPLATE_LANG: "en",
  });
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    const data = url.endsWith("/media") ? { id: "media-id" } : { messages: [{ id: "wamid.report-card" }] };
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await notify.sendWhatsAppDocument({
      phone: "0244000000",
      buffer: Buffer.from("%PDF-test"),
      filename: "ama-report-card.pdf",
      caption: "Term 1 report card",
    });
    assert.equal(result.providerId, "wamid.report-card");
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, "https://graph.facebook.com/v23.0/test-phone-id/media");
    assert.equal(requests[0].options.body.get("messaging_product"), "whatsapp");
    assert.equal(requests[0].options.body.get("file").type, "application/pdf");
    assert.equal(requests[1].url, "https://graph.facebook.com/v23.0/test-phone-id/messages");
    assert.deepEqual(JSON.parse(requests[1].options.body), {
      messaging_product: "whatsapp",
      to: "233244000000",
      type: "template",
      template: {
        name: "student_report_card",
        language: { code: "en" },
        components: [{
          type: "header",
          parameters: [{
            type: "document",
            document: { id: "media-id", filename: "ama-report-card.pdf" },
          }],
        }],
      },
    });
  } finally {
    global.fetch = originalFetch;
    restoreEnv();
  }
});
