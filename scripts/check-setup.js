// Quick check that AI and delivery work with your .env file.
// Run:  node scripts/check-setup.js
// Send real test messages:
//   node scripts/check-setup.js --whatsapp 0244000000 --email you@example.com
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const ai = require("../services/ai");
const notify = require("../services/notify");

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

(async () => {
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
