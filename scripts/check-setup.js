// Quick check that AI and delivery work with your .env file.
// Run:  node scripts/check-setup.js
// Check configuration only, without contacting providers:
//   node scripts/check-setup.js --config
// Send real test messages:
//   node scripts/check-setup.js --whatsapp 0244000000 --email you@example.com
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const ai = require("../services/ai");
const notify = require("../services/notify");
const tts = require("../services/tts");

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function step(label, fn) {
  try {
    const out = await fn();
    console.log(`PASS  ${label}${out ? `: ${out}` : ""}`);
  } catch (err) {
    console.log(`FAIL  ${label}: ${err.message}`);
    process.exitCode = 1;
  }
}

function checkConfiguration() {
  const whatsappProvider = notify.whatsAppProvider();
  const whatsappConfigured = whatsappProvider === "meta"
    ? Boolean(process.env.META_WA_TOKEN && process.env.META_WA_PHONE_ID)
    : Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_FROM);
  const smsProvider = notify.smsProvider();
  const smsConfigured = smsProvider === "mnotify"
    ? Boolean(process.env.MNOTIFY_API_KEY && process.env.MNOTIFY_SENDER_ID)
    : Boolean(process.env.AT_API_KEY && process.env.AT_USERNAME);
  const emailConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const voiceConfigured = tts.isConfigured();
  const aiProvider = ai.provider();
  const statuses = [
    ["WhatsApp (" + whatsappProvider + ")", whatsappConfigured],
    ["SMS (" + smsProvider + ")", smsConfigured],
    ["Email sender", emailConfigured],
    ["Voice", voiceConfigured],
    ["AI credentials (" + (aiProvider || "none") + ")", ai.isConfigured()],
  ];

  for (const [label, configured] of statuses) {
    console.log(`${configured ? "PASS" : "MISSING"}  ${label}`);
  }
  if (!whatsappConfigured && whatsappProvider === "meta") {
    console.log("      Set META_WA_TOKEN and META_WA_PHONE_ID. For outbound notifications, configure an approved template.");
  }
  if (!smsConfigured && smsProvider === "africastalking") {
    console.log("      Set AT_API_KEY and AT_USERNAME=sandbox for free tests (simulator numbers only).");
  }
  if (!emailConfigured) {
    console.log("      Set SMTP_HOST, SMTP_USER, and SMTP_PASS; each parent also needs an email address.");
  }
  if (!voiceConfigured) {
    console.log("      Set KHAYA_API_KEY or both XTTS_BASE_URL and XTTS_SPEAKER_WAV.");
  }
  if (aiProvider === "gemini") {
    console.log(`      Configured Gemini model: ${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"}`);
  }
  console.log("      This check does not contact providers or verify balances, templates, or recipient eligibility.");
  if (statuses.some(([, configured]) => !configured)) process.exitCode = 1;
}

(async () => {
  if (process.argv.includes("--config")) {
    checkConfiguration();
    return;
  }

  console.log(`AI provider order: ${ai.isConfigured() ? ai.provider() + " first" : "none set"}`);
  console.log(`WhatsApp provider: ${notify.whatsAppProvider()}`);

  await step("AI chat reply", async () => {
    const text = await ai.completeConversation("You are a short, friendly assistant.", [
      { role: "user", content: "Say hello to a parent in one short sentence." },
    ], 60);
    return text.slice(0, 100);
  });

  await step("AI translation to Twi", async () => ai.translateMessage("PTA meeting on Friday at 4:00 PM", "tw"));

  const wa = arg("whatsapp");
  if (wa) {
    await step("WhatsApp send", async () => {
      const out = await notify.sendWhatsApp({ phone: wa, message: "EduNotify test message. Please ignore." });
      return `id ${out.providerId}`;
    });
  }

  const mail = arg("email");
  if (mail) {
    await step("Email send", async () => {
      const out = await notify.sendEmail({ email: mail, subject: "EduNotify test", message: "EduNotify test email. Please ignore." });
      return `id ${out.providerId}`;
    });
  }

  if (!wa && !mail) console.log("Tip: add --whatsapp <number> and --email <address> to send real test messages.");
})();
