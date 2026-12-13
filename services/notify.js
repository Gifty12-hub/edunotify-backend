// Delivery layer. One function per channel, plus deliverToParent()
// which tries the parent's preferred channel first and then the backups.
const nodemailer = require("nodemailer");
const { createReportCardUrl } = require("./reportCard");

// Keep Ghanaian numbers in international format, e.g. +233244000000.
function normalizePhone(phone) {
  const cleaned = String(phone).replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("233")) return `+${cleaned}`;
  if (cleaned.startsWith("0")) return `+233${cleaned.slice(1)}`;
  return `+233${cleaned}`;
}

async function sendSmsMnotify({ phone, message }) {
  const apiKey = process.env.MNOTIFY_API_KEY;
  const sender = process.env.MNOTIFY_SENDER_ID;
  if (!apiKey || !sender) throw new Error("SMS is not configured (MNOTIFY_API_KEY / MNOTIFY_SENDER_ID)");

  const recipient = normalizePhone(phone).replace(/^\+/, "");
  const body = { recipient: [recipient], sender, message };

  let res;
  let result;
  try {
    res = await fetch(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    result = await res.json().catch(() => ({}));
  } catch (err) {
    const detail = err.name === "TimeoutError" ? "request timed out" : err.message;
    throw new Error(`SMS provider error: ${detail}`);
  }

  const status = String(result?.status || "").toLowerCase();
  if (!res.ok || (status && !["success", "successful", "sent", "queued"].includes(status))) {
    const detail = result?.message || result?.error || result?.status || `HTTP ${res.status}`;
    throw new Error(`SMS failed: ${detail}`);
  }
  return { providerId: result?.message_id || result?.messageId || result?.id };
}

function smsProvider() {
  const configured = (process.env.SMS_PROVIDER || "").toLowerCase();
  if (configured && !["africastalking", "mnotify"].includes(configured)) {
    throw new Error("SMS_PROVIDER must be africastalking or mnotify");
  }
  if (configured) return configured;
  if (process.env.MNOTIFY_API_KEY || process.env.MNOTIFY_SENDER_ID) return "mnotify";
  return "africastalking";
}

async function sendSmsAfricaTalking({ phone, message }) {
  const { AT_API_KEY, AT_USERNAME } = process.env;
  if (!AT_API_KEY || !AT_USERNAME) {
    throw new Error("SMS is not configured (AT_API_KEY / AT_USERNAME)");
  }

  const base = AT_USERNAME === "sandbox"
    ? "https://api.sandbox.africastalking.com"
    : "https://api.africastalking.com";
  const body = new URLSearchParams({
    username: AT_USERNAME,
    to: normalizePhone(phone),
    message,
  });
  if (process.env.AT_SENDER_ID) body.set("from", process.env.AT_SENDER_ID);

  let res;
  let result;
  try {
    res = await fetch(`${base}/version1/messaging`, {
      method: "POST",
      headers: {
        apiKey: AT_API_KEY,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(30000),
    });
    result = await res.json().catch(() => ({}));
  } catch (err) {
    const detail = err.name === "TimeoutError" ? "request timed out" : err.message;
    throw new Error(`SMS provider error: ${detail}`);
  }

  const recipients = result?.SMSMessageData?.Recipients;
  if (!res.ok) {
    const detail = result?.SMSMessageData?.Message || result?.message || `HTTP ${res.status}`;
    throw new Error(`SMS failed: ${detail}`);
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new Error("SMS provider returned no recipient delivery status");
  }
  const recipient = recipients[0];
  if (![100, 101, 102].includes(Number(recipient.statusCode))) {
    throw new Error(`SMS failed: ${recipient.status || recipient.statusCode || "unknown provider error"}`);
  }
  return { providerId: recipient.messageId };
}

function sendSms(args) {
  return smsProvider() === "mnotify" ? sendSmsMnotify(args) : sendSmsAfricaTalking(args);
}

let mailer;
function getMailer() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("Email is not configured (SMTP_HOST / SMTP_USER / SMTP_PASS)");
  }
  if (!mailer) {
    mailer = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
  }
  return mailer;
}

async function sendEmail({ email, subject, message }) {
  const info = await getMailer().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text: message,
  });
  return { providerId: info.messageId };
}

// WhatsApp through the Twilio REST API. The Twilio sandbox works for testing only.
async function sendWhatsAppTwilio({ phone, message }) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_WHATSAPP_FROM) {
    throw new Error(
      "WhatsApp is not configured (set META_WA_TOKEN / META_WA_PHONE_ID or TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_WHATSAPP_FROM)"
    );
  }
  const body = new URLSearchParams({
    From: `whatsapp:${TWILIO_WHATSAPP_FROM}`,
    To: `whatsapp:${normalizePhone(phone)}`,
    Body: message,
  });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`WhatsApp failed: ${data.message || res.status}`);
  return { providerId: data.sid };
}

// WhatsApp through the Meta Cloud API.
// A school can start a chat only with an approved template. Set META_WA_TEMPLATE_NAME
// to a template whose body is a single variable, {{1}}. Without it, a plain text
// message is sent, which only works for parents who messaged your number in the last 24 hours.
function whatsAppTemplateText(message) {
  // Template variables cannot hold new lines, tabs or long runs of spaces.
  return String(message).replace(/\s*[\r\n\t]+\s*/g, " ").replace(/ {4,}/g, "   ").trim();
}

async function sendWhatsAppMeta({ phone, message }) {
  const { META_WA_TOKEN, META_WA_PHONE_ID, META_WA_TEMPLATE_NAME } = process.env;
  if (!META_WA_TOKEN || !META_WA_PHONE_ID) {
    throw new Error("WhatsApp is not configured (META_WA_TOKEN / META_WA_PHONE_ID)");
  }
  const to = normalizePhone(phone).replace(/^\+/, "");
  const body = META_WA_TEMPLATE_NAME
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: META_WA_TEMPLATE_NAME,
          language: { code: process.env.META_WA_TEMPLATE_LANG || "en" },
          components: [{ type: "body", parameters: [{ type: "text", text: whatsAppTemplateText(message) }] }],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { body: message } };

  const version = process.env.META_WA_API_VERSION || "v23.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${META_WA_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${META_WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`WhatsApp failed: ${data?.error?.message || res.status}`);
  return { providerId: data?.messages?.[0]?.id };
}

async function sendWhatsAppMetaDocument({ phone, buffer, filename, caption }) {
  const { META_WA_TOKEN, META_WA_PHONE_ID } = process.env;
  if (!META_WA_TOKEN || !META_WA_PHONE_ID) {
    throw new Error("WhatsApp is not configured (META_WA_TOKEN / META_WA_PHONE_ID)");
  }
  const version = process.env.META_WA_API_VERSION || "v23.0";
  const headers = { Authorization: `Bearer ${META_WA_TOKEN}` };
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", "application/pdf");
  form.set("file", new Blob([buffer], { type: "application/pdf" }), filename);
  const mediaResponse = await fetch(`https://graph.facebook.com/${version}/${META_WA_PHONE_ID}/media`, {
    method: "POST",
    headers,
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const media = await mediaResponse.json().catch(() => ({}));
  if (!mediaResponse.ok || typeof media.id !== "string") {
    throw new Error(`WhatsApp report-card upload failed: ${media?.error?.message || mediaResponse.status}`);
  }

  const templateName = process.env.META_WA_REPORT_TEMPLATE_NAME;
  const body = templateName
    ? {
        messaging_product: "whatsapp",
        to: normalizePhone(phone).replace(/^\+/, ""),
        type: "template",
        template: {
          name: templateName,
          language: { code: process.env.META_WA_REPORT_TEMPLATE_LANG || "en" },
          components: [{
            type: "header",
            parameters: [{
              type: "document",
              document: { id: media.id, filename },
            }],
          }],
        },
      }
    : {
        messaging_product: "whatsapp",
        to: normalizePhone(phone).replace(/^\+/, ""),
        type: "document",
        document: { id: media.id, filename, caption },
      };
  const response = await fetch(`https://graph.facebook.com/${version}/${META_WA_PHONE_ID}/messages`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`WhatsApp report-card delivery failed: ${data?.error?.message || response.status}`);
  return { providerId: data?.messages?.[0]?.id };
}

async function sendWhatsAppTwilioDocument({ phone, message, reportCard }) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_WHATSAPP_FROM) {
    throw new Error("WhatsApp is not configured (set META_WA_TOKEN / META_WA_PHONE_ID or Twilio WhatsApp credentials)");
  }
  const mediaUrl = createReportCardUrl(reportCard);
  const body = new URLSearchParams({
    From: `whatsapp:${TWILIO_WHATSAPP_FROM}`,
    To: `whatsapp:${normalizePhone(phone)}`,
    Body: message,
    MediaUrl: mediaUrl,
  });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`WhatsApp report-card delivery failed: ${data.message || response.status}`);
  return { providerId: data.sid };
}

// WHATSAPP_PROVIDER can be "meta" or "twilio". By default Meta is used when its token is set.
function whatsAppProvider() {
  const forced = (process.env.WHATSAPP_PROVIDER || "").toLowerCase();
  if (forced === "meta" || forced === "twilio") return forced;
  return process.env.META_WA_TOKEN ? "meta" : "twilio";
}

function sendWhatsApp(args) {
  return whatsAppProvider() === "meta" ? sendWhatsAppMeta(args) : sendWhatsAppTwilio(args);
}

function sendWhatsAppDocument(args) {
  return whatsAppProvider() === "meta"
    ? sendWhatsAppMetaDocument(args)
    : sendWhatsAppTwilioDocument(args);
}

const senders = {
  sms: (p, parent) => sendSms({ phone: parent.phone, message: p.message }),
  whatsapp: (p, parent) => sendWhatsApp({ phone: parent.phone, message: p.message }),
  email: (p, parent) => sendEmail({ email: parent.email, subject: p.subject, message: p.message }),
};

// The preferred channel is tried first, followed by the available backups.
function channelOrder(parent) {
  const preferred = parent.preferredChannel || "sms";
  if (preferred === "sms") return ["sms", "whatsapp", "email"];
  const other = preferred === "whatsapp" ? "email" : "whatsapp";
  return [preferred, other, "sms"];
}

function missingContact(channel, parent) {
  if (channel === "email" && !parent.email) return "no email on file";
  if (channel !== "email" && !parent.phone) return "no phone number on file";
  return null;
}

/**
 * Sends `message` to a parent on their preferred channel.
 * If that channel cannot be used, the next one in channelOrder() is tried.
 * Resolves { channel, providerId, note } or throws if every attempt failed.
 */
async function deliverToParent(parent, { message, subject = "School update from EduNotify" }) {
  const payload = { message, subject };
  const order = channelOrder(parent);
  const problems = [];

  for (const channel of order) {
    const missing = missingContact(channel, parent);
    if (missing) {
      problems.push(`${channel}: ${missing}`);
      continue;
    }
    try {
      const out = await senders[channel](payload, parent);
      const note = problems.length > 0 ? `Sent by ${channel} after: ${problems.join("; ")}` : undefined;
      return { channel, providerId: out.providerId, note };
    } catch (err) {
      problems.push(`${channel}: ${err.message}`);
    }
  }
  throw new Error(problems.join("; "));
}

module.exports = {
  deliverToParent, normalizePhone, channelOrder, whatsAppProvider, smsProvider,
  sendWhatsApp, sendWhatsAppDocument, sendEmail, sendSms,
};
