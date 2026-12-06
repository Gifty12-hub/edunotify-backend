// Delivery layer. One function per channel, plus deliverToParent()
// which tries the parent's preferred channel first and then the backups.
const nodemailer = require("nodemailer");

// Keep Ghanaian numbers in international format, e.g. +233244000000.
function normalizePhone(phone) {
  const cleaned = String(phone).replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("233")) return `+${cleaned}`;
  if (cleaned.startsWith("0")) return `+233${cleaned.slice(1)}`;
  return `+233${cleaned}`;
}

async function sendSms({ phone, message }) {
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
    throw new Error("WhatsApp is not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_WHATSAPP_FROM)");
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

// WHATSAPP_PROVIDER can be "meta" or "twilio". By default Meta is used when its token is set.
function whatsAppProvider() {
  const forced = (process.env.WHATSAPP_PROVIDER || "").toLowerCase();
  if (forced === "meta" || forced === "twilio") return forced;
  return process.env.META_WA_TOKEN ? "meta" : "twilio";
}

function sendWhatsApp(args) {
  return whatsAppProvider() === "meta" ? sendWhatsAppMeta(args) : sendWhatsAppTwilio(args);
}

const senders = {
  sms: (p, parent) => sendSms({ phone: parent.phone, message: p.message }),
  whatsapp: (p, parent) => sendWhatsApp({ phone: parent.phone, message: p.message }),
  email: (p, parent) => sendEmail({ email: parent.email, subject: p.subject, message: p.message }),
};

// The order we try channels. The parent's choice goes first.
// WhatsApp and email back each other up, and SMS is the last resort.
// A parent who chose SMS gets SMS only.
function channelOrder(parent) {
  const preferred = parent.preferredChannel || "sms";
  if (preferred === "sms") return ["sms"];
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

module.exports = { deliverToParent, normalizePhone, channelOrder, whatsAppProvider, sendWhatsApp, sendEmail, sendSms };
